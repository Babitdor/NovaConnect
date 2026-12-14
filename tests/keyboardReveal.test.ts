import assert from 'node:assert/strict';
import test from 'node:test';

import { coveredBy, revealDelta, REVEAL_GAP } from '../src/lib/keyboardReveal.ts';

// A 800 px window whose keyboard starts at 500: the room for a field is 0..500.
const visible = { top: 0, bottom: 500 };

test('a field already clear of the keyboard is left alone', () => {
  assert.equal(revealDelta({ top: 200, bottom: 250 }, visible), 0);
});

test('a field under the keyboard scrolls up to a gap above it', () => {
  // Bottom edge at 600: 100 over, plus the gap.
  assert.equal(revealDelta({ top: 550, bottom: 600 }, visible), 100 + REVEAL_GAP);
});

test('a field that just touches the keyboard still gets its gap', () => {
  assert.equal(revealDelta({ top: 450, bottom: 500 }, visible), REVEAL_GAP);
});

test('a field that slid under the top scrolls back down to it', () => {
  assert.equal(revealDelta({ top: -30, bottom: 20 }, { top: 0, bottom: 500 }), -30 - REVEAL_GAP);
});

test('a multi-line box that grew keeps its bottom edge in view', () => {
  const small = revealDelta({ top: 300, bottom: 400 }, visible);
  const grown = revealDelta({ top: 300, bottom: 560 }, visible);
  assert.equal(small, 0);
  assert.equal(grown, 560 + REVEAL_GAP - 500);
});

test('a field taller than the room shows its bottom, where the caret is', () => {
  assert.equal(revealDelta({ top: 100, bottom: 900 }, visible), 900 + REVEAL_GAP - 500);
});

test('a custom gap is honoured', () => {
  assert.equal(revealDelta({ top: 450, bottom: 500 }, visible, 0), 0);
  assert.equal(revealDelta({ top: 450, bottom: 500 }, visible, 40), 40);
});

test('the keyboard covers only the part of a view below its top', () => {
  assert.equal(coveredBy({ top: 0, bottom: 800 }, 500), 300);
  // A parent that already lifted the view above the keyboard leaves nothing to cover.
  assert.equal(coveredBy({ top: 0, bottom: 500 }, 500), 0);
  assert.equal(coveredBy({ top: 0, bottom: 400 }, 500), 0);
});
