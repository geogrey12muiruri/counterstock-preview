import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  getSessionUser,
  getCurrentStoreIdHint,
  resolveStoreAccess,
  listPosSales,
} = vi.hoisted(() => ({
  getSessionUser: vi.fn(),
  getCurrentStoreIdHint: vi.fn(),
  resolveStoreAccess: vi.fn(),
  listPosSales: vi.fn(),
}));

vi.mock("@/lib/auth/get-session", () => ({ getSessionUser }));
vi.mock("@/lib/auth/post-login-path", () => ({ getCurrentStoreIdHint }));
vi.mock("@/server/tenancy/store-access", () => ({ resolveStoreAccess }));
vi.mock("@/server/pos/pos-queries", () => ({ listPosSales }));

import { GET } from "@/app/api/pos/sales/route";

function makeRequest(query = "") {
  const url = new URL(`http://localhost/api/pos/sales${query}`);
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

describe("GET /api/pos/sales", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSessionUser.mockResolvedValue(sessionUser);
    getCurrentStoreIdHint.mockResolvedValue("st1");
    resolveStoreAccess.mockResolvedValue(true);
  });

  it("rejects unauthenticated requests", async () => {
    getSessionUser.mockResolvedValue(null);
    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
    expect(listPosSales).not.toHaveBeenCalled();
  });

  it("lists store-scoped history", async () => {
    listPosSales.mockResolvedValue({
      ok: true,
      items: [{ id: "o1", receiptNumber: "POS-1", grandTotal: 10 }],
      total: 1,
    });
    const res = await GET(makeRequest("?page=1&pageSize=15"));
    expect(res.status).toBe(200);
    expect(listPosSales).toHaveBeenCalledWith(
      expect.objectContaining({ id: "u1" }),
      "st1",
      expect.objectContaining({ page: 1, pageSize: 15 }),
    );
    const json = await res.json();
    expect(json.total).toBe(1);
    expect(json.items).toHaveLength(1);
  });

  it("returns forbidden when history access is denied", async () => {
    listPosSales.mockResolvedValue({
      ok: false,
      status: 403,
      error: "Forbidden",
    });
    const res = await GET(makeRequest());
    expect(res.status).toBe(403);
  });
});
