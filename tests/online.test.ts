import { afterEach, describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION, type ClientCompat, type ServerMessage } from '../shared/net-protocol';
import { LobbyServer, type ServerSocket } from '../server/lobbyServer';
import { startLobbyServer, type RunningServer } from '../server/wsServer';
import { CpuController } from '../src/engine/ai/cpu';
import { HookRegistry } from '../src/engine/addons/hooks';
import { OnlineDriver, SpectatorDriver } from '../src/engine/modes/onlineDrivers';
import { createMatchContext } from '../src/engine/modes/matchFactory';
import { worldHex } from '../src/engine/modes/matchDriver';
import { computeCompat } from '../src/engine/net/compat';
import { OnlineService } from '../src/engine/net/onlineService';
import { RollbackSession } from '../src/engine/net/rollback';
import { HybridTransport, RelayTransport, isNetMessage, parseIceServers } from '../src/engine/net/rtcLink';
import { normalizeServerUrl, type SocketLike } from '../src/engine/net/signalingClient';
import { SimulatedLink } from '../src/engine/net/transport';
import { createWorld } from '../src/engine/sim/simulate';
import { PHASE } from '../src/engine/sim/types';
import { loadRegistry, makeCtx } from './helpers';

const COMPAT: ClientCompat = { engineVersion: '0.1.0', contentHash: 'abcd1234', simAddons: '' };

/** In-memory socket pair for driving LobbyServer directly. */
function fakeClient(server: LobbyServer) {
  const inbox: ServerMessage[] = [];
  let closed = false;
  const sock: ServerSocket = {
    send: (t) => inbox.push(JSON.parse(t) as ServerMessage),
    close: () => {
      closed = true;
    },
  };
  const h = server.connect(sock);
  const c = {
    inbox,
    get closed() {
      return closed;
    },
    send: (m: object) => h.message(JSON.stringify(m)),
    close: () => h.close(),
    last: <T extends ServerMessage['t']>(t: T) => [...inbox].reverse().find((m) => m.t === t) as Extract<ServerMessage, { t: T }> | undefined,
    all: <T extends ServerMessage['t']>(t: T) => inbox.filter((m) => m.t === t) as Array<Extract<ServerMessage, { t: T }>>,
    id: '',
  };
  return c;
}

function hello(server: LobbyServer, name: string, compat = COMPAT) {
  const c = fakeClient(server);
  c.send({ t: 'hello', protocol: PROTOCOL_VERSION, name, compat });
  c.id = c.last('welcome')!.id;
  return c;
}

