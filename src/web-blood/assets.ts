export interface ModelAssetDef {
  key: string;
  url: string;
  animated: boolean;
}

export interface TextureAssetDef {
  key: string;
  url: string;
  srgb: boolean;
  flipY?: boolean;
  deriveHeight?: boolean;
  swizzleMaskToGltfMr?: boolean;
  swizzleGreyscaleRoughToGltfMr?: boolean;
  procedural?: 'clay_detail_normal' | 'felt_detail_normal';
}

// World 1 (Sunpetal Meadow) core assets only — zero leaked non-World-1 biome textures/models.
export const WORLD1_MODELS: readonly ModelAssetDef[] = [
  { key: 'mountain_alpine', url: './models/world/mountain_alpine.glb', animated: false },
  { key: 'hill_mound_striped', url: './models/world/hill_mound_striped.glb', animated: false },
  { key: 'cloud_puff', url: './models/world/cloud_puff.glb', animated: false },
  { key: 'pine_tree', url: './models/world/pine_tree.glb', animated: false },
  { key: 'tree_round_canopy', url: './models/world/tree_round_canopy.glb', animated: false },
  { key: 'meadow_bush', url: './models/world/meadow_bush.glb', animated: false },
  { key: 'flower_cluster', url: './models/world/flower_cluster.glb', animated: false },
  { key: 'grass_tuft', url: './models/world/grass_tuft.glb', animated: false },
  { key: 'mushroom_red', url: './models/world/mushroom_red.glb', animated: false },
  { key: 'mushroom_tan', url: './models/world/mushroom_tan.glb', animated: false },
  { key: 'pebble', url: './models/world/pebble.glb', animated: false },
  { key: 'stone_arch', url: './models/world/stone_arch.glb', animated: false },
  { key: 'waterfall_rocks', url: './models/world/waterfall_rocks.glb', animated: false },
  { key: 'waterwheel', url: './models/world/waterwheel.glb', animated: false },
  { key: 'wooden_fence', url: './models/world/wooden_fence.glb', animated: false },
  { key: 'signpost', url: './models/world/signpost.glb', animated: false },
  { key: 'lilypad', url: './models/world/lilypad.glb', animated: false },
  { key: 'butterfly', url: './models/world/butterfly.glb', animated: false },
  { key: 'fg_fern_frond', url: './models/world/fg_fern_frond.glb', animated: false },
  { key: 'bouncepad', url: './models/world/bouncepad.glb', animated: false },
  { key: 'bridge_plank', url: './models/world/bridge_plank.glb', animated: false },
  { key: 'bridge_post', url: './models/world/bridge_post.glb', animated: false },
  { key: 'bridge_anchor_bracket', url: './models/world/bridge_anchor_bracket.glb', animated: false },
  { key: 'float_platform', url: './models/world/float_platform.glb', animated: false },
  { key: 'checkpoint_flag', url: './models/world/checkpoint_flag.glb', animated: false },
  { key: 'vine_segment', url: './models/world/vine_segment.glb', animated: false },
  { key: 'coin', url: './models/characters/coin.glb', animated: false },
  { key: 'star', url: './models/characters/star.glb', animated: false },
  { key: 'last_star', url: './models/characters/last_star.glb', animated: false },
  { key: 'wonder_coin', url: './models/characters/wonder_coin.glb', animated: false },
  { key: 'wonder_bud', url: './models/characters/wonder_bud.glb', animated: false },
  { key: 'wonder_flower', url: './models/characters/wonder_flower.glb', animated: false },
  { key: 'wonder_seed', url: './models/characters/wonder_seed.glb', animated: false },
  { key: 'mango', url: './models/characters/mango.glb', animated: true },
  { key: 'spider', url: './models/characters/spider.glb', animated: true },
  { key: 'fish', url: './models/characters/fish.glb', animated: true },
];

