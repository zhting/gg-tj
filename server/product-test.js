'use strict';

const crypto = require('crypto');

const STRATEGY_DEFS = {
  balanced: { label: '综合潜力优选', desc: '兼顾毛利空间、库存健康度、应季适配与未测新品优先' },
  new_arrival: { label: '新品首发测款', desc: '优先筛选最新入库、尚未测款且库存完整的商品' },
  high_margin: { label: '高毛利爆品测款', desc: '优先筛选毛利率与溢价空间更高、抗投流成本能力强的商品' },
  seasonal: { label: '应季风口测款', desc: '贴合当前季节与高频刚需品类，抢占季节流量窗口' },
  clearance: { label: '高库存动销测款', desc: '优先筛选库存深度高、急需测款起量加速周转的商品' }
};

const BUDGET_PROFILE_MULT = {
  conservative: { label: '保守稳健', budgetMult: 0.75, daysOffset: -1 },
  balanced: { label: '标准均衡', budgetMult: 1.0, daysOffset: 0 },
  aggressive: { label: '积极冲量', budgetMult: 1.35, daysOffset: 1 }
};

const CHANNEL_LABELS = {
  meta_fb: 'Facebook 广告',
  meta_ig: 'Instagram 广告',
  tiktok: 'TikTok 短视频',
  google_pmax: 'Google PMax',
  line_lap: 'LINE LAP'
};

const BID_STRATEGY_LABELS = {
  lowest_cost: '最低单次成效 (Lowest Cost)',
  cost_cap: '成本上限 (Cost Cap)',
  roas_goal: '目标 ROAS 出价'
};

const CREATIVE_TYPES = {
  image_ad: '图文单图',
  carousel: '轮播多图',
  short_video: '短视频脚本',
  ugc_review: 'UGC 种草'
};

const ITEM_STATUSES = new Set(['pending', 'testing', 'passed', 'paused', 'eliminated']);
const SET_STATUSES = new Set(['draft', 'testing', 'completed', 'archived']);
const CREATIVE_STATUSES = new Set(['draft', 'approved', 'testing', 'winner', 'rejected']);
const CURRENCIES = new Set(['TWD', 'USD', 'CNY']);

function nowIso() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function safeJsonParse(str, fallback) {
  try { return str ? JSON.parse(str) : fallback; } catch (e) { return fallback; }
}

function clampNum(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function roundStep(v, step) {
  const s = step || 50;
  return Math.max(s, Math.round(Number(v || 0) / s) * s);
}

function genId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
}

function initProductTestSchema(d) {
  d.exec(`
    CREATE TABLE IF NOT EXISTS product_test_sets (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'ai',
      strategy TEXT DEFAULT 'balanced',
      budget_profile TEXT DEFAULT 'balanced',
      status TEXT NOT NULL DEFAULT 'draft',
      ai_mode TEXT DEFAULT '',
      ai_summary TEXT DEFAULT '',
      note TEXT DEFAULT '',
      created_by TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS product_test_items (
      id TEXT PRIMARY KEY,
      set_id TEXT NOT NULL,
      product_id INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      selection_source TEXT NOT NULL DEFAULT 'ai',
      priority_score INTEGER DEFAULT 75,
      selection_reason TEXT DEFAULT '',
      test_budget REAL NOT NULL DEFAULT 1500,
      daily_budget REAL NOT NULL DEFAULT 300,
      test_days INTEGER NOT NULL DEFAULT 5,
      budget_currency TEXT NOT NULL DEFAULT 'TWD',
      channel TEXT NOT NULL DEFAULT 'meta_fb',
      bid_strategy TEXT NOT NULL DEFAULT 'lowest_cost',
      target_audience TEXT DEFAULT '',
      target_cpa REAL DEFAULT 0,
      target_roas REAL DEFAULT 2.5,
      target_ctr REAL DEFAULT 1.8,
      stop_loss_spend REAL DEFAULT 600,
      scale_rule TEXT DEFAULT '',
      creative_count_plan INTEGER DEFAULT 3,
      smart_defaults_json TEXT DEFAULT '{}',
      is_customized INTEGER DEFAULT 0,
      note TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(set_id, product_id),
      FOREIGN KEY (set_id) REFERENCES product_test_sets(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS product_test_creatives (
      id TEXT PRIMARY KEY,
      product_id INTEGER NOT NULL,
      test_item_id TEXT DEFAULT '',
      code TEXT NOT NULL,
      title TEXT NOT NULL,
      creative_type TEXT NOT NULL DEFAULT 'image_ad',
      angle TEXT DEFAULT '',
      hook TEXT DEFAULT '',
      primary_copy TEXT DEFAULT '',
      headline TEXT DEFAULT '',
      cta TEXT DEFAULT '立即選購',
      visual_direction TEXT DEFAULT '',
      image_prompt TEXT DEFAULT '',
      image_url TEXT DEFAULT '',
      target_channel TEXT DEFAULT 'meta_fb',
      status TEXT NOT NULL DEFAULT 'draft',
      source TEXT NOT NULL DEFAULT 'ai',
      ai_mode TEXT DEFAULT '',
      ai_model TEXT DEFAULT '',
      score INTEGER DEFAULT 80,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_pt_sets_updated ON product_test_sets(updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_pt_items_set ON product_test_items(set_id, priority_score DESC);
    CREATE INDEX IF NOT EXISTS idx_pt_items_pid ON product_test_items(product_id);
    CREATE INDEX IF NOT EXISTS idx_pt_items_status ON product_test_items(status);
    CREATE INDEX IF NOT EXISTS idx_pt_creatives_pid ON product_test_creatives(product_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_pt_creatives_status ON product_test_creatives(status);
  `);
}

function nextSetCode(d) {
  const rows = d.prepare('SELECT code FROM product_test_sets').all();
  let maxN = 1000;
  for (const r of rows) {
    const m = String(r.code || '').match(/PT-(\d+)/);
    if (m) maxN = Math.max(maxN, Number(m[1]));
  }
  return `PT-${maxN + 1}`;
}

function nextCreativeCode(d) {
  const rows = d.prepare('SELECT code FROM product_test_creatives').all();
  let maxN = 1000;
  for (const r of rows) {
    const m = String(r.code || '').match(/CR-(\d+)/);
    if (m) maxN = Math.max(maxN, Number(m[1]));
  }
  return `CR-${maxN + 1}`;
}

function currentSeasonKey() {
  const m = new Date().getMonth() + 1;
  if (m >= 3 && m <= 5) return 'spring';
  if (m >= 6 && m <= 8) return 'summer';
  if (m >= 9 && m <= 11) return 'autumn';
  return 'winter';
}

function resolveProductMetrics(p) {
  const skus = Array.isArray(p && p.productSkus) ? p.productSkus : [];
  const skuPrices = skus
    .map((s) => Number(s.depletionPrice) || Number(s.appPrice) || Number(s.price) || 0)
    .filter((v) => v > 0);
  const sellPrice = Math.round(
    (skuPrices.length ? Math.min(...skuPrices) : 0)
    || Number(p && p.minPrice)
    || Number(p && p.maxPrice)
    || Number(p && p.originalPrice)
    || 590
  );
  const listPrice = Math.round(
    Number(p && p.originalPrice)
    || Number(p && p.maxPrice)
    || sellPrice
  );
  const cnyCost = Number(p && p.purchasePriceCny) || 0;
  const rawCostTwd = Number(p && p.costTwd) || (cnyCost > 0 ? Math.round(cnyCost * 4.4) : 0);
  const estCost = rawCostTwd > 0 && rawCostTwd < sellPrice * 0.92
    ? Math.round(rawCostTwd)
    : Math.round(sellPrice * 0.42);
  const grossMargin = sellPrice > 0 ? Math.max(0.15, Math.min(0.85, (sellPrice - estCost) / sellPrice)) : 0.55;

  const stockFromSkus = skus.reduce((acc, s) => acc + Math.max(0, Number(s && s.inventory) || 0), 0);
  const totalStock = Math.max(Number(p && p.totalStock) || 0, stockFromSkus);
  const inStockSkuCount = skus.filter((s) => Number(s && s.inventory) > 0).length;
  const catPath = Array.isArray(p && p.catPath) && p.catPath.length
    ? p.catPath
    : [p && p.catL1, p && p.catL2, p && p.catL3].filter(Boolean);
  const catText = catPath.join(' / ') || String((p && p.organize) || '通用商品');

  const rawGender = p && p.gender;
  let genderLabel = '女装/通用';
  if (rawGender === 2 || rawGender === '2' || rawGender === 'female' || rawGender === '女' || /女/.test(catText + ' ' + ((p && p.title) || ''))) {
    genderLabel = '女性';
  } else if (rawGender === 1 || rawGender === '1' || rawGender === 'male' || rawGender === '男') {
    genderLabel = '男性';
  }

  const season = String((p && p.season) || 'all_season');
  const styleTags = Array.isArray(p && p.styleTags) ? p.styleTags.filter(Boolean) : [];
  const mainImage = String(
    (p && p.productImageUrl)
    || (skus.find((s) => s && s.productImageUrl && Number(s.inventory) > 0) || {}).productImageUrl
    || (skus.find((s) => s && s.productImageUrl) || {}).productImageUrl
    || (Array.isArray(p && p.carouselImages) && p.carouselImages[0])
    || ''
  ).trim();

  return {
    sellPrice,
    listPrice,
    estCost,
    grossMargin,
    grossMarginPct: Math.round(grossMargin * 100),
    totalStock,
    skuCount: skus.length,
    inStockSkuCount,
    catPath,
    catText,
    genderLabel,
    season,
    styleTags,
    mainImage
  };
}

