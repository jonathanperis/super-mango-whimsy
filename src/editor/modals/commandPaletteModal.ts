/**
 * Quick Command & Entity Palette modal builder extracted from StudioChrome.
 */
import { escapeHtml } from '../../core/htmlEscape';
import {
  ARCHITECTURAL_PREFABS,
  ENTITY_CATALOG,
  ENTITY_KINDS,
  PHYSICS_PRESETS,
  STARTER_TEMPLATES,
  listWorld1Templates,
} from '../catalog';
import { COMPOSER_SEGMENTS_META as COMPOSER_SEGMENTS, COURSE_RECIPES } from '../composerMeta';
import { searchEntities, type EditorStore } from '../state';
import type { StudioHostActions, StudioModalKind, StudioViewMode } from '../chrome';
import type { CameraPresetId } from '../viewportTypes';

export interface PaletteModalContext {
  store: EditorStore;
  actions: StudioHostActions;
  cameraPresetButtons: readonly { id: CameraPresetId; label: string; title: string }[];
  getMotionSim: () => boolean;
  setMotionSim: (next: boolean) => void;
  getWonderPreview: () => boolean;
  setWonderPreview: (next: boolean) => void;
  getRulersVisible: () => boolean;
  setRulersVisible: (next: boolean) => void;
  setViewMode: (mode: StudioViewMode) => void;
  setCameraPreset: (id: CameraPresetId) => void;
  toggleMute: () => void;
  openLibraryTab: (tab: 'packs') => void;
  openModal: (which: StudioModalKind) => void;
  setSavedToast: (msg: string, variant?: 'default' | 'ok' | 'warn') => void;
  getActiveModal: () => StudioModalKind;
  scheduleRaf: (fn: () => void) => void;
  createModalShell: (
    title: string,
    testId: string,
    extraClass?: string,
  ) => { dialog: HTMLElement; body: HTMLElement };
}

