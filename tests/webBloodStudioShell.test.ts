import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

function resolveLocalImport(fromFile: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null;
  const base = path.resolve(path.dirname(fromFile), spec);
  const candidates = [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, path.join(base, 'index.ts')];
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

describe('PR34 Blood Studio Shell Isolation & Action Parity', () => {
  const studioEntry = path.join(REPO_ROOT, 'src', 'web-blood', 'studioShell.ts');
  const studioSrc = fs.readFileSync(studioEntry, 'utf8');

  test('src/web-blood/studioShell.ts has zero transitive Three.js imports', () => {
    const visited = new Set<string>();
    const threeHits: string[] = [];

    const visit = (filePath: string) => {
      if (visited.has(filePath)) return;
      visited.add(filePath);
      const src = fs.readFileSync(filePath, 'utf8');
      for (const m of src.matchAll(/(?:import|export)\s+(type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]|import\(['"]([^'"]+)['"]\)/g)) {
        if (m[1]) continue;
        const spec = m[2] || m[3];
        if (!spec) continue;
        if (/^three($|\/)/.test(spec)) {
          threeHits.push(`${path.relative(REPO_ROOT, filePath)} -> ${spec}`);
          continue;
        }
        const resolved = resolveLocalImport(filePath, spec);
        if (resolved) visit(resolved);
      }
    };

    visit(studioEntry);
    expect(visited.size).toBeGreaterThan(5);
    expect(threeHits).toEqual([]);
  });

  test('wires core zero-Three.js StudioHostActions handlers', () => {
    const requiredActions = [
      'onEditHerePlaytest',
      'onCycleSlowMo',
      'onStepSingleFrame',
      'onToggleFullscreenPlay',
      'onToggleWonderPreview',
      'onLayoutChange',
      'onSaveCustomPrefab',
      'onExportShareCardPng',
      'onEntityAudioCue',
      'isCurrentStageVerified',
      'getClearCheckStatus',
      'onStartClearCheckSegment',
      'onPlayCoursePack',
      'onPackRunnerAction',
    ];
    for (const key of requiredActions) {
      expect(studioSrc.includes(`${key}:`)).toBe(true);
    }
  });
});
