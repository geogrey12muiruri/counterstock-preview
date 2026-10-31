import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import { PRODUCT_CSV_TEMPLATE } from "@/lib/catalogue/csv";
import {
  importProductsFromCsv,
  importProductsOptionsSchema,
} from "@/server/catalogue/product-import-service";
import {
  importFormOptionsSchema,
  ingestImportFile,
  parseMappingJson,
} from "@/server/catalogue/import-ingest";
import { catalogueErrorBody } from "@/server/catalogue/catalogue-errors";

/** Rows are created one by one through the domain path; large files need headroom. */
export const maxDuration = 60;

function badRequest(error: string, code = "VALIDATION_FAILED") {
  return NextResponse.json({ error, code }, { status: 400 });
}

/** POST /api/catalogue/products/import — JSON csvText or multipart spreadsheet/CSV. */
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
      activate: form.get("activate") ?? undefined,
      createMissingCategories: form.get("createMissingCategories") ?? undefined,
      storeId: form.get("storeId") ?? undefined,
      enableForStore: form.get("enableForStore") ?? undefined,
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

    const result = await importProductsFromCsv(gate.user, {
      csvText: ingested.source.csvText,
      storeId,
      enableForStore: formParsed.data.enableForStore ?? false,
      activate: formParsed.data.activate ?? false,
      createMissingCategories: formParsed.data.createMissingCategories ?? false,
      ...(mappingResult.mapping ? { mapping: mappingResult.mapping } : {}),
    });
    if (!result.ok) {
      return NextResponse.json(catalogueErrorBody(result), {
        status: result.status,
      });
    }
    return NextResponse.json({
      report: result.report,
      sheetName: ingested.source.sheetName,
      kind: ingested.source.kind,
    });
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return badRequest("Invalid JSON body.");
  }

  const parsed = importProductsOptionsSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          "Provide storeId and csvText (and optional mapping, enableForStore, activate, createMissingCategories) or multipart file.",
        code: "VALIDATION_FAILED",
        templateHint: PRODUCT_CSV_TEMPLATE,
      },
      { status: 400 },
    );
  }

  const result = await importProductsFromCsv(gate.user, parsed.data);
  if (!result.ok) {
    return NextResponse.json(catalogueErrorBody(result), {
      status: result.status,
    });
  }
  return NextResponse.json({ report: result.report });
}

/** GET /api/catalogue/products/import — download empty template. */
export async function GET() {
  return new NextResponse(PRODUCT_CSV_TEMPLATE, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition":
        'attachment; filename="bkg-catalogue-template.csv"',
    },
  });
}
