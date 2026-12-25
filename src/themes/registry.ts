/**
 * Data-Driven Multi-World Biome Theme & Surface Physics Registry
 * for Super Mango Whimsy.
 *
 * Centralizes all shader strata palettes, fluid/abyss visuals, hazard bed trims,
 * atmospheric mist & ambient motes, surface physics modifiers, and lazy audio packs
 * behind ZERO extra WebGLPrograms (`clay-diorama-v1` + `waterShader` mode uniforms).
 */
import type { LightingPreset } from '../level/types';

export type BiomeId =
  | 'sunpetal_meadow'
  | 'canopy_glade'
  | 'magma_basalt'
  | 'cloudspire_skyway'
  | 'obsidian_keep'
  | 'frostbite_glacier'
  | 'starlight_whimsy';

export type FluidKind = 'water' | 'lava' | 'cloud_sea' | 'ice_chasm' | 'starlight_nebula';

export type SurfaceMaterialId =
  | 'grass'
  | 'wood'
  | 'leaf'
  | 'stone'
  | 'brick'
  | 'cloud'
  | 'ice'
  | 'snow'
  | 'lava_crust'
  | 'starlight';

export type AmbientMoteKind =
  | 'meadow_butterfly'
  | 'canopy_spore'
  | 'volcanic_ember'
  | 'sky_wind_wisp'
  | 'dungeon_ash'
  | 'glacier_snow'
  | 'whimsy_starlight';

export interface StrataPaletteSpec {
  humus: string;
  clay: string;
  loam: string;
  umber: string;
  mossTint?: string;
  mossStrength?: number;
  seamGlowColor?: string;
  seamGlowStrength?: number;
}

export interface SurfacePhysicsSpec {
  id: SurfaceMaterialId;
  label: string;
  frictionMul: number;
  accelMul: number;
  counterAccelMul: number;
  bounceRestitution: number;
  stepAudio: string;
  landAudio: string;
  dustPalette: readonly number[];
}

export interface BiomeThemeSpec {
  id: BiomeId;
  worldNumber: number;
  label: string;
  shortLabel: string;
  description: string;
  implemented: boolean;
  defaultLighting: LightingPreset;
  defaultFluid: FluidKind;
  defaultGroundSurface: SurfaceMaterialId;
  strata: StrataPaletteSpec;
  turfTint: string;
  foliageSssTint: string;
  bottomBounceColor: string;
  accentSwatch: string;
  hazardBed: {
    slabColor: number;
    pebbleColors: [number, number];
    accentTrimColor: number;
    trimKind: 'moss' | 'bark' | 'basalt' | 'limestone' | 'iron' | 'ice' | 'whimsy';
    bounceColor: string;
  };
  fluidVisuals: {
    shallow: string;
    deep: string;
    foam: string;
    bankPrimary: string;
    bankSecondary: string;
    bankShore: string;
    haze: string;
    emissiveStrength: number;
  };
  atmosphere: {
    mistNear: string;
    mistFar: string;
    sunShaft: string;
    sunShaftOpacity: number;
    petalTint: string;
    moteKind: AmbientMoteKind;
    moteColors: readonly number[];
  };
  audio: {
    bgmStems: readonly string[];
    ambienceStem: string;
    defaultStepSurface: SurfaceMaterialId;
  };
}

export const VALID_BIOME_IDS: readonly BiomeId[] = [
  'sunpetal_meadow',
  'canopy_glade',
  'magma_basalt',
  'cloudspire_skyway',
  'obsidian_keep',
  'frostbite_glacier',
  'starlight_whimsy',
];

export const VALID_FLUID_KINDS: readonly FluidKind[] = [
  'water',
  'lava',
  'cloud_sea',
  'ice_chasm',
  'starlight_nebula',
];

export const VALID_SURFACE_MATERIALS: readonly SurfaceMaterialId[] = [
  'grass',
  'wood',
  'leaf',
  'stone',
  'brick',
  'cloud',
  'ice',
  'snow',
  'lava_crust',
  'starlight',
];

/**
 * Per-surface physics, audio, and dust parameters.
 * `grass` and `wood` keep exact 1.0 multipliers so World 1 physics remain bit-for-bit identical.
 */
