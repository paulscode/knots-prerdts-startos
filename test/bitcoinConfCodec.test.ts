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

const rewrite = (text: string) => toBitcoinConf(fromBitcoinConf(text))

test('an out-of-range limitclustersize becomes the largest the node accepts', () => {
  assert.equal(
    rewrite(`limitclustersize=-1
main.limitclustersize=9223372036854776
regtest.limitclustersize=101
`),
    `limitclustersize=7500
main.limitclustersize=7500
regtest.limitclustersize=101
`,
  )
})

test('the largest limitclustersize follows the smallest maxmempool in the file', () => {
  assert.equal(
    rewrite(`maxmempool=300
limitclustersize=-1

[main]
maxmempool=5
limitclustersize=-5
limitclustersize=200
`),
    `maxmempool=300
limitclustersize=125

[main]
maxmempool=5
limitclustersize=125
limitclustersize=200
`,
  )
})

test('maxmempool=0 does not impose a memory bound', () => {
  assert.equal(
    rewrite('maxmempool=0\nlimitclustersize=-1\n'),
    'maxmempool=0\nlimitclustersize=7500\n',
  )
})

test('a network that inherits the default bounds the repaired limit', () => {
  assert.equal(
    rewrite('limitclustersize=-1\nregtest.maxmempool=500\n'),
    'limitclustersize=7500\nregtest.maxmempool=500\n',
  )
})

test('Blocks Only reduces the bound on a network without maxmempool', () => {
  assert.equal(
    rewrite(`limitclustersize=-1
regtest.maxmempool=500

[main]
blocksonly=1
`),
    `limitclustersize=125
regtest.maxmempool=500

[main]
blocksonly=1
`,
  )
})

test('the repair uses the mempool settings that will be written', () => {
  const conf = fromBitcoinConf('maxmempool=300\nlimitclustersize=-1\n')
  assert.equal(
    toBitcoinConf({ ...conf, maxmempool: 5 }),
    'maxmempool=5\nlimitclustersize=125\n',
  )
})

test('a double-negative maxmempool sets a positive limit', () => {
  assert.equal(
    rewrite('nomaxmempool=0\nlimitclustersize=-1\n'),
    'nomaxmempool=0\nlimitclustersize=25\n',
  )
})
