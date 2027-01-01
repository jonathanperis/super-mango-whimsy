/**
 * Quick-Start & Keyboard Shortcuts modal builder extracted from StudioChrome.
 */
import { shouldShowExternalLinks } from '../../platform/bridge';
import type { StudioHostActions, StudioModalKind } from '../chrome';

export interface ShortcutsModalContext {
  sparklesIcon: string;
  aboutLink: HTMLAnchorElement;
  actions: StudioHostActions;
  makeTopBtn: (label: string, testId: string, onClick: () => void, cls?: string) => HTMLButtonElement;
  createModalShell: (
    title: string,
    testId: string,
    extraClass?: string,
  ) => { dialog: HTMLElement; body: HTMLElement };
  openModal: (which: StudioModalKind) => void;
  openLibraryTab: (tab: 'world1') => void;
  runQuickGenerate6: () => void;
  restoreOnboarding: () => void;
  setSavedToast: (msg: string, variant?: 'default' | 'ok' | 'warn') => void;
}

export function renderShortcutsModal(modalBackdrop: HTMLElement, ctx: ShortcutsModalContext): void {
  modalBackdrop.innerHTML = '';
  const { body } = ctx.createModalShell(
    'Studio Quick-Start & Keyboard Shortcuts',
    'modal-shortcuts',
    'smw-modal-wide',
  );

  const welcomeCard = document.createElement('div');
  welcomeCard.className = 'smw-welcome-card';
  welcomeCard.setAttribute('data-testid', 'shortcuts-welcome-card');
  welcomeCard.innerHTML = `
    <div class="smw-welcome-head">
      <span class="smw-welcome-title">${ctx.sparklesIcon}<strong>Studio Pro Quick-Start</strong></span>
      <span class="smw-badge">Studio Pro</span>
    </div>
    <p class="smw-welcome-desc">Compose multi-act courses in Prefabs, search live entities in Outline or Ctrl+K, and package 1-20 stages in Library -&gt; Course Packs.</p>
  `;
  const welcomeBtns = document.createElement('div');
  welcomeBtns.className = 'smw-welcome-actions';

  const genBtn = ctx.makeTopBtn(
    'Generate 6-Screen',
    'help-generate-6',
    () => {
      ctx.openModal(null);
      ctx.runQuickGenerate6();
    },
    'smw-btn smw-btn-xs smw-btn-amber',
  );
  const remixBtn = ctx.makeTopBtn(
    'Worlds 1–7 (35)',
    'help-remix-1-5',
    () => {
      ctx.openLibraryTab('world1');
      ctx.openModal('library');
    },
    'smw-btn smw-btn-xs smw-btn-cyan',
  );
  const playBtn = ctx.makeTopBtn(
    'Playtest Now',
    'help-playtest',
    () => {
      ctx.openModal(null);
      ctx.actions.onStartPlaytest();
    },
    'smw-btn smw-btn-xs smw-btn-emerald',
  );
  const restoreBtn = ctx.makeTopBtn(
    'Show Top Banner',
    'btn-restore-onboard',
    () => {
      ctx.restoreOnboarding();
      ctx.setSavedToast('Quick-Start banner restored', 'ok');
    },
    'smw-btn smw-btn-xs',
  );
  welcomeBtns.append(genBtn, remixBtn, playBtn);
  welcomeCard.appendChild(welcomeBtns);
  body.appendChild(welcomeCard);

  const grid = document.createElement('div');
  grid.className = 'smw-shortcuts-grid';
  grid.innerHTML = `
    <div class="smw-sc-group">
      <h3>Editing & Selection</h3>
      <div class="smw-sc-row"><kbd>Ctrl / Cmd + Z</kbd><span>Undo</span></div>
      <div class="smw-sc-row"><kbd>Ctrl / Cmd + Shift + Z</kbd><span>Redo</span></div>
      <div class="smw-sc-row"><kbd>Ctrl / Cmd + C / V</kbd><span>Copy / Paste at Cursor</span></div>
      <div class="smw-sc-row"><kbd>Ctrl / Cmd + D</kbd><span>Duplicate Selection</span></div>
      <div class="smw-sc-row"><kbd>Del / Backspace</kbd><span>Delete Selection</span></div>
      <div class="smw-sc-row"><kbd>Arrow Keys</kbd><span>Nudge Selection (Shift = 16px)</span></div>
      <div class="smw-sc-row"><kbd>Shift + Drag</kbd><span>Multi-select / Axis-lock move</span></div>
      <div class="smw-sc-row"><kbd>I</kbd><span>Eyedropper Sample Brush</span></div>
    </div>

    <div class="smw-sc-group">
      <h3>Tools & Navigation</h3>
      <div class="smw-sc-row"><kbd>1 .. 8</kbd><span>Switch Studio Tool (8 = Play Cursor)</span></div>
      <div class="smw-sc-row"><kbd>Shift + 1..5</kbd><span>Save Camera Bookmark #1..5</span></div>
      <div class="smw-sc-row"><kbd>Alt + 1..5</kbd><span>Jump to Camera Bookmark #1..5</span></div>
      <div class="smw-sc-row"><kbd>Space + Drag / Middle</kbd><span>Pan 2D Blueprint</span></div>
      <div class="smw-sc-row"><kbd>Mouse Wheel</kbd><span>Zoom 2D Blueprint at Cursor</span></div>
      <div class="smw-sc-row"><kbd>F</kbd><span>Fit Whole Course in 2D</span></div>
      <div class="smw-sc-row"><kbd>G</kbd><span>Cycle Snap Grid (48 / 16 / 8 / Free)</span></div>
      <div class="smw-sc-row"><kbd>M</kbd><span>Toggle Studio Audio Mute</span></div>
      <div class="smw-sc-row"><kbd>Shift + M</kbd><span>Toggle 2D Live Motion Sim</span></div>
      <div class="smw-sc-row"><kbd>P / F5</kbd><span>Start / Stop Playtest</span></div>
      <div class="smw-sc-row"><kbd>F3 / F11</kbd><span>Physics Debug / Fullscreen Play</span></div>
      <div class="smw-sc-row"><kbd>Ctrl / Cmd + K</kbd><span>Open Command & Entity Palette</span></div>
      <div class="smw-sc-row"><kbd>Ctrl / Cmd + S</kbd><span>Save Stage to Library</span></div>
      <div class="smw-sc-row"><kbd>Esc</kbd><span>Stop Playtest / Close Modal or Popover</span></div>
    </div>
  `;
  body.appendChild(grid);

  const footer = document.createElement('div');
  footer.className = 'smw-sc-footer';
  footer.style.cssText =
    'display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 14px;padding:12px 0 2px;';
  if (shouldShowExternalLinks()) {
    footer.append(ctx.aboutLink, restoreBtn);
  } else {
    footer.append(restoreBtn);
  }
  body.appendChild(footer);
}
