import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BRIDGE_TILE_W, FLOOR_GAP_W, FLOOR_Y, TILE_SIZE, platformTopY } from '../src/level/coordinates';
import { setPlatformBridgeForTest, resetPlatformBridge, type PlatformBridge } from '../src/platform/bridge';
import { cloneWorld1Phase } from '../src/editor/catalog';
import {
  applyPlaceCreateDrag,
  computeMagneticAutoConnect,
  isDragSizableKind,
  type PlaceDragContext,
} from '../src/editor/canvas/dragTools';
import { computeSharedInspectorFields } from '../src/editor/inspector';
import {
  CUSTOM_PREFABS_STORAGE_KEY,
  addCustomPrefab,
  deleteCustomPrefab,
  loadCustomPrefabs,
  renameCustomPrefab,
  renderPrefabThumbnailSvgDataUrl,
} from '../src/editor/customPrefabs';
import {
  buildCustomPrefabFromSelection,
  exportCustomPrefabJson,
  importCustomPrefabJson,
} from '../src/editor/customPrefabsUi';
import {
  STUDIO_LAYOUT_STORAGE_KEY,
  loadStudioLayoutPrefs,
  saveStudioLayoutPrefs,
} from '../src/editor/studioLayout';
import { EditorStore } from '../src/editor/state';

function createMemoryBridge(): PlatformBridge {
  const mem = new Map<string, string>();
  return {
    kind: 'web',
    isSteamBuild: false,
    isDesktop: false,
    allowExternalLinks: true,
    allowServiceWorker: true,
    getSteamEnvironment: async () => null,
    isDlcInstalled: async () => false,
    getUserProfile: async () => ({ displayName: 'Test', steamId: null }),
    readStorageSync: (k) => mem.get(k) ?? null,
    writeStorageSync: (k, v) => {
      mem.set(k, v);
    },
    removeStorageSync: (k) => {
      mem.delete(k);
    },
    flushCloudStorage: async () => true,
    getCloudStatus: async () => ({
      enabled: false,
      enabledForAccount: false,
      enabledForApp: false,
      files: [],
      totalBytes: 0,
      usedBytes: 0,
      quotaBytes: 0,
    }),
    getStatInt: async () => null,
    setStatInt: async () => false,
    incrementStatInt: async () => 0,
    storeStats: async () => false,
    isAchievementUnlocked: async () => false,
    unlockAchievement: async () => false,
    clearAchievement: async () => false,
    setRichPresence: async () => false,
    clearRichPresence: async () => false,
    openSteamOverlay: async () => false,
    getControllerType: async () => 'none',
    showGamepadTextInput: async () => null,
    showFloatingGamepadTextInput: async () => false,
    createShareLobby: async () => ({ ok: false, lobbyId: null, error: null }),
    leaveShareLobby: async () => false,
    readLobbyStage: async () => null,
    getAuthTicketHex: async () => null,
    publishWorkshopItem: async () => ({ ok: false, publishedFileId: null, needsLegalAgreement: false, error: null }),
    listSubscribedWorkshopItems: async () => [],
    queryWorkshopItems: async () => [],
    subscribeWorkshopItem: async () => false,
    unsubscribeWorkshopItem: async () => false,
    voteWorkshopItem: async () => false,
    getWorkshopItemState: async () => null,
    loadWorkshopItemContent: async () => null,
    exportProjectFile: async () => false,
    importProjectFile: async () => null,
    toggleFullscreen: async () => false,
    onSteamEvent: () => () => {},
    onWorkshopProgress: () => () => {},
  };
}

