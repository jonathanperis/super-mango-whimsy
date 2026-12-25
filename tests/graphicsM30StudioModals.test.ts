import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

describe('Graphics Milestone 30 — Steam Deck Studio Modals & Inspector Polish', () => {
  test('validatorModal.ts uses fluid-aware gap label instead of hardcoded water gaps', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/editor/modals/validatorModal.ts'), 'utf8');
    expect(src).toContain('resolveFluidGapStatsLabel(resolveLevelFluidKind(ctx.store.level))');
    expect(src).not.toContain('all water gaps');
  });

  test('shortcutsModal.ts uses wide modal shell and Studio Pro badge with non-wrapping keycaps', () => {
    const modalSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/editor/modals/shortcutsModal.ts'), 'utf8');
    expect(modalSrc).toContain("'smw-modal-wide'");
    expect(modalSrc).toContain('Studio Pro');
    expect(modalSrc).not.toContain('Wave 5 Pro');

    const css = fs.readFileSync(path.join(REPO_ROOT, 'src/editor/editor.css'), 'utf8');
    const kbdStart = css.indexOf('.smw-sc-row kbd {');
    expect(kbdStart).toBeGreaterThan(0);
    const kbdBlock = css.slice(kbdStart, kbdStart + 260);
    expect(kbdBlock).toContain('white-space: nowrap;');
    expect(kbdBlock).toContain('flex-shrink: 0;');
  });

  test('inspector.ts gives Course Name full width so long stage names do not clip mid-word', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/editor/inspector.ts'), 'utf8');
    expect(src).toContain("identitySec.appendChild(this._createMetaTextInput('name', 'Course Name'");
    expect(src).not.toContain("idPairTop.appendChild(this._createMetaTextInput('name'");
  });
});
