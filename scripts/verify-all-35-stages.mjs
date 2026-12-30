#!/usr/bin/env node
/**
 * Super Mango Whimsy — Automated All-35-Stage Playability, Luminance & Portrait CDP Verifier.
 *
 * Usage:
 *   node scripts/verify-all-35-stages.mjs --dir dist --backend webgl2
 *   node scripts/verify-all-35-stages.mjs --url https://jonathanperis.dev/super-mango-whimsy/ --backend webgpu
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
const LIVE_URL_RAW = opt('--url');
const LIVE_URL = LIVE_URL_RAW ? normalizeBaseUrl(LIVE_URL_RAW) : null;
const BACKEND = opt('--backend', 'auto');
const PORT = Number(opt('--port', '4197'));
const CDP_PORT = PORT + 5200;
const READY_TIMEOUT_MS = Number(opt('--timeout-ms', '90000'));

function normalizeBaseUrl(rawUrl) {
  const withSlash = rawUrl.endsWith('/') ? rawUrl : `${rawUrl}/`;
  return withSlash.replace(/\/blood\/$/i, '/');
}

function resolveBloodUrl(baseUrl, backend) {
  const normalized = normalizeBaseUrl(baseUrl);
  const backendQuery = backend && backend !== 'auto' ? `?backend=${encodeURIComponent(backend)}` : '';
  return `${normalized}blood/${backendQuery}`;
}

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

const ALL_STAGES = [];
for (let w = 1; w <= 7; w += 1) {
  for (let p = 1; p <= 5; p += 1) {
    ALL_STAGES.push(`w${w}_p${p}`);
  }
}
const PORTRAIT_STAGES = ['w1_p1', 'w3_p5', 'w6_p2', 'w7_p5'];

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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
      if (err && typeof err === 'object' && err.code === 'EISDIR') {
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
    const ct = MIME[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': ct, 'Content-Length': raw.byteLength, 'Cache-Control': 'no-store' });
    res.end(raw);
  });
  return new Promise((resolve, reject) => {
    srv.on('error', reject);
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

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function measurePngStats(pngBuf, bottomCssRows = 0, viewportCssH = 852, topSkipCssRows = 0) {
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
  const bRows = bottomCssRows > 0 ? Math.min(height, Math.max(1, Math.round(height * (bottomCssRows / Math.max(1, viewportCssH))))) : 0;
  const topSkipPx = topSkipCssRows > 0 ? Math.min(height - 1, Math.round(height * (topSkipCssRows / Math.max(1, viewportCssH)))) : 0;
  let sumY = 0;
  let black = 0;
  let dark18 = 0;
  let gTotal = 0;
  let gDark18 = 0;
  let bTotal = 0;
  let bBlack = 0;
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
    const inBottom = bRows > 0 && y >= height - bRows;
    const inGameplay = y >= topSkipPx;
    for (let x = 0; x < width; x++) {
      const p = x * bpp;
      const r = cur[p];
      const g = cur[p + 1];
      const bl = cur[p + 2];
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
      sumY += lum;
      if (r === 0 && g === 0 && bl === 0) black++;
      if (lum < 18) dark18++;
      if (inGameplay) {
        gTotal++;
        if (lum < 18) gDark18++;
      }
      if (inBottom) {
        bTotal++;
        if (r === 0 && g === 0 && bl === 0) bBlack++;
      }
    }
    prev.set(cur);
  }
  return {
    ok: true,
    width,
    height,
    meanLuminance: Number((sumY / total).toFixed(2)),
    exactBlackPct: Number(((black * 100) / total).toFixed(3)),
    darkY18Pct: Number(((dark18 * 100) / total).toFixed(3)),
    gameplayDarkY18Pct: gTotal > 0 ? Number(((gDark18 * 100) / gTotal).toFixed(3)) : Number(((dark18 * 100) / total).toFixed(3)),
    bottom200ExactBlackPct: bTotal > 0 ? Number(((bBlack * 100) / bTotal).toFixed(3)) : 0,
  };
}

async function sampleCanvasStats(cdp, bottomRows = 0, viewportCssH = 852, topSkipRows = 0) {
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
  return measurePngStats(Buffer.from(shot.data || '', 'base64'), bottomRows, viewportCssH, topSkipRows);
}

const READ_BLOOD_STATE_EXPR = `(() => {
  const g = window.__SMW_BLOOD_WEB__;
  if (!g) return null;
  return {
    ready: Boolean(g.ready),
    backend: g.backend,
    stageId: g.stageId,
    playerX: Number(g.playerX ?? 0),
    wasmBytes: Number(g.wasmBytes ?? 0),
    coldStartMs: Number(g.coldStartMs ?? 0),
    errors: Array.isArray(g.errors) ? g.errors : [],
  };
})()`;

async function waitForBloodReady(cdp) {
  const t0 = Date.now();
  while (Date.now() - t0 < READY_TIMEOUT_MS) {
    const st = await evalJs(cdp, READ_BLOOD_STATE_EXPR, false);
    if (st && st.ready) return st;
    await sleep(250);
  }
  throw new Error('Timed out waiting for __SMW_BLOOD_WEB__.ready');
}

async function main() {
  const server = DIST_DIR ? await startStaticServer(DIST_DIR, PORT) : null;
  const baseUrl = LIVE_URL || `http://127.0.0.1:${PORT}/`;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smw-35stages-'));
  const chromeArgs = [
    '--headless=new',
    '--mute-audio',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu-sandbox',
    '--use-gl=angle',
    ...(process.platform === 'darwin'
      ? ['--use-angle=metal', '--enable-features=Vulkan,UnsafeWebGPU']
      : []),
    '--enable-webgl',
    '--enable-unsafe-webgpu',
    '--ignore-gpu-blocklist',
    '--window-size=1280,720',
    `--user-data-dir=${userDataDir}`,
    `--remote-debugging-port=${CDP_PORT}`,
    'about:blank',
  ];
  const proc = spawn(CHROME, chromeArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
  let cdp = null;
  let exitCode = 1;

  try {
    const targets = await waitForJson(`http://127.0.0.1:${CDP_PORT}/json/list`, 20000);
    const page = targets.find((t) => t.type === 'page') || targets[0];
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
      ws.addEventListener('open', res, { once: true });
      ws.addEventListener('error', rej, { once: true });
    });
    cdp = new CdpClient(ws);

    const consoleErrors = [];
    const pageErrors = [];
    const failedRequests = [];
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 720,
      deviceScaleFactor: 1,
      mobile: false,
    });
    cdp.on('Runtime.consoleAPICalled', (p) => {
      if (p.type === 'error') {
        consoleErrors.push((p.args || []).map((a) => a.value ?? a.description ?? '').join(' '));
      }
    });
    cdp.on('Runtime.exceptionThrown', (p) => {
      pageErrors.push(p.exceptionDetails?.text || 'exception');
    });
    cdp.on('Network.loadingFailed', (p) => {
      if (!p.canceled) failedRequests.push(`${p.errorText} (${p.requestId})`);
    });

    await cdp.send('Page.navigate', { url: resolveBloodUrl(baseUrl, BACKEND) });
    const bootState = await waitForBloodReady(cdp);

    const stageResults = [];
    for (const sid of ALL_STAGES) {
      const t0 = Date.now();
      const selected = await evalJs(
        cdp,
        `window.__SMW_BLOOD_WEB__.selectStage(${JSON.stringify(sid)})`,
        true,
      );
      await evalJs(cdp, 'window.__SMW_BLOOD_WEB__.waitFrames(8)', true);
      const stats = await sampleCanvasStats(cdp, 0, 720, 90);
      const before = await evalJs(cdp, READ_BLOOD_STATE_EXPR, false);
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight' });
      await evalJs(cdp, 'window.__SMW_BLOOD_WEB__.waitFrames(15)', true);
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight' });
      const after = await evalJs(cdp, READ_BLOOD_STATE_EXPR, false);
      const deltaX = Number(((after?.playerX ?? 0) - (before?.playerX ?? 0)).toFixed(3));
      const darkGateOk =
        sid === 'w5_p1'
          ? stats.gameplayDarkY18Pct < 12 && stats.meanLuminance >= 50 && stats.meanLuminance <= 105
          : true;
      const ok = Boolean(selected) && stats.ok && stats.meanLuminance >= 20 && darkGateOk && deltaX > 0.08 && (after?.errors?.length ?? 0) === 0;
      stageResults.push({
        id: sid,
        ok,
        selected: Boolean(selected),
        ms: Date.now() - t0,
        meanLuminance: stats.meanLuminance,
        exactBlackPct: stats.exactBlackPct,
        darkY18Pct: stats.darkY18Pct,
        gameplayDarkY18Pct: stats.gameplayDarkY18Pct,
        playerDeltaX: deltaX,
        errors: after?.errors ?? [],
      });
    }

    // Mobile portrait framing sweep (393x852)
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 393,
      height: 852,
      deviceScaleFactor: 2,
      mobile: true,
    });
    const portraitResults = [];
    for (const sid of PORTRAIT_STAGES) {
      const selected = await evalJs(
        cdp,
        `window.__SMW_BLOOD_WEB__.selectStage(${JSON.stringify(sid)})`,
        true,
      );
      await evalJs(cdp, 'window.__SMW_BLOOD_WEB__.waitFrames(8)', true);
      const stats = await sampleCanvasStats(cdp, 200, 852);
      const st = await evalJs(cdp, READ_BLOOD_STATE_EXPR, false);
      const ok =
        Boolean(selected) &&
        stats.ok &&
        stats.meanLuminance >= 25 &&
        stats.bottom200ExactBlackPct < 1 &&
        (st?.errors?.length ?? 0) === 0;
      portraitResults.push({
        id: sid,
        ok,
        meanLuminance: stats.meanLuminance,
        exactBlackPct: stats.exactBlackPct,
        bottom200ExactBlackPct: stats.bottom200ExactBlackPct,
        errors: st?.errors ?? [],
      });
    }

    const stagesPassed = stageResults.filter((r) => r.ok).length;
    const portraitPassed = portraitResults.filter((r) => r.ok).length;
    const allOk =
      stagesPassed === ALL_STAGES.length &&
      portraitPassed === PORTRAIT_STAGES.length &&
      consoleErrors.length === 0 &&
      pageErrors.length === 0 &&
      failedRequests.length === 0;

    const w5p1 = stageResults.find((r) => r.id === 'w5_p1');
    const w5p1MeanLuminance = w5p1?.meanLuminance ?? null;
    const w5p1DarkY18Pct = w5p1?.darkY18Pct ?? null;
    const w5p1GameplayDarkY18Pct = w5p1?.gameplayDarkY18Pct ?? null;
    const w5p1DarkGateOk =
      typeof w5p1GameplayDarkY18Pct === 'number' &&
      w5p1GameplayDarkY18Pct < 12 &&
      typeof w5p1MeanLuminance === 'number' &&
      w5p1MeanLuminance >= 50 &&
      w5p1MeanLuminance <= 105;

    console.log(
      JSON.stringify(
        {
          ok: allOk,
          backend: bootState.backend,
          wasmBytes: bootState.wasmBytes,
          coldStartMs: bootState.coldStartMs,
          stagesPassed: `${stagesPassed}/${ALL_STAGES.length}`,
          portraitPassed: `${portraitPassed}/${PORTRAIT_STAGES.length}`,
          w5p1MeanLuminance,
          w5p1DarkY18Pct,
          w5p1GameplayDarkY18Pct,
          w5p1DarkGateOk,
          consoleErrors,
          pageErrors,
          failedRequests,
          failedStages: stageResults.filter((r) => !r.ok),
          failedPortraits: portraitResults.filter((r) => !r.ok),
          stages: stageResults,
          portraits: portraitResults,
        },
        null,
        2,
      ),
    );
    exitCode = allOk ? 0 : 1;
  } catch (err) {
    console.error('[verify-all-35-stages] FATAL:', err instanceof Error ? err.stack || err.message : String(err));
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
    if (server) server.close();
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {}
    process.exit(exitCode);
  }
}

await main();
