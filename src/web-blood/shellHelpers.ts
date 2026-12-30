/**
 * Pure, zero-DOM, zero-Three.js shell helpers shared by Blood Web (`/blood/`) and unit tests.
 */
import {
  MICRO_ARMOR_CRACK,
  MICRO_ENEMY_HP_MASK,
  MICRO_ENEMY_HP_SHIFT,
  MICRO_GUARDIAN_DEFEATED,
  MICRO_GUARDIAN_HIT,
} from './audio';

export interface EnemyStompPopup {
  text: string;
  color: string;
  scale: number;
  isComboOneUp: boolean;
  isNonLethalHit: boolean;
}

export interface LiveCameraProjectionParams {
  eyeX: number;
  eyeY: number;
  eyeZ: number;
  tgtX: number;
  tgtY: number;
  fovy: number;
  fallbackCamX: number;
}

export function formatEnemyStompPopup(
  stompCombo: number,
  microCueMask: number,
  stompIncremented: boolean,
): EnemyStompPopup | null {
  if ((microCueMask & MICRO_GUARDIAN_DEFEATED) !== 0) {
    return {
      text: '+1000 GUARDIAN DEFEATED!',
      color: '#ffd94a',
      scale: 1.25,
      isComboOneUp: stompCombo >= 4,
      isNonLethalHit: false,
    };
  }
  const hp = (microCueMask >>> MICRO_ENEMY_HP_SHIFT) & MICRO_ENEMY_HP_MASK;
  if ((microCueMask & MICRO_GUARDIAN_HIT) !== 0) {
    return {
      text: `GUARDIAN HIT! (${hp} HP)`,
      color: '#ffda55',
      scale: 1.12,
      isComboOneUp: false,
      isNonLethalHit: true,
    };
  }
  if ((microCueMask & MICRO_ARMOR_CRACK) !== 0) {
    return {
      text: `ARMOR CRACK! (${hp} HP)`,
      color: '#ffda55',
      scale: 1.12,
      isComboOneUp: false,
      isNonLethalHit: true,
    };
  }
  if (!stompIncremented) return null;
  if (stompCombo >= 4) {
    return {
      text: '×4 SUPER!',
      color: '#ff85ea',
      scale: 1.15,
      isComboOneUp: true,
      isNonLethalHit: false,
    };
  }
  if (stompCombo === 3) {
    return {
      text: '×3 +400',
      color: '#ff85ea',
      scale: 1.15,
      isComboOneUp: false,
      isNonLethalHit: false,
    };
  }
  if (stompCombo === 2) {
    return {
      text: '×2 +200',
      color: '#68f0ff',
      scale: 1.15,
      isComboOneUp: false,
      isNonLethalHit: false,
    };
  }
  return {
    text: '+100',
    color: '#ffe85c',
    scale: 1.0,
    isComboOneUp: false,
    isNonLethalHit: false,
  };
}

export function projectWorldToScreenWithCamera(
  wx: number,
  wy: number,
  wz: number,
  viewW: number,
  viewH: number,
  cam: LiveCameraProjectionParams,
): { x: number; y: number } {
  const w = Math.max(1, viewW);
  const h = Math.max(1, viewH);
  const useLive =
    Number.isFinite(cam.fovy) &&
    Number.isFinite(cam.eyeX) &&
    Number.isFinite(cam.eyeY) &&
    Number.isFinite(cam.eyeZ) &&
    Number.isFinite(cam.tgtX) &&
    Number.isFinite(cam.tgtY) &&
    cam.fovy > 1 &&
    cam.eyeZ > 0.05;

  let cx: number;
  let cy: number;
  let cz: number;
  let tx: number;
  let ty: number;
  let fovyDeg: number;
  if (useLive) {
    cx = cam.eyeX;
    cy = cam.eyeY;
    cz = cam.eyeZ;
    tx = cam.tgtX;
    ty = cam.tgtY;
    fovyDeg = cam.fovy;
  } else {
    const yawRad = (3.0 * Math.PI) / 180.0;
    tx = cam.fallbackCamX;
    ty = 2.4;
    cx = cam.fallbackCamX + Math.sin(yawRad) * 13.0;
    cy = 5.6;
    cz = Math.cos(yawRad) * 13.0;
    fovyDeg = 28.0;
  }

  const fx = tx - cx;
  const fy = ty - cy;
  const fz = -cz;
  const fl = Math.hypot(fx, fy, fz) || 1;
  const fnx = fx / fl;
  const fny = fy / fl;
  const fnz = fz / fl;
  // right = normalize(cross(forward, (0,1,0))) = normalize((-fnz, 0, fnx))
  const rl = Math.hypot(-fnz, fnx) || 1;
  const rnx = -fnz / rl;
  const rnz = fnx / rl;
  // up = cross(right, forward)
  const unx = -rnz * fny;
  const uny = rnz * fnx - rnx * fnz;
  const unz = rnx * fny;

  const dx = wx - cx;
  const dy = wy - cy;
  const dz = wz - cz;
  const zCam = dx * fnx + dy * fny + dz * fnz;
  if (zCam <= 0.1) return { x: w * 0.5, y: h * 0.42 };
  const xCam = dx * rnx + dz * rnz;
  const yCam = dx * unx + dy * uny + dz * unz;
  const tanHalfFov = Math.tan(((fovyDeg * 0.5) * Math.PI) / 180.0);
  const aspect = w / h;
  const ndcX = xCam / (zCam * tanHalfFov * aspect);
  const ndcY = yCam / (zCam * tanHalfFov);
  return {
    x: Math.max(48, Math.min(w - 48, (ndcX * 0.5 + 0.5) * w)),
    y: Math.max(64, Math.min(h - 64, (0.5 - ndcY * 0.5) * h)),
  };
}
