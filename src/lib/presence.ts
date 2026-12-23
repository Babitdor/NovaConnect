import { useMemo, useSyncExternalStore } from 'react';

import type { Computer } from './api';
import { connectionFor } from './relay';
import type { Identity, RelayState } from './relay';

export type Presence = { state: RelayState; hostOnline: boolean; error: string; everOpened: boolean };

const none = () => () => {};

/** A relay computer's live presence (null for a local one), updated as frames arrive. */
export function usePresence(computer: Computer | null, identity: Identity | null): Presence | null {
  const connection = useMemo(
    () => (computer?.kind === 'relay' && identity ? connectionFor(computer, identity) : null),
    [computer, identity],
  );
  const snapshot = useSyncExternalStore(
    (onChange) => {
      if (!connection) return none();
      const unsubscribe = connection.subscribe(onChange);
      return () => {
        unsubscribe();
      };
    },
    () => (connection ? `${connection.state}\n${connection.hostOnline ? 1 : 0}\n${connection.everOpened ? 1 : 0}\n${connection.error}` : ''),
  );
  if (!connection) return null;
  const [state, online, opened, ...error] = snapshot.split('\n');
  return { state: state as RelayState, hostOnline: online === '1', everOpened: opened === '1', error: error.join('\n') };
}
