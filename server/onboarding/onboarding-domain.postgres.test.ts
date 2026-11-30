/**
 * Slices 1 & 2 — checklist and onboarding eligibility query semantics against
 * real Postgres rows (integration). Skips when the database is unreachable.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type {
  BillingPlan,
  OrganizationMemberRole,
  OrganizationMemberStatus,
  OrganizationStatus,
  ProductStatus,
  StockMovementType,
  SubscriptionStatus,
} from "@prisma/client";

const cookieHints = vi.hoisted(() => ({
  organization: null as string | null,
  store: null as string | null,
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) => {
      const value =
        name === "bkg_current_organization"
          ? cookieHints.organization
          : name === "bkg_current_store"
            ? cookieHints.store
            : null;
      return value ? { value } : undefined;
    },
  })),
}));

import { prisma } from "@/server/db/client";
import { getStoreSetupChecklist } from "@/server/onboarding/setup-checklist";
import { resolveOnboardingState } from "@/server/onboarding/onboarding-eligibility";

process.env.DATABASE_URL ??=
  "postgresql://bkg:bkg@localhost:5435/bkg_stock?schema=public";

const tag = `vitest-onb-${Date.now()}`;
const createdUserIds: string[] = [];
const createdOrgIds: string[] = [];
let dbUnavailable = false;
let seq = 0;

async function makeUser(): Promise<string> {
  const user = await prisma.user.create({
    data: { email: `${tag}-${seq++}@example.test`, name: "Onboarding Test" },
    select: { id: true },
  });
  createdUserIds.push(user.id);
  return user.id;
}

async function makeOrg(
  opts: {
    status?: OrganizationStatus | undefined;
    plan?: BillingPlan | undefined;
    subscriptionStatus?: SubscriptionStatus | undefined;
  } = {},
): Promise<string> {
  const org = await prisma.organization.create({
    data: {
      name: `${tag}-org-${seq++}`,
      status: opts.status ?? "active",
      subscription: {
        create: {
          plan: opts.plan ?? "free",
          status: opts.subscriptionStatus ?? "active",
        },
      },
    },
    select: { id: true },
  });
  createdOrgIds.push(org.id);
  return org.id;
}

async function addMember(
  organizationId: string,
  userId: string,
  role: OrganizationMemberRole | undefined = "OWNER",
  status: OrganizationMemberStatus | undefined = "active",
) {
  await prisma.organizationMember.create({
    data: { organizationId, userId, role, status },
  });
}

async function makeStore(organizationId: string, userId: string) {
  const store = await prisma.store.create({
    data: {
      organizationId,
      name: `${tag}-store-${seq++}`,
      createdById: userId,
      members: { create: { userId, memberRole: "owner" } },
      warehouses: { create: { organizationId, name: "Main warehouse", type: "main" } },
    },
    select: { id: true, warehouses: { select: { id: true } } },
  });
  return { storeId: store.id, warehouseId: store.warehouses[0]!.id };
}

async function makeProduct(organizationId: string, status: ProductStatus) {
  const product = await prisma.product.create({
    data: {
      organizationId,
      name: `${tag}-product-${seq}`,
      status,
      sku: { create: { code: `${tag}-SKU-${seq++}`.toUpperCase() } },
    },
    select: { id: true, sku: { select: { id: true } } },
  });
  return { productId: product.id, skuId: product.sku!.id };
}

async function configure(productId: string, storeId: string, enabled = true) {
  const { organizationId } = await prisma.product.findUniqueOrThrow({
    where: { id: productId },
    select: { organizationId: true },
  });
  await prisma.productStoreConfiguration.create({
    data: { organizationId, productId, storeId, enabled },
  });
}

async function movement(
  warehouseId: string,
  skuId: string,
  createdById: string,
  movementType: StockMovementType,
) {
  const { store } = await prisma.warehouse.findUniqueOrThrow({
    where: { id: warehouseId },
    select: { store: { select: { organizationId: true } } },
  });
  await prisma.stockMovement.create({
    data: {
      organizationId: store.organizationId,
      warehouseId,
      skuId,
      createdById,
      movementType,
      quantityDelta: 5,
      quantityBefore: 0,
      quantityAfter: 5,
    },
  });
}

/** Owner + organization + one store — the common starting point. */
async function ownedStore(
  orgOpts?: Parameters<typeof makeOrg>[0],
) {
  const userId = await makeUser();
  const organizationId = await makeOrg(orgOpts);
  await addMember(organizationId, userId);
  const store = await makeStore(organizationId, userId);
  return { userId, organizationId, ...store };
}

