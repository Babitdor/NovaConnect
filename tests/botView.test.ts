// `npm test`: a NovaDesk bot's stored rows as the phone's chat items.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { emptyView, fold } from '../src/lib/botView.ts';

test('rows fold into items: tools finish in place, cards resolve to notices', () => {
  const rows: any[] = [
    { kind: 'user', text: 'Check my mail', from: 'voice', at: 1 },
    { kind: 'event', turn: 't1', event: { type: 'toolCall', callId: 'c1', name: 'GMAIL_FETCH', input: '{}' } },
    { kind: 'event', turn: 't1', event: { type: 'toolResult', callId: 'c1', ok: true, output: '3 new' } },
    { kind: 'event', turn: 't1', event: { type: 'messageFinal', text: 'You have 3 emails.', author: 'bot-0123456789abcdef' } },
    { kind: 'card', card: { id: 'k1', type: 'approval', title: 'Send email', asks: [], detail: '', status: 'pending' } },
    { kind: 'cardStatus', id: 'k1', status: 'always' },
    { kind: 'event', turn: 't2', event: { type: 'toolCall', callId: 'c2', name: 'search', input: '' } },
    { kind: 'event', turn: 't2', event: { type: 'turnFinished', reason: 'cancelled' } },
  ];
  const view = rows.reduce((v, row, n) => fold(v, row, n), emptyView());
  assert.deepEqual(
    view.items.map((i: any) => [i.kind, i.running ?? i.text]),
    [
      ['user', 'Check my mail'],
      ['tool', false],
      ['assistant', 'You have 3 emails.'],
      ['notice', 'Always allowed: Send email'],
      ['tool', false],
    ],
  );
  assert.equal((view.items[0] as any).voice, true);
  assert.equal((view.items[2] as any).author, null, "the bot's own agent name is not shown");
  assert.equal(view.cards.length, 0);
});

test('a question card waits only until the next message', () => {
  const asked = fold(emptyView(), { kind: 'card', card: { id: 'q', type: 'question', question: 'Which?', options: ['A'], status: 'pending' } }, 0);
  assert.equal(asked.cards.length, 1);
  assert.equal(fold(asked, { kind: 'user', text: 'A', at: 2 }, 1).cards.length, 0);
});
