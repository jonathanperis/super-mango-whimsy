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
  getGridSnapPx: () => number;
  moveCursor: (dxPx: number, dyPx: number) => void;
  panCamera: (dxPx: number) => void;
  zoomBy: (factor: number) => void;
  confirmAtCursor: () => void;
  eraseAtCursor: () => void;
  cycleTool: (dir: 1 | -1) => void;
  cycleBrush: (dir: 1 | -1) => void;
  toggleRadialWheel: () => void;
  togglePlaytest: () => void;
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
  private _onFocusIn: ((e: FocusEvent) => void) | null = null;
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

    const tick = (ts: number) => {
      if (this._disposed) return;
      const dt = this._lastTs > 0 ? Math.min(0.05, Math.max(0.001, (ts - this._lastTs) / 1000)) : 1 / 60;
      this._lastTs = ts;
      this.pollOnce(dt);
      this._rafId = requestAnimationFrame(tick);
    };
    this._rafId = requestAnimationFrame(tick);
  }

  pollOnce(dt: number, explicitPad?: Gamepad | null): void {
    const pad =
      explicitPad !== undefined
        ? explicitPad
        : typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function'
          ? navigator.getGamepads()?.[0] ?? null
          : null;
    if (!pad) return;

    const btn = (i: number) => Boolean(pad.buttons?.[i]?.pressed);
    const pressed = (i: number) => btn(i) && !this._prevButtons[i];

    // Always allow Start/Menu (button 9) to toggle playtest
    if (pressed(9)) {
      this._host.togglePlaytest();
    } else if (!this._host.isPlaying()) {
      const deadzone = 0.22;
      const lx = Math.abs(pad.axes?.[0] ?? 0) > deadzone ? (pad.axes?.[0] ?? 0) : 0;
      const ly = Math.abs(pad.axes?.[1] ?? 0) > deadzone ? (pad.axes?.[1] ?? 0) : 0;
      const rx = Math.abs(pad.axes?.[2] ?? 0) > deadzone ? (pad.axes?.[2] ?? 0) : 0;
      const dLeft = btn(14) ? -1 : 0;
      const dRight = btn(15) ? 1 : 0;
      const dUp = btn(12) ? -1 : 0;
      const dDown = btn(13) ? 1 : 0;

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
        this._host.confirmAtCursor();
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
      if (pressed(4)) this._host.cycleBrush(-1);
      if (pressed(5)) this._host.cycleBrush(1);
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
  }
}
