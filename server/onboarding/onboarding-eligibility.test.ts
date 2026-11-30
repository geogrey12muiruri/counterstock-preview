import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  membershipFindMany,
  storeFindMany,
  configFindFirst,
  productCount,
  orgHint,
  storeHint,
  resolveStoreAccessMock,
} = vi.hoisted(() => ({
  membershipFindMany: vi.fn(),
  storeFindMany: vi.fn(),
  configFindFirst: vi.fn(),
  productCount: vi.fn(),
  orgHint: { value: null as string | null },
  storeHint: { value: null as string | null },
  resolveStoreAccessMock: vi.fn(),
}));

// No `subscription` delegate: eligibility must never read billing state.
vi.mock("@/server/db/client", () => ({
  prisma: {
    organizationMember: { findMany: membershipFindMany },
    store: { findMany: storeFindMany },
    productStoreConfiguration: { findFirst: configFindFirst },
    product: { count: productCount },
  },
}));

vi.mock("@/server/tenancy/organization-context", () => ({
  getCurrentOrganizationIdHint: vi.fn(async () => orgHint.value),
}));

vi.mock("@/server/tenancy/store-access", () => ({
  resolveStoreAccess: resolveStoreAccessMock,
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) =>
      name === "bkg_current_store" && storeHint.value
        ? { value: storeHint.value }
        : undefined,
  })),
}));

import { CURRENT_STORE_COOKIE } from "@/lib/stores/store-cookie";
import {
  deriveOnboardingEligibility,
  resolveOnboardingState,
} from "@/server/onboarding/onboarding-eligibility";

const user = { id: "u1", role: "user" as const };

type Role = "OWNER" | "ADMIN" | "OPERATOR";
function membership(
  organizationId: string,
  role: Role = "OWNER",
  opts: { status?: "active" | "disabled"; orgStatus?: string } = {},
) {
  return {
    organizationId,
    role,
    status: opts.status ?? "active",
    organization: { status: opts.orgStatus ?? "active" },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  orgHint.value = null;
  storeHint.value = null;
  storeFindMany.mockResolvedValue([]);
  configFindFirst.mockResolvedValue(null);
  productCount.mockResolvedValue(0);
  resolveStoreAccessMock.mockResolvedValue(null);
});

it("reads the store hint from the shared store cookie name", () => {
  expect(CURRENT_STORE_COOKIE).toBe("bkg_current_store");
});

describe("membership / organization applicability", () => {
  it.each([
    ["no membership", []],
    ["operator", [membership("org1", "OPERATOR")]],
    ["disabled member", [membership("org1", "OWNER", { status: "disabled" })]],
    ["suspended organization", [membership("org1", "OWNER", { orgStatus: "suspended" })]],
    ["pending organization", [membership("org1", "OWNER", { orgStatus: "pending" })]],
  ])("%s → notApplicable", async (_label, rows) => {
    membershipFindMany.mockResolvedValue(rows);
    expect(await resolveOnboardingState(user)).toEqual({ kind: "notApplicable" });
    expect(storeFindMany).not.toHaveBeenCalled();
  });

  it("unauthenticated → notApplicable without querying", async () => {
    expect(await resolveOnboardingState({ id: "" } as never)).toEqual({
      kind: "notApplicable",
    });
    expect(membershipFindMany).not.toHaveBeenCalled();
  });

  it("queries memberships by user in createdAt asc order", async () => {
    membershipFindMany.mockResolvedValue([]);
    await resolveOnboardingState(user);
    expect(membershipFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: "u1" },
        orderBy: { createdAt: "asc" },
      }),
    );
  });
});

describe("store state", () => {
  it.each<Role>(["OWNER", "ADMIN"])("%s with no store → needsLocation", async (role) => {
    membershipFindMany.mockResolvedValue([membership("org1", role)]);
    expect(await resolveOnboardingState(user)).toEqual({
      kind: "needsLocation",
      organizationId: "org1",
      isFreshOrganization: true,
    });
    expect(storeFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId: "org1" },
        orderBy: { createdAt: "asc" },
      }),
    );
  });

  it("with stores → evaluates products organization-wide", async () => {
    membershipFindMany.mockResolvedValue([membership("org1")]);
    storeFindMany.mockResolvedValue([{ id: "s1", status: "active" }]);
    await resolveOnboardingState(user);
    expect(configFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          enabled: true,
          store: { organizationId: "org1" },
          product: { organizationId: "org1", status: "active" },
        },
      }),
    );
  });
});

describe("product state and freshness", () => {
  beforeEach(() => {
    membershipFindMany.mockResolvedValue([membership("org1")]);
    storeFindMany.mockResolvedValue([{ id: "s1", status: "active" }]);
  });

  it("zero products → needsProduct, fresh", async () => {
    productCount.mockResolvedValue(0);
    expect(await resolveOnboardingState(user)).toEqual({
      kind: "needsProduct",
      organizationId: "org1",
      storeId: "s1",
      isFreshOrganization: true,
    });
    expect(productCount).toHaveBeenCalledWith({ where: { organizationId: "org1" } });
  });

  it("products exist but none active+enabled → needsProduct, not fresh", async () => {
    productCount.mockResolvedValue(2);
    expect(await resolveOnboardingState(user)).toMatchObject({
      kind: "needsProduct",
      isFreshOrganization: false,
    });
  });

  it("active enabled product → complete, not fresh", async () => {
    configFindFirst.mockResolvedValue({ id: "cfg1" });
    expect(await resolveOnboardingState(user)).toEqual({
      kind: "complete",
      organizationId: "org1",
      storeId: "s1",
      isFreshOrganization: false,
    });
    expect(productCount).not.toHaveBeenCalled();
  });
});

