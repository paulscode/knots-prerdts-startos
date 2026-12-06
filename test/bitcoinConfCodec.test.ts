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
