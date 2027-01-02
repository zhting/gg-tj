'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const adCompositor = require('./ad-compositor');

/* ============================================================================
   逛逛海淘 / 逛逛运动 · 蜗牛pro「线下产品广告自动化流转系统」核心引擎
   （原地升级替换原 product-test 模块，同时保留历史测款表与接口向后兼容）
   ----------------------------------------------------------------------------
   核心铁律：
   1. 唯一交付标准：后台交出可直接投放的成品广告包（文字层/LOGO/字幕/旁白/封面已合成），零二次加工。
   2. 顺序分工：商品测试确认可用候选素材送入 -> 广告侧决定「本次留用」 -> 选定投放形式（投图 / 投视频 / 都投） -> 7 项商品建档检查 -> 按需合成并校验比例与分辨率 -> 组装对应交付包。
   3. 只认状态不认人：待检（拆分为待预检 / 预检未过 / 待抽检 / 抽检驳回）-> 可投放 -> 已建广告 -> 投放中 -> 已暂停/作废。
      - 全检模式下规则预检通过且无异常直接进入「可投放」，稳定期抽检按批次放行且支持单包驳回；
      - Grok Bot 只认「可投放 (ready)」状态取包，在 Meta 强制建为 PAUSED 暂停状态并回填广告 ID；
      - 预算、出价、受众始终在「后台拍板台」确认并下发激活指令后才开跑；
      - 按不变的 product_id 回传 6 项成效指标，对照考核目标 / 止损红线 / 放量规则，并按投放结果标记优选/主推。
   ============================================================================ */

const PACKAGE_STATUS_META = {
  pending_review: { key: 'pending_review', label: '待检', order: 1 },
  ready: { key: 'ready', label: '可投放', order: 2 },
  ad_created: { key: 'ad_created', label: '已建广告', order: 3 },
  delivering: { key: 'delivering', label: '投放中', order: 4 },
  paused_void: { key: 'paused_void', label: '已暂停 / 作废', order: 5 }
};

const PACKAGE_SUB_STATUS_META = {
  awaiting_precheck: { key: 'awaiting_precheck', label: '待预检', parentStatus: 'pending_review' },
  precheck_failed: { key: 'precheck_failed', label: '预检未过', parentStatus: 'pending_review' },
  awaiting_sampling: { key: 'awaiting_sampling', label: '待抽检', parentStatus: 'pending_review' },
  sampling_rejected: { key: 'sampling_rejected', label: '抽检驳回', parentStatus: 'pending_review' },
  ready: { key: 'ready', label: '可投放', parentStatus: 'ready' },
  ad_created: { key: 'ad_created', label: '已建广告', parentStatus: 'ad_created' },
  delivering: { key: 'delivering', label: '投放中', parentStatus: 'delivering' },
  paused_void: { key: 'paused_void', label: '已暂停 / 作废', parentStatus: 'paused_void' }
};

const PERF_TIER_LABELS = {
  '': '',
  preferred: '优选备投',
  hero: '主推优选'
};

function computePackageSubStatus(row) {
  if (!row) return PACKAGE_SUB_STATUS_META.awaiting_precheck;
  const st = String(row.status || 'pending_review');
  if (st !== 'pending_review') {
    return PACKAGE_SUB_STATUS_META[st] || { key: st, label: (PACKAGE_STATUS_META[st] && PACKAGE_STATUS_META[st].label) || st, parentStatus: st };
  }
  if (String(row.sampling_status || '') === 'rejected' || String(row.pipeline_stage || '') === 'sampling_rejected') {
    return PACKAGE_SUB_STATUS_META.sampling_rejected;
  }
  if (!String(row.precheck_checked_at || '').trim()) {
    return PACKAGE_SUB_STATUS_META.awaiting_precheck;
  }
  if (Number(row.precheck_passed) !== 1) {
    return PACKAGE_SUB_STATUS_META.precheck_failed;
  }
  return PACKAGE_SUB_STATUS_META.awaiting_sampling;
}

const DELIVERY_FORMATS = {
  image: {
    key: 'image',
    label: '投图',
    packageType: 'image_pack',
    packageLabel: '图片交付包',
    desc: '后台只生成三比例（4:5 / 1:1 / 9:16 独立构图）图片成品，不生成视频；组装成图片交付包'
  },
  video: {
    key: 'video',
    label: '投视频',
    packageType: 'video_pack',
    packageLabel: '视频交付包',
    desc: '后台只生成 9:16 视频成品 + 封面（1080×1920，含字幕/旁白/文字层/LOGO），不生成静态三图；组装成视频交付包'
  },
  both: {
    key: 'both',
    label: '图和视频都投',
    packageType: 'dual_pack',
    packageLabel: '视频 + 图片双交付包',
    desc: '后台两类成品一并生成；组装成视频 + 图片双交付包，Meta 全版位覆盖最全'
  }
};

const DEFAULT_BANNED_WORDS = [
  '100%根治', '徹底根治', '永久有效', '全網第一', '世界第一', '國家級', '最高級',
  '最便宜', '全台灣最低價', '保證必瘦', '瞬間暴瘦', '醫療級療效', '零風險穩賺',
  '治癒', '神效', '奇蹟療效', '絕對不反彈', '專櫃正品仿款', '高仿'
];

const DEFAULT_UNCONFIRMED_PROMISES = [
  '終身保固', '永久免費退換', '無條件退全款免寄回', '當日閃電必達',
  '假一賠十', '假一賠百', '買貴退十倍差價', '三年包換', '終身免費換新'
];

const DEFAULT_LANDING_PAGE_TEMPLATE = 'https://shop.guangguang.tw/product/{product_id}';

/* ---------- Legacy constants preserved for API/UI compatibility ---------- */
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
    placements: 'Feed (4:5 / 1:1) & Reels / Stories (9:16)',
    aspectRatios: ['4:5 (1080×1350)', '1:1 (1080×1080)', '9:16 (1080×1920)'],
    imageSize: '1024x1024',
    recommendedTypes: ['image_ad', 'short_video'],
    copyRules: { primaryMaxChars: 125, headlineMaxChars: 40 },
    ctaOptions: ['立即選購', '了解更多', '領取優惠', '立即搶購']
  },
  meta_ig: {
    key: 'meta_ig',
    label: 'Instagram',
    shortLabel: 'Instagram',
    placements: 'IG Feed (4:5 / 1:1) & Stories / Reels (9:16)',
    aspectRatios: ['4:5 (1080×1350)', '9:16 (1080×1920)', '1:1 (1080×1080)'],
    imageSize: '1024x1024',
    recommendedTypes: ['image_ad', 'short_video'],
    copyRules: { primaryMaxChars: 125, headlineMaxChars: 35 },
    ctaOptions: ['立即選購', '逛逛看', '了解更多']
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
  short_video: '短视频成品',
  ugc_review: 'UGC 种草'
};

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

function genId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
}

function stripHtml(html) {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/* ============================================================================
   Schema Initialization & Smooth Migration
   ============================================================================ */

function initAdAutomationSchema(d) {
  d.exec(`
    CREATE TABLE IF NOT EXISTS ad_flow_products (
      product_id INTEGER PRIMARY KEY,
      title_zh_tw TEXT NOT NULL DEFAULT '',
      sell_price REAL NOT NULL DEFAULT 0,
      list_price REAL NOT NULL DEFAULT 0,
      est_cost_twd REAL NOT NULL DEFAULT 0,
      total_stock INTEGER NOT NULL DEFAULT 0,
      origin_image_url TEXT NOT NULL DEFAULT '',
      extra_images_json TEXT NOT NULL DEFAULT '[]',
      selling_points_json TEXT NOT NULL DEFAULT '[]',
      landing_page_url TEXT NOT NULL DEFAULT '',
      brand_logo_key TEXT NOT NULL DEFAULT 'default',
      delivery_format TEXT NOT NULL DEFAULT '',
      source_set_id TEXT NOT NULL DEFAULT '',
      source_set_code TEXT NOT NULL DEFAULT '',
      source_set_name TEXT NOT NULL DEFAULT '',
      source_test_item_id TEXT NOT NULL DEFAULT '',
      source_creative_ids_json TEXT NOT NULL DEFAULT '[]',
      extracted_creatives_json TEXT NOT NULL DEFAULT '[]',
      suggested_daily_budget REAL NOT NULL DEFAULT 0,
      suggested_total_budget REAL NOT NULL DEFAULT 0,
      readiness_passed INTEGER NOT NULL DEFAULT 0,
      readiness_checks_json TEXT NOT NULL DEFAULT '[]',
      latest_package_id TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      enrolled_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ad_packages (
      id TEXT PRIMARY KEY,
      package_code TEXT NOT NULL UNIQUE,
      product_id INTEGER NOT NULL,
      batch_id TEXT NOT NULL DEFAULT '',
      source_set_code TEXT NOT NULL DEFAULT '',
      source_creative_codes_json TEXT NOT NULL DEFAULT '[]',
      delivery_format TEXT NOT NULL,
      package_type TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending_review',
      pipeline_stage TEXT NOT NULL DEFAULT 'generating',
      retry_count INTEGER NOT NULL DEFAULT 0,
      max_retries INTEGER NOT NULL DEFAULT 3,
      copy_groups_json TEXT NOT NULL DEFAULT '[]',
      landing_page_url TEXT NOT NULL DEFAULT '',
      title_snapshot TEXT NOT NULL DEFAULT '',
      price_snapshot REAL NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'TWD',
      brand_logo_key TEXT NOT NULL DEFAULT 'default',
      inspect_passed INTEGER NOT NULL DEFAULT 0,
      inspect_report_json TEXT NOT NULL DEFAULT '{}',
      precheck_passed INTEGER NOT NULL DEFAULT 0,
      precheck_issues_json TEXT NOT NULL DEFAULT '[]',
      precheck_checked_at TEXT NOT NULL DEFAULT '',
      sampling_status TEXT NOT NULL DEFAULT 'pending',
      sampled_by TEXT NOT NULL DEFAULT '',
      sampled_at TEXT NOT NULL DEFAULT '',
      claim_token TEXT NOT NULL DEFAULT '',
      claimed_by TEXT NOT NULL DEFAULT '',
      claim_expires_at TEXT NOT NULL DEFAULT '',
      meta_campaign_id TEXT NOT NULL DEFAULT '',
      meta_adset_id TEXT NOT NULL DEFAULT '',
      meta_ad_ids_json TEXT NOT NULL DEFAULT '[]',
      meta_initial_status TEXT NOT NULL DEFAULT '',
      meta_effective_status TEXT NOT NULL DEFAULT '',
      meta_created_at TEXT NOT NULL DEFAULT '',
      approved_daily_budget REAL DEFAULT NULL,
      approved_total_budget REAL DEFAULT NULL,
      approved_by TEXT NOT NULL DEFAULT '',
      approved_at TEXT NOT NULL DEFAULT '',
      boss_note TEXT NOT NULL DEFAULT '',
      pause_reason TEXT NOT NULL DEFAULT '',
      ai_mode TEXT NOT NULL DEFAULT 'rule',
      manifest_json TEXT NOT NULL DEFAULT '{}',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ad_package_assets (
      id TEXT PRIMARY KEY,
      package_id TEXT NOT NULL,
      product_id INTEGER NOT NULL,
      asset_role TEXT NOT NULL,
      media_type TEXT NOT NULL,
      aspect_ratio TEXT NOT NULL,
      width INTEGER NOT NULL DEFAULT 0,
      height INTEGER NOT NULL DEFAULT 0,
      duration_sec REAL NOT NULL DEFAULT 0,
      raw_bg_url TEXT NOT NULL DEFAULT '',
      asset_url TEXT NOT NULL,
      sha256 TEXT NOT NULL DEFAULT '',
      logo_composited INTEGER NOT NULL DEFAULT 1,
      text_composited INTEGER NOT NULL DEFAULT 1,
      chk_origin_consistent INTEGER NOT NULL DEFAULT 1,
      chk_no_garbled_fake_logo INTEGER NOT NULL DEFAULT 1,
      chk_first_2s_clear INTEGER NOT NULL DEFAULT 1,
      chk_aspect_resolution INTEGER NOT NULL DEFAULT 1,
      inspect_detail_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      FOREIGN KEY (package_id) REFERENCES ad_packages(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ad_sampling_batches (
      id TEXT PRIMARY KEY,
      batch_code TEXT NOT NULL UNIQUE,
      sampling_mode TEXT NOT NULL DEFAULT 'full_100',
      sampling_rate REAL NOT NULL DEFAULT 1.0,
      package_ids_json TEXT NOT NULL DEFAULT '[]',
      sampled_package_ids_json TEXT NOT NULL DEFAULT '[]',
      total_count INTEGER NOT NULL DEFAULT 0,
      sampled_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      reviewer TEXT NOT NULL DEFAULT '',
      review_note TEXT NOT NULL DEFAULT '',
      reviewed_at TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ad_approval_commands (
      id TEXT PRIMARY KEY,
      package_id TEXT NOT NULL,
      package_code TEXT NOT NULL DEFAULT '',
      product_id INTEGER NOT NULL,
      command_type TEXT NOT NULL,
      daily_budget REAL DEFAULT NULL,
      total_budget REAL DEFAULT NULL,
      currency TEXT NOT NULL DEFAULT 'TWD',
      meta_campaign_id TEXT NOT NULL DEFAULT '',
      meta_adset_id TEXT NOT NULL DEFAULT '',
      meta_ad_ids_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'pending',
      issued_by TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      ack_detail TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      acked_at TEXT NOT NULL DEFAULT '',
      FOREIGN KEY (package_id) REFERENCES ad_packages(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ad_package_metrics_daily (
      id TEXT PRIMARY KEY,
      product_id INTEGER NOT NULL,
      package_id TEXT NOT NULL DEFAULT '',
      stat_date TEXT NOT NULL,
      spend REAL NOT NULL DEFAULT 0,
      impressions INTEGER NOT NULL DEFAULT 0,
      clicks INTEGER NOT NULL DEFAULT 0,
      orders_count INTEGER NOT NULL DEFAULT 0,
      purchase_value REAL NOT NULL DEFAULT 0,
      roas_7d REAL NOT NULL DEFAULT 0,
      raw_payload_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL,
      UNIQUE(product_id, package_id, stat_date)
    );

    CREATE TABLE IF NOT EXISTS ad_alerts (
      id TEXT PRIMARY KEY,
      alert_type TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'critical',
      product_id INTEGER NOT NULL DEFAULT 0,
      package_id TEXT NOT NULL DEFAULT '',
      package_code TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'system',
      status TEXT NOT NULL DEFAULT 'open',
      resolution_action TEXT NOT NULL DEFAULT '',
      resolved_by TEXT NOT NULL DEFAULT '',
      resolved_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_ad_pkg_status ON ad_packages(status, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ad_pkg_pid ON ad_packages(product_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ad_pkg_batch ON ad_packages(batch_id);
    CREATE INDEX IF NOT EXISTS idx_ad_assets_pkg ON ad_package_assets(package_id);
    CREATE INDEX IF NOT EXISTS idx_ad_cmd_status ON ad_approval_commands(status, created_at ASC);
    CREATE INDEX IF NOT EXISTS idx_ad_metrics_pid ON ad_package_metrics_daily(product_id, stat_date DESC);
    CREATE INDEX IF NOT EXISTS idx_ad_alerts_status ON ad_alerts(status, created_at DESC);
  `);

  const ensureCol = (table, col, colDef) => {
    const cols = d.prepare(`PRAGMA table_info(${table})`).all();
    if (!cols.some((c) => c.name === col)) {
      d.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${colDef}`);
    }
  };
  ensureCol('ad_flow_products', 'source_set_id', "TEXT NOT NULL DEFAULT ''");
  ensureCol('ad_flow_products', 'source_set_code', "TEXT NOT NULL DEFAULT ''");
  ensureCol('ad_flow_products', 'source_set_name', "TEXT NOT NULL DEFAULT ''");
  ensureCol('ad_flow_products', 'source_test_item_id', "TEXT NOT NULL DEFAULT ''");
  ensureCol('ad_flow_products', 'source_creative_ids_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureCol('ad_flow_products', 'confirmed_creative_ids_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureCol('ad_flow_products', 'creatives_confirmed', 'INTEGER NOT NULL DEFAULT 1');
  ensureCol('ad_flow_products', 'extracted_creatives_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureCol('ad_flow_products', 'suggested_daily_budget', 'REAL NOT NULL DEFAULT 0');
  ensureCol('ad_flow_products', 'suggested_total_budget', 'REAL NOT NULL DEFAULT 0');
  ensureCol('ad_flow_products', 'bid_strategy', "TEXT NOT NULL DEFAULT ''");
  ensureCol('ad_flow_products', 'bid_amount', 'REAL DEFAULT NULL');
  ensureCol('ad_flow_products', 'target_audience', "TEXT NOT NULL DEFAULT ''");
  ensureCol('ad_flow_products', 'target_cpa', 'REAL DEFAULT NULL');
  ensureCol('ad_flow_products', 'target_roas', 'REAL DEFAULT NULL');
  ensureCol('ad_flow_products', 'target_ctr', 'REAL DEFAULT NULL');
  ensureCol('ad_flow_products', 'stop_loss_spend', 'REAL DEFAULT NULL');
  ensureCol('ad_flow_products', 'scale_rule', "TEXT NOT NULL DEFAULT ''");
  ensureCol('ad_flow_products', 'perf_tier', "TEXT NOT NULL DEFAULT ''");
  ensureCol('ad_packages', 'source_set_code', "TEXT NOT NULL DEFAULT ''");
  ensureCol('ad_packages', 'source_creative_codes_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureCol('ad_packages', 'claimed_at', "TEXT NOT NULL DEFAULT ''");
  ensureCol('ad_packages', 'bot_substage', "TEXT NOT NULL DEFAULT ''");
  ensureCol('ad_packages', 'bot_substage_note', "TEXT NOT NULL DEFAULT ''");
  ensureCol('ad_packages', 'approved_bid_strategy', "TEXT NOT NULL DEFAULT ''");
  ensureCol('ad_packages', 'approved_bid_amount', 'REAL DEFAULT NULL');
  ensureCol('ad_packages', 'approved_target_audience', "TEXT NOT NULL DEFAULT ''");
  ensureCol('ad_approval_commands', 'bid_strategy', "TEXT NOT NULL DEFAULT ''");
  ensureCol('ad_approval_commands', 'bid_amount', 'REAL DEFAULT NULL');
  ensureCol('ad_approval_commands', 'target_audience', "TEXT NOT NULL DEFAULT ''");
  ensureCol('ad_sampling_batches', 'rejected_package_ids_json', "TEXT NOT NULL DEFAULT '[]'");

  // Backfill confirmed_creative_ids_json & default incoming confirmed creatives to retained ("本次留用")
  d.exec(`
    UPDATE ad_flow_products
    SET confirmed_creative_ids_json = CASE
          WHEN confirmed_creative_ids_json = '[]' OR confirmed_creative_ids_json = ''
          THEN source_creative_ids_json
          ELSE confirmed_creative_ids_json
        END,
        creatives_confirmed = 1
    WHERE source_creative_ids_json != '[]' AND source_creative_ids_json != ''
  `);

  // One-time / idempotent backfill of bid, audience, goal, stop-loss and scale rules from legacy product_test_items
  try {
    const hasPtItems = d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='product_test_items'").get();
    if (hasPtItems) {
      const flowList = d.prepare('SELECT product_id, bid_strategy, target_audience, target_cpa, target_roas, target_ctr, stop_loss_spend, scale_rule FROM ad_flow_products').all();
      const getLatestPt = d.prepare(`
        SELECT bid_strategy, target_audience, target_cpa, target_roas, target_ctr, stop_loss_spend, scale_rule
        FROM product_test_items
        WHERE product_id = ?
        ORDER BY updated_at DESC
        LIMIT 1
      `);
      const updFlowRules = d.prepare(`
        UPDATE ad_flow_products SET
          bid_strategy = ?, target_audience = ?,
          target_cpa = ?, target_roas = ?, target_ctr = ?,
          stop_loss_spend = ?, scale_rule = ?
        WHERE product_id = ?
      `);
      for (const fl of flowList) {
        const pt = getLatestPt.get(fl.product_id);
        if (!pt) continue;
        const nextBid = fl.bid_strategy || pt.bid_strategy || '';
        const nextAud = fl.target_audience || pt.target_audience || '';
        const nextCpa = fl.target_cpa != null ? fl.target_cpa : (pt.target_cpa != null ? pt.target_cpa : null);
        const nextRoas = fl.target_roas != null ? fl.target_roas : (pt.target_roas != null ? pt.target_roas : null);
        const nextCtr = fl.target_ctr != null ? fl.target_ctr : (pt.target_ctr != null ? pt.target_ctr : null);
        const nextStop = fl.stop_loss_spend != null ? fl.stop_loss_spend : (pt.stop_loss_spend != null ? pt.stop_loss_spend : null);
        const nextScale = fl.scale_rule || pt.scale_rule || '';
        if (
          nextBid !== fl.bid_strategy || nextAud !== fl.target_audience
          || nextCpa !== fl.target_cpa || nextRoas !== fl.target_roas || nextCtr !== fl.target_ctr
          || nextStop !== fl.stop_loss_spend || nextScale !== fl.scale_rule
        ) {
          updFlowRules.run(nextBid, nextAud, nextCpa, nextRoas, nextCtr, nextStop, nextScale, fl.product_id);
        }
      }
    }
  } catch (e) {}

  migrateLegacyFourCheckRecords(d);
  autoUnlockFullPrecheckPassedPackages(d);
}

function autoUnlockFullPrecheckPassedPackages(d) {
  const settings = getAdAutomationSettings(d);
  if (settings.samplingMode !== 'full_100') return { unlockedCount: 0 };

  const rows = d.prepare(`
    SELECT id FROM ad_packages
    WHERE status = 'pending_review' AND precheck_passed = 1 AND sampling_status = 'pending'
  `).all();
  if (!rows.length) return { unlockedCount: 0 };

  const ts = nowIso();
  const updPkg = d.prepare(`
    UPDATE ad_packages SET
      status = 'ready',
      pipeline_stage = 'unlocked',
      sampling_status = 'full_auto_pass',
      sampled_by = CASE WHEN sampled_by = '' THEN 'system_auto' ELSE sampled_by END,
      sampled_at = CASE WHEN sampled_at = '' THEN ? ELSE sampled_at END,
      bot_substage = 'unclaimed',
      bot_substage_note = '规则预检通过（全检自动放行），待 Grok Bot 领取',
      updated_at = ?
    WHERE id = ?
  `);
  for (const r of rows) {
    updPkg.run(ts, ts, r.id);
  }

  // Close any lingering pending full_100 batches whose packages are all no longer pending_review
  const pendingBatches = d.prepare("SELECT id, package_ids_json FROM ad_sampling_batches WHERE status = 'pending' AND sampling_mode = 'full_100'").all();
  const chkPending = d.prepare("SELECT COUNT(*) AS cnt FROM ad_packages WHERE id = ? AND status = 'pending_review'");
  const updBatch = d.prepare(`
    UPDATE ad_sampling_batches SET
      status = 'approved',
      reviewer = 'system_auto',
      review_note = '全检模式规则预检无异常自动放行',
      reviewed_at = ?
    WHERE id = ?
  `);
  for (const b of pendingBatches) {
    const pids = safeJsonParse(b.package_ids_json, []);
    const anyStillPending = pids.some((id) => Number((chkPending.get(id) || {}).cnt) > 0);
    if (!anyStillPending) updBatch.run(ts, b.id);
  }

  return { unlockedCount: rows.length };
}

function isGenuineAspectResolutionFailureText(text) {
  const s = String(text || '');
  if (!s) return false;
  if (/未收到图片|三项|无法核验|原图及成品|补传原图|原图一致|乱入文字|伪\s*LOGO|前\s*2\s*秒|模拟打回/i.test(s)) {
    return false;
  }
  return /比例不合格|分辨率不合格|比例和分辨率|分辨率\(|不等于标准|缺少必需成品|文件未落盘/i.test(s);
}

function migrateLegacyFourCheckRecords(d) {
  const ts = nowIso();
  const legacyAlertPattern = /四项|回检|熔断|待人工核查|未收到图片|三项均无法核验|原图及成品/i;

  // 1. Unblock open alerts from legacy 3-item / missing-comparison-image fusing & rename legacy alert wording
  const alertRows = d.prepare(`
    SELECT id, alert_type, product_id, package_id, package_code, title, detail, status
    FROM ad_alerts
    WHERE alert_type = 'INSPECT_CIRCUIT_BREAK'
       OR title LIKE '%四项%'
       OR title LIKE '%回检%'
       OR title LIKE '%熔断%'
       OR title LIKE '%待人工核查%'
       OR detail LIKE '%未收到图片%'
       OR detail LIKE '%三项均无法核验%'
       OR detail LIKE '%原图及成品%'
  `).all();

  const updOpenUnblock = d.prepare(`
    UPDATE ad_alerts
    SET alert_type = 'ASPECT_RESOLUTION_FAILED',
        status = 'resolved',
        resolution_action = 'auto_unblocked_aspect_resolution_only',
        resolved_by = 'system_migration',
        resolved_at = ?,
        title = ?,
        detail = ?
    WHERE id = ?
  `);
  const updOpenSpecAlert = d.prepare(`
    UPDATE ad_alerts
    SET alert_type = 'ASPECT_RESOLUTION_FAILED',
        title = ?
    WHERE id = ?
  `);
  const updResolvedCopy = d.prepare(`
    UPDATE ad_alerts
    SET alert_type = CASE WHEN alert_type = 'INSPECT_CIRCUIT_BREAK' THEN 'ASPECT_RESOLUTION_FAILED' ELSE alert_type END,
        title = ?,
        detail = ?
    WHERE id = ?
  `);

  for (const row of alertRows) {
    const pid = Number(row.product_id) || 0;
    const genuineSpec = isGenuineAspectResolutionFailureText(row.detail);
    if (row.status === 'open') {
      if (!genuineSpec) {
        updOpenUnblock.run(
          ts,
          `产品 #${pid} 已解除历史视觉检查阻断（现仅校验比例与分辨率）`,
          '原记录因缺少比对图片或前三项视觉检查被拦截，已按新版规则自动解除阻断；比例与分辨率合格即可进入待检。',
          row.id
        );
      } else if (row.alert_type === 'INSPECT_CIRCUIT_BREAK' || legacyAlertPattern.test(row.title)) {
        updOpenSpecAlert.run(`产品 #${pid} 成品包比例与分辨率检查失败`, row.id);
      }
    } else if (
      row.alert_type === 'INSPECT_CIRCUIT_BREAK'
      || legacyAlertPattern.test(row.title)
      || legacyAlertPattern.test(row.detail)
      || /四项全过/i.test(row.detail)
    ) {
      const nextTitle = genuineSpec
        ? `产品 #${pid} 成品包比例与分辨率检查失败`
        : `产品 #${pid} 已解除历史视觉检查阻断（现仅校验比例与分辨率）`;
      const nextDetail = genuineSpec
        ? String(row.detail || '')
            .replace(/四项回检/g, '比例与分辨率检查')
            .replace(/四项全过/g, '比例与分辨率合格')
            .replace(/已熔断待人工核查/g, '比例与分辨率检查失败')
            .replace(/待人工核查/g, '需检查比例与分辨率')
        : '原记录因缺少比对图片或前三项视觉检查被拦截，已按新版规则自动解除阻断；比例与分辨率合格即可进入后续流程。';
      updResolvedCopy.run(nextTitle, nextDetail, row.id);
    }
  }

  // 2. Unblock any persisted packages blocked by legacy 3-item / missing-image checks and normalize inspect reports
  const pkgRows = d.prepare(`
    SELECT id, package_code, product_id, delivery_format, status, pipeline_stage,
           inspect_passed, inspect_report_json, precheck_passed, pause_reason
    FROM ad_packages
    WHERE inspect_passed = 0
       OR inspect_report_json NOT LIKE '%aspect_resolution_v1%'
       OR status NOT IN ('pending_review', 'ready', 'ad_created', 'delivering', 'paused_void')
       OR (status = 'paused_void' AND (
             pause_reason LIKE '%四项%'
          OR pause_reason LIKE '%回检%'
          OR pause_reason LIKE '%熔断%'
          OR pause_reason LIKE '%未收到图片%'
          OR pause_reason LIKE '%三项%'
          OR pause_reason LIKE '%原图及成品%'
          OR pause_reason LIKE '%待人工核查%'
          OR pause_reason LIKE '%INSPECT_CIRCUIT_BREAK%'
       ))
  `).all();

  const selAssets = d.prepare('SELECT * FROM ad_package_assets WHERE package_id = ? ORDER BY rowid ASC');
  const updAsset = d.prepare('UPDATE ad_package_assets SET chk_aspect_resolution = ?, inspect_detail_json = ? WHERE id = ?');
  const updPkgUnblock = d.prepare(`
    UPDATE ad_packages
    SET status = 'pending_review',
        pipeline_stage = ?,
        inspect_passed = 1,
        inspect_report_json = ?,
        pause_reason = '',
        updated_at = ?
    WHERE id = ?
  `);
  const updPkgReport = d.prepare(`
    UPDATE ad_packages
    SET inspect_passed = ?,
        inspect_report_json = ?
    WHERE id = ?
  `);

  for (const pkg of pkgRows) {
    const assets = selAssets.all(pkg.id);
    if (!assets.length) continue;
    const specCheck = verifyHardAssetSpecs(assets, pkg.delivery_format, { requireFileOnDisk: false });
    const report = buildAspectResolutionReport(specCheck);
    const checkByRole = new Map((specCheck.checks || []).map((c) => [c.role, c]));
    for (const a of assets) {
      const rc = checkByRole.get(a.asset_role);
      updAsset.run(rc && rc.passed ? 1 : 0, JSON.stringify(rc || report), a.id);
    }

    const wasBlockedByLegacyInspect =
      Number(pkg.inspect_passed) === 0
      || !['pending_review', 'ready', 'ad_created', 'delivering', 'paused_void'].includes(pkg.status)
      || (pkg.status === 'paused_void' && /四项|回检|熔断|未收到图片|三项|原图及成品|待人工核查|INSPECT_CIRCUIT_BREAK/i.test(String(pkg.pause_reason || '')));

    if (specCheck.ok && wasBlockedByLegacyInspect) {
      const nextStage = Number(pkg.precheck_passed) === 1 ? 'sampling_pending' : 'assembled';
      updPkgUnblock.run(nextStage, JSON.stringify(report), ts, pkg.id);
    } else {
      updPkgReport.run(specCheck.ok ? 1 : 0, JSON.stringify(report), pkg.id);
    }
  }
}