function computeSmartTestConfig(product, opts = {}) {
  const m = resolveProductMetrics(product);
  const strategy = STRATEGY_DEFS[opts.strategy] ? opts.strategy : 'balanced';
  const profileKey = BUDGET_PROFILE_MULT[opts.budgetProfile] ? opts.budgetProfile : 'balanced';
  const profile = BUDGET_PROFILE_MULT[profileKey];

  // 1. Test duration (days) driven by price tier & inventory depth
  let baseDays = 5;
  if (m.sellPrice < 450) baseDays = 4;
  else if (m.sellPrice >= 1300) baseDays = 7;
  else if (m.sellPrice >= 850) baseDays = 6;
  if (strategy === 'clearance' || (m.totalStock > 0 && m.totalStock < 25)) {
    baseDays = Math.min(baseDays, 3);
  }
  const testDays = clampNum(baseDays + profile.daysOffset, 2, 14, 5);

  // 2. Break-even CPA & target ROAS from real margin
  const targetCpa = Math.max(80, roundStep(m.sellPrice * Math.max(0.2, m.grossMargin * 0.56), 10));
  const targetRoas = Number(clampNum((1 / Math.max(0.2, m.grossMargin)) * 1.15, 1.8, 5.2, 2.5).toFixed(1));
  const targetCtr = Number((m.sellPrice < 500 ? 2.2 : (m.sellPrice >= 1200 ? 1.5 : 1.8)).toFixed(1));

  // 3. Creative group plan & budget sized to achieve >= 4-6 target CPA conversions during test window
  const creativeCountPlan = m.sellPrice >= 1100 ? 4 : (strategy === 'clearance' ? 2 : 3);
  const idealTotal = Math.max(targetCpa * (creativeCountPlan + 2.5), m.sellPrice * 2.2) * profile.budgetMult;
  const rawDaily = Math.max(250, Math.min(2500, idealTotal / testDays));
  const dailyBudget = roundStep(rawDaily, 50);
  const testBudget = dailyBudget * testDays;

  // 4. Stop-loss threshold (prevent wasted spend when zero ATC/conversion)
  const stopLossSpend = roundStep(
    Math.min(testBudget * 0.55, Math.max(targetCpa * 1.5, dailyBudget * 1.25)),
    50
  );

  // 5. Recommended primary ad channel & bid strategy
  const titleCat = `${(product && product.title) || ''} ${m.catText}`;
  let channel = 'meta_fb';
  if (/辣妹|洋裝|連衣裙|小香|韓系|法式|甜美|穿搭|半身裙|包|配飾/i.test(titleCat) && m.sellPrice < 900) {
    channel = 'meta_ig';
  } else if (/運動|機能|潮流|街头|街頭|鞋|防曬|涼感|爆款/i.test(titleCat) && m.sellPrice < 700) {
    channel = 'tiktok';
  } else if (m.sellPrice >= 1500) {
    channel = 'meta_fb';
  }
  const bidStrategy = strategy === 'high_margin' || m.sellPrice >= 1200 ? 'cost_cap' : 'lowest_cost';

  // 6. Audience persona
  const ageRange = m.sellPrice >= 1200 ? '26-42岁' : (m.sellPrice < 480 ? '18-32岁' : '22-38岁');
  const styleHint = m.styleTags.length ? m.styleTags.slice(0, 2).join('/') : (/鞋|運動/.test(titleCat) ? '轻运动/休闲穿搭' : '日常通勤/时尚穿搭');
  const targetAudience = `台湾 ${ageRange} ${m.genderLabel} · ${styleHint}、网购高复购人群`;

  // 7. Concrete pass/kill rule
  const checkSpend = roundStep(Math.min(testBudget * 0.65, Math.max(stopLossSpend + 200, targetCpa * 2.5)), 50);
  const scaleRule = `消耗满 NT$${checkSpend} 且 ROAS ≥ ${targetRoas}（或 CPA ≤ NT$${targetCpa} 且加购率 ≥ 7%）→ 晋级放量；消耗达 NT$${stopLossSpend} 仍零加购/CTR < ${(targetCtr * 0.6).toFixed(1)}% → 止损淘汰`;

  // 8. Priority score & selection reason
  const curSeason = currentSeasonKey();
  const seasonMatch = m.season === 'all_season' || m.season === curSeason;
  let score = 62;
  score += Math.min(18, Math.round(m.grossMargin * 28));
  score += m.totalStock >= 60 ? 10 : (m.totalStock >= 20 ? 7 : (m.totalStock > 0 ? 3 : -15));
  score += seasonMatch ? 6 : -4;
  score += m.mainImage ? 4 : -10;
  if (strategy === 'high_margin') score += Math.round((m.grossMargin - 0.45) * 30);
  if (strategy === 'clearance') score += m.totalStock >= 80 ? 14 : (m.totalStock >= 40 ? 8 : -6);
  if (strategy === 'seasonal') score += seasonMatch ? 12 : -12;
  if (strategy === 'new_arrival') score += 8;
  const priorityScore = Math.round(clampNum(score, 35, 98, 76));

  const reasons = [];
  reasons.push(`预估毛利率 ${m.grossMarginPct}%`);
  if (m.totalStock >= 50) reasons.push(`现货充足(${m.totalStock}件)`);
  else if (m.totalStock > 0) reasons.push(`库存 ${m.totalStock} 件`);
  if (seasonMatch) reasons.push('应季契合');
  if (m.sellPrice >= 450 && m.sellPrice <= 1100) reasons.push('主力成交客单带');
  else if (m.sellPrice > 1100) reasons.push('高客单利润款');
  else reasons.push('低门槛快测引流款');

  const rationale = [
    `按售价 NT$${m.sellPrice}、预估成本 NT$${m.estCost}（毛利率 ${m.grossMarginPct}%）推算目标 CPA ≤ NT$${targetCpa}、保本安全 ROAS ≥ ${targetRoas}`,
    `按 ${creativeCountPlan} 组创意 × ${testDays} 天学习期与「${profile.label}」预算档位，建议日预算 NT$${dailyBudget}（总预算 NT$${testBudget}），止损线 NT$${stopLossSpend}`
  ].join('；');

  return {
    testBudget,
    dailyBudget,
    testDays,
    budgetCurrency: 'TWD',
    channel,
    bidStrategy,
    targetAudience,
    targetCpa,
    targetRoas,
    targetCtr,
    stopLossSpend,
    scaleRule,
    creativeCountPlan,
    priorityScore,
    selectionReason: reasons.slice(0, 3).join(' · '),
    rationale,
    metrics: {
      sellPrice: m.sellPrice,
      estCost: m.estCost,
      grossMarginPct: m.grossMarginPct,
      totalStock: m.totalStock
    }
  };
}

function hydrateTestItemRow(row, productsById, creativeStatsByPid) {
  const pid = Number(row.product_id);
  const p = productsById[pid] || null;
  const m = p ? resolveProductMetrics(p) : null;
  const cStat = creativeStatsByPid[pid] || { total: 0, approved: 0, winner: 0, aiCount: 0, hasImage: 0 };
  return {
    id: row.id,
    setId: row.set_id,
    productId: pid,
    status: row.status || 'pending',
    selectionSource: row.selection_source || 'ai',
    priorityScore: Number(row.priority_score) || 75,
    selectionReason: row.selection_reason || '',
    testBudget: Number(row.test_budget) || 0,
    dailyBudget: Number(row.daily_budget) || 0,
    testDays: Number(row.test_days) || 5,
    budgetCurrency: row.budget_currency || 'TWD',
    channel: row.channel || 'meta_fb',
    bidStrategy: row.bid_strategy || 'lowest_cost',
    targetAudience: row.target_audience || '',
    targetCpa: Number(row.target_cpa) || 0,
    targetRoas: Number(row.target_roas) || 0,
    targetCtr: Number(row.target_ctr) || 0,
    stopLossSpend: Number(row.stop_loss_spend) || 0,
    scaleRule: row.scale_rule || '',
    creativeCountPlan: Number(row.creative_count_plan) || 3,
    smartDefaults: safeJsonParse(row.smart_defaults_json, {}),
    isCustomized: Boolean(row.is_customized),
    note: row.note || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    creativeStats: cStat,
    product: p
      ? {
          id: p.id,
          title: p.title,
          productImageUrl: m.mainImage,
          catPath: m.catPath,
          catText: m.catText,
          brand: p.brand || '',
          source: p.source || '',
          sellPrice: m.sellPrice,
          listPrice: m.listPrice,
          estCost: m.estCost,
          grossMarginPct: m.grossMarginPct,
          totalStock: m.totalStock,
          skuCount: m.skuCount,
          genderLabel: m.genderLabel,
          season: m.season
        }
      : {
          id: pid,
          title: `商品 #${pid}`,
          productImageUrl: '',
          catPath: [],
          catText: '',
          brand: '',
          source: '',
          sellPrice: 0,
          listPrice: 0,
          estCost: 0,
          grossMarginPct: 0,
          totalStock: 0,
          skuCount: 0,
          genderLabel: '',
          season: ''
        }
  };
}

function loadCreativeStatsMap(d, pids) {
  const map = {};
  if (!pids || !pids.length) return map;
  const rows = d.prepare(`
    SELECT product_id,
           COUNT(*) AS total,
           SUM(CASE WHEN status IN ('approved', 'testing', 'winner') THEN 1 ELSE 0 END) AS approved,
           SUM(CASE WHEN status = 'winner' THEN 1 ELSE 0 END) AS winner,
           SUM(CASE WHEN source = 'ai' THEN 1 ELSE 0 END) AS ai_cnt,
           SUM(CASE WHEN image_url != '' THEN 1 ELSE 0 END) AS img_cnt
    FROM product_test_creatives
    GROUP BY product_id
  `).all();
  for (const r of rows) {
    map[Number(r.product_id)] = {
      total: Number(r.total) || 0,
      approved: Number(r.approved) || 0,
      winner: Number(r.winner) || 0,
      aiCount: Number(r.ai_cnt) || 0,
      hasImage: Number(r.img_cnt) || 0
    };
  }
  return map;
}

