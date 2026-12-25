'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, dialog, ipcMain, protocol, session } = require('electron');
const { createSteamBridge } = require('./steamBridge.cjs');
const { createCloudStore } = require('./cloudStore.cjs');
const { createWorkshopBridge } = require('./workshopBridge.cjs');

const IS_SMOKE_TEST = process.argv.includes('--smoke-test');
const STEAM_MODE_SCRIPT_HASH = crypto
  .createHash('sha256')
  .update('window.__SMW_STEAM_MODE__=true;', 'utf8')
  .digest('base64');
const HTML_CSP = [
  "default-src 'self'",
  `script-src 'self' 'wasm-unsafe-eval' 'sha256-${STEAM_MODE_SCRIPT_HASH}'`,
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: data:",
  "font-src 'self' data:",
  "connect-src 'self' blob: data:",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
].join('; ');

function isTrustedAppUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'smw:' && parsed.host === 'app';
  } catch {
    return false;
  }
}

function isTrustedIpcEvent(event) {
  const frameUrl = event?.senderFrame?.url;
  if (!isTrustedAppUrl(frameUrl)) return false;
  if (mainWindow && !mainWindow.isDestroyed() && event?.sender !== mainWindow.webContents) {
    return false;
  }
  return true;
}

function safeIpcOn(channel, handler) {
  ipcMain.on(channel, (event, ...args) => {
    if (!isTrustedIpcEvent(event)) {
      if (event) event.returnValue = null;
      return;
    }
    handler(event, ...args);
  });
}

function safeIpcHandle(channel, handler) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isTrustedIpcEvent(event)) {
      throw new Error('Untrusted IPC origin');
    }
    return handler(event, ...args);
  });
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ogg': 'audio/ogg',
  '.glb': 'model/gltf-binary',
  '.ktx2': 'image/ktx2',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

// Register privileged custom protocol before app ready
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'smw',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

function resolveDistSteamDir() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'dist-steam');
  }
  return path.resolve(__dirname, '../../dist-steam');
}

function resolveAssetsHdDir() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'assets-hd');
  }
  return path.resolve(__dirname, '../assets-hd');
}

function parseConnectLobbyArg(argv) {
  for (let i = 0; i < argv.length; i++) {
    const arg = String(argv[i] || '');
    if (arg === '--connect_lobby' || arg === '+connect_lobby') {
      return argv[i + 1] ? String(argv[i + 1]) : null;
    }
    const m = arg.match(/^[+-]+connect_lobby=(.+)$/);
    if (m) return m[1];
  }
  return null;
}

const steamBridge = createSteamBridge();

if (steamBridge.checkRestartAppIfNecessary(app.isPackaged, IS_SMOKE_TEST)) {
  app.exit(0);
}

// Enable Steam Overlay BEFORE creating any BrowserWindow (skip Steam init on headless smoke unless forced)
const shouldInitSteam = !IS_SMOKE_TEST || process.env.SMW_FORCE_STEAM === '1';
if (shouldInitSteam && steamBridge.initSteam()) {
  steamBridge.enableOverlay();
}

let mainWindow = null;
let cloudStore = null;
let workshopBridge = null;

function emitSteamEvent(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('smw:steam:event', payload);
  }
}

