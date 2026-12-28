import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dir, '..');

function walkTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTsFiles(full));
    else if (full.endsWith('.ts')) out.push(full);
  }
  return out;
}

describe('GLSL static lint (no inverted smoothstep edges)', () => {
  test('zero inverted numeric or offset-variable smoothstep(hi, lo, x) calls across src/render and src/gameplay', () => {
    const numRe = /smoothstep\(\s*([+-]?\d*\.?\d+)\s*,\s*([+-]?\d*\.?\d+)\s*,/g;
    const varOffsetRe = /smoothstep\(\s*([A-Za-z_]\w*)\s*([+-])\s*(\d*\.?\d+)\s*,\s*\1\s*([+-])\s*(\d*\.?\d+)\s*,/g;
    const offenders: string[] = [];

    for (const sub of ['src/render', 'src/gameplay']) {
      for (const file of walkTsFiles(path.join(ROOT, sub))) {
        const rel = path.relative(ROOT, file);
        const lines = fs.readFileSync(file, 'utf8').split('\n');
        lines.forEach((line, idx) => {
          let m: RegExpExecArray | null;
          numRe.lastIndex = 0;
          while ((m = numRe.exec(line)) !== null) {
            const lo = Number.parseFloat(m[1]);
            const hi = Number.parseFloat(m[2]);
            if (lo >= hi) offenders.push(`${rel}:${idx + 1}: ${m[0]}`);
          }
          varOffsetRe.lastIndex = 0;
          while ((m = varOffsetRe.exec(line)) !== null) {
            const lo = (m[2] === '-' ? -1 : 1) * Number.parseFloat(m[3]);
            const hi = (m[4] === '-' ? -1 : 1) * Number.parseFloat(m[5]);
            if (lo >= hi) offenders.push(`${rel}:${idx + 1}: ${m[0]}`);
          }
        });
      }
    }

    expect(offenders).toEqual([]);
  });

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
