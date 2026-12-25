import { describe, expect, test } from 'bun:test';
import { ALL_CAMPAIGN_STAGES } from '../src/level/worlds';

describe('Graphics Milestone 31 — X-2 & X-3 Mid-Campaign Clearance Audit', () => {
  test('World 3 pillar/vine clears CRUMBLE float platform and mid coin clears swinging axe tip', () => {
    for (const code of ['3-2', '3-3', '3-4', '3-5']) {
      const s = ALL_CAMPAIGN_STAGES.find((st) => st.phaseCode === code);
      expect(s).toBeDefined();
      const pillar = s!.platforms.find((p) => p.surface === 'pillar');
      const crumble = s!.float_platforms.find((f) => f.mode === 'CRUMBLE');
      expect(pillar).toBeDefined();
      expect(crumble).toBeDefined();
      const pillarRight = pillar!.x + pillar!.tile_width * 48;
      expect(crumble!.x - pillarRight).toBeGreaterThanOrEqual(24);
      const vine = s!.vines[0];
      expect(vine).toBeDefined();
      expect(vine.x).toBe(pillar!.x + 8);
      if (s!.axe_traps.length > 0) {
        const axe = s!.axe_traps[0];
        const closeCoin = s!.coins.find((c) => Math.abs(c.x - axe.pillar_x) < 40 && Math.abs(c.y - axe.y) < 40);
        expect(closeCoin).toBeUndefined();
      }
    }
  });

  test('World 6 wonder_flower clears snow terrace edge and wonder_coin #1 clears spike_platform post', () => {
    for (const code of ['6-2', '6-3', '6-4', '6-5']) {
      const s = ALL_CAMPAIGN_STAGES.find((st) => st.phaseCode === code);
      expect(s).toBeDefined();
      const wf = s!.wonder_flower;
      expect(wf).toBeDefined();
      const terraceRight = s!.platforms.find((p) => p.x >= wf!.x && p.tile_height >= 1);
      expect(terraceRight).toBeDefined();
      // Wonder Flower center (wf.x + 13) clears terrace cliff edge by at least 42px
      expect(terraceRight!.x - (wf!.x + 13)).toBeGreaterThanOrEqual(42);

      const sp = s!.spike_platforms[0];
      const wc1 = s!.wonder_coins.find((c) => c.id === 1);
      if (sp && wc1) {
        const spRight = sp.x + Math.max(1, sp.tile_count ?? 2) * 16;
        expect(wc1.x - spRight).toBeGreaterThanOrEqual(24);
      }
    }
  });
});
