import assert from 'node:assert/strict';
import { test } from 'node:test';

import { filesIn, libraryRows } from '../src/lib/library.ts';

const tree = [
  { name: 'reports', size: 0, modified: 1, dir: true },
  { name: 'reports/2026', size: 0, modified: 1, dir: true },
  { name: 'reports/2026/jan.csv', size: 10, modified: 1 },
  { name: 'reports/q1.md', size: 5, modified: 1 },
  { name: 'top.txt', size: 1, modified: 1 },
];

test('every folder and file is listed, indented by depth', () => {
  const rows = libraryRows(tree, new Set());
  assert.deepEqual(rows.map((r) => [r.label, r.depth]), [['reports', 0], ['2026', 1], ['jan.csv', 2], ['q1.md', 1], ['top.txt', 0]]);
});

test('a closed folder hides what is inside it, and only that', () => {
  assert.deepEqual(libraryRows(tree, new Set(['reports/2026'])).map((r) => r.file.name), ['reports', 'reports/2026', 'reports/q1.md', 'top.txt']);
  assert.deepEqual(libraryRows(tree, new Set(['reports'])).map((r) => r.file.name), ['reports', 'top.txt']);
});

test('a folder counts the files under it at any depth', () => {
  assert.equal(filesIn(tree, 'reports'), 2);
  assert.equal(filesIn(tree, 'reports/2026'), 1);
});
