'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');
const db = require('./db');
const woniugou = require('./woniugou');
const auth = require('./auth');
const ai = require('./ai');
const outfitEngine = require('./outfit-engine');
const openApi = require('./open-api');
const gghtReco = require('./gght-reco-engine');
const nanobotManager = require('./nanobot-manager');
const nanobotProxy = require('./nanobot-proxy');
const productTest = require('./product-test');
const adAutomation = require('./ad-automation');
const adCompositor = require('./ad-compositor');

const ROOT_DIR = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';

// 加载可选的 .env 文件（不覆盖已存在的环境变量）
const envFile = path.join(ROOT_DIR, '.env');
if (fs.existsSync(envFile)) {
  const lines = fs.readFileSync(envFile, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx < 1) continue;
    const k = trimmed.slice(0, idx).trim();
    const v = trimmed.slice(idx + 1).trim();
    if (!(k in process.env)) process.env[k] = v;
  }
}

const MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp4': 'video/mp4',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav'
};

function sendJson(res, status, data, extraHeaders) {
  const body = JSON.stringify(data);
  res.writeHead(status, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  }, extraHeaders || {}));
  res.end(body);
}

function readBody(req, maxBytes) {
  const limit = maxBytes || (10 * 1024 * 1024);
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > limit) {
        reject(new Error('Payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (e) { reject(new Error('Invalid JSON body')); }
    });
    req.on('error', reject);
  });
}

function readRawBody(req, maxBytes) {
  const limit = maxBytes || (80 * 1024 * 1024);
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += b.length;
      if (total > limit) {
        const err = new Error(`上传文件超过上限（最大 ${Math.round(limit / 1024 / 1024)} MB）`);
        err.status = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(b);
    });
    req.on('end', () => resolve(Buffer.concat(chunks, total)));
    req.on('error', reject);
  });
}

function getVisitorId(req, query) {
  const raw = req.headers['x-visitor-id'] || (query && query.visitorId) || '';
  return String(raw).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
}

function getAdminSessionFromReq(req) {
  const cookies = auth.parseCookies(req);
  const rawToken = cookies[auth.SESSION_COOKIE_NAME];
  if (!rawToken) return null;
  return db.getAdminSession(rawToken);
}

/* ---------- 蜗牛购后台异步全量 / 按分类同步任务管理 ---------- */
const wnSyncState = {
  job: null,
  cancelRequested: false
};

function getSyncJobSnapshot() {
  return wnSyncState.job ? Object.assign({}, wnSyncState.job) : null;
}

function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function startWoniugouSyncJob({ cfg, categoryTree, query = {}, scopeLabel = '', addToExt = false, maxPages = 0, actor = 'admin' }) {
  if (wnSyncState.job && wnSyncState.job.status === 'running') {
    const err = new Error('当前已有蜗牛购全量同步任务正在执行，请等待完成或先停止当前任务');
    err.status = 409;
    throw err;
  }
  const effectiveMode = woniugou.getEffectiveMode(cfg);
  const pageSize = 100;
  const capPages = Math.max(0, Math.floor(Number(maxPages) || 0));
  const cleanQuery = {};
  if (query.categoryId && query.categoryId !== 'all') cleanQuery.categoryId = String(query.categoryId).trim();
  if (query.title) cleanQuery.title = String(query.title).trim();
  if (query.outerProductId) cleanQuery.outerProductId = String(query.outerProductId).trim();
  if (query.productId) cleanQuery.productId = String(query.productId).trim();

  wnSyncState.cancelRequested = false;
  const job = {
    id: `wnsync_${Date.now().toString(36)}`,
    status: 'running',
    mode: effectiveMode,
    scopeLabel: String(scopeLabel || (cleanQuery.categoryId ? `分类 #${cleanQuery.categoryId}` : '全部线上商品')).slice(0, 80),
    query: cleanQuery,
    addToExt: Boolean(addToExt),
    pageSize,
    maxPages: capPages,
    currentPage: 0,
    totalPages: 0,
    totalRemote: 0,
    fetchedCount: 0,
    savedCount: 0,
    failedCount: 0,
    failedPages: 0,
    lastError: '',
    actor: String(actor || 'admin'),
    startedAt: db.nowIso(),
    updatedAt: db.nowIso(),
    finishedAt: ''
  };
  wnSyncState.job = job;

  (async () => {
    let consecutiveFails = 0;
    try {
      let page = 1;
      let targetPages = 1;
      while (page <= targetPages) {
        if (wnSyncState.cancelRequested) {
          job.status = 'cancelled';
          job.updatedAt = db.nowIso();
          job.finishedAt = job.updatedAt;
          break;
        }
        job.currentPage = page;
        job.updatedAt = db.nowIso();

        let res = null;
        let lastErr = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          if (wnSyncState.cancelRequested) break;
          try {
            res = await woniugou.listProducts(cfg, Object.assign({}, cleanQuery, { page, pageSize }), categoryTree);
            lastErr = null;
            break;
          } catch (err) {
            lastErr = err;
            if (attempt < 2) await sleepMs(600 * (attempt + 1));
          }
        }
        if (wnSyncState.cancelRequested) {
          job.status = 'cancelled';
          job.updatedAt = db.nowIso();
          job.finishedAt = job.updatedAt;
          break;
        }
        if (lastErr || !res) {
          job.failedPages += 1;
          consecutiveFails += 1;
          job.lastError = (lastErr && lastErr.message) || '分页拉取失败';
          job.updatedAt = db.nowIso();
          if (page === 1 || consecutiveFails >= 5) {
            job.status = 'error';
            job.finishedAt = job.updatedAt;
            break;
          }
          page += 1;
          continue;
        }

        consecutiveFails = 0;
        const items = Array.isArray(res.content) ? res.content : [];
        if (page === 1) {
          const total = Number(res.total != null ? res.total : (res.totalElements != null ? res.totalElements : items.length)) || 0;
          job.totalRemote = total;
          const allPages = Math.max(1, Math.ceil(total / pageSize));
          targetPages = capPages > 0 ? Math.min(allPages, capPages) : allPages;
          job.totalPages = targetPages;
        }
        job.fetchedCount += items.length;
        if (items.length) {
          const batch = db.upsertProductsBatch(items, {
            inExtLib: job.addToExt ? true : undefined,
            isMock: res.mode !== 'live'
          });
          job.savedCount += batch.savedIds.length;
          job.failedCount += batch.failed.length;
          if (batch.failed.length) job.lastError = batch.failed[0].error || job.lastError;
        }
        job.updatedAt = db.nowIso();
        if (!items.length || items.length < pageSize) {
          if (page < targetPages) job.totalPages = page;
          break;
        }
        page += 1;
        if (page <= targetPages && res.mode === 'live') {
          await sleepMs(120);
        }
      }

      if (job.status === 'running') {
        job.status = wnSyncState.cancelRequested ? 'cancelled' : 'completed';
        job.finishedAt = db.nowIso();
        job.updatedAt = job.finishedAt;
      }
      const logStatus = job.status === 'error' ? 'error' : (job.failedPages > 0 || job.failedCount > 0 ? 'partial' : 'ok');
      const statusLabel = job.status === 'completed' ? '完成' : (job.status === 'cancelled' ? '手动停止' : '异常中止');
      db.addSyncLog(
        '全量同步商品',
        job.mode,
        job.scopeLabel,
        job.savedCount,
        logStatus,
        `${statusLabel}：写入 SQLite ${job.savedCount}/${job.totalRemote || job.fetchedCount} 款（${job.currentPage}/${job.totalPages || job.currentPage} 页${job.failedPages ? ` · 失败页 ${job.failedPages}` : ''}）${job.lastError ? ` · ${job.lastError}` : ''}`
      );
      if (job.savedCount > 0) {
        tryStartAutoEmbeddingBackfill('auto-sync');
      }
    } catch (err) {
      job.status = 'error';
      job.lastError = (err && err.message) || String(err);
      job.finishedAt = db.nowIso();
      job.updatedAt = job.finishedAt;
      db.addSyncLog('全量同步商品', job.mode, job.scopeLabel, job.savedCount, 'error', job.lastError);
    }
  })();

  return getSyncJobSnapshot();
}

function cancelWoniugouSyncJob() {
  if (!wnSyncState.job) return null;
  if (wnSyncState.job.status === 'running') {
    wnSyncState.cancelRequested = true;
    wnSyncState.job.updatedAt = db.nowIso();
  }
  return getSyncJobSnapshot();
}

/* ---------- 后台异步全库商品向量补建任务管理 ---------- */
const embIndexState = {
  job: null,
  cancelRequested: false
};

function getEmbeddingJobSnapshot() {
  return embIndexState.job ? Object.assign({}, embIndexState.job) : null;
}

function resolveEffectiveEmbeddingTarget(requestedMode, aiConfig) {
  const reqMode = String(requestedMode || 'auto').toLowerCase();
  const scene = aiConfig && aiConfig.scenes && aiConfig.scenes.outfit_embedding;
  const liveReady = Boolean(aiConfig && aiConfig.enabled && aiConfig.apiKey && scene && scene.enabled && scene.model);
  if (reqMode === 'live') {
    if (!liveReady) {
      const err = new Error('外部 AI 向量召回未就绪：请先在「AI 中转站」启用服务、填写 API Key 并开启「全池向量检索」场景');
      err.status = 400;
      throw err;
    }
    return { mode: 'live', model: scene.model };
  }
  if (reqMode === 'local') {
    return { mode: 'local', model: outfitEngine.LOCAL_EMBEDDING_MODEL };
  }
  if (liveReady) {
    return { mode: 'live', model: scene.model };
  }
  return { mode: 'local', model: outfitEngine.LOCAL_EMBEDDING_MODEL };
}

function startEmbeddingIndexJob({ mode = 'auto', force = false, onlyMissing = false, maxCount = 0, actor = 'admin', silent = false } = {}) {
  if (embIndexState.job && embIndexState.job.status === 'running') {
    if (silent) return getEmbeddingJobSnapshot();
    const err = new Error('当前已有商品向量补建任务正在后台运行，请等待完成或先停止');
    err.status = 409;
    throw err;
  }

  const aiConfig = db.getAiRelayConfig(true);
  const { mode: effectiveMode, model: targetModel } = resolveEffectiveEmbeddingTarget(mode, aiConfig);
  const cap = Math.max(0, Math.floor(Number(maxCount) || 0));
  const useOnlyMissing = Boolean(onlyMissing) || (!force && effectiveMode === 'local');
  const queryOpts = {
    force: Boolean(force),
    onlyMissing: useOnlyMissing,
    targetModel
  };

  const totalPending = db.countProductsPendingEmbeddings(queryOpts);
  const totalTarget = cap > 0 ? Math.min(totalPending, cap) : totalPending;
  const now = db.nowIso();

  embIndexState.cancelRequested = false;
  const job = {
    id: `embidx_${Date.now().toString(36)}`,
    status: totalTarget === 0 ? 'completed' : 'running',
    mode: effectiveMode,
    model: targetModel,
    force: Boolean(force),
    onlyMissing: useOnlyMissing,
    totalTarget,
    processedCount: 0,
    indexedCount: 0,
    failedCount: 0,
    batchCount: 0,
    lastError: '',
    actor: String(actor || 'admin'),
    startedAt: now,
    updatedAt: now,
    finishedAt: totalTarget === 0 ? now : ''
  };
  embIndexState.job = job;

  if (totalTarget === 0) {
    return getEmbeddingJobSnapshot();
  }

  (async () => {
    const batchSize = effectiveMode === 'live' ? 40 : 300;
    let afterId = 0;
    let consecutiveFails = 0;
    try {
      while (job.processedCount < totalTarget) {
        if (embIndexState.cancelRequested) {
          job.status = 'cancelled';
          job.finishedAt = db.nowIso();
          job.updatedAt = job.finishedAt;
          break;
        }
        const remaining = totalTarget - job.processedCount;
        const limit = Math.min(batchSize, remaining);
        const batch = db.listProductsMissingEmbeddings(limit, Object.assign({}, queryOpts, { afterId }));
        if (!batch.length) break;

        afterId = Number(batch[batch.length - 1].id) || afterId;
        job.batchCount += 1;

        if (effectiveMode === 'local') {
          const entries = batch.map((p) => ({
            id: p.id,
            embedding: outfitEngine.computeProductLocalVector(p),
            model: targetModel
          }));
          const saved = db.saveProductEmbeddingsBatch(entries, targetModel);
          job.processedCount += batch.length;
          job.indexedCount += saved;
          job.failedCount += Math.max(0, batch.length - saved);
          job.updatedAt = db.nowIso();
          // Yield to event loop so HTTP requests stay responsive during 17k+ indexing
          await sleepMs(8);
          continue;
        }

        // Live external AI Relay /embeddings call with retry
        const texts = batch.map((p) => outfitEngine.buildProductEmbeddingText(p));
        let embRes = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          if (embIndexState.cancelRequested) break;
          embRes = await ai.callEmbeddingScene(aiConfig, texts);
          if (embRes && embRes.ok) break;
          if (attempt < 2) await sleepMs(700 * (attempt + 1));
        }

        if (embIndexState.cancelRequested) {
          job.status = 'cancelled';
          job.finishedAt = db.nowIso();
          job.updatedAt = job.finishedAt;
          break;
        }

        if (!embRes || !embRes.ok) {
          consecutiveFails += 1;
          job.processedCount += batch.length;
          job.failedCount += batch.length;
          job.lastError = (embRes && embRes.error) || 'Embedding 接口请求失败';
          job.updatedAt = db.nowIso();
          if (consecutiveFails >= 5) {
            job.status = 'error';
            job.finishedAt = job.updatedAt;
            break;
          }
          await sleepMs(400);
          continue;
        }

        consecutiveFails = 0;
        const modelUsed = embRes.model || targetModel;
        const entries = batch
          .map((p, idx) => ({ id: p.id, embedding: embRes.embeddings[idx], model: modelUsed }))
          .filter((e) => Array.isArray(e.embedding) && e.embedding.length);
        const saved = db.saveProductEmbeddingsBatch(entries, modelUsed);
        job.processedCount += batch.length;
        job.indexedCount += saved;
        job.failedCount += Math.max(0, batch.length - saved);
        job.updatedAt = db.nowIso();
        if (job.processedCount < totalTarget) {
          await sleepMs(150);
        }
      }

      if (job.status === 'running') {
        job.status = embIndexState.cancelRequested ? 'cancelled' : 'completed';
        job.finishedAt = db.nowIso();
        job.updatedAt = job.finishedAt;
      }

      const stats = db.getProductStyleProfileStats();
      const logStatus = job.status === 'error' ? 'error' : (job.failedCount > 0 ? 'partial' : 'ok');
      const statusLabel = job.status === 'completed' ? '完成' : (job.status === 'cancelled' ? '手动停止' : '异常中止');
      const modeZh = effectiveMode === 'live' ? '外部AI向量' : '本地语义向量';
      db.addSyncLog(
        '构建商品向量',
        effectiveMode,
        targetModel,
        job.indexedCount,
        logStatus,
        `${statusLabel}（${modeZh} · ${job.actor}）：新增/更新 ${job.indexedCount}/${job.totalTarget} 款（全库覆盖 ${stats.embeddedWearable}/${stats.wearableTotal}）${job.lastError ? ` · ${job.lastError}` : ''}`
      );
    } catch (err) {
      job.status = 'error';
      job.lastError = (err && err.message) || String(err);
      job.finishedAt = db.nowIso();
      job.updatedAt = job.finishedAt;
      db.addSyncLog('构建商品向量', effectiveMode, targetModel, job.indexedCount, 'error', job.lastError);
    }
  })();

  return getEmbeddingJobSnapshot();
}

function cancelEmbeddingIndexJob() {
  if (!embIndexState.job) return null;
  if (embIndexState.job.status === 'running') {
    embIndexState.cancelRequested = true;
    embIndexState.job.updatedAt = db.nowIso();
  }
  return getEmbeddingJobSnapshot();
}

function tryStartAutoEmbeddingBackfill(actor = 'startup') {
  try {
    if (embIndexState.job && embIndexState.job.status === 'running') return null;
    const pending = db.countProductsPendingEmbeddings({ onlyMissing: true });
    if (pending <= 0) return null;
    return startEmbeddingIndexJob({
      mode: 'auto',
      force: false,
      onlyMissing: true,
      actor,
      silent: true
    });
  } catch (err) {
    console.warn(`[EMBEDDING AUTO-BACKFILL] ${actor} skipped:`, err && err.message ? err.message : err);
    return null;
  }
}

/* ---------- Spec §3.4: 后台异步 3 路受控并发 VLM 商品视觉建档任务 ---------- */
const visualProfileState = {
  job: null,
  cancelRequested: false
};

function getVisualProfileJobSnapshot() {
  return visualProfileState.job ? Object.assign({}, visualProfileState.job) : null;
}

function startVisualProfileJob({ limit = 20, force = false, pids = null, actor = 'admin', allowCreatePlanFallback = false } = {}) {
  if (visualProfileState.job && visualProfileState.job.status === 'running') {
    const err = new Error('当前已有 VLM 视觉建档任务正在后台运行，请等待完成或先停止');
    err.status = 409;
    throw err;
  }

  const aiConfig = db.getAiRelayConfig(true);
  const vlmScene = aiConfig && aiConfig.scenes && (
    (aiConfig.scenes.outfit_visual_profile && aiConfig.scenes.outfit_visual_profile.enabled && aiConfig.scenes.outfit_visual_profile)
    || (allowCreatePlanFallback && aiConfig.scenes.create_plan && aiConfig.scenes.create_plan.enabled && aiConfig.scenes.create_plan)
  );
  if (!aiConfig || !aiConfig.enabled || !aiConfig.apiKey || !vlmScene) {
    const err = new Error('VLM 视觉建档未就绪：请先在「AI 中转站」启用服务、填写 API Key 并开启「商品视觉建档 · VLM 增量打标」场景');
    err.status = 400;
    throw err;
  }

  const cap = Math.max(1, Math.min(100, Math.floor(Number(limit) || 20)));
  const pending = db.listProductsPendingVisualProfile(cap, { force: Boolean(force), pids });
  const now = db.nowIso();

  visualProfileState.cancelRequested = false;
  const job = {
    id: `vlmprof_${Date.now().toString(36)}`,
    status: pending.length === 0 ? 'completed' : 'running',
    model: vlmScene.model || '',
    force: Boolean(force),
    concurrency: 3,
    totalTarget: pending.length,
    processedCount: 0,
    liveCount: 0,
    cachedCount: 0,
    heuristicCount: 0,
    failedCount: 0,
    lastError: '',
    actor: String(actor || 'admin'),
    startedAt: now,
    updatedAt: now,
    finishedAt: pending.length === 0 ? now : ''
  };
  visualProfileState.job = job;

  if (!pending.length) {
    return getVisualProfileJobSnapshot();
  }

  (async () => {
    try {
      const res = await ai.analyzeProductsVisualProfilesBatch(aiConfig, pending, {
        concurrency: 3,
        force: Boolean(force),
        allowCreatePlanFallback: Boolean(allowCreatePlanFallback),
        shouldCancel: () => visualProfileState.cancelRequested,
        onItemDone: ({ product, result }) => {
          job.processedCount += 1;
          if (result.cached) job.cachedCount += 1;
          else if (result.ok && result.mode === 'live') {
            job.liveCount += 1;
            try {
              db.saveProductVisualProfilesBatch([{
                id: product.id,
                visualProfile: result.visualProfile,
                sourceImageHash: result.sourceImageHash,
                provider: result.provider
              }]);
            } catch (saveErr) {
              job.lastError = saveErr && saveErr.message ? saveErr.message : String(saveErr);
            }
          } else if (result.ok) {
            job.heuristicCount += 1;
          } else {
            job.failedCount += 1;
            if (result.error) job.lastError = String(result.error);
          }
          job.updatedAt = db.nowIso();
        }
      });

      job.status = visualProfileState.cancelRequested ? 'cancelled' : 'completed';
      job.finishedAt = db.nowIso();
      job.updatedAt = job.finishedAt;

      const stats = db.getProductStyleProfileStats();
      const logStatus = job.failedCount > 0 ? (job.liveCount > 0 ? 'partial' : 'error') : 'ok';
      const statusLabel = job.status === 'cancelled' ? '手动停止' : '完成';
      db.addSyncLog(
        'VLM视觉建档',
        'live',
        job.model || 'vlm',
        job.liveCount,
        logStatus,
        `${statusLabel}（3并发增量 · ${job.actor}）：视觉建档 ${job.liveCount} 款，缓存跳过 ${job.cachedCount} 款，失败 ${job.failedCount} 款（累计 ${stats.visualProfiled}/${stats.visualEligible}）${job.lastError ? ' · ' + job.lastError : ''}`
      );
      if (res && res.liveCount > 0) {
        tryStartAutoEmbeddingBackfill('visual-profile');
      }
    } catch (err) {
      job.status = 'error';
      job.lastError = (err && err.message) || String(err);
      job.finishedAt = db.nowIso();
      job.updatedAt = job.finishedAt;
      db.addSyncLog('VLM视觉建档', 'live', job.model || 'vlm', job.liveCount, 'error', job.lastError);
    }
  })();

  return getVisualProfileJobSnapshot();
}

