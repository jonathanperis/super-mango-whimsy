/**
 * Handle-Dragging & Resize Tool Math for BlueprintCanvas.
 */
import {
  BRIDGE_TILE_W,
  FLOAT_PLATFORM_PIECE_W,
  FLOOR_GAP_W,
  FLOOR_Y,
  LADDER_H,
  LADDER_STEP,
  RAIL_TILE_H,
  RAIL_TILE_W,
  ROPE_H,
  ROPE_STEP,
  SPIKE_TILE_W,
  TILE_SIZE,
  VINE_H,
  VINE_STEP,
  platformTopY,
} from '../../level/coordinates';
import type { LevelData, Point2D } from '../../level/types';
import { ENTITY_CATALOG, type EntityKind, type Rect2D } from '../catalog';
import { getEntityBoundsPx, type EditorStore, type EntityRef } from '../state';
import type { HandleKind } from './hitTest';

export interface HandleDragContext {
  mode: 'handle';
  ref: EntityRef;
  handle: HandleKind;
  startWorldX: number;
  startWorldY: number;
  initialBounds: Rect2D;
  initialData: Record<string, unknown>;
  badgeText: string;
}

export interface PlaceDragContext {
  mode: 'place';
  kind: EntityKind;
  ref: EntityRef | null;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  sized: boolean;
  badgeText: string;
  baseFloorGaps?: number[];
}

const DRAG_SIZABLE_KINDS = new Set<EntityKind>([
  'platform_terrace',
  'platform_pillar',
  'float_platform',
  'bridge',
  'rail',
  'spike_row',
  'spike_platform',
  'ladder',
  'vine',
  'rope',
  'floor_gap',
]);

export function isDragSizableKind(kind: EntityKind): boolean {
  return DRAG_SIZABLE_KINDS.has(kind);
}

export interface AutoConnectResult {
  x?: number;
  y?: number;
  tile_count?: number;
  brick_count?: number;
  snappedLabel?: string;
}

