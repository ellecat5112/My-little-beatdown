/**
 * Order-stable FNV-1a checksum over a plain-data object graph. Used to verify
 * that two peers (or a replay) produce bit-for-bit identical world states.
 * Keys listed in `skipKeys` (e.g. presentation-only event queues) are ignored.
 */

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

function mixInt(h: number, v: number): number {
  // Mix 32 bits; values above 2^31 are folded so large ints still hash.
  const lo = v | 0;
  const hi = Math.floor(v / 4294967296) | 0;
  h = Math.imul(h ^ (lo & 0xff), FNV_PRIME);
  h = Math.imul(h ^ ((lo >>> 8) & 0xff), FNV_PRIME);
  h = Math.imul(h ^ ((lo >>> 16) & 0xff), FNV_PRIME);
  h = Math.imul(h ^ ((lo >>> 24) & 0xff), FNV_PRIME);
  if (hi !== 0 && hi !== -1) h = Math.imul(h ^ hi, FNV_PRIME);
  return h;
}

function mixString(h: number, s: string): number {
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), FNV_PRIME);
  return h;
}

export function checksum(value: unknown, skipKeys: ReadonlySet<string> = new Set()): number {
  let h = FNV_OFFSET;
  const visit = (v: unknown): void => {
    if (v === null || v === undefined) {
      h = Math.imul(h ^ 0x5a, FNV_PRIME);
    } else if (typeof v === 'number') {
      if (Number.isInteger(v)) h = mixInt(h, v);
      else h = mixString(h, `f${v}`); // a float in sim state is itself a bug; still hash it
    } else if (typeof v === 'boolean') {
      h = Math.imul(h ^ (v ? 0x31 : 0x30), FNV_PRIME);
    } else if (typeof v === 'string') {
      h = mixString(h, v);
    } else if (Array.isArray(v)) {
      h = mixInt(h, v.length);
      for (let i = 0; i < v.length; i++) visit(v[i]);
    } else if (v instanceof Map) {
      // Content fingerprints (compiled data); world state never holds Maps.
      visit([...v.entries()]);
    } else if (typeof v === 'object') {
      for (const key of Object.keys(v as object)) {
        if (skipKeys.has(key)) continue;
        h = mixString(h, key);
        visit((v as Record<string, unknown>)[key]);
      }
    }
  };
  visit(value);
  return h >>> 0;
}

export function checksumHex(value: unknown, skipKeys?: ReadonlySet<string>): string {
  return checksum(value, skipKeys).toString(16).padStart(8, '0');
}
