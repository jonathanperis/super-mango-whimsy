/**
 * Super Mango Whimsy — Pro Studio DOM Shell driving Blood + Fletch Wasm32 (zero Three.js).
 */
import { BlueprintCanvas } from '../editor/canvas2d';
import { cloneLevelData, cloneWorld1Phase, STARTER_TEMPLATES } from '../editor/catalog';
import { StudioChrome, type ShareLinksBundle, type StudioHostActions, type StudioViewMode } from '../editor/chrome';
import { ClearCheckTracker } from '../editor/clearCheck';
import { addCustomPrefab, buildCustomPrefabFromSelection, loadCustomPrefabs } from '../editor/customPrefabs';
import { CoursePackRunner } from '../editor/packRunner';
import { renderShareCardPngBlob } from '../editor/shareCard';
import { EditorStore, type EntityRef } from '../editor/state';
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
import type { CoursePack } from '../level/packCodec';
import type { LevelData } from '../level/types';
import { findCampaignStage } from '../level/worlds';
import { bootBloodWeb, type BloodWebController } from './shell';

const STUDIO_LAYOUT_KEY = 'smw_studio_layout_v1';

function resolveTemplateById(idOrKey: string): LevelData | null {
  const norm = idOrKey.trim().toLowerCase();
  if (!norm) return null;
  const starter = STARTER_TEMPLATES.find(
    (t) => t.id.toLowerCase() === norm || t.name.toLowerCase() === norm,
  );
  if (starter) return structuredClone(starter.level);
  const campaignMatch = findCampaignStage(norm);
  if (campaignMatch) return cloneLevelData(campaignMatch);
  return null;
}

function slugifyFilename(name: string): string {
  const clean = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || 'mango-studio-stage';
}

