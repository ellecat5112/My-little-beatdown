/**
 * Main menu + mode launchers (versus variants, training, arcade, story,
 * rollback/latency tester). Each launcher builds the character select and
 * hands the result to the GameModeController via a FlowRunner.
 */
import type { TrackId } from '../../engine/audio/audioManager';
import type { PlayerSource } from '../../engine/modes/matchDriver';
import { LATENCY_PRESETS } from '../../engine/net/transport';
import { drawText, textWidth, wrapText } from '../../engine/render/font';
import { VH, VW } from '../../engine/render/screen';
import type { App, Scene } from '../app';
import { FlowRunner } from '../flow';
import { backdrop, hint, MenuList, panel, UI, type MenuItem } from '../ui/widgets';
import { CharacterSelectScene, type PickResult } from './characterSelect';
import { AchievementsScene, AddonsScene, EventsScene, ReplaysScene } from './infoScenes';
import { MenuScene } from './menuScene';
import { OnlineMenuScene } from './online';
import { LINES } from '../announcer';
import { StageSelectScene } from './stageSelect';
import { devToolsScene } from './devTools';
import { developerMode, devBuild } from '../../engine/debug/devMode';

type VersusKind = 'pvp' | 'pvc' | 'cvc' | 'training' | 'netTest';

interface NetOptions {
  latency: number;
  inputDelay: number;
  p2Local: boolean;
}

function sourcesFor(app: App, kind: VersusKind, net?: NetOptions): [PlayerSource, PlayerSource] {
  const diff = app.svc.settings.settings.gameplay.cpuDifficulty;
  switch (kind) {
    case 'pvp':
      return [{ kind: 'local', device: 0 }, { kind: 'local', device: 1 }];
    case 'pvc':
      return [{ kind: 'local', device: 0 }, { kind: 'cpu', difficulty: diff }];
    case 'cvc':
      return [{ kind: 'cpu', difficulty: diff }, { kind: 'cpu', difficulty: diff }];
    case 'training':
      return [{ kind: 'local', device: 0 }, { kind: 'dummy' }];
    case 'netTest':
      return [{ kind: 'local', device: 0 }, net?.p2Local ? { kind: 'local', device: 1 } : { kind: 'cpu', difficulty: diff }];
  }
}

/** Character select -> stage select -> match flow for 2-slot modes. */
export function launchVersus(app: App, kind: VersusKind, net?: NetOptions): void {
  const sources = sourcesFor(app, kind, net);
  const twoLocal = sources[0].kind === 'local' && sources[1].kind === 'local';
  const labels: Record<VersusKind, string> = { pvp: 'P1 VS P2', pvc: 'P1 VS CPU', cvc: 'CPU VS CPU', training: 'TRAINING', netTest: 'ROLLBACK TEST' };
  let css: CharacterSelectScene;
  const makeCss = (): CharacterSelectScene =>
    new CharacterSelectScene(app, {
      slots: 2,
      controllers: twoLocal ? [0, 1] : [0, 0],
      simultaneous: twoLocal,
      slotLabels: sources.map((s) => (s.kind === 'cpu' ? 'CPU' : s.kind === 'dummy' ? 'DUMMY' : 'PLAYER')),
      modeLabel: labels[kind],
      onDone: (pick) => pickStage(pick),
      onCancel: () => app.pop(),
    });
  const reselect = () => {
    if (app.contains(css)) app.popTo((s) => s === css);
    css = makeCss();
    app.replace(css);
  };
  const flow = new FlowRunner(app, { home: reselect, reselect });
  const pickStage = (pick: PickResult) => {
    const stage = new StageSelectScene(
      app,
      (stageId) => {
        const gp = app.svc.settings.settings.gameplay;
        const mode = kind === 'training' ? 'training' : kind === 'netTest' ? 'netTest' : 'versus';
        flow.run(
          app.modes.startVersus(
            {
              characters: [pick.characters[0]!, pick.characters[1]!],
              palettes: [pick.palettes[0]!, pick.palettes[1]!],
              stage: stageId,
              sources,
              roundsToWin: gp.roundsToWin,
              roundSeconds: gp.roundSeconds,
              competitive: gp.competitive,
              seed: (Date.now() ^ 0x5bd1e995) & 0x7fffffff,
            },
            mode,
            net ? { latency: LATENCY_PRESETS[net.latency]!.profile, inputDelay: net.inputDelay } : {},
          ),
        );
      },
      () => app.pop(),
    );
    app.push(stage);
  };
  css = makeCss();
  app.push(css);
}

