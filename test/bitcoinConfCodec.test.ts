import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  fromBitcoinConf,
  toBitcoinConf,
} from '../startos/fileModels/bitcoinConfCodec.ts'

test('rewrites legacy decimal policy values without losing low bits', () => {
  const conf = fromBitcoinConf(`maxscriptsize=9007199254740993
bytespersigop=4294967296
bytespersigopstrict=-1
maxmempool=300
`)

  assert.deepEqual(conf, {
    maxscriptsize: '1',
    bytespersigop: '0',
    bytespersigopstrict: '4294967295',
    maxmempool: '300',
  })
})

test('matches legacy decimal prefix parsing and signed 64-bit saturation', () => {
  assert.deepEqual(
    fromBitcoinConf(`maxscriptsize=+1650.5
bytespersigop=9223372036854775808
bytespersigopstrict=-9223372036854775809
`),
    {
      maxscriptsize: '1650',
      bytespersigop: '4294967295',
      bytespersigopstrict: '0',
    },
  )
})

test('rewrites network overrides without reordering repeated options', () => {
  const conf = fromBitcoinConf(`regtest.bytespersigopstrict=-1

[main]
maxscriptsize=-1
maxscriptsize=1650
`)

  assert.equal(
    toBitcoinConf(conf),
    `regtest.bytespersigopstrict=4294967295

[main]
maxscriptsize=4294967295
maxscriptsize=1650
`,
  )
})

test('an out-of-range limitclustersize becomes the largest the node accepts', () => {
  assert.deepEqual(
    fromBitcoinConf(`limitclustersize=-1
main.limitclustersize=9223372036854776
regtest.limitclustersize=101
`),
    {
      limitclustersize: '7500',
      'main.limitclustersize': '7500',
      'regtest.limitclustersize': '101',
    },
  )
})

test('the largest limitclustersize follows the smallest maxmempool in the file', () => {
  assert.deepEqual(
    fromBitcoinConf(`maxmempool=300
limitclustersize=-1

[main]
maxmempool=5
limitclustersize=-5
limitclustersize=200
`),
    {
      maxmempool: '300',
      limitclustersize: '125',
      main: { maxmempool: '5', limitclustersize: ['125', '200'] },
    },
  )
})

test('a maxmempool of 0 or less does not count; the default 300 MB applies', () => {
  assert.deepEqual(
    fromBitcoinConf(`maxmempool=0
limitclustersize=-1
`),
    { maxmempool: '0', limitclustersize: '7500' },
  )
})
