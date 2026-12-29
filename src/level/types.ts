/**
 * Core domain types for Super Mango Whimsy — Multi-World 3D Diorama.
 */
import type { BiomeId, FluidKind, SurfaceMaterialId } from '../themes/registry';

export type { BiomeId, FluidKind, SurfaceMaterialId };

export interface ZoneData {
  uid?: string;
  kind: 'water' | 'lava' | 'cloud_abyss' | 'wind' | 'ice_chasm' | 'starlight_nebula';
  x: number;
  y: number;
  w: number;
  h: number;
  force_x?: number;
  force_y?: number;
}

export interface PlacedPropData {
  uid?: string;
  type: string;
  x: number;
  y: number;
  scale?: number;
  flip_x?: boolean;
  z_layer?: 'fg' | 'mid' | 'bg';
}

export type LightingPreset =
  | 'sunny'
  | 'misty_dawn'
  | 'golden_hour'
  | 'twilight_dusk'
  | 'alpenglow_sunset';

export type LightingSelection = LightingPreset | 'auto';

export type QualityTier = 'cinematic' | 'ultra' | 'high' | 'balanced';

export interface RailData {
  uid?: string;
  layout: 'RECT' | 'HORIZ' | 'VERT';
  x: number;
  y: number;
  w: number;
  h: number;
  end_cap?: number;
}

export interface PlatformData {
  uid?: string;
  x: number;
  tile_height: number;
  tile_width: number;
  surface?: 'terrace' | 'pillar';
  material?: SurfaceMaterialId;
}

export type TriggerChannel = 0 | 1 | 2 | 3 | 4;

export type TrackMode = 'ping_pong' | 'loop' | 'open_drop';

export interface TrackRailData {
  uid: string;
  nodes: Point2D[];
  mode: TrackMode;
  speed: number;
  activeByDefault?: boolean;
}

export type WireAction = 'reveal' | 'hide' | 'toggle' | 'activate_track';

export interface SignalWireData {
  uid?: string;
  fromUid: string;
  toUid: string;
  action: WireAction;
  color?: string;
}

export interface SensorZoneData {
  uid?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  once?: boolean;
  channel?: TriggerChannel;
  lightingPreset?: LightingPreset;
  cameraZoom?: number;
}

export interface Point2D {
  uid?: string;
  x: number;
  y: number;
}

export interface CoinData extends Point2D {
  channel?: TriggerChannel;
  trackId?: string;
  trackOffset?: number;
  parentUid?: string;
}

export type ClearConditionKind =
  | 'reach_goal'
  | 'all_wonder_coins'
  | 'no_damage'
  | 'speedrun_par'
  | 'clear_all_enemies';

export interface PSwitchData {
  uid?: string;
  x: number;
  y: number;
  duration?: number;
  channel?: TriggerChannel;
}

export interface LevelAtmosphereOverrides {
  skyTop?: string;
  skyHorizon?: string;
  fogColor?: string;
  sunAngleDeg?: number;
  strataHumus?: string;
  strataClay?: string;
  strataLoam?: string;
  strataUmber?: string;
}

export interface WonderCoinData {
  uid?: string;
  x: number;
  y: number;
  id: number;
}

export interface WonderBudData {
  uid?: string;
  x: number;
  y: number;
  reward: 'coins' | 'bounce' | 'sparkle';
}

export interface SecretStashData {
  uid?: string;
  id: number;
  x: number;
  y: number;
  reward_score?: number;
}

export interface SpiderData {
  uid?: string;
  x: number;
  vx: number;
  patrol_x0: number;
  patrol_x1: number;
  frame_index?: number;
  hp?: number;
  boss?: boolean;
  trackId?: string;
  trackOffset?: number;
  parentUid?: string;
}

export interface BirdData {
  uid?: string;
  x: number;
  base_y: number;
  vx: number;
  patrol_x0: number;
  patrol_x1: number;
  frame_index?: number;
  trackId?: string;
  trackOffset?: number;
}

export interface FishData {
  uid?: string;
  x: number;
  vx: number;
  patrol_x0: number;
  patrol_x1: number;
}

export interface AxeTrapData {
  uid?: string;
  pillar_x: number;
  y: number;
  mode: 'PENDULUM' | 'SPIN';
}

export interface CircularSawData {
  uid?: string;
  x: number;
  y: number;
  patrol_x0: number;
  patrol_x1: number;
  direction: number;
  trackId?: string;
  trackOffset?: number;
}