export const SURFACE_PHYSICS: Record<SurfaceMaterialId, SurfacePhysicsSpec> = {
  grass: {
    id: 'grass',
    label: 'Meadow Turf',
    frictionMul: 1.0,
    accelMul: 1.0,
    counterAccelMul: 1.0,
    bounceRestitution: 0.0,
    stepAudio: 'mango_step_grass',
    landAudio: 'mango_land_grass',
    dustPalette: [0xfff7e6, 0xf2ebd2, 0xe8f5d4, 0xf6e2c2],
  },
  wood: {
    id: 'wood',
    label: 'Carved Wood',
    frictionMul: 1.0,
    accelMul: 1.0,
    counterAccelMul: 1.0,
    bounceRestitution: 0.0,
    stepAudio: 'mango_step_wood',
    landAudio: 'mango_land_wood',
    dustPalette: [0xc27e46, 0xa86534, 0xd8995a],
  },
  leaf: {
    id: 'leaf',
    label: 'Canopy Leaf',
    frictionMul: 0.96,
    accelMul: 1.0,
    counterAccelMul: 1.0,
    bounceRestitution: 0.0,
    stepAudio: 'mango_step_grass',
    landAudio: 'mango_land_grass',
    dustPalette: [0x99e65f, 0x5ac54f, 0x3f8f3b, 0xffe89a],
  },
  stone: {
    id: 'stone',
    label: 'Chiseled Stone',
    frictionMul: 1.04,
    accelMul: 1.02,
    counterAccelMul: 1.05,
    bounceRestitution: 0.0,
    stepAudio: 'mango_step_wood',
    landAudio: 'mango_land_wood',
    dustPalette: [0x98a2b2, 0x76808b, 0xc2cad6],
  },
  brick: {
    id: 'brick',
    label: 'Fortress Brick',
    frictionMul: 1.05,
    accelMul: 1.02,
    counterAccelMul: 1.06,
    bounceRestitution: 0.0,
    stepAudio: 'mango_step_wood',
    landAudio: 'mango_land_wood',
    dustPalette: [0x6e7b9e, 0x434e70, 0xa8b4c6],
  },
  cloud: {
    id: 'cloud',
    label: 'Cushion Cloud',
    frictionMul: 0.88,
    accelMul: 0.96,
    counterAccelMul: 0.92,
    bounceRestitution: 0.24,
    stepAudio: 'mango_step_grass',
    landAudio: 'mango_land_grass',
    dustPalette: [0xffffff, 0xe8f4ff, 0xf6f2ea],
  },
  ice: {
    id: 'ice',
    label: 'Glacier Ice',
    frictionMul: 0.22,
    accelMul: 0.42,
    counterAccelMul: 0.28,
    bounceRestitution: 0.0,
    stepAudio: 'mango_step_wood',
    landAudio: 'mango_land_wood',
    dustPalette: [0xdcf6ff, 0x8ad8ff, 0xffffff],
  },
  snow: {
    id: 'snow',
    label: 'Packed Snow',
    frictionMul: 0.84,
    accelMul: 0.92,
    counterAccelMul: 0.88,
    bounceRestitution: 0.0,
    stepAudio: 'mango_step_grass',
    landAudio: 'mango_land_grass',
    dustPalette: [0xffffff, 0xe4f0fc, 0xc6dff5],
  },
  lava_crust: {
    id: 'lava_crust',
    label: 'Scorched Basalt',
    frictionMul: 1.02,
    accelMul: 1.0,
    counterAccelMul: 1.02,
    bounceRestitution: 0.0,
    stepAudio: 'mango_step_wood',
    landAudio: 'mango_land_wood',
    dustPalette: [0x544a4c, 0x8b4930, 0xff8833],
  },
  starlight: {
    id: 'starlight',
    label: 'Velvet Starlight',
    frictionMul: 0.92,
    accelMul: 1.12,
    counterAccelMul: 1.08,
    bounceRestitution: 0.28,
    stepAudio: 'mango_step_grass',
    landAudio: 'mango_land_grass',
    dustPalette: [0xffe066, 0xff7be5, 0x76f4ff, 0xf6e8ff],
  },
};

