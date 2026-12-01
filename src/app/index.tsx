import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { BootPress } from '../components/BootPress';
import type { Milestone } from '../components/BootPress';
import { Button } from '../components/ui';
import { Unpaired, initialize, listTasks } from '../lib/api';
import { useSession } from '../lib/session';
import { usePalette } from '../lib/theme';

type Step = 'pairing' | 'host' | 'session';

/**
 * Start: the boot press states what is really happening (pairing found, host
 * answering, session opened), then a CLI host opens its one session directly
 * and NovaDesk opens its task list. Unpaired phones go to pairing.
 */
export default function Start() {
  const palette = usePalette();
  const { ready, pairing, setHost, unpair } = useSession();
  const [done, setDone] = useState<Step[]>([]);
  const [fault, setFault] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!ready) return;
    if (!pairing) {
      router.replace('/pair');
      return;
    }
    let cancelled = false;
    (async () => {
      setFault('');
      setDone(['pairing']);
      try {
        const host = await initialize(pairing);
        if (cancelled) return;
        setHost(host);
        setDone(['pairing', 'host']);
        if (host === 'NovaCode CLI') {
          const listing = await listTasks(pairing);
          if (cancelled) return;
          setDone(['pairing', 'host', 'session']);
          if (listing.tasks.length === 1) {
            router.replace({ pathname: '/task/[id]', params: { id: listing.tasks[0].id } });
            return;
          }
        }
        router.replace('/tasks');
      } catch (err) {
        if (cancelled) return;
        if (err instanceof Unpaired) {
          await unpair();
          router.replace({ pathname: '/pair', params: { reason: err.message } });
        } else {
          setFault((err as Error).message);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ready, pairing, attempt, setHost, unpair]);

  const state = (step: Step): Milestone['state'] =>
    done.includes(step) ? 'done' : fault && !done.includes(step) ? 'fault' : 'pending';
  const milestones: Milestone[] = [
    { label: ready ? (pairing ? 'Pairing found' : 'No pairing yet') : 'Reading pairing', state: state('pairing') },
    { label: pairing ? `Host ${pairing.base.replace(/^https?:\/\//, '')}` : 'Host', state: state('host') },
    { label: 'Session', state: state('session') },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: palette.ground }}>
      <BootPress milestones={milestones} detail={fault} />
      {fault ? (
        <View style={styles.actions}>
          <Button label="Try again" onPress={() => setAttempt((n) => n + 1)} />
          <Button label="Pair again" kind="ghost" onPress={() => router.push('/pair')} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  actions: { position: 'absolute', left: 24, right: 24, bottom: 48, gap: 10 },
});
