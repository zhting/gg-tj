'use strict';

const fs = require('fs');
const path = require('path');

const SEED_PATH = path.resolve(__dirname, 'seed', 'wnsys_5categories_10samples.json');

const SCOPE_ID_NAMES = {
  24: '逛逛海淘',
  28: '逛逛精選',
  29: '逛逛家居',
  30: '逛逛運動'
};

const CATEGORY_DEFS = [
  {
    key: 'orders',
    name: '原始订单',
    shortName: '原始订单',
    sortOrder: 0,
    sourceType: 'api',
    description: 'ERP 原始下单明细，含商品 SKU 拆单、审核状态、优惠立减、流量来源与收货信息'
  },
  {
    key: 'products',
    name: '商品',
    shortName: '商品',
    sortOrder: 1,
    sourceType: 'api',
    description: '蜗牛购后台原始商品列表，含 1688 货源链接、上架状态、品购分组、多商城投放与价格区间'
  },
  {
    key: 'monitor',
    name: '产品监测',
    shortName: '产品监测',
    sortOrder: 2,
    sourceType: 'api',
    description: '分商城 × 分终端（H5 / App）曝光、浏览、加购、下单与成交额环比（MoM）监测明细'
  },
  {
    key: 'ad_insights',
    name: '广告成效-商品成效',
    shortName: '广告成效-商品成效',
    sortOrder: 3,
    sourceType: 'api',
    description: 'Facebook 广告商品日维度花费、曝光、点击、CTR/CPC/CPM、ROAS 与站内监测 ROI 归因'
  },
  {
    key: 'cart',
    name: '购物车加购',
    shortName: '购物车加购',
    sortOrder: 4,
    sourceType: 'api',
    description: '用户加购单品与套餐组合明细、推广员归因、渠道来源、用户等级与转下单转化追踪'
  },
  {
    key: 'order_profit',
    name: '订单利润列表',
    shortName: '订单利润列表',
    sortOrder: 5,
    sourceType: 'excel',
    description: '订单全链路毛利核算表，覆盖订单金额、广告/采购/物流/仓储各项成本占比及单笔毛利润'
  }
];

const NAME_TO_KEY = {};
const KEY_TO_DEF = {};
for (const def of CATEGORY_DEFS) {
  NAME_TO_KEY[def.name] = def.key;
  KEY_TO_DEF[def.key] = def;
}

function nowIso() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function safeJsonParse(str, fallback) {
  try { return str ? JSON.parse(str) : fallback; } catch (e) { return fallback; }
}

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function normImgUrl(u) {
  const s = String(u || '').trim();
  if (!s) return '';
  if (s.startsWith('//')) return 'https:' + s;
  return s;
}

function normTimeStr(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  // e.g. 2026-12-31T09:57:58.000+0000 -> keep sortable UTC+8 display string
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(s)) {
    const fixed = s.replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
    const dt = new Date(fixed);
    if (!Number.isNaN(dt.getTime())) {
      const tw = new Date(dt.getTime() + 8 * 3600 * 1000);
      const pad = (n) => String(n).padStart(2, '0');
      return `${tw.getUTCFullYear()}-${pad(tw.getUTCMonth() + 1)}-${pad(tw.getUTCDate())} ${pad(tw.getUTCHours())}:${pad(tw.getUTCMinutes())}:${pad(tw.getUTCSeconds())}`;
    }
  }
  return s.replace(/\s*GMT[+-]\d{2}:\d{2}$/i, '').trim();
}

const BRACE_KV_KEYS = [
  'order_product_id', 'delivery_code', 'is_limit_product', 'product_id', 'cancelReason',
  'product_title', 'product_image_url', 'product_sku_id', 'product_sku_barcode', 'product_sku_name',
  'original_price', 'discount_price', 'coupon_price', 'quantity', 'order_product_status',
  'storehouse_inventory', 'pendding_delivery_inventory', 'strategy_combo_id', 'combo_cn_name',
  'i18n_sale_strategy_id', 'cn_name', 'shopping_type', 'combo_image_url', 'strategy_quantity',
  'attr_strategy_quantity', 'attr_combo_image_url', 'attr_combo_id', 'attr_combo_name',
  'attr_combo_sku_name', 'attr_value_id', 'repeatCount', 'i18n_order_strategy1_id', 'i18n_order_strategy2_id',
  'expressProxy', 'expressCompany', 'delivery_pack_time', 'agency_company', 'tracking_number',
  'tracker_status', 'last_update_time', 'problem_feedback'
];
const BRACE_KV_RE = new RegExp(`(?:^|,)(${BRACE_KV_KEYS.join('|')}):`, 'g');

function parseBraceKvList(rawStr) {
  const txt = String(rawStr || '').trim();
  if (!txt) return [];
  return txt.split(/\s*&,&\s*/).filter(Boolean).map((block) => {
    const s = block.trim().replace(/^\{/, '').replace(/\}$/, '');
    if (!s) return null;
    BRACE_KV_RE.lastIndex = 0;
    const matches = [];
    let m;
    while ((m = BRACE_KV_RE.exec(s)) !== null) {
      matches.push({ key: m[1], valStart: m.index + m[0].length, matchStart: m.index });
    }
    if (!matches.length) return null;
    const obj = {};
    for (let i = 0; i < matches.length; i++) {
      const cur = matches[i];
      const next = matches[i + 1];
      const rawVal = s.slice(cur.valStart, next ? next.matchStart : s.length).replace(/^,+|,+$/g, '').trim();
      if (cur.key === 'product_image_url' || cur.key === 'combo_image_url' || cur.key === 'attr_combo_image_url') {
        obj[cur.key] = normImgUrl(rawVal);
      } else {
        obj[cur.key] = rawVal;
      }
    }
    return obj;
  }).filter(Boolean);
}

function parseIpInfo(rawIp) {
  const parts = String(rawIp || '').split(/<br\s*\/?>/i).map((x) => x.trim()).filter(Boolean);
  return {
    ip: parts[0] || '',
    region: parts.slice(1).join(' ')
  };
}

