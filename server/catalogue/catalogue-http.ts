import { NextResponse } from "next/server";
import {
  catalogueErrorBody,
  type CatalogueFailureDetails,
} from "@/server/catalogue/catalogue-errors";

export function catalogueErrorResponse(failure: {
  status: number;
  error: string;
  code?: string;
  details?: CatalogueFailureDetails;
}): NextResponse {
  return NextResponse.json(catalogueErrorBody(failure), {
    status: failure.status,
  });
}

export function catalogueBadRequest(
  error: string,
  code: string = "VALIDATION_FAILED",
): NextResponse {
  return NextResponse.json({ error, code }, { status: 400 });
}

export async function readJsonBody(
  request: Request,
): Promise<{ ok: true; json: unknown } | { ok: false; response: NextResponse }> {
  try {
    return { ok: true, json: await request.json() };
  } catch {
    return { ok: false, response: catalogueBadRequest("Invalid JSON body.") };
  }
}
