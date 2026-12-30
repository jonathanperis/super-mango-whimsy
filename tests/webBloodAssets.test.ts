import { describe, expect, test } from 'bun:test';
import {
  BIOME_TEXTURES,
  WORLD1_TEXTURES,
  convertGreyscaleRoughToGltfMr,
  convertHeroMaskToGltfMr,
  convertRgbaToLuminanceHeight,
  generateProceduralDetailNormal,
} from '../src/web-blood/assets';

describe('web-blood assets PBR & procedural textures', () => {
  test('WORLD1_TEXTURES includes swizzled hero_props_atlas_mr and zero non-W1 biome keys', () => {
    const keys = WORLD1_TEXTURES.map((t) => t.key);
    expect(keys).toContain('hero_props_atlas_mr');
    expect(keys).not.toContain('hero_props_atlas_mask');
    const mr = WORLD1_TEXTURES.find((t) => t.key === 'hero_props_atlas_mr');
    expect(mr?.swizzleMaskToGltfMr).toBe(true);
    expect(mr?.url).toBe('./textures/hero_props_atlas_mask.webp');
    expect(mr?.srgb).toBe(false);
    expect(keys).not.toContain('basalt_cap_albedo');
    expect(keys).not.toContain('glacier_snow_albedo');
    expect(keys).not.toContain('castle_brick_albedo');
  });

  test('convertHeroMaskToGltfMr swizzles Three.js [R=rough, G=metal, B=emissive] to glTF [255, G=rough, B=metal, 255]', () => {
    const src = new Uint8Array([158, 10, 4, 255, 220, 0, 128, 17]);
    expect(Array.from(convertHeroMaskToGltfMr(src))).toEqual([255, 158, 10, 255, 255, 220, 0, 255]);
  });

  test('WORLD1_TEXTURES registers dielectric _mr maps (zero raw _rough keys) and zeros blue metallic channel', () => {
    const keys = WORLD1_TEXTURES.map((t) => t.key);
    expect(keys.filter((k) => k.endsWith('_rough'))).toEqual([]);
    for (const mrKey of ['carved_wood_mr', 'mossy_stone_mr', 'river_boulders_mr']) {
      const def = WORLD1_TEXTURES.find((t) => t.key === mrKey);
      expect(def?.swizzleGreyscaleRoughToGltfMr).toBe(true);
      expect(def?.srgb).toBe(false);
    }
    const src = new Uint8Array([190, 190, 190, 255, 84, 112, 200, 12]);
    expect(Array.from(convertGreyscaleRoughToGltfMr(src))).toEqual([255, 190, 0, 255, 255, 112, 0, 255]);
  });

  test('all 6 height maps derive luminance from matching albedo textures instead of roughness', () => {
    const all = [
      ...WORLD1_TEXTURES,
      ...Object.entries(BIOME_TEXTURES)
        .filter(([k]) => k !== '0')
        .flatMap(([, defs]) => defs),
    ];
    const heights = all.filter((t) => t.key.endsWith('_height'));
    expect(heights.length).toBe(6);
    for (const h of heights) {
      expect(h.deriveHeight).toBe(true);
      expect(h.srgb).toBe(false);
      expect(h.url).toMatch(/_albedo\.webp$/);
      expect(h.url).not.toMatch(/_rough\.webp$/);
    }
  });

  test('micro-detail normals are synthesized procedurally with zero network URLs', () => {
    const clay = WORLD1_TEXTURES.find((t) => t.key === 'craft_clay_detail_normal');
    const felt = WORLD1_TEXTURES.find((t) => t.key === 'craft_felt_detail_normal');
    expect(clay?.procedural).toBe('clay_detail_normal');
    expect(clay?.url).toBe('');
    expect(felt?.procedural).toBe('felt_detail_normal');
    expect(felt?.url).toBe('');

    const clayImg = generateProceduralDetailNormal('clay_detail_normal', 64);
    const clayImg2 = generateProceduralDetailNormal('clay_detail_normal', 64);
    expect(clayImg.width).toBe(64);
    expect(clayImg.height).toBe(64);
    expect(clayImg.rgba.length).toBe(64 * 64 * 4);
    expect(clayImg.rgba).toEqual(clayImg2.rgba);

    const feltImg = generateProceduralDetailNormal('felt_detail_normal', 64);
    expect(feltImg.rgba).not.toEqual(clayImg.rgba);
    // Tangent-space normal maps keep Z predominantly facing +Z (> 128), alpha opaque (255),
    // and isotropic multi-octave felt noise bounded smooth (zero high-amplitude 45° striping).
    let zSum = 0;
    let absXySum = 0;
    for (let i = 0; i < feltImg.rgba.length; i += 4) {
      absXySum += Math.abs(feltImg.rgba[i] - 128) + Math.abs(feltImg.rgba[i + 1] - 128);
      zSum += feltImg.rgba[i + 2];
      expect(feltImg.rgba[i + 3]).toBe(255);
    }
    const px = 64 * 64;
    expect(zSum / px).toBeGreaterThan(245);
    expect(absXySum / (px * 2)).toBeLessThan(18);
  });

  test('Wave 34 F14 Wonder Flower clears stone pedestal cap and F19 removes detached sky boughs', async () => {
    const fs = await import('node:fs');
    const wonderSrc = fs.readFileSync('src/gameplay/entities/wonder.ts', 'utf8');
    expect(wonderSrc).toContain('const minFloatY = plinthBaseY + 0.72;');
    expect(wonderSrc).toContain('if (basePos.y < minFloatY) basePos.y = minFloatY;');
    const wbSrc = fs.readFileSync('src/render/worldBuilder.ts', 'utf8');
    expect(wbSrc).not.toContain('fg_bough_drape');
    expect(wbSrc).not.toContain('buildForegroundBoughProto');
  });

  test('convertRgbaToLuminanceHeight computes Rec.601 luminance with opaque alpha', () => {
    const src = new Uint8Array([
      255, 0, 0, 123,
      0, 255, 0, 45,
      0, 0, 255, 67,
      100, 150, 200, 255,
    ]);
    const out = convertRgbaToLuminanceHeight(src);
    expect([out[0], out[1], out[2], out[3]]).toEqual([76, 76, 76, 255]);
    expect([out[4], out[5], out[6], out[7]]).toEqual([150, 150, 150, 255]);
    expect([out[8], out[9], out[10], out[11]]).toEqual([29, 29, 29, 255]);
    const exp = Math.round(0.299 * 100 + 0.587 * 150 + 0.114 * 200);
    expect([out[12], out[13], out[14], out[15]]).toEqual([exp, exp, exp, 255]);
  });
});
