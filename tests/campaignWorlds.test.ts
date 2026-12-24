import { describe, expect, test } from 'bun:test';
import { AudioManager } from '../src/audio/audioManager';
import { STARTER_TEMPLATES } from '../src/editor/catalog';
import { EditorStore } from '../src/editor/state';
import { WORLD_1_PHASES, getNextWorld1Phase } from '../src/level/world1';
import {
  ALL_CAMPAIGN_STAGES,
  CAMPAIGN_WORLDS,
  WORLD2_PHASE_1,
  WORLD3_PHASE_1,
  WORLD4_PHASE_1,
  WORLD5_PHASE_1,
  WORLD6_PHASE_1,
  WORLD7_PHASE_1,
  findCampaignStage,
  getCampaignStage,
  getCampaignWorld,
  getNextCampaignStage,
  getWorldNumberForLevel,
  resolveCampaignBootStage,
} from '../src/level/worlds';
import { FLOOR_GAP_W, FLOOR_Y, SAW_DISPLAY_H, TILE_SIZE, platformTopY } from '../src/level/coordinates';
import { PhysicsWorld } from '../src/physics/physicsWorld';
import { validateAndResolveWorldVolumes } from '../src/physics/validator';

describe('Canonical Multi-World Campaign Registry (Worlds 1–7)', () => {
  test('defines 7 canonical worlds and 35 unique campaign stages (7x5) while leaving World 1 untouched', () => {
    expect(CAMPAIGN_WORLDS.length).toBe(7);
    expect(CAMPAIGN_WORLDS.map((w) => w.number)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(CAMPAIGN_WORLDS.every((w) => w.phases.length === 5)).toBe(true);
    expect(ALL_CAMPAIGN_STAGES.length).toBe(35);

    const ids = ALL_CAMPAIGN_STAGES.map((s) => s.id);
    const codes = ALL_CAMPAIGN_STAGES.map((s) => s.phaseCode);
    expect(new Set(ids).size).toBe(35);
    expect(new Set(codes).size).toBe(35);
    const expectedCodes = [1, 2, 3, 4, 5, 6, 7].flatMap((w) => [1, 2, 3, 4, 5].map((p) => `${w}-${p}`));
    expect(codes).toEqual(expectedCodes);

    expect(WORLD_1_PHASES.length).toBe(5);
    expect(getNextWorld1Phase('00_sandbox_01')).toBeNull();
  });

  test('shares single source of truth with World 2–7 Studio STARTER_TEMPLATES', () => {
    const pairs = [
      ['canopy_glade_hollow', WORLD2_PHASE_1, 'custom_canopy_glade_hollow'],
      ['magma_basalt_caldera', WORLD3_PHASE_1, 'custom_magma_basalt_caldera'],
      ['cloudspire_skyway_heights', WORLD4_PHASE_1, 'custom_cloudspire_skyway_heights'],
      ['obsidian_keep_citadel', WORLD5_PHASE_1, 'custom_obsidian_keep_citadel'],
      ['frostbite_glacier_peaks', WORLD6_PHASE_1, 'custom_frostbite_glacier_peaks'],
      ['starlight_dreamspire', WORLD7_PHASE_1, 'custom_starlight_dreamspire'],
    ] as const;

    for (const [templateId, canonical, customId] of pairs) {
      const tpl = STARTER_TEMPLATES.find((t) => t.id === templateId);
      expect(tpl).toBeDefined();
      expect(tpl!.level.id).toBe(customId);
      expect({ ...tpl!.level, id: canonical.id }).toEqual(canonical);
    }
  });

  test('resolves ?stage=, ?world=, legacy indices, aliases, precedence & fallback cleanly', () => {
    // Exact phase codes
    for (const code of ['1-1', '1-2', '1-3', '1-4', '1-5', '2-1', '3-1', '4-1', '5-1', '6-1', '7-1']) {
      const res = resolveCampaignBootStage(code, null);
      expect(res.matched).toBe(true);
      expect(res.level.phaseCode).toBe(code);
    }

    // Legacy bare numeric stage indices map to World 1 phases 1..5
    expect(getCampaignStage('1').id).toBe('w1_p1');
    expect(getCampaignStage('3').phaseCode).toBe('1-3');
    expect(getCampaignStage('5').phaseCode).toBe('1-5');

    // Canonical stage IDs and world/biome/template aliases
    expect(findCampaignStage('w2_p1')?.phaseCode).toBe('2-1');
    expect(findCampaignStage('w5_p1')?.phaseCode).toBe('5-1');
    expect(findCampaignStage('obsidian_keep')?.phaseCode).toBe('5-1');
    expect(findCampaignStage('frostbite_glacier_peaks')?.phaseCode).toBe('6-1');
    expect(findCampaignStage('starlight_dreamspire')?.phaseCode).toBe('7-1');
    expect(findCampaignStage('whimsy')?.phaseCode).toBe('7-1');
    expect(findCampaignStage('custom_magma_basalt_caldera')?.phaseCode).toBe('3-1');

    // ?world= routing (numeric, wN, worldN, biome ID)
    expect(resolveCampaignBootStage(null, '1').level.phaseCode).toBe('1-1');
    expect(resolveCampaignBootStage(null, '2').level.phaseCode).toBe('2-1');
    expect(resolveCampaignBootStage(null, 'w3').level.phaseCode).toBe('3-1');
    expect(resolveCampaignBootStage(null, 'world4').level.phaseCode).toBe('4-1');
    expect(resolveCampaignBootStage(null, 'world-5').level.phaseCode).toBe('5-1');
    expect(resolveCampaignBootStage(null, 'frostbite_glacier').level.phaseCode).toBe('6-1');
    expect(resolveCampaignBootStage(null, '6').matched).toBe(true);
    expect(resolveCampaignBootStage(null, '7').level.phaseCode).toBe('7-1');
    expect(resolveCampaignBootStage(null, 'starlight_whimsy').level.phaseCode).toBe('7-1');

    // ?stage= takes precedence over ?world=
    expect(resolveCampaignBootStage('5-1', '2').level.phaseCode).toBe('5-1');
    expect(resolveCampaignBootStage('1-4', '6').level.phaseCode).toBe('1-4');

    // Unknown strings fall back cleanly to 1-1
    expect(resolveCampaignBootStage('99-9', '5')).toEqual({
      level: WORLD_1_PHASES[0],
      matched: false,
    });
    expect(resolveCampaignBootStage(null, 'nonexistent_world')).toEqual({
      level: WORLD_1_PHASES[0],
      matched: false,
    });
    expect(getCampaignWorld(5).biome).toBe('obsidian_keep');
    expect(getCampaignWorld('frostbite_glacier').number).toBe(6);
    expect(getWorldNumberForLevel(WORLD5_PHASE_1)).toBe(5);
    expect(getWorldNumberForLevel({ ...WORLD6_PHASE_1, world: undefined })).toBe(6);
    expect(getWorldNumberForLevel({ ...WORLD7_PHASE_1, world: undefined })).toBe(7);
  });

  test('chains getNextCampaignStage linearly from 1-1 through 7-5 -> null', () => {
    const chain: string[] = [];
    let cur = ALL_CAMPAIGN_STAGES[0];
    while (cur) {
      chain.push(cur.phaseCode || cur.id);
      const next = getNextCampaignStage(cur.id);
      if (!next) break;
      cur = next;
    }
    const expectedCodes = [1, 2, 3, 4, 5, 6, 7].flatMap((w) => [1, 2, 3, 4, 5].map((p) => `${w}-${p}`));
    expect(chain).toEqual(expectedCodes);
    expect(getNextCampaignStage('w7_p5')).toBeNull();
    expect(getNextCampaignStage('7-5')).toBeNull();
    expect(getNextCampaignStage('unknown')).toBeNull();
  });

  test('validates all 35 campaign stages with zero critical errors, soft-lock pockets, or physics issues', () => {
    for (const stage of ALL_CAMPAIGN_STAGES) {
      const store = new EditorStore(stage);
      const errors = store.validation.issues.filter((i) => i.severity === 'error');
      expect(errors).toEqual([]);
      expect(store.validation.issues).toEqual([]);

      const phys = PhysicsWorld.createSync(stage);
      try {
        const res = validateAndResolveWorldVolumes(stage, phys);
        expect(res.level.last_star).toBeDefined();
        expect({ phase: stage.phaseCode, overlaps: res.overlaps }).toEqual({
          phase: stage.phaseCode,
          overlaps: [],
        });
        expect({ phase: stage.phaseCode, reachabilityIssues: res.reachabilityIssues }).toEqual({
          phase: stage.phaseCode,
          reachabilityIssues: [],
        });
      } finally {
        phys.dispose();
      }
    }
  });

  test('AudioManager.setBiome prioritizes decode of already-cached stems across live biome switches', () => {
    const audio = new AudioManager({ muted: true, deferPreload: true });
    const internal = audio as unknown as {
      _ctx: { state: string; close: () => Promise<void> } | null;
      _gestureUnlocked: boolean;
      _rawCache: Map<string, ArrayBuffer>;
      _decodeQueue: string[];
      _enqueueDecode: (key: string, highPriority?: boolean) => void;
    };
    const enqueued: Array<{ key: string; high: boolean }> = [];
    internal._ctx = { state: 'running', close: () => Promise.resolve() };
    internal._gestureUnlocked = true;
    internal._rawCache.set('bgm_obsidian_keep', new ArrayBuffer(8));
    internal._rawCache.set('amb_obsidian_echo', new ArrayBuffer(8));
    internal._rawCache.set('bgm_frostbite_glacier', new ArrayBuffer(8));
    internal._rawCache.set('amb_frostbite_wind', new ArrayBuffer(8));
    internal._enqueueDecode = (key: string, highPriority = false) => {
      enqueued.push({ key, high: highPriority });
    };

    audio.setBiome('obsidian_keep');
    expect(enqueued).toContainEqual({ key: 'bgm_obsidian_keep', high: true });
    expect(enqueued).toContainEqual({ key: 'amb_obsidian_echo', high: true });

    enqueued.length = 0;
    audio.setBiome('frostbite_glacier');
    expect(enqueued).toContainEqual({ key: 'bgm_frostbite_glacier', high: true });
    expect(enqueued).toContainEqual({ key: 'amb_frostbite_wind', high: true });

    audio.dispose();
  });

  test('keeps all 30 Worlds 2–7 stages free of platform overlaps, buried saws, and axe-arch/collectible/gap collisions', () => {
    const showcaseStages = ALL_CAMPAIGN_STAGES.filter((s) => (s.world ?? 1) >= 2);
    for (const stage of showcaseStages) {
      const label = stage.phaseCode || stage.id;
      const plats = stage.platforms || [];

      // 1. No two platforms horizontally overlap on the same elevation span
      for (let i = 0; i < plats.length; i++) {
        const a = plats[i];
        const ax0 = a.x;
        const ax1 = a.x + Math.max(1, Math.round(a.tile_width ?? 1)) * TILE_SIZE;
        const ah = Math.max(1, Math.round(a.tile_height ?? 1));
        for (let j = i + 1; j < plats.length; j++) {
          const b = plats[j];
          const bx0 = b.x;
          const bx1 = b.x + Math.max(1, Math.round(b.tile_width ?? 1)) * TILE_SIZE;
          const bh = Math.max(1, Math.round(b.tile_height ?? 1));
          const xOverlap = ax0 < bx1 && bx0 < ax1;
          const sameSpan = ah === bh || Math.abs(ah - bh) <= 1;
          expect({ label, overlap: xOverlap && sameSpan, a, b }).toEqual({
            label,
            overlap: false,
            a,
            b,
          });
        }
      }

      // 2. Every circular saw sits cleanly on or above the floor surface
      for (const saw of stage.circular_saws || []) {
        expect({ label, sawY: saw.y, maxY: FLOOR_Y - SAW_DISPLAY_H }).toEqual({
          label,
          sawY: saw.y,
          maxY: saw.y <= FLOOR_Y - SAW_DISPLAY_H ? FLOOR_Y - SAW_DISPLAY_H : saw.y - 1,
        });
      }

      // 3. No coin or wonder coin overlaps an axe trap hub; no axe pier lands in a floor gap or th >= 2 platform
      const gaps = stage.floor_gaps || [];
      for (const trap of stage.axe_traps || []) {
        const cx = trap.pillar_x + 24;
        const cy = trap.y;
        for (const item of [...(stage.coins || []), ...(stage.wonder_coins || [])]) {
          const hitsHub = Math.abs(item.x - cx) < 36 && Math.abs(item.y - cy) < 36;
          expect({ label, hitsHub, item, trap }).toEqual({
            label,
            hitsHub: false,
            item,
            trap,
          });
        }
        for (const side of [-1, 1] as const) {
          const pierX = cx + side * 49;
          for (const g of gaps) {
            const inGap = pierX >= g && pierX <= g + FLOOR_GAP_W;
            expect({ label, inGap, pierX, gap: g, trap }).toEqual({
              label,
              inGap: false,
              pierX,
              gap: g,
              trap,
            });
          }
          for (const p of plats) {
            const px0 = p.x;
            const px1 = p.x + Math.max(1, Math.round(p.tile_width ?? 1)) * TILE_SIZE;
            const topY = platformTopY(Math.max(1, Math.round(p.tile_height ?? 1)));
            const hubInSolid = cx >= px0 && cx <= px1 && cy >= topY - 24;
            expect({ label, hubInSolid, cx, cy, plat: p, trap }).toEqual({
              label,
              hubInSolid: false,
              cx,
              cy,
              plat: p,
              trap,
            });
          }
        }
      }
    }
  });
});
