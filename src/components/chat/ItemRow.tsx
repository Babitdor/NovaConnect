import * as Clipboard from 'expo-clipboard';
import * as Haptics from '../../lib/haptics';
import { memo, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Animated, Easing, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { readItem } from '../../lib/api';
import type { Computer } from '../../lib/api';
import { numberedDiff, skillName, skillText, toolCounts, toolKind, toolRunSummary, toolRunTitle, toolsOf, toolTitle } from '../../lib/items';
import type { Item, Step, ThinkingItem, ToolItem, ToolKind } from '../../lib/items';
import { easeNextLayout, POP, useAppear, useReducedMotion, useSpringTo } from '../../lib/motion';
import { fonts, type, usePalette, radius } from '../../lib/theme';
import { Icon } from '../Icon';
import type { IconName } from '../Icon';
import { Sheet } from '../Sheet';
import { Markdown } from '../Markdown';
import { SendReply } from '../../lib/sendReply';
import { Chip, Pop } from '../ui';
import { ImageView } from './ImageView';
import { Pressable } from '../Press';

type Props = {
  item: Item;
  computer: Computer;
  taskId: string;
  strike?: boolean;
  onAnswer?: (text: string) => void | Promise<boolean>;
};

/**
 * One transcript item, drawn natively. A message you send grows out of the
 * send button, a reply unfurls from the top left, anything else fades in;
 * history is still.
 */
function ItemRowView({ item, computer, taskId, strike = false, onAnswer }: Props) {
  const motion = useAppear(strike, item.kind === 'user' ? 'right bottom' : item.kind === 'assistant' ? 'left top' : undefined);
  let body: React.ReactNode;
  switch (item.kind) {
    case 'user':
      body = <UserBubble item={item} computer={computer} />;
      break;
    case 'assistant':
      body = <AssistantBlock item={item} taskId={taskId} onAnswer={onAnswer} />;
      break;
    case 'thinking':
      body = <ThinkingBlock item={item} />;
      break;
    case 'tool': {
      const skill = skillName(item);
      body = skill ? <SkillLine item={item} name={skill} computer={computer} taskId={taskId} /> : <ToolLine item={item} computer={computer} taskId={taskId} />;
      break;
    }
    case 'todos':
      body = <TodoCard item={item} />;
      break;
    case 'subagent':
      body = <SubagentRow item={item} />;
      break;
    case 'team':
      body = <TeamNote item={item} />;
      break;
    case 'image':
      body = <ImageView computer={computer} image={item.image} width={item.width} height={item.height} caption={item.caption} compact={item.compact} />;
      break;
    case 'question':
      body = <QuestionCard item={item} onAnswer={onAnswer} />;
      break;
    case 'notice':
      body = <Notice text={item.text} />;
      break;
    case 'error':
      body = <Notice text={item.text} error />;
      break;
    default:
      body = null;
  }
  return <Animated.View style={motion}>{body}</Animated.View>;
}

export const ItemRow = memo(ItemRowView);

// -- messages -------------------------------------------------------------------------

function useCopy(text: string) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!text) return;
    await Clipboard.setStringAsync(text);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };
  return { copied, copy };
}

/** A sent prompt taller than this opens folded, with a toggle to read all of it. */
const FOLD = 240;