describe('lobby server', () => {
  it('rooms: create, list, join, ready -> match start with seed and stage', () => {
    let now = 0;
    const server = new LobbyServer({ now: () => now, random: () => 0.42 });
    const a = hello(server, 'Alice');
    const b = hello(server, 'Bob');
    a.send({ t: 'createRoom', settings: { name: 'Arena', maxPlayers: 4 }, stagePool: ['ember_foundry', 'training_grid'] });
    const code = a.last('room')!.state.code;
    expect(code).toMatch(/^[A-Z2-9]{6}$/);
    b.send({ t: 'listRooms' });
    const listed = b.last('rooms')!.rooms;
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ name: 'Arena', members: 1, maxPlayers: 4, compatible: true });
    b.send({ t: 'joinRoom', code: code.toLowerCase(), password: null, spectate: false });
    const st = b.last('room')!.state;
    expect(st.members.map((m) => m.name)).toEqual(['Alice', 'Bob']);
    expect(st.active).toEqual([a.id, b.id]);
    a.send({ t: 'select', character: 'ember', palette: 'default' });
    b.send({ t: 'select', character: 'zephyr', palette: 'default' });
    a.send({ t: 'ready', ready: true });
    expect(a.last('matchStart')).toBeUndefined();
    b.send({ t: 'ready', ready: true });
    const ms = a.last('matchStart')!;
    expect(ms.slot).toBe(0);
    expect(b.last('matchStart')!.slot).toBe(1);
    expect(ms.match).toMatchObject({ characters: ['ember', 'zephyr'], names: ['Alice', 'Bob'], phase: 'connecting' });
    expect(['ember_foundry', 'training_grid']).toContain(ms.match.stage);
    // Go only after both peers report a working link.
    a.send({ t: 'peerReady', matchId: ms.match.matchId, link: 'relay' });
    expect(a.last('matchGo')).toBeUndefined();
    b.send({ t: 'peerReady', matchId: ms.match.matchId, link: 'rtc' });
    expect(a.last('matchGo')!.matchId).toBe(ms.match.matchId);
    expect(b.last('matchGo')).toBeDefined();
  });

  const startPair = (opts: { rotation?: 'winnerStays' | 'loserStays' } = {}) => {
    let now = 0;
    const server = new LobbyServer({ now: () => now });
    const a = hello(server, 'A');
    const b = hello(server, 'B');
    const c = hello(server, 'C');
    a.send({ t: 'createRoom', settings: { rotation: opts.rotation ?? 'winnerStays' }, stagePool: ['ember_foundry'] });
    const code = a.last('room')!.state.code;
    b.send({ t: 'joinRoom', code, password: null, spectate: false });
    c.send({ t: 'joinRoom', code, password: null, spectate: false });
    for (const x of [a, b, c]) x.send({ t: 'select', character: 'ember', palette: 'default' });
    a.send({ t: 'ready', ready: true });
    b.send({ t: 'ready', ready: true });
    const matchId = a.last('matchStart')!.match.matchId;
    a.send({ t: 'peerReady', matchId, link: 'rtc' });
    b.send({ t: 'peerReady', matchId, link: 'rtc' });
    return { server, a, b, c, code, matchId, advance: (ms: number) => ((now += ms), server.tick()) };
  };

  it('agreeing results apply the rotation rule (winner stays, loser to the back of the line)', () => {
    const { a, b, c, matchId } = startPair();
    expect(c.last('matchStart')!.slot).toBe(-1);
    a.send({ t: 'matchResult', matchId, winnerSlot: 0, checksum: 'deadbeef', frame: 4000, reason: 'ko' });
    expect(a.last('matchEnd')).toBeUndefined();
    b.send({ t: 'matchResult', matchId, winnerSlot: 0, checksum: 'deadbeef', frame: 4000, reason: 'ko' });
    expect(c.last('matchEnd')).toMatchObject({ winner: a.id, reason: 'ko' });
    const st = c.last('room')!.state;
    expect(st.active).toEqual([a.id, c.id]);
    expect(st.queue).toEqual([b.id]);
    expect(st.members.find((m) => m.id === a.id)!.wins).toBe(1);
    expect(st.history[0]).toMatchObject({ winner: 'A', reason: 'ko' });
  });

  it('disagreeing checksums are a desync: no contest, nobody rotates', () => {
    const { a, b, c, matchId } = startPair();
    a.send({ t: 'matchResult', matchId, winnerSlot: 0, checksum: '11111111', frame: 4000, reason: 'ko' });
    b.send({ t: 'matchResult', matchId, winnerSlot: 0, checksum: '22222222', frame: 4000, reason: 'ko' });
    expect(c.last('matchEnd')).toMatchObject({ winner: null, reason: 'desync' });
    expect(c.last('room')!.state.active).toEqual([a.id, b.id]);
  });

  it('forfeit and mid-match disconnects award the opponent', () => {
    const f = startPair();
    // Claimed winnerSlot is ignored: a forfeit always hands the win to the other fighter.
    f.b.send({ t: 'matchResult', matchId: f.matchId, winnerSlot: 1, checksum: '', frame: 100, reason: 'forfeit' });
    expect(f.a.last('matchEnd')).toMatchObject({ winner: f.a.id, reason: 'forfeit' });

    // A "disconnect" claim against a player who is still connected is no contest.
    const g = startPair();
    g.a.send({ t: 'matchResult', matchId: g.matchId, winnerSlot: 0, checksum: '', frame: 100, reason: 'disconnect' });
    // B keeps answering the server's pings like a live client.
    for (let i = 0; i < 3; i++) {
      g.advance(3000);
      g.b.send({ t: 'pong', at: 0 });
    }
    g.advance(10);
    expect(g.c.last('matchEnd')).toMatchObject({ winner: null, reason: 'aborted' });

    const d = startPair();
    d.b.close();
    expect(d.a.last('matchEnd')).toMatchObject({ winner: d.a.id, reason: 'disconnect' });
    const st = d.a.last('room')!.state;
    expect(st.members.map((m) => m.name)).toEqual(['A', 'C']);
    expect(st.active).toEqual([d.a.id, d.c.id]);
  });

  it('a lone result is accepted after the timeout; unconnected matches are cancelled', () => {
    const f = startPair();
    f.a.send({ t: 'matchResult', matchId: f.matchId, winnerSlot: 1, checksum: 'x', frame: 9, reason: 'ko' });
    f.advance(9000);
    expect(f.c.last('matchEnd')).toMatchObject({ winner: f.b.id, reason: 'ko' });

    let now = 0;
    const server = new LobbyServer({ now: () => now });
    const a = hello(server, 'A');
    const b = hello(server, 'B');
    a.send({ t: 'createRoom', settings: {}, stagePool: ['ember_foundry'] });
    b.send({ t: 'joinRoom', code: a.last('room')!.state.code, password: null, spectate: false });
    for (const x of [a, b]) x.send({ t: 'select', character: 'ember', palette: 'default' });
    for (const x of [a, b]) x.send({ t: 'ready', ready: true });
    now = 20000;
    server.tick();
    expect(a.last('matchEnd')).toMatchObject({ reason: 'aborted' });
    expect(a.last('room')!.state.members.every((m) => !m.ready)).toBe(true);
  });

  it('spectators receive the confirmed input stream (deduplicated from both fighters), late joiners get the backlog', () => {
    const { server, a, b, c, code, matchId } = startPair();
    a.send({ t: 'spec', matchId, start: 1, inputs: [1, 2, 3, 4] });
    b.send({ t: 'spec', matchId, start: 1, inputs: [1, 2, 3, 4, 5, 6] });
    a.send({ t: 'spec', matchId, start: 3, inputs: [5, 6, 7, 8] });
    const got = c.all('spec');
    expect(got.map((s) => [s.start, s.inputs])).toEqual([
      [1, [1, 2, 3, 4]],
      [3, [5, 6]],
      [4, [7, 8]],
    ]);
    expect(a.all('spec')).toHaveLength(0);
    const late = hello(server, 'Late');
    late.send({ t: 'joinRoom', code, password: null, spectate: true });
    expect(late.last('matchStart')!.slot).toBe(-1);
    expect(late.last('spec')).toMatchObject({ start: 1, inputs: [1, 2, 3, 4, 5, 6, 7, 8] });
  });

  it('enforces compatibility, passwords, host rights, chat limits and hands over the host', () => {
    const server = new LobbyServer();
    const a = hello(server, 'A');
    a.send({ t: 'createRoom', settings: { password: 'pw', visibility: 'private' }, stagePool: ['ember_foundry'] });
    const code = a.last('room')!.state.code;
    expect(a.last('room')!.state.settings.hasPassword).toBe(true);
    expect(JSON.stringify(a.last('room'))).not.toContain('"pw"');
    const odd = hello(server, 'Odd', { ...COMPAT, simAddons: 'frost' });
    odd.send({ t: 'listRooms' });
    expect(odd.last('rooms')!.rooms).toHaveLength(0); // private
    odd.send({ t: 'joinRoom', code, password: 'pw', spectate: false });
    expect(odd.last('error')!.code).toBe('incompatible');
    const b = hello(server, 'B<script>');
    b.send({ t: 'joinRoom', code, password: 'nope', spectate: false });
    expect(b.last('error')!.code).toBe('password');
    b.send({ t: 'joinRoom', code, password: 'pw', spectate: false });
    expect(b.last('room')!.state.members[1]!.name).toBe('B<script>'.slice(0, 16));
    b.send({ t: 'updateRoom', settings: { maxPlayers: 2 } });
    expect(b.last('error')!.code).toBe('not_host');
    for (let i = 0; i < 6; i++) b.send({ t: 'chat', text: `hi ${i}` });
    expect(a.all('chat').filter((m) => m.from === b.id)).toHaveLength(5);
    expect(b.last('error')!.code).toBe('rate_limited');
    a.send({ t: 'leaveRoom' });
    expect(b.last('room')!.state.hostId).toBe(b.id);
    const nohello = fakeClient(server);
    nohello.send({ t: 'listRooms' });
    expect(nohello.last('error')!.code).toBe('protocol');
  });
});