function cancelVisualProfileJob() {
  if (!visualProfileState.job) return null;
  if (visualProfileState.job.status === 'running') {
    visualProfileState.cancelRequested = true;
    visualProfileState.job.updatedAt = db.nowIso();
  }
  return getVisualProfileJobSnapshot();
}

function toPublicShopProduct(p) {
  if (!p) return null;
  const publicSkus = (p.productSkus || []).map((s) => ({
    id: s.id,
    productId: s.productId,
    name: s.name,
    productAttributeValueId1: s.productAttributeValueId1,
    productAttributeValueId2: s.productAttributeValueId2,
    productAttributeValueId3: s.productAttributeValueId3 || null,
    attrVal1: s.attrVal1,
    attrVal2: s.attrVal2,
    attrVal3: s.attrVal3 || '',
    price: s.price,
    appPrice: s.appPrice,
    depletionPrice: s.depletionPrice,
    inventory: s.inventory,
    shopDelivery: s.shopDelivery,
    productImageUrl: s.productImageUrl
  }));
  const isWoniugou = p.source === 'woniugou';
  const hasRealMain = Boolean(p.productImageUrl && !/placeholder\.png$/i.test(p.productImageUrl));
  const mainImg = isWoniugou
    ? ((hasRealMain ? p.productImageUrl : '') || woniugou.pickBestSkuImage(publicSkus) || (Array.isArray(p.carouselImages) && p.carouselImages[0]) || '')
    : (p.productImageUrl || (Array.isArray(p.carouselImages) && p.carouselImages[0]) || '');
  const carouselImages = [];
  const pushCar = (u) => { if (u && !carouselImages.includes(u) && carouselImages.length < 12) carouselImages.push(u); };
  if (isWoniugou) {
    pushCar(mainImg);
    (Array.isArray(p.carouselImages) ? p.carouselImages : []).forEach(pushCar);
    if (p._fullLoaded !== false) publicSkus.forEach((s) => pushCar(s.productImageUrl));
    pushCar(p.productImageUrl);
  } else {
    (Array.isArray(p.carouselImages) ? p.carouselImages : []).forEach(pushCar);
    if (!carouselImages.length && mainImg) pushCar(mainImg);
  }
  return {
    id: p.id,
    source: p.source,
    outerProductId: p.outerProductId || '',
    title: p.title,
    description: p.description || '',
    currency: p.currency,
    originalPrice: p.originalPrice,
    minPrice: p.minPrice,
    maxPrice: p.maxPrice,
    status: p.status,
    isNew: Boolean(p.isNew),
    gender: p.gender != null ? Number(p.gender) : 0,
    tags: p.tags || '',
    organize: p.organize || '',
    catPath: p.catPath,
    brand: p.brand,
    wearSlot: p.wearSlot || '',
    season: p.season || 'all_season',
    styleTags: Array.isArray(p.styleTags) ? p.styleTags : [],
    pattern: p.pattern || 'solid',
    paramRows: Array.isArray(p.paramRows) ? p.paramRows : [],
    productImageUrl: mainImg,
    carouselImages,
    detailImages: Array.isArray(p.detailImages) ? p.detailImages : [],
    productDetailsHtml: p.productDetailsHtml || '',
    productAttributes: Array.isArray(p.productAttributes) ? p.productAttributes : [],
    productSkus: publicSkus,
    _fullLoaded: p._fullLoaded !== false
  };
}

function loadPairedSetsWithProducts() {
  const pairedSets = db.listPairedSets();
  const idSet = new Set();
  for (const ps of pairedSets) {
    const mp = Number(ps && ps.mainPid);
    if (Number.isInteger(mp) && mp > 0) idSet.add(mp);
    if (Array.isArray(ps && ps.matchPids)) {
      for (const rawId of ps.matchPids) {
        const n = Number(rawId);
        if (Number.isInteger(n) && n > 0) idSet.add(n);
      }
    }
  }
  const pids = Array.from(idSet);
  const referencedProducts = pids.length ? db.getProductsByIds(pids, { light: true }) : [];
  return { pairedSets, referencedProducts };
}

function pickFullCatalogTargetIds(poolItems, { usageMap, allowMale, desiredCount = 48 } = {}) {
  const itemUsed = (usageMap && usageMap.itemUsed) || {};
  const eligible = (Array.isArray(poolItems) ? poolItems : []).filter((p) => {
    if (!p || !p.id) return false;
    if (outfitEngine.isNonGarmentListing(p) || outfitEngine.isNonWearableProduct(p)) return false;
    if (!allowMale && ai.detectProductGender(p) === 'male') return false;
    return true;
  });
  if (!eligible.length) return [];

  const slotOrder = ['outerwear', 'top_mid', 'top_inner', 'onepiece', 'bottom', 'footwear', 'bag', 'accessory', 'other'];
  const buckets = new Map();
  for (const s of slotOrder) buckets.set(s, []);
  for (const p of eligible) {
    const prof = outfitEngine.getProfileFromProduct(p);
    const slot = buckets.has(prof.wearSlot) ? prof.wearSlot : 'other';
    buckets.get(slot).push({
      id: Number(p.id),
      used: Number(itemUsed[Number(p.id)] || 0),
      inStock: Number(p.totalStock || 0) > 0 ? 1 : 0,
      jitter: Math.random()
    });
  }
  for (const list of buckets.values()) {
    list.sort((a, b) => {
      if (a.used !== b.used) return a.used - b.used;
      if (a.inStock !== b.inStock) return b.inStock - a.inStock;
      return a.jitter - b.jitter;
    });
  }

  const limit = Math.max(12, Math.min(60, Number(desiredCount) || 48));
  const picked = [];
  const seen = new Set();
  const primarySlots = ['outerwear', 'top_mid', 'top_inner', 'onepiece', 'bottom'];
  const secondarySlots = ['footwear', 'bag', 'accessory', 'other'];

  const takeRoundRobin = (slots) => {
    let idx = 0;
    let progressed = true;
    while (picked.length < limit && progressed) {
      progressed = false;
      for (const s of slots) {
        if (picked.length >= limit) break;
        const arr = buckets.get(s) || [];
        if (idx < arr.length) {
          progressed = true;
          const id = arr[idx].id;
          if (!seen.has(id)) {
            seen.add(id);
            picked.push(id);
          }
        }
      }
      idx++;
    }
  };
  takeRoundRobin(primarySlots);
  if (picked.length < limit) takeRoundRobin(secondarySlots);
  return picked;
}

function buildBootstrapPayload(adminSession) {
  const productStats = db.getProductStats();
  const productCategories = db.listProductCategories();
  const pairedSets = db.listPairedSets();
  const bundleCfg = db.getBundleCfg();

  // 收集套装搭配与模板槽位引用的全部商品 ID，确保搭配页零缺图，同时首屏仅下发前 50 款商品（支持 17k+ 全量不卡顿）
  const mustHaveIds = [];
  const mustSeen = new Set();
  const addMust = (id) => {
    const n = Number(id);
    if (Number.isInteger(n) && n > 0 && !mustSeen.has(n)) {
      mustSeen.add(n);
      mustHaveIds.push(n);
    }
  };
  for (const ps of pairedSets) {
    addMust(ps.mainPid);
    (Array.isArray(ps.matchPids) ? ps.matchPids : []).forEach(addMust);
  }
  if (bundleCfg && bundleCfg.bundle && Array.isArray(bundleCfg.bundle.slots)) {
    for (const s of bundleCfg.bundle.slots) {
      (Array.isArray(s.pool) ? s.pool : []).forEach(addMust);
    }
  }

  const useLight = productStats.total > 60;
  const firstPage = db.queryProducts({ page: 1, pageSize: 50, light: useLight });
  const missingMust = mustHaveIds.filter((id) => !firstPage.items.some((p) => Number(p.id) === id));
  const extraMust = missingMust.length ? db.getProductsByIds(missingMust, { light: useLight }) : [];
  const products = firstPage.items.concat(extraMust);

  const categories = {};
  const brands = {};
  const catTreeMap = {};
  const costMap = {};
  for (const p of products) {
    categories[p.id] = (p.catPath && p.catPath[0]) || '其他';
    brands[p.id] = p.brand || '逛逛自營';
    catTreeMap[p.id] = p.catPath;
    costMap[p.id] = p.costTwd || 0;
  }

  const extLibPids = db.listExtLibPids(500);
  const dictWrap = db.getDictionaries();
  const wnCfg = db.getWoniugouConfig(false);
  const sampleCatalog = wnCfg.mode === 'sample'
    ? woniugou.SAMPLE_PRODUCTS.map((p) => woniugou.normalizeProductDetail(p, dictWrap.dictionaries.category_tree))
    : [];
  const analytics = db.getShopAnalytics();
  return {
    serverTime: db.nowIso(),
    user: adminSession
      ? {
          id: adminSession.userId,
          username: adminSession.username,
          displayName: adminSession.displayName || adminSession.username,
          role: adminSession.role || 'admin'
        }
      : null,
    adminUsers: adminSession
      ? (adminSession.role === 'admin'
          ? db.listAdminUsers()
          : [db.getAdminUserById(adminSession.userId)].filter(Boolean))
      : [],
    dbPath: path.relative(ROOT_DIR, db.dbPath),
    settings: wnCfg,
    aiConfig: db.getAiRelayConfig(false),
    openApiConfig: db.getOpenApiConfig(false),
    woniugouSamples: sampleCatalog,
    woniugouSyncJob: getSyncJobSnapshot(),
    embeddingJob: getEmbeddingJobSnapshot(),
    visualProfileJob: getVisualProfileJobSnapshot(),
    dictionaries: dictWrap.dictionaries,
    dictSyncedAt: dictWrap.syncedAt,
    products,
    productsTotal: productStats.total,
    productsPaginated: true,
    productStats,
    styleProfileStats: db.getProductStyleProfileStats(),
    productCategories,
    categories,
    brands,
    catTreeMap,
    costMap,
    extLibPids,
    pairedSets,
    models: db.listModels(),
    bundleCfg,
    publishedAt: db.getPublishedAt(),
    syncLogs: db.getSyncLogs(25),
    orderSummary: {
      orderCount: analytics.orderCount,
      bundleOrderCount: analytics.bundleOrderCount,
      gmv: analytics.gmv
    },
    rawDatasets: db.listRawDatasets(),
    gghtRecoSummary: gghtReco.getSummaryFast(),
    nanobotSummary: {
      installed: Boolean(nanobotManager.detectNanobotBinary()),
      mode: nanobotManager.getSettings().mode
    },
    productTestSummary: db.getProductTestSummary(),
    adAutomationSummary: db.getAdAutomationSummary()
  };
}

function buildShopBootstrapPayload(visitorId) {
  const { approvedSets: pairedSets, productIds: approvedProductIds, productIdSet } = db.listApprovedShopProductIds();
  const rawBundleCfg = db.getBundleCfg();
  const bundleCfg = rawBundleCfg ? Object.assign({}, rawBundleCfg) : null;
  if (bundleCfg && bundleCfg.bundle && Array.isArray(bundleCfg.bundle.slots)) {
    bundleCfg.bundle = Object.assign({}, bundleCfg.bundle, {
      slots: bundleCfg.bundle.slots.map((s) => Object.assign({}, s, {
        pool: (Array.isArray(s.pool) ? s.pool : []).filter((id) => productIdSet.has(Number(id)))
      }))
    });
  }
  const shopState = visitorId ? db.getShopState(visitorId) : null;

  const useLight = approvedProductIds.length > 40;
  const pageSize = 24;
  const firstPage = db.queryProducts({
    page: 1,
    pageSize,
    onlyIds: approvedProductIds,
    light: useLight
  });
  const missingMust = approvedProductIds.filter((id) => !firstPage.items.some((p) => Number(p.id) === id));
  const extraMust = missingMust.length ? db.getProductsByIds(missingMust, { light: useLight }) : [];
  const mergedRaw = firstPage.items.concat(extraMust);

  const categories = {};
  const brands = {};
  const catTreeMap = {};
  const publicProducts = mergedRaw.map((p) => {
    categories[p.id] = (p.catPath && p.catPath[0]) || '其他';
    brands[p.id] = p.brand || '逛逛自營';
    catTreeMap[p.id] = p.catPath;
    return toPublicShopProduct(p);
  });

  return {
    serverTime: db.nowIso(),
    products: publicProducts,
    productsTotal: firstPage.total,
    productsPageSize: pageSize,
    productsPaginated: firstPage.total > pageSize,
    categories,
    brands,
    catTreeMap,
    pairedSets,
    bundleCfg,
    freightRules: db.getFreightRules(),
    publishedAt: db.getPublishedAt(),
    shopState
  };
}

