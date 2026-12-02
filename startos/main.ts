import { healthFns, TOML } from '@start9labs/start-sdk'
import { access, readFile, rename, rm, writeFile } from 'fs/promises'
import { request } from 'node:https'
import { socksHostId, socksPort } from 'tor-startos/startos/utils'
import { bitcoinConfFile } from './fileModels/bitcoin.conf'
import { i2pdConfFile } from './fileModels/i2pd.conf'
import { storeJson } from './fileModels/store.json'
import { i18n } from './i18n'
import { CHURN_FAMILY_COUNT, i2pdLogFilter } from './i2pdLogFilter'
import { bounded, CHECK_TIMEOUT_MS } from './boundedCheck'
import { sdk } from './sdk'
import {
  bitcoinCliArgs,
  bitcoinMounts,
  ChainTip,
  GetChainstates,
  GetBlockchainInfo,
  GetNetworkInfo,
  i2pControlPort,
  peerPortOnion,
  peerPortOnionLoopback,
  rootDir,
  rpccookiefile,
  rpcCookieName,
  rpcPort,
  rpcPortLocal,
  rpcPruneName,
  rpcVolumeId,
  ipcSocketPath,
} from './utils'

// JSON-RPC helper for i2pd's I2PControl API (uses self-signed cert)
const i2pControlRpc = (method: string, params: Record<string, unknown>) =>
  new Promise<any>((resolve, reject) => {
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
    const req = request(
      {
        hostname: '127.0.0.1',
        port: i2pControlPort,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
        rejectUnauthorized: false,
      },
      (res) => {
        let data = ''
        res.on('data', (chunk: string) => (data += chunk))
        res.on('end', () => {
          try {
            resolve(JSON.parse(data))
          } catch {
            reject(new Error('Invalid JSON'))
          }
        })
      },
    )
    req.on('error', reject)
    // No reply in 10 s rejects, which the I2P check reads as still starting.
    req.setTimeout(10_000, () => req.destroy(new Error('I2PControl timed out')))
    req.write(body)
    req.end()
  })

/**
 * "Still starting", carrying bitcoind's own reason when it gave one.
 * bitcoin-cli exits |code| and writes `error code: <n>`, `error message:`, then
 * the message; -28 is RPC_IN_WARMUP, whose message is the startup step the node
 * is on ("Verifying blocks…", or "Replaying blocks…" after an unclean stop).
 */
const startingResult = (res: {
  exitCode: number | null
  stderr: string | Buffer
}) => {
  const step =
    res.exitCode === 28
      ? String(res.stderr).split('\n').slice(2).join('\n').trim()
      : ''
  return {
    result: 'starting' as const,
    message: step
      ? i18n('Bitcoin is starting: ${step}', { step })
      : i18n('Bitcoin is starting…'),
  }
}

/** getindexinfo's keys, as the settings screens label them. */
const indexLabel = (name: string) =>
  name === 'txindex'
    ? i18n('Transaction Index')
    : name === 'basic block filter index'
      ? i18n('Block Filter Index')
      : name === 'coinstatsindex'
        ? i18n('Coinstats Index')
        : name