function getProductTestSummary(d) {
  const setRow = d.prepare(`
    SELECT COUNT(*) AS total,
           SUM(CASE WHEN status = 'testing' THEN 1 ELSE 0 END) AS testing,
           SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END) AS draft
    FROM product_test_sets
  `).get();
  const itemRow = d.prepare(`
    SELECT COUNT(*) AS total,
           COUNT(DISTINCT product_id) AS unique_pids,
           SUM(CASE WHEN status = 'testing' THEN 1 ELSE 0 END) AS testing,
           SUM(CASE WHEN status = 'passed' THEN 1 ELSE 0 END) AS passed,
           SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
           COALESCE(SUM(CASE WHEN budget_currency = 'TWD' THEN test_budget ELSE test_budget * 32 END), 0) AS total_budget_twd
    FROM product_test_items
  `).get();
  const crRow = d.prepare(`
    SELECT COUNT(*) AS total,
           SUM(CASE WHEN status IN ('approved', 'testing', 'winner') THEN 1 ELSE 0 END) AS approved,
           SUM(CASE WHEN source = 'ai' THEN 1 ELSE 0 END) AS ai_cnt
    FROM product_test_creatives
  `).get();
  return {
    setCount: Number(setRow && setRow.total) || 0,
    testingSetCount: Number(setRow && setRow.testing) || 0,
    draftSetCount: Number(setRow && setRow.draft) || 0,
    itemCount: Number(itemRow && itemRow.total) || 0,
    uniqueProductCount: Number(itemRow && itemRow.unique_pids) || 0,
    pendingItemCount: Number(itemRow && itemRow.pending) || 0,
    testingItemCount: Number(itemRow && itemRow.testing) || 0,
    passedItemCount: Number(itemRow && itemRow.passed) || 0,
    totalBudgetTwd: Math.round(Number(itemRow && itemRow.total_budget_twd) || 0),
    creativeCount: Number(crRow && crRow.total) || 0,
    approvedCreativeCount: Number(crRow && crRow.approved) || 0,
    aiCreativeCount: Number(crRow && crRow.ai_cnt) || 0
  };
}

function listTestSets(d, dbMod, opts = {}) {
  const setsRaw = d.prepare('SELECT * FROM product_test_sets ORDER BY updated_at DESC, created_at DESC').all();
  const itemsRaw = d.prepare('SELECT * FROM product_test_items ORDER BY priority_score DESC, updated_at DESC').all();

  const pids = [...new Set(itemsRaw.map((r) => Number(r.product_id)).filter(Boolean))];
  const products = pids.length ? dbMod.getProductsByIds(pids, { light: true }) : [];
  const productsById = {};
  for (const p of products) productsById[Number(p.id)] = p;
  const creativeStats = loadCreativeStatsMap(d, pids);

  const itemsBySet = {};
  for (const r of itemsRaw) {
    if (!itemsBySet[r.set_id]) itemsBySet[r.set_id] = [];
    itemsBySet[r.set_id].push(hydrateTestItemRow(r, productsById, creativeStats));
  }

  const sets = setsRaw.map((s) => {
    const items = itemsBySet[s.id] || [];
    const totalBudget = items.reduce((acc, it) => acc + (Number(it.testBudget) || 0), 0);
    const creativeTotal = items.reduce((acc, it) => acc + ((it.creativeStats && it.creativeStats.total) || 0), 0);
    return {
      id: s.id,
      code: s.code,
      name: s.name,
      source: s.source || 'ai',
      strategy: s.strategy || 'balanced',
      budgetProfile: s.budget_profile || 'balanced',
      status: s.status || 'draft',
      aiMode: s.ai_mode || '',
      aiSummary: s.ai_summary || '',
      note: s.note || '',
      createdBy: s.created_by || '',
      createdAt: s.created_at,
      updatedAt: s.updated_at,
      itemCount: items.length,
      testingCount: items.filter((it) => it.status === 'testing').length,
      passedCount: items.filter((it) => it.status === 'passed').length,
      totalBudget: Math.round(totalBudget),
      creativeTotal,
      items: opts.includeItems === false ? undefined : items
    };
  });

  return {
    summary: getProductTestSummary(d),
    sets,
    meta: {
      strategies: STRATEGY_DEFS,
      budgetProfiles: BUDGET_PROFILE_MULT,
      channels: CHANNEL_LABELS,
      bidStrategies: BID_STRATEGY_LABELS,
      creativeTypes: CREATIVE_TYPES
    }
  };
}

