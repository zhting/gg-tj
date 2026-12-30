'use strict';

const crypto = require('crypto');
const db = require('./db');

const TIMESTAMP_WINDOW_SEC = 300;
const NONCE_TTL_MS = 5 * 60 * 1000;
const MAX_NONCE_CACHE = 20000;

const nonceCache = new Map();

function pruneNonceCache(nowMs) {
  const now = nowMs || Date.now();
  for (const [k, exp] of nonceCache.entries()) {
    if (exp <= now) nonceCache.delete(k);
  }
}

function clearNonceCache() {
  nonceCache.clear();
}

function signExternalRequest(appSecret, appKey, timestamp, nonce) {
  const signingText = `${String(appKey || '')}${String(timestamp || '')}${String(nonce || '')}`;
  return crypto
    .createHmac('sha256', String(appSecret || ''))
    .update(signingText, 'utf8')
    .digest('hex')
    .toLowerCase();
}

function verifyExternalAuth(req, cfg) {
  if (!cfg || !cfg.enabled || !cfg.appKey || !cfg.appSecret) {
    return {
      ok: false,
      status: 403,
      errCode: 'OPEN_API_DISABLED',
      message: 'OPEN_API_DISABLED'
    };
  }
  const headers = (req && req.headers) || {};
  const appKey = String(headers['x-app-key'] || '').trim();
  const timestamp = String(headers['x-timestamp'] || '').trim();
  const nonce = String(headers['x-nonce'] || '').trim();
  const sign = String(headers['x-sign'] || '').trim();

  if (!appKey || !timestamp || !nonce || !sign) {
    return {
      ok: false,
      status: 401,
      errCode: 'SIGN_MISSING',
      message: 'SIGN_MISSING',
      appKey
    };
  }

  if (appKey !== cfg.appKey) {
    return {
      ok: false,
      status: 401,
      errCode: 'APP_KEY_INVALID',
      message: 'APP_KEY_INVALID',
      appKey
    };
  }

  if (!/^\d{10}$/.test(timestamp)) {
    return {
      ok: false,
      status: 401,
      errCode: 'TIMESTAMP_INVALID',
      message: 'TIMESTAMP_INVALID',
      appKey
    };
  }

  const nowMs = Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const tsSec = Number(timestamp);
  if (!Number.isFinite(tsSec) || Math.abs(nowSec - tsSec) > TIMESTAMP_WINDOW_SEC) {
    return {
      ok: false,
      status: 401,
      errCode: 'TIMESTAMP_EXPIRED',
      message: 'TIMESTAMP_EXPIRED',
      appKey
    };
  }

  if (nonce.length < 6 || nonce.length > 128) {
    return {
      ok: false,
      status: 401,
      errCode: 'SIGN_MISSING',
      message: 'SIGN_MISSING',
      appKey
    };
  }

  if (!/^[0-9a-f]{64}$/.test(sign)) {
    return {
      ok: false,
      status: 401,
      errCode: 'SIGN_INVALID',
      message: 'SIGN_INVALID',
      appKey
    };
  }

  const expected = signExternalRequest(cfg.appSecret, appKey, timestamp, nonce);
  const sigBuf = Buffer.from(sign, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return {
      ok: false,
      status: 401,
      errCode: 'SIGN_INVALID',
      message: 'SIGN_INVALID',
      appKey
    };
  }

  if (nonceCache.size > MAX_NONCE_CACHE) {
    pruneNonceCache(nowMs);
  }
  const cacheKey = `${appKey}:${nonce}`;
  const prevExp = nonceCache.get(cacheKey);
  if (prevExp && prevExp > nowMs) {
    return {
      ok: false,
      status: 401,
      errCode: 'NONCE_REPLAY',
      message: 'NONCE_REPLAY',
      appKey
    };
  }
  nonceCache.set(cacheKey, nowMs + NONCE_TTL_MS);

  return {
    ok: true,
    appKey,
    timestamp: tsSec,
    nonce
  };
}

