import { createHash } from "node:crypto";
import type { SetupWorkflowStage } from "@prisma/client";
import { prisma } from "@/server/db/client";
import { getOrganizationBilling } from "@/server/billing/entitlements";
import { MAX_IMPORT_ROWS } from "@/server/catalogue/product-import-service";
import { parseCsv } from "@/lib/catalogue/csv";
import type {
  ProposalAction,
  ProposalBlockedItem,
  ProposalSnapshot,
  SetupRequirements,
} from "@/server/setup-agent/types";

function deterministicStoreCode(
  sessionId: string,
  version: number,
  storeKey: string,
): string {
  const digest = createHash("sha256")
    .update(`${sessionId}:${version}:${storeKey}`)
    .digest("hex")
    .slice(0, 8)
    .toUpperCase();
  const keyPart = storeKey.replace(/[^a-zA-Z0-9]/g, "").slice(0, 12).toUpperCase();
  return `SA${version}${keyPart}${digest}`.slice(0, 32);
}

export function sha256Text(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

async function assertStoreInOrg(
  organizationId: string,
  storeId: string,
): Promise<boolean> {
  const store = await prisma.store.findFirst({
    where: { id: storeId, organizationId },
    select: { id: true },
  });
  return Boolean(store);
}

async function resolveSkuByCode(
  organizationId: string,
  skuCode: string,
): Promise<{ id: string; code: string } | null> {
  return prisma.sku.findFirst({
    where: {
      organizationId,
      code: { equals: skuCode, mode: "insensitive" },
    },
    select: { id: true, code: true },
  });
}

async function resolveMainWarehouse(
  storeId: string,
  organizationId: string,
  warehouseId?: string,
): Promise<{ id: string } | null> {
  if (warehouseId) {
    return prisma.warehouse.findFirst({
      where: { id: warehouseId, storeId, organizationId, status: "active" },
      select: { id: true },
    });
  }
  return prisma.warehouse.findFirst({
    where: { storeId, organizationId, status: "active", type: "main" },
    select: { id: true },
    orderBy: { createdAt: "asc" },
  });
}

async function buildOrgStructureActions(params: {
  organizationId: string;
  requirements: SetupRequirements;
  sessionId: string;
  version: number;
  billing: NonNullable<Awaited<ReturnType<typeof getOrganizationBilling>>>;
}): Promise<{
  actions: ProposalAction[];
  blocked: ProposalBlockedItem[];
  warnings: string[];
}> {
  const actions: ProposalAction[] = [];
  const blocked: ProposalBlockedItem[] = [];
  const warnings: string[] = [];

  const existingStores = await prisma.store.findMany({
    where: { organizationId: params.organizationId },
    select: { id: true, name: true, code: true },
  });
  const existingById = new Map(existingStores.map((s) => [s.id, s]));
  const existingCodes = new Set(
    existingStores.map((s) => s.code).filter((c): c is string => Boolean(c)),
  );

  const storeKeyToActionKey = new Map<string, string>();
  let remainingStoreSlots =
    params.billing.maxStores == null
      ? Number.POSITIVE_INFINITY
      : Math.max(0, params.billing.maxStores - params.billing.storeCount);

  for (const store of params.requirements.stores) {
    const actionKey = `create_store:${store.key}`;
    if (remainingStoreSlots <= 0) {
      blocked.push({
        code: "STORE_LIMIT",
        message: `Your ${params.billing.effectivePlan} plan allows ${params.billing.maxStores} store${params.billing.maxStores === 1 ? "" : "s"}. Upgrade to add more.`,
        relatedKey: store.key,
      });
      continue;
    }

    const code =
      store.code && !existingCodes.has(store.code)
        ? store.code
        : deterministicStoreCode(params.sessionId, params.version, store.key);

    if (store.code && existingCodes.has(store.code)) {
      warnings.push(
        `Store code "${store.code}" is already in use; using generated code "${code}" instead.`,
      );
    }
    if (existingCodes.has(code)) {
      blocked.push({
        code: "STORE_CODE_CONFLICT",
        message: `Could not allocate a unique store code for "${store.name}".`,
        relatedKey: store.key,
      });
      continue;
    }

    existingCodes.add(code);
    storeKeyToActionKey.set(store.key, actionKey);
    actions.push({
      key: actionKey,
      type: "create_store",
      input: {
        name: store.name,
        code,
        organizationId: params.organizationId,
      },
    });
    remainingStoreSlots -= 1;
  }

  const assignmentEmails = [
    ...new Set(
      params.requirements.assignments.map((a) => a.email.toLowerCase()),
    ),
  ];
  const existingMembers = assignmentEmails.length
    ? await prisma.organizationMember.findMany({
        where: {
          organizationId: params.organizationId,
          status: "active",
          user: { email: { in: assignmentEmails } },
        },
        select: { user: { select: { email: true } } },
      })
    : [];
  const alreadyMemberEmails = new Set(
    existingMembers.map((m) => m.user.email.toLowerCase()),
  );

  let projectedNewSeats = 0;
  const seatBudget =
    params.billing.maxSeats == null
      ? Number.POSITIVE_INFINITY
      : Math.max(0, params.billing.maxSeats - params.billing.seatCount);

  for (const assignment of params.requirements.assignments) {
    const email = assignment.email.toLowerCase();
    let storeActionKey: string | undefined;
    let existingStoreId: string | undefined;

    if (assignment.storeKey) {
      storeActionKey = storeKeyToActionKey.get(assignment.storeKey);
      if (!storeActionKey) {
        blocked.push({
          code: "ASSIGN_STORE_BLOCKED",
          message: `Cannot assign ${email}: store "${assignment.storeKey}" is not in the executable proposal.`,
          relatedKey: assignment.storeKey,
        });
        continue;
      }
    } else if (assignment.existingStoreId) {
      if (!existingById.has(assignment.existingStoreId)) {
        blocked.push({
          code: "ASSIGN_STORE_UNKNOWN",
          message: `Cannot assign ${email}: store is not in this organization.`,
          relatedKey: assignment.existingStoreId,
        });
        continue;
      }
      existingStoreId = assignment.existingStoreId;
    }

    const needsSeat = !alreadyMemberEmails.has(email);
    if (needsSeat && projectedNewSeats + 1 > seatBudget) {
      blocked.push({
        code: "SEAT_LIMIT",
        message: `Your ${params.billing.effectivePlan} plan allows ${params.billing.maxSeats} team seats. Upgrade to add more.`,
        relatedKey: email,
      });
      continue;
    }

    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, role: true, status: true },
    });
    if (!user) {
      blocked.push({
        code: "USER_NOT_REGISTERED",
        message: `No account found for ${email}. They must register first.`,
        relatedKey: email,
      });
      continue;
    }
    if (user.status !== "active") {
      blocked.push({
        code: "USER_INACTIVE",
        message: `Account ${email} is not active.`,
        relatedKey: email,
      });
      continue;
    }

    if (needsSeat) {
      projectedNewSeats += 1;
      alreadyMemberEmails.add(email);
    }

    actions.push({
      key: `assign:${email}:${storeActionKey ?? existingStoreId}`,
      type: "assign_store_member",
      input: {
        email,
        memberRole: assignment.memberRole,
        ...(storeActionKey ? { storeActionKey } : {}),
        ...(existingStoreId ? { existingStoreId } : {}),
      },
    });
  }

  if (actions.length === 0 && blocked.length === 0) {
    warnings.push("No stores or assignments requested.");
  }

  return { actions, blocked, warnings };
}

