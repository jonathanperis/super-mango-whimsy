#!/usr/bin/env bun
/**
 * Super Mango Whimsy — Blood Wasm32 Web (WebGPU & WebGL2) Chrome CDP Verifier & Capture Harness.
 *
 * Usage:
 *   bun scripts/verify-blood-web-cdp.mjs --dir dist --backend webgpu --screenshots /tmp/smw_blood_web_wgpu
 *   bun scripts/verify-blood-web-cdp.mjs --dir dist --backend webgl2
 *   bun scripts/verify-blood-web-cdp.mjs --url https://jonathanperis.dev/super-mango-whimsy/ --smoke-only
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const argv = process.argv.slice(2);
const flag = (k) => argv.includes(k);
const opt = (k, def = null) => {
  const i = argv.indexOf(k);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : def;
};

const DIST_DIR = opt('--dir') ? path.resolve(opt('--dir')) : null;
const LIVE_URL_RAW = opt('--url');
const LIVE_URL = LIVE_URL_RAW ? (LIVE_URL_RAW.endsWith('/') ? LIVE_URL_RAW : `${LIVE_URL_RAW}/`) : null;
const BACKEND = opt('--backend', 'auto');
const SHOT_DIR = opt('--screenshots') ? path.resolve(opt('--screenshots')) : null;
const SMOKE_ONLY = flag('--smoke-only');
const PORT = Number(opt('--port', '4193'));
const CDP_PORT = PORT + 5100;

if (!DIST_DIR && !LIVE_URL) {
  console.error('Provide --dir <distDir> or --url <https://...>');
  process.exit(1);
}

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);
const CHROME = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
if (!CHROME) {
  console.error('Chrome/Chromium binary not found. Set CHROME_PATH.');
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
  '.ogg': 'audio/ogg',
  '.txt': 'text/plain; charset=utf-8',
};

const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.webmanifest', '.wasm', '.glb', '.svg', '.txt']);

const NON_W1_BIOME_KEYS = [
  'canopy_leaf_', 'canopy_bark_', 'basalt_cap_', 'basalt_cliff_',
  'cloud_turf_', 'limestone_cliff_', 'castle_cap_', 'castle_brick_',
  'glacier_snow_', 'glacier_cliff_', 'whimsy_cap_', 'whimsy_cliff_',
  'axe_trap.glb', 'circular_saw.glb', 'spike_block.glb', 'flame.glb',
  'bird.glb', 'faster_bird.glb', 'jumping_spider.glb', 'faster_fish.glb',
  'bgm_canopy_', 'bgm_volcanic_', 'bgm_cloudspire_', 'bgm_obsidian_', 'bgm_frostbite_', 'bgm_whimsy_',
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function startStaticServer(rootDir, port) {
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url || '/', `http://127.0.0.1:${port}`);
    let rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
    let filePath = path.resolve(rootDir, rel || 'index.html');
    if (filePath !== rootDir && !filePath.startsWith(rootDir + path.sep)) {
      res.writeHead(403); res.end('Forbidden'); return;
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
          res.writeHead(404); res.end('Not found'); return;
        }
      } else if (code === 'ENOENT' || code === 'ENOTDIR') {
        if (!path.extname(u.pathname)) {
          try {
            const body = fs.readFileSync(path.join(rootDir, '404.html'));
            res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': body.byteLength });
            res.end(body);
            return;
          } catch {
            // Fall through to plain 404
          }
        }
        res.writeHead(404); res.end('Not found'); return;
      } else {
        res.writeHead(500); res.end('Internal error'); return;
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
  send(method, params = {}, timeoutMs = 30000) {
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
    try { this.ws.close(); } catch {}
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

async function capturePng(cdp, outPath) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const r = await cdp.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(outPath, Buffer.from(r.data, 'base64'));
}

const CANVAS_CLIP = { x: 240, y: 140, width: 800, height: 440, scale: 1 };

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function measurePngMeanY(pngBuf) {
  if (!pngBuf || pngBuf.length < 33) return 0;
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
  if (!width || !height || bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) return 0;
  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const cur = new Uint8Array(stride);
  const prev = new Uint8Array(stride);
  let sumY = 0;
  let count = 0;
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
      sumY += 0.2126 * cur[p] + 0.7152 * cur[p + 1] + 0.0722 * cur[p + 2];
      count++;
    }
    prev.set(cur);
  }
  return count > 0 ? sumY / count : 0;
}

async function captureCanvasClipPng(cdp) {
  const r = await cdp.send('Page.captureScreenshot', { format: 'png', clip: CANVAS_CLIP });
  return r.data || '';
}

async function hashCanvasSample(cdp) {
  const d = await captureCanvasClipPng(cdp);
  let h = 2166136261;
  for (let i = 0; i < d.length; i += 7) {
    h ^= d.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${(h >>> 0).toString(16)}:${d.length}`;
}

async function main() {
  const baseUrl = LIVE_URL || `http://127.0.0.1:${PORT}/blood/`;
  const assetRootUrl = /\/blood\/$/.test(baseUrl) ? new URL('../', baseUrl).toString() : baseUrl;
  const server = DIST_DIR ? await startStaticServer(DIST_DIR, PORT) : null;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smw-blood-cdp-'));
  const chromeArgs = [
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${userDataDir}`,
    '--window-size=1280,720',
    '--headless=new',
    '--mute-audio',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu-sandbox',
    '--enable-unsafe-webgpu',
    '--ignore-gpu-blocklist',
    '--autoplay-policy=no-user-gesture-required',
    ...(process.platform === 'darwin'
      ? ['--use-angle=metal', '--enable-features=Vulkan,UnsafeWebGPU']
      : ['--use-gl=angle', '--use-angle=swiftshader-webgl', '--enable-unsafe-swiftshader']),
    'about:blank',
  ];
  const WGPU_ERR_RE = /Invalid (RenderPipeline|CommandBuffer|BindGroup|Texture|ShaderModule)|minBindingSize|Device lost|Failed to create.*pipeline|WebGPU.*(error|fail|invalid)/i;
  const proc = spawn(CHROME, chromeArgs, { stdio: ['ignore', 'ignore', 'pipe'] });
  const gpuErrors = [];
  proc.stderr?.on('data', (chunk) => {
    const txt = chunk.toString('utf8');
    if (WGPU_ERR_RE.test(txt) && gpuErrors.length < 20) {
      gpuErrors.push(txt.trim().slice(0, 240));
    }
  });
  let cdp = null;
  let exitCode = 1;
  try {
    const targets = await waitForJson(`http://127.0.0.1:${CDP_PORT}/json/list`, 20000);
    const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
    const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    cdp = new CdpClient(ws);

    const consoleErrors = [];
    const pageErrors = [];
    const failedRequests = [];
    const reqMeta = new Map();
    const w1Assets = new Set();
    let w1TransferBytes = 0;
    let w1RawBytes = 0;
    let trackingW1 = true;

    cdp.on('Runtime.consoleAPICalled', (p) => {
      if (p.type === 'error') consoleErrors.push(p.args.map((a) => a.value ?? a.description ?? '').join(' '));
    });
    cdp.on('Runtime.exceptionThrown', (p) => pageErrors.push(p.exceptionDetails?.text || 'exception'));
    cdp.on('Log.entryAdded', (p) => {
      const txt = p.entry?.text || '';
      if (WGPU_ERR_RE.test(txt) || (p.entry?.level === 'error' && /WebGPU|Dawn|shader|pipeline/i.test(txt))) {
        if (gpuErrors.length < 20) gpuErrors.push(txt);
      }
    });
    cdp.on('Network.requestWillBeSent', (p) => {
      if (trackingW1 && p.request?.url?.startsWith(assetRootUrl)) {
        reqMeta.set(p.requestId, p.request.url);
        w1Assets.add(p.request.url.slice(assetRootUrl.length));
      }
    });
    cdp.on('Network.responseReceived', (p) => {
      if (p.response.status >= 400 && !p.response.url.includes('/nonexistent-404-check')) {
        failedRequests.push(`${p.response.status} ${p.response.url}`);
      }
      const cl = Number(p.response.headers?.['content-length'] || p.response.headers?.['Content-Length'] || 0);
      if (trackingW1 && reqMeta.has(p.requestId) && cl > 0) w1RawBytes += cl;
    });
    cdp.on('Network.loadingFinished', (p) => {
      if (trackingW1 && reqMeta.has(p.requestId)) w1TransferBytes += Number(p.encodedDataLength || 0);
    });

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await cdp.send('Log.enable');
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        window.__SMW_WGPU_ERRORS__ = [];
        if (typeof GPUAdapter !== 'undefined' && GPUAdapter.prototype.requestDevice) {
          const orig = GPUAdapter.prototype.requestDevice;
          GPUAdapter.prototype.requestDevice = async function(...args) {
            const dev = await orig.apply(this, args);
            try {
              dev.addEventListener('uncapturederror', (ev) => {
                if (window.__SMW_WGPU_ERRORS__.length < 20) {
                  window.__SMW_WGPU_ERRORS__.push(ev?.error?.message || String(ev));
                }
              });
            } catch {}
            return dev;
          };
        }
      })();`,
    });
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

    const q = new URLSearchParams();
    if (BACKEND && BACKEND !== 'auto') q.set('backend', BACKEND);
    q.set('shot', 'spawn');
    await cdp.send('Page.navigate', { url: `${baseUrl}?${q.toString()}` });

    const readyTimeoutMs = process.platform === 'linux' ? 90000 : 45000;
    const tWait = Date.now();
    let qa = null;
    while (Date.now() - tWait < readyTimeoutMs) {
      qa = await evalJs(cdp, 'window.__SMW_BLOOD_WEB__ ? { ready: window.__SMW_BLOOD_WEB__.ready, backend: window.__SMW_BLOOD_WEB__.backend, errors: window.__SMW_BLOOD_WEB__.errors, modelsLoaded: window.__SMW_BLOOD_WEB__.modelsLoaded, skinnedLoaded: window.__SMW_BLOOD_WEB__.skinnedLoaded, texturesLoaded: window.__SMW_BLOOD_WEB__.texturesLoaded, coldStartMs: window.__SMW_BLOOD_WEB__.coldStartMs, wasmBytes: window.__SMW_BLOOD_WEB__.wasmBytes, wasmMemoryBytes: window.__SMW_BLOOD_WEB__.wasmMemoryBytes, meshSyncCount: window.__SMW_BLOOD_WEB__.meshSyncCount, texSyncCount: window.__SMW_BLOOD_WEB__.texSyncCount } : null', false);
      if (qa?.ready) break;
      if (qa?.errors?.length && /unavailable|failed to fetch|trap/i.test(qa.errors.join(' '))) break;
      await sleep(250);
    }
    if (!qa?.ready) throw new Error(`App did not reach ready state: ${JSON.stringify(qa)} console=${JSON.stringify(consoleErrors)} page=${JSON.stringify(pageErrors)} net=${JSON.stringify(failedRequests)}`);

    let canvasMeanY = 0;
    let canvasNonBlack = false;
    await evalJs(cdp, 'window.__SMW_BLOOD_WEB__.waitFrames(20)');
    trackingW1 = false;
    const leakedNonW1Assets = [...w1Assets].filter((u) => NON_W1_BIOME_KEYS.some((k) => u.includes(k)));
    canvasMeanY = Number(measurePngMeanY(Buffer.from(await captureCanvasClipPng(cdp), 'base64')).toFixed(2));
    canvasNonBlack = canvasMeanY > 12;

    // Steady-state 120-frame timing & JS heap sample
    const perf = await evalJs(cdp, `(async () => {
      const api = window.__SMW_BLOOD_WEB__;
      const times = [];
      let prev = performance.now();
      for (let i = 0; i < 120; i++) {
        await api.waitFrames(1);
        const now = performance.now();
        times.push(now - prev);
        prev = now;
      }
      times.sort((a, b) => a - b);
      const avg = times.reduce((a, b) => a + b, 0) / times.length;
      const p95 = times[Math.min(times.length - 1, Math.floor(times.length * 0.95))];
      return {
        avgFrameMs: Number(avg.toFixed(2)),
        p95FrameMs: Number(p95.toFixed(2)),
        fps: Number((1000 / Math.max(0.01, avg)).toFixed(2)),
        apiAvgMs: Number(api.avgFrameMs.toFixed(2)),
        wasmMemoryBytes: api.wasmMemoryBytes,
        meshSyncCount: api.meshSyncCount,
        texSyncCount: api.texSyncCount,
        jsHeapUsedBytes: performance.memory ? performance.memory.usedJSHeapSize : 0,
      };
    })()`, true);

    let inputMotionOk = true;
    let playerDeltaX = 0;
    if (!SMOKE_ONLY) {
      if (SHOT_DIR) {
        await evalJs(cdp, 'window.__SMW_BLOOD_WEB__.setQaCamera(true, 4.35, 64, 220); window.__SMW_BLOOD_WEB__.waitFrames(8);');
        await capturePng(cdp, path.join(SHOT_DIR, '1_1_spawn.png'));
        await evalJs(cdp, 'window.__SMW_BLOOD_WEB__.setQaCamera(true, 12.2, 416, 220); window.__SMW_BLOOD_WEB__.waitFrames(8);');
        await capturePng(cdp, path.join(SHOT_DIR, '1_1_mid_valley.png'));
        await evalJs(cdp, 'window.__SMW_BLOOD_WEB__.setQaCamera(true, 36.6, 1648, 188); window.__SMW_BLOOD_WEB__.waitFrames(8);');
        await capturePng(cdp, path.join(SHOT_DIR, '1_1_goal.png'));
        const worldCams = {
          2: [11.4, 390, 220],
          3: [8.8, 216, 188],
          4: [11.8, 448, 188],
          5: [12.6, 392, 220],
          6: [11.2, 438, 220],
          7: [16.4, 536, 140],
        };
        for (let w = 2; w <= 7; w += 1) {
          const [camX, px, py] = worldCams[w];
          await evalJs(cdp, `window.__SMW_BLOOD_WEB__.selectStage('w${w}_p1').then(() => { window.__SMW_BLOOD_WEB__.setQaCamera(true, ${camX}, ${px}, ${py}); return window.__SMW_BLOOD_WEB__.waitFrames(18); })`);
          await capturePng(cdp, path.join(SHOT_DIR, `worlds/${w}_1.png`));
        }
        await evalJs(cdp, `window.__SMW_BLOOD_WEB__.selectStage('w1_p1').then(() => window.__SMW_BLOOD_WEB__.waitFrames(8))`);
      }

      // Live input motion check (assert real physics displacement + presented frame change)
      await evalJs(cdp, 'window.__SMW_BLOOD_WEB__.setQaCamera(false, 0, 0, 0); window.__SMW_BLOOD_WEB__.waitFrames(6);');
      const xBefore = await evalJs(cdp, 'window.__SMW_BLOOD_WEB__.playerX', false);
      const hBefore = await hashCanvasSample(cdp);
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'ArrowRight', key: 'ArrowRight', windowsVirtualKeyCode: 39 });
      await sleep(750);
      await evalJs(cdp, 'window.__SMW_BLOOD_WEB__.waitFrames(4)');
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'ArrowRight', key: 'ArrowRight', windowsVirtualKeyCode: 39 });
      await evalJs(cdp, 'window.__SMW_BLOOD_WEB__.waitFrames(4)');
      const xAfter = await evalJs(cdp, 'window.__SMW_BLOOD_WEB__.playerX', false);
      const hAfter = await hashCanvasSample(cdp);
      playerDeltaX = Number((xAfter - xBefore).toFixed(3));
      inputMotionOk = Number.isFinite(xBefore) && Number.isFinite(xAfter) && (xAfter - xBefore) > 0.25 && hBefore !== hAfter;
    }

    // Capture game-page uncaptured WebGPU errors before navigating to /editor/
    const gameWgpuErrors = await evalJs(cdp, 'Array.isArray(window.__SMW_WGPU_ERRORS__) ? window.__SMW_WGPU_ERRORS__ : []', false);
    for (const msg of gameWgpuErrors || []) {
      if (gpuErrors.length < 20 && !gpuErrors.includes(msg)) gpuErrors.push(msg);
    }

    // Check /editor/ route (preserve explicit ?backend= for A/B testing)
    const editorQuery = BACKEND && BACKEND !== 'auto' ? `?backend=${encodeURIComponent(BACKEND)}` : '';
    const editorUrl = new URL(`editor/${editorQuery}`, baseUrl).toString();
    await cdp.send('Page.navigate', { url: editorUrl });
    let editorQa = null;
    const tEd = Date.now();
    while (Date.now() - tEd < readyTimeoutMs) {
      editorQa = await evalJs(cdp, 'window.__SMW_BLOOD_WEB__ ? { ready: window.__SMW_BLOOD_WEB__.ready, inStudio: window.__SMW_BLOOD_WEB__.inStudio, backend: window.__SMW_BLOOD_WEB__.backend } : null', false);
      if (editorQa?.ready) break;
      await sleep(250);
    }
    if (!editorQa?.ready || !editorQa?.inStudio) {
      throw new Error(`Studio /editor/ did not reach ready state: ${JSON.stringify(editorQa)}`);
    }
    await evalJs(cdp, 'window.__SMW_BLOOD_WEB__.waitFrames(12)');
    if (SHOT_DIR && !SMOKE_ONLY) {
      await capturePng(cdp, path.join(SHOT_DIR, 'editor_studio.png'));
    }

    const wgpuUncaptured = await evalJs(cdp, 'Array.isArray(window.__SMW_WGPU_ERRORS__) ? window.__SMW_WGPU_ERRORS__ : []', false);
    for (const msg of wgpuUncaptured || []) {
      if (gpuErrors.length < 20 && !gpuErrors.includes(msg)) gpuErrors.push(msg);
    }

    const aboutUrl = /\/blood\/$/.test(baseUrl) ? new URL('../about/', baseUrl).toString() : new URL('about/', baseUrl).toString();
    const aboutRes = await fetch(aboutUrl);
    const nfRes = await fetch(new URL('nonexistent-404-check', baseUrl).toString());
    const report = {
      ok: consoleErrors.length === 0 && pageErrors.length === 0 && failedRequests.length === 0 && gpuErrors.length === 0 && canvasNonBlack && leakedNonW1Assets.length === 0 && qa.errors.length === 0 && inputMotionOk && aboutRes.status === 200 && nfRes.status === 404,
      url: baseUrl,
      backend: qa.backend,
      editorBackend: editorQa.backend,
      coldStartMs: Number(qa.coldStartMs.toFixed(1)),
      wasmBytes: qa.wasmBytes,
      w1TransferBytes,
      w1RawBytes,
      w1AssetCount: w1Assets.size,
      leakedNonW1Assets,
      ...perf,
      modelsLoaded: qa.modelsLoaded,
      skinnedLoaded: qa.skinnedLoaded,
      texturesLoaded: qa.texturesLoaded,
      canvasMeanY,
      canvasNonBlack,
      inputMotionOk,
      playerDeltaX,
      aboutStatus: aboutRes.status,
      notFoundStatus: nfRes.status,
      qaErrors: qa.errors,
      gpuErrors,
      consoleErrors,
      pageErrors,
      failedRequests,
      screenshotsDir: SHOT_DIR,
    };
    console.log(JSON.stringify(report, null, 2));
    exitCode = report.ok ? 0 : 1;
  } finally {
    if (cdp) cdp.close();
    try { proc.kill('SIGKILL'); } catch {}
    if (server) server.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
    process.exit(exitCode);
  }
}

await main();
