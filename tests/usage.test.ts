import assert from 'node:assert/strict';
import { test } from 'node:test';

import { count, headline, resetsIn } from '../src/lib/usage.ts';

test('token counts and reset times read short', () => {
  assert.equal(count(999), '999');
  assert.equal(count(100_900), '100.9k');
  assert.equal(resetsIn(null), '');
  assert.equal(resetsIn(10, 20_000), '');
  assert.equal(resetsIn(3 * 3600 + 1200, 0), 'resets in 3h 20m');
  assert.equal(resetsIn(2 * 86400 + 4 * 3600, 0), 'resets in 2d 4h');
});

test('the ring shows the context window first, else the fullest limit', () => {
  const plans = [{ name: 'Claude', windows: [{ label: '5-hour', used: 0.2, resetsAt: null }, { label: 'Weekly', used: 0.6, resetsAt: null }] }];
  assert.equal(headline(undefined), null);
  assert.equal(headline({ plans: [] }), null);
  assert.equal(headline({ plans }), 0.6);
  assert.equal(headline({ plans, context: { title: 'main', used: 50, window: 200 } }), 0.25);
});