function resolvePublicBaseUrl(req, cfg) {
  if (cfg && cfg.publicBaseUrl) {
    return String(cfg.publicBaseUrl).trim().replace(/\/+$/, '');
  }
  if (!req || !req.headers) return '';
  const xfProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const proto = xfProto || ((req.socket && req.socket.encrypted) ? 'https' : 'http');
  const xfHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
  const host = xfHost || String(req.headers.host || '').trim();
  if (!host) return '';
  return `${proto}://${host}`.replace(/\/+$/, '');
}

function toAbsoluteUrl(rawUrl, baseUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s) || /^data:/i.test(s)) return s;
  let rel = s;
  if (rel.startsWith('../')) rel = '/' + rel.replace(/^(\.\.\/)+/, '');
  else if (!rel.startsWith('/')) rel = '/' + rel;
  if (!baseUrl) return rel;
  return baseUrl.replace(/\/+$/, '') + rel;
}

function formatServerTime(date) {
  const d = date || new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function parseTimeMs(raw) {
  if (raw == null || raw === '') return null;
  const s = String(raw).trim();
  if (!s) return null;
  if (/^\d{10}$/.test(s)) return Number(s) * 1000;
  if (/^\d{13}$/.test(s)) return Number(s);
  const norm = /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}(:\d{2})?$/.test(s)
    ? s.replace(' ', 'T')
    : s;
  const ms = Date.parse(norm);
  return Number.isFinite(ms) ? ms : null;
}

function normalizeUpdatedAt(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}$/.test(s)) return `${s}:00`;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(s)) return s.slice(0, 19).replace('T', ' ');
  return s;
}

function formatDiscountLabel(rate) {
  const r = Number(rate);
  if (!Number.isFinite(r) || r >= 1) return '原价';
  const zhe = Math.round(r * 100) / 10;
  return `${Number.isInteger(zhe) ? zhe : zhe.toFixed(1)}折`;
}

