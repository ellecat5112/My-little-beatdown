/**
 * Group / type advantage chart. Resolved ONCE at match start into integer
 * permille multipliers stored in the MatchContext, so the simulation never
 * reads JSON or floats while running.
 */
import { toPermille } from '../core/fixed';
import type { GroupJson, MatchupChartJson, AdvantageBonusJson } from './schema';
import type { AdvantageMods } from '../sim/types';

export const NEUTRAL: AdvantageMods = { damage: 1000, meter: 1000, chip: 1000 };

export interface Relationship {
  attacker: string;
  defender: string;
  bonus: AdvantageBonusJson;
  note?: string;
}

export class MatchupChart {
  readonly groups = new Map<string, GroupJson>();
  readonly bonuses = new Map<string, AdvantageBonusJson>();
  readonly relationships: Relationship[] = [];

  /** Merge a chart (core or addon). Later entries supplement earlier ones. */
  merge(chart: MatchupChartJson, source = 'core'): string[] {
    const warnings: string[] = [];
    for (const g of chart.groups ?? []) {
      if (this.groups.has(g.id) && source !== 'core') {
        warnings.push(`${source}: group "${g.id}" already defined; keeping existing`);
        continue;
      }
      this.groups.set(g.id, g);
    }
    for (const [id, b] of Object.entries(chart.bonuses ?? {})) this.bonuses.set(id, b);
    for (const r of chart.relationships ?? []) {
      const bonus = this.bonuses.get(r.bonus);
      if (!bonus) {
        warnings.push(`${source}: relationship ${r.attacker}>${r.defender} uses unknown bonus "${r.bonus}"`);
        continue;
      }
      this.relationships.push({ attacker: r.attacker, defender: r.defender, bonus, note: r.note });
    }
    return warnings;
  }

  /** Modifiers when a fighter with `atkGroups` attacks one with `defGroups`. */
  resolve(atkGroups: string[], defGroups: string[], competitive: boolean): AdvantageMods {
    if (competitive) return { ...NEUTRAL };
    let damage = 1000;
    let meter = 1000;
    let chip = 1000;
    for (const r of this.relationships) {
      if (atkGroups.includes(r.attacker) && defGroups.includes(r.defender)) {
        damage = Math.trunc((damage * toPermille(r.bonus.damage)) / 1000);
        meter = Math.trunc((meter * toPermille(r.bonus.meterGain)) / 1000);
      }
      // Defender advantaged: reduced chip when blocking the weaker type.
      if (defGroups.includes(r.attacker) && atkGroups.includes(r.defender)) {
        chip = Math.trunc((chip * toPermille(r.bonus.chipTaken)) / 1000);
      }
    }
    return { damage, meter, chip };
  }

  strongAgainst(groups: string[]): string[] {
    return [...new Set(this.relationships.filter((r) => groups.includes(r.attacker)).map((r) => r.defender))];
  }

  weakAgainst(groups: string[]): string[] {
    return [...new Set(this.relationships.filter((r) => groups.includes(r.defender)).map((r) => r.attacker))];
  }

  /** +1 advantaged, -1 disadvantaged, 0 neutral/mixed. */
  verdict(a: string[], b: string[]): number {
    const fwd = this.relationships.some((r) => a.includes(r.attacker) && b.includes(r.defender));
    const back = this.relationships.some((r) => b.includes(r.attacker) && a.includes(r.defender));
    return fwd && !back ? 1 : back && !fwd ? -1 : 0;
  }
}
