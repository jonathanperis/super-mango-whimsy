import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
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
});