export const EXTRA_BIOME_MODELS: readonly ModelAssetDef[] = [
  { key: 'axe_trap', url: './models/world/axe_trap.glb', animated: false },
  { key: 'circular_saw', url: './models/world/circular_saw.glb', animated: false },
  { key: 'spike', url: './models/world/spike.glb', animated: false },
  { key: 'spike_block', url: './models/world/spike_block.glb', animated: false },
  { key: 'flame', url: './models/world/flame.glb', animated: false },
  { key: 'ladder_rail_post', url: './models/world/ladder_rail_post.glb', animated: false },
  { key: 'ladder_rung', url: './models/world/ladder_rung.glb', animated: false },
  { key: 'rope_segment', url: './models/world/rope_segment.glb', animated: false },
  { key: 'bird', url: './models/characters/bird.glb', animated: true },
  { key: 'faster_bird', url: './models/characters/faster_bird.glb', animated: true },
  { key: 'jumping_spider', url: './models/characters/jumping_spider.glb', animated: true },
  { key: 'faster_fish', url: './models/characters/faster_fish.glb', animated: true },
];

export const WORLD1_TEXTURES: readonly TextureAssetDef[] = [
  { key: 'grass_turf_albedo', url: './textures/grass_turf_albedo.webp', srgb: true },
  { key: 'grass_turf_normal', url: './textures/grass_turf_normal.webp', srgb: false },
  { key: 'organic_earth_albedo', url: './textures/organic_earth_albedo.webp', srgb: true },
  { key: 'organic_earth_normal', url: './textures/organic_earth_normal.webp', srgb: false },
  { key: 'organic_earth_height', url: './textures/organic_earth_albedo.webp', srgb: false, deriveHeight: true },
  { key: 'carved_wood_albedo', url: './textures/carved_wood_albedo.webp', srgb: true },
  { key: 'mossy_stone_albedo', url: './textures/mossy_stone_albedo.webp', srgb: true },
  { key: 'waterfall_cascade', url: './textures/waterfall_cascade.webp', srgb: true },
  { key: 'craft_clay_detail_normal', url: '', srgb: false, procedural: 'clay_detail_normal' },
  { key: 'craft_felt_detail_normal', url: '', srgb: false, procedural: 'felt_detail_normal' },
  { key: 'meadow_flora_atlas', url: './textures/meadow_flora_atlas.webp', srgb: true, flipY: true },
  { key: 'felt_wool_albedo', url: './textures/felt_wool_albedo.webp', srgb: true },
  { key: 'chiseled_mountain_normal', url: './textures/chiseled_mountain_normal.webp', srgb: false },
  { key: 'river_boulders_normal', url: './textures/river_boulders_normal.webp', srgb: false },
  { key: 'mossy_stone_normal', url: './textures/mossy_stone_normal.webp', srgb: false },
  { key: 'hero_props_atlas', url: './textures/hero_props_atlas.webp', srgb: true },
  { key: 'hero_props_atlas_normal', url: './textures/hero_props_atlas_normal.webp', srgb: false },
  { key: 'hero_props_atlas_mr', url: './textures/hero_props_atlas_mask.webp', srgb: false, swizzleMaskToGltfMr: true },
  { key: 'carved_wood_normal', url: './textures/carved_wood_normal.webp', srgb: false },
  { key: 'carved_wood_mr', url: './textures/carved_wood_rough.webp', srgb: false, swizzleGreyscaleRoughToGltfMr: true },
  { key: 'mossy_stone_mr', url: './textures/mossy_stone_rough.webp', srgb: false, swizzleGreyscaleRoughToGltfMr: true },
  { key: 'river_boulders_mr', url: './textures/river_boulders_rough.webp', srgb: false, swizzleGreyscaleRoughToGltfMr: true },
];

