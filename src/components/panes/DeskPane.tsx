import * as Haptics from '../../lib/haptics';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Input } from '../Input';
import { KeyboardScroll } from '../KeyboardScroll';
import { archiveTask, createAgentTask, listTasks, pinTask, renameTask } from '../../lib/api';
import { readCache, writeCache } from '../../lib/cache';
import type { Computer, Project, Task } from '../../lib/api';
import { fonts, radius, type, usePalette } from '../../lib/theme';
import { useHostError } from '../../lib/useHostError';
import { usePoll } from '../../lib/usePoll';
import { onOpened, taken } from '../../lib/notify';
import { Conversation } from '../chat/Conversation';
import { Button, Chip, IconButton } from '../ui';
import { UsageButton } from './UsageButton';
import { ComputerChip, DrawerFoot, DrawerHead, EmptyPane, PaneBar, PaneCard, useTabComputer } from './shared';
import { Sheet } from '../Sheet';
import { Pressable } from '../Press';

const AGENTS: { id: string; name: string }[] = [
  { id: '', name: 'Default' },
  { id: 'nova', name: 'Nova' },
  { id: 'claude', name: 'Claude Code' },
  { id: 'codex', name: 'Codex' },
  { id: 'pi', name: 'Pi Agent' },
  { id: 'opencode', name: 'OpenCode' },
  { id: 'commandcode', name: 'CommandCode' },
  { id: 'hermes', name: 'Hermes' },
];

/** NovaDesk: a sidebar of tasks, and the chosen task's conversation. */
export function DeskPane({ computers }: { computers: Computer[] }) {
  const { computer, choose } = useTabComputer('desk', computers);
  const { fail } = useHostError();
  // The task list and the open task as last seen, so the chat draws before the computer answers.
  type Seen = { tasks: Task[]; taskId: string | null };
  const seenOn = (id?: string) => (id ? readCache<Seen>(`${id}.desk`) : null);
  const [tasks, setTasks] = useState<Task[]>(() => seenOn(computer?.id)?.tasks ?? []);
  const [live, setLive] = useState<string | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [openFolder, setOpenFolder] = useState<string | null>(null);
  const [taskId, setTaskId] = useState<string | null>(() => seenOn(computer?.id)?.taskId ?? null);
  const [drawer, setDrawer] = useState(false);
  const [composing, setComposing] = useState(false);
  // The task a tapped notification asked for, on another computer.
  const [wanted, setWanted] = useState<string | null>(null);
  // Another computer starts from its own tasks.
  const [shownFor, setShownFor] = useState(computer?.id);
  if (shownFor !== computer?.id) {
    setShownFor(computer?.id);
    const seen = seenOn(computer?.id);
    setTasks(seen?.tasks ?? []);
    setTaskId(wanted ?? seen?.taskId ?? null);
    setWanted(null);
  }
  useEffect(() => {
    if (computer && taskId) writeCache(`${computer.id}.desk`, { tasks, taskId });
  }, [computer, tasks, taskId]);
  useEffect(
    () =>
      onOpened((opened) => {
        if (opened.tab !== 'desk' || !computers.some((c) => c.id === opened.computer)) return;
        taken();
        if (opened.computer === computer?.id) setTaskId(opened.item ?? null);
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
      const list = listing.tasks ?? [];
      setTasks(list);
      setLive(listing.liveTaskId ?? null);
      setProjects(listing.projects ?? []);
      setOpenFolder(listing.workspace ?? null);
      setTaskId((current) => (current && list.some((t) => t.id === current) ? current : (listing.activeId ?? list[0]?.id ?? null)));
    } catch (err) {
      fail(err);
    }
  }, [computer, fail]);
  usePoll(load, 4000, !!computer);

  if (!computer) {
    return (
      <EmptyPane
        title="NovaDesk, in your pocket."
        body="In NovaDesk open Settings → Connections → NovaConnect app, connect and scan the code. Your tasks show up here."
      />
    );
  }

  const task = tasks.find((t) => t.id === taskId);

  return (
    <View style={styles.fill}>
      <PaneBar
        title={task?.title || 'NovaDesk'}
        leading={<IconButton icon="menu" label="Tasks" onPress={() => setDrawer(true)} />}
        actions={
          <>
            <UsageButton computer={computer} />
            <IconButton icon="plus" label="New task" onPress={() => setComposing(true)} />
          </>
        }
      >
        <ComputerChip computer={computer} computers={computers} onChoose={choose} />
      </PaneBar>
      <PaneCard>
      {taskId ? (
        <Conversation
          key={`${computer.id}:${taskId}`}
          computer={computer}
          taskId={taskId}
          host="desk"
          onError={fail}
          empty={{ title: 'A blank task.', body: 'Send the first message to start it on NovaDesk.' }}
          projects={projects}
        />
      ) : (
        <View style={styles.center}>
          <Button label="Start a task" onPress={() => setComposing(true)} />
        </View>
      )}
      </PaneCard>
      <Drawer
        open={drawer}
        onClose={() => setDrawer(false)}
        tasks={tasks}
        live={live}
        current={taskId}
        computer={computer}
        onSelect={(id) => {
          setTaskId(id);
          setDrawer(false);
        }}
        onChanged={load}
        onNew={() => {
          setDrawer(false);
          setComposing(true);
        }}
      />
      <NewTask
        open={composing}
        onClose={() => setComposing(false)}
        projects={projects}
        openFolder={openFolder}
        onCreate={async (title, agent, folder) => {
          const created = await createAgentTask(computer, title, agent || undefined, folder || undefined);
          setComposing(false);
          await load();
          setTaskId(created.taskId);
        }}
      />
    </View>
  );
}