type PartyRules = 'ffa' | 'teams' | 'tag';
const PARTY_RULES: Array<{ id: PartyRules; label: string; help: string }> = [
  { id: 'ffa', label: 'FREE-FOR-ALL', help: 'Everypony for themselves. Last pony standing takes the round.' },
  { id: 'teams', label: 'TEAMS 2V2', help: 'Two teams of two, all on screen at once. No friendly fire.' },
  { id: 'tag', label: 'TAG 2V2', help: 'One pony per team on screen. Interact + Special together tags your partner in. Benched ponies recover some health.' },
];

/** Party battles: rules + who controls each fighter (or team, in tag), then pick, stage, fight. */
export function launchParty(app: App): void {
  const diff = app.svc.settings.settings.gameplay.cpuDifficulty;
  const o = { rule: 0, fighters: 4, humans: [true, false, false, false] };
  const controllers = () => (PARTY_RULES[o.rule]!.id === 'tag' ? 2 : PARTY_RULES[o.rule]!.id === 'teams' ? 4 : o.fighters);
  const who = (i: number) => (i === 0 ? 'P1 (KEYS 1 / PAD 1)' : o.humans[i] ? (i === 1 ? 'P2 (KEYS 2 / PAD 2)' : `P${i + 1} (PAD ${i + 1})`) : 'CPU');
  const items: MenuItem[] = [
    {
      label: 'Rules',
      value: () => PARTY_RULES[o.rule]!.label,
      help: () => PARTY_RULES[o.rule]!.help,
      onLeft: () => (o.rule = (o.rule + PARTY_RULES.length - 1) % PARTY_RULES.length),
      onRight: () => (o.rule = (o.rule + 1) % PARTY_RULES.length),
    },
    {
      label: 'Ponies',
      value: () => (PARTY_RULES[o.rule]!.id === 'ffa' ? String(o.fighters) : '4'),
      disabled: () => PARTY_RULES[o.rule]!.id !== 'ffa',
      onLeft: () => (o.fighters = o.fighters === 3 ? 4 : 3),
      onRight: () => (o.fighters = o.fighters === 3 ? 4 : 3),
    },
    ...[1, 2, 3].map((i): MenuItem => ({
      label: `Player ${i + 1}`,
      value: () => (i < controllers() ? who(i) : '-'),
      disabled: () => i >= controllers(),
      onLeft: () => (o.humans[i] = !o.humans[i]),
      onRight: () => (o.humans[i] = !o.humans[i]),
      help: 'Human players 3 and 4 use gamepads 3 and 4 (assign pads in Settings > Controls).',
    })),
    {
      label: 'Choose Ponies',
      color: UI.accent,
      onConfirm: () => {
        const rules = PARTY_RULES[o.rule]!.id;
        const n = rules === 'ffa' ? o.fighters : 4;
        const ctrl = controllers();
        const sources: PlayerSource[] = Array.from({ length: ctrl }, (_, i) => (i === 0 || o.humans[i] ? { kind: 'local', device: i } : { kind: 'cpu', difficulty: diff }));
        // Tag teams: fighters 1+2 are team 1 (controller 0), 3+4 team 2 (controller 1).
        const ctrlOf = (slot: number) => (rules === 'tag' ? (slot < 2 ? 0 : 1) : slot);
        const labels = Array.from({ length: n }, (_, s) => {
          const team = rules === 'ffa' ? '' : `T${s < 2 ? 1 : 2} `;
          const src = sources[ctrlOf(s)]!;
          return team + (src.kind === 'cpu' ? 'CPU' : `P${ctrlOf(s) + 1}`);
        });
        launchPartySelect(app, rules, n, sources, labels);
      },
    },
  ];
  app.push(new MenuScene(app, { title: 'PARTY BATTLE', subtitle: '3-4 ponies, teams and tag', items, music: 'menu' }));
}

