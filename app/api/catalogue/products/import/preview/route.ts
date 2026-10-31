import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import {
  previewCatalogueImport,
  previewImportBodySchema,
} from "@/server/catalogue/import-preview-service";
import {
  importFormOptionsSchema,
  ingestImportFile,
  parseMappingJson,
} from "@/server/catalogue/import-ingest";
import { catalogueErrorBody } from "@/server/catalogue/catalogue-errors";

/** Spreadsheet parsing plus an optional AI mapping call (12s timeout). */
export const maxDuration = 60;

function badRequest(error: string, code = "VALIDATION_FAILED") {
  return NextResponse.json({ error, code }, { status: 400 });
}

/** POST /api/catalogue/products/import/preview — JSON (csvText) or multipart file. */
export async function POST(request: NextRequest) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const contentType = request.headers.get("content-type") ?? "";

  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return badRequest('Upload a file field named "file".');
    }

    const formParsed = importFormOptionsSchema.safeParse({
      sheetName: form.get("sheetName") ?? undefined,
      useAi: form.get("useAi") ?? undefined,
      storeId: form.get("storeId") ?? undefined,
      mappingJson: form.get("mapping") ?? undefined,
    });
    if (!formParsed.success) {
      return badRequest("Invalid form fields.");
    }
    const storeId = formParsed.data.storeId;
    if (!storeId) {
      return badRequest("A store is required.", "STORE_REQUIRED");
    }

    const mappingResult = parseMappingJson(formParsed.data.mappingJson);
    if (!mappingResult.ok) {
      return badRequest(mappingResult.error, "IMPORT_INVALID");
    }

    const ingested = await ingestImportFile(file, {
      sheetName: formParsed.data.sheetName,
    });
    if (!ingested.ok) {
      return badRequest(ingested.error, "IMPORT_INVALID");
    }

    const result = await previewCatalogueImport(gate.user, {
      storeId,
      csvText: ingested.source.csvText,
      useAi: formParsed.data.useAi,
      ...(mappingResult.mapping ? { mapping: mappingResult.mapping } : {}),
      ...(ingested.source.sheetName
        ? { sheetName: ingested.source.sheetName }
        : {}),
      ...(ingested.source.sheetNames
        ? { sheetNames: ingested.source.sheetNames }
        : {}),
      filename: ingested.source.filename,
      kind: ingested.source.kind,
    });
    if (!result.ok) {
      return NextResponse.json(catalogueErrorBody(result), {
        status: result.status,
      });
    }
    return NextResponse.json({
      ...result,
      csvText: ingested.source.csvText,
    });
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return badRequest("Invalid JSON body.");
  }

  const parsed = previewImportBodySchema.safeParse(json);
  if (!parsed.success) {
    return badRequest(
      "Provide storeId and csvText (JSON) or multipart file (.csv / .xlsx / .xls).",
    );
  }

  const result = await previewCatalogueImport(gate.user, parsed.data);
  if (!result.ok) {
    return NextResponse.json(catalogueErrorBody(result), {
      status: result.status,
    });
  }
  return NextResponse.json({ ...result, csvText: parsed.data.csvText });
}
