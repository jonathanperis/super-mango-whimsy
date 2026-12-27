import { bootBloodWeb } from './shell';

const root = document.getElementById('editor-root') ?? document.body;
document.documentElement.style.cssText = 'margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:#0d131f;';
document.body.style.cssText = 'margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:#0d131f;';
root.innerHTML = `
  <canvas id="game-canvas" role="application" aria-label="Super Mango Whimsy Studio" tabindex="0" style="display:block;width:100vw;height:100vh;outline:none;"></canvas>
  <div id="loading-screen" role="status" aria-live="polite" style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#0d131f;color:#f4f1ea;font-family:Fredoka,system-ui,sans-serif;transition:opacity 0.28s ease;z-index:50;">
    <div style="text-align:center;max-width:340px;padding:24px;">
      <div style="font-size:22px;font-weight:700;margin-bottom:14px;">Mango Studio</div>
      <div style="width:240px;height:10px;border-radius:999px;background:rgba(255,255,255,0.12);overflow:hidden;margin:0 auto 10px;">
        <div id="loading-bar-fill" style="width:6%;height:100%;background:linear-gradient(90deg,#f5c542,#ff8b3d);transition:width 0.16s ease;"></div>
      </div>
      <div id="loading-status" style="font-size:13px;opacity:0.8;">Loading Blood Wasm32 engine…</div>
    </div>
  </div>
  <div id="webgl-fallback" class="hidden" role="alert" style="position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:#0d131f;color:#f4f1ea;font-family:system-ui,sans-serif;padding:24px;">
    <div style="max-width:420px;text-align:center;">
      <div class="win-modal-title" style="font-size:22px;font-weight:700;margin-bottom:8px;">Graphics Unavailable</div>
      <div class="win-modal-stats" style="font-size:14px;opacity:0.85;"></div>
    </div>
  </div>
`;

// Register offline SW at parent scope cleanly (skip during ?shot= QA captures)
if ('serviceWorker' in navigator && !location.search.includes('shot=')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('../sw.js', { scope: '../' }).catch(() => {});
  });
}

void bootBloodWeb({ startInStudio: true, basePath: '../' });
