/**
 * Binds the LobbyServer to a real HTTP + WebSocket listener (the `ws`
 * package). Used by the standalone server (server/main.ts) and by the
 * desktop app's "Host LAN Server" option (electron/main.ts).
 *
 *   GET /health  -> { ok, name, protocol, clients, rooms, matches }
 *   GET /get/<key>/... -> private downloads and game updates (downloads.ts, optional)
 *   WS  /        -> lobby + signaling protocol (shared/net-protocol.ts)
 */
import * as http from 'http';
import * as os from 'os';
import { WebSocketServer, type WebSocket } from 'ws';
import { MAX_MESSAGE_BYTES, PROTOCOL_VERSION } from '../shared/net-protocol';
import type { Downloads } from './downloads';
import { LobbyServer, type LobbyServerOptions } from './lobbyServer';

export interface RunningServer {
  port: number;
  host: string;
  lobby: LobbyServer;
  /** ws:// URLs other machines on the LAN can use. */
  lanUrls(): string[];
  close(): Promise<void>;
}

export interface StartOptions extends LobbyServerOptions {
  port: number;
  /** Interface to bind; "0.0.0.0" for LAN/online, "127.0.0.1" for local only. */
  host?: string;
  /** Serve installers and updates under /get/<key>/. */
  downloads?: Downloads;
}

export function lanAddresses(): string[] {
  const out: string[] = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  }
  return out;
}

export function startLobbyServer(opts: StartOptions): Promise<RunningServer> {
  const lobby = new LobbyServer(opts);
  const host = opts.host ?? '0.0.0.0';
  const httpServer = http.createServer((req, res) => {
    if (opts.downloads?.handle(req, res)) return;
    if (req.url === '/health' || req.url === '/') {
      res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
      res.end(JSON.stringify({ ok: true, name: lobby.name, protocol: PROTOCOL_VERSION, ...lobby.stats }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  const wss = new WebSocketServer({ server: httpServer, maxPayload: MAX_MESSAGE_BYTES });
  const alive = new WeakMap<WebSocket, boolean>();

  wss.on('connection', (ws) => {
    alive.set(ws, true);
    const handlers = lobby.connect({
      send: (text) => {
        if (ws.readyState === ws.OPEN) ws.send(text);
      },
      close: (code, reason) => ws.close(code, reason),
    });
    ws.on('message', (data, isBinary) => {
      if (isBinary) return;
      handlers.message(data.toString());
    });
    ws.on('pong', () => alive.set(ws, true));
    ws.on('close', () => handlers.close());
    ws.on('error', () => handlers.close());
  });

  const tick = setInterval(() => lobby.tick(), 250);
  // Transport-level keepalive: drops half-open TCP connections.
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (alive.get(ws) === false) {
        ws.terminate();
        continue;
      }
      alive.set(ws, false);
      ws.ping();
    }
  }, 15000);
  tick.unref?.();
  heartbeat.unref?.();

  return new Promise((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(opts.port, host, () => {
      const addr = httpServer.address();
      const port = typeof addr === 'object' && addr ? addr.port : opts.port;
      resolve({
        port,
        host,
        lobby,
        lanUrls: () => (host === '127.0.0.1' ? ['127.0.0.1'] : lanAddresses()).map((ip) => `ws://${ip}:${port}`),
        close: () =>
          new Promise<void>((done) => {
            clearInterval(tick);
            clearInterval(heartbeat);
            for (const ws of wss.clients) ws.terminate();
            wss.close(() => httpServer.close(() => done()));
          }),
      });
    });
  });
}