function registerProtocolHandler(distRoot, assetsHdRoot) {
  const resolvedRoot = path.resolve(distRoot);
  const realRoot = fs.existsSync(resolvedRoot) ? fs.realpathSync(resolvedRoot) : resolvedRoot;
  const resolvedHdRoot = assetsHdRoot ? path.resolve(assetsHdRoot) : null;
  const realHdRoot =
    resolvedHdRoot && fs.existsSync(resolvedHdRoot) ? fs.realpathSync(resolvedHdRoot) : resolvedHdRoot;
  protocol.handle('smw', (request) => {
    let reqUrl;
    try {
      reqUrl = new URL(request.url);
    } catch {
      return new Response('Bad Request', { status: 400 });
    }
    if (reqUrl.protocol !== 'smw:' || reqUrl.host !== 'app') {
      return new Response('Forbidden', { status: 403 });
    }
    let relPath;
    try {
      relPath = decodeURIComponent(reqUrl.pathname).replace(/^\/+/, '');
    } catch {
      return new Response('Bad Request', { status: 400 });
    }
    if (relPath.includes('\0')) {
      return new Response('Bad Request', { status: 400 });
    }
    let activeRoot = realRoot;
    if (relPath.startsWith('hd/')) {
      if (!realHdRoot) {
        return new Response('Not Found', { status: 404 });
      }
      activeRoot = realHdRoot;
      relPath = relPath.slice(3);
      if (!relPath || relPath.endsWith('/')) {
        return new Response('Not Found', { status: 404 });
      }
    } else if (!relPath || relPath.endsWith('/')) {
      relPath += 'index.html';
    }
    const candidate = path.resolve(activeRoot, relPath);
    if (candidate !== activeRoot && !candidate.startsWith(activeRoot + path.sep)) {
      return new Response('Forbidden', { status: 403 });
    }
    if (!fs.existsSync(candidate)) {
      return new Response('Not Found', { status: 404 });
    }
    let realCandidate;
    try {
      realCandidate = fs.realpathSync(candidate);
    } catch {
      return new Response('Not Found', { status: 404 });
    }
    if (realCandidate !== activeRoot && !realCandidate.startsWith(activeRoot + path.sep)) {
      return new Response('Forbidden', { status: 403 });
    }
    if (!fs.statSync(realCandidate).isFile()) {
      return new Response('Not Found', { status: 404 });
    }
    const ext = path.extname(realCandidate).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const body = fs.readFileSync(realCandidate);
    const headers = {
      'Content-Type': contentType,
      'X-Content-Type-Options': 'nosniff',
    };
    if (ext === '.html') {
      headers['Content-Security-Policy'] = HTML_CSP;
    }
    return new Response(body, {
      status: 200,
      headers,
    });
  });
}

function registerIpcHandlers() {
  safeIpcOn('smw:storage:hydrate', (event) => {
    event.returnValue = cloudStore.loadAllSync();
  });
  safeIpcOn('smw:storage:read', (event, key) => {
    event.returnValue = cloudStore.readKey(key);
  });
  safeIpcOn('smw:storage:write', (_event, key, serialized) => {
    cloudStore.writeKey(key, serialized);
  });
  safeIpcOn('smw:storage:remove', (_event, key) => {
    cloudStore.removeKey(key);
  });
  safeIpcHandle('smw:cloud:flush', () => cloudStore.flushCloud());
  safeIpcHandle('smw:cloud:status', () => cloudStore.getCloudStatus());
  safeIpcHandle('smw:steam:env', () => steamBridge.getSteamEnvironment());
  safeIpcHandle('smw:steam:dlc', (_event, dlcAppId) => steamBridge.isDlcInstalled(dlcAppId));
  safeIpcHandle('smw:steam:profile', () => steamBridge.getUserProfile());
  safeIpcHandle('smw:steam:stat-get', (_event, name) => steamBridge.getStatInt(name));
  safeIpcHandle('smw:steam:stat-set', (_event, name, value) => steamBridge.setStatInt(name, value));
  safeIpcHandle('smw:steam:stat-inc', (_event, name, delta) => steamBridge.incrementStatInt(name, delta));
  safeIpcHandle('smw:steam:stat-store', () => steamBridge.storeStats());
  safeIpcHandle('smw:steam:ach-check', (_event, id) => steamBridge.isAchievementUnlocked(id));
  safeIpcHandle('smw:steam:achievement', (_event, id) => steamBridge.unlockAchievement(id));
  safeIpcHandle('smw:steam:ach-clear', (_event, id) => steamBridge.clearAchievement(id));
  safeIpcHandle('smw:steam:rich-presence', (_event, k, v) => steamBridge.setRichPresence(k, v));
  safeIpcHandle('smw:steam:rich-presence-clear', () => steamBridge.clearRichPresence());
  safeIpcHandle('smw:steam:overlay', (_event, target, arg) => steamBridge.openSteamOverlay(target, arg));
  safeIpcHandle('smw:steam:controller-type', () => steamBridge.getControllerType());
  safeIpcHandle('smw:steam:gamepad-text', (_event, opts) => steamBridge.showGamepadTextInput(opts));
  safeIpcHandle('smw:steam:floating-kbd', (_event, opts) => steamBridge.showFloatingGamepadTextInput(opts));
  safeIpcHandle('smw:steam:lobby-create', (_event, payload) => steamBridge.createShareLobby(payload));
  safeIpcHandle('smw:steam:lobby-leave', () => steamBridge.leaveShareLobby());
  safeIpcHandle('smw:steam:lobby-read', (_event, lobbyId) => steamBridge.readLobbyStage(lobbyId));
  safeIpcHandle('smw:steam:auth-ticket', (_event, identity) => steamBridge.getAuthTicketHex(identity));
  safeIpcHandle('smw:workshop:publish', (_event, payload) => workshopBridge.publishItem(payload));
  safeIpcHandle('smw:workshop:subscribed', () => workshopBridge.listSubscribedItems());
  safeIpcHandle('smw:workshop:query', (_event, query) => workshopBridge.queryItems(query));
  safeIpcHandle('smw:workshop:subscribe', (_event, id) => workshopBridge.subscribeItem(id));
  safeIpcHandle('smw:workshop:unsubscribe', (_event, id) => workshopBridge.unsubscribeItem(id));
  safeIpcHandle('smw:workshop:vote', (_event, id, voteUp) => workshopBridge.voteItem(id, voteUp));
  safeIpcHandle('smw:workshop:state', (_event, id) => workshopBridge.getItemState(id));
  safeIpcHandle('smw:workshop:content', (_event, id) => workshopBridge.loadItemContent(id));
  safeIpcHandle('smw:file:export', (_event, filename, data) =>
    cloudStore.exportProjectFile(mainWindow, filename, data, dialog),
  );
  safeIpcHandle('smw:file:import', () => cloudStore.importProjectFile(mainWindow, dialog));
  safeIpcHandle('smw:window:fullscreen', (_event, force) => {
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    const next = typeof force === 'boolean' ? force : !mainWindow.isFullScreen();
    mainWindow.setFullScreen(next);
    return mainWindow.isFullScreen();
  });
}

