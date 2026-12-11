# Updating the upstream version

This package installs Bitcoin Knots SHA256 (Bitcoin Knots' patch series maintained on top of Bitcoin Core for the SHA256
chain) and is kept **in lock-step with the drop-in package** `knots-sha256-startos`: it is that package plus an
enumerated companion delta (icon, identity, own ports, prune-by-default, ZeroMQ off, its own version chain). The
framework that produces the releases documents the procedure (RUNBOOK §9.1c) and enforces the delta
(`tools/companion-check.py`); the one-time conversion from the earlier pinned build is its Appendix E.

## Current pin

`VERSION` build-arg under `images.bitcoind.source.dockerBuild.buildArgs` in `startos/manifest/index.ts`: always the
same release string as the drop-in package (`32.1.knots-sha256.20261130` as of `#knotsprerdts:32.1:6`).

## Applying a bump (every Bitcoin Knots SHA256 release)

1. Merge the drop-in's published line, the `main` branch of
   <https://github.com/Start9-Community/bitcoin-knots-sha256-startos>; resolve conflicts only in delta files, keeping
   this package's identity, ports and defaults. A file the drop-in adds under `startos/versions/` is its own chain:
   delete it here.
2. `VERSION` = the release string of the drop-in; `startos/versions/current.ts`: bump `#knotsprerdts:<core>:<N>`, and keep
   the `#knotsprerdts` flavor (Datum Gateway (SHA256) Companion depends on `>=#knotsprerdts:29.3:29`). If the current
   version's `up` or `down` does work (as `32.1:6`'s wallet move does), first move it unchanged into
   `startos/versions/v<core>_<N>.ts`, list it in `versions/index.ts` `other`, and start a fresh `current.ts`.
   Release notes are English, one paragraph per item; say what changes for someone updating from the previous revision.
3. `npx tsc --noEmit && npm test`; framework `tools/companion-check.py --startos` must PASS (with the drop-in checkout on
   the merged commit).
4. Workspace `./release.sh knots-prerdts-startos`, sign `SHA256SUMS` on the air-gapped machine, `--publish`, then
   publish to the registry (`start9-store/start9-040`: `make publish PKG=<this repo>/builds`).

## Architectures

The manifest declares `x86_64`, `aarch64` and `riscv64` for the node image, and
the `Dockerfile` maps each to the Guix host name. Confirm the release actually
carries all three `bitcoin-<version>-<host>.tar.gz` files before building; drop
an arch from the manifest rather than shipping a package that fails to build on
it.

## The i2pd image

The service-log filter's drop list (`startos/i2pdLogFilter.ts`) is transcribed
verbatim from the pinned i2pd image's message wording. Bumping the `i2pd` image
tag can reword those messages; that fails open — a reworded family passes the
filter and the log flood returns — rather than dropping evidence, but it means
an i2pd bump owes a re-validation: run `npm test`, then watch a few hours of
live service logs and fold any reworded families back into the list (and its
test corpus).
The filter and its test ship verbatim in `bitcoin-core-startos` and the other Knots package. Update all three together and keep each message while any of the packages still pins an image that emits it.
