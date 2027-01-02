'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');
const woniugou = require('./woniugou');
const auth = require('./auth');
const ai = require('./ai');
const outfitEngine = require('./outfit-engine');
const rawData = require('./raw-data');
const productTest = require('./product-test');
const adAutomation = require('./ad-automation');

const ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_DB_PATH = path.resolve(ROOT_DIR, process.env.DB_PATH || 'data/ggtj.db');

let db = null;

function formatDateTime(date) {
  const d = (date instanceof Date && Number.isFinite(date.getTime())) ? date : new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function nowIso() {
  return formatDateTime(new Date());
}

function nowShort() {
  return nowIso();
}

function parseDateTime(raw, refDate) {
  if (raw == null || raw === '') return null;
  if (raw instanceof Date) {
    return Number.isFinite(raw.getTime()) ? raw : null;
  }
  const s = String(raw).trim();
  if (!s) return null;
  const ref = (refDate instanceof Date && Number.isFinite(refDate.getTime())) ? refDate : new Date();

  if (/^\d{10}$/.test(s)) {
    const d = new Date(Number(s) * 1000);
    return Number.isFinite(d.getTime()) ? d : null;
  }
  if (/^\d{13}$/.test(s)) {
    const d = new Date(Number(s));
    return Number.isFinite(d.getTime()) ? d : null;
  }

  const mStd = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?(?:\.\d+)?)?$/);
  if (mStd) {
    const yr = Number(mStd[1]);
    const mo = Number(mStd[2]);
    const dy = Number(mStd[3]);
    const hr = mStd[4] != null ? Number(mStd[4]) : 0;
    const mi = mStd[5] != null ? Number(mStd[5]) : 0;
    const sc = mStd[6] != null ? Number(mStd[6]) : 0;
    if (mo >= 1 && mo <= 12 && dy >= 1 && dy <= 31 && hr >= 0 && hr <= 23 && mi >= 0 && mi <= 59 && sc >= 0 && sc <= 59) {
      const d = new Date(yr, mo - 1, dy, hr, mi, sc);
      if (Number.isFinite(d.getTime()) && d.getFullYear() === yr && d.getMonth() === mo - 1 && d.getDate() === dy) {
        return d;
      }
    }
    return null;
  }

  const mRel = s.match(/^(今天|昨天|前天)\s*(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/);
  if (mRel) {
    const dayOffset = mRel[1] === '昨天' ? -1 : (mRel[1] === '前天' ? -2 : 0);
    const hr = Number(mRel[2]);
    const mi = Number(mRel[3]);
    const sc = mRel[4] != null ? Number(mRel[4]) : 0;
    if (hr >= 0 && hr <= 23 && mi >= 0 && mi <= 59 && sc >= 0 && sc <= 59) {
      const d = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() + dayOffset, hr, mi, sc);
      if (dayOffset === 0 && d.getTime() > ref.getTime() + 5 * 60 * 1000) {
        d.setDate(d.getDate() - 1);
      }
      return d;
    }
    return null;
  }
  if (s === '刚刚') return new Date(ref.getTime());

  if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}[T\s]\d{1,2}:\d{1,2}/.test(s) || /(?:GMT|UTC|Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    const ms = Date.parse(s);
    if (Number.isFinite(ms)) {
      return new Date(ms);
    }
  }
  return null;
}

function normalizeDateTime(raw, opts = {}) {
  const ref = (opts && opts.refDate instanceof Date && Number.isFinite(opts.refDate.getTime()))
    ? opts.refDate
    : new Date();
  const parsed = parseDateTime(raw, ref);
  if (parsed) return formatDateTime(parsed);
  if (opts && opts.fallbackNow === false) return '';
  return formatDateTime(ref);
}

function safeJsonParse(str, fallback) {
  try { return str ? JSON.parse(str) : fallback; } catch (e) { return fallback; }
}

function loadLegacySeed() {
  const sandbox = {
    window: {},
    localStorage: { getItem: () => null, setItem: () => {} }
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT_DIR, 'js/mock-data.js'), 'utf8'), sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT_DIR, 'js/bundle-data.js'), 'utf8'), sandbox);
  return {
    mockData: sandbox.window.GG_DATA || { products: [] },
    bundleData: sandbox.window.GG_BUNDLE_DEFAULT || sandbox.window.GG_BUNDLE || {}
  };
}

const NATIVE_CAT_TREE = {
  250358: ['服裝', '女裝', '短袖T恤'],
  250151: ['服裝', '男裝', '夾克外套'],
  250105: ['服裝', '男裝', '馬甲背心'],
  247941: ['服裝', '女裝', '休閑西裝外套'],
  249858: ['運動鞋', '男鞋', '戶外工裝鞋'],
  249802: ['運動鞋', '男鞋', '飛織運動鞋'],
  249800: ['運動鞋', '情侶鞋', '厚底小白鞋'],
  249878: ['包袋', '休閒包', '斜跨月牙包'],
  249453: ['包袋', '女包', '單肩托特包']
};

const NATIVE_COST_MAP = {
  250358: 310, 250151: 420, 250105: 590, 247941: 460,
  249800: 270, 249802: 330, 249858: 450,
  249878: 210, 249453: 240
};

function defaultPairedSets() {
  return [
    { id: 'ps_250151_250105_249800', code: 'DP-1001', auditStatus: 'approved', mainPid: 250151, matchPids: [250105, 249800], name: '经典百搭小白鞋方案', tplName: '運動穿搭三件組', rate: 0.8, source: 'ai', styleLabel: '百搭通勤', enabled: true, isLive: true, updatedAt: '2026-12-29 10:15:00' },
    { id: 'ps_250151_250105_249802', code: 'DP-1002', auditStatus: 'approved', mainPid: 250151, matchPids: [250105, 249802], name: '潮流飞织机能方案', tplName: '運動穿搭三件組', rate: 0.8, source: 'ai', styleLabel: '运动街头', enabled: true, isLive: false, updatedAt: '2026-12-29 10:15:00' },
    { id: 'ps_250151_250105_249858', code: 'DP-1003', auditStatus: 'approved', mainPid: 250151, matchPids: [250105, 249858], name: '大地色户外工装方案', tplName: '運動穿搭三件組', rate: 0.8, source: 'manual', styleLabel: '手工精调', enabled: true, isLive: false, updatedAt: '2026-12-28 18:40:00' },
    { id: 'ps_250358_250151_249800', code: 'DP-1004', auditStatus: 'approved', mainPid: 250358, matchPids: [250151, 249800], name: '女士灰T夹克小白鞋套装', tplName: '運動穿搭三件組', rate: 0.8, source: 'ai', styleLabel: '百搭通勤', enabled: true, isLive: false, updatedAt: '2026-12-29 11:02:00' },
    { id: 'ps_250358_250151_249802', code: 'DP-1005', auditStatus: 'approved', mainPid: 250358, matchPids: [250151, 249802], name: '女士运动飞织叠穿套装', tplName: '運動穿搭三件組', rate: 0.8, source: 'ai', styleLabel: '运动街头', enabled: true, isLive: false, updatedAt: '2026-12-29 11:02:00' },
    { id: 'ps_250358_250151_249858', code: 'DP-1006', auditStatus: 'approved', mainPid: 250358, matchPids: [250151, 249858], name: '女士机能工装高帮套装', tplName: '運動穿搭三件組', rate: 0.8, source: 'manual', styleLabel: '手工精调', enabled: false, isLive: false, updatedAt: '2026-12-28 16:20:00' },
    { id: 'ps_250105_250151_249800', code: 'DP-1007', auditStatus: 'approved', mainPid: 250105, matchPids: [250151, 249800], name: '马甲叠穿夹克小白鞋套装', tplName: '運動穿搭三件組', rate: 0.8, source: 'ai', styleLabel: '百搭通勤', enabled: true, isLive: false, updatedAt: '2026-12-29 09:30:00' },
    { id: 'ps_250105_250151_249802', code: 'DP-1008', auditStatus: 'approved', mainPid: 250105, matchPids: [250151, 249802], name: '马甲潮流飞织运动套装', tplName: '運動穿搭三件組', rate: 0.8, source: 'ai', styleLabel: '运动街头', enabled: true, isLive: false, updatedAt: '2026-12-29 09:30:00' },
    { id: 'ps_249800_250151_250105', code: 'DP-1009', auditStatus: 'pending', mainPid: 249800, matchPids: [250151, 250105], name: '小白鞋通勤夹克马甲套', tplName: '運動穿搭三件組', rate: 0.8, source: 'ai', styleLabel: 'AI 一键搭配', enabled: true, isLive: false, updatedAt: '2026-12-29 14:20:00' },
    { id: 'ps_249878_250358_249800', code: 'DP-1010', auditStatus: 'pending', mainPid: 249878, matchPids: [250358, 249800], name: '月牙包轻运动出行套装', tplName: '運動穿搭三件組', rate: 0.8, source: 'manual', styleLabel: '单独选品搭配', enabled: true, isLive: false, updatedAt: '2026-12-29 14:35:00' }
  ];
}

function isLegacyPrototypeOutfitUrl(u) {
  return /(?:^|\/)image\/outfits\//i.test(String(u || '').trim());
}

function sanitizeNonPrototypeUrl(u) {
  const s = String(u || '').trim();
  return (!s || isLegacyPrototypeOutfitUrl(s)) ? '' : s;
}

function sanitizeBundleCfgObject(cfg) {
  const out = (cfg && typeof cfg === 'object') ? Object.assign({}, cfg) : {};
  if (out.outfitLooks && typeof out.outfitLooks === 'object') {
    const cleanLooks = {};
    for (const [k, v] of Object.entries(out.outfitLooks)) {
      const clean = sanitizeNonPrototypeUrl(v);
      if (clean) cleanLooks[k] = clean;
    }
    out.outfitLooks = cleanLooks;
  }
  return out;
}

function defaultModels() {
  return [
    {
      id: 'm_02', code: 'M-01', name: '活力都市女模 · Mia',
      photo: '',
      region: '台湾', gender: '女', ageGroup: '18-29岁',
      occupation: '设计/创意', heightRange: '163-169cm (标准女)', height: 165, weight: 50, size: 'S / 37',
      bodyType: '纤瘦高挑', tier: '年轻白领 · 复购主力',
      interests: ['健身瑜伽', '咖啡探店', '摄影旅行'],
      styles: ['百搭通勤', '轻运动'], seasons: ['春', '夏', '秋'], enabled: true
    },
    {
      id: 'm_04', code: 'M-02', name: '优雅通勤女模 · Chloe',
      photo: '',
      region: '台湾', gender: '女', ageGroup: '25-38岁',
      occupation: '金融/白领', heightRange: '163-169cm (标准女)', height: 168, weight: 54, size: 'M / 38',
      bodyType: '匀称标准', tier: '高频老客 · 中高客单',
      interests: ['咖啡探店', '摄影旅行'],
      styles: ['商务休闲', '百搭通勤'], seasons: ['春', '秋', '冬'], enabled: true
    }
  ];
}

function purgeLegacyPrototypeOutfitImages(d) {
  // 1) 清除 settings.bundle_cfg.outfitLooks 中所有原型时期穿搭图
  const rawCfg = getSetting(d, 'bundle_cfg', '');
  if (rawCfg) {
    const parsed = safeJsonParse(rawCfg, null);
    if (parsed && parsed.outfitLooks && typeof parsed.outfitLooks === 'object') {
      const hasLegacy = Object.values(parsed.outfitLooks).some((u) => isLegacyPrototypeOutfitUrl(u));
      if (hasLegacy) {
        setSetting(d, 'bundle_cfg', JSON.stringify(sanitizeBundleCfgObject(parsed)));
      }
    }
  }

  // 2) 清除模特档案中的原型图与原型男模演示记录
  d.prepare("UPDATE models SET photo = '' WHERE lower(photo) LIKE '%image/outfits/%'").run();
  d.prepare("DELETE FROM models WHERE id IN ('m_01', 'm_03') AND is_mock = 1").run();

  // 3) 清除搭配方案中的原型模特图 / 摆拍图与 matched_model_json 内残留原型图
  d.prepare("UPDATE paired_sets SET model_look_url = '' WHERE lower(model_look_url) LIKE '%image/outfits/%'").run();
  d.prepare("UPDATE paired_sets SET flatlay_url = '' WHERE lower(flatlay_url) LIKE '%image/outfits/%'").run();
  const matchedRows = d.prepare("SELECT id, matched_model_json FROM paired_sets WHERE lower(coalesce(matched_model_json, '')) LIKE '%image/outfits/%'").all();
  if (matchedRows.length) {
    const updMatch = d.prepare('UPDATE paired_sets SET matched_model_json = ? WHERE id = ?');
    for (const row of matchedRows) {
      const mm = safeJsonParse(row.matched_model_json, null);
      if (mm && typeof mm === 'object' && isLegacyPrototypeOutfitUrl(mm.photo)) {
        mm.photo = '';
        updMatch.run(JSON.stringify(mm), row.id);
      }
    }
  }

  // 4) 清除已保存购物车套装中的原型上身图 URL
  const cartRows = d.prepare("SELECT visitor_id, bundles_json FROM shop_carts WHERE lower(coalesce(bundles_json, '')) LIKE '%image/outfits/%'").all();
  if (cartRows.length) {
    const updCart = d.prepare('UPDATE shop_carts SET bundles_json = ? WHERE visitor_id = ?');
    for (const row of cartRows) {
      const bundles = safeJsonParse(row.bundles_json, []);
      if (Array.isArray(bundles)) {
        let changed = false;
        const cleaned = bundles.map((b) => {
          if (b && isLegacyPrototypeOutfitUrl(b.lookUrl)) {
            changed = true;
            return Object.assign({}, b, { lookUrl: '' });
          }
          return b;
        });
        if (changed) updCart.run(JSON.stringify(cleaned), row.visitor_id);
      }
    }
  }
}

const LEGACY_PURGE_MIGRATION_KEY = 'migration_purge_legacy_pre_hmac_products_v1';

function isLegacyPreHmacProductRow(row) {
  if (!row) return false;
  if (String(row.source || '') === 'native') return true;
  if (Number(row.is_mock) !== 0) return true;
  const raw = safeJsonParse(row.raw_json, null);
  if (!raw || typeof raw !== 'object') return true;
  const isNewHmac = Array.isArray(raw.skus) && Array.isArray(raw.categoryIds);
  return !isNewHmac;
}

function getLegacyCleanupSummary(d) {
  const conn = d || getDb();
  const raw = getSetting(conn, LEGACY_PURGE_MIGRATION_KEY, '');
  return raw ? safeJsonParse(raw, null) : null;
}

function purgeLegacyPreHmacProductsOnce(d) {
  if (getSetting(d, LEGACY_PURGE_MIGRATION_KEY, '')) return null;
  const result = deleteProductsCascade({
    db: d,
    mode: 'legacy',
    purgeOrphanPairedSets: true,
    action: '清理历史旧商品及搭配',
    detailPrefix: '自动迁移：清除旧版内置/接口历史商品与关联搭配方案'
  });
  setSetting(d, 'legacy_seed_disabled', '1');
  const summary = {
    ranAt: nowIso(),
    deletedProductCount: result.deletedProductCount,
    deletedPairedSetCount: result.deletedPairedSetCount,
    remainingProductCount: result.remainingProductCount,
    remainingPairedSetCount: result.remainingPairedSetCount
  };
  setSetting(d, LEGACY_PURGE_MIGRATION_KEY, JSON.stringify(summary));
  return summary;
}

const GENDER_RECOMPUTE_MIGRATION_KEY = 'migration_recompute_product_genders_v1';

function getGenderRecomputeSummary(d) {
  const conn = d || getDb();
  const raw = getSetting(conn, GENDER_RECOMPUTE_MIGRATION_KEY, '');
  return raw ? safeJsonParse(raw, null) : null;
}

