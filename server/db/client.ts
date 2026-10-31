import { Prisma, PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function createPrismaClient() {
  return new PrismaClient({
    log:
      process.env.NODE_ENV === "development"
        ? ["error", "warn"]
        : ["error"],
  });
}

/** True when this client instance exposes every current schema model delegate. */
function clientMatchesSchema(client: PrismaClient): boolean {
  return Prisma.dmmf.datamodel.models.every((model) => {
    const key = `${model.name[0]!.toLowerCase()}${model.name.slice(1)}`;
    return typeof (client as unknown as Record<string, unknown>)[key] === "object";
  });
}

/**
 * Resolve a Prisma client that matches the generated schema.
 * If `prisma generate` added models while Next was running, drop the stale
 * global instance so delegates like `salesOrder` work without a full restart.
 */
function resolvePrisma(): PrismaClient {
  const existing = globalForPrisma.prisma;
  if (existing && clientMatchesSchema(existing)) {
    return existing;
  }
  if (existing) {
    void existing.$disconnect().catch(() => undefined);
  }
  const client = createPrismaClient();
  if (process.env.NODE_ENV !== "production") {
    globalForPrisma.prisma = client;
  }
  return client;
}

/**
 * Single Prisma client — reuse in dev to avoid connection exhaustion.
 * Proxy so every access re-checks for a schema-stale singleton after generate.
 */
export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, prop, _receiver) {
    const client = resolvePrisma();
    const value = Reflect.get(client, prop, client);
    return typeof value === "function" ? value.bind(client) : value;
  },
});
