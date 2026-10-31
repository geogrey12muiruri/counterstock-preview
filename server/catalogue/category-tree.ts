/**
 * Pure category tree helpers — cycle / ancestor checks.
 */

export type CategoryNode = {
  id: string;
  parentId: string | null;
};

/**
 * Would setting `nodeId`'s parent to `newParentId` create a cycle?
 */
export function wouldCreateCategoryCycle(
  nodes: readonly CategoryNode[],
  nodeId: string,
  newParentId: string | null,
): boolean {
  if (!newParentId) return false;
  if (newParentId === nodeId) return true;

  const byId = new Map(nodes.map((n) => [n.id, n]));
  let cursor: string | null = newParentId;
  const seen = new Set<string>();
  while (cursor) {
    if (cursor === nodeId) return true;
    if (seen.has(cursor)) return true; // corrupt tree guard
    seen.add(cursor);
    cursor = byId.get(cursor)?.parentId ?? null;
  }
  return false;
}

export function isSiblingNameTaken(
  siblings: readonly { id: string; name: string }[],
  name: string,
  excludeId?: string,
): boolean {
  const normalized = name.trim().toLowerCase();
  return siblings.some(
    (s) =>
      s.id !== excludeId && s.name.trim().toLowerCase() === normalized,
  );
}