function insertItemWithConfig(d, setId, product, cfg, extra = {}) {
  const ts = nowIso();
  const id = genId('pti');
  const smartSnapshot = {
    testBudget: cfg.testBudget,
    dailyBudget: cfg.dailyBudget,
    testDays: cfg.testDays,
    budgetCurrency: cfg.budgetCurrency || 'TWD',
    channel: cfg.channel,
    bidStrategy: cfg.bidStrategy,
    targetAudience: cfg.targetAudience,
    targetCpa: cfg.targetCpa,
    targetRoas: cfg.targetRoas,
    targetCtr: cfg.targetCtr,
    stopLossSpend: cfg.stopLossSpend,
    scaleRule: cfg.scaleRule,
    creativeCountPlan: cfg.creativeCountPlan,
    rationale: cfg.rationale || '',
    metrics: cfg.metrics || {}
  };
  const finalBudget = extra.testBudget != null ? clampNum(extra.testBudget, 100, 1000000, cfg.testBudget) : cfg.testBudget;
  const finalDays = extra.testDays != null ? Math.round(clampNum(extra.testDays, 1, 90, cfg.testDays)) : cfg.testDays;
  const finalDaily = extra.dailyBudget != null
    ? clampNum(extra.dailyBudget, 50, 500000, Math.round(finalBudget / Math.max(1, finalDays)))
    : Math.round(finalBudget / Math.max(1, finalDays));

  d.prepare(`
    INSERT OR IGNORE INTO product_test_items (
      id, set_id, product_id, status, selection_source, priority_score, selection_reason,
      test_budget, daily_budget, test_days, budget_currency, channel, bid_strategy,
      target_audience, target_cpa, target_roas, target_ctr, stop_loss_spend, scale_rule,
      creative_count_plan, smart_defaults_json, is_customized, note, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    setId,
    Number(product.id),
    ITEM_STATUSES.has(extra.status) ? extra.status : 'pending',
    extra.selectionSource === 'manual' ? 'manual' : 'ai',
    Math.round(clampNum(extra.priorityScore != null ? extra.priorityScore : cfg.priorityScore, 1, 100, 75)),
    String(extra.selectionReason || cfg.selectionReason || '').slice(0, 240),
    finalBudget,
    finalDaily,
    finalDays,
    CURRENCIES.has(extra.budgetCurrency) ? extra.budgetCurrency : (cfg.budgetCurrency || 'TWD'),
    CHANNEL_LABELS[extra.channel] ? extra.channel : cfg.channel,
    BID_STRATEGY_LABELS[extra.bidStrategy] ? extra.bidStrategy : cfg.bidStrategy,
    String(extra.targetAudience || cfg.targetAudience || '').slice(0, 240),
    clampNum(extra.targetCpa != null ? extra.targetCpa : cfg.targetCpa, 10, 100000, cfg.targetCpa),
    Number(clampNum(extra.targetRoas != null ? extra.targetRoas : cfg.targetRoas, 0.5, 20, cfg.targetRoas).toFixed(2)),
    Number(clampNum(extra.targetCtr != null ? extra.targetCtr : cfg.targetCtr, 0.1, 30, cfg.targetCtr).toFixed(2)),
    clampNum(extra.stopLossSpend != null ? extra.stopLossSpend : cfg.stopLossSpend, 50, 500000, cfg.stopLossSpend),
    String(extra.scaleRule || cfg.scaleRule || '').slice(0, 320),
    Math.round(clampNum(extra.creativeCountPlan != null ? extra.creativeCountPlan : cfg.creativeCountPlan, 1, 20, cfg.creativeCountPlan)),
    JSON.stringify(smartSnapshot),
    extra.isCustomized ? 1 : 0,
    String(extra.note || '').slice(0, 400),
    ts,
    ts
  );
  return id;
}

function createManualTestSet(d, dbMod, payload = {}, actor = '') {
  const productIds = Array.isArray(payload.productIds)
    ? [...new Set(payload.productIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))]
    : [];
  const name = String(payload.name || '').trim() || `手动测款集 · ${nowIso().slice(0, 10)}`;
  const strategy = STRATEGY_DEFS[payload.strategy] ? payload.strategy : 'balanced';
  const budgetProfile = BUDGET_PROFILE_MULT[payload.budgetProfile] ? payload.budgetProfile : 'balanced';
  const note = String(payload.note || '').trim().slice(0, 500);
  const ts = nowIso();
  const setId = genId('pts');
  const code = nextSetCode(d);

  const products = productIds.length ? dbMod.getProductsByIds(productIds, { light: true }) : [];
  const byId = new Map(products.map((p) => [Number(p.id), p]));

  d.exec('BEGIN');
  try {
    d.prepare(`
      INSERT INTO product_test_sets (
        id, code, name, source, strategy, budget_profile, status, ai_mode, ai_summary, note, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, 'manual', ?, ?, 'draft', 'manual', ?, ?, ?, ?, ?)
    `).run(
      setId,
      code,
      name.slice(0, 80),
      strategy,
      budgetProfile,
      products.length ? `手动选取 ${products.length} 款商品建集，已按商品售价/毛利/库存自动预填智能默认测试参数（支持随时微调）。` : '已建立空测试集，可随时手动选品或使用 AI 智能补充。',
      note,
      actor || '',
      ts,
      ts
    );
    for (const pid of productIds) {
      const p = byId.get(pid);
      if (!p) continue;
      const cfg = computeSmartTestConfig(p, { strategy, budgetProfile });
      insertItemWithConfig(d, setId, p, cfg, { selectionSource: 'manual' });
    }
    d.exec('COMMIT');
  } catch (err) {
    try { d.exec('ROLLBACK'); } catch (e) {}
    throw err;
  }

  dbMod.addSyncLog('创建商品测试集', 'manual', `${code} ${name}`, products.length, 'ok', `手动建集加入 ${products.length} 款商品并自动生成智能默认测试配置`);
  return { setId, code, addedCount: products.length };
}

function addItemsToTestSet(d, dbMod, setId, payload = {}) {
  const setRow = d.prepare('SELECT * FROM product_test_sets WHERE id = ?').get(String(setId));
  if (!setRow) {
    const err = new Error('测试集不存在');
    err.status = 404;
    throw err;
  }
  const productIds = Array.isArray(payload.productIds)
    ? [...new Set(payload.productIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))]
    : [];
  if (!productIds.length) {
    const err = new Error('请至少选择 1 款商品');
    err.status = 400;
    throw err;
  }

  const existing = new Set(
    d.prepare('SELECT product_id FROM product_test_items WHERE set_id = ?').all(setRow.id).map((r) => Number(r.product_id))
  );
  const toAddIds = productIds.filter((pid) => !existing.has(pid));
  const products = toAddIds.length ? dbMod.getProductsByIds(toAddIds, { light: true }) : [];
  const byId = new Map(products.map((p) => [Number(p.id), p]));
  const strategy = setRow.strategy || 'balanced';
  const budgetProfile = payload.budgetProfile && BUDGET_PROFILE_MULT[payload.budgetProfile]
    ? payload.budgetProfile
    : (setRow.budget_profile || 'balanced');

  let added = 0;
  d.exec('BEGIN');
  try {
    for (const pid of toAddIds) {
      const p = byId.get(pid);
      if (!p) continue;
      const cfg = computeSmartTestConfig(p, { strategy, budgetProfile });
      insertItemWithConfig(d, setRow.id, p, cfg, { selectionSource: 'manual' });
      added++;
    }
    const nextSource = setRow.source === 'ai' && added > 0 ? 'hybrid' : setRow.source;
    d.prepare('UPDATE product_test_sets SET source = ?, updated_at = ? WHERE id = ?').run(nextSource, nowIso(), setRow.id);
    d.exec('COMMIT');
  } catch (err) {
    try { d.exec('ROLLBACK'); } catch (e) {}
    throw err;
  }

  return {
    setId: setRow.id,
    addedCount: added,
    skippedCount: productIds.length - added
  };
}

async function aiSelectTestProducts(d, dbMod, aiMod, aiConfig, payload = {}, actor = '') {
  const strategy = STRATEGY_DEFS[payload.strategy] ? payload.strategy : 'balanced';
  const budgetProfile = BUDGET_PROFILE_MULT[payload.budgetProfile] ? payload.budgetProfile : 'balanced';
  const count = Math.round(clampNum(payload.count != null ? payload.count : 8, 1, 30, 8));
  const catFilter = String(payload.cat || 'all').trim();
  const kwFilter = String(payload.kw || '').trim();
  const excludeTested = payload.excludeTested !== false;
  const targetSetId = payload.targetSetId ? String(payload.targetSetId).trim() : '';

  let targetSet = null;
  if (targetSetId) {
    targetSet = d.prepare('SELECT * FROM product_test_sets WHERE id = ?').get(targetSetId);
    if (!targetSet) {
      const err = new Error('目标测试集不存在');
      err.status = 404;
      throw err;
    }
  }

  const existingInTarget = targetSet
    ? new Set(d.prepare('SELECT product_id FROM product_test_items WHERE set_id = ?').all(targetSet.id).map((r) => Number(r.product_id)))
    : new Set();
  const alreadyTestedPids = excludeTested
    ? new Set(d.prepare("SELECT DISTINCT product_id FROM product_test_items WHERE status IN ('pending', 'testing', 'passed')").all().map((r) => Number(r.product_id)))
    : new Set();

  // Pull candidate catalog from SQLite products table
  const qRes = dbMod.queryProducts({
    page: 1,
    pageSize: 200,
    cat1: catFilter && catFilter !== 'all' ? catFilter : undefined,
    kw: kwFilter || undefined,
    light: true
  });
  let pool = Array.isArray(qRes && qRes.items) ? qRes.items : [];
  if (!pool.length) {
    const err = new Error('当前商品库暂无符合筛选条件的商品，请先同步商品入库或放宽筛选');
    err.status = 400;
    throw err;
  }

  const isOffShelf = (p) => p && p.status !== null && p.status !== undefined && p.status !== '' && Number(p.status) === 0;

  // Filter out existing in target set & (optionally) already active tested items
  let filtered = pool.filter((p) => {
    const pid = Number(p.id);
    if (existingInTarget.has(pid)) return false;
    if (excludeTested && alreadyTestedPids.has(pid)) return false;
    if (isOffShelf(p)) return false;
    return true;
  });
  if (!filtered.length && excludeTested) {
    // Relax excludeTested if all items have been tested
    filtered = pool.filter((p) => !existingInTarget.has(Number(p.id)) && !isOffShelf(p));
  }
  if (!filtered.length) {
    const err = new Error('符合条件的商品均已加入当前测试集');
    err.status = 400;
    throw err;
  }

  // Score every candidate & compute baseline smart defaults
  const scored = filtered.map((p) => {
    const cfg = computeSmartTestConfig(p, { strategy, budgetProfile });
    const createdBonus = strategy === 'new_arrival' ? (Number(p.id) % 1000) / 200 : 0;
    return {
      product: p,
      cfg,
      rankScore: cfg.priorityScore + createdBonus
    };
  });
  scored.sort((a, b) => b.rankScore - a.rankScore);

  // Send top shortlist to AI for selection, prioritization, and custom test recommendation
  const shortlist = scored.slice(0, Math.min(35, Math.max(count * 3, 18)));
  let mode = 'rule';
  let aiNotice = '';
  let aiSummary = '';
  let selectedEntries = [];

  const promptItems = shortlist.map((s) => ({
    id: s.product.id,
    title: String(s.product.title || '').slice(0, 48),
    category: s.cfg.metrics ? (resolveProductMetrics(s.product).catText) : '',
    sellPriceTwd: s.cfg.metrics.sellPrice,
    marginPct: s.cfg.metrics.grossMarginPct,
    stock: s.cfg.metrics.totalStock,
    baseScore: s.cfg.priorityScore,
    baseBudgetTwd: s.cfg.testBudget,
    baseDays: s.cfg.testDays,
    baseChannel: s.cfg.channel
  }));

  const systemPrompt = [
    '你是资深的台湾跨境电商信息流测款投放总监（擅长 Facebook / Instagram / TikTok 测款与商品筛选）。',
    '请从候选商品池中精选最适合本轮测款的商品，并给出每个商品的推荐测试预算、周期、主投渠道、目标受众与选品理由。',
    '只输出合法 JSON，不要 markdown 解释之外的文字。'
  ].join('\n');

  const userPrompt = [
    `测款策略：${STRATEGY_DEFS[strategy].label}（${STRATEGY_DEFS[strategy].desc}）`,
    `预算风格：${BUDGET_PROFILE_MULT[budgetProfile].label}`,
    `需要精选数量：${Math.min(count, shortlist.length)} 款（不可重复商品 ID，必须全部来自下方候选池）`,
    kwFilter ? `运营关键词偏好：${kwFilter}` : '',
    payload.extraInstruction ? `运营补充要求：${String(payload.extraInstruction).slice(0, 200)}` : '',
    '',
    '候选商品池（JSON）：',
    JSON.stringify(promptItems),
    '',
    '请严格返回以下 JSON 格式：',
    '{',
    '  "setName": "简洁中文测试集名称（12-24字）",',
    '  "summary": "本轮 AI 选品思路与预算分配总结（40-90字）",',
    '  "picks": [',
    '    {',
    '      "productId": 候选池中的数字ID,',
    '      "priorityScore": 70到99整数,',
    '      "selectionReason": "20-45字具体测款卖点与选品依据",',
    '      "testBudget": 建议总测试金额TWD整数(500~20000),',
    '      "testDays": 建议测试天数整数(2~14),',
    '      "channel": "meta_fb|meta_ig|tiktok|google_pmax|line_lap",',
    '      "targetAudience": "18-45字台湾受众画像",',
    '      "scaleRule": "一句简明的放量/止损标准"',
    '    }',
    '  ]',
    '}'
  ].filter(Boolean).join('\n');

  const shortlistMap = new Map(shortlist.map((s) => [Number(s.product.id), s]));
  let suggestedSetName = '';

  if (aiMod && typeof aiMod.callChatScene === 'function' && aiConfig && aiConfig.enabled && aiConfig.apiKey) {
    const aiRes = await aiMod.callChatScene(aiConfig, 'product_test_select', userPrompt, systemPrompt);
    if (aiRes && aiRes.ok && aiRes.mode === 'live' && aiRes.content) {
      const parsed = aiMod.extractJsonFromText(aiRes.content);
      const picks = parsed && Array.isArray(parsed.picks) ? parsed.picks : [];
      const used = new Set();
      for (const pk of picks) {
        const pid = Number(pk && pk.productId);
        const base = shortlistMap.get(pid);
        if (!base || used.has(pid)) continue;
        used.add(pid);
        const aiDays = Math.round(clampNum(pk.testDays, 2, 14, base.cfg.testDays));
        const aiBudget = roundStep(clampNum(pk.testBudget, 400, 30000, base.cfg.testBudget), 50);
        const aiDaily = roundStep(Math.max(150, aiBudget / aiDays), 50);
        const refinedBudget = aiDaily * aiDays;
        const mergedCfg = Object.assign({}, base.cfg, {
          testBudget: refinedBudget,
          dailyBudget: aiDaily,
          testDays: aiDays,
          channel: CHANNEL_LABELS[pk.channel] ? pk.channel : base.cfg.channel,
          targetAudience: String(pk.targetAudience || '').trim() || base.cfg.targetAudience,
          scaleRule: String(pk.scaleRule || '').trim() || base.cfg.scaleRule,
          priorityScore: Math.round(clampNum(pk.priorityScore, 55, 99, base.cfg.priorityScore)),
          selectionReason: String(pk.selectionReason || '').trim() || base.cfg.selectionReason,
          stopLossSpend: roundStep(Math.min(refinedBudget * 0.55, Math.max(base.cfg.targetCpa * 1.5, aiDaily * 1.2)), 50)
        });
        selectedEntries.push({ product: base.product, cfg: mergedCfg });
        if (selectedEntries.length >= count) break;
      }
      if (selectedEntries.length > 0) {
        mode = 'live';
        suggestedSetName = String((parsed && parsed.setName) || '').trim();
        aiSummary = String((parsed && parsed.summary) || '').trim();
      } else {
        aiNotice = 'AI 返回结果未命中候选商品，已自动回退智能算法选品';
      }
    } else if (aiRes && aiRes.error) {
      aiNotice = `AI 中转调用失败（${aiRes.error}），已自动回退智能算法选品`;
    }
  } else {
    aiNotice = 'AI 中转未启用，已按商品毛利/库存/季节智能算法完成选品与默认参数推荐';
  }

  // Top up remaining count deterministically if needed
  const pickedSet = new Set(selectedEntries.map((x) => Number(x.product.id)));
  for (const s of scored) {
    if (selectedEntries.length >= count) break;
    if (pickedSet.has(Number(s.product.id))) continue;
    pickedSet.add(Number(s.product.id));
    selectedEntries.push({ product: s.product, cfg: s.cfg });
  }

  const ts = nowIso();
  let setId = targetSet ? targetSet.id : genId('pts');
  let code = targetSet ? targetSet.code : nextSetCode(d);
  const finalSetName = String(payload.name || '').trim()
    || suggestedSetName
    || `${STRATEGY_DEFS[strategy].label} · ${ts.slice(5, 10)}`;
  const finalSummary = aiSummary
    || `基于「${STRATEGY_DEFS[strategy].label}」与「${BUDGET_PROFILE_MULT[budgetProfile].label}」策略，从商品库筛选 ${selectedEntries.length} 款高潜商品并自动测算测试金额、周期、目标 CPA/ROAS 与止损线。`;

  d.exec('BEGIN');
  try {
    if (!targetSet) {
      d.prepare(`
        INSERT INTO product_test_sets (
          id, code, name, source, strategy, budget_profile, status, ai_mode, ai_summary, note, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, 'ai', ?, ?, 'draft', ?, ?, ?, ?, ?, ?)
      `).run(
        setId,
        code,
        finalSetName.slice(0, 80),
        strategy,
        budgetProfile,
        mode,
        finalSummary.slice(0, 400),
        String(payload.note || '').slice(0, 400),
        actor || '',
        ts,
        ts
      );
    } else {
      const nextSource = targetSet.source === 'manual' ? 'hybrid' : targetSet.source;
      d.prepare('UPDATE product_test_sets SET source = ?, ai_mode = ?, ai_summary = ?, updated_at = ? WHERE id = ?')
        .run(nextSource, mode, finalSummary.slice(0, 400), ts, setId);
    }

    for (const entry of selectedEntries) {
      insertItemWithConfig(d, setId, entry.product, entry.cfg, {
        selectionSource: 'ai',
        priorityScore: entry.cfg.priorityScore,
        selectionReason: entry.cfg.selectionReason
      });
    }
    d.exec('COMMIT');
  } catch (err) {
    try { d.exec('ROLLBACK'); } catch (e) {}
    throw err;
  }

  dbMod.addSyncLog(
    targetSet ? 'AI 补充测试商品' : 'AI 选品建测试集',
    mode,
    `${code} · ${STRATEGY_DEFS[strategy].label}`,
    selectedEntries.length,
    'ok',
    aiNotice || finalSummary
  );

  return {
    ok: true,
    mode,
    notice: aiNotice,
    setId,
    code,
    addedCount: selectedEntries.length
  };
}

function updateTestSet(d, setId, payload = {}) {
  const row = d.prepare('SELECT * FROM product_test_sets WHERE id = ?').get(String(setId));
  if (!row) {
    const err = new Error('测试集不存在');
    err.status = 404;
    throw err;
  }
  const name = payload.name != null ? String(payload.name).trim().slice(0, 80) : row.name;
  const status = payload.status && SET_STATUSES.has(payload.status) ? payload.status : row.status;
  const note = payload.note != null ? String(payload.note).trim().slice(0, 500) : row.note;
  if (!name) {
    const err = new Error('测试集名称不能为空');
    err.status = 400;
    throw err;
  }
  d.prepare('UPDATE product_test_sets SET name = ?, status = ?, note = ?, updated_at = ? WHERE id = ?')
    .run(name, status, note, nowIso(), row.id);
  return { ok: true, id: row.id };
}

function deleteTestSet(d, setId) {
  const row = d.prepare('SELECT id FROM product_test_sets WHERE id = ?').get(String(setId));
  if (!row) {
    const err = new Error('测试集不存在');
    err.status = 404;
    throw err;
  }
  d.prepare('DELETE FROM product_test_sets WHERE id = ?').run(row.id);
  return { ok: true, id: row.id };
}

function updateTestItem(d, dbMod, itemId, payload = {}) {
  const row = d.prepare('SELECT * FROM product_test_items WHERE id = ?').get(String(itemId));
  if (!row) {
    const err = new Error('测试商品记录不存在');
    err.status = 404;
    throw err;
  }
  const ts = nowIso();

  if (payload.resetToSmartDefaults || payload.recomputeSmartDefaults) {
    let smart = safeJsonParse(row.smart_defaults_json, {});
    if (payload.recomputeSmartDefaults || !smart.testBudget) {
      const p = dbMod.getProductById(Number(row.product_id), { light: true });
      const setRow = d.prepare('SELECT strategy, budget_profile FROM product_test_sets WHERE id = ?').get(row.set_id);
      if (p) {
        const cfg = computeSmartTestConfig(p, {
          strategy: (payload.strategy || (setRow && setRow.strategy) || 'balanced'),
          budgetProfile: (payload.budgetProfile || (setRow && setRow.budget_profile) || 'balanced')
        });
        smart = {
          testBudget: cfg.testBudget,
          dailyBudget: cfg.dailyBudget,
          testDays: cfg.testDays,
          budgetCurrency: cfg.budgetCurrency,
          channel: cfg.channel,
          bidStrategy: cfg.bidStrategy,
          targetAudience: cfg.targetAudience,
          targetCpa: cfg.targetCpa,
          targetRoas: cfg.targetRoas,
          targetCtr: cfg.targetCtr,
          stopLossSpend: cfg.stopLossSpend,
          scaleRule: cfg.scaleRule,
          creativeCountPlan: cfg.creativeCountPlan,
          rationale: cfg.rationale,
          metrics: cfg.metrics
        };
      }
    }
    d.prepare(`
      UPDATE product_test_items SET
        test_budget = ?, daily_budget = ?, test_days = ?, budget_currency = ?,
        channel = ?, bid_strategy = ?, target_audience = ?, target_cpa = ?,
        target_roas = ?, target_ctr = ?, stop_loss_spend = ?, scale_rule = ?,
        creative_count_plan = ?, smart_defaults_json = ?, is_customized = 0, updated_at = ?
      WHERE id = ?
    `).run(
      Number(smart.testBudget) || 1500,
      Number(smart.dailyBudget) || 300,
      Number(smart.testDays) || 5,
      CURRENCIES.has(smart.budgetCurrency) ? smart.budgetCurrency : 'TWD',
      CHANNEL_LABELS[smart.channel] ? smart.channel : 'meta_fb',
      BID_STRATEGY_LABELS[smart.bidStrategy] ? smart.bidStrategy : 'lowest_cost',
      String(smart.targetAudience || ''),
      Number(smart.targetCpa) || 200,
      Number(smart.targetRoas) || 2.5,
      Number(smart.targetCtr) || 1.8,
      Number(smart.stopLossSpend) || 600,
      String(smart.scaleRule || ''),
      Number(smart.creativeCountPlan) || 3,
      JSON.stringify(smart),
      ts,
      row.id
    );
    d.prepare('UPDATE product_test_sets SET updated_at = ? WHERE id = ?').run(ts, row.set_id);
    return { ok: true, id: row.id };
  }

  const nextDays = payload.testDays != null ? Math.round(clampNum(payload.testDays, 1, 90, row.test_days)) : Number(row.test_days);
  let nextBudget = payload.testBudget != null ? clampNum(payload.testBudget, 50, 1000000, row.test_budget) : Number(row.test_budget);
  let nextDaily = payload.dailyBudget != null ? clampNum(payload.dailyBudget, 10, 500000, row.daily_budget) : Number(row.daily_budget);
  if (payload.testBudget != null && payload.dailyBudget == null) {
    nextDaily = Math.round(nextBudget / Math.max(1, nextDays));
  } else if (payload.dailyBudget != null && payload.testBudget == null) {
    nextBudget = Math.round(nextDaily * nextDays);
  } else if (payload.testDays != null && payload.testBudget == null && payload.dailyBudget == null) {
    nextBudget = Math.round(nextDaily * nextDays);
  }

  const nextStatus = payload.status && ITEM_STATUSES.has(payload.status) ? payload.status : row.status;
  const nextCurrency = payload.budgetCurrency && CURRENCIES.has(payload.budgetCurrency) ? payload.budgetCurrency : row.budget_currency;
  const nextChannel = payload.channel && CHANNEL_LABELS[payload.channel] ? payload.channel : row.channel;
  const nextBid = payload.bidStrategy && BID_STRATEGY_LABELS[payload.bidStrategy] ? payload.bidStrategy : row.bid_strategy;
  const nextAudience = payload.targetAudience != null ? String(payload.targetAudience).trim().slice(0, 240) : row.target_audience;
  const nextCpa = payload.targetCpa != null ? clampNum(payload.targetCpa, 1, 100000, row.target_cpa) : Number(row.target_cpa);
  const nextRoas = payload.targetRoas != null ? Number(clampNum(payload.targetRoas, 0.1, 30, row.target_roas).toFixed(2)) : Number(row.target_roas);
  const nextCtr = payload.targetCtr != null ? Number(clampNum(payload.targetCtr, 0.1, 30, row.target_ctr).toFixed(2)) : Number(row.target_ctr);
  const nextStopLoss = payload.stopLossSpend != null ? clampNum(payload.stopLossSpend, 0, 500000, row.stop_loss_spend) : Number(row.stop_loss_spend);
  const nextScaleRule = payload.scaleRule != null ? String(payload.scaleRule).trim().slice(0, 320) : row.scale_rule;
  const nextCreativePlan = payload.creativeCountPlan != null ? Math.round(clampNum(payload.creativeCountPlan, 1, 20, row.creative_count_plan)) : Number(row.creative_count_plan);
  const nextNote = payload.note != null ? String(payload.note).trim().slice(0, 400) : row.note;

  const touchedConfig = (
    payload.testBudget != null || payload.dailyBudget != null || payload.testDays != null ||
    payload.budgetCurrency != null || payload.channel != null || payload.bidStrategy != null ||
    payload.targetAudience != null || payload.targetCpa != null || payload.targetRoas != null ||
    payload.targetCtr != null || payload.stopLossSpend != null || payload.scaleRule != null ||
    payload.creativeCountPlan != null
  );
  const nextCustomized = touchedConfig ? 1 : Number(row.is_customized || 0);

  d.prepare(`
    UPDATE product_test_items SET
      status = ?, test_budget = ?, daily_budget = ?, test_days = ?, budget_currency = ?,
      channel = ?, bid_strategy = ?, target_audience = ?, target_cpa = ?, target_roas = ?,
      target_ctr = ?, stop_loss_spend = ?, scale_rule = ?, creative_count_plan = ?,
      is_customized = ?, note = ?, updated_at = ?
    WHERE id = ?
  `).run(
    nextStatus, nextBudget, nextDaily, nextDays, nextCurrency,
    nextChannel, nextBid, nextAudience, nextCpa, nextRoas,
    nextCtr, nextStopLoss, nextScaleRule, nextCreativePlan,
    nextCustomized, nextNote, ts, row.id
  );
  d.prepare('UPDATE product_test_sets SET updated_at = ? WHERE id = ?').run(ts, row.set_id);
  return { ok: true, id: row.id };
}

function bulkUpdateTestItems(d, dbMod, payload = {}) {
  const ids = Array.isArray(payload.ids) ? [...new Set(payload.ids.map((x) => String(x || '').trim()).filter(Boolean))] : [];
  if (!ids.length) {
    const err = new Error('请先选择需要批量操作的测试商品');
    err.status = 400;
    throw err;
  }
  const patch = Object.assign({}, payload);
  delete patch.ids;
  let updated = 0;
  d.exec('BEGIN');
  try {
    for (const id of ids) {
      const exists = d.prepare('SELECT id FROM product_test_items WHERE id = ?').get(id);
      if (!exists) continue;
      updateTestItem(d, dbMod, id, patch);
      updated++;
    }
    d.exec('COMMIT');
  } catch (err) {
    try { d.exec('ROLLBACK'); } catch (e) {}
    throw err;
  }
  return { ok: true, updatedCount: updated };
}

function deleteTestItems(d, ids) {
  const cleanIds = Array.isArray(ids) ? [...new Set(ids.map((x) => String(x || '').trim()).filter(Boolean))] : [];
  if (!cleanIds.length) return { ok: true, deletedCount: 0 };
  const ts = nowIso();
  const touchedSets = new Set();
  d.exec('BEGIN');
  try {
    const getStmt = d.prepare('SELECT set_id FROM product_test_items WHERE id = ?');
    const delStmt = d.prepare('DELETE FROM product_test_items WHERE id = ?');
    for (const id of cleanIds) {
      const row = getStmt.get(id);
      if (row) {
        touchedSets.add(row.set_id);
        delStmt.run(id);
      }
    }
    const updSet = d.prepare('UPDATE product_test_sets SET updated_at = ? WHERE id = ?');
    for (const sid of touchedSets) updSet.run(ts, sid);
    d.exec('COMMIT');
  } catch (err) {
    try { d.exec('ROLLBACK'); } catch (e) {}
    throw err;
  }
  return { ok: true, deletedCount: cleanIds.length };
}

/* ==========================================================
   每款商品专属测试创意库（支持手动触发 AI 生成 + 手工维护）
   ========================================================== */

function hydrateCreativeRow(r) {
  return {
    id: r.id,
    productId: Number(r.product_id),
    testItemId: r.test_item_id || '',
    code: r.code,
    title: r.title,
    creativeType: r.creative_type || 'image_ad',
    angle: r.angle || '',
    hook: r.hook || '',
    primaryCopy: r.primary_copy || '',
    headline: r.headline || '',
    cta: r.cta || '立即選購',
    visualDirection: r.visual_direction || '',
    imagePrompt: r.image_prompt || '',
    imageUrl: r.image_url || '',
    targetChannel: r.target_channel || 'meta_fb',
    status: r.status || 'draft',
    source: r.source || 'ai',
    aiMode: r.ai_mode || '',
    aiModel: r.ai_model || '',
    score: Number(r.score) || 80,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  };
}

function listProductCreatives(d, dbMod, productId) {
  const pid = Number(productId);
  if (!Number.isInteger(pid) || pid <= 0) {
    const err = new Error('无效的商品 ID');
    err.status = 400;
    throw err;
  }
  const p = dbMod.getProductById(pid, { light: true });
  const m = p ? resolveProductMetrics(p) : null;
  const rows = d.prepare('SELECT * FROM product_test_creatives WHERE product_id = ? ORDER BY created_at DESC, id DESC').all(pid);
  const creatives = rows.map(hydrateCreativeRow);
  const latestTestItem = d.prepare('SELECT * FROM product_test_items WHERE product_id = ? ORDER BY updated_at DESC LIMIT 1').get(pid);
  return {
    productId: pid,
    product: p
      ? {
          id: p.id,
          title: p.title,
          productImageUrl: m.mainImage,
          catText: m.catText,
          sellPrice: m.sellPrice,
          listPrice: m.listPrice,
          grossMarginPct: m.grossMarginPct,
          totalStock: m.totalStock,
          genderLabel: m.genderLabel
        }
      : { id: pid, title: `商品 #${pid}`, productImageUrl: '', catText: '', sellPrice: 0, listPrice: 0, grossMarginPct: 0, totalStock: 0, genderLabel: '' },
    testContext: latestTestItem
      ? {
          itemId: latestTestItem.id,
          channel: latestTestItem.channel,
          targetAudience: latestTestItem.target_audience,
          testBudget: Number(latestTestItem.test_budget) || 0,
          testDays: Number(latestTestItem.test_days) || 5,
          creativeCountPlan: Number(latestTestItem.creative_count_plan) || 3
        }
      : null,
    creatives
  };
}

