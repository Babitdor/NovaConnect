/**
 * What a QR code or pasted link can pair with:
 *
 * - Relay (from anywhere): `novaconnect://pair?v=1&r=<relay>&h=<room>&k=<computer key>&s=<one-time secret>&n=<name>`,
 *   printed by `/remote start mobile` and NovaDesk. Scanning it with the phone's
 *   own camera opens this app on the pair screen.
 * - Local network: `http://192.168.1.20:47801/#token=<code>`. The token is in the
 *   fragment, which never reaches a server log.
 */
export type LocalLink = { kind: 'local'; base: string; token: string };
export type RelayLink = { kind: 'relay'; relay: string; hostId: string; hostKey: string; secret: string; name: string };
export type PairingLink = LocalLink | RelayLink;

const ID = /^[A-Za-z0-9_-]{22}$/;
const KEY = /^[A-Za-z0-9_-]{43}$/;

export function parseRelayParams(params: Record<string, string | string[] | undefined>): RelayLink | null {
  const get = (key: string) => {
    const value = params[key];
    return Array.isArray(value) ? value[0] : value;
  };
  const relay = get('r') ?? '';
  const hostId = get('h') ?? '';
  const hostKey = get('k') ?? '';
  const secret = get('s') ?? '';
  const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(relay);
  if (!(/^https:\/\/[^/?#\s]+$/i.test(relay) || local) || !ID.test(hostId) || !KEY.test(hostKey) || !KEY.test(secret)) {
    return null;
  }
  return { kind: 'relay', relay, hostId, hostKey, secret, name: (get('n') ?? '').slice(0, 64) || 'Computer' };
}

export function parsePairingLink(raw: string): PairingLink | null {
  const value = raw.trim();
  const relay = value.match(/^novaconnect:\/\/\/?pair\?(.+)$/i);
  if (relay) {
    const params: Record<string, string> = {};
    for (const part of relay[1].split('&')) {
      const [key, ...rest] = part.split('=');
      try {
        params[key] = decodeURIComponent(rest.join('=').replace(/\+/g, ' '));
      } catch {
        return null;
      }
    }
    return parseRelayParams(params);
  }
  const match = value.match(/^(https?):\/\/([^/?#\s]+)[^#\s]*#(?:.*&)?token=([^&\s]+)/i);
  if (!match) return null;
  const [, scheme, host, token] = match;
  let decoded: string;
  try {
    decoded = decodeURIComponent(token);
  } catch {
    return null;
  }
  if (decoded.length < 16) return null;
  return { kind: 'local', base: `${scheme.toLowerCase()}://${host}`, token: decoded };
}
