#!/usr/bin/env bun
/**
 * Capture live 3D diorama Steam Store capsule screenshots from the built `dist/`.
 * Usage: bun run build && bun scripts/capture-steam-capsules.mjs
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const chromeBin = process.env.CHROME_BIN || '/usr/bin/chromium';
const port = Number(process.env.CAPSULE_PORT || 4185);
const cdpPort = Number(process.env.CAPSULE_CDP_PORT || 9285);
const outDir = path.resolve(process.cwd(), 'desktop/steam/capsules');
fs.mkdirSync(outDir, { recursive: true });

const CAPSULES = [
  { file: 'header_920x430.png', width: 920, height: 430, stage: '1-1' },
  { file: 'main_1232x706.png', width: 1232, height: 706, stage: '7-5' },
  { file: 'small_462x174.png', width: 462, height: 174, stage: '4-1' },
  { file: 'library_hero_1920x620.png', width: 1920, height: 620, stage: '7-1' },
];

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
  send(method, params = {}, timeoutMs = 120000) {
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
  server = spawn('bunx', ['vite', 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], {
    stdio: 'ignore',
  });
  await waitForHttp(`http://127.0.0.1:${port}/`, 20000);

  chrome = spawn(
    chromeBin,
    [
      '--headless=new',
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
    ],
    { stdio: 'ignore' },
  );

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

  for (const cap of CAPSULES) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: cap.width,
      height: cap.height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp.send('Page.navigate', {
      url: `http://127.0.0.1:${port}/?stage=${cap.stage}&shot=title`,
    });
    let readyOk = false;
    for (let i = 0; i < 120; i++) {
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
      await sleep(400);
    }
    if (!readyOk) {
      throw new Error(`Timed out waiting for Steam capsule stage ${cap.stage} (${cap.width}x${cap.height}) to become ready`);
    }
    await sleep(1000);
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    const outPath = path.join(outDir, cap.file);
    fs.writeFileSync(outPath, Buffer.from(shot.data, 'base64'));
    console.log(`[capsule] wrote ${outPath} (${cap.width}x${cap.height}, stage ${cap.stage})`);
  }
} finally {
  try { ws?.close(); } catch {}
  try { chrome?.kill('SIGKILL'); } catch {}
  try { server?.kill('SIGKILL'); } catch {}
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
}
