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
  meta_fb: 'Facebook',
  meta_ig: 'Instagram',
  tiktok: 'TikTok',
  google_pmax: 'Google PMax',
  line_lap: 'LINE LAP'
};

const CHANNEL_SPECS = {
  meta_fb: {
    key: 'meta_fb',
    label: 'Facebook',
    shortLabel: 'Facebook',
    placements: '动态消息 Feed / Reels / Marketplace / 右栏广告',
    aspectRatios: ['1:1 (1080×1080)', '4:5 (1080×1350)', '9:16 Reels (1080×1920)'],
    imageSize: '1024x1024',
    recommendedTypes: ['image_ad', 'carousel', 'short_video', 'ugc_review'],
    copyRules: {
      primaryMaxChars: 125,
      primarySummary: '主文案前 125 字符内抛出核心痛点与优惠（折叠前完整可读）',
      headlineMaxChars: 40,
      headlineSummary: '短标题建议 ≤ 40 字符，突出核心利益点/价格',
      hookRule: '前 3 秒或主图首屏直给痛点、实穿效果或限时价格钩子'
    },
    videoRule: '建议 15 秒内，前 3 秒强视觉钩子＋静音可读大字幕，9:16 竖屏或 4:5 信息流比例',
    visualSpec: '画面主体清晰占比 60%+，图面文字占比建议 <20%，避免夸张前后对比与绝对化违禁用词',
    ctaOptions: ['立即選購', '了解更多', '領取優惠', '立即搶購'],
    promptGuide: '【Facebook 广告素材标准规范】版位：Feed(1:1/4:5) & Reels(9:16)；主文案前 125 字内给出核心痛点与行动钩子（不折叠）；短标题 ≤40 字；视频建议 ≤15 秒且前 3 秒必须出现商品主体与字幕钩子；图面文字占比 <20%，严禁夸大对比/违禁词；标准 CTA：立即選購 / 了解更多 / 領取優惠。'
  },
  meta_ig: {
    key: 'meta_ig',
    label: 'Instagram',
    shortLabel: 'Instagram',
    placements: 'IG Feed / Stories / Reels / Explore',
    aspectRatios: ['4:5 Feed (1080×1350)', '9:16 Stories/Reels (1080×1920)', '1:1 (1080×1080)'],
    imageSize: '1024x1024',
    recommendedTypes: ['image_ad', 'carousel', 'short_video', 'ugc_review'],
    copyRules: {
      primaryMaxChars: 125,
      primarySummary: '首句 125 字符内直入视觉/穿搭主题，可配 3-5 个精准话题标签',
      headlineMaxChars: 35,
      headlineSummary: '短标题 ≤ 35 字符，强调氛围感与穿搭价值',
      hookRule: '以高颜值上身场景、氛围光影或第一视角试穿开场'
    },
    videoRule: 'Reels/Stories 建议 7-15 秒竖屏，顶部留 14%、底部留 20% UI 安全区避开头像与按钮',
    visualSpec: '强调时尚氛围感与自然实拍质感，低广告感，优先生活穿搭/细节近景与柔和色调',
    ctaOptions: ['立即選購', '逛逛看', '了解更多'],
    promptGuide: '【Instagram 广告素材标准规范】版位：Feed(4:5/1:1) & Stories/Reels(9:16)；主文案前 125 字简洁有穿搭种草感；短标题 ≤35 字；Reels 建议 7-15 秒并遵守顶部 14%/底部 20% 安全区；视觉强审美低广告感，优先真实上身穿搭与氛围光影；标准 CTA：立即選購 / 逛逛看。'
  },
  tiktok: {
    key: 'tiktok',
    label: 'TikTok',
    shortLabel: 'TikTok',
    placements: 'TikTok In-Feed 信息流 / Spark Ads',
    aspectRatios: ['9:16 全屏竖屏 (1080×1920)'],
    imageSize: '1024x1024',
    recommendedTypes: ['short_video', 'ugc_review', 'image_ad'],
    copyRules: {
      primaryMaxChars: 100,
      primarySummary: '配文 40-100 字符口语化精炼表达，画面大字钩子 8-16 字',
      headlineMaxChars: 30,
      headlineSummary: '短标题 ≤ 30 字符，强好奇心或痛点反差',
      hookRule: '前 2-3 秒强反差动作/提问/痛点直击，立刻锁住滑屏手指'
    },
    videoRule: '9-21 秒黄金转化节奏，9:16 全屏竖屏，底部 25% 与右侧 15% 避让点赞/文案安全区，配快节奏口播与字幕',
    visualSpec: '强原生 UGC 开箱/实穿对比/快切分镜风格，真实生活光线，避免传统硬广海报感',
    ctaOptions: ['立即選購', '立即搶購', '逛逛看'],
    promptGuide: '【TikTok 广告素材标准规范】版位：9:16 全屏竖屏 In-Feed / Spark Ads；前 2-3 秒强反差/痛点开场钩子；配文 40-100 字口语化，短标题 ≤30 字；视频 9-21 秒快节奏分镜，遵守底部 25% 和右侧 15% 安全区；优先 UGC 真人开箱/实穿风格；标准 CTA：立即選購 / 立即搶購。'
  },
  google_pmax: {
    key: 'google_pmax',
    label: 'Google PMax',
    shortLabel: 'Google PMax',
    placements: 'YouTube / Discover / Display / Shopping / Gmail',
    aspectRatios: ['1.91:1 横图 (1200×628)', '1:1 方图 (1200×1200)', '4:5 竖图 (960×1200)'],
    imageSize: '1024x1024',
    recommendedTypes: ['image_ad', 'carousel', 'short_video'],
    copyRules: {
      primaryMaxChars: 90,
      primarySummary: '描述文案 ≤ 90 字符，清晰传递商品品类、核心功能与价格/现货优势',
      headlineMaxChars: 30,
      headlineSummary: '短标题 ≤ 30 字符（便于多组标题自动轮播组合），长标题 ≤ 90 字符',
      hookRule: '直白搜索意图匹配：品类词 + 核心卖点 + 价格/促销权益'
    },
    videoRule: 'YouTube 建议 10-30 秒，前 5 秒清晰展示商品全貌、核心卖点与品牌标识',
    visualSpec: '高清干净商品主体图（白底/浅色或极简场景），无杂乱贴纸、无大面积叠字，便于多版位自动裁切',
    ctaOptions: ['立即選購', '了解更多', '領取優惠'],
    promptGuide: '【Google PMax 素材标准规范】多版位素材组合（1.91:1 横图 / 1:1 方图 / 4:5 竖图）；短标题严格 ≤30 字、描述 ≤90 字，直白命中搜索购买意图（品类+卖点+价格）；视觉要求干净高清商品主体、无多余叠字贴纸，便于多版位自动裁切；标准 CTA：立即選購 / 了解更多。'
  },
  line_lap: {
    key: 'line_lap',
    label: 'LINE LAP',
    shortLabel: 'LINE LAP',
    placements: 'LINE 聊天列表 / VOOM / LINE TODAY / 钱包',
    aspectRatios: ['1:1 方形 (1080×1080)', '1.91:1 卡片 (1200×628)', '9:16 VOOM (1080×1920)'],
    imageSize: '1024x1024',
    recommendedTypes: ['image_ad', 'carousel', 'short_video'],
    copyRules: {
      primaryMaxChars: 75,
      primarySummary: '内文严格精简在 75 字符以内，亲切自然台湾口吻，直给优惠与现货',
      headlineMaxChars: 20,
      headlineSummary: '标题建议 ≤ 20 字符，一眼看懂商品与促销钩子',
      hookRule: '小图缩略图下仍一眼看清商品主体与价格/折扣卖点'
    },
    videoRule: '5-15 秒轻快直给，适配台湾本地移动端碎片化浏览场景，静音字幕清晰',
    visualSpec: '小尺寸高辨识度构图，主体放大居中，利益点清晰简洁（如现货、限时特惠、高CP值）',
    ctaOptions: ['立即選購', '查看詳情', '領取優惠'],
    promptGuide: '【LINE LAP 素材标准规范】版位：LINE 聊天列表/VOOM/TODAY（1:1 / 1.91:1 / 9:16）；标题精简 ≤20 字、内文 ≤75 字，符合台湾本地亲切口吻；构图强调小屏高辨识度与清晰主体、直给高 CP 值/现货利益点；标准 CTA：立即選購 / 查看詳情 / 領取優惠。'
  }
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

function parseOptionalNum(val, min, max, digits) {
  if (val === undefined) return undefined;
  if (val === null || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  const clamped = Math.max(min, Math.min(max, n));
  if (digits === 0) return Math.round(clamped);
  if (typeof digits === 'number') return Number(clamped.toFixed(digits));
  return clamped;
}

function toOptionalNum(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

function normalizeChannels(rawChannels, fallbackChannel) {
  let arr = [];
  if (Array.isArray(rawChannels)) {
    arr = rawChannels;
  } else if (typeof rawChannels === 'string' && rawChannels.trim()) {
    const trimmed = rawChannels.trim();
    if (trimmed.startsWith('[')) {
      const parsed = safeJsonParse(trimmed, []);
      if (Array.isArray(parsed)) arr = parsed;
    } else {
      arr = trimmed.split(',').map((s) => s.trim());
    }
  }
  const clean = [];
  const seen = new Set();
  for (const ch of arr) {
    const key = String(ch || '').trim();
    if (key && CHANNEL_SPECS[key] && !seen.has(key)) {
      seen.add(key);
      clean.push(key);
    }
  }
  if (!clean.length) {
    const fb = String(fallbackChannel || '').trim();
    clean.push(CHANNEL_SPECS[fb] ? fb : 'meta_fb');
  }
  return clean;
}

function getChannelSpecSummary(channelKeys) {
  const keys = normalizeChannels(channelKeys);
  return keys.map((k) => {
    const sp = CHANNEL_SPECS[k];
    if (!sp) return '';
    return `${sp.label}（${sp.aspectRatios.slice(0, 2).join(' / ')} · 正文≤${sp.copyRules.primaryMaxChars}字 · 标题≤${sp.copyRules.headlineMaxChars}字）`;
  }).filter(Boolean).join('；');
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
      test_budget REAL DEFAULT NULL,
      daily_budget REAL DEFAULT NULL,
      test_days INTEGER DEFAULT NULL,
      budget_currency TEXT NOT NULL DEFAULT 'TWD',
      channel TEXT NOT NULL DEFAULT 'meta_fb',
      channels_json TEXT NOT NULL DEFAULT '["meta_fb"]',
      bid_strategy TEXT NOT NULL DEFAULT '',
      target_audience TEXT DEFAULT '',
      target_cpa REAL DEFAULT NULL,
      target_roas REAL DEFAULT NULL,
      target_ctr REAL DEFAULT NULL,
      stop_loss_spend REAL DEFAULT NULL,
      scale_rule TEXT DEFAULT '',
      creative_count_plan INTEGER DEFAULT NULL,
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
      channel_spec_snapshot TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'draft',
      source TEXT NOT NULL DEFAULT 'ai',
      ai_mode TEXT DEFAULT '',
      ai_model TEXT DEFAULT '',
      score INTEGER DEFAULT 80,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  // Safe migration for existing SQLite databases where product_test_items had NOT NULL constraints or lacked channels_json
  const itemCols = d.prepare('PRAGMA table_info(product_test_items)').all();
  const hasChannelsJson = itemCols.some((c) => c.name === 'channels_json');
  const budgetCol = itemCols.find((c) => c.name === 'test_budget');
  if (!hasChannelsJson || (budgetCol && Number(budgetCol.notnull) === 1)) {
    d.exec('PRAGMA foreign_keys = OFF');
    d.exec('BEGIN');
    try {
      d.exec(`
        CREATE TABLE product_test_items_v2 (
          id TEXT PRIMARY KEY,
          set_id TEXT NOT NULL,
          product_id INTEGER NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          selection_source TEXT NOT NULL DEFAULT 'ai',
          priority_score INTEGER DEFAULT 75,
          selection_reason TEXT DEFAULT '',
          test_budget REAL DEFAULT NULL,
          daily_budget REAL DEFAULT NULL,
          test_days INTEGER DEFAULT NULL,
          budget_currency TEXT NOT NULL DEFAULT 'TWD',
          channel TEXT NOT NULL DEFAULT 'meta_fb',
          channels_json TEXT NOT NULL DEFAULT '["meta_fb"]',
          bid_strategy TEXT NOT NULL DEFAULT '',
          target_audience TEXT DEFAULT '',
          target_cpa REAL DEFAULT NULL,
          target_roas REAL DEFAULT NULL,
          target_ctr REAL DEFAULT NULL,
          stop_loss_spend REAL DEFAULT NULL,
          scale_rule TEXT DEFAULT '',
          creative_count_plan INTEGER DEFAULT NULL,
          smart_defaults_json TEXT DEFAULT '{}',
          is_customized INTEGER DEFAULT 0,
          note TEXT DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE(set_id, product_id),
          FOREIGN KEY (set_id) REFERENCES product_test_sets(id) ON DELETE CASCADE
        );
      `);
      const chExpr = hasChannelsJson
        ? "COALESCE(NULLIF(channels_json, ''), '[\"' || COALESCE(NULLIF(channel, ''), 'meta_fb') || '\"]')"
        : "'[\"' || COALESCE(NULLIF(channel, ''), 'meta_fb') || '\"]'";
      d.exec(`
        INSERT INTO product_test_items_v2 (
          id, set_id, product_id, status, selection_source, priority_score, selection_reason,
          test_budget, daily_budget, test_days, budget_currency, channel, channels_json, bid_strategy,
          target_audience, target_cpa, target_roas, target_ctr, stop_loss_spend, scale_rule,
          creative_count_plan, smart_defaults_json, is_customized, note, created_at, updated_at
        )
        SELECT
          id, set_id, product_id, status, selection_source, priority_score, selection_reason,
          test_budget, daily_budget, test_days, budget_currency, COALESCE(NULLIF(channel, ''), 'meta_fb'),
          ${chExpr},
          COALESCE(bid_strategy, ''),
          target_audience, target_cpa, target_roas, target_ctr, stop_loss_spend, scale_rule,
          creative_count_plan, smart_defaults_json, is_customized, note, created_at, updated_at
        FROM product_test_items;
      `);
      d.exec('DROP TABLE product_test_items');
      d.exec('ALTER TABLE product_test_items_v2 RENAME TO product_test_items');
      d.exec('COMMIT');
    } catch (err) {
      try { d.exec('ROLLBACK'); } catch (e) {}
      d.exec('PRAGMA foreign_keys = ON');
      throw err;
    }
    d.exec('PRAGMA foreign_keys = ON');
  }

  const crCols = d.prepare('PRAGMA table_info(product_test_creatives)').all();
  if (!crCols.some((c) => c.name === 'channel_spec_snapshot')) {
    d.exec("ALTER TABLE product_test_creatives ADD COLUMN channel_spec_snapshot TEXT DEFAULT ''");
  }

  d.exec(`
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
  if (m.grossMarginPct >= 60) reasons.push('高毛利溢价空间');
  else if (m.grossMarginPct >= 48) reasons.push('毛利结构稳健');
  if (m.totalStock >= 50) reasons.push('现货尺码充足');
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
  const channels = normalizeChannels(row.channels_json, row.channel);
  const testBudget = toOptionalNum(row.test_budget);
  const dailyBudget = toOptionalNum(row.daily_budget);
  const testDays = toOptionalNum(row.test_days);
  const targetCpa = toOptionalNum(row.target_cpa);
  const targetRoas = toOptionalNum(row.target_roas);
  const targetCtr = toOptionalNum(row.target_ctr);
  const stopLossSpend = toOptionalNum(row.stop_loss_spend);
  const creativeCountPlan = toOptionalNum(row.creative_count_plan);
  const bidStrategy = BID_STRATEGY_LABELS[row.bid_strategy] ? row.bid_strategy : '';
  const targetAudience = String(row.target_audience || '').trim();
  const scaleRule = String(row.scale_rule || '').trim();
  const hasConfiguredParams = Boolean(
    testBudget != null || dailyBudget != null || testDays != null ||
    bidStrategy || targetAudience || targetCpa != null ||
    targetRoas != null || targetCtr != null || stopLossSpend != null ||
    scaleRule || creativeCountPlan != null
  );
  return {
    id: row.id,
    setId: row.set_id,
    productId: pid,
    status: row.status || 'pending',
    selectionSource: row.selection_source || 'ai',
    priorityScore: Number(row.priority_score) || 75,
    selectionReason: row.selection_reason || '',
    testBudget,
    dailyBudget,
    testDays,
    budgetCurrency: row.budget_currency || 'TWD',
    channel: channels[0] || 'meta_fb',
    channels,
    bidStrategy,
    targetAudience,
    targetCpa,
    targetRoas,
    targetCtr,
    stopLossSpend,
    scaleRule,
    creativeCountPlan,
    hasConfiguredParams,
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

const AD_PKG_STATUS_LABELS = {
  pending_review: '待检',
  ready: '可投放',
  ad_created: '已建广告',
  delivering: '投放中',
  paused_void: '已暂停/作废'
};

function parseCreativeCodeNum(code) {
  const m = String(code || '').match(/(\d+)/);
  return m ? Number(m[1]) : 999999;
}

function compareCreativeCodeAsc(a, b) {
  const na = parseCreativeCodeNum(a && a.code);
  const nb = parseCreativeCodeNum(b && b.code);
  if (na !== nb) return na - nb;
  return String((a && a.code) || '').localeCompare(String((b && b.code) || ''));
}

function loadAdFlowLinkageMap(d) {
  const byPid = {};
  const byCreativeId = {};
  const byCreativeCode = {};
  try {
    const hasFlowTbl = Boolean(d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='ad_flow_products'").get());
    if (!hasFlowTbl) return { byPid, byCreativeId, byCreativeCode };
    const flowRows = d.prepare('SELECT product_id, source_creative_ids_json, extracted_creatives_json, latest_package_id FROM ad_flow_products').all();
    const hasPkgTbl = Boolean(d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='ad_packages'").get());
    const pkgRows = hasPkgTbl
      ? d.prepare('SELECT id, package_code, product_id, status, source_creative_codes_json FROM ad_packages ORDER BY updated_at DESC, created_at DESC').all()
      : [];

    const latestPkgByPid = {};
    const pkgById = {};
    for (const pr of pkgRows) {
      pkgById[pr.id] = pr;
      const pid = Number(pr.product_id);
      if (!latestPkgByPid[pid]) latestPkgByPid[pid] = pr;
      let codes = [];
      try { codes = JSON.parse(pr.source_creative_codes_json || '[]'); } catch (e) { codes = []; }
      if (Array.isArray(codes)) {
        for (const rawCode of codes) {
          const baseCode = String(rawCode || '').split('·')[0].trim();
          if (baseCode && !byCreativeCode[baseCode]) {
            byCreativeCode[baseCode] = {
              inAdFlow: true,
              packageCode: pr.package_code || '',
              packageStatus: pr.status || '',
              packageStatusLabel: AD_PKG_STATUS_LABELS[pr.status] || pr.status || ''
            };
          }
        }
      }
    }

    for (const fr of flowRows) {
      const pid = Number(fr.product_id);
      let cids = [];
      let extCrs = [];
      try { cids = JSON.parse(fr.source_creative_ids_json || '[]'); } catch (e) { cids = []; }
      try { extCrs = JSON.parse(fr.extracted_creatives_json || '[]'); } catch (e) { extCrs = []; }
      const codes = Array.isArray(extCrs) ? extCrs.map((c) => c && c.code).filter(Boolean) : [];
      const lPkg = (fr.latest_package_id && pkgById[fr.latest_package_id]) || latestPkgByPid[pid] || null;
      const pkgCode = lPkg ? (lPkg.package_code || '') : '';
      const pkgStatus = lPkg ? (lPkg.status || '') : '';
      const pkgStatusLabel = pkgStatus ? (AD_PKG_STATUS_LABELS[pkgStatus] || pkgStatus) : '已送入流转';

      byPid[pid] = {
        inAdFlow: true,
        sentCreativeIds: Array.isArray(cids) ? cids : [],
        sentCreativeCodes: codes,
        sentCount: Math.max((Array.isArray(cids) ? cids.length : 0), codes.length),
        latestPackageCode: pkgCode,
        latestPackageStatus: pkgStatus,
        latestPackageStatusLabel: pkgStatusLabel
      };

      for (const cid of (Array.isArray(cids) ? cids : [])) {
        if (cid) {
          byCreativeId[String(cid)] = {
            inAdFlow: true,
            packageCode: pkgCode,
            packageStatus: pkgStatus,
            packageStatusLabel: pkgStatusLabel
          };
        }
      }
      for (const code of codes) {
        if (code && !byCreativeCode[code]) {
          byCreativeCode[code] = {
            inAdFlow: true,
            packageCode: pkgCode,
            packageStatus: pkgStatus,
            packageStatusLabel: pkgStatusLabel
          };
        }
      }
    }
  } catch (e) {
    // non-fatal linkage lookup
  }
  return { byPid, byCreativeId, byCreativeCode };
}

function loadCreativeStatsMap(d, pids) {
  const map = {};
  if (!pids || !pids.length) return map;
  const linkage = loadAdFlowLinkageMap(d);
  const rows = d.prepare(`
    SELECT product_id,
           COUNT(*) AS raw_total,
           SUM(CASE WHEN status != 'rejected' THEN 1 ELSE 0 END) AS usable_total,
           SUM(CASE WHEN status IN ('approved', 'testing', 'winner') THEN 1 ELSE 0 END) AS confirmed,
           SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END) AS draft_cnt,
           SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) AS rejected_cnt,
           SUM(CASE WHEN status = 'winner' THEN 1 ELSE 0 END) AS winner,
           SUM(CASE WHEN source = 'ai' THEN 1 ELSE 0 END) AS ai_cnt,
           SUM(CASE WHEN image_url != '' THEN 1 ELSE 0 END) AS img_cnt
    FROM product_test_creatives
    GROUP BY product_id
  `).all();
  for (const r of rows) {
    const pid = Number(r.product_id);
    const lk = linkage.byPid[pid] || null;
    const confirmedCnt = Number(r.confirmed) || 0;
    map[pid] = {
      total: Number(r.usable_total) || 0,
      rawTotal: Number(r.raw_total) || 0,
      confirmed: confirmedCnt,
      approved: confirmedCnt,
      draft: Number(r.draft_cnt) || 0,
      rejected: Number(r.rejected_cnt) || 0,
      winner: Number(r.winner) || 0,
      aiCount: Number(r.ai_cnt) || 0,
      hasImage: Number(r.img_cnt) || 0,
      inAdFlow: Boolean(lk && lk.inAdFlow),
      sentToAdFlowCount: lk ? lk.sentCount : 0,
      adPackageCode: lk ? lk.latestPackageCode : '',
      adPackageStatus: lk ? lk.latestPackageStatus : '',
      adPackageStatusLabel: lk ? lk.latestPackageStatusLabel : ''
    };
  }
  for (const rawPid of pids) {
    const pid = Number(rawPid);
    if (!map[pid] && linkage.byPid[pid]) {
      const lk = linkage.byPid[pid];
      map[pid] = {
        total: 0,
        rawTotal: 0,
        confirmed: 0,
        approved: 0,
        draft: 0,
        rejected: 0,
        winner: 0,
        aiCount: 0,
        hasImage: 0,
        inAdFlow: true,
        sentToAdFlowCount: lk.sentCount,
        adPackageCode: lk.latestPackageCode,
        adPackageStatus: lk.latestPackageStatus,
        adPackageStatusLabel: lk.latestPackageStatusLabel
      };
    }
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
           SUM(CASE WHEN test_budget IS NOT NULL AND test_budget > 0 THEN 1 ELSE 0 END) AS configured_budget_cnt,
           COALESCE(SUM(CASE WHEN test_budget IS NOT NULL AND test_budget > 0 THEN (CASE WHEN budget_currency = 'TWD' THEN test_budget ELSE test_budget * 32 END) ELSE 0 END), 0) AS total_budget_twd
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
    configuredBudgetCount: Number(itemRow && itemRow.configured_budget_cnt) || 0,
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

  const kwFilter = String(opts.kw || '').trim().toLowerCase();
  const statusFilter = String(opts.status || '').trim();
  const sourceFilter = String(opts.source || '').trim();

  let sets = setsRaw.map((s) => {
    const items = itemsBySet[s.id] || [];
    const totalBudget = items.reduce((acc, it) => acc + (Number(it.testBudget) || 0), 0);
    const configuredBudgetCount = items.filter((it) => it.testBudget != null && it.testBudget > 0).length;
    const creativeTotal = items.reduce((acc, it) => acc + ((it.creativeStats && it.creativeStats.total) || 0), 0);
    const previewImages = items.slice(0, 4).map((it) => ({
      productId: it.productId,
      title: (it.product && it.product.title) || `商品 #${it.productId}`,
      imageUrl: (it.product && it.product.productImageUrl) || ''
    }));
    const chSet = new Set();
    for (const it of items) {
      for (const ch of (it.channels || ['meta_fb'])) chSet.add(ch);
    }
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
      configuredBudgetCount,
      totalBudget: Math.round(totalBudget),
      creativeTotal,
      previewImages,
      channelsSummary: [...chSet],
      items: opts.includeItems === false ? undefined : items
    };
  });

  if (statusFilter && statusFilter !== 'all') {
    sets = sets.filter((s) => s.status === statusFilter);
  }
  if (sourceFilter && sourceFilter !== 'all') {
    sets = sets.filter((s) => s.source === sourceFilter);
  }
  if (kwFilter) {
    sets = sets.filter((s) => {
      const itemHay = (s.items || []).map((it) => `${it.productId} ${(it.product && it.product.title) || ''}`).join(' ');
      const hay = `${s.code} ${s.name} ${s.note} ${s.aiSummary} ${itemHay}`.toLowerCase();
      return hay.includes(kwFilter);
    });
  }

  return {
    summary: getProductTestSummary(d),
    sets,
    meta: {
      strategies: STRATEGY_DEFS,
      budgetProfiles: BUDGET_PROFILE_MULT,
      channels: CHANNEL_LABELS,
      channelSpecs: CHANNEL_SPECS,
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
    channel: 'meta_fb',
    channels: ['meta_fb'],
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

  // 默认规则：渠道默认勾选 Facebook；所有测试参数与出价默认为空（选填）
  const channels = extra.channels !== undefined
    ? normalizeChannels(extra.channels, extra.channel)
    : (extra.channel ? normalizeChannels([extra.channel]) : ['meta_fb']);
  const primaryChannel = channels[0] || 'meta_fb';

  const finalBudget = extra.testBudget !== undefined ? parseOptionalNum(extra.testBudget, 1, 10000000, 0) : null;
  const finalDays = extra.testDays !== undefined ? parseOptionalNum(extra.testDays, 1, 365, 0) : null;
  const finalDaily = extra.dailyBudget !== undefined
    ? parseOptionalNum(extra.dailyBudget, 1, 5000000, 0)
    : (finalBudget != null && finalDays != null ? Math.round(finalBudget / Math.max(1, finalDays)) : null);
  const finalBid = extra.bidStrategy && BID_STRATEGY_LABELS[extra.bidStrategy] ? extra.bidStrategy : '';
  const finalAudience = extra.targetAudience != null ? String(extra.targetAudience).trim().slice(0, 240) : '';
  const finalCpa = extra.targetCpa !== undefined ? parseOptionalNum(extra.targetCpa, 1, 1000000, 0) : null;
  const finalRoas = extra.targetRoas !== undefined ? parseOptionalNum(extra.targetRoas, 0.1, 30, 2) : null;
  const finalCtr = extra.targetCtr !== undefined ? parseOptionalNum(extra.targetCtr, 0.1, 50, 2) : null;
  const finalStopLoss = extra.stopLossSpend !== undefined ? parseOptionalNum(extra.stopLossSpend, 1, 5000000, 0) : null;
  const finalScaleRule = extra.scaleRule != null ? String(extra.scaleRule).trim().slice(0, 320) : '';
  const finalCreativePlan = extra.creativeCountPlan !== undefined ? parseOptionalNum(extra.creativeCountPlan, 1, 50, 0) : null;

  const isCustomized = Boolean(
    extra.isCustomized ||
    finalBudget != null || finalDaily != null || finalDays != null ||
    finalBid || finalAudience || finalCpa != null || finalRoas != null ||
    finalCtr != null || finalStopLoss != null || finalScaleRule ||
    finalCreativePlan != null ||
    channels.length !== 1 || channels[0] !== 'meta_fb'
  );

  d.prepare(`
    INSERT OR IGNORE INTO product_test_items (
      id, set_id, product_id, status, selection_source, priority_score, selection_reason,
      test_budget, daily_budget, test_days, budget_currency, channel, channels_json, bid_strategy,
      target_audience, target_cpa, target_roas, target_ctr, stop_loss_spend, scale_rule,
      creative_count_plan, smart_defaults_json, is_customized, note, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
    CURRENCIES.has(extra.budgetCurrency) ? extra.budgetCurrency : 'TWD',
    primaryChannel,
    JSON.stringify(channels),
    finalBid,
    finalAudience,
    finalCpa,
    finalRoas,
    finalCtr,
    finalStopLoss,
    finalScaleRule,
    finalCreativePlan,
    JSON.stringify(smartSnapshot),
    isCustomized ? 1 : 0,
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
  const defaultChannels = payload.channels !== undefined ? normalizeChannels(payload.channels) : ['meta_fb'];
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
      products.length
        ? `手动选取 ${products.length} 款商品建集，默认勾选 ${defaultChannels.map((c) => CHANNEL_LABELS[c] || c).join(' / ')} 渠道，其余测试参数与出价默认留空（选填）。`
        : '已建立空测试集，可随时手动选品或使用 AI 智能补充。',
      note,
      actor || '',
      ts,
      ts
    );
    for (const pid of productIds) {
      const p = byId.get(pid);
      if (!p) continue;
      const cfg = computeSmartTestConfig(p, { strategy, budgetProfile });
      insertItemWithConfig(d, setId, p, cfg, { selectionSource: 'manual', channels: defaultChannels });
    }
    d.exec('COMMIT');
  } catch (err) {
    try { d.exec('ROLLBACK'); } catch (e) {}
    throw err;
  }

  dbMod.addSyncLog('创建商品测试集', 'manual', `${code} ${name}`, products.length, 'ok', `手动建集加入 ${products.length} 款商品（默认渠道 ${defaultChannels.join(',')}，测试参数默认留空）`);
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
  const defaultChannels = payload.channels !== undefined ? normalizeChannels(payload.channels) : ['meta_fb'];

  let added = 0;
  d.exec('BEGIN');
  try {
    for (const pid of toAddIds) {
      const p = byId.get(pid);
      if (!p) continue;
      const cfg = computeSmartTestConfig(p, { strategy, budgetProfile });
      insertItemWithConfig(d, setRow.id, p, cfg, { selectionSource: 'manual', channels: defaultChannels });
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
  const defaultChannels = payload.channels !== undefined ? normalizeChannels(payload.channels) : ['meta_fb'];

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

  let filtered = pool.filter((p) => {
    const pid = Number(p.id);
    if (existingInTarget.has(pid)) return false;
    if (excludeTested && alreadyTestedPids.has(pid)) return false;
    if (isOffShelf(p)) return false;
    return true;
  });
  if (!filtered.length && excludeTested) {
    filtered = pool.filter((p) => !existingInTarget.has(Number(p.id)) && !isOffShelf(p));
  }
  if (!filtered.length) {
    const err = new Error('符合条件的商品均已加入当前测试集');
    err.status = 400;
    throw err;
  }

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
    baseScore: s.cfg.priorityScore
  }));

  const systemPrompt = [
    '你是资深的台湾跨境电商信息流测款选品总监（擅长 Facebook / Instagram / TikTok 测款商品筛选）。',
    '请从候选商品池中精选最适合本轮测款的商品，并给出每个商品的优先级评分、选品理由及参考测款思路。',
    '只输出合法 JSON，不要 markdown 解释之外的文字。'
  ].join('\n');

  const userPrompt = [
    `测款策略：${STRATEGY_DEFS[strategy].label}（${STRATEGY_DEFS[strategy].desc}）`,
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
    '  "summary": "本轮 AI 选品思路总结（40-90字）",',
    '  "picks": [',
    '    {',
    '      "productId": 候选池中的数字ID,',
    '      "priorityScore": 70到99整数,',
    '      "selectionReason": "20-45字具体测款卖点与选品依据",',
    '      "testBudget": 参考总测试金额TWD整数(500~20000),',
    '      "testDays": 参考测试天数整数(2~14),',
    '      "targetAudience": "18-45字台湾受众画像参考",',
    '      "scaleRule": "一句简明的放量/止损参考标准"',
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
          channel: 'meta_fb',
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
    aiNotice = 'AI 中转未启用，已按商品毛利/库存/季节智能算法完成选品';
  }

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
    || `基于「${STRATEGY_DEFS[strategy].label}」策略，从商品库筛选 ${selectedEntries.length} 款高潜商品建集（默认勾选 Facebook 渠道，测试参数与出价默认留空选填）。`;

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
        selectionReason: entry.cfg.selectionReason,
        channels: defaultChannels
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

  if (payload.clearOptionalParams) {
    d.prepare(`
      UPDATE product_test_items SET
        test_budget = NULL, daily_budget = NULL, test_days = NULL,
        channel = 'meta_fb', channels_json = '["meta_fb"]', bid_strategy = '',
        target_audience = '', target_cpa = NULL, target_roas = NULL, target_ctr = NULL,
        stop_loss_spend = NULL, scale_rule = '', creative_count_plan = NULL,
        is_customized = 0, updated_at = ?
      WHERE id = ?
    `).run(ts, row.id);
    d.prepare('UPDATE product_test_sets SET updated_at = ? WHERE id = ?').run(ts, row.set_id);
    return { ok: true, id: row.id };
  }

  if (payload.applySmartDefaults || payload.resetToSmartDefaults || payload.recomputeSmartDefaults) {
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
          channel: 'meta_fb',
          channels: ['meta_fb'],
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
    const keepChannels = normalizeChannels(row.channels_json, row.channel);
    d.prepare(`
      UPDATE product_test_items SET
        test_budget = ?, daily_budget = ?, test_days = ?, budget_currency = ?,
        channel = ?, channels_json = ?, bid_strategy = ?, target_audience = ?, target_cpa = ?,
        target_roas = ?, target_ctr = ?, stop_loss_spend = ?, scale_rule = ?,
        creative_count_plan = ?, smart_defaults_json = ?, is_customized = 1, updated_at = ?
      WHERE id = ?
    `).run(
      Number(smart.testBudget) || 1500,
      Number(smart.dailyBudget) || 300,
      Number(smart.testDays) || 5,
      CURRENCIES.has(smart.budgetCurrency) ? smart.budgetCurrency : 'TWD',
      keepChannels[0] || 'meta_fb',
      JSON.stringify(keepChannels),
      BID_STRATEGY_LABELS[smart.bidStrategy] ? smart.bidStrategy : '',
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

  const prevBudget = toOptionalNum(row.test_budget);
  const prevDaily = toOptionalNum(row.daily_budget);
  const prevDays = toOptionalNum(row.test_days);

  const parsedDays = parseOptionalNum(payload.testDays, 1, 365, 0);
  const parsedBudget = parseOptionalNum(payload.testBudget, 1, 10000000, 0);
  const parsedDaily = parseOptionalNum(payload.dailyBudget, 1, 5000000, 0);

  const nextDays = parsedDays !== undefined ? parsedDays : prevDays;
  let nextBudget = parsedBudget !== undefined ? parsedBudget : prevBudget;
  let nextDaily = parsedDaily !== undefined ? parsedDaily : prevDaily;

  // 仅当缺失关联字段且存在有效正数时才自动联动计算，绝不强制把已清空字段改回非空
  if (parsedBudget !== undefined && parsedBudget !== null && parsedDaily === undefined && nextDays != null) {
    nextDaily = Math.max(1, Math.round(nextBudget / nextDays));
  } else if (parsedDaily !== undefined && parsedDaily !== null && parsedBudget === undefined && nextDays != null) {
    nextBudget = Math.round(nextDaily * nextDays);
  } else if (parsedDays !== undefined && parsedDays !== null && parsedBudget === undefined && parsedDaily === undefined && nextDaily != null) {
    nextBudget = Math.round(nextDaily * nextDays);
  }

  const prevChannels = normalizeChannels(row.channels_json, row.channel);
  const nextChannels = payload.channels !== undefined
    ? normalizeChannels(payload.channels, payload.channel)
    : (payload.channel !== undefined && CHANNEL_SPECS[payload.channel]
      ? normalizeChannels([payload.channel])
      : prevChannels);
  const nextChannel = nextChannels[0] || 'meta_fb';

  const nextStatus = payload.status && ITEM_STATUSES.has(payload.status) ? payload.status : row.status;
  const nextCurrency = payload.budgetCurrency && CURRENCIES.has(payload.budgetCurrency) ? payload.budgetCurrency : (row.budget_currency || 'TWD');

  let nextBid = BID_STRATEGY_LABELS[row.bid_strategy] ? row.bid_strategy : '';
  if (payload.bidStrategy !== undefined) {
    if (payload.bidStrategy === '' || payload.bidStrategy === null) nextBid = '';
    else if (BID_STRATEGY_LABELS[payload.bidStrategy]) nextBid = payload.bidStrategy;
  }

  const nextAudience = payload.targetAudience !== undefined ? String(payload.targetAudience || '').trim().slice(0, 240) : (row.target_audience || '');
  const parsedCpa = parseOptionalNum(payload.targetCpa, 1, 1000000, 0);
  const nextCpa = parsedCpa !== undefined ? parsedCpa : toOptionalNum(row.target_cpa);
  const parsedRoas = parseOptionalNum(payload.targetRoas, 0.1, 30, 2);
  const nextRoas = parsedRoas !== undefined ? parsedRoas : toOptionalNum(row.target_roas);
  const parsedCtr = parseOptionalNum(payload.targetCtr, 0.1, 50, 2);
  const nextCtr = parsedCtr !== undefined ? parsedCtr : toOptionalNum(row.target_ctr);
  const parsedStopLoss = parseOptionalNum(payload.stopLossSpend, 1, 5000000, 0);
  const nextStopLoss = parsedStopLoss !== undefined ? parsedStopLoss : toOptionalNum(row.stop_loss_spend);
  const nextScaleRule = payload.scaleRule !== undefined ? String(payload.scaleRule || '').trim().slice(0, 320) : (row.scale_rule || '');
  const parsedCreativePlan = parseOptionalNum(payload.creativeCountPlan, 1, 50, 0);
  const nextCreativePlan = parsedCreativePlan !== undefined ? parsedCreativePlan : toOptionalNum(row.creative_count_plan);
  const nextNote = payload.note !== undefined ? String(payload.note || '').trim().slice(0, 400) : (row.note || '');

  const hasAnyParam = Boolean(
    nextBudget != null || nextDaily != null || nextDays != null ||
    nextBid || nextAudience || nextCpa != null || nextRoas != null ||
    nextCtr != null || nextStopLoss != null || nextScaleRule ||
    nextCreativePlan != null ||
    nextChannels.length !== 1 || nextChannels[0] !== 'meta_fb'
  );
  const nextCustomized = hasAnyParam ? 1 : 0;

  d.prepare(`
    UPDATE product_test_items SET
      status = ?, test_budget = ?, daily_budget = ?, test_days = ?, budget_currency = ?,
      channel = ?, channels_json = ?, bid_strategy = ?, target_audience = ?, target_cpa = ?, target_roas = ?,
      target_ctr = ?, stop_loss_spend = ?, scale_rule = ?, creative_count_plan = ?,
      is_customized = ?, note = ?, updated_at = ?
    WHERE id = ?
  `).run(
    nextStatus, nextBudget, nextDaily, nextDays, nextCurrency,
    nextChannel, JSON.stringify(nextChannels), nextBid, nextAudience, nextCpa, nextRoas,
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
   每款商品专属测试创意库（支持联动第二步渠道标准规范 + 手动触发 AI 生成）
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
    channelSpecSnapshot: r.channel_spec_snapshot || '',
    status: r.status || 'draft',
    source: r.source || 'ai',
    aiMode: r.ai_mode || '',
    aiModel: r.ai_model || '',
    score: Number(r.score) || 80,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  };
}

function listProductCreatives(d, dbMod, productId, opts = {}) {
  const pid = Number(productId);
  if (!Number.isInteger(pid) || pid <= 0) {
    const err = new Error('无效的商品 ID');
    err.status = 400;
    throw err;
  }
  const p = dbMod.getProductById(pid, { light: true });
  const m = p ? resolveProductMetrics(p) : null;
  const rows = d.prepare('SELECT * FROM product_test_creatives WHERE product_id = ?').all(pid);
  const linkage = loadAdFlowLinkageMap(d);
  const creatives = rows.map((r) => {
    const base = hydrateCreativeRow(r);
    const hit = linkage.byCreativeId[String(base.id)] || linkage.byCreativeCode[String(base.code)] || null;
    return {
      ...base,
      inAdFlow: Boolean(hit && hit.inAdFlow),
      adPackageCode: hit ? hit.packageCode : '',
      adPackageStatus: hit ? hit.packageStatus : '',
      adPackageStatusLabel: hit ? hit.packageStatusLabel : ''
    };
  }).sort(compareCreativeCodeAsc);
  const linkedItem = opts.testItemId
    ? (d.prepare('SELECT * FROM product_test_items WHERE id = ?').get(String(opts.testItemId))
      || d.prepare('SELECT * FROM product_test_items WHERE product_id = ? ORDER BY updated_at DESC LIMIT 1').get(pid))
    : d.prepare('SELECT * FROM product_test_items WHERE product_id = ? ORDER BY updated_at DESC LIMIT 1').get(pid);

  const linkedChannels = linkedItem
    ? normalizeChannels(linkedItem.channels_json, linkedItem.channel)
    : ['meta_fb'];
  const linkedChannelSpecs = linkedChannels.map((k) => CHANNEL_SPECS[k]).filter(Boolean);

  return {
    productId: pid,
    adFlowStatus: linkage.byPid[pid] || { inAdFlow: false, sentCount: 0, sentCreativeIds: [], sentCreativeCodes: [] },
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
    testContext: linkedItem
      ? {
          itemId: linkedItem.id,
          channel: linkedChannels[0] || 'meta_fb',
          channels: linkedChannels,
          bidStrategy: BID_STRATEGY_LABELS[linkedItem.bid_strategy] ? linkedItem.bid_strategy : '',
          targetAudience: linkedItem.target_audience || '',
          testBudget: toOptionalNum(linkedItem.test_budget),
          dailyBudget: toOptionalNum(linkedItem.daily_budget),
          testDays: toOptionalNum(linkedItem.test_days),
          targetCpa: toOptionalNum(linkedItem.target_cpa),
          targetRoas: toOptionalNum(linkedItem.target_roas),
          targetCtr: toOptionalNum(linkedItem.target_ctr),
          stopLossSpend: toOptionalNum(linkedItem.stop_loss_spend),
          scaleRule: linkedItem.scale_rule || '',
          creativeCountPlan: toOptionalNum(linkedItem.creative_count_plan)
        }
      : {
          itemId: '',
          channel: 'meta_fb',
          channels: ['meta_fb'],
          bidStrategy: '',
          targetAudience: '',
          testBudget: null,
          dailyBudget: null,
          testDays: null,
          targetCpa: null,
          targetRoas: null,
          targetCtr: null,
          stopLossSpend: null,
          scaleRule: '',
          creativeCountPlan: null
        },
    linkedChannelSpecs,
    channelSpecs: CHANNEL_SPECS,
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
  const channel = CHANNEL_SPECS[payload.targetChannel] ? payload.targetChannel : 'meta_fb';
  const specSnap = String(payload.channelSpecSnapshot || getChannelSpecSummary([channel])).trim().slice(0, 260);

  d.prepare(`
    INSERT INTO product_test_creatives (
      id, product_id, test_item_id, code, title, creative_type, angle, hook, primary_copy,
      headline, cta, visual_direction, image_prompt, image_url, target_channel, channel_spec_snapshot, status,
      source, ai_mode, ai_model, score, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
    String(payload.cta || (CHANNEL_SPECS[channel] && CHANNEL_SPECS[channel].ctaOptions[0]) || '立即選購').trim().slice(0, 40),
    String(payload.visualDirection || '').trim().slice(0, 600),
    String(payload.imagePrompt || '').trim().slice(0, 800),
    String(payload.imageUrl || '').trim().slice(0, 500),
    channel,
    specSnap,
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
  const nextChannel = payload.targetChannel && CHANNEL_SPECS[payload.targetChannel] ? payload.targetChannel : row.target_channel;
  const nextSpecSnap = payload.channelSpecSnapshot !== undefined
    ? String(payload.channelSpecSnapshot || '').trim().slice(0, 260)
    : (payload.targetChannel && payload.targetChannel !== row.target_channel
      ? getChannelSpecSummary([nextChannel])
      : (row.channel_spec_snapshot || ''));

  d.prepare(`
    UPDATE product_test_creatives SET
      title = ?, creative_type = ?, angle = ?, hook = ?, primary_copy = ?,
      headline = ?, cta = ?, visual_direction = ?, image_prompt = ?, image_url = ?,
      target_channel = ?, channel_spec_snapshot = ?, status = ?, score = ?, updated_at = ?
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
    nextChannel,
    nextSpecSnap,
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
  const targetChannels = normalizeChannels(opts.channels, opts.channel);
  const prefType = CREATIVE_TYPES[opts.creativeType] ? opts.creativeType : 'mixed';
  const shortTitle = String((product && product.title) || '人气爆款单品').replace(/【[^】]*】/g, '').trim().slice(0, 22);
  const priceTag = m.sellPrice > 0 ? `NT$${m.sellPrice}` : '限时特惠价';
  const saveTag = m.listPrice > m.sellPrice + 30 ? `现省 NT$${m.listPrice - m.sellPrice}` : '限时新客优享';
  const audience = opts.targetAudience || `台湾 ${m.genderLabel} 穿搭人群`;
  const customHint = String(opts.instruction || '').trim();

  const blueprints = [
    {
      defaultType: 'image_ad',
      angle: '痛点解决 / 显瘦百搭',
      title: `痛点切入 · ${shortTitle.slice(0, 12)}实穿版型`,
      hook: `还在烦恼出门怎么搭？这件「${shortTitle.slice(0, 14)}」一穿直接显比例！`,
      primaryCopy: `每天出门都在衣柜前犹豫？${shortTitle}专为${audience}剪裁打造，不挑身形、舒适透气又百搭。${customHint ? `重点亮点：${customHint}。` : ''}现在入手只要 ${priceTag}（${saveTag}），现货快速出货，点击下方立即挑选你的尺寸！`,
      headline: `${shortTitle.slice(0, 14)} · ${priceTag} 现货直发`,
      cta: '立即選購',
      visualDirection: `保留商品原版颜色与廓形，主体占画面 60%+，上方醒目大字突出核心卖点，右下角放价格角标 ${priceTag}，背景为干净柔和自然光棚拍。`,
      imagePrompt: `Clean e-commerce hero advertising photo for ${shortTitle}, faithful to the reference product's exact color, texture and silhouette, bright natural studio lighting, modern minimal fashion editorial layout, clean neutral backdrop, high conversion product photography, no distorted logos`,
      score: 88
    },
    {
      defaultType: 'short_video',
      angle: '场景穿搭 / 一衣多穿',
      title: `3秒开场短视频 · 1件搞定3种日常场景`,
      hook: `只换下装不换主角！看这件「${shortTitle.slice(0, 12)}」怎么穿出 3 种高级感`,
      primaryCopy: `【0-3秒】手持商品入镜＋字幕「实穿度拉满的宝藏单品」\n【4-10秒】快速切换通勤 / 周末咖啡馆 / 轻松出游 3 套实穿效果，特写版型与面料细节\n【11-15秒】口播引导：${priceTag} 限时现货，${saveTag}，点击下方连结趁尺码齐全赶紧带走！${customHint ? `\n【补充强调】${customHint}` : ''}`,
      headline: `一衣多穿实测 · 通勤约会都好看`,
      cta: '逛逛看',
      visualDirection: `竖屏快节奏换装分镜，前 3 秒强反差钩子字幕居中，中段给足面料近景与上身动态展示，结尾 3 秒定格价格卡片与行动指引。`,
      imagePrompt: `Lifestyle street-style fashion lookbook shot featuring the exact reference product ${shortTitle}, natural daylight urban cafe background, effortless Taipei modern styling, crisp focus on garment drape and fabric detail, high-end commercial ad photography`,
      score: 86
    },
    {
      defaultType: 'carousel',
      angle: '细节质感 / 口碑种草',
      title: `细节实拍轮播 · 版型×面料×好评`,
      hook: `实拍无滤镜！拉近看「${shortTitle.slice(0, 12)}」的版型与面料细节，难怪回购率这么高`,
      primaryCopy: `买衣服最怕图文不符？这件「${shortTitle}」实拍细节直接经得起放大看：\n✔ 亲肤耐穿面料，舒适透气不易起球\n✔ 修饰身形剪裁，日常百搭不挑人\n✔ 多尺码现货直发，限时特惠只要 ${priceTag}（${saveTag}）${customHint ? `\n✔ ${customHint}` : ''}\n滑动看实拍细节，趁热卖尺码齐全马上入手！`,
      headline: `细节拉满 · 实拍好评 ${priceTag}`,
      cta: '領取優惠',
      visualDirection: `多图轮播首图：整套高清上身实拍＋右侧局部面料车线微距细节拼格，自然棚拍柔和光影，无杂乱大字。`,
      imagePrompt: `High-detail studio fashion ad showcase of the exact reference product ${shortTitle}, clean editorial hero shot with crisp fabric texture and stitching detail, soft natural lighting, minimalist light neutral background, ready-to-run social ad visual, no watermark text`,
      score: 84
    },
    {
      defaultType: 'ugc_review',
      angle: '真实开箱 / 素人种草',
      title: `UGC 实穿开箱 · 真实买家好评视角`,
      hook: `本来只是抱着试试看的心态下单，结果一收到直接想包色…`,
      primaryCopy: `老实说这个价位（${priceTag}）本来没抱太高期待，结果一穿上版型直接惊艳！面料亲肤完全不扎，日常上班或周末出门随手一搭就很有型。${customHint ? `${customHint}，` : ''}趁现在 ${saveTag} 还有现货尺码，姐妹们闭眼冲不踩雷！`,
      headline: `实穿好评不断 · ${priceTag} 限时入手`,
      cta: '立即選購',
      visualDirection: `手机自然光对镜试穿/开箱第一视角风格，画面真实有生活感，保留商品真实颜色版型，降低硬广防备心。`,
      imagePrompt: `Authentic natural daylight mirror-selfie style fashion ad photo wearing the exact reference product ${shortTitle}, warm cozy minimalist apartment background, genuine UGC social commerce aesthetic, sharp product accuracy, no garbled text`,
      score: 85
    },
    {
      defaultType: 'image_ad',
      angle: '限时稀缺 / 促销冲量',
      title: `强转化促销图 · 限时价与现货提醒`,
      hook: `限时直降！${priceTag} 就能带走的热卖款，热门尺码补货有限`,
      primaryCopy: `超人气「${shortTitle}」热销补货到！原价参考 NT$${Math.max(m.listPrice, m.sellPrice)}，本轮活动直享 ${priceTag}（${saveTag}）。库存实时扣减，喜欢直接下单锁定现货！${customHint ? `亮点：${customHint}。` : ''}`,
      headline: `限时特惠 ${priceTag} · 现货速发`,
      cta: '立即搶購',
      visualDirection: `高对比度转化主图：商品主体占画面 65%，干净浅色背景留出安全区，突出质感与限时特惠氛围。`,
      imagePrompt: `High-conversion clean fashion e-commerce promotional ad photo featuring the exact reference product ${shortTitle}, crisp studio key light, subtle warm neutral backdrop, clean composition with safe negative space, ultra-clean commercial finish, no garbled text`,
      score: 83
    }
  ];

  return blueprints.slice(0, count).map((bp, idx) => {
    const chKey = targetChannels[idx % targetChannels.length] || 'meta_fb';
    const spec = CHANNEL_SPECS[chKey] || CHANNEL_SPECS.meta_fb;
    const cType = prefType === 'mixed'
      ? (spec.recommendedTypes.includes(bp.defaultType) ? bp.defaultType : spec.recommendedTypes[0])
      : prefType;
    const cta = spec.ctaOptions.includes(bp.cta) ? bp.cta : (spec.ctaOptions[0] || bp.cta);
    const headline = String(bp.headline || '').slice(0, spec.copyRules.headlineMaxChars || 40);
    const ratioHint = spec.aspectRatios[0] || '1:1 (1080×1080)';
    const visualDirection = `【${spec.label} · ${ratioHint}】${bp.visualDirection}（规范：${spec.visualSpec}）`;
    return {
      creativeType: cType,
      angle: bp.angle,
      title: bp.title,
      hook: bp.hook,
      primaryCopy: bp.primaryCopy,
      headline,
      cta,
      visualDirection,
      imagePrompt: `${bp.imagePrompt}, tailored for ${spec.label} ad (${ratioHint}), clean safe-zone composition`,
      targetChannel: chKey,
      channelSpecSnapshot: getChannelSpecSummary([chKey]),
      score: bp.score
    };
  });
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
    ? (d.prepare('SELECT * FROM product_test_items WHERE id = ?').get(String(opts.testItemId))
      || d.prepare('SELECT * FROM product_test_items WHERE product_id = ? ORDER BY updated_at DESC LIMIT 1').get(pid))
    : d.prepare('SELECT * FROM product_test_items WHERE product_id = ? ORDER BY updated_at DESC LIMIT 1').get(pid);

  // 渠道数据联动：默认从第二步该商品已选渠道获取标准素材规范
  const step2Channels = latestItem ? normalizeChannels(latestItem.channels_json, latestItem.channel) : ['meta_fb'];
  let targetChannels = step2Channels;
  if (Array.isArray(opts.channels) && opts.channels.length) {
    targetChannels = normalizeChannels(opts.channels);
  } else if (opts.channel && opts.channel !== 'linked' && CHANNEL_SPECS[opts.channel]) {
    targetChannels = [opts.channel];
  }
  const activeSpecs = targetChannels.map((k) => CHANNEL_SPECS[k]).filter(Boolean);
  const specGuidesText = activeSpecs.map((sp) => sp.promptGuide).join('\n');
  const allCtas = [...new Set(activeSpecs.reduce((acc, sp) => acc.concat(sp.ctaOptions || []), []))];

  const targetAudience = String(opts.targetAudience || (latestItem && latestItem.target_audience) || `台湾 ${m.genderLabel} 穿搭与网购人群`).trim();
  const instruction = String(opts.instruction || '').trim().slice(0, 300);
  const withImage = opts.withImage !== false;

  const existingTitles = d.prepare('SELECT title, angle FROM product_test_creatives WHERE product_id = ? ORDER BY created_at DESC LIMIT 10')
    .all(pid)
    .map((r) => `${r.angle || ''}：${r.title}`);

  const testGoalsHint = [];
  if (latestItem) {
    if (toOptionalNum(latestItem.target_cpa)) testGoalsHint.push(`目标CPA ≤ NT$${toOptionalNum(latestItem.target_cpa)}`);
    if (toOptionalNum(latestItem.target_roas)) testGoalsHint.push(`目标ROAS ≥ ${toOptionalNum(latestItem.target_roas)}`);
    if (toOptionalNum(latestItem.target_ctr)) testGoalsHint.push(`目标CTR ≥ ${toOptionalNum(latestItem.target_ctr)}%`);
    if (latestItem.scale_rule) testGoalsHint.push(`放量规则：${latestItem.scale_rule}`);
  }

  const systemPrompt = [
    '你是资深台湾跨境电商爆款广告投放创意总监，严格依据所选投放渠道的标准素材规范（版位比例、字数上限、安全区、合规与 CTA 标准），直接产出「可直接复制上线投放」的成品广告文案与商业广告生图提示词。',
    '核心要求：primaryCopy 必须是真正面向消费者、可直接粘贴至 Facebook/Instagram/TikTok/Google/LINE 广告后台投放的成品广告正文（自然分段、真实利益点与行动引导，不要写内部策划提纲或“建议写xxx”）；imagePrompt 必须是可直接用于 AI 生成商业广告图的高质量英文摄影提示词，严格保持参考商品的真实款式、颜色与材质细节，画面干净无乱码文字与水印。',
    '每条素材必须完整输出：创意名称(title)、形式(creativeType)、切入角度(angle)、开场钩子(hook)、短标题(headline)与 CTA(cta)、成品广告正文或分镜脚本(primaryCopy)、视觉构图(visualDirection)、英文广告生图提示词(imagePrompt)及所属投放渠道(targetChannel)。',
    '必须只输出合法 JSON，不要附带任何额外解释。'
  ].join('\n');

  const userPrompt = [
    `商品名称：${product.title}`,
    `商品类目：${m.catText}｜性别定位：${m.genderLabel}｜季节：${m.season}`,
    `售价：NT$${m.sellPrice}（原价 NT$${m.listPrice}，预估毛利率 ${m.grossMarginPct}%）｜库存：${m.totalStock}`,
    product.description ? `商品卖点简介：${String(product.description).replace(/<[^>]+>/g, ' ').trim().slice(0, 220)}` : '',
    `第二步已选投放渠道：${activeSpecs.map((s) => `${s.label}(${s.key})`).join('、')}`,
    '以下为系统自动联动的渠道标准素材规范，请严格遵守：',
    specGuidesText,
    `目标受众：${targetAudience}`,
    testGoalsHint.length ? `测试目标参考：${testGoalsHint.join('；')}` : '',
    `创意类型偏好：${creativeType === 'mixed' ? '多样化组合（在 image_ad / carousel / short_video / ugc_review 中按渠道推荐形式搭配）' : CREATIVE_TYPES[creativeType]}`,
    `生成条数：严格生成 ${count} 条角度互不重复的可直接投放测试广告素材${targetChannels.length > 1 ? `（请合理分配至所选渠道：${targetChannels.join(', ')}）` : ''}`,
    existingTitles.length ? `该商品创意库已有创意（请避开重复角度）：${existingTitles.join('；')}` : '',
    instruction ? `运营附加要求：${instruction}` : '',
    '',
    '请严格输出以下 JSON：',
    '{',
    '  "creatives": [',
    '    {',
    `      "targetChannel": "${targetChannels.join('|')}",`,
    '      "title": "创意名称（10-24字）",',
    '      "creativeType": "image_ad|carousel|short_video|ugc_review",',
    '      "angle": "切入角度（如 痛点解决/场景穿搭/材质细节/UGC种草/限时促销）",',
    '      "hook": "开场钩子（直接放首行或前3秒抓人卖点，15-45字）",',
    '      "primaryCopy": "可直接投放的成品广告正文（严格贴合对应渠道的字数与合规规范；仅短视频类型可附分秒口播脚本）",',
    '      "headline": "可直接投放的广告短标题（严格不超过对应渠道标题字数规范）",',
    `      "cta": "${allCtas.join('|') || '立即選購'}",`,
    '      "visualDirection": "广告视觉构图/画幅比例/安全区与画面重点说明（30-120字，需体现所选渠道画幅与合规要求）",',
    '      "imagePrompt": "Ready-to-run commercial fashion advertising photography prompt in English, strictly preserving the exact reference product shape, color, fabric and details, following target channel composition and lighting, clean studio or lifestyle backdrop, zero garbled text or watermarks",',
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
        rawCreatives = list.slice(0, count).map((it, idx) => {
          const chKey = CHANNEL_SPECS[it.targetChannel] && targetChannels.includes(it.targetChannel)
            ? it.targetChannel
            : targetChannels[idx % targetChannels.length];
          const sp = CHANNEL_SPECS[chKey] || CHANNEL_SPECS.meta_fb;
          return {
            title: String(it.title || `AI 测款创意 ${idx + 1}`).trim().slice(0, 120),
            creativeType: CREATIVE_TYPES[it.creativeType] ? it.creativeType : (creativeType === 'mixed' ? (sp.recommendedTypes[0] || 'image_ad') : creativeType),
            angle: String(it.angle || '卖点切入').trim().slice(0, 60),
            hook: String(it.hook || '').trim().slice(0, 200),
            primaryCopy: String(it.primaryCopy || '').trim().slice(0, 1500),
            headline: String(it.headline || product.title).trim().slice(0, 120),
            cta: String(it.cta || sp.ctaOptions[0] || '立即選購').trim().slice(0, 40),
            visualDirection: String(it.visualDirection || '').trim().slice(0, 600),
            imagePrompt: String(it.imagePrompt || '').trim().slice(0, 800),
            targetChannel: chKey,
            channelSpecSnapshot: getChannelSpecSummary([chKey]),
            score: Math.round(clampNum(it.score, 60, 99, 86))
          };
        });
      } else {
        notice = 'AI 返回创意 JSON 解析失败，已自动回退按渠道规范生成的结构化创意模板';
      }
    } else if (aiRes && aiRes.error) {
      notice = `AI 中转调用失败（${aiRes.error}），已自动回退按渠道规范生成的结构化创意模板`;
    }
  } else {
    notice = `AI 中转未启用，已按 ${activeSpecs.map((s) => s.label).join(' / ')} 标准素材规范生成结构化创意模板`;
  }

  if (!rawCreatives.length) {
    rawCreatives = buildFallbackCreatives(product, m, {
      count,
      channels: targetChannels,
      creativeType,
      targetAudience,
      instruction
    });
  }

  // Optional AI image generation for creatives if explicitly checked by user
  let imageGeneratedCount = 0;
  let imageWarn = '';
  if (withImage && aiMod && typeof aiMod.callImageScene === 'function' && aiConfig && aiConfig.enabled && aiConfig.apiKey) {
    const refUrl = aiMod.resolveProductRefImageUrl ? aiMod.resolveProductRefImageUrl(product) : m.mainImage;
    const refSpecs = refUrl ? [{ url: refUrl, label: product.title }] : [];
    for (let i = 0; i < Math.min(rawCreatives.length, 5); i++) {
      const cr = rawCreatives[i];
      const sp = CHANNEL_SPECS[cr.targetChannel] || CHANNEL_SPECS.meta_fb;
      const basePrompt = cr.imagePrompt
        || `Clean high-conversion fashion e-commerce ad photo for ${product.title}, preserving the exact reference product shape, color and fabric, soft studio lighting, minimalist modern styling`;
      const imgPrompt = `${basePrompt}. Ad channel spec: ${sp.label} (${sp.aspectRatios[0]}), clean visual hierarchy, no garbled watermark text.`;
      try {
        const imgRes = await aiMod.callImageScene(aiConfig, 'product_test_image', imgPrompt, 'pt_creative', {
          size: sp.imageSize || '1024x1024',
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
    combinedNotice || `按 ${activeSpecs.map((s) => s.label).join('/')} 规范为商品 #${pid} 生成 ${created.length} 条测试创意${imageGeneratedCount ? `（含 ${imageGeneratedCount} 张 AI 配图）` : ''}`
  );

  return {
    ok: true,
    mode,
    aiModel,
    notice: combinedNotice,
    imageGeneratedCount,
    appliedChannels: targetChannels,
    created,
    ...listProductCreatives(d, dbMod, pid, { testItemId: latestItem ? latestItem.id : String(opts.testItemId || '') })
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
  const sp = CHANNEL_SPECS[row.target_channel] || CHANNEL_SPECS.meta_fb;
  const refUrl = aiMod.resolveProductRefImageUrl ? aiMod.resolveProductRefImageUrl(product) : resolveProductMetrics(product).mainImage;
  const refSpecs = refUrl ? [{ url: refUrl, label: product.title }] : [];
  const rawPrompt = String(opts.prompt || row.image_prompt || '').trim()
    || `High-conversion commercial fashion advertising visual for ${product.title}. Visual direction: ${row.visual_direction || row.hook || 'clean studio lighting'}. Strictly preserve the exact garment/product color, pattern, silhouette and details from the reference image. Clean editorial background, no garbled text.`;
  const prompt = `${rawPrompt} Target channel visual spec: ${sp.label} (${sp.aspectRatios[0]}).`;

  const imgRes = await aiMod.callImageScene(aiConfig, 'product_test_image', prompt, 'pt_creative', {
    size: opts.size || sp.imageSize || '1024x1024',
    referenceImages: refSpecs
  });
  if (!imgRes || !imgRes.ok || !imgRes.imageUrl) {
    const err = new Error((imgRes && imgRes.error) || 'AI 生成创意图失败');
    err.status = 502;
    throw err;
  }
  const updated = updateProductCreative(d, row.id, {
    imageUrl: imgRes.imageUrl,
    imagePrompt: rawPrompt
  });
  dbMod.addSyncLog('AI 生成测试创意图', 'live', `${row.code} (#${row.product_id})`, 1, 'ok', `渠道 ${sp.label} · 模型 ${imgRes.model || ''}，协议 ${imgRes.protocol || 'default'}`);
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
  CHANNEL_SPECS,
  BID_STRATEGY_LABELS,
  CREATIVE_TYPES,
  normalizeChannels,
  getChannelSpecSummary,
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
