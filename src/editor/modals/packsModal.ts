/**
 * Course Packs builder & saved packs tab inside the Studio Library modal.
 */
import {
  MAX_PACK_STAGES,
  buildPackPlayUrl,
  deletePackFromLibrary,
  exportPackAsJson,
  importPackFromJson,
  listSavedPacks,
  normalizeCoursePack,
  savePackToLibrary,
  type CoursePack,
} from '../../level/packCodec';
import { listSavedStages } from '../../level/codec';
import { getPlatformBridge } from '../../platform/bridge';
import { recordPackCreated } from '../../platform/steamProgress';
import { BIOME_THEMES, resolveLevelBiomeId } from '../../themes/registry';
import { cloneLevelData, cloneWorld1Phase } from '../catalog';
import {
  copyModalTextSafe,
  downloadModalTextFile,
  escapeModalHtml,
  slugifyPackName,
  type StudioModalHost,
} from './modalShared';

export function buildDraftCoursePack(host: StudioModalHost, forSave = false): CoursePack {
  const { state, store } = host;
  const resolvedName =
    state.draftPackName.trim() ||
    `${store.level.name.trim() || 'Custom'} Pack`.slice(0, 120);
  const stages = state.draftPackStages.map((st) => cloneLevelData(st));
  return normalizeCoursePack({
    id: forSave ? (state.draftPackId ?? undefined) : (state.draftPackId ?? 'custom_pack'),
    name: resolvedName,
    description: `${stages.length}-phase course pack crafted in Super Mango Whimsy Studio`,
    sharedLives: state.draftPackSharedLives,
    scorePerLife: state.draftPackScorePerLife,
    ...(state.draftPackWorkshopFileId ? { workshopFileId: state.draftPackWorkshopFileId } : {}),
    stages,
  });
}