function launchPartySelect(app: App, rules: PartyRules, n: number, sources: PlayerSource[], labels: string[]): void {
  let css: CharacterSelectScene;
  const makeCss = (): CharacterSelectScene =>
    new CharacterSelectScene(app, {
      slots: n,
      controllers: Array.from({ length: n }, () => 0),
      simultaneous: false,
      slotLabels: labels,
      modeLabel: PARTY_RULES.find((r) => r.id === rules)!.label,
      onDone: (pick) => pickStage(pick),
      onCancel: () => app.pop(),
    });
  const reselect = () => {
    if (app.contains(css)) app.popTo((s) => s === css);
    css = makeCss();
    app.replace(css);
  };
  const flow = new FlowRunner(app, { home: reselect, reselect });
  const pickStage = (pick: PickResult) => {
    app.push(
      new StageSelectScene(
        app,
        (stageId) => {
          const gp = app.svc.settings.settings.gameplay;
          flow.run(
            app.modes.startVersus({
              characters: pick.characters,
              palettes: pick.palettes,
              stage: stageId,
              sources,
              rules,
              roundsToWin: gp.roundsToWin,
              roundSeconds: gp.roundSeconds,
              competitive: gp.competitive,
              seed: (Date.now() ^ 0x2545f491) & 0x7fffffff,
            }),
          );
        },
        () => app.pop(),
      ),
    );
  };
  css = makeCss();
  app.push(css);
}

function launchArcade(app: App): void {
  const ladders = [...app.svc.registry.arcadeLadders.values()];
  const items: MenuItem[] = ladders.map((l) => ({
    label: l.name,
    value: () => `${l.stages.length} fights`,
    help: () => `${l.description ?? ''} Clears: ${app.svc.economy.profile.arcade[l.id]?.clears ?? 0}`,
    onConfirm: () => {
      const css = new CharacterSelectScene(app, {
        slots: 1,
        controllers: [0],
        simultaneous: false,
        slotLabels: ['PLAYER'],
        modeLabel: `ARCADE: ${l.name.toUpperCase()}`,
        onDone: (pick) => {
          const flow = new FlowRunner(app, {
            home: () => {
              if (app.contains(css)) app.popTo((s) => s === css);
              app.pop();
            },
          });
          flow.run(app.modes.startArcade(l.id, pick.characters[0]!, pick.palettes[0]!));
        },
        onCancel: () => app.pop(),
      });
      app.push(css);
    },
  }));
  if (!items.length) items.push({ label: 'No arcade ladders installed', header: true });
  app.push(new MenuScene(app, { title: 'ARCADE', subtitle: 'arcade_ladders.json (+ add-on ladders)', items, music: 'menu' }));
}

function launchStory(app: App): void {
  const reg = app.svc.registry;
  const eco = app.svc.economy;
  let menu: MenuScene;
  const items = (): MenuItem[] => {
    const avail = new Set(app.modes.storyAvailable());
    const done = new Set(eco.profile.story.completed);
    return [...reg.storyChapters.values()].map((ch) => ({
      label: ch.title,
      color: done.has(ch.id) ? UI.good : avail.has(ch.id) ? UI.text : '#5a5478',
      value: () => (done.has(ch.id) ? 'CLEAR' : avail.has(ch.id) ? 'NEW' : 'LOCKED'),
      disabled: () => !avail.has(ch.id),
      help: () => (avail.has(ch.id) ? `${ch.fight ? `${reg.characters.get(ch.fight.player)?.name ?? ch.fight.player} vs ${reg.characters.get(ch.fight.opponent)?.name ?? ch.fight.opponent}` : 'Story scene'}` : `Requires: ${(ch.requires ?? []).join(', ')}`),
      onConfirm: () => {
        const flow = new FlowRunner(app, {
          home: () => {
            app.popTo((s) => s === menu);
            menu.refresh();
          },
        });
        try {
          flow.run(app.modes.startStory(ch.id));
        } catch (err) {
          app.toast({ kind: 'error', title: 'Chapter failed to load', detail: (err as Error).message.slice(0, 40) });
        }
      },
    }));
  };
  menu = new MenuScene(app, { title: 'STORY', subtitle: 'story_campaign.json (+ add-on chapters)', items, music: 'menu' });
  app.push(menu);
}

