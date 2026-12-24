/**
 * Runtime-agnostic platform abstraction separating Web/PWA from the future
 * Stripped Electron + `steamworks.js` Steam Desktop shell (`desktop/`).
 *
 * Keeps zero desktop dependencies inside `src/` so the Web build and Steam
 * build (`vite build --mode steam`) share the exact same engine & Studio code.
 */

export type PlatformRuntimeKind = 'web' | 'steam-desktop';

export interface SteamUserProfile {
  steamId: string;
  displayName: string;
  language?: string;
}

export interface SteamWorkshopItemSummary {
  publishedFileId: string;
  title: string;
  description: string;
  authorName: string;
  tags: string[];
  previewUrl?: string;
  localPath?: string;
  votesUp?: number;
  subscribed: boolean;
}

export interface SteamWorkshopPublishPayload {
  title: string;
  description: string;
  tags: string[];
  contentJson: string;
  previewPngBase64?: string;
  existingFileId?: string;
  visibility?: 'public' | 'friends' | 'private';
}

export interface SteamWorkshopPublishResult {
  ok: boolean;
  publishedFileId?: string;
  error?: string;
  needsLegalAgreement?: boolean;
}

export interface GamepadTextInputOptions {
  description: string;
  existingText?: string;
  maxLength?: number;
  multiLine?: boolean;
}

/**
 * Contract exposed on `window.__SMW_DESKTOP__` by the Electron preload script
 * in Phase 1. All Steamworks and native filesystem calls stay behind this boundary.
 */
export interface DesktopBridgeGlobals {
  initialStorage?: Record<string, string>;
  readKey?: (key: string) => string | null;
  writeKey: (key: string, serialized: string) => void;
  removeKey: (key: string) => void;
  flushCloud?: () => Promise<boolean>;
  getUserProfile?: () => Promise<SteamUserProfile | null>;
  unlockAchievement?: (achievementId: string) => Promise<boolean>;
  setRichPresence?: (key: string, value: string) => Promise<boolean>;
  showGamepadTextInput?: (opts: GamepadTextInputOptions) => Promise<string | null>;
  publishWorkshopItem?: (payload: SteamWorkshopPublishPayload) => Promise<SteamWorkshopPublishResult>;
  listSubscribedWorkshopItems?: () => Promise<SteamWorkshopItemSummary[]>;
  exportProjectFile?: (filename: string, data: string | Uint8Array) => Promise<boolean>;
}

export interface PlatformBridge {
  readonly kind: PlatformRuntimeKind;
  readonly isSteamBuild: boolean;
  readonly isDesktop: boolean;
  readonly allowExternalLinks: boolean;
  readonly allowServiceWorker: boolean;
  getUserProfile(): Promise<SteamUserProfile | null>;
  readStorageSync(key: string): string | null;
  writeStorageSync(key: string, serialized: string): void;
  removeStorageSync(key: string): void;
  flushCloudStorage(): Promise<boolean>;
  unlockAchievement(achievementId: string): Promise<boolean>;
  setRichPresence(key: string, value: string): Promise<boolean>;
  showGamepadTextInput(opts: GamepadTextInputOptions): Promise<string | null>;
  publishWorkshopItem(payload: SteamWorkshopPublishPayload): Promise<SteamWorkshopPublishResult>;
  listSubscribedWorkshopItems(): Promise<SteamWorkshopItemSummary[]>;
  exportProjectFile(filename: string, data: string | Uint8Array): Promise<boolean>;
}

declare global {
  interface Window {
    __SMW_STEAM_MODE__?: boolean;
    __SMW_DESKTOP__?: DesktopBridgeGlobals;
  }
}

function detectStaticSteamMode(): boolean {
  const viteMode = (import.meta as { env?: { MODE?: string } }).env?.MODE;
  if (viteMode === 'steam') return true;
  if (typeof window !== 'undefined' && Boolean(window.__SMW_STEAM_MODE__)) return true;
  return false;
}

function getDesktopGlobals(): DesktopBridgeGlobals | null {
  if (typeof window === 'undefined') return null;
  const candidate = window.__SMW_DESKTOP__;
  if (!candidate || typeof candidate !== 'object') return null;
  if (typeof candidate.writeKey !== 'function' || typeof candidate.removeKey !== 'function') {
    return null;
  }
  return candidate;
}

