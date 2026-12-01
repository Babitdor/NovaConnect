import assert from 'node:assert/strict';
import { test } from 'node:test';

import { allowed, expired, fresh, parse, same, sha256hex, spend } from '../src/logic.ts';

const id = 'A'.repeat(22);
const secret = 'b'.repeat(43);

test('hellos need well-formed ids and 256-bit secrets', () => {
  assert.deepEqual(parse(JSON.stringify({ t: 'hello', role: 'host', secret })), { t: 'hello', role: 'host', secret });
  assert.equal(parse(JSON.stringify({ t: 'hello', role: 'host', secret: 'short' })), null);
  assert.equal(parse(JSON.stringify({ t: 'hello', role: 'device', device: 'x', token: secret })), null);
  assert.equal(parse(JSON.stringify({ t: 'hello', role: 'admin', secret })), null);
  assert.equal(parse('not json'), null);
  assert.equal(parse('[1]'), null);
});

test('boxes are opaque base64url, nothing else', () => {
  assert.ok(parse(JSON.stringify({ t: 'msg', box: 'abc_-' })));
  assert.equal(parse(JSON.stringify({ t: 'msg', box: '{"text":"hi"}' })), null);
  assert.equal(parse(JSON.stringify({ t: 'msg', box: 'abc', to: '../x' })), null);
});

test('each role sends only its own frames', () => {
  const msgTo = parse(JSON.stringify({ t: 'msg', to: id, box: 'a' }))!;
  const msg = parse(JSON.stringify({ t: 'msg', box: 'a' }))!;
  const allow = parse(JSON.stringify({ t: 'allow', device: id, hash: 'f'.repeat(64) }))!;
  const revoke = parse(JSON.stringify({ t: 'revoke', device: id }))!;
  assert.ok(allowed('host', msgTo) && allowed('host', allow) && allowed('host', revoke));
  assert.ok(!allowed('host', msg), 'a host must name the phone');
  assert.ok(allowed('device', msg));
  assert.ok(!allowed('device', msgTo), 'phones only talk to their computer');
  assert.ok(!allowed('device', allow) && !allowed('device', revoke), 'phones cannot pair or revoke others');
  assert.ok(!allowed('new', msg) && !allowed('pair', msg), 'nothing is routed before hello');
});

test('the token bucket allows a burst and then throttles', () => {
  const att = fresh(0);
  let passed = 0;
  for (let i = 0; i < 100; i++) if (spend(att, 0)) passed++;
  assert.equal(passed, 60);
  assert.ok(spend(att, 1000), 'refills over time');
});

test('unauthenticated sockets and stale pairings expire', () => {
  assert.ok(!expired(fresh(0), 5_000));
  assert.ok(expired(fresh(0), 11_000));
  assert.ok(!expired({ ...fresh(0), role: 'pair' }, 60_000));
  assert.ok(expired({ ...fresh(0), role: 'pair' }, 181_000));
  assert.ok(!expired({ ...fresh(0), role: 'host' }, 1e9));
});

test('hashes compare in constant time and match Python and Rust', async () => {
  assert.equal(await sha256hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.ok(same('ab', 'ab') && !same('ab', 'ac') && !same('ab', 'abc'));
});
