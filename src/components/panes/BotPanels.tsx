import { Image } from 'expo-image';
import * as Linking from 'expo-linking';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Input } from '../Input';
import { KeyboardScroll } from '../KeyboardScroll';
import type { Computer } from '../../lib/api';
import {
  AVATAR,
  connectApp,
  deleteLibraryFile,
  deleteMemory,
  deleteRoutine,
  deleteSkill,
  describeSpec,
  disconnectApp,
  library,
  listApps,
  memory,
  readLibraryFile,
  runRoutine,
  saveBot,
  saveMemory,
  saveRoutine,
  saveSkill,
  screen,
  screenFrame,
  setPolicy,
  skills,
  startComputer,
  voices,
} from '../../lib/bots';
import { filesIn, libraryRows } from '../../lib/library';
import type { App, Bot, Frame, LibraryFile, Note, PolicyMode, Roster, Routine, RoutineSpec, ScreenStatus, Skill } from '../../lib/bots';
import { b64d } from '../../lib/crypto';
import { type, usePalette, radius } from '../../lib/theme';
import { usePoll } from '../../lib/usePoll';
import { Markdown } from '../Markdown';
import { Icon } from '../Icon';
import type { IconName } from '../Icon';
import { Button, Chip, IconButton } from '../ui';
import { Small, styles as shared } from './BotsPane';
import { Pressable } from '../Press';

type Tab = 'screen' | 'work' | 'files' | 'apps';
const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'screen', label: 'Screen', icon: 'monitor' },
  { id: 'work', label: 'Work', icon: 'check-square' },
  { id: 'files', label: 'Files', icon: 'folder' },
  { id: 'apps', label: 'Apps', icon: 'grid' },
];

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Everything beside the chat: the bot's computer, its work, its files and its apps. */
export function BotPanel({
  open,
  onClose,
  computer,
  bot,
  roster,
  onChanged,
  onEdit,
}: {
  open: boolean;
  onClose: () => void;
  computer: Computer;
  bot: Bot;
  roster: Roster;
  onChanged: () => Promise<void>;
  onEdit: () => void;
}) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<Tab>(bot.kind === 'room' ? 'work' : 'screen');
  const tabs = bot.kind === 'room' ? TABS.filter((t) => t.id === 'work') : TABS;
  return (
    <Modal visible={open} animationType="slide" onRequestClose={onClose}>
      <View style={[shared.fill, { paddingTop: insets.top + 8, paddingBottom: insets.bottom, backgroundColor: palette.ground }]}>
        <View style={[shared.bar, { borderColor: palette.line }]}>
          <Text numberOfLines={1} style={[type.title, shared.grow, { color: palette.ink }]}>
            {bot.name}
          </Text>
          <IconButton icon="user" label="Edit profile" onPress={onEdit} />
          <IconButton icon="x" label="Close" onPress={onClose} />
        </View>
        <View style={[styles.tabs, { borderColor: palette.line }]} accessibilityRole="tablist">
          {tabs.map((t) => {
            const on = tab === t.id;
            return (
              <Pressable
                key={t.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                onPress={() => setTab(t.id)}
                style={[styles.panelTab, { borderColor: on ? palette.accent : 'transparent' }]}
              >
                <Icon name={t.icon} size={18} color={on ? palette.accent : palette.muted} />
                <Text style={[type.chip, { color: on ? palette.ink : palette.muted }]}>{t.label.toUpperCase()}</Text>
              </Pressable>
            );
          })}
        </View>
        {open && tab === 'screen' ? <ScreenTab computer={computer} bot={bot} /> : null}
        {open && tab === 'work' ? <WorkTab computer={computer} bot={bot} roster={roster} onChanged={onChanged} /> : null}
        {open && tab === 'files' ? <FilesTab computer={computer} bot={bot} /> : null}
        {open && tab === 'apps' ? <AppsTab computer={computer} roster={roster} onChanged={onChanged} /> : null}
      </View>
    </Modal>
  );
}

function useNote() {
  const [note, setNote] = useState('');
  const act = async (work: Promise<unknown>, after?: () => Promise<unknown> | void) => {
    setNote('');
    try {
      await work;
      await after?.();
      return true;
    } catch (err) {
      setNote(errorText(err));
      return false;
    }
  };
  return { note, setNote, act };
}

