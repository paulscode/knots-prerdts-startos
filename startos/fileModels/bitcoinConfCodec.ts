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
  const prefix = /^[ \t\r\n\v\f]*([+-]?[0-9]+)/.exec(value)?.[1]
  const n = BigInt(prefix ?? '0')
  return n < INT64_MIN ? INT64_MIN : n > INT64_MAX ? INT64_MAX : n
}

function legacyUint32(value: string): string {
  return BigInt.asUintN(UINT32_BITS, legacyInt64(value)).toString()
}

// The node's integer reading of a config value.
export const configInteger = (value: string) => Number(legacyInt64(value))

// The node's boolean reading of a config value.
export const configFlag = (value: string) =>
  value === '' || legacyInt64(value) !== 0n

function scopedOption(key: string, section?: string) {
  const dot = section ? -1 : key.indexOf('.')
  return {
    scope: (dot < 0 ? section : key.slice(0, dot)) || null,
    option: key.slice(dot + 1),
  }
}

// The node preserves vertical tabs and form feeds in config tokens.
const trimConfig = (s: string) => s.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '')

export type ConfigValue = string | true

type ConfigLine =
  | { section: string }
  | { key: string; value: string; comment: string }

export function* bitcoinConfLines(text: string): Generator<ConfigLine> {
  for (const line of text.split('\n')) {
    const [entry, ...comment] = line.split('#').map(trimConfig)
    if (entry.startsWith('[') && entry.endsWith(']')) {
      yield { section: entry.slice(1, -1) }
      continue
    }
    const eq = entry.indexOf('=')
    if (eq !== -1)
      yield {
        key: trimConfig(entry.slice(0, eq)),
        value: trimConfig(entry.slice(eq + 1)),
        comment: comment.join('#'),
      }
  }
}

export function configOption(key: string) {
  const negated = key.startsWith('no')
  return { name: negated ? key.slice(2) : key, negated }
}

/** Appends one setting in file order: a negation clears earlier values, and a double negation supplies a boolean. */
export function appendConfigValue(
  values: ConfigValue[],
  value: string,
  negated: boolean,
) {
  if (!negated) values.push(value)
  else if (configFlag(value)) values.length = 0
  else values.push(true)
}

/**
 * Parses bitcoin.conf. Default-section `connect` and the named `scalars`
 * resolve their negations in file order.
 */
export function fromBitcoinConf(
  text: string,
  scalars: ReadonlySet<string> = new Set(),
) {
  const conf: Record<string, unknown> = {}
  const sections = new Map<string, Record<string, unknown>>()
  const settings = new Map<string, ConfigValue[]>()
  let entries = conf
  let section: string | undefined
  for (const line of bitcoinConfLines(text)) {
    if ('section' in line) {
      section = line.section
      entries = sections.get(section) ?? {}
      sections.set(section, entries)
      continue
    }
    const { key, value, comment } = line
    const { name, negated } = configOption(key)
    const { option } = scopedOption(key, section)
    const normalized = uint32Options.has(option)
      ? legacyUint32(value)
      : option === 'limitclustersize' && comment === AUTO_CLUSTER_SIZE
        ? NO_CLUSTER_SIZE_LIMIT
        : value
    if (entries === conf && (name === 'connect' || scalars.has(name))) {
      const values = settings.get(name) ?? []
      appendConfigValue(values, negated ? value : normalized, negated)
      settings.set(name, values)
      continue
    }
    entries[key] = Object.hasOwn(entries, key)
      ? [entries[key], normalized].flat()
      : normalized
  }
  const connect = settings.get('connect')
  settings.delete('connect')
  for (const [name, values] of settings) {
    // The node reads the first scalar value after the last negation.
    conf[name] = values[0] ?? false
    if (!values.length) conf[`no${name}`] = '1'
  }
  if (connect) {
    conf.connect = connect.filter((peer) => typeof peer === 'string')
    if (connect.includes(true)) conf.noconnect = '0'
  }
  return Object.fromEntries([...sections, ...Object.entries(conf)])
}

type ConfigSetting = ReturnType<typeof scopedOption> & {
  key: string
  value: string
}

type ConfigBlock = { section?: string; settings: ConfigSetting[] }

