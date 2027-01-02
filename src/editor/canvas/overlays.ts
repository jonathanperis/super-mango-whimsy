/**
 * Pure 2D Blueprint Overlay Renderers (Physics Arcs, Ghost Trails, Death Heatmap,
 * Validation Pulses, Gap Clearance Calipers, and Floating Pills).
 */
import {
  FLOOR_GAP_W,
  FLOOR_Y,
  GAME_H,
  TILE_SIZE,
  effectiveSpawn,
  worldWidthPx,
} from '../../level/coordinates';
import type {
  BouncepadData,
  LevelData,
  LevelPhysicsOverrides,
  Point2D,
} from '../../level/types';
import { ENGINE_PHYSICS_DEFAULTS, ENTITY_CATALOG, type EntityKind, type Rect2D } from '../catalog';
import {
  getEntityBoundsPx,
  getEntityLayer,
  listEntityRefs,
  type EntityRef,
  type GhostPoint,
  type LayerId,
  type ValidationIssue,
} from '../state';

const GRAVITY = 800;
const JUMP_VY = -325;
const APEX_VY_THRESHOLD = 48;
const APEX_GRAVITY_MULT = 0.88;
const FALL_GRAVITY_MULT = 1.05;
const MAX_FALL_SPEED = 560;
const ROLL_JUMP_SPEED_MULT = 1.16;
const WALL_JUMP_VX = 215;
const WALL_JUMP_VY = -310;
const WALL_JUMP_MIN_HEIGHT_PX = 66;

export interface GhostSegmentStyle {
  tier: 'slow' | 'brisk' | 'sprint' | 'wonder';
  stroke: string;
  dot: string;
  glow: string;
}

/** Classifies a playtest ghost sample into its speed/wonder trail color tier. */
export function classifyGhostSegmentStyle(
  pt: Pick<GhostPoint, 'vx' | 'vy' | 'wonder'>,
): GhostSegmentStyle {
  if (pt.wonder) {
    return {
      tier: 'wonder',
      stroke: '#E879F9',
      dot: '#F5D0FE',
      glow: 'rgba(232, 121, 249, 0.42)',
    };
  }
  const speed = Math.hypot(Number(pt.vx) || 0, Number(pt.vy) || 0);
  if (speed < 130) {
    return {
      tier: 'slow',
      stroke: '#38BDF8',
      dot: '#BAE6FD',
      glow: 'rgba(56, 189, 248, 0.28)',
    };
  }
  if (speed <= 225) {
    return {
      tier: 'brisk',
      stroke: '#34D399',
      dot: '#A7F3D0',
      glow: 'rgba(52, 211, 153, 0.34)',
    };
  }
  return {
    tier: 'sprint',
    stroke: '#FB923C',
    dot: '#FDE68A',
    glow: 'rgba(255, 185, 56, 0.45)',
  };
}

function clampVal(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function sameRef(a: EntityRef | null | undefined, b: EntityRef | null | undefined): boolean {
  return Boolean(a && b && a.kind === b.kind && a.index === b.index);
}

function isPlatformSurfaceKind(kind: EntityKind): boolean {
  return (
    kind === 'platform_terrace' ||
    kind === 'platform_pillar' ||
    kind === 'bridge' ||
    kind === 'float_platform'
  );
}

function getSelectionBoundingBox(level: LevelData, refs: EntityRef[]): Rect2D | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxR = -Infinity;
  let maxB = -Infinity;
  for (const ref of refs) {
    const b = getEntityBoundsPx(level, ref);
    if (!b) continue;
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.w > maxR) maxR = b.x + b.w;
    if (b.y + b.h > maxB) maxB = b.y + b.h;
  }
  if (!Number.isFinite(minX)) return null;
  return { x: minX, y: minY, w: maxR - minX, h: maxB - minY };
}

export function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

export function resolveEffectivePhysics(level: LevelData): Required<LevelPhysicsOverrides> {
  const out = { ...ENGINE_PHYSICS_DEFAULTS };
  const raw = level.physics || {};
  for (const key of Object.keys(ENGINE_PHYSICS_DEFAULTS) as Array<keyof LevelPhysicsOverrides>) {
    const v = Number(raw[key]);
    if (Number.isFinite(v) && v >= 0) {
      out[key] = v;
    }
  }
  return out;
}

export interface TrajectoryResult {
  points: Point2D[];
  apex: Point2D;
  landing: Point2D;
  maxRisePx: number;
  reachPx: number;
}

interface TrajectorySimOptions {
  rollCarryMinSpeed?: number;
  airFriction?: number;
}

const TRAJECTORY_CACHE_LIMIT = 256;
const canonicalTrajectoryCache = new Map<string, TrajectoryResult>();

