/**
 * World 5 — Obsidian Keep Extra Phases (5-2 through 5-5).
 */
import type { LevelData, LevelPhysicsOverrides } from '../types';

const DEFAULT_PHYSICS: LevelPhysicsOverrides = {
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

function makeKeepStage(spec: {
  id: string;
  phaseCode: string;
  difficulty: 3 | 4 | 5;
  lighting: LevelData['defaultLighting'];
  name: string;
  description: string;
  par_time: number;
  screen_count: number;
  gaps: number[];
  twist: 'moat' | 'axes' | 'triggers' | 'gauntlet';
}): LevelData {
  const goalBase = (spec.screen_count - 1) * 384 + 144;
  const isGauntlet = spec.twist === 'gauntlet';
  const hasTriggers = spec.twist === 'triggers' || isGauntlet;
  const hasAxes = spec.twist === 'axes' || hasTriggers;

  return {
    id: spec.id,
    world: 5,
    phaseCode: spec.phaseCode,
    difficulty: spec.difficulty,
    defaultLighting: spec.lighting,
    biome: 'obsidian_keep',
    fluid: 'lava',
    name: spec.name,
    description: spec.description,
    par_time: spec.par_time,
    screen_count: spec.screen_count,
    player_start_x: 64,
    player_start_y: 252,
    initial_hearts: 3,
    initial_lives: 3,
    score_per_life: 1000,
    coin_score: 100,
    floor_gaps: spec.gaps,
    physics: { ...DEFAULT_PHYSICS },
    rails: isGauntlet ? [{ layout: 'RECT', x: 1580, y: 92, w: 5, h: 3, end_cap: 1 }] : [],
    zones: [],
    platforms: [
      { x: 112, tile_height: 1, tile_width: 2, surface: 'terrace', material: 'brick' },
      { x: 432, tile_height: 3, tile_width: 1, surface: 'terrace', material: 'brick' },
      { x: 576, tile_height: 3, tile_width: 2, surface: 'terrace', material: 'brick' },
      { x: 672, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'brick' },
      { x: 912, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'brick' },
      { x: 960, tile_height: 2, tile_width: 3, surface: 'terrace', material: 'brick' },
      { x: 1456, tile_height: 1, tile_width: 2, surface: 'terrace', material: 'brick' },
      { x: goalBase - 48, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'brick' },
      { x: goalBase, tile_height: 2, tile_width: 2, surface: 'terrace', material: 'brick' },
      { x: goalBase + 96, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'brick' },
    ],
    coins: [
      { x: 140, y: 184 },
      { x: 256, y: 142 },
      { x: 516, y: 120 },
      { x: 996, y: 118 },
      { x: 1036, y: 112 },
      { x: 1076, y: 118 },
      { x: 1472, y: 162 },
      ...(isGauntlet ? [{ x: 1960, y: 132 }, { x: 2240, y: 126 }] : []),
      ...(hasTriggers
        ? [
            { x: 1312, y: 124, channel: 1 as const },
            { x: 1344, y: 110, channel: 1 as const },
            { x: 1376, y: 124, channel: 1 as const },
          ]
        : []),
    ],
    star_yellows: [{ x: 1344, y: 168 }],
    star_greens: isGauntlet ? [{ x: 1496, y: 112 }] : [],
    star_reds: [],
    last_star: { x: goalBase + 36, y: 126 },
    spiders: [{ x: 336, vx: 46, patrol_x0: 296, patrol_x1: 396 }],
    jumping_spiders: hasAxes ? [{ x: 1680, vx: 44, patrol_x0: 1640, patrol_x1: 1740 }] : [],
    birds: [],
    faster_birds: [],
    fish: [],
    faster_fish: [],
    axe_traps: hasAxes
      ? [
          { pillar_x: 756, y: 112, mode: 'PENDULUM' },
          { pillar_x: 1144, y: 112, mode: isGauntlet ? 'SPIN' : 'PENDULUM' },
        ]
      : [],
    circular_saws: [{ x: 1024, y: 140, patrol_x0: 976, patrol_x1: 1072, direction: 1 }],
    spike_rows: [{ x: 1144, y: 236, tile_count: 3 }],
    spike_platforms: [],
    spike_blocks: isGauntlet ? [{ rail_index: 0, t_offset: 0, speed: 2.9 }] : [],
    blue_flames: [],
    fire_flames: spec.gaps.slice(0, 3).map((x) => ({ x })),
    float_platforms: [
      { mode: 'STATIC', x: spec.gaps[0] - 12, y: 188, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
      { mode: 'STATIC', x: 368, y: 188, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
      { mode: 'STATIC', x: 496, y: 188, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
      { mode: 'WONDER_WAVE', x: spec.gaps[1] - 12, y: 186, tile_count: 3, rail_index: 0, t_offset: 0, speed: 2.0 },
      { mode: 'CRUMBLE', x: spec.gaps[2] - 12, y: 184, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
    ],
    bridges: [],
    bouncepads_small: [],
    bouncepads_medium: [{ x: 1400, launch_vy: -510, pad_type: 'WOOD' }],
    bouncepads_high: [],
    vines: [],
    ladders: [],
    ropes: [],
    checkpoints: [
      { x: 868, y: 252 },
      { x: goalBase - 220, y: 252 },
    ],
    wonder_coins: [
      { id: 1, x: 516, y: 74 },
      { id: 2, x: 1036, y: 56 },
      { id: 3, x: 1492, y: 72 },
    ],
    wonder_buds: [
      { x: 28, y: 232, reward: 'coins' },
      { x: goalBase - 180, y: 232, reward: 'sparkle' },
    ],
    wonder_flower: { x: 1352, y: 216 },
    wonder_seed: { x: goalBase - 140, y: 140 },
    secret_stashes: [],
    ...(hasTriggers ? { keys: [{ x: 1520, y: 148 }], p_switches: [{ x: 924, y: 184, duration: 8 }] } : {}),
  };
}

export const WORLD5_EXTRA_PHASES: readonly LevelData[] = [
  makeKeepStage({
    id: 'w5_p2',
    phaseCode: '5-2',
    difficulty: 3,
    lighting: 'twilight_dusk',
    name: 'Moat Wall-Slide Towers',
    description: 'Twin gothic masonry towers straddling the boiling moat with crumbling drawbridges.',
    par_time: 68,
    screen_count: 6,
    gaps: [240, 1248, 1740],
    twist: 'moat',
  }),
  makeKeepStage({
    id: 'w5_p3',
    phaseCode: '5-3',
    difficulty: 4,
    lighting: 'alpenglow_sunset',
    name: 'Pendulum Armory Hall',
    description: 'Double swinging iron axes and saw tracks guard the vaulted inner keep.',
    par_time: 72,
    screen_count: 6,
    gaps: [240, 1248, 1740],
    twist: 'axes',
  }),
  makeKeepStage({
    id: 'w5_p4',
    phaseCode: '5-4',
    difficulty: 4,
    lighting: 'twilight_dusk',
    name: 'Portcullis Key Sanctum',
    description: 'Recover the Golden Key and hit the P-Switch inside the twin-axe sanctum.',
    par_time: 78,
    screen_count: 7,
    gaps: [240, 1248, 1740],
    twist: 'triggers',
  }),
  makeKeepStage({
    id: 'w5_p5',
    phaseCode: '5-5',
    difficulty: 5,
    lighting: 'twilight_dusk',
    name: 'Obsidian Throne Gauntlet',
    description: 'Eight-screen fortress climax with orbiting spike block, spinning axe, and key lock.',
    par_time: 94,
    screen_count: 8,
    gaps: [240, 1248, 1740, 2240],
    twist: 'gauntlet',
  }),
];
