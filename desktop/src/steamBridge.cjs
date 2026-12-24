'use strict';

const fs = require('node:fs');
const path = require('node:path');

const OVERLAY_DIALOGS = {
  friends: 0,
  community: 1,
  players: 2,
  settings: 3,
  group: 4,
  stats: 5,
  achievements: 6,
};

const FLOATING_KBD_MODES = {
  single: 0,
  multi: 1,
  email: 2,
  numeric: 3,
};

const STEAM_CALLBACK_IDS = {
  SteamServersConnected: 1,
  SteamServersDisconnected: 2,
  GameLobbyJoinRequested: 8,
};

function resolveConfiguredAppId(options = {}) {
  const explicit = Number(options.appId);
  if (Number.isInteger(explicit) && explicit > 0) {
    return { appId: explicit, isDevFallback: false };
  }
  const envId = Number(process.env.SMW_APP_ID || process.env.SteamAppId);
  if (Number.isInteger(envId) && envId > 0) {
    return { appId: envId, isDevFallback: false };
  }
  const configPath = path.join(__dirname, 'steamAppConfig.json');
  if (fs.existsSync(configPath)) {
    try {
      const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      const cfgId = Number(cfg?.appId);
      if (Number.isInteger(cfgId) && cfgId > 0) {
        return { appId: cfgId, isDevFallback: false };
      }
    } catch {
      // Ignore malformed optional config file
    }
  }
  return { appId: 480, isDevFallback: true };
}

/**
 * Full-spectrum wrapper over every real namespace exposed by `steamworks.js@0.4.0`:
 * `apps`, `auth`, `callback`, `cloud`, `input`, `localplayer`, `matchmaking`,
 * `overlay`, `stats`, `achievement`, `utils`, and `workshop` (handled in `workshopBridge.cjs`).
 * Gracefully degrades to offline fallback state when the Steam client is unavailable.
 */
