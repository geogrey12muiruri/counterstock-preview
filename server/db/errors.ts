import { Prisma } from "@prisma/client";

/** Prisma codes for "cannot reach / lost connection to the database server". */
const CONNECTIVITY_CODES = new Set(["P1001", "P1002", "P1008", "P1017"]);

/** True when the error means the database is unreachable, not a query/data problem. */
export function isDatabaseUnavailableError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientInitializationError) return true;
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return CONNECTIVITY_CODES.has(error.code);
  }
  return false;
}
