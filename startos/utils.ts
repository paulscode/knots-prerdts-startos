import { T } from '@start9labs/start-sdk'
import { rm } from 'fs/promises'
import { storeJson } from './fileModels/store.json'
import { i18n } from './i18n'
import { sdk } from './sdk'

// Host ids (the `sdk.MultiHost.of` groups) — distinct from the interface ids
// exported on them. Used for `sdk.host.getOwn`/`get` lookups.
export const rpcHostId = 'rpc'
export const peerHostId = 'peer'
export const zmqHostId = 'zmq'
export const i2pConsoleHostId = 'i2p-console'

/**
 * The whitelisted p2p listener, for services on the LXC bridge. Bound without
 * an exported interface, so it is reachable only over the bridge — a dependent
 * resolves it with `sdk.host.getBridgeAddress({ hostId: peerLocalHostId,
 * internalPort: peerPortLocal })`.
 *
 * A dependent that fetches blocks over p2p (electrs, NBXplorer) must use this
 * host rather than `peerHostId`: the latter maps onto the plain `bind`, where
 * it lands with no permissions alongside public inbound peers.
 */
export const peerLocalHostId = 'peer-local'

/**
 * bitcoind's own RPC listener, REST included, for services on the LXC bridge.
 * Bound without an exported interface, so it is reachable only over the
 * bridge — a dependent resolves it with `sdk.host.getBridgeAddress({ hostId:
 * rpcLocalHostId, internalPort: rpcPortLocal })`.
 *
 * `rpcHostId` maps onto the proxy, which answers JSON-RPC only, so a dependent
 * that reads over REST (electrs) must use this host. It bypasses the proxy, so
 * a pruned node's missing blocks are not fetched here.
 */
export const rpcLocalHostId = 'rpc-local'

// Interface ids (the exported service interfaces on the hosts above).
export const rpcInterfaceId = 'rpc'
export const peerInterfaceId = 'peer'

export const zmqPortBlock = 28332
export const zmqPortTransaction = 28333

/**
 * Host-side ports this package prefers.
 *
 * These are the ONLY ports that differ from the drop-in package. Every
 * container-side port below is left exactly as it sets them, because each
 * package gets its own bridge IP and so internal ports cannot collide between
 * packages. Only the host-side bindings compete, and this package is designed
 * to sit alongside the main `bitcoind` rather than replace it.
 *
 * `preferredExternalPort` is a request, not a reservation: the first service to
 * claim a port gets it and later claimants silently fall back to a random one.
 * So these exist for predictability, not to prevent an error, and no dependent
 * should ever assume them. Resolve the live binding instead.
 */
export const rpcPortExternal = 18432
export const peerPortLocalExternal = 18434
export const rpcPortLocalExternal = 18435
export const zmqPortBlockExternal = 18532
export const zmqPortTransactionExternal = 18533
export const peerPortOnionExternal = 18436

/** Host-side port the public `peer` binding prefers. */
export const peerPortExternal = 18433
/** Container port bitcoind plain-binds (`bind`); the `peer` binding maps here. */
export const peerPortInternal = 58333
/** Container port bitcoind whitelists (`whitebind`); the `peer-local` binding maps here. */
export const peerPortLocal = 58334
/** Container port Tor forwards onion peers to; relayed to `peerPortOnionLoopback`. */
export const peerPortOnion = 58335
/** Port bitcoind binds `=onion` on loopback, where Core expects its Tor peers to arrive from. */
export const peerPortOnionLoopback = 58336

/** Container port the proxy serves JSON-RPC on; the `rpc` binding maps here. */
export const rpcPort = 8332
/** Container port bitcoind binds (`rpcbind`); the `rpc-local` binding maps here. */
export const rpcPortLocal = 58332

export const rpcbind = `0.0.0.0:${rpcPortLocal}`
export const rpcallowip = '0.0.0.0/0'

export const rootDir = '/root/.bitcoin'
export const ipcSocketPath = `unix:${rootDir}/ipc/bitcoin-core.sock`
export const rpccookiefile = '.cookie'

export const snapshotDownloadMount = 'tmp'
/** Backups omit this scratch subtree, not its siblings. */
export const snapshotDownloadDir = `${snapshotDownloadMount}/snap`

