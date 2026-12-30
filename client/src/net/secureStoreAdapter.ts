import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type { SecureStorePort } from './byoGateway';

function isWeb(): boolean {
  return Platform.OS === 'web';
}

function webStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore
  }
  return null;
}

/** 本机安全区适配：原生走 expo-secure-store（Android Keystore / iOS Keychain），Web 预览退回 localStorage。 */
export const secureStoreAdapter: SecureStorePort = {
  async getItemAsync(key: string): Promise<string | null> {
    try {
      if (isWeb()) {
        return webStorage()?.getItem(key) ?? null;
      }
      return await SecureStore.getItemAsync(key);
    } catch {
      return null;
    }
  },
  async setItemAsync(key: string, value: string): Promise<void> {
    if (isWeb()) {
      webStorage()?.setItem(key, value);
      return;
    }
    await SecureStore.setItemAsync(key, value);
  },
  async deleteItemAsync(key: string): Promise<void> {
    if (isWeb()) {
      webStorage()?.removeItem(key);
      return;
    }
    await SecureStore.deleteItemAsync(key);
  },
};