function* writableBlocks(
  conf: Record<string, unknown>,
  section?: string,
): Generator<ConfigBlock> {
  const isSection = (v: unknown): v is Record<string, unknown> =>
    !!v && typeof v === 'object' && !Array.isArray(v)
  const settings: ConfigSetting[] = []
  for (const [key, value] of Object.entries(conf))
    if (value !== undefined && !isSection(value))
      for (const v of [value].flat().map(String))
        // bitcoind reads a value only to the end of its line or its first #, so one holding either cannot be written.
        if (!/[#\r\n]/.test(v))
          settings.push({ key, value: v, ...scopedOption(key, section) })
  if (settings.length) yield { section, settings }
  for (const [key, value] of Object.entries(conf))
    if (isSection(value))
      yield* writableBlocks(value, section ? `${section}.${key}` : key)
}

const DEFAULT_MAXMEMPOOL_MB = 300n
const BLOCKS_ONLY_MAXMEMPOOL_MB = 5n
const VBYTES_PER_KVB = 1_000n
const CLUSTER_SIZE_KVB_MAX = INT64_MAX / VBYTES_PER_KVB
// Knots checks forty bytes of mempool budget per cluster virtual byte.
const MEMPOOL_BYTES_PER_CLUSTER_KVB = 40n * VBYTES_PER_KVB
const CLUSTER_SIZE_KVB_MAX_FOR_MEMPOOL =
  INT64_MAX / MEMPOOL_BYTES_PER_CLUSTER_KVB

const min = (a: bigint, b: bigint) => (a < b ? a : b)

function largestClusterSizeKvb(settings: ConfigSetting[]): string {
  const budgetScopes = new Set<string | null>()
  const blocksOnlyScopes = new Set<string | null>()
  let smallest: bigint | undefined
  for (const { scope, option, value } of settings) {
    switch (option) {
      case 'maxmempool':
      case 'nomaxmempool': {
        budgetScopes.add(scope)
        const mb =
          option === 'maxmempool'
            ? legacyInt64(value)
            : BigInt(!configFlag(value))
        if (mb > 0n) smallest = min(smallest ?? mb, mb)
        break
      }
      case 'blocksonly':
      case 'noblocksonly':
        if (configFlag(value) === (option === 'blocksonly'))
          blocksOnlyScopes.add(scope)
    }
  }
  if (!budgetScopes.has(null)) {
    const usesBlocksOnlyDefault = [...blocksOnlyScopes].some(
      (scope) => !budgetScopes.has(scope),
    )
    const mb = usesBlocksOnlyDefault
      ? BLOCKS_ONLY_MAXMEMPOOL_MB
      : DEFAULT_MAXMEMPOOL_MB
    smallest = min(smallest ?? mb, mb)
  }
  return min(
    ((smallest ?? DEFAULT_MAXMEMPOOL_MB) * 1_000_000n) /
      MEMPOOL_BYTES_PER_CLUSTER_KVB,
    CLUSTER_SIZE_KVB_MAX_FOR_MEMPOOL,
  ).toString()
}

// The legacy node read a negative or overflowing limit as no cluster size limit,
// which the node now refuses. Such a limit is written as the largest one the
// file's mempool budgets allow, with this note. Reading the note back restores
// "no limit", so every later write recomputes it from the mempool settings it
// writes: lowering Max Mempool Size cannot leave a limit the node refuses. A
// limit written without the note is the user's own and is kept as it is.
export const AUTO_CLUSTER_SIZE =
  'automatic: no cluster size limit before knots#298, now the largest maxmempool allows'
const NO_CLUSTER_SIZE_LIMIT = '-1'

// For a flavor that does not know the note (Bitcoin Core 32.1 reads -1 as no
// limit, as this node did before knots#298): each automatic limit goes back to
// the value the user had, so that flavor neither keeps a stale number nor loses
// "no limit" on the way back here.
export function restoreLegacyNoLimit(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      const [entry, ...comment] = line.split('#').map((part) => part.trim())
      const eq = entry.indexOf('=')
      if (eq === -1 || comment.join('#') !== AUTO_CLUSTER_SIZE) return line
      const key = entry.slice(0, eq).trim()
      return key.slice(key.indexOf('.') + 1) === 'limitclustersize'
        ? `${key}=${NO_CLUSTER_SIZE_LIMIT}`
        : line
    })
    .join('\n')
}

function isLegacyNoLimit(value: string): boolean {
  const kvb = legacyInt64(value)
  return kvb < 0n || kvb > CLUSTER_SIZE_KVB_MAX
}

export function toBitcoinConf(
  conf: Record<string, unknown>,
  section?: string,
): string {
  const blocks = [...writableBlocks(conf, section)]
  let largest: string | undefined
  const clusterSize = () => {
    largest ??= largestClusterSizeKvb(
      blocks.flatMap(({ settings }) => settings),
    )
    return largest
  }
  return blocks
    .map(({ section, settings }) => {
      const header = section ? `[${section}]\n` : ''
      const lines = settings.map(({ key, value, option }) =>
        option === 'limitclustersize' && isLegacyNoLimit(value)
          ? `${key}=${clusterSize()} # ${AUTO_CLUSTER_SIZE}\n`
          : `${key}=${value}\n`,
      )
      return header + lines.join('')
    })
    .join('\n')
}
