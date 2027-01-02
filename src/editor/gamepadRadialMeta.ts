/**
 * Lightweight Gamepad Glyph & Radial Wheel Metadata shared by `chrome.ts` and `gamepadStudio.ts`.
 * Split out so `chrome.ts` does not eagerly bundle the full gamepad polling loop when no controller is attached.
 */
import type { SteamControllerType } from '../platform/bridge';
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