function launchNetTest(app: App): void {
  const o: NetOptions = { latency: 2, inputDelay: app.svc.settings.settings.input.inputDelay, p2Local: false };
  const items: MenuItem[] = [
    {
      label: 'Network Profile',
      value: () => LATENCY_PRESETS[o.latency]!.name,
      onLeft: () => (o.latency = (o.latency + LATENCY_PRESETS.length - 1) % LATENCY_PRESETS.length),
      onRight: () => (o.latency = (o.latency + 1) % LATENCY_PRESETS.length),
      help: 'Simulated one-way delay, jitter and packet loss between two in-process rollback peers.',
    },
    {
      label: 'Input Delay',
      value: () => `${o.inputDelay}f`,
      onLeft: () => (o.inputDelay = Math.max(0, o.inputDelay - 1)),
      onRight: () => (o.inputDelay = Math.min(4, o.inputDelay + 1)),
    },
    { label: 'Player 2', value: () => (o.p2Local ? 'LOCAL' : 'CPU'), onLeft: () => (o.p2Local = !o.p2Local), onRight: () => (o.p2Local = !o.p2Local) },
    { label: 'Start', onConfirm: () => launchVersus(app, 'netTest', { ...o }), color: UI.accent },
  ];
  app.push(
    new MenuScene(app, {
      title: 'ROLLBACK & LATENCY TEST',
      subtitle: 'Two full peers, live checksum comparison',
      items,
      music: 'menu',
      side: (g, x, y, w) => {
        const text = [
          'Peer A (you, shown) and peer B each run their own copy of the match and exchange only inputs over a simulated link.',
          'The overlay shows rollback depth, ping, stalls and confirmed checksums; a desync would be flagged immediately.',
          'Change the profile live from the pause menu. Real matches against other players are in ONLINE (same rollback code over WebRTC).',
        ];
        let yy = y;
        for (const p of text) {
          for (const l of wrapText(p, w)) {
            drawText(g, l, x, yy, { color: UI.dim });
            yy += 8;
          }
          yy += 4;
        }
      },
    }),
  );
}

export class MainMenuScene implements Scene {
  music: TrackId = 'menu';
  private readonly list: MenuList;
  private showcase: string[] = [];

  /** The title call plays once per session (on the first gesture if audio is still locked). */
  private static titleCalled = false;

  enter(): void {
    if (MainMenuScene.titleCalled) return;
    MainMenuScene.titleCalled = true;
    this.app.audio.say(LINES.title, { early: true });
  }

  constructor(private readonly app: App) {
    const eco = app.svc.economy;
    const giftsReady = () => eco.activeEvents().some((w) => w.holiday.gifts.some((g) => !eco.isGiftClaimed(w, g)));
    const items: MenuItem[] = [
      {
        label: 'VERSUS',
        help: 'Local battles: P1 vs P2, P1 vs CPU or CPU vs CPU.',
        onConfirm: () =>
          app.push(
            new MenuScene(app, {
              title: 'VERSUS',
              music: 'menu',
              items: [
                { label: 'P1 vs P2', onConfirm: () => launchVersus(app, 'pvp'), help: 'Both players pick at once with their own bindings (P2: arrows + numpad / pad 2).' },
                { label: 'P1 vs CPU', onConfirm: () => launchVersus(app, 'pvc') },
                { label: 'CPU vs CPU', onConfirm: () => launchVersus(app, 'cvc'), help: 'Watch mode. Great for testing new fighters.' },
                { label: 'Party Battle', onConfirm: () => launchParty(app), help: 'Free-for-all with 3-4 ponies, 2v2 team battles, or 2v2 tag battles. P3/P4 play on gamepads 3/4.' },
              ],
            }),
          ),
      },
      { label: 'ONLINE', onConfirm: () => app.push(new OnlineMenuScene(app)), help: 'Rooms for up to 8 players over LAN or the internet (rollback netcode).' },
      { label: 'TRAINING', onConfirm: () => launchVersus(app, 'training'), help: 'Dummy settings, frame data, input history, save/load state, F1 hitboxes.' },
      { label: 'ARCADE', onConfirm: () => launchArcade(app), help: 'Climb a ladder of CPU opponents for a clear reward.' },
      { label: 'STORY', onConfirm: () => launchStory(app), help: 'Branching chapters with dialogue and special fight rules.' },
      { label: 'REPLAYS', onConfirm: () => app.push(new ReplaysScene(app)), help: 'Watch saved matches (bit-exact input replays).' },
      // Netcode test bench: developer mode only (see devMode.ts).
      ...(developerMode() ? [{ label: 'DEV TOOLS', color: UI.accent, value: () => `${app.svc.economy.balance.toLocaleString('en-US')} B`, onConfirm: () => app.push(devToolsScene(app)), help: 'Give yourself any amount of bits and unlock everything for testing.' }] : []),
      ...(developerMode() ? [{ label: 'ROLLBACK TEST', onConfirm: () => launchNetTest(app), help: 'Simulated latency / jitter / packet loss with two rollback peers.' }] : []),
      { label: 'EVENTS & GIFTS', value: () => (giftsReady() ? 'GIFT!' : ''), onConfirm: () => app.push(new EventsScene(app)), help: 'Holiday calendar and claimable gifts.' },
      { label: 'ACHIEVEMENTS', onConfirm: () => app.push(new AchievementsScene(app)) },
      { label: 'ADD-ONS', onConfirm: () => app.push(new AddonsScene(app)), help: 'Manage content from your add-ons folder.' },
      { label: 'SETTINGS', value: () => app.updates.badge(), onConfirm: () => app.push(app.makeSettings()), help: () => (app.updates.badge() ? `${app.updates.help()} (Settings > Data)` : 'Graphics presets, device optimization, audio, controls, updates.') },
    ];
    if (app.svc.info.kind === 'electron') items.push({ label: 'QUIT', onConfirm: () => app.svc.host.quit(), color: UI.bad });
    this.list = new MenuList(items, 24, 70, 140, 12, app.menuSounds, 10);
    this.showcase = [...app.svc.registry.characters.values()].filter((c) => eco.isCharacterUnlocked(c.id)).map((c) => c.id);
  }

  resume(): void {
    const eco = this.app.svc.economy;
    this.showcase = [...this.app.svc.registry.characters.values()].filter((c) => eco.isCharacterUnlocked(c.id)).map((c) => c.id);
  }

  update(): void {
    for (const { action } of this.app.actions) this.list.handle(action);
    this.list.pointer(this.app.input.pointer);
  }