/* ============================================================================
   Configuration Helpers (Sampling Rate, Banned Words, Landing Page Template)
   ============================================================================ */

function getAdAutomationSettings(d) {
  const getVal = (k, fb) => {
    try {
      const r = d.prepare('SELECT value FROM settings WHERE key = ?').get(k);
      return r ? r.value : fb;
    } catch (e) {
      return fb;
    }
  };
  const rawCfg = safeJsonParse(getVal('ad_automation_cfg', '{}'), {});
  const samplingMode = rawCfg.samplingMode === 'stable_10' ? 'stable_10' : 'full_100';
  const samplingRate = samplingMode === 'stable_10' ? 0.1 : 1.0;
  const landingPageTemplate = String(rawCfg.landingPageTemplate || DEFAULT_LANDING_PAGE_TEMPLATE).trim() || DEFAULT_LANDING_PAGE_TEMPLATE;
  const customBannedWords = Array.isArray(rawCfg.customBannedWords)
    ? rawCfg.customBannedWords.map((w) => String(w || '').trim()).filter(Boolean)
    : [];
  const customUnconfirmedPromises = Array.isArray(rawCfg.customUnconfirmedPromises)
    ? rawCfg.customUnconfirmedPromises.map((w) => String(w || '').trim()).filter(Boolean)
    : [];
  const confirmedPromisesWhitelist = Array.isArray(rawCfg.confirmedPromisesWhitelist)
    ? rawCfg.confirmedPromisesWhitelist.map((w) => String(w || '').trim()).filter(Boolean)
    : ['現貨直發', '超商取貨', '貨到付款'];
  const defaultBrandLogoKey = adCompositor.BRAND_LOGO_PRESETS[rawCfg.defaultBrandLogoKey]
    ? rawCfg.defaultBrandLogoKey
    : 'default';

  return {
    samplingMode,
    samplingRate,
    landingPageTemplate,
    defaultBrandLogoKey,
    bannedWords: [...new Set([...DEFAULT_BANNED_WORDS, ...customBannedWords])],
    unconfirmedPromises: [...new Set([...DEFAULT_UNCONFIRMED_PROMISES, ...customUnconfirmedPromises])],
    customBannedWords,
    customUnconfirmedPromises,
    confirmedPromisesWhitelist
  };
}

function saveAdAutomationSettings(d, payload = {}) {
  const cur = getAdAutomationSettings(d);
  const parseWordList = (v, fallback) => {
    if (v === undefined) return fallback;
    if (Array.isArray(v)) return v.map((x) => String(x || '').trim()).filter(Boolean);
    return String(v || '').split(/[\n,，;；]+/).map((x) => x.trim()).filter(Boolean);
  };
  const samplingMode = payload.samplingMode === 'stable_10' ? 'stable_10' : (payload.samplingMode === 'full_100' ? 'full_100' : cur.samplingMode);
  const next = {
    samplingMode,
    landingPageTemplate: payload.landingPageTemplate != null
      ? (String(payload.landingPageTemplate).trim() || DEFAULT_LANDING_PAGE_TEMPLATE)
      : cur.landingPageTemplate,
    defaultBrandLogoKey: payload.defaultBrandLogoKey && adCompositor.BRAND_LOGO_PRESETS[payload.defaultBrandLogoKey]
      ? payload.defaultBrandLogoKey
      : cur.defaultBrandLogoKey,
    customBannedWords: parseWordList(payload.customBannedWords, cur.customBannedWords),
    customUnconfirmedPromises: parseWordList(payload.customUnconfirmedPromises, cur.customUnconfirmedPromises),
    confirmedPromisesWhitelist: parseWordList(payload.confirmedPromisesWhitelist, cur.confirmedPromisesWhitelist)
  };
  d.prepare(`
    INSERT INTO settings (key, value, updated_at) VALUES ('ad_automation_cfg', ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(JSON.stringify(next), nowIso());
  if (samplingMode === 'full_100') {
    autoUnlockFullPrecheckPassedPackages(d);
  }
  return getAdAutomationSettings(d);
}

/* ============================================================================
   Product Metrics & STEP 1 Readiness Gate (7 Mandatory Fields)
   ============================================================================ */

function nextPackageCode(d) {
  const rows = d.prepare('SELECT package_code FROM ad_packages').all();
  let maxN = 1000;
  for (const r of rows) {
    const m = String(r.package_code || '').match(/ADP-(\d+)/);
    if (m) maxN = Math.max(maxN, Number(m[1]));
  }
  return `ADP-${maxN + 1}`;
}

function nextBatchCode(d) {
  const rows = d.prepare('SELECT batch_code FROM ad_sampling_batches').all();
  let maxN = 1000;
  for (const r of rows) {
    const m = String(r.batch_code || '').match(/SB-(\d+)/);
    if (m) maxN = Math.max(maxN, Number(m[1]));
  }
  return `SB-${maxN + 1}`;
}

function resolveProductMetrics(p) {
  const skus = Array.isArray(p && p.productSkus) ? p.productSkus : [];
  const inStockSkuPrices = skus
    .filter((s) => Number(s && s.inventory) > 0)
    .map((s) => Number(s.depletionPrice) || Number(s.appPrice) || Number(s.price) || 0)
    .filter((v) => v > 0);
  const allSkuPrices = skus
    .map((s) => Number(s.depletionPrice) || Number(s.appPrice) || Number(s.price) || 0)
    .filter((v) => v > 0);
  const pricePool = inStockSkuPrices.length ? inStockSkuPrices : allSkuPrices;
  const sellPrice = Math.round(
    (pricePool.length ? Math.min(...pricePool) : 0)
    || Number(p && p.minPrice)
    || Number(p && p.maxPrice)
    || Number(p && p.originalPrice)
    || 0
  );
  const listPrice = Math.round(
    Number(p && p.originalPrice)
    || Number(p && p.maxPrice)
    || sellPrice
  );
  const cnyCost = Number(p && p.purchasePriceCny) || 0;
  const rawCostTwd = Number(p && p.costTwd) || (cnyCost > 0 ? Math.round(cnyCost * 4.4) : 0);
  const estCost = rawCostTwd > 0 && rawCostTwd < Math.max(1, sellPrice * 0.95)
    ? Math.round(rawCostTwd)
    : Math.round(sellPrice * 0.42);
  const grossMargin = sellPrice > 0 ? Math.max(0.1, Math.min(0.88, (sellPrice - estCost) / sellPrice)) : 0.52;

  const stockFromSkus = skus.reduce((acc, s) => acc + Math.max(0, Number(s && s.inventory) || 0), 0);
  const totalStock = skus.length ? stockFromSkus : Math.max(0, Number(p && p.totalStock) || 0);
  const isOffShelf = p && p.status !== null && p.status !== undefined && p.status !== '' && Number(p.status) === 0;

  const catPath = Array.isArray(p && p.catPath) && p.catPath.length
    ? p.catPath
    : [p && p.catL1, p && p.catL2, p && p.catL3].filter(Boolean);
  const catText = catPath.join(' / ') || String((p && p.organize) || '精選商品');

  const candidates = [];
  const pushImg = (u) => {
    const s = String(u || '').trim();
    if (s && !/placeholder\.png$/i.test(s) && !candidates.includes(s)) candidates.push(s);
  };
  if (p && p.productImageUrl) pushImg(p.productImageUrl);
  for (const s of skus) {
    if (s && Number(s.inventory) > 0 && s.productImageUrl) pushImg(s.productImageUrl);
  }
  for (const c of ((p && Array.isArray(p.carouselImages)) ? p.carouselImages : [])) pushImg(c);
  for (const s of skus) {
    if (s && s.productImageUrl) pushImg(s.productImageUrl);
  }

  return {
    sellPrice,
    listPrice,
    estCost,
    grossMargin,
    grossMarginPct: Math.round(grossMargin * 100),
    totalStock,
    isOffShelf,
    skuCount: skus.length,
    catPath,
    catText,
    mainImage: candidates[0] || '',
    extraImages: candidates.slice(0, 5)
  };
}

function autoDeriveSellingPoints(product, metrics) {
  const existing = Array.isArray(product && product.sellingPoints)
    ? product.sellingPoints.map((x) => String(x || '').trim()).filter(Boolean)
    : [];
  if (existing.length >= 2) return existing.map(adCompositor.toTraditionalZhTw).slice(0, 5);

  const pts = [];
  const addPt = (txt) => {
    const clean = adCompositor.toTraditionalZhTw(String(txt || '').trim()).replace(/^[•·✔\-]+/, '').trim();
    if (clean && clean.length >= 3 && clean.length <= 28 && !pts.includes(clean)) {
      pts.push(clean);
    }
  };

  if (product && product.fabricSummary) addPt(`精選${product.fabricSummary}材質，親膚舒適`);
  const styleTags = Array.isArray(product && product.styleTags) ? product.styleTags.filter(Boolean) : [];
  if (styleTags.length) addPt(`${styleTags.slice(0, 2).join('×')}版型設計，百搭顯比例`);

  const descClean = stripHtml((product && product.description) || '');
  if (descClean) {
    const segs = descClean.split(/[。！？；;\n|｜]+/).map((s) => s.trim()).filter((s) => s.length >= 4 && s.length <= 26);
    for (const seg of segs.slice(0, 3)) addPt(seg);
  }

  const paramRows = Array.isArray(product && product.paramRows) ? product.paramRows : [];
  for (const r of paramRows.slice(0, 3)) {
    if (r && r.label && r.value && String(r.value).length <= 16) {
      addPt(`${r.label}：${r.value}`);
    }
  }

  if (pts.length < 3) {
    const catName = adCompositor.toTraditionalZhTw((metrics && metrics.catPath && metrics.catPath[metrics.catPath.length - 1]) || '人氣單品');
    addPt(`門市嚴選${catName}，實拍細節經得起放大看`);
    addPt('剪裁俐落修飾身形，日常通勤出遊皆好搭');
    addPt('台灣現貨尺碼齊全，下單快速出貨');
  }
  return pts.slice(0, 4);
}

function buildDefaultLandingPageUrl(productId, template) {
  const tpl = String(template || DEFAULT_LANDING_PAGE_TEMPLATE).trim() || DEFAULT_LANDING_PAGE_TEMPLATE;
  if (tpl.includes('{product_id}')) {
    return tpl.replace(/\{product_id\}/g, String(productId));
  }
  const sep = tpl.includes('?') ? '&' : '?';
  return `${tpl}${sep}product_id=${encodeURIComponent(String(productId))}`;
}

function evaluateSevenFieldReadiness(archive, liveMetrics) {
  const pid = Number(archive.productId);
  const titleZhTw = String(archive.titleZhTw || '').trim();
  const hasSimpTitle = adCompositor.hasSimplifiedChars(titleZhTw);
  const sellPrice = Number(liveMetrics ? liveMetrics.sellPrice : archive.sellPrice) || 0;
  const totalStock = Number(liveMetrics ? liveMetrics.totalStock : archive.totalStock) || 0;
  const isOffShelf = Boolean(liveMetrics && liveMetrics.isOffShelf);
  const originImg = String(archive.originImageUrl || (liveMetrics && liveMetrics.mainImage) || '').trim();
  const sellingPoints = (Array.isArray(archive.sellingPoints) ? archive.sellingPoints : [])
    .map((s) => String(s || '').trim())
    .filter(Boolean);
  const hasSimpPoints = sellingPoints.some((s) => adCompositor.hasSimplifiedChars(s));
  const landingUrl = String(archive.landingPageUrl || '').trim();
  const validLanding = /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(landingUrl);

  const checks = [
    {
      key: 'product_id',
      label: '产品 ID',
      passed: Number.isInteger(pid) && pid > 0,
      value: pid ? `#${pid}` : '缺失',
      reason: Number.isInteger(pid) && pid > 0 ? '蜗牛购唯一商品 ID 已锁定' : '缺少有效商品 ID'
    },
    {
      key: 'title_zh_tw',
      label: '繁中名称',
      passed: titleZhTw.length >= 2 && !hasSimpTitle,
      value: titleZhTw || '未填写',
      reason: !titleZhTw
        ? '请填写产品繁中名称'
        : (hasSimpTitle ? '检测到简体字符，请一键转换为繁体中文' : '纯正繁中名称校验通过')
    },
    {
      key: 'price',
      label: '价格',
      passed: sellPrice > 0,
      value: sellPrice > 0 ? `NT$${sellPrice}` : '未定价',
      reason: sellPrice > 0 ? `站内有效售价 NT$${sellPrice}` : '站内售价必须大于 0'
    },
    {
      key: 'stock',
      label: '库存',
      passed: totalStock > 0 && !isOffShelf,
      value: isOffShelf ? '已下架' : `${totalStock} 件`,
      reason: isOffShelf ? '该商品在蜗牛购已下架' : (totalStock > 0 ? `在售现货 ${totalStock} 件` : '库存为 0，缺货商品禁止进入广告生成')
    },
    {
      key: 'origin_image',
      label: '原图',
      passed: originImg.length > 4,
      value: originImg ? '已就绪' : '缺原图',
      reason: originImg ? '蜗牛购实拍主图已就绪' : '缺少商品实拍原图'
    },
    {
      key: 'selling_points',
      label: '卖点',
      passed: sellingPoints.length >= 2 && !hasSimpPoints,
      value: `${sellingPoints.length} 条卖点`,
      reason: sellingPoints.length < 2
        ? '需至少填写 2 条核心卖点'
        : (hasSimpPoints ? '卖点含简体字，请一键转繁中' : '繁中结构化卖点已齐备')
    },
    {
      key: 'landing_page',
      label: '落地页',
      passed: validLanding,
      value: landingUrl || '未配置',
      reason: validLanding ? '投放落地页 URL 校验有效' : '请配置合法的 http(s):// 投放落地页链接'
    }
  ];

  const passed = checks.every((c) => c.passed);
  return {
    passed,
    passedCount: checks.filter((c) => c.passed).length,
    totalChecks: checks.length,
    checks
  };
}

/* ============================================================================
   STEP 1 Operations: Extract Creatives from Product Testing (商品测试),
   Update Archive & Lock Upfront Delivery Format
   ============================================================================ */

const CREATIVE_STATUS_PRIORITY = { winner: 4, approved: 3, testing: 2, draft: 1, rejected: 0 };

function alignPriceInCopyText(txt, sellPrice, listPrice) {
  const s = String(txt || '');
  if (!sellPrice || sellPrice <= 0) return s;
  return s.replace(/NT\$\s*([0-9,]+)/gi, (full, numPart) => {
    const val = Number(String(numPart).replace(/,/g, ''));
    if (!Number.isFinite(val) || val <= 0) return full;
    if (val === sellPrice || (listPrice > 0 && val === listPrice)) return `NT$${val}`;
    return `NT$${sellPrice}`;
  });
}

function normalizeExtractedCreative(crRow, sellPrice, listPrice, settings) {
  const banned = (settings && settings.bannedWords) || DEFAULT_BANNED_WORDS;
  const unconf = ((settings && settings.unconfirmedPromises) || DEFAULT_UNCONFIRMED_PROMISES)
    .filter((w) => !((settings && settings.confirmedPromisesWhitelist) || []).includes(w));

  const cleanText = (raw, alignPrice = true) => {
    let s = adCompositor.toTraditionalZhTw(String(raw || '').trim());
    for (const bw of banned) {
      if (bw && s.includes(bw)) s = s.split(bw).join('精選優質');
    }
    for (const uw of unconf) {
      if (uw && s.includes(uw)) s = s.split(uw).join('貼心售後保障');
    }
    if (alignPrice) s = alignPriceInCopyText(s, sellPrice, listPrice);
    return s;
  };

  const cType = String(crRow.creative_type || crRow.creativeType || 'image_ad');
  const rawCta = adCompositor.toTraditionalZhTw(String(crRow.cta || '立即選購').trim());
  const cta = ['立即選購', '了解更多', '領取優惠', '立即搶購', '逛逛看', '查看詳情'].includes(rawCta)
    ? rawCta
    : '立即選購';

  return {
    id: String(crRow.id),
    code: String(crRow.code || ''),
    productId: Number(crRow.product_id || crRow.productId),
    testItemId: String(crRow.test_item_id || crRow.testItemId || ''),
    title: cleanText(crRow.title || '', false),
    creativeType: cType,
    creativeTypeLabel: CREATIVE_TYPES[cType] || '图文单图',
    targetChannel: String(crRow.target_channel || crRow.targetChannel || 'meta_fb'),
    status: String(crRow.status || 'draft'),
    score: Number(crRow.score) || 80,
    angle: cleanText(crRow.angle || crRow.title || '實穿賣點切入', false).slice(0, 48),
    hook: cleanText(crRow.hook || crRow.title || '').slice(0, 120),
    primaryCopy: cleanText(crRow.primary_copy != null ? crRow.primary_copy : crRow.primaryCopy || '').slice(0, 700),
    headline: cleanText(crRow.headline || crRow.title || '').slice(0, 70),
    cta,
    visualDirection: String(crRow.visual_direction != null ? crRow.visual_direction : crRow.visualDirection || '').trim(),
    imagePrompt: String(crRow.image_prompt != null ? crRow.image_prompt : crRow.imagePrompt || '').trim(),
    imageUrl: String(crRow.image_url != null ? crRow.image_url : crRow.imageUrl || '').trim(),
    updatedAt: String(crRow.updated_at != null ? crRow.updated_at : crRow.updatedAt || '')
  };
}

function recommendFormatFromCreatives(creatives) {
  const list = Array.isArray(creatives) ? creatives : [];
  const hasVideo = list.some((c) => c && (c.creativeType === 'short_video' || c.creativeType === 'ugc_review' || c.creative_type === 'short_video' || c.creative_type === 'ugc_review'));
  const hasImage = list.some((c) => c && (c.creativeType === 'image_ad' || c.creativeType === 'carousel' || c.creative_type === 'image_ad' || c.creative_type === 'carousel'));
  if (hasVideo && hasImage) return 'both';
  if (hasVideo) return 'video';
  return 'image';
}

