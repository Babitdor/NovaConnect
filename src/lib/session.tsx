import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import type { Host } from './api';
import type { Pairing } from './pairing';
import { deleteItem, getItem, setItem } from './storage';

const BASE_KEY = 'novaconnect.base';
const TOKEN_KEY = 'novaconnect.token';

type Session = {
  ready: boolean;
  pairing: Pairing | null;
  host: Host | null;
  setHost: (host: Host) => void;
  pair: (pairing: Pairing) => Promise<void>;
  unpair: () => Promise<void>;
};

const SessionContext = createContext<Session | null>(null);

/** The pairing (host and token), kept in the platform keychain / keystore (see storage). */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [host, setHost] = useState<Host | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const [base, token] = await Promise.all([
          getItem(BASE_KEY),
          getItem(TOKEN_KEY),
        ]);
        if (base && token) setPairing({ base, token });
      } finally {
        setReady(true);
      }
    })();
  }, []);

  const pair = useCallback(async (next: Pairing) => {
    await setItem(BASE_KEY, next.base);
    await setItem(TOKEN_KEY, next.token);
    setHost(null);
    setPairing(next);
  }, []);

  const unpair = useCallback(async () => {
    await Promise.all([
      deleteItem(BASE_KEY),
      deleteItem(TOKEN_KEY),
    ]);
    setHost(null);
    setPairing(null);
  }, []);

  const value = useMemo(
    () => ({ ready, pairing, host, setHost, pair, unpair }),
    [ready, pairing, host, pair, unpair],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession must be used inside SessionProvider');
  return session;
}
