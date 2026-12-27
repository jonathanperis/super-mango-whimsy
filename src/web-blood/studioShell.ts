/**
 * Super Mango Whimsy — Pro Studio DOM Shell driving Blood + Fletch Wasm32 (zero Three.js).
 */
import { BlueprintCanvas } from '../editor/canvas2d';
import { cloneWorld1Phase } from '../editor/catalog';
import { StudioChrome, type ShareLinksBundle, type StudioHostActions, type StudioViewMode } from '../editor/chrome';
import { EditorStore } from '../editor/state';
import {
  createBlankLevel,
  decodeLevelShareCode,
  encodeLevelShareCode,
  exportLevelAsJson,
  exportLevelAsTypeScript,
  importLevelFromJson,
  loadStageFromLibrary,
  saveStageToLibrary,
} from '../level/codec';
import type { LevelData } from '../level/types';
import { findCampaignStage } from '../level/worlds';
import { bootBloodWeb, type BloodWebController } from './shell';

const LIGHTING_PRESET_INDEX: Record<string, number> = {
  sunny: 0,
  misty_dawn: 1,
  golden_hour: 2,
  twilight_dusk: 3,
  alpenglow_sunset: 4,
};

function moodToIndex(level: LevelData): number {
  const key = String(level.defaultLighting || 'sunny');
  return LIGHTING_PRESET_INDEX[key] ?? 0;
}

function downloadTextFile(filename: string, text: string, mime = 'application/json'): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyToClipboard(text: string): Promise<string> {
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
  } catch {
    // Ignore clipboard permission errors in headless contexts
  }
  return text;
}

