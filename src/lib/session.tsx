import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import type { Host } from './api';
import type { Pairing } from './pairing';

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

/** The pairing (host and token), kept in the platform keychain / keystore. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [host, setHost] = useState<Host | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const [base, token] = await Promise.all([
          SecureStore.getItemAsync(BASE_KEY),
          SecureStore.getItemAsync(TOKEN_KEY),
        ]);
        if (base && token) setPairing({ base, token });
      } finally {
        setReady(true);
      }
    })();
  }, []);

  const pair = useCallback(async (next: Pairing) => {
    await SecureStore.setItemAsync(BASE_KEY, next.base);
    await SecureStore.setItemAsync(TOKEN_KEY, next.token);
    setHost(null);
    setPairing(next);
  }, []);

  const unpair = useCallback(async () => {
    await Promise.all([
      SecureStore.deleteItemAsync(BASE_KEY),
      SecureStore.deleteItemAsync(TOKEN_KEY),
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