async function checklistStep(storeId: string, id: "catalogue" | "stock") {
  const checklist = await getStoreSetupChecklist(storeId);
  return checklist.steps.find((s) => s.id === id)!.done;
}

beforeAll(async () => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "ProductStoreConfiguration" LIMIT 1`;
  } catch {
    dbUnavailable = true;
  }
}, 15_000);

afterAll(async () => {
  if (dbUnavailable || createdOrgIds.length === 0) return;
  const inOrgs = { in: createdOrgIds };
  await prisma.stockMovement.deleteMany({
    where: { warehouse: { store: { organizationId: inOrgs } } },
  });
  await prisma.productStoreConfiguration.deleteMany({
    where: { store: { organizationId: inOrgs } },
  });
  await prisma.sku.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.product.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.warehouse.deleteMany({
    where: { store: { organizationId: inOrgs } },
  });
  await prisma.store.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.organization.deleteMany({ where: { id: inOrgs } });
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
}, 30_000);

describe("SetupChecklist catalogue step (Postgres)", () => {
  it("no products → incomplete", async ({ skip }) => {
    if (dbUnavailable) skip();
    const { storeId } = await ownedStore();
    expect(await checklistStep(storeId, "catalogue")).toBe(false);
  });

  it.for<ProductStatus>(["draft", "archived", "inactive"])(
    "%s product enabled → incomplete",
    async (status, { skip }) => {
      if (dbUnavailable) skip();
      const { organizationId, storeId } = await ownedStore();
      const { productId } = await makeProduct(organizationId, status);
      await configure(productId, storeId);
      expect(await checklistStep(storeId, "catalogue")).toBe(false);
    },
  );

  it("active product with disabled store config → incomplete", async ({ skip }) => {
    if (dbUnavailable) skip();
    const { organizationId, storeId } = await ownedStore();
    const { productId } = await makeProduct(organizationId, "active");
    await configure(productId, storeId, false);
    expect(await checklistStep(storeId, "catalogue")).toBe(false);
  });

  it("active product enabled → complete", async ({ skip }) => {
    if (dbUnavailable) skip();
    const { organizationId, storeId } = await ownedStore();
    const { productId } = await makeProduct(organizationId, "active");
    await configure(productId, storeId);
    expect(await checklistStep(storeId, "catalogue")).toBe(true);
  });

  it("active product enabled only in another store → incomplete here", async ({ skip }) => {
    if (dbUnavailable) skip();
    const { userId, organizationId, storeId } = await ownedStore();
    const other = await makeStore(organizationId, userId);
    const { productId } = await makeProduct(organizationId, "active");
    await configure(productId, other.storeId);
    expect(await checklistStep(storeId, "catalogue")).toBe(false);
    expect(await checklistStep(other.storeId, "catalogue")).toBe(true);
  });
});

describe("SetupChecklist stock step (Postgres)", () => {
  it("no stock movements → incomplete", async ({ skip }) => {
    if (dbUnavailable) skip();
    const { organizationId, storeId } = await ownedStore();
    const { productId } = await makeProduct(organizationId, "active");
    await configure(productId, storeId);
    expect(await checklistStep(storeId, "stock")).toBe(false);
  });

  it.for<StockMovementType>(["RECEIPT", "ADJUSTMENT", "TRANSFER_IN", "SALE"])(
    "%s movement only → incomplete",
    async (type, { skip }) => {
      if (dbUnavailable) skip();
      const { userId, organizationId, storeId, warehouseId } = await ownedStore();
      const { productId, skuId } = await makeProduct(organizationId, "active");
      await configure(productId, storeId);
      await movement(warehouseId, skuId, userId, type);
      expect(await checklistStep(storeId, "stock")).toBe(false);
    },
  );

  it("opening stock for an enabled product → complete", async ({ skip }) => {
    if (dbUnavailable) skip();
    const { userId, organizationId, storeId, warehouseId } = await ownedStore();
    const { productId, skuId } = await makeProduct(organizationId, "active");
    await configure(productId, storeId);
    await movement(warehouseId, skuId, userId, "OPENING_STOCK");
    expect(await checklistStep(storeId, "stock")).toBe(true);
  });

  it("opening stock for a product with no config in this store → incomplete", async ({ skip }) => {
    if (dbUnavailable) skip();
    const { userId, organizationId, storeId, warehouseId } = await ownedStore();
    const { skuId } = await makeProduct(organizationId, "active");
    await movement(warehouseId, skuId, userId, "OPENING_STOCK");
    expect(await checklistStep(storeId, "stock")).toBe(false);
  });

  it("opening stock for a product disabled in this store → incomplete", async ({ skip }) => {
    if (dbUnavailable) skip();
    const { userId, organizationId, storeId, warehouseId } = await ownedStore();
    const { productId, skuId } = await makeProduct(organizationId, "active");
    await configure(productId, storeId, false);
    await movement(warehouseId, skuId, userId, "OPENING_STOCK");
    expect(await checklistStep(storeId, "stock")).toBe(false);
  });

  it("opening stock in another store's warehouse → incomplete here", async ({ skip }) => {
    if (dbUnavailable) skip();
    const { userId, organizationId, storeId } = await ownedStore();
    const other = await makeStore(organizationId, userId);
    const { productId, skuId } = await makeProduct(organizationId, "active");
    await configure(productId, storeId);
    await configure(productId, other.storeId);
    await movement(other.warehouseId, skuId, userId, "OPENING_STOCK");
    expect(await checklistStep(storeId, "stock")).toBe(false);
    expect(await checklistStep(other.storeId, "stock")).toBe(true);
  });
});

describe("SetupChecklist recommendedNext (Postgres)", () => {
  it("follows catalogue → stock → team as rows are added", async ({ skip }) => {
    if (dbUnavailable) skip();
    const { userId, organizationId, storeId, warehouseId } = await ownedStore();
    expect((await getStoreSetupChecklist(storeId)).recommendedNext?.id).toBe("catalogue");

    const { productId, skuId } = await makeProduct(organizationId, "active");
    await configure(productId, storeId);
    expect((await getStoreSetupChecklist(storeId)).recommendedNext?.id).toBe("stock");

    await movement(warehouseId, skuId, userId, "OPENING_STOCK");
    expect((await getStoreSetupChecklist(storeId)).recommendedNext?.id).toBe("team");
  });
});

describe("onboarding eligibility (Postgres)", () => {
  function asUser(id: string) {
    cookieHints.organization = null;
    cookieHints.store = null;
    return { id, role: "user" as const };
  }

  it("OWNER with no store → needsLocation, fresh", async ({ skip }) => {
    if (dbUnavailable) skip();
    const userId = await makeUser();
    const organizationId = await makeOrg();
    await addMember(organizationId, userId);
    expect(await resolveOnboardingState(asUser(userId))).toEqual({
      kind: "needsLocation",
      organizationId,
      isFreshOrganization: true,
    });
  });

  it.for<
    [
      string,
      {
        role?: OrganizationMemberRole;
        status?: OrganizationMemberStatus;
        orgStatus?: OrganizationStatus;
      },
    ]
  >([
    ["operator", { role: "OPERATOR" }],
    ["disabled member", { status: "disabled" }],
    ["pending organization", { orgStatus: "pending" }],
    ["suspended organization", { orgStatus: "suspended" }],
  ])("%s → notApplicable", async ([, opts], { skip }) => {
    if (dbUnavailable) skip();
    const userId = await makeUser();
    const organizationId = await makeOrg({ status: opts.orgStatus });
    await addMember(organizationId, userId, opts.role, opts.status);
    await makeStore(organizationId, userId);
    expect(await resolveOnboardingState(asUser(userId))).toEqual({
      kind: "notApplicable",
    });
  });

  it("store + zero products → needsProduct, fresh", async ({ skip }) => {
    if (dbUnavailable) skip();
    const { userId, organizationId, storeId } = await ownedStore();
    expect(await resolveOnboardingState(asUser(userId))).toEqual({
      kind: "needsProduct",
      organizationId,
      storeId,
      isFreshOrganization: true,
    });
  });

  it("store + draft product only → needsProduct, not fresh", async ({ skip }) => {
    if (dbUnavailable) skip();
    const { userId, organizationId, storeId } = await ownedStore();
    const { productId } = await makeProduct(organizationId, "draft");
    await configure(productId, storeId);
    expect(await resolveOnboardingState(asUser(userId))).toMatchObject({
      kind: "needsProduct",
      isFreshOrganization: false,
    });
  });

  it("active product not enabled anywhere → needsProduct, not fresh", async ({ skip }) => {
    if (dbUnavailable) skip();
    const { userId, organizationId, storeId } = await ownedStore();
    const { productId } = await makeProduct(organizationId, "active");
    await configure(productId, storeId, false);
    expect(await resolveOnboardingState(asUser(userId))).toMatchObject({
      kind: "needsProduct",
      isFreshOrganization: false,
    });
  });

  it("active enabled product → complete, not fresh", async ({ skip }) => {
    if (dbUnavailable) skip();
    const { userId, organizationId, storeId } = await ownedStore();
    const { productId } = await makeProduct(organizationId, "active");
    await configure(productId, storeId);
    expect(await resolveOnboardingState(asUser(userId))).toEqual({
      kind: "complete",
      organizationId,
      storeId,
      isFreshOrganization: false,
    });
  });

  it("draft in Store A, active enabled in Store B → complete", async ({ skip }) => {
    if (dbUnavailable) skip();
    const { userId, organizationId, storeId } = await ownedStore();
    const storeB = await makeStore(organizationId, userId);
    const draft = await makeProduct(organizationId, "draft");
    await configure(draft.productId, storeId);
    const active = await makeProduct(organizationId, "active");
    await configure(active.productId, storeB.storeId);
    expect(await resolveOnboardingState(asUser(userId))).toMatchObject({
      kind: "complete",
    });
  });

  it("two stores with no active enabled product → needsProduct", async ({ skip }) => {
    if (dbUnavailable) skip();
    const { userId, organizationId, storeId } = await ownedStore();
    const storeB = await makeStore(organizationId, userId);
    const draft = await makeProduct(organizationId, "draft");
    await configure(draft.productId, storeId);
    await configure(draft.productId, storeB.storeId);
    expect(await resolveOnboardingState(asUser(userId))).toMatchObject({
      kind: "needsProduct",
      storeId,
    });
  });

  it("another organization's product cannot be enabled in this store and never completes it", async ({ skip }) => {
    if (dbUnavailable) skip();
    const { userId, storeId } = await ownedStore();
    const foreignOrg = await makeOrg();
    const foreign = await makeProduct(foreignOrg, "active");
    await expect(configure(foreign.productId, storeId)).rejects.toMatchObject({ code: "P2003" });
    expect(await resolveOnboardingState(asUser(userId))).toMatchObject({
      kind: "needsProduct",
    });
  });

  it("current-store hint selects that store; a foreign store hint is ignored", async ({ skip }) => {
    if (dbUnavailable) skip();
    const { userId, organizationId, storeId } = await ownedStore();
    const storeB = await makeStore(organizationId, userId);
    const foreign = await ownedStore();
    const user = asUser(userId);

    cookieHints.store = storeB.storeId;
    expect(await resolveOnboardingState(user)).toMatchObject({ storeId: storeB.storeId });

    cookieHints.store = foreign.storeId;
    expect(await resolveOnboardingState(user)).toMatchObject({ storeId });
  });

  it("organization hint: member orgs honoured, foreign org ignored", async ({ skip }) => {
    if (dbUnavailable) skip();
    const userId = await makeUser();
    const orgA = await makeOrg();
    const orgB = await makeOrg();
    await addMember(orgA, userId, "OWNER");
    await addMember(orgB, userId, "ADMIN");
    const foreign = await ownedStore();
    const user = asUser(userId);

    cookieHints.organization = orgA;
    expect(await resolveOnboardingState(user)).toMatchObject({ organizationId: orgA });
    cookieHints.organization = orgB;
    expect(await resolveOnboardingState(user)).toMatchObject({ organizationId: orgB });
    cookieHints.organization = foreign.organizationId;
    expect(await resolveOnboardingState(user)).toMatchObject({ organizationId: orgA });
  });

  it("Free, Business and past-due Business give identical states for identical data", async ({ skip }) => {
    if (dbUnavailable) skip();
    const plans = [
      { plan: "free" as const, subscriptionStatus: "active" as const },
      { plan: "business" as const, subscriptionStatus: "active" as const },
      { plan: "business" as const, subscriptionStatus: "past_due" as const },
    ];
    const kinds: string[] = [];
    for (const opts of plans) {
      const { userId, organizationId, storeId } = await ownedStore(opts);
      const empty = await resolveOnboardingState(asUser(userId));
      const { productId } = await makeProduct(organizationId, "active");
      await configure(productId, storeId);
      const done = await resolveOnboardingState(asUser(userId));
      kinds.push(`${empty.kind}/${done.kind}`);
    }
    expect(kinds).toEqual([
      "needsProduct/complete",
      "needsProduct/complete",
      "needsProduct/complete",
    ]);
  });
});
