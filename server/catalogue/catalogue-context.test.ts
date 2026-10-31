import { beforeEach, describe, expect, it, vi } from "vitest";

const { resolveStoreAccess, resolveOrganizationContext, cookies } = vi.hoisted(
  () => ({
    resolveStoreAccess: vi.fn(),
    resolveOrganizationContext: vi.fn(),
    cookies: vi.fn(() => {
      throw new Error("resolveCatalogueContext must not read cookies");
    }),
  }),
);

vi.mock("next/headers", () => ({ cookies }));

vi.mock("@/server/tenancy/store-access", () => ({ resolveStoreAccess }));

vi.mock("@/server/tenancy/organization-context", () => ({
  resolveOrganizationContext,
}));

import { resolveCatalogueContext } from "@/server/catalogue/catalogue-context";

const actor = { id: "u1", role: "user" };

function membership(organizationId: string, organizationRole: string) {
  return {
    ok: true,
    context: {
      userId: "u1",
      organizationId,
      membershipId: "m1",
      organizationRole,
      organizationStatus: "active",
      entitlements: {
        plan: "business",
        maxStores: null,
        maxSeats: null,
        subscriptionStatus: "active",
      },
    },
  };
}

function storeIn(organizationId: string, organizationRole = "OWNER") {
  resolveStoreAccess.mockResolvedValue({
    storeId: "st1",
    organizationId,
    organizationRole,
    storeAccess: organizationRole === "OPERATOR" ? "assigned" : "org_wide",
    organizationStatus: "active",
  });
  resolveOrganizationContext.mockResolvedValue(
    membership(organizationId, organizationRole),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("resolveCatalogueContext", () => {
  it("no actor → 401 UNAUTHENTICATED", async () => {
    const r = await resolveCatalogueContext(null, {
      storeId: "st1",
      need: "catalog.read",
    });
    expect(r).toMatchObject({ ok: false, status: 401, code: "UNAUTHENTICATED" });
  });

  it("no store and no explicit organization → 400 STORE_REQUIRED", async () => {
    const r = await resolveCatalogueContext(actor, {
      storeId: null,
      need: "catalog.read",
    });
    expect(r).toMatchObject({ ok: false, status: 400, code: "STORE_REQUIRED" });
    expect(resolveOrganizationContext).not.toHaveBeenCalled();
  });

  it("inaccessible, foreign or unknown store → 404 STORE_NOT_FOUND", async () => {
    resolveStoreAccess.mockResolvedValue(null);
    const r = await resolveCatalogueContext(actor, {
      storeId: "foreign",
      need: "catalog.read",
    });
    expect(r).toMatchObject({ ok: false, status: 404, code: "STORE_NOT_FOUND" });
  });

  it("organization comes from the store row", async () => {
    storeIn("orgB");
    const r = await resolveCatalogueContext(actor, {
      storeId: "st1",
      need: "catalog.write",
    });
    expect(r).toMatchObject({
      ok: true,
      organizationId: "orgB",
      storeId: "st1",
      canWrite: true,
    });
    expect(resolveOrganizationContext).toHaveBeenCalledWith("u1", "orgB");
  });

  it("explicit organization that differs from the store's → 409 ORGANIZATION_MISMATCH", async () => {
    storeIn("orgA");
    const r = await resolveCatalogueContext(actor, {
      storeId: "st1",
      explicitOrganizationId: "orgB",
      need: "catalog.write",
    });
    expect(r).toMatchObject({
      ok: false,
      status: 409,
      code: "ORGANIZATION_MISMATCH",
    });
  });

  it("explicit organization equal to the store's is accepted", async () => {
    storeIn("orgA");
    const r = await resolveCatalogueContext(actor, {
      storeId: "st1",
      explicitOrganizationId: "orgA",
      need: "catalog.write",
    });
    expect(r).toMatchObject({ ok: true, organizationId: "orgA" });
  });

  it("explicit organization without store requires active membership", async () => {
    resolveOrganizationContext.mockResolvedValue({
      ok: false,
      error: { code: "FORBIDDEN_ORG" },
    });
    const denied = await resolveCatalogueContext(actor, {
      storeId: null,
      explicitOrganizationId: "orgX",
      need: "catalog.read",
    });
    expect(denied).toMatchObject({ ok: false, status: 403, code: "FORBIDDEN" });

    resolveOrganizationContext.mockResolvedValue(membership("orgA", "OWNER"));
    const allowed = await resolveCatalogueContext(actor, {
      storeId: null,
      explicitOrganizationId: "orgA",
      need: "catalog.read",
    });
    expect(allowed).toMatchObject({ ok: true, organizationId: "orgA", storeId: null });
  });

  it.each([
    ["OWNER", "catalog.write", true],
    ["ADMIN", "catalog.write", true],
    ["OPERATOR", "catalog.write", false],
    ["OWNER", "catalog.read", true],
    ["ADMIN", "catalog.read", true],
    ["OPERATOR", "catalog.read", true],
  ] as const)("%s %s → allowed=%s", async (role, need, allowed) => {
    storeIn("orgA", role);
    const r = await resolveCatalogueContext(actor, { storeId: "st1", need });
    if (allowed) {
      expect(r.ok).toBe(true);
    } else {
      expect(r).toMatchObject({ ok: false, status: 403, code: "FORBIDDEN" });
    }
  });

  it("OPERATOR read context reports canWrite=false", async () => {
    storeIn("orgA", "OPERATOR");
    const r = await resolveCatalogueContext(actor, {
      storeId: "st1",
      need: "catalog.read",
    });
    expect(r).toMatchObject({ ok: true, canWrite: false });
  });

  it("membership lost between store check and org resolution → 403", async () => {
    storeIn("orgA");
    resolveOrganizationContext.mockResolvedValue({
      ok: false,
      error: { code: "ORG_SUSPENDED" },
    });
    const r = await resolveCatalogueContext(actor, {
      storeId: "st1",
      need: "catalog.read",
    });
    expect(r).toMatchObject({ ok: false, status: 403 });
  });

  it("never reads cookies", async () => {
    storeIn("orgA");
    await resolveCatalogueContext(actor, { storeId: "st1", need: "catalog.read" });
    await resolveCatalogueContext(actor, { storeId: null, need: "catalog.read" });
    expect(cookies).not.toHaveBeenCalled();
  });
});
