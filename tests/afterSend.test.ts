// `npm test`: a failing reload after a send is not a failed send.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { afterSend } from '../src/lib/afterSend.ts';

test('the follow-up work never throws, whether it rejects or throws at once', async () => {
  await afterSend(() => Promise.reject(new Error('timed out')));
  await afterSend(() => {
    throw new Error('boom');
  });
  let ran = false;
  await afterSend(() => {
    ran = true;
  });
  assert.equal(ran, true);
});