function UserBubble({ item, computer }: { item: Extract<Item, { kind: 'user' }>; computer: Computer }) {
  const palette = usePalette();
  const reduced = useReducedMotion();
  const { copied, copy } = useCopy(item.text);
  const [tall, setTall] = useState(false);
  const [open, setOpen] = useState(false);
  const folded = tall && !open;
  const label = item.via === 'terminal' ? 'YOU · TERMINAL' : item.steered ? 'YOU · STEER' : item.voice ? 'YOU · VOICE' : 'YOU';
  return (
    <Pressable
      onLongPress={copy}
      delayLongPress={350}
      accessibilityHint="Long-press to copy"
      style={[styles.user, { borderColor: palette.accent }]}
    >
      <View style={styles.head}>
        <Text style={[type.chip, { color: palette.muted }]}>{label}</Text>
        {copied ? <Chip label="Copied" tone="live" strike /> : null}
      </View>
      {item.images?.length ? (
        <View style={styles.thumbs}>
          {item.images.map((image) => (
            <ImageView key={image} computer={computer} image={image} thumb />
          ))}
        </View>
      ) : null}
      {item.text ? (
        <View style={folded ? styles.folded : null}>
          {/* Measured at full height inside the clip; a fold that hid only a line or two is not worth one.
              Once folded it stays foldable: the toggle can widen the bubble, re-wrap the text under the
              threshold and unfold it again, every frame, and the whole chat shook with it. */}
          <View
            onLayout={(event) => {
              if (event.nativeEvent.layout.height > FOLD * 1.25) setTall(true);
            }}
          >
            <Markdown text={item.text} />
          </View>
        </View>
      ) : null}
      {tall ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={open ? 'Show less of this message' : 'Show the whole message'}
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            easeNextLayout(reduced);
            setOpen((value) => !value);
          }}
          style={styles.showMore}
        >
          <Text style={[type.chip, { color: palette.accent }]}>{open ? 'SHOW LESS' : 'SHOW MORE'}</Text>
          <Icon name={open ? 'chevron-up' : 'chevron-down'} size={16} color={palette.accent} />
        </Pressable>
      ) : null}
    </Pressable>
  );
}

function AssistantBlock({ item, taskId, onAnswer }: { item: Extract<Item, { kind: 'assistant' }>; taskId: string; onAnswer?: Props['onAnswer'] }) {
  const palette = usePalette();
  const { copied, copy } = useCopy(item.text);
  return (
    <Pressable
      onLongPress={copy}
      delayLongPress={350}
      accessibilityHint="Long-press to copy"
      style={[styles.assistant, { borderLeftColor: palette.accent, backgroundColor: palette.panel, borderColor: palette.line }]}
    >
      <View style={styles.head}>
        <Text style={[type.chip, { color: palette.accent }]}>{(item.author || 'Nova').toUpperCase()}</Text>
        {copied ? <Chip label="Copied" tone="live" strike /> : item.streaming ? <Caret /> : null}
      </View>
      <SendReply value={onAnswer ?? null}>
        <Markdown id={`${taskId}:${item.id}`} text={withoutImages(item.text)} />
      </SendReply>
    </Pressable>
  );
}

/** Image markup in a reply: the images themselves arrive as their own items. */
function withoutImages(text: string): string {
  return text.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\n{3,}/g, '\n\n').trim();
}

/** The writing caret while a reply streams: it breathes rather than blinks; still under reduced motion. */
function Caret() {
  const palette = usePalette();
  const reduced = useReducedMotion();
  const [glow] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (reduced) return;
    const half = (toValue: number) => Animated.timing(glow, { toValue, duration: 520, easing: Easing.inOut(Easing.sin), useNativeDriver: true });
    const animation = Animated.loop(Animated.sequence([half(0.15), half(1)]));
    animation.start();
    return () => {
      animation.stop();
      glow.setValue(1);
    };
  }, [reduced, glow]);
  return <Animated.View accessibilityLabel="Writing" style={[styles.caret, { backgroundColor: palette.accent, opacity: glow }]} />;
}

/** A chevron that turns to point down when its row opens. */
function Chevron({ open }: { open: boolean }) {
  const palette = usePalette();
  const turn = useSpringTo(open ? 1 : 0, POP);
  return (
    <Animated.View style={{ transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '90deg'] }) }] }}>
      <Icon name="chevron-right" size={18} color={palette.muted} />
    </Animated.View>
  );
}

// -- tools and reasoning: a quiet line in the chat, the detail in a panel ---------------------

const KIND_ICON: Record<ToolKind, IconName> = {
  edit: 'edit-2',
  run: 'terminal',
  search: 'search',
  read: 'file-text',
  web: 'globe',
  other: 'tool',
};

/** Lines added and removed, as +n −n. */
function Counts({ added, removed }: { added: number; removed: number }) {
  const palette = usePalette();
  return (
    <>
      {added ? <Text style={[type.small, { color: palette.live }]}>{`+${added}`}</Text> : null}
      {removed ? <Text style={[type.small, { color: palette.proof }]}>{`−${removed}`}</Text> : null}
    </>
  );
}

