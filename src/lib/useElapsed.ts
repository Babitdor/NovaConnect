import { useEffect, useState } from 'react';

/** "0:42" or "1:03:20" since `since` (ms), ticking each second; "" when not running. */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export function useElapsed(since: number | null): string {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (since == null) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [since]);
  return since == null ? '' : formatElapsed(now - since);
}

/** The same clock for a host that only says whether a turn runs, not since when:
 *  it counts from the moment `running` turns true. */
export function useRunClock(running: boolean): string {
  const [text, setText] = useState('');
  useEffect(() => {
    if (!running) return;
    const began = Date.now();
    const timer = setInterval(() => setText(formatElapsed(Date.now() - began)), 1000);
    return () => {
      clearInterval(timer);
      setText('');
    };
  }, [running]);
  return running ? text || '0:00' : '';
}
