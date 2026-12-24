/**
 * Runtime-agnostic platform abstraction separating Web/PWA from the
 * Stripped Electron + `steamworks.js` Steam Desktop shell (`desktop/`).
 *
 * Keeps zero desktop dependencies inside `src/` so the Web build and Steam
 * build (`vite build --mode steam`) share the exact same engine & Studio code.
 */

export type PlatformRuntimeKind = 'web' | 'steam-desktop';

export interface SteamUserProfile {
  steamId: string;
  steamId32?: string;
  accountId?: number;
  displayName: string;
  level?: number;
  country?: string;
  language?: string;
}

export interface SteamEnvironmentInfo {
  active: boolean;
  appId: number;
  buildId: number;
  language: string;
  availableLanguages: string[];
  betaBranch: string | null;
  isSteamDeck: boolean;
  isSubscribed: boolean;
  isLowViolence: boolean;
  cloudEnabledForAccount: boolean;
  cloudEnabledForApp: boolean;
  serverRealTime: number;
}

export interface SteamCloudStatus {
  enabledForAccount: boolean;
  enabledForApp: boolean;
  files: Array<{ name: string; size: number }>;
  totalBytes: number;
}

export type SteamOverlayTarget =
  | 'friends'
  | 'community'
  | 'players'
  | 'settings'
  | 'group'
  | 'stats'
  | 'achievements'
  | 'workshop'
  | 'workshop_item'
  | 'legal_agreement'
  | 'store';

export type SteamControllerType =
  | 'SteamDeckController'
  | 'PS5Controller'
  | 'PS4Controller'
  | 'XBoxOneController'
  | 'XBox360Controller'
  | 'SwitchProController'
  | 'SteamController'
  | 'GenericGamepad'
  | 'Unknown';

export type SteamWorkshopSort = 'trending' | 'top_rated' | 'recent' | 'subscribed' | 'published';

export interface SteamWorkshopQuery {
  sort?: SteamWorkshopSort;
  biome?: string;
  search?: string;
  page?: number;
  pageSize?: number;
  kind?: 'all' | 'stage' | 'course-pack';
  difficulty?: number | 'all';
}

export interface SteamWorkshopItemState {
  stateFlags: number;
  installed: boolean;
  needsUpdate: boolean;
  downloading: boolean;
  folder: string | null;
}

export interface SteamWorkshopProgress {
  itemId: string;
  status: number;
  progress: number;
  total: number;
}

export interface ImportedProjectFile {
  filename: string;
  content: string;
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
  updatedAt?: number;
}

export interface SteamWorkshopPublishPayload {
  title: string;
  description: string;
  tags: string[];
  contentJson: string;
  previewPngBase64?: string;
  existingFileId?: string;
  visibility?: 'public' | 'friends' | 'private' | 'unlisted';
  changeNote?: string;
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
  password?: boolean;
}

