/**
 * One transcript model for both hosts. NovaCode sends typed items (kind, id,
 * rev) and only what changed since a revision; NovaDesk sends role-tagged
 * messages with ids, paged by offset. Both become `Item`s, keyed by id and
 * ordered by when they were made.
 */

export type Todo = { content: string; status: string };

type Base = { id: string; rev?: number };
export type Item = Base &
  (
    | { kind: 'user'; text: string; images?: string[]; via?: string; voice?: boolean; steered?: boolean }
    | { kind: 'assistant'; text: string; author?: string | null; streaming?: boolean }
    | { kind: 'thinking'; text: string; active?: boolean }
    | {
        kind: 'tool';
        name?: string;
        label: string;
        input?: string;
        output?: string;
        ok?: boolean | null;
        running?: boolean;
        truncated?: boolean;
        duration?: number;
        path?: string;
        diff?: string;
        added?: number;
        removed?: number;
      }
    | { kind: 'todos'; todos: Todo[] }
    | { kind: 'subagent'; agent: string; label: string; status: string; preview?: string; duration?: number | null; error?: string }
    | { kind: 'team'; sender: string; to: string; text: string; report?: boolean }
    | { kind: 'image'; image: string; width?: number; height?: number; caption?: string; compact?: boolean }
    | { kind: 'question'; text: string; options: string[]; open: boolean }
    | { kind: 'notice'; text: string; level?: string }
    | { kind: 'error'; text: string }
  );

/**
 * The live status line NovaCode 1.2.112 and earlier send to the phone as a
 * notice ("⚙️ **Working** · 0:12 … ✍️ the reply so far"), optionally after a
 * session label. Newer NovaCode sends structured items instead; for an older
 * one it is skipped, or the reply would show twice.
 */
