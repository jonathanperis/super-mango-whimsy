/**
 * Stateless Canvas2D entity sprite renderers & motion-sim math helpers
 * extracted from `src/editor/canvas2d.ts` to keep `BlueprintCanvas` lean.
 */
import {
  FLOOR_GAP_W,
  FLOOR_Y,
  SPIKE_TILE_H,
  SPIKE_TILE_W,
  TILE_SIZE,
  axeTrapY,
  circularSawY,
  fishSwimY,
  platformTopY,
} from '../../level/coordinates';
import type {
  AxeTrapData,
  BirdData,
  CircularSawData,
  FishData,
  LevelData,
  Point2D,
  RailData,
  SpiderData,
  SpikeBlockData,
  WonderBudData,
  WonderCoinData,
} from '../../level/types';
import { isTerracePlatform } from '../../physics/physicsWorld';
import { evalRailPositionPx } from '../catalog';
import { roundedRectPath as drawRoundedRectPath } from './overlays';

// Exact engine jump physics constants used by fish/spider motion simulation
const GRAVITY = 800;

// Enemy & hazard motion simulation constants matching src/gameplay/entities/*.ts
const AXE_SWING_AMPLITUDE = 60;
const AXE_SWING_PERIOD = 2.0;
const AXE_SPIN_SPEED = 180;
const SAW_PATROL_SPEED = 180;
const SAW_SPIN_DEG_PER_SEC = 720;
const BIRD_WAVE_AMP = 20;
const BIRD_WAVE_FREQ = 0.015;
const FBIRD_WAVE_AMP = 15;
const FBIRD_WAVE_FREQ = 0.025;
const FISH_JUMP_VY = -430;
const FFISH_JUMP_VY = -520;
const JSPIDER_GRAVITY = 600;

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function posMod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

export function pingPong(val: number, lo: number, hi: number): { pos: number; dir: 1 | -1 } {
  if (hi <= lo) return { pos: lo, dir: 1 };
  const span = hi - lo;
  const cycle = span * 2;
  const m = posMod(val, cycle);
  if (m <= span) {
    return { pos: lo + m, dir: 1 };
  }
  return { pos: hi - (m - span), dir: -1 };
}

export function railSegmentCount(rail: RailData | undefined | null): { count: number; closed: boolean } {
  if (!rail) return { count: 2, closed: false };
  const layout = String(rail.layout || 'HORIZ').toUpperCase();
  const wTiles = Math.max(1, Math.floor(Number(rail.w ?? 2)));
  const hTiles = Math.max(1, Math.floor(Number(rail.h ?? 2)));
  if (layout === 'RECT') {
    const rw = Math.max(2, wTiles);
    const rh = Math.max(2, hTiles);
    return { count: 2 * rw + 2 * (rh - 2), closed: true };
  }
  if (layout === 'VERT') {
    return { count: Math.max(2, hTiles), closed: false };
  }
  return { count: Math.max(2, wTiles), closed: false };
}

export function evalSimRailPositionPx(
  rail: RailData | undefined | null,
  tOffset: number,
  speed: number,
  simTime: number,
): Point2D {
  if (!rail) return { x: 120, y: 120 };
  const { count, closed } = railSegmentCount(rail);
  if (count <= 1 || speed === 0 || simTime === 0) {
    return evalRailPositionPx(rail, tOffset);
  }
  if (closed) {
    const t = posMod(tOffset + speed * simTime, count);
    return evalRailPositionPx(rail, t);
  }
  const { pos } = pingPong(tOffset + speed * simTime, 0, count - 1);
  return evalRailPositionPx(rail, pos);
}

export function resolveSpiderGroundY(x: number, level: LevelData): number {
  const startCenter = x + 32;
  for (const p of level.platforms || []) {
    if (!isTerracePlatform(p)) continue;
    const px = Number(p.x ?? 0);
    const pw = Math.max(1, Number(p.tile_width ?? 1)) * TILE_SIZE;
    if (startCenter >= px && startCenter <= px + pw) {
      return platformTopY(Math.max(1, Number(p.tile_height ?? 1)));
    }
  }
  return FLOOR_Y;
}

