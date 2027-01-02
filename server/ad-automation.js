'use strict';

const crypto = require('crypto');

/* ============================================================================
   逛逛海淘 / 逛逛运动 · 广告自动化流转模块（素材中心模型）
   ----------------------------------------------------------------------------
   职责分工：
   1. 商品测试：选商品、选原图、逐条生成候选素材、人确认「可用」并修正，由人手动送入流转。
   2. 广告自动化流转：
      - 仅接收商品测试已确认「可用」的素材（不再重做素材、不再做成品包、不再做预检/抽检/拍板）。
      - 将取来的素材以清晰结构化格式展示，支持人做微调与微修整。
      - 支持为素材配置预算、周期、出价、受众、考核与止损放量预设，供 Bot 取用时一并带走
        （预设不用于本后台开关投放，广告实际在 Facebook / Meta 投放）。
      - 由人手动将素材标记为「可供 Bot 取用」，无任何自动流转。
      - 提供 Bot 取用接口与按素材粒度回传广告数据接口（同时保留按产品 ID 汇总视图）。
   ============================================================================ */

const PREP_STATUS_META = {
  pending_review: { key: 'pending_review', label: '待整理微调', order: 1 },
  bot_ready: { key: 'bot_ready', label: '可供 Bot 取用', order: 2 }
};

const CHANNEL_LABELS = {
  meta_fb: 'Facebook',
  meta_ig: 'Instagram',
  tiktok: 'TikTok',
  google_pmax: 'Google PMax',
  line_lap: 'LINE LAP'
};

const CREATIVE_TYPES = {
  image_ad: '单图',
  carousel: '轮播图',
  short_video: '视频',
  ugc_review: 'UGC 种草'
};

const BID_STRATEGY_LABELS = {
  '': '不限 / 未设定',
  lowest_cost: '最低单次成效 (Lowest Cost)',
  cost_cap: '成本上限 (Cost Cap)',
  roas_goal: '目标 ROAS 出价'
};

const PERF_TIER_LABELS = {
  '': '',
  preferred: '优选备投',
  hero: '主推优选'
};

const DEFAULT_LANDING_PAGE_TEMPLATE = 'https://shop.guangguang.tw/product/{product_id}';

function nowIso() {
  return new Date().toISOString();
}

function todayDateStr() {
  const now = new Date(Date.now() + 8 * 3600 * 1000); // Asia/Shanghai
  return now.toISOString().slice(0, 10);
}

function genId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function safeJsonParse(raw, fallback) {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    const v = JSON.parse(raw);
    return v !== null && v !== undefined ? v : fallback;
  } catch (e) {
    return fallback;
  }
}

function parseOptionalNum(v, { min = 0, max = 1e9, integer = false } = {}) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  const val = integer ? Math.round(n) : Math.round(n * 100) / 100;
  if (val < min || val > max) return null;
  return val;
}

function createHttpError(status, message, errCode) {
  const err = new Error(message);
  err.status = status;
  if (errCode) err.errCode = errCode;
  return err;
}

function toAbsoluteUrl(rawUrl, baseUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s) || s.startsWith('data:')) return s;
  const base = String(baseUrl || '').replace(/\/+$/, '');
  if (!base) return s;
  if (s.startsWith('/')) return `${base}${s}`;
  return `${base}/${s}`;
}

function normalizeSourceImages(list) {
  const arr = Array.isArray(list) ? list : [];
  const seen = new Set();
  const out = [];
  for (let i = 0; i < arr.length; i++) {
    const item = arr[i];
    const url = String(typeof item === 'string' ? item : (item && item.url) || '').trim();
    if (!url || seen.has(url)) continue;
    seen.add(url);
    out.push({
      index: (item && Number(item.index)) || (out.length + 1),
      url,
      label: String((item && item.label) || `原图 #${out.length + 1}`).trim(),
      tag: String((item && item.tag) || '商品原图').trim()
    });
  }
  return out;
}

function normalizeFormatOptions(raw, creativeType) {
  const src = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  const type = String(creativeType || 'image_ad');
  if (type === 'carousel') {
    const cnt = Math.max(2, Math.min(10, Math.round(Number(src.carouselCount) || 4)));
    return {
      carouselCount: cnt,
      aspectRatio: String(src.aspectRatio || '1:1').trim() || '1:1',
      slidePlan: String(src.slidePlan || '').trim()
    };
  }
  if (type === 'short_video') {
    const dur = Math.max(5, Math.min(90, Math.round(Number(src.durationSec) || 15)));
    return {
      durationSec: dur,
      aspectRatio: String(src.aspectRatio || '9:16').trim() || '9:16',
      pacing: String(src.pacing || '快节奏种草').trim(),
      audioStyle: String(src.audioStyle || '繁中大字字幕 + 口播旁白').trim(),
      sceneNote: String(src.sceneNote || '').trim()
    };
  }
  return {
    aspectRatio: String(src.aspectRatio || '4:5').trim() || '4:5',
    styleNote: String(src.styleNote || '').trim()
  };
}

function buildLandingPageUrl(template, productId, creativeCode, materialId) {
  const tpl = String(template || DEFAULT_LANDING_PAGE_TEMPLATE).trim() || DEFAULT_LANDING_PAGE_TEMPLATE;
  return tpl
    .replace(/\{product_id\}/gi, String(productId || ''))
    .replace(/\{creative_code\}/gi, encodeURIComponent(String(creativeCode || '')))
    .replace(/\{material_id\}/gi, encodeURIComponent(String(materialId || '')));
}

function formatCreativeSpecTag(creativeType, formatOptions) {
  const type = String(creativeType || 'image_ad');
  const fo = (formatOptions && typeof formatOptions === 'object') ? formatOptions : {};
  if (type === 'carousel') {
    return `轮播图 ${Number(fo.carouselCount) || 4} 张${fo.aspectRatio ? ` · ${fo.aspectRatio}` : ''}`;
  }
  if (type === 'short_video') {
    return `视频 ${Number(fo.durationSec) || 15}s · ${fo.aspectRatio || '9:16'}`;
  }
  if (type === 'ugc_review') return 'UGC 种草';
  return `单图${fo.aspectRatio ? ` · ${fo.aspectRatio}` : ' · 4:5'}`;
}

/* ============================================================================
   1. 数据库 Schema 初始化与幂等迁移
   ============================================================================ */

function initAdAutomationSchema(d) {
  d.exec(`
    CREATE TABLE IF NOT EXISTS ad_flow_materials (
      id TEXT PRIMARY KEY,
      creative_id TEXT NOT NULL UNIQUE,
      creative_code TEXT NOT NULL DEFAULT '',
      product_id INTEGER NOT NULL,
      product_title TEXT NOT NULL DEFAULT '',
      product_image_url TEXT NOT NULL DEFAULT '',
      product_price REAL NOT NULL DEFAULT 0,
      product_stock INTEGER NOT NULL DEFAULT 0,
      source_set_code TEXT NOT NULL DEFAULT '',
      channel TEXT NOT NULL DEFAULT 'meta_fb',
      creative_type TEXT NOT NULL DEFAULT 'image_ad',
      title TEXT NOT NULL DEFAULT '',
      angle TEXT NOT NULL DEFAULT '',
      hook TEXT NOT NULL DEFAULT '',
      primary_copy TEXT NOT NULL DEFAULT '',
      headline TEXT NOT NULL DEFAULT '',
      cta TEXT NOT NULL DEFAULT '立即選購',
      visual_direction TEXT NOT NULL DEFAULT '',
      image_url TEXT NOT NULL DEFAULT '',
      source_images_json TEXT NOT NULL DEFAULT '[]',
      format_options_json TEXT NOT NULL DEFAULT '{}',
      landing_page_url TEXT NOT NULL DEFAULT '',
      prep_status TEXT NOT NULL DEFAULT 'pending_review',
      bot_ready_at TEXT NOT NULL DEFAULT '',
      bot_ready_by TEXT NOT NULL DEFAULT '',
      daily_budget REAL,
      total_budget REAL,
      test_days INTEGER,
      budget_currency TEXT NOT NULL DEFAULT 'TWD',
      bid_strategy TEXT NOT NULL DEFAULT '',
      bid_amount REAL,
      target_audience TEXT NOT NULL DEFAULT '',
      target_cpa REAL,
      target_roas REAL,
      target_ctr REAL,
      stop_loss_spend REAL,
      scale_rule TEXT NOT NULL DEFAULT '',
      preset_note TEXT NOT NULL DEFAULT '',
      bot_fetch_count INTEGER NOT NULL DEFAULT 0,
      last_fetched_at TEXT NOT NULL DEFAULT '',
      last_fetched_by TEXT NOT NULL DEFAULT '',
      external_ad_ref TEXT NOT NULL DEFAULT '',
      perf_tier TEXT NOT NULL DEFAULT '',
      sent_by TEXT NOT NULL DEFAULT '',
      sent_at TEXT NOT NULL,
      updated_by TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ad_material_metrics (
      id TEXT PRIMARY KEY,
      material_id TEXT NOT NULL,
      creative_id TEXT NOT NULL DEFAULT '',
      creative_code TEXT NOT NULL DEFAULT '',
      product_id INTEGER NOT NULL,
      metric_date TEXT NOT NULL,
      spend REAL NOT NULL DEFAULT 0,
      impressions INTEGER NOT NULL DEFAULT 0,
      clicks INTEGER NOT NULL DEFAULT 0,
      orders_count INTEGER NOT NULL DEFAULT 0,
      purchase_value REAL NOT NULL DEFAULT 0,
      roas_7d REAL NOT NULL DEFAULT 0,
      meta_ad_id TEXT NOT NULL DEFAULT '',
      meta_campaign_id TEXT NOT NULL DEFAULT '',
      raw_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(material_id, metric_date)
    );

    CREATE INDEX IF NOT EXISTS idx_adm_product ON ad_flow_materials(product_id);
    CREATE INDEX IF NOT EXISTS idx_adm_prep ON ad_flow_materials(prep_status, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_adm_code ON ad_flow_materials(creative_code);
    CREATE INDEX IF NOT EXISTS idx_amm_mat ON ad_material_metrics(material_id, metric_date DESC);
    CREATE INDEX IF NOT EXISTS idx_amm_prod ON ad_material_metrics(product_id, metric_date DESC);
  `);

  migrateLegacyFlowProductsOnce(d);
}