function createProductCreative(d, productId, payload = {}) {
  const pid = Number(productId);
  if (!Number.isInteger(pid) || pid <= 0) {
    const err = new Error('无效的商品 ID');
    err.status = 400;
    throw err;
  }
  const title = String(payload.title || '').trim().slice(0, 120);
  if (!title) {
    const err = new Error('请输入创意标题');
    err.status = 400;
    throw err;
  }
  const ts = nowIso();
  const id = genId('ptc');
  const code = nextCreativeCode(d);
  const cType = CREATIVE_TYPES[payload.creativeType] ? payload.creativeType : 'image_ad';
  const status = CREATIVE_STATUSES.has(payload.status) ? payload.status : 'draft';
  const channel = CHANNEL_LABELS[payload.targetChannel] ? payload.targetChannel : 'meta_fb';

  d.prepare(`
    INSERT INTO product_test_creatives (
      id, product_id, test_item_id, code, title, creative_type, angle, hook, primary_copy,
      headline, cta, visual_direction, image_prompt, image_url, target_channel, status,
      source, ai_mode, ai_model, score, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    pid,
    String(payload.testItemId || ''),
    code,
    title,
    cType,
    String(payload.angle || '').trim().slice(0, 60),
    String(payload.hook || '').trim().slice(0, 200),
    String(payload.primaryCopy || '').trim().slice(0, 1500),
    String(payload.headline || '').trim().slice(0, 120),
    String(payload.cta || '立即選購').trim().slice(0, 40),
    String(payload.visualDirection || '').trim().slice(0, 600),
    String(payload.imagePrompt || '').trim().slice(0, 800),
    String(payload.imageUrl || '').trim().slice(0, 500),
    channel,
    status,
    payload.source === 'ai' ? 'ai' : 'manual',
    String(payload.aiMode || ''),
    String(payload.aiModel || ''),
    Math.round(clampNum(payload.score != null ? payload.score : 82, 1, 100, 82)),
    ts,
    ts
  );
  const saved = d.prepare('SELECT * FROM product_test_creatives WHERE id = ?').get(id);
  return hydrateCreativeRow(saved);
}

function updateProductCreative(d, creativeId, payload = {}) {
  const row = d.prepare('SELECT * FROM product_test_creatives WHERE id = ?').get(String(creativeId));
  if (!row) {
    const err = new Error('创意记录不存在');
    err.status = 404;
    throw err;
  }
  const ts = nowIso();
  const title = payload.title != null ? String(payload.title).trim().slice(0, 120) : row.title;
  if (!title) {
    const err = new Error('创意标题不能为空');
    err.status = 400;
    throw err;
  }
  d.prepare(`
    UPDATE product_test_creatives SET
      title = ?, creative_type = ?, angle = ?, hook = ?, primary_copy = ?,
      headline = ?, cta = ?, visual_direction = ?, image_prompt = ?, image_url = ?,
      target_channel = ?, status = ?, score = ?, updated_at = ?
    WHERE id = ?
  `).run(
    title,
    payload.creativeType && CREATIVE_TYPES[payload.creativeType] ? payload.creativeType : row.creative_type,
    payload.angle != null ? String(payload.angle).trim().slice(0, 60) : row.angle,
    payload.hook != null ? String(payload.hook).trim().slice(0, 200) : row.hook,
    payload.primaryCopy != null ? String(payload.primaryCopy).trim().slice(0, 1500) : row.primary_copy,
    payload.headline != null ? String(payload.headline).trim().slice(0, 120) : row.headline,
    payload.cta != null ? String(payload.cta).trim().slice(0, 40) : row.cta,
    payload.visualDirection != null ? String(payload.visualDirection).trim().slice(0, 600) : row.visual_direction,
    payload.imagePrompt != null ? String(payload.imagePrompt).trim().slice(0, 800) : row.image_prompt,
    payload.imageUrl != null ? String(payload.imageUrl).trim().slice(0, 500) : row.image_url,
    payload.targetChannel && CHANNEL_LABELS[payload.targetChannel] ? payload.targetChannel : row.target_channel,
    payload.status && CREATIVE_STATUSES.has(payload.status) ? payload.status : row.status,
    payload.score != null ? Math.round(clampNum(payload.score, 1, 100, row.score)) : Number(row.score),
    ts,
    row.id
  );
  return hydrateCreativeRow(d.prepare('SELECT * FROM product_test_creatives WHERE id = ?').get(row.id));
}

function deleteProductCreative(d, creativeId) {
  const row = d.prepare('SELECT id, product_id FROM product_test_creatives WHERE id = ?').get(String(creativeId));
  if (!row) {
    const err = new Error('创意记录不存在');
    err.status = 404;
    throw err;
  }
  d.prepare('DELETE FROM product_test_creatives WHERE id = ?').run(row.id);
  return { ok: true, id: row.id, productId: Number(row.product_id) };
}

function buildFallbackCreatives(product, m, opts = {}) {
  const count = Math.round(clampNum(opts.count || 3, 1, 6, 3));
  const channel = CHANNEL_LABELS[opts.channel] ? opts.channel : 'meta_fb';
  const prefType = CREATIVE_TYPES[opts.creativeType] ? opts.creativeType : 'mixed';
  const shortTitle = String((product && product.title) || '人气爆款单品').replace(/【[^】]*】/g, '').trim().slice(0, 22);
  const priceTag = m.sellPrice > 0 ? `NT$${m.sellPrice}` : '限时特惠价';
  const saveTag = m.listPrice > m.sellPrice + 30 ? `现省 NT$${m.listPrice - m.sellPrice}` : '限时新客优享';
  const audience = opts.targetAudience || `台湾 ${m.genderLabel} 穿搭人群`;
  const customHint = String(opts.instruction || '').trim();

  const blueprints = [
    {
      creativeType: prefType === 'mixed' ? 'image_ad' : prefType,
      angle: '痛点解决 / 显瘦百搭',
      title: `痛点切入 · ${shortTitle.slice(0, 12)}实穿版型`,
      hook: `还在烦恼出门怎么搭？这件「${shortTitle.slice(0, 14)}」一穿直接显比例！`,
      primaryCopy: `每天出门都在衣柜前犹豫？${shortTitle}专为${audience}剪裁打造，不挑身形、舒适透气又百搭。${customHint ? `重点亮点：${customHint}。` : ''}现在入手只要 ${priceTag}（${saveTag}），现货快速出货，点击下方立即挑选你的尺寸！`,
      headline: `${shortTitle.slice(0, 16)} · ${priceTag} 现货直发`,
      cta: '立即選購',
      visualDirection: `左右对比或半身实拍构图：保留商品原版颜色与廓形，上方醒目大字突出核心卖点，右下角放价格角标 ${priceTag}，背景为干净柔和自然光棚拍。`,
      imagePrompt: `Clean e-commerce hero advertising poster for ${shortTitle}, faithful to the reference product's exact color, texture and silhouette, bright natural studio lighting, modern minimal fashion editorial layout, clean neutral backdrop, high conversion product photography, no distorted logos`,
      score: 88
    },
    {
      creativeType: prefType === 'mixed' ? 'short_video' : prefType,
      angle: '场景穿搭 / 一衣多穿',
      title: `3秒开场短视频 · 1件搞定3种日常场景`,
      hook: `只换下装不换主角！看这件「${shortTitle.slice(0, 12)}」怎么穿出 3 种高级感`,
      primaryCopy: `【0-3秒】手持商品入镜＋字幕「实穿度拉满的宝藏单品」\n【4-10秒】快速切换通勤 / 周末咖啡馆 / 轻松出游 3 套实穿效果，特写版型与面料细节\n【11-15秒】口播引导：${priceTag} 限时现货，${saveTag}，点击下方连结趁尺码齐全赶紧带走！${customHint ? `\n【补充强调】${customHint}` : ''}`,
      headline: `一衣多穿实测 · 通勤约会都好看`,
      cta: '逛逛看',
      visualDirection: `9:16 竖屏快节奏换装分镜，前 3 秒强反差钩子字幕居中，中段给足面料近景与上身动态展示，结尾 3 秒定格价格卡片与行动指引。`,
      imagePrompt: `Lifestyle street-style fashion lookbook shot featuring the exact reference product ${shortTitle}, natural daylight urban cafe background, effortless Taipei modern styling, crisp focus on garment drape and fabric detail, high-end commercial ad photography`,
      score: 86
    },
    {
      creativeType: prefType === 'mixed' ? 'carousel' : prefType,
      angle: '细节质感 / 口碑种草',
      title: `细节轮播卡片 · 版型×面料×实拍对比`,
      hook: `实拍无滤镜！拉近看「${shortTitle.slice(0, 12)}」的做工细节为什么回单率这么高`,
      primaryCopy: `卡片1：主视觉全身实拍＋「${priceTag}」高性价比钩子\n卡片2：放大面料纹理与车线细节，强调耐穿不起球\n卡片3：多色/尺码选择一览，现货库存充足\n卡片4：限时活动收尾（${saveTag}），点击马上加购！${customHint ? `（${customHint}）` : ''}`,
      headline: `细节拉满 · 实拍好评推荐`,
      cta: '領取優惠',
      visualDirection: `4 张 1:1 轮播图组：图1整套吸睛主图、图2局部细节微距放大、图3卖点图标拆解、图4促销权益与现货承诺。`,
      imagePrompt: `High-detail studio flatlay and close-up fabric texture showcase of the exact reference product ${shortTitle}, clean Scandinavian minimalist e-commerce aesthetic, soft shadow, balanced composition for carousel ad card`,
      score: 84
    },
    {
      creativeType: prefType === 'mixed' ? 'ugc_review' : prefType,
      angle: '真实开箱 / 素人种草',
      title: `UGC 实穿开箱 · 真实买家好评视角`,
      hook: `本来只是抱着试试看的心态下单，结果一收到直接想包色…`,
      primaryCopy: `老实说这个价位（${priceTag}）本来没抱太高期待，结果一穿上版型直接惊艳！面料亲肤完全不扎，日常上班或周末出门随手一搭就很有型。${customHint ? `${customHint}，` : ''}趁现在 ${saveTag} 还有现货尺码，姐妹们闭眼冲不踩雷！`,
      headline: `实穿好评不断 · ${priceTag} 限时入手`,
      cta: '立即選購',
      visualDirection: `手机自然光对镜试穿/开箱第一视角风格，画面真实有生活感，配原生社交贴文气泡字幕降低广告防备心。`,
      imagePrompt: `Authentic natural daylight mirror-selfie style fashion ad photo wearing the exact reference product ${shortTitle}, warm cozy minimalist apartment background, genuine UGC social commerce aesthetic, sharp product accuracy`,
      score: 85
    },
    {
      creativeType: prefType === 'mixed' ? 'image_ad' : prefType,
      angle: '限时稀缺 / 促销冲量',
      title: `强转化促销图 · 限时价与现货提醒`,
      hook: `限时直降！${priceTag} 就能带走的热卖款，热门尺码补货有限`,
      primaryCopy: `超人气「${shortTitle}」热销补货到！原价参考 NT$${Math.max(m.listPrice, m.sellPrice)}，本轮测款活动直享 ${priceTag}（${saveTag}）。库存实时扣减，喜欢直接下单锁定现货！${customHint ? `亮点：${customHint}。` : ''}`,
      headline: `限时特惠 ${priceTag} · 现货速发`,
      cta: '立即搶購',
      visualDirection: `高对比度转化海报：商品主体占画面 65%，清晰突出价格对比与限时权益条，底部明确 CTA 引导。`,
      imagePrompt: `High-conversion clean fashion e-commerce promotional photo featuring the exact reference product ${shortTitle}, crisp studio key light, subtle warm neutral backdrop, generous negative space at top for headline overlay, ultra-clean commercial finish`,
      score: 83
    }
  ];

  return blueprints.slice(0, count).map((bp) => Object.assign({}, bp, { targetChannel: channel }));
}

