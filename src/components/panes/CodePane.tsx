import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { listTasks } from '../../lib/api';
import type { Computer, Task } from '../../lib/api';
import { type, usePalette } from '../../lib/theme';
import { useHostError } from '../../lib/useHostError';
import { usePoll } from '../../lib/usePoll';
import { onOpened, taken } from '../../lib/notify';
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
  const [jobs, setJobs] = useState(0);
  // The revision each session was last seen at: a session that moved on since shows a dot.
  const [seen, setSeen] = useState<Record<string, number>>({});
  const approvalsBefore = useRef(0);
  // The session a tapped notification asked for, on another computer.
  const [wanted, setWanted] = useState<string | null>(null);
  // Another computer starts from its main session.
  const [shownFor, setShownFor] = useState(computer?.id);
  if (shownFor !== computer?.id) {
    setShownFor(computer?.id);
    setSessions([]);
    setSession(wanted ?? 'cli');
    setWanted(null);
    setSeen({});
    setJobs(0);
  }

  useEffect(
    () =>
      onOpened((opened) => {
        if (opened.tab !== 'code' || !computers.some((c) => c.id === opened.computer)) return;
        taken();
        if (opened.computer === computer?.id) setSession(opened.item ?? 'cli');
        else {
          setWanted(opened.item ?? null);
          choose(opened.computer);
        }
      }),
    [computers, computer, choose],
  );

  const load = useCallback(async () => {
    if (!computer) return;
    try {
      const listing = await listTasks(computer);
      const tasks = listing.tasks ?? [];
      setSessions(tasks);
      setJobs(listing.jobs ?? 0);
      setSeen((old) => {
        const next = { ...old };
        for (const t of tasks) if (next[t.id] === undefined || t.id === session) next[t.id] = t.rev ?? 0;
        return next;
      });
      // An approval waiting in another session is felt, not just seen.
      const elsewhere = tasks.filter((t) => t.id !== session).reduce((sum, t) => sum + (t.approvals ?? 0), 0);
      if (elsewhere > approvalsBefore.current) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      approvalsBefore.current = elsewhere;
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
            const waiting = task.approvals ?? 0;
            const unread = !on && (task.rev ?? 0) > (seen[task.id] ?? Infinity);
            return (
              <Pressable
                key={task.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${task.title}${task.state === 'running' ? ', working' : ''}${waiting ? `, ${waiting} waiting for approval` : unread ? ', new activity' : ''}`}
                onPress={() => {
                  setSession(task.id);
                  setSeen((old) => ({ ...old, [task.id]: task.rev ?? 0 }));
                }}
                style={[styles.session, { borderColor: on ? palette.accent : palette.line, backgroundColor: on ? palette.accent : 'transparent' }]}
              >
                {task.state === 'running' ? <View style={[styles.dot, { backgroundColor: on ? palette.ground : palette.live }]} /> : null}
                <Text numberOfLines={1} style={[type.chip, { color: on ? palette.ground : palette.ink }]}>
                  {(task.main ? 'main' : task.title || 'session').toUpperCase()}
                </Text>
                {waiting ? (
                  <Text style={[type.chip, styles.badge, { color: palette.ground, backgroundColor: palette.proof }]}>{`! ${waiting}`}</Text>
                ) : unread ? (
                  <View style={[styles.unread, { backgroundColor: on ? palette.ground : palette.accent }]} />
                ) : null}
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
        jobs={jobs}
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
  unread: { width: 7, height: 7, borderRadius: 4 },
  badge: { paddingHorizontal: 4 },
});
