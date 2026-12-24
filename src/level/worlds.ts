/**
 * Canonical Multi-World Campaign Registry (Worlds 1–6).
 *
 * Single source of truth for playable campaign stages, short URL routing
 * (`?stage=1-1..6-1`, `?world=1..6`), and Level Studio starter templates.
 * World 1 stays in `src/level/world1.ts` unchanged for full backward compatibility.
 */
import { BIOME_THEMES, resolveLevelBiomeId, type BiomeId } from '../themes/registry';
import type { LevelData, LevelPhysicsOverrides } from './types';
import { WORLD1_PHASE_1, WORLD_1_META, WORLD_1_PHASES } from './world1';
import { WORLD2_EXTRA_PHASES } from './phases/world2';
import { WORLD3_EXTRA_PHASES } from './phases/world3';
import { WORLD4_EXTRA_PHASES } from './phases/world4';
import { WORLD5_EXTRA_PHASES } from './phases/world5';
import { WORLD6_EXTRA_PHASES } from './phases/world6';
import { WORLD7_EXTRA_PHASES } from './phases/world7';

export const DEFAULT_CAMPAIGN_PHYSICS: LevelPhysicsOverrides = {
  walk_max_speed: -1.0,
  run_max_speed: -1.0,
  walk_ground_accel: -1.0,
  run_ground_accel: -1.0,
  ground_friction: -1.0,
  ground_counter_accel: -1.0,
  air_accel_walk: -1.0,
  air_accel_run: -1.0,
  air_friction: -1.0,
  cam_lookahead_vx_factor: -1.0,
  cam_lookahead_max: -1.0,
};

