import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('Wave 42b hotfix: GPU skin/tangent buffer preservation on in-place morph updates', () => {
  for (const rel of ['src/web-blood/fletch/bridge.mjs', 'src/web-blood/fletch/webgl2.mjs']) {
    test(`${rel} only destroys tbuf/sbuf on in-place syncMeshes when vertCount changes`, () => {
      const src = readFileSync(resolve(import.meta.dir, '..', rel), 'utf8');
      expect(src).toContain('const nextVc = m.vertCount >>> 0;');
      expect(src).toContain('if (entry.tbuf && entry.tVertCount !== nextVc)');
      expect(src).toContain('if (entry.sbuf && entry.sVertCount !== nextVc)');
      // Ensure old unconditional in-place destruction cannot sneak back in.
      expect(src).not.toMatch(/if \(entry\.sbuf\) \{\s*(?:entry\.sbuf\.destroy|gl\.deleteBuffer\(entry\.sbuf\))/);
    });
  }
});
