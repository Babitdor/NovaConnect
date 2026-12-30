import * as Haptics from '../../lib/haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  interruptTask,
  listCommands,
  needsFolder,
  queueMessage,
  respondApproval,
  answerAsk,
  audioArgs,
  send,
  steerTask,
  transcribe,
  upload,
} from '../../lib/api';
import type { Approval, Command, Computer, Project } from '../../lib/api';
import { warmVoice } from '../../lib/speech';
import type { Take } from '../../lib/useVoice';
import { afterSend } from '../../lib/afterSend';
import { rowsOf, withImageReads, withTodos } from '../../lib/items';
import type { Row } from '../../lib/items';
import { easeNextLayout, useReducedMotion } from '../../lib/motion';
import { fonts, type, usePalette, useTheme, radius } from '../../lib/theme';
import { useConversation } from '../../lib/useConversation';
import { usePref } from '../../lib/prefs';
import { useElapsed } from '../../lib/useElapsed';
import { useModes } from '../../lib/useModes';
import { useKeyboardHeight } from '../../lib/useKeyboard';
import { Markdown } from '../Markdown';
import { ActivityStrip } from './Activity';
import { Icon } from '../Icon';
import { Button, Chip, Float, Grow, Strike } from '../ui';
import { Composer } from './Composer';
import type { Attachment, SendMode } from './Composer';
import { ApprovalSheet, ModesSheet } from './Modes';
import { AskCards } from './AskCard';
import { ItemRow, ToolGroup } from './ItemRow';
import { Working } from './Working';
import { Sheet } from '../Sheet';
import { Pressable } from '../Press';

const CODE_SHORTCUTS = ['/goal', '/btw', '/redirect', '/compact', '/model'];
const DESK_SHORTCUTS = ['/new', '/compress'];
const JUMP_AFTER = 320; // px from the end before "Latest" appears

/** How far, in px, the list is from its end. */
function distanceOf(event: NativeSyntheticEvent<NativeScrollEvent>) {
  const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
  return contentSize.height - contentOffset.y - layoutMeasurement.height;
}