function computeCanonicalJumpTrajectory(
  startY: number,
  vx: number,
  initVy: number,
  floorStopY: number,
  rollCarryMinSpeed?: number,
  airFriction?: number,
): TrajectoryResult {
  const key = `${startY}|${vx}|${initVy}|${floorStopY}|${rollCarryMinSpeed ?? ''}|${airFriction ?? ''}`;
  const cached = canonicalTrajectoryCache.get(key);
  if (cached) return cached;

  const dt = 1 / 60;
  let x = 0;
  let y = startY;
  let curVx = vx;
  let vy = initVy;
  let minY = startY;
  let apex: Point2D = { x: 0, y: startY };
  const points: Point2D[] = [{ x, y }];
  let result: TrajectoryResult | null = null;

  for (let step = 0; step < 140; step++) {
    let effG = GRAVITY;
    if (Math.abs(vy) < APEX_VY_THRESHOLD) {
      effG = GRAVITY * APEX_GRAVITY_MULT;
    } else if (vy > APEX_VY_THRESHOLD) {
      effG = GRAVITY * FALL_GRAVITY_MULT;
    }
    vy = Math.min(MAX_FALL_SPEED, vy + effG * dt);

    if (rollCarryMinSpeed !== undefined && airFriction !== undefined) {
      const sign = Math.sign(curVx);
      const drag = airFriction * 0.22 * dt;
      curVx = sign * Math.max(rollCarryMinSpeed, Math.abs(curVx) - drag);
    }

    const prevX = x;
    const prevY = y;
    x += curVx * dt;
    y += vy * dt;

    if (y < minY) {
      minY = y;
      apex = { x, y };
    }

    if (y >= floorStopY && vy > 0 && step > 4) {
      const frac = clampVal((floorStopY - prevY) / Math.max(1e-6, y - prevY), 0, 1);
      const landPt: Point2D = { x: prevX + (x - prevX) * frac, y: floorStopY };
      points.push(landPt);
      result = {
        points,
        apex,
        landing: landPt,
        maxRisePx: Math.max(0, Math.round(startY - minY)),
        reachPx: Math.round(Math.abs(landPt.x)),
      };
      break;
    }

    points.push({ x, y });
    if (y > GAME_H + 24) break;
  }

  if (!result) {
    const last = points[points.length - 1];
    result = {
      points,
      apex,
      landing: last,
      maxRisePx: Math.max(0, Math.round(startY - minY)),
      reachPx: Math.round(Math.abs(last.x)),
    };
  }

  if (canonicalTrajectoryCache.size >= TRAJECTORY_CACHE_LIMIT) {
    const oldest = canonicalTrajectoryCache.keys().next().value;
    if (oldest !== undefined) canonicalTrajectoryCache.delete(oldest);
  }
  canonicalTrajectoryCache.set(key, result);
  return result;
}

export function computeJumpTrajectory(
  startX: number,
  startY: number,
  vx: number,
  initVy: number,
  floorStopY: number,
  opts?: TrajectorySimOptions,
): TrajectoryResult {
  const base = computeCanonicalJumpTrajectory(
    startY,
    vx,
    initVy,
    floorStopY,
    opts?.rollCarryMinSpeed,
    opts?.airFriction,
  );
  if (startX === 0) return base;
  const pts = new Array<Point2D>(base.points.length);
  for (let i = 0; i < base.points.length; i += 1) {
    const p = base.points[i];
    pts[i] = { x: p.x + startX, y: p.y };
  }
  return {
    points: pts,
    apex: { x: base.apex.x + startX, y: base.apex.y },
    landing: { x: base.landing.x + startX, y: base.landing.y },
    maxRisePx: base.maxRisePx,
    reachPx: base.reachPx,
  };
}

function measureArcReachAtY(arc: TrajectoryResult, startY: number, targetY: number): number {
  const minY = startY - arc.maxRisePx;
  if (targetY < minY - 4) return 0;
  const clampedTarget = Math.max(minY, targetY);
  let apexIdx = 0;
  for (let i = 1; i < arc.points.length; i++) {
    if (arc.points[i].y < arc.points[apexIdx].y) apexIdx = i;
  }
  for (let i = Math.max(1, apexIdx); i < arc.points.length; i++) {
    const a = arc.points[i - 1];
    const b = arc.points[i];
    if (a.y <= clampedTarget && b.y >= clampedTarget) {
      const frac = clampVal((clampedTarget - a.y) / Math.max(1e-6, b.y - a.y), 0, 1);
      return Math.abs(a.x + (b.x - a.x) * frac - arc.points[0].x);
    }
  }
  return 0;
}

export type GapReachTier = 'emerald' | 'amber' | 'rose';

export function evaluateGapClearance(
  phys: Required<LevelPhysicsOverrides>,
  gapPx: number,
  yA: number,
  yB: number,
): { tier: GapReachTier; sprintReach: number; rollReach: number } {
  const lowerY = Math.max(yA, yB);
  const higherY = Math.min(yA, yB);
  const sprintArc = computeJumpTrajectory(0, lowerY, phys.run_max_speed, JUMP_VY, GAME_H + 24);
  const rollArc = computeJumpTrajectory(
    0,
    lowerY,
    phys.run_max_speed * ROLL_JUMP_SPEED_MULT,
    JUMP_VY,
    GAME_H + 24,
    { rollCarryMinSpeed: phys.run_max_speed, airFriction: phys.air_friction },
  );
  const sprintReach = measureArcReachAtY(sprintArc, lowerY, higherY);
  const rollReach = measureArcReachAtY(rollArc, lowerY, higherY);

  if (sprintReach <= 0 && rollReach <= 0) {
    return { tier: 'rose', sprintReach: 0, rollReach: 0 };
  }
  if (gapPx <= sprintReach * 0.9) {
    return { tier: 'emerald', sprintReach, rollReach };
  }
  if (gapPx <= rollReach) {
    return { tier: 'amber', sprintReach, rollReach };
  }
  return { tier: 'rose', sprintReach, rollReach };
}

interface MergedFloorGap {
  x0: number;
  x1: number;
  indices: number[];
}

function getMergedFloorGapIntervals(gaps: number[] | undefined, worldW: number): MergedFloorGap[] {
  if (!Array.isArray(gaps) || gaps.length === 0) return [];
  const items = gaps
    .map((gx, idx) => ({ gx: Number(gx), idx }))
    .filter((item) => Number.isFinite(item.gx))
    .map((item) => ({
      x0: clampVal(item.gx, 0, worldW),
      x1: clampVal(item.gx + FLOOR_GAP_W, 0, worldW),
      idx: item.idx,
    }))
    .filter((item) => item.x1 > item.x0)
    .sort((a, b) => a.x0 - b.x0);

  const merged: MergedFloorGap[] = [];
  for (const item of items) {
    const prev = merged[merged.length - 1];
    if (prev && item.x0 <= prev.x1 + 1) {
      prev.x1 = Math.max(prev.x1, item.x1);
      prev.indices.push(item.idx);
    } else {
      merged.push({ x0: item.x0, x1: item.x1, indices: [item.idx] });
    }
  }
  return merged;
}

