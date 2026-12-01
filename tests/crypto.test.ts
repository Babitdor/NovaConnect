// `npm test`: the app's crypto against the vectors NovaCode and NovaDesk test too,
// and the pairing link parser. expo-crypto is native, so Node's generator stands in.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mock, test } from 'node:test';

mock.module('expo-crypto', { namedExports: { getRandomBytes: (n: number) => new Uint8Array(randomBytes(n)) } });
const c = await import('../src/lib/crypto.ts');
const { parsePairingLink } = await import('../src/lib/pairing.ts');

const range = (from: number) => Uint8Array.from({ length: 32 }, (_, i) => from + i);
const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');

test('the shared vectors match Python and Rust', () => {
  const host = range(0);
  const device = range(32);
  assert.equal(c.b64e(c.publicKey(host)), 'j0DFrbaPJWJK5bIU6nZ6bslNgp09e14a0bpvPiE4KF8');
  const secret = c.shared(device, c.publicKey(host));
  assert.equal(c.b64e(secret), 'lmOqHal-hIqRSkNtBBY9-7iRePEH8bW3ftOFQgM4KFQ');
  const { key, code } = c.pairMaterial(secret, range(64), 'AAAAAAAAAAAAAAAAAAAAAA', 'BBBBBBBBBBBBBBBBBBBBBB');
  assert.equal(hex(key), '14b363af332cda50c8f8e0bf63c77d751ce4792a0cac5491a0852519fc0bf288');
  assert.equal(code, '596 843');
  assert.equal(
    hex(c.sessionKey(secret, 'AAAAAAAAAAAAAAAAAAAAAA', 'BBBBBBBBBBBBBBBBBBBBBB')),
    '95b94d68b215d65e26ebf6a5fa0e434c62d0452a0acd7d6aeacaa54a7421f08e',
  );
  assert.equal(c.sha256hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('sealed envelopes open once, in one direction, with the right key', () => {
  const key = c.random(32);
  const box = c.seal(key, 'h2d', { rpc: { id: 1 } });
  const replay = new c.Replay();
  assert.deepEqual(c.unseal(key, 'h2d', box, replay), { rpc: { id: 1 } });
  assert.throws(() => c.unseal(key, 'h2d', box, replay), /replayed/);
  assert.throws(() => c.unseal(key, 'd2h', c.seal(key, 'h2d', {}), new c.Replay()));
  assert.throws(() => c.unseal(c.random(32), 'h2d', c.seal(key, 'h2d', {}), new c.Replay()));
});

test('pairing links: relay and local, nothing else', () => {
  const k = 'k'.repeat(43);
  const relay = parsePairingLink(
    `novaconnect://pair?v=1&r=https%3A%2F%2Frelay.example.com&h=${'h'.repeat(22)}&k=${k}&s=${'s'.repeat(43)}&n=Desk+PC`,
  );
  assert.deepEqual(relay, {
    kind: 'relay',
    relay: 'https://relay.example.com',
    hostId: 'h'.repeat(22),
    hostKey: k,
    secret: 's'.repeat(43),
    name: 'Desk PC',
  });
  assert.equal(parsePairingLink(`novaconnect://pair?r=http%3A%2F%2Fevil.example&h=${'h'.repeat(22)}&k=${k}&s=${k}`), null, 'no plain http relays');
  assert.equal(parsePairingLink(`novaconnect://pair?r=https%3A%2F%2Fx.dev&h=short&k=${k}&s=${k}`), null);
  assert.deepEqual(parsePairingLink('http://192.168.1.20:47801/#token=' + 't'.repeat(43)), {
    kind: 'local',
    base: 'http://192.168.1.20:47801',
    token: 't'.repeat(43),
  });
  assert.equal(parsePairingLink('https://example.com'), null);
});
