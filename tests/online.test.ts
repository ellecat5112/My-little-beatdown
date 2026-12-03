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
    a.send({ t: 'createRoom', settings: { name: 'Arena', maxPlayers: 4 }, stagePool: ['ponyville', 'training_grid'] });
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
    a.send({ t: 'select', character: 'twilight', palette: 'default' });
    b.send({ t: 'select', character: 'dash', palette: 'default' });
    a.send({ t: 'ready', ready: true });
    expect(a.last('matchStart')).toBeUndefined();
    b.send({ t: 'ready', ready: true });
    const ms = a.last('matchStart')!;
    expect(ms.slot).toBe(0);
    expect(b.last('matchStart')!.slot).toBe(1);
    expect(ms.match).toMatchObject({ characters: ['twilight', 'dash'], names: ['Alice', 'Bob'], phase: 'connecting' });
    expect(['ponyville', 'training_grid']).toContain(ms.match.stage);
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
    a.send({ t: 'createRoom', settings: { rotation: opts.rotation ?? 'winnerStays' }, stagePool: ['ponyville'] });
    const code = a.last('room')!.state.code;
    b.send({ t: 'joinRoom', code, password: null, spectate: false });
    c.send({ t: 'joinRoom', code, password: null, spectate: false });
    for (const x of [a, b, c]) x.send({ t: 'select', character: 'twilight', palette: 'default' });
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
    a.send({ t: 'matchResult', matchId, winnerTeam: 0, checksum: 'deadbeef', frame: 4000, reason: 'ko' });
    expect(a.last('matchEnd')).toBeUndefined();
    b.send({ t: 'matchResult', matchId, winnerTeam: 0, checksum: 'deadbeef', frame: 4000, reason: 'ko' });
    expect(c.last('matchEnd')).toMatchObject({ winner: a.id, reason: 'ko' });
    const st = c.last('room')!.state;
    expect(st.active).toEqual([a.id, c.id]);
    expect(st.queue).toEqual([b.id]);
    expect(st.members.find((m) => m.id === a.id)!.wins).toBe(1);
    expect(st.history[0]).toMatchObject({ winner: 'A', reason: 'ko' });
  });

  it('disagreeing checksums are a desync: no contest, nobody rotates', () => {
    const { a, b, c, matchId } = startPair();
    a.send({ t: 'matchResult', matchId, winnerTeam: 0, checksum: '11111111', frame: 4000, reason: 'ko' });
    b.send({ t: 'matchResult', matchId, winnerTeam: 0, checksum: '22222222', frame: 4000, reason: 'ko' });
    expect(c.last('matchEnd')).toMatchObject({ winner: null, reason: 'desync' });
    expect(c.last('room')!.state.active).toEqual([a.id, b.id]);
  });

  it('forfeit and mid-match disconnects award the opponent', () => {
    const f = startPair();
    // Claimed winnerSlot is ignored: a forfeit always hands the win to the other fighter.
    f.b.send({ t: 'matchResult', matchId: f.matchId, winnerTeam: 1, checksum: '', frame: 100, reason: 'forfeit' });
    expect(f.a.last('matchEnd')).toMatchObject({ winner: f.a.id, reason: 'forfeit' });

    // A "disconnect" claim against a player who is still connected is no contest.
    const g = startPair();
    g.a.send({ t: 'matchResult', matchId: g.matchId, winnerTeam: 0, checksum: '', frame: 100, reason: 'disconnect' });
    // B keeps answering the server's pings like a live client.
    for (let i = 0; i < 3; i++) {
      g.advance(3000);
      g.b.send({ t: 'pong', at: 0 });
    }
    g.advance(10);
    expect(g.c.last('matchEnd')).toMatchObject({ winner: null, reason: 'aborted' });

    // A dropped connection gets a grace period; the seat is lost after it.
    const d = startPair();
    d.b.close();
    expect(d.a.last('matchEnd')).toBeUndefined();
    expect(d.a.last('peerAway')).toMatchObject({ slot: 1, away: true });
    expect(d.a.last('room')!.state.members.find((m) => m.id === d.b.id)!.away).toBe(true);
    d.advance(21000);
    expect(d.a.last('matchEnd')).toMatchObject({ winner: d.a.id, reason: 'disconnect' });
    const st = d.a.last('room')!.state;
    expect(st.members.map((m) => m.name)).toEqual(['A', 'C']);
    expect(st.active).toEqual([d.a.id, d.c.id]);
  });

  it('a fighter that reconnects within the grace period gets the match back', () => {
    const f = startPair();
    const token = f.b.last('welcome')!.resume;
    // Some confirmed frames reached the server before the drop.
    f.a.send({ t: 'spec', matchId: f.matchId, start: 1, inputs: [1, 2, 3, 4] });
    f.b.close();
    f.advance(5000);
    const b2 = fakeClient(f.server);
    b2.send({ t: 'hello', protocol: PROTOCOL_VERSION, name: 'B', compat: COMPAT, resume: token });
    const w = b2.last('welcome')!;
    expect(w).toMatchObject({ id: f.b.id, resumed: true });
    expect(w.resume).not.toBe(token);
    // The server asks A for B's inputs beyond the log (frame 3 on).
    expect(f.a.last('collect')).toMatchObject({ slot: 1, start: 3 });
    expect(b2.last('matchResume')).toBeUndefined();
    f.a.send({ t: 'known', matchId: f.matchId, slot: 1, start: 3, inputs: [9, 9, 8] });
    expect(b2.last('matchResume')).toMatchObject({ slot: 1, log: [1, 2, 3, 4], own: { start: 3, inputs: [9, 9, 8] } });
    expect(f.a.last('peerAway')).toMatchObject({ slot: 1, away: false });
    // The seat is live again: no forfeit after the old grace window.
    f.advance(30000);
    b2.send({ t: 'pong', at: 0 });
    expect(f.a.last('matchEnd')).toBeUndefined();
    // A stale token does nothing special.
    const x = fakeClient(f.server);
    x.send({ t: 'hello', protocol: PROTOCOL_VERSION, name: 'X', compat: COMPAT, resume: token });
    expect(x.last('welcome')!.resumed).toBe(false);
  });

  const startRing = (n: 3 | 4, ringRules: 'ffa' | 'teams' | 'tag' = 'ffa') => {
    let now = 0;
    const server = new LobbyServer({ now: () => now });
    const cs = ['A', 'B', 'C', 'D', 'E'].slice(0, n + 1).map((name) => hello(server, name));
    cs[0]!.send({ t: 'createRoom', settings: { ringSize: n, ringRules }, stagePool: ['ponyville'] });
    const code = cs[0]!.last('room')!.state.code;
    for (const c of cs.slice(1)) c.send({ t: 'joinRoom', code, password: null, spectate: false });
    for (const c of cs) c.send({ t: 'select', character: 'twilight', palette: 'default' });
    for (const c of cs.slice(0, n)) c.send({ t: 'ready', ready: true });
    const info = cs[0]!.last('matchStart')!.match;
    for (const c of cs.slice(0, n)) c.send({ t: 'peerReady', matchId: info.matchId, link: 'rtc' });
    return { server, cs, info, advance: (ms: number) => ((now += ms), server.tick()) };
  };

  it('3-4 fighter rings: rules and teams, mesh signaling between every pair', () => {
    const r = startRing(4, 'teams');
    expect(r.info.fighters).toHaveLength(4);
    expect(r.info).toMatchObject({ rules: 'teams', teams: [0, 0, 1, 1] });
    expect(r.cs[3]!.last('matchStart')!.slot).toBe(3);
    expect(r.cs[4]!.last('matchStart')!.slot).toBe(-1);
    // Signals go to the addressed fighter, tagged with the sender's slot.
    r.cs[2]!.send({ t: 'signal', matchId: r.info.matchId, to: 0, data: { hi: 1 } });
    expect(r.cs[0]!.last('signal')).toMatchObject({ from: 2, data: { hi: 1 } });
    expect(r.cs[1]!.last('signal')).toBeUndefined();
    r.cs[1]!.send({ t: 'relay', matchId: r.info.matchId, to: 3, data: { t: 'ping', id: 1, sent: 0 } });
    expect(r.cs[3]!.last('relay')).toMatchObject({ from: 1 });
    // Everyone agrees team 2 won: both of its members get the win.
    for (const c of r.cs.slice(0, 4)) c.send({ t: 'matchResult', matchId: r.info.matchId, winnerTeam: 1, checksum: 'abc', frame: 99, reason: 'ko' });
    const end = r.cs[4]!.last('matchEnd')!;
    expect(end).toMatchObject({ reason: 'ko' });
    expect(end.winners).toEqual([r.cs[2]!.id, r.cs[3]!.id]);
    expect(r.cs[4]!.last('room')!.state.history[0]!.winner).toBe('C & D');
    expect(startRing(3).info.rules).toBe('ffa');
    expect(startRing(4, 'tag').info).toMatchObject({ rules: 'tag', teams: [0, 0, 1, 1] });
  });

  it('a fighter leaving a 3-fighter ring is dropped and the others play on', () => {
    const r = startRing(3);
    const [a, b, c] = r.cs as [ReturnType<typeof hello>, ReturnType<typeof hello>, ReturnType<typeof hello>];
    a.send({ t: 'spec', matchId: r.info.matchId, start: 1, inputs: [5, 6, 7] });
    // B forfeits: no match end, the server collects B's last inputs from A and C.
    b.send({ t: 'matchResult', matchId: r.info.matchId, winnerTeam: 0, checksum: '', frame: 10, reason: 'forfeit' });
    expect(a.last('matchEnd')).toBeUndefined();
    expect(a.last('collect')).toMatchObject({ slot: 1, start: 2 });
    expect(b.last('collect')).toBeUndefined();
    a.send({ t: 'known', matchId: r.info.matchId, slot: 1, start: 2, inputs: [1, 1] });
    expect(c.last('peerDropped')).toBeUndefined();
    c.send({ t: 'known', matchId: r.info.matchId, slot: 1, start: 2, inputs: [1, 1, 2] });
    // Everyone gets the longest view, led by B's confirmed input from the log.
    expect(a.last('peerDropped')).toMatchObject({ slot: 1, start: 1, inputs: [6, 1, 1, 2] });
    expect(c.last('peerDropped')).toMatchObject({ slot: 1, start: 1, inputs: [6, 1, 1, 2] });
    expect(a.last('room')!.state.match!.dropped).toEqual([1]);
    // The two remaining fighters finish it.
    a.send({ t: 'matchResult', matchId: r.info.matchId, winnerTeam: 2, checksum: 'z', frame: 999, reason: 'ko' });
    c.send({ t: 'matchResult', matchId: r.info.matchId, winnerTeam: 2, checksum: 'z', frame: 999, reason: 'ko' });
    expect(a.last('matchEnd')).toMatchObject({ reason: 'ko', winners: [c.id] });

    // Down to one fighter: that fighter wins without waiting for a result.
    const q = startRing(3);
    q.cs[1]!.close();
    q.cs[2]!.close();
    q.advance(21000);
    q.advance(3000);
    expect(q.cs[0]!.last('matchEnd')).toMatchObject({ reason: 'disconnect', winners: [q.cs[0]!.id] });
  });

  it('a lone result is accepted after the timeout; unconnected matches are cancelled', () => {
    const f = startPair();
    f.a.send({ t: 'matchResult', matchId: f.matchId, winnerTeam: 1, checksum: 'x', frame: 9, reason: 'ko' });
    f.advance(9000);
    expect(f.c.last('matchEnd')).toMatchObject({ winner: f.b.id, reason: 'ko' });

    let now = 0;
    const server = new LobbyServer({ now: () => now });
    const a = hello(server, 'A');
    const b = hello(server, 'B');
    a.send({ t: 'createRoom', settings: {}, stagePool: ['ponyville'] });
    b.send({ t: 'joinRoom', code: a.last('room')!.state.code, password: null, spectate: false });
    for (const x of [a, b]) x.send({ t: 'select', character: 'twilight', palette: 'default' });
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
    a.send({ t: 'createRoom', settings: { password: 'pw', visibility: 'private' }, stagePool: ['ponyville'] });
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
    const ctx = makeCtx(reg, ['twilight', 'dash']);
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
    sa.select('twilight', 'default');
    sb.select('applejack', 'default');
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

    for (const f of fighters) f.s.reportResult(f.d.winnerTeam(), f.d.finalChecksum(), f.d.world.frame, 'ko');
    await until(() => !!sc.match?.end, 'match end');
    expect(sc.match!.end!.reason).toBe('ko');
    await until(() => (sa.room?.history.length ?? 0) === 1 && !sa.room!.match, 'history');
    const winnerSlot = fa.d.winnerTeam();
    const st = sa.room!;
    if (winnerSlot >= 0) {
      const winnerId = info.fighters[winnerSlot]!;
      expect(st.members.find((m) => m.id === winnerId)!.wins).toBe(1);
      expect(st.active).toContain(winnerId);
    }
    expect(st.history[0]!.reason).toBe('ko');

    for (const s of [sa, sb, sc]) s.disconnect();
  }, 60000);

  it('a 3-fighter mesh survives a dropped connection and a full restart mid-match', async () => {
    const reg = await loadRegistry();
    const hooks = new HookRegistry();
    const compat = computeCompat(reg, hooks);
    server = await startLobbyServer({ port: 0, host: '127.0.0.1', name: 'Mesh Server' });
    const url = `ws://127.0.0.1:${server.port}`;
    const camStore = { v: null as string | null, get() { return this.v; }, set(v: string | null) { this.v = v; } };
    const mk = (store?: typeof camStore) =>
      new OnlineService({ compat, rtcFactory: null, allowRelay: () => true, socketFactory: (u) => new WebSocket(u) as unknown as SocketLike, store });
    const [sa, sb, sw] = [mk(), mk(), mk()];
    let sc = mk(camStore);
    const pause = () => new Promise((r) => setTimeout(r, 2));
    const until = async (cond: () => boolean, what: string, ms = 8000) => {
      const end = Date.now() + ms;
      while (!cond()) {
        if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
        await pause();
      }
    };
    await sa.connect(url, 'Alice');
    await sb.connect(url, 'Bob');
    await sc.connect(url, 'Cam');
    await sw.connect(url, 'Watcher');
    sa.createRoom({ name: 'Mesh', ringSize: 3, roundsToWin: 1, roundSeconds: 30, spectatorDelayFrames: 0, stage: 'training_grid' }, [...reg.stages.keys()]);
    await until(() => !!sa.room, 'room');
    const code = sa.room!.code;
    sb.joinRoom(code, null);
    sc.joinRoom(code, null);
    sw.joinRoom(code, null, true);
    await until(() => sa.room?.members.length === 4, 'members');
    sa.select('twilight', 'default');
    sb.select('applejack', 'default');
    sc.select('pinkie', 'default');
    await until(() => sa.room!.members.filter((m) => m.character).length === 3, 'selections');
    for (const x of [sa, sb, sc]) x.setReady(true);
    await until(() => [sa, sb, sc, sw].every((x) => !!x.match), 'match start');
    const info = sa.match!.info;
    expect(info.rules).toBe('ffa');
    expect(info.fighters).toHaveLength(3);

    const ctxFor = () =>
      createMatchContext(reg, hooks, { characters: info.characters, palettes: info.palettes, stage: info.stage, seed: info.seed, roundsToWin: info.roundsToWin, roundSeconds: info.roundSeconds, competitive: info.competitive, rules: info.rules, teams: info.teams, controls: info.fighters.map((_, i) => i) });
    type F = { s: OnlineService; cpu: CpuController; d: OnlineDriver };
    const makeFighter = (s: OnlineService): F => {
      const m = s.match!;
      m.claimed = true;
      const d = new OnlineDriver(ctxFor(), m.slot, m.transport!, 1, 'ONLINE', null, '0.1.0', () => !!s.match?.go, (st, inp) => s.uploadSpec(st, inp), m.resume);
      s.attach(m, d.hooks());
      return { s, cpu: new CpuController(m.slot, 6, info.seed + m.slot), d };
    };
    const fighters = [sa, sb, sc].map(makeFighter);
    const spec = new SpectatorDriver(ctxFor(), 0, 'SPECTATE');
    const services = () => [sa, sb, sc, sw];
    let guard = 0;
    const run = async (frames: number, stop: () => boolean = () => false) => {
      for (let i = 0; i < frames && !stop(); i++) {
        if (guard++ > 300000) throw new Error('match did not finish');
        for (const s of services()) s.update();
        for (const f of fighters) f.d.tick([f.d.started ? f.cpu.update(f.d.ctx, f.d.world) : 0]);
        for (const q of sw.match?.specQueue.splice(0) ?? []) spec.feed(q.start, q.inputs);
        spec.tick();
        if (guard % 4 === 0) await pause();
      }
    };
    await run(400);
    expect(fighters[0]!.d.world.frame).toBeGreaterThan(150);

    // 1) Bob's connection to the server drops: same game, it reconnects by itself.
    (sb.client as unknown as { sock: { close(): void } }).sock.close();
    await until(() => !!sb.reconnecting, 'bob reconnecting');
    await run(100000, () => !sb.reconnecting && sa.match!.away.size === 0);
    expect(sb.match?.info.matchId).toBe(info.matchId);
    await run(300);

    // 2) Cam's game "crashes" and restarts: a brand new client resumes from the server's log.
    const old = fighters.splice(2, 1)[0]!;
    (old.s.client as unknown as { sock: { close(): void } }).sock.close();
    const frameAtCrash = old.d.world.frame;
    await run(30);
    sc = mk(camStore);
    await sc.connect(url, 'Cam');
    expect(sc.client.resumed).toBe(true);
    await until(() => !!sc.match?.resume, 'match resume');
    const cam = makeFighter(sc);
    expect(cam.d.world.frame).toBeGreaterThan(100);
    // The others hold Cam's inputs up to its input delay past its last frame.
    expect(cam.d.world.frame).toBeLessThanOrEqual(frameAtCrash + old.d.session.inputDelay);
    fighters.push(cam);

    await run(300000, () => fighters.every((f) => f.d.finished()) && spec.finished());
    const sums = fighters.map((f) => f.d.finalChecksum());
    expect(new Set(sums).size).toBe(1);
    for (const f of fighters) expect(f.d.session.stats.desyncFrame).toBe(-1);
    expect(worldHex(spec.world)).toBe(sums[0]);
    for (const f of fighters) f.s.reportResult(f.d.winnerTeam(), f.d.finalChecksum(), f.d.world.frame, 'ko');
    await until(() => !!sw.match?.end, 'match end');
    expect(sw.match!.end!.reason).toBe('ko');
    for (const s of services()) s.disconnect();
  }, 90000);
});
