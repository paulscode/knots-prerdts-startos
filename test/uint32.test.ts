// Run with: npm test  (node --experimental-strip-types --test test/)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { UINT32_MAX, wrapUint32 } from '../startos/uint32.ts'

test('values in range are kept', () => {
  for (const v of [0, 1, 20, 1650, UINT32_MAX]) assert.equal(wrapUint32(v), v)
})

test('a negative value becomes what the old node used: -1 is no limit', () => {
  assert.equal(wrapUint32(-1), UINT32_MAX)
  assert.equal(wrapUint32(-20), UINT32_MAX - 19)
})

test('a value above the range wraps as the old node did', () => {
  assert.equal(wrapUint32(UINT32_MAX + 1), 0)
  assert.equal(wrapUint32(UINT32_MAX + 1651), 1650)
})