export function computeMagneticAutoConnect(
  level: LevelData,
  kind: EntityKind,
  x: number,
  y: number,
  wPx?: number,
): AutoConnectResult | null {
  const ledges: Array<{ left: number; right: number; topY: number }> = [];
  for (const p of level.platforms || []) {
    const w = Math.max(1, p.tile_width || 1) * TILE_SIZE;
    const h = Math.max(1, p.tile_height || 1);
    ledges.push({ left: p.x, right: p.x + w, topY: platformTopY(h) });
  }
  for (const fp of level.float_platforms || []) {
    const w = Math.max(2, fp.tile_count || 2) * FLOAT_PLATFORM_PIECE_W;
    ledges.push({ left: fp.x, right: fp.x + w, topY: fp.y });
  }

  if (kind === 'bridge') {
    const yTol = 24;
    const xTol = 28;
    const sameRow = ledges.filter((l) => Math.abs(l.topY - y) <= yTol);
    if (sameRow.length === 0) return null;

    let snapLeft: { left: number; right: number; topY: number } | null = null;
    let bestLeftDist = xTol + 1;
    for (const l of sameRow) {
      const d = Math.abs(l.right - x);
      if (d <= xTol && d < bestLeftDist) {
        bestLeftDist = d;
        snapLeft = l;
      }
    }

    const effX = snapLeft ? Math.round(snapLeft.right) : x;
    const effY = snapLeft ? Math.round(snapLeft.topY) : y;
    const out: AutoConnectResult = {};
    if (snapLeft) {
      out.x = effX;
      out.y = effY;
      out.snappedLabel = 'Snap Ledge';
    }

    if (typeof wPx === 'number' && wPx > 0) {
      const rawRight = effX + wPx;
      let snapRight: { left: number; right: number; topY: number } | null = null;
      let bestRightDist = xTol + 1;
      for (const l of sameRow) {
        if (l.left <= effX + BRIDGE_TILE_W) continue;
        const d = Math.abs(l.left - rawRight);
        if (d <= xTol && d < bestRightDist) {
          bestRightDist = d;
          snapRight = l;
        }
      }
      if (snapRight) {
        const count = clampVal(Math.round((snapRight.left - effX) / BRIDGE_TILE_W), 2, 24);
        out.brick_count = count;
        out.snappedLabel = snapLeft ? 'Bridge Snap' : 'Snap Right';
      }
    }
    return out.x !== undefined || out.brick_count !== undefined ? out : null;
  }

  if (kind === 'ladder' || kind === 'vine' || kind === 'rope') {
    const step = kind === 'vine' ? VINE_STEP : kind === 'ladder' ? LADDER_STEP : ROPE_STEP;
    const baseH = kind === 'vine' ? VINE_H : kind === 'ladder' ? LADDER_H : ROPE_H;
    const out: AutoConnectResult = {};

    // Snap top flush to nearby overlapping ledge
    let bestTopDist = 25;
    let snappedTopY: number | null = null;
    for (const l of ledges) {
      if (x >= l.left - 16 && x <= l.right + 16) {
        const d = Math.abs(l.topY - y);
        if (d <= 24 && d < bestTopDist) {
          bestTopDist = d;
          snappedTopY = l.topY;
        }
      }
    }
    const effY = snappedTopY !== null ? Math.round(snappedTopY) : y;
    if (snappedTopY !== null) {
      out.y = effY;
      out.snappedLabel = 'Snap Top';
    }

    // Snap bottom height to FLOOR_Y or next ledge below when dragged height is given
    if (typeof wPx === 'number' && wPx > 0) {
      const bottomY = effY + wPx;
      const targets: number[] = [FLOOR_Y];
      for (const l of ledges) {
        if (x >= l.left - 12 && x <= l.right + 12 && l.topY > effY + baseH) {
          targets.push(l.topY);
        }
      }
      let bestBot: number | null = null;
      let bestBotDist = 25;
      for (const ty of targets) {
        const d = Math.abs(ty - bottomY);
        if (d <= 24 && d < bestBotDist) {
          bestBotDist = d;
          bestBot = ty;
        }
      }
      if (bestBot !== null) {
        out.tile_count = clampVal(Math.round((bestBot - effY - baseH) / step) + 1, 1, 24);
        out.snappedLabel = snappedTopY !== null ? 'Snap Flush' : 'Snap Base';
      }
    }
    return out.y !== undefined || out.tile_count !== undefined ? out : null;
  }

  return null;
}

export function applyInitialAutoConnect(
  store: EditorStore,
  ref: EntityRef | null,
  altKey: boolean,
): void {
  if (!ref || altKey) return;
  if (ref.kind !== 'bridge' && ref.kind !== 'ladder' && ref.kind !== 'vine' && ref.kind !== 'rope') return;
  const b = getEntityBoundsPx(store.level, ref);
  if (!b) return;
  const snap = computeMagneticAutoConnect(store.level, ref.kind, b.x, b.y);
  if (!snap) return;
  const patch: Record<string, unknown> = {};
  if (snap.x !== undefined) patch.x = snap.x;
  if (snap.y !== undefined) patch.y = snap.y;
  if (Object.keys(patch).length > 0) {
    store.updateEntity(ref, patch);
  }
}