function Problem({ text }: { text: string }) {
  const palette = usePalette();
  return text ? <Text style={[type.meta, { color: palette.proof }]}>{text}</Text> : null;
}

/** The bot's Linux desktop: watch it, start or stop it, take control and give it back. */
function ScreenTab({ computer, bot }: { computer: Computer; bot: Bot }) {
  const palette = usePalette();
  const [status, setStatus] = useState<ScreenStatus | null>(null);
  const [frame, setFrame] = useState<Frame | null>(null);
  const [shown, setShown] = useState(0);
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState('');
  const { note, act } = useNote();
  const ready = status?.phase === 'ready';
  const manual = !!status?.manual;

  const poll = useCallback(async () => {
    try {
      const next = await screen(computer, bot.id, 'status');
      setStatus(next);
      if (next.phase === 'ready') setFrame(await screenFrame(computer, bot.id));
    } catch (err) {
      setStatus({ phase: 'offline', error: errorText(err) });
    }
  }, [computer, bot.id]);
  usePoll(poll, manual ? 1200 : 2500);

  const run = async (action: string) => {
    setBusy(true);
    await act(
      (async () => {
        if (action === 'reset') await startComputer(computer, bot.id, 'delete');
        const next = action === 'start' || action === 'reset' ? await startComputer(computer, bot.id, 'start') : await screen(computer, bot.id, action);
        // A refused start comes back as only an error.
        if (!next.phase && next.error) throw new Error(next.error);
        setStatus(next);
      })(),
    );
    setBusy(false);
  };
  const input = (value: object) => act(screen(computer, bot.id, 'manual_action', { ...value, frame_width: frame?.width, frame_height: frame?.height }), poll);
  const at = (x: number, y: number) => (frame && shown ? { x: Math.round((x * frame.width) / shown), y: Math.round((y * frame.width) / shown) } : null);

  const phase = status?.phase;
  return (
    <KeyboardScroll contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      <View style={shared.titleRow}>
        <Chip label={!status ? 'checking' : ready ? (manual ? 'you have control' : 'live') : (phase ?? 'off')} tone={ready ? 'live' : phase === 'error' || phase === 'offline' ? 'proof' : 'muted'} />
        {status?.paused ? <Chip label="paused" tone="muted" /> : null}
      </View>
      {phase === 'starting' || phase === 'stopping' ? (
        <Text style={[type.small, { color: palette.muted }]}>
          {status?.stage || (phase === 'starting' ? 'Starting the computer' : 'Stopping the computer')}
          {phase === 'starting' ? ' · The first start downloads the Linux image (about 2.6 GiB); later starts take about a minute.' : ''}
        </Text>
      ) : null}
      {status?.error ? <Text style={[type.small, { color: palette.proof }]}>{status.error}</Text> : null}
      {ready && frame ? (
        <Pressable
          accessibilityLabel={manual ? 'The screen: tap to click, long-press to right-click' : "The bot's screen"}
          disabled={!manual}
          onLayout={(event) => setShown(event.nativeEvent.layout.width)}
          onPress={(event) => {
            const point = at(event.nativeEvent.locationX, event.nativeEvent.locationY);
            if (point) void input({ action: 'click', ...point });
          }}
          onLongPress={(event) => {
            const point = at(event.nativeEvent.locationX, event.nativeEvent.locationY);
            if (point) void input({ action: 'right_click', ...point });
          }}
          style={{ borderWidth: manual ? 2 : 1, borderColor: manual ? palette.accent : palette.line, borderRadius: radius.field, overflow: 'hidden' }}
        >
          <Image source={{ uri: `data:image/jpeg;base64,${frame.data}` }} style={{ width: '100%', aspectRatio: frame.width / frame.height }} contentFit="contain" transition={0} />
        </Pressable>
      ) : null}
      {manual ? (
        <View style={styles.gap}>
          <View style={shared.titleRow}>
            <Input
              value={typed}
              onChangeText={setTyped}
              placeholder="Type on the computer"
              placeholderTextColor={palette.muted}
              autoCapitalize="none"
              autoCorrect={false}
              style={[shared.input, shared.grow, { color: palette.ink, borderColor: palette.line }]}
            />
            <Small label="Type" disabled={!typed} onPress={() => void input({ action: 'type', text: typed }).then((ok) => ok && setTyped(''))} />
          </View>
          <View style={shared.actions}>
            {['enter', 'backspace', 'tab', 'escape'].map((key) => (
              <Small key={key} label={key} onPress={() => void input({ action: 'key', keys: [key] })} />
            ))}
            <Small label="Scroll ↑" onPress={() => void input({ action: 'scroll', dx: 0, dy: -3, x: Math.round((frame?.width ?? 0) / 2), y: Math.round((frame?.height ?? 0) / 2) })} />
            <Small label="Scroll ↓" onPress={() => void input({ action: 'scroll', dx: 0, dy: 3, x: Math.round((frame?.width ?? 0) / 2), y: Math.round((frame?.height ?? 0) / 2) })} />
          </View>
        </View>
      ) : null}
      <Problem text={note} />
      <View style={shared.actions}>
        {!status || ready || phase === 'starting' || phase === 'stopping' ? null : phase === 'error' ? (
          <>
            <Small label="Try again" disabled={busy} onPress={() => void run('start')} />
            <Small
              label="Reset"
              danger
              disabled={busy}
              onPress={() =>
                Alert.alert(`Reset ${bot.name}'s computer?`, 'This deletes it and its files, then makes a new one.', [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Reset', style: 'destructive', onPress: () => void run('reset') },
                ])
              }
            />
          </>
        ) : (
          <Small label={phase === 'suspended' ? 'Resume computer' : 'Start computer'} disabled={busy} onPress={() => void run('start')} />
        )}
        {ready && !manual ? <Small label="Take control" disabled={busy} onPress={() => void run('takeover')} /> : null}
        {ready && manual ? <Small label="Give back" disabled={busy} onPress={() => void run('return_control')} /> : null}
        {ready ? <Small label={status?.paused ? 'Resume' : 'Pause'} disabled={busy} onPress={() => void run(status?.paused ? 'resume' : 'pause')} /> : null}
        {ready ? <Small label="Stop" danger disabled={busy} onPress={() => void run('stop')} /> : null}
      </View>
      {!status || ready ? null : (
        <Text style={[type.meta, { color: palette.muted }]}>
          {phase === 'suspended' ? 'It keeps its files and picks up where it left off.' : `A Linux desktop ${bot.name} uses for browsing and desktop work.`}
        </Text>
      )}
    </KeyboardScroll>
  );
}