/** One line in the chat for tool calls or reasoning; tapping it opens the panel. */
function SummaryLine({
  icon,
  text,
  label,
  running = false,
  failed = false,
  counts,
  onPress,
}: {
  icon: IconName;
  text: string;
  label: string;
  running?: boolean;
  failed?: boolean;
  counts?: { added: number; removed: number };
  onPress: () => void;
}) {
  const palette = usePalette();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint="Opens the details" onPress={onPress} style={styles.line}>
      {/* A finished step pops its icon in where the spinner was. */}
      <Pop on={!running} style={styles.glyph}>
        {running ? <ActivityIndicator size="small" color={palette.muted} /> : <Icon name={failed ? 'x' : icon} size={16} color={failed ? palette.proof : palette.muted} />}
      </Pop>
      <Text numberOfLines={1} style={[type.small, styles.shrink, { color: palette.muted }]}>
        {text}
      </Text>
      {counts ? <Counts {...counts} /> : null}
      <Icon name="chevron-right" size={16} color={palette.muted} />
    </Pressable>
  );
}

/** The detail panel: a tall sheet with a close button and a title, its body scrolling. */
function Panel({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <Sheet open={open} onClose={onClose} style={[styles.panel, { backgroundColor: palette.panel, borderColor: palette.line, paddingBottom: insets.bottom }]}>
      <View style={styles.panelHead}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} pressScale={0.9} style={styles.close}>
          <Icon name="x" size={24} color={palette.ink} />
        </Pressable>
        <Text numberOfLines={1} accessibilityRole="header" style={[type.small, styles.panelTitle, { color: palette.ink }]}>
          {title}
        </Text>
        <View style={styles.close} />
      </View>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.panelBody}>{children}</ScrollView>
    </Sheet>
  );
}

function ThinkingBlock({ item }: { item: Extract<Item, { kind: 'thinking' }> }) {
  const palette = usePalette();
  const [open, setOpen] = useState(false);
  const lines = item.text.trim().split('\n');
  const last = lines[lines.length - 1] ?? '';
  return (
    <>
      <SummaryLine
        icon="cpu"
        running={item.active}
        text={item.active ? `Thinking · ${last}` : 'Reasoned'}
        label={item.active ? 'Thinking. Show reasoning' : 'Reasoning. Show'}
        onPress={() => setOpen(true)}
      />
      <Panel open={open} onClose={() => setOpen(false)} title={item.active ? 'Thinking' : 'Reasoning'}>
        <Text selectable style={[styles.thought, { color: palette.ink }]}>
          {item.text.trim()}
        </Text>
      </Panel>
    </>
  );
}

/** A single tool call in the chat: its line, and a panel with the one entry. */
function ToolLine({ item, computer, taskId }: { item: ToolItem; computer: Computer; taskId: string }) {
  const [open, setOpen] = useState(false);
  const title = toolTitle(item);
  return (
    <>
      <SummaryLine
        icon={KIND_ICON[toolKind(item)]}
        text={title}
        label={`Tool ${title}${item.running ? ', running' : item.ok === false ? ', failed' : ''}`}
        running={item.running}
        failed={item.ok === false}
        counts={toolCounts([item])}
        onPress={() => setOpen(true)}
      />
      <Panel open={open} onClose={() => setOpen(false)} title={title}>
        <ToolEntry item={item} computer={computer} taskId={taskId} last />
      </Panel>
    </>
  );
}

