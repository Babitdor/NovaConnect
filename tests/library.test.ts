import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fileType, filesIn, libraryRows, parseDelimited, savedWhen } from '../src/lib/library.ts';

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

test('a file previews by its extension, whatever its case or folder', () => {
  assert.equal(fileType('reports/Chart.PNG').kind, 'image');
  assert.equal(fileType('notes/plan.md').kind, 'markdown');
  assert.equal(fileType('data.tsv').kind, 'table');
  assert.equal(fileType('song.mp3').mime, 'audio/mpeg');
  assert.equal(fileType('deck.pptx').kind, 'document');
  assert.deepEqual(fileType('Makefile'), { kind: 'other', mime: 'application/octet-stream', label: 'File' });
  assert.equal(fileType('blob.xyz').label, 'XYZ file');
});

test('CSV fields may quote the separator, line breaks and quotes', () => {
  const text = 'name,note\r\n"Smith, Ann","said ""hi""\nthen left"\nBob,\n';
  assert.deepEqual(parseDelimited(text, ','), [['name', 'note'], ['Smith, Ann', 'said "hi"\nthen left'], ['Bob', '']]);
  assert.deepEqual(parseDelimited('a\tb\n1\t2', '\t'), [['a', 'b'], ['1', '2']]);
  assert.equal(parseDelimited('1\n2\n3\n4', ',', 2).length, 2);
});

test('a save time reads in words, from seconds or milliseconds', () => {
  const now = Date.UTC(2026, 11, 28, 12);
  assert.equal(savedWhen(now - 30_000, now), 'just now');
  assert.equal(savedWhen((now - 5 * 60_000) / 1000, now), '5 min ago');
  assert.equal(savedWhen(now - 3 * 3_600_000, now), '3 h ago');
  assert.equal(savedWhen(now - 30 * 3_600_000, now), 'yesterday');
});