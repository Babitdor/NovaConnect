// `npm test`: the transcript model both hosts feed.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { diffLines, emptyTranscript, fromMessage, imagePath, matchCommands, withImageReads, withTodos, merge, numberedDiff, rowsOf, skillName, skillText, toolCounts, toolRunTitle, toolSummary, toolTitle } from '../src/lib/items.ts';

test('NovaCode changes merge by id, in creation order, and deletions remove', () => {
  let t = merge(emptyTranscript(), [
    { id: '2', kind: 'tool', label: 'ls', running: true, rev: 2 },
    { id: '1', kind: 'assistant', text: 'Hi', rev: 1 },
  ], { sortByRev: true });
  assert.deepEqual(t.items.map((i) => i.id), ['1', '2']);
  const same = merge(t, [{ id: '1', kind: 'assistant', text: 'Hi', rev: 1 }], { sortByRev: true });
  assert.equal(same, t, 'nothing changed: the same object, so nothing re-renders');
  t = merge(t, [{ id: '2', kind: 'tool', label: 'ls', running: false, ok: true, rev: 3 }, { id: '10', kind: 'assistant', text: 'Done', rev: 4 }], { sortByRev: true });
  assert.deepEqual(t.items.map((i) => i.id), ['1', '2', '10'], '10 comes after 2, not before');
  assert.equal((t.byId.get('2') as any).ok, true);
  t = merge(t, [{ id: '1', kind: 'assistant', deleted: true }], { sortByRev: true });
  assert.deepEqual(t.items.map((i) => i.id), ['2', '10']);
});

test("NovaDesk's detailed messages become items", () => {
  assert.deepEqual(fromMessage({ id: 'a', role: 'thinking', text: 'hmm', active: true }, 'x'), { id: 'a', kind: 'thinking', text: 'hmm', active: true });
  assert.deepEqual(fromMessage({ id: 'b', role: 'tool', label: 'Bash', input: 'ls', output: '', ok: null, finished: false }, 'x'), {
    id: 'b', kind: 'tool', label: 'Bash', input: 'ls', output: '', ok: null, running: true, truncated: false,
  });
  assert.equal(fromMessage({ role: 'user', text: 'go', steered: true }, 'p3')?.id, 'p3');
  assert.equal(fromMessage({ role: 'mystery' }, 'x'), null);
});

test('slash commands match by prefix first, and only while typing the command', () => {
  const menu = [{ command: 'goal', description: '' }, { command: 'browser_use', description: '' }, { command: 'use', description: '' }];
  assert.deepEqual(matchCommands(menu, '/us').map((c) => c.command), ['use', 'browser_use']);
  assert.deepEqual(matchCommands(menu, '/browser-u').map((c) => c.command), ['browser_use']);
  assert.deepEqual(matchCommands(menu, '/goal ship it'), []);
  assert.deepEqual(matchCommands(menu, 'goal'), []);
});

test('diffs are coloured line by line and tools summarise their edit', () => {
  assert.deepEqual(diffLines('@@ -1 +1 @@\n-a\n+b\n c').map((l) => l.tone), ['hunk', 'remove', 'add', 'plain']);
  assert.equal(toolSummary({ id: '1', kind: 'tool', label: 'edit_file(a.py)', path: 'a.py', diff: '+x', added: 2, removed: 1 }), 'a.py · +2 −1');
  assert.equal(toolSummary({ id: '1', kind: 'tool', label: 'ls(.)' }), 'ls(.)');
});

test('runs of tool calls fold into one row; single calls stay as they are', async () => {
  const { rowsOf, toolRunSummary } = await import('../src/lib/items.ts');
  const items: any[] = [
    { id: '1', kind: 'user', text: 'go' },
    { id: '2', kind: 'tool', label: 'ls', ok: true, duration: 0.5 },
    { id: '3', kind: 'tool', label: 'grep', ok: false, duration: 1.2 },
    { id: '4', kind: 'tool', label: 'pytest', running: true },
    { id: '5', kind: 'assistant', text: 'ok' },
    { id: '6', kind: 'tool', label: 'cat', ok: true },
  ];
  const rows = rowsOf(items);
  assert.deepEqual(rows.map((r) => ('steps' in r ? r.steps.map((t) => t.id) : r.item.id)), ['1', ['2', '3', '4'], '5', '6']);
  assert.equal(rows[1].index, 1);
  const summary = toolRunSummary((rows[1] as any).steps);
  assert.deepEqual(summary, { running: true, failed: 1, text: 'pytest', seconds: 1.7 });
  assert.equal(toolRunSummary((rows[1] as any).steps.slice(0, 2)).text, '2 done · 1 failed');
});

test('reasoning between tool calls folds into the run; reasoning alone stays', async () => {
  const { rowsOf, toolsOf } = await import('../src/lib/items.ts');
  const think = (id: string) => ({ id, kind: 'thinking' as const, text: 'hmm' });
  const tool = (id: string) => ({ id, kind: 'tool' as const, label: 'eval', ok: true });
  const rows = rowsOf([
    { id: 'u', kind: 'user', text: 'go' },
    think('t1'), tool('a'), think('t2'), tool('b'), think('t3'),
    { id: 'r', kind: 'assistant', text: 'done' },
    think('t4'),
    { id: 'r2', kind: 'assistant', text: 'more' },
    think('t5'), tool('c'),
  ]);
  assert.deepEqual(rows.map((r) => ('steps' in r ? r.steps.map((s) => s.id) : r.item.id)), ['u', ['t1', 'a', 't2', 'b', 't3'], 'r', 't4', 'r2', ['t5', 'c']]);
  assert.deepEqual(toolsOf((rows[1] as any).steps).map((t) => t.id), ['a', 'b']);
  // A run with no tool call unfolds, each step keeping its own place.
  const alone = rowsOf([think('x'), think('y'), { id: 'z', kind: 'assistant', text: '' }]);
  assert.deepEqual(alone.map((r) => [r.key, r.index]), [['x', 0], ['y', 1], ['z', 2]]);
});

test('elapsed time reads as m:ss, or h:mm:ss past an hour', async () => {
  const { formatElapsed } = await import('../src/lib/useElapsed.ts');
  assert.equal(formatElapsed(42_000), '0:42');
  assert.equal(formatElapsed(63_000), '1:03');
  assert.equal(formatElapsed(3_800_000), '1:03:20');
});

test("an older NovaCode's status line is not shown as a second reply", async () => {
  const { fromMessage, isStatusLine } = await import('../src/lib/items.ts');
  const working = '`NOVA · main · fix it`\n\n⚙️ **Working** · 1 tool · 0:12\n\n**Recent tools**\n⏳ `read_file(a.py)`\n✍️ Here is the answer';
  const done = '✅ **Done** · 2 tools · 0:40\n\n> **🔧 Tools**\n> ✓ `ls(.)`';
  const plain = '⚙️ **Working** · 0:00\n✍️ Hi';
  for (const text of [working, done, plain, '⏹ **Stopped** · 0:03']) {
    assert.equal(isStatusLine(text), true, text);
    assert.equal(fromMessage({ role: 'notice', text }, 'p1'), null);
  }
  assert.ok(fromMessage({ role: 'notice', text: 'Session **Docs** connected.' }, 'p2'));
  assert.ok(fromMessage({ role: 'assistant', text: '✅ **Done** is how I mark it' }, 'p3'), 'only notices are filtered');
});

test('the activity strip counts running subagents, the latest plan, running tools and jobs', async () => {
  const { activityOf, activityLine } = await import('../src/lib/items.ts');
  const items: any[] = [
    { id: '1', kind: 'todos', todos: [{ content: 'old', status: 'pending' }] },
    { id: '2', kind: 'subagent', agent: 'explore', label: 'a', status: 'done' },
    { id: '3', kind: 'subagent', agent: 'serena', label: 'b', status: 'running' },
    { id: '4', kind: 'todos', todos: [{ content: 'x', status: 'completed' }, { content: 'y', status: 'in_progress' }] },
    { id: '5', kind: 'tool', label: 'ls', running: true },
    { id: '6', kind: 'tool', label: 'cat', running: false, ok: true },
  ];
  const activity = activityOf(items);
  assert.equal(activity.subagents[0].id, '3', 'running subagents first');
  assert.equal(activity.plan?.id, '4', 'the newest plan');
  assert.equal(activityLine(activity, 2), '1 agent running · plan 1/2 · 1 tool · 2 jobs');
  assert.equal(activityLine(activityOf([]), 0), 'nothing running');
});

test('a diff is numbered from its hunk header: old lines -n, new lines +n, context by the new file', () => {
  const lines = numberedDiff('--- a/x.ts\n+++ b/x.ts\n@@ -10,3 +10,3 @@\n keep\n-old\n+new\n tail\n');
  assert.deepEqual(
    lines.map((l) => [l.number, l.text, l.tone]),
    [
      ['10', 'keep', 'plain'],
      ['-11', 'old', 'remove'],
      ['+11', 'new', 'add'],
      ['12', 'tail', 'plain'],
    ],
  );
  assert.deepEqual(numberedDiff('+a\n-b').map((l) => l.number), ['+', '-']);
});

test('tool counts prefer the host figures and fall back to the diff; an edit is titled by its file', () => {
  const edit = { id: '1', kind: 'tool' as const, label: 'Edit', path: 'src/a/Composer.tsx', diff: '@@ -1 +1,2 @@\n-x\n+y\n+z' };
  assert.deepEqual(toolCounts([edit]), { added: 2, removed: 1 });
  assert.deepEqual(toolCounts([{ ...edit, added: 5, removed: 0 }]), { added: 5, removed: 0 });
  assert.equal(toolTitle(edit), 'Edited Composer.tsx');
  assert.equal(toolTitle({ id: '2', kind: 'tool', label: 'npm test' }), 'npm test');
});
test('a run of tool calls reads as words, by kind in first-seen order, with failures noted', () => {
  const tool = (id: string, name: string, extra = {}) => ({ id, kind: 'tool' as const, name, label: name, ...extra });
  assert.equal(
    toolRunTitle([tool('1', 'Edit', { diff: '+a' }), tool('2', 'Grep', { ok: false }), tool('3', 'Bash'), tool('4', 'Bash')]),
    'Edited a file, searched files (1 failed), ran 2 commands',
  );
});
test('a tool that read an image file is found from its (possibly clipped) input', () => {
  assert.equal(imagePath({ label: 'Read', input: '{"file_path":"C:\\\\shots\\\\a.PNG","limit":5' }), 'C:\\shots\\a.PNG');
  assert.equal(imagePath({ label: 'read_file', input: '{"path": "docs/x.jpeg"}' }), 'docs/x.jpeg');
  assert.equal(imagePath({ label: 'view_image', input: '/tmp/y.jpg' }), '/tmp/y.jpg');
  assert.equal(imagePath({ label: 'Read', input: '{"file_path":"notes.md"}' }), null);
  assert.equal(imagePath({ label: 'Bash', input: '{"command":"open a.png","path":"a.png"}' }), null);
});

test('image reads show after their run of tools, once per path, and never for a failed read', () => {
  const tool = (id: string, input: string, extra = {}) => ({ id, kind: 'tool' as const, label: 'Read', input, ok: true, ...extra });
  const out = withImageReads([
    tool('t1', '{"file_path":"a.png"}'),
    tool('t2', '{"file_path":"notes.md"}'),
    tool('t3', '{"file_path":"bad.png"}', { ok: false }),
    { id: 'm', kind: 'assistant', text: 'Here' },
    tool('t4', '{"file_path":"a.png"}'),
    tool('t5', '{"file_path":"b.jpg"}', { running: true }),
  ], 'desk:task1');
  assert.deepEqual(out.map((i) => i.id), ['t1', 't2', 't3', 't1:image', 'm', 't4', 't5']);
  const image = out[3];
  assert.ok(image.kind === 'image' && image.image === 'desk:task1:a.png' && image.compact);
});

test('a skill load stands alone in the chat, named, with Nova\'s header dropped', () => {
  const tool = (id: string, label: string, input: string) => ({ id, kind: 'tool' as const, label, input, ok: true });
  const rows = rowsOf([tool('a', 'Read', '{}'), tool('s', 'skills_load', '{"name":"ponytail"}'), tool('b', 'Bash', '{}'), tool('c', 'Bash', '{}')]);
  assert.deepEqual(rows.map((row) => ('steps' in row ? `run:${row.steps.length}` : row.item.id)), ['a', 's', 'run:2']);
  assert.equal(skillName({ ...tool('x', 'Skill', '{"skill":"pdf"}') }), 'pdf');
  assert.equal(skillName({ ...tool('x', 'Builder · skills_load', 'oops') }), 'skill');
  assert.equal(skillName({ ...tool('x', 'shown label', '{"name":"n"}'), name: 'skills_load' }), 'n');
  assert.equal(skillName(tool('x', 'read_file', '{"name":"n"}')), null);
  assert.equal(skillText('Skill: ponytail\nPath: /s/SKILL.md\n\n# Ponytail\nBe lazy.'), '# Ponytail\nBe lazy.');
});

test('screenshots a tool saved or returned inline show too, and a plan tool becomes the plan card', () => {
  const tool = (id: string, extra: object) => ({ id, kind: 'tool' as const, label: 'x', ok: true, ...extra });
  const out = withImageReads([
    tool('turn:c1', { name: 'playwright_browser_take_screenshot', input: '{\n  "filename": "after.png"\n}' }),
    tool('turn:c2', { name: 'browser_capture', input: '{}', output: '{"path": "C:\\\\caps\\\\browser-1.png", "bytes": 5}' }),
    tool('turn:c3', { name: 'computer_screenshot', input: '{}', output: '{"type": "image_url", "image_url": {"url": "data:image/png;base64,iVBOR' }),
    tool('turn:c4', { name: 'shell', input: '{}', output: 'saved [image: /tmp/nova/shot.png]' }),
  ], 'bot:b1');
  assert.deepEqual(out.filter((i) => i.kind === 'image').map((i) => i.kind === 'image' && i.image), [
    'bot:b1:after.png', 'bot:b1:C:\\caps\\browser-1.png', 'bot:b1:call:c3', 'bot:b1:/tmp/nova/shot.png',
  ]);
  // A desk task's inline image was cut off on the way: nothing to fetch.
  assert.equal(withImageReads([tool('t', { input: '{}', output: 'data:image/png;base64,AAA' })], 'desk:t1').length, 1);

  const [plan] = withTodos([tool('p', {
    label: 'Builder · write_todos',
    input: '{"todos": [{"content": "Audit \\"it\\"", "status": "completed"}, {"status": "in_progress", "content": "Fix"}, {"content": "Cut o',
  })]);
  assert.ok(plan.kind === 'todos');
  assert.deepEqual(plan.todos, [{ content: 'Audit "it"', status: 'completed' }, { content: 'Fix', status: 'in_progress' }]);
  const [codex] = withTodos([tool('q', { name: 'update_plan', input: '{"plan":[{"step":"Ship","status":"pending"}]}' })]);
  assert.ok(codex.kind === 'todos' && codex.todos[0].content === 'Ship');
  assert.equal(withTodos([tool('r', { name: 'read_file', input: '{"content":"x"}' })])[0].kind, 'tool');
});