  draw(g: CanvasRenderingContext2D): void {
    const t = this.app.time;
    const svc = this.app.svc;
    const eco = svc.economy;
    const events = eco.activeEvents();
    const ev = events[0]?.holiday;
    backdrop(g, t, ev ? ev.banner.color + '55' : '#2a1f5c');
    // Logo
    const bob = Math.round(Math.sin(t * 2) * 2);
    drawLogo(g, 24, 12 + bob, t);
    drawText(g, `v${svc.info.appVersion.replace(/-web$/, '')}${devBuild() ? ' DEV' : ''}`, 168, 46 + bob, { color: devBuild() ? UI.accent : UI.dim });

    panel(g, 18, 66, 152, 12 * 10 + 8);
    this.list.draw(g, t);

    // Showcase fighters
    const ids = this.showcase;
    if (ids.length) {
      const i = Math.floor(t / 4) % ids.length;
      const c = svc.registry.characters.get(ids[i]!)!;
      const c2 = svc.registry.characters.get(ids[(i + 1) % ids.length]!)!;
      const f = Math.floor(t * 3) % 2 ? 'idle1' : 'idle0';
      g.fillStyle = 'rgba(0,0,0,0.35)';
      g.fillRect(200, 172, 160, 3);
      this.app.sprites.drawAt(g, c, f, { kind: 'palette', id: c.palettes[0]!.id }, 236, 170, 3, { sheetScale: 2 });
      this.app.sprites.drawAt(g, c2, f, { kind: 'palette', id: c2.palettes[0]!.id }, 330, 170, 3, { sheetScale: 2, flip: true });
      drawText(g, `${c.name} vs ${c2.name}`, 280, 178, { color: UI.dim, align: 'center' });
    }

    // Holiday banner + wallet
    if (ev) {
      g.fillStyle = 'rgba(0,0,0,0.6)';
      g.fillRect(180, 14, VW - 184, 24);
      drawText(g, ev.banner.text, 280, 18, { color: ev.banner.color, align: 'center' });
      const m = ev.modifiers?.currencyMultiplier;
      drawText(g, m && m !== 1 ? `${eco.currencyName} x${m}!` : events.length > 1 ? `+${events.length - 1} more event` : 'Event active', 280, 28, { color: '#ffe066', align: 'center' });
    }
    drawText(g, `${eco.balance} ${eco.currencyName}`, VW - 6, 44, { color: '#ffe066', align: 'right' });
    if (eco.clock.overridden) drawText(g, `DATE ${eco.clock.todayKey()}`, VW - 6, 54, { color: UI.info, align: 'right' });
    if (eco.sandboxUnlockAll) drawText(g, 'SANDBOX', VW - 6, 62, { color: UI.good, align: 'right' });

    const help = this.list.helpText();
    if (help) drawText(g, help, VW / 2, VH - 22, { color: UI.info, align: 'center' });
    hint(g, 'Unofficial fan game, not affiliated with Hasbro   F1 debug');
  }
}

const RAINBOW = ['#ff5a5a', '#ff9a3a', '#ffe14a', '#6ad05a', '#4aa8ff', '#a070ff'];

/** "MY LITTLE BEATDOWN" with rainbow letters, a heart and twinkling sparkles. */
function drawLogo(g: CanvasRenderingContext2D, x: number, y: number, t: number): void {
  drawText(g, 'MY LITTLE', x + 1, y + 3, { color: '#3a1a5a', scale: 2 });
  drawText(g, 'MY LITTLE', x, y + 2, { color: '#ffd0f0', scale: 2 });
  const word = 'BEATDOWN';
  let cx = x;
  for (let i = 0; i < word.length; i++) {
    const ch = word[i]!;
    const wob = Math.round(Math.sin(t * 4 + i * 0.7));
    drawText(g, ch, cx + 1, y + 19 + wob, { color: '#2a1040', scale: 3 });
    drawText(g, ch, cx, y + 18 + wob, { color: RAINBOW[i % RAINBOW.length]!, scale: 3 });
    cx += textWidth(ch, 3) + 3;
  }
  // Heart over the title (a little cutie mark).
  const hx = x + 128;
  const hy = y + 4;
  g.fillStyle = '#ff5fa8';
  g.fillRect(hx, hy, 3, 2);
  g.fillRect(hx + 4, hy, 3, 2);
  g.fillRect(hx - 1, hy + 1, 9, 3);
  g.fillRect(hx, hy + 4, 7, 1);
  g.fillRect(hx + 1, hy + 5, 5, 1);
  g.fillRect(hx + 2, hy + 6, 3, 1);
  g.fillRect(hx + 3, hy + 7, 1, 1);
  g.fillStyle = '#ffd0e8';
  g.fillRect(hx + 1, hy + 1, 1, 1);
  // Twinkles
  for (let i = 0; i < 3; i++) {
    const ph = (t * 1.5 + i * 0.33) % 1;
    if (ph > 0.6) continue;
    const sx = x + 18 + i * 52;
    const sy = y + 14 + ((i * 7) % 10);
    g.fillStyle = '#fff6b0';
    g.fillRect(sx - 1, sy, 3, 1);
    g.fillRect(sx, sy - 1, 1, 3);
  }
  g.fillStyle = UI.select;
  g.fillRect(x, y + 42, 140, 1);
  drawText(g, 'A FAN-MADE PONY FIGHTER', x, y + 45, { color: UI.dim });
}
