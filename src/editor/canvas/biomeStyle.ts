/**
 * Pure biome- & fluid-aware visual palette resolver for the Studio 2D Blueprint Canvas.
 */
import type { BiomeId, FluidKind } from '../../themes/registry';

export interface BlueprintBiomeVisualStyle {
  bodyStops: [string, string, string];
  capFill: string;
  capHi: string;
  capEdge: string;
  seamStroke: string;
  borderStroke: string;
  pebbleFill: string;
  fluidStops: [string, string, string, string];
  streakStroke: string;
  crestFill: string;
  badgeBg: string;
  badgeText: string;
}

const BLUEPRINT_TERRAIN_BY_BIOME: Record<
  BiomeId,
  Pick<
    BlueprintBiomeVisualStyle,
    'bodyStops' | 'capFill' | 'capHi' | 'capEdge' | 'seamStroke' | 'borderStroke' | 'pebbleFill'
  >
> = {
  sunpetal_meadow: {
    bodyStops: ['#B8663B', '#964B26', '#683016'],
    capFill: '#48AC38',
    capHi: '#7CE65C',
    capEdge: '#256B1C',
    seamStroke: 'rgba(90, 38, 12, 0.25)',
    borderStroke: '#5E2C12',
    pebbleFill: 'rgba(220, 150, 96, 0.25)',
  },
  canopy_glade: {
    bodyStops: ['#9E5228', '#7B3A1A', '#4E220D'],
    capFill: '#389634',
    capHi: '#6CE052',
    capEdge: '#1C5A1A',
    seamStroke: 'rgba(68, 28, 10, 0.28)',
    borderStroke: '#441E0A',
    pebbleFill: 'rgba(196, 134, 86, 0.24)',
  },
  magma_basalt: {
    bodyStops: ['#5B3836', '#40262A', '#2A191E'],
    capFill: '#4E434D',
    capHi: '#7B6770',
    capEdge: '#2A2026',
    seamStroke: 'rgba(255, 118, 42, 0.24)',
    borderStroke: '#28181A',
    pebbleFill: 'rgba(255, 140, 56, 0.28)',
  },
  cloudspire_skyway: {
    bodyStops: ['#8E9BB0', '#6D7A90', '#505C70'],
    capFill: '#46B03C',
    capHi: '#7CE862',
    capEdge: '#266A1E',
    seamStroke: 'rgba(64, 78, 98, 0.28)',
    borderStroke: '#3E4A5C',
    pebbleFill: 'rgba(226, 236, 248, 0.28)',
  },
  obsidian_keep: {
    bodyStops: ['#484E70', '#333856', '#22253C'],
    capFill: '#8C94B4',
    capHi: '#BAC2DF',
    capEdge: '#4C5272',
    seamStroke: 'rgba(24, 26, 48, 0.42)',
    borderStroke: '#20243C',
    pebbleFill: 'rgba(164, 178, 218, 0.22)',
  },
  frostbite_glacier: {
    bodyStops: ['#4BAAC8', '#2D7FA4', '#1B5478'],
    capFill: '#E4F4FF',
    capHi: '#FFFFFF',
    capEdge: '#8CC2DF',
    seamStroke: 'rgba(22, 82, 118, 0.28)',
    borderStroke: '#215B7E',
    pebbleFill: 'rgba(218, 244, 255, 0.30)',
  },
  starlight_whimsy: {
    bodyStops: ['#302874', '#221B58', '#16103C'],
    capFill: '#C8B2F6',
    capHi: '#EAE0FF',
    capEdge: '#7E66BE',
    seamStroke: 'rgba(255, 224, 132, 0.22)',
    borderStroke: '#24184E',
    pebbleFill: 'rgba(255, 222, 128, 0.32)',
  },
};

const BLUEPRINT_TERRAIN_BY_MATERIAL: Record<
  string,
  Pick<
    BlueprintBiomeVisualStyle,
    'bodyStops' | 'capFill' | 'capHi' | 'capEdge' | 'seamStroke' | 'borderStroke' | 'pebbleFill'
  >
