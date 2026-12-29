import {
  b64d,
  b64e,
  newSecret,
  pairMaterial,
  publicKey,
  Replay,
  seal,
  sessionKey,
  shared,
  unseal,
} from './crypto';
import { AppState } from 'react-native';

import { linkNeeded, onLinkTick } from './link';
import type { RelayLink } from './pairing';

/**
 * The phone's side of the NovaConnect relay: one WebSocket per saved computer,
 * reconnecting with backoff, with presence (is the computer online?) and
 * JSON-RPC calls sealed end to end. The relay only forwards opaque frames.
 * Protocol: docs/relay.md.
 */

export type Identity = { id: string; key: string };
export type RelayTarget = { relay: string; hostId: string; hostKey: string; token: string; name: string };
export type RelayState = 'connecting' | 'open' | 'offline' | 'refused';

export class RelayRefused extends Error {}

const PING_MS = 25_000;
const PONG_MS = 10_000;
const CALL_MS = 20_000;
const CONNECT_MS = 10_000;
/** Away this long, a socket is asked whether it still lives before it is used. */
const TRUST_AWAY_MS = 5_000;
/** The relay answers a ping at once (its runtime does, without waking anything). */
const WAKE_PONG_MS = 2_500;

const socketUrl = (relay: string, hostId: string) =>
  `${relay.replace(/^http/i, 'ws').replace(/\/$/, '')}/v1/connect?host=${encodeURIComponent(hostId)}`;

type Pending = { resolve: (value: any) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> };

export class RelayConnection {
  state: RelayState = 'connecting';
  /** Whether the computer itself is connected to the relay. */
  hostOnline = false;
  error = '';
  private ws: WebSocket | null = null;
  private key: Uint8Array;
  private replay = new Replay();
  private pending = new Map<number, Pending>();
  private nextId = 1;
  private backoff = 1000;
  private openedAt = 0;
  /** Whether this link has been open since the app started: before that, "connecting" is the first connect, not a drop. */
  get everOpened(): boolean {
    return this.openedAt > 0;
  }
  private retry: ReturnType<typeof setTimeout> | null = null;
  private ping: ReturnType<typeof setInterval> | null = null;
  private pong: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<() => void>();
  private events = new Set<(event: any) => void>();
  private ready: (() => void)[] = [];
  private closed = false;
  /** Back from the background, waiting for the relay to answer before calls go out. */
  private checking = false;
  /** The background link's last ping has had no answer yet. */
  private unanswered = false;
  private retryAt = 0;

