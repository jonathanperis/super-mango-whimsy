/**
 * Phase 1-4: Millstream Key Hollow (7 screens, 2800px, par 62s, twilight_dusk)
 * Redesigned with phase-design-craft skill for Super Mango Whimsy Studio.
 */
import type { LevelData } from '../types';

export const WORLD1_PHASE_4: LevelData = {
  id: 'w1_p4',
  world: 1,
  phaseCode: '1-4',
  difficulty: 2,
  defaultLighting: 'twilight_dusk',
  name: 'Millstream Key Hollow',
  description: 'Phase 1-4: Twilight meadow puzzle introducing swinging pendulum axes, floor spikes, a P-Switch floating stepping bridge, and the Golden Key spire.',
  par_time: 62,
  screen_count: 7,
  player_start_x: 64,
  player_start_y: 252,
  initial_hearts: 3,
  initial_lives: 3,
  score_per_life: 1000,
  coin_score: 100,
  floor_gaps: [0, 480, 960, 1440, 2048],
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
  ],
  platforms: [
    { x: 168, tile_height: 1, tile_width: 2, surface: 'terrace' },
    { x: 560, tile_height: 2, tile_width: 2, surface: 'terrace' },
    { x: 1200, tile_height: 2, tile_width: 2, surface: 'terrace' },
    { x: 1648, tile_height: 2, tile_width: 3, surface: 'terrace' },
    { x: 2176, tile_height: 1, tile_width: 1, surface: 'terrace' },
    { x: 2224, tile_height: 2, tile_width: 1, surface: 'terrace' },
    { x: 2272, tile_height: 3, tile_width: 2, surface: 'terrace' },
    { x: 2608, tile_height: 1, tile_width: 1, surface: 'terrace' },
    { x: 2656, tile_height: 2, tile_width: 3, surface: 'terrace' },
  ],
  coins: [
    { x: 176, y: 176 },
    { x: 212, y: 158 },
    { x: 492, y: 136 },
    { x: 420, y: 160 },
    { x: 956, y: 128 },
    { x: 1004, y: 128 },
    { x: 1280, y: 126 },
    { x: 1472, y: 134 },
    { x: 1556, y: 118 },
    { x: 1700, y: 104, channel: 1 },
    { x: 1740, y: 88, channel: 1 },
    { x: 1780, y: 104, channel: 1 },
    { x: 1940, y: 142 },
    { x: 2064, y: 134 },
    { x: 2200, y: 148 },
    { x: 2376, y: 128 },
    { x: 2548, y: 144 },
  ],
  star_yellows: [
    { x: 1248, y: 128 },
    { x: 1764, y: 138 },
  ],
  star_greens: [],
  star_reds: [],
  wonder_coins: [
    { id: 1, x: 616, y: 66 },
    { id: 2, x: 1532, y: 66 },
    { id: 3, x: 2324, y: 54 },
  ],
  wonder_buds: [
    { x: 112, y: 232, reward: 'coins' },
    { x: 1112, y: 232, reward: 'sparkle' },
    { x: 2448, y: 232, reward: 'bounce' },
  ],
  wonder_flower: { x: 1352, y: 216 },
  wonder_seed: { x: 1712, y: 138 },
  secret_stashes: [],
  last_star: { x: 2700, y: 126 },
  spiders: [
    { x: 304, vx: 40, patrol_x0: 280, patrol_x1: 396, frame_index: 0 },
  ],
  jumping_spiders: [
    { x: 760, vx: 50, patrol_x0: 720, patrol_x1: 836 },
  ],
  birds: [
    { x: 1040, base_y: 66, vx: -48, patrol_x0: 760, patrol_x1: 1400, frame_index: 0 },
  ],
  faster_birds: [],
  fish: [],
  faster_fish: [
    { x: 1456, vx: 46, patrol_x0: 1444, patrol_x1: 1468 },
  ],
  axe_traps: [
    { pillar_x: 1096, y: 124, mode: 'PENDULUM' },
  ],
  circular_saws: [
    { x: 584, y: 140, patrol_x0: 568, patrol_x1: 616, direction: 1 },
  ],
  spike_rows: [
    { x: 704, y: 236, tile_count: 2 },
  ],
  spike_platforms: [],
  spike_blocks: [],
  blue_flames: [
    { x: 960 },
  ],
  fire_flames: [],
  float_platforms: [
    { mode: 'CRUMBLE', x: 472, y: 180, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
    { mode: 'RAIL', x: 928, y: 176, tile_count: 3, rail_index: 0, t_offset: 0.6, speed: 2.5 },
    { mode: 'WONDER_WAVE', x: 1424, y: 182, tile_count: 4, rail_index: 0, t_offset: 0, speed: 2.1 },
    { mode: 'WONDER_WAVE', x: 1512, y: 164, tile_count: 4, rail_index: 0, t_offset: 1.25, speed: 2.1 },
    { mode: 'WONDER_WAVE', x: 1584, y: 174, tile_count: 4, rail_index: 0, t_offset: 2.5, speed: 2.1 },
    { mode: 'STATIC', x: 1924, y: 174, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0, channel: 1 },
    { mode: 'STATIC', x: 2040, y: 182, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
  ],
  bridges: [],
  bouncepads_small: [
    { x: 396, launch_vy: -410, pad_type: 'GREEN' },
  ],
  bouncepads_medium: [
    { x: 2116, launch_vy: -510, pad_type: 'WOOD' },
    { x: 2524, launch_vy: -510, pad_type: 'WOOD' },
  ],
  bouncepads_high: [],
  vines: [],
  ladders: [
    { x: 532, y: 172, tile_count: 8 },
    { x: 1172, y: 172, tile_count: 8 },
    { x: 1620, y: 172, tile_count: 8 },
  ],
  ropes: [],
  checkpoints: [
    { x: 868, y: 252 },
    { x: 1884, y: 252 },
  ],
  keys: [
    { x: 2284, y: 88 },
  ],
  p_switches: [
    { x: 1832, y: 232, duration: 10, channel: 1 },
  ],
};

export default WORLD1_PHASE_4;
