/**
 * Share, QR Code, Export/Import & Steam Workshop publish modal for Studio.
 */
import { encodeLevelShareCodeSync } from '../../level/codec';
import { getPlatformBridge } from '../../platform/bridge';
import { renderQrSvg } from '../qr';
import { copyModalTextSafe, escapeModalHtml, type StudioModalHost } from './modalShared';

let shareModalSeq = 0;

export async function renderShareModal(host: StudioModalHost): Promise<void> {
  const modalSeq = ++shareModalSeq;
  const { store, actions, state, icons, modalBackdrop } = host;
  modalBackdrop.innerHTML = '';
  const { body } = host.createModalShell('Share, QR Code & Export / Import', 'modal-share', 'smw-modal-wide');

  const isLocked = store.isCreatorLocked;
  const syncFallbackCode = encodeLevelShareCodeSync(store.level);

  const privateSectionHtml = isLocked
    ? ''
    : `
        <div class="smw-private-creator-card" data-testid="private-creator-access">
          <div class="smw-private-creator-head">
            ${icons.keySm}
            <span>Private Creator Access (Keep Secret — Only for You)</span>
          </div>
          <div class="smw-field-row">
            <label class="smw-field-label">Continue Editing Link (/editor/?level=...#editKey=...)</label>
            <div class="smw-copy-row">
              <input type="text" readonly class="smw-input smw-mono" data-testid="share-editor-url" value="Generating creator link..." />
              <button type="button" class="smw-btn smw-btn-sm smw-btn-amber" data-testid="btn-copy-editor-link">Copy</button>
            </div>
          </div>
          <div class="smw-field-row">
            <label class="smw-field-label">Creator Edit Key (smwk_...)</label>
            <div class="smw-copy-row">
              <input type="text" readonly class="smw-input smw-mono" data-testid="share-creator-key" value="Generating key..." />
              <button type="button" class="smw-btn smw-btn-sm smw-btn-amber" data-testid="btn-copy-creator-key">Copy</button>
            </div>
          </div>
          <div class="smw-private-hint">
            Anyone with the Play Link can play. Keep this Private Link/Key secret to continue editing across devices.
          </div>
        </div>
      `;

  const ownerExportHtml = isLocked
    ? `
        <div class="smw-share-locked-note" data-testid="share-locked-notice">
          ${icons.ctxLock}
          <span>Source code, JSON/TypeScript exports, and private edit keys are hidden because this phase is Creator-Protected.</span>
        </div>
        <div class="smw-share-export-row">
          <label class="smw-btn smw-btn-sm smw-upload-label" data-testid="btn-upload-json">
            Upload .json
            <input type="file" accept=".json,.smwlevel,.smwpack,application/json" hidden data-testid="input-upload-json" />
          </label>
        </div>
      `
    : `
        <div class="smw-field-row">
          <label class="smw-field-label">Compact Share Code (smw1z / smw1)</label>
          <div class="smw-copy-row">
            <textarea readonly rows="3" class="smw-textarea smw-mono" data-testid="share-code-output">${escapeModalHtml(syncFallbackCode)}</textarea>
            <button type="button" class="smw-btn smw-btn-sm smw-btn-amber" data-testid="btn-copy-share-code">Copy</button>
          </div>
        </div>

        <div class="smw-share-export-row">
          <button type="button" class="smw-btn smw-btn-sm" data-testid="btn-download-json">Download .json</button>
          <label class="smw-btn smw-btn-sm smw-upload-label" data-testid="btn-upload-json">
            Upload .json
            <input type="file" accept=".json,.smwlevel,.smwpack,application/json" hidden data-testid="input-upload-json" />
          </label>
          <button type="button" class="smw-btn smw-btn-sm" data-testid="btn-copy-typescript">Copy TypeScript</button>
          ${
            actions.onExportShareCardPng
              ? `<div class="smw-share-card-group">
                   <button type="button" class="smw-btn smw-btn-sm smw-btn-amber" data-testid="btn-export-share-card">Share Card PNG</button>
                   <label class="smw-share-3d-toggle">
                     <input type="checkbox" data-testid="toggle-share-3d-shot" />
                     <span>Use 3D Diorama Shot</span>
                   </label>
                 </div>`
              : ''
          }
        </div>
      `;

  const bridge = getPlatformBridge();
  const clearCheck = actions.getClearCheckStatus?.() ?? null;
  const isVerified = clearCheck ? clearCheck.isVerified : (actions.isCurrentStageVerified?.() ?? false);
  const existingWsId = actions.getActiveWorkshopFileId?.() ?? null;
  const clearCheckCardHtml = clearCheck
    ? `
        <div class="smw-clearcheck-card" data-testid="clearcheck-card">
          <div class="smw-workshop-publish-head">
            <span>Clear-Check Seal</span>
            <span class="smw-badge ${clearCheck.isVerified ? 'is-verified' : 'is-pending'}" data-testid="clearcheck-badge">${
              clearCheck.isVerified
                ? `Verified Seal (${clearCheck.clearedCount}/${clearCheck.totalCount})`
                : `Clear-Check ${clearCheck.clearedCount}/${clearCheck.totalCount}`
            }</span>
          </div>
          <div class="smw-clearcheck-segs" data-testid="clearcheck-segments">
            ${clearCheck.segments
              .map((seg) => {
                const label = seg.kind === 'start' ? 'Start' : `CP #${(seg.checkpointIndex ?? 0) + 1}`;
                const timeTag = seg.bestTimeSec !== undefined ? ` ${seg.bestTimeSec.toFixed(1)}s` : '';
                return `<button type="button" class="smw-btn smw-btn-xs smw-cc-seg ${seg.cleared ? 'is-cleared' : ''}" data-testid="cc-seg-${escapeModalHtml(seg.id)}" data-cc-seg="${escapeModalHtml(seg.id)}" ${isLocked ? 'disabled' : ''}>${seg.cleared ? '[OK]' : '[ ]'} ${escapeModalHtml(label)}${escapeModalHtml(timeTag)}</button>`;
              })
              .join('')}
          </div>
        </div>
      `
    : '';
  const verifyBtnLabel =
    clearCheck?.nextPending?.kind === 'checkpoint'
      ? `Verify CP #${(clearCheck.nextPending.checkpointIndex ?? 0) + 1}`
      : 'Verify from Start';
  const steamSocialHtml = bridge.isDesktop
    ? `
        <div class="smw-workshop-publish-card" data-testid="workshop-publish-card">
          <div class="smw-workshop-publish-head">
            <span>Steam Workshop Publish ${existingWsId ? `(Update #${escapeModalHtml(existingWsId)})` : ''}</span>
            <span class="smw-badge ${isVerified ? 'is-verified' : 'is-pending'}">${isVerified ? 'Creator Verified' : 'Unverified'}</span>
          </div>
          <div class="smw-field-row">
            <textarea rows="2" class="smw-textarea" placeholder="Workshop description..." data-testid="ws-publish-desc">${escapeModalHtml(store.level.description || '')}</textarea>
          </div>
          <div class="smw-copy-row">
            <select class="smw-select smw-select-xs" data-testid="ws-publish-vis">
              <option value="public">Public</option>
              <option value="friends">Friends Only</option>
              <option value="private">Private</option>
            </select>
            <button type="button" class="smw-btn smw-btn-sm smw-btn-cyan" data-testid="btn-ws-publish" ${!isVerified || isLocked ? 'disabled' : ''}>
              ${existingWsId ? 'Update on Workshop' : 'Publish to Workshop'}
            </button>
            ${!isVerified && !isLocked ? `<button type="button" class="smw-btn smw-btn-sm smw-btn-amber" data-testid="btn-ws-verify-first">${escapeModalHtml(verifyBtnLabel)}</button>` : ''}
          </div>
          <div class="smw-workshop-progress hidden" data-testid="ws-publish-progress">
            <div class="smw-workshop-progress-bar" data-ws-progress-bar></div>
          </div>
          <div class="smw-steam-social-row">
            <button type="button" class="smw-btn smw-btn-xs" data-testid="btn-steam-invite-lobby">Invite Friend (Steam Lobby)</button>
            <button type="button" class="smw-btn smw-btn-xs" data-testid="btn-steam-overlay-ach">Achievements</button>
            <button type="button" class="smw-btn smw-btn-xs" data-testid="btn-steam-overlay-ws">Open Workshop</button>
          </div>
        </div>
      `
    : '';

  body.innerHTML = `
    <div class="smw-share-grid">
      <div class="smw-share-left">
        <div class="smw-share-public-card">
          <div class="smw-field-row">
            <div class="smw-workshop-publish-head">
              <label class="smw-field-label">Public Play Link (Everyone Can Play · Read-Only)</label>
              <span class="smw-badge ${isVerified ? 'is-verified' : 'is-pending'}" data-testid="web-share-verify-badge">${isVerified ? 'Verified Seal' : 'Unverified Draft'}</span>
            </div>
            <div class="smw-copy-row">
              <input type="text" readonly class="smw-input" data-testid="share-play-url" value="Generating compressed link..." />
              <button type="button" class="smw-btn smw-btn-sm smw-btn-emerald" data-testid="btn-copy-play-link">Copy</button>
            </div>
          </div>
        </div>

        ${clearCheckCardHtml}
        ${steamSocialHtml}
        ${privateSectionHtml}
        ${ownerExportHtml}

        <div class="smw-field-row smw-import-box">
          <label class="smw-field-label">Import Share Code, URL, or JSON</label>
          <div class="smw-copy-row">
            <input type="text" class="smw-input" placeholder="Paste smw1z..., smw1..., ?level= URL, or JSON" data-testid="input-import-code" />
            <button type="button" class="smw-btn smw-btn-sm smw-btn-cyan" data-testid="btn-import-code">Import</button>
          </div>
          <div class="smw-import-error hidden" data-testid="import-error"></div>
        </div>
      </div>

      <div class="smw-share-qr-col">
        <div class="qr-box" data-testid="qr-box">${renderQrSvg(syncFallbackCode, { size: 196, darkColor: '#0d131f', lightColor: '#fffdf4' })}</div>
        <div class="smw-qr-caption">Scan to Play — Editing Locked to Creator</div>
        <div class="smw-qr-sub" data-qr-bytes>${syncFallbackCode.length} code chars</div>
      </div>
    </div>
  `;

  const playInput = body.querySelector<HTMLInputElement>('[data-testid="share-play-url"]');
  const editorInput = body.querySelector<HTMLInputElement>('[data-testid="share-editor-url"]');
  const creatorKeyInput = body.querySelector<HTMLInputElement>('[data-testid="share-creator-key"]');
  const privateBox = body.querySelector<HTMLElement>('[data-testid="private-creator-access"]');
  const codeArea = body.querySelector<HTMLTextAreaElement>('[data-testid="share-code-output"]');
  const qrBox = body.querySelector<HTMLElement>('.qr-box');
  const qrBytes = body.querySelector<HTMLElement>('[data-qr-bytes]');
  const importInput = body.querySelector<HTMLInputElement>('[data-testid="input-import-code"]');
  const importErr = body.querySelector<HTMLElement>('[data-testid="import-error"]');
  const fileInput = body.querySelector<HTMLInputElement>('[data-testid="input-upload-json"]');

  body.querySelector('[data-testid="btn-copy-play-link"]')?.addEventListener('click', async () => {
    actions.onUiClick?.();
    try {
      const url = await actions.onCopyPlayLink();
      if (playInput?.isConnected) playInput.value = url;
      host.setSavedToast('Public Play link copied!', 'ok');
    } catch {
      host.setSavedToast('Could not copy Play link.', 'warn');
    }
  });

  body.querySelector('[data-testid="btn-copy-editor-link"]')?.addEventListener('click', async () => {
    actions.onUiClick?.();
    try {
      const url = await actions.onCopyEditorLink();
      if (editorInput?.isConnected) editorInput.value = url;
      if (url) host.setSavedToast('Private Creator Continue link copied!', 'ok');
    } catch {
      host.setSavedToast('Could not copy Creator link.', 'warn');
    }
  });

  body.querySelector('[data-testid="btn-copy-creator-key"]')?.addEventListener('click', async () => {
    actions.onUiClick?.();
    const keyVal = creatorKeyInput?.value?.trim() || '';
    if (!keyVal || creatorKeyInput?.dataset.ready !== '1' || keyVal === 'Generating key...') {
      host.setSavedToast('Creator key is still generating.', 'warn');
      return;
    }
    await copyModalTextSafe(keyVal);
    host.setSavedToast('Creator Edit Key copied! Keep it secret.', 'ok');
  });

  body.querySelector('[data-testid="btn-copy-share-code"]')?.addEventListener('click', async () => {
    actions.onUiClick?.();
    try {
      const code = await actions.onCopyShareCode();
      if (codeArea?.isConnected) codeArea.value = code;
      if (code) host.setSavedToast('Share code copied!', 'ok');
    } catch {
      host.setSavedToast('Could not copy share code.', 'warn');
    }
  });

  body.querySelector('[data-testid="btn-download-json"]')?.addEventListener('click', () => {
    actions.onUiClick?.();
    actions.onDownloadJson();
  });

  body.querySelector('[data-testid="btn-copy-typescript"]')?.addEventListener('click', async () => {
    actions.onUiClick?.();
    await actions.onCopyTypeScript();
  });

  const toggle3dShot = body.querySelector<HTMLInputElement>('[data-testid="toggle-share-3d-shot"]');
  if (toggle3dShot) {
    toggle3dShot.checked = state.shareUse3dShot ?? host.get3dStatus() === 'ready';
    toggle3dShot.addEventListener('change', () => {
      actions.onUiClick?.();
      state.shareUse3dShot = Boolean(toggle3dShot.checked);
    });
  }

  body.querySelector('[data-testid="btn-export-share-card"]')?.addEventListener('click', async () => {
    actions.onUiClick?.();
    const use3dShot = toggle3dShot ? Boolean(toggle3dShot.checked) : host.get3dStatus() === 'ready';
    await actions.onExportShareCardPng?.({ use3dShot });
  });

  if (clearCheck) {
    for (const seg of clearCheck.segments) {
      body.querySelector(`[data-testid="cc-seg-${seg.id}"]`)?.addEventListener('click', () => {
        actions.onUiClick?.();
        host.openModal(null);
        if (actions.onStartClearCheckSegment) {
          actions.onStartClearCheckSegment(seg.id);
        } else {
          actions.onStartPlaytest();
        }
      });
    }
  }

  body.querySelector('[data-testid="btn-ws-verify-first"]')?.addEventListener('click', () => {
    actions.onUiClick?.();
    host.openModal(null);
    if (clearCheck?.nextPending && actions.onStartClearCheckSegment) {
      actions.onStartClearCheckSegment(clearCheck.nextPending.id);
    } else {
      actions.onStartPlaytest();
    }
  });

  body.querySelector('[data-testid="btn-steam-invite-lobby"]')?.addEventListener('click', () => {
    actions.onUiClick?.();
    void actions.onInviteFriendLobby?.();
  });

  body.querySelector('[data-testid="btn-steam-overlay-ach"]')?.addEventListener('click', () => {
    actions.onUiClick?.();
    actions.onOpenSteamOverlay?.('achievements');
  });

  body.querySelector('[data-testid="btn-steam-overlay-ws"]')?.addEventListener('click', () => {
    actions.onUiClick?.();
    actions.onOpenSteamOverlay?.('workshop');
  });

  const wsPublishBtn = body.querySelector<HTMLButtonElement>('[data-testid="btn-ws-publish"]');
  const wsProgressWrap = body.querySelector<HTMLElement>('[data-testid="ws-publish-progress"]');
  const wsProgressBar = body.querySelector<HTMLElement>('[data-ws-progress-bar]');
  if (wsPublishBtn && actions.onPublishStageToWorkshop) {
    wsPublishBtn.addEventListener('click', async () => {
      actions.onUiClick?.();
      const desc = body.querySelector<HTMLTextAreaElement>('[data-testid="ws-publish-desc"]')?.value ?? '';
      const visRaw = body.querySelector<HTMLSelectElement>('[data-testid="ws-publish-vis"]')?.value ?? 'public';
      const visibility = visRaw === 'friends' || visRaw === 'private' ? visRaw : 'public';
      wsPublishBtn.disabled = true;
      wsProgressWrap?.classList.remove('hidden');
      const unsubProg = bridge.onWorkshopProgress((p) => {
        if (wsProgressBar && p.total > 0) {
          wsProgressBar.style.width = `${Math.min(100, Math.round((p.progress / p.total) * 100))}%`;
        }
      });
      try {
        const res = await actions.onPublishStageToWorkshop!({ description: desc, visibility });
        if (res.ok) {
          host.setSavedToast('Published to Steam Workshop!', 'ok');
          if (!host.isDisposed() && host.getActiveModal() === 'share') {
            void host.renderShareModal();
          }
        } else {
          host.setSavedToast(res.error || 'Workshop publish failed.', 'warn');
          if (wsPublishBtn.isConnected) wsPublishBtn.disabled = false;
          wsProgressWrap?.classList.add('hidden');
        }
      } catch (err) {
        host.setSavedToast(err instanceof Error ? err.message : 'Workshop publish failed.', 'warn');
        if (wsPublishBtn.isConnected) wsPublishBtn.disabled = false;
        wsProgressWrap?.classList.add('hidden');
      } finally {
        unsubProg();
      }
    });
  }

  fileInput?.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    if (!f) return;
    try {
      await actions.onImportJsonFile(f);
      host.openModal(null);
    } catch (err) {
      if (importErr) {
        importErr.textContent = err instanceof Error ? err.message : String(err);
        importErr.classList.remove('hidden');
      }
    }
  });

  body.querySelector('[data-testid="btn-import-code"]')?.addEventListener('click', async () => {
    actions.onUiClick?.();
    const raw = importInput?.value ?? '';
    if (!raw.trim()) return;
    try {
      if (importErr) importErr.classList.add('hidden');
      await actions.onImportCodeOrUrl(raw);
      host.openModal(null);
    } catch (err) {
      if (importErr) {
        importErr.textContent = err instanceof Error ? err.message : String(err);
        importErr.classList.remove('hidden');
      }
    }
  });

  try {
    const links = await actions.onBuildShareLinks();
    if (
      modalSeq !== shareModalSeq ||
      !body.isConnected ||
      host.isDisposed() ||
      host.getActiveModal() !== 'share'
    ) {
      return;
    }
    if (links.isCreatorOwned === false && privateBox) {
      privateBox.remove();
    }
    if (playInput) playInput.value = links.playUrl;
    if (editorInput) editorInput.value = links.editorUrl;
    if (creatorKeyInput) {
      creatorKeyInput.value = links.creatorKey ?? '';
      creatorKeyInput.dataset.ready = links.creatorKey ? '1' : '0';
    }
    if (codeArea) codeArea.value = links.code;
    if (qrBox && links.playUrl) {
      qrBox.innerHTML = renderQrSvg(links.playUrl, {
        size: 196,
        darkColor: '#0d131f',
        lightColor: '#fffdf4',
      });
    }
    if (qrBytes) {
      qrBytes.textContent = links.playUrl
        ? `${links.code ? `${links.code.length} code chars · ` : ''}${links.playUrl.length} URL chars`
        : `${syncFallbackCode.length} code chars`;
    }
  } catch {
    // Keep sync fallback if link builder fails
  }
}