export function renderCoursePacksTab(host: StudioModalHost, container: HTMLElement): void {
  const { store, actions, state, icons } = host;
  const locked = store.isCreatorLocked;
  const view = document.createElement('div');
  view.className = 'smw-packs-view';
  view.setAttribute('data-testid', 'course-packs-panel');

  const builder = document.createElement('div');
  builder.className = 'smw-pack-builder';
  builder.setAttribute('data-testid', 'pack-builder-card');

  const builderHead = document.createElement('div');
  builderHead.className = 'smw-pack-builder-head';
  builderHead.innerHTML = `
    <div>
      <h3>Draft Pack Builder</h3>
      <span class="smw-pack-sub">Combine 1 to ${MAX_PACK_STAGES} stages into a sequential multi-phase Course Pack (P-1..P-${MAX_PACK_STAGES}).</span>
    </div>
    <span class="smw-badge">${state.draftPackStages.length} / ${MAX_PACK_STAGES} Stages</span>
  `;
  builder.appendChild(builderHead);

  const topRow = document.createElement('div');
  topRow.className = 'smw-pack-name-row';

  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.className = 'smw-input';
  nameInput.placeholder = 'Pack Name (e.g. Sunpetal Trio Pack)';
  nameInput.value = state.draftPackName;
  nameInput.disabled = locked;
  nameInput.setAttribute('data-testid', 'pack-name-input');
  nameInput.addEventListener('input', () => {
    state.draftPackName = nameInput.value;
  });

  const addCurBtn = document.createElement('button');
  addCurBtn.type = 'button';
  addCurBtn.className = 'smw-btn smw-btn-sm smw-btn-amber';
  addCurBtn.textContent = '+ Add Current Stage';
  addCurBtn.setAttribute('data-testid', 'btn-pack-add-current');
  addCurBtn.disabled = locked || state.draftPackStages.length >= MAX_PACK_STAGES;
  addCurBtn.addEventListener('click', () => {
    actions.onUiClick?.();
    if (state.draftPackStages.length >= MAX_PACK_STAGES) {
      host.setSavedToast(`Course Packs support up to ${MAX_PACK_STAGES} stages max`, 'warn');
      return;
    }
    state.draftPackStages.push(cloneLevelData(store.level));
    if (!state.draftPackName.trim()) {
      state.draftPackName = `${store.level.name.trim() || 'Custom'} Pack`;
    }
    state.packImportErrMsg = '';
    host.renderLibraryModal();
    host.setSavedToast(`Added "${store.level.name}" as P-${state.draftPackStages.length}`, 'ok');
  });

  topRow.append(nameInput, addCurBtn);
  builder.appendChild(topRow);

  const quickRow = document.createElement('div');
  quickRow.className = 'smw-pack-quick-row';

  const fillSavedBtn = document.createElement('button');
  fillSavedBtn.type = 'button';
  fillSavedBtn.className = 'smw-btn smw-btn-xs';
  fillSavedBtn.textContent = 'Fill from Saved Stages';
  fillSavedBtn.setAttribute('data-testid', 'btn-pack-fill-saved');
  fillSavedBtn.disabled = locked;
  fillSavedBtn.addEventListener('click', () => {
    actions.onUiClick?.();
    const saved = listSavedStages();
    if (saved.length === 0) {
      host.setSavedToast('No saved stages in Library yet — save stages or try Quick 3-Phase Pack', 'warn');
      return;
    }
    state.draftPackId = null;
    state.draftPackStages = saved.slice(0, MAX_PACK_STAGES).map((e) => cloneLevelData(e.level));
    if (!state.draftPackName.trim()) {
      state.draftPackName = 'Saved Stages Pack';
    }
    state.packImportErrMsg = '';
    host.renderLibraryModal();
    host.setSavedToast(`Loaded ${state.draftPackStages.length} stage(s) from Saved Stages`, 'ok');
  });

  const quick3Btn = document.createElement('button');
  quick3Btn.type = 'button';
  quick3Btn.className = 'smw-btn smw-btn-xs smw-btn-cyan';
  quick3Btn.textContent = 'Quick 3-Phase Pack (Current + 1-2 + 1-5)';
  quick3Btn.setAttribute('data-testid', 'btn-pack-quick-3');
  quick3Btn.disabled = locked;
  quick3Btn.addEventListener('click', () => {
    actions.onUiClick?.();
    state.draftPackId = null;
    state.draftPackStages = [
      cloneLevelData(store.level),
      cloneWorld1Phase('1-2'),
      cloneWorld1Phase('1-5'),
    ];
    if (!state.draftPackName.trim()) {
      state.draftPackName = 'Sunpetal Trio Pack';
    }
    state.packImportErrMsg = '';
    host.renderLibraryModal();
    host.setSavedToast('Built 3-Phase Draft Pack (P-1..P-3)', 'ok');
  });

  quickRow.append(fillSavedBtn, quick3Btn);
  builder.appendChild(quickRow);

  if (state.draftPackStages.length > 0) {
    const strip = document.createElement('div');
    strip.className = 'smw-workshop-tags';
    strip.setAttribute('data-testid', 'pack-order-strip');
    state.draftPackStages.forEach((st, i) => {
      const theme = BIOME_THEMES[resolveLevelBiomeId(st)];
      const pill = document.createElement('span');
      pill.className = 'smw-pack-mini-chip';
      pill.style.borderLeft = `3px solid ${theme.accentSwatch}`;
      pill.textContent = `P-${i + 1}`;
      pill.title = `${st.name} (${theme.shortLabel})`;
      strip.appendChild(pill);
    });
    builder.appendChild(strip);
  }

  const rulesRow = document.createElement('div');
  rulesRow.className = 'smw-pack-quick-row';
  const livesLabel = document.createElement('label');
  livesLabel.style.fontSize = '11px';
  livesLabel.textContent = 'Shared Lives ';
  const livesInput = document.createElement('input');
  livesInput.type = 'number';
  livesInput.min = '1';
  livesInput.max = '99';
  livesInput.value = String(state.draftPackSharedLives);
  livesInput.className = 'smw-input smw-input-xs';
  livesInput.style.width = '56px';
  livesInput.setAttribute('data-testid', 'pack-shared-lives');
  livesInput.addEventListener('change', () => {
    state.draftPackSharedLives = Math.max(1, Math.min(99, Math.round(Number(livesInput.value) || 3)));
  });
  livesLabel.appendChild(livesInput);

  const scoreLabel = document.createElement('label');
  scoreLabel.style.fontSize = '11px';
  scoreLabel.textContent = '1-UP Score ';
  const scoreInput = document.createElement('input');
  scoreInput.type = 'number';
  scoreInput.min = '100';
  scoreInput.max = '50000';
  scoreInput.step = '100';
  scoreInput.value = String(state.draftPackScorePerLife);
  scoreInput.className = 'smw-input smw-input-xs';
  scoreInput.style.width = '76px';
  scoreInput.setAttribute('data-testid', 'pack-score-per-life');
  scoreInput.addEventListener('change', () => {
    state.draftPackScorePerLife = Math.max(100, Math.min(50000, Math.round(Number(scoreInput.value) || 1000)));
  });
  scoreLabel.appendChild(scoreInput);
  rulesRow.append(livesLabel, scoreLabel);
  builder.appendChild(rulesRow);

  const stageList = document.createElement('div');
  stageList.className = 'smw-pack-stage-list';
  stageList.setAttribute('data-testid', 'pack-draft-list');

  if (state.draftPackStages.length === 0) {
    const emptyDraft = document.createElement('div');
    emptyDraft.className = 'smw-empty-state smw-pack-empty';
    emptyDraft.textContent =
      'No stages in draft pack yet. Click "+ Add Current Stage" or "Quick 3-Phase Pack (Current + 1-2 + 1-5)".';
    stageList.appendChild(emptyDraft);
  } else {
    state.draftPackStages.forEach((stage, idx) => {
      const row = document.createElement('div');
      row.className = 'smw-pack-stage-row';
      row.setAttribute('data-testid', `pack-draft-stage-${idx}`);

      const phaseBadge = document.createElement('span');
      phaseBadge.className = 'smw-pack-phase-badge';
      phaseBadge.textContent = `P-${idx + 1}`;

      const info = document.createElement('div');
      info.className = 'smw-pack-stage-info';
      info.innerHTML = `
        <div class="smw-pack-stage-title">${escapeModalHtml(stage.name || `Stage ${idx + 1}`)}</div>
        <div class="smw-pack-stage-meta">${escapeModalHtml(stage.phaseCode || `P-${idx + 1}`)} · ${stage.screen_count} screens · ${stage.coins?.length ?? 0} coins</div>
      `;

      const btns = document.createElement('div');
      btns.className = 'smw-pack-stage-btns';

      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'smw-btn smw-btn-icon smw-btn-xs';
      upBtn.title = 'Move Up';
      upBtn.setAttribute('aria-label', 'Move Up');
      upBtn.setAttribute('data-testid', `btn-pack-stage-up-${idx}`);
      upBtn.innerHTML = icons.arrowUp;
      upBtn.disabled = locked || idx === 0;
      upBtn.addEventListener('click', () => {
        if (idx <= 0) return;
        actions.onUiClick?.();
        const tmp = state.draftPackStages[idx - 1];
        state.draftPackStages[idx - 1] = state.draftPackStages[idx];
        state.draftPackStages[idx] = tmp;
        host.renderLibraryModal();
      });

      const downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.className = 'smw-btn smw-btn-icon smw-btn-xs';
      downBtn.title = 'Move Down';
      downBtn.setAttribute('aria-label', 'Move Down');
      downBtn.setAttribute('data-testid', `btn-pack-stage-down-${idx}`);
      downBtn.innerHTML = icons.arrowDown;
      downBtn.disabled = locked || idx >= state.draftPackStages.length - 1;
      downBtn.addEventListener('click', () => {
        if (idx >= state.draftPackStages.length - 1) return;
        actions.onUiClick?.();
        const tmp = state.draftPackStages[idx + 1];
        state.draftPackStages[idx + 1] = state.draftPackStages[idx];
        state.draftPackStages[idx] = tmp;
        host.renderLibraryModal();
      });

      const loadBtn = document.createElement('button');
      loadBtn.type = 'button';
      loadBtn.className = 'smw-btn smw-btn-icon smw-btn-xs smw-btn-cyan';
      loadBtn.title = 'Load into Editor';
      loadBtn.setAttribute('aria-label', 'Load into Editor');
      loadBtn.setAttribute('data-testid', `btn-pack-stage-load-${idx}`);
      loadBtn.innerHTML = icons.editBox;
      loadBtn.disabled = locked;
      loadBtn.addEventListener('click', () => {
        actions.onUiClick?.();
        store.setLevel(cloneLevelData(stage), { resetHistory: true, markDirty: true });
        actions.onFitCourse();
        host.openModal(null);
        host.setSavedToast(`Loaded P-${idx + 1}: "${stage.name}" into Studio`, 'ok');
      });

      const remBtn = document.createElement('button');
      remBtn.type = 'button';
      remBtn.className = 'smw-btn smw-btn-icon smw-btn-xs smw-btn-danger';
      remBtn.title = 'Remove Stage';
      remBtn.setAttribute('aria-label', 'Remove Stage');
      remBtn.setAttribute('data-testid', `btn-pack-stage-remove-${idx}`);
      remBtn.innerHTML = icons.ctxDelete;
      remBtn.disabled = locked;
      remBtn.addEventListener('click', () => {
        actions.onUiClick?.();
        state.draftPackStages.splice(idx, 1);
        host.renderLibraryModal();
      });

      btns.append(upBtn, downBtn, loadBtn, remBtn);
      row.append(phaseBadge, info, btns);
      stageList.appendChild(row);
    });
  }
  builder.appendChild(stageList);

  const actionsRow = document.createElement('div');
  actionsRow.className = 'smw-pack-actions-row';

  const ensureNonEmpty = (): boolean => {
    if (state.draftPackStages.length === 0) {
      host.setSavedToast('Add 1-20 stages first (or click Quick 3-Phase Pack)', 'warn');
      return false;
    }
    return true;
  };

  const savePackBtn = document.createElement('button');
  savePackBtn.type = 'button';
  savePackBtn.className = 'smw-btn smw-btn-sm smw-btn-emerald';
  savePackBtn.textContent = 'Save Pack';
  savePackBtn.setAttribute('data-testid', 'btn-pack-save');
  savePackBtn.disabled = locked;
  savePackBtn.addEventListener('click', () => {
    actions.onUiClick?.();
    if (store.isCreatorLocked) return;
    if (!ensureNonEmpty()) return;
    const draft = host.buildDraftPack(true);
    const saved = savePackToLibrary(
      {
        id: state.draftPackId ?? undefined,
        name: draft.name,
        description: draft.description,
        sharedLives: draft.sharedLives,
        scorePerLife: draft.scorePerLife,
        ...(state.draftPackWorkshopFileId ? { workshopFileId: state.draftPackWorkshopFileId } : {}),
        stages: draft.stages,
      },
      { sealCreator: true },
    );
    recordPackCreated(saved.stages.length);
    state.draftPackId = saved.id;
    state.draftPackName = saved.name;
    state.draftPackSharedLives = saved.sharedLives ?? 3;
    state.draftPackScorePerLife = saved.scorePerLife ?? 1000;
    state.draftPackWorkshopFileId = saved.workshopFileId ?? null;
    state.draftPackStages = saved.stages.map((s) => cloneLevelData(s));
    state.packImportErrMsg = '';
    host.renderLibraryModal();
    host.setSavedToast(`Saved pack "${saved.name}" (${saved.stages.length} stages)`, 'ok');
  });

  const copyUrlBtn = document.createElement('button');
  copyUrlBtn.type = 'button';
  copyUrlBtn.className = 'smw-btn smw-btn-sm smw-btn-cyan';
  copyUrlBtn.innerHTML = `${icons.ctxCopy}<span>Copy Pack Play URL</span>`;
  copyUrlBtn.setAttribute('data-testid', 'btn-pack-copy-url');
  copyUrlBtn.addEventListener('click', async () => {
    actions.onUiClick?.();
    if (!ensureNonEmpty()) return;
    try {
      const url = await buildPackPlayUrl(host.buildDraftPack());
      await copyModalTextSafe(url);
      host.setSavedToast('Copied Pack Play URL!', 'ok');
    } catch {
      host.setSavedToast('Could not build Pack Play URL.', 'warn');
    }
  });

  const openPlayBtn = document.createElement('button');
  openPlayBtn.type = 'button';
  openPlayBtn.className = 'smw-btn smw-btn-sm smw-btn-amber';
  openPlayBtn.innerHTML = `${icons.external}<span>Open Pack Play</span>`;
  openPlayBtn.setAttribute('data-testid', 'btn-pack-open-play');
  openPlayBtn.addEventListener('click', async () => {
    actions.onUiClick?.();
    if (!ensureNonEmpty()) return;
    const draft = host.buildDraftPack();
    if (actions.onPlayCoursePack) {
      host.openModal(null);
      actions.onPlayCoursePack(draft);
      return;
    }
    const url = await buildPackPlayUrl(draft);
    const opened = typeof window !== 'undefined' ? window.open(url, '_blank', 'noopener') : null;
    if (!opened) {
      await copyModalTextSafe(url);
      host.setSavedToast('Pack Play URL copied (allow popups to auto-open)', 'default');
    } else {
      host.setSavedToast('Opened Course Pack in Main Game!', 'ok');
    }
  });

  const dlJsonBtn = document.createElement('button');
  dlJsonBtn.type = 'button';
  dlJsonBtn.className = 'smw-btn smw-btn-sm';
  dlJsonBtn.innerHTML = `${icons.download}<span>Download .pack.json</span>`;
  dlJsonBtn.setAttribute('data-testid', 'btn-pack-download-json');
  dlJsonBtn.disabled = locked;
  dlJsonBtn.addEventListener('click', () => {
    actions.onUiClick?.();
    if (!ensureNonEmpty()) return;
    const pack = host.buildDraftPack();
    const json = exportPackAsJson(pack);
    const bridge = getPlatformBridge();
    if (bridge.isDesktop) {
      const fname = `${slugifyPackName(pack.name)}.smwpack`;
      void bridge.exportProjectFile(fname, json).then((ok) => {
        if (ok) host.setSavedToast(`Saved ${fname}`, 'ok');
      });
      return;
    }
    downloadModalTextFile(`${slugifyPackName(pack.name)}.pack.json`, json, 'application/json');
    host.setSavedToast(`Downloaded ${slugifyPackName(pack.name)}.pack.json`, 'ok');
  });

  const importLabel = document.createElement('label');
  importLabel.className = 'smw-btn smw-btn-sm smw-upload-label';
  importLabel.setAttribute('data-testid', 'btn-pack-import-json');
  importLabel.innerHTML = `${icons.upload}<span>Import .pack.json</span>`;
  const importInput = document.createElement('input');
  importInput.type = 'file';
  importInput.accept = '.smwpack,.pack.json,.json,application/json';
  importInput.hidden = true;
  importInput.setAttribute('data-testid', 'input-pack-import-json');
  importInput.addEventListener('change', async () => {
    const f = importInput.files?.[0];
    if (!f) return;
    try {
      const raw = await f.text();
      const imported = importPackFromJson(raw);
      state.draftPackId = null;
      state.draftPackName = imported.name;
      state.draftPackSharedLives = imported.sharedLives ?? 3;
      state.draftPackScorePerLife = imported.scorePerLife ?? 1000;
      state.draftPackWorkshopFileId = imported.workshopFileId ?? null;
      state.draftPackStages = imported.stages.map((s) => cloneLevelData(s));
      state.packImportErrMsg = '';
      host.renderLibraryModal();
      host.setSavedToast(`Imported pack "${imported.name}" (${imported.stages.length} stages)`, 'ok');
    } catch (err) {
      state.packImportErrMsg = err instanceof Error ? err.message : String(err);
      host.renderLibraryModal();
    }
  });
  importLabel.appendChild(importInput);

  if (actions.onPublishPackToWorkshop && getPlatformBridge().isDesktop) {
    const wsPackBtn = document.createElement('button');
    wsPackBtn.type = 'button';
    wsPackBtn.className = 'smw-btn smw-btn-sm smw-btn-cyan';
    wsPackBtn.textContent = 'Publish Pack to Workshop';
    wsPackBtn.setAttribute('data-testid', 'btn-pack-publish-workshop');
    wsPackBtn.disabled = locked;
    wsPackBtn.addEventListener('click', async () => {
      actions.onUiClick?.();
      if (!ensureNonEmpty()) return;
      const pack = host.buildDraftPack(true);
      wsPackBtn.disabled = true;
      try {
        const res = await actions.onPublishPackToWorkshop!(pack);
        if (res.ok) {
          host.setSavedToast(`Published pack "${pack.name}" to Steam Workshop!`, 'ok');
        } else {
          host.setSavedToast(res.error || 'Workshop publish failed.', 'warn');
        }
      } catch (err) {
        host.setSavedToast(err instanceof Error ? err.message : 'Workshop publish failed.', 'warn');
      } finally {
        if (wsPackBtn.isConnected) wsPackBtn.disabled = false;
      }
    });
    actionsRow.append(savePackBtn, copyUrlBtn, openPlayBtn, dlJsonBtn, importLabel, wsPackBtn);
  } else {
    actionsRow.append(savePackBtn, copyUrlBtn, openPlayBtn, dlJsonBtn, importLabel);
  }
  builder.appendChild(actionsRow);

  if (state.packImportErrMsg) {
    const errBox = document.createElement('div');
    errBox.className = 'smw-import-error';
    errBox.setAttribute('data-testid', 'pack-import-error');
    errBox.textContent = state.packImportErrMsg;
    builder.appendChild(errBox);
  }

  view.appendChild(builder);

  const savedPacks = listSavedPacks();
  const savedSec = document.createElement('div');
  savedSec.className = 'smw-saved-packs-section';

  const savedHead = document.createElement('div');
  savedHead.className = 'smw-pack-saved-head';
  savedHead.innerHTML = `<h3>Saved Course Packs</h3><span class="smw-badge">${savedPacks.length} saved</span>`;
  savedSec.appendChild(savedHead);

  if (savedPacks.length === 0) {
    const emptySaved = document.createElement('div');
    emptySaved.className = 'smw-empty-state';
    emptySaved.innerHTML = `<p>No saved Course Packs yet.</p><p>Build a 1-20 stage pack above and click <strong>Save Pack</strong>.</p>`;
    savedSec.appendChild(emptySaved);
  } else {
    const savedList = document.createElement('div');
    savedList.className = 'smw-saved-packs-list';
    for (const pack of savedPacks) {
      const card = document.createElement('div');
      card.className = 'smw-saved-pack-card';
      card.setAttribute('data-testid', `saved-pack-${pack.id}`);

      const info = document.createElement('div');
      info.className = 'smw-saved-pack-info';
      const phaseTags = pack.stages
        .map((st, i) => `<span class="smw-pack-mini-chip">P-${i + 1}: ${escapeModalHtml(st.name)}</span>`)
        .join('');
      info.innerHTML = `
        <div class="smw-saved-pack-title-row">
          <strong>${escapeModalHtml(pack.name)}</strong>
          <span class="smw-badge">${pack.stages.length} stage${pack.stages.length === 1 ? '' : 's'}</span>
        </div>
        <div class="smw-pack-mini-chips">${phaseTags}</div>
      `;

      const btns = document.createElement('div');
      btns.className = 'smw-saved-pack-btns';

      const loadPackBtn = host.makeTopBtn(
        'Load',
        `pack-load-${pack.id}`,
        () => {
          state.draftPackId = pack.id;
          state.draftPackName = pack.name;
          state.draftPackSharedLives = pack.sharedLives ?? 3;
          state.draftPackScorePerLife = pack.scorePerLife ?? 1000;
          state.draftPackWorkshopFileId = pack.workshopFileId ?? null;
          state.draftPackStages = pack.stages.map((s) => cloneLevelData(s));
          state.packImportErrMsg = '';
          host.renderLibraryModal();
          host.setSavedToast(`Loaded "${pack.name}" into Draft Pack Builder`, 'ok');
        },
        'smw-btn smw-btn-xs smw-btn-amber',
      );

      const playPackBtn = host.makeTopBtn(
        'Play Pack',
        `pack-play-${pack.id}`,
        () => {
          if (actions.onPlayCoursePack) {
            host.openModal(null);
            actions.onPlayCoursePack(pack);
          }
        },
        'smw-btn smw-btn-xs smw-btn-emerald',
      );

      const copyLinkBtn = host.makeTopBtn(
        'Copy Play Link',
        `pack-copy-link-${pack.id}`,
        () => {
          void buildPackPlayUrl(pack)
            .then(async (url) => {
              await copyModalTextSafe(url);
              host.setSavedToast(`Copied Play URL for "${pack.name}"`, 'ok');
            })
            .catch(() => {
              host.setSavedToast('Could not build Pack Play URL.', 'warn');
            });
        },
        'smw-btn smw-btn-xs smw-btn-cyan',
      );

      const delPackBtn = host.makeTopBtn(
        'Delete',
        `pack-delete-${pack.id}`,
        () => {
          deletePackFromLibrary(pack.id);
          if (state.draftPackId === pack.id) {
            state.draftPackId = null;
          }
          host.renderLibraryModal();
          host.setSavedToast(`Deleted pack "${pack.name}"`, 'default');
        },
        'smw-btn smw-btn-xs smw-btn-danger',
      );

      btns.append(playPackBtn, loadPackBtn, copyLinkBtn, delPackBtn);
      card.append(info, btns);
      savedList.appendChild(card);
    }
    savedSec.appendChild(savedList);
  }

  view.appendChild(savedSec);
  container.appendChild(view);
}
