/**
 * Shared Products-domain error codes (Spec §5.5, §6.1, §8, §10, §16).
 * Every catalogue failure result carries `code`; route handlers return it in JSON.
 */

export const CATALOGUE_ERROR_CODES = [
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "STORE_REQUIRED",
  "STORE_NOT_FOUND",
  "ORGANIZATION_MISMATCH",
  "VALIDATION_FAILED",
  "NOT_FOUND",
  "PRODUCT_NOT_FOUND",
  "CATEGORY_NOT_FOUND",
  "CATEGORY_ARCHIVED",
  "CATEGORY_NAME_TAKEN",
  "CATEGORY_CYCLE",
  "CATEGORY_HAS_ACTIVE_CHILDREN",
  "CATEGORY_HAS_PRODUCTS",
  "SKU_CODE_TAKEN",
  "SKU_CODE_INVALID",
  "SKU_CODE_LOCKED",
  "INVALID_TRANSITION",
  "SKU_REQUIRED",
  "ARCHIVE_BLOCKED",
  "RESTORE_CATEGORY_REQUIRED",
  "PRODUCT_NOT_EDITABLE",
  "PRODUCT_ARCHIVED",
  "PRODUCT_NOT_ACTIVE",
  "PRODUCT_DISCONTINUED",
  "PRODUCT_NOT_SELLABLE",
  "PRODUCT_NOT_PURCHASABLE",
  "PRODUCT_NOT_STOCKED",
  "NOT_ENABLED_IN_STORE",
  "SALES_DISABLED_IN_STORE",
  "PURCHASING_DISABLED_IN_STORE",
  "HAS_STOCK",
  "HAS_RESERVED_STOCK",
  "HAS_OPEN_COMMITMENTS",
  "TYPE_CHANGE_BLOCKED",
  "QUANTITY_MODE_CHANGE_BLOCKED",
  "BARCODE_NOT_FOUND",
  "BARCODE_ALREADY_REGISTERED",
  "BARCODE_CONFLICT",
  "PRICE_REQUIRED",
  "IMPORT_INVALID",
  "IMPORT_TOO_LARGE",
  "AI_MAPPING_DISABLED",
  "CONFLICT",
  "INTERNAL_ERROR",
] as const;

export type CatalogueErrorCode = (typeof CATALOGUE_ERROR_CODES)[number];

export type CatalogueFailureDetails = Record<string, unknown>;

export type CatalogueFailure = {
  ok: false;
  status: number;
  code: CatalogueErrorCode;
  error: string;
  /** Safe, user-facing detail (counts, blocker keys). Never raw DB errors. */
  details?: CatalogueFailureDetails;
};

export function catalogueFail(
  status: number,
  code: CatalogueErrorCode,
  error: string,
  details?: CatalogueFailureDetails,
): CatalogueFailure {
  return details ? { ok: false, status, code, error, details } : { ok: false, status, code, error };
}

/** JSON body for a failed catalogue result. */
export function catalogueErrorBody(failure: {
  error: string;
  status?: number;
  code?: string;
  details?: CatalogueFailureDetails;
}): { error: string; code: string; details?: CatalogueFailureDetails } {
  const body = { error: failure.error, code: failure.code ?? defaultCodeFor(failure) };
  return failure.details ? { ...body, details: failure.details } : body;
}

function defaultCodeFor(failure: { error: string; status?: number }): string {
  switch (failure.status) {
    case 400:
      return "VALIDATION_FAILED";
    case 401:
      return "UNAUTHENTICATED";
    case 403:
      return "FORBIDDEN";
    case 404:
      return "NOT_FOUND";
    case 409:
      return "CONFLICT";
    default:
      return "INTERNAL_ERROR";
  }
}