// Lazy-loaded biome PBR textures keyed by biome index (`0..6`).
export const BIOME_TEXTURES: Record<number, readonly TextureAssetDef[]> = {
  0: WORLD1_TEXTURES,
  1: [
    { key: 'canopy_leaf_albedo', url: './textures/canopy_leaf_albedo.webp', srgb: true },
    { key: 'canopy_leaf_normal', url: './textures/canopy_leaf_normal.webp', srgb: false },
    { key: 'canopy_bark_albedo', url: './textures/canopy_bark_albedo.webp', srgb: true },
    { key: 'canopy_bark_normal', url: './textures/canopy_bark_normal.webp', srgb: false },
  ],
  2: [
    { key: 'basalt_cap_albedo', url: './textures/basalt_cap_albedo.webp', srgb: true },
    { key: 'basalt_cap_normal', url: './textures/basalt_cap_normal.webp', srgb: false },
    { key: 'basalt_cliff_albedo', url: './textures/basalt_cliff_albedo.webp', srgb: true },
    { key: 'basalt_cliff_normal', url: './textures/basalt_cliff_normal.webp', srgb: false },
    { key: 'basalt_cliff_height', url: './textures/basalt_cliff_albedo.webp', srgb: false, deriveHeight: true },
  ],
  3: [
    { key: 'cloud_turf_albedo', url: './textures/cloud_turf_albedo.webp', srgb: true },
    { key: 'cloud_turf_normal', url: './textures/cloud_turf_normal.webp', srgb: false },
    { key: 'limestone_cliff_albedo', url: './textures/limestone_cliff_albedo.webp', srgb: true },
    { key: 'limestone_cliff_normal', url: './textures/limestone_cliff_normal.webp', srgb: false },
    { key: 'limestone_cliff_height', url: './textures/limestone_cliff_albedo.webp', srgb: false, deriveHeight: true },
  ],
  4: [
    { key: 'castle_cap_albedo', url: './textures/castle_cap_albedo.webp', srgb: true },
    { key: 'castle_cap_normal', url: './textures/castle_cap_normal.webp', srgb: false },
    { key: 'castle_brick_albedo', url: './textures/castle_brick_albedo.webp', srgb: true },
    { key: 'castle_brick_normal', url: './textures/castle_brick_normal.webp', srgb: false },
    { key: 'castle_brick_height', url: './textures/castle_brick_albedo.webp', srgb: false, deriveHeight: true },
  ],
  5: [
    { key: 'glacier_snow_albedo', url: './textures/glacier_snow_albedo.webp', srgb: true },
    { key: 'glacier_snow_normal', url: './textures/glacier_snow_normal.webp', srgb: false },
    { key: 'glacier_cliff_albedo', url: './textures/glacier_cliff_albedo.webp', srgb: true },
    { key: 'glacier_cliff_normal', url: './textures/glacier_cliff_normal.webp', srgb: false },
    { key: 'glacier_cliff_height', url: './textures/glacier_cliff_albedo.webp', srgb: false, deriveHeight: true },
  ],
  6: [
    { key: 'whimsy_cap_albedo', url: './textures/whimsy_cap_albedo.webp', srgb: true },
    { key: 'whimsy_cap_normal', url: './textures/whimsy_cap_normal.webp', srgb: false },
    { key: 'whimsy_cliff_albedo', url: './textures/whimsy_cliff_albedo.webp', srgb: true },
    { key: 'whimsy_cliff_normal', url: './textures/whimsy_cliff_normal.webp', srgb: false },
    { key: 'whimsy_cliff_height', url: './textures/whimsy_cliff_albedo.webp', srgb: false, deriveHeight: true },
  ],
};

export interface PackedModelEntry {
  key: string;
  animated: boolean;
  bytes: Uint8Array;
}

export const WORLD1_MODEL_PACK_URL = './models/w1_models.pack.gz';
export const EXTRA_MODEL_PACK_URL = './models/extra_models.pack.gz';

export function unpackModelPack(buf: ArrayBuffer): PackedModelEntry[] {
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);
  if (bytes.byteLength < 8 || bytes[0] !== 0x53 || bytes[1] !== 0x4d || bytes[2] !== 0x57 || bytes[3] !== 0x50) {
    throw new Error('Invalid SMWP model pack header');
  }
  const count = view.getUint32(4, true);
  const dec = new TextDecoder();
  const out: PackedModelEntry[] = [];
  let off = 8;
  for (let i = 0; i < count; i += 1) {
    if (off + 8 > bytes.byteLength) throw new Error('Truncated SMWP model pack entry header');
    const keyLen = view.getUint16(off, true);
    const animated = bytes[off + 2] !== 0;
    const byteLen = view.getUint32(off + 4, true);
    off += 8;
    if (off + keyLen + byteLen > bytes.byteLength) throw new Error('Truncated SMWP model pack entry payload');
    const key = dec.decode(bytes.subarray(off, off + keyLen));
    off += keyLen;
    const glb = bytes.subarray(off, off + byteLen);
    off += byteLen;
    out.push({ key, animated, bytes: glb });
  }
  return out;
}

