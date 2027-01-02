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
  image_ad: '单图',
  carousel: '轮播图',
  short_video: '视频',
  ugc_review: 'UGC 种草'
};
// 仅保留单条独立生成类型（去掉「综合多样」）
const GENERATION_CREATIVE_TYPES = ['image_ad', 'carousel', 'short_video'];
const GENERATION_BASIS_LABELS = {
  images_only: '只取源头原图',
  images_and_brief: '源头原图 + 已确认卖点信息',
  brief_only: '只取已确认卖点信息（不取原图）'
};

const ITEM_STATUSES = new Set(['pending', 'testing', 'passed', 'paused', 'eliminated']);
const SET_STATUSES = new Set(['draft', 'testing', 'completed', 'archived']);
// 做素材阶段只保留三档状态：待确认(draft) / 可用(approved) / 淘汰(rejected)；优选与主推改到投放数据回路 perf_tier 标注
const CREATIVE_STATUSES = new Set(['draft', 'approved', 'rejected']);
const PERF_TIERS = new Set(['', 'preferred', 'hero']);
const CURRENCIES = new Set(['TWD', 'USD', 'CNY']);

function normalizeCreativeStatus(st) {
  const s = String(st || '').trim();
  if (s === 'approved' || s === 'testing' || s === 'winner') return 'approved';
  if (s === 'rejected') return 'rejected';
  return 'draft';
}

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
  if (!crCols.some((c) => c.name === 'perf_tier')) {
    d.exec("ALTER TABLE product_test_creatives ADD COLUMN perf_tier TEXT NOT NULL DEFAULT ''");
  }
  if (!crCols.some((c) => c.name === 'source_images_json')) {
    d.exec("ALTER TABLE product_test_creatives ADD COLUMN source_images_json TEXT NOT NULL DEFAULT '[]'");
  }
  if (!crCols.some((c) => c.name === 'format_options_json')) {
    d.exec("ALTER TABLE product_test_creatives ADD COLUMN format_options_json TEXT NOT NULL DEFAULT '{}'");
  }
  if (!crCols.some((c) => c.name === 'generation_basis')) {
    d.exec("ALTER TABLE product_test_creatives ADD COLUMN generation_basis TEXT NOT NULL DEFAULT 'images_and_brief'");
  }
  if (!crCols.some((c) => c.name === 'brief_snapshot')) {
    d.exec("ALTER TABLE product_test_creatives ADD COLUMN brief_snapshot TEXT NOT NULL DEFAULT ''");
  }
  if (!crCols.some((c) => c.name === 'carousel_slides_json')) {
    d.exec("ALTER TABLE product_test_creatives ADD COLUMN carousel_slides_json TEXT NOT NULL DEFAULT '[]'");
  }

  d.exec(`
    CREATE TABLE IF NOT EXISTS product_selling_briefs (
      product_id INTEGER PRIMARY KEY,
      status TEXT NOT NULL DEFAULT 'draft',
      content TEXT NOT NULL DEFAULT '',
      sections_json TEXT NOT NULL DEFAULT '{}',
      source_images_json TEXT NOT NULL DEFAULT '[]',
      ai_mode TEXT NOT NULL DEFAULT '',
      ai_model TEXT NOT NULL DEFAULT '',
      confirmed_by TEXT NOT NULL DEFAULT '',
      confirmed_at TEXT NOT NULL DEFAULT '',
      updated_by TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );
  `);

  // 将历史 testing/winner 归并到三档可用状态(approved)，同时在 perf_tier 保留投放评级以便④投放数据回路承接
  d.exec(`
    UPDATE product_test_creatives
    SET perf_tier = CASE WHEN perf_tier = '' THEN 'preferred' ELSE perf_tier END,
        status = 'approved'
    WHERE status = 'testing';
    UPDATE product_test_creatives
    SET perf_tier = CASE WHEN perf_tier = '' THEN 'hero' ELSE perf_tier END,
        status = 'approved'
    WHERE status = 'winner';
  `);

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

const AD_MATERIAL_PREP_LABELS = {
  pending_review: '待整理微调',
  bot_ready: '可供 Bot 取用',
  draft_created: '已建草稿',
  running: '投放中',
  paused_review: '已暂停/复盘'
};

function inferAspectRatioFromTexts(texts, allowedSet, fallback) {
  const joined = (Array.isArray(texts) ? texts : [texts]).filter(Boolean).join(' ');
  if (joined) {
    const direct = joined.match(/\b(1\.91:1|16:9|9:16|4:5|1:1)\b/);
    if (direct && allowedSet.has(direct[1])) return direct[1];
    if (/1080\s*[×xX*]\s*1080|1200\s*[×xX*]\s*1200|方图|方形|正方形/.test(joined) && allowedSet.has('1:1')) return '1:1';
    if (/1080\s*[×xX*]\s*1350|960\s*[×xX*]\s*1200/.test(joined) && allowedSet.has('4:5')) return '4:5';
    if (/1080\s*[×xX*]\s*1920/.test(joined) && allowedSet.has('9:16')) return '9:16';
    if (/1200\s*[×xX*]\s*628/.test(joined) && allowedSet.has('1.91:1')) return '1.91:1';
  }
  return fallback;
}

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

function collectProductOriginalImages(p) {
  if (!p) return [];
  const seen = new Set();
  const out = [];
  const pushImg = (rawUrl, tag) => {
    const url = String(rawUrl || '').trim();
    if (!url || seen.has(url)) return;
    if (out.length >= 30) return;
    seen.add(url);
    const idx = out.length + 1;
    out.push({
      index: idx,
      label: `原图 #${idx}`,
      tag: tag || '商品图',
      url
    });
  };
  pushImg(p.productImageUrl || p.mainImage, '主图');
  if (Array.isArray(p.carouselImages)) {
    for (const u of p.carouselImages) pushImg(u, '主图轮播');
  }
  if (Array.isArray(p.productSkus)) {
    for (const s of p.productSkus) {
      if (!s || !s.productImageUrl) continue;
      const specLbl = String(s.skuName || s.specName || s.color || '').trim().slice(0, 14);
      pushImg(s.productImageUrl, specLbl ? `规格 · ${specLbl}` : '规格实拍');
    }
  }
  if (Array.isArray(p.detailImages)) {
    for (const u of p.detailImages) pushImg(u, '详情图');
  }
  return out;
}

