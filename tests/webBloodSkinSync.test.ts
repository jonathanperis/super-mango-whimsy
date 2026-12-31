import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('Wave 42b hotfix: GPU skin/tangent buffer preservation on in-place morph updates', () => {
  for (const rel of ['src/web-blood/fletch/bridge.mjs', 'src/web-blood/fletch/webgl2.mjs']) {
    test(`${rel} only destroys tbuf/sbuf on in-place syncMeshes when vertCount changes`, () => {
      const src = readFileSync(resolve(import.meta.dir, '..', rel), 'utf8');
      // Scope unconditional-destruction check strictly to the in-place syncMeshes block
      // (syncSkins3D realloc intentionally destroys & recreates sbuf when byteLength grows).
      const start = src.indexOf('if (entry && entry.gen === m.gen && vBytes <= entry.vCap && iBytes <= entry.iCap)');
      expect(start).toBeGreaterThan(-1);
      const block = src.slice(start, start + 900);
      expect(block).toContain('const nextVc = m.vertCount >>> 0;');
      expect(block).toContain('if (entry.tbuf && entry.tVertCount !== nextVc)');
      expect(block).toContain('if (entry.sbuf && entry.sVertCount !== nextVc)');
      expect(block).not.toMatch(/if \(entry\.tbuf\) \{\s*(?:entry\.tbuf\.destroy|gl\.deleteBuffer\(entry\.tbuf\))/);
      expect(block).not.toMatch(/if \(entry\.sbuf\) \{\s*(?:entry\.sbuf\.destroy|gl\.deleteBuffer\(entry\.sbuf\))/);
    });
  }
});