function createWebPlatformBridge(steamMode: boolean): PlatformBridge {
  return {
    kind: 'web',
    isSteamBuild: steamMode,
    isDesktop: false,
    allowExternalLinks: !steamMode,
    allowServiceWorker: !steamMode,
    async getUserProfile() {
      return null;
    },
    readStorageSync(key: string): string | null {
      if (typeof window === 'undefined') return null;
      try {
        return window.localStorage?.getItem(key) ?? null;
      } catch {
        return null;
      }
    },
    writeStorageSync(key: string, serialized: string): void {
      if (typeof window === 'undefined') return;
      try {
        window.localStorage?.setItem(key, serialized);
      } catch {
        // Ignore quota / private-browsing / SecurityError failures
      }
    },
    removeStorageSync(key: string): void {
      if (typeof window === 'undefined') return;
      try {
        window.localStorage?.removeItem(key);
      } catch {
        // Ignore storage access errors
      }
    },
    async flushCloudStorage() {
      return false;
    },
    async unlockAchievement(_achievementId: string) {
      return false;
    },
    async setRichPresence(_key: string, _value: string) {
      return false;
    },
    async showGamepadTextInput(_opts: GamepadTextInputOptions) {
      return null;
    },
    async publishWorkshopItem(_payload: SteamWorkshopPublishPayload) {
      return { ok: false, error: 'Steam Workshop is available in the desktop Steam Edition.' };
    },
    async listSubscribedWorkshopItems() {
      return [];
    },
    async exportProjectFile(_filename: string, _data: string | Uint8Array) {
      return false;
    },
  };
}

function createDesktopPlatformBridge(desktop: DesktopBridgeGlobals): PlatformBridge {
  const mirror = new Map<string, string>();
  if (desktop.initialStorage && typeof desktop.initialStorage === 'object') {
    for (const [k, v] of Object.entries(desktop.initialStorage)) {
      if (typeof v === 'string') {
        mirror.set(k, v);
      }
    }
  }

  return {
    kind: 'steam-desktop',
    isSteamBuild: true,
    isDesktop: true,
    allowExternalLinks: false,
    allowServiceWorker: false,
    async getUserProfile() {
      return desktop.getUserProfile ? desktop.getUserProfile() : null;
    },
    readStorageSync(key: string): string | null {
      if (mirror.has(key)) {
        return mirror.get(key) ?? null;
      }
      if (typeof desktop.readKey === 'function') {
        try {
          const val = desktop.readKey(key);
          if (typeof val === 'string') {
            mirror.set(key, val);
            return val;
          }
          return null;
        } catch {
          return null;
        }
      }
      return null;
    },
    writeStorageSync(key: string, serialized: string): void {
      mirror.set(key, serialized);
      try {
        desktop.writeKey(key, serialized);
      } catch {
        // Keep mirror updated even if native IPC throws transiently
      }
    },
    removeStorageSync(key: string): void {
      mirror.delete(key);
      try {
        desktop.removeKey(key);
      } catch {
        // Ignore IPC remove errors
      }
    },
    async flushCloudStorage() {
      return desktop.flushCloud ? desktop.flushCloud() : false;
    },
    async unlockAchievement(achievementId: string) {
      return desktop.unlockAchievement ? desktop.unlockAchievement(achievementId) : false;
    },
    async setRichPresence(key: string, value: string) {
      return desktop.setRichPresence ? desktop.setRichPresence(key, value) : false;
    },
    async showGamepadTextInput(opts: GamepadTextInputOptions) {
      return desktop.showGamepadTextInput ? desktop.showGamepadTextInput(opts) : null;
    },
    async publishWorkshopItem(payload: SteamWorkshopPublishPayload) {
      return desktop.publishWorkshopItem
        ? desktop.publishWorkshopItem(payload)
        : { ok: false, error: 'Steam Workshop bridge not initialized.' };
    },
    async listSubscribedWorkshopItems() {
      return desktop.listSubscribedWorkshopItems ? desktop.listSubscribedWorkshopItems() : [];
    },
    async exportProjectFile(filename: string, data: string | Uint8Array) {
      return desktop.exportProjectFile ? desktop.exportProjectFile(filename, data) : false;
    },
  };
}

let testOverrideBridge: PlatformBridge | null = null;
let cachedBridge: PlatformBridge | null = null;
let cachedDesktopRef: DesktopBridgeGlobals | null = null;
let cachedSteamMode: boolean | null = null;

/** Return the active PlatformBridge, automatically adapting to runtime globals. */
export function getPlatformBridge(): PlatformBridge {
  if (testOverrideBridge) return testOverrideBridge;
  const desktop = getDesktopGlobals();
  const steamMode = desktop !== null || detectStaticSteamMode();
  if (cachedBridge && cachedDesktopRef === desktop && cachedSteamMode === steamMode) {
    return cachedBridge;
  }
  cachedDesktopRef = desktop;
  cachedSteamMode = steamMode;
  cachedBridge = desktop
    ? createDesktopPlatformBridge(desktop)
    : createWebPlatformBridge(steamMode);
  return cachedBridge;
}

/** Override the active bridge in unit tests (`null` restores auto-detection). */
export function setPlatformBridgeForTest(bridge: PlatformBridge | null): void {
  testOverrideBridge = bridge;
}

/** Clear test overrides and cached bridge state. */
export function resetPlatformBridge(): void {
  testOverrideBridge = null;
  cachedBridge = null;
  cachedDesktopRef = null;
  cachedSteamMode = null;
}

export function isSteamBuild(): boolean {
  return getPlatformBridge().isSteamBuild;
}

export function shouldShowExternalLinks(): boolean {
  return getPlatformBridge().allowExternalLinks;
}

export function shouldRegisterServiceWorker(): boolean {
  return getPlatformBridge().allowServiceWorker;
}