function extractProductSellingPoints(p, m) {
  if (!p) return [];
  const pts = [];
  const pushPt = (raw) => {
    const s = String(raw || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (!s || s.length < 2) return;
    if (pts.includes(s)) return;
    if (pts.length < 8) pts.push(s.slice(0, 90));
  };
  if (Array.isArray(p.sellingPoints)) p.sellingPoints.forEach(pushPt);
  if (Array.isArray(p.highlights)) p.highlights.forEach(pushPt);
  if (p.fabricSummary) pushPt(`材质：${p.fabricSummary}`);
  if (p.fitType && p.fitType !== 'regular') pushPt(`版型：${p.fitType}`);
  if (p.silhouette) pushPt(`廓形：${p.silhouette}`);
  if (Array.isArray(p.styleTags) && p.styleTags.length) pushPt(`风格：${p.styleTags.slice(0, 4).join(' / ')}`);
  if (Array.isArray(p.productAttributes)) {
    for (const a of p.productAttributes.slice(0, 6)) {
      if (typeof a === 'string') pushPt(a);
      else if (a && (a.name || a.key) && (a.value || a.val)) pushPt(`${a.name || a.key}：${a.value || a.val}`);
    }
  }
  if (Array.isArray(p.paramRows)) {
    for (const kv of p.paramRows.slice(0, 5)) {
      if (kv && (kv.k || kv.key || kv.name) && (kv.v || kv.value)) {
        pushPt(`${kv.k || kv.key || kv.name}：${kv.v || kv.value}`);
      }
    }
  }
  if (p.description) {
    String(p.description).replace(/<[^>]+>/g, '\n').split(/[\n。；;]+/).forEach(pushPt);
  }
  if (pts.length < 2 && p.productDetailsHtml) {
    String(p.productDetailsHtml).replace(/<[^>]+>/g, '\n').split(/[\n。；;]+/).forEach(pushPt);
  }
  if (!pts.length && m) {
    if (m.catText) pushPt(`品类：${m.catText}`);
    if (m.sellPrice > 0) pushPt(`售价 NT$${m.sellPrice}${m.listPrice > m.sellPrice + 30 ? `（原价 NT$${m.listPrice}）` : ''}`);
    if (m.totalStock > 0) pushPt(`现货库存 ${m.totalStock} 件`);
  }
  return pts;
}

function normalizeSourceImages(rawList, productOriginalImages) {
  const allImgs = Array.isArray(productOriginalImages) ? productOriginalImages : [];
  const byUrl = new Map(allImgs.map((img) => [img.url, img]));
  const byIdx = new Map(allImgs.map((img) => [Number(img.index), img]));
  const arr = Array.isArray(rawList) ? rawList : [];
  const out = [];
  const seen = new Set();

  for (const item of arr) {
    let resolved = null;
    if (typeof item === 'string') {
      const u = item.trim();
      if (!u) continue;
      resolved = byUrl.get(u) || { index: out.length + 1, label: `原图 #${out.length + 1}`, tag: '原图', url: u };
    } else if (typeof item === 'number') {
      resolved = byIdx.get(item) || null;
    } else if (item && typeof item === 'object') {
      const u = String(item.url || '').trim();
      if (u && byUrl.has(u)) {
        resolved = byUrl.get(u);
      } else if (item.index && byIdx.has(Number(item.index))) {
        resolved = byIdx.get(Number(item.index));
      } else if (u) {
        const idx = Number(item.index) || (out.length + 1);
        resolved = {
          index: idx,
          label: String(item.label || `原图 #${idx}`).trim().slice(0, 30),
          tag: String(item.tag || '原图').trim().slice(0, 30),
          url: u
        };
      }
    }
    if (resolved && resolved.url && !seen.has(resolved.url)) {
      seen.add(resolved.url);
      out.push({
        index: Number(resolved.index) || (out.length + 1),
        label: resolved.label || `原图 #${out.length + 1}`,
        tag: resolved.tag || '原图',
        url: resolved.url
      });
    }
  }
  return out.slice(0, 12);
}

function normalizeGenerationBasis(raw, sourceImagesCount) {
  const s = String(raw || '').trim();
  if (s === 'images_only' || s === 'images_and_brief' || s === 'brief_only') return s;
  return sourceImagesCount > 0 ? 'images_and_brief' : 'brief_only';
}

function normalizeFormatOptions(creativeType, rawOpts, channelKey, hintTexts) {
  const o = (rawOpts && typeof rawOpts === 'object') ? rawOpts : {};

  if (creativeType === 'carousel') {
    const allowed = new Set(['1:1', '4:5']);
    const explicit = String(o.aspectRatio || '').trim();
    const ratio = allowed.has(explicit)
      ? explicit
      : inferAspectRatioFromTexts(hintTexts, allowed, '1:1');
    return {
      carouselCount: Math.round(clampNum(o.carouselCount != null ? o.carouselCount : 4, 2, 10, 4)),
      aspectRatio: ratio,
      slidePlan: String(o.slidePlan || '').trim().slice(0, 240)
    };
  }
  if (creativeType === 'short_video') {
    const allowed = new Set(['9:16', '4:5', '1:1', '16:9']);
    const explicit = String(o.aspectRatio || '').trim();
    const ratio = allowed.has(explicit)
      ? explicit
      : inferAspectRatioFromTexts(hintTexts, allowed, '9:16');
    return {
      durationSec: Math.round(clampNum(o.durationSec != null ? o.durationSec : 15, 5, 90, 15)),
      aspectRatio: ratio,
      first3sHook: String(o.first3sHook || '').trim().slice(0, 160),
      pacing: String(o.pacing || '快节奏种草').trim().slice(0, 40),
      audioStyle: String(o.audioStyle || '繁中大字字幕 + 口播旁白').trim().slice(0, 50),
      sceneNote: String(o.sceneNote || '').trim().slice(0, 240)
    };
  }
  // image_ad (单图标准：Facebook 默认 4:5，支持 1:1 / 4:5 / 9:16 / 1.91:1)
  const allowedSingle = new Set(['4:5', '1:1', '9:16', '1.91:1']);
  const explicit = String(o.aspectRatio || '').trim();
  const ratio = allowedSingle.has(explicit)
    ? explicit
    : inferAspectRatioFromTexts(hintTexts, allowedSingle, '4:5');
  return {
    aspectRatio: ratio,
    styleNote: String(o.styleNote || '').trim().slice(0, 160)
  };
}

function parseBriefSellingLines(briefContent, sectionsObj) {
  const out = [];
  const push = (raw) => {
    const s = String(raw || '')
      .replace(/^[\s\-•·●▪︎✔✅★☆\d.、)）]+/, '')
      .replace(/^【[^】]+】\s*/, '')
      .trim();
    if (!s || s.length < 3) return;
    if (out.includes(s)) return;
    out.push(s.slice(0, 120));
  };
  if (sectionsObj && Array.isArray(sectionsObj.sellingPoints)) {
    sectionsObj.sellingPoints.forEach(push);
  }
  const text = String(briefContent || '').trim();
  if (text) {
    // 优先提取【核心卖点】段，再补其他有效行
    const spMatch = text.match(/【核心卖点】([\s\S]*?)(?=【|$)/);
    if (spMatch && spMatch[1]) {
      spMatch[1].split(/\r?\n/).forEach(push);
    }
    if (out.length < 4) {
      text.split(/\r?\n/).forEach((line) => {
        if (/^【[^】]+】\s*$/.test(line.trim())) return;
        push(line);
      });
    }
  }
  return out.slice(0, 12);
}

function normalizeCarouselSlides(rawSlides, count, sourceImages, fallbackPoints) {
  const targetCount = Math.round(clampNum(count != null ? count : 4, 2, 10, 4));
  const arr = Array.isArray(rawSlides) ? rawSlides : [];
  const imgs = Array.isArray(sourceImages) ? sourceImages : [];
  const pts = Array.isArray(fallbackPoints) ? fallbackPoints : [];
  const out = [];
  for (let i = 0; i < targetCount; i++) {
    const item = (arr[i] && typeof arr[i] === 'object') ? arr[i] : {};
    const fallbackImg = imgs.length ? imgs[i % imgs.length] : null;
    const imgUrl = String(item.imageUrl !== undefined ? item.imageUrl : (fallbackImg ? fallbackImg.url : '')).trim().slice(0, 500);
    const matchedImg = imgs.find((x) => x.url === imgUrl) || (imgUrl ? fallbackImg : null);
    const srcLabel = String(item.sourceImageLabel || (matchedImg ? matchedImg.label : '')).trim().slice(0, 40);
    const sp = String(item.sellingPoint || item.copy || pts[i % Math.max(1, pts.length)] || '').trim().slice(0, 200);
    const hl = String(item.headline || '').trim().slice(0, 60);
    out.push({
      index: i + 1,
      imageUrl: imgUrl,
      sourceImageLabel: srcLabel,
      sellingPoint: sp,
      headline: hl,
      copy: String(item.copy || sp).trim().slice(0, 240)
    });
  }
  return out;
}

