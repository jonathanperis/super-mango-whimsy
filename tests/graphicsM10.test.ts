import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { WorldInteractionField } from '../src/render/interactionField';
import { getBiomeTheme } from '../src/themes/registry';
import { ParticleSystem } from '../src/gameplay/particles';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

describe('Graphics Milestone 10 — Ambient biome atmospheres, wet shorelines & fish ripples', () => {
  test('stampImpulse with recenter=false preserves player window and stamps in-bounds ripples', () => {
    const field = new WorldInteractionField();
    try {
      field.stampPlayer(5.0, 0.2, 0.0, 1.0, 0.5, 0.0, 1 / 60);
      const minXBefore = field.getWindowMinX();

      // Distant splash must NOT recenter the window away from Mango
      field.stampImpulse(40.0, 0.0, 2.0, 0.9, false);
      expect(field.getWindowMinX()).toBeCloseTo(minXBefore, 5);

      // In-bounds splash records a ripple without shifting the window
      field.stampImpulse(7.5, 0.0, 2.0, 0.95, false);
      expect(field.getWindowMinX()).toBeCloseTo(minXBefore, 5);
      expect(field.sampleAtWorld(8.4, 0.0).ripple).toBeGreaterThan(0.1);
    } finally {
      field.dispose();
    }
  });

  test('ParticleSystem.setBiomeTheme drives distinct vertical drift speeds per biome and restores Meadow', () => {
    const count = 8;
    const pollen = Array.from({ length: count }, (_, i) => ({
      speedX: 0.1 + i * 0.01,
      baseScale: 0.08,
      dayOpacity: 0.55,
      kind: i === 0 ? 2.0 : i % 2 === 0 ? 1.0 : 0.0,
      dr: 1.0,
      dg: 0.9,
      db: 0.6,
    }));
    const mock = {
      _pollen: pollen,
      _pollenGeo: {
        dayCol: new Float32Array(count * 3),
        seedPos: new Float32Array(count * 4),
        seedStyle: new Float32Array(count * 4),
        dayColAttr: { needsUpdate: false },
        seedPosAttr: { needsUpdate: false },
        seedStyleAttr: { needsUpdate: false },
      },
      _activeDustPalette: [],
    };
    const apply = ParticleSystem.prototype.setBiomeTheme.bind(mock as any);

    apply(getBiomeTheme('magma_basalt'));
    expect(mock._pollenGeo.seedStyle[3]).toBeGreaterThan(0.4); // rising embers
    expect(mock._pollenGeo.seedStyle[2]).not.toBe(2.0); // no meadow butterfly

    apply(getBiomeTheme('frostbite_glacier'));
    expect(mock._pollenGeo.seedStyle[3]).toBeLessThan(-0.3); // falling diamond-dust snow

    apply(getBiomeTheme('cloudspire_skyway'));
    expect(mock._pollenGeo.seedPos[3]).toBeGreaterThanOrEqual(0.42); // breezy sky wisps

    apply(getBiomeTheme('starlight_whimsy'));
    expect(Math.abs(mock._pollenGeo.seedStyle[3])).toBeGreaterThan(0.05); // starlight drift

    apply(getBiomeTheme('sunpetal_meadow'));
    expect(mock._pollenGeo.seedStyle[3]).toBe(0); // exact World 1 restore
    expect(mock._pollenGeo.seedStyle[2]).toBe(2.0); // meadow butterfly restored
    expect(mock._pollenGeo.seedPos[3]).toBeCloseTo(0.1, 5);
  });

  test('enemies.ts stamps non-recentering ripples on fish breach/plunge and dioramaScene deepens wet shorelines', () => {
    const enemiesSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/gameplay/entities/enemies.ts'), 'utf8');
    expect(enemiesSrc).toContain('sharedInteractionField.stampImpulse(splashPos.x, 0.0, 1.8, 0.85, false)');
    expect(enemiesSrc).toContain('sharedInteractionField.stampImpulse(splashPos.x, 0.0, 2.0, 0.95, false)');

    const dioramaSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/render/dioramaScene.ts'), 'utf8');
    expect(dioramaSrc).toContain('cWet * 0.84');
    expect(dioramaSrc).toContain('cWet * 0.30');
  });
});
