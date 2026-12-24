/**
 * Dismissible Steam-ready Studio Start Hub overlay shown on fresh launch.
 */
import type { StudioHostActions, StudioModalKind } from '../chrome';

export interface StartHubHost {
  actions: StudioHostActions;
  close: () => void;
  openLibraryTab: (tab: 'world1' | 'workshop') => void;
  openModal: (which: StudioModalKind) => void;
}

export function buildStartHubOverlay(host: StartHubHost): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'smw-start-hub hidden';
  wrap.setAttribute('data-testid', 'studio-start-hub');
  wrap.setAttribute('role', 'dialog');
  wrap.setAttribute('aria-label', 'Studio Start Hub');

  const card = document.createElement('div');
  card.className = 'smw-start-hub-card';

  const head = document.createElement('div');
  head.className = 'smw-start-hub-head';
  const titleBox = document.createElement('div');
  const h2 = document.createElement('h2');
  h2.textContent = 'Super Mango Whimsy Studio';
  const sub = document.createElement('p');
  sub.textContent = 'Sculpted 2.5D Diorama Maker · 7 Worlds · 35 Official Stages';
  titleBox.appendChild(h2);
  titleBox.appendChild(sub);

  const dismiss = document.createElement('button');
  dismiss.type = 'button';
  dismiss.className = 'smw-btn smw-btn-icon';
  dismiss.setAttribute('data-testid', 'hub-dismiss');
  dismiss.setAttribute('aria-label', 'Close Start Hub');
  dismiss.textContent = 'X';
  dismiss.addEventListener('click', () => host.close());
  head.appendChild(titleBox);
  head.appendChild(dismiss);

  const grid = document.createElement('div');
  grid.className = 'smw-start-hub-grid';

  const makeTile = (
    title: string,
    desc: string,
    testId: string,
    onClick: () => void,
    primary = false,
  ): HTMLButtonElement => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `smw-hub-tile${primary ? ' is-primary' : ''}`;
    btn.setAttribute('data-testid', testId);
    const st = document.createElement('strong');
    st.textContent = title;
    const sp = document.createElement('span');
    sp.textContent = desc;
    btn.appendChild(st);
    btn.appendChild(sp);
    btn.addEventListener('click', () => {
      host.actions.onUiClick?.();
      host.close();
      onClick();
    });
    return btn;
  };

  grid.appendChild(
    makeTile(
      'Continue Last Stage',
      'Jump straight back into your active sculpted diorama.',
      'hub-continue-last',
      () => {},
      true,
    ),
  );
  grid.appendChild(
    makeTile(
      'New Blank Stage',
      'Start fresh on a clean 4-screen canvas.',
      'hub-new-blank',
      () => host.actions.onNewBlankStage?.(),
    ),
  );
  grid.appendChild(
    makeTile(
      '35 Official Stages',
      'Browse and remix Worlds 1–7 inside Studio.',
      'hub-official-stages',
      () => {
        host.openLibraryTab('world1');
        host.openModal('library');
      },
    ),
  );
  grid.appendChild(
    makeTile(
      'Steam Workshop',
      'Play, upvote, subscribe, or remix community creations.',
      'hub-workshop',
      () => {
        host.openLibraryTab('workshop');
        host.openModal('library');
      },
    ),
  );
  grid.appendChild(
    makeTile(
      'Endless Workshop',
      'Chain shuffled stages with 5 shared lives & streak tracking.',
      'hub-endless-workshop',
      () => host.actions.onStartEndlessWorkshop?.(),
    ),
  );

  card.appendChild(head);
  card.appendChild(grid);
  wrap.appendChild(card);
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) host.close();
  });
  return wrap;
}
