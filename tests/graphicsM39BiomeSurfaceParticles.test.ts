import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { ParticleSystem } from '../src/gameplay/particles';
import { BIOME_THEMES, type BiomeId } from '../src/themes/registry';

const ROOT = path.resolve(import.meta.dir, '..');
const particlesSrc = fs.readFileSync(path.join(ROOT, 'src/gameplay/particles.ts'), 'utf8');
const playerSrc = fs.readFileSync(path.join(ROOT, 'src/gameplay/player.ts'), 'utf8');

describe('M39 Biome-Authentic Surface Particles', () => {
  test('particles.ts tracks _defaultSurface directly from BiomeThemeSpec across all 7 biomes', () => {
    expect(particlesSrc).toContain('_defaultSurface: SurfaceMaterialId;');
    expect(particlesSrc).toContain("this._defaultSurface = 'grass';");
    expect(particlesSrc).toContain(
      'this._defaultSurface = theme?.defaultGroundSurface ?? theme?.audio?.defaultStepSurface ?? \'grass\';',
    );
    // Ensure only constructor initializes _defaultSurface = 'grass' (never overwritten inside isMeadow branch)
    expect(particlesSrc.match(/this\._defaultSurface = 'grass';/g)?.length ?? 0).toBe(1);

    // Behavioral check: theme without moteColors still keeps its defaultGroundSurface, and null resets to 'grass'
    const stub = {
      _defaultSurface: 'grass' as string,
      _activeDustPalette: [] as readonly number[],
      _splashMat: null,
      _splashMesh: null,
      _pollen: null,
      _pollenGeo: null,
    };
    ParticleSystem.prototype.setBiomeTheme.call(stub as unknown as ParticleSystem, {
      id: 'obsidian_keep',
      defaultGroundSurface: 'brick',
    });
    expect(stub._defaultSurface).toBe('brick');

    ParticleSystem.prototype.setBiomeTheme.call(stub as unknown as ParticleSystem, {
      id: 'cloudspire_skyway',
      audio: { defaultStepSurface: 'cloud' },
    });
    expect(stub._defaultSurface).toBe('cloud');

    ParticleSystem.prototype.setBiomeTheme.call(stub as unknown as ParticleSystem, null);
    expect(stub._defaultSurface).toBe('grass');

    const biomeIds = Object.keys(BIOME_THEMES) as BiomeId[];
    expect(biomeIds.length).toBe(7);
    for (const id of biomeIds) {
      const theme = BIOME_THEMES[id];
      expect(theme.defaultGroundSurface).toBeTruthy();
      expect(theme.audio.defaultStepSurface).toBeTruthy();
    }
    expect(BIOME_THEMES.sunpetal_meadow.defaultGroundSurface).toBe('grass');
    expect(BIOME_THEMES.canopy_glade.defaultGroundSurface).toBe('leaf');
    expect(BIOME_THEMES.magma_basalt.defaultGroundSurface).toBe('lava_crust');
    expect(BIOME_THEMES.cloudspire_skyway.defaultGroundSurface).toBe('cloud');
    expect(BIOME_THEMES.obsidian_keep.defaultGroundSurface).toBe('brick');
    expect(BIOME_THEMES.frostbite_glacier.defaultGroundSurface).toBe('ice');
    expect(BIOME_THEMES.starlight_whimsy.defaultGroundSurface).toBe('starlight');
  });

  test('emitDust, emitStepDust, emitSkidDust, emitStompPop, and emitGroundPoundShock default to _defaultSurface', () => {
    const methods = [
      'emitDust(x3, y3, z3, count = 5, intensity = 1.0, surface?: string)',
      'emitStepDust(x3, y3, z3, moveDir = 1, surface?: string)',
      'emitSkidDust(x3, y3, z3, slideDir = 1, surface?: string)',
      'emitStompPop(x3, y3, z3, combo = 1, surface?: string)',
      'emitGroundPoundShock(x3, y3, z3, surface?: string)',
    ];
    for (const sig of methods) {
      expect(particlesSrc).toContain(sig);
    }
    expect(particlesSrc).not.toContain("surface = 'grass'");
    expect(particlesSrc).toContain(
      "this.emitDust(x3, y3, z3, 7, 1.02, surface || this._defaultSurface || 'grass');",
    );
    expect(particlesSrc).toContain("if (effSurface === 'grass')");
  });

  test('player.ts passes explicit surface on climb, wall-slide, roll-bonk, wall-jump, mantle, and dismount', () => {
    expect(playerSrc).toContain(
      "this.particles?.emitDust?.(feet.x, feet.y + 0.16, feet.z, 2, 0.45, 'wood');",
    );
    expect(playerSrc).toContain(
      'this.particles?.emitDust?.(feet.x + touchingWallDir * 0.24, feet.y + 0.16, feet.z, 2, 0.45, this._currentSurface());',
    );
    expect(playerSrc).toContain(
      'this.particles?.emitDust?.(feet.x, feet.y + 0.14, feet.z, 4, 0.72, this._currentSurface());',
    );
    expect(playerSrc).toContain(
      'this.particles?.emitDust?.(feet.x - kickDir * 0.22, feet.y + 0.16, feet.z, 6, 0.88, this._currentSurface());',
    );
    expect(playerSrc).toContain(
      'this.particles?.emitDust?.(feet.x, feet.y, feet.z, 4, 0.72, this._currentSurface());',
    );
    expect(playerSrc).toContain(
      'this.audio?.playStep?.(this._currentSurface(), this._pan(feet.x));',
    );
    expect(playerSrc).toContain(
      'this.particles?.emitDust?.(feet.x, feet.y, feet.z, 4, 0.65, this._currentSurface());',
    );
    expect(playerSrc).not.toContain("this.audio?.playStep?.('grass',");
  });
});