export const main = sdk.setupMain(async ({ effects }) => {
  /**
   * ======================== Setup ========================
   */
  console.log('Starting Bitcoin!')

  // get store.json but don't watch for changes
  const store = await storeJson.read().once()
  if (!store) {
    throw new Error('No store')
  }
  // get bitcoin.conf and watch for changes
  const bitcoinConf = await bitcoinConfFile.read().const(effects)
  if (!bitcoinConf) {
    throw new Error('No bitcoin.conf')
  }

  // get i2pd.conf and watch for changes
  const i2pdConf = await i2pdConfFile.read().const(effects)

  const { reindexBlockchain, reindexChainstate, enableIpc } = store

  // Tor SOCKS over the bridge. The bridge address only changes when tor's
  // binding does — with the 9050 fallback it stays constant across tor
  // install/update/uninstall, so this .const() never restarts Bitcoin unless
  // tor lands on a different port (then one healing restart). A dead bridge
  // address is just connection-refused, so -onion is always safe to pass.
  const torSocks = await sdk.host
    .getBridgeAddress(effects, {
      packageId: 'tor',
      hostId: socksHostId,
      internalPort: socksPort,
      fallbackPort: socksPort,
    })
    .const()

  // track Tor install/run state dynamically for the health check (no restart)
  let torInstalled = false
  let torRunning = false
  sdk.getStatus(effects, { packageId: 'tor' }).onChange((status) => {
    torInstalled = status !== null
    torRunning = status?.desired.main === 'running'
    return { cancel: false }
  })

  // StartOS runs the onion service for the peer interface (watchHosts writes its
  // addresses as externalip) and Tor's SOCKS port is passed as -onion. bitcoind's
  // own onion service needs Tor's control port, which nothing serves inside this
  // container, so -listenonion only produced failed attempts; Core 32 logs each
  // one as a warning. Turning it off changes nothing else: binds are explicit, and
  // -onlynet=onion and private broadcast are satisfied by -onion.
  const bitcoinArgs: string[] = [`-onion=${torSocks}`, '-listenonion=0']

  if (reindexBlockchain) {
    bitcoinArgs.push('-reindex')
    await storeJson.merge(effects, { reindexBlockchain: false })
  } else if (reindexChainstate) {
    bitcoinArgs.push('-reindex-chainstate')
    await storeJson.merge(effects, { reindexChainstate: false })
  }
  if (enableIpc) {
    bitcoinArgs.push(`-ipcbind=${ipcSocketPath}`)
  }

  const bitcoindSub = await sdk.SubContainer.eager(
    effects,
    { imageId: 'bitcoind' },
    bitcoinMounts,
    'bitcoind-sub',
  )

  const rpcCookiePath = `${rootDir}/${rpccookiefile}`

  // Dependents built against bitcoin-core-startos 31.2:4 and later (electrs
  // 0.12.1:1, lnd 0.21.8-beta:2, mempool 3.3.2:7) mount only the `public` volume
  // and read .cookie and prune there, instead of mounting all of main (which
  // exposed the wallets). bitcoind's own main/.cookie is unchanged, for
  // bitcoin-cli, the actions, the proxy and older dependents. The copies are
  // written through a temp file and a rename once bitcoind is ready
  // (publish-rpc below) and removed at every start, so a missing copy still
  // means Bitcoin is down.
  const publish = async (name: string, data: string, mode?: number) => {
    const path = sdk.volumes[rpcVolumeId].subpath(name)
    await writeFile(`${path}.tmp`, data, { mode })
    await rename(`${path}.tmp`, path)
  }

  // remove the cookie and its published copy
  for (const path of [
    `${bitcoindSub.rootfs}${rpcCookiePath}`,
    sdk.volumes[rpcVolumeId].subpath(rpcCookieName),
  ]) {
    await rm(path, { force: true, recursive: true })
  }

  /**
   * One read-only bitcoin-cli call for the health checks below, parsed. Every
   * outcome is a value: a node not answering yet reads as `starting` (carrying
   * its warmup step where it gave one), and a call that cannot be run or whose
   * reply cannot be parsed reads as `failure`, neither being a state bitcoind
   * reaches while it is running normally. `exec` rather than `execFail`
   * because a non-zero exit is the expected signal here, not an error.
   */
  const probe = async <T>(
    ...cmd: string[]
  ): Promise<{ value: T } | { health: healthFns.HealthCheckResult }> => {
    try {
      const res = await bitcoindSub.exec([
        ...bitcoinCliArgs(),
        '-rpcconnect=127.0.0.1',
        // Below CHECK_TIMEOUT_MS, so a slow node gives up here first and the
        // check reports it, instead of the 15-minute default holding the run.
        '-rpcclienttimeout=50',
        ...cmd,
      ])
      if (
        res.exitCode !== 0 ||
        typeof res.stdout !== 'string' ||
        res.stdout === ''
      ) {
        return { health: startingResult(res) }
      }
      return { value: JSON.parse(res.stdout) as T }
    } catch (e) {
      return {
        health: {
          result: 'failure' as const,
          message: i18n('Could not read ${cmd} from Bitcoin: ${error}', {
            cmd: cmd[0],
            error: String(e),
          }),
        },
      }
    }
  }

  /**
   * ======================== Daemons ========================
   *
   * Unconditional daemons are chained synchronously on baseDaemons.
   * i2pd's factory is async and returns null to skip; the proxy's is async
   * for its config write. Type assertions (as [...]) are needed because
   * async factories weaken TypeScript's contextual typing.
   */

  const i2pEnabled = !!bitcoinConf.raw?.i2psam
  const externalip = bitcoinConf.raw?.externalip
  const onlynetList = [bitcoinConf.onlynet ?? []].flat()
  const onlynetActive = onlynetList.length > 0
  const excludedByOnlynetResult = () => ({
    result: 'disabled' as const,
    message: i18n('Excluded by onlynet'),
  })

  const runI2pd = i2pEnabled && (!onlynetActive || onlynetList.includes('i2p'))

  const i2pdSub = runI2pd
    ? await sdk.SubContainer.eager(
        effects,
        { imageId: 'i2pd' },
        sdk.Mounts.of().mountVolume({
          volumeId: 'i2pd',
          mountpoint: '/home/i2pd',
          subpath: null,
          readonly: false,
          type: 'directory',
        }),
        'i2pd-sub',
      )
    : null

  // ---- Build daemon chain step by step ----

  const base = sdk.Daemons.of(effects)
    .addOneshot('nocow', {
      subcontainer: bitcoindSub,
      exec: {
        command: [
          'sh',
          '-c',
          `rm -f ${rootDir}/ipc/bitcoin-core.sock; find ${rootDir} \\( -type d -o -type f \\) -exec chattr +C {} +`,
        ],
      },
      requires: [],
    })
    .addOneshot('clean-chainstate-old', {
      subcontainer: bitcoindSub,
      exec: {
        command: [
          'sh',
          '-c',
          `rm -rf ${rootDir}/chainstate.old ${rootDir}/*/chainstate.old`,
        ],
      },
      requires: [],
    })

  const withBitcoind = await base
    .addDaemon('bitcoind', {
      subcontainer: bitcoindSub,
      exec: {
        // bitcoin-node is the multiprocess build that can serve IPC
        command: [
          enableIpc ? '/opt/bitcoin/libexec/bitcoin-node' : 'bitcoind',
          ...bitcoinArgs,
        ],
        sigtermTimeout: 300_000,
      },
      ready: {
        display: 'RPC',
        fn: bounded(
          async () => {
            try {
              await access(`${bitcoindSub.rootfs}${rpcCookiePath}`)
            } catch {
              console.log('Waiting for cookie to be created')
              return {
                message: i18n('The Bitcoin RPC Interface is not ready'),
                result: 'starting',
              }
            }

            return sdk.healthCheck.checkPortListening(effects, rpcPortLocal, {
              successMessage: i18n('The Bitcoin RPC Interface is ready'),
              errorMessage: i18n('The Bitcoin RPC Interface is not ready'),
            })
          },
          () => ({
            result: 'starting' as const,
            message: i18n('The Bitcoin RPC Interface is not ready'),
          }),
          CHECK_TIMEOUT_MS,
          'bitcoind ready check',
        ),
      },
      requires: ['nocow', 'clean-chainstate-old'],
    })
    // Onion peers reach bitcoind from 127.0.0.1, the one source Core never discourages as a whole.
    .addDaemon('onion-relay', {
      subcontainer: bitcoindSub,
      exec: {
        // tini -g signals socat's whole process group, so per-connection children exit with it.
        command: [
          'tini',
          '-s',
          '-g',
          '--',
          'socat',
          `TCP-LISTEN:${peerPortOnion},fork,reuseaddr`,
          `TCP:127.0.0.1:${peerPortOnionLoopback}`,
        ],
      },
      ready: {
        display: null,
        fn: () =>
          sdk.healthCheck.checkPortListening(effects, peerPortOnion, {
            successMessage: 'Onion relay is listening',
            errorMessage: 'Onion relay is not listening',
          }),
      },
      requires: [],
    })
    .addHealthCheck('sync-progress', {
      ready: {
        display: i18n('Blockchain Sync'),
        trigger: sdk.trigger.statusTrigger(30_000, {
          starting: 5_000,
          failure: 5_000,
        }),
        fn: bounded(
          async () => {
            const res = await probe<GetBlockchainInfo>('getblockchaininfo')
            if ('health' in res) return res.health

            const info = res.value
            const syncing = {
              message: i18n('Syncing blocks...${percentage}%', {
                percentage: (info.verificationprogress * 100).toFixed(2),
              }),
              result: 'loading' as const,
            }
            const synced = {
              message: i18n('Bitcoin is fully synced'),
              result: 'success' as const,
            }

            // bitcoind latches initialblockdownload false for the life of the
            // process, so a node that falls behind later still reports false.
            // Two or more headers ahead is behind; one is a new block between
            // its header and its connection (Core's IsCurrentForFeeEstimation
            // draws the same line).
            if (!info.initialblockdownload) {
              const behind = info.headers - info.blocks
              if (behind < 2) return synced
              return {
                result: 'loading' as const,
                message: i18n('Catching up: ${count} blocks behind', {
                  count: String(behind),
                }),
              }
            }

            // At genesis nothing sits above the tip to find yet either, and
            // verificationprogress is still 0 — the header chain is the only
            // thing moving.
            if (info.blocks === 0)
              return {
                result: 'loading' as const,
                message: info.headers
                  ? // A string, not the number: SDK 2.0.9's i18n formats a number
                    // with Intl in the container's locale, which is C, and throws.
                    i18n('Syncing block headers: ${count}', {
                      count: String(info.headers),
                    })
                  : i18n('Syncing block headers…'),
              }

            // A tip list that cannot be read leaves `active` unset, which reads
            // as syncing — the safe direction for a progress meter.
            const tipsRes = await probe<ChainTip[]>('getchaintips')
            const tips = 'value' in tipsRes ? tipsRes.value : []
            const active = tips.find((t) => t.status === 'active')

            return !active ||
              tips.some(
                (t) =>
                  t.status !== 'active' &&
                  t.status !== 'invalid' &&
                  t.height > active.height,
              )
              ? syncing
              : synced
          },
          () => ({
            result: 'starting' as const,
            message: i18n('Bitcoin did not answer this check within a minute'),
          }),
          CHECK_TIMEOUT_MS,
          'sync-progress',
        ),
      },
      requires: ['bitcoind'],
    })
    // A loaded UTXO snapshot clears initialblockdownload at the tip while the
    // blocks beneath its base are still being downloaded and validated.
    // Dependents (electrs 0.12.0:7 and later) wait on this check by id.
    .addHealthCheck('background-validation', {
      ready: {
        display: i18n('Background Validation'),
        trigger: sdk.trigger.statusTrigger(30_000, {
          starting: 5_000,
          failure: 5_000,
        }),
        fn: bounded(
          async () => {
            const res = await probe<GetChainstates>('getchainstates')
            if ('health' in res) return res.health

            const { chainstates } = res.value
            const snapshot = chainstates.find(
              (c) => c.snapshot_blockhash && !c.validated,
            )
            if (!snapshot?.snapshot_blockhash)
              return {
                result: 'success' as const,
                message: i18n('Every block is validated'),
              }

            const baseRes = await probe<{ height: number }>(
              'getblockheader',
              snapshot.snapshot_blockhash,
            )
            if ('health' in baseRes) return baseRes.health

            const background = chainstates.find((c) => !c.snapshot_blockhash)
            return {
              result: 'loading' as const,
              message: i18n('Validating historical blocks: ${percentage}%', {
                percentage: (
                  ((background?.blocks ?? 0) / baseRes.value.height) *
                  100
                ).toFixed(2),
              }),
            }
          },
          () => ({
            result: 'starting' as const,
            message: i18n('Bitcoin did not answer this check within a minute'),
          }),
          CHECK_TIMEOUT_MS,
          'background-validation',
        ),
      },
      requires: ['bitcoind'],
    })
    .addOneshot('publish-rpc', {
      subcontainer: null,
      exec: {
        fn: async () => {
          await publish(
            rpcCookieName,
            await readFile(`${bitcoindSub.rootfs}${rpcCookiePath}`, 'utf8'),
            0o600,
          )
          await publish(rpcPruneName, String(bitcoinConf.prune ?? 0))
          return null
        },
      },
      requires: ['bitcoind'],
    })
    .addOneshot('synced-true', {
      subcontainer: null,
      exec: {
        fn: async () => {
          if (!store.fullySynced) {
            await sdk.notification.create(effects, {
              level: 'success',
              title: i18n('Sync Complete'),
              message: i18n('The blockchain is fully synced.'),
            })
            await storeJson.merge(effects, {
              fullySynced: true,
              snapshotInUse: false,
            })
            // Keep the in-memory guard in sync so a sync-progress dip and
            // recovery within this run doesn't re-fire the notification.
            store.fullySynced = true
            // Reduce dbcache and dbbatchsize after initial sync to free RAM
            await bitcoinConfFile.merge(effects, {
              dbcache: undefined,
              dbbatchsize: undefined,
            })
          }

          return null
        },
      },
      requires: ['sync-progress', 'background-validation'],
    })
    /**
     * Secondary indexes are built by a background thread that sync-progress
     * cannot see: enabling one on an already-synced node starts a backfill
     * from genesis, during which the RPCs it serves (getrawtransaction,
     * getblockfilter, gettxoutsetinfo) answer for only part of the chain.
     */
    .addHealthCheck('index-sync', {
      ready: {
        display: i18n('Index Sync'),
        trigger: sdk.trigger.statusTrigger(30_000, {
          starting: 5_000,
          failure: 5_000,
        }),
        fn: bounded(
          async () => {
            // Keyed by bitcoind's own name for each index; only the enabled
            // ones are listed, so an empty object means none are.
            const res =
              await probe<
                Record<string, { synced: boolean; best_block_height: number }>
              >('getindexinfo')
            if ('health' in res) return res.health

            const entries = Object.entries(res.value)

            if (!entries.length)
              return {
                result: 'disabled' as const,
                message: i18n('No indexes are enabled'),
              }

            // Report the furthest behind; as each finishes the next takes over.
            const behind = entries
              .filter(([, index]) => !index.synced)
              .sort(
                (a, b) => a[1].best_block_height - b[1].best_block_height,
              )[0]

            if (!behind)
              return {
                result: 'success' as const,
                message: i18n('All enabled indexes are up to date'),
              }

            const tipRes = await probe<GetBlockchainInfo>('getblockchaininfo')
            if ('health' in tipRes) return tipRes.health

            const tip = tipRes.value.blocks

            return {
              result: 'loading' as const,
              message: i18n('Building ${index}: ${percentage}%', {
                index: indexLabel(behind[0]),
                percentage: (tip
                  ? (behind[1].best_block_height / tip) * 100
                  : 0
                ).toFixed(2),
              }),
            }
          },
          () => ({
            result: 'starting' as const,
            message: i18n('Bitcoin did not answer this check within a minute'),
          }),
          CHECK_TIMEOUT_MS,
          'index-sync',
        ),
      },
      requires: ['bitcoind'],
    })
    /**
     * A node with no outbound peer hears about no new blocks, and the sync
     * check keeps reading synced because nothing newer has arrived to compare
     * against. Inbound peers alone are not enough: anyone can connect in.
     */
    .addHealthCheck('peers', {
      ready: {
        display: i18n('Peers'),
        trigger: sdk.trigger.statusTrigger(30_000, {
          starting: 5_000,
          failure: 5_000,
        }),
        gracePeriod: 5 * 60 * 1000,
        fn: bounded(
          async () => {
            const res = await probe<GetNetworkInfo>('getnetworkinfo')
            if ('health' in res) return res.health

            const { networkactive, connections_in, connections_out } = res.value

            if (!networkactive)
              return {
                result: 'disabled' as const,
                message: i18n('Peer-to-peer networking is turned off'),
              }

            if (!connections_out)
              return {
                result: 'failure' as const,
                message: i18n('No outbound peers (inbound: ${inbound})', {
                  inbound: String(connections_in),
                }),
              }

            return {
              result: 'success' as const,
              message: i18n('Outbound: ${outbound}, inbound: ${inbound}', {
                outbound: String(connections_out),
                inbound: String(connections_in),
              }),
            }
          },
          () => ({
            result: 'starting' as const,
            message: i18n('Bitcoin did not answer this check within a minute'),
          }),
          CHECK_TIMEOUT_MS,
          'peers',
        ),
      },
      requires: ['bitcoind'],
    })
    // I2P daemon (conditional)
    .addDaemon('i2pd', async () => {
      if (!i2pdSub) return null
      if (!i2pdConf) throw new Error('No i2pd.conf')

      // Entrypoint runs `ln -s` for certificates, which fails on restarts
      // when the symlink persists on the volume
      await i2pdSub.execFail(['rm', '-rf', '/home/i2pd/data/certificates'], {
        user: 'root',
      })
      // i2pd warns on every start if the client-tunnels file is absent; we
      // ship no client tunnels, so seed an empty one (chown below owns it)
      await i2pdSub.execFail(['touch', '/home/i2pd/data/tunnels.conf'], {
        user: 'root',
      })
      // Fix volume ownership for the non-root i2pd user
      await i2pdSub.execFail(['chown', '-R', 'i2pd', '/home/i2pd'], {
        user: 'root',
      })

      // One line per start so a support reader can tell the filter is
      // engaged, and how big the drop list was, without reading source.
      console.info(
        `i2pd log filter active: ${CHURN_FAMILY_COUNT} known-weather families`,
      )

      return {
        subcontainer: i2pdSub,
        exec: {
          command: sdk.useEntrypoint(),
          // Drop the router's known network-weather lines and prefix what
          // remains `[i2pd]` (see i2pdLogFilter.ts). Both callbacks or
          // neither: supplying either one switches the child's stdio to
          // pipes — all three streams, stdin included — and a pipe nothing
          // reads blocks i2pd once 64 KiB backs up.
          onStdout: i2pdLogFilter(process.stdout),
          onStderr: i2pdLogFilter(process.stderr),
        },
        ready: {
          display: 'I2P',
          // A router that can never bootstrap used to be indistinguishable
          // from one still starting: every branch below returned a bare
          // `starting` with no message, forever. Past the grace period the
          // states that will not resolve on their own now report `failure`
          // and say what is wrong.
          gracePeriod: 5 * 60 * 1000,
          fn: bounded(
            async () => {
              try {
                // i2pd never validates the I2PControl token (PurpleI2P/i2pd#2138)
                // and logs an error for `Token` as an unknown RouterInfo field.
                const info = await i2pControlRpc('RouterInfo', {
                  'i2p.router.net.status': null,
                  'i2p.router.netdb.knownpeers': null,
                  'i2p.router.netdb.activepeers': null,
                })
                const netStatus = info?.result?.['i2p.router.net.status']
                const knownPeers = info?.result?.['i2p.router.netdb.knownpeers']
                const activePeers =
                  info?.result?.['i2p.router.netdb.activepeers']

                // A reply without a usable `result` (e.g. a JSON-RPC error
                // object) used to slip through every guard below — undefined
                // compares false against numbers — and report success. Fail
                // toward `starting` instead.
                if (info?.result == null || netStatus == null) {
                  return {
                    result: 'starting' as const,
                    message: i18n('Starting the I2P router'),
                  }
                }

                // An empty netDb means reseed never landed — the router has
                // nothing to connect to and will not recover on its own. It
                // reseeds over HTTPS by hostname, so the usual cause is that
                // the server cannot resolve names at all.
                if (knownPeers <= 1) {
                  return {
                    result: 'failure' as const,
                    message: i18n(
                      'No peers found. The router could not reach a reseed server, which usually means this server cannot resolve DNS. Check System > DNS Servers.',
                    ),
                  }
                }

                // net.status 0-7 are operational (OK, testing, firewalled, hidden, warnings)
                // net.status 8+ are errors (I2CP, clock skew, no peers, etc.)
                if (netStatus >= 8) {
                  return {
                    result: 'failure' as const,
                    message: i18n(
                      'The I2P router reported error status ${status}',
                      {
                        status: String(netStatus),
                      },
                    ),
                  }
                }

                // Reseeded, but no tunnels yet — this one does resolve itself.
                if (activePeers === 0) {
                  return {
                    result: 'starting' as const,
                    message: i18n('Building the network database'),
                  }
                }

                return {
                  result: 'success' as const,
                  message:
                    bitcoinConf.raw?.i2pacceptincoming !== false
                      ? i18n('Inbound and outbound connections')
                      : i18n('Outbound connections only'),
                }
              } catch {
                return {
                  result: 'starting' as const,
                  message: i18n('Starting the I2P router'),
                }
              }
            },
            () => ({
              result: 'starting' as const,
              message: i18n('The I2P router did not answer within a minute'),
            }),
            CHECK_TIMEOUT_MS,
            'i2pd ready check',
          ),
        },
        requires: [],
      }
    })

  const withI2p = runI2pd
    ? withBitcoind
    : withBitcoind.addHealthCheck('i2p', {
        ready: {
          display: 'I2P',
          fn: () =>
            i2pEnabled
              ? excludedByOnlynetResult()
              : {
                  result: 'disabled' as const,
                  message: i18n('I2P is disabled'),
                },
        },
        requires: [],
      })

  // Tor
  const withTor = withI2p.addHealthCheck('tor', {
    ready: {
      display: 'Tor',
      fn: () => {
        if (!torInstalled) {
          return { result: 'disabled', message: i18n('Tor is not installed') }
        }
        if (!torRunning) {
          return { result: 'disabled', message: i18n('Tor is not running') }
        }
        if (onlynetActive && !onlynetList.includes('onion')) {
          return excludedByOnlynetResult()
        }
        return {
          result: 'success',
          message: externalip?.some((ip) => ip?.includes('.onion'))
            ? i18n('Inbound and outbound connections')
            : i18n('Outbound only. Add an onion address to enable inbound.'),
        }
      },
    },
    requires: [],
  })

  // Clearnet
  const withClearnet = withTor.addHealthCheck('clearnet', {
    ready: {
      display: 'Clearnet',
      fn: () => {
        if (
          onlynetActive &&
          !onlynetList.includes('ipv4') &&
          !onlynetList.includes('ipv6')
        ) {
          return excludedByOnlynetResult()
        }
        return {
          result: 'success',
          message: externalip?.some((ip) => ip && !ip.includes('.onion'))
            ? i18n('Inbound and outbound connections')
            : i18n('Outbound only. Publish an IP address to enable inbound.'),
        }
      },
    },
    requires: [],
  })

  // The proxy fronts the exported RPC port on every node: it answers JSON-RPC
  // only, which keeps bitcoind's unauthenticated REST off the LAN and Tor.
  return withClearnet.addDaemon('proxy', async () => {
    const subcontainer = await sdk.SubContainer.eager(
      effects,
      { imageId: 'proxy' },
      bitcoinMounts,
      'proxy-sub',
    )

    await writeFile(
      `${subcontainer.rootfs}/config.toml`,
      TOML.stringify({
        bitcoind_address: '127.0.0.1',
        bitcoind_port: rpcPortLocal,
        bind_address: '0.0.0.0',
        bind_port: rpcPort,
        cookie_file: rpcCookiePath,
        tor_proxy: torSocks,
        tor_only: onlynetList.length === 1 && onlynetList[0] === 'onion',
        // Users derived from the two passthrough sources carry no explicit
        // fetch_blocks, so this global switch is what grants them on-demand
        // fetching of pruned blocks over p2p. Off, the proxy forwards every
        // getblock straight to bitcoind; on, it re-renders verbosity 1 itself.
        default_fetch_blocks: !!bitcoinConf.prune,
        // Unset, the proxy asks every eligible peer for the same block at once
        // and keeps the first valid answer — N copies of every fetch.
        max_peer_concurrency: 3,
        block_cache_size_mib: 64,
        // Peers reachable only over I2P need i2pd's SOCKS proxy; the fetcher
        // reaches clearnet and .onion peers on its own.
        ...(runI2pd && i2pdConf?.socksproxy.enabled
          ? { i2p_proxy: `127.0.0.1:${i2pdConf.socksproxy.port}` }
          : {}),
        passthrough_rpcauth: `${rootDir}/bitcoin.conf`,
        passthrough_rpccookie: rpcCookiePath,
      }),
    )

    return {
      subcontainer,
      exec: {
        // The verbosity counter starts at Critical, a level the proxy has no
        // call sites for, so unraised it cannot report a failure at all.
        command: [
          '/usr/bin/btc_rpc_proxy',
          '--conf',
          '/config.toml',
          '-vv',
        ] as [string, ...string[]],
      },
      ready: {
        display: i18n('RPC Proxy'),
        fn: bounded(
          () =>
            sdk.healthCheck.checkPortListening(effects, rpcPort, {
              successMessage: i18n('The Bitcoin RPC Proxy is ready'),
              errorMessage: i18n('The Bitcoin RPC Proxy is not ready'),
            }),
          () => ({
            result: 'starting' as const,
            message: i18n('The Bitcoin RPC Proxy is not ready'),
          }),
          CHECK_TIMEOUT_MS,
          'proxy ready check',
        ),
      },
      requires: ['bitcoind' as const],
    }
  })
})
