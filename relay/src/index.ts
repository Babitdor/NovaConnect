// NovaConnect relay: forwards end-to-end encrypted frames between one computer and its paired
// phones. One Durable Object per computer ("room"), WebSocket hibernation, no conversation
// content stored or readable here. Protocol: ../docs/relay.md.
import { DurableObject } from 'cloudflare:workers';

import {
  allowed,
  expired,
  fresh,
  HELLO_MS,
  ID,
  MAX_DEVICES,
  MAX_FRAME,
  MAX_UNAUTHENTICATED,
  parse,
  same,
  sha256hex,
  spend,
  type Attachment,
  type Frame,
} from './logic';

export interface Env {
  ROOM: DurableObjectNamespace<Room>;
  CONNECT_LIMITER?: RateLimit;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/') {
      return new Response('NovaConnect relay. It forwards encrypted frames and stores no conversations.\n', {
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      });
    }
    if (url.pathname !== '/v1/connect') return new Response('not found', { status: 404 });
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('expected a WebSocket upgrade', { status: 426 });
    }
    const host = url.searchParams.get('host') ?? '';
    if (!ID.test(host)) return new Response('bad host id', { status: 400 });
    if (env.CONNECT_LIMITER) {
      const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
      if (!(await env.CONNECT_LIMITER.limit({ key: ip })).success) return new Response('slow down', { status: 429 });
    }
    return env.ROOM.get(env.ROOM.idFromName(host)).fetch(request);
  },
} satisfies ExportedHandler<Env>;

type Device = { id: string; hash: string; seen: number };

/** Close codes the clients act on. */
const REPLACED = 4000; // a newer socket for the same identity: wait before reconnecting
const REFUSED = 4001; // wrong secret, unknown or revoked device: stop reconnecting
const UNKNOWN = 4004; // no computer has claimed this room

