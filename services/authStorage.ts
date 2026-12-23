import * as SecureStore from 'expo-secure-store';

const CHUNK_SIZE = 1800;
const APP_PREFIX = 'charterkeke.';
export const TOKENS_KEY = `${APP_PREFIX}auth.tokens`;
export const AUTH_TOKEN_KEY = `${APP_PREFIX}auth.accessToken`;
export const REFRESH_TOKEN_KEY = `${APP_PREFIX}auth.refreshToken`;
const BACKUP_TOKENS_KEY = `${APP_PREFIX}auth.tokens.backup`;

/** Helper to generate chunk keys */
const countKey = (key: string) => `${key}.chunks`;
const chunkKey = (key: string, i: number) => `${key}.${i}`;

/** Clear all chunks for a key */
async function clearChunks(key: string) {
  try {
    const raw = await SecureStore.getItemAsync(countKey(key));
    const count = raw ? Number(raw) : 0;
    if (!count) return;
    await Promise.all(
      Array.from({ length: count }, (_, i) => SecureStore.deleteItemAsync(chunkKey(key, i)))
    );
    await SecureStore.deleteItemAsync(countKey(key));
  } catch (error) {
    console.warn('[AUTH STORAGE] Failed to clear chunks:', error);
  }
}

/** Robust storage adapter that chunks large values (from PharmaGo) */
export const secureStorage = {
  async getItem(key: string): Promise<string | null> {
    try {
      const raw = await SecureStore.getItemAsync(countKey(key));
      const count = raw ? Number(raw) : 0;
      if (!count) return null;

      const chunks = await Promise.all(
        Array.from({ length: count }, (_, i) => SecureStore.getItemAsync(chunkKey(key, i)))
      );
      return chunks.filter(Boolean).join('');
    } catch (error) {
      console.warn('[AUTH STORAGE] Failed to get item:', error);
      return null;
    }
  },

  async setItem(key: string, value: string): Promise<void> {
    try {
      await clearChunks(key);
      const chunks: string[] = [];
      for (let i = 0; i < value.length; i += CHUNK_SIZE) {
        chunks.push(value.slice(i, i + CHUNK_SIZE));
      }
      await Promise.all(
        chunks.map((chunk, i) => SecureStore.setItemAsync(chunkKey(key, i), chunk))
      );
      await SecureStore.setItemAsync(countKey(key), chunks.length.toString());
    } catch (error) {
      console.warn('[AUTH STORAGE] Failed to set item:', error);
    }
  },

  async deleteItem(key: string): Promise<void> {
    try {
      await clearChunks(key);
    } catch (error) {
      console.warn('[AUTH STORAGE] Failed to delete item:', error);
    }
  },

  async removeItem(key: string): Promise<void> {
    try {
      await clearChunks(key);
    } catch (error) {
      console.warn('[AUTH STORAGE] Failed to remove item:', error);
    }
  },
};
