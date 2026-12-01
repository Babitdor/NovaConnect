import type { Pairing } from './pairing';

/**
 * The JSON-RPC subset NovaDesk and NovaCode's `/remote start mobile` bridge
 * both serve at `POST /mcp`, so one client works against either host.
 */
export class Unpaired extends Error {}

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
};

export type Host = 'NovaCode CLI' | 'NovaDesk';

const TIMEOUT_MS = 10_000;

async function rpc(pairing: Pairing, method: string, params: object): Promise<any> {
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

export async function initialize(pairing: Pairing): Promise<Host> {
  const result = await rpc(pairing, 'initialize', {});
  return result?.serverInfo?.name === 'novacode-cli' ? 'NovaCode CLI' : 'NovaDesk';
}

export async function callTool<T>(pairing: Pairing, name: string, args: object = {}): Promise<T> {
  const result = await rpc(pairing, 'tools/call', { name, arguments: args });
  const text: string = result?.content?.[0]?.text ?? 'null';
  if (result?.isError) throw new Error(JSON.parse(text));
  return JSON.parse(text) as T;
}

export const listTasks = (p: Pairing) => callTool<Listing>(p, 'list_tasks');

/** The whole transcript, following ``nextOffset`` until the last page. */
export async function readAll(p: Pairing, taskId: string): Promise<Transcript> {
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

export const sendMessage = (p: Pairing, taskId: string, text: string) =>
  callTool<{ taskId: string; started: boolean }>(p, 'send_message', { taskId, text });

export const createTask = (p: Pairing, title: string) =>
  callTool<{ taskId: string }>(p, 'create_task', { title });

export const interruptTask = (p: Pairing, taskId: string) =>
  callTool<unknown>(p, 'interrupt_task', { taskId });
