import { bootBloodStudio } from './studioShell';

declare global {
  interface Window {
    __EDITOR_ERROR__?: string;
  }
}

bootBloodStudio().catch((err) => {
  console.error('[Mango Blood Studio] Fatal boot error:', err);
  window.__EDITOR_ERROR__ = String(err instanceof Error ? err.stack || err.message : err);
  const root = document.getElementById('editor-root');
  if (root) {
    root.innerHTML = '';
    const errBox = document.createElement('div');
    errBox.style.cssText =
      'padding:32px;font-family:system-ui,sans-serif;color:#fee2e2;background:#1e1b2e;min-height:100vh;';
    const h = document.createElement('h2');
    h.textContent = 'Super Mango Whimsy Studio failed to boot';
    const p = document.createElement('p');
    p.textContent = err instanceof Error ? err.message : String(err);
    errBox.append(h, p);
    root.appendChild(errBox);
  }
});
