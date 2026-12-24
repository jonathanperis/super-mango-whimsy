/**
 * Safe persistence helpers backed by `PlatformBridge`
 * (Web `localStorage` vs Electron/Steam Cloud mirror in desktop builds).
 */
import { getPlatformBridge } from '../platform/bridge';

export function loadRawStorage(key: string): string | null {
  try {
    return getPlatformBridge().readStorageSync(key);
  } catch {
    return null;
  }
}

export function saveRawStorage(key: string, value: string): void {
  try {
    getPlatformBridge().writeStorageSync(key, value);
  } catch {
    // ignore storage quota / private-browsing / SecurityError errors
  }
}

export function removeStorageItem(key: string): void {
  try {
    getPlatformBridge().removeStorageSync(key);
  } catch {
    // ignore storage access errors
  }
}

export function loadJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = getPlatformBridge().readStorageSync(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed == null ? fallback : (parsed as T);
  } catch {
    return fallback;
  }
}

export function saveJsonStorage(key: string, value: unknown): void {
  try {
    getPlatformBridge().writeStorageSync(key, JSON.stringify(value));
  } catch {
    // ignore storage quota / private-browsing / SecurityError errors
  }
}
