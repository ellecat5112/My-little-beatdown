import { describe, expect, it } from 'vitest';
import { IN_DOWN, IN_LEFT, IN_MEDIUM, IN_RIGHT, IN_SPECIAL } from '../src/engine/core/input';
import { SimpleInputAssist } from '../src/engine/input/simpleInputs';
import { hudTheme } from '../src/engine/render/hudTheme';
import { createWorld, step } from '../src/engine/sim/simulate';
import { PHASE } from '../src/engine/sim/types';
import { loadRegistry, makeCtx } from './helpers';

describe('simple inputs assist', () => {
  async function ready() {
    const reg = await loadRegistry();
    const ctx = makeCtx(reg, ['twilight', 'applejack'], 'training_grid');
    const w = createWorld(ctx);
    for (let i = 0; i < 95; i++) step(ctx, w, [0, 0]);
    expect(w.phase).toBe(PHASE.FIGHT);
    w.fighters[0]!.res[0] = 3000;
    return { ctx, w };
  }

  /** Hold `raw` for a few frames through the assist; return the move the fighter started. */
  async function moveFor(raw: number): Promise<string | null> {
    const { ctx, w } = await ready();
    const f = w.fighters[0]!;
    const assist = new SimpleInputAssist(ctx.chars[0]!.commands);
    for (let i = 0; i < 8; i++) {
      step(ctx, w, [assist.apply(raw, f.facing), 0]);
      const cmd = ctx.chars[0]!.commands.find((c) => c.state === f.state && c.buttons !== 0);
      if (cmd) return cmd.name;
    }
    return null;
  }

  it('turns Special + direction into the real motion inputs', async () => {
    // P1 faces right at round start.
    expect(await moveFor(IN_RIGHT | IN_SPECIAL)).toBe('Magic Bolt'); // 236L
    expect(await moveFor(IN_SPECIAL | IN_MEDIUM)).toBe('Owlowiscious'); // 236M
    expect(await moveFor(IN_LEFT | IN_SPECIAL)).toBe('Teleport'); // 214L
    expect(await moveFor(IN_LEFT | IN_SPECIAL | IN_MEDIUM)).toBe('Teleport (Back)'); // 214M
    expect(await moveFor(IN_SPECIAL)).toBe('Supermassive Friendship Blast'); // 236S
  });

  it('does not fire twice while the buttons stay held, and passes the tag chord through', async () => {
    const { ctx } = await ready();
    const a = new SimpleInputAssist(ctx.chars[0]!.commands);
    const out = [0, 1, 2, 3, 4, 5, 6].map(() => a.apply(IN_RIGHT | IN_SPECIAL, 1));
    expect(out.slice(0, 3)).toEqual([IN_DOWN, IN_DOWN | IN_RIGHT, IN_RIGHT | ctx.chars[0]!.commands.find((c) => c.name === 'Magic Bolt')!.buttons]);
    // Afterwards: the held Special is hidden until released, the direction comes back.
    expect(out.slice(3)).toEqual([IN_RIGHT, IN_RIGHT, IN_RIGHT, IN_RIGHT]);
    const b = new SimpleInputAssist(ctx.chars[0]!.commands);
    const chord = (1 << 8) | IN_SPECIAL; // Interact + Special
    expect(b.apply(chord, 1)).toBe(chord);
  });

  it('mirrors motions when facing left', async () => {
    const { ctx } = await ready();
    const a = new SimpleInputAssist(ctx.chars[0]!.commands);
    expect(a.apply(IN_LEFT | IN_SPECIAL, -1)).toBe(IN_DOWN);
    expect(a.apply(IN_LEFT | IN_SPECIAL, -1)).toBe(IN_DOWN | IN_LEFT);
  });
});

describe('HUD themes', () => {
  it('colorblind modes swap the colors that matter and keep the rest', () => {
    const d = hudTheme();
    for (const mode of ['redGreen', 'blueYellow'] as const) {
      const t = hudTheme(mode);
      expect(t.hp).not.toBe(d.hp);
      expect(t.good).not.toBe(t.bad);
      expect(new Set(t.teams).size).toBe(4);
    }
    const hc = hudTheme('redGreen', true);
    expect(hc.border).toBe(2);
    expect(hc.outline).toBe('#ffffff');
    expect(hc.hp).toBe(hudTheme('redGreen').hp);
  });
});

describe('announcer captions', () => {
  it('captions every called line with display names, then expires them', async () => {
    const { Announcer } = await import('../src/game/announcer');
    const reg = await loadRegistry();
    const ctx = makeCtx(reg, ['twilight', 'applejack'], 'training_grid');
    const said: string[] = [];
    const audio = { say: (t: string) => said.push(t) } as unknown as ConstructorParameters<typeof Announcer>[0];
    const a = new Announcer(audio, ctx.chars, 2);
    const w = createWorld(ctx);
    const ev = (id: string, param = 0) => ({ frame: 1, kind: 'round', id, entity: -1, x: 0, y: 0, param }) as never;
    a.handle([ev('timeover')], w);
    expect(a.captions.map((c) => c.text)).toEqual(["Time's up!"]);
    a.handle([ev('match_end', w.fighters[0]!.team)], w);
    expect(a.captions.at(-1)!.text).toBe(`${ctx.chars[0]!.name} wins!`);
    expect(said.length).toBe(2);
    for (let i = 0; i < 200; i++) a.tick();
    expect(a.captions).toEqual([]);
  });
});