async function buildCatalogueActions(params: {
  organizationId: string;
  requirements: SetupRequirements;
}): Promise<{
  actions: ProposalAction[];
  blocked: ProposalBlockedItem[];
  warnings: string[];
  catalogueRows?: number;
}> {
  const actions: ProposalAction[] = [];
  const blocked: ProposalBlockedItem[] = [];
  const warnings: string[] = [];
  const catalogue = params.requirements.catalogue;

  if (!catalogue) {
    warnings.push("No catalogue import configured for this stage.");
    return { actions, blocked, warnings };
  }

  if (!(await assertStoreInOrg(params.organizationId, catalogue.storeId))) {
    blocked.push({
      code: "CATALOGUE_STORE_UNKNOWN",
      message: "Catalogue target store is not in this organization.",
      relatedKey: catalogue.storeId,
    });
    return { actions, blocked, warnings };
  }

  const { rows } = parseCsv(catalogue.csvText);
  if (rows.length === 0) {
    blocked.push({
      code: "CATALOGUE_EMPTY",
      message: "Catalogue CSV has no data rows.",
    });
    return { actions, blocked, warnings };
  }
  if (rows.length > MAX_IMPORT_ROWS) {
    blocked.push({
      code: "CATALOGUE_TOO_MANY_ROWS",
      message: `Import is limited to ${MAX_IMPORT_ROWS} rows per batch (found ${rows.length}).`,
    });
    return { actions, blocked, warnings };
  }

  if (!catalogue.activate) {
    warnings.push(
      "Imported products will remain draft until activated — opening stock cannot be recorded for drafts.",
    );
  }

  actions.push({
    key: `import_products:${catalogue.storeId}:${sha256Text(catalogue.csvText).slice(0, 12)}`,
    type: "import_products",
    input: {
      storeId: catalogue.storeId,
      activate: catalogue.activate,
      enableForStore: catalogue.enableForStore,
      createMissingCategories: catalogue.createMissingCategories,
      csvSha256: sha256Text(catalogue.csvText),
      rowCount: rows.length,
    },
  });

  return { actions, blocked, warnings, catalogueRows: rows.length };
}

