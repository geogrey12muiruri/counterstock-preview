import { NextResponse } from "next/server";
import { prisma } from "@/server/db/client";

/** Liveness + optional DB ping — no auth required. */
export async function GET() {
  let database: "ok" | "error" = "ok";
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    database = "error";
  }

  const body = {
    status: database === "ok" ? "ok" : "degraded",
    service: "bkg-stock-app",
    database,
    timestamp: new Date().toISOString(),
  };

  return NextResponse.json(body, {
    status: database === "ok" ? 200 : 503,
  });
}
