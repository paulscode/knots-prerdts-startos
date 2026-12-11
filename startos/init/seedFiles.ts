import { mkdir } from 'fs/promises'
import {
  bitcoinConfFile,
  defaultDatacarriercost,
  defaultDbbatchsize,
  defaultDbcache,
  defaultPruneMib,
} from '../fileModels/bitcoin.conf'
import { i2pdConfFile } from '../fileModels/i2pd.conf'
import { storeJson } from '../fileModels/store.json'
import { sdk } from '../sdk'
import { i2PSamAddress } from '../utils'
import { walletDir } from '../walletLayout'

export const seedFiles = sdk.setupOnInit(async (effects, kind) => {
  if (!kind) return

  // install, update, restore
  // A restore brings back no chainstate.
  await storeJson.merge(
    effects,
    kind === 'restore' ? { fullySynced: false, snapshotInUse: false } : {},
  )
  await i2pdConfFile.merge(effects, {})

  if (kind === 'install') {
    await mkdir(sdk.volumes.main.subpath(walletDir), { recursive: true })
    // A new install starts at the 32.x datacarriercost, so the one-time 1 -> 2 step never applies to it
    await storeJson.merge(effects, { datacarriercost32: true })
    await bitcoinConfFile.merge(effects, {
      // Cleared rather than left unwritten, so a fresh install and one that
      // upgraded into this version read the same.
      zmqEnabled: false,
      blockfilters: { blockfilterindex: true },
      dbcache: defaultDbcache(),
      dbbatchsize: defaultDbbatchsize(),
      natpmp: false,
      // Written rather than left to the binary's own default (true for series
      // 31) so the choice belongs to this install and survives a series that
      // changes it. Only on install: an existing node keeps its bitcoin.conf.
      rejecttokens: true,
      datacarriercost: defaultDatacarriercost,
      // Pruned on every fresh install: this node is a companion meant to run
      // beside your main one (see defaultPruneMib). Existing installs keep
      // whatever they already have.
      prune: defaultPruneMib,
      raw: {
        i2psam: i2PSamAddress,
      },
    })
  } else {
    await bitcoinConfFile.merge(effects, {})
  }
})