async function buildPricingActions(params: {
  organizationId: string;
  requirements: SetupRequirements;
}): Promise<{
  actions: ProposalAction[];
  blocked: ProposalBlockedItem[];
  warnings: string[];
}> {
  const actions: ProposalAction[] = [];
  const blocked: ProposalBlockedItem[] = [];
  const warnings: string[] = [];

  if (!params.requirements.prices.length) {
    warnings.push("No store prices configured for this stage.");
    return { actions, blocked, warnings };
  }

  for (const price of params.requirements.prices) {
    if (!(await assertStoreInOrg(params.organizationId, price.storeId))) {
      blocked.push({
        code: "PRICE_STORE_UNKNOWN",
        message: `Store not found for SKU ${price.skuCode}.`,
        relatedKey: price.skuCode,
      });
      continue;
    }
    const sku = await resolveSkuByCode(params.organizationId, price.skuCode);
    if (!sku) {
      blocked.push({
        code: "PRICE_SKU_UNKNOWN",
        message: `SKU "${price.skuCode}" was not found in the organization.`,
        relatedKey: price.skuCode,
      });
      continue;
    }
    actions.push({
      key: `set_price:${price.storeId}:${sku.id}`,
      type: "set_store_sku_price",
      input: {
        storeId: price.storeId,
        skuId: sku.id,
        skuCode: sku.code,
        unitPrice: price.unitPrice,
      },
    });
  }

  return { actions, blocked, warnings };
}

