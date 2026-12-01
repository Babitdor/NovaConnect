import { router, Stack } from 'expo-router';
import { memo, useCallback, useState } from 'react';
import { Animated, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { Button, Chip, DieHeader, HeaderButton, LiveDot, Rule } from '../components/ui';
import { createTask, listTasks } from '../lib/api';
import type { Task } from '../lib/api';
import { useStrike } from '../lib/motion';
import { useSession } from '../lib/session';
import { type, usePalette } from '../lib/theme';
import { useHostError } from '../lib/useHostError';
import { usePoll } from '../lib/usePoll';

/** NovaDesk's tasks (a NovaCode CLI host has one session and opens it directly). */
export default function Tasks() {
  const palette = usePalette();
  const { pairing, host } = useSession();
  const { error, fail, clear } = useHostError();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [live, setLive] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [creating, setCreating] = useState(false);
  // The first list is struck in; rows that arrive later appear still.
  const [settled, setSettled] = useState(false);

  const load = useCallback(async () => {
    if (!pairing) return;
    try {
      const listing = await listTasks(pairing);
      setTasks(listing.tasks ?? []);
      setLive(listing.liveTaskId ?? null);
      setTimeout(() => setSettled(true), 0);
      clear();
    } catch (err) {
      await fail(err);
    } finally {
      setLoaded(true);
    }
  }, [pairing, fail, clear]);

  usePoll(load, 4000, !!pairing);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const add = useCallback(async () => {
    if (!pairing) return;
    setCreating(true);
    try {
      const task = await createTask(pairing, 'From phone');
      router.push({ pathname: '/task/[id]', params: { id: task.taskId, title: 'From phone' } });
    } catch (err) {
      await fail(err);
    } finally {
      setCreating(false);
    }
  }, [pairing, fail]);

  return (
    <View style={{ flex: 1, backgroundColor: palette.ground }}>
      <Stack.Screen
        options={{
          title: host ?? 'Tasks',
          headerRight: () => <HeaderButton label="Settings" onPress={() => router.push('/settings')} />,
        }}
      />
      <FlatList
        data={tasks}
        keyExtractor={(task) => task.id}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={palette.accent} colors={[palette.accent]} />}
        ListHeaderComponent={
          <View style={styles.header}>
            <DieHeader
              die="01"
              title="Tasks"
              caption={`${tasks.length} on ${pairing?.base.replace(/^https?:\/\//, '') ?? 'this host'}`}
            />
            {host === 'NovaDesk' ? <Button label="New task" kind="ghost" busy={creating} onPress={add} /> : null}
            <Rule />
          </View>
        }
        ItemSeparatorComponent={Rule}
        ListEmptyComponent={
          loaded ? <Text style={[type.small, styles.empty, { color: palette.muted }]}>No tasks yet.</Text> : undefined
        }
        ListFooterComponent={
          error ? (
            <View style={styles.fault}>
              <LiveDot state="fault" />
              <Text style={[type.small, { color: palette.proof, flex: 1 }]}>{error} Retrying…</Text>
            </View>
          ) : undefined
        }
        renderItem={({ item, index }) => (
          <TaskRow task={item} index={index} running={item.id === live || item.state === 'running'} strike={!settled} />
        )}
      />
    </View>
  );
}

const TaskRow = memo(function TaskRow({
  task,
  index,
  running,
  strike,
}: {
  task: Task;
  index: number;
  running: boolean;
  strike: boolean;
}) {
  const palette = usePalette();
  const motion = useStrike('row', index, strike);
  const meta = [task.agent, task.model, task.items != null ? `${task.items} items` : null].filter(Boolean).join(' · ');
  return (
    <Animated.View style={motion}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${task.title || 'Untitled'}${running ? ', running' : ''}`}
        onPress={() => router.push({ pathname: '/task/[id]', params: { id: task.id, title: task.title ?? '' } })}
        style={({ pressed }) => [styles.row, pressed && { backgroundColor: palette.panel }]}
      >
        <Text style={[type.meta, { color: palette.accent }]}>{String(index + 1).padStart(2, '0')}</Text>
        <View style={styles.rowText}>
          <Text style={[type.title, styles.rowTitle, { color: palette.ink }]}>{task.title || 'Untitled'}</Text>
          {meta ? <Text style={[type.meta, { color: palette.muted }]}>{meta}</Text> : null}
        </View>
        <Chip label={running ? 'live' : task.column || task.state || 'idle'} tone={running ? 'live' : 'accent'} />
      </Pressable>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  list: { padding: 16, paddingBottom: 48 },
  header: { gap: 14, marginBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 12 },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 21, lineHeight: 25 },
  empty: { textAlign: 'center', marginTop: 48 },
  fault: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 16 },
});