const KINDS: RoutineSpec['kind'][] = ['once', 'daily', 'every'];

/** The bot's tracked tasks and its routines. */
function WorkTab({ computer, bot, roster, onChanged }: { computer: Computer; bot: Bot; roster: Roster; onChanged: () => Promise<void> }) {
  const palette = usePalette();
  const { note, act } = useNote();
  const [draft, setDraft] = useState<{ name: string; prompt: string; kind: RoutineSpec['kind']; time: string; weekdays: boolean; minutes: string; at: string } | null>(null);
  const tasks = roster.tasks.filter((t) => t.botId === bot.id && t.state !== 'done');
  const routines = roster.routines.filter((r) => r.botId === bot.id);

  const add = async () => {
    if (!draft) return;
    const spec: RoutineSpec =
      draft.kind === 'once' ? { kind: 'once' } : draft.kind === 'daily' ? { kind: 'daily', time: draft.time, weekdays: draft.weekdays } : { kind: 'every', minutes: Number(draft.minutes) || 60 };
    const ok = await act(saveRoutine(computer, { botId: bot.id, name: draft.name.trim() || 'Routine', prompt: draft.prompt, spec, at: draft.kind === 'once' ? draft.at : null }), onChanged);
    if (ok) setDraft(null);
  };
  const toggle = (routine: Routine) => act(saveRoutine(computer, { ...routine, at: null, enabled: !routine.enabled }), onChanged);

  return (
    <KeyboardScroll contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      <Text style={[type.chip, { color: palette.muted }]}>TASKS</Text>
      {tasks.length ? (
        tasks.map((task) => (
          <View key={task.id} style={[styles.item, { borderColor: palette.line }]}>
            <View style={shared.titleRow}>
              <Text style={[type.small, shared.grow, { color: palette.ink }]}>{task.title}</Text>
              <Chip label={task.state === 'needs_input' ? 'needs you' : 'working'} tone={task.state === 'needs_input' ? 'proof' : 'live'} />
            </View>
            {task.note ? <Text style={[type.meta, { color: palette.muted }]}>{task.note}</Text> : null}
          </View>
        ))
      ) : (
        <Text style={[type.small, { color: palette.muted }]}>Nothing in progress.</Text>
      )}
      <View style={shared.titleRow}>
        <Text style={[type.chip, shared.grow, { color: palette.muted }]}>ROUTINES</Text>
        {!draft ? <Small label="+ Routine" onPress={() => setDraft({ name: '', prompt: '', kind: 'daily', time: '09:00', weekdays: false, minutes: '60', at: '' })} /> : null}
      </View>
      {draft ? (
        <View style={[styles.item, { borderColor: palette.accent }]}>
          <Field label="Name" value={draft.name} onChange={(name) => setDraft({ ...draft, name })} />
          <Field label="What to do" value={draft.prompt} multiline onChange={(prompt) => setDraft({ ...draft, prompt })} />
          <View style={shared.actions}>
            {KINDS.map((kind) => (
              <Small key={kind} label={kind} on={draft.kind === kind} onPress={() => setDraft({ ...draft, kind })} />
            ))}
          </View>
          {draft.kind === 'once' ? <Field label="When (YYYY-MM-DD HH:MM)" value={draft.at} onChange={(at) => setDraft({ ...draft, at })} /> : null}
          {draft.kind === 'daily' ? (
            <>
              <Field label="Time (HH:MM)" value={draft.time} onChange={(time) => setDraft({ ...draft, time })} />
              <Small label="Weekdays only" on={draft.weekdays} onPress={() => setDraft({ ...draft, weekdays: !draft.weekdays })} />
            </>
          ) : null}
          {draft.kind === 'every' ? <Field label="Every (minutes)" value={draft.minutes} keyboard="number-pad" onChange={(minutes) => setDraft({ ...draft, minutes })} /> : null}
          <View style={shared.actions}>
            <Small label="Save" disabled={!draft.prompt.trim()} onPress={() => void add()} />
            <Small label="Cancel" onPress={() => setDraft(null)} />
          </View>
        </View>
      ) : null}
      {routines.map((routine) => (
        <View key={routine.id} style={[styles.item, { borderColor: palette.line, opacity: routine.enabled ? 1 : 0.6 }]}>
          <Text style={[type.small, { color: palette.ink }]}>{routine.name}</Text>
          <Text style={[type.meta, { color: palette.muted }]}>
            {describeSpec(routine.spec)}
            {!routine.enabled ? ' · off' : routine.spec.kind === 'webhook' ? ' · waiting for a call' : ` · next ${new Date(routine.nextAt).toLocaleString()}`}
          </Text>
          <Text numberOfLines={3} style={[type.meta, { color: palette.ink }]}>
            {routine.prompt}
          </Text>
          <View style={shared.actions}>
            <Small label="Run now" onPress={() => void act(runRoutine(computer, routine.id), onChanged)} />
            <Small label={routine.enabled ? 'Turn off' : 'Turn on'} onPress={() => void toggle(routine)} />
            <Small label="Delete" danger onPress={() => void act(deleteRoutine(computer, routine.id), onChanged)} />
          </View>
        </View>
      ))}
      {!routines.length && !draft ? <Text style={[type.small, { color: palette.muted }]}>No routines.</Text> : null}
      <Problem text={note} />
    </KeyboardScroll>
  );
}