function shortColorLabel(val) {
  const s = String(val || '').trim().split(/[\s【（(]/)[0];
  return s || String(val || '').trim();
}

function colorAttrIdx(p) {
  const attrs = Array.isArray(p && p.productAttributes) ? p.productAttributes : [];
  const idx = attrs.findIndex((a) => /顏色|颜色|color|colour|色/i.test(String((a && a.name) || '')));
  if (idx >= 0) return idx;
  return attrs.length ? 0 : -1;
}

function sameColorRef(c1, c2) {
  if (!c1 || !c2) return false;
  if (typeof c2 === 'string' || typeof c2 === 'number') {
    const q = String(c2).trim().toLowerCase();
    if (!q) return false;
    if (c1.id != null && String(c1.id).toLowerCase() === q) return true;
    const n1 = shortColorLabel(c1.name || c1.rawName || '').toLowerCase();
    const raw1 = String(c1.rawName || c1.name || '').trim().toLowerCase();
    return n1 === q || raw1 === q || n1.includes(q) || q.includes(n1);
  }
  if (c1.id != null && c2.id != null && String(c1.id) === String(c2.id)) return true;
  const n1 = shortColorLabel(c1.name || c1.rawName || '').toLowerCase();
  const n2 = shortColorLabel(c2.name || c2.rawName || '').toLowerCase();
  return Boolean(n1 && n2 && n1 === n2);
}

function matchSkusForColor(product, colorObj) {
  const skus = Array.isArray(product && product.productSkus) ? product.productSkus : [];
  if (!skus.length) return [];
  if (!colorObj) return skus;
  const ci = colorAttrIdx(product);
  const attrs = Array.isArray(product && product.productAttributes) ? product.productAttributes : [];
  const valMap = {};
  if (ci >= 0 && attrs[ci] && Array.isArray(attrs[ci].productAttributeValues)) {
    for (const v of attrs[ci].productAttributeValues) {
      valMap[String(v.id)] = String(v.value || '');
    }
  }
  const matched = skus.filter((s) => {
    const vid = ci === 1
      ? (s.productAttributeValueId2 || s.attrValId2)
      : (s.productAttributeValueId1 || s.attrValId1);
    if (colorObj.id != null && vid != null && String(vid) === String(colorObj.id)) return true;
    const valText = (vid != null && valMap[String(vid)]) || (ci === 1 ? s.attrVal2 : s.attrVal1) || s.name || '';
    if (!valText) return false;
    const lbl = shortColorLabel(valText).toLowerCase();
    const target = shortColorLabel(colorObj.name || colorObj.rawName || '').toLowerCase();
    return Boolean(target && lbl === target);
  });
  return matched.length ? matched : skus;
}

function allocBundlePrices(originalPrices, bundlePrice) {
  const sum = originalPrices.reduce((acc, v) => acc + v, 0);
  if (sum <= 0 || !originalPrices.length) {
    return originalPrices.map(() => 0);
  }
  const allocs = [];
  let assigned = 0;
  for (let i = 0; i < originalPrices.length; i++) {
    if (i === originalPrices.length - 1) {
      allocs.push(Math.max(0, bundlePrice - assigned));
    } else {
      const a = Math.round((bundlePrice * originalPrices[i]) / sum);
      allocs.push(a);
      assigned += a;
    }
  }
  return allocs;
}

function resolveProductUnitPrice(product, matchedSkus) {
  if (Array.isArray(matchedSkus) && matchedSkus.length) {
    const prices = matchedSkus
      .map((s) => Number(s.depletionPrice) || Number(s.appPrice) || Number(s.price) || 0)
      .filter((v) => v > 0);
    if (prices.length) return Math.min(...prices);
  }
  if (!product) return 0;
  return Number(product.minPrice) || Number(product.maxPrice) || Number(product.originalPrice) || 0;
}

function buildOutfitDto(set, productsById, baseUrl, extra = {}) {
  const mainPid = Number(set.mainPid);
  const matchPids = Array.isArray(set.matchPids) ? set.matchPids.map(Number).filter(Boolean) : [];
  const rawItems = [
    { role: 'main', pid: mainPid, colorObj: set.mainColor || null }
  ].concat(
    matchPids.map((pid) => ({
      role: 'match',
      pid,
      colorObj: (set.matchColors && (set.matchColors[pid] || set.matchColors[String(pid)])) || null
    }))
  );

  const builtItems = rawItems.map((entry, idx) => {
    const p = productsById[entry.pid] || null;
    const matchedSkus = p ? matchSkusForColor(p, entry.colorObj) : [];
    const inStockSku = matchedSkus.find((s) => Number(s.inventory) > 0 && s.productImageUrl) || matchedSkus.find((s) => s.productImageUrl) || matchedSkus[0] || null;
    const rawImg = (entry.colorObj && entry.colorObj.image)
      || (inStockSku && inStockSku.productImageUrl)
      || (p && p.productImageUrl)
      || (p && Array.isArray(p.carouselImages) && p.carouselImages[0])
      || '';
    const originalPrice = Math.round(resolveProductUnitPrice(p, matchedSkus));
    const colorOut = entry.colorObj
      ? {
          id: entry.colorObj.id != null ? entry.colorObj.id : null,
          name: String(entry.colorObj.name || entry.colorObj.rawName || '').trim(),
          rawName: String(entry.colorObj.rawName || entry.colorObj.name || '').trim(),
          skuId: entry.colorObj.skuId != null ? Number(entry.colorObj.skuId) : (inStockSku ? Number(inStockSku.id) : null),
          imageUrl: toAbsoluteUrl(entry.colorObj.image || rawImg, baseUrl)
        }
      : null;

    return {
      role: entry.role,
      sortOrder: idx,
      productId: entry.pid,
      outerProductId: (p && p.outerProductId) ? String(p.outerProductId) : '',
      productSn: (p && p.productSn) ? String(p.productSn) : '',
      source: (p && p.source) ? String(p.source) : 'unknown',
      title: (p && p.title) ? String(p.title) : `商品 #${entry.pid}`,
      imageUrl: toAbsoluteUrl(rawImg, baseUrl),
      color: colorOut,
      matchedSkuIds: matchedSkus.map((s) => Number(s.id)).filter(Boolean),
      categoryPath: (p && Array.isArray(p.catPath)) ? p.catPath : [],
      categoryIds: (p && Array.isArray(p.categoryIds)) ? p.categoryIds : [],
      originalPrice,
      allocatedPrice: originalPrice,
      currency: (p && p.currency) || 'TWD'
    };
  });

  const discountRate = Number.isFinite(Number(set.rate)) && Number(set.rate) > 0 ? Math.round(Number(set.rate) * 100) / 100 : 0.8;
  const originalTotalPrice = builtItems.reduce((acc, it) => acc + it.originalPrice, 0);
  const bundlePrice = Math.round(originalTotalPrice * discountRate);
  const saveAmount = Math.max(0, originalTotalPrice - bundlePrice);
  const allocs = allocBundlePrices(builtItems.map((it) => it.originalPrice), bundlePrice);
  builtItems.forEach((it, idx) => { it.allocatedPrice = allocs[idx]; });

  const flatlayImageUrl = toAbsoluteUrl(set.flatlayUrl || '', baseUrl);
  const modelLookImageUrl = toAbsoluteUrl(set.modelLookUrl || '', baseUrl);
  const coverImageUrl = modelLookImageUrl || flatlayImageUrl || (builtItems[0] && builtItems[0].imageUrl) || '';

  const mm = set.matchedModel && typeof set.matchedModel === 'object'
    ? {
        code: String(set.matchedModel.code || ''),
        name: String(set.matchedModel.name || ''),
        region: String(set.matchedModel.region || ''),
        gender: String(set.matchedModel.gender || ''),
        ageGroup: String(set.matchedModel.ageGroup || '')
      }
    : null;

  const dto = {
    id: String(set.id),
    code: String(set.code || ''),
    name: String(set.name || ''),
    templateName: String(set.tplName || ''),
    pieceCount: builtItems.length,
    discountRate,
    discountLabel: formatDiscountLabel(discountRate),
    currency: 'TWD',
    originalTotalPrice,
    bundlePrice,
    saveAmount,
    mainProductId: mainPid,
    matchProductIds: matchPids,
    allProductIds: builtItems.map((it) => it.productId),
    flatlayImageUrl,
    modelLookImageUrl,
    coverImageUrl,
    styleLabel: String(set.styleLabel || ''),
    matchedModel: mm,
    source: String(set.source || 'ai'),
    isLive: Boolean(set.isLive),
    updatedAt: normalizeUpdatedAt(set.updatedAt),
    items: builtItems
  };

  if (extra && extra.matchTier != null) dto.matchTier = extra.matchTier;
  if (extra && extra.matchedRole) dto.matchedRole = extra.matchedRole;
  return dto;
}

function getEligibleSetsAndProducts(cfg, opts = {}) {
  const allSets = db.listPairedSets();
  const eligible = allSets.filter((s) => s && s.auditStatus === 'approved' && s.enabled !== false);
  const neededIds = new Set();
  for (const s of eligible) {
    if (s.mainPid) neededIds.add(Number(s.mainPid));
    for (const mp of (s.matchPids || [])) {
      if (mp) neededIds.add(Number(mp));
    }
  }
  const products = neededIds.size ? db.getProductsByIds(Array.from(neededIds), { light: true }) : [];
  const productsById = {};
  for (const p of products) productsById[Number(p.id)] = p;

  const onlyWoniugou = opts.onlyWoniugou != null
    ? Boolean(opts.onlyWoniugou)
    : Boolean(cfg && cfg.onlyWoniugouDefault);

  const filtered = eligible.filter((s) => {
    const pids = [Number(s.mainPid)].concat((s.matchPids || []).map(Number)).filter(Boolean);
    if (!pids.length || !productsById[Number(s.mainPid)]) return false;
    if (onlyWoniugou) {
      return pids.every((pid) => productsById[pid] && productsById[pid].source === 'woniugou');
    }
    return true;
  });

  return { sets: filtered, productsById };
}

function parseIdListParam(raw) {
  if (!raw) return [];
  const out = [];
  const seen = new Set();
  for (const tok of String(raw).split(/[\s,，;；]+/)) {
    const s = tok.trim();
    if (!s) continue;
    if (!/^\d{1,19}$/.test(s)) {
      const err = new Error('productId 必须为正整数或逗号分隔的正整数列表');
      err.status = 400;
      err.errCode = 'INVALID_PARAM';
      throw err;
    }
    const n = Number(s);
    if (!seen.has(n)) {
      seen.add(n);
      out.push(n);
    }
  }
  return out;
}

function parseBoolParam(raw) {
  if (raw == null || raw === '') return null;
  const s = String(raw).trim().toLowerCase();
  if (s === '1' || s === 'true' || s === 'yes') return true;
  if (s === '0' || s === 'false' || s === 'no') return false;
  return null;
}

function queryExternalOutfits(params = {}, baseUrl = '', cfg = {}) {
  const page = Math.max(1, Math.floor(Number(params.page) || 1));
  const rawSize = Number(params.pageSize != null ? params.pageSize : params.size);
  const pageSize = Math.max(1, Math.min(100, Number.isFinite(rawSize) && rawSize > 0 ? Math.floor(rawSize) : 20));
  const onlyWnParam = parseBoolParam(params.onlyWoniugou);
  const isLiveParam = parseBoolParam(params.isLive);

  const productIds = parseIdListParam(params.productId);
  let outerMatchedIds = null;
  if (params.outerProductId && String(params.outerProductId).trim()) {
    outerMatchedIds = db.findProductIdsByOuterProductId(params.outerProductId);
  }
  const codeSet = params.code
    ? new Set(String(params.code).split(/[\s,，;；]+/).map((s) => s.trim().toUpperCase()).filter(Boolean))
    : null;
  const pieceCount = params.pieceCount != null && params.pieceCount !== '' ? Math.floor(Number(params.pieceCount)) : null;
  if (pieceCount != null && (!Number.isFinite(pieceCount) || pieceCount < 2 || pieceCount > 10)) {
    const err = new Error('pieceCount 必须为 2~10 的整数');
    err.status = 400;
    err.errCode = 'INVALID_PARAM';
    throw err;
  }

  let sinceMs = null;
  if (params.updatedSince != null && String(params.updatedSince).trim() !== '') {
    sinceMs = parseTimeMs(params.updatedSince);
    if (sinceMs == null) {
      const err = new Error('updatedSince 时间格式不合法，请使用 YYYY-MM-DD HH:mm:ss、ISO8601 或 10 位时间戳');
      err.status = 400;
      err.errCode = 'INVALID_PARAM';
      throw err;
    }
  }

  const { sets, productsById } = getEligibleSetsAndProducts(cfg, { onlyWoniugou: onlyWnParam });
  const filterPids = productIds.length ? new Set(productIds) : null;
  const outerPidSet = outerMatchedIds ? new Set(outerMatchedIds) : null;

  const matched = sets.filter((s) => {
    const allPids = [Number(s.mainPid)].concat((s.matchPids || []).map(Number));
    if (filterPids && !allPids.some((pid) => filterPids.has(pid))) return false;
    if (outerPidSet) {
      if (!outerPidSet.size) return false;
      if (!allPids.some((pid) => outerPidSet.has(pid))) return false;
    }
    if (codeSet && !codeSet.has(String(s.code || '').toUpperCase())) return false;
    if (pieceCount != null && allPids.length !== pieceCount) return false;
    if (isLiveParam != null && Boolean(s.isLive) !== isLiveParam) return false;
    if (sinceMs != null) {
      const uMs = parseTimeMs(s.updatedAt);
      if (uMs == null || uMs < sinceMs) return false;
    }
    return true;
  });

  const total = matched.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const offset = (page - 1) * pageSize;
  const slice = matched.slice(offset, offset + pageSize);
  const content = slice.map((s) => buildOutfitDto(s, productsById, baseUrl));

  return {
    page,
    pageSize,
    total,
    totalPages,
    hasMore: page < totalPages && offset + slice.length < total,
    serverTime: formatServerTime(),
    content
  };
}

function queryExternalOutfitsByProduct(params = {}, baseUrl = '', cfg = {}) {
  const rawPid = String(params.productId || '').trim();
  const rawOuter = String(params.outerProductId || '').trim();
  if (!rawPid && !rawOuter) {
    const err = new Error('请传入 productId 或 outerProductId');
    err.status = 400;
    err.errCode = 'INVALID_PARAM';
    throw err;
  }

  let targetPids = [];
  if (rawPid) {
    targetPids = parseIdListParam(rawPid).slice(0, 1);
  } else {
    targetPids = db.findProductIdsByOuterProductId(rawOuter);
  }

  const colorQuery = String(params.color || '').trim();
  const roleFilter = String(params.role || 'all').trim().toLowerCase();
  if (roleFilter !== 'all' && roleFilter !== 'main' && roleFilter !== 'match') {
    const err = new Error('role 仅支持 all / main / match');
    err.status = 400;
    err.errCode = 'INVALID_PARAM';
    throw err;
  }
  const limit = Math.max(1, Math.min(50, Math.floor(Number(params.limit) || 10)));
  const onlyWnParam = parseBoolParam(params.onlyWoniugou);

  if (!targetPids.length) {
    return {
      productId: rawPid ? Number(rawPid) : null,
      outerProductId: rawOuter || '',
      color: colorQuery,
      total: 0,
      serverTime: formatServerTime(),
      content: []
    };
  }

  const targetPidSet = new Set(targetPids);
  const { sets, productsById } = getEligibleSetsAndProducts(cfg, { onlyWoniugou: onlyWnParam });

  const ranked = [];
  for (const s of sets) {
    const isMain = targetPidSet.has(Number(s.mainPid));
    const matchPidHit = (s.matchPids || []).map(Number).find((mp) => targetPidSet.has(mp));
    const isMatch = !isMain && Boolean(matchPidHit);
    if (!isMain && !isMatch) continue;
    if (roleFilter === 'main' && !isMain) continue;
    if (roleFilter === 'match' && !isMatch) continue;

    let matchTier = isMain ? 1 : 2;
    if (colorQuery) {
      if (isMain) {
        const exact = !s.mainColor || sameColorRef(s.mainColor, colorQuery);
        matchTier = exact ? 1 : 3;
      } else {
        const mc = (s.matchColors && (s.matchColors[matchPidHit] || s.matchColors[String(matchPidHit)])) || null;
        const exact = !mc || sameColorRef(mc, colorQuery);
        matchTier = exact ? 2 : 3;
      }
    }
    ranked.push({ set: s, matchTier, matchedRole: isMain ? 'main' : 'match' });
  }

  ranked.sort((a, b) => {
    if (a.matchTier !== b.matchTier) return a.matchTier - b.matchTier;
    if (Boolean(a.set.isLive) !== Boolean(b.set.isLive)) return b.set.isLive ? 1 : -1;
    const ta = parseTimeMs(a.set.updatedAt) || 0;
    const tb = parseTimeMs(b.set.updatedAt) || 0;
    return tb - ta;
  });

  const primaryPid = targetPids[0];
  const primaryProd = productsById[primaryPid] || db.getProductById(primaryPid, { light: true });
  const content = ranked.slice(0, limit).map((r) => buildOutfitDto(r.set, productsById, baseUrl, {
    matchTier: r.matchTier,
    matchedRole: r.matchedRole
  }));

  return {
    productId: primaryPid,
    outerProductId: (primaryProd && primaryProd.outerProductId) || rawOuter || '',
    color: colorQuery,
    total: ranked.length,
    serverTime: formatServerTime(),
    content
  };
}

function getExternalOutfitDetail(idOrCode, baseUrl = '', cfg = {}) {
  const key = String(idOrCode || '').trim();
  if (!key) {
    const err = new Error('请传入套装 id 或 code');
    err.status = 400;
    err.errCode = 'INVALID_PARAM';
    throw err;
  }
  const upperKey = key.toUpperCase();
  const { sets, productsById } = getEligibleSetsAndProducts(cfg, { onlyWoniugou: false });
  const hit = sets.find((s) => String(s.id) === key || String(s.code || '').toUpperCase() === upperKey);
  if (!hit) return null;
  return buildOutfitDto(hit, productsById, baseUrl);
}

function getApprovedOutfitCount(cfg = {}) {
  return getEligibleSetsAndProducts(cfg).sets.length;
}

module.exports = {
  TIMESTAMP_WINDOW_SEC,
  NONCE_TTL_MS,
  signExternalRequest,
  verifyExternalAuth,
  clearNonceCache,
  resolvePublicBaseUrl,
  toAbsoluteUrl,
  formatServerTime,
  parseTimeMs,
  buildOutfitDto,
  queryExternalOutfits,
  queryExternalOutfitsByProduct,
  getExternalOutfitDetail,
  getApprovedOutfitCount
};
