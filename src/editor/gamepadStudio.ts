/**
 * Steam Deck & Gamepad Studio Controller (`navigator.getGamepads()` + Steam Input glyphs).
 * Automatically yields control when 3D Playtest is active so gameplay owns the gamepad.
 */
import {
  getPlatformBridge,
  type SteamControllerType,
} from '../platform/bridge';
import type { EntityKind } from './catalog';
import type { ToolMode } from './state';

export interface ControllerGlyphSet {
  family: 'steam_deck' | 'playstation' | 'switch' | 'xbox';
  confirm: string;
  cancel: string;
  wheel: string;
  keyboard: string;
  prevBrush: string;
  nextBrush: string;
  playtest: string;
}

export function mapControllerGlyphs(controllerType: SteamControllerType | string): ControllerGlyphSet {
  const norm = String(controllerType || '').toLowerCase();
  if (norm.includes('ps4') || norm.includes('ps5') || norm.includes('ps3')) {
    return {
      family: 'playstation',
      confirm: 'Cross',
      cancel: 'Circle',
      wheel: 'Square',
      keyboard: 'Triangle',
      prevBrush: 'L1',
      nextBrush: 'R1',
      playtest: 'Options',
    };
  }
  if (norm.includes('switch')) {
    return {
      family: 'switch',
      confirm: 'B',
      cancel: 'A',
      wheel: 'Y',
      keyboard: 'X',
      prevBrush: 'L',
      nextBrush: 'R',
      playtest: '+',
    };
  }
  if (norm.includes('steamdeck') || norm.includes('steamcontroller')) {
    return {
      family: 'steam_deck',
      confirm: 'A',
      cancel: 'B',
      wheel: 'X',
      keyboard: 'Y',
      prevBrush: 'L1',
      nextBrush: 'R1',
      playtest: 'Menu',
    };
  }
  return {
    family: 'xbox',
    confirm: 'A',
    cancel: 'B',
    wheel: 'X',
    keyboard: 'Y',
    prevBrush: 'LB',
    nextBrush: 'RB',
    playtest: 'Start',
  };
}

export interface RadialWheelItem {
  id: ToolMode | 'undo' | 'playtest';
  label: string;
  shortLabel: string;
}

export const RADIAL_WHEEL_ITEMS: readonly RadialWheelItem[] = [
  { id: 'select', label: 'Select / Move', shortLabel: 'Select' },
  { id: 'place', label: 'Place Brush', shortLabel: 'Place' },
  { id: 'paint', label: 'Paint Tiles', shortLabel: 'Paint' },
  { id: 'coin_arc', label: 'Coin Arc', shortLabel: 'Arc' },
  { id: 'prefab', label: 'Prefab Stamp', shortLabel: 'Prefab' },
  { id: 'erase', label: 'Erase', shortLabel: 'Erase' },
  { id: 'undo', label: 'Undo', shortLabel: 'Undo' },
  { id: 'playtest', label: 'Playtest', shortLabel: 'Play' },
];

/** Map left-stick/D-pad vector `(lx, ly)` to an octant slice (`-PI/2` top, clockwise). */
export function resolveRadialWheelIndex(
  lx: number,
  ly: number,
  count: number = RADIAL_WHEEL_ITEMS.length,
): number | null {
  if (count <= 0) return null;
  const mag = Math.hypot(lx, ly);
  if (mag <= 0.35) return null;
  let angle = Math.atan2(ly, lx) + Math.PI * 0.5;
  if (angle < 0) angle += Math.PI * 2;
  const slice = (Math.PI * 2) / count;
  return Math.floor(((angle + slice * 0.5) % (Math.PI * 2)) / slice) % count;
}

export function inferGlyphFamilyFromPadId(padId: string): SteamControllerType | null {
  const s = String(padId || '');
  if (/dualsense|dualshock|sony|054c/i.test(s)) return 'PS5Controller';
  if (/nintendo|pro controller|joy-con|057e/i.test(s)) return 'SwitchProController';
  if (/steam|valve|28de/i.test(s)) return 'SteamDeckController';
  return null;
}

export const RADIAL_TOOL_ORDER: readonly ToolMode[] = [
  'select',
  'place',
  'paint',
  'coin_arc',
  'prefab',
  'erase',
  'pan',
];

