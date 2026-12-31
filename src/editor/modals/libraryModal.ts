/**
 * Course Library & Templates modal (Saved Stages, Course Packs, Workshop, Starters, Worlds 1–7).
 */
import {
  deleteStageFromLibrary,
  duplicateStageInLibrary,
  listSavedStages,
  toggleStarStage,
  type SavedStageEntry,
} from '../../level/codec';
import { getCreatorKeyForSeal } from '../../level/creatorAuth';
import type { LevelData, LightingPreset } from '../../level/types';
import { ALL_CAMPAIGN_STAGES } from '../../level/worlds';
import { LIGHTING_MOOD_META, STARTER_TEMPLATES, listWorld1Templates } from '../catalog';
import { escapeModalHtml, type StudioModalHost } from './modalShared';
import { renderWorkshopTab } from './workshopModal';

export function renderLibraryModal(host: StudioModalHost): void {
  const { store, actions, state, modalBackdrop } = host;
  const prevBodyScroll =
    modalBackdrop.querySelector<HTMLElement>('.smw-modal-body')?.scrollTop ?? 0;
  modalBackdrop.innerHTML = '';
  const { body } = host.createModalShell('Course Library & Templates', 'modal-library', 'smw-modal-wide');

  const tabsBar = document.createElement('div');
  tabsBar.className = 'smw-modal-tabs';
  for (const t of [
    { id: 'saved' as const, label: 'Saved Stages' },
    { id: 'packs' as const, label: 'Course Packs' },
    { id: 'workshop' as const, label: 'Workshop' },
    { id: 'starters' as const, label: 'Starter Templates' },
    { id: 'world1' as const, label: 'Worlds 1–7 (35)' },
  ]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `smw-tab-btn${state.libraryTab === t.id ? ' active' : ''}`;
    b.textContent = t.label;
    b.setAttribute('data-testid', `lib-tab-${t.id}`);
    b.addEventListener('click', () => {
      actions.onUiClick?.();
      state.libraryTab = t.id;
      host.renderLibraryModal();
    });
    tabsBar.appendChild(b);
  }

  const saveNowBtn = document.createElement('button');
  saveNowBtn.type = 'button';
  saveNowBtn.className = 'smw-btn smw-btn-sm smw-btn-amber';
  saveNowBtn.textContent = '+ Save Current Stage';
  if (store.isCreatorLocked) {
    saveNowBtn.disabled = true;
    saveNowBtn.setAttribute('aria-disabled', 'true');
  }
  saveNowBtn.addEventListener('click', async () => {
    actions.onUiClick?.();
    if (store.isCreatorLocked) return;
    saveNowBtn.disabled = true;
    try {
      await actions.onSaveToLibrary();
      state.libraryTab = 'saved';
      if (!host.isDisposed() && host.getActiveModal() === 'library') {
        host.renderLibraryModal();
      }
    } catch {
      host.setSavedToast('Could not save stage to Library.', 'warn');
      if (saveNowBtn.isConnected) saveNowBtn.disabled = false;
    }
  });
  tabsBar.appendChild(saveNowBtn);
  body.appendChild(tabsBar);

  if (state.libraryTab === 'packs') {
    const loading = document.createElement('div');
    loading.className = 'smw-empty-state';
    loading.textContent = 'Loading Course Packs…';
    body.appendChild(loading);
    void import('./packsModal').then(({ renderCoursePacksTab }) => {
      if (host.isDisposed() || host.getActiveModal() !== 'library' || state.libraryTab !== 'packs') return;
      loading.remove();
      renderCoursePacksTab(host, body);
      body.scrollTop = prevBodyScroll;
    });
    return;
  }
  if (state.libraryTab === 'workshop') {
    void renderWorkshopTab(host, body);
    body.scrollTop = prevBodyScroll;
    return;
  }

  const grid = document.createElement('div');
  grid.className = 'smw-library-grid';

  if (state.libraryTab === 'saved') {
    const entries = listSavedStages();
    if (entries.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'smw-empty-state';
      empty.innerHTML = `<p>No saved stages in local library yet.</p><p>Click <strong>Save</strong> in the top bar or <strong>+ Save Current Stage</strong> to archive this diorama with a thumbnail.</p>`;
      grid.appendChild(empty);
    } else {
      for (const entry of entries) {
        grid.appendChild(buildSavedStageCard(host, entry));
      }
    }
  } else if (state.libraryTab === 'starters') {
    for (const tpl of STARTER_TEMPLATES) {
      grid.appendChild(
        buildTemplateCard(
          host,
          tpl.id,
          tpl.name,
          tpl.level.phaseCode ?? 'C',
          tpl.lighting,
          tpl.tagline,
          tpl.level,
        ),
      );
    }
  } else {
    const filterBar = document.createElement('div');
    filterBar.className = 'smw-workshop-sorts';
    filterBar.style.marginBottom = '10px';
    for (const w of [0, 1, 2, 3, 4, 5, 6, 7]) {
      const fb = document.createElement('button');
      fb.type = 'button';
      fb.className = `smw-btn smw-btn-xs${state.libraryWorldFilter === w ? ' smw-btn-amber' : ''}`;
      fb.textContent = w === 0 ? 'All (35)' : `W${w}`;
      fb.setAttribute('data-testid', `lib-world-filter-${w}`);
      fb.addEventListener('click', () => {
        actions.onUiClick?.();
        state.libraryWorldFilter = w;
        host.renderLibraryModal();
      });
      filterBar.appendChild(fb);
    }
    body.appendChild(filterBar);

    const sourceList =
      state.libraryWorldFilter === 1
        ? listWorld1Templates()
        : state.libraryWorldFilter === 0
          ? ALL_CAMPAIGN_STAGES
          : ALL_CAMPAIGN_STAGES.filter((st) => (st.world ?? 1) === state.libraryWorldFilter);
    for (const phase of sourceList) {
      grid.appendChild(
        buildTemplateCard(
          host,
          phase.phaseCode ?? phase.id,
          phase.name,
          phase.phaseCode ?? '?-?',
          phase.defaultLighting ?? 'sunny',
          phase.description,
          phase,
        ),
      );
    }
  }

  body.appendChild(grid);
}

