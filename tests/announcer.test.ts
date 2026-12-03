import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { ContentRegistry, loadCoreContent } from '../src/engine/data/registry';
import { guessPhonemes, PHONES, plan, planDuration, toPhonemes, WORDS } from '../src/engine/audio/voice';
import { LINES, nameDictionary } from '../src/game/announcer';

const PUBLIC = join(__dirname, '..', 'public');

/** Every token of a phoneme string is a known phone or a pause/excitement mark. */
function valid(ph: string): string[] {
  return ph.split(/\s+/).filter((t) => t && !['|', '||', '!'].includes(t) && !PHONES[t.replace(/[0-2]$/, '')]);
}

describe('announcer voice', () => {
  it('has a valid pronunciation for every dictionary word', () => {
    for (const [w, ph] of Object.entries(WORDS)) expect(valid(ph), w).toEqual([]);
  });

  it('turns every announcer line into known phonemes with pauses', () => {
    const all = Object.values(LINES).flat();
    for (const line of all) {
      const ph = toPhonemes(line);
      expect(valid(ph), line).toEqual([]);
      expect(planDuration(plan(ph))).toBeGreaterThan(0.2);
      expect(planDuration(plan(ph))).toBeLessThan(3.5);
    }
    expect(toPhonemes("Spike wins! ... Wait, that's me!")).toContain('||');
  });

  it('can say every roster name', async () => {
    const r = new ContentRegistry();
    await loadCoreContent(r, async (u) => JSON.parse(readFileSync(join(PUBLIC, u), 'utf8')), 'assets/');
    const extra = nameDictionary(r.characterList());
    for (const c of r.characterList()) {
      const ph = toPhonemes(`${c.name} wins!`, extra);
      expect(valid(ph), c.name).toEqual([]);
      // Roster names are hand-written, not guessed.
      for (const w of c.name.toLowerCase().split(/\s+/)) expect(WORDS[w.replace(/[^a-z]/g, '')] ?? extra[w], `${c.id}: ${w}`).toBeTruthy();
    }
  });

  it('guesses unknown names with the letter rules', () => {
    for (const n of ['Cheerilee', 'Zecora', 'Sunny', 'Hitch', 'Quibble', 'Thorax']) {
      const ph = guessPhonemes(n);
      expect(ph.length, n).toBeGreaterThan(0);
      expect(valid(ph), n).toEqual([]);
      expect(ph.match(/1/g)?.length ?? 0, n).toBeLessThanOrEqual(1);
    }
  });

  it('gives excited lines a pitch leap on the accented vowel and declines otherwise', () => {
    const calm = plan(toPhonemes('round one'));
    const loud = plan(toPhonemes('round one!'));
    const peak = (s: ReturnType<typeof plan>) => Math.max(...s.map((x) => x.p0));
    expect(peak(loud)).toBeGreaterThan(peak(calm) * 1.15);
    // A pause separates the phrases in time.
    const two = plan(toPhonemes('K.O.! ... Perfect!'));
    const ko = two.filter((s) => s.phone.startsWith('OW'))[0]!;
    const p = two.find((s) => s.phone === 'P')!;
    expect(p.t - (ko.t + ko.d)).toBeGreaterThan(0.25);
  });
});