> = {
  grass: BLUEPRINT_TERRAIN_BY_BIOME.sunpetal_meadow,
  leaf: BLUEPRINT_TERRAIN_BY_BIOME.canopy_glade,
  lava_crust: BLUEPRINT_TERRAIN_BY_BIOME.magma_basalt,
  brick: BLUEPRINT_TERRAIN_BY_BIOME.obsidian_keep,
  snow: BLUEPRINT_TERRAIN_BY_BIOME.frostbite_glacier,
  starlight: BLUEPRINT_TERRAIN_BY_BIOME.starlight_whimsy,
  ice: {
    bodyStops: ['#68CEF0', '#3AA2CF', '#24729E'],
    capFill: '#D4F6FF',
    capHi: '#FFFFFF',
    capEdge: '#5DBEE2',
    seamStroke: 'rgba(24, 96, 132, 0.28)',
    borderStroke: '#1D628A',
    pebbleFill: 'rgba(232, 250, 255, 0.34)',
  },
  cloud: {
    bodyStops: ['#F4FAFF', '#DCEBF8', '#B8D0E8'],
    capFill: '#FFFFFF',
    capHi: '#FFFFFF',
    capEdge: '#9CB8D4',
    seamStroke: 'rgba(130, 160, 192, 0.26)',
    borderStroke: '#7B98B8',
    pebbleFill: 'rgba(255, 255, 255, 0.40)',
  },
};

const BLUEPRINT_FLUID_BY_KIND: Record<
  FluidKind,
  Pick<
    BlueprintBiomeVisualStyle,
    'fluidStops' | 'streakStroke' | 'crestFill' | 'badgeBg' | 'badgeText'
  >
> = {
  water: {
    fluidStops: ['#5BE7FF', '#25B6F2', '#1270C4', 'rgba(18, 112, 196, 0.12)'],
    streakStroke: 'rgba(228, 252, 255, 0.62)',
    crestFill: '#E6FCFF',
    badgeBg: 'rgba(10, 26, 48, 0.72)',
    badgeText: '#7CEEFF',
  },
  lava: {
    fluidStops: ['#FFE668', '#FF7E1C', '#C82812', 'rgba(148, 26, 10, 0.18)'],
    streakStroke: 'rgba(255, 240, 168, 0.68)',
    crestFill: '#FFF0A8',
    badgeBg: 'rgba(52, 14, 8, 0.82)',
    badgeText: '#FFB44A',
  },
  cloud_sea: {
    fluidStops: ['#FFFFFF', '#D8EEFF', '#A8CCE8', 'rgba(168, 204, 232, 0.16)'],
    streakStroke: 'rgba(255, 255, 255, 0.72)',
    crestFill: '#FFFFFF',
    badgeBg: 'rgba(38, 60, 92, 0.72)',
    badgeText: '#E4F4FF',
  },
  ice_chasm: {
    fluidStops: ['#B8F8FF', '#52D4F4', '#1E82B8', 'rgba(22, 102, 152, 0.14)'],
    streakStroke: 'rgba(232, 252, 255, 0.72)',
    crestFill: '#F2FCFF',
    badgeBg: 'rgba(12, 42, 68, 0.78)',
    badgeText: '#A8F6FF',
  },
  starlight_nebula: {
    fluidStops: ['#FFE694', '#C87CF8', '#5C46D8', 'rgba(64, 38, 164, 0.18)'],
    streakStroke: 'rgba(255, 238, 168, 0.66)',
    crestFill: '#FFF0C4',
    badgeBg: 'rgba(30, 18, 64, 0.78)',
    badgeText: '#F0C4FF',
  },
};

/** Pure biome/fluid visual palette lookup for the Studio 2D Blueprint Canvas. */
export function get2DBiomeVisualStyle(
  biomeId: BiomeId,
  fluidKind: FluidKind,
  materialOverride?: string | null,
): BlueprintBiomeVisualStyle {
  const matKey = typeof materialOverride === 'string' ? materialOverride.trim().toLowerCase() : '';
  const terrain =
    (matKey && BLUEPRINT_TERRAIN_BY_MATERIAL[matKey]) ||
    BLUEPRINT_TERRAIN_BY_BIOME[biomeId] ||
    BLUEPRINT_TERRAIN_BY_BIOME.sunpetal_meadow;
  const fluid = BLUEPRINT_FLUID_BY_KIND[fluidKind] || BLUEPRINT_FLUID_BY_KIND.water;
  return {
    ...terrain,
    ...fluid,
  };
}