export function drawFloatingPill(
  ctx: CanvasRenderingContext2D,
  cx: number,
  y: number,
  text: string,
  accent: string,
): void {
  ctx.save();
  ctx.font = '700 9px system-ui, -apple-system, sans-serif';
  const w = Math.max(44, ctx.measureText(text).width + 12);
  const h = 15;
  roundedRectPath(ctx, cx - w * 0.5, y - h * 0.5, w, h, 4);
  ctx.fillStyle = 'rgba(13, 19, 31, 0.92)';
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.fillStyle = '#F8FAFC';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, y + 0.5);
  ctx.restore();
}

export interface JumpArc3DDescriptor {
  points: readonly Point2D[];
  apex: Point2D;
  landing: Point2D;
  kind: 'walk' | 'sprint' | 'bounce';
}

export function isJumpArcAnchorKind(kind: EntityKind): boolean {
  return (
    kind === 'platform_terrace' ||
    kind === 'platform_pillar' ||
    kind === 'bridge' ||
    kind === 'float_platform' ||
    kind === 'bouncepad_small' ||
    kind === 'bouncepad_medium' ||
    kind === 'bouncepad_high' ||
    kind === 'player_start'
  );
}

/**
 * Builds physics-accurate Walk/Sprint/Bounce trajectory descriptors for selected
 * Studio anchor entities (capped at 2 anchors so multi-select stays legible).
 */
export function build3dJumpEnvelopeArcsForSelection(
  level: LevelData,
  selection: readonly EntityRef[],
  layerVisible: Record<LayerId, boolean>,
): JumpArc3DDescriptor[] {
  const phys = resolveEffectivePhysics(level);
  const arcs: JumpArc3DDescriptor[] = [];
  const anchors: EntityRef[] = [];
  for (const ref of selection) {
    if (!isJumpArcAnchorKind(ref.kind)) continue;
    if (layerVisible[getEntityLayer(ref.kind)] === false) continue;
    if (anchors.some((a) => sameRef(a, ref))) continue;
    anchors.push(ref);
    if (anchors.length >= 2) break;
  }

  for (const ref of anchors) {
    if (ref.kind === 'player_start') {
      const spawn = effectiveSpawn(level);
      const walk = computeJumpTrajectory(spawn.x + 24, spawn.y, phys.walk_max_speed, JUMP_VY, FLOOR_Y);
      const sprint = computeJumpTrajectory(spawn.x + 24, spawn.y, phys.run_max_speed, JUMP_VY, FLOOR_Y);
      arcs.push(
        { points: walk.points, apex: walk.apex, landing: walk.landing, kind: 'walk' },
        { points: sprint.points, apex: sprint.apex, landing: sprint.landing, kind: 'sprint' },
      );
      continue;
    }

    if (
      ref.kind === 'bouncepad_small' ||
      ref.kind === 'bouncepad_medium' ||
      ref.kind === 'bouncepad_high'
    ) {
      const list =
        ref.kind === 'bouncepad_small'
          ? level.bouncepads_small
          : ref.kind === 'bouncepad_medium'
            ? level.bouncepads_medium
            : level.bouncepads_high;
      const bp = list?.[ref.index];
      if (!bp) continue;
      const launchVy = Number(bp.launch_vy ?? -410);
      const bounce = computeJumpTrajectory(
        bp.x + 24,
        FLOOR_Y - 18,
        phys.walk_max_speed * 0.85,
        launchVy,
        FLOOR_Y,
      );
      arcs.push({ points: bounce.points, apex: bounce.apex, landing: bounce.landing, kind: 'bounce' });
      continue;
    }

    const b = getEntityBoundsPx(level, ref);
    if (!b) continue;
    const rightWalk = computeJumpTrajectory(b.x + b.w, b.y, phys.walk_max_speed, JUMP_VY, FLOOR_Y);
    const rightSprint = computeJumpTrajectory(b.x + b.w, b.y, phys.run_max_speed, JUMP_VY, FLOOR_Y);
    arcs.push(
      { points: rightWalk.points, apex: rightWalk.apex, landing: rightWalk.landing, kind: 'walk' },
      { points: rightSprint.points, apex: rightSprint.apex, landing: rightSprint.landing, kind: 'sprint' },
    );
    if (b.x > 48) {
      const leftWalk = computeJumpTrajectory(b.x, b.y, -phys.walk_max_speed, JUMP_VY, FLOOR_Y);
      arcs.push({ points: leftWalk.points, apex: leftWalk.apex, landing: leftWalk.landing, kind: 'walk' });
    }
  }
  return arcs;
}

