import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/**
 * Small persistent values: the platform keychain / keystore on phones
 * (expo-secure-store), localStorage in a browser, where secure store does not
 * exist. Keys use only letters, digits, ".", "-" and "_".
 */
const web = Platform.OS === 'web';

export async function getItem(key: string): Promise<string | null> {
  if (web) return globalThis.localStorage?.getItem(key) ?? null;
  return SecureStore.getItemAsync(key);
}

export async function setItem(key: string, value: string): Promise<void> {
  if (web) {
    globalThis.localStorage?.setItem(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

export async function deleteItem(key: string): Promise<void> {
  if (web) {
    globalThis.localStorage?.removeItem(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
}
