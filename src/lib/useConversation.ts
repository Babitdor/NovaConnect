import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { capabilitiesOf, readChanges, readDetailed } from './api';
import { CACHE_ROWS, readCache, writeCache } from './cache';
import type { Approval, Computer, Question } from './api';
import { getIdentity } from './identity';
import { emptyTranscript, fromMessage, merge } from './items';
import type { Item, Transcript } from './items';
import { connectionFor } from './relay';

export type Conversation = {
  items: Item[];
  title?: string;
  running: boolean;
  approvals: Approval[];
  /** Questions an agent waits on (NovaDesk); NovaCode puts its own in the transcript. */
  questions: Question[];
  /** When the running turn began (ms), from the computer when it says, else when first seen. */
  startedAt: number | null;
  loaded: boolean;
  error: string;
  refresh: () => Promise<void>;
};

/** The chat as last seen, drawn before the computer answers (see cache). */
function cached(key: string): Transcript {
  const items = key ? readCache<Item[]>(key) : null;
  return items?.length ? { items, byId: new Map(items.map((item) => [item.id, item])) } : emptyTranscript();
}

const POLL_MS = 2000;
const PUSHED_POLL_MS = 15_000; // a safety net; the computer says when something changed

/**
 * One task's live transcript. NovaCode sends only what changed since the last
 * revision and, over the relay, says when to look; NovaDesk is re-read from a
 * few items before the end (where a reply grows) every couple of seconds.
 */
export function useConversation(
  computer: Computer | null,
  taskId: string | null,
  onError: (error: unknown) => void,
): Conversation {
  const key = computer && taskId ? `${computer.id}.${taskId}` : '';
  const [transcript, setTranscript] = useState<Transcript>(() => cached(key));
  const [title, setTitle] = useState<string>();
  const [running, setRunning] = useState(false);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [pushed, setPushed] = useState(false);
  const rev = useRef(0);
  const raw = useRef<any[]>([]); // NovaDesk's messages as read; the phone drops some, so offsets count these
  const wasRunning = useRef(false);
  const current = useRef(transcript);
  const busy = useRef<Promise<void> | null>(null);
  const again = useRef(false);
  const keyRef = useRef(key);

  // A different task starts from nothing.
  useEffect(() => {
    keyRef.current = key;
    rev.current = 0;
    raw.current = [];
    wasRunning.current = false;
    current.current = cached(key);
    setTranscript(current.current);
    setApprovals([]);
    setQuestions([]);
    setStartedAt(null);
    setRunning(false);
    setTitle(undefined);
    setLoaded(false);
    setError('');
  }, [key]);

  const load = useCallback(async () => {
    if (!computer || !taskId) return;
    const mine = keyRef.current;
    try {
      const caps = await capabilitiesOf(computer);
      let next: Transcript;
      let page: { title?: string; state?: string; approvals: Approval[]; questions?: Question[]; startedAt?: number | null };
      if (caps.typed) {
        const first = rev.current === 0;
        const changes = await readChanges(computer, taskId, rev.current);
        if (keyRef.current !== mine) return;
        rev.current = changes.rev;
        // The first read, and the first after a /clear, is the whole chat: it replaces what the phone holds.
        next = merge(first || changes.cleared ? emptyTranscript() : current.current, changes.items, { sortByRev: true });
        page = changes;
      } else {
        // NovaDesk pages by position: re-read the tail, where streaming happens.
        let from = Math.max(0, raw.current.length - 3);
        let tail = await readDetailed(computer, taskId, from);
        // The chat changed above the tail, or a turn just ended and tidied it: read it all.
        if (from > 0 && (tail.messages[0]?.id !== raw.current[from]?.id || (wasRunning.current && tail.state !== 'running'))) {
          from = 0;
          tail = await readDetailed(computer, taskId, 0);
        }
        if (keyRef.current !== mine) return;
        raw.current = [...raw.current.slice(0, from), ...tail.messages];
        const items = raw.current
          .map((m, i) => fromMessage(m, `p${i}`))
          .filter((item): item is Item => item !== null);
        const same =
          items.length === current.current.items.length &&
          items.every((item, i) => JSON.stringify(item) === JSON.stringify(current.current.items[i]));
        next = same ? current.current : { items, byId: new Map(items.map((item) => [item.id, item])) };
        page = tail;
      }
      current.current = next;
      setTranscript(next);
      setTitle(page.title);
      const live = page.state === 'running';
      wasRunning.current = live;
      setRunning(live);
      setStartedAt((seen) => (live ? (page.startedAt ?? seen ?? Date.now()) : null));
      setApprovals((old) => (JSON.stringify(old) === JSON.stringify(page.approvals) ? old : page.approvals));
      const asked = Array.isArray(page.questions) ? page.questions : [];
      setQuestions((old) => (JSON.stringify(old) === JSON.stringify(asked) ? old : asked));
      setError('');
    } catch (err) {
      if (keyRef.current !== mine) return;
      setError(err instanceof Error ? err.message : String(err));
      onError(err);
    } finally {
      if (keyRef.current === mine) setLoaded(true);
    }
  }, [computer, taskId, onError]);

  /** One refresh at a time; asks made meanwhile collapse into one more. */
  const refresh = useCallback(async () => {
    if (busy.current) {
      again.current = true;
      return busy.current;
    }
    busy.current = (async () => {
      do {
        again.current = false;
        await load();
      } while (again.current);
    })().finally(() => {
      busy.current = null;
    });
    return busy.current;
  }, [load]);

  // Push: the computer says when this task changed (NovaCode over the relay).
  useEffect(() => {
    if (!computer || computer.kind !== 'relay' || !taskId) return;
    let unsubscribe = () => {};
    let gone = false;
    (async () => {
      const caps = await capabilitiesOf(computer).catch(() => null);
      if (gone || !caps?.push) return;
      const connection = connectionFor(computer, await getIdentity());
      if (gone) return;
      setPushed(true);
      const stopEvents = connection.onEvent((event) => {
        const changed = event?.changed;
        if (changed && typeof changed === 'object' && taskId in changed && changed[taskId] === rev.current) return;
        refresh();
      });
      // Pushes sent while the link was down never arrive: read what changed the moment it is back.
      let down = connection.state !== 'open';
      const stopState = connection.subscribe(() => {
        const open = connection.state === 'open';
        if (open && down) refresh();
        down = !open;
      });
      unsubscribe = () => {
        stopEvents();
        stopState();
      };
    })();
    return () => {
      gone = true;
      unsubscribe();
      setPushed(false);
    };
  }, [computer, taskId, refresh]);

  // Polling, paused in the background; slower when pushes arrive.
  useEffect(() => {
    if (!computer || !taskId) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let active = AppState.currentState === 'active';
    const tick = async () => {
      timer = null;
      if (!active) return;
      await refresh();
      if (active) timer = setTimeout(tick, pushed ? PUSHED_POLL_MS : POLL_MS);
    };
    tick();
    const subscription = AppState.addEventListener('change', (state) => {
      const now = state === 'active';
      if (now && !active) {
        active = true;
        if (!timer) tick();
      } else if (!now) {
        active = false;
        if (timer) clearTimeout(timer);
        timer = null;
      }
    });
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      subscription.remove();
    };
  }, [computer, taskId, refresh, pushed]);

  // Keep what the computer last said for the next launch, not the cached copy it replaced.
  useEffect(() => {
    if (loaded && key) writeCache(key, transcript.items.slice(-CACHE_ROWS));
  }, [loaded, key, transcript]);

  return { items: transcript.items, title, running, approvals, questions, startedAt, loaded, error, refresh };
}