export interface DecodedRgbaImage {
  width: number;
  height: number;
  rgba: Uint8Array;
}

const MAX_TEX_DIM = 512;
let sharedDecodeOffscreen: OffscreenCanvas | null = null;
let sharedDecodeOffscreenCtx: OffscreenCanvasRenderingContext2D | null = null;
let sharedDecodeCanvas: HTMLCanvasElement | null = null;
let sharedDecodeCanvasCtx: CanvasRenderingContext2D | null = null;

function acquireReadback2dContext(
  w: number,
  h: number,
): CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null {
  if (typeof OffscreenCanvas !== 'undefined') {
    if (!sharedDecodeOffscreen) {
      sharedDecodeOffscreen = new OffscreenCanvas(w, h);
      sharedDecodeOffscreenCtx = sharedDecodeOffscreen.getContext('2d', { willReadFrequently: true });
    } else if (sharedDecodeOffscreen.width !== w || sharedDecodeOffscreen.height !== h) {
      sharedDecodeOffscreen.width = w;
      sharedDecodeOffscreen.height = h;
    }
    return sharedDecodeOffscreenCtx;
  }
  if (!sharedDecodeCanvas) {
    sharedDecodeCanvas = document.createElement('canvas');
    sharedDecodeCanvas.width = w;
    sharedDecodeCanvas.height = h;
    sharedDecodeCanvasCtx = sharedDecodeCanvas.getContext('2d', { willReadFrequently: true });
  } else if (sharedDecodeCanvas.width !== w || sharedDecodeCanvas.height !== h) {
    sharedDecodeCanvas.width = w;
    sharedDecodeCanvas.height = h;
  }
  return sharedDecodeCanvasCtx;
}

export function convertRgbaToLuminanceHeight(rgba: Uint8Array): Uint8Array {
  const out = new Uint8Array(rgba.length);
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const lum = Math.max(0, Math.min(255, Math.round(0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2])));
    out[i] = lum;
    out[i + 1] = lum;
    out[i + 2] = lum;
    out[i + 3] = 255;
  }
  return out;
}

/** Swizzles Three.js clayMaskMap `[R=rough, G=metal, B=emissive]` into glTF metallicRoughness `[G=rough, B=metal]`. */
export function convertHeroMaskToGltfMr(rgba: Uint8Array): Uint8Array {
  const out = new Uint8Array(rgba.length);
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    out[i] = 255;
    out[i + 1] = rgba[i];
    out[i + 2] = rgba[i + 1];
    out[i + 3] = 255;
  }
  return out;
}

/** Swizzles a greyscale roughness map into dielectric glTF metallicRoughness `[R=255(AO), G=rough, B=0(metal), A=255]`. */
export function convertGreyscaleRoughToGltfMr(rgba: Uint8Array): Uint8Array {
  const out = new Uint8Array(rgba.length);
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    out[i] = 255;
    out[i + 1] = rgba[i + 1];
    out[i + 2] = 0;
    out[i + 3] = 255;
  }
  return out;
}

