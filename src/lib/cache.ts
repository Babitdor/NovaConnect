import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

/**
 * The last thing each chat showed, kept on the phone so the next launch draws
 * it in its first frame; the computer's answer replaces it when it arrives.
 * A file in the app's cache folder on a phone (private to the app; if the
 * system clears it, the chat simply loads from the computer as before), and
 * localStorage in a browser. Read synchronously on purpose: an async read
 * would show one empty frame first, which is the flash this exists to remove.
 */
const web = Platform.OS === 'web';
/** Rows kept per chat: enough to fill the screen and scroll a while. */
export const CACHE_ROWS = 150;
const WEB_PREFIX = 'novaconnect.chat.';
const fileName = (key: string) => `chat-${key.replace(/[^\w.-]/g, '_')}.json`;

export function readCache<T>(key: string): T | null {
  try {
    let raw: string | null;
    if (web) raw = globalThis.localStorage?.getItem(WEB_PREFIX + key) ?? null;
    else {
      const file = new File(Paths.cache, fileName(key));
      raw = file.exists ? file.textSync() : null;
    }
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeCache(key: string, value: unknown): void {
  try {
    const text = JSON.stringify(value);
    if (web) globalThis.localStorage?.setItem(WEB_PREFIX + key, text);
    else new File(Paths.cache, fileName(key)).write(text).catch(() => {});
  } catch {
    // Storage full: the chat just loads from the computer next time.
  }
}

/** Forgets every chat kept for one computer (keys start with its id). */
export function dropCache(computerId: string): void {
  try {
    if (web) {
      const storage = globalThis.localStorage;
      if (!storage) return;
      const prefix = WEB_PREFIX + computerId;
      for (const key of Object.keys(storage)) if (key.startsWith(prefix)) storage.removeItem(key);
      return;
    }
    const prefix = fileName(computerId).replace(/\.json$/, '');
    for (const entry of new Directory(Paths.cache).list()) {
      if (entry instanceof File && entry.name.startsWith(prefix)) entry.delete();
    }
  } catch {
    // Nothing to drop, or the folder is gone: either way nothing stays.
  }
}
