/**
 * Optional AI assist for column mapping.
 * Rules-based suggestColumnMapping is always the fallback / merge base.
 *
 * Providers (first match wins):
 * 1. OPENROUTER_API_KEY (+ optional OPENROUTER_MODEL)
 * 2. GROQ_API_KEY — free-tier friendly (+ optional GROQ_MODEL)
 */

import {
  CANONICAL_FIELD_META,
  PRODUCT_CSV_HEADERS,
  suggestColumnMapping,
  type CanonicalProductField,
  type ImportMapping,
  type MappingSuggestion,
} from "@/lib/catalogue/import-mapping";

export type AiMappingResult = MappingSuggestion & {
  source: "heuristic" | "ai+heuristic";
  aiNote?: string;
};

function mergeAiColumns(
  base: ImportMapping,
  aiColumns: Partial<Record<string, string | null>>,
  headers: string[],
): ImportMapping {
  const headerSet = new Set(headers);
  const columns = { ...base.columns };
  for (const field of PRODUCT_CSV_HEADERS) {
    const proposed = aiColumns[field];
    if (proposed === undefined) continue;
    if (proposed === null) continue;
    if (!headerSet.has(proposed)) continue;
    if (!columns[field]) {
      columns[field] = proposed;
    }
  }
  return { ...base, columns };
}

function buildPrompt(opts: {
  headers: string[];
  sampleRows: Record<string, string>[];
}) {
  const fieldList = PRODUCT_CSV_HEADERS.map((f) => ({
    field: f,
    label: CANONICAL_FIELD_META[f].label,
    required: CANONICAL_FIELD_META[f].required,
  }));

  return {
    task: "Map client CSV headers to canonical catalogue fields.",
    canonicalFields: fieldList,
    headers: opts.headers,
    sampleRows: opts.sampleRows.slice(0, 5),
    rules: [
      "Return JSON only: { columns: { [canonicalField]: sourceHeader|null } }",
      "sourceHeader must be one of the provided headers or null",
      "Each source header should map to at most one field",
      "Prefer required fields when unsure",
    ],
  };
}

function parseAiColumns(content: string): Partial<
  Record<CanonicalProductField, string | null>
> {
  const trimmed = content.trim();
  const jsonStart = trimmed.indexOf("{");
  const jsonEnd = trimmed.lastIndexOf("}");
  const slice =
    jsonStart >= 0 && jsonEnd > jsonStart
      ? trimmed.slice(jsonStart, jsonEnd + 1)
      : trimmed;
  const parsed = JSON.parse(slice) as {
    columns?: Partial<Record<CanonicalProductField, string | null>>;
  };
  return parsed.columns ?? {};
}

type LlmProvider = {
  name: string;
  url: string;
  apiKey: string;
  model: string;
  extraHeaders?: Record<string, string>;
};

function resolveLlmProvider(): LlmProvider | null {
  const openRouter = process.env.OPENROUTER_API_KEY?.trim();
  if (openRouter) {
    return {
      name: "openrouter",
      url: "https://openrouter.ai/api/v1/chat/completions",
      apiKey: openRouter,
      model: process.env.OPENROUTER_MODEL?.trim() || "openai/gpt-4o-mini",
      extraHeaders: {
        "HTTP-Referer":
          process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
        "X-Title": "Counterstock catalogue import mapping",
      },
    };
  }

  const groq = process.env.GROQ_API_KEY?.trim();
  if (groq) {
    return {
      name: "groq",
      url: "https://api.groq.com/openai/v1/chat/completions",
      apiKey: groq,
      // Fast + free-tier friendly; override with GROQ_MODEL if needed
      model: process.env.GROQ_MODEL?.trim() || "llama-3.1-8b-instant",
    };
  }

  return null;
}

export async function suggestImportMapping(opts: {
  headers: string[];
  sampleRows: Record<string, string>[];
  useAi?: boolean | undefined;
}): Promise<AiMappingResult> {
  const heuristic = suggestColumnMapping(opts.headers, opts.sampleRows);
  const wantAi = opts.useAi !== false;
  const provider = resolveLlmProvider();

  if (!wantAi || !provider) {
    return {
      ...heuristic,
      source: "heuristic",
      ...(wantAi && !provider && process.env.NODE_ENV !== "production"
        ? {
            aiNote:
              "AI off — set GROQ_API_KEY (free) or OPENROUTER_API_KEY in .env, then restart dev.",
          }
        : {}),
    };
  }

  try {
    const prompt = buildPrompt(opts);
    const res = await fetch(provider.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${provider.apiKey}`,
        "Content-Type": "application/json",
        ...(provider.extraHeaders ?? {}),
      },
      body: JSON.stringify({
        model: provider.model,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              "You map spreadsheet columns to a fixed inventory catalogue schema. Reply with JSON only.",
          },
          { role: "user", content: JSON.stringify(prompt) },
        ],
      }),
      signal: AbortSignal.timeout(12_000),
    });

    if (!res.ok) {
      return {
        ...heuristic,
        source: "heuristic",
        aiNote: `AI (${provider.name}) unavailable (${res.status}); used rules-based mapping.`,
      };
    }

    const body = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = body.choices?.[0]?.message?.content ?? "";
    const aiColumns = parseAiColumns(content);

    const merged = mergeAiColumns(heuristic.mapping, aiColumns, opts.headers);

    const requiredMissing = PRODUCT_CSV_HEADERS.filter(
      (f) => CANONICAL_FIELD_META[f].required && !merged.columns[f],
    );

    return {
      mapping: merged,
      suggestions: heuristic.suggestions.map((s) => {
        const next = merged.columns[s.field] ?? null;
        const changed = next !== s.sourceHeader;
        return {
          field: s.field,
          sourceHeader: next,
          confidence:
            next === null
              ? "none"
              : !changed
                ? s.confidence
                : ("alias" as const),
          reason:
            changed && next ? "AI / merged suggestion" : s.reason,
        };
      }),
      requiredMissing,
      source: "ai+heuristic",
      aiNote: `AI (${provider.name}/${provider.model}) merged with rules (fills gaps only).`,
    };
  } catch {
    return {
      ...heuristic,
      source: "heuristic",
      aiNote: `AI (${provider.name}) request failed; used rules-based mapping.`,
    };
  }
}
