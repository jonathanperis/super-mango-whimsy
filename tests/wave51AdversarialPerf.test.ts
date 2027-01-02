import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { get2DBiomeVisualStyle } from '../src/editor/canvas/biomeStyle';
import { RENDER_Z_ORDER } from '../src/editor/canvas/hitTest';
import { countEntityRefs, EditorStore, listEntityRefs } from '../src/editor/state';
import { CREATORS_PLAYGROUND } from '../src/level/creatorsPlayground';
import { PhysicsWorld } from '../src/physics/physicsWorld';
import { validateAndResolveWorldVolumes } from '../src/physics/validator';

const ROOT = path.resolve(import.meta.dir, '..');

describe('Wave 51 Adversarial Performance & Speed Hardening', () => {
  test('listEntityRefs emits entities strictly in ascending RENDER_Z_ORDER and matches countEntityRefs', () => {
    const refs = listEntityRefs(CREATORS_PLAYGROUND);
    expect(refs.length).toBe(countEntityRefs(CREATORS_PLAYGROUND));
    expect(refs.length).toBeGreaterThan(20);
    for (let i = 1; i < refs.length; i += 1) {
      const prevZ = RENDER_Z_ORDER[refs[i - 1].kind] ?? 10;
      const curZ = RENDER_Z_ORDER[refs[i].kind] ?? 10;
      expect(curZ).toBeGreaterThanOrEqual(prevZ);
    }
  });

  test('EditorStore.setSelection short-circuits duplicate selection without notifying listeners', () => {
    const store = new EditorStore(CREATORS_PLAYGROUND);
    const ref = { kind: 'player_start' as const, index: 0 };
    let notifications = 0;
    const unsub = store.subscribe(() => {
      notifications += 1;
    });
    store.setSelection([ref]);
    expect(notifications).toBe(1);
    store.setSelection([{ kind: 'player_start', index: 0 }]);
    expect(notifications).toBe(1);
    unsub();
  });

  test('get2DBiomeVisualStyle memoizes palette lookups by (biome, fluid, material)', () => {
    const a = get2DBiomeVisualStyle('sunpetal_meadow', 'water');
    const b = get2DBiomeVisualStyle('sunpetal_meadow', 'water');
    const c = get2DBiomeVisualStyle('magma_basalt', 'lava', 'lava_crust');
    const d = get2DBiomeVisualStyle('magma_basalt', 'lava', 'lava_crust');
    expect(a).toBe(b);
    expect(c).toBe(d);
    expect(a).not.toBe(c);
  });

  test('validator sweep-and-prune coin overlap check finds close coins in deterministic index order', () => {
    const lvl = structuredClone(CREATORS_PLAYGROUND);
    lvl.coins = [
      { x: 320, y: 200 },
      { x: 100, y: 200 },
      { x: 112, y: 204 },
      { x: 500, y: 200 },
      { x: 310, y: 200 },
    ];
    const res = validateAndResolveWorldVolumes(lvl, PhysicsWorld.createSync(lvl));
    const coinOverlaps = res.overlaps.filter((m) => m.includes('overlaps coins['));
    expect(coinOverlaps.length).toBe(2);
    expect(coinOverlaps.some((m) => m.startsWith('coins[1]') && m.includes('overlaps coins[2]'))).toBe(true);
    expect(coinOverlaps.some((m) => m.startsWith('coins[0]') && m.includes('overlaps coins[4]'))).toBe(true);
  });

  test('Wave 51a/51b Blood engine & shader hardening invariants stay wired', () => {
    const interSrc = fs.readFileSync(path.join(ROOT, 'blood/pkg/mango_core/interaction_field.blood'), 'utf8');
    expect(interSrc).toContain('if !f.has_active_cells');

    const stepSrc = fs.readFileSync(path.join(ROOT, 'blood/pkg/mango_core/fletch_world_step.blood'), 'utf8');
    expect(stepSrc).toContain('has_dyn_pw');
    expect(stepSrc).toContain('MangoFletchWorld.reset_stage');

    const mainSrc = fs.readFileSync(path.join(ROOT, 'blood/apps/mango_web/main.blood'), 'utf8');
    expect(mainSrc).toContain('reset_stage');

    const shaderSrc = fs.readFileSync(path.join(ROOT, 'blood/pkg/mango_render/shaders.blood'), 'utf8');
    expect(shaderSrc).toContain('if (params.backdrop_mode <= 0.5)');
    expect(shaderSrc).toContain('if (far_alpha_v <= 0.002) { discard; }');

    const sceneSrc = fs.readFileSync(path.join(ROOT, 'blood/pkg/mango_render/scene.blood'), 'utf8');
    expect(sceneSrc).toContain('casts_shadow');
    const passesSrc = fs.readFileSync(path.join(ROOT, 'blood/pkg/mango_render/scene_passes.blood'), 'utf8');
    expect(passesSrc).toContain('turf_rear_chunks');
  });

  test('Wave 51c/51d WebGPU/WebGL2 bridge, SW, Audio, Studio, Codec & About hardening invariants stay wired', () => {
    const webgl2Src = fs.readFileSync(path.join(ROOT, 'src/web-blood/fletch/webgl2.mjs'), 'utf8');
    expect(webgl2Src).toContain('createGlShaderBatchCompiler');

    const bridgeSrc = fs.readFileSync(path.join(ROOT, 'src/web-blood/fletch/bridge.mjs'), 'utf8');
    expect(bridgeSrc).toContain('trieLookup');
    expect(bridgeSrc).not.toContain('c3dDynPipeCache');

    const swSrc = fs.readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8');
    expect(swSrc).toContain("const BIOME_CACHE_NAME = 'super-mango-whimsy-biomes-v1';");
    expect(swSrc).toContain('trimBiomeCache(cache, false)');

    const audioSrc = fs.readFileSync(path.join(ROOT, 'src/web-blood/audio.ts'), 'utf8');
    expect(audioSrc).toContain('pannerBank');
    expect(audioSrc).toContain('evictMusicCacheLru');

    const codecSrc = fs.readFileSync(path.join(ROOT, 'src/level/codec.ts'), 'utf8');
    expect(codecSrc).not.toMatch(/from\s+['"]\.\/creatorsPlayground['"]/);
    expect(codecSrc).toContain('_libraryCacheRaw');

    const studioSrc = fs.readFileSync(path.join(ROOT, 'src/web-blood/studioShell.ts'), 'utf8');
    expect(studioSrc).toContain('cachedBestClearVer');
    expect(studioSrc).not.toContain('lastSyncedLevelJson');

    const minimapSrc = fs.readFileSync(path.join(ROOT, 'src/editor/minimap.ts'), 'utf8');
    expect(minimapSrc).toContain('_staticCanvas');

    const dioramaSrc = fs.readFileSync(path.join(ROOT, 'src/about/diorama.ts'), 'utf8');
    expect(dioramaSrc).toContain('reuse?: HTMLCanvasElement | null');
  });
});
