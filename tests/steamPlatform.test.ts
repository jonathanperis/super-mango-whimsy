import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import os from 'node:os';
import {
  loadJsonStorage,
  loadRawStorage,
  removeStorageItem,
  saveJsonStorage,
  saveRawStorage,
} from '../src/core/storage';
import {
  EDITOR_DRAFT_STORAGE_KEY,
  clearAutosaveDraft,
  saveAutosaveDraft,
  createBlankLevel,
} from '../src/level/codec';
import {
  getPlatformBridge,
  isSteamBuild,
  resetPlatformBridge,
  shouldRegisterServiceWorker,
  shouldShowExternalLinks,
  type DesktopBridgeGlobals,
} from '../src/platform/bridge';

const ROOT = path.resolve(import.meta.dir, '..');
const origWindow = (globalThis as { window?: unknown }).window;

function installMockWindow(opts: {
  steamMode?: boolean;
  desktop?: DesktopBridgeGlobals;
} = {}) {
  const backing = new Map<string, string>();
  const mockLocalStorage = {
    getItem(k: string) {
      return backing.has(k) ? backing.get(k)! : null;
    },
    setItem(k: string, v: string) {
      backing.set(k, String(v));
    },
    removeItem(k: string) {
      backing.delete(k);
    },
  };
  const win: Record<string, unknown> = {
    localStorage: mockLocalStorage,
    location: { pathname: '/editor/' },
  };
  if (opts.steamMode) win.__SMW_STEAM_MODE__ = true;
  if (opts.desktop) win.__SMW_DESKTOP__ = opts.desktop;
  (globalThis as { window?: unknown }).window = win;
  resetPlatformBridge();
  return backing;
}

afterEach(() => {
  resetPlatformBridge();
  if (origWindow === undefined) {
    delete (globalThis as { window?: unknown }).window;
  } else {
    (globalThis as { window?: unknown }).window = origWindow;
  }
});

