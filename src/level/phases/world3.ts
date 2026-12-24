/**
 * World 3 — Magma Basalt Depths Extra Phases (3-2 through 3-5).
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

function makeMagmaStage(spec: {
  id: string;
  phaseCode: string;
  difficulty: 2 | 3 | 4;
  lighting: LevelData['defaultLighting'];
  name: string;
  description: string;
  par_time: number;
  screen_count: number;
  gaps: number[];
  twist: 'vents' | 'hazards' | 'triggers' | 'gauntlet';
}): LevelData {
  const goalBase = (spec.screen_count - 1) * 384 + 144;
  const isGauntlet = spec.twist === 'gauntlet';
  const hasTriggers = spec.twist === 'triggers' || isGauntlet;
  const hasHazards = spec.twist === 'hazards' || hasTriggers;

  return {
    id: spec.id,
    world: 3,
    phaseCode: spec.phaseCode,
    difficulty: spec.difficulty,
    defaultLighting: spec.lighting,
    biome: 'magma_basalt',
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
    rails: [],
    zones: [
      { kind: 'wind', x: spec.gaps[0] - 12, y: 92, w: 72, h: 160, force_x: 0, force_y: -640 },
      { kind: 'wind', x: spec.gaps[1] - 12, y: 92, w: 72, h: 160, force_x: 0, force_y: -660 },
    ],
    platforms: [
      { x: 400, tile_height: 1, tile_width: 2, surface: 'terrace', material: 'lava_crust' },
      { x: 672, tile_height: 2, tile_width: 1, surface: 'pillar', material: 'lava_crust' },
      { x: 1120, tile_height: 2, tile_width: 2, surface: 'terrace', material: 'lava_crust' },
      { x: 1520, tile_height: 1, tile_width: 2, surface: 'terrace', material: 'lava_crust' },
      { x: goalBase - 48, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'lava_crust' },
      { x: goalBase, tile_height: 2, tile_width: 2, surface: 'terrace', material: 'lava_crust' },
      { x: goalBase + 96, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'lava_crust' },
    ],
    coins: [
      { x: 196, y: 160 },
      { x: 432, y: 164 },
      { x: 468, y: 152 },
      { x: 632, y: 140 },
      { x: 916, y: 140 },
      { x: 1136, y: 124 },
      { x: 1200, y: 124 },
      { x: 1532, y: 162 },
      ...(isGauntlet ? [{ x: 1920, y: 132 }, { x: 2220, y: 124 }] : []),
      ...(hasTriggers
        ? [
            { x: 1236, y: 112, channel: 1 as const },
            { x: 1268, y: 98, channel: 1 as const },
            { x: 1300, y: 112, channel: 1 as const },
          ]
        : []),
    ],
    star_yellows: [{ x: 1064, y: 144 }],
    star_greens: isGauntlet ? [{ x: 1480, y: 148 }] : [],
    star_reds: [],
    last_star: { x: goalBase + 36, y: 126 },
    spiders: [{ x: 424, vx: 44, patrol_x0: 404, patrol_x1: 484, frame_index: 0 }],
    jumping_spiders: hasHazards ? [{ x: 1360, vx: 44, patrol_x0: 1320, patrol_x1: 1420, frame_index: 0 }] : [],
    birds: [],
    faster_birds: isGauntlet ? [{ x: 1880, base_y: 102, vx: -62, patrol_x0: 1700, patrol_x1: 2040, frame_index: 0 }] : [],
    fish: [{ x: spec.gaps[0] + 16, vx: 42, patrol_x0: spec.gaps[0] + 4, patrol_x1: spec.gaps[0] + 28 }],
    faster_fish: [{ x: spec.gaps[1] + 16, vx: 52, patrol_x0: spec.gaps[1] + 4, patrol_x1: spec.gaps[1] + 28 }],
    axe_traps: hasHazards ? [{ pillar_x: 944, y: 112, mode: spec.twist === 'gauntlet' ? 'SPIN' : 'PENDULUM' }] : [],
    circular_saws: hasHazards ? [{ x: 1396, y: 220, patrol_x0: 1360, patrol_x1: 1456, direction: 1 }] : [],
    spike_rows: [
      { x: 244, y: 236, tile_count: 2 },
      ...(hasHazards ? [{ x: 1648, y: 236, tile_count: 2 }] : []),
    ],
    spike_platforms: [],
    spike_blocks: [],
    blue_flames: [],
    fire_flames: spec.gaps.slice(0, 3).map((x) => ({ x })),
    float_platforms: [
      { mode: 'STATIC', x: spec.gaps[0] - 12, y: 178, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
      { mode: 'WONDER_WAVE', x: 856, y: 176, tile_count: 3, rail_index: 0, t_offset: 0, speed: 2.1 },
      { mode: 'CRUMBLE', x: spec.gaps[1] - 12, y: 176, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
      { mode: 'STATIC', x: spec.gaps[2] - 12, y: 180, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
    ],
    bridges: [],
    bouncepads_small: [{ x: 136, launch_vy: -420, pad_type: 'WOOD' }],
    bouncepads_medium: [{ x: 1468, launch_vy: -510, pad_type: 'WOOD' }],
    bouncepads_high: [],
    vines: [{ x: 680, y: 172, tile_count: 3, vine_type: 'brown' }],
    ladders: [{ x: 1092, y: 172, tile_count: 8 }],
    ropes: [],
    checkpoints: [
      { x: 800, y: 252 },
      { x: goalBase - 220, y: 252 },
    ],
    wonder_coins: [
      { id: 1, x: 696, y: 80 },
      { id: 2, x: 1168, y: 66 },
      { id: 3, x: 1564, y: 90 },
    ],
    wonder_buds: [
      { x: 104, y: 232, reward: 'coins' },
      { x: 828, y: 232, reward: 'sparkle' },
    ],
    wonder_flower: { x: 1052, y: 216 },
    wonder_seed: { x: goalBase - 140, y: 156 },
    secret_stashes: [],
    ...(hasTriggers ? { keys: [{ x: 1588, y: 146 }], p_switches: [{ x: 1168, y: 140, duration: 8 }] } : {}),
  };
}

export const WORLD3_EXTRA_PHASES: readonly LevelData[] = [
  makeMagmaStage({
    id: 'w3_p2',
    phaseCode: '3-2',
    difficulty: 2,
    lighting: 'golden_hour',
    name: 'Thermal Updraft Gorge',
    description: 'Ride blazing caldera wind columns over crumbling lava-crust platforms.',
    par_time: 62,
    screen_count: 6,
    gaps: [320, 740, 1260],
    twist: 'vents',
  }),
  makeMagmaStage({
    id: 'w3_p3',
    phaseCode: '3-3',
    difficulty: 3,
    lighting: 'twilight_dusk',
    name: 'Forged Iron Foundry',
    description: 'Pendulum iron axe arches and blazing geysers spanning basalt canyons.',
    par_time: 68,
    screen_count: 6,
    gaps: [320, 740, 1260],
    twist: 'hazards',
  }),
  makeMagmaStage({
    id: 'w3_p4',
    phaseCode: '3-4',
    difficulty: 3,
    lighting: 'alpenglow_sunset',
    name: 'Obsidian Key Vault',
    description: 'Unlock the basalt Goal Star with the Golden Key amid P-Switch lava leaps.',
    par_time: 74,
    screen_count: 7,
    gaps: [320, 740, 1260, 1740],
    twist: 'triggers',
  }),
  makeMagmaStage({
    id: 'w3_p5',
    phaseCode: '3-5',
    difficulty: 4,
    lighting: 'alpenglow_sunset',
    name: 'Caldera Crown Gauntlet',
    description: 'Eight-screen volcanic climax with spinning axe trap, fast birds, saws, and triggers.',
    par_time: 88,
    screen_count: 8,
    gaps: [320, 740, 1260, 1740, 2180],
    twist: 'gauntlet',
  }),
];
