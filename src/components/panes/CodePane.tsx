import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { listTasks } from '../../lib/api';
import type { Computer, Task } from '../../lib/api';
import { type, usePalette } from '../../lib/theme';
import { useHostError } from '../../lib/useHostError';
import { usePoll } from '../../lib/usePoll';
import { Conversation } from '../chat/Conversation';
import { ComputerChip, EmptyPane, useTabComputer } from './shared';

/**
 * NovaCode: the main session and every /session new tab, each a chip; the
 * chosen one's conversation below, with everything the chat bridges offer.
 */
export function CodePane({ computers }: { computers: Computer[] }) {
  const palette = usePalette();
  const { computer, choose } = useTabComputer('code', computers);
  const { fail } = useHostError();
  const [sessions, setSessions] = useState<Task[]>([]);
  const [session, setSession] = useState('cli');
  // Another computer starts from its main session.
  const [shownFor, setShownFor] = useState(computer?.id);
  if (shownFor !== computer?.id) {
    setShownFor(computer?.id);
    setSessions([]);
    setSession('cli');
  }

  const load = useCallback(async () => {
    if (!computer) return;
    try {
      const listing = await listTasks(computer);
      setSessions(listing.tasks ?? []);
      // A closed session falls back to the main one.
      if (!listing.tasks?.some((t) => t.id === session)) setSession(listing.tasks?.[0]?.id ?? 'cli');
    } catch {
      // The conversation shows connection errors; the chips just keep what they had.
    }
  }, [computer, session]);
  usePoll(load, 5000, !!computer);

  if (!computer) {
    return (
      <EmptyPane
        title="NovaCode, on the go."
        body="In NovaCode run /remote start mobile, then scan the code it prints. Each Nova session shows up here."
      />
    );
  }

  return (
    <View style={styles.fill}>
      <View style={[styles.bar, { borderColor: palette.line }]}>
        <ComputerChip computer={computer} computers={computers} onChoose={choose} />
      </View>
      {sessions.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={[styles.sessions, { borderColor: palette.line }]} contentContainerStyle={styles.sessionRow}>
          {sessions.map((task) => {
            const on = task.id === session;
            return (
              <Pressable
                key={task.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${task.title}${task.state === 'running' ? ', working' : ''}`}
                onPress={() => setSession(task.id)}
                style={[styles.session, { borderColor: on ? palette.accent : palette.line, backgroundColor: on ? palette.accent : 'transparent' }]}
              >
                {task.state === 'running' ? <View style={[styles.dot, { backgroundColor: on ? palette.ground : palette.live }]} /> : null}
                <Text numberOfLines={1} style={[type.chip, { color: on ? palette.ground : palette.ink }]}>
                  {(task.main ? 'main' : task.title || 'session').toUpperCase()}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}
      <Conversation
        key={`${computer.id}:${session}`}
        computer={computer}
        taskId={session}
        host="code"
        onError={fail}
        empty={{ title: 'Nothing struck yet.', body: 'Message Nova, type / for commands, or attach a photo. Replies, tools and thinking appear here as they happen.' }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, borderBottomWidth: 1, zIndex: 10 },
  sessions: { borderBottomWidth: 1, flexGrow: 0 },
  sessionRow: { gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
  session: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, minHeight: 36, paddingHorizontal: 12, maxWidth: 200 },
  dot: { width: 6, height: 6 },
});
