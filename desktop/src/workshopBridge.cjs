'use strict';

const fs = require('node:fs');
const path = require('node:path');

const INDEX_FILE = 'index.json';
const MAX_WORKSHOP_CONTENT_BYTES = 2 * 1024 * 1024;
const UGC_STATE_NEEDS_UPDATE = 8;

function atomicWriteFile(filePath, data, enc) {
  ensureDir(path.dirname(filePath));
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  if (enc) {
    fs.writeFileSync(tmp, data, enc);
  } else {
    fs.writeFileSync(tmp, data);
  }
  fs.renameSync(tmp, filePath);
}

const UGC_VISIBILITY = {
  public: 0,
  friends: 1,
  private: 2,
  unlisted: 3,
};

const UGC_QUERY_TYPE = {
  top_rated: 0, // RankedByVote
  recent: 1, // RankedByPublicationDate
  trending: 3, // RankedByTrend
  text_search: 11, // RankedByTextSearch
};

const UGC_ITEM_TYPE_READY_TO_USE = 2; // UGCType.ItemsReadyToUse
const UGC_USER_LIST_PUBLISHED = 0;
const UGC_USER_LIST_SUBSCRIBED = 5;
const UGC_USER_ORDER_UPDATED_DESC = 3;

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function stripDataUrlPrefix(b64) {
  const raw = String(b64 || '').trim();
  const idx = raw.indexOf('base64,');
  return idx >= 0 ? raw.slice(idx + 7) : raw;
}

function safeId(raw) {
  return String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '');
}

/**
 * Full `ISteamUGC` Workshop bridge using exact `steamworks.js@0.4.0` numeric enums
 * and callback upload progress, backed by a local offline mirror/cache under
 * `<baseDir>/index.json` + `<itemId>/{content.json,preview.png}`.
 */
