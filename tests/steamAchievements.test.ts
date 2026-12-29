import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { resetPlatformBridge, setPlatformBridgeForTest, type PlatformBridge } from '../src/platform/bridge';
import {
  STEAM_ACHIEVEMENTS,
  STEAM_STATS,
  getSteamProgressSnapshot,
  recordCoinCollected,
  recordEnemyStomped,
  recordKeyCollected,
  recordPSwitchActivated,
  recordPackCreated,
  recordStageClear,
  recordStudioSave,
  recordStudioVerified,
  recordWonderCoinCollected,
  recordWonderSeedCollected,
  recordWorkshopPublished,
  recordWorkshopRemixed,
  resetSteamProgressForTest,
  updateGameRichPresence,
  updateStudioRichPresence,
} from '../src/platform/steamProgress';

interface MockCalls {
  unlocked: string[];
  stats: Array<{ key: string; delta: number }>;
  storedCount: number;
  presence: Record<string, string>;
  storage: Map<string, string>;
}

function createMockBridge(): { bridge: PlatformBridge; calls: MockCalls } {
  const calls: MockCalls = {
    unlocked: [],
    stats: [],
    storedCount: 0,
    presence: {},
    storage: new Map(),
  };
  const bridge: PlatformBridge = {
    kind: 'steam-desktop',
    isSteamBuild: true,
    isDesktop: true,
    allowExternalLinks: false,
    allowServiceWorker: false,
    async getSteamEnvironment() { return null; },
    async isDlcInstalled() { return false; },
    async getUserProfile() { return null; },
    readStorageSync(k) { return calls.storage.get(k) ?? null; },
    writeStorageSync(k, v) { calls.storage.set(k, v); },
    removeStorageSync(k) { calls.storage.delete(k); },
    async flushCloudStorage() { return true; },
    async getCloudStatus() { return null; },
    async getStatInt() { return 0; },
    async setStatInt() { return true; },
    async incrementStatInt(name, delta = 1) {
      calls.stats.push({ key: name, delta });
      return delta;
    },
    async storeStats() {
      calls.storedCount += 1;
      return true;
    },
    async isAchievementUnlocked(id) { return calls.unlocked.includes(id); },
    async unlockAchievement(id) {
      calls.unlocked.push(id);
      return true;
    },
    async clearAchievement() { return true; },
    async setRichPresence(k, v) {
      calls.presence[k] = v;
      return true;
    },
    async clearRichPresence() {
      calls.presence = {};
      return true;
    },
    async openSteamOverlay() { return true; },
    async getControllerType() { return 'SteamDeckController'; },
    async showGamepadTextInput() { return null; },
    async showFloatingGamepadTextInput() { return true; },
    async createShareLobby() { return { ok: true, lobbyId: '1' }; },
    async leaveShareLobby() { return true; },
    async readLobbyStage() { return null; },
    async getAuthTicketHex() { return null; },
    async publishWorkshopItem() { return { ok: true, publishedFileId: '9' }; },
    async listSubscribedWorkshopItems() { return []; },
    async queryWorkshopItems() { return []; },
    async subscribeWorkshopItem() { return true; },
    async unsubscribeWorkshopItem() { return true; },
    async voteWorkshopItem() { return true; },
    async getWorkshopItemState() { return null; },
    async loadWorkshopItemContent() { return null; },
    async exportProjectFile() { return true; },
    async importProjectFile() { return null; },
    async toggleFullscreen() { return true; },
    onSteamEvent() { return () => {}; },
    onWorkshopProgress() { return () => {}; },
  };
  return { bridge, calls };
}

