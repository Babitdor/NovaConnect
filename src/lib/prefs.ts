import { useSyncExternalStore } from 'react';

import { DEFAULT_PREFS, parsePrefs } from './prefsShape';
import type { Prefs } from './prefsShape';
import { getItem, setItem } from './storage';

/** The app's own settings: one saved record, read anywhere (also outside React). */
const KEY = 'novaconnect.prefs';
let prefs = DEFAULT_PREFS;
const listeners = new Set<() => void>();
const publish = (next: Prefs) => {
  prefs = next;
  listeners.forEach((listener) => listener());
};

/** Settles once the saved settings are in place (or could not be read). */
export const prefsReady: Promise<void> = getItem(KEY).then(
  (raw) => publish(parsePrefs(raw)),
  () => {},
);

export const getPref = <K extends keyof Prefs>(key: K): Prefs[K] => prefs[key];

export function setPref<K extends keyof Prefs>(key: K, value: Prefs[K]): void {
  publish({ ...prefs, [key]: value });
  setItem(KEY, JSON.stringify(prefs)).catch(() => {});
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function usePref<K extends keyof Prefs>(key: K): Prefs[K] {
  return useSyncExternalStore(
    subscribe,
    () => prefs[key],
    () => prefs[key],
  );
}
