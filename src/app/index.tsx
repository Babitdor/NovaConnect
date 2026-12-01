import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { Unpaired, initialize, listTasks } from '../lib/api';
import { useSession } from '../lib/session';
import { mono, usePalette } from '../lib/theme';

/** Start: unpaired phones go to pairing; a CLI host opens its one session directly. */
export default function Start() {
  const palette = usePalette();
  const { ready, pairing, setHost, unpair } = useSession();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!ready) return;
    if (!pairing) {
      router.replace('/pair');
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        setError('');
        const host = await initialize(pairing);
        if (cancelled) return;
        setHost(host);
        if (host === 'NovaCode CLI') {
          // The CLI has one session: a list would be a needless tap.
          const listing = await listTasks(pairing);
          if (!cancelled && listing.tasks.length === 1) {
            router.replace({ pathname: '/task/[id]', params: { id: listing.tasks[0].id } });
            return;
          }
        }
        if (!cancelled) router.replace('/tasks');
      } catch (err) {
        if (cancelled) return;
        if (err instanceof Unpaired) {
          await unpair();
          router.replace({ pathname: '/pair', params: { reason: err.message } });
        } else {
          setError((err as Error).message);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ready, pairing, attempt, setHost, unpair]);

  return (
    <View style={[styles.screen, { backgroundColor: palette.ground }]}>
      <Text style={[styles.title, { color: palette.accent }]}>NovaConnect</Text>
      {error ? (
        <>
          <Text style={[styles.error, { color: palette.proof }]}>{error}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => setAttempt((n) => n + 1)}
            style={[styles.button, { backgroundColor: palette.accent }]}
          >
            <Text style={[styles.buttonText, { color: palette.ground }]}>Try again</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => router.push('/pair')} style={styles.link}>
            <Text style={[styles.linkText, { color: palette.accent }]}>Pair with another host</Text>
          </Pressable>
        </>
      ) : (
        <ActivityIndicator color={palette.accent} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 },
  title: { fontFamily: mono, fontSize: 28 },
  error: { fontFamily: mono, fontSize: 14, textAlign: 'center' },
  button: { minHeight: 44, paddingHorizontal: 20, justifyContent: 'center' },
  buttonText: { fontFamily: mono, fontWeight: '600' },
  link: { minHeight: 44, justifyContent: 'center' },
  linkText: { fontFamily: mono },
});