export function drawStarPolygon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  points = 5,
): void {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const ang = -Math.PI * 0.5 + (i * Math.PI) / points;
    const rad = i % 2 === 0 ? outerR : innerR;
    const px = cx + Math.cos(ang) * rad;
    const py = cy + Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

export function drawPatrolTrack(
  ctx: CanvasRenderingContext2D,
  x0: number,
  x1: number,
  y: number,
  vx: number,
  color: string,
): void {
  const left = Math.min(x0, x1);
  const right = Math.max(x0, x1);
  ctx.save();
  ctx.strokeStyle = `${color}88`;
  ctx.lineWidth = 1.4;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(left, y);
  ctx.lineTo(right, y);
  ctx.stroke();
  ctx.setLineDash([]);

  // Endpoint ticks
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(left, y - 4);
  ctx.lineTo(left, y + 4);
  ctx.moveTo(right, y - 4);
  ctx.lineTo(right, y + 4);
  ctx.stroke();

  // Direction chevron near midpoint
  const midX = (left + right) * 0.5;
  const dir = vx >= 0 ? 1 : -1;
  ctx.beginPath();
  ctx.moveTo(midX - dir * 3, y - 3);
  ctx.lineTo(midX + dir * 3, y);
  ctx.lineTo(midX - dir * 3, y + 3);
  ctx.stroke();
  ctx.restore();
}

export function drawSpider(
  ctx: CanvasRenderingContext2D,
  level: LevelData,
  s: SpiderData,
  isHopper: boolean,
  simT: number,
  isThumbnail: boolean,
): void {
  let sx = Number(s.x ?? 0);
  const groundY = resolveSpiderGroundY(sx, level);
  const p0 = Number(s.patrol_x0 ?? sx - 48);
  const p1 = Number(s.patrol_x1 ?? sx + 112);
  let vx = Number(s.vx ?? (isHopper ? 52 : 42));
  let hopOffset = 0;

  if (simT > 0) {
    const spd = Math.abs(vx) || 42;
    const minX = Math.min(p0, p1 - 64);
    const maxX = Math.max(minX, p1 - 64);
    const startOff = vx >= 0 ? clamp(sx - minX, 0, maxX - minX) : maxX - minX + clamp(maxX - sx, 0, maxX - minX);
    const sim = pingPong(startOff + spd * simT, 0, maxX - minX);
    sx = minX + sim.pos;
    vx = sim.dir * spd;
    if (isHopper) {
      const cycle = posMod(simT + Number(s.frame_index ?? 0) * 0.4, 1.7);
      const hopDur = 0.72;
      if (cycle < hopDur) {
        const vy0 = -216;
        hopOffset = Math.max(0, -(vy0 * cycle + 0.5 * JSPIDER_GRAVITY * cycle * cycle));
      }
    }
  }

  if (!isThumbnail) {
    drawPatrolTrack(ctx, p0, p1, groundY - 4, vx, isHopper ? '#FF7A22' : '#25B6C9');
  }

  const cx = sx + 32;
  const cy = groundY - 11 - hopOffset;
  const dir = vx >= 0 ? 1 : -1;

  // Legs
  ctx.strokeStyle = isHopper ? '#1C2C47' : '#0E4D59';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - 12, cy);
  ctx.lineTo(cx - 17, cy + 8);
  ctx.moveTo(cx + 12, cy);
  ctx.lineTo(cx + 17, cy + 8);
  ctx.moveTo(cx - 7, cy + 3);
  ctx.lineTo(cx - 11, cy + 10);
  ctx.moveTo(cx + 7, cy + 3);
  ctx.lineTo(cx + 11, cy + 10);
  ctx.stroke();

  // Beetle shell
  ctx.beginPath();
  ctx.ellipse(cx, cy, 13, 9, 0, 0, Math.PI * 2);
  ctx.fillStyle = isHopper ? '#3B5680' : '#25B6C9';
  ctx.fill();
  ctx.strokeStyle = isHopper ? '#1C2C47' : '#0E4D59';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  if (isHopper) {
    ctx.beginPath();
    ctx.moveTo(cx, cy - 16);
    ctx.lineTo(cx - 5, cy - 7);
    ctx.lineTo(cx + 5, cy - 7);
    ctx.closePath();
    ctx.fillStyle = '#FF7A22';
    ctx.fill();
    ctx.strokeStyle = '#8C3400';
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }

  // Eyes facing velocity direction
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(cx + dir * 5, cy - 2, 2.3, 0, Math.PI * 2);
  ctx.arc(cx + dir * 1.5, cy - 2, 2.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0B1320';
  ctx.beginPath();
  ctx.arc(cx + dir * 5.8, cy - 2, 1, 0, Math.PI * 2);
  ctx.arc(cx + dir * 2.1, cy - 2, 1, 0, Math.PI * 2);
  ctx.fill();
}

export function drawBird(
  ctx: CanvasRenderingContext2D,
  b: BirdData,
  isFaster: boolean,
  simT: number,
  isThumbnail: boolean,
): void {
  let bx = Number(b.x ?? 0);
  const baseY = Number(b.base_y ?? 64);
  const p0 = Number(b.patrol_x0 ?? bx - 96);
  const p1 = Number(b.patrol_x1 ?? bx + 144);
  let vx = Number(b.vx ?? (isFaster ? -68 : 44));
  const waveAmp = isFaster ? FBIRD_WAVE_AMP : BIRD_WAVE_AMP;
  const waveFreq = isFaster ? FBIRD_WAVE_FREQ : BIRD_WAVE_FREQ;

  if (simT > 0) {
    const spd = Math.abs(vx) || (isFaster ? 68 : 44);
    const span = Math.max(48, p1 - p0 - 48);
    const minX = p0;
    const startOff = vx >= 0 ? clamp(bx - minX, 0, span) : span + clamp(minX + span - bx, 0, span);
    const sim = pingPong(startOff + spd * simT, 0, span);
    bx = minX + sim.pos;
    vx = sim.dir * spd;
  }

  const color = isFaster ? '#D438A8' : '#F28C28';
  if (!isThumbnail) {
    drawPatrolTrack(ctx, p0, p1, baseY + 7, vx, color);
    // Sine wave preview curve
    ctx.save();
    ctx.strokeStyle = `${color}55`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    const left = Math.min(p0, p1);
    const right = Math.max(p0, p1);
    for (let wx = left; wx <= right; wx += 12) {
      const wy = baseY + 7 + Math.sin(wx * waveFreq) * waveAmp;
      if (wx === left) ctx.moveTo(wx, wy);
      else ctx.lineTo(wx, wy);
    }
    ctx.stroke();
    ctx.restore();
  }

  const by = simT > 0 ? baseY + Math.sin(bx * waveFreq) * waveAmp : baseY;
  const cx = bx + 24;
  const cy = by + 7;
  const dir = vx >= 0 ? 1 : -1;
  const flap = simT > 0 ? Math.sin(simT * (isFaster ? 16 : 11) + Number(b.frame_index ?? 0)) * 5 : -2;

  // Wing
  ctx.beginPath();
  ctx.moveTo(cx - dir * 3, cy);
  ctx.quadraticCurveTo(cx - dir * 10, cy - 9 + flap, cx - dir * 13, cy + 2 + flap * 0.4);
  ctx.closePath();
  ctx.fillStyle = isFaster ? '#FF8DF6' : '#FFBD59';
  ctx.fill();
  ctx.strokeStyle = isFaster ? '#61124D' : '#7A3A06';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Body
  ctx.beginPath();
  ctx.ellipse(cx, cy, 9.5, 6.8, 0, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.stroke();

  // Beak
  ctx.beginPath();
  ctx.moveTo(cx + dir * 8.5, cy - 2);
  ctx.lineTo(cx + dir * 14, cy + 0.5);
  ctx.lineTo(cx + dir * 8.5, cy + 3);
  ctx.closePath();
  ctx.fillStyle = isFaster ? '#7AF2FF' : '#FFE047';
  ctx.fill();
  ctx.stroke();

  // Eye
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(cx + dir * 4.5, cy - 1.5, 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.arc(cx + dir * 5.1, cy - 1.5, 0.9, 0, Math.PI * 2);
  ctx.fill();
}

export function drawFish(
  ctx: CanvasRenderingContext2D,
  f: FishData,
  isFaster: boolean,
  idx: number,
  simT: number,
  isThumbnail: boolean,
): void {
  const fx = Number(f.x ?? 0);
  const p0 = Number(f.patrol_x0 ?? fx - 12);
  const p1 = Number(f.patrol_x1 ?? fx + 12);
  const vx = Number(f.vx ?? (isFaster ? 48 : 38));
  const swimY = fishSwimY();

  if (!isThumbnail) {
    drawPatrolTrack(ctx, p0 - 10, p1 + 10, swimY, vx, isFaster ? '#38BDF8' : '#A855F7');
  }

  let cy = swimY;
  let tilt = 0;
  if (simT > 0) {
    const period = isFaster ? 2.1 : 2.6;
    const phase = posMod(simT + idx * 0.58, period);
    const jVy = isFaster ? FFISH_JUMP_VY : FISH_JUMP_VY;
    const airDur = (-2 * jVy) / GRAVITY;
    if (phase < airDur) {
      const yOff = jVy * phase + 0.5 * GRAVITY * phase * phase;
      cy = FLOOR_Y + 20 + yOff;
      const curVy = jVy + GRAVITY * phase;
      tilt = clamp(curVy * 0.0018, -0.7, 0.7);
    } else {
      cy = FLOOR_Y + 26;
    }
  }

  const dir = vx >= 0 ? 1 : -1;
  ctx.save();
  ctx.translate(fx, cy);
  ctx.rotate(dir * tilt);

  // Tail fin
  ctx.beginPath();
  ctx.moveTo(-dir * 8, 0);
  ctx.lineTo(-dir * 15, -6);
  ctx.lineTo(-dir * 13, 0);
  ctx.lineTo(-dir * 15, 6);
  ctx.closePath();
  ctx.fillStyle = '#5EFBFF';
  ctx.fill();
  ctx.strokeStyle = isFaster ? '#0F3573' : '#3E1878';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Body
  ctx.beginPath();
  ctx.ellipse(0, 0, 10, 6.8, 0, 0, Math.PI * 2);
  ctx.fillStyle = isFaster ? '#2672E0' : '#8B4CE0';
  ctx.fill();
  ctx.stroke();

  // Eye
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(dir * 5, -1.5, 2.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.arc(dir * 5.6, -1.5, 0.9, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawAxeTrap(
  ctx: CanvasRenderingContext2D,
  a: AxeTrapData,
  simT: number,
  isThumbnail: boolean,
): void {
  const px = Number(a.pillar_x ?? 0) + 24;
  const py = axeTrapY(a) + 4;
  const armLen = 42;
  const isSpin = String(a.mode || 'PENDULUM').toUpperCase() === 'SPIN';

  // Full pendulum / spin sweep overlay
  if (!isThumbnail) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 92, 92, 0.45)';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    if (isSpin) {
      ctx.arc(px, py, armLen, 0, Math.PI * 2);
    } else {
      const rad = (AXE_SWING_AMPLITUDE * Math.PI) / 180;
      ctx.arc(px, py, armLen, Math.PI * 0.5 - rad, Math.PI * 0.5 + rad);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  const deg =
    simT > 0
      ? isSpin
        ? (simT * AXE_SPIN_SPEED) % 360
        : AXE_SWING_AMPLITUDE * Math.sin(((Math.PI * 2) / AXE_SWING_PERIOD) * simT)
      : 0;
  const angleRad = (deg * Math.PI) / 180;

  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(angleRad);

  // Shaft
  ctx.strokeStyle = '#825132';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, armLen - 6);
  ctx.stroke();

  // Double battle-axe blade
  ctx.beginPath();
  ctx.moveTo(-14, armLen - 14);
  ctx.quadraticCurveTo(0, armLen - 4, 14, armLen - 14);
  ctx.lineTo(11, armLen + 4);
  ctx.quadraticCurveTo(0, armLen + 9, -11, armLen + 4);
  ctx.closePath();
  ctx.fillStyle = '#E2E8F0';
  ctx.fill();
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.restore();

  // Bronze pivot hub
  ctx.beginPath();
  ctx.arc(px, py, 5.5, 0, Math.PI * 2);
  ctx.fillStyle = '#C99642';
  ctx.fill();
  ctx.strokeStyle = '#5A3912';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

export function drawCircularSaw(
  ctx: CanvasRenderingContext2D,
  s: CircularSawData,
  simT: number,
  isThumbnail: boolean,
): void {
  let sx = Number(s.x ?? 0);
  const sy = circularSawY(s);
  const p0 = Number(s.patrol_x0 ?? sx);
  const p1 = Number(s.patrol_x1 ?? sx + 96);
  let dir = Number(s.direction ?? 1) >= 0 ? 1 : -1;

  if (simT > 0) {
    const minX = Math.min(p0, p1);
    const maxX = Math.max(p0, p1);
    const span = Math.max(0, maxX - minX);
    if (span > 0) {
      const startOff = dir >= 0 ? clamp(sx - minX, 0, span) : span + clamp(maxX - sx, 0, span);
      const sim = pingPong(startOff + SAW_PATROL_SPEED * simT, 0, span);
      sx = minX + sim.pos;
      dir = sim.dir;
    }
  }

  if (!isThumbnail) {
    drawPatrolTrack(ctx, p0, p1 + 32, sy + 16, dir, '#94A3B8');
  }

  const cx = sx + 16;
  const cy = sy + 16;
  const rot = simT > 0 ? ((simT * SAW_SPIN_DEG_PER_SEC) * Math.PI) / 180 : 0;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);

  // Saw teeth circle
  const teeth = 14;
  ctx.beginPath();
  for (let i = 0; i < teeth * 2; i++) {
    const a = (i * Math.PI) / teeth;
    const r = i % 2 === 0 ? 15.5 : 11.5;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = '#CBD5E1';
  ctx.fill();
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Bronze center hub
  ctx.beginPath();
  ctx.arc(0, 0, 5, 0, Math.PI * 2);
  ctx.fillStyle = '#D09E48';
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

export function drawSpikeRow(ctx: CanvasRenderingContext2D, sr: { x: number; y: number; tile_count?: number }): void {
  const x = Number(sr.x ?? 0);
  const y = Number(sr.y ?? FLOOR_Y - SPIKE_TILE_H);
  const tc = Math.max(1, Math.floor(Number(sr.tile_count ?? 1)));
  const w = tc * SPIKE_TILE_W;

  ctx.fillStyle = '#525D6C';
  ctx.fillRect(x, y + 12, w, 4);
  for (let i = 0; i < tc; i++) {
    const sx = x + i * SPIKE_TILE_W;
    ctx.beginPath();
    ctx.moveTo(sx + 1, y + 12);
    ctx.lineTo(sx + SPIKE_TILE_W * 0.5, y);
    ctx.lineTo(sx + SPIKE_TILE_W - 1, y + 12);
    ctx.closePath();
    ctx.fillStyle = '#E2E8F0';
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
}

export function drawSpikePlatform(
  ctx: CanvasRenderingContext2D,
  sp: { x: number; y: number; tile_count?: number },
): void {
  const x = Number(sp.x ?? 0);
  const y = Number(sp.y ?? 84);
  const tc = Math.max(2, Math.floor(Number(sp.tile_count ?? 3)));
  const w = tc * SPIKE_TILE_W;

  // Iron girder bar
  drawRoundedRectPath(ctx, x, y, w, 11, 2);
  ctx.fillStyle = '#475569';
  ctx.fill();
  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 1.3;
  ctx.stroke();

  // Upward spike teeth
  for (let i = 0; i < tc; i++) {
    const sx = x + i * SPIKE_TILE_W;
    ctx.beginPath();
    ctx.moveTo(sx + 1, y);
    ctx.lineTo(sx + SPIKE_TILE_W * 0.5, y - 15);
    ctx.lineTo(sx + SPIKE_TILE_W - 1, y);
    ctx.closePath();
    ctx.fillStyle = '#CBD5E1';
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
}

export function drawSpikeBlock(
  ctx: CanvasRenderingContext2D,
  level: LevelData,
  sb: SpikeBlockData,
  simT: number,
  isThumbnail: boolean,
): void {
  const rail = level.rails?.[Math.floor(Number(sb.rail_index ?? 0))];
  const invalidRail = !rail || sb.rail_index < 0 || sb.rail_index >= (level.rails?.length ?? 0);
  const cpos = evalSimRailPositionPx(rail, Number(sb.t_offset ?? 0), Number(sb.speed ?? 2.8), simT);

  if (!isThumbnail) {
    const staticPt = evalRailPositionPx(rail, Number(sb.t_offset ?? 0));
    ctx.save();
    ctx.strokeStyle = invalidRail ? '#FF4D5A' : 'rgba(167, 139, 250, 0.75)';
    ctx.lineWidth = invalidRail ? 2 : 1.3;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(cpos.x, cpos.y);
    ctx.lineTo(staticPt.x, staticPt.y);
    ctx.stroke();
    ctx.setLineDash([]);
    if (invalidRail) {
      ctx.fillStyle = '#FF4D5A';
      ctx.font = '700 8px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`BAD R#${sb.rail_index}`, cpos.x, cpos.y - 16);
    }
    ctx.restore();
  }

  ctx.save();
  ctx.translate(cpos.x, cpos.y);
  ctx.rotate(simT * 2.4);

  // 4 directional spikes
  const dirs = [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5];
  for (const a of dirs) {
    ctx.save();
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(-4, -7);
    ctx.lineTo(0, -14);
    ctx.lineTo(4, -7);
    ctx.closePath();
    ctx.fillStyle = '#E2E8F0';
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.restore();
  }

  // Iron core block
  drawRoundedRectPath(ctx, -7, -7, 14, 14, 2.5);
  ctx.fillStyle = '#475569';
  ctx.fill();
  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
}

export function drawFlame(ctx: CanvasRenderingContext2D, x: number, isBlue: boolean, simT: number): void {
  const cx = Number(x ?? 0) + FLOOR_GAP_W * 0.5;
  const base = FLOOR_Y;
  const flicker = simT > 0 ? Math.sin(simT * 14 + x * 0.1) * 4 : 0;
  const h = 34 + flicker;

  ctx.save();
  // Outer flame plume
  ctx.beginPath();
  ctx.moveTo(cx - 10, base);
  ctx.quadraticCurveTo(cx - 12, base - h * 0.45, cx + flicker * 0.35, base - h);
  ctx.quadraticCurveTo(cx + 12, base - h * 0.45, cx + 10, base);
  ctx.closePath();
  ctx.fillStyle = isBlue ? '#1AC8FF' : '#FF6B1A';
  ctx.fill();
  ctx.strokeStyle = isBlue ? '#086694' : '#992800';
  ctx.lineWidth = 1.3;
  ctx.stroke();

  // Inner bright core
  ctx.beginPath();
  ctx.moveTo(cx - 5, base);
  ctx.quadraticCurveTo(cx - 6, base - h * 0.32, cx, base - h * 0.65);
  ctx.quadraticCurveTo(cx + 6, base - h * 0.32, cx + 5, base);
  ctx.closePath();
  ctx.fillStyle = isBlue ? '#EAFFFF' : '#FFF4B8';
  ctx.fill();
  ctx.restore();
}

export function drawCoin(ctx: CanvasRenderingContext2D, c: Point2D & { channel?: number }, simT: number): void {
  const bob = simT > 0 ? Math.sin(simT * 3.4 + c.x * 0.05) * 2 : 0;
  const cx = Number(c.x ?? 0) + 8;
  const cy = Number(c.y ?? 160) + 8 + bob;

  if (c.channel === 1 || c.channel === 2) {
    const chCol = c.channel === 1 ? '#38BDF8' : '#F59E0B';
    ctx.save();
    ctx.strokeStyle = chCol;
    ctx.lineWidth = 1.4;
    ctx.setLineDash([2.5, 2]);
    ctx.beginPath();
    ctx.arc(cx, cy, 10, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = chCol;
    ctx.font = '800 7px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(c.channel === 1 ? 'P+' : 'P-', cx, cy - 12);
    ctx.restore();
  }

  ctx.beginPath();
  ctx.ellipse(cx, cy, 6.2, 7.6, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#FFDA46';
  ctx.fill();
  ctx.strokeStyle = '#9E6208';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#FFF5B8';
  ctx.fillRect(cx - 1.2, cy - 3.8, 2.4, 7.6);
}

export function drawCollectibleStar(
  ctx: CanvasRenderingContext2D,
  s: Point2D,
  kind: 'star_yellow' | 'star_green' | 'star_red',
  simT: number,
): void {
  const bob = simT > 0 ? Math.sin(simT * 3 + s.x * 0.04) * 2.2 : 0;
  const cx = Number(s.x ?? 0) + 8;
  const cy = Number(s.y ?? 120) + 8 + bob;
  const fill = kind === 'star_green' ? '#46DE6A' : kind === 'star_red' ? '#F24455' : '#FFD23F';
  const stroke = kind === 'star_green' ? '#166E2E' : kind === 'star_red' ? '#80121E' : '#9E6208';

  drawStarPolygon(ctx, cx, cy, 8.5, 4.1, 5);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.4;
  ctx.stroke();
}

export function drawWonderCoin(ctx: CanvasRenderingContext2D, wc: WonderCoinData, simT: number): void {
  const bob = simT > 0 ? Math.sin(simT * 2.8 + wc.id) * 2.5 : 0;
  const cx = Number(wc.x ?? 0) + 12;
  const cy = Number(wc.y ?? 120) + 12 + bob;

  // Aurora outer halo ring
  ctx.beginPath();
  ctx.arc(cx, cy, 13.5, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(240, 98, 255, 0.72)';
  ctx.lineWidth = 2.4;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, 10.5, 0, Math.PI * 2);
  ctx.fillStyle = '#FFE047';
  ctx.fill();
  ctx.strokeStyle = '#A64BE0';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  drawStarPolygon(ctx, cx, cy, 6.2, 3, 5);
  ctx.fillStyle = '#D946EF';
  ctx.fill();

  // #id badge
  ctx.fillStyle = '#1E1B4B';
  ctx.fillRect(cx - 7, cy + 7, 14, 9);
  ctx.fillStyle = '#F5D0FE';
  ctx.font = '800 7.5px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`#${wc.id ?? 1}`, cx, cy + 11.5);
}

export function drawWonderBud(ctx: CanvasRenderingContext2D, wb: WonderBudData, simT: number): void {
  const x = Number(wb.x ?? 0);
  const y = Number(wb.y ?? 232);
  const cx = x + 11;
  const sway = simT > 0 ? Math.sin(simT * 3 + x * 0.05) * 1.6 : 0;
  const reward = wb.reward || 'coins';
  const petalColor = reward === 'bounce' ? '#46E06B' : reward === 'sparkle' ? '#F46EE0' : '#FFD23F';
  const badgeChar = reward === 'bounce' ? 'B' : reward === 'sparkle' ? 'S' : 'C';

  // Stem
  ctx.strokeStyle = '#36A644';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(cx, y + 21);
  ctx.lineTo(cx + sway, y + 9);
  ctx.stroke();

  // Petals
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.arc(cx + sway + Math.cos(a) * 4, y + 8 + Math.sin(a) * 4, 3.6, 0, Math.PI * 2);
    ctx.fillStyle = petalColor;
    ctx.fill();
    ctx.strokeStyle = '#581C87';
    ctx.lineWidth = 0.9;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(cx + sway, y + 8, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = '#FFF5C2';
  ctx.fill();

  // Reward badge
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(cx - 5, y + 13, 10, 9);
  ctx.fillStyle = petalColor;
  ctx.font = '800 7.5px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeChar, cx, y + 17.5);
}

export function drawWonderFlower(ctx: CanvasRenderingContext2D, wf: Point2D, simT: number): void {
  const cx = Number(wf.x ?? 0) + 13;
  const cy = Number(wf.y ?? 216) + 13 + (simT > 0 ? Math.sin(simT * 2.6) * 2.5 : 0);

  // Aura glow
  const grad = ctx.createRadialGradient(cx, cy, 3, cx, cy, 19);
  grad.addColorStop(0, 'rgba(62, 240, 255, 0.55)');
  grad.addColorStop(1, 'rgba(242, 100, 255, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, 19, 0, Math.PI * 2);
  ctx.fill();

  const rot = simT * 0.7;
  for (let i = 0; i < 5; i++) {
    const a = rot + (i * Math.PI * 2) / 5;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * 7.2, cy + Math.sin(a) * 7.2, 4.6, 0, Math.PI * 2);
    ctx.fillStyle = i % 2 === 0 ? '#3EF0FF' : '#F264FF';
    ctx.fill();
    ctx.strokeStyle = '#0C4A6E';
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(cx, cy, 4.8, 0, Math.PI * 2);
  ctx.fillStyle = '#FFE047';
  ctx.fill();
}

export function drawWonderSeed(ctx: CanvasRenderingContext2D, ws: Point2D, simT: number): void {
  const cx = Number(ws.x ?? 0) + 12;
  const cy = Number(ws.y ?? 124) + 12 + (simT > 0 ? Math.sin(simT * 2.8) * 3 : 0);

  ctx.beginPath();
  ctx.moveTo(cx, cy - 11);
  ctx.quadraticCurveTo(cx + 9, cy - 2, cx, cy + 11);
  ctx.quadraticCurveTo(cx - 9, cy - 2, cx, cy - 11);
  ctx.closePath();
  ctx.fillStyle = '#22E6D2';
  ctx.fill();
  ctx.strokeStyle = '#0C6E68';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Inner gold diamond
  ctx.beginPath();
  ctx.moveTo(cx, cy - 4);
  ctx.lineTo(cx + 4, cy);
  ctx.lineTo(cx, cy + 4);
  ctx.lineTo(cx - 4, cy);
  ctx.closePath();
  ctx.fillStyle = '#FFD84A';
  ctx.fill();
}