describe('transports and time sync', () => {
  it('validates network packets and parses ICE server entries', () => {
    expect(isNetMessage({ t: 'input', player: 1, start: 5, inputs: [1, 2], ack: 3, frame: 9, ahead: 0 })).toBe(true);
    expect(isNetMessage({ t: 'input', player: 1, start: 5, inputs: ['x'], ack: 3 })).toBe(false);
    expect(isNetMessage({ t: 'evil' })).toBe(false);
    expect(parseIceServers(['stun:stun.example.org:3478', 'turn:t.example.org:3478|me|secret', 'http://nope'])).toEqual([
      { urls: 'stun:stun.example.org:3478' },
      { urls: 'turn:t.example.org:3478', username: 'me', credential: 'secret' },
    ]);
    expect(normalizeServerUrl('192.168.1.5', 7380)).toBe('ws://192.168.1.5:7380');
    expect(normalizeServerUrl('wss://beatdown.example.org', 7380)).toBe('wss://beatdown.example.org');
    expect(normalizeServerUrl('http://localhost:9000/', 7380)).toBe('ws://localhost:9000');
  });

  it('hybrid transport sends over the relay until P2P opens, and receives from both', () => {
    const sent: unknown[] = [];
    const relay = new RelayTransport((m) => sent.push(m));
    const rtcSent: unknown[] = [];
    const rtc = { open: false, failed: false, start: async () => {}, handleSignal: async () => {}, send: (m: unknown) => rtcSent.push(m), receive: () => [{ t: 'ping' as const, id: 1, sent: 1 }], close: () => {} };
    const h = new HybridTransport(rtc, relay, true);
    h.send({ t: 'ping', id: 1, sent: 0 });
    expect(h.kind).toBe('relay');
    rtc.open = true;
    h.send({ t: 'ping', id: 2, sent: 0 });
    expect(h.kind).toBe('rtc');
    expect([sent.length, rtcSent.length]).toEqual([1, 1]);
    relay.push({ t: 'pong', id: 1, sent: 1 });
    relay.push({ t: 'garbage' });
    expect(h.receive().map((m) => m.t)).toEqual(['ping', 'pong']);
  });

  it('time sync pulls a peer that started early back in step', async () => {
    const reg = await loadRegistry();
    let now = 0;
    const link = new SimulatedLink({ delayMs: 40, jitterMs: 5, lossPercent: 0 }, () => now);
    const ctx = makeCtx(reg, ['ember', 'zephyr']);
    const a = new RollbackSession(ctx, createWorld(ctx), 0, link.endpoint(0), 2, undefined, () => now);
    const b = new RollbackSession(ctx, createWorld(ctx), 1, link.endpoint(1), 2, undefined, () => now);
    // A starts 0.5 s before B (e.g. its "go" arrived earlier).
    for (let i = 0; i < 30; i++) {
      now += 1000 / 60;
      a.advance(0);
    }
    for (let i = 0; i < 1500; i++) {
      now += 1000 / 60;
      a.advance(i % 40 < 6 ? 16 : 0);
      b.advance(i % 50 < 8 ? 8 : 0);
    }
    expect(a.stats.syncWaits).toBeGreaterThan(0);
    expect(Math.abs(a.world.frame - b.world.frame)).toBeLessThanOrEqual(3);
    expect(a.stats.desyncFrame).toBe(-1);
    expect(b.stats.desyncFrame).toBe(-1);
  });
});

