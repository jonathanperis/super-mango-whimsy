/**
 * Phase 1-5: Sunpetal Grand Gauntlet (8 screens, 3200px, par 72s, alpenglow_sunset)
 * Redesigned with phase-design-craft skill for Super Mango Whimsy Studio.
 */
import type { LevelData } from '../types';

export const CREATORS_PLAYGROUND: LevelData = {
  id: '00_sandbox_01',
  world: 1,
  phaseCode: '1-5',
  difficulty: 3,
  defaultLighting: 'alpenglow_sunset',
  name: 'Sunpetal Grand Gauntlet',
  description: 'Phase 1-5 Finale: Eight-screen meadow culmination uniting twin-pier bridges, saws, cyan geyser rails, orbiting spike cube, pendulum axe, 4-slab Whimsy canyon, and a Red Bouncepad finale.',
  par_time: 72,
  screen_count: 8,
  player_start_x: 64,
  player_start_y: 252,
  initial_hearts: 3,
  initial_lives: 3,
  score_per_life: 1000,
  coin_score: 100,
  floor_gaps: [0, 480, 960, 1488, 2112, 2608],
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
    { layout: 'HORIZ', x: 928, y: 176, w: 9, h: 1, end_cap: 1 },
    { layout: 'RECT', x: 1584, y: 80, w: 6, h: 4, end_cap: 1 },
    { layout: 'VERT', x: 2664, y: 124, w: 1, h: 6, end_cap: 1 },
  ],
  platforms: [
    { x: 168, tile_height: 1, tile_width: 2, surface: 'terrace' },
    { x: 560, tile_height: 2, tile_width: 1, surface: 'pillar' },
    { x: 688, tile_height: 2, tile_width: 1, surface: 'pillar' },
    { x: 1184, tile_height: 2, tile_width: 2, surface: 'terrace' },
    { x: 1408, tile_height: 1, tile_width: 2, surface: 'terrace' },
    { x: 1744, tile_height: 2, tile_width: 1, surface: 'pillar' },
    { x: 1872, tile_height: 2, tile_width: 1, surface: 'pillar' },
    { x: 2448, tile_height: 2, tile_width: 2, surface: 'terrace' },
    { x: 2744, tile_height: 2, tile_width: 2, surface: 'terrace' },
    { x: 3008, tile_height: 1, tile_width: 1, surface: 'terrace' },
    { x: 3056, tile_height: 2, tile_width: 3, surface: 'terrace' },
  ],
  coins: [
    { x: 176, y: 176 },
    { x: 212, y: 158 },
    { x: 484, y: 136 },
    { x: 632, y: 134 },
    { x: 668, y: 124 },
    { x: 960, y: 128 },
    { x: 1012, y: 128 },
    { x: 1220, y: 118 },
    { x: 1416, y: 170 },
    { x: 1624, y: 112 },
    { x: 1808, y: 132 },
    { x: 1844, y: 118 },
    { x: 2140, y: 138 },
    { x: 2224, y: 120 },
    { x: 2308, y: 128 },
    { x: 2544, y: 116 },
    { x: 2668, y: 138 },
    { x: 2940, y: 136 },
    { x: 2980, y: 116 },
  ],
  star_yellows: [
    { x: 1448, y: 176 },
    { x: 2512, y: 138 },
  ],
  star_greens: [],
  star_reds: [],
  wonder_coins: [
    { id: 1, x: 628, y: 82 },
    { id: 2, x: 1632, y: 48 },
    { id: 3, x: 2280, y: 64 },
  ],
  wonder_buds: [
    { x: 112, y: 232, reward: 'coins' },
    { x: 1336, y: 232, reward: 'sparkle' },
    { x: 2048, y: 232, reward: 'bounce' },
  ],
  wonder_flower: { x: 1968, y: 216 },
  wonder_seed: { x: 2468, y: 138 },
  secret_stashes: [],
  last_star: { x: 3100, y: 126 },
  spiders: [
    { x: 376, vx: 42, patrol_x0: 364, patrol_x1: 452, frame_index: 0 },
  ],
  jumping_spiders: [
    { x: 1796, vx: -52, patrol_x0: 1764, patrol_x1: 1884 },
  ],
  birds: [],
  faster_birds: [
    { x: 2340, base_y: 52, vx: -70, patrol_x0: 2040, patrol_x1: 2640, frame_index: 0 },
  ],
  fish: [],
  faster_fish: [
    { x: 1504, vx: 48, patrol_x0: 1492, patrol_x1: 1516 },
  ],
  axe_traps: [
    { pillar_x: 1368, y: 124, mode: 'PENDULUM' },
  ],
  circular_saws: [
    { x: 1228, y: 140, patrol_x0: 1196, patrol_x1: 1268, direction: 1 },
  ],
  spike_rows: [],
  spike_platforms: [
    { x: 2768, y: 84, tile_count: 3 },
  ],
  spike_blocks: [
    { rail_index: 1, t_offset: 0, speed: 2.9 },
  ],
  blue_flames: [
    { x: 960 },
  ],
  fire_flames: [],
  float_platforms: [
    { mode: 'STATIC', x: 472, y: 180, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
    { mode: 'RAIL', x: 928, y: 176, tile_count: 3, rail_index: 0, t_offset: 0.5, speed: 2.5 },
    { mode: 'CRUMBLE', x: 1536, y: 168, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
    { mode: 'WONDER_WAVE', x: 2096, y: 184, tile_count: 4, rail_index: 0, t_offset: 0, speed: 2.2 },
    { mode: 'WONDER_WAVE', x: 2192, y: 166, tile_count: 4, rail_index: 0, t_offset: 1.2, speed: 2.2 },
    { mode: 'WONDER_WAVE', x: 2288, y: 174, tile_count: 4, rail_index: 0, t_offset: 2.4, speed: 2.2 },
    { mode: 'WONDER_WAVE', x: 2368, y: 160, tile_count: 4, rail_index: 0, t_offset: 3.6, speed: 2.2 },
    { mode: 'RAIL', x: 2648, y: 184, tile_count: 3, rail_index: 2, t_offset: 2.8, speed: 2.3 },
  ],
  bridges: [
    { x: 608, y: 172, brick_count: 5 },
    { x: 1792, y: 172, brick_count: 5 },
  ],
  bouncepads_small: [
    { x: 300, launch_vy: -410, pad_type: 'GREEN' },
  ],
  bouncepads_medium: [
    { x: 1688, launch_vy: -510, pad_type: 'WOOD' },
  ],
  bouncepads_high: [
    { x: 2924, launch_vy: -620, pad_type: 'RED' },
  ],
  vines: [
    { x: 568, y: 172, tile_count: 3 },
    { x: 1752, y: 172, tile_count: 3 },
  ],
  ladders: [
    { x: 1156, y: 172, tile_count: 8 },
    { x: 2716, y: 172, tile_count: 8 },
  ],
  ropes: [
    { x: 696, y: 172, tile_count: 3 },
    { x: 1880, y: 172, tile_count: 3 },
  ],
  checkpoints: [
    { x: 868, y: 252 },
    { x: 1924, y: 252 },
  ],
};

export default CREATORS_PLAYGROUND;
