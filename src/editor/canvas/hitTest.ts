/**
 * Entity & Handle Hit-Testing Helpers for BlueprintCanvas.
 */
import { fishSwimY } from '../../level/coordinates';
import type { BirdData, CircularSawData, FishData, LevelData, SpiderData } from '../../level/types';
import { ENTITY_CATALOG, type EntityKind } from '../catalog';
import {
  getEntityBoundsPx,
  getEntityData,
  getEntityLayer,
  listEntityRefs,
  type EntityRef,
  type LayerId,
} from '../state';

export const RENDER_Z_ORDER: Record<EntityKind, number> = {
  floor_gap: 1,
  rail: 2,
  platform_pillar: 3,
  platform_terrace: 4,
  bridge: 5,
  vine: 6,
  ladder: 6,
  rope: 6,
  float_platform: 7,
  bouncepad_small: 8,
  bouncepad_medium: 8,
  bouncepad_high: 8,
  checkpoint: 9,
  blue_flame: 10,
  fire_flame: 10,
  spike_row: 11,
  spike_platform: 11,
  axe_trap: 12,
  circular_saw: 13,
  spike_block: 14,
  spider: 15,
  jumping_spider: 15,
  bird: 16,
  faster_bird: 16,
  fish: 16,
  faster_fish: 16,
  coin: 17,
  star_yellow: 18,
  star_green: 18,
  star_red: 18,
  secret_stash: 19,
  wonder_bud: 20,
  wonder_coin: 21,
  wonder_flower: 22,
  wonder_seed: 22,
  key: 21,
  p_switch: 20,
  track_rail: 2,
  sensor_zone: 19,
  player_start: 23,
  last_star: 24,
};

export type HandleKind =
  | 'resize_e'
  | 'resize_w'
  | 'resize_n'
  | 'resize_s'
  | 'resize_ne'
  | 'resize_nw'
  | 'resize_se'
  | 'resize_sw'
  | 'patrol_0'
  | 'patrol_1';

export interface HandleDescriptor {
  kind: HandleKind;
  x: number;
  y: number;
  cursor: string;
}