export function drawPhysicsArcsOverlay(
  ctx: CanvasRenderingContext2D,
  level: LevelData,
  zoom: number,
  selection: EntityRef[],
  hoverRef: EntityRef | null,
  layerVisible: Record<LayerId, boolean>,
  opts?: { selectedOnly?: boolean },
): void {
  const selectedOnly = Boolean(opts?.selectedOnly);
  const phys = resolveEffectivePhysics(level);
  const lw = clampVal(1.6 / Math.min(zoom, 1.4), 1, 2.2);
  const placedPills: Rect2D[] = [];

  type TrajectoryLabelSpec =
    | string
    | { text: string; t?: number; dx?: number; dy?: number; dir?: 1 | -1 };

  const resolvePillPos = (
    prefX: number,
    prefY: number,
    pillW: number,
    pillH: number,
    dir: 1 | -1,
  ): { x: number; y: number } => {
    const pad = 4;
    const minY = 10 + pillH * 0.5;
    const maxY = GAME_H - 12 - pillH * 0.5;
    const toRect = (cx: number, cy: number): Rect2D => ({
      x: cx - pillW * 0.5,
      y: cy - pillH * 0.5,
      w: pillW,
      h: pillH,
    });
    const overlapsPlaced = (r: Rect2D): boolean =>
      placedPills.some(
        (p) =>
          r.x - pad < p.x + p.w &&
          r.x + r.w + pad > p.x &&
          r.y - pad < p.y + p.h &&
          r.y + r.h + pad > p.y,
      );

    const candidates: Array<[number, number]> = [
      [0, 0],
      [0, -16],
      [0, 16],
      [dir * 26, -14],
      [dir * -26, -14],
      [0, -32],
      [0, 32],
      [dir * 52, 0],
      [dir * -52, 0],
      [dir * 38, -28],
      [dir * 38, 28],
      [0, -48],
      [0, 48],
    ];

    for (const [ox, oy] of candidates) {
      const cx = prefX + ox;
      const cy = clampVal(prefY + oy, minY, maxY);
      const rect = toRect(cx, cy);
      if (!overlapsPlaced(rect)) {
        placedPills.push(rect);
        return { x: cx, y: cy };
      }
    }

    for (let step = 1; step <= 14; step++) {
      const cx = prefX + dir * step * 16;
      const cy = clampVal(prefY - step * (pillH + pad), minY, maxY);
      const rect = toRect(cx, cy);
      if (!overlapsPlaced(rect)) {
        placedPills.push(rect);
        return { x: cx, y: cy };
      }
    }

    const fallbackCy = clampVal(prefY, minY, maxY);
    placedPills.push(toRect(prefX, fallbackCy));
    return { x: prefX, y: fallbackCy };
  };

  const drawLandingDiamond = (pt: Point2D, color: string) => {
    ctx.save();
    ctx.translate(pt.x, pt.y);
    ctx.rotate(Math.PI * 0.25);
    const d = 4.4;
    ctx.fillStyle = color;
    ctx.fillRect(-d * 0.5, -d * 0.5, d, d);
    ctx.strokeStyle = '#0B1320';
    ctx.lineWidth = 1.1;
    ctx.strokeRect(-d * 0.5, -d * 0.5, d, d);
    ctx.restore();
  };

  const drawTrajectory = (
    arc: TrajectoryResult,
    color: string,
    dashPattern: number[],
    label?: TrajectoryLabelSpec,
    showLanding = true,
  ) => {
    const pts = arc.points;
    if (pts.length < 2) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    if (dashPattern.length > 0) {
      ctx.setLineDash(dashPattern);
      if (dashPattern[0] <= 2.5) {
        ctx.lineCap = 'round';
      }
    }
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineCap = 'butt';

    ctx.beginPath();
    ctx.arc(arc.apex.x, arc.apex.y, 2.8, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();

    if (showLanding) {
      drawLandingDiamond(arc.landing, color);
    }

    if (label) {
      const spec = typeof label === 'string' ? { text: label } : label;
      const anchor =
        typeof spec.t === 'number'
          ? pts[clampVal(Math.round((pts.length - 1) * spec.t), 0, pts.length - 1)]
          : arc.apex;
      const prefX = anchor.x + (spec.dx ?? 0);
      const prefY = anchor.y + (spec.dy ?? -12);
      const dir: 1 | -1 = spec.dir ?? (pts[pts.length - 1].x >= pts[0].x ? 1 : -1);

      ctx.font = '700 8px system-ui, -apple-system, sans-serif';
      const pillW = Math.ceil(ctx.measureText(spec.text).width) + 8;
      const pillH = 12;
      const pos = resolvePillPos(prefX, prefY, pillW, pillH, dir);

      if (Math.hypot(pos.x - anchor.x, pos.y - anchor.y) > 20) {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.globalAlpha *= 0.45;
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(anchor.x, anchor.y);
        ctx.lineTo(pos.x, pos.y);
        ctx.stroke();
        ctx.restore();
      }

      roundedRectPath(ctx, pos.x - pillW * 0.5, pos.y - pillH * 0.5, pillW, pillH, 3);
      ctx.fillStyle = 'rgba(13, 19, 31, 0.90)';
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 0.9;
      ctx.stroke();

      ctx.fillStyle = '#F8FAFC';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(spec.text, pos.x, pos.y + 0.5);
    }
    ctx.restore();
  };

  const drawLipEnvelope = (
    lipX: number,
    lipY: number,
    dir: 1 | -1,
    includeRoll: boolean,
    alphaScale: number,
  ) => {
    const walkArc = computeJumpTrajectory(lipX, lipY, dir * phys.walk_max_speed, JUMP_VY, FLOOR_Y);
    const runArc = computeJumpTrajectory(lipX, lipY, dir * phys.run_max_speed, JUMP_VY, FLOOR_Y);
    drawTrajectory(walkArc, `rgba(62, 240, 255, ${(0.82 * alphaScale).toFixed(2)})`, [], {
      text: `Walk ${walkArc.reachPx}px`,
      t: 0.34,
      dx: dir * -8,
      dy: -10,
      dir,
    });
    drawTrajectory(runArc, `rgba(255, 214, 56, ${(0.86 * alphaScale).toFixed(2)})`, [6, 4], {
      text: `Sprint ${runArc.reachPx}px`,
      t: 0.56,
      dx: dir * 10,
      dy: -18,
      dir,
    });
    if (includeRoll) {
      const rollArc = computeJumpTrajectory(
        lipX,
        lipY,
        dir * phys.run_max_speed * ROLL_JUMP_SPEED_MULT,
        JUMP_VY,
        FLOOR_Y,
        { rollCarryMinSpeed: phys.run_max_speed, airFriction: phys.air_friction },
      );
      drawTrajectory(rollArc, `rgba(244, 132, 188, ${(0.88 * alphaScale).toFixed(2)})`, [2, 3.5], {
        text: `Roll ${rollArc.reachPx}px`,
        t: 0.78,
        dx: dir * 20,
        dy: -8,
        dir,
      });
    }
  };

  const drawWallJumpArc = (wallX: number, box: Rect2D, kickDir: 1 | -1) => {
    const kickY = Math.round(box.y + Math.min(box.h - 16, Math.max(24, box.h * 0.48)));
    const slideTopY = Math.min(kickY - 12, box.y + 12);
    const wallCol = 'rgba(110, 231, 183, 0.90)';

    ctx.save();
    ctx.strokeStyle = wallCol;
    ctx.lineWidth = lw * 1.1;
    ctx.beginPath();
    ctx.moveTo(wallX + kickDir * 2.5, slideTopY);
    ctx.lineTo(wallX + kickDir * 2.5, kickY);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(wallX + kickDir * 2.5, kickY, 2.8, 0, Math.PI * 2);
    ctx.fillStyle = '#6EE7B7';
    ctx.fill();
    ctx.restore();

    const wjArc = computeJumpTrajectory(wallX, kickY, kickDir * WALL_JUMP_VX, WALL_JUMP_VY, FLOOR_Y);
    drawTrajectory(wjArc, wallCol, [7, 3, 2, 3], {
      text: `Wall ${wjArc.reachPx}px`,
      t: 0.52,
      dx: kickDir * 14,
      dy: -12,
      dir: kickDir,
    });
  };

  if (!selectedOnly || selection.some((r) => r.kind === 'player_start')) {
    const spawn = effectiveSpawn(level);
    drawLipEnvelope(spawn.x + 24, spawn.y, 1, true, 1.0);
  }

  const allPads: Array<{ kind: EntityKind; index: number; bp: BouncepadData }> = [
    ...(level.bouncepads_small || []).map((bp, index) => ({
      kind: 'bouncepad_small' as EntityKind,
      index,
      bp,
    })),
    ...(level.bouncepads_medium || []).map((bp, index) => ({
      kind: 'bouncepad_medium' as EntityKind,
      index,
      bp,
    })),
    ...(level.bouncepads_high || []).map((bp, index) => ({
      kind: 'bouncepad_high' as EntityKind,
      index,
      bp,
    })),
  ];
  for (const item of allPads) {
    const isSelected = selection.some((r) => r.kind === item.kind && r.index === item.index);
    const isHovered = hoverRef?.kind === item.kind && hoverRef.index === item.index;
    if (selectedOnly && !isSelected) continue;
    const launchVy = Number(item.bp.launch_vy ?? -410);
    const arc = computeJumpTrajectory(
      item.bp.x + 24,
      FLOOR_Y - 18,
      phys.walk_max_speed * 0.85,
      launchVy,
      FLOOR_Y,
    );
    const alpha = isSelected || isHovered ? 0.92 : 0.36;
    const col =
      item.bp.pad_type === 'RED'
        ? `rgba(255, 92, 108, ${alpha})`
        : item.bp.pad_type === 'WOOD'
          ? `rgba(255, 214, 64, ${alpha})`
          : `rgba(82, 224, 108, ${alpha})`;
    drawTrajectory(
      arc,
      col,
      [5, 4],
      isSelected || isHovered ? `Apex +${arc.maxRisePx}px` : undefined,
      isSelected || isHovered,
    );
  }

  const selectedPlatforms: EntityRef[] = [];
  for (const ref of selection) {
    if (!isPlatformSurfaceKind(ref.kind)) continue;
    if (layerVisible[getEntityLayer(ref.kind)] === false) continue;
    if (!selectedPlatforms.some((r) => sameRef(r, ref))) {
      selectedPlatforms.push(ref);
    }
  }

  for (const ref of selectedPlatforms) {
    const b = getEntityBoundsPx(level, ref);
    if (!b) continue;
    drawLipEnvelope(b.x + b.w, b.y, 1, true, 1.0);
    if (b.x > 8) {
      drawLipEnvelope(b.x, b.y, -1, true, 0.85);
    }
    if (ref.kind === 'platform_terrace' && b.h > WALL_JUMP_MIN_HEIGHT_PX) {
      drawWallJumpArc(b.x + b.w, b, 1);
      if (b.x >= 16) {
        drawWallJumpArc(b.x, b, -1);
      }
    }
  }

  if (
    !selectedOnly &&
    hoverRef &&
    isPlatformSurfaceKind(hoverRef.kind) &&
    layerVisible[getEntityLayer(hoverRef.kind)] !== false &&
    !selectedPlatforms.some((r) => sameRef(r, hoverRef))
  ) {
    const b = getEntityBoundsPx(level, hoverRef);
    if (b) {
      drawLipEnvelope(b.x + b.w, b.y, 1, false, 0.9);
      if (b.x > 8) {
        drawLipEnvelope(b.x, b.y, -1, false, 0.78);
      }
    }
  }
}

export function drawBestClearGhostOverlay(
  ctx: CanvasRenderingContext2D,
  trail: GhostPoint[],
  zoom: number,
): void {
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 214, 70, 0.85)';
  ctx.lineWidth = clampVal(2.0 / Math.min(zoom, 1.4), 1.4, 2.8);
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(trail[0].x, trail[0].y - 8);
  for (let i = 1; i < trail.length; i++) {
    ctx.lineTo(trail[i].x, trail[i].y - 8);
  }
  ctx.stroke();
  ctx.restore();
}