/** A loaded skill: "Loaded skill · name", and the skill's text in the panel. */
function SkillLine({ item, name, computer, taskId }: { item: ToolItem; name: string; computer: Computer; taskId: string }) {
  const palette = usePalette();
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState<string | null>(null);
  const failed = item.ok === false;
  const text = skillText(full ?? item.output ?? '').trim();
  // Claude Code's Skill tool answers "Launching skill: …" and hands the text to
  // the model directly, so there may be nothing more to show.
  const thin = !text || /^Launching skill/i.test(text);
  const show = () => {
    setOpen(true);
    // NovaCode and NovaDesk clip long output for the phone; a bot chat has no task to ask.
    if (item.truncated && taskId && full === null) readItem(computer, taskId, item.id).then(setFull, () => setFull(item.output ?? ''));
  };
  return (
    <>
      <SummaryLine
        icon="book-open"
        text={`Loaded skill · ${name}`}
        label={`Loaded skill ${name}${item.running ? ', loading' : failed ? ', failed' : ''}. Show the skill`}
        running={item.running}
        failed={failed}
        onPress={show}
      />
      <Panel open={open} onClose={() => setOpen(false)} title={name}>
        {failed ? (
          <Text selectable style={[styles.code, { color: palette.proof }]}>{text || 'The skill could not be loaded.'}</Text>
        ) : thin ? (
          <Text style={[type.small, { color: palette.muted }]}>
            {`${text ? `${text}. ` : ''}This harness loaded the skill's text straight into the agent, so it isn't in the chat.`}
          </Text>
        ) : (
          <Markdown text={text} />
        )}
        {item.truncated && (full === null || !taskId) ? (
          <Text style={[type.meta, { color: palette.muted }]}>{taskId ? 'Loading the rest…' : 'Shortened for the phone.'}</Text>
        ) : null}
      </Panel>
    </>
  );
}

/** A run of steps in the chat: one line in words, every tool call and its reasoning in the panel. */
function ToolGroupView({ steps, computer, taskId, strike = false }: { steps: Step[]; computer: Computer; taskId: string; strike?: boolean }) {
  const motion = useAppear(strike);
  const [open, setOpen] = useState(false);
  const tools = toolsOf(steps);
  const summary = toolRunSummary(tools);
  const running = tools.find((tool) => tool.running);
  const thinking = steps.find((step): step is ThinkingItem => step.kind === 'thinking' && !!step.active);
  const title = toolRunTitle(tools);
  return (
    <Animated.View style={motion}>
      <SummaryLine
        icon={running ? KIND_ICON[toolKind(running)] : thinking ? 'cpu' : KIND_ICON[toolKind(tools[tools.length - 1])]}
        text={running ? toolTitle(running) : thinking ? 'Thinking' : title}
        label={`${tools.length} tool calls. ${title}`}
        running={summary.running || !!thinking}
        failed={!running && !thinking && summary.failed > 0}
        counts={toolCounts(tools)}
        onPress={() => setOpen(true)}
      />
      <Panel open={open} onClose={() => setOpen(false)} title={title}>
        {steps.map((step, index) =>
          step.kind === 'tool' ? (
            <ToolEntry key={step.id} item={step} computer={computer} taskId={taskId} last={index === steps.length - 1} />
          ) : (
            <ThoughtEntry key={step.id} item={step} last={index === steps.length - 1} />
          ),
        )}
      </Panel>
    </Animated.View>
  );
}

