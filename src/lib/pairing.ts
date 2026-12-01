/**
 * A pairing link is what `/remote start mobile` (NovaCode) and NovaDesk print:
 * `http://192.168.1.20:47801/#token=<code>`. The host comes from the link and
 * the token from its fragment, which never reaches a server log.
 */
export type Pairing = { base: string; token: string };

export function parsePairingLink(raw: string): Pairing | null {
  const text = raw.trim();
  const match = text.match(/^(https?):\/\/([^/?#\s]+)[^#\s]*#(?:.*&)?token=([^&\s]+)/i);
  if (!match) return null;
  const [, scheme, host, token] = match;
  let decoded: string;
  try {
    decoded = decodeURIComponent(token);
  } catch {
    return null;
  }
  if (decoded.length < 16) return null;
  return { base: `${scheme.toLowerCase()}://${host}`, token: decoded };
}
