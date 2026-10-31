import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  getSessionUser,
  getCurrentStoreIdHint,
  resolveStoreAccess,
  completePosSale,
} = vi.hoisted(() => ({
  getSessionUser: vi.fn(),
  getCurrentStoreIdHint: vi.fn(),
  resolveStoreAccess: vi.fn(),
  completePosSale: vi.fn(),
}));

vi.mock("@/lib/auth/get-session", () => ({ getSessionUser }));
vi.mock("@/lib/auth/post-login-path", () => ({ getCurrentStoreIdHint }));
vi.mock("@/server/tenancy/store-access", () => ({ resolveStoreAccess }));
vi.mock("@/server/pos/pos-checkout", () => ({ completePosSale }));

import { POST } from "@/app/api/pos/checkout/route";

function makeRequest(body: unknown) {
  return {
    json: async () => body,
  } as unknown as import("next/server").NextRequest;
}

const sessionUser = {
  id: "u1",
  email: "a@test.com",
  name: "A",
  role: "user" as const,
  image: null,
};

const validBody = {
  lines: [{ skuId: "s1", quantity: 1 }],
  paymentMethod: "CASH",
  amountTendered: 50,
  discountAmount: 0,
  idempotencyKey: "idempotency-key-1",
};

describe("POST /api/pos/checkout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSessionUser.mockResolvedValue(sessionUser);
    getCurrentStoreIdHint.mockResolvedValue("st1");
    resolveStoreAccess.mockResolvedValue(true);
  });

  it("rejects unauthenticated requests", async () => {
    getSessionUser.mockResolvedValue(null);
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(401);
    expect(completePosSale).not.toHaveBeenCalled();
  });

  it("rejects when there is no active store", async () => {
    getCurrentStoreIdHint.mockResolvedValue(null);
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.code).toBe("FORBIDDEN");
  });

  it("maps invalid payment method away from INVALID_QUANTITY", async () => {
    const res = await POST(
      makeRequest({ ...validBody, paymentMethod: "CHEQUE" }),
    );
    expect(res.status).toBe(422);
    const json = await res.json();
    expect(json.code).toBe("PAYMENT_INVALID");
    expect(completePosSale).not.toHaveBeenCalled();
  });

  it("maps short idempotency key to INVALID_IDEMPOTENCY_KEY", async () => {
    const res = await POST(
      makeRequest({ ...validBody, idempotencyKey: "abc" }),
    );
    expect(res.status).toBe(422);
    const json = await res.json();
    expect(json.code).toBe("INVALID_IDEMPOTENCY_KEY");
  });

  it("maps invalid quantity to INVALID_QUANTITY", async () => {
    const res = await POST(
      makeRequest({
        ...validBody,
        lines: [{ skuId: "s1", quantity: 0 }],
      }),
    );
    expect(res.status).toBe(422);
    const json = await res.json();
    expect(json.code).toBe("INVALID_QUANTITY");
  });

  it("returns domain result on success including replay payloads", async () => {
    completePosSale.mockResolvedValue({
      ok: true,
      orderId: "o1",
      receiptNumber: "POS-1",
      replayed: true,
      subtotal: 50,
      discountAmount: 0,
      grandTotal: 50,
      amountTendered: 50,
      changeDue: 0,
      paymentMethod: "CASH",
      paymentReference: null,
      customerName: null,
    });
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(201);
    expect(completePosSale).toHaveBeenCalledWith(
      expect.objectContaining({ id: "u1" }),
      "st1",
      expect.objectContaining({ idempotencyKey: "idempotency-key-1" }),
    );
    const json = await res.json();
    expect(json.result.replayed).toBe(true);
  });

  it("forwards domain payment errors", async () => {
    completePosSale.mockResolvedValue({
      ok: false,
      status: 422,
      code: "PAYMENT_INVALID",
      error: "Amount tendered is less than total.",
    });
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(422);
    const json = await res.json();
    expect(json.code).toBe("PAYMENT_INVALID");
  });
});
