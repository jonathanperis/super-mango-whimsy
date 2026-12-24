import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import {
  createBlankLevel,
  decodeLevelShareCode,
  encodeLevelShareCode,
  normalizeLevelData,
} from '../src/level/codec';
import {
  EditorStore,
  ensureEntityUid,
  findEntityRefByUid,
  getEntityUid,
} from '../src/editor/state';

const ROOT = path.resolve(import.meta.dir, '..');

describe('Milestone 1: Modular Architecture, Stable Entity UIDs & Undo Dedup', () => {
  test('ensureEntityUid and findEntityRefByUid survive array deletions, reorders, and undo/redo', () => {
    const level = createBlankLevel({ id: 'uid_test', name: 'UID Stage' });
    const store = new EditorStore(level);

    const c0 = store.addEntity('coin', 160, 180)!;
    const c1 = store.addEntity('coin', 240, 160)!;
    const p0 = store.addEntity('platform_terrace', 320, 200)!;
    const gap = store.addEntity('floor_gap', 512, 252)!;

    const uid0 = store.ensureEntityUid(c0)!;
    const uid1 = store.ensureEntityUid(c1)!;
    const uidPlat = store.ensureEntityUid(p0)!;
    expect(uid0).toBeTruthy();
    expect(uid1).toBeTruthy();
    expect(uid0).not.toBe(uid1);
    expect(uidPlat).toBeTruthy();
    expect(store.ensureEntityUid(gap)).toBeNull();
    expect(store.ensureEntityUid({ kind: 'player_start', index: 0 })).toBe('player_start');
    expect(store.findRefByUid('player_start')).toEqual({ kind: 'player_start', index: 0 });

    // Deleting c0 shifts c1 from index 1 -> index 0; UID must still find c1 at its new index
    store.setSelection([c0]);
    expect(store.deleteSelection()).toBe(1);
    expect(store.findRefByUid(uid0)).toBeNull();
    const shifted = store.findRefByUid(uid1);
    expect(shifted).toEqual({ kind: 'coin', index: 0 });
    expect(store.level.coins[0].x).toBe(240);

    // Undo restores c0 and puts c1 back at index 1; UIDs track cleanly both ways
    expect(store.undo()).toBe(true);
    expect(findEntityRefByUid(store.level, uid0)).toEqual({ kind: 'coin', index: 0 });
    expect(findEntityRefByUid(store.level, uid1)).toEqual({ kind: 'coin', index: 1 });
    expect(store.redo()).toBe(true);
    expect(findEntityRefByUid(store.level, uid1)).toEqual({ kind: 'coin', index: 0 });
  });

  test('normalizeLevelData and share code codec preserve valid UIDs, drop malformed UIDs, and leave legacy levels untouched', async () => {
    const legacy = createBlankLevel({ id: 'legacy_no_uid', name: 'Legacy Stage' });
    legacy.coins.push({ x: 180, y: 160 });
    const normLegacy = normalizeLevelData(legacy);
    expect('uid' in normLegacy.coins[0]).toBe(false);
    expect(getEntityUid(normLegacy, { kind: 'coin', index: 0 })).toBeNull();

    const rawWithUids = createBlankLevel({ id: 'uid_codec', name: 'UID Codec' });
    rawWithUids.coins.push(
      { uid: 'cn_ab12', x: 180, y: 160 },
      { uid: 'bad uid with spaces!!', x: 220, y: 160 },
    );
    rawWithUids.float_platforms.push({
      uid: 'fp_99',
      mode: 'STATIC',
      x: 320,
      y: 180,
      tile_count: 3,
      rail_index: 0,
      t_offset: 0,
      speed: 0,
    });

    const norm = normalizeLevelData(rawWithUids);
    expect(norm.coins[0].uid).toBe('cn_ab12');
    expect(norm.coins[1].uid).toBeUndefined();
    expect(norm.float_platforms[0].uid).toBe('fp_99');

    const code = await encodeLevelShareCode(norm);
    const decoded = await decodeLevelShareCode(code);
    expect(decoded.coins[0].uid).toBe('cn_ab12');
    expect(decoded.coins[1].uid).toBeUndefined();
    expect(decoded.float_platforms[0].uid).toBe('fp_99');

    // Direct helper check on raw object
    const assigned = ensureEntityUid(decoded, { kind: 'coin', index: 1 });
    expect(assigned).toBeTruthy();
    expect(findEntityRefByUid(decoded, assigned!)).toEqual({ kind: 'coin', index: 1 });
  });

  test('EditorStore undo stack deduplicates identical consecutive snapshots', () => {
    const store = new EditorStore(createBlankLevel({ id: 'dedup_test' }));
    store.addEntity('coin', 160, 180);
    const snap = JSON.stringify(store.level);
    const prevLen = store.undoStack.length;
    (store as unknown as { _pushUndoSnapshot: (s: string, l?: string) => void })._pushUndoSnapshot(snap, 'No-op');
    (store as unknown as { _pushUndoSnapshot: (s: string, l?: string) => void })._pushUndoSnapshot(
      store.undoStack[store.undoStack.length - 1],
      'Duplicate',
    );
    expect(store.undoStack.length).toBe(prevLen + 1);
  });

  test('keeps modularized file sizes healthy and zero emoji/tofu codepoints in new modules', () => {
    const canvasLines = fs.readFileSync(path.join(ROOT, 'src/editor/canvas2d.ts'), 'utf8').split('\n').length;
    const chromeLines = fs.readFileSync(path.join(ROOT, 'src/editor/chrome.ts'), 'utf8').split('\n').length;
    expect(canvasLines).toBeLessThan(4800);
    expect(chromeLines).toBeLessThan(4500);

    const tofu = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
    for (const rel of [
      'src/editor/canvas/hitTest.ts',
      'src/editor/canvas/dragTools.ts',
      'src/editor/canvas/overlays.ts',
      'src/editor/viewport3dGizmos.ts',
    ]) {
      const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      expect(tofu.test(content)).toBe(false);
    }
  });
});
