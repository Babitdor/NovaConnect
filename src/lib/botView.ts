/**
 * A NovaDesk bot's stored rows (src-tauri/src/bots/store.rs) as the phone's
 * chat items, plus the cards still waiting on the owner. Pure, so `npm test`
 * runs it without a phone.
 */
import type { Item } from './items';

export type Card =
  | { id: string; type: 'approval'; title: string; asks: string[]; detail: string; status: string }
  | { id: string; type: 'connect'; toolkit: string; name: string; reason: string; status: string }
  | { id: string; type: 'question'; question: string; options: string[]; status: string };
export type Entry =
  | { kind: 'user'; text: string; from?: string | null; at: number }
  | { kind: 'event'; turn: string; event: any }
  | { kind: 'post'; from: string; text: string; at: number }
  | { kind: 'card'; card: Card }
  | { kind: 'cardStatus'; id: string; status: string };
/** The transcript as the phone shows it, plus the cards still waiting on the owner. */
export type View = { items: Item[]; cards: Card[] };
export const emptyView = (): View => ({ items: [], cards: [] });

const CARD_DONE: Record<string, string> = {
  allow: 'Allowed',
  always: 'Always allowed',
  deny: 'Declined',
  skipped: 'Skipped',
  connected: 'Connected',
};
const cardLabel = (card: Card) => (card.type === 'approval' ? card.title : card.type === 'connect' ? `Connect ${card.name}` : card.question);
/** Nova names a bot's own replies after its agent; the chat already shows whose they are. */
const BOT_AGENT = /^bot[- ][0-9a-f]{16}$/i;

/** One stored row onto the view; `n` is the row's place in the transcript, for stable ids. */
export function fold(view: View, entry: Entry, n: number): View {
  const id = `r${n}`;
  const items = view.items;
  switch (entry.kind) {
    case 'user': {
      const from = entry.from && entry.from !== 'voice' ? entry.from : undefined;
      // A question waits only until the next message, which is its answer.
      return {
        items: [...items, { id, kind: 'user', text: entry.text, via: from, voice: entry.from === 'voice' }],
        cards: view.cards.filter((card) => card.type !== 'question'),
      };
    }
    case 'post':
      return { ...view, items: [...items, { id, kind: 'assistant', text: entry.text, author: entry.from }] };
    case 'card':
      return { ...view, cards: [...view.cards.filter((card) => card.id !== entry.card.id), entry.card] };
    case 'cardStatus': {
      const card = view.cards.find((c) => c.id === entry.id);
      if (!card) return view;
      return {
        items: [...items, { id, kind: 'notice', text: `${CARD_DONE[entry.status] ?? entry.status}: ${cardLabel(card)}` }],
        cards: view.cards.filter((c) => c.id !== entry.id),
      };
    }
    case 'event':
      return { ...view, items: applyEvent(items, entry.turn, entry.event, id) };
  }
}

function applyEvent(items: Item[], turn: string, event: any, id: string): Item[] {
  switch (event?.type) {
    case 'messageFinal': {
      if (!event.text?.trim()) return items;
      const author = BOT_AGENT.test(event.author ?? '') ? null : (event.author ?? null);
      return [...items, { id, kind: 'assistant', text: event.text, author }];
    }
    case 'toolCall':
      return [...items, { id: `${turn}:${event.callId}`, kind: 'tool', name: event.name, label: event.name, input: event.input, running: true }];
    case 'toolResult': {
      const key = `${turn}:${event.callId}`;
      return items.map((item) => (item.id === key && item.kind === 'tool' ? { ...item, ok: event.ok, output: event.output, running: false } : item));
    }
    case 'subagentTask':
      return [
        ...items.filter((item) => item.id !== `${turn}:${event.taskId}`),
        {
          id: `${turn}:${event.taskId}`,
          kind: 'subagent',
          agent: event.subagentType ?? 'agent',
          label: event.label ?? '',
          status: event.status,
          duration: event.durationMs != null ? event.durationMs / 1000 : null,
        },
      ];
    case 'notice':
      return [...items, { id, kind: 'notice', text: event.message, level: event.level }];
    case 'turnError':
      return [...items, { id, kind: 'error', text: event.message }];
    case 'turnFinished':
      // A turn that ended early leaves its tools unfinished; none of them is still running.
      return items.some((item) => item.kind === 'tool' && item.running && item.id.startsWith(`${turn}:`))
        ? items.map((item) => (item.kind === 'tool' && item.running && item.id.startsWith(`${turn}:`) ? { ...item, running: false } : item))
        : items;
    default:
      return items;
  }
}