/** The volume dependents mount read-only for RPC (bitcoin-core-startos 31.2:4), holding copies bitcoind never touches. Mount the volume, never a file in it: each start replaces the copies. */
export const rpcVolumeId = 'public'
export const rpcCookieName = '.cookie'
/** bitcoind's `prune` setting, `0` when unpruned (read by LND for assumechanvalid). */
export const rpcPruneName = 'prune'

export const i2pSamPort = 7656
export const i2pUiPort = 7070
export const i2pControlPort = 7650
export const i2pSocksPort = 4447

export const i2PSamAddress = `127.0.0.1:${i2pSamPort}`

export const bitcoinMounts = sdk.Mounts.of().mountVolume({
  volume: sdk.volumes.main,
  subpath: null,
  mountpoint: rootDir,
  readonly: false,
})

export async function deleteIndex(
  effects: T.Effects,
  index: 'blockfilter' | 'coinstatsindex' | 'txindex',
) {
  await sdk.SubContainer.withTemp(
    effects,
    { imageId: 'bitcoind' },
    bitcoinMounts,
    `delete-${index}`,
    async (subc) => {
      await rm(`${subc.rootfs}${rootDir}/indexes/${index}`, {
        recursive: true,
        force: true,
      })
    },
  )
}

export type GetNetworkInfo = {
  networkactive: boolean
  connections: number
  connections_in: number
  connections_out: number
}

export type GetBlockchainInfo = {
  chain: string
  blocks: number
  headers: number
  bestblockhash: string
  difficulty: number
  mediantime: number
  verificationprogress: number
  initialblockdownload: boolean
  chainwork: string
  size_on_disk: number
  pruned: boolean
  pruneheight?: number
  automatic_pruning?: boolean
  prune_target_size?: number
  softforks: Record<
    string,
    {
      type: string
      bip9?: {
        status: string
        bit?: number
        start_time: number
        timeout: number
        since: number
        statistics?: {
          period: number
          threshold: number
          elapsed: number
          count: number
          possible: boolean
        }
      }
      height?: number
      active: boolean
    }
  >
  warnings: string
}

export type ChainTip = {
  height: number
  hash: string
  branchlen: number
  status:
    | 'active'
    | 'invalid'
    | 'headers-only'
    | 'valid-headers'
    | 'valid-fork'
    | 'unknown'
}

export type GetChainstates = {
  headers: number
  chainstates: {
    blocks: number
    snapshot_blockhash?: string
    validated: boolean
  }[]
}

/** RPC connection args shared by bitcoin-cli and shell-script wrappers.
 *  Pass `wallet` to scope a wallet RPC to a specific wallet — required once
 *  more than one wallet is loaded, or bitcoind fails with error -19. */
export function rpcArgs(opts: { wallet?: string } = {}): string[] {
  return [
    `-conf=${rootDir}/bitcoin.conf`,
    `-rpccookiefile=${rootDir}/${rpccookiefile}`,
    `-rpcport=${rpcPortLocal}`,
    ...(opts.wallet !== undefined ? [`-rpcwallet=${opts.wallet}`] : []),
  ]
}

/** Full bitcoin-cli command prefix for actions running in temp subcontainers. */
export function bitcoinCliArgs(opts: { wallet?: string } = {}): string[] {
  return ['bitcoin-cli', ...rpcArgs(opts)]
}

export const localBitcoinCliArgs = () => [
  ...bitcoinCliArgs(),
  '-rpcconnect=127.0.0.1',
]

export const listWalletsArgs = () => [...localBitcoinCliArgs(), 'listwallets']

type BitcoinCliResult = { exitCode: number | null; stderr: string | Buffer }

export function bitcoinCliErrorCode(result: BitcoinCliResult): number | null {
  if (!result.exitCode) return null
  const code = /^error code: (-\d+)$/m.exec(String(result.stderr))?.[1]
  return code === undefined ? null : Number(code)
}

export function parseWalletList(stdout: string | Buffer): string[] {
  const wallets: unknown = JSON.parse(String(stdout))
  if (
    !Array.isArray(wallets) ||
    wallets.some((name) => typeof name !== 'string')
  )
    throw new Error('Invalid listwallets response')
  return wallets
}

/** Null when the RPC response does not establish wallet availability. */
export function walletRpcAvailability(
  result: BitcoinCliResult & { stdout: string | Buffer },
): boolean | null {
  if (bitcoinCliErrorCode(result) === -32601) return false
  if (result.exitCode !== 0) return null
  try {
    parseWalletList(result.stdout)
    return true
  } catch {
    return null
  }
}