  constructor(
    private target: RelayTarget,
    private identity: Identity,
  ) {
    this.key = sessionKey(shared(b64d(identity.key), b64d(target.hostKey)), target.hostId, identity.id);
    this.connect();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Unsolicited messages from the computer, such as "the transcript changed". */
  onEvent(listener: (event: any) => void): () => void {
    this.events.add(listener);
    return () => {
      this.events.delete(listener);
    };
  }

  private emit() {
    for (const listener of this.listeners) listener();
  }

  private connect() {
    if (this.closed) return;
    this.retry = null;
    this.unanswered = false;
    this.state = 'connecting';
    this.emit();
    const ws = new WebSocket(socketUrl(this.target.relay, this.target.hostId));
    this.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', role: 'device', device: this.identity.id, token: this.target.token }));
    ws.onmessage = (event) => this.receive(String(event.data));
    ws.onerror = () => {
      this.error = `Cannot reach the relay at ${this.target.relay.replace(/^https?:\/\//, '')}.`;
    };
    ws.onclose = (event) => this.lost(ws, event.code);
  }

  /** `ws` is gone: fail what waited on it and connect again, after `wait` or the backoff. */
  private lost(ws: WebSocket, code: number, wait?: number) {
    if (this.ws !== ws) return;
    this.ws = null;
    this.checking = false;
    this.stopPinging();
    this.hostOnline = false;
    if (code === 4001) {
      this.state = 'refused';
      this.error = `${this.target.name} no longer accepts this phone. Pair it again.`;
      this.failAll(new RelayRefused(this.error));
      this.emit();
      return;
    }
    this.failAll(new Error(this.error || 'The relay connection closed.'));
    this.state = 'offline';
    this.emit();
    if (this.closed) return;
    // A newer socket replaced this one (the app opened twice): back off for a minute.
    if (wait === undefined) wait = code === 4000 ? 60_000 : this.backoff * (0.75 + Math.random() / 2);
    if (Date.now() - this.openedAt > 30_000) this.backoff = 1000;
    this.backoff = Math.min(this.backoff * 2, 30_000);
    // Now means now: in the background a timer would wait for the app to come back.
    if (wait === 0) return this.connect();
    this.retryAt = Date.now() + wait;
    this.retry = setTimeout(() => this.connect(), wait);
  }

  /**
   * One tick of the background link (src/lib/link.ts). Android stops the app's
   * timers in the background, so the keep-alive and the reconnect run from
   * here instead: a ping the last tick sent with no answer since means the
   * socket is dead, and a reconnect that came due is made now.
   */
  beat() {
    if (this.closed) return;
    if (this.state === 'offline') {
      if (this.retry && Date.now() >= this.retryAt) {
        clearTimeout(this.retry);
        this.connect();
      }
      return;
    }
    const ws = this.ws;
    if (this.state !== 'open' || !ws) return;
    if (this.unanswered) return this.abandon(ws);
    this.unanswered = true;
    ws.send('ping');
  }

  /**
   * Gives up on a socket that stopped answering and connects again at once. A
   * dead socket's close handshake never completes, and Android can hold its
   * close event back for a minute, so the next socket does not wait for it.
   */
  private abandon(ws: WebSocket) {
    ws.onclose = null;
    ws.onmessage = null;
    ws.onerror = null;
    ws.close();
    this.lost(ws, 1006, 0);
  }

  /**
   * The app is in front again. Android stops the app's timers in the
   * background, so no keep-alive went out, and a socket idle that long may have
   * died quietly (a frozen app, a mobile network that forgot the connection)
   * while still reading as open. After a short absence it is trusted; after a
   * longer one it must answer a ping first, and calls wait for that answer
   * instead of vanishing into a dead socket.
   */
  wake(awayMs: number) {
    if (this.closed) return;
    if (this.state === 'offline') {
      if (this.retry) clearTimeout(this.retry);
      this.backoff = 1000;
      this.connect();
      return;
    }
    const ws = this.ws;
    if (this.state !== 'open' || !ws || awayMs < TRUST_AWAY_MS) return;
    if (ws.readyState !== WebSocket.OPEN) return this.abandon(ws);
    this.checking = true;
    ws.send('ping');
    if (this.pong) clearTimeout(this.pong);
    this.pong = setTimeout(() => this.abandon(ws), WAKE_PONG_MS);
  }

  private receive(data: string) {
    this.unanswered = false;
    if (this.pong) {
      clearTimeout(this.pong);
      this.pong = null;
    }
    if (this.checking) {
      // Anything from the relay proves the socket lives: release the calls that waited.
      this.checking = false;
      for (const done of this.ready.splice(0)) done();
    }
    if (data === 'pong') return;
    let frame: any;
    try {
      frame = JSON.parse(data);
    } catch {
      return;
    }
    switch (frame?.t) {
      case 'ready':
        this.state = 'open';
        this.error = '';
        this.openedAt = Date.now();
        this.hostOnline = !!frame.host;
        this.startPinging();
        for (const done of this.ready.splice(0)) done();
        this.emit();
        return;
      case 'presence':
        this.hostOnline = !!frame.host;
        if (!this.hostOnline) this.failAll(new Error(`${this.target.name} went offline.`));
        this.emit();
        return;
      case 'undeliverable':
        this.hostOnline = false;
        this.failAll(new Error(`${this.target.name} is offline.`));
        this.emit();
        return;
      case 'msg': {
        let body: any;
        try {
          body = unseal(this.key, 'h2d', frame.box, this.replay);
        } catch {
          return; // not from our computer, or replayed: drop it
        }
        if (body?.event) {
          for (const listener of this.events) listener(body.event);
          return;
        }
        const rpc = body?.rpc;
        const pending = typeof rpc?.id === 'number' ? this.pending.get(rpc.id) : undefined;
        if (!pending) return;
        clearTimeout(pending.timer);
        this.pending.delete(rpc.id);
        pending.resolve(rpc);
      }
    }
  }

  private startPinging() {
    this.stopPinging();
    this.ping = setInterval(() => {
      const ws = this.ws;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      ws.send('ping');
      this.pong = setTimeout(() => this.abandon(ws), PONG_MS); // no answer: the socket is dead
    }, PING_MS);
  }

  private stopPinging() {
    if (this.ping) clearInterval(this.ping);
    if (this.pong) clearTimeout(this.pong);
    this.ping = this.pong = null;
  }

  private failAll(error: Error) {
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(error);
      this.pending.delete(id);
    }
  }

  /** Connect now instead of waiting out the backoff (a user action is waiting). */
  kick() {
    if (this.state === 'offline' && this.retry) {
      clearTimeout(this.retry);
      this.connect();
    }
  }