describe('Phase 0 Steam PlatformBridge & Lean Build Config', () => {
  test('uses web localStorage adapter by default with external links and SW enabled', () => {
    const backing = installMockWindow();
    const bridge = getPlatformBridge();

    expect(bridge.kind).toBe('web');
    expect(bridge.isSteamBuild).toBe(false);
    expect(bridge.isDesktop).toBe(false);
    expect(isSteamBuild()).toBe(false);
    expect(shouldShowExternalLinks()).toBe(true);
    expect(shouldRegisterServiceWorker()).toBe(true);

    saveRawStorage('raw_key', 'hello');
    expect(loadRawStorage('raw_key')).toBe('hello');
    expect(backing.get('raw_key')).toBe('hello');

    saveJsonStorage('json_key', { count: 42 });
    expect(loadJsonStorage('json_key', { count: 0 })).toEqual({ count: 42 });

    removeStorageItem('raw_key');
    expect(loadRawStorage('raw_key')).toBeNull();
    expect(backing.has('raw_key')).toBe(false);
  });

  test('disables external donation links and SW registration in static Steam mode', () => {
    installMockWindow({ steamMode: true });
    const bridge = getPlatformBridge();

    expect(bridge.kind).toBe('web');
    expect(isSteamBuild()).toBe(true);
    expect(shouldShowExternalLinks()).toBe(false);
    expect(shouldRegisterServiceWorker()).toBe(false);
  });

  test('routes storage mirror, draft clearing, and Steamworks hooks through DesktopBridgeGlobals', async () => {
    const ipcStore = new Map<string, string>();
    const calls: string[] = [];

    const desktop: DesktopBridgeGlobals = {
      initialStorage: { seeded: '"ok"' },
      readKey: (key) => {
        calls.push(`read:${key}`);
        return ipcStore.get(key) ?? null;
      },
      writeKey: (key, serialized) => {
        calls.push(`write:${key}`);
        ipcStore.set(key, serialized);
      },
      removeKey: (key) => {
        calls.push(`remove:${key}`);
        ipcStore.delete(key);
      },
      flushCloud: async () => {
        calls.push('flushCloud');
        return true;
      },
      getUserProfile: async () => ({ steamId: '76561198000000001', displayName: 'MangoMaker', language: 'english' }),
      unlockAchievement: async (id) => {
        calls.push(`ach:${id}`);
        return true;
      },
      setRichPresence: async (k, v) => {
        calls.push(`rp:${k}=${v}`);
        return true;
      },
      showGamepadTextInput: async (opts) => {
        calls.push(`kbd:${opts.description}`);
        return 'Starlight Keep';
      },
      publishWorkshopItem: async (payload) => {
        calls.push(`pub:${payload.title}`);
        return { ok: true, publishedFileId: '99887766' };
      },
      listSubscribedWorkshopItems: async () => [
        {
          publishedFileId: '99887766',
          title: 'Starlight Keep',
          description: 'Test stage',
          authorName: 'MangoMaker',
          tags: ['starlight_whimsy'],
          subscribed: true,
        },
      ],
      exportProjectFile: async (filename) => {
        calls.push(`export:${filename}`);
        return true;
      },
    };

    const webBacking = installMockWindow({ desktop });
    const bridge = getPlatformBridge();

    expect(bridge.kind).toBe('steam-desktop');
    expect(bridge.isSteamBuild).toBe(true);
    expect(bridge.isDesktop).toBe(true);
    expect(shouldShowExternalLinks()).toBe(false);
    expect(shouldRegisterServiceWorker()).toBe(false);

    // Hydrated synchronously from initialStorage
    expect(loadJsonStorage('seeded', '')).toBe('ok');

    // Writes/removes bypass window.localStorage completely
    saveAutosaveDraft(createBlankLevel({ id: 'steam_draft', name: 'Steam Draft' }));
    expect(webBacking.has(EDITOR_DRAFT_STORAGE_KEY)).toBe(false);
    expect(ipcStore.has(EDITOR_DRAFT_STORAGE_KEY)).toBe(true);

    clearAutosaveDraft();
    expect(ipcStore.has(EDITOR_DRAFT_STORAGE_KEY)).toBe(false);
    expect(calls).toContain(`remove:${EDITOR_DRAFT_STORAGE_KEY}`);

    // Steamworks hooks pass through cleanly
    expect((await bridge.getUserProfile())?.displayName).toBe('MangoMaker');
    expect(await bridge.flushCloudStorage()).toBe(true);
    expect(await bridge.unlockAchievement('FIRST_VERIFIED_STAGE')).toBe(true);
    expect(await bridge.setRichPresence('status', 'Building in Studio')).toBe(true);
    expect(await bridge.showGamepadTextInput({ description: 'Stage Name' })).toBe('Starlight Keep');
    expect(
      await bridge.publishWorkshopItem({
        title: 'Starlight Keep',
        description: 'Workshop test',
        tags: ['starlight_whimsy'],
        contentJson: '{}',
      }),
    ).toEqual({ ok: true, publishedFileId: '99887766' });
    expect((await bridge.listSubscribedWorkshopItems()).length).toBe(1);
    expect(await bridge.exportProjectFile('starlight.smwlevel', '{}')).toBe(true);
  });

  test('declares build:steam script, dist-steam pruning config, and locked architecture doc', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts['build:steam']).toBe('vite build --mode steam');

    const viteSrc = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');
    expect(viteSrc).toContain("mode === 'steam'");
    expect(viteSrc).toContain("'dist-steam'");
    expect(viteSrc).toContain('__SMW_STEAM_MODE__');
    expect(viteSrc).toContain("id.includes('/src/platform/')");

    const planDocPath = path.join(ROOT, 'docs/steam-edition-plan.md');
    expect(fs.existsSync(planDocPath)).toBe(true);
    const planDoc = fs.readFileSync(planDocPath, 'utf8');
    expect(planDoc).toContain('Stripped Electron + `steamworks.js`');
    expect(planDoc).toContain('Editor-First');
    expect(planDoc).toContain('35');
  });

  test('transitions repository license to proprietary UNLICENSED and isolates desktop deps', () => {
    const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
      license: string;
      dependencies: Record<string, string>;
      scripts: Record<string, string>;
    };
    expect(rootPkg.license).toBe('UNLICENSED');
    expect(Object.keys(rootPkg.dependencies)).toEqual(['three']);
    expect(rootPkg.scripts['steam:smoke']).toContain('desktop');
    expect(rootPkg.scripts['steam:pack:linux']).toContain('desktop');

    const licenseText = fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8');
    expect(licenseText).toContain('All rights reserved.');
    expect(licenseText).not.toContain('Permission is hereby granted, free of charge');

    const desktopPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'desktop/package.json'), 'utf8')) as {
      license: string;
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
      build: { asarUnpack: string[]; afterPack: string; extraResources: Array<{ from: string; to: string }> };
    };
    expect(desktopPkg.license).toBe('UNLICENSED');
    expect(desktopPkg.dependencies['steamworks.js']).toBeDefined();
    expect(desktopPkg.devDependencies.electron).toBeDefined();
    expect(desktopPkg.build.afterPack).toBe('./scripts/prune-locales.cjs');
    expect(desktopPkg.build.asarUnpack).toContain('**/*.node');
    expect(desktopPkg.build.extraResources[0]).toEqual({ from: '../dist-steam', to: 'dist-steam' });
  });

  test('cloudStore, workshopBridge, and prune-locales operate cleanly offline', async () => {
    const require = createRequire(import.meta.url);
    const { createCloudStore } = require(path.join(ROOT, 'desktop/src/cloudStore.cjs')) as {
      createCloudStore: (opts: { baseDir: string }) => {
        loadAllSync: () => Record<string, string>;
        readKey: (k: string) => string | null;
        writeKey: (k: string, v: string) => void;
        removeKey: (k: string) => void;
        flushCloud: () => Promise<boolean>;
      };
    };
    const { createWorkshopBridge } = require(path.join(ROOT, 'desktop/src/workshopBridge.cjs')) as {
      createWorkshopBridge: (opts: { baseDir: string }) => {
        publishItem: (p: Record<string, unknown>) => Promise<{ ok: boolean; publishedFileId?: string }>;
        queryItems: (q?: Record<string, unknown>) => Promise<Array<{ publishedFileId: string; votesUp: number; subscribed: boolean }>>;
        subscribeItem: (id: string) => Promise<boolean>;
        unsubscribeItem: (id: string) => Promise<boolean>;
        voteItem: (id: string, voteUp?: boolean) => Promise<boolean>;
        loadItemContent: (id: string) => Promise<string | null>;
      };
    };
    const { pruneLocalesDir } = require(path.join(ROOT, 'desktop/scripts/prune-locales.cjs')) as {
      pruneLocalesDir: (dir: string) => { removedCount: number; keptCount: number; savedBytes: number };
    };

    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'smw-phase1-'));
    try {
      const store = createCloudStore({ baseDir: path.join(tmpRoot, 'cloud') });
      expect(store.loadAllSync()).toEqual({});
      store.writeKey('smw_test', '{"hello":1}');
      expect(store.readKey('smw_test')).toBe('{"hello":1}');
      expect(await store.flushCloud()).toBe(true);
      const reloaded = createCloudStore({ baseDir: path.join(tmpRoot, 'cloud') });
      expect(reloaded.loadAllSync()).toEqual({ smw_test: '{"hello":1}' });
      reloaded.removeKey('smw_test');
      expect(reloaded.readKey('smw_test')).toBeNull();

      const ws = createWorkshopBridge({ baseDir: path.join(tmpRoot, 'workshop') });
      const pub = await ws.publishItem({
        title: 'Glacier Run',
        description: 'Cool test',
        tags: ['frostbite_glacier', 'stage'],
        contentJson: JSON.stringify({ id: 'g1', name: 'Glacier Run' }),
      });
      expect(pub.ok).toBe(true);
      expect(pub.publishedFileId).toBeDefined();
      const id = pub.publishedFileId!;
      expect(await ws.voteItem(id, true)).toBe(true);
      expect(await ws.unsubscribeItem(id)).toBe(true);
      expect((await ws.queryItems({ sort: 'subscribed' })).length).toBe(0);
      expect(await ws.subscribeItem(id)).toBe(true);
      const listed = await ws.queryItems({ sort: 'top_rated', biome: 'frostbite_glacier' });
      expect(listed.length).toBe(1);
      expect(listed[0].votesUp).toBe(2);
      expect(await ws.loadItemContent(id)).toContain('Glacier Run');

      const localesDir = path.join(tmpRoot, 'locales');
      fs.mkdirSync(localesDir, { recursive: true });
      fs.writeFileSync(path.join(localesDir, 'en-US.pak'), 'keep1');
      fs.writeFileSync(path.join(localesDir, 'pt-BR.pak'), 'keep2');
      fs.writeFileSync(path.join(localesDir, 'af.pak'), 'drop1');
      fs.writeFileSync(path.join(localesDir, 'sw.pak'), 'drop2');
      const pruned = pruneLocalesDir(localesDir);
      expect(pruned.keptCount).toBe(2);
      expect(pruned.removedCount).toBe(2);
      expect(fs.existsSync(path.join(localesDir, 'en-US.pak'))).toBe(true);
      expect(fs.existsSync(path.join(localesDir, 'af.pak'))).toBe(false);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  test('covers all real steamworks.js@0.4.0 namespaces with exact signatures', async () => {
    const require = createRequire(import.meta.url);
    const { createSteamBridge } = require(path.join(ROOT, 'desktop/src/steamBridge.cjs')) as {
      createSteamBridge: (opts: { appId: number; steamworks: unknown }) => Record<string, any>;
    };
    const { createWorkshopBridge, UGC_VISIBILITY } = require(path.join(ROOT, 'desktop/src/workshopBridge.cjs')) as {
      UGC_VISIBILITY: Record<string, number>;
      createWorkshopBridge: (opts: { baseDir: string; steamBridge: unknown; onProgress?: (p: any) => void }) => Record<string, any>;
    };

    expect(UGC_VISIBILITY).toEqual({ public: 0, friends: 1, private: 2, unlisted: 3 });

    const calls: string[] = [];
    const callbackMap = new Map<number, (v: unknown) => void>();
    const statsStore = new Map<string, number>();
    const achStore = new Set<string>();
    const lobbyData = new Map<string, string>();
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'smw-steam-api-'));

    const mockClient = {
      apps: {
        appBuildId: () => 12345,
        currentGameLanguage: () => 'brazilian',
        availableGameLanguages: () => ['english', 'brazilian'],
        currentBetaName: () => 'beta',
        isSubscribed: () => true,
        isLowViolence: () => false,
        isDlcInstalled: (id: number) => id === 777,
      },
      cloud: {
        isEnabledForAccount: () => true,
        isEnabledForApp: () => true,
        writeFile: (n: string, c: string) => { calls.push(`cloudW:${n}:${c.length}`); return true; },
        readFile: (n: string) => `content:${n}`,
        deleteFile: (n: string) => { calls.push(`cloudD:${n}`); return true; },
        fileExists: () => true,
        listFiles: () => [{ name: 'storage.json', size: 128n }],
      },
      localplayer: {
        getSteamId: () => ({ steamId64: 76561198000000099n, steamId32: 'STEAM_0:1:49', accountId: 99 }),
        getName: () => 'MangoDev',
        getLevel: () => 42,
        getIpCountry: () => 'BR',
        setRichPresence: (k: string, v?: string) => calls.push(`rp:${k}=${v ?? ''}`),
      },
      stats: {
        getInt: (n: string) => statsStore.get(n) ?? 0,
        setInt: (n: string, v: number) => { statsStore.set(n, v); return true; },
        store: () => { calls.push('stats:store'); return true; },
      },
      achievement: {
        isActivated: (id: string) => achStore.has(id),
        activate: (id: string) => { achStore.add(id); calls.push(`ach:${id}`); return true; },
        clear: (id: string) => { achStore.delete(id); return true; },
      },
      overlay: {
        activateDialog: (d: number) => calls.push(`ov:dialog:${d}`),
        activateInviteDialog: (id: bigint) => calls.push(`ov:invite:${id}`),
        activateToWebPage: (u: string) => calls.push(`ov:url:${u}`),
        activateToStore: (appId: number) => calls.push(`ov:store:${appId}`),
      },
      input: {
        init: () => calls.push('input:init'),
        shutdown: () => calls.push('input:shutdown'),
        getControllers: () => [{ getType: () => 'SteamDeckController' }],
      },
      utils: {
        getAppId: () => 480,
        getServerRealTime: () => 1766570000,
        isSteamRunningOnSteamDeck: () => true,
        showGamepadTextInput: async (mode: number, line: number, desc: string, max: number, existing: string) => {
          calls.push(`kbd:${mode}:${line}:${desc}:${max}:${existing}`);
          return 'Deck Stage';
        },
        showFloatingGamepadTextInput: async (mode: number, x: number, y: number, w: number, h: number) => {
          calls.push(`fkbd:${mode}:${x}:${y}:${w}:${h}`);
          return true;
        },
      },
      matchmaking: {
        createLobby: async (type: number, max: number) => {
          calls.push(`lobby:create:${type}:${max}`);
          return {
            id: 555n,
            mergeFullData: (d: Record<string, string>) => {
              Object.entries(d).forEach(([k, v]) => lobbyData.set(k, v));
              return true;
            },
            openInviteDialog: () => calls.push('lobby:invite'),
            leave: () => calls.push('lobby:leave'),
            getFullData: () => Object.fromEntries(lobbyData.entries()),
          };
        },
        joinLobby: async (id: bigint) => ({
          id,
          getFullData: () => Object.fromEntries(lobbyData.entries()),
        }),
      },
      auth: {
        getAuthTicketForWebApi: async (identity: string) => {
          calls.push(`auth:${identity}`);
          return { getBytes: () => Buffer.from([0xde, 0xad, 0xbe, 0xef]), cancel: () => {} };
        },
      },
      callback: {
        register: (id: number, handler: (v: unknown) => void) => {
          callbackMap.set(id, handler);
          return { disconnect: () => calls.push(`cb:off:${id}`) };
        },
      },
      workshop: {
        createItem: async () => ({ itemId: 123456n, needsToAcceptAgreement: false }),
        updateItemWithCallback: (
          _id: bigint,
          details: { visibility: number },
          _appId: number,
          onOk: (r: unknown) => void,
          _onErr: (e: unknown) => void,
          onProg: (p: unknown) => void,
        ) => {
          calls.push(`ws:vis:${details.visibility}`);
          onProg({ status: 3, progress: 50n, total: 100n });
          onOk({ itemId: 123456n, needsToAcceptAgreement: true });
        },
        getSubscribedItems: () => [123456n],
        getAllItems: async () => ({
          items: [{
            publishedFileId: 123456n,
            title: 'Live Steam Stage',
            description: 'From ISteamUGC',
            owner: { steamId64: 76561198000000099n },
            tags: ['cloudspire_skyway'],
            numUpvotes: 9,
            timeUpdated: 1766570000,
          }],
        }),
        installInfo: () => null,
        state: () => 5,
      },
    };

    try {
      const steam = createSteamBridge({
        appId: 480,
        steamworks: {
          init: () => mockClient,
          electronEnableSteamOverlay: () => calls.push('overlay:init'),
        },
      });
      expect(steam.initSteam()).toBe(true);
      expect(steam.enableOverlay()).toBe(true);
      expect(steam.getSteamEnvironment()).toMatchObject({
        active: true,
        buildId: 12345,
        language: 'brazilian',
        isSteamDeck: true,
        cloudEnabledForAccount: true,
      });
      expect(steam.isDlcInstalled(777)).toBe(true);
      expect(steam.getUserProfile()).toMatchObject({ displayName: 'MangoDev', level: 42, country: 'BR', accountId: 99 });
      expect(steam.cloudListFiles()).toEqual([{ name: 'storage.json', size: 128 }]);
      expect(steam.incrementStatInt('stages_cleared', 3)).toBe(3);
      expect(steam.storeStats()).toBe(true);
      expect(steam.unlockAchievement('FIRST_CLEAR')).toBe(true);
      expect(steam.isAchievementUnlocked('FIRST_CLEAR')).toBe(true);
      expect(steam.openSteamOverlay('achievements')).toBe(true);
      expect(steam.openSteamOverlay('workshop')).toBe(true);
      expect(steam.openSteamOverlay('workshop_item', '123456')).toBe(true);
      expect(steam.openSteamOverlay('store')).toBe(true);
      expect(steam.getControllerType()).toBe('SteamDeckController');
      expect(await steam.showGamepadTextInput({ description: 'Stage Name', maxLength: 60, existingText: 'Old' })).toBe('Deck Stage');
      expect(calls).toContain('kbd:0:0:Stage Name:60:Old');
      expect(await steam.showFloatingGamepadTextInput({ mode: 'numeric', x: 10, y: 20, width: 200, height: 40 })).toBe(true);
      expect(calls).toContain('fkbd:3:10:20:200:40');

      const events: Array<{ type: string; lobbyId?: string }> = [];
      steam.registerCallbacks((e: { type: string; lobbyId?: string }) => events.push(e));
      callbackMap.get(8)?.({ lobby_steam_id: 555n, friend_steam_id: 777n });
      expect(events).toEqual([{ type: 'lobby_join_requested', lobbyId: '555', friendSteamId: '777' }]);

      const lobby = await steam.createShareLobby({ stageName: 'Skyway Trial', biome: 'cloudspire_skyway', shareCode: 'smw1.abc' });
      expect(lobby).toEqual({ ok: true, lobbyId: '555' });
      expect(await steam.readLobbyStage('555')).toMatchObject({ stageName: 'Skyway Trial', biome: 'cloudspire_skyway' });
      expect(await steam.getAuthTicketHex('test')).toBe('deadbeef');

      const progressEvents: number[] = [];
      const ws = createWorkshopBridge({
        baseDir: path.join(tmpRoot, 'ws'),
        steamBridge: steam,
        onProgress: (p) => progressEvents.push(p.progress),
      });
      const res = await ws.publishItem({
        title: 'Skyway Trial',
        description: 'Desc',
        tags: ['cloudspire_skyway'],
        visibility: 'friends',
        contentJson: '{"id":"s1"}',
      });
      expect(res.needsLegalAgreement).toBe(true);
      expect(calls).toContain('ws:vis:1');
      expect(calls).toContain('ov:url:https://steamcommunity.com/sharedfiles/workshoplegalagreement');
      expect(progressEvents).toEqual([50]);
      const queried = await ws.queryItems({ sort: 'trending', biome: 'cloudspire_skyway' });
      expect(queried[0]).toMatchObject({ publishedFileId: '123456', title: 'Live Steam Stage', subscribed: true });
      expect(ws.getItemState('123456')).toMatchObject({ stateFlags: 5, installed: true });

      steam.shutdown();
      expect(calls).toContain('lobby:leave');
      expect(calls).toContain('input:shutdown');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
