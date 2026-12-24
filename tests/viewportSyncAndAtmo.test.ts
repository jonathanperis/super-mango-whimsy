import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { createBlankLevel } from '../src/level/codec';
import { PhysicsWorld } from '../src/physics/physicsWorld';
import { STUDIO_BIOME_LIST, getDefaultAtmospherePalette } from '../src/themes/registry';
import {
  StudioViewport3D,
  classifySyncTier,
  computeLevelSyncSignatures,
} from '../src/editor/viewport3d';
import { EditorStore } from '../src/editor/state';
import { PropertyInspector } from '../src/editor/inspector';

const ROOT = path.resolve(import.meta.dir, '..');

describe('Milestone 3: 3-Tier Incremental 3D Sync', () => {
  test('classifies metadata edits as none, lighting/atmosphere as uniform, entities as entities, terrain as terrain', () => {
    const base = createBlankLevel({ id: 'sync_test', name: 'Base Stage', biome: 'sunpetal_meadow' });
    const baseSig = computeLevelSyncSignatures(base);

    // Pure metadata edits -> zero rebuilds
    expect(
      classifySyncTier(
        baseSig,
        computeLevelSyncSignatures({
          ...base,
          name: 'Renamed',
          description: 'New desc',
          creatorSeal: 'abc123',
          creatorName: 'Chef',
          difficulty: 5,
        }),
      ),
    ).toBe('none');

    // Rule / playtest metadata -> entity-only rebuild (updates clear conditions, par, hearts)
    expect(
      classifySyncTier(baseSig, computeLevelSyncSignatures({ ...base, clear_condition: 'no_damage' })),
    ).toBe('entities');
    expect(
      classifySyncTier(baseSig, computeLevelSyncSignatures({ ...base, par_time: 99 })),
    ).toBe('entities');

    // Tier 1: lighting / atmosphere -> uniform-only
    expect(
      classifySyncTier(baseSig, computeLevelSyncSignatures({ ...base, defaultLighting: 'golden_hour' })),
    ).toBe('uniform');
    expect(
      classifySyncTier(
        baseSig,
        computeLevelSyncSignatures({ ...base, atmosphere: { skyTop: '#112233', sunAngleDeg: 60 } }),
      ),
    ).toBe('uniform');

    // Tier 2: entities -> entity-only rebuild
    expect(
      classifySyncTier(
        baseSig,
        computeLevelSyncSignatures({ ...base, coins: [...base.coins, { x: 240, y: 180 }] }),
      ),
    ).toBe('entities');
    expect(
      classifySyncTier(
        baseSig,
        computeLevelSyncSignatures({ ...base, keys: [{ x: 180, y: 200 }] }),
      ),
    ).toBe('entities');
    expect(
      classifySyncTier(
        baseSig,
        computeLevelSyncSignatures({ ...base, p_switches: [{ x: 260, y: 232, duration: 10 }] }),
      ),
    ).toBe('entities');
    expect(
      classifySyncTier(
        baseSig,
        computeLevelSyncSignatures({ ...base, spiders: [{ x: 300, y: 232, patrol_x0: 260, patrol_x1: 360, speed: 40 }] }),
      ),
    ).toBe('entities');

    // Tier 3: terrain / biome / structural -> full rebuild
    expect(
      classifySyncTier(baseSig, computeLevelSyncSignatures({ ...base, biome: 'obsidian_keep' })),
    ).toBe('terrain');
    expect(
      classifySyncTier(baseSig, computeLevelSyncSignatures({ ...base, fluid: 'lava' })),
    ).toBe('terrain');
    expect(
      classifySyncTier(baseSig, computeLevelSyncSignatures({ ...base, screen_count: 6 })),
    ).toBe('terrain');
    expect(
      classifySyncTier(baseSig, computeLevelSyncSignatures({ ...base, floor_gaps: [320] })),
    ).toBe('terrain');
    expect(
      classifySyncTier(
        baseSig,
        computeLevelSyncSignatures({ ...base, platforms: [{ x: 128, y: 180, tile_width: 4, tile_height: 1 }] }),
      ),
    ).toBe('terrain');
  });

  test('StudioViewport3D applies Tier 1 uniform sync with rebuildCount delta 0 and Tier 2 without terrain rebuild', async () => {
    const base = createBlankLevel({ id: 'vp_sync', biome: 'magma_basalt', defaultLighting: 'sunny' });
    const vp = Object.create(StudioViewport3D.prototype) as Record<string, any>;
    const calls: string[] = [];
    vp._disposed = false;
    vp._isReady = true;
    vp._isPlaying = false;
    vp._contextLost = false;
    vp._rebuildInFlight = null;
    vp._syncTimer = null;
    vp._rebuildSeq = 0;
    vp._rebuildCount = 1;
    vp._entityRebuildCount = 0;
    vp._lightingPreset = 'sunny';
    vp._currentLevel = structuredClone(base);
    vp._builtSigs = computeLevelSyncSignatures(base);
    vp._builtWorldKey = '';
    vp._previewCurrentX = 200;
    vp._previewDirty = false;
    vp._wonderPreview = false;
    vp._isContextLost = () => false;
    vp._markPreviewDirty = () => { vp._previewDirty = true; };
    vp._disablePointLights = () => {};
    vp._getPreviewCullHalfWidth = () => 18;
    vp._setStatus = () => {};
    vp._cameraRig = { setWorldBounds: () => {} };
    vp._diorama = {
      setLightingPreset: (p: string) => calls.push(`lighting:${p}`),
      applyAtmosphereOverrides: (o: unknown, s: unknown) =>
        calls.push(`atmo:${Boolean(o)}:${Boolean(s)}`),
      setWonderMode: () => {},
    };
    const realPhysics = await PhysicsWorld.create(structuredClone(base));
    vp._physics = realPhysics;
    vp._gltfLoader = {};
    vp._texLoader = {};
    vp._entities = {
      ensureAssetsForLevel: async () => { calls.push('ensureAssets'); },
      buildLevel: () => { calls.push('buildEntities'); },
      setWonderActive: () => {},
      setCullingEnabled: () => {},
    };
    vp._player = { configureLevel: () => { calls.push('cfgPlayer'); } };
    vp._buildWorldAndEntities = async () => {
      vp._rebuildCount += 1;
      calls.push('buildTerrain');
    };

    // Tier 1: atmosphere color drag -> synchronous 0ms uniform update, rebuildCount unchanged
    vp.syncLevel({ ...base, atmosphere: { skyTop: '#123456' } });
    expect(vp._rebuildCount).toBe(1);
    expect(vp._entityRebuildCount).toBe(0);
    expect(calls).toContain('atmo:true:true');
    expect(calls).not.toContain('buildTerrain');
    expect(calls).not.toContain('buildEntities');

    // Reset atmosphere -> clears strata cleanly using biome fallback
    calls.length = 0;
    vp.syncLevel({ ...base, atmosphere: undefined });
    expect(vp._rebuildCount).toBe(1);
    expect(calls).toContain('atmo:false:true');

    // Tier 2: coin added -> entity-only rebuild, terrain rebuildCount stays 1
    calls.length = 0;
    await vp._rebuildEntitiesOnly({ ...base, coins: [...base.coins, { x: 240, y: 180 }] });
    expect(vp._rebuildCount).toBe(1);
    expect(vp._entityRebuildCount).toBe(1);
    expect(calls).toContain('buildEntities');
    expect(calls).not.toContain('buildTerrain');
  });
});