/** One task's conversation: the live transcript, pending approvals and the composer. */
export function Conversation({
  computer,
  taskId,
  host,
  onError,
  empty,
  projects = [],
  jobs = 0,
}: {
  computer: Computer;
  taskId: string;
  host: 'code' | 'desk';
  onError: (error: unknown) => void;
  empty: { title: string; body: string };
  /** NovaDesk: the folders a task without one may be given. */
  projects?: Project[];
  /** NovaCode: background tasks still running on the computer. */
  jobs?: number;
}) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const conversation = useConversation(computer, taskId, onError);
  const { items, running, approvals, questions, startedAt, loaded, error, refresh } = conversation;
  const elapsed = useElapsed(running ? startedAt : null);
  const { keepAwake } = useTheme();
  const modes = useModes(computer, taskId, running);
  const [modesOpen, setModesOpen] = useState(false);
  const [approvalOpen, setApprovalOpen] = useState(false);
  // The approval choice has its own hand button; the Modes sheet holds the rest.
  const approval = modes.modes.find((mode) => mode.id === 'approval' && mode.options);
  const otherModes = useMemo(() => modes.modes.filter((mode) => mode !== approval), [modes.modes, approval]);
  const reasoning = usePref('reasoning');
  const shortcuts = usePref('shortcuts');

  // The screen stays on through a running turn, if the reader wants that.
  useEffect(() => {
    if (!running || !keepAwake) return;
    const tag = `turn:${computer.id}:${taskId}`;
    activateKeepAwakeAsync(tag).catch(() => {});
    return () => {
      deactivateKeepAwake(tag).catch(() => {});
    };
  }, [running, keepAwake, computer.id, taskId]);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [answering, setAnswering] = useState('');
  const [commands, setCommands] = useState<Command[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [jump, setJump] = useState(false);
  // A NovaDesk message waiting for its task to be given a folder.
  const [folderFor, setFolderFor] = useState<{ text: string; mode: SendMode } | null>(null);
  const shown = useMemo(() => (reasoning ? items : items.filter((item) => item.kind !== 'thinking')), [items, reasoning]);
  // NovaCode sends image items itself; for a NovaDesk task the phone adds them.
  const rows = useMemo(() => rowsOf(host === 'desk' ? withImageReads(withTodos(shown), `desk:${taskId}`) : shown), [shown, host, taskId]);

  // Follow new messages unless the reader scrolled up. Only the reader's own touch
  // decides that: a programmatic scroll, or a row above changing height, never
  // does. While a finger is down nothing scrolls under it.
  const list = useRef<FlatList<Row>>(null);
  const follow = useRef(true);
  const touching = useRef(false);
  const settling = useRef<ReturnType<typeof setTimeout> | null>(null);
  const jumping = useRef(false);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  // History jumps to the end; only rows that arrive after opening glide there.
  // Gliding through history looked like it was streaming again on every launch.
  const glide = useRef(false);
  // The list learns a new item's height a moment after it reports the change, so
  // scrolling waits for that frame (and a burst of changes scrolls once).
  const toEnd = useCallback(() => {
    if (!follow.current || pending.current) return;
    pending.current = setTimeout(() => {
      pending.current = null;
      if (follow.current) list.current?.scrollToEnd({ animated: glide.current });
    }, 60);
  }, []);
  useEffect(
    () => () => {
      if (pending.current) clearTimeout(pending.current);
      if (settling.current) clearTimeout(settling.current);
    },
    [],
  );
  useEffect(() => toEnd(), [keyboard, toEnd]);
  const showJump = (distance: number) => {
    const away = distance > JUMP_AFTER && !follow.current;
    if (away !== jumping.current) {
      jumping.current = away;
      setJump(away);
    }
  };
  // Where the reader let go (or a fling stopped) decides: near the end follows again.
  const settle = (distance: number) => {
    touching.current = false;
    follow.current = distance < 80;
    showJump(distance);
    toEnd();
  };
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => showJump(distanceOf(event));
  const onScrollBeginDrag = () => {
    if (settling.current) clearTimeout(settling.current);
    touching.current = true;
    follow.current = false;
  };
  // A fling reports its start just after the finger lifts; without one, settle here.
  const onScrollEndDrag = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const distance = distanceOf(event);
    settling.current = setTimeout(() => settle(distance), 80);
  };
  const onMomentumScrollBegin = () => {
    if (settling.current) clearTimeout(settling.current);
  };
  const onMomentumScrollEnd = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (touching.current) settle(distanceOf(event));
  };
  const jumpToLatest = () => {
    Haptics.selectionAsync().catch(() => {});
    follow.current = true;
    jumping.current = false;
    setJump(false);
    list.current?.scrollToEnd({ animated: true });
  };

  // Items that arrive while the screen is open strike in; history is drawn still.
  // (Each task gets its own Conversation, keyed by the pane, so this starts over per task.)
  const [strikeFrom, setStrikeFrom] = useState<number | null>(null);
  if (loaded && strikeFrom === null) setStrikeFrom(shown.length);
  useEffect(() => {
    glide.current = strikeFrom !== null && shown.length > strikeFrom;
  }, [strikeFrom, shown.length]);

  useEffect(() => {
    let live = true;
    listCommands(computer)
      .then((menu) => live && setCommands(menu))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [computer]);

  const deliver = useCallback(
    async (text: string, extra: { images: Attachment[]; audio?: Take; mode: SendMode; folder?: string; id?: string }) => {
      setSending(true);
      setSendError('');
      try {
        if (host === 'desk' && extra.mode === 'steer') await steerTask(computer, taskId, text);
        else if (host === 'desk' && extra.mode === 'queue') await queueMessage(computer, taskId, text);
        else {
          const images = [];
          for (const image of extra.images) images.push(await upload(computer, image.base64));
          const audio = extra.audio ? await audioArgs(computer, extra.audio) : {};
          await send(computer, taskId, { text, images: images.length ? images : undefined, ...audio, folder: extra.folder, clientId: extra.id });
        }
        follow.current = true;
        void afterSend(refresh);
        return true;
      } catch (err) {
        if (host === 'desk' && needsFolder(err)) {
          setFolderFor({ text, mode: extra.mode });
          return false;
        }
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
        setSendError(err instanceof Error ? err.message : String(err));
        onError(err);
        return false;
      } finally {
        setSending(false);
      }
    },
    [computer, taskId, host, refresh, onError],
  );

  const answerQuestion = useCallback((text: string) => deliver(text, { images: [], mode: 'send' }), [deliver]);

  const stop = useCallback(async () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    try {
      if (host === 'code') await send(computer, taskId, { text: '/stop' });
      else await interruptTask(computer, taskId);
      await refresh();
    } catch (err) {
      setSendError(err instanceof Error ? err.message : String(err));
    }
  }, [computer, taskId, host, refresh]);

  const decide = useCallback(
    async (approval: Approval, approve: boolean) => {
      setAnswering(approval.id);
      try {
        await respondApproval(computer, taskId, approval.id, approve);
        Haptics.notificationAsync(approve ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning).catch(() => {});
        // The card shows its verdict for a moment before the refresh takes it away.
        setTimeout(() => void refresh(), 650);
        return true;
      } catch (err) {
        setSendError(err instanceof Error ? err.message : String(err));
        return false;
      } finally {
        setAnswering('');
      }
    },
    [computer, taskId, refresh],
  );

  const pull = useCallback(async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  }, [refresh]);

  const renderRow = useCallback(
    ({ item: row }: { item: Row }) => {
      const strike = strikeFrom !== null && row.index >= strikeFrom;
      return 'steps' in row ? (
        <ToolGroup steps={row.steps} computer={computer} taskId={taskId} strike={strike} />
      ) : (
        <ItemRow item={row.item} computer={computer} taskId={taskId} strike={strike} onAnswer={answerQuestion} />
      );
    },
    [strikeFrom, computer, taskId, answerQuestion],
  );

  return (
    <View style={[styles.fill, { paddingBottom: keyboard }]}>
      {error ? (
        <View style={[styles.banner, { borderColor: palette.proof }]} accessibilityLiveRegion="polite">
          <Text style={[type.meta, { color: palette.proof }]} numberOfLines={2}>
            {`${error} Retrying…`}
          </Text>
        </View>
      ) : null}
      {host === 'code' ? <ActivityStrip computer={computer} taskId={taskId} items={items} jobs={jobs} /> : null}
      <View style={styles.fill}>
        <FlatList showsVerticalScrollIndicator={false}
          ref={list}
          data={rows}
          keyExtractor={(row) => row.key}
          renderItem={renderRow}
          contentContainerStyle={styles.log}
          onScroll={onScroll}
          onScrollBeginDrag={onScrollBeginDrag}
          onScrollEndDrag={onScrollEndDrag}
          onMomentumScrollBegin={onMomentumScrollBegin}
          onMomentumScrollEnd={onMomentumScrollEnd}
          // The row being read stays put when rows above it are measured or change height.
          maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
          scrollEventThrottle={100}
          onContentSizeChange={toEnd}
          onLayout={toEnd}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={pull} tintColor={palette.accent} colors={[palette.accent]} />}
          ListEmptyComponent={
            loaded && !error ? (
              <View style={styles.empty}>
                <Float>
                  <Text style={[type.title, { color: palette.accent, textAlign: 'center' }]}>{empty.title}</Text>
                </Float>
                <Text style={[type.small, { color: palette.muted, textAlign: 'center' }]}>{empty.body}</Text>
              </View>
            ) : undefined
          }
          ListFooterComponent={running && items.length ? <Working elapsed={elapsed} /> : undefined}
          initialNumToRender={24}
          windowSize={11}
        />
        {jump ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Jump to the latest message"
            onPress={jumpToLatest}
            style={({ pressed }) => [styles.jump, { borderColor: palette.accent, backgroundColor: palette.ground, opacity: pressed ? 0.8 : 1 }]}
          >
            <Icon name="arrow-down" size={14} color={palette.accent} />
            <Text style={[type.chip, { color: palette.accent }]}>LATEST</Text>
          </Pressable>
        ) : null}
      </View>
      <AskCards
        questions={questions}
        onAnswer={async (question, answer) => {
          setSendError('');
          try {
            await answerAsk(computer, taskId, question.id, answer);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
            await refresh();
          } catch (err) {
            setSendError(err instanceof Error ? err.message : String(err));
          }
        }}
      />
      {approvals.map((approval) => (
        <ApprovalCard key={approval.id} approval={approval} answering={answering} onDecide={(approve) => decide(approval, approve)} />
      ))}
      {sendError ? (
        <Text accessibilityRole="alert" style={[type.meta, styles.sendError, { color: palette.proof }]}>
          {sendError}
        </Text>
      ) : null}
      <Composer
        host={host}
        running={running}
        elapsed={elapsed}
        commands={commands}
        busy={sending}
        keyboardOpen={keyboard > 0}
        onSend={deliver}
        onTranscribe={host === 'desk' ? (audio) => transcribe(computer, audio) : undefined}
        computer={computer}
        onListen={() => warmVoice(computer, taskId)}
        onStop={stop}
        shortcuts={!shortcuts ? [] : host === 'code' ? CODE_SHORTCUTS : DESK_SHORTCUTS}
        modes={otherModes}
        approval={approval}
        onApproval={() => {
          Haptics.selectionAsync().catch(() => {});
          modes.clearError();
          void modes.load();
          setApprovalOpen(true);
        }}
        onModes={() => {
          Haptics.selectionAsync().catch(() => {});
          modes.clearError();
          void modes.load();
          setModesOpen(true);
        }}
      />
      <ApprovalSheet open={approvalOpen} mode={approval} changing={!!modes.changing} error={modes.error}
        onChange={async (mode, value) => {
          if (await modes.change(mode, value)) setApprovalOpen(false);
        }}
        onClose={() => setApprovalOpen(false)}
      />
      <ModesSheet open={modesOpen} modes={otherModes} changing={modes.changing} error={modes.error} onChange={modes.change} onClose={() => setModesOpen(false)} />
      <FolderSheet
        open={!!folderFor}
        projects={projects}
        bottom={insets.bottom}
        onClose={() => setFolderFor(null)}
        onChoose={async (root) => {
          const waiting = folderFor;
          setFolderFor(null);
          if (waiting) await deliver(waiting.text, { images: [], mode: waiting.mode, folder: root });
        }}
      />
    </View>
  );
}

