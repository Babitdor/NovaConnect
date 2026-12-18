import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { memo, useEffect, useState } from 'react';
import { ActivityIndicator, Animated, StyleSheet, Text, View } from 'react-native';

import { readItem } from '../../lib/api';
import type { Computer } from '../../lib/api';
import { diffLines, toolRunSummary, toolSummary } from '../../lib/items';
import type { Item, ToolItem } from '../../lib/items';
import { useReducedMotion, useStrike } from '../../lib/motion';
import { fonts, type, usePalette, radius } from '../../lib/theme';
import { Icon } from '../Icon';
import { Markdown } from '../Markdown';
import { Chip } from '../ui';
import { ImageView } from './ImageView';
import { Pressable } from '../Press';

type Props = {
  item: Item;
  computer: Computer;
  taskId: string;
  strike?: boolean;
  onAnswer?: (text: string) => void;
};

/** One transcript item, drawn natively. New items strike in; history is still. */
function ItemRowView({ item, computer, taskId, strike = false, onAnswer }: Props) {
  const motion = useStrike(item.kind === 'tool' || item.kind === 'thinking' ? 'chip' : 'row', 0, strike);
  let body: React.ReactNode;
  switch (item.kind) {
    case 'user':
      body = <UserBubble item={item} computer={computer} />;
      break;
    case 'assistant':
      body = <AssistantBlock item={item} />;
      break;
    case 'thinking':
      body = <ThinkingBlock item={item} />;
      break;
    case 'tool':
      body = <ToolCard item={item} computer={computer} taskId={taskId} />;
      break;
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
      body = <ImageView computer={computer} image={item.image} width={item.width} height={item.height} caption={item.caption} />;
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

function UserBubble({ item, computer }: { item: Extract<Item, { kind: 'user' }>; computer: Computer }) {
  const palette = usePalette();
  const { copied, copy } = useCopy(item.text);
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
      {item.text ? <Markdown text={item.text} /> : null}
    </Pressable>
  );
}

function AssistantBlock({ item }: { item: Extract<Item, { kind: 'assistant' }> }) {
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
      <Markdown text={withoutImages(item.text)} />
    </Pressable>
  );
}

/** Image markup in a reply: the images themselves arrive as their own items. */
function withoutImages(text: string): string {
  return text.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\n{3,}/g, '\n\n').trim();
}

/** The writing caret while a reply streams; still under reduced motion. */
function Caret() {
  const palette = usePalette();
  const reduced = useReducedMotion();
  const [on, setOn] = useState(true);
  useEffect(() => {
    if (reduced) return;
    const timer = setInterval(() => setOn((value) => !value), 530);
    return () => clearInterval(timer);
  }, [reduced]);
  return <View accessibilityLabel="Writing" style={[styles.caret, { backgroundColor: on ? palette.accent : 'transparent' }]} />;
}

function ThinkingBlock({ item }: { item: Extract<Item, { kind: 'thinking' }> }) {
  const palette = usePalette();
  const [open, setOpen] = useState(false);
  const lines = item.text.trim().split('\n');
  const last = lines[lines.length - 1] ?? '';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={item.active ? 'Thinking. Show reasoning' : 'Reasoning. Show'}
      accessibilityState={{ expanded: open }}
      onPress={() => setOpen((value) => !value)}
      style={[styles.thinking, { borderColor: palette.line }]}
    >
      <View style={styles.row}>
        {item.active ? <ActivityIndicator size="small" color={palette.live} /> : <Icon name="cpu" size={14} color={palette.live} />}
        <Text style={[type.chip, { color: palette.live }]}>{item.active ? 'THINKING' : 'REASONED'}</Text>
        {!open ? (
          <Text numberOfLines={1} style={[type.meta, styles.grow, { color: palette.muted }]}>
            {last}
          </Text>
        ) : null}
      </View>
      {open ? <Text selectable style={[styles.thought, { color: palette.muted }]}>{item.text.trim()}</Text> : null}
    </Pressable>
  );
}

// -- tools ---------------------------------------------------------------------------------