describe('Milestone 3 — Click-Drag Sizing & Magnetic Auto-Connect', () => {
  test('isDragSizableKind flags terrain, spans, climbables, and gaps', () => {
    for (const k of [
      'platform_terrace',
      'platform_pillar',
      'float_platform',
      'bridge',
      'rail',
      'spike_row',
      'spike_platform',
      'ladder',
      'vine',
      'rope',
      'floor_gap',
    ] as const) {
      expect(isDragSizableKind(k)).toBe(true);
    }
    expect(isDragSizableKind('coin')).toBe(false);
    expect(isDragSizableKind('spider')).toBe(false);
  });

  test('applyPlaceCreateDrag stretches platform, bridge, rail, spike_row, and floor_gap', () => {
    const store = new EditorStore(cloneWorld1Phase('1-1'));
    store.level.platforms = [];
    store.level.float_platforms = [];
    store.level.bridges = [];
    store.level.rails = [];
    store.level.spike_rows = [];
    store.level.floor_gaps = [];
    const snap = (v: number, alt: boolean) => (alt ? Math.round(v) : Math.round(v / 16) * 16);

    // platform_terrace drag 4x2 tiles
    store.beginTransaction();
    const pRef = store.addEntity('platform_terrace', 160, FLOOR_Y - 64, undefined, { selectNew: true });
    const pDrag: PlaceDragContext = {
      mode: 'place',
      kind: 'platform_terrace',
      ref: pRef,
      startX: 160,
      startY: FLOOR_Y - 64,
      lastX: 160,
      lastY: FLOOR_Y - 64,
      sized: false,
      badgeText: '',
    };
    applyPlaceCreateDrag(store, pDrag, { x: 160 + 4 * TILE_SIZE, y: FLOOR_Y - 2 * TILE_SIZE + 16 }, false, snap);
    store.commitTransaction('Create Platform');
    expect(pDrag.sized).toBe(true);
    expect(store.level.platforms?.[0].tile_width).toBe(4);
    expect(pDrag.badgeText).toContain('4x');

    // floor_gap drag 3 contiguous slots
    store.beginTransaction();
    const gDrag: PlaceDragContext = {
      mode: 'place',
      kind: 'floor_gap',
      ref: null,
      startX: 320,
      startY: FLOOR_Y,
      lastX: 320,
      lastY: FLOOR_Y,
      sized: false,
      badgeText: '',
      baseFloorGaps: [],
    };
    applyPlaceCreateDrag(store, gDrag, { x: 320 + FLOOR_GAP_W * 2, y: FLOOR_Y }, false, snap);
    store.commitTransaction('Create Gaps');
    expect(store.level.floor_gaps?.length).toBe(3);
    expect(gDrag.badgeText).toContain('3 gaps');
  });

  test('computeMagneticAutoConnect snaps bridge between ledges and ladder flush to FLOOR_Y', () => {
    const level = cloneWorld1Phase('1-1');
    const topY = platformTopY(2);
    level.platforms = [
      { x: 100, tile_width: 2, tile_height: 2 },
      { x: 100 + 2 * TILE_SIZE + 4 * BRIDGE_TILE_W + 6, tile_width: 2, tile_height: 2 },
    ];
    level.float_platforms = [];

    const rightOfFirst = 100 + 2 * TILE_SIZE;
    const bridgeSnap = computeMagneticAutoConnect(level, 'bridge', rightOfFirst + 10, topY + 6, 4 * BRIDGE_TILE_W);
    expect(bridgeSnap?.x).toBe(rightOfFirst);
    expect(bridgeSnap?.y).toBe(topY);
    expect(bridgeSnap?.brick_count).toBe(4);

    const ladderSnap = computeMagneticAutoConnect(level, 'ladder', 120, topY + 8, FLOOR_Y - topY - 4);
    expect(ladderSnap?.y).toBe(topY);
    expect(ladderSnap?.tile_count).toBeGreaterThanOrEqual(1);
  });
});

describe('Milestone 3 — Shared-Property Batch Inspector & Atomic Undo', () => {
  test('computeSharedInspectorFields detects Mixed vs common values and batchUpdateEntities undoes atomically', () => {
    const store = new EditorStore(cloneWorld1Phase('1-1'));
    store.level.float_platforms = [
      { mode: 'STATIC', x: 120, y: 180, tile_count: 3, rail_index: 0, t_offset: 0, speed: 1, channel: 1 },
      { mode: 'STATIC', x: 320, y: 180, tile_count: 5, rail_index: 0, t_offset: 0, speed: 1, channel: 2 },
    ];
    const refs = [
      { kind: 'float_platform' as const, index: 0 },
      { kind: 'float_platform' as const, index: 1 },
    ];
    const fields = computeSharedInspectorFields(store.level, refs);
    const channelField = fields.find((f) => f.spec.path === 'channel');
    const yField = fields.find((f) => f.spec.path === 'y');
    expect(channelField?.mixed).toBe(true);
    expect(yField?.mixed).toBe(false);
    expect(yField?.commonValue).toBe(180);

    const updated = store.batchUpdateEntities(refs, { channel: 1, tile_count: 4 }, 'Batch Edit Platforms');
    expect(updated).toBe(2);
    expect(store.level.float_platforms[0].channel).toBe(1);
    expect(store.level.float_platforms[1].channel).toBe(1);
    expect(store.level.float_platforms[0].tile_count).toBe(4);
    expect(store.level.float_platforms[1].tile_count).toBe(4);

    // One atomic undo restores both entities
    expect(store.undo()).toBe(true);
    expect(store.level.float_platforms[0].tile_count).toBe(3);
    expect(store.level.float_platforms[1].tile_count).toBe(5);
    expect(store.level.float_platforms[1].channel).toBe(2);
  });
});

