# Build stage
FROM debian:stable-slim AS builder

ARG VERSION
ARG TARGETPLATFORM

WORKDIR /build

RUN apt-get update && \
    apt-get install -y --no-install-recommends \
        ca-certificates wget gnupg && \
    rm -rf /var/lib/apt/lists/*

# Pinned Bitcoin Knots SHA256 release signer: the maintainer's key, which
# signs SHA256SUMS on an air-gapped machine (framework docs/SIGNING.md). One
# signer, so the quorum is 1. The key file is a copy of the framework's
# committed public key (config/keys/maintainer.asc, also published at
# https://paulscode.com/.well-known/paulscode.asc); adding a signer here is
# an explicit trust decision — do not delegate to key directories or
# keyservers.
#
# This list must stay in lockstep with assets/release-keys/: the build
# asserts the imported keyring is exactly this set, so a key file with no
# fingerprint here — or a fingerprint here with no key file — fails the
# build rather than silently widening or narrowing who can sign.
ENV PINNED_FINGERPRINTS="FF76D4843EBD7FA06D92DC0CB8AB7B8E7E280E1A"
ENV REQUIRED_QUORUM=1

RUN case "${TARGETPLATFORM}" in \
      "linux/amd64")   echo "bitcoin-${VERSION}-x86_64-linux-gnu.tar.gz"    > /tarball-name ;; \
      "linux/arm64")   echo "bitcoin-${VERSION}-aarch64-linux-gnu.tar.gz"   > /tarball-name ;; \
      "linux/riscv64") echo "bitcoin-${VERSION}-riscv64-linux-gnu.tar.gz"   > /tarball-name ;; \
      *) echo "Unsupported platform: ${TARGETPLATFORM}" && exit 1 ;; \
    esac

# Release assets live on the GitHub Release of the product repo, flat under the
# tag (no <major>.x/<version>/ path as on bitcoinknots.org). Names follow the
# Core/Knots convention, so nothing else here had to change.
RUN wget -q https://github.com/paulscode/knots-sha256/releases/download/v${VERSION}/$(cat /tarball-name) \
         https://github.com/paulscode/knots-sha256/releases/download/v${VERSION}/SHA256SUMS.asc \
         https://github.com/paulscode/knots-sha256/releases/download/v${VERSION}/SHA256SUMS

COPY assets/release-keys/ /tmp/release-keys/

# Verify SHA256SUMS.asc against the pinned signer set.
#
# The quorum counts DISTINCT signers, identified by primary fingerprint. GnuPG
# emits one status line per signature PACKET, so counting packets would let a
# single compromised key satisfy the quorum by signing REQUIRED_QUORUM times,
# leaving no tolerance at all for a compromised signer. VALIDSIG's last field is
# the signing key's primary fingerprint, so a signature made by a subkey rolls
# up to the signer that owns it.
#
# A VALIDSIG alone is not enough to count: GnuPG also emits one for a signature
# by an expired or revoked key, pairing it with EXPKEYSIG/REVKEYSIG instead of
# GOODSIG. Counting one would be laxer than intended, so the walk below only
# counts a VALIDSIG whose signature reported GOODSIG. With a single pinned
# signer the quorum is trivially 1; the machinery is kept intact so a second
# signer can be added by editing PINNED_FINGERPRINTS and REQUIRED_QUORUM.
#
# The keyring is asserted equal to the pinned primaries first, so the count can
# be taken over the keyring as a whole: a stray key dropped into
# assets/release-keys/ fails the build rather than voting in the quorum.
#
# gpg's exit code is unusable here: GnuPG 2.4+ returns non-zero for ERRSIG
# (signatures by signers outside the keyring) even when the pinned-key
# signatures verified fine.
RUN set -e; \
    export LC_ALL=C; \
    gpg --import /tmp/release-keys/*.asc; \
    rm -rf /tmp/release-keys; \
    : > /tmp/pinned-primaries.raw; \
    for fp in ${PINNED_FINGERPRINTS}; do \
        gpg --with-colons --list-keys "$fp" 2>/dev/null \
          | awk -F: '/^fpr:/{print $10; exit}' >> /tmp/pinned-primaries.raw; \
    done; \
    sort -u /tmp/pinned-primaries.raw > /tmp/pinned-primaries; \
    expected=$(echo ${PINNED_FINGERPRINTS} | wc -w); \
    if [ "$(wc -l < /tmp/pinned-primaries)" -ne "${expected}" ]; then \
        echo "PINNED KEY MISSING OR DUPLICATED (expected ${expected} distinct primaries)"; exit 1; \
    fi; \
    gpg --with-colons --list-keys \
      | awk -F: '/^pub:/{p=1} p && /^fpr:/{print $10; p=0}' | sort -u > /tmp/keyring-primaries; \
    if ! diff -q /tmp/pinned-primaries /tmp/keyring-primaries >/dev/null; then \
        echo "KEYRING CONTAINS KEYS OUTSIDE THE PINNED SET"; exit 1; \
    fi; \
    gpg --verify --status-fd 1 SHA256SUMS.asc SHA256SUMS 2>/dev/null > /tmp/gpg-status || true; \
    bad=$(grep -c '^\[GNUPG:\] BADSIG' /tmp/gpg-status || true); \
    signers=$(awk '/^\[GNUPG:\] NEWSIG/{g=0} /^\[GNUPG:\] GOODSIG/{g=1} /^\[GNUPG:\] VALIDSIG/{if(g)print $NF; g=0}' /tmp/gpg-status \
      | grep -Ex '[0-9A-F]{40}' | sort -u | comm -12 - /tmp/pinned-primaries | wc -l); \
    skipped=$(grep -cE '^\[GNUPG:\] (EXPKEYSIG|REVKEYSIG)' /tmp/gpg-status || true); \
    echo "Distinct pinned signers: ${signers}, bad: ${bad}, uncounted (expired/revoked key): ${skipped} (need ${REQUIRED_QUORUM}, 0)"; \
    if [ "${bad}" -ne 0 ]; then echo "BAD SIGNATURE FROM PINNED KEY"; exit 1; fi; \
    if [ "${signers}" -lt "${REQUIRED_QUORUM}" ]; then echo "INSUFFICIENT QUORUM"; exit 1; fi

RUN grep " $(cat /tarball-name)$" SHA256SUMS | sha256sum -c

RUN tar -xzf "$(cat /tarball-name)" --strip-components=1

# Final image
FROM debian:stable-slim

ENV BITCOIN_DATA=/root/.bitcoin
ENV BITCOIN_PREFIX=/opt/bitcoin
ENV PATH=${BITCOIN_PREFIX}/bin:$PATH

# curl is load-bearing: the assumeutxo action shells out to it in this image
# to download the UTXO snapshot.
RUN apt-get update && \
    apt-get install -y --no-install-recommends \
        ca-certificates curl e2fsprogs jq socat tini yq && \
    rm -rf /var/lib/apt/lists/*

COPY --from=builder /build/bin/bitcoind ${BITCOIN_PREFIX}/bin/
COPY --from=builder /build/bin/bitcoin-cli ${BITCOIN_PREFIX}/bin/
COPY --from=builder /build/libexec/bitcoin-node ${BITCOIN_PREFIX}/libexec/

EXPOSE 8332 8333