/**
 * NovaDesk's Bots, from the phone. Each call is one of the Bots view's own
 * commands (NovaDesk src-tauri/src/bots/phone.rs). Screen frames, spoken
 * replies and Library files come back in pieces, read here until whole.
 */
import { audioArgs, callTool } from './api';
import type { Computer } from './api';
import type { Take } from './useVoice';
import type { Entry } from './botView';

/** Mirrors NovaDesk src-tauri/src/bots/store.rs. */
export type Bot = {
  id: string;
  name: string;
  label: string;
  description: string;
  instructions: string;
  avatarShape: string;
  avatarColor: string;
  model: string | null;
  generation: number;
  kind: 'agent' | 'room';
  members: string[];
  primary: boolean;
  voice: string | null;
  voiceSpeed: number | null;
  /** Tool, plan and app requests are allowed without asking; questions still wait. */
  autoApprove?: boolean;
};
export type RoutineSpec = { kind: 'once' } | { kind: 'daily'; time: string; weekdays: boolean } | { kind: 'every'; minutes: number } | { kind: 'webhook'; secret: string };
export type Routine = { id: string; botId: string; name: string; prompt: string; spec: RoutineSpec; nextAt: number; enabled: boolean };
export type BotTask = { id: string; botId: string; title: string; state: 'working' | 'needs_input' | 'done'; note: string; updatedAt: number };
export type PolicyMode = 'always_allow' | 'needs_approval' | 'blocked';
export type Roster = {
  bots: Bot[];
  routines: Routine[];
  policies: Record<string, PolicyMode>;
  tasks: BotTask[];
  running: string[];
  composio: boolean;
};
/** A live approval from Nova itself (a tool, a plan or a question). */
export type Interrupt = { type: 'approvalRequired'; interruptId: string; kind: string; payload: any };
export type InterruptReply =
  | { kind: 'tool'; approve: boolean }
  | { kind: 'plan'; approve: boolean; feedback?: string }
  | { kind: 'question'; answer: string; selectedIndex: number | null };
export type ScreenStatus = { phase?: string; stage?: string; error?: string; manual?: boolean; paused?: boolean; elapsed_seconds?: number };
/** `name` is the path inside the Library (`notes/a.txt`); `dir` marks a folder. */
export type LibraryFile = { name: string; size: number; modified: number; dir?: boolean };
export type Note = { name: string; text: string };
export type Skill = { slug: string; description: string; body: string };
export type App = { slug: string; name: string; description?: string };

type Blob = { key: string; data: string; next: number | null };

/** The whole of a stashed payload, read piece by piece. */
async function whole<T extends Blob>(p: Computer, first: T): Promise<T> {
  let data = first.data;
  for (let next = first.next; next != null; ) {
    const page: { data: string; next: number | null } = await callTool(p, 'blob_read', { key: first.key, offset: next });
    data += page.data;
    next = page.next;
  }
  return { ...first, data, next: null };
}

const call = <T = unknown>(p: Computer, name: string, args: object = {}) => callTool<T>(p, name, args);

export const listBots = (p: Computer) => call<Roster>(p, 'bots_list');
export const sendToBot = (p: Computer, id: string, text: string, voice = false, clientId?: string) =>
  call<{ text: string }>(p, 'bot_send', { id, text, voice, clientId });
/** A voice note: NovaDesk transcribes it and sends what it heard. */
export async function talkToBot(p: Computer, id: string, audio: Take, text = '', clientId?: string) {
  return call<{ text: string }>(p, 'bot_send', { id, text, ...(await audioArgs(p, audio)), clientId });
}
export const cancelBot = (p: Computer, id: string) => call(p, 'bot_cancel', { id });
export const newBotChat = (p: Computer, id: string) => call(p, 'bot_new_chat', { id });
export const saveBot = (p: Computer, draft: object) => call<Bot>(p, 'bot_save', { draft });
/** Turns a bot's auto-approve on or off; the rest of the bot is saved as it is. */
export const setAutoApprove = (p: Computer, bot: Bot, autoApprove: boolean) =>
  saveBot(p, { ...bot, autoApprove, room: bot.kind === 'room' });
export const deleteBot = (p: Computer, id: string) => call(p, 'bot_delete', { id });
export const botInterrupt = (p: Computer, id: string) => call<Interrupt | null>(p, 'bot_interrupt', { id });
export const respondBot = (p: Computer, id: string, interruptId: string, reply: InterruptReply) =>
  call(p, 'bot_respond', { id, interruptId, reply });