async function generateCreativesForProduct(d, dbMod, aiMod, aiConfig, productId, opts = {}) {
  const pid = Number(productId);
  if (!Number.isInteger(pid) || pid <= 0) {
    const err = new Error('无效的商品 ID');
    err.status = 400;
    throw err;
  }
  const product = dbMod.getProductById(pid, { light: true });
  if (!product) {
    const err = new Error(`未在商品库中找到商品 #${pid}`);
    err.status = 404;
    throw err;
  }

  const m = resolveProductMetrics(product);
  const count = Math.round(clampNum(opts.count != null ? opts.count : 3, 1, 5, 3));
  const creativeType = CREATIVE_TYPES[opts.creativeType] ? opts.creativeType : 'mixed';
  const latestItem = opts.testItemId
    ? d.prepare('SELECT * FROM product_test_items WHERE id = ?').get(String(opts.testItemId))
    : d.prepare('SELECT * FROM product_test_items WHERE product_id = ? ORDER BY updated_at DESC LIMIT 1').get(pid);
  const channel = CHANNEL_LABELS[opts.channel]
    ? opts.channel
    : ((latestItem && latestItem.channel) || 'meta_fb');
  const targetAudience = String(opts.targetAudience || (latestItem && latestItem.target_audience) || `台湾 ${m.genderLabel} 穿搭与网购人群`).trim();
  const instruction = String(opts.instruction || '').trim().slice(0, 300);
  const withImage = Boolean(opts.withImage);

  const existingTitles = d.prepare('SELECT title, angle FROM product_test_creatives WHERE product_id = ? ORDER BY created_at DESC LIMIT 10')
    .all(pid)
    .map((r) => `${r.angle || ''}：${r.title}`);

  const systemPrompt = [
    '你是资深台湾跨境电商爆款广告创意总监，精通 Facebook / Instagram / TikTok 高点击高转化测款创意策划。',
    '请为指定商品生成差异化测试创意（不同切入角度、强钩子 Hook、可直接投放的中文主文案、卡片短标题、CTA、视觉分镜说明及英文生图 Prompt）。',
    '必须只输出合法 JSON，不要附带任何额外解释。'
  ].join('\n');

  const userPrompt = [
    `商品名称：${product.title}`,
    `商品类目：${m.catText}｜性别定位：${m.genderLabel}｜季节：${m.season}`,
    `售价：NT$${m.sellPrice}（原价 NT$${m.listPrice}，预估毛利率 ${m.grossMarginPct}%）｜库存：${m.totalStock}`,
    product.description ? `商品卖点简介：${String(product.description).replace(/<[^>]+>/g, ' ').trim().slice(0, 220)}` : '',
    `投放渠道：${CHANNEL_LABELS[channel] || channel}`,
    `目标受众：${targetAudience}`,
    `创意类型偏好：${creativeType === 'mixed' ? '多样化组合（在 image_ad / carousel / short_video / ugc_review 中搭配）' : CREATIVE_TYPES[creativeType]}`,
    `生成条数：严格生成 ${count} 条角度互不重复的测试创意`,
    existingTitles.length ? `该商品创意库已有创意（请避开重复角度）：${existingTitles.join('；')}` : '',
    instruction ? `运营附加要求：${instruction}` : '',
    '',
    '请严格输出以下 JSON：',
    '{',
    '  "creatives": [',
    '    {',
    '      "title": "创意方案短名称（10-24字）",',
    '      "creativeType": "image_ad|carousel|short_video|ugc_review",',
    '      "angle": "切入角度（如 痛点解决/场景穿搭/材质细节/UGC种草/限时促销）",',
    '      "hook": "黄金前3秒开场钩子或主视觉大字（15-45字）",',
    '      "primaryCopy": "完整广告主文案（60-180字，若是短视频则写分秒脚本，自然有转化力）",',
    '      "headline": "广告卡片短标题（8-24字）",',
    '      "cta": "立即選購|逛逛看|領取優惠|立即搶購",',
    '      "visualDirection": "画面构图/拍摄分镜/视觉重点说明（30-120字）",',
    '      "imagePrompt": "Detailed English commercial fashion ad image prompt preserving the exact reference product appearance, no watermark text",',
    '      "score": 75到98整数',
    '    }',
    '  ]',
    '}'
  ].filter(Boolean).join('\n');

  let mode = 'rule';
  let aiModel = '';
  let notice = '';
  let rawCreatives = [];

  if (aiMod && typeof aiMod.callChatScene === 'function' && aiConfig && aiConfig.enabled && aiConfig.apiKey) {
    const refUrl = aiMod.resolveProductRefImageUrl ? aiMod.resolveProductRefImageUrl(product) : m.mainImage;
    const refSpecs = refUrl ? [{ url: refUrl, label: product.title }] : [];
    const aiRes = (aiMod.callVisionChatScene && refSpecs.length)
      ? await aiMod.callVisionChatScene(aiConfig, 'product_test_creative', userPrompt, systemPrompt, refSpecs)
      : await aiMod.callChatScene(aiConfig, 'product_test_creative', userPrompt, systemPrompt);
    if (aiRes && aiRes.ok && aiRes.mode === 'live' && aiRes.content) {
      const parsed = aiMod.extractJsonFromText(aiRes.content);
      const list = parsed && Array.isArray(parsed.creatives) ? parsed.creatives : (Array.isArray(parsed) ? parsed : []);
      if (list.length) {
        mode = 'live';
        aiModel = aiRes.model || '';
        rawCreatives = list.slice(0, count).map((it, idx) => ({
          title: String(it.title || `AI 测款创意 ${idx + 1}`).trim().slice(0, 120),
          creativeType: CREATIVE_TYPES[it.creativeType] ? it.creativeType : (creativeType === 'mixed' ? 'image_ad' : creativeType),
          angle: String(it.angle || '卖点切入').trim().slice(0, 60),
          hook: String(it.hook || '').trim().slice(0, 200),
          primaryCopy: String(it.primaryCopy || '').trim().slice(0, 1500),
          headline: String(it.headline || product.title).trim().slice(0, 120),
          cta: String(it.cta || '立即選購').trim().slice(0, 40),
          visualDirection: String(it.visualDirection || '').trim().slice(0, 600),
          imagePrompt: String(it.imagePrompt || '').trim().slice(0, 800),
          targetChannel: channel,
          score: Math.round(clampNum(it.score, 60, 99, 86))
        }));
      } else {
        notice = 'AI 返回创意 JSON 解析失败，已自动回退结构化测款创意模板';
      }
    } else if (aiRes && aiRes.error) {
      notice = `AI 中转调用失败（${aiRes.error}），已自动回退结构化测款创意模板`;
    }
  } else {
    notice = 'AI 中转未启用，已按商品属性与测款渠道生成结构化创意模板（启用 AI 中转后将由大模型定制）';
  }

  if (!rawCreatives.length) {
    rawCreatives = buildFallbackCreatives(product, m, { count, channel, creativeType, targetAudience, instruction });
  }

  // Optional AI image generation for creatives if explicitly checked by user
  let imageGeneratedCount = 0;
  let imageWarn = '';
  if (withImage && aiMod && typeof aiMod.callImageScene === 'function' && aiConfig && aiConfig.enabled && aiConfig.apiKey) {
    const refUrl = aiMod.resolveProductRefImageUrl ? aiMod.resolveProductRefImageUrl(product) : m.mainImage;
    const refSpecs = refUrl ? [{ url: refUrl, label: product.title }] : [];
    for (let i = 0; i < Math.min(rawCreatives.length, 3); i++) {
      const cr = rawCreatives[i];
      const imgPrompt = cr.imagePrompt
        || `Clean high-conversion fashion e-commerce ad photo for ${product.title}, preserving the exact reference product shape, color and fabric, soft studio lighting, minimalist modern styling`;
      try {
        const imgRes = await aiMod.callImageScene(aiConfig, 'product_test_image', imgPrompt, 'pt_creative', {
          size: '1024x1024',
          referenceImages: refSpecs
        });
        if (imgRes && imgRes.ok && imgRes.imageUrl) {
          cr.imageUrl = imgRes.imageUrl;
          imageGeneratedCount++;
        } else if (imgRes && imgRes.error && !imageWarn) {
          imageWarn = imgRes.error;
        }
      } catch (e) {
        if (!imageWarn) imageWarn = e.message || 'AI 生图失败';
      }
    }
  } else if (withImage && (!aiConfig || !aiConfig.enabled || !aiConfig.apiKey)) {
    imageWarn = 'AI 中转未启用，跳过创意生图，已保留生图 Prompt';
  }

  const created = [];
  for (const cr of rawCreatives) {
    const saved = createProductCreative(d, pid, Object.assign({}, cr, {
      testItemId: latestItem ? latestItem.id : String(opts.testItemId || ''),
      source: 'ai',
      aiMode: mode,
      aiModel
    }));
    created.push(saved);
  }

  const combinedNotice = [notice, imageWarn].filter(Boolean).join('；');
  dbMod.addSyncLog(
    'AI 生成商品测试创意',
    mode,
    `#${pid} ${String(product.title || '').slice(0, 20)}`,
    created.length,
    'ok',
    combinedNotice || `为商品 #${pid} 手动触发生成 ${created.length} 条测试创意${imageGeneratedCount ? `（含 ${imageGeneratedCount} 张 AI 创意图）` : ''}`
  );

  return {
    ok: true,
    mode,
    aiModel,
    notice: combinedNotice,
    imageGeneratedCount,
    created,
    ...listProductCreatives(d, dbMod, pid)
  };
}

