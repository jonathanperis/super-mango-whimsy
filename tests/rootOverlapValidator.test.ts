import { describe, expect, test } from 'bun:test';
import { STARTER_TEMPLATES } from '../src/editor/catalog';
import { createBlankLevel } from '../src/level/codec';
import type { LevelData } from '../src/level/types';
import { PhysicsWorld } from '../src/physics/physicsWorld';
import { validateAndResolveWorldVolumes } from '../src/physics/validator';

function audit(level: LevelData) {
  const phys = PhysicsWorld.createSync(level);
  try {
    return validateAndResolveWorldVolumes(level, phys);
  } finally {
    phys.dispose();
  }
}

describe('Root-Level Overlap Validator (rules 5e–5k)', () => {
  test('5e: flags P-Switch and Key overlapping a circular saw or spike row', () => {
    const lv = createBlankLevel({ id: 'ov_5e' });
    lv.circular_saws = [{ x: 300, y: 140, patrol_x0: 280, patrol_x1: 360, direction: 1 }];
    lv.p_switches = [{ x: 310, y: 140, duration: 8 }];
    lv.spike_rows = [{ x: 500, y: 236, tile_count: 2 }];
    lv.keys = [{ x: 508, y: 224 }];
    const res = audit(lv);
    expect(res.overlaps.some((m) => m.includes('p_switches[0]') && m.includes('circular_saws[0]'))).toBe(true);
    expect(res.overlaps.some((m) => m.includes('keys[0]') && m.includes('spike_rows[0]'))).toBe(true);
  });

  test('5f: flags twin-pier biome axe arch straddling terrace, clipping float, overlapping saw, checkpoint, and wonder_flower', () => {
    const lv = createBlankLevel({ id: 'ov_5f' });
    lv.biome = 'obsidian_keep';
    lv.floor_gaps = [752];
    lv.platforms = [{ x: 400, tile_height: 2, tile_width: 3, surface: 'terrace', material: 'brick' }];
    lv.float_platforms = [{ mode: 'STATIC', x: 640, y: 184, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 }];
    lv.circular_saws = [{ x: 1000, y: 140, patrol_x0: 980, patrol_x1: 1060, direction: 1 }];
    lv.checkpoints = [{ x: 1020, y: 252 }];
    lv.wonder_flower = { x: 1116, y: 216 };
    lv.axe_traps = [
      { pillar_x: 344, y: 112, mode: 'PENDULUM' }, // straddles plat[0] edge
      { pillar_x: 688, y: 112, mode: 'PENDULUM' }, // pier in gap 752 & clips float
      { pillar_x: 1044, y: 112, mode: 'PENDULUM' }, // overlaps saw, cp, wflower
    ];
    const res = audit(lv);
    expect(res.overlaps.some((m) => m.includes('straddles terrace edge'))).toBe(true);
    expect(res.overlaps.some((m) => m.includes('lands in floor gap'))).toBe(true);
    expect(res.overlaps.some((m) => m.includes('clips float_platforms[0]'))).toBe(true);
    expect(res.overlaps.some((m) => m.includes('axe_traps[2]') && m.includes('circular_saws[0]'))).toBe(true);
    expect(res.overlaps.some((m) => m.includes('axe_traps[2]') && m.includes('checkpoints[0]'))).toBe(true);
    expect(res.overlaps.some((m) => m.includes('axe_traps[2]') && m.includes('wonder_flower'))).toBe(true);
  });

  test('5g: flags spike_blocks rail and star overlapping circular saw', () => {
    const lv = createBlankLevel({ id: 'ov_5g' });
    lv.rails = [{ layout: 'RECT', x: 320, y: 92, w: 6, h: 4, end_cap: 1 }];
    lv.spike_blocks = [{ rail_index: 0, t_offset: 0, speed: 2.5 }];
    lv.circular_saws = [{ x: 360, y: 140, patrol_x0: 340, patrol_x1: 420, direction: 1 }];
    lv.star_yellows = [{ x: 380, y: 132 }];
    const res = audit(lv);
    expect(res.overlaps.some((m) => m.includes('spike_blocks[0] rail overlaps circular_saws[0]'))).toBe(true);
    expect(res.overlaps.some((m) => m.includes('star[0]') && m.includes('circular_saws[0]'))).toBe(true);
  });

  test('5h: flags bridge overlapping float platform and two overlapping float platforms', () => {
    const lv = createBlankLevel({ id: 'ov_5h' });
    lv.bridges = [{ x: 300, y: 204, brick_count: 5 }];
    lv.float_platforms = [
      { mode: 'STATIC', x: 320, y: 184, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
      { mode: 'STATIC', x: 340, y: 180, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
    ];
    const res = audit(lv);
    expect(res.overlaps.some((m) => m.includes('bridges[0]') && m.includes('float_platforms[0]'))).toBe(true);
    expect(res.overlaps.some((m) => m.includes('float_platforms[0] overlaps float_platforms[1]'))).toBe(true);
  });

  test('5i: flags spike_platforms overlapping wonder_coin and spike_rows overlapping checkpoint', () => {
    const lv = createBlankLevel({ id: 'ov_5i' });
    lv.spike_platforms = [{ x: 400, y: 96, tile_count: 3 }];
    lv.wonder_coins = [{ id: 1, x: 416, y: 74 }];
    lv.spike_rows = [{ x: 600, y: 236, tile_count: 2 }];
    lv.checkpoints = [{ x: 616, y: 252 }];
    const res = audit(lv);
    expect(res.overlaps.some((m) => m.includes('wonder_coins[0]') && m.includes('spike_platforms[0]'))).toBe(true);
    expect(res.overlaps.some((m) => m.includes('spike_rows[0]') && m.includes('checkpoints[0]'))).toBe(true);
  });

  test('5j & 5k: flags checkpoint near wonder_flower, coin near wonder_seed, and fish+flame sharing gap', () => {
    const lv = createBlankLevel({ id: 'ov_5jk' });
    lv.floor_gaps = [512];
    lv.checkpoints = [{ x: 300, y: 252 }];
    lv.wonder_flower = { x: 318, y: 216 };
    lv.wonder_seed = { x: 700, y: 132 };
    lv.coins = [{ x: 688, y: 136 }];
    lv.blue_flames = [{ x: 512 }];
    lv.faster_fish = [{ x: 528, vx: 40, patrol_x0: 516, patrol_x1: 540 }];
    const res = audit(lv);
    expect(res.overlaps.some((m) => m.includes('checkpoints[0]') && m.includes('wonder_flower'))).toBe(true);
    expect(res.overlaps.some((m) => m.includes('coins[0]') && m.includes('wonder_seed'))).toBe(true);
    expect(res.overlaps.some((m) => m.includes('shares gap with fish'))).toBe(true);
  });

  test('5l–5p: flags coin-coin, spider-hazard/gap, saw-gap/bouncepad/seed, checkpoint-star, and p_switch-coin overlaps', () => {
    const lv = createBlankLevel({ id: 'ov_5lp' });
    lv.floor_gaps = [500];
    lv.coins = [
      { x: 180, y: 140 },
      { x: 192, y: 148 },
      { x: 912, y: 176 },
    ];
    lv.spike_rows = [{ x: 320, y: 236, tile_count: 2 }];
    lv.spiders = [{ x: 320, vx: 40, patrol_x0: 300, patrol_x1: 420 }];
    lv.jumping_spiders = [{ x: 460, vx: 40, patrol_x0: 440, patrol_x1: 530 }];
    lv.circular_saws = [
      { x: 480, y: 220, patrol_x0: 460, patrol_x1: 500, direction: 1 },
      { x: 640, y: 220, patrol_x0: 620, patrol_x1: 680, direction: 1 },
      { x: 1080, y: 140, patrol_x0: 1060, patrol_x1: 1120, direction: 1 },
    ];
    lv.bouncepads_small = [{ x: 680, launch_vy: -410, pad_type: 'WOOD' }];
    lv.wonder_seed = { x: 1152, y: 140 };
    lv.checkpoints = [{ x: 800, y: 252 }];
    lv.star_yellows = [{ x: 796, y: 204 }];
    lv.p_switches = [{ x: 904, y: 184, duration: 8 }];
    const res = audit(lv);
    expect(res.overlaps.some((m) => m.includes('coins[0]') && m.includes('coins[1]'))).toBe(true);
    expect(res.overlaps.some((m) => m.includes('spiders[0]') && m.includes('spike_rows[0]'))).toBe(true);
    expect(res.overlaps.some((m) => m.includes('jumping_spiders[0]') && m.includes('clips floor_gap'))).toBe(true);
    expect(res.overlaps.some((m) => m.includes('circular_saws[0]') && m.includes('overhangs floor_gap'))).toBe(true);
    expect(res.overlaps.some((m) => m.includes('circular_saws[1]') && m.includes('bouncepad[0]'))).toBe(true);
    expect(res.overlaps.some((m) => m.includes('circular_saws[2]') && m.includes('wonder_seed'))).toBe(true);
    expect(res.overlaps.some((m) => m.includes('checkpoints[0]') && m.includes('star[0]'))).toBe(true);
    expect(res.overlaps.some((m) => m.includes('p_switches[0]') && m.includes('coins[2]'))).toBe(true);
  });

  test('all STARTER_TEMPLATES pass validateAndResolveWorldVolumes with zero overlaps', () => {
    for (const tpl of STARTER_TEMPLATES) {
      const res = audit(tpl.level);
      expect({ template: tpl.id, overlaps: res.overlaps }).toEqual({
        template: tpl.id,
        overlaps: [],
      });
    }
  });
});