export const answerCard = (p: Computer, cardId: string, decision: 'allow' | 'always' | 'deny') => call(p, 'bot_card_answer', { cardId, decision });
export const appConnected = (p: Computer, id: string, cardId: string, toolkit: string) => call(p, 'bot_app_connected', { id, cardId, toolkit });

export const saveRoutine = (p: Computer, draft: object) => call(p, 'routine_save', { draft });
export const deleteRoutine = (p: Computer, id: string) => call(p, 'routine_delete', { id });
export const runRoutine = (p: Computer, id: string) => call(p, 'routine_run', { id });
export const setPolicy = (p: Computer, slug: string, mode: PolicyMode | null) => call(p, 'bot_policy_set', { slug, mode });

/** The connected apps, then a page of the catalog matching `query`. */
export const listApps = (p: Computer, query = '') => call<{ apps: App[]; connected: string[] }>(p, 'composio_apps', { query });
export const connectApp = (p: Computer, toolkit: string) => call<string>(p, 'composio_connect', { toolkit });
export const disconnectApp = (p: Computer, toolkit: string) => call(p, 'composio_disconnect', { toolkit });

export const startComputer = (p: Computer, id: string, action: 'start' | 'delete') => call<ScreenStatus>(p, 'bot_computer', { id, action });
export const screen = (p: Computer, id: string, action: string, input?: object) => call<ScreenStatus>(p, 'bot_screen', { id, action, input });
export type Frame = { data: string; width: number; height: number };
export const screenFrame = async (p: Computer, id: string): Promise<Frame> =>
  whole(p, await call<Blob & { width: number; height: number }>(p, 'bot_frame', { id }));

export const library = (p: Computer, id: string) => call<LibraryFile[]>(p, 'bot_library', { id, tree: true });
export const readLibraryFile = async (p: Computer, id: string, name: string) => (await whole(p, await call<Blob>(p, 'bot_library_read', { id, name }))).data;
export const deleteLibraryFile = (p: Computer, id: string, name: string) => call(p, 'bot_library_delete', { id, name });
export const memory = (p: Computer, id: string) => call<Note[]>(p, 'bot_memory', { id });
export const saveMemory = (p: Computer, id: string, name: string, text: string) => call(p, 'bot_memory_save', { id, name, text });
export const deleteMemory = (p: Computer, id: string, name: string) => call(p, 'bot_memory_delete', { id, name });
export const skills = (p: Computer, id: string) => call<Skill[]>(p, 'bot_skills', { id });
export const saveSkill = (p: Computer, id: string, skill: { previous?: string; name: string; description: string; body: string }) =>
  call<string>(p, 'bot_skill_save', { id, previous: skill.previous ?? null, name: skill.name, description: skill.description, body: skill.body });
export const deleteSkill = (p: Computer, id: string, slug: string) => call(p, 'bot_skill_delete', { id, slug });

/** The speech voices installed on NovaDesk. */
export const voices = (p: Computer) => call<string[]>(p, 'bot_voices');

/** The reply in the bot's NovaDesk voice, or null when it has none. */
export async function botSpeech(p: Computer, id: string, text: string): Promise<{ data: string; mime: string } | null> {
  const first = await call<(Blob & { mime: string }) | { none: true }>(p, 'bot_speak', { id, text });
  if ('none' in first) return null;
  const all = await whole(p, first);
  return { data: all.data, mime: all.mime };
}

export type RowsPage = { rows: Entry[]; nextOffset: number | null; total: number; generation: number | null };
export const botRows = (p: Computer, id: string, offset: number) => call<RowsPage>(p, 'bot_rows', { id, offset });

/** The routine spec in words, as the Bots view writes it. */
export function describeSpec(spec: RoutineSpec): string {
  if (spec.kind === 'once') return 'Once';
  if (spec.kind === 'every') return `Every ${spec.minutes} min`;
  if (spec.kind === 'webhook') return 'When its webhook is called';
  return `${spec.weekdays ? 'Weekdays' : 'Daily'} at ${spec.time}`;
}

/** NovaDesk's avatar colours (src/components/BotAvatar.tsx). */
export const AVATAR: Record<string, string> = {
  black: '#1C1C1C',
  brown: '#A06B39',
  red: '#FB2B3E',
  orange: '#FD690F',
  yellow: '#F59312',
  green: '#14C16F',
  cyan: '#13B7A2',
  blue: '#1E86FC',
  violet: '#8F59F9',
  magenta: '#F93498',
  gray: '#959595',
};