function computeRecordMeta(categoryKey, rec, index) {
  const r = rec && typeof rec === 'object' ? rec : {};
  if (categoryKey === 'orders') {
    const skus = parseBraceKvList(r.sku_infos);
    const trackers = parseBraceKvList(r.tracker_infos).filter((t) => Object.values(t).some(Boolean));
    const ipObj = parseIpInfo(r.ip_info);
    const itemQty = skus.reduce((s, x) => s + Math.max(1, num(x.quantity, 1)), 0);
    const skuTitles = skus.map((x) => `${x.product_id || ''} ${x.product_title || ''} ${x.product_sku_name || ''} ${x.combo_cn_name || ''}`).join(' ');
    const createdAt = normTimeStr(r.created_at);
    const statusStr = r.status != null ? String(r.status) : '';
    const scopeStr = String(r.scope_name || '').trim();
    const tagStr = String(r.sources || '').trim() || '直接/未标记';
    const searchText = [
      r.order_code, r.order_id, scopeStr, r.affiliate, r.consignee, r.tel,
      r.city, r.district, r.no_pass_reson, r.storehouse_name, r.sources,
      r.userLevel, ipObj.ip, ipObj.region, skuTitles
    ].filter(Boolean).join(' ').toLowerCase();
    return {
      recordKey: String(r.order_code || r.order_id || index),
      searchText,
      statusVal: statusStr,
      scopeVal: scopeStr,
      tagVal: tagStr,
      timeVal: createdAt,
      amountVal: num(r.total_price, 0),
      metricVal: itemQty,
      computed: {
        createdAt,
        inTime: normTimeStr(r.in_time),
        ip: ipObj.ip,
        ipRegion: ipObj.region,
        skuCount: skus.length,
        itemQty,
        skus,
        trackers,
        reductionCount: Array.isArray(r.reductions) ? r.reductions.length : 0
      }
    };
  }

  if (categoryKey === 'products') {
    const ext = (r.productExt && typeof r.productExt === 'object') ? r.productExt : {};
    const createdAt = normTimeStr(r.createdAt);
    const scopes = String(r.scopeNames || '').split(',').map((s) => s.trim()).filter(Boolean);
    const statusStr = r.status != null ? String(r.status) : '';
    const searchText = [
      r.id, r.title, r.description, r.createdBy, r.scopeNames, r.supplier,
      r.supplierType, r.spGroupName, r.spGroupUser, ext.organize, ext.sourceProductId, ext.sourceUrl
    ].filter(Boolean).join(' ').toLowerCase();
    return {
      recordKey: String(r.id != null ? r.id : index),
      searchText,
      statusVal: statusStr,
      scopeVal: scopes.join(','),
      tagVal: String(r.spGroupName || '').trim(),
      timeVal: createdAt,
      amountVal: num(r.minPrice, 0),
      metricVal: num(r.maxPrice, 0),
      computed: {
        createdAt,
        imageUrl: normImgUrl(r.productImageUrl),
        scopes,
        organize: ext.organize || '',
        sourceProductId: ext.sourceProductId || '',
        sourceUrl: ext.sourceUrl || '',
        purchaseCurrency: ext.purchaseCurrency || '',
        isPrePurchased: Boolean(ext.isPrePurchased),
        isStockReserve: Boolean(ext.isStockReserve)
      }
    };
  }

  if (categoryKey === 'monitor') {
    const stats = Array.isArray(r.statistics) ? r.statistics : [];
    let totalShow = 0;
    let totalView = 0;
    let totalCart = 0;
    let totalSubmit = 0;
    let totalSubmitSingle = 0;
    let totalWishlist = 0;
    let totalAmount = 0;
    let totalIndep = 0;
    let totalViewMom = 0;
    let totalSubmitMom = 0;
    let totalAmountMom = 0;
    const scopeNames = [];
    for (const st of stats) {
      totalShow += num(st.SHOW, 0);
      totalView += num(st.VIEW, 0);
      totalCart += num(st.ADD_TO_CART, 0);
      totalSubmit += num(st.SUBMIT, 0);
      totalSubmitSingle += num(st.SUBMIT_SINGLE, 0);
      totalWishlist += num(st.ADD_TO_WISHLIST, 0);
      totalAmount += num(st.TOTAL_AMOUNT, 0);
      totalIndep += num(st.INDEPENDENT_COUNT, 0);
      totalViewMom += num(st.VIEW_MOM, 0);
      totalSubmitMom += num(st.SUBMIT_MOM, 0);
      totalAmountMom += num(st.TOTAL_AMOUNT_MOM, 0);
      if (st.scope_name && !scopeNames.includes(st.scope_name)) scopeNames.push(st.scope_name);
    }
    const effectiveView = totalView || num(r.VIEW, 0);
    const cartRate = effectiveView > 0 ? (totalCart * 100) / effectiveView : 0;
    const cvr = effectiveView > 0 ? (totalSubmit * 100) / effectiveView : 0;
    const viewDeltaPct = totalViewMom > 0 ? ((effectiveView - totalViewMom) * 100) / totalViewMom : null;
    const amountDeltaPct = totalAmountMom > 0 ? ((totalAmount - totalAmountMom) * 100) / totalAmountMom : null;
    const catPath = [r.category1_name, r.category2_name, r.category3_name].filter(Boolean);
    const cat1 = String(r.category1_name || r.category2_name || '未分类').trim();
    const updatedAt = normTimeStr(r.updated_at);
    const searchText = [
      r.product_id, r.product_title, catPath.join(' '), r.created_by, scopeNames.join(' '), r.supplier_url
    ].filter(Boolean).join(' ').toLowerCase();
    return {
      recordKey: String(r.product_id != null ? r.product_id : index),
      searchText,
      statusVal: r.status != null ? String(r.status) : '',
      scopeVal: scopeNames.join(','),
      tagVal: cat1,
      timeVal: updatedAt,
      amountVal: Number(totalAmount.toFixed(2)),
      metricVal: effectiveView,
      computed: {
        imageUrl: normImgUrl(r.product_image),
        catPath,
        cat1,
        updatedAt,
        createdAt: normTimeStr(r.created_at),
        upDownTime: normTimeStr(r.up_down_time),
        scopeNames,
        statCount: stats.length,
        totalShow,
        totalView: effectiveView,
        totalCart,
        totalSubmit,
        totalSubmitSingle,
        totalWishlist,
        totalAmount: Number(totalAmount.toFixed(2)),
        totalIndep,
        totalViewMom,
        totalSubmitMom,
        totalAmountMom: Number(totalAmountMom.toFixed(2)),
        cartRate: Number(cartRate.toFixed(2)),
        cvr: Number(cvr.toFixed(2)),
        viewDeltaPct: viewDeltaPct != null ? Number(viewDeltaPct.toFixed(1)) : null,
        amountDeltaPct: amountDeltaPct != null ? Number(amountDeltaPct.toFixed(1)) : null
      }
    };
  }

  if (categoryKey === 'ad_insights') {
    const catPath = [r.categoryName1, r.categoryName2, r.categoryName3].filter(Boolean);
    const cat1 = String(r.categoryName1 || '未分类').trim();
    const adTag = String(r.adTag || '未分级').trim();
    const searchText = [
      r.productId, r.productTitle, r.fbProductId, catPath.join(' '), r.createdBy, adTag
    ].filter(Boolean).join(' ').toLowerCase();
    return {
      recordKey: String(r.productId != null ? r.productId : index),
      searchText,
      statusVal: adTag,
      scopeVal: cat1,
      tagVal: String(r.createdBy || '').trim(),
      timeVal: normTimeStr(r.syncedAt),
      amountVal: num(r.totalSpend, 0),
      metricVal: num(r.monitorRoi, 0),
      computed: {
        imageUrl: normImgUrl(r.productImageUrl),
        catPath,
        cat1,
        adTag,
        syncedAt: normTimeStr(r.syncedAt)
      }
    };
  }

  if (categoryKey === 'cart') {
    const scopeName = SCOPE_ID_NAMES[Number(r.scopeId)] || (r.scopeId ? `商城 #${r.scopeId}` : '未知商城');
    const isCombo = Boolean(r.comboId || r.combo);
    const combo = r.combo && typeof r.combo === 'object' ? r.combo : null;
    const imgUrl = normImgUrl(r.productImageUrl || (combo && combo.imageUrl) || (combo && Array.isArray(combo.comboDetailList) && combo.comboDetailList[0] && combo.comboDetailList[0].imageUrl));
    const lineTotal = num(r.shoppingPrice, 0) * Math.max(1, num(r.quantity, 1));
    const createdAt = normTimeStr(r.createdAt);
    const sourceLabel = String(r.sources || '').trim() || '自然/未标记';
    const addr = r.userAddress && typeof r.userAddress === 'object' ? r.userAddress : {};
    const searchText = [
      r.id, r.productId, r.productTitle, r.productSkuName, r.productSkuBarcode,
      combo && combo.cnName, r.tel, r.sourceAffiliate, r.orderCode, scopeName,
      sourceLabel, r.userLevel, addr.consignee, addr.city
    ].filter(Boolean).join(' ').toLowerCase();
    return {
      recordKey: String(r.id != null ? r.id : index),
      searchText,
      statusVal: r.status != null ? String(r.status) : '0',
      scopeVal: scopeName,
      tagVal: sourceLabel,
      timeVal: createdAt,
      amountVal: lineTotal,
      metricVal: num(r.quantity, 1),
      computed: {
        createdAt,
        submitToOrderDate: normTimeStr(r.submitToOrderDate),
        imageUrl: imgUrl,
        scopeName,
        sourceLabel,
        isCombo,
        comboName: combo ? (combo.cnName || '') : '',
        comboTotalQty: combo ? num(combo.totalQuantity, 0) : 0,
        lineTotal
      }
    };
  }

  if (categoryKey === 'order_profit') {
    const orderNo = String(r['订单号'] || '').trim();
    const orderTime = String(r['下单时间'] || '').trim();
    const mall = String(r['商城'] || '').trim();
    const status = String(r['发货单状态'] || '').trim();
    const payMethod = String(r['支付方式'] || '').trim();
    const shipMethod = String(r['配送方式'] || '').trim();
    const orderAmt = num(r['订单金额(TWD)'], 0);
    const estAmt = num(r['预计签收金额(TWD)'], 0);
    const refundAmt = num(r['退款金额(TWD)'], 0);
    const adCostUsd = num(r['广告成本(USD)'], 0);
    const purchCostRmb = num(r['采购成本(RMB)'], 0);
    const purchShipRmb = num(r['采购运费成本(RMB)'], 0);
    const logCostRmb = num(r['物流成本(RMB)'], 0);
    const whCostRmb = num(r['仓储成本(RMB)'], 0);
    const refundFeeTwd = num(r['退款手续费(NT$)'], 0);
    const cardFeeTwd = num(r['信用卡手续费(NT$)'], 0);
    const profit = num(r['订单毛利润'], 0);
    const margin = num(r['订单毛利率'], 0);
    const profitSign = profit > 0 ? 'profit' : (profit < 0 ? 'loss' : 'zero');
    const searchText = [
      orderNo, mall, status, payMethod, shipMethod,
      r['收件人'], r['电话'], r['地址'], r['发货单号'], r['物流单号']
    ].filter(Boolean).join(' ').toLowerCase();
    return {
      recordKey: orderNo || String(index),
      searchText,
      statusVal: status,
      scopeVal: mall,
      tagVal: profitSign,
      timeVal: orderTime,
      amountVal: orderAmt,
      metricVal: profit,
      computed: {
        orderNo,
        orderTime,
        shipTime: String(r['发货时间'] || '').trim(),
        feeUploadTime: String(r['物流费用上传时间'] || '').trim(),
        mall,
        status,
        payMethod,
        shipMethod,
        orderAmt,
        estAmt,
        refundAmt,
        adCostUsd,
        purchCostRmb,
        purchShipRmb,
        logCostRmb,
        whCostRmb,
        refundFeeTwd,
        cardFeeTwd,
        profit,
        margin,
        profitSign
      }
    };
  }

  const fallbackText = Object.values(r)
    .filter((v) => v != null && typeof v !== 'object')
    .slice(0, 20)
    .join(' ')
    .toLowerCase();
  return {
    recordKey: String(r.id || r.order_code || index),
    searchText: fallbackText,
    statusVal: r.status != null ? String(r.status) : '',
    scopeVal: '',
    tagVal: '',
    timeVal: '',
    amountVal: 0,
    metricVal: 0,
    computed: {}
  };
}

