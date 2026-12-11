# Bitcoin Knots (SHA256) Companion

## Documentation

- [Start9 Bitcoin guides](https://docs.start9.com/bitcoin-guides/) — operating-a-Bitcoin-node guides curated for StartOS users (connecting wallets, dependent services, common workflows).
- [Bitcoin Knots SHA256](https://github.com/paulscode/knots-sha256) — the node this package installs: Bitcoin Knots' policy patch series maintained on top of Bitcoin Core for the SHA256 chain, consensus-identical to Bitcoin Core. Releases and their signed `SHA256SUMS` are published there.
- [About Bitcoin Knots](https://bitcoinknots.org/#about) — the original project's description of how Knots' policy controls differ from Bitcoin Core.
- [Configuration file](https://github.com/paulscode/knots-sha256/blob/v32.1.knots-sha256.20261113/doc/bitcoin-conf.md) — how `bitcoin.conf` is read and what its options mean.
- [Tor](https://github.com/paulscode/knots-sha256/blob/v32.1.knots-sha256.20261113/doc/tor.md) — how the node reaches and accepts peers over Tor.
- [I2P](https://github.com/paulscode/knots-sha256/blob/v32.1.knots-sha256.20261113/doc/i2p.md) — how the node reaches and accepts peers over I2P.
- [ZeroMQ](https://github.com/paulscode/knots-sha256/blob/v32.1.knots-sha256.20261113/doc/zmq.md) — the block and transaction notifications other services subscribe to.
- [Reducing traffic](https://github.com/paulscode/knots-sha256/blob/v32.1.knots-sha256.20261113/doc/reduce-traffic.md) — the upload limit, blocks-only mode and other ways to cut bandwidth.
- [Managing wallets](https://github.com/paulscode/knots-sha256/blob/v32.1.knots-sha256.20261113/doc/managing-wallets.md) — creating, backing up and restoring the node's wallets.
- [assumeutxo](https://github.com/paulscode/knots-sha256/blob/v32.1.knots-sha256.20261113/doc/assumeutxo.md) — how a node syncs from a UTXO snapshot and validates the older blocks in the background.

## What you get on StartOS

- A full Bitcoin Knots SHA256 node — Bitcoin Core 32.x consensus with Knots' policy controls and defaults — with two interfaces: **RPC Interface** (JSON-RPC for wallets and dependent services) and **Peer Interface** (the network port other nodes connect to). ZeroMQ block and transaction notifications reach other services on your server that subscribe to them; ZeroMQ is not exposed to your local network.
- An embedded **i2pd** sidecar that brings up I2P transport automatically — your node accepts inbound peers over I2P out of the box, with a separate **I2P Daemon Console** interface available when you turn the i2pd web console on.
- An automatic Tor outbound proxy (your node reaches `.onion` peers without configuration); add a `.onion` to the Peer Interface to advertise yourself and accept inbound Tor connections too. Peers that reach you over your `.onion` learn only that address, never your public IP.
- Pruned by default, to about 5 GB of blocks, on any disk. This is a companion meant to run beside your main node, so a second full copy of the same chain is rarely what you want. Set **Pruning** to 0 in **Other Settings** for a full archival node; on a disk under roughly 900 GB the field requires at least 550 MiB, so archival is offered only where the disk could hold it. Pruning disables `txindex`. The transition is transparent — pruned nodes route RPC through a small `btc-rpc-proxy` sidecar so the RPC port always serves RPC the same way, and it fetches any block your node has pruned from the peer-to-peer network on demand, so wallets and services see a node that behaves as though nothing were pruned.
- **A separate package from the official Bitcoin service, deliberately.** This is a companion node: its own id, its own ports, its own data. Install it _alongside_ the official Bitcoin or Bitcoin Knots service, not instead of it, and run a Knots node with Knots' policy defaults beside the node your other services already depend on.

  This is the one place this service differs from the drop-in package it is built from. That one shares the `bitcoind` package id with Bitcoin Core and Bitcoin Knots, so switching between them keeps the synced chain. This one does not share it, so there is no switching and nothing is inherited: installing it starts its own Initial Block Download into its own volume. That is the cost of being able to run both at once.

## Getting set up

Bitcoin Knots (SHA256) Companion starts and begins Initial Block Download (IBD) immediately on install.

1. Start the service. Open the Dashboard and watch the sync progress.
2. If you want inbound clearnet peers, add a public IP or hostname on the **Peer Interface**. If you want inbound Tor peers, add a `.onion` there.
3. If you want to expose RPC to a wallet or dependent service that doesn't use the cookie file, run **Generate RPC User Credentials** and supply the username/password to the consumer.

> Initial Block Download takes hours to days depending on hardware and network. The node is functional immediately but RPC calls that depend on chain state will return partial results until sync completes.

## Using Bitcoin Knots SHA256

### RPC

The JSON-RPC API is on port 18432 of this server (8332 inside the service; the main Bitcoin service keeps 8332). The **RPC Interface** is where wallets, indexers, Lightning nodes, and other dependent services connect. Internal services on this StartOS authenticate via the cookie file automatically; external clients need an RPC user (see actions below).

### Configuration

Four configuration actions cover the full set of editable `bitcoin.conf` values, grouped to be navigable:

- **Mempool Settings** — Knots' policy controls (OP_RETURN limits, parasite/token filters, replacement rules, ancestor/descendant limits, dust relay fee, etc.) plus standard mempool sizing.
- **Peer Settings** — `onlynet`, BIP324 v2 transport, private broadcast, I2P SAM proxy on/off, manual peers, max connections. **Connect** turns off automatic outbound connections even if its list is empty. Saving an existing Connect configuration keeps any `addnode` entries written by hand in `bitcoin.conf`.
- **RPC Settings** — RPC threads, work queue, server timeout, and the maximum number of RPC connections (64 by default; raise it if services that use Bitcoin stall).
- **Other Settings** — ZMQ (off by default on this companion; turn it on only if a service subscribes to its notifications), txindex, block templates, the block weight reserved for a mining service's coinbase, coinstats index, block filters (BIP158/157), pruning, dbcache, wallet master switches, NAT-PMP, max upload target, and more. If `bitcoin.conf` specifies an upload limit with a unit suffix, the field appears blank. Entering a number in MiB replaces it.

Turning on txindex, the coinstats index, or block filters after the chain is already synced starts a rebuild from the first block. The **Index Sync** health check on the Dashboard tracks it, and anything relying on that index — transaction lookups, filter-based wallet scans — stays incomplete until it finishes, even though the node itself reports fully synced.

### Preserving a peer .onion address after an update

The update reattaches existing peer addresses to the current peer interface through Tor, keeping their hostname and public port. Keep Tor up to date; reattachment waits until it supports this operation. Unused addresses from a different host can be explicitly selected through the interface's Tor table.

### RPC users

- **Generate RPC User Credentials** — create a username/password pair for an external client.
- **Delete RPC Users** — remove credentials you no longer need.

### Wallet (on-node wallets)

These actions become available once the running node confirms wallet RPCs are enabled:

- **Select Wallet** — choose which wallet the other Wallet actions operate on. It defaults to `coin`, and the dropdown also lists wallets created by dependent services such as BTCPay Server/NBXplorer (including bitcoind's unnamed default wallet).
- **Get Address**, **Get Balance**, **Send Coins**, **Send All Coins**, **Sign Message**. A sent transaction can't be reversed, so check the address and amount before you submit.
- **Backup wallet** / **Restore wallet** / **Remove wallet**. Backup wallet replaces the selected wallet's previous backup, and Restore wallet only works once that wallet has been removed; both ask for confirmation.

Every action above acts on the currently selected wallet, so if you run more than one wallet (for example alongside BTCPay Server) use **Select Wallet** to point them at the right one first — otherwise they operate on `coin`. For day-to-day use prefer a dedicated wallet pointed at the RPC interface; the action surface here is mainly for one-off recovery and maintenance.

### Mining

- **Prioritize Transaction** — bump a transaction's relative priority in the mempool with a fee delta.

### Maintenance

- **Reindex Blockchain** — full reindex; expect a long re-sync.
- **Reindex Chainstate** — rebuild chainstate from existing blocks (not available on pruned nodes).
- **Delete Peer List** — wipe `peers.dat` if peer discovery is misbehaving.
- **Delete Transaction Index** / **Delete Coinstats Index** / **Delete Block Filter Index** — clear a corrupted index so it can be rebuilt. On a pruned node, rebuilding block filters needs Reindex Blockchain.

### Advanced

- **Download UTXO Snapshot (assumeutxo)** — fast-sync from a recent UTXO snapshot; available while running, hidden once fully synced. The URL must be a direct `https://` link to a `.dat` snapshot file, and the download needs 11 GiB of free disk space. Bitcoin reaches the tip quickly, then downloads and validates the older blocks in the background; the **Background Validation** health check tracks that, and services that read the whole chain, such as Electrum servers, can't index until it finishes. The action waits for the running node to confirm its pruning and index settings. It is not offered on a pruned node with the block filter or coin stats index on (a Bitcoin Core 32.1 bug stops the node at the end of background validation).
- **Runtime Information** — connection count, block height, sync progress, soft-fork status, and (when enabled) the IPC socket path.
- **Enable IPC** — toggle the experimental multiprocess IPC socket. Toggling switches the running binary and the action restarts Bitcoin to apply the change; leave it off unless an integration you're using calls for it.

## Limitations

- **Blockchain data is not backed up.** Backups cover `bitcoin.conf`, wallets and `peers.dat`; block and chainstate data re-sync after a restore. If a backup stops because a wallet is under an excluded folder, move the wallet to a backed-up folder on the Bitcoin volume before retrying.
- **Wallet actions cover hot-wallet basics only.** Anything beyond the listed actions (coin control, PSBTs, multisig, hardware-wallet flows) needs an external wallet talking to the RPC interface.
- **Advanced i2pd tuning is not exposed.** Bandwidth class, transit share, floodfill, console, and tunnel limits are baked into the bundled `i2pd.conf`. To change them, edit `i2pd.conf` on the `i2pd` volume directly.
- **The service log filters the I2P router's routine chatter.** Lines the router still prints carry an `[i2pd]` prefix; Bitcoin's own lines are unprefixed. Real router problems still appear — only known-routine network noise is dropped.
- **The bundled I2P router carries only your node's traffic.** It relays nothing for other I2P users, so enabling I2P costs you your own Bitcoin traffic and nothing more. An update also raised its bandwidth class from L to O, which makes inbound I2P reliable without adding any relayed traffic. Both are defaults: set `notransit` or the bandwidth class in `i2pd.conf` on the `i2pd` volume and your values stick — including turning relaying on, if you want to support the I2P network.
