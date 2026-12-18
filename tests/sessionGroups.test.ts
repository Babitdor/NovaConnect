import assert from 'node:assert/strict';
import test from 'node:test';

import { groupSessions } from '../src/lib/sessionGroups.ts';

const task = (id: string, group?: string) => ({ id, group, title: id });

test('one NovaCode shows the plain list it always did', () => {
  const groups = groupSessions([task('cli', 'app'), task('t1', 'app')]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].label, null);
  assert.deepEqual(groups[0].tasks.map((t) => t.id), ['cli', 't1']);
});

test('an older NovaCode that sends no group is one plain list too', () => {
  const groups = groupSessions([task('cli'), task('t1')]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].label, null);
});

test('several NovaCodes each get a header, in the order they came', () => {
  const groups = groupSessions([task('cli', 'app'), task('t1', 'app'), task('7:cli', 'lib'), task('7:t2', 'lib')]);
  assert.deepEqual(groups.map((g) => g.label), ['app', 'lib']);
  assert.deepEqual(groups[0].tasks.map((t) => t.id), ['cli', 't1']);
  assert.deepEqual(groups[1].tasks.map((t) => t.id), ['7:cli', '7:t2']);
});

test('sessions of one NovaCode stay together even when the list interleaves', () => {
  const groups = groupSessions([task('cli', 'app'), task('7:cli', 'lib'), task('t1', 'app')]);
  assert.deepEqual(groups.map((g) => g.tasks.map((t) => t.id)), [['cli', 't1'], ['7:cli']]);
});

test('no sessions is no groups', () => {
  assert.deepEqual(groupSessions([]), []);
});