  private whenOpen(): Promise<void> {
    if (this.state === 'open' && !this.checking) return Promise.resolve();
    if (this.state === 'refused') return Promise.reject(new RelayRefused(this.error));
    this.kick();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(this.error || 'Cannot reach the relay.')), CONNECT_MS);
      this.ready.push(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  /** One JSON-RPC call to the computer; resolves to its JSON-RPC response. */
  async call(method: string, params: object): Promise<any> {
    await this.whenOpen();
    if (!this.hostOnline) throw new Error(`${this.target.name} is offline. Open NovaCode or NovaDesk on it.`);
    const id = this.nextId++;
    const box = seal(this.key, 'd2h', { rpc: { jsonrpc: '2.0', id, method, params } });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${this.target.name} did not answer.`));
      }, CALL_MS);
      this.pending.set(id, { resolve, reject, timer });
      this.ws?.send(JSON.stringify({ t: 'msg', box }));
    });
  }

  /** Unpair: the relay forgets this phone's token and tells the computer. */
  async leave() {
    try {
      await this.whenOpen();
      this.ws?.send(JSON.stringify({ t: 'leave' }));
    } catch {
      // Offline or already refused: the computer can still revoke this phone itself.
    }
    this.close();
  }

  close() {
    this.closed = true;
    if (this.retry) clearTimeout(this.retry);
    this.stopPinging();
    this.failAll(new Error('Disconnected.'));
    const ws = this.ws;
    this.ws = null;
    // Let a queued "leave" go out before closing.
    setTimeout(() => ws?.close(), 200);
  }
}

const connections = new Map<string, RelayConnection>();

// Every connection checks itself the moment the app is back in front.
let awaySince = 0;
AppState.addEventListener('change', (state) => {
  if (state !== 'active') {
    if (!awaySince) awaySince = Date.now();
    return;
  }
  const away = awaySince ? Date.now() - awaySince : 0;
  awaySince = 0;
  for (const connection of connections.values()) connection.wake(away);
});

// In the background the link service's ticks keep each connection alive; in front, its own timers do.
onLinkTick(() => {
  if (AppState.currentState === 'active') return;
  for (const connection of connections.values()) connection.beat();
});

export function connectionFor(target: RelayTarget, identity: Identity): RelayConnection {
  const key = `${target.hostId}:${target.token}`;
  let connection = connections.get(key);
  if (!connection) {
    connection = new RelayConnection(target, identity);
    connections.set(key, connection);
    linkNeeded(true);
  }
  return connection;
}

/** Closes a computer's connection; with `leave`, unpairs this phone from it first. */
export async function dropConnection(target: RelayTarget, identity: Identity, leave: boolean) {
  const connection = leave ? connectionFor(target, identity) : connections.get(`${target.hostId}:${target.token}`);
  connections.delete(`${target.hostId}:${target.token}`);
  linkNeeded(connections.size > 0);
  if (leave) await connection?.leave();
  else connection?.close();
}

export type PairResult = { name: string; app: string; token: string };

/**
 * Pairs over the relay. `code` is known at once, to show while the computer's
 * owner confirms; `done` settles when they answer (or the pairing fails).
 */
export function pairOverRelay(
  link: RelayLink,
  identity: Identity,
  device: { name: string; platform: string },
): { code: string; done: Promise<PairResult>; cancel: () => void } {
  const token = newSecret();
  const secret = shared(b64d(identity.key), b64d(link.hostKey));
  const { key, code } = pairMaterial(secret, b64d(link.secret), link.hostId, identity.id);
  const ws = new WebSocket(socketUrl(link.relay, link.hostId));
  let settled = false;
  const done = new Promise<PairResult>((resolve, reject) => {
    const finish = (error: Error | null, result?: PairResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(result!);
      ws.close();
    };
    const timer = setTimeout(() => finish(new Error('The computer did not answer in time. Make a new code and try again.')), 200_000);
    ws.onopen = () =>
      ws.send(
        JSON.stringify({
          t: 'pair',
          device: identity.id,
          key: b64e(publicKey(b64d(identity.key))),
          box: seal(key, 'pair-d2h', { ...device, token }),
        }),
      );
    ws.onerror = () => finish(new Error(`Cannot reach the relay at ${link.relay.replace(/^https?:\/\//, '')}.`));
    ws.onclose = () => finish(new Error('The relay closed the pairing.'));
    ws.onmessage = (event) => {
      let frame: any;
      try {
        frame = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (frame?.t === 'error') return finish(new Error('The relay refused the pairing request.'));
      if (frame?.t !== 'pair-result') return;
      if (!frame.box) return finish(new Error(frame.error || 'Pairing failed.'));
      let body: any;
      try {
        body = unseal(key, 'pair-h2d', frame.box, new Replay());
      } catch {
        // Only the computer that printed this code can seal this answer.
        return finish(new Error('The answer did not come from your computer. Pairing stopped.'));
      }
      if (!body?.ok) return finish(new Error(body?.error || 'Pairing was not allowed.'));
      finish(null, { name: String(body.name || link.name).slice(0, 64), app: String(body.app || ''), token });
    };
  });
  return { code, done, cancel: () => !settled && ws.close() };
}
