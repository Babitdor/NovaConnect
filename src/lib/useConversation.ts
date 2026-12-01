import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { capabilitiesOf, readChanges, readDetailed } from './api';
import type { Approval, Computer } from './api';
import { getIdentity } from './identity';
import { emptyTranscript, fromMessage, merge } from './items';
import type { Item, Transcript } from './items';
import { connectionFor } from './relay';

export type Conversation = {
  items: Item[];
  title?: string;
  running: boolean;
  approvals: Approval[];
  /** When the running turn began (ms), from the computer when it says, else when first seen. */
  startedAt: number | null;
  loaded: boolean;
  error: string;
  refresh: () => Promise<void>;
};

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
  const [transcript, setTranscript] = useState<Transcript>(emptyTranscript);
  const [title, setTitle] = useState<string>();
  const [running, setRunning] = useState(false);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [pushed, setPushed] = useState(false);
  const rev = useRef(0);
  const current = useRef(transcript);
  const busy = useRef<Promise<void> | null>(null);
  const again = useRef(false);
  const key = computer && taskId ? `${computer.id}:${taskId}` : '';
  const keyRef = useRef(key);

  // A different task starts from nothing.
  useEffect(() => {
    keyRef.current = key;
    rev.current = 0;
    current.current = emptyTranscript();
    setTranscript(current.current);
    setApprovals([]);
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
      let page: { title?: string; state?: string; approvals: Approval[]; startedAt?: number | null };
      if (caps.typed) {
        const changes = await readChanges(computer, taskId, rev.current);
        if (keyRef.current !== mine) return;
        rev.current = changes.rev;
        next = merge(current.current, changes.items, { sortByRev: true });
        page = changes;
      } else {
        // NovaDesk pages by position: re-read the tail, where streaming happens.
        const from = Math.max(0, current.current.items.length - 3);
        const tail = await readDetailed(computer, taskId, from);
        if (keyRef.current !== mine) return;
        const fresh = tail.messages
          .map((m, i) => fromMessage(m, `p${from + i}`))
          .filter((item): item is Item => item !== null);
        const kept = current.current.items.slice(0, from);
        const items = [...kept, ...fresh];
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
      setRunning(live);
      setStartedAt((seen) => (live ? (page.startedAt ?? seen ?? Date.now()) : null));
      setApprovals((old) => (JSON.stringify(old) === JSON.stringify(page.approvals) ? old : page.approvals));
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
      unsubscribe = connection.onEvent((event) => {
        const changed = event?.changed;
        if (changed && typeof changed === 'object' && taskId in changed && changed[taskId] === rev.current) return;
        refresh();
      });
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

  return { items: transcript.items, title, running, approvals, startedAt, loaded, error, refresh };
}