export async function bootBloodStudio(): Promise<void> {
  const root = document.getElementById('editor-root') ?? document.body;
  root.innerHTML = '';

  const params = new URLSearchParams(window.location.search);
  const rawLevelParam = params.get('level');
  const rawStageParam = params.get('stage') ?? (params.get('world') ? `${params.get('world')}-1` : null);

  let initialLevel: LevelData | null = null;
  if (rawLevelParam) {
    try {
      const dec = await decodeLevelShareCode(rawLevelParam);
      if (dec) initialLevel = dec;
    } catch {
      // Fallback to stage / default
    }
  }
  if (!initialLevel && rawStageParam) {
    initialLevel = findCampaignStage(rawStageParam);
  }
  if (!initialLevel) {
    initialLevel = cloneWorld1Phase('1-1');
  }

  const store = new EditorStore(initialLevel);
  let controller: BloodWebController | null = null;
  let canvas2d: BlueprintCanvas | null = null;
  let playing = false;
  let debugOverlay = false;
  let lastPanXPx = 0;
  let syncTimer: number | null = null;
  let statsRaf = 0;

  const scheduleSyncToWasm = (immediate = false) => {
    if (syncTimer !== null) {
      window.clearTimeout(syncTimer);
      syncTimer = null;
    }
    const pushNow = () => {
      if (!controller) return;
      controller.importLevelJson(JSON.stringify(store.level));
      controller.setLightingMood(moodToIndex(store.level));
      controller.setStudioViewport(playing, lastPanXPx, debugOverlay);
    };
    if (immediate) pushNow();
    else syncTimer = window.setTimeout(pushNow, 50);
  };

  const makeShareLinks = async (): Promise<ShareLinksBundle> => {
    const code = await encodeLevelShareCode(store.level);
    const playUrl = new URL(`../?level=${encodeURIComponent(code)}`, window.location.href).toString();
    const editorUrl = new URL(`./?level=${encodeURIComponent(code)}`, window.location.href).toString();
    return { playUrl, editorUrl, code };
  };

  const actions: StudioHostActions = {
    onViewModeChange: (mode: StudioViewMode) => {
      chrome.setViewMode(mode);
      window.requestAnimationFrame(() => controller?.resizeNow());
    },
    onStartPlaytest: () => {
      if (!controller) return;
      playing = true;
      scheduleSyncToWasm(true);
      chrome.setPlaytestState(true, {
        hearts: 3,
        coins: 0,
        timeSec: 0,
        xPx: store.level.player_start_x,
        yPx: store.level.player_start_y,
        wonder: false,
      });
      const gameCanvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
      gameCanvas?.focus();
    },
    onStopPlaytest: () => {
      playing = false;
      controller?.setStudioViewport(false, lastPanXPx, debugOverlay);
      chrome.setPlaytestState(false);
    },
    onTogglePhysicsDebug: () => {
      debugOverlay = !debugOverlay;
      controller?.setStudioViewport(playing, lastPanXPx, debugOverlay);
      return debugOverlay;
    },
    onToggleMotionSim: (enabled: boolean) => {
      canvas2d?.setMotionSimEnabled(enabled);
      chrome.setMotionSim(enabled);
    },
    onToggleRulers: (visible: boolean) => {
      canvas2d?.setRulersVisible(visible);
      chrome.setRulersVisible(visible);
    },
    onPanToX: (xPx: number) => {
      lastPanXPx = Math.max(0, xPx);
      canvas2d?.panToX(lastPanXPx);
      if (!playing) controller?.setStudioViewport(false, lastPanXPx, debugOverlay);
    },
    onFitCourse: () => {
      canvas2d?.fitCourse();
    },
    onZoomDelta: (factor: number) => {
      if (canvas2d) canvas2d.setZoom(canvas2d.getZoom() * factor);
    },
    onFocusEntity: (ref) => {
      canvas2d?.focusEntity(ref);
    },
    onSaveToLibrary: () => {
      saveStageToLibrary(store.level);
      chrome.setSavedToast('Saved to Library', 'ok');
    },
    onLoadFromLibrary: (entryId: string) => {
      const entry = loadStageFromLibrary(entryId);
      if (!entry) return;
      store.setLevel(entry.level, { resetHistory: true, markDirty: false });
      canvas2d?.fitCourse();
      scheduleSyncToWasm(true);
      chrome.setSavedToast(`Loaded ${entry.level.name}`, 'ok');
    },
    onImportCodeOrUrl: async (input: string) => {
      const trimmed = input.trim();
      if (!trimmed) return;
      let code = trimmed;
      try {
        if (trimmed.includes('level=')) {
          const parsed = new URL(trimmed, window.location.href);
          code = parsed.searchParams.get('level') ?? trimmed;
        }
      } catch {
        // Treat raw string as share code
      }
      const decoded = await decodeLevelShareCode(code);
      if (decoded) {
        store.setLevel(decoded, { resetHistory: true, markDirty: true });
        canvas2d?.fitCourse();
        scheduleSyncToWasm(true);
        chrome.setSavedToast('Imported share code', 'ok');
        return;
      }
      try {
        const parsedJson = importLevelFromJson(trimmed);
        store.setLevel(parsedJson, { resetHistory: true, markDirty: true });
        canvas2d?.fitCourse();
        scheduleSyncToWasm(true);
        chrome.setSavedToast('Imported stage JSON', 'ok');
      } catch {
        chrome.setSavedToast('Invalid code or JSON', 'warn');
      }
    },
    onImportJsonFile: async (file: File) => {
      const txt = await file.text();
      try {
        const parsed = importLevelFromJson(txt);
        store.setLevel(parsed, { resetHistory: true, markDirty: true });
        canvas2d?.fitCourse();
        scheduleSyncToWasm(true);
        chrome.setSavedToast(`Imported ${parsed.name}`, 'ok');
      } catch {
        chrome.setSavedToast('Invalid stage JSON file', 'warn');
      }
    },
    onDownloadJson: () => {
      const json = exportLevelAsJson(store.level);
      downloadTextFile(`${store.level.id || 'mango_stage'}.json`, json);
      chrome.setSavedToast('Downloaded JSON', 'ok');
    },
    onCopyTypeScript: async () => {
      const ts = exportLevelAsTypeScript(store.level);
      await copyToClipboard(ts);
      chrome.setSavedToast('Copied TypeScript', 'ok');
    },
    onCopyPlayLink: async () => {
      const links = await makeShareLinks();
      await copyToClipboard(links.playUrl);
      chrome.setSavedToast('Copied play link', 'ok');
      return links.playUrl;
    },
    onCopyEditorLink: async () => {
      const links = await makeShareLinks();
      await copyToClipboard(links.editorUrl);
      chrome.setSavedToast('Copied editor link', 'ok');
      return links.editorUrl;
    },
    onCopyShareCode: async () => {
      const links = await makeShareLinks();
      await copyToClipboard(links.code);
      chrome.setSavedToast('Copied share code', 'ok');
      return links.code;
    },
    onBuildShareLinks: makeShareLinks,
    onCaptureThumbnail: () => {
      const c = document.getElementById('game-canvas') as HTMLCanvasElement | null;
      try {
        return c?.toDataURL('image/png');
      } catch {
        return undefined;
      }
    },
    onToggleMute: () => {
      const muted = controller?.audio.toggleMute() ?? false;
      chrome.syncMuteState(muted);
      return muted;
    },
    isMuted: () => controller?.audio.isMuted() ?? false,
    onNewBlankStage: () => {
      store.setLevel(createBlankLevel(), { resetHistory: true, markDirty: true });
      canvas2d?.fitCourse();
      scheduleSyncToWasm(true);
    },
    onOpenInMainGame: async () => {
      const links = await makeShareLinks();
      window.location.href = links.playUrl;
    },
    onUiClick: () => {
      controller?.audio.unlock(0);
    },
  };

  const chrome = new StudioChrome(root, store, actions);
  // Rewrite /about/ anchors (including lazily opened modals such as Shortcuts) inside /blood/editor/ -> ../../about/.
  const rewriteAboutLinks = () => {
    document.querySelectorAll<HTMLAnchorElement>('a[href="../about/"]').forEach((a) => {
      a.setAttribute('href', '../../about/');
    });
  };
  rewriteAboutLinks();
  const aboutObserver =
    typeof MutationObserver !== 'undefined'
      ? new MutationObserver(() => rewriteAboutLinks())
      : null;
  aboutObserver?.observe(document.body, { childList: true, subtree: true });

  const slots = chrome.getSlots();
  canvas2d = new BlueprintCanvas(slots.canvas2dHost, store, {
    onCameraChange: (camCenterXPx, visibleWidthPx) => {
      lastPanXPx = Math.max(0, camCenterXPx - visibleWidthPx * 0.5);
      chrome.syncViewportCamera(camCenterXPx, visibleWidthPx);
      if (!playing) controller?.setStudioViewport(false, lastPanXPx, debugOverlay);
    },
    onPlayFromCursor: () => {
      actions.onStartPlaytest();
    },
    onUiClick: () => {
      controller?.audio.unlock(0);
    },
  });

  // Mount full-bleed Blood Wasm32 viewport canvas inside the Studio 3D pane.
  slots.viewport3dHost.innerHTML = '';
  const gameCanvas = document.createElement('canvas');
  gameCanvas.id = 'game-canvas';
  gameCanvas.setAttribute('role', 'application');
  gameCanvas.setAttribute('aria-label', 'Super Mango Whimsy Blood 3D Viewport');
  gameCanvas.tabIndex = 0;
  gameCanvas.style.cssText = 'display:block;width:100%;height:100%;outline:none;';
  slots.viewport3dHost.appendChild(gameCanvas);

  const badge = document.createElement('div');
  badge.style.cssText =
    'position:absolute;right:10px;bottom:10px;padding:3px 8px;border-radius:999px;background:rgba(13,19,31,0.78);border:1px solid rgba(255,255,255,0.14);color:#e2e8f0;font:600 11px/1.2 Fredoka,system-ui,sans-serif;pointer-events:none;z-index:6;';
  badge.textContent = 'Blood Wasm32 · Loading…';
  slots.viewport3dHost.style.position = 'relative';
  slots.viewport3dHost.appendChild(badge);

  const unsubStore = store.subscribe(() => {
    scheduleSyncToWasm(false);
  });

  const tickPlaytestStats = () => {
    if (playing && controller) {
      const s = controller.getHudSnapshot();
      chrome.setPlaytestState(true, {
        hearts: s.hearts,
        coins: s.coins,
        timeSec: s.playtestTimeSec,
        xPx: s.playerXPx,
        yPx: s.playerYPx,
        wonder: s.wonderActive,
        cleared: s.playtestGoalReached,
      });
    }
    statsRaf = window.requestAnimationFrame(tickPlaytestStats);
  };
  statsRaf = window.requestAnimationFrame(tickPlaytestStats);

  window.addEventListener(
    'pagehide',
    () => {
      window.cancelAnimationFrame(statsRaf);
      if (syncTimer !== null) window.clearTimeout(syncTimer);
      aboutObserver?.disconnect();
      unsubStore();
      canvas2d?.dispose();
      chrome.dispose();
    },
    { once: true },
  );

  await bootBloodWeb({
    startInStudio: true,
    basePath: '../../',
    canvas: gameCanvas,
    disableWasmUiOverlay: true,
    onError: (title, message) => {
      badge.textContent = 'Blood Wasm32 · Error';
      gameCanvas.style.display = 'none';
      const existing = slots.viewport3dHost.querySelector('[data-blood-studio-error]');
      existing?.remove();
      const card = document.createElement('div');
      card.setAttribute('role', 'alert');
      card.setAttribute('data-blood-studio-error', 'true');
      card.style.cssText =
        'position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;text-align:center;background:#0d131f;color:#f1f5f9;font-family:Fredoka,system-ui,sans-serif;z-index:8;';
      const t = document.createElement('div');
      t.style.cssText = 'font-size:18px;font-weight:700;margin-bottom:8px;color:#fb7185;';
      t.textContent = title;
      const m = document.createElement('div');
      m.style.cssText = 'font-size:13px;max-width:420px;opacity:0.88;line-height:1.45;';
      m.textContent = message;
      card.append(t, m);
      slots.viewport3dHost.appendChild(card);
    },
    onReady: (ctrl) => {
      controller = ctrl;
      badge.textContent = `Blood Wasm32 · ${ctrl.qa.backend === 'webgpu' ? 'WebGPU' : 'WebGL2'}`;
      scheduleSyncToWasm(true);
    },
  });
}
