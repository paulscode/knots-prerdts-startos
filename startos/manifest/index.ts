import { setupManifest } from '@start9labs/start-sdk'
import { long, short } from './i18n'

export const manifest = setupManifest({
  // The id stays `knots-prerdts`. It is identity, not a label: the registry
  // indexes by (id, version, sighash) and there is no rename path, so changing
  // it would strand every install rather than rename anything. The version
  // flavor `#knotsprerdts` is fixed for the same reason.
  //
  // The title says SHA256 because that is what a user needs to know at the
  // moment they are choosing between this and the BLAKE2b companion: which
  // chain it follows.
  id: 'knots-prerdts',
  title: 'Bitcoin Knots (SHA256) Companion',
  license: 'MIT',
  donationUrl: null,
  packageRepo: 'https://github.com/paulscode/knots-prerdts-startos',
  upstreamRepo: 'https://github.com/paulscode/knots-sha256',
  marketingUrl: 'https://github.com/paulscode/knots-sha256',
  description: { short, long },
  volumes: ['main', 'i2pd', 'public'],
  images: {
    bitcoind: {
      source: {
        dockerBuild: {
          buildArgs: {
            // The release's full version string; see UPDATING.md.
            VERSION: '32.1.knots-sha256.20261130',
          },
        },
      },
      arch: ['x86_64', 'aarch64', 'riscv64'],
    },
    proxy: {
      source: {
        dockerTag: 'ghcr.io/start9labs/btc-rpc-proxy:v0.8.5',
      },
      arch: ['x86_64', 'aarch64', 'riscv64'],
    },
    python: {
      source: {
        dockerTag: 'python:3.15.2-alpine',
      },
      arch: ['x86_64', 'aarch64', 'riscv64'],
    },
    i2pd: {
      source: {
        dockerTag: 'purplei2p/i2pd:release-3.0.0',
      },
      arch: ['x86_64', 'aarch64'],
      emulateMissing: true,
    },
  },
})
