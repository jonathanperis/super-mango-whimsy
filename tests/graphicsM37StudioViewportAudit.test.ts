import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import {
  get2DBiomeVisualStyle,
  resolveBiomeEntityAccentColor,
  resolveBiomeEntityIconSvg,
} from '../src/editor/canvas/biomeStyle';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

describe('Graphics Milestone 37 — Studio Viewport Abyss Label & Dark-Biome Icon Contrast', () => {
  test('canvas2d.ts pins ABYSS · Y=300 label clear of vertical ruler across full course width', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/editor/canvas2d.ts'), 'utf8');
    const idx = src.indexOf("ctx.fillText('ABYSS · Y=300'");
    expect(idx).toBeGreaterThan(0);
    const block = src.slice(Math.max(0, idx - 420), idx + 80);
    expect(block).toContain('if (viewLeft < worldW - 80)');
    expect(block).toContain('this.getRulerMargins().left + 6');
    expect(block).toContain('Math.max(6, Math.ceil(viewLeft + leftPad))');
    expect(block).not.toContain('if (viewLeft < 140)');
  });

  test('magma_basalt icons and accents lift ultra-dark strokes/caps to capHi for dark Studio panel contrast', () => {
    const style = get2DBiomeVisualStyle('magma_basalt', 'lava');
    const svg = resolveBiomeEntityIconSvg('platform_terrace', 'magma_basalt', 'lava');
    expect(svg).toBeString();
    expect(svg!).toContain(`stroke="${style.capHi}"`);
    expect(svg!).not.toContain(`stroke="${style.capEdge}"`);

    const accent = resolveBiomeEntityAccentColor('platform_terrace', '#58C446', 'magma_basalt', 'lava');
    expect(accent).toBe(style.capHi);

    const pillarAccent = resolveBiomeEntityAccentColor('platform_pillar', '#D68049', 'magma_basalt', 'lava');
    expect(pillarAccent).toBe(style.capHi);
  });
});