function loadAdFlowLinkageMap(d) {
  const byPid = {};
  const byCreativeId = {};
  const byCreativeCode = {};
  try {
    const hasMatTbl = Boolean(d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='ad_flow_materials'").get());
    if (hasMatTbl) {
      const matRows = d.prepare(`
        SELECT id, creative_id, creative_code, product_id, prep_status, bot_fetch_count
        FROM ad_flow_materials
        ORDER BY updated_at DESC, sent_at DESC
      `).all();

      for (const mr of matRows) {
        const pid = Number(mr.product_id);
        const rawSt = String(mr.prep_status || 'pending_review');
        const prepStatus = AD_MATERIAL_PREP_LABELS[rawSt] ? rawSt : 'pending_review';
        const prepLabel = AD_MATERIAL_PREP_LABELS[prepStatus] || '待整理微调';
        const fetchCount = Number(mr.bot_fetch_count) || 0;
        const info = {
          inAdFlow: true,
          materialId: mr.id,
          prepStatus,
          prepStatusLabel: prepLabel,
          botFetchCount: fetchCount
        };
        if (mr.creative_id) byCreativeId[String(mr.creative_id)] = info;
        if (mr.creative_code) byCreativeCode[String(mr.creative_code)] = info;

        if (!byPid[pid]) {
          byPid[pid] = {
            inAdFlow: true,
            sentCreativeIds: [],
            sentCreativeCodes: [],
            sentCount: 0,
            botReadyCount: 0,
            botFetchedCount: 0
          };
        }
        if (mr.creative_id) byPid[pid].sentCreativeIds.push(String(mr.creative_id));
        if (mr.creative_code) byPid[pid].sentCreativeCodes.push(String(mr.creative_code));
        byPid[pid].sentCount++;
        if (prepStatus !== 'pending_review') byPid[pid].botReadyCount++;
        if (fetchCount > 0) byPid[pid].botFetchedCount++;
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
           SUM(CASE WHEN perf_tier = 'hero' THEN 1 ELSE 0 END) AS winner,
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
      botReadyCount: lk ? lk.botReadyCount : 0,
      botFetchedCount: lk ? lk.botFetchedCount : 0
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
        botReadyCount: lk.botReadyCount,
        botFetchedCount: lk.botFetchedCount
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
   商品卖点信息提炼与确认（小核心：先提炼 -> 人编辑确认 -> 再生成最终广告创意）
   ========================================================== */

function formatSellingBriefText(sections) {
  const s = sections || {};
  const parts = [];
  if (s.historyInfo) parts.push(`【历史与基础信息】\n${String(s.historyInfo).trim()}`);
  if (s.designInfo) parts.push(`【设计亮点】\n${String(s.designInfo).trim()}`);
  const spList = Array.isArray(s.sellingPoints) ? s.sellingPoints.filter(Boolean) : [];
  if (spList.length) {
    parts.push(`【核心卖点】\n${spList.map((p, i) => `${i + 1}. ${String(p).trim()}`).join('\n')}`);
  }
  if (s.materialInfo) parts.push(`【材料与质感】\n${String(s.materialInfo).trim()}`);
  return parts.join('\n\n');
}

function hydrateSellingBriefRow(row, pid) {
  if (!row) {
    return {
      exists: false,
      productId: Number(pid),
      status: 'empty',
      content: '',
      sections: {},
      sellingPointLines: [],
      sourceImages: [],
      aiMode: '',
      aiModel: '',
      confirmedBy: '',
      confirmedAt: '',
      updatedBy: '',
      updatedAt: ''
    };
  }
  const sections = safeJsonParse(row.sections_json, {});
  const sourceImages = safeJsonParse(row.source_images_json, []);
  const status = row.status === 'confirmed' ? 'confirmed' : 'draft';
  return {
    exists: true,
    productId: Number(row.product_id),
    status,
    content: row.content || '',
    sections: (sections && typeof sections === 'object') ? sections : {},
    sellingPointLines: parseBriefSellingLines(row.content || '', sections),
    sourceImages: Array.isArray(sourceImages) ? sourceImages : [],
    aiMode: row.ai_mode || '',
    aiModel: row.ai_model || '',
    confirmedBy: row.confirmed_by || '',
    confirmedAt: row.confirmed_at || '',
    updatedBy: row.updated_by || '',
    updatedAt: row.updated_at || ''
  };
}

function getProductSellingBrief(d, productId) {
  const pid = Number(productId);
  if (!Number.isInteger(pid) || pid <= 0) return hydrateSellingBriefRow(null, 0);
  try {
    const row = d.prepare('SELECT * FROM product_selling_briefs WHERE product_id = ?').get(pid);
    return hydrateSellingBriefRow(row, pid);
  } catch (e) {
    return hydrateSellingBriefRow(null, pid);
  }
}

function collectProductHistoricalContext(d, product, m) {
  const pid = Number(product.id);
  const histNotes = [];
  try {
    const items = d.prepare(`
      SELECT i.selection_reason, i.note, s.code AS set_code, s.name AS set_name
      FROM product_test_items i
      JOIN product_test_sets s ON s.id = i.set_id
      WHERE i.product_id = ?
      ORDER BY i.updated_at DESC LIMIT 3
    `).all(pid);
    for (const it of items) {
      const bits = [it.set_code ? `测试集 ${it.set_code}` : '', it.selection_reason, it.note].filter(Boolean);
      if (bits.length) histNotes.push(bits.join('：'));
    }
  } catch (e) {}

  try {
    const hasMetrics = Boolean(d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='ad_material_metrics'").get());
    if (hasMetrics) {
      const met = d.prepare(`
        SELECT COUNT(*) AS cnt, COALESCE(SUM(spend),0) AS spend, COALESCE(SUM(orders_count),0) AS orders, COALESCE(SUM(purchase_value),0) AS rev
        FROM ad_material_metrics WHERE product_id = ?
      `).get(pid);
      if (met && Number(met.cnt) > 0 && Number(met.spend) > 0) {
        const roas = (Number(met.rev) / Number(met.spend)).toFixed(2);
        histNotes.push(`历史广告回传：累计花费 NT$${Math.round(Number(met.spend))}、成交 ${Number(met.orders)} 单、ROAS ${roas}`);
      }
    }
  } catch (e) {}

  const skuColors = [];
  const skuSizes = [];
  if (Array.isArray(product.productSkus)) {
    for (const sku of product.productSkus) {
      const c = String((sku && (sku.color || sku.specName || sku.skuName)) || '').trim();
      const sz = String((sku && sku.size) || '').trim();
      if (c && !skuColors.includes(c) && skuColors.length < 8) skuColors.push(c);
      if (sz && !skuSizes.includes(sz) && skuSizes.length < 8) skuSizes.push(sz);
    }
  }
  const paramPairs = [];
  if (Array.isArray(product.paramRows)) {
    for (const kv of product.paramRows.slice(0, 10)) {
      const k = String((kv && (kv.k || kv.key || kv.name)) || '').trim();
      const v = String((kv && (kv.v || kv.value)) || '').trim();
      if (k && v) paramPairs.push(`${k}：${v}`);
    }
  }
  if (Array.isArray(product.productAttributes)) {
    for (const a of product.productAttributes.slice(0, 10)) {
      if (typeof a === 'string' && a.trim()) paramPairs.push(a.trim());
      else if (a && (a.name || a.key) && (a.value || a.val)) paramPairs.push(`${a.name || a.key}：${a.value || a.val}`);
    }
  }
  const rawDetailText = String(product.description || product.productDetailsHtml || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 600);

  return { histNotes, skuColors, skuSizes, paramPairs, rawDetailText };
}

function buildRuleSellingBrief(d, product, m) {
  const ctx = collectProductHistoricalContext(d, product, m);
  const basePoints = extractProductSellingPoints(product, m);
  const shortTitle = String(product.title || '').replace(/【[^】]*】/g, '').trim();
  const priceLine = m.sellPrice > 0
    ? `售价 NT$${m.sellPrice}${m.listPrice > m.sellPrice + 30 ? `（原价 NT$${m.listPrice}，现省 NT$${m.listPrice - m.sellPrice}）` : ''}，库存 ${m.totalStock} 件`
    : `库存 ${m.totalStock} 件`;

  const historyInfo = [
    `定位：${m.catText || '服饰单品'}｜${m.genderLabel || '通用'}｜${m.season || '应季'}｜${priceLine}`,
    ctx.skuColors.length ? `可选款式/色系：${ctx.skuColors.slice(0, 5).join(' / ')}` : '',
    ctx.histNotes.length ? ctx.histNotes.join('；') : ''
  ].filter(Boolean).join('；');

  const designParts = [];
  if (product.fitType && product.fitType !== 'regular') designParts.push(`版型：${product.fitType}`);
  if (product.silhouette) designParts.push(`廓形：${product.silhouette}`);
  if (Array.isArray(product.styleTags) && product.styleTags.length) designParts.push(`风格：${product.styleTags.slice(0, 4).join(' / ')}`);
  ctx.paramPairs.filter((x) => /版型|设计|領|领|袖|廓形|长度|風格|风格|款式/.test(x)).forEach((x) => designParts.push(x));
  const designInfo = designParts.length
    ? designParts.slice(0, 4).join('；')
    : `「${shortTitle.slice(0, 24)}」利落剪裁修饰身形比例，日常通勤、约会与周末穿搭皆易驾驭。`;

  const matParts = [];
  if (product.fabricSummary) matParts.push(product.fabricSummary);
  ctx.paramPairs.filter((x) => /材质|材質|面料|成分|工艺|工藝|厚薄|彈性|弹性/.test(x)).forEach((x) => matParts.push(x));
  const materialInfo = matParts.length
    ? matParts.slice(0, 4).join('；')
    : '精选亲肤耐穿面料，触感舒适不易起球变形，适合日常高频实穿。';

  const sellingPoints = [];
  const pushSp = (txt) => {
    const clean = String(txt || '').trim();
    if (!clean || clean.length < 4 || sellingPoints.includes(clean)) return;
    if (sellingPoints.length < 6) sellingPoints.push(clean.slice(0, 90));
  };
  basePoints.forEach(pushSp);
  pushSp(`主视觉显质感：${shortTitle.slice(0, 22)}上身修饰比例，百搭不挑人`);
  pushSp(`面料与细节经得起近看：${materialInfo.slice(0, 48)}`);
  pushSp(`日常多场景实穿：通勤、出游与叠穿轻松切换`);
  pushSp(`价格与现货优势：${priceLine}，尺码齐全快速出货`);

  const sections = { historyInfo, designInfo, sellingPoints, materialInfo };
  return {
    sections,
    content: formatSellingBriefText(sections)
  };
}

async function aiExtractProductSellingBrief(d, dbMod, aiMod, aiConfig, productId, opts = {}, actor = 'admin') {
  const pid = Number(productId);
  if (!Number.isInteger(pid) || pid <= 0) {
    const err = new Error('无效的商品 ID');
    err.status = 400;
    throw err;
  }
  const product = dbMod.getProductById(pid, { light: false });
  if (!product) {
    const err = new Error(`未在商品库中找到商品 #${pid}`);
    err.status = 404;
    throw err;
  }

  const m = resolveProductMetrics(product);
  const allProductImages = collectProductOriginalImages(product);
  const selectedImages = normalizeSourceImages(opts.sourceImages, allProductImages);
  const histCtx = collectProductHistoricalContext(d, product, m);
  const extraHint = String(opts.hint || '').trim().slice(0, 300);

  let mode = 'rule';
  let aiModel = '';
  let notice = '';
  let extracted = null;

  if (aiMod && typeof aiMod.callChatScene === 'function' && aiConfig && aiConfig.enabled && aiConfig.apiKey) {
    const systemPrompt = [
      '你是资深台湾跨境电商商品策划专家，负责在做广告素材前先提炼清晰、真实、可直接复用的「商品卖点信息」文档。',
      '请综合商品的历史信息、外观设计、核心卖点与材料质感，提炼出结构化、无虚构、无违禁夸大承诺的卖点信息（4-6 条独立可拆分的卖点，便于后续单图、轮播图逐张拆分及视频制作）。',
      '只输出合法 JSON，不要附加任何解释。'
    ].join('\n');

    const userPrompt = [
      `商品名称：${product.title}`,
      `类目：${m.catText || '未分类'}｜性别：${m.genderLabel}｜季节：${m.season}`,
      `售价：NT$${m.sellPrice}（原价 NT$${m.listPrice}）｜库存：${m.totalStock}`,
      histCtx.skuColors.length ? `规格/颜色：${histCtx.skuColors.join('、')}` : '',
      histCtx.paramPairs.length ? `商品属性与参数：\n- ${histCtx.paramPairs.join('\n- ')}` : '',
      histCtx.rawDetailText ? `商品描述摘录：${histCtx.rawDetailText}` : '',
      histCtx.histNotes.length ? `历史测款与投放记录：\n- ${histCtx.histNotes.join('\n- ')}` : '',
      selectedImages.length ? `已勾选参考原图（共 ${selectedImages.length} 张）：${selectedImages.map((x) => `${x.label}(${x.tag})`).join('、')}` : '当前未勾选原图，请基于商品文字与历史信息提炼。',
      extraHint ? `补充关注点：${extraHint}` : '',
      '',
      '请输出严格 JSON：',
      '{',
      '  "historyInfo": "历史信息、价格带、客群定位与现货优势（30-100字）",',
      '  "designInfo": "版型、剪裁、视觉与设计亮点（30-120字）",',
      '  "sellingPoints": ["卖点1（适合第1张图/主视觉）", "卖点2（版型/实穿）", "卖点3（面料/细节）", "卖点4（价格/现货/行动）"],',
      '  "materialInfo": "材料成分、触感、工艺与保养亮点（25-100字）"',
      '}'
    ].filter(Boolean).join('\n');

    const refSpecs = selectedImages.slice(0, 4).map((img) => ({
      url: img.url,
      label: `${img.label}(${img.tag}) · ${product.title}`
    }));
    const aiRes = (aiMod.callVisionChatScene && refSpecs.length)
      ? await aiMod.callVisionChatScene(aiConfig, 'product_test_creative', userPrompt, systemPrompt, refSpecs)
      : await aiMod.callChatScene(aiConfig, 'product_test_creative', userPrompt, systemPrompt);

    if (aiRes && aiRes.ok && aiRes.mode === 'live' && aiRes.content) {
      const parsed = aiMod.extractJsonFromText(aiRes.content);
      if (parsed && typeof parsed === 'object') {
        const spArr = Array.isArray(parsed.sellingPoints)
          ? parsed.sellingPoints.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 8)
          : [];
        const sections = {
          historyInfo: String(parsed.historyInfo || '').trim().slice(0, 400),
          designInfo: String(parsed.designInfo || '').trim().slice(0, 400),
          sellingPoints: spArr,
          materialInfo: String(parsed.materialInfo || '').trim().slice(0, 400)
        };
        const content = formatSellingBriefText(sections);
        if (content.length >= 10) {
          mode = 'live';
          aiModel = aiRes.model || '';
          extracted = { sections, content };
        }
      }
      if (!extracted) notice = 'AI 返回卖点 JSON 解析失败，已回退从商品历史资料自动提炼草稿';
    } else if (aiRes && aiRes.error) {
      notice = `AI 中转调用失败（${aiRes.error}），已回退从商品历史资料提炼卖点草稿`;
    }
  } else {
    notice = 'AI 中转未启用，已基于商品历史信息、属性与材质参数提炼结构化卖点草稿';
  }

  if (!extracted) {
    extracted = buildRuleSellingBrief(d, product, m);
  }

  const ts = nowIso();
  // 每次提炼写入为 draft（草稿），绝不自动确认，必须由素材人员审阅编辑后手动点「确认卖点信息」
  d.prepare(`
    INSERT INTO product_selling_briefs (
      product_id, status, content, sections_json, source_images_json,
      ai_mode, ai_model, confirmed_by, confirmed_at, updated_by, updated_at
    ) VALUES (?, 'draft', ?, ?, ?, ?, ?, '', '', ?, ?)
    ON CONFLICT(product_id) DO UPDATE SET
      status = 'draft',
      content = excluded.content,
      sections_json = excluded.sections_json,
      source_images_json = excluded.source_images_json,
      ai_mode = excluded.ai_mode,
      ai_model = excluded.ai_model,
      confirmed_by = '',
      confirmed_at = '',
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at
  `).run(
    pid,
    extracted.content.slice(0, 4000),
    JSON.stringify(extracted.sections || {}),
    JSON.stringify(selectedImages),
    mode,
    aiModel,
    String(actor || 'admin'),
    ts
  );

  dbMod.addSyncLog(
    'AI 提炼商品卖点信息',
    mode,
    `#${pid} ${String(product.title || '').slice(0, 24)}`,
    1,
    'ok',
    notice || `已提炼商品卖点草稿（参考原图 ${selectedImages.length} 张），待人工编辑确认`
  );

  return {
    ok: true,
    mode,
    aiModel,
    notice,
    sellingBrief: getProductSellingBrief(d, pid)
  };
}

function saveProductSellingBrief(d, dbMod, productId, payload = {}, actor = 'admin') {
  const pid = Number(productId);
  if (!Number.isInteger(pid) || pid <= 0) {
    const err = new Error('无效的商品 ID');
    err.status = 400;
    throw err;
  }
  const existing = d.prepare('SELECT * FROM product_selling_briefs WHERE product_id = ?').get(pid);
  const content = payload.content !== undefined
    ? String(payload.content || '').trim().slice(0, 4000)
    : String((existing && existing.content) || '').trim();
  const wantConfirm = Boolean(payload.confirm);
  if (wantConfirm && content.length < 6) {
    const err = new Error('请先提炼或填写完整的卖点信息（至少 6 个字），再点击确认');
    err.status = 400;
    throw err;
  }

  const ts = nowIso();
  const nextStatus = wantConfirm ? 'confirmed' : 'draft';
  const confirmedBy = wantConfirm ? String(actor || 'admin') : '';
  const confirmedAt = wantConfirm ? ts : '';

  const curSections = existing ? safeJsonParse(existing.sections_json, {}) : {};
  const nextSections = (payload.sections && typeof payload.sections === 'object')
    ? payload.sections
    : Object.assign({}, curSections, { sellingPoints: parseBriefSellingLines(content, null) });

  const product = dbMod && typeof dbMod.getProductById === 'function' ? dbMod.getProductById(pid, { light: false }) : null;
  const allImgs = product ? collectProductOriginalImages(product) : [];
  const nextSourceImgs = payload.sourceImages !== undefined
    ? normalizeSourceImages(payload.sourceImages, allImgs)
    : (existing ? safeJsonParse(existing.source_images_json, []) : []);

  d.prepare(`
    INSERT INTO product_selling_briefs (
      product_id, status, content, sections_json, source_images_json,
      ai_mode, ai_model, confirmed_by, confirmed_at, updated_by, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(product_id) DO UPDATE SET
      status = excluded.status,
      content = excluded.content,
      sections_json = excluded.sections_json,
      source_images_json = excluded.source_images_json,
      confirmed_by = excluded.confirmed_by,
      confirmed_at = excluded.confirmed_at,
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at
  `).run(
    pid,
    nextStatus,
    content,
    JSON.stringify(nextSections),
    JSON.stringify(nextSourceImgs),
    existing ? (existing.ai_mode || 'manual') : 'manual',
    existing ? (existing.ai_model || '') : '',
    confirmedBy,
    confirmedAt,
    String(actor || 'admin'),
    ts
  );

  return {
    ok: true,
    sellingBrief: getProductSellingBrief(d, pid),
    notice: wantConfirm
      ? '卖点信息已确认，现在可在右侧按 Facebook 格式生成最终广告创意'
      : '已保存卖点草稿（需点击「确认卖点信息」后才可生成最终广告创意）'
  };
}

/* ==========================================================
   每款商品专属测试创意库（确认卖点信息后 -> 生成单图 / 轮播图 / 视频）
   ========================================================== */

function parseLegacyCarouselSlidesFromCopy(primaryCopy, count, sourceImages) {
  const lines = String(primaryCopy || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const slideLines = lines.filter((l) => /^【第\s*\d+\s*张/.test(l) || /^第\s*\d+\s*张/.test(l));
  const srcLines = slideLines.length ? slideLines : lines;
  const target = Math.max(2, Math.min(10, Number(count) || (slideLines.length || 4)));
  const imgs = Array.isArray(sourceImages) ? sourceImages : [];
  const out = [];
  for (let i = 0; i < target; i++) {
    const raw = String(srcLines[i] || '').replace(/^【第\s*\d+\s*张[^】]*】\s*/, '').replace(/^\(依据[^)]+\)\s*/, '').trim();
    const img = imgs.length ? imgs[i % imgs.length] : null;
    out.push({
      index: i + 1,
      imageUrl: img ? img.url : '',
      sourceImageLabel: img ? img.label : '',
      sellingPoint: raw,
      headline: '',
      copy: raw
    });
  }
  return out;
}

function hydrateCreativeRow(r) {
  const cType = r.creative_type || 'image_ad';
  const ch = r.target_channel || 'meta_fb';
  const rawSourceImgs = safeJsonParse(r.source_images_json, []);
  const sourceImages = Array.isArray(rawSourceImgs) ? rawSourceImgs : [];
  const rawFmtOpts = safeJsonParse(r.format_options_json, {});
  const formatOptions = normalizeFormatOptions(cType, rawFmtOpts, ch, [
    r.visual_direction,
    r.image_prompt,
    r.title,
    r.channel_spec_snapshot
  ]);
  const isImageLike = cType === 'image_ad' || cType === 'carousel';
  const genBasis = normalizeGenerationBasis(r.generation_basis, sourceImages.length);
  const rawSlides = safeJsonParse(r.carousel_slides_json, []);
  let carouselSlides = [];
  if (cType === 'carousel') {
    if (Array.isArray(rawSlides) && rawSlides.length) {
      carouselSlides = normalizeCarouselSlides(rawSlides, formatOptions.carouselCount || rawSlides.length, sourceImages, []);
    } else if (r.primary_copy) {
      carouselSlides = parseLegacyCarouselSlidesFromCopy(r.primary_copy, formatOptions.carouselCount || 4, sourceImages);
    }
  }
  return {
    id: r.id,
    productId: Number(r.product_id),
    testItemId: r.test_item_id || '',
    code: r.code,
    title: r.title,
    creativeType: cType,
    creativeTypeLabel: CREATIVE_TYPES[cType] || cType,
    angle: r.angle || '',
    // 图片类（单图、轮播图）不再单独展示/返回开场钩子
    hook: isImageLike ? '' : (r.hook || formatOptions.first3sHook || ''),
    primaryCopy: r.primary_copy || '',
    headline: r.headline || '',
    cta: r.cta || '立即選購',
    visualDirection: r.visual_direction || '',
    imagePrompt: r.image_prompt || '',
    imageUrl: r.image_url || '',
    sourceImages,
    formatOptions,
    generationBasis: genBasis,
    generationBasisLabel: GENERATION_BASIS_LABELS[genBasis] || genBasis,
    briefSnapshot: r.brief_snapshot || '',
    carouselSlides,
    targetChannel: ch,
    channelSpecSnapshot: r.channel_spec_snapshot || '',
    status: normalizeCreativeStatus(r.status),
    perfTier: PERF_TIERS.has(r.perf_tier) ? r.perf_tier : '',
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
  const p = dbMod.getProductById(pid, { light: false });
  const m = p ? resolveProductMetrics(p) : null;
  const originalImages = p ? collectProductOriginalImages(p) : [];
  const sellingPoints = p ? extractProductSellingPoints(p, m) : [];
  const sellingBrief = getProductSellingBrief(d, pid);
  const rows = d.prepare('SELECT * FROM product_test_creatives WHERE product_id = ?').all(pid);
  const linkage = loadAdFlowLinkageMap(d);
  const creatives = rows.map((r) => {
    const base = hydrateCreativeRow(r);
    const hit = linkage.byCreativeId[String(base.id)] || linkage.byCreativeCode[String(base.code)] || null;
    return {
      ...base,
      inAdFlow: Boolean(hit && hit.inAdFlow),
      adMaterialId: hit ? hit.materialId : '',
      adMaterialPrepStatus: hit ? hit.prepStatus : '',
      adMaterialPrepLabel: hit ? hit.prepStatusLabel : '',
      adMaterialBotFetchCount: hit ? (hit.botFetchCount || 0) : 0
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
    adFlowStatus: linkage.byPid[pid] || { inAdFlow: false, sentCount: 0, sentCreativeIds: [], sentCreativeCodes: [], botReadyCount: 0, botFetchedCount: 0 },
    sellingBrief,
    product: p
      ? {
          id: p.id,
          title: p.title,
          productImageUrl: m.mainImage,
          originalImages,
          sellingPoints,
          catText: m.catText,
          sellPrice: m.sellPrice,
          listPrice: m.listPrice,
          grossMarginPct: m.grossMarginPct,
          totalStock: m.totalStock,
          genderLabel: m.genderLabel
        }
      : { id: pid, title: `商品 #${pid}`, productImageUrl: '', originalImages: [], sellingPoints: [], catText: '', sellPrice: 0, listPrice: 0, grossMarginPct: 0, totalStock: 0, genderLabel: '' },
    testContext: linkedItem
      ? {
          itemId: linkedItem.id,
          channel: linkedChannels[0] || 'meta_fb',
          channels: linkedChannels
        }
      : {
          itemId: '',
          channel: 'meta_fb',
          channels: ['meta_fb']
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
    const err = new Error('请输入素材名称');
    err.status = 400;
    throw err;
  }
  const ts = nowIso();
  const id = genId('ptc');
  const code = nextCreativeCode(d);
  const cType = CREATIVE_TYPES[payload.creativeType] ? payload.creativeType : 'image_ad';
  const isImageLike = cType === 'image_ad' || cType === 'carousel';
  const status = payload.status ? normalizeCreativeStatus(payload.status) : 'draft';
  const channel = CHANNEL_SPECS[payload.targetChannel] ? payload.targetChannel : 'meta_fb';
  const specSnap = String(payload.channelSpecSnapshot || getChannelSpecSummary([channel])).trim().slice(0, 260);
  const sourceImages = normalizeSourceImages(payload.sourceImages, payload.allProductImages || []);
  const formatOptions = normalizeFormatOptions(cType, payload.formatOptions, channel);
  const genBasis = normalizeGenerationBasis(payload.generationBasis, sourceImages.length);
  const briefSnapshot = String(payload.briefSnapshot || '').trim().slice(0, 4000);
  const carouselSlides = cType === 'carousel'
    ? normalizeCarouselSlides(payload.carouselSlides, formatOptions.carouselCount, sourceImages, [])
    : [];
  const cleanHook = isImageLike ? '' : String(payload.hook || formatOptions.first3sHook || '').trim().slice(0, 200);

  d.prepare(`
    INSERT INTO product_test_creatives (
      id, product_id, test_item_id, code, title, creative_type, angle, hook, primary_copy,
      headline, cta, visual_direction, image_prompt, image_url,
      source_images_json, format_options_json, generation_basis, brief_snapshot, carousel_slides_json,
      target_channel, channel_spec_snapshot, status,
      source, ai_mode, ai_model, score, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    pid,
    String(payload.testItemId || ''),
    code,
    title,
    cType,
    String(payload.angle || '').trim().slice(0, 60),
    cleanHook,
    String(payload.primaryCopy || '').trim().slice(0, 1500),
    String(payload.headline || '').trim().slice(0, 120),
    String(payload.cta || (CHANNEL_SPECS[channel] && CHANNEL_SPECS[channel].ctaOptions[0]) || '立即選購').trim().slice(0, 40),
    String(payload.visualDirection || '').trim().slice(0, 600),
    String(payload.imagePrompt || '').trim().slice(0, 800),
    String(payload.imageUrl || '').trim().slice(0, 500),
    JSON.stringify(sourceImages),
    JSON.stringify(formatOptions),
    genBasis,
    briefSnapshot,
    JSON.stringify(carouselSlides),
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
    const err = new Error('素材记录不存在');
    err.status = 404;
    throw err;
  }
  const ts = nowIso();
  const title = payload.title != null ? String(payload.title).trim().slice(0, 120) : row.title;
  if (!title) {
    const err = new Error('素材名称不能为空');
    err.status = 400;
    throw err;
  }
  const nextType = payload.creativeType && CREATIVE_TYPES[payload.creativeType] ? payload.creativeType : row.creative_type;
  const isImageLike = nextType === 'image_ad' || nextType === 'carousel';
  const nextChannel = payload.targetChannel && CHANNEL_SPECS[payload.targetChannel] ? payload.targetChannel : row.target_channel;
  const nextSpecSnap = payload.channelSpecSnapshot !== undefined
    ? String(payload.channelSpecSnapshot || '').trim().slice(0, 260)
    : (payload.targetChannel && payload.targetChannel !== row.target_channel
      ? getChannelSpecSummary([nextChannel])
      : (row.channel_spec_snapshot || ''));
  const nextStatus = payload.status != null
    ? normalizeCreativeStatus(payload.status)
    : normalizeCreativeStatus(row.status);
  const nextPerfTier = payload.perfTier !== undefined && PERF_TIERS.has(String(payload.perfTier))
    ? String(payload.perfTier)
    : (row.perf_tier || '');
  const nextSourceImages = payload.sourceImages !== undefined
    ? normalizeSourceImages(payload.sourceImages, payload.allProductImages || [])
    : safeJsonParse(row.source_images_json, []);
  const nextFormatOptions = payload.formatOptions !== undefined
    ? normalizeFormatOptions(nextType, payload.formatOptions, nextChannel)
    : normalizeFormatOptions(nextType, safeJsonParse(row.format_options_json, {}), nextChannel);
  const nextCarouselSlides = nextType === 'carousel'
    ? (payload.carouselSlides !== undefined
      ? normalizeCarouselSlides(payload.carouselSlides, nextFormatOptions.carouselCount, nextSourceImages, [])
      : safeJsonParse(row.carousel_slides_json, []))
    : [];
  const nextHook = isImageLike
    ? ''
    : (payload.hook != null ? String(payload.hook).trim().slice(0, 200) : (nextFormatOptions.first3sHook || row.hook || ''));

  d.prepare(`
    UPDATE product_test_creatives SET
      title = ?, creative_type = ?, angle = ?, hook = ?, primary_copy = ?,
      headline = ?, cta = ?, visual_direction = ?, image_prompt = ?, image_url = ?,
      source_images_json = ?, format_options_json = ?, carousel_slides_json = ?,
      target_channel = ?, channel_spec_snapshot = ?, status = ?, perf_tier = ?, score = ?, updated_at = ?
    WHERE id = ?
  `).run(
    title,
    nextType,
    payload.angle != null ? String(payload.angle).trim().slice(0, 60) : row.angle,
    nextHook,
    payload.primaryCopy != null ? String(payload.primaryCopy).trim().slice(0, 1500) : row.primary_copy,
    payload.headline != null ? String(payload.headline).trim().slice(0, 120) : row.headline,
    payload.cta != null ? String(payload.cta).trim().slice(0, 40) : row.cta,
    payload.visualDirection != null ? String(payload.visualDirection).trim().slice(0, 600) : row.visual_direction,
    payload.imagePrompt != null ? String(payload.imagePrompt).trim().slice(0, 800) : row.image_prompt,
    payload.imageUrl != null ? String(payload.imageUrl).trim().slice(0, 500) : row.image_url,
    JSON.stringify(nextSourceImages),
    JSON.stringify(nextFormatOptions),
    JSON.stringify(nextCarouselSlides),
    nextChannel,
    nextSpecSnap,
    nextStatus,
    nextPerfTier,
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

function buildFallbackSingleCreative(product, m, opts = {}) {
  const chKey = CHANNEL_SPECS[opts.channel] ? opts.channel : 'meta_fb';
  const spec = CHANNEL_SPECS[chKey] || CHANNEL_SPECS.meta_fb;
  const cType = GENERATION_CREATIVE_TYPES.includes(opts.creativeType) ? opts.creativeType : 'image_ad';
  const fmtOpts = normalizeFormatOptions(cType, opts.formatOptions, chKey);
  const sourceImages = Array.isArray(opts.sourceImages) ? opts.sourceImages : [];
  const genBasis = normalizeGenerationBasis(opts.generationBasis, sourceImages.length);
  const briefLines = Array.isArray(opts.briefLines) ? opts.briefLines : [];
  const useBrief = genBasis !== 'images_only';
  const imgLabels = sourceImages.map((x) => `${x.label}(${x.tag})`).join('、');
  const basisNote = genBasis === 'images_only'
    ? `仅依据原图（${imgLabels || '已选原图'}）`
    : (genBasis === 'brief_only'
      ? '仅依据已确认卖点信息（不取原图）'
      : `依据原图（${imgLabels || '已选原图'}）+ 已确认卖点信息`);

  const shortTitle = String((product && product.title) || '人气推荐单品').replace(/【[^】]*】/g, '').trim().slice(0, 20);
  const priceTag = m.sellPrice > 0 ? `NT$${m.sellPrice}` : '限时特惠价';
  const saveTag = m.listPrice > m.sellPrice + 30 ? `现省 NT$${m.listPrice - m.sellPrice}` : '现货直发';
  const topBriefPoints = useBrief && briefLines.length
    ? briefLines.slice(0, 2).join('；')
    : '实拍质感出众、版型修饰比例';
  const customHint = String(opts.instruction || '').trim();
  const cta = (spec.ctaOptions && spec.ctaOptions[0]) || '立即選購';
  const primaryMax = (spec.copyRules && spec.copyRules.primaryMaxChars) || 125;
  const headMax = (spec.copyRules && spec.copyRules.headlineMaxChars) || 40;

  if (cType === 'carousel') {
    const cardCount = fmtOpts.carouselCount || 4;
    const defaultPts = useBrief && briefLines.length
      ? briefLines
      : [
          `主视觉上身实拍：${shortTitle} 自然修饰比例`,
          '细节近景展示：车线质感与剪裁经得起放大看',
          '多场景百搭实穿：通勤、约会与日常轻松驾驭',
          `限时 ${priceTag}（${saveTag}），点击「${cta}」锁定尺码`
        ];
    const slides = normalizeCarouselSlides(opts.carouselSlides, cardCount, genBasis === 'brief_only' ? [] : sourceImages, defaultPts);
    for (let i = 0; i < slides.length; i++) {
      if (!slides[i].headline) {
        slides[i].headline = `${shortTitle.slice(0, 10)} · 卖点 ${i + 1}`.slice(0, headMax);
      }
      if (!slides[i].copy) slides[i].copy = slides[i].sellingPoint;
    }
    const leadCopy = `${shortTitle} ${cardCount} 组卖点逐张拆解：${topBriefPoints}。${customHint ? `${customHint}。` : ''}现享 ${priceTag}（${saveTag}），右滑看每张细节并点击「${cta}」！`.slice(0, primaryMax);
    return {
      creativeType: 'carousel',
      angle: `轮播 ${cardCount} 图 · 卖点逐张拆解`,
      title: `${cardCount} 张轮播 · ${shortTitle.slice(0, 12)}`,
      hook: '', // 图片类去掉单独开场钩子
      primaryCopy: leadCopy,
      headline: `${shortTitle.slice(0, 14)} · ${cardCount}图实拍 ${priceTag}`.slice(0, headMax),
      cta,
      visualDirection: `【${spec.label} · 轮播 ${cardCount} 张 · ${fmtOpts.aspectRatio}】${basisNote}。每张卡片下方对应一条独立卖点，风格统一清晰。`,
      imagePrompt: `Clean ${fmtOpts.aspectRatio} commercial fashion carousel hero photo for ${shortTitle}, bright natural studio lighting, clean neutral backdrop, zero garbled text`,
      targetChannel: chKey,
      channelSpecSnapshot: getChannelSpecSummary([chKey]),
      sourceImages: genBasis === 'brief_only' ? [] : sourceImages,
      formatOptions: fmtOpts,
      generationBasis: genBasis,
      carouselSlides: slides,
      score: 87
    };
  }

  if (cType === 'short_video') {
    const dur = fmtOpts.durationSec || 15;
    const midEnd = Math.max(6, Math.round(dur * 0.72));
    const first3s = fmtOpts.first3sHook;
    const openLine = first3s
      ? `【0-3秒 · 前三秒呈现】${first3s}`
      : `【0-3秒 · 画面开场】近景展示「${shortTitle.slice(0, 14)}」核心上身与面料亮点（${basisNote}）`;
    const scriptBody = [
      openLine,
      `【4-${midEnd}秒 · 核心卖点与实穿】${fmtOpts.pacing}，重点呈现：${topBriefPoints}${customHint ? `；补充：${customHint}` : ''}${fmtOpts.sceneNote ? `；画面：${fmtOpts.sceneNote}` : ''}`,
      `【${midEnd + 1}-${dur}秒 · 价格与行动收口】${fmtOpts.audioStyle}：现享 ${priceTag}（${saveTag}），点击「${cta}」入手！`
    ].join('\n');
    return {
      creativeType: 'short_video',
      angle: `${dur}秒短视频 · ${fmtOpts.pacing}`,
      title: `${dur}s 视频 · ${shortTitle.slice(0, 12)}`,
      hook: first3s || '',
      primaryCopy: scriptBody,
      headline: `${shortTitle.slice(0, 14)} · ${priceTag}`.slice(0, headMax),
      cta,
      visualDirection: `【${spec.label} · 视频 ${dur}s · ${fmtOpts.aspectRatio} · ${fmtOpts.pacing} · ${fmtOpts.audioStyle}】${basisNote}${first3s ? `；前三秒重点：${first3s}` : ''}。`,
      imagePrompt: `Dynamic ${fmtOpts.aspectRatio} fashion short-video keyframe for ${shortTitle}, natural daylight lifestyle styling, clean subject focus, no garbled text`,
      targetChannel: chKey,
      channelSpecSnapshot: getChannelSpecSummary([chKey]),
      sourceImages: genBasis === 'brief_only' ? [] : sourceImages,
      formatOptions: fmtOpts,
      generationBasis: genBasis,
      carouselSlides: [],
      score: 88
    };
  }

  // image_ad (单图标准：默认 4:5，无单独开场钩子)
  const singleCopy = genBasis === 'images_only'
    ? `实拍直出「${shortTitle}」，保留原版色泽与剪裁质感。${customHint ? `${customHint}。` : ''}现享 ${priceTag}（${saveTag}），点击「${cta}」查看尺码！`.slice(0, primaryMax)
    : `${shortTitle}：${topBriefPoints}。${customHint ? `${customHint}。` : ''}现享 ${priceTag}（${saveTag}），点击「${cta}」立即挑选！`.slice(0, primaryMax);

  return {
    creativeType: 'image_ad',
    angle: genBasis === 'images_only' ? '单图原图视觉直出' : '单图核心卖点转化',
    title: `单图 ${fmtOpts.aspectRatio} · ${shortTitle.slice(0, 12)}`,
    hook: '', // 图片类去掉单独开场钩子
    primaryCopy: singleCopy,
    headline: `${shortTitle.slice(0, 16)} · ${priceTag}`.slice(0, headMax),
    cta,
    visualDirection: `【${spec.label} · 单图标准 ${fmtOpts.aspectRatio}】${basisNote}。主体清晰占比 60%+，图面文字 <20%，画面干净高级${fmtOpts.styleNote ? `（风格：${fmtOpts.styleNote}）` : ''}。`,
    imagePrompt: `Clean ${fmtOpts.aspectRatio} Facebook feed e-commerce hero ad photo for ${shortTitle}, ${genBasis === 'brief_only' ? `highlighting ${topBriefPoints}` : 'faithful to the selected reference product image color, texture and silhouette'}, bright natural studio lighting, clean minimal backdrop${fmtOpts.styleNote ? `, ${fmtOpts.styleNote}` : ''}, no garbled text or watermarks`,
    targetChannel: chKey,
    channelSpecSnapshot: getChannelSpecSummary([chKey]),
    sourceImages: genBasis === 'brief_only' ? [] : sourceImages,
    formatOptions: fmtOpts,
    generationBasis: genBasis,
    carouselSlides: [],
    score: 88
  };
}

async function generateCreativesForProduct(d, dbMod, aiMod, aiConfig, productId, opts = {}) {
  const pid = Number(productId);
  if (!Number.isInteger(pid) || pid <= 0) {
    const err = new Error('无效的商品 ID');
    err.status = 400;
    throw err;
  }
  const product = dbMod.getProductById(pid, { light: false });
  if (!product) {
    const err = new Error(`未在商品库中找到商品 #${pid}`);
    err.status = 404;
    throw err;
  }

  // 硬门禁：未确认卖点信息前，绝不生成最终广告创意
  const brief = getProductSellingBrief(d, pid);
  if (!brief || brief.status !== 'confirmed' || !String(brief.content || '').trim()) {
    const err = new Error('卖点信息尚未确认：请先在左侧点击「AI 提炼卖点信息」、编辑并点击「确认卖点信息」后，再生成最终广告创意');
    err.status = 400;
    err.errCode = 'SELLING_BRIEF_UNCONFIRMED';
    throw err;
  }

  const m = resolveProductMetrics(product);
  const allProductImages = collectProductOriginalImages(product);
  const briefLines = brief.sellingPointLines && brief.sellingPointLines.length
    ? brief.sellingPointLines
    : parseBriefSellingLines(brief.content, brief.sections);

  const rawType = String(opts.creativeType || 'image_ad').trim();
  const creativeType = GENERATION_CREATIVE_TYPES.includes(rawType) ? rawType : 'image_ad';
  const latestItem = opts.testItemId
    ? (d.prepare('SELECT * FROM product_test_items WHERE id = ?').get(String(opts.testItemId))
      || d.prepare('SELECT * FROM product_test_items WHERE product_id = ? ORDER BY updated_at DESC LIMIT 1').get(pid))
    : d.prepare('SELECT * FROM product_test_items WHERE product_id = ? ORDER BY updated_at DESC LIMIT 1').get(pid);

  // 投放渠道：默认 Facebook (meta_fb)
  const step2Channels = latestItem ? normalizeChannels(latestItem.channels_json, latestItem.channel) : ['meta_fb'];
  let targetChannel = 'meta_fb';
  if (opts.channel && CHANNEL_SPECS[opts.channel]) {
    targetChannel = opts.channel;
  } else if (Array.isArray(opts.channels) && opts.channels.length && CHANNEL_SPECS[opts.channels[0]]) {
    targetChannel = opts.channels[0];
  } else if (step2Channels.length && CHANNEL_SPECS[step2Channels[0]]) {
    targetChannel = step2Channels[0];
  }
  const spec = CHANNEL_SPECS[targetChannel] || CHANNEL_SPECS.meta_fb;

  // 三种生成依据（原图非必须）
  const rawSelectedImages = normalizeSourceImages(opts.sourceImages, allProductImages);
  const generationBasis = normalizeGenerationBasis(opts.generationBasis, rawSelectedImages.length);
  let sourceImages = generationBasis === 'brief_only' ? [] : rawSelectedImages;
  if ((generationBasis === 'images_only' || generationBasis === 'images_and_brief') && !sourceImages.length) {
    const err = new Error('当前生成依据包含「源头原图」，请先在左侧勾选至少 1 张商品原图，或改选「只取已确认卖点信息（不取原图）」');
    err.status = 400;
    err.errCode = 'SOURCE_IMAGES_REQUIRED';
    throw err;
  }

  const formatOptions = normalizeFormatOptions(creativeType, opts.formatOptions, targetChannel);
  const instruction = String(opts.instruction || '').trim().slice(0, 400);
  const withImage = Boolean(opts.withImage);
  const useBriefInPrompt = generationBasis !== 'images_only';
  const inputCarouselSlides = creativeType === 'carousel'
    ? normalizeCarouselSlides(opts.carouselSlides, formatOptions.carouselCount, sourceImages, useBriefInPrompt ? briefLines : [])
    : [];

  const existingTitles = d.prepare('SELECT title, angle FROM product_test_creatives WHERE product_id = ? ORDER BY created_at DESC LIMIT 8')
    .all(pid)
    .map((r) => `${r.angle || ''}：${r.title}`);

  const typeSpecificRequirement = creativeType === 'carousel'
    ? [
        `素材形式：轮播图（严格规划 ${formatOptions.carouselCount} 张轮播卡片，画幅 ${formatOptions.aspectRatio}，不单独输出开场钩子）。`,
        '请将已确认卖点拆分到每一张卡片，并在 JSON 的 carouselSlides 数组中逐张输出每张图的 sellingPoint（30-70字）与 headline（≤30字）；primaryCopy 为总览正文（≤125字）。',
        inputCarouselSlides.length ? `参考各张图规划：\n${inputCarouselSlides.map((s) => `第 ${s.index} 张(${s.sourceImageLabel || '无原图'})：${s.sellingPoint || '待提炼'}`).join('\n')}` : ''
      ].filter(Boolean).join('\n')
    : (creativeType === 'short_video'
      ? [
          `素材形式：视频（时长 ${formatOptions.durationSec} 秒，画幅 ${formatOptions.aspectRatio}，节奏：${formatOptions.pacing}，字幕/旁白：${formatOptions.audioStyle}${formatOptions.sceneNote ? `，镜头设定：${formatOptions.sceneNote}` : ''}）。`,
          formatOptions.first3sHook ? `前三秒必须按以下设定呈现：${formatOptions.first3sHook}` : '前三秒呈现未指定，请自然设计前 3 秒商品主体与画面亮点。',
          'primaryCopy 输出完整按秒分段视频脚本。'
        ].join('\n')
      : `素材形式：单图（按 Facebook 单图标准制作，画幅 ${formatOptions.aspectRatio}${formatOptions.styleNote ? `，风格：${formatOptions.styleNote}` : ''}；不单独输出开场钩子；primaryCopy 控制在 125 字内、headline 控制在 40 字内）。`);

  const systemPrompt = [
    '你是资深台湾跨境电商 Facebook 广告创意策划，严格遵循 Facebook 广告格式规范（正文 ≤125 字、短标题 ≤40 字、单图默认 4:5、轮播默认 1:1 4 张、视频默认 9:16 15 秒）。',
    '单图与轮播图严禁输出单独的 hook 字段（留空字符串）；仅视频可保留可选的 first3sHook/hook。',
    '只输出合法 JSON，不要附带任何额外解释。'
  ].join('\n');

  const userPrompt = [
    `商品名称：${product.title}`,
    `售价：NT$${m.sellPrice}（原价 NT$${m.listPrice}）｜库存：${m.totalStock}`,
    `投放渠道：${spec.label} (${spec.key})`,
    `渠道规范：${spec.promptGuide}`,
    `本次生成依据：${GENERATION_BASIS_LABELS[generationBasis]}`,
    sourceImages.length
      ? `所选源头原图（共 ${sourceImages.length} 张）：${sourceImages.map((img) => `${img.label}（${img.tag}）`).join('、')}`
      : '本次不取源头原图（纯按已确认卖点信息生成）',
    useBriefInPrompt ? `已确认的商品卖点信息（核心参考）：\n${brief.content}` : '本次仅依据所选源头原图视觉特征生成，不强行套用长卖点文本。',
    typeSpecificRequirement,
    existingTitles.length ? `已有候选素材（请避免角度重复）：${existingTitles.join('；')}` : '',
    instruction ? `补充要求：${instruction}` : '',
    '',
    '请严格输出以下 JSON（creatives 数组严格包含 1 条素材）：',
    '{',
    '  "creatives": [',
    '    {',
    `      "targetChannel": "${targetChannel}",`,
    `      "creativeType": "${creativeType}",`,
    '      "title": "素材名称（8-24字）",',
    '      "angle": "切入角度",',
    creativeType === 'short_video' ? '      "hook": "前三秒呈现设定（如未填可简短总结前3秒）",' : '      "hook": "",',
    '      "primaryCopy": "Facebook 主文案（正文建议 ≤125 字；视频为按秒分镜脚本）",',
    '      "headline": "短标题（≤40 字）",',
    `      "cta": "${(spec.ctaOptions || ['立即選購']).join('|')}",`,
    '      "visualDirection": "画面构图或拍摄说明（30-140字）",',
    '      "imagePrompt": "Clean commercial fashion ad photography prompt in English, no garbled text or watermarks",',
    creativeType === 'carousel'
      ? '      "carouselSlides": [{"index": 1, "sellingPoint": "第1张图下方展示的卖点文案", "headline": "卡片短标题"}],'
      : '      "carouselSlides": [],',
    '      "score": 82到98整数',
    '    }',
    '  ]',
    '}'
  ].filter(Boolean).join('\n');

  let mode = 'rule';
  let aiModel = '';
  let notice = '';
  let generatedDraft = null;

  if (aiMod && typeof aiMod.callChatScene === 'function' && aiConfig && aiConfig.enabled && aiConfig.apiKey) {
    const refSpecs = sourceImages.slice(0, 4).map((img) => ({
      url: img.url,
      label: `${img.label}(${img.tag}) · ${product.title}`
    }));
    const aiRes = (aiMod.callVisionChatScene && refSpecs.length)
      ? await aiMod.callVisionChatScene(aiConfig, 'product_test_creative', userPrompt, systemPrompt, refSpecs)
      : await aiMod.callChatScene(aiConfig, 'product_test_creative', userPrompt, systemPrompt);
    if (aiRes && aiRes.ok && aiRes.mode === 'live' && aiRes.content) {
      const parsed = aiMod.extractJsonFromText(aiRes.content);
      const list = parsed && Array.isArray(parsed.creatives) ? parsed.creatives : (Array.isArray(parsed) ? parsed : (parsed && parsed.title ? [parsed] : []));
      if (list.length) {
        const it = list[0];
        mode = 'live';
        aiModel = aiRes.model || '';
        const aiSlides = creativeType === 'carousel'
          ? normalizeCarouselSlides(
              Array.isArray(it.carouselSlides) && it.carouselSlides.length
                ? it.carouselSlides.map((s, idx) => Object.assign({}, inputCarouselSlides[idx] || {}, s))
                : inputCarouselSlides,
              formatOptions.carouselCount,
              sourceImages,
              useBriefInPrompt ? briefLines : []
            )
          : [];
        generatedDraft = {
          title: String(it.title || `AI ${CREATIVE_TYPES[creativeType]}候选`).trim().slice(0, 120),
          creativeType,
          angle: String(it.angle || '卖点切入').trim().slice(0, 60),
          hook: creativeType === 'short_video' ? String(formatOptions.first3sHook || it.hook || '').trim().slice(0, 200) : '',
          primaryCopy: String(it.primaryCopy || '').trim().slice(0, 1500),
          headline: String(it.headline || product.title).trim().slice(0, 120),
          cta: String(it.cta || (spec.ctaOptions && spec.ctaOptions[0]) || '立即選購').trim().slice(0, 40),
          visualDirection: String(it.visualDirection || '').trim().slice(0, 600),
          imagePrompt: String(it.imagePrompt || '').trim().slice(0, 800),
          targetChannel,
          channelSpecSnapshot: getChannelSpecSummary([targetChannel]),
          sourceImages,
          formatOptions,
          generationBasis,
          briefSnapshot: useBriefInPrompt ? brief.content : '',
          carouselSlides: aiSlides,
          score: Math.round(clampNum(it.score, 60, 99, 86))
        };
      } else {
        notice = 'AI 返回 JSON 解析失败，已回退按 Facebook 规范与已确认卖点生成的结构化创意';
      }
    } else if (aiRes && aiRes.error) {
      notice = `AI 中转调用失败（${aiRes.error}），已回退按 Facebook 规范生成的结构化创意`;
    }
  } else {
    notice = `AI 中转未启用，已按 ${spec.label} 格式（${GENERATION_BASIS_LABELS[generationBasis]}）生成 1 条结构化广告创意`;
  }

  if (!generatedDraft) {
    generatedDraft = buildFallbackSingleCreative(product, m, {
      channel: targetChannel,
      creativeType,
      sourceImages,
      generationBasis,
      briefLines,
      carouselSlides: inputCarouselSlides,
      formatOptions,
      instruction
    });
    generatedDraft.briefSnapshot = useBriefInPrompt ? brief.content : '';
  }

  // 可选：同步 AI 生成广告图（单图/轮播由人点击触发，遵守三种生成依据）
  let imageGeneratedCount = 0;
  let imageWarn = '';
  if (withImage && creativeType !== 'short_video' && aiMod && typeof aiMod.callImageScene === 'function' && aiConfig && aiConfig.enabled && aiConfig.apiKey) {
    const refSpecs = generationBasis === 'brief_only'
      ? []
      : sourceImages.slice(0, 3).map((img) => ({
          url: img.url,
          label: `${img.label} · ${product.title}`
        }));
    const basePrompt = generatedDraft.imagePrompt
      || `Clean high-conversion Facebook fashion e-commerce ad photo for ${product.title}, soft studio lighting`;
    const imgPrompt = `${basePrompt}. Target Facebook format: ${formatOptions.aspectRatio || '4:5'}, clean visual hierarchy, no garbled text or watermarks.`;
    try {
      const imgRes = await aiMod.callImageScene(aiConfig, 'product_test_image', imgPrompt, 'pt_creative', {
        size: spec.imageSize || '1024x1024',
        referenceImages: refSpecs
      });
      if (imgRes && imgRes.ok && imgRes.imageUrl) {
        generatedDraft.imageUrl = imgRes.imageUrl;
        imageGeneratedCount = 1;
      } else if (imgRes && imgRes.error) {
        imageWarn = imgRes.error;
      }
    } catch (e) {
      imageWarn = e.message || 'AI 生图失败';
    }
  } else if (withImage && creativeType !== 'short_video' && (!aiConfig || !aiConfig.enabled || !aiConfig.apiKey)) {
    imageWarn = 'AI 中转未启用，跳过 AI 出图，已保留生图 Prompt';
  }

  const saved = createProductCreative(d, pid, Object.assign({}, generatedDraft, {
    testItemId: latestItem ? latestItem.id : String(opts.testItemId || ''),
    allProductImages,
    source: 'ai',
    aiMode: mode,
    aiModel
  }));

  const combinedNotice = [notice, imageWarn].filter(Boolean).join('；');
  dbMod.addSyncLog(
    'AI 生成最终广告创意',
    mode,
    `#${pid} ${saved.code} (${CREATIVE_TYPES[creativeType]})`,
    1,
    'ok',
    combinedNotice || `按 ${spec.label} 格式（${GENERATION_BASIS_LABELS[generationBasis]}）生成 1 条「${CREATIVE_TYPES[creativeType]}」创意`
  );

  return {
    ok: true,
    mode,
    aiModel,
    notice: combinedNotice,
    imageGeneratedCount,
    appliedChannels: [targetChannel],
    created: [saved],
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
  const product = dbMod.getProductById(Number(row.product_id), { light: false });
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
  const savedSourceImgs = safeJsonParse(row.source_images_json, []);
  const genBasis = normalizeGenerationBasis(row.generation_basis, Array.isArray(savedSourceImgs) ? savedSourceImgs.length : 0);
  let refSpecs = [];
  if (genBasis !== 'brief_only') {
    refSpecs = Array.isArray(savedSourceImgs) && savedSourceImgs.length
      ? savedSourceImgs.slice(0, 3).map((img) => ({ url: img.url, label: `${img.label || '原图'} · ${product.title}` })).filter((x) => x.url)
      : [];
    if (!refSpecs.length) {
      const refUrl = aiMod.resolveProductRefImageUrl ? aiMod.resolveProductRefImageUrl(product) : resolveProductMetrics(product).mainImage;
      if (refUrl) refSpecs = [{ url: refUrl, label: product.title }];
    }
  }
  const fmtOpts = normalizeFormatOptions(row.creative_type, safeJsonParse(row.format_options_json, {}), row.target_channel);
  const rawPrompt = String(opts.prompt || row.image_prompt || '').trim()
    || `High-conversion Facebook fashion advertising visual for ${product.title}. Visual direction: ${row.visual_direction || row.primary_copy || 'clean studio lighting'}. ${genBasis === 'brief_only' ? 'Follow confirmed selling points cleanly.' : 'Strictly preserve the exact garment/product color, pattern, silhouette and details from the selected reference images.'} Clean editorial background, no garbled text.`;
  const prompt = `${rawPrompt} Target channel visual spec: ${sp.label} (${fmtOpts.aspectRatio || '4:5'}).`;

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
  dbMod.addSyncLog('AI 生成测试创意图', 'live', `${row.code} (#${row.product_id})`, 1, 'ok', `渠道 ${sp.label} · 依据 ${GENERATION_BASIS_LABELS[genBasis]} · 模型 ${imgRes.model || ''}`);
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
  GENERATION_CREATIVE_TYPES,
  GENERATION_BASIS_LABELS,
  normalizeChannels,
  getChannelSpecSummary,
  collectProductOriginalImages,
  extractProductSellingPoints,
  normalizeSourceImages,
  normalizeGenerationBasis,
  normalizeFormatOptions,
  parseBriefSellingLines,
  normalizeCarouselSlides,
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
  getProductSellingBrief,
  aiExtractProductSellingBrief,
  saveProductSellingBrief,
  listProductCreatives,
  createProductCreative,
  updateProductCreative,
  deleteProductCreative,
  generateCreativesForProduct,
  generateCreativeImage
};
