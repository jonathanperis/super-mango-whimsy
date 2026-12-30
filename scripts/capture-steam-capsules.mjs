#!/usr/bin/env bun
/**
 * Capture live 3D diorama Steam Store capsule screenshots (and optional World 1
 * Phase 2 visual parity reference shots) from the built `dist/`.
 *
 * Usage:
 *   bun run build && bun scripts/capture-steam-capsules.mjs
 *   bun run build && bun scripts/capture-steam-capsules.mjs --with-parity
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const argv = new Set(process.argv.slice(2));
const withParity = argv.has('--with-parity');
const parityOnly = argv.has('--parity-only');

function findChromeBinary() {
  const candidates = [
    process.env.CHROME_BIN,
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);

  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }

  // Fallback to Playwright-managed Chromium / headless shell under ~/.cache/ms-playwright
  const pwRoot = path.join(os.homedir(), '.cache', 'ms-playwright');
  if (fs.existsSync(pwRoot)) {
    const entries = fs.readdirSync(pwRoot).sort().reverse();
    for (const dir of entries) {
      const candidatesRel = [
        path.join(dir, 'chrome-headless-shell-linux64', 'chrome-headless-shell'),
        path.join(dir, 'chrome-linux', 'chrome'),
        path.join(dir, 'chrome-linux64', 'chrome'),
      ];
      for (const rel of candidatesRel) {
        const full = path.join(pwRoot, rel);
        if (fs.existsSync(full)) return full;
      }
    }
  }

  throw new Error(
    'Could not locate Chrome/Chromium or Playwright headless shell. Set CHROME_BIN.',
  );
}

const chromeBin = findChromeBinary();
const port = Number(process.env.CAPSULE_PORT || 4185);
const cdpPort = Number(process.env.CAPSULE_CDP_PORT || 9285);
const outDir = path.resolve(REPO_ROOT, 'desktop/steam/capsules');
fs.mkdirSync(outDir, { recursive: true });

const CAPSULES = [
  {
    file: 'header_920x430.png',
    width: 920,
    height: 430,
    stage: '1-1',
    query: 'shot=start&camX=5.35&wx=216&wy=188',
  },
  {
    file: 'main_1232x706.png',
    width: 1232,
    height: 706,
    stage: '7-5',
    query: 'shot=start&camX=4.6&wx=204&wy=188',
  },
  {
    file: 'small_462x174.png',
    width: 462,
    height: 174,
    stage: '4-1',
    query: 'shot=start&camX=3.65&wx=92&wy=220',
  },
  {
    file: 'library_hero_1920x620.png',
    width: 1920,
    height: 620,
    stage: '7-1',
    query: 'shot=start&camX=6.2&wx=196&wy=188',
  },
];

function loadParityShots() {
  const specPath = path.join(REPO_ROOT, 'tests/fixtures/blood-parity/world1_render_parity_spec.json');
  const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
  return spec.referencePoses.map((pose) => ({
    file: pose.file,
    width: pose.width,
    height: pose.height,
    stage: pose.stage,
    query: `shot=start&camX=${pose.camX}&wx=${pose.wx}&wy=${pose.wy}`,
  }));
}

const SHOTS = parityOnly
  ? loadParityShots()
  : withParity
    ? [...CAPSULES, ...loadParityShots()]
    : CAPSULES;

const HIDE_UI_CSS = `
  #analytics-consent,
  #hud,
  #hud-root,
  .hud,
  .hud-bar,
  .hud-top,
  .hud-bottom,
  #touch-controls,
  .touch-controls,
  #welcome-overlay,
  .welcome-overlay,
  #start-overlay,
  .start-overlay,
  #pause-drawer,
  #loading-screen,
  #banner,
  .toast,
  .stage-banner {
    display: none !important;
    opacity: 0 !important;
    visibility: hidden !important;
    pointer-events: none !important;
  }
`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForHttp(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return res;
    } catch {}
    await sleep(150);
  }
  throw new Error(`Timeout waiting for ${url}`);
}

class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.id = 1;
    this.pending = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data.toString());
      if (msg.id && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        clearTimeout(p.timer);
        if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else p.resolve(msg.result);
      }
    });
  }
  send(method, params = {}, timeoutMs = 180000) {
    const id = this.id++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expr) {
    const res = await this.send('Runtime.evaluate', {
      expression: expr,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`Eval error: ${res.exceptionDetails.text}`);
    }
    return res.result?.value;
  }
}

let server = null;
let chrome = null;
let ws = null;
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smw-capsules-'));

try {
  console.log(`[capsule] Using browser: ${chromeBin}`);
  server = spawn('bunx', ['vite', 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], {
    cwd: REPO_ROOT,
    stdio: 'ignore',
  });
  await waitForHttp(`http://127.0.0.1:${port}/`, 20000);

  const isHeadlessShell = chromeBin.includes('headless-shell') || chromeBin.includes('headless_shell');
  const chromeArgs = [
    ...(isHeadlessShell ? [] : ['--headless=new']),
    '--mute-audio',
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-timer-throttling',
    '--window-size=1920,1080',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${tmpDir}`,
    'about:blank',
  ];

  chrome = spawn(chromeBin, chromeArgs, { stdio: 'ignore' });

  const ver = await waitForHttp(`http://127.0.0.1:${cdpPort}/json/list`, 20000).then((r) => r.json());
  const target = ver.find((t) => t.type === 'page') || ver[0];
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res);
    ws.addEventListener('error', rej);
  });

  const cdp = new CdpClient(ws);
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');

  for (const cap of SHOTS) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: cap.width,
      height: cap.height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const url = `http://127.0.0.1:${port}/?stage=${cap.stage}&${cap.query}&warmup=10`;
    await cdp.send('Page.navigate', { url });
    let readyOk = false;
    for (let i = 0; i < 240; i++) {
      const ok = await cdp
        .eval(
          `(() => {
            const sp = document.getElementById('loading-screen');
            const hidden = !sp || sp.classList.contains('hidden') || getComputedStyle(sp).display === 'none' || getComputedStyle(sp).opacity === '0';
            return Boolean(window.__SANDBOX_READY__ && hidden);
          })()`,
        )
        .catch(() => false);
      if (ok) {
        readyOk = true;
        break;
      }
      await sleep(500);
    }
    if (!readyOk) {
      throw new Error(`Timed out waiting for Steam capsule ${cap.file} (stage ${cap.stage}, ${cap.width}x${cap.height}) to become ready`);
    }

    // Force-hide any HUD, consent banner, or overlay so captures stay pure 3D diorama renders
    await cdp.eval(`(() => {
      let st = document.getElementById('__smw_capsule_hide_ui__');
      if (!st) {
        st = document.createElement('style');
        st.id = '__smw_capsule_hide_ui__';
        st.textContent = ${JSON.stringify(HIDE_UI_CSS)};
        document.head.appendChild(st);
      }
      const consent = document.getElementById('analytics-consent');
      if (consent) consent.hidden = true;
    })()`);

    await sleep(600);
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    const outPath = path.join(outDir, cap.file);
    fs.writeFileSync(outPath, Buffer.from(shot.data, 'base64'));
    console.log(`[capsule] wrote ${outPath} (${cap.width}x${cap.height}, stage ${cap.stage}, ${cap.query})`);
  }
} finally {
  try { ws?.close(); } catch {}
  try { chrome?.kill('SIGKILL'); } catch {}
  try { server?.kill('SIGKILL'); } catch {}
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
}