export function drawDeathHeatmapOverlay(
  ctx: CanvasRenderingContext2D,
  points: ReadonlyArray<{ x: number; y: number; cause: string }>,
  zoom: number,
): void {
  ctx.save();
  const r = clampVal(18 / Math.sqrt(Math.max(0.4, zoom)), 12, 28);
  for (const pt of points) {
    const grad = ctx.createRadialGradient(pt.x, pt.y - 8, 1, pt.x, pt.y - 8, r);
    grad.addColorStop(0, 'rgba(244, 63, 94, 0.52)');
    grad.addColorStop(0.55, 'rgba(251, 146, 60, 0.24)');
    grad.addColorStop(1, 'rgba(244, 63, 94, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y - 8, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fda4af';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(pt.x - 4, pt.y - 12);
    ctx.lineTo(pt.x + 4, pt.y - 4);
    ctx.moveTo(pt.x + 4, pt.y - 12);
    ctx.lineTo(pt.x - 4, pt.y - 4);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawOnionSkinGhostsOverlay(
  ctx: CanvasRenderingContext2D,
  history: ReadonlyArray<ReadonlyArray<GhostPoint>>,
  zoom: number,
): void {
  if (!history || history.length === 0) return;
  const alphas = [0.22, 0.42];
  const oldCount = history.length - 1;
  for (let h = 0; h < oldCount; h++) {
    const trail = history[h];
    if (trail.length < 2) continue;
    ctx.save();
    ctx.globalAlpha = alphas[Math.max(0, alphas.length - oldCount + h)] ?? 0.28;
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = clampVal(2.0 / Math.min(zoom, 1.4), 1.4, 2.6);
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(trail[0].x, trail[0].y - 8);
    for (let i = 1; i < trail.length; i++) {
      ctx.lineTo(trail[i].x, trail[i].y - 8);
    }
    ctx.stroke();
    ctx.restore();
  }
  const latest = history[history.length - 1];
  if (latest && latest.length >= 2) {
    drawGhostTrailOverlay(ctx, [...latest], zoom);
  }
}

export function drawGhostTrailOverlay(
  ctx: CanvasRenderingContext2D,
  trail: GhostPoint[],
  zoom: number,
): void {
  if (trail.length < 2) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const baseLw = clampVal(2.6 / Math.min(zoom, 1.4), 1.8, 3.4);

  let peakIdx = -1;
  let peakSpeed = 0;
  for (let i = 0; i < trail.length; i++) {
    const spd = Math.hypot(Number(trail[i].vx) || 0, Number(trail[i].vy) || 0);
    if (spd > peakSpeed) {
      peakSpeed = spd;
      peakIdx = i;
    }
  }

  // Batch consecutive same-style runs into single glow + core stroke calls (~6x fewer Canvas2D ops).
  let runGlow = '';
  let runStroke = '';
  const glowPass = () => {
    ctx.lineWidth = baseLw * 2.1;
    let active = '';
    for (let i = 1; i < trail.length; i++) {
      const a = trail[i - 1];
      const b = trail[i];
      if (!Number.isFinite(a.x) || !Number.isFinite(a.y) || !Number.isFinite(b.x) || !Number.isFinite(b.y)) {
        continue;
      }
      const style = classifyGhostSegmentStyle(b);
      if (style.glow !== active) {
        if (active) ctx.stroke();
        active = style.glow;
        ctx.strokeStyle = active;
        ctx.beginPath();
      }
      ctx.moveTo(a.x, a.y - 8);
      ctx.lineTo(b.x, b.y - 8);
    }
    if (active) ctx.stroke();
  };
  glowPass();

  ctx.lineWidth = baseLw;
  for (let i = 1; i < trail.length; i++) {
    const a = trail[i - 1];
    const b = trail[i];
    if (!Number.isFinite(a.x) || !Number.isFinite(a.y) || !Number.isFinite(b.x) || !Number.isFinite(b.y)) {
      continue;
    }
    const style = classifyGhostSegmentStyle(b);
    if (style.stroke !== runStroke) {
      if (runStroke) ctx.stroke();
      runStroke = style.stroke;
      runGlow = style.glow;
      ctx.strokeStyle = runStroke;
      ctx.beginPath();
    }
    ctx.moveTo(a.x, a.y - 8);
    ctx.lineTo(b.x, b.y - 8);
  }
  if (runStroke) ctx.stroke();
  void runGlow;

  let lastDot = trail[0];
  for (let i = 0; i < trail.length; i++) {
    const p = trail[i];
    const prev = i > 0 ? trail[i - 1] : null;
    const isApex = Boolean(prev && !prev.onGround && !p.onGround && prev.vy <= 0 && p.vy > 0);
    const isTakeoff = Boolean(prev && prev.onGround && !p.onGround);
    const isEndpoint = i === 0 || i === trail.length - 1;
    const spaced = Math.hypot(p.x - lastDot.x, p.y - lastDot.y) >= 22;

    if (isEndpoint || isApex || isTakeoff || spaced) {
      const style = classifyGhostSegmentStyle(p);
      const radius = i === trail.length - 1 ? 4.2 : isApex ? 3.2 : 2.1;

      if (isApex) {
        ctx.beginPath();
        ctx.arc(p.x, p.y - 8, 5.5, 0, Math.PI * 2);
        ctx.strokeStyle = style.stroke;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.arc(p.x, p.y - 8, radius, 0, Math.PI * 2);
      ctx.fillStyle = style.dot;
      ctx.fill();

      if (i === trail.length - 1 || isApex) {
        ctx.strokeStyle = '#0B111E';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      lastDot = p;
    }
  }

  if (peakIdx >= 0 && peakSpeed > 225 && trail.length >= 3) {
    const peakPt = trail[peakIdx];
    const peakStyle = classifyGhostSegmentStyle(peakPt);
    ctx.beginPath();
    ctx.arc(peakPt.x, peakPt.y - 8, 5.8, 0, Math.PI * 2);
    ctx.strokeStyle = peakStyle.dot;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(peakPt.x, peakPt.y - 8, 3.0, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();

    if (zoom >= 0.85) {
      drawFloatingPill(ctx, peakPt.x, peakPt.y - 24, `Peak ${Math.round(peakSpeed)}px/s`, peakStyle.stroke);
    }
  }

  ctx.restore();
}

export function drawValidationIssuesOverlay(
  ctx: CanvasRenderingContext2D,
  level: LevelData,
  issues: ValidationIssue[],
  nowMs: number,
  zoom: number,
): void {
  const pulse = 0.55 + 0.45 * Math.sin(nowMs * 0.006);
  const drawnXMarkers = new Set<number>();

  for (const issue of issues) {
    const isErr = issue.severity === 'error';
    const stroke = isErr
      ? `rgba(255, 77, 90, ${0.45 + 0.55 * pulse})`
      : `rgba(255, 185, 56, ${0.45 + 0.55 * pulse})`;

    if (issue.ref) {
      const b = getEntityBoundsPx(level, issue.ref);
      if (!b) continue;
      ctx.save();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = (2.4 + pulse * 0.8) / Math.min(zoom, 1.5);
      roundedRectPath(ctx, b.x - 3, b.y - 3, b.w + 6, b.h + 6, 4);
      ctx.stroke();

      const bx = b.x + b.w + 2;
      const by = b.y - 2;
      ctx.beginPath();
      ctx.arc(bx, by, 6, 0, Math.PI * 2);
      ctx.fillStyle = isErr ? '#FF4D5A' : '#F59E0B';
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 8px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('!', bx, by + 0.5);
      ctx.restore();
    } else if (Number.isFinite(issue.xPx)) {
      const x = Math.round(issue.xPx!);
      if (drawnXMarkers.has(x)) continue;
      drawnXMarkers.add(x);
      ctx.save();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(x, 24);
      ctx.lineTo(x, GAME_H);
      ctx.stroke();
      ctx.restore();
    }
  }
}

export interface GapRulerOverlayContext {
  selection: EntityRef[];
  hoverRef: EntityRef | null;
  hoverWorld: Point2D | null;
  tool: string;
  activeBrushKind: EntityKind;
  layerVisible: Record<LayerId, boolean>;
  dragMode: string | null;
  dragRef: EntityRef | null;
  dragKind: EntityKind | null;
  snapCoord: (val: number, altKey: boolean) => number;
}

export function drawGapClearanceRulersOverlay(
  ctx: CanvasRenderingContext2D,
  level: LevelData,
  zoom: number,
  state: GapRulerOverlayContext,
): void {
  const phys = resolveEffectivePhysics(level);
  const worldW = worldWidthPx(level);
  const mergedGaps = getMergedFloorGapIntervals(level.floor_gaps, worldW);
  const invZoom = 1 / Math.min(zoom, 1.5);

  interface CaliperSpec {
    x0: number;
    x1: number;
    y0: number;
    y1: number;
    caliperY: number;
    tier: GapReachTier;
  }
  const calipers: CaliperSpec[] = [];
  const addCaliper = (x0: number, x1: number, y0: number, y1: number, caliperY: number) => {
    const gapPx = x1 - x0;
    if (gapPx <= 1) return;
    if (
      calipers.some(
        (c) =>
          Math.abs(c.x0 - x0) <= 2 &&
          Math.abs(c.x1 - x1) <= 2 &&
          Math.abs(c.caliperY - caliperY) <= 18,
      )
    ) {
      return;
    }
    const { tier } = evaluateGapClearance(phys, gapPx, y0, y1);
    calipers.push({ x0, x1, y0, y1, caliperY, tier });
  };

  const gapRefs: EntityRef[] = [];
  if (state.hoverRef?.kind === 'floor_gap') gapRefs.push(state.hoverRef);
  for (const ref of state.selection) {
    if (ref.kind === 'floor_gap' && !gapRefs.some((r) => sameRef(r, ref))) {
      gapRefs.push(ref);
    }
  }
  if (gapRefs.length > 0 && state.layerVisible.terrain !== false) {
    for (const ref of gapRefs) {
      const mg = mergedGaps.find((g) => g.indices.includes(ref.index));
      if (!mg) continue;
      addCaliper(mg.x0, mg.x1, FLOOR_Y, FLOOR_Y, FLOOR_Y - 14);
    }
  }

  let activeBox: Rect2D | null = null;
  let excludeRefs: EntityRef[] = [];

  if (state.dragMode === 'move') {
    const platSel = state.selection.filter((r) => isPlatformSurfaceKind(r.kind));
    if (platSel.length > 0) {
      activeBox = getSelectionBoundingBox(level, platSel);
      excludeRefs = state.selection;
    }
  } else if (state.dragMode === 'handle' && state.dragRef && isPlatformSurfaceKind(state.dragRef.kind)) {
    activeBox = getEntityBoundsPx(level, state.dragRef);
    excludeRefs = [state.dragRef];
  } else if (
    state.dragMode === 'place' &&
    state.dragRef &&
    state.dragKind &&
    isPlatformSurfaceKind(state.dragKind)
  ) {
    activeBox = getEntityBoundsPx(level, state.dragRef);
    excludeRefs = [state.dragRef];
  } else if (
    !state.dragMode &&
    state.hoverWorld &&
    (state.tool === 'place' || state.tool === 'paint') &&
    isPlatformSurfaceKind(state.activeBrushKind)
  ) {
    const sx = state.snapCoord(state.hoverWorld.x, false);
    const sy = state.snapCoord(state.hoverWorld.y, false);
    const spec = ENTITY_CATALOG[state.activeBrushKind];
    const preview = spec.createDefault(sx, sy, level);
    activeBox = spec.getBoundsPx(preview, level);
  }

  if (activeBox) {
    const maxNeighborDist = 420;
    let bestLeft: { box: Rect2D; gap: number; dy: number } | null = null;
    let bestRight: { box: Rect2D; gap: number; dy: number } | null = null;

    for (const ref of listEntityRefs(level)) {
      if (!isPlatformSurfaceKind(ref.kind)) continue;
      if (excludeRefs.some((e) => sameRef(e, ref))) continue;
      if (state.layerVisible[getEntityLayer(ref.kind)] === false) continue;
      const nb = getEntityBoundsPx(level, ref);
      if (!nb) continue;
      const dy = Math.abs(nb.y - activeBox.y);

      const gapL = activeBox.x - (nb.x + nb.w);
      if (gapL > 1 && gapL <= maxNeighborDist) {
        if (
          !bestLeft ||
          gapL < bestLeft.gap - 0.5 ||
          (Math.abs(gapL - bestLeft.gap) <= 0.5 && dy < bestLeft.dy)
        ) {
          bestLeft = { box: nb, gap: gapL, dy };
        }
      }

      const gapR = nb.x - (activeBox.x + activeBox.w);
      if (gapR > 1 && gapR <= maxNeighborDist) {
        if (
          !bestRight ||
          gapR < bestRight.gap - 0.5 ||
          (Math.abs(gapR - bestRight.gap) <= 0.5 && dy < bestRight.dy)
        ) {
          bestRight = { box: nb, gap: gapR, dy };
        }
      }
    }

    if (bestLeft) {
      const cy = clampVal(Math.min(bestLeft.box.y, activeBox.y) - 10, 24, FLOOR_Y - 18);
      addCaliper(bestLeft.box.x + bestLeft.box.w, activeBox.x, bestLeft.box.y, activeBox.y, cy);
    }
    if (bestRight) {
      const cy = clampVal(Math.min(activeBox.y, bestRight.box.y) - 10, 24, FLOOR_Y - 18);
      addCaliper(activeBox.x + activeBox.w, bestRight.box.x, activeBox.y, bestRight.box.y, cy);
    }

    if (state.layerVisible.terrain !== false) {
      for (const mg of mergedGaps) {
        if (mg.x0 <= 0) continue;
        const nearHoriz = mg.x0 <= activeBox.x + activeBox.w + 180 && mg.x1 >= activeBox.x - 180;
        if (!nearHoriz) continue;
        const alreadyMeasured = calipers.some(
          (c) => Math.abs(c.x0 - mg.x0) <= 2 && Math.abs(c.x1 - mg.x1) <= 2,
        );
        if (!alreadyMeasured) {
          addCaliper(mg.x0, mg.x1, FLOOR_Y, FLOOR_Y, FLOOR_Y - 14);
        }
      }
    }
  }

  const placedCaliperPills: Rect2D[] = [];
  for (const cal of calipers) {
    drawBlueprintCaliper(
      ctx,
      cal.x0,
      cal.x1,
      cal.y0,
      cal.y1,
      cal.caliperY,
      cal.tier,
      invZoom,
      placedCaliperPills,
    );
  }
}

export function drawBlueprintCaliper(
  ctx: CanvasRenderingContext2D,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  caliperY: number,
  tier: GapReachTier,
  invZoom: number,
  placedPills: Rect2D[],
): void {
  const gapPx = x1 - x0;
  if (gapPx <= 1) return;

  const stroke = tier === 'emerald' ? '#34D399' : tier === 'amber' ? '#FBBF24' : '#FB7185';
  const bandFill =
    tier === 'emerald'
      ? 'rgba(16, 185, 129, 0.12)'
      : tier === 'amber'
        ? 'rgba(245, 158, 11, 0.14)'
        : 'rgba(244, 63, 94, 0.14)';
  const textColor = tier === 'emerald' ? '#A7F3D0' : tier === 'amber' ? '#FDE68A' : '#FECDD3';

  ctx.save();

  const bandBottom = Math.max(y0, y1, caliperY + 6);
  ctx.fillStyle = bandFill;
  ctx.fillRect(x0, caliperY, gapPx, bandBottom - caliperY);

  ctx.strokeStyle = stroke;
  ctx.globalAlpha = 0.65;
  ctx.lineWidth = 1.0 * invZoom;
  ctx.setLineDash([3 * invZoom, 3 * invZoom]);
  ctx.beginPath();
  if (Math.abs(y0 - caliperY) > 2) {
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0, caliperY);
  }
  if (Math.abs(y1 - caliperY) > 2) {
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1, caliperY);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;

  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.6 * invZoom;
  ctx.beginPath();
  ctx.moveTo(x0, caliperY);
  ctx.lineTo(x1, caliperY);
  ctx.stroke();

  const serifH = 5;
  ctx.beginPath();
  ctx.moveTo(x0, caliperY - serifH);
  ctx.lineTo(x0, caliperY + serifH);
  ctx.moveTo(x1, caliperY - serifH);
  ctx.lineTo(x1, caliperY + serifH);
  ctx.stroke();

  const arrowLen = Math.min(5.5, gapPx * 0.28);
  const arrowHalfH = 2.8;
  ctx.fillStyle = stroke;
  ctx.beginPath();
  ctx.moveTo(x0, caliperY);
  ctx.lineTo(x0 + arrowLen, caliperY - arrowHalfH);
  ctx.lineTo(x0 + arrowLen, caliperY + arrowHalfH);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(x1, caliperY);
  ctx.lineTo(x1 - arrowLen, caliperY - arrowHalfH);
  ctx.lineTo(x1 - arrowLen, caliperY + arrowHalfH);
  ctx.closePath();
  ctx.fill();

  const label = `${Math.round(gapPx)}px · ${(gapPx / TILE_SIZE).toFixed(1)}t`;
  const cx = (x0 + x1) * 0.5;
  ctx.font = '700 8px ui-monospace, "SFMono-Regular", Menlo, Monaco, Consolas, monospace';
  const pillW = Math.ceil(ctx.measureText(label).width) + 10;
  const pillH = 13;
  let py = Math.max(10, caliperY - 11);
  for (let step = 0; step < 6; step++) {
    const candidate: Rect2D = { x: cx - pillW * 0.5, y: py - pillH * 0.5, w: pillW, h: pillH };
    const collides = placedPills.some(
      (p) =>
        candidate.x - 3 < p.x + p.w &&
        candidate.x + candidate.w + 3 > p.x &&
        candidate.y - 3 < p.y + p.h &&
        candidate.y + candidate.h + 3 > p.y,
    );
    if (!collides) {
      placedPills.push(candidate);
      break;
    }
    py = Math.max(10, py - (pillH + 4));
  }

  roundedRectPath(ctx, cx - pillW * 0.5, py - pillH * 0.5, pillW, pillH, 3.5);
  ctx.fillStyle = 'rgba(11, 17, 30, 0.94)';
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.0;
  ctx.stroke();

  ctx.fillStyle = textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, cx, py + 0.5);

  ctx.restore();
}