/**
 * A tool waiting for your say. Once answered it folds down to its verdict,
 * a chip that pops in, and leaves with the next refresh.
 */
function ApprovalCard({ approval, answering, onDecide }: { approval: Approval; answering: string; onDecide: (approve: boolean) => Promise<boolean> }) {
  const palette = usePalette();
  const reduced = useReducedMotion();
  const insets = useSafeAreaInsets();
  const [verdict, setVerdict] = useState<boolean | null>(null);
  const [reading, setReading] = useState(false); // the plan, full screen
  const decide = async (approve: boolean) => {
    if (!(await onDecide(approve))) return;
    easeNextLayout(reduced);
    setVerdict(approve);
  };
  if (verdict !== null) {
    return (
      <View accessibilityLiveRegion="polite" style={[styles.approval, styles.verdict, { borderColor: verdict ? palette.live : palette.proof, backgroundColor: palette.panel }]}>
        <Grow style={styles.verdictMark}>
          <Icon name={verdict ? 'check' : 'x'} size={18} color={verdict ? palette.live : palette.proof} />
        </Grow>
        <Text numberOfLines={1} style={[type.chip, styles.grow, { color: verdict ? palette.live : palette.proof }]}>
          {`${verdict ? 'APPROVED' : 'REJECTED'} · ${(approval.title || 'the tool').toUpperCase()}`}
        </Text>
      </View>
    );
  }
  const plan = approval.kind === 'plan';
  const actions = (
    <View style={styles.approvalActions}>
      <View style={styles.grow}>
        <Button label="Reject" kind="danger" disabled={!!answering} onPress={() => decide(false)} />
      </View>
      <View style={styles.grow}>
        <Button label="Approve" busy={answering === approval.id} disabled={!!answering} onPress={() => decide(true)} />
      </View>
    </View>
  );
  return (
    <Strike accessibilityRole="alert" style={[styles.approval, { borderColor: palette.accent, backgroundColor: palette.panel }]}>
      <Chip label={approval.title || (plan ? 'Plan approval' : 'Approval needed')} strike />
      <ScrollView showsVerticalScrollIndicator={false} style={styles.approvalText} nestedScrollEnabled>
        <Markdown text={approval.text || 'Nova wants to run a tool.'} />
      </ScrollView>
      {plan ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Read the whole plan"
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            setReading(true);
          }}
          style={styles.readPlan}
        >
          <Icon name="maximize-2" size={14} color={palette.accent} />
          <Text style={[type.chip, { color: palette.accent }]}>READ THE WHOLE PLAN</Text>
        </Pressable>
      ) : null}
      {actions}
      {plan ? (
        <Sheet
          open={reading}
          onClose={() => setReading(false)}
          style={[styles.planSheet, { backgroundColor: palette.ground, borderColor: palette.line, paddingBottom: insets.bottom + 12 }]}
        >
          <View style={styles.planHead}>
            <Text accessibilityRole="header" numberOfLines={1} style={[type.title, styles.grow, { color: palette.ink }]}>
              {approval.title || 'Plan approval'}
            </Text>
            <Button label="Close" kind="ghost" onPress={() => setReading(false)} />
          </View>
          <ScrollView showsVerticalScrollIndicator={false} style={styles.grow} contentContainerStyle={styles.planBody}>
            <Markdown text={approval.text} />
          </ScrollView>
          <View style={styles.approvalActions}>
            <View style={styles.grow}>
              <Button label="Reject" kind="danger" disabled={!!answering} onPress={() => { setReading(false); void decide(false); }} />
            </View>
            <View style={styles.grow}>
              <Button label="Approve" busy={answering === approval.id} disabled={!!answering} onPress={() => { setReading(false); void decide(true); }} />
            </View>
          </View>
        </Sheet>
      ) : null}
    </Strike>
  );
}

