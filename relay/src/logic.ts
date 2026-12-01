// Pure relay rules, kept apart from the Durable Object so they run under `node --test`.

/** 16 random bytes, base64url without padding: host and device ids. */
export const ID = /^[A-Za-z0-9_-]{22}$/;
/** 32 random bytes, base64url without padding: host secrets and device tokens. */
export const SECRET = /^[A-Za-z0-9_-]{43}$/;
/** SHA-256, lowercase hex. */
export const HASH = /^[0-9a-f]{64}$/;
/** An X25519 public key, base64url. */
export const KEY = SECRET;

export const MAX_FRAME = 256 * 1024;
export const MAX_DEVICES = 10;
export const MAX_UNAUTHENTICATED = 8;
export const HELLO_MS = 10_000;
export const PAIR_MS = 180_000;
const RATE = 20; // frames per second, sustained
const BURST = 60;

export type Role = 'new' | 'host' | 'device' | 'pair';
export type Attachment = { role: Role; id?: string; opened: number; tokens: number; at: number };

export function fresh(now: number): Attachment {
  return { role: 'new', opened: now, tokens: BURST, at: now };
}

/** Token bucket: true when the frame may pass. Mutates the attachment. */
export function spend(att: Attachment, now: number): boolean {
  att.tokens = Math.min(BURST, att.tokens + ((now - att.at) / 1000) * RATE);
  att.at = now;
  if (att.tokens < 1) return false;
  att.tokens -= 1;
  return true;
}

/** True when an unauthenticated or pairing socket has waited too long. */
export function expired(att: Attachment, now: number): boolean {
  if (att.role === 'new') return now - att.opened > HELLO_MS;
  if (att.role === 'pair') return now - att.opened > PAIR_MS;
  return false;
}

export type Frame =
  | { t: 'hello'; role: 'host'; secret: string }
  | { t: 'hello'; role: 'device'; device: string; token: string }
  | { t: 'pair'; device: string; key: string; box: string }
  | { t: 'msg'; to?: string; box: string }
  | { t: 'allow'; device: string; hash: string }
  | { t: 'revoke'; device: string }
  | { t: 'pair-result'; to: string; box?: string; error?: string }
  | { t: 'leave' }
  | { t: 'devices' };

const str = (value: unknown, max = MAX_FRAME): value is string => typeof value === 'string' && value.length <= max;
const box = (value: unknown): value is string => str(value) && /^[A-Za-z0-9_-]+$/.test(value);

/** Parses and validates one client frame; null for anything malformed. */
export function parse(text: string): Frame | null {
  let value: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    value = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  switch (value.t) {
    case 'hello':
      if (value.role === 'host' && str(value.secret) && SECRET.test(value.secret)) {
        return { t: 'hello', role: 'host', secret: value.secret };
      }
      if (value.role === 'device' && str(value.device) && ID.test(value.device) && str(value.token) && SECRET.test(value.token)) {
        return { t: 'hello', role: 'device', device: value.device, token: value.token };
      }
      return null;
    case 'pair':
      return str(value.device) && ID.test(value.device) && str(value.key) && KEY.test(value.key) && box(value.box)
        ? { t: 'pair', device: value.device, key: value.key, box: value.box }
        : null;
    case 'msg':
      if (!box(value.box)) return null;
      if (value.to === undefined) return { t: 'msg', box: value.box };
      return str(value.to) && ID.test(value.to) ? { t: 'msg', to: value.to, box: value.box } : null;
    case 'allow':
      return str(value.device) && ID.test(value.device) && str(value.hash) && HASH.test(value.hash)
        ? { t: 'allow', device: value.device, hash: value.hash }
        : null;
    case 'revoke':
      return str(value.device) && ID.test(value.device) ? { t: 'revoke', device: value.device } : null;
    case 'pair-result': {
      if (!str(value.to) || !ID.test(value.to)) return null;
      if (value.box !== undefined && !box(value.box)) return null;
      if (value.error !== undefined && !str(value.error, 200)) return null;
      return { t: 'pair-result', to: value.to, box: value.box as string | undefined, error: value.error as string | undefined };
    }
    case 'leave':
      return { t: 'leave' };
    case 'devices':
      return { t: 'devices' };
    default:
      return null;
  }
}

/** Which frames each role may send. */
export function allowed(role: Role, frame: Frame): boolean {
  switch (role) {
    case 'new':
      return frame.t === 'hello' || frame.t === 'pair';
    case 'host':
      return ['msg', 'allow', 'revoke', 'pair-result', 'devices'].includes(frame.t) && (frame.t !== 'msg' || !!frame.to);
    case 'device':
      return (frame.t === 'msg' && !frame.to) || frame.t === 'leave';
    case 'pair':
      return false;
  }
}

/** Constant-time comparison of two equal-length hex strings. */
export function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function sha256hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
