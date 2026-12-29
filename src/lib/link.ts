import { requireOptionalNativeModule } from 'expo';
import { AppState, Platform } from 'react-native';

import { getPref, prefsReady } from './prefs';

/**
 * "Stay connected in the background": an Android foreground service
 * (modules/nova-link) that keeps the app, and so its relay sockets, alive
 * while you are in another app. Android shows a quiet notification for it.
 *
 * It runs while there is a relay connection to keep and the setting is on.
 * Android only lets an app start one while it is in front, so a start that
 * was refused is tried again the next time the app comes back.
 */
type NovaLink = {
  start(title: string, text: string): boolean;
  stop(): void;
  addListener(event: 'tick', listener: () => void): { remove(): void };
};

// Absent on iOS, on the web, and in a build made before the module existed.
const native = Platform.OS === 'android' ? requireOptionalNativeModule<NovaLink>('NovaLink') : null;

let needed = false;
let running = false;

export function syncLink() {
  if (!native) return;
  const on = needed && getPref('stayConnected');
  if (on === running) return;
  if (on) running = native.start('NovaConnect', 'Connected to your computers');
  else {
    native.stop();
    running = false;
  }
}

/** Whether there is a relay connection to keep open. */
export function linkNeeded(on: boolean) {
  needed = on;
  syncLink();
}

/**
 * The service's ticks, every 25 s while it runs. In the background they stand
 * in for the JavaScript timers Android has stopped.
 */
export function onLinkTick(listener: () => void): () => void {
  const subscription = native?.addListener('tick', listener);
  return () => subscription?.remove();
}

prefsReady.then(syncLink);
AppState.addEventListener('change', (state) => {
  if (state === 'active') syncLink();
});
