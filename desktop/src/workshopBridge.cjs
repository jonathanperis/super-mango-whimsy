'use strict';

const fs = require('node:fs');
const path = require('node:path');

const INDEX_FILE = 'index.json';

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

  function readPreviewDataUrl(id) {
    const p = path.join(itemDir(id), 'preview.png');
    if (!fs.existsSync(p)) return undefined;
    try {
      return `data:image/png;base64,${fs.readFileSync(p).toString('base64')}`;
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

  function mapSteamItem(item, subscribedSet) {
    const id = String(item.publishedFileId);
    const install = steamBridge?.getClient?.()?.workshop?.installInfo?.(BigInt(id)) || null;
    return {
      publishedFileId: id,
      title: item.title || 'Untitled Workshop Stage',
      description: item.description || '',
      authorName: item.owner?.steamId64 ? `Steam ${String(item.owner.steamId64).slice(-4)}` : 'Steam Creator',
      tags: Array.isArray(item.tags) ? item.tags : [],
      previewUrl: item.previewUrl || readPreviewDataUrl(id),
      localPath: install?.folder || undefined,
      votesUp: Number(item.numUpvotes) || 0,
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
          fs.writeFileSync(path.join(dir, 'content.json'), contentJson, 'utf8');
          const previewPath = path.join(dir, 'preview.png');
          if (payload.previewPngBase64) {
            fs.writeFileSync(previewPath, Buffer.from(stripDataUrlPrefix(payload.previewPngBase64), 'base64'));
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
    fs.writeFileSync(path.join(dir, 'content.json'), contentJson, 'utf8');
    if (payload.previewPngBase64) {
      const b64 = stripDataUrlPrefix(payload.previewPngBase64);
      if (b64) {
        fs.writeFileSync(path.join(dir, 'preview.png'), Buffer.from(b64, 'base64'));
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
          ...(biome && biome !== 'all' ? { requiredTags: [biome] } : {}),
          ...(search ? { searchText: search } : {}),
        };
        let res = null;
        if ((sort === 'subscribed' || sort === 'published') && typeof steamClient.workshop.getUserItems === 'function') {
          const accountId = steamBridge.getUserProfile?.()?.accountId || 0;
          const listType = sort === 'published' ? UGC_USER_LIST_PUBLISHED : UGC_USER_LIST_SUBSCRIBED;
          res = await steamClient.workshop.getUserItems(
            1,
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
            1,
            queryType,
            UGC_ITEM_TYPE_READY_TO_USE,
            appId,
            appId,
            queryConfig,
          );
        }
        const liveItems = (res?.items || []).filter(Boolean).map((it) => mapSteamItem(it, subscribedSet));
        if (liveItems.length > 0) return liveItems;
      } catch {
        // Fall through to local offline cache
      }
    }

    let items = loadIndex();
    if (sort === 'subscribed') {
      items = items.filter((it) => it.subscribed);
    } else if (sort === 'published') {
      items = items.filter((it) => it.isMine !== false);
    }
    if (biome && biome !== 'all') {
      items = items.filter((it) =>
        Array.isArray(it.tags) && it.tags.some((t) => String(t).toLowerCase() === biome),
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

    return items.map(toSummary);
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
    const items = loadIndex();
    const hit = items.find((i) => i.publishedFileId === id);
    if (!hit) return false;
    hit.votesUp = Math.max(0, (Number(hit.votesUp) || 0) + (voteUp ? 1 : -1));
    saveIndex(items);
    return true;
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

  async function loadItemContent(publishedFileId) {
    const id = safeId(publishedFileId);
    if (!id) return null;
    const steamClient = steamBridge?.getClient?.();
    if (steamClient?.workshop?.installInfo && /^\d+$/.test(id)) {
      try {
        const info = steamClient.workshop.installInfo(BigInt(id));
        if (info?.folder) {
          const remoteFile = path.join(info.folder, 'content.json');
          if (fs.existsSync(remoteFile)) {
            return fs.readFileSync(remoteFile, 'utf8');
          }
        }
      } catch {
        // Fall through to local cache
      }
    }
    const contentPath = path.join(itemDir(id), 'content.json');
    if (!fs.existsSync(contentPath)) return null;
    try {
      return fs.readFileSync(contentPath, 'utf8');
    } catch {
      return null;
    }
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
  UGC_VISIBILITY,
  createWorkshopBridge,
};
