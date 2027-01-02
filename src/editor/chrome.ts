/**
 * Tactile Studio Shell, Top Bar, Left Assets/Prefabs/Layers/Stats Rail,
 * Bottom Minimap, Right Property Inspector, Library, QR Share, Validator,
 * Command Palette & Context Menu for Super Mango Whimsy Studio.
 */
import './editor.css';
import { assetUrl } from '../core/assetBase';
import { escapeHtml } from '../core/htmlEscape';
import { loadRawStorage, removeStorageItem, saveRawStorage } from '../core/storage';
import {
  getPlatformBridge,
  shouldShowExternalLinks,
  type SteamOverlayTarget,
  type SteamWorkshopItemSummary,
  type SteamWorkshopPublishResult,
  type SteamWorkshopSort,
} from '../platform/bridge';
import {
  normalizeCoursePack,
  type CoursePack,
} from '../level/packCodec';
import {
  RADIAL_WHEEL_ITEMS,
  resolveRadialWheelIndex,
  type ControllerGlyphSet,
} from './gamepadRadialMeta';
import type { EndlessRunSnapshot } from './endlessWorkshop';
import {
  renderEndlessBanner,
  renderEndlessOverlay,
  type EndlessOverlayAction,
} from './modals/endlessOverlay';
import type { PackRunnerSnapshot } from './packRunner';
import { FLOOR_Y } from '../level/coordinates';
import type { LevelData, LightingPreset, QualityTier } from '../level/types';
import type { ClearCheckStatus } from './clearCheck';
import {
  ARCHITECTURAL_PREFABS,
  ENTITY_CATALOG,
  ENTITY_KINDS,
  LIGHTING_MOOD_META,
  cloneLevelData,
  type EntityCategory,
} from './catalog';
import { COMPOSER_SEGMENTS_META as COMPOSER_SEGMENTS, COURSE_RECIPES } from './composerMeta';
import { renderPacingAndReachabilitySection } from './pacingAnalyzer';
import { getCustomPrefabsRevision } from './customPrefabs';
import type { PropertyInspector } from './inspector';
import { CourseMinimap } from './minimap';
import type { StudioModalHost } from './modals/modalShared';
import { buildDraftCoursePack } from './modals/packDraft';
import { buildStartHubOverlay } from './modals/startHub';
import { resolveLevelBiomeId, resolveLevelFluidKind } from '../themes/registry';
import {
  resolveBiomeEntityAccentColor,
  resolveBiomeEntityIconSvg,
} from './canvas/biomeStyle';
import {
  ALL_LAYERS,
  EditorStore,
  canSnapEntityToGround,
  getEntityLayer,
  resolveBiomeEntityLabel,
  resolveFluidGapStatsLabel,
  searchEntities,
  supportsCoinArc,
  type EntityRef,
  type LayerId,
  type ToolMode,
} from './state';
import type { CameraPresetId } from './viewportTypes';

export type StudioViewMode = '2d' | 'split' | '3d';

export interface PlaytestStats {
  hearts: number;
  coins: number;
  timeSec: number;
  xPx: number;
  yPx: number;
  wonder: boolean;
  cleared?: boolean;
  bestClearTimeSec?: number | null;
  keysCollected?: number;
  totalKeys?: number;
  wonderCoinsCollected?: number;
  totalWonderCoins?: number;
  pSwitchRemainingSec?: number;
  pSwitchDurationSec?: number;
  clearConditionLabel?: string;
  clearConditionMet?: boolean;
}

export interface ShareLinksBundle {
  playUrl: string;
  editorUrl: string;
  code: string;
  creatorKey?: string;
  creatorSeal?: string;
  creatorName?: string;
  isCreatorOwned?: boolean;
}

export interface StudioHostActions {
  onViewModeChange: (mode: StudioViewMode) => void;
  onStartPlaytest: (fromCursor?: { x: number; y: number }) => void;
  onStopPlaytest: () => void;
  onEditHerePlaytest?: () => void;
  onTogglePhysicsDebug?: () => boolean;
  onCycleSlowMo?: () => 1 | 0.5 | 0.25;
  onStepSingleFrame?: () => void;
  onToggleFullscreenPlay?: () => void;
  onToggleMotionSim: (enabled: boolean) => void;
  onPanToX: (xPx: number) => void;
  onFitCourse: () => void;
  onZoomDelta: (factor: number) => void;
  onFocusEntity: (ref: EntityRef) => void;
  onSaveToLibrary: () => Promise<void> | void;
  onLoadFromLibrary: (entryId: string) => void;
  onImportCodeOrUrl: (input: string) => Promise<void>;
  onImportJsonFile: (file: File) => Promise<void>;
  onDownloadJson: () => void;
  onCopyTypeScript: () => Promise<void>;
  onCopyPlayLink: () => Promise<string>;
  onCopyEditorLink: () => Promise<string>;
  onCopyShareCode: () => Promise<string>;
  onBuildShareLinks: () => Promise<ShareLinksBundle>;
  onCaptureThumbnail: () => string | undefined;
  onToggleWonderPreview?: (enabled: boolean) => void;
  onToggleDirectEdit3d?: (enabled: boolean) => void;
  onQualityChange?: (tier: QualityTier) => void;
  onToggleRulers?: (visible: boolean) => void;
  onSaveCustomPrefab?: (refs: Array<{ kind: string; index: number }>) => void;
  onLayoutChange?: (patch: { splitRatio?: number; leftCollapsed?: boolean; rightCollapsed?: boolean; viewMode?: StudioViewMode }) => void;
  onCameraPresetChange?: (presetId: CameraPresetId) => void;
  onExportShareCardPng?: (opts?: { use3dShot?: boolean }) => Promise<void> | void;
  onUnlockWithCreatorKey?: (rawKey: string) => boolean;
  onPlayLockedPhase?: () => Promise<void> | void;
  onBuildOwnPhase?: () => void;
  onOpenInMainGame?: () => Promise<void> | void;
  onUiClick?: () => void;
  onToggleMute?: () => boolean;
  isMuted?: () => boolean;
  onEntityAudioCue?: (cue: 'place' | 'erase' | 'undo' | 'redo' | 'assist' | 'prefab') => void;
  isCurrentStageVerified?: () => boolean;
  getClearCheckStatus?: () => ClearCheckStatus;
  onStartClearCheckSegment?: (segmentId: string) => void;
  getActiveWorkshopFileId?: () => string | null;
  onPublishStageToWorkshop?: (opts: {
    description: string;
    visibility: 'public' | 'friends' | 'private';
  }) => Promise<SteamWorkshopPublishResult>;
  onPublishPackToWorkshop?: (pack: CoursePack) => Promise<SteamWorkshopPublishResult>;
  onLoadWorkshopItem?: (item: SteamWorkshopItemSummary, mode: 'play' | 'remix') => Promise<void>;
  onPlayCoursePack?: (pack: CoursePack) => void;
  onPackRunnerAction?: (action: 'next' | 'retry' | 'exit') => void;
  onNewBlankStage?: () => void;
  onStartEndlessWorkshop?: () => void;
  onEndlessAction?: (action: EndlessOverlayAction) => void;
  onInviteFriendLobby?: () => Promise<void>;
  onOpenSteamOverlay?: (target: SteamOverlayTarget, arg?: string) => void;
}

export type StudioModalKind = 'library' | 'share' | 'validator' | 'shortcuts' | 'palette' | null;

export const DRAWER_BREAKPOINT_PX = 1120;
export const COMPACT_DRAWER_BREAKPOINT_PX = 1024;
export const STACKED_SPLIT_BREAKPOINT_PX = 768;

export interface DrawerState {
  leftCollapsed: boolean;
  rightCollapsed: boolean;
}

/**
 * Determine initial rail collapse state: auto-collapse both rails below 1024px,
 * while preserving open split defaults on desktop/landscape tablets (>= 1024px).
 */
export function computeInitialDrawerState(viewportWidth: number): DrawerState {
  const collapse = Number.isFinite(viewportWidth) && viewportWidth < COMPACT_DRAWER_BREAKPOINT_PX;
  return { leftCollapsed: collapse, rightCollapsed: collapse };
}

/**
 * Resolve next drawer state & backdrop scrim visibility on toggle or dismiss.
 * Below 1024px, opening one drawer automatically closes the opposite drawer
 * so left & right slide-overs never collide on compact viewports.
 */
export function resolveNextDrawerState(
  current: DrawerState,
  target: 'left' | 'right' | 'close',
  viewportWidth: number,
): DrawerState & { showScrim: boolean } {
  let leftCollapsed = current.leftCollapsed;
  let rightCollapsed = current.rightCollapsed;
  const isSlideOver = Number.isFinite(viewportWidth) && viewportWidth < DRAWER_BREAKPOINT_PX;
  const singleDrawerOnly = Number.isFinite(viewportWidth) && viewportWidth < COMPACT_DRAWER_BREAKPOINT_PX;

  if (target === 'close') {
    leftCollapsed = true;
    rightCollapsed = true;
  } else if (target === 'left') {
    leftCollapsed = !leftCollapsed;
    if (!leftCollapsed && singleDrawerOnly) {
      rightCollapsed = true;
    }
  } else if (target === 'right') {
    rightCollapsed = !rightCollapsed;
    if (!rightCollapsed && singleDrawerOnly) {
      leftCollapsed = true;
    }
  }

  return {
    leftCollapsed,
    rightCollapsed,
    showScrim: isSlideOver && (!leftCollapsed || !rightCollapsed),
  };
}

const CATEGORY_ORDER: readonly { id: EntityCategory; label: string }[] = [
  { id: 'rules', label: 'World & Markers' },
  { id: 'terrain', label: 'Terrain & Climbables' },
  { id: 'enemies', label: 'Enemies' },
  { id: 'hazards', label: 'Hazards & Traps' },
  { id: 'collectibles', label: 'Coins & Stars' },
  { id: 'whimsy', label: 'Whimsy Magic' },
];

const LAYER_LABELS: Record<LayerId, string> = {
  terrain: 'Terrain & Markers',
  platforms: 'Bridges & Floats',
  rails_climb: 'Rails & Climbables',
  enemies: 'Enemies',
  hazards: 'Hazards',
  collectibles: 'Coins & Stars',
  whimsy: 'Whimsy Magic',
  physics_arcs: 'Jump & Bounce Arcs',
  validation: 'Validator Overlay',
  ghost_trail: 'Playtest Ghost Trail',
  death_heatmap: 'Playtest Death Heatmap',
};

