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
  | 'frostbite_glacier';

export type FluidKind = 'water' | 'lava' | 'cloud_sea' | 'ice_chasm';

export type SurfaceMaterialId =
  | 'grass'
  | 'wood'
  | 'leaf'
  | 'stone'
  | 'brick'
  | 'cloud'
  | 'ice'
  | 'snow'
  | 'lava_crust';

export type AmbientMoteKind =
  | 'meadow_butterfly'
  | 'canopy_spore'
  | 'volcanic_ember'
  | 'sky_wind_wisp'
  | 'dungeon_ash'
  | 'glacier_snow';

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
    trimKind: 'moss' | 'bark' | 'basalt' | 'limestone' | 'iron' | 'ice';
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
    bgmStems: readonly [string, string, string];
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
];

export const VALID_FLUID_KINDS: readonly FluidKind[] = [
  'water',
  'lava',
  'cloud_sea',
  'ice_chasm',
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
    worldNumber: 1,
    label: 'Canopy Glade',
    shortLabel: 'Canopy',
    description: 'Sun-dappled forest overstory, scalloped leaf-scale turf, braided bark pillars & pollen shafts.',
    implemented: false,
    defaultLighting: 'sunny',
    defaultFluid: 'water',
    defaultGroundSurface: 'leaf',
    strata: {
      humus: '#463222',
      clay: '#9E734E',
      loam: '#B89462',
      umber: '#594430',
      mossTint: '#5BB842',
      mossStrength: 0.44,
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
      mistNear: '#CBEBD0',
      mistFar: '#9BC8A6',
      sunShaft: '#FFE89A',
      sunShaftOpacity: 0.14,
      petalTint: '#E6FFB8',
      moteKind: 'canopy_spore',
      moteColors: [0xffe89a, 0xc8ff7a, 0xfff5cc, 0x7de882],
    },
    audio: {
      bgmStems: ['bgm_rhythm_bass', 'bgm_melody_flute', 'bgm_sparkle_perc'],
      ambienceStem: 'amb_meadow_breeze',
      defaultStepSurface: 'leaf',
    },
  },
  magma_basalt: {
    id: 'magma_basalt',
    worldNumber: 2,
    label: 'Magma Basalt Depths',
    shortLabel: 'Volcanic',
    description: 'Chiseled dark basalt with magma veins, molten lava rivers, dry vines & forged iron traps.',
    implemented: false,
    defaultLighting: 'alpenglow_sunset',
    defaultFluid: 'lava',
    defaultGroundSurface: 'lava_crust',
    strata: {
      humus: '#7E3F29',
      clay: '#4A4A54',
      loam: '#34343C',
      umber: '#24222A',
      seamGlowColor: '#FF6B14',
      seamGlowStrength: 0.92,
    },
    turfTint: '#8B4930',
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
      sunShaftOpacity: 0.08,
      petalTint: '#FF9440',
      moteKind: 'volcanic_ember',
      moteColors: [0xff8833, 0xffc825, 0xff4e18, 0x886458],
    },
    audio: {
      bgmStems: ['bgm_rhythm_bass', 'bgm_melody_flute', 'bgm_sparkle_perc'],
      ambienceStem: 'amb_meadow_breeze',
      defaultStepSurface: 'lava_crust',
    },
  },
  cloudspire_skyway: {
    id: 'cloudspire_skyway',
    worldNumber: 3,
    label: 'Cloudspire Skyway',
    shortLabel: 'Skyway',
    description: 'Pillowy cloud ledges, emerald-on-limestone sky islands, cumulus abyss & radiant wind currents.',
    implemented: false,
    defaultLighting: 'sunny',
    defaultFluid: 'cloud_sea',
    defaultGroundSurface: 'cloud',
    strata: {
      humus: '#5A6470',
      clay: '#9AA6B4',
      loam: '#C0CAD6',
      umber: '#687382',
    },
    turfTint: '#F6F2EA',
    foliageSssTint: '#FFF9E2',
    bottomBounceColor: '#98D8FA',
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
      deep: '#A7C8DE',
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
      bgmStems: ['bgm_rhythm_bass', 'bgm_melody_flute', 'bgm_sparkle_perc'],
      ambienceStem: 'amb_meadow_breeze',
      defaultStepSurface: 'cloud',
    },
  },
  obsidian_keep: {
    id: 'obsidian_keep',
    worldNumber: 4,
    label: 'Obsidian Keep',
    shortLabel: 'Keep',
    description: 'Indigo-navy vaulted fortress masonry, silver-slate ledges, lava moats & steel-crimson traps.',
    implemented: false,
    defaultLighting: 'twilight_dusk',
    defaultFluid: 'lava',
    defaultGroundSurface: 'brick',
    strata: {
      humus: '#242942',
      clay: '#434E70',
      loam: '#5B678A',
      umber: '#1B1E34',
      seamGlowColor: '#5C74B8',
      seamGlowStrength: 0.25,
    },
    turfTint: '#A8B4C6',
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
      mistNear: '#3B4270',
      mistFar: '#242848',
      sunShaft: '#94A8E0',
      sunShaftOpacity: 0.08,
      petalTint: '#FFC870',
      moteKind: 'dungeon_ash',
      moteColors: [0xffa438, 0xffd07a, 0x7c8cc8, 0xff6b35],
    },
    audio: {
      bgmStems: ['bgm_rhythm_bass', 'bgm_melody_flute', 'bgm_sparkle_perc'],
      ambienceStem: 'amb_meadow_breeze',
      defaultStepSurface: 'brick',
    },
  },
  frostbite_glacier: {
    id: 'frostbite_glacier',
    worldNumber: 5,
    label: 'Frostbite Glacier',
    shortLabel: 'Glacier',
    description: 'Frosted crystalline peaks, slick glacier ice, packed snowdrifts & aurora mirror lakes.',
    implemented: false,
    defaultLighting: 'misty_dawn',
    defaultFluid: 'ice_chasm',
    defaultGroundSurface: 'ice',
    strata: {
      humus: '#466886',
      clay: '#8BB8D8',
      loam: '#CFE8F8',
      umber: '#2E4C6A',
      seamGlowColor: '#66E8FF',
      seamGlowStrength: 0.48,
    },
    turfTint: '#EAF6FF',
    foliageSssTint: '#7CEEFF',
    bottomBounceColor: '#7CEEFF',
    accentSwatch: '#7CEEFF',
    hazardBed: {
      slabColor: 0x7fa4c2,
      pebbleColors: [0xcfe8f8, 0x5c80a2],
      accentTrimColor: 0x8ae8ff,
      trimKind: 'ice',
      bounceColor: '#7CEEFF',
    },
    fluidVisuals: {
      shallow: '#66D8F2',
      deep: '#12466E',
      foam: '#F2FCFF',
      bankPrimary: '#B8DAF0',
      bankSecondary: '#7BA8C8',
      bankShore: '#FFFFFF',
      haze: '#B2DAF4',
      emissiveStrength: 0.14,
    },
    atmosphere: {
      mistNear: '#D4EEFF',
      mistFar: '#9FC8EB',
      sunShaft: '#D8F6FF',
      sunShaftOpacity: 0.12,
      petalTint: '#F4FCFF',
      moteKind: 'glacier_snow',
      moteColors: [0xffffff, 0xd8f4ff, 0x9ce8ff, 0xe8f6ff],
    },
    audio: {
      bgmStems: ['bgm_rhythm_bass', 'bgm_melody_flute', 'bgm_sparkle_perc'],
      ambienceStem: 'amb_meadow_breeze',
      defaultStepSurface: 'ice',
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

export function getSurfacePhysics(id?: SurfaceMaterialId | string | null): SurfacePhysicsSpec {
  const key = isValidSurfaceMaterial(id) ? id : 'grass';
  return SURFACE_PHYSICS[key];
}