describe('online end to end (real WebSocket server, relay transport)', () => {
  let server: RunningServer | null = null;
  afterEach(async () => {
    await server?.close();
    server = null;
  });

  it('two fighters play a full match through the server; a spectator reproduces it; rotation applies', async () => {
    const reg = await loadRegistry();
    const hooks = new HookRegistry();
    const compat = computeCompat(reg, hooks);
    server = await startLobbyServer({ port: 0, host: '127.0.0.1', name: 'Test Server' });
    const url = `ws://127.0.0.1:${server.port}`;
    const mk = () => new OnlineService({ compat, rtcFactory: null, allowRelay: () => true, socketFactory: (u) => new WebSocket(u) as unknown as SocketLike });
    const [sa, sb, sc] = [mk(), mk(), mk()];
    const pause = () => new Promise((r) => setTimeout(r, 2));
    const until = async (cond: () => boolean, what: string, ms = 5000) => {
      const end = Date.now() + ms;
      while (!cond()) {
        if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
        await pause();
      }
    };

    await sa.connect(url, 'Alice');
    await sb.connect(url, 'Bob');
    await sc.connect(url, 'Cam');
    expect(sa.client.serverName).toBe('Test Server');
    sa.createRoom({ name: 'E2E', roundsToWin: 1, roundSeconds: 30, spectatorDelayFrames: 0, stage: 'training_grid' }, [...reg.stages.keys()]);
    await until(() => !!sa.room, 'room');
    const code = sa.room!.code;
    sb.listRooms();
    await until(() => sb.rooms.some((r) => r.code === code), 'room list');
    sb.joinRoom(code, null);
    sc.joinRoom(code, null, true);
    await until(() => sa.room?.members.length === 3, 'members');
    sa.select('ember', 'default');
    sb.select('boulder', 'default');
    await until(() => sa.room!.members.filter((m) => m.character).length === 2, 'selections');
    sa.setReady(true);
    sb.setReady(true);
    await until(() => !!sa.match && !!sb.match && !!sc.match, 'match start');
    const info = sa.match!.info;
    expect(sc.match!.slot).toBe(-1);

    const ctxFor = () => createMatchContext(reg, hooks, { characters: info.characters, palettes: info.palettes, stage: info.stage, seed: info.seed, roundsToWin: info.roundsToWin, roundSeconds: info.roundSeconds, competitive: info.competitive });
    const fighters = [sa, sb].map((s) => {
      const m = s.match!;
      m.claimed = true;
      const ctx = ctxFor();
      return {
        s,
        cpu: new CpuController(m.slot, 7, info.seed + m.slot),
        d: new OnlineDriver(ctx, m.slot, m.transport!, 1, 'ONLINE', null, '0.1.0', () => !!s.match?.go, (st, inp) => s.uploadSpec(st, inp)),
      };
    });
    const spec = new SpectatorDriver(ctxFor(), 0, 'SPECTATE');

    let guard = 0;
    while (!(fighters.every((f) => f.d.finished()) && spec.finished())) {
      if (guard++ > 200000) throw new Error('match did not finish');
      for (const s of [sa, sb, sc]) s.update();
      for (const f of fighters) {
        const input = f.d.started ? f.cpu.update(f.d.ctx, f.d.world) : 0;
        f.d.tick([input, 0]);
      }
      for (const q of sc.match!.specQueue.splice(0)) spec.feed(q.start, q.inputs);
      spec.tick();
      if (guard % 4 === 0) await pause();
    }
    const [fa, fb] = fighters as [(typeof fighters)[0], (typeof fighters)[0]];
    expect(fa.d.world.phase).toBe(PHASE.MATCH_END);
    expect(fa.d.session.stats.desyncFrame).toBe(-1);
    expect(fa.d.finalChecksum()).toBe(fb.d.finalChecksum());
    expect(worldHex(spec.world)).toBe(fa.d.finalChecksum());
    expect(fa.d.session.stats.checksumsCompared).toBeGreaterThan(5);

    for (const f of fighters) f.s.reportResult(f.d.winnerSlot(), f.d.finalChecksum(), f.d.world.frame, 'ko');
    await until(() => !!sc.match?.end, 'match end');
    expect(sc.match!.end!.reason).toBe('ko');
    await until(() => (sa.room?.history.length ?? 0) === 1 && !sa.room!.match, 'history');
    const winnerSlot = fa.d.winnerSlot();
    const st = sa.room!;
    if (winnerSlot >= 0) {
      const winnerId = info.fighters[winnerSlot]!;
      expect(st.members.find((m) => m.id === winnerId)!.wins).toBe(1);
      expect(st.active).toContain(winnerId);
    }
    expect(st.history[0]!.reason).toBe('ko');

    for (const s of [sa, sb, sc]) s.disconnect();
  }, 60000);
});