export const BIOME_THEMES: Record<BiomeId, BiomeThemeSpec> = {
  sunpetal_meadow: {
    id: 'sunpetal_meadow',
    worldNumber: 1,
    label: 'Sunpetal Meadow',
    shortLabel: 'Meadow',
    description: 'Sunlit alpine clay meadows, stratified terracotta cliffs, crystal waterfalls & cedar mills.',
    implemented: true,
    defaultLighting: 'sunny',
    defaultFluid: 'water',
    defaultGroundSurface: 'grass',
    strata: {
      humus: '#8A614C',
      clay: '#FFDDC0',
      loam: '#FFFBDC',
      umber: '#C79175',
    },
    turfTint: '#FFFFFF',
    foliageSssTint: '#C7F552',
    bottomBounceColor: '#74CE52',
    accentSwatch: '#5AC54F',
    hazardBed: {
      slabColor: 0x76808b,
      pebbleColors: [0x89949e, 0x6d7884],
      accentTrimColor: 0x58b842,
      trimKind: 'moss',
      bounceColor: '#74CE52',
    },
    fluidVisuals: {
      shallow: '#22BAE8',
      deep: '#0C65A0',
      foam: '#EFFBFF',
      bankPrimary: '#57B03A',
      bankSecondary: '#3B8B38',
      bankShore: '#7C848E',
      haze: '#ACD8F8',
      emissiveStrength: 0.0,
    },
    atmosphere: {
      mistNear: '#C2EBFF',
      mistFar: '#B2E2FF',
      sunShaft: '#FFF4CE',
      sunShaftOpacity: 0.105,
      petalTint: '#FFF3F8',
      moteKind: 'meadow_butterfly',
      moteColors: [0xfff6d2, 0xffd07a, 0xa8e6ff, 0xffb8e0],
    },
    audio: {
      bgmStems: ['bgm_rhythm_bass', 'bgm_melody_flute', 'bgm_sparkle_perc'],
      ambienceStem: 'amb_meadow_breeze',
      defaultStepSurface: 'grass',
    },
  },
  canopy_glade: {
    id: 'canopy_glade',
    worldNumber: 2,
    label: 'Canopy Glade',
    shortLabel: 'Canopy',
    description: 'Sun-dappled forest overstory, scalloped leaf-scale turf, braided bark pillars & pollen shafts.',
    implemented: true,
    defaultLighting: 'sunny',
    defaultFluid: 'water',
    defaultGroundSurface: 'leaf',
    strata: {
      humus: '#583824',
      clay: '#C87E4A',
      loam: '#F6D69C',
      umber: '#6B4730',
      mossTint: '#54B438',
      mossStrength: 0.46,
    },
    turfTint: '#96E65C',
    foliageSssTint: '#FFE89A',
    bottomBounceColor: '#5BB842',
    accentSwatch: '#33984B',
    hazardBed: {
      slabColor: 0x7a4c2c,
      pebbleColors: [0x8b5a34, 0x5d3920],
      accentTrimColor: 0x5ac54f,
      trimKind: 'bark',
      bounceColor: '#5BB842',
    },
    fluidVisuals: {
      shallow: '#1CB2A4',
      deep: '#0C5254',
      foam: '#E6FFF8',
      bankPrimary: '#3F8E3C',
      bankSecondary: '#276430',
      bankShore: '#6E5A48',
      haze: '#9DD6B0',
      emissiveStrength: 0.0,
    },
    atmosphere: {
      mistNear: '#DCF2CC',
      mistFar: '#B8DDA8',
      sunShaft: '#FFF0A4',
      sunShaftOpacity: 0.115,
      petalTint: '#E6FFB8',
      moteKind: 'canopy_spore',
      moteColors: [0xffe89a, 0xc8ff7a, 0xfff5cc, 0x7de882],
    },
    audio: {
      bgmStems: ['bgm_canopy_glade'],
      ambienceStem: 'amb_canopy_rustle',
      defaultStepSurface: 'leaf',
    },
  },
  magma_basalt: {
    id: 'magma_basalt',
    worldNumber: 3,
    label: 'Magma Basalt Depths',
    shortLabel: 'Volcanic',
    description: 'Chiseled dark basalt with magma veins, molten lava rivers, dry vines & forged iron traps.',
    implemented: true,
    defaultLighting: 'alpenglow_sunset',
    defaultFluid: 'lava',
    defaultGroundSurface: 'lava_crust',
    strata: {
      humus: '#BA5C36',
      clay: '#7E8496',
      loam: '#D47240',
      umber: '#4E5262',
      seamGlowColor: '#FF6A10',
      seamGlowStrength: 0.92,
    },
    turfTint: '#A6AFC6',
    foliageSssTint: '#FFC825',
    bottomBounceColor: '#FF6B14',
    accentSwatch: '#FF6B14',
    hazardBed: {
      slabColor: 0x464a54,
      pebbleColors: [0x544a4c, 0x2e2c34],
      accentTrimColor: 0x8b4930,
      trimKind: 'basalt',
      bounceColor: '#FF7D2E',
    },
    fluidVisuals: {
      shallow: '#FF9420',
      deep: '#B81D18',
      foam: '#FFE566',
      bankPrimary: '#4A4248',
      bankSecondary: '#2C282E',
      bankShore: '#7E3F29',
      haze: '#E88B44',
      emissiveStrength: 0.85,
    },
    atmosphere: {
      mistNear: '#E88B44',
      mistFar: '#A64B2A',
      sunShaft: '#FFC870',
      sunShaftOpacity: 0.085,
      petalTint: '#FF9440',
      moteKind: 'volcanic_ember',
      moteColors: [0xff8833, 0xffc825, 0xff4e18, 0x886458],
    },
    audio: {
      bgmStems: ['bgm_volcanic_forge'],
      ambienceStem: 'amb_volcanic_lava',
      defaultStepSurface: 'lava_crust',
    },
  },
  cloudspire_skyway: {
    id: 'cloudspire_skyway',
    worldNumber: 4,
    label: 'Cloudspire Skyway',
    shortLabel: 'Skyway',
    description: 'Pillowy cloud ledges, emerald-on-limestone sky islands, cumulus abyss & radiant wind currents.',
    implemented: true,
    defaultLighting: 'sunny',
    defaultFluid: 'cloud_sea',
    defaultGroundSurface: 'cloud',
    strata: {
      humus: '#6A7686',
      clay: '#A4B0BE',
      loam: '#CBD5E0',
      umber: '#546070',
    },
    turfTint: '#B4F884',
    foliageSssTint: '#E6FFA8',
    bottomBounceColor: '#A8DCFA',
    accentSwatch: '#63C2FA',
    hazardBed: {
      slabColor: 0x9aa6b4,
      pebbleColors: [0xc0cad6, 0x7e8a98],
      accentTrimColor: 0x6ac458,
      trimKind: 'limestone',
      bounceColor: '#BEEFFF',
    },
    fluidVisuals: {
      shallow: '#F7FAFC',
      deep: '#88BADB',
      foam: '#FFFFFF',
      bankPrimary: '#DCECF7',
      bankSecondary: '#B2D2E8',
      bankShore: '#FFFFFF',
      haze: '#98D6FA',
      emissiveStrength: 0.08,
    },
    atmosphere: {
      mistNear: '#E4F6FF',
      mistFar: '#94D4FA',
      sunShaft: '#FFF9E2',
      sunShaftOpacity: 0.14,
      petalTint: '#FFFFFF',
      moteKind: 'sky_wind_wisp',
      moteColors: [0xffffff, 0xbeefff, 0xfff9e2, 0xc8ebff],
    },
    audio: {
      bgmStems: ['bgm_cloudspire_skyway'],
      ambienceStem: 'amb_cloudspire_winds',
      defaultStepSurface: 'cloud',
    },
  },
  obsidian_keep: {
    id: 'obsidian_keep',
    worldNumber: 5,
    label: 'Obsidian Keep',
    shortLabel: 'Keep',
    description: 'Indigo-navy vaulted fortress masonry, silver-slate ledges, lava moats & steel-crimson traps.',
    implemented: true,
    defaultLighting: 'twilight_dusk',
    defaultFluid: 'lava',
    defaultGroundSurface: 'brick',
    strata: {
      humus: '#9EB0CC',
      clay: '#DCE6F6',
      loam: '#EEF4FF',
      umber: '#B4C4DF',
      seamGlowColor: '#6D88C4',
      seamGlowStrength: 0.12,
    },
    turfTint: '#B4BED2',
    foliageSssTint: '#FFA438',
    bottomBounceColor: '#FF8C1E',
    accentSwatch: '#6D76B8',
    hazardBed: {
      slabColor: 0x434e70,
      pebbleColors: [0x92a1b9, 0x2a2f4e],
      accentTrimColor: 0xd6333f,
      trimKind: 'iron',
      bounceColor: '#FF8C1E',
    },
    fluidVisuals: {
      shallow: '#FF8C1E',
      deep: '#A81C18',
      foam: '#FFE060',
      bankPrimary: '#2A2F52',
      bankSecondary: '#1B1E34',
      bankShore: '#434E70',
      haze: '#2A2F52',
      emissiveStrength: 0.88,
    },
    atmosphere: {
      mistNear: '#2E3A5E',
      mistFar: '#1E2744',
      sunShaft: '#94A8E0',
      sunShaftOpacity: 0.08,
      petalTint: '#FFC870',
      moteKind: 'dungeon_ash',
      moteColors: [0xffa438, 0xffd07a, 0x7c8cc8, 0xff6b35],
    },
    audio: {
      bgmStems: ['bgm_obsidian_keep'],
      ambienceStem: 'amb_obsidian_echo',
      defaultStepSurface: 'brick',
    },
  },
  frostbite_glacier: {
    id: 'frostbite_glacier',
    worldNumber: 6,
    label: 'Frostbite Glacier',
    shortLabel: 'Glacier',
    description: 'Frosted crystalline peaks, slick glacier ice, packed snowdrifts & aurora mirror lakes.',
    implemented: true,
    defaultLighting: 'sunny',
    defaultFluid: 'ice_chasm',
    defaultGroundSurface: 'ice',
    strata: {
      humus: '#A0C4DF',
      clay: '#D2E9F8',
      loam: '#EEF8FF',
      umber: '#7B9EBC',
      seamGlowColor: '#5EE6FF',
      seamGlowStrength: 0.42,
    },
    turfTint: '#F2FAFF',
    foliageSssTint: '#8AEFFF',
    bottomBounceColor: '#6EE6FF',
    accentSwatch: '#66E0FF',
    hazardBed: {
      slabColor: 0x6ea8cc,
      pebbleColors: [0xd6f2ff, 0x4e7ea2],
      accentTrimColor: 0x76e8ff,
      trimKind: 'ice',
      bounceColor: '#78EAFF',
    },
    fluidVisuals: {
      shallow: '#6EE2F6',
      deep: '#1B5B86',
      foam: '#F4FCFF',
      bankPrimary: '#E2F2FC',
      bankSecondary: '#B5D6EC',
      bankShore: '#FFFFFF',
      haze: '#B8DCF4',
      emissiveStrength: 0.16,
    },
    atmosphere: {
      mistNear: '#CBE8FA',
      mistFar: '#9BC4E6',
      sunShaft: '#E4F8FF',
      sunShaftOpacity: 0.12,
      petalTint: '#F4FCFF',
      moteKind: 'glacier_snow',
      moteColors: [0xffffff, 0xe0f5ff, 0x9ce8ff, 0xccf4ff],
    },
    audio: {
      bgmStems: ['bgm_frostbite_glacier'],
      ambienceStem: 'amb_frostbite_wind',
      defaultStepSurface: 'ice',
    },
  },
  starlight_whimsy: {
    id: 'starlight_whimsy',
    worldNumber: 7,
    label: 'Starlight Whimsy',
    shortLabel: 'Whimsy',
    description: 'Quilted lavender velvet ridges, gold kintsugi amethyst cliffs, cosmic nebula rivers & armillary spires.',
    implemented: true,
    defaultLighting: 'twilight_dusk',
    defaultFluid: 'starlight_nebula',
    defaultGroundSurface: 'starlight',
    strata: {
      humus: '#9A84D8',
      clay: '#C8B0F8',
      loam: '#84D8FA',
      umber: '#705BB4',
      seamGlowColor: '#FFE27A',
      seamGlowStrength: 0.95,
    },
    turfTint: '#FFFFFF',
    foliageSssTint: '#FFE58A',
    bottomBounceColor: '#C878FF',
    accentSwatch: '#E879F9',
    hazardBed: {
      slabColor: 0x3e326e,
      pebbleColors: [0xa494e8, 0x261c4a],
      accentTrimColor: 0xf8ca4d,
      trimKind: 'whimsy',
      bounceColor: '#E88CFF',
    },
    fluidVisuals: {
      shallow: '#4AE6FF',
      deep: '#1D1446',
      foam: '#FFF0B8',
      bankPrimary: '#3D2B6A',
      bankSecondary: '#241944',
      bankShore: '#A494E8',
      haze: '#6F50A8',
      emissiveStrength: 0.72,
    },
    atmosphere: {
      mistNear: '#35266C',
      mistFar: '#201748',
      sunShaft: '#FFE8A4',
      sunShaftOpacity: 0.085,
      petalTint: '#FFD8F6',
      moteKind: 'whimsy_starlight',
      moteColors: [0xffe066, 0xff7be5, 0x76f4ff, 0xf6e8ff],
    },
    audio: {
      bgmStems: ['bgm_whimsy_dreamscape'],
      ambienceStem: 'amb_whimsy_chimes',
      defaultStepSurface: 'starlight',
    },
  },
};

