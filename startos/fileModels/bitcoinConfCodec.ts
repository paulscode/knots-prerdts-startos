const UINT32_BITS = 32
export const UINT32_MAX = 2 ** UINT32_BITS - 1

const uint32Options = new Set([
  'bytespersigop',
  'bytespersigopstrict',
  'maxscriptsize',
])

const INT64_MIN = -(1n << 63n)
const INT64_MAX = -INT64_MIN - 1n

// The legacy node's saturating decimal int64 parsing.
function legacyInt64(value: string): bigint {
  const n = BigInt(/^[+-]?[0-9]+/.exec(value)?.[0] ?? '0')
  return n < INT64_MIN ? INT64_MIN : n > INT64_MAX ? INT64_MAX : n
}

// Preserve the legacy node's uint32 value after saturating decimal int64 parsing.
function legacyUint32(value: string): string {
  return BigInt.asUintN(UINT32_BITS, legacyInt64(value)).toString()
}

// -limitclustersize is in kvB and the node multiplies it by 1000. The legacy node
// did so unchecked, and the cluster code reads the limit as unsigned, so a
// negative value meant no cluster size limit (and skipped the -maxmempool
// check). The node now refuses one below 0 or one whose product overflows. The
// closest it accepts to "no limit" is the largest limit -maxmempool allows,
// which must hold 40 clusters: maxmempool MB * 25 kvB. Every maxmempool in the
// file counts (top level, prefixed or in a section), so the value suits each
// network; without one, the node's default 300 MB applies.
const DEFAULT_MAXMEMPOOL_MB = 300n
const CLUSTER_SIZE_KVB_MAX = INT64_MAX / 1000n
const CLUSTER_SIZE_KVB_PER_MEMPOOL_MB = 25n
const CLUSTER_SIZE_KVB_MAX_FOR_MEMPOOL = INT64_MAX / 40_000n

function largestClusterSizeKvb(maxmempoolValues: string[]): string {
  const positive = maxmempoolValues.map(legacyInt64).filter((mb) => mb > 0n)
  const mb = positive.length
    ? positive.reduce((a, b) => (a < b ? a : b))
    : DEFAULT_MAXMEMPOOL_MB
  const kvb = mb * CLUSTER_SIZE_KVB_PER_MEMPOOL_MB
  return (
    kvb < CLUSTER_SIZE_KVB_MAX_FOR_MEMPOOL
      ? kvb
      : CLUSTER_SIZE_KVB_MAX_FOR_MEMPOOL
  ).toString()
}

function legacyClusterSize(value: string, largest: () => string): string {
  const kvb = legacyInt64(value)
  return kvb < 0n || kvb > CLUSTER_SIZE_KVB_MAX ? largest() : value
}

// Each line's entry: its section (or null at the top level), key and option name.
function* configEntries(text: string) {
  let section: string | null = null
  for (const line of text.split('\n')) {
    const entry = line.split('#')[0].trim()
    if (entry.startsWith('[') && entry.endsWith(']')) {
      section = entry.slice(1, -1)
      yield { section, header: true as const }
      continue
    }
    const eq = entry.indexOf('=')
    if (eq === -1) continue
    const key = entry.slice(0, eq).trim()
    const value = entry.slice(eq + 1).trim()
    const option = section === null ? key.slice(key.indexOf('.') + 1) : key
    yield { section, header: false as const, key, value, option }
  }
}

export function fromBitcoinConf(text: string) {
  const maxmempool: string[] = []
  for (const e of configEntries(text))
    if (!e.header && e.option === 'maxmempool') maxmempool.push(e.value)
  const largest = () => largestClusterSizeKvb(maxmempool)

  const conf: Record<string, unknown> = {}
  const sections = new Map<string, Record<string, unknown>>()
  let entries = conf
  for (const e of configEntries(text)) {
    if (e.header) {
      entries = sections.get(e.section) ?? {}
      sections.set(e.section, entries)
      continue
    }
    const { key, value, option } = e
    const normalized = uint32Options.has(option)
      ? legacyUint32(value)
      : option === 'limitclustersize'
        ? legacyClusterSize(value, largest)
        : value
    entries[key] = Object.hasOwn(entries, key)
      ? [entries[key], normalized].flat()
      : normalized
  }
  return Object.fromEntries([...sections, ...Object.entries(conf)])
}

export function toBitcoinConf(
  conf: Record<string, unknown>,
  section?: string,
): string {
  const isSection = (v: unknown): v is Record<string, unknown> =>
    !!v && typeof v === 'object' && !Array.isArray(v)
  let text = ''
  for (const [key, value] of Object.entries(conf))
    if (value !== undefined && !isSection(value))
      for (const v of [value].flat().map(String))
        // bitcoind reads a value only to the end of its line or its first #, so one holding either cannot be written.
        if (!/[#\r\n]/.test(v)) text += `${key}=${v}\n`
  if (section && text) text = `[${section}]\n${text}`
  for (const [key, value] of Object.entries(conf))
    if (isSection(value)) {
      const child = toBitcoinConf(value, section ? `${section}.${key}` : key)
      text += text && child ? `\n${child}` : child
    }
  return text
}
