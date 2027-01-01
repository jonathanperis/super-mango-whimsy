import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dir, '..');

describe('GLSL / WGSL static lint (no inverted smoothstep edges)', () => {
  test('zero inverted numeric or offset-variable smoothstep(hi, lo, x) calls in blood/pkg/mango_render/shaders.blood', () => {
    const numRe = /smoothstep\(\s*([+-]?\d*\.?\d+)\s*,\s*([+-]?\d*\.?\d+)\s*,/g;
    const varOffsetRe = /smoothstep\(\s*([A-Za-z_]\w*)\s*([+-])\s*(\d*\.?\d+)\s*,\s*\1\s*([+-])\s*(\d*\.?\d+)\s*,/g;
    const file = path.join(ROOT, 'blood/pkg/mango_render/shaders.blood');
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    const offenders: string[] = [];

    lines.forEach((line, idx) => {
      let m: RegExpExecArray | null;
      numRe.lastIndex = 0;
      while ((m = numRe.exec(line)) !== null) {
        const lo = Number.parseFloat(m[1]);
        const hi = Number.parseFloat(m[2]);
        if (lo >= hi) offenders.push(`shaders.blood:${idx + 1}: ${m[0]}`);
      }
      varOffsetRe.lastIndex = 0;
      while ((m = varOffsetRe.exec(line)) !== null) {
        const lo = (m[2] === '-' ? -1 : 1) * Number.parseFloat(m[3]);
        const hi = (m[4] === '-' ? -1 : 1) * Number.parseFloat(m[5]);
        if (lo >= hi) offenders.push(`shaders.blood:${idx + 1}: ${m[0]}`);
      }
    });

    expect(offenders).toEqual([]);
  });
});
