/**
 * Physics Validator & Course Balance Report modal builder extracted from StudioChrome.
 */
import { escapeHtml } from '../../core/htmlEscape';
import { resolveLevelFluidKind } from '../../themes/registry';
import {
  resolveFluidGapStatsLabel,
  supportsCoinArc,
  type BalanceReportItem,
  type EditorStore,
} from '../state';
import type { StudioHostActions, StudioModalKind } from '../chrome';

export interface ValidatorModalIcons {
  checkCircle: string;
  checkSm: string;
  warnTriangle: string;
  infoCircle: string;
}

export interface ValidatorModalContext {
  store: EditorStore;
  actions: StudioHostActions;
  icons: ValidatorModalIcons;
  createModalShell: (
    title: string,
    testId: string,
    extraClass?: string,
  ) => { dialog: HTMLElement; body: HTMLElement };
  openModal: (which: StudioModalKind) => void;
  setSavedToast: (msg: string, variant?: 'default' | 'ok' | 'warn') => void;
}

export function renderValidatorModal(modalBackdrop: HTMLElement, ctx: ValidatorModalContext): void {
  modalBackdrop.innerHTML = '';
  const { body } = ctx.createModalShell('Physics Validator & Course Balance', 'modal-validator', 'smw-modal-wide');

  const creatorLocked = ctx.store.isCreatorLocked;
  const issues = ctx.store.validation.issues;
  const summaryBar = document.createElement('div');
  summaryBar.className = 'smw-val-summary';
  const disAttr = creatorLocked ? ' disabled aria-disabled="true"' : '';
  summaryBar.innerHTML = `
    <span class="smw-val-score">${escapeHtml(ctx.store.validation.scoreLabel)}</span>
    <div class="smw-val-actions">
      <button type="button" class="smw-btn smw-btn-sm smw-btn-emerald" data-testid="btn-auto-resolve"${disAttr}>Auto-Resolve Volumes</button>
      <button type="button" class="smw-btn smw-btn-sm smw-btn-amber" data-testid="btn-auto-brace-bridges"${disAttr}>Auto-Brace All Bridges</button>
      <button type="button" class="smw-btn smw-btn-sm smw-btn-cyan" data-testid="btn-snap-fish-flames"${disAttr}>Snap Fish &amp; Flames to Gaps</button>
      <button type="button" class="smw-btn smw-btn-sm" data-testid="btn-prune-unused-rails"${disAttr}>Clean Unused Rails</button>
      <button type="button" class="smw-btn smw-btn-sm smw-btn-amber" data-testid="btn-coin-arc-selection"${disAttr}>Coin Arc on Selection</button>
    </div>
  `;

  const fireAssistCue = (didWork: boolean) => {
    if (didWork && ctx.actions.onEntityAudioCue) ctx.actions.onEntityAudioCue('assist');
    else ctx.actions.onUiClick?.();
  };

  summaryBar.querySelector('[data-testid="btn-auto-resolve"]')?.addEventListener('click', () => {
    const n = ctx.store.applyAutoResolve();
    fireAssistCue(n > 0);
    ctx.setSavedToast(n > 0 ? `Auto-resolved ${n} volume issue(s)` : 'Volumes already optimal', 'ok');
  });
  summaryBar.querySelector('[data-testid="btn-auto-brace-bridges"]')?.addEventListener('click', () => {
    const n = ctx.store.autoBraceBridgesWithPiers();
    fireAssistCue(n > 0);
    ctx.setSavedToast(n > 0 ? `Added ${n} support pier(s)/vine(s)` : 'All bridges already braced', 'ok');
  });
  summaryBar.querySelector('[data-testid="btn-snap-fish-flames"]')?.addEventListener('click', () => {
    const n = ctx.store.snapFishAndFlamesToGaps();
    fireAssistCue(n > 0);
    ctx.setSavedToast(n > 0 ? `Snapped ${n} aquatic/geyser entity(s)` : 'All fish & flames already aligned', 'ok');
  });
  summaryBar.querySelector('[data-testid="btn-prune-unused-rails"]')?.addEventListener('click', () => {
    const removed = ctx.store.pruneUnusedRails();
    fireAssistCue(removed > 0);
    ctx.setSavedToast(
      removed > 0 ? `Pruned ${removed} unused rail(s)` : 'No unused rails to clean',
      removed > 0 ? 'ok' : 'default',
    );
  });
  summaryBar.querySelector('[data-testid="btn-coin-arc-selection"]')?.addEventListener('click', () => {
    const hasSupported = ctx.store.selection.some((ref) => supportsCoinArc(ref.kind));
    const added = ctx.store.generateCoinArcForSelection();
    fireAssistCue(added > 0);
    if (added > 0) {
      ctx.setSavedToast(`Added ${added} coin(s) in parabolic arc`, 'ok');
    } else if (hasSupported) {
      ctx.setSavedToast('Coins already present along selection arc', 'default');
    } else {
      ctx.setSavedToast('Select a bridge, terrace, pillar, float, gap, or bouncepad first', 'warn');
    }
  });

  body.appendChild(summaryBar);

  const list = document.createElement('div');
  list.className = 'smw-val-list';

  if (issues.length === 0) {
    const gapWord = resolveFluidGapStatsLabel(resolveLevelFluidKind(ctx.store.level)).toLowerCase();
    const ok = document.createElement('div');
    ok.className = 'smw-empty-state smw-val-ok';
    ok.innerHTML = `<strong class="smw-val-ok-title">${ctx.icons.checkCircle}<span>100% Play-Ready!</span></strong><p>Zero overlaps, zero reachability blockers, and all ${escapeHtml(gapWord)} &amp; rails are valid.</p>`;
    list.appendChild(ok);
  } else {
    issues.forEach((issue, idx) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = `smw-val-item sev-${issue.severity}`;
      row.setAttribute('data-testid', `validator-issue-${idx}`);
      row.innerHTML = `
        <span class="smw-val-badge">${issue.severity.toUpperCase()}</span>
        <span class="smw-val-msg">${escapeHtml(issue.message)}</span>
        <span class="smw-val-src">${issue.source}</span>
      `;
      row.addEventListener('click', () => {
        ctx.actions.onUiClick?.();
        if (issue.ref) {
          ctx.store.setSelection([issue.ref]);
          ctx.actions.onFocusEntity(issue.ref);
        } else if (issue.xPx !== undefined) {
          ctx.actions.onPanToX(issue.xPx);
        }
        ctx.openModal(null);
      });
      list.appendChild(row);
    });
  }

  body.appendChild(list);

  const report: BalanceReportItem[] = ctx.store.computeBalanceReport();
  const okCount = report.filter((r) => r.status === 'ok').length;
  const warnCount = report.filter((r) => r.status === 'warn').length;
  const tipCount = report.filter((r) => r.status === 'tip').length;

  const balSec = document.createElement('div');
  balSec.className = 'smw-balance-section';
  balSec.setAttribute('data-testid', 'balance-report-section');

  const balHdr = document.createElement('div');
  balHdr.className = 'smw-balance-header';
  balHdr.innerHTML = `
    <h3>Course Balance &amp; Pacing Report</h3>
    <div class="smw-balance-counts">
      <span class="smw-bal-pill status-ok">${ctx.icons.checkSm}<span>${okCount} OK</span></span>
      ${warnCount > 0 ? `<span class="smw-bal-pill status-warn">${ctx.icons.warnTriangle}<span>${warnCount} Warn</span></span>` : ''}
      ${tipCount > 0 ? `<span class="smw-bal-pill status-tip">${ctx.icons.infoCircle}<span>${tipCount} Tip</span></span>` : ''}
    </div>
  `;
  balSec.appendChild(balHdr);

  const balList = document.createElement('div');
  balList.className = 'smw-balance-list';
  report.forEach((item, idx) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = `smw-balance-item status-${item.status}`;
    row.setAttribute('data-testid', `balance-item-${idx}`);
    if (item.xPx === undefined) {
      row.classList.add('is-static');
    }
    const icon =
      item.status === 'ok'
        ? ctx.icons.checkCircle
        : item.status === 'warn'
          ? ctx.icons.warnTriangle
          : ctx.icons.infoCircle;
    row.innerHTML = `
      <span class="smw-bal-icon">${icon}</span>
      <span class="smw-bal-cat">${escapeHtml(item.category)}</span>
      <span class="smw-bal-msg">${escapeHtml(item.message)}</span>
      <span class="smw-bal-status">${item.status.toUpperCase()}</span>
    `;
    row.addEventListener('click', () => {
      ctx.actions.onUiClick?.();
      if (item.xPx !== undefined) {
        ctx.actions.onPanToX(item.xPx);
        ctx.openModal(null);
      }
    });
    balList.appendChild(row);
  });
  balSec.appendChild(balList);
  body.appendChild(balSec);
}