function Drawer({
  open,
  onClose,
  tasks,
  live,
  current,
  computer,
  onSelect,
  onChanged,
  onNew,
}: {
  open: boolean;
  onClose: () => void;
  tasks: Task[];
  live: string | null;
  current: string | null;
  computer: Computer;
  onSelect: (id: string) => void;
  onChanged: () => Promise<void>;
  onNew: () => void;
}) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const panel = Math.min(360, width * 0.86);
  const [query, setQuery] = useState('');
  const [acting, setActing] = useState<string | null>(null);
  const [renaming, setRenaming] = useState('');
  const [note, setNote] = useState('');

  // Closing forgets a half-made edit.
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (!open) {
      setActing(null);
      setNote('');
    }
  }

  const sections = useMemo(() => {
    const q = query.trim().toLowerCase();
    const visible = tasks.filter((t) => !q || (t.title ?? '').toLowerCase().includes(q));
    const running = visible.filter((t) => t.id === live || t.state === 'running');
    const pinned = visible.filter((t) => t.pinned && !running.includes(t));
    const rest = visible.filter((t) => !running.includes(t) && !pinned.includes(t));
    return [
      { title: 'Working', tasks: running },
      { title: 'Pinned', tasks: pinned },
      { title: 'Tasks', tasks: rest },
    ].filter((s) => s.tasks.length);
  }, [tasks, live, query]);

  const act = async (work: () => Promise<unknown>) => {
    setNote('');
    try {
      await work();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setActing(null);
      await onChanged();
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      closeLabel="Close tasks"
      edge="left"
      panel={panel}
      style={[styles.drawer, { width: panel, paddingTop: insets.top + 12, backgroundColor: palette.ground, borderColor: palette.line }]}
    >
      <>
        <DrawerHead onNavigate={onClose} />
        <View style={styles.drawerHead}>
          <Text style={[type.title, { color: palette.ink }]}>Tasks</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="New task" onPress={onNew} style={[styles.newButton, { backgroundColor: palette.accent }]}>
            <Text style={[type.chip, { color: palette.ground }]}>+ NEW</Text>
          </Pressable>
        </View>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search tasks"
          placeholderTextColor={palette.muted}
          accessibilityLabel="Search tasks"
          style={[styles.search, { color: palette.ink, borderColor: palette.line, backgroundColor: palette.panel }]}
        />
        {note ? <Text style={[type.meta, { color: palette.proof }]}>{note}</Text> : null}
        <KeyboardScroll contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
          {sections.map((section) => (
            <View key={section.title} style={styles.section}>
              <Text style={[type.chip, { color: palette.muted }]}>{section.title.toUpperCase()}</Text>
              {section.tasks.map((task) => {
                const on = task.id === current;
                const running = task.id === live || task.state === 'running';
                return (
                  <View key={task.id}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                      accessibilityHint="Long-press for rename, pin and archive"
                      onPress={() => onSelect(task.id)}
                      onLongPress={() => {
                        Haptics.selectionAsync().catch(() => {});
                        setActing(task.id);
                        setRenaming(task.title ?? '');
                      }}
                      style={[styles.task, { borderColor: on ? palette.accent : 'transparent', backgroundColor: on ? palette.panel : 'transparent' }]}
                    >
                      <View style={[styles.dot, { backgroundColor: running ? palette.live : 'transparent', borderColor: palette.line }]} />
                      <View style={styles.grow}>
                        <Text numberOfLines={1} style={[type.small, { color: palette.ink }]}>
                          {task.pinned ? '◆ ' : ''}
                          {task.title || 'Untitled'}
                        </Text>
                        <Text numberOfLines={1} style={[type.meta, { color: palette.muted }]}>
                          {[task.agent, folderName(task.workspace), task.column, `${task.items ?? 0} items`].filter(Boolean).join(' · ')}
                        </Text>
                      </View>
                      {running ? <Chip label="live" tone="live" /> : null}
                    </Pressable>
                    {acting === task.id ? (
                      <View style={[styles.actions, { borderColor: palette.line }]}>
                        <Input
                          value={renaming}
                          onChangeText={setRenaming}
                          accessibilityLabel="Task title"
                          style={[styles.search, { color: palette.ink, borderColor: palette.line, backgroundColor: palette.panel }]}
                        />
                        <View style={styles.actionRow}>
                          <ActionButton label="Rename" onPress={() => act(() => renameTask(computer, task.id, renaming.trim() || 'Untitled'))} />
                          <ActionButton label={task.pinned ? 'Unpin' : 'Pin'} onPress={() => act(() => pinTask(computer, task.id, !task.pinned))} />
                          <ActionButton label="Archive" danger onPress={() => act(() => archiveTask(computer, task.id))} />
                        </View>
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          ))}
          {!sections.length ? <Text style={[type.small, { color: palette.muted }]}>{query ? 'No task matches.' : 'No tasks yet.'}</Text> : null}
        </KeyboardScroll>
        <DrawerFoot onNavigate={onClose} />
      </>
    </Sheet>
  );
}

function ActionButton({ label, onPress, danger = false }: { label: string; onPress: () => void; danger?: boolean }) {
  const palette = usePalette();
  const color = danger ? palette.proof : palette.accent;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={[styles.action, { borderColor: color }]}>
      <Text style={[type.chip, { color }]}>{label.toUpperCase()}</Text>
    </Pressable>
  );
}

/** The last part of a folder path, for compact labels. */
function folderName(path?: string | null): string {
  return path ? (path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? path) : '';
}

function NewTask({
  open,
  onClose,
  onCreate,
  projects,
  openFolder,
}: {
  open: boolean;
  onClose: () => void;
  onCreate: (title: string, agent: string, folder: string) => Promise<void>;
  projects: Project[];
  openFolder: string | null;
}) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const [title, setTitle] = useState('');
  const [agent, setAgent] = useState('');
  // '' means the folder NovaDesk has open when the task runs.
  const [folder, setFolder] = useState('');
  const folders = [
    ...(openFolder ? [{ root: '', name: `Open folder · ${folderName(openFolder)}` }] : []),
    ...projects.filter((p) => p.root !== openFolder),
  ];
  const chosen = folder || (openFolder ? '' : (projects[0]?.root ?? ''));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  const create = async () => {
    setBusy(true);
    setNote('');
    try {
      await onCreate(title.trim() || 'From phone', agent, chosen);
      setTitle('');
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} style={[styles.sheet, { paddingBottom: insets.bottom + 16, backgroundColor: palette.ground, borderColor: palette.line }]}>
      <>
        <Text style={[type.title, { color: palette.ink }]}>New task</Text>
        <TextInput
          value={title}
          onChangeText={setTitle}
          placeholder="What is it about?"
          placeholderTextColor={palette.muted}
          accessibilityLabel="Task title"
          autoFocus
          style={[styles.search, { color: palette.ink, borderColor: palette.line, backgroundColor: palette.panel }]}
        />
        <Text style={[type.chip, { color: palette.muted }]}>AGENT</Text>
        <View style={styles.agents}>
          {AGENTS.map((a) => {
            const on = agent === a.id;
            return (
              <Pressable
                key={a.id || 'default'}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                onPress={() => setAgent(a.id)}
                style={[styles.agent, { borderColor: on ? palette.accent : palette.line, backgroundColor: on ? palette.accent : 'transparent' }]}
              >
                <Text style={[type.chip, { color: on ? palette.ground : palette.ink }]}>{a.name.toUpperCase()}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={[type.chip, { color: palette.muted }]}>FOLDER</Text>
        {folders.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.agents}>
            {folders.map((f) => {
              const on = chosen === f.root;
              return (
                <Pressable
                  key={f.root || 'open'}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={f.root ? `Folder ${f.name}, ${f.root}` : f.name}
                  onPress={() => setFolder(f.root)}
                  style={[styles.agent, { borderColor: on ? palette.accent : palette.line, backgroundColor: on ? palette.accent : 'transparent' }]}
                >
                  <Text numberOfLines={1} style={[type.chip, { color: on ? palette.ground : palette.ink }]}>{f.name.toUpperCase()}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : (
          <Text style={[type.meta, { color: palette.muted }]}>NovaDesk has no folder yet; open one on the computer once.</Text>
        )}
        {note ? <Text style={[type.meta, { color: palette.proof }]}>{note}</Text> : null}
        <Button label="Create task" busy={busy} onPress={create} />
      </>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  grow: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', padding: 24 },
  drawer: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRightWidth: 1, borderTopRightRadius: radius.card, borderBottomRightRadius: radius.card, paddingHorizontal: 18, gap: 12 },
  drawerHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  newButton: { minHeight: 40, paddingHorizontal: 14, borderRadius: radius.pill, justifyContent: 'center' },
  search: { borderWidth: 1, minHeight: 44, paddingHorizontal: 16, borderRadius: radius.pill, fontFamily: fonts.mono, fontSize: 14 },
  list: { gap: 16, paddingBottom: 24 },
  section: { gap: 4 },
  task: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 12, borderWidth: 1, borderRadius: radius.field },
  dot: { width: 8, height: 8, borderRadius: 4, borderWidth: 1 },
  actions: { borderWidth: 1, borderRadius: radius.plate, padding: 10, gap: 8, marginTop: 4 },
  actionRow: { flexDirection: 'row', gap: 8 },
  action: { flex: 1, borderWidth: 1, borderRadius: radius.pill, minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopWidth: 1, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card, padding: 18, gap: 12 },
  agents: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  agent: { borderWidth: 1, borderRadius: radius.pill, minHeight: 36, paddingHorizontal: 14, justifyContent: 'center' },
});
