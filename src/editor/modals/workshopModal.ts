/**
 * Steam Workshop browser tab inside the Studio Library modal.
 */
import {
  getPlatformBridge,
  type SteamWorkshopItemSummary,
  type SteamWorkshopSort,
} from '../../platform/bridge';
import { STUDIO_BIOME_LIST } from '../../themes/registry';
import { escapeModalHtml, type StudioModalHost } from './modalShared';

let workshopQuerySeq = 0;

export async function renderWorkshopTab(host: StudioModalHost, container: HTMLElement): Promise<void> {
  const querySeq = ++workshopQuerySeq;
  const { actions, state } = host;
  const bridge = getPlatformBridge();
  const view = document.createElement('div');
  view.className = 'smw-workshop-view';
  view.setAttribute('data-testid', 'workshop-browser-panel');

  if (!bridge.isDesktop) {
    const info = document.createElement('div');
    info.className = 'smw-empty-state';
    info.innerHTML = `<p><strong>Steam Workshop Browser</strong></p><p>Browse, subscribe, upvote, play, and remix community stages directly inside the <strong>Super Mango Whimsy Studio</strong> desktop Steam Edition.</p><p>In the browser, share or import any stage using <code>smw1z.</code> or <code>smwp1z.</code> codes from the Share modal.</p>`;
    view.appendChild(info);
    container.appendChild(view);
    return;
  }

  const toolbar = document.createElement('div');
  toolbar.className = 'smw-workshop-toolbar';

  const sortBar = document.createElement('div');
  sortBar.className = 'smw-workshop-sorts';
  const sorts: Array<{ id: SteamWorkshopSort; label: string }> = [
    { id: 'trending', label: 'Trending' },
    { id: 'top_rated', label: 'Top Rated' },
    { id: 'recent', label: 'New' },
    { id: 'subscribed', label: 'Subscribed' },
    { id: 'published', label: 'My Published' },
  ];
  for (const s of sorts) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `smw-btn smw-btn-xs${state.workshopSort === s.id ? ' smw-btn-amber' : ''}`;
    b.textContent = s.label;
    b.setAttribute('data-testid', `ws-sort-${s.id}`);
    b.addEventListener('click', () => {
      actions.onUiClick?.();
      state.workshopSort = s.id;
      state.workshopPage = 1;
      host.renderLibraryModal();
    });
    sortBar.appendChild(b);
  }

  const biomeSel = document.createElement('select');
  biomeSel.className = 'smw-select smw-select-xs';
  biomeSel.setAttribute('data-testid', 'ws-biome-filter');
  const allOpt = document.createElement('option');
  allOpt.value = 'all';
  allOpt.textContent = 'All Biomes';
  biomeSel.appendChild(allOpt);
  for (const b of STUDIO_BIOME_LIST) {
    const opt = document.createElement('option');
    opt.value = b.id;
    opt.textContent = b.label;
    biomeSel.appendChild(opt);
  }
  biomeSel.value = state.workshopBiome;
  biomeSel.addEventListener('change', () => {
    state.workshopBiome = biomeSel.value;
    state.workshopPage = 1;
    host.renderLibraryModal();
  });

  const kindSel = document.createElement('select');
  kindSel.className = 'smw-select smw-select-xs';
  kindSel.setAttribute('data-testid', 'ws-kind-filter');
  for (const k of [
    { id: 'all', label: 'All Types' },
    { id: 'stage', label: 'Stages' },
    { id: 'course-pack', label: 'Course Packs' },
  ]) {
    const opt = document.createElement('option');
    opt.value = k.id;
    opt.textContent = k.label;
    kindSel.appendChild(opt);
  }
  kindSel.value = state.workshopKind;
  kindSel.addEventListener('change', () => {
    state.workshopKind = kindSel.value === 'stage' || kindSel.value === 'course-pack' ? kindSel.value : 'all';
    state.workshopPage = 1;
    host.renderLibraryModal();
  });

  const diffSel = document.createElement('select');
  diffSel.className = 'smw-select smw-select-xs';
  diffSel.setAttribute('data-testid', 'ws-difficulty-filter');
  for (const d of [
    { id: 'all', label: 'All Diff' },
    { id: '1', label: 'Diff 1' },
    { id: '2', label: 'Diff 2' },
    { id: '3', label: 'Diff 3' },
    { id: '4', label: 'Diff 4' },
    { id: '5', label: 'Diff 5' },
  ]) {
    const opt = document.createElement('option');
    opt.value = d.id;
    opt.textContent = d.label;
    diffSel.appendChild(opt);
  }
  diffSel.value = state.workshopDifficulty;
  diffSel.addEventListener('change', () => {
    state.workshopDifficulty = diffSel.value;
    state.workshopPage = 1;
    host.renderLibraryModal();
  });

  const searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.className = 'smw-input smw-input-xs';
  searchInput.placeholder = 'Search Workshop...';
  searchInput.value = state.workshopSearch;
  searchInput.setAttribute('data-testid', 'ws-search-input');
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      state.workshopSearch = searchInput.value;
      state.workshopPage = 1;
      host.renderLibraryModal();
    }
  });

  const refreshBtn = document.createElement('button');
  refreshBtn.type = 'button';
  refreshBtn.className = 'smw-btn smw-btn-xs';
  refreshBtn.textContent = 'Refresh';
  refreshBtn.setAttribute('data-testid', 'ws-refresh');
  refreshBtn.addEventListener('click', () => {
    state.workshopSearch = searchInput.value;
    state.workshopPage = 1;
    host.renderLibraryModal();
  });

  const openSteamBtn = document.createElement('button');
  openSteamBtn.type = 'button';
  openSteamBtn.className = 'smw-btn smw-btn-xs smw-btn-cyan';
  openSteamBtn.textContent = 'Open on Steam';
  openSteamBtn.setAttribute('data-testid', 'ws-open-steam');
  openSteamBtn.addEventListener('click', () => {
    actions.onOpenSteamOverlay?.('workshop');
  });

  const cloudBadge = document.createElement('span');
  cloudBadge.className = 'smw-workshop-cloud';
  cloudBadge.setAttribute('data-testid', 'ws-cloud-badge');
  cloudBadge.textContent = 'Cloud: ...';

  toolbar.append(sortBar, biomeSel, kindSel, diffSel, searchInput, refreshBtn, openSteamBtn, cloudBadge);
  view.appendChild(toolbar);

  const grid = document.createElement('div');
  grid.className = 'smw-library-grid';
  grid.innerHTML = '<div class="smw-empty-state"><p>Loading Workshop items...</p></div>';
  view.appendChild(grid);
  const loadMoreWrap = document.createElement('div');
  loadMoreWrap.className = 'smw-workshop-more';
  view.appendChild(loadMoreWrap);
  container.appendChild(view);

  void bridge.getCloudStatus().then((st) => {
    if (!cloudBadge.isConnected || !st) return;
    const kb = (st.totalBytes / 1024).toFixed(1);
    cloudBadge.textContent = st.enabledForApp ? `Steam Cloud: ${kb} KB` : `Local Mirror: ${kb} KB`;
  });

  const pageSize = 12;
  const renderCards = (items: SteamWorkshopItemSummary[]) => {
    grid.innerHTML = '';
    if (items.length === 0) {
      grid.innerHTML = `<div class="smw-empty-state"><p>No Workshop items match this filter yet.</p><p>Clear your stage in Playtest and publish it from the <strong>Share</strong> modal!</p></div>`;
      return;
    }
    for (const item of items) {
      const card = document.createElement('div');
      card.className = 'smw-stage-card';
      card.setAttribute('data-testid', `workshop-card-${item.publishedFileId}`);

      const thumb = document.createElement('div');
      thumb.className = 'smw-stage-thumb';
      const safePreviewUrl =
        item.previewUrl &&
        (item.previewUrl.startsWith('https://') ||
          item.previewUrl.startsWith('http://') ||
          item.previewUrl.startsWith('./') ||
          item.previewUrl.startsWith('../') ||
          item.previewUrl.startsWith('/'))
          ? item.previewUrl
          : '';
      if (safePreviewUrl) {
        const img = document.createElement('img');
        img.src = safePreviewUrl;
        img.alt = item.title;
        thumb.appendChild(img);
      } else {
        thumb.innerHTML = `<span class="smw-thumb-fallback">Workshop</span>`;
      }

      const info = document.createElement('div');
      info.className = 'smw-stage-info';
      const tagsHtml = (item.tags || [])
        .slice(0, 4)
        .map((t) => `<span class="smw-pack-mini-chip">${escapeModalHtml(t)}</span>`)
        .join('');
      info.innerHTML = `
        <div class="smw-stage-title">${escapeModalHtml(item.title)}</div>
        <div class="smw-stage-meta">by ${escapeModalHtml(item.authorName)} · ${item.votesUp ?? 0} upvotes</div>
        <p class="smw-stage-desc">${escapeModalHtml(item.description || '')}</p>
        <div class="smw-workshop-tags">${tagsHtml}</div>
      `;

      const cardActions = document.createElement('div');
      cardActions.className = 'smw-stage-actions';

      const playBtn = host.makeTopBtn('Play Now', `ws-play-${item.publishedFileId}`, () => {
        void actions.onLoadWorkshopItem?.(item, 'play');
        host.openModal(null);
      }, 'smw-btn smw-btn-xs smw-btn-emerald');

      const subBtn = host.makeTopBtn(
        item.subscribed ? 'Unsubscribe' : 'Subscribe',
        `ws-sub-${item.publishedFileId}`,
        () => {
          subBtn.disabled = true;
          const op = item.subscribed
            ? bridge.unsubscribeWorkshopItem(item.publishedFileId)
            : bridge.subscribeWorkshopItem(item.publishedFileId);
          void op
            .then(() => {
              if (!host.isDisposed() && host.getActiveModal() === 'library' && state.libraryTab === 'workshop') {
                host.renderLibraryModal();
              }
            })
            .catch(() => {
              subBtn.disabled = false;
              host.setSavedToast('Workshop subscription update failed.', 'warn');
            });
        },
        'smw-btn smw-btn-xs',
      );

      const voteBtn = host.makeTopBtn('Upvote', `ws-vote-${item.publishedFileId}`, () => {
        voteBtn.disabled = true;
        void bridge
          .voteWorkshopItem(item.publishedFileId, true)
          .then(() => {
            if (!host.isDisposed() && host.getActiveModal() === 'library' && state.libraryTab === 'workshop') {
              host.renderLibraryModal();
            }
          })
          .catch(() => {
            voteBtn.disabled = false;
            host.setSavedToast('Workshop vote failed.', 'warn');
          });
      }, 'smw-btn smw-btn-xs smw-btn-amber');

      const remixBtn = host.makeTopBtn('Remix', `ws-remix-${item.publishedFileId}`, () => {
        void actions.onLoadWorkshopItem?.(item, 'remix');
        host.openModal(null);
      }, 'smw-btn smw-btn-xs smw-btn-cyan');

      cardActions.append(playBtn, subBtn, voteBtn, remixBtn);
      card.append(thumb, info, cardActions);
      grid.appendChild(card);
    }
  };

  const syncLoadMore = () => {
    loadMoreWrap.innerHTML = '';
    if (!state.workshopHasMore) return;
    const moreBtn = document.createElement('button');
    moreBtn.type = 'button';
    moreBtn.className = 'smw-btn smw-btn-xs smw-btn-amber';
    moreBtn.textContent = 'Load More';
    moreBtn.setAttribute('data-testid', 'ws-load-more');
    moreBtn.addEventListener('click', async () => {
      moreBtn.disabled = true;
      const nextPage = state.workshopPage + 1;
      try {
        const nextPageItems = await bridge.queryWorkshopItems({
          sort: state.workshopSort,
          biome: state.workshopBiome,
          kind: state.workshopKind,
          difficulty: state.workshopDifficulty === 'all' ? 'all' : Number(state.workshopDifficulty),
          search: state.workshopSearch,
          page: nextPage,
          pageSize,
        });
        if (
          querySeq !== workshopQuerySeq ||
          !grid.isConnected ||
          host.isDisposed() ||
          host.getActiveModal() !== 'library' ||
          state.libraryTab !== 'workshop'
        ) {
          return;
        }
        state.workshopPage = nextPage;
        const seen = new Set(state.workshopItems.map((it) => it.publishedFileId));
        for (const it of nextPageItems) {
          if (!seen.has(it.publishedFileId)) state.workshopItems.push(it);
        }
        state.workshopHasMore = nextPageItems.length >= pageSize;
        renderCards(state.workshopItems);
        syncLoadMore();
      } catch {
        if (moreBtn.isConnected) moreBtn.disabled = false;
        host.setSavedToast('Failed to load more Workshop items.', 'warn');
      }
    });
    loadMoreWrap.appendChild(moreBtn);
  };

  let firstPage: SteamWorkshopItemSummary[];
  try {
    firstPage = await bridge.queryWorkshopItems({
      sort: state.workshopSort,
      biome: state.workshopBiome,
      kind: state.workshopKind,
      difficulty: state.workshopDifficulty === 'all' ? 'all' : Number(state.workshopDifficulty),
      search: state.workshopSearch,
      page: 1,
      pageSize,
    });
  } catch {
    if (querySeq === workshopQuerySeq && grid.isConnected) {
      grid.innerHTML = `<div class="smw-empty-state"><p>Could not reach Steam Workshop right now.</p><p>Click <strong>Refresh</strong> to try again.</p></div>`;
    }
    return;
  }
  if (
    querySeq !== workshopQuerySeq ||
    !grid.isConnected ||
    host.isDisposed() ||
    host.getActiveModal() !== 'library' ||
    state.libraryTab !== 'workshop'
  ) {
    return;
  }
  state.workshopPage = 1;
  state.workshopItems = firstPage;
  state.workshopHasMore = firstPage.length >= pageSize;
  renderCards(state.workshopItems);
  syncLoadMore();
}