export const WORLD2_PHASE_1: LevelData = {
  id: 'w2_p1',
  world: 2,
  phaseCode: '2-1',
  difficulty: 2,
  defaultLighting: 'sunny',
  biome: 'canopy_glade',
  fluid: 'water',
  name: 'Canopy Glade Hollow',
  description:
    'Sun-dappled forest canopy with overlapping leaf turf, braided bark roots, wood-base spikes & golden pollen shafts.',
  par_time: 56,
  screen_count: 6,
  player_start_x: 64,
  player_start_y: 252,
  initial_hearts: 3,
  initial_lives: 3,
  score_per_life: 1000,
  coin_score: 100,
  floor_gaps: [624, 1296],
  physics: { ...DEFAULT_CAMPAIGN_PHYSICS },
  rails: [],
  platforms: [
    { x: 320, tile_height: 1, tile_width: 3, surface: 'terrace', material: 'leaf' },
    { x: 520, tile_height: 2, tile_width: 1, surface: 'pillar', material: 'leaf' },
    { x: 848, tile_height: 2, tile_width: 2, surface: 'terrace', material: 'leaf' },
    { x: 1664, tile_height: 2, tile_width: 3, surface: 'terrace', material: 'leaf' },
    { x: 2144, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'leaf' },
    { x: 2192, tile_height: 2, tile_width: 2, surface: 'terrace', material: 'leaf' },
    { x: 2288, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'leaf' },
  ],
  coins: [
    { x: 196, y: 170 },
    { x: 228, y: 144 },
    { x: 260, y: 136 },
    { x: 292, y: 146 },
    { x: 328, y: 176 },
    { x: 468, y: 164 },
    { x: 696, y: 142 },
    { x: 744, y: 142 },
    { x: 880, y: 132 },
    { x: 1152, y: 146 },
    { x: 1184, y: 134 },
    { x: 1384, y: 136 },
    { x: 1524, y: 122 },
    { x: 1704, y: 132 },
    { x: 1760, y: 132 },
  ],
  star_yellows: [{ x: 904, y: 132 }],
  star_greens: [],
  star_reds: [],
  last_star: { x: 2228, y: 130 },
  spiders: [
    { x: 368, vx: 38, patrol_x0: 328, patrol_x1: 444, frame_index: 0 },
    { x: 1712, vx: 42, patrol_x0: 1672, patrol_x1: 1788, frame_index: 0 },
  ],
  jumping_spiders: [],
  birds: [],
  faster_birds: [],
  fish: [{ x: 1312, vx: 38, patrol_x0: 1300, patrol_x1: 1324 }],
  faster_fish: [],
  axe_traps: [],
  circular_saws: [],
  spike_rows: [
    { x: 216, y: 236, tile_count: 5 },
    { x: 1144, y: 236, tile_count: 4 },
  ],
  spike_platforms: [],
  spike_blocks: [],
  blue_flames: [],
  fire_flames: [],
  float_platforms: [
    { mode: 'STATIC', x: 676, y: 184, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
    { mode: 'WONDER_WAVE', x: 1352, y: 178, tile_count: 4, rail_index: 0, t_offset: 0.0, speed: 2.0 },
    { mode: 'WONDER_WAVE', x: 1488, y: 164, tile_count: 4, rail_index: 0, t_offset: 1.4, speed: 2.0 },
  ],
  bridges: [],
  bouncepads_small: [
    { x: 168, launch_vy: -410, pad_type: 'GREEN' },
    { x: 1096, launch_vy: -410, pad_type: 'GREEN' },
  ],
  bouncepads_medium: [],
  bouncepads_high: [],
  vines: [{ x: 528, y: 172, tile_count: 3, vine_type: 'brown' }],
  ladders: [
    { x: 820, y: 172, tile_count: 8 },
    { x: 1636, y: 172, tile_count: 8 },
  ],
  ropes: [],
  checkpoints: [
    { x: 1040, y: 252 },
    { x: 1984, y: 252 },
  ],
  wonder_coins: [
    { id: 1, x: 544, y: 98 },
    { id: 2, x: 1424, y: 82 },
    { id: 3, x: 1844, y: 112 },
  ],
  wonder_buds: [
    { x: 120, y: 232, reward: 'coins' },
    { x: 1000, y: 232, reward: 'sparkle' },
  ],
  wonder_flower: { x: 1240, y: 216 },
  wonder_seed: { x: 1896, y: 168 },
  secret_stashes: [],
};

export const WORLD3_PHASE_1: LevelData = {
  id: 'w3_p1',
  world: 3,
  phaseCode: '3-1',
  difficulty: 3,
  defaultLighting: 'alpenglow_sunset',
  biome: 'magma_basalt',
  fluid: 'lava',
  name: 'Magma Basalt Caldera',
  description:
    'Chiseled dark basalt cliffs laced with molten magma veins, 10 lava river crossings, thermal heat updrafts, forged iron traps & amethyst crystal clusters.',
  par_time: 64,
  screen_count: 6,
  player_start_x: 64,
  player_start_y: 252,
  initial_hearts: 3,
  initial_lives: 3,
  score_per_life: 1000,
  coin_score: 100,
  floor_gaps: [176, 336, 592, 752, 920, 1160, 1360, 1552, 1792, 2016],
  physics: { ...DEFAULT_CAMPAIGN_PHYSICS },
  rails: [],
  zones: [
    { kind: 'wind', x: 580, y: 96, w: 72, h: 156, force_x: 0, force_y: -620 },
    { kind: 'wind', x: 1540, y: 92, w: 72, h: 160, force_x: 0, force_y: -660 },
  ],
  platforms: [
    { x: 432, tile_height: 1, tile_width: 2, surface: 'terrace', material: 'lava_crust' },
    { x: 672, tile_height: 2, tile_width: 1, surface: 'pillar', material: 'lava_crust' },
    { x: 1104, tile_height: 2, tile_width: 1, surface: 'pillar', material: 'lava_crust' },
    { x: 1248, tile_height: 2, tile_width: 2, surface: 'terrace', material: 'lava_crust' },
    { x: 1856, tile_height: 2, tile_width: 2, surface: 'terrace', material: 'lava_crust' },
    { x: 2112, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'lava_crust' },
    { x: 2160, tile_height: 2, tile_width: 2, surface: 'terrace', material: 'lava_crust' },
    { x: 2256, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'lava_crust' },
  ],
  coins: [
    { x: 188, y: 166 },
    { x: 216, y: 152 },
    { x: 352, y: 158 },
    { x: 468, y: 168 },
    { x: 500, y: 156 },
    { x: 616, y: 124 },
    { x: 772, y: 152 },
    { x: 940, y: 132 },
    { x: 1120, y: 112 },
    { x: 1280, y: 88 },
    { x: 1312, y: 88 },
    { x: 1384, y: 156 },
    { x: 1576, y: 112 },
    { x: 1812, y: 148 },
    { x: 1892, y: 124 },
    { x: 2040, y: 136 },
  ],
  star_yellows: [{ x: 1296, y: 120 }],
  star_greens: [],
  star_reds: [],
  last_star: { x: 2196, y: 126 },
  spiders: [
    { x: 452, vx: 40, patrol_x0: 438, patrol_x1: 518, frame_index: 0 },
    { x: 1660, vx: 44, patrol_x0: 1624, patrol_x1: 1756, frame_index: 0 },
  ],
  jumping_spiders: [],
  birds: [],
  faster_birds: [],
  fish: [
    { x: 344, vx: 38, patrol_x0: 340, patrol_x1: 364 },
    { x: 928, vx: 42, patrol_x0: 924, patrol_x1: 948 },
  ],
  faster_fish: [{ x: 1800, vx: 50, patrol_x0: 1796, patrol_x1: 1820 }],
  axe_traps: [{ pillar_x: 996, y: 112, mode: 'PENDULUM' }],
  circular_saws: [{ x: 1480, y: 220, patrol_x0: 1456, patrol_x1: 1512, direction: 1 }],
  spike_rows: [
    { x: 256, y: 236, tile_count: 3 },
    { x: 1664, y: 236, tile_count: 3 },
  ],
  spike_platforms: [],
  spike_blocks: [],
  blue_flames: [],
  fire_flames: [{ x: 176 }, { x: 752 }, { x: 1360 }],
  float_platforms: [
    { mode: 'STATIC', x: 564, y: 178, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
    { mode: 'WONDER_WAVE', x: 904, y: 178, tile_count: 3, rail_index: 0, t_offset: 0.0, speed: 2.0 },
    { mode: 'STATIC', x: 1528, y: 172, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
    { mode: 'CRUMBLE', x: 2000, y: 180, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
  ],
  bridges: [],
  bouncepads_small: [
    { x: 128, launch_vy: -410, pad_type: 'WOOD' },
    { x: 1416, launch_vy: -420, pad_type: 'WOOD' },
  ],
  bouncepads_medium: [],
  bouncepads_high: [],
  vines: [
    { x: 680, y: 172, tile_count: 3, vine_type: 'brown' },
    { x: 1112, y: 172, tile_count: 3, vine_type: 'brown' },
  ],
  ladders: [
    { x: 1220, y: 172, tile_count: 8 },
    { x: 1828, y: 172, tile_count: 8 },
  ],
  ropes: [],
  checkpoints: [
    { x: 868, y: 252 },
    { x: 1968, y: 252 },
  ],
  wonder_coins: [
    { id: 1, x: 696, y: 94 },
    { id: 2, x: 1576, y: 68 },
    { id: 3, x: 1904, y: 74 },
  ],
  wonder_buds: [
    { x: 108, y: 232, reward: 'coins' },
    { x: 824, y: 232, reward: 'sparkle' },
  ],
  wonder_flower: { x: 548, y: 216 },
  wonder_seed: { x: 1900, y: 144 },
  secret_stashes: [],
};

export const WORLD4_PHASE_1: LevelData = {
  id: 'w4_p1',
  world: 4,
  phaseCode: '4-1',
  difficulty: 3,
  defaultLighting: 'sunny',
  biome: 'cloudspire_skyway',
  fluid: 'cloud_sea',
  name: 'Cloudspire Skyway Heights',
  description:
    'Pillowy white cloud decks and emerald-on-limestone sky islands above a billowing cumulus sea with radiant tailwinds, floating paper lanterns & the spiral Cloud Arch.',
  par_time: 62,
  screen_count: 6,
  player_start_x: 64,
  player_start_y: 252,
  initial_hearts: 3,
  initial_lives: 3,
  score_per_life: 1000,
  coin_score: 100,
  floor_gaps: [224, 576, 976, 1392, 1808],
  physics: { ...DEFAULT_CAMPAIGN_PHYSICS },
  rails: [],
  zones: [
    { kind: 'wind', x: 520, y: 108, w: 168, h: 124, force_x: 360, force_y: -80 },
    { kind: 'wind', x: 952, y: 92, w: 80, h: 156, force_x: 0, force_y: -640 },
    { kind: 'wind', x: 1344, y: 96, w: 184, h: 132, force_x: 340, force_y: -110 },
  ],
  platforms: [
    { x: 112, tile_height: 1, tile_width: 2, surface: 'terrace', material: 'cloud' },
    { x: 384, tile_height: 1, tile_width: 2, surface: 'terrace', material: 'grass' },
    { x: 752, tile_height: 2, tile_width: 2, surface: 'terrace', material: 'cloud' },
    { x: 1136, tile_height: 1, tile_width: 2, surface: 'terrace', material: 'grass' },
    { x: 1232, tile_height: 2, tile_width: 2, surface: 'terrace', material: 'cloud' },
    { x: 1616, tile_height: 2, tile_width: 2, surface: 'terrace', material: 'grass' },
    { x: 2048, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'grass' },
    { x: 2096, tile_height: 2, tile_width: 3, surface: 'terrace', material: 'grass' },
    { x: 2240, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'grass' },
  ],
  coins: [
    { x: 244, y: 132 },
    { x: 280, y: 118 },
    { x: 316, y: 132 },
    { x: 424, y: 164 },
    { x: 460, y: 164 },
    { x: 596, y: 132 },
    { x: 632, y: 118 },
    { x: 668, y: 132 },
    { x: 992, y: 108 },
    { x: 1028, y: 108 },
    { x: 1264, y: 86 },
    { x: 1300, y: 86 },
    { x: 1412, y: 130 },
    { x: 1450, y: 116 },
    { x: 1656, y: 114 },
    { x: 1832, y: 136 },
    { x: 1872, y: 122 },
  ],
  star_yellows: [{ x: 1280, y: 122 }],
  star_greens: [],
  star_reds: [],
  last_star: { x: 2152, y: 126 },
  spiders: [],
  jumping_spiders: [],
  birds: [
    { x: 640, base_y: 108, vx: 42, patrol_x0: 540, patrol_x1: 740 },
    { x: 1480, base_y: 112, vx: -44, patrol_x0: 1360, patrol_x1: 1600 },
  ],
  faster_birds: [{ x: 1860, base_y: 116, vx: 54, patrol_x0: 1760, patrol_x1: 1960 }],
  fish: [],
  faster_fish: [],
  axe_traps: [],
  circular_saws: [],
  spike_rows: [
    { x: 304, y: 236, tile_count: 3 },
    { x: 1520, y: 236, tile_count: 3 },
  ],
  spike_platforms: [],
  spike_blocks: [],
  blue_flames: [],
  fire_flames: [],
  float_platforms: [
    { mode: 'STATIC', x: 204, y: 176, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
    { mode: 'WONDER_WAVE', x: 560, y: 176, tile_count: 3, rail_index: 0, t_offset: 0, speed: 2.0 },
    { mode: 'STATIC', x: 960, y: 168, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
    { mode: 'CRUMBLE', x: 1380, y: 172, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
    { mode: 'STATIC', x: 1792, y: 174, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
  ],
  bridges: [],
  bouncepads_small: [
    { x: 688, launch_vy: -410, pad_type: 'WOOD' },
    { x: 1088, launch_vy: -420, pad_type: 'WOOD' },
  ],
  bouncepads_medium: [],
  bouncepads_high: [],
  vines: [],
  ladders: [
    { x: 726, y: 172, tile_count: 8 },
    { x: 1590, y: 172, tile_count: 8 },
  ],
  ropes: [],
  checkpoints: [
    { x: 880, y: 252 },
    { x: 1940, y: 252 },
  ],
  wonder_coins: [
    { id: 1, x: 432, y: 120 },
    { id: 2, x: 1004, y: 68 },
    { id: 3, x: 1664, y: 74 },
  ],
  wonder_buds: [
    { x: 28, y: 232, reward: 'coins' },
    { x: 916, y: 232, reward: 'sparkle' },
  ],
  wonder_flower: { x: 520, y: 216 },
  wonder_seed: { x: 1688, y: 144 },
  secret_stashes: [],
};

export const WORLD5_PHASE_1: LevelData = {
  id: 'w5_p1',
  world: 5,
  phaseCode: '5-1',
  difficulty: 4,
  defaultLighting: 'twilight_dusk',
  biome: 'obsidian_keep',
  fluid: 'lava',
  name: 'Obsidian Keep Citadel',
  description:
    'Indigo-navy vaulted fortress masonry with beveled silver-slate ledges, glowing lava moat, swinging axes, riveted saw tracks & the iron portcullis gatehouse.',
  par_time: 68,
  screen_count: 6,
  player_start_x: 64,
  player_start_y: 252,
  initial_hearts: 3,
  initial_lives: 3,
  score_per_life: 1000,
  coin_score: 100,
  floor_gaps: [240, 752, 1248, 1408, 1552, 1984],
  physics: { ...DEFAULT_CAMPAIGN_PHYSICS },
  rails: [],
  zones: [],
  platforms: [
    { x: 112, tile_height: 1, tile_width: 2, surface: 'terrace', material: 'brick' },
    { x: 432, tile_height: 3, tile_width: 1, surface: 'terrace', material: 'brick' },
    { x: 576, tile_height: 3, tile_width: 2, surface: 'terrace', material: 'brick' },
    { x: 672, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'brick' },
    { x: 912, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'brick' },
    { x: 960, tile_height: 2, tile_width: 3, surface: 'terrace', material: 'brick' },
    { x: 1744, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'brick' },
    { x: 1792, tile_height: 2, tile_width: 3, surface: 'terrace', material: 'brick' },
    { x: 2064, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'brick' },
    { x: 2112, tile_height: 2, tile_width: 3, surface: 'terrace', material: 'brick' },
    { x: 2256, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'brick' },
  ],
  coins: [
    { x: 140, y: 184 },
    { x: 176, y: 184 },
    { x: 256, y: 142 },
    { x: 392, y: 148 },
    { x: 444, y: 84 },
    { x: 468, y: 84 },
    { x: 532, y: 152 },
    { x: 532, y: 118 },
    { x: 616, y: 84 },
    { x: 652, y: 84 },
    { x: 996, y: 122 },
    { x: 1032, y: 102 },
    { x: 1068, y: 122 },
    { x: 1260, y: 142 },
    { x: 1424, y: 142 },
    { x: 1564, y: 138 },
    { x: 1824, y: 124 },
    { x: 1888, y: 124 },
    { x: 2032, y: 132 },
  ],
  star_yellows: [{ x: 1488, y: 188 }],
  star_greens: [],
  star_reds: [],
  last_star: { x: 2168, y: 126 },
  spiders: [
    { x: 336, vx: 44, patrol_x0: 300, patrol_x1: 396 },
    { x: 1488, vx: -46, patrol_x0: 1456, patrol_x1: 1528 },
  ],
  jumping_spiders: [],
  birds: [],
  faster_birds: [],
  fish: [],
  faster_fish: [],
  axe_traps: [
    { pillar_x: 912, y: 112, mode: 'PENDULUM' },
    { pillar_x: 1320, y: 108, mode: 'PENDULUM' },
  ],
  circular_saws: [
    { x: 1024, y: 140, patrol_x0: 976, patrol_x1: 1088, direction: 1 },
    { x: 1856, y: 140, patrol_x0: 1808, patrol_x1: 1920, direction: -1 },
  ],
  spike_rows: [
    { x: 1136, y: 236, tile_count: 3 },
    { x: 1324, y: 236, tile_count: 2 },
  ],
  spike_platforms: [{ x: 1840, y: 96, tile_count: 3 }],
  spike_blocks: [],
  blue_flames: [],
  fire_flames: [{ x: 240 }, { x: 752 }, { x: 1248 }, { x: 1552 }],
  float_platforms: [
    { mode: 'STATIC', x: 224, y: 188, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
    { mode: 'STATIC', x: 368, y: 188, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
    { mode: 'STATIC', x: 496, y: 188, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
    { mode: 'WONDER_WAVE', x: 1236, y: 188, tile_count: 3, rail_index: 0, t_offset: 0, speed: 2.0 },
    { mode: 'CRUMBLE', x: 1396, y: 184, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
    { mode: 'STATIC', x: 1540, y: 184, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
    { mode: 'STATIC', x: 1972, y: 184, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
  ],
  bridges: [],
  bouncepads_small: [],
  bouncepads_medium: [],
  bouncepads_high: [],
  vines: [],
  ladders: [],
  ropes: [],
  checkpoints: [
    { x: 816, y: 252 },
    { x: 1648, y: 252 },
  ],
  wonder_coins: [
    { id: 1, x: 528, y: 76 },
    { id: 2, x: 1420, y: 88 },
    { id: 3, x: 1864, y: 60 },
  ],
  wonder_buds: [
    { x: 28, y: 232, reward: 'coins' },
    { x: 1688, y: 232, reward: 'sparkle' },
  ],
  wonder_flower: { x: 856, y: 216 },
  wonder_seed: { x: 1952, y: 136 },
  secret_stashes: [],
};

export const WORLD6_PHASE_1: LevelData = {
  id: 'w6_p1',
  world: 6,
  phaseCode: '6-1',
  difficulty: 4,
  defaultLighting: 'sunny',
  biome: 'frostbite_glacier',
  fluid: 'ice_chasm',
  name: 'Frostbite Glacier Peaks',
  description:
    'Frosted snowdrift terraces and low-friction glacier ice runners overlooking a frozen turquoise mirror lake beneath aurora-lit alpine peaks.',
  par_time: 70,
  screen_count: 6,
  player_start_x: 64,
  player_start_y: 252,
  initial_hearts: 3,
  initial_lives: 3,
  score_per_life: 1000,
  coin_score: 100,
  floor_gaps: [288, 704, 1184, 1344, 1504, 1984],
  physics: { ...DEFAULT_CAMPAIGN_PHYSICS },
  rails: [],
  zones: [],
  platforms: [
    { x: 128, tile_height: 1, tile_width: 2, surface: 'terrace', material: 'snow' },
    { x: 480, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'snow' },
    { x: 528, tile_height: 2, tile_width: 2, surface: 'terrace', material: 'ice' },
    { x: 896, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'snow' },
    { x: 944, tile_height: 2, tile_width: 3, surface: 'terrace', material: 'ice' },
    { x: 1712, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'snow' },
    { x: 1760, tile_height: 2, tile_width: 3, surface: 'terrace', material: 'ice' },
    { x: 2064, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'snow' },
    { x: 2112, tile_height: 2, tile_width: 3, surface: 'terrace', material: 'snow' },
    { x: 2256, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'snow' },
  ],
  coins: [
    { x: 156, y: 184 },
    { x: 192, y: 184 },
    { x: 296, y: 142 },
    { x: 556, y: 132 },
    { x: 592, y: 132 },
    { x: 712, y: 142 },
    { x: 980, y: 124 },
    { x: 1016, y: 104 },
    { x: 1052, y: 124 },
    { x: 1196, y: 142 },
    { x: 1364, y: 140 },
    { x: 1516, y: 142 },
    { x: 1796, y: 124 },
    { x: 1860, y: 124 },
    { x: 1996, y: 142 },
  ],
  star_yellows: [{ x: 1440, y: 144 }],
  star_greens: [],
  star_reds: [],
  last_star: { x: 2168, y: 126 },
  spiders: [
    { x: 384, vx: 42, patrol_x0: 344, patrol_x1: 440 },
    { x: 1280, vx: -44, patrol_x0: 1240, patrol_x1: 1320 },
  ],
  jumping_spiders: [],
  birds: [{ x: 1456, base_y: 108, vx: -54, patrol_x0: 1240, patrol_x1: 1520, frame_index: 0 }],
  faster_birds: [],
  fish: [],
  faster_fish: [],
  axe_traps: [
    { pillar_x: 896, y: 112, mode: 'PENDULUM' },
    { pillar_x: 1256, y: 108, mode: 'PENDULUM' },
  ],
  circular_saws: [
    { x: 1008, y: 140, patrol_x0: 960, patrol_x1: 1072, direction: 1 },
    { x: 1824, y: 140, patrol_x0: 1776, patrol_x1: 1888, direction: -1 },
  ],
  spike_rows: [
    { x: 644, y: 236, tile_count: 2 },
    { x: 1112, y: 236, tile_count: 3 },
  ],
  spike_platforms: [{ x: 1808, y: 96, tile_count: 3 }],
  spike_blocks: [],
  blue_flames: [],
  fire_flames: [],
  float_platforms: [
    { mode: 'STATIC', x: 268, y: 188, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
    { mode: 'STATIC', x: 688, y: 188, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
    { mode: 'WONDER_WAVE', x: 1172, y: 188, tile_count: 3, rail_index: 0, t_offset: 0, speed: 2.0 },
    { mode: 'CRUMBLE', x: 1332, y: 188, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
    { mode: 'STATIC', x: 1492, y: 188, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
    { mode: 'STATIC', x: 1972, y: 188, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
  ],
  bridges: [],
  bouncepads_small: [],
  bouncepads_medium: [],
  bouncepads_high: [],
  vines: [],
  ladders: [],
  ropes: [],
  checkpoints: [
    { x: 784, y: 252 },
    { x: 1600, y: 252 },
  ],
  wonder_coins: [
    { id: 1, x: 576, y: 84 },
    { id: 2, x: 1364, y: 88 },
    { id: 3, x: 1832, y: 60 },
  ],
  wonder_buds: [
    { x: 28, y: 232, reward: 'coins' },
    { x: 1648, y: 232, reward: 'sparkle' },
  ],
  wonder_flower: { x: 836, y: 216 },
  wonder_seed: { x: 1936, y: 136 },
  secret_stashes: [],
};

export const WORLD7_PHASE_1: LevelData = {
  id: 'w7_p1',
  world: 7,
  phaseCode: '7-1',
  difficulty: 5,
  defaultLighting: 'twilight_dusk',
  biome: 'starlight_whimsy',
  fluid: 'starlight_nebula',
  name: 'Starlight Dreamspire',
  description:
    'Grand-finale celestial dreamscape combining quilted velvet ledges, starfall nebula rivers, wind corridors, twin wall-slide belfry, spinning axes, saws, orbiting spike block, and the Sun-and-Moon Storybook Portal.',
  par_time: 92,
  screen_count: 8,
  player_start_x: 64,
  player_start_y: 252,
  initial_hearts: 3,
  initial_lives: 3,
  score_per_life: 1000,
  coin_score: 100,
  floor_gaps: [272, 304, 704, 1088, 1520, 1552, 2016, 2608],
  physics: { ...DEFAULT_CAMPAIGN_PHYSICS },
  rails: [
    { layout: 'HORIZ', x: 1032, y: 176, w: 8, h: 1, end_cap: 1 },
    { layout: 'RECT', x: 2136, y: 88, w: 6, h: 4, end_cap: 1 },
    { layout: 'VERT', x: 2560, y: 112, w: 1, h: 6, end_cap: 1 },
  ],
  zones: [
    { kind: 'wind', x: 820, y: 60, w: 180, h: 160, force_x: 115, force_y: -30 },
    { kind: 'wind', x: 1864, y: 72, w: 80, h: 180, force_x: 0, force_y: -360 },
    { kind: 'wind', x: 2448, y: 60, w: 120, h: 192, force_x: 70, force_y: -310 },
  ],
  platforms: [
    { x: 128, tile_height: 1, tile_width: 3, surface: 'terrace', material: 'starlight' },
    { x: 344, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'starlight' },
    { x: 392, tile_height: 2, tile_width: 3, surface: 'terrace', material: 'starlight' },
    { x: 536, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'starlight' },
    { x: 1120, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'starlight' },
    { x: 1168, tile_height: 2, tile_width: 4, surface: 'terrace', material: 'starlight' },
    { x: 1816, tile_height: 3, tile_width: 1, surface: 'terrace', material: 'starlight' },
    { x: 1944, tile_height: 3, tile_width: 1, surface: 'terrace', material: 'starlight' },
    { x: 2144, tile_height: 2, tile_width: 3, surface: 'terrace', material: 'starlight' },
    { x: 2664, tile_height: 2, tile_width: 3, surface: 'terrace', material: 'starlight' },
    { x: 2904, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'starlight' },
    { x: 2952, tile_height: 2, tile_width: 3, surface: 'terrace', material: 'starlight' },
    { x: 3096, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'starlight' },
  ],
  coins: [
    { x: 152, y: 186 },
    { x: 192, y: 170 },
    { x: 288, y: 166 },
    { x: 320, y: 166 },
    { x: 364, y: 158 },
    { x: 548, y: 162 },
    { x: 604, y: 184 },
    { x: 716, y: 146 },
    { x: 880, y: 116 },
    { x: 960, y: 118 },
    { x: 1096, y: 136 },
    { x: 1136, y: 162 },
    { x: 1344, y: 124 },
    { x: 1416, y: 148 },
    { x: 1548, y: 132 },
    { x: 1896, y: 152 },
    { x: 1896, y: 112 },
    { x: 2016, y: 132 },
    { x: 2272, y: 122 },
    { x: 2512, y: 144 },
    { x: 2824, y: 124 },
    { x: 2848, y: 136 },
  ],
  star_yellows: [{ x: 1896, y: 72 }],
  star_greens: [{ x: 2588, y: 72 }],
  star_reds: [],
  last_star: { x: 3008, y: 126 },
  spiders: [
    { x: 1408, vx: 48, patrol_x0: 1368, patrol_x1: 1480 },
    { x: 2720, vx: -52, patrol_x0: 2676, patrol_x1: 2796 },
  ],
  jumping_spiders: [
    { x: 1612, vx: 42, patrol_x0: 1592, patrol_x1: 1692 },
  ],
  birds: [
    { x: 1440, base_y: 96, vx: -58, patrol_x0: 1200, patrol_x1: 1560, frame_index: 0 },
  ],
  faster_birds: [
    { x: 2240, base_y: 84, vx: -72, patrol_x0: 1980, patrol_x1: 2380, frame_index: 0 },
    { x: 2740, base_y: 78, vx: -68, patrol_x0: 2664, patrol_x1: 2896, frame_index: 0 },
  ],
  fish: [],
  faster_fish: [
    { x: 288, vx: 44, patrol_x0: 276, patrol_x1: 300 },
    { x: 1536, vx: -48, patrol_x0: 1524, patrol_x1: 1548 },
  ],
  axe_traps: [
    { pillar_x: 440, y: 112, mode: 'PENDULUM' },
    { pillar_x: 1224, y: 100, mode: 'SPIN' },
    { pillar_x: 2712, y: 108, mode: 'SPIN' },
  ],
  circular_saws: [
    { x: 1248, y: 140, patrol_x0: 1188, patrol_x1: 1324, direction: 1 },
    { x: 2216, y: 140, patrol_x0: 2160, patrol_x1: 2268, direction: -1 },
  ],
  spike_rows: [
    { x: 596, y: 236, tile_count: 2 },
    { x: 2320, y: 236, tile_count: 2 },
  ],
  spike_platforms: [{ x: 1384, y: 120, tile_count: 3 }],
  spike_blocks: [{ rail_index: 1, t_offset: 0, speed: 3.1 }],
  blue_flames: [{ x: 1520 }, { x: 2608 }],
  fire_flames: [{ x: 1552 }, { x: 2016 }],
  float_platforms: [
    { mode: 'STATIC', x: 696, y: 196, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
    { mode: 'CRUMBLE', x: 936, y: 156, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
    { mode: 'RAIL', x: 1032, y: 176, tile_count: 3, rail_index: 0, t_offset: 0, speed: 2.2 },
    { mode: 'WONDER_WAVE', x: 1516, y: 188, tile_count: 3, rail_index: 0, t_offset: 0, speed: 2.4 },
    { mode: 'STATIC', x: 1756, y: 188, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
    { mode: 'STATIC', x: 1888, y: 188, tile_count: 2, rail_index: 0, t_offset: 0, speed: 0 },
    { mode: 'CRUMBLE', x: 2012, y: 164, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
    { mode: 'RAIL', x: 2560, y: 188, tile_count: 3, rail_index: 2, t_offset: 4.5, speed: 2.3 },
    { mode: 'STATIC', x: 2824, y: 184, tile_count: 2, rail_index: 0, t_offset: 0, speed: 0 },
  ],
  bridges: [{ x: 264, y: 220, brick_count: 5 }],
  bouncepads_small: [{ x: 644, launch_vy: -430, pad_type: 'GREEN' }],
  bouncepads_medium: [{ x: 840, launch_vy: -530, pad_type: 'WOOD' }],
  bouncepads_high: [{ x: 2076, launch_vy: -620, pad_type: 'RED' }],
  vines: [],
  ladders: [],
  ropes: [],
  checkpoints: [
    { x: 792, y: 252 },
    { x: 1712, y: 252 },
  ],
  wonder_coins: [
    { id: 1, x: 548, y: 120 },
    { id: 2, x: 1408, y: 78 },
    { id: 3, x: 2632, y: 92 },
  ],
  wonder_buds: [
    { x: 28, y: 232, reward: 'coins' },
    { x: 2392, y: 232, reward: 'sparkle' },
  ],
  wonder_flower: { x: 1732, y: 216 },
  wonder_seed: { x: 2864, y: 128 },
  secret_stashes: [],
};

export interface CampaignWorldMeta {
  number: number;
  id: string;
  biome: BiomeId;
  name: string;
  shortName: string;
  subtitle: string;
  accentColor: string;
  phases: readonly LevelData[];
  aliases: readonly string[];
}

export const CAMPAIGN_WORLDS: readonly CampaignWorldMeta[] = [
  {
    number: WORLD_1_META.number,
    id: WORLD_1_META.id,
    biome: 'sunpetal_meadow',
    name: WORLD_1_META.name,
    shortName: BIOME_THEMES.sunpetal_meadow.shortLabel,
    subtitle: WORLD_1_META.subtitle,
    accentColor: BIOME_THEMES.sunpetal_meadow.accentSwatch,
    phases: WORLD_1_PHASES,
    aliases: ['sunpetal_meadow', 'meadow'],
  },
  {
    number: 2,
    id: 'world2',
    biome: 'canopy_glade',
    name: 'Canopy Glade',
    shortName: BIOME_THEMES.canopy_glade.shortLabel,
    subtitle: '5 Phases · Sun-Dappled Overstory',
    accentColor: BIOME_THEMES.canopy_glade.accentSwatch,
    phases: [WORLD2_PHASE_1, ...WORLD2_EXTRA_PHASES],
    aliases: ['canopy_glade', 'canopy_glade_hollow', 'custom_canopy_glade_hollow'],
  },
  {
    number: 3,
    id: 'world3',
    biome: 'magma_basalt',
    name: 'Magma Basalt Depths',
    shortName: BIOME_THEMES.magma_basalt.shortLabel,
    subtitle: '5 Phases · Molten Basalt Caldera',
    accentColor: BIOME_THEMES.magma_basalt.accentSwatch,
    phases: [WORLD3_PHASE_1, ...WORLD3_EXTRA_PHASES],
    aliases: ['magma_basalt', 'magma_basalt_caldera', 'custom_magma_basalt_caldera'],
  },
  {
    number: 4,
    id: 'world4',
    biome: 'cloudspire_skyway',
    name: 'Cloudspire Skyway',
    shortName: BIOME_THEMES.cloudspire_skyway.shortLabel,
    subtitle: '5 Phases · Cumulus Sky Islands',
    accentColor: BIOME_THEMES.cloudspire_skyway.accentSwatch,
    phases: [WORLD4_PHASE_1, ...WORLD4_EXTRA_PHASES],
    aliases: ['cloudspire_skyway', 'cloudspire_skyway_heights', 'custom_cloudspire_skyway_heights'],
  },
  {
    number: 5,
    id: 'world5',
    biome: 'obsidian_keep',
    name: 'Obsidian Keep',
    shortName: BIOME_THEMES.obsidian_keep.shortLabel,
    subtitle: '5 Phases · Vaulted Gothic Fortress',
    accentColor: BIOME_THEMES.obsidian_keep.accentSwatch,
    phases: [WORLD5_PHASE_1, ...WORLD5_EXTRA_PHASES],
    aliases: ['obsidian_keep', 'obsidian_keep_citadel', 'custom_obsidian_keep_citadel'],
  },
  {
    number: 6,
    id: 'world6',
    biome: 'frostbite_glacier',
    name: 'Frostbite Glacier',
    shortName: BIOME_THEMES.frostbite_glacier.shortLabel,
    subtitle: '5 Phases · Aurora Ice Peaks',
    accentColor: BIOME_THEMES.frostbite_glacier.accentSwatch,
    phases: [WORLD6_PHASE_1, ...WORLD6_EXTRA_PHASES],
    aliases: ['frostbite_glacier', 'frostbite_glacier_peaks', 'custom_frostbite_glacier_peaks'],
  },
  {
    number: 7,
    id: 'world7',
    biome: 'starlight_whimsy',
    name: 'Starlight Whimsy',
    shortName: BIOME_THEMES.starlight_whimsy.shortLabel,
    subtitle: '5 Phases · Celestial Dreamspire',
    accentColor: BIOME_THEMES.starlight_whimsy.accentSwatch,
    phases: [WORLD7_PHASE_1, ...WORLD7_EXTRA_PHASES],
    aliases: ['starlight_whimsy', 'starlight_dreamspire', 'custom_starlight_dreamspire', 'whimsy'],
  },
];

export const ALL_CAMPAIGN_STAGES: readonly LevelData[] = CAMPAIGN_WORLDS.flatMap((w) => w.phases);

function findCampaignWorldByKey(key?: number | string | null): CampaignWorldMeta | null {
  if (key === null || key === undefined) return null;
  if (typeof key === 'number') {
    return CAMPAIGN_WORLDS.find((w) => w.number === key) ?? null;
  }
  const norm = key.trim().toLowerCase();
  if (!norm) return null;
  for (const w of CAMPAIGN_WORLDS) {
    if (
      String(w.number) === norm ||
      `w${w.number}` === norm ||
      w.id === norm ||
      `world-${w.number}` === norm ||
      w.biome === norm ||
      w.aliases.includes(norm)
    ) {
      return w;
    }
  }
  return null;
}

/** Look up campaign world metadata by world number, alias (`w5`, `world5`), or biome ID. Defaults to World 1. */
export function getCampaignWorld(key?: number | string | null): CampaignWorldMeta {
  return findCampaignWorldByKey(key) ?? CAMPAIGN_WORLDS[0];
}

/** Resolve any campaign stage by id (`w1_p1`..`w7_p1`), phaseCode (`1-1`..`7-1`), legacy World 1 index (`1`..`5`), or world/biome alias. */
export function findCampaignStage(key?: string | null): LevelData | null {
  if (!key) return null;
  const norm = key.trim().toLowerCase();
  if (!norm) return null;

  for (const lvl of ALL_CAMPAIGN_STAGES) {
    if (lvl.id.toLowerCase() === norm || (lvl.phaseCode && lvl.phaseCode.toLowerCase() === norm)) {
      return lvl;
    }
  }
  for (let i = 0; i < WORLD_1_PHASES.length; i++) {
    if (String(i + 1) === norm) {
      return WORLD_1_PHASES[i];
    }
  }
  // Allow world/biome/template aliases (avoid overriding bare `'1'..'5'` handled above as legacy World 1 phase index)
  if (!/^[1-5]$/.test(norm)) {
    const world = findCampaignWorldByKey(norm);
    if (world && world.phases.length > 0) {
      return world.phases[0];
    }
  }
  return null;
}

export function getCampaignStage(key?: string | null): LevelData {
  return findCampaignStage(key) ?? WORLD1_PHASE_1;
}

/** Resolve boot stage from `?stage=` and `?world=` query params (`stage` takes precedence over `world`). */
export function resolveCampaignBootStage(
  stageParam?: string | null,
  worldParam?: string | null,
): { level: LevelData; matched: boolean } {
  const cleanStage = (stageParam ?? '').trim();
  if (cleanStage) {
    const found = findCampaignStage(cleanStage);
    if (found) return { level: found, matched: true };
    return { level: WORLD1_PHASE_1, matched: false };
  }
  const cleanWorld = (worldParam ?? '').trim();
  if (cleanWorld) {
    const world = findCampaignWorldByKey(cleanWorld);
    if (world && world.phases.length > 0) {
      return { level: world.phases[0], matched: true };
    }
    return { level: WORLD1_PHASE_1, matched: false };
  }
  return { level: WORLD1_PHASE_1, matched: false };
}

/** Return the next stage across the canonical 1–7 (35-stage) campaign chain, or `null` after `7-5`. */
export function getNextCampaignStage(currentId: string): LevelData | null {
  const idx = ALL_CAMPAIGN_STAGES.findIndex((p) => p.id === currentId || p.phaseCode === currentId);
  if (idx < 0 || idx + 1 >= ALL_CAMPAIGN_STAGES.length) return null;
  return ALL_CAMPAIGN_STAGES[idx + 1];
}

/** Resolve canonical world number (`1..7`) for any campaign or custom stage. */
export function getWorldNumberForLevel(level: LevelData): number {
  if (typeof level.world === 'number' && level.world >= 1 && level.world <= 7) {
    return level.world;
  }
  return BIOME_THEMES[resolveLevelBiomeId(level)].worldNumber;
}