function initRawDataSchema(d) {
  d.exec(`
    CREATE TABLE IF NOT EXISTS raw_data_datasets (
      category_key TEXT PRIMARY KEY,
      category_name TEXT NOT NULL,
      short_name TEXT DEFAULT '',
      description TEXT DEFAULT '',
      sort_order INTEGER DEFAULT 0,
      source_type TEXT DEFAULT 'api',
      page_url TEXT DEFAULT '',
      api_endpoint TEXT DEFAULT '',
      query_params_json TEXT DEFAULT '{}',
      total_elements INTEGER DEFAULT 0,
      sample_count INTEGER DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS raw_data_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_key TEXT NOT NULL,
      record_key TEXT DEFAULT '',
      record_index INTEGER DEFAULT 0,
      search_text TEXT DEFAULT '',
      status_val TEXT DEFAULT '',
      scope_val TEXT DEFAULT '',
      tag_val TEXT DEFAULT '',
      time_val TEXT DEFAULT '',
      amount_val REAL DEFAULT 0,
      metric_val REAL DEFAULT 0,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (category_key) REFERENCES raw_data_datasets(category_key) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_raw_records_cat_idx ON raw_data_records(category_key, record_index);
    CREATE INDEX IF NOT EXISTS idx_raw_records_cat_status ON raw_data_records(category_key, status_val);
    CREATE INDEX IF NOT EXISTS idx_raw_records_cat_scope ON raw_data_records(category_key, scope_val);
    CREATE INDEX IF NOT EXISTS idx_raw_records_cat_time ON raw_data_records(category_key, time_val DESC);
  `);
}

