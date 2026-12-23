import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { BootPress } from '../components/BootPress';
import type { Milestone } from '../components/BootPress';
import { capabilitiesOf } from '../lib/api';
import { useSession } from '../lib/session';
import { usePalette } from '../lib/theme';

type Step = 'pairing' | 'host' | 'session';
const REACH_MS = 4000;

/**
 * Start: the boot press states what is really happening (computers found, which
 * of them answer, the app opening), then the NovaCode and NovaDesk tabs. A
 * computer that does not answer in time does not hold the app back: its tab
 * says so. With no computer yet, pairing opens.
 */
export default function Start() {
  const palette = usePalette();
  const { ready, computers, setHostOf } = useSession();
  const [done, setDone] = useState<Step[]>([]);
  const [answered, setAnswered] = useState(0);

  useEffect(() => {
    if (!ready) return;
    if (!computers.length) {
      router.replace('/pair');
      return;
    }
    // Every computer's kind is saved from an earlier launch: open now, let them
    // answer in the background, and show each chat from the phone's copy meanwhile.
    if (computers.every((computer) => computer.host)) {
      for (const computer of computers) capabilitiesOf(computer).then((caps) => setHostOf(computer.id, caps.host), () => {});
      router.replace('/home');
      return;
    }
    let cancelled = false;
    (async () => {
      setDone(['pairing']);
      let count = 0;
      const ask = computers.map((computer) =>
        capabilitiesOf(computer)
          .then((caps) => {
            setHostOf(computer.id, caps.host);
            count += 1;
            if (!cancelled) setAnswered(count);
          })
          .catch(() => {}),
      );
      await Promise.race([Promise.all(ask), new Promise((resolve) => setTimeout(resolve, REACH_MS))]);
      if (cancelled) return;
      setDone(['pairing', 'host', 'session']);
      setTimeout(() => !cancelled && router.replace('/home'), 250);
    })();
    return () => {
      cancelled = true;
    };
    // Boot once per launch; saved details changing underneath must not restart it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  const state = (step: Step): Milestone['state'] => (done.includes(step) ? 'done' : 'pending');
  const plural = (n: number) => `${n} ${n === 1 ? 'computer' : 'computers'}`;
  const milestones: Milestone[] = [
    { label: ready ? `${plural(computers.length)} paired` : 'Reading pairings', state: state('pairing') },
    { label: done.includes('host') ? `${answered} of ${computers.length} answering` : 'Reaching them', state: state('host') },
    { label: 'NovaCode · NovaDesk', state: state('session') },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: palette.ground }}>
      <BootPress milestones={milestones} detail="" />
    </View>
  );
}