/**
 * 一次性幂等迁移：如果新表 ad_flow_materials 为空且历史 ad_flow_products 表存在，
 * 将历史已送入流转且在商品测试中已确认可用的素材迁移为 pending_review（绝不自动标为 bot_ready）。
 */
function migrateLegacyFlowProductsOnce(d) {
  try {
    const existingCnt = Number((d.prepare('SELECT COUNT(*) AS c FROM ad_flow_materials').get() || {}).c) || 0;
    if (existingCnt > 0) return;

    const hasLegacyFlow = Boolean(d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='ad_flow_products'").get());
    const hasCreatives = Boolean(d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='product_test_creatives'").get());
    if (!hasLegacyFlow || !hasCreatives) return;

    const legacyProds = d.prepare('SELECT * FROM ad_flow_products').all();
    if (!legacyProds.length) return;

    const settings = getAdAutomationSettings(d);
    const now = nowIso();
    const insertStmt = d.prepare(`
      INSERT OR IGNORE INTO ad_flow_materials (
        id, creative_id, creative_code, product_id, product_title, product_image_url,
        product_price, product_stock, source_set_code,
        channel, creative_type, title, angle, hook, primary_copy, headline, cta,
        visual_direction, image_url, source_images_json, format_options_json,
        landing_page_url, prep_status,
        target_cpa, target_roas, target_ctr, stop_loss_spend, scale_rule, perf_tier,
        sent_by, sent_at, updated_by, updated_at
      ) VALUES (
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, 'pending_review',
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?
      )
    `);

    for (const lp of legacyProds) {
      const pid = Number(lp.product_id);
      const srcIds = safeJsonParse(lp.source_creative_ids_json, []);
      let crRows = [];
      if (Array.isArray(srcIds) && srcIds.length) {
        const ph = srcIds.map(() => '?').join(',');
        crRows = d.prepare(`SELECT * FROM product_test_creatives WHERE id IN (${ph}) AND status = 'approved'`).all(...srcIds);
      }
      if (!crRows.length) {
        crRows = d.prepare("SELECT * FROM product_test_creatives WHERE product_id = ? AND status = 'approved'").all(pid);
      }
      if (!crRows.length) continue;

      const prodRow = d.prepare('SELECT id, title, min_price, total_stock, raw_json FROM products WHERE id = ?').get(pid);
      const prodRaw = prodRow ? safeJsonParse(prodRow.raw_json, {}) : {};
      const prodTitle = String(lp.tw_title || (prodRow && prodRow.title) || `商品 #${pid}`);
      const prodImg = String(prodRaw.productImageUrl || '');
      const prodPrice = Number((prodRow && prodRow.min_price) || lp.live_price || 0) || 0;
      const prodStock = Number((prodRow && prodRow.total_stock) || 0) || 0;

      for (const cr of crRows) {
        const matId = genId('adm');
        const landing = String(lp.landing_page_url || '').trim()
          || buildLandingPageUrl(settings.landingPageTemplate, pid, cr.code, matId);
        const srcImgsJson = cr.source_images_json || '[]';
        const fmtOptsJson = cr.format_options_json || '{}';
        insertStmt.run(
          matId,
          cr.id,
          cr.code || '',
          pid,
          prodTitle,
          prodImg,
          prodPrice,
          prodStock,
          String(lp.source_test_set_code || ''),
          cr.target_channel || 'meta_fb',
          cr.creative_type || 'image_ad',
          cr.title || '',
          cr.angle || '',
          cr.hook || '',
          cr.primary_copy || '',
          cr.headline || '',
          cr.cta || '立即選購',
          cr.visual_direction || '',
          cr.image_url || '',
          srcImgsJson,
          fmtOptsJson,
          landing,
          lp.target_cpa != null ? Number(lp.target_cpa) : null,
          lp.target_roas != null ? Number(lp.target_roas) : null,
          lp.target_ctr != null ? Number(lp.target_ctr) : null,
          lp.stop_loss_spend != null ? Number(lp.stop_loss_spend) : null,
          String(lp.scale_rule || ''),
          String(cr.perf_tier || lp.perf_tier || ''),
          'migration',
          lp.created_at || now,
          'migration',
          now
        );
      }
    }
  } catch (e) {
    // 非阻断式迁移，不影响启动
  }
}

/* ============================================================================
   2. 全局配置（默认落地页模板与默认投放预设模板）
   ============================================================================ */

function getAdAutomationSettings(d) {
  let stored = {};
  try {
    const row = d.prepare("SELECT value FROM settings WHERE key = 'ad_automation_settings'").get();
    if (row && row.value) stored = safeJsonParse(row.value, {}) || {};
  } catch (e) {
    stored = {};
  }
  return {
    landingPageTemplate: String(stored.landingPageTemplate || DEFAULT_LANDING_PAGE_TEMPLATE).trim() || DEFAULT_LANDING_PAGE_TEMPLATE,
    defaultBudgetCurrency: String(stored.defaultBudgetCurrency || 'TWD').trim() || 'TWD',
    defaultDailyBudget: parseOptionalNum(stored.defaultDailyBudget, { min: 1, max: 1e7 }),
    defaultTotalBudget: parseOptionalNum(stored.defaultTotalBudget, { min: 1, max: 1e8 }),
    defaultTestDays: parseOptionalNum(stored.defaultTestDays, { min: 1, max: 365, integer: true }),
    defaultBidStrategy: BID_STRATEGY_LABELS[stored.defaultBidStrategy] !== undefined ? String(stored.defaultBidStrategy || '') : '',
    defaultBidAmount: parseOptionalNum(stored.defaultBidAmount, { min: 1, max: 1e6 }),
    defaultTargetAudience: String(stored.defaultTargetAudience || '').trim(),
    defaultTargetCpa: parseOptionalNum(stored.defaultTargetCpa, { min: 1, max: 1e6 }),
    defaultTargetRoas: parseOptionalNum(stored.defaultTargetRoas, { min: 0.1, max: 100 }),
    defaultTargetCtr: parseOptionalNum(stored.defaultTargetCtr, { min: 0.05, max: 100 }),
    defaultStopLossSpend: parseOptionalNum(stored.defaultStopLossSpend, { min: 1, max: 1e7 }),
    defaultScaleRule: String(stored.defaultScaleRule || '').trim(),
    defaultPresetNote: String(stored.defaultPresetNote || '').trim(),
    updatedAt: stored.updatedAt || ''
  };
}

function saveAdAutomationSettings(d, payload = {}) {
  const cur = getAdAutomationSettings(d);
  const next = {
    landingPageTemplate: payload.landingPageTemplate !== undefined
      ? (String(payload.landingPageTemplate || '').trim() || DEFAULT_LANDING_PAGE_TEMPLATE)
      : cur.landingPageTemplate,
    defaultBudgetCurrency: payload.defaultBudgetCurrency !== undefined
      ? (String(payload.defaultBudgetCurrency || 'TWD').trim() || 'TWD')
      : cur.defaultBudgetCurrency,
    defaultDailyBudget: payload.defaultDailyBudget !== undefined
      ? parseOptionalNum(payload.defaultDailyBudget, { min: 1, max: 1e7 })
      : cur.defaultDailyBudget,
    defaultTotalBudget: payload.defaultTotalBudget !== undefined
      ? parseOptionalNum(payload.defaultTotalBudget, { min: 1, max: 1e8 })
      : cur.defaultTotalBudget,
    defaultTestDays: payload.defaultTestDays !== undefined
      ? parseOptionalNum(payload.defaultTestDays, { min: 1, max: 365, integer: true })
      : cur.defaultTestDays,
    defaultBidStrategy: payload.defaultBidStrategy !== undefined
      ? (BID_STRATEGY_LABELS[payload.defaultBidStrategy] !== undefined ? String(payload.defaultBidStrategy || '') : '')
      : cur.defaultBidStrategy,
    defaultBidAmount: payload.defaultBidAmount !== undefined
      ? parseOptionalNum(payload.defaultBidAmount, { min: 1, max: 1e6 })
      : cur.defaultBidAmount,
    defaultTargetAudience: payload.defaultTargetAudience !== undefined
      ? String(payload.defaultTargetAudience || '').trim()
      : cur.defaultTargetAudience,
    defaultTargetCpa: payload.defaultTargetCpa !== undefined
      ? parseOptionalNum(payload.defaultTargetCpa, { min: 1, max: 1e6 })
      : cur.defaultTargetCpa,
    defaultTargetRoas: payload.defaultTargetRoas !== undefined
      ? parseOptionalNum(payload.defaultTargetRoas, { min: 0.1, max: 100 })
      : cur.defaultTargetRoas,
    defaultTargetCtr: payload.defaultTargetCtr !== undefined
      ? parseOptionalNum(payload.defaultTargetCtr, { min: 0.05, max: 100 })
      : cur.defaultTargetCtr,
    defaultStopLossSpend: payload.defaultStopLossSpend !== undefined
      ? parseOptionalNum(payload.defaultStopLossSpend, { min: 1, max: 1e7 })
      : cur.defaultStopLossSpend,
    defaultScaleRule: payload.defaultScaleRule !== undefined
      ? String(payload.scaleRule || payload.defaultScaleRule || '').trim()
      : cur.defaultScaleRule,
    defaultPresetNote: payload.defaultPresetNote !== undefined
      ? String(payload.defaultPresetNote || '').trim()
      : cur.defaultPresetNote,
    updatedAt: nowIso()
  };

  d.prepare(`
    INSERT INTO settings (key, value, updated_at)
    VALUES ('ad_automation_settings', ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(JSON.stringify(next), next.updatedAt);

  return next;
}

/* ============================================================================
   3. 接收商品测试已确认可用素材（仅由人手动触发，无自动留用/自动放行）
   ============================================================================ */

function resolveProductMeta(d, dbMod, productId) {
  const pid = Number(productId);
  let p = null;
  if (dbMod && typeof dbMod.getProductById === 'function') {
    try { p = dbMod.getProductById(pid, { light: true }); } catch (e) { p = null; }
  }
  if (p) {
    return {
      productId: pid,
      title: String(p.title || `商品 #${pid}`),
      imageUrl: String(p.productImageUrl || ''),
      price: Number(p.minPrice || p.sellPrice || p.originalPrice || 0) || 0,
      stock: Number(p.totalStock || 0) || 0
    };
  }
  try {
    const row = d.prepare('SELECT id, title, min_price, total_stock, raw_json FROM products WHERE id = ?').get(pid);
    if (row) {
      const raw = safeJsonParse(row.raw_json, {});
      return {
        productId: pid,
        title: String(row.title || `商品 #${pid}`),
        imageUrl: String(raw.productImageUrl || ''),
        price: Number(row.min_price || raw.minPrice || 0) || 0,
        stock: Number(row.total_stock || 0) || 0
      };
    }
  } catch (e) {}
  return { productId: pid, title: `商品 #${pid}`, imageUrl: '', price: 0, stock: 0 };
}

function findSourceSetCodeForProduct(d, productId) {
  try {
    const row = d.prepare(`
      SELECT s.code
      FROM product_test_items i
      JOIN product_test_sets s ON s.id = i.set_id
      WHERE i.product_id = ?
      ORDER BY i.updated_at DESC
      LIMIT 1
    `).get(Number(productId));
    return row ? String(row.code || '') : '';
  } catch (e) {
    return '';
  }
}

async function importConfirmedCreativesToAdFlow(d, dbMod, woniugouMod, payload = {}, actor = 'admin') {
  const rawCreativeIds = Array.isArray(payload.creativeIds)
    ? payload.creativeIds.map((x) => String(x || '').trim()).filter(Boolean)
    : [];
  const rawProductIds = Array.isArray(payload.productIds)
    ? payload.productIds.map((x) => Number(x)).filter((n) => Number.isFinite(n) && n > 0)
    : (payload.productId ? [Number(payload.productId)].filter((n) => Number.isFinite(n) && n > 0) : []);
  const forceResync = Boolean(payload.forceResync);

  if (!rawCreativeIds.length && !rawProductIds.length) {
    throw createHttpError(400, '请从商品测试选择已确认「可用」的素材或商品后再送入广告自动化流转');
  }

  let creatives = [];
  if (rawCreativeIds.length) {
    const ph = rawCreativeIds.map(() => '?').join(',');
    const allFound = d.prepare(`SELECT * FROM product_test_creatives WHERE id IN (${ph}) ORDER BY created_at ASC`).all(...rawCreativeIds);
    if (!allFound.length) {
      throw createHttpError(404, '未找到所选的商品测试候选素材');
    }
    const notApproved = allFound.filter((c) => String(c.status || '') !== 'approved');
    if (notApproved.length) {
      throw createHttpError(
        400,
        `仅允许送入已确认「可用」的素材（${notApproved.map((c) => c.code || c.id).join('、')} 尚未确认可用）`
      );
    }
    creatives = allFound;
  } else {
    const ph = rawProductIds.map(() => '?').join(',');
    creatives = d.prepare(`
      SELECT * FROM product_test_creatives
      WHERE product_id IN (${ph}) AND status = 'approved'
      ORDER BY product_id ASC, created_at ASC
    `).all(...rawProductIds);
    if (!creatives.length) {
      throw createHttpError(400, '所选商品暂无已确认「可用」的素材，请先在商品测试确认后再手动送入');
    }
  }

  const settings = getAdAutomationSettings(d);
  const now = nowIso();
  const importedIds = [];
  const resyncedIds = [];
  const skippedIds = [];
  const prodMetaCache = {};
  const setCodeCache = {};

  const existingStmt = d.prepare('SELECT id, prep_status FROM ad_flow_materials WHERE creative_id = ?');
  const insertStmt = d.prepare(`
    INSERT INTO ad_flow_materials (
      id, creative_id, creative_code, product_id, product_title, product_image_url,
      product_price, product_stock, source_set_code,
      channel, creative_type, title, angle, hook, primary_copy, headline, cta,
      visual_direction, image_url, source_images_json, format_options_json,
      landing_page_url, prep_status, budget_currency, perf_tier,
      sent_by, sent_at, updated_by, updated_at
    ) VALUES (
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, 'pending_review', ?, ?,
      ?, ?, ?, ?
    )
  `);
  const resyncStmt = d.prepare(`
    UPDATE ad_flow_materials SET
      creative_code = ?, product_title = ?, product_image_url = ?, product_price = ?, product_stock = ?,
      channel = ?, creative_type = ?, title = ?, angle = ?, hook = ?, primary_copy = ?,
      headline = ?, cta = ?, visual_direction = ?, image_url = ?,
      source_images_json = ?, format_options_json = ?,
      updated_by = ?, updated_at = ?
    WHERE id = ?
  `);

  for (const cr of creatives) {
    const pid = Number(cr.product_id);
    if (!prodMetaCache[pid]) prodMetaCache[pid] = resolveProductMeta(d, dbMod, pid);
    if (setCodeCache[pid] === undefined) setCodeCache[pid] = findSourceSetCodeForProduct(d, pid);
    const pm = prodMetaCache[pid];
    const setCode = setCodeCache[pid];

    const exist = existingStmt.get(cr.id);
    const srcImgs = normalizeSourceImages(safeJsonParse(cr.source_images_json, []));
    const fmtOpts = normalizeFormatOptions(safeJsonParse(cr.format_options_json, {}), cr.creative_type);

    if (exist) {
      if (forceResync) {
        resyncStmt.run(
          cr.code || '',
          pm.title,
          pm.imageUrl,
          pm.price,
          pm.stock,
          cr.target_channel || 'meta_fb',
          cr.creative_type || 'image_ad',
          cr.title || '',
          cr.angle || '',
          cr.hook || '',
          cr.primary_copy || '',
          cr.headline || '',
          cr.cta || '立即選購',
          cr.visual_direction || '',
          cr.image_url || '',
          JSON.stringify(srcImgs),
          JSON.stringify(fmtOpts),
          actor,
          now,
          exist.id
        );
        resyncedIds.push(exist.id);
      } else {
        skippedIds.push(exist.id);
      }
      continue;
    }

    const matId = genId('adm');
    const landingUrl = buildLandingPageUrl(settings.landingPageTemplate, pid, cr.code, matId);
    insertStmt.run(
      matId,
      cr.id,
      cr.code || '',
      pid,
      pm.title,
      pm.imageUrl,
      pm.price,
      pm.stock,
      setCode,
      cr.target_channel || 'meta_fb',
      cr.creative_type || 'image_ad',
      cr.title || '',
      cr.angle || '',
      cr.hook || '',
      cr.primary_copy || '',
      cr.headline || '',
      cr.cta || '立即選購',
      cr.visual_direction || '',
      cr.image_url || '',
      JSON.stringify(srcImgs),
      JSON.stringify(fmtOpts),
      landingUrl,
      settings.defaultBudgetCurrency || 'TWD',
      String(cr.perf_tier || ''),
      actor,
      now,
      actor,
      now
    );
    importedIds.push(matId);
  }

  return {
    ok: true,
    importedCount: importedIds.length,
    resyncedCount: resyncedIds.length,
    skippedCount: skippedIds.length,
    importedMaterialIds: importedIds,
    resyncedMaterialIds: resyncedIds,
    skippedMaterialIds: skippedIds,
    notice: importedIds.length > 0
      ? `已将 ${importedIds.length} 条已确认素材送入广告自动化流转（状态为「待整理微调」，需由人微调并手动确认后才可供 Bot 取用）`
      : (resyncedIds.length > 0
        ? `已同步更新 ${resyncedIds.length} 条流转素材`
        : '所选素材已在广告自动化流转中，未重复写入')
  };
}

/* ============================================================================
   4. 素材微调、投放预设配置、手动标记「可供 Bot 取用」与移除
   ============================================================================ */

function updateAdFlowMaterial(d, dbMod, materialId, payload = {}, actor = 'admin') {
  const row = d.prepare('SELECT * FROM ad_flow_materials WHERE id = ?').get(String(materialId || ''));
  if (!row) throw createHttpError(404, '流转素材不存在');

  const nextChannel = payload.channel !== undefined
    ? (CHANNEL_LABELS[payload.channel] ? String(payload.channel) : row.channel)
    : row.channel;
  const nextType = payload.creativeType !== undefined
    ? (CREATIVE_TYPES[payload.creativeType] ? String(payload.creativeType) : row.creative_type)
    : row.creative_type;

  const curSrcImgs = safeJsonParse(row.source_images_json, []);
  const nextSrcImgs = payload.sourceImages !== undefined
    ? normalizeSourceImages(payload.sourceImages)
    : normalizeSourceImages(curSrcImgs);

  const curFmtOpts = safeJsonParse(row.format_options_json, {});
  const nextFmtOpts = payload.formatOptions !== undefined
    ? normalizeFormatOptions(payload.formatOptions, nextType)
    : normalizeFormatOptions(curFmtOpts, nextType);

  const nextTitle = payload.title !== undefined ? String(payload.title || '').trim() : row.title;
  if (!nextTitle) throw createHttpError(400, '素材名称不能为空');

  const nextAngle = payload.angle !== undefined ? String(payload.angle || '').trim() : row.angle;
  const nextHook = payload.hook !== undefined ? String(payload.hook || '').trim() : row.hook;
  const nextPrimaryCopy = payload.primaryCopy !== undefined ? String(payload.primaryCopy || '').trim() : row.primary_copy;
  const nextHeadline = payload.headline !== undefined ? String(payload.headline || '').trim() : row.headline;
  const nextCta = payload.cta !== undefined ? String(payload.cta || '').trim() : row.cta;
  const nextVisualDirection = payload.visualDirection !== undefined ? String(payload.visualDirection || '').trim() : row.visual_direction;
  const nextImageUrl = payload.imageUrl !== undefined ? String(payload.imageUrl || '').trim() : row.image_url;
  const nextLanding = payload.landingPageUrl !== undefined ? String(payload.landingPageUrl || '').trim() : row.landing_page_url;

  // Delivery presets (do NOT auto-toggle prep_status or delivery!)
  const nextDailyBudget = payload.dailyBudget !== undefined
    ? parseOptionalNum(payload.dailyBudget, { min: 1, max: 1e7 })
    : row.daily_budget;
  const nextTotalBudget = payload.totalBudget !== undefined
    ? parseOptionalNum(payload.totalBudget, { min: 1, max: 1e8 })
    : row.total_budget;
  const nextTestDays = payload.testDays !== undefined
    ? parseOptionalNum(payload.testDays, { min: 1, max: 365, integer: true })
    : row.test_days;
  const nextCurrency = payload.budgetCurrency !== undefined
    ? (String(payload.budgetCurrency || 'TWD').trim() || 'TWD')
    : (row.budget_currency || 'TWD');
  const nextBidStrategy = payload.bidStrategy !== undefined
    ? (BID_STRATEGY_LABELS[payload.bidStrategy] !== undefined ? String(payload.bidStrategy || '') : '')
    : (row.bid_strategy || '');
  const nextBidAmount = payload.bidAmount !== undefined
    ? parseOptionalNum(payload.bidAmount, { min: 1, max: 1e6 })
    : row.bid_amount;
  const nextAudience = payload.targetAudience !== undefined
    ? String(payload.targetAudience || '').trim()
    : (row.target_audience || '');
  const nextTargetCpa = payload.targetCpa !== undefined
    ? parseOptionalNum(payload.targetCpa, { min: 1, max: 1e6 })
    : row.target_cpa;
  const nextTargetRoas = payload.targetRoas !== undefined
    ? parseOptionalNum(payload.targetRoas, { min: 0.1, max: 100 })
    : row.target_roas;
  const nextTargetCtr = payload.targetCtr !== undefined
    ? parseOptionalNum(payload.targetCtr, { min: 0.05, max: 100 })
    : row.target_ctr;
  const nextStopLossSpend = payload.stopLossSpend !== undefined
    ? parseOptionalNum(payload.stopLossSpend, { min: 1, max: 1e7 })
    : row.stop_loss_spend;
  const nextScaleRule = payload.scaleRule !== undefined
    ? String(payload.scaleRule || '').trim()
    : (row.scale_rule || '');
  const nextPresetNote = payload.presetNote !== undefined
    ? String(payload.presetNote || '').trim()
    : (row.preset_note || '');

  const nextPerfTier = payload.perfTier !== undefined
    ? (['', 'preferred', 'hero'].includes(String(payload.perfTier || '')) ? String(payload.perfTier || '') : row.perf_tier)
    : (row.perf_tier || '');

  const now = nowIso();
  d.prepare(`
    UPDATE ad_flow_materials SET
      channel = ?, creative_type = ?, title = ?, angle = ?, hook = ?, primary_copy = ?,
      headline = ?, cta = ?, visual_direction = ?, image_url = ?,
      source_images_json = ?, format_options_json = ?, landing_page_url = ?,
      daily_budget = ?, total_budget = ?, test_days = ?, budget_currency = ?,
      bid_strategy = ?, bid_amount = ?, target_audience = ?,
      target_cpa = ?, target_roas = ?, target_ctr = ?, stop_loss_spend = ?,
      scale_rule = ?, preset_note = ?, perf_tier = ?,
      updated_by = ?, updated_at = ?
    WHERE id = ?
  `).run(
    nextChannel, nextType, nextTitle, nextAngle, nextHook, nextPrimaryCopy,
    nextHeadline, nextCta, nextVisualDirection, nextImageUrl,
    JSON.stringify(nextSrcImgs), JSON.stringify(nextFmtOpts), nextLanding,
    nextDailyBudget, nextTotalBudget, nextTestDays, nextCurrency,
    nextBidStrategy, nextBidAmount, nextAudience,
    nextTargetCpa, nextTargetRoas, nextTargetCtr, nextStopLossSpend,
    nextScaleRule, nextPresetNote, nextPerfTier,
    actor, now, row.id
  );

  // 如果回传后人工更新了优选/主推评级，同步回写商品测试表对应记录的 perf_tier（不影响状态）
  if (payload.perfTier !== undefined && row.creative_id) {
    try {
      d.prepare('UPDATE product_test_creatives SET perf_tier = ?, updated_at = ? WHERE id = ?')
        .run(nextPerfTier, now, row.creative_id);
    } catch (e) {}
  }

  const updated = d.prepare('SELECT * FROM ad_flow_materials WHERE id = ?').get(row.id);
  const metricsMap = loadMaterialMetricsMap(d);
  return {
    ok: true,
    material: hydrateMaterialRow(updated, metricsMap[row.id] || null)
  };
}

function setAdFlowMaterialBotReady(d, dbMod, materialId, payload = {}, actor = 'admin') {
  const row = d.prepare('SELECT * FROM ad_flow_materials WHERE id = ?').get(String(materialId || ''));
  if (!row) throw createHttpError(404, '流转素材不存在');

  const ready = Boolean(payload.ready);
  const now = nowIso();
  if (ready) {
    d.prepare(`
      UPDATE ad_flow_materials SET
        prep_status = 'bot_ready',
        bot_ready_at = ?,
        bot_ready_by = ?,
        updated_by = ?,
        updated_at = ?
      WHERE id = ?
    `).run(now, actor, actor, now, row.id);
  } else {
    d.prepare(`
      UPDATE ad_flow_materials SET
        prep_status = 'pending_review',
        updated_by = ?,
        updated_at = ?
      WHERE id = ?
    `).run(actor, now, row.id);
  }

  const updated = d.prepare('SELECT * FROM ad_flow_materials WHERE id = ?').get(row.id);
  const metricsMap = loadMaterialMetricsMap(d);
  return {
    ok: true,
    material: hydrateMaterialRow(updated, metricsMap[row.id] || null),
    notice: ready
      ? `素材 ${row.creative_code || row.id} 已标记为「可供 Bot 取用」`
      : `素材 ${row.creative_code || row.id} 已撤回为「待整理微调」`
  };
}

function batchApplyPresetToMaterials(d, dbMod, payload = {}, actor = 'admin') {
  const ids = Array.isArray(payload.materialIds)
    ? payload.materialIds.map((x) => String(x || '').trim()).filter(Boolean)
    : [];
  if (!ids.length) throw createHttpError(400, '请先勾选至少 1 条素材');

  const settings = getAdAutomationSettings(d);
  const useDefaults = Boolean(payload.useGlobalDefaults);
  const src = useDefaults
    ? {
        dailyBudget: settings.defaultDailyBudget,
        totalBudget: settings.defaultTotalBudget,
        testDays: settings.defaultTestDays,
        budgetCurrency: settings.defaultBudgetCurrency,
        bidStrategy: settings.defaultBidStrategy,
        bidAmount: settings.defaultBidAmount,
        targetAudience: settings.defaultTargetAudience,
        targetCpa: settings.defaultTargetCpa,
        targetRoas: settings.defaultTargetRoas,
        targetCtr: settings.defaultTargetCtr,
        stopLossSpend: settings.defaultStopLossSpend,
        scaleRule: settings.defaultScaleRule,
        presetNote: settings.defaultPresetNote
      }
    : (payload.preset && typeof payload.preset === 'object' ? payload.preset : {});

  const now = nowIso();
  const stmt = d.prepare(`
    UPDATE ad_flow_materials SET
      daily_budget = ?, total_budget = ?, test_days = ?, budget_currency = ?,
      bid_strategy = ?, bid_amount = ?, target_audience = ?,
      target_cpa = ?, target_roas = ?, target_ctr = ?, stop_loss_spend = ?,
      scale_rule = ?, preset_note = ?,
      updated_by = ?, updated_at = ?
    WHERE id = ?
  `);

  let updatedCount = 0;
  for (const id of ids) {
    const row = d.prepare('SELECT * FROM ad_flow_materials WHERE id = ?').get(id);
    if (!row) continue;
    stmt.run(
      src.dailyBudget !== undefined ? parseOptionalNum(src.dailyBudget, { min: 1, max: 1e7 }) : row.daily_budget,
      src.totalBudget !== undefined ? parseOptionalNum(src.totalBudget, { min: 1, max: 1e8 }) : row.total_budget,
      src.testDays !== undefined ? parseOptionalNum(src.testDays, { min: 1, max: 365, integer: true }) : row.test_days,
      src.budgetCurrency !== undefined ? (String(src.budgetCurrency || 'TWD').trim() || 'TWD') : (row.budget_currency || 'TWD'),
      src.bidStrategy !== undefined ? (BID_STRATEGY_LABELS[src.bidStrategy] !== undefined ? String(src.bidStrategy || '') : '') : (row.bid_strategy || ''),
      src.bidAmount !== undefined ? parseOptionalNum(src.bidAmount, { min: 1, max: 1e6 }) : row.bid_amount,
      src.targetAudience !== undefined ? String(src.targetAudience || '').trim() : (row.target_audience || ''),
      src.targetCpa !== undefined ? parseOptionalNum(src.targetCpa, { min: 1, max: 1e6 }) : row.target_cpa,
      src.targetRoas !== undefined ? parseOptionalNum(src.targetRoas, { min: 0.1, max: 100 }) : row.target_roas,
      src.targetCtr !== undefined ? parseOptionalNum(src.targetCtr, { min: 0.05, max: 100 }) : row.target_ctr,
      src.stopLossSpend !== undefined ? parseOptionalNum(src.stopLossSpend, { min: 1, max: 1e7 }) : row.stop_loss_spend,
      src.scaleRule !== undefined ? String(src.scaleRule || '').trim() : (row.scale_rule || ''),
      src.presetNote !== undefined ? String(src.presetNote || '').trim() : (row.preset_note || ''),
      actor,
      now,
      id
    );
    updatedCount++;
  }

  return {
    ok: true,
    updatedCount,
    notice: `已为 ${updatedCount} 条素材应用投放预设（预设仅随 Bot 取用携带，不触发投放开关）`
  };
}

function removeAdFlowMaterial(d, materialId) {
  const row = d.prepare('SELECT id, creative_code FROM ad_flow_materials WHERE id = ?').get(String(materialId || ''));
  if (!row) throw createHttpError(404, '流转素材不存在');
  d.prepare('DELETE FROM ad_flow_materials WHERE id = ?').run(row.id);
  return {
    ok: true,
    removedId: row.id,
    notice: `已从广告自动化流转移除 ${row.creative_code || row.id}（商品测试原素材不受影响）`
  };
}

/* ============================================================================
   5. 数据回传（严格按素材粒度记录，并保留按产品 ID 汇总）
   ============================================================================ */

function resolveMaterialRowByKey(d, keyObj = {}) {
  const matId = String(keyObj.materialId || keyObj.material_id || keyObj.id || '').trim();
  const crId = String(keyObj.creativeId || keyObj.creative_id || '').trim();
  const crCode = String(keyObj.creativeCode || keyObj.creative_code || '').trim();

  if (matId) {
    const r = d.prepare('SELECT * FROM ad_flow_materials WHERE id = ?').get(matId);
    if (r) return r;
  }
  if (crId) {
    const r = d.prepare('SELECT * FROM ad_flow_materials WHERE creative_id = ?').get(crId);
    if (r) return r;
  }
  if (crCode) {
    const r = d.prepare('SELECT * FROM ad_flow_materials WHERE LOWER(creative_code) = LOWER(?)').get(crCode);
    if (r) return r;
  }
  return null;
}

function ingestMaterialMetrics(d, dbMod, payload = {}) {
  const rawList = Array.isArray(payload.records)
    ? payload.records
    : (Array.isArray(payload.items) ? payload.items : [payload]);

  if (!rawList.length) {
    throw createHttpError(400, '回传数据不能为空');
  }

  const now = nowIso();
  const upsertStmt = d.prepare(`
    INSERT INTO ad_material_metrics (
      id, material_id, creative_id, creative_code, product_id, metric_date,
      spend, impressions, clicks, orders_count, purchase_value, roas_7d,
      meta_ad_id, meta_campaign_id, raw_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(material_id, metric_date) DO UPDATE SET
      spend = excluded.spend,
      impressions = excluded.impressions,
      clicks = excluded.clicks,
      orders_count = excluded.orders_count,
      purchase_value = excluded.purchase_value,
      roas_7d = excluded.roas_7d,
      meta_ad_id = CASE WHEN excluded.meta_ad_id <> '' THEN excluded.meta_ad_id ELSE ad_material_metrics.meta_ad_id END,
      meta_campaign_id = CASE WHEN excluded.meta_campaign_id <> '' THEN excluded.meta_campaign_id ELSE ad_material_metrics.meta_campaign_id END,
      raw_json = excluded.raw_json,
      updated_at = excluded.updated_at
  `);

  const upserted = [];
  const errors = [];

  for (let i = 0; i < rawList.length; i++) {
    const rec = rawList[i] || {};
    const hasKey = Boolean(
      rec.materialId || rec.material_id || rec.creativeId || rec.creative_id || rec.creativeCode || rec.creative_code
    );
    if (!hasKey) {
      errors.push({
        index: i,
        error: '缺少素材标识（materialId / creativeId / creativeCode），回传广告数据必须对应到具体素材'
      });
      continue;
    }

    const mat = resolveMaterialRowByKey(d, rec);
    if (!mat) {
      errors.push({
        index: i,
        key: rec.materialId || rec.material_id || rec.creativeId || rec.creative_id || rec.creativeCode || rec.creative_code,
        error: '未找到对应的广告流转素材记录'
      });
      continue;
    }

    const metricDate = String(rec.metricDate || rec.metric_date || rec.date || todayDateStr()).trim().slice(0, 10);
    const spend = Math.max(0, Number(rec.spend) || 0);
    const impressions = Math.max(0, Math.round(Number(rec.impressions) || 0));
    const clicks = Math.max(0, Math.round(Number(rec.clicks) || 0));
    const ordersCount = Math.max(0, Math.round(Number(rec.ordersCount != null ? rec.ordersCount : rec.orders_count) || 0));
    const purchaseValue = Math.max(0, Number(rec.purchaseValue != null ? rec.purchaseValue : rec.purchase_value) || 0);
    const roasRaw = rec.roas7d != null ? rec.roas7d : rec.roas_7d;
    const roas7d = roasRaw != null && Number.isFinite(Number(roasRaw))
      ? Math.round(Number(roasRaw) * 100) / 100
      : (spend > 0 ? Math.round((purchaseValue / spend) * 100) / 100 : 0);
    const metaAdId = String(rec.metaAdId || rec.meta_ad_id || '').trim();
    const metaCampaignId = String(rec.metaCampaignId || rec.meta_campaign_id || '').trim();

    const rowId = genId('amm');
    upsertStmt.run(
      rowId,
      mat.id,
      mat.creative_id,
      mat.creative_code,
      Number(mat.product_id),
      metricDate,
      Math.round(spend * 100) / 100,
      impressions,
      clicks,
      ordersCount,
      Math.round(purchaseValue * 100) / 100,
      roas7d,
      metaAdId,
      metaCampaignId,
      JSON.stringify(rec),
      now,
      now
    );

    if (metaAdId && !mat.external_ad_ref) {
      d.prepare('UPDATE ad_flow_materials SET external_ad_ref = ?, updated_at = ? WHERE id = ?')
        .run(metaAdId, now, mat.id);
    }

    upserted.push({
      materialId: mat.id,
      creativeId: mat.creative_id,
      creativeCode: mat.creative_code,
      productId: Number(mat.product_id),
      metricDate,
      spend: Math.round(spend * 100) / 100,
      impressions,
      clicks,
      ordersCount,
      purchaseValue: Math.round(purchaseValue * 100) / 100,
      roas7d
    });
  }

  if (!upserted.length && errors.length) {
    throw createHttpError(400, errors[0].error || '回传数据无效', 'MATERIAL_METRICS_INVALID');
  }

  return {
    ok: true,
    upsertedCount: upserted.length,
    errorCount: errors.length,
    items: upserted,
    errors
  };
}

function loadMaterialMetricsMap(d) {
  const rows = d.prepare(`
    SELECT * FROM ad_material_metrics
    ORDER BY metric_date DESC, updated_at DESC
  `).all();

  const map = {};
  for (const r of rows) {
    const mid = String(r.material_id);
    if (!map[mid]) {
      map[mid] = {
        materialId: mid,
        daysCount: 0,
        lastMetricDate: r.metric_date || '',
        spend: 0,
        impressions: 0,
        clicks: 0,
        ordersCount: 0,
        purchaseValue: 0,
        roas7d: 0,
        ctrPct: 0,
        cpa: 0,
        metaAdId: r.meta_ad_id || '',
        metaCampaignId: r.meta_campaign_id || '',
        dailyRows: []
      };
    }
    const agg = map[mid];
    agg.daysCount += 1;
    agg.spend = Math.round((agg.spend + (Number(r.spend) || 0)) * 100) / 100;
    agg.impressions += Number(r.impressions) || 0;
    agg.clicks += Number(r.clicks) || 0;
    agg.ordersCount += Number(r.orders_count) || 0;
    agg.purchaseValue = Math.round((agg.purchaseValue + (Number(r.purchase_value) || 0)) * 100) / 100;
    if (!agg.metaAdId && r.meta_ad_id) agg.metaAdId = r.meta_ad_id;
    if (!agg.metaCampaignId && r.meta_campaign_id) agg.metaCampaignId = r.meta_campaign_id;
    if (agg.dailyRows.length < 14) {
      agg.dailyRows.push({
        metricDate: r.metric_date,
        spend: Number(r.spend) || 0,
        impressions: Number(r.impressions) || 0,
        clicks: Number(r.clicks) || 0,
        ordersCount: Number(r.orders_count) || 0,
        purchaseValue: Number(r.purchase_value) || 0,
        roas7d: Number(r.roas_7d) || 0,
        metaAdId: r.meta_ad_id || '',
        metaCampaignId: r.meta_campaign_id || ''
      });
    }
  }

  for (const mid of Object.keys(map)) {
    const agg = map[mid];
    agg.ctrPct = agg.impressions > 0 ? Math.round((agg.clicks / agg.impressions) * 10000) / 100 : 0;
    agg.cpa = agg.ordersCount > 0 ? Math.round((agg.spend / agg.ordersCount) * 100) / 100 : 0;
    agg.roas7d = agg.spend > 0 ? Math.round((agg.purchaseValue / agg.spend) * 100) / 100 : 0;
  }

  return map;
}

function evaluateMaterialGoalRules(row, metrics) {
  const m = metrics || {
    daysCount: 0, spend: 0, impressions: 0, clicks: 0,
    ordersCount: 0, purchaseValue: 0, roas7d: 0, ctrPct: 0, cpa: 0
  };
  const targetCpa = row.target_cpa != null ? Number(row.target_cpa) : null;
  const targetRoas = row.target_roas != null ? Number(row.target_roas) : null;
  const targetCtr = row.target_ctr != null ? Number(row.target_ctr) : null;
  const stopLossSpend = row.stop_loss_spend != null ? Number(row.stop_loss_spend) : null;
  const scaleRule = String(row.scale_rule || '').trim();

  if (!m.daysCount || (m.spend <= 0 && m.impressions <= 0 && m.ordersCount <= 0)) {
    return {
      verdict: 'no_data',
      verdictLabel: '待回传数据',
      stopLossTriggered: false,
      scaleEligible: false,
      checks: []
    };
  }

  const checks = [];
  let passedGoals = 0;
  let totalGoals = 0;

  if (targetRoas != null && targetRoas > 0) {
    totalGoals++;
    const ok = m.roas7d >= targetRoas;
    if (ok) passedGoals++;
    checks.push({
      key: 'roas',
      label: `目标 ROAS ≥ ${targetRoas}`,
      actual: `${m.roas7d}`,
      ok
    });
  }
  if (targetCpa != null && targetCpa > 0) {
    totalGoals++;
    const ok = m.ordersCount > 0 && m.cpa <= targetCpa;
    if (ok) passedGoals++;
    checks.push({
      key: 'cpa',
      label: `目标 CPA ≤ NT$${targetCpa}`,
      actual: m.ordersCount > 0 ? `NT$${m.cpa}` : '尚无成交',
      ok
    });
  }
  if (targetCtr != null && targetCtr > 0) {
    totalGoals++;
    const ok = m.ctrPct >= targetCtr;
    if (ok) passedGoals++;
    checks.push({
      key: 'ctr',
      label: `目标 CTR ≥ ${targetCtr}%`,
      actual: `${m.ctrPct}%`,
      ok
    });
  }

  let stopLossTriggered = false;
  if (stopLossSpend != null && stopLossSpend > 0) {
    const unprofitable = m.ordersCount === 0 || (targetRoas != null ? m.roas7d < targetRoas : m.roas7d < 1.2);
    stopLossTriggered = m.spend >= stopLossSpend && unprofitable;
    checks.push({
      key: 'stop_loss',
      label: `止损线 NT$${stopLossSpend}`,
      actual: stopLossTriggered ? `已触碰（花费 NT$${m.spend}）` : `未触碰（花费 NT$${m.spend}）`,
      ok: !stopLossTriggered
    });
  }

  const scaleEligible = !stopLossTriggered && (
    (totalGoals > 0 && passedGoals === totalGoals)
    || (totalGoals === 0 && m.roas7d >= 2.0 && m.ordersCount >= 1)
  );

  let verdict = 'observing';
  let verdictLabel = '观察中';
  if (stopLossTriggered) {
    verdict = 'stop_loss_hit';
    verdictLabel = '触碰止损';
  } else if (scaleEligible) {
    verdict = 'scale_ready';
    verdictLabel = scaleRule ? '达标可放量' : '表现赚钱';
  } else if (m.roas7d >= 1.5) {
    verdict = 'profitable';
    verdictLabel = '盈利跑量';
  } else if (m.spend > 0 && m.roas7d < 1.0) {
    verdict = 'loss_making';
    verdictLabel = '偏亏待优化';
  }

  return {
    verdict,
    verdictLabel,
    stopLossTriggered,
    scaleEligible,
    checks
  };
}

/* ============================================================================
   6. Hydrate、Bot 对外接口与后台 Bootstrap / Summary
   ============================================================================ */

function hydrateMaterialRow(row, metricsObj) {
  const sourceImages = normalizeSourceImages(safeJsonParse(row.source_images_json, []));
  const formatOptions = normalizeFormatOptions(safeJsonParse(row.format_options_json, {}), row.creative_type);
  const prepStatus = row.prep_status === 'bot_ready' ? 'bot_ready' : 'pending_review';
  const metrics = metricsObj || {
    materialId: row.id,
    daysCount: 0,
    lastMetricDate: '',
    spend: 0,
    impressions: 0,
    clicks: 0,
    ordersCount: 0,
    purchaseValue: 0,
    roas7d: 0,
    ctrPct: 0,
    cpa: 0,
    metaAdId: '',
    metaCampaignId: '',
    dailyRows: []
  };
  const goalEvaluation = evaluateMaterialGoalRules(row, metrics);
  const hasPreset = Boolean(
    row.daily_budget != null || row.total_budget != null || row.test_days != null
    || row.bid_strategy || row.bid_amount != null || row.target_audience
    || row.target_cpa != null || row.target_roas != null || row.target_ctr != null
    || row.stop_loss_spend != null || row.scale_rule || row.preset_note
  );

  return {
    id: row.id,
    creativeId: row.creative_id,
    creativeCode: row.creative_code || '',
    productId: Number(row.product_id),
    productTitle: row.product_title || `商品 #${row.product_id}`,
    productImageUrl: row.product_image_url || '',
    productPrice: Number(row.product_price) || 0,
    productStock: Number(row.product_stock) || 0,
    sourceSetCode: row.source_set_code || '',
    channel: row.channel || 'meta_fb',
    channelLabel: CHANNEL_LABELS[row.channel] || row.channel || 'Facebook',
    creativeType: row.creative_type || 'image_ad',
    creativeTypeLabel: CREATIVE_TYPES[row.creative_type] || row.creative_type || '单图',
    specTag: formatCreativeSpecTag(row.creative_type, formatOptions),
    title: row.title || '',
    angle: row.angle || '',
    hook: row.hook || '',
    primaryCopy: row.primary_copy || '',
    headline: row.headline || '',
    cta: row.cta || '立即選購',
    visualDirection: row.visual_direction || '',
    imageUrl: row.image_url || '',
    sourceImages,
    formatOptions,
    landingPageUrl: row.landing_page_url || '',
    prepStatus,
    prepStatusLabel: (PREP_STATUS_META[prepStatus] || PREP_STATUS_META.pending_review).label,
    botReadyAt: row.bot_ready_at || '',
    botReadyBy: row.bot_ready_by || '',
    preset: {
      dailyBudget: row.daily_budget != null ? Number(row.daily_budget) : null,
      totalBudget: row.total_budget != null ? Number(row.total_budget) : null,
      testDays: row.test_days != null ? Number(row.test_days) : null,
      budgetCurrency: row.budget_currency || 'TWD',
      bidStrategy: row.bid_strategy || '',
      bidStrategyLabel: BID_STRATEGY_LABELS[row.bid_strategy || ''] || row.bid_strategy || '',
      bidAmount: row.bid_amount != null ? Number(row.bid_amount) : null,
      targetAudience: row.target_audience || '',
      targetCpa: row.target_cpa != null ? Number(row.target_cpa) : null,
      targetRoas: row.target_roas != null ? Number(row.target_roas) : null,
      targetCtr: row.target_ctr != null ? Number(row.target_ctr) : null,
      stopLossSpend: row.stop_loss_spend != null ? Number(row.stop_loss_spend) : null,
      scaleRule: row.scale_rule || '',
      presetNote: row.preset_note || '',
      hasPreset
    },
    botFetchCount: Number(row.bot_fetch_count) || 0,
    lastFetchedAt: row.last_fetched_at || '',
    lastFetchedBy: row.last_fetched_by || '',
    externalAdRef: row.external_ad_ref || '',
    perfTier: row.perf_tier || '',
    perfTierLabel: PERF_TIER_LABELS[row.perf_tier || ''] || '',
    metrics,
    goalEvaluation,
    sentBy: row.sent_by || '',
    sentAt: row.sent_at || '',
    updatedBy: row.updated_by || '',
    updatedAt: row.updated_at || ''
  };
}

function buildBotMaterialPayload(row, baseUrl) {
  const m = hydrateMaterialRow(row, null);
  return {
    materialId: m.id,
    creativeId: m.creativeId,
    creativeCode: m.creativeCode,
    productId: m.productId,
    sourceSetCode: m.sourceSetCode,
    channel: m.channel,
    channelLabel: m.channelLabel,
    creativeType: m.creativeType,
    creativeTypeLabel: m.creativeTypeLabel,
    specTag: m.specTag,
    product: {
      productId: m.productId,
      title: m.productTitle,
      sellPrice: m.productPrice,
      totalStock: m.productStock,
      mainImageUrl: toAbsoluteUrl(m.productImageUrl, baseUrl),
      landingPageUrl: m.landingPageUrl
    },
    creative: {
      title: m.title,
      angle: m.angle,
      hook: m.hook,
      primaryCopy: m.primaryCopy,
      headline: m.headline,
      cta: m.cta,
      visualDirection: m.visualDirection,
      referenceImageUrl: toAbsoluteUrl(m.imageUrl, baseUrl),
      sourceImages: m.sourceImages.map((si) => ({
        index: si.index,
        label: si.label,
        tag: si.tag,
        url: toAbsoluteUrl(si.url, baseUrl)
      })),
      formatOptions: m.formatOptions
    },
    deliveryPreset: {
      dailyBudget: m.preset.dailyBudget,
      totalBudget: m.preset.totalBudget,
      testDays: m.preset.testDays,
      currency: m.preset.budgetCurrency,
      bidStrategy: m.preset.bidStrategy,
      bidStrategyLabel: m.preset.bidStrategyLabel,
      bidAmount: m.preset.bidAmount,
      targetAudience: m.preset.targetAudience,
      goals: {
        targetCpa: m.preset.targetCpa,
        targetRoas: m.preset.targetRoas,
        targetCtr: m.preset.targetCtr,
        stopLossSpend: m.preset.stopLossSpend,
        scaleRule: m.preset.scaleRule
      },
      presetNote: m.preset.presetNote,
      hasPreset: m.preset.hasPreset
    },
    fetchMeta: {
      botFetchCount: m.botFetchCount,
      lastFetchedAt: m.lastFetchedAt,
      lastFetchedBy: m.lastFetchedBy,
      externalAdRef: m.externalAdRef
    },
    botReadyAt: m.botReadyAt,
    updatedAt: m.updatedAt
  };
}

function listBotReadyMaterials(d, dbMod, baseUrl = '', query = {}) {
  const conds = ["prep_status = 'bot_ready'"];
  const params = [];

  if (query.channel && CHANNEL_LABELS[query.channel]) {
    conds.push('channel = ?');
    params.push(String(query.channel));
  }
  if (query.creativeType && CREATIVE_TYPES[query.creativeType]) {
    conds.push('creative_type = ?');
    params.push(String(query.creativeType));
  }
  if (query.productId && Number(query.productId) > 0) {
    conds.push('product_id = ?');
    params.push(Number(query.productId));
  }
  if (query.creativeCode) {
    conds.push('LOWER(creative_code) = LOWER(?)');
    params.push(String(query.creativeCode).trim());
  }
  if (String(query.unfetchedOnly || '') === '1' || query.unfetchedOnly === true) {
    conds.push('bot_fetch_count = 0');
  }
  const limit = Math.max(1, Math.min(200, Number(query.limit) || 100));
  const rows = d.prepare(`
    SELECT * FROM ad_flow_materials
    WHERE ${conds.join(' AND ')}
    ORDER BY bot_ready_at DESC, updated_at DESC
    LIMIT ?
  `).all(...params, limit);

  const materials = rows.map((r) => buildBotMaterialPayload(r, baseUrl));
  return {
    total: materials.length,
    materials,
    // 保留 packages 键作向后兼容过渡读取，实际内容即为素材清单
    packages: materials
  };
}

function getBotMaterialById(d, dbMod, idOrCode, baseUrl = '') {
  const key = String(idOrCode || '').trim();
  const row = resolveMaterialRowByKey(d, { materialId: key, creativeId: key, creativeCode: key });
  if (!row) throw createHttpError(404, '未找到对应素材', 'MATERIAL_NOT_FOUND');
  if (row.prep_status !== 'bot_ready') {
    throw createHttpError(409, `素材 ${row.creative_code || row.id} 仍处于「待整理微调」，需由人手动确认为「可供 Bot 取用」后方可取用`, 'MATERIAL_NOT_READY');
  }
  return {
    material: buildBotMaterialPayload(row, baseUrl)
  };
}

function recordBotMaterialFetch(d, dbMod, idOrCode, payload = {}, baseUrl = '') {
  const key = String(idOrCode || '').trim();
  const row = resolveMaterialRowByKey(d, { materialId: key, creativeId: key, creativeCode: key });
  if (!row) throw createHttpError(404, '未找到对应素材', 'MATERIAL_NOT_FOUND');
  if (row.prep_status !== 'bot_ready') {
    throw createHttpError(409, `素材 ${row.creative_code || row.id} 尚未被人工确认为「可供 Bot 取用」`, 'MATERIAL_NOT_READY');
  }

  const botName = String(payload.botId || payload.agentId || payload.fetchedBy || 'meta_bot').trim();
  const extRef = String(payload.externalAdRef || payload.metaAdId || payload.metaCampaignId || '').trim();
  const now = nowIso();
  const nextCnt = (Number(row.bot_fetch_count) || 0) + 1;

  d.prepare(`
    UPDATE ad_flow_materials SET
      bot_fetch_count = ?,
      last_fetched_at = ?,
      last_fetched_by = ?,
      external_ad_ref = CASE WHEN ? <> '' THEN ? ELSE external_ad_ref END,
      updated_at = ?
    WHERE id = ?
  `).run(nextCnt, now, botName, extRef, extRef, now, row.id);

  const updated = d.prepare('SELECT * FROM ad_flow_materials WHERE id = ?').get(row.id);
  return {
    ok: true,
    materialId: updated.id,
    creativeId: updated.creative_id,
    creativeCode: updated.creative_code,
    botFetchCount: Number(updated.bot_fetch_count) || 0,
    lastFetchedAt: updated.last_fetched_at,
    lastFetchedBy: updated.last_fetched_by,
    externalAdRef: updated.external_ad_ref || '',
    material: buildBotMaterialPayload(updated, baseUrl)
  };
}

function getAdAutomationSummary(d) {
  let row = null;
  let metRow = null;
  try {
    row = d.prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN prep_status = 'bot_ready' THEN 1 ELSE 0 END) AS bot_ready_cnt,
        SUM(CASE WHEN prep_status <> 'bot_ready' THEN 1 ELSE 0 END) AS pending_cnt,
        SUM(CASE WHEN bot_fetch_count > 0 THEN 1 ELSE 0 END) AS fetched_cnt,
        SUM(CASE WHEN daily_budget IS NOT NULL OR total_budget IS NOT NULL OR test_days IS NOT NULL OR target_audience <> '' OR bid_strategy <> '' THEN 1 ELSE 0 END) AS preset_cnt
      FROM ad_flow_materials
    `).get();
    metRow = d.prepare(`
      SELECT
        COUNT(DISTINCT material_id) AS mat_cnt,
        COALESCE(SUM(spend), 0) AS spend,
        COALESCE(SUM(purchase_value), 0) AS rev,
        COALESCE(SUM(orders_count), 0) AS orders
      FROM ad_material_metrics
    `).get();
  } catch (e) {}

  const totalSpend = Math.round((Number(metRow && metRow.spend) || 0) * 100) / 100;
  const totalRevenue = Math.round((Number(metRow && metRow.rev) || 0) * 100) / 100;
  const overallRoas = totalSpend > 0 ? Math.round((totalRevenue / totalSpend) * 100) / 100 : 0;

  return {
    materialCount: Number(row && row.total) || 0,
    pendingPrepCount: Number(row && row.pending_cnt) || 0,
    botReadyCount: Number(row && row.bot_ready_cnt) || 0,
    botFetchedCount: Number(row && row.fetched_cnt) || 0,
    presetConfiguredCount: Number(row && row.preset_cnt) || 0,
    metricsMaterialCount: Number(metRow && metRow.mat_cnt) || 0,
    totalSpend,
    totalRevenue,
    totalOrders: Number(metRow && metRow.orders) || 0,
    overallRoas,
    openAlertCount: 0
  };
}

function getAdAutomationBootstrap(d, dbMod, query = {}) {
  const settings = getAdAutomationSettings(d);
  const metricsMap = loadMaterialMetricsMap(d);
  const rows = d.prepare(`
    SELECT * FROM ad_flow_materials
    ORDER BY
      CASE WHEN prep_status = 'pending_review' THEN 0 ELSE 1 END,
      updated_at DESC,
      sent_at DESC
  `).all();

  const materials = rows.map((r) => hydrateMaterialRow(r, metricsMap[r.id] || null));

  // 按产品 ID 汇总（仅作为辅助合计视图，不替代单条素材明细）
  const prodMap = {};
  for (const m of materials) {
    const pid = m.productId;
    if (!prodMap[pid]) {
      prodMap[pid] = {
        productId: pid,
        productTitle: m.productTitle,
        productImageUrl: m.productImageUrl,
        productPrice: m.productPrice,
        sourceSetCode: m.sourceSetCode,
        materialCount: 0,
        botReadyCount: 0,
        botFetchedCount: 0,
        materialIds: [],
        materialCodes: [],
        metricsMaterialCount: 0,
        spend: 0,
        impressions: 0,
        clicks: 0,
        ordersCount: 0,
        purchaseValue: 0,
        ctrPct: 0,
        cpa: 0,
        roas7d: 0
      };
    }
    const g = prodMap[pid];
    g.materialCount += 1;
    if (m.prepStatus === 'bot_ready') g.botReadyCount += 1;
    if (m.botFetchCount > 0) g.botFetchedCount += 1;
    g.materialIds.push(m.id);
    if (m.creativeCode) g.materialCodes.push(m.creativeCode);
    if (m.metrics && m.metrics.daysCount > 0) {
      g.metricsMaterialCount += 1;
      g.spend = Math.round((g.spend + m.metrics.spend) * 100) / 100;
      g.impressions += m.metrics.impressions;
      g.clicks += m.metrics.clicks;
      g.ordersCount += m.metrics.ordersCount;
      g.purchaseValue = Math.round((g.purchaseValue + m.metrics.purchaseValue) * 100) / 100;
    }
  }

  const productTotals = Object.values(prodMap).map((g) => {
    g.ctrPct = g.impressions > 0 ? Math.round((g.clicks / g.impressions) * 10000) / 100 : 0;
    g.cpa = g.ordersCount > 0 ? Math.round((g.spend / g.ordersCount) * 100) / 100 : 0;
    g.roas7d = g.spend > 0 ? Math.round((g.purchaseValue / g.spend) * 100) / 100 : 0;
    return g;
  }).sort((a, b) => (b.spend - a.spend) || (b.materialCount - a.materialCount));

  return {
    summary: getAdAutomationSummary(d),
    settings,
    materials,
    productTotals,
    meta: {
      prepStatusMeta: PREP_STATUS_META,
      channelLabels: CHANNEL_LABELS,
      creativeTypes: CREATIVE_TYPES,
      bidStrategyLabels: BID_STRATEGY_LABELS,
      perfTierLabels: PERF_TIER_LABELS
    }
  };
}

function simulateBotAction(d, dbMod, baseUrl, payload = {}) {
  const act = String(payload.action || '').trim();
  if (act === 'bot_fetch') {
    let targetId = String(payload.materialId || '').trim();
    if (!targetId) {
      const firstReady = d.prepare("SELECT id FROM ad_flow_materials WHERE prep_status = 'bot_ready' ORDER BY bot_ready_at DESC LIMIT 1").get();
      if (!firstReady) throw createHttpError(400, '暂无「可供 Bot 取用」的素材，请先由人手动标记后再联调');
      targetId = firstReady.id;
    }
    return recordBotMaterialFetch(d, dbMod, targetId, {
      botId: payload.botId || 'meta_bot_sandbox',
      externalAdRef: payload.externalAdRef || `meta_ad_${Date.now().toString(36)}`
    }, baseUrl);
  }
  if (act === 'push_material_metrics') {
    let targetId = String(payload.materialId || '').trim();
    if (!targetId) {
      const firstMat = d.prepare('SELECT id FROM ad_flow_materials ORDER BY bot_fetch_count DESC, updated_at DESC LIMIT 1').get();
      if (!firstMat) throw createHttpError(400, '当前流转池暂无素材，请先从商品测试送入已确认素材');
      targetId = firstMat.id;
    }
    const spend = payload.spend != null ? Number(payload.spend) : 1280;
    const impressions = payload.impressions != null ? Number(payload.impressions) : 18600;
    const clicks = payload.clicks != null ? Number(payload.clicks) : 412;
    const ordersCount = payload.ordersCount != null ? Number(payload.ordersCount) : 5;
    const purchaseValue = payload.purchaseValue != null ? Number(payload.purchaseValue) : 4350;
    return ingestMaterialMetrics(d, dbMod, {
      records: [{
        materialId: targetId,
        metricDate: payload.metricDate || todayDateStr(),
        spend,
        impressions,
        clicks,
        ordersCount,
        purchaseValue,
        metaAdId: payload.metaAdId || `meta_ad_sim_${Date.now().toString(36)}`,
        metaCampaignId: payload.metaCampaignId || 'meta_camp_sim'
      }]
    });
  }
  throw createHttpError(400, '不支持的模拟操作，仅支持 bot_fetch / push_material_metrics');
}

/* ---------- 兼容旧调用方的安全空操作接口 ---------- */
function listOpenAlertsSummary() {
  return { openCount: 0, criticalCount: 0, alerts: [] };
}

function scanSyncedProductsForAdAlerts() {
  return { ok: true, scannedCount: 0, alertsCreated: 0 };
}

module.exports = {
  PREP_STATUS_META,
  CHANNEL_LABELS,
  CREATIVE_TYPES,
  BID_STRATEGY_LABELS,
  PERF_TIER_LABELS,
  initAdAutomationSchema,
  getAdAutomationSettings,
  saveAdAutomationSettings,
  importConfirmedCreativesToAdFlow,
  extractCreativesIntoAdFlow: importConfirmedCreativesToAdFlow,
  updateAdFlowMaterial,
  setAdFlowMaterialBotReady,
  batchApplyPresetToMaterials,
  removeAdFlowMaterial,
  ingestMaterialMetrics,
  evaluateMaterialGoalRules,
  listBotReadyMaterials,
  getBotMaterialById,
  recordBotMaterialFetch,
  getAdAutomationSummary,
  getAdAutomationBootstrap,
  simulateBotAction,
  listOpenAlertsSummary,
  scanSyncedProductsForAdAlerts
};