describe('Steamworks Progress, Achievements, Stats & Release Kit', () => {
  let calls: MockCalls;

  beforeEach(() => {
    resetSteamProgressForTest();
    const mock = createMockBridge();
    calls = mock.calls;
    setPlatformBridgeForTest(mock.bridge);
  });

  afterEach(() => {
    resetSteamProgressForTest();
    resetPlatformBridge();
  });

  it('defines exactly 20 unique achievement IDs and 11 unique stat keys', () => {
    expect(STEAM_ACHIEVEMENTS.length).toBe(20);
    expect(new Set(STEAM_ACHIEVEMENTS.map((a) => a.id)).size).toBe(20);
    expect(STEAM_STATS.length).toBe(11);
    expect(new Set(STEAM_STATS).size).toBe(11);
  });

  it('deduplicates achievement unlocks and persists state through PlatformBridge', () => {
    const first = recordStageClear({
      stageId: 'w1_p1',
      phaseCode: '1-1',
      worldNumber: 1,
      rank: 'S',
      noDamage: true,
      underPar: true,
      allWonderCoins: true,
      hasWonderSeed: true,
    });
    expect(first).toContain('ach_first_clear');
    expect(first).toContain('ach_s_rank');
    expect(first).toContain('ach_no_damage');
    expect(first).toContain('ach_speedrun_par');
    expect(first).toContain('ach_all_wonder_coins');
    expect(first).toContain('ach_wonder_seed');

    const repeat = recordStageClear({
      stageId: 'w1_p1',
      phaseCode: '1-1',
      worldNumber: 1,
      rank: 'S',
      noDamage: true,
      underPar: true,
      allWonderCoins: true,
      hasWonderSeed: true,
    });
    expect(repeat.length).toBe(0);
    expect(calls.unlocked.filter((id) => id === 'ach_first_clear').length).toBe(1);
    expect(calls.storedCount).toBeGreaterThanOrEqual(2);
    expect(calls.storage.has('smw_steam_progress_v1')).toBe(true);
  });

  it('unlocks all player and creator achievements including 7-worlds, 35-stages, finale, packs, atmosphere, triggers & remix', () => {
    for (let w = 1; w <= 7; w++) {
      for (let p = 1; p <= 5; p++) {
        recordStageClear({
          stageId: `w${w}_p${p}`,
          phaseCode: `${w}-${p}`,
          worldNumber: w,
          rank: 'B',
          noDamage: false,
          underPar: false,
          allWonderCoins: false,
          hasWonderSeed: false,
        });
      }
    }
    for (let i = 0; i < 25; i++) recordEnemyStomped();
    recordCoinCollected(3);
    recordWonderCoinCollected();
    recordWonderSeedCollected();
    recordKeyCollected();
    recordPSwitchActivated();
    recordStudioSave({
      atmosphere: { skyTop: '#112233' },
      keys: [{ x: 100, y: 120 }],
    });
    recordStudioVerified({ atmosphere: { fogColor: '#223344' } });
    recordWorkshopPublished('stage');
    recordWorkshopRemixed();
    recordPackCreated(5);
    recordPackCreated(20);

    const snap = getSteamProgressSnapshot();
    expect(snap.unlockedIds).toContain('ach_seven_worlds');
    expect(snap.unlockedIds).toContain('ach_thirty_five_master');
    expect(snap.unlockedIds).toContain('ach_celestial_finale');
    expect(snap.unlockedIds).toContain('ach_stomp_combo_25');
    expect(snap.unlockedIds).toContain('ach_key_master');
    expect(snap.unlockedIds).toContain('ach_pswitch_pro');
    expect(snap.unlockedIds).toContain('ach_first_save');
    expect(snap.unlockedIds).toContain('ach_verified_creator');
    expect(snap.unlockedIds).toContain('ach_workshop_publisher');
    expect(snap.unlockedIds).toContain('ach_workshop_remixer');
    expect(snap.unlockedIds).toContain('ach_pack_architect');
    expect(snap.unlockedIds).toContain('ach_grand_pack_20');
    expect(snap.unlockedIds).toContain('ach_atmosphere_artist');
    expect(snap.unlockedIds).toContain('ach_trigger_engineer');
    expect(snap.coinsCollected).toBe(3);
    expect(snap.wonderCoinsCollected).toBe(1);
  });

  it('formats game and Studio Rich Presence tokens cleanly', () => {
    updateGameRichPresence('7-5', 'Celestial Grand Finale', 'starlight_whimsy');
    expect(calls.presence.steam_display).toBe('#Status_Playing');
    expect(calls.presence.status).toBe('Playing 7-5 · Celestial Grand Finale');

    updateStudioRichPresence('My Sky Tower', 'cloudspire_skyway', false);
    expect(calls.presence.steam_display).toBe('#Status_Building');
    expect(calls.presence.status).toContain('Building');
    expect(calls.presence.status).toContain('Cloudspire Skyway');

    updateStudioRichPresence('My Sky Tower', 'obsidian_keep', true);
    expect(calls.presence.steam_display).toBe('#Status_Playtesting');
    expect(calls.presence.status).toBe('Playtesting in Obsidian Keep');
  });

  it('ships valid SteamPipe VDFs, store kit, and manual/tag-only CI workflow', () => {
    const root = process.cwd();
    const appVdf = fs.readFileSync(path.join(root, 'desktop/steam/app_build.vdf'), 'utf8');
    const winVdf = fs.readFileSync(path.join(root, 'desktop/steam/depot_win.vdf'), 'utf8');
    const linVdf = fs.readFileSync(path.join(root, 'desktop/steam/depot_linux.vdf'), 'utf8');
    const macVdf = fs.readFileSync(path.join(root, 'desktop/steam/depot_mac.vdf'), 'utf8');
    const storeKit = fs.readFileSync(path.join(root, 'desktop/steam/store-kit.md'), 'utf8');
    const wf = fs.readFileSync(path.join(root, '.github/workflows/steam-build.yml'), 'utf8');

    const appIdMatch = appVdf.match(/"appid"\s+"(\d+)"/);
    const winDepotMatch = winVdf.match(/"DepotID"\s+"(\d+)"/);
    const linDepotMatch = linVdf.match(/"DepotID"\s+"(\d+)"/);
    const macDepotMatch = macVdf.match(/"DepotID"\s+"(\d+)"/);
    expect(appIdMatch).not.toBeNull();
    expect(winDepotMatch).not.toBeNull();
    expect(linDepotMatch).not.toBeNull();
    expect(macDepotMatch).not.toBeNull();
    expect(new Set([winDepotMatch![1], linDepotMatch![1], macDepotMatch![1]]).size).toBe(3);
    expect(appVdf).toContain(`"${winDepotMatch![1]}" "./depot_win.vdf"`);
    expect(appVdf).toContain(`"${linDepotMatch![1]}" "./depot_linux.vdf"`);
    expect(appVdf).toContain(`"${macDepotMatch![1]}" "./depot_mac.vdf"`);
    expect(storeKit).toContain('#Status_Endless');

    for (const ach of STEAM_ACHIEVEMENTS) {
      expect(storeKit).toContain(ach.id);
    }
    for (const stat of STEAM_STATS) {
      expect(storeKit).toContain(stat);
    }

    expect(wf).toContain('workflow_dispatch:');
    expect(wf).toContain("'v*'");
    expect(wf).not.toContain('branches:');
  });
});