export const STUDIO_BIOME_LIST: readonly BiomeThemeSpec[] = VALID_BIOME_IDS.map((id) => BIOME_THEMES[id]);

export function isValidBiomeId(value: unknown): value is BiomeId {
  return typeof value === 'string' && (VALID_BIOME_IDS as readonly string[]).includes(value);
}

export function isValidFluidKind(value: unknown): value is FluidKind {
  return typeof value === 'string' && (VALID_FLUID_KINDS as readonly string[]).includes(value);
}

export function isValidSurfaceMaterial(value: unknown): value is SurfaceMaterialId {
  return typeof value === 'string' && (VALID_SURFACE_MATERIALS as readonly string[]).includes(value);
}

export function resolveLevelBiomeId(level?: { biome?: BiomeId | string | null } | null): BiomeId {
  const raw = typeof level?.biome === 'string' ? level.biome.trim().toLowerCase() : '';
  return isValidBiomeId(raw) ? raw : 'sunpetal_meadow';
}

export function getBiomeTheme(id?: BiomeId | string | null): BiomeThemeSpec {
  const key = isValidBiomeId(id) ? id : 'sunpetal_meadow';
  return BIOME_THEMES[key];
}

export function resolveLevelFluidKind(
  level?: { biome?: BiomeId | string | null; fluid?: FluidKind | string | null } | null,
): FluidKind {
  const raw = typeof level?.fluid === 'string' ? level.fluid.trim().toLowerCase() : '';
  if (isValidFluidKind(raw)) return raw;
  return getBiomeTheme(resolveLevelBiomeId(level)).defaultFluid;
}

