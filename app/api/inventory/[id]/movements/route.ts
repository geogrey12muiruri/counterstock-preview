import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import { z } from "zod";
import { listMovementsForBalance } from "@/server/inventory/inventory-balance-queries";

type RouteContext = { params: Promise<{ id: string }> };

const pageSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export async function GET(request: NextRequest, context: RouteContext) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const { id } = await context.params;
  const sp = Object.fromEntries(request.nextUrl.searchParams.entries());
  const parsed = pageSchema.safeParse(sp);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid page query." }, { status: 422 });
  }

  const result = await listMovementsForBalance(gate.user, id, parsed.data);
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, code: result.code },
      { status: result.status },
    );
  }

  return NextResponse.json({
    items: result.items,
    total: result.total,
    page: result.page,
    pageSize: result.pageSize,
  });
}
