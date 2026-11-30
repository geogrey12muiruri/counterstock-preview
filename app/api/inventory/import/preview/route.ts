import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import {
  importFormOptionsSchema,
  ingestImportFile,
} from "@/server/catalogue/import-ingest";
import { inventoryColumnMappingSchema } from "@/lib/inventory/import-columns";
import {
  inventoryImportBodySchema,
  previewInventoryImport,
} from "@/server/inventory/inventory-import-service";

function parseInventoryMapping(
  raw: string | undefined,
):
  | { ok: true; mapping: ReturnType<typeof inventoryColumnMappingSchema.parse> | undefined }
  | { ok: false; error: string } {
  if (!raw || raw.trim() === "") return { ok: true, mapping: undefined };
  try {
    const json: unknown = JSON.parse(raw);
    const parsed = inventoryColumnMappingSchema.safeParse(json);
    if (!parsed.success) {
      return { ok: false, error: "Invalid mapping JSON." };
    }
    return { ok: true, mapping: parsed.data };
  } catch {
    return { ok: false, error: "mapping must be valid JSON." };
  }
}

/** POST /api/inventory/import/preview — JSON csvText or multipart file. */
export async function POST(request: NextRequest) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const contentType = request.headers.get("content-type") ?? "";

  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: 'Upload a file field named "file".' },
        { status: 400 },
      );
    }

    const storeId = String(form.get("storeId") ?? "");
    if (!storeId) {
      return NextResponse.json({ error: "storeId is required." }, { status: 400 });
    }

    const formParsed = importFormOptionsSchema.safeParse({
      sheetName: form.get("sheetName") ?? undefined,
      mappingJson: form.get("mapping") ?? undefined,
    });
    if (!formParsed.success) {
      return NextResponse.json({ error: "Invalid form fields." }, { status: 400 });
    }

    const mappingResult = parseInventoryMapping(formParsed.data.mappingJson);
    if (!mappingResult.ok) {
      return NextResponse.json({ error: mappingResult.error }, { status: 400 });
    }

    const ingested = await ingestImportFile(file, {
      sheetName: formParsed.data.sheetName,
    });
    if (!ingested.ok) {
      return NextResponse.json({ error: ingested.error }, { status: 400 });
    }

    const defaultModeRaw = String(form.get("defaultMode") ?? "opening");
    const defaultMode =
      defaultModeRaw === "receipt" ? "receipt" : "opening";
    const defaultWarehouseIdRaw = String(
      form.get("defaultWarehouseId") ?? "",
    ).trim();

    const result = await previewInventoryImport(gate.user, {
      csvText: ingested.source.csvText,
      storeId,
      defaultMode,
      ...(defaultWarehouseIdRaw
        ? { defaultWarehouseId: defaultWarehouseIdRaw }
        : {}),
      ...(mappingResult.mapping ? { mapping: mappingResult.mapping } : {}),
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({
      ...result,
      csvText: ingested.source.csvText,
      sheetName: ingested.source.sheetName,
      sheetNames: ingested.source.sheetNames,
      filename: ingested.source.filename,
      kind: ingested.source.kind,
    });
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = inventoryImportBodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Provide csvText, storeId, and optional mapping/defaultMode." },
      { status: 400 },
    );
  }

  const result = await previewInventoryImport(gate.user, parsed.data);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json(result);
}
