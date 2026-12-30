import * as Haptics from '../../lib/haptics';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { closeSession, createSession, launchOptions, listTasks } from '../../lib/api';
import type { Computer, LaunchFolder, Task } from '../../lib/api';
import { radius, type, usePalette } from '../../lib/theme';
import { useHostError } from '../../lib/useHostError';
import { usePoll } from '../../lib/usePoll';
import { onOpened, taken } from '../../lib/notify';
import { groupSessions } from '../../lib/sessionGroups';
import { Conversation } from '../chat/Conversation';
import { Sheet } from '../Sheet';
import { IconButton } from '../ui';
import { NewSession } from './NewSession';
import { UsageButton } from './UsageButton';
import { ComputerChip, DrawerFoot, DrawerHead, EmptyPane, PaneBar, PaneCard, useTabComputer } from './shared';
import { Pressable } from '../Press';

/**
 * NovaCode: the main session and every /session new tab, each a chip; the
 * chosen one's conversation below, with everything the chat bridges offer.
 */
export function CodePane({ computers }: { computers: Computer[] }) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const panel = Math.min(360, width * 0.86);
  const [drawer, setDrawer] = useState(false);
  const { computer, choose } = useTabComputer('code', computers);
  const { fail } = useHostError();
  const [sessions, setSessions] = useState<Task[]>([]);
  const [session, setSession] = useState('cli');
  const [jobs, setJobs] = useState(0);
  // Under `nova rc` the phone opens and closes sessions; launch names who does it.
  const [launch, setLaunch] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const [folders, setFolders] = useState<LaunchFolder[] | string | null>(null);
  const [closing, setClosing] = useState<string | null>(null);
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
    setLaunch(null);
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
      setLaunch(listing.launch ?? null);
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
        body="On the computer run nova rc in a project folder (or /remote start mobile inside NovaCode), then scan the code it prints. Each Nova session shows up here."
      />
    );
  }

  const attention = sessions.some((t) => t.id !== session && ((t.approvals ?? 0) > 0 || (t.rev ?? 0) > (seen[t.id] ?? Infinity)));
  const compose = async () => {
    if (!launch) return;
    setDrawer(false);
    setComposing(true);
    setFolders(null);
    try {
      setFolders(await launchOptions(computer, launch));
    } catch (err) {
      setFolders(err instanceof Error ? err.message : String(err));
    }
  };
  const end = async (id: string) => {
    setClosing(null);
    try {
      await closeSession(computer, id);
      if (id === session) setSession('cli');
      await load();
    } catch (err) {
      fail(err);
    }
  };

  const choose_ = (id: string, rev?: number) => {
    setSession(id);
    setSeen((old) => ({ ...old, [id]: rev ?? 0 }));
    setDrawer(false);
  };

  return (
    <View style={styles.fill}>
      <PaneBar
        title="NovaCode"
        leading={<IconButton icon="menu" label="Sessions" dot={attention} onPress={() => setDrawer(true)} />}
        actions={
          <>
            <UsageButton key={session} computer={computer} session={session} />
            {launch ? <IconButton icon="plus" label="New session" onPress={compose} /> : null}
          </>
        }
      >
        <ComputerChip computer={computer} computers={computers} onChoose={choose} />
      </PaneBar>
      <PaneCard>
        <Conversation
          key={`${computer.id}:${session}`}
          computer={computer}
          taskId={session}
          host="code"
          onError={fail}
          jobs={jobs}
          empty={{ title: 'Nothing struck yet.', body: 'Message Nova, type / for commands, or attach a photo. Replies, tools and thinking appear here as they happen.' }}
        />
      </PaneCard>
      <Sheet
        open={drawer}
        onClose={() => setDrawer(false)}
        closeLabel="Close sessions"
        edge="left"
        panel={panel}
        style={[styles.drawer, { width: panel, paddingTop: insets.top + 12, backgroundColor: palette.ground, borderColor: palette.line }]}
      >
        <>
          <DrawerHead onNavigate={() => setDrawer(false)} />
          <Text style={[type.chip, { color: palette.muted }]}>SESSIONS</Text>
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.list}>
            {groupSessions(sessions).map((group) => (
              <View key={group.label ?? ''} style={styles.group}>
                {group.label ? (
                  <Text numberOfLines={1} accessibilityRole="header" style={[type.chip, styles.groupName, { color: palette.muted }]}>
                    {group.label.toUpperCase()}
                  </Text>
                ) : null}
                {group.tasks.map((task) => {
              const on = task.id === session;
              const waiting = task.approvals ?? 0;
              const unread = !on && (task.rev ?? 0) > (seen[task.id] ?? Infinity);
              if (closing === task.id) {
                return (
                  <View key={task.id} style={[styles.session, styles.confirm, { borderColor: palette.proof }]}>
                    <Text numberOfLines={1} style={[type.small, styles.grow, { color: palette.ink }]}>
                      {`End ${task.title || 'session'}? Unsaved work stays in its worktree.`}
                    </Text>
                    <IconButton icon="check" label={`End ${task.title || 'session'}`} tone="proof" onPress={() => end(task.id)} />
                    <IconButton icon="x" label="Keep it" tone="muted" onPress={() => setClosing(null)} />
                  </View>
                );
              }
              return (
                <Pressable
                  key={task.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${task.main ? 'main' : task.title || 'session'}${task.state === 'running' ? ', working' : ''}${waiting ? `, ${waiting} waiting for approval` : unread ? ', new activity' : ''}`}
                  onPress={() => choose_(task.id, task.rev)}
                  style={[styles.session, { borderColor: on ? palette.accent : 'transparent', backgroundColor: on ? palette.panel : 'transparent' }]}
                >
                  <View style={[styles.dot, { backgroundColor: task.state === 'running' ? palette.live : 'transparent', borderColor: palette.line }]} />
                  <Text numberOfLines={1} style={[type.body, styles.grow, { color: palette.ink }]}>
                    {task.main ? 'main' : task.title || 'session'}
                  </Text>
                  {waiting ? (
                    <Text style={[type.chip, styles.badge, { color: palette.ground, backgroundColor: palette.proof }]}>{`! ${waiting}`}</Text>
                  ) : unread ? (
                    <View style={[styles.unread, { backgroundColor: palette.accent }]} />
                  ) : null}
                  {task.closable ? (
                    <IconButton icon="x" label={`End ${task.title || 'session'}`} tone="muted" bordered={false} onPress={() => setClosing(task.id)} />
                  ) : null}
                </Pressable>
              );
                })}
              </View>
            ))}
            {!sessions.length ? <Text style={[type.small, { color: palette.muted }]}>No sessions yet.</Text> : null}
            {launch ? (
              <Pressable accessibilityRole="button" onPress={compose} style={[styles.session, { borderColor: palette.line }]}>
                <Text style={[type.body, { color: palette.accent }]}>+ New session</Text>
              </Pressable>
            ) : null}
          </ScrollView>
          <DrawerFoot onNavigate={() => setDrawer(false)} />
        </>
      </Sheet>
      <NewSession
        open={composing}
        onClose={() => setComposing(false)}
        folders={folders}
        onCreate={async (title, folder, worktree) => {
          if (!launch) return;
          const made = await createSession(computer, launch, title, folder, worktree);
          setComposing(false);
          await load();
          choose_(made.taskId);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  grow: { flex: 1 },
  drawer: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRightWidth: 1, borderTopRightRadius: radius.card, borderBottomRightRadius: radius.card, paddingHorizontal: 18, gap: 12 },
  list: { gap: 12, paddingBottom: 16 },
  group: { gap: 4 },
  groupName: { paddingHorizontal: 12, paddingTop: 4 },
  session: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 12, borderWidth: 1, borderRadius: radius.field },
  dot: { width: 8, height: 8, borderRadius: 4, borderWidth: 1 },
  unread: { width: 8, height: 8, borderRadius: 4 },
  confirm: { gap: 4, paddingRight: 4 },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill, overflow: 'hidden' },
});
