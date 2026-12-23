import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import type { Computer, Host } from './api';
import { dropCache } from './cache';
import { newId } from './crypto';
import { getIdentity } from './identity';
import { unregisterPush } from './notify';
import { dropConnection } from './relay';
import type { Identity } from './relay';
import { deleteItem, getItem, setItem } from './storage';

const LIST_KEY = 'novaconnect.computers';
const CURRENT_KEY = 'novaconnect.current';
const itemKey = (id: string) => `novaconnect.computer.${id}`;
// The single pairing kept before saved computers existed.
const OLD_BASE = 'novaconnect.base';
const OLD_TOKEN = 'novaconnect.token';

type Session = {
  ready: boolean;
  computers: Computer[];
  /** The computer the screens talk to. */
  computer: Computer | null;
  host: Host | null;
  /** This phone's relay identity (null until loaded). */
  identity: Identity | null;
  setHost: (host: Host) => void;
  /** Records which kind of computer a saved one is (learned when it first answers). */
  setHostOf: (id: string, host: Host) => void;
  select: (id: string) => Promise<void>;
  add: (computer: Computer) => Promise<void>;
  /** Removes a saved computer; over the relay the phone also unpairs itself there. */
  forget: (id: string) => Promise<void>;
};

const SessionContext = createContext<Session | null>(null);

/**
 * Saved computers, each in its own keychain / keystore entry (see storage),
 * and which one is open. Relay computers share this phone's one identity.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [computers, setComputers] = useState<Computer[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [identity, setIdentity] = useState<Identity | null>(null);
  // The saved list as of now, for changes made from callbacks that outlive a render.
  const latest = useRef<Computer[]>([]);
  useEffect(() => {
    latest.current = computers;
  }, [computers]);

  const save = useCallback(async (list: Computer[]) => {
    await Promise.all(list.map((computer) => setItem(itemKey(computer.id), JSON.stringify(computer))));
    await setItem(LIST_KEY, JSON.stringify(list.map((computer) => computer.id)));
  }, []);

  useEffect(() => {
    (async () => {
      try {
        setIdentity(await getIdentity());
        const ids: string[] = JSON.parse((await getItem(LIST_KEY)) ?? '[]');
        const loaded = (await Promise.all(ids.map((id) => getItem(itemKey(id)))))
          .filter((raw): raw is string => !!raw)
          .map((raw) => JSON.parse(raw) as Computer);
        const [base, token] = await Promise.all([getItem(OLD_BASE), getItem(OLD_TOKEN)]);
        if (base && token) {
          loaded.push({ kind: 'local', id: `local-${newId()}`, name: base.replace(/^https?:\/\//, ''), base, token });
          await save(loaded);
          await Promise.all([deleteItem(OLD_BASE), deleteItem(OLD_TOKEN)]);
        }
        latest.current = loaded;
        setComputers(loaded);
        const current = await getItem(CURRENT_KEY);
        setCurrentId(loaded.some((c) => c.id === current) ? current : (loaded[0]?.id ?? null));
      } finally {
        setReady(true);
      }
    })();
  }, [save]);

  const computer = computers.find((c) => c.id === currentId) ?? null;

  const select = useCallback(async (id: string) => {
    await setItem(CURRENT_KEY, id);
    setCurrentId(id);
  }, []);

  const add = useCallback(
    async (next: Computer) => {
      // Pairing the same computer again replaces its entry.
      const list = [...latest.current.filter((c) => c.id !== next.id), next];
      latest.current = list;
      await save(list);
      setComputers(list);
      await select(next.id);
    },
    [save, select],
  );

  const forget = useCallback(
    async (id: string) => {
      const gone = latest.current.find((c) => c.id === id);
      if (gone?.kind === 'relay') await unregisterPush(gone);
      const list = latest.current.filter((c) => c.id !== id);
      latest.current = list;
      await save(list);
      await deleteItem(itemKey(id));
      dropCache(id);
      setComputers(list);
      if (currentId === id) {
        const next = list[0]?.id ?? null;
        if (next) await setItem(CURRENT_KEY, next);
        else await deleteItem(CURRENT_KEY);
        setCurrentId(next);
      }
      if (gone?.kind === 'relay') await dropConnection(gone, await getIdentity(), true);
    },
    [currentId, save],
  );

  const setHostOf = useCallback(
    (id: string, host: Host) => {
      setComputers((list) => {
        if (!list.some((c) => c.id === id && c.host !== host)) return list;
        const next = list.map((c) => (c.id === id ? { ...c, host } : c));
        save(next).catch(() => {});
        return next;
      });
    },
    [save],
  );

  const setHost = useCallback(
    (host: Host) => {
      if (computer) setHostOf(computer.id, host);
    },
    [computer, setHostOf],
  );

  const value = useMemo(
    () => ({ ready, computers, computer, host: computer?.host ?? null, identity, setHost, setHostOf, select, add, forget }),
    [ready, computers, computer, identity, setHost, setHostOf, select, add, forget],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession must be used inside SessionProvider');
  return session;
}
