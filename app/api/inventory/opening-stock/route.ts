import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import { openingStockBodySchema } from "@/lib/validations/inventory";
import { initializeOpeningStock } from "@/server/inventory/inventory-commands";

export async function POST(request: NextRequest) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = openingStockBodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message ?? "Invalid opening stock.",
        code: "INVALID_QUANTITY",
      },
      { status: 422 },
    );
  }

  const result = await initializeOpeningStock(gate.user, parsed.data);
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, code: result.code },
      { status: result.status },
    );
  }

  revalidatePath("/workspace/inventory");
  return NextResponse.json({ result }, { status: 201 });
}
