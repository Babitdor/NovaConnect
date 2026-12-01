import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

/**
 * Run ``task`` now and every ``ms`` while the app is in the foreground. A
 * backgrounded app stops polling (no battery or network spent on a screen
 * nobody sees) and refreshes the moment it comes back.
 */
export function usePoll(task: () => Promise<void>, ms: number, enabled = true): void {
  const latest = useRef(task);
  useEffect(() => {
    latest.current = task; // the newest closure, without restarting the timer
  });

  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    let active = AppState.currentState === 'active';

    const tick = async () => {
      if (stopped || !active) return;
      try {
        await latest.current();
      } finally {
        if (!stopped && active) timer = setTimeout(tick, ms);
      }
    };

    const subscription = AppState.addEventListener('change', (state) => {
      const now = state === 'active';
      if (now && !active) {
        active = true;
        clearTimeout(timer);
        tick();
      } else if (!now) {
        active = false;
        clearTimeout(timer);
      }
    });

    tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
      subscription.remove();
    };
  }, [ms, enabled]);
}
