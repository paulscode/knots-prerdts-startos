/** Null without confirmed pruning and index state. Blocks the combination in bitcoin/bitcoin#36939. */
export function snapshotBlockedOnNode(
  pruned: unknown,
  indexes: unknown,
): boolean | null {
  if (
    typeof pruned !== 'boolean' ||
    typeof indexes !== 'object' ||
    indexes === null ||
    Array.isArray(indexes)
  )
    return null
  return (
    pruned &&
    Object.keys(indexes).some(
      (name) =>
        name === 'coinstatsindex' || name.endsWith(' block filter index'),
    )
  )
}

/** Null when pruning and enabled indexes permit snapshot loading. */
export const snapshotBlockReason = (blocked: boolean | null) =>
  blocked === null
    ? ('The Bitcoin RPC Interface is not ready' as const)
    : blocked
      ? ('Not available on a pruned node with the block filter or coin stats index on: the node would stop when background validation finishes (Bitcoin Core 32.1 bug #36939). Turn the index off first, or sync without a snapshot.' as const)
      : null
