<p align="center">
  <img src="icon.png" alt="Bitcoin Knots Logo" width="21%">
</p>

# Bitcoin Knots SHA256 on StartOS

> Everything not listed in this document should behave the same as upstream
> Bitcoin Knots SHA256, which itself behaves like Bitcoin Knots did before it
> adopted BIP-110 (RDTS), on the SHA256 chain. If a feature, setting, or behavior is
> not mentioned here, the upstream documentation is accurate and fully
> applicable — see the Documentation section of `instructions.md` for links.

[Bitcoin Knots SHA256](https://github.com/paulscode/knots-sha256) is Bitcoin Knots' policy patch series maintained on top of Bitcoin Core for the SHA256 chain — the chain Bitcoin Core follows — after Bitcoin Knots itself adopted BIP-110 (RDTS) and BLAKE2b proof-of-work. Consensus is never modified: the node accepts exactly the blocks Bitcoin Core accepts. What it adds is Knots' larger set of relay and mining policy controls with Knots' defaults. This flavor is the successor of Bitcoin Knots (pre-RDTS), which is pinned forever to the last non-RDTS Knots release; that release is where this series inherits from. Like the other bitcoind flavors it runs with an embedded I2P router beside it and an RPC proxy in front of it that, when the node is pruned, fetches missing blocks from the p2p network, so a dependent service sees an archival node either way.

- **Upstream repo:** <https://github.com/paulscode/knots-sha256> (releases, signed `SHA256SUMS`)
- **Wrapper repo:** <https://github.com/Start9-Community/bitcoin-knots-sha256-startos>, forked from <https://github.com/paulscode/knots-sha256-startos>
- **Base:** generic fixes are ported from the `32.x` branch of <https://github.com/Start9Labs/bitcoin-core-startos>; flavor-switch handling follows <https://github.com/Start9-Community/bitcoin-roots-startos>.

### Relationship to the release process

Releases of the node are produced by a private framework repository (run-book, port tooling, consensus gate, air-gapped signing) and published as GitHub Releases on the upstream repo above, one per Bitcoin Knots SHA256 version (rc and final). This package tracks them one to one: `VERSION` in `startos/manifest/index.ts` is the release's full version string, and the `Dockerfile` verifies that release's `SHA256SUMS.asc` against the maintainer's key in `assets/release-keys/`. The framework never hands this package a binary. Procedure: `UPDATING.md`.

---

## Table of Contents

- [Image and Container Runtime](#image-and-container-runtime)
- [Volume and Data Layout](#volume-and-data-layout)
- [File Models](#file-models)
- [Dependencies](#dependencies)
- [Network Access and Interfaces](#network-access-and-interfaces)
- [Installation and First-Run Flow](#installation-and-first-run-flow)
- [Actions](#actions)
- [Tasks](#tasks)
- [Health Checks](#health-checks)
- [Backups and Restore](#backups-and-restore)
- [Limitations and Differences](#limitations-and-differences)
- [Quick Reference for AI Consumers](#quick-reference-for-ai-consumers)

---

## Image and Container Runtime

The node binary does not come from a registry. The repo's own `Dockerfile` downloads the release tarball from the upstream repo's GitHub Release (`https://github.com/paulscode/knots-sha256/releases/download/v<VERSION>/`), verifies it, and copies `bitcoind` and `bitcoin-cli` onto a slim Debian base. Three registry images run alongside it.

| Property      | Value                                                                       |
| ------------- | --------------------------------------------------------------------------- |
| Image         | Built from `Dockerfile` — upstream release binaries on `debian:stable-slim` |
| Architectures | x86_64, aarch64, riscv64                                                    |
| Entrypoint    | `bitcoind`                                                                  |

Verification pins the maintainer's key: `SHA256SUMS.asc` must carry a good signature from the key committed under `assets/release-keys/` (fingerprint `FF76D4843EBD7FA06D92DC0CB8AB7B8E7E280E1A`, the same key published at <https://paulscode.com/.well-known/paulscode.asc>), and the keyring is asserted equal to the pinned set so a stray key cannot be slipped in. The quorum machinery inherited from the Knots package is kept intact with `REQUIRED_QUORUM=1`, so a second signer can be added by editing `PINNED_FINGERPRINTS` and the quorum together. Only then is the tarball checked against `SHA256SUMS`. Releases are signed on an air-gapped machine; the online side never holds a secret key. The runtime image adds `curl` (the snapshot download shells out to it), `socat` (the onion relay), `jq`, `yq`, and `e2fsprogs`.

| Subcontainer   | Image                   | Lifetime             | Purpose                                                                                                                                                                                                                                    |
| -------------- | ----------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `bitcoind-sub` | built locally           | the running service  | The `bitcoind` daemon — this is the one to `attach` to                                                                                                                                                                                     |
| `i2pd-sub`     | `purplei2p/i2pd`        | while I2P is enabled | Embedded I2P router: SAM bridge, SOCKS proxy, I2PControl                                                                                                                                                                                   |
| `proxy-sub`    | `btc-rpc-proxy`         | always               | Serves JSON-RPC on 8332; fetches pruned blocks over p2p                                                                                                                                                                                    |
| _temporaries_  | built locally, `python` | seconds to hours     | One per action that shells out — `assumeutxo`, `delete-peers`, `delete-txindex`, `delete-coinstats`, `getnetworkinfo`, `getblockchaininfo`, every Wallet-group action, and `rpc-auth-generator` (the `python` image, running `rpcauth.py`) |

Oneshots bracket the daemons. `nocow` sets the btrfs no-COW attribute across the data directory, and `clean-chainstate-old` removes retired chainstate a reindex or migration left behind, at the data root and in the node's network subdirectories, never in `wallets/`, and only while it still holds LevelDB's `CURRENT` file; both finish before `bitcoind` starts. `publish-rpc` copies the RPC cookie and the prune setting to the `public` volume once bitcoind is up, and `synced-true` is described under [Installation and First-Run Flow](#installation-and-first-run-flow). Beside bitcoind, the `onion-relay` daemon (`socat`) forwards onion peers from container port 58335 to bitcoind's loopback `=onion` listener; see [Network Access and Interfaces](#network-access-and-interfaces).

The i2pd image has no riscv64 build and is declared `emulateMissing: true`, so on riscv64 hardware the I2P router runs emulated.

## Volume and Data Layout

Three volumes. Everything the node writes lives in `main`, the embedded I2P router keeps its own, and dependents read RPC credentials from `public`.

| Volume   | Mount Point      | Purpose                                                                                                                                          |
| -------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `main`   | `/root/.bitcoin` | The bitcoind data directory — `bitcoin.conf`, `blocks/`, `chainstate/`, `indexes/`, `wallets/`, `peers.dat`, the RPC `.cookie`, and `store.json` |
| `public` | —                | Copies of the RPC `.cookie` and the `prune` setting that dependents mount read-only, instead of `main`                                           |
| `i2pd`   | `/home/i2pd`     | i2pd's data directory — `data/i2pd.conf`, the router identity, and its netDb                                                                     |

`store.json` sits inside the bitcoind data directory rather than on a volume of its own; it holds StartOS-side state, not upstream configuration. The Download UTXO Snapshot action additionally mounts the `main` volume's `tmp` subdirectory at `/tmp` inside its own subcontainer, so a part-downloaded snapshot occupies the data volume rather than container storage.

## File Models

Three models, and ownership is decided per key rather than per file: some keys are enforced on every write, some are seeded once and then yours, and one is derived from the addresses StartOS has published.

| File                          | Format | Modelled                  | Written by                                                                                                      |
| ----------------------------- | ------ | ------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `/root/.bitcoin/bitcoin.conf` | INI    | Yes — `FileHelper.string` | Install, every init, the four config actions, the RPC-user actions, `watchHosts`, and the `synced-true` oneshot |
| `/root/.bitcoin/store.json`   | JSON   | Yes — `FileHelper.json`   | Install, every init, `main`, and several actions                                                                |
| `/home/i2pd/data/i2pd.conf`   | INI    | Yes — `FileHelper.ini`    | Init, plus one version migration (the one-time bandwidth raise)                                                 |

**A key the package does not model is left alone,** with two exceptions for values the node refuses since knots#298 (the models parse loosely, so a setting you add by hand that the schema does not declare otherwise rides through every rewrite untouched):

- `maxscriptsize`, `bytespersigop` and `bytespersigopstrict` outside 0 to 4294967295, in any form (top level, `main.` prefix or `[main]` section), are rewritten to the value the node before knots#298 used: the decimal read as a saturating 64-bit integer, keeping its low 32 bits (so `-1` becomes 4294967295).
- A `limitclustersize` below 0 meant no cluster size limit to that node (a value so large its ×1000 overflows is treated the same). It is written as the largest limit the file's mempool budgets allow, including the 300 MB default and Blocks Only's 5 MB default, followed by an `# automatic: …` note. While the note is there, every write by the package recomputes the limit, so a later Max Mempool Size or Blocks Only change keeps it valid, and switching to Bitcoin Core writes `-1` back. A `limitclustersize` in range and without the note is yours and is never changed.

Everything below concerns the keys the package _does_ declare.

### bitcoin.conf

**Enforced** — rewritten to a fixed value whenever the package writes the file: `rpcbind`, `rpcallowip`, `rpccookiefile`, `rest`, `listen`, `discover`, `bind`, `whitebind`, and `deprecatedrpc`, all constants. `discover=0` keeps bitcoind from announcing the IP its peers see it at, which it would pair with the container port 58333 rather than the host's 8333; the node advertises a clearnet address only through `externalip`, which carries the published port. `rest` stays on for dependents on the `rpc-local` binding (see Network Access and Interfaces). `rpcuser` and `rpcpassword` are modelled as "must be absent", so a value on disk is discarded on the next write rather than honoured. Unlike Bitcoin Core, `mempoolfullrbf` **is** configurable here.

**Knots exposes far more policy than Core does**, and this package models all of it: parasite and token rejection, bare pubkey, anchor and datacarrier permissions, script and legacy-sigop limits, datacarrier cost, ancestor and descendant limits, dust relay fee, ephemeral and unknown-witness handling, mempool replacement and TRUC policy, coin-age and maturity relay floors, and block template sizing. Each is a plain configurable key with Knots' own default when unset.

`consensusrules` is modelled but not exposed: this build has no RDTS code at all, so the key is modelled as **must be absent** — a value left on disk by a Knots flavor is discarded on the next write rather than passed to a binary that would not recognise it.

**Seeded at install and then yours.** Install overrides these and nothing else:

| Key                                                                                  | Upstream default | Seeded value                                     | Why                                            |
| ------------------------------------------------------------------------------------ | ---------------- | ------------------------------------------------ | ---------------------------------------------- |
| `zmqpubrawblock`, `zmqpubhashblock`, `zmqpubrawtx`, `zmqpubhashtx`, `zmqpubsequence` | off              | ports 28332 (block) and 28333 (transaction)      | Dependent services subscribe to them           |
| `blockfilterindex`                                                                   | off              | `basic`                                          | Dependents need BIP158 filters                 |
| `dbcache`                                                                            | 450 MiB          | 25% of system RAM, capped at 5120 MiB            | Faster initial sync                            |
| `dbbatchsize`                                                                        | 16 MiB           | Scaled to system RAM, between 16 and 32 MiB      | Faster initial sync                            |
| `prune`                                                                              | 0 (archival)     | The 550 MiB floor, on disks below roughly 900 GB | Fit the chain to the disk                      |
| `rejecttokens`                                                                       | on               | on, written explicitly                           | Stays on if a later series changes the default |
| `i2psam`                                                                             | off              | The embedded I2P router's SAM address            | I2P peering without a separate service         |

These are starting points, not assertions: nothing re-imposes them, so changing one in the config forms sticks. The two sync-boost values are the exception, and they are removed rather than re-asserted — see below.

**Defaulted on every write**: `rpcmaxconnections` is written as 64 (upstream: 16) when the main file supplies neither a limit nor a negation, so an update brings an unconfigured install to 64 as well; a value set in RPC Settings sticks. bitcoind stops accepting RPC and REST clients at this limit, and idle keep-alive connections hold their slots until `rpcservertimeout`, so a dependent that pools connections — Electrs keeps one per CPU thread — can otherwise lock out every other client, the health checks included, with nothing logged.

**Derived**: `externalip` is written by `watchHosts` from the addresses actually published on the peer interface — onion addresses contributed by the Tor plugin, plus public IPv4 — and re-asserted whenever that list changes. Editing it by hand does not stick.

**Cleared automatically**: `dbcache` and `dbbatchsize` are an initial-sync boost. The `synced-true` oneshot deletes both keys from the file when sync completes, freeing the RAM. Set them again afterwards if you want the larger values permanently.

Two timing details decide when a hand edit is corrected. The enforced keys are repaired whenever the package writes the file **at all** — every init (install, update, restore) and every config action — but not on a plain restart, so an edit can survive until one of those happens. And because `main` watches the whole parsed file, any write that actually changes a value restarts the service; a form submitted unchanged is not written and does not restart.

Three values are coerced rather than enforced: a `prune` target above 1 and below 550 MiB is raised to the floor (`prune=1` selects manual pruning), a `maxconnections` below 53 is raised to 53, and `i2p` is dropped from `onlynet` while `i2psam` is absent, because bitcoind refuses to start restricted to a network it has no proxy for. That drop never empties `onlynet`: an empty list is no restriction at all, so where `i2p` is the only entry the `i2psam` address is restored instead, and a node confined to I2P is never handed clearnet. For the same reason `onlynet` is the one field whose invalid values are not repaired — an entry the package does not offer, `cjdns` or a typo, is written back untouched, and bitcoind refusing to start on it beats the package quietly deleting the restriction.

**Values are written verbatim.** bitcoind takes everything after the first `=` as the value, quotes and backslashes included, up to the end of the line or a `#`. The package quotes and escapes nothing, so a Block Notify command reaches the shell exactly as entered, and Block Notify and the peer lists refuse `#` and line breaks.

**An empty Connect list disables automatic outbound connections.** The file model reads `connect=` and `connect=0` as empty and saves the restriction as `noconnect=1`. Older revisions keep the flag on downgrade even though they do not show it in Peer Settings. An empty Add Node list does not restrict automatic connections. Saving an existing Connect configuration preserves hand-written `addnode=` entries. A blank `permitephemeral=`, which Knots reads as enabling every option, is written back as `permitephemeral=anchor,send,dust`.

In the default section, a negating `noconnect` discards earlier `connect` targets, not later ones. Knots treats `noconnect=0` as a target, not a negation. The file model preserves that hidden target while the visible Connect list is unchanged.

Modeled booleans, numbers and `blockfilterindex` in this file’s default section use Knots’ first effective value after the last negation. Form limits on numbers apply to edits, not file reads. A final numeric negation prefills as unset, except `noprune`, which prefills as `0`. An unrelated save keeps a final negation so a later `includeconf` value can still apply. Entering a different number replaces the negation; saving `0` over `noprune` does not turn off pruning configured in an included file. Pruning writes an explicit `txindex=0` instead. A suffixed `maxuploadtarget` stays in the file until Other Settings supplies a value in MiB.

An unrelated save preserves the block filter index’s all-types or named-filter mode. It leaves `blockfilterindex` and `disablewallet` unset when absent from the main file, so an included assignment can still apply.

### i2pd.conf

Written at init, which is what makes most of it yours. `merge` fills in missing keys from their defaults and repairs invalid ones; a valid value you set survives — `bandwidth` accepts `L`, `O`, `P`, `X`, or a number in KB/s. The one exception, once: the release that raised the shipped bandwidth default from `L` to `O` also raises an existing `bandwidth = L` in a single migration write, because the package cannot tell its own old default from a hand-set `L`. That release's notes disclose it; any value set afterwards, `L` included, sticks.

The exceptions are literals, repaired at the next init: `log=stdout` and `loglevel=warn` (pinned at `critical` in earlier revisions, which is how a failing SAM bridge left no trace at all), and the loopback addresses for the SOCKS proxy and I2PControl, neither of which may be exposed beyond the service's own network namespace. Everything else — bandwidth class, transit share and tunnel limits, the listen port, the web console — is a default only, and is the supported way to tune i2pd, since none of it is in the StartOS UI. Two of those defaults are policy rather than tuning: `bandwidth=O` and `notransit=true`. i2pd's bandwidth, share and transit-tunnel limits all cap **transit** — traffic relayed for other I2P users — and none of them touches the node's own, so refusing transit is what takes relayed traffic to zero while `O` keeps the advertised capacity that makes this router's own LeaseSet publication land. Setting `notransit=false` turns relaying back on, bounded by `bandwidth` and `share`. Enabling `http.enabled` is what publishes the I2P console interface.

### store.json

StartOS-side state, none of it upstream configuration. `reindexBlockchain` and `reindexChainstate` are one-shot flags: the next start converts each into a bitcoind argument and clears it. `fullySynced` gates the Sync Complete notification, and `snapshotInUse` records that a UTXO snapshot is loaded. `selectedWallet` records which wallet the Wallet-group actions operate on. `snapshotBlockedByNode` and `walletRpcAvailable` record what the running node reported for the action guards; each start resets them to `null` (not yet probed). `reattachPeerOnions` keeps the legacy peer-address migration pending until a compatible Tor and an enabled peer binding are available.

The store is shared across bitcoind flavors along with the rest of the volume, which is why every flavor declares all of these keys — including ones it never acts on.

## Dependencies

One, optional and conditional on how the node is configured.

| Dependency           | Kind      | Health checks | Mounts | Why                                                                  |
| -------------------- | --------- | ------------- | ------ | -------------------------------------------------------------------- |
| Tor (`>=0.4.9.17:4`) | `running` | none          | none   | Outbound peer connections over Tor, and advertising an onion address |

It becomes a running dependency only when the node is actually set up for onion connectivity — an `externalip` containing a `.onion`, or an `onlynet` that includes `onion`. The optional dependency is declared once in `startos/dependencies.ts`; its `enabled` watcher activates that running requirement only in those cases.

Tor's SOCKS address is resolved over the service bridge with a fallback port, so `-onion` is passed on **every** start whether or not Tor is installed. A missing Tor is a connection refused, not an error, and the fallback keeps the address stable across Tor being installed, updated, or removed, so those events do not restart Bitcoin.

## Network Access and Interfaces

Two interfaces always, and one more when the I2P web console is on. Four more bindings carry no interface at all: `rpc-local`, `peer-local`, the ZeroMQ ports, and the onion relay's port.

| Interface          | Id            | Type | Port                   | Present                                         |
| ------------------ | ------------- | ---- | ---------------------- | ----------------------------------------------- |
| RPC                | `rpc`         | api  | 8332                   | always                                          |
| Peer               | `peer`        | p2p  | 8333 (container 58333) | always                                          |
| I2P Daemon Console | `i2p-console` | ui   | 7070                   | when `i2psam` is set and the i2pd console is on |

**Legacy peer onions:** every init retires the old container-port 8333 binding on `peer` if it is still there, then asks Tor, through `tor-startos`'s `setupOnionReattachment`, to attach that host's retained addresses to container port 58333. It is an init step rather than a migration because an install whose data version is a range, which a flavor switch leaves behind, never runs a migration's `up()`. Their public onion port remains 8333. The request waits for a Tor package that supports reattachment and for the peer binding to be enabled. It never automatically moves an address from another host.

**ZeroMQ is bridge-only.** When ZeroMQ is enabled, the `zmq` host binds 28332 (blocks) and 28333 (transactions) with no exported interface, as `rpc-local` and `peer-local` are: the topics are unauthenticated and carry the node's own transactions, so they never reach the LAN. A dependent resolves each port with `sdk.host.getBridgeAddress({ hostId: zmqHostId, internalPort: zmqPortBlock })` (or `zmqPortTransaction`).

**Onion peers have their own listener.** Each init asks Tor, through `tor-startos`'s `setupOnionTarget`, to forward the `peer` host's onions to container port 58335 instead of 58333; uninstall clears it. `onion-relay`, `socat` run under `tini -g` so its per-connection children stop with it, passes each connection on to bitcoind's `127.0.0.1:58336=onion` bind, so bitcoind tags those peers as onion peers: it advertises only its onion to them, protects them in eviction, and disconnects a misbehaving one without discouraging the rest. Port 58335 is bound with no exported interface, so it stays off the LAN, though every service on the bridge reaches it. Tor uses the target only while the running version binds it, so a flavor without the relay gets the plain forward back with nothing to clear.

**Port 8332 belongs to `btc-rpc-proxy`, not bitcoind.** bitcoind binds `0.0.0.0:58332` with REST enabled; the proxy takes 8332, forwards JSON-RPC to it, and answers everything else — REST included — 404. On a pruned node it additionally fetches blocks the node has pruned from the p2p network on demand and verifies them against their hash, merkle root, and witness commitment before answering. The interface, port, and credentials are identical pruned or not.

**`rpc-local` is bitcoind's own port, bridge-only.** Bitcoin Core's REST interface is unauthenticated and cannot be enabled per binding, so it must never sit on the exported `rpc` host, which the user may publish on the LAN, Tor, or a clearnet domain. The `rpc-local` host publishes 58332 with no exported interface, which keeps it on loopback and the LXC bridge, and a dependent that reads over REST (electrs) resolves it with `sdk.host.getBridgeAddress({ hostId: rpcLocalHostId, internalPort: rpcPortLocal })` — no `ssl` option, as for `peer-local`. It bypasses the proxy, so a pruned node's missing blocks are not fetched there.

**`peer-local` is a binding, not an interface, and dependents have to know the difference.** bitcoind plain-`bind`s container port 58333 and `whitebind`s 58334. The `peer` interface maps onto the first; the `peer-local` host publishes the second with no exported interface, which keeps it on loopback and the LXC bridge — never the LAN, never the internet. A dependent that pulls historical blocks over p2p (electrs, NBXplorer) resolves it with `sdk.host.getBridgeAddress({ hostId: peerLocalHostId, internalPort: peerPortLocal })` and connects with `noban`, `download`, and `mempool` permissions, exempt from inbound eviction and from the upload-target cutoff. Both exemptions presuppose an inbound slot to take. bitcoind reserves 11 connections for its own outbound peers. Core protects up to 28 candidates during normal inbound eviction, and 20 during transaction-relay quota eviction. The default 50% relay quota counts whitelisted peers too; when no candidate can be evicted, Core disconnects even a whitelisted arrival. The config field floors at 53, leaving 42 inbound slots and a 21-peer transaction-relay quota, enough to evict a public peer for a peer-local dependent. Pointed at `peer` instead, it lands on the plain bind with no permissions, in the same pool as anonymous inbound peers.

## Installation and First-Run Flow

There is no setup wizard, no credential to enter, and no task raised at install — the node begins its Initial Block Download as soon as it is started. What install does do is size two settings to the hardware it landed on.

1. **Disk-aware sizing.** On a disk below roughly 900 GB, `prune` is seeded to the 550 MiB floor and the Transaction Index field is disabled in the form; above it, the node is archival. Pruning also forces `txindex` off whenever it is on.
2. **Seeded divergences.** The ZeroMQ publishers and `blockfilterindex` are switched on because dependent services need them, `i2psam` points at the embedded router, and `dbcache` and `dbbatchsize` are scaled to system RAM for the duration of the sync.
3. **Every init repairs all three models.** Install, update, and restore each merge `store.json`, `i2pd.conf`, and `bitcoin.conf`, which fills in missing keys and corrects invalid ones. An update is therefore how a new enforced value reaches an existing install.
4. **`externalip` is derived, not asked for.** It follows whatever addresses are published on the peer interface, so adding a Tor address there is what makes the node advertise it and what turns Tor into a running dependency.
5. **Every start** runs `nocow` and `clean-chainstate-old` before bitcoind.
6. **When sync completes**, `synced-true` posts a Sync Complete notification and clears the two cache settings. It fires once per data directory; a reindex resets the flag, so it fires again when that finishes.

A switch here from Bitcoin Core 28.x–32.x, from **Bitcoin Knots (pre-RDTS)**, or from **Bitcoin Knots (Legacy)** — the Knots package of the previous StartOS generation, as the StartOS update carries it over — keeps the data directory and runs as an update. Coming from Core, the mempool policy keys are reset so Knots' defaults apply; coming from a Knots flavor, the config is kept as written, apart from the pre-RDTS form's inherited `softwareexpiry`. A switch away is accepted only to Bitcoin Core 32.x. It resets the mempool keys again, removes the lines Core does not model (`deprecatedrpc=create_bdb`, `blockmaxsize`, `blockreconstructionextratxnsize`) from `bitcoin.conf`, and clears Tor's onion target for Core to set its own: Bitcoin Core 31.x or older and Bitcoin Knots (pre-RDTS) run an older major version that cannot take 32.x data, so StartOS refuses the switch and the node stays as it is. Bitcoin Knots (RDTS) is refused both ways: it follows a different chain.

## Actions

Twenty-seven actions, twenty-five of them user-facing. The OS already carries each one's name, description, warning, visibility, permitted statuses, and input schema; what follows is what it cannot. One thing applies to all of them that write `bitcoin.conf`: `main` watches the whole file, so a write that changes any value restarts the node, while a form submitted unchanged is not written and does not restart.

### Mempool, Peer, RPC, and Other Settings

The four configuration actions. Each writes only the fields it presents, and each costs seconds plus a restart. All are safe to re-run; the form is pre-filled from the current file, so re-running without editing is a no-op.

- **Other Settings** carries the two consequential ones. Turning pruning **off** sets the reindex flag, so the next start rebuilds the databases from the blocks already on disk; on a disk under roughly 900 GB it cannot be turned off, since the Pruning field is required there with a 550 MiB minimum. Turning it **on** forces `txindex` off and has the proxy fetch pruned blocks.
- **Peer Settings** is where the embedded I2P router is switched on and off; turning the SAM proxy off here stops the router, swaps the I2P health check for a disabled placeholder, and drops `i2p` from Onlynet if it was selected. It refuses the submission outright when `i2p` is the only network in Onlynet, the one case where dropping it would widen the node rather than narrow it. It also refuses Private Broadcast together with Connect, or with an Onlynet that leaves neither Tor nor I2P, since bitcoind will not start with either combination.
- **Mempool Settings** and **RPC Settings** are plain field edits with no side effects beyond the restart.

### Generate RPC User Credentials, Delete RPC Users

Run **Generate RPC User Credentials** to give an external wallet or app its own login; dependent StartOS services do not need it. It appends an `rpcauth` entry to `bitcoin.conf` and returns the generated password once, masked and copyable — only a hash is stored, so a lost password cannot be recovered. Re-running with a username that already exists returns an error rather than replacing it, so it is safe to retry.

**Delete RPC Users** removes selected entries and is disabled when there are none. Deleting a user immediately breaks anything still authenticating as it.

### Reindex Blockchain, Reindex Chainstate

Both set a flag in `store.json` and then restart the node if it is running, or take effect at the next start if it is not; the reindex itself happens inside bitcoind. Both also clear `fullySynced`, so the Sync Complete notification fires again at the end.

**Reindex Blockchain** rebuilds the block and chainstate databases from genesis. On an archival node it re-uses the blocks on disk; on a pruned node it is equivalent to syncing from scratch, which can take weeks on modest hardware. **Reindex Chainstate** rebuilds only the chainstate and is strictly faster, and is hidden on pruned nodes, where it does not apply. Reach for either only for suspected corruption — they are safe to repeat, but each costs a full rebuild.

### Delete Peer List, Delete Transaction Index, Delete Coinstats Index, Delete Block Filter Index

Four recovery actions for a corrupted file, each requiring the service to be stopped because bitcoind holds these open while running. Each deletes one thing and nothing else; the node recreates it on the next start.

| Action                    | Removes                  | Cost of the rebuild                                                                   |
| ------------------------- | ------------------------ | ------------------------------------------------------------------------------------- |
| Delete Peer List          | `peers.dat`              | None — peers are rediscovered                                                         |
| Delete Transaction Index  | `indexes/txindex`        | A full re-index over the chain on next start                                          |
| Delete Coinstats Index    | `indexes/coinstatsindex` | A full re-index over the chain on next start                                          |
| Delete Block Filter Index | `indexes/blockfilter`    | A rebuild on next start if block filters are on; on a pruned node, Reindex Blockchain |

All four are idempotent: deleting a file that is already gone succeeds.

### Download UTXO Snapshot (assumeutxo)

Bootstraps a new node from a UTXO snapshot instead of waiting out a full sync. Run it on a node that is still syncing; it is hidden once the node is fully synced, and disabled while a download is running or a snapshot is already loaded.

- **What it changes:** downloads the snapshot into `tmp/snap/` on the `main` volume — over https only, redirects included, and only once 11 GiB is free there — loads it with `loadtxoutset` as the active chainstate, and sets `snapshotInUse` in `store.json`.
- **Cost:** hours. The download is bounded by a transfer-speed floor rather than a deadline, and by size: it stops at 11 GiB, above the largest snapshot this node accepts, counted across all six attempts a dropped transfer may resume in. It then waits — up to six hours — for the node's headers to reach the snapshot height before loading. Background sync from genesis continues underneath and eventually validates up to that height; the `background-validation` health check tracks it.
- **Not offered on a pruned node with `blockfilterindex` or `coinstatsindex` on:** the current Bitcoin Core release (and so this node) stops when background validation finishes, or after an unclean stop during it, in that combination ([bitcoin/bitcoin#36939](https://github.com/bitcoin/bitcoin/issues/36939)). The action stays disabled until `index-sync` confirms the running node's pruning and index state (`getblockchaininfo.pruned` and `getindexinfo`), including indexes enabled through `includeconf`. It requires successful live checks before the download and before `loadtxoutset`; a failed or incomplete reply does not authorize loading.
- **What happens next:** the action returns as soon as the download starts, so the work outlives the request. Success is visible as the chainstate jumping forward; failure arrives as a [task](#tasks).
- **Repeat safety:** safe to re-run, but not resumable across attempts. The temporary file is deleted whether the attempt succeeded or failed — `loadtxoutset` consumes it — so a retry downloads from scratch.
- **Trust:** the snapshot is checked against a hash compiled into bitcoind, but the URL is fetched before that check, so only use a source you trust. Its certificate must chain to a public CA, so a server on the LAN with a self-signed certificate is refused.

### Enable IPC

Turns on bitcoind's multiprocess IPC socket (`-ipcbind`, served by the `bitcoin-node` binary) and restarts the node if it is running; Runtime Information then shows the socket path. Off by default, and needed only by an integration that asks for it.

### Runtime Information

A read-only snapshot for diagnosis: peer counts split inbound and outbound, block height against synced height, sync percentage, and soft-fork and BIP9 signalling state. Requires the service to be running, changes nothing, and is free to repeat.

### Wallet — Select Wallet, Get Balance, Get Address, Send Coins, Send All Coins, Sign Message, Backup wallet, Restore wallet, Remove wallet

Knots' built-in wallet, surfaced as actions. All nine are grouped under **Wallet** and are available only after the running node confirms it serves wallet RPCs. The `wallet-rpc-state` probe records `walletRpcAvailable` in `store.json` independently of index sync. `listwallets` returning an empty list confirms availability; method-not-found confirms wallets are disabled, including through `includeconf`. A node that has not answered does not offer Wallet actions.

- **Select Wallet** decides which wallet every other action in the group operates on, and its description names the current selection. The default is the historical hardcoded wallet name, so an existing install is unchanged.
- **Get Balance** and **Get Address** read; Get Balance lists the trusted, untrusted-pending and immature balances as separate copyable fields, and Get Address returns a new segwit address each time, copyable and as a QR code.
- **Send Coins** and **Send All Coins** spend. Both are irreversible once broadcast, so each carries a warning naming the selected wallet. The amount must be a positive BTC value with at most 8 decimals and the fee rate a positive sat/vB value of at most 1000 with at most 3 decimals; bitcoind still refuses an amount above the balance.
- **Sign Message** signs with one of the wallet's addresses. It, Send Coins and Send All Coins return the signature or transaction ID in a copyable field.
- **Backup wallet** writes the wallet to a file **so that StartOS's own backup captures it** — the wallet's live database is not otherwise in a backup-safe state. It asks for confirmation, because it overwrites that wallet's previous backup file. **Restore wallet** reads that file back, also after confirmation, and refuses if a wallet of that name still exists; and **Remove wallet** deletes the selected wallet from the node.

### Prioritize Transaction

Raises or lowers a transaction's effective fee in this node's own mempool, using a fee delta.

- **Cost:** seconds. No restart, and only while running.
- **It affects this node only.** The delta is local mempool bookkeeping — it changes what your node prefers to include or relay, not what the network charges.

### Hidden: Auto-Configure, Create RPC Credentials

Both are `visibility: 'hidden'` — not user-facing, and never something to tell a user to run. **Auto-Configure** is how a dependent service requests configuration; the surface it can reach is deliberately narrow (block filters, `blocknotify`, `blockreservedweight`, coinstats index, bloom filters, pruning, `txindex`, enabling the wallet, ZeroMQ), and `raw` — with `rpcauth`, `whitelist`, `externalip`, and the peer lists — is unreachable from it. **Create RPC Credentials** lets a dependent register an `rpcauth` user with a password it already holds, subject to a minimum length the user cannot override.

## Tasks

One task, and it exists only to report a failure that happens after the action that caused it has already returned.

| Task                   | Severity    | Raised when                                                       | Cleared when            |
| ---------------------- | ----------- | ----------------------------------------------------------------- | ----------------------- |
| Download UTXO Snapshot | `important` | A snapshot download or load fails; the error is the task's reason | The action is run again |

`important` rather than `critical`, deliberately: a node without a snapshot syncs normally, so nothing should be blocked. The task can return — a second failed attempt raises it again with the new error.

**There is no RDTS opt-in task here.** That belongs to the RDTS flavor, which follows a different chain; this one does not, and cannot be switched to or from it.

## Health Checks

Ten checks at most, and three of them can never report a failure: they describe the node's reachability posture rather than its health.

| Check                   | Displayed             | Probes                                                                                                       | Grace       | Present                                    |
| ----------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------ | ----------- | ------------------------------------------ |
| `bitcoind`              | RPC                   | Waits for `.cookie` to appear, then that the RPC port is listening                                           | SDK default | always                                     |
| `sync-progress`         | Blockchain Sync       | `getblockchaininfo` plus `getchaintips`, every 30 s (5 s while starting or failing)                          | —           | always                                     |
| `background-validation` | Background Validation | `getchainstates`, plus `getblockheader` for the snapshot base while one is unvalidated, on the same schedule | —           | always                                     |
| `index-sync`            | Index Sync            | `getindexinfo`, plus `getblockchaininfo` only while an index is behind, on the same schedule                 | —           | always                                     |
| `peers`                 | Peers                 | `getnetworkinfo`, on the same schedule                                                                       | 5 minutes   | always                                     |
| `i2pd`                  | I2P                   | i2pd's I2PControl `RouterInfo` on loopback                                                                   | 5 minutes   | while I2P is enabled                       |
| `i2p`                   | I2P                   | nothing — a `disabled` placeholder in place of the daemon check                                              | —           | while I2P is off, or excluded by `onlynet` |
| `tor`                   | Tor                   | Tor's installed and running state, and whether an onion address is published                                 | —           | always                                     |
| `clearnet`              | Clearnet              | Whether a non-onion address is published                                                                     | —           | always                                     |
| `proxy`                 | RPC Proxy             | That the proxy's port is listening                                                                           | —           | always                                     |

**`bitcoind` failing** means the RPC port never opened. The cookie is deleted at the start of every run and recreated by bitcoind itself, so a check still waiting on it is one where bitcoind is not reaching the point of serving RPC — read the service logs for a startup or database error rather than looking for a networking fault.

**`sync-progress` is a progress meter, not a fault indicator.** It reports a percentage for the whole of the Initial Block Download, which legitimately runs for hours to days. It succeeds once bitcoind clears `initialblockdownload` with the tip at most one block behind the best header, and also while that flag is still set if `getchaintips` reports no non-invalid tip above the active one — the flag lags a node that has in fact caught up, and a node with nothing above its tip has nothing left to fetch. It reports `starting` whenever the RPC call fails, which is normal while the node is coming up; when the failure is RPC warmup (`-28`) the message carries bitcoind's own account of what it is doing, so a long `Verifying blocks…` or the `Replaying blocks…` that follows an unclean stop is visible rather than indistinguishable from a hang. Before the first block connects it reports the height of the header chain rather than a block percentage that would sit at 0.00% for the whole of that phase. The two chain checks share one probe for their RPC calls, so both separate a node that is not answering yet — `starting` — from a call that could not be run at all or a reply that could not be parsed, which is the only condition under which either reports `failure`.

Out of IBD it reads `loading`, "Catching up: N blocks behind", when the best header is two or more blocks ahead of the tip. bitcoind never sets `initialblockdownload` again once it clears, so without this a node that fell behind after its first sync read fully synced for as long as it stayed behind. One block ahead is a new block between its header and its connection, and stays synced.

**`peers` fails when the node has no outbound peer** after its five-minute grace period, giving the inbound count in its message, and reads `disabled` while peer-to-peer networking is switched off. Inbound peers do not count, because a node can be reached without reaching anyone. A node cut off entirely receives no new headers either, so `sync-progress` keeps reading synced; this is the check that catches it.

**`background-validation` covers a UTXO snapshot.** After Download UTXO Snapshot loads one, bitcoind clears `initialblockdownload` at the snapshot's tip, so `sync-progress` reads synced while the blocks beneath the snapshot are still being downloaded and validated by a second, background chainstate. The check reads `loading` with that chainstate's progress towards the snapshot's base height while `getchainstates` lists a snapshot chainstate that is not yet validated, and success otherwise, which is the only state a node that never loaded a snapshot is in. The `synced-true` oneshot, which sends the Sync Complete notification, waits for it as well. Dependents wait on it by id: current Electrs requires `bitcoind`'s `background-validation` check to pass before starting, so a package in the `bitcoind` slot without it holds them waiting indefinitely. Ported from Bitcoin Core's package.

**`index-sync` is separate from `sync-progress` because the indexes are.** `getindexinfo` lists only the indexes actually enabled, so the check reports `disabled` when there are none and success when every one of them sits at the tip — the normal state throughout IBD, where an index follows block connection rather than trailing it. It goes to `loading` when one falls behind, naming the furthest behind and its height as a percentage of the chain tip. The case it exists for is enabling an index on a node that is already synced: that starts a backfill from the first block, during which `getrawtransaction`, `getblockfilter`, and `gettxoutsetinfo` answer for only the part of the chain the index has reached, while `sync-progress` reports the node fully synced. An index that is behind is working, not broken, so that reads as `loading`; the only thing that reddens this check is bitcoind failing to answer or answering with something unreadable.

**`i2pd` is the one check written to distinguish "slow" from "never".** Everything reads as starting during the five-minute grace period. Past it, an empty network database means the router never reached a reseed server and will not recover on its own; a reported router error status is surfaced with its number; and a router that has reseeded but built no tunnels yet reports `starting`, because that one does resolve itself.

**It fails closed.** The check authenticates on the loopback I2PControl port using the password as i2pd reads it from `i2pd.conf`. It reuses the token and authenticates again if i2pd rejects it after expiration or a restart. Without a router status, the check reports `starting`, not success.

The empty-network-database case is usually not an I2P fault. Reseeding resolves hostnames over the container's resolver, which is the only thing on the node that does — bitcoind resolves through Tor's SOCKS proxy — so a server whose resolver is not answering breaks I2P alone and looks like an I2P bug. `start-cli package attach bitcoind -- sh -c 'getent hosts start9.com'` separates the two: an instant failure is a resolver that is not there, a slow one is upstream servers that are not answering. The same fault shows up in the service logs as bitcoind repeating `Couldn't listen: Cannot connect to 127.0.0.1:7656`, which is the SAM bridge, not the resolver, but the same root cause — i2pd logs at `warn`, so its own account of the failure is in those logs too.

**The i2pd stream is filtered before it reaches the service log.** At `warn` a healthy router also narrates its routine network weather at ~25 lines a minute, burying bitcoind's roughly one line a minute. The daemon's stdout and stderr pass through `startos/i2pdLogFilter.ts`, which drops exactly the measured weather families: transport-session timeouts and handshake failures (`Transports`/`NTCP2`/`SSU2`), peer-database maintenance (`Profiling`/`NetDbReq`), per-stream retry mechanics (`Streaming` resends, statuses, missing remote LeaseSets), tunnel build-and-test churn (`Tunnels`/`Tunnel`/`TransitTunnel`/`TunnelMessage`), SAM per-stream teardown from bitcoind's own abandoned dials (read errors, failed naming lookups), lookups for departed peers (`Destination`/`LeaseSet`), undecryptable garlic records (`Garlic`/`ElGamal`), and i2pd 3.0's false `RouterInfo` warning for the required token. Authentication errors still pass. Every pattern is anchored to one complete known message, so any line the list has never seen still passes, and each start logs `i2pd log filter active: N known-weather families` — the way to confirm filtering is engaged. Kept on purpose, because each is failure evidence rather than weather: everything about reseeding, binding, clock skew, and router status; `SAM: Accept error` and `SAM: I2P acceptor has been reset`, the router-side signature of a SAM bridge that stopped serving; and both LeaseSet-publication complaints — `Destination: Publish confirmation was not received` and `Streaming: LeaseSet was not confirmed` — whose persistence signals real inbound-reachability trouble. Surviving router lines carry an `[i2pd] ` prefix. Dropped lines are not retained anywhere, and a dying partial line is flushed after two seconds rather than lost, so the router's last words survive a crash.

**`tor` and `clearnet` cannot fail.** Each reports `disabled` when its transport is off or excluded by `onlynet`, and otherwise success, with the message distinguishing inbound-and-outbound (an address of that kind is published on the peer interface) from outbound-only. A node with no published address is healthy; it simply cannot receive connections.

## Backups and Restore

`main` and `i2pd` are copied wholesale, each with its own exclude list rooted at the volume; `public` holds only copies regenerated on every start and is not backed up. There is no dump step and no database engine involved. What makes the backup small is the exclude list, and what it excludes is everything the node can rebuild for itself. The default mainnet wallet directory is `wallets/`, outside these exclusions; install creates it. The update to `#knotssha:32.1:8`, or a switch here from another flavor, moves wallets only from the legacy default datadir root. It leaves legacy Berkeley DB wallets in the other networks’ data directories in place. It also leaves the layout alone if `wallets/` already exists, an explicit wallet directory or Knots read-write config (`bitcoin_rw.conf` or `confrw`) is configured, or the root contains a wallet database named `*.dat` that could be a Backup Wallet copy. The move refuses to run, naming the wallet, if the new layout cannot preserve an autoload path. If an excluded directory contains a `wallet.dat` file, of any network, or a standalone legacy wallet database, the backup stops before rsync changes the target.

- **Excluded from `main`:** `blocks/`, `chainstate/`, `chainstate.old/`, `chainstate_snapshot/`, `indexes/`, `tmp/snap/` (Download UTXO Snapshot's scratch directory), and the RPC `.cookie` (regenerated every start). That is the entire chain, so a backup is megabytes rather than hundreds of gigabytes.
- **Excluded from `i2pd`:** the router's `netDb/`, `peerProfiles/`, `addressbook/`, `tags/`, `certificates/`, and pidfile — all re-derived by reseeding. A restore deletes whatever else is in the volume first. `router.info` is derived too but is kept: restoring `router.keys` without it lands i2pd on a "malformed, creating new" path that emits one `Identity` parse error per netDb entry before it recovers.
- **Included:** `bitcoin.conf`, `store.json`, `wallets/`, `peers.dat`, and i2pd's own `i2pd.conf` and router keys.

**A restore does not restore a synced node.** It restores the configuration, the wallets, and the package's own state, with the sync and snapshot markers cleared; the node then performs a full Initial Block Download, rebuilding whichever indexes are enabled as it goes, and the I2P router reseeds from nothing. Download UTXO Snapshot is the supported way to shorten that wait. Until the sync finishes, a restored wallet's balance is only as complete as the chain the node has actually verified.

## Limitations and Differences

1. **Blockchain data is never backed up.** A restore re-syncs the chain from the network.
2. **`rpcuser` and `rpcpassword` are not supported.** They are removed from `bitcoin.conf` on every write; authentication is the `.cookie` file or an `rpcauth` user created through the action.
3. **Pruning is chosen by disk size**, not asked for, and pruning forces `txindex` off.
4. **`getblock` verbosity 2 still fails for a pruned block.** The proxy intercepts verbosity 0 and 1 only. Verbosity 2 could not be answered faithfully anyway: its per-input fee fields need undo data a pruned node no longer holds.
5. **CJDNS is unavailable.** StartOS provides no CJDNS transport, so it is not offered as an `onlynet` option — though one hand-written into `bitcoin.conf` is preserved rather than dropped. Clearnet, Tor, and I2P are all fully supported.
6. **i2pd tuning is not in the StartOS UI.** Log level, bandwidth class, transit share, tunnel limits, and the web console are edited in `i2pd.conf` on the `i2pd` volume. The embedded router relays nothing for the I2P network (`notransit=true`); run the standalone i2pd service if you want to contribute transit capacity.
7. **Shutdown is allowed five minutes** to flush the databases before SIGKILL.
8. **The I2P router is emulated on riscv64**, which has no upstream i2pd image.
9. **This flavor never enforces RDTS and does not mine or validate BLAKE2b proof-of-work.** It follows the same chain as Bitcoin Core; the RDTS flavor is a separate package and a separate chain, and no migration exists in either direction. Switching from Bitcoin Core or Bitcoin Knots (pre-RDTS) keeps the synced chain; switching back is possible only to Bitcoin Core 32.x.
10. **Every Wallet action requires confirmed wallet RPC availability in the current run.**
11. **This repo is one flavor.** Only `#knotssha` is published from it.

---

## Quick Reference for AI Consumers

```yaml
package_id: bitcoind
image: ./Dockerfile # upstream release binaries on debian:stable-slim
architectures:
  - x86_64
  - aarch64
  - riscv64
subcontainers:
  - bitcoind-sub # the bitcoind daemon and the onion relay; the one to attach to
  - i2pd-sub # purplei2p/i2pd; only while I2P is enabled
  - proxy-sub # btc-rpc-proxy; fronts 8332 on every node
volumes:
  main: /root/.bitcoin
  i2pd: /home/i2pd
  public: null # .cookie and prune copies, mounted read-only by dependents
file_models:
  - /root/.bitcoin/bitcoin.conf
  - /root/.bitcoin/store.json
  - /home/i2pd/data/i2pd.conf
startos_managed_env_vars: []
dependencies:
  - tor # optional; a running dependency only when onion connectivity is configured
interfaces:
  rpc: { type: api, port: 8332 } # the proxy, JSON-RPC only; 58332 is bitcoind itself with REST, bridge-only, no interface
  peer: { type: p2p, port: 8333 } # container 58333; 58334 (peer-local) and 58335 (onion relay) are bridge-only, no interface
  # zmq: 28332 and 28333, bridge-only, no interface, only when ZeroMQ is enabled
  i2p-console: { type: ui, port: 7070 } # only when the i2pd web console is enabled
actions:
  - mempool-config
  - peers-config
  - rpc-config
  - other-config
  - generate-rpcuser
  - delete-rpcauth
  - reindex-blockchain
  - reindex-chainstate # hidden while pruned
  - delete-peers
  - delete-txindex
  - delete-coinstats-index
  - delete-block-filter-index
  - assumeutxo # hidden once fully synced
  - ipc
  - runtime-info
  - autoconfig # hidden; driven by dependents
  - generate-rpc-dependent # hidden; driven by dependents
  - select-wallet # Wallet group; only-running, disabled without wallet RPCs
  - get-balance # Wallet group; only-running, disabled without wallet RPCs
  - get-address # Wallet group; only-running, disabled without wallet RPCs
  - send-coin # Wallet group; only-running, disabled without wallet RPCs
  - send-all-coin # Wallet group; only-running, disabled without wallet RPCs
  - sign-message # Wallet group; only-running, disabled without wallet RPCs
  - backup-wallet # Wallet group; only-running, disabled without wallet RPCs
  - restore-wallet # Wallet group; only-running, disabled without wallet RPCs
  - remove-wallet # Wallet group; only-running, disabled without wallet RPCs
  - prioritise-transaction # only-running
tasks:
  - { action: assumeutxo, severity: important }
health_checks:
  - bitcoind # the daemon's ready check, displayed "RPC"
  - sync-progress # displayed "Blockchain Sync"
  - background-validation # displayed "Background Validation"; dependents wait on it by id
  - index-sync # displayed "Index Sync"
  - i2pd # displayed "I2P"; only while I2P is enabled
  - i2p # displayed "I2P"; the disabled placeholder otherwise
  - tor
  - clearnet
  - proxy # displayed "RPC Proxy"
```
