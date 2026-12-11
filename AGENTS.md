# AGENTS.md

This is a StartOS service-package repository — it builds a `.s9pk` for StartOS.

Develop it inside a StartOS packaging workspace created by `start-cli s9pk init-workspace`,
which provides the packaging guide and agent context one level up. If you're reading this in a
bare clone with no workspace, the full guide is at <https://docs.start9.com/packaging>.

**Start every task at the recipe index** — `../start-technologies/projects/start-sdk/docs/src/recipes.md`
(or <https://docs.start9.com/packaging/recipes.html>). It maps an intent ("prompt the user to create
admin credentials", "expose a web UI") to the constructs, the reference pages, and a named production
package to copy. Find the recipe before you read this package's neighbours: a package you reach by
grepping may be non-conformant, and the recipe outranks it.

Freshly scaffolded? Work the
[New Package Checklist](../start-technologies/projects/start-sdk/docs/src/new-package-checklist.md)
(or <https://docs.start9.com/packaging/new-package-checklist.html>) from top to bottom. It is a
guide page, not a file in this repo — read it, don't copy it in.

Keep `README.md` (technical reference for an AI support or administering agent) and
`instructions.md` (end-user docs) in sync with your changes. This file restates neither:
whoever changes the package has both, so it carries only what they don't — repo mechanics,
a change that looks right and is not, where the next thing gets added, a naming trap, a
build or test invocation particular to this repo.

**Fix a defect you spot rather than reporting it** — you have the package open and the
context to be sure. File **a GitHub issue on this repo** only when the call isn't yours to
make: you can't pin the cause down, two defensible fixes exist, or it's too large to ride on
the work in hand. An open issue is a report, not a queue — implement one when you're asked
to or when it's labelled `Approved`, then close it with `Closes #<n>`.

Don't record work in the repo instead: no `TODO.md`, no `NOTES.md`, no `PLAN.md`. What you
verified, tried, and decided belongs in the commit message and the PR body.

## This repo

- **This is the companion, not the drop-in.** Package id `knots-prerdts` (fixed: the registry indexes by id), flavor `#knotsprerdts` (Datum Gateway (SHA256) Companion depends on `>=#knotsprerdts:29.3:29`). It is the drop-in package `knots-sha256-startos` merged in lock-step plus an enumerated delta: identity, own host ports (18432–18436, 18532/18533) so it runs beside the main `bitcoind`, a 5000 MiB prune default and ZeroMQ off on a fresh install, its docs, and its own version chain. Every other file must stay byte-identical to the drop-in (the maintainer's `tools/companion-check.py --startos`); change those in the drop-in first and merge.
- **The node comes from the Bitcoin Knots SHA256 release process, not from here.** `VERSION` in the manifest is the release string printed by `tools/cfg version` in the maintainer's private framework repo (run-book `docs/RUNBOOK.md` §9.1b); `assets/release-keys/` is a copy of that repo's `config/keys/maintainer.asc`. Bump them via `UPDATING.md`, never by hand-editing a fingerprint.
- **Get fixes by merging the drop-in, never by porting them here directly.** The drop-in takes generic fixes from `Start9Labs/bitcoin-core-startos` `32.x`; this repo follows it.
- **Datum Gateway (SHA256) Companion depends on this package** and reads its RPC over the bridge with the cookie; keep host ids, the RPC binding and the cookie location as they are.
- **Never drop a key from `store.json`'s shape because this flavor does not act on it.** All bitcoind flavors share one store, and dropping the declaration would discard another flavor's pending state on a switch.
- **`startos/i2pdLogFilter.ts` and `test/i2pdLogFilter.test.ts` are shared verbatim with `bitcoin-core-startos` and the Knots repos** — edit all the trees together. `npm test` runs the suite; the Makefile's `TS_CHECK` and CI (`.github/workflows/check.yml`) run `npx tsc --noEmit` and `npm test`, so `make` and CI gate on it. The drop list is keyed to the pinned i2pd image's exact message wording; read UPDATING.md's i2pd section before bumping that image.
- **Keep host ids, container ports and action ids identical to `bitcoin-core-startos`** (only the host-side ports in `startos/utils.ts` are this package's own). Dependents build against Core's `utils` and drive `autoconfig` by id, then run against whichever flavor is installed.
- **`fullConfigSpec` has three hand-maintained halves and no exhaustiveness check.** A new setting must be added to `shape`, `fileToForm`, and `formToFile` in `startos/fileModels/bitcoin.conf.ts` — TypeScript will not tell you one is missing. Then select it in one of the four config actions' `filter({…})`; a field no action selects is unreachable from the UI.
- **Use `walletVisibility` for every Wallet-group action.** An unconfirmed RPC capability never enables an action.
- **Keep `bitcoin.conf` on its own verbatim writer, never `FileHelper.ini`** — the `ini` writer quotes any value containing `=` or starting with `[` and escapes `;` and `#`, and bitcoind keeps the quotes and backslashes. Give a new text field `confValuePattern`: the writer omits a value holding `#` or a line break.
- **`setInterfaces` must not drop RPC and peer along with the conf.** Only the ZMQ binding and the I2P export read `bitcoin.conf`; an early return on a null read de-exports every interface, and every dependent that watches this host sees them all vanish at once. A torn write is a real way to read null (Start9Labs/start-technologies#3668).
- **Never export an interface on the `zmq`, `rpc-local`, or `peer-local` hosts, or on the peer host's onion-relay port.** Exporting one puts the binding on the LAN by default, and none of them may reach it (unauthenticated REST and ZeroMQ, whitelisted p2p); dependents resolve them with `getBridgeAddress`, which needs no interface.
- **No flavor switches.** `migrations.other` is empty: this package has its own id, so nothing switches to or from it. Its own chain runs 29.3 → 32.1:5 (`versions/v32.1_5.ts`) → current.
