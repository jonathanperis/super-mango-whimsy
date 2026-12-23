#!/usr/bin/env bun
/**
 * Reusable Chromium/CDP visual & live-E2E capture helper for Super Mango Whimsy worlds.
 *
 * Local 5-shot + /editor/ Split view:
 *   bun .agents/skills/world-biome-pipeline/scripts/capture_world_shots.mjs \
 *     --template cloudspire_skyway_heights \
 *     --biome cloudspire_skyway \
 *     --expect cloud_turf_albedo.webp,limestone_cliff_albedo.webp,amb_cloudspire_winds,bgm_cloudspire_skyway.ogg \
 *     --forbid canopy_,basalt_,bgm_volcanic_forge,bgm_canopy_glade \
 *     --shots '[{"name":"s1.png","wx":120,"wy":220,"wonder":false}]' \
 *     --out-dir /path/to/scratch --max-progs 55
 *
 * Live click-gesture post-deploy check:
 *   bun .agents/skills/world-biome-pipeline/scripts/capture_world_shots.mjs \
 *     --live-url "https://jonathanperis.dev/super-mango-whimsy/?level=smw1z..." \
 *     --expect bgm_cloudspire_skyway.ogg,amb_cloudspire_winds.ogg,cloud_turf_albedo.webp \
 *     --forbid canopy_,basalt_,bgm_volcanic_forge,bgm_canopy_glade \
 *     --expect-phase 4-1 \
 *     --out /path/to/scratch/live.png
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (!k.startsWith('--')) continue;
    const key = k.slice(2);
    const val = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true';
    out[key] = val;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const repoRoot = path.resolve(args['repo-root'] || process.cwd());
const chromeBin = args.chrome || '/usr/bin/chromium';
const port = Number(args.port || 4197);
const cdpPort = Number(args['cdp-port'] || 9237);
const maxProgs = Number(args['max-progs'] || 55);
const expectList = (args.expect || '').split(',').map((s) => s.trim()).filter(Boolean);
const forbidList = (args.forbid || '').split(',').map((s) => s.trim()).filter(Boolean);
const outDir = path.resolve(args['out-dir'] || (args.out ? path.dirname(args.out) : process.cwd()));
const isLive = Boolean(args['live-url']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (!isLive && (!args.template || !args.biome)) {
  console.error('Usage: pass --live-url <url> OR both --template <id> and --biome <biome_id>');
  process.exit(1);
}

fs.mkdirSync(outDir, { recursive: true });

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
    this.handlers = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data.toString());
      if (msg.id && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        clearTimeout(p.timer);
        if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else p.resolve(msg.result);
      } else if (msg.method && this.handlers.has(msg.method)) {
        for (const fn of this.handlers.get(msg.method)) fn(msg.params);
      }
    });
  }
  on(method, fn) {
    if (!this.handlers.has(method)) this.handlers.set(method, []);
    this.handlers.get(method).push(fn);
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
      throw new Error(`Eval error: ${res.exceptionDetails.text} ${res.exceptionDetails.exception?.description || ''}`);
    }
    return res.result?.value;
  }
}

async function waitFrames(cdp, count = 2, maxMs = 60000) {
  const startFrame = await cdp.eval(`window.__SANDBOX_API__?.getStats?.()?.renderInfo?.frame ?? 0`).catch(() => 0);
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) {
    await sleep(500);
    const cur = await cdp.eval(`window.__SANDBOX_API__?.getStats?.()?.renderInfo?.frame ?? 0`).catch(() => 0);
    if (cur >= startFrame + count) return cur;
  }
  return startFrame;
}

async function capturePng(cdp, { preferCanvas = false, allowCanvasFallback = true, timeoutMs = 60000, selector = '', afterFrames = 0 } = {}) {
  const captureViaCanvas = async () => {
    const selJson = JSON.stringify(selector || '');
    const res = await cdp.eval(`window.__CAPTURE_CANVAS_PNG__?.(${selJson}, ${afterFrames}) || { data: '', reason: 'helper-missing' }`);
    if (res && typeof res.data === 'string' && res.data.startsWith('data:image/png;base64,')) {
      return { data: res.data.slice('data:image/png;base64,'.length) };
    }
    throw new Error(`Canvas PNG snapshot failed: ${res?.reason || 'empty-response'}`);
  };
  if (preferCanvas) {
    return await captureViaCanvas();
  }
  await cdp.eval(`window.__SET_RAF_PAUSED__?.(true);`).catch(() => {});
  await sleep(350);
  try {
    return await cdp.send('Page.captureScreenshot', { format: 'png' }, timeoutMs);
  } catch (err) {
    if (!allowCanvasFallback) throw err;
    console.warn(`  [capture] Page.captureScreenshot failed (${err?.message || err}); falling back to rAF-tail canvas snapshot`);
    return await captureViaCanvas();
  } finally {
    await cdp.eval(`window.__SET_RAF_PAUSED__?.(false);`).catch(() => {});
  }
}

let preview = null;
let chrome = null;
let ws = null;
let exitCode = 0;
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smw-world-capture-'));

try {
  let targetUrl = args['live-url'] || '';
  if (!isLive) {
    const catalogMod = await import(path.join(repoRoot, 'src/editor/catalog.ts'));
    const codecMod = await import(path.join(repoRoot, 'src/level/codec.ts'));
    const tpl = catalogMod.STARTER_TEMPLATES.find((t) => t.id === args.template);
    if (!tpl) throw new Error(`Template not found: ${args.template}`);
    const shareCode = await codecMod.encodeLevelShareCode(tpl.level);
    console.log(`LIVE_SHARE_URL=https://jonathanperis.dev/super-mango-whimsy/?level=${shareCode}`);
    preview = spawn('bunx', ['vite', 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], {
      cwd: repoRoot,
      stdio: 'ignore',
    });
    await waitForHttp(`http://127.0.0.1:${port}/`);
    targetUrl = `http://127.0.0.1:${port}/?level=${encodeURIComponent(shareCode)}`;
  }

  chrome = spawn(chromeBin, [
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
    '--window-size=1280,720',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${tmpDir}`,
    'about:blank',
  ], { stdio: 'ignore' });

  const ver = await waitForHttp(`http://127.0.0.1:${cdpPort}/json/list`, 20000).then((r) => r.json());
  const target = ver.find((t) => t.type === 'page') || ver[0];
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res);
    ws.addEventListener('error', rej);
  });

  const cdp = new CdpClient(ws);
  const errors = [];
  const netUrls = new Map();
  cdp.on('Runtime.exceptionThrown', (p) => {
    errors.push(`EXCEPTION: ${p.exceptionDetails?.text} ${p.exceptionDetails?.exception?.description || ''}`);
  });
  cdp.on('Runtime.consoleAPICalled', (p) => {
    const txt = (p.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
    if (p.type === 'error') errors.push(`CONSOLE.ERROR: ${txt}`);
  });
  cdp.on('Network.responseReceived', (p) => {
    netUrls.set(p.response?.url || '', p.response?.status || 0);
  });
  cdp.on('Log.entryAdded', (p) => {
    const txt = p.entry?.text || '';
    if (p.entry?.level === 'error' && !/navigator\.vibrate/i.test(txt)) {
      errors.push(`LOG.ERROR: ${txt} (${p.entry.url || ''})`);
    }
  });

  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Log.enable');
  await cdp.send('Network.enable');
  const rafPaceMs = Math.max(0, Number(args['raf-pace-ms'] ?? 120));
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      window.__RAF_PACE_MS__ = ${rafPaceMs};
      window.__RAF_PAUSED__ = false;
      window.__SNAP_RESOLVE__ = null;
      window.__SNAP_SELECTOR__ = '';
      window.__SNAP_SKIP__ = 0;
      const __origRaf = window.requestAnimationFrame.bind(window);
      const __pausedRafs = [];
      window.requestAnimationFrame = function(cb) {
        if (window.__RAF_PAUSED__) {
          __pausedRafs.push(cb);
          return 0;
        }
        const delay = Math.max(0, Number(window.__RAF_PACE_MS__ || 0));
        return setTimeout(() => {
          if (window.__RAF_PAUSED__) {
            __pausedRafs.push(cb);
            return;
          }
          __origRaf(function(ts) {
            cb(ts);
            if (window.__SNAP_RESOLVE__) {
              if (window.__SNAP_SKIP__ > 0) {
                window.__SNAP_SKIP__--;
                return;
              }
              const sel = window.__SNAP_SELECTOR__;
              const c = (sel ? document.querySelector(sel) : null)
                || document.getElementById('game-canvas')
                || document.querySelector('canvas.studio-viewport3d-canvas, canvas:last-of-type');
              const res = window.__SNAP_RESOLVE__;
              window.__SNAP_RESOLVE__ = null;
              window.__SNAP_SELECTOR__ = '';
              window.__RAF_PAUSED__ = true;
              if (!c) {
                res({ data: '', reason: 'no-canvas' });
                return;
              }
              try {
                const url = c.toDataURL('image/png');
                if (!url || !url.startsWith('data:image/png;base64,')) {
                  res({ data: '', reason: 'bad-url:' + String(url).slice(0, 32) });
                } else {
                  res({ data: url, reason: 'ok' });
                }
              } catch (e) {
                res({ data: '', reason: 'toDataURL:' + (e?.message || e) });
              }
            }
          });
        }, delay);
      };
      window.__SET_RAF_PAUSED__ = function(paused) {
        window.__RAF_PAUSED__ = Boolean(paused);
        if (!window.__RAF_PAUSED__) {
          const q = __pausedRafs.splice(0, __pausedRafs.length);
          for (let i = 0; i < q.length; i++) window.requestAnimationFrame(q[i]);
        }
      };
      window.__CAPTURE_CANVAS_PNG__ = function(selector, afterFrames) {
        return new Promise((resolve) => {
          window.__SNAP_SELECTOR__ = selector || '';
          window.__SNAP_SKIP__ = Math.max(0, Number(afterFrames || 0));
          window.__SNAP_RESOLVE__ = resolve;
          window.__SET_RAF_PAUSED__(false);
          setTimeout(() => {
            if (window.__SNAP_RESOLVE__) {
              const rem = window.__SNAP_SKIP__;
              window.__SNAP_RESOLVE__ = null;
              window.__SNAP_SELECTOR__ = '';
              resolve({ data: '', reason: 'timeout-90s(skipRemaining=' + rem + ')' });
            }
          }, 90000);
        });
      };
    `,
  });
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

  await cdp.send('Page.navigate', { url: targetUrl });
  let ready = false;
  let bootStats = null;
  const bootT0 = Date.now();
  for (let i = 0; i < 120; i++) {
    const st = await cdp.eval(`(() => {
      const sp = document.getElementById('loading-screen');
      const hidden = !sp || sp.classList.contains('hidden') || getComputedStyle(sp).display === 'none' || getComputedStyle(sp).opacity === '0';
      const err = window.__SANDBOX_ERROR__ || null;
      const rdy = Boolean(window.__SANDBOX_READY__);
      const stats = window.__SANDBOX_API__?.getStats?.() || null;
      return { hidden, rdy, err, stats };
    })()`).catch(() => ({ hidden: false, rdy: false, err: null, stats: null }));
    if (st.err) {
      errors.push(`SANDBOX_ERROR: ${st.err}`);
      break;
    }
    if (st.rdy && st.hidden) {
      ready = true;
      bootStats = st.stats;
      break;
    }
    await sleep(1000);
  }
  console.log(`[boot] ready=${ready} elapsed=${((Date.now() - bootT0) / 1000).toFixed(1)}s frame=${bootStats?.renderInfo?.frame ?? '?'} progs=${bootStats?.programCount ?? '?'}`);

  // Real click gesture to unlock WebAudio cleanly on both local & live runs
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 640, y: 360, button: 'left', clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 640, y: 360, button: 'left', clickCount: 1 });
  await cdp.eval(`(() => {
    const btn = [...document.querySelectorAll('button')].find(b => /play|start/i.test(b.textContent || '') && b.offsetParent !== null);
    if (btn) btn.click();
  })()`).catch(() => {});
  await sleep(isLive ? 2500 : 1400);

  if (isLive) {
    await waitFrames(cdp, 2, 60000);
    const liveStats = await cdp.eval(`window.__SANDBOX_API__?.getStats?.() || null`);
    const outPath = path.resolve(args.out || path.join(outDir, 'live_verified.png'));
    const png = await capturePng(cdp, { preferCanvas: false, allowCanvasFallback: true, timeoutMs: 25000, selector: '#game-canvas' });
    fs.writeFileSync(outPath, Buffer.from(png.data, 'base64'));
    const missing = expectList.filter((tok) => ![...netUrls.entries()].some(([u, s]) => u.includes(tok) && s === 200));
    const leaked = forbidList.length
      ? [...netUrls.entries()].filter(([u]) => forbidList.some((tok) => u.includes(tok)))
      : [];
    const phaseOk = !args['expect-phase'] || liveStats?.phaseCode === args['expect-phase'];
    const audioOk = liveStats?.audioState === 'running' || args['allow-suspended-audio'] === 'true';
    const progs = Number(liveStats?.programCount ?? 0);
    console.log(JSON.stringify({ ready, phaseCode: liveStats?.phaseCode, audioState: liveStats?.audioState, progs, missing, leaked, errors, outPath }));
    if (!ready || !phaseOk || !audioOk || missing.length > 0 || leaked.length > 0 || errors.length > 0 || progs > maxProgs) {
      exitCode = 1;
    }
  } else {
    const shots = args.shots ? JSON.parse(args.shots) : [{ name: `${args.biome}_shot1.png`, wx: 120, wy: 220, wonder: false }];
    const statsPerShot = [];
    await cdp.eval(`window.__SET_RAF_PAUSED__?.(true);`).catch(() => {});
    await sleep(300);
    for (const s of shots) {
      const st0 = Date.now();
      await cdp.eval(`window.__SANDBOX_API__.setProbePose(${s.wx}, ${s.wy}, ${Boolean(s.wonder)})`);
      const preferCanvas = args['cdp-shots'] !== 'true';
      if (!preferCanvas) {
        await waitFrames(cdp, 2, 60000);
        await sleep(700);
      }
      const png = await capturePng(cdp, { preferCanvas, allowCanvasFallback: true, timeoutMs: 60000, selector: '#game-canvas', afterFrames: preferCanvas ? 2 : 0 });
      const st = await cdp.eval(`window.__SANDBOX_API__.getStats()`);
      statsPerShot.push({ shot: s.name, programCount: st?.programCount, frame: st?.renderInfo?.frame, playerWx: st?.playerWx });
      fs.writeFileSync(path.join(outDir, s.name), Buffer.from(png.data, 'base64'));
      console.log(`Saved ${s.name} (progs=${st?.programCount}, frame=${st?.renderInfo?.frame}, ${((Date.now() - st0) / 1000).toFixed(1)}s)`);
    }
    const missing = expectList.filter((tok) => ![...netUrls.entries()].some(([u, s]) => u.includes(tok) && s === 200));
    const leaked = forbidList.length
      ? [...netUrls.entries()].filter(([u]) => forbidList.some((tok) => u.includes(tok)))
      : [];

    // /editor/ Split view check
    let editorReady = true;
    let edInfo = null;
    if (args['skip-editor'] !== 'true') {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
      await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/editor/` });
      for (let i = 0; i < 60; i++) {
        const cnt = await cdp.eval(`document.querySelectorAll('[data-testid^="biome-card-"]').length`).catch(() => 0);
        if (cnt >= 6) break;
        await sleep(500);
      }
      await cdp.eval(`document.querySelector('[data-testid="btn-templates"]')?.click()`);
      await sleep(600);
      await cdp.eval(`(() => {
        const card = document.querySelector('[data-testid="template-card-${args.template}"]');
        if (card) (card.querySelector('button') || card).click();
      })()`);
      await sleep(1000);
      await cdp.eval(`(() => {
        const b = [...document.querySelectorAll('button')].find(x => /^split$/i.test((x.textContent || '').trim()));
        if (b) b.click();
      })()`);
      for (let i = 0; i < 90; i++) {
        edInfo = await cdp.eval(`(() => {
          const pills = [...document.querySelectorAll('div, span, button')].map(el => (el.textContent || '').trim()).filter(t => /3D Diorama Ready|Building 3D/i.test(t) && t.length < 40);
          return {
            active: document.querySelector('[data-testid="biome-card-${args.biome}"]')?.classList.contains('active') || false,
            pillText: pills[0] || '',
          };
        })()`).catch(() => ({ active: false, pillText: '' }));
        if (edInfo.active && /3D Diorama Ready/i.test(edInfo.pillText)) break;
        await sleep(500);
      }
      await sleep(1000);
      const pngEd = await capturePng(cdp, {
        preferCanvas: args['cdp-shots'] !== 'true',
        allowCanvasFallback: true,
        timeoutMs: 30000,
        selector: 'canvas.studio-viewport3d-canvas',
        afterFrames: args['cdp-shots'] !== 'true' ? 1 : 0,
      });
      const edName = args['editor-shot'] || `${args.biome}_editor.png`;
      fs.writeFileSync(path.join(outDir, edName), Buffer.from(pngEd.data, 'base64'));
      editorReady = Boolean(edInfo?.active && /3D Diorama Ready/i.test(edInfo?.pillText || ''));
    }

    const peakProgs = Math.max(...statsPerShot.map((s) => Number(s.programCount ?? 0)));
    console.log(JSON.stringify({ ready, bootPhase: bootStats?.phase, maxProgs: peakProgs, missing, leaked, editorReady, edInfo, errors }));
    if (!ready || missing.length > 0 || leaked.length > 0 || !editorReady || errors.length > 0 || peakProgs > maxProgs) {
      exitCode = 1;
    }
  }
} catch (err) {
  console.error('Fatal:', err);
  exitCode = 1;
} finally {
  try { ws?.close(); } catch {}
  try { chrome?.kill('SIGKILL'); } catch {}
  try { preview?.kill('SIGKILL'); } catch {}
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  process.exit(exitCode);
}
