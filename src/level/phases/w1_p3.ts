/**
 * Phase 1-3: Timber Mill Gorge (6 screens, 2400px, par 54s, golden_hour)
 * Redesigned with phase-design-craft skill for Super Mango Whimsy Studio.
 */
import type { LevelData } from '../types';

export const WORLD1_PHASE_3: LevelData = {
  id: 'w1_p3',
  world: 1,
  phaseCode: '1-3',
  difficulty: 2,
  defaultLighting: 'golden_hour',
  name: 'Timber Mill Gorge',
  description: 'Phase 1-3: Golden-hour sawmill gorge introducing freestanding ladders, terrace circular saws, a steel rail glide over a cyan geyser, and brisk river fish.',
  par_time: 54,
  screen_count: 6,
  player_start_x: 64,
  player_start_y: 252,
  initial_hearts: 3,
  initial_lives: 3,
  score_per_life: 1000,
  coin_score: 100,
  floor_gaps: [0, 448, 864, 1344, 1792],
  physics: {
    walk_max_speed: -1,
    run_max_speed: -1,
    walk_ground_accel: -1,
    run_ground_accel: -1,
    ground_friction: -1,
    ground_counter_accel: -1,
    air_accel_walk: -1,
    air_accel_run: -1,
    air_friction: -1,
    cam_lookahead_vx_factor: -1,
    cam_lookahead_max: -1,
  },
  rails: [
    { layout: 'HORIZ', x: 840, y: 176, w: 9, h: 1, end_cap: 1 },
  ],
  platforms: [
    { x: 160, tile_height: 1, tile_width: 2, surface: 'terrace' },
    { x: 560, tile_height: 2, tile_width: 3, surface: 'terrace' },
    { x: 1088, tile_height: 1, tile_width: 2, surface: 'terrace' },
    { x: 1584, tile_height: 2, tile_width: 2, surface: 'terrace' },
    { x: 1920, tile_height: 2, tile_width: 1, surface: 'pillar' },
    { x: 2208, tile_height: 1, tile_width: 1, surface: 'terrace' },
    { x: 2256, tile_height: 2, tile_width: 3, surface: 'terrace' },
  ],
  coins: [
    { x: 168, y: 174 },
    { x: 204, y: 158 },
    { x: 240, y: 174 },
    { x: 460, y: 136 },
    { x: 592, y: 104 },
    { x: 632, y: 88 },
    { x: 672, y: 104 },
    { x: 868, y: 128 },
    { x: 924, y: 128 },
    { x: 1120, y: 170 },
    { x: 1364, y: 132 },
    { x: 1456, y: 114 },
    { x: 1540, y: 126 },
    { x: 1808, y: 134 },
    { x: 1936, y: 122 },
    { x: 2152, y: 140 },
  ],
  star_yellows: [
    { x: 1148, y: 136 },
    { x: 1648, y: 114 },
  ],
  star_greens: [],
  star_reds: [],
  wonder_coins: [
    { id: 1, x: 620, y: 48 },
    { id: 2, x: 940, y: 84 },
    { id: 3, x: 1928, y: 78 },
  ],
  wonder_buds: [
    { x: 112, y: 232, reward: 'coins' },
    { x: 1024, y: 232, reward: 'sparkle' },
    { x: 1864, y: 232, reward: 'bounce' },
  ],
  wonder_flower: { x: 1264, y: 216 },
  wonder_seed: { x: 1612, y: 136 },
  secret_stashes: [],
  last_star: { x: 2300, y: 126 },
  spiders: [
    { x: 304, vx: 40, patrol_x0: 276, patrol_x1: 388, frame_index: 0 },
    { x: 1096, vx: -42, patrol_x0: 1068, patrol_x1: 1172, frame_index: 0 },
  ],
  jumping_spiders: [
    { x: 740, vx: 48, patrol_x0: 716, patrol_x1: 824 },
  ],
  birds: [
    { x: 1020, base_y: 66, vx: -46, patrol_x0: 760, patrol_x1: 1400, frame_index: 0 },
  ],
  faster_birds: [],
  fish: [
    { x: 464, vx: 38, patrol_x0: 452, patrol_x1: 476 },
  ],
  faster_fish: [
    { x: 1808, vx: 48, patrol_x0: 1796, patrol_x1: 1820 },
  ],
  axe_traps: [],
  circular_saws: [
    { x: 616, y: 140, patrol_x0: 576, patrol_x1: 664, direction: 1 },
  ],
  spike_rows: [],
  spike_platforms: [],
  spike_blocks: [],
  blue_flames: [
    { x: 864 },
  ],
  fire_flames: [],
  float_platforms: [
    { mode: 'STATIC', x: 440, y: 182, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
    { mode: 'RAIL', x: 840, y: 176, tile_count: 3, rail_index: 0, t_offset: 0.5, speed: 2.4 },
    { mode: 'WONDER_WAVE', x: 1328, y: 182, tile_count: 4, rail_index: 0, t_offset: 0, speed: 2.1 },
    { mode: 'WONDER_WAVE', x: 1424, y: 164, tile_count: 4, rail_index: 0, t_offset: 1.25, speed: 2.1 },
    { mode: 'WONDER_WAVE', x: 1504, y: 174, tile_count: 4, rail_index: 0, t_offset: 2.5, speed: 2.1 },
    { mode: 'STATIC', x: 1784, y: 182, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
  ],
  bridges: [],
  bouncepads_small: [
    { x: 380, launch_vy: -410, pad_type: 'GREEN' },
  ],
  bouncepads_medium: [
    { x: 2124, launch_vy: -510, pad_type: 'WOOD' },
  ],
  bouncepads_high: [],
  vines: [
    { x: 1928, y: 172, tile_count: 3 },
  ],
  ladders: [
    { x: 532, y: 172, tile_count: 8 },
    { x: 1556, y: 172, tile_count: 8 },
  ],
  ropes: [],
  checkpoints: [
    { x: 828, y: 252 },
    { x: 1728, y: 252 },
  ],
};

export default WORLD1_PHASE_3;
