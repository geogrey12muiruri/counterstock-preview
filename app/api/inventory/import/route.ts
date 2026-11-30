import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import { toCsv } from "@/lib/catalogue/csv";
import {
  INVENTORY_CSV_HEADERS,
  INVENTORY_CSV_TEMPLATE,
  inventoryColumnMappingSchema,
} from "@/lib/inventory/import-columns";
import {
  importFormOptionsSchema,
  ingestImportFile,
} from "@/server/catalogue/import-ingest";
import {
  commitInventoryImport,
  inventoryImportBodySchema,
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

/** GET /api/inventory/import — CSV template download. */
export async function GET() {
  return new NextResponse(INVENTORY_CSV_TEMPLATE, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition":
        'attachment; filename="inventory-import-template.csv"',
    },
  });
}

/** POST /api/inventory/import — durable commit (G23 submission key required). */
export async function POST(request: NextRequest) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const contentType = request.headers.get("content-type") ?? "";

  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    const file = form.get("file");
    const storeId = String(form.get("storeId") ?? "");
    const submissionKey = String(form.get("submissionKey") ?? "");
    if (!storeId) {
      return NextResponse.json({ error: "storeId is required." }, { status: 400 });
    }
    if (!submissionKey || submissionKey.length < 8) {
      return NextResponse.json(
        { error: "submissionKey is required (client-generated, retained across retries)." },
        { status: 400 },
      );
    }

    let csvText: string;
    let sheetMeta: { sheetName?: string; kind?: string } = {};

    if (file instanceof File) {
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
      csvText = ingested.source.csvText;
      sheetMeta = {
        ...(ingested.source.sheetName
          ? { sheetName: ingested.source.sheetName }
          : {}),
        kind: ingested.source.kind,
      };

      const defaultModeRaw = String(form.get("defaultMode") ?? "opening");
      const defaultWarehouseIdRaw = String(
        form.get("defaultWarehouseId") ?? "",
      ).trim();
      const result = await commitInventoryImport(gate.user, {
        csvText,
        storeId,
        submissionKey,
        defaultMode: defaultModeRaw === "receipt" ? "receipt" : "opening",
        ...(defaultWarehouseIdRaw
          ? { defaultWarehouseId: defaultWarehouseIdRaw }
          : {}),
        ...(mappingResult.mapping ? { mapping: mappingResult.mapping } : {}),
      });
      if (!result.ok) {
        return NextResponse.json(
          { error: result.error, code: result.code },
          { status: result.status },
        );
      }
      return NextResponse.json({ report: result.report, ...sheetMeta });
    }

    const csvFromForm = form.get("csvText");
    if (typeof csvFromForm !== "string" || !csvFromForm.trim()) {
      return NextResponse.json(
        { error: "Provide file or csvText form field." },
        { status: 400 },
      );
    }
    csvText = csvFromForm;
    const mappingResult = parseInventoryMapping(
      String(form.get("mapping") ?? "") || undefined,
    );
    if (!mappingResult.ok) {
      return NextResponse.json({ error: mappingResult.error }, { status: 400 });
    }
    const defaultModeRaw = String(form.get("defaultMode") ?? "opening");
    const defaultWarehouseIdRaw = String(
      form.get("defaultWarehouseId") ?? "",
    ).trim();
    const result = await commitInventoryImport(gate.user, {
      csvText,
      storeId,
      submissionKey,
      defaultMode: defaultModeRaw === "receipt" ? "receipt" : "opening",
      ...(defaultWarehouseIdRaw
        ? { defaultWarehouseId: defaultWarehouseIdRaw }
        : {}),
      ...(mappingResult.mapping ? { mapping: mappingResult.mapping } : {}),
    });
    if (!result.ok) {
      return NextResponse.json(
        { error: result.error, code: result.code },
        { status: result.status },
      );
    }
    return NextResponse.json({ report: result.report });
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
      {
        error:
          "Provide csvText, storeId, and submissionKey (optional mapping, defaultMode).",
        templateHint: toCsv([...INVENTORY_CSV_HEADERS], []),
      },
      { status: 400 },
    );
  }

  const result = await commitInventoryImport(gate.user, parsed.data);
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, code: result.code },
      { status: result.status },
    );
  }
  return NextResponse.json({ report: result.report });
}