const TOOL_SPECS: readonly { id: ToolMode; label: string; hotkey: string; icon: string }[] = [
  { id: 'select', label: 'Select', hotkey: '1', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 3l14 9-6.5 1.8L9 20.5z"/></svg>' },
  { id: 'place', label: 'Place', hotkey: '2', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>' },
  { id: 'paint', label: 'Paint', hotkey: '3', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18.5 3.5a2.1 2.1 0 0 1 3 3L11 17l-4 1 1-4z"/><path d="M4 20c2 0 3-1 3-3"/></svg>' },
  { id: 'coin_arc', label: 'Coin Arc', hotkey: '4', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 17 Q12 4 20 17" stroke-dasharray="3 2"/><circle cx="6" cy="14" r="1.5" fill="currentColor"/><circle cx="12" cy="8.5" r="1.5" fill="currentColor"/><circle cx="18" cy="14" r="1.5" fill="currentColor"/></svg>' },
  { id: 'erase', label: 'Erase', hotkey: '6', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 4l5 5-10 10H5l-2-2z"/><path d="M12 19h9"/></svg>' },
  { id: 'pan', label: 'Pan', hotkey: '7', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2v20M2 12h20M8 6l4-4 4 4M8 18l4 4 4-4M6 8l-4 4 4 4M18 8l4 4-4 4"/></svg>' },
  { id: 'play_cursor', label: 'Play Cursor', hotkey: '8', icon: '<svg viewBox="0 0 24 24" fill="currentColor"><polygon points="6,4 20,12 6,20"/></svg>' },
];

const CAMERA_PRESET_BUTTONS: readonly { id: CameraPresetId; label: string; title: string }[] = [
  { id: 'gameplay', label: 'Gameplay', title: 'Gameplay Camera Preset' },
  { id: 'hero_angle', label: 'Hero', title: 'Hero Angle Camera Preset' },
  { id: 'closeup', label: 'Close', title: 'Close-Up Camera Preset' },
  { id: 'wide', label: 'Wide', title: 'Wide Panoramic Camera Preset' },
];

function uiSvg(
  inner: string,
  size = 14,
  { fill = 'none', stroke = 'currentColor', strokeWidth = 2 }: { fill?: string; stroke?: string; strokeWidth?: number } = {},
): string {
  const strokeAttrs =
    stroke === 'none'
      ? ''
      : ` stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"`;
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="${fill}"${strokeAttrs} aria-hidden="true">${inner}</svg>`;
}

const UI_ICONS = {
  chevronLeft: uiSvg('<path d="M15 18l-6-6 6-6"/>', 14, { strokeWidth: 2.2 }),
  chevronRight: uiSvg('<path d="M9 18l6-6-6-6"/>', 14, { strokeWidth: 2.2 }),
  chevronRightSm: uiSvg('<path d="M9 18l6-6-6-6"/>', 12, { strokeWidth: 2.4 }),
  chevronDownSm: uiSvg('<path d="M6 9l6 6 6-6"/>', 12, { strokeWidth: 2.4 }),
  arrowLeft: uiSvg('<path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/>', 13, { strokeWidth: 2.2 }),
  minus: uiSvg('<path d="M5 12h14"/>', 12, { strokeWidth: 2.4 }),
  plus: uiSvg('<path d="M12 5v14M5 12h14"/>', 12, { strokeWidth: 2.4 }),
  keyboard: uiSvg('<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8"/>', 13, { strokeWidth: 2 }),
  check: uiSvg('<path d="M20 6L9 17l-5-5"/>', 13, { strokeWidth: 2.4 }),
  checkSm: uiSvg('<path d="M20 6L9 17l-5-5"/>', 11, { strokeWidth: 2.6 }),
  checkCircle: uiSvg('<circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/>', 15, { strokeWidth: 2.2 }),
  warnTriangle: uiSvg('<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>', 13, { strokeWidth: 2.2 }),
  errorCircle: uiSvg('<circle cx="12" cy="12" r="9"/><path d="M15 9l-6 6M9 9l6 6"/>', 13, { strokeWidth: 2.2 }),
  closeX: uiSvg('<path d="M18 6L6 18M6 6l12 12"/>', 15, { strokeWidth: 2.2 }),
  starFilled: uiSvg('<polygon points="12,2.5 15.1,8.8 22,9.7 17,14.5 18.2,21.4 12,18.1 5.8,21.4 7,14.5 2,9.7 8.9,8.8"/>', 14, { fill: 'currentColor', strokeWidth: 1.8 }),
  starOutline: uiSvg('<polygon points="12,2.5 15.1,8.8 22,9.7 17,14.5 18.2,21.4 12,18.1 5.8,21.4 7,14.5 2,9.7 8.9,8.8"/>', 14, { fill: 'none', strokeWidth: 2 }),
  speakerOn: uiSvg('<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" stroke="currentColor"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/>', 15, { strokeWidth: 2 }),
  speakerMuted: uiSvg('<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" stroke="currentColor"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/>', 15, { strokeWidth: 2 }),
  infoCircle: uiSvg('<circle cx="12" cy="12" r="9"/><line x1="12" y1="10" x2="12" y2="16"/><line x1="12" y1="7" x2="12.01" y2="7"/>', 13, { strokeWidth: 2.2 }),
  ctxFocus: uiSvg('<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>', 14, { strokeWidth: 2 }),
  ctxDuplicate: uiSvg('<rect x="8" y="8" width="11" height="11" rx="2"/><path d="M5 16H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v1"/>', 14, { strokeWidth: 2 }),
  ctxCopy: uiSvg('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>', 14, { strokeWidth: 2 }),
  ctxCoinArc: uiSvg('<path d="M4 17 Q12 5 20 17" stroke-dasharray="3 2"/><circle cx="6" cy="14" r="1.5" fill="currentColor"/><circle cx="12" cy="9" r="1.5" fill="currentColor"/><circle cx="18" cy="14" r="1.5" fill="currentColor"/>', 14, { strokeWidth: 2 }),
  ctxSnapGround: uiSvg('<path d="M12 4v12M7 11l5 5 5-5"/><line x1="4" y1="20" x2="20" y2="20"/>', 14, { strokeWidth: 2 }),
  ctxWaterGap: uiSvg('<path d="M3 16c2-2 4-2 6 0s4 2 6 0 4-2 6 0"/><path d="M12 4v8M8 8l4 4 4-4"/>', 14, { strokeWidth: 2 }),
  ctxBridgePier: uiSvg('<line x1="6" y1="6" x2="6" y2="20"/><line x1="18" y1="6" x2="18" y2="20"/><path d="M4 8h16"/>', 14, { strokeWidth: 2 }),
  ctxPruneRails: uiSvg('<circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><line x1="8" y1="7.5" x2="20" y2="18"/><line x1="8" y1="16.5" x2="20" y2="6"/>', 14, { strokeWidth: 2 }),
  ctxMirror: uiSvg('<line x1="12" y1="3" x2="12" y2="21" stroke-dasharray="3 2"/><polygon points="9,7 4,12 9,17"/><polygon points="15,7 20,12 15,17"/>', 14, { strokeWidth: 2 }),
  ctxLock: uiSvg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>', 14, { strokeWidth: 2 }),
  lockLg: uiSvg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>', 24, { strokeWidth: 2.1 }),
  keySm: uiSvg('<circle cx="7.5" cy="15.5" r="4.5"/><path d="M21 2l-9.6 9.6"/><path d="M15.5 7.5l3 3L22 7l-3-3"/>', 14, { strokeWidth: 2 }),
  ctxUnlock: uiSvg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.6-1.5"/>', 14, { strokeWidth: 2 }),
  ctxPlay: uiSvg('<polygon points="6,4 20,12 6,20"/>', 14, { fill: 'currentColor', stroke: 'none' }),
  ctxDelete: uiSvg('<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/>', 14, { strokeWidth: 2 }),
  ctxPlace: uiSvg('<circle cx="12" cy="12" r="8"/><path d="M12 8v8M8 12h8"/>', 14, { strokeWidth: 2 }),
  ctxPaste: uiSvg('<path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/>', 14, { strokeWidth: 2 }),
  ctxPrefab: uiSvg('<polygon points="12 2 21 7 21 17 12 22 3 17 3 7"/><polyline points="3 7 12 12 21 7"/><line x1="12" y1="12" x2="12" y2="22"/>', 14, { strokeWidth: 2 }),
  ctxFit: uiSvg('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', 14, { strokeWidth: 2 }),
  arrowUp: uiSvg('<path d="M12 19V5"/><path d="M5 12l7-7 7 7"/>', 13, { strokeWidth: 2.2 }),
  arrowDown: uiSvg('<path d="M12 5v14"/><path d="M19 12l-7 7-7-7"/>', 13, { strokeWidth: 2.2 }),
  editBox: uiSvg('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>', 13, { strokeWidth: 2 }),
  sparkles: uiSvg('<path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9z"/><path d="M19 16l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>', 14, { strokeWidth: 2 }),
  external: uiSvg('<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>', 13, { strokeWidth: 2 }),
  download: uiSvg('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>', 13, { strokeWidth: 2 }),
  upload: uiSvg('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>', 13, { strokeWidth: 2 }),
  historyClock: uiSvg('<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/>', 14, { strokeWidth: 2 }),
} as const;

const ONBOARD_DISMISSED_KEY = 'smw_editor_onboard_dismissed_v1';

function readOnboardDismissed(): boolean {
  return loadRawStorage(ONBOARD_DISMISSED_KEY) === '1';
}

function writeOnboardDismissed(dismissed: boolean): void {
  if (dismissed) {
    saveRawStorage(ONBOARD_DISMISSED_KEY, '1');
  } else {
    removeStorageItem(ONBOARD_DISMISSED_KEY);
  }
}

function ensureStudioFontFace(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById('smw-studio-font-face')) return;
  const style = document.createElement('style');
  style.id = 'smw-studio-font-face';
  style.textContent = `@font-face {
  font-family: 'Fredoka';
  font-style: normal;
  font-weight: 400 700;
  font-stretch: 100%;
  font-display: swap;
  src: url('${assetUrl('fonts/fredoka-latin.woff2')}') format('woff2');
}`;
  document.head.appendChild(style);
}

export class StudioChrome {
  private readonly _root: HTMLElement;
  private readonly _store: EditorStore;
  private readonly _actions: StudioHostActions;

  private readonly _shell: HTMLElement;
  private readonly _splitContainer: HTMLElement;
  private readonly _canvas2dPane: HTMLElement;
  private readonly _canvas2dHost: HTMLElement;
  private readonly _splitHandle: HTMLElement;
  private readonly _viewport3dPane: HTMLElement;
  private readonly _viewport3dHost: HTMLElement;
  private readonly _minimapHost: HTMLElement;
  private readonly _leftRail: HTMLElement;
  private readonly _leftBody: HTMLElement;
  private readonly _rightRail: HTMLElement;
  private readonly _inspectorHost: HTMLElement;
  private readonly _drawerScrim: HTMLElement;
  private readonly _modalBackdrop: HTMLElement;
  private readonly _contextMenuEl: HTMLElement;
  private readonly _toastEl: HTMLElement;
  private readonly _playtestHudEl: HTMLElement;
  private _ptKeysEl!: HTMLElement;
  private _ptWcEl!: HTMLElement;
  private _ptCondEl!: HTMLElement;
  private _ptPSwitchEl!: HTMLElement;
  private _ptPSwitchLabelEl!: HTMLElement;
  private _ptPSwitchFillEl!: HTMLElement;
  private _ptLastHearts = -1;
  private _ptLastCoins = -1;
  private _ptLastTimeTenths = -1;
  private _ptLastBestKey = '';
  private _ptLastWonder: boolean | null = null;
  private _ptLastCleared: boolean | null = null;
  private _ptLastKeysKey = '';
  private _ptLastWcKey = '';
  private _ptLastCondKey = '';
  private _ptLastPSwKey = '';
  private _lastMutedBtnState: boolean | null = null;
  private _lastValidatorPillKey = '';
  private _lastLockUiKey = '';
  private _lastOutlineStructKey = '';
  private _outlineRowMap = new Map<string, HTMLButtonElement>();

  private readonly _minimap: CourseMinimap;
  private _inspector: PropertyInspector | null = null;

  private _viewMode: StudioViewMode = 'split';
  private _leftTab: 'assets' | 'prefabs' | 'outline' | 'layers' | 'stats' = 'assets';
  private _libraryTab: 'saved' | 'packs' | 'workshop' | 'starters' | 'world1' = 'saved';
  private _libraryWorldFilter = 0;
  private _workshopSort: SteamWorkshopSort = 'trending';
  private _workshopBiome = 'all';
  private _workshopKind: 'all' | 'stage' | 'course-pack' = 'all';
  private _workshopDifficulty = 'all';
  private _workshopSearch = '';
  private _workshopPage = 1;
  private _workshopItems: SteamWorkshopItemSummary[] = [];
  private _workshopHasMore = false;
  private _assetSearch = '';
  private _outlineSearch = '';
  private _outlineCountEl: HTMLElement | null = null;
  private _outlineListEl: HTMLElement | null = null;
  private _draftPackId: string | null = null;
  private _draftPackName = '';
  private _draftPackSharedLives = 3;
  private _draftPackScorePerLife = 1000;
  private _draftPackWorkshopFileId: string | null = null;
  private _draftPackStages: LevelData[] = [];
  private _radialWheelEl!: HTMLElement;
  private _radialSliceBtns: HTMLButtonElement[] = [];
  private _radialCenterLabelEl!: HTMLElement;
  private _radialCenterHintEl!: HTMLElement;
  private _radialActiveIdx = 0;
  private _radialGlyphs: ControllerGlyphSet | null = null;
  private _gamepadBarEl!: HTMLElement;
  private _packBannerEl!: HTMLElement;
  private _packOverlayEl!: HTMLElement;
  private _startHubEl!: HTMLElement;
  private _minimapToolsEl!: HTMLElement;
  private _packImportErrMsg = '';
  private _onboardStrip!: HTMLElement;
  private _collapsedCategories = new Set<EntityCategory>();
  private _leftCollapsed = false;
  private _rightCollapsed = false;
  private _wasCompactViewport = false;
  private _splitRatio = 0.5;
  private _splitting = false;
  private _motionSim = false;
  private _wonderPreview = false;
  private _rulersVisible = true;
  private _cameraPreset: CameraPresetId = 'gameplay';
  private _shareUse3dShot: boolean | null = null;
  private _historyPopoverOpen = false;
  private _playtestActive = false;
  private _fullscreenPlay = false;
  private _3dStatus: 'loading' | 'ready' | 'error' = 'loading';
  private _3dDetail = '';
  private _activeModal: StudioModalKind = null;
  private _modalTitleSeq = 0;
  private _lastFocusBeforeModal: HTMLElement | null = null;
  private _activeModalCloseBtn: HTMLButtonElement | null = null;
  private _toastTimer: ReturnType<typeof setTimeout> | null = null;
  private _pendingRafIds = new Set<number>();
  private _lastCamXPx = 240;
  private _lastLeftSig = '';
  private _lastKnownLocked = false;
  private _unsub: (() => void) | null = null;
  private _disposed = false;

  // Live topbar / overlay element refs
  private _nameInput!: HTMLInputElement;
  private _playBtn!: HTMLButtonElement;
  private _prevPlaytestActive: boolean | null = null;
  private _ptHeartsEl: HTMLElement | null = null;
  private _ptCoinsEl: HTMLElement | null = null;
  private _ptTimeEl: HTMLElement | null = null;
  private _ptBestEl: HTMLElement | null = null;
  private _ptWonderEl: HTMLElement | null = null;
  private _ptClearEl: HTMLElement | null = null;
  private _wonder3dStripBtn!: HTMLButtonElement;
  private _directEdit3dBtn!: HTMLButtonElement;
  private _directEdit3d = false;
  private _motionBtn!: HTMLButtonElement;
  private _undoBtn!: HTMLButtonElement;
  private _redoBtn!: HTMLButtonElement;
  private _historyBtn!: HTMLButtonElement;
  private _historyCountEl!: HTMLElement;
  private _historyPopover!: HTMLElement;
  private _gridSelect!: HTMLSelectElement;
  private _validatorBtn!: HTMLButtonElement;
  private _muteBtn!: HTMLButtonElement;
  private _localMuted = false;
  private _status3dPill!: HTMLElement;
  private _mood3dSelect!: HTMLSelectElement;
  private _quality3dSelect!: HTMLSelectElement;
  private _smartGuidesBtn!: HTMLButtonElement;
  private _rulersBtn!: HTMLButtonElement;
  private _templatesBtn!: HTMLButtonElement;
  private _saveBtn!: HTMLButtonElement;
  private _lockBanner!: HTMLElement;
  private _lockBannerTitle!: HTMLElement;
  private _lockBannerPlayBtn!: HTMLButtonElement;
  private _lockOverlay!: HTMLElement;
  private _lockAttributionEl!: HTMLElement;
  private _lockUnlockInput!: HTMLInputElement;
  private _lockUnlockErrEl!: HTMLElement;
  private _toggleLeftBtn!: HTMLButtonElement;
  private _toggleRightBtn!: HTMLButtonElement;
  private _leftCloseBtn!: HTMLButtonElement;
  private _rightCloseBtn!: HTMLButtonElement;
  private _viewButtons = new Map<StudioViewMode, HTMLButtonElement>();
  private _camPresetButtons = new Map<CameraPresetId, HTMLButtonElement>();
  private _leftTabButtons = new Map<string, HTMLButtonElement>();

  constructor(root: HTMLElement, store: EditorStore, actions: StudioHostActions) {
    ensureStudioFontFace();
    this._root = root;
    this._store = store;
    this._actions = actions;

    const initViewportW = this._getViewportWidth();
    const initialDrawers = computeInitialDrawerState(initViewportW);
    this._leftCollapsed = initialDrawers.leftCollapsed;
    this._rightCollapsed = initialDrawers.rightCollapsed;
    this._wasCompactViewport = initViewportW < COMPACT_DRAWER_BREAKPOINT_PX;

    this._shell = document.createElement('div');
    this._shell.className = 'smw-studio-shell';
    this._shell.setAttribute('data-testid', 'studio-shell');

    // 1. Top Bar + Dismissible Quick-Start Onboarding Strip + Creator-Protected Play-Only Banner
    this._minimapToolsEl = document.createElement('div');
    this._minimapToolsEl.className = 'smw-minimap-tools';
    const topBar = this._buildTopBar();
    this._onboardStrip = this._buildOnboardingStrip();
    this._lockBanner = this._buildCreatorLockBanner();
    this._shell.append(topBar, this._onboardStrip, this._lockBanner);

    // 2. Main Body (Left Rail + Center Stage + Right Rail + Slide-over Backdrop Scrim)
    const mainArea = document.createElement('div');
    mainArea.className = 'smw-studio-main';

    this._leftRail = document.createElement('aside');
    this._leftRail.id = 'smw-left-rail';
    this._leftRail.className = 'smw-rail smw-left-rail';
    this._leftRail.setAttribute('data-testid', 'left-rail');

    const leftHeader = document.createElement('div');
    leftHeader.className = 'smw-rail-tabs';
    for (const t of [
      { id: 'assets', label: 'Assets' },
      { id: 'prefabs', label: 'Prefabs' },
      { id: 'outline', label: 'Outline' },
      { id: 'layers', label: 'Layers' },
      { id: 'stats', label: 'Stats' },
    ] as const) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'smw-rail-tab';
      btn.textContent = t.label;
      btn.setAttribute('data-testid', `left-tab-${t.id}`);
      btn.addEventListener('click', () => {
        this._actions.onUiClick?.();
        this._leftTab = t.id;
        this._renderLeftRailBody();
        this._syncLeftTabs();
      });
      this._leftTabButtons.set(t.id, btn);
      leftHeader.appendChild(btn);
    }

    this._leftCloseBtn = document.createElement('button');
    this._leftCloseBtn.type = 'button';
    this._leftCloseBtn.className = 'smw-rail-collapse-btn';
    this._leftCloseBtn.title = 'Collapse Left Rail';
    this._leftCloseBtn.setAttribute('aria-label', 'Collapse Left Rail');
    this._leftCloseBtn.setAttribute('aria-controls', 'smw-left-rail');
    this._leftCloseBtn.innerHTML = UI_ICONS.chevronLeft;
    this._leftCloseBtn.addEventListener('click', () => {
      this._actions.onUiClick?.();
      this.toggleLeftDrawer();
    });
    leftHeader.appendChild(this._leftCloseBtn);

    this._leftBody = document.createElement('div');
    this._leftBody.className = 'smw-rail-body';
    this._leftRail.append(leftHeader, this._leftBody);

    // Center Stage Column
    const stageColumn = document.createElement('section');
    stageColumn.className = 'smw-stage-column';

    this._splitContainer = document.createElement('div');
    this._splitContainer.className = 'smw-split-stage';
    this._splitContainer.setAttribute('data-testid', 'split-stage');
    this._splitContainer.style.setProperty('--smw-split-pct', `${Math.round(this._splitRatio * 100)}%`);

    // 2D Pane
    this._canvas2dPane = document.createElement('div');
    this._canvas2dPane.className = 'smw-pane smw-pane-2d smw-2d-pane has-rulers';
    this._canvas2dHost = document.createElement('div');
    this._canvas2dHost.className = 'smw-canvas2d-host';
    this._canvas2dHost.setAttribute('data-testid', 'canvas2d-host');
    const strip2d = this._build2dOverlayStrip();
    this._lockOverlay = this._buildCreatorLockOverlay();
    this._canvas2dPane.append(this._canvas2dHost, strip2d, this._lockOverlay);

    // Split Resize Handle
    this._splitHandle = document.createElement('div');
    this._splitHandle.className = 'smw-split-handle';
    this._splitHandle.setAttribute('role', 'separator');
    this._splitHandle.setAttribute('aria-orientation', 'vertical');
    this._splitHandle.title = 'Drag to resize 2D / 3D split';
    this._splitHandle.addEventListener('pointerdown', this._onSplitPointerDown);

    // 3D Pane
    this._viewport3dPane = document.createElement('div');
    this._viewport3dPane.className = 'smw-pane smw-pane-3d smw-3d-pane';
    this._viewport3dHost = document.createElement('div');
    this._viewport3dHost.className = 'smw-viewport3d-host';
    this._viewport3dHost.setAttribute('data-testid', 'viewport3d-host');
    const strip3d = this._build3dOverlayStrip();
    const dock3d = this._build3dPresetDock();
    this._viewport3dPane.append(this._viewport3dHost, strip3d, dock3d);

    // Floating Playtest HUD inside stage
    this._playtestHudEl = this._buildPlaytestHud();

    this._splitContainer.append(
      this._canvas2dPane,
      this._splitHandle,
      this._viewport3dPane,
      this._playtestHudEl,
    );

    // Bottom Minimap Bar
    const minimapBar = document.createElement('div');
    minimapBar.className = 'smw-minimap-bar';
    this._minimapHost = document.createElement('div');
    this._minimapHost.className = 'smw-minimap-host';
    this._minimapHost.setAttribute('data-testid', 'minimap-host');
    minimapBar.appendChild(this._minimapHost);
    minimapBar.appendChild(this._minimapToolsEl);
    this._gamepadBarEl = document.createElement('div');
    this._gamepadBarEl.className = 'smw-gamepad-prompts hidden';
    this._gamepadBarEl.setAttribute('data-testid', 'gamepad-glyph-bar');
    minimapBar.appendChild(this._gamepadBarEl);

    stageColumn.append(this._splitContainer, minimapBar);

    // Right Inspector Rail
    this._rightRail = document.createElement('aside');
    this._rightRail.id = 'smw-right-rail';
    this._rightRail.className = 'smw-rail smw-right-rail';
    this._rightRail.setAttribute('data-testid', 'right-rail');

    const rightHeader = document.createElement('div');
    rightHeader.className = 'smw-right-rail-header';
    rightHeader.innerHTML = `<span class="smw-rail-heading">Inspector</span>`;
    this._rightCloseBtn = document.createElement('button');
    this._rightCloseBtn.type = 'button';
    this._rightCloseBtn.className = 'smw-rail-collapse-btn';
    this._rightCloseBtn.title = 'Collapse Inspector';
    this._rightCloseBtn.setAttribute('aria-label', 'Collapse Inspector');
    this._rightCloseBtn.setAttribute('aria-controls', 'smw-right-rail');
    this._rightCloseBtn.innerHTML = UI_ICONS.chevronRight;
    this._rightCloseBtn.addEventListener('click', () => {
      this._actions.onUiClick?.();
      this.toggleRightDrawer();
    });
    rightHeader.appendChild(this._rightCloseBtn);

    this._inspectorHost = document.createElement('div');
    this._inspectorHost.className = 'smw-inspector-host';
    this._inspectorHost.setAttribute('data-testid', 'inspector-host');
    this._rightRail.append(rightHeader, this._inspectorHost);

    this._drawerScrim = document.createElement('div');
    this._drawerScrim.className = 'smw-drawer-scrim hidden';
    this._drawerScrim.setAttribute('data-testid', 'drawer-scrim');
    this._drawerScrim.setAttribute('aria-hidden', 'true');
    this._drawerScrim.addEventListener('click', () => {
      this._actions.onUiClick?.();
      this.closeDrawers();
    });

    mainArea.append(this._leftRail, stageColumn, this._rightRail, this._drawerScrim);
    this._shell.appendChild(mainArea);

    // 3. Modals, Context Menu & Toast
    this._modalBackdrop = document.createElement('div');
    this._modalBackdrop.className = 'smw-modal-backdrop hidden';
    this._modalBackdrop.addEventListener('click', (e) => {
      if (e.target === this._modalBackdrop) this.openModal(null);
    });

    this._contextMenuEl = document.createElement('div');
    this._contextMenuEl.className = 'smw-context-menu hidden';
    this._contextMenuEl.setAttribute('role', 'menu');
    this._contextMenuEl.setAttribute('aria-label', 'Blueprint Context Menu');

    this._historyPopover = document.createElement('div');
    this._historyPopover.id = 'smw-history-popover';
    this._historyPopover.className = 'smw-history-popover hidden';
    this._historyPopover.setAttribute('data-testid', 'history-timeline-popover');
    this._historyPopover.setAttribute('role', 'dialog');
    this._historyPopover.setAttribute('aria-label', 'History Timeline');

    this._toastEl = document.createElement('div');
    this._toastEl.className = 'smw-toast hidden';
    this._toastEl.setAttribute('data-testid', 'studio-toast');

    this._radialWheelEl = this._buildRadialWheelOverlay();
    this._packBannerEl = document.createElement('div');
    this._packBannerEl.className = 'smw-pack-runner-banner hidden';
    this._packBannerEl.setAttribute('data-testid', 'pack-runner-banner');
    this._packOverlayEl = document.createElement('div');
    this._packOverlayEl.className = 'smw-pack-runner-overlay hidden';
    this._packOverlayEl.setAttribute('data-testid', 'pack-runner-overlay');
    this._startHubEl = this._buildStartHubOverlay();

    this._shell.append(
      this._modalBackdrop,
      this._contextMenuEl,
      this._historyPopover,
      this._radialWheelEl,
      this._packBannerEl,
      this._packOverlayEl,
      this._startHubEl,
      this._toastEl,
    );
    this._root.appendChild(this._shell);

    // Mount Minimap & Inspector
    this._minimap = new CourseMinimap(this._minimapHost, this._store, {
      onPanToX: (x) => {
        this._lastCamXPx = x;
        this._actions.onPanToX(x);
      },
      onUiClick: this._actions.onUiClick,
    });

    void import('./inspector').then(({ PropertyInspector: InspectorCtor }) => {
      if (this._disposed) return;
      this._inspector = new InspectorCtor(this._inspectorHost, this._store, {
        onFocusEntity: (ref) => this._actions.onFocusEntity(ref),
        onPlayFromCursor: (x, y) => this._actions.onStartPlaytest({ x, y }),
        onUiClick: this._actions.onUiClick,
        onEntityAudioCue: this._actions.onEntityAudioCue,
        onToast: (msg, variant) => this.setSavedToast(msg, variant),
        onSaveCustomPrefab: (refs) => this._actions.onSaveCustomPrefab?.(refs),
      });
    });

    window.addEventListener('pointermove', this._onSplitPointerMove);
    window.addEventListener('pointerup', this._onSplitPointerUp);
    window.addEventListener('pointerdown', this._onGlobalPointerDown);
    window.addEventListener('keydown', this._onGlobalKeyDown, true);
    window.addEventListener('resize', this._onWindowResize);

    this._unsub = this._store.subscribe(() => {
      if (!this._disposed) this._syncFromStore();
    });

    this._syncLeftTabs();
    this._renderLeftRailBody();
    this._syncSplitOrientation();
    this._syncRailVisibility();
    this.setRulersVisible(this._rulersVisible);
    this.setViewMode(this._viewMode);
    this._syncFromStore();
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  getSlots(): {
    canvas2dHost: HTMLElement;
    viewport3dHost: HTMLElement;
    minimapHost: HTMLElement;
    splitContainer: HTMLElement;
  } {
    return {
      canvas2dHost: this._canvas2dHost,
      viewport3dHost: this._viewport3dHost,
      minimapHost: this._minimapHost,
      splitContainer: this._splitContainer,
    };
  }

  setViewMode(mode: StudioViewMode): void {
    this._viewMode = mode;
    this._splitContainer.dataset.viewMode = mode;
    this._canvas2dPane.classList.toggle('hidden', mode === '3d');
    this._viewport3dPane.classList.toggle('hidden', mode === '2d');
    this._splitHandle.classList.toggle('hidden', mode !== 'split');
    this._viewButtons.forEach((btn, k) => {
      const active = k === mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    this._scheduleWindowResize();
  }

  getViewMode(): StudioViewMode {
    return this._viewMode;
  }

  setPlaytestState(active: boolean, stats?: PlaytestStats): void {
    this._playtestActive = active;
    if (this._prevPlaytestActive !== active) {
      this._prevPlaytestActive = active;
      this._splitContainer.classList.toggle('is-playing', active);
      this._viewport3dPane.classList.toggle('is-playing', active);
      this._playBtn.classList.toggle('is-playing', active);
      this._playBtn.setAttribute('aria-pressed', String(active));
      this._playBtn.setAttribute('aria-label', active ? 'Stop Playtest' : 'Playtest Stage');
      this._playBtn.innerHTML = active
        ? `<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg><span>STOP</span>`
        : `<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><polygon points="6,4 20,12 6,20"/></svg><span>PLAY</span>`;
      this._playtestHudEl.classList.toggle('hidden', !active);
      this._syncLockUi();
    }

    if (active && stats) {
      if (this._ptHeartsEl && stats.hearts !== this._ptLastHearts) {
        this._ptLastHearts = stats.hearts;
        this._ptHeartsEl.textContent = String(stats.hearts);
      }
      if (this._ptCoinsEl && stats.coins !== this._ptLastCoins) {
        this._ptLastCoins = stats.coins;
        this._ptCoinsEl.textContent = String(stats.coins);
      }
      const timeTenths = Math.max(0, Math.floor((Number.isFinite(stats.timeSec) ? stats.timeSec : 0) * 10 + 1e-6));
      if (this._ptTimeEl && timeTenths !== this._ptLastTimeTenths) {
        this._ptLastTimeTenths = timeTenths;
        this._ptTimeEl.textContent = `${(timeTenths / 10).toFixed(1)}s`;
      }
      if (this._ptBestEl) {
        const best = stats.bestClearTimeSec;
        const hasBest = typeof best === 'number' && Number.isFinite(best) && best >= 0;
        const bestKey = hasBest ? best.toFixed(1) : '--';
        if (bestKey !== this._ptLastBestKey) {
          this._ptLastBestKey = bestKey;
          this._ptBestEl.textContent = hasBest ? `Best: ${bestKey}s` : 'Best: --';
          this._ptBestEl.classList.toggle('has-best', hasBest);
        }
      }
      const wonderNow = Boolean(stats.wonder);
      if (this._ptWonderEl && wonderNow !== this._ptLastWonder) {
        this._ptLastWonder = wonderNow;
        this._ptWonderEl.classList.toggle('hidden', !wonderNow);
      }
      const clearedNow = Boolean(stats.cleared);
      if (this._ptClearEl && clearedNow !== this._ptLastCleared) {
        this._ptLastCleared = clearedNow;
        this._ptClearEl.classList.toggle('hidden', !clearedNow);
      }
      const keysEl = this._ptKeysEl;
      if (keysEl) {
        const totK = stats.totalKeys ?? 0;
        const gotK = stats.keysCollected ?? 0;
        const keysKey = `${gotK}/${totK}`;
        if (keysKey !== this._ptLastKeysKey) {
          this._ptLastKeysKey = keysKey;
          keysEl.classList.toggle('hidden', totK <= 0);
          if (totK > 0) {
            keysEl.textContent = `KEY ${gotK}/${totK}`;
            keysEl.classList.toggle('is-met', gotK >= totK);
          }
        }
      }
      const wcEl = this._ptWcEl;
      if (wcEl) {
        const totW = stats.totalWonderCoins ?? 0;
        const gotW = stats.wonderCoinsCollected ?? 0;
        const wcKey = `${gotW}/${totW}`;
        if (wcKey !== this._ptLastWcKey) {
          this._ptLastWcKey = wcKey;
          wcEl.classList.toggle('hidden', totW <= 0);
          if (totW > 0) {
            wcEl.textContent = `WC ${gotW}/${totW}`;
            wcEl.classList.toggle('is-met', gotW >= totW);
          }
        }
      }
      const condEl = this._ptCondEl;
      if (condEl) {
        const lbl = stats.clearConditionLabel ?? '';
        const met = Boolean(stats.clearConditionMet);
        const condKey = `${lbl}|${met ? 1 : 0}`;
        if (condKey !== this._ptLastCondKey) {
          this._ptLastCondKey = condKey;
          condEl.classList.toggle('hidden', !lbl);
          if (lbl) {
            condEl.textContent = lbl;
            condEl.classList.toggle('is-met', met);
          }
        }
      }
      const pSwEl = this._ptPSwitchEl;
      if (pSwEl) {
        const rem = stats.pSwitchRemainingSec ?? 0;
        const remTenths = rem > 0 ? Math.max(1, Math.round(rem * 10)) : 0;
        const dur = Math.max(0.1, stats.pSwitchDurationSec ?? 8);
        const pSwKey = remTenths > 0 ? `${remTenths}/${dur.toFixed(1)}` : '0';
        if (pSwKey !== this._ptLastPSwKey) {
          this._ptLastPSwKey = pSwKey;
          pSwEl.classList.toggle('hidden', remTenths <= 0);
          if (remTenths > 0) {
            const pct = Math.max(0, Math.min(100, (rem / dur) * 100));
            if (this._ptPSwitchLabelEl) this._ptPSwitchLabelEl.textContent = `P ${(remTenths / 10).toFixed(1)}s`;
            if (this._ptPSwitchFillEl) this._ptPSwitchFillEl.style.width = `${pct.toFixed(1)}%`;
            pSwEl.classList.toggle('is-urgent', rem <= 2.0);
          }
        }
      }
    } else if (!active) {
      this._ptLastHearts = -1;
      this._ptLastCoins = -1;
      this._ptLastTimeTenths = -1;
      this._ptLastBestKey = '';
      this._ptLastWonder = null;
      this._ptLastCleared = null;
      this._ptLastKeysKey = '';
      this._ptLastWcKey = '';
      this._ptLastCondKey = '';
      this._ptLastPSwKey = '';
      this._ptKeysEl?.classList.add('hidden');
      this._ptWcEl?.classList.add('hidden');
      this._ptCondEl?.classList.add('hidden');
      this._ptPSwitchEl?.classList.add('hidden');
      if (this._ptBestEl) {
        this._ptBestEl.textContent = 'Best: --';
        this._ptBestEl.classList.remove('has-best');
      }
      if (this._fullscreenPlay) {
        this.setFullscreenPlay(false);
      }
    }
  }

  setFullscreenPlay(active: boolean): void {
    this._fullscreenPlay = active;
    this._shell.classList.toggle('smw-fullscreen-play', active);
    const fsBtn = this._playtestHudEl.querySelector<HTMLButtonElement>('[data-testid="btn-fullscreen-play"]');
    if (fsBtn) {
      fsBtn.setAttribute('aria-pressed', String(active));
      fsBtn.textContent = active ? 'Exit Full (F11)' : 'Fullscreen (F11)';
    }
    this._scheduleWindowResize();
  }

  isFullscreenPlay(): boolean {
    return this._fullscreenPlay;
  }

  getActiveModal(): StudioModalKind {
    return this._activeModal;
  }

  setMotionSim(active: boolean): void {
    this._motionSim = active;
    this._motionBtn.classList.toggle('active', active);
    this._motionBtn.setAttribute('aria-pressed', String(active));
  }

  setWonderPreview(active: boolean): void {
    this._wonderPreview = active;
    this._wonder3dStripBtn.classList.toggle('active', active);
    this._wonder3dStripBtn.setAttribute('aria-pressed', String(active));
  }

  setQuality(tier: QualityTier): void {
    if (this._quality3dSelect && this._quality3dSelect.value !== tier) {
      this._quality3dSelect.value = tier;
    }
  }

  setSplitRatio(ratio: number): void {
    const clamped = Math.max(0.22, Math.min(0.78, ratio));
    this._splitRatio = clamped;
    this._splitContainer?.style.setProperty('--smw-split-pct', `${(clamped * 100).toFixed(2)}%`);
  }

  setDrawerState(leftCollapsed: boolean, rightCollapsed: boolean): void {
    this._leftCollapsed = leftCollapsed;
    this._rightCollapsed = rightCollapsed;
    this._syncRailVisibility();
  }

  setDirectEdit3d(enabled: boolean): void {
    this._directEdit3d = Boolean(enabled);
    if (this._directEdit3dBtn) {
      this._directEdit3dBtn.classList.toggle('active', this._directEdit3d);
      this._directEdit3dBtn.setAttribute('aria-pressed', String(this._directEdit3d));
    }
  }

  setRulersVisible(visible: boolean): void {
    this._rulersVisible = Boolean(visible);
    if (this._canvas2dPane) {
      this._canvas2dPane.classList.toggle('has-rulers', this._rulersVisible);
    }
    if (this._rulersBtn) {
      this._rulersBtn.classList.toggle('active', this._rulersVisible);
      this._rulersBtn.setAttribute('aria-pressed', String(this._rulersVisible));
    }
  }

  isRulersVisible(): boolean {
    return this._rulersVisible;
  }

  setCameraPreset(presetId: CameraPresetId): void {
    this._cameraPreset = presetId;
    this._camPresetButtons.forEach((btn, id) => {
      const active = id === presetId;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  getCameraPreset(): CameraPresetId {
    return this._cameraPreset;
  }

  syncMuteState(muted?: boolean): void {
    if (typeof muted === 'boolean') {
      this._localMuted = muted;
    }
    this._syncMuteButton();
  }

  private _syncMuteButton(): void {
    if (!this._muteBtn) return;
    const muted = this._actions.isMuted ? this._actions.isMuted() : this._localMuted;
    if (muted === this._lastMutedBtnState) return;
    this._lastMutedBtnState = muted;
    this._muteBtn.classList.toggle('is-muted', muted);
    this._muteBtn.setAttribute('aria-pressed', String(muted));
    this._muteBtn.title = muted ? 'Unmute Studio Audio' : 'Mute Studio Audio';
    this._muteBtn.setAttribute('aria-label', muted ? 'Unmute Studio Audio' : 'Mute Studio Audio');
    this._muteBtn.innerHTML = muted ? UI_ICONS.speakerMuted : UI_ICONS.speakerOn;
  }

  set3dStatus(status: 'loading' | 'ready' | 'error', detail?: string): void {
    this._3dStatus = status;
    this._3dDetail = detail ?? '';
    this._status3dPill.dataset.status = status;
    if (status === 'loading') {
      this._status3dPill.textContent = detail || 'Loading 3D...';
    } else if (status === 'ready') {
      this._status3dPill.textContent = detail || '3D Ready';
    } else {
      this._status3dPill.textContent = detail || '3D Unavailable';
    }
    this._status3dPill.title =
      this._3dDetail || (status === 'ready' ? '3D Diorama Ready' : this._status3dPill.textContent);
  }

  setSavedToast(msg: string, variant: 'default' | 'ok' | 'warn' = 'default'): void {
    if (this._toastTimer !== null) {
      clearTimeout(this._toastTimer);
      this._toastTimer = null;
    }
    this._toastEl.textContent = msg;
    this._toastEl.dataset.variant = variant;
    this._toastEl.classList.remove('hidden');
    this._toastTimer = setTimeout(() => {
      this._toastTimer = null;
      if (this._disposed) return;
      this._toastEl.classList.add('hidden');
    }, 3200);
  }

  openModal(which: StudioModalKind): void {
    const wasClosed = this._activeModal === null;
    if (wasClosed && which !== null && typeof document !== 'undefined') {
      const active = document.activeElement as HTMLElement | null;
      const bodyEl = document.body;
      const docEl = document.documentElement;
      this._lastFocusBeforeModal =
        active && active !== bodyEl && active !== docEl ? active : null;
    }

    this._activeModal = which;
    this.closeContextMenu();
    this._closeHistoryPopover();
    if (!which) {
      this._activeModalCloseBtn = null;
      this._modalBackdrop.classList.add('hidden');
      this._modalBackdrop.innerHTML = '';
      const prev = this._lastFocusBeforeModal;
      this._lastFocusBeforeModal = null;
      if (prev && typeof prev.focus === 'function') {
        const stillAttached =
          typeof document !== 'undefined' && document.body ? document.body.contains(prev) : true;
        if (stillAttached) {
          prev.focus();
        }
      }
      return;
    }

    this._modalBackdrop.classList.remove('hidden');
    this._modalBackdrop.innerHTML = '';

    if (which === 'library') this._renderLibraryModal();
    else if (which === 'share') void this._renderShareModal();
    else if (which === 'validator') this._renderValidatorModal();
    else if (which === 'palette') this._renderPaletteModal();
    else if (which === 'shortcuts') this._renderShortcutsModal();
  }

  closeContextMenu(): void {
    this._contextMenuEl.classList.add('hidden');
    this._contextMenuEl.innerHTML = '';
  }

  openContextMenu(
    clientX: number,
    clientY: number,
    worldX: number,
    worldY: number,
    ref: EntityRef | null,
  ): void {
    this._closeHistoryPopover();
    this._contextMenuEl.innerHTML = '';

    const addItem = (
      label: string,
      iconSvg: string,
      onClick: () => void,
      opts: { danger?: boolean; disabled?: boolean; testId?: string } = {},
    ) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('role', 'menuitem');
      btn.className = `smw-ctx-item${opts.danger ? ' danger' : ''}`;
      btn.innerHTML = `<span class="smw-ctx-icon">${iconSvg}</span><span class="smw-ctx-label">${escapeHtml(label)}</span>`;
      btn.disabled = Boolean(opts.disabled);
      if (opts.testId) btn.setAttribute('data-testid', opts.testId);
      btn.addEventListener('click', () => {
        this.closeContextMenu();
        onClick();
      });
      this._contextMenuEl.appendChild(btn);
    };

    const addDivider = () => {
      const hr = document.createElement('div');
      hr.className = 'smw-ctx-divider';
      this._contextMenuEl.appendChild(hr);
    };

    const cueOrClick = (cue: 'place' | 'erase' | 'undo' | 'redo' | 'assist' | 'prefab') => {
      if (this._actions.onEntityAudioCue) this._actions.onEntityAudioCue(cue);
      else this._actions.onUiClick?.();
    };

    if (ref) {
      const spec = ENTITY_CATALOG[ref.kind];
      const inMulti =
        this._store.selection.length > 1 &&
        this._store.selection.some((s) => s.kind === ref.kind && s.index === ref.index);
      const activeRefs = inMulti ? this._store.selection : [ref];
      const layer = getEntityLayer(ref.kind);
      const creatorLocked = this._store.isCreatorLocked;
      const isLocked = creatorLocked || this._store.layerLocked[layer];

      const hdr = document.createElement('div');
      hdr.className = 'smw-ctx-header';
      const displayLabel = resolveBiomeEntityLabel(
        ref.kind,
        spec.label,
        resolveLevelBiomeId(this._store.level),
        resolveLevelFluidKind(this._store.level),
      );
      hdr.textContent = inMulti
        ? `${activeRefs.length} Selected · ${displayLabel}`
        : spec.singleton
          ? displayLabel
          : `${displayLabel} #${ref.index + 1}`;
      this._contextMenuEl.appendChild(hdr);

      addItem(
        'Select & Focus',
        UI_ICONS.ctxFocus,
        () => {
          this._actions.onUiClick?.();
          this._store.setSelection([ref]);
          this._actions.onFocusEntity(ref);
        },
        { testId: 'ctx-focus' },
      );

      addItem(
        inMulti ? `Duplicate Selection (${activeRefs.length})` : 'Duplicate (+24px)',
        UI_ICONS.ctxDuplicate,
        () => {
          if (!inMulti) this._store.setSelection([ref]);
          if (this._store.duplicateSelection(24).length > 0) cueOrClick('place');
          else this._actions.onUiClick?.();
        },
        { disabled: creatorLocked || (!inMulti && Boolean(spec.singleton)), testId: 'ctx-duplicate' },
      );

      addItem(
        'Copy',
        UI_ICONS.ctxCopy,
        () => {
          this._actions.onUiClick?.();
          if (!inMulti) this._store.setSelection([ref]);
          const n = this._store.copySelection();
          this.setSavedToast(n > 1 ? `Copied ${n} items` : `Copied ${spec.label}`, 'ok');
        },
        { disabled: creatorLocked, testId: 'ctx-copy' },
      );

      const hasAssist =
        activeRefs.some((r) => supportsCoinArc(r.kind)) ||
        canSnapEntityToGround(ref.kind) ||
        ref.kind === 'fish' ||
        ref.kind === 'faster_fish' ||
        ref.kind === 'blue_flame' ||
        ref.kind === 'fire_flame' ||
        ref.kind === 'bridge' ||
        ref.kind === 'rail';

      if (hasAssist) {
        addDivider();
      }

      if (activeRefs.some((r) => supportsCoinArc(r.kind))) {
        addItem(
          'Auto-Coin Arc Above',
          UI_ICONS.ctxCoinArc,
          () => {
            if (!inMulti) this._store.setSelection([ref]);
            const added = this._store.generateCoinArcForSelection();
            if (added > 0) {
              cueOrClick('assist');
              this.setSavedToast(`Added ${added} coin(s) in parabolic arc`, 'ok');
            } else {
              this._actions.onUiClick?.();
              this.setSavedToast('Coins already present along selection arc', 'default');
            }
          },
          { disabled: creatorLocked, testId: 'ctx-coin-arc' },
        );
      }

      if (canSnapEntityToGround(ref.kind)) {
        addItem(
          'Snap to Ground',
          UI_ICONS.ctxSnapGround,
          () => {
            if (this._store.snapEntityToGround(ref)) {
              cueOrClick('assist');
              this.setSavedToast(`Snapped ${spec.label} to ground`, 'ok');
            } else {
              this._actions.onUiClick?.();
            }
          },
          { disabled: isLocked, testId: 'ctx-snap-ground' },
        );
      }

      if (
        ref.kind === 'fish' ||
        ref.kind === 'faster_fish' ||
        ref.kind === 'blue_flame' ||
        ref.kind === 'fire_flame'
      ) {
        addItem(
          'Snap to Nearest Water Gap',
          UI_ICONS.ctxWaterGap,
          () => {
            if (this._store.snapEntityToNearestGap(ref)) {
              cueOrClick('assist');
              this.setSavedToast(`Aligned ${spec.label} to nearest water gap`, 'ok');
            } else {
              this._actions.onUiClick?.();
              this.setSavedToast('No water gaps in course yet', 'warn');
            }
          },
          { disabled: isLocked, testId: 'ctx-snap-water-gap' },
        );
      }

      if (ref.kind === 'bridge') {
        addItem(
          'Add Twin Piers',
          UI_ICONS.ctxBridgePier,
          () => {
            const added = this._store.addTwinPiersForBridge(ref);
            cueOrClick('assist');
            this.setSavedToast(
              added > 0 ? `Added ${added} bridge support(s)` : 'Bridge piers already aligned',
              'ok',
            );
          },
          { disabled: creatorLocked, testId: 'ctx-add-twin-piers' },
        );
      }

      if (ref.kind === 'rail') {
        addItem(
          'Prune Unused Rails',
          UI_ICONS.ctxPruneRails,
          () => {
            const pruned = this._store.pruneUnusedRails();
            if (pruned > 0) {
              cueOrClick('assist');
              this.setSavedToast(`Pruned ${pruned} unused rail(s)`, 'ok');
            } else {
              this._actions.onUiClick?.();
              this.setSavedToast('All rails are currently in use', 'default');
            }
          },
          { disabled: creatorLocked, testId: 'ctx-prune-rails' },
        );
      }

      addDivider();

      addItem(
        'Mirror Selection',
        UI_ICONS.ctxMirror,
        () => {
          if (!inMulti) this._store.setSelection([ref]);
          this._store.mirrorSelectionHoriz();
          cueOrClick('assist');
        },
        { disabled: isLocked, testId: 'ctx-mirror' },
      );

      addItem(
        `${this._store.layerLocked[layer] ? 'Unlock' : 'Lock'} ${LAYER_LABELS[layer]}`,
        this._store.layerLocked[layer] ? UI_ICONS.ctxUnlock : UI_ICONS.ctxLock,
        () => {
          this._actions.onUiClick?.();
          this._store.setLayerLocked(layer, !this._store.layerLocked[layer]);
          this.setSavedToast(
            `${!this._store.layerLocked[layer] ? 'Unlocked' : 'Locked'} ${LAYER_LABELS[layer]}`,
            'default',
          );
        },
        { disabled: creatorLocked, testId: 'ctx-toggle-layer-lock' },
      );

      addItem(
        'Playtest From Here',
        UI_ICONS.ctxPlay,
        () => {
          this._actions.onUiClick?.();
          this._actions.onStartPlaytest({
            x: Math.max(0, Math.round(worldX)),
            y: Math.min(FLOOR_Y, Math.round(worldY)),
          });
        },
        { testId: 'ctx-play-here' },
      );

      addDivider();

      addItem(
        'Delete',
        UI_ICONS.ctxDelete,
        () => {
          if (!inMulti) this._store.setSelection([ref]);
          if (this._store.deleteSelection() > 0) cueOrClick('erase');
          else this._actions.onUiClick?.();
        },
        {
          danger: true,
          disabled: creatorLocked || (!inMulti && ref.kind === 'player_start'),
          testId: 'ctx-delete',
        },
      );
    } else {
      const creatorLocked = this._store.isCreatorLocked;
      const brushSpec = ENTITY_CATALOG[this._store.activeBrushKind];
      addItem(
        `Place ${brushSpec.label} Here`,
        UI_ICONS.ctxPlace,
        () => {
          this._store.addEntity(this._store.activeBrushKind, worldX, worldY);
          cueOrClick('place');
        },
        { disabled: creatorLocked, testId: 'ctx-place-here' },
      );
      if (this._store.clipboard.length > 0) {
        addItem(
          `Paste (${this._store.clipboard.length}) Here`,
          UI_ICONS.ctxPaste,
          () => {
            if (this._store.pasteAt(worldX, worldY).length > 0) cueOrClick('place');
            else this._actions.onUiClick?.();
          },
          { disabled: creatorLocked, testId: 'ctx-paste-here' },
        );
      }
      addItem(
        'Playtest From Here',
        UI_ICONS.ctxPlay,
        () => {
          this._actions.onUiClick?.();
          this._actions.onStartPlaytest({
            x: Math.max(0, Math.round(worldX)),
            y: Math.min(FLOOR_Y, Math.round(worldY)),
          });
        },
        { testId: 'ctx-play-here' },
      );
      addDivider();
      const prefab =
        ARCHITECTURAL_PREFABS.find((p) => p.id === this._store.activePrefabId) ?? ARCHITECTURAL_PREFABS[0];
      addItem(
        `Stamp Prefab: ${prefab.name}`,
        UI_ICONS.ctxPrefab,
        () => {
          this._store.stampPrefab(prefab.id, worldX, FLOOR_Y);
          cueOrClick('prefab');
        },
        { disabled: creatorLocked, testId: 'ctx-stamp-prefab' },
      );
      if (this._store.selection.some((s) => supportsCoinArc(s.kind))) {
        addItem(
          'Auto-Coin Arc Above',
          UI_ICONS.ctxCoinArc,
          () => {
            const added = this._store.generateCoinArcForSelection();
            if (added > 0) {
              cueOrClick('assist');
              this.setSavedToast(`Added ${added} coin(s) in parabolic arc`, 'ok');
            } else {
              this._actions.onUiClick?.();
            }
          },
          { disabled: creatorLocked, testId: 'ctx-coin-arc' },
        );
      }
      if (this._store.selection.length > 0) {
        addItem(
          'Mirror Selection',
          UI_ICONS.ctxMirror,
          () => {
            this._store.mirrorSelectionHoriz();
            cueOrClick('assist');
          },
          { disabled: creatorLocked, testId: 'ctx-mirror' },
        );
      }
      if ((this._store.level.rails?.length ?? 0) > 0) {
        addItem(
          'Prune Unused Rails',
          UI_ICONS.ctxPruneRails,
          () => {
            const pruned = this._store.pruneUnusedRails();
            if (pruned > 0) {
              cueOrClick('assist');
              this.setSavedToast(`Pruned ${pruned} unused rail(s)`, 'ok');
            } else {
              this._actions.onUiClick?.();
              this.setSavedToast('All rails are currently in use', 'default');
            }
          },
          { disabled: creatorLocked, testId: 'ctx-prune-rails' },
        );
      }
      addItem(
        'Fit Whole Course',
        UI_ICONS.ctxFit,
        () => {
          this._actions.onUiClick?.();
          this._actions.onFitCourse();
        },
        { testId: 'ctx-fit-course' },
      );
    }

    this._contextMenuEl.classList.remove('hidden');
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
    const rect = this._contextMenuEl.getBoundingClientRect();
    const menuW = rect.width > 0 ? rect.width : 232;
    const menuH = rect.height > 0 ? rect.height : 280;
    const left = Math.max(8, Math.min(vw - menuW - 8, clientX));
    const top = Math.max(8, Math.min(vh - menuH - 8, clientY));
    this._contextMenuEl.style.left = `${left}px`;
    this._contextMenuEl.style.top = `${top}px`;
  }

  syncViewportCamera(camXPx: number, visibleWidthPx: number): void {
    this._lastCamXPx = camXPx;
    this._minimap.syncViewport(camXPx, visibleWidthPx);
  }

  private _buildRadialWheelOverlay(): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'smw-radial-wheel hidden';
    wrap.setAttribute('data-testid', 'gamepad-radial-wheel');
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-label', 'Quick Tool Wheel');

    const ring = document.createElement('div');
    ring.className = 'smw-radial-ring';
    const center = document.createElement('div');
    center.className = 'smw-radial-center';
    const lbl = document.createElement('strong');
    lbl.textContent = RADIAL_WHEEL_ITEMS[0].label;
    const hint = document.createElement('span');
    hint.textContent = 'A Select · B Close';
    center.appendChild(lbl);
    center.appendChild(hint);
    this._radialCenterLabelEl = lbl;
    this._radialCenterHintEl = hint;
    ring.appendChild(center);

    const radiusPct = 39;
    this._radialSliceBtns = [];
    RADIAL_WHEEL_ITEMS.forEach((item, idx) => {
      const angle = (idx / RADIAL_WHEEL_ITEMS.length) * Math.PI * 2 - Math.PI * 0.5;
      const x = 50 + Math.cos(angle) * radiusPct;
      const y = 50 + Math.sin(angle) * radiusPct;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `smw-radial-slice${idx === 0 ? ' active' : ''}`;
      btn.style.left = `${x.toFixed(1)}%`;
      btn.style.top = `${y.toFixed(1)}%`;
      btn.textContent = item.shortLabel;
      btn.setAttribute('data-testid', `radial-slice-${item.id}`);
      btn.addEventListener('click', () => {
        this._radialActiveIdx = idx;
        this.confirmRadialWheel();
      });
      this._radialSliceBtns.push(btn);
      ring.appendChild(btn);
    });

    wrap.appendChild(ring);
    wrap.addEventListener('click', (e) => {
      if (e.target === wrap) this.closeRadialWheel();
    });
    return wrap;
  }

  private _syncRadialWheelSelection(): void {
    this._radialSliceBtns.forEach((btn, idx) => {
      btn.classList.toggle('active', idx === this._radialActiveIdx);
    });
    const item = RADIAL_WHEEL_ITEMS[this._radialActiveIdx] ?? RADIAL_WHEEL_ITEMS[0];
    if (this._radialCenterLabelEl) {
      this._radialCenterLabelEl.textContent = item.label;
    }
    if (this._radialCenterHintEl && this._radialGlyphs) {
      this._radialCenterHintEl.textContent = `${this._radialGlyphs.confirm} Select · ${this._radialGlyphs.cancel} Close`;
    }
  }

  isRadialWheelOpen(): boolean {
    return Boolean(this._radialWheelEl && !this._radialWheelEl.classList.contains('hidden'));
  }

  openRadialWheel(): void {
    this._radialWheelEl?.classList.remove('hidden');
    this._syncRadialWheelSelection();
  }

  closeRadialWheel(): void {
    this._radialWheelEl?.classList.add('hidden');
  }

  toggleRadialWheel(): void {
    if (this.isRadialWheelOpen()) this.closeRadialWheel();
    else this.openRadialWheel();
  }

  aimRadialWheel(lx: number, ly: number): void {
    const idx = resolveRadialWheelIndex(lx, ly, RADIAL_WHEEL_ITEMS.length);
    if (idx === null || idx === this._radialActiveIdx) return;
    this._radialActiveIdx = idx;
    this._syncRadialWheelSelection();
  }

  confirmRadialWheel(): void {
    const item = RADIAL_WHEEL_ITEMS[this._radialActiveIdx];
    this.closeRadialWheel();
    if (!item) return;
    if (item.id === 'undo') {
      if (this._store.undo()) this._actions.onEntityAudioCue?.('undo');
    } else if (item.id === 'playtest') {
      this._actions.onStartPlaytest();
    } else {
      this._store.setTool(item.id);
      this.setSavedToast(`Tool: ${item.label}`);
    }
  }

  setGamepadGlyphs(glyphs: ControllerGlyphSet): void {
    this._radialGlyphs = glyphs;
    if (this._radialCenterHintEl) {
      this._radialCenterHintEl.textContent = `${glyphs.confirm} Select · ${glyphs.cancel} Close`;
    }
    if (!this._gamepadBarEl) return;
    this._gamepadBarEl.innerHTML = '';
    const familyLabel =
      glyphs.family === 'steam_deck'
        ? 'Steam Deck'
        : glyphs.family === 'playstation'
          ? 'PlayStation'
          : glyphs.family === 'switch'
            ? 'Switch'
            : 'Xbox';
    const parts = [
      familyLabel,
      `[${glyphs.confirm}] Place/Pick`,
      `[${glyphs.cancel}] Erase`,
      `[${glyphs.wheel}] Wheel`,
      `[${glyphs.prevBrush}/${glyphs.nextBrush}] Brush`,
      `[${glyphs.playtest}] Play`,
    ];
    for (let i = 0; i < parts.length; i++) {
      const chip = document.createElement('span');
      chip.className = i === 0 ? 'smw-gp-family' : 'smw-gp-chip';
      chip.textContent = parts[i];
      this._gamepadBarEl.appendChild(chip);
    }
    this._gamepadBarEl.classList.remove('hidden');
  }

  setPackRunnerState(snapshot: PackRunnerSnapshot | null): void {
    if (!this._packBannerEl || !this._packOverlayEl) return;
    if (!snapshot || snapshot.status === 'idle') {
      this._packBannerEl.classList.add('hidden');
      this._packOverlayEl.classList.add('hidden');
      this._packBannerEl.innerHTML = '';
      this._packBannerEl.setAttribute('data-testid', 'pack-runner-banner');
      this._packOverlayEl.setAttribute('data-testid', 'pack-runner-overlay');
      this._packOverlayEl.innerHTML = '';
      return;
    }

    this._packBannerEl.innerHTML = '';
    this._packBannerEl.setAttribute('data-testid', 'pack-runner-banner');
    this._packOverlayEl.setAttribute('data-testid', 'pack-runner-overlay');
    const titleSpan = document.createElement('strong');
    titleSpan.textContent = `${snapshot.packName} · ${snapshot.stageIndex + 1}/${snapshot.totalStages}`;
    const livesSpan = document.createElement('span');
    livesSpan.textContent = `Lives ${snapshot.livesRemaining}`;
    const scoreSpan = document.createElement('span');
    scoreSpan.textContent = `Score ${snapshot.score}`;
    const exitBtn = document.createElement('button');
    exitBtn.type = 'button';
    exitBtn.className = 'smw-btn smw-btn-xs smw-btn-danger';
    exitBtn.textContent = 'Exit Pack';
    exitBtn.setAttribute('data-testid', 'btn-pack-runner-exit');
    exitBtn.addEventListener('click', () => this._actions.onPackRunnerAction?.('exit'));
    this._packBannerEl.appendChild(titleSpan);
    this._packBannerEl.appendChild(livesSpan);
    this._packBannerEl.appendChild(scoreSpan);
    this._packBannerEl.appendChild(exitBtn);
    this._packBannerEl.classList.remove('hidden');

    if (snapshot.status === 'playing') {
      this._packOverlayEl.classList.add('hidden');
      this._packOverlayEl.innerHTML = '';
      return;
    }

    this._packOverlayEl.innerHTML = '';
    const card = document.createElement('div');
    card.className = 'smw-pack-runner-card';
    const heading = document.createElement('h3');
    const sub = document.createElement('p');
    const btnRow = document.createElement('div');
    btnRow.className = 'smw-pack-runner-btns';

    if (snapshot.status === 'stage_clear') {
      heading.textContent = `Stage ${snapshot.stageIndex + 1}/${snapshot.totalStages} Cleared!`;
      sub.textContent = `${snapshot.stageName} · ${snapshot.lastStageTimeSec.toFixed(1)}s · ${snapshot.lastStageCoins} coins${snapshot.gotExtraLife ? ' · 1-UP!' : ''}`;
      const nextBtn = document.createElement('button');
      nextBtn.type = 'button';
      nextBtn.className = 'smw-btn smw-btn-sm smw-btn-emerald';
      nextBtn.textContent = 'Next Stage';
      nextBtn.setAttribute('data-testid', 'btn-pack-runner-next');
      nextBtn.addEventListener('click', () => this._actions.onPackRunnerAction?.('next'));
      btnRow.appendChild(nextBtn);
    } else if (snapshot.status === 'pack_clear') {
      heading.textContent = 'Course Pack Cleared!';
      sub.textContent = `${snapshot.packName} · Total ${snapshot.totalTimeSec.toFixed(1)}s · Score ${snapshot.score} · Verified`;
      const replayBtn = document.createElement('button');
      replayBtn.type = 'button';
      replayBtn.className = 'smw-btn smw-btn-sm smw-btn-amber';
      replayBtn.textContent = 'Replay Pack';
      replayBtn.setAttribute('data-testid', 'btn-pack-runner-retry');
      replayBtn.addEventListener('click', () => this._actions.onPackRunnerAction?.('retry'));
      btnRow.appendChild(replayBtn);
    } else {
      heading.textContent = 'Out of Lives!';
      sub.textContent = `Reached ${snapshot.stageIndex + 1}/${snapshot.totalStages} (${snapshot.stageName}) · Score ${snapshot.score}`;
      const retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'smw-btn smw-btn-sm smw-btn-amber';
      retryBtn.textContent = 'Retry Pack';
      retryBtn.setAttribute('data-testid', 'btn-pack-runner-retry');
      retryBtn.addEventListener('click', () => this._actions.onPackRunnerAction?.('retry'));
      btnRow.appendChild(retryBtn);
    }

    const doneBtn = document.createElement('button');
    doneBtn.type = 'button';
    doneBtn.className = 'smw-btn smw-btn-sm';
    doneBtn.textContent = 'Exit Pack';
    doneBtn.addEventListener('click', () => this._actions.onPackRunnerAction?.('exit'));
    btnRow.appendChild(doneBtn);

    card.appendChild(heading);
    card.appendChild(sub);
    card.appendChild(btnRow);
    this._packOverlayEl.appendChild(card);
    this._packOverlayEl.classList.remove('hidden');
  }

  setEndlessRunnerState(snapshot: EndlessRunSnapshot | null): void {
    if (!this._packBannerEl || !this._packOverlayEl) return;
    if (!snapshot || snapshot.status === 'idle') {
      this._packBannerEl.classList.add('hidden');
      this._packOverlayEl.classList.add('hidden');
      this._packBannerEl.innerHTML = '';
      this._packOverlayEl.innerHTML = '';
      this._packBannerEl.setAttribute('data-testid', 'pack-runner-banner');
      this._packOverlayEl.setAttribute('data-testid', 'pack-runner-overlay');
      return;
    }
    const handle = (action: EndlessOverlayAction) => this._actions.onEndlessAction?.(action);
    renderEndlessBanner(this._packBannerEl, snapshot, handle);
    if (snapshot.status === 'playing') {
      this._packOverlayEl.classList.add('hidden');
      this._packOverlayEl.innerHTML = '';
      this._packOverlayEl.setAttribute('data-testid', 'endless-overlay');
      return;
    }
    renderEndlessOverlay(this._packOverlayEl, snapshot, handle);
  }

  private _buildStartHubOverlay(): HTMLElement {
    return buildStartHubOverlay({
      actions: this._actions,
      close: () => this.closeStartHub(),
      openLibraryTab: (tab) => { this._libraryTab = tab; },
      openModal: (which) => this.openModal(which),
    });
  }

  isStartHubOpen(): boolean {
    return Boolean(this._startHubEl && !this._startHubEl.classList.contains('hidden'));
  }

  openStartHub(): void {
    this._startHubEl?.classList.remove('hidden');
  }

  closeStartHub(): void {
    this._startHubEl?.classList.add('hidden');
  }

  setDraftPackWorkshopFileId(packId: string, workshopFileId: string): void {
    this._draftPackId = packId;
    this._draftPackWorkshopFileId = workshopFileId;
  }

  seedDraftPack(pack: CoursePack): void {
    const norm = normalizeCoursePack(pack);
    this._draftPackId = norm.id || null;
    this._draftPackName = norm.name;
    this._draftPackSharedLives = norm.sharedLives ?? 3;
    this._draftPackScorePerLife = norm.scorePerLife ?? 1000;
    this._draftPackWorkshopFileId = norm.workshopFileId ?? null;
    this._draftPackStages = norm.stages.map((s) => cloneLevelData(s));
    this._packImportErrMsg = '';
    if (this._activeModal === 'library' && this._libraryTab === 'packs') {
      this._renderLibraryModal();
    }
  }

  private _setOnboardingVisible(visible: boolean): void {
    if (!this._onboardStrip) return;
    this._onboardStrip.classList.toggle('hidden', !visible);
    this._scheduleWindowResize();
  }

  private _runQuickGenerate6(): void {
    void this._store.generateCourseFromRecipe('classic_6').then((generated) => {
      if (this._disposed) return;
      this._actions.onFitCourse();
      if (this._actions.onEntityAudioCue) this._actions.onEntityAudioCue('prefab');
      else this._actions.onUiClick?.();
      this.setSavedToast(`Generated "${generated.name}" (${generated.screen_count} screens)`, 'ok');
    });
  }

  private _triggerLockedPlay(): void {
    this._actions.onUiClick?.();
    if (this._playtestActive) {
      this._actions.onStopPlaytest();
      return;
    }
    if (this._actions.onPlayLockedPhase) {
      void this._actions.onPlayLockedPhase();
    } else {
      this._actions.onStartPlaytest();
    }
  }

  private _triggerBuildOwn(): void {
    this._actions.onUiClick?.();
    if (this._actions.onBuildOwnPhase) {
      this._actions.onBuildOwnPhase();
    } else {
      this._store.setCreatorLocked(false);
      this._store.loadTemplate('blank_meadow');
      this._actions.onFitCourse();
    }
  }

  private _buildCreatorLockBanner(): HTMLElement {
    const banner = document.createElement('div');
    banner.className = 'smw-creator-lock-banner hidden';
    banner.setAttribute('data-testid', 'creator-lock-banner');

    const info = document.createElement('div');
    info.className = 'smw-lock-banner-info';
    const iconSpan = document.createElement('span');
    iconSpan.className = 'smw-lock-banner-icon';
    iconSpan.innerHTML = UI_ICONS.ctxLock;
    const pill = document.createElement('span');
    pill.className = 'smw-lock-banner-pill';
    pill.textContent = 'PLAY ONLY';
    this._lockBannerTitle = document.createElement('span');
    this._lockBannerTitle.className = 'smw-lock-banner-title';
    this._lockBannerTitle.textContent = 'Creator-Protected Phase';
    info.append(iconSpan, pill, this._lockBannerTitle);

    const actions = document.createElement('div');
    actions.className = 'smw-lock-banner-actions';

    this._lockBannerPlayBtn = document.createElement('button');
    this._lockBannerPlayBtn.type = 'button';
    this._lockBannerPlayBtn.className = 'smw-btn smw-btn-xs smw-btn-emerald';
    this._lockBannerPlayBtn.textContent = 'Play This Phase';
    this._lockBannerPlayBtn.setAttribute('data-testid', 'btn-lock-banner-play');
    this._lockBannerPlayBtn.addEventListener('click', () => this._triggerLockedPlay());

    const openGameBtn = document.createElement('button');
    openGameBtn.type = 'button';
    openGameBtn.className = 'smw-btn smw-btn-xs';
    openGameBtn.innerHTML = `${UI_ICONS.external}<span>Open in Main Game</span>`;
    openGameBtn.setAttribute('data-testid', 'btn-lock-banner-open-game');
    openGameBtn.addEventListener('click', () => {
      this._actions.onUiClick?.();
      void this._actions.onOpenInMainGame?.();
    });

    const newBtn = document.createElement('button');
    newBtn.type = 'button';
    newBtn.className = 'smw-btn smw-btn-xs smw-btn-cyan';
    newBtn.textContent = 'Build Your Own';
    newBtn.setAttribute('data-testid', 'btn-lock-banner-new');
    newBtn.addEventListener('click', () => this._triggerBuildOwn());

    actions.append(this._lockBannerPlayBtn, openGameBtn, newBtn);
    banner.append(info, actions);
    return banner;
  }

  private _buildCreatorLockOverlay(): HTMLElement {
    const overlay = document.createElement('div');
    overlay.className = 'smw-creator-lock-overlay hidden';
    overlay.setAttribute('data-testid', 'creator-lock-overlay');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'smw-creator-lock-title');

    const card = document.createElement('div');
    card.className = 'smw-creator-lock-card';

    const iconBadge = document.createElement('div');
    iconBadge.className = 'smw-creator-lock-icon';
    iconBadge.innerHTML = UI_ICONS.lockLg;

    const heading = document.createElement('h2');
    heading.id = 'smw-creator-lock-title';
    heading.className = 'smw-creator-lock-title';
    heading.textContent = 'Creator-Protected Phase (Play Only)';

    this._lockAttributionEl = document.createElement('p');
    this._lockAttributionEl.className = 'smw-creator-lock-attr hidden';
    this._lockAttributionEl.setAttribute('data-testid', 'creator-lock-attribution');

    const desc = document.createElement('p');
    desc.className = 'smw-creator-lock-desc';
    desc.textContent =
      'Play this shared phase right here in Studio or open it in the main game. Blueprint editing and source exports are locked to the creator.';

    const primaryActions = document.createElement('div');
    primaryActions.className = 'smw-creator-lock-actions';

    const playBtn = document.createElement('button');
    playBtn.type = 'button';
    playBtn.className = 'smw-btn smw-btn-play';
    playBtn.setAttribute('data-testid', 'btn-locked-play');
    playBtn.innerHTML = `${UI_ICONS.ctxPlay}<span>Play This Phase</span>`;
    playBtn.addEventListener('click', () => this._triggerLockedPlay());

    const buildBtn = document.createElement('button');
    buildBtn.type = 'button';
    buildBtn.className = 'smw-btn smw-btn-cyan';
    buildBtn.textContent = 'Build Your Own';
    buildBtn.setAttribute('data-testid', 'btn-locked-new');
    buildBtn.addEventListener('click', () => this._triggerBuildOwn());

    const openGameBtn = document.createElement('button');
    openGameBtn.type = 'button';
    openGameBtn.className = 'smw-btn';
    openGameBtn.setAttribute('data-testid', 'btn-locked-open-game');
    openGameBtn.innerHTML = `${UI_ICONS.external}<span>Open in Main Game</span>`;
    openGameBtn.addEventListener('click', () => {
      this._actions.onUiClick?.();
      void this._actions.onOpenInMainGame?.();
    });

    primaryActions.append(playBtn, buildBtn, openGameBtn);

    // Inline Creator Key Unlock section
    const unlockBox = document.createElement('div');
    unlockBox.className = 'smw-creator-unlock-box';

    const unlockLabel = document.createElement('label');
    unlockLabel.className = 'smw-field-label';
    unlockLabel.setAttribute('for', 'smw-creator-unlock-input');
    unlockLabel.textContent = 'Are you the creator? Unlock to Edit';

    const inputRow = document.createElement('div');
    inputRow.className = 'smw-copy-row';

    this._lockUnlockInput = document.createElement('input');
    this._lockUnlockInput.id = 'smw-creator-unlock-input';
    this._lockUnlockInput.type = 'text';
    this._lockUnlockInput.className = 'smw-input smw-mono';
    this._lockUnlockInput.placeholder = 'Paste your Creator Key (smwk_...)';
    this._lockUnlockInput.setAttribute('aria-label', 'Creator Key');
    this._lockUnlockInput.setAttribute('autocomplete', 'off');
    this._lockUnlockInput.setAttribute('spellcheck', 'false');
    this._lockUnlockInput.setAttribute('data-testid', 'input-creator-unlock-key');

    const unlockBtn = document.createElement('button');
    unlockBtn.type = 'button';
    unlockBtn.className = 'smw-btn smw-btn-sm smw-btn-amber';
    unlockBtn.textContent = 'Unlock';
    unlockBtn.setAttribute('data-testid', 'btn-creator-unlock');

    this._lockUnlockErrEl = document.createElement('div');
    this._lockUnlockErrEl.className = 'smw-import-error hidden';
    this._lockUnlockErrEl.setAttribute('data-testid', 'creator-unlock-error');

    const attemptUnlock = () => {
      this._actions.onUiClick?.();
      const rawKey = this._lockUnlockInput.value.trim();
      if (!rawKey) {
        this._lockUnlockErrEl.textContent = 'Please paste your Creator Key (smwk_...).';
        this._lockUnlockErrEl.classList.remove('hidden');
        return;
      }
      const ok = this._actions.onUnlockWithCreatorKey ? this._actions.onUnlockWithCreatorKey(rawKey) : false;
      if (ok) {
        this._lockUnlockInput.value = '';
        this._lockUnlockErrEl.textContent = '';
        this._lockUnlockErrEl.classList.add('hidden');
      } else {
        this._lockUnlockErrEl.textContent =
          'Invalid Creator Key for this phase. Please check your smwk_... key and try again.';
        this._lockUnlockErrEl.classList.remove('hidden');
      }
    };

    unlockBtn.addEventListener('click', attemptUnlock);
    this._lockUnlockInput.addEventListener('input', () => {
      this._lockUnlockErrEl.classList.add('hidden');
      this._lockUnlockErrEl.textContent = '';
    });
    this._lockUnlockInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        attemptUnlock();
      }
    });

    inputRow.append(this._lockUnlockInput, unlockBtn);
    unlockBox.append(unlockLabel, inputRow, this._lockUnlockErrEl);

    card.append(iconBadge, heading, this._lockAttributionEl, desc, primaryActions, unlockBox);
    overlay.appendChild(card);
    return overlay;
  }

  private _buildOnboardingStrip(): HTMLElement {
    const strip = document.createElement('div');
    strip.className = `smw-onboard-strip${readOnboardDismissed() ? ' hidden' : ''}`;
    strip.setAttribute('data-testid', 'onboarding-banner');

    const msg = document.createElement('div');
    msg.className = 'smw-onboard-msg';
    msg.innerHTML = `${UI_ICONS.sparkles}<span class="smw-onboard-title">Quick Start</span><span class="smw-onboard-sub">Compose a multi-act course, explore Worlds 1–7 (35), or playtest live.</span>`;

    const actions = document.createElement('div');
    actions.className = 'smw-onboard-actions';

    const genBtn = document.createElement('button');
    genBtn.type = 'button';
    genBtn.className = 'smw-btn smw-btn-xs smw-btn-amber';
    genBtn.textContent = 'Generate 6-Screen';
    genBtn.setAttribute('data-testid', 'onboard-generate-6');
    genBtn.addEventListener('click', () => this._runQuickGenerate6());

    const remixBtn = document.createElement('button');
    remixBtn.type = 'button';
    remixBtn.className = 'smw-btn smw-btn-xs smw-btn-cyan';
    remixBtn.textContent = 'Worlds 1–7 (35)';
    remixBtn.setAttribute('data-testid', 'onboard-remix-1-5');
    remixBtn.addEventListener('click', () => {
      this._actions.onUiClick?.();
      this._libraryTab = 'world1';
      this.openModal('library');
    });

    const playBtn = document.createElement('button');
    playBtn.type = 'button';
    playBtn.className = 'smw-btn smw-btn-xs smw-btn-emerald';
    playBtn.textContent = 'Playtest';
    playBtn.setAttribute('data-testid', 'onboard-playtest');
    playBtn.addEventListener('click', () => {
      this._actions.onUiClick?.();
      this._actions.onStartPlaytest();
    });

    const dismissBtn = document.createElement('button');
    dismissBtn.type = 'button';
    dismissBtn.className = 'smw-btn smw-btn-icon smw-onboard-dismiss';
    dismissBtn.title = 'Dismiss Quick-Start Banner';
    dismissBtn.setAttribute('aria-label', 'Dismiss Quick-Start Banner');
    dismissBtn.setAttribute('data-testid', 'onboard-dismiss');
    dismissBtn.innerHTML = UI_ICONS.closeX;
    dismissBtn.addEventListener('click', () => {
      this._actions.onUiClick?.();
      writeOnboardDismissed(true);
      this._setOnboardingVisible(false);
    });

    actions.append(genBtn, remixBtn, playBtn, dismissBtn);
    strip.append(msg, actions);
    return strip;
  }

  dispose(): void {
    this._disposed = true;
    this._activeModal = null;
    this._lastFocusBeforeModal = null;
    this._activeModalCloseBtn = null;
    if (this._toastTimer !== null) {
      clearTimeout(this._toastTimer);
      this._toastTimer = null;
    }
    if (this._splitResizeRaf !== null) {
      if (typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this._splitResizeRaf);
      }
      this._splitResizeRaf = null;
    }
    if (this._pendingRafIds.size > 0) {
      if (typeof cancelAnimationFrame === 'function') {
        for (const rafId of this._pendingRafIds) {
          cancelAnimationFrame(rafId);
        }
      }
      this._pendingRafIds.clear();
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointermove', this._onSplitPointerMove);
      window.removeEventListener('pointerup', this._onSplitPointerUp);
      window.removeEventListener('pointerdown', this._onGlobalPointerDown);
      window.removeEventListener('keydown', this._onGlobalKeyDown, true);
      window.removeEventListener('resize', this._onWindowResize);
    }
    this._unsub?.();
    this._unsub = null;
    this._minimap.dispose();
    this._inspector?.dispose();
    this._inspector = null;
    this._shell.remove();
  }

  private _scheduleRaf(cb: () => void): void {
    if (this._disposed || typeof requestAnimationFrame !== 'function') return;
    let finished = false;
    let rafId: number | undefined;
    rafId = requestAnimationFrame(() => {
      finished = true;
      if (rafId !== undefined) {
        this._pendingRafIds.delete(rafId);
      }
      if (this._disposed || typeof window === 'undefined') return;
      cb();
    });
    if (!finished && rafId !== undefined) {
      this._pendingRafIds.add(rafId);
    }
  }

  private _scheduleWindowResize(): void {
    if (this._disposed || typeof window === 'undefined') return;
    this._scheduleRaf(() => {
      window.dispatchEvent(new Event('resize'));
    });
  }

  // -------------------------------------------------------------------------
  // Top Bar & Overlay Strips
  // -------------------------------------------------------------------------

  private _buildTopBar(): HTMLElement {
    const bar = document.createElement('header');
    bar.className = 'smw-topbar';
    bar.setAttribute('data-testid', 'studio-topbar');

    // Left cluster
    const left = document.createElement('div');
    left.className = 'smw-topbar-group smw-topbar-left';

    this._toggleLeftBtn = document.createElement('button');
    this._toggleLeftBtn.type = 'button';
    this._toggleLeftBtn.className = 'smw-btn smw-btn-icon smw-mobile-rail-btn';
    this._toggleLeftBtn.title = 'Toggle Assets & Layers Rail';
    this._toggleLeftBtn.setAttribute('aria-label', 'Toggle Assets & Layers Rail');
    this._toggleLeftBtn.setAttribute('aria-controls', 'smw-left-rail');
    this._toggleLeftBtn.setAttribute('data-testid', 'btn-toggle-left-rail');
    this._toggleLeftBtn.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="2"/><line x1="9" y1="4" x2="9" y2="20"/></svg>`;
    this._toggleLeftBtn.addEventListener('click', () => {
      this._actions.onUiClick?.();
      this.toggleLeftDrawer();
    });

    const backLink = document.createElement('a');
    backLink.className = 'smw-back-link';
    backLink.href = '../';
    backLink.innerHTML = `${UI_ICONS.arrowLeft}<span>Game</span>`;
    backLink.setAttribute('data-testid', 'link-back-game');

    const brand = document.createElement('div');
    brand.className = 'smw-brand';
    brand.innerHTML = `<img class="smw-brand-logo" src="${assetUrl('ui/super_mango_whimsy_logo.webp')}" alt="Mango Studio" /><span class="smw-brand-badge">STUDIO</span>`;

    const titleEdit = document.createElement('div');
    titleEdit.className = 'smw-title-edit';

    this._nameInput = document.createElement('input');
    this._nameInput.type = 'text';
    this._nameInput.className = 'smw-name-input';
    this._nameInput.placeholder = 'Untitled Diorama';
    this._nameInput.title = 'Course Name';
    this._nameInput.setAttribute('aria-label', 'Course Name');
    this._nameInput.setAttribute('data-testid', 'input-level-name');
    this._nameInput.addEventListener('focus', () => this._store.beginTransaction());
    this._nameInput.addEventListener('input', () => {
      this._store.updateLevelMeta({ name: this._nameInput.value });
    });
    this._nameInput.addEventListener('change', () => {
      if (!this._nameInput.value.trim()) {
        this._nameInput.value = 'Untitled Diorama';
        this._store.updateLevelMeta({ name: 'Untitled Diorama' });
      }
      this._store.commitTransaction('name');
    });
    this._nameInput.addEventListener('blur', () => {
      if (!this._nameInput.value.trim()) {
        this._nameInput.value = 'Untitled Diorama';
        this._store.updateLevelMeta({ name: 'Untitled Diorama' });
      }
      this._store.commitTransaction('name');
    });

    titleEdit.append(this._nameInput);
    left.append(this._toggleLeftBtn, backLink, brand, titleEdit);

    // Center cluster
    const center = document.createElement('div');
    center.className = 'smw-topbar-group smw-topbar-center';

    const viewSwitch = document.createElement('div');
    viewSwitch.className = 'smw-segmented';
    viewSwitch.setAttribute('role', 'group');
    viewSwitch.setAttribute('aria-label', 'Studio View Mode');
    for (const m of [
      { id: '2d' as const, label: '2D', ariaLabel: '2D Blueprint View' },
      { id: 'split' as const, label: 'Split', ariaLabel: 'Split 2D and 3D View' },
      { id: '3d' as const, label: '3D', ariaLabel: '3D Diorama View' },
    ]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'smw-seg-btn';
      btn.textContent = m.label;
      btn.setAttribute('aria-label', m.ariaLabel);
      btn.setAttribute('aria-pressed', String(m.id === this._viewMode));
      btn.setAttribute('data-testid', `view-mode-${m.id}`);
      btn.addEventListener('click', () => {
        this._actions.onUiClick?.();
        this.setViewMode(m.id);
        this._actions.onViewModeChange(m.id);
      });
      this._viewButtons.set(m.id, btn);
      viewSwitch.appendChild(btn);
    }

    this._playBtn = document.createElement('button');
    this._playBtn.type = 'button';
    this._playBtn.className = 'smw-btn smw-btn-play';
    this._playBtn.setAttribute('data-testid', 'btn-playtest');
    this._playBtn.setAttribute('aria-label', 'Playtest Stage');
    this._playBtn.setAttribute('aria-pressed', 'false');
    this._playBtn.title = 'Playtest Stage (P / F5)';
    this._playBtn.innerHTML = `<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><polygon points="6,4 20,12 6,20"/></svg><span>PLAY</span>`;
    this._playBtn.addEventListener('click', () => {
      this._actions.onUiClick?.();
      if (this._playtestActive) this._actions.onStopPlaytest();
      else this._actions.onStartPlaytest();
    });

    this._motionBtn = document.createElement('button');
    this._motionBtn.type = 'button';
    this._motionBtn.className = 'smw-btn smw-btn-xs';
    this._motionBtn.textContent = '2D Sim';
    this._motionBtn.title = 'Toggle 2D Blueprint live motion simulation (Shift+M)';
    this._motionBtn.setAttribute('aria-label', 'Toggle 2D Live Motion Simulation');
    this._motionBtn.setAttribute('aria-pressed', 'false');
    this._motionBtn.setAttribute('data-testid', 'btn-motion-sim');
    this._motionBtn.addEventListener('click', () => {
      this._actions.onUiClick?.();
      const next = !this._motionSim;
      this.setMotionSim(next);
      this._actions.onToggleMotionSim(next);
    });

    center.append(viewSwitch, this._playBtn);

    // Right cluster
    const right = document.createElement('div');
    right.className = 'smw-topbar-group smw-topbar-right';

    const historyCluster = document.createElement('div');
    historyCluster.className = 'smw-history-cluster';

    this._undoBtn = document.createElement('button');
    this._undoBtn.type = 'button';
    this._undoBtn.className = 'smw-btn smw-btn-icon';
    this._undoBtn.title = 'Undo (Ctrl+Z)';
    this._undoBtn.setAttribute('aria-label', 'Undo');
    this._undoBtn.setAttribute('data-testid', 'btn-undo');
    this._undoBtn.innerHTML = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>`;
    this._undoBtn.addEventListener('click', () => {
      if (this._store.undo()) {
        if (this._actions.onEntityAudioCue) this._actions.onEntityAudioCue('undo');
        else this._actions.onUiClick?.();
      } else {
        this._actions.onUiClick?.();
      }
    });

    this._redoBtn = document.createElement('button');
    this._redoBtn.type = 'button';
    this._redoBtn.className = 'smw-btn smw-btn-icon';
    this._redoBtn.title = 'Redo (Ctrl+Shift+Z)';
    this._redoBtn.setAttribute('aria-label', 'Redo');
    this._redoBtn.setAttribute('data-testid', 'btn-redo');
    this._redoBtn.innerHTML = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/></svg>`;
    this._redoBtn.addEventListener('click', () => {
      if (this._store.redo()) {
        if (this._actions.onEntityAudioCue) this._actions.onEntityAudioCue('redo');
        else this._actions.onUiClick?.();
      } else {
        this._actions.onUiClick?.();
      }
    });

    this._historyBtn = document.createElement('button');
    this._historyBtn.type = 'button';
    this._historyBtn.className = 'smw-btn smw-btn-sm smw-history-btn';
    this._historyBtn.title = 'History Timeline';
    this._historyBtn.setAttribute('aria-label', 'History Timeline');
    this._historyBtn.setAttribute('aria-controls', 'smw-history-popover');
    this._historyBtn.setAttribute('aria-haspopup', 'true');
    this._historyBtn.setAttribute('aria-expanded', 'false');
    this._historyBtn.setAttribute('data-testid', 'btn-history-timeline');
    const historyIconSpan = document.createElement('span');
    historyIconSpan.className = 'smw-history-icon';
    historyIconSpan.innerHTML = UI_ICONS.historyClock;
    this._historyCountEl = document.createElement('span');
    this._historyCountEl.className = 'smw-history-count';
    this._historyCountEl.setAttribute('data-testid', 'history-timeline-count');
    this._historyCountEl.textContent = '1';
    this._historyBtn.append(historyIconSpan, this._historyCountEl);
    this._historyBtn.addEventListener('click', () => {
      this._actions.onUiClick?.();
      this._toggleHistoryPopover();
    });

    historyCluster.append(this._undoBtn, this._redoBtn);

    this._gridSelect = document.createElement('select');
    this._gridSelect.className = 'smw-select smw-grid-select';
    this._gridSelect.title = 'Snap Grid Resolution';
    this._gridSelect.setAttribute('aria-label', 'Snap Grid Resolution');
    this._gridSelect.setAttribute('data-testid', 'select-grid-snap');
    for (const g of [
      { value: '48', label: '48px' },
      { value: '16', label: '16px' },
      { value: '8', label: '8px' },
      { value: '0', label: 'Free' },
    ]) {
      const opt = document.createElement('option');
      opt.value = g.value;
      opt.textContent = g.label;
      this._gridSelect.appendChild(opt);
    }
    this._gridSelect.addEventListener('change', () => {
      this._actions.onUiClick?.();
      const val = Number(this._gridSelect.value) as 48 | 16 | 8 | 0;
      this._store.setGridSizePx(val);
      this._store.setSnapToGrid(val > 0);
    });

    this._validatorBtn = document.createElement('button');
    this._validatorBtn.type = 'button';
    this._validatorBtn.className = 'smw-validator-pill';
    this._validatorBtn.setAttribute('data-testid', 'btn-validator');
    this._validatorBtn.setAttribute('aria-label', 'Open Physics & Volume Validator');
    this._validatorBtn.title = 'Open Physics & Volume Validator';
    this._validatorBtn.addEventListener('click', () => {
      this._actions.onUiClick?.();
      this.openModal('validator');
    });

    this._templatesBtn = this._makeTopBtn('Templates', 'btn-templates', () => {
      this._libraryTab = 'starters';
      this.openModal('library');
    });

    this._saveBtn = this._makeTopBtn('Save', 'btn-save-stage', () => {
      void this._actions.onSaveToLibrary();
    }, 'smw-btn smw-btn-sm smw-btn-amber');

    const libraryBtn = this._makeTopBtn('Library', 'btn-library', () => {
      this._libraryTab = 'saved';
      this.openModal('library');
    });

    const shareBtn = this._makeTopBtn('Share', 'btn-share-stage', () => {
      this.openModal('share');
    }, 'smw-btn smw-btn-sm smw-btn-cyan');

    this._muteBtn = document.createElement('button');
    this._muteBtn.type = 'button';
    this._muteBtn.id = 'btn-studio-mute';
    this._muteBtn.className = 'smw-btn smw-btn-icon smw-mute-btn';
    this._muteBtn.setAttribute('data-testid', 'btn-studio-mute');
    this._muteBtn.addEventListener('click', () => {
      const nextMuted = this._actions.onToggleMute ? this._actions.onToggleMute() : !this._localMuted;
      this._localMuted = nextMuted;
      this._syncMuteButton();
      if (!nextMuted) {
        this._actions.onUiClick?.();
      }
    });
    this._syncMuteButton();

    const topbarAboutLink = document.createElement('a');
    topbarAboutLink.className = 'smw-btn smw-btn-sm smw-topbar-about-link';
    topbarAboutLink.href = '../about/';
    topbarAboutLink.title = 'About Super Mango Whimsy: vision, art direction & support';
    topbarAboutLink.setAttribute('aria-label', 'About Super Mango Whimsy');
    topbarAboutLink.setAttribute('data-testid', 'topbar-about-link');
    topbarAboutLink.innerHTML = `${UI_ICONS.infoCircle}<span class="smw-topbar-about-label">About</span>`;
    topbarAboutLink.addEventListener('click', () => {
      this._actions.onUiClick?.();
    });

    const helpBtn = document.createElement('button');
    helpBtn.type = 'button';
    helpBtn.className = 'smw-btn smw-btn-icon';
    helpBtn.textContent = '?';
    helpBtn.title = 'Shortcuts & Command Palette (Ctrl+K)';
    helpBtn.setAttribute('aria-label', 'Studio Quick-Start and Keyboard Shortcuts');
    helpBtn.setAttribute('data-testid', 'btn-shortcuts');
    helpBtn.addEventListener('click', () => {
      this._actions.onUiClick?.();
      this.openModal('shortcuts');
    });

    this._toggleRightBtn = document.createElement('button');
    this._toggleRightBtn.type = 'button';
    this._toggleRightBtn.className = 'smw-btn smw-btn-icon smw-mobile-rail-btn';
    this._toggleRightBtn.title = 'Toggle Inspector Rail';
    this._toggleRightBtn.setAttribute('aria-label', 'Toggle Inspector Rail');
    this._toggleRightBtn.setAttribute('aria-controls', 'smw-right-rail');
    this._toggleRightBtn.setAttribute('data-testid', 'btn-toggle-right-rail');
    this._toggleRightBtn.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="2"/><line x1="15" y1="4" x2="15" y2="20"/></svg>`;
    this._toggleRightBtn.addEventListener('click', () => {
      this._actions.onUiClick?.();
      this.toggleRightDrawer();
    });

    this._minimapToolsEl?.append(
      this._historyBtn,
      this._validatorBtn,
      this._templatesBtn,
      this._muteBtn,
      helpBtn,
    );

    right.append(
      historyCluster,
      this._saveBtn,
      libraryBtn,
      shareBtn,
      ...(shouldShowExternalLinks() ? [topbarAboutLink] : []),
      this._toggleRightBtn,
    );

    bar.append(left, center, right);
    return bar;
  }

  private _makeTopBtn(
    label: string,
    testId: string,
    onClick: () => void,
    className = 'smw-btn smw-btn-sm',
  ): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = className;
    btn.textContent = label;
    btn.setAttribute('data-testid', testId);
    btn.addEventListener('click', () => {
      this._actions.onUiClick?.();
      onClick();
    });
    return btn;
  }

  private _build2dOverlayStrip(): HTMLElement {
    const strip = document.createElement('div');
    strip.className = 'smw-pane-overlay smw-pane-overlay-2d smw-2d-overlay';

    const zoomOut = this._makeTopBtn('', 'btn-zoom-out', () => this._actions.onZoomDelta(0.84), 'smw-btn smw-btn-xs');
    zoomOut.innerHTML = UI_ICONS.minus;
    zoomOut.title = 'Zoom Out';
    zoomOut.setAttribute('aria-label', 'Zoom Out');
    const fitBtn = this._makeTopBtn('Fit', 'btn-fit-course', () => this._actions.onFitCourse(), 'smw-btn smw-btn-xs');
    fitBtn.setAttribute('aria-label', 'Fit Course in 2D View');
    const zoomIn = this._makeTopBtn('', 'btn-zoom-in', () => this._actions.onZoomDelta(1.2), 'smw-btn smw-btn-xs');
    zoomIn.innerHTML = UI_ICONS.plus;
    zoomIn.title = 'Zoom In';
    zoomIn.setAttribute('aria-label', 'Zoom In');

    this._smartGuidesBtn = document.createElement('button');
    this._smartGuidesBtn.type = 'button';
    this._smartGuidesBtn.className = 'smw-btn smw-btn-xs';
    this._smartGuidesBtn.textContent = 'Guides';
    this._smartGuidesBtn.title = 'Toggle Jump & Bounce Arc Guides';
    this._smartGuidesBtn.setAttribute('data-testid', 'btn-smart-guides');
    this._smartGuidesBtn.setAttribute('aria-label', 'Toggle Jump Arc Guides');
    this._smartGuidesBtn.setAttribute('aria-pressed', String(this._store.smartGuides));
    this._smartGuidesBtn.addEventListener('click', () => {
      this._actions.onUiClick?.();
      const next = !this._store.smartGuides;
      this._store.setSmartGuides(next);
      this._store.setLayerVisible('physics_arcs', next);
    });

    this._rulersBtn = document.createElement('button');
    this._rulersBtn.type = 'button';
    this._rulersBtn.className = 'smw-btn smw-btn-xs active';
    this._rulersBtn.textContent = 'Rulers';
    this._rulersBtn.title = 'Toggle 2D Coordinate Rulers';
    this._rulersBtn.setAttribute('data-testid', 'btn-toggle-rulers');
    this._rulersBtn.setAttribute('aria-label', 'Toggle 2D Coordinate Rulers');
    this._rulersBtn.setAttribute('aria-pressed', 'true');
    this._rulersBtn.addEventListener('click', () => {
      this._actions.onUiClick?.();
      const next = !this._rulersVisible;
      this.setRulersVisible(next);
      this._actions.onToggleRulers?.(next);
    });

    const cmdBtn = this._makeTopBtn('', 'btn-open-palette', () => this.openModal('palette'), 'smw-btn smw-btn-xs');
    cmdBtn.innerHTML = UI_ICONS.keyboard;
    cmdBtn.title = 'Open Quick Command Palette (Ctrl+K)';
    cmdBtn.setAttribute('aria-label', 'Open Quick Command Palette');

    strip.append(
      zoomOut,
      fitBtn,
      zoomIn,
      this._gridSelect,
      this._motionBtn,
      this._smartGuidesBtn,
      this._rulersBtn,
      cmdBtn,
    );
    return strip;
  }

  private _build3dOverlayStrip(): HTMLElement {
    const strip = document.createElement('div');
    strip.className = 'smw-pane-overlay smw-pane-overlay-3d smw-3d-overlay';

    this._status3dPill = document.createElement('span');
    this._status3dPill.className = 'smw-3d-status-pill';
    this._status3dPill.setAttribute('data-testid', 'status-3d-pill');
    this._status3dPill.dataset.status = this._3dStatus;
    this._status3dPill.textContent = 'Loading 3D...';

    this._mood3dSelect = document.createElement('select');
    this._mood3dSelect.className = 'smw-select smw-select-xs';
    this._mood3dSelect.title = '3D Atmosphere Lighting Mood';
    this._mood3dSelect.setAttribute('aria-label', '3D Atmosphere Lighting Mood');
    this._mood3dSelect.setAttribute('data-testid', 'select-3d-mood');
    for (const key of Object.keys(LIGHTING_MOOD_META) as LightingPreset[]) {
      const opt = document.createElement('option');
      opt.value = key;
      opt.textContent = LIGHTING_MOOD_META[key].shortLabel;
      this._mood3dSelect.appendChild(opt);
    }
    this._mood3dSelect.addEventListener('change', () => {
      this._actions.onUiClick?.();
      this._store.setLightingPreset(this._mood3dSelect.value as LightingPreset);
    });

    this._quality3dSelect = document.createElement('select');
    this._quality3dSelect.className = 'smw-select smw-select-xs';
    this._quality3dSelect.title = '3D Render Quality Tier';
    this._quality3dSelect.setAttribute('aria-label', '3D Render Quality Tier');
    this._quality3dSelect.setAttribute('data-testid', 'select-3d-quality');
    for (const [val, label] of [
      ['balanced', 'Balanced'],
      ['high', 'High'],
      ['ultra', 'Ultra'],
      ['cinematic', 'Cinematic'],
    ] as const) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = label;
      this._quality3dSelect.appendChild(opt);
    }
    this._quality3dSelect.value = 'high';
    this._quality3dSelect.addEventListener('change', () => {
      this._actions.onUiClick?.();
      this._actions.onQualityChange?.(this._quality3dSelect.value as QualityTier);
    });

    this._wonder3dStripBtn = document.createElement('button');
    this._wonder3dStripBtn.type = 'button';
    this._wonder3dStripBtn.className = 'smw-btn smw-btn-xs';
    this._wonder3dStripBtn.textContent = 'Whimsy';
    this._wonder3dStripBtn.setAttribute('data-testid', 'btn-3d-wonder-preview');
    this._wonder3dStripBtn.setAttribute('aria-label', 'Toggle 3D Whimsy Glow Preview');
    this._wonder3dStripBtn.setAttribute('aria-pressed', String(this._wonderPreview));
    this._wonder3dStripBtn.addEventListener('click', () => {
      this._actions.onUiClick?.();
      const next = !this._wonderPreview;
      this.setWonderPreview(next);
      this._actions.onToggleWonderPreview?.(next);
    });

    this._directEdit3dBtn = document.createElement('button');
    this._directEdit3dBtn.type = 'button';
    this._directEdit3dBtn.className = 'smw-btn smw-btn-xs';
    this._directEdit3dBtn.textContent = '3D Edit';
    this._directEdit3dBtn.title = 'Direct 3D Editing (Space+Drag or Middle-Drag pan, Right-Click erase)';
    this._directEdit3dBtn.setAttribute('data-testid', 'btn-3d-direct-edit');
    this._directEdit3dBtn.setAttribute('aria-label', 'Toggle Direct 3D Raycast Editing');
    this._directEdit3dBtn.setAttribute('aria-pressed', String(this._directEdit3d));
    this._directEdit3dBtn.addEventListener('click', () => {
      this._actions.onUiClick?.();
      const next = !this._directEdit3d;
      this.setDirectEdit3d(next);
      this._actions.onToggleDirectEdit3d?.(next);
    });

    strip.append(
      this._status3dPill,
      this._mood3dSelect,
      this._quality3dSelect,
      this._wonder3dStripBtn,
      this._directEdit3dBtn,
    );
    return strip;
  }

  private _build3dPresetDock(): HTMLElement {
    const dock = document.createElement('div');
    dock.className = 'smw-3d-preset-dock';
    dock.setAttribute('data-testid', '3d-preset-dock');

    const camPresets = document.createElement('div');
    camPresets.className = 'smw-segmented smw-cam-presets smw-cam-preset-group';
    camPresets.setAttribute('role', 'group');
    camPresets.setAttribute('aria-label', '3D Camera Presets');
    camPresets.setAttribute('data-testid', 'cam-preset-group');
    for (const preset of CAMERA_PRESET_BUTTONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const active = preset.id === this._cameraPreset;
      btn.className = `smw-seg-btn${active ? ' active' : ''}`;
      btn.textContent = preset.label;
      btn.title = preset.title;
      btn.setAttribute('aria-label', preset.title);
      btn.setAttribute('data-testid', `cam-preset-${preset.id}`);
      btn.setAttribute('aria-pressed', String(active));
      btn.addEventListener('click', () => {
        this._actions.onUiClick?.();
        this.setCameraPreset(preset.id);
        this._actions.onCameraPresetChange?.(preset.id);
      });
      this._camPresetButtons.set(preset.id, btn);
      camPresets.appendChild(btn);
    }

    dock.appendChild(camPresets);
    return dock;
  }

  private _buildPlaytestHud(): HTMLElement {
    const hud = document.createElement('div');
    hud.className = 'smw-playtest-hud hidden';
    hud.setAttribute('data-testid', 'playtest-hud');
    hud.innerHTML = `
      <span class="smw-pt-stat"><img src="${assetUrl('ui/icon_heart.svg')}" alt="HP"/><strong data-hud="hearts">3</strong></span>
      <span class="smw-pt-stat"><img src="${assetUrl('ui/icon_coin.svg')}" alt="Coins"/><strong data-hud="coins">0</strong></span>
      <span class="smw-pt-stat smw-pt-time">TIME <strong data-hud="time">0.0s</strong></span>
      <span class="smw-pt-best" data-testid="playtest-best-time" data-hud="best-time">Best: --</span>
      <span class="smw-pt-badge hidden" data-hud="wonder">WHIMSY</span>
      <span class="smw-pt-badge smw-pt-clear hidden" data-hud="cleared">STAGE CLEAR!</span>
      <button type="button" class="smw-btn smw-btn-xs" data-testid="btn-fullscreen-play" data-pt="fullscreen" aria-pressed="false">Fullscreen (F11)</button>
      <button type="button" class="smw-btn smw-btn-xs" data-pt="restart">Restart (R)</button>
      <button type="button" class="smw-btn smw-btn-xs smw-btn-danger" data-pt="stop">Stop (Esc)</button>
    `;
    hud.querySelector('[data-pt="fullscreen"]')?.addEventListener('click', () => {
      this._actions.onUiClick?.();
      this._actions.onToggleFullscreenPlay?.();
    });
    hud.querySelector('[data-pt="restart"]')?.addEventListener('click', () => {
      this._actions.onUiClick?.();
      this._actions.onStartPlaytest();
    });
    hud.querySelector('[data-pt="stop"]')?.addEventListener('click', () => {
      this._actions.onUiClick?.();
      this._actions.onStopPlaytest();
    });
    this._ptHeartsEl = hud.querySelector('[data-hud="hearts"]');
    this._ptCoinsEl = hud.querySelector('[data-hud="coins"]');
    this._ptTimeEl = hud.querySelector('[data-hud="time"]');
    this._ptBestEl = hud.querySelector('[data-hud="best-time"]');
    this._ptWonderEl = hud.querySelector('[data-hud="wonder"]');
    this._ptClearEl = hud.querySelector('[data-hud="cleared"]');
    const keysPill = document.createElement('span');
    keysPill.className = 'smw-pt-pill hidden';
    keysPill.setAttribute('data-testid', 'playtest-keys');
    keysPill.setAttribute('data-hud', 'keys');
    keysPill.textContent = 'KEY 0/0';
    const wcPill = document.createElement('span');
    wcPill.className = 'smw-pt-pill hidden';
    wcPill.setAttribute('data-testid', 'playtest-wonder-coins');
    wcPill.setAttribute('data-hud', 'wonder-coins');
    wcPill.textContent = 'WC 0/0';
    const condPill = document.createElement('span');
    condPill.className = 'smw-pt-pill hidden';
    condPill.setAttribute('data-testid', 'playtest-clear-cond');
    condPill.setAttribute('data-hud', 'clear-cond');
    const pSwPill = document.createElement('span');
    pSwPill.className = 'smw-pt-pswitch hidden';
    pSwPill.setAttribute('data-testid', 'playtest-pswitch');
    pSwPill.setAttribute('data-hud', 'pswitch');
    const pSwLbl = document.createElement('span');
    pSwLbl.setAttribute('data-hud', 'pswitch-label');
    pSwLbl.textContent = 'P 0.0s';
    const pSwTrack = document.createElement('span');
    pSwTrack.className = 'smw-pt-pswitch-track';
    const pSwFill = document.createElement('span');
    pSwFill.className = 'smw-pt-pswitch-fill';
    pSwFill.setAttribute('data-hud', 'pswitch-fill');
    pSwTrack.appendChild(pSwFill);
    pSwPill.appendChild(pSwLbl);
    pSwPill.appendChild(pSwTrack);
    this._ptKeysEl = keysPill;
    this._ptWcEl = wcPill;
    this._ptCondEl = condPill;
    this._ptPSwitchEl = pSwPill;
    this._ptPSwitchLabelEl = pSwLbl;
    this._ptPSwitchFillEl = pSwFill;
    hud.appendChild(keysPill);
    hud.appendChild(wcPill);
    hud.appendChild(condPill);
    hud.appendChild(pSwPill);
    const editHereBtn = document.createElement('button');
    editHereBtn.type = 'button';
    editHereBtn.className = 'smw-btn smw-btn-xs smw-btn-cyan';
    editHereBtn.setAttribute('data-testid', 'btn-edit-here');
    editHereBtn.textContent = 'Edit Here (Tab)';
    editHereBtn.addEventListener('click', () => { this._actions.onUiClick?.(); this._actions.onEditHerePlaytest?.(); });
    const dbgBtn = document.createElement('button');
    dbgBtn.type = 'button';
    dbgBtn.className = 'smw-btn smw-btn-xs';
    dbgBtn.setAttribute('data-testid', 'btn-physics-debug');
    dbgBtn.textContent = 'Debug (F3)';
    dbgBtn.addEventListener('click', () => { const on = this._actions.onTogglePhysicsDebug?.() ?? false; dbgBtn.classList.toggle('active', on); });
    const slowBtn = document.createElement('button');
    slowBtn.type = 'button';
    slowBtn.className = 'smw-btn smw-btn-xs';
    slowBtn.setAttribute('data-testid', 'btn-slowmo');
    slowBtn.textContent = '1x';
    slowBtn.addEventListener('click', () => { const s = this._actions.onCycleSlowMo?.() ?? 1; slowBtn.textContent = `${s}x`; slowBtn.classList.toggle('active', s < 1); });
    const stepBtn = document.createElement('button');
    stepBtn.type = 'button';
    stepBtn.className = 'smw-btn smw-btn-xs';
    stepBtn.setAttribute('data-testid', 'btn-frame-step');
    stepBtn.textContent = 'Step (.)';
    stepBtn.addEventListener('click', () => { this._actions.onStepSingleFrame?.(); });
    hud.append(editHereBtn, dbgBtn, slowBtn, stepBtn);
    return hud;
  }

  // -------------------------------------------------------------------------
  // Left Rail: Assets, Prefabs, Layers, Stats
  // -------------------------------------------------------------------------

  private _syncLeftTabs(): void {
    this._leftTabButtons.forEach((btn, id) => {
      const active = id === this._leftTab;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  toggleLeftDrawer(): void {
    const next = resolveNextDrawerState(
      { leftCollapsed: this._leftCollapsed, rightCollapsed: this._rightCollapsed },
      'left',
      this._getViewportWidth(),
    );
    this._leftCollapsed = next.leftCollapsed;
    this._rightCollapsed = next.rightCollapsed;
    this._syncRailVisibility();
    this._actions.onLayoutChange?.(next);
  }

  toggleRightDrawer(): void {
    const next = resolveNextDrawerState(
      { leftCollapsed: this._leftCollapsed, rightCollapsed: this._rightCollapsed },
      'right',
      this._getViewportWidth(),
    );
    this._leftCollapsed = next.leftCollapsed;
    this._rightCollapsed = next.rightCollapsed;
    this._syncRailVisibility();
    this._actions.onLayoutChange?.(next);
  }

  closeDrawers(): void {
    if (this._leftCollapsed && this._rightCollapsed) return;
    const next = resolveNextDrawerState(
      { leftCollapsed: this._leftCollapsed, rightCollapsed: this._rightCollapsed },
      'close',
      this._getViewportWidth(),
    );
    this._leftCollapsed = next.leftCollapsed;
    this._rightCollapsed = next.rightCollapsed;
    this._syncRailVisibility();
  }

  private _getViewportWidth(): number {
    return typeof window !== 'undefined' && Number.isFinite(window.innerWidth) ? window.innerWidth : 1280;
  }

  private _syncSplitOrientation(): void {
    this._splitHandle?.setAttribute(
      'aria-orientation',
      this._getViewportWidth() < STACKED_SPLIT_BREAKPOINT_PX ? 'horizontal' : 'vertical',
    );
  }

  private _syncDrawerAriaAndScrim(): void {
    const vw = this._getViewportWidth();
    const leftOpen = !this._leftCollapsed;
    const rightOpen = !this._rightCollapsed;
    const showScrim = vw < DRAWER_BREAKPOINT_PX && (leftOpen || rightOpen);

    this._leftRail.classList.toggle('collapsed', this._leftCollapsed);
    this._rightRail.classList.toggle('collapsed', this._rightCollapsed);
    this._drawerScrim.classList.toggle('hidden', !showScrim);
    this._drawerScrim.setAttribute('aria-hidden', String(!showScrim));

    this._toggleLeftBtn?.setAttribute('aria-expanded', String(leftOpen));
    this._toggleLeftBtn?.classList.toggle('active', leftOpen && vw < DRAWER_BREAKPOINT_PX);
    this._toggleRightBtn?.setAttribute('aria-expanded', String(rightOpen));
    this._toggleRightBtn?.classList.toggle('active', rightOpen && vw < DRAWER_BREAKPOINT_PX);
    this._leftCloseBtn?.setAttribute('aria-expanded', String(leftOpen));
    this._rightCloseBtn?.setAttribute('aria-expanded', String(rightOpen));
  }

  private _onWindowResize = (): void => {
    const vw = this._getViewportWidth();
    const isCompact = vw < COMPACT_DRAWER_BREAKPOINT_PX;
    if (!this._wasCompactViewport && isCompact && !this._leftCollapsed && !this._rightCollapsed) {
      this._leftCollapsed = true;
      this._rightCollapsed = true;
    }
    this._wasCompactViewport = isCompact;
    this._syncDrawerAriaAndScrim();
    this._syncSplitOrientation();
    if (this._historyPopoverOpen) {
      this._positionHistoryPopover();
    }
  };

  private _toggleHistoryPopover(): void {
    if (this._historyPopoverOpen) {
      this._closeHistoryPopover();
    } else {
      this._openHistoryPopover();
    }
  }

  private _openHistoryPopover(): void {
    this.closeContextMenu();
    this._historyPopoverOpen = true;
    this._historyBtn?.classList.add('active');
    this._historyBtn?.setAttribute('aria-expanded', 'true');
    this._renderHistoryPopover();
    this._historyPopover.classList.remove('hidden');
    this._positionHistoryPopover();
  }

  private _closeHistoryPopover(): void {
    if (!this._historyPopoverOpen && this._historyPopover?.classList.contains('hidden')) return;
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    const focusInsidePop = Boolean(active && this._historyPopover?.contains(active));
    this._historyPopoverOpen = false;
    this._historyBtn?.classList.remove('active');
    this._historyBtn?.setAttribute('aria-expanded', 'false');
    if (this._historyPopover) {
      this._historyPopover.classList.add('hidden');
      this._historyPopover.innerHTML = '';
    }
    if (focusInsidePop) {
      this._historyBtn?.focus?.();
    }
  }

  private _positionHistoryPopover(): void {
    if (!this._historyPopover || !this._historyBtn) return;
    const vw = this._getViewportWidth();
    const vh =
      typeof window !== 'undefined' && Number.isFinite(window.innerHeight) ? window.innerHeight : 720;
    const popW = Math.min(304, Math.max(200, vw - 16));
    const rect = this._historyBtn.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const btnRight = rect.left + rect.width;
      const btnBottom = rect.top + rect.height;
      const left = Math.max(8, Math.min(vw - popW - 8, btnRight - popW));
      const spaceBelow = vh - btnBottom - 10;
      if (spaceBelow < 220 && rect.top > spaceBelow) {
        this._historyPopover.style.left = `${Math.round(left)}px`;
        this._historyPopover.style.top = 'auto';
        this._historyPopover.style.bottom = `${Math.round(Math.max(8, vh - rect.top + 6))}px`;
        this._historyPopover.style.maxHeight = `${Math.round(Math.max(140, Math.min(360, rect.top - 14)))}px`;
      } else {
        const top = Math.max(8, Math.min(vh - 180, btnBottom + 6));
        this._historyPopover.style.left = `${Math.round(left)}px`;
        this._historyPopover.style.top = `${Math.round(top)}px`;
        this._historyPopover.style.bottom = 'auto';
        this._historyPopover.style.maxHeight = `${Math.round(Math.max(140, Math.min(360, vh - top - 12)))}px`;
      }
    } else {
      this._historyPopover.style.left = '8px';
      this._historyPopover.style.top = '54px';
      this._historyPopover.style.bottom = 'auto';
      this._historyPopover.style.maxHeight = '';
    }
  }

  private _renderHistoryPopover(): void {
    if (!this._historyPopover) return;
    this._historyPopover.innerHTML = '';
    const timeline = this._store.getHistoryTimeline();
    const locked = this._store.isCreatorLocked;
    const currentIdx = timeline.find((e) => e.isCurrent)?.index ?? timeline.length - 1;

    const head = document.createElement('div');
    head.className = 'smw-history-popover-head';
    head.innerHTML = `
      <span class="smw-history-popover-title">History Timeline</span>
      <span class="smw-history-popover-meta">
        ${locked ? '<span class="smw-badge smw-history-readonly">Read-Only</span>' : ''}
        <span class="smw-badge">${timeline.length} ${timeline.length === 1 ? 'state' : 'states'}</span>
      </span>
    `;
    this._historyPopover.appendChild(head);

    const list = document.createElement('div');
    list.className = 'smw-history-list';
    for (const entry of timeline) {
      const isFuture = entry.index > currentIdx;
      const item = document.createElement('button');
      item.type = 'button';
      item.className = `smw-history-item${entry.isCurrent ? ' is-current' : ''}${isFuture ? ' is-future' : ''}`;
      item.setAttribute('data-testid', `history-entry-${entry.index}`);
      if (entry.isCurrent) {
        item.setAttribute('aria-current', 'step');
      }
      if (locked) {
        item.disabled = true;
        item.setAttribute('aria-disabled', 'true');
      }
      item.innerHTML = `
        <span class="smw-history-idx">#${entry.index}</span>
        <span class="smw-history-lbl">${escapeHtml(entry.label)}</span>
        <span class="smw-history-meta">${entry.entityCount} ent</span>
        ${entry.isCurrent ? '<span class="smw-history-badge">NOW</span>' : ''}
      `;
      item.addEventListener('click', () => {
        if (this._store.isCreatorLocked) {
          this.setSavedToast('Creator-protected phase is read-only.', 'warn');
          return;
        }
        if (entry.isCurrent) {
          this._actions.onUiClick?.();
          this._closeHistoryPopover();
          return;
        }
        const ok = this._store.jumpToHistory(entry.index);
        if (ok) {
          if (this._actions.onEntityAudioCue) this._actions.onEntityAudioCue('undo');
          else this._actions.onUiClick?.();
          this._closeHistoryPopover();
          this.setSavedToast(`Jumped to #${entry.index}: ${entry.label}`, 'ok');
        } else {
          this._actions.onUiClick?.();
        }
      });
      list.appendChild(item);
    }
    this._historyPopover.appendChild(list);
  }

  private _syncRailVisibility(): void {
    this._syncDrawerAriaAndScrim();
    this._scheduleWindowResize();
  }

  private _computeLeftSig(): string {
    const lockKey = this._store.isCreatorLocked ? ':locked' : '';
    const biomeKey = `:${resolveLevelBiomeId(this._store.level)}:${resolveLevelFluidKind(this._store.level)}`;
    if (this._leftTab === 'assets') {
      return `assets:${this._store.tool}:${this._store.activeBrushKind}:${this._assetSearch}${biomeKey}${lockKey}`;
    }
    if (this._leftTab === 'prefabs') {
      const selUsable = this._store.selection.some((r) => r.kind !== 'player_start' && r.kind !== 'last_star');
      return `prefabs:${this._store.tool}:${this._store.activePrefabId}:rev${getCustomPrefabsRevision()}:${selUsable}${lockKey}`;
    }
    if (this._leftTab === 'outline') {
      const selSig = this._store.selection.map((s) => `${s.kind}:${s.index}`).join(',');
      return `outline:${this._outlineSearch}:${selSig}:${this._store.undoStack.length}:${this._store.redoStack.length}:${this._store.level.id}:${this._store.level.screen_count}${biomeKey}${lockKey}`;
    }
    if (this._leftTab === 'layers') {
      return `layers:${JSON.stringify(this._store.layerVisible)}:${JSON.stringify(this._store.layerLocked)}${lockKey}`;
    }
    const a = this._store.analytics;
    const lvl = this._store.level;
    return `stats:${a.widthPx}:${a.totalCollectibles}:${a.totalEnemies}:${a.totalHazards}:${a.waterGapCount}:${a.difficultyScore}:${lvl.par_time}:${lvl.checkpoints?.length ?? 0}:${lvl.rails?.length ?? 0}:${Boolean(lvl.wonder_flower)}:${Boolean(lvl.wonder_seed)}:${Boolean(lvl.last_star)}${biomeKey}${lockKey}`;
  }

  private _renderLeftRailBody(): void {
    this._lastLeftSig = this._computeLeftSig();
    const prevScroll = this._leftBody.scrollTop;
    this._leftBody.innerHTML = '';
    this._outlineCountEl = null;
    this._outlineListEl = null;

    if (this._leftTab === 'assets') this._renderAssetsTab();
    else if (this._leftTab === 'prefabs') this._renderPrefabsTab();
    else if (this._leftTab === 'outline') this._renderOutlineTab();
    else if (this._leftTab === 'layers') this._renderLayersTab();
    else this._renderStatsTab();

    this._leftBody.scrollTop = prevScroll;
  }

  private _renderAssetsTab(): void {
    const locked = this._store.isCreatorLocked;
    // Tool Strip
    const toolStrip = document.createElement('div');
    toolStrip.className = 'smw-tool-strip';
    for (const tool of TOOL_SPECS) {
      const active = this._store.tool === tool.id;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `smw-tool-btn${active ? ' active' : ''}`;
      btn.title = `${tool.label} (${tool.hotkey})`;
      btn.setAttribute('aria-label', `${tool.label} Tool (${tool.hotkey})`);
      btn.setAttribute('aria-pressed', String(active));
      btn.setAttribute('data-testid', `tool-${tool.id}`);
      btn.innerHTML = `${tool.icon}<span>${tool.label}</span>`;
      if (locked && tool.id !== 'pan') {
        btn.disabled = true;
        btn.setAttribute('aria-disabled', 'true');
      }
      btn.addEventListener('click', () => {
        this._actions.onUiClick?.();
        this._store.setTool(tool.id);
      });
      toolStrip.appendChild(btn);
    }
    this._leftBody.appendChild(toolStrip);

    // Search Input
    const searchWrap = document.createElement('div');
    searchWrap.className = 'smw-search-wrap';
    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.className = 'smw-input smw-search-input';
    searchInput.placeholder = 'Filter 41 assets (e.g. track, sensor, coin)...';
    searchInput.value = this._assetSearch;
    searchInput.setAttribute('data-testid', 'input-asset-search');
    searchInput.addEventListener('input', () => {
      this._assetSearch = searchInput.value;
      this._renderAssetCategories(listWrap);
    });
    searchWrap.appendChild(searchInput);
    this._leftBody.appendChild(searchWrap);

    const listWrap = document.createElement('div');
    listWrap.className = 'smw-asset-categories';
    this._renderAssetCategories(listWrap);
    this._leftBody.appendChild(listWrap);
  }

  private _renderAssetCategories(container: HTMLElement): void {
    container.innerHTML = '';
    const q = this._assetSearch.trim().toLowerCase();
    const biomeId = resolveLevelBiomeId(this._store.level);
    const fluidKind = resolveLevelFluidKind(this._store.level);

    for (const cat of CATEGORY_ORDER) {
      const items = ENTITY_KINDS.map((k) => ENTITY_CATALOG[k]).filter((spec) => {
        if (spec.category !== cat.id) return false;
        if (!q) return true;
        const biomeLabel = resolveBiomeEntityLabel(spec.kind, spec.label, biomeId, fluidKind);
        return (
          spec.label.toLowerCase().includes(q) ||
          biomeLabel.toLowerCase().includes(q) ||
          spec.shortLabel.toLowerCase().includes(q) ||
          spec.kind.toLowerCase().includes(q) ||
          cat.label.toLowerCase().includes(q)
        );
      });
      if (items.length === 0) continue;

      const group = document.createElement('div');
      group.className = 'smw-cat-group';
      const isCollapsed = !q && this._collapsedCategories.has(cat.id);

      const header = document.createElement('button');
      header.type = 'button';
      header.className = 'smw-cat-header';
      header.setAttribute('aria-expanded', String(!isCollapsed));
      header.innerHTML = `<span>${cat.label}</span><span class="smw-cat-count">${items.length}${isCollapsed ? UI_ICONS.chevronRightSm : UI_ICONS.chevronDownSm}</span>`;
      header.addEventListener('click', () => {
        this._actions.onUiClick?.();
        if (this._collapsedCategories.has(cat.id)) this._collapsedCategories.delete(cat.id);
        else this._collapsedCategories.add(cat.id);
        this._renderAssetCategories(container);
      });
      group.appendChild(header);

      if (!isCollapsed) {
        const locked = this._store.isCreatorLocked;
        const grid = document.createElement('div');
        grid.className = 'smw-asset-grid';
        for (const spec of items) {
          const isArmed =
            this._store.activeBrushKind === spec.kind &&
            (this._store.tool === 'place' || this._store.tool === 'paint');
          const displayLabel = resolveBiomeEntityLabel(spec.kind, spec.label, biomeId, fluidKind);
          const accent = resolveBiomeEntityAccentColor(spec.kind, spec.accentColor, biomeId, fluidKind);
          const iconSvg = resolveBiomeEntityIconSvg(spec.kind, biomeId, fluidKind) ?? spec.iconSvg;
          const tile = document.createElement('button');
          tile.type = 'button';
          tile.className = `smw-asset-tile${isArmed ? ' active' : ''}`;
          tile.setAttribute('data-testid', `asset-${spec.kind}`);
          tile.title = `${displayLabel}${spec.hotkey ? ` (Key ${spec.hotkey})` : ''}`;
          tile.style.setProperty('--asset-accent', accent);
          if (locked) {
            tile.disabled = true;
            tile.setAttribute('aria-disabled', 'true');
          }
          tile.innerHTML = `
            <span class="smw-asset-svg">${iconSvg}</span>
            <span class="smw-asset-name">${escapeHtml(spec.shortLabel)}</span>
            ${spec.hotkey ? `<span class="smw-asset-hotkey">${spec.hotkey}</span>` : ''}
          `;
          tile.addEventListener('click', () => {
            this._actions.onUiClick?.();
            this._store.setActiveBrushKind(spec.kind);
            if (this._store.tool !== 'paint') {
              this._store.setTool('place');
            }
          });
          grid.appendChild(tile);
        }
        group.appendChild(grid);
      }

      container.appendChild(group);
    }
  }

  refreshLeftRail(): void {
    this._renderLeftRailBody();
  }

  private _renderPrefabsTab(): void {
    const locked = this._store.isCreatorLocked;
    // 1. One-Click Full Courses
    const recipesHeader = document.createElement('div');
    recipesHeader.className = 'smw-rail-section-head';
    recipesHeader.innerHTML = `<span>One-Click Full Courses</span><span class="smw-badge">${COURSE_RECIPES.length} recipes</span>`;
    this._leftBody.appendChild(recipesHeader);

    const recipesList = document.createElement('div');
    recipesList.className = 'smw-composer-list';
    for (const recipe of COURSE_RECIPES) {
      const card = document.createElement('div');
      card.className = 'smw-recipe-card';
      card.setAttribute('data-testid', `recipe-${recipe.id}`);
      const totalScreens = recipe.segments.reduce(
        (acc, segId) => acc + (COMPOSER_SEGMENTS.find((s) => s.id === segId)?.screens ?? 2),
        0,
      );
      card.innerHTML = `
        <div class="smw-prefab-head">
          <strong>${escapeHtml(recipe.name)}</strong>
          <span class="smw-badge">Lv ${recipe.difficulty} · ${recipe.parTime}s</span>
        </div>
        <p class="smw-prefab-desc">${escapeHtml(recipe.subtitle)}</p>
      `;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'smw-btn smw-btn-xs smw-btn-amber smw-full-btn';
      btn.textContent = `Generate ${totalScreens}-Screen Course`;
      btn.setAttribute('data-testid', `btn-recipe-${recipe.id}`);
      if (locked) {
        btn.disabled = true;
        btn.setAttribute('aria-disabled', 'true');
      }
      btn.addEventListener('click', () => {
        void this._store.generateCourseFromRecipe(recipe.id).then((generated) => {
          if (this._disposed) return;
          this._actions.onFitCourse();
          if (this._actions.onEntityAudioCue) this._actions.onEntityAudioCue('prefab');
          else this._actions.onUiClick?.();
          this.setSavedToast(`Generated "${generated.name}" (${generated.screen_count} screens)`, 'ok');
        });
      });
      card.appendChild(btn);
      recipesList.appendChild(card);
    }
    this._leftBody.appendChild(recipesList);

    // 2. Kishotenketsu Act Composer
    const actsHeader = document.createElement('div');
    actsHeader.className = 'smw-rail-section-head';
    actsHeader.innerHTML = `<span>Kishotenketsu Act Composer</span><span class="smw-badge">${COMPOSER_SEGMENTS.length} acts</span>`;
    this._leftBody.appendChild(actsHeader);

    const actsList = document.createElement('div');
    actsList.className = 'smw-composer-list';
    for (const seg of COMPOSER_SEGMENTS) {
      const card = document.createElement('div');
      card.className = 'smw-composer-card';
      card.setAttribute('data-testid', `composer-seg-${seg.id}`);
      card.style.setProperty('--composer-accent', seg.accentColor);
      card.innerHTML = `
        <div class="smw-composer-head">
          <span class="smw-composer-title-wrap">
            <span class="smw-composer-dot" style="background:${seg.accentColor}"></span>
            <strong>${escapeHtml(seg.name)}</strong>
          </span>
          <span class="smw-badge">${seg.screens} sc</span>
        </div>
        <div class="smw-composer-tag">${escapeHtml(seg.actTag)} · Lv ${seg.difficulty}</div>
        <p class="smw-prefab-desc">${escapeHtml(seg.subtitle)}</p>
      `;
      const appendBtn = document.createElement('button');
      appendBtn.type = 'button';
      appendBtn.className = 'smw-btn smw-btn-xs smw-btn-cyan smw-full-btn';
      appendBtn.textContent = '+ Append Act';
      appendBtn.setAttribute('data-testid', `btn-append-seg-${seg.id}`);
      if (locked) {
        appendBtn.disabled = true;
        appendBtn.setAttribute('aria-disabled', 'true');
      }
      appendBtn.addEventListener('click', () => {
        void this._store.appendComposerSegment(seg.id).then((res) => {
          if (this._disposed) return;
          const focusX = Math.round(res.startX + Math.min(360, (res.endX - res.startX) * 0.4));
          this._actions.onPanToX(focusX);
          if (this._actions.onEntityAudioCue) this._actions.onEntityAudioCue('prefab');
          else this._actions.onUiClick?.();
          const skippedNote = res.skippedGaps > 0 ? ` (${res.skippedGaps} gap skipped: 8 max)` : '';
          this.setSavedToast(
            `Appended ${seg.name} at ${res.startX}px (+${res.addedCount} items)${skippedNote}`,
            res.skippedGaps > 0 ? 'warn' : 'ok',
          );
        });
      });
      card.appendChild(appendBtn);
      actsList.appendChild(card);
    }
    this._leftBody.appendChild(actsList);

    const prefabOpts = {
      store: this._store,
      locked,
      lastCamXPx: this._lastCamXPx,
      onUiClick: this._actions.onUiClick,
      onEntityAudioCue: this._actions.onEntityAudioCue,
      onToast: (msg: string, variant?: 'default' | 'ok' | 'warn') => this.setSavedToast(msg, variant),
      onSaveSelectionAsPrefab: () => this._actions.onSaveCustomPrefab?.(this._store.selection),
      onRefresh: () => this._renderLeftRailBody(),
    };
    const lazyHost = document.createElement('div');
    this._leftBody.appendChild(lazyHost);
    void import('./customPrefabsUi').then(({ renderBuiltInPrefabsSection, renderCustomPrefabsSection }) => {
      if (this._disposed || this._leftTab !== 'prefabs' || !lazyHost.isConnected) return;
      renderCustomPrefabsSection(lazyHost, prefabOpts);
      renderBuiltInPrefabsSection(lazyHost, prefabOpts);
    });
  }

  private _renderOutlineTab(): void {
    const header = document.createElement('div');
    header.className = 'smw-outline-top';

    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.className = 'smw-input smw-search-input';
    searchInput.placeholder = 'Filter by name, S1..S20, #id...';
    searchInput.value = this._outlineSearch;
    searchInput.setAttribute('data-testid', 'outline-search-input');

    const countBadge = document.createElement('span');
    countBadge.className = 'smw-badge smw-outline-count';
    countBadge.setAttribute('data-testid', 'outline-count-badge');

    const listEl = document.createElement('div');
    listEl.className = 'smw-outline-list';
    listEl.setAttribute('data-testid', 'outline-list');

    this._outlineCountEl = countBadge;
    this._outlineListEl = listEl;

    searchInput.addEventListener('input', () => {
      this._outlineSearch = searchInput.value;
      this._refreshOutlineList();
    });

    header.append(searchInput, countBadge);
    this._leftBody.append(header, listEl);
    this._refreshOutlineList();
  }

  private _syncOutlineSelection(): void {
    const selSet = new Set<string>();
    for (let i = 0; i < this._store.selection.length; i += 1) {
      const s = this._store.selection[i];
      selSet.add(`${s.kind}:${s.index}`);
    }
    this._outlineRowMap.forEach((row, key) => {
      row.classList.toggle('active', selSet.has(key));
    });
  }

  private _refreshOutlineList(): void {
    if (!this._outlineListEl || !this._outlineCountEl) return;
    const biomeId = resolveLevelBiomeId(this._store.level);
    const fluidKind = resolveLevelFluidKind(this._store.level);
    const structKey = `${this._store.levelVersion}|${this._outlineSearch}|${biomeId}|${fluidKind}`;
    if (structKey === this._lastOutlineStructKey && this._outlineListEl.childElementCount > 0) {
      this._syncOutlineSelection();
      return;
    }
    this._lastOutlineStructKey = structKey;
    this._outlineRowMap.clear();
    const matches = searchEntities(this._store.level, this._outlineSearch);
    this._outlineCountEl.textContent = `${matches.length} ${matches.length === 1 ? 'item' : 'items'}`;
    this._outlineListEl.innerHTML = '';

    if (matches.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'smw-empty-state smw-outline-empty';
      empty.textContent = 'No matching entities in course.';
      this._outlineListEl.appendChild(empty);
      return;
    }

    const MAX_RENDER = 400;
    const slice = matches.slice(0, MAX_RENDER);
    const selSet = new Set<string>();
    for (let i = 0; i < this._store.selection.length; i += 1) {
      const s = this._store.selection[i];
      selSet.add(`${s.kind}:${s.index}`);
    }
    for (const item of slice) {
      const spec = ENTITY_CATALOG[item.kind];
      const accent = resolveBiomeEntityAccentColor(
        item.kind,
        spec?.accentColor ?? '#ffb938',
        biomeId,
        fluidKind,
      );
      const iconSvg = resolveBiomeEntityIconSvg(item.kind, biomeId, fluidKind) ?? spec?.iconSvg ?? '';
      const rowKey = `${item.ref.kind}:${item.ref.index}`;
      const isSelected = selSet.has(rowKey);
      const row = document.createElement('button');
      row.type = 'button';
      row.className = `smw-outline-item${isSelected ? ' active' : ''}`;
      row.setAttribute('data-testid', `outline-item-${item.kind}-${item.ref.index}`);
      row.title = item.summary;
      row.innerHTML = `
        <span class="smw-outline-icon" style="--item-accent:${accent}">${iconSvg}</span>
        <span class="smw-outline-main">
          <span class="smw-outline-label">${escapeHtml(item.label)}</span>
          <span class="smw-outline-coords">(${item.xPx}, ${item.yPx})</span>
        </span>
        <span class="smw-outline-screen">S${item.screenIndex}</span>
      `;
      row.addEventListener('click', (ev) => {
        this._actions.onUiClick?.();
        if (ev.shiftKey || ev.metaKey || ev.ctrlKey) {
          this._store.toggleSelection(item.ref);
        } else {
          this._store.setSelection([item.ref]);
          this._actions.onFocusEntity(item.ref);
        }
      });
      this._outlineRowMap.set(rowKey, row);
      this._outlineListEl.appendChild(row);
    }

    if (matches.length > MAX_RENDER) {
      const note = document.createElement('div');
      note.className = 'smw-rail-note';
      note.textContent = `Showing first ${MAX_RENDER} of ${matches.length} matches. Narrow filter above.`;
      this._outlineListEl.appendChild(note);
    }
  }

  private _renderLayersTab(): void {
    const list = document.createElement('div');
    list.className = 'smw-layer-list';

    for (const layerId of ALL_LAYERS) {
      const visible = this._store.layerVisible[layerId];
      const locked = this._store.layerLocked[layerId];

      const row = document.createElement('div');
      row.className = `smw-layer-row${!visible ? ' is-hidden' : ''}${locked ? ' is-locked' : ''}`;

      const nameEl = document.createElement('span');
      nameEl.className = 'smw-layer-name';
      nameEl.textContent = LAYER_LABELS[layerId];

      const visBtn = document.createElement('button');
      visBtn.type = 'button';
      visBtn.className = `smw-btn smw-btn-xs${visible ? ' active' : ''}`;
      visBtn.textContent = visible ? 'Eye' : 'Off';
      visBtn.title = 'Toggle Layer Visibility';
      visBtn.setAttribute('data-testid', `layer-vis-${layerId}`);
      visBtn.addEventListener('click', () => {
        this._actions.onUiClick?.();
        this._store.setLayerVisible(layerId, !this._store.layerVisible[layerId]);
      });

      const creatorLocked = this._store.isCreatorLocked;
      const lockBtn = document.createElement('button');
      lockBtn.type = 'button';
      lockBtn.className = `smw-btn smw-btn-xs${locked ? ' smw-btn-amber' : ''}`;
      lockBtn.textContent = locked ? 'Locked' : 'Lock';
      lockBtn.title = 'Toggle Layer Lock';
      lockBtn.setAttribute('data-testid', `layer-lock-${layerId}`);
      lockBtn.disabled = creatorLocked;
      lockBtn.setAttribute('aria-disabled', String(creatorLocked));
      lockBtn.addEventListener('click', () => {
        this._actions.onUiClick?.();
        this._store.setLayerLocked(layerId, !this._store.layerLocked[layerId]);
      });

      const selAllBtn = document.createElement('button');
      selAllBtn.type = 'button';
      selAllBtn.className = 'smw-btn smw-btn-xs';
      selAllBtn.textContent = 'All';
      selAllBtn.title = 'Select all entities in this layer';
      selAllBtn.setAttribute('data-testid', `layer-select-${layerId}`);
      selAllBtn.disabled =
        creatorLocked ||
        locked ||
        layerId === 'physics_arcs' ||
        layerId === 'validation' ||
        layerId === 'ghost_trail' ||
        layerId === 'death_heatmap';
      selAllBtn.setAttribute('aria-disabled', String(selAllBtn.disabled));
      selAllBtn.addEventListener('click', () => {
        this._actions.onUiClick?.();
        this._store.selectAllInLayer(layerId);
      });

      row.append(nameEl, visBtn, lockBtn, selAllBtn);
      list.appendChild(row);
    }

    this._leftBody.appendChild(list);
  }

  private _renderStatsTab(): void {
    const a = this._store.analytics;
    const lvl = this._store.level;

    const wrap = document.createElement('div');
    wrap.className = 'smw-stats-panel';

    const gapRatio = Math.min(100, Math.round((a.waterGapCount / a.waterGapMax) * 100));
    const gapOver = a.waterGapCount > a.waterGapMax;

    wrap.innerHTML = `
      <div class="smw-stat-card">
        <div class="smw-stat-row"><span>Course Width</span><strong>${a.widthPx}px (${a.widthMeters}m · ${lvl.screen_count} sc)</strong></div>
        <div class="smw-stat-row"><span>Difficulty</span><strong>${a.difficultyScore}/100 · ${escapeHtml(a.difficultyLabel)}</strong></div>
        <div class="smw-stat-row"><span>Est. Par Time</span><strong>${a.estimatedParSec}s (Cur: ${lvl.par_time}s)</strong></div>
      </div>

      <div class="smw-stat-card">
        <div class="smw-stat-row">
          <span>${escapeHtml(resolveFluidGapStatsLabel(resolveLevelFluidKind(lvl)))}</span>
          <strong class="${gapOver ? 'text-danger' : ''}">${a.waterGapCount} / ${a.waterGapMax}</strong>
        </div>
        <div class="smw-meter">
          <div class="smw-meter-fill${gapOver ? ' danger' : ''}" style="width:${gapRatio}%"></div>
        </div>
      </div>

      <div class="smw-stat-grid">
        <div class="smw-stat-pill"><span>Coins</span><strong>${a.totalCoins}</strong></div>
        <div class="smw-stat-pill"><span>Heal Stars</span><strong>${a.totalStars}</strong></div>
        <div class="smw-stat-pill"><span>Whimsy Coins</span><strong>${a.totalWonderCoins}</strong></div>
        <div class="smw-stat-pill"><span>Enemies</span><strong>${a.totalEnemies}</strong></div>
        <div class="smw-stat-pill"><span>Hazards</span><strong>${a.totalHazards}</strong></div>
        <div class="smw-stat-pill"><span>Collectibles</span><strong>${a.totalCollectibles}</strong></div>
      </div>
    `;

    const applyParBtn = document.createElement('button');
    applyParBtn.type = 'button';
    applyParBtn.className = 'smw-btn smw-btn-sm smw-btn-amber';
    applyParBtn.textContent = `Set Par Time = ${a.estimatedParSec}s`;
    if (this._store.isCreatorLocked) {
      applyParBtn.disabled = true;
      applyParBtn.setAttribute('aria-disabled', 'true');
    }
    applyParBtn.addEventListener('click', () => {
      this._actions.onUiClick?.();
      this._store.applyEstimatedParTime();
      this.setSavedToast(`Par time updated to ${a.estimatedParSec}s`, 'ok');
    });
    wrap.appendChild(applyParBtn);

    // Kishotenketsu intensity chart
    const chartCard = document.createElement('div');
    chartCard.className = 'smw-stat-card';
    chartCard.innerHTML = `<div class="smw-insp-section-title">Kishotenketsu Pacing Intensity</div>`;
    const barsRow = document.createElement('div');
    barsRow.className = 'smw-pacing-bars';

    a.screenIntensity.forEach((pct, idx) => {
      const col = document.createElement('button');
      col.type = 'button';
      col.className = 'smw-pacing-col';
      col.title = `Screen S${idx + 1}: ${pct}% intensity (Click to pan)`;
      const hPct = Math.max(8, pct);
      col.innerHTML = `<span class="smw-pacing-bar-wrap"><span class="smw-pacing-bar" style="height:${hPct}%"></span></span><span class="smw-pacing-lbl">S${idx + 1}</span>`;
      col.addEventListener('click', () => {
        this._actions.onUiClick?.();
        this._actions.onPanToX(idx * 400 + 200);
      });
      barsRow.appendChild(col);
    });

    chartCard.appendChild(barsRow);
    wrap.appendChild(chartCard);
    renderPacingAndReachabilitySection(wrap, lvl, (xPx) => this._actions.onPanToX(xPx));

    // Course Balance Report Summary Card
    const report = this._store.computeBalanceReport();
    const okCnt = report.filter((r) => r.status === 'ok').length;
    const warnCnt = report.filter((r) => r.status === 'warn').length;
    const tipCnt = report.filter((r) => r.status === 'tip').length;

    const balanceCard = document.createElement('div');
    balanceCard.className = 'smw-stat-card smw-balance-mini-card';
    balanceCard.setAttribute('data-testid', 'stats-balance-summary');

    const balHead = document.createElement('div');
    balHead.className = 'smw-insp-section-title-row';
    balHead.innerHTML = `<span class="smw-insp-section-title">Balance Report</span>`;

    const countsEl = document.createElement('div');
    countsEl.className = 'smw-balance-counts';
    countsEl.innerHTML = `
      <span class="smw-bal-pill status-ok">${UI_ICONS.checkSm}<span>${okCnt} OK</span></span>
      ${warnCnt > 0 ? `<span class="smw-bal-pill status-warn">${UI_ICONS.warnTriangle}<span>${warnCnt} Warn</span></span>` : ''}
      ${tipCnt > 0 ? `<span class="smw-bal-pill status-tip">${UI_ICONS.infoCircle}<span>${tipCnt} Tip</span></span>` : ''}
    `;
    balHead.appendChild(countsEl);
    balanceCard.appendChild(balHead);

    const chipsWrap = document.createElement('div');
    chipsWrap.className = 'smw-balance-chip-list';
    for (const item of report) {
      const chip = document.createElement('div');
      chip.className = `smw-bal-chip status-${item.status}`;
      chip.title = item.message;
      const icon =
        item.status === 'ok'
          ? UI_ICONS.checkSm
          : item.status === 'warn'
            ? UI_ICONS.warnTriangle
            : UI_ICONS.infoCircle;
      chip.innerHTML = `${icon}<span>${escapeHtml(item.category)}</span>`;
      chipsWrap.appendChild(chip);
    }
    balanceCard.appendChild(chipsWrap);

    const openValBtn = document.createElement('button');
    openValBtn.type = 'button';
    openValBtn.className = 'smw-btn smw-btn-sm smw-btn-cyan';
    openValBtn.textContent = 'Open Balance & Validator';
    openValBtn.setAttribute('data-testid', 'btn-open-balance-validator');
    openValBtn.addEventListener('click', () => {
      this._actions.onUiClick?.();
      this.openModal('validator');
    });
    balanceCard.appendChild(openValBtn);

    wrap.appendChild(balanceCard);
    this._leftBody.appendChild(wrap);
  }

  // -------------------------------------------------------------------------
  // Store Sync
  // -------------------------------------------------------------------------

  private _syncLockUi(): void {
    const locked = this._store.isCreatorLocked;
    const author = (this._store.level.creatorName ?? '').trim();
    const onboardDismissed = readOnboardDismissed();
    const lockUiKey = `${locked ? 1 : 0}|${this._playtestActive ? 1 : 0}|${onboardDismissed ? 1 : 0}|${author}`;
    if (lockUiKey === this._lastLockUiKey) return;
    this._lastLockUiKey = lockUiKey;

    this._shell.classList.toggle('is-creator-locked', locked);

    if (this._lockBanner) {
      this._lockBanner.classList.toggle('hidden', !locked);
      this._lockBannerTitle.textContent = author
        ? `Creator-Protected Phase · Created by ${author}`
        : 'Creator-Protected Phase';
      this._lockBannerPlayBtn.textContent = this._playtestActive ? 'Stop Play' : 'Play This Phase';
      this._lockBannerPlayBtn.className = this._playtestActive
        ? 'smw-btn smw-btn-xs smw-btn-danger'
        : 'smw-btn smw-btn-xs smw-btn-emerald';
    }

    if (this._onboardStrip) {
      this._onboardStrip.classList.toggle('hidden', locked || onboardDismissed);
    }

    if (this._lockOverlay) {
      const showOverlay = locked && !this._playtestActive;
      this._lockOverlay.classList.toggle('hidden', !showOverlay);
      if (author) {
        this._lockAttributionEl.textContent = `Created by ${author}`;
        this._lockAttributionEl.classList.remove('hidden');
      } else {
        this._lockAttributionEl.textContent = '';
        this._lockAttributionEl.classList.add('hidden');
      }
      if (!locked && this._lockUnlockErrEl) {
        this._lockUnlockErrEl.textContent = '';
        this._lockUnlockErrEl.classList.add('hidden');
      }
    }

    if (this._nameInput) this._nameInput.disabled = locked;
    if (this._templatesBtn) {
      this._templatesBtn.disabled = locked;
      this._templatesBtn.setAttribute('aria-disabled', String(locked));
    }
    if (this._saveBtn) {
      this._saveBtn.disabled = locked;
      this._saveBtn.setAttribute('aria-disabled', String(locked));
    }
    if (this._mood3dSelect) {
      this._mood3dSelect.disabled = locked;
      this._mood3dSelect.setAttribute('aria-disabled', String(locked));
    }
  }

  private _syncFromStore(): void {
    const lvl = this._store.level;
    const locked = this._store.isCreatorLocked;

    if (document.activeElement !== this._nameInput) {
      this._nameInput.value = lvl.name;
    }

    const undoBlocked = locked || !this._store.canUndo;
    const redoBlocked = locked || !this._store.canRedo;
    this._undoBtn.disabled = undoBlocked;
    this._undoBtn.setAttribute('aria-disabled', String(undoBlocked));
    this._redoBtn.disabled = redoBlocked;
    this._redoBtn.setAttribute('aria-disabled', String(redoBlocked));

    if (this._historyCountEl) {
      this._historyCountEl.textContent = String(this._store.undoStack.length + 1 + this._store.redoStack.length);
    }
    if (this._historyPopoverOpen) {
      this._renderHistoryPopover();
    }

    this._syncLockUi();

    const gStr = String(this._store.snapToGrid ? this._store.gridSizePx : 0);
    if (this._gridSelect.value !== gStr) {
      this._gridSelect.value = gStr;
    }

    const guidesOn = Boolean(this._store.smartGuides);
    this._smartGuidesBtn.classList.toggle('active', guidesOn);
    this._smartGuidesBtn.setAttribute('aria-pressed', String(guidesOn));

    const moodVal = lvl.defaultLighting ?? 'sunny';
    if (this._mood3dSelect.value !== moodVal) {
      this._mood3dSelect.value = moodVal;
    }

    // Validator Pill
    this._syncMuteButton();
    const issues = this._store.validation.issues;
    let errors = 0;
    let warnings = 0;
    for (let i = 0; i < issues.length; i += 1) {
      if (issues[i].severity === 'error') errors += 1;
      else if (issues[i].severity === 'warning') warnings += 1;
    }
    const valPillKey = `${errors}:${warnings}`;
    if (valPillKey !== this._lastValidatorPillKey) {
      this._lastValidatorPillKey = valPillKey;
      if (errors > 0) {
        this._validatorBtn.dataset.state = 'error';
        this._validatorBtn.innerHTML = `${UI_ICONS.errorCircle}<span>${errors} Err${warnings > 0 ? ` · ${warnings} Warn` : ''}</span>`;
      } else if (warnings > 0) {
        this._validatorBtn.dataset.state = 'warn';
        this._validatorBtn.innerHTML = `${UI_ICONS.warnTriangle}<span>${warnings} Warn</span>`;
      } else {
        this._validatorBtn.dataset.state = 'valid';
        this._validatorBtn.innerHTML = `${UI_ICONS.check}<span>Valid</span>`;
      }
    }

    // Refresh Left Rail only when its visible signature changed & search isn't focused
    const searchFocused =
      typeof document !== 'undefined' &&
      document.activeElement !== null &&
      this._leftBody.contains(document.activeElement) &&
      document.activeElement.tagName === 'INPUT';
    const nextLeftSig = this._computeLeftSig();
    if (this._leftTab === 'outline' && this._outlineListEl?.isConnected) {
      if (nextLeftSig !== this._lastLeftSig) {
        this._lastLeftSig = nextLeftSig;
        this._refreshOutlineList();
      }
    } else if (!searchFocused && nextLeftSig !== this._lastLeftSig) {
      this._renderLeftRailBody();
    }

    if (this._activeModal === 'validator') {
      this._renderValidatorModal();
    } else if (this._lastKnownLocked !== locked) {
      if (this._activeModal === 'library') this._renderLibraryModal();
      else if (this._activeModal === 'share') void this._renderShareModal();
    }
    this._lastKnownLocked = locked;
  }

  // -------------------------------------------------------------------------
  // Split Handle Drag
  // -------------------------------------------------------------------------

  private _onSplitPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 || this._viewMode !== 'split') return;
    e.preventDefault();
    this._splitting = true;
    this._splitHandle.classList.add('dragging');
  };

  private _splitResizeRaf: number | null = null;

  private _onSplitPointerMove = (e: PointerEvent): void => {
    if (!this._splitting) return;
    const rect = this._splitContainer.getBoundingClientRect();
    const isStacked = this._getViewportWidth() < STACKED_SPLIT_BREAKPOINT_PX;
    if (isStacked) {
      if (rect.height <= 0) return;
      const ratio = Math.max(0.22, Math.min(0.78, (e.clientY - rect.top) / rect.height));
      this._splitRatio = ratio;
      this._splitContainer.style.setProperty('--smw-split-pct', `${(ratio * 100).toFixed(2)}%`);
    } else {
      if (rect.width <= 0) return;
      const ratio = Math.max(0.22, Math.min(0.78, (e.clientX - rect.left) / rect.width));
      this._splitRatio = ratio;
      this._splitContainer.style.setProperty('--smw-split-pct', `${(ratio * 100).toFixed(2)}%`);
    }
    if (this._splitResizeRaf === null && typeof requestAnimationFrame === 'function') {
      this._splitResizeRaf = requestAnimationFrame(() => {
        this._splitResizeRaf = null;
        window.dispatchEvent(new Event('resize'));
      });
    }
  };

  private _onSplitPointerUp = (): void => {
    if (!this._splitting) return;
    this._splitting = false;
    this._splitHandle.classList.remove('dragging');
    if (this._splitResizeRaf !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this._splitResizeRaf);
      this._splitResizeRaf = null;
    }
    this._actions.onLayoutChange?.({ splitRatio: this._splitRatio });
    window.dispatchEvent(new Event('resize'));
  };

  private _onGlobalPointerDown = (e: PointerEvent): void => {
    const target = e.target as Node | null;
    if (!this._contextMenuEl.classList.contains('hidden')) {
      if (target && !this._contextMenuEl.contains(target)) {
        this.closeContextMenu();
      }
    }
    if (this._historyPopoverOpen) {
      const inPop = target ? this._historyPopover.contains(target) : false;
      const inBtn = target ? this._historyBtn.contains(target) : false;
      if (!inPop && !inBtn) {
        this._closeHistoryPopover();
      }
    }
  };

  private _onGlobalKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Tab' && this._activeModal !== null && !this._modalBackdrop.classList.contains('hidden')) {
      const focusables = this._getFocusableElements(this._modalBackdrop);
      e.preventDefault();
      e.stopPropagation();
      if (focusables.length === 0) return;
      const active = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
      const currentIdx = active ? focusables.indexOf(active) : -1;
      if (e.shiftKey) {
        const prevIdx = currentIdx <= 0 ? focusables.length - 1 : currentIdx - 1;
        focusables[prevIdx]?.focus?.();
      } else {
        const nextIdx = currentIdx < 0 || currentIdx >= focusables.length - 1 ? 0 : currentIdx + 1;
        focusables[nextIdx]?.focus?.();
      }
      return;
    }
    if (e.key === 'Escape') {
      if (this.isStartHubOpen()) {
        e.preventDefault();
        e.stopPropagation();
        this.closeStartHub();
        return;
      }
      if (!this._contextMenuEl.classList.contains('hidden')) {
        e.preventDefault();
        e.stopPropagation();
        this.closeContextMenu();
        return;
      }
      if (this._historyPopoverOpen) {
        e.preventDefault();
        e.stopPropagation();
        this._closeHistoryPopover();
        return;
      }
      if (this._activeModal !== null) {
        e.preventDefault();
        e.stopPropagation();
        this.openModal(null);
        return;
      }
      if (
        !this._playtestActive &&
        this._getViewportWidth() < DRAWER_BREAKPOINT_PX &&
        (!this._leftCollapsed || !this._rightCollapsed)
      ) {
        e.preventDefault();
        e.stopPropagation();
        this.closeDrawers();
      }
    }
  };

  // -------------------------------------------------------------------------
  // Modals: Library, Share/QR, Validator, Palette, Shortcuts
  // -------------------------------------------------------------------------

  navigateModalFocus(dir: 'prev' | 'next'): void {
    if (this._activeModal === null || this._modalBackdrop.classList.contains('hidden')) return;
    const focusables = this._getFocusableElements(this._modalBackdrop);
    if (focusables.length === 0) return;
    const active = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
    const prevIdx = active ? focusables.indexOf(active) : -1;
    const nextIdx =
      prevIdx < 0
        ? dir === 'next' ? 0 : focusables.length - 1
        : (prevIdx + (dir === 'next' ? 1 : -1) + focusables.length) % focusables.length;
    for (let i = 0; i < focusables.length; i++) {
      focusables[i].classList?.remove?.('smw-pad-focus');
    }
    const target = focusables[nextIdx];
    target?.classList?.add?.('smw-pad-focus');
    target?.focus?.();
    target?.scrollIntoView?.({ block: 'nearest' });
  }

  activateModalFocusedElement(): void {
    if (this._activeModal === null || this._modalBackdrop.classList.contains('hidden')) return;
    const focusables = this._getFocusableElements(this._modalBackdrop);
    if (focusables.length === 0) return;
    const active = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
    const el = active && focusables.includes(active) ? active : focusables[0];
    const tag = el.tagName?.toUpperCase() ?? '';
    if (tag === 'SELECT') {
      const sel = el as HTMLSelectElement;
      if (sel.options && sel.options.length > 0) {
        sel.selectedIndex = (sel.selectedIndex + 1) % sel.options.length;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return;
    }
    if ((tag === 'INPUT' || tag === 'TEXTAREA') && (el as HTMLInputElement).type !== 'checkbox' && (el as HTMLInputElement).type !== 'button') {
      el.focus?.();
      const bridge = getPlatformBridge();
      if (bridge.isDesktop) {
        const r = el.getBoundingClientRect();
        void bridge.showFloatingGamepadTextInput({
          mode: tag === 'TEXTAREA' ? 'multi' : (el as HTMLInputElement).type === 'number' ? 'numeric' : 'single',
          x: r.x,
          y: r.y,
          width: r.width,
          height: r.height,
        });
      }
      return;
    }
    el.click?.();
  }

  cycleModalTab(delta: -1 | 1): void {
    if (this._activeModal === null || this._modalBackdrop.classList.contains('hidden')) return;
    const tabs = Array.from(
      this._modalBackdrop.querySelectorAll?.('[role="tab"], .smw-lib-tab, .smw-tab-btn') ?? [],
    ) as HTMLElement[];
    if (tabs.length < 2) return;
    const curIdx = tabs.findIndex(
      (t) => t.classList?.contains('active') || t.getAttribute?.('aria-selected') === 'true',
    );
    const nextIdx = curIdx < 0 ? 0 : (curIdx + delta + tabs.length) % tabs.length;
    const target = tabs[nextIdx];
    target.click?.();
    const updatedTabs = Array.from(
      this._modalBackdrop.querySelectorAll?.('[role="tab"], .smw-lib-tab, .smw-tab-btn') ?? [],
    ) as HTMLElement[];
    const ref = updatedTabs[nextIdx] ?? target;
    ref?.classList?.add?.('smw-pad-focus');
    ref?.focus?.();
  }

  private _getFocusableElements(container: HTMLElement): HTMLElement[] {
    const result: HTMLElement[] = [];
    const walk = (node: HTMLElement): void => {
      const children = node.children;
      if (!children) return;
      for (let i = 0; i < children.length; i++) {
        const el = children[i] as HTMLElement;
        if (!el) continue;
        if (
          el.classList?.contains('hidden') ||
          el.hidden === true ||
          el.getAttribute?.('aria-hidden') === 'true'
        ) {
          continue;
        }
        const tag = el.tagName?.toUpperCase() ?? '';
        const isDisabled =
          Boolean((el as HTMLButtonElement).disabled) || el.getAttribute?.('disabled') !== null;
        const tabIdxAttr = el.getAttribute?.('tabindex');
        const hasExplicitFocusableTab = tabIdxAttr !== null && tabIdxAttr !== '-1';
        const isNativeFocusable =
          tag === 'BUTTON' ||
          tag === 'SELECT' ||
          tag === 'TEXTAREA' ||
          (tag === 'INPUT' && (el as HTMLInputElement).type !== 'hidden' && el.getAttribute?.('type') !== 'hidden') ||
          (tag === 'A' && Boolean(el.getAttribute?.('href') || (el as HTMLAnchorElement).href));
        if (!isDisabled && tabIdxAttr !== '-1' && (isNativeFocusable || hasExplicitFocusableTab)) {
          result.push(el);
        }
        walk(el);
      }
    };
    walk(container);
    return result;
  }

  private _focusInitialModalElement(preferPrimaryInput = false): void {
    const focusables = this._getFocusableElements(this._modalBackdrop);
    let target: HTMLElement | null = null;
    if (preferPrimaryInput) {
      target =
        focusables.find((el) => {
          const tag = el.tagName?.toUpperCase();
          return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
        }) ?? null;
    }
    if (!target) {
      target = this._activeModalCloseBtn ?? focusables[0] ?? null;
    }
    target?.focus?.();
  }

  private _createModalShell(title: string, testId: string, extraClass = ''): {
    dialog: HTMLElement;
    body: HTMLElement;
  } {
    const titleId = `smw-modal-title-${++this._modalTitleSeq}`;
    const dialog = document.createElement('div');
    dialog.className = `smw-modal ${extraClass}`.trim();
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', titleId);
    dialog.setAttribute('tabindex', '-1');
    dialog.setAttribute('data-testid', testId);

    const header = document.createElement('div');
    header.className = 'smw-modal-header';
    const h2 = document.createElement('h2');
    h2.id = titleId;
    h2.textContent = title;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'smw-btn smw-btn-icon';
    closeBtn.innerHTML = UI_ICONS.closeX;
    closeBtn.title = 'Close (Esc)';
    closeBtn.setAttribute('aria-label', 'Close dialog');
    closeBtn.setAttribute('data-testid', 'modal-close');
    closeBtn.addEventListener('click', () => {
      this._actions.onUiClick?.();
      this.openModal(null);
    });
    this._activeModalCloseBtn = closeBtn;
    header.append(h2, closeBtn);

    const body = document.createElement('div');
    body.className = 'smw-modal-body';

    dialog.append(header, body);
    this._modalBackdrop.appendChild(dialog);
    return { dialog, body };
  }

  private _modalHost(): StudioModalHost {
    const self = this;
    const state = {
      get libraryTab() { return self._libraryTab; },
      set libraryTab(v) { self._libraryTab = v; },
      get libraryWorldFilter() { return self._libraryWorldFilter; },
      set libraryWorldFilter(v) { self._libraryWorldFilter = v; },
      get workshopSort() { return self._workshopSort; },
      set workshopSort(v) { self._workshopSort = v; },
      get workshopBiome() { return self._workshopBiome; },
      set workshopBiome(v) { self._workshopBiome = v; },
      get workshopKind() { return self._workshopKind; },
      set workshopKind(v) { self._workshopKind = v; },
      get workshopDifficulty() { return self._workshopDifficulty; },
      set workshopDifficulty(v) { self._workshopDifficulty = v; },
      get workshopSearch() { return self._workshopSearch; },
      set workshopSearch(v) { self._workshopSearch = v; },
      get workshopPage() { return self._workshopPage; },
      set workshopPage(v) { self._workshopPage = v; },
      get workshopItems() { return self._workshopItems; },
      set workshopItems(v) { self._workshopItems = v; },
      get workshopHasMore() { return self._workshopHasMore; },
      set workshopHasMore(v) { self._workshopHasMore = v; },
      get draftPackId() { return self._draftPackId; },
      set draftPackId(v) { self._draftPackId = v; },
      get draftPackName() { return self._draftPackName; },
      set draftPackName(v) { self._draftPackName = v; },
      get draftPackSharedLives() { return self._draftPackSharedLives; },
      set draftPackSharedLives(v) { self._draftPackSharedLives = v; },
      get draftPackScorePerLife() { return self._draftPackScorePerLife; },
      set draftPackScorePerLife(v) { self._draftPackScorePerLife = v; },
      get draftPackWorkshopFileId() { return self._draftPackWorkshopFileId; },
      set draftPackWorkshopFileId(v) { self._draftPackWorkshopFileId = v; },
      get draftPackStages() { return self._draftPackStages; },
      set draftPackStages(v) { self._draftPackStages = v; },
      get packImportErrMsg() { return self._packImportErrMsg; },
      set packImportErrMsg(v) { self._packImportErrMsg = v; },
      get shareUse3dShot() { return self._shareUse3dShot; },
      set shareUse3dShot(v) { self._shareUse3dShot = v; },
    };
    return {
      store: this._store,
      actions: this._actions,
      state,
      icons: UI_ICONS,
      modalBackdrop: this._modalBackdrop,
      isDisposed: () => this._disposed,
      getActiveModal: () => this._activeModal,
      get3dStatus: () => this._3dStatus,
      openModal: (which) => this.openModal(which),
      renderLibraryModal: () => this._renderLibraryModal(),
      renderShareModal: () => this._renderShareModal(),
      setSavedToast: (msg, variant) => this.setSavedToast(msg, variant),
      makeTopBtn: (label, testId, onClick, cls) => this._makeTopBtn(label, testId, onClick, cls),
      createModalShell: (title, testId, extraClass) => this._createModalShell(title, testId, extraClass),
      buildDraftPack: (forSave = false) => this._buildDraftPack(forSave),
    };
  }

  private _renderLibraryModal(): void {
    void import('./modals/libraryModal').then(({ renderLibraryModal: renderLibraryModalView }) => {
      if (this._disposed || this._activeModal !== 'library') return;
      renderLibraryModalView(this._modalHost());
      this._focusInitialModalElement(false);
    });
  }

  private _buildDraftPack(forSave = false): CoursePack {
    return buildDraftCoursePack(this._modalHost(), forSave);
  }

  private async _renderShareModal(): Promise<void> {
    const { renderShareModal: renderShareModalView } = await import('./modals/shareModal');
    if (this._disposed || this._activeModal !== 'share') return;
    await renderShareModalView(this._modalHost());
  }

  private _renderValidatorModal(): void {
    void import('./modals/validatorModal').then(({ renderValidatorModal: renderValidatorModalView }) => {
      if (this._disposed || this._activeModal !== 'validator') return;
      renderValidatorModalView(this._modalBackdrop, {
        store: this._store,
        actions: this._actions,
        icons: UI_ICONS,
        createModalShell: (title, testId, extraClass) => this._createModalShell(title, testId, extraClass),
        openModal: (which) => this.openModal(which),
        setSavedToast: (msg, variant) => this.setSavedToast(msg, variant),
      });
      this._focusInitialModalElement(false);
    });
  }

  private _renderPaletteModal(): void {
    void import('./modals/commandPaletteModal').then(({ renderCommandPaletteModal }) => {
      if (this._disposed || this._activeModal !== 'palette') return;
      renderCommandPaletteModal(this._modalBackdrop, {
        store: this._store,
        actions: this._actions,
        cameraPresetButtons: CAMERA_PRESET_BUTTONS,
        getMotionSim: () => this._motionSim,
        setMotionSim: (next) => this.setMotionSim(next),
        getWonderPreview: () => this._wonderPreview,
        setWonderPreview: (next) => this.setWonderPreview(next),
        getRulersVisible: () => this._rulersVisible,
        setRulersVisible: (next) => this.setRulersVisible(next),
        setViewMode: (mode) => this.setViewMode(mode),
        setCameraPreset: (id) => this.setCameraPreset(id),
        toggleMute: () => {
          const next = this._actions.onToggleMute ? this._actions.onToggleMute() : !this._localMuted;
          this._localMuted = next;
          this._syncMuteButton();
        },
        openLibraryTab: (tab) => { this._libraryTab = tab; },
        openModal: (which) => this.openModal(which),
        setSavedToast: (msg, variant) => this.setSavedToast(msg, variant),
        getActiveModal: () => this._activeModal,
        scheduleRaf: (fn) => this._scheduleRaf(fn),
        createModalShell: (title, testId, extraClass) => this._createModalShell(title, testId, extraClass),
      });
      this._focusInitialModalElement(true);
    });
  }

  private _renderShortcutsModal(): void {
    const aboutLink = document.createElement('a');
    aboutLink.href = '../about/';
    aboutLink.textContent = 'About & Support';
    aboutLink.setAttribute('data-testid', 'shortcuts-about-link');
    aboutLink.style.cssText =
      'font-size:12px;font-weight:600;opacity:0.7;color:inherit;text-decoration:underline;text-underline-offset:3px;';
    void import('./modals/shortcutsModal').then(({ renderShortcutsModal: renderShortcutsModalView }) => {
      if (this._disposed || this._activeModal !== 'shortcuts') return;
      renderShortcutsModalView(this._modalBackdrop, {
        sparklesIcon: UI_ICONS.sparkles,
        aboutLink,
        actions: this._actions,
        makeTopBtn: (label, testId, onClick, cls) => this._makeTopBtn(label, testId, onClick, cls),
        createModalShell: (title, testId, extraClass) => this._createModalShell(title, testId, extraClass),
        openModal: (which) => this.openModal(which),
        openLibraryTab: (tab) => { this._libraryTab = tab; },
        runQuickGenerate6: () => this._runQuickGenerate6(),
        restoreOnboarding: () => {
          writeOnboardDismissed(false);
          this._setOnboardingVisible(true);
        },
        setSavedToast: (msg, variant) => this.setSavedToast(msg, variant),
      });
      this._focusInitialModalElement(false);
    });
  }
}

export default StudioChrome;