function serveGeneratedFile(cleanPath, res, req) {
  const filename = path.basename(cleanPath);
  if (!/^[a-zA-Z0-9._-]+\.(png|jpg|jpeg|webp|mp4|mp3|wav)$/i.test(filename)) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }
  const resolved = path.resolve(ai.GENERATED_DIR, filename);
  if (!resolved.startsWith(ai.GENERATED_DIR + path.sep)) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }
  fs.stat(resolved, (err, stat) => {
    if (err || !stat.isFile()) {
      sendJson(res, 404, { error: 'Not Found' });
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    const contentType = MIME_MAP[ext] || 'application/octet-stream';
    const rangeHeader = req && req.headers && req.headers.range;
    if (rangeHeader && (ext === '.mp4' || ext === '.mp3' || ext === '.wav')) {
      const m = String(rangeHeader).match(/bytes=(\d*)-(\d*)/);
      if (m) {
        const total = stat.size;
        const start = m[1] ? parseInt(m[1], 10) : 0;
        const end = m[2] ? Math.min(total - 1, parseInt(m[2], 10)) : total - 1;
        if (start >= 0 && start <= end && end < total) {
          res.writeHead(206, {
            'Content-Range': `bytes ${start}-${end}/${total}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': end - start + 1,
            'Content-Type': contentType,
            'Cache-Control': 'public, max-age=86400'
          });
          fs.createReadStream(resolved, { start, end }).pipe(res);
          return;
        }
      }
    }
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': stat.size,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'public, max-age=86400'
    });
    fs.createReadStream(resolved).pipe(res);
  });
}

function serveStatic(reqPath, res, req) {
  let cleanPath = decodeURIComponent(reqPath.split('?')[0]);
  if (cleanPath === '/favicon.ico') {
    res.writeHead(204);
    res.end();
    return;
  }
  if (cleanPath.startsWith('/generated/')) {
    serveGeneratedFile(cleanPath, res, req);
    return;
  }
  if (cleanPath === '/') cleanPath = '/index.html';
  else if (cleanPath === '/admin' || cleanPath === '/admin/') cleanPath = '/admin/index.html';
  else if (cleanPath === '/shop' || cleanPath === '/shop/') cleanPath = '/shop/index.html';
  else if (cleanPath === '/gght-reco' || cleanPath === '/gght-reco/') cleanPath = '/gght-reco/index.html';

  const resolved = path.resolve(ROOT_DIR, '.' + cleanPath);
  if (!resolved.startsWith(ROOT_DIR + path.sep) && resolved !== ROOT_DIR) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }
  if (resolved.startsWith(path.join(ROOT_DIR, 'server')) || resolved.startsWith(path.join(ROOT_DIR, 'data')) || path.basename(resolved).startsWith('.env')) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }

  fs.stat(resolved, (err, stat) => {
    if (err || !stat.isFile()) {
      sendJson(res, 404, { error: 'Not Found', path: cleanPath });
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_MAP[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' || ext === '.js' || ext === '.css' ? 'no-cache' : 'public, max-age=3600'
    });
    fs.createReadStream(resolved).pipe(res);
  });
}

async function handleApi(req, res, urlObj) {
  const method = req.method.toUpperCase();
  const pathname = urlObj.pathname;
  const query = Object.fromEntries(urlObj.searchParams.entries());

  try {
    /* ---------- 公开健康检查与鉴权接口 ---------- */
    if (method === 'GET' && pathname === '/api/health') {
      const cfg = db.getWoniugouConfig(false);
      const stats = db.getProductStats();
      return sendJson(res, 200, {
        ok: true,
        mode: cfg.mode,
        hasToken: cfg.hasToken,
        hasCredentials: cfg.hasToken,
        appKey: cfg.appKey || '',
        apiBase: cfg.apiBase,
        productCount: stats.total,
        pairedSetCount: stats.pairedSetCount,
        legacyCount: stats.legacyCount,
        legacyCleanup: db.getLegacyCleanupSummary(),
        genderRecompute: db.getGenderRecomputeSummary(),
        serverTime: db.nowIso()
      });
    }

    if (method === 'GET' && pathname === '/api/auth/captcha') {
      return sendJson(res, 200, auth.generateCaptcha());
    }

    if (method === 'GET' && pathname === '/api/auth/me') {
      const session = getAdminSessionFromReq(req);
      if (!session) return sendJson(res, 200, { authenticated: false });
      return sendJson(res, 200, {
        authenticated: true,
        user: {
          id: session.userId,
          username: session.username,
          displayName: session.displayName || session.username,
          role: session.role || 'admin'
        }
      });
    }

    if (method === 'POST' && pathname === '/api/auth/login') {
      const rl = auth.checkLoginRateLimit(req);
      if (!rl.allowed) {
        return sendJson(res, 429, { ok: false, error: `登录失败次数过多，请 ${rl.retryAfterSec} 秒后再试` });
      }
      const body = await readBody(req);
      const username = String(body.username || '').trim();
      const password = String(body.password || '');
      const captchaId = String(body.captchaId || '');
      const captchaCode = String(body.captchaCode || '');

      if (!username || !password) {
        return sendJson(res, 400, { ok: false, error: '请输入账号和密码' });
      }
      const capRes = auth.verifyCaptcha(captchaId, captchaCode);
      if (!capRes.ok) {
        auth.recordLoginFailure(req);
        return sendJson(res, 400, { ok: false, error: capRes.error, code: 'CAPTCHA_INVALID' });
      }
      const user = db.verifyAdminCredentials(username, password);
      if (!user) {
        auth.recordLoginFailure(req);
        return sendJson(res, 401, { ok: false, error: '账号或密码错误', code: 'INVALID_CREDENTIALS' });
      }
      if (user.disabled) {
        return sendJson(res, 403, { ok: false, error: '该账号已被禁用，请联系超级管理员', code: 'ACCOUNT_DISABLED' });
      }
      auth.clearLoginFailures(req);
      const sess = db.createAdminSession(user);
      db.addSyncLog('管理员登录', 'auth', user.username, 1, 'ok', '登录管理后台成功');
      return sendJson(
        res,
        200,
        {
          ok: true,
          user: {
            id: user.id,
            username: user.username,
            displayName: user.displayName || user.username,
            role: user.role || 'admin'
          }
        },
        { 'Set-Cookie': auth.buildSessionCookie(req, sess.token, sess.maxAgeSec) }
      );
    }

    if (method === 'POST' && pathname === '/api/auth/logout') {
      const cookies = auth.parseCookies(req);
      if (cookies[auth.SESSION_COOKIE_NAME]) {
        db.deleteAdminSession(cookies[auth.SESSION_COOKIE_NAME]);
      }
      return sendJson(res, 200, { ok: true }, { 'Set-Cookie': auth.buildClearSessionCookie(req) });
    }

    /* ---------- 公开前台商城接口 ---------- */
    if (method === 'GET' && pathname === '/api/shop/bootstrap') {
      return sendJson(res, 200, buildShopBootstrapPayload(getVisitorId(req, query)));
    }

    if (method === 'GET' && pathname === '/api/shop/products') {
      const page = Math.max(1, Math.floor(Number(query.page) || 1));
      const pageSize = Math.max(1, Math.min(60, Math.floor(Number(query.pageSize) || 24)));
      const { productIds: approvedProductIds } = db.listApprovedShopProductIds();
      const resPage = db.queryProducts({
        page,
        pageSize,
        onlyIds: approvedProductIds,
        shopNavId: query.navId || 0,
        shopSubName: query.subName || '',
        kw: query.q || query.kw || '',
        light: true
      });
      const items = resPage.items.map(toPublicShopProduct);
      return sendJson(res, 200, {
        ok: true,
        items,
        total: resPage.total,
        page: resPage.page,
        pageSize: resPage.pageSize,
        totalPages: resPage.totalPages
      });
    }

    const shopProdMatch = pathname.match(/^\/api\/shop\/products\/(\d+)$/);
    if (method === 'GET' && shopProdMatch) {
      const pid = Number(shopProdMatch[1]);
      const { productIdSet } = db.listApprovedShopProductIds();
      if (!productIdSet.has(pid)) {
        return sendJson(res, 404, { ok: false, error: '商品未上架或尚未審核通過' });
      }
      const prod = db.getProductById(pid);
      if (!prod) return sendJson(res, 404, { ok: false, error: '商品不存在或已下架' });
      return sendJson(res, 200, { ok: true, product: toPublicShopProduct(prod) });
    }

    if (method === 'GET' && pathname === '/api/shop/state') {
      const vid = getVisitorId(req, query);
      return sendJson(res, 200, { ok: true, shopState: vid ? db.getShopState(vid) : null });
    }

    if (method === 'PUT' && pathname === '/api/shop/state') {
      const vid = getVisitorId(req, query);
      if (!vid) return sendJson(res, 400, { error: '缺少访客标识' });
      const body = await readBody(req);
      const saved = db.saveShopState(vid, body || {});
      return sendJson(res, 200, { ok: true, shopState: saved });
    }

    if (method === 'GET' && pathname === '/api/shop/orders') {
      const vid = getVisitorId(req, query);
      return sendJson(res, 200, { ok: true, orders: vid ? db.listShopOrders(20, vid) : [] });
    }

    if (method === 'POST' && pathname === '/api/shop/orders') {
      const vid = getVisitorId(req, query);
      const body = await readBody(req);
      const order = db.createShopOrder(vid, body || {});
      return sendJson(res, 200, { ok: true, order });
    }

    if (method === 'POST' && pathname === '/api/shop/events') {
      const vid = getVisitorId(req, query);
      const body = await readBody(req);
      db.recordShopEvent(vid, body && body.event, body && body.params);
      return sendJson(res, 200, { ok: true });
    }

    /* ---------- 公开逛逛海淘推荐原型接口（供 /gght-reco/ 移动端原型实时读取） ---------- */
    if (method === 'GET' && pathname === '/api/gght-reco/public/summary') {
      return sendJson(res, 200, { ok: true, ...gghtReco.getSummary() });
    }
    if (method === 'GET' && pathname === '/api/gght-reco/public/search') {
      const resPage = gghtReco.queryProducts({
        kw: query.q || query.kw || '',
        domain: query.domain || 'all',
        page: 1,
        pageSize: Math.min(30, Math.max(1, Number(query.limit) || 15))
      });
      return sendJson(res, 200, { ok: true, items: resPage.items, total: resPage.total });
    }
    const pubRecoMatch = pathname.match(/^\/api\/gght-reco\/public\/product\/([^/]+)$/);
    if (method === 'GET' && pubRecoMatch) {
      const det = gghtReco.getProductDetail(decodeURIComponent(pubRecoMatch[1]));
      if (!det) return sendJson(res, 404, { ok: false, error: '该商品不在当前在售推荐池中' });
      return sendJson(res, 200, { ok: true, ...det });
    }

    /* ---------- 对外开放接口（供蜗牛购拉取已审核搭配套装，HMAC-SHA256 签名鉴权） ---------- */
    if (pathname === '/api/external/outfits' || pathname.startsWith('/api/external/outfits/')) {
      const t0 = Date.now();
      const rawIp = String(req.headers['x-forwarded-for'] || (req.socket && req.socket.remoteAddress) || '').split(',')[0].trim();
      const queryStr = urlObj.search ? urlObj.search.slice(1) : '';
      const replyExt = (status, code, errCode, message, body, appKeyVal, resultCount) => {
        db.addOpenApiLog({
          appKey: appKeyVal || '',
          method,
          path: pathname,
          queryStr,
          statusCode: status,
          errCode: code === 0 ? '' : String(message || errCode || ''),
          resultCount: resultCount || 0,
          latencyMs: Date.now() - t0,
          ip: rawIp
        });
        return sendJson(res, status, {
          code,
          errCode,
          message,
          body: body !== undefined ? body : null
        });
      };

      if (method !== 'GET') {
        return replyExt(405, 1, 405, 'METHOD_NOT_ALLOWED', null, '', 0);
      }

      const openCfg = db.getOpenApiConfig(true);
      const authRes = openApi.verifyExternalAuth(req, openCfg);
      if (!authRes.ok) {
        return replyExt(authRes.status, 1, authRes.status, authRes.message, null, authRes.appKey || '', 0);
      }

      const baseUrl = openApi.resolvePublicBaseUrl(req, openCfg);
      try {
        if (pathname === '/api/external/outfits/ping') {
          const cnt = openApi.getApprovedOutfitCount(openCfg);
          return replyExt(200, 0, 0, 'OK', {
            ok: true,
            appKey: authRes.appKey,
            serverTime: openApi.formatServerTime(),
            serverTimestamp: Math.floor(Date.now() / 1000),
            approvedOutfitCount: cnt
          }, authRes.appKey, cnt);
        }

        if (pathname === '/api/external/outfits' || pathname === '/api/external/outfits/list') {
          const data = openApi.queryExternalOutfits(query, baseUrl, openCfg);
          return replyExt(200, 0, 0, 'OK', data, authRes.appKey, data.content.length);
        }

        if (pathname === '/api/external/outfits/by-product') {
          const data = openApi.queryExternalOutfitsByProduct(query, baseUrl, openCfg);
          return replyExt(200, 0, 0, 'OK', data, authRes.appKey, data.content.length);
        }

        if (pathname === '/api/external/outfits/detail') {
          const idOrCode = query.id || query.code || '';
          const outfit = openApi.getExternalOutfitDetail(idOrCode, baseUrl, openCfg);
          if (!outfit) return replyExt(404, 1, 404, 'OUTFIT_NOT_FOUND', null, authRes.appKey, 0);
          return replyExt(200, 0, 0, 'OK', outfit, authRes.appKey, 1);
        }

        const detailMatch = pathname.match(/^\/api\/external\/outfits\/([^/]+)$/);
        if (detailMatch) {
          const idOrCode = decodeURIComponent(detailMatch[1]);
          const outfit = openApi.getExternalOutfitDetail(idOrCode, baseUrl, openCfg);
          if (!outfit) return replyExt(404, 1, 404, 'OUTFIT_NOT_FOUND', null, authRes.appKey, 0);
          return replyExt(200, 0, 0, 'OK', outfit, authRes.appKey, 1);
        }

        return replyExt(404, 1, 404, 'ENDPOINT_NOT_FOUND', null, authRes.appKey, 0);
      } catch (err) {
        const status = err && err.status ? err.status : 500;
        const msg = (err && err.errCode) ? `${err.errCode}: ${err.message}` : ((err && err.message) || 'QUERY_FAILED');
        return replyExt(status, 1, status, status >= 500 ? 'QUERY_FAILED' : msg, null, authRes.appKey, 0);
      }
    }

    /* ---------- 对外开放接口：供 Grok Bot 取「可投放」广告包、同步拍板指令与按产品 ID 回传数据（HMAC-SHA256 鉴权） ---------- */
    if (pathname === '/api/external/ad-packages' || pathname.startsWith('/api/external/ad-packages/')) {
      const t0 = Date.now();
      const rawIp = String(req.headers['x-forwarded-for'] || (req.socket && req.socket.remoteAddress) || '').split(',')[0].trim();
      const queryStr = urlObj.search ? urlObj.search.slice(1) : '';
      const replyGrok = (status, code, errCode, message, body, appKeyVal, resultCount) => {
        db.addOpenApiLog({
          appKey: appKeyVal || '',
          method,
          path: pathname,
          queryStr,
          statusCode: status,
          errCode: code === 0 ? '' : String(errCode || message || ''),
          resultCount: resultCount || 0,
          latencyMs: Date.now() - t0,
          ip: rawIp
        });
        return sendJson(res, status, {
          code,
          errCode,
          message,
          body: body !== undefined ? body : null
        });
      };

      const openCfg = db.getOpenApiConfig(true);
      const authRes = openApi.verifyExternalAuth(req, openCfg);
      if (!authRes.ok) {
        return replyGrok(authRes.status, 1, authRes.status, authRes.message, null, authRes.appKey || '', 0);
      }

      const baseUrl = openApi.resolvePublicBaseUrl(req, openCfg);
      try {
        // 1. Grok Bot 只拉取 status = 'ready' (可投放) 的成品交付包
        if (method === 'GET' && (pathname === '/api/external/ad-packages/ready' || pathname === '/api/external/ad-packages')) {
          const data = adAutomation.listReadyPackagesForGrok(db.getDb(), baseUrl, query);
          return replyGrok(200, 0, 0, 'OK', data, authRes.appKey, data.packages.length);
        }

        // 2. Grok Bot 轮询后台拍板台下发的启用/预算/出价/受众与关停指令
        if (method === 'GET' && pathname === '/api/external/ad-packages/commands') {
          const data = adAutomation.listPendingCommandsForGrok(db.getDb());
          return replyGrok(200, 0, 0, 'OK', data, authRes.appKey, data.commands.length);
        }

        // 3. Grok Bot 执行拍板指令后回执
        const cmdAckMatch = pathname.match(/^\/api\/external\/ad-packages\/commands\/([^/]+)\/ack$/);
        if (method === 'POST' && cmdAckMatch) {
          const body = await readBody(req);
          const data = adAutomation.ackCommandByGrok(db.getDb(), db, decodeURIComponent(cmdAckMatch[1]), body || {});
          return replyGrok(200, 0, 0, 'OK', data, authRes.appKey, 1);
        }

        // 4. STEP 7：按 product_id 回传 6 项投放成效指标（花费/曝光/点击/下单/购买金额/7日ROAS）
        if (method === 'POST' && pathname === '/api/external/ad-packages/metrics') {
          const body = await readBody(req);
          const data = adAutomation.ingestMetricsByProductId(db.getDb(), db, body || {});
          return replyGrok(200, 0, 0, 'OK', data, authRes.appKey, data.upsertedCount);
        }

        // 5. STEP 7：异常即时回告（广告被拒审等，不等日报当场写入系统报警）
        if (method === 'POST' && pathname === '/api/external/ad-packages/alerts') {
          const body = await readBody(req);
          const data = adAutomation.ingestExternalAlert(db.getDb(), db, body || {});
          return replyGrok(200, 0, 0, 'OK', data, authRes.appKey, 1);
        }

        // 6. Grok Bot 建广告前幂等领用加锁
        const claimMatch = pathname.match(/^\/api\/external\/ad-packages\/([^/]+)\/claim$/);
        if (method === 'POST' && claimMatch) {
          const body = await readBody(req);
          const data = adAutomation.claimReadyPackageForGrok(db.getDb(), decodeURIComponent(claimMatch[1]), body || {});
          return replyGrok(200, 0, 0, 'OK', data, authRes.appKey, 1);
        }

        // 6b. Grok Bot 上报建广告子阶段进度（领取 -> 建广告 -> 待回填）
        const progressMatch = pathname.match(/^\/api\/external\/ad-packages\/([^/]+)\/progress$/);
        if (method === 'POST' && progressMatch) {
          const body = await readBody(req);
          const data = adAutomation.reportBotBuildProgressForGrok(db.getDb(), decodeURIComponent(progressMatch[1]), body || {});
          return replyGrok(200, 0, 0, 'OK', data, authRes.appKey, 1);
        }

        // 7. Grok Bot 在 Meta 建好暂停状态广告后回填 Meta 广告 ID
        const metaCreatedMatch = pathname.match(/^\/api\/external\/ad-packages\/([^/]+)\/meta-created$/);
        if (method === 'POST' && metaCreatedMatch) {
          const body = await readBody(req);
          const data = adAutomation.reportMetaAdCreatedByGrok(db.getDb(), db, decodeURIComponent(metaCreatedMatch[1]), body || {});
          return replyGrok(200, 0, 0, 'OK', data, authRes.appKey, 1);
        }

        return replyGrok(404, 1, 404, 'ENDPOINT_NOT_FOUND', null, authRes.appKey, 0);
      } catch (err) {
        const status = err && err.status ? err.status : 500;
        const errCode = (err && err.errCode) || status;
        return replyGrok(status, 1, errCode, (err && err.message) || 'GROK_API_ERROR', null, authRes.appKey, 0);
      }
    }

    /* ---------- 以下所有接口均需管理端登录鉴权（或本机回环受限 MCP 内部令牌） ---------- */
    let adminSession = getAdminSessionFromReq(req);
    if (!adminSession && nanobotManager.verifyInternalMcpToken(req)) {
      const mcpAllowed = (
        pathname.startsWith('/api/internal/mcp/') ||
        pathname.startsWith('/api/raw-data/') ||
        pathname.startsWith('/api/gght-reco/') ||
        pathname.startsWith('/api/product-tests/') ||
        pathname.startsWith('/api/ad-automation/') ||
        pathname === '/api/products' ||
        pathname === '/api/paired-sets' ||
        pathname === '/api/orders' ||
        pathname === '/api/analytics' ||
        pathname === '/api/ai/recommend-plans'
      );
      if (!mcpAllowed) {
        return sendJson(res, 403, { error: 'MCP 内部令牌无权访问系统配置或账号接口' });
      }
      adminSession = { id: 0, username: 'nanobot-mcp', role: 'operator', isInternalMcp: true };
    }
    if (!adminSession) {
      return sendJson(res, 401, { error: '请先登录管理后台', code: 'AUTH_REQUIRED' });
    }

    if (method === 'GET' && pathname === '/api/internal/mcp/overview') {
      const analytics = db.getShopAnalytics();
      const rawDatasets = db.listRawDatasets();
      const pairedSets = db.listPairedSets();
      const approvedSets = pairedSets.filter((s) => (s.auditStatus || 'approved') === 'approved').length;
      const pendingSets = pairedSets.filter((s) => s.auditStatus === 'pending').length;
      const recoSummary = gghtReco.getSummaryFast();
      return sendJson(res, 200, {
        ok: true,
        productStats: db.getProductStats(),
        pairedSets: { total: pairedSets.length, approved: approvedSets, pending: pendingSets },
        adAutomation: db.getProductTestSummary(),
        shopOrders: {
          orderCount: analytics.orderCount,
          bundleOrderCount: analytics.bundleOrderCount,
          gmv: analytics.gmv
        },
        rawDatasets: rawDatasets.map((d) => ({
          key: d.categoryKey,
          name: d.categoryName,
          storedCount: d.storedCount,
          totalElements: d.totalElements
        })),
        gghtReco: recoSummary && recoSummary.meta ? {
          onSale: recoSummary.meta.stats && recoSummary.meta.stats.onSale,
          orders: recoSummary.meta.stats && recoSummary.meta.stats.orders,
          validation: recoSummary.meta.validation || null,
          tierStats: recoSummary.meta.tierStats || null,
          recomputedAt: recoSummary.meta.recomputedAt || ''
        } : null
      });
    }

    if (method === 'GET' && pathname === '/api/internal/mcp/raw-profit-analysis') {
      const kw = String(query.kw || '').trim();
      const limit = Math.min(30, Math.max(3, Number(query.limit) || 10));
      const allRes = db.queryRawData('order_profit', { kw, page: 1, pageSize: 5000, sort: 'profit_desc' });
      const items = (allRes.items || []).map((it) => it._computed || it);
      let orderAmtTotal = 0;
      let profitTotal = 0;
      let adUsdTotal = 0;
      let purchRmbTotal = 0;
      let logRmbTotal = 0;
      let whRmbTotal = 0;
      let profitOrders = 0;
      let lossOrders = 0;
      let zeroOrders = 0;
      const byMall = {};
      const byDay = {};
      for (const c of items) {
        const amt = Number(c.orderAmt) || 0;
        const prof = Number(c.profit) || 0;
        orderAmtTotal += amt;
        profitTotal += prof;
        adUsdTotal += Number(c.adCostUsd) || 0;
        purchRmbTotal += (Number(c.purchCostRmb) || 0) + (Number(c.purchShipRmb) || 0);
        logRmbTotal += Number(c.logCostRmb) || 0;
        whRmbTotal += Number(c.whCostRmb) || 0;
        if (prof > 0) profitOrders++;
        else if (prof < 0) lossOrders++;
        else zeroOrders++;

        const mall = c.mall || '未知商城';
        if (!byMall[mall]) byMall[mall] = { mall, orders: 0, orderAmtTwd: 0, profitTotal: 0, lossOrders: 0 };
        byMall[mall].orders++;
        byMall[mall].orderAmtTwd += amt;
        byMall[mall].profitTotal += prof;
        if (prof < 0) byMall[mall].lossOrders++;

        const day = String(c.orderTime || '').slice(0, 10) || '未知日期';
        if (!byDay[day]) byDay[day] = { date: day, orders: 0, orderAmtTwd: 0, profitTotal: 0, lossOrders: 0 };
        byDay[day].orders++;
        byDay[day].orderAmtTwd += amt;
        byDay[day].profitTotal += prof;
        if (prof < 0) byDay[day].lossOrders++;
      }
      const round2 = (v) => Math.round(v * 100) / 100;
      const slimOrder = (c) => ({
        orderNo: c.orderNo,
        orderTime: c.orderTime,
        mall: c.mall,
        status: c.status,
        orderAmtTwd: c.orderAmt,
        adCostUsd: c.adCostUsd,
        purchCostRmb: c.purchCostRmb,
        logCostRmb: c.logCostRmb,
        profit: c.profit,
        margin: c.margin
      });
      const sortedDesc = items.slice().sort((a, b) => (Number(b.profit) || 0) - (Number(a.profit) || 0));
      const sortedAsc = items.slice().sort((a, b) => (Number(a.profit) || 0) - (Number(b.profit) || 0));
      return sendJson(res, 200, {
        ok: true,
        filterKw: kw,
        totalOrders: items.length,
        profitOrders,
        lossOrders,
        zeroOrders,
        lossRatePct: items.length ? round2((lossOrders / items.length) * 100) : 0,
        orderAmtTwdTotal: round2(orderAmtTotal),
        profitTotal: round2(profitTotal),
        adCostUsdTotal: round2(adUsdTotal),
        purchCostRmbTotal: round2(purchRmbTotal),
        logCostRmbTotal: round2(logRmbTotal),
        whCostRmbTotal: round2(whRmbTotal),
        byMall: Object.values(byMall).map((m) => ({
          mall: m.mall,
          orders: m.orders,
          lossOrders: m.lossOrders,
          orderAmtTwd: round2(m.orderAmtTwd),
          profitTotal: round2(m.profitTotal)
        })).sort((a, b) => b.orders - a.orders),
        byDay: Object.values(byDay).map((d) => ({
          date: d.date,
          orders: d.orders,
          lossOrders: d.lossOrders,
          orderAmtTwd: round2(d.orderAmtTwd),
          profitTotal: round2(d.profitTotal)
        })).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 14),
        topProfitOrders: sortedDesc.slice(0, limit).map(slimOrder),
        topLossOrders: sortedAsc.filter((x) => (Number(x.profit) || 0) < 0).slice(0, limit).map(slimOrder)
      });
    }

    if (method === 'GET' && pathname === '/api/bootstrap') {
      return sendJson(res, 200, buildBootstrapPayload(adminSession));
    }

    if (method === 'GET' && pathname === '/api/settings') {
      return sendJson(res, 200, db.getWoniugouConfig(false));
    }

    if (method === 'PUT' && pathname === '/api/settings') {
      const body = await readBody(req);
      const updated = db.updateWoniugouConfig(body || {});
      const detail = updated.hasToken
        ? `已保存 HMAC-SHA256 凭据（App Key: ${updated.appKey}）· ${updated.mode === 'live' ? '实时直连' : '样本调试'}`
        : '当前未配置完整 App Key / App Secret，使用样本调试模式';
      db.addSyncLog('更新接口配置', updated.mode, updated.apiBase, 0, 'ok', detail);
      return sendJson(res, 200, { ok: true, settings: updated });
    }

    /* ---------- 管理端：对外开放套装接口配置 / 在线签名试调 / 调用日志 / 文档 ---------- */
    if (method === 'GET' && pathname === '/api/open-api/config') {
      const cfg = db.getOpenApiConfig(false);
      return sendJson(res, 200, {
        ok: true,
        openApiConfig: cfg,
        approvedOutfitCount: openApi.getApprovedOutfitCount(cfg),
        suggestedBaseUrl: openApi.resolvePublicBaseUrl(req, cfg)
      });
    }

    if (method === 'PUT' && pathname === '/api/open-api/config') {
      const body = await readBody(req);
      const result = db.updateOpenApiConfig(body || {});
      const cfg = result.config;
      const actionLbl = body && body.rotateSecret ? '重置对外接口密钥' : '更新对外开放接口配置';
      const detail = cfg.ready
        ? `已启用（App Key: ${cfg.appKey}${result.generatedSecret ? ' · 已生成新密钥' : ''}）`
        : (cfg.enabled ? '已启用但尚未配置 App Secret' : '已停用对外开放接口');
      db.addSyncLog(actionLbl, cfg.ready ? 'live' : 'off', '/api/external/outfits/*', 0, 'ok', detail);
      return sendJson(res, 200, {
        ok: true,
        openApiConfig: cfg,
        generatedSecret: result.generatedSecret || '',
        approvedOutfitCount: openApi.getApprovedOutfitCount(cfg),
        suggestedBaseUrl: openApi.resolvePublicBaseUrl(req, cfg)
      });
    }

    if (method === 'POST' && pathname === '/api/open-api/test') {
      const body = await readBody(req);
      const cfg = db.getOpenApiConfig(true);
      if (!cfg.enabled || !cfg.appKey || !cfg.appSecret) {
        return sendJson(res, 200, {
          ok: false,
          status: 403,
          error: !cfg.enabled ? '对外开放接口当前未启用，请先打开开关并保存配置' : '请先生成或填写 App Key 与 App Secret 并保存配置'
        });
      }
      const action = String((body && body.action) || 'list').trim();
      const baseUrl = openApi.resolvePublicBaseUrl(req, cfg);
      const ts = String(Math.floor(Date.now() / 1000));
      const nonce = crypto.randomUUID();
      const sign = openApi.signExternalRequest(cfg.appSecret, cfg.appKey, ts, nonce);
      const signingText = `${cfg.appKey}${ts}${nonce}`;
      const simHeaders = {
        'x-app-key': cfg.appKey,
        'x-timestamp': ts,
        'x-nonce': nonce,
        'x-sign': sign
      };
      const t0 = Date.now();
      const check = openApi.verifyExternalAuth({ headers: simHeaders }, cfg);
      let reqPath = '/api/external/outfits/list';
      const qsParams = new URLSearchParams();
      let payload = null;
      let status = 200;
      let errMsg = '';
      if (!check.ok) {
        status = check.status;
        errMsg = check.message;
        payload = { code: 1, errCode: check.status, message: check.message, body: null };
      } else {
        try {
          if (action === 'ping') {
            reqPath = '/api/external/outfits/ping';
            const cnt = openApi.getApprovedOutfitCount(cfg);
            payload = {
              code: 0,
              errCode: 0,
              message: 'OK',
              body: {
                ok: true,
                appKey: cfg.appKey,
                serverTime: openApi.formatServerTime(),
                serverTimestamp: Math.floor(Date.now() / 1000),
                approvedOutfitCount: cnt
              }
            };
          } else if (action === 'by-product') {
            reqPath = '/api/external/outfits/by-product';
            if (body.productId) qsParams.set('productId', String(body.productId).trim());
            if (body.outerProductId) qsParams.set('outerProductId', String(body.outerProductId).trim());
            if (body.color) qsParams.set('color', String(body.color).trim());
            if (body.limit) qsParams.set('limit', String(body.limit));
            const data = openApi.queryExternalOutfitsByProduct(body || {}, baseUrl, cfg);
            payload = { code: 0, errCode: 0, message: 'OK', body: data };
          } else if (action === 'detail') {
            const idOrCode = String(body.code || body.id || '').trim();
            reqPath = '/api/external/outfits/detail';
            if (idOrCode) qsParams.set('code', idOrCode);
            const outfit = openApi.getExternalOutfitDetail(idOrCode, baseUrl, cfg);
            if (!outfit) {
              status = 404;
              errMsg = 'OUTFIT_NOT_FOUND';
              payload = { code: 1, errCode: 404, message: 'OUTFIT_NOT_FOUND', body: null };
            } else {
              payload = { code: 0, errCode: 0, message: 'OK', body: outfit };
            }
          } else {
            reqPath = '/api/external/outfits/list';
            const pNum = Math.max(1, Number(body.page) || 1);
            const pSize = Math.max(1, Math.min(20, Number(body.pageSize) || 5));
            qsParams.set('page', String(pNum));
            qsParams.set('pageSize', String(pSize));
            if (body.productId) qsParams.set('productId', String(body.productId).trim());
            if (body.code) qsParams.set('code', String(body.code).trim());
            const data = openApi.queryExternalOutfits(Object.assign({}, body, { page: pNum, pageSize: pSize }), baseUrl, cfg);
            payload = { code: 0, errCode: 0, message: 'OK', body: data };
          }
        } catch (err) {
          status = (err && err.status) || 400;
          errMsg = (err && err.message) || 'QUERY_FAILED';
          payload = { code: 1, errCode: status, message: errMsg, body: null };
        }
      }
      const latencyMs = Date.now() - t0;
      const qs = qsParams.toString();
      const resultCnt = payload && payload.body
        ? (Array.isArray(payload.body.content) ? payload.body.content.length : (payload.body.id ? 1 : (payload.body.approvedOutfitCount || 0)))
        : 0;
      db.addOpenApiLog({
        appKey: `${cfg.appKey} (自测)`,
        method: 'GET',
        path: reqPath,
        queryStr: qs,
        statusCode: status,
        errCode: status === 200 ? '' : errMsg,
        resultCount: resultCnt,
        latencyMs,
        ip: '127.0.0.1'
      });
      return sendJson(res, 200, {
        ok: status === 200,
        status,
        latencyMs,
        error: errMsg,
        request: {
          method: 'GET',
          path: reqPath,
          url: `${baseUrl || ''}${reqPath}${qs ? '?' + qs : ''}`,
          signingText,
          headers: {
            'X-App-Key': cfg.appKey,
            'X-Timestamp': ts,
            'X-Nonce': nonce,
            'X-Sign': sign
          }
        },
        response: payload
      });
    }

    if (method === 'GET' && pathname === '/api/open-api/logs') {
      return sendJson(res, 200, { ok: true, logs: db.listOpenApiLogs(query.limit || 50) });
    }

    if (method === 'GET' && pathname === '/api/open-api/doc') {
      const docFile = path.join(ROOT_DIR, 'docs', 'API对接文档-对外搭配套装获取接口.md');
      const markdown = fs.existsSync(docFile) ? fs.readFileSync(docFile, 'utf8') : '# 暂无对接文档';
      return sendJson(res, 200, {
        ok: true,
        filename: 'API对接文档-对外搭配套装获取接口.md',
        markdown
      });
    }

    if (method === 'GET' && pathname === '/api/ai-config') {
      return sendJson(res, 200, { aiConfig: db.getAiRelayConfig(false) });
    }

    if (method === 'PUT' && pathname === '/api/ai-config') {
      const body = await readBody(req);
      const updated = db.updateAiRelayConfig(body || {});
      db.addSyncLog('更新AI中转站配置', updated.mode, updated.baseUrl, Object.keys(updated.scenes).length, 'ok', updated.enabled ? (updated.hasApiKey ? '已启用并保存各场景模型' : '已启用但尚未填写 API Key') : '已切回本地模拟模式');
      return sendJson(res, 200, { ok: true, aiConfig: updated });
    }

    if (method === 'POST' && pathname === '/api/ai-config/test') {
      const body = await readBody(req);
      const saved = db.getAiRelayConfig(true);
      const baseUrl = String(body.baseUrl || saved.baseUrl || '').trim().replace(/\/+$/, '');
      const apiKey = (typeof body.apiKey === 'string' && body.apiKey.trim()) ? body.apiKey.trim() : saved.apiKey;
      if (!baseUrl) return sendJson(res, 400, { ok: false, error: '请填写中转站 Base URL' });
      if (!apiKey) return sendJson(res, 400, { ok: false, error: '请先填写或保存中转站 API Key' });
      const t0 = Date.now();
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), Math.min(20000, saved.timeoutMs || 15000));
      try {
        const resp = await fetch(`${baseUrl}/models`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
          signal: ctrl.signal
        });
        clearTimeout(timer);
        const latencyMs = Date.now() - t0;
        const txt = await resp.text();
        let json = null;
        try { json = JSON.parse(txt); } catch (e) {}
        if (!resp.ok) {
          const msg = (json && json.error && (json.error.message || json.error)) || `HTTP ${resp.status}: ${txt.slice(0, 160)}`;
          db.updateAiRelayConfig({ lastTestedAt: db.nowIso(), lastTestStatus: `失败: ${msg}` });
          return sendJson(res, 200, { ok: false, latencyMs, error: String(msg), aiConfig: db.getAiRelayConfig(false) });
        }
        const rawList = Array.isArray(json && json.data)
          ? json.data
          : (Array.isArray(json && json.models) ? json.models : (Array.isArray(json) ? json : []));
        const modelCatalog = ai.buildModelCatalog(rawList, 2000);
        const list = modelCatalog.map((m) => m.id);
        const modelsByType = ai.groupModelsByType(modelCatalog);
        const statusMsg = `连接成功 · 共 ${list.length} 个模型（文本 ${modelsByType.chat.length} / 图像 ${modelsByType.image.length} / 其他 ${modelsByType.other.length}，${latencyMs}ms）`;
        const updated = db.updateAiRelayConfig({
          availableModels: list,
          availableModelMeta: modelCatalog,
          lastTestedAt: db.nowIso(),
          lastTestStatus: statusMsg
        });
        db.addSyncLog('测试AI中转站', 'live', baseUrl, list.length, 'ok', `耗时 ${latencyMs}ms，文本 ${modelsByType.chat.length} · 图像 ${modelsByType.image.length} · 其他 ${modelsByType.other.length}`);
        return sendJson(res, 200, { ok: true, latencyMs, models: list, modelCatalog, modelsByType, aiConfig: updated });
      } catch (err) {
        clearTimeout(timer);
        const latencyMs = Date.now() - t0;
        const msg = err.name === 'AbortError' ? '连接超时' : (err.message || '网络请求失败');
        db.updateAiRelayConfig({ lastTestedAt: db.nowIso(), lastTestStatus: `失败: ${msg}` });
        return sendJson(res, 200, { ok: false, latencyMs, error: msg, aiConfig: db.getAiRelayConfig(false) });
      }
    }

    if (method === 'POST' && pathname === '/api/ai/run') {
      const body = await readBody(req);
      const sceneKey = String(body.scene || 'batch_pair');
      const cfg = db.getAiRelayConfig(true);
      const scene = cfg.scenes[sceneKey];
      if (!scene) return sendJson(res, 400, { ok: false, error: `未知 AI 场景：${sceneKey}` });
      if (!cfg.enabled || !cfg.apiKey || !scene.enabled) {
        return sendJson(res, 200, {
          ok: true,
          mode: 'mock',
          scene: sceneKey,
          model: scene.model,
          message: !cfg.enabled ? 'AI 中转站未启用，当前走本地模拟输出' : (!scene.enabled ? '该场景已关闭 AI 调用，走本地模拟' : '未配置 API Key，当前走本地模拟输出')
        });
      }
      const prompt = String(body.prompt || '请用一句话确认模型连通性。');
      const t0 = Date.now();
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), cfg.timeoutMs || 30000);
      try {
        if (scene.type === 'image') {
          const refImgs = Array.isArray(body.referenceImages) ? body.referenceImages : [];
          const imgRes = await ai.callImageScene(cfg, sceneKey, prompt, `test_${sceneKey}`, { referenceImages: refImgs });
          clearTimeout(timer);
          return sendJson(res, 200, imgRes);
        }
        if (scene.type === 'embedding') {
          const embRes = await ai.callEmbeddingScene(cfg, [prompt]);
          clearTimeout(timer);
          const dim = embRes.ok && embRes.embeddings && embRes.embeddings[0] ? embRes.embeddings[0].length : 0;
          return sendJson(res, 200, {
            ok: embRes.ok,
            mode: embRes.mode,
            scene: sceneKey,
            model: scene.model,
            latencyMs: embRes.latencyMs || (Date.now() - t0),
            content: embRes.ok ? `Embedding 连通正常（向量维度：${dim}）` : '',
            error: embRes.error || ''
          });
        }
        if (scene.type === 'audio') {
          const ttsRes = await ai.callTtsScene(cfg, sceneKey, prompt || '門市嚴選現貨直發，點擊下方立即選購', `test_${sceneKey}`);
          clearTimeout(timer);
          return sendJson(res, 200, {
            ...ttsRes,
            content: ttsRes.ok ? `TTS 语音合成正常（${ttsRes.audioUrl}）` : ''
          });
        }
        if (scene.type === 'video') {
          const vidRes = await ai.callVideoScene(cfg, sceneKey, prompt || '9:16 vertical studio product showcase video', `test_${sceneKey}`);
          clearTimeout(timer);
          return sendJson(res, 200, {
            ...vidRes,
            content: vidRes.ok ? `视频生成正常（${vidRes.videoUrl}）` : ''
          });
        }
        const resp = await fetch(`${cfg.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: scene.model,
            temperature: scene.temperature != null ? scene.temperature : 0.7,
            messages: [{ role: 'user', content: prompt }]
          }),
          signal: ctrl.signal
        });
        clearTimeout(timer);
        const latencyMs = Date.now() - t0;
        const json = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          const msg = (json && json.error && (json.error.message || json.error)) || `HTTP ${resp.status}`;
          return sendJson(res, 200, { ok: false, mode: 'live', scene: sceneKey, model: scene.model, latencyMs, error: String(msg) });
        }
        const content = json.choices && json.choices[0] && json.choices[0].message ? json.choices[0].message.content : '';
        return sendJson(res, 200, { ok: true, mode: 'live', scene: sceneKey, model: scene.model, latencyMs, content });
      } catch (err) {
        clearTimeout(timer);
        return sendJson(res, 200, { ok: false, mode: 'live', scene: sceneKey, model: scene.model, latencyMs: Date.now() - t0, error: err.name === 'AbortError' ? '请求超时' : err.message });
      }
    }

    if (method === 'POST' && pathname === '/api/ai/recommend-plans') {
      const body = await readBody(req);
      const mainPid = Number(body.mainPid);
      let mainProduct = mainPid ? db.getProductById(mainPid) : null;
      if (!mainProduct) {
        const firstItems = db.queryProducts({ page: 1, pageSize: 1, light: false }).items;
        mainProduct = firstItems[0] || null;
      }
      if (!mainProduct) return sendJson(res, 404, { ok: false, error: '未找到主商品' });

      const scope = body.scope === 'list' ? 'list' : 'all';
      const strategy = ai.normalizeStrategy(body.strategy);
      const mode = ['hero', 'scope', 'manual', 'catalog'].includes(String(body.mode || '')) ? String(body.mode) : 'hero';
      const setSize = Math.max(2, Math.min(5, Math.floor(Number(body.setSize) || 3)));
      const aiConfig = db.getAiRelayConfig(true);
      const profileStats = db.getProductStyleProfileStats();
      const hasAnyEmbeddings = profileStats.embedded > 0;
      const disabledKeys = db.getDisabledCanonicalKeys();

      // Full-pool SQL scan (zero 120/40 truncation; supports 17k+ catalog in milliseconds)
      const poolQuery = db.queryMatchingCandidates({
        scope,
        listPids: Array.isArray(body.listPids) ? body.listPids : [],
        excludePid: mainProduct.id,
        onlyActive: true,
        excludeNonWearable: !outfitEngine.isNonWearableProduct(mainProduct),
        includeEmbedding: hasAnyEmbeddings
      });
      const coPairCounts = db.getCoPairBoostMap(mainProduct.id);
      const bundleCfg = db.getBundleCfg();
      const models = db.listModels();

      const result = await ai.recommendPlans({
        aiConfig,
        mainProduct,
        mainColor: body.mainColor || null,
        candidatePool: poolQuery.items,
        hydrateByIdsFn: (ids) => db.getProductsByIds(ids, { light: true }),
        coPairCounts,
        models,
        bundleCfg,
        style: String(body.style || 'commute'),
        strategy,
        attributeFilter: (body.attributeFilter && typeof body.attributeFilter === 'object') ? body.attributeFilter : null,
        stylePreference: String(body.stylePreference || '').trim().slice(0, 24),
        disabledKeys,
        mode,
        count: body.count != null ? Number(body.count) : 3,
        rate: Number(body.rate) || (bundleCfg && bundleCfg.bundle && Number(bundleCfg.bundle.rate)) || 0.8,
        setSize,
        scope: poolQuery.effectiveScope,
        skipSoldOut: body.skipSoldOut !== false,
        matchPrefSize: body.matchPrefSize !== false,
        useVision: Boolean(body.useVision)
      });
      const embBadge = result.embeddingUsed
        ? (result.embeddingMode === 'live' ? '+AI向量' : '+语义向量')
        : '';
      const statSummary = result.recallStats
        ? `全池 ${result.recallStats.scannedCount} 款 → 分槽召回 ${result.recallStats.recalledCount} 款 → 生成 ${(result.plans || []).length} 套`
        : `生成 ${(result.plans || []).length} 套方案`;
      db.addSyncLog('AI推荐套装方案', result.mode, `#${mainProduct.id} (${strategy})`, (result.plans || []).length, 'ok', result.notice || `${result.model || 'rule'}${result.visionUsed ? '+视觉' : ''}${embBadge} · ${statSummary}`);
      return sendJson(res, 200, result);
    }

    if (method === 'POST' && pathname === '/api/ai/batch-pair') {
      const body = await readBody(req);
      const scope = body.scope === 'list' ? 'list' : 'all';
      const strategy = ai.normalizeStrategy(body.strategy);
      const rawTargetIds = Array.isArray(body.productIds)
        ? body.productIds.map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 40)
        : [];
      const useFullCatalogTargets = Boolean(body.fullCatalogTargets) || !rawTargetIds.length;
      const mode = ['hero', 'scope', 'manual', 'catalog'].includes(String(body.mode || ''))
        ? String(body.mode)
        : (useFullCatalogTargets || scope === 'all' ? 'catalog' : 'scope');
      const setSize = Math.max(2, Math.min(5, Math.floor(Number(body.setSize) || 3)));
      const rawListPids = Array.isArray(body.listPids)
        ? body.listPids.map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 400)
        : [];

      if (scope === 'list' && rawListPids.length > 0 && rawListPids.length < 2) {
        return sendJson(res, 400, { ok: false, error: `「当前列表商品」仅 ${rawListPids.length} 款，不足以组成搭配套装，请放宽筛选或使用全库搭配` });
      }

      const hasAnyEmbeddings = db.getProductStyleProfileStats().embedded > 0;
      // Full-pool SQL scan across the entire catalog (zero per-page / 160-item truncation)
      const poolQuery = db.queryMatchingCandidates({
        scope,
        listPids: rawListPids,
        onlyActive: true,
        excludeNonWearable: false,
        includeEmbedding: hasAnyEmbeddings
      });
      const coPairCounts = db.getCoPairBoostMap(0);
      const usageMap = db.getActivePairedUsageMap({ genMode: mode });
      const models = db.listModels();
      const bundleCfg = db.getBundleCfg();
      const aiConfig = db.getAiRelayConfig(true);

      const rawTotal = body.totalCount != null
        ? Number(body.totalCount)
        : (body.countPerProduct != null ? Math.max(1, rawTargetIds.length) * Math.max(1, Number(body.countPerProduct)) : 3);
      const totalCount = Math.max(1, Math.min(30, Math.floor(rawTotal || 3)));

      let targets = [];
      if (!useFullCatalogTargets && rawTargetIds.length) {
        targets = db.getProductsByIds(rawTargetIds, { light: true }).slice(0, 40);
      } else {
        const allowMale = ai.hasEnabledMaleModel(models);
        const pickedTargetIds = pickFullCatalogTargetIds(poolQuery.items, {
          usageMap,
          allowMale,
          desiredCount: Math.max(36, Math.min(60, totalCount * 4))
        });
        targets = pickedTargetIds.length ? db.getProductsByIds(pickedTargetIds, { light: true }) : [];
      }
      if (!targets.length) {
        return sendJson(res, 400, { ok: false, error: '当前商品库暂无可参与穿搭搭配的商品，请先同步商品入库' });
      }

      let seqOffset = 0;
      const baseCode = db.nextPairCode();
      const baseNum = Number((baseCode.match(/DP-(\d+)/) || [0, 1001])[1]);
      const result = await ai.batchPairProducts({
        aiConfig,
        targets,
        scope: poolQuery.effectiveScope === 'all_fallback' ? 'all' : scope,
        listPids: rawListPids,
        candidatePool: poolQuery.items,
        hydrateByIdsFn: (ids) => db.getProductsByIds(ids, { light: true }),
        coPairCounts,
        models,
        bundleCfg,
        imageMode: body.imageMode || 'both',
        totalCount,
        setSize,
        strategy,
        mode,
        heroPid: body.heroPid ? Number(body.heroPid) : null,
        attributeFilter: (body.attributeFilter && typeof body.attributeFilter === 'object') ? body.attributeFilter : null,
        stylePreference: String(body.stylePreference || '').trim().slice(0, 24),
        disabledKeys: usageMap.disabledKeys,
        existingKeys: usageMap.existingKeys,
        initialItemUsed: usageMap.itemUsed,
        nextCodeFn: () => `DP-${baseNum + seqOffset++}`
      });

      const batchId = `batch_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
      const batchUsedKeys = new Set();
      const savedCreated = [];
      for (let i = 0; i < result.created.length; i++) {
        const saved = db.savePairedSetWithBatchDisambiguation(result.created[i], {
          batchId,
          batchIndex: i,
          usedKeys: batchUsedKeys
        });
        savedCreated.push(saved);
      }
      const scopeLogLbl = scope === 'list' ? '当前列表' : '全库商品';
      const batchEmbTag = result.embeddingUsed
        ? (result.embeddingMode === 'live' ? ' · AI向量召回' : ' · 本地语义向量')
        : '';
      db.addSyncLog(
        '批量生成搭配',
        result.mode,
        `${scopeLogLbl} · ${result.setSize || setSize}件套 · ${strategy}`,
        savedCreated.length,
        result.warnings.length ? 'partial' : 'ok',
        result.notice || (result.warnings.length ? result.warnings.slice(0, 2).join('；') : `从${scopeLogLbl}（${poolQuery.totalScanned} 款${batchEmbTag}）分槽海选并写入 ${savedCreated.length} 套（目标 ${totalCount} 套，批次 ${batchId.slice(-8)}）`)
      );
      return sendJson(res, 200, {
        ...result,
        batchId,
        created: savedCreated,
        ...loadPairedSetsWithProducts()
      });
    }

    if (method === 'POST' && pathname === '/api/ai/rename-outfit') {
      const body = await readBody(req);
      const pairedSets = db.listPairedSets();
      const existingRec = body.pairId ? pairedSets.find((r) => r.id === String(body.pairId)) : null;
      const mainPid = Number(body.mainPid || (existingRec && existingRec.mainPid));
      const matchPids = Array.isArray(body.matchPids)
        ? body.matchPids.map(Number).filter(Boolean)
        : (existingRec && Array.isArray(existingRec.matchPids) ? existingRec.matchPids.map(Number).filter(Boolean) : []);
      const allIds = [mainPid].concat(matchPids).filter((n) => Number.isInteger(n) && n > 0);
      if (!allIds.length) return sendJson(res, 400, { ok: false, error: '请提供有效的搭配套装或商品 ID' });

      const loaded = db.getProductsByIds(allIds, { light: true });
      const byId = new Map(loaded.map((p) => [Number(p.id), p]));
      const items = allIds.map((id) => byId.get(id)).filter(Boolean);
      const mainColor = body.mainColor || (existingRec && existingRec.mainColor) || null;
      const matchColors = body.matchColors || (existingRec && existingRec.matchColors) || {};
      const colorMap = Object.assign({}, matchColors);
      if (mainPid && mainColor) colorMap[mainPid] = mainColor;

      const aiConfig = db.getAiRelayConfig(true);
      const allowMale = ai.hasEnabledMaleModel(db.listModels());
      const outfitInput = {
        name: body.name != null ? String(body.name) : ((existingRec && existingRec.name) || ''),
        styleLabel: body.styleLabel != null ? String(body.styleLabel) : ((existingRec && existingRec.styleLabel) || ''),
        sceneTag: body.sceneTag != null ? String(body.sceneTag) : ((existingRec && existingRec.sceneTag) || '')
      };
      const renRes = await ai.renameOutfitAsSet({
        aiConfig,
        outfit: outfitInput,
        items,
        colorMap,
        allowMale
      });

      let updatedRec = existingRec;
      if (existingRec && body.persist !== false && renRes.ok && renRes.name) {
        if (adminSession.role === 'viewer') {
          return sendJson(res, 403, { ok: false, error: '只读账号无权保存套装改名' });
        }
        updatedRec = Object.assign({}, existingRec, {
          name: renRes.name,
          updatedAt: db.nowIso()
        });
        db.upsertPairedSet(updatedRec);
      }
      db.addSyncLog('套装化重命名', renRes.mode, existingRec ? existingRec.code : `#${mainPid}`, 1, 'ok', `${renRes.prevTitle || '原名'} → ${renRes.name}`);
      return sendJson(res, 200, {
        ...renRes,
        record: updatedRec,
        ...(existingRec && body.persist !== false ? loadPairedSetsWithProducts() : {})
      });
    }

    if (method === 'POST' && pathname === '/api/ai/visual-profiles/start') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权启动 VLM 视觉建档任务' });
      }
      const body = await readBody(req);
      const job = startVisualProfileJob({
        limit: body && body.limit ? Number(body.limit) : 20,
        force: Boolean(body && body.force),
        pids: Array.isArray(body && body.pids) ? body.pids : null,
        allowCreatePlanFallback: Boolean(body && body.allowCreatePlanFallback),
        actor: adminSession.username
      });
      return sendJson(res, 200, {
        ok: true,
        job,
        stats: db.getProductStyleProfileStats()
      });
    }

    if (method === 'GET' && pathname === '/api/ai/visual-profiles/status') {
      return sendJson(res, 200, {
        ok: true,
        job: getVisualProfileJobSnapshot(),
        stats: db.getProductStyleProfileStats()
      });
    }

    if (method === 'POST' && pathname === '/api/ai/visual-profiles/cancel') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权停止 VLM 视觉建档任务' });
      }
      const job = cancelVisualProfileJob();
      return sendJson(res, 200, {
        ok: true,
        job,
        stats: db.getProductStyleProfileStats()
      });
    }

    if (method === 'GET' && pathname === '/api/products/profile-stats') {
      return sendJson(res, 200, {
        ok: true,
        stats: db.getProductStyleProfileStats(),
        job: getEmbeddingJobSnapshot(),
        visualJob: getVisualProfileJobSnapshot()
      });
    }

    if (method === 'POST' && pathname === '/api/products/rebuild-profiles') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权执行重建操作' });
      }
      const summary = db.rebuildAllProductStyleProfiles(null, { onlyMissing: false });
      db.addSyncLog('重建穿搭画像', 'local', `全库 ${summary.scannedCount} 款`, summary.updatedCount, 'ok', `已刷新 ${summary.updatedCount} 款商品部位/季节/风格/色系画像与库存缓存`);
      return sendJson(res, 200, {
        ok: true,
        summary,
        stats: db.getProductStyleProfileStats()
      });
    }

    if (method === 'POST' && pathname === '/api/ai/index-embeddings/start') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权启动向量补建任务' });
      }
      const body = await readBody(req);
      const job = startEmbeddingIndexJob({
        mode: String((body && body.mode) || 'auto'),
        force: Boolean(body && body.force),
        onlyMissing: Boolean(body && body.onlyMissing),
        maxCount: body && body.maxCount ? Number(body.maxCount) : 0,
        actor: adminSession.username,
        silent: false
      });
      return sendJson(res, 200, {
        ok: true,
        job,
        stats: db.getProductStyleProfileStats()
      });
    }

    if (method === 'GET' && pathname === '/api/ai/index-embeddings/status') {
      return sendJson(res, 200, {
        ok: true,
        job: getEmbeddingJobSnapshot(),
        stats: db.getProductStyleProfileStats()
      });
    }

    if (method === 'POST' && pathname === '/api/ai/index-embeddings/cancel') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权停止向量补建任务' });
      }
      const job = cancelEmbeddingIndexJob();
      return sendJson(res, 200, {
        ok: true,
        job,
        stats: db.getProductStyleProfileStats()
      });
    }

    if (method === 'POST' && pathname === '/api/ai/index-embeddings') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权执行向量索引构建' });
      }
      const body = await readBody(req);
      const batchLimit = Math.max(1, Math.min(300, Math.floor(Number(body && body.limit) || 50)));
      const reqMode = String((body && body.mode) || 'auto').toLowerCase();
      const force = Boolean(body && body.force);
      const aiConfig = db.getAiRelayConfig(true);
      const { mode: effectiveMode, model: targetModel } = resolveEffectiveEmbeddingTarget(reqMode, aiConfig);
      const queryOpts = {
        force,
        onlyMissing: !force && effectiveMode === 'local',
        targetModel
      };
      const pending = db.listProductsMissingEmbeddings(batchLimit, queryOpts);
      if (!pending.length) {
        return sendJson(res, 200, {
          ok: true,
          mode: effectiveMode,
          model: targetModel,
          indexedCount: 0,
          remainingEstimate: 0,
          stats: db.getProductStyleProfileStats(),
          message: '全库穿戴商品已完成向量索引'
        });
      }
      const t0 = Date.now();
      let entries = [];
      let modelUsed = targetModel;
      let latencyMs = 0;
      if (effectiveMode === 'local') {
        entries = pending.map((p) => ({
          id: p.id,
          embedding: outfitEngine.computeProductLocalVector(p),
          model: targetModel
        }));
        latencyMs = Date.now() - t0;
      } else {
        const texts = pending.map((p) => outfitEngine.buildProductEmbeddingText(p));
        const embRes = await ai.callEmbeddingScene(aiConfig, texts);
        if (!embRes.ok) {
          return sendJson(res, 200, {
            ok: false,
            mode: 'live',
            error: embRes.error || '向量化失败',
            stats: db.getProductStyleProfileStats()
          });
        }
        modelUsed = embRes.model || targetModel;
        latencyMs = embRes.latencyMs || (Date.now() - t0);
        entries = pending.map((p, idx) => ({ id: p.id, embedding: embRes.embeddings[idx], model: modelUsed })).filter((e) => Array.isArray(e.embedding));
      }
      const saved = db.saveProductEmbeddingsBatch(entries, modelUsed);
      const stats = db.getProductStyleProfileStats();
      const remainingEstimate = db.countProductsPendingEmbeddings(queryOpts);
      db.addSyncLog('构建商品向量', effectiveMode, modelUsed, saved, 'ok', `已为 ${saved} 款商品生成互补召回向量（累计 ${stats.embeddedWearable}/${stats.wearableTotal}）`);
      return sendJson(res, 200, {
        ok: true,
        mode: effectiveMode,
        model: modelUsed,
        latencyMs,
        indexedCount: saved,
        remainingEstimate,
        stats
      });
    }

    if (method === 'POST' && pathname === '/api/ai/generate-outfit-images') {
      const body = await readBody(req);
      const allProducts = db.listAllProducts();
      const byId = new Map(allProducts.map((p) => [p.id, p]));
      const pairedSets = db.listPairedSets();
      const existingRec = body.pairId ? pairedSets.find((r) => r.id === String(body.pairId)) : null;

      const mainPid = Number(body.mainPid || (existingRec && existingRec.mainPid));
      const mainProduct = byId.get(mainPid);
      if (!mainProduct) return sendJson(res, 404, { ok: false, error: '未找到主商品，无法加载商品参考图' });

      const matchPids = Array.isArray(body.matchPids)
        ? body.matchPids.map(Number).filter((id) => id !== mainPid && byId.has(id))
        : (existingRec && Array.isArray(existingRec.matchPids) ? existingRec.matchPids.map(Number).filter((id) => byId.has(id)) : []);
      const matchProducts = matchPids.map((id) => byId.get(id)).filter(Boolean);
      const mainColor = body.mainColor || (existingRec && existingRec.mainColor) || ai.defaultColorOf(mainProduct);
      const matchColors = body.matchColors || (existingRec && existingRec.matchColors) || {};

      const models = db.listModels();
      const outfitGender = ai.resolveOutfitGender(mainProduct, matchProducts);
      const allowMale = ai.hasEnabledMaleModel(models);
      const isModelGenderMatch = (m) => {
        if (!m || !m.enabled) return false;
        if (outfitGender === 'female') return m.gender === '女';
        if (outfitGender === 'male') return allowMale ? m.gender === '男' : m.gender === '女';
        return m.gender === '女' || m.gender === '中性';
      };
      let modelProfile = null;
      if (body.modelId) modelProfile = models.find((m) => m.id === String(body.modelId)) || null;
      if (!modelProfile && existingRec && existingRec.matchedModel && existingRec.matchedModel.code) {
        const prevMod = models.find((m) => m.code === existingRec.matchedModel.code) || null;
        if (prevMod && isModelGenderMatch(prevMod)) modelProfile = prevMod;
      }
      if (!modelProfile) modelProfile = ai.pickModelForProduct(models, mainProduct, matchProducts);

      const imageMode = body.imageMode === 'flatlay' || body.imageMode === 'model'
        ? body.imageMode
        : (existingRec && Array.isArray(existingRec.genImages) && existingRec.genImages.length === 1 ? existingRec.genImages[0] : 'both');

      const aiConfig = db.getAiRelayConfig(true);
      const genRes = await ai.generateOutfitImages({
        aiConfig,
        mainProduct,
        mainColor,
        matchProducts,
        matchColors,
        modelProfile,
        imageMode,
        imgSuffix: existingRec ? `_${existingRec.code || existingRec.id.slice(-4)}` : '_edit',
        labelPrefix: existingRec ? `${existingRec.code || existingRec.name} ` : `#${mainPid} `
      });

      let updatedRec = existingRec;
      if (existingRec && genRes.ok) {
        const nextGenImages = Array.isArray(existingRec.genImages) ? existingRec.genImages.slice() : [];
        if (genRes.generatedFlatlay && !nextGenImages.includes('flatlay')) nextGenImages.push('flatlay');
        if (genRes.generatedModelLook && !nextGenImages.includes('model')) nextGenImages.push('model');
        const nextMatchedModel = modelProfile
          ? { code: modelProfile.code || '', name: modelProfile.name, region: modelProfile.region || '台湾', gender: modelProfile.gender, ageGroup: modelProfile.ageGroup }
          : existingRec.matchedModel;
        updatedRec = {
          ...existingRec,
          genImages: nextGenImages.length ? nextGenImages : ['model'],
          flatlayUrl: genRes.generatedFlatlay ? genRes.flatlayUrl : existingRec.flatlayUrl,
          modelLookUrl: genRes.generatedModelLook ? genRes.modelLookUrl : existingRec.modelLookUrl,
          matchedModel: nextMatchedModel,
          aiMode: 'live',
          isMock: false,
          aiNote: [existingRec.aiNote || '', genRes.notes.join(' / ')].filter(Boolean).join(' · ').slice(0, 260)
        };
        db.upsertPairedSet(updatedRec);
        if (updatedRec.isLive && genRes.generatedModelLook && genRes.modelLookUrl) {
          const bCfg = db.getBundleCfg();
          const lookKey = [mainPid].concat(matchPids).sort((a, b) => a - b).join('_');
          bCfg.outfitLooks = Object.assign({}, bCfg.outfitLooks || {}, { [lookKey]: genRes.modelLookUrl });
          db.saveBundleCfg(bCfg);
        }
      }

      db.addSyncLog(
        '参考原图生图',
        genRes.mode,
        existingRec ? `${existingRec.code} (#${mainPid})` : `#${mainPid}`,
        genRes.refCount || 0,
        genRes.ok ? (genRes.warnings.length ? 'partial' : 'ok') : 'error',
        genRes.ok
          ? (genRes.notes.join('；') || `已上传 ${genRes.refCount} 张参考图生成搭配图`)
          : (genRes.warnings.join('；') || '参考原图生图失败')
      );

      return sendJson(res, 200, {
        ...genRes,
        record: updatedRec,
        ...loadPairedSetsWithProducts()
      });
    }

    if (method === 'POST' && pathname === '/api/ai/generate-model') {
      const body = await readBody(req);
      const aiConfig = db.getAiRelayConfig(true);
      const result = await ai.generateModelProfile({
        aiConfig,
        input: body || {},
        existingModels: db.listModels()
      });
      db.addSyncLog('AI生成模特档案', result.mode, result.profile.name, 1, 'ok', result.notice || `模型 ${result.personaModel || 'rule'} 生成完成`);
      return sendJson(res, 200, result);
    }

    if (method === 'POST' && pathname === '/api/woniugou/test') {
      const body = await readBody(req);
      const saved = db.getWoniugouConfig(true);
      const testCfg = {
        apiBase: (body && typeof body.apiBase === 'string' && body.apiBase.trim()) ? body.apiBase.trim() : saved.apiBase,
        appKey: (body && typeof body.appKey === 'string' && body.appKey.trim()) ? body.appKey.trim() : saved.appKey,
        appSecret: (body && typeof body.appSecret === 'string' && body.appSecret.trim()) ? body.appSecret.trim() : saved.appSecret
      };
      try {
        const resTest = await woniugou.testConnection(testCfg);
        if (body.syncCategories !== false && resTest.dictionaries) {
          db.saveDictionaries(resTest.dictionaries);
        }
        db.addSyncLog(
          '测试蜗牛购接口',
          'live',
          resTest.apiBase,
          resTest.nodeCount,
          'ok',
          `连通成功（${resTest.latencyMs}ms）· 一级分类 ${resTest.rootCount} · 全部类目 ${resTest.nodeCount} · 在售商品 ${resTest.totalProducts}`
        );
        return sendJson(res, 200, {
          ok: true,
          apiBase: resTest.apiBase,
          latencyMs: resTest.latencyMs,
          rootCount: resTest.rootCount,
          nodeCount: resTest.nodeCount,
          totalProducts: resTest.totalProducts,
          ...db.getDictionaries()
        });
      } catch (err) {
        db.addSyncLog('测试蜗牛购接口', 'live', woniugou.normalizeBaseUrl(testCfg.apiBase), 0, 'error', err.message || '连接失败');
        return sendJson(res, 200, {
          ok: false,
          error: err.message || '连接失败',
          remoteCode: err.remoteCode || '',
          status: err.status || 502
        });
      }
    }

    if (method === 'GET' && pathname === '/api/woniugou/dictionaries') {
      return sendJson(res, 200, db.getDictionaries());
    }

    if (method === 'POST' && pathname === '/api/woniugou/dictionaries/sync') {
      const cfg = db.getWoniugouConfig(true);
      const result = await woniugou.syncDictionaries(cfg);
      db.saveDictionaries(result.dictionaries);
      const counts = {
        organizes: (result.dictionaries.organizes || []).length,
        category_tree: (result.dictionaries.category_tree || []).length,
        category_nodes: result.nodeCount || woniugou.countCategoryNodes(result.dictionaries.category_tree || []),
        scopes: (result.dictionaries.scopes || []).length,
        dpa_groups: (result.dictionaries.dpa_groups || []).length,
        purchase_groups: (result.dictionaries.purchase_groups || []).length
      };
      db.addSyncLog(
        '同步分类树',
        result.mode,
        '/api/external/product/categories',
        counts.category_nodes,
        'ok',
        `一级分类 ${counts.category_tree} 个 · 全部类目节点 ${counts.category_nodes} 个`
      );
      return sendJson(res, 200, {
        ok: true,
        mode: result.mode,
        rootCount: counts.category_tree,
        nodeCount: counts.category_nodes,
        counts,
        ...db.getDictionaries()
      });
    }

    if (method === 'GET' && pathname === '/api/woniugou/products') {
      const cfg = db.getWoniugouConfig(true);
      const dict = db.getDictionaries().dictionaries;
      const result = await woniugou.listProducts(cfg, query, dict.category_tree);
      const content = Array.isArray(result && result.content) ? result.content : [];
      const pulledMap = db.getPulledIdMap(content.map((x) => x && x.id));
      result.content = content.map((item) => Object.assign({}, item, {
        isPulled: Boolean(pulledMap[Number(item.id)]),
        pulledAt: pulledMap[Number(item.id)] || ''
      }));
      result.pulledMap = pulledMap;
      return sendJson(res, 200, result);
    }

    const wnDetailMatch = pathname.match(/^\/api\/woniugou\/products\/(\d+)$/);
    if (method === 'GET' && wnDetailMatch) {
      const cfg = db.getWoniugouConfig(true);
      const dict = db.getDictionaries().dictionaries;
      const result = await woniugou.getProductDetail(cfg, wnDetailMatch[1], dict.category_tree);
      return sendJson(res, 200, result);
    }

    if (method === 'POST' && pathname === '/api/woniugou/products/pull') {
      const body = await readBody(req);
      const rawIds = Array.isArray(body.ids)
        ? body.ids
        : (typeof body.ids === 'string' ? body.ids.split(/[\s,，;；]+/) : []);
      const ids = rawIds.map((x) => Number(String(x || '').trim())).filter((n) => Number.isInteger(n) && n > 0);
      const addToExt = Boolean(body.addToExt);
      if (!ids.length) return sendJson(res, 400, { error: '请提供至少一个合法的商品 ID' });

      const cfg = db.getWoniugouConfig(true);
      const dict = db.getDictionaries().dictionaries;
      const batchRes = await woniugou.getProductsByIds(cfg, ids, dict.category_tree);
      const effectiveMode = batchRes.mode;
      const writeRes = db.upsertProductsBatch(batchRes.products || [], {
        inExtLib: addToExt ? true : undefined,
        isMock: effectiveMode !== 'live'
      });
      const pulled = writeRes.savedIds;
      const failed = writeRes.failed.slice();
      for (const missId of (batchRes.missingIds || [])) {
        failed.push({
          id: missId,
          error: effectiveMode === 'live'
            ? '蜗牛购线上未找到该已上架商品（对外接口仅返回 status=10 的上架商品）'
            : '样本库中未找到该商品 ID'
        });
      }

      db.addSyncLog(
        '拉取商品入库',
        effectiveMode,
        pulled.slice(0, 6).map((x) => '#' + x).join(', ') + (pulled.length > 6 ? ' ...' : ''),
        pulled.length,
        failed.length ? (pulled.length ? 'partial' : 'error') : 'ok',
        failed.length
          ? `成功 ${pulled.length}，未命中/失败 ${failed.length}: ${failed[0].error}`
          : `成功写入 SQLite ${pulled.length} 款（含 SKU、规格、详情图与采购价）`
      );
      if (pulled.length > 0) {
        tryStartAutoEmbeddingBackfill('auto-pull');
      }
      return sendJson(res, 200, {
        ok: pulled.length > 0 || failed.length === 0,
        mode: effectiveMode,
        pulled,
        failed,
        productStats: db.getProductStats(),
        productCategories: db.listProductCategories(),
        bootstrap: buildBootstrapPayload(adminSession)
      });
    }

    if (method === 'POST' && pathname === '/api/woniugou/sync/start') {
      const body = await readBody(req);
      const cfg = db.getWoniugouConfig(true);
      const dict = db.getDictionaries().dictionaries;
      const job = startWoniugouSyncJob({
        cfg,
        categoryTree: dict.category_tree,
        query: {
          categoryId: body && body.categoryId,
          title: body && body.title,
          outerProductId: body && body.outerProductId,
          productId: body && body.productId
        },
        scopeLabel: body && body.scopeLabel,
        addToExt: Boolean(body && body.addToExt),
        maxPages: body && body.maxPages ? Number(body.maxPages) : 0,
        actor: adminSession.username
      });
      return sendJson(res, 200, { ok: true, job, productStats: db.getProductStats() });
    }

    if (method === 'GET' && pathname === '/api/woniugou/sync/status') {
      const job = getSyncJobSnapshot();
      const finished = job && job.status !== 'running';
      return sendJson(res, 200, {
        ok: true,
        job,
        productStats: db.getProductStats(),
        productCategories: finished ? db.listProductCategories() : undefined
      });
    }

    if (method === 'POST' && pathname === '/api/woniugou/sync/cancel') {
      const job = cancelWoniugouSyncJob();
      return sendJson(res, 200, { ok: true, job, productStats: db.getProductStats() });
    }

    if (method === 'GET' && pathname === '/api/woniugou/updown-logs') {
      const cfg = db.getWoniugouConfig(true);
      const logs = await woniugou.getUpDownLogs(cfg, query);
      return sendJson(res, 200, logs);
    }

    if (method === 'GET' && pathname === '/api/products') {
      const page = Math.max(1, Math.floor(Number(query.page) || 1));
      const pageSize = Math.max(1, Math.min(200, Math.floor(Number(query.pageSize) || 30)));
      const resPage = db.queryProducts({
        page,
        pageSize,
        source: query.source || 'all',
        cat1: query.cat1 || 'all',
        cat2: query.cat2 || 'all',
        cat3: query.cat3 || 'all',
        inExtLib: query.inExtLib,
        kw: query.kw || query.q || '',
        light: query.light !== '0'
      });
      return sendJson(res, 200, {
        ok: true,
        items: resPage.items,
        products: resPage.items,
        total: resPage.total,
        page: resPage.page,
        pageSize: resPage.pageSize,
        totalPages: resPage.totalPages,
        stats: db.getProductStats(),
        categories: db.listProductCategories()
      });
    }

    if (method === 'POST' && pathname === '/api/products/bulk-delete') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权删除商品或搭配数据' });
      }
      const body = await readBody(req);
      const mode = String((body && body.mode) || (Array.isArray(body && body.ids) ? 'ids' : '')).trim();
      if (!['ids', 'legacy', 'native', 'all'].includes(mode)) {
        return sendJson(res, 400, { ok: false, error: '无效的批量删除模式（支持 ids / legacy / native / all）' });
      }
      if (mode === 'all' && adminSession.role && adminSession.role !== 'admin') {
        return sendJson(res, 403, { ok: false, error: '仅超级管理员可执行全量清空操作' });
      }
      const ids = mode === 'ids'
        ? (Array.isArray(body && body.ids) ? body.ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0)
        : [];
      if (mode === 'ids' && !ids.length) {
        return sendJson(res, 400, { ok: false, error: '请先选择至少 1 款需要删除的商品' });
      }
      const delRes = db.deleteProductsCascade({
        mode,
        ids,
        purgeOrphanPairedSets: mode === 'legacy' || mode === 'all'
      });
      return sendJson(res, 200, {
        ok: true,
        ...delRes,
        stats: db.getProductStats(),
        categories: db.listProductCategories(),
        extLibPids: db.listExtLibPids(500),
        ...loadPairedSetsWithProducts(),
        bundleCfg: db.getBundleCfg()
      });
    }

    const extMatch = pathname.match(/^\/api\/products\/(\d+)\/ext$/);
    if (method === 'PATCH' && extMatch) {
      const body = await readBody(req);
      db.setProductExtLib(extMatch[1], Boolean(body.inExtLib));
      return sendJson(res, 200, { ok: true, stats: db.getProductStats() });
    }

    const singleProdMatch = pathname.match(/^\/api\/products\/(\d+)$/);
    if (singleProdMatch) {
      if (method === 'GET') {
        const prod = db.getProductById(singleProdMatch[1]);
        if (!prod) return sendJson(res, 404, { ok: false, error: '本地商品库未找到该商品' });
        return sendJson(res, 200, { ok: true, product: prod });
      }
      if (method === 'DELETE') {
        if (adminSession.role === 'viewer') {
          return sendJson(res, 403, { ok: false, error: '只读账号无权删除商品或搭配数据' });
        }
        const delRes = db.deleteProduct(singleProdMatch[1]);
        return sendJson(res, 200, {
          ok: true,
          ...delRes,
          stats: db.getProductStats(),
          categories: db.listProductCategories(),
          extLibPids: db.listExtLibPids(500),
          ...loadPairedSetsWithProducts(),
          bundleCfg: db.getBundleCfg()
        });
      }
    }

    if (method === 'GET' && pathname === '/api/paired-sets') {
      return sendJson(res, 200, { ok: true, ...loadPairedSetsWithProducts() });
    }
    if (method === 'POST' && pathname === '/api/paired-sets') {
      const body = await readBody(req);
      if (body && body.strictUnique) {
        const saved = db.savePairedSetWithBatchDisambiguation(body, { strictUnique: true });
        return sendJson(res, 200, { ok: true, id: saved.id, canonicalKey: saved.canonicalKey, ...loadPairedSetsWithProducts() });
      }
      db.upsertPairedSet(body);
      return sendJson(res, 200, { ok: true, id: body.id, ...loadPairedSetsWithProducts() });
    }
    if (method === 'POST' && pathname === '/api/paired-sets/bulk-approve') {
      const body = await readBody(req);
      db.bulkApprovePending(body.ids);
      return sendJson(res, 200, { ok: true, ...loadPairedSetsWithProducts() });
    }
    if (method === 'POST' && pathname === '/api/paired-sets/bulk-rate') {
      const body = await readBody(req);
      const result = db.bulkUpdatePairedSetRate(body && body.ids, body && body.rate, {
        scope: body && body.scope,
        updateDefaultRate: Boolean(body && body.updateDefaultRate)
      });
      return sendJson(res, 200, { ok: true, ...result, ...loadPairedSetsWithProducts() });
    }
    const pairMatch = pathname.match(/^\/api\/paired-sets\/([^/]+)$/);
    if (pairMatch) {
      if (method === 'PUT') {
        const body = await readBody(req);
        body.id = decodeURIComponent(pairMatch[1]);
        db.upsertPairedSet(body);
        return sendJson(res, 200, { ok: true, ...loadPairedSetsWithProducts() });
      }
      if (method === 'DELETE') {
        db.deletePairedSet(decodeURIComponent(pairMatch[1]));
        return sendJson(res, 200, { ok: true });
      }
    }

    if (method === 'GET' && pathname === '/api/models') {
      return sendJson(res, 200, { models: db.listModels() });
    }
    if (method === 'POST' && pathname === '/api/models') {
      const body = await readBody(req);
      body.photo = String(body.photo || '').trim();
      if (/^data:image\//i.test(body.photo)) {
        body.photo = ai.saveBase64Image(body.photo, 'model_ref');
      }
      db.upsertModel(body);
      return sendJson(res, 200, { ok: true, id: body.id, photo: body.photo });
    }
    const modelMatch = pathname.match(/^\/api\/models\/([^/]+)$/);
    if (modelMatch) {
      if (method === 'PUT') {
        const body = await readBody(req);
        body.id = decodeURIComponent(modelMatch[1]);
        body.photo = String(body.photo || '').trim();
        if (/^data:image\//i.test(body.photo)) {
          body.photo = ai.saveBase64Image(body.photo, 'model_ref');
        }
        db.upsertModel(body);
        return sendJson(res, 200, { ok: true, photo: body.photo });
      }
      if (method === 'DELETE') {
        db.deleteModel(decodeURIComponent(modelMatch[1]));
        return sendJson(res, 200, { ok: true });
      }
    }

    if (method === 'GET' && pathname === '/api/bundle-config') {
      return sendJson(res, 200, { bundleCfg: db.getBundleCfg(), publishedAt: db.getPublishedAt() });
    }
    if (method === 'PUT' && pathname === '/api/bundle-config') {
      const body = await readBody(req);
      const fromListId = body && body.fromListId ? String(body.fromListId) : '';
      const cfg = Object.assign({}, body || {});
      delete cfg.fromListId;
      const saved = db.saveBundleCfgAndPublish(cfg, fromListId);
      db.addSyncLog('发布前台配置', 'live', fromListId || (saved.bundle && saved.bundle.name) || 'bundle_cfg', 1, 'ok', '已事务写入 SQLite 并同步前台商城');
      return sendJson(res, 200, {
        ok: true,
        bundleCfg: saved,
        ...loadPairedSetsWithProducts(),
        publishedAt: db.getPublishedAt()
      });
    }

    if (method === 'GET' && pathname === '/api/sync-logs') {
      return sendJson(res, 200, { logs: db.getSyncLogs(50) });
    }

    if (method === 'GET' && pathname === '/api/admin/orders') {
      const orders = db.listShopOrders(Number(query.limit) || 100);
      return sendJson(res, 200, { ok: true, orders });
    }

    if (method === 'GET' && pathname === '/api/admin/analytics') {
      return sendJson(res, 200, { ok: true, ...db.getShopAnalytics() });
    }

    if (method === 'GET' && pathname === '/api/admin/users') {
      const canManageUsers = adminSession.role === 'admin';
      const users = canManageUsers
        ? db.listAdminUsers()
        : [db.getAdminUserById(adminSession.userId)].filter(Boolean);
      return sendJson(res, 200, { ok: true, canManageUsers, users });
    }

    if (method === 'POST' && pathname === '/api/admin/users') {
      if (adminSession.role !== 'admin') {
        return sendJson(res, 403, { error: '仅超级管理员可新增后台用户' });
      }
      const body = await readBody(req);
      const created = db.createAdminUser(body || {});
      db.addSyncLog('新增用户', 'auth', created.username, 1, 'ok', `角色：${created.role}，操作人：${adminSession.username}`);
      return sendJson(res, 200, { ok: true, user: created, users: db.listAdminUsers() });
    }

    const adminUserPwdMatch = pathname.match(/^\/api\/admin\/users\/(\d+)\/password$/);
    if (method === 'POST' && adminUserPwdMatch) {
      const targetId = Number(adminUserPwdMatch[1]);
      const isSelf = targetId === Number(adminSession.userId);
      if (!isSelf && adminSession.role !== 'admin') {
        return sendJson(res, 403, { error: '仅超级管理员可重置其他用户密码' });
      }
      const body = await readBody(req);
      const result = db.updateAdminPassword(targetId, {
        newPassword: body && body.newPassword,
        currentPassword: body && body.currentPassword,
        requireCurrent: isSelf,
        keepTokenHash: isSelf ? adminSession.tokenHash : ''
      });
      db.addSyncLog(
        isSelf ? '修改密码' : '重置密码',
        'auth',
        result.username,
        1,
        'ok',
        `${isSelf ? '本人修改密码' : `管理员 ${adminSession.username} 重置密码`}（失效旧会话 ${result.revokedSessions} 个）`
      );
      const users = adminSession.role === 'admin'
        ? db.listAdminUsers()
        : [db.getAdminUserById(adminSession.userId)].filter(Boolean);
      return sendJson(res, 200, { ok: true, revokedSessions: result.revokedSessions, users });
    }

    const adminUserKickMatch = pathname.match(/^\/api\/admin\/users\/(\d+)\/kick$/);
    if (method === 'POST' && adminUserKickMatch) {
      if (adminSession.role !== 'admin') {
        return sendJson(res, 403, { error: '仅超级管理员可强制下线用户会话' });
      }
      const targetId = Number(adminUserKickMatch[1]);
      const targetUser = db.getAdminUserById(targetId);
      if (!targetUser) return sendJson(res, 404, { error: '用户不存在' });
      const isSelf = targetId === Number(adminSession.userId);
      const revoked = db.revokeAdminUserSessions(targetId, isSelf ? adminSession.tokenHash : '');
      db.addSyncLog('强制下线', 'auth', targetUser.username, revoked, 'ok', `管理员 ${adminSession.username} 清理会话 ${revoked} 个`);
      return sendJson(res, 200, { ok: true, revokedSessions: revoked, users: db.listAdminUsers() });
    }

    const adminUserMatch = pathname.match(/^\/api\/admin\/users\/(\d+)$/);
    if (adminUserMatch) {
      const targetId = Number(adminUserMatch[1]);
      if (method === 'PUT') {
        if (adminSession.role !== 'admin') {
          return sendJson(res, 403, { error: '仅超级管理员可编辑后台用户' });
        }
        const body = await readBody(req);
        const updated = db.updateAdminUser(targetId, body || {}, adminSession.userId);
        db.addSyncLog('更新用户', 'auth', updated.username, 1, 'ok', `角色：${updated.role} · 状态：${updated.status} · 操作人：${adminSession.username}`);
        return sendJson(res, 200, { ok: true, user: updated, users: db.listAdminUsers() });
      }
      if (method === 'DELETE') {
        if (adminSession.role !== 'admin') {
          return sendJson(res, 403, { error: '仅超级管理员可删除后台用户' });
        }
        const deleted = db.deleteAdminUser(targetId, adminSession.userId);
        db.addSyncLog('删除用户', 'auth', deleted.username, 1, 'ok', `操作人：${adminSession.username}`);
        return sendJson(res, 200, { ok: true, deleted, users: db.listAdminUsers() });
      }
    }

    if (method === 'GET' && pathname === '/api/raw-data/datasets') {
      return sendJson(res, 200, { ok: true, datasets: db.listRawDatasets() });
    }

    if (method === 'POST' && pathname === '/api/raw-data/import') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权导入原始数据' });
      }
      const body = await readBody(req, 30 * 1024 * 1024);
      const resImport = db.importRawDataPayload(body);
      const totalInserted = (resImport.results || []).reduce((s, r) => s + (Number(r.insertedCount) || 0), 0);
      const targetNames = (resImport.results || []).map((r) => r.categoryName).join('、');
      db.addSyncLog(
        '导入原始数据',
        'local',
        targetNames || '原始数据',
        totalInserted,
        'ok',
        `操作人：${adminSession.username} · 导入 ${(resImport.results || []).length} 个分类，共 ${totalInserted} 条记录`
      );
      return sendJson(res, 200, { ok: true, ...resImport });
    }

    if (method === 'POST' && pathname === '/api/raw-data/reset') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权重置原始数据' });
      }
      const body = await readBody(req);
      const categoryKey = body && body.categoryKey ? String(body.categoryKey).trim() : '';
      const resReset = db.resetRawDataToSeed(categoryKey || undefined);
      const totalCount = (resReset.results || []).reduce((s, r) => s + (Number(r.insertedCount) || 0), 0);
      db.addSyncLog(
        '重置原始数据',
        'local',
        categoryKey || '全部 6 个分类',
        totalCount,
        'ok',
        `操作人：${adminSession.username} · 恢复默认样本 ${totalCount} 条`
      );
      return sendJson(res, 200, { ok: true, ...resReset });
    }

    const rawRecordMatch = pathname.match(/^\/api\/raw-data\/([^/]+)\/(\d+)$/);
    if (method === 'GET' && rawRecordMatch) {
      const catKey = decodeURIComponent(rawRecordMatch[1]);
      const rec = db.getRawDataRecord(catKey, rawRecordMatch[2]);
      if (!rec) return sendJson(res, 404, { ok: false, error: '未找到该条原始数据记录' });
      return sendJson(res, 200, { ok: true, record: rec });
    }

    const rawCatMatch = pathname.match(/^\/api\/raw-data\/([^/]+)$/);
    if (method === 'GET' && rawCatMatch) {
      const catKey = decodeURIComponent(rawCatMatch[1]);
      const data = db.queryRawData(catKey, query);
      return sendJson(res, 200, { ok: true, ...data });
    }

    /* ---------- 管理端：逛逛海淘三档推荐（订单导入 / 推荐计算 / 模板 Excel 导出） ---------- */
    if (method === 'GET' && pathname === '/api/gght-reco/summary') {
      return sendJson(res, 200, { ok: true, ...gghtReco.getSummary() });
    }

    if (method === 'GET' && pathname === '/api/gght-reco/products') {
      const data = gghtReco.queryProducts(query);
      return sendJson(res, 200, { ok: true, ...data });
    }

    if (method === 'GET' && pathname === '/api/gght-reco/export.xlsx') {
      const exp = gghtReco.generateExcelBuffer(query);
      const asciiFallback = exp.fileName.replace(/[^\x20-\x7E]/g, '_');
      const utf8Name = encodeURIComponent(exp.fileName);
      res.writeHead(200, {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${asciiFallback}"; filename*=UTF-8''${utf8Name}`,
        'Content-Length': String(exp.buffer.length),
        'Cache-Control': 'no-store'
      });
      res.end(exp.buffer);
      return;
    }

    const adminRecoProdMatch = pathname.match(/^\/api\/gght-reco\/products\/([^/]+)$/);
    if (method === 'GET' && adminRecoProdMatch) {
      const det = gghtReco.getProductDetail(decodeURIComponent(adminRecoProdMatch[1]));
      if (!det) return sendJson(res, 404, { ok: false, error: '未找到该商品的三档推荐记录' });
      return sendJson(res, 200, { ok: true, ...det });
    }

    if (method === 'POST' && pathname === '/api/gght-reco/import-orders') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权导入订单数据' });
      }
      const rawBuf = await readRawBody(req, 80 * 1024 * 1024);
      if (!rawBuf.length) {
        return sendJson(res, 400, { ok: false, error: '上传文件内容为空' });
      }
      const fileName = query.filename || req.headers['x-file-name'] || 'orders_upload.xlsx';
      const mode = query.mode === 'replace' ? 'replace' : 'merge';
      const resImp = gghtReco.importOrdersFromBuffer(rawBuf, { fileName, mode });
      db.addSyncLog(
        '海淘三档推荐·导入订单',
        mode,
        fileName,
        resImp.batch.rowCount,
        'ok',
        `操作人：${adminSession.username} · 导入 ${resImp.batch.rowCount} 行 / ${resImp.batch.orderCount} 单，在售商品 ${resImp.batch.onSaleAfter} 款，校验${resImp.summary.meta.validation.passed ? '通过' : '异常'}`
      );
      return sendJson(res, 200, { ok: true, ...resImp });
    }

    if (method === 'POST' && pathname === '/api/gght-reco/import-from-raw') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权同步原始订单' });
      }
      const body = await readBody(req);
      const mode = body && body.mode === 'replace' ? 'replace' : 'merge';
      const resImp = gghtReco.importOrdersFromRawDb(db.getDb(), { mode });
      db.addSyncLog(
        '海淘三档推荐·同步原始订单',
        mode,
        'raw_data:orders',
        resImp.batch.rowCount,
        'ok',
        `操作人：${adminSession.username} · 合并 ${resImp.batch.rowCount} 条订单商品行 / ${resImp.batch.orderCount} 单，在售商品 ${resImp.batch.onSaleAfter} 款`
      );
      return sendJson(res, 200, { ok: true, ...resImp });
    }

    if (method === 'POST' && pathname === '/api/gght-reco/recompute') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权重算推荐结果' });
      }
      const summary = gghtReco.recomputeCurrentState();
      db.addSyncLog(
        '海淘三档推荐·全量重算',
        'local',
        `${summary.meta.stats.onSale} 款在售`,
        summary.meta.stats.onSale,
        'ok',
        `操作人：${adminSession.username} · 耗时 ${summary.meta.tierStats.elapsedMs}ms，校验${summary.meta.validation.passed ? '全部通过' : '有异常'}`
      );
      return sendJson(res, 200, { ok: true, summary });
    }

    if (method === 'POST' && pathname === '/api/gght-reco/reset') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权重置基线数据' });
      }
      const summary = gghtReco.resetToBaseline();
      db.addSyncLog(
        '海淘三档推荐·恢复基线',
        'local',
        `${summary.meta.stats.onSale} 款在售`,
        summary.meta.stats.onSale,
        'ok',
        `操作人：${adminSession.username} · 已恢复 15,096 款在售基线并重算三档推荐`
      );
      return sendJson(res, 200, { ok: true, summary });
    }

    /* ---------- 管理端：蜗牛bot（官方 HKUDS/nanobot 边车服务） ---------- */
    if (method === 'GET' && pathname === '/api/nanobot/status') {
      const status = await nanobotManager.getStatus();
      status.proxyDiag = nanobotProxy.getProxyDiagnostics();
      return sendJson(res, 200, { ok: true, status });
    }

    if (method === 'GET' && pathname === '/api/nanobot/logs') {
      const limit = Number(query.limit) || 120;
      return sendJson(res, 200, { ok: true, logs: nanobotManager.getLogs(limit) });
    }

    if (method === 'POST' && pathname === '/api/nanobot/start') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权启停蜗牛bot 服务' });
      }
      const status = await nanobotManager.start({ serverPort: PORT });
      db.addSyncLog('蜗牛bot·启动服务', status.mode, status.version || 'nanobot', 0, status.ready ? 'ok' : 'warn', `操作人：${adminSession.username} · PID ${status.pid || '-'}`);
      return sendJson(res, 200, { ok: true, status });
    }

    if (method === 'POST' && pathname === '/api/nanobot/stop') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权启停蜗牛bot 服务' });
      }
      const status = await nanobotManager.stop();
      db.addSyncLog('蜗牛bot·停止服务', status.mode, 'nanobot', 0, 'ok', `操作人：${adminSession.username}`);
      return sendJson(res, 200, { ok: true, status });
    }

    if (method === 'POST' && pathname === '/api/nanobot/restart') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权启停蜗牛bot 服务' });
      }
      const status = await nanobotManager.restart({ serverPort: PORT });
      db.addSyncLog('蜗牛bot·重启服务', status.mode, status.version || 'nanobot', 0, status.ready ? 'ok' : 'warn', `操作人：${adminSession.username} · PID ${status.pid || '-'}`);
      return sendJson(res, 200, { ok: true, status });
    }

    if (method === 'POST' && pathname === '/api/nanobot/sync-config') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权同步蜗牛bot 配置' });
      }
      const sync = nanobotManager.syncConfigAndWorkspace({ serverPort: PORT });
      let status = await nanobotManager.getStatus();
      if (status.managedRunning) {
        status = await nanobotManager.restart({ serverPort: PORT });
      }
      db.addSyncLog('蜗牛bot·同步配置与技能', status.mode, sync.syncedModel || 'MCP+Skills', sync.mcpToolCount, 'ok', `操作人：${adminSession.username} · Skills ${sync.syncedSkills.join(',')}`);
      return sendJson(res, 200, { ok: true, sync, status });
    }

    if (method === 'PUT' && pathname === '/api/nanobot/settings') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权修改蜗牛bot 配置' });
      }
      const body = await readBody(req);
      const settings = nanobotManager.updateSettings(body || {});
      const sync = nanobotManager.syncConfigAndWorkspace({ serverPort: PORT });
      const status = await nanobotManager.getStatus();
      return sendJson(res, 200, { ok: true, settings, sync, status });
    }

    /* ---------- 蜗牛pro · 商品测试与商品专属创意库接口（完整原版） ---------- */
    if (method === 'GET' && pathname === '/api/product-tests/channel-specs') {
      return sendJson(res, 200, { ok: true, channelSpecs: productTest.CHANNEL_SPECS });
    }
    if (method === 'GET' && pathname === '/api/product-tests/sets') {
      const data = productTest.listTestSets(db.getDb(), db, {
        kw: query.kw || '',
        status: query.status || '',
        source: query.source || ''
      });
      return sendJson(res, 200, { ok: true, ...data });
    }
    if (method === 'POST' && pathname === '/api/product-tests/sets') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权创建商品测试集' });
      }
      const body = await readBody(req);
      const created = productTest.createManualTestSet(db.getDb(), db, body || {}, adminSession.username);
      const data = productTest.listTestSets(db.getDb(), db);
      return sendJson(res, 200, { ok: true, ...created, ...data });
    }
    if (method === 'POST' && pathname === '/api/product-tests/sets/ai-create') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权执行 AI 选品建集' });
      }
      const body = await readBody(req);
      const aiConfig = db.getAiRelayConfig(true);
      const result = await productTest.aiSelectTestProducts(db.getDb(), db, ai, aiConfig, body || {}, adminSession.username);
      const data = productTest.listTestSets(db.getDb(), db);
      return sendJson(res, 200, { ...result, ...data });
    }
    const ptSetItemsMatch = pathname.match(/^\/api\/product-tests\/sets\/([^/]+)\/items$/);
    if (ptSetItemsMatch && method === 'POST') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权添加测试商品' });
      }
      const body = await readBody(req);
      const added = productTest.addItemsToTestSet(db.getDb(), db, decodeURIComponent(ptSetItemsMatch[1]), body || {});
      const data = productTest.listTestSets(db.getDb(), db);
      return sendJson(res, 200, { ok: true, ...added, ...data });
    }
    const ptSetMatch = pathname.match(/^\/api\/product-tests\/sets\/([^/]+)$/);
    if (ptSetMatch) {
      const setId = decodeURIComponent(ptSetMatch[1]);
      if (method === 'PUT') {
        if (adminSession.role === 'viewer') {
          return sendJson(res, 403, { ok: false, error: '只读账号无权修改测试集' });
        }
        const body = await readBody(req);
        productTest.updateTestSet(db.getDb(), setId, body || {});
        const data = productTest.listTestSets(db.getDb(), db);
        return sendJson(res, 200, { ok: true, id: setId, ...data });
      }
      if (method === 'DELETE') {
        if (adminSession.role === 'viewer') {
          return sendJson(res, 403, { ok: false, error: '只读账号无权删除测试集' });
        }
        productTest.deleteTestSet(db.getDb(), setId);
        const data = productTest.listTestSets(db.getDb(), db);
        return sendJson(res, 200, { ok: true, id: setId, ...data });
      }
    }
    if (method === 'POST' && pathname === '/api/product-tests/items/bulk-update') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权批量修改测试配置' });
      }
      const body = await readBody(req);
      const resBulk = productTest.bulkUpdateTestItems(db.getDb(), db, body || {});
      const data = productTest.listTestSets(db.getDb(), db);
      return sendJson(res, 200, { ...resBulk, ...data });
    }
    if (method === 'POST' && pathname === '/api/product-tests/items/bulk-delete') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权移除测试商品' });
      }
      const body = await readBody(req);
      const resDel = productTest.deleteTestItems(db.getDb(), (body && body.ids) || []);
      const data = productTest.listTestSets(db.getDb(), db);
      return sendJson(res, 200, { ...resDel, ...data });
    }
    const ptItemMatch = pathname.match(/^\/api\/product-tests\/items\/([^/]+)$/);
    if (ptItemMatch && method === 'PUT') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权修改商品测试参数' });
      }
      const body = await readBody(req);
      productTest.updateTestItem(db.getDb(), db, decodeURIComponent(ptItemMatch[1]), body || {});
      const data = productTest.listTestSets(db.getDb(), db);
      return sendJson(res, 200, { ok: true, ...data });
    }
    const ptProdCreativeAiMatch = pathname.match(/^\/api\/product-tests\/products\/(\d+)\/creatives\/ai-generate$/);
    if (ptProdCreativeAiMatch && method === 'POST') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权触发 AI 创意生成' });
      }
      const body = await readBody(req);
      const aiConfig = db.getAiRelayConfig(true);
      const resGen = await productTest.generateCreativesForProduct(db.getDb(), db, ai, aiConfig, Number(ptProdCreativeAiMatch[1]), body || {});
      return sendJson(res, 200, { ...resGen, summary: db.getProductTestSummary() });
    }
    const ptProdCreativesMatch = pathname.match(/^\/api\/product-tests\/products\/(\d+)\/creatives$/);
    if (ptProdCreativesMatch) {
      const pid = Number(ptProdCreativesMatch[1]);
      if (method === 'GET') {
        const resList = productTest.listProductCreatives(db.getDb(), db, pid, {
          testItemId: query.testItemId || ''
        });
        return sendJson(res, 200, { ok: true, ...resList });
      }
      if (method === 'POST') {
        if (adminSession.role === 'viewer') {
          return sendJson(res, 403, { ok: false, error: '只读账号无权新增创意' });
        }
        const body = await readBody(req);
        const created = productTest.createProductCreative(db.getDb(), pid, body || {});
        const resList = productTest.listProductCreatives(db.getDb(), db, pid);
        return sendJson(res, 200, { ok: true, creative: created, ...resList, summary: db.getProductTestSummary() });
      }
    }
    const ptCreativeImgMatch = pathname.match(/^\/api\/product-tests\/creatives\/([^/]+)\/generate-image$/);
    if (ptCreativeImgMatch && method === 'POST') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权触发 AI 生图' });
      }
      const body = await readBody(req);
      const aiConfig = db.getAiRelayConfig(true);
      const resImg = await productTest.generateCreativeImage(db.getDb(), db, ai, aiConfig, decodeURIComponent(ptCreativeImgMatch[1]), body || {});
      return sendJson(res, 200, resImg);
    }
    const ptCreativeMatch = pathname.match(/^\/api\/product-tests\/creatives\/([^/]+)$/);
    if (ptCreativeMatch) {
      const cid = decodeURIComponent(ptCreativeMatch[1]);
      if (method === 'PUT') {
        if (adminSession.role === 'viewer') {
          return sendJson(res, 403, { ok: false, error: '只读账号无权修改创意' });
        }
        const body = await readBody(req);
        const updated = productTest.updateProductCreative(db.getDb(), cid, body || {});
        return sendJson(res, 200, { ok: true, creative: updated, summary: db.getProductTestSummary() });
      }
      if (method === 'DELETE') {
        if (adminSession.role === 'viewer') {
          return sendJson(res, 403, { ok: false, error: '只读账号无权删除创意' });
        }
        const delRes = productTest.deleteProductCreative(db.getDb(), cid);
        return sendJson(res, 200, { ...delRes, summary: db.getProductTestSummary() });
      }
    }

    /* ---------- 蜗牛pro · 广告自动化流转独立菜单接口（从商品测试提取创意） ---------- */
    if (method === 'GET' && pathname === '/api/ad-automation/alerts/open') {
      const data = adAutomation.listOpenAlertsSummary(db.getDb(), Number(query.limit) || 25);
      return sendJson(res, 200, { ok: true, ...data });
    }

    if (method === 'GET' && pathname === '/api/ad-automation/test-sources') {
      const data = adAutomation.listExtractableTestSources(db.getDb(), db, query);
      return sendJson(res, 200, { ok: true, ...data });
    }

    if (method === 'GET' && pathname === '/api/ad-automation/bootstrap') {
      const data = adAutomation.getAdAutomationBootstrap(db.getDb(), db, query);
      const mediaCaps = await adCompositor.checkMediaEnvCapabilities();
      return sendJson(res, 200, {
        ok: true,
        mediaCaps,
        openApiConfig: db.getOpenApiConfig(false),
        ...data
      });
    }

    if (method === 'PUT' && pathname === '/api/ad-automation/settings') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权修改流转与预检规则配置' });
      }
      const body = await readBody(req);
      const settings = adAutomation.saveAdAutomationSettings(db.getDb(), body || {});
      const boot = adAutomation.getAdAutomationBootstrap(db.getDb(), db);
      return sendJson(res, 200, { ok: true, ...boot, settings });
    }

    if (method === 'POST' && (pathname === '/api/ad-automation/extract-from-tests' || pathname === '/api/ad-automation/products/enroll')) {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权从商品测试提取创意' });
      }
      const body = await readBody(req);
      const resExtract = await adAutomation.extractCreativesIntoAdFlow(db.getDb(), db, woniugou, body || {}, adminSession.username);
      const boot = adAutomation.getAdAutomationBootstrap(db.getDb(), db);
      return sendJson(res, 200, { ...resExtract, ...boot });
    }

    const adProdSyncCrMatch = pathname.match(/^\/api\/ad-automation\/products\/(\d+)\/sync-creatives$/);
    if (adProdSyncCrMatch && method === 'POST') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权同步测试创意' });
      }
      const body = await readBody(req);
      const resSync = await adAutomation.syncProductCreativesFromTests(
        db.getDb(), db, woniugou, Number(adProdSyncCrMatch[1]), body || {}, adminSession.username
      );
      const boot = adAutomation.getAdAutomationBootstrap(db.getDb(), db);
      return sendJson(res, 200, { ...resSync, ...boot });
    }

    const adProdPolishMatch = pathname.match(/^\/api\/ad-automation\/products\/(\d+)\/ai-polish$/);
    if (adProdPolishMatch && method === 'POST') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权执行 AI 繁中提炼' });
      }
      const aiConfig = db.getAiRelayConfig(true);
      const resPol = await adAutomation.aiPolishProductArchive(db.getDb(), db, ai, aiConfig, Number(adProdPolishMatch[1]));
      const boot = adAutomation.getAdAutomationBootstrap(db.getDb(), db);
      return sendJson(res, 200, { ...resPol, ...boot });
    }

    const adProdGenMatch = pathname.match(/^\/api\/ad-automation\/products\/(\d+)\/generate-package$/);
    if (adProdGenMatch && method === 'POST') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权触发按需生成广告包' });
      }
      const body = await readBody(req);
      const aiConfig = db.getAiRelayConfig(true);
      const resGen = await adAutomation.generateAndAssemblePackage(
        db.getDb(), db, woniugou, ai, aiConfig, Number(adProdGenMatch[1]), body || {}, adminSession.username
      );
      const boot = adAutomation.getAdAutomationBootstrap(db.getDb(), db);
      return sendJson(res, 200, { ...resGen, ...boot });
    }

    const adProdPerfRulesMatch = pathname.match(/^\/api\/ad-automation\/products\/(\d+)\/perf-rules$/);
    if (adProdPerfRulesMatch && method === 'PUT') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权修改投放考核规则与评级' });
      }
      const body = await readBody(req);
      const resRules = adAutomation.updateProductPerfRulesAndTier(
        db.getDb(), db, Number(adProdPerfRulesMatch[1]), body || {}, adminSession.displayName || adminSession.username
      );
      const boot = adAutomation.getAdAutomationBootstrap(db.getDb(), db);
      return sendJson(res, 200, { ...resRules, ...boot });
    }

    const adProdMatch = pathname.match(/^\/api\/ad-automation\/products\/(\d+)$/);
    if (adProdMatch) {
      const pid = Number(adProdMatch[1]);
      if (method === 'PUT') {
        if (adminSession.role === 'viewer') {
          return sendJson(res, 403, { ok: false, error: '只读账号无权修改产品建档与投放形式' });
        }
        const body = await readBody(req);
        const upd = adAutomation.updateFlowProductArchive(db.getDb(), db, pid, body || {});
        const boot = adAutomation.getAdAutomationBootstrap(db.getDb(), db);
        return sendJson(res, 200, { ...upd, ...boot });
      }
      if (method === 'DELETE') {
        if (adminSession.role === 'viewer') {
          return sendJson(res, 403, { ok: false, error: '只读账号无权移除建档产品' });
        }
        const del = adAutomation.removeFlowProduct(db.getDb(), pid);
        const boot = adAutomation.getAdAutomationBootstrap(db.getDb(), db);
        return sendJson(res, 200, { ...del, ...boot });
      }
    }

    const adPkgPrecheckMatch = pathname.match(/^\/api\/ad-automation\/packages\/([^/]+)\/precheck$/);
    if (adPkgPrecheckMatch && method === 'POST') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权执行规则预检' });
      }
      const body = await readBody(req);
      const resPre = await adAutomation.runRulePrecheck(db.getDb(), db, woniugou, decodeURIComponent(adPkgPrecheckMatch[1]), {
        syncLivePrice: body && body.syncLivePrice !== false
      });
      const boot = adAutomation.getAdAutomationBootstrap(db.getDb(), db);
      return sendJson(res, 200, { ...resPre, ...boot });
    }

    const adPkgCopyMatch = pathname.match(/^\/api\/ad-automation\/packages\/([^/]+)\/copy$/);
    if (adPkgCopyMatch && method === 'PUT') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权修正广告包文案' });
      }
      const body = await readBody(req);
      const resUpd = await adAutomation.updatePackageCopyAndRerunPrecheck(db.getDb(), db, woniugou, decodeURIComponent(adPkgCopyMatch[1]), body || {});
      const boot = adAutomation.getAdAutomationBootstrap(db.getDb(), db);
      return sendJson(res, 200, { ...resUpd, ...boot });
    }

    const adPkgBossApproveMatch = pathname.match(/^\/api\/ad-automation\/packages\/([^/]+)\/boss-approve$/);
    if (adPkgBossApproveMatch && method === 'POST') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权执行拍板预算启用' });
      }
      const body = await readBody(req);
      const resBoss = adAutomation.bossApproveAndEnqueueActivation(
        db.getDb(), db, decodeURIComponent(adPkgBossApproveMatch[1]), body || {}, adminSession.displayName || adminSession.username
      );
      const boot = adAutomation.getAdAutomationBootstrap(db.getDb(), db);
      return sendJson(res, 200, { ...resBoss, ...boot });
    }

    const adPkgPauseMatch = pathname.match(/^\/api\/ad-automation\/packages\/([^/]+)\/pause-void$/);
    if (adPkgPauseMatch && method === 'POST') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权暂停或作废广告包' });
      }
      const body = await readBody(req);
      const resPause = adAutomation.pauseOrVoidPackage(
        db.getDb(), db, decodeURIComponent(adPkgPauseMatch[1]), body || {}, adminSession.displayName || adminSession.username
      );
      const boot = adAutomation.getAdAutomationBootstrap(db.getDb(), db);
      return sendJson(res, 200, { ...resPause, ...boot });
    }

    const adPkgDetailMatch = pathname.match(/^\/api\/ad-automation\/packages\/([^/]+)$/);
    if (adPkgDetailMatch && method === 'GET') {
      const pkg = adAutomation.getAdPackageDetail(db.getDb(), db, decodeURIComponent(adPkgDetailMatch[1]));
      if (!pkg) return sendJson(res, 404, { ok: false, error: '广告交付包不存在' });
      return sendJson(res, 200, { ok: true, package: pkg });
    }

    if (method === 'POST' && pathname === '/api/ad-automation/sampling-batches') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权发起批次抽检' });
      }
      const body = await readBody(req);
      const resBatch = adAutomation.createSamplingBatch(db.getDb(), body || {}, adminSession.username);
      const boot = adAutomation.getAdAutomationBootstrap(db.getDb(), db);
      return sendJson(res, 200, { ...resBatch, ...boot });
    }

    const adBatchReviewMatch = pathname.match(/^\/api\/ad-automation\/sampling-batches\/([^/]+)\/review$/);
    if (adBatchReviewMatch && method === 'POST') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权审批抽检批次' });
      }
      const body = await readBody(req);
      const resRev = adAutomation.reviewSamplingBatch(db.getDb(), db, decodeURIComponent(adBatchReviewMatch[1]), body || {}, adminSession.username);
      const boot = adAutomation.getAdAutomationBootstrap(db.getDb(), db);
      return sendJson(res, 200, { ...resRev, ...boot });
    }

    const adAlertResolveMatch = pathname.match(/^\/api\/ad-automation\/alerts\/([^/]+)\/resolve$/);
    if (adAlertResolveMatch && method === 'POST') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权处置系统报警' });
      }
      const body = await readBody(req);
      const resAlt = adAutomation.resolveAdAlert(db.getDb(), db, decodeURIComponent(adAlertResolveMatch[1]), body || {}, adminSession.username);
      const boot = adAutomation.getAdAutomationBootstrap(db.getDb(), db);
      return sendJson(res, 200, { ...resAlt, ...boot });
    }

    if (method === 'POST' && pathname === '/api/ad-automation/grok-simulate') {
      if (adminSession.role === 'viewer') {
        return sendJson(res, 403, { ok: false, error: '只读账号无权执行联调模拟' });
      }
      const body = await readBody(req);
      const act = String(body.action || '');
      let simResult = null;
      if (act === 'claim_only') {
        simResult = adAutomation.claimReadyPackageForGrok(db.getDb(), body.packageId, {
          agentId: body.agentId || 'grok_bot_sim',
          substage: body.substage || 'building',
          note: body.note || ''
        });
      } else if (act === 'update_progress') {
        simResult = adAutomation.reportBotBuildProgressForGrok(db.getDb(), body.packageId, {
          substage: body.substage || 'pending_callback',
          note: body.note || ''
        });
      } else if (act === 'create_meta_paused') {
        const claim = adAutomation.claimReadyPackageForGrok(db.getDb(), body.packageId, { agentId: 'grok_bot_sim' });
        const suffix = Date.now().toString().slice(-6);
        simResult = adAutomation.reportMetaAdCreatedByGrok(db.getDb(), db, body.packageId, {
          claimToken: claim.claimToken,
          metaCampaignId: body.metaCampaignId || `120210${suffix}01`,
          metaAdsetId: body.metaAdsetId || `120210${suffix}02`,
          metaAdIds: body.metaAdIds || [`120210${suffix}03`, `120210${suffix}04`],
          effectiveStatus: body.effectiveStatus || 'PAUSED'
        });
      } else if (act === 'ack_all_commands') {
        const pending = adAutomation.listPendingCommandsForGrok(db.getDb());
        const acked = [];
        for (const cmd of pending.commands) {
          acked.push(adAutomation.ackCommandByGrok(db.getDb(), db, cmd.commandId, {
            success: true,
            detail: `Grok Bot 已在 Meta 同步${cmd.commandType === 'ACTIVATE' ? `预算 ${cmd.currency} ${cmd.dailyBudget}/日并切换 ACTIVE` : '切换 PAUSED 暂停'}`
          }));
        }
        simResult = { ackedCount: acked.length, acked };
      } else if (act === 'push_metrics') {
        simResult = adAutomation.ingestMetricsByProductId(db.getDb(), db, body);
      } else if (act === 'trigger_alert') {
        simResult = adAutomation.ingestExternalAlert(db.getDb(), db, body);
      } else if (act === 'scan_stock') {
        const flowPids = db.getDb().prepare('SELECT product_id FROM ad_flow_products').all().map((r) => Number(r.product_id));
        simResult = adAutomation.scanSyncedProductsForAdAlerts(db.getDb(), flowPids);
      } else {
        return sendJson(res, 400, { ok: false, error: `未知联调动作: ${act}` });
      }
      const boot = adAutomation.getAdAutomationBootstrap(db.getDb(), db);
      return sendJson(res, 200, { ok: true, simResult, ...boot });
    }

    if (method === 'POST' && pathname === '/api/admin/reset') {
      db.resetDemoData();
      return sendJson(res, 200, { ok: true, bootstrap: buildBootstrapPayload(adminSession) });
    }

    return sendJson(res, 404, { error: 'API endpoint not found', method, pathname });
  } catch (err) {
    console.error(`[API ERROR] ${method} ${pathname}:`, err.message);
    const errBody = { error: err.message || 'Internal Server Error' };
    if (err.inspectReport) errBody.inspectReport = err.inspectReport;
    return sendJson(res, err.status || 500, errBody);
  }
}

