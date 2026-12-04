/**
 * bitcoind reads -bytespersigop, -bytespersigopstrict and -maxscriptsize into
 * an unsigned 32-bit variable. Up to 32.1.knots-sha256.20261113 a value outside
 * that range was converted silently (mod 2^32, so -1 meant no limit); from
 * knots#298 on, the node refuses to start with one. A stored value is turned
 * into the one it already had in effect, so an update keeps the node's
 * behaviour and its ability to start.
 */
export const UINT32_MAX = 4294967295
export const wrapUint32 = (v: number) =>
  ((Math.trunc(v) % (UINT32_MAX + 1)) + (UINT32_MAX + 1)) % (UINT32_MAX + 1)
