import assert from 'node:assert/strict';
import { test } from 'node:test';

test('the pill counts the modes that are on, and unknown shapes are left out', async () => {
  const { activeModes, drawable } = await import('../src/lib/modes.ts');
  const lite = { id: 'lite', label: 'Lite', scope: 'computer', value: 'caveman', options: [{ id: 'off', label: 'Off' }, { id: 'caveman', label: 'Caveman' }] };
  const modes = drawable([
    { id: 'plan', label: 'Plan', scope: 'session', value: true },
    { id: 'code', label: 'Code Mode', scope: 'computer', value: false },
    lite,
    { id: 'strength', label: 'Strength', scope: 'computer', value: 'full', options: [{ id: 'lite', label: 'Gentle' }, { id: 'full', label: 'Standard' }] },
    { id: 'future', label: 'A slider', scope: 'computer', value: 0.5 },
    null,
  ]);
  assert.deepEqual(modes.map((m) => m.id), ['plan', 'code', 'lite', 'strength']);
  assert.deepEqual(activeModes(modes).map((m) => m.id), ['plan', 'lite']);
  assert.deepEqual(activeModes([{ ...lite, value: 'off' }] as never), []);
  assert.deepEqual(drawable(undefined), []);
});

test('saved settings survive damage and new keys', async () => {
  const { DEFAULT_PREFS, parsePrefs } = await import('../src/lib/prefsShape.ts');
  assert.deepEqual(parsePrefs(null), DEFAULT_PREFS);
  assert.deepEqual(parsePrefs('{broken'), DEFAULT_PREFS);
  assert.deepEqual(parsePrefs('null'), DEFAULT_PREFS);
  assert.deepEqual(parsePrefs('{"haptics":false,"textSize":"constructor","still":"yes"}'), { ...DEFAULT_PREFS, haptics: false });
  assert.equal(parsePrefs('{"textSize":"large"}').textSize, 'large');
});