export interface SpikeBlockData {
  uid?: string;
  rail_index: number;
  t_offset: number;
  speed: number;
  trackId?: string;
  trackOffset?: number;
}

export interface FloatPlatformData {
  uid?: string;
  mode: 'STATIC' | 'CRUMBLE' | 'RAIL' | 'WONDER_WAVE';
  x: number;
  y: number;
  tile_count: number;
  rail_index: number;
  t_offset: number;
  speed: number;
  channel?: TriggerChannel;
  trackId?: string;
  trackOffset?: number;
}

export interface BridgeData {
  uid?: string;
  x: number;
  y: number;
  brick_count: number;
}

export interface BouncepadData {
  uid?: string;
  x: number;
  launch_vy: number;
  pad_type: 'GREEN' | 'WOOD' | 'RED';
  parentUid?: string;
}

export interface ClimbableData {
  uid?: string;
  x: number;
  y: number;
  tile_count: number;
  vine_type?: 'green' | 'brown';
}

export interface LevelPhysicsOverrides {
  walk_max_speed?: number;
  run_max_speed?: number;
  walk_ground_accel?: number;
  run_ground_accel?: number;
  ground_friction?: number;
  ground_counter_accel?: number;
  air_accel_walk?: number;
  air_accel_run?: number;
  air_friction?: number;
  cam_lookahead_vx_factor?: number;
  cam_lookahead_max?: number;
}

export interface LevelData {
  id: string;
  world?: number;
  biome?: BiomeId;
  fluid?: FluidKind;
  phaseCode?: string;
  difficulty?: 1 | 2 | 3 | 4 | 5;
  defaultLighting?: LightingPreset;
  creatorSeal?: string;
  creatorName?: string;
  name: string;
  description: string;
  par_time: number;
  screen_count: number;
  player_start_x: number;
  player_start_y: number;
  initial_hearts: number;
  initial_lives: number;
  score_per_life: number;
  coin_score: number;
  floor_gaps: number[];
  physics: LevelPhysicsOverrides;
  rails: RailData[];
  platforms: PlatformData[];
  coins: CoinData[];
  star_yellows: Point2D[];
  star_greens: Point2D[];
  star_reds: Point2D[];
  last_star: Point2D | null;
  spiders: SpiderData[];
  jumping_spiders: SpiderData[];
  birds: BirdData[];
  faster_birds: BirdData[];
  fish: FishData[];
  faster_fish: FishData[];
  axe_traps: AxeTrapData[];
  circular_saws: CircularSawData[];
  spike_rows: Array<{ uid?: string; x: number; y: number; tile_count?: number; parentUid?: string }>;
  spike_platforms: Array<{ uid?: string; x: number; y: number; tile_count?: number }>;
  spike_blocks: SpikeBlockData[];
  blue_flames: Array<{ uid?: string; x: number }>;
  fire_flames: Array<{ uid?: string; x: number }>;
  float_platforms: FloatPlatformData[];
  bridges: BridgeData[];
  bouncepads_small: BouncepadData[];
  bouncepads_medium: BouncepadData[];
  bouncepads_high: BouncepadData[];
  vines: ClimbableData[];
  ladders: ClimbableData[];
  ropes: ClimbableData[];
  checkpoints: Array<{ uid?: string; x: number; y?: number }>;
  wonder_coins?: WonderCoinData[];
  wonder_buds?: WonderBudData[];
  wonder_flower?: Point2D | null;
  wonder_seed?: Point2D | null;
  secret_stashes?: SecretStashData[];
  zones?: ZoneData[];
  props?: PlacedPropData[];
  clear_condition?: ClearConditionKind;
  keys?: Point2D[];
  p_switches?: PSwitchData[];
  tracks?: TrackRailData[];
  wires?: SignalWireData[];
  sensors?: SensorZoneData[];
  atmosphere?: LevelAtmosphereOverrides;
}

export interface PlayerInput {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  jump: boolean;
  run: boolean;
}

export interface GameSettings {
  quality: QualityTier;
  lightingPreset: LightingPreset;
  lightingOverride?: boolean;
  gtao: boolean;
  dof: boolean;
  bloom: boolean;
  timer: boolean;
  reducedShake: boolean;
}

export interface StageRecord {
  bestTime?: number;
  bestScore?: number;
  allCoins?: boolean;
  noDamage?: boolean;
  underPar?: boolean;
  cleared?: boolean;
  bestRank?: 'S' | 'A' | 'B' | 'C';
  wonderCoins?: number;
  hasWonderSeed?: boolean;
}
