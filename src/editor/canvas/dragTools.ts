/**
 * Handle-Dragging & Resize Tool Math for BlueprintCanvas.
 */
import {
  BRIDGE_TILE_W,
  FLOAT_PLATFORM_PIECE_W,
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
} from '../../level/coordinates';
import type { Point2D } from '../../level/types';
import { ENTITY_CATALOG, type Rect2D } from '../catalog';
import type { EditorStore, EntityRef } from '../state';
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
      nextCount = clampVal(Math.round((rightEdge - world.x) / BRIDGE_TILE_W), 2, 24);
      nextX = Math.max(0, rightEdge - nextCount * BRIDGE_TILE_W);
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
      nextCount = clampVal(Math.round((rightEdge - world.x) / pieceW), minCount, 24);
      nextX = Math.max(0, rightEdge - nextCount * pieceW);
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
      nextW = clampVal(Math.round((rightEdge - world.x) / RAIL_TILE_W), 2, 32);
      nextX = Math.max(0, rightEdge - nextW * RAIL_TILE_W);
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
