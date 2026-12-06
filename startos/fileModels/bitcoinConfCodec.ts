const UINT32_BITS = 32
export const UINT32_MAX = 2 ** UINT32_BITS - 1

const uint32Options = new Set([
  'bytespersigop',
  'bytespersigopstrict',
  'maxscriptsize',
])

const INT64_MIN = -(1n << 63n)
const INT64_MAX = -INT64_MIN - 1n

// Preserve the legacy node's uint32 value after saturating decimal int64 parsing.
function legacyUint32(value: string): string {
  const n = BigInt(/^[+-]?[0-9]+/.exec(value)?.[0] ?? '0')
  const int64 = n < INT64_MIN ? INT64_MIN : n > INT64_MAX ? INT64_MAX : n
  return BigInt.asUintN(UINT32_BITS, int64).toString()
}

export function fromBitcoinConf(text: string) {
  const conf: Record<string, unknown> = {}
  const sections = new Map<string, Record<string, unknown>>()
  let entries = conf
  for (const line of text.split('\n')) {
    const entry = line.split('#')[0].trim()
    if (entry.startsWith('[') && entry.endsWith(']')) {
      const name = entry.slice(1, -1)
      entries = sections.get(name) ?? {}
      sections.set(name, entries)
      continue
    }
    const eq = entry.indexOf('=')
    if (eq === -1) continue
    const key = entry.slice(0, eq).trim()
    const value = entry.slice(eq + 1).trim()
    const option = entries === conf ? key.slice(key.indexOf('.') + 1) : key
    const normalized = uint32Options.has(option) ? legacyUint32(value) : value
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