async function buildOpeningStockActions(params: {
  organizationId: string;
  requirements: SetupRequirements;
}): Promise<{
  actions: ProposalAction[];
  blocked: ProposalBlockedItem[];
  warnings: string[];
}> {
  const actions: ProposalAction[] = [];
  const blocked: ProposalBlockedItem[] = [];
  const warnings: string[] = [];

  if (!params.requirements.openingStock.length) {
    warnings.push("No opening stock rows configured for this stage.");
    return { actions, blocked, warnings };
  }

  for (const row of params.requirements.openingStock) {
    if (!(await assertStoreInOrg(params.organizationId, row.storeId))) {
      blocked.push({
        code: "OPENING_STORE_UNKNOWN",
        message: `Store not found for SKU ${row.skuCode}.`,
        relatedKey: row.skuCode,
      });
      continue;
    }
    const sku = await resolveSkuByCode(params.organizationId, row.skuCode);
    if (!sku) {
      blocked.push({
        code: "OPENING_SKU_UNKNOWN",
        message: `SKU "${row.skuCode}" was not found.`,
        relatedKey: row.skuCode,
      });
      continue;
    }
    const product = await prisma.sku.findUnique({
      where: { id: sku.id },
      select: { product: { select: { status: true, name: true } } },
    });
    if (product?.product.status !== "active") {
      blocked.push({
        code: "OPENING_PRODUCT_NOT_ACTIVE",
        message: `Product for SKU "${row.skuCode}" must be active before opening stock.`,
        relatedKey: row.skuCode,
      });
      continue;
    }
    const warehouse = await resolveMainWarehouse(
      row.storeId,
      params.organizationId,
      row.warehouseId,
    );
    if (!warehouse) {
      blocked.push({
        code: "OPENING_WAREHOUSE_MISSING",
        message: `No active Main warehouse found for store (SKU ${row.skuCode}).`,
        relatedKey: row.skuCode,
      });
      continue;
    }

    const prior = await prisma.stockMovement.findFirst({
      where: {
        warehouseId: warehouse.id,
        skuId: sku.id,
        movementType: "OPENING_STOCK",
      },
      select: { id: true },
    });
    if (prior) {
      blocked.push({
        code: "OPENING_ALREADY_SET",
        message: `Opening stock already exists for SKU "${row.skuCode}".`,
        relatedKey: row.skuCode,
      });
      continue;
    }

    actions.push({
      key: `opening:${warehouse.id}:${sku.id}`,
      type: "record_opening_stock",
      input: {
        storeId: row.storeId,
        warehouseId: warehouse.id,
        skuId: sku.id,
        skuCode: sku.code,
        quantity: row.quantity,
        ...(row.notes ? { notes: row.notes } : {}),
      },
    });
  }

  return { actions, blocked, warnings };
}

export async function buildStageSnapshot(params: {
  organizationId: string;
  organizationName: string;
  version: number;
  workflowStage: SetupWorkflowStage;
  requirements: SetupRequirements;
  sessionId: string;
}): Promise<ProposalSnapshot> {
  const billing = await getOrganizationBilling(params.organizationId);
  if (!billing) throw new Error("ORG_NOT_FOUND");

  let actions: ProposalAction[] = [];
  let blocked: ProposalBlockedItem[] = [];
  let warnings: string[] = [];
  let catalogueRows: number | undefined;

  if (params.workflowStage === "org_structure") {
    const built = await buildOrgStructureActions({
      organizationId: params.organizationId,
      requirements: params.requirements,
      sessionId: params.sessionId,
      version: params.version,
      billing,
    });
    actions = built.actions;
    blocked = built.blocked;
    warnings = built.warnings;
  } else if (params.workflowStage === "catalogue") {
    const built = await buildCatalogueActions({
      organizationId: params.organizationId,
      requirements: params.requirements,
    });
    actions = built.actions;
    blocked = built.blocked;
    warnings = built.warnings;
    catalogueRows = built.catalogueRows;
  } else if (params.workflowStage === "pricing") {
    const built = await buildPricingActions({
      organizationId: params.organizationId,
      requirements: params.requirements,
    });
    actions = built.actions;
    blocked = built.blocked;
    warnings = built.warnings;
  } else if (params.workflowStage === "opening_stock") {
    const built = await buildOpeningStockActions({
      organizationId: params.organizationId,
      requirements: params.requirements,
    });
    actions = built.actions;
    blocked = built.blocked;
    warnings = built.warnings;
  }

  return {
    organizationId: params.organizationId,
    organizationName: params.organizationName,
    version: params.version,
    workflowStage: params.workflowStage,
    billing: {
      plan: billing.plan,
      effectivePlan: billing.effectivePlan,
      maxStores: billing.maxStores,
      maxSeats: billing.maxSeats,
      storeCount: billing.storeCount,
      seatCount: billing.seatCount,
    },
    requirementsSummary: {
      requestedStoreCount: params.requirements.stores.length,
      requestedAssignmentCount: params.requirements.assignments.length,
      ...(catalogueRows != null ? { catalogueRows } : {}),
      priceCount: params.requirements.prices.length,
      openingStockCount: params.requirements.openingStock.length,
    },
    actions,
    blocked,
    warnings,
  };
}