/** Reasoning between tool calls, on the panel's timeline: closed, as it is long. */
function ThoughtEntry({ item, last }: { item: ThinkingItem; last: boolean }) {
  const palette = usePalette();
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const text = item.text.trim();
  return (
    <View style={styles.entry}>
      <View style={styles.rail}>
        <View style={styles.railIcon}>
          {item.active ? <ActivityIndicator size="small" color={palette.accent} /> : <Icon name="cpu" size={20} color={palette.muted} />}
        </View>
        {!last ? <View style={[styles.railLine, { backgroundColor: palette.line }]} /> : null}
      </View>
      <View style={styles.entryMain}>
        <Pressable accessibilityRole="button" accessibilityLabel={item.active ? 'Thinking. Show reasoning' : 'Reasoning. Show'} accessibilityState={{ expanded: open }} disabled={!text} onPress={() => {
            easeNextLayout(reduced);
            setOpen((value) => !value);
          }} style={styles.entryHead}>
          <Text numberOfLines={open ? undefined : 2} style={[type.small, styles.shrink, { color: palette.muted }]}>
            {open || !text ? (item.active ? 'Thinking' : 'Reasoned') : text.split('\n')[0]}
          </Text>
          <View style={styles.grow} />
          {text ? <Chevron open={open} /> : null}
        </Pressable>
        {open ? (
          <Text selectable style={[styles.thought, { color: palette.ink }]}>
            {text}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

export const ToolGroup = memo(ToolGroupView);

/**
 * One tool call in a panel: its icon on a timeline rail, its title and counts,
 * and beneath them the diff, input and output. Open unless there is nothing to show.
 */
export function ToolEntry({ item, computer, taskId, last = true }: { item: ToolItem; computer: Computer; taskId: string; last?: boolean }) {
  const palette = usePalette();
  const reduced = useReducedMotion();
  const expandable = !!(item.input || item.output || item.diff);
  const [open, setOpen] = useState(expandable);
  const [full, setFull] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const failed = item.ok === false;
  const running = !!item.running;
  const output = full ?? item.output ?? '';
  const title = toolTitle(item);

  const loadFull = async () => {
    setLoading(true);
    try {
      setFull(await readItem(computer, taskId, item.id));
    } catch {
      setFull(item.output ?? '');
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.entry}>
      <View style={styles.rail}>
        <Pop on={!running} style={styles.railIcon}>
          {running ? (
            <ActivityIndicator size="small" color={palette.accent} />
          ) : (
            <Icon name={failed ? 'x' : KIND_ICON[toolKind(item)]} size={20} color={failed ? palette.proof : palette.ink} />
          )}
        </Pop>
        {!last ? <View style={[styles.railLine, { backgroundColor: palette.line }]} /> : null}
      </View>
      <View style={styles.entryMain}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${title}${running ? ', running' : failed ? ', failed' : ''}`}
          accessibilityState={{ expanded: open }}
          disabled={!expandable}
          onPress={() => {
            easeNextLayout(reduced);
            setOpen((value) => !value);
          }}
          style={styles.entryHead}
        >
          <Text numberOfLines={2} style={[type.small, styles.shrink, { color: palette.ink }]}>
            {title}
          </Text>
          <Counts {...toolCounts([item])} />
          {item.duration != null && !running ? <Text style={[type.meta, { color: palette.muted }]}>{`${item.duration}s`}</Text> : null}
          <View style={styles.grow} />
          {expandable ? <Chevron open={open} /> : null}
        </Pressable>
        {open ? (
          <View style={styles.entryBody}>
            {item.diff ? <DiffBlock text={item.diff} /> : null}
            {item.input && !item.diff ? <CodeBlock label="INPUT" text={item.input} /> : null}
            {output && !item.diff ? <CodeBlock label={failed ? 'ERROR' : 'OUTPUT'} text={output} tone={failed ? palette.proof : undefined} /> : null}
            {item.truncated && full === null ? (
              <Pressable accessibilityRole="button" onPress={loadFull} style={[styles.more, { borderColor: palette.line }]}>
                {loading ? <ActivityIndicator size="small" color={palette.accent} /> : <Text style={[type.chip, { color: palette.accent }]}>SHOW FULL OUTPUT</Text>}
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

function CodeBlock({ label, text, tone }: { label: string; text: string; tone?: string }) {
  const palette = usePalette();
  return (
    <View style={styles.codeWrap}>
      <Text style={[type.chip, { color: palette.muted }]}>{label}</Text>
      <View style={[styles.block, { borderColor: palette.line, backgroundColor: palette.screen }]}>
        <Text selectable style={[styles.code, styles.codePad, { color: tone ?? palette.ink }]}>
          {text.length > 20_000 ? `${text.slice(0, 20_000)}\n…` : text}
        </Text>
      </View>
    </View>
  );
}

const MAX_DIFF_LINES = 400;

/**
 * A diff as numbered lines: a fixed gutter of line numbers and the code
 * beside it, scrolling sideways. Added and removed lines are tinted across
 * the whole row.
 */
function DiffBlock({ text }: { text: string }) {
  const palette = usePalette();
  const lines = useMemo(() => numberedDiff(text).slice(0, MAX_DIFF_LINES), [text]);
  const tint = { add: palette.live, remove: palette.proof, plain: 'transparent' };
  return (
    <View style={[styles.block, { borderColor: palette.line, backgroundColor: palette.screen }]}>
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <View style={styles.tints}>
          {lines.map((line, index) => (
            <View key={index} style={[styles.codeLine, { backgroundColor: tint[line.tone], opacity: line.tone === 'plain' ? 0 : 0.16 }]} />
          ))}
        </View>
      </View>
      <View style={styles.blockRow}>
        <View style={[styles.gutter, { borderRightColor: palette.line }]}>
          {lines.map((line, index) => (
            <Text key={index} style={[styles.code, styles.codeLine, styles.number, { color: palette.muted }]}>
              {line.number}
            </Text>
          ))}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.diffScroll}>
          <View>
            {lines.map((line, index) => (
              <Text key={index} selectable style={[styles.code, styles.codeLine, { color: line.tone === 'remove' ? palette.proof : palette.ink }]}>
                {line.text || ' '}
              </Text>
            ))}
          </View>
        </ScrollView>
      </View>
    </View>
  );
}

// -- plan, team, questions -----------------------------------------------------------------

export function TodoCard({ item }: { item: Extract<Item, { kind: 'todos' }> }) {
  const palette = usePalette();
  const done = item.todos.filter((t) => t.status === 'completed').length;
  return (
    <View style={[styles.card, { borderColor: palette.line, backgroundColor: palette.panel }]}>
      <View style={styles.row}>
        <Chip label="Plan" />
        <Text style={[type.meta, { color: palette.muted }]}>{`${done}/${item.todos.length} done`}</Text>
      </View>
      {item.todos.map((todo, index) => {
        const glyph = todo.status === 'completed' ? 'check-square' : todo.status === 'in_progress' ? 'play' : 'square';
        const color = todo.status === 'completed' ? palette.muted : todo.status === 'in_progress' ? palette.accent : palette.ink;
        return (
          <View key={index} style={styles.todo}>
            <View style={{ width: 22, paddingTop: 3 }}>
              <Icon name={glyph} size={14} color={color} />
            </View>
            <Text style={[type.small, styles.grow, { color, textDecorationLine: todo.status === 'completed' ? 'line-through' : 'none' }]}>
              {todo.content}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

export function SubagentRow({ item }: { item: Extract<Item, { kind: 'subagent' }> }) {
  const palette = usePalette();
  const running = item.status === 'running';
  const failed = item.status === 'failed' || item.status === 'stopped';
  return (
    <View style={[styles.subagent, { borderColor: palette.line, borderLeftColor: failed ? palette.proof : palette.live }]}>
      <View style={styles.row}>
        {running ? <ActivityIndicator size="small" color={palette.live} /> : null}
        <Text style={[type.chip, { color: palette.live }]}>{item.agent.toUpperCase()}</Text>
        <Text numberOfLines={1} style={[type.meta, styles.grow, { color: palette.ink }]}>
          {item.label}
        </Text>
        <Chip label={item.duration ? `${item.status} · ${item.duration}s` : item.status} tone={failed ? 'proof' : running ? 'accent' : 'live'} />
      </View>
      {item.preview && running ? (
        <Text numberOfLines={2} style={[type.meta, { color: palette.muted }]}>
          {item.preview}
        </Text>
      ) : null}
      {item.error ? <Text style={[type.meta, { color: palette.proof }]}>{item.error}</Text> : null}
    </View>
  );
}

function TeamNote({ item }: { item: Extract<Item, { kind: 'team' }> }) {
  const palette = usePalette();
  return (
    <View style={[styles.team, { borderColor: palette.line }]}>
      <Text style={[type.chip, { color: palette.live }]}>
        {`${item.sender.toUpperCase()} → ${item.to.toUpperCase()}${item.report ? ' · REPORT' : ''}`}
      </Text>
      <Markdown text={item.text} />
    </View>
  );
}

function QuestionCard({ item, onAnswer }: { item: Extract<Item, { kind: 'question' }>; onAnswer?: (text: string) => void }) {
  const palette = usePalette();
  return (
    <View style={[styles.card, { borderColor: item.open ? palette.accent : palette.line, backgroundColor: palette.panel }]}>
      <Chip label={item.open ? 'Nova asks' : 'Answered'} tone={item.open ? 'accent' : 'muted'} />
      <Markdown text={item.text.replace(/^❓\s*\*\*Question:\*\*\s*/, '')} />
      {item.open && item.options.length ? (
        <View style={styles.options}>
          {item.options.map((option, index) => (
            <Pressable
              key={index}
              accessibilityRole="button"
              accessibilityLabel={`Answer: ${option}`}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                onAnswer?.(String(index + 1));
              }}
              style={({ pressed }) => [styles.option, { borderColor: palette.accent, opacity: pressed ? 0.7 : 1 }]}
            >
              <Text style={[type.chip, { color: palette.accent }]}>{index + 1}</Text>
              <Text style={[type.small, styles.grow, { color: palette.ink }]}>{option}</Text>
            </Pressable>
          ))}
        </View>
      ) : item.open ? (
        <Text style={[type.meta, { color: palette.muted }]}>Type your answer below.</Text>
      ) : null}
    </View>
  );
}

function Notice({ text, error = false }: { text: string; error?: boolean }) {
  const palette = usePalette();
  return (
    <View style={[styles.notice, { borderColor: error ? palette.proof : palette.line }]}>
      <Markdown text={text} color={error ? palette.proof : palette.muted} />
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  grow: { flex: 1 },
  user: { borderRadius: radius.plate, alignSelf: 'flex-end', maxWidth: '88%', borderWidth: 1, paddingVertical: 10, paddingHorizontal: 12, gap: 6 },
  thumbs: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  folded: { maxHeight: FOLD, overflow: 'hidden' },
  showMore: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 4, minHeight: 44 },
  assistant: { borderRadius: radius.plate, borderWidth: 1, paddingVertical: 10, paddingHorizontal: 12, gap: 6 },
  caret: { width: 8, height: 14 },
  shrink: { flexShrink: 1 },
  thought: { fontFamily: fonts.mono, fontSize: 13, lineHeight: 20 },
  // The quiet line in the chat: no border, just icon, words, counts and a chevron.
  line: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, alignSelf: 'flex-start', maxWidth: '100%', paddingHorizontal: 4 },
  glyph: { width: 20, alignItems: 'center' },
  // The panel: a tall sheet, rounded at the top.
  panel: { position: 'absolute', left: 0, right: 0, bottom: 0, top: '7%', borderTopWidth: 1, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card },
  panelHead: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, minHeight: 52 },
  panelTitle: { flex: 1, textAlign: 'center', fontSize: 17 },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  panelBody: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 24 },
  // A timeline entry: the icon on a rail, the rail running down to the next entry.
  entry: { flexDirection: 'row', gap: 12 },
  rail: { width: 28, alignItems: 'center' },
  railIcon: { height: 44, justifyContent: 'center' },
  railLine: { width: 1, flex: 1, marginBottom: 4 },
  entryMain: { flex: 1, paddingBottom: 20 },
  entryHead: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  entryBody: { gap: 10 },
  codeWrap: { gap: 4 },
  block: { borderWidth: 1, borderRadius: radius.field, overflow: 'hidden' },
  blockRow: { flexDirection: 'row', paddingVertical: 6 },
  tints: { paddingVertical: 6 },
  gutter: { borderRightWidth: 1, paddingHorizontal: 8 },
  number: { textAlign: 'right', minWidth: 36 },
  diffScroll: { paddingHorizontal: 10 },
  code: { fontFamily: fonts.mono, fontSize: 12, lineHeight: 20 },
  codeLine: { height: 20 },
  codePad: { padding: 10 },
  more: { borderRadius: radius.pill, borderWidth: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  card: { borderRadius: radius.plate, borderWidth: 1, padding: 12, gap: 8 },
  todo: { flexDirection: 'row', gap: 6 },
  subagent: { borderRadius: radius.field, borderWidth: 1, paddingVertical: 8, paddingHorizontal: 10, gap: 4 },
  team: { borderLeftWidth: 1, paddingLeft: 10, gap: 4, borderColor: 'transparent' },
  options: { gap: 6 },
  // Not a pill: an answer that wraps to two or three lines would run out past the round ends.
  option: { borderRadius: radius.field, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, minHeight: 44, paddingHorizontal: 14, paddingVertical: 10 },
  notice: { borderRadius: radius.field, borderWidth: 1, borderStyle: 'dashed', paddingVertical: 8, paddingHorizontal: 10 },
});
