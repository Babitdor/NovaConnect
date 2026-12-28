import assert from 'node:assert/strict';
import { test } from 'node:test';

import { count, resetsIn } from '../src/lib/usage.ts';

test('token counts and reset times read short', () => {
  assert.equal(count(999), '999');
  assert.equal(count(100_900), '100.9k');
  assert.equal(resetsIn(null), '');
  assert.equal(resetsIn(10, 20_000), '');
  assert.equal(resetsIn(3 * 3600 + 1200, 0), 'resets in 3h 20m');
  assert.equal(resetsIn(2 * 86400 + 4 * 3600, 0), 'resets in 2d 4h');
});