export interface GamepadStudioHost {
  isPlaying: () => boolean;
  isModalOpen: () => boolean;
  closeModal: () => void;
  navigateModal?: (dir: 'prev' | 'next') => void;
  activateModalFocus?: () => void;
  cycleModalTab?: (delta: -1 | 1) => void;
  getGridSnapPx: () => number;
  moveCursor: (dxPx: number, dyPx: number) => void;
  panCamera: (dxPx: number) => void;
  zoomBy: (factor: number) => void;
  confirmAtCursor: () => void;
  beginConfirmHoldAtCursor?: () => boolean;
  dragConfirmHoldAtCursor?: () => void;
  endConfirmHoldAtCursor?: () => void;
  eraseAtCursor: () => void;
  cycleTool: (dir: 1 | -1) => void;
  cycleBrush: (dir: 1 | -1) => void;
  isPrefabToolActive?: () => boolean;
  cyclePrefab?: (dir: 1 | -1) => void;
  toggleWireLinkAtCursor?: () => void;
  addTrackNodeAtCursor?: () => void;
  toggleRadialWheel: () => void;
  isRadialWheelOpen?: () => boolean;
  aimRadialWheel?: (lx: number, ly: number) => void;
  confirmRadialWheel?: () => void;
  closeRadialWheel?: () => void;
  togglePlaytest: () => void;
  pauseToEditHere?: () => void;
  togglePhysicsDebug?: () => void;
  cycleSlowMo?: () => void;
  renameStage: (nextName: string) => void;
  getStageName: () => string;
  getBrushKinds?: () => readonly EntityKind[];
}

export class GamepadStudioController {
  private readonly _host: GamepadStudioHost;
  private _rafId = 0;
  private _lastTs = 0;
  private _disposed = false;
  private _prevButtons: boolean[] = [];
  private _glyphs: ControllerGlyphSet = mapControllerGlyphs('Unknown');
  private _isSteamDeck = false;
  private _padSeen = false;
  private _confirmHolding = false;
  private _modalNavCooldownSec = 0;
  private _prevModalNavDir = 0;
  private _onFocusIn: ((e: FocusEvent) => void) | null = null;
  private _onPadConnected: (() => void) | null = null;
  private _onPadDisconnected: (() => void) | null = null;
  private _onGlyphChange: ((glyphs: ControllerGlyphSet) => void) | null;

  constructor(host: GamepadStudioHost, onGlyphChange?: (glyphs: ControllerGlyphSet) => void) {
    this._host = host;
    this._onGlyphChange = onGlyphChange ?? null;
  }

  getGlyphs(): ControllerGlyphSet {
    return this._glyphs;
  }

  isSteamDeck(): boolean {
    return this._isSteamDeck;
  }

  start(): void {
    if (this._disposed || typeof window === 'undefined') return;
    const bridge = getPlatformBridge();
    if (bridge.isDesktop) {
      void bridge.getControllerType().then((kind) => {
        if (this._disposed) return;
        this._glyphs = mapControllerGlyphs(kind);
        this._onGlyphChange?.(this._glyphs);
      });
      void bridge.getSteamEnvironment().then((env) => {
        if (this._disposed || !env) return;
        this._isSteamDeck = Boolean(env.isSteamDeck);
        if (this._isSteamDeck && this._glyphs.family !== 'steam_deck') {
          this._glyphs = mapControllerGlyphs('SteamDeckController');
          this._onGlyphChange?.(this._glyphs);
        }
      });
      this._onFocusIn = (e: FocusEvent) => {
        if (!this._isSteamDeck) return;
        const target = e.target;
        if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
          if (target.type === 'checkbox' || target.type === 'color' || target.type === 'file') return;
          const r = target.getBoundingClientRect();
          void bridge.showFloatingGamepadTextInput({
            mode:
              target instanceof HTMLTextAreaElement
                ? 'multi'
                : target.type === 'number'
                  ? 'numeric'
                  : 'single',
            x: r.x,
            y: r.y,
            width: r.width,
            height: r.height,
          });
        }
      };
      window.addEventListener('focusin', this._onFocusIn);
    }

    const hasConnectedPad = (): boolean => {
      if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return false;
      const pads = navigator.getGamepads();
      if (!pads) return false;
      for (let i = 0; i < pads.length; i++) {
        if (pads[i]?.connected) return true;
      }
      return false;
    };

    const tick = (ts: number) => {
      this._rafId = 0;
      if (this._disposed || !hasConnectedPad()) return;
      const dt = this._lastTs > 0 ? Math.min(0.05, Math.max(0.001, (ts - this._lastTs) / 1000)) : 1 / 60;
      this._lastTs = ts;
      this.pollOnce(dt);
      this._rafId = requestAnimationFrame(tick);
    };

    const ensureLoop = () => {
      if (this._disposed || this._rafId !== 0 || !hasConnectedPad()) return;
      this._lastTs = 0;
      this._rafId = requestAnimationFrame(tick);
    };

