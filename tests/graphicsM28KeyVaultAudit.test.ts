import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { FLOOR_Y, platformTopY } from '../src/level/coordinates';
import { ALL_CAMPAIGN_STAGES } from '../src/level/worlds';

const REPO_ROOT = path.resolve(import.meta.dir, '..');
const PSWITCH_W = 28;
const PSWITCH_H = 20;

describe('Graphics Milestone 28 — Key Vault Grounding, Flora, Banner & Wind Clearance', () => {
  test('every P-Switch across all 35 official campaign stages sits flush on its supporting terrace or floor', () => {
    let checked = 0;
    for (const stage of ALL_CAMPAIGN_STAGES) {
      for (const sw of stage.p_switches ?? []) {
        checked++;
        const cx = sw.x + PSWITCH_W * 0.5;
        const swBottom = Number(sw.y ?? FLOOR_Y - PSWITCH_H) + PSWITCH_H;
        const terrace = (stage.platforms ?? []).find(
          (p) => cx >= p.x && cx <= p.x + p.tile_width * 48,
        );
        const expectedSurface = terrace ? platformTopY(terrace.tile_height) : FLOOR_Y;
        expect(swBottom).toBe(expectedSurface);
      }
    }
    expect(checked).toBeGreaterThanOrEqual(12);
  });

  test('World 7 Key Vault and Finale wind zones clear axe_traps[0] and keys[0]', () => {
    for (const code of ['7-4', '7-5']) {
      const stage = ALL_CAMPAIGN_STAGES.find((s) => s.phaseCode === code);
      expect(stage).toBeDefined();
      const windZones = (stage?.zones ?? []).filter((z) => z.kind === 'wind');
      expect(windZones.length).toBeGreaterThanOrEqual(1);
      const axe = stage?.axe_traps?.[0];
      const key = stage?.keys?.[0];
      expect(axe).toBeDefined();
      expect(key).toBeDefined();
      for (const z of windZones) {
        const zx0 = z.x;
        const zx1 = z.x + z.w;
        // Axe arch pier footprint spans roughly pillar_x ± 48px
        const overlapsAxe = zx0 < (axe!.pillar_x + 48) && zx1 > (axe!.pillar_x - 48);
        expect(overlapsAxe).toBe(false);
        // Key box spans x..x+22px
        const overlapsKey = zx0 < (key!.x + 22) && zx1 > key!.x;
        expect(overlapsKey).toBe(false);
      }
    }
  });

  test('worldBuilder.ts skips all Magma Tier-A flora near floor circular saws and separates Obsidian banners from torch sconces', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/render/worldBuilder.ts'), 'utf8');
    const magmaStart = src.indexOf('if (isMagmaBiome) {', src.indexOf('const tSlots ='));
    const magmaBody = src.slice(magmaStart, magmaStart + 650);
    expect(magmaBody).toContain('if (nearFloorSaw) continue;');

    const bannerStart = src.indexOf('obsidianBannerAnchors.push({ x: px +');
    expect(bannerStart).toBeGreaterThan(0);
    const bannerLine = src.slice(bannerStart, bannerStart + 90);
    expect(bannerLine).toContain('x: px + 1.78');
    expect(bannerLine).toContain('z: -7.42');
  });
});
