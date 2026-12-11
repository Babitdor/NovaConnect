// `npm test`: a reply is spoken in pieces, the first one short.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { pieces } from '../src/lib/sentences.ts';

test('a short reply is one piece; a long one starts with a short piece', () => {
  assert.deepEqual(pieces('Sure thing.'), ['Sure thing.']);
  const reply = 'First I checked your inbox and found three new emails. ' + 'The second one is from your bank and looks routine, with nothing that needs an answer today. '.repeat(4) + 'That is all.';
  const parts = pieces(reply);
  assert.ok(parts.length > 1);
  assert.ok(parts[0].length <= 140 + 80, 'the first piece is ready quickly');
  assert.equal(parts.join(' ').replace(/\s+/g, ' '), reply.replace(/\s+/g, ' '), 'nothing is lost or repeated');
});

test('a sentence with no break is cut at a space, not mid-word', () => {
  const run = 'word '.repeat(200).trim();
  for (const part of pieces(run)) assert.ok(!part.startsWith('ord') && !part.endsWith('wor'), part.slice(0, 12));
});
