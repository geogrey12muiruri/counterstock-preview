import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  getSessionUser,
  getCurrentStoreIdHint,
  resolveStoreAccess,
  getPosSaleByReceipt,
} = vi.hoisted(() => ({
  getSessionUser: vi.fn(),
  getCurrentStoreIdHint: vi.fn(),
  resolveStoreAccess: vi.fn(),
  getPosSaleByReceipt: vi.fn(),
}));

vi.mock("@/lib/auth/get-session", () => ({ getSessionUser }));
vi.mock("@/lib/auth/post-login-path", () => ({ getCurrentStoreIdHint }));
vi.mock("@/server/tenancy/store-access", () => ({ resolveStoreAccess }));
vi.mock("@/server/pos/pos-queries", () => ({ getPosSaleByReceipt }));

import { GET } from "@/app/api/pos/sales/by-receipt/route";

function makeRequest(receiptNumber: string) {
  const url = new URL(
    `http://localhost/api/pos/sales/by-receipt?receiptNumber=${encodeURIComponent(receiptNumber)}`,
  );
  return {
    nextUrl: url,
  } as unknown as import("next/server").NextRequest;
}

const sessionUser = {
  id: "u1",
  email: "a@test.com",
  name: "A",
  role: "user" as const,
  image: null,
};

describe("GET /api/pos/sales/by-receipt", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSessionUser.mockResolvedValue(sessionUser);
    getCurrentStoreIdHint.mockResolvedValue("st1");
    resolveStoreAccess.mockResolvedValue(true);
  });

  it("rejects unauthenticated requests", async () => {
    getSessionUser.mockResolvedValue(null);
    const res = await GET(makeRequest("POS-1"));
    expect(res.status).toBe(401);
  });

  it("returns the sale when found", async () => {
    getPosSaleByReceipt.mockResolvedValue({
      ok: true,
      sale: { id: "o1", receiptNumber: "POS-1", grandTotal: 40 },
    });
    const res = await GET(makeRequest("POS-1"));
    expect(res.status).toBe(200);
    expect(getPosSaleByReceipt).toHaveBeenCalledWith(
      expect.objectContaining({ id: "u1" }),
      "st1",
      "POS-1",
    );
    const json = await res.json();
    expect(json.sale.receiptNumber).toBe("POS-1");
  });

  it("returns 404 for unavailable receipt", async () => {
    getPosSaleByReceipt.mockResolvedValue({
      ok: false,
      status: 404,
      error: "Sale not found.",
    });
    const res = await GET(makeRequest("POS-MISSING"));
    expect(res.status).toBe(404);
    const json = await res.json();
    expect(json.code).toBe("ORDER_NOT_FOUND");
  });
});