export interface BiomeAtmosphereDefaults {
  skyTop: string;
  skyHorizon: string;
  fogColor: string;
  strataHumus: string;
  strataClay: string;
  strataLoam: string;
  strataUmber: string;
  sunAngleDeg: number;
}

const LIGHTING_SKY_DEFAULTS: Record<LightingPreset, { skyTop: string; skyHorizon: string }> = {
  sunny: { skyTop: '#2576d6', skyHorizon: '#9bd2f8' },
  misty_dawn: { skyTop: '#36529a', skyHorizon: '#e8cce8' },
  golden_hour: { skyTop: '#1c3b78', skyHorizon: '#f28a52' },
  twilight_dusk: { skyTop: '#18205c', skyHorizon: '#de8698' },
  alpenglow_sunset: { skyTop: '#16164a', skyHorizon: '#f45d68' },
};

const BIOME_SKY_OVERRIDES: Partial<Record<BiomeId, { skyTop: string; skyHorizon: string }>> = {
  magma_basalt: { skyTop: '#2c1928', skyHorizon: '#c95624' },
  obsidian_keep: { skyTop: '#13163a', skyHorizon: '#534a7a' },
  frostbite_glacier: { skyTop: '#1a4e98', skyHorizon: '#cfeafb' },
  starlight_whimsy: { skyTop: '#070926', skyHorizon: '#35226a' },
};