describe('Milestone 3 — Custom Prefabs & Studio Layout Persistence', () => {
  test('custom prefab save/load/rename/export/import/stamp/delete round-trip via PlatformBridge', () => {
    const bridge = createMemoryBridge();
    setPlatformBridgeForTest(bridge);
    try {
      const store = new EditorStore(cloneWorld1Phase('1-1'));
      store.level.coins = [
        { x: 200, y: 150 },
        { x: 240, y: 150 },
      ];
      store.level.float_platforms = [
        { mode: 'STATIC', x: 180, y: 190, tile_count: 3, rail_index: 0, t_offset: 0, speed: 1 },
      ];
      const refs = [
        { kind: 'coin' as const, index: 0 },
        { kind: 'coin' as const, index: 1 },
        { kind: 'float_platform' as const, index: 0 },
      ];
      const entry = buildCustomPrefabFromSelection(store.level, refs, 'Coin Shelf');
      expect(entry).not.toBeNull();
      expect(entry!.entityCount).toBe(3);
      expect(entry!.thumbnailDataUrl.startsWith('data:image/svg+xml')).toBe(true);

      const thumb = renderPrefabThumbnailSvgDataUrl(entry!.items, entry!.widthPx, entry!.heightPx);
      expect(thumb).toContain('svg');

      addCustomPrefab(entry!, bridge);
      expect(loadCustomPrefabs(bridge).length).toBe(1);
      expect(bridge.readStorageSync(CUSTOM_PREFABS_STORAGE_KEY)).not.toBeNull();

      renameCustomPrefab(entry!.id, 'Gold Shelf', bridge);
      expect(loadCustomPrefabs(bridge)[0].name).toBe('Gold Shelf');

      const json = exportCustomPrefabJson(loadCustomPrefabs(bridge)[0]);
      const imported = importCustomPrefabJson(json, bridge);
      expect(imported?.name).toBe('Gold Shelf');
      expect(loadCustomPrefabs(bridge).length).toBe(2);

      // Stamp custom prefab into EditorStore inside single undo entry
      const stamped = store.stampPrefab(entry!.id, 520, FLOOR_Y);
      expect(stamped.length).toBe(3);
      expect(store.level.coins.length).toBe(4);
      expect(store.level.float_platforms.length).toBe(2);
      expect(store.undo()).toBe(true);
      expect(store.level.coins.length).toBe(2);
      expect(store.level.float_platforms.length).toBe(1);

      deleteCustomPrefab(entry!.id, bridge);
      expect(loadCustomPrefabs(bridge).length).toBe(1);
    } finally {
      resetPlatformBridge();
    }
  });

  test('studio layout persistence round-trips cleanly via PlatformBridge', () => {
    const bridge = createMemoryBridge();
    const saved = saveStudioLayoutPrefs(
      { splitRatio: 0.62, leftCollapsed: true, showRulers: false, direct3dEdit: false },
      bridge,
    );
    expect(saved.splitRatio).toBeCloseTo(0.62, 4);
    expect(bridge.readStorageSync(STUDIO_LAYOUT_STORAGE_KEY)).not.toBeNull();

    const loaded = loadStudioLayoutPrefs(bridge);
    expect(loaded.splitRatio).toBeCloseTo(0.62, 4);
    expect(loaded.leftCollapsed).toBe(true);
    expect(loaded.rightCollapsed).toBe(false);
    expect(loaded.showRulers).toBe(false);
    expect(loaded.direct3dEdit).toBe(false);
  });

  test('preserves chrome.ts and canvas2d.ts line-count caps', () => {
    const chromeLines = readFileSync(resolve('src/editor/chrome.ts'), 'utf8').split('\n').length;
    const canvasLines = readFileSync(resolve('src/editor/canvas2d.ts'), 'utf8').split('\n').length;
    expect(chromeLines).toBeLessThan(4500);
    expect(canvasLines).toBeLessThan(4800);
  });
});
