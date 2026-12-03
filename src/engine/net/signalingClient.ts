/**
 * WebSocket client for the lobby / signaling server. Typed messages, a
 * hello/welcome handshake with timeout, and automatic ping replies.
 * Works with the browser WebSocket and Node 22's global WebSocket (tests).
 */
import { PROTOCOL_VERSION, type ClientCompat, type ClientMessage, type ServerMessage } from '../../../shared/net-protocol';

export interface SocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((ev: unknown) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
}

export type SocketFactory = (url: string) => SocketLike;

export type ConnectionStatus = 'idle' | 'connecting' | 'online' | 'closed';

const OPEN = 1;

export function defaultSocketFactory(url: string): SocketLike {
  return new WebSocket(url) as unknown as SocketLike;
}

/** Accepts "host", "host:port", "ws://..." or "wss://..." and returns a ws(s) URL. */
export function normalizeServerUrl(input: string, defaultPort: number): string {
  let s = input.trim();
  if (!s) return '';
  if (s.startsWith('http://')) s = 'ws://' + s.slice(7);
  else if (s.startsWith('https://')) s = 'wss://' + s.slice(8);
  else if (!/^wss?:\/\//.test(s)) s = `ws://${s}`;
  try {
    const u = new URL(s);
    if (!u.port && u.protocol === 'ws:') u.port = String(defaultPort);
    return u.toString().replace(/\/$/, '');
  } catch {
    return '';
  }
}

export class SignalingClient {
  status: ConnectionStatus = 'idle';
  id = '';
  serverName = '';
  url = '';
  lastError: string | null = null;
  /** Token to reclaim our seat after a dropped connection (from the server's welcome). */
  resumeToken: string | null = null;
  /** The last welcome resumed a held seat. */
  resumed = false;
  private sock: SocketLike | null = null;
  private listeners: Array<(m: ServerMessage) => void> = [];
  private closeListeners: Array<(reason: string) => void> = [];

  constructor(private readonly factory: SocketFactory = defaultSocketFactory) {}

  on(fn: (m: ServerMessage) => void): () => void {
    this.listeners.push(fn);
    return () => (this.listeners = this.listeners.filter((l) => l !== fn));
  }

  onClose(fn: (reason: string) => void): () => void {
    this.closeListeners.push(fn);
    return () => (this.closeListeners = this.closeListeners.filter((l) => l !== fn));
  }

  connect(url: string, name: string, compat: ClientCompat, timeoutMs = 6000, resume: string | null = null): Promise<void> {
    this.close();
    this.url = url;
    this.status = 'connecting';
    this.lastError = null;
    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const fail = (why: string) => {
        if (settled) return;
        settled = true;
        this.lastError = why;
        this.status = 'closed';
        try {
          sock?.close();
        } catch {
          /* ignore */
        }
        reject(new Error(why));
      };
      const timer = setTimeout(() => fail('connection timed out'), timeoutMs);
      let sock: SocketLike;
      try {
        sock = this.factory(url);
      } catch (e) {
        clearTimeout(timer);
        fail((e as Error).message || 'invalid server address');
        return;
      }
      this.sock = sock;
      sock.onopen = () => this.sendRaw({ t: 'hello', protocol: PROTOCOL_VERSION, name, compat, ...(resume ? { resume } : {}) });
      sock.onerror = () => {
        if (!settled) {
          clearTimeout(timer);
          fail('could not reach server');
        }
      };
      sock.onclose = () => {
        clearTimeout(timer);
        if (!settled) return fail('connection closed');
        if (this.sock !== sock) return;
        this.status = 'closed';
        this.sock = null;
        for (const l of this.closeListeners) l(this.lastError ?? 'disconnected');
      };
      sock.onmessage = (ev) => {
        if (typeof ev.data !== 'string') return;
        let msg: ServerMessage;
        try {
          msg = JSON.parse(ev.data) as ServerMessage;
        } catch {
          return;
        }
        if (msg.t === 'ping') {
          this.sendRaw({ t: 'pong', at: msg.at });
          return;
        }
        if (!settled) {
          if (msg.t === 'welcome') {
            settled = true;
            clearTimeout(timer);
            this.id = msg.id;
            this.serverName = msg.serverName;
            this.resumeToken = typeof msg.resume === 'string' ? msg.resume : null;
            this.resumed = !!msg.resumed;
            this.status = 'online';
            resolve();
          } else if (msg.t === 'error') {
            clearTimeout(timer);
            fail(msg.message);
          }
          return;
        }
        if (msg.t === 'error') this.lastError = msg.message;
        for (const l of this.listeners) l(msg);
      };
    });
  }

  private sendRaw(m: ClientMessage): void {
    if (this.sock && this.sock.readyState === OPEN) this.sock.send(JSON.stringify(m));
  }

  send(m: ClientMessage): void {
    if (this.status === 'online') this.sendRaw(m);
  }

  close(): void {
    const s = this.sock;
    this.sock = null;
    if (s) {
      try {
        s.close(1000, 'bye');
      } catch {
        /* ignore */
      }
    }
    if (this.status !== 'idle') this.status = 'closed';
  }
}
