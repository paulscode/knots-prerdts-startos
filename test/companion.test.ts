// Run with: npm test  (node --experimental-strip-types --test test/)
// The companion is the drop-in package merged in lock-step plus an enumerated delta. These files may legitimately
// differ from the drop-in, so the lock-step check cannot catch a merge that quietly takes the drop-in's values for
// them; this test does. It reads the sources as text because they import modules the test runner cannot load.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const src = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('identity: own package id, title and flavor', () => {
  const manifest = src('startos/manifest/index.ts')
  assert.match(manifest, /^\s*id: 'knots-prerdts',$/m)
  assert.match(manifest, /^\s*title: 'Bitcoin Knots \(SHA256\) Companion',$/m)
  // Datum Gateway (SHA256) Companion depends on >=#knotsprerdts:29.3:29: the flavor must never change.
  assert.match(
    src('startos/versions/current.ts'),
    /version: '#knotsprerdts:\d+\.\d+:\d+'/,
  )
})

test('host ports: own preferred ports beside the main bitcoind', () => {
  const utils = src('startos/utils.ts')
  const ports: Record<string, number> = {
    rpcPortExternal: 18432,
    peerPortExternal: 18433,
    peerPortLocalExternal: 18434,
    rpcPortLocalExternal: 18435,
    peerPortOnionExternal: 18436,
    zmqPortBlockExternal: 18532,
    zmqPortTransactionExternal: 18533,
  }
  for (const [name, port] of Object.entries(ports))
    assert.match(utils, new RegExp(`export const ${name} = ${port}\\b`), name)
  const interfaces = src('startos/interfaces.ts')
  for (const name of Object.keys(ports))
    assert.ok(interfaces.includes(name), `interfaces.ts uses ${name}`)
  // Container ports only: the drop-in's host-side constants must not be used as a preferred external port.
  for (const name of [
    'rpcPort',
    'rpcPortLocal',
    'peerPortLocal',
    'peerPortOnion',
  ])
    assert.doesNotMatch(
      interfaces,
      new RegExp(`preferredExternalPort: ${name},`),
      name,
    )
})

test('fresh install: pruned to 5000 MiB, ZeroMQ off', () => {
  assert.match(
    src('startos/fileModels/bitcoin.conf.ts'),
    /export const defaultPruneMib = 5000\b/,
  )
  const seed = src('startos/init/seedFiles.ts')
  assert.match(seed, /prune: defaultPruneMib,/)
  assert.match(seed, /zmqEnabled: false,/)
})

test('version chain: own versions only, no cross-flavor migrations', () => {
  const index = src('startos/versions/index.ts')
  assert.match(index, /other: \[v_29_3_24, v_32_1_5\]/)
  assert.doesNotMatch(index, /v_31_2_0|v_32_1_0/)
  assert.match(src('startos/versions/current.ts'), /other: \{\},/)
})