db.initDb({ deferStyleProfileBackfill: true });

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (urlObj.pathname.startsWith('/api/')) {
    handleApi(req, res, urlObj);
    return;
  }
  if (nanobotProxy.isNanobotProxyPath(urlObj.pathname)) {
    nanobotProxy.proxyNanobotHttp(req, res, urlObj, getAdminSessionFromReq(req));
    return;
  }
  serveStatic(urlObj.pathname, res, req);
});

server.on('upgrade', (req, socket, head) => {
  nanobotProxy.handleNanobotUpgrade(req, socket, head, getAdminSessionFromReq);
});

['SIGTERM', 'SIGINT'].forEach((sig) => {
  process.on(sig, () => {
    nanobotManager.shutdownSync();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  });
});

server.listen(PORT, HOST, () => {
  nanobotManager.setServerPort(PORT);
  const cfg = db.getWoniugouConfig(false);
  const pStats = db.getProductStyleProfileStats();
  const nbBin = nanobotManager.detectNanobotBinary();
  console.log(`========================================================`);
  console.log(`  逛逛运动 · 老客套装搭配生产系统 已在本地启动`);
  console.log(`  SQLite 数据库 : ${path.relative(ROOT_DIR, db.dbPath)}`);
  console.log(`  蜗牛购 API    : ${cfg.apiBase} (${cfg.mode === 'live' ? `实时直连 HMAC · ${cfg.appKey}` : '样本调试模式'})`);
  console.log(`  向量检索覆盖  : ${pStats.embeddedWearable}/${pStats.wearableTotal} 款穿戴品（AI向量 ${pStats.embeddedLive} · 本地语义 ${pStats.embeddedLocal}）`);
  console.log(`  管理后台地址  : http://127.0.0.1:${PORT}/admin/index.html`);
  console.log(`  前台商城地址  : http://127.0.0.1:${PORT}/shop/index.html`);
  console.log(`  海淘推荐原型  : http://127.0.0.1:${PORT}/gght-reco/index.html`);
  console.log(`  蜗牛bot 边车  : ${nbBin || '未安装（运行 bash nanobot/setup-nanobot.sh 安装）'}`);
  console.log(`========================================================`);
  setTimeout(async () => {
    try {
      const profRes = await db.backfillProductStyleProfilesOnceAsync();
      if (profRes && profRes.updatedCount > 0) {
        console.log(`[STYLE PROFILE] 后台迁移完成：已为 ${profRes.updatedCount} 款商品建立穿搭画像`);
      }
    } catch (err) {
      console.warn('[STYLE PROFILE] 后台迁移异常:', err && err.message ? err.message : err);
    }
    if (process.env.DISABLE_AUTO_EMBEDDING_BACKFILL !== '1') {
      const started = tryStartAutoEmbeddingBackfill('startup');
      if (started && started.status === 'running') {
        console.log(`[VECTOR INDEX] 已自动启动后台补建任务：${started.totalTarget} 款（引擎: ${started.mode} / ${started.model}）`);
      }
    }
  }, 300);
  setTimeout(() => {
    nanobotManager.maybeAutostart(PORT);
  }, 2500);
  if (process.env.DISABLE_GGHT_RECO_WARMUP !== '1') {
    setTimeout(() => {
      try {
        const s = gghtReco.getSummary();
        console.log(`[GGHT-RECO] 逛逛海淘三档推荐引擎已就绪：${s.meta.stats.onSale} 款在售商品`);
      } catch (err) {
        console.warn('[GGHT-RECO] 后台预热异常:', err && err.message ? err.message : err);
      }
    }, 3500);
  }
});
