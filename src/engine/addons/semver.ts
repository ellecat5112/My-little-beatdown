/** Minimal semver parsing and range matching for addon manifests. */

export type SemVer = [number, number, number];

export function parseVersion(v: string): SemVer | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec((v ?? '').trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

export function compareVersions(a: SemVer, b: SemVer): number {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
}

function expand(token: string): Array<[string, SemVer]> | null {
  if (token === '*' || token === 'x' || token === '') return [];
  const m = /^(\^|~|>=|<=|>|<|=)?(.+)$/.exec(token);
  if (!m) return null;
  const op = m[1] ?? '=';
  const raw = m[2]!.replace(/\.[x*]/g, '.0');
  const parts = raw.split('.');
  while (parts.length < 3) parts.push('0');
  const v = parseVersion(parts.slice(0, 3).join('.'));
  if (!v) return null;
  if (op === '^') {
    const upper: SemVer = v[0] > 0 ? [v[0] + 1, 0, 0] : v[1] > 0 ? [0, v[1] + 1, 0] : [0, 0, v[2] + 1];
    return [['>=', v], ['<', upper]];
  }
  if (op === '~') return [['>=', v], ['<', [v[0], v[1] + 1, 0]]];
  return [[op, v]];
}

/** Supports space-separated comparators (AND) and `||` alternatives. */
export function satisfies(version: string, range: string): boolean {
  const v = parseVersion(version);
  if (!v) return false;
  const alternatives = (range ?? '*').split('||');
  return alternatives.some((alt) => {
    const tokens = alt.trim().split(/\s+/).filter(Boolean);
    for (const t of tokens) {
      const comps = expand(t);
      if (!comps) return false;
      for (const [op, target] of comps) {
        const c = compareVersions(v, target);
        const ok = op === '>=' ? c >= 0 : op === '<=' ? c <= 0 : op === '>' ? c > 0 : op === '<' ? c < 0 : c === 0;
        if (!ok) return false;
      }
    }
    return true;
  });
}

export function isValidRange(range: string): boolean {
  return (range ?? '').split('||').every((alt) => alt.trim().split(/\s+/).every((t) => t === '' || expand(t) !== null));
}