describe("organization cookie hint", () => {
  const a = membership("orgA");
  const b = membership("orgB", "ADMIN");

  it("A: hint → eligible A resolves A", async () => {
    membershipFindMany.mockResolvedValue([b, a]);
    orgHint.value = "orgA";
    expect(await resolveOnboardingState(user)).toMatchObject({ organizationId: "orgA" });
  });

  it("B: hint → eligible B resolves B", async () => {
    membershipFindMany.mockResolvedValue([a, b]);
    orgHint.value = "orgB";
    expect(await resolveOnboardingState(user)).toMatchObject({ organizationId: "orgB" });
  });

  it("C: foreign organization hint is ignored → oldest eligible", async () => {
    membershipFindMany.mockResolvedValue([a, b]);
    orgHint.value = "orgC";
    expect(await resolveOnboardingState(user)).toMatchObject({ organizationId: "orgA" });
  });

  it("D: hint to a disabled membership is ignored", async () => {
    membershipFindMany.mockResolvedValue([
      a,
      membership("orgB", "OWNER", { status: "disabled" }),
    ]);
    orgHint.value = "orgB";
    expect(await resolveOnboardingState(user)).toMatchObject({ organizationId: "orgA" });
  });

  it("hint to a suspended organization is ignored", async () => {
    membershipFindMany.mockResolvedValue([
      a,
      membership("orgB", "OWNER", { orgStatus: "suspended" }),
    ]);
    orgHint.value = "orgB";
    expect(await resolveOnboardingState(user)).toMatchObject({ organizationId: "orgA" });
  });

  it("hint to an organization where the user is only an operator is ignored", async () => {
    membershipFindMany.mockResolvedValue([a, membership("orgB", "OPERATOR")]);
    orgHint.value = "orgB";
    expect(await resolveOnboardingState(user)).toMatchObject({ organizationId: "orgA" });
  });

  it("only eligible organization wins over an older operator membership", async () => {
    membershipFindMany.mockResolvedValue([membership("orgOp", "OPERATOR"), b]);
    expect(await resolveOnboardingState(user)).toMatchObject({ organizationId: "orgB" });
  });
});

describe("needsProduct store selector", () => {
  beforeEach(() => {
    membershipFindMany.mockResolvedValue([membership("org1")]);
    storeFindMany.mockResolvedValue([
      { id: "s1", status: "active" },
      { id: "s2", status: "active" },
    ]);
  });

  it("uses an accessible current-store hint inside the organization", async () => {
    storeHint.value = "s2";
    resolveStoreAccessMock.mockResolvedValue({ storeId: "s2", organizationId: "org1" });
    expect(await resolveOnboardingState(user)).toMatchObject({ storeId: "s2" });
    expect(resolveStoreAccessMock).toHaveBeenCalledWith(user, "s2");
  });

  it("ignores a store hint from another organization", async () => {
    storeHint.value = "foreign";
    expect(await resolveOnboardingState(user)).toMatchObject({ storeId: "s1" });
    expect(resolveStoreAccessMock).not.toHaveBeenCalled();
  });

  it("ignores a store hint the user cannot access", async () => {
    storeHint.value = "s2";
    resolveStoreAccessMock.mockResolvedValue(null);
    expect(await resolveOnboardingState(user)).toMatchObject({ storeId: "s1" });
  });

  it("falls back to the oldest active store before inactive ones", async () => {
    storeFindMany.mockResolvedValue([
      { id: "old-inactive", status: "inactive" },
      { id: "s2", status: "active" },
    ]);
    expect(await resolveOnboardingState(user)).toMatchObject({ storeId: "s2" });
  });

  it("falls back to the oldest store when none are active", async () => {
    storeFindMany.mockResolvedValue([
      { id: "i1", status: "inactive" },
      { id: "i2", status: "inactive" },
    ]);
    expect(await resolveOnboardingState(user)).toMatchObject({ storeId: "i1" });
  });
});

describe("deprecated adapter for later-slice callers", () => {
  it.each([
    [[], null, { kind: "notEligible" }],
    [[membership("org1")], "none", { kind: "noStore", organizationId: "org1" }],
    [[membership("org1")], "store", { kind: "inProgress", organizationId: "org1", storeId: "s1" }],
    [[membership("org1")], "done", { kind: "completed", organizationId: "org1" }],
  ] as const)("maps state %#", async (rows, setup, expected) => {
    membershipFindMany.mockResolvedValue(rows);
    if (setup !== "none" && setup !== null) {
      storeFindMany.mockResolvedValue([{ id: "s1", status: "active" }]);
    }
    if (setup === "done") configFindFirst.mockResolvedValue({ id: "cfg" });
    expect(await deriveOnboardingEligibility(user)).toMatchObject(expected);
  });
});