async function generateCreativeImage(d, dbMod, aiMod, aiConfig, creativeId, opts = {}) {
  const row = d.prepare('SELECT * FROM product_test_creatives WHERE id = ?').get(String(creativeId));
  if (!row) {
    const err = new Error('创意记录不存在');
    err.status = 404;
    throw err;
  }
  const product = dbMod.getProductById(Number(row.product_id), { light: true });
  if (!product) {
    const err = new Error('未找到该创意关联的商品');
    err.status = 404;
    throw err;
  }
  if (!aiConfig || !aiConfig.enabled || !aiConfig.apiKey) {
    const err = new Error('请先在「系统管理 → API 配置 → AI 中转站」启用并配置生图模型');
    err.status = 400;
    throw err;
  }
  const refUrl = aiMod.resolveProductRefImageUrl ? aiMod.resolveProductRefImageUrl(product) : resolveProductMetrics(product).mainImage;
  const refSpecs = refUrl ? [{ url: refUrl, label: product.title }] : [];
  const prompt = String(opts.prompt || row.image_prompt || '').trim()
    || `High-conversion commercial fashion advertising visual for ${product.title}. Visual direction: ${row.visual_direction || row.hook || 'clean studio lighting'}. Strictly preserve the exact garment/product color, pattern, silhouette and details from the reference image. Clean editorial background, no garbled text.`;

  const imgRes = await aiMod.callImageScene(aiConfig, 'product_test_image', prompt, 'pt_creative', {
    size: opts.size || '1024x1024',
    referenceImages: refSpecs
  });
  if (!imgRes || !imgRes.ok || !imgRes.imageUrl) {
    const err = new Error((imgRes && imgRes.error) || 'AI 生成创意图失败');
    err.status = 502;
    throw err;
  }
  const updated = updateProductCreative(d, row.id, {
    imageUrl: imgRes.imageUrl,
    imagePrompt: prompt
  });
  dbMod.addSyncLog('AI 生成测试创意图', 'live', `${row.code} (#${row.product_id})`, 1, 'ok', `模型 ${imgRes.model || ''}，协议 ${imgRes.protocol || 'default'}`);
  return {
    ok: true,
    creative: updated,
    imageUrl: imgRes.imageUrl,
    model: imgRes.model || ''
  };
}

module.exports = {
  STRATEGY_DEFS,
  BUDGET_PROFILE_MULT,
  CHANNEL_LABELS,
  BID_STRATEGY_LABELS,
  CREATIVE_TYPES,
  initProductTestSchema,
  computeSmartTestConfig,
  getProductTestSummary,
  listTestSets,
  createManualTestSet,
  addItemsToTestSet,
  aiSelectTestProducts,
  updateTestSet,
  deleteTestSet,
  updateTestItem,
  bulkUpdateTestItems,
  deleteTestItems,
  listProductCreatives,
  createProductCreative,
  updateProductCreative,
  deleteProductCreative,
  generateCreativesForProduct,
  generateCreativeImage
};