function normHex6(raw: string | undefined, fallback: string): string {
  const s = String(raw || '').trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  if (/^#[0-9a-f]{3}$/.test(s)) {
    return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  }
  return fallback;
}

/** Resolve default lowercase `#rrggbb` atmosphere & strata picker seeds for a biome + lighting preset. */
export function getDefaultAtmospherePalette(
  biomeId: BiomeId | string | null | undefined,
  lightingPreset?: LightingPreset,
): BiomeAtmosphereDefaults {
  const theme = getBiomeTheme(biomeId);
  const presetKey: LightingPreset =
    lightingPreset && lightingPreset in LIGHTING_SKY_DEFAULTS
      ? lightingPreset
      : theme.defaultLighting;
  const baseSky = LIGHTING_SKY_DEFAULTS[presetKey];
  const sky = BIOME_SKY_OVERRIDES[theme.id] ?? baseSky;
  return {
    skyTop: normHex6(sky.skyTop, '#2576d6'),
    skyHorizon: normHex6(sky.skyHorizon, '#9bd2f8'),
    fogColor: normHex6(theme.atmosphere.mistFar, '#a8d5f0'),
    strataHumus: normHex6(theme.strata.humus, '#8a614c'),
    strataClay: normHex6(theme.strata.clay, '#ffddc0'),
    strataLoam: normHex6(theme.strata.loam, '#fffbdc'),
    strataUmber: normHex6(theme.strata.umber, '#c79175'),
    sunAngleDeg: 42,
  };
}