    this._onPadConnected = () => ensureLoop();
    this._onPadDisconnected = () => {
      if (!hasConnectedPad() && this._rafId !== 0) {
        cancelAnimationFrame(this._rafId);
        this._rafId = 0;
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('gamepadconnected', this._onPadConnected);
      window.addEventListener('gamepaddisconnected', this._onPadDisconnected);
    }
    ensureLoop();
  }

  pollOnce(dt: number, explicitPad?: Gamepad | null): void {
    let pad: Gamepad | null = null;
    if (explicitPad !== undefined) {
      pad = explicitPad;
    } else if (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function') {
      const pads = navigator.getGamepads();
      if (pads) {
        for (let i = 0; i < pads.length; i++) {
          if (pads[i]?.connected) {
            pad = pads[i];
            break;
          }
        }
      }
    }
    if (!pad) return;

    if (!this._padSeen) {
      this._padSeen = true;
      if (this._glyphs.family === 'xbox') {
        const inferred = inferGlyphFamilyFromPadId(pad.id);
        if (inferred) {
          this._glyphs = mapControllerGlyphs(inferred);
        }
      }
      this._onGlyphChange?.(this._glyphs);
    }

    const btn = (i: number) => Boolean(pad.buttons?.[i]?.pressed);
    const pressed = (i: number) => btn(i) && !this._prevButtons[i];

    // Gate all editing/playtest inputs while a modal/radial wheel is open
    if (this._host.isModalOpen()) {
      if (!this._host.isPlaying() && this._host.isRadialWheelOpen?.()) {
        const deadzone = 0.22;
        const lx = Math.abs(pad.axes?.[0] ?? 0) > deadzone ? (pad.axes?.[0] ?? 0) : 0;
        const ly = Math.abs(pad.axes?.[1] ?? 0) > deadzone ? (pad.axes?.[1] ?? 0) : 0;
        const aimX = lx !== 0 ? lx : (btn(14) ? -1 : 0) + (btn(15) ? 1 : 0);
        const aimY = ly !== 0 ? ly : (btn(12) ? -1 : 0) + (btn(13) ? 1 : 0);
        if (aimX !== 0 || aimY !== 0) {
          this._host.aimRadialWheel?.(aimX, aimY);
        }
        if (pressed(0)) {
          this._host.confirmRadialWheel?.();
        } else if (pressed(1) || pressed(2)) {
          this._host.closeRadialWheel?.();
        }
        this._modalNavCooldownSec = 0;
        this._prevModalNavDir = 0;
      } else {
        this._modalNavCooldownSec = Math.max(0, this._modalNavCooldownSec - dt);
        const stickDead = 0.45;
        const lx = Math.abs(pad.axes?.[0] ?? 0) > stickDead ? (pad.axes?.[0] ?? 0) : 0;
        const ly = Math.abs(pad.axes?.[1] ?? 0) > stickDead ? (pad.axes?.[1] ?? 0) : 0;
        const navDir =
          btn(12) || btn(14) || ly < -stickDead || lx < -stickDead
            ? -1
            : btn(13) || btn(15) || ly > stickDead || lx > stickDead
              ? 1
              : 0;
        if (navDir === 0) {
          this._modalNavCooldownSec = 0;
          this._prevModalNavDir = 0;
        } else {
          const isFresh = navDir !== this._prevModalNavDir;
          if (isFresh || this._modalNavCooldownSec <= 0) {
            this._host.navigateModal?.(navDir < 0 ? 'prev' : 'next');
            this._modalNavCooldownSec = isFresh ? 0.28 : 0.14;
            this._prevModalNavDir = navDir;
          }
        }
        if (pressed(0)) {
          this._host.activateModalFocus?.();
        } else if (pressed(1)) {
          this._host.closeModal();
        } else if (pressed(4)) {
          this._host.cycleModalTab?.(-1);
        } else if (pressed(5)) {
          this._host.cycleModalTab?.(1);
        }
      }
      this._prevButtons = (pad.buttons || []).map((b) => Boolean(b?.pressed));
      return;
    }
    this._modalNavCooldownSec = 0;
    this._prevModalNavDir = 0;

    // Always allow Start/Menu (button 9) to toggle playtest
    if (pressed(9)) {
      if (this._confirmHolding) {
        this._confirmHolding = false;
        this._host.endConfirmHoldAtCursor?.();
      }
      this._host.togglePlaytest();
    } else if (this._host.isPlaying()) {
      if (pressed(8)) this._host.pauseToEditHere?.();
      if (pressed(10)) this._host.cycleSlowMo?.();
      if (pressed(11)) this._host.togglePhysicsDebug?.();
    } else if (!this._host.isPlaying()) {
      const deadzone = 0.22;
      const lx = Math.abs(pad.axes?.[0] ?? 0) > deadzone ? (pad.axes?.[0] ?? 0) : 0;
      const ly = Math.abs(pad.axes?.[1] ?? 0) > deadzone ? (pad.axes?.[1] ?? 0) : 0;
      const rx = Math.abs(pad.axes?.[2] ?? 0) > deadzone ? (pad.axes?.[2] ?? 0) : 0;
      const dLeft = btn(14) ? -1 : 0;
      const dRight = btn(15) ? 1 : 0;
      const dUp = btn(12) ? -1 : 0;
      const dDown = btn(13) ? 1 : 0;

      if (this._host.isRadialWheelOpen?.()) {
        const aimX = lx !== 0 ? lx : dLeft + dRight;
        const aimY = ly !== 0 ? ly : dUp + dDown;
        if (aimX !== 0 || aimY !== 0) {
          this._host.aimRadialWheel?.(aimX, aimY);
        }
        if (pressed(0)) {
          this._host.confirmRadialWheel?.();
        } else if (pressed(1) || pressed(2)) {
          this._host.closeRadialWheel?.();
        }
        this._prevButtons = (pad.buttons || []).map((b) => Boolean(b?.pressed));
        return;
      }

      const cursorSpeed = 280;
      const dx = (lx !== 0 ? lx : dLeft + dRight) * cursorSpeed * dt;
      const dy = (ly !== 0 ? ly : dUp + dDown) * cursorSpeed * dt;
      if (dx !== 0 || dy !== 0) {
        this._host.moveCursor(dx, dy);
      }
      if (rx !== 0) {
        this._host.panCamera(rx * 420 * dt);
      }
      const lt = Number(pad.buttons?.[6]?.value ?? 0);
      const rt = Number(pad.buttons?.[7]?.value ?? 0);
      if (rt > 0.25) this._host.zoomBy(1 + rt * 1.1 * dt);
      if (lt > 0.25) this._host.zoomBy(1 / (1 + lt * 1.1 * dt));

      if (pressed(0)) {
        if (this._host.beginConfirmHoldAtCursor?.()) {
          this._confirmHolding = true;
        } else {
          this._host.confirmAtCursor();
        }
      } else if (this._confirmHolding && btn(0)) {
        if (dx !== 0 || dy !== 0) {
          this._host.dragConfirmHoldAtCursor?.();
        }
      } else if (this._confirmHolding && !btn(0)) {
        this._confirmHolding = false;
        this._host.endConfirmHoldAtCursor?.();
      }
      if (pressed(1)) {
        if (this._host.isModalOpen()) this._host.closeModal();
        else this._host.eraseAtCursor();
      }
      if (pressed(2)) {
        this._host.toggleRadialWheel();
      }
      if (pressed(3)) {
        void getPlatformBridge()
          .showGamepadTextInput({
            description: 'Stage Name',
            existingText: this._host.getStageName(),
            maxLength: 80,
          })
          .then((val) => {
            if (val && val.trim()) this._host.renameStage(val.trim());
          });
      }
      if (pressed(4)) {
        if (this._host.isPrefabToolActive?.()) this._host.cyclePrefab?.(-1);
        else this._host.cycleBrush(-1);
      }
      if (pressed(5)) {
        if (this._host.isPrefabToolActive?.()) this._host.cyclePrefab?.(1);
        else this._host.cycleBrush(1);
      }
      if (pressed(10)) this._host.toggleWireLinkAtCursor?.();
      if (pressed(11)) this._host.addTrackNodeAtCursor?.();
    }

    this._prevButtons = (pad.buttons || []).map((b) => Boolean(b?.pressed));
  }

  dispose(): void {
    this._disposed = true;
    if (this._rafId) {
      cancelAnimationFrame(this._rafId);
      this._rafId = 0;
    }
    if (this._onFocusIn && typeof window !== 'undefined') {
      window.removeEventListener('focusin', this._onFocusIn);
      this._onFocusIn = null;
    }
    if (this._onPadConnected && typeof window !== 'undefined') {
      window.removeEventListener('gamepadconnected', this._onPadConnected);
      this._onPadConnected = null;
    }
    if (this._onPadDisconnected && typeof window !== 'undefined') {
      window.removeEventListener('gamepaddisconnected', this._onPadDisconnected);
      this._onPadDisconnected = null;
    }
  }
}
