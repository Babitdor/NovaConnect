// Security tests against a running relay: `npm run dev` in one terminal, then `npm run test:live`.
// RELAY_URL overrides the default ws://127.0.0.1:8799.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const RELAY = process.env.RELAY_URL ?? 'ws://127.0.0.1:8799';
const b64 = (bytes: Buffer) => bytes.toString('base64url');
const newId = () => b64(randomBytes(16));
const newSecret = () => b64(randomBytes(32));
const sha = (text: string) => createHash('sha256').update(text).digest('hex');

type Socket = {
  ws: WebSocket;
  next: (t?: string) => Promise<any>;
  closed: Promise<{ code: number; reason: string }>;
  send: (frame: object | string) => void;
};

function open(host: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${RELAY}/v1/connect?host=${host}`);
    const inbox: any[] = [];
    const waiters: ((frame: any) => void)[] = [];
    ws.onmessage = (event) => {
      const frame = event.data === 'pong' ? { t: 'pong' } : JSON.parse(String(event.data));
      const waiter = waiters.shift();
      if (waiter) waiter(frame);
      else inbox.push(frame);
    };
    const closed = new Promise<{ code: number; reason: string }>((done) => {
      ws.onclose = (event) => done({ code: event.code, reason: event.reason });
    });
    const next = async (t?: string): Promise<any> => {
      for (;;) {
        const frame =
          inbox.shift() ??
          (await Promise.race([
            new Promise((done) => waiters.push(done)),
            new Promise((_, fail) => setTimeout(() => fail(new Error(`timed out waiting for ${t ?? 'a frame'}`)), 5000)),
          ]));
        if (!t || frame.t === t) return frame;
      }
    };
    ws.onopen = () =>
      resolve({ ws, next, closed, send: (frame) => ws.send(typeof frame === 'string' ? frame : JSON.stringify(frame)) });
    ws.onerror = () => reject(new Error('could not connect; is `npm run dev` running?'));
  });
}

/** A claimed room with one paired phone. */
async function pairedRoom() {
  const room = newId();
  const secret = newSecret();
  const host = await open(room);
  host.send({ t: 'hello', role: 'host', secret });
  assert.deepEqual(await host.next('ready'), { t: 'ready', devices: [] });

  const device = newId();
  const token = newSecret();
  const pairing = await open(room);
  pairing.send({ t: 'pair', device, key: newSecret(), box: 'cGFpcg' });
  const request = await host.next('pair');
  assert.equal(request.from, device);
  assert.equal(request.box, 'cGFpcg');
  host.send({ t: 'allow', device, hash: sha(token) });
  await host.next('presence');
  host.send({ t: 'pair-result', to: device, box: 'b2s' });
  assert.equal((await pairing.next('pair-result')).box, 'b2s');
  assert.equal((await pairing.closed).code, 1000);

  const phone = await open(room);
  phone.send({ t: 'hello', role: 'device', device, token });
  assert.deepEqual(await phone.next('ready'), { t: 'ready', host: true });
  const presence = await host.next('presence');
  assert.deepEqual(
    presence.devices.map((d: any) => [d.id, d.online]),
    [[device, true]],
  );
  return { room, secret, host, device, token, phone };
}

test('a paired phone and its computer exchange opaque frames both ways', async () => {
  const { host, device, phone } = await pairedRoom();
  phone.send({ t: 'msg', box: 'aGVsbG8' });
  assert.deepEqual(await host.next('msg'), { t: 'msg', from: device, box: 'aGVsbG8' });
  host.send({ t: 'msg', to: device, box: 'd29ybGQ' });
  assert.deepEqual(await phone.next('msg'), { t: 'msg', box: 'd29ybGQ' });
  phone.send('ping');
  assert.equal((await phone.next('pong')).t, 'pong');
  host.ws.close();
  phone.ws.close();
});

test('only the computer that claimed a room can host it', async () => {
  const { room, host, phone } = await pairedRoom();
  const impostor = await open(room);
  impostor.send({ t: 'hello', role: 'host', secret: newSecret() });
  assert.equal((await impostor.closed).code, 4001);
  host.ws.close();
  phone.ws.close();
});

test('unknown rooms, unpaired phones and wrong tokens are refused', async () => {
  const empty = await open(newId());
  empty.send({ t: 'hello', role: 'device', device: newId(), token: newSecret() });
  assert.equal((await empty.closed).code, 4004);

  const { room, host, device, phone } = await pairedRoom();
  const stranger = await open(room);
  stranger.send({ t: 'hello', role: 'device', device: newId(), token: newSecret() });
  assert.equal((await stranger.closed).code, 4001);
  const thief = await open(room);
  thief.send({ t: 'hello', role: 'device', device, token: newSecret() });
  assert.equal((await thief.closed).code, 4001);
  host.ws.close();
  phone.ws.close();
});

test('a revoked phone is disconnected and cannot come back', async () => {
  const { room, host, device, token, phone } = await pairedRoom();
  host.send({ t: 'revoke', device });
  assert.equal((await phone.closed).code, 4001);
  assert.deepEqual((await host.next('presence')).devices, []);
  const again = await open(room);
  again.send({ t: 'hello', role: 'device', device, token });
  assert.equal((await again.closed).code, 4001);
  host.ws.close();
});

test('a phone that unpairs itself is removed from the computer', async () => {
  const { host, phone } = await pairedRoom();
  phone.send({ t: 'leave' });
  assert.equal((await phone.closed).code, 4001);
  assert.deepEqual((await host.next('presence')).devices, []);
  host.ws.close();
});

test('phones cannot pair, revoke or address other phones', async () => {
  const { host, device, phone } = await pairedRoom();
  phone.send({ t: 'allow', device: newId(), hash: sha('x') });
  assert.equal((await phone.next('error')).error, 'bad frame');
  phone.send({ t: 'revoke', device });
  assert.equal((await phone.next('error')).error, 'bad frame');
  phone.send({ t: 'msg', to: newId(), box: 'eA' });
  assert.equal((await phone.next('error')).error, 'bad frame');
  host.ws.close();
  phone.ws.close();
});

test('presence follows the computer, and frames to an offline one bounce', async () => {
  const { room, secret, host, phone } = await pairedRoom();
  host.ws.close();
  assert.deepEqual(await phone.next('presence'), { t: 'presence', host: false });
  phone.send({ t: 'msg', box: 'eA' });
  assert.deepEqual(await phone.next('undeliverable'), { t: 'undeliverable' });

  const pairing = await open(room);
  pairing.send({ t: 'pair', device: newId(), key: newSecret(), box: 'eA' });
  assert.match((await pairing.next('pair-result')).error, /offline/);

  const back = await open(room);
  back.send({ t: 'hello', role: 'host', secret });
  await back.next('ready');
  assert.deepEqual(await phone.next('presence'), { t: 'presence', host: true });
  back.ws.close();
  phone.ws.close();
});

test('oversized and malformed frames are refused', async () => {
  const { host, phone } = await pairedRoom();
  phone.send({ t: 'msg', box: 'not base64 {}' });
  assert.equal((await phone.next('error')).error, 'bad frame');
  phone.send({ t: 'msg', box: 'a'.repeat(300 * 1024) });
  assert.equal((await phone.closed).code, 1009);
  host.ws.close();
});

test('a socket that never says hello is closed', { timeout: 30_000 }, async () => {
  const idle = await open(newId());
  assert.equal((await idle.closed).code, 1008);
});

test('frames are forwarded, never stored', async () => {
  const marker = `novaconnect-marker-${newId()}`;
  const box = b64(Buffer.from(marker));
  const { host, device, phone } = await pairedRoom();
  phone.send({ t: 'msg', box });
  await host.next('msg');
  host.send({ t: 'msg', to: device, box });
  await phone.next('msg');
  host.ws.close();
  phone.ws.close();
  // Local dev keeps each Durable Object's SQLite database under .wrangler/state.
  const state = join(import.meta.dirname, '..', '.wrangler', 'state');
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else files.push(path);
    }
  };
  walk(state);
  assert.ok(files.length > 0, 'found the local state');
  for (const file of files) {
    const bytes = readFileSync(file);
    assert.ok(!bytes.includes(box) && !bytes.includes(marker), `${file} holds a forwarded frame`);
  }
});