function createWorkshopBridge(options = {}) {
  const baseDir = options.baseDir || path.join(process.cwd(), 'smw-workshop');
  const steamBridge = options.steamBridge || null;
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
  const downloadPollMs = Math.max(5, Number(options.downloadPollMs) || 150);
  const downloadTimeoutMs = Math.max(50, Number(options.downloadTimeoutMs) || 15000);
  const indexPath = path.join(baseDir, INDEX_FILE);
  let seq = 0;

  function loadIndex() {
    ensureDir(baseDir);
    if (!fs.existsSync(indexPath)) return [];
    try {
      const parsed = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveIndex(items) {
    ensureDir(baseDir);
    const tmp = `${indexPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(items, null, 2), 'utf8');
    fs.renameSync(tmp, indexPath);
  }

  function itemDir(id) {
    return path.join(baseDir, safeId(id));
  }

  function previewFilePath(id) {
    return path.join(baseDir, 'previews', `${safeId(id)}.png`);
  }

  function readPreviewDataUrl(id) {
    const p = previewFilePath(id);
    if (fs.existsSync(p)) {
      try {
        return `data:image/png;base64,${fs.readFileSync(p).toString('base64')}`;
      } catch {
        return undefined;
      }
    }
    const legacy = path.join(itemDir(id), 'preview.png');
    if (!fs.existsSync(legacy)) return undefined;
    try {
      return `data:image/png;base64,${fs.readFileSync(legacy).toString('base64')}`;
    } catch {
      return undefined;
    }
  }

  function toSummary(rec) {
    return {
      publishedFileId: rec.publishedFileId,
      title: rec.title,
      description: rec.description,
      authorName: rec.authorName,
      tags: Array.isArray(rec.tags) ? rec.tags : [],
      previewUrl: readPreviewDataUrl(rec.publishedFileId) || rec.previewUrl,
      localPath: itemDir(rec.publishedFileId),
      votesUp: Number(rec.votesUp) || 0,
      subscribed: Boolean(rec.subscribed),
      updatedAt: Number(rec.updatedAt) || 0,
    };
  }

  function readAuthorFromContentDir(dir) {
    if (!dir) return null;
    try {
      const p = path.join(dir, 'content.json');
      if (!fs.existsSync(p)) return null;
      const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
      const name = typeof parsed?.creatorName === 'string' && parsed.creatorName.trim()
        ? parsed.creatorName.trim()
        : typeof parsed?.author === 'string' && parsed.author.trim()
          ? parsed.author.trim()
          : '';
      return name || null;
    } catch {
      return null;
    }
  }

  function injectAuthorIntoContentJson(rawJson, displayName) {
    const clean = String(displayName || '').trim();
    if (!clean) return rawJson;
    try {
      const parsed = JSON.parse(rawJson);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return rawJson;
      if (Array.isArray(parsed.stages)) {
        if (!parsed.author) {
          parsed.author = clean;
          return JSON.stringify(parsed);
        }
      } else if (!parsed.creatorName) {
        parsed.creatorName = clean;
        return JSON.stringify(parsed);
      }
    } catch {
      // Leave non-JSON content untouched
    }
    return rawJson;
  }

  function mapSteamItem(item, subscribedSet, localById) {
    const id = String(item.publishedFileId);
    const install = steamBridge?.getClient?.()?.workshop?.installInfo?.(BigInt(id)) || null;
    const localRec = localById?.get?.(id) || null;
    const profile = steamBridge?.getUserProfile?.() || null;
    const ownerId = item.owner?.steamId64 !== undefined ? String(item.owner.steamId64) : '';
    const isSelf = Boolean(ownerId && profile?.steamId && ownerId === String(profile.steamId));
    const resolvedAuthor =
      (typeof item.authorName === 'string' && item.authorName.trim()) ||
      readAuthorFromContentDir(install?.folder) ||
      (localRec && typeof localRec.authorName === 'string' && localRec.authorName.trim()) ||
      readAuthorFromContentDir(itemDir(id)) ||
      (isSelf && profile?.displayName ? profile.displayName : '') ||
      'Workshop Creator';
    return {
      publishedFileId: id,
      title: item.title || 'Untitled Workshop Stage',
      description: item.description || '',
      authorName: resolvedAuthor,
      tags: Array.isArray(item.tags) ? item.tags : [],
      previewUrl: item.previewUrl || readPreviewDataUrl(id),
      localPath: install?.folder || undefined,
      votesUp: Number(item.numUpvotes) || Number(localRec?.votesUp) || 0,
      subscribed: subscribedSet.has(id),
      updatedAt: Number(item.timeUpdated || 0) * 1000,
    };
  }

  async function runSteamUpdate(workshop, itemIdBig, updateDetails, appId) {
    if (typeof workshop.updateItemWithCallback === 'function') {
      return await new Promise((resolve, reject) => {
        workshop.updateItemWithCallback(
          itemIdBig,
          updateDetails,
          appId,
          (data) => resolve(data),
          (err) => reject(err),
          (prog) => {
            onProgress?.({
              itemId: String(itemIdBig),
              status: Number(prog?.status ?? 0),
              progress: Number(prog?.progress ?? 0),
              total: Number(prog?.total ?? 0),
            });
          },
          150,
        );
      });
    }
    return await workshop.updateItem(itemIdBig, updateDetails, appId);
  }

  async function publishItem(payload = {}) {
    const title = String(payload.title || '').trim() || 'Untitled Mango Stage';
    const description = String(payload.description || '').trim();
    const tags = Array.isArray(payload.tags) ? payload.tags.map((t) => String(t).trim()).filter(Boolean) : [];
    const contentJson = String(payload.contentJson || '');
    if (!contentJson) {
      return { ok: false, error: 'Missing stage or course pack contentJson.' };
    }

    const visibilityKey =
      payload.visibility === 'private' || payload.visibility === 'friends' || payload.visibility === 'unlisted'
        ? payload.visibility
        : 'public';
    const visibilityEnum = UGC_VISIBILITY[visibilityKey] ?? 0;
    const profile = steamBridge?.getUserProfile?.() || { displayName: 'Local Creator' };
    const authorDisplay = profile.displayName || 'Local Creator';
    const enrichedContentJson = injectAuthorIntoContentJson(contentJson, authorDisplay);
    const steamClient = steamBridge?.getClient?.();
    let publishedFileId = safeId(payload.existingFileId);

    if (steamClient?.workshop && typeof steamClient.workshop.createItem === 'function') {
      try {
        const appId = steamBridge.appId || 480;
        if (!publishedFileId || !/^\d+$/.test(publishedFileId)) {
          const created = await steamClient.workshop.createItem(appId);
          publishedFileId = safeId(String(created.itemId || created.publishedFileId || ''));
        }
        if (publishedFileId && /^\d+$/.test(publishedFileId)) {
          const dir = itemDir(publishedFileId);
          ensureDir(dir);
          atomicWriteFile(path.join(dir, 'content.json'), enrichedContentJson, 'utf8');
          const previewPath = previewFilePath(publishedFileId);
          if (payload.previewPngBase64) {
            const b64 = stripDataUrlPrefix(payload.previewPngBase64);
            if (b64) {
              atomicWriteFile(previewPath, Buffer.from(b64, 'base64'));
            }
          }
          const updateResult = await runSteamUpdate(
            steamClient.workshop,
            BigInt(publishedFileId),
            {
              title,
              description,
              tags,
              visibility: visibilityEnum,
              contentPath: dir,
              previewPath: fs.existsSync(previewPath) ? previewPath : undefined,
              changeNote: payload.changeNote ? String(payload.changeNote) : undefined,
            },
            appId,
          );
          if (updateResult && updateResult.needsToAcceptAgreement) {
            steamBridge?.openSteamOverlay?.('legal_agreement');
            return {
              ok: false,
              publishedFileId,
              needsLegalAgreement: true,
              error: 'Please accept the Steam Workshop Legal Agreement before publishing.',
            };
          }
        }
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }

    if (!publishedFileId) {
      seq += 1;
      publishedFileId = `local_${Date.now()}_${seq}`;
    }
    const dir = itemDir(publishedFileId);
    ensureDir(dir);
    atomicWriteFile(path.join(dir, 'content.json'), enrichedContentJson, 'utf8');
    if (payload.previewPngBase64) {
      const b64 = stripDataUrlPrefix(payload.previewPngBase64);
      if (b64) {
        atomicWriteFile(previewFilePath(publishedFileId), Buffer.from(b64, 'base64'));
      }
    }

    const items = loadIndex();
    const now = Date.now();
    const existingIdx = items.findIndex((i) => i.publishedFileId === publishedFileId);
    const nextRec = {
      publishedFileId,
      title,
      description,
      authorName: existingIdx >= 0 ? items[existingIdx].authorName : (profile.displayName || 'Local Creator'),
      tags,
      visibility: visibilityKey,
      votesUp: existingIdx >= 0 ? Number(items[existingIdx].votesUp) || 0 : 1,
      subscribed: existingIdx >= 0 ? Boolean(items[existingIdx].subscribed) : true,
      isMine: true,
      createdAt: existingIdx >= 0 ? Number(items[existingIdx].createdAt) || now : now,
      updatedAt: now,
    };
    if (existingIdx >= 0) {
      items[existingIdx] = nextRec;
    } else {
      items.unshift(nextRec);
    }
    saveIndex(items);

    return { ok: true, publishedFileId };
  }

  async function queryItems(query = {}) {
    const sort = query.sort || 'trending';
    const biome = String(query.biome || '').trim().toLowerCase();
    const search = String(query.search || '').trim();
    const kind = query.kind === 'stage' || query.kind === 'course-pack' ? query.kind : 'all';
    const diffNum = Number(query.difficulty);
    const difficultyTag = Number.isFinite(diffNum) && diffNum >= 1 && diffNum <= 5
      ? `difficulty-${Math.trunc(diffNum)}`
      : '';
    const page = Math.max(1, Math.trunc(Number(query.page) || 1));
    const pageSize = Math.max(1, Math.min(50, Math.trunc(Number(query.pageSize) || 12)));
    const requiredTags = [];
    if (biome && biome !== 'all') requiredTags.push(biome);
    if (kind !== 'all') requiredTags.push(kind);
    if (difficultyTag) requiredTags.push(difficultyTag);

    const localItems = loadIndex();
    const localById = new Map(localItems.map((it) => [it.publishedFileId, it]));
    const steamClient = steamBridge?.getClient?.();

    if (steamClient?.workshop && typeof steamClient.workshop.getAllItems === 'function') {
      try {
        const appId = steamBridge.appId || 480;
        const subscribedIds = typeof steamClient.workshop.getSubscribedItems === 'function'
          ? steamClient.workshop.getSubscribedItems().map((x) => String(x))
          : [];
        const subscribedSet = new Set(subscribedIds);
        const queryConfig = {
          includeMetadata: true,
          includeLongDescription: false,
          ...(requiredTags.length > 0 ? { requiredTags } : {}),
          ...(search ? { searchText: search } : {}),
        };
        let res = null;
        if ((sort === 'subscribed' || sort === 'published') && typeof steamClient.workshop.getUserItems === 'function') {
          const accountId = steamBridge.getUserProfile?.()?.accountId || 0;
          const listType = sort === 'published' ? UGC_USER_LIST_PUBLISHED : UGC_USER_LIST_SUBSCRIBED;
          res = await steamClient.workshop.getUserItems(
            page,
            accountId,
            listType,
            UGC_ITEM_TYPE_READY_TO_USE,
            UGC_USER_ORDER_UPDATED_DESC,
            { creator: appId, consumer: appId },
            queryConfig,
          );
        } else {
          const queryType = search ? UGC_QUERY_TYPE.text_search : (UGC_QUERY_TYPE[sort] ?? UGC_QUERY_TYPE.trending);
          res = await steamClient.workshop.getAllItems(
            page,
            queryType,
            UGC_ITEM_TYPE_READY_TO_USE,
            appId,
            appId,
            queryConfig,
          );
        }
        const liveItems = (res?.items || []).filter(Boolean).map((it) => mapSteamItem(it, subscribedSet, localById));
        return liveItems;
      } catch {
        // Fall through to local offline cache
      }
    }

    let items = localItems;
    if (sort === 'subscribed') {
      items = items.filter((it) => it.subscribed);
    } else if (sort === 'published') {
      items = items.filter((it) => it.isMine !== false);
    }
    if (requiredTags.length > 0) {
      items = items.filter((it) =>
        Array.isArray(it.tags) &&
        requiredTags.every((reqTag) => it.tags.some((t) => String(t).toLowerCase() === reqTag)),
      );
    }
    if (search) {
      const needle = search.toLowerCase();
      items = items.filter((it) => {
        const hay = `${it.title || ''} ${it.description || ''} ${it.authorName || ''} ${(it.tags || []).join(' ')}`.toLowerCase();
        return hay.includes(needle);
      });
    }

    if (sort === 'top_rated') {
      items.sort((a, b) => (Number(b.votesUp) || 0) - (Number(a.votesUp) || 0) || (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
    } else if (sort === 'recent') {
      items.sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
    } else {
      items.sort((a, b) => {
        const scoreA = (Number(a.votesUp) || 0) * 10 + (Number(a.updatedAt) || 0) / 1e9;
        const scoreB = (Number(b.votesUp) || 0) * 10 + (Number(b.updatedAt) || 0) / 1e9;
        return scoreB - scoreA;
      });
    }

    const start = (page - 1) * pageSize;
    return items.slice(start, start + pageSize).map(toSummary);
  }

  async function listSubscribedItems() {
    return queryItems({ sort: 'subscribed' });
  }

  async function subscribeItem(publishedFileId) {
    const id = safeId(publishedFileId);
    if (!id) return false;
    const steamClient = steamBridge?.getClient?.();
    if (steamClient?.workshop?.subscribe && /^\d+$/.test(id)) {
      try {
        await steamClient.workshop.subscribe(BigInt(id));
        if (typeof steamClient.workshop.download === 'function') {
          steamClient.workshop.download(BigInt(id), true);
        }
      } catch {
        // Continue updating local cache
      }
    }
    const items = loadIndex();
    const hit = items.find((i) => i.publishedFileId === id);
    if (!hit) return /^\d+$/.test(id) && Boolean(steamClient?.workshop);
    hit.subscribed = true;
    saveIndex(items);
    return true;
  }

  async function unsubscribeItem(publishedFileId) {
    const id = safeId(publishedFileId);
    if (!id) return false;
    const steamClient = steamBridge?.getClient?.();
    if (steamClient?.workshop?.unsubscribe && /^\d+$/.test(id)) {
      try {
        await steamClient.workshop.unsubscribe(BigInt(id));
      } catch {
        // Continue updating local cache
      }
    }
    const items = loadIndex();
    const hit = items.find((i) => i.publishedFileId === id);
    if (!hit) return /^\d+$/.test(id) && Boolean(steamClient?.workshop);
    hit.subscribed = false;
    saveIndex(items);
    return true;
  }

  async function voteItem(publishedFileId, voteUp = true) {
    const id = safeId(publishedFileId);
    if (!id) return false;
    const steamClient = steamBridge?.getClient?.();
    const isSteamNumeric = Boolean(steamClient?.workshop && /^\d+$/.test(id));
    if (isSteamNumeric) {
      try {
        if (typeof steamClient.workshop.setUserItemVote === 'function') {
          await steamClient.workshop.setUserItemVote(BigInt(id), Boolean(voteUp));
          return true;
        }
        if (typeof steamClient.workshop.vote === 'function') {
          await steamClient.workshop.vote(BigInt(id), Boolean(voteUp));
          return true;
        }
        if (steamBridge?.openSteamOverlay?.('workshop_item', id)) {
          return true;
        }
      } catch {
        return false;
      }
      return false;
    }
    const items = loadIndex();
    const hit = items.find((i) => i.publishedFileId === id);
    if (hit) {
      hit.votesUp = Math.max(0, (Number(hit.votesUp) || 0) + (voteUp ? 1 : -1));
      saveIndex(items);
      return true;
    }
    return false;
  }

  function getItemState(publishedFileId) {
    const id = safeId(publishedFileId);
    if (!id) return { stateFlags: 0, installed: false, needsUpdate: false, downloading: false, folder: null };
    const steamClient = steamBridge?.getClient?.();
    if (steamClient?.workshop?.state && /^\d+$/.test(id)) {
      try {
        const flags = Number(steamClient.workshop.state(BigInt(id)) || 0);
        const install = steamClient.workshop.installInfo?.(BigInt(id)) || null;
        return {
          stateFlags: flags,
          installed: Boolean(flags & 4),
          needsUpdate: Boolean(flags & 8),
          downloading: Boolean((flags & 16) || (flags & 32)),
          folder: install?.folder || null,
        };
      } catch {
        // Fall through to local cache
      }
    }
    const localContent = path.join(itemDir(id), 'content.json');
    const exists = fs.existsSync(localContent);
    return {
      stateFlags: exists ? 5 : 0,
      installed: exists,
      needsUpdate: false,
      downloading: false,
      folder: exists ? itemDir(id) : null,
    };
  }

  function readContentFromFolder(folder) {
    if (!folder) return { status: 'missing', content: null };
    const remoteFile = path.join(folder, 'content.json');
    if (!fs.existsSync(remoteFile)) return { status: 'missing', content: null };
    try {
      const st = fs.statSync(remoteFile);
      if (!st.isFile() || st.size > MAX_WORKSHOP_CONTENT_BYTES) {
        return { status: 'oversized', content: null };
      }
      return { status: 'ok', content: fs.readFileSync(remoteFile, 'utf8') };
    } catch {
      return { status: 'error', content: null };
    }
  }

  async function loadItemContent(publishedFileId) {
    const id = safeId(publishedFileId);
    if (!id) return null;
    const steamClient = steamBridge?.getClient?.();
    const isSteamNumeric = Boolean(steamClient?.workshop && /^\d+$/.test(id));
    let initialNeedsUpdate = false;
    if (isSteamNumeric && steamClient.workshop.installInfo) {
      try {
        const flags = Number(steamClient.workshop.state?.(BigInt(id)) || 0);
        initialNeedsUpdate = Boolean(flags & UGC_STATE_NEEDS_UPDATE);
        if (!initialNeedsUpdate) {
          const info = steamClient.workshop.installInfo(BigInt(id));
          const readRes = readContentFromFolder(info?.folder);
          if (readRes.status === 'oversized') return null;
          if (readRes.status === 'ok') return readRes.content;
        }
      } catch {
        // Fall through to local cache / auto-download
      }
    }
    if (!initialNeedsUpdate) {
      const contentPath = path.join(itemDir(id), 'content.json');
      if (fs.existsSync(contentPath)) {
        try {
          const st = fs.statSync(contentPath);
          if (!st.isFile() || st.size > MAX_WORKSHOP_CONTENT_BYTES) return null;
          return fs.readFileSync(contentPath, 'utf8');
        } catch {
          return null;
        }
      }
    }
    if (isSteamNumeric) {
      try {
        const itemIdBig = BigInt(id);
        const alreadySub = typeof steamClient.workshop.getSubscribedItems === 'function'
          ? steamClient.workshop.getSubscribedItems().map((x) => String(x)).includes(id)
          : false;
        if (!alreadySub && typeof steamClient.workshop.subscribe === 'function') {
          await steamClient.workshop.subscribe(itemIdBig);
        }
        const started = typeof steamClient.workshop.download === 'function'
          ? Boolean(steamClient.workshop.download(itemIdBig, true))
          : false;
        onProgress?.({ itemId: id, status: 3, progress: 0, total: 100 });
        const deadline = Date.now() + downloadTimeoutMs;
        let firstTick = true;
        while (Date.now() <= deadline) {
          const flags = Number(steamClient.workshop.state?.(itemIdBig) || 0);
          const needsUpdate = Boolean(flags & UGC_STATE_NEEDS_UPDATE);
          if (!needsUpdate) {
            const info = steamClient.workshop.installInfo?.(itemIdBig) || null;
            const readRes = readContentFromFolder(info?.folder);
            if (readRes.status === 'oversized') return null;
            if (readRes.status === 'ok') {
              onProgress?.({ itemId: id, status: 5, progress: 100, total: 100 });
              return readRes.content;
            }
          }
          const dl = steamClient.workshop.downloadInfo?.(itemIdBig) || null;
          if (dl && Number(dl.total) > 0) {
            onProgress?.({
              itemId: id,
              status: 3,
              progress: Number(dl.current) || 0,
              total: Number(dl.total) || 100,
            });
          }
          const downloading = Boolean((flags & 16) || (flags & 32));
          const installed = Boolean(flags & 4);
          if (!firstTick && !started && !downloading && !installed) break;
          firstTick = false;
          await new Promise((resolve) => setTimeout(resolve, downloadPollMs));
        }
      } catch {
        return null;
      }
    }
    return null;
  }

  return {
    publishItem,
    queryItems,
    listSubscribedItems,
    subscribeItem,
    unsubscribeItem,
    voteItem,
    getItemState,
    loadItemContent,
  };
}

module.exports = {
  MAX_WORKSHOP_CONTENT_BYTES,
  UGC_VISIBILITY,
  createWorkshopBridge,
};