function buildSavedStageCard(host: StudioModalHost, entry: SavedStageEntry): HTMLElement {
  const { actions, icons } = host;
  const card = document.createElement('div');
  card.className = 'smw-stage-card';
  card.setAttribute('data-testid', `saved-stage-${entry.id}`);
  const mood = LIGHTING_MOOD_META[entry.level.defaultLighting ?? 'sunny'] ?? LIGHTING_MOOD_META.sunny;

  const thumb = document.createElement('div');
  thumb.className = 'smw-stage-thumb';
  if (entry.thumbnailDataUrl) {
    const img = document.createElement('img');
    img.src = entry.thumbnailDataUrl;
    img.alt = entry.level.name;
    thumb.appendChild(img);
  } else {
    thumb.style.background = mood.gradientCss;
    thumb.innerHTML = `<span class="smw-thumb-fallback">${escapeModalHtml(entry.level.phaseCode || mood.shortLabel)}</span>`;
  }

  if (entry.creatorVerified) {
    const badge = document.createElement('span');
    badge.className = 'smw-verified-pill';
    badge.innerHTML = `${icons.checkSm}<span>Creator Verified</span>`;
    thumb.appendChild(badge);
  }

  const hasCreatorKey = Boolean(entry.level.creatorSeal && getCreatorKeyForSeal(entry.level.creatorSeal));
  const isForeignSealed = Boolean(entry.level.creatorSeal && !hasCreatorKey);
  if (hasCreatorKey) {
    const creatorBadge = document.createElement('span');
    creatorBadge.className = 'smw-creator-pill';
    creatorBadge.setAttribute('data-testid', `badge-creator-${entry.id}`);
    creatorBadge.innerHTML = `${icons.ctxUnlock}<span>Creator</span>`;
    thumb.appendChild(creatorBadge);
  } else if (isForeignSealed) {
    const lockBadge = document.createElement('span');
    lockBadge.className = 'smw-creator-pill is-locked';
    lockBadge.setAttribute('data-testid', `badge-locked-${entry.id}`);
    lockBadge.innerHTML = `${icons.ctxLock}<span>Play Only</span>`;
    thumb.appendChild(lockBadge);
  }

  const starBtn = document.createElement('button');
  starBtn.type = 'button';
  starBtn.className = `smw-card-star-btn${entry.starred ? ' active' : ''}`;
  starBtn.title = 'Star Favorite';
  starBtn.setAttribute('aria-label', entry.starred ? 'Unstar Favorite' : 'Star Favorite');
  starBtn.innerHTML = entry.starred ? icons.starFilled : icons.starOutline;
  starBtn.addEventListener('click', () => {
    actions.onUiClick?.();
    toggleStarStage(entry.id);
    host.renderLibraryModal();
  });
  thumb.appendChild(starBtn);

  const creatorMeta = entry.level.creatorName?.trim()
    ? ` · by ${escapeModalHtml(entry.level.creatorName.trim())}`
    : '';
  const info = document.createElement('div');
  info.className = 'smw-stage-info';
  info.innerHTML = `
    <div class="smw-stage-title">${escapeModalHtml(entry.level.name)}</div>
    <div class="smw-stage-meta">${escapeModalHtml(entry.level.phaseCode || 'Custom')} · ${entry.level.screen_count} screens · ${mood.shortLabel}${creatorMeta}</div>
  `;

  const cardActions = document.createElement('div');
  cardActions.className = 'smw-stage-actions';

  const loadBtn = host.makeTopBtn('Load', `lib-load-${entry.id}`, () => {
    actions.onLoadFromLibrary(entry.id);
    host.openModal(null);
  }, 'smw-btn smw-btn-xs smw-btn-amber');

  const dupBtn = host.makeTopBtn('Duplicate', `lib-dup-${entry.id}`, () => {
    duplicateStageInLibrary(entry.id);
    host.renderLibraryModal();
  }, 'smw-btn smw-btn-xs');

  const delBtn = host.makeTopBtn('Delete', `lib-del-${entry.id}`, () => {
    deleteStageFromLibrary(entry.id);
    host.renderLibraryModal();
  }, 'smw-btn smw-btn-xs smw-btn-danger');

  cardActions.append(loadBtn, dupBtn, delBtn);
  card.append(thumb, info, cardActions);
  return card;
}