const TEXT_FILE = /\.(txt|md|markdown|json|csv|tsv|log|ya?ml|toml|xml|html?|css|js|ts|tsx|jsx|py|rs|sh|ini|env)$/i;
const IMAGE_FILE: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
const size = (bytes: number) => (bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1048576).toFixed(1)} MB`);

/** A copy of `set` with `name` added, or taken out if it was there. */
function toggled(set: ReadonlySet<string>, name: string): Set<string> {
  const next = new Set(set);
  if (!next.delete(name)) next.add(name);
  return next;
}

/** The Library the bot saves into, its memory notes and its skills. */
function FilesTab({ computer, bot }: { computer: Computer; bot: Bot }) {
  const palette = usePalette();
  const { note, act } = useNote();
  const [files, setFiles] = useState<LibraryFile[]>([]);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [notes, setNotes] = useState<Note[]>([]);
  const [skillList, setSkills] = useState<Skill[]>([]);
  const [open, setOpen] = useState<{ name: string; text?: string; image?: string } | null>(null);
  const [editing, setEditing] = useState<{ kind: 'note' | 'skill'; previous?: string; name: string; description: string; body: string } | null>(null);

  const load = useCallback(async () => {
    const [f, n, s] = await Promise.all([library(computer, bot.id), memory(computer, bot.id), skills(computer, bot.id)]);
    setFiles(f);
    setNotes(n);
    setSkills(s);
  }, [computer, bot.id]);
  // The bot saves files while it works; the list keeps up.
  usePoll(async () => void (await act(load())), 10000);

  const view = async (file: LibraryFile) => {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    if (!IMAGE_FILE[ext] && !TEXT_FILE.test(file.name)) return setOpen({ name: file.name, text: 'Open this file in NovaDesk.' });
    await act(
      readLibraryFile(computer, bot.id, file.name).then((data) =>
        setOpen(IMAGE_FILE[ext] ? { name: file.name, image: `data:${IMAGE_FILE[ext]};base64,${data}` } : { name: file.name, text: new TextDecoder().decode(b64d(data)) }),
      ),
    );
  };
  const save = async () => {
    if (!editing) return;
    const work =
      editing.kind === 'note'
        ? saveMemory(computer, bot.id, editing.name.trim(), editing.body)
        : saveSkill(computer, bot.id, { previous: editing.previous, name: editing.name.trim(), description: editing.description, body: editing.body });
    if (await act(work, load)) setEditing(null);
  };

  if (editing) {
    return (
      <KeyboardScroll contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Field label="Name" value={editing.name} editable={editing.kind === 'skill' || !editing.previous} onChange={(name) => setEditing({ ...editing, name })} />
        {editing.kind === 'skill' ? <Field label="When to use it" value={editing.description} multiline onChange={(description) => setEditing({ ...editing, description })} /> : null}
        <Field label={editing.kind === 'skill' ? 'Steps' : 'Note'} value={editing.body} multiline tall onChange={(body) => setEditing({ ...editing, body })} />
        <Problem text={note} />
        <View style={shared.actions}>
          <Small label="Save" disabled={!editing.name.trim()} onPress={() => void save()} />
          <Small label="Cancel" onPress={() => setEditing(null)} />
        </View>
      </KeyboardScroll>
    );
  }
  if (open) {
    return (
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
        <View style={shared.titleRow}>
          <Text numberOfLines={1} style={[type.small, shared.grow, { color: palette.ink }]}>
            {open.name}
          </Text>
          <Small label="Back" onPress={() => setOpen(null)} />
        </View>
        {open.image ? <Image source={{ uri: open.image }} style={styles.preview} contentFit="contain" /> : null}
        {open.text != null ? (open.name.endsWith('.md') ? <Markdown text={open.text} /> : <Text selectable style={[type.meta, { color: palette.ink }]}>{open.text}</Text>) : null}
      </ScrollView>
    );
  }
  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      <Text style={[type.chip, { color: palette.muted }]}>LIBRARY</Text>
      {libraryRows(files, closed).map(({ file, depth, label }) =>
        file.dir ? (
          <Pressable
            key={file.name}
            accessibilityRole="button"
            accessibilityState={{ expanded: !closed.has(file.name) }}
            onPress={() => setClosed((current) => toggled(current, file.name))}
            style={[styles.item, { borderColor: palette.line, marginLeft: depth * 14 }]}
          >
            <Text numberOfLines={1} style={[type.small, { color: palette.ink }]}>
              {closed.has(file.name) ? '▸' : '▾'} {label}/
            </Text>
            <Text style={[type.meta, { color: palette.muted }]}>
              {filesIn(files, file.name)} file{filesIn(files, file.name) === 1 ? '' : 's'}
            </Text>
          </Pressable>
        ) : (
          <Pressable key={file.name} accessibilityRole="button" onPress={() => void view(file)} style={[styles.item, shared.titleRow, { borderColor: palette.line, marginLeft: depth * 14 }]}>
            <View style={shared.grow}>
              <Text numberOfLines={1} style={[type.small, { color: palette.ink }]}>
                {label}
              </Text>
              <Text style={[type.meta, { color: palette.muted }]}>{size(file.size)}</Text>
            </View>
            <Small label="Delete" danger onPress={() => void act(deleteLibraryFile(computer, bot.id, file.name), load)} />
          </Pressable>
        ),
      )}
      {!files.length ? <Text style={[type.small, { color: palette.muted }]}>Files {bot.name} saves show up here.</Text> : null}
      <View style={shared.titleRow}>
        <Text style={[type.chip, shared.grow, { color: palette.muted }]}>MEMORY</Text>
        <Small label="+ Note" onPress={() => setEditing({ kind: 'note', name: '', description: '', body: '' })} />
      </View>
      {notes.map((n) => (
        <Pressable
          key={n.name}
          accessibilityRole="button"
          onPress={() => setEditing({ kind: 'note', previous: n.name, name: n.name, description: '', body: n.text })}
          style={[styles.item, { borderColor: palette.line }]}
        >
          <View style={shared.titleRow}>
            <Text style={[type.small, shared.grow, { color: palette.ink }]}>{n.name}</Text>
            <Small label="Delete" danger onPress={() => void act(deleteMemory(computer, bot.id, n.name), load)} />
          </View>
          <Text numberOfLines={2} style={[type.meta, { color: palette.muted }]}>
            {n.text}
          </Text>
        </Pressable>
      ))}
      <View style={shared.titleRow}>
        <Text style={[type.chip, shared.grow, { color: palette.muted }]}>SKILLS</Text>
        <Small label="+ Skill" onPress={() => setEditing({ kind: 'skill', name: '', description: '', body: '' })} />
      </View>
      {skillList.map((s) => (
        <Pressable
          key={s.slug}
          accessibilityRole="button"
          onPress={() => setEditing({ kind: 'skill', previous: s.slug, name: s.slug, description: s.description, body: s.body })}
          style={[styles.item, { borderColor: palette.line }]}
        >
          <View style={shared.titleRow}>
            <Text style={[type.small, shared.grow, { color: palette.ink }]}>{s.slug}</Text>
            <Small label="Delete" danger onPress={() => void act(deleteSkill(computer, bot.id, s.slug), load)} />
          </View>
          {s.description ? <Text style={[type.meta, { color: palette.muted }]}>{s.description}</Text> : null}
        </Pressable>
      ))}
      <Problem text={note} />
    </ScrollView>
  );
}

const MODES: { id: PolicyMode | null; label: string }[] = [
  { id: null, label: 'Default' },
  { id: 'always_allow', label: 'Allow' },
  { id: 'needs_approval', label: 'Ask' },
  { id: 'blocked', label: 'Block' },
];

/** Composio apps every bot can use, and the per-tool rules. */
function AppsTab({ computer, roster, onChanged }: { computer: Computer; roster: Roster; onChanged: () => Promise<void> }) {
  const palette = usePalette();
  const { note, act } = useNote();
  const [query, setQuery] = useState('');
  const [apps, setApps] = useState<App[]>([]);
  const [connected, setConnected] = useState<string[]>([]);

  const load = useCallback(async () => {
    const result = await listApps(computer, query);
    setApps(result.apps);
    setConnected(result.connected);
  }, [computer, query]);
  useEffect(() => {
    if (!roster.composio) return;
    const timer = setTimeout(() => void act(load()), 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, roster.composio]);

  if (!roster.composio) {
    return (
      <View style={shared.center}>
        <Text style={[type.small, { color: palette.muted, textAlign: 'center' }]}>
          Apps come from Composio. Add your Composio key in NovaDesk Settings, Connections, then connect apps here.
        </Text>
      </View>
    );
  }
  const policies = Object.entries(roster.policies);
  return (
    <KeyboardScroll contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      <Input
        value={query}
        onChangeText={setQuery}
        placeholder="Search apps"
        placeholderTextColor={palette.muted}
        accessibilityLabel="Search apps"
        autoCapitalize="none"
        style={[shared.input, { color: palette.ink, borderColor: palette.line }]}
      />
      <Problem text={note} />
      {apps.map((app) => {
        const on = connected.includes(app.slug);
        return (
          <View key={app.slug} style={[styles.item, shared.titleRow, { borderColor: on ? palette.accent : palette.line }]}>
            <View style={shared.grow}>
              <Text style={[type.small, { color: palette.ink }]}>{app.name}</Text>
              {app.description ? (
                <Text numberOfLines={2} style={[type.meta, { color: palette.muted }]}>
                  {app.description}
                </Text>
              ) : null}
            </View>
            {on ? (
              <Small label="Disconnect" danger onPress={() => void act(disconnectApp(computer, app.slug), load)} />
            ) : (
              <Small label="Connect" onPress={() => void act(connectApp(computer, app.slug).then((url) => Linking.openURL(url)))} />
            )}
          </View>
        );
      })}
      {policies.length ? <Text style={[type.chip, { color: palette.muted }]}>TOOL RULES</Text> : null}
      {policies.map(([slug, mode]) => (
        <View key={slug} style={[styles.item, { borderColor: palette.line }]}>
          <Text style={[type.meta, { color: palette.ink }]}>{slug}</Text>
          <View style={shared.actions}>
            {MODES.map((m) => (
              <Small key={m.label} label={m.label} on={(m.id ?? null) === mode} onPress={() => void act(setPolicy(computer, slug, m.id), onChanged)} />
            ))}
          </View>
        </View>
      ))}
    </KeyboardScroll>
  );
}

function Field({
  label,
  value,
  onChange,
  multiline = false,
  tall = false,
  editable = true,
  keyboard,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  tall?: boolean;
  editable?: boolean;
  keyboard?: 'number-pad';
}) {
  const palette = usePalette();
  return (
    <View style={styles.gap}>
      <Text style={[type.chip, { color: palette.muted }]}>{label.toUpperCase()}</Text>
      <Input
        value={value}
        onChangeText={onChange}
        multiline={multiline}
        editable={editable}
        keyboardType={keyboard}
        accessibilityLabel={label}
        style={[shared.input, multiline && { minHeight: tall ? 220 : 90, borderRadius: radius.field, paddingTop: 12, paddingBottom: 12, textAlignVertical: 'top' }, { color: palette.ink, borderColor: palette.line }]}
      />
    </View>
  );
}

/** Make or edit a bot or a group: who it is, how it looks, how it sounds. */
export function BotEditor({
  draft,
  computer,
  roster,
  onClose,
  onSaved,
}: {
  draft: Partial<Bot> | null;
  computer: Computer;
  roster: Roster | null;
  onClose: () => void;
  onSaved: (bot: Bot) => Promise<void>;
}) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const [bot, setBot] = useState<Partial<Bot>>({});
  const [installed, setInstalled] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const { note, act } = useNote();
  const [openedFor, setOpenedFor] = useState<Partial<Bot> | null>(null);
  if (openedFor !== draft) {
    setOpenedFor(draft);
    if (draft) setBot(draft);
  }
  useEffect(() => {
    if (draft && draft.kind !== 'room') voices(computer).then(setInstalled, () => setInstalled([]));
  }, [draft, computer]);

  const room = bot.kind === 'room';
  const agents = (roster?.bots ?? []).filter((b) => b.kind === 'agent');
  const save = async () => {
    setBusy(true);
    await act(
      saveBot(computer, {
        id: bot.id ?? null,
        name: (bot.name ?? '').trim(),
        label: bot.label ?? '',
        description: bot.description ?? '',
        instructions: bot.instructions ?? '',
        avatarShape: bot.avatarShape ?? 'blob',
        avatarColor: bot.avatarColor ?? 'blue',
        model: bot.model ?? null,
        primary: !!bot.primary,
        voice: bot.voice ?? null,
        voiceSpeed: bot.voiceSpeed ?? null,
        members: bot.members ?? [],
        room,
      }).then(onSaved),
    );
    setBusy(false);
  };

  return (
    <Modal visible={!!draft} animationType="slide" onRequestClose={onClose}>
      <KeyboardScroll
        style={{ backgroundColor: palette.ground }}
        contentContainerStyle={[styles.body, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={[type.title, { color: palette.ink }]}>{bot.id ? `Edit ${bot.name}` : room ? 'New group' : 'New bot'}</Text>
        <Field label="Name" value={bot.name ?? ''} onChange={(name) => setBot({ ...bot, name })} />
        {!room ? <Field label="Role" value={bot.label ?? ''} onChange={(label) => setBot({ ...bot, label })} /> : null}
        <Field label="About" value={bot.description ?? ''} onChange={(description) => setBot({ ...bot, description })} />
        {room ? (
          <>
            <Text style={[type.chip, { color: palette.muted }]}>MEMBERS</Text>
            <View style={shared.actions}>
              {agents.map((a) => {
                const on = (bot.members ?? []).includes(a.id);
                return (
                  <Small
                    key={a.id}
                    label={a.name}
                    on={on}
                    onPress={() => setBot({ ...bot, members: on ? (bot.members ?? []).filter((m) => m !== a.id) : [...(bot.members ?? []), a.id] })}
                  />
                );
              })}
            </View>
          </>
        ) : (
          <Field label="Instructions" value={bot.instructions ?? ''} multiline tall onChange={(instructions) => setBot({ ...bot, instructions })} />
        )}
        <Text style={[type.chip, { color: palette.muted }]}>COLOUR</Text>
        <View style={shared.actions}>
          {Object.entries(AVATAR).map(([name, color]) => (
            <Pressable
              key={name}
              accessibilityRole="radio"
              accessibilityLabel={name}
              accessibilityState={{ selected: bot.avatarColor === name }}
              onPress={() => setBot({ ...bot, avatarColor: name })}
              style={[styles.swatch, { backgroundColor: color, borderColor: bot.avatarColor === name ? palette.ink : 'transparent' }]}
            />
          ))}
        </View>
        {!room ? (
          <>
            <Text style={[type.chip, { color: palette.muted }]}>VOICE</Text>
            <View style={shared.actions}>
              <Small label="Phone voice" on={!bot.voice} onPress={() => setBot({ ...bot, voice: null })} />
              {installed.map((v) => (
                <Small key={v} label={v} on={bot.voice === v} onPress={() => setBot({ ...bot, voice: v })} />
              ))}
            </View>
            <Text style={[type.meta, { color: palette.muted }]}>
              {installed.length ? 'Voices installed on NovaDesk speak calls in the bot’s own voice.' : 'Install a voice in NovaDesk Settings, Voice for the bot’s own voice.'}
            </Text>
          </>
        ) : null}
        <Problem text={note} />
        <View style={shared.actions}>
          <View style={shared.grow}>
            <Button label="Save" busy={busy} disabled={!(bot.name ?? '').trim()} onPress={() => void save()} />
          </View>
          <View style={shared.grow}>
            <Button label="Cancel" kind="ghost" onPress={onClose} />
          </View>
        </View>
      </KeyboardScroll>
    </Modal>
  );
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', borderBottomWidth: 1 },
  panelTab: { flex: 1, minHeight: 52, alignItems: 'center', justifyContent: 'center', gap: 3, borderBottomWidth: 2, marginBottom: -1 },
  body: { padding: 14, gap: 12 },
  gap: { gap: 6 },
  item: { borderWidth: 1, borderRadius: radius.field, padding: 12, gap: 6 },
  preview: { width: '100%', aspectRatio: 1 },
  swatch: { width: 32, height: 32, borderRadius: 16, borderWidth: 2 },
});
