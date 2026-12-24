import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ALL_CAMPAIGN_STAGES } from '../src/level/worlds';
import { FLOOR_GAP_W, FLOOR_Y } from '../src/level/coordinates';
import { PhysicsWorld } from '../src/physics/physicsWorld';
import { cloneWorld1Phase } from '../src/editor/catalog';
import { analyzePacingByScreen, auditLevelReachability } from '../src/editor/pacingAnalyzer';
import { EditorStore, type GhostPoint } from '../src/editor/state';

function mkTrail(x0: number): GhostPoint[] {
  return [
    { x: x0, y: FLOOR_Y, vx: 120, vy: 0, onGround: true, wonder: false, t: 0 },
    { x: x0 + 60, y: FLOOR_Y - 24, vx: 150, vy: -80, onGround: false, wonder: false, t: 0.2 },
  ];
}

describe('Milestone 5 — Onion-Skin Ghosts & Physics Debug Colliders', () => {
  test('EditorStore.ghostHistory retains last 3 attempts and clears on setLevel', () => {
    const store = new EditorStore(cloneWorld1Phase('1-1'));
    store.setGhostTrail(mkTrail(10));
    store.setGhostTrail(mkTrail(20));
    store.setGhostTrail(mkTrail(30));
    store.setGhostTrail(mkTrail(40));
    expect(store.ghostHistory.length).toBe(3);
    expect(store.ghostHistory[0][0].x).toBe(20);
    expect(store.ghostHistory[2][0].x).toBe(40);

    store.setLevel(cloneWorld1Phase('1-2'));
    expect(store.ghostHistory.length).toBe(0);
    expect(store.ghostTrail.length).toBe(0);
  });

  test('PhysicsWorld.getDebugColliders returns static solid & enabled kinematic platform boxes', () => {
    const physics = PhysicsWorld.createSync(cloneWorld1Phase('1-1'));
    physics.registerKinematicBox('fp_dbg', 5, 3, 0, 1, 0.25, 0.8, 2);
    const cols = physics.getDebugColliders();
    expect(cols.some((c) => c.kind === 'solid')).toBe(true);
    expect(cols.some((c) => c.kind === 'platform')).toBe(true);
    physics.setColliderEnabled('fp_dbg', false);
    expect(physics.getDebugColliders().some((c) => c.kind === 'platform')).toBe(false);
    physics.dispose();
  });
});

describe('Milestone 5 — Pacing Analyzer & Reachability Audit', () => {
  test('analyzePacingByScreen produces per-screen action/hazard/reward curves', () => {
    const level = cloneWorld1Phase('1-1');
    const pts = analyzePacingByScreen(level);
    expect(pts.length).toBe(level.screen_count);
    expect(pts[0].screen).toBe(1);
    expect(pts.some((p) => p.intensity > 0)).toBe(true);
  });

  test('auditLevelReachability catches impossible unassisted gap and cliff true positives', () => {
    const level = cloneWorld1Phase('1-1');
    level.bridges = [];
    level.float_platforms = [];
    level.rails = [];
    level.tracks = [];
    level.bouncepads_small = [];
    level.bouncepads_medium = [];
    level.bouncepads_high = [];
    level.ladders = [];
    level.vines = [];
    level.ropes = [];
    level.wonder_buds = [];
    level.platforms = [
      { x: 960, tile_width: 2, tile_height: 5 }, // 240px sheer cliff with zero helpers
    ];
    // 10 contiguous 32px gaps -> 320px unassisted chasm
    level.floor_gaps = Array.from({ length: 10 }, (_, i) => 200 + i * FLOOR_GAP_W);

    const findings = auditLevelReachability(level);
    expect(findings.some((f) => f.kind === 'gap' && f.suggestion.length > 10)).toBe(true);
    expect(findings.some((f) => f.kind === 'cliff' && f.suggestion.length > 10)).toBe(true);
  });

  test('auditLevelReachability reports 0 false positives across all 35 official stages (1-1..7-5)', () => {
    expect(ALL_CAMPAIGN_STAGES.length).toBe(35);
    const flagged: Array<{ code: string; count: number; first?: string }> = [];
    for (const lvl of ALL_CAMPAIGN_STAGES) {
      const f = auditLevelReachability(lvl);
      if (f.length > 0) flagged.push({ code: lvl.phaseCode ?? lvl.id, count: f.length, first: f[0].message });
    }
    expect(flagged).toEqual([]);
  });

  test('preserves line-count caps', () => {
    expect(readFileSync(resolve('src/editor/chrome.ts'), 'utf8').split('\n').length).toBeLessThan(4500);
    expect(readFileSync(resolve('src/editor/canvas2d.ts'), 'utf8').split('\n').length).toBeLessThan(4800);
  });
});