function resolveCategoryKey(nameOrKey) {
  const s = String(nameOrKey || '').trim();
  if (!s) return '';
  if (KEY_TO_DEF[s]) return s;
  if (NAME_TO_KEY[s]) return NAME_TO_KEY[s];
  // Fallback slug for custom categories
  return s.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5_-]+/g, '_').replace(/^_+|_+$/g, '') || 'custom';
}

function loadSeedArray() {
  if (!fs.existsSync(SEED_PATH)) return [];
  const raw = fs.readFileSync(SEED_PATH, 'utf8');
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : [];
}

function upsertCategoryBlock(d, block, opts = {}) {
  const mode = opts.mode === 'append' ? 'append' : 'replace';
  const rawName = String(block.category || block.categoryName || block.name || '').trim();
  const key = resolveCategoryKey(opts.categoryKey || block.categoryKey || rawName);
  if (!key) throw new Error('缺少数据分类标识');
  const def = KEY_TO_DEF[key] || {
    key,
    name: rawName || key,
    shortName: rawName || key,
    sortOrder: opts.sortOrder != null ? opts.sortOrder : 99,
    sourceType: block.api_endpoint ? 'api' : 'file',
    description: ''
  };
  const categoryName = rawName || def.name;
  const records = Array.isArray(block.records) ? block.records : [];
  const now = nowIso();
  const pageUrl = block.page_url != null ? String(block.page_url) : (block.pageUrl != null ? String(block.pageUrl) : '');
  const apiEndpoint = block.api_endpoint != null ? String(block.api_endpoint) : (block.apiEndpoint != null ? String(block.apiEndpoint) : '');
  const queryParamsObj = (block.query_params && typeof block.query_params === 'object')
    ? block.query_params
    : ((block.queryParams && typeof block.queryParams === 'object') ? block.queryParams : {});
  const sourceType = apiEndpoint ? 'api' : (def.sourceType || 'file');

  const existing = d.prepare('SELECT * FROM raw_data_datasets WHERE category_key = ?').get(key);
  let baseIndex = 0;
  if (mode === 'replace') {
    d.prepare('DELETE FROM raw_data_records WHERE category_key = ?').run(key);
  } else {
    const maxRow = d.prepare('SELECT COALESCE(MAX(record_index), -1) AS mx FROM raw_data_records WHERE category_key = ?').get(key);
    baseIndex = (maxRow ? Number(maxRow.mx) : -1) + 1;
  }

  const storedAfter = mode === 'replace' ? records.length : (baseIndex + records.length);
  const totalElements = block.total_elements != null
    ? Number(block.total_elements)
    : (block.totalElements != null ? Number(block.totalElements) : Math.max(storedAfter, existing ? Number(existing.total_elements) || 0 : 0));
  const sampleCount = block.sample_count != null
    ? Number(block.sample_count)
    : storedAfter;

  d.prepare(`
    INSERT INTO raw_data_datasets (
      category_key, category_name, short_name, description, sort_order, source_type,
      page_url, api_endpoint, query_params_json, total_elements, sample_count, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(category_key) DO UPDATE SET
      category_name = excluded.category_name,
      short_name = excluded.short_name,
      description = excluded.description,
      sort_order = excluded.sort_order,
      source_type = excluded.source_type,
      page_url = CASE WHEN excluded.page_url != '' THEN excluded.page_url ELSE raw_data_datasets.page_url END,
      api_endpoint = CASE WHEN excluded.api_endpoint != '' THEN excluded.api_endpoint ELSE raw_data_datasets.api_endpoint END,
      query_params_json = CASE WHEN excluded.query_params_json != '{}' THEN excluded.query_params_json ELSE raw_data_datasets.query_params_json END,
      total_elements = excluded.total_elements,
      sample_count = excluded.sample_count,
      updated_at = excluded.updated_at
  `).run(
    key,
    categoryName,
    def.shortName || categoryName,
    def.description || '',
    def.sortOrder,
    sourceType,
    pageUrl,
    apiEndpoint,
    JSON.stringify(queryParamsObj),
    totalElements,
    sampleCount,
    now
  );

  const ins = d.prepare(`
    INSERT INTO raw_data_records (
      category_key, record_key, record_index, search_text, status_val, scope_val,
      tag_val, time_val, amount_val, metric_val, payload_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    const idx = baseIndex + i;
    const meta = computeRecordMeta(key, rec, idx);
    ins.run(
      key,
      meta.recordKey,
      idx,
      meta.searchText,
      meta.statusVal,
      meta.scopeVal,
      meta.tagVal,
      meta.timeVal,
      meta.amountVal,
      meta.metricVal,
      JSON.stringify(rec),
      now
    );
  }

  return { categoryKey: key, categoryName, insertedCount: records.length, storedCount: storedAfter, totalElements };
}

function seedRawDataIfEmpty(d) {
  const existingKeys = new Set(
    d.prepare('SELECT category_key FROM raw_data_datasets').all().map((r) => r.category_key)
  );
  const seedArr = loadSeedArray();
  if (!seedArr.length) return { seeded: 0 };

  const missing = seedArr.filter((blk) => !existingKeys.has(resolveCategoryKey(blk.category)));
  if (!missing.length) return { seeded: 0 };

  let seeded = 0;
  d.exec('BEGIN');
  try {
    for (let i = 0; i < missing.length; i++) {
      upsertCategoryBlock(d, missing[i], { mode: 'replace', sortOrder: i });
      seeded++;
    }
    d.exec('COMMIT');
  } catch (err) {
    try { d.exec('ROLLBACK'); } catch (e) {}
    throw err;
  }
  return { seeded };
}

function resetRawDataToSeed(d, categoryKey) {
  const seedArr = loadSeedArray();
  if (!seedArr.length) throw new Error('种子文件不存在：server/seed/wnsys_5categories_10samples.json');
  const targets = categoryKey
    ? seedArr.filter((blk) => resolveCategoryKey(blk.category) === categoryKey)
    : seedArr;
  if (!targets.length) throw new Error(`种子文件中未找到分类：${categoryKey}`);

  const results = [];
  d.exec('BEGIN');
  try {
    for (let i = 0; i < targets.length; i++) {
      results.push(upsertCategoryBlock(d, targets[i], { mode: 'replace', sortOrder: i }));
    }
    d.exec('COMMIT');
  } catch (err) {
    try { d.exec('ROLLBACK'); } catch (e) {}
    throw err;
  }
  return { results, datasets: listRawDatasets(d) };
}

function importRawDataPayload(d, body) {
  const mode = body && body.mode === 'append' ? 'append' : 'replace';
  const results = [];

  d.exec('BEGIN');
  try {
    if (Array.isArray(body)) {
      for (let i = 0; i < body.length; i++) {
        results.push(upsertCategoryBlock(d, body[i], { mode, sortOrder: i }));
      }
    } else if (body && Array.isArray(body.datasets)) {
      for (let i = 0; i < body.datasets.length; i++) {
        results.push(upsertCategoryBlock(d, body.datasets[i], { mode, sortOrder: i }));
      }
    } else if (body && Array.isArray(body.records)) {
      results.push(upsertCategoryBlock(d, body, { categoryKey: body.categoryKey, mode }));
    } else {
      throw new Error('JSON 格式不支持：请上传与 wnsys_5categories_10samples.json 一致的分类数组，或包含 { categoryKey, records } 的对象');
    }
    d.exec('COMMIT');
  } catch (err) {
    try { d.exec('ROLLBACK'); } catch (e) {}
    throw err;
  }
  return { results, datasets: listRawDatasets(d) };
}

function listRawDatasets(d) {
  const rows = d.prepare(`
    SELECT ds.*,
           (SELECT COUNT(*) FROM raw_data_records rr WHERE rr.category_key = ds.category_key) AS stored_count
    FROM raw_data_datasets ds
    ORDER BY ds.sort_order ASC, ds.category_key ASC
  `).all();
  return rows.map((r) => ({
    categoryKey: r.category_key,
    categoryName: r.category_name,
    shortName: r.short_name || r.category_name,
    description: r.description || '',
    sortOrder: Number(r.sort_order) || 0,
    sourceType: r.source_type || 'api',
    pageUrl: r.page_url || '',
    apiEndpoint: r.api_endpoint || '',
    queryParams: safeJsonParse(r.query_params_json, {}),
    totalElements: Number(r.total_elements) || 0,
    sampleCount: Number(r.sample_count) || 0,
    storedCount: Number(r.stored_count) || 0,
    updatedAt: r.updated_at || ''
  }));
}

function incFacet(map, val) {
  const k = String(val == null ? '' : val).trim();
  if (!k) return;
  map[k] = (map[k] || 0) + 1;
}

function toFacetList(map) {
  return Object.entries(map)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-Hans-CN'))
    .map(([value, count]) => ({ value, count }));
}

function buildCategoryFacets(categoryKey, hydratedAll) {
  const f = {};
  if (categoryKey === 'orders') {
    const statuses = {}, scopes = {}, sources = {}, levels = {};
    for (const item of hydratedAll) {
      incFacet(statuses, item.raw.status != null ? String(item.raw.status) : '');
      incFacet(scopes, item.raw.scope_name);
      incFacet(sources, item.raw.sources || '直接/未标记');
      incFacet(levels, item.raw.userLevel);
    }
    f.statuses = toFacetList(statuses);
    f.scopes = toFacetList(scopes);
    f.sources = toFacetList(sources);
    f.levels = toFacetList(levels);
  } else if (categoryKey === 'products') {
    const statuses = {}, scopes = {}, groups = {}, supplierTypes = {};
    for (const item of hydratedAll) {
      incFacet(statuses, item.raw.status != null ? String(item.raw.status) : '');
      for (const sc of (item._computed.scopes || [])) incFacet(scopes, sc);
      incFacet(groups, item.raw.spGroupName || '未分配分组');
      incFacet(supplierTypes, item.raw.supplierType || '未填货源');
    }
    f.statuses = toFacetList(statuses);
    f.scopes = toFacetList(scopes);
    f.groups = toFacetList(groups);
    f.supplierTypes = toFacetList(supplierTypes);
  } else if (categoryKey === 'monitor') {
    const cat1s = {}, scopes = {}, statuses = {};
    for (const item of hydratedAll) {
      incFacet(cat1s, item._computed.cat1);
      incFacet(statuses, item.raw.status != null ? String(item.raw.status) : '');
      for (const sc of (item._computed.scopeNames || [])) incFacet(scopes, sc);
    }
    f.cat1s = toFacetList(cat1s);
    f.scopes = toFacetList(scopes);
    f.statuses = toFacetList(statuses);
  } else if (categoryKey === 'ad_insights') {
    const adTags = {}, cat1s = {};
    for (const item of hydratedAll) {
      incFacet(adTags, item._computed.adTag);
      incFacet(cat1s, item._computed.cat1);
    }
    f.adTags = toFacetList(adTags);
    f.cat1s = toFacetList(cat1s);
  } else if (categoryKey === 'cart') {
    const statuses = {}, scopes = {}, sources = {}, itemTypes = {};
    for (const item of hydratedAll) {
      incFacet(statuses, item.raw.status != null ? String(item.raw.status) : '0');
      incFacet(scopes, item._computed.scopeName);
      incFacet(sources, item._computed.sourceLabel);
      incFacet(itemTypes, item._computed.isCombo ? 'combo' : 'single');
    }
    f.statuses = toFacetList(statuses);
    f.scopes = toFacetList(scopes);
    f.sources = toFacetList(sources);
    f.itemTypes = toFacetList(itemTypes);
  } else if (categoryKey === 'order_profit') {
    const malls = {}, statuses = {}, payMethods = {}, shipMethods = {}, profitSigns = {};
    for (const item of hydratedAll) {
      const c = item._computed;
      incFacet(malls, c.mall);
      incFacet(statuses, c.status);
      incFacet(payMethods, c.payMethod);
      incFacet(shipMethods, c.shipMethod);
      incFacet(profitSigns, c.profitSign);
    }
    f.malls = toFacetList(malls);
    f.statuses = toFacetList(statuses);
    f.payMethods = toFacetList(payMethods);
    f.shipMethods = toFacetList(shipMethods);
    f.profitSigns = toFacetList(profitSigns);
  }
  return f;
}

function matchesFilter(categoryKey, item, opts) {
  const kw = String(opts.kw || '').trim().toLowerCase();
  if (kw) {
    const terms = kw.split(/\s+/).filter(Boolean);
    for (const t of terms) {
      if (!item._searchText.includes(t)) return false;
    }
  }
  const r = item.raw;
  const c = item._computed;

  if (categoryKey === 'orders') {
    if (opts.status && opts.status !== 'all' && String(r.status) !== String(opts.status)) return false;
    if (opts.scope && opts.scope !== 'all' && String(r.scope_name || '') !== opts.scope) return false;
    if (opts.source && opts.source !== 'all' && String(r.sources || '直接/未标记') !== opts.source) return false;
    if (opts.userLevel && opts.userLevel !== 'all' && String(r.userLevel || '') !== opts.userLevel) return false;
    return true;
  }
  if (categoryKey === 'products') {
    if (opts.status && opts.status !== 'all' && String(r.status) !== String(opts.status)) return false;
    if (opts.scope && opts.scope !== 'all' && !(c.scopes || []).includes(opts.scope)) return false;
    if (opts.group && opts.group !== 'all' && String(r.spGroupName || '未分配分组') !== opts.group) return false;
    if (opts.supplierType && opts.supplierType !== 'all' && String(r.supplierType || '未填货源') !== opts.supplierType) return false;
    return true;
  }
  if (categoryKey === 'monitor') {
    if (opts.cat1 && opts.cat1 !== 'all' && c.cat1 !== opts.cat1) return false;
    if (opts.scope && opts.scope !== 'all' && !(c.scopeNames || []).includes(opts.scope)) return false;
    if (opts.status && opts.status !== 'all' && String(r.status) !== String(opts.status)) return false;
    return true;
  }
  if (categoryKey === 'ad_insights') {
    if (opts.adTag && opts.adTag !== 'all' && c.adTag !== opts.adTag) return false;
    if (opts.cat1 && opts.cat1 !== 'all' && c.cat1 !== opts.cat1) return false;
    return true;
  }
  if (categoryKey === 'cart') {
    if (opts.status && opts.status !== 'all' && String(r.status) !== String(opts.status)) return false;
    if (opts.scope && opts.scope !== 'all' && c.scopeName !== opts.scope) return false;
    if (opts.source && opts.source !== 'all' && c.sourceLabel !== opts.source) return false;
    if (opts.itemType && opts.itemType !== 'all') {
      if (opts.itemType === 'combo' && !c.isCombo) return false;
      if (opts.itemType === 'single' && c.isCombo) return false;
    }
    return true;
  }
  if (categoryKey === 'order_profit') {
    if (opts.scope && opts.scope !== 'all' && c.mall !== opts.scope) return false;
    if (opts.status && opts.status !== 'all' && c.status !== opts.status) return false;
    if (opts.pay && opts.pay !== 'all' && c.payMethod !== opts.pay) return false;
    if (opts.ship && opts.ship !== 'all' && c.shipMethod !== opts.ship) return false;
    if (opts.profitSign && opts.profitSign !== 'all' && c.profitSign !== opts.profitSign) return false;
    return true;
  }
  return true;
}

function sortItems(categoryKey, list, sortKey) {
  const s = String(sortKey || 'default');
  if (s === 'default') return list;
  const arr = list.slice();
  arr.sort((a, b) => {
    const ra = a.raw, rb = b.raw;
    const ca = a._computed, cb = b._computed;
    if (categoryKey === 'orders') {
      if (s === 'amount_desc') return num(rb.total_price) - num(ra.total_price);
      if (s === 'amount_asc') return num(ra.total_price) - num(rb.total_price);
      if (s === 'qty_desc') return num(cb.itemQty) - num(ca.itemQty);
      if (s === 'time_asc') return String(ca.createdAt).localeCompare(String(cb.createdAt));
      if (s === 'time_desc') return String(cb.createdAt).localeCompare(String(ca.createdAt));
    } else if (categoryKey === 'products') {
      if (s === 'id_desc') return num(rb.id) - num(ra.id);
      if (s === 'id_asc') return num(ra.id) - num(rb.id);
      if (s === 'price_desc') return num(rb.minPrice, -1) - num(ra.minPrice, -1);
      if (s === 'price_asc') return num(ra.minPrice, 9999999) - num(rb.minPrice, 9999999);
    } else if (categoryKey === 'monitor') {
      if (s === 'view_desc') return num(cb.totalView) - num(ca.totalView);
      if (s === 'amount_desc') return num(cb.totalAmount) - num(ca.totalAmount);
      if (s === 'submit_desc') return num(cb.totalSubmit) - num(ca.totalSubmit);
      if (s === 'cart_desc') return num(cb.totalCart) - num(ca.totalCart);
      if (s === 'cvr_desc') return num(cb.cvr) - num(ca.cvr);
    } else if (categoryKey === 'ad_insights') {
      if (s === 'spend_desc') return num(rb.totalSpend) - num(ra.totalSpend);
      if (s === 'roas_desc') return num(rb.roas) - num(ra.roas);
      if (s === 'roi_desc') return num(rb.monitorRoi) - num(ra.monitorRoi);
      if (s === 'orders_desc') return num(rb.monitorOrderCount) - num(ra.monitorOrderCount);
      if (s === 'ctr_desc') return num(rb.avgCtr) - num(ra.avgCtr);
      if (s === 'clicks_desc') return num(rb.totalClicks) - num(ra.totalClicks);
    } else if (categoryKey === 'cart') {
      if (s === 'price_desc') return num(cb.lineTotal) - num(ca.lineTotal);
      if (s === 'qty_desc') return num(rb.quantity) - num(ra.quantity);
      if (s === 'time_asc') return String(ca.createdAt).localeCompare(String(cb.createdAt));
      if (s === 'time_desc') return String(cb.createdAt).localeCompare(String(ca.createdAt));
    } else if (categoryKey === 'order_profit') {
      if (s === 'time_desc') return String(cb.orderTime).localeCompare(String(ca.orderTime));
      if (s === 'time_asc') return String(ca.orderTime).localeCompare(String(cb.orderTime));
      if (s === 'amount_desc') return num(cb.orderAmt) - num(ca.orderAmt);
      if (s === 'amount_asc') return num(ca.orderAmt) - num(cb.orderAmt);
      if (s === 'profit_desc') return num(cb.profit) - num(ca.profit);
      if (s === 'profit_asc') return num(ca.profit) - num(cb.profit);
      if (s === 'margin_desc') return num(cb.margin) - num(ca.margin);
      if (s === 'margin_asc') return num(ca.margin) - num(cb.margin);
      if (s === 'ad_desc') return num(cb.adCostUsd) - num(ca.adCostUsd);
      if (s === 'purch_desc') return num(cb.purchCostRmb) - num(ca.purchCostRmb);
      if (s === 'ship_desc') return num(cb.logCostRmb) - num(ca.logCostRmb);
    }
    return a._index - b._index;
  });
  return arr;
}

function buildCategorySummary(categoryKey, filtered, totalInDataset) {
  const n = filtered.length;
  const base = { filteredCount: n, totalInDataset };

  if (categoryKey === 'orders') {
    let totalGmv = 0, totalFreight = 0, totalQty = 0, abnormalCount = 0, passedCount = 0, regularCount = 0;
    for (const it of filtered) {
      totalGmv += num(it.raw.total_price, 0);
      totalFreight += num(it.raw.freight, 0);
      totalQty += num(it._computed.itemQty, 0);
      if (Number(it.raw.status) === 5 || it.raw.no_pass_reson) abnormalCount++;
      else passedCount++;
      if (Number(it.raw.regularUserMark) === 1) regularCount++;
    }
    return Object.assign(base, {
      totalGmv: Math.round(totalGmv),
      avgOrderPrice: n ? Math.round(totalGmv / n) : 0,
      totalFreight: Math.round(totalFreight),
      totalQty,
      abnormalCount,
      passedCount,
      regularCount
    });
  }

  if (categoryKey === 'products') {
    let onShelf = 0, pending = 0, creating = 0, offShelf = 0, pricedCnt = 0, priceSum = 0, withSupplier = 0;
    for (const it of filtered) {
      const st = Number(it.raw.status);
      if (st === 10) onShelf++;
      else if (st === 1) pending++;
      else if (st === 0) creating++;
      else offShelf++;
      if (num(it.raw.minPrice, 0) > 0) {
        pricedCnt++;
        priceSum += num(it.raw.minPrice, 0);
      }
      if (it.raw.supplier) withSupplier++;
    }
    return Object.assign(base, {
      onShelf, pending, creating, offShelf,
      avgMinPrice: pricedCnt ? Math.round(priceSum / pricedCnt) : 0,
      withSupplier
    });
  }

  if (categoryKey === 'monitor') {
    let totalShow = 0, totalView = 0, totalCart = 0, totalSubmit = 0, totalAmount = 0, totalAmountMom = 0;
    for (const it of filtered) {
      const c = it._computed;
      totalShow += c.totalShow;
      totalView += c.totalView;
      totalCart += c.totalCart;
      totalSubmit += c.totalSubmit;
      totalAmount += c.totalAmount;
      totalAmountMom += c.totalAmountMom;
    }
    return Object.assign(base, {
      totalShow,
      totalView,
      totalCart,
      totalSubmit,
      totalAmount: Number(totalAmount.toFixed(2)),
      totalAmountMom: Number(totalAmountMom.toFixed(2)),
      avgCartRate: totalView > 0 ? Number(((totalCart * 100) / totalView).toFixed(2)) : 0,
      avgCvr: totalView > 0 ? Number(((totalSubmit * 100) / totalView).toFixed(2)) : 0
    });
  }

  if (categoryKey === 'ad_insights') {
    let totalSpend = 0, totalImpressions = 0, totalClicks = 0, totalPurchaseCount = 0;
    let totalPurchaseValue = 0, totalMonitorOrders = 0, totalMonitorValueTwd = 0, totalMonitorValueUsd = 0;
    for (const it of filtered) {
      const r = it.raw;
      totalSpend += num(r.totalSpend, 0);
      totalImpressions += num(r.totalImpressions, 0);
      totalClicks += num(r.totalClicks, 0);
      totalPurchaseCount += num(r.totalPurchaseCount, 0);
      totalPurchaseValue += num(r.totalPurchaseValue, 0);
      totalMonitorOrders += num(r.monitorOrderCount, 0);
      totalMonitorValueTwd += num(r.monitorOrderValue, 0);
      totalMonitorValueUsd += num(r.monitorOrderValueUsd, 0);
    }
    return Object.assign(base, {
      totalSpend: Number(totalSpend.toFixed(2)),
      totalImpressions,
      totalClicks,
      avgCtr: totalImpressions > 0 ? Number(((totalClicks * 100) / totalImpressions).toFixed(2)) : 0,
      avgCpc: totalClicks > 0 ? Number((totalSpend / totalClicks).toFixed(2)) : 0,
      totalPurchaseCount,
      totalPurchaseValue: Number(totalPurchaseValue.toFixed(2)),
      blendedRoas: totalSpend > 0 ? Number((totalPurchaseValue / totalSpend).toFixed(2)) : 0,
      totalMonitorOrders,
      totalMonitorValueTwd: Number(totalMonitorValueTwd.toFixed(2)),
      totalMonitorValueUsd: Number(totalMonitorValueUsd.toFixed(2)),
      blendedMonitorRoi: totalSpend > 0 ? Number((totalMonitorValueUsd / totalSpend).toFixed(2)) : 0
    });
  }

  if (categoryKey === 'cart') {
    let totalLineAmt = 0, totalQty = 0, convertedCount = 0, comboCount = 0, regularCount = 0;
    for (const it of filtered) {
      totalLineAmt += num(it._computed.lineTotal, 0);
      totalQty += num(it.raw.quantity, 1);
      if (Number(it.raw.status) === 1 || it.raw.orderCode) convertedCount++;
      if (it._computed.isCombo) comboCount++;
      if (Number(it.raw.regularUserMark) === 1) regularCount++;
    }
    return Object.assign(base, {
      totalLineAmt: Math.round(totalLineAmt),
      totalQty,
      convertedCount,
      convertRate: n ? Number(((convertedCount * 100) / n).toFixed(1)) : 0,
      comboCount,
      regularCount
    });
  }

  if (categoryKey === 'order_profit') {
    let sumOrderAmt = 0, sumEstAmt = 0, sumRefundAmt = 0;
    let sumAdUsd = 0, sumPurchRmb = 0, sumPurchShipRmb = 0, sumLogRmb = 0, sumWhRmb = 0;
    let sumProfit = 0, signedCount = 0, rejectedCount = 0, profitPosCount = 0, profitNegCount = 0;
    let signedMarginSum = 0;
    let minDate = '', maxDate = '';
    for (const it of filtered) {
      const c = it._computed;
      sumOrderAmt += c.orderAmt;
      sumEstAmt += c.estAmt;
      sumRefundAmt += c.refundAmt;
      sumAdUsd += c.adCostUsd;
      sumPurchRmb += c.purchCostRmb;
      sumPurchShipRmb += c.purchShipRmb;
      sumLogRmb += c.logCostRmb;
      sumWhRmb += c.whCostRmb;
      sumProfit += c.profit;
      if (c.status === '已签收') {
        signedCount++;
        signedMarginSum += c.margin;
      } else if (c.status === '已拒收') {
        rejectedCount++;
      }
      if (c.profit > 0) profitPosCount++;
      else if (c.profit < 0) profitNegCount++;
      if (c.orderTime) {
        if (!minDate || c.orderTime < minDate) minDate = c.orderTime;
        if (!maxDate || c.orderTime > maxDate) maxDate = c.orderTime;
      }
    }
    return Object.assign(base, {
      sumOrderAmt: Math.round(sumOrderAmt),
      sumEstAmt: Math.round(sumEstAmt),
      sumRefundAmt: Math.round(sumRefundAmt),
      sumAdUsd: Number(sumAdUsd.toFixed(2)),
      sumPurchRmb: Number(sumPurchRmb.toFixed(2)),
      sumPurchShipRmb: Number(sumPurchShipRmb.toFixed(2)),
      sumLogRmb: Number(sumLogRmb.toFixed(2)),
      sumWhRmb: Number(sumWhRmb.toFixed(2)),
      sumProfit: Number(sumProfit.toFixed(2)),
      avgProfitPerOrder: n ? Number((sumProfit / n).toFixed(2)) : 0,
      signedCount,
      rejectedCount,
      signRate: n ? Number(((signedCount * 100) / n).toFixed(1)) : 0,
      profitPosCount,
      profitNegCount,
      profitRatePct: n ? Number(((profitPosCount * 100) / n).toFixed(1)) : 0,
      avgSignedMargin: signedCount ? Number((signedMarginSum / signedCount).toFixed(2)) : 0,
      dateRange: minDate && maxDate ? `${minDate.slice(0, 10)} ~ ${maxDate.slice(0, 10)}` : ''
    });
  }

  return base;
}

function queryRawData(d, categoryKey, opts = {}) {
  const dsRow = d.prepare('SELECT * FROM raw_data_datasets WHERE category_key = ?').get(categoryKey);
  if (!dsRow) {
    const err = new Error(`未找到原始数据分类：${categoryKey}`);
    err.status = 404;
    throw err;
  }

  const rows = d.prepare(`
    SELECT id, record_key, record_index, search_text, payload_json
    FROM raw_data_records
    WHERE category_key = ?
    ORDER BY record_index ASC, id ASC
  `).all(categoryKey);

  const hydratedAll = rows.map((row) => {
    const raw = safeJsonParse(row.payload_json, {});
    const meta = computeRecordMeta(categoryKey, raw, row.record_index);
    return {
      _rowId: row.id,
      _index: row.record_index,
      _recordKey: row.record_key || meta.recordKey,
      _searchText: row.search_text || meta.searchText,
      _computed: meta.computed,
      raw
    };
  });

  const facets = buildCategoryFacets(categoryKey, hydratedAll);
  const filtered = hydratedAll.filter((item) => matchesFilter(categoryKey, item, opts));
  const sorted = sortItems(categoryKey, filtered, opts.sort || 'default');
  const summary = buildCategorySummary(categoryKey, sorted, hydratedAll.length);

  const exportAll = opts.exportAll === '1' || opts.exportAll === true;
  const pageSize = exportAll
    ? Math.min(5000, Math.max(1, sorted.length || 1))
    : Math.max(1, Math.min(200, Math.floor(Number(opts.pageSize) || 20)));
  const total = sorted.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = exportAll ? 1 : Math.max(1, Math.min(totalPages, Math.floor(Number(opts.page) || 1)));
  const offset = (page - 1) * pageSize;

  const items = sorted.slice(offset, offset + pageSize).map((item) => ({
    _rowId: item._rowId,
    _index: item._index,
    _recordKey: item._recordKey,
    _computed: item._computed,
    raw: item.raw
  }));

  return {
    dataset: {
      categoryKey: dsRow.category_key,
      categoryName: dsRow.category_name,
      shortName: dsRow.short_name || dsRow.category_name,
      description: dsRow.description || '',
      sortOrder: Number(dsRow.sort_order) || 0,
      sourceType: dsRow.source_type || 'api',
      pageUrl: dsRow.page_url || '',
      apiEndpoint: dsRow.api_endpoint || '',
      queryParams: safeJsonParse(dsRow.query_params_json, {}),
      totalElements: Number(dsRow.total_elements) || 0,
      sampleCount: Number(dsRow.sample_count) || 0,
      storedCount: hydratedAll.length,
      updatedAt: dsRow.updated_at || ''
    },
    facets,
    summary,
    items,
    total,
    page,
    pageSize,
    totalPages
  };
}

function getRawDataRecord(d, categoryKey, rowId) {
  const row = d.prepare(`
    SELECT id, category_key, record_key, record_index, payload_json, created_at
    FROM raw_data_records
    WHERE category_key = ? AND id = ?
  `).get(categoryKey, Number(rowId));
  if (!row) return null;
  const raw = safeJsonParse(row.payload_json, {});
  const meta = computeRecordMeta(categoryKey, raw, row.record_index);
  return {
    _rowId: row.id,
    _index: row.record_index,
    _recordKey: row.record_key || meta.recordKey,
    _computed: meta.computed,
    createdAt: row.created_at,
    raw
  };
}

module.exports = {
  SEED_PATH,
  CATEGORY_DEFS,
  SCOPE_ID_NAMES,
  initRawDataSchema,
  seedRawDataIfEmpty,
  listRawDatasets,
  queryRawData,
  getRawDataRecord,
  importRawDataPayload,
  resetRawDataToSeed,
  parseBraceKvList
};