function buildTemplateCard(
  host: StudioModalHost,
  key: string,
  name: string,
  phaseCode: string,
  lighting: LightingPreset,
  tagline: string,
  level: LevelData,
): HTMLElement {
  const mood = LIGHTING_MOOD_META[lighting] ?? LIGHTING_MOOD_META.sunny;
  const card = document.createElement('div');
  card.className = 'smw-stage-card';
  card.setAttribute('data-testid', `template-card-${key}`);

  const thumb = document.createElement('div');
  thumb.className = 'smw-stage-thumb';
  thumb.style.background = mood.gradientCss;
  thumb.innerHTML = `<span class="smw-thumb-fallback">${escapeModalHtml(phaseCode)} · ${mood.shortLabel}</span>`;

  const info = document.createElement('div');
  info.className = 'smw-stage-info';
  info.innerHTML = `
    <div class="smw-stage-title">${escapeModalHtml(name)}</div>
    <div class="smw-stage-meta">${level.screen_count} screens · Par ${level.par_time}s · ${level.coins.length} coins</div>
    <p class="smw-stage-desc">${escapeModalHtml(tagline)}</p>
  `;

  const cardActions = document.createElement('div');
  cardActions.className = 'smw-stage-actions';
  const loadBtn = host.makeTopBtn('Load & Remix', `tpl-load-${key}`, () => {
    host.actions.onLoadFromLibrary(key);
    host.openModal(null);
  }, 'smw-btn smw-btn-xs smw-btn-cyan');

  cardActions.appendChild(loadBtn);
  card.append(thumb, info, cardActions);
  return card;
}
