/** Stable inventory domain error codes (Phase 3A). */

export type InventoryErrorCode =
  | "FORBIDDEN"
  | "WAREHOUSE_NOT_FOUND"
  | "WAREHOUSE_INACTIVE"
  | "SKU_NOT_FOUND"
  | "SKU_NOT_ENABLED"
  | "SKU_NOT_STOCKABLE"
  | "PRODUCT_STATUS_BLOCKED"
  | "INVALID_QUANTITY"
  | "INSUFFICIENT_STOCK"
  | "INSUFFICIENT_AVAILABLE"
  | "INSUFFICIENT_RESERVED"
  | "OPENING_ALREADY_SET"
  | "OPENING_REQUIRED"
  | "NOOP_ADJUSTMENT"
  | "BALANCE_NOT_FOUND"
  | "TRANSFER_NOT_FOUND"
  | "TRANSFER_INVALID_STATUS"
  | "TRANSFER_SAME_WAREHOUSE"
  | "TRANSFER_CROSS_STORE"
  | "TRANSFER_EMPTY"
  | "TRANSFER_DUPLICATE_SKU"
  | "ORDER_NOT_FOUND"
  | "ORDER_INVALID_STATUS"
  | "ORDER_EMPTY"
  | "ORDER_DUPLICATE_SKU"
  | "PAYMENT_INVALID"
  | "PRICE_REQUIRED"
  | "IDEMPOTENCY_KEY_REUSE"
  | "CUSTOMER_NOT_FOUND"
  | "CUSTOMER_INACTIVE"
  | "WAREHOUSE_STORE_MISMATCH"
  | "PO_NOT_FOUND"
  | "PO_INVALID_STATUS"
  | "PO_EMPTY"
  | "PO_DUPLICATE_SKU"
  | "SUPPLIER_NOT_FOUND"
  | "SUPPLIER_INACTIVE"
  | "OVER_RECEIVE"
  | "SKU_NOT_PURCHASABLE"
  | "STORE_NOT_FOUND"
  | "NOT_SELLABLE"
  | "NOT_PURCHASABLE"
  | "NOT_STOCKED"
  | "STORE_NOT_ENABLED"
  | "STORE_SALES_DISABLED"
  | "STORE_PURCHASING_DISABLED"
  | "IMPORT_BATCH_NOT_FOUND"
  | "IMPORT_BATCH_EXPIRED"
  | "IMPORT_FINGERPRINT_CONFLICT"
  | "WAREHOUSE_HAS_OPEN_COMMITMENTS"
  | "LAST_ACTIVE_WAREHOUSE";

export class InventoryError extends Error {
  readonly code: InventoryErrorCode;
  readonly httpStatus: number;

  constructor(code: InventoryErrorCode, message: string, httpStatus: number) {
    super(message);
    this.name = "InventoryError";
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export function inventoryErrorHttpStatus(code: InventoryErrorCode): number {
  switch (code) {
    case "FORBIDDEN":
      return 403;
    case "WAREHOUSE_NOT_FOUND":
    case "STORE_NOT_FOUND":
    case "SKU_NOT_FOUND":
    case "BALANCE_NOT_FOUND":
    case "TRANSFER_NOT_FOUND":
    case "ORDER_NOT_FOUND":
    case "CUSTOMER_NOT_FOUND":
    case "PO_NOT_FOUND":
    case "SUPPLIER_NOT_FOUND":
    case "IMPORT_BATCH_NOT_FOUND":
      return 404;
    case "INVALID_QUANTITY":
    case "NOOP_ADJUSTMENT":
    case "TRANSFER_EMPTY":
    case "TRANSFER_DUPLICATE_SKU":
    case "TRANSFER_SAME_WAREHOUSE":
    case "TRANSFER_CROSS_STORE":
    case "ORDER_EMPTY":
    case "ORDER_DUPLICATE_SKU":
    case "PAYMENT_INVALID":
    case "PRICE_REQUIRED":
    case "WAREHOUSE_STORE_MISMATCH":
    case "PO_EMPTY":
    case "PO_DUPLICATE_SKU":
    case "OVER_RECEIVE":
      return 422;
    case "IDEMPOTENCY_KEY_REUSE":
    case "IMPORT_BATCH_EXPIRED":
    case "IMPORT_FINGERPRINT_CONFLICT":
    case "WAREHOUSE_HAS_OPEN_COMMITMENTS":
      return 409;
    case "LAST_ACTIVE_WAREHOUSE":
      return 400;
    default:
      return 409;
  }
}

export function fail(
  code: InventoryErrorCode,
  message: string,
): never {
  throw new InventoryError(code, message, inventoryErrorHttpStatus(code));
}
