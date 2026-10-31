import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import bcrypt from "bcryptjs";
import { PrismaClient, type QuantityMode } from "@prisma/client";

/**
 * SEED_MODE:
 * - empty   — demo accounts + orgs/subscriptions only (no stores)
 * - explore — Contoso (Business) + Acme Free + Past Due Labs demo tenants
 * - client  — single-shop BuildRight Hardware POS demo (construction / electrical / plumbing)
 *
 * Default: explore (keeps `npm run db:seed` / migrate reset demo-ready).
 */
function loadDotEnv() {
  const path = resolve(process.cwd(), ".env");
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

loadDotEnv();

const prisma = new PrismaClient();

type SeedMode = "empty" | "explore" | "client";

function resolveSeedMode(): SeedMode {
  const raw = (process.env.SEED_MODE ?? "explore").trim().toLowerCase();
  if (raw === "empty") return "empty";
  if (raw === "client") return "client";
  return "explore";
}

/** Stable IDs for deterministic demos / migrations. */
const ORG_CONTOSO = "org_legacy_bkg_demo";
const ORG_ACME_FREE = "org_acme_free_demo";
const ORG_PAST_DUE = "org_past_due_demo";
const ORG_BUILDRIGHT = "org_buildright_client_demo";

async function upsertUser(params: {
  email: string;
  name: string;
  passwordHash: string;
  role?: "admin" | "user";
  platformRole?: "PLATFORM_ADMIN" | null;
}) {
  return prisma.user.upsert({
    where: { email: params.email },
    update: {
      passwordHash: params.passwordHash,
      name: params.name,
      role: params.role ?? "user",
      platformRole: params.platformRole ?? null,
      // User.plan is compatibility-only — not entitlement authority.
      plan: "free",
    },
    create: {
      email: params.email,
      name: params.name,
      passwordHash: params.passwordHash,
      role: params.role ?? "user",
      platformRole: params.platformRole ?? null,
      plan: "free",
    },
  });
}

async function ensureOrg(params: {
  id: string;
  name: string;
  plan: "free" | "standard" | "business";
  subscriptionStatus: "active" | "past_due" | "trialing" | "canceled";
  subscriptionId: string;
}) {
  await prisma.organization.upsert({
    where: { id: params.id },
    update: { name: params.name, status: "active" },
    create: {
      id: params.id,
      name: params.name,
      status: "active",
    },
  });
  await prisma.subscription.upsert({
    where: { organizationId: params.id },
    update: { plan: params.plan, status: params.subscriptionStatus },
    create: {
      id: params.subscriptionId,
      organizationId: params.id,
      plan: params.plan,
      status: params.subscriptionStatus,
    },
  });
}

async function ensureOrgMember(
  organizationId: string,
  userId: string,
  role: "OWNER" | "ADMIN" | "OPERATOR",
) {
  await prisma.organizationMember.upsert({
    where: {
      organizationId_userId: { organizationId, userId },
    },
    update: { role, status: "active" },
    create: { organizationId, userId, role, status: "active" },
  });
}

async function seedContosoExplore(adminId: string, operatorId: string) {
  await ensureOrg({
    id: ORG_CONTOSO,
    name: "Contoso Commerce",
    plan: "business",
    subscriptionStatus: "active",
    subscriptionId: "sub_legacy_bkg_demo",
  });
  await ensureOrgMember(ORG_CONTOSO, adminId, "OWNER");
  await ensureOrgMember(ORG_CONTOSO, operatorId, "OPERATOR");

  let store = await prisma.store.findFirst({
    where: { code: "CONTOSO-01", organizationId: ORG_CONTOSO },
  });
  if (!store) {
    // Migrate legacy DEMO-01 code if present.
    const legacy = await prisma.store.findFirst({
      where: { code: "DEMO-01", organizationId: ORG_CONTOSO },
    });
    if (legacy) {
      store = await prisma.store.update({
        where: { id: legacy.id },
        data: { name: "Contoso HQ", code: "CONTOSO-01" },
      });
    }
  }
  if (!store) {
    store = await prisma.store.create({
      data: {
        name: "Contoso HQ",
        code: "CONTOSO-01",
        organizationId: ORG_CONTOSO,
        createdById: adminId,
        members: {
          create: [
            { userId: adminId, memberRole: "owner" },
            { userId: operatorId, memberRole: "operator" },
          ],
        },
        warehouses: {
          create: [
            {
              organizationId: ORG_CONTOSO,
              name: "Main warehouse",
              type: "main",
              code: "MAIN",
            },
            {
              organizationId: ORG_CONTOSO,
              name: "Satellite warehouse",
              type: "satellite",
              code: "SAT",
            },
          ],
        },
        suppliers: {
          create: { name: "Contoso Supplies", email: "buy@contoso.example" },
        },
        customers: {
          create: {
            name: "Contoso Retail Partner",
            email: "buyer@contoso-partner.example",
          },
        },
      },
    });
  }

  // Second store (Business allows unlimited).
  let east = await prisma.store.findFirst({
    where: { code: "CONTOSO-02", organizationId: ORG_CONTOSO },
  });
  if (!east) {
    east = await prisma.store.create({
      data: {
        name: "Contoso East",
        code: "CONTOSO-02",
        organizationId: ORG_CONTOSO,
        createdById: adminId,
        members: {
          create: [{ userId: adminId, memberRole: "owner" }],
        },
        warehouses: {
          create: [
            {
              organizationId: ORG_CONTOSO,
              name: "East warehouse",
              type: "main",
              code: "EAST",
            },
          ],
        },
      },
    });
  }

  let electronics = await prisma.category.findFirst({
    where: {
      name: "Electronics",
      parentId: null,
      organizationId: ORG_CONTOSO,
    },
  });
  if (!electronics) {
    electronics = await prisma.category.create({
      data: {
        name: "Electronics",
        sortOrder: 0,
        organizationId: ORG_CONTOSO,
      },
    });
  }

  let sku = await prisma.sku.findFirst({
    where: { code: "PRD-DEMO-HEADPHONES", organizationId: ORG_CONTOSO },
  });
  if (!sku) {
    const product = await prisma.product.create({
      data: {
        name: "Contoso Headphones",
        description: "Contoso catalogue item.",
        type: "stocked",
        status: "active",
        organizationId: ORG_CONTOSO,
        categoryId: electronics.id,
        trackingPolicy: "none",
        sku: { create: { code: "PRD-DEMO-HEADPHONES" } },
        storeConfigs: {
          create: {
            storeId: store.id,
            enabled: true,
            salesEnabled: true,
            purchasingEnabled: true,
            reorderPoint: 20,
            reorderQuantity: 50,
          },
        },
      },
      include: { sku: true },
    });
    sku = product.sku!;
  } else {
    await prisma.productStoreConfiguration.upsert({
      where: {
        productId_storeId: {
          productId: sku.productId,
          storeId: store.id,
        },
      },
      update: { enabled: true },
      create: {
        organizationId: ORG_CONTOSO,
        productId: sku.productId,
        storeId: store.id,
        enabled: true,
        salesEnabled: true,
        purchasingEnabled: true,
        reorderPoint: 20,
        reorderQuantity: 50,
      },
    });
  }

  const mainWh = await prisma.warehouse.findFirst({
    where: { storeId: store.id, OR: [{ code: "MAIN" }, { name: "Main warehouse" }] },
  });
  if (mainWh && sku) {
    const existing = await prisma.inventoryBalance.findUnique({
      where: {
        warehouseId_skuId: {
          warehouseId: mainWh.id,
          skuId: sku.id,
        },
      },
    });
    if (!existing) {
      await prisma.$transaction(async (tx) => {
        await tx.inventoryBalance.create({
          data: {
            organizationId: ORG_CONTOSO,
            warehouseId: mainWh.id,
            skuId: sku.id,
            quantityOnHand: 100,
            quantityReserved: 0,
          },
        });
        await tx.stockMovement.create({
          data: {
            organizationId: ORG_CONTOSO,
            warehouseId: mainWh.id,
            skuId: sku.id,
            movementType: "OPENING_STOCK",
            quantityDelta: 100,
            quantityBefore: 0,
            quantityAfter: 100,
            notes: "Explore seed opening stock",
            referenceType: "seed",
            referenceId: "explore",
            createdById: adminId,
          },
        });
      });
    }
  }

  return { store, east };
}

/**
 * Free tenant for entitlement demos:
 * - 0 stores → create first succeeds, second fails (maxStores=1)
 * - OWNER only (1/2 seats) → add one via Team, third fails
 * - Pre-seeded users free-op / free-extra for membership attempts
 */
async function seedAcmeFree(
  freeOwnerId: string,
  _freeOpId: string,
  _freeExtraId: string,
) {
  await ensureOrg({
    id: ORG_ACME_FREE,
    name: "Acme Free Co",
    plan: "free",
    subscriptionStatus: "active",
    subscriptionId: "sub_acme_free_demo",
  });
  await ensureOrgMember(ORG_ACME_FREE, freeOwnerId, "OWNER");
  // Intentionally no stores and no extra org members — limits are demonstrable in UI.
}

type ClientCatalogueItem = {
  code: string;
  name: string;
  category: string;
  unitPrice: number;
  openingQty: number;
  reorderPoint: number;
  quantityMode?: QuantityMode;
  unitLabel?: string;
};

const BUILDRIGHT_CATALOGUE: ClientCatalogueItem[] = [
  {
    code: "HW-BOLT-M10",
    name: "Hex bolt M10 × 50mm (pack of 20)",
    category: "Construction hardware",
    unitPrice: 350,
    openingQty: 80,
    reorderPoint: 15,
  },
  {
    code: "HW-ANG-50",
    name: "Steel angle bracket 50mm",
    category: "Construction hardware",
    unitPrice: 120,
    openingQty: 150,
    reorderPoint: 25,
  },
  {
    code: "HW-NAIL-3",
    name: "Wire nails 3 inch (1kg)",
    category: "Construction hardware",
    unitPrice: 280,
    openingQty: 60,
    reorderPoint: 10,
  },
  {
    code: "EL-SW-1G",
    name: "1-gang light switch (white)",
    category: "Electrical",
    unitPrice: 180,
    openingQty: 100,
    reorderPoint: 20,
  },
  {
    code: "EL-SOCK-13A",
    name: "13A twin socket outlet",
    category: "Electrical",
    unitPrice: 450,
    openingQty: 70,
    reorderPoint: 15,
  },
  {
    code: "EL-CABLE-1.5",
    name: "1.5mm² twin & earth cable (per metre)",
    category: "Electrical",
    unitPrice: 95,
    openingQty: 500,
    reorderPoint: 50,
    quantityMode: "measured",
    unitLabel: "m",
  },
  {
    code: "PL-PIPE-20",
    name: "PVC pressure pipe 20mm × 6m",
    category: "Plumbing",
    unitPrice: 520,
    openingQty: 40,
    reorderPoint: 8,
  },
  {
    code: "PL-ELB-20",
    name: "PVC elbow 20mm",
    category: "Plumbing",
    unitPrice: 45,
    openingQty: 200,
    reorderPoint: 40,
  },
  {
    code: "PL-TAP-BIB",
    name: "Brass bib tap 1/2 inch",
    category: "Plumbing",
    unitPrice: 650,
    openingQty: 35,
    reorderPoint: 8,
  },
  {
    code: "PL-SEAL-PTFE",
    name: "PTFE thread seal tape",
    category: "Plumbing",
    unitPrice: 50,
    openingQty: 120,
    reorderPoint: 25,
  },
];

/**
 * Single-shop client demo: construction hardware + electrical + plumbing.
 * Business plan so Free seat/store limits do not interrupt the walkthrough.
 */
async function seedBuildRightClient(
  ownerId: string,
  managerId: string,
  cashierId: string,
) {
  await ensureOrg({
    id: ORG_BUILDRIGHT,
    name: "BuildRight Hardware",
    plan: "business",
    subscriptionStatus: "active",
    subscriptionId: "sub_buildright_client_demo",
  });
  await ensureOrgMember(ORG_BUILDRIGHT, ownerId, "OWNER");
  await ensureOrgMember(ORG_BUILDRIGHT, managerId, "ADMIN");
  await ensureOrgMember(ORG_BUILDRIGHT, cashierId, "OPERATOR");

  let store = await prisma.store.findFirst({
    where: { code: "BR-MAIN", organizationId: ORG_BUILDRIGHT },
  });
  if (!store) {
    store = await prisma.store.create({
      data: {
        name: "BuildRight Main Shop",
        code: "BR-MAIN",
        organizationId: ORG_BUILDRIGHT,
        createdById: ownerId,
        members: {
          create: [
            { userId: ownerId, memberRole: "owner" },
            { userId: managerId, memberRole: "operator" },
            { userId: cashierId, memberRole: "operator" },
          ],
        },
        warehouses: {
          create: [
            {
              organizationId: ORG_BUILDRIGHT,
              name: "Main counter stock",
              type: "main",
              code: "MAIN",
            },
          ],
        },
        suppliers: {
          create: [
            {
              name: "Nairobi Industrial Supplies",
              email: "orders@nis.example",
              phone: "+254700000001",
            },
            {
              name: "Pipe & Wire Distributors",
              email: "sales@pwd.example",
              phone: "+254700000002",
            },
          ],
        },
        customers: {
          create: [
            {
              name: "Walk-in customer",
              notes: "Default counter buyer — optional on POS sales",
            },
            {
              name: "Kamau Contractors Ltd",
              email: "procurement@kamau-contractors.example",
              phone: "+254711000111",
            },
          ],
        },
      },
    });
  } else {
    const storeMembers: Array<{
      userId: string;
      memberRole: "owner" | "operator";
    }> = [
      { userId: ownerId, memberRole: "owner" },
      { userId: managerId, memberRole: "operator" },
      { userId: cashierId, memberRole: "operator" },
    ];
    for (const { userId, memberRole } of storeMembers) {
      await prisma.storeMember.upsert({
        where: { storeId_userId: { storeId: store.id, userId } },
        update: { memberRole },
        create: { storeId: store.id, userId, memberRole },
      });
    }
  }

  const categoryIds = new Map<string, string>();
  for (const [index, name] of [
    "Construction hardware",
    "Electrical",
    "Plumbing",
  ].entries()) {
    let cat = await prisma.category.findFirst({
      where: { organizationId: ORG_BUILDRIGHT, name, parentId: null },
    });
    if (!cat) {
      cat = await prisma.category.create({
        data: {
          organizationId: ORG_BUILDRIGHT,
          name,
          sortOrder: index,
        },
      });
    }
    categoryIds.set(name, cat.id);
  }

  const warehouse = await prisma.warehouse.findFirst({
    where: { storeId: store.id, code: "MAIN" },
  });
  if (!warehouse) {
    throw new Error("BuildRight main warehouse missing after store create.");
  }

  for (const item of BUILDRIGHT_CATALOGUE) {
    const categoryId = categoryIds.get(item.category);
    if (!categoryId) continue;

    let sku = await prisma.sku.findFirst({
      where: { organizationId: ORG_BUILDRIGHT, code: item.code },
    });

    if (!sku) {
      const product = await prisma.product.create({
        data: {
          organizationId: ORG_BUILDRIGHT,
          name: item.name,
          description: `${item.category} — BuildRight demo catalogue`,
          type: "stocked",
          status: "active",
          categoryId,
          trackingPolicy: "none",
          isSellable: true,
          isPurchasable: true,
          isStockable: true,
          quantityMode:
            "quantityMode" in item && item.quantityMode === "measured"
              ? "measured"
              : "discrete",
          unitLabel:
            "unitLabel" in item && typeof item.unitLabel === "string"
              ? item.unitLabel
              : "pcs",
          sku: {
            create: {
              code: item.code,
            },
          },
          storeConfigs: {
            create: {
              storeId: store.id,
              enabled: true,
              salesEnabled: true,
              purchasingEnabled: true,
              reorderPoint: item.reorderPoint,
              reorderQuantity: item.reorderPoint * 2,
            },
          },
        },
        include: { sku: true },
      });
      sku = product.sku!;
    } else {
      await prisma.product.update({
        where: { id: sku.productId },
        data: {
          quantityMode:
            "quantityMode" in item && item.quantityMode === "measured"
              ? "measured"
              : "discrete",
          unitLabel:
            "unitLabel" in item && typeof item.unitLabel === "string"
              ? item.unitLabel
              : "pcs",
        },
      });
      await prisma.productStoreConfiguration.upsert({
        where: {
          productId_storeId: {
            productId: sku.productId,
            storeId: store.id,
          },
        },
        update: {
          enabled: true,
          salesEnabled: true,
          purchasingEnabled: true,
          reorderPoint: item.reorderPoint,
        },
        create: {
          organizationId: ORG_BUILDRIGHT,
          productId: sku.productId,
          storeId: store.id,
          enabled: true,
          salesEnabled: true,
          purchasingEnabled: true,
          reorderPoint: item.reorderPoint,
          reorderQuantity: item.reorderPoint * 2,
        },
      });
    }

    await prisma.storeSkuSellPrice.upsert({
      where: { storeId_skuId: { storeId: store.id, skuId: sku.id } },
      update: { unitPrice: item.unitPrice },
      create: {
        organizationId: ORG_BUILDRIGHT,
        storeId: store.id,
        skuId: sku.id,
        unitPrice: item.unitPrice,
      },
    });

    const balance = await prisma.inventoryBalance.findUnique({
      where: {
        warehouseId_skuId: {
          warehouseId: warehouse.id,
          skuId: sku.id,
        },
      },
    });
    if (!balance) {
      await prisma.$transaction(async (tx) => {
        await tx.inventoryBalance.create({
          data: {
            organizationId: ORG_BUILDRIGHT,
            warehouseId: warehouse.id,
            skuId: sku.id,
            quantityOnHand: item.openingQty,
            quantityReserved: 0,
          },
        });
        await tx.stockMovement.create({
          data: {
            organizationId: ORG_BUILDRIGHT,
            warehouseId: warehouse.id,
            skuId: sku.id,
            movementType: "OPENING_STOCK",
            quantityDelta: item.openingQty,
            quantityBefore: 0,
            quantityAfter: item.openingQty,
            notes: "BuildRight client seed opening stock",
            referenceType: "seed",
            referenceId: "client",
            createdById: ownerId,
          },
        });
      });
    }
  }

  // Synthetic retail barcodes for till / inventory scan demos (not manufacturer inventory).
  const demoBarcodes: Array<{
    code: string;
    value: string;
    symbology: "EAN_13" | "CODE_128" | "OTHER";
  }> = [
    { code: "EL-SW-1G", value: "5901234123457", symbology: "EAN_13" },
    { code: "EL-SOCK-13A", value: "5901234123462", symbology: "EAN_13" },
    { code: "EL-CABLE-1.5", value: "BR-CABLE-1.5MM", symbology: "CODE_128" },
    { code: "HW-BOLT-M10", value: "BR-HW-BOLT-M10", symbology: "CODE_128" },
  ];
  for (const row of demoBarcodes) {
    const sku = await prisma.sku.findFirst({
      where: { organizationId: ORG_BUILDRIGHT, code: row.code },
      select: { id: true },
    });
    if (!sku) continue;
    await prisma.productBarcode.upsert({
      where: {
        organizationId_value: {
          organizationId: ORG_BUILDRIGHT,
          value: row.value,
        },
      },
      update: { skuId: sku.id, symbology: row.symbology, source: "IMPORT" },
      create: {
        organizationId: ORG_BUILDRIGHT,
        skuId: sku.id,
        value: row.value,
        symbology: row.symbology,
        source: "IMPORT",
      },
    });
  }

  return store;
}

/** Business plan with past_due → effective Free entitlements. */
async function seedPastDue(ownerId: string) {
  await ensureOrg({
    id: ORG_PAST_DUE,
    name: "Past Due Labs",
    plan: "business",
    subscriptionStatus: "past_due",
    subscriptionId: "sub_past_due_demo",
  });
  await ensureOrgMember(ORG_PAST_DUE, ownerId, "OWNER");

  let store = await prisma.store.findFirst({
    where: { code: "PASTDUE-01", organizationId: ORG_PAST_DUE },
  });
  if (!store) {
    store = await prisma.store.create({
      data: {
        name: "Past Due Shop",
        code: "PASTDUE-01",
        organizationId: ORG_PAST_DUE,
        createdById: ownerId,
        members: {
          create: [{ userId: ownerId, memberRole: "owner" }],
        },
        warehouses: {
          create: [
            {
              organizationId: ORG_PAST_DUE,
              name: "Main",
              type: "main",
              code: "PD-MAIN",
            },
          ],
        },
      },
    });
  }
  return store;
}

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error(
      "DATABASE_URL is missing. Copy .env.example → .env and use port 5435.",
    );
  }

  const mode = resolveSeedMode();
  const passwordHash = await bcrypt.hash("12345678", 12);

  console.log(`Seed mode: ${mode}`);
  console.log("Password for all seeded accounts: 12345678");

  if (mode === "client") {
    const owner = await upsertUser({
      email: "owner@buildright.local",
      name: "BuildRight Owner",
      passwordHash,
      role: "admin",
    });
    const manager = await upsertUser({
      email: "manager@buildright.local",
      name: "BuildRight Manager",
      passwordHash,
      role: "admin",
    });
    const cashier = await upsertUser({
      email: "cashier@buildright.local",
      name: "BuildRight Cashier",
      passwordHash,
      role: "user",
    });

    const store = await seedBuildRightClient(owner.id, manager.id, cashier.id);

    console.log("BuildRight Hardware (Business / single shop — client POS demo)");
    console.log("  owner@buildright.local     OWNER");
    console.log("  manager@buildright.local   ADMIN");
    console.log("  cashier@buildright.local   OPERATOR (till)");
    console.log(`Store: ${store.name} (${store.code})`);
    console.log(
      `Catalogue: ${BUILDRIGHT_CATALOGUE.length} SKUs with sell prices + opening stock`,
    );
    console.log(
      "Barcodes: 5901234123457 (switch), 5901234123462 (socket), BR-CABLE-1.5MM (measured)",
    );
    console.log(
      "Demo path: login → workspace → Till (scan barcode 5901234123457 or SKU EL-SW-1G)",
    );
    return;
  }

  const admin = await upsertUser({
    email: "admin@bkg.local",
    name: "Contoso Owner",
    passwordHash,
    role: "admin",
    platformRole: "PLATFORM_ADMIN",
  });
  const operator = await upsertUser({
    email: "operator@bkg.local",
    name: "Contoso Operator",
    passwordHash,
  });
  const freeOwner = await upsertUser({
    email: "free-owner@bkg.local",
    name: "Acme Free Owner",
    passwordHash,
  });
  const freeOp = await upsertUser({
    email: "free-op@bkg.local",
    name: "Acme Seat Candidate",
    passwordHash,
  });
  const freeExtra = await upsertUser({
    email: "free-extra@bkg.local",
    name: "Acme Extra Candidate",
    passwordHash,
  });
  const pastDueOwner = await upsertUser({
    email: "past-due@bkg.local",
    name: "Past Due Owner",
    passwordHash,
  });

  console.log("  Contoso Commerce (Business / active)");
  console.log("    admin@bkg.local          OWNER");
  console.log("    operator@bkg.local       OPERATOR");
  console.log("  Acme Free Co (Free / active) — store & seat limits");
  console.log("    free-owner@bkg.local     OWNER (no store yet)");
  console.log("    free-op@bkg.local        registered, not a member yet");
  console.log("    free-extra@bkg.local     registered, not a member yet");
  console.log("  Past Due Labs (Business / past_due → Free entitlements)");
  console.log("    past-due@bkg.local       OWNER");

  // Always ensure org skeletons so empty mode still has tenants.
  await ensureOrg({
    id: ORG_CONTOSO,
    name: "Contoso Commerce",
    plan: "business",
    subscriptionStatus: "active",
    subscriptionId: "sub_legacy_bkg_demo",
  });
  await ensureOrgMember(ORG_CONTOSO, admin.id, "OWNER");
  await ensureOrgMember(ORG_CONTOSO, operator.id, "OPERATOR");
  await seedAcmeFree(freeOwner.id, freeOp.id, freeExtra.id);
  await ensureOrg({
    id: ORG_PAST_DUE,
    name: "Past Due Labs",
    plan: "business",
    subscriptionStatus: "past_due",
    subscriptionId: "sub_past_due_demo",
  });
  await ensureOrgMember(ORG_PAST_DUE, pastDueOwner.id, "OWNER");

  if (mode === "empty") {
    console.log("Empty seed: orgs + subscriptions + members only (no stores).");
    return;
  }

  const { store, east } = await seedContosoExplore(admin.id, operator.id);
  const pastDueStore = await seedPastDue(pastDueOwner.id);

  console.log(`Contoso stores: ${store.name}, ${east.name}`);
  console.log(`Past Due store: ${pastDueStore.name}`);
  console.log(
    "Acme Free: no stores yet — login as free-owner → Create store (1st ok, 2nd blocked).",
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
