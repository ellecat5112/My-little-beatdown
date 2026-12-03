/**
 * Compatibility fingerprint for online play: two clients can only share a
 * match if they would compile the same characters, stages and matchup table
 * and run the same sim hooks. Presentation-only differences (palettes are
 * part of character data, so they count; settings never do) are irrelevant.
 */
import type { ClientCompat } from '../../../shared/net-protocol';
import type { HookRegistry } from '../addons/hooks';
import { checksumHex } from '../core/checksum';
import type { ContentRegistry } from '../data/registry';

export function computeCompat(registry: ContentRegistry, hooks: HookRegistry): ClientCompat {
  const sorted = <T>(m: Map<string, T>) => [...m.keys()].sort().map((k) => [k, m.get(k)]);
  const contentHash = checksumHex({
    characters: sorted(registry.characters),
    stages: sorted(registry.stages),
    matchups: { groups: sorted(registry.matchups.groups), bonuses: sorted(registry.matchups.bonuses), relationships: registry.matchups.relationships },
  });
  return { engineVersion: registry.engineVersion, contentHash, simAddons: hooks.simFingerprint() };
}