export interface FloatingGamepadTextInputOptions {
  mode?: 'single' | 'multi' | 'email' | 'numeric';
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ShareLobbyPayload {
  stageName: string;
  biome: string;
  workshopFileId?: string;
  shareCode?: string;
}

export interface ShareLobbyResult {
  ok: boolean;
  lobbyId?: string;
  error?: string;
}

export interface LobbyStageInfo {
  lobbyId: string;
  stageName: string;
  biome: string;
  workshopFileId?: string;
  shareCode?: string;
}

export interface SteamCallbackEvent {
  type: 'servers_connected' | 'servers_disconnected' | 'lobby_join_requested';
  reason?: number;
  lobbyId?: string;
  friendSteamId?: string;
}

/**
 * Contract exposed on `window.__SMW_DESKTOP__` by the Electron preload script.
 * All Steamworks and native filesystem calls stay behind this boundary.
 */
export interface DesktopBridgeGlobals {
  initialStorage?: Record<string, string>;
  readKey?: (key: string) => string | null;
  writeKey: (key: string, serialized: string) => void;
  removeKey: (key: string) => void;
  flushCloud?: () => Promise<boolean>;
  getCloudStatus?: () => Promise<SteamCloudStatus>;
  getSteamEnvironment?: () => Promise<SteamEnvironmentInfo>;
  isDlcInstalled?: (dlcAppId: number) => Promise<boolean>;
  getUserProfile?: () => Promise<SteamUserProfile | null>;
  getStatInt?: (name: string) => Promise<number | null>;
  setStatInt?: (name: string, value: number) => Promise<boolean>;
  incrementStatInt?: (name: string, delta?: number) => Promise<number>;
  storeStats?: () => Promise<boolean>;
  isAchievementUnlocked?: (achievementId: string) => Promise<boolean>;
  unlockAchievement?: (achievementId: string) => Promise<boolean>;
  clearAchievement?: (achievementId: string) => Promise<boolean>;
  setRichPresence?: (key: string, value: string) => Promise<boolean>;
  clearRichPresence?: () => Promise<boolean>;
  openSteamOverlay?: (target: SteamOverlayTarget, arg?: string) => Promise<boolean>;
  getControllerType?: () => Promise<SteamControllerType | string>;
  showGamepadTextInput?: (opts: GamepadTextInputOptions) => Promise<string | null>;
  showFloatingGamepadTextInput?: (opts: FloatingGamepadTextInputOptions) => Promise<boolean>;
  createShareLobby?: (payload: ShareLobbyPayload) => Promise<ShareLobbyResult>;
  leaveShareLobby?: () => Promise<boolean>;
  readLobbyStage?: (lobbyId: string) => Promise<LobbyStageInfo | null>;
  getAuthTicketHex?: (identity?: string) => Promise<string | null>;
  publishWorkshopItem?: (payload: SteamWorkshopPublishPayload) => Promise<SteamWorkshopPublishResult>;
  listSubscribedWorkshopItems?: () => Promise<SteamWorkshopItemSummary[]>;
  queryWorkshopItems?: (query: SteamWorkshopQuery) => Promise<SteamWorkshopItemSummary[]>;
  subscribeWorkshopItem?: (publishedFileId: string) => Promise<boolean>;
  unsubscribeWorkshopItem?: (publishedFileId: string) => Promise<boolean>;
  voteWorkshopItem?: (publishedFileId: string, voteUp: boolean) => Promise<boolean>;
  getWorkshopItemState?: (publishedFileId: string) => Promise<SteamWorkshopItemState>;
  loadWorkshopItemContent?: (publishedFileId: string) => Promise<string | null>;
  exportProjectFile?: (filename: string, data: string | Uint8Array) => Promise<boolean>;
  importProjectFile?: () => Promise<ImportedProjectFile | null>;
  toggleFullscreen?: (force?: boolean) => Promise<boolean>;
  onSteamEvent?: (cb: (event: SteamCallbackEvent) => void) => () => void;
  onWorkshopProgress?: (cb: (progress: SteamWorkshopProgress) => void) => () => void;
}

export interface PlatformBridge {
  readonly kind: PlatformRuntimeKind;
  readonly isSteamBuild: boolean;
  readonly isDesktop: boolean;
  readonly allowExternalLinks: boolean;
  readonly allowServiceWorker: boolean;
  getSteamEnvironment(): Promise<SteamEnvironmentInfo | null>;
  isDlcInstalled(dlcAppId: number): Promise<boolean>;
  getUserProfile(): Promise<SteamUserProfile | null>;
  readStorageSync(key: string): string | null;
  writeStorageSync(key: string, serialized: string): void;
  removeStorageSync(key: string): void;
  flushCloudStorage(): Promise<boolean>;
  getCloudStatus(): Promise<SteamCloudStatus | null>;
  getStatInt(name: string): Promise<number | null>;
  setStatInt(name: string, value: number): Promise<boolean>;
  incrementStatInt(name: string, delta?: number): Promise<number>;
  storeStats(): Promise<boolean>;
  isAchievementUnlocked(achievementId: string): Promise<boolean>;
  unlockAchievement(achievementId: string): Promise<boolean>;
  clearAchievement(achievementId: string): Promise<boolean>;
  setRichPresence(key: string, value: string): Promise<boolean>;
  clearRichPresence(): Promise<boolean>;
  openSteamOverlay(target: SteamOverlayTarget, arg?: string): Promise<boolean>;
  getControllerType(): Promise<SteamControllerType | string>;
  showGamepadTextInput(opts: GamepadTextInputOptions): Promise<string | null>;
  showFloatingGamepadTextInput(opts: FloatingGamepadTextInputOptions): Promise<boolean>;
  createShareLobby(payload: ShareLobbyPayload): Promise<ShareLobbyResult>;
  leaveShareLobby(): Promise<boolean>;
  readLobbyStage(lobbyId: string): Promise<LobbyStageInfo | null>;
  getAuthTicketHex(identity?: string): Promise<string | null>;
  publishWorkshopItem(payload: SteamWorkshopPublishPayload): Promise<SteamWorkshopPublishResult>;
  listSubscribedWorkshopItems(): Promise<SteamWorkshopItemSummary[]>;
  queryWorkshopItems(query: SteamWorkshopQuery): Promise<SteamWorkshopItemSummary[]>;
  subscribeWorkshopItem(publishedFileId: string): Promise<boolean>;
  unsubscribeWorkshopItem(publishedFileId: string): Promise<boolean>;
  voteWorkshopItem(publishedFileId: string, voteUp: boolean): Promise<boolean>;
  getWorkshopItemState(publishedFileId: string): Promise<SteamWorkshopItemState | null>;
  loadWorkshopItemContent(publishedFileId: string): Promise<string | null>;
  exportProjectFile(filename: string, data: string | Uint8Array): Promise<boolean>;
  importProjectFile(): Promise<ImportedProjectFile | null>;
  toggleFullscreen(force?: boolean): Promise<boolean>;
  onSteamEvent(cb: (event: SteamCallbackEvent) => void): () => void;
  onWorkshopProgress(cb: (progress: SteamWorkshopProgress) => void): () => void;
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
  const noopUnsub = () => {};
  return {
    kind: 'web',
    isSteamBuild: steamMode,
    isDesktop: false,
    allowExternalLinks: !steamMode,
    allowServiceWorker: !steamMode,
    async getSteamEnvironment() {
      return null;
    },
    async isDlcInstalled(_dlcAppId: number) {
      return false;
    },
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
    async getCloudStatus() {
      return null;
    },
    async getStatInt(_name: string) {
      return null;
    },
    async setStatInt(_name: string, _value: number) {
      return false;
    },
    async incrementStatInt(_name: string, _delta = 1) {
      return 0;
    },
    async storeStats() {
      return false;
    },
    async isAchievementUnlocked(_achievementId: string) {
      return false;
    },
    async unlockAchievement(_achievementId: string) {
      return false;
    },
    async clearAchievement(_achievementId: string) {
      return false;
    },
    async setRichPresence(_key: string, _value: string) {
      return false;
    },
    async clearRichPresence() {
      return false;
    },
    async openSteamOverlay(_target: SteamOverlayTarget, _arg?: string) {
      return false;
    },
    async getControllerType() {
      return 'Unknown';
    },
    async showGamepadTextInput(_opts: GamepadTextInputOptions) {
      return null;
    },
    async showFloatingGamepadTextInput(_opts: FloatingGamepadTextInputOptions) {
      return false;
    },
    async createShareLobby(_payload: ShareLobbyPayload) {
      return { ok: false, error: 'Steam Lobby invites are available in the desktop Steam Edition.' };
    },
    async leaveShareLobby() {
      return false;
    },
    async readLobbyStage(_lobbyId: string) {
      return null;
    },
    async getAuthTicketHex(_identity?: string) {
      return null;
    },
    async publishWorkshopItem(_payload: SteamWorkshopPublishPayload) {
      return { ok: false, error: 'Steam Workshop is available in the desktop Steam Edition.' };
    },
    async listSubscribedWorkshopItems() {
      return [];
    },
    async queryWorkshopItems(_query: SteamWorkshopQuery) {
      return [];
    },
    async subscribeWorkshopItem(_publishedFileId: string) {
      return false;
    },
    async unsubscribeWorkshopItem(_publishedFileId: string) {
      return false;
    },
    async voteWorkshopItem(_publishedFileId: string, _voteUp: boolean) {
      return false;
    },
    async getWorkshopItemState(_publishedFileId: string) {
      return null;
    },
    async loadWorkshopItemContent(_publishedFileId: string) {
      return null;
    },
    async exportProjectFile(_filename: string, _data: string | Uint8Array) {
      return false;
    },
    async importProjectFile() {
      return null;
    },
    async toggleFullscreen(_force?: boolean) {
      return false;
    },
    onSteamEvent() {
      return noopUnsub;
    },
    onWorkshopProgress() {
      return noopUnsub;
    },
  };
}

function createDesktopPlatformBridge(desktop: DesktopBridgeGlobals): PlatformBridge {
  const mirror = new Map<string, string>();
  const noopUnsub = () => {};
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
    async getSteamEnvironment() {
      return desktop.getSteamEnvironment ? desktop.getSteamEnvironment() : null;
    },
    async isDlcInstalled(dlcAppId: number) {
      return desktop.isDlcInstalled ? desktop.isDlcInstalled(dlcAppId) : false;
    },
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
    async getCloudStatus() {
      return desktop.getCloudStatus ? desktop.getCloudStatus() : null;
    },
    async getStatInt(name: string) {
      return desktop.getStatInt ? desktop.getStatInt(name) : null;
    },
    async setStatInt(name: string, value: number) {
      return desktop.setStatInt ? desktop.setStatInt(name, value) : false;
    },
    async incrementStatInt(name: string, delta = 1) {
      return desktop.incrementStatInt ? desktop.incrementStatInt(name, delta) : 0;
    },
    async storeStats() {
      return desktop.storeStats ? desktop.storeStats() : false;
    },
    async isAchievementUnlocked(achievementId: string) {
      return desktop.isAchievementUnlocked ? desktop.isAchievementUnlocked(achievementId) : false;
    },
    async unlockAchievement(achievementId: string) {
      return desktop.unlockAchievement ? desktop.unlockAchievement(achievementId) : false;
    },
    async clearAchievement(achievementId: string) {
      return desktop.clearAchievement ? desktop.clearAchievement(achievementId) : false;
    },
    async setRichPresence(key: string, value: string) {
      return desktop.setRichPresence ? desktop.setRichPresence(key, value) : false;
    },
    async clearRichPresence() {
      return desktop.clearRichPresence ? desktop.clearRichPresence() : false;
    },
    async openSteamOverlay(target: SteamOverlayTarget, arg?: string) {
      return desktop.openSteamOverlay ? desktop.openSteamOverlay(target, arg) : false;
    },
    async getControllerType() {
      return desktop.getControllerType ? desktop.getControllerType() : 'Unknown';
    },
    async showGamepadTextInput(opts: GamepadTextInputOptions) {
      return desktop.showGamepadTextInput ? desktop.showGamepadTextInput(opts) : null;
    },
    async showFloatingGamepadTextInput(opts: FloatingGamepadTextInputOptions) {
      return desktop.showFloatingGamepadTextInput ? desktop.showFloatingGamepadTextInput(opts) : false;
    },
    async createShareLobby(payload: ShareLobbyPayload) {
      return desktop.createShareLobby
        ? desktop.createShareLobby(payload)
        : { ok: false, error: 'Steam lobby bridge not initialized.' };
    },
    async leaveShareLobby() {
      return desktop.leaveShareLobby ? desktop.leaveShareLobby() : false;
    },
    async readLobbyStage(lobbyId: string) {
      return desktop.readLobbyStage ? desktop.readLobbyStage(lobbyId) : null;
    },
    async getAuthTicketHex(identity?: string) {
      return desktop.getAuthTicketHex ? desktop.getAuthTicketHex(identity) : null;
    },
    async publishWorkshopItem(payload: SteamWorkshopPublishPayload) {
      return desktop.publishWorkshopItem
        ? desktop.publishWorkshopItem(payload)
        : { ok: false, error: 'Steam Workshop bridge not initialized.' };
    },
    async listSubscribedWorkshopItems() {
      return desktop.listSubscribedWorkshopItems ? desktop.listSubscribedWorkshopItems() : [];
    },
    async queryWorkshopItems(query: SteamWorkshopQuery) {
      if (desktop.queryWorkshopItems) {
        return desktop.queryWorkshopItems(query);
      }
      return desktop.listSubscribedWorkshopItems ? desktop.listSubscribedWorkshopItems() : [];
    },
    async subscribeWorkshopItem(publishedFileId: string) {
      return desktop.subscribeWorkshopItem ? desktop.subscribeWorkshopItem(publishedFileId) : false;
    },
    async unsubscribeWorkshopItem(publishedFileId: string) {
      return desktop.unsubscribeWorkshopItem ? desktop.unsubscribeWorkshopItem(publishedFileId) : false;
    },
    async voteWorkshopItem(publishedFileId: string, voteUp: boolean) {
      return desktop.voteWorkshopItem ? desktop.voteWorkshopItem(publishedFileId, voteUp) : false;
    },
    async getWorkshopItemState(publishedFileId: string) {
      return desktop.getWorkshopItemState ? desktop.getWorkshopItemState(publishedFileId) : null;
    },
    async loadWorkshopItemContent(publishedFileId: string) {
      return desktop.loadWorkshopItemContent ? desktop.loadWorkshopItemContent(publishedFileId) : null;
    },
    async exportProjectFile(filename: string, data: string | Uint8Array) {
      return desktop.exportProjectFile ? desktop.exportProjectFile(filename, data) : false;
    },
    async importProjectFile() {
      return desktop.importProjectFile ? desktop.importProjectFile() : null;
    },
    async toggleFullscreen(force?: boolean) {
      return desktop.toggleFullscreen ? desktop.toggleFullscreen(force) : false;
    },
    onSteamEvent(cb: (event: SteamCallbackEvent) => void) {
      return desktop.onSteamEvent ? desktop.onSteamEvent(cb) : noopUnsub;
    },
    onWorkshopProgress(cb: (progress: SteamWorkshopProgress) => void) {
      return desktop.onWorkshopProgress ? desktop.onWorkshopProgress(cb) : noopUnsub;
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