function clampVal(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function getResizeHandlesForEntity(level: LevelData, ref: EntityRef): HandleDescriptor[] {
  const spec = ENTITY_CATALOG[ref.kind];
  if (!spec || !spec.resizeMode || spec.resizeMode === 'none') return [];
  const data = getEntityData(level, ref) as Record<string, unknown> | null;
  const b = getEntityBoundsPx(level, ref);
  if (!data || !b) return [];

  if (spec.resizeMode === 'platform') {
    return [
      { kind: 'resize_w', x: b.x, y: b.y + b.h * 0.5, cursor: 'ew-resize' },
      { kind: 'resize_e', x: b.x + b.w, y: b.y + b.h * 0.5, cursor: 'ew-resize' },
      { kind: 'resize_n', x: b.x + b.w * 0.5, y: b.y, cursor: 'ns-resize' },
      { kind: 'resize_nw', x: b.x, y: b.y, cursor: 'nwse-resize' },
      { kind: 'resize_ne', x: b.x + b.w, y: b.y, cursor: 'nesw-resize' },
    ];
  }

  if (spec.resizeMode === 'brick_count') {
    return [
      { kind: 'resize_w', x: b.x, y: b.y + b.h * 0.5, cursor: 'ew-resize' },
      { kind: 'resize_e', x: b.x + b.w, y: b.y + b.h * 0.5, cursor: 'ew-resize' },
    ];
  }

  if (spec.resizeMode === 'tile_count') {
    if (ref.kind === 'vine' || ref.kind === 'ladder' || ref.kind === 'rope') {
      return [
        { kind: 'resize_n', x: b.x + b.w * 0.5, y: b.y, cursor: 'ns-resize' },
        { kind: 'resize_s', x: b.x + b.w * 0.5, y: b.y + b.h, cursor: 'ns-resize' },
      ];
    }
    if (ref.kind === 'float_platform' && String(data.mode || '').toUpperCase() === 'RAIL') {
      return [{ kind: 'resize_e', x: b.x + b.w, y: b.y + b.h * 0.5, cursor: 'ew-resize' }];
    }
    return [
      { kind: 'resize_w', x: b.x, y: b.y + b.h * 0.5, cursor: 'ew-resize' },
      { kind: 'resize_e', x: b.x + b.w, y: b.y + b.h * 0.5, cursor: 'ew-resize' },
    ];
  }

  if (spec.resizeMode === 'rail') {
    const layout = String(data.layout || 'HORIZ').toUpperCase();
    if (layout === 'HORIZ') {
      return [
        { kind: 'resize_w', x: b.x, y: b.y + b.h * 0.5, cursor: 'ew-resize' },
        { kind: 'resize_e', x: b.x + b.w, y: b.y + b.h * 0.5, cursor: 'ew-resize' },
      ];
    }
    if (layout === 'VERT') {
      return [
        { kind: 'resize_n', x: b.x + b.w * 0.5, y: b.y, cursor: 'ns-resize' },
        { kind: 'resize_s', x: b.x + b.w * 0.5, y: b.y + b.h, cursor: 'ns-resize' },
      ];
    }
    return [
      { kind: 'resize_w', x: b.x, y: b.y + b.h * 0.5, cursor: 'ew-resize' },
      { kind: 'resize_e', x: b.x + b.w, y: b.y + b.h * 0.5, cursor: 'ew-resize' },
      { kind: 'resize_n', x: b.x + b.w * 0.5, y: b.y, cursor: 'ns-resize' },
      { kind: 'resize_s', x: b.x + b.w * 0.5, y: b.y + b.h, cursor: 'ns-resize' },
      { kind: 'resize_nw', x: b.x, y: b.y, cursor: 'nwse-resize' },
      { kind: 'resize_ne', x: b.x + b.w, y: b.y, cursor: 'nesw-resize' },
      { kind: 'resize_sw', x: b.x, y: b.y + b.h, cursor: 'nesw-resize' },
      { kind: 'resize_se', x: b.x + b.w, y: b.y + b.h, cursor: 'nwse-resize' },
    ];
  }

  return [];
}

export function getPatrolHandlesForEntity(level: LevelData, ref: EntityRef): HandleDescriptor[] {
  const spec = ENTITY_CATALOG[ref.kind];
  if (!spec?.hasPatrol) return [];
  const raw = getEntityData(level, ref) as Partial<SpiderData & BirdData & FishData & CircularSawData> | null;
  const b = getEntityBoundsPx(level, ref);
  if (!raw || !b) return [];

  const p0 = Number(raw.patrol_x0 ?? b.x);
  const p1 = Number(raw.patrol_x1 ?? b.x + b.w);

  if (ref.kind === 'circular_saw') {
    const midY = b.y + b.h * 0.5;
    return [
      { kind: 'patrol_0', x: p0, y: midY, cursor: 'ew-resize' },
      { kind: 'patrol_1', x: p1 + 32, y: midY, cursor: 'ew-resize' },
    ];
  }
  if (ref.kind === 'fish' || ref.kind === 'faster_fish') {
    const midY = fishSwimY();
    return [
      { kind: 'patrol_0', x: p0 - 10, y: midY, cursor: 'ew-resize' },
      { kind: 'patrol_1', x: p1 + 10, y: midY, cursor: 'ew-resize' },
    ];
  }
  const midY =
    ref.kind === 'bird' || ref.kind === 'faster_bird' ? Number(raw.base_y ?? b.y) + 7 : b.y + b.h * 0.5;
  return [
    { kind: 'patrol_0', x: p0, y: midY, cursor: 'ew-resize' },
    { kind: 'patrol_1', x: p1, y: midY, cursor: 'ew-resize' },
  ];
}

export function hitTestEntitiesInLevel(
  level: LevelData,
  layerVisible: Record<LayerId, boolean>,
  layerLocked: Record<LayerId, boolean>,
  worldX: number,
  worldY: number,
  zoom: number,
  includeLocked = false,
  isTouch = false,
): EntityRef | null {
  const refs = listEntityRefs(level);
  const pad = isTouch ? clampVal(10 / zoom, 4, 18) : clampVal(5 / zoom, 2, 12);

  // `listEntityRefs(level)` is emitted in ascending RENDER_Z_ORDER, so reverse iteration hits top-most first with zero sort.
  for (let i = refs.length - 1; i >= 0; i--) {
    const ref = refs[i];
    const layer = getEntityLayer(ref.kind);
    if (layerVisible[layer] === false) continue;
    if (!includeLocked && layerLocked[layer]) continue;

    const b = getEntityBoundsPx(level, ref);
    if (!b) continue;
    const smallBonus = b.w <= 28 || b.h <= 28 ? pad : Math.min(pad, isTouch ? 8 : 4);
    if (
      worldX >= b.x - smallBonus &&
      worldX <= b.x + b.w + smallBonus &&
      worldY >= b.y - smallBonus &&
      worldY <= b.y + b.h + smallBonus
    ) {
      return ref;
    }
  }
  return null;
}

export function hitTestHandlesForEntity(
  level: LevelData,
  ref: EntityRef,
  layerVisible: Record<LayerId, boolean>,
  layerLocked: Record<LayerId, boolean>,
  worldX: number,
  worldY: number,
  zoom: number,
  isTouch = false,
): HandleDescriptor | null {
  const layer = getEntityLayer(ref.kind);
  if (layerLocked[layer]) return null;
  if (layerVisible[layer] === false) return null;

  const r = isTouch ? Math.max(10, 14 / zoom) : Math.max(6, 9 / zoom);
  const handles = [
    ...getResizeHandlesForEntity(level, ref),
    ...getPatrolHandlesForEntity(level, ref),
  ];
  for (const h of handles) {
    if (Math.abs(worldX - h.x) <= r && Math.abs(worldY - h.y) <= r) {
      return h;
    }
  }
  return null;
}
