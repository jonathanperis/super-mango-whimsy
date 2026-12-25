import { describe, expect, test } from 'bun:test';
import {
  auditCampaignProgression,
  auditStageCraft,
} from '../.agents/skills/phase-design-craft/scripts/audit_campaign.mjs';
import { ALL_CAMPAIGN_STAGES } from '../src/level/worlds';

describe('Campaign 35-Stage Phase Design Craft & Progression Lock', () => {
  test('all 35 official stages pass every phase-design-craft gate with 0 errors and 0 warnings', () => {
    expect(ALL_CAMPAIGN_STAGES.length).toBe(35);
    const failures: Array<{ code: string; errors: string[]; warnings: string[] }> = [];
    for (const stage of ALL_CAMPAIGN_STAGES) {
      const res = auditStageCraft(stage);
      if (res.errors.length > 0 || res.warnings.length > 0) {
        failures.push({
          code: stage.phaseCode || stage.id,
          errors: res.errors,
          warnings: res.warnings,
        });
      }
    }
    expect(failures).toEqual([]);
  });

  test('all 7 worlds satisfy anti-clone distinctness, intra-world monotonic CDI (>= +3.0), and inter-world progression', () => {
    const prog = auditCampaignProgression(ALL_CAMPAIGN_STAGES);
    expect(prog.errors).toEqual([]);
    expect(prog.worldStats.length).toBe(7);

    for (let i = 1; i < prog.worldStats.length; i++) {
      const prev = prog.worldStats[i - 1];
      const cur = prog.worldStats[i];
      expect(cur.openCdi).toBeGreaterThan(prev.openCdi);
      expect(cur.closeCdi).toBeGreaterThan(prev.closeCdi);
      expect(cur.meanCdi).toBeGreaterThan(prev.meanCdi);
    }

    for (const w of prog.worldStats) {
      for (let i = 1; i < w.cdis.length; i++) {
        expect(w.cdis[i] - w.cdis[i - 1]).toBeGreaterThanOrEqual(3.0);
      }
    }
  });
});