/** NovaDesk: choose the folder a task without one works in; NovaDesk opens it. */
function FolderSheet({
  open,
  projects,
  bottom,
  onClose,
  onChoose,
}: {
  open: boolean;
  projects: Project[];
  bottom: number;
  onClose: () => void;
  onChoose: (root: string) => void;
}) {
  const palette = usePalette();
  return (
    <Sheet open={open} onClose={onClose} style={[styles.sheet, { paddingBottom: bottom + 16, backgroundColor: palette.ground, borderColor: palette.line }]}>
      <>
        <Text style={[type.title, { color: palette.ink }]}>Choose a folder</Text>
        <Text style={[type.small, { color: palette.muted }]}>
          NovaDesk has no folder open. Pick where this task works; NovaDesk opens it and sends your message.
        </Text>
        <ScrollView showsVerticalScrollIndicator={false} style={styles.folders}>
          {projects.length ? (
            projects.map((project) => (
              <Pressable
                key={project.root}
                accessibilityRole="button"
                onPress={() => onChoose(project.root)}
                style={({ pressed }) => [styles.folder, { borderColor: palette.line, opacity: pressed ? 0.7 : 1 }]}
              >
                <Text style={[type.small, { color: palette.ink, fontFamily: fonts.monoBold }]}>{project.name}</Text>
                <Text numberOfLines={1} style={[type.meta, { color: palette.muted }]}>
                  {project.root}
                </Text>
              </Pressable>
            ))
          ) : (
            <Text style={[type.small, { color: palette.muted }]}>
              NovaDesk has no recent folders yet. Open one on the computer once; it is offered here after that.
            </Text>
          )}
        </ScrollView>
        <Button label="Cancel" kind="ghost" onPress={onClose} />
      </>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  grow: { flex: 1 },
  banner: { borderBottomWidth: 1, paddingHorizontal: 16, paddingVertical: 6 },
  log: { padding: 14, gap: 10, flexGrow: 1 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingTop: 80, paddingHorizontal: 24 },
  jump: { borderRadius: radius.pill, position: 'absolute', right: 14, bottom: 12, borderWidth: 1, minHeight: 40, paddingHorizontal: 14, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center' },
  approval: { borderRadius: radius.plate, borderWidth: 1, marginHorizontal: 12, marginBottom: 8, padding: 12, gap: 8 },
  approvalText: { maxHeight: 200 },
  approvalActions: { flexDirection: 'row', gap: 8 },
  verdict: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingVertical: 8 },
  verdictMark: { width: 24, alignItems: 'center' },
  readPlan: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', minHeight: 36 },
  planSheet: { position: 'absolute', left: 0, right: 0, bottom: 0, top: '7%', borderTopWidth: 1, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card, paddingHorizontal: 18, paddingTop: 6, gap: 12 },
  planHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  planBody: { paddingBottom: 16 },
  sendError: { paddingHorizontal: 14, paddingBottom: 4 },
  sheet: { borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card, position: 'absolute', left: 0, right: 0, bottom: 0, borderTopWidth: 1, padding: 18, gap: 12, maxHeight: '75%' },
  folders: { flexGrow: 0 },
  folder: { borderRadius: radius.field, borderWidth: 1, minHeight: 52, paddingHorizontal: 12, paddingVertical: 8, marginBottom: 8, justifyContent: 'center' },
});
