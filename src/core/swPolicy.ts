/**
 * Zero-dependency Service Worker registration policy helper so lightweight routes
 * like `/about/` never pull `src/platform/bridge.ts` or `engine-core`.
 */
export function shouldRegisterServiceWorkerWeb(): boolean {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false;
  if (typeof window !== 'undefined') {
    const w = window as unknown as Record<string, unknown>;
    if (w.__SMW_DESKTOP__ || w.electronSteam || w.__SMW_STEAM__) return false;
  }
  return true;
}
