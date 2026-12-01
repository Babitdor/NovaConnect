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
  const { ready, computer, computers, setHost, forget } = useSession();
  const [done, setDone] = useState<Step[]>([]);
  const [fault, setFault] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!ready) return;
    if (!computer) {
      router.replace('/pair');
      return;
    }
    let cancelled = false;
    (async () => {
      setFault('');
      setDone(['pairing']);
      try {
        const host = await initialize(computer);
        if (cancelled) return;
        setHost(host);
        setDone(['pairing', 'host']);
        if (host === 'NovaCode CLI') {
          const listing = await listTasks(computer);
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
          await forget(computer.id);
          router.replace({ pathname: computers.length > 1 ? '/settings' : '/pair', params: { reason: err.message } });
        } else {
          setFault((err as Error).message);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // Re-run only when another computer is opened, not when its saved details change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, computer?.id, attempt]);

  const state = (step: Step): Milestone['state'] =>
    done.includes(step) ? 'done' : fault && !done.includes(step) ? 'fault' : 'pending';
  const milestones: Milestone[] = [
    { label: ready ? (computer ? 'Pairing found' : 'No pairing yet') : 'Reading pairing', state: state('pairing') },
    { label: computer ? `${computer.kind === 'relay' ? 'Relay' : 'Host'} ${computer.name}` : 'Host', state: state('host') },
    { label: 'Session', state: state('session') },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: palette.ground }}>
      <BootPress milestones={milestones} detail={fault} />
      {fault ? (
        <View style={styles.actions}>
          <Button label="Try again" onPress={() => setAttempt((n) => n + 1)} />
          <Button label="Computers" kind="ghost" onPress={() => router.push('/settings')} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  actions: { position: 'absolute', left: 24, right: 24, bottom: 48, gap: 10 },
});