export function getSurfacePhysics(id?: SurfaceMaterialId | string | null): SurfacePhysicsSpec {
  const key = isValidSurfaceMaterial(id) ? id : 'grass';
  return SURFACE_PHYSICS[key];
}

export interface BiomeAssetManifest {
  usesMeadowLandmarks: boolean;
  usesMeadowFloraAtlas: boolean;
  usesFeltWool: boolean;
  usesWaterfallCascade: boolean;
  worldBaseModels: readonly string[];
}

const BIOME_WORLD_BASE_MODELS: Record<BiomeId, readonly string[]> = {
  sunpetal_meadow: [
    'waterfall_rocks',
    'meadow_bush',
    'flower_cluster',
    'tree_round_canopy',
    'hill_mound_striped',
    'stone_arch',
    'mountain_alpine',
    'pine_tree',
    'cloud_puff',
    'fg_fern_frond',
    'mushroom_tan',
    'mushroom_red',
    'grass_tuft',
    'pebble',
    'wooden_fence',
    'signpost',
    'waterwheel',
    'butterfly',
    'lilypad',
  ],
  canopy_glade: [
    'waterfall_rocks',
    'meadow_bush',
    'flower_cluster',
    'tree_round_canopy',
    'pine_tree',
    'fg_fern_frond',
    'mushroom_tan',
    'mushroom_red',
    'grass_tuft',
    'pebble',
    'wooden_fence',
    'signpost',
    'lilypad',
  ],
  magma_basalt: ['pebble', 'signpost'],
  cloudspire_skyway: ['flower_cluster', 'grass_tuft', 'meadow_bush', 'pebble', 'signpost'],
  obsidian_keep: ['pebble'],
  frostbite_glacier: ['pebble'],
  starlight_whimsy: ['pebble'],
};

/**
 * Per-biome asset manifest driving lazy texture, GLB, and procedural landmark
 * loading so non-Meadow worlds avoid fetching or allocating unused Meadow assets.
 */
export function getBiomeAssetManifest(biomeId: BiomeId | string | null | undefined): BiomeAssetManifest {
  const theme = getBiomeTheme(biomeId);
  const isMeadow = theme.id === 'sunpetal_meadow';
  return {
    usesMeadowLandmarks: isMeadow,
    usesMeadowFloraAtlas: isMeadow || theme.id === 'canopy_glade',
    usesFeltWool: isMeadow || theme.id === 'canopy_glade',
    usesWaterfallCascade: theme.defaultFluid === 'water',
    worldBaseModels: BIOME_WORLD_BASE_MODELS[theme.id] ?? BIOME_WORLD_BASE_MODELS.sunpetal_meadow,
  };
}