export function ToolCard({ item, computer, taskId }: { item: Extract<Item, { kind: 'tool' }>; computer: Computer; taskId: string }) {
  const palette = usePalette();
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const failed = item.ok === false;
  const running = !!item.running;
  const tone = failed ? palette.proof : palette.live;
  const output = full ?? item.output ?? '';
  const expandable = !!(item.input || item.output || item.diff);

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
    <View style={[styles.tool, { borderColor: palette.line }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Tool ${item.name || item.label}${running ? ', running' : failed ? ', failed' : item.ok ? ', done' : ''}`}
        accessibilityState={{ expanded: open }}
        disabled={!expandable}
        onPress={() => setOpen((value) => !value)}
        style={styles.toolHead}
      >
        <View style={styles.glyph}>
          {running ? <ActivityIndicator size="small" color={palette.accent} /> : <Icon name={failed ? 'x' : item.ok ? 'check' : 'minus'} size={14} color={tone} />}
        </View>
        {item.name ? <Text style={[type.chip, { color: palette.accent }]}>{item.name.toUpperCase()}</Text> : null}
        <Text numberOfLines={1} style={[type.meta, styles.grow, { color: palette.ink }]}>
          {toolSummary(item)}
        </Text>
        {item.duration != null && !running ? <Text style={[type.meta, { color: palette.muted }]}>{item.duration}s</Text> : null}
        {expandable ? <Icon name={open ? 'chevron-up' : 'chevron-down'} size={16} color={palette.muted} /> : null}
      </Pressable>
      {open ? (
        <View style={styles.toolBody}>
          {item.input ? <Code label="INPUT" text={item.input} /> : null}
          {item.diff ? <Diff text={item.diff} /> : null}
          {output && !item.diff ? <Code label={failed ? 'ERROR' : 'OUTPUT'} text={output} tone={failed ? palette.proof : undefined} /> : null}
          {item.truncated && full === null ? (
            <Pressable accessibilityRole="button" onPress={loadFull} style={[styles.more, { borderColor: palette.line }]}>
              {loading ? <ActivityIndicator size="small" color={palette.accent} /> : <Text style={[type.chip, { color: palette.accent }]}>SHOW FULL OUTPUT</Text>}
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function Code({ label, text, tone }: { label: string; text: string; tone?: string }) {
  const palette = usePalette();
  return (
    <View style={styles.codeWrap}>
      <Text style={[type.chip, { color: palette.muted }]}>{label}</Text>
      <Text selectable style={[styles.code, { color: tone ?? palette.ink, backgroundColor: palette.screen }]}>
        {text.length > 20_000 ? `${text.slice(0, 20_000)}\n…` : text}
      </Text>
    </View>
  );
}

function Diff({ text }: { text: string }) {
  const palette = usePalette();
  const colour = { add: palette.live, remove: palette.proof, hunk: palette.accent, plain: palette.muted };
  return (
    <View style={[styles.codeWrap]}>
      <Text style={[type.chip, { color: palette.muted }]}>DIFF</Text>
      <View style={[styles.diff, { backgroundColor: palette.screen }]}>
        {diffLines(text)
          .slice(0, 400)
          .map((line, index) => (
            <Text key={index} selectable style={[styles.diffLine, { color: colour[line.tone] }]}>
              {line.text || ' '}
            </Text>
          ))}
      </View>
    </View>
  );
}

/** A run of tool calls, folded to one line until opened. */
function ToolGroupView({ tools, computer, taskId, strike = false }: { tools: ToolItem[]; computer: Computer; taskId: string; strike?: boolean }) {
  const palette = usePalette();
  const motion = useStrike('chip', 0, strike);
  const [open, setOpen] = useState(false);
  const summary = toolRunSummary(tools);
  const tone = summary.failed ? palette.proof : palette.live;
  return (
    <Animated.View style={[styles.group, { borderColor: palette.line }, motion]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${tools.length} tool calls${summary.running ? ', running ' + summary.text : ''}. ${open ? 'Collapse' : 'Expand'}`}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((value) => !value)}
        style={styles.toolHead}
      >
        <View style={styles.glyph}>
          {summary.running ? (
            <ActivityIndicator size="small" color={palette.accent} />
          ) : (
            <Icon name={summary.failed ? 'x' : 'check'} size={14} color={tone} />
          )}
        </View>
        <Text style={[type.chip, { color: palette.accent }]}>{`${tools.length} TOOLS`}</Text>
        <Text numberOfLines={1} style={[type.meta, styles.grow, { color: summary.running ? palette.ink : palette.muted }]}>
          {summary.text}
        </Text>
        {summary.seconds ? <Text style={[type.meta, { color: palette.muted }]}>{summary.seconds}s</Text> : null}
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={16} color={palette.muted} />
      </Pressable>
      {open ? (
        <View style={styles.groupBody}>
          {tools.map((tool) => (
            <ToolCard key={tool.id} item={tool} computer={computer} taskId={taskId} />
          ))}
        </View>
      ) : null}
    </Animated.View>
  );
}

export const ToolGroup = memo(ToolGroupView);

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
  assistant: { borderRadius: radius.plate, borderWidth: 1, paddingVertical: 10, paddingHorizontal: 12, gap: 6 },
  caret: { width: 8, height: 14 },
  thinking: { borderRadius: radius.field, borderWidth: 1, borderStyle: 'dashed', paddingVertical: 8, paddingHorizontal: 10, gap: 6, minHeight: 40, justifyContent: 'center' },
  thought: { fontFamily: fonts.mono, fontSize: 12, lineHeight: 18 },
  tool: { borderRadius: radius.field, overflow: 'hidden', borderWidth: 1 },
  group: { borderRadius: radius.field, overflow: 'hidden', borderWidth: 1, borderStyle: 'dashed' },
  groupBody: { paddingHorizontal: 8, paddingBottom: 8, gap: 6 },
  toolHead: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 10 },
  glyph: { width: 18, alignItems: 'center' },
  toolBody: { paddingHorizontal: 10, paddingBottom: 10, gap: 8 },
  codeWrap: { gap: 4 },
  code: { fontFamily: fonts.mono, fontSize: 12, lineHeight: 17, padding: 8 },
  diff: { padding: 8 },
  diffLine: { fontFamily: fonts.mono, fontSize: 12, lineHeight: 17 },
  more: { borderRadius: radius.pill, borderWidth: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  card: { borderRadius: radius.plate, borderWidth: 1, padding: 12, gap: 8 },
  todo: { flexDirection: 'row', gap: 6 },
  subagent: { borderRadius: radius.field, borderWidth: 1, paddingVertical: 8, paddingHorizontal: 10, gap: 4 },
  team: { borderLeftWidth: 1, paddingLeft: 10, gap: 4, borderColor: 'transparent' },
  options: { gap: 6 },
  option: { borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, minHeight: 44, paddingHorizontal: 12 },
  notice: { borderRadius: radius.field, borderWidth: 1, borderStyle: 'dashed', paddingVertical: 8, paddingHorizontal: 10 },
});
