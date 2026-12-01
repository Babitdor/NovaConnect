import { router, Stack } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { Unpaired, createTask, listTasks } from '../lib/api';
import type { Task } from '../lib/api';
import { useSession } from '../lib/session';
import { mono, usePalette } from '../lib/theme';
import { usePoll } from '../lib/usePoll';

/** NovaDesk's task list (a NovaCode CLI host has one session and skips this). */
export default function Tasks() {
  const palette = usePalette();
  const { pairing, host, unpair } = useSession();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [live, setLive] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);

  const fail = useCallback(
    async (err: unknown) => {
      if (err instanceof Unpaired) {
        await unpair();
        router.replace({ pathname: '/pair', params: { reason: err.message } });
      } else {
        setError((err as Error).message);
      }
    },
    [unpair],
  );

  usePoll(
    async () => {
      if (!pairing) return;
      try {
        const listing = await listTasks(pairing);
        setTasks(listing.tasks ?? []);
        setLive(listing.liveTaskId ?? null);
        setError('');
      } catch (err) {
        await fail(err);
      } finally {
        setLoaded(true);
      }
    },
    4000,
    !!pairing,
  );

  const add = useCallback(async () => {
    if (!pairing) return;
    try {
      const task = await createTask(pairing, 'From phone');
      router.push({ pathname: '/task/[id]', params: { id: task.taskId, title: 'From phone' } });
    } catch (err) {
      await fail(err);
    }
  }, [pairing, fail]);

  return (
    <View style={{ flex: 1, backgroundColor: palette.ground }}>
      <Stack.Screen
        options={{
          title: host ?? 'Tasks',
          headerRight: () =>
            host === 'NovaDesk' ? (
              <Pressable accessibilityRole="button" accessibilityLabel="New task" onPress={add} style={styles.headerButton}>
                <Text style={[styles.headerButtonText, { color: palette.accent }]}>＋</Text>
              </Pressable>
            ) : null,
        }}
      />
      <FlatList
        data={tasks}
        keyExtractor={(task) => task.id}
        contentContainerStyle={styles.list}
        ItemSeparatorComponent={() => <View style={{ height: 1, backgroundColor: palette.line }} />}
        ListEmptyComponent={
          loaded ? <Text style={[styles.empty, { color: palette.muted }]}>No tasks yet.</Text> : undefined
        }
        ListFooterComponent={error ? <Text style={[styles.error, { color: palette.proof }]}>{error}</Text> : undefined}
        renderItem={({ item, index }) => {
          const running = item.id === live || item.state === 'running';
          const meta = [item.agent, item.model, item.items != null ? `${item.items} items` : null]
            .filter(Boolean)
            .join(' · ');
          return (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push({ pathname: '/task/[id]', params: { id: item.id, title: item.title ?? '' } })}
              style={styles.row}
            >
              <Text style={[styles.number, { color: palette.accent }]}>{String(index + 1).padStart(2, '0')}</Text>
              <View style={{ flex: 1 }}>
                <Text style={[styles.title, { color: palette.ink }]}>{item.title || 'Untitled'}</Text>
                {meta ? <Text style={[styles.meta, { color: palette.muted }]}>{meta}</Text> : null}
              </View>
              <Text style={[styles.chip, { color: running ? palette.live : palette.accent, borderColor: running ? palette.live : palette.accent }]}>
                {(running ? 'live' : item.column || item.state || '').toUpperCase()}
              </Text>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  list: { padding: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 12 },
  number: { fontFamily: mono, fontSize: 13 },
  title: { fontSize: 18 },
  meta: { fontFamily: mono, fontSize: 12, marginTop: 2 },
  chip: { borderWidth: 1, paddingHorizontal: 6, fontFamily: mono, fontSize: 11, letterSpacing: 1 },
  empty: { fontFamily: mono, textAlign: 'center', marginTop: 48 },
  error: { fontFamily: mono, fontSize: 13, marginTop: 12 },
  headerButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  headerButtonText: { fontSize: 22 },
});