function serializeError(err) {
  if (err instanceof Error) return err.stack || err.message;
  try {
    const basic = JSON.stringify(err);
    if (basic && basic !== '{}') return basic;
    if (err && typeof err === 'object') {
      const out = {};
      for (const key of Object.getOwnPropertyNames(err)) {
        out[key] = err[key];
      }
      return JSON.stringify(out);
    }
    return String(err);
  } catch {
    return String(err);
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 760,
    minWidth: 960,
    minHeight: 600,
    show: !IS_SMOKE_TEST,
    backgroundColor: '#0d131f',
    title: 'Super Mango Whimsy Studio',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isTrustedAppUrl(url)) {
      event.preventDefault();
    }
  });

  mainWindow.webContents.on('will-redirect', (event, url) => {
    if (!isTrustedAppUrl(url)) {
      event.preventDefault();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (typeof url === 'string' && isTrustedAppUrl(url)) {
      void mainWindow.loadURL(url);
    }
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  if (IS_SMOKE_TEST) {
    void runSmokeTest(mainWindow);
    return;
  }

  // Studio-first launch directly into /editor/
  const connectLobbyId = parseConnectLobbyArg(process.argv);
  const startUrl = connectLobbyId
    ? `smw://app/editor/index.html?lobby=${encodeURIComponent(connectLobbyId)}`
    : 'smw://app/editor/index.html';
  void mainWindow.loadURL(startUrl);
}

async function runSmokeTest(win) {
  const errors = [];
  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    errors.push(`did-fail-load(${errorCode}): ${errorDescription} [${validatedURL}]`);
  });
  // Electron 45 passes Event<WebContentsConsoleMessageEventParams> as single arg
  win.webContents.on('console-message', (event) => {
    const lvl = event?.level;
    const msg = event?.message ?? '';
    if (lvl === 'error' || lvl === 3) {
      errors.push(String(msg));
    }
  });
  win.webContents.on('render-process-gone', (_e, details) => {
    errors.push(`render-process-gone:${details?.reason || 'unknown'}`);
  });

  try {
    await win.loadURL('smw://app/editor/index.html?smoke=1');

    const deadline = Date.now() + 25000;
    while (Date.now() < deadline) {
      const ready = await win.webContents.executeJavaScript('Boolean(window.__EDITOR_READY__)');
      if (ready) break;
      const errMsg = await win.webContents.executeJavaScript('window.__EDITOR_ERROR__ || null');
      if (errMsg) break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }

    const result = await win.webContents.executeJavaScript(`
      (async () => {
        let swRegs = 0;
        try {
          if (
            navigator.serviceWorker &&
            (location.protocol === 'http:' || location.protocol === 'https:')
          ) {
            swRegs = (await navigator.serviceWorker.getRegistrations()).length;
          }
        } catch {
          swRegs = 0;
        }
        const desktop = window.__SMW_DESKTOP__;
        const env = desktop?.getSteamEnvironment ? await desktop.getSteamEnvironment() : null;
        const cloud = desktop?.getCloudStatus ? await desktop.getCloudStatus() : null;
        const statVal = desktop?.incrementStatInt ? await desktop.incrementStatInt('smoke_check', 1) : 0;
        let workshopOk = false;
        if (desktop?.publishWorkshopItem && desktop?.queryWorkshopItems && desktop?.loadWorkshopItemContent) {
          const pub = await desktop.publishWorkshopItem({
            title: 'Smoke Test Stage',
            description: 'Headless IPC check',
            tags: ['sunpetal_meadow', 'stage'],
            contentJson: JSON.stringify({ id: 'smoke_ws', name: 'Smoke Test Stage' }),
            visibility: 'private',
          });
          if (pub && pub.ok && pub.publishedFileId) {
            const listed = await desktop.queryWorkshopItems({ sort: 'recent', search: 'Smoke Test Stage' });
            const raw = await desktop.loadWorkshopItemContent(pub.publishedFileId);
            workshopOk = listed.length >= 1 && typeof raw === 'string' && raw.includes('smoke_ws');
          }
        }
        let hdPackOk = false;
        try {
          const hdRes = await fetch('smw://app/hd/manifest.json');
          if (hdRes.ok) {
            const hdJson = await hdRes.json();
            hdPackOk =
              hdJson &&
              hdJson.version === 1 &&
              Object.keys(hdJson.textures || {}).length >= 1 &&
              Object.keys(hdJson.models || {}).length >= 1;
          }
        } catch {
          hdPackOk = false;
        }
        return {
          editorReady: Boolean(window.__EDITOR_READY__),
          editorError: window.__EDITOR_ERROR__ || null,
          bridgeKind: desktop ? 'steam-desktop' : 'web',
          steamMode: Boolean(window.__SMW_STEAM_MODE__),
          aboutLinks: document.querySelectorAll('a[href*="about"]').length,
          swRegs,
          steamEnvOk: Boolean(env && typeof env.appId === 'number'),
          cloudStatusOk: Boolean(cloud && Array.isArray(cloud.files)),
          statIncOk: typeof statVal === 'number' && statVal >= 1,
          workshopOk,
          hdPackOk,
        };
      })()
    `);

    const report = { ...result, errors };
    console.log(`ELECTRON_SMOKE=${JSON.stringify(report)}`);
    const ok =
      report.editorReady === true &&
      report.bridgeKind === 'steam-desktop' &&
      report.steamMode === true &&
      report.aboutLinks === 0 &&
      report.swRegs === 0 &&
      report.steamEnvOk === true &&
      report.cloudStatusOk === true &&
      report.statIncOk === true &&
      report.workshopOk === true &&
      report.errors.length === 0;
    app.exit(ok ? 0 : 1);
  } catch (err) {
    console.log(
      `ELECTRON_SMOKE=${JSON.stringify({ editorReady: false, errors: [...errors, serializeError(err)] })}`,
    );
    app.exit(1);
  }
}

