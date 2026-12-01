import { getIdentity } from './identity';
import { connectionFor, RelayRefused } from './relay';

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

export type Task = {
  id: string;
  title?: string;
  state?: string;
  column?: string;
  agent?: string;
  model?: string;
  items?: number;
};

export type Message = {
  role: 'user' | 'assistant' | 'notice' | 'tool' | string;
  text?: string;
  author?: string;
  label?: string;
  input?: string;
  output?: string;
  ok?: boolean;
};

export type Listing = { tasks: Task[]; activeId?: string | null; liveTaskId?: string | null };
export type Transcript = {
  taskId: string;
  title?: string;
  state?: string;
  nextOffset: number | null;
  messages: Message[];
  approvals?: Approval[];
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