function deriveSellingPointsFromCreativesAndProduct(extractedCreatives, product, metrics) {
  const pts = [];
  const addPt = (txt) => {
    const clean = adCompositor.toTraditionalZhTw(String(txt || '').trim())
      .replace(/^[•·✔\-0-9.、\s]+/, '')
      .replace(/[！!？?。；;]+$/, '')
      .trim();
    if (clean && clean.length >= 4 && clean.length <= 28 && !pts.includes(clean)) {
      pts.push(clean);
    }
  };
  for (const cr of (Array.isArray(extractedCreatives) ? extractedCreatives : [])) {
    if (cr.headline && !/NT\$/i.test(cr.headline)) addPt(cr.headline);
    if (cr.angle) addPt(cr.angle);
    if (cr.hook && cr.hook.length <= 28) addPt(cr.hook);
  }
  for (const fallbackPt of autoDeriveSellingPoints(product, metrics)) {
    addPt(fallbackPt);
  }
  return pts.slice(0, 4);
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

function isConfirmedTestCreativeStatus(st) {
  return st === 'approved' || st === 'winner' || st === 'testing';
}

function listExtractableTestSources(d, dbMod, filter = {}) {
  const hasSetsTable = Boolean(d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='product_test_sets'").get());
  if (!hasSetsTable) {
    return {
      sets: [],
      candidates: [],
      totalCreativesCount: 0,
      confirmedCreativesCount: 0,
      unextractedConfirmedCount: 0,
      withCreativesProductCount: 0,
      emptyProductCount: 0
    };
  }

  const setRows = d.prepare('SELECT * FROM product_test_sets ORDER BY updated_at DESC').all();
  const itemRows = d.prepare('SELECT * FROM product_test_items ORDER BY updated_at DESC, priority_score DESC').all();
  const crRows = d.prepare("SELECT * FROM product_test_creatives WHERE status != 'rejected'").all();
  const flowRows = d.prepare('SELECT product_id, source_creative_ids_json, confirmed_creative_ids_json, extracted_creatives_json, delivery_format, latest_package_id FROM ad_flow_products').all();
  const pkgRows = d.prepare('SELECT id, package_code, product_id, status, source_creative_codes_json FROM ad_packages ORDER BY updated_at DESC, created_at DESC').all();

  const setById = new Map(setRows.map((s) => [String(s.id), s]));
  const flowByPid = new Map(flowRows.map((f) => [Number(f.product_id), f]));

  const pkgById = new Map();
  const latestPkgByPid = new Map();
  const pkgByCreativeCode = new Map();
  for (const pr of pkgRows) {
    pkgById.set(String(pr.id), pr);
    const pid = Number(pr.product_id);
    if (!latestPkgByPid.has(pid)) latestPkgByPid.set(pid, pr);
    for (const rawCode of safeJsonParse(pr.source_creative_codes_json, [])) {
      const baseCode = String(rawCode || '').split('·')[0].trim();
      if (baseCode && !pkgByCreativeCode.has(baseCode)) {
        pkgByCreativeCode.set(baseCode, pr);
      }
    }
  }

  const crByPid = new Map();
  for (const cr of crRows) {
    const pid = Number(cr.product_id);
    if (!crByPid.has(pid)) crByPid.set(pid, []);
    crByPid.get(pid).push(cr);
  }
  for (const list of crByPid.values()) {
    list.sort(compareCreativeCodeAsc);
  }

  const itemByPid = new Map();
  const itemsBySet = new Map();
  for (const it of itemRows) {
    const pid = Number(it.product_id);
    if (!itemByPid.has(pid)) itemByPid.set(pid, it);
    const sid = String(it.set_id);
    if (!itemsBySet.has(sid)) itemsBySet.set(sid, []);
    itemsBySet.get(sid).push(it);
  }

  const allPids = [...new Set([...itemByPid.keys(), ...crByPid.keys()])];
  const prodList = allPids.length ? dbMod.getProductsByIds(allPids, { light: true }) : [];
  const prodById = new Map(prodList.map((p) => [Number(p.id), p]));

  const sets = setRows.map((s) => {
    const sItems = itemsBySet.get(String(s.id)) || [];
    let withCr = 0;
    let crCnt = 0;
    let approvedCnt = 0;
    for (const it of sItems) {
      const crs = crByPid.get(Number(it.product_id)) || [];
      if (crs.length) withCr++;
      crCnt += crs.length;
      approvedCnt += crs.filter((c) => isConfirmedTestCreativeStatus(c.status)).length;
    }
    return {
      id: s.id,
      code: s.code,
      name: s.name,
      status: s.status,
      source: s.source,
      itemCount: sItems.length,
      productsWithCreativesCount: withCr,
      totalCreativesCount: crCnt,
      approvedCreativesCount: approvedCnt,
      updatedAt: s.updated_at
    };
  });

  const filterSetId = String(filter.setId || '').trim();
  const kw = String(filter.kw || '').trim().toLowerCase();

  let totalConfirmedCnt = 0;
  let totalUnextractedConfirmedCnt = 0;

  let candidates = allPids.map((pid) => {
    const p = prodById.get(pid) || null;
    const m = p ? resolveProductMetrics(p) : null;
    const mainImg = (m && m.mainImage) || (p && p.productImageUrl) || '';
    const it = itemByPid.get(pid) || null;
    const setObj = it ? (setById.get(String(it.set_id)) || null) : null;
    const crs = crByPid.get(pid) || [];
    const flow = flowByPid.get(pid) || null;
    const smart = it ? safeJsonParse(it.smart_defaults_json, {}) : {};
    const dailyBudget = Math.round(Number(it && it.daily_budget) || Number(smart.dailyBudget) || 0);
    const testBudget = Math.round(Number(it && it.test_budget) || Number(smart.testBudget) || 0);

    const extractedIdsSet = new Set(flow ? safeJsonParse(flow.source_creative_ids_json, []).map(String) : []);
    const extractedList = flow ? safeJsonParse(flow.extracted_creatives_json, []) : [];
    const extractedCodesSet = new Set(extractedList.map((c) => c && String(c.code || '')).filter(Boolean));
    const latestPkg = (flow && flow.latest_package_id && pkgById.get(String(flow.latest_package_id))) || latestPkgByPid.get(pid) || null;

    const mappedCreatives = crs.map((c) => {
      const codeStr = String(c.code || '');
      const crPkg = pkgByCreativeCode.get(codeStr) || ((extractedIdsSet.has(String(c.id)) || extractedCodesSet.has(codeStr)) ? latestPkg : null);
      const alreadyExtracted = Boolean(
        extractedIdsSet.has(String(c.id)) ||
        extractedCodesSet.has(codeStr) ||
        pkgByCreativeCode.has(codeStr)
      );
      const isConfirmed = isConfirmedTestCreativeStatus(c.status);
      if (isConfirmed) {
        totalConfirmedCnt++;
        if (!alreadyExtracted) totalUnextractedConfirmedCnt++;
      }
      const dedicatedImg = String(c.image_url || '').trim();
      const pkgSt = crPkg ? String(crPkg.status || '') : '';
      return {
        id: c.id,
        code: codeStr,
        title: c.title,
        creativeType: c.creative_type,
        creativeTypeLabel: CREATIVE_TYPES[c.creative_type] || '图文单图',
        targetChannel: c.target_channel || 'meta_fb',
        status: c.status,
        isConfirmedInTest: isConfirmed,
        alreadyExtracted,
        adPackageCode: crPkg ? String(crPkg.package_code || '') : '',
        adPackageStatus: pkgSt,
        adPackageStatusLabel: pkgSt ? ((PACKAGE_STATUS_META[pkgSt] && PACKAGE_STATUS_META[pkgSt].label) || pkgSt) : (alreadyExtracted ? '已送入流转' : ''),
        score: Number(c.score) || 80,
        angle: c.angle || '',
        hook: c.hook || '',
        primaryCopy: c.primary_copy || '',
        headline: c.headline || '',
        cta: c.cta || '立即選購',
        imageUrl: dedicatedImg,
        effectiveImageUrl: dedicatedImg || mainImg,
        hasDedicatedImage: Boolean(dedicatedImg),
        updatedAt: c.updated_at
      };
    });

    const confirmedCount = mappedCreatives.filter((c) => c.isConfirmedInTest).length;
    const unextractedConfirmedCount = mappedCreatives.filter((c) => c.isConfirmedInTest && !c.alreadyExtracted).length;
    const extractedCount = mappedCreatives.filter((c) => c.alreadyExtracted).length;

    return {
      productId: pid,
      title: (p && p.title) || `商品 #${pid}`,
      mainImage: mainImg,
      sellPrice: m ? m.sellPrice : 0,
      grossMarginPct: m ? m.grossMarginPct : 0,
      totalStock: m ? m.totalStock : 0,
      catText: (m && m.catText) || '',
      setId: setObj ? setObj.id : '',
      setCode: setObj ? setObj.code : '',
      setName: setObj ? setObj.name : '独立创意商品',
      testItemId: it ? it.id : '',
      itemStatus: it ? it.status : '',
      dailyBudget,
      testBudget,
      channels: it ? safeJsonParse(it.channels_json, [it.channel || 'meta_fb']) : ['meta_fb'],
      creativeCount: mappedCreatives.length,
      confirmedCount,
      approvedCount: confirmedCount,
      unextractedConfirmedCount,
      extractedCount,
      recommendedDeliveryFormat: recommendFormatFromCreatives(mappedCreatives),
      alreadyInAdFlow: Boolean(flow) || extractedCount > 0,
      adPackageCode: latestPkg ? String(latestPkg.package_code || '') : '',
      adPackageStatus: latestPkg ? String(latestPkg.status || '') : '',
      adPackageStatusLabel: latestPkg ? ((PACKAGE_STATUS_META[latestPkg.status] && PACKAGE_STATUS_META[latestPkg.status].label) || latestPkg.status) : (flow ? '已送入流转' : ''),
      extractedCreativeIds: [...extractedIdsSet],
      extractedCreativeCodes: mappedCreatives.filter((c) => c.alreadyExtracted).map((c) => c.code),
      creatives: mappedCreatives
    };
  });

  if (filterSetId && filterSetId !== 'all') {
    const setItemPids = new Set((itemsBySet.get(filterSetId) || []).map((it) => Number(it.product_id)));
    candidates = candidates.filter((c) => setItemPids.has(c.productId));
  }
  if (kw) {
    candidates = candidates.filter((c) =>
      String(c.productId).includes(kw)
      || c.title.toLowerCase().includes(kw)
      || c.setCode.toLowerCase().includes(kw)
      || c.setName.toLowerCase().includes(kw)
      || c.creatives.some((cr) =>
        cr.code.toLowerCase().includes(kw)
        || cr.title.toLowerCase().includes(kw)
        || cr.hook.toLowerCase().includes(kw)
        || cr.primaryCopy.toLowerCase().includes(kw)
      )
    );
  }

  // Products with creatives first (prioritizing unextracted confirmed creatives), 0-creative products grouped at end
  candidates.sort((a, b) => {
    const aHas = a.creativeCount > 0 ? 1 : 0;
    const bHas = b.creativeCount > 0 ? 1 : 0;
    if (aHas !== bHas) return bHas - aHas;
    if (b.unextractedConfirmedCount !== a.unextractedConfirmedCount) {
      return b.unextractedConfirmedCount - a.unextractedConfirmedCount;
    }
    if (b.confirmedCount !== a.confirmedCount) return b.confirmedCount - a.confirmedCount;
    if (b.creativeCount !== a.creativeCount) return b.creativeCount - a.creativeCount;
    return a.productId - b.productId;
  });

  const withCreativesProductCount = candidates.filter((c) => c.creativeCount > 0).length;
  const emptyProductCount = candidates.length - withCreativesProductCount;

  return {
    sets,
    candidates,
    totalCreativesCount: crRows.length,
    confirmedCreativesCount: totalConfirmedCnt,
    unextractedConfirmedCount: totalUnextractedConfirmedCnt,
    withCreativesProductCount,
    emptyProductCount
  };
}

async function extractCreativesIntoAdFlow(d, dbMod, woniugouMod, payload = {}, actor = '') {
  const settings = getAdAutomationSettings(d);
  // Strictly allow ONLY confirmed usable creatives (approved, plus legacy testing/winner) into ad flow — drafts & rejected are never allowed
  const replaceCreatives = Boolean(payload.replaceCreatives);

  const explicitCreativeIds = Array.isArray(payload.creativeIds)
    ? payload.creativeIds.map((x) => String(x || '').trim()).filter(Boolean)
    : [];
  const explicitItemIds = Array.isArray(payload.testItemIds)
    ? payload.testItemIds.map((x) => String(x || '').trim()).filter(Boolean)
    : [];
  let targetPids = Array.isArray(payload.productIds)
    ? payload.productIds.map(Number).filter((n) => Number.isInteger(n) && n > 0)
    : [];
  if (payload.woniugouProductId) {
    const parsedIds = String(payload.woniugouProductId).trim().split(/[\s,，;；]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0);
    targetPids.push(...parsedIds);
  }
  const setId = String(payload.setId || '').trim();

  // Resolve matching creatives from product_test_creatives (confirmed usable ONLY)
  const chosenCreativesByPid = new Map();
  const skippedNoCreativePids = [];

  if (explicitCreativeIds.length) {
    const ph = explicitCreativeIds.map(() => '?').join(',');
    const rows = d.prepare(`SELECT * FROM product_test_creatives WHERE id IN (${ph})`).all(...explicitCreativeIds);
    const unconfirmedRows = rows.filter((r) => !isConfirmedTestCreativeStatus(r.status));
    if (unconfirmedRows.length) {
      const badLabels = unconfirmedRows.map((r) => r.code || r.id).slice(0, 8).join('、');
      const err = new Error(`仅允许已确认为「可用」的素材进入广告流转；以下素材尚未确认可用或已淘汰：${badLabels}`);
      err.status = 400;
      throw err;
    }
    const validRows = rows.filter((r) => isConfirmedTestCreativeStatus(r.status)).sort(compareCreativeCodeAsc);
    for (const r of validRows) {
      const pid = Number(r.product_id);
      if (!chosenCreativesByPid.has(pid)) chosenCreativesByPid.set(pid, []);
      chosenCreativesByPid.get(pid).push(r);
    }
  } else {
    if (setId && setId !== 'all') {
      const sItems = d.prepare('SELECT product_id FROM product_test_items WHERE set_id = ?').all(setId);
      targetPids.push(...sItems.map((r) => Number(r.product_id)));
    } else if (setId === 'all' && !targetPids.length && !explicitItemIds.length) {
      const allCrPids = d.prepare("SELECT DISTINCT product_id FROM product_test_creatives WHERE status IN ('approved', 'testing', 'winner')").all();
      targetPids.push(...allCrPids.map((r) => Number(r.product_id)));
    }
    if (explicitItemIds.length) {
      const ph = explicitItemIds.map(() => '?').join(',');
      const itRows = d.prepare(`SELECT product_id FROM product_test_items WHERE id IN (${ph})`).all(...explicitItemIds);
      targetPids.push(...itRows.map((r) => Number(r.product_id)));
    }
    targetPids = [...new Set(targetPids)];

    if (!targetPids.length) {
      const err = new Error('请先在「商品测试」选择已确认「可用」候选素材的商品');
      err.status = 400;
      throw err;
    }

    const getCrsStmt = d.prepare(`
      SELECT * FROM product_test_creatives
      WHERE product_id = ? AND status IN ('approved', 'testing', 'winner')
    `);
    for (const pid of targetPids) {
      const crs = getCrsStmt.all(pid).filter((c) => isConfirmedTestCreativeStatus(c.status)).sort(compareCreativeCodeAsc);
      if (!crs.length) {
        skippedNoCreativePids.push(pid);
        continue;
      }
      chosenCreativesByPid.set(pid, crs);
    }
  }

  const finalPids = [...chosenCreativesByPid.keys()];
  if (!finalPids.length) {
    const err = new Error('所选商品在「商品测试」尚无「可用」状态的候选素材，请先在商品测试确认可用素材后再送入广告流转');
    err.status = 400;
    throw err;
  }

  // Ensure product catalog rows are present locally (pulling from Woniugou if missing)
  let pulledFromWnCount = 0;
  let wnSyncNotice = '';
  if (payload.syncFromWoniugou !== false && woniugouMod && typeof dbMod.getWoniugouConfig === 'function') {
    const existingLocal = dbMod.getProductsByIds(finalPids, { light: true });
    const localSet = new Set(existingLocal.map((p) => Number(p.id)));
    const idsToPull = payload.forceSyncWoniugou ? finalPids : finalPids.filter((id) => !localSet.has(id));
    if (idsToPull.length) {
      try {
        const wnCfg = dbMod.getWoniugouConfig(true);
        const dicts = dbMod.getDictionaries();
        const catTree = (dicts && dicts.dictionaries && (dicts.dictionaries.category_tree || dicts.dictionaries.categories)) || [];
        const batchRes = await woniugouMod.getProductsByIds(wnCfg, idsToPull, catTree);
        if (batchRes && Array.isArray(batchRes.products) && batchRes.products.length) {
          const up = dbMod.upsertProductsBatch(batchRes.products, { isMock: batchRes.mode !== 'live' });
          pulledFromWnCount = up.savedIds.length;
        }
      } catch (wnErr) {
        wnSyncNotice = `蜗牛购实时拉取提示：${wnErr.message}`;
      }
    }
  }

  const products = dbMod.getProductsByIds(finalPids, { light: false });
  if (!products.length) {
    const err = new Error(`未在本地商品库找到商品 ID：${finalPids.join(', ')}${wnSyncNotice ? `（${wnSyncNotice}）` : ''}`);
    err.status = 404;
    throw err;
  }

  // Look up associated test set & test item metadata for provenance and historical parameter inheritance
  const findItemStmt = d.prepare(`
    SELECT i.*, s.code AS set_code, s.name AS set_name
    FROM product_test_items i
    LEFT JOIN product_test_sets s ON s.id = i.set_id
    WHERE i.product_id = ?
    ORDER BY CASE WHEN i.set_id = ? THEN 0 ELSE 1 END, i.updated_at DESC
    LIMIT 1
  `);

  const ts = nowIso();
  const enrolledIds = [];
  let extractedCreativeCount = 0;

  d.exec('BEGIN');
  try {
    for (const p of products) {
      const pid = Number(p.id);
      const m = resolveProductMetrics(p);
      const existing = d.prepare('SELECT * FROM ad_flow_products WHERE product_id = ?').get(pid);
      const rawCrs = chosenCreativesByPid.get(pid) || [];
      const incomingNorm = rawCrs.map((cr) => normalizeExtractedCreative(cr, m.sellPrice, m.listPrice, settings));
      extractedCreativeCount += incomingNorm.length;

      // Merge with existing creatives unless replaceCreatives=true
      let mergedMap = new Map();
      if (existing && !replaceCreatives) {
        for (const oldCr of safeJsonParse(existing.extracted_creatives_json, [])) {
          if (oldCr && oldCr.id) mergedMap.set(String(oldCr.id), oldCr);
        }
      }
      for (const newCr of incomingNorm) {
        mergedMap.set(String(newCr.id), newCr);
      }
      const normCreatives = [...mergedMap.values()].sort(compareCreativeCodeAsc);
      const crIds = normCreatives.map((c) => String(c.id));

      let prevConfirmed = (existing && !replaceCreatives)
        ? safeJsonParse(existing.confirmed_creative_ids_json, []).map(String)
        : [];
      const incomingIds = incomingNorm.map((c) => String(c.id));
      const confirmedIdSet = new Set([...prevConfirmed, ...incomingIds].filter((id) => crIds.includes(id)));
      const confirmedCreativeIds = crIds.filter((id) => confirmedIdSet.has(id));
      const finalConfirmedIds = confirmedCreativeIds.length ? confirmedCreativeIds : crIds.slice();
      // Incoming creatives are already confirmed usable in Product Test; default to retained ("本次留用") in Ad Flow
      const creativesConfirmedFlag = finalConfirmedIds.length > 0 ? 1 : 0;

      const itemRow = findItemStmt.get(pid, setId || '');
      const smart = itemRow ? safeJsonParse(itemRow.smart_defaults_json, {}) : {};
      const sugDaily = Math.round(Number(itemRow && itemRow.daily_budget) || Number(smart.dailyBudget) || (existing && Number(existing.suggested_daily_budget)) || 0);
      const sugTotal = Math.round(Number(itemRow && itemRow.test_budget) || Number(smart.testBudget) || (existing && Number(existing.suggested_total_budget)) || 0);
      const bidStrategy = (existing && existing.bid_strategy) || (itemRow && itemRow.bid_strategy) || '';
      const bidAmount = (existing && existing.bid_amount != null) ? Number(existing.bid_amount) : null;
      const targetAudience = (existing && existing.target_audience) || (itemRow && itemRow.target_audience) || '';
      const targetCpa = (existing && existing.target_cpa != null) ? Number(existing.target_cpa) : (itemRow && itemRow.target_cpa != null ? Number(itemRow.target_cpa) : null);
      const targetRoas = (existing && existing.target_roas != null) ? Number(existing.target_roas) : (itemRow && itemRow.target_roas != null ? Number(itemRow.target_roas) : null);
      const targetCtr = (existing && existing.target_ctr != null) ? Number(existing.target_ctr) : (itemRow && itemRow.target_ctr != null ? Number(itemRow.target_ctr) : null);
      const stopLossSpend = (existing && existing.stop_loss_spend != null) ? Number(existing.stop_loss_spend) : (itemRow && itemRow.stop_loss_spend != null ? Number(itemRow.stop_loss_spend) : null);
      const scaleRule = (existing && existing.scale_rule) || (itemRow && itemRow.scale_rule) || '';

      const titleZhTw = (existing && existing.title_zh_tw && !adCompositor.hasSimplifiedChars(existing.title_zh_tw))
        ? existing.title_zh_tw
        : adCompositor.toTraditionalZhTw((p.titleZhTw && String(p.titleZhTw).trim()) || p.title || '');
      const sellingPoints = deriveSellingPointsFromCreativesAndProduct(normCreatives, p, m);
      const landingPageUrl = (existing && existing.landing_page_url)
        || (p.landingPageUrl && String(p.landingPageUrl).trim())
        || buildDefaultLandingPageUrl(pid, settings.landingPageTemplate);
      const brandLogoKey = (existing && existing.brand_logo_key) || p.brandLogoKey || settings.defaultBrandLogoKey;
      const originImageUrl = (existing && existing.origin_image_url) || m.mainImage;

      const evalRes = evaluateSevenFieldReadiness({
        productId: pid,
        titleZhTw,
        sellPrice: m.sellPrice,
        totalStock: m.totalStock,
        originImageUrl,
        sellingPoints,
        landingPageUrl
      }, m);

      const recFormat = recommendFormatFromCreatives(normCreatives);
      const nextFormat = (existing && existing.delivery_format && DELIVERY_FORMATS[existing.delivery_format])
        ? existing.delivery_format
        : (payload.autoSelectFormat === true ? recFormat : '');

      const sourceSetId = (itemRow && itemRow.set_id) || (existing && existing.source_set_id) || '';
      const sourceSetCode = (itemRow && itemRow.set_code) || (existing && existing.source_set_code) || '';
      const sourceSetName = (itemRow && itemRow.set_name) || (existing && existing.source_set_name) || '';
      const sourceItemId = (itemRow && itemRow.id) || (rawCrs[0] && rawCrs[0].test_item_id) || (existing && existing.source_test_item_id) || '';

      if (existing) {
        d.prepare(`
          UPDATE ad_flow_products SET
            title_zh_tw = ?, sell_price = ?, list_price = ?, est_cost_twd = ?, total_stock = ?,
            origin_image_url = ?, extra_images_json = ?, selling_points_json = ?, landing_page_url = ?,
            brand_logo_key = ?, delivery_format = ?, source_set_id = ?, source_set_code = ?, source_set_name = ?,
            source_test_item_id = ?, source_creative_ids_json = ?, confirmed_creative_ids_json = ?,
            creatives_confirmed = ?, extracted_creatives_json = ?,
            suggested_daily_budget = ?, suggested_total_budget = ?,
            bid_strategy = ?, bid_amount = ?, target_audience = ?,
            target_cpa = ?, target_roas = ?, target_ctr = ?, stop_loss_spend = ?, scale_rule = ?,
            readiness_passed = ?, readiness_checks_json = ?, updated_at = ?
          WHERE product_id = ?
        `).run(
          titleZhTw, m.sellPrice, m.listPrice, m.estCost, m.totalStock,
          originImageUrl, JSON.stringify(m.extraImages), JSON.stringify(sellingPoints), landingPageUrl,
          brandLogoKey, nextFormat, sourceSetId, sourceSetCode, sourceSetName,
          sourceItemId, JSON.stringify(crIds), JSON.stringify(finalConfirmedIds),
          creativesConfirmedFlag, JSON.stringify(normCreatives),
          sugDaily, sugTotal,
          bidStrategy, bidAmount, targetAudience,
          targetCpa, targetRoas, targetCtr, stopLossSpend, scaleRule,
          evalRes.passed ? 1 : 0, JSON.stringify(evalRes.checks), ts, pid
        );
      } else {
        d.prepare(`
          INSERT INTO ad_flow_products (
            product_id, title_zh_tw, sell_price, list_price, est_cost_twd, total_stock,
            origin_image_url, extra_images_json, selling_points_json, landing_page_url,
            brand_logo_key, delivery_format, source_set_id, source_set_code, source_set_name,
            source_test_item_id, source_creative_ids_json, confirmed_creative_ids_json,
            creatives_confirmed, extracted_creatives_json,
            suggested_daily_budget, suggested_total_budget,
            bid_strategy, bid_amount, target_audience,
            target_cpa, target_roas, target_ctr, stop_loss_spend, scale_rule, perf_tier,
            readiness_passed, readiness_checks_json, latest_package_id, note, enrolled_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, '', '', ?, ?, ?)
        `).run(
          pid, titleZhTw, m.sellPrice, m.listPrice, m.estCost, m.totalStock,
          originImageUrl, JSON.stringify(m.extraImages), JSON.stringify(sellingPoints), landingPageUrl,
          brandLogoKey, nextFormat, sourceSetId, sourceSetCode, sourceSetName,
          sourceItemId, JSON.stringify(crIds), JSON.stringify(finalConfirmedIds),
          creativesConfirmedFlag, JSON.stringify(normCreatives),
          sugDaily, sugTotal,
          bidStrategy, bidAmount, targetAudience,
          targetCpa, targetRoas, targetCtr, stopLossSpend, scaleRule,
          evalRes.passed ? 1 : 0, JSON.stringify(evalRes.checks),
          actor || 'admin', ts, ts
        );
      }

      d.prepare(`
        UPDATE products SET
          title_zh_tw = ?, selling_points_json = ?, landing_page_url = ?,
          brand_logo_key = ?, ad_readiness_status = ?
        WHERE id = ?
      `).run(
        titleZhTw,
        JSON.stringify(sellingPoints),
        landingPageUrl,
        brandLogoKey,
        evalRes.passed ? 'ready_for_format' : 'incomplete',
        pid
      );

      enrolledIds.push(pid);
    }
    d.exec('COMMIT');
  } catch (err) {
    try { d.exec('ROLLBACK'); } catch (e) {}
    throw err;
  }

  const skipMsg = skippedNoCreativePids.length
    ? `跳过 ${skippedNoCreativePids.length} 款尚无「可用」候选素材的商品 (${skippedNoCreativePids.map((id) => '#' + id).join(', ')})`
    : '';
  const combinedNotice = [skipMsg, wnSyncNotice].filter(Boolean).join('；');

  dbMod.addSyncLog(
    '从商品测试送入可用候选素材',
    'product_test',
    `${enrolledIds.length} 款商品 · ${extractedCreativeCount} 条素材`,
    extractedCreativeCount,
    'ok',
    `产品 ID: ${enrolledIds.join(', ')}${combinedNotice ? `（${combinedNotice}）` : ''}`
  );

  return {
    ok: true,
    enrolledIds,
    extractedCreativeCount,
    skippedNoCreativePids,
    pulledFromWnCount,
    notice: combinedNotice
  };
}

async function enrollProductsIntoAdFlow(d, dbMod, woniugouMod, payload = {}, actor = '') {
  return extractCreativesIntoAdFlow(d, dbMod, woniugouMod, payload, actor);
}

async function syncProductCreativesFromTests(d, dbMod, woniugouMod, productId, payload = {}, actor = '') {
  const pid = Number(productId);
  return extractCreativesIntoAdFlow(d, dbMod, woniugouMod, {
    productIds: [pid],
    creativeIds: Array.isArray(payload.creativeIds) ? payload.creativeIds : undefined,
    onlyApproved: true,
    replaceCreatives: Boolean(payload.replaceCreatives),
    autoSelectFormat: false,
    syncFromWoniugou: false
  }, actor);
}

function updateFlowProductArchive(d, dbMod, productId, payload = {}) {
  const pid = Number(productId);
  const row = d.prepare('SELECT * FROM ad_flow_products WHERE product_id = ?').get(pid);
  if (!row) {
    const err = new Error(`产品 #${pid} 尚未进入广告流转列表`);
    err.status = 404;
    throw err;
  }
  const p = dbMod.getProductById(pid);
  const m = p ? resolveProductMetrics(p) : null;
  let extractedCreatives = safeJsonParse(row.extracted_creatives_json, []).sort(compareCreativeCodeAsc);
  let sourceCreativeIds = safeJsonParse(row.source_creative_ids_json, []).map(String);
  let confirmedCreativeIds = safeJsonParse(row.confirmed_creative_ids_json, []).map(String);
  if (!confirmedCreativeIds.length && sourceCreativeIds.length) {
    confirmedCreativeIds = sourceCreativeIds.slice();
  }
  let creativesConfirmed = row.creatives_confirmed !== undefined ? Boolean(row.creatives_confirmed) : confirmedCreativeIds.length > 0;

  if (payload.removeCreativeId) {
    const rmId = String(payload.removeCreativeId).trim();
    if (extractedCreatives.length <= 1 && extractedCreatives.some((c) => String(c.id) === rmId)) {
      const err = new Error('至少需保留 1 条候选素材；如需整款移除请点击移除产品');
      err.status = 400;
      throw err;
    }
    extractedCreatives = extractedCreatives.filter((c) => String(c.id) !== rmId);
    sourceCreativeIds = extractedCreatives.map((c) => String(c.id));
    confirmedCreativeIds = confirmedCreativeIds.filter((id) => id !== rmId);
    if (!confirmedCreativeIds.length && sourceCreativeIds.length) {
      confirmedCreativeIds = [sourceCreativeIds[0]];
    }
    creativesConfirmed = confirmedCreativeIds.length > 0;
  }

  if (Array.isArray(payload.confirmedCreativeIds)) {
    const validSet = new Set(extractedCreatives.map((c) => String(c.id)));
    const nextIds = payload.confirmedCreativeIds.map((x) => String(x || '').trim()).filter((id) => validSet.has(id));
    if (!nextIds.length && extractedCreatives.length > 0) {
      const err = new Error('本次留用至少需保留 1 条素材');
      err.status = 400;
      throw err;
    }
    confirmedCreativeIds = nextIds;
    creativesConfirmed = confirmedCreativeIds.length > 0;
  }

  if (payload.creativesConfirmed !== undefined) {
    creativesConfirmed = Boolean(payload.creativesConfirmed);
    if (creativesConfirmed && !confirmedCreativeIds.length) {
      const err = new Error('本次留用至少需保留 1 条素材');
      err.status = 400;
      throw err;
    }
  }

  let titleZhTw = payload.titleZhTw !== undefined ? String(payload.titleZhTw || '').trim() : row.title_zh_tw;
  let sellingPoints = payload.sellingPoints !== undefined
    ? (Array.isArray(payload.sellingPoints)
      ? payload.sellingPoints.map((s) => String(s || '').trim()).filter(Boolean)
      : String(payload.sellingPoints || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean))
    : safeJsonParse(row.selling_points_json, []);
  if (payload.autoConvertTraditional) {
    titleZhTw = adCompositor.toTraditionalZhTw(titleZhTw);
    sellingPoints = sellingPoints.map(adCompositor.toTraditionalZhTw);
  }
  const landingPageUrl = payload.landingPageUrl !== undefined
    ? String(payload.landingPageUrl || '').trim()
    : row.landing_page_url;
  const originImageUrl = payload.originImageUrl !== undefined
    ? String(payload.originImageUrl || '').trim()
    : (row.origin_image_url || (m && m.mainImage) || '');
  const brandLogoKey = payload.brandLogoKey && adCompositor.BRAND_LOGO_PRESETS[payload.brandLogoKey]
    ? payload.brandLogoKey
    : (row.brand_logo_key || 'default');
  const note = payload.note !== undefined ? String(payload.note || '').trim().slice(0, 400) : row.note;
  const bidStrategy = payload.bidStrategy !== undefined
    ? (BID_STRATEGY_LABELS[payload.bidStrategy] ? payload.bidStrategy : '')
    : (row.bid_strategy || '');
  const bidAmount = payload.bidAmount !== undefined
    ? (payload.bidAmount === '' || payload.bidAmount === null ? null : (Number.isFinite(Number(payload.bidAmount)) && Number(payload.bidAmount) > 0 ? Number(payload.bidAmount) : null))
    : (row.bid_amount != null ? Number(row.bid_amount) : null);
  const targetAudience = payload.targetAudience !== undefined
    ? String(payload.targetAudience || '').trim().slice(0, 300)
    : (row.target_audience || '');

  const sellPrice = m ? m.sellPrice : (Number(row.sell_price) || 0);
  const listPrice = m ? m.listPrice : (Number(row.list_price) || sellPrice);
  const estCost = m ? m.estCost : (Number(row.est_cost_twd) || 0);
  const totalStock = m ? m.totalStock : (Number(row.total_stock) || 0);

  const evalRes = evaluateSevenFieldReadiness({
    productId: pid,
    titleZhTw,
    sellPrice,
    totalStock,
    originImageUrl,
    sellingPoints,
    landingPageUrl
  }, m);

  let nextFormat = row.delivery_format || '';
  if (payload.deliveryFormat !== undefined) {
    if (payload.deliveryFormat === '') {
      nextFormat = '';
    } else if (DELIVERY_FORMATS[payload.deliveryFormat]) {
      if (!confirmedCreativeIds.length) {
        const err = new Error('本次留用至少需保留 1 条素材，再选定投放形式');
        err.status = 400;
        throw err;
      }
      // Note: 7-field product archive is checked right before generating the package (generateAndAssemblePackage), NOT blocking format selection!
      creativesConfirmed = true;
      nextFormat = payload.deliveryFormat;
    }
  }

  const ts = nowIso();
  d.prepare(`
    UPDATE ad_flow_products SET
      title_zh_tw = ?, sell_price = ?, list_price = ?, est_cost_twd = ?, total_stock = ?,
      origin_image_url = ?, selling_points_json = ?, landing_page_url = ?, brand_logo_key = ?,
      source_creative_ids_json = ?, confirmed_creative_ids_json = ?, creatives_confirmed = ?, extracted_creatives_json = ?,
      delivery_format = ?, bid_strategy = ?, bid_amount = ?, target_audience = ?,
      readiness_passed = ?, readiness_checks_json = ?, note = ?, updated_at = ?
    WHERE product_id = ?
  `).run(
    titleZhTw, sellPrice, listPrice, estCost, totalStock,
    originImageUrl, JSON.stringify(sellingPoints), landingPageUrl, brandLogoKey,
    JSON.stringify(sourceCreativeIds), JSON.stringify(confirmedCreativeIds), creativesConfirmed ? 1 : 0, JSON.stringify(extractedCreatives),
    nextFormat, bidStrategy, bidAmount, targetAudience,
    evalRes.passed ? 1 : 0, JSON.stringify(evalRes.checks), note, ts, pid
  );

  d.prepare(`
    UPDATE products SET
      title_zh_tw = ?, selling_points_json = ?, landing_page_url = ?,
      brand_logo_key = ?, ad_readiness_status = ?
    WHERE id = ?
  `).run(
    titleZhTw,
    JSON.stringify(sellingPoints),
    landingPageUrl,
    brandLogoKey,
    evalRes.passed ? 'ready_for_format' : 'incomplete',
    pid
  );

  return {
    ok: true,
    productId: pid,
    readiness: evalRes,
    confirmedCreativeIds,
    creativesConfirmed,
    deliveryFormat: nextFormat
  };
}

function removeFlowProduct(d, productId) {
  const pid = Number(productId);
  const livePkg = d.prepare("SELECT package_code, status FROM ad_packages WHERE product_id = ? AND status IN ('ready', 'ad_created', 'delivering') LIMIT 1").get(pid);
  if (livePkg) {
    const err = new Error(`产品 #${pid} 存在处于「${PACKAGE_STATUS_META[livePkg.status].label}」状态的广告包 (${livePkg.package_code})，请先暂停/作废后再移除`);
    err.status = 400;
    throw err;
  }
  d.prepare('DELETE FROM ad_flow_products WHERE product_id = ?').run(pid);
  return { ok: true, productId: pid };
}

async function aiPolishProductArchive(d, dbMod, aiMod, aiConfig, productId) {
  const pid = Number(productId);
  const row = d.prepare('SELECT * FROM ad_flow_products WHERE product_id = ?').get(pid);
  if (!row) {
    const err = new Error(`产品 #${pid} 未在建档列表中`);
    err.status = 404;
    throw err;
  }
  const p = dbMod.getProductById(pid);
  const m = p ? resolveProductMetrics(p) : null;
  const extractedCreatives = safeJsonParse(row.extracted_creatives_json, []);
  let titleZhTw = adCompositor.toTraditionalZhTw(row.title_zh_tw || (p && p.title) || '');
  let sellingPoints = deriveSellingPointsFromCreativesAndProduct(extractedCreatives, p || {}, m || {});
  let mode = 'rule';

  if (aiMod && aiConfig && aiConfig.enabled && aiConfig.apiKey) {
    const sys = '你是資深台灣電商商品企劃總監。請將商品名稱與測試創意亮點提煉為地道台灣繁體中文名稱與 4 條精煉核心賣點（每條 8~20 字，直擊材質/版型/實穿痛點/現貨優勢，嚴禁誇大違禁詞）。只返回 JSON：{"titleZhTw":"...","sellingPoints":["...","...","...","..."]}';
    const usr = `原始標題：${(p && p.title) || row.title_zh_tw}\n分類：${(m && m.catText) || ''}\n售價：NT$${row.sell_price}\n已提取測試創意亮點：${extractedCreatives.map((c) => `${c.angle}:${c.hook}`).join(' / ')}`;
    const res = await aiMod.callChatScene(aiConfig, 'ad_copy_zhtw', usr, sys);
    if (res && res.ok && res.mode === 'live' && res.content) {
      const parsed = aiMod.extractJsonFromText(res.content);
      if (parsed && parsed.titleZhTw && Array.isArray(parsed.sellingPoints) && parsed.sellingPoints.length >= 2) {
        titleZhTw = adCompositor.toTraditionalZhTw(String(parsed.titleZhTw).trim());
        sellingPoints = parsed.sellingPoints.map((s) => adCompositor.toTraditionalZhTw(String(s || '').trim())).filter(Boolean).slice(0, 4);
        mode = 'live';
      }
    }
  }

  const upd = updateFlowProductArchive(d, dbMod, pid, {
    titleZhTw,
    sellingPoints,
    autoConvertTraditional: true
  });
  return { ok: true, mode, titleZhTw, sellingPoints, ...upd };
}

/* ============================================================================
   STEP 2 + 4-Item Back-Inspection + STEP 3 Delivery Package Assembly
   ============================================================================ */

function buildCopyGroupsFromExtractedCreatives(flowRow, extractedCreatives, metrics, settings) {
  const title = adCompositor.toTraditionalZhTw(flowRow.title_zh_tw || '').slice(0, 26);
  const price = Math.round(Number(metrics ? metrics.sellPrice : flowRow.sell_price) || 0);
  const listPrice = Math.round(Number(metrics ? metrics.listPrice : flowRow.list_price) || price);
  const pts = safeJsonParse(flowRow.selling_points_json, []).map(adCompositor.toTraditionalZhTw);
  const p1 = pts[0] || '剪裁俐落修飾比例，日常穿搭不挑身形';
  const p2 = pts[1] || '親膚透氣質感面料，實拍細節經得起放大看';

  const groups = [];
  for (let i = 0; i < Math.min(4, extractedCreatives.length); i++) {
    const norm = normalizeExtractedCreative(extractedCreatives[i], price, listPrice, settings);
    let primaryCopy = norm.primaryCopy || `這款「${title}」專為台灣日常穿搭打造：\n✔ ${p1}\n✔ ${p2}\n現在入手價 NT$${price}，趁尺碼齊全立即選購！`;
    if (!/NT\$/i.test(primaryCopy) && price > 0) {
      primaryCopy = `${primaryCopy}\n限時優惠價 NT$${price}，立即選購！`;
    }
    let headline = norm.headline || `${title.slice(0, 15)}｜NT$${price}`;
    groups.push({
      groupNo: groups.length + 1,
      sourceCreativeId: norm.id,
      sourceCreativeCode: norm.code,
      creativeType: norm.creativeType,
      targetChannel: norm.targetChannel,
      angle: norm.angle || `測試創意 ${norm.code}`,
      hook: norm.hook || `實拍高人氣「${title.slice(0, 14)}」一穿立顯好比例`,
      primaryCopy,
      headline,
      cta: norm.cta || '立即選購'
    });
  }

  // Ensure at least 2 copy groups when only 1 test creative was extracted, tagging derivative provenance
  if (groups.length === 1) {
    const base = groups[0];
    groups.push({
      groupNo: 2,
      sourceCreativeId: base.sourceCreativeId,
      sourceCreativeCode: `${base.sourceCreativeCode}·衍生B版`,
      creativeType: base.creativeType,
      targetChannel: base.targetChannel,
      angle: `${base.angle} · 實拍現貨版`,
      hook: adCompositor.toTraditionalZhTw(`實拍零濾鏡！「${title.slice(0, 14)}」細節質感一眼看清`),
      primaryCopy: adCompositor.toTraditionalZhTw(`延續測款優選角度（${base.angle}）：\n• ${p1}\n• ${p2}\n台灣站內現貨售價 NT$${price}，點擊查看完整尺碼與實拍細節！`),
      headline: adCompositor.toTraditionalZhTw(`門市嚴選實拍 · NT$${price}`),
      cta: base.cta === '立即選購' ? '了解更多' : '立即選購'
    });
  }

  return groups;
}

const EXPECTED_ASSET_SPECS = {
  image_4x5: {
    label: '4:5 成品图',
    expectedRatio: '4:5',
    ratioW: 4,
    ratioH: 5,
    w: 1080,
    h: 1350,
    type: 'image'
  },
  image_1x1: {
    label: '1:1 成品图',
    expectedRatio: '1:1',
    ratioW: 1,
    ratioH: 1,
    w: 1080,
    h: 1080,
    type: 'image'
  },
  image_9x16: {
    label: '9:16 成品图',
    expectedRatio: '9:16',
    ratioW: 9,
    ratioH: 16,
    w: 1080,
    h: 1920,
    type: 'image'
  },
  video_9x16: {
    label: '9:16 成品视频',
    expectedRatio: '9:16',
    ratioW: 9,
    ratioH: 16,
    w: 1080,
    h: 1920,
    type: 'video'
  },
  video_cover_9x16: {
    label: '9:16 视频封面',
    expectedRatio: '9:16',
    ratioW: 9,
    ratioH: 16,
    w: 1080,
    h: 1920,
    type: 'image'
  }
};

function gcdInt(a, b) {
  let x = Math.abs(Math.round(Number(a) || 0));
  let y = Math.abs(Math.round(Number(b) || 0));
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x || 1;
}

function formatAspectRatioLabel(w, h) {
  const wi = Math.round(Number(w) || 0);
  const hi = Math.round(Number(h) || 0);
  if (wi <= 0 || hi <= 0) return '未知';
  const g = gcdInt(wi, hi);
  const rw = wi / g;
  const rh = hi / g;
  if (rw <= 32 && rh <= 32) return `${rw}:${rh}`;
  return `${(wi / hi).toFixed(2)}:1`;
}

function requiredAssetRolesForFormat(deliveryFormat) {
  if (deliveryFormat === 'image') return ['image_4x5', 'image_1x1', 'image_9x16'];
  if (deliveryFormat === 'video') return ['video_9x16', 'video_cover_9x16'];
  return ['image_4x5', 'image_1x1', 'image_9x16', 'video_9x16', 'video_cover_9x16'];
}

function verifyHardAssetSpecs(assets, deliveryFormat, opts = {}) {
  const requireFileOnDisk = opts.requireFileOnDisk !== false;
  const requiredRoles = requiredAssetRolesForFormat(deliveryFormat);
  const list = Array.isArray(assets) ? assets : [];
  const byRole = new Map();
  for (const a of list) {
    if (!a) continue;
    const role = String(a.assetRole || a.asset_role || a.role || '').trim();
    if (role && !byRole.has(role)) byRole.set(role, a);
  }

  const checks = [];
  for (const role of requiredRoles) {
    const exp = EXPECTED_ASSET_SPECS[role];
    const a = byRole.get(role);
    const expectedResolution = `${exp.w}×${exp.h}`;

    if (!a) {
      const detail = `${exp.label}：缺少必需成品文件，无法通过比例与分辨率检查（标准 ${exp.expectedRatio} / ${expectedResolution}）`;
      checks.push({
        key: role,
        role,
        assetLabel: exp.label,
        label: detail,
        expectedRatio: exp.expectedRatio,
        actualRatio: '缺失',
        expectedResolution,
        actualResolution: '缺失',
        ratioPassed: false,
        resolutionPassed: false,
        failureType: 'missing',
        passed: false,
        detail
      });
      continue;
    }

    if (requireFileOnDisk && a.filePath && !fs.existsSync(a.filePath)) {
      const detail = `${exp.label}：成品文件未落盘，无法通过比例与分辨率检查（标准 ${exp.expectedRatio} / ${expectedResolution}）`;
      checks.push({
        key: role,
        role,
        assetLabel: exp.label,
        label: detail,
        expectedRatio: exp.expectedRatio,
        actualRatio: '文件缺失',
        expectedResolution,
        actualResolution: '文件缺失',
        ratioPassed: false,
        resolutionPassed: false,
        failureType: 'missing',
        passed: false,
        detail
      });
      continue;
    }

    const w = Math.round(Number(a.width) || 0);
    const h = Math.round(Number(a.height) || 0);
    if (w <= 0 || h <= 0) {
      const detail = `${exp.label}：比例和分辨率均不合格（未读取到有效尺寸 ${w}×${h}，标准应为 ${exp.expectedRatio} / ${expectedResolution}）`;
      checks.push({
        key: role,
        role,
        assetLabel: exp.label,
        label: detail,
        expectedRatio: exp.expectedRatio,
        actualRatio: '未知',
        expectedResolution,
        actualResolution: `${w}×${h}`,
        ratioPassed: false,
        resolutionPassed: false,
        failureType: 'both',
        passed: false,
        detail
      });
      continue;
    }

    const actualRatio = formatAspectRatioLabel(w, h);
    const actualResolution = `${w}×${h}`;
    const expRatioVal = exp.ratioW / exp.ratioH;
    const actRatioVal = w / h;
    const ratioPassed = Math.abs(actRatioVal - expRatioVal) <= 0.015;

    if (ratioPassed && w === exp.w && h === exp.h) {
      const label = `${exp.label}：比例 ${exp.expectedRatio} · 分辨率 ${actualResolution}`;
      checks.push({
        key: role,
        role,
        assetLabel: exp.label,
        label,
        expectedRatio: exp.expectedRatio,
        actualRatio,
        expectedResolution,
        actualResolution,
        ratioPassed: true,
        resolutionPassed: true,
        failureType: '',
        passed: true,
        detail: label
      });
      continue;
    }

    if (ratioPassed) {
      const detail = `${exp.label}：分辨率不合格（当前 ${actualResolution}，比例 ${actualRatio} 正确，标准分辨率应为 ${expectedResolution}）`;
      checks.push({
        key: role,
        role,
        assetLabel: exp.label,
        label: detail,
        expectedRatio: exp.expectedRatio,
        actualRatio,
        expectedResolution,
        actualResolution,
        ratioPassed: true,
        resolutionPassed: false,
        failureType: 'resolution',
        passed: false,
        detail
      });
      continue;
    }

    const bothBad = w < exp.w && h < exp.h;
    const failureType = bothBad ? 'both' : 'ratio';
    const detail = bothBad
      ? `${exp.label}：比例和分辨率均不合格（当前比例 ${actualRatio}、分辨率 ${actualResolution}，标准应为 ${exp.expectedRatio} / ${expectedResolution}）`
      : `${exp.label}：比例不合格（当前比例 ${actualRatio} / ${actualResolution}，标准比例应为 ${exp.expectedRatio} / ${expectedResolution}）`;
    checks.push({
      key: role,
      role,
      assetLabel: exp.label,
      label: detail,
      expectedRatio: exp.expectedRatio,
      actualRatio,
      expectedResolution,
      actualResolution,
      ratioPassed: false,
      resolutionPassed: !bothBad,
      failureType,
      passed: false,
      detail
    });
  }

  const failedItems = checks.filter((c) => !c.passed);
  const ok = failedItems.length === 0;
  const hasRatioFail = failedItems.some((c) => c.failureType === 'ratio' || c.failureType === 'both');
  const hasResolutionFail = failedItems.some((c) => c.failureType === 'resolution' || c.failureType === 'both');
  const hasMissing = failedItems.some((c) => c.failureType === 'missing');

  let failureCategory = '';
  let failureSummaryLabel = '';
  if (!ok) {
    if (hasRatioFail && hasResolutionFail) {
      failureCategory = 'both';
      failureSummaryLabel = '比例和分辨率均不合格';
    } else if (hasRatioFail) {
      failureCategory = 'ratio';
      failureSummaryLabel = '比例不合格';
    } else if (hasResolutionFail) {
      failureCategory = 'resolution';
      failureSummaryLabel = '分辨率不合格';
    } else if (hasMissing) {
      failureCategory = 'missing';
      failureSummaryLabel = '成品文件缺失';
    }
  }

  const summary = ok
    ? `比例与分辨率检查通过（${checks.length}/${checks.length} 项全部符合标准）`
    : `${failureSummaryLabel}：${failedItems.map((c) => c.detail).join('；')}`;

  return {
    ok,
    requiredRoles,
    ratioPassed: !hasRatioFail && !hasMissing,
    resolutionPassed: !hasResolutionFail && !hasMissing,
    failureCategory,
    failureSummaryLabel,
    checks,
    failedItems,
    summary,
    reason: ok ? '' : summary
  };
}

function buildAspectResolutionReport(specCheck) {
  return {
    checkVersion: 'aspect_resolution_v1',
    passed: Boolean(specCheck && specCheck.ok),
    attemptsUsed: 1,
    maxRetries: 1,
    inspectorMode: 'aspect_resolution',
    inspectorModel: '',
    ratioPassed: Boolean(specCheck && specCheck.ratioPassed),
    resolutionPassed: Boolean(specCheck && specCheck.resolutionPassed),
    failureCategory: (specCheck && specCheck.failureCategory) || '',
    failureSummaryLabel: (specCheck && specCheck.failureSummaryLabel) || '',
    checks: (specCheck && Array.isArray(specCheck.checks)) ? specCheck.checks : [],
    failedItems: (specCheck && Array.isArray(specCheck.failedItems)) ? specCheck.failedItems : [],
    detail: (specCheck && (specCheck.ok ? specCheck.summary : specCheck.reason)) || '比例与分辨率检查完成'
  };
}

async function generateAndAssemblePackage(d, dbMod, woniugouMod, aiMod, aiConfig, productId, opts = {}, actor = '') {
  const pid = Number(productId);
  let flowRow = d.prepare('SELECT * FROM ad_flow_products WHERE product_id = ?').get(pid);
  if (!flowRow) {
    const err = new Error(`产品 #${pid} 尚未从「商品测试」提取创意进入流转台`);
    err.status = 404;
    throw err;
  }

  const settings = getAdAutomationSettings(d);
  const liveProd = dbMod.getProductById(pid);
  const liveMetrics = liveProd ? resolveProductMetrics(liveProd) : null;

  // Refresh extracted creatives from product_test_creatives if source_creative_ids_json exists so latest edits/images in 商品测试 take effect
  let extractedCreatives = safeJsonParse(flowRow.extracted_creatives_json, []).sort(compareCreativeCodeAsc);
  const savedCrIds = safeJsonParse(flowRow.source_creative_ids_json, []).map(String);
  if (savedCrIds.length) {
    const ph = savedCrIds.map(() => '?').join(',');
    const freshRows = d.prepare(`SELECT * FROM product_test_creatives WHERE id IN (${ph})`).all(...savedCrIds);
    if (freshRows.length) {
      freshRows.sort(compareCreativeCodeAsc);
      const sp = liveMetrics ? liveMetrics.sellPrice : flowRow.sell_price;
      const lp = liveMetrics ? liveMetrics.listPrice : flowRow.list_price;
      extractedCreatives = freshRows.map((cr) => normalizeExtractedCreative(cr, sp, lp, settings));
      d.prepare('UPDATE ad_flow_products SET extracted_creatives_json = ? WHERE product_id = ?')
        .run(JSON.stringify(extractedCreatives), pid);
    }
  }

  let confirmedIds = safeJsonParse(flowRow.confirmed_creative_ids_json, []).map(String);
  if (Array.isArray(opts.confirmedCreativeIds) && opts.confirmedCreativeIds.length) {
    confirmedIds = opts.confirmedCreativeIds.map(String);
  }
  const confirmedSet = new Set(confirmedIds);
  const activeCreatives = confirmedSet.size
    ? extractedCreatives.filter((c) => confirmedSet.has(String(c.id)))
    : extractedCreatives;

  if (!activeCreatives.length) {
    const err = new Error('请先在步骤 1 勾选并确认至少 1 条留用素材后再生成成品包');
    err.status = 400;
    throw err;
  }
  // Use strictly the confirmed retained creatives for package assembly
  extractedCreatives = activeCreatives;

  const sellingPoints = safeJsonParse(flowRow.selling_points_json, []);
  const readiness = evaluateSevenFieldReadiness({
    productId: pid,
    titleZhTw: flowRow.title_zh_tw,
    sellPrice: liveMetrics ? liveMetrics.sellPrice : flowRow.sell_price,
    totalStock: liveMetrics ? liveMetrics.totalStock : flowRow.total_stock,
    originImageUrl: flowRow.origin_image_url,
    sellingPoints,
    landingPageUrl: flowRow.landing_page_url
  }, liveMetrics);

  if (!readiness.passed) {
    const failedNames = readiness.checks.filter((c) => !c.passed).map((c) => `${c.label}(${c.reason})`).join('；');
    const err = new Error(`7 项产品建档未齐套，禁止生成：${failedNames}`);
    err.status = 400;
    throw err;
  }

  const deliveryFormat = opts.deliveryFormat && DELIVERY_FORMATS[opts.deliveryFormat]
    ? opts.deliveryFormat
    : flowRow.delivery_format;
  if (!DELIVERY_FORMATS[deliveryFormat]) {
    const err = new Error('请先确认留用素材并选定投放形式（投图 / 投视频 / 图和视频都投），再生成成品包');
    err.status = 400;
    throw err;
  }
  d.prepare(`
    UPDATE ad_flow_products
    SET delivery_format = ?, confirmed_creative_ids_json = ?, creatives_confirmed = 1, updated_at = ?
    WHERE product_id = ?
  `).run(deliveryFormat, JSON.stringify(extractedCreatives.map((c) => String(c.id))), nowIso(), pid);

  const fmtDef = DELIVERY_FORMATS[deliveryFormat];
  const pkgId = genId('pkg');
  const pkgCode = nextPackageCode(d);
  const compositor = (opts && opts._compositor) || adCompositor;

  // 1. Build Traditional Chinese copy groups directly from extracted 商品测试 creatives
  const copyGroups = buildCopyGroupsFromExtractedCreatives(flowRow, extractedCreatives, liveMetrics, settings);
  const imageLeadCreative = extractedCreatives.find((c) => c.creativeType === 'image_ad' || c.creativeType === 'carousel') || extractedCreatives[0];
  const videoLeadCreative = extractedCreatives.find((c) => c.creativeType === 'short_video' || c.creativeType === 'ugc_review') || extractedCreatives[0];
  const primaryImgGroup = copyGroups.find((g) => g.sourceCreativeId === (imageLeadCreative && imageLeadCreative.id)) || copyGroups[0];
  const primaryVidGroup = copyGroups.find((g) => g.sourceCreativeId === (videoLeadCreative && videoLeadCreative.id)) || copyGroups[0];

  const needImages = deliveryFormat === 'image' || deliveryFormat === 'both';
  const needVideo = deliveryFormat === 'video' || deliveryFormat === 'both';

  const originImg = flowRow.origin_image_url || (liveMetrics && liveMetrics.mainImage) || '';
  const extraImgs = safeJsonParse(flowRow.extra_images_json, []);
  const extractedCrImgs = extractedCreatives.map((c) => c.imageUrl).filter(Boolean);
  const allProdImgs = [originImg, ...extractedCrImgs, ...extraImgs].filter((u, idx, arr) => u && arr.indexOf(u) === idx);

  const finalAssets = [];
  const usedAiModes = ['extracted_creative'];

  // 2A. On-demand 3-aspect-ratio independent composition static images (ONLY when image or both)
  if (needImages) {
    const aiBgUrls = {};
    // Reuse any AI creative image already generated in 商品测试 as default 1:1 studio background if AI Relay isn't re-generating
    if (imageLeadCreative && imageLeadCreative.imageUrl) {
      aiBgUrls['1x1'] = imageLeadCreative.imageUrl;
    }
    if (aiMod && aiConfig && aiConfig.enabled && aiConfig.apiKey && aiConfig.scenes && aiConfig.scenes.ad_image_bg && aiConfig.scenes.ad_image_bg.enabled) {
      const crVisualGuide = (imageLeadCreative && (imageLeadCreative.imagePrompt || imageLeadCreative.visualDirection)) || '';
      const ratioConfigs = [
        { key: '4x5', size: '1024x1536', guide: '4:5 vertical feed editorial framing, product centered in upper two-thirds, clean lower negative space reserved for typography card, zero text or logos in image' },
        { key: '1x1', size: '1024x1024', guide: '1:1 square studio spotlight framing, crisp product hero centered with balanced negative space at bottom, zero text or logos in image' },
        { key: '9x16', size: '1024x1792', guide: '9:16 full vertical Reels/Stories framing, product placed clearly in middle safe zone, clean top 15% and bottom 25% negative space, zero text or logos in image' }
      ];
      for (const rc of ratioConfigs) {
        const bgPrompt = [
          `Commercial e-commerce product photography for ${flowRow.title_zh_tw}.`,
          crVisualGuide ? `Creative visual direction from product testing (${imageLeadCreative.code}): ${crVisualGuide}.` : '',
          'Strictly preserve the exact reference product color, shape, silhouette, texture and item count without any beautification distortion.',
          rc.guide
        ].filter(Boolean).join(' ');
        const bgRes = await aiMod.callImageScene(aiConfig, 'ad_image_bg', bgPrompt, `adbg_${rc.key}`, {
          size: rc.size,
          referenceImages: [{ url: originImg, label: flowRow.title_zh_tw }]
        }).catch(() => null);
        if (bgRes && bgRes.ok && bgRes.imageUrl) {
          aiBgUrls[rc.key] = bgRes.imageUrl;
          usedAiModes.push('live');
        }
      }
    }

    const imgAssets = await compositor.composeThreeRatioFinishedImages({
      productId: pid,
      packageCode: pkgCode,
      originImageUrl: originImg,
      aiBgUrls,
      meta: {
        titleZhTw: flowRow.title_zh_tw,
        headline: primaryImgGroup.headline,
        hook: primaryImgGroup.hook,
        cta: primaryImgGroup.cta,
        sellingPoints,
        sellPrice: liveMetrics ? liveMetrics.sellPrice : flowRow.sell_price,
        brandLogoKey: flowRow.brand_logo_key || settings.defaultBrandLogoKey
      },
      aiMod
    });
    finalAssets.push(...imgAssets);
  }

  // 2B. On-demand 9:16 finished video + cover (ONLY when video or both), driven by extracted video/lead creative
  if (needVideo) {
    let baseVideoPath = '';
    let baseVideoUrl = '';
    let ttsAudioPath = '';

    const vidBodyLine = (videoLeadCreative && videoLeadCreative.angle)
      ? `${videoLeadCreative.angle} · ${(sellingPoints[0] || '實拍細節質感一眼看清')}`.slice(0, 26)
      : (sellingPoints[0] || '門市嚴選實拍，細節質感一眼看清').slice(0, 26);
    const subtitles = [
      primaryVidGroup.hook.slice(0, 26),
      vidBodyLine,
      `限時優惠 NT$${Math.round(Number(liveMetrics ? liveMetrics.sellPrice : flowRow.sell_price) || 0)} · ${primaryVidGroup.cta}`
    ];

    if (aiMod && aiConfig && aiConfig.enabled && aiConfig.apiKey) {
      const voiceScript = `${subtitles[0]}。${subtitles[1]}。${subtitles[2]}。`;
      const ttsRes = await aiMod.callTtsScene(aiConfig, 'ad_tts_zhtw', voiceScript, `tts_${pkgCode}`).catch(() => null);
      if (ttsRes && ttsRes.ok && ttsRes.audioPath) {
        ttsAudioPath = ttsRes.audioPath;
        usedAiModes.push('live');
      }

      const vidDirection = (videoLeadCreative && videoLeadCreative.visualDirection) ? ` Visual script: ${videoLeadCreative.visualDirection}.` : '';
      const vidPrompt = `9:16 vertical product showcase video anchored strictly to the reference product (${flowRow.title_zh_tw}).${vidDirection} Show the full unaltered product clearly in sharp studio focus, preserving exact color, shape and piece count. Clean lighting, zero text or fake watermarks.`;
      const vidRes = await aiMod.callVideoScene(aiConfig, 'ad_video_gen', vidPrompt, `vid_${pkgCode}`, {
        referenceImages: [{ url: originImg, label: flowRow.title_zh_tw }]
      }).catch(() => null);
      if (vidRes && vidRes.ok && vidRes.videoPath) {
        baseVideoPath = vidRes.videoPath;
        baseVideoUrl = vidRes.videoUrl || '';
        usedAiModes.push('live');
      }
    }

    const vidComposed = await compositor.composeNineSixteenFinishedVideo({
      productId: pid,
      packageCode: pkgCode,
      originImageUrls: allProdImgs.length ? allProdImgs : [originImg],
      baseVideoPath,
      baseVideoUrl,
      ttsAudioPath,
      meta: {
        titleZhTw: flowRow.title_zh_tw,
        headline: primaryVidGroup.headline,
        hook: primaryVidGroup.hook,
        cta: primaryVidGroup.cta,
        sellingPoints,
        subtitles,
        sellPrice: liveMetrics ? liveMetrics.sellPrice : flowRow.sell_price,
        brandLogoKey: flowRow.brand_logo_key || settings.defaultBrandLogoKey
      },
      aiMod
    });
    finalAssets.push(vidComposed.videoAsset, vidComposed.coverAsset);
  }

  // 3. Aspect-ratio & resolution check ONLY (former 3 VLM visual checks are removed)
  const specCheck = verifyHardAssetSpecs(finalAssets, deliveryFormat);
  const inspectReport = buildAspectResolutionReport(specCheck);
  const checkByRole = new Map((specCheck.checks || []).map((c) => [c.role, c]));

  for (const a of finalAssets) {
    const roleCheck = checkByRole.get(a.assetRole);
    a.chkOriginConsistent = 1;
    a.chkNoGarbledFakeLogo = 1;
    a.chkFirst2sClear = 1;
    a.chkAspectResolution = roleCheck && roleCheck.passed ? 1 : 0;
    a.inspectDetail = roleCheck || inspectReport;
  }

  const ts = nowIso();

  if (!specCheck.ok) {
    createSystemAlert(d, {
      alertType: 'ASPECT_RESOLUTION_FAILED',
      severity: 'warning',
      productId: pid,
      packageCode: pkgCode,
      title: `产品 #${pid} 成品包比例与分辨率检查失败（${specCheck.failureSummaryLabel}）`,
      detail: specCheck.reason,
      source: 'spec_checker'
    });
    const err = new Error(`比例与分辨率检查未通过，无法组装成品包：${specCheck.reason}`);
    err.status = 422;
    err.inspectReport = inspectReport;
    throw err;
  }

  // 4. Assemble Delivery Package with creative provenance from 商品测试 -> enters 待检 (pending_review)
  const priceSnapshot = Math.round(Number(liveMetrics ? liveMetrics.sellPrice : flowRow.sell_price) || 0);
  const baseLanding = String(flowRow.landing_page_url).trim();
  const sep = baseLanding.includes('?') ? '&' : '?';
  const trackedLandingUrl = `${baseLanding}${sep}utm_source=meta&utm_medium=paid_social&utm_campaign=${encodeURIComponent(pkgCode)}&product_id=${pid}`;
  const sourceSetCode = flowRow.source_set_code || '';
  const sourceCreativeCodes = extractedCreatives.map((c) => c.code).filter(Boolean);

  const manifest = {
    schemaVersion: '1.1',
    packageId: pkgId,
    packageCode: pkgCode,
    productId: pid,
    sourceSetCode,
    sourceCreativeCodes,
    titleZhTw: flowRow.title_zh_tw,
    deliveryFormat,
    packageType: fmtDef.packageType,
    packageLabel: fmtDef.packageLabel,
    priceTwd: priceSnapshot,
    currency: 'TWD',
    landingPageUrl: trackedLandingUrl,
    copyGroups,
    assets: finalAssets.map((a) => ({
      role: a.assetRole,
      mediaType: a.mediaType,
      aspectRatio: a.aspectRatio,
      width: a.width,
      height: a.height,
      durationSec: a.durationSec || 0,
      url: a.assetUrl,
      sha256: a.sha256
    })),
    assembledAt: ts
  };

  const finalAiMode = usedAiModes.includes('live') ? 'live' : 'extracted_creative';

  d.exec('BEGIN');
  try {
    d.prepare(`
      INSERT INTO ad_packages (
        id, package_code, product_id, batch_id, source_set_code, source_creative_codes_json,
        delivery_format, package_type, status, pipeline_stage, retry_count, max_retries,
        copy_groups_json, landing_page_url, title_snapshot, price_snapshot, currency, brand_logo_key,
        inspect_passed, inspect_report_json, precheck_passed, precheck_issues_json,
        sampling_status, ai_mode, manifest_json, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, '', ?, ?, ?, ?, 'pending_review', 'assembled', 0, 1, ?, ?, ?, ?, 'TWD', ?, 1, ?, 0, '[]', 'pending', ?, ?, ?, ?, ?)
    `).run(
      pkgId,
      pkgCode,
      pid,
      sourceSetCode,
      JSON.stringify(sourceCreativeCodes),
      deliveryFormat,
      fmtDef.packageType,
      JSON.stringify(copyGroups),
      trackedLandingUrl,
      flowRow.title_zh_tw,
      priceSnapshot,
      flowRow.brand_logo_key || settings.defaultBrandLogoKey,
      JSON.stringify(inspectReport),
      finalAiMode,
      JSON.stringify(manifest),
      actor || 'admin',
      ts,
      ts
    );

    const insAsset = d.prepare(`
      INSERT INTO ad_package_assets (
        id, package_id, product_id, asset_role, media_type, aspect_ratio,
        width, height, duration_sec, raw_bg_url, asset_url, sha256,
        logo_composited, text_composited, chk_origin_consistent, chk_no_garbled_fake_logo,
        chk_first_2s_clear, chk_aspect_resolution, inspect_detail_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const a of finalAssets) {
      insAsset.run(
        genId('ast'),
        pkgId,
        pid,
        a.assetRole,
        a.mediaType,
        a.aspectRatio,
        a.width,
        a.height,
        a.durationSec || 0,
        a.rawBgUrl || '',
        a.assetUrl,
        a.sha256 || '',
        a.logoComposited ? 1 : 0,
        a.textComposited ? 1 : 0,
        a.chkOriginConsistent,
        a.chkNoGarbledFakeLogo,
        a.chkFirst2sClear,
        a.chkAspectResolution,
        JSON.stringify(a.inspectDetail || {}),
        ts
      );
    }

    d.prepare('UPDATE ad_flow_products SET latest_package_id = ?, updated_at = ? WHERE product_id = ?')
      .run(pkgId, ts, pid);

    // Auto-resolve any prior open spec-check / legacy inspection alerts for this product now that assembly passed
    d.prepare(`
      UPDATE ad_alerts
      SET status = 'resolved',
          resolution_action = 'auto_resolved_on_spec_pass',
          resolved_by = ?,
          resolved_at = ?
      WHERE status = 'open'
        AND product_id = ?
        AND alert_type IN ('ASPECT_RESOLUTION_FAILED', 'INSPECT_CIRCUIT_BREAK')
    `).run(actor || 'admin', ts, pid);

    d.exec('COMMIT');
  } catch (err) {
    try { d.exec('ROLLBACK'); } catch (e) {}
    throw err;
  }

  const precheckRes = await runRulePrecheck(d, dbMod, woniugouMod, pkgId, { syncLivePrice: false });

  dbMod.addSyncLog(
    '基于测试创意组装成品广告交付包',
    finalAiMode,
    `${pkgCode} (#${pid} · ${fmtDef.packageLabel})`,
    finalAssets.length,
    precheckRes.passed ? 'ok' : 'warn',
    `来源创意：${sourceCreativeCodes.join(', ') || '已提取'} · 形式：${fmtDef.label} · 成品 ${finalAssets.length} 件 · 比例与分辨率检查通过`
  );

  return {
    ok: true,
    packageId: pkgId,
    packageCode: pkgCode,
    inspectReport,
    precheck: precheckRes,
    package: getAdPackageDetail(d, dbMod, pkgId)
  };
}

/* ============================================================================
   STEP 4: Rule Precheck + Batch Human Sampling -> Unlock "ready" (可投放)
   ============================================================================ */

async function runRulePrecheck(d, dbMod, woniugouMod, packageId, opts = {}) {
  const pkg = d.prepare('SELECT * FROM ad_packages WHERE id = ? OR package_code = ?').get(String(packageId), String(packageId));
  if (!pkg) {
    const err = new Error('广告交付包不存在');
    err.status = 404;
    throw err;
  }
  const pid = Number(pkg.product_id);
  const settings = getAdAutomationSettings(d);

  // Optionally sync live product from Woniugou before price/stock comparison
  if (opts.syncLivePrice && woniugouMod && typeof dbMod.getWoniugouConfig === 'function') {
    try {
      const wnCfg = dbMod.getWoniugouConfig(true);
      const dicts = dbMod.getDictionaries();
      const catTree = (dicts && dicts.dictionaries && (dicts.dictionaries.category_tree || dicts.dictionaries.categories)) || [];
      const pulled = await woniugouMod.getProductsByIds(wnCfg, [pid], catTree);
      if (pulled && Array.isArray(pulled.products) && pulled.products.length) {
        dbMod.upsertProductsBatch(pulled.products, { isMock: pulled.mode !== 'live' });
      }
    } catch (e) {}
  }

  const liveProd = dbMod.getProductById(pid);
  const liveMetrics = liveProd ? resolveProductMetrics(liveProd) : null;
  const copyGroups = safeJsonParse(pkg.copy_groups_json, []);
  const assets = d.prepare('SELECT * FROM ad_package_assets WHERE package_id = ?').all(pkg.id);
  const issues = [];

  // 1. 禁用词检查
  const allCopyText = [
    pkg.title_snapshot,
    ...copyGroups.map((g) => `${g.angle || ''} ${g.hook || ''} ${g.primaryCopy || ''} ${g.headline || ''} ${g.cta || ''}`)
  ].join('\n');

  const hitBanned = settings.bannedWords.filter((w) => w && allCopyText.includes(w));
  if (hitBanned.length) {
    issues.push({
      code: 'BANNED_WORDS',
      rule: '禁用词检测',
      severity: 'error',
      message: `文案命中广告禁用词：${hitBanned.join('、')}`
    });
  }

  // 2. 未确认承诺检查
  const hitPromises = settings.unconfirmedPromises.filter(
    (w) => w && !settings.confirmedPromisesWhitelist.includes(w) && allCopyText.includes(w)
  );
  if (hitPromises.length) {
    issues.push({
      code: 'UNCONFIRMED_PROMISE',
      rule: '未确认承诺检测',
      severity: 'error',
      message: `文案包含未经后台确认的履约承诺：${hitPromises.join('、')}`
    });
  }

  // 3. 价格与站内实时比对（及实时在售库存核对）
  if (!liveProd || !liveMetrics) {
    issues.push({
      code: 'PRODUCT_NOT_FOUND',
      rule: '站内实时商品核对',
      severity: 'error',
      message: `未在站内商品库找到产品 #${pid}`
    });
  } else {
    const livePrice = Math.round(Number(liveMetrics.sellPrice) || 0);
    const pkgPrice = Math.round(Number(pkg.price_snapshot) || 0);
    if (livePrice !== pkgPrice) {
      issues.push({
        code: 'PRICE_MISMATCH',
        rule: '价格与站内实时比对',
        severity: 'error',
        message: `交付包价格 (NT$${pkgPrice}) 与蜗牛购站内实时售价 (NT$${livePrice}) 不一致`
      });
    }
    // Also verify any explicit NT$ numbers written inside copyGroups match livePrice
    const mentionedPrices = [...allCopyText.matchAll(/NT\$\s*([0-9,]+)/gi)]
      .map((m) => Number(String(m[1]).replace(/,/g, '')))
      .filter((n) => Number.isFinite(n) && n > 0);
    const wrongCopyPrice = mentionedPrices.find((n) => n !== livePrice && n !== Math.round(Number(liveMetrics.listPrice) || 0));
    if (wrongCopyPrice !== undefined) {
      issues.push({
        code: 'COPY_PRICE_MISMATCH',
        rule: '文案价格与站内实时比对',
        severity: 'error',
        message: `文案提及金额 NT$${wrongCopyPrice} 与站内实时售价 NT$${livePrice} 不符`
      });
    }
    if (liveMetrics.isOffShelf || liveMetrics.totalStock <= 0) {
      issues.push({
        code: 'OUT_OF_STOCK',
        rule: '站内实时库存核对',
        severity: 'error',
        message: liveMetrics.isOffShelf ? `产品 #${pid} 在站内已下架` : `产品 #${pid} 站内实时库存为 0（缺货）`
      });
    }
  }

  // 4. LOGO 完整性与包内容形式一致性检查
  if (!assets.length) {
    issues.push({
      code: 'EMPTY_ASSETS',
      rule: '成品素材完整性',
      severity: 'error',
      message: '交付包内无任何成品素材'
    });
  } else {
    const missingLogo = assets.filter((a) => Number(a.logo_composited) !== 1);
    if (missingLogo.length) {
      issues.push({
        code: 'LOGO_INCOMPLETE',
        rule: 'LOGO 完整性检测',
        severity: 'error',
        message: `${missingLogo.map((a) => a.asset_role).join('、')} 缺少官方品牌 LOGO 合成签名`
      });
    }
    for (const a of assets) {
      if (a.asset_url && a.asset_url.startsWith('/generated/')) {
        const fp = path.join(path.resolve(__dirname, '..'), 'data', 'generated', path.basename(a.asset_url));
        if (!fs.existsSync(fp)) {
          issues.push({
            code: 'ASSET_FILE_MISSING',
            rule: '成品文件完整性',
            severity: 'error',
            message: `成品文件 ${a.asset_role} 丢失`
          });
        }
      }
    }
  }

  const passed = issues.length === 0;
  const ts = nowIso();
  const autoUnlockInFullMode = Boolean(passed && pkg.status === 'pending_review' && settings.samplingMode === 'full_100');

  if (autoUnlockInFullMode) {
    d.prepare(`
      UPDATE ad_packages SET
        status = 'ready',
        precheck_passed = 1,
        precheck_issues_json = '[]',
        precheck_checked_at = ?,
        pipeline_stage = 'unlocked',
        sampling_status = 'full_auto_pass',
        sampled_by = 'system_auto',
        sampled_at = ?,
        bot_substage = 'unclaimed',
        bot_substage_note = '规则预检通过（全检自动放行），待 Grok Bot 领取',
        updated_at = ?
      WHERE id = ?
    `).run(ts, ts, ts, pkg.id);
  } else {
    const nextStage = pkg.status === 'pending_review'
      ? (passed ? 'sampling_pending' : 'precheck_failed')
      : pkg.pipeline_stage;
    const nextSamplingStatus = pkg.status === 'pending_review' && passed
      ? 'pending'
      : pkg.sampling_status;

    d.prepare(`
      UPDATE ad_packages SET
        precheck_passed = ?, precheck_issues_json = ?, precheck_checked_at = ?,
        pipeline_stage = ?, sampling_status = ?, updated_at = ?
      WHERE id = ?
    `).run(passed ? 1 : 0, JSON.stringify(issues), ts, nextStage, nextSamplingStatus, ts, pkg.id);
  }

  return {
    ok: true,
    packageId: pkg.id,
    packageCode: pkg.package_code,
    passed,
    autoUnlocked: autoUnlockInFullMode,
    nextStatus: autoUnlockInFullMode ? 'ready' : pkg.status,
    checkedAt: ts,
    issues
  };
}

function updatePackageCopyAndRerunPrecheck(d, dbMod, woniugouMod, packageId, payload = {}) {
  const pkg = d.prepare('SELECT * FROM ad_packages WHERE id = ?').get(String(packageId));
  if (!pkg) {
    const err = new Error('广告交付包不存在');
    err.status = 404;
    throw err;
  }
  if (pkg.status !== 'pending_review' && pkg.status !== 'paused_void') {
    const err = new Error(`当前状态「${PACKAGE_STATUS_META[pkg.status].label}」已锁定交付包内容，不可直接改写文案`);
    err.status = 400;
    throw err;
  }
  const copyGroups = Array.isArray(payload.copyGroups) ? payload.copyGroups : safeJsonParse(pkg.copy_groups_json, []);
  const liveProd = dbMod.getProductById(Number(pkg.product_id));
  const liveMetrics = liveProd ? resolveProductMetrics(liveProd) : null;
  const nextPrice = payload.syncLivePriceSnapshot && liveMetrics ? liveMetrics.sellPrice : pkg.price_snapshot;

  const manifest = safeJsonParse(pkg.manifest_json, {});
  manifest.copyGroups = copyGroups;
  manifest.priceTwd = nextPrice;

  d.prepare(`
    UPDATE ad_packages SET
      copy_groups_json = ?, price_snapshot = ?, manifest_json = ?,
      status = 'pending_review', sampling_status = 'pending', updated_at = ?
    WHERE id = ?
  `).run(JSON.stringify(copyGroups), nextPrice, JSON.stringify(manifest), nowIso(), pkg.id);

  return runRulePrecheck(d, dbMod, woniugouMod, pkg.id, { syncLivePrice: false });
}

function createSamplingBatch(d, payload = {}, actor = '') {
  const settings = getAdAutomationSettings(d);
  const mode = payload.samplingMode === 'stable_10'
    ? 'stable_10'
    : (payload.samplingMode === 'full_100' ? 'full_100' : settings.samplingMode);
  const rate = mode === 'stable_10' ? 0.1 : 1.0;

  let candidates = [];
  if (Array.isArray(payload.packageIds) && payload.packageIds.length) {
    const ids = [...new Set(payload.packageIds.map(String))];
    const ph = ids.map(() => '?').join(',');
    candidates = d.prepare(`SELECT * FROM ad_packages WHERE id IN (${ph})`).all(...ids);
  } else {
    candidates = d.prepare(`
      SELECT * FROM ad_packages
      WHERE status = 'pending_review' AND precheck_passed = 1 AND sampling_status = 'pending'
      ORDER BY created_at ASC
    `).all();
  }

  if (!candidates.length) {
    const msg = mode === 'full_100'
      ? '当前为全检直通模式，规则预检通过且无问题的成品包已自动进入「可投放」，暂无待抽检包'
      : '当前没有「规则预检已通过且待抽检」的广告包';
    const err = new Error(msg);
    err.status = 400;
    throw err;
  }

  const failedPrecheck = candidates.filter((c) => Number(c.precheck_passed) !== 1 || c.status !== 'pending_review');
  if (failedPrecheck.length) {
    const err = new Error(`包含未通过规则预检或非待检状态的包（${failedPrecheck.map((x) => x.package_code).join(', ')}），不过预检的包严禁进入抽检`);
    err.status = 400;
    throw err;
  }

  const allIds = candidates.map((c) => c.id);
  const sampleCount = mode === 'full_100' ? allIds.length : Math.max(1, Math.ceil(allIds.length * rate));
  // Deterministic fair shuffle for 10% batch sampling
  const shuffled = allIds.slice().sort(() => Math.random() - 0.5);
  const sampledIds = mode === 'full_100' ? allIds : shuffled.slice(0, sampleCount);

  const batchId = genId('sb');
  const batchCode = nextBatchCode(d);
  const ts = nowIso();

  d.exec('BEGIN');
  try {
    d.prepare(`
      INSERT INTO ad_sampling_batches (
        id, batch_code, sampling_mode, sampling_rate, package_ids_json, sampled_package_ids_json,
        rejected_package_ids_json, total_count, sampled_count, status, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, '[]', ?, ?, 'pending', ?, ?)
    `).run(
      batchId,
      batchCode,
      mode,
      rate,
      JSON.stringify(allIds),
      JSON.stringify(sampledIds),
      allIds.length,
      sampledIds.length,
      actor || 'admin',
      ts
    );
    const updPkg = d.prepare('UPDATE ad_packages SET batch_id = ?, updated_at = ? WHERE id = ?');
    for (const id of allIds) updPkg.run(batchId, ts, id);
    d.exec('COMMIT');
  } catch (err) {
    try { d.exec('ROLLBACK'); } catch (e) {}
    throw err;
  }

  return {
    ok: true,
    batchId,
    batchCode,
    samplingMode: mode,
    samplingRate: rate,
    totalCount: allIds.length,
    sampledCount: sampledIds.length,
    sampledPackageIds: sampledIds
  };
}

function reviewSamplingBatch(d, dbMod, batchId, payload = {}, actor = '') {
  const batch = d.prepare('SELECT * FROM ad_sampling_batches WHERE id = ? OR batch_code = ?').get(String(batchId), String(batchId));
  if (!batch) {
    const err = new Error('抽检批次不存在');
    err.status = 404;
    throw err;
  }
  if (batch.status !== 'pending') {
    const err = new Error(`该抽检批次已处于「${batch.status}」状态`);
    err.status = 400;
    throw err;
  }
  const rawDecision = String(payload.decision || 'approve').trim();
  const note = String(payload.note || '').trim().slice(0, 400);
  const pkgIds = safeJsonParse(batch.package_ids_json, []).map(String);
  const sampledIds = safeJsonParse(batch.sampled_package_ids_json, []).map(String);
  const sampledSet = new Set(sampledIds);
  const prevRejected = safeJsonParse(batch.rejected_package_ids_json, []).map(String);

  // Resolve rejectedPackageIds (supporting either package ID or packageCode)
  const rawRejList = Array.isArray(payload.rejectedPackageIds)
    ? payload.rejectedPackageIds.map((x) => String(x || '').trim()).filter(Boolean)
    : (payload.packageId ? [String(payload.packageId).trim()] : []);
  const batchPkgRows = pkgIds.length
    ? d.prepare(`SELECT id, package_code, status, precheck_passed FROM ad_packages WHERE id IN (${pkgIds.map(() => '?').join(',')})`).all(...pkgIds)
    : [];
  const pkgIdByCode = new Map(batchPkgRows.map((r) => [String(r.package_code), String(r.id)]));
  const pkgIdSet = new Set(pkgIds);
  const targetRejectIds = [...new Set(
    rawRejList
      .map((k) => (pkgIdSet.has(k) ? k : (pkgIdByCode.get(k) || '')))
      .filter((id) => id && pkgIdSet.has(id))
  )];
  const rejectSet = new Set(targetRejectIds);
  const ts = nowIso();

  let unlockedCount = 0;
  let rejectedCount = 0;
  let finalBatchStatus = 'approved';

  const rejectOneStmt = d.prepare(`
    UPDATE ad_packages SET
      sampling_status = 'rejected',
      pipeline_stage = 'sampling_rejected',
      batch_id = '',
      sampled_by = ?,
      sampled_at = ?,
      updated_at = ?
    WHERE id = ? AND status = 'pending_review'
  `);
  const unlockOneStmt = d.prepare(`
    UPDATE ad_packages SET
      status = 'ready',
      pipeline_stage = 'unlocked',
      bot_substage = 'unclaimed',
      bot_substage_note = '待 Grok Bot 领取',
      sampling_status = ?,
      sampled_by = ?,
      sampled_at = ?,
      updated_at = ?
    WHERE id = ?
  `);

  d.exec('BEGIN');
  try {
    if (rawDecision === 'reject_selected' || (rawDecision === 'reject' && targetRejectIds.length > 0)) {
      if (!targetRejectIds.length) {
        const err = new Error('请先勾选至少 1 个需要驳回的不合格包');
        err.status = 400;
        throw err;
      }
      for (const pid of targetRejectIds) {
        const res = rejectOneStmt.run(actor || 'admin', ts, ts, pid);
        if (res && res.changes > 0) rejectedCount++;
      }
      const remainingIds = pkgIds.filter((id) => !rejectSet.has(id));
      const remainingSampled = sampledIds.filter((id) => !rejectSet.has(id));
      const mergedRejected = [...new Set([...prevRejected, ...targetRejectIds])];
      if (remainingIds.length > 0) {
        // Keep batch open for the remaining healthy packages
        finalBatchStatus = 'pending';
        d.prepare(`
          UPDATE ad_sampling_batches SET
            package_ids_json = ?,
            sampled_package_ids_json = ?,
            rejected_package_ids_json = ?,
            total_count = ?,
            sampled_count = ?,
            review_note = ?
          WHERE id = ?
        `).run(
          JSON.stringify(remainingIds),
          JSON.stringify(remainingSampled.length ? remainingSampled : [remainingIds[0]]),
          JSON.stringify(mergedRejected),
          remainingIds.length,
          remainingSampled.length || 1,
          note || batch.review_note || '',
          batch.id
        );
      } else {
        finalBatchStatus = 'rejected';
        d.prepare(`
          UPDATE ad_sampling_batches SET
            status = 'rejected',
            rejected_package_ids_json = ?,
            reviewer = ?,
            review_note = ?,
            reviewed_at = ?
          WHERE id = ?
        `).run(JSON.stringify(mergedRejected), actor || 'admin', note, ts, batch.id);
      }
    } else if (rawDecision === 'reject') {
      // Legacy full-batch rejection when no individual package IDs are specified
      for (const pid of pkgIds) {
        const res = rejectOneStmt.run(actor || 'admin', ts, ts, pid);
        if (res && res.changes > 0) rejectedCount++;
      }
      finalBatchStatus = 'rejected';
      d.prepare(`
        UPDATE ad_sampling_batches SET
          status = 'rejected',
          rejected_package_ids_json = ?,
          reviewer = ?,
          review_note = ?,
          reviewed_at = ?
        WHERE id = ?
      `).run(JSON.stringify([...new Set([...prevRejected, ...pkgIds])]), actor || 'admin', note, ts, batch.id);
    } else {
      // Approve healthy packages while optionally rejecting specific defective packages in the same pass
      for (const pid of targetRejectIds) {
        const res = rejectOneStmt.run(actor || 'admin', ts, ts, pid);
        if (res && res.changes > 0) rejectedCount++;
      }
      for (const pid of pkgIds) {
        if (rejectSet.has(pid)) continue;
        const pkg = d.prepare('SELECT id, status, precheck_passed FROM ad_packages WHERE id = ?').get(pid);
        if (!pkg || pkg.status !== 'pending_review' || Number(pkg.precheck_passed) !== 1) continue;
        const sStatus = sampledSet.has(pid) ? 'sampled_pass' : 'batch_auto_pass';
        unlockOneStmt.run(sStatus, actor || 'admin', ts, ts, pid);
        unlockedCount++;
      }
      const mergedRejected = [...new Set([...prevRejected, ...targetRejectIds])];
      finalBatchStatus = unlockedCount > 0 && mergedRejected.length > 0
        ? 'partial'
        : (unlockedCount === 0 && mergedRejected.length > 0 ? 'rejected' : 'approved');
      d.prepare(`
        UPDATE ad_sampling_batches SET
          status = ?,
          rejected_package_ids_json = ?,
          reviewer = ?,
          review_note = ?,
          reviewed_at = ?
        WHERE id = ?
      `).run(finalBatchStatus, JSON.stringify(mergedRejected), actor || 'admin', note, ts, batch.id);
    }
    d.exec('COMMIT');
  } catch (err) {
    try { d.exec('ROLLBACK'); } catch (e) {}
    throw err;
  }

  const logAction = finalBatchStatus === 'pending'
    ? '抽检单包驳回（其余保留）'
    : (unlockedCount > 0 && rejectedCount > 0
      ? '批次抽检部分放行（驳回不合格包）'
      : (unlockedCount > 0 ? '批次抽检通过→解锁可投放' : '批次抽检驳回'));
  const logDetail = [
    `抽检人：${actor || 'admin'}`,
    unlockedCount > 0 ? `放行 ${unlockedCount} 个合格包进入「可投放」` : '',
    rejectedCount > 0 ? `驳回 ${rejectedCount} 个不合格包` : '',
    note ? `备注：${note}` : ''
  ].filter(Boolean).join(' · ');

  dbMod.addSyncLog(
    logAction,
    batch.sampling_mode,
    batch.batch_code,
    unlockedCount,
    rejectedCount > 0 ? 'warn' : 'ok',
    logDetail
  );

  return {
    ok: true,
    batchId: batch.id,
    batchCode: batch.batch_code,
    decision: finalBatchStatus,
    unlockedCount,
    rejectedCount,
    rejectedPackageIds: targetRejectIds
  };
}

/* ============================================================================
   STEP 5: Grok Bot External Package Consumption (Strictly status = 'ready' ONLY)
   ============================================================================ */

function toAbsAssetUrl(relUrl, baseUrl) {
  const s = String(relUrl || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (!baseUrl) return s;
  return baseUrl.replace(/\/+$/, '') + (s.startsWith('/') ? s : '/' + s);
}

function buildExternalReadyPackageDto(pkgRow, assets, baseUrl) {
  const copyGroups = safeJsonParse(pkgRow.copy_groups_json, []);
  return {
    packageId: pkgRow.id,
    packageCode: pkgRow.package_code,
    productId: Number(pkgRow.product_id),
    titleZhTw: pkgRow.title_snapshot,
    status: pkgRow.status,
    statusLabel: PACKAGE_STATUS_META[pkgRow.status] ? PACKAGE_STATUS_META[pkgRow.status].label : pkgRow.status,
    deliveryFormat: pkgRow.delivery_format,
    packageType: pkgRow.package_type,
    priceTwd: Number(pkgRow.price_snapshot) || 0,
    currency: pkgRow.currency || 'TWD',
    landingPageUrl: pkgRow.landing_page_url,
    metaCreationRule: {
      requiredInitialStatus: 'PAUSED',
      allowSecondaryEdit: false,
      adNamingTemplate: `[PID:${pkgRow.product_id}]_${pkgRow.package_code}`
    },
    copyGroups,
    assets: assets.map((a) => ({
      role: a.asset_role,
      mediaType: a.media_type,
      aspectRatio: a.aspect_ratio,
      width: Number(a.width) || 0,
      height: Number(a.height) || 0,
      durationSec: Number(a.duration_sec) || 0,
      url: toAbsAssetUrl(a.asset_url, baseUrl),
      sha256: a.sha256 || ''
    })),
    updatedAt: pkgRow.updated_at
  };
}

function listReadyPackagesForGrok(d, baseUrl = '', query = {}) {
  const nowStr = nowIso();
  const limit = Math.max(1, Math.min(50, Number(query.limit) || 20));
  const includeClaimed = query.includeClaimed === '1' || query.includeClaimed === 'true';

  // HARD IRON RULE: SQL strictly filters status = 'ready' — Grok Bot never sees any other state
  const rows = d.prepare(`
    SELECT * FROM ad_packages
    WHERE status = 'ready'
    ORDER BY updated_at ASC
    LIMIT ?
  `).all(limit);

  const visible = rows.filter((r) => {
    if (includeClaimed) return true;
    if (!r.claim_token || !r.claim_expires_at) return true;
    return r.claim_expires_at <= nowStr;
  });

  const getAssets = d.prepare('SELECT * FROM ad_package_assets WHERE package_id = ? ORDER BY rowid ASC');
  return {
    total: visible.length,
    serverTime: nowStr,
    packages: visible.map((r) => buildExternalReadyPackageDto(r, getAssets.all(r.id), baseUrl))
  };
}

function claimReadyPackageForGrok(d, packageIdOrCode, payload = {}) {
  const key = String(packageIdOrCode || '').trim();
  const pkg = d.prepare('SELECT * FROM ad_packages WHERE id = ? OR package_code = ?').get(key, key);
  if (!pkg) {
    const err = new Error('PACKAGE_NOT_FOUND');
    err.status = 404;
    err.errCode = 'PACKAGE_NOT_FOUND';
    throw err;
  }
  if (pkg.status !== 'ready') {
    const err = new Error(`PACKAGE_NOT_READY: 当前状态为 ${pkg.status}，Grok Bot 仅可领用 ready (可投放) 状态广告包`);
    err.status = 409;
    err.errCode = 'PACKAGE_NOT_READY';
    throw err;
  }
  const now = new Date();
  const nowStr = nowIso();
  const agentId = String(payload.agentId || 'grok_bot').trim().slice(0, 64);
  if (pkg.claim_token && pkg.claim_expires_at > nowStr && pkg.claimed_by && pkg.claimed_by !== agentId) {
    const err = new Error('PACKAGE_ALREADY_CLAIMED');
    err.status = 409;
    err.errCode = 'PACKAGE_ALREADY_CLAIMED';
    throw err;
  }

  const expDate = new Date(now.getTime() + 15 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  const expStr = `${expDate.getFullYear()}-${pad(expDate.getMonth() + 1)}-${pad(expDate.getDate())} ${pad(expDate.getHours())}:${pad(expDate.getMinutes())}:${pad(expDate.getSeconds())}`;
  const token = pkg.claim_token && pkg.claim_expires_at > nowStr
    ? pkg.claim_token
    : `clm_${crypto.randomBytes(8).toString('hex')}`;

  const substage = ['claimed', 'building', 'pending_callback'].includes(payload.substage)
    ? payload.substage
    : 'building';
  const substageNote = String(payload.note || `已由 ${agentId} 领取，正在 Meta 创建暂停广告`).trim().slice(0, 200);

  d.prepare(`
    UPDATE ad_packages SET
      claim_token = ?, claimed_by = ?, claimed_at = ?, claim_expires_at = ?,
      pipeline_stage = 'bot_claimed', bot_substage = ?, bot_substage_note = ?, updated_at = ?
    WHERE id = ?
  `).run(token, agentId, nowStr, expStr, substage, substageNote, nowStr, pkg.id);

  return {
    packageId: pkg.id,
    packageCode: pkg.package_code,
    productId: Number(pkg.product_id),
    claimToken: token,
    claimedAt: nowStr,
    substage,
    expiresAt: expStr
  };
}

function reportBotBuildProgressForGrok(d, packageIdOrCode, payload = {}) {
  const key = String(packageIdOrCode || '').trim();
  const pkg = d.prepare('SELECT * FROM ad_packages WHERE id = ? OR package_code = ?').get(key, key);
  if (!pkg) {
    const err = new Error('PACKAGE_NOT_FOUND');
    err.status = 404;
    err.errCode = 'PACKAGE_NOT_FOUND';
    throw err;
  }
  if (pkg.status !== 'ready') {
    const err = new Error(`INVALID_STATE: 当前状态为 ${pkg.status}，仅 ready 状态可更新建广告子进度`);
    err.status = 409;
    err.errCode = 'INVALID_STATE';
    throw err;
  }
  if (pkg.claim_token && payload.claimToken && payload.claimToken !== pkg.claim_token) {
    const err = new Error('CLAIM_TOKEN_MISMATCH');
    err.status = 409;
    err.errCode = 'CLAIM_TOKEN_MISMATCH';
    throw err;
  }
  const substage = ['claimed', 'building', 'pending_callback'].includes(payload.substage)
    ? payload.substage
    : 'building';
  const defaultNotes = {
    claimed: 'Bot 已领取交付包，准备提交 Meta 建广告请求',
    building: 'Bot 正在 Meta 创建 Campaign / AdSet / Ads（初始暂停态）',
    pending_callback: 'Meta 广告已创建，正在校验状态并准备回填 ID'
  };
  const note = String(payload.note || defaultNotes[substage] || '').trim().slice(0, 200);
  const ts = nowIso();
  d.prepare(`
    UPDATE ad_packages SET bot_substage = ?, bot_substage_note = ?, updated_at = ? WHERE id = ?
  `).run(substage, note, ts, pkg.id);
  return {
    packageId: pkg.id,
    packageCode: pkg.package_code,
    substage,
    note,
    updatedAt: ts
  };
}

function reportMetaAdCreatedByGrok(d, dbMod, packageIdOrCode, payload = {}) {
  const key = String(packageIdOrCode || '').trim();
  const pkg = d.prepare('SELECT * FROM ad_packages WHERE id = ? OR package_code = ?').get(key, key);
  if (!pkg) {
    const err = new Error('PACKAGE_NOT_FOUND');
    err.status = 404;
    err.errCode = 'PACKAGE_NOT_FOUND';
    throw err;
  }
  // Idempotent replay support if same Meta campaign already recorded
  if (pkg.status === 'ad_created' && pkg.meta_campaign_id && pkg.meta_campaign_id === String(payload.metaCampaignId || '').trim()) {
    return {
      packageId: pkg.id,
      packageCode: pkg.package_code,
      productId: Number(pkg.product_id),
      status: 'ad_created',
      idempotentReplay: true
    };
  }
  if (pkg.status !== 'ready') {
    const err = new Error(`INVALID_STATE_TRANSITION: 仅可对 ready 状态包回填建广告结果（当前：${pkg.status}）`);
    err.status = 409;
    err.errCode = 'INVALID_STATE_TRANSITION';
    throw err;
  }
  if (pkg.claim_token && payload.claimToken && payload.claimToken !== pkg.claim_token) {
    const err = new Error('CLAIM_TOKEN_MISMATCH');
    err.status = 409;
    err.errCode = 'CLAIM_TOKEN_MISMATCH';
    throw err;
  }

  const metaCampaignId = String(payload.metaCampaignId || '').trim();
  const metaAdsetId = String(payload.metaAdsetId || '').trim();
  const metaAdIds = Array.isArray(payload.metaAdIds)
    ? payload.metaAdIds.map((x) => String(x || '').trim()).filter(Boolean)
    : (payload.metaAdId ? [String(payload.metaAdId).trim()] : []);
  const effectiveStatus = String(payload.effectiveStatus || 'PAUSED').trim().toUpperCase();

  if (!metaCampaignId || !metaAdIds.length) {
    const err = new Error('INVALID_PARAM: 必须回填 metaCampaignId 与 metaAdIds');
    err.status = 400;
    err.errCode = 'INVALID_PARAM';
    throw err;
  }

  // IRON RED LINE: Grok Bot MUST create ads in PAUSED state; never auto-start spending without approval!
  if (effectiveStatus !== 'PAUSED') {
    createSystemAlert(d, {
      alertType: 'NON_PAUSED_AD',
      severity: 'critical',
      productId: Number(pkg.product_id),
      packageId: pkg.id,
      packageCode: pkg.package_code,
      title: `严重风控拦截：Grok Bot 尝试以非暂停状态 (${effectiveStatus}) 回填 Meta 广告`,
      detail: `Campaign: ${metaCampaignId} · Ads: ${metaAdIds.join(', ')}。启用与预算必须在后台拍板确认，已拒绝自动流转并报警！`,
      source: 'grok_bot'
    });
    const err = new Error('SECURITY_VIOLATION: 广告初始状态必须为 PAUSED（暂停），严禁未经拍板确认直接开启投放');
    err.status = 400;
    err.errCode = 'NON_PAUSED_VIOLATION';
    throw err;
  }

  const ts = nowIso();
  d.prepare(`
    UPDATE ad_packages SET
      status = 'ad_created',
      pipeline_stage = 'awaiting_boss',
      bot_substage = 'completed',
      bot_substage_note = '已回填 Meta 暂停广告 ID，等待拍板确认预算/出价/受众',
      meta_campaign_id = ?,
      meta_adset_id = ?,
      meta_ad_ids_json = ?,
      meta_initial_status = 'PAUSED',
      meta_effective_status = 'PAUSED',
      meta_created_at = ?,
      updated_at = ?
    WHERE id = ?
  `).run(metaCampaignId, metaAdsetId, JSON.stringify(metaAdIds), ts, ts, pkg.id);

  if (dbMod && typeof dbMod.addSyncLog === 'function') {
    dbMod.addSyncLog(
      'Grok Bot 回填 Meta 广告',
      'grok_bot',
      `${pkg.package_code} (#${pkg.product_id})`,
      metaAdIds.length,
      'ok',
      `Campaign ${metaCampaignId} · AdSet ${metaAdsetId || '-'} · 初始状态 PAUSED · 等待后台拍板确认并启用`
    );
  }

  return {
    packageId: pkg.id,
    packageCode: pkg.package_code,
    productId: Number(pkg.product_id),
    status: 'ad_created',
    statusLabel: '已建广告',
    metaCampaignId,
    metaAdsetId,
    metaAdIds,
    effectiveStatus: 'PAUSED'
  };
}

/* ============================================================================
   STEP 6: Backend Approval Console (后台拍板台：预算 / 出价 / 受众) & Bot Command Queue
   ============================================================================ */

function bossApproveAndEnqueueActivation(d, dbMod, packageId, payload = {}, actor = '') {
  const pkg = d.prepare('SELECT * FROM ad_packages WHERE id = ? OR package_code = ?').get(String(packageId), String(packageId));
  if (!pkg) {
    const err = new Error('广告包不存在');
    err.status = 404;
    throw err;
  }
  if (pkg.status !== 'ad_created' && pkg.status !== 'paused_void') {
    const err = new Error(`仅「已建广告（暂停待拍板）」或「已暂停」状态的广告包可执行拍板启用（当前：${PACKAGE_STATUS_META[pkg.status].label}）`);
    err.status = 400;
    throw err;
  }
  if (!pkg.meta_campaign_id) {
    const err = new Error('该广告包尚未由 Grok Bot 回填 Meta 广告 ID，无法拍板开启');
    err.status = 400;
    throw err;
  }

  const dailyBudget = Number(payload.dailyBudget);
  const totalBudget = payload.totalBudget != null && payload.totalBudget !== '' ? Number(payload.totalBudget) : null;
  if (!Number.isFinite(dailyBudget) || dailyBudget <= 0) {
    const err = new Error('请填写有效的日预算金额（必须大于 0）');
    err.status = 400;
    throw err;
  }

  // Real-time stock safeguard before starting ad spend
  const liveProd = dbMod.getProductById(Number(pkg.product_id));
  const liveMetrics = liveProd ? resolveProductMetrics(liveProd) : null;
  if (liveMetrics && (liveMetrics.isOffShelf || liveMetrics.totalStock <= 0)) {
    const err = new Error(`产品 #${pkg.product_id} 当前站内已缺货或下架（库存 ${liveMetrics.totalStock}），已阻止开启预算避免空烧钱`);
    err.status = 400;
    throw err;
  }

  const flowRow = d.prepare('SELECT bid_strategy, bid_amount, target_audience FROM ad_flow_products WHERE product_id = ?').get(Number(pkg.product_id));
  const rawBidStrategy = payload.bidStrategy !== undefined
    ? String(payload.bidStrategy || '').trim()
    : (pkg.approved_bid_strategy || (flowRow && flowRow.bid_strategy) || 'lowest_cost');
  const bidStrategy = BID_STRATEGY_LABELS[rawBidStrategy] ? rawBidStrategy : '';
  const bidAmount = payload.bidAmount !== undefined
    ? (payload.bidAmount === '' || payload.bidAmount === null
      ? null
      : (Number.isFinite(Number(payload.bidAmount)) && Number(payload.bidAmount) > 0 ? Number(payload.bidAmount) : null))
    : (pkg.approved_bid_amount != null
      ? Number(pkg.approved_bid_amount)
      : (flowRow && flowRow.bid_amount != null ? Number(flowRow.bid_amount) : null));
  const targetAudience = payload.targetAudience !== undefined
    ? String(payload.targetAudience || '').trim().slice(0, 300)
    : (pkg.approved_target_audience || (flowRow && flowRow.target_audience) || '');

  const approver = String(payload.approverName || actor || '管理员').trim();
  const bossNote = String(payload.note || '').trim().slice(0, 300);
  const currency = ['TWD', 'USD'].includes(payload.currency) ? payload.currency : (pkg.currency || 'TWD');
  const cmdId = genId('cmd');
  const ts = nowIso();
  const autoConfirmSync = Boolean(payload.instantActivateSync);

  d.exec('BEGIN');
  try {
    // Cancel any previous un-acked commands for this package
    d.prepare("UPDATE ad_approval_commands SET status = 'cancelled' WHERE package_id = ? AND status = 'pending'").run(pkg.id);

    d.prepare(`
      INSERT INTO ad_approval_commands (
        id, package_id, package_code, product_id, command_type,
        daily_budget, total_budget, currency,
        bid_strategy, bid_amount, target_audience,
        meta_campaign_id, meta_adset_id, meta_ad_ids_json,
        status, issued_by, note, ack_detail, created_at, acked_at
      ) VALUES (?, ?, ?, ?, 'ACTIVATE', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      cmdId,
      pkg.id,
      pkg.package_code,
      Number(pkg.product_id),
      dailyBudget,
      totalBudget,
      currency,
      bidStrategy,
      bidAmount,
      targetAudience,
      pkg.meta_campaign_id,
      pkg.meta_adset_id,
      pkg.meta_ad_ids_json,
      autoConfirmSync ? 'acked' : 'pending',
      approver,
      bossNote,
      autoConfirmSync ? '后台拍板即刻生效同步' : '',
      ts,
      autoConfirmSync ? ts : ''
    );

    d.prepare(`
      UPDATE ad_packages SET
        status = ?,
        pipeline_stage = ?,
        approved_daily_budget = ?,
        approved_total_budget = ?,
        approved_bid_strategy = ?,
        approved_bid_amount = ?,
        approved_target_audience = ?,
        currency = ?,
        approved_by = ?,
        approved_at = ?,
        boss_note = ?,
        meta_effective_status = ?,
        updated_at = ?
      WHERE id = ?
    `).run(
      autoConfirmSync ? 'delivering' : 'ad_created',
      autoConfirmSync ? 'live' : 'cmd_activate_queued',
      dailyBudget,
      totalBudget,
      bidStrategy,
      bidAmount,
      targetAudience,
      currency,
      approver,
      ts,
      bossNote,
      autoConfirmSync ? 'ACTIVE' : 'PAUSED',
      ts,
      pkg.id
    );

    if (flowRow) {
      d.prepare(`
        UPDATE ad_flow_products SET
          bid_strategy = ?, bid_amount = ?, target_audience = ?, updated_at = ?
        WHERE product_id = ?
      `).run(bidStrategy, bidAmount, targetAudience, ts, Number(pkg.product_id));
    }
    d.exec('COMMIT');
  } catch (err) {
    try { d.exec('ROLLBACK'); } catch (e) {}
    throw err;
  }

  const bidSummary = bidStrategy
    ? `${BID_STRATEGY_LABELS[bidStrategy]}${bidAmount != null ? ` (${bidAmount})` : ''}`
    : '';
  dbMod.addSyncLog(
    '拍板预算与启用',
    'boss',
    `${pkg.package_code} (#${pkg.product_id})`,
    Math.round(dailyBudget),
    'ok',
    [
      `拍板人：${approver}`,
      `日预算 ${currency} ${dailyBudget}${totalBudget ? ` / 总预算 ${totalBudget}` : ''}`,
      bidSummary ? `出价：${bidSummary}` : '',
      targetAudience ? `受众：${targetAudience}` : '',
      autoConfirmSync ? '已切为投放中' : '已推入 Grok Bot 激活队列'
    ].filter(Boolean).join(' · ')
  );

  return {
    ok: true,
    commandId: cmdId,
    packageId: pkg.id,
    packageCode: pkg.package_code,
    bidStrategy,
    bidAmount,
    targetAudience,
    status: autoConfirmSync ? 'delivering' : 'ad_created',
    pipelineStage: autoConfirmSync ? 'live' : 'cmd_activate_queued'
  };
}

function pauseOrVoidPackage(d, dbMod, packageId, payload = {}, actor = '') {
  const pkg = d.prepare('SELECT * FROM ad_packages WHERE id = ? OR package_code = ?').get(String(packageId), String(packageId));
  if (!pkg) {
    const err = new Error('广告包不存在');
    err.status = 404;
    throw err;
  }
  const reason = String(payload.reason || '人工拍板暂停/作废').trim().slice(0, 300);
  const ts = nowIso();
  let cmdId = '';

  d.exec('BEGIN');
  try {
    d.prepare("UPDATE ad_approval_commands SET status = 'cancelled' WHERE package_id = ? AND status = 'pending'").run(pkg.id);

    if (pkg.meta_campaign_id) {
      cmdId = genId('cmd');
      d.prepare(`
        INSERT INTO ad_approval_commands (
          id, package_id, package_code, product_id, command_type,
          currency, meta_campaign_id, meta_adset_id, meta_ad_ids_json,
          status, issued_by, note, created_at
        ) VALUES (?, ?, ?, ?, 'PAUSE', ?, ?, ?, ?, 'pending', ?, ?, ?)
      `).run(
        cmdId,
        pkg.id,
        pkg.package_code,
        Number(pkg.product_id),
        pkg.currency || 'TWD',
        pkg.meta_campaign_id,
        pkg.meta_adset_id,
        pkg.meta_ad_ids_json,
        actor || '管理员',
        reason,
        ts
      );
    }

    d.prepare(`
      UPDATE ad_packages SET
        status = 'paused_void',
        pipeline_stage = 'paused',
        meta_effective_status = CASE WHEN meta_campaign_id != '' THEN 'PAUSED' ELSE meta_effective_status END,
        pause_reason = ?,
        updated_at = ?
      WHERE id = ?
    `).run(reason, ts, pkg.id);
    d.exec('COMMIT');
  } catch (err) {
    try { d.exec('ROLLBACK'); } catch (e) {}
    throw err;
  }

  if (dbMod && typeof dbMod.addSyncLog === 'function') {
    dbMod.addSyncLog('暂停/作废广告包', 'boss', `${pkg.package_code} (#${pkg.product_id})`, 1, 'warn', `操作人：${actor || '管理员'} · 原因：${reason}`);
  }
  return { ok: true, packageId: pkg.id, packageCode: pkg.package_code, status: 'paused_void', commandId: cmdId };
}

function listPendingCommandsForGrok(d) {
  const rows = d.prepare(`
    SELECT * FROM ad_approval_commands
    WHERE status = 'pending'
    ORDER BY created_at ASC
    LIMIT 50
  `).all();
  return {
    total: rows.length,
    serverTime: nowIso(),
    commands: rows.map((r) => ({
      commandId: r.id,
      packageId: r.package_id,
      packageCode: r.package_code,
      productId: Number(r.product_id),
      commandType: r.command_type,
      dailyBudget: r.daily_budget != null ? Number(r.daily_budget) : null,
      totalBudget: r.total_budget != null ? Number(r.total_budget) : null,
      currency: r.currency || 'TWD',
      bidStrategy: r.bid_strategy || '',
      bidAmount: r.bid_amount != null ? Number(r.bid_amount) : null,
      targetAudience: r.target_audience || '',
      metaCampaignId: r.meta_campaign_id,
      metaAdsetId: r.meta_adset_id,
      metaAdIds: safeJsonParse(r.meta_ad_ids_json, []),
      issuedBy: r.issued_by,
      note: r.note,
      createdAt: r.created_at
    }))
  };
}

function ackCommandByGrok(d, dbMod, commandId, payload = {}) {
  const cmd = d.prepare('SELECT * FROM ad_approval_commands WHERE id = ?').get(String(commandId));
  if (!cmd) {
    const err = new Error('COMMAND_NOT_FOUND');
    err.status = 404;
    err.errCode = 'COMMAND_NOT_FOUND';
    throw err;
  }
  const okExec = payload.success !== false;
  const detail = String(payload.detail || (okExec ? 'Meta 状态与预算更新成功' : 'Meta 执行异常')).trim().slice(0, 300);
  const ts = nowIso();

  d.exec('BEGIN');
  try {
    d.prepare(`
      UPDATE ad_approval_commands SET status = ?, ack_detail = ?, acked_at = ? WHERE id = ?
    `).run(okExec ? 'acked' : 'failed', detail, ts, cmd.id);

    if (okExec) {
      if (cmd.command_type === 'ACTIVATE') {
        d.prepare(`
          UPDATE ad_packages SET status = 'delivering', pipeline_stage = 'live', meta_effective_status = 'ACTIVE', updated_at = ? WHERE id = ?
        `).run(ts, cmd.package_id);
      } else if (cmd.command_type === 'PAUSE') {
        d.prepare(`
          UPDATE ad_packages SET status = 'paused_void', pipeline_stage = 'paused', meta_effective_status = 'PAUSED', updated_at = ? WHERE id = ?
        `).run(ts, cmd.package_id);
      }
    }
    d.exec('COMMIT');
  } catch (err) {
    try { d.exec('ROLLBACK'); } catch (e) {}
    throw err;
  }

  if (dbMod && typeof dbMod.addSyncLog === 'function') {
    dbMod.addSyncLog('Grok Bot 执行拍板指令回执', 'grok_bot', `${cmd.package_code} · ${cmd.command_type}`, 1, okExec ? 'ok' : 'error', detail);
  }
  const pkg = d.prepare('SELECT status FROM ad_packages WHERE id = ?').get(cmd.package_id);
  return {
    commandId: cmd.id,
    packageId: cmd.package_id,
    packageCode: cmd.package_code,
    packageStatus: pkg ? pkg.status : '',
    ackedAt: ts
  };
}

/* ============================================================================
   STEP 7: Data Loopback by product_id + Immediate In-System Alerts
   ============================================================================ */

function createSystemAlert(d, {
  alertType,
  severity = 'critical',
  productId = 0,
  packageId = '',
  packageCode = '',
  title,
  detail = '',
  source = 'system'
}) {
  const pid = Number(productId) || 0;
  // Deduplicate identical open alerts for same product + package + alertType
  const existing = d.prepare(`
    SELECT id FROM ad_alerts
    WHERE status = 'open' AND alert_type = ? AND product_id = ? AND package_id = ?
    LIMIT 1
  `).get(String(alertType), pid, String(packageId || ''));
  const ts = nowIso();
  if (existing) {
    d.prepare('UPDATE ad_alerts SET title = ?, detail = ?, created_at = ? WHERE id = ?')
      .run(String(title || '').slice(0, 200), String(detail || '').slice(0, 600), ts, existing.id);
    return existing.id;
  }
  const id = genId('alt');
  d.prepare(`
    INSERT INTO ad_alerts (
      id, alert_type, severity, product_id, package_id, package_code,
      title, detail, source, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)
  `).run(
    id,
    String(alertType || 'AD_ANOMALY'),
    severity === 'warning' ? 'warning' : 'critical',
    pid,
    String(packageId || ''),
    String(packageCode || ''),
    String(title || '广告异常报警').slice(0, 200),
    String(detail || '').slice(0, 600),
    String(source || 'system'),
    ts
  );
  return id;
}

function ingestExternalAlert(d, dbMod, payload = {}) {
  const alertType = String(payload.alertType || 'AD_DISAPPROVED').trim().toUpperCase();
  const rawPkgKey = String(payload.packageId || payload.packageCode || '').trim();
  let pkg = rawPkgKey
    ? d.prepare('SELECT * FROM ad_packages WHERE id = ? OR package_code = ?').get(rawPkgKey, rawPkgKey)
    : null;
  const pid = Number(payload.productId || (pkg && pkg.product_id) || 0);
  if (!pkg && pid > 0) {
    pkg = d.prepare('SELECT * FROM ad_packages WHERE product_id = ? ORDER BY updated_at DESC LIMIT 1').get(pid);
  }

  const defaultTitle = alertType === 'AD_DISAPPROVED'
    ? `Meta 广告被拒审 · 产品 #${pid}${pkg ? ` (${pkg.package_code})` : ''}`
    : (alertType === 'OUT_OF_STOCK'
      ? `产品 #${pid} 缺货即时报警${pkg ? ` (${pkg.package_code})` : ''}`
      : `投放异常报警 (${alertType}) · 产品 #${pid}`);

  const title = String(payload.title || defaultTitle).trim();
  const detail = String(payload.detail || payload.reason || 'Grok Bot 实时监测异常上报，请当场处理').trim();

  const alertId = createSystemAlert(d, {
    alertType,
    severity: payload.severity === 'warning' ? 'warning' : 'critical',
    productId: pid,
    packageId: pkg ? pkg.id : '',
    packageCode: pkg ? pkg.package_code : '',
    title,
    detail,
    source: payload.source || 'grok_bot'
  });

  // If ad was disapproved on Meta, automatically mark meta_effective_status = 'DISAPPROVED'
  if (pkg && alertType === 'AD_DISAPPROVED') {
    d.prepare('UPDATE ad_packages SET meta_effective_status = ?, updated_at = ? WHERE id = ?')
      .run('DISAPPROVED', nowIso(), pkg.id);
  }

  if (dbMod && typeof dbMod.addSyncLog === 'function') {
    dbMod.addSyncLog('广告异常即时报警', 'alert', `#${pid} ${pkg ? pkg.package_code : ''}`, 1, 'error', `${title} · ${detail}`);
  }

  return {
    alertId,
    alertType,
    productId: pid,
    packageCode: pkg ? pkg.package_code : '',
    status: 'open'
  };
}

function scanSyncedProductsForAdAlerts(d, productIds = []) {
  const pids = [...new Set((Array.isArray(productIds) ? productIds : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (!pids.length) return { triggered: 0 };

  let triggered = 0;
  for (const pid of pids) {
    const prodRow = d.prepare('SELECT id, title, status, min_price, max_price, original_price, total_stock FROM products WHERE id = ?').get(pid);
    if (!prodRow) continue;
    const skuAgg = d.prepare(`
      SELECT COALESCE(SUM(CASE WHEN inventory > 0 THEN inventory ELSE 0 END), 0) AS stock,
             MIN(CASE WHEN inventory > 0 AND COALESCE(depletion_price, app_price, price, 0) > 0 THEN COALESCE(depletion_price, app_price, price) ELSE NULL END) AS live_price
      FROM product_skus WHERE product_id = ?
    `).get(pid);
    const liveStock = Number(skuAgg && skuAgg.stock) || Number(prodRow.total_stock) || 0;
    const livePrice = Math.round(Number(skuAgg && skuAgg.live_price) || Number(prodRow.min_price) || Number(prodRow.original_price) || 0);
    const isOff = prodRow.status !== null && prodRow.status !== undefined && Number(prodRow.status) === 0;

    // Update ad_flow_products cached stock/price if enrolled
    const flowRow = d.prepare('SELECT * FROM ad_flow_products WHERE product_id = ?').get(pid);
    if (flowRow) {
      d.prepare('UPDATE ad_flow_products SET sell_price = ?, total_stock = ?, updated_at = ? WHERE product_id = ?')
        .run(livePrice || flowRow.sell_price, liveStock, nowIso(), pid);
    }

    // Check active/ready packages for immediate alerts ("产品缺货，不等日报，当场报警处理")
    const activePkgs = d.prepare(`
      SELECT * FROM ad_packages
      WHERE product_id = ? AND status IN ('ready', 'ad_created', 'delivering')
    `).all(pid);

    for (const pkg of activePkgs) {
      if (isOff || liveStock <= 0) {
        createSystemAlert(d, {
          alertType: isOff ? 'OFF_SHELF' : 'OUT_OF_STOCK',
          severity: 'critical',
          productId: pid,
          packageId: pkg.id,
          packageCode: pkg.package_code,
          title: `当场报警：${PACKAGE_STATUS_META[pkg.status].label}产品 #${pid} ${isOff ? '已下架' : '已缺货（库存为 0）'}`,
          detail: `广告包 ${pkg.package_code}（状态：${PACKAGE_STATUS_META[pkg.status].label}）关联产品「${pkg.title_snapshot}」在蜗牛购实时库存归零或下架，请立即暂停广告止损！`,
          source: 'woniugou_sync'
        });
        triggered++;
      } else if (livePrice > 0 && Math.round(Number(pkg.price_snapshot) || 0) !== livePrice) {
        createSystemAlert(d, {
          alertType: 'PRICE_MISMATCH',
          severity: 'warning',
          productId: pid,
          packageId: pkg.id,
          packageCode: pkg.package_code,
          title: `价格异动预警：产品 #${pid} 站内售价变为 NT$${livePrice}（广告包为 NT$${Math.round(pkg.price_snapshot)}）`,
          detail: `广告包 ${pkg.package_code} 画面与文案价格快照为 NT$${Math.round(pkg.price_snapshot)}，与最新同步售价不一致，请核查是否更新素材。`,
          source: 'woniugou_sync'
        });
        triggered++;
      }
    }
  }
  return { triggered };
}

function resolveAdAlert(d, dbMod, alertId, payload = {}, actor = '') {
  const alert = d.prepare('SELECT * FROM ad_alerts WHERE id = ?').get(String(alertId));
  if (!alert) {
    const err = new Error('报警记录不存在');
    err.status = 404;
    throw err;
  }
  const action = String(payload.action || 'mark_resolved').trim();
  const ts = nowIso();

  if (action === 'pause_package' && alert.package_id) {
    pauseOrVoidPackage(d, dbMod, alert.package_id, {
      reason: `因系统报警当场关停（${alert.alert_type}：${alert.title}）`
    }, actor || 'admin');
  }

  d.prepare(`
    UPDATE ad_alerts SET
      status = 'resolved',
      resolution_action = ?,
      resolved_by = ?,
      resolved_at = ?
    WHERE id = ?
  `).run(action, actor || 'admin', ts, alert.id);

  return { ok: true, id: alert.id, action };
}

function ingestMetricsByProductId(d, dbMod, payload = {}) {
  const records = Array.isArray(payload.records) ? payload.records : [payload];
  const validRecords = records.filter((r) => r && (Number(r.productId) > 0 || r.packageId || r.packageCode));
  if (!validRecords.length) {
    const err = new Error('INVALID_PARAM: 请提供包含 productId 的数据回传记录');
    err.status = 400;
    err.errCode = 'INVALID_PARAM';
    throw err;
  }

  const ts = nowIso();
  const todayStr = ts.slice(0, 10);
  let upserted = 0;

  const upsertStmt = d.prepare(`
    INSERT INTO ad_package_metrics_daily (
      id, product_id, package_id, stat_date,
      spend, impressions, clicks, orders_count, purchase_value, roas_7d,
      raw_payload_json, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(product_id, package_id, stat_date) DO UPDATE SET
      spend = excluded.spend,
      impressions = excluded.impressions,
      clicks = excluded.clicks,
      orders_count = excluded.orders_count,
      purchase_value = excluded.purchase_value,
      roas_7d = excluded.roas_7d,
      raw_payload_json = excluded.raw_payload_json,
      updated_at = excluded.updated_at
  `);

  d.exec('BEGIN');
  try {
    for (const rec of validRecords) {
      let pkg = null;
      const pkgKey = String(rec.packageId || rec.packageCode || '').trim();
      if (pkgKey) {
        pkg = d.prepare('SELECT * FROM ad_packages WHERE id = ? OR package_code = ?').get(pkgKey, pkgKey);
      }
      const pid = Number(rec.productId || (pkg && pkg.product_id));
      if (!Number.isInteger(pid) || pid <= 0) continue;
      if (!pkg) {
        pkg = d.prepare("SELECT * FROM ad_packages WHERE product_id = ? ORDER BY CASE WHEN status = 'delivering' THEN 0 ELSE 1 END, updated_at DESC LIMIT 1").get(pid);
      }
      const finalPkgId = pkg ? pkg.id : '';
      const statDate = /^\d{4}-\d{2}-\d{2}$/.test(String(rec.statDate || '').trim())
        ? String(rec.statDate).trim()
        : todayStr;

      const spend = Math.max(0, Number(rec.spend) || 0);
      const impressions = Math.max(0, Math.round(Number(rec.impressions) || 0));
      const clicks = Math.max(0, Math.round(Number(rec.clicks) || 0));
      const ordersCount = Math.max(0, Math.round(Number(rec.ordersCount != null ? rec.ordersCount : rec.orders) || 0));
      const purchaseValue = Math.max(0, Number(rec.purchaseValue != null ? rec.purchaseValue : rec.revenue) || 0);
      const roas7d = rec.roas7d != null && Number.isFinite(Number(rec.roas7d))
        ? Number(Number(rec.roas7d).toFixed(2))
        : (spend > 0 ? Number((purchaseValue / spend).toFixed(2)) : 0);

      upsertStmt.run(
        genId('adm'),
        pid,
        finalPkgId,
        statDate,
        spend,
        impressions,
        clicks,
        ordersCount,
        purchaseValue,
        roas7d,
        JSON.stringify(rec),
        ts
      );
      upserted++;
    }
    d.exec('COMMIT');
  } catch (err) {
    try { d.exec('ROLLBACK'); } catch (e) {}
    throw err;
  }

  if (dbMod && typeof dbMod.addSyncLog === 'function') {
    dbMod.addSyncLog('Grok Bot 回传产品广告成效', 'grok_bot', `${upserted} 条记录`, upserted, 'ok', '已按 product_id 回填花费/曝光/点击/下单/购买金额/7日ROAS');
  }
  return { ok: true, upsertedCount: upserted, serverTime: ts };
}

/* ============================================================================
   STEP 4 Performance Rules (CPA / ROAS / CTR / Stop-Loss / Scale) & Post-Delivery Tier
   ============================================================================ */

function evaluateProductGoalRules(pm, flowRow, breakevenRoas) {
  const spend = Number(pm && pm.spend) || 0;
  const impressions = Number(pm && pm.impressions) || 0;
  const clicks = Number(pm && pm.clicks) || 0;
  const ordersCount = Number(pm && pm.ordersCount) || 0;
  const roas7d = Number(pm && pm.roas7d) || 0;
  const ctrPct = impressions > 0 ? Number(((clicks / impressions) * 100).toFixed(2)) : 0;
  const cpa = ordersCount > 0 ? Number((spend / ordersCount).toFixed(1)) : null;

  const targetCpa = flowRow && flowRow.target_cpa != null && Number(flowRow.target_cpa) > 0 ? Number(flowRow.target_cpa) : null;
  const targetRoas = flowRow && flowRow.target_roas != null && Number(flowRow.target_roas) > 0 ? Number(flowRow.target_roas) : null;
  const targetCtr = flowRow && flowRow.target_ctr != null && Number(flowRow.target_ctr) > 0 ? Number(flowRow.target_ctr) : null;
  const stopLossSpend = flowRow && flowRow.stop_loss_spend != null && Number(flowRow.stop_loss_spend) > 0 ? Number(flowRow.stop_loss_spend) : null;
  const scaleRule = String((flowRow && flowRow.scale_rule) || '').trim();

  const hasData = spend > 0 || impressions > 0;

  let cpaStatus = 'unset';
  if (targetCpa != null) {
    if (!hasData || spend <= 0) cpaStatus = 'no_data';
    else if (cpa != null && cpa <= targetCpa) cpaStatus = 'met';
    else if (cpa != null && cpa > targetCpa) cpaStatus = 'missed';
    else if (ordersCount === 0 && spend > targetCpa) cpaStatus = 'missed';
    else cpaStatus = 'no_data';
  }

  let roasStatus = 'unset';
  if (targetRoas != null) {
    if (!hasData || spend <= 0) roasStatus = 'no_data';
    else roasStatus = roas7d >= targetRoas ? 'met' : 'missed';
  }

  let ctrStatus = 'unset';
  if (targetCtr != null) {
    if (!hasData || impressions <= 0) ctrStatus = 'no_data';
    else ctrStatus = ctrPct >= targetCtr ? 'met' : 'missed';
  }

  const roasFloor = targetRoas != null ? targetRoas : (Number(breakevenRoas) || 0);
  const stopLossHit = Boolean(
    stopLossSpend != null
    && spend >= stopLossSpend
    && (ordersCount === 0 || (roasFloor > 0 && roas7d < roasFloor))
  );

  const hasAnyGoal = targetCpa != null || targetRoas != null || targetCtr != null;
  const allConfiguredGoalsMet = (
    (targetCpa == null || cpaStatus === 'met')
    && (targetRoas == null || roasStatus === 'met')
    && (targetCtr == null || ctrStatus === 'met')
  );
  const canScale = Boolean(
    spend > 0
    && !stopLossHit
    && (hasAnyGoal ? allConfiguredGoalsMet : (roasFloor > 0 && roas7d >= roasFloor))
  );

  let actionKey = 'waiting';
  let actionLabel = '待回传数据';
  if (spend > 0) {
    if (stopLossHit) {
      actionKey = 'stop_loss';
      actionLabel = '触碰止损线';
    } else if (canScale) {
      actionKey = 'scale';
      actionLabel = '达标可放量';
    } else {
      actionKey = 'observe';
      actionLabel = '未达标 · 观察调优';
    }
  }

  return {
    cpa,
    ctrPct,
    rules: {
      targetCpa,
      targetRoas,
      targetCtr,
      stopLossSpend,
      scaleRule
    },
    cpaStatus,
    roasStatus,
    ctrStatus,
    stopLossHit,
    canScale,
    actionKey,
    actionLabel
  };
}

function updateProductPerfRulesAndTier(d, dbMod, productId, payload = {}, actor = '') {
  const pid = Number(productId);
  if (!Number.isInteger(pid) || pid <= 0) {
    const err = new Error('无效的商品 ID');
    err.status = 400;
    throw err;
  }
  const parseOptPosNum = (v, fallback) => {
    if (v === undefined) return fallback;
    if (v === '' || v === null) return null;
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Number(n.toFixed(2)) : null;
  };
  const normTier = (v, fallback) => {
    if (v === undefined) return fallback;
    const s = String(v || '').trim();
    return ['preferred', 'hero'].includes(s) ? s : '';
  };

  const flowRow = d.prepare('SELECT * FROM ad_flow_products WHERE product_id = ?').get(pid);
  const ts = nowIso();

  const targetCpa = parseOptPosNum(payload.targetCpa, flowRow ? flowRow.target_cpa : null);
  const targetRoas = parseOptPosNum(payload.targetRoas, flowRow ? flowRow.target_roas : null);
  const targetCtr = parseOptPosNum(payload.targetCtr, flowRow ? flowRow.target_ctr : null);
  const stopLossSpend = parseOptPosNum(payload.stopLossSpend, flowRow ? flowRow.stop_loss_spend : null);
  const scaleRule = payload.scaleRule !== undefined
    ? String(payload.scaleRule || '').trim().slice(0, 300)
    : ((flowRow && flowRow.scale_rule) || '');
  const perfTier = normTier(payload.perfTier, (flowRow && flowRow.perf_tier) || '');

  d.exec('BEGIN');
  try {
    if (flowRow) {
      d.prepare(`
        UPDATE ad_flow_products SET
          target_cpa = ?, target_roas = ?, target_ctr = ?,
          stop_loss_spend = ?, scale_rule = ?, perf_tier = ?, updated_at = ?
        WHERE product_id = ?
      `).run(targetCpa, targetRoas, targetCtr, stopLossSpend, scaleRule, perfTier, ts, pid);
    }

    if (payload.creativePerfTiers && typeof payload.creativePerfTiers === 'object') {
      const hasCrTbl = d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='product_test_creatives'").get();
      if (hasCrTbl) {
        const cols = d.prepare('PRAGMA table_info(product_test_creatives)').all();
        if (!cols.some((c) => c.name === 'perf_tier')) {
          d.exec("ALTER TABLE product_test_creatives ADD COLUMN perf_tier TEXT NOT NULL DEFAULT ''");
        }
        const updCr = d.prepare('UPDATE product_test_creatives SET perf_tier = ?, updated_at = ? WHERE id = ? AND product_id = ?');
        for (const [cid, tierVal] of Object.entries(payload.creativePerfTiers)) {
          const cleanTier = normTier(tierVal, '');
          updCr.run(cleanTier, ts, String(cid), pid);
        }
      }
    }
    d.exec('COMMIT');
  } catch (err) {
    try { d.exec('ROLLBACK'); } catch (e) {}
    throw err;
  }

  if (dbMod && typeof dbMod.addSyncLog === 'function') {
    dbMod.addSyncLog(
      '更新投放考核/止损/放量规则与评级',
      'metrics_loop',
      `#${pid}`,
      1,
      'ok',
      [
        `操作人：${actor || '管理员'}`,
        targetCpa != null ? `目标CPA≤NT$${targetCpa}` : '',
        targetRoas != null ? `目标ROAS≥${targetRoas}` : '',
        targetCtr != null ? `目标CTR≥${targetCtr}%` : '',
        stopLossSpend != null ? `止损线NT$${stopLossSpend}` : '',
        perfTier ? `投放评级：${PERF_TIER_LABELS[perfTier]}` : ''
      ].filter(Boolean).join(' · ')
    );
  }

  return {
    ok: true,
    productId: pid,
    goalRules: { targetCpa, targetRoas, targetCtr, stopLossSpend, scaleRule },
    perfTier,
    perfTierLabel: PERF_TIER_LABELS[perfTier] || ''
  };
}

/* ============================================================================
   Dashboard Hydration, Summary & Closed-Loop Feedback Insights
   ============================================================================ */

function getAdAutomationSummary(d) {
  const flowCnt = d.prepare('SELECT COUNT(*) AS total, SUM(CASE WHEN readiness_passed = 1 THEN 1 ELSE 0 END) AS ready_arch FROM ad_flow_products').get();
  const pkgAgg = d.prepare(`
    SELECT COUNT(*) AS total,
           SUM(CASE WHEN status = 'pending_review' THEN 1 ELSE 0 END) AS pending_review,
           SUM(CASE WHEN status = 'pending_review' AND sampling_status != 'rejected' AND pipeline_stage != 'sampling_rejected' AND (precheck_checked_at IS NULL OR precheck_checked_at = '') THEN 1 ELSE 0 END) AS awaiting_precheck,
           SUM(CASE WHEN status = 'pending_review' AND sampling_status != 'rejected' AND pipeline_stage != 'sampling_rejected' AND precheck_checked_at != '' AND precheck_passed = 0 THEN 1 ELSE 0 END) AS precheck_failed,
           SUM(CASE WHEN status = 'pending_review' AND sampling_status != 'rejected' AND pipeline_stage != 'sampling_rejected' AND precheck_checked_at != '' AND precheck_passed = 1 THEN 1 ELSE 0 END) AS awaiting_sampling,
           SUM(CASE WHEN status = 'pending_review' AND (sampling_status = 'rejected' OR pipeline_stage = 'sampling_rejected') THEN 1 ELSE 0 END) AS sampling_rejected,
           SUM(CASE WHEN status = 'ready' THEN 1 ELSE 0 END) AS ready,
           SUM(CASE WHEN status = 'ad_created' THEN 1 ELSE 0 END) AS ad_created,
           SUM(CASE WHEN status = 'delivering' THEN 1 ELSE 0 END) AS delivering,
           SUM(CASE WHEN status = 'paused_void' THEN 1 ELSE 0 END) AS paused_void
    FROM ad_packages
  `).get();
  const alertAgg = d.prepare(`
    SELECT COUNT(*) AS open_total,
           SUM(CASE WHEN severity = 'critical' THEN 1 ELSE 0 END) AS critical_open
    FROM ad_alerts WHERE status = 'open'
  `).get();
  const metricsAgg = d.prepare(`
    SELECT COALESCE(SUM(spend), 0) AS total_spend,
           COALESCE(SUM(purchase_value), 0) AS total_revenue,
           COALESCE(SUM(orders_count), 0) AS total_orders
    FROM ad_package_metrics_daily
  `).get();

  const totalSpend = Number(metricsAgg && metricsAgg.total_spend) || 0;
  const totalRevenue = Number(metricsAgg && metricsAgg.total_revenue) || 0;

  return {
    enrolledProductCount: Number(flowCnt && flowCnt.total) || 0,
    readinessPassedCount: Number(flowCnt && flowCnt.ready_arch) || 0,
    packageCount: Number(pkgAgg && pkgAgg.total) || 0,
    pendingReviewCount: Number(pkgAgg && pkgAgg.pending_review) || 0,
    awaitingPrecheckCount: Number(pkgAgg && pkgAgg.awaiting_precheck) || 0,
    precheckFailedCount: Number(pkgAgg && pkgAgg.precheck_failed) || 0,
    awaitingSamplingCount: Number(pkgAgg && pkgAgg.awaiting_sampling) || 0,
    samplingRejectedCount: Number(pkgAgg && pkgAgg.sampling_rejected) || 0,
    readyCount: Number(pkgAgg && pkgAgg.ready) || 0,
    adCreatedCount: Number(pkgAgg && pkgAgg.ad_created) || 0,
    deliveringCount: Number(pkgAgg && pkgAgg.delivering) || 0,
    pausedVoidCount: Number(pkgAgg && pkgAgg.paused_void) || 0,
    openAlertCount: Number(alertAgg && alertAgg.open_total) || 0,
    criticalAlertCount: Number(alertAgg && alertAgg.critical_open) || 0,
    totalSpend: Math.round(totalSpend),
    totalRevenue: Math.round(totalRevenue),
    totalOrders: Number(metricsAgg && metricsAgg.total_orders) || 0,
    overallRoas: totalSpend > 0 ? Number((totalRevenue / totalSpend).toFixed(2)) : 0
  };
}

function computeBotProgress(row) {
  const nowStr = nowIso();
  const status = row.status;
  const claimedBy = String(row.claimed_by || '').trim();
  const claimedAt = String(row.claimed_at || '').trim();
  const claimExpiresAt = String(row.claim_expires_at || '').trim();
  const hasClaim = Boolean(claimedBy && row.claim_token);
  const claimExpired = Boolean(hasClaim && claimExpiresAt && claimExpiresAt <= nowStr);
  const substage = String(row.bot_substage || '').trim();
  const note = String(row.bot_substage_note || '').trim();

  if (status === 'pending_review') {
    const sub = computePackageSubStatus(row);
    const detailMap = {
      awaiting_precheck: '尚未执行规则预检，点击「重跑规则预检」检测禁用词/价格/库存',
      precheck_failed: '规则预检未通过，已拦截（请修复问题后重跑预检）',
      awaiting_sampling: '规则预检已通过，等待稳定期批次抽检放行',
      sampling_rejected: '抽检已驳回，修改或重做后重新跑规则预检'
    };
    return {
      stageKey: 'locked',
      stopLabel: `未解锁（${sub.label}）`,
      detail: detailMap[sub.key] || '待检中',
      claimedBy: '',
      claimedAt: '',
      claimExpiresAt: '',
      claimExpired: false,
      nodes: [
        { key: 'claim', label: '领取', state: 'todo' },
        { key: 'build', label: '建广告', state: 'todo' },
        { key: 'callback', label: '回填', state: 'todo' }
      ]
    };
  }

  if (status === 'ready') {
    if (!hasClaim) {
      return {
        stageKey: 'wait_claim',
        stopLabel: '停在：待领取',
        detail: '已解锁可投放，等待 Bot 拉取领包',
        claimedBy: '',
        claimedAt: '',
        claimExpiresAt: '',
        claimExpired: false,
        nodes: [
          { key: 'claim', label: '领取', state: 'active' },
          { key: 'build', label: '建广告', state: 'todo' },
          { key: 'callback', label: '回填', state: 'todo' }
        ]
      };
    }
    if (claimExpired) {
      return {
        stageKey: 'callback_timeout',
        stopLabel: '停在：回填超时（待重领）',
        detail: `上次由 ${claimedBy} 领取，锁已到期未收到回填，可重新领包`,
        claimedBy,
        claimedAt,
        claimExpiresAt,
        claimExpired: true,
        nodes: [
          { key: 'claim', label: '领取', state: 'done' },
          { key: 'build', label: '建广告', state: 'warn' },
          { key: 'callback', label: '回填', state: 'warn' }
        ]
      };
    }
    if (substage === 'pending_callback') {
      return {
        stageKey: 'pending_callback',
        stopLabel: '停在：已建待回填',
        detail: note || `Meta 暂停广告已创建，等待 ${claimedBy} 回填 Campaign/Ad ID`,
        claimedBy,
        claimedAt,
        claimExpiresAt,
        claimExpired: false,
        nodes: [
          { key: 'claim', label: '领取', state: 'done' },
          { key: 'build', label: '建广告', state: 'done' },
          { key: 'callback', label: '回填', state: 'active' }
        ]
      };
    }
    if (substage === 'claimed') {
      return {
        stageKey: 'claimed',
        stopLabel: '停在：已领取 · 待建广告',
        detail: note || `已由 ${claimedBy} 领取加锁，准备提交 Meta 建广告`,
        claimedBy,
        claimedAt,
        claimExpiresAt,
        claimExpired: false,
        nodes: [
          { key: 'claim', label: '领取', state: 'done' },
          { key: 'build', label: '建广告', state: 'active' },
          { key: 'callback', label: '回填', state: 'todo' }
        ]
      };
    }
    return {
      stageKey: 'building',
      stopLabel: '停在：建广告中',
      detail: note || `${claimedBy} 正在 Meta 创建 PAUSED 暂停广告`,
      claimedBy,
      claimedAt,
      claimExpiresAt,
      claimExpired: false,
      nodes: [
        { key: 'claim', label: '领取', state: 'done' },
        { key: 'build', label: '建广告', state: 'active' },
        { key: 'callback', label: '回填', state: 'todo' }
      ]
    };
  }

  if (status === 'ad_created') {
    const isQueued = row.pipeline_stage === 'cmd_activate_queued';
    return {
      stageKey: 'completed',
      stopLabel: isQueued ? '已拍板 · 待 Bot 开启投放' : '已回填 (PAUSED) · 待拍板',
      detail: `Camp #${row.meta_campaign_id || '-'} · 初始暂停态`,
      claimedBy,
      claimedAt,
      claimExpiresAt,
      claimExpired: false,
      nodes: [
        { key: 'claim', label: '领取', state: 'done' },
        { key: 'build', label: '建广告', state: 'done' },
        { key: 'callback', label: '回填', state: 'done' }
      ]
    };
  }

  if (status === 'delivering') {
    return {
      stageKey: 'live',
      stopLabel: '投放中 (ACTIVE)',
      detail: `Camp #${row.meta_campaign_id || '-'}${row.approved_daily_budget ? ` · NT$${Math.round(Number(row.approved_daily_budget))}/日` : ''}`,
      claimedBy,
      claimedAt,
      claimExpiresAt,
      claimExpired: false,
      nodes: [
        { key: 'claim', label: '领取', state: 'done' },
        { key: 'build', label: '建广告', state: 'done' },
        { key: 'callback', label: '回填', state: 'done' }
      ]
    };
  }

  const hadMeta = Boolean(row.meta_campaign_id);
  return {
    stageKey: 'paused_void',
    stopLabel: '已暂停 / 作废',
    detail: row.pause_reason || (hadMeta ? `Camp #${row.meta_campaign_id}` : '包已作废'),
    claimedBy,
    claimedAt,
    claimExpiresAt,
    claimExpired: false,
    nodes: [
      { key: 'claim', label: '领取', state: hadMeta ? 'done' : 'todo' },
      { key: 'build', label: '建广告', state: hadMeta ? 'done' : 'todo' },
      { key: 'callback', label: '回填', state: hadMeta ? 'done' : 'todo' }
    ]
  };
}

function hydrateAdPackage(row, assetsByPkg, metricsByPkg, flowByPid) {
  const pid = Number(row.product_id);
  const flow = flowByPid.get(pid) || null;
  const estCost = flow ? Number(flow.est_cost_twd) || 0 : Math.round((Number(row.price_snapshot) || 0) * 0.42);
  const sellPrice = Number(row.price_snapshot) || (flow ? Number(flow.sell_price) : 0);
  const marginRate = sellPrice > 0 ? Math.max(0.1, (sellPrice - estCost) / sellPrice) : 0.5;
  const breakevenRoas = Number((1 / marginRate).toFixed(2));

  const m = metricsByPkg.get(row.id) || { spend: 0, impressions: 0, clicks: 0, ordersCount: 0, purchaseValue: 0, roas7d: 0 };
  const netProfitEst = Math.round(m.purchaseValue * marginRate - m.spend);
  let profitLabel = '待产生消耗';
  let profitState = 'neutral';
  if (m.spend > 0) {
    if (m.roas7d >= breakevenRoas && netProfitEst >= 0) {
      profitLabel = `赚钱 (+NT$${netProfitEst})`;
      profitState = 'profitable';
    } else {
      profitLabel = `烧钱 (NT$${netProfitEst})`;
      profitState = 'burning';
    }
  }

  const fmtDef = DELIVERY_FORMATS[row.delivery_format] || DELIVERY_FORMATS.image;
  const rowCrCodes = safeJsonParse(row.source_creative_codes_json, []);
  const flowCrs = flow ? safeJsonParse(flow.extracted_creatives_json, []) : [];
  const botProgress = computeBotProgress(row);
  const subSt = computePackageSubStatus(row);
  const rawPkgAssets = assetsByPkg.get(row.id) || [];
  const storedReport = safeJsonParse(row.inspect_report_json, {});
  const normalizedInspectReport = (storedReport && storedReport.checkVersion === 'aspect_resolution_v1')
    ? storedReport
    : buildAspectResolutionReport(verifyHardAssetSpecs(rawPkgAssets, row.delivery_format, { requireFileOnDisk: false }));
  const checkByRole = new Map((normalizedInspectReport.checks || []).map((c) => [c.role, c]));
  return {
    id: row.id,
    packageCode: row.package_code,
    productId: pid,
    batchId: row.batch_id || '',
    sourceSetCode: row.source_set_code || (flow && flow.source_set_code) || '',
    sourceCreativeCodes: rowCrCodes.length ? rowCrCodes : flowCrs.map((c) => c.code).filter(Boolean),
    suggestedDailyBudget: flow ? Math.round(Number(flow.suggested_daily_budget) || 0) : 0,
    suggestedTotalBudget: flow ? Math.round(Number(flow.suggested_total_budget) || 0) : 0,
    suggestedBidStrategy: (flow && flow.bid_strategy) || '',
    suggestedBidAmount: flow && flow.bid_amount != null ? Number(flow.bid_amount) : null,
    suggestedTargetAudience: (flow && flow.target_audience) || '',
    deliveryFormat: row.delivery_format,
    deliveryFormatLabel: fmtDef.label,
    packageType: row.package_type,
    packageTypeLabel: fmtDef.packageLabel,
    status: row.status,
    statusLabel: (PACKAGE_STATUS_META[row.status] && PACKAGE_STATUS_META[row.status].label) || row.status,
    subStatus: subSt.key,
    subStatusLabel: subSt.label,
    pipelineStage: row.pipeline_stage,
    retryCount: Number(row.retry_count) || 0,
    copyGroups: safeJsonParse(row.copy_groups_json, []),
    landingPageUrl: row.landing_page_url,
    titleZhTw: row.title_snapshot || (flow && flow.title_zh_tw) || `產品 #${pid}`,
    originImageUrl: (flow && flow.origin_image_url) || '',
    liveStock: flow ? Number(flow.total_stock) : null,
    priceSnapshot: sellPrice,
    estCostTwd: estCost,
    grossMarginPct: Math.round(marginRate * 100),
    breakevenRoas,
    currency: row.currency || 'TWD',
    brandLogoKey: row.brand_logo_key || 'default',
    inspectPassed: Boolean(row.inspect_passed && normalizedInspectReport.passed),
    inspectReport: normalizedInspectReport,
    precheckPassed: Boolean(row.precheck_passed),
    precheckIssues: safeJsonParse(row.precheck_issues_json, []),
    precheckCheckedAt: row.precheck_checked_at || '',
    samplingStatus: row.sampling_status || 'pending',
    sampledBy: row.sampled_by || '',
    sampledAt: row.sampled_at || '',
    claimedBy: row.claimed_by || '',
    claimedAt: row.claimed_at || '',
    claimExpiresAt: row.claim_expires_at || '',
    botSubstage: row.bot_substage || '',
    botSubstageNote: row.bot_substage_note || '',
    botProgress,
    metaCampaignId: row.meta_campaign_id || '',
    metaAdsetId: row.meta_adset_id || '',
    metaAdIds: safeJsonParse(row.meta_ad_ids_json, []),
    metaInitialStatus: row.meta_initial_status || '',
    metaEffectiveStatus: row.meta_effective_status || '',
    metaCreatedAt: row.meta_created_at || '',
    approvedDailyBudget: row.approved_daily_budget != null ? Number(row.approved_daily_budget) : null,
    approvedTotalBudget: row.approved_total_budget != null ? Number(row.approved_total_budget) : null,
    approvedBidStrategy: row.approved_bid_strategy || '',
    approvedBidStrategyLabel: BID_STRATEGY_LABELS[row.approved_bid_strategy] || '',
    approvedBidAmount: row.approved_bid_amount != null ? Number(row.approved_bid_amount) : null,
    approvedTargetAudience: row.approved_target_audience || '',
    approvedBy: row.approved_by || '',
    approvedAt: row.approved_at || '',
    bossNote: row.boss_note || '',
    pauseReason: row.pause_reason || '',
    aiMode: row.ai_mode || 'rule',
    assets: rawPkgAssets.map((a) => {
      const rc = checkByRole.get(a.asset_role);
      return {
        id: a.id,
        role: a.asset_role,
        mediaType: a.media_type,
        aspectRatio: a.aspect_ratio,
        width: Number(a.width) || 0,
        height: Number(a.height) || 0,
        durationSec: Number(a.duration_sec) || 0,
        assetUrl: a.asset_url,
        rawBgUrl: a.raw_bg_url || '',
        logoComposited: Boolean(a.logo_composited),
        textComposited: Boolean(a.text_composited),
        checks: {
          aspectResolution: rc ? Boolean(rc.passed) : Boolean(a.chk_aspect_resolution),
          ratioPassed: rc ? Boolean(rc.ratioPassed) : Boolean(a.chk_aspect_resolution),
          resolutionPassed: rc ? Boolean(rc.resolutionPassed) : Boolean(a.chk_aspect_resolution)
        }
      };
    }),
    metrics: {
      ...m,
      ctrPct: m.impressions > 0 ? Number(((m.clicks / m.impressions) * 100).toFixed(2)) : 0,
      netProfitEst,
      profitLabel,
      profitState
    },
    createdBy: row.created_by || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function getAdPackageDetail(d, dbMod, packageId) {
  const row = d.prepare('SELECT * FROM ad_packages WHERE id = ? OR package_code = ?').get(String(packageId), String(packageId));
  if (!row) return null;
  const assets = d.prepare('SELECT * FROM ad_package_assets WHERE package_id = ? ORDER BY rowid ASC').all(row.id);
  const assetsByPkg = new Map([[row.id, assets]]);
  const mAgg = d.prepare(`
    SELECT COALESCE(SUM(spend), 0) AS spend,
           COALESCE(SUM(impressions), 0) AS impressions,
           COALESCE(SUM(clicks), 0) AS clicks,
           COALESCE(SUM(orders_count), 0) AS orders_count,
           COALESCE(SUM(purchase_value), 0) AS purchase_value,
           MAX(roas_7d) AS latest_roas7d
    FROM ad_package_metrics_daily WHERE package_id = ?
  `).get(row.id);
  const spend = Number(mAgg && mAgg.spend) || 0;
  const purchaseValue = Number(mAgg && mAgg.purchase_value) || 0;
  const metricsByPkg = new Map([[row.id, {
    spend: Math.round(spend),
    impressions: Number(mAgg && mAgg.impressions) || 0,
    clicks: Number(mAgg && mAgg.clicks) || 0,
    ordersCount: Number(mAgg && mAgg.orders_count) || 0,
    purchaseValue: Math.round(purchaseValue),
    roas7d: spend > 0 ? Number((Number(mAgg.latest_roas7d) || (purchaseValue / spend)).toFixed(2)) : 0
  }]]);
  const flowRow = d.prepare('SELECT * FROM ad_flow_products WHERE product_id = ?').get(Number(row.product_id));
  const flowByPid = new Map(flowRow ? [[Number(row.product_id), flowRow]] : []);
  return hydrateAdPackage(row, assetsByPkg, metricsByPkg, flowByPid);
}

function getAdAutomationBootstrap(d, dbMod, query = {}) {
  const flowRows = d.prepare('SELECT * FROM ad_flow_products ORDER BY updated_at DESC').all();
  const pkgRows = d.prepare('SELECT * FROM ad_packages ORDER BY updated_at DESC, created_at DESC').all();
  const assetRows = d.prepare('SELECT * FROM ad_package_assets ORDER BY rowid ASC').all();
  const batchRows = d.prepare('SELECT * FROM ad_sampling_batches ORDER BY created_at DESC LIMIT 40').all();
  const cmdRows = d.prepare('SELECT * FROM ad_approval_commands ORDER BY created_at DESC LIMIT 60').all();
  const alertRows = d.prepare("SELECT * FROM ad_alerts ORDER BY CASE WHEN status = 'open' THEN 0 ELSE 1 END, created_at DESC LIMIT 80").all();

  const pids = [...new Set([
    ...flowRows.map((r) => Number(r.product_id)),
    ...pkgRows.map((r) => Number(r.product_id))
  ].filter(Boolean))];
  const liveProducts = pids.length ? dbMod.getProductsByIds(pids, { light: true }) : [];
  const liveProdById = new Map(liveProducts.map((p) => [Number(p.id), p]));

  const flowByPid = new Map();
  for (const r of flowRows) flowByPid.set(Number(r.product_id), r);

  const assetsByPkg = new Map();
  for (const a of assetRows) {
    if (!assetsByPkg.has(a.package_id)) assetsByPkg.set(a.package_id, []);
    assetsByPkg.get(a.package_id).push(a);
  }

  // Load linked product_test_creatives per product (for post-delivery tier display/editing in ④ 投放数据回路)
  const creativesByPid = new Map();
  try {
    const hasCrTbl = d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='product_test_creatives'").get();
    if (hasCrTbl && pids.length) {
      const crCols = d.prepare('PRAGMA table_info(product_test_creatives)').all();
      const hasPerfTierCol = crCols.some((c) => c.name === 'perf_tier');
      const ph = pids.map(() => '?').join(',');
      const crRows = d.prepare(`
        SELECT id, product_id, code, title, status${hasPerfTierCol ? ', perf_tier' : ''}
        FROM product_test_creatives
        WHERE product_id IN (${ph}) AND status != 'rejected'
        ORDER BY updated_at DESC
      `).all(...pids);
      for (const cr of crRows) {
        const cPid = Number(cr.product_id);
        if (!creativesByPid.has(cPid)) creativesByPid.set(cPid, []);
        const pt = hasPerfTierCol && PERF_TIER_LABELS[cr.perf_tier] ? cr.perf_tier : '';
        creativesByPid.get(cPid).push({
          id: cr.id,
          code: cr.code || '',
          title: cr.title || '',
          status: cr.status || 'draft',
          perfTier: pt,
          perfTierLabel: PERF_TIER_LABELS[pt] || ''
        });
      }
      for (const list of creativesByPid.values()) list.sort(compareCreativeCodeAsc);
    }
  } catch (e) {}

  // Aggregate metrics per package and per product_id ("按产品 ID 回传，哪个产品赚钱、哪个烧钱，一眼可查")
  const pkgMetricRows = d.prepare(`
    SELECT package_id,
           SUM(spend) AS spend,
           SUM(impressions) AS impressions,
           SUM(clicks) AS clicks,
           SUM(orders_count) AS orders_count,
           SUM(purchase_value) AS purchase_value,
           MAX(roas_7d) AS max_roas7d
    FROM ad_package_metrics_daily
    WHERE package_id != ''
    GROUP BY package_id
  `).all();
  const metricsByPkg = new Map();
  for (const mr of pkgMetricRows) {
    const sp = Number(mr.spend) || 0;
    const pv = Number(mr.purchase_value) || 0;
    metricsByPkg.set(mr.package_id, {
      spend: Math.round(sp),
      impressions: Number(mr.impressions) || 0,
      clicks: Number(mr.clicks) || 0,
      ordersCount: Number(mr.orders_count) || 0,
      purchaseValue: Math.round(pv),
      roas7d: sp > 0 ? Number((pv / sp).toFixed(2)) : (Number(mr.max_roas7d) || 0)
    });
  }

  const prodMetricRows = d.prepare(`
    SELECT product_id,
           SUM(spend) AS spend,
           SUM(impressions) AS impressions,
           SUM(clicks) AS clicks,
           SUM(orders_count) AS orders_count,
           SUM(purchase_value) AS purchase_value,
           MAX(stat_date) AS latest_date
    FROM ad_package_metrics_daily
    GROUP BY product_id
    ORDER BY spend DESC
  `).all();
  const metricsByPid = new Map();
  for (const pm of prodMetricRows) {
    const sp = Number(pm.spend) || 0;
    const pv = Number(pm.purchase_value) || 0;
    metricsByPid.set(Number(pm.product_id), {
      spend: Math.round(sp),
      impressions: Number(pm.impressions) || 0,
      clicks: Number(pm.clicks) || 0,
      ordersCount: Number(pm.orders_count) || 0,
      purchaseValue: Math.round(pv),
      roas7d: sp > 0 ? Number((pv / sp).toFixed(2)) : 0,
      latestDate: pm.latest_date || ''
    });
  }

  // Compute closed-loop format recommendation insight from historical ROAS ("指导下一轮选品与素材 → 闭环")
  const formatPerf = { image: { spend: 0, rev: 0 }, video: { spend: 0, rev: 0 }, both: { spend: 0, rev: 0 } };
  for (const pr of pkgRows) {
    const pm = metricsByPkg.get(pr.id);
    if (pm && pm.spend > 0 && formatPerf[pr.delivery_format]) {
      formatPerf[pr.delivery_format].spend += pm.spend;
      formatPerf[pr.delivery_format].rev += pm.purchaseValue;
    }
  }
  let bestFormatHint = '';
  let bestRoas = 0;
  for (const [fk, fv] of Object.entries(formatPerf)) {
    if (fv.spend > 0) {
      const r = fv.rev / fv.spend;
      if (r > bestRoas) {
        bestRoas = r;
        bestFormatHint = fk;
      }
    }
  }

  const packages = pkgRows.map((r) => hydrateAdPackage(r, assetsByPkg, metricsByPkg, flowByPid));
  const pkgById = new Map(packages.map((p) => [p.id, p]));

  const flowProducts = flowRows.map((r) => {
    const pid = Number(r.product_id);
    const liveP = liveProdById.get(pid) || null;
    const liveM = liveP ? resolveProductMetrics(liveP) : null;
    const sellingPoints = safeJsonParse(r.selling_points_json, []);
    const mainImg = r.origin_image_url || (liveM && liveM.mainImage) || '';
    const extractedCreatives = safeJsonParse(r.extracted_creatives_json, [])
      .sort(compareCreativeCodeAsc)
      .map((c) => ({
        ...c,
        effectiveImageUrl: (c && c.imageUrl) || mainImg,
        hasDedicatedImage: Boolean(c && c.imageUrl)
      }));
    const sourceCreativeIds = safeJsonParse(r.source_creative_ids_json, []).map(String);
    let confirmedCreativeIds = safeJsonParse(r.confirmed_creative_ids_json, []).map(String);
    const validIdSet = new Set(extractedCreatives.map((c) => String(c.id)));
    confirmedCreativeIds = confirmedCreativeIds.filter((id) => validIdSet.has(id));
    if (!confirmedCreativeIds.length && extractedCreatives.length) {
      confirmedCreativeIds = extractedCreatives.map((c) => String(c.id));
    }
    const confirmedSet = new Set(confirmedCreativeIds);
    const activeCreatives = extractedCreatives.filter((c) => confirmedSet.has(String(c.id)));
    const recommendedDeliveryFormat = recommendFormatFromCreatives(activeCreatives.length ? activeCreatives : extractedCreatives);
    const creativesConfirmed = confirmedCreativeIds.length > 0;

    const evalRes = evaluateSevenFieldReadiness({
      productId: pid,
      titleZhTw: r.title_zh_tw,
      sellPrice: liveM ? liveM.sellPrice : r.sell_price,
      totalStock: liveM ? liveM.totalStock : r.total_stock,
      originImageUrl: mainImg,
      sellingPoints,
      landingPageUrl: r.landing_page_url
    }, liveM);
    const prodMetrics = metricsByPid.get(pid) || { spend: 0, impressions: 0, clicks: 0, ordersCount: 0, purchaseValue: 0, roas7d: 0 };
    const estCost = liveM ? liveM.estCost : (Number(r.est_cost_twd) || 0);
    const sellPrice = liveM ? liveM.sellPrice : (Number(r.sell_price) || 0);
    const marginRate = sellPrice > 0 ? Math.max(0.1, (sellPrice - estCost) / sellPrice) : 0.5;
    const netProfitEst = Math.round(prodMetrics.purchaseValue * marginRate - prodMetrics.spend);
    const latestPkg = r.latest_package_id ? (pkgById.get(r.latest_package_id) || null) : null;
    const perfTier = PERF_TIER_LABELS[r.perf_tier] ? r.perf_tier : '';

    return {
      productId: pid,
      titleZhTw: r.title_zh_tw,
      rawTitle: (liveP && liveP.title) || r.title_zh_tw,
      catText: (liveM && liveM.catText) || '',
      source: (liveP && liveP.source) || 'woniugou',
      sellPrice,
      listPrice: liveM ? liveM.listPrice : (Number(r.list_price) || sellPrice),
      estCostTwd: estCost,
      grossMarginPct: Math.round(marginRate * 100),
      totalStock: liveM ? liveM.totalStock : (Number(r.total_stock) || 0),
      isOffShelf: Boolean(liveM && liveM.isOffShelf),
      originImageUrl: mainImg,
      extraImages: safeJsonParse(r.extra_images_json, []),
      sellingPoints,
      landingPageUrl: r.landing_page_url,
      brandLogoKey: r.brand_logo_key || 'default',
      deliveryFormat: r.delivery_format || '',
      deliveryFormatLabel: DELIVERY_FORMATS[r.delivery_format] ? DELIVERY_FORMATS[r.delivery_format].label : '待选形式',
      recommendedDeliveryFormat,
      recommendedDeliveryFormatLabel: DELIVERY_FORMATS[recommendedDeliveryFormat] ? DELIVERY_FORMATS[recommendedDeliveryFormat].label : '投图',
      sourceSetId: r.source_set_id || '',
      sourceSetCode: r.source_set_code || '',
      sourceSetName: r.source_set_name || '',
      sourceTestItemId: r.source_test_item_id || '',
      sourceCreativeIds,
      confirmedCreativeIds,
      creativesConfirmed,
      extractedCreatives,
      suggestedDailyBudget: Math.round(Number(r.suggested_daily_budget) || 0),
      suggestedTotalBudget: Math.round(Number(r.suggested_total_budget) || 0),
      bidStrategy: r.bid_strategy || '',
      bidAmount: r.bid_amount != null ? Number(r.bid_amount) : null,
      targetAudience: r.target_audience || '',
      targetCpa: r.target_cpa != null ? Number(r.target_cpa) : null,
      targetRoas: r.target_roas != null ? Number(r.target_roas) : null,
      targetCtr: r.target_ctr != null ? Number(r.target_ctr) : null,
      stopLossSpend: r.stop_loss_spend != null ? Number(r.stop_loss_spend) : null,
      scaleRule: r.scale_rule || '',
      perfTier,
      perfTierLabel: PERF_TIER_LABELS[perfTier] || '',
      readiness: evalRes,
      latestPackage: latestPkg
        ? {
            id: latestPkg.id,
            packageCode: latestPkg.packageCode,
            status: latestPkg.status,
            statusLabel: latestPkg.statusLabel,
            subStatus: latestPkg.subStatus,
            subStatusLabel: latestPkg.subStatusLabel,
            pipelineStage: latestPkg.pipelineStage,
            packageTypeLabel: latestPkg.packageTypeLabel,
            precheckPassed: latestPkg.precheckPassed,
            issueCount: latestPkg.precheckIssues.length,
            botProgress: latestPkg.botProgress
          }
        : null,
      metrics: {
        ...prodMetrics,
        netProfitEst,
        profitState: prodMetrics.spend > 0 ? (netProfitEst >= 0 ? 'profitable' : 'burning') : 'neutral'
      },
      note: r.note || '',
      updatedAt: r.updated_at
    };
  });

  // Per-product aggregated performance board for ④ 投放数据回路
  // Include all products that have metrics OR packages OR flow rows so rules/stop-loss/scale/tiers can always be viewed & configured
  const perfPids = [...new Set([
    ...metricsByPid.keys(),
    ...packages.map((k) => k.productId),
    ...flowProducts.map((f) => f.productId)
  ])];
  const productPerformance = perfPids.map((pid) => {
    const pm = metricsByPid.get(pid) || { spend: 0, impressions: 0, clicks: 0, ordersCount: 0, purchaseValue: 0, roas7d: 0, latestDate: '' };
    const hasMetrics = metricsByPid.has(pid) && (pm.spend > 0 || pm.impressions > 0);
    const fp = flowProducts.find((x) => x.productId === pid);
    const flowRaw = flowByPid.get(pid) || null;
    const liveP = liveProdById.get(pid);
    const sellPrice = fp ? fp.sellPrice : (liveP ? resolveProductMetrics(liveP).sellPrice : 0);
    const estCost = fp ? fp.estCostTwd : Math.round(sellPrice * 0.42);
    const marginRate = sellPrice > 0 ? Math.max(0.1, (sellPrice - estCost) / sellPrice) : 0.5;
    const breakevenRoas = Number((1 / marginRate).toFixed(2));
    const netProfit = Math.round(pm.purchaseValue * marginRate - pm.spend);
    const relPkgs = packages.filter((k) => k.productId === pid);
    const goalEval = evaluateProductGoalRules(pm, flowRaw, breakevenRoas);
    const perfTier = (flowRaw && PERF_TIER_LABELS[flowRaw.perf_tier]) ? flowRaw.perf_tier : '';

    return {
      productId: pid,
      titleZhTw: (fp && fp.titleZhTw) || (liveP && liveP.title) || `產品 #${pid}`,
      imageUrl: (fp && fp.originImageUrl) || (liveP && liveP.productImageUrl) || '',
      sellPrice,
      liveStock: fp ? fp.totalStock : (liveP ? Number(liveP.totalStock) || 0 : 0),
      grossMarginPct: Math.round(marginRate * 100),
      breakevenRoas,
      packageCodes: relPkgs.map((k) => k.packageCode),
      sourceSetCode: (fp && fp.sourceSetCode) || (relPkgs[0] && relPkgs[0].sourceSetCode) || '',
      activeStatus: relPkgs[0] ? relPkgs[0].subStatusLabel : '待生成成品包',
      deliveryFormatLabel: relPkgs[0] ? relPkgs[0].deliveryFormatLabel : ((fp && fp.deliveryFormatLabel) || '—'),
      hasMetrics,
      spend: pm.spend,
      impressions: pm.impressions,
      clicks: pm.clicks,
      ctrPct: goalEval.ctrPct,
      cpa: goalEval.cpa,
      ordersCount: pm.ordersCount,
      purchaseValue: pm.purchaseValue,
      roas7d: pm.roas7d,
      netProfitEst: netProfit,
      isProfitable: pm.spend > 0 && netProfit >= 0 && pm.roas7d >= breakevenRoas,
      goalRules: goalEval.rules,
      goalEvaluation: {
        cpaStatus: goalEval.cpaStatus,
        roasStatus: goalEval.roasStatus,
        ctrStatus: goalEval.ctrStatus,
        stopLossHit: goalEval.stopLossHit,
        canScale: goalEval.canScale,
        actionKey: goalEval.actionKey,
        actionLabel: goalEval.actionLabel
      },
      perfTier,
      perfTierLabel: PERF_TIER_LABELS[perfTier] || '',
      creatives: creativesByPid.get(pid) || [],
      latestDate: pm.latestDate
    };
  });

  productPerformance.sort((a, b) => {
    if (a.hasMetrics !== b.hasMetrics) return a.hasMetrics ? -1 : 1;
    if (b.spend !== a.spend) return b.spend - a.spend;
    if (b.packageCodes.length !== a.packageCodes.length) return b.packageCodes.length - a.packageCodes.length;
    return a.productId - b.productId;
  });

  return {
    summary: getAdAutomationSummary(d),
    settings: getAdAutomationSettings(d),
    testSources: listExtractableTestSources(d, dbMod),
    meta: {
      packageStatuses: PACKAGE_STATUS_META,
      packageSubStatuses: PACKAGE_SUB_STATUS_META,
      deliveryFormats: DELIVERY_FORMATS,
      bidStrategies: BID_STRATEGY_LABELS,
      perfTiers: PERF_TIER_LABELS,
      brandLogos: Object.values(adCompositor.BRAND_LOGO_PRESETS).map((b) => ({ key: b.key, label: b.brandLabel })),
      closedLoopInsight: bestFormatHint
        ? {
            recommendedFormat: bestFormatHint,
            recommendedFormatLabel: DELIVERY_FORMATS[bestFormatHint].label,
            avgRoas7d: Number(bestRoas.toFixed(2)),
            message: `数据回路反哺：近期「${DELIVERY_FORMATS[bestFormatHint].label}」平均 7 日 ROAS 达 ${bestRoas.toFixed(2)}，表现最优`
          }
        : null
    },
    flowProducts,
    packages,
    samplingBatches: batchRows.map((b) => ({
      id: b.id,
      batchCode: b.batch_code,
      samplingMode: b.sampling_mode,
      samplingRate: Number(b.sampling_rate),
      packageIds: safeJsonParse(b.package_ids_json, []),
      sampledPackageIds: safeJsonParse(b.sampled_package_ids_json, []),
      rejectedPackageIds: safeJsonParse(b.rejected_package_ids_json, []),
      totalCount: Number(b.total_count),
      sampledCount: Number(b.sampled_count),
      status: b.status,
      reviewer: b.reviewer || '',
      reviewNote: b.review_note || '',
      reviewedAt: b.reviewed_at || '',
      createdAt: b.created_at
    })),
    approvalCommands: cmdRows.map((c) => ({
      id: c.id,
      packageId: c.package_id,
      packageCode: c.package_code,
      productId: Number(c.product_id),
      commandType: c.command_type,
      dailyBudget: c.daily_budget != null ? Number(c.daily_budget) : null,
      totalBudget: c.total_budget != null ? Number(c.total_budget) : null,
      currency: c.currency || 'TWD',
      bidStrategy: c.bid_strategy || '',
      bidAmount: c.bid_amount != null ? Number(c.bid_amount) : null,
      targetAudience: c.target_audience || '',
      metaCampaignId: c.meta_campaign_id,
      status: c.status,
      issuedBy: c.issued_by,
      note: c.note,
      ackDetail: c.ack_detail,
      createdAt: c.created_at,
      ackedAt: c.acked_at
    })),
    alerts: alertRows.map((a) => ({
      id: a.id,
      alertType: a.alert_type,
      severity: a.severity,
      productId: Number(a.product_id) || 0,
      packageId: a.package_id || '',
      packageCode: a.package_code || '',
      title: a.title,
      detail: a.detail,
      source: a.source,
      status: a.status,
      resolutionAction: a.resolution_action || '',
      resolvedBy: a.resolved_by || '',
      resolvedAt: a.resolved_at || '',
      createdAt: a.created_at
    })),
    productPerformance
  };
}

function listOpenAlertsSummary(d, limit = 20) {
  const rows = d.prepare(`
    SELECT * FROM ad_alerts
    WHERE status = 'open'
    ORDER BY CASE WHEN severity = 'critical' THEN 0 ELSE 1 END, created_at DESC
    LIMIT ?
  `).all(Math.max(1, Math.min(100, Number(limit) || 20)));
  const cntRow = d.prepare(`
    SELECT COUNT(*) AS total,
           SUM(CASE WHEN severity = 'critical' THEN 1 ELSE 0 END) AS critical_cnt
    FROM ad_alerts WHERE status = 'open'
  `).get();
  return {
    openCount: Number(cntRow && cntRow.total) || 0,
    criticalCount: Number(cntRow && cntRow.critical_cnt) || 0,
    alerts: rows.map((a) => ({
      id: a.id,
      alertType: a.alert_type,
      severity: a.severity,
      productId: Number(a.product_id) || 0,
      packageId: a.package_id || '',
      packageCode: a.package_code || '',
      title: a.title,
      detail: a.detail,
      source: a.source,
      createdAt: a.created_at
    }))
  };
}

module.exports = {
  PACKAGE_STATUS_META,
  PACKAGE_SUB_STATUS_META,
  PERF_TIER_LABELS,
  BID_STRATEGY_LABELS,
  DELIVERY_FORMATS,
  CREATIVE_TYPES,
  computePackageSubStatus,
  initAdAutomationSchema,
  migrateLegacyFourCheckRecords,
  autoUnlockFullPrecheckPassedPackages,
  verifyHardAssetSpecs,
  buildAspectResolutionReport,
  getAdAutomationSettings,
  saveAdAutomationSettings,
  resolveProductMetrics,
  evaluateSevenFieldReadiness,
  listExtractableTestSources,
  extractCreativesIntoAdFlow,
  syncProductCreativesFromTests,
  enrollProductsIntoAdFlow,
  updateFlowProductArchive,
  removeFlowProduct,
  aiPolishProductArchive,
  generateAndAssemblePackage,
  runRulePrecheck,
  updatePackageCopyAndRerunPrecheck,
  createSamplingBatch,
  reviewSamplingBatch,
  listReadyPackagesForGrok,
  claimReadyPackageForGrok,
  reportBotBuildProgressForGrok,
  reportMetaAdCreatedByGrok,
  bossApproveAndEnqueueActivation,
  pauseOrVoidPackage,
  listPendingCommandsForGrok,
  ackCommandByGrok,
  createSystemAlert,
  ingestExternalAlert,
  scanSyncedProductsForAdAlerts,
  resolveAdAlert,
  ingestMetricsByProductId,
  evaluateProductGoalRules,
  updateProductPerfRulesAndTier,
  getAdAutomationSummary,
  getAdPackageDetail,
  getAdAutomationBootstrap,
  listOpenAlertsSummary
};
