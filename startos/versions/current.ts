import { VersionInfo } from '@start9labs/start-sdk'
import { sdk } from '../sdk'
import { rootDir } from '../utils'
import { moveLegacyWallets } from '../walletLayout'

const notes = [
  'Bitcoin Knots SHA256 32.1 (32.1.knots-sha256.20261130) on Bitcoin Core 32.1, in step with the drop-in Bitcoin Knots SHA256 package again. This revision needs StartOS 0.4.3 or newer; on an older StartOS the newest version offered is revision 5. Full release notes: https://github.com/paulscode/knots-sha256/releases/tag/v32.1.knots-sha256.20261130',
  "Updating from a revision before 32.1:5 also applies that revision's changes: a Datacarrier Cost of 1 that earlier versions wrote at install becomes the new default 2 once (set 1 again in Mempool Settings to keep it), the software expiry the 29.3 settings form wrote is dropped, the new spam filters are on by default, and Maximum Connections is at least 53.",
  'Wallets using the default location move into the wallets folder, so backups keep wallets named after blockchain data folders. A backup now stops with an error, rather than leaving a wallet out, if one still sits inside a folder backups exclude.',
  'Backups no longer include the temporary chainstate and download of Download UTXO Snapshot. After a restore, Download UTXO Snapshot is offered again until the node has synced.',
  'When a number setting appears more than once in bitcoin.conf, the configuration actions now show and keep the value Bitcoin uses.',
  'Peers that connect through your .onion address learn only that address, never your public IP address, and a misbehaving one is disconnected without affecting your other onion peers. Requires Tor 0.4.9.17:4 or later.',
  'ZeroMQ notifications, when turned on, are reachable only by other services on this server, no longer from your local network. The ZeroMQ Block and ZeroMQ Transaction interfaces are removed; services that use ZeroMQ are unaffected.',
  'Bitcoin accepts up to 64 RPC connections at once by default, so services can run alongside it without stalling its health checks. Adjust the limit under Max RPC Connections in RPC Settings.',
  'The Wallet actions become available once the running node confirms that wallet RPCs are enabled. Connections from onion peers close when Bitcoin stops.',
  'Peer Settings offers Private Broadcast, which sends each transaction submitted over RPC through its own short-lived Tor or I2P connection.',
  'Send Coins and Send All Coins warn before spending and check the amount and fee rate before they send.',
  'On disks under roughly 900 GB, the Pruning setting can no longer be left empty.',
  'Stopping Bitcoin no longer waits for a health check to finish. An empty Connect list in Peer Settings turns off automatic outbound connections. The built-in I2P router now uses i2pd 3.0.',
].join(' ')

export const current = VersionInfo.of({
  // #knotsprerdts is this package's flavor and never changes (Datum (SHA256)
  // Companion depends on >=#knotsprerdts:29.3:29). 32.1 is the Bitcoin Core base
  // of the installed Bitcoin Knots SHA256 release; the trailing number is this
  // package's own revision.
  version: '#knotsprerdts:32.1:6',
  releaseNotes: {
    en_US: notes,
    es_ES: notes,
    de_DE: notes,
    pl_PL: notes,
    fr_FR: notes,
  },
  migrations: {
    // Data written before this revision keeps wallets at the datadir root.
    up: async () => moveLegacyWallets(sdk.volumes.main.path, rootDir),
    // Every earlier release reads wallets/ when it exists (the node's
    // GetWalletDir), so going back needs no move.
    down: async () => {},
    // Its own package id: no cross-flavor migrations.
    other: {},
  },
})
