import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  snapshotBlockedOnNode,
  snapshotBlockReason,
} from '../startos/snapshotGuard.ts'

const filters = {
  'basic block filter index': { synced: true, best_block_height: 1 },
}
const coinstats = { coinstatsindex: { synced: false, best_block_height: 0 } }

test('an index enabled only by includeconf still blocks a pruned node', () => {
  assert.equal(snapshotBlockedOnNode(true, filters), true)
  assert.equal(snapshotBlockedOnNode(true, coinstats), true)
  assert.match(snapshotBlockReason(true) ?? '', /bug #36939/)
})

test('a confirmed safe pruning and index combination permits snapshots', () => {
  assert.equal(snapshotBlockedOnNode(false, filters), false)
  assert.equal(snapshotBlockedOnNode(false, coinstats), false)
  assert.equal(snapshotBlockedOnNode(true, {}), false)
  assert.equal(snapshotBlockedOnNode(true, { txindex: {} }), false)
  assert.equal(snapshotBlockReason(false), null)
})

test('unconfirmed snapshot eligibility refuses to load', () => {
  for (const state of [
    snapshotBlockedOnNode(undefined, filters),
    snapshotBlockedOnNode(true, null),
    snapshotBlockedOnNode(true, []),
  ]) {
    assert.equal(
      snapshotBlockReason(state),
      'The Bitcoin RPC Interface is not ready',
    )
  }
})
