/**
 * World 6 — Frostbite Glacier Extra Phases (6-2 through 6-5).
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

function makeGlacierStage(spec: {
  id: string;
  phaseCode: string;
  difficulty: 4 | 5;
  lighting: LevelData['defaultLighting'];
  name: string;
  description: string;
  par_time: number;
  screen_count: number;
  gaps: number[];
  twist: 'drift' | 'saws' | 'triggers' | 'gauntlet';
}): LevelData {
  const goalBase = (spec.screen_count - 1) * 384 + 144;
  const isGauntlet = spec.twist === 'gauntlet';
  const hasTriggers = spec.twist === 'triggers' || isGauntlet;
  const hasHazards = spec.twist === 'saws' || hasTriggers;

  return {
    id: spec.id,
    world: 6,
    phaseCode: spec.phaseCode,
    difficulty: spec.difficulty,
    defaultLighting: spec.lighting,
    biome: 'frostbite_glacier',
    fluid: 'ice_chasm',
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
    rails: isGauntlet ? [{ layout: 'VERT', x: 1620, y: 112, w: 1, h: 5, end_cap: 1 }] : [],
    zones: [],
    platforms: [
      { x: 128, tile_height: 1, tile_width: 2, surface: 'terrace', material: 'snow' },
      { x: 432, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'snow' },
      { x: 480, tile_height: 2, tile_width: 3, surface: 'terrace', material: 'ice' },
      { x: 912, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'snow' },
      { x: 960, tile_height: 2, tile_width: 3, surface: 'terrace', material: 'ice' },
      { x: 1424, tile_height: 1, tile_width: 2, surface: 'terrace', material: 'snow' },
      { x: goalBase - 48, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'snow' },
      { x: goalBase, tile_height: 2, tile_width: 2, surface: 'terrace', material: 'snow' },
      { x: goalBase + 96, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'snow' },
    ],
    coins: [
      { x: 156, y: 184 },
      { x: 296, y: 142 },
      { x: 520, y: 124 },
      { x: 560, y: 112 },
      { x: 996, y: 124 },
      { x: 1072, y: 122 },
      { x: 1440, y: 162 },
      ...(isGauntlet ? [{ x: 1960, y: 132 }, { x: 2240, y: 120 }] : []),
      ...(hasTriggers
        ? [
            { x: 1124, y: 104, channel: 1 as const },
            { x: 1158, y: 90, channel: 1 as const },
            { x: 1192, y: 104, channel: 1 as const },
          ]
        : []),
    ],
    star_yellows: [{ x: 1144, y: 184 }],
    star_greens: isGauntlet ? [{ x: 1460, y: 112 }] : [],
    star_reds: [],
    last_star: { x: goalBase + 36, y: 126 },
    spiders: [{ x: 372, vx: 46, patrol_x0: 344, patrol_x1: 420 }],
    jumping_spiders: [],
    birds: [{ x: 1320, base_y: 106, vx: -58, patrol_x0: 1180, patrol_x1: 1460, frame_index: 0 }],
    faster_birds: isGauntlet ? [{ x: 1980, base_y: 92, vx: -68, patrol_x0: 1820, patrol_x1: 2140, frame_index: 0 }] : [],
    fish: [],
    faster_fish: [],
    axe_traps: hasHazards ? [{ pillar_x: 760, y: 112, mode: isGauntlet ? 'SPIN' : 'PENDULUM' }] : [],
    circular_saws: [{ x: 1020, y: 140, patrol_x0: 976, patrol_x1: 1088, direction: 1 }],
    spike_rows: [{ x: 644, y: 236, tile_count: 2 }],
    spike_platforms: hasHazards ? [{ x: 520, y: 96, tile_count: 2 }] : [],
    spike_blocks: [],
    blue_flames: spec.gaps.slice(0, 2).map((x) => ({ x })),
    fire_flames: [],
    float_platforms: [
      { mode: 'STATIC', x: spec.gaps[0] - 12, y: 186, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
      { mode: 'WONDER_WAVE', x: spec.gaps[1] - 12, y: 184, tile_count: 3, rail_index: 0, t_offset: 0, speed: 2.2 },
      ...(isGauntlet
        ? [{ mode: 'RAIL' as const, x: 1620, y: 176, tile_count: 3, rail_index: 0, t_offset: 0, speed: 2.2 }]
        : [{ mode: 'CRUMBLE' as const, x: spec.gaps[2] - 12, y: 184, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 }]),
    ],
    bridges: [],
    bouncepads_small: [],
    bouncepads_medium: [{ x: 1368, launch_vy: -510, pad_type: 'WOOD' }],
    bouncepads_high: [],
    vines: [],
    ladders: [],
    ropes: [],
    checkpoints: [
      { x: 660, y: 252 },
      { x: goalBase - 220, y: 252 },
    ],
    wonder_coins: [
      { id: 1, x: 560, y: 68 },
      { id: 2, x: 1036, y: 58 },
      { id: 3, x: 1460, y: 74 },
    ],
    wonder_buds: [
      { x: 28, y: 232, reward: 'coins' },
      { x: goalBase - 180, y: 232, reward: 'sparkle' },
    ],
    wonder_flower: { x: 880, y: 216 },
    wonder_seed: { x: goalBase - 140, y: 140 },
    secret_stashes: [],
    ...(hasTriggers ? { keys: [{ x: 1492, y: 148 }], p_switches: [{ x: 1016, y: 140, duration: 8 }] } : {}),
  };
}

export const WORLD6_EXTRA_PHASES: readonly LevelData[] = [
  makeGlacierStage({
    id: 'w6_p2',
    phaseCode: '6-2',
    difficulty: 4,
    lighting: 'misty_dawn',
    name: 'Crystal Mirror Drift',
    description: 'Low-friction glacier ice sheets over blue-flame fissures under crisp dawn light.',
    par_time: 70,
    screen_count: 6,
    gaps: [288, 1200, 1680],
    twist: 'drift',
  }),
  makeGlacierStage({
    id: 'w6_p3',
    phaseCode: '6-3',
    difficulty: 4,
    lighting: 'golden_hour',
    name: 'Frostblade Ridge',
    description: 'Ice-slick terraces crowned with saw tracks and a swinging ridge axe.',
    par_time: 74,
    screen_count: 6,
    gaps: [288, 1200, 1680],
    twist: 'saws',
  }),
  makeGlacierStage({
    id: 'w6_p4',
    phaseCode: '6-4',
    difficulty: 5,
    lighting: 'twilight_dusk',
    name: 'Aurora Key Crevasse',
    description: 'Retrieve the frostbound Golden Key and hit the P-Switch beneath the aurora.',
    par_time: 80,
    screen_count: 7,
    gaps: [288, 1200, 1680],
    twist: 'triggers',
  }),
  makeGlacierStage({
    id: 'w6_p5',
    phaseCode: '6-5',
    difficulty: 5,
    lighting: 'twilight_dusk',
    name: 'Glacier Apex Gauntlet',
    description: 'Eight-screen subzero climax pairing vertical rail lifts, spinning axe, and fast gale birds.',
    par_time: 96,
    screen_count: 8,
    gaps: [288, 1200, 1680, 2240],
    twist: 'gauntlet',
  }),
];