const STATUS_LINE = /^(?:`[^`\n]*`\s*)?(?:⚙|✅|❌|⏹)️?\s*\*\*(?:Working|Done|Failed|Stopped)/u;
export const isStatusLine = (text: string) => STATUS_LINE.test(text.trim());

/** NovaDesk's role-tagged message (read_task with detail) as an Item. */
export function fromMessage(message: any, fallbackId: string): Item | null {
  const id = String(message?.id ?? fallbackId);
  const text = typeof message?.text === 'string' ? message.text : '';
  switch (message?.role) {
    case 'user':
      return { id, kind: 'user', text, steered: !!message.steered };
    case 'assistant':
      return { id, kind: 'assistant', text, author: message.author ?? null };
    case 'thinking':
      return { id, kind: 'thinking', text, active: !!message.active };
    case 'tool':
      return {
        id,
        kind: 'tool',
        label: String(message.label ?? 'tool'),
        input: message.input ?? '',
        output: message.output ?? '',
        ok: message.ok ?? null,
        running: message.finished === false && message.ok == null,
        truncated: !!message.truncated,
      };
    case 'notice':
      return isStatusLine(text) ? null : { id, kind: 'notice', text, level: message.level };
    case 'error':
      return { id, kind: 'error', text };
    default:
      return text ? { id, kind: 'notice', text } : null;
  }
}

/** Item order: creation order, which both hosts encode in their ids. */
function order(id: string): number {
  const n = Number(id.match(/(\d+)$/)?.[1]);
  return Number.isFinite(n) ? n : 0;
}

export type Transcript = {
  items: Item[];
  byId: Map<string, Item>;
};

export const emptyTranscript = (): Transcript => ({ items: [], byId: new Map() });

/**
 * Applies changed items (a deleted one has `deleted: true`). Returns the same
 * transcript object when nothing changed, so React skips the render.
 */
export function merge(current: Transcript, changes: any[], { sortByRev = false } = {}): Transcript {
  if (!changes.length) return current;
  const byId = new Map(current.byId);
  let changed = false;
  for (const change of changes) {
    const id = String(change.id);
    if (change.deleted) {
      changed = byId.delete(id) || changed;
      continue;
    }
    const previous = byId.get(id);
    if (previous && JSON.stringify(previous) === JSON.stringify(change)) continue;
    byId.set(id, change as Item);
    changed = true;
  }
  if (!changed) return current;
  const items = [...byId.values()];
  // NovaCode ids are numbers in creation order; NovaDesk keeps the page order it sent.
  if (sortByRev) items.sort((a, b) => order(a.id) - order(b.id));
  return { items, byId };
}

/** The options a NovaCode question offers, answered by sending the number. */
export function optionAnswer(index: number): string {
  return String(index + 1);
}

/** What a tool card says in one line while folded. */
export function toolSummary(item: Extract<Item, { kind: 'tool' }>): string {
  if (item.diff && item.path) {
    const counts = [item.added ? `+${item.added}` : '', item.removed ? `−${item.removed}` : ''].filter(Boolean).join(' ');
    return `${item.path}${counts ? ` · ${counts}` : ''}`;
  }
  return item.label;
}

/** Diff lines with their tone, for colouring. */
export function diffLines(diff: string): { text: string; tone: 'add' | 'remove' | 'hunk' | 'plain' }[] {
  return diff.split('\n').map((text) => ({
    text,
    tone: text.startsWith('@@')
      ? 'hunk'
      : text.startsWith('+') && !text.startsWith('+++')
        ? 'add'
        : text.startsWith('-') && !text.startsWith('---')
          ? 'remove'
          : 'plain',
  }));
}

export type NumberedLine = { number: string; text: string; tone: 'add' | 'remove' | 'plain' };

/**
 * A unified diff as the panel draws it: each line with its number ("-12" in
 * the old file, "+14" in the new one, "13" for context) and without its +/-
 * marker. Hunk headers set the numbers and are dropped; file headers too.
 * Before any hunk header, lines go unnumbered.
 */
export function numberedDiff(diff: string): NumberedLine[] {
  const lines: NumberedLine[] = [];
  let old = 0;
  let next = 0;
  let numbered = false;
  for (const text of diff.split('\n')) {
    const hunk = text.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunk) {
      old = Number(hunk[1]);
      next = Number(hunk[2]);
      numbered = true;
      continue;
    }
    if (text.startsWith('+++') || text.startsWith('---') || text.startsWith('\\')) continue;
    if (text.startsWith('+')) lines.push({ number: numbered ? `+${next++}` : '+', text: text.slice(1), tone: 'add' });
    else if (text.startsWith('-')) lines.push({ number: numbered ? `-${old++}` : '-', text: text.slice(1), tone: 'remove' });
    else {
      lines.push({ number: numbered ? String(next) : '', text: text.startsWith(' ') ? text.slice(1) : text, tone: 'plain' });
      old++;
      next++;
    }
  }
  while (lines.length && !lines[lines.length - 1].text && lines[lines.length - 1].tone === 'plain') lines.pop();
  return lines;
}

/** Lines added and removed by some tool calls, from the host's counts or, failing that, their diffs. */
export function toolCounts(tools: ToolItem[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const tool of tools) {
    if (tool.added != null || tool.removed != null) {
      added += tool.added ?? 0;
      removed += tool.removed ?? 0;
    } else if (tool.diff) {
      for (const line of numberedDiff(tool.diff)) {
        if (line.tone === 'add') added++;
        else if (line.tone === 'remove') removed++;
      }
    }
  }
  return { added, removed };
}

/** A tool call's title in the panel: "Edited Composer.tsx" for an edit, else its label. */
export function toolTitle(tool: ToolItem): string {
  if (tool.diff && tool.path) return `Edited ${tool.path.split(/[\\/]/).pop()}`;
  return tool.label;
}

export type ToolKind = 'edit' | 'run' | 'search' | 'read' | 'web' | 'other';

/** What sort of work a tool call did, from its diff or its name. */
export function toolKind(tool: ToolItem): ToolKind {
  const name = (tool.name || tool.label).toLowerCase();
  if (tool.diff || /edit|write|patch|replace/.test(name)) return 'edit';
  if (/grep|glob|search|find/.test(name)) return 'search';
  if (/bash|shell|powershell|exec|command|run/.test(name)) return 'run';
  if (/read|view|open|cat\b/.test(name)) return 'read';
  if (/web|fetch|http|browse|url/.test(name)) return 'web';
  return 'other';
}

const PHRASES: Record<ToolKind, (n: number) => string> = {
  edit: (n) => (n === 1 ? 'edited a file' : `edited ${n} files`),
  run: (n) => (n === 1 ? 'ran a command' : `ran ${n} commands`),
  search: (n) => (n === 1 ? 'searched files' : `searched ${n} times`),
  read: (n) => (n === 1 ? 'read a file' : `read ${n} files`),
  web: (n) => (n === 1 ? 'fetched a page' : `fetched ${n} pages`),
  other: (n) => (n === 1 ? 'used a tool' : `used ${n} tools`),
};

/** A run of tool calls in words, kinds in the order they first came: "Edited a file, searched files (1 failed)". */
export function toolRunTitle(tools: ToolItem[]): string {
  const seen = new Map<ToolKind, { n: number; failed: number }>();
  for (const tool of tools) {
    const entry = seen.get(toolKind(tool)) ?? { n: 0, failed: 0 };
    entry.n++;
    if (tool.ok === false) entry.failed++;
    seen.set(toolKind(tool), entry);
  }
  const text = [...seen].map(([kind, { n, failed }]) => PHRASES[kind](n) + (failed ? ` (${failed} failed)` : '')).join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Filters the slash menu for what is being typed after "/". */
export function matchCommands<T extends { command: string; description: string }>(menu: T[], typed: string, limit = 6): T[] {
  if (!typed.startsWith('/') || typed.includes(' ')) return [];
  const query = typed.slice(1).toLowerCase().replace(/-/g, '_');
  const starts = menu.filter((c) => c.command.toLowerCase().startsWith(query));
  const contains = menu.filter((c) => !c.command.toLowerCase().startsWith(query) && c.command.toLowerCase().includes(query));
  return [...starts, ...contains].slice(0, limit);
}

export type ToolItem = Extract<Item, { kind: 'tool' }>;
export type ThinkingItem = Extract<Item, { kind: 'thinking' }>;
/** One step of the agent's work between replies: a tool call or its reasoning. */
export type Step = ToolItem | ThinkingItem;
export const toolsOf = (steps: Step[]) => steps.filter((step): step is ToolItem => step.kind === 'tool');
/** What the list draws: an item, or a run of consecutive steps folded into one row. */
export type Row = { key: string; index: number; item: Item } | { key: string; index: number; steps: Step[] };

/**
 * The skill a tool call loaded (Nova's skills_load, Claude Code's Skill), else
 * null. NovaDesk's crews prefix the speaker ("Builder · skills_load").
 */
export function skillName(tool: ToolItem): string | null {
  const name = (tool.name ?? tool.label).split(' · ').pop();
  if (name !== 'skills_load' && name !== 'Skill') return null;
  try {
    const args = JSON.parse(tool.input || '');
    const skill = args?.name ?? args?.skill;
    if (typeof skill === 'string' && skill) return skill;
  } catch {
    // not JSON: still a skill, just unnamed
  }
  return 'skill';
}

/** A skill load's output without Nova's "Skill:" and "Path:" header lines. */
export const skillText = (output: string) => output.replace(/^Skill: [^\n]*\n(?:Path: [^\n]*\n)?\n?/, '');

/**
 * Folds a run of consecutive steps (tool calls and the reasoning between them) into
 * one collapsible row, once it holds two or more steps and at least one tool call.
 * Reasoning on its own, and a skill load, stand alone.
 */
export function rowsOf(items: Item[]): Row[] {
  const rows: Row[] = [];
  let run: { index: number; steps: Step[] } | null = null;
  const flush = () => {
    if (!run) return;
    const { index, steps } = run;
    if (steps.length > 1 && steps.some((step) => step.kind === 'tool')) rows.push({ key: `steps-${steps[0].id}`, index, steps });
    else steps.forEach((step, i) => rows.push({ key: step.id, index: index + i, item: step }));
    run = null;
  };
  items.forEach((item, index) => {
    if (item.kind === 'thinking' || (item.kind === 'tool' && !skillName(item))) {
      if (!run) run = { index, steps: [] };
      run.steps.push(item);
      return;
    }
    flush();
    rows.push({ key: item.id, index, item });
  });
  flush();
  return rows;
}

/** One line for a folded run: the running call, else what finished. */
export function toolRunSummary(tools: ToolItem[]): { running: boolean; failed: number; text: string; seconds: number } {
  const running = tools.find((t) => t.running);
  const failed = tools.filter((t) => t.ok === false).length;
  const seconds = Math.round(tools.reduce((sum, t) => sum + (t.duration ?? 0), 0) * 10) / 10;
  const done = tools.filter((t) => !t.running).length;
  const text = running
    ? toolSummary(running)
    : `${done} done${failed ? ` · ${failed} failed` : ''}`;
  return { running: !!running, failed, text, seconds };
}

export type SubagentItem = Extract<Item, { kind: 'subagent' }>;

/** What a session is doing besides talking: its subagents, its plan and the tools running now. */
export function activityOf(items: Item[]) {
  const subagents = items.filter((item): item is SubagentItem => item.kind === 'subagent');
  const plan = [...items].reverse().find((item) => item.kind === 'todos') as Extract<Item, { kind: 'todos' }> | undefined;
  const todos = plan?.todos ?? [];
  return {
    subagents: [...subagents].sort((a, b) => Number(b.status === 'running') - Number(a.status === 'running')),
    agentsRunning: subagents.filter((s) => s.status === 'running').length,
    plan: plan ?? null,
    planDone: todos.filter((t) => t.status === 'completed').length,
    planTotal: todos.length,
    tools: items.filter((item): item is ToolItem => item.kind === 'tool' && !!item.running),
  };
}

/** The strip's one line, e.g. "2 agents running · plan 3/7 · 1 job". */
export function activityLine(activity: ReturnType<typeof activityOf>, jobs: number): string {
  const parts = [];
  if (activity.agentsRunning) parts.push(`${activity.agentsRunning} ${activity.agentsRunning === 1 ? 'agent' : 'agents'} running`);
  else if (activity.subagents.length) parts.push(`${activity.subagents.length} ${activity.subagents.length === 1 ? 'agent' : 'agents'}`);
  if (activity.planTotal) parts.push(`plan ${activity.planDone}/${activity.planTotal}`);
  if (activity.tools.length) parts.push(`${activity.tools.length} ${activity.tools.length === 1 ? 'tool' : 'tools'}`);
  if (jobs) parts.push(`${jobs} ${jobs === 1 ? 'job' : 'jobs'}`);
  return parts.join(' · ') || 'nothing running';
}

const IMAGE_FILE = /\.(png|jpe?g)$/i;
const SHELL = /bash|shell|exec|command|terminal|powershell|\brun\b/i;
const PATH_KEY = /"(?:file_path|filePath|path|absolute_path|image_path|imagePath|target_file|file|filename)"\s*:\s*"((?:[^"\\]|\\.)+)"/;
/** A saved image a tool's output names: `"path": "…png"` or NovaCode's `[image: …png]`. */
const OUTPUT_PATH = /"(?:path|file_path|filename|screenshot)"\s*:\s*"((?:[^"\\]|\\.)+\.(?:png|jpe?g))"|\[image: ([^\]\n]+\.(?:png|jpe?g))\]/i;
/** An image the tool returned inline (a bot's computer screenshot): only the host has all of it. */
const INLINE_IMAGE = /data:image\/(?:png|jpe?g|webp);base64,/;

const unquote = (raw: string): string | null => {
  try {
    return JSON.parse(`"${raw}"`);
  } catch {
    return null;
  }
};

/**
 * The image file a tool call read, from its input: `{"file_path": ".../a.png"}`
 * and the like, or an input that is just the path. Inputs reach the phone
 * clipped, so the key is matched rather than the whole input parsed. Shell
 * commands are skipped: a path in a command is not a read.
 */
export function imagePath(tool: { label: string; name?: string; input?: string }): string | null {
  if (SHELL.test(tool.name ?? tool.label)) return null;
  const input = (tool.input ?? '').trim();
  const match = PATH_KEY.exec(input);
  let path = '';
  if (match) path = unquote(match[1]) ?? '';
  else if (!/[\s{}"]/.test(input)) path = input;
  return IMAGE_FILE.test(path) ? path : null;
}

/** The image a tool's output says it saved (a browser screenshot), if any. */
export function outputImagePath(output: string | undefined): string | null {
  const match = OUTPUT_PATH.exec(output ?? '');
  if (!match) return null;
  return match[1] != null ? unquote(match[1]) : match[2].trim();
}

/**
 * Hosts that do not send image items themselves (NovaDesk tasks and bots): an
 * image a finished tool read, saved or returned shows after its run of tools,
 * fetched from the host as `<owner>:<path>`, or `<owner>:call:<callId>` for an
 * inline one. The host serves it only if that transcript holds it.
 */
export function withImageReads(items: Item[], owner: string): Item[] {
  const out: Item[] = [];
  let pending: Item[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (item.kind !== 'tool') {
      out.push(...pending);
      pending = [];
    }
    out.push(item);
    if (item.kind !== 'tool' || item.running || item.ok === false) continue;
    const path = imagePath(item) ?? outputImagePath(item.output);
    // ponytail: only bots keep inline images whole (their rows); a bot tool's id is `<turn>:<callId>`.
    const inline = !path && owner.startsWith('bot:') && INLINE_IMAGE.test(item.output ?? '');
    const image = path ?? (inline ? `call:${item.id.slice(item.id.indexOf(':') + 1)}` : null);
    if (!image || seen.has(image)) continue;
    seen.add(image);
    const caption = path ? path.split(/[\\/]/).pop() : (item.name ?? item.label);
    pending.push({ id: `${item.id}:image`, kind: 'image', image: `${owner}:${image}`, caption, compact: true });
  }
  return [...out, ...pending];
}

const TODO_TOOL = /^(write_todos|todowrite|todo_write|update_plan)$/i;

/**
 * NovaDesk and bots send a plan as a plain tool call (write_todos, Claude's
 * TodoWrite, Codex's update_plan): shown as the plan card instead. Inputs are
 * clipped, so each `{…}` is read on its own and a cut-off last one is dropped.
 */
export function withTodos(items: Item[]): Item[] {
  return items.map((item) => {
    if (item.kind !== 'tool' || !TODO_TOOL.test((item.name ?? item.label).split(' · ').pop()!.trim())) return item;
    const todos: Todo[] = [];
    for (const [object] of (item.input ?? '').matchAll(/\{[^{}]*\}/g)) {
      const text = /"(?:content|step|text|title)"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(object);
      const status = /"status"\s*:\s*"(\w+)"/.exec(object);
      const content = text && unquote(text[1]);
      if (content) todos.push({ content, status: status?.[1] ?? 'pending' });
    }
    return todos.length ? { id: item.id, kind: 'todos', todos } : item;
  });
}
