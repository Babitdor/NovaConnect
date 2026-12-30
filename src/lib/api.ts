import { getIdentity } from './identity';
import { drawable } from './modes';
import { connectionFor, RelayRefused } from './relay';
import type { Take } from './useVoice';

/**
 * The JSON-RPC subset NovaDesk and NovaCode's `/remote start mobile` bridge
 * both serve, so one client works against either host, over either transport:
 * sealed end to end through the NovaConnect relay (from anywhere), or
 * `POST /mcp` on the local network.
 */
export class Unpaired extends Error {}

export type Host = 'NovaCode CLI' | 'NovaDesk';

/** A saved computer. `id` is the relay room id, or a random one for a local link. */
export type LocalComputer = { kind: 'local'; id: string; name: string; host?: Host; base: string; token: string };
export type RelayComputer = {
  kind: 'relay';
  id: string;
  name: string;
  host?: Host;
  relay: string;
  hostId: string;
  hostKey: string;
  token: string;
};
export type Computer = LocalComputer | RelayComputer;

/** A tool or plan decision Nova is waiting on. */
export type Approval = { id: string; text?: string; title?: string; kind?: string };

/** A question an agent waits on (NovaDesk's ask_user); `freeText` false allows only the options. */
export type Question = { id: string; text: string; options: string[]; multiple?: boolean; freeText?: boolean };

export type Task = {
  id: string;
  title?: string;
  state?: string;
  column?: string;
  agent?: string;
  model?: string;
  items?: number;
  pinned?: boolean;
  createdAt?: number;
  updatedAt?: number;
  /** NovaCode's main session (the others are /session new tabs). */
  main?: boolean;
  /** NovaCode: which NovaCode (its folder) the session is in, so several open at once are told apart. */
  group?: string;
  rev?: number;
  /** NovaDesk: the folder the task works in. */
  workspace?: string | null;
  /** NovaCode: approvals waiting in this session. */
  approvals?: number;
  /** NovaCode under `nova rc`: the phone may end this session. */
  closable?: boolean;
};

/** A folder approved in NovaCode, where `nova rc` can open a session. */
export type LaunchFolder = { root: string; name: string; worktree: boolean };

/** A folder NovaDesk has opened, offered to the phone for new work. */
export type Project = { root: string; name: string };

export type Message = {
  role: 'user' | 'assistant' | 'notice' | 'tool' | string;
  text?: string;
  author?: string;
  label?: string;
  input?: string;
  output?: string;
  ok?: boolean;
};

export type Listing = {
  tasks: Task[];
  activeId?: string | null;
  liveTaskId?: string | null;
  /** NovaDesk: the open folder and the recent ones. */
  workspace?: string | null;
  projects?: Project[];
  /** NovaCode: background tasks still running. */
  jobs?: number;
  /** NovaCode under `nova rc`: where new sessions are opened (see launchOptions). */
  launch?: string;
};
export type Transcript = {
  taskId: string;
  title?: string;
  state?: string;
  nextOffset: number | null;
  messages: Message[];
  approvals?: Approval[];
  questions?: Question[];
};

const TIMEOUT_MS = 10_000;

export const hostOf = (app: string): Host => (app === 'novacode-cli' ? 'NovaCode CLI' : 'NovaDesk');

async function rpc(computer: Computer, method: string, params: object): Promise<any> {
  if (computer.kind === 'relay') {
    let body: any;
    try {
      body = await connectionFor(computer, await getIdentity()).call(method, params);
    } catch (err) {
      if (err instanceof RelayRefused) throw new Unpaired(err.message);
      throw err;
    }
    if (body?.error) throw new Error(body.error.message ?? 'The computer refused the request.');
    return body?.result;
  }
  return local(computer, method, params);
}

