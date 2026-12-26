import { useCallback, useRef, useState } from 'react';

import { readModes, setMode } from './api';
import type { Computer } from './api';
import type { Mode } from './modes';
import { usePoll } from './usePoll';

const POLL_MS = 20_000; // a change made at the computer shows here soon after

/**
 * A session's modes, and a way to change one. Empty until the computer lists
 * them, and for good on one too old to: the pill then does not show.
 */
export function useModes(computer: Computer, taskId: string, running: boolean) {
  const [modes, setModes] = useState<Mode[]>([]);
  const [changing, setChanging] = useState('');
  const [error, setError] = useState('');
  // The newest request wins; nothing is re-read while a change is on its way.
  const latest = useRef(0);
  const busy = useRef(false);

  const load = useCallback(async () => {
    if (busy.current) return;
    const mine = ++latest.current;
    try {
      const next = await readModes(computer, taskId);
      if (mine === latest.current) setModes((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
    } catch {
      // Offline, or too old to have modes: what was known stays.
    }
  }, [computer, taskId]);
  // A new interval polls at once, so what a turn locks is re-read as it starts and ends.
  usePoll(load, running ? POLL_MS : POLL_MS / 2);

  const change = useCallback(
    /** True once the computer took the change. */
    async (mode: Mode, value: boolean | string): Promise<boolean> => {
      if (busy.current) return false;
      busy.current = true;
      const mine = ++latest.current;
      const put = (to: boolean | string) => setModes((list) => list.map((m) => (m.id === mode.id ? { ...m, value: to } : m)));
      setChanging(mode.id);
      setError('');
      put(value); // the switch moves with the finger, and back if the computer refuses
      try {
        const next = await setMode(computer, taskId, mode.id, value);
        if (mine === latest.current) setModes(next);
        return true;
      } catch (err) {
        put(mode.value);
        setError(err instanceof Error ? err.message : String(err));
        return false;
      } finally {
        busy.current = false;
        setChanging('');
      }
    },
    [computer, taskId],
  );

  const clearError = useCallback(() => setError(''), []);
  return { modes, changing, error, clearError, load, change };
}