export class Room extends DurableObject<Env> {
  private sql = this.ctx.storage.sql;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql.exec('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, hash TEXT NOT NULL, seen INTEGER NOT NULL)');
    // Keep-alive pings never wake the object.
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch(): Promise<Response> {
    const waiting = this.sockets().filter(([, att]) => att.role === 'new' || att.role === 'pair').length;
    if (waiting >= MAX_UNAUTHENTICATED) return new Response('too many pending connections', { status: 429 });
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(fresh(Date.now()));
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + HELLO_MS + 1000);
    return new Response(null, { status: 101, webSocket: client });
  }

  /** Closes sockets that never said hello, and pairings nobody answered. */
  async alarm(): Promise<void> {
    const now = Date.now();
    let pending = false;
    for (const [ws, att] of this.sockets()) {
      if (expired(att, now)) {
        if (att.role === 'pair') this.send(ws, { t: 'pair-result', error: 'The computer did not answer in time.' });
        ws.close(1008, 'timed out');
      } else if (att.role === 'new' || att.role === 'pair') {
        pending = true;
      }
    }
    if (pending) await this.ctx.storage.setAlarm(now + HELLO_MS);
  }

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
    const att = ws.deserializeAttachment() as Attachment;
    if (typeof data !== 'string') return ws.close(1003, 'text frames only');
    if (data.length > MAX_FRAME) return ws.close(1009, 'frame too large');
    const ok = spend(att, Date.now());
    ws.serializeAttachment(att);
    if (!ok) return this.send(ws, { t: 'error', error: 'rate' });
    const frame = parse(data);
    if (!frame || !allowed(att.role, frame)) return this.send(ws, { t: 'error', error: 'bad frame' });
    switch (att.role) {
      case 'new':
        return this.greet(ws, att, frame);
      case 'host':
        return this.fromHost(frame);
      case 'device':
        return this.fromDevice(att.id!, frame);
    }
  }

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, 'bye');
    } catch {
      // already closed
    }
    this.left(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.left(ws);
  }

  // -- hello ---------------------------------------------------------------

  private async greet(ws: WebSocket, att: Attachment, frame: Frame): Promise<void> {
    const claimed = this.sql.exec<{ v: string }>("SELECT v FROM meta WHERE k = 'host'").toArray()[0]?.v;
    if (frame.t === 'hello' && frame.role === 'host') {
      const hash = await sha256hex(frame.secret);
      if (!claimed) {
        // The first computer to connect claims the room. Room ids are 128 random bits made on
        // that computer, so nobody else can know one before it is used.
        this.sql.exec("INSERT INTO meta (k, v) VALUES ('host', ?)", hash);
      } else if (!same(hash, claimed)) {
        return ws.close(REFUSED, 'not this computer');
      }
      for (const [other] of this.sockets('host')) if (other !== ws) other.close(REPLACED, 'replaced');
      ws.serializeAttachment({ ...att, role: 'host' });
      this.send(ws, { t: 'ready', devices: this.presence() });
      for (const [device] of this.sockets('device')) this.send(device, { t: 'presence', host: true });
      return;
    }
    if (!claimed) return ws.close(UNKNOWN, 'no such computer');
    if (frame.t === 'hello' && frame.role === 'device') {
      const row = this.sql.exec<Device>('SELECT * FROM devices WHERE id = ?', frame.device).toArray()[0];
      if (!row || !same(await sha256hex(frame.token), row.hash)) return ws.close(REFUSED, 'not paired');
      for (const [other, otherAtt] of this.sockets('device')) {
        if (otherAtt.id === frame.device && other !== ws) other.close(REPLACED, 'replaced');
      }
      ws.serializeAttachment({ ...att, role: 'device', id: frame.device });
      this.sql.exec('UPDATE devices SET seen = ? WHERE id = ?', Date.now(), frame.device);
      this.send(ws, { t: 'ready', host: this.sockets('host').length > 0 });
      this.toHost({ t: 'presence', devices: this.presence() });
      return;
    }
    if (frame.t === 'pair') {
      const [host] = this.sockets('host')[0] ?? [];
      if (!host) {
        this.send(ws, { t: 'pair-result', error: 'The computer is offline. Open NovaCode or NovaDesk and try again.' });
        return ws.close(1000, 'offline');
      }
      for (const [other, otherAtt] of this.sockets('pair')) {
        if (otherAtt.id === frame.device && other !== ws) other.close(REPLACED, 'replaced');
      }
      ws.serializeAttachment({ ...att, role: 'pair', id: frame.device, opened: Date.now() });
      this.send(host, { t: 'pair', from: frame.device, key: frame.key, box: frame.box });
    }
  }

  // -- routing ---------------------------------------------------------------

  private fromHost(frame: Frame): void {
    switch (frame.t) {
      case 'msg': {
        const [device] = this.sockets('device').find(([, att]) => att.id === frame.to) ?? [];
        if (device) this.send(device, { t: 'msg', box: frame.box });
        else this.toHost({ t: 'undeliverable', to: frame.to });
        return;
      }
      case 'allow': {
        const known = this.sql.exec('SELECT id FROM devices WHERE id = ?', frame.device).toArray().length > 0;
        const count = this.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM devices').one().n;
        if (!known && count >= MAX_DEVICES) {
          this.toHost({ t: 'error', error: 'full', device: frame.device });
          return;
        }
        this.sql.exec(
          'INSERT INTO devices (id, hash, seen) VALUES (?, ?, 0) ON CONFLICT(id) DO UPDATE SET hash = excluded.hash',
          frame.device,
          frame.hash,
        );
        // A re-pair invalidates the old token: drop any socket still using it.
        for (const [ws, att] of this.sockets('device')) if (att.id === frame.device) ws.close(REFUSED, 'paired again');
        this.toHost({ t: 'presence', devices: this.presence() });
        return;
      }
      case 'revoke':
        return this.forget(frame.device, 'revoked');
      case 'pair-result': {
        for (const [ws, att] of this.sockets('pair')) {
          if (att.id !== frame.to) continue;
          this.send(ws, { t: 'pair-result', box: frame.box, error: frame.error });
          ws.close(1000, 'paired');
        }
        return;
      }
      case 'devices':
        this.toHost({ t: 'presence', devices: this.presence() });
    }
  }

  private fromDevice(id: string, frame: Frame): void {
    if (frame.t === 'leave') return this.forget(id, 'unpaired');
    if (frame.t !== 'msg') return;
    const [host] = this.sockets('host')[0] ?? [];
    if (host) this.send(host, { t: 'msg', from: id, box: frame.box });
    else this.toDevice(id, { t: 'undeliverable' });
  }

  private forget(id: string, why: string): void {
    this.sql.exec('DELETE FROM devices WHERE id = ?', id);
    for (const [ws, att] of this.sockets('device')) if (att.id === id) ws.close(REFUSED, why);
    this.toHost({ t: 'presence', devices: this.presence() });
  }

  private left(ws: WebSocket): void {
    const att = ws.deserializeAttachment() as Attachment | null;
    if (att?.role === 'host' && !this.sockets('host').some(([other]) => other !== ws)) {
      for (const [device] of this.sockets('device')) this.send(device, { t: 'presence', host: false });
    }
    if (att?.role === 'device') {
      if (att.id) this.sql.exec('UPDATE devices SET seen = ? WHERE id = ?', Date.now(), att.id);
      this.toHost({ t: 'presence', devices: this.presence(ws) });
    }
  }

  // -- helpers ---------------------------------------------------------------

  /** Open sockets with their attachments, optionally of one role. */
  private sockets(role?: Attachment['role']): [WebSocket, Attachment][] {
    const all: [WebSocket, Attachment][] = [];
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      const att = ws.deserializeAttachment() as Attachment | null;
      if (att && (!role || att.role === role)) all.push([ws, att]);
    }
    return all;
  }

  private presence(closing?: WebSocket) {
    const online = new Set(
      this.sockets('device')
        .filter(([ws]) => ws !== closing)
        .map(([, att]) => att.id),
    );
    return this.sql
      .exec<Device>('SELECT id, seen FROM devices ORDER BY id')
      .toArray()
      .map((row) => ({ id: row.id, online: online.has(row.id), seen: row.seen }));
  }

  private toHost(body: object): void {
    for (const [ws] of this.sockets('host')) this.send(ws, body);
  }

  private toDevice(id: string, body: object): void {
    for (const [ws, att] of this.sockets('device')) if (att.id === id) this.send(ws, body);
  }

  private send(ws: WebSocket, body: object): void {
    try {
      ws.send(JSON.stringify(body));
    } catch {
      // the socket closed under us; its close handler updates presence
    }
  }
}