export const defaultWalletName = 'coin'

function walletSendFeeError(): string {
  return i18n(
    'Must be greater than 0 and at most 1000 sat/vB, with up to 3 decimal places.',
  )
}

export const walletSendFee = sdk.Value.dynamicText(async () => ({
  name: i18n('Fee'),
  description: i18n(
    'Fee rate in sat/vB: greater than 0 and at most 1000, with up to 3 decimal places.',
  ),
  required: true,
  default: null,
  patterns: [
    {
      regex: '^(?=.*[1-9])([0-9]{1,3}(\\.[0-9]{1,3})?|1000(\\.0{1,3})?)$',
      description: walletSendFeeError(),
    },
  ],
}))

export function assertNonemptyWalletSendFee(fee: string): void {
  if (fee === '') throw new Error(walletSendFeeError())
}

/** Display label for a wallet name — bitcoind's default wallet is '' (empty). */
export function walletLabel(name: string): string {
  return name === '' ? i18n('(default wallet)') : name
}

/** The wallet the Wallet-group Actions are currently pointed at
 *  (set via the Select Wallet action, defaults to `coin`).
 *  Pass `effects` to subscribe reactively (metadata builders); omit it for a
 *  one-shot read (execution functions). */
export async function getSelectedWallet(effects?: T.Effects): Promise<string> {
  const selected = storeJson.read((s) => s.selectedWallet)
  return (
    (effects ? await selected.const(effects) : await selected.once()) ??
    defaultWalletName
  )
}

export const walletBlockReason = (available: boolean | null) =>
  available === true
    ? null
    : available === false
      ? ('Wallet is disabled' as const)
      : ('The Bitcoin RPC Interface is not ready' as const)

/** Wallet actions require confirmed RPC availability for this run. */
export async function walletVisibility(
  effects: T.Effects,
): Promise<'enabled' | { disabled: string }> {
  const available = await storeJson
    .read((s) => s.walletRpcAvailable)
    .const(effects)
  const reason = walletBlockReason(available)
  return reason ? { disabled: i18n(reason) } : 'enabled'
}

/** True if `name` is safe to embed in a filesystem path under the datadir.
 *  Notably rejects the default wallet '' (its wallet dir IS the datadir root)
 *  and anything containing path separators. */
export function isPathSafeWalletName(name: string): boolean {
  return (
    name.length > 0 &&
    name !== '.' &&
    name !== '..' &&
    !name.includes('/') &&
    !name.includes('\\')
  )
}

/** Make sure the selected wallet is loaded before issuing wallet RPCs.
 *  For the historical default wallet `coin` this preserves the old behavior
 *  of creating it if it doesn't exist yet. For any other wallet we only
 *  attempt a load — "already loaded" errors are ignored via non-failing exec. */
export async function ensureWalletLoaded(
  subc: { exec: (cmd: string[]) => Promise<unknown> },
  opts: { wallet: string },
): Promise<void> {
  if (opts.wallet === defaultWalletName) {
    await subc.exec([
      'bitcoin-cli',
      ...rpcArgs(),
      'createwallet',
      defaultWalletName,
    ])
  }
  await subc.exec(['bitcoin-cli', ...rpcArgs(), 'loadwallet', opts.wallet])
}

/** Absolute on-disk path of a wallet's directory. Mirrors bitcoind's
 *  GetWalletDir(): wallets live under `<datadir>/wallets/` when that directory
 *  exists, otherwise directly in the datadir. Callers must pre-validate `wallet`
 *  with isPathSafeWalletName before deleting the returned path. */
export async function resolveWalletDir(
  subc: { exec: (cmd: string[]) => Promise<{ exitCode: number | null }> },
  wallet: string,
): Promise<string> {
  const walletsRoot = `${rootDir}/wallets`
  const hasWalletsRoot =
    (await subc.exec(['test', '-d', walletsRoot])).exitCode === 0
  return `${hasWalletsRoot ? walletsRoot : rootDir}/${wallet}`
}

export const zmqBundle = {
  zmqpubrawblock: `tcp://[::]:${zmqPortBlock}`,
  zmqpubhashblock: `tcp://[::]:${zmqPortBlock}`,
  zmqpubrawtx: `tcp://[::]:${zmqPortTransaction}`,
  zmqpubhashtx: `tcp://[::]:${zmqPortTransaction}`,
  zmqpubsequence: `tcp://[::]:${zmqPortTransaction}`,
}
