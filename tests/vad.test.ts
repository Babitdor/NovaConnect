// `npm test`: a call hears when a turn starts and ends, whatever the room's noise.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { startVad, stepVad } from '../src/lib/vad.ts';

const run = (levels: number[]) => {
  let vad = startVad();
  for (const [i, db] of levels.entries()) {
    const step = stepVad(vad, db, 100);
    vad = step.vad;
    if (step.done) return { at: i, spoke: step.spoke };
  }
  return null;
};
const room = (db: number, n: number) => Array(n).fill(db);

test('speech then a pause ends the turn; a quiet room never does', () => {
  const turn = run([...room(-60, 5), ...room(-20, 8), ...room(-60, 14)]);
  assert.ok(turn?.spoke);
  assert.equal(run(room(-60, 100)), null, 'silence alone does not end a listen');
});

test('a noisy room still hears speech above its own noise, and a cough is not a turn', () => {
  assert.ok(run([...room(-35, 5), ...room(-15, 8), ...room(-35, 14)])?.spoke);
  const cough = run([...room(-60, 5), -20, ...room(-60, 14)]);
  assert.equal(cough?.spoke, false);
});

test('a turn that begins talking at once (no quiet room sample) still ends at the first real pause', () => {
  // Spoke from the very first reading, so the room was never heard quiet.
  const levels = [...room(-18, 8), ...room(-55, 14), ...room(-18, 8), ...room(-55, 14)];
  const turn = run(levels);
  assert.ok(turn?.spoke, 'the second phrase is heard and its pause ends the turn');
});

test('a loud talker in a noisy room ends their turn', () => {
  // Noise at -38 dB, speech peaking near -6: the end is judged against the speech, not only the noise.
  assert.ok(run([...room(-38, 5), ...room(-6, 10), ...room(-34, 14)])?.spoke);
});

test('a level that never changes is still counted in time', () => {
  assert.ok(run([...room(-60, 5), ...room(-20, 5), ...room(-160, 14)])?.spoke);
});

test('automatic gain: background that gets louder once you stop talking still ends the turn', () => {
  // Quiet at the start (-55), speech near -10, then the phone raises the gain: -34 steady.
  const turn = run([...room(-55, 6), ...room(-10, 10), ...room(-34, 20)]);
  assert.ok(turn?.spoke, 'the turn is sent, not left waiting for a silence that never comes');
});

test('a turn that never goes quiet is sent after its limit', () => {
  const turn = run([...room(-55, 5), ...room(-20, 400)]);
  assert.ok(turn?.spoke);
});