describe('Milestone 3: Biome-Seeded Atmosphere Pickers & Modal Extraction', () => {
  test('getDefaultAtmospherePalette returns lowercase #rrggbb hexes for every biome (never hardcoded #4a7c59)', () => {
    for (const biome of STUDIO_BIOME_LIST) {
      const pal = getDefaultAtmospherePalette(biome.id, biome.defaultLighting);
      for (const k of ['skyTop', 'skyHorizon', 'fogColor', 'strataHumus', 'strataClay', 'strataLoam', 'strataUmber'] as const) {
        expect(pal[k]).toMatch(/^#[0-9a-f]{6}$/);
        expect(pal[k]).not.toBe('#4a7c59');
      }
      expect(pal.sunAngleDeg).toBe(42);
    }
    expect(getDefaultAtmospherePalette('magma_basalt').skyHorizon).toBe('#c95624');
    expect(getDefaultAtmospherePalette('frostbite_glacier').skyTop).toBe('#1a4e98');
  });

  test('PropertyInspector seeds atmosphere inputs from biome hex, updates on input, and resyncs on reset/biome change', () => {
    const origDoc = Object.getOwnPropertyDescriptor(globalThis, 'document');
    const origWin = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const origInp = Object.getOwnPropertyDescriptor(globalThis, 'HTMLInputElement');
    const origTa = Object.getOwnPropertyDescriptor(globalThis, 'HTMLTextAreaElement');
    const origSel = Object.getOwnPropertyDescriptor(globalThis, 'HTMLSelectElement');
    const origEl = Object.getOwnPropertyDescriptor(globalThis, 'HTMLElement');
    class MockEl {
      tagName: string;
      className = '';
      textContent = '';
      type = '';
      value = '';
      min = '';
      max = '';
      step = '';
      title = '';
      placeholder = '';
      checked = false;
      disabled = false;
      open = false;
      style: Record<string, string> = {};
      attrs = new Map<string, string>();
      children: MockEl[] = [];
      listeners = new Map<string, Array<(e: unknown) => void>>();
      classList = {
        add: () => {},
        remove: () => {},
        toggle: () => false,
        contains: () => false,
      };
      constructor(tag: string) {
        this.tagName = tag.toUpperCase();
      }
      set innerHTML(_v: string) {}
      get innerHTML(): string { return ''; }
      setAttribute(k: string, v: string) { this.attrs.set(k, v); }
      getAttribute(k: string) { return this.attrs.get(k) ?? null; }
      appendChild(child: MockEl) { this.children.push(child); return child; }
      append(...nodes: MockEl[]) { this.children.push(...nodes); }
      remove() {}
      contains(target: unknown): boolean {
        if (target === this) return true;
        return this.children.some((c) => c.contains(target));
      }
      addEventListener(type: string, fn: (e: unknown) => void) {
        const list = this.listeners.get(type) ?? [];
        list.push(fn);
        this.listeners.set(type, list);
      }
      dispatch(type: string) {
        for (const fn of this.listeners.get(type) ?? []) fn({ target: this });
      }
      querySelector(sel: string): MockEl | null {
        const m = sel.match(/^\[data-testid="([^"]+)"\]$/);
        if (m) return this.findByTestId(m[1]);
        return null;
      }
      findByTestId(id: string): MockEl | null {
        if (this.attrs.get('data-testid') === id) return this;
        for (const c of this.children) {
          const hit = c.findByTestId(id);
          if (hit) return hit;
        }
        return null;
      }
    }
    const mockDoc = {
      activeElement: null,
      createElement: (tag: string) => new MockEl(tag),
      createTextNode: (t: string) => { const e = new MockEl('#text'); e.textContent = t; return e; },
    };
    Object.defineProperty(globalThis, 'HTMLInputElement', { configurable: true, writable: true, value: MockEl });
    Object.defineProperty(globalThis, 'HTMLTextAreaElement', { configurable: true, writable: true, value: MockEl });
    Object.defineProperty(globalThis, 'HTMLSelectElement', { configurable: true, writable: true, value: MockEl });
    Object.defineProperty(globalThis, 'HTMLElement', { configurable: true, writable: true, value: MockEl });
    Object.defineProperty(globalThis, 'document', { configurable: true, writable: true, value: mockDoc });
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: {
        addEventListener: () => {},
        removeEventListener: () => {},
      },
    });
    try {
      const root = new MockEl('div');
      const store = new EditorStore(createBlankLevel({ id: 'insp_atmo', biome: 'obsidian_keep' }));
      const insp = new PropertyInspector(root as unknown as HTMLElement, store);

      const expectedObs = getDefaultAtmospherePalette('obsidian_keep', store.level.defaultLighting);
      const skyTopInp = root.findByTestId('atmo-skyTop')!;
      const humusInp = root.findByTestId('atmo-strataHumus')!;
      expect(skyTopInp.value).toBe(expectedObs.skyTop);
      expect(humusInp.value).toBe(expectedObs.strataHumus);
      expect(skyTopInp.value).not.toBe('#4a7c59');

      // Live input event updates store immediately without waiting for change
      skyTopInp.value = '#334455';
      skyTopInp.dispatch('input');
      expect(store.level.atmosphere?.skyTop).toBe('#334455');

      // Reset Atmosphere Overrides resyncs picker back to biome hex
      root.findByTestId('btn-reset-atmosphere')!.dispatch('click');
      expect(store.level.atmosphere).toBeUndefined();
      expect(skyTopInp.value).toBe(expectedObs.skyTop);

      // Switching biome updates pickers cleanly to new biome palette
      store.updateLevelMeta({ biome: 'frostbite_glacier' });
      const expectedIce = getDefaultAtmospherePalette('frostbite_glacier', store.level.defaultLighting);
      expect(root.findByTestId('atmo-skyTop')!.value).toBe(expectedIce.skyTop);
      insp.dispose();
    } finally {
      if (origDoc) Object.defineProperty(globalThis, 'document', origDoc);
      else delete (globalThis as Record<string, unknown>).document;
      if (origWin) Object.defineProperty(globalThis, 'window', origWin);
      else delete (globalThis as Record<string, unknown>).window;
      if (origInp) Object.defineProperty(globalThis, 'HTMLInputElement', origInp);
      else delete (globalThis as Record<string, unknown>).HTMLInputElement;
      if (origTa) Object.defineProperty(globalThis, 'HTMLTextAreaElement', origTa);
      else delete (globalThis as Record<string, unknown>).HTMLTextAreaElement;
      if (origSel) Object.defineProperty(globalThis, 'HTMLSelectElement', origSel);
      else delete (globalThis as Record<string, unknown>).HTMLSelectElement;
      if (origEl) Object.defineProperty(globalThis, 'HTMLElement', origEl);
      else delete (globalThis as Record<string, unknown>).HTMLElement;
    }
  });

  test('chrome.ts delegates Library/Packs/Workshop/Share modals into src/editor/modals/', () => {
    for (const rel of [
      'src/editor/modals/modalShared.ts',
      'src/editor/modals/libraryModal.ts',
      'src/editor/modals/packsModal.ts',
      'src/editor/modals/workshopModal.ts',
      'src/editor/modals/shareModal.ts',
    ]) {
      expect(fs.existsSync(path.join(ROOT, rel))).toBe(true);
      const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      expect(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(content)).toBe(false);
    }
    const chromeLines = fs.readFileSync(path.join(ROOT, 'src/editor/chrome.ts'), 'utf8').split('\n').length;
    expect(chromeLines).toBeLessThan(4500);
  });
});