function periodicHash2D(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function tileableValueNoise(u: number, v: number, period: number, seed: number): number {
  const fx = u * period;
  const fy = v * period;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const n00 = periodicHash2D(x0, y0, period, seed);
  const n10 = periodicHash2D(x0 + 1, y0, period, seed);
  const n01 = periodicHash2D(x0, y0 + 1, period, seed);
  const n11 = periodicHash2D(x0 + 1, y0 + 1, period, seed);
  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

/** Synthesizes deterministic seamless tileable micro-detail normal maps (zero network fetches). */
export function generateProceduralDetailNormal(
  kind: 'clay_detail_normal' | 'felt_detail_normal',
  size = 128,
): DecodedRgbaImage {
  const n = Math.max(8, size | 0);
  const heights = new Float32Array(n * n);
  const twoPi = Math.PI * 2;
  for (let y = 0; y < n; y++) {
    const v = y / n;
    for (let x = 0; x < n; x++) {
      const u = x / n;
      if (kind === 'clay_detail_normal') {
        const ridge = Math.sin(twoPi * (u * 3 + v * 2 + 0.14 * Math.sin(twoPi * v * 4))) * 0.24;
        const whorl = Math.sin(twoPi * (u * 7 - v * 5)) * 0.10;
        const grain = tileableValueNoise(u, v, 8, 17) * 0.36 + tileableValueNoise(u, v, 16, 53) * 0.22 + tileableValueNoise(u, v, 32, 97) * 0.14;
        heights[y * n + x] = ridge + whorl + grain;
      } else {
        // Pure isotropic multi-octave tileable felt fiber noise (zero coherent 45° diagonal sine striping).
        const fuzz =
          tileableValueNoise(u, v, 8, 101) * 0.34 +
          tileableValueNoise(u, v, 16, 131) * 0.28 +
          tileableValueNoise(u, v, 32, 211) * 0.22 +
          tileableValueNoise(u, v, 64, 307) * 0.16;
        heights[y * n + x] = fuzz;
      }
    }
  }
  const strength = kind === 'clay_detail_normal' ? 1.85 : 0.78;
  const rgba = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    const ym = (y - 1 + n) % n;
    const yp = (y + 1) % n;
    for (let x = 0; x < n; x++) {
      const xm = (x - 1 + n) % n;
      const xp = (x + 1) % n;
      const dx = (heights[y * n + xp] - heights[y * n + xm]) * strength;
      const dy = (heights[yp * n + x] - heights[ym * n + x]) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1.0;
      const inv = 1.0 / Math.hypot(nx, ny, nz);
      const o = (y * n + x) * 4;
      rgba[o] = Math.max(0, Math.min(255, Math.round((nx * inv * 0.5 + 0.5) * 255)));
      rgba[o + 1] = Math.max(0, Math.min(255, Math.round((ny * inv * 0.5 + 0.5) * 255)));
      rgba[o + 2] = Math.max(0, Math.min(255, Math.round((nz * inv * 0.5 + 0.5) * 255)));
      rgba[o + 3] = 255;
    }
  }
  return { width: n, height: n, rgba };
}

export async function decodeWebpToRgba(
  url: string,
  flipY = true,
  deriveHeight = false,
  swizzleMaskToGltfMr = false,
  swizzleGreyscaleRoughToGltfMr = false,
): Promise<DecodedRgbaImage> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`texture fetch failed (${res.status}): ${url}`);
  const blob = await res.blob();
  const bmp = await createImageBitmap(blob);
  const scale = Math.min(1, MAX_TEX_DIM / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const ctx = acquireReadback2dContext(w, h);
  if (!ctx) {
    bmp.close();
    throw new Error(`2D canvas context unavailable for ${url}`);
  }
  ctx.clearRect(0, 0, w, h);
  if (flipY) {
    ctx.save();
    ctx.translate(0, h);
    ctx.scale(1, -1);
    ctx.drawImage(bmp, 0, 0, w, h);
    ctx.restore();
  } else {
    ctx.drawImage(bmp, 0, 0, w, h);
  }
  bmp.close();
  const id = ctx.getImageData(0, 0, w, h);
  const raw = new Uint8Array(id.data.buffer, id.data.byteOffset, id.data.byteLength);
  return {
    width: w,
    height: h,
    rgba: swizzleMaskToGltfMr
      ? convertHeroMaskToGltfMr(raw)
      : swizzleGreyscaleRoughToGltfMr
        ? convertGreyscaleRoughToGltfMr(raw)
        : deriveHeight
          ? convertRgbaToLuminanceHeight(raw)
          : raw,
  };
}
