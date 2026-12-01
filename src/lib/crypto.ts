import { chacha20poly1305 } from '@noble/ciphers/chacha.js';
import { x25519 } from '@noble/curves/ed25519.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { getRandomBytes } from 'expo-crypto';

/**
 * NovaConnect's end-to-end encryption, the same construction NovaCode
 * (relay_host.py) and NovaDesk (relay.rs) use, from audited libraries:
 *
 * - X25519 between this phone's key and the computer's key;
 * - HKDF-SHA256 to a session key bound to the room and device ids, or, while
 *   pairing, to a key bound to the QR code's one-time secret;
 * - ChaCha20-Poly1305 with a random nonce, the direction as associated data;
 * - a timestamp and random id inside each envelope against replays.
 */

const text = new TextEncoder();
const words = new TextDecoder();

export function b64e(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function b64d(value: string): Uint8Array {
  const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export const random = (size: number) => getRandomBytes(size);
export const newId = () => b64e(random(16));
export const newSecret = () => b64e(random(32));
export const publicKey = (privateKey: Uint8Array) => x25519.getPublicKey(privateKey);
export const shared = (privateKey: Uint8Array, theirs: Uint8Array) => x25519.getSharedSecret(privateKey, theirs);

export function sha256hex(value: string): string {
  return [...sha256(text.encode(value))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

const derive = (ikm: Uint8Array, salt: Uint8Array, info: string) => hkdf(sha256, ikm, salt, text.encode(info), 32);

export function sessionKey(secret: Uint8Array, hostId: string, deviceId: string): Uint8Array {
  return derive(secret, text.encode(`novaconnect/v1|${hostId}|${deviceId}`), 'session');
}

/** The pairing key and the six-digit code both screens show. */
export function pairMaterial(secret: Uint8Array, qrSecret: Uint8Array, hostId: string, deviceId: string) {
  const key = derive(secret, qrSecret, `novaconnect/v1 pair|${hostId}|${deviceId}`);
  const bytes = derive(secret, qrSecret, `novaconnect/v1 code|${hostId}|${deviceId}`);
  const number = ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
  const code = String(number % 1_000_000).padStart(6, '0');
  return { key, code: `${code.slice(0, 3)} ${code.slice(3)}` };
}

export type Direction = 'd2h' | 'h2d' | 'pair-d2h' | 'pair-h2d';

export function seal(key: Uint8Array, direction: Direction, body: unknown): string {
  const nonce = random(12);
  const envelope = { ts: Date.now(), id: b64e(random(8)), body };
  const sealed = chacha20poly1305(key, nonce, text.encode(direction)).encrypt(text.encode(JSON.stringify(envelope)));
  const out = new Uint8Array(12 + sealed.length);
  out.set(nonce);
  out.set(sealed, 12);
  return b64e(out);
}

const WINDOW_MS = 300_000;

/** Envelope ids seen inside the freshness window. */
export class Replay {
  private seen = new Map<string, number>();

  accept(id: string, ts: number): boolean {
    const now = Date.now();
    if (Math.abs(now - ts) > WINDOW_MS || this.seen.has(id)) return false;
    if (this.seen.size > 4096) {
      for (const [key, at] of this.seen) if (now - at > WINDOW_MS) this.seen.delete(key);
    }
    this.seen.set(id, ts);
    return true;
  }
}

/** The body of a sealed envelope; throws for anything forged, stale or replayed. */
export function unseal(key: Uint8Array, direction: Direction, box: string, replay: Replay): any {
  const raw = b64d(box);
  const plain = chacha20poly1305(key, raw.slice(0, 12), text.encode(direction)).decrypt(raw.slice(12));
  const envelope = JSON.parse(words.decode(plain));
  if (typeof envelope?.ts !== 'number' || typeof envelope?.id !== 'string' || !replay.accept(envelope.id, envelope.ts)) {
    throw new Error('stale or replayed');
  }
  return envelope.body;
}