app.commandLine.appendSwitch('ignore-gpu-blocklist');
if (IS_SMOKE_TEST) {
  if (process.platform === 'darwin') {
    app.commandLine.appendSwitch('use-gl', 'angle');
    app.commandLine.appendSwitch('use-angle', 'metal');
    app.commandLine.appendSwitch('enable-unsafe-webgpu');
  } else {
    app.commandLine.appendSwitch('use-gl', 'angle');
    app.commandLine.appendSwitch('use-angle', 'swiftshader');
    app.commandLine.appendSwitch('enable-unsafe-swiftshader');
  }
} else {
  // Enable native Dawn WebGPU (+ Vulkan on Linux/Steam Deck) in desktop production builds
  app.commandLine.appendSwitch('enable-unsafe-webgpu');
  app.commandLine.appendSwitch('enable-webgpu-developer-features');
  if (process.platform === 'linux') {
    app.commandLine.appendSwitch('enable-features', 'Vulkan,UseSkiaRenderer');
  }
}

app.whenReady().then(() => {
  const userData = app.getPath('userData');
  cloudStore = createCloudStore({
    baseDir: path.join(userData, 'smw-cloud'),
    steamBridge,
  });
  workshopBridge = createWorkshopBridge({
    baseDir: path.join(userData, 'smw-workshop'),
    steamBridge,
    onProgress: (prog) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('smw:workshop:progress', prog);
      }
    },
  });

  if (steamBridge.isSteamActive()) {
    steamBridge.registerCallbacks(emitSteamEvent);
  }

  if (session?.defaultSession) {
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => {
      callback(false);
    });
    session.defaultSession.setPermissionCheckHandler(() => false);
  }

  registerProtocolHandler(resolveDistSteamDir(), resolveAssetsHdDir());
  registerIpcHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('before-quit', () => {
  if (cloudStore) {
    void cloudStore.flushCloud().catch(() => {});
  }
  steamBridge.shutdown();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