function recomputeProductGendersOnce(d) {
  if (getSetting(d, GENDER_RECOMPUTE_MIGRATION_KEY, '')) return null;
  const rows = d.prepare(`
    SELECT id, title, original_title, keywords, cat_l1, cat_l2, cat_l3, organize, category_name, category_names_json, gender
    FROM products
  `).all();
  let updatedCount = 0;
  let femaleCount = 0;
  let maleCount = 0;
  let unisexCount = 0;
  const upd = d.prepare('UPDATE products SET gender = ? WHERE id = ?');
  d.exec('BEGIN');
  try {
    for (const r of rows) {
      const nextGender = woniugou.inferGenderFromProduct(
        [r.cat_l1, r.cat_l2, r.cat_l3],
        r.title,
        0,
        {
          organize: r.organize || '',
          categoryName: r.category_name || '',
          categoryNames: safeJsonParse(r.category_names_json, []),
          originalTitle: r.original_title || '',
          keywords: r.keywords || ''
        }
      );
      if (nextGender === 2) femaleCount++;
      else if (nextGender === 1) maleCount++;
      else unisexCount++;
      if (Number(r.gender) !== nextGender) {
        upd.run(nextGender, Number(r.id));
        updatedCount++;
      }
    }
    const summary = {
      ranAt: nowIso(),
      scannedCount: rows.length,
      updatedCount,
      femaleCount,
      maleCount,
      unisexCount
    };
    setSetting(d, GENDER_RECOMPUTE_MIGRATION_KEY, JSON.stringify(summary));
    if (updatedCount > 0) {
      d.prepare(`
        INSERT INTO sync_logs (action, mode, target, count, status, detail, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        '重算商品性别',
        'local',
        `全库 ${rows.length} 款`,
        updatedCount,
        'ok',
        `自动迁移：修正 ${updatedCount} 款商品性别（女款 ${femaleCount} / 男款 ${maleCount} / 中性 ${unisexCount}）`,
        nowIso()
      );
    }
    d.exec('COMMIT');
    return summary;
  } catch (err) {
    try { d.exec('ROLLBACK'); } catch (e) {}
    throw err;
  }
}

const STYLE_PROFILE_MIGRATION_KEY = `migration_style_profiles_v${outfitEngine.CURRENT_PROFILE_VERSION}`;

function rebuildAllProductStyleProfiles(dArg, opts = {}) {
  const d = dArg || getDb();
  const onlyMissing = Boolean(opts.onlyMissing);
  const whereSql = onlyMissing
    ? 'WHERE coalesce(profile_version, 0) < ? OR coalesce(wear_slot, \'\') = \'\''
    : '';
  const rows = onlyMissing
    ? d.prepare(`
        SELECT id, title, original_title, description, keywords, tags,
               cat_l1, cat_l2, cat_l3, organize, category_name, category_names_json,
               min_price, max_price, original_price, product_params_kv_json, product_attributes_json,
               visual_profile_json
        FROM products ${whereSql}
      `).all(outfitEngine.CURRENT_PROFILE_VERSION)
    : d.prepare(`
        SELECT id, title, original_title, description, keywords, tags,
               cat_l1, cat_l2, cat_l3, organize, category_name, category_names_json,
               min_price, max_price, original_price, product_params_kv_json, product_attributes_json,
               visual_profile_json
        FROM products
      `).all();

  if (!rows.length) {
    return { scannedCount: 0, updatedCount: 0, slotCounts: {}, seasonCounts: {} };
  }

  // Aggregate SKU stock and first in-stock color in one fast SQL query
  const stockRows = d.prepare(`
    SELECT product_id,
           SUM(CASE WHEN inventory > 0 THEN inventory ELSE 0 END) AS total_stock,
           MAX(CASE WHEN inventory > 0 AND coalesce(attr_val_1, '') != '' THEN attr_val_1 ELSE '' END) AS in_stock_color,
           MAX(CASE WHEN coalesce(attr_val_1, '') != '' THEN attr_val_1 ELSE '' END) AS any_color
    FROM product_skus
    GROUP BY product_id
  `).all();
  const stockByPid = new Map();
  for (const sr of stockRows) {
    stockByPid.set(Number(sr.product_id), {
      totalStock: Number(sr.total_stock) || 0,
      colorHint: sr.in_stock_color || sr.any_color || ''
    });
  }

  const upd = d.prepare(`
    UPDATE products
    SET wear_slot = ?, season = ?, style_tags_json = ?, pattern = ?, fit_type = ?,
        primary_color = ?, color_hex = ?, color_tone = ?, thickness = ?, silhouette = ?, fabric_summary = ?,
        price_tier = ?, is_basic = ?, total_stock = ?, profile_version = ?
    WHERE id = ?
  `);

  const slotCounts = {};
  const seasonCounts = {};
  let updatedCount = 0;

  d.exec('BEGIN');
  try {
    for (const r of rows) {
      const pid = Number(r.id);
      const skuInfo = stockByPid.get(pid) || { totalStock: 0, colorHint: '' };
      const prodObj = {
        id: pid,
        title: r.title,
        originalTitle: r.original_title,
        description: r.description,
        keywords: r.keywords,
        tags: r.tags,
        catPath: [r.cat_l1, r.cat_l2, r.cat_l3],
        organize: r.organize,
        categoryName: r.category_name,
        categoryNames: safeJsonParse(r.category_names_json, []),
        minPrice: r.min_price,
        maxPrice: r.max_price,
        originalPrice: r.original_price,
        paramRows: safeJsonParse(r.product_params_kv_json, []),
        productAttributes: safeJsonParse(r.product_attributes_json, []),
        visualProfile: safeJsonParse(r.visual_profile_json, null),
        totalStock: skuInfo.totalStock
      };
      const prof = outfitEngine.extractStyleProfile(prodObj);
      const primaryColor = prof.primaryColor || outfitEngine.normalizeColorFamily(skuInfo.colorHint) || '';
      const heurFromHint = (!prof.colorHex || prof.colorHex === '#64748b') && skuInfo.colorHint
        ? outfitEngine.inferHeuristicColor(skuInfo.colorHint)
        : null;
      const finalHex = (heurFromHint && heurFromHint.hex !== '#64748b') ? heurFromHint.hex : (prof.colorHex || '#64748b');
      const finalTone = (heurFromHint && heurFromHint.hex !== '#64748b') ? heurFromHint.colorTone : (prof.colorTone || 'neutral');
      upd.run(
        prof.wearSlot,
        prof.season,
        JSON.stringify(prof.styleTags || []),
        prof.pattern,
        prof.fitType,
        primaryColor,
        finalHex,
        finalTone,
        prof.thicknessZh || '中等',
        prof.silhouette || '常规',
        prof.fabricSummary || '',
        prof.priceTier,
        prof.isBasic ? 1 : 0,
        skuInfo.totalStock,
        outfitEngine.CURRENT_PROFILE_VERSION,
        pid
      );
      slotCounts[prof.wearSlot] = (slotCounts[prof.wearSlot] || 0) + 1;
      seasonCounts[prof.season] = (seasonCounts[prof.season] || 0) + 1;
      updatedCount++;
    }
    d.exec('COMMIT');
  } catch (err) {
    try { d.exec('ROLLBACK'); } catch (e) {}
    throw err;
  }

  return { scannedCount: rows.length, updatedCount, slotCounts, seasonCounts };
}

function backfillProductStyleProfilesOnce(dArg) {
  const d = dArg || getDb();
  if (getSetting(d, STYLE_PROFILE_MIGRATION_KEY, '')) return null;
  const summary = rebuildAllProductStyleProfiles(d, { onlyMissing: false });
  const payload = Object.assign({ ranAt: nowIso() }, summary);
  setSetting(d, STYLE_PROFILE_MIGRATION_KEY, JSON.stringify(payload));
  if (summary.updatedCount > 0) {
    d.prepare(`
      INSERT INTO sync_logs (action, mode, target, count, status, detail, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      '构建穿搭画像',
      'local',
      `全库 ${summary.scannedCount} 款`,
      summary.updatedCount,
      'ok',
      `自动迁移：已为 ${summary.updatedCount} 款商品建立部位槽位/季节/风格/色值/廓形画像与库存缓存`,
      nowIso()
    );
  }
  return payload;
}

async function backfillProductStyleProfilesOnceAsync(dArg, opts = {}) {
  const d = dArg || getDb();
  if (getSetting(d, STYLE_PROFILE_MIGRATION_KEY, '')) return null;
  const batchSize = Math.max(100, Math.min(2000, Math.floor(Number(opts.batchSize) || 800)));
  const upd = d.prepare(`
    UPDATE products
    SET wear_slot = ?, season = ?, style_tags_json = ?, pattern = ?, fit_type = ?,
        primary_color = ?, color_hex = ?, color_tone = ?, thickness = ?, silhouette = ?, fabric_summary = ?,
        price_tier = ?, is_basic = ?, total_stock = ?, profile_version = ?
    WHERE id = ?
  `);

  let afterId = 0;
  let scannedCount = 0;
  let updatedCount = 0;
  const slotCounts = {};
  const seasonCounts = {};

  while (true) {
    const rows = d.prepare(`
      SELECT id, title, original_title, description, keywords, tags,
             cat_l1, cat_l2, cat_l3, organize, category_name, category_names_json,
             min_price, max_price, original_price, product_params_kv_json, product_attributes_json,
             visual_profile_json
      FROM products
      WHERE id > ?
      ORDER BY id ASC
      LIMIT ?
    `).all(afterId, batchSize);
    if (!rows.length) break;

    afterId = Number(rows[rows.length - 1].id) || afterId;
    scannedCount += rows.length;

    const pids = rows.map((r) => Number(r.id));
    const stockByPid = new Map();
    for (let i = 0; i < pids.length; i += 400) {
      const sub = pids.slice(i, i + 400);
      const ph = sub.map(() => '?').join(',');
      const sRows = d.prepare(`
        SELECT product_id,
               SUM(CASE WHEN inventory > 0 THEN inventory ELSE 0 END) AS total_stock,
               MAX(CASE WHEN inventory > 0 AND coalesce(attr_val_1, '') != '' THEN attr_val_1 ELSE '' END) AS in_stock_color,
               MAX(CASE WHEN coalesce(attr_val_1, '') != '' THEN attr_val_1 ELSE '' END) AS any_color
        FROM product_skus
        WHERE product_id IN (${ph})
        GROUP BY product_id
      `).all(...sub);
      for (const sr of sRows) {
        stockByPid.set(Number(sr.product_id), {
          totalStock: Number(sr.total_stock) || 0,
          colorHint: sr.in_stock_color || sr.any_color || ''
        });
      }
    }

    d.exec('BEGIN');
    try {
      for (const r of rows) {
        const pid = Number(r.id);
        const skuInfo = stockByPid.get(pid) || { totalStock: 0, colorHint: '' };
        const prodObj = {
          id: pid,
          title: r.title,
          originalTitle: r.original_title,
          description: r.description,
          keywords: r.keywords,
          tags: r.tags,
          catPath: [r.cat_l1, r.cat_l2, r.cat_l3],
          organize: r.organize,
          categoryName: r.category_name,
          categoryNames: safeJsonParse(r.category_names_json, []),
          minPrice: r.min_price,
          maxPrice: r.max_price,
          originalPrice: r.original_price,
          paramRows: safeJsonParse(r.product_params_kv_json, []),
          productAttributes: safeJsonParse(r.product_attributes_json, []),
          visualProfile: safeJsonParse(r.visual_profile_json, null),
          totalStock: skuInfo.totalStock
        };
        const prof = outfitEngine.extractStyleProfile(prodObj);
        const primaryColor = prof.primaryColor || outfitEngine.normalizeColorFamily(skuInfo.colorHint) || '';
        const heurFromHint = (!prof.colorHex || prof.colorHex === '#64748b') && skuInfo.colorHint
          ? outfitEngine.inferHeuristicColor(skuInfo.colorHint)
          : null;
        const finalHex = (heurFromHint && heurFromHint.hex !== '#64748b') ? heurFromHint.hex : (prof.colorHex || '#64748b');
        const finalTone = (heurFromHint && heurFromHint.hex !== '#64748b') ? heurFromHint.colorTone : (prof.colorTone || 'neutral');
        upd.run(
          prof.wearSlot,
          prof.season,
          JSON.stringify(prof.styleTags || []),
          prof.pattern,
          prof.fitType,
          primaryColor,
          finalHex,
          finalTone,
          prof.thicknessZh || '中等',
          prof.silhouette || '常规',
          prof.fabricSummary || '',
          prof.priceTier,
          prof.isBasic ? 1 : 0,
          skuInfo.totalStock,
          outfitEngine.CURRENT_PROFILE_VERSION,
          pid
        );
        slotCounts[prof.wearSlot] = (slotCounts[prof.wearSlot] || 0) + 1;
        seasonCounts[prof.season] = (seasonCounts[prof.season] || 0) + 1;
        updatedCount++;
      }
      d.exec('COMMIT');
    } catch (err) {
      try { d.exec('ROLLBACK'); } catch (e) {}
      throw err;
    }

    // Yield to event loop so /api/health and live traffic never block during migration
    await new Promise((resolve) => setTimeout(resolve, 6));
  }

  const payload = { ranAt: nowIso(), scannedCount, updatedCount, slotCounts, seasonCounts };
  setSetting(d, STYLE_PROFILE_MIGRATION_KEY, JSON.stringify(payload));
  if (updatedCount > 0) {
    d.prepare(`
      INSERT INTO sync_logs (action, mode, target, count, status, detail, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      '构建穿搭画像',
      'local',
      `全库 ${scannedCount} 款`,
      updatedCount,
      'ok',
      `自动迁移：已为 ${updatedCount} 款商品建立部位槽位/季节/风格/色值/廓形画像与库存缓存`,
      nowIso()
    );
  }
  return payload;
}

function normalizeLegacyPairedSetTimestamps(d) {
  const STRICT_DT_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
  const rows = d.prepare('SELECT id, updated_at FROM paired_sets').all();
  const toFix = rows.filter((r) => !STRICT_DT_RE.test(String(r.updated_at || '').trim()));
  if (!toFix.length) return 0;
  const refNow = new Date();
  const upd = d.prepare('UPDATE paired_sets SET updated_at = ? WHERE id = ?');
  d.exec('BEGIN');
  try {
    for (const r of toFix) {
      upd.run(normalizeDateTime(r.updated_at, { refDate: refNow }), r.id);
    }
    d.exec('COMMIT');
  } catch (err) {
    try { d.exec('ROLLBACK'); } catch (e) {}
    throw err;
  }
  return toFix.length;
}

function getDb(opts = {}) {
  if (db) return db;
  const dbPath = DEFAULT_DB_PATH;
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  seedIfEmpty(db);
  rawData.seedRawDataIfEmpty(db);
  purgeLegacyPrototypeOutfitImages(db);
  purgeLegacyPreHmacProductsOnce(db);
  recomputeProductGendersOnce(db);
  normalizeLegacyPairedSetTimestamps(db);
  if (!opts || !opts.deferStyleProfileBackfill) {
    backfillProductStyleProfilesOnce(db);
  }
  return db;
}

function initSchema(d) {
  d.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wn_dictionaries (
      dict_key TEXT PRIMARY KEY,
      payload_json TEXT NOT NULL,
      synced_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY,
      source TEXT NOT NULL DEFAULT 'native',
      title TEXT NOT NULL,
      original_title TEXT DEFAULT '',
      description TEXT DEFAULT '',
      keywords TEXT DEFAULT '',
      currency TEXT DEFAULT 'TWD',
      original_price REAL DEFAULT 0,
      min_price REAL DEFAULT 0,
      max_price REAL DEFAULT 0,
      status INTEGER DEFAULT 10,
      tags TEXT DEFAULT '',
      flag TEXT DEFAULT '',
      gender INTEGER DEFAULT 0,
      sale_strategy TEXT DEFAULT '',
      scope_ids TEXT DEFAULT '',
      scope_ad_group_ids TEXT DEFAULT '',
      sale_channel TEXT DEFAULT '',
      special_flag INTEGER DEFAULT 0,
      auto_purchase_status INTEGER DEFAULT 0,
      product_type INTEGER DEFAULT 1,
      is_new INTEGER DEFAULT 0,
      is_new_end_time TEXT DEFAULT '',
      push_areas TEXT DEFAULT '',
      category_id INTEGER,
      category_name TEXT DEFAULT '',
      cat_l1 TEXT DEFAULT '其他',
      cat_l2 TEXT DEFAULT '其他',
      cat_l3 TEXT DEFAULT '其他',
      organize TEXT DEFAULT '',
      brand TEXT DEFAULT '',
      supplier TEXT DEFAULT '',
      source_product_id TEXT DEFAULT '',
      source_url TEXT DEFAULT '',
      purchase_currency TEXT DEFAULT 'CNY',
      purchase_price_cny REAL DEFAULT 0,
      cost_twd REAL DEFAULT 0,
      storehouse_ids TEXT DEFAULT '',
      storage_type_id INTEGER,
      is_pre_purchased INTEGER DEFAULT 0,
      is_stock_reserve INTEGER DEFAULT 0,
      product_params_html TEXT DEFAULT '',
      product_params_kv_json TEXT DEFAULT '[]',
      product_details_html TEXT DEFAULT '',
      product_image_url TEXT DEFAULT '',
      carousel_images_json TEXT DEFAULT '[]',
      product_videos_json TEXT DEFAULT '[]',
      product_attributes_json TEXT DEFAULT '[]',
      product_suppliers_json TEXT DEFAULT '[]',
      raw_json TEXT DEFAULT '{}',
      in_ext_lib INTEGER DEFAULT 0,
      created_by TEXT DEFAULT '',
      updated_by TEXT DEFAULT '',
      created_at TEXT DEFAULT '',
      updated_at TEXT DEFAULT '',
      pulled_at TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS product_skus (
      id INTEGER PRIMARY KEY,
      product_id INTEGER NOT NULL,
      code TEXT DEFAULT '',
      barcode TEXT DEFAULT '',
      name TEXT DEFAULT '',
      attr_val_id_1 INTEGER,
      attr_val_id_2 INTEGER,
      attr_val_1 TEXT DEFAULT '',
      attr_val_2 TEXT DEFAULT '',
      price REAL DEFAULT 0,
      app_price REAL DEFAULT 0,
      depletion_price REAL DEFAULT 0,
      before_discount_price REAL DEFAULT 0,
      purchase_price REAL DEFAULT 0,
      avg_purchase_price REAL DEFAULT 0,
      purchase_price_ratio REAL DEFAULT 0,
      app_purchase_price_ratio REAL DEFAULT 0,
      inventory INTEGER DEFAULT 0,
      shop_delivery INTEGER DEFAULT 0,
      source_id TEXT DEFAULT '',
      source_name TEXT DEFAULT '',
      source_url TEXT DEFAULT '',
      product_image_url TEXT DEFAULT '',
      updated_at TEXT DEFAULT '',
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS paired_sets (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL,
      audit_status TEXT NOT NULL DEFAULT 'pending',
      main_pid INTEGER NOT NULL,
      match_pids_json TEXT NOT NULL,
      name TEXT NOT NULL,
      tpl_name TEXT DEFAULT '運動穿搭三件組',
      rate REAL DEFAULT 0.8,
      source TEXT DEFAULT 'ai',
      gen_images_json TEXT DEFAULT '["model"]',
      flatlay_url TEXT DEFAULT '',
      model_look_url TEXT DEFAULT '',
      matched_model_json TEXT,
      style_label TEXT DEFAULT '',
      enabled INTEGER DEFAULT 1,
      is_live INTEGER DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS models (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      photo TEXT DEFAULT '',
      region TEXT DEFAULT '台湾',
      gender TEXT DEFAULT '女',
      age_group TEXT DEFAULT '25-34岁',
      occupation TEXT DEFAULT '金融/白领',
      height_range TEXT DEFAULT '163-169cm (标准女)',
      height INTEGER DEFAULT 166,
      weight INTEGER DEFAULT 52,
      size TEXT DEFAULT 'M / 37',
      body_type TEXT DEFAULT '标准修身',
      tier TEXT DEFAULT '年轻白领 · 复购主力',
      interests_json TEXT DEFAULT '[]',
      styles_json TEXT DEFAULT '[]',
      seasons_json TEXT DEFAULT '[]',
      enabled INTEGER DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sync_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      action TEXT NOT NULL,
      mode TEXT NOT NULL,
      target TEXT DEFAULT '',
      count INTEGER DEFAULT 0,
      status TEXT NOT NULL,
      detail TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_salt TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'admin',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      username TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES admin_users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS shop_carts (
      visitor_id TEXT PRIMARY KEY,
      cart_json TEXT DEFAULT '[]',
      bundles_json TEXT DEFAULT '[]',
      address_json TEXT DEFAULT 'null',
      coupon INTEGER DEFAULT 0,
      note TEXT DEFAULT '',
      favs_json TEXT DEFAULT '[]',
      footprints_json TEXT DEFAULT '[]',
      demo TEXT DEFAULT 'basic',
      many_sub TEXT DEFAULT 'full',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS shop_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_no TEXT UNIQUE NOT NULL,
      visitor_id TEXT DEFAULT '',
      pay_method TEXT NOT NULL DEFAULT 'cod',
      status TEXT NOT NULL DEFAULT 'pending_shipment',
      address_json TEXT NOT NULL,
      note TEXT DEFAULT '',
      lines_json TEXT DEFAULT '[]',
      bundles_json TEXT DEFAULT '[]',
      totals_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS shop_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      visitor_id TEXT DEFAULT '',
      event_name TEXT NOT NULL,
      payload_json TEXT DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS open_api_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      app_key TEXT DEFAULT '',
      method TEXT NOT NULL DEFAULT 'GET',
      path TEXT NOT NULL,
      query_str TEXT DEFAULT '',
      status_code INTEGER NOT NULL DEFAULT 200,
      err_code TEXT DEFAULT '',
      result_count INTEGER DEFAULT 0,
      latency_ms INTEGER DEFAULT 0,
      ip TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );
  `);

  const ensureCol = (table, col, ddl) => {
    const cols = d.prepare(`PRAGMA table_info(${table})`).all();
    if (!cols.some((c) => c.name === col)) {
      d.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${ddl}`);
    }
  };
  ensureCol('products', 'is_mock', 'INTEGER DEFAULT 1');
  ensureCol('products', 'detail_images_json', "TEXT DEFAULT '[]'");
  ensureCol('products', 'outer_product_id', "TEXT DEFAULT ''");
  ensureCol('products', 'product_sn', "TEXT DEFAULT ''");
  ensureCol('products', 'remark', "TEXT DEFAULT ''");
  ensureCol('products', 'ad_tags_json', "TEXT DEFAULT '[]'");
  ensureCol('products', 'weight', 'REAL');
  ensureCol('products', 'category_ids_json', "TEXT DEFAULT '[]'");
  ensureCol('products', 'category_names_json', "TEXT DEFAULT '[]'");
  ensureCol('products', 'wear_slot', "TEXT DEFAULT ''");
  ensureCol('products', 'season', "TEXT DEFAULT 'all_season'");
  ensureCol('products', 'style_tags_json', "TEXT DEFAULT '[]'");
  ensureCol('products', 'pattern', "TEXT DEFAULT 'solid'");
  ensureCol('products', 'fit_type', "TEXT DEFAULT 'regular'");
  ensureCol('products', 'primary_color', "TEXT DEFAULT ''");
  ensureCol('products', 'price_tier', 'INTEGER DEFAULT 2');
  ensureCol('products', 'is_basic', 'INTEGER DEFAULT 0');
  ensureCol('products', 'total_stock', 'INTEGER DEFAULT 0');
  ensureCol('products', 'profile_version', 'INTEGER DEFAULT 0');
  ensureCol('products', 'embedding_json', "TEXT DEFAULT ''");
  ensureCol('products', 'embedding_model', "TEXT DEFAULT ''");
  ensureCol('products', 'color_hex', "TEXT DEFAULT '#64748b'");
  ensureCol('products', 'color_tone', "TEXT DEFAULT 'neutral'");
  ensureCol('products', 'thickness', "TEXT DEFAULT '中等'");
  ensureCol('products', 'silhouette', "TEXT DEFAULT '常规'");
  ensureCol('products', 'fabric_summary', "TEXT DEFAULT ''");
  ensureCol('products', 'visual_profile_json', "TEXT DEFAULT ''");
  ensureCol('products', 'visual_image_hash', "TEXT DEFAULT ''");
  ensureCol('products', 'visual_provider', "TEXT DEFAULT ''");
  ensureCol('products', 'visual_updated_at', "TEXT DEFAULT ''");
  ensureCol('products', 'title_zh_tw', "TEXT DEFAULT ''");
  ensureCol('products', 'selling_points_json', "TEXT DEFAULT '[]'");
  ensureCol('products', 'landing_page_url', "TEXT DEFAULT ''");
  ensureCol('products', 'brand_logo_key', "TEXT DEFAULT 'default'");
  ensureCol('products', 'ad_readiness_status', "TEXT DEFAULT 'incomplete'");
  ensureCol('product_skus', 'attr_val_id_3', 'INTEGER');
  ensureCol('product_skus', 'attr_val_3', "TEXT DEFAULT ''");
  ensureCol('product_skus', 'weight', 'REAL');
  ensureCol('paired_sets', 'is_mock', 'INTEGER DEFAULT 1');
  ensureCol('paired_sets', 'main_color_json', 'TEXT DEFAULT NULL');
  ensureCol('paired_sets', 'match_colors_json', "TEXT DEFAULT '{}'");
  ensureCol('paired_sets', 'ai_mode', "TEXT DEFAULT ''");
  ensureCol('paired_sets', 'ai_note', "TEXT DEFAULT ''");
  ensureCol('paired_sets', 'canonical_key', "TEXT DEFAULT ''");
  ensureCol('paired_sets', 'batch_id', "TEXT DEFAULT ''");
  ensureCol('paired_sets', 'gen_mode', "TEXT DEFAULT ''");
  ensureCol('paired_sets', 'strategy', "TEXT DEFAULT 'balanced'");
  ensureCol('paired_sets', 'scene_tag', "TEXT DEFAULT ''");
  ensureCol('paired_sets', 'styling_note', "TEXT DEFAULT ''");
  ensureCol('paired_sets', 'match_score', 'INTEGER DEFAULT 0');
  ensureCol('paired_sets', 'is_pinned', 'INTEGER DEFAULT 0');
  ensureCol('models', 'is_mock', 'INTEGER DEFAULT 1');
  ensureCol('admin_users', 'display_name', "TEXT DEFAULT ''");
  ensureCol('admin_users', 'status', "TEXT NOT NULL DEFAULT 'active'");
  ensureCol('admin_users', 'remark', "TEXT DEFAULT ''");
  ensureCol('admin_users', 'last_login_at', "TEXT DEFAULT ''");

  d.exec(`
    CREATE INDEX IF NOT EXISTS idx_products_source_id ON products(source, id DESC);
    CREATE INDEX IF NOT EXISTS idx_products_cat_path ON products(cat_l1, cat_l2, cat_l3);
    CREATE INDEX IF NOT EXISTS idx_products_ext ON products(in_ext_lib);
    CREATE INDEX IF NOT EXISTS idx_products_cat_id ON products(category_id);
    CREATE INDEX IF NOT EXISTS idx_products_outer_id ON products(outer_product_id);
    CREATE INDEX IF NOT EXISTS idx_products_match_pool ON products(status, wear_slot, gender, total_stock);
    CREATE INDEX IF NOT EXISTS idx_products_season ON products(season);
    CREATE INDEX IF NOT EXISTS idx_products_ext_slot ON products(in_ext_lib, wear_slot);
    CREATE INDEX IF NOT EXISTS idx_products_emb_model ON products(embedding_model);
    CREATE INDEX IF NOT EXISTS idx_products_color_tone ON products(color_tone);
    CREATE INDEX IF NOT EXISTS idx_products_visual_hash ON products(visual_image_hash);
    CREATE INDEX IF NOT EXISTS idx_skus_product_id ON product_skus(product_id);
    CREATE INDEX IF NOT EXISTS idx_paired_sets_audit_en ON paired_sets(audit_status, enabled);
    CREATE INDEX IF NOT EXISTS idx_paired_sets_canonical ON paired_sets(canonical_key);
    CREATE INDEX IF NOT EXISTS idx_open_api_logs_created ON open_api_logs(id DESC);
  `);
  rawData.initRawDataSchema(d);
  productTest.initProductTestSchema(d);
  adAutomation.initAdAutomationSchema(d);
}

function setSetting(d, key, val) {
  d.prepare(`
    INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(key, typeof val === 'string' ? val : JSON.stringify(val), nowIso());
}

function getSetting(d, key, fallback) {
  const row = d.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

function upsertProduct(p, opts = {}) {
  const d = getDb();
  const inExt = opts.inExtLib != null ? (opts.inExtLib ? 1 : 0) : null;
  const existing = d.prepare('SELECT in_ext_lib, total_stock, visual_profile_json FROM products WHERE id = ?').get(p.id);
  const finalExt = inExt != null ? inExt : (existing ? existing.in_ext_lib : 0);
  const isMock = opts.isMock != null ? (opts.isMock ? 1 : 0) : (p.isMock === false ? 0 : 1);
  const exchangeRate = Number(getSetting(d, 'cny_to_twd_rate', '4.4')) || 4.4;
  const costTwd = p.costTwd != null
    ? Number(p.costTwd)
    : (p.purchasePriceCny ? Math.round(Number(p.purchasePriceCny) * exchangeRate) : (NATIVE_COST_MAP[p.id] || Math.round((p.minPrice || p.originalPrice || 0) * 0.45)));

  const styleProf = outfitEngine.extractStyleProfile({
    id: Number(p.id),
    title: p.title || '',
    originalTitle: p.originalTitle || '',
    description: p.description || '',
    keywords: p.keywords || '',
    tags: p.tags || '',
    catPath: [p.catL1 || '其他', p.catL2 || '其他', p.catL3 || '其他'],
    organize: p.organize || '',
    categoryName: p.categoryName || '',
    categoryNames: Array.isArray(p.categoryNames) ? p.categoryNames : (p.categoryName ? [p.categoryName] : []),
    minPrice: Number(p.minPrice) || 0,
    maxPrice: Number(p.maxPrice) || 0,
    originalPrice: Number(p.originalPrice) || 0,
    paramRows: Array.isArray(p.productParamsKv) ? p.productParamsKv : [],
    productAttributes: Array.isArray(p.productAttributes) ? p.productAttributes : [],
    visualProfile: p.visualProfile || safeJsonParse(existing && existing.visual_profile_json, null),
    skus: Array.isArray(p.skus) ? p.skus : (Array.isArray(p.productSkus) ? p.productSkus : [])
  });
  const computedTotalStock = Array.isArray(p.skus)
    ? p.skus.reduce((sum, s) => sum + Math.max(0, Number(s && s.inventory) || 0), 0)
    : (existing && existing.total_stock != null ? Number(existing.total_stock) || 0 : styleProf.totalStock);

  d.prepare(`
    INSERT INTO products (
      id, source, title, original_title, description, keywords, currency,
      original_price, min_price, max_price, status, tags, flag, gender,
      sale_strategy, scope_ids, scope_ad_group_ids, sale_channel, special_flag,
      auto_purchase_status, product_type, is_new, is_new_end_time, push_areas,
      category_id, category_name, cat_l1, cat_l2, cat_l3, organize, brand,
      supplier, source_product_id, source_url, purchase_currency, purchase_price_cny,
      cost_twd, storehouse_ids, storage_type_id, is_pre_purchased, is_stock_reserve,
      product_params_html, product_params_kv_json, product_details_html,
      product_image_url, carousel_images_json, product_videos_json,
      product_attributes_json, product_suppliers_json, raw_json, in_ext_lib, is_mock,
      created_by, updated_by, created_at, updated_at, pulled_at,
      detail_images_json, outer_product_id, product_sn, remark,
      ad_tags_json, weight, category_ids_json, category_names_json,
      wear_slot, season, style_tags_json, pattern, fit_type,
      primary_color, color_hex, color_tone, thickness, silhouette, fabric_summary,
      price_tier, is_basic, total_stock, profile_version
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?
    )
    ON CONFLICT(id) DO UPDATE SET
      source = excluded.source,
      title = excluded.title,
      original_title = excluded.original_title,
      description = excluded.description,
      keywords = excluded.keywords,
      currency = excluded.currency,
      original_price = excluded.original_price,
      min_price = excluded.min_price,
      max_price = excluded.max_price,
      status = excluded.status,
      tags = excluded.tags,
      flag = excluded.flag,
      gender = excluded.gender,
      sale_strategy = excluded.sale_strategy,
      scope_ids = excluded.scope_ids,
      scope_ad_group_ids = excluded.scope_ad_group_ids,
      sale_channel = excluded.sale_channel,
      special_flag = excluded.special_flag,
      auto_purchase_status = excluded.auto_purchase_status,
      product_type = excluded.product_type,
      is_new = excluded.is_new,
      is_new_end_time = excluded.is_new_end_time,
      push_areas = excluded.push_areas,
      category_id = excluded.category_id,
      category_name = excluded.category_name,
      cat_l1 = excluded.cat_l1,
      cat_l2 = excluded.cat_l2,
      cat_l3 = excluded.cat_l3,
      organize = excluded.organize,
      brand = excluded.brand,
      supplier = excluded.supplier,
      source_product_id = excluded.source_product_id,
      source_url = excluded.source_url,
      purchase_currency = excluded.purchase_currency,
      purchase_price_cny = excluded.purchase_price_cny,
      cost_twd = excluded.cost_twd,
      storehouse_ids = excluded.storehouse_ids,
      storage_type_id = excluded.storage_type_id,
      is_pre_purchased = excluded.is_pre_purchased,
      is_stock_reserve = excluded.is_stock_reserve,
      product_params_html = excluded.product_params_html,
      product_params_kv_json = excluded.product_params_kv_json,
      product_details_html = excluded.product_details_html,
      product_image_url = excluded.product_image_url,
      carousel_images_json = excluded.carousel_images_json,
      product_videos_json = excluded.product_videos_json,
      product_attributes_json = excluded.product_attributes_json,
      product_suppliers_json = excluded.product_suppliers_json,
      raw_json = excluded.raw_json,
      in_ext_lib = excluded.in_ext_lib,
      is_mock = excluded.is_mock,
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at,
      pulled_at = excluded.pulled_at,
      detail_images_json = excluded.detail_images_json,
      outer_product_id = excluded.outer_product_id,
      product_sn = excluded.product_sn,
      remark = excluded.remark,
      ad_tags_json = excluded.ad_tags_json,
      weight = excluded.weight,
      category_ids_json = excluded.category_ids_json,
      category_names_json = excluded.category_names_json,
      wear_slot = excluded.wear_slot,
      season = excluded.season,
      style_tags_json = excluded.style_tags_json,
      pattern = excluded.pattern,
      fit_type = excluded.fit_type,
      primary_color = excluded.primary_color,
      color_hex = excluded.color_hex,
      color_tone = excluded.color_tone,
      thickness = excluded.thickness,
      silhouette = excluded.silhouette,
      fabric_summary = excluded.fabric_summary,
      price_tier = excluded.price_tier,
      is_basic = excluded.is_basic,
      total_stock = excluded.total_stock,
      profile_version = excluded.profile_version
  `).run(
    Number(p.id), p.source || 'woniugou', p.title || '', p.originalTitle || '', p.description || '', p.keywords || '', p.currency || 'TWD',
    Number(p.originalPrice) || 0, Number(p.minPrice) || 0, Number(p.maxPrice) || 0, p.status != null ? Number(p.status) : 10, p.tags || '', p.flag || '', p.gender != null ? Number(p.gender) : 0,
    p.saleStrategy || '', p.scopeIds || '', p.scopeAdGroupIds || '', p.saleChannel || '', p.specialFlag != null ? Number(p.specialFlag) : 0,
    p.autoPurchaseStatus != null ? Number(p.autoPurchaseStatus) : 0, p.productType != null ? Number(p.productType) : 1, p.isNew ? 1 : 0, p.isNewEndTime || '', p.pushAreas || '',
    p.categoryId != null ? Number(p.categoryId) : null, p.categoryName || '', p.catL1 || '其他', p.catL2 || '其他', p.catL3 || '其他', p.organize || '', p.brand || '',
    p.supplier || '', p.sourceProductId || '', p.sourceUrl || '', p.purchaseCurrency || 'CNY', Number(p.purchasePriceCny) || 0,
    costTwd, p.storehouseIds || '', p.storageTypeId != null ? Number(p.storageTypeId) : null, p.isPrePurchased ? 1 : 0, p.isStockReserve ? 1 : 0,
    p.productParamsHtml || '', JSON.stringify(p.productParamsKv || []), p.productDetailsHtml || '',
    p.productImageUrl || '', JSON.stringify(p.carouselImages || []), JSON.stringify(p.productVideos || []),
    JSON.stringify(p.productAttributes || []), JSON.stringify(p.productSuppliers || []), JSON.stringify(p.raw || {}), finalExt, isMock,
    p.createdBy || '', p.updatedBy || '', p.createdAt || nowIso(), p.updatedAt || nowIso(), p.pulledAt || nowShort(),
    JSON.stringify(Array.isArray(p.detailImages) ? p.detailImages : []), p.outerProductId || '', p.productSn || '', p.remark || '',
    JSON.stringify(Array.isArray(p.adTags) ? p.adTags : []), p.weight != null ? Number(p.weight) : null,
    JSON.stringify(Array.isArray(p.categoryIds) ? p.categoryIds : (p.categoryId != null ? [Number(p.categoryId)] : [])),
    JSON.stringify(Array.isArray(p.categoryNames) ? p.categoryNames : (p.categoryName ? [p.categoryName] : [])),
    styleProf.wearSlot, styleProf.season, JSON.stringify(styleProf.styleTags || []), styleProf.pattern, styleProf.fitType,
    styleProf.primaryColor || '', styleProf.colorHex || '#64748b', styleProf.colorTone || 'neutral', styleProf.thicknessZh || '中等', styleProf.silhouette || '常规', styleProf.fabricSummary || '',
    styleProf.priceTier, styleProf.isBasic ? 1 : 0, computedTotalStock, outfitEngine.CURRENT_PROFILE_VERSION
  );

  if (Array.isArray(p.skus)) {
    d.prepare('DELETE FROM product_skus WHERE product_id = ?').run(Number(p.id));
    const insSku = d.prepare(`
      INSERT OR REPLACE INTO product_skus (
        id, product_id, code, barcode, name, attr_val_id_1, attr_val_id_2,
        attr_val_1, attr_val_2, price, app_price, depletion_price,
        before_discount_price, purchase_price, avg_purchase_price,
        purchase_price_ratio, app_purchase_price_ratio, inventory,
        shop_delivery, source_id, source_name, source_url, product_image_url, updated_at,
        attr_val_id_3, attr_val_3, weight
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const s of p.skus) {
      insSku.run(
        Number(s.id), Number(p.id), s.code || '', s.barcode || '', s.name || '',
        s.attrValId1 || null, s.attrValId2 || null, s.attrVal1 || '', s.attrVal2 || '',
        Number(s.price) || 0, Number(s.appPrice) || 0, Number(s.depletionPrice) || 0,
        Number(s.beforeDiscountPrice) || 0, Number(s.purchasePrice) || 0, Number(s.avgPurchasePrice) || 0,
        Number(s.purchasePriceRatio) || 0, Number(s.appPurchasePriceRatio) || 0, Number(s.inventory) || 0,
        s.shopDelivery ? 1 : 0, s.sourceId || '', s.sourceName || '', s.sourceUrl || '', s.productImageUrl || '',
        nowIso(),
        s.attrValId3 || null, s.attrVal3 || '', s.weight != null ? Number(s.weight) : null
      );
    }
  }
}

function upsertProductsBatch(products, opts = {}) {
  const list = Array.isArray(products) ? products : [];
  if (!list.length) return { savedIds: [], failed: [] };
  const d = getDb();
  const savedIds = [];
  const failed = [];
  d.exec('BEGIN');
  try {
    for (const p of list) {
      try {
        upsertProduct(p, opts);
        savedIds.push(Number(p.id));
      } catch (err) {
        failed.push({ id: p && p.id, error: err && err.message ? err.message : String(err) });
      }
    }
    d.exec('COMMIT');
  } catch (err) {
    try { d.exec('ROLLBACK'); } catch (e) {}
    throw err;
  }
  if (savedIds.length && adAutomation && typeof adAutomation.scanSyncedProductsForAdAlerts === 'function') {
    try {
      adAutomation.scanSyncedProductsForAdAlerts(d, savedIds);
    } catch (scanErr) {
      console.warn('[AD ALERT SCAN] skipped:', scanErr && scanErr.message ? scanErr.message : scanErr);
    }
  }
  return { savedIds, failed };
}

function saveDictionaries(dicts) {
  const d = getDb();
  const ts = nowIso();
  const stmt = d.prepare(`
    INSERT INTO wn_dictionaries (dict_key, payload_json, synced_at) VALUES (?, ?, ?)
    ON CONFLICT(dict_key) DO UPDATE SET payload_json = excluded.payload_json, synced_at = excluded.synced_at
  `);
  for (const [k, v] of Object.entries(dicts)) {
    stmt.run(k, JSON.stringify(v), ts);
  }
  setSetting(d, 'last_dict_sync_at', ts);
}

function getDictionaries() {
  const d = getDb();
  const rows = d.prepare('SELECT dict_key, payload_json, synced_at FROM wn_dictionaries').all();
  const out = {};
  let syncedAt = '';
  for (const r of rows) {
    out[r.dict_key] = safeJsonParse(r.payload_json, []);
    if (r.synced_at > syncedAt) syncedAt = r.synced_at;
  }
  return { dictionaries: out, syncedAt };
}

function addSyncLog(action, mode, target, count, status, detail) {
  const d = getDb();
  d.prepare(`
    INSERT INTO sync_logs (action, mode, target, count, status, detail, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(action, mode, target || '', Number(count) || 0, status, detail || '', nowIso());
}

function getSyncLogs(limit = 30) {
  return getDb().prepare('SELECT * FROM sync_logs ORDER BY id DESC LIMIT ?').all(limit);
}

function seedIfEmpty(d) {
  const prodCount = d.prepare('SELECT COUNT(*) AS c FROM products').get().c;
  const legacy = loadLegacySeed();
  const B = legacy.bundleData;

  const existingBase = getSetting(d, 'woniugou_api_base', '');
  if (!existingBase) {
    setSetting(d, 'woniugou_api_base', woniugou.normalizeBaseUrl(process.env.WONIUGOU_API_BASE || woniugou.DEFAULT_API_BASE));
  } else if (/\/api\/admin\/?$/i.test(existingBase)) {
    setSetting(d, 'woniugou_api_base', woniugou.normalizeBaseUrl(existingBase));
  }
  const hadKeyBefore = Boolean(getSetting(d, 'woniugou_app_key', ''));
  const hadSecretBefore = Boolean(getSetting(d, 'woniugou_app_secret', ''));
  if (process.env.WONIUGOU_APP_KEY && !hadKeyBefore) {
    setSetting(d, 'woniugou_app_key', String(process.env.WONIUGOU_APP_KEY).trim());
  }
  if (process.env.WONIUGOU_APP_SECRET && !hadSecretBefore) {
    setSetting(d, 'woniugou_app_secret', String(process.env.WONIUGOU_APP_SECRET).trim());
  }
  const hasSavedCreds = Boolean(getSetting(d, 'woniugou_app_key', '') && getSetting(d, 'woniugou_app_secret', ''));
  const curMode = getSetting(d, 'woniugou_mode', '');
  if (!curMode) {
    setSetting(d, 'woniugou_mode', hasSavedCreds ? 'live' : 'sample');
  } else if ((!hadKeyBefore || !hadSecretBefore) && hasSavedCreds && curMode === 'sample') {
    setSetting(d, 'woniugou_mode', 'live');
  }
  if (!getSetting(d, 'cny_to_twd_rate', '')) {
    setSetting(d, 'cny_to_twd_rate', '4.4');
  }
  if (!getSetting(d, 'bundle_cfg', '')) {
    setSetting(d, 'bundle_cfg', JSON.stringify({
      justSoldOut: B.justSoldOut || [],
      maxPerOrder: B.maxPerOrder || 2,
      bundle: B.bundle || { id: 'T01', name: '運動穿搭三件組', enabled: true, rate: 0.8, slots: [] },
      outfitLooks: {}
    }));
  }
  if (!getSetting(d, 'freight_rules', '')) {
    const fRules = (legacy.mockData && legacy.mockData.freightConfig && legacy.mockData.freightConfig.freightRules) || [];
    setSetting(d, 'freight_rules', JSON.stringify(fRules));
  }

  const adminCount = d.prepare('SELECT COUNT(*) AS c FROM admin_users').get().c;
  if (adminCount === 0) {
    const initUser = String(process.env.ADMIN_USERNAME || 'admin').trim() || 'admin';
    const initPass = process.env.ADMIN_PASSWORD || 'gg202612';
    const { salt, hash } = auth.hashPassword(initPass);
    const ts = nowIso();
    d.prepare(`
      INSERT INTO admin_users (username, display_name, password_salt, password_hash, role, status, remark, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'admin', 'active', ?, ?, ?)
    `).run(initUser, '超级管理员', salt, hash, '系统默认初始化账号', ts, ts);
  }

  const dictCount = d.prepare('SELECT COUNT(*) AS c FROM wn_dictionaries').get().c;
  if (dictCount === 0) {
    saveDictionaries(woniugou.SAMPLE_DICTIONARIES);
    addSyncLog('字典初始化', 'sample', '5个基础字典', 5, 'ok', '已载入示例分类树、商城 scopeId、分组、投放分组与品购组');
  }

  const allowLegacySeed =
    getSetting(d, 'legacy_seed_disabled', '') !== '1' &&
    !getSetting(d, LEGACY_PURGE_MIGRATION_KEY, '');

  if (prodCount === 0 && allowLegacySeed) {
    const allowed = { '服裝': 1, '運動鞋': 1, '包袋': 1 };
    const extDefault = new Set([250151, 250105, 249800, 249858, 249878]);
    for (const p of (legacy.mockData.products || [])) {
      const cat = (B.categories && B.categories[p.id]) || '';
      if (!allowed[cat]) continue;
      const pathArr = NATIVE_CAT_TREE[p.id] || [cat, cat, cat];
      const skus = (p.productSkus || []).map((s) => ({
        id: Number(s.id),
        productId: Number(p.id),
        code: s.code || '',
        barcode: String(s.barcode || ('GG' + s.id)),
        name: s.name || '',
        attrValId1: s.productAttributeValueId1 || null,
        attrValId2: s.productAttributeValueId2 || null,
        price: Number(s.price) || 0,
        appPrice: Number(s.appPrice) || Number(s.price) || 0,
        depletionPrice: Number(s.depletionPrice) || Number(s.price) || 0,
        beforeDiscountPrice: Number(p.originalPrice) || 0,
        purchasePrice: Number(((NATIVE_COST_MAP[p.id] || 200) / 4.4).toFixed(2)),
        avgPurchasePrice: Number(((NATIVE_COST_MAP[p.id] || 200) / 4.4).toFixed(2)),
        purchasePriceRatio: 0,
        appPurchasePriceRatio: 0,
        inventory: Number(s.inventory) || 100,
        shopDelivery: s.shopDelivery !== false,
        productImageUrl: s.productImageUrl || p.productImageUrl || ''
      }));
      upsertProduct({
        id: p.id,
        source: 'native',
        title: p.title,
        description: p.description || '',
        currency: 'TWD',
        originalPrice: p.originalPrice || 0,
        minPrice: p.minPrice || 0,
        maxPrice: p.maxPrice || 0,
        status: 10,
        catL1: pathArr[0],
        catL2: pathArr[1],
        catL3: pathArr[2],
        organize: pathArr[0],
        brand: (B.brands && B.brands[p.id]) || '逛逛自營',
        costTwd: NATIVE_COST_MAP[p.id] || Math.round((p.minPrice || 0) * 0.45),
        purchaseCurrency: 'CNY',
        purchasePriceCny: Number(((NATIVE_COST_MAP[p.id] || 200) / 4.4).toFixed(2)),
        productParamsKv: (p.paramRows || []).map((r) => ({ label: r.label || r[0] || '', value: r.value || r[1] || '' })),
        productImageUrl: p.productImageUrl || (skus[0] && skus[0].productImageUrl) || '',
        carouselImages: p.carouselImages || [p.productImageUrl],
        productAttributes: p.productAttributes || [],
        skus,
        pulledAt: '本地预置'
      }, { inExtLib: extDefault.has(p.id) });
    }
  }

  const pairCount = d.prepare('SELECT COUNT(*) AS c FROM paired_sets').get().c;
  if (pairCount === 0 && allowLegacySeed) {
    const ins = d.prepare(`
      INSERT INTO paired_sets (id, code, audit_status, main_pid, match_pids_json, name, tpl_name, rate, source, gen_images_json, flatlay_url, model_look_url, matched_model_json, style_label, enabled, is_live, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const r of defaultPairedSets()) {
      ins.run(
        r.id, r.code, r.auditStatus, r.mainPid, JSON.stringify(r.matchPids), r.name,
        r.tplName, r.rate, r.source, JSON.stringify(r.genImages || ['model']),
        r.flatlayUrl || '', r.modelLookUrl || '', r.matchedModel ? JSON.stringify(r.matchedModel) : null,
        r.styleLabel || '', r.enabled ? 1 : 0, r.isLive ? 1 : 0, r.updatedAt
      );
    }
  }

  const modCount = d.prepare('SELECT COUNT(*) AS c FROM models').get().c;
  if (modCount === 0) {
    const ins = d.prepare(`
      INSERT INTO models (id, code, name, photo, region, gender, age_group, occupation, height_range, height, weight, size, body_type, tier, interests_json, styles_json, seasons_json, enabled, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const m of defaultModels()) {
      ins.run(
        m.id, m.code, m.name, m.photo, m.region, m.gender, m.ageGroup, m.occupation,
        m.heightRange, m.height, m.weight, m.size, m.bodyType, m.tier,
        JSON.stringify(m.interests), JSON.stringify(m.styles), JSON.stringify(m.seasons),
        m.enabled ? 1 : 0, nowIso()
      );
    }
  }
}

function hydrateProductRow(row, skusByPid, opts = {}) {
  const light = Boolean(opts && opts.light);
  const rawSkus = skusByPid[row.id] || [];
  const skus = rawSkus.map((s) => (light
    ? {
        id: s.id,
        productId: s.product_id,
        code: s.code,
        name: s.name,
        productAttributeValueId1: s.attr_val_id_1,
        productAttributeValueId2: s.attr_val_id_2,
        productAttributeValueId3: s.attr_val_id_3 || null,
        attrVal1: s.attr_val_1,
        attrVal2: s.attr_val_2,
        attrVal3: s.attr_val_3 || '',
        price: s.price,
        appPrice: s.app_price,
        depletionPrice: s.depletion_price,
        beforeDiscountPrice: s.before_discount_price,
        purchasePrice: s.purchase_price,
        inventory: s.inventory,
        shopDelivery: Boolean(s.shop_delivery),
        productImageUrl: s.product_image_url
      }
    : {
        id: s.id,
        productId: s.product_id,
        code: s.code,
        barcode: s.barcode,
        name: s.name,
        productAttributeValueId1: s.attr_val_id_1,
        productAttributeValueId2: s.attr_val_id_2,
        productAttributeValueId3: s.attr_val_id_3 || null,
        attrVal1: s.attr_val_1,
        attrVal2: s.attr_val_2,
        attrVal3: s.attr_val_3 || '',
        price: s.price,
        appPrice: s.app_price,
        depletionPrice: s.depletion_price,
        beforeDiscountPrice: s.before_discount_price,
        purchasePrice: s.purchase_price,
        avgPurchasePrice: s.avg_purchase_price,
        purchasePriceRatio: s.purchase_price_ratio,
        appPurchasePriceRatio: s.app_purchase_price_ratio,
        inventory: s.inventory,
        shopDelivery: Boolean(s.shop_delivery),
        weight: s.weight != null ? Number(s.weight) : null,
        sourceId: s.source_id,
        sourceName: s.source_name,
        sourceUrl: s.source_url,
        productImageUrl: s.product_image_url
      }));
  const carImgs = safeJsonParse(row.carousel_images_json, []);
  return {
    id: row.id,
    source: row.source,
    sourceMall: row.source === 'woniugou' ? '蜗牛购商城' : '',
    outerProductId: row.outer_product_id || '',
    productSn: row.product_sn || '',
    remark: light ? '' : (row.remark || ''),
    adTags: light ? [] : safeJsonParse(row.ad_tags_json, []),
    weight: row.weight != null ? Number(row.weight) : null,
    title: row.title,
    titleZhTw: row.title_zh_tw || '',
    sellingPoints: safeJsonParse(row.selling_points_json, []),
    landingPageUrl: row.landing_page_url || '',
    brandLogoKey: row.brand_logo_key || 'default',
    adReadinessStatus: row.ad_readiness_status || 'incomplete',
    originalTitle: light ? '' : row.original_title,
    description: light ? '' : row.description,
    keywords: light ? '' : row.keywords,
    currency: row.currency,
    originalPrice: row.original_price,
    minPrice: row.min_price,
    maxPrice: row.max_price,
    status: row.status,
    tags: row.tags,
    flag: row.flag,
    gender: row.gender,
    saleStrategy: light ? '' : row.sale_strategy,
    scopeIds: light ? '' : row.scope_ids,
    scopeAdGroupIds: light ? '' : row.scope_ad_group_ids,
    saleChannel: light ? '' : row.sale_channel,
    specialFlag: row.special_flag,
    autoPurchaseStatus: row.auto_purchase_status,
    productType: row.product_type,
    isNew: Boolean(row.is_new),
    pushAreas: light ? '' : row.push_areas,
    categoryId: row.category_id,
    categoryIds: safeJsonParse(row.category_ids_json, row.category_id != null ? [row.category_id] : []),
    categoryName: row.category_name,
    categoryNames: safeJsonParse(row.category_names_json, row.category_name ? [row.category_name] : []),
    catPath: [row.cat_l1, row.cat_l2, row.cat_l3],
    organize: row.organize,
    brand: row.brand,
    supplier: row.supplier,
    sourceProductId: light ? '' : row.source_product_id,
    sourceUrl: light ? '' : row.source_url,
    purchaseCurrency: row.purchase_currency,
    purchasePriceCny: row.purchase_price_cny,
    costTwd: row.cost_twd,
    storehouseIds: light ? '' : row.storehouse_ids,
    storageTypeId: row.storage_type_id,
    isPrePurchased: Boolean(row.is_pre_purchased),
    isStockReserve: Boolean(row.is_stock_reserve),
    paramRows: light ? [] : safeJsonParse(row.product_params_kv_json, []),
    productDetailsHtml: light ? '' : row.product_details_html,
    productImageUrl: row.product_image_url,
    carouselImages: light ? carImgs.slice(0, 2) : carImgs,
    detailImages: light ? [] : safeJsonParse(row.detail_images_json, []),
    productVideos: light ? [] : safeJsonParse(row.product_videos_json, []),
    productAttributes: safeJsonParse(row.product_attributes_json, []),
    productSuppliers: light ? [] : safeJsonParse(row.product_suppliers_json, []),
    productSkus: skus,
    inExtLib: Boolean(row.in_ext_lib),
    isMock: row.is_mock !== 0,
    wearSlot: row.wear_slot || '',
    season: row.season || 'all_season',
    styleTags: safeJsonParse(row.style_tags_json, []),
    pattern: row.pattern || 'solid',
    fitType: row.fit_type || 'regular',
    primaryColor: row.primary_color || '',
    colorHex: row.color_hex || '',
    colorTone: row.color_tone || 'neutral',
    thickness: row.thickness || 'medium',
    silhouette: row.silhouette || '',
    fabricSummary: row.fabric_summary || '',
    visualProfile: row.visual_profile_json ? safeJsonParse(row.visual_profile_json, null) : null,
    visualImageHash: row.visual_image_hash || '',
    visualProvider: row.visual_provider || '',
    visualUpdatedAt: row.visual_updated_at || '',
    priceTier: Number(row.price_tier) || 2,
    isBasic: Boolean(row.is_basic),
    totalStock: row.total_stock != null ? Number(row.total_stock) : skus.reduce((sum, s) => sum + (Number(s.inventory) || 0), 0),
    hasEmbedding: Boolean(row.embedding_json && row.embedding_json.length > 4),
    embeddingModel: row.embedding_model || '',
    pulledAt: row.pulled_at,
    updatedAt: row.updated_at,
    _fullLoaded: !light
  };
}

function loadSkusByProductIds(d, pids) {
  const uniq = Array.from(new Set((pids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0)));
  const byPid = {};
  if (!uniq.length) return byPid;
  for (let i = 0; i < uniq.length; i += 400) {
    const chunk = uniq.slice(i, i + 400);
    const placeholders = chunk.map(() => '?').join(',');
    const rows = d.prepare(`SELECT * FROM product_skus WHERE product_id IN (${placeholders}) ORDER BY id ASC`).all(...chunk);
    for (const s of rows) {
      if (!byPid[s.product_id]) byPid[s.product_id] = [];
      byPid[s.product_id].push(s);
    }
  }
  return byPid;
}

function listAllProducts(opts = {}) {
  const d = getDb();
  const rows = d.prepare("SELECT * FROM products ORDER BY CASE WHEN source = 'woniugou' THEN 0 ELSE 1 END, id DESC").all();
  const skuRows = d.prepare('SELECT * FROM product_skus ORDER BY id ASC').all();
  const byPid = {};
  for (const s of skuRows) {
    if (!byPid[s.product_id]) byPid[s.product_id] = [];
    byPid[s.product_id].push(s);
  }
  return rows.map((r) => hydrateProductRow(r, byPid, opts));
}

function getProductStats() {
  const d = getDb();
  const row = d.prepare(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN source = 'woniugou' THEN 1 ELSE 0 END) AS woniugou_count,
      SUM(CASE WHEN source != 'woniugou' THEN 1 ELSE 0 END) AS native_count,
      SUM(CASE WHEN in_ext_lib = 1 THEN 1 ELSE 0 END) AS ext_lib_count,
      SUM(CASE WHEN is_mock != 0 THEN 1 ELSE 0 END) AS mock_count,
      SUM(CASE
        WHEN source = 'native'
          OR is_mock != 0
          OR (
            coalesce(category_ids_json, '[]') = '[]'
            AND coalesce(raw_json, '') NOT LIKE '%"categoryIds"%'
            AND coalesce(raw_json, '') NOT LIKE '%"skus"%'
          )
        THEN 1 ELSE 0
      END) AS legacy_count
    FROM products
  `).get();
  const pairRow = d.prepare('SELECT COUNT(*) AS c FROM paired_sets').get();
  return {
    total: Number(row && row.total) || 0,
    woniugouCount: Number(row && row.woniugou_count) || 0,
    nativeCount: Number(row && row.native_count) || 0,
    extLibCount: Number(row && row.ext_lib_count) || 0,
    mockCount: Number(row && row.mock_count) || 0,
    legacyCount: Number(row && row.legacy_count) || 0,
    pairedSetCount: Number(pairRow && pairRow.c) || 0
  };
}

function listProductCategories() {
  const d = getDb();
  const rows = d.prepare(`
    SELECT DISTINCT cat_l1, cat_l2, cat_l3
    FROM products
    ORDER BY cat_l1 ASC, cat_l2 ASC, cat_l3 ASC
  `).all();
  return rows.map((r) => [r.cat_l1 || '其他', r.cat_l2 || '其他', r.cat_l3 || '其他']);
}

function listExtLibPids(limit = 0) {
  const d = getDb();
  const sql = limit > 0
    ? "SELECT id FROM products WHERE in_ext_lib = 1 ORDER BY CASE WHEN source = 'woniugou' THEN 0 ELSE 1 END, id DESC LIMIT ?"
    : "SELECT id FROM products WHERE in_ext_lib = 1 ORDER BY CASE WHEN source = 'woniugou' THEN 0 ELSE 1 END, id DESC";
  const rows = limit > 0 ? d.prepare(sql).all(Number(limit)) : d.prepare(sql).all();
  return rows.map((r) => Number(r.id));
}

/**
 * 全候选池高速拉取（面向 17k+ 全库商品零截断扫描）：
 * 仅读取轻量标量列与预计算穿搭画像，不回表加载 raw_json / details / 全部 SKU，
 * 随后由 outfit-engine 在全库范围内完成分槽粗排，仅对入围 Top K 回查完整 SKU。
 */
function queryMatchingCandidates(opts = {}) {
  const d = getDb();
  const requestedScope = String(opts.scope || 'all').trim();
  const listPids = Array.isArray(opts.listPids)
    ? Array.from(new Set(opts.listPids.map(Number).filter((n) => Number.isInteger(n) && n > 0)))
    : [];
  const includeEmbedding = Boolean(opts.includeEmbedding);

  const where = [];
  const bind = [];

  // Default status filter: allow active products (status=10 or status=1)
  if (opts.onlyActive !== false) {
    where.push('(status IS NULL OR status IN (1, 10))');
  }
  if (opts.excludeNonWearable !== false) {
    where.push("coalesce(wear_slot, '') != 'non_wearable'");
  }
  if (opts.excludePid) {
    where.push('id != ?');
    bind.push(Number(opts.excludePid));
  }

  let effectiveScope = requestedScope === 'extended' ? 'all' : requestedScope;
  if (effectiveScope === 'list' && listPids.length) {
    const placeholders = listPids.map(() => '?').join(',');
    where.push(`id IN (${placeholders})`);
    bind.push(...listPids);
  }

  const embCol = includeEmbedding ? ', embedding_json, embedding_model' : '';
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const sql = `
    SELECT id, source, outer_product_id, title, original_title, keywords, tags,
           cat_l1, cat_l2, cat_l3, organize, category_name, brand, supplier,
           gender, status, is_new, in_ext_lib, is_mock,
           min_price, max_price, original_price, cost_twd, product_image_url,
           wear_slot, season, style_tags_json, pattern, fit_type,
           primary_color, color_hex, color_tone, thickness, silhouette, fabric_summary,
           visual_profile_json, price_tier, is_basic, total_stock, profile_version${embCol}
    FROM products
    ${whereSql}
  `;

  const rows = d.prepare(sql).all(...bind);
  const items = rows.map((r) => ({
    id: Number(r.id),
    source: r.source || 'woniugou',
    outerProductId: r.outer_product_id || '',
    title: r.title || '',
    originalTitle: r.original_title || '',
    keywords: r.keywords || '',
    tags: r.tags || '',
    catPath: [r.cat_l1 || '其他', r.cat_l2 || '其他', r.cat_l3 || '其他'],
    organize: r.organize || '',
    categoryName: r.category_name || '',
    brand: r.brand || '',
    supplier: r.supplier || '',
    gender: r.gender != null ? Number(r.gender) : 0,
    status: r.status != null ? Number(r.status) : 10,
    isNew: Boolean(r.is_new),
    inExtLib: Boolean(r.in_ext_lib),
    isMock: r.is_mock !== 0,
    minPrice: Number(r.min_price) || 0,
    maxPrice: Number(r.max_price) || 0,
    originalPrice: Number(r.original_price) || 0,
    costTwd: Number(r.cost_twd) || 0,
    productImageUrl: r.product_image_url || '',
    wearSlot: r.wear_slot || '',
    season: r.season || 'all_season',
    styleTags: safeJsonParse(r.style_tags_json, []),
    pattern: r.pattern || 'solid',
    fitType: r.fit_type || 'regular',
    primaryColor: r.primary_color || '',
    colorHex: r.color_hex || '',
    colorTone: r.color_tone || 'neutral',
    thickness: r.thickness || 'medium',
    silhouette: r.silhouette || '',
    fabricSummary: r.fabric_summary || '',
    visualProfile: r.visual_profile_json ? safeJsonParse(r.visual_profile_json, null) : null,
    priceTier: Number(r.price_tier) || 2,
    isBasic: Boolean(r.is_basic),
    totalStock: Number(r.total_stock) || 0,
    embedding: includeEmbedding && r.embedding_json ? safeJsonParse(r.embedding_json, null) : null,
    embeddingModel: includeEmbedding ? (r.embedding_model || '') : ''
  }));

  return { items, effectiveScope, totalScanned: items.length };
}

/**
 * 历史协同加权信号：统计已审核通过搭配中高频被选用的单品及与主品共现的单品
 */
function getCoPairBoostMap(mainPid) {
  const d = getDb();
  const boost = new Map();
  const mainId = Number(mainPid) || 0;
  try {
    const rows = d.prepare("SELECT main_pid, match_pids_json, is_live FROM paired_sets WHERE audit_status = 'approved' AND enabled = 1").all();
    for (const r of rows) {
      const mpid = Number(r.main_pid);
      const matches = safeJsonParse(r.match_pids_json, []).map(Number).filter(Boolean);
      const all = [mpid].concat(matches);
      const includesMain = mainId > 0 && all.includes(mainId);
      const weight = includesMain ? 2 : 1;
      for (const pid of all) {
        if (pid === mainId) continue;
        boost.set(pid, (boost.get(pid) || 0) + weight);
      }
    }
  } catch (e) {}
  return boost;
}

function getProductStyleProfileStats() {
  const d = getDb();
  const localModel = outfitEngine.LOCAL_EMBEDDING_MODEL;
  const total = Number(d.prepare('SELECT COUNT(*) AS c FROM products').get().c) || 0;
  const profiled = Number(d.prepare("SELECT COUNT(*) AS c FROM products WHERE coalesce(wear_slot, '') != ''").get().c) || 0;
  const embedded = Number(d.prepare("SELECT COUNT(*) AS c FROM products WHERE length(coalesce(embedding_json, '')) > 4").get().c) || 0;
  const wearableTotal = Number(d.prepare("SELECT COUNT(*) AS c FROM products WHERE coalesce(wear_slot, '') != 'non_wearable' AND (status IS NULL OR status IN (1, 10))").get().c) || 0;
  const embeddedWearable = Number(d.prepare("SELECT COUNT(*) AS c FROM products WHERE length(coalesce(embedding_json, '')) > 4 AND coalesce(wear_slot, '') != 'non_wearable' AND (status IS NULL OR status IN (1, 10))").get().c) || 0;
  const embeddedLive = Number(d.prepare("SELECT COUNT(*) AS c FROM products WHERE length(coalesce(embedding_json, '')) > 4 AND coalesce(embedding_model, '') != '' AND embedding_model != ?").get(localModel).c) || 0;
  const embeddedLocal = Number(d.prepare("SELECT COUNT(*) AS c FROM products WHERE length(coalesce(embedding_json, '')) > 4 AND (embedding_model = ? OR coalesce(embedding_model, '') = '')").get(localModel).c) || 0;
  const visualProfiled = Number(d.prepare("SELECT COUNT(*) AS c FROM products WHERE length(coalesce(visual_profile_json, '')) > 4 AND coalesce(visual_provider, '') != '' AND visual_provider != 'heuristic'").get().c) || 0;
  const visualEligible = Number(d.prepare("SELECT COUNT(*) AS c FROM products WHERE coalesce(wear_slot, '') != 'non_wearable' AND (status IS NULL OR status IN (1, 10)) AND length(coalesce(product_image_url, '')) > 4").get().c) || 0;
  const inStock = Number(d.prepare('SELECT COUNT(*) AS c FROM products WHERE total_stock > 0').get().c) || 0;
  const slotRows = d.prepare("SELECT coalesce(wear_slot, 'other') AS k, COUNT(*) AS c FROM products GROUP BY k ORDER BY c DESC").all();
  const seasonRows = d.prepare("SELECT coalesce(season, 'all_season') AS k, COUNT(*) AS c FROM products GROUP BY k ORDER BY c DESC").all();
  const modelRows = d.prepare("SELECT CASE WHEN coalesce(embedding_model, '') = '' THEN ? ELSE embedding_model END AS k, COUNT(*) AS c FROM products WHERE length(coalesce(embedding_json, '')) > 4 GROUP BY k ORDER BY c DESC").all(localModel);
  const slotCounts = {};
  for (const r of slotRows) slotCounts[r.k || 'other'] = Number(r.c) || 0;
  const seasonCounts = {};
  for (const r of seasonRows) seasonCounts[r.k || 'all_season'] = Number(r.c) || 0;
  const embeddingModels = {};
  for (const r of modelRows) embeddingModels[r.k || localModel] = Number(r.c) || 0;
  return {
    total,
    profiled,
    wearableTotal,
    embedded,
    embeddedWearable,
    embeddedLive,
    embeddedLocal,
    unembeddedWearable: Math.max(0, wearableTotal - embeddedWearable),
    visualProfiled,
    visualEligible,
    visualPending: Math.max(0, visualEligible - visualProfiled),
    inStock,
    slotCounts,
    seasonCounts,
    embeddingModels
  };
}

function saveProductEmbeddingsBatch(entries, modelName = '') {
  const list = Array.isArray(entries) ? entries : [];
  if (!list.length) return 0;
  const d = getDb();
  const defaultModel = String(modelName || '').trim();
  const stmt = d.prepare('UPDATE products SET embedding_json = ?, embedding_model = ? WHERE id = ?');
  let updated = 0;
  d.exec('BEGIN');
  try {
    for (const item of list) {
      if (!item || !item.id || !Array.isArray(item.embedding) || !item.embedding.length) continue;
      // Round to 4 decimals to keep SQLite compact
      const compact = item.embedding.map((v) => Math.round(Number(v) * 10000) / 10000);
      const m = String(item.model || defaultModel || '').trim();
      stmt.run(JSON.stringify(compact), m, Number(item.id));
      updated++;
    }
    d.exec('COMMIT');
  } catch (err) {
    try { d.exec('ROLLBACK'); } catch (e) {}
    throw err;
  }
  return updated;
}

function buildPendingEmbeddingsClause(opts = {}) {
  const where = [
    "coalesce(wear_slot, '') != 'non_wearable'",
    '(status IS NULL OR status IN (1, 10))'
  ];
  const bind = [];
  const force = Boolean(opts.force);
  const onlyMissing = Boolean(opts.onlyMissing);
  const targetModel = String(opts.targetModel || '').trim();
  const afterId = Math.max(0, Math.floor(Number(opts.afterId) || 0));

  if (!force) {
    if (onlyMissing || !targetModel) {
      where.push("length(coalesce(embedding_json, '')) <= 4");
    } else {
      where.push("(length(coalesce(embedding_json, '')) <= 4 OR coalesce(embedding_model, '') != ?)");
      bind.push(targetModel);
    }
  }
  if (afterId > 0) {
    where.push('id > ?');
    bind.push(afterId);
  }
  return { whereSql: where.join(' AND '), bind };
}

function countProductsPendingEmbeddings(opts = {}) {
  const d = getDb();
  const { whereSql, bind } = buildPendingEmbeddingsClause(opts);
  const row = d.prepare(`SELECT COUNT(*) AS c FROM products WHERE ${whereSql}`).get(...bind);
  return Number(row && row.c) || 0;
}

function listProductsMissingEmbeddings(limit = 100, opts = {}) {
  const d = getDb();
  const cap = Math.max(1, Math.min(500, Math.floor(Number(limit) || 100)));
  const { whereSql, bind } = buildPendingEmbeddingsClause(opts);
  const orderSql = (opts.force || opts.afterId != null)
    ? 'ORDER BY id ASC'
    : 'ORDER BY total_stock DESC, id DESC';
  return d.prepare(`
    SELECT id, title, original_title, keywords, tags, organize, category_name,
           cat_l1, cat_l2, cat_l3,
           wear_slot, season, style_tags_json, pattern, fit_type,
           primary_color, color_hex, color_tone, thickness, silhouette, fabric_summary,
           visual_profile_json, embedding_model
    FROM products
    WHERE ${whereSql}
    ${orderSql}
    LIMIT ?
  `).all(...bind, cap).map((r) => ({
    id: Number(r.id),
    title: r.title || '',
    originalTitle: r.original_title || '',
    keywords: r.keywords || '',
    tags: r.tags || '',
    organize: r.organize || '',
    categoryName: r.category_name || '',
    catPath: [r.cat_l1 || '其他', r.cat_l2 || '其他', r.cat_l3 || '其他'],
    wearSlot: r.wear_slot || '',
    season: r.season || 'all_season',
    styleTags: safeJsonParse(r.style_tags_json, []),
    pattern: r.pattern || 'solid',
    fitType: r.fit_type || 'regular',
    primaryColor: r.primary_color || '',
    colorHex: r.color_hex || '',
    colorTone: r.color_tone || 'neutral',
    thickness: r.thickness || 'medium',
    silhouette: r.silhouette || '',
    fabricSummary: r.fabric_summary || '',
    visualProfile: r.visual_profile_json ? safeJsonParse(r.visual_profile_json, null) : null,
    embeddingModel: r.embedding_model || ''
  }));
}

function buildPendingVisualProfileClause(opts = {}) {
  const where = [
    "coalesce(wear_slot, '') != 'non_wearable'",
    '(status IS NULL OR status IN (1, 10))',
    "length(coalesce(product_image_url, '')) > 4"
  ];
  const bind = [];
  const force = Boolean(opts.force);
  const afterId = Math.max(0, Math.floor(Number(opts.afterId) || 0));
  const pids = Array.isArray(opts.pids)
    ? Array.from(new Set(opts.pids.map(Number).filter((n) => Number.isInteger(n) && n > 0)))
    : [];
  if (pids.length) {
    where.push(`id IN (${pids.map(() => '?').join(',')})`);
    bind.push(...pids);
  }
  if (!force) {
    where.push("(length(coalesce(visual_profile_json, '')) <= 4 OR coalesce(visual_provider, '') IN ('', 'heuristic'))");
  }
  if (afterId > 0) {
    where.push('id > ?');
    bind.push(afterId);
  }
  return { whereSql: where.join(' AND '), bind };
}

function countProductsPendingVisualProfile(opts = {}) {
  const d = getDb();
  const { whereSql, bind } = buildPendingVisualProfileClause(opts);
  const row = d.prepare(`SELECT COUNT(*) AS c FROM products WHERE ${whereSql}`).get(...bind);
  return Number(row && row.c) || 0;
}

function listProductsPendingVisualProfile(limit = 20, opts = {}) {
  const d = getDb();
  const cap = Math.max(1, Math.min(200, Math.floor(Number(limit) || 20)));
  const { whereSql, bind } = buildPendingVisualProfileClause(opts);
  const orderSql = (opts.force || opts.afterId != null)
    ? 'ORDER BY id ASC'
    : 'ORDER BY total_stock DESC, id DESC';
  const rows = d.prepare(`
    SELECT id, outer_product_id, title, original_title, keywords, tags,
           cat_l1, cat_l2, cat_l3, organize, category_name,
           product_image_url, carousel_images_json, product_attributes_json,
           wear_slot, season, primary_color, color_hex, color_tone,
           visual_profile_json, visual_image_hash, visual_provider, total_stock
    FROM products
    WHERE ${whereSql}
    ${orderSql}
    LIMIT ?
  `).all(...bind, cap);
  const byPid = loadSkusByProductIds(d, rows.map((r) => r.id));
  return rows.map((r) => ({
    id: Number(r.id),
    outerProductId: r.outer_product_id || '',
    title: r.title || '',
    originalTitle: r.original_title || '',
    keywords: r.keywords || '',
    tags: r.tags || '',
    catPath: [r.cat_l1 || '其他', r.cat_l2 || '其他', r.cat_l3 || '其他'],
    organize: r.organize || '',
    categoryName: r.category_name || '',
    productImageUrl: r.product_image_url || '',
    carouselImages: safeJsonParse(r.carousel_images_json, []),
    productAttributes: safeJsonParse(r.product_attributes_json, []),
    productSkus: (byPid[r.id] || []).map((s) => ({
      id: s.id,
      name: s.name,
      inventory: Number(s.inventory) || 0,
      productImageUrl: s.product_image_url || '',
      productAttributeValueId1: s.attr_val_id_1,
      productAttributeValueId2: s.attr_val_id_2
    })),
    wearSlot: r.wear_slot || '',
    season: r.season || 'all_season',
    primaryColor: r.primary_color || '',
    colorHex: r.color_hex || '',
    colorTone: r.color_tone || 'neutral',
    visualProfile: r.visual_profile_json ? safeJsonParse(r.visual_profile_json, null) : null,
    visualImageHash: r.visual_image_hash || '',
    visualProvider: r.visual_provider || '',
    totalStock: Number(r.total_stock) || 0
  }));
}

function saveProductVisualProfilesBatch(entries) {
  const list = Array.isArray(entries) ? entries : [];
  if (!list.length) return 0;
  const d = getDb();
  const selStmt = d.prepare(`
    SELECT id, title, original_title, keywords, tags, organize, category_name,
           cat_l1, cat_l2, cat_l3, min_price, max_price, original_price,
           product_attributes_json, total_stock
    FROM products WHERE id = ?
  `);
  const updStmt = d.prepare(`
    UPDATE products
    SET visual_profile_json = ?,
        visual_image_hash = ?,
        visual_provider = ?,
        visual_updated_at = ?,
        wear_slot = ?,
        season = ?,
        style_tags_json = ?,
        pattern = ?,
        fit_type = ?,
        primary_color = ?,
        color_hex = ?,
        color_tone = ?,
        thickness = ?,
        silhouette = ?,
        fabric_summary = ?,
        price_tier = ?,
        is_basic = ?,
        profile_version = ?
    WHERE id = ?
  `);
  const ts = nowIso();
  let updated = 0;
  d.exec('BEGIN');
  try {
    for (const item of list) {
      if (!item || !item.id || !item.visualProfile) continue;
      const pid = Number(item.id);
      const row = selStmt.get(pid);
      if (!row) continue;
      const vp = item.visualProfile;
      const prof = outfitEngine.extractStyleProfile({
        id: pid,
        title: row.title,
        originalTitle: row.original_title,
        keywords: row.keywords,
        tags: row.tags,
        organize: row.organize,
        categoryName: row.category_name,
        catPath: [row.cat_l1 || '其他', row.cat_l2 || '其他', row.cat_l3 || '其他'],
        minPrice: Number(row.min_price) || 0,
        maxPrice: Number(row.max_price) || 0,
        originalPrice: Number(row.original_price) || 0,
        productAttributes: safeJsonParse(row.product_attributes_json, []),
        totalStock: Number(row.total_stock) || 0,
        visualProfile: vp
      });
      updStmt.run(
        JSON.stringify(vp),
        String(item.sourceImageHash || ''),
        String(item.provider || 'vlm'),
        ts,
        prof.wearSlot,
        prof.season,
        JSON.stringify(prof.styleTags),
        prof.pattern,
        prof.fitType,
        prof.primaryColor,
        prof.colorHex || '',
        prof.colorTone || 'neutral',
        prof.thickness || 'medium',
        prof.silhouette || '',
        prof.fabricSummary || '',
        prof.priceTier,
        prof.isBasic ? 1 : 0,
        prof.profileVersion,
        pid
      );
      updated++;
    }
    d.exec('COMMIT');
  } catch (err) {
    try { d.exec('ROLLBACK'); } catch (e) {}
    throw err;
  }
  return updated;
}

function getPulledIdMap(ids) {
  const uniq = Array.from(new Set((ids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0)));
  const out = {};
  if (!uniq.length) return out;
  const d = getDb();
  for (let i = 0; i < uniq.length; i += 400) {
    const chunk = uniq.slice(i, i + 400);
    const placeholders = chunk.map(() => '?').join(',');
    const rows = d.prepare(`SELECT id, pulled_at FROM products WHERE id IN (${placeholders})`).all(...chunk);
    for (const r of rows) {
      out[Number(r.id)] = String(r.pulled_at || '已入库');
    }
  }
  return out;
}

function getProductsByIds(ids, opts = {}) {
  const uniq = Array.from(new Set((ids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0)));
  if (!uniq.length) return [];
  const d = getDb();
  const rows = [];
  for (let i = 0; i < uniq.length; i += 400) {
    const chunk = uniq.slice(i, i + 400);
    const placeholders = chunk.map(() => '?').join(',');
    const part = d.prepare(`SELECT * FROM products WHERE id IN (${placeholders})`).all(...chunk);
    for (const r of part) rows.push(r);
  }
  const byPid = loadSkusByProductIds(d, rows.map((r) => r.id));
  const map = new Map();
  for (const r of rows) map.set(Number(r.id), hydrateProductRow(r, byPid, opts));
  return uniq.map((id) => map.get(id)).filter(Boolean);
}

function getProductById(id) {
  const pid = Number(id);
  if (!Number.isInteger(pid) || pid <= 0) return null;
  const list = getProductsByIds([pid], { light: false });
  return list[0] || null;
}

const SHOP_SUB_KEYWORD_GROUPS = [
  [/長袖t恤/, ['長袖', '长袖', '衛衣', '卫衣', '打底']],
  [/短袖t恤|t恤/, ['T恤', 't恤', '短袖', 'tee', '上衣']],
  [/洋裝/, ['洋裝', '洋装', '連衣裙', '连衣裙']],
  [/套裝/, ['套裝', '套装', '兩件套', '两件套', '三件套']],
  [/裙裝|褲裝/, ['裙', '褲', '裤']],
  [/襯衫/, ['襯衫', '衬衫', '恤']],
  [/外套/, ['外套', '夾克', '夹克', '西裝', '西装', '馬甲', '马甲', '背心', '風衣', '风衣', '羽絨', '羽绒', '衛衣', '卫衣']],
  [/涼|拖鞋/, ['涼鞋', '凉鞋', '拖鞋']],
  [/單鞋|豆豆鞋|皮鞋/, ['單鞋', '单鞋', '皮鞋', '樂福', '豆豆']],
  [/高跟|雨鞋/, ['高跟', '雨鞋']],
  [/戶外鞋|靴子/, ['戶外', '户外', '工裝', '工装', '靴', '高幫', '高帮']],
  [/休閒鞋|運動鞋/, ['休閒鞋', '休闲鞋', '運動鞋', '运动鞋', '小白鞋', '飛織', '飞织', '厚底', '板鞋', '慢跑', '球鞋']],
  [/斜背包|胸包|腰包/, ['斜背', '斜跨', '斜挎', '胸包', '腰包', '月牙包', '休閒包', '休闲包']],
  [/側肩包|媽媽包/, ['單肩', '单肩', '側肩', '侧肩', '托特', '手提', '媽媽包', '女包']],
  [/後背包|后背包/, ['後背', '后背', '雙肩', '双肩', '背包']],
  [/手拿|收納包/, ['手拿', '收納', '收纳', '零錢', '卡包']]
];

function buildLikeOrClause(cols, keywords, bindParams) {
  const parts = [];
  for (const kw of keywords) {
    const pat = `%${kw}%`;
    for (const col of cols) {
      parts.push(`${col} LIKE ?`);
      bindParams.push(pat);
    }
  }
  return parts.length ? `(${parts.join(' OR ')})` : '1=1';
}

function listApprovedShopProductIds() {
  const approvedSets = listPairedSets()
    .filter((r) => r && r.auditStatus === 'approved' && r.enabled !== false)
    .sort((a, b) => (b.isLive ? 1 : 0) - (a.isLive ? 1 : 0));
  const productIds = [];
  const productIdSet = new Set();
  const addId = (raw) => {
    const n = Number(raw);
    if (Number.isInteger(n) && n > 0 && !productIdSet.has(n)) {
      productIdSet.add(n);
      productIds.push(n);
    }
  };
  for (const ps of approvedSets) {
    addId(ps.mainPid);
    if (Array.isArray(ps.matchPids)) ps.matchPids.forEach(addId);
  }
  return { approvedSets, productIds, productIdSet };
}

function queryProducts(params = {}) {
  const d = getDb();
  const page = Math.max(1, Math.floor(Number(params.page) || 1));
  const pageSize = Math.max(1, Math.min(200, Math.floor(Number(params.pageSize) || 24)));
  const light = params.light !== false;
  const where = [];
  const bind = [];

  if (Array.isArray(params.onlyIds)) {
    const cleanOnly = Array.from(new Set(params.onlyIds.map(Number).filter((n) => Number.isInteger(n) && n > 0)));
    if (!cleanOnly.length) {
      return { items: [], total: 0, page: 1, pageSize, totalPages: 1 };
    }
    where.push('id IN (SELECT CAST(value AS INTEGER) FROM json_each(?))');
    bind.push(JSON.stringify(cleanOnly));
  }

  if (params.source === 'woniugou' || params.source === 'snail') {
    where.push("source = 'woniugou'");
  } else if (params.source === 'native') {
    where.push("source != 'woniugou'");
  }
  if (params.cat1 && params.cat1 !== 'all') {
    where.push('cat_l1 = ?');
    bind.push(String(params.cat1));
  }
  if (params.cat2 && params.cat2 !== 'all') {
    where.push('cat_l2 = ?');
    bind.push(String(params.cat2));
  }
  if (params.cat3 && params.cat3 !== 'all') {
    where.push('cat_l3 = ?');
    bind.push(String(params.cat3));
  }
  if (params.inExtLib === true || params.inExtLib === 1 || params.inExtLib === '1' || params.inExtLib === 'true') {
    where.push('in_ext_lib = 1');
  }

  const navId = Number(params.shopNavId || 0);
  if (navId && navId !== 2509 && navId !== 2510) {
    const textCols = ['cat_l1', 'cat_l2', 'cat_l3', 'organize', 'title'];
    if (navId === 2511 || navId === 2569) {
      where.push(buildLikeOrClause(textCols, ['服', '衣', '外套', '夾克', '夹克', '馬甲', '马甲', '褲', '裤', '裙', 'T恤', '西裝', '西装', '襯衫', '衬衫', '衛衣', '卫衣', '毛衣', '針織', '针织', '羽絨', '羽绒', '風衣', '风衣', '背心', '上衣'], bind));
    } else if (navId === 2537 || navId === 2748) {
      where.push(buildLikeOrClause(textCols, ['鞋', '靴', '拖'], bind));
    } else if (navId === 2552 || navId === 2757) {
      where.push(buildLikeOrClause(textCols, ['包', '袋'], bind));
    }
    const isFemaleNav = navId === 2511 || navId === 2537 || navId === 2552;
    const isMaleNav = navId === 2569 || navId === 2748 || navId === 2757;
    if (isFemaleNav) {
      where.push("(gender != 1 AND cat_l2 NOT LIKE '%男%' AND title NOT LIKE '%男士%' AND title NOT LIKE '%男裝%' AND title NOT LIKE '%男鞋%' AND title NOT LIKE '%男包%')");
    } else if (isMaleNav) {
      where.push("(gender = 1 OR cat_l2 LIKE '%男%' OR title LIKE '%男%' OR title LIKE '%情侶%' OR title LIKE '%情侣%' OR title LIKE '%男女%')");
    }
  }

  const subName = String(params.shopSubName || '').trim();
  if (subName && subName !== '全部商品') {
    const subCols = ['cat_l1', 'cat_l2', 'cat_l3', 'title', 'tags'];
    let matchedKws = null;
    for (const [re, kws] of SHOP_SUB_KEYWORD_GROUPS) {
      if (re.test(subName.toLowerCase())) { matchedKws = kws; break; }
    }
    if (!matchedKws) {
      matchedKws = subName.split(/[\/\s]+/).filter(Boolean);
    }
    if (matchedKws && matchedKws.length) {
      where.push(buildLikeOrClause(subCols, matchedKws, bind));
    }
  }

  const kw = String(params.kw || '').trim();
  if (kw) {
    if (/^[\d,\s，;；]+$/.test(kw)) {
      const idTokens = kw.split(/[\s,，;；]+/).map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n > 0).slice(0, 200);
      if (idTokens.length) {
        where.push(`id IN (${idTokens.map(() => '?').join(',')})`);
        bind.push(...idTokens);
      }
    } else {
      const pat = `%${kw}%`;
      where.push('(CAST(id AS TEXT) LIKE ? OR title LIKE ? OR outer_product_id LIKE ? OR product_sn LIKE ? OR brand LIKE ? OR organize LIKE ? OR supplier LIKE ? OR cat_l1 LIKE ? OR cat_l2 LIKE ? OR cat_l3 LIKE ? OR keywords LIKE ?)');
      bind.push(pat, pat, pat, pat, pat, pat, pat, pat, pat, pat, pat);
    }
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = Number(d.prepare(`SELECT COUNT(*) AS c FROM products ${whereSql}`).get(...bind).c) || 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const offset = (safePage - 1) * pageSize;

  const rows = d.prepare(`
    SELECT * FROM products
    ${whereSql}
    ORDER BY CASE WHEN source = 'woniugou' THEN 0 ELSE 1 END, id DESC
    LIMIT ? OFFSET ?
  `).all(...bind, pageSize, offset);
  const byPid = loadSkusByProductIds(d, rows.map((r) => r.id));
  const items = rows.map((r) => hydrateProductRow(r, byPid, { light }));
  return { items, total, page: safePage, pageSize, totalPages };
}

function setProductExtLib(pid, inExt) {
  getDb().prepare('UPDATE products SET in_ext_lib = ? WHERE id = ?').run(inExt ? 1 : 0, Number(pid));
}

function deleteProductsCascade(opts = {}) {
  const d = opts.db || getDb();
  const mode = String(opts.mode || (Array.isArray(opts.ids) ? 'ids' : 'ids')).trim();
  const purgeOrphanPairedSets = opts.purgeOrphanPairedSets != null
    ? Boolean(opts.purgeOrphanPairedSets)
    : (mode === 'legacy' || mode === 'all');

  let deletedProductIds = [];
  let requestedPidSet = new Set();

  if (mode === 'all') {
    deletedProductIds = d.prepare('SELECT id FROM products').all().map((r) => Number(r.id));
    requestedPidSet = new Set(deletedProductIds);
  } else if (mode === 'native') {
    deletedProductIds = d.prepare("SELECT id FROM products WHERE source = 'native'").all().map((r) => Number(r.id));
    requestedPidSet = new Set(deletedProductIds);
  } else if (mode === 'legacy') {
    const allRows = d.prepare('SELECT id, source, is_mock, raw_json FROM products').all();
    deletedProductIds = allRows.filter(isLegacyPreHmacProductRow).map((r) => Number(r.id));
    requestedPidSet = new Set(deletedProductIds);
  } else {
    const rawIds = Array.isArray(opts.ids) ? opts.ids : [opts.ids];
    const cleanIds = Array.from(new Set(rawIds.map(Number).filter((n) => Number.isInteger(n) && n > 0)));
    requestedPidSet = new Set(cleanIds);
    if (cleanIds.length) {
      for (let i = 0; i < cleanIds.length; i += 400) {
        const chunk = cleanIds.slice(i, i + 400);
        const ph = chunk.map(() => '?').join(',');
        const found = d.prepare(`SELECT id FROM products WHERE id IN (${ph})`).all(...chunk);
        for (const r of found) deletedProductIds.push(Number(r.id));
      }
    }
  }

  const deletedPidSet = new Set([...deletedProductIds, ...requestedPidSet]);
  const allProdIds = d.prepare('SELECT id FROM products').all().map((r) => Number(r.id));
  const remainingPidSet = new Set(allProdIds.filter((id) => !deletedPidSet.has(id)));

  const shouldDropPid = (pid) => {
    const n = Number(pid);
    if (!Number.isInteger(n) || n <= 0) return false;
    if (deletedPidSet.has(n)) return true;
    return purgeOrphanPairedSets && !remainingPidSet.has(n);
  };

  const allPairs = d.prepare('SELECT id, code, main_pid, match_pids_json, is_live FROM paired_sets').all();
  const deletedPairedSetIds = [];
  let deletedLivePair = false;
  for (const ps of allPairs) {
    const mainPid = Number(ps.main_pid);
    const matchPids = safeJsonParse(ps.match_pids_json, []).map(Number).filter((n) => Number.isInteger(n) && n > 0);
    const hit = shouldDropPid(mainPid) || matchPids.some(shouldDropPid);
    if (hit) {
      deletedPairedSetIds.push(String(ps.id));
      if (ps.is_live) deletedLivePair = true;
    }
  }
  const deletedPairedSetIdSet = new Set(deletedPairedSetIds);

  d.exec('BEGIN');
  try {
    for (let i = 0; i < deletedPairedSetIds.length; i += 400) {
      const chunk = deletedPairedSetIds.slice(i, i + 400);
      const ph = chunk.map(() => '?').join(',');
      d.prepare(`DELETE FROM paired_sets WHERE id IN (${ph})`).run(...chunk);
    }

    for (let i = 0; i < deletedProductIds.length; i += 400) {
      const chunk = deletedProductIds.slice(i, i + 400);
      const ph = chunk.map(() => '?').join(',');
      d.prepare(`DELETE FROM product_skus WHERE product_id IN (${ph})`).run(...chunk);
      d.prepare(`DELETE FROM products WHERE id IN (${ph})`).run(...chunk);
    }

    // 清理 settings.bundle_cfg 中的失效商品与穿搭图引用
    const rawCfg = getSetting(d, 'bundle_cfg', '');
    if (rawCfg) {
      const cfg = safeJsonParse(rawCfg, null);
      if (cfg && typeof cfg === 'object') {
        let cfgChanged = false;
        if (Array.isArray(cfg.justSoldOut)) {
          const nextSoldOut = cfg.justSoldOut.filter((id) => !shouldDropPid(id));
          if (nextSoldOut.length !== cfg.justSoldOut.length) {
            cfg.justSoldOut = nextSoldOut;
            cfgChanged = true;
          }
        }
        if (cfg.outfitLooks && typeof cfg.outfitLooks === 'object') {
          const nextLooks = {};
          for (const [k, v] of Object.entries(cfg.outfitLooks)) {
            const nums = String(k).split(/[^0-9]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0);
            if (nums.some(shouldDropPid)) {
              cfgChanged = true;
            } else {
              nextLooks[k] = v;
            }
          }
          if (cfgChanged) cfg.outfitLooks = nextLooks;
        }
        if (cfg.bundle && Array.isArray(cfg.bundle.slots)) {
          const nextSlots = [];
          for (const slot of cfg.bundle.slots) {
            const origPool = Array.isArray(slot && slot.pool) ? slot.pool : [];
            const cleanPool = origPool.filter((id) => !shouldDropPid(id));
            if (cleanPool.length !== origPool.length) cfgChanged = true;
            if (cleanPool.length > 0) {
              nextSlots.push(Object.assign({}, slot, { pool: cleanPool }));
            } else if (origPool.length > 0) {
              cfgChanged = true;
            }
          }
          if (deletedLivePair && nextSlots.length !== cfg.bundle.slots.length) {
            cfgChanged = true;
          }
          if (cfgChanged) cfg.bundle.slots = nextSlots;
        }
        if (cfgChanged) {
          setSetting(d, 'bundle_cfg', JSON.stringify(sanitizeBundleCfgObject(cfg)));
        }
      }
    }

    // 清理 shop_carts 中的失效商品与套装引用
    if (deletedProductIds.length > 0 || deletedPairedSetIds.length > 0 || purgeOrphanPairedSets) {
      const cartRows = d.prepare('SELECT visitor_id, cart_json, bundles_json, favs_json, footprints_json FROM shop_carts').all();
      const updCart = d.prepare('UPDATE shop_carts SET cart_json = ?, bundles_json = ?, favs_json = ?, footprints_json = ?, updated_at = ? WHERE visitor_id = ?');
      const ts = nowIso();
      for (const row of cartRows) {
        let changed = false;
        const cart = safeJsonParse(row.cart_json, []);
        const nextCart = Array.isArray(cart)
          ? cart.filter((c) => {
              const drop = c && shouldDropPid(c.pid);
              if (drop) changed = true;
              return !drop;
            })
          : [];
        const bundles = safeJsonParse(row.bundles_json, []);
        const nextBundles = Array.isArray(bundles)
          ? bundles.filter((b) => {
              if (!b) return false;
              const hitSet = deletedPairedSetIdSet.has(String(b.setId || b.id || ''));
              const hitItem = Array.isArray(b.items) && b.items.some((it) => it && shouldDropPid(it.pid));
              if (hitSet || hitItem) {
                changed = true;
                return false;
              }
              return true;
            })
          : [];
        const favs = safeJsonParse(row.favs_json, []);
        const nextFavs = Array.isArray(favs)
          ? favs.filter((id) => {
              const drop = shouldDropPid(id);
              if (drop) changed = true;
              return !drop;
            })
          : [];
        const footprints = safeJsonParse(row.footprints_json, []);
        const nextFootprints = Array.isArray(footprints)
          ? footprints.filter((id) => {
              const drop = shouldDropPid(id);
              if (drop) changed = true;
              return !drop;
            })
          : [];
        if (changed) {
          updCart.run(
            JSON.stringify(nextCart),
            JSON.stringify(nextBundles),
            JSON.stringify(nextFavs),
            JSON.stringify(nextFootprints),
            ts,
            row.visitor_id
          );
        }
      }
    }

    if (deletedProductIds.length > 0 || deletedPairedSetIds.length > 0) {
      setSetting(d, 'legacy_seed_disabled', '1');
      const action = opts.action || (mode === 'legacy' ? '清理旧商品与搭配' : (mode === 'all' ? '清空商品与搭配' : '删除商品及关联搭配'));
      const target = opts.target || (
        mode === 'legacy'
          ? '历史旧商品'
          : (mode === 'all' ? '全部商品与搭配' : (mode === 'native' ? '内置示例商品' : deletedProductIds.slice(0, 6).map((x) => '#' + x).join(', ') + (deletedProductIds.length > 6 ? ' ...' : '')))
      );
      const prefix = opts.detailPrefix ? `${opts.detailPrefix}：` : '';
      d.prepare(`
        INSERT INTO sync_logs (action, mode, target, count, status, detail, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        action,
        'local',
        target,
        deletedProductIds.length,
        'ok',
        `${prefix}删除商品 ${deletedProductIds.length} 款，级联删除关联搭配 ${deletedPairedSetIds.length} 套`,
        nowIso()
      );
    }

    d.exec('COMMIT');
  } catch (err) {
    try { d.exec('ROLLBACK'); } catch (e) {}
    throw err;
  }

  const remainingProductCount = Number(d.prepare('SELECT COUNT(*) AS c FROM products').get().c) || 0;
  const remainingPairedSetCount = Number(d.prepare('SELECT COUNT(*) AS c FROM paired_sets').get().c) || 0;
  return {
    mode,
    deletedProductIds,
    deletedProductCount: deletedProductIds.length,
    deletedPairedSetIds,
    deletedPairedSetCount: deletedPairedSetIds.length,
    remainingProductCount,
    remainingPairedSetCount
  };
}

function deleteProduct(pid) {
  return deleteProductsCascade({ ids: [Number(pid)], mode: 'ids', action: '移出商品及搭配' });
}

function shortColorLabel(val) {
  const s = String(val || '').trim().split(/[\s【（(]/)[0];
  return s || String(val || '').trim();
}

function getColorOptionsFromProduct(p) {
  if (!p) return [];
  const attrs = Array.isArray(p.productAttributes) ? p.productAttributes : [];
  const skus = Array.isArray(p.productSkus) ? p.productSkus : [];
  let ci = attrs.findIndex((a) => /顏色|颜色|color|colour|色/i.test(a.name || ''));
  if (ci < 0) ci = 0;
  const attr = attrs[ci];
  if (!attr || !Array.isArray(attr.productAttributeValues)) return [];
  return attr.productAttributeValues.map((v) => {
    const matchSkus = skus.filter((s) => (ci === 0 ? s.productAttributeValueId1 : s.productAttributeValueId2) === v.id);
    const inStockSku = matchSkus.find((s) => Number(s.inventory) > 0) || matchSkus[0] || skus[0] || null;
    return {
      id: v.id,
      name: shortColorLabel(v.value),
      rawName: String(v.value || '').trim(),
      image: (inStockSku && inStockSku.productImageUrl) || p.productImageUrl || '',
      skuId: inStockSku ? inStockSku.id : null
    };
  });
}

const DEFAULT_PAIR_COLORS_BY_CODE = {
  'DP-1001': { main: '黑色', match: { 250105: '灰色', 249800: '白紅' } },
  'DP-1002': { main: '黑色', match: { 250105: '黑色', 249802: '白色' } },
  'DP-1003': { main: '卡其', match: { 250105: '卡其色', 249858: 'CF56卡其' } },
  'DP-1004': { main: '9934灰色', match: { 250151: '黑色', 249800: '白紅' } },
  'DP-1005': { main: '9934灰色', match: { 250151: '藏青', 249802: '白色' } },
  'DP-1006': { main: '9934黑色', match: { 250151: '卡其', 249858: 'CF56黑色' } },
  'DP-1007': { main: '灰色', match: { 250151: '黑色', 249800: '白黑' } },
  'DP-1008': { main: '黑色', match: { 250151: '藏青', 249802: '黑色' } },
  'DP-1009': { main: '白黑', match: { 250151: '黑色', 250105: '灰色' } },
  'DP-1010': { main: '黑色', match: { 250358: '9934白色', 249800: '白紅' } }
};

function pickColorObj(product, preferredName) {
  const opts = getColorOptionsFromProduct(product);
  if (!opts.length) return null;
  if (preferredName) {
    const hit = opts.find((o) => o.name === preferredName || o.rawName.indexOf(preferredName) === 0);
    if (hit) return hit;
  }
  return opts[0];
}

function listPairedSets() {
  const d = getDb();
  const rows = d.prepare('SELECT * FROM paired_sets ORDER BY rowid DESC').all();
  const prodsById = {};
  const needBackfill = rows.some((r) => !r.main_color_json);
  if (needBackfill) {
    for (const p of listAllProducts()) prodsById[p.id] = p;
  }
  const updStmt = needBackfill
    ? d.prepare('UPDATE paired_sets SET main_color_json = ?, match_colors_json = ? WHERE id = ?')
    : null;

  return rows.map((r) => {
    const matchPids = safeJsonParse(r.match_pids_json, []);
    let mainColor = safeJsonParse(r.main_color_json, null);
    let matchColors = safeJsonParse(r.match_colors_json, {});
    if (!mainColor && needBackfill) {
      const def = DEFAULT_PAIR_COLORS_BY_CODE[r.code] || {};
      mainColor = pickColorObj(prodsById[r.main_pid], def.main);
      const mc = {};
      for (const pid of matchPids) {
        const cObj = pickColorObj(prodsById[pid], def.match && def.match[pid]);
        if (cObj) mc[pid] = cObj;
      }
      matchColors = mc;
      if (updStmt) updStmt.run(JSON.stringify(mainColor), JSON.stringify(matchColors), r.id);
    }
    const computedCanonical = r.canonical_key || outfitEngine.buildCanonicalKey([r.main_pid].concat(matchPids));
    return {
      id: r.id,
      code: r.code,
      auditStatus: r.audit_status,
      mainPid: r.main_pid,
      mainColor: mainColor || null,
      matchPids,
      matchColors: matchColors && typeof matchColors === 'object' ? matchColors : {},
      name: r.name,
      tplName: r.tpl_name,
      rate: r.rate,
      source: r.source,
      genImages: safeJsonParse(r.gen_images_json, ['model']),
      flatlayUrl: sanitizeNonPrototypeUrl(r.flatlay_url),
      modelLookUrl: sanitizeNonPrototypeUrl(r.model_look_url),
      matchedModel: safeJsonParse(r.matched_model_json, null),
      styleLabel: r.style_label,
      sceneTag: r.scene_tag || '',
      stylingNote: r.styling_note || '',
      matchScore: Number(r.match_score) || 0,
      canonicalKey: computedCanonical,
      batchId: r.batch_id || '',
      genMode: r.gen_mode || '',
      strategy: r.strategy || 'balanced',
      isPinned: Boolean(r.is_pinned),
      enabled: Boolean(r.enabled),
      isLive: Boolean(r.is_live),
      isMock: r.is_mock !== 0,
      aiMode: r.ai_mode || '',
      aiNote: r.ai_note || '',
      updatedAt: normalizeDateTime(r.updated_at)
    };
  });
}

function baseCanonicalKeyOf(key) {
  return String(key || '').split('::')[0].trim();
}

function getDisabledCanonicalKeys(opts = {}) {
  const d = getDb();
  const set = new Set();
  const filterMode = opts && opts.genMode ? String(opts.genMode).trim() : '';
  try {
    const rows = d.prepare('SELECT main_pid, match_pids_json, canonical_key, gen_mode FROM paired_sets WHERE enabled = 0').all();
    for (const r of rows) {
      if (filterMode && opts.scopeByGenMode && r.gen_mode && r.gen_mode !== filterMode) continue;
      const base = baseCanonicalKeyOf(r.canonical_key);
      if (base) set.add(base);
      const pids = [Number(r.main_pid)].concat(safeJsonParse(r.match_pids_json, []).map(Number)).filter(Boolean);
      const computed = outfitEngine.buildCanonicalKey(pids);
      if (computed) set.add(computed);
    }
  } catch (e) {}
  return set;
}

function getActivePairedUsageMap(opts = {}) {
  const d = getDb();
  const existingKeys = new Set();
  const disabledKeys = new Set();
  const itemUsed = new Map();
  const filterMode = opts && opts.genMode ? String(opts.genMode).trim() : '';
  try {
    const rows = d.prepare('SELECT main_pid, match_pids_json, canonical_key, gen_mode, enabled FROM paired_sets').all();
    for (const r of rows) {
      const pids = [Number(r.main_pid)].concat(safeJsonParse(r.match_pids_json, []).map(Number)).filter(Boolean);
      const computed = outfitEngine.buildCanonicalKey(pids);
      const base = baseCanonicalKeyOf(r.canonical_key) || computed;
      if (Number(r.enabled) === 0) {
        if (base) disabledKeys.add(base);
        if (computed) disabledKeys.add(computed);
        continue;
      }
      if (!filterMode || !r.gen_mode || r.gen_mode === filterMode) {
        if (base) existingKeys.add(base);
        if (computed) existingKeys.add(computed);
      }
      for (const pid of new Set(pids)) {
        itemUsed.set(pid, (itemUsed.get(pid) || 0) + 1);
      }
    }
  } catch (e) {}
  return { existingKeys, disabledKeys, itemUsed };
}

function nextPairCode() {
  const rows = getDb().prepare('SELECT code FROM paired_sets').all();
  let maxNum = 1000;
  for (const r of rows) {
    const m = String(r.code || '').match(/DP-(\d+)/);
    if (m) maxNum = Math.max(maxNum, Number(m[1]));
  }
  return `DP-${maxNum + 1}`;
}

function upsertPairedSet(r) {
  const d = getDb();
  if (r.isLive) {
    d.prepare('UPDATE paired_sets SET is_live = 0').run();
  }
  const isMock = r.isMock === false ? 0 : 1;
  const matchPids = Array.isArray(r.matchPids) ? r.matchPids : [];
  const canonicalKey = String(r.canonicalKey || '').trim() || outfitEngine.buildCanonicalKey([Number(r.mainPid)].concat(matchPids));
  d.prepare(`
    INSERT INTO paired_sets (
      id, code, audit_status, main_pid, main_color_json, match_pids_json, match_colors_json, name, tpl_name, rate,
      source, gen_images_json, flatlay_url, model_look_url, matched_model_json,
      style_label, enabled, is_live, is_mock, ai_mode, ai_note, updated_at,
      canonical_key, batch_id, gen_mode, strategy, scene_tag, styling_note, match_score, is_pinned
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      code = excluded.code,
      audit_status = excluded.audit_status,
      main_pid = excluded.main_pid,
      main_color_json = excluded.main_color_json,
      match_pids_json = excluded.match_pids_json,
      match_colors_json = excluded.match_colors_json,
      name = excluded.name,
      tpl_name = excluded.tpl_name,
      rate = excluded.rate,
      source = excluded.source,
      gen_images_json = excluded.gen_images_json,
      flatlay_url = excluded.flatlay_url,
      model_look_url = excluded.model_look_url,
      matched_model_json = excluded.matched_model_json,
      style_label = excluded.style_label,
      enabled = excluded.enabled,
      is_live = excluded.is_live,
      is_mock = excluded.is_mock,
      ai_mode = excluded.ai_mode,
      ai_note = excluded.ai_note,
      updated_at = excluded.updated_at,
      canonical_key = excluded.canonical_key,
      batch_id = excluded.batch_id,
      gen_mode = excluded.gen_mode,
      strategy = excluded.strategy,
      scene_tag = excluded.scene_tag,
      styling_note = excluded.styling_note,
      match_score = excluded.match_score,
      is_pinned = excluded.is_pinned
  `).run(
    r.id, r.code, r.auditStatus || 'pending', Number(r.mainPid),
    r.mainColor ? JSON.stringify(r.mainColor) : null,
    JSON.stringify(matchPids),
    JSON.stringify(r.matchColors || {}),
    r.name || '未命名套装', r.tplName || '運動穿搭三件組', normalizePairRate(r.rate, 0.8),
    r.source || 'ai', JSON.stringify(r.genImages || ['model']), sanitizeNonPrototypeUrl(r.flatlayUrl), sanitizeNonPrototypeUrl(r.modelLookUrl),
    r.matchedModel ? JSON.stringify(r.matchedModel) : null, r.styleLabel || '',
    r.enabled === false ? 0 : 1, r.isLive ? 1 : 0, isMock,
    String(r.aiMode || ''), String(r.aiNote || ''), normalizeDateTime(r.updatedAt),
    canonicalKey,
    String(r.batchId || ''),
    String(r.genMode || ''),
    String(r.strategy || 'balanced'),
    String(r.sceneTag || ''),
    String(r.stylingNote || ''),
    Math.round(Number(r.matchScore) || 0),
    r.isPinned ? 1 : 0
  );
}

/**
 * 批次持久化碰撞消歧（规范 §8 & T8）：
 * - 手工建套（strictUnique = true）：同 canonicalKey 已存在时抛出 409 冲突
 * - AI/规则批量生成：同 canonicalKey 已存在时不覆盖历史记录与已生搭配图，
 *   改写为 `${baseKey}::${batchId.slice(-8)}_${index + 1}` 独立保存留存。
 */
function savePairedSetWithBatchDisambiguation(rec, opts = {}) {
  const d = getDb();
  const matchPids = Array.isArray(rec.matchPids) ? rec.matchPids : [];
  const baseKey = baseCanonicalKeyOf(rec.canonicalKey) || outfitEngine.buildCanonicalKey([Number(rec.mainPid)].concat(matchPids));
  const batchId = String((opts && opts.batchId) || rec.batchId || `batch_${Date.now().toString(36)}`).trim();
  const batchIndex = Math.max(0, Math.floor(Number(opts && opts.batchIndex) || 0));
  const strictUnique = Boolean(opts && opts.strictUnique);
  const usedKeys = opts && opts.usedKeys instanceof Set ? opts.usedKeys : null;

  // Inspect existing canonical keys (including legacy rows without canonical_key populated)
  const existingRows = d.prepare('SELECT id, main_pid, match_pids_json, canonical_key FROM paired_sets').all();
  const existingExactKeys = new Set();
  const existingBaseKeys = new Set();
  for (const row of existingRows) {
    if (rec.id && row.id === rec.id) continue;
    const rk = String(row.canonical_key || '').trim();
    if (rk) {
      existingExactKeys.add(rk);
      existingBaseKeys.add(baseCanonicalKeyOf(rk));
    }
    const computed = outfitEngine.buildCanonicalKey([Number(row.main_pid)].concat(safeJsonParse(row.match_pids_json, []).map(Number)));
    if (computed) {
      existingExactKeys.add(computed);
      existingBaseKeys.add(computed);
    }
  }

  const hasCollision = Boolean(baseKey) && (
    existingBaseKeys.has(baseKey)
    || existingExactKeys.has(baseKey)
    || (usedKeys && usedKeys.has(baseKey))
  );

  if (hasCollision && strictUnique) {
    const err = new Error(`该商品组合（${baseKey}）已存在搭配套装，请勿重复创建`);
    err.status = 409;
    err.code = 'CANONICAL_KEY_CONFLICT';
    throw err;
  }

  let finalKey = baseKey;
  let collisionDisambiguated = false;
  if (hasCollision) {
    const tail = batchId.replace(/[^a-zA-Z0-9_-]/g, '').slice(-8) || Date.now().toString(36).slice(-8);
    let seq = batchIndex + 1;
    finalKey = `${baseKey}::${tail}_${seq}`;
    while (existingExactKeys.has(finalKey) || (usedKeys && usedKeys.has(finalKey))) {
      seq++;
      finalKey = `${baseKey}::${tail}_${seq}`;
    }
    collisionDisambiguated = true;
  }

  if (usedKeys && finalKey) usedKeys.add(finalKey);
  const toSave = Object.assign({}, rec, {
    canonicalKey: finalKey,
    batchId: rec.batchId || batchId,
    updatedAt: normalizeDateTime(rec.updatedAt)
  });
  upsertPairedSet(toSave);
  return Object.assign({}, toSave, { collisionDisambiguated });
}

function normalizePairRate(val, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0.35 || n > 1) return fallback != null ? fallback : 0.8;
  return Math.round(n * 100) / 100;
}

function deletePairedSet(id) {
  const d = getDb();
  d.prepare('DELETE FROM paired_sets WHERE id = ?').run(String(id));
  setSetting(d, 'legacy_seed_disabled', '1');
}

function bulkApprovePending(ids) {
  const d = getDb();
  if (Array.isArray(ids) && ids.length) {
    const stmt = d.prepare("UPDATE paired_sets SET audit_status = 'approved', updated_at = ? WHERE id = ?");
    const ts = nowIso();
    for (const id of ids) stmt.run(ts, String(id));
  } else {
    d.prepare("UPDATE paired_sets SET audit_status = 'approved', updated_at = ? WHERE audit_status = 'pending'").run(nowIso());
  }
}

function bulkUpdatePairedSetRate(ids, rate, opts = {}) {
  const rawRate = Number(rate);
  if (!Number.isFinite(rawRate) || rawRate < 0.35 || rawRate > 1) {
    const err = new Error('折扣范围须在 3.5 折至 10 折（0.35 ~ 1.00）之间');
    err.status = 400;
    throw err;
  }
  const nextRate = Math.round(rawRate * 100) / 100;
  const d = getDb();
  const scope = String((opts && opts.scope) || '').trim();
  const updateDefaultRate = Boolean(opts && opts.updateDefaultRate);
  const cleanIds = Array.isArray(ids) ? [...new Set(ids.map((x) => String(x || '').trim()).filter(Boolean))] : [];

  let targetRows = [];
  if (cleanIds.length) {
    const getRow = d.prepare('SELECT id, is_live FROM paired_sets WHERE id = ?');
    for (const id of cleanIds) {
      const row = getRow.get(id);
      if (row) targetRows.push(row);
    }
  } else if (scope === 'approved') {
    targetRows = d.prepare("SELECT id, is_live FROM paired_sets WHERE audit_status != 'pending'").all();
  } else if (scope === 'pending') {
    targetRows = d.prepare("SELECT id, is_live FROM paired_sets WHERE audit_status = 'pending'").all();
  } else if (scope === 'all') {
    targetRows = d.prepare('SELECT id, is_live FROM paired_sets').all();
  }

  if (!targetRows.length && !updateDefaultRate) {
    const err = new Error('未找到可更新折扣的搭配方案');
    err.status = 400;
    throw err;
  }

  const ts = nowIso();
  let touchedLive = false;
  d.exec('BEGIN');
  try {
    const upd = d.prepare('UPDATE paired_sets SET rate = ?, updated_at = ? WHERE id = ?');
    for (const row of targetRows) {
      upd.run(nextRate, ts, row.id);
      if (row.is_live) touchedLive = true;
    }
    if (updateDefaultRate || touchedLive) {
      const curCfg = getBundleCfg();
      const nextCfg = Object.assign({}, curCfg, {
        bundle: Object.assign({}, curCfg.bundle || { id: 'T01', name: '運動穿搭三件組', enabled: true, slots: [] }, { rate: nextRate })
      });
      setSetting(d, 'bundle_cfg', JSON.stringify(sanitizeBundleCfgObject(nextCfg)));
      setSetting(d, 'published_at', nowIso());
    }
    d.exec('COMMIT');
  } catch (err) {
    d.exec('ROLLBACK');
    throw err;
  }

  const discText = nextRate >= 0.995 ? '原价（不打折）' : `${Math.round(nextRate * 100) / 10} 折`;
  const actionName = targetRows.length === 1 ? '设置搭配折扣' : '批量设置折扣';
  const targetDesc = targetRows.length === 1
    ? targetRows[0].id
    : (scope === 'all' ? '全部搭配' : (scope === 'approved' ? '全部已审核' : (scope === 'pending' ? '全部待审核' : `已选 ${targetRows.length} 套`)));
  addSyncLog(
    actionName,
    'live',
    targetDesc,
    targetRows.length,
    'ok',
    `已将 ${targetRows.length} 套搭配调整为 ${discText}${updateDefaultRate ? '，并同步更新默认折扣' : ''}`
  );

  return {
    count: targetRows.length,
    rate: nextRate,
    updatedIds: targetRows.map((r) => r.id),
    pairedSets: listPairedSets(),
    bundleCfg: getBundleCfg(),
    publishedAt: getSetting(d, 'published_at', '')
  };
}

function listModels() {
  return getDb().prepare('SELECT * FROM models ORDER BY rowid DESC').all().map((m) => ({
    id: m.id, code: m.code, name: m.name, photo: sanitizeNonPrototypeUrl(m.photo), region: m.region,
    gender: m.gender, ageGroup: m.age_group, occupation: m.occupation,
    heightRange: m.height_range, height: m.height, weight: m.weight,
    size: m.size, bodyType: m.body_type, tier: m.tier,
    interests: safeJsonParse(m.interests_json, []),
    styles: safeJsonParse(m.styles_json, []),
    seasons: safeJsonParse(m.seasons_json, []),
    enabled: Boolean(m.enabled),
    isMock: m.is_mock !== 0
  }));
}

function upsertModel(m) {
  const isMock = m.isMock === false ? 0 : 1;
  getDb().prepare(`
    INSERT INTO models (
      id, code, name, photo, region, gender, age_group, occupation,
      height_range, height, weight, size, body_type, tier,
      interests_json, styles_json, seasons_json, enabled, is_mock, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      code = excluded.code,
      name = excluded.name,
      photo = excluded.photo,
      region = excluded.region,
      gender = excluded.gender,
      age_group = excluded.age_group,
      occupation = excluded.occupation,
      height_range = excluded.height_range,
      height = excluded.height,
      weight = excluded.weight,
      size = excluded.size,
      body_type = excluded.body_type,
      tier = excluded.tier,
      interests_json = excluded.interests_json,
      styles_json = excluded.styles_json,
      seasons_json = excluded.seasons_json,
      enabled = excluded.enabled,
      is_mock = excluded.is_mock,
      updated_at = excluded.updated_at
  `).run(
    m.id, m.code, m.name, sanitizeNonPrototypeUrl(m.photo), m.region || '台湾', m.gender || '女',
    m.ageGroup || '25-34岁', m.occupation || '金融/白领', m.heightRange || '163-169cm (标准女)',
    Number(m.height) || 166, Number(m.weight) || 52, m.size || 'M / 37',
    m.bodyType || '标准修身', m.tier || '年轻白领 · 复购主力',
    JSON.stringify(m.interests || []), JSON.stringify(m.styles || []), JSON.stringify(m.seasons || []),
    m.enabled === false ? 0 : 1, isMock, nowIso()
  );
}

function deleteModel(id) {
  getDb().prepare('DELETE FROM models WHERE id = ?').run(String(id));
}

function getWoniugouConfig(includeSecrets = false) {
  const d = getDb();
  const appKey = String(getSetting(d, 'woniugou_app_key', process.env.WONIUGOU_APP_KEY || '')).trim();
  const appSecret = String(getSetting(d, 'woniugou_app_secret', process.env.WONIUGOU_APP_SECRET || '')).trim();
  const apiBase = woniugou.normalizeBaseUrl(getSetting(d, 'woniugou_api_base', process.env.WONIUGOU_API_BASE || woniugou.DEFAULT_API_BASE));
  const hasCredentials = Boolean(appKey && appSecret);
  const mode = getSetting(d, 'woniugou_mode', hasCredentials ? 'live' : 'sample');
  const cnyToTwdRate = Number(getSetting(d, 'cny_to_twd_rate', '4.4')) || 4.4;
  const lastDictSyncAt = getSetting(d, 'last_dict_sync_at', '');
  const appSecretPreview = appSecret
    ? (appSecret.length > 8 ? appSecret.slice(0, 4) + '••••' + appSecret.slice(-4) : '••••')
    : '';
  const out = {
    apiBase,
    defaultApiBase: woniugou.DEFAULT_API_BASE,
    testApiBase: woniugou.TEST_API_BASE,
    mode: hasCredentials && mode !== 'sample' ? 'live' : 'sample',
    requestedMode: mode,
    appKey,
    hasAppKey: Boolean(appKey),
    hasAppSecret: Boolean(appSecret),
    appSecretPreview,
    hasToken: hasCredentials,
    tokenPreview: appSecretPreview,
    cnyToTwdRate,
    lastDictSyncAt
  };
  if (includeSecrets) {
    out.appSecret = appSecret;
  }
  return out;
}

function updateWoniugouConfig(payload) {
  const d = getDb();
  if (payload.apiBase != null) setSetting(d, 'woniugou_api_base', woniugou.normalizeBaseUrl(payload.apiBase));
  if (payload.cnyToTwdRate != null && Number(payload.cnyToTwdRate) > 0) {
    setSetting(d, 'cny_to_twd_rate', String(Number(payload.cnyToTwdRate)));
  }
  if (payload.clearCredentials || payload.clearToken) {
    setSetting(d, 'woniugou_app_key', '');
    setSetting(d, 'woniugou_app_secret', '');
    setSetting(d, 'woniugou_mode', 'sample');
  } else {
    if (typeof payload.appKey === 'string') {
      setSetting(d, 'woniugou_app_key', payload.appKey.trim());
    }
    if (typeof payload.appSecret === 'string' && payload.appSecret.trim()) {
      setSetting(d, 'woniugou_app_secret', payload.appSecret.trim());
    }
    if (payload.mode === 'live' || payload.mode === 'sample') {
      setSetting(d, 'woniugou_mode', payload.mode);
    } else {
      const hasBoth = Boolean(getSetting(d, 'woniugou_app_key', '') && getSetting(d, 'woniugou_app_secret', ''));
      if (hasBoth) setSetting(d, 'woniugou_mode', 'live');
    }
  }
  return getWoniugouConfig(false);
}

function findProductIdsByOuterProductId(outerIds) {
  const list = (Array.isArray(outerIds) ? outerIds : String(outerIds || '').split(/[\s,，;；]+/))
    .map((s) => String(s || '').trim())
    .filter(Boolean)
    .slice(0, 200);
  if (!list.length) return [];
  const d = getDb();
  const placeholders = list.map(() => '?').join(',');
  const rows = d.prepare(`SELECT id FROM products WHERE outer_product_id IN (${placeholders})`).all(...list);
  return rows.map((r) => Number(r.id)).filter(Boolean);
}

function getOpenApiConfig(includeSecrets = false) {
  const d = getDb();
  const envEnabled = /^(1|true|yes)$/i.test(String(process.env.OPEN_API_ENABLED || '').trim());
  const enabledRaw = getSetting(d, 'open_api_enabled', envEnabled ? '1' : '0');
  const enabled = enabledRaw === '1' || enabledRaw === 'true';
  const appKey = String(getSetting(d, 'open_api_app_key', process.env.OPEN_API_APP_KEY || 'woniugou_outfit')).trim();
  const appSecret = String(getSetting(d, 'open_api_app_secret', process.env.OPEN_API_APP_SECRET || '')).trim();
  const publicBaseUrl = String(getSetting(d, 'open_api_public_base_url', process.env.OPEN_API_PUBLIC_BASE_URL || '')).trim().replace(/\/+$/, '');
  const onlyWoniugouRaw = getSetting(d, 'open_api_only_woniugou', '0');
  const onlyWoniugouDefault = onlyWoniugouRaw === '1' || onlyWoniugouRaw === 'true';
  const rawSecretUpdatedAt = String(getSetting(d, 'open_api_secret_updated_at', '')).trim();
  const secretUpdatedAt = rawSecretUpdatedAt ? (normalizeDateTime(rawSecretUpdatedAt, { fallbackNow: false }) || rawSecretUpdatedAt) : '';
  const hasAppKey = Boolean(appKey);
  const hasAppSecret = Boolean(appSecret);
  const appSecretPreview = appSecret
    ? (appSecret.length > 8 ? appSecret.slice(0, 4) + '••••' + appSecret.slice(-4) : '••••')
    : '';
  const out = {
    enabled,
    appKey,
    hasAppKey,
    hasAppSecret,
    appSecretPreview,
    publicBaseUrl,
    onlyWoniugouDefault,
    secretUpdatedAt,
    ready: Boolean(enabled && hasAppKey && hasAppSecret)
  };
  if (includeSecrets) {
    out.appSecret = appSecret;
  }
  return out;
}

function updateOpenApiConfig(payload = {}) {
  const d = getDb();
  let generatedSecret = '';
  if (typeof payload.appKey === 'string') {
    const k = payload.appKey.trim();
    if (k && !/^[a-zA-Z0-9._-]{3,64}$/.test(k)) {
      const err = new Error('App Key 需为 3~64 位字母、数字或 . _ - 字符');
      err.status = 400;
      throw err;
    }
    setSetting(d, 'open_api_app_key', k);
  }
  if (payload.publicBaseUrl != null) {
    const cleanBase = String(payload.publicBaseUrl || '').trim().replace(/\/+$/, '');
    if (cleanBase && !/^https?:\/\/[^/\s]+/i.test(cleanBase)) {
      const err = new Error('对外公网地址需以 http:// 或 https:// 开头');
      err.status = 400;
      throw err;
    }
    setSetting(d, 'open_api_public_base_url', cleanBase);
  }
  if (typeof payload.onlyWoniugouDefault === 'boolean') {
    setSetting(d, 'open_api_only_woniugou', payload.onlyWoniugouDefault ? '1' : '0');
  }
  if (payload.clearSecret) {
    setSetting(d, 'open_api_app_secret', '');
    setSetting(d, 'open_api_secret_updated_at', '');
    setSetting(d, 'open_api_enabled', '0');
  } else if (payload.rotateSecret) {
    generatedSecret = crypto.randomBytes(24).toString('hex');
    setSetting(d, 'open_api_app_secret', generatedSecret);
    setSetting(d, 'open_api_secret_updated_at', nowIso());
    if (!String(getSetting(d, 'open_api_app_key', '')).trim()) {
      setSetting(d, 'open_api_app_key', 'woniugou_outfit');
    }
  } else if (typeof payload.appSecret === 'string' && payload.appSecret.trim()) {
    const sec = payload.appSecret.trim();
    if (sec.length < 16) {
      const err = new Error('App Secret 长度至少需 16 位字符');
      err.status = 400;
      throw err;
    }
    setSetting(d, 'open_api_app_secret', sec);
    setSetting(d, 'open_api_secret_updated_at', nowIso());
  }

  if (typeof payload.enabled === 'boolean' && !payload.clearSecret) {
    setSetting(d, 'open_api_enabled', payload.enabled ? '1' : '0');
    if (payload.enabled) {
      const curSec = String(getSetting(d, 'open_api_app_secret', process.env.OPEN_API_APP_SECRET || '')).trim();
      if (!curSec) {
        generatedSecret = crypto.randomBytes(24).toString('hex');
        setSetting(d, 'open_api_app_secret', generatedSecret);
        setSetting(d, 'open_api_secret_updated_at', nowIso());
      }
      const curKey = String(getSetting(d, 'open_api_app_key', process.env.OPEN_API_APP_KEY || '')).trim();
      if (!curKey) {
        setSetting(d, 'open_api_app_key', 'woniugou_outfit');
      }
    }
  }

  return {
    config: getOpenApiConfig(false),
    generatedSecret
  };
}

function addOpenApiLog(entry = {}) {
  try {
    const d = getDb();
    d.prepare(`
      INSERT INTO open_api_logs (
        app_key, method, path, query_str, status_code, err_code, result_count, latency_ms, ip, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      String(entry.appKey || '').slice(0, 80),
      String(entry.method || 'GET').slice(0, 12),
      String(entry.path || '').slice(0, 160),
      String(entry.queryStr || '').slice(0, 300),
      Number(entry.statusCode) || 200,
      String(entry.errCode || '').slice(0, 64),
      Number(entry.resultCount) || 0,
      Math.max(0, Math.round(Number(entry.latencyMs) || 0)),
      String(entry.ip || '').slice(0, 80),
      nowIso()
    );
    d.prepare(`
      DELETE FROM open_api_logs
      WHERE id NOT IN (SELECT id FROM open_api_logs ORDER BY id DESC LIMIT 200)
    `).run();
  } catch (e) {}
}

function listOpenApiLogs(limit = 50) {
  const n = Math.max(1, Math.min(200, Math.floor(Number(limit) || 50)));
  return getDb().prepare(`
    SELECT id, app_key, method, path, query_str, status_code, err_code, result_count, latency_ms, ip, created_at
    FROM open_api_logs
    ORDER BY id DESC
    LIMIT ?
  `).all(n).map((r) => ({
    id: r.id,
    appKey: r.app_key,
    method: r.method,
    path: r.path,
    queryStr: r.query_str,
    statusCode: r.status_code,
    errCode: r.err_code,
    resultCount: r.result_count,
    latencyMs: r.latency_ms,
    ip: r.ip,
    createdAt: r.created_at
  }));
}

const DEFAULT_AI_SCENES = {
  batch_pair: { label: '待搭配商品 · AI 一键搭配', desc: '全池分槽海选后由大模型精选组合、命名与风格标签', type: 'chat', model: 'gpt-4o-mini', temperature: 0.7, enabled: true },
  create_plan: { label: '新建套装 · AI 推荐方案', desc: '从全候选池分槽召回 Top 候选后由大模型精排（支持视觉看图重排）', type: 'chat', model: 'gpt-4o-mini', temperature: 0.7, enabled: true },
  outfit_visual_profile: { label: '商品视觉建档 · VLM 增量打标（可选）', desc: '使用视觉大模型识别层级、主色、色温、版型、厚薄与面料（按图哈希缓存去重）', type: 'chat', model: 'gpt-4o-mini', temperature: 0.2, enabled: false },
  model_persona: { label: '模特管理 · AI 生成模特档案', desc: '按受众地区/年龄/职业/兴趣生成模特人设文案', type: 'chat', model: 'gpt-4o-mini', temperature: 0.8, enabled: true },
  outfit_embedding: { label: '全池召回 · 互补向量检索（可选）', desc: '开启后将商品与槽位互补需求向量化，用于万级商品池语义召回', type: 'embedding', model: 'text-embedding-3-small', temperature: null, enabled: false },
  img_flatlay: { label: 'AI 图像 · 生成单品摆拍图', desc: '上传商品真实主图/色图作为参考图，合成为高一致性的平铺/摆拍商品图', type: 'image', model: 'gpt-image-1', temperature: null, enabled: true },
  img_model_look: { label: 'AI 图像 · 生成模特上身图', desc: '上传商品真实主图/色图作为参考图，结合选定模特生成高一致性全身试穿图', type: 'image', model: 'gpt-image-1', temperature: null, enabled: true },
  img_model_photo: { label: '模特管理 · AI 生成模特头像', desc: '按人口统计与身材条件生成模特形象照片', type: 'image', model: 'gpt-image-1', temperature: null, enabled: true },
  product_test_select: { label: '蜗牛pro · AI 测款选品与参数推荐', desc: '从商品库筛选适合测款的商品集，智能推荐测试预算、周期、受众与止损线', type: 'chat', model: 'gpt-4o-mini', temperature: 0.5, enabled: true },
  product_test_creative: { label: '蜗牛pro · AI 商品测试创意生成', desc: '手动触发为单个待测商品生成多角度广告文案、Hook、脚本与生图 Prompt', type: 'chat', model: 'gpt-4o-mini', temperature: 0.8, enabled: true },
  product_test_image: { label: '蜗牛pro · AI 广告测试创意图', desc: '手动触发基于商品实拍参考图生成测试广告主视觉配图', type: 'image', model: 'gpt-image-1', temperature: null, enabled: true },
  ad_copy_zhtw: { label: '广告流转 · 繁中文案组与卖点提炼', desc: '按需产出 2–3 组台湾繁体中文直投文案（主文案+标题+CTA）及商品结构化卖点', type: 'chat', model: 'gpt-4o-mini', temperature: 0.7, enabled: true },
  ad_image_bg: { label: '广告流转 · 三比例独立构图广告底图', desc: '锚定蜗牛购原图分别生成 4:5 / 1:1 / 9:16 独立构图商业广告底图（随后合成文字与 LOGO）', type: 'image', model: 'gpt-image-1', temperature: null, enabled: true },
  ad_video_gen: { label: '广告流转 · 9:16 产品动态视频生成', desc: '以蜗牛购原图为首帧锚点生成 9:16 竖屏动态底片（确保前 2 秒清晰看清产品）', type: 'video', model: 'kling-v1-6', temperature: null, enabled: true },
  ad_tts_zhtw: { label: '广告流转 · 台湾繁中口播旁白 (TTS)', desc: '为 9:16 成品视频调用中转站 /audio/speech 生成台湾繁中自然旁白音轨', type: 'audio', model: 'tts-1', temperature: null, enabled: true },
  ad_vlm_inspect: { label: '广告流转 · 后台四项视觉回检 (VLM)', desc: '多模态比对原图一致性、画面无乱字伪 LOGO、前 2 秒产品清晰度（不过检自动重生）', type: 'chat', model: 'gpt-4o-mini', temperature: 0.2, enabled: true }
};

const ALLOWED_REF_IMAGE_MODES = new Set(['auto', 'edits', 'chat', 'generations']);
function normalizeRefImageMode(mode) {
  const m = String(mode || 'auto').trim().toLowerCase();
  return ALLOWED_REF_IMAGE_MODES.has(m) ? m : 'auto';
}

function normalizeAiBaseUrl(url) {
  let u = String(url || '').trim().replace(/\/+$/, '');
  if (!u) u = 'https://api.openai.com/v1';
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  return u;
}

function getAiRelayConfig(includeKey = false) {
  const d = getDb();
  const saved = safeJsonParse(getSetting(d, 'ai_relay_config', '{}'), {});
  const apiKey = getSetting(d, 'ai_relay_api_key', process.env.AI_RELAY_API_KEY || '');
  const baseUrl = normalizeAiBaseUrl(saved.baseUrl || process.env.AI_RELAY_BASE_URL || 'https://api.openai.com/v1');
  const defaultModel = String(saved.defaultModel || 'gpt-4o-mini').trim();
  const defaultImageModel = String(saved.defaultImageModel || 'gpt-image-1').trim();
  const refImageMode = normalizeRefImageMode(saved.refImageMode || process.env.AI_REF_IMAGE_MODE || 'auto');
  const timeoutMs = Math.max(5000, Math.min(180000, Number(saved.timeoutMs) || 30000));
  const enabled = Boolean(saved.enabled);
  const scenes = {};
  for (const [k, def] of Object.entries(DEFAULT_AI_SCENES)) {
    const ov = (saved.scenes && saved.scenes[k]) || {};
    const fallbackModel = (def.type === 'embedding' || def.type === 'video' || def.type === 'audio')
      ? def.model
      : (def.type === 'image' ? defaultImageModel : defaultModel);
    scenes[k] = {
      key: k,
      label: def.label,
      desc: def.desc,
      type: def.type,
      model: typeof ov.model === 'string' && ov.model.trim() ? ov.model.trim() : fallbackModel,
      temperature: def.type === 'chat' ? (ov.temperature != null && !Number.isNaN(Number(ov.temperature)) ? Number(ov.temperature) : def.temperature) : null,
      enabled: ov.enabled != null ? Boolean(ov.enabled) : def.enabled !== false
    };
  }
  const availableModels = Array.isArray(saved.availableModels) ? saved.availableModels : [];
  const rawMeta = Array.isArray(saved.availableModelMeta) && saved.availableModelMeta.length
    ? saved.availableModelMeta
    : availableModels;
  const modelCatalog = ai.buildModelCatalog(rawMeta, 2000);
  const modelsByType = ai.groupModelsByType(modelCatalog);
  const out = {
    enabled,
    mode: enabled && apiKey ? 'live' : 'mock',
    baseUrl,
    hasApiKey: Boolean(apiKey),
    apiKeyPreview: apiKey ? (apiKey.length > 8 ? apiKey.slice(0, 4) + '••••' + apiKey.slice(-4) : '••••') : '',
    defaultModel,
    defaultImageModel,
    refImageMode,
    timeoutMs,
    scenes,
    availableModels: modelCatalog.length ? modelCatalog.map((m) => m.id) : availableModels,
    modelCatalog,
    modelsByType,
    lastTestedAt: saved.lastTestedAt || '',
    lastTestStatus: saved.lastTestStatus || ''
  };
  if (includeKey) out.apiKey = apiKey;
  return out;
}

function updateAiRelayConfig(payload) {
  const d = getDb();
  const cur = safeJsonParse(getSetting(d, 'ai_relay_config', '{}'), {});
  const next = {
    enabled: payload.enabled != null ? Boolean(payload.enabled) : Boolean(cur.enabled),
    baseUrl: payload.baseUrl != null ? normalizeAiBaseUrl(payload.baseUrl) : normalizeAiBaseUrl(cur.baseUrl),
    defaultModel: payload.defaultModel != null ? (String(payload.defaultModel).trim() || 'gpt-4o-mini') : (cur.defaultModel || 'gpt-4o-mini'),
    defaultImageModel: payload.defaultImageModel != null ? (String(payload.defaultImageModel).trim() || 'gpt-image-1') : (cur.defaultImageModel || 'gpt-image-1'),
    refImageMode: payload.refImageMode != null ? normalizeRefImageMode(payload.refImageMode) : normalizeRefImageMode(cur.refImageMode),
    timeoutMs: payload.timeoutMs != null ? Math.max(5000, Math.min(180000, Number(payload.timeoutMs) || 30000)) : (cur.timeoutMs || 30000),
    availableModels: Array.isArray(payload.availableModels) ? payload.availableModels : (cur.availableModels || []),
    availableModelMeta: Array.isArray(payload.availableModelMeta) ? payload.availableModelMeta : (cur.availableModelMeta || []),
    lastTestedAt: payload.lastTestedAt !== undefined ? String(payload.lastTestedAt) : (cur.lastTestedAt || ''),
    lastTestStatus: payload.lastTestStatus !== undefined ? String(payload.lastTestStatus) : (cur.lastTestStatus || ''),
    scenes: {}
  };
  const prevScenes = cur.scenes || {};
  const inScenes = payload.scenes || {};
  for (const [k, def] of Object.entries(DEFAULT_AI_SCENES)) {
    const p = inScenes[k] || prevScenes[k] || {};
    const fallbackModel = (def.type === 'embedding' || def.type === 'video' || def.type === 'audio')
      ? def.model
      : (def.type === 'image' ? next.defaultImageModel : next.defaultModel);
    next.scenes[k] = {
      model: typeof p.model === 'string' && p.model.trim() ? p.model.trim() : fallbackModel,
      temperature: def.type === 'chat' ? (p.temperature != null && !Number.isNaN(Number(p.temperature)) ? Math.max(0, Math.min(2, Number(p.temperature))) : def.temperature) : null,
      enabled: p.enabled != null ? Boolean(p.enabled) : def.enabled !== false
    };
  }
  setSetting(d, 'ai_relay_config', JSON.stringify(next));
  if (payload.clearApiKey) setSetting(d, 'ai_relay_api_key', '');
  else if (typeof payload.apiKey === 'string' && payload.apiKey.trim()) setSetting(d, 'ai_relay_api_key', payload.apiKey.trim());
  return getAiRelayConfig(false);
}

function getBundleCfg() {
  const d = getDb();
  return sanitizeBundleCfgObject(safeJsonParse(getSetting(d, 'bundle_cfg', '{}'), {}));
}

function saveBundleCfg(cfg) {
  const d = getDb();
  setSetting(d, 'bundle_cfg', JSON.stringify(sanitizeBundleCfgObject(cfg)));
  setSetting(d, 'published_at', nowIso());
  return getBundleCfg();
}

function resetDemoData() {
  const d = getDb();
  deleteProductsCascade({
    db: d,
    mode: 'all',
    purgeOrphanPairedSets: true,
    action: '重置业务数据',
    detailPrefix: '清空商品与搭配方案'
  });
  d.exec('DELETE FROM models;');
  setSetting(d, 'legacy_seed_disabled', '1');
  seedIfEmpty(d);
  purgeLegacyPrototypeOutfitImages(d);
  addSyncLog('重置数据', 'local', '演示业务数据', 0, 'ok', '保留管理员账号、接口凭据、AI 中转站配置与字典，已清空商品/搭配并重置默认女模档案');
}

function saveBundleCfgAndPublish(cfg, fromListId) {
  const d = getDb();
  d.exec('BEGIN');
  try {
    if (fromListId) {
      d.prepare('UPDATE paired_sets SET is_live = 0').run();
      d.prepare("UPDATE paired_sets SET is_live = 1, audit_status = 'approved', enabled = 1, updated_at = ? WHERE id = ?").run(nowIso(), String(fromListId));
    }
    setSetting(d, 'bundle_cfg', JSON.stringify(sanitizeBundleCfgObject(cfg)));
    setSetting(d, 'published_at', nowIso());
    d.exec('COMMIT');
  } catch (err) {
    d.exec('ROLLBACK');
    throw err;
  }
  return getBundleCfg();
}

const ADMIN_ROLES = new Set(['admin', 'operator', 'viewer']);
const ADMIN_STATUSES = new Set(['active', 'disabled']);
const ADMIN_USERNAME_RE = /^[a-zA-Z0-9._-]{3,32}$/;

function formatAdminUserRow(row, activeSessions = 0) {
  if (!row) return null;
  const role = ADMIN_ROLES.has(row.role) ? row.role : 'admin';
  const status = ADMIN_STATUSES.has(row.status) ? row.status : 'active';
  return {
    id: Number(row.id),
    username: String(row.username || ''),
    displayName: String(row.display_name || '').trim() || (role === 'admin' ? '超级管理员' : String(row.username || '')),
    role,
    status,
    remark: String(row.remark || ''),
    lastLoginAt: String(row.last_login_at || ''),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
    activeSessions: Number(activeSessions || 0)
  };
}

function verifyAdminCredentials(username, password) {
  const d = getDb();
  const uname = String(username || '').trim();
  if (!uname || !password) return null;
  const user = d.prepare(`
    SELECT id, username, display_name, password_salt, password_hash, role, status
    FROM admin_users WHERE username = ?
  `).get(uname);
  if (!user) return null;
  if (!auth.verifyPasswordHash(password, user.password_salt, user.password_hash)) return null;
  if (String(user.status || 'active') !== 'active') {
    return { disabled: true, id: Number(user.id), username: user.username };
  }
  const ts = nowIso();
  d.prepare('UPDATE admin_users SET last_login_at = ? WHERE id = ?').run(ts, user.id);
  return {
    id: Number(user.id),
    username: user.username,
    displayName: String(user.display_name || '').trim() || (user.role === 'admin' ? '超级管理员' : user.username),
    role: ADMIN_ROLES.has(user.role) ? user.role : 'admin',
    status: 'active'
  };
}

function pruneExpiredSessions() {
  getDb().prepare('DELETE FROM admin_sessions WHERE expires_at <= ?').run(Date.now());
}

function createAdminSession(user, ttlHours) {
  pruneExpiredSessions();
  const hours = Math.max(1, Math.min(720, Number(ttlHours) || Number(process.env.SESSION_TTL_HOURS) || 24));
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = auth.hashSessionToken(rawToken);
  const expiresAt = Date.now() + hours * 3600 * 1000;
  getDb().prepare(`
    INSERT INTO admin_sessions (token_hash, user_id, username, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(tokenHash, user.id, user.username, expiresAt, nowIso());
  return { token: rawToken, maxAgeSec: hours * 3600, expiresAt };
}

function getAdminSession(rawToken) {
  if (!rawToken) return null;
  const d = getDb();
  const tokenHash = auth.hashSessionToken(rawToken);
  const row = d.prepare(`
    SELECT s.token_hash, s.user_id, u.username, u.display_name, u.role, u.status, s.expires_at
    FROM admin_sessions s
    JOIN admin_users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `).get(tokenHash);
  if (!row) return null;
  if (row.expires_at <= Date.now() || String(row.status || 'active') !== 'active') {
    d.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  const role = ADMIN_ROLES.has(row.role) ? row.role : 'admin';
  return {
    userId: Number(row.user_id),
    username: row.username,
    displayName: String(row.display_name || '').trim() || (role === 'admin' ? '超级管理员' : row.username),
    role,
    status: 'active',
    expiresAt: row.expires_at,
    tokenHash: row.token_hash
  };
}

function deleteAdminSession(rawToken) {
  if (!rawToken) return;
  const tokenHash = auth.hashSessionToken(rawToken);
  getDb().prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(tokenHash);
}

function countActiveAdmins(d, excludeId) {
  if (excludeId != null) {
    return d.prepare("SELECT COUNT(*) AS c FROM admin_users WHERE role = 'admin' AND status = 'active' AND id != ?").get(Number(excludeId)).c;
  }
  return d.prepare("SELECT COUNT(*) AS c FROM admin_users WHERE role = 'admin' AND status = 'active'").get().c;
}

function listAdminUsers() {
  const d = getDb();
  pruneExpiredSessions();
  const rows = d.prepare(`
    SELECT u.id, u.username, u.display_name, u.role, u.status, u.remark, u.last_login_at, u.created_at, u.updated_at,
           (SELECT COUNT(*) FROM admin_sessions s WHERE s.user_id = u.id) AS active_sessions
    FROM admin_users u
    ORDER BY CASE WHEN u.role = 'admin' THEN 0 WHEN u.role = 'operator' THEN 1 ELSE 2 END, u.id ASC
  `).all();
  return rows.map((r) => formatAdminUserRow(r, r.active_sessions));
}

function getAdminUserById(id) {
  const uid = Number(id);
  if (!Number.isInteger(uid) || uid <= 0) return null;
  const d = getDb();
  pruneExpiredSessions();
  const row = d.prepare(`
    SELECT u.id, u.username, u.display_name, u.role, u.status, u.remark, u.last_login_at, u.created_at, u.updated_at,
           (SELECT COUNT(*) FROM admin_sessions s WHERE s.user_id = u.id) AS active_sessions
    FROM admin_users u
    WHERE u.id = ?
  `).get(uid);
  return row ? formatAdminUserRow(row, row.active_sessions) : null;
}

function createAdminUser(payload = {}) {
  const d = getDb();
  const username = String(payload.username || '').trim();
  const password = String(payload.password || '');
  const displayName = String(payload.displayName || '').trim().slice(0, 40);
  const role = ADMIN_ROLES.has(payload.role) ? payload.role : 'operator';
  const status = ADMIN_STATUSES.has(payload.status) ? payload.status : 'active';
  const remark = String(payload.remark || '').trim().slice(0, 160);

  if (!ADMIN_USERNAME_RE.test(username)) {
    const err = new Error('用户名需为 3~32 位字母、数字或 . _ - 字符');
    err.status = 400;
    throw err;
  }
  if (password.length < 6 || password.length > 128) {
    const err = new Error('登录密码长度需为 6~128 位');
    err.status = 400;
    throw err;
  }
  const dup = d.prepare('SELECT id FROM admin_users WHERE LOWER(username) = LOWER(?)').get(username);
  if (dup) {
    const err = new Error(`用户名「${username}」已存在`);
    err.status = 409;
    throw err;
  }

  const { salt, hash } = auth.hashPassword(password);
  const ts = nowIso();
  const info = d.prepare(`
    INSERT INTO admin_users (username, display_name, password_salt, password_hash, role, status, remark, last_login_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, ?)
  `).run(username, displayName || username, salt, hash, role, status, remark, ts, ts);
  return getAdminUserById(Number(info.lastInsertRowid));
}

function updateAdminUser(id, payload = {}, actorUserId = null) {
  const uid = Number(id);
  const d = getDb();
  const cur = d.prepare('SELECT id, username, display_name, role, status, remark FROM admin_users WHERE id = ?').get(uid);
  if (!cur) {
    const err = new Error('用户不存在');
    err.status = 404;
    throw err;
  }
  const nextDisplayName = payload.displayName !== undefined
    ? String(payload.displayName || '').trim().slice(0, 40)
    : String(cur.display_name || '');
  const nextRole = payload.role !== undefined
    ? (ADMIN_ROLES.has(payload.role) ? payload.role : cur.role)
    : cur.role;
  const nextStatus = payload.status !== undefined
    ? (ADMIN_STATUSES.has(payload.status) ? payload.status : cur.status)
    : cur.status;
  const nextRemark = payload.remark !== undefined
    ? String(payload.remark || '').trim().slice(0, 160)
    : String(cur.remark || '');

  if (actorUserId != null && uid === Number(actorUserId) && nextStatus !== 'active') {
    const err = new Error('不能禁用当前登录账号');
    err.status = 400;
    throw err;
  }
  if (cur.role === 'admin' && cur.status === 'active' && (nextRole !== 'admin' || nextStatus !== 'active')) {
    if (countActiveAdmins(d, uid) < 1) {
      const err = new Error('系统至少需保留 1 个启用状态的超级管理员账号');
      err.status = 400;
      throw err;
    }
  }

  const ts = nowIso();
  d.prepare(`
    UPDATE admin_users
    SET display_name = ?, role = ?, status = ?, remark = ?, updated_at = ?
    WHERE id = ?
  `).run(nextDisplayName || cur.username, nextRole, nextStatus, nextRemark, ts, uid);

  if (nextStatus !== 'active') {
    d.prepare('DELETE FROM admin_sessions WHERE user_id = ?').run(uid);
  }
  return getAdminUserById(uid);
}

function updateAdminPassword(id, { newPassword, currentPassword, requireCurrent = false, keepTokenHash = '' } = {}) {
  const uid = Number(id);
  const d = getDb();
  const cur = d.prepare('SELECT id, username, password_salt, password_hash FROM admin_users WHERE id = ?').get(uid);
  if (!cur) {
    const err = new Error('用户不存在');
    err.status = 404;
    throw err;
  }
  const pwd = String(newPassword || '');
  if (pwd.length < 6 || pwd.length > 128) {
    const err = new Error('新密码长度需为 6~128 位');
    err.status = 400;
    throw err;
  }
  if (requireCurrent) {
    if (!currentPassword || !auth.verifyPasswordHash(currentPassword, cur.password_salt, cur.password_hash)) {
      const err = new Error('当前密码验证失败');
      err.status = 400;
      throw err;
    }
  }
  const { salt, hash } = auth.hashPassword(pwd);
  const ts = nowIso();
  d.prepare('UPDATE admin_users SET password_salt = ?, password_hash = ?, updated_at = ? WHERE id = ?').run(salt, hash, ts, uid);
  const revoked = revokeAdminUserSessions(uid, keepTokenHash);
  return { ok: true, id: uid, username: cur.username, revokedSessions: revoked };
}

function revokeAdminUserSessions(id, keepTokenHash = '') {
  const uid = Number(id);
  const d = getDb();
  if (keepTokenHash) {
    return Number(d.prepare('DELETE FROM admin_sessions WHERE user_id = ? AND token_hash != ?').run(uid, keepTokenHash).changes || 0);
  }
  return Number(d.prepare('DELETE FROM admin_sessions WHERE user_id = ?').run(uid).changes || 0);
}

function deleteAdminUser(id, actorUserId = null) {
  const uid = Number(id);
  const d = getDb();
  const cur = d.prepare('SELECT id, username, role, status FROM admin_users WHERE id = ?').get(uid);
  if (!cur) {
    const err = new Error('用户不存在');
    err.status = 404;
    throw err;
  }
  if (actorUserId != null && uid === Number(actorUserId)) {
    const err = new Error('不能删除当前登录账号');
    err.status = 400;
    throw err;
  }
  if (cur.role === 'admin' && cur.status === 'active' && countActiveAdmins(d, uid) < 1) {
    const err = new Error('系统至少需保留 1 个启用状态的超级管理员账号');
    err.status = 400;
    throw err;
  }
  d.prepare('DELETE FROM admin_sessions WHERE user_id = ?').run(uid);
  d.prepare('DELETE FROM admin_users WHERE id = ?').run(uid);
  return { id: uid, username: cur.username };
}

function getFreightRules() {
  const d = getDb();
  return safeJsonParse(getSetting(d, 'freight_rules', '[]'), []);
}

function freightOfAmount(total) {
  const rules = getFreightRules();
  for (const r of rules) {
    if (total >= Number(r.minPrice || 0) && (r.maxPrice == null || total < Number(r.maxPrice))) {
      return Number(r.freight || 0);
    }
  }
  return 0;
}

function getShopState(visitorId) {
  if (!visitorId) return null;
  const row = getDb().prepare('SELECT * FROM shop_carts WHERE visitor_id = ?').get(String(visitorId).slice(0, 80));
  if (!row) return null;
  return {
    cart: safeJsonParse(row.cart_json, []),
    bundles: safeJsonParse(row.bundles_json, []),
    address: safeJsonParse(row.address_json, null),
    coupon: Boolean(row.coupon),
    note: row.note || '',
    favs: safeJsonParse(row.favs_json, []),
    footprints: safeJsonParse(row.footprints_json, []),
    demo: row.demo || 'basic',
    manySub: row.many_sub || 'full',
    updatedAt: row.updated_at
  };
}

function saveShopState(visitorId, payload) {
  if (!visitorId) throw new Error('Missing visitorId');
  const vid = String(visitorId).slice(0, 80);
  const d = getDb();
  d.prepare(`
    INSERT INTO shop_carts (
      visitor_id, cart_json, bundles_json, address_json, coupon, note,
      favs_json, footprints_json, demo, many_sub, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(visitor_id) DO UPDATE SET
      cart_json = excluded.cart_json,
      bundles_json = excluded.bundles_json,
      address_json = excluded.address_json,
      coupon = excluded.coupon,
      note = excluded.note,
      favs_json = excluded.favs_json,
      footprints_json = excluded.footprints_json,
      demo = excluded.demo,
      many_sub = excluded.many_sub,
      updated_at = excluded.updated_at
  `).run(
    vid,
    JSON.stringify(Array.isArray(payload.cart) ? payload.cart : []),
    JSON.stringify(Array.isArray(payload.bundles) ? payload.bundles : []),
    JSON.stringify(payload.address || null),
    payload.coupon ? 1 : 0,
    String(payload.note || '').slice(0, 300),
    JSON.stringify(Array.isArray(payload.favs) ? payload.favs.slice(0, 100) : []),
    JSON.stringify(Array.isArray(payload.footprints) ? payload.footprints.slice(0, 100) : []),
    String(payload.demo || 'basic').slice(0, 20),
    String(payload.manySub || 'full').slice(0, 20),
    nowIso()
  );
  return getShopState(vid);
}

function createShopOrder(visitorId, input) {
  const d = getDb();
  const address = input && input.address;
  if (!address || !address.name || !address.phone) {
    const err = new Error('请先填写完整的收货人信息');
    err.status = 400;
    throw err;
  }
  const reqLines = Array.isArray(input.lines) ? input.lines : [];
  const reqBundles = Array.isArray(input.bundles) ? input.bundles : [];
  if (!reqLines.length && !reqBundles.length) {
    const err = new Error('请至少选择一件商品或套装再提交订单');
    err.status = 400;
    throw err;
  }

  const bundleCfg = getBundleCfg();
  const rate = (bundleCfg && bundleCfg.bundle && typeof bundleCfg.bundle.rate === 'number') ? bundleCfg.bundle.rate : 0.8;
  const maxPerOrder = (bundleCfg && typeof bundleCfg.maxPerOrder === 'number') ? bundleCfg.maxPerOrder : 2;
  const payMethod = ['cod', 'card', 'jko'].includes(input.pay) ? input.pay : 'cod';

  const getProd = d.prepare('SELECT id, title, min_price, max_price, original_price FROM products WHERE id = ?');
  const getSku = d.prepare('SELECT * FROM product_skus WHERE id = ? AND product_id = ?');
  const decSku = d.prepare('UPDATE product_skus SET inventory = inventory - ? WHERE id = ? AND inventory >= ?');

  const resolvedLines = [];
  const resolvedBundles = [];
  let normalSum = 0;
  let bListSum = 0;
  let bPaySum = 0;

  d.exec('BEGIN');
  try {
    for (const l of reqLines) {
      const pid = Number(l.pid);
      const skuId = Number(l.skuId);
      const qty = Math.max(1, Math.min(99, Math.floor(Number(l.qty) || 1)));
      const ship = l.ship === 'air' ? 'air' : 'sea';
      const prod = getProd.get(pid);
      if (!prod) {
        const err = new Error(`商品 #${pid} 不存在或已下架`);
        err.status = 400;
        throw err;
      }
      const sku = skuId ? getSku.get(skuId, pid) : null;
      if (sku) {
        if (Number(sku.inventory) < qty) {
          const err = new Error(`商品「${prod.title}」所选规格库存不足（剩余 ${sku.inventory}）`);
          err.status = 409;
          throw err;
        }
        const upd = decSku.run(qty, sku.id, qty);
        if (!upd.changes) {
          const err = new Error(`商品「${prod.title}」库存已被抢购，请刷新重试`);
          err.status = 409;
          throw err;
        }
      }
      const unitPrice = sku
        ? (ship === 'air' ? (Number(sku.price) || Number(prod.max_price)) : (Number(sku.depletion_price) || Number(sku.app_price) || Number(prod.min_price)))
        : (ship === 'air' ? Number(prod.max_price) : Number(prod.min_price));
      normalSum += unitPrice * qty;
      resolvedLines.push({
        pid,
        title: prod.title,
        skuId: sku ? sku.id : null,
        skuName: sku ? (sku.name || `${sku.attr_val_1 || ''} ${sku.attr_val_2 || ''}`.trim()) : '',
        ship,
        qty,
        price: unitPrice
      });
    }

    for (const b of reqBundles) {
      const bQty = Math.max(1, Math.min(maxPerOrder, Math.floor(Number(b.qty) || 1)));
      const items = Array.isArray(b.items) ? b.items : [];
      if (items.length < 2) {
        const err = new Error('套装商品明细无效');
        err.status = 400;
        throw err;
      }
      let listSingle = 0;
      const resolvedItems = [];
      for (const it of items) {
        const pid = Number(it.pid);
        const skuId = Number(it.skuId);
        const prod = getProd.get(pid);
        if (!prod) {
          const err = new Error(`套装内商品 #${pid} 不存在或已下架`);
          err.status = 400;
          throw err;
        }
        const sku = skuId ? getSku.get(skuId, pid) : null;
        if (sku) {
          if (Number(sku.inventory) < bQty) {
            const err = new Error(`套装内「${prod.title}」库存不足（剩余 ${sku.inventory}）`);
            err.status = 409;
            throw err;
          }
          const upd = decSku.run(bQty, sku.id, bQty);
          if (!upd.changes) {
            const err = new Error(`套装内「${prod.title}」库存不足`);
            err.status = 409;
            throw err;
          }
        }
        const listPrice = sku
          ? (Number(sku.depletion_price) || Number(sku.app_price) || Number(sku.price) || Number(prod.min_price))
          : Number(prod.min_price);
        listSingle += listPrice;
        resolvedItems.push({
          pid,
          title: prod.title,
          skuId: sku ? sku.id : null,
          skuName: sku ? (sku.name || `${sku.attr_val_1 || ''} ${sku.attr_val_2 || ''}`.trim()) : '',
          list: listPrice
        });
      }
      const bRate = (typeof b.rate === 'number' && b.rate > 0.3 && b.rate <= 1) ? b.rate : rate;
      const bundleUnitPay = Math.round((listSingle * bRate) / 10) * 10;
      let allocRem = bundleUnitPay;
      resolvedItems.forEach((it, idx) => {
        if (idx === resolvedItems.length - 1) it.alloc = allocRem;
        else {
          it.alloc = listSingle > 0 ? Math.round((bundleUnitPay * it.list) / listSingle) : 0;
          allocRem -= it.alloc;
        }
      });
      bListSum += listSingle * bQty;
      bPaySum += bundleUnitPay * bQty;
      resolvedBundles.push({
        name: String(b.name || (bundleCfg.bundle && bundleCfg.bundle.name) || '運動穿搭套裝').slice(0, 60),
        rate: bRate,
        qty: bQty,
        list: listSingle,
        price: bundleUnitPay,
        items: resolvedItems
      });
    }

    const couponDiscount = input.coupon && normalSum > 0 ? Math.round(normalSum * 0.2) : 0;
    const payGoods = normalSum + bPaySum;
    const freight = freightOfAmount(payGoods);
    const total = Math.max(0, payGoods + freight - couponDiscount);
    const totals = {
      goods: Math.round(normalSum + bListSum),
      bSave: Math.round(bListSum - bPaySum),
      coupon: couponDiscount,
      freight,
      total: Math.round(total)
    };

    const orderNo = `GG${Date.now().toString().slice(-8)}${crypto.randomInt(10, 99)}`;
    const status = payMethod === 'cod' ? 'pending_shipment' : 'pending_payment';
    const createdAt = nowIso();
    d.prepare(`
      INSERT INTO shop_orders (
        order_no, visitor_id, pay_method, status, address_json, note,
        lines_json, bundles_json, totals_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      orderNo,
      String(visitorId || '').slice(0, 80),
      payMethod,
      status,
      JSON.stringify(address),
      String(input.note || '').slice(0, 300),
      JSON.stringify(resolvedLines),
      JSON.stringify(resolvedBundles),
      JSON.stringify(totals),
      createdAt
    );

    if (visitorId) {
      const vid = String(visitorId).slice(0, 80);
      const existingRow = d.prepare('SELECT cart_json, bundles_json FROM shop_carts WHERE visitor_id = ?').get(vid);
      if (existingRow) {
        const curCart = safeJsonParse(existingRow.cart_json, []);
        const curBundles = safeJsonParse(existingRow.bundles_json, []);
        const soldLineKeys = new Set(reqLines.map((l) => l.key).filter(Boolean));
        const soldBundleIds = new Set(reqBundles.map((b) => b.id).filter(Boolean));
        const nextCart = soldLineKeys.size
          ? curCart.filter((c) => !soldLineKeys.has(c.key))
          : (reqLines.length ? [] : curCart);
        const nextBundles = soldBundleIds.size
          ? curBundles.filter((b) => !soldBundleIds.has(b.id))
          : (reqBundles.length ? [] : curBundles);
        d.prepare('UPDATE shop_carts SET cart_json = ?, bundles_json = ?, note = ?, updated_at = ? WHERE visitor_id = ?')
          .run(JSON.stringify(nextCart), JSON.stringify(nextBundles), '', createdAt, vid);
      }
    }

    d.prepare(`
      INSERT INTO shop_events (visitor_id, event_name, payload_json, created_at)
      VALUES (?, ?, ?, ?)
    `).run(
      String(visitorId || '').slice(0, 80),
      'order_submitted',
      JSON.stringify({ orderNo, payMethod, status, bundleCount: resolvedBundles.length, total: totals.total }),
      createdAt
    );

    d.exec('COMMIT');
    return {
      no: orderNo,
      orderNo,
      pay: payMethod,
      status,
      address,
      note: String(input.note || '').slice(0, 300),
      lines: resolvedLines,
      bundles: resolvedBundles,
      totals,
      createdAt
    };
  } catch (err) {
    d.exec('ROLLBACK');
    throw err;
  }
}

function hydrateOrderRow(r) {
  return {
    id: r.id,
    no: r.order_no,
    orderNo: r.order_no,
    visitorId: r.visitor_id,
    pay: r.pay_method,
    status: r.status,
    address: safeJsonParse(r.address_json, {}),
    note: r.note || '',
    lines: safeJsonParse(r.lines_json, []),
    bundles: safeJsonParse(r.bundles_json, []),
    totals: safeJsonParse(r.totals_json, {}),
    createdAt: r.created_at
  };
}

function listShopOrders(limit = 50, visitorId = '') {
  const d = getDb();
  const lim = Math.max(1, Math.min(200, Number(limit) || 50));
  if (visitorId) {
    return d.prepare('SELECT * FROM shop_orders WHERE visitor_id = ? ORDER BY id DESC LIMIT ?')
      .all(String(visitorId).slice(0, 80), lim)
      .map(hydrateOrderRow);
  }
  return d.prepare('SELECT * FROM shop_orders ORDER BY id DESC LIMIT ?').all(lim).map(hydrateOrderRow);
}

function recordShopEvent(visitorId, eventName, payload) {
  const name = String(eventName || '').trim().slice(0, 60);
  if (!name) return;
  getDb().prepare(`
    INSERT INTO shop_events (visitor_id, event_name, payload_json, created_at)
    VALUES (?, ?, ?, ?)
  `).run(
    String(visitorId || '').slice(0, 80),
    name,
    JSON.stringify(payload && typeof payload === 'object' ? payload : {}),
    nowIso()
  );
}

function getShopAnalytics() {
  const d = getDb();
  const counts = d.prepare('SELECT event_name, COUNT(*) AS cnt FROM shop_events GROUP BY event_name ORDER BY cnt DESC').all();
  const orderRow = d.prepare('SELECT COUNT(*) AS cnt FROM shop_orders').get();
  const recentOrders = listShopOrders(100);
  const gmv = recentOrders.reduce((s, o) => s + (Number(o.totals && o.totals.total) || 0), 0);
  const bundleOrderCount = recentOrders.filter((o) => Array.isArray(o.bundles) && o.bundles.length > 0).length;
  const recentEvents = d.prepare('SELECT id, visitor_id, event_name, payload_json, created_at FROM shop_events ORDER BY id DESC LIMIT 30').all()
    .map((e) => ({ id: e.id, visitorId: e.visitor_id, eventName: e.event_name, payload: safeJsonParse(e.payload_json, {}), createdAt: e.created_at }));
  return {
    orderCount: orderRow.cnt,
    bundleOrderCount,
    gmv,
    eventCounts: counts.reduce((acc, r) => { acc[r.event_name] = r.cnt; return acc; }, {}),
    recentEvents
  };
}

module.exports = {
  dbPath: DEFAULT_DB_PATH,
  initDb: getDb,
  getDb,
  formatDateTime,
  parseDateTime,
  normalizeDateTime,
  nowIso,
  nowShort,
  upsertProduct,
  upsertProductsBatch,
  listAllProducts,
  getProductStats,
  listProductCategories,
  listExtLibPids,
  queryMatchingCandidates,
  getCoPairBoostMap,
  rebuildAllProductStyleProfiles,
  backfillProductStyleProfilesOnce,
  backfillProductStyleProfilesOnceAsync,
  getProductStyleProfileStats,
  saveProductEmbeddingsBatch,
  countProductsPendingEmbeddings,
  listProductsMissingEmbeddings,
  countProductsPendingVisualProfile,
  listProductsPendingVisualProfile,
  saveProductVisualProfilesBatch,
  getPulledIdMap,
  getProductsByIds,
  getProductById,
  listApprovedShopProductIds,
  queryProducts,
  setProductExtLib,
  deleteProduct,
  deleteProductsCascade,
  getLegacyCleanupSummary,
  getGenderRecomputeSummary,
  isLegacyPreHmacProductRow,
  saveDictionaries,
  getDictionaries,
  listPairedSets,
  baseCanonicalKeyOf,
  getDisabledCanonicalKeys,
  getActivePairedUsageMap,
  nextPairCode,
  upsertPairedSet,
  savePairedSetWithBatchDisambiguation,
  deletePairedSet,
  bulkApprovePending,
  bulkUpdatePairedSetRate,
  listModels,
  upsertModel,
  deleteModel,
  getWoniugouConfig,
  updateWoniugouConfig,
  findProductIdsByOuterProductId,
  getOpenApiConfig,
  updateOpenApiConfig,
  addOpenApiLog,
  listOpenApiLogs,
  DEFAULT_AI_SCENES,
  getAiRelayConfig,
  updateAiRelayConfig,
  getBundleCfg,
  saveBundleCfg,
  saveBundleCfgAndPublish,
  getPublishedAt: () => getSetting(getDb(), 'published_at', ''),
  addSyncLog,
  getSyncLogs,
  resetDemoData,
  verifyAdminCredentials,
  createAdminSession,
  getAdminSession,
  deleteAdminSession,
  listAdminUsers,
  getAdminUserById,
  createAdminUser,
  updateAdminUser,
  updateAdminPassword,
  revokeAdminUserSessions,
  deleteAdminUser,
  getFreightRules,
  getShopState,
  saveShopState,
  createShopOrder,
  listShopOrders,
  recordShopEvent,
  getShopAnalytics,
  listRawDatasets: () => rawData.listRawDatasets(getDb()),
  queryRawData: (categoryKey, opts) => rawData.queryRawData(getDb(), categoryKey, opts),
  getRawDataRecord: (categoryKey, rowId) => rawData.getRawDataRecord(getDb(), categoryKey, rowId),
  importRawDataPayload: (payload) => rawData.importRawDataPayload(getDb(), payload),
  resetRawDataToSeed: (categoryKey) => rawData.resetRawDataToSeed(getDb(), categoryKey),
  getAppSetting: (key, fallback = '') => getSetting(getDb(), key, fallback),
  setAppSetting: (key, val) => setSetting(getDb(), key, val),
  getProductTestSummary: () => productTest.getProductTestSummary(getDb()),
  getAdAutomationSummary: () => adAutomation.getAdAutomationSummary(getDb())
};