export function applyPlaceCreateDrag(
  store: EditorStore,
  drag: PlaceDragContext,
  world: Point2D,
  altKey: boolean,
  snapCoord: (val: number, altKey: boolean) => number,
): void {
  const sx = snapCoord(world.x, altKey);
  const sy = snapCoord(world.y, altKey);

  if (!isDragSizableKind(drag.kind)) {
    const dx = sx - drag.lastX;
    const dy = sy - drag.lastY;
    if (dx !== 0 || dy !== 0) {
      store.moveSelection(dx, dy, false);
      drag.lastX = sx;
      drag.lastY = sy;
    }
    return;
  }

  const dist = Math.hypot(world.x - drag.startX, world.y - drag.startY);
  if (!drag.sized && dist < 12) {
    return;
  }
  drag.sized = true;

  if (drag.kind === 'floor_gap') {
    const minX = Math.max(0, Math.min(drag.startX, world.x));
    const maxX = Math.max(minX, Math.max(drag.startX, world.x));
    const startSlot = Math.round(minX / FLOOR_GAP_W) * FLOOR_GAP_W;
    const slots = clampVal(Math.round((maxX - minX) / FLOOR_GAP_W) + 1, 1, 16);
    const nextGaps = new Set<number>(drag.baseFloorGaps ?? []);
    for (let i = 0; i < slots; i++) {
      nextGaps.add(startSlot + i * FLOOR_GAP_W);
    }
    store.replaceFloorGaps(Array.from(nextGaps));
    drag.badgeText = `${slots} ${slots === 1 ? 'gap' : 'gaps'} (${slots * FLOOR_GAP_W}px)`;
    return;
  }

  if (!drag.ref) return;
  const spec = ENTITY_CATALOG[drag.kind];

  if (drag.kind === 'platform_terrace' || drag.kind === 'platform_pillar') {
    const x0 = Math.max(0, Math.min(drag.startX, sx));
    const x1 = Math.max(x0 + TILE_SIZE, Math.max(drag.startX, sx));
    const nextW = clampVal(Math.round((x1 - x0) / TILE_SIZE), 1, 20);
    const nextH = clampVal(Math.round((FLOOR_Y + 16 - world.y) / TILE_SIZE), 1, 5);
    const nextRef = store.resizeEntity(drag.ref, {
      x: Math.round(x0),
      tile_width: nextW,
      tile_height: nextH,
    });
    if (nextRef) drag.ref = nextRef;
    drag.badgeText = `${nextW}x${nextH} tiles (${nextW * TILE_SIZE}px)`;
    return;
  }

  if (drag.kind === 'float_platform') {
    const x0 = Math.max(0, Math.min(drag.startX, sx));
    const count = clampVal(Math.round(Math.abs(sx - drag.startX) / FLOAT_PLATFORM_PIECE_W), 2, 24);
    store.resizeEntity(drag.ref, { x: Math.round(x0), tile_count: count });
    drag.badgeText = `${count} tiles (${count * FLOAT_PLATFORM_PIECE_W}px)`;
    return;
  }

  if (drag.kind === 'bridge') {
    const rawX0 = Math.max(0, Math.min(drag.startX, sx));
    let nextX = Math.round(rawX0);
    let nextY = Math.round(clampVal(drag.startY, 48, FLOOR_Y - 16));
    let count = clampVal(Math.round(Math.abs(sx - drag.startX) / BRIDGE_TILE_W), 2, 24);
    let snapSuffix = '';
    if (!altKey) {
      const snap = computeMagneticAutoConnect(
        store.level,
        'bridge',
        nextX,
        nextY,
        count * BRIDGE_TILE_W,
      );
      if (snap) {
        if (snap.x !== undefined) nextX = snap.x;
        if (snap.y !== undefined) nextY = snap.y;
        if (snap.brick_count !== undefined) count = snap.brick_count;
        if (snap.snappedLabel) snapSuffix = ` · ${snap.snappedLabel}`;
      }
    }
    store.resizeEntity(drag.ref, { x: nextX, y: nextY, brick_count: count });
    drag.badgeText = `${count} planks (${count * BRIDGE_TILE_W}px)${snapSuffix}`;
    return;
  }

  if (drag.kind === 'rail') {
    const dx = Math.abs(sx - drag.startX);
    const dy = Math.abs(sy - drag.startY);
    const x0 = Math.max(0, Math.min(drag.startX, sx));
    const y0 = Math.round(clampVal(Math.min(drag.startY, sy), 24, FLOOR_Y - 32));
    const layout = dy > dx * 1.6 && dx < RAIL_TILE_W * 1.5 ? 'VERT' : dx > dy * 1.6 && dy < RAIL_TILE_H * 1.5 ? 'HORIZ' : 'RECT';
    const w = layout === 'VERT' ? 1 : clampVal(Math.round(dx / RAIL_TILE_W), 2, 32);
    const h = layout === 'HORIZ' ? 1 : clampVal(Math.round(dy / RAIL_TILE_H), 2, 20);
    store.resizeEntity(drag.ref, { layout, x: Math.round(x0), y: y0, w, h });
    drag.badgeText = `Rail ${w}x${h} (${w * RAIL_TILE_W}px)`;
    return;
  }

  if (drag.kind === 'spike_row' || drag.kind === 'spike_platform') {
    const minCount = drag.kind === 'spike_platform' ? 2 : 1;
    const x0 = Math.max(0, Math.min(drag.startX, sx));
    const count = clampVal(Math.round(Math.abs(sx - drag.startX) / SPIKE_TILE_W), minCount, 24);
    store.resizeEntity(drag.ref, { x: Math.round(x0), tile_count: count });
    drag.badgeText = `${count} tiles (${count * SPIKE_TILE_W}px)`;
    return;
  }

  if (drag.kind === 'ladder' || drag.kind === 'vine' || drag.kind === 'rope') {
    const step = drag.kind === 'vine' ? VINE_STEP : drag.kind === 'ladder' ? LADDER_STEP : ROPE_STEP;
    const baseH = drag.kind === 'vine' ? VINE_H : drag.kind === 'ladder' ? LADDER_H : ROPE_H;
    let topY = Math.round(clampVal(Math.min(drag.startY, sy), 16, FLOOR_Y - baseH));
    const bottomY = Math.round(clampVal(Math.max(drag.startY, sy), topY + baseH, FLOOR_Y));
    let count = clampVal(Math.round((bottomY - topY - baseH) / step) + 1, 1, 24);
    let snapSuffix = '';
    if (!altKey) {
      const snap = computeMagneticAutoConnect(
        store.level,
        drag.kind,
        drag.startX,
        topY,
        (count - 1) * step + baseH,
      );
      if (snap) {
        if (snap.y !== undefined) topY = snap.y;
        if (snap.tile_count !== undefined) count = snap.tile_count;
        if (snap.snappedLabel) snapSuffix = ` · ${snap.snappedLabel}`;
      }
    }
    store.resizeEntity(drag.ref, { y: topY, tile_count: count });
    const heightPx = (count - 1) * step + baseH;
    drag.badgeText = `${count} segs (${heightPx}px)${snapSuffix}`;
    return;
  }

  void spec;
}