export function renderCommandPaletteModal(modalBackdrop: HTMLElement, ctx: PaletteModalContext): void {
  modalBackdrop.innerHTML = '';
  const { body } = ctx.createModalShell('Quick Command Palette', 'modal-palette', 'smw-modal-palette');

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'smw-input smw-palette-input';
  input.placeholder = 'Search commands, recipes, templates, or entities (e.g. S4 Bridge, Wonder Flower)...';
  input.setAttribute('data-testid', 'palette-search-input');

  const list = document.createElement('div');
  list.className = 'smw-palette-list';
  body.append(input, list);

  interface CmdEntry {
    group: string;
    label: string;
    hint: string;
    disabled?: boolean;
    run: () => void;
  }

  const locked = ctx.store.isCreatorLocked;

  const allCmds: CmdEntry[] = [
    { group: 'Action', label: 'Playtest Stage', hint: 'P / F5', run: () => ctx.actions.onStartPlaytest() },
    { group: 'Action', label: 'Stop Playtest', hint: 'Esc', run: () => ctx.actions.onStopPlaytest() },
    { group: 'Action', label: 'Save Stage to Library', hint: 'Ctrl+S', disabled: locked, run: () => void ctx.actions.onSaveToLibrary() },
    { group: 'Action', label: 'Open Share & QR Modal', hint: 'Share', run: () => ctx.openModal('share') },
    { group: 'Action', label: 'Open Course Library', hint: 'Library', run: () => ctx.openModal('library') },
    {
      group: 'Action',
      label: 'Open Course Packs Builder',
      hint: 'Packs',
      run: () => {
        ctx.openLibraryTab('packs');
        ctx.openModal('library');
      },
    },
    { group: 'Action', label: 'Open Validator & Balance Report', hint: 'Check', run: () => ctx.openModal('validator') },
    { group: 'Action', label: 'Auto-Resolve All Volumes', hint: 'Fix', disabled: locked, run: () => ctx.store.applyAutoResolve() },
    {
      group: 'Action',
      label: 'Clean Unused Rails',
      hint: 'Assist',
      disabled: locked,
      run: () => {
        const n = ctx.store.pruneUnusedRails();
        if (n > 0) ctx.actions.onEntityAudioCue?.('assist');
        ctx.setSavedToast(n > 0 ? `Pruned ${n} unused rail(s)` : 'No unused rails to clean', n > 0 ? 'ok' : 'default');
      },
    },
    {
      group: 'Action',
      label: 'Coin Arc on Selection',
      hint: 'Assist',
      disabled: locked,
      run: () => {
        const n = ctx.store.generateCoinArcForSelection();
        if (n > 0) ctx.actions.onEntityAudioCue?.('assist');
        ctx.setSavedToast(
          n > 0 ? `Added ${n} coin(s) in parabolic arc` : 'Select a platform, bridge, gap, or bouncepad first',
          n > 0 ? 'ok' : 'warn',
        );
      },
    },
    { group: 'Action', label: 'Toggle Studio Audio Mute', hint: 'M', run: () => ctx.toggleMute() },
    { group: 'Action', label: 'Fit Whole Course in 2D', hint: 'F', run: () => ctx.actions.onFitCourse() },
    {
      group: 'View',
      label: 'View Mode: 2D Blueprint',
      hint: '2D',
      run: () => {
        ctx.setViewMode('2d');
        ctx.actions.onViewModeChange('2d');
      },
    },
    {
      group: 'View',
      label: 'View Mode: Split 2D + 3D',
      hint: 'Split',
      run: () => {
        ctx.setViewMode('split');
        ctx.actions.onViewModeChange('split');
      },
    },
    {
      group: 'View',
      label: 'View Mode: 3D Diorama',
      hint: '3D',
      run: () => {
        ctx.setViewMode('3d');
        ctx.actions.onViewModeChange('3d');
      },
    },
    {
      group: 'View',
      label: 'Toggle 2D Live Motion Sim',
      hint: 'Shift+M',
      run: () => {
        const next = !ctx.getMotionSim();
        ctx.setMotionSim(next);
        ctx.actions.onToggleMotionSim(next);
      },
    },
    {
      group: 'View',
      label: 'Toggle 3D Whimsy Glow Preview',
      hint: 'Wonder',
      run: () => {
        const next = !ctx.getWonderPreview();
        ctx.setWonderPreview(next);
        ctx.actions.onToggleWonderPreview?.(next);
      },
    },
    {
      group: 'View',
      label: 'Toggle 2D Coordinate Rulers',
      hint: 'Rulers',
      run: () => {
        const next = !ctx.getRulersVisible();
        ctx.setRulersVisible(next);
        ctx.actions.onToggleRulers?.(next);
      },
    },
    ...ctx.cameraPresetButtons.map((preset) => ({
      group: '3D Cam',
      label: `3D Camera Preset: ${preset.title.replace(' Camera Preset', '')}`,
      hint: preset.label,
      run: () => {
        ctx.setCameraPreset(preset.id);
        ctx.actions.onCameraPresetChange?.(preset.id);
      },
    })),
  ];

  for (const r of COURSE_RECIPES) {
    allCmds.push({
      group: 'Recipe',
      label: `Generate Course: ${r.name}`,
      hint: `${r.parTime}s`,
      disabled: locked,
      run: () => {
        void ctx.store.generateCourseFromRecipe(r.id).then((gen) => {
          ctx.actions.onFitCourse();
          if (ctx.actions.onEntityAudioCue) ctx.actions.onEntityAudioCue('prefab');
          ctx.setSavedToast(`Generated "${gen.name}" (${gen.screen_count} screens)`, 'ok');
        });
      },
    });
  }
  for (const seg of COMPOSER_SEGMENTS) {
    allCmds.push({
      group: 'Act',
      label: `Append Act: ${seg.name}`,
      hint: `${seg.screens} sc`,
      disabled: locked,
      run: () => {
        void ctx.store.appendComposerSegment(seg.id).then((res) => {
          ctx.actions.onPanToX(Math.round(res.startX + Math.min(360, (res.endX - res.startX) * 0.4)));
          if (ctx.actions.onEntityAudioCue) ctx.actions.onEntityAudioCue('prefab');
          ctx.setSavedToast(`Appended ${seg.name} at ${res.startX}px`, 'ok');
        });
      },
    });
  }
  for (const tpl of STARTER_TEMPLATES) {
    allCmds.push({
      group: 'Template',
      label: `Load Starter: ${tpl.name}`,
      hint: tpl.lighting,
      disabled: locked,
      run: () => ctx.store.loadTemplate(tpl.id),
    });
  }
  for (const w of listWorld1Templates()) {
    allCmds.push({
      group: 'World 1',
      label: `Remix ${w.phaseCode}: ${w.name}`,
      hint: w.defaultLighting ?? 'sunny',
      disabled: locked,
      run: () => ctx.store.loadTemplate(w.phaseCode ?? w.id),
    });
  }
  for (const p of PHYSICS_PRESETS) {
    allCmds.push({
      group: 'Physics',
      label: `Apply Physics Preset: ${p.name}`,
      hint: 'Feel',
      disabled: locked,
      run: () => ctx.store.applyPhysicsPreset(p.id),
    });
  }
  for (const pr of ARCHITECTURAL_PREFABS) {
    allCmds.push({
      group: 'Prefab',
      label: `Arm Prefab: ${pr.name}`,
      hint: `${pr.widthPx}px`,
      disabled: locked,
      run: () => {
        ctx.store.setActivePrefabId(pr.id);
        ctx.store.setTool('prefab');
      },
    });
  }
  for (const kind of ENTITY_KINDS) {
    const spec = ENTITY_CATALOG[kind];
    allCmds.push({
      group: 'Brush',
      label: `Brush: ${spec.label}`,
      hint: spec.category,
      disabled: locked,
      run: () => {
        ctx.store.setActiveBrushKind(kind);
        ctx.store.setTool('place');
      },
    });
  }

  let paletteIdx = 0;
  let paletteExecs: Array<() => void> = [];

  const renderMatches = () => {
    const rawQ = input.value.trim();
    const q = rawQ.toLowerCase();
    const qTokens = q ? q.split(/\s+/).filter(Boolean) : [];

    const matchedCmdsAll = allCmds.filter((c) => {
      if (c.disabled) return false;
      if (qTokens.length === 0) return true;
      const hay = `${c.group} ${c.label} ${c.hint}`.toLowerCase();
      return qTokens.every((tok) => hay.includes(tok));
    });

    const entityMatches = searchEntities(ctx.store.level, rawQ).slice(0, qTokens.length > 0 ? 12 : 6);
    const entityCmds: CmdEntry[] = entityMatches.map((item) => ({
      group: `S${item.screenIndex}`,
      label: item.label,
      hint: `(${item.xPx}, ${item.yPx})`,
      run: () => {
        ctx.store.setSelection([item.ref]);
        ctx.actions.onFocusEntity(item.ref);
        ctx.setSavedToast(`Focused ${item.label} (S${item.screenIndex})`, 'ok');
      },
    }));

    const cmdCap = entityCmds.length > 0 ? Math.max(12, 24 - entityCmds.length) : 24;
    const matched =
      qTokens.length > 0
        ? [...matchedCmdsAll.slice(0, cmdCap), ...entityCmds].slice(0, 24)
        : [...matchedCmdsAll.slice(0, 18), ...entityCmds].slice(0, 24);

    paletteIdx = Math.max(0, Math.min(matched.length - 1, paletteIdx));
    paletteExecs = matched.map((m) => () => {
      ctx.openModal(null);
      m.run();
    });
    list.innerHTML = '';
    if (matched.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'smw-empty-state';
      empty.textContent = 'No matching commands or course entities.';
      list.appendChild(empty);
      return;
    }
    matched.forEach((m, idx) => {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = `smw-palette-item${idx === paletteIdx ? ' active' : ''}`;
      item.setAttribute('data-testid', `palette-item-${idx}`);
      item.innerHTML = `<span class="smw-pal-grp">${escapeHtml(m.group)}</span><span class="smw-pal-lbl">${escapeHtml(m.label)}</span><span class="smw-pal-hint">${escapeHtml(m.hint)}</span>`;
      item.addEventListener('click', () => {
        ctx.actions.onUiClick?.();
        paletteExecs[idx]?.();
      });
      list.appendChild(item);
    });
  };

  input.addEventListener('input', () => {
    paletteIdx = 0;
    renderMatches();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      paletteIdx = Math.min(Math.max(0, paletteExecs.length - 1), paletteIdx + 1);
      renderMatches();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      paletteIdx = Math.max(0, paletteIdx - 1);
      renderMatches();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      paletteExecs[paletteIdx]?.();
    }
  });

  renderMatches();
  ctx.scheduleRaf(() => {
    if (ctx.getActiveModal() === 'palette') {
      input.focus?.();
    }
  });
}