function saveStudioLayoutPrefs(patch: Record<string, unknown>): void {
  try {
    const raw = window.localStorage.getItem(STUDIO_LAYOUT_KEY);
    const prev = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    window.localStorage.setItem(STUDIO_LAYOUT_KEY, JSON.stringify({ ...prev, ...patch }));
  } catch {
    // Ignore storage quota/privacy errors
  }
}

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
  const clearCheck = new ClearCheckTracker(store.level, false, { persist: true });
  const packRunner = new CoursePackRunner();
  let controller: BloodWebController | null = null;
  let canvas2d: BlueprintCanvas | null = null;
  let playing = false;
  let prevGoalReached = false;
  let fullscreenPlay = false;
  let slowMoScale: 1 | 0.5 | 0.25 = 1;
  let wonderPreview = false;
  let debugOverlay = false;
  let lastPanXPx = 0;
  let syncTimer: number | null = null;
  let statsRaf = 0;

  const stopPlaytestCommon = () => {
    playing = false;
    prevGoalReached = false;
    slowMoScale = 1;
    controller?.setStudioTimeScale(1);
    controller?.setStudioViewport(false, lastPanXPx, debugOverlay);
    chrome.setPlaytestState(false);
    clearCheck.endAttempt();
  };

  const startPackStagePlay = (stage: LevelData) => {
    store.setLevel(stage, { resetHistory: true, markDirty: false });
    canvas2d?.fitCourse();
    playing = true;
    prevGoalReached = false;
    slowMoScale = 1;
    scheduleSyncToWasm(true);
    controller?.setStudioTimeScale(1);
    controller?.startPlaytestAt(0, 0, debugOverlay);
    const snap = packRunner.getSnapshot();
    chrome.setPackRunnerState(snap);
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
  };

  const startPackRun = (pack: CoursePack) => {
    if (!pack.stages || pack.stages.length === 0) return;
    packRunner.start(pack);
    const first = packRunner.getCurrentStage();
    if (!first) return;
    startPackStagePlay(first);
  };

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
    onStartPlaytest: (fromCursor?: { x: number; y: number }) => {
      if (!controller) return;
      playing = true;
      prevGoalReached = false;
      slowMoScale = 1;
      clearCheck.syncLevel(store.level);
      clearCheck.beginAttempt(fromCursor ?? null);
      scheduleSyncToWasm(true);
      controller.setStudioTimeScale(1);
      controller.startPlaytestAt(fromCursor?.x ?? 0, fromCursor?.y ?? 0, debugOverlay);
      chrome.setPlaytestState(true, {
        hearts: 3,
        coins: 0,
        timeSec: 0,
        xPx: fromCursor?.x ?? store.level.player_start_x,
        yPx: fromCursor?.y ?? store.level.player_start_y,
        wonder: wonderPreview,
      });
      const gameCanvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
      gameCanvas?.focus();
    },
    onStopPlaytest: () => {
      stopPlaytestCommon();
    },
    onEditHerePlaytest: () => {
      const snap = controller?.getHudSnapshot();
      const xPx = snap ? Math.max(0, snap.playerXPx) : lastPanXPx;
      stopPlaytestCommon();
      lastPanXPx = Math.max(0, xPx);
      canvas2d?.panToX(lastPanXPx);
      controller?.setStudioViewport(false, lastPanXPx, debugOverlay);
    },
    onTogglePhysicsDebug: () => {
      debugOverlay = !debugOverlay;
      controller?.setStudioViewport(playing, lastPanXPx, debugOverlay);
      return debugOverlay;
    },
    onCycleSlowMo: () => {
      slowMoScale = slowMoScale === 1 ? 0.5 : slowMoScale === 0.5 ? 0.25 : 1;
      controller?.setStudioTimeScale(slowMoScale);
      chrome.setSavedToast(slowMoScale === 1 ? 'Play speed 1x' : `Slow-mo ${slowMoScale}x`, 'default');
      return slowMoScale;
    },
    onStepSingleFrame: () => {
      controller?.stepStudioSingleFrame();
    },
    onToggleFullscreenPlay: () => {
      fullscreenPlay = !fullscreenPlay;
      chrome.setFullscreenPlay(fullscreenPlay);
      window.requestAnimationFrame(() => controller?.resizeNow());
    },
    onToggleWonderPreview: (enabled: boolean) => {
      wonderPreview = enabled;
      controller?.setStudioWonderPreview(enabled);
      chrome.setWonderPreview(enabled);
    },
    onLayoutChange: (patch) => {
      saveStudioLayoutPrefs(patch as Record<string, unknown>);
    },
    onSaveCustomPrefab: (refs) => {
      if (store.isCreatorLocked) {
        chrome.setSavedToast('Creator-protected phase is read-only.', 'warn');
        return;
      }
      const existingCount = loadCustomPrefabs().length;
      const defaultName = `Custom Kit #${existingCount + 1}`;
      const chosenName = window.prompt('Name this Custom Prefab:', defaultName);
      if (chosenName === null) return;
      const entry = buildCustomPrefabFromSelection(store.level, refs as EntityRef[], chosenName || defaultName);
      if (!entry) {
        chrome.setSavedToast('Select at least one non-singleton entity', 'warn');
        return;
      }
      addCustomPrefab(entry);
      controller?.audio.unlock(0);
      controller?.audio.playUiClick();
      chrome.refreshLeftRail();
      chrome.setSavedToast(`Saved Custom Prefab "${entry.name}"`, 'ok');
    },
    onExportShareCardPng: async (opts) => {
      if (store.isCreatorLocked) {
        chrome.setSavedToast('Creator-protected phase is read-only.', 'warn');
        return;
      }
      const thumb = canvas2d?.renderThumbnailDataUrl(788, 240);
      const use3dShot = Boolean(opts?.use3dShot);
      const gameCanvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
      let dioramaUrl: string | null = null;
      if (use3dShot && gameCanvas) {
        try {
          dioramaUrl = gameCanvas.toDataURL('image/png');
        } catch {
          dioramaUrl = null;
        }
      }
      const qrSvg = root.querySelector('.qr-box svg');
      const links = await makeShareLinks();
      const blob = await renderShareCardPngBlob({
        level: store.level,
        analytics: store.analytics,
        thumbUrl: thumb,
        dioramaUrl,
        shotMode: dioramaUrl ? '3d' : '2d',
        qrSvgElement: qrSvg instanceof SVGElement ? qrSvg : null,
        qrUrlFallback: links.playUrl,
        creatorVerified: clearCheck.isVerified(),
        logoUrl: '../../ui/super_mango_whimsy_logo.webp',
      });
      const filename = `${slugifyFilename(store.level.name)}-share-card.png`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      chrome.setSavedToast('Downloaded Studio Share Card PNG!', 'ok');
    },
    onEntityAudioCue: (_cue) => {
      controller?.audio.unlock(0);
      controller?.audio.playUiClick();
    },
    isCurrentStageVerified: () => {
      clearCheck.syncLevel(store.level);
      return clearCheck.isVerified();
    },
    getClearCheckStatus: () => {
      clearCheck.syncLevel(store.level);
      return clearCheck.getStatus();
    },
    onStartClearCheckSegment: (segmentId: string) => {
      if (!controller) return;
      clearCheck.syncLevel(store.level);
      const spawn = clearCheck.getSegmentSpawn(segmentId);
      playing = true;
      prevGoalReached = false;
      slowMoScale = 1;
      clearCheck.beginAttempt(spawn ?? null, segmentId);
      scheduleSyncToWasm(true);
      controller.setStudioTimeScale(1);
      controller.startPlaytestAt(spawn?.x ?? 0, spawn?.y ?? 0, debugOverlay);
      chrome.setPlaytestState(true, {
        hearts: 3,
        coins: 0,
        timeSec: 0,
        xPx: spawn?.x ?? store.level.player_start_x,
        yPx: spawn?.y ?? store.level.player_start_y,
        wonder: wonderPreview,
      });
      const gameCanvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
      gameCanvas?.focus();
    },
    onPlayCoursePack: (pack: CoursePack) => {
      startPackRun(pack);
    },
    onPackRunnerAction: (action) => {
      if (action === 'exit') {
        packRunner.stop();
        chrome.setPackRunnerState(null);
        stopPlaytestCommon();
        return;
      }
      if (action === 'retry') {
        const currentPack = packRunner.getPack();
        if (currentPack) startPackRun(currentPack);
        return;
      }
      if (action === 'next') {
        const nextStage = packRunner.advanceToNextStage();
        if (nextStage) {
          startPackStagePlay(nextStage);
        } else {
          packRunner.stop();
          chrome.setPackRunnerState(null);
          stopPlaytestCommon();
        }
      }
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
      const tpl = resolveTemplateById(entryId);
      if (tpl) {
        store.setLevel(tpl, { resetHistory: true, markDirty: false });
        clearCheck.syncLevel(store.level, { forceReset: true });
        canvas2d?.fitCourse();
        scheduleSyncToWasm(true);
        chrome.setSavedToast(`Loaded "${tpl.name}"`, 'ok');
        return;
      }
      const entry = loadStageFromLibrary(entryId);
      if (!entry) return;
      store.setLevel(entry.level, { resetHistory: true, markDirty: false });
      clearCheck.syncLevel(store.level, { preverified: Boolean(entry.creatorVerified), forceReset: true });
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
  chrome.set3dStatus('loading', '3D Loading…');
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
  slots.viewport3dHost.style.position = 'relative';
  slots.viewport3dHost.appendChild(gameCanvas);

  const unsubStore = store.subscribe(() => {
    clearCheck.syncLevel(store.level);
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
      if (s.playtestGoalReached && !prevGoalReached) {
        if (packRunner.isActive()) {
          const res = packRunner.onStageCleared(s.playtestTimeSec, s.coins);
          chrome.setPackRunnerState(res.snapshot);
          chrome.setSavedToast(
            res.done ? `Pack Clear! Score ${res.snapshot.score}` : `Cleared! Next stage ready`,
            'ok',
          );
        } else {
          const cc = clearCheck.recordClear(s.playtestTimeSec);
          if (cc.allCleared) {
            chrome.setSavedToast(`Course Clear-Check Sealed! (${cc.clearedCount}/${cc.totalCount})`, 'ok');
          } else if (cc.counted && cc.nextPending) {
            chrome.setSavedToast(
              `Cleared ${cc.segmentLabel} (${cc.clearedCount}/${cc.totalCount}) - Beat ${cc.nextPending.label}!`,
              'ok',
            );
          }
        }
      }
      prevGoalReached = s.playtestGoalReached;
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
      chrome.set3dStatus('error', '3D Error');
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
      chrome.set3dStatus('ready', `3D · ${ctrl.qa.backend === 'webgpu' ? 'WebGPU' : 'WebGL2'}`);
      scheduleSyncToWasm(true);
    },
  });
}