function createSteamBridge(options = {}) {
  const resolvedApp = resolveConfiguredAppId(options);
  const defaultAppId = resolvedApp.appId;
  const isUsingDevFallbackAppId = resolvedApp.isDevFallback;
  const hasInjectedSteamworks = Boolean(options.steamworks);
  let steamworksMod = options.steamworks || null;
  let client = null;
  let initError = null;
  let overlayEnabled = false;
  let inputInitialized = false;
  let activeLobby = null;
  const activeAuthTickets = [];
  const callbackHandles = [];
  const offlineStats = new Map();
  const offlineAchievements = new Set();

  function loadModule() {
    if (steamworksMod) return steamworksMod;
    try {
      steamworksMod = require('steamworks.js');
      return steamworksMod;
    } catch (err) {
      initError = err instanceof Error ? err.message : String(err);
      return null;
    }
  }

  function checkRestartAppIfNecessary(isPackaged, isSmokeTest) {
    if (!isPackaged || isSmokeTest || process.env.SMW_ALLOW_OFFLINE === '1') {
      return false;
    }
    if (defaultAppId === 480) {
      console.warn(
        '[steamBridge] Packaged build is missing a production Steam AppID (falling back to Spacewar 480). Configure SMW_APP_ID or steamAppConfig.json before retail release.',
      );
      return false;
    }
    const mod = loadModule();
    if (!mod || typeof mod.restartAppIfNecessary !== 'function') return false;
    try {
      return Boolean(mod.restartAppIfNecessary(defaultAppId));
    } catch {
      return false;
    }
  }

  function initSteam() {
    if (client) return true;
    const mod = loadModule();
    if (!mod || typeof mod.init !== 'function') return false;
    try {
      client = mod.init(defaultAppId);
      initError = null;
      if (client && client.input && typeof client.input.init === 'function') {
        try {
          client.input.init();
          inputInitialized = true;
        } catch {
          inputInitialized = false;
        }
      }
      return Boolean(client);
    } catch (err) {
      initError = err instanceof Error ? err.message : String(err);
      client = null;
      return false;
    }
  }

  function enableOverlay() {
    if (overlayEnabled) return true;
    // Electron 45 on Linux can crash in OSR invalidate() when enabling native Steam overlay
    if (
      !hasInjectedSteamworks &&
      process.platform === 'linux' &&
      process.env.SMW_ENABLE_LINUX_OVERLAY !== '1'
    ) {
      return false;
    }
    const mod = loadModule();
    if (!mod || typeof mod.electronEnableSteamOverlay !== 'function') return false;
    try {
      mod.electronEnableSteamOverlay();
      overlayEnabled = true;
      return true;
    } catch {
      return false;
    }
  }

  function registerCallbacks(onEvent) {
    if (!client || !client.callback || typeof client.callback.register !== 'function') return false;
    if (typeof onEvent !== 'function') return false;
    try {
      const reg = (id, handler) => {
        const handle = client.callback.register(id, handler);
        if (handle) callbackHandles.push(handle);
      };
      reg(STEAM_CALLBACK_IDS.SteamServersConnected, () => {
        onEvent({ type: 'servers_connected' });
      });
      reg(STEAM_CALLBACK_IDS.SteamServersDisconnected, (val) => {
        onEvent({ type: 'servers_disconnected', reason: Number(val?.reason ?? 0) });
      });
      reg(STEAM_CALLBACK_IDS.GameLobbyJoinRequested, (val) => {
        onEvent({
          type: 'lobby_join_requested',
          lobbyId: val?.lobby_steam_id !== undefined ? String(val.lobby_steam_id) : '',
          friendSteamId: val?.friend_steam_id !== undefined ? String(val.friend_steam_id) : '',
        });
      });
      return true;
    } catch {
      return false;
    }
  }

  function shutdown() {
    for (const h of callbackHandles) {
      try {
        h?.disconnect?.();
      } catch {
        // Ignore teardown errors
      }
    }
    callbackHandles.length = 0;
    if (activeLobby) {
      try {
        activeLobby.leave?.();
      } catch {
        // Ignore teardown errors
      }
      activeLobby = null;
    }
    while (activeAuthTickets.length > 0) {
      const ticket = activeAuthTickets.pop();
      try {
        ticket?.cancel?.();
      } catch {
        // Ignore ticket cancellation errors on shutdown
      }
    }
    if (inputInitialized && client?.input?.shutdown) {
      try {
        client.input.shutdown();
      } catch {
        // Ignore teardown errors
      }
      inputInitialized = false;
    }
  }

  function isSteamActive() {
    return Boolean(client);
  }

  function getClient() {
    return client;
  }

  function getSteamEnvironment() {
    if (!client) {
      return {
        active: false,
        appId: defaultAppId,
        buildId: 0,
        language: 'english',
        availableLanguages: ['english'],
        betaBranch: null,
        isSteamDeck: false,
        isSubscribed: false,
        isLowViolence: false,
        cloudEnabledForAccount: false,
        cloudEnabledForApp: false,
        serverRealTime: Math.floor(Date.now() / 1000),
      };
    }
    const safe = (fn, fallback) => {
      try {
        return fn();
      } catch {
        return fallback;
      }
    };
    return {
      active: true,
      appId: safe(() => Number(client.utils.getAppId()), defaultAppId),
      buildId: safe(() => Number(client.apps.appBuildId()), 0),
      language: safe(() => client.apps.currentGameLanguage() || 'english', 'english'),
      availableLanguages: safe(() => client.apps.availableGameLanguages() || ['english'], ['english']),
      betaBranch: safe(() => client.apps.currentBetaName() ?? null, null),
      isSteamDeck: safe(() => Boolean(client.utils.isSteamRunningOnSteamDeck()), false),
      isSubscribed: safe(() => Boolean(client.apps.isSubscribed()), false),
      isLowViolence: safe(() => Boolean(client.apps.isLowViolence()), false),
      cloudEnabledForAccount: safe(() => Boolean(client.cloud.isEnabledForAccount()), false),
      cloudEnabledForApp: safe(() => Boolean(client.cloud.isEnabledForApp()), false),
      serverRealTime: safe(() => Number(client.utils.getServerRealTime()), Math.floor(Date.now() / 1000)),
    };
  }

  function isDlcInstalled(dlcAppId) {
    const id = Number(dlcAppId);
    if (!Number.isFinite(id) || id <= 0 || !client?.apps?.isDlcInstalled) return false;
    try {
      return Boolean(client.apps.isDlcInstalled(id));
    } catch {
      return false;
    }
  }

  function getUserProfile() {
    if (!client || !client.localplayer) {
      return {
        steamId: 'offline-local',
        steamId32: '0',
        accountId: 0,
        displayName: process.env.USER || process.env.USERNAME || 'Local Creator',
        level: 0,
        country: '',
        language: 'english',
      };
    }
    try {
      const idObj = client.localplayer.getSteamId();
      return {
        steamId: idObj && idObj.steamId64 !== undefined ? String(idObj.steamId64) : 'unknown',
        steamId32: idObj && idObj.steamId32 ? String(idObj.steamId32) : '0',
        accountId: idObj && Number.isFinite(idObj.accountId) ? Number(idObj.accountId) : 0,
        displayName: client.localplayer.getName() || 'Mango Creator',
        level: typeof client.localplayer.getLevel === 'function' ? Number(client.localplayer.getLevel()) || 0 : 0,
        country: typeof client.localplayer.getIpCountry === 'function' ? String(client.localplayer.getIpCountry() || '') : '',
        language: client.apps?.currentGameLanguage?.() || 'english',
      };
    } catch {
      return null;
    }
  }

  function cloudWrite(name, contents) {
    if (!client || !client.cloud) return false;
    try {
      return Boolean(client.cloud.writeFile(String(name), String(contents)));
    } catch {
      return false;
    }
  }

  function cloudRead(name) {
    if (!client || !client.cloud) return null;
    try {
      if (client.cloud.fileExists && !client.cloud.fileExists(String(name))) return null;
      return client.cloud.readFile(String(name));
    } catch {
      return null;
    }
  }

  function cloudDelete(name) {
    if (!client || !client.cloud) return false;
    try {
      return Boolean(client.cloud.deleteFile(String(name)));
    } catch {
      return false;
    }
  }

  function cloudListFiles() {
    if (!client || !client.cloud || typeof client.cloud.listFiles !== 'function') return null;
    try {
      const raw = client.cloud.listFiles() || [];
      return raw.map((f) => ({
        name: String(f.name || ''),
        size: Number(f.size || 0),
      }));
    } catch {
      return null;
    }
  }

  function getStatInt(name) {
    const key = String(name || '').trim();
    if (!key) return null;
    if (client?.stats?.getInt) {
      try {
        const v = client.stats.getInt(key);
        return typeof v === 'number' ? v : null;
      } catch {
        return offlineStats.get(key) ?? null;
      }
    }
    return offlineStats.has(key) ? offlineStats.get(key) : null;
  }

  function setStatInt(name, value) {
    const key = String(name || '').trim();
    const intVal = Math.trunc(Number(value));
    if (!key || !Number.isFinite(intVal)) return false;
    offlineStats.set(key, intVal);
    if (client?.stats?.setInt) {
      try {
        return Boolean(client.stats.setInt(key, intVal));
      } catch {
        return false;
      }
    }
    return true;
  }

  function incrementStatInt(name, delta = 1) {
    const key = String(name || '').trim();
    const d = Math.trunc(Number(delta));
    if (!key || !Number.isFinite(d)) return 0;
    const prev = getStatInt(key) ?? 0;
    const next = prev + d;
    setStatInt(key, next);
    return next;
  }

  function storeStats() {
    if (client?.stats?.store) {
      try {
        return Boolean(client.stats.store());
      } catch {
        return false;
      }
    }
    return true;
  }

  function isAchievementUnlocked(achievementId) {
    const id = String(achievementId || '').trim();
    if (!id) return false;
    if (client?.achievement?.isActivated) {
      try {
        return Boolean(client.achievement.isActivated(id));
      } catch {
        return offlineAchievements.has(id);
      }
    }
    return offlineAchievements.has(id);
  }

  function unlockAchievement(achievementId) {
    const id = String(achievementId || '').trim();
    if (!id) return false;
    if (client?.achievement?.activate) {
      try {
        if (client.achievement.isActivated && client.achievement.isActivated(id)) {
          offlineAchievements.add(id);
          return true;
        }
        const ok = Boolean(client.achievement.activate(id));
        if (ok) offlineAchievements.add(id);
        return ok;
      } catch {
        return false;
      }
    }
    offlineAchievements.add(id);
    return false;
  }

  function clearAchievement(achievementId) {
    const id = String(achievementId || '').trim();
    if (!id) return false;
    offlineAchievements.delete(id);
    if (client?.achievement?.clear) {
      try {
        return Boolean(client.achievement.clear(id));
      } catch {
        return false;
      }
    }
    return true;
  }

  function setRichPresence(key, value) {
    const k = String(key || '').trim();
    if (!k || !client?.localplayer?.setRichPresence) return false;
    try {
      client.localplayer.setRichPresence(k, value === null || value === undefined ? undefined : String(value));
      return true;
    } catch {
      return false;
    }
  }

  function clearRichPresence() {
    if (!client?.localplayer?.setRichPresence) return false;
    try {
      for (const key of [
        'status',
        'steam_display',
        'connect',
        'biome',
        'biome_name',
        'phase',
        'phase_code',
        'stage_name',
        'streak',
      ]) {
        client.localplayer.setRichPresence(key, undefined);
      }
      return true;
    } catch {
      return false;
    }
  }

  function openSteamOverlay(target, arg) {
    if (!client?.overlay) return false;
    const t = String(target || '').trim().toLowerCase();
    try {
      if (Object.prototype.hasOwnProperty.call(OVERLAY_DIALOGS, t)) {
        client.overlay.activateDialog(OVERLAY_DIALOGS[t]);
        return true;
      }
      if (t === 'workshop') {
        client.overlay.activateToWebPage(`https://steamcommunity.com/app/${defaultAppId}/workshop/`);
        return true;
      }
      if (t === 'workshop_item' && arg) {
        const cleanId = String(arg).replace(/[^0-9]/g, '');
        if (!cleanId) return false;
        client.overlay.activateToWebPage(`https://steamcommunity.com/sharedfiles/filedetails/?id=${cleanId}`);
        return true;
      }
      if (t === 'legal_agreement') {
        client.overlay.activateToWebPage('https://steamcommunity.com/sharedfiles/workshoplegalagreement');
        return true;
      }
      if (t === 'store') {
        client.overlay.activateToStore(defaultAppId, 0);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  function getControllerType() {
    if (client?.input?.getControllers) {
      try {
        const controllers = client.input.getControllers() || [];
        if (controllers.length > 0 && typeof controllers[0]?.getType === 'function') {
          const kind = String(controllers[0].getType() || 'Unknown');
          if (kind && kind !== 'Unknown') return kind;
        }
      } catch {
        // Fall through to Steam Deck check
      }
    }
    if (client?.utils?.isSteamRunningOnSteamDeck) {
      try {
        if (client.utils.isSteamRunningOnSteamDeck()) return 'SteamDeckController';
      } catch {
        // Ignore
      }
    }
    return 'Unknown';
  }

  /**
   * Calls `steamworks.js` exact 5-argument positional signature:
   * `showGamepadTextInput(inputMode, inputLineMode, description, maxCharacters, existingText)`
   */
  async function showGamepadTextInput(opts = {}) {
    if (!client?.utils?.showGamepadTextInput) return null;
    try {
      const inputMode = opts.password ? 1 : 0;
      const lineMode = opts.multiLine ? 1 : 0;
      const desc = String(opts.description || 'Enter text');
      const maxChars = Math.max(1, Math.min(2048, Math.trunc(Number(opts.maxLength ?? 120))));
      const existing = opts.existingText !== undefined && opts.existingText !== null ? String(opts.existingText) : '';
      return await client.utils.showGamepadTextInput(inputMode, lineMode, desc, maxChars, existing);
    } catch {
      return null;
    }
  }

  async function showFloatingGamepadTextInput(opts = {}) {
    if (!client?.utils?.showFloatingGamepadTextInput) return false;
    try {
      const modeEnum = FLOATING_KBD_MODES[opts.mode] ?? 0;
      const x = Math.round(Number(opts.x) || 0);
      const y = Math.round(Number(opts.y) || 0);
      const width = Math.max(1, Math.round(Number(opts.width) || 320));
      const height = Math.max(1, Math.round(Number(opts.height) || 40));
      return Boolean(await client.utils.showFloatingGamepadTextInput(modeEnum, x, y, width, height));
    } catch {
      return false;
    }
  }

  async function createShareLobby(payload = {}) {
    if (!client?.matchmaking?.createLobby) {
      return { ok: false, error: 'Steam matchmaking lobby unavailable offline.' };
    }
    try {
      if (activeLobby) {
        try {
          activeLobby.leave();
        } catch {
          // Ignore leave error
        }
        activeLobby = null;
      }
      const lobby = await client.matchmaking.createLobby(1 /* FriendsOnly */, 8);
      activeLobby = lobby;
      const meta = {
        stageName: String(payload.stageName || 'Untitled Stage').slice(0, 120),
        biome: String(payload.biome || 'sunpetal_meadow'),
        ...(payload.workshopFileId ? { workshopFileId: String(payload.workshopFileId) } : {}),
        ...(payload.shareCode ? { shareCode: String(payload.shareCode).slice(0, 4000) } : {}),
      };
      if (typeof lobby.mergeFullData === 'function') {
        lobby.mergeFullData(meta);
      } else if (typeof lobby.setData === 'function') {
        for (const [k, v] of Object.entries(meta)) lobby.setData(k, v);
      }
      const lobbyIdStr = String(lobby.id);
      setRichPresence('connect', `+connect_lobby ${lobbyIdStr}`);
      setRichPresence('status', `Sharing ${meta.stageName} in Studio`);
      if (typeof lobby.openInviteDialog === 'function') {
        lobby.openInviteDialog();
      } else if (client.overlay?.activateInviteDialog) {
        client.overlay.activateInviteDialog(lobby.id);
      }
      return { ok: true, lobbyId: lobbyIdStr };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  function leaveShareLobby() {
    if (!activeLobby) return false;
    try {
      activeLobby.leave?.();
    } catch {
      // Ignore
    }
    activeLobby = null;
    setRichPresence('connect', undefined);
    return true;
  }

  async function readLobbyStage(lobbyId) {
    if (!client?.matchmaking?.joinLobby || !lobbyId) return null;
    let lobby = null;
    try {
      const cleanId = String(lobbyId).replace(/[^0-9]/g, '');
      if (!cleanId) return null;
      lobby = await client.matchmaking.joinLobby(BigInt(cleanId));
      const data = typeof lobby.getFullData === 'function' ? lobby.getFullData() : {};
      return {
        lobbyId: String(lobby.id),
        stageName: data.stageName || '',
        biome: data.biome || '',
        workshopFileId: data.workshopFileId || undefined,
        shareCode: data.shareCode || undefined,
      };
    } catch {
      return null;
    } finally {
      if (lobby && typeof lobby.leave === 'function') {
        try {
          lobby.leave();
        } catch {
          // Ignore leave error during lobby metadata inspect
        }
      }
    }
  }

  async function getAuthTicketHex(identity = 'super-mango-whimsy') {
    if (!client?.auth?.getAuthTicketForWebApi) return null;
    try {
      const ticket = await client.auth.getAuthTicketForWebApi(String(identity || 'super-mango-whimsy'));
      if (ticket && typeof ticket.cancel === 'function') {
        activeAuthTickets.push(ticket);
      }
      const bytes = ticket.getBytes();
      const hex = Buffer.from(bytes).toString('hex');
      return hex || null;
    } catch {
      return null;
    }
  }

  return {
    appId: defaultAppId,
    isUsingDevFallbackAppId,
    checkRestartAppIfNecessary,
    initSteam,
    enableOverlay,
    registerCallbacks,
    shutdown,
    isSteamActive,
    getClient,
    getInitError: () => initError,
    getSteamEnvironment,
    isDlcInstalled,
    getUserProfile,
    cloudWrite,
    cloudRead,
    cloudDelete,
    cloudListFiles,
    getStatInt,
    setStatInt,
    incrementStatInt,
    storeStats,
    isAchievementUnlocked,
    unlockAchievement,
    clearAchievement,
    setRichPresence,
    clearRichPresence,
    openSteamOverlay,
    getControllerType,
    showGamepadTextInput,
    showFloatingGamepadTextInput,
    createShareLobby,
    leaveShareLobby,
    readLobbyStage,
    getAuthTicketHex,
  };
}

module.exports = {
  createSteamBridge,
};