function clampVal(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function applyHandleDrag(
  store: EditorStore,
  drag: HandleDragContext,
  world: Point2D,
  altKey: boolean,
  snapCoord: (val: number, altKey: boolean) => number,
): void {
  const { ref, handle, initialBounds, initialData } = drag;
  const spec = ENTITY_CATALOG[ref.kind];

  if (handle === 'patrol_0' || handle === 'patrol_1') {
    const oldP0 = Number(initialData.patrol_x0 ?? initialBounds.x);
    const oldP1 = Number(initialData.patrol_x1 ?? initialBounds.x + initialBounds.w);
    const sawRightOffset = ref.kind === 'circular_saw' ? 32 : 0;
    const targetRaw =
      handle === 'patrol_0' ? snapCoord(world.x, altKey) : snapCoord(world.x - sawRightOffset, altKey);

    if (handle === 'patrol_0') {
      const nextP0 = clampVal(targetRaw, 0, Math.max(0, oldP1 - 16));
      store.updateEntity(ref, { patrol_x0: nextP0 });
      drag.badgeText = `Patrol [${nextP0} .. ${oldP1}] (${oldP1 - nextP0}px)`;
    } else {
      const nextP1 = Math.max(oldP0 + 16, targetRaw);
      store.updateEntity(ref, { patrol_x1: nextP1 });
      drag.badgeText = `Patrol [${oldP0} .. ${nextP1}] (${nextP1 - oldP0}px)`;
    }
    return;
  }

  if (spec.resizeMode === 'platform') {
    const initX = Number(initialData.x ?? initialBounds.x);
    const initW = Math.max(1, Math.floor(Number(initialData.tile_width ?? 1)));
    const initH = Math.max(1, Math.floor(Number(initialData.tile_height ?? 1)));
    const rightEdge = initX + initW * TILE_SIZE;

    let nextX = initX;
    let nextW = initW;
    let nextH = initH;

    if (handle === 'resize_e' || handle === 'resize_ne') {
      nextW = clampVal(Math.round((world.x - initX) / TILE_SIZE), 1, 20);
    }
    if (handle === 'resize_w' || handle === 'resize_nw') {
      const wTiles = clampVal(Math.round((rightEdge - world.x) / TILE_SIZE), 1, 20);
      const candX = rightEdge - wTiles * TILE_SIZE;
      if (candX >= 0) {
        nextW = wTiles;
        nextX = candX;
      } else {
        nextX = 0;
        nextW = clampVal(Math.round(rightEdge / TILE_SIZE), 1, 20);
      }
    }
    if (handle === 'resize_n' || handle === 'resize_ne' || handle === 'resize_nw') {
      nextH = clampVal(Math.round((FLOOR_Y + 16 - world.y) / TILE_SIZE), 1, 5);
    }

    const nextRef = store.resizeEntity(ref, {
      x: nextX,
      tile_width: nextW,
      tile_height: nextH,
    });
    if (nextRef) drag.ref = nextRef;
    drag.badgeText = `${nextW}x${nextH} Tiles (${nextW * TILE_SIZE}px)`;
    return;
  }

  if (spec.resizeMode === 'brick_count') {
    const initX = Number(initialData.x ?? initialBounds.x);
    const initCount = Math.max(2, Math.floor(Number(initialData.brick_count ?? 6)));
    const rightEdge = initX + initCount * BRIDGE_TILE_W;

    let nextX = initX;
    let nextCount = initCount;
    if (handle === 'resize_e') {
      nextCount = clampVal(Math.round((world.x - initX) / BRIDGE_TILE_W), 2, 24);
    } else if (handle === 'resize_w') {
      const candCount = clampVal(Math.round((rightEdge - world.x) / BRIDGE_TILE_W), 2, 24);
      const candX = rightEdge - candCount * BRIDGE_TILE_W;
      if (candX >= 0) {
        nextCount = candCount;
        nextX = candX;
      } else {
        nextX = 0;
        nextCount = clampVal(Math.round(rightEdge / BRIDGE_TILE_W), 2, 24);
      }
    }
    store.resizeEntity(ref, { x: nextX, brick_count: nextCount });
    drag.badgeText = `${nextCount} Planks (${nextCount * BRIDGE_TILE_W}px)`;
    return;
  }

  if (spec.resizeMode === 'tile_count') {
    if (ref.kind === 'vine' || ref.kind === 'ladder' || ref.kind === 'rope') {
      const step = ref.kind === 'vine' ? VINE_STEP : ref.kind === 'ladder' ? LADDER_STEP : ROPE_STEP;
      const baseH = ref.kind === 'vine' ? VINE_H : ref.kind === 'ladder' ? LADDER_H : ROPE_H;
      const initY = Number(initialData.y ?? initialBounds.y);
      const initCount = Math.max(1, Math.floor(Number(initialData.tile_count ?? 3)));
      const bottomY = initY + (initCount - 1) * step + baseH;

      let nextY = initY;
      let nextCount = initCount;
      if (handle === 'resize_s') {
        nextCount = clampVal(Math.round((world.y - initY - baseH) / step) + 1, 1, 24);
      } else if (handle === 'resize_n') {
        nextCount = clampVal(Math.round((bottomY - world.y - baseH) / step) + 1, 1, 24);
        nextY = clampVal(Math.round(bottomY - ((nextCount - 1) * step + baseH)), 16, FLOOR_Y - baseH);
      }
      store.resizeEntity(ref, { y: nextY, tile_count: nextCount });
      drag.badgeText = `${nextCount} Segs`;
      return;
    }

    const pieceW = ref.kind === 'float_platform' ? FLOAT_PLATFORM_PIECE_W : SPIKE_TILE_W;
    const minCount = ref.kind === 'float_platform' || ref.kind === 'spike_platform' ? 2 : 1;
    const initX = Number(initialData.x ?? initialBounds.x);
    const initCount = Math.max(minCount, Math.floor(Number(initialData.tile_count ?? minCount)));
    const rightEdge = initialBounds.x + initCount * pieceW;

    let nextX = initX;
    let nextCount = initCount;
    if (handle === 'resize_e') {
      nextCount = clampVal(Math.round((world.x - initialBounds.x) / pieceW), minCount, 24);
    } else if (handle === 'resize_w') {
      const candCount = clampVal(Math.round((rightEdge - world.x) / pieceW), minCount, 24);
      const candX = rightEdge - candCount * pieceW;
      if (candX >= 0) {
        nextCount = candCount;
        nextX = candX;
      } else {
        nextX = 0;
        nextCount = clampVal(Math.round(rightEdge / pieceW), minCount, 24);
      }
    }
    const patch: Record<string, unknown> = { tile_count: nextCount };
    if (handle === 'resize_w') patch.x = nextX;
    store.resizeEntity(ref, patch);
    drag.badgeText = `${nextCount} Tiles (${nextCount * pieceW}px)`;
    return;
  }

  if (spec.resizeMode === 'rail') {
    const layout = String(initialData.layout || 'HORIZ').toUpperCase();
    const initX = Number(initialData.x ?? initialBounds.x);
    const initY = Number(initialData.y ?? initialBounds.y);
    const initW = layout === 'VERT' ? 1 : Math.max(2, Math.floor(Number(initialData.w ?? 2)));
    const initH = layout === 'HORIZ' ? 1 : Math.max(2, Math.floor(Number(initialData.h ?? 2)));
    const rightEdge = initX + initW * RAIL_TILE_W;
    const bottomEdge = initY + initH * RAIL_TILE_H;

    let nextX = initX;
    let nextY = initY;
    let nextW = initW;
    let nextH = initH;

    if (handle === 'resize_e' || handle === 'resize_ne' || handle === 'resize_se') {
      nextW = clampVal(Math.round((world.x - initX) / RAIL_TILE_W), 2, 32);
    }
    if (handle === 'resize_w' || handle === 'resize_nw' || handle === 'resize_sw') {
      const candW = clampVal(Math.round((rightEdge - world.x) / RAIL_TILE_W), 2, 32);
      const candX = rightEdge - candW * RAIL_TILE_W;
      if (candX >= 0) {
        nextW = candW;
        nextX = candX;
      } else {
        nextX = 0;
        nextW = clampVal(Math.round(rightEdge / RAIL_TILE_W), 2, 32);
      }
    }
    if (handle === 'resize_s' || handle === 'resize_se' || handle === 'resize_sw') {
      nextH = clampVal(Math.round((world.y - initY) / RAIL_TILE_H), 2, 20);
    }
    if (handle === 'resize_n' || handle === 'resize_ne' || handle === 'resize_nw') {
      nextH = clampVal(Math.round((bottomEdge - world.y) / RAIL_TILE_H), 2, 20);
      nextY = clampVal(bottomEdge - nextH * RAIL_TILE_H, 16, FLOOR_Y - 32);
    }

    store.resizeEntity(ref, { x: nextX, y: nextY, w: nextW, h: nextH });
    drag.badgeText =
      layout === 'HORIZ' ? `Rail ${nextW}w` : layout === 'VERT' ? `Rail ${nextH}h` : `Rail ${nextW}x${nextH}`;
  }
}