async function local(pairing: LocalComputer, method: string, params: object): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(`${pairing.base}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pairing.token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method, params }),
      signal: controller.signal,
    });
  } catch {
    throw new Error(
      controller.signal.aborted
        ? 'The host did not answer. Is the phone on the same network?'
        : `Cannot reach ${pairing.base}.`,
    );
  } finally {
    clearTimeout(timer);
  }
  if (response.status === 401) throw new Unpaired('This phone is not paired any more.');
  const body = await response.json().catch(() => null);
  if (!body) throw new Error(`The host answered ${response.status}.`);
  if (body.error) throw new Error(body.error.message ?? 'The host refused the request.');
  return body.result;
}

export async function initialize(pairing: Computer): Promise<Host> {
  const result = await rpc(pairing, 'initialize', {});
  return hostOf(result?.serverInfo?.name);
}

export async function callTool<T>(pairing: Computer, name: string, args: object = {}): Promise<T> {
  const result = await rpc(pairing, 'tools/call', { name, arguments: args });
  const text: string = result?.content?.[0]?.text ?? 'null';
  if (result?.isError) throw new Error(JSON.parse(text));
  return JSON.parse(text) as T;
}

export const listTasks = (p: Computer) => callTool<Listing>(p, 'list_tasks');

/** The whole transcript, following ``nextOffset`` until the last page. */
export async function readAll(p: Computer, taskId: string): Promise<Transcript> {
  let offset: number | null = 0;
  let messages: Message[] = [];
  let page: Transcript;
  do {
    page = await callTool<Transcript>(p, 'read_task', { taskId, offset });
    messages = messages.concat(page.messages ?? []);
    offset = page.nextOffset;
  } while (offset != null);
  return { ...page, messages };
}

export const sendMessage = (p: Computer, taskId: string, text: string) =>
  callTool<{ taskId: string; started: boolean }>(p, 'send_message', { taskId, text });

export const createTask = (p: Computer, title: string) =>
  callTool<{ taskId: string }>(p, 'create_task', { title });

export const interruptTask = (p: Computer, taskId: string) =>
  callTool<unknown>(p, 'interrupt_task', { taskId });

export const respondApproval = (p: Computer, taskId: string, id: string, approve: boolean) =>
  callTool<unknown>(p, 'respond_approval', { taskId, id, approve });
export const answerAsk = (p: Computer, taskId: string, id: string, answer: { selected?: number[]; text?: string; skip?: boolean }) =>
  callTool<unknown>(p, 'answer_question', { taskId, id, ...answer });

// -- NovaConnect v2: typed transcripts, images, uploads, commands ----------------------------

/**
 * `inlineAudio`: a short recording can ride in the call that uses it instead of being uploaded first.
 * `voiceStream`: the microphone can stream to it while you talk (see useVoice).
 */
export type Capabilities = { host: Host; typed: boolean; push: boolean; jobs: boolean; inlineAudio: boolean; voiceStream: boolean };
const capabilities = new Map<string, Promise<Capabilities>>();

/** What a computer can do: NovaCode with typed transcripts and push, or NovaDesk. */
export function capabilitiesOf(computer: Computer): Promise<Capabilities> {
  let known = capabilities.get(computer.id);
  if (!known) {
    known = rpc(computer, 'initialize', {}).then((result) => ({
      host: hostOf(result?.serverInfo?.name),
      typed: (result?.capabilities?.novaconnect ?? 0) >= 2,
      push: !!result?.capabilities?.push,
      jobs: !!result?.capabilities?.jobs,
      inlineAudio: !!result?.capabilities?.inlineAudio,
      voiceStream: !!result?.capabilities?.voiceStream,
    }));
    known.catch(() => capabilities.delete(computer.id));
    capabilities.set(computer.id, known);
  }
  return known;
}

export type TaskPage = {
  title?: string;
  state?: string;
  approvals: Approval[];
};

/**
 * NovaCode: everything that changed after `since`, following `more` to the end.
 * `cleared` says the chat was cleared (/clear) after `since`: the items are then
 * the whole chat, and what the phone holds is gone.
 */
export async function readChanges(p: Computer, taskId: string, since: number) {
  let rev = since;
  const items: any[] = [];
  let page: any;
  let cleared = false;
  do {
    page = await callTool<any>(p, 'read_task', { taskId, since: rev });
    items.push(...(page.items ?? []));
    rev = page.rev ?? rev;
    if (typeof page.cleared === 'number' && page.cleared > since) cleared = true;
  } while (page.more);
  return {
    items,
    rev,
    cleared,
    title: page.title as string | undefined,
    state: page.state as string | undefined,
    approvals: (page.approvals ?? []) as Approval[],
    startedAt: typeof page.startedAt === 'number' ? page.startedAt * 1000 : null,
  };
}

/** NovaDesk: the detailed transcript from `offset` to the end. */
export async function readDetailed(p: Computer, taskId: string, offset: number) {
  let next: number | null = offset;
  const messages: any[] = [];
  let page: any;
  do {
    page = await callTool<any>(p, 'read_task', { taskId, offset: next, detail: true });
    messages.push(...(page.messages ?? []));
    next = page.nextOffset ?? null;
  } while (next != null);
  return { messages, title: page.title as string | undefined, state: page.state as string | undefined, approvals: (page.approvals ?? []) as Approval[], questions: (page.questions ?? []) as Question[] };
}

export type Command = { command: string; description: string };
export const listCommands = (p: Computer) => callTool<{ commands: Command[] }>(p, 'list_commands').then((r) => r.commands ?? []);

export const readItem = (p: Computer, taskId: string, id: string) =>
  callTool<{ output: string }>(p, 'read_item', { taskId, id }).then((r) => r.output);

const images = new Map<string, Promise<string>>();

/** A NovaCode image as a data URI, fetched in frame-sized pieces and kept for the session. */
export function readImage(p: Computer, id: string): Promise<string> {
  const key = `${p.id}:${id}`;
  let known = images.get(key);
  if (!known) {
    known = (async () => {
      let data = '';
      let offset: number | null = 0;
      while (offset != null) {
        const chunk: { data: string; next: number | null; mime: string } = await callTool(p, 'read_image', { id, offset });
        data += chunk.data;
        offset = chunk.next;
      }
      return `data:image/jpeg;base64,${data}`;
    })();
    known.catch(() => images.delete(key));
    images.set(key, known);
  }
  return known;
}

const UPLOAD_PIECE = 150_000;

/** NovaDesk's speech to text: a recording in, its words out (nothing is sent). */
export async function transcribe(p: Computer, take: Take): Promise<string> {
  return (await callTool<{ text: string }>(p, 'transcribe', await audioArgs(p, take))).text ?? '';
}

/**
 * A take as call arguments. A live stream is named: the computer already has it,
 * and asking for its words right after the last piece saves waiting for that
 * piece's answer (should a piece not arrive, the take is dropped so the call
 * fails at once instead of waiting it out). A recording goes inline when the
 * computer takes it that way and it fits one relay frame, which saves a round
 * trip; otherwise it is uploaded first, as older computers expect.
 */
export async function audioArgs(p: Computer, take: Take): Promise<{ voiceStream: string } | { audio: string } | { audioData: string }> {
  if ('stream' in take) {
    take.sent.catch(() => callTool(p, 'voice_stream', { id: take.stream, cancel: true }).catch(() => {}));
    return { voiceStream: take.stream };
  }
  const inline = take.base64.length <= UPLOAD_PIECE && (await capabilitiesOf(p).catch(() => null))?.inlineAudio;
  return inline ? { audioData: take.base64 } : { audio: await upload(p, take.base64) };
}

/** Sends a photo or voice note in pieces that fit one relay frame; resolves to its upload id. */
export async function upload(p: Computer, base64: string): Promise<string> {
  let id: string | undefined;
  for (let at = 0; at < base64.length; at += UPLOAD_PIECE) {
    const piece = base64.slice(at, at + UPLOAD_PIECE);
    const result: { id: string } = await callTool(p, 'upload', id ? { id, data: piece } : { data: piece });
    id = result.id;
  }
  if (!id) throw new Error('Nothing to send.');
  return id;
}

/** `clientId` names one attempt, so a host can drop a repeat of a message it already took. */
export type Outgoing = { text: string; images?: string[]; audio?: string; audioData?: string; voiceStream?: string; folder?: string; clientId?: string };

/** NovaDesk's answer when a task has no folder and none is open. */
export const needsFolder = (error: unknown) => error instanceof Error && /No folder is open on NovaDesk/.test(error.message);
export const send = (p: Computer, taskId: string, message: Outgoing) =>
  callTool<{ started: boolean; steered?: boolean; text?: string }>(p, 'send_message', { taskId, ...message });

// NovaDesk's task actions.
export const steerTask = (p: Computer, taskId: string, text: string) => callTool<unknown>(p, 'steer_task', { taskId, text });
export const queueMessage = (p: Computer, taskId: string, text: string) => callTool<unknown>(p, 'queue_message', { taskId, text });
export const renameTask = (p: Computer, taskId: string, title: string) => callTool<unknown>(p, 'rename_task', { taskId, title });
export const pinTask = (p: Computer, taskId: string, pinned: boolean) => callTool<unknown>(p, 'pin_task', { taskId, pinned });
export const archiveTask = (p: Computer, taskId: string) => callTool<unknown>(p, 'archive_task', { taskId });
export const createAgentTask = (p: Computer, title: string, agent?: string, folder?: string) =>
  callTool<{ taskId: string; title?: string }>(p, 'create_task', {
    title,
    ...(agent ? { agent } : {}),
    ...(folder ? { folder } : {}),
  });

// `nova rc`: sessions the phone opens and closes. `host` is the listing's `launch`.
export const launchOptions = (p: Computer, host: string) =>
  callTool<{ folders: LaunchFolder[] }>(p, 'launch_options', { host }).then((r) => r.folders ?? []);
export const createSession = (p: Computer, host: string, title: string, folder: string, worktree: boolean) =>
  callTool<{ taskId: string }>(p, 'create_task', { host, title, folder, worktree });
export const closeSession = (p: Computer, taskId: string) => callTool<unknown>(p, 'close_task', { taskId });

// A session's modes (Plan, Lite, Code Mode …). A computer too old to have them refuses the call.
const modesOf = (r: { modes?: unknown }) => drawable(r?.modes);
export const readModes = (p: Computer, taskId: string) => callTool<{ modes: unknown }>(p, 'read_modes', { taskId }).then(modesOf);
export const setMode = (p: Computer, taskId: string, id: string, value: boolean | string) =>
  callTool<{ modes: unknown }>(p, 'set_mode', { taskId, id, value }).then(modesOf);

// What is left on each plan the computer can read, and the context window where it knows one.
export type UsageWindow = { label: string; used: number; resetsAt: number | null };
export type Plan = {
  name: string;
  windows: UsageWindow[];
  note?: string;
  lines?: string[];
  /** NovaDesk: tokens and cost its local logs recorded over `days`. */
  days?: number;
  tokens?: { input: number; output: number; cacheRead: number };
  cost?: number | null;
};
export type Usage = { plans: Plan[]; context?: { title: string; used: number; window: number } };
/** Plan limits are the computer's; the context window is `taskId`'s (the main session when left out). */
export const readUsage = (p: Computer, taskId?: string) => callTool<Usage>(p, 'read_usage', taskId ? { taskId } : {});

// NovaCode's background tasks: commands sent to the background with Ctrl+B, or started by the agent.
export type Job = { id: string; command: string; status: string; exitCode: number | null; runtime: number; byAgent?: boolean };
export const listJobs = (p: Computer) => callTool<{ jobs: Job[] }>(p, 'list_jobs').then((r) => r.jobs ?? []);
export const jobLogs = (p: Computer, id: string) =>
  callTool<{ status: string; output: string; truncated: boolean }>(p, 'job_logs', { id });
export const stopJob = (p: Computer, id: string) => callTool<{ stopped: boolean }>(p, 'stop_job', { id });
export const restartJob = (p: Computer, id: string) => callTool<{ id: string }>(p, 'restart_job', { id });
