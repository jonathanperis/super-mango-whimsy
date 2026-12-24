'use strict';

const { contextBridge, ipcRenderer } = require('electron');

let initialStorage = {};
try {
  const hydrated = ipcRenderer.sendSync('smw:storage:hydrate');
  if (hydrated && typeof hydrated === 'object') {
    initialStorage = hydrated;
  }
} catch {
  initialStorage = {};
}

contextBridge.exposeInMainWorld('__SMW_DESKTOP__', {
  initialStorage,
  readKey: (key) => ipcRenderer.sendSync('smw:storage:read', String(key)),
  writeKey: (key, serialized) => ipcRenderer.send('smw:storage:write', String(key), String(serialized)),
  removeKey: (key) => ipcRenderer.send('smw:storage:remove', String(key)),
  flushCloud: () => ipcRenderer.invoke('smw:cloud:flush'),
  getCloudStatus: () => ipcRenderer.invoke('smw:cloud:status'),
  getSteamEnvironment: () => ipcRenderer.invoke('smw:steam:env'),
  isDlcInstalled: (dlcAppId) => ipcRenderer.invoke('smw:steam:dlc', Number(dlcAppId)),
  getUserProfile: () => ipcRenderer.invoke('smw:steam:profile'),
  getStatInt: (name) => ipcRenderer.invoke('smw:steam:stat-get', String(name)),
  setStatInt: (name, value) => ipcRenderer.invoke('smw:steam:stat-set', String(name), Number(value)),
  incrementStatInt: (name, delta) => ipcRenderer.invoke('smw:steam:stat-inc', String(name), Number(delta ?? 1)),
  storeStats: () => ipcRenderer.invoke('smw:steam:stat-store'),
  isAchievementUnlocked: (id) => ipcRenderer.invoke('smw:steam:ach-check', String(id)),
  unlockAchievement: (achievementId) => ipcRenderer.invoke('smw:steam:achievement', String(achievementId)),
  clearAchievement: (id) => ipcRenderer.invoke('smw:steam:ach-clear', String(id)),
  setRichPresence: (key, value) => ipcRenderer.invoke('smw:steam:rich-presence', String(key), String(value)),
  clearRichPresence: () => ipcRenderer.invoke('smw:steam:rich-presence-clear'),
  openSteamOverlay: (target, arg) => ipcRenderer.invoke('smw:steam:overlay', String(target), arg ? String(arg) : undefined),
  getControllerType: () => ipcRenderer.invoke('smw:steam:controller-type'),
  showGamepadTextInput: (opts) => ipcRenderer.invoke('smw:steam:gamepad-text', opts || {}),
  showFloatingGamepadTextInput: (opts) => ipcRenderer.invoke('smw:steam:floating-kbd', opts || {}),
  createShareLobby: (payload) => ipcRenderer.invoke('smw:steam:lobby-create', payload || {}),
  leaveShareLobby: () => ipcRenderer.invoke('smw:steam:lobby-leave'),
  readLobbyStage: (lobbyId) => ipcRenderer.invoke('smw:steam:lobby-read', String(lobbyId)),
  getAuthTicketHex: (identity) => ipcRenderer.invoke('smw:steam:auth-ticket', identity ? String(identity) : undefined),
  publishWorkshopItem: (payload) => ipcRenderer.invoke('smw:workshop:publish', payload || {}),
  listSubscribedWorkshopItems: () => ipcRenderer.invoke('smw:workshop:subscribed'),
  queryWorkshopItems: (query) => ipcRenderer.invoke('smw:workshop:query', query || {}),
  subscribeWorkshopItem: (id) => ipcRenderer.invoke('smw:workshop:subscribe', String(id)),
  unsubscribeWorkshopItem: (id) => ipcRenderer.invoke('smw:workshop:unsubscribe', String(id)),
  voteWorkshopItem: (id, voteUp) => ipcRenderer.invoke('smw:workshop:vote', String(id), Boolean(voteUp)),
  getWorkshopItemState: (id) => ipcRenderer.invoke('smw:workshop:state', String(id)),
  loadWorkshopItemContent: (id) => ipcRenderer.invoke('smw:workshop:content', String(id)),
  exportProjectFile: (filename, data) => ipcRenderer.invoke('smw:file:export', String(filename), data),
  importProjectFile: () => ipcRenderer.invoke('smw:file:import'),
  toggleFullscreen: (force) => ipcRenderer.invoke('smw:window:fullscreen', force),
  onSteamEvent: (cb) => {
    if (typeof cb !== 'function') return () => {};
    const listener = (_event, payload) => cb(payload);
    ipcRenderer.on('smw:steam:event', listener);
    return () => ipcRenderer.removeListener('smw:steam:event', listener);
  },
  onWorkshopProgress: (cb) => {
    if (typeof cb !== 'function') return () => {};
    const listener = (_event, payload) => cb(payload);
    ipcRenderer.on('smw:workshop:progress', listener);
    return () => ipcRenderer.removeListener('smw:workshop:progress', listener);
  },
});
