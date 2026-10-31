/**
 * Pure graph-edge probes for operational isolation tests.
 * Production services use the same storeId / organizationId comparisons.
 */

export function assertSameStoreResources(
  leftStoreId: string,
  rightStoreId: string,
): boolean {
  return leftStoreId === rightStoreId;
}

export function assertCustomerForStoreProbe(
  customer: { id: string; storeId: string; status: string } | null,
  storeId: string,
): boolean {
  if (!customer) return false;
  return customer.storeId === storeId;
}

export function assertSupplierForStoreProbe(
  supplier: { id: string; storeId: string; status: string } | null,
  storeId: string,
): boolean {
  if (!supplier) return false;
  return supplier.storeId === storeId;
}

export function assertWarehouseForStoreProbe(
  warehouse: { id: string; storeId: string } | null,
  storeId: string,
): boolean {
  if (!warehouse) return false;
  return warehouse.storeId === storeId;
}

export function assertSkuOrganizationProbe(
  skuOrganizationId: string,
  storeOrganizationId: string,
): boolean {
  return skuOrganizationId === storeOrganizationId;
}
