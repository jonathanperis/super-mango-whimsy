#!/usr/bin/env node
/**
 * Fast CI headless browser smoke gate for /, /editor/, and /about/.
 * Pure Node built-ins (zero npm deps); runs on ubuntu-latest with Google Chrome (SwiftShader) or macOS (Metal).
 *
 * Usage:
 *   node scripts/verify-ci-smoke.mjs --dir dist
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const argv = process.argv.slice(2);
const opt = (k, def = null) => {
  const i = argv.indexOf(k);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : def;
};

const DIST_DIR = opt('--dir') ? path.resolve(opt('--dir')) : null;
const PORT = Number(opt('--port', '4197'));
const CDP_PORT = PORT + 5100;
const READY_TIMEOUT_MS = Number(opt('--timeout-ms', '90000'));

if (!DIST_DIR || !fs.existsSync(DIST_DIR)) {
  console.error('Provide --dir <existingDistDir>');
  process.exit(1);
}

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
].filter(Boolean);
const CHROME = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
if (!CHROME) {
  console.error('Chrome/Chromium binary not found. Checked:', CHROME_CANDIDATES.join(', '));
  process.exit(1);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.gz': 'application/gzip',
  '.glb': 'model/gltf-binary',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.txt': 'text/plain; charset=utf-8',
};

const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.webmanifest', '.wasm', '.glb', '.svg', '.txt']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function measurePngStats(pngBuf) {
  if (!pngBuf || pngBuf.length < 33) return { ok: false, reason: 'invalid png' };
  let off = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idat = [];
  while (off + 8 <= pngBuf.length) {
    const len = pngBuf.readUInt32BE(off);
    const type = pngBuf.toString('ascii', off + 4, off + 8);
    const data = pngBuf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    off += 12 + len;
  }
  if (!width || !height || bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
    return { ok: false, reason: `unsupported png format (${colorType}/${bitDepth})` };
  }
  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const cur = new Uint8Array(stride);
  const prev = new Uint8Array(stride);
  const total = width * height;
  let sumY = 0;
  let black = 0;
  let rOff = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[rOff++];
    for (let x = 0; x < stride; x++) {
      const v = raw[rOff++];
      const a = x >= bpp ? cur[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      if (filter === 0) cur[x] = v;
      else if (filter === 1) cur[x] = (v + a) & 0xff;
      else if (filter === 2) cur[x] = (v + b) & 0xff;
      else if (filter === 3) cur[x] = (v + ((a + b) >> 1)) & 0xff;
      else cur[x] = (v + paethPredictor(a, b, c)) & 0xff;
    }
    for (let x = 0; x < width; x++) {
      const p = x * bpp;
      const r = cur[p];
      const g = cur[p + 1];
      const bl = cur[p + 2];
      sumY += 0.2126 * r + 0.7152 * g + 0.0722 * bl;
      if (r === 0 && g === 0 && bl === 0) black++;
    }
    prev.set(cur);
  }
  return {
    ok: true,
    width,
    height,
    meanLuminance: Number((sumY / total).toFixed(2)),
    exactBlackPct: Number(((black * 100) / total).toFixed(3)),
  };
}

const NON_W1_BIOME_KEYS = [
  'canopy_leaf_', 'canopy_bark_', 'basalt_cap_', 'basalt_cliff_',
  'cloud_turf_', 'limestone_cliff_', 'castle_cap_', 'castle_brick_',
  'glacier_snow_', 'glacier_cliff_', 'whimsy_cap_', 'whimsy_cliff_',
  'axe_trap.glb', 'circular_saw.glb', 'spike_block.glb', 'flame.glb',
  'bird.glb', 'faster_bird.glb', 'jumping_spider.glb', 'faster_fish.glb',
  'extra_models.pack.gz',
  'bgm_canopy_', 'bgm_volcanic_', 'bgm_cloudspire_', 'bgm_obsidian_', 'bgm_frostbite_', 'bgm_whimsy_',
];

function startStaticServer(rootDir, port) {
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url || '/', `http://127.0.0.1:${port}`);
    const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
    let filePath = path.resolve(rootDir, rel || 'index.html');
    if (filePath !== rootDir && !filePath.startsWith(rootDir + path.sep)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    let raw;
    try {
      raw = fs.readFileSync(filePath);
    } catch (err) {
      const code = err && typeof err === 'object' ? err.code : '';
      if (code === 'EISDIR') {
        filePath = path.join(filePath, 'index.html');
        try {
          raw = fs.readFileSync(filePath);
        } catch {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
      } else {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
    }
    const ext = path.extname(filePath).toLowerCase();
    const acceptEnc = String(req.headers['accept-encoding'] || '');
    const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' };
    if (COMPRESSIBLE.has(ext) && acceptEnc.includes('gzip') && raw.byteLength > 256) {
      const gz = zlib.gzipSync(raw, { level: 6 });
      headers['Content-Encoding'] = 'gzip';
      headers['Content-Length'] = gz.byteLength;
      res.writeHead(200, headers);
      res.end(gz);
    } else {
      headers['Content-Length'] = raw.byteLength;
      res.writeHead(200, headers);
      res.end(raw);
    }
  });
  return new Promise((resolve, reject) => {
    srv.once('error', reject);
    srv.listen(port, '127.0.0.1', () => resolve(srv));
  });
}

class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.id = 1;
    this.pending = new Map();
    this.listeners = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        clearTimeout(p.timer);
        if (msg.error) p.reject(new Error(`${msg.error.message} (${JSON.stringify(msg.error)})`));
        else p.resolve(msg.result);
      } else if (msg.method) {
        const list = this.listeners.get(msg.method);
        if (list) for (const fn of list) fn(msg.params);
      }
    });
  }
  on(method, fn) {
    const arr = this.listeners.get(method) || [];
    arr.push(fn);
    this.listeners.set(method, arr);
  }
  send(method, params = {}, timeoutMs = 90000) {
    const id = this.id++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout on ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() {
    try {
      this.ws.close();
    } catch {}
  }
}

async function waitForJson(url, timeoutMs = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch {}
    await sleep(150);
  }
  throw new Error(`Timeout waiting for ${url}`);
}

async function evalJs(cdp, expression, awaitPromise = true) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) throw new Error(`JS exception: ${JSON.stringify(r.exceptionDetails)}`);
  return r.result?.value;
}

async function main() {
  const server = await startStaticServer(DIST_DIR, PORT);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smw-ci-smoke-'));
  const isMac = process.platform === 'darwin';
  const chromeArgs = [
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${userDataDir}`,
    '--headless=new',
    '--mute-audio',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-dev-shm-usage',
    '--disable-gpu-sandbox',
    '--no-sandbox',
    '--window-size=1280,720',
    '--ignore-gpu-blocklist',
    ...(isMac
      ? ['--use-angle=metal', '--enable-features=Vulkan,UnsafeWebGPU']
      : ['--use-gl=angle', '--use-angle=swiftshader-webgl', '--enable-unsafe-swiftshader']),
    'about:blank',
  ];

  const proc = spawn(CHROME, chromeArgs, { stdio: ['ignore', 'ignore', 'pipe'] });
  let cdp = null;
  let exitCode = 1;
  try {
    const version = await waitForJson(`http://127.0.0.1:${CDP_PORT}/json/version`);
    const target = await waitForJson(`http://127.0.0.1:${CDP_PORT}/json/list`);
    const pageTarget = target.find((t) => t.type === 'page') || target[0];
    if (!pageTarget?.webSocketDebuggerUrl) {
      throw new Error(`No debuggable page target (${JSON.stringify(version)})`);
    }

    const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    cdp = new CdpClient(ws);

    const bucket = {
      route: 'init',
      consoleErrors: [],
      pageErrors: [],
      failedRequests: [],
      cspViolations: [],
      requestedUrls: [],
    };
    const resetBucket = (route) => {
      bucket.route = route;
      bucket.consoleErrors = [];
      bucket.pageErrors = [];
      bucket.failedRequests = [];
      bucket.cspViolations = [];
      bucket.requestedUrls = [];
    };

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `window.__SMW_CSP_VIOLATIONS__ = []; document.addEventListener('securitypolicyviolation', (e) => { window.__SMW_CSP_VIOLATIONS__.push(e.violatedDirective + ': ' + (e.blockedURI || 'inline')); });`,
    });

    cdp.on('Runtime.consoleAPICalled', (p) => {
      if (p.type === 'error') {
        const txt = (p.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
        bucket.consoleErrors.push(txt.slice(0, 240));
      }
    });
    cdp.on('Runtime.exceptionThrown', (p) => {
      bucket.pageErrors.push(String(p.exceptionDetails?.text || 'exception').slice(0, 240));
    });
    cdp.on('Network.requestWillBeSent', (p) => {
      const u = String(p.request?.url || '');
      if (u.startsWith(`http://127.0.0.1:${PORT}`)) bucket.requestedUrls.push(u);
    });
    cdp.on('Network.responseReceived', (p) => {
      const u = String(p.response?.url || '');
      if (u.startsWith(`http://127.0.0.1:${PORT}`) && p.response.status >= 400 && !u.includes('favicon')) {
        bucket.failedRequests.push(`${p.response.status} ${u}`);
      }
    });

    const collectCsp = async () => {
      const list = await evalJs(cdp, 'Array.isArray(window.__SMW_CSP_VIOLATIONS__) ? window.__SMW_CSP_VIOLATIONS__ : []', false);
      bucket.cspViolations = list || [];
    };

    const base = `http://127.0.0.1:${PORT}/`;

    const runGameSmoke = async (routePath, label, checkGfxToggle) => {
      resetBucket(label);
      await cdp.send('Page.navigate', { url: `${base}${routePath}` });
      let gameQa = null;
      const t0 = Date.now();
      while (Date.now() - t0 < READY_TIMEOUT_MS) {
        gameQa = await evalJs(
          cdp,
          'window.__SMW_BLOOD_WEB__ ? { ready: window.__SMW_BLOOD_WEB__.ready, backend: window.__SMW_BLOOD_WEB__.backend, wasmBytes: window.__SMW_BLOOD_WEB__.wasmBytes, errors: window.__SMW_BLOOD_WEB__.errors, hasSetGfx: typeof window.__SMW_BLOOD_WEB__.setGraphicsOptions === "function" } : null',
          false,
        );
        if (gameQa?.ready) break;
        await sleep(250);
      }
      if (!gameQa?.ready) throw new Error(`${label} did not reach ready: ${JSON.stringify(gameQa)}`);
      let gfxToggleResult = null;
      if (checkGfxToggle) {
        gfxToggleResult = await evalJs(
          cdp,
          `(async () => {
            const api = window.__SMW_BLOOD_WEB__;
            const okOff = api.setGraphicsOptions({ quality: 'high', gtao: false, dof: false, bloom: false });
            const afterOff = { ...api.graphicsOptions };
            await api.waitFrames(4);
            const okOn = api.setGraphicsOptions({ quality: 'ultra', gtao: true, dof: true, bloom: true });
            const afterOn = { ...api.graphicsOptions };
            await api.waitFrames(4);
            return { okOff, afterOff, okOn, afterOn, errors: api.errors };
          })()`,
          true,
        );
      }
      await evalJs(cdp, 'window.__SMW_BLOOD_WEB__.waitFrames(4)', true);
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
      const bloodCanvasStats = measurePngStats(Buffer.from(shot.data || '', 'base64'));
      await collectCsp();
      const hasCsp = await evalJs(
        cdp,
        'Boolean(document.querySelector(\'meta[http-equiv="Content-Security-Policy"]\'))',
        false,
      );
      const threeHits = bucket.requestedUrls.filter((u) => /vendor-three|engine-shaders/i.test(u));
      const leaks = bucket.requestedUrls.filter((u) => NON_W1_BIOME_KEYS.some((k) => u.includes(k)));
      const gfxOk = !checkGfxToggle || (
        gfxToggleResult.okOff &&
        gfxToggleResult.okOn &&
        gfxToggleResult.afterOff.quality === 'high' &&
        gfxToggleResult.afterOff.gtao === false &&
        gfxToggleResult.afterOff.dof === false &&
        gfxToggleResult.afterOff.bloom === false &&
        gfxToggleResult.afterOn.quality === 'ultra' &&
        gfxToggleResult.afterOn.gtao === true &&
        gfxToggleResult.afterOn.dof === true &&
        gfxToggleResult.afterOn.bloom === true &&
        gfxToggleResult.errors.length === 0
      );
      const ok =
        hasCsp &&
        gameQa.ready &&
        gameQa.wasmBytes > 0 &&
        gameQa.hasSetGfx &&
        Array.isArray(gameQa.errors) &&
        gameQa.errors.length === 0 &&
        bloodCanvasStats.ok &&
        bloodCanvasStats.meanLuminance >= 25 &&
        bloodCanvasStats.exactBlackPct < 60 &&
        gfxOk &&
        threeHits.length === 0 &&
        leaks.length === 0 &&
        bucket.consoleErrors.length === 0 &&
        bucket.pageErrors.length === 0 &&
        bucket.failedRequests.length === 0 &&
        bucket.cspViolations.length === 0;
      return {
        ok,
        hasCsp,
        backend: gameQa.backend,
        wasmBytes: gameQa.wasmBytes,
        bloodCanvasStats,
        ...(checkGfxToggle ? { gfxToggleResult } : {}),
        threeRequests: threeHits,
        leakedNonW1Assets: leaks,
        qaErrors: gameQa.errors,
        consoleErrors: [...bucket.consoleErrors],
        pageErrors: [...bucket.pageErrors],
        failedRequests: [...bucket.failedRequests],
        cspViolations: [...bucket.cspViolations],
      };
    };

    const runStudioSmoke = async (routePath, label, fullApiCheck) => {
      resetBucket(label);
      await cdp.send('Page.navigate', { url: `${base}${routePath}` });
      let editorQa = null;
      const tEd = Date.now();
      while (Date.now() - tEd < READY_TIMEOUT_MS) {
        editorQa = await evalJs(
          cdp,
          'window.__SMW_BLOOD_WEB__ ? { ready: window.__SMW_BLOOD_WEB__.ready, inStudio: window.__SMW_BLOOD_WEB__.inStudio, backend: window.__SMW_BLOOD_WEB__.backend, errors: window.__SMW_BLOOD_WEB__.errors } : null',
          false,
        );
        if (editorQa?.ready) break;
        await sleep(250);
      }
      if (!editorQa?.ready || !editorQa?.inStudio) {
        throw new Error(`${label} did not reach ready studio state: ${JSON.stringify(editorQa)}`);
      }
      const studioApiCheck = fullApiCheck
        ? await evalJs(
            cdp,
            `(async () => {
              const waitReady = window.__EDITOR_API__?.wait3dReady;
              if (waitReady) await waitReady();
              await window.__SMW_BLOOD_WEB__.waitFrames(4);
              const api = window.__EDITOR_API__;
              if (!window.__EDITOR_READY__ || !api) {
                return { ok: false, reason: 'missing __EDITOR_API__' };
              }
              const stats0 = api.getStats();
              api.setCameraPreset('hero_angle');
              const pHero = api.getCameraPreset();
              api.setCameraPreset('gameplay');
              const pBack = api.getCameraPreset();
              api.setDirectEdit3d(true);
              const directOn = api.isDirectEdit3d();
              const coinBefore = api.getLevel().coins?.length ?? 0;
              const added = api.addEntity('coin', 240, 200);
              const coinAdded = api.getLevel().coins?.length ?? 0;
              const gizmo = api.get3dGizmoState();
              const undone = api.undo();
              const coinAfterUndo = api.getLevel().coins?.length ?? 0;
              await api.startEndlessWorkshop();
              const endlessSnap = api.getEndlessSnapshot();
              api.stopEndlessWorkshop();
              const endlessAfterStop = api.getEndlessSnapshot();
              await window.__SMW_BLOOD_WEB__.waitFrames(2);
              return {
                ok:
                  Boolean(stats0?.ready) &&
                  pHero === 'hero_angle' &&
                  pBack === 'gameplay' &&
                  directOn === true &&
                  Boolean(added) &&
                  coinAdded === coinBefore + 1 &&
                  gizmo.hasSelectionBox === true &&
                  undone === true &&
                  coinAfterUndo === coinBefore &&
                  Boolean(endlessSnap) &&
                  endlessAfterStop === null,
                ready: Boolean(stats0?.ready),
                pHero,
                pBack,
                directOn,
                coinBefore,
                coinAdded,
                coinAfterUndo,
                gizmo,
                endlessActive: Boolean(endlessSnap),
                endlessAfterStop,
              };
            })()`,
            true,
          )
        : await evalJs(
            cdp,
            `(async () => {
              const waitReady = window.__EDITOR_API__?.wait3dReady;
              if (waitReady) await waitReady();
              await window.__SMW_BLOOD_WEB__.waitFrames(4);
              const ok = Boolean(window.__EDITOR_READY__ && window.__EDITOR_API__?.getStats?.()?.ready);
              return { ok };
            })()`,
            true,
          );
      await collectCsp();
      const threeHits = bucket.requestedUrls.filter((u) => /vendor-three|engine-shaders/i.test(u));
      const ok =
        editorQa.ready &&
        editorQa.inStudio &&
        studioApiCheck.ok &&
        threeHits.length === 0 &&
        editorQa.errors.length === 0 &&
        bucket.consoleErrors.length === 0 &&
        bucket.pageErrors.length === 0 &&
        bucket.failedRequests.length === 0 &&
        bucket.cspViolations.length === 0;
      return {
        ok,
        backend: editorQa.backend,
        inStudio: editorQa.inStudio,
        studioApiCheck,
        threeRequests: threeHits,
        qaErrors: editorQa.errors,
        consoleErrors: [...bucket.consoleErrors],
        pageErrors: [...bucket.pageErrors],
        failedRequests: [...bucket.failedRequests],
        cspViolations: [...bucket.cspViolations],
      };
    };

    const runAboutSmoke = async (routePath, label) => {
      resetBucket(label);
      await cdp.send('Page.navigate', { url: `${base}${routePath}` });
      let aboutReady = false;
      const tAb = Date.now();
      while (Date.now() - tAb < READY_TIMEOUT_MS) {
        aboutReady = Boolean(await evalJs(cdp, 'window.__ABOUT_READY__ === true', false));
        if (aboutReady) break;
        await sleep(200);
      }
      if (!aboutReady) throw new Error(`${label} did not reach window.__ABOUT_READY__`);
      const brokenImages = await evalJs(
        cdp,
        `(async () => {
          const imgs = Array.from(document.querySelectorAll('img'));
          for (const img of imgs) { img.loading = 'eager'; }
          await Promise.all(imgs.map((img) => {
            if (img.complete) return Promise.resolve();
            return new Promise((res) => {
              img.addEventListener('load', res, { once: true });
              img.addEventListener('error', res, { once: true });
              setTimeout(res, 5000);
            });
          }));
          return imgs.filter((img) => !img.complete || img.naturalWidth === 0).map((img) => img.getAttribute('src'));
        })()`,
        true,
      );
      await collectCsp();
      const threeHits = bucket.requestedUrls.filter((u) => /vendor-three|engine-shaders/i.test(u));
      const ok =
        brokenImages.length === 0 &&
        threeHits.length === 0 &&
        bucket.consoleErrors.length === 0 &&
        bucket.pageErrors.length === 0 &&
        bucket.failedRequests.length === 0 &&
        bucket.cspViolations.length === 0;
      return {
        ok,
        aboutReady,
        brokenImages,
        threeRequests: threeHits,
        consoleErrors: [...bucket.consoleErrors],
        pageErrors: [...bucket.pageErrors],
        failedRequests: [...bucket.failedRequests],
        cspViolations: [...bucket.cspViolations],
      };
    };

    // 1. Production root `/` (Blood + Fletch Wasm32)
    const rootReport = await runGameSmoke('?backend=webgl2', '/', true);
    // 2. Production Studio `/editor/` (Blood + Fletch Wasm32)
    const editorReport = await runStudioSmoke('editor/?backend=webgl2', '/editor/', true);
    // 3. About showcase `/about/` (pure Canvas2D)
    const aboutReport = await runAboutSmoke('about/', '/about/');

    const summary = {
      ok: rootReport.ok && editorReport.ok && aboutReport.ok,
      root: rootReport,
      editor: editorReport,
      about: aboutReport,
    };
    console.log(JSON.stringify(summary, null, 2));
    exitCode = summary.ok ? 0 : 1;
  } catch (err) {
    console.error('[verify-ci-smoke] FATAL:', err instanceof Error ? err.stack || err.message : String(err));
    exitCode = 1;
  } finally {
    if (cdp) cdp.close();
    if (proc.exitCode === null && !proc.killed) {
      const exitDone = new Promise((resolve) => {
        const t = setTimeout(resolve, 3000);
        proc.once('close', () => {
          clearTimeout(t);
          resolve();
        });
        proc.once('exit', () => {
          clearTimeout(t);
          resolve();
        });
      });
      try {
        proc.kill('SIGKILL');
      } catch {}
      await exitDone;
    }
    server.close();
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {}
    process.exit(exitCode);
  }
}

await main();
