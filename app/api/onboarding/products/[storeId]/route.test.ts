/**
 * Slice 3 — onboarding first-product route: session, validation, delegation.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSessionUser, createFirstProductForOnboarding } = vi.hoisted(() => ({
  getSessionUser: vi.fn(),
  createFirstProductForOnboarding: vi.fn(),
}));

vi.mock("@/lib/auth/get-session", () => ({ getSessionUser }));
vi.mock("@/server/onboarding/first-product", () => ({
  createFirstProductForOnboarding,
  OPENING_STOCK_QUANTITY_MESSAGE:
    "Enter a whole number greater than 0, or leave blank.",
}));

import { POST } from "@/app/api/onboarding/products/[storeId]/route";

const QTY_MESSAGE = "Enter a whole number greater than 0, or leave blank.";
const sessionUser = {
  id: "u1",
  email: "owner@test.com",
  name: "Owner",
  role: "user",
  image: null,
};

function call(body: unknown, storeId = "storeA") {
  const request = {
    json: async () => {
      if (body instanceof Error) throw body;
      return body;
    },
  } as unknown as import("next/server").NextRequest;
  return POST(request, { params: Promise.resolve({ storeId }) });
}

beforeEach(() => {
  vi.clearAllMocks();
  getSessionUser.mockResolvedValue(sessionUser);
  createFirstProductForOnboarding.mockResolvedValue({
    ok: true,
    product: { id: "p1", status: "active" },
    openingStock: { status: "skipped" },
  });
});

describe("POST /api/onboarding/products/:storeId", () => {
  it("rejects unauthenticated requests", async () => {
    getSessionUser.mockResolvedValue(null);
    const res = await call({ name: "Coca-Cola" });
    expect(res.status).toBe(401);
    expect(createFirstProductForOnboarding).not.toHaveBeenCalled();
  });

  it("rejects invalid JSON", async () => {
    const res = await call(new Error("bad json"));
    expect(res.status).toBe(400);
    expect(createFirstProductForOnboarding).not.toHaveBeenCalled();
  });

  it.each([{}, { name: "" }, { name: "   " }, { name: 42 }])(
    "rejects a missing product name %j",
    async (body) => {
      const res = await call(body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "Product name is required." });
      expect(createFirstProductForOnboarding).not.toHaveBeenCalled();
    },
  );

  it.each([0, -3, 1.5, "abc", "   ", "50", true, {}])(
    "rejects opening stock %j",
    async (openingStockQuantity) => {
      const res = await call({ name: "Coca-Cola", openingStockQuantity });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: QTY_MESSAGE });
      expect(createFirstProductForOnboarding).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["omitted", {}],
    ["null", { openingStockQuantity: null }],
    ["blank", { openingStockQuantity: "" }],
  ])("opening stock %s → no stock requested", async (_label, extra) => {
    const res = await call({ name: "Coca-Cola", ...extra });
    expect(res.status).toBe(201);
    expect(createFirstProductForOnboarding).toHaveBeenCalledWith(
      sessionUser,
      "storeA",
      { name: "Coca-Cola", openingStockQuantity: null },
    );
  });

  it("passes a positive whole number through and ignores client authority fields", async () => {
    await call({
      name: " Coca-Cola ",
      openingStockQuantity: 50,
      warehouseId: "foreign-wh",
    });
    expect(createFirstProductForOnboarding).toHaveBeenCalledWith(
      sessionUser,
      "storeA",
      { name: "Coca-Cola", openingStockQuantity: 50 },
    );
  });

  it("forwards an explicit organizationId only as an assertion to verify", async () => {
    createFirstProductForOnboarding.mockResolvedValue({
      ok: false,
      status: 409,
      code: "ORGANIZATION_MISMATCH",
      error: "This location belongs to a different business.",
    });
    const res = await call({ name: "Coca-Cola", organizationId: "orgB" });
    expect(createFirstProductForOnboarding).toHaveBeenCalledWith(
      sessionUser,
      "storeA",
      { name: "Coca-Cola", openingStockQuantity: null, organizationId: "orgB" },
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "ORGANIZATION_MISMATCH" });
  });

  it("returns 201 with the product and opening-stock outcome", async () => {
    createFirstProductForOnboarding.mockResolvedValue({
      ok: true,
      product: { id: "p1", status: "active" },
      openingStock: { status: "failed", error: "Warehouse inactive", warehouseId: "wh1" },
    });
    const res = await call({ name: "Coca-Cola", openingStockQuantity: 5 });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      product: { id: "p1", status: "active" },
      openingStock: { status: "failed", error: "Warehouse inactive", warehouseId: "wh1" },
    });
  });

  it("maps orchestration failures to { error } with their status", async () => {
    createFirstProductForOnboarding.mockResolvedValue({
      ok: false,
      status: 403,
      error: "Forbidden",
    });
    const res = await call({ name: "Coca-Cola" }, "foreign-store");
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "Forbidden" });
  });

  it("includes the draft product id when activation failed", async () => {
    createFirstProductForOnboarding.mockResolvedValue({
      ok: false,
      status: 404,
      error: "Product not found.",
      productId: "p1",
    });
    const res = await call({ name: "Coca-Cola" });
    expect(await res.json()).toEqual({ error: "Product not found.", productId: "p1" });
  });
});
