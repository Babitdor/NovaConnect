import { b64e, newId, random } from './crypto';
import type { Identity } from './relay';
import { getItem, setItem } from './storage';

const KEY = 'novaconnect.identity';
let cached: Promise<Identity> | null = null;

/**
 * This phone's persistent identity: a random device id and an X25519 private
 * key, made once and kept in the keychain / keystore. Computers know the phone
 * by its public key; revoking it on a computer cuts it off there.
 */
export function getIdentity(): Promise<Identity> {
  cached ??= (async () => {
    const saved = await getItem(KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as Identity;
      if (/^[A-Za-z0-9_-]{22}$/.test(parsed.id) && /^[A-Za-z0-9_-]{43}$/.test(parsed.key)) return parsed;
    }
    const identity: Identity = { id: newId(), key: b64e(random(32)) };
    await setItem(KEY, JSON.stringify(identity));
    return identity;
  })();
  cached.catch(() => {
    cached = null;
  });
  return cached;
}
