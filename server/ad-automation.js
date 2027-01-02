'use strict';

const crypto = require('crypto');

/* ============================================================================
   逛逛运动 / 逛逛海淘 · 广告自动化流转模块（素材中心 · 5 态统一状态机）
   ----------------------------------------------------------------------------
   5 态统一状态（界面与蜗牛bot MCP 一致）：
   1. pending_review : 待整理微调（新送入素材默认态；成图未配齐不可放行）
   2. bot_ready      : 可供 Bot 取用（人工校验成图齐套后手动放行）
   3. draft_created  : 已建草稿（收到 Bot ack-fetch 回传 Meta ID 后自动进入）
   4. running        : 投放中（收到首笔消耗 spend > 0 回传后自动进入）
   5. paused_review  : 已暂停/复盘（人工切换暂停或复盘归档）
   ============================================================================ */

const PREP_STATUS_META = {
  pending_review: { key: 'pending_review', label: '待整理微调', order: 1 },
  bot_ready: { key: 'bot_ready', label: '可供 Bot 取用', order: 2 },
  draft_created: { key: 'draft_created', label: '已建草稿', order: 3 },
  running: { key: 'running', label: '投放中', order: 4 },
  paused_review: { key: 'paused_review', label: '已暂停/复盘', order: 5 }
};

const PREP_STATUS_KEYS = Object.keys(PREP_STATUS_META);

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

const META_CONVERSION_EVENT_LABELS = {
  PURCHASE: '购买 (Purchase)',
  ADD_TO_CART: '加入购物车 (AddToCart)',
  INITIATE_CHECKOUT: '开始结账 (InitiateCheckout)',
  VIEW_CONTENT: '查看商品详情 (ViewContent)',
  LEAD: '潜在客户 (Lead)'
};

const META_OPTIMIZATION_GOAL_LABELS = {
  OFFSITE_CONVERSIONS: '网站转化量 (OFFSITE_CONVERSIONS)',
  VALUE: '转化价值最大化 (VALUE)',
  LANDING_PAGE_VIEWS: '落地页浏览 (LANDING_PAGE_VIEWS)',
  LINK_CLICKS: '链接点击 (LINK_CLICKS)'
};

const META_INITIAL_STATUS_LABELS = {
  PAUSED: '暂停草稿 (PAUSED · 默认)',
  ACTIVE: '直接启用 (ACTIVE)'
};

const AUDIENCE_GENDER_LABELS = {
  all: '不限性别',
  female: '仅女性',
  male: '仅男性'
};

const AUDIENCE_PLACEMENT_LABELS = {
  advantage_plus: 'Advantage+ 自动版位',
  fb_ig_feed: 'FB + IG 信息流精选',
  fb_feed_only: '仅 Facebook 信息流',
  reels_stories: 'Reels & Stories 竖屏'
};

const PERF_TIER_LABELS = {
  '': '',
  preferred: '优选备投',
  hero: '主推优选'
};

const DEFAULT_LANDING_PAGE_TEMPLATE = 'https://shop.guangguang.tw/product/{product_id}';
const DEFAULT_USD_TO_TWD_RATE = 32;

const DEFAULT_UTM_CONFIG = {
  utmSource: 'facebook',
  utmMedium: 'paid_social',
  utmCampaign: 'gg_{product_id}_{creative_code}',
  utmContent: '{creative_code}',
  utmTerm: '',
  siteAttribution: 'gg_src=meta_ad&gg_mid={material_id}&gg_cid={creative_code}&gg_pid={product_id}'
};

const DEFAULT_TW_AD_DISCLAIMER = {
  required: true,
  beneficiary: '',
  payer: '',
  authCode: '',
  note: ''
};

const DEFAULT_AUDIENCE_CONFIG = {
  countries: ['TW'],
  ageMin: 22,
  ageMax: 48,
  gender: 'all',
  interests: [],
  customAudiences: [],
  excludedAudiences: [],
  placements: 'advantage_plus'
};

/* ============================================================================
   通用工具函数（上海时间、比例推断、币种换算、落地页 UTM/归因拼装）
   ============================================================================ */

function formatShanghaiDateTime(dateObj) {
  const base = (dateObj instanceof Date && Number.isFinite(dateObj.getTime())) ? dateObj : new Date();
  const sh = new Date(base.getTime() + 8 * 3600 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${sh.getUTCFullYear()}-${pad(sh.getUTCMonth() + 1)}-${pad(sh.getUTCDate())} ${pad(sh.getUTCHours())}:${pad(sh.getUTCMinutes())}:${pad(sh.getUTCSeconds())}`;
}

function nowIso() {
  return formatShanghaiDateTime(new Date());
}

function normalizeShanghaiTime(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  // 已经是标准上海时间格式 YYYY-MM-DD HH:MM:SS（无时区后缀）
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)) return s;
  // 带有 Z 或时区偏移的 ISO 时间（例如历史 UTC 写入 2027-01-02T12:10:00.000Z）统一转上海时间
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    const d = new Date(s);
    if (Number.isFinite(d.getTime())) return formatShanghaiDateTime(d);
  }
  const normalized = s.replace('T', ' ').slice(0, 19);
  return normalized;
}

function todayDateStr() {
  return nowIso().slice(0, 10);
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

function normalizePrepStatus(raw) {
  const s = String(raw || '').trim();
  if (PREP_STATUS_META[s]) return s;
  if (s === 'ready') return 'bot_ready';
  if (s === 'ad_created') return 'draft_created';
  if (s === 'delivering') return 'running';
  if (s === 'paused_void' || s === 'paused') return 'paused_review';
  return 'pending_review';
}

function normalizeCurrency(raw, fallback = 'TWD') {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'USD' || s === 'US$' || s === '$') return 'USD';
  if (s === 'TWD' || s === 'NT$' || s === 'NTD') return 'TWD';
  return fallback === 'USD' ? 'USD' : 'TWD';
}

function normalizeUsdRate(raw, fallback = DEFAULT_USD_TO_TWD_RATE) {
  const n = Number(raw);
  if (Number.isFinite(n) && n >= 1 && n <= 200) return Math.round(n * 1000) / 1000;
  return fallback;
}

function convertCurrency(amount, fromCur, toCur, usdToTwdRate) {
  if (amount === null || amount === undefined || amount === '') return null;
  const n = Number(amount);
  if (!Number.isFinite(n)) return null;
  const rate = normalizeUsdRate(usdToTwdRate, DEFAULT_USD_TO_TWD_RATE);
  const src = normalizeCurrency(fromCur, 'TWD');
  const dst = normalizeCurrency(toCur, 'TWD');
  if (src === dst) return Math.round(n * 100) / 100;
  if (src === 'USD' && dst === 'TWD') return Math.round(n * rate * 100) / 100;
  if (src === 'TWD' && dst === 'USD') return Math.round((n / rate) * 100) / 100;
  return Math.round(n * 100) / 100;
}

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

function normalizeFormatOptions(raw, creativeType, hintTexts) {
  const src = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  const type = String(creativeType || 'image_ad');
  if (type === 'carousel') {
    const allowed = new Set(['1:1', '4:5']);
    const explicit = String(src.aspectRatio || '').trim();
    const ratio = allowed.has(explicit)
      ? explicit
      : inferAspectRatioFromTexts(hintTexts, allowed, '1:1');
    const cnt = Math.max(2, Math.min(10, Math.round(Number(src.carouselCount) || 4)));
    return {
      carouselCount: cnt,
      aspectRatio: ratio,
      slidePlan: String(src.slidePlan || '').trim()
    };
  }
  if (type === 'short_video') {
    const allowed = new Set(['9:16', '4:5', '1:1', '16:9']);
    const explicit = String(src.aspectRatio || '').trim();
    const ratio = allowed.has(explicit)
      ? explicit
      : inferAspectRatioFromTexts(hintTexts, allowed, '9:16');
    const dur = Math.max(5, Math.min(90, Math.round(Number(src.durationSec) || 15)));
    return {
      durationSec: dur,
      aspectRatio: ratio,
      first3sHook: String(src.first3sHook || '').trim(),
      pacing: String(src.pacing || '快节奏种草').trim(),
      audioStyle: String(src.audioStyle || '繁中大字字幕 + 口播旁白').trim(),
      sceneNote: String(src.sceneNote || '').trim()
    };
  }
  const allowedSingle = new Set(['4:5', '1:1', '9:16', '1.91:1']);
  const explicit = String(src.aspectRatio || '').trim();
  const ratio = allowedSingle.has(explicit)
    ? explicit
    : inferAspectRatioFromTexts(hintTexts, allowedSingle, '4:5');
  return {
    aspectRatio: ratio,
    styleNote: String(src.styleNote || '').trim()
  };
}

function normalizeReadyAssets(raw, creativeType, fallbackImageUrl = '') {
  const src = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  const type = String(creativeType || 'image_ad');
  const rawImgs = Array.isArray(src.imageUrls)
    ? src.imageUrls
    : (Array.isArray(src.images) ? src.images : []);
  const imageUrls = [];
  for (const item of rawImgs) {
    const u = String(typeof item === 'string' ? item : (item && item.url) || '').trim();
    if (u) imageUrls.push(u.slice(0, 800));
    if (imageUrls.length >= 10) break;
  }
  const videoUrl = String(src.videoUrl || '').trim().slice(0, 800);
  let coverUrl = String(src.coverUrl || '').trim().slice(0, 800);

  // 仅当 ready_assets_json 尚未显式设置时，单图如已有 AI 成图可作为初始绑定；轮播与视频视频链须显式配齐
  const hasExplicitKeys = Object.keys(src).length > 0;
  if (!hasExplicitKeys && fallbackImageUrl) {
    const fb = String(fallbackImageUrl).trim();
    if (fb) {
      if (type === 'image_ad' || type === 'ugc_review') {
        imageUrls.push(fb);
      } else if (type === 'short_video' && !coverUrl) {
        coverUrl = fb;
      }
    }
  }

  return {
    imageUrls,
    videoUrl,
    coverUrl
  };
}

function evaluateReadyAssets(creativeType, formatOptions, readyAssets) {
  const type = String(creativeType || 'image_ad');
  const fo = (formatOptions && typeof formatOptions === 'object') ? formatOptions : {};
  const ra = normalizeReadyAssets(readyAssets, type, '');
  const imgs = ra.imageUrls.filter(Boolean);
  const missingItems = [];

  if (type === 'carousel') {
    const requiredCount = Math.max(2, Math.min(10, Math.round(Number(fo.carouselCount) || 4)));
    const currentCount = imgs.length;
    const complete = currentCount >= requiredCount;
    if (!complete) {
      missingItems.push(`轮播成图需配齐 ${requiredCount} 张（当前 ${currentCount}/${requiredCount} 张，还缺 ${requiredCount - currentCount} 张）`);
    }
    return {
      complete,
      creativeType: type,
      requiredCount,
      currentCount,
      requiredLabel: `轮播成图 ${requiredCount} 张`,
      statusLabel: complete ? `成图齐套 (${currentCount}/${requiredCount})` : `未配齐 (${currentCount}/${requiredCount})`,
      missingItems,
      imageUrls: imgs,
      videoUrl: '',
      coverUrl: imgs[0] || '',
      directMediaUrls: imgs.slice(0, requiredCount)
    };
  }

  if (type === 'short_video') {
    const hasVideo = Boolean(ra.videoUrl);
    const hasCover = Boolean(ra.coverUrl);
    const currentCount = (hasVideo ? 1 : 0) + (hasCover ? 1 : 0);
    const requiredCount = 2;
    if (!hasVideo) missingItems.push('缺少可直投视频文件直链 (videoUrl)');
    if (!hasCover) missingItems.push('缺少视频封面图直链 (coverUrl)');
    const complete = hasVideo && hasCover;
    return {
      complete,
      creativeType: type,
      requiredCount,
      currentCount,
      requiredLabel: '视频 + 封面图',
      statusLabel: complete ? '视频与封面齐套 (2/2)' : `未配齐 (${currentCount}/2)`,
      missingItems,
      imageUrls: hasCover ? [ra.coverUrl] : [],
      videoUrl: ra.videoUrl,
      coverUrl: ra.coverUrl,
      directMediaUrls: [ra.videoUrl, ra.coverUrl].filter(Boolean)
    };
  }

  // image_ad / ugc_review: 单图 1 张
  const requiredCount = 1;
  const currentCount = imgs.length >= 1 ? 1 : 0;
  const complete = currentCount >= 1;
  if (!complete) missingItems.push('缺少 1 张可直投单图成图');
  return {
    complete,
    creativeType: type,
    requiredCount,
    currentCount,
    requiredLabel: '单图成图 1 张',
    statusLabel: complete ? '成图齐套 (1/1)' : '未配齐 (0/1)',
    missingItems,
    imageUrls: imgs.slice(0, 1),
    videoUrl: '',
    coverUrl: '',
    directMediaUrls: imgs.slice(0, 1)
  };
}

function normalizeStringArray(raw, maxItems = 20) {
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x || '').trim()).filter(Boolean).slice(0, maxItems);
  }
  if (typeof raw === 'string') {
    return raw.split(/[,，、;\n]+/).map((x) => x.trim()).filter(Boolean).slice(0, maxItems);
  }
  return [];
}

function normalizeTwAdDisclaimer(raw) {
  const s = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  return {
    required: s.required !== undefined ? Boolean(s.required) : true,
    beneficiary: String(s.beneficiary || '').trim().slice(0, 120),
    payer: String(s.payer || '').trim().slice(0, 120),
    authCode: String(s.authCode || s.authorizationCode || '').trim().slice(0, 80),
    note: String(s.note || '').trim().slice(0, 200)
  };
}

function normalizeAudienceConfig(raw) {
  const s = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  const countries = normalizeStringArray(s.countries, 10).map((c) => c.toUpperCase());
  const ageMin = Math.max(18, Math.min(65, Math.round(Number(s.ageMin) || DEFAULT_AUDIENCE_CONFIG.ageMin)));
  const ageMax = Math.max(ageMin, Math.min(65, Math.round(Number(s.ageMax) || DEFAULT_AUDIENCE_CONFIG.ageMax)));
  const gender = AUDIENCE_GENDER_LABELS[s.gender] ? String(s.gender) : 'all';
  const placements = AUDIENCE_PLACEMENT_LABELS[s.placements] ? String(s.placements) : 'advantage_plus';
  return {
    countries: countries.length ? countries : ['TW'],
    ageMin,
    ageMax,
    gender,
    interests: normalizeStringArray(s.interests, 20),
    customAudiences: normalizeStringArray(s.customAudiences, 10),
    excludedAudiences: normalizeStringArray(s.excludedAudiences, 10),
    placements
  };
}

function summarizeAudienceConfig(cfg, fallbackText = '') {
  const c = normalizeAudienceConfig(cfg);
  const parts = [
    c.countries.join('/'),
    `${c.ageMin}-${c.ageMax}岁`,
    AUDIENCE_GENDER_LABELS[c.gender] || '不限性别'
  ];
  if (c.interests.length) parts.push(`兴趣:${c.interests.slice(0, 3).join('/')}`);
  if (c.customAudiences.length) parts.push(`自定义:${c.customAudiences.slice(0, 2).join('/')}`);
  const summary = parts.join(' · ');
  return String(fallbackText || '').trim() || summary;
}

function normalizeUtmConfig(raw, fallbackCfg = DEFAULT_UTM_CONFIG) {
  const base = (fallbackCfg && typeof fallbackCfg === 'object') ? fallbackCfg : DEFAULT_UTM_CONFIG;
  const s = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  return {
    utmSource: String(s.utmSource !== undefined ? s.utmSource : base.utmSource).trim().slice(0, 80),
    utmMedium: String(s.utmMedium !== undefined ? s.utmMedium : base.utmMedium).trim().slice(0, 80),
    utmCampaign: String(s.utmCampaign !== undefined ? s.utmCampaign : base.utmCampaign).trim().slice(0, 120),
    utmContent: String(s.utmContent !== undefined ? s.utmContent : base.utmContent).trim().slice(0, 120),
    utmTerm: String(s.utmTerm !== undefined ? s.utmTerm : base.utmTerm).trim().slice(0, 120),
    siteAttribution: String(s.siteAttribution !== undefined ? s.siteAttribution : base.siteAttribution).trim().slice(0, 300)
  };
}

function replaceUrlTokens(str, vars = {}) {
  return String(str || '')
    .replace(/\{product_id\}/gi, String(vars.productId || ''))
    .replace(/\{creative_code\}/gi, String(vars.creativeCode || ''))
    .replace(/\{material_id\}/gi, String(vars.materialId || ''))
    .replace(/\{channel\}/gi, String(vars.channel || 'meta_fb'));
}

function buildLandingPageUrl(template, productId, creativeCode, materialId, channel = 'meta_fb') {
  const tpl = String(template || DEFAULT_LANDING_PAGE_TEMPLATE).trim() || DEFAULT_LANDING_PAGE_TEMPLATE;
  return replaceUrlTokens(tpl, { productId, creativeCode, materialId, channel });
}

function buildFinalLandingUrl(rawBaseUrl, utmConfig, vars = {}) {
  const baseResolved = buildLandingPageUrl(
    rawBaseUrl || DEFAULT_LANDING_PAGE_TEMPLATE,
    vars.productId,
    vars.creativeCode,
    vars.materialId,
    vars.channel
  );
  const utm = normalizeUtmConfig(utmConfig, DEFAULT_UTM_CONFIG);
  const pairs = [];
  if (utm.utmSource) pairs.push(['utm_source', replaceUrlTokens(utm.utmSource, vars)]);
  if (utm.utmMedium) pairs.push(['utm_medium', replaceUrlTokens(utm.utmMedium, vars)]);
  if (utm.utmCampaign) pairs.push(['utm_campaign', replaceUrlTokens(utm.utmCampaign, vars)]);
  if (utm.utmContent) pairs.push(['utm_content', replaceUrlTokens(utm.utmContent, vars)]);
  if (utm.utmTerm) pairs.push(['utm_term', replaceUrlTokens(utm.utmTerm, vars)]);

  if (utm.siteAttribution) {
    const resolvedAttr = replaceUrlTokens(utm.siteAttribution, vars).replace(/^\?+/, '');
    const attrParts = resolvedAttr.split('&').map((x) => x.trim()).filter(Boolean);
    for (const part of attrParts) {
      const eq = part.indexOf('=');
      if (eq > 0) {
        const k = part.slice(0, eq).trim();
        const v = part.slice(eq + 1).trim();
        if (k) pairs.push([k, v]);
      }
    }
  }

  if (!pairs.length) return baseResolved;

  try {
    const u = new URL(baseResolved);
    for (const [k, v] of pairs) {
      if (k && v !== '') u.searchParams.set(k, v);
    }
    return u.toString();
  } catch (e) {
    const qs = pairs
      .filter(([k, v]) => k && v !== '')
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join('&');
    if (!qs) return baseResolved;
    return baseResolved.includes('?') ? `${baseResolved}&${qs}` : `${baseResolved}?${qs}`;
  }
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
   1. 数据库 Schema 初始化、幂等字段迁移与历史数据修复
   ============================================================================ */

function ensureColumn(d, tableName, colName, colDef) {
  const cols = d.prepare(`PRAGMA table_info(${tableName})`).all();
  if (!cols.some((c) => c.name === colName)) {
    d.exec(`ALTER TABLE ${tableName} ADD COLUMN ${colName} ${colDef}`);
  }
}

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
      carousel_slides_json TEXT NOT NULL DEFAULT '[]',
      ready_assets_json TEXT NOT NULL DEFAULT '{}',
      landing_page_url TEXT NOT NULL DEFAULT '',
      utm_config_json TEXT NOT NULL DEFAULT '{}',
      prep_status TEXT NOT NULL DEFAULT 'pending_review',
      bot_ready_at TEXT NOT NULL DEFAULT '',
      bot_ready_by TEXT NOT NULL DEFAULT '',
      daily_budget REAL,
      total_budget REAL,
      test_days INTEGER,
      budget_currency TEXT NOT NULL DEFAULT 'TWD',
      usd_to_twd_rate REAL NOT NULL DEFAULT 32,
      bid_strategy TEXT NOT NULL DEFAULT '',
      bid_amount REAL,
      target_audience TEXT NOT NULL DEFAULT '',
      audience_config_json TEXT NOT NULL DEFAULT '{}',
      meta_ad_account_id TEXT NOT NULL DEFAULT '',
      meta_page_id TEXT NOT NULL DEFAULT '',
      meta_ig_actor_id TEXT NOT NULL DEFAULT '',
      meta_pixel_id TEXT NOT NULL DEFAULT '',
      meta_optimization_goal TEXT NOT NULL DEFAULT 'OFFSITE_CONVERSIONS',
      meta_conversion_event TEXT NOT NULL DEFAULT 'PURCHASE',
      tw_ad_disclaimer_json TEXT NOT NULL DEFAULT '{}',
      meta_initial_status TEXT NOT NULL DEFAULT 'PAUSED',
      schedule_start_time TEXT NOT NULL DEFAULT '',
      schedule_end_time TEXT NOT NULL DEFAULT '',
      target_cpa REAL,
      target_roas REAL,
      target_ctr REAL,
      target_atc_rate REAL,
      stop_loss_spend REAL,
      scale_rule TEXT NOT NULL DEFAULT '',
      preset_note TEXT NOT NULL DEFAULT '',
      bot_fetch_count INTEGER NOT NULL DEFAULT 0,
      last_fetched_at TEXT NOT NULL DEFAULT '',
      last_fetched_by TEXT NOT NULL DEFAULT '',
      external_ad_ref TEXT NOT NULL DEFAULT '',
      meta_campaign_id TEXT NOT NULL DEFAULT '',
      meta_adset_id TEXT NOT NULL DEFAULT '',
      meta_ad_id TEXT NOT NULL DEFAULT '',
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
      currency TEXT NOT NULL DEFAULT 'TWD',
      exchange_rate REAL NOT NULL DEFAULT 32,
      impressions INTEGER NOT NULL DEFAULT 0,
      clicks INTEGER NOT NULL DEFAULT 0,
      add_to_cart_count INTEGER NOT NULL DEFAULT 0,
      orders_count INTEGER NOT NULL DEFAULT 0,
      purchase_value REAL NOT NULL DEFAULT 0,
      roas_7d REAL NOT NULL DEFAULT 0,
      meta_ad_id TEXT NOT NULL DEFAULT '',
      meta_adset_id TEXT NOT NULL DEFAULT '',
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

  // 幂等补齐已有表的新增列
  const matAdds = [
    ['carousel_slides_json', "TEXT NOT NULL DEFAULT '[]'"],
    ['ready_assets_json', "TEXT NOT NULL DEFAULT '{}'"],
    ['utm_config_json', "TEXT NOT NULL DEFAULT '{}'"],
    ['usd_to_twd_rate', 'REAL NOT NULL DEFAULT 32'],
    ['audience_config_json', "TEXT NOT NULL DEFAULT '{}'"],
    ['meta_ad_account_id', "TEXT NOT NULL DEFAULT ''"],
    ['meta_page_id', "TEXT NOT NULL DEFAULT ''"],
    ['meta_ig_actor_id', "TEXT NOT NULL DEFAULT ''"],
    ['meta_pixel_id', "TEXT NOT NULL DEFAULT ''"],
    ['meta_optimization_goal', "TEXT NOT NULL DEFAULT 'OFFSITE_CONVERSIONS'"],
    ['meta_conversion_event', "TEXT NOT NULL DEFAULT 'PURCHASE'"],
    ['tw_ad_disclaimer_json', "TEXT NOT NULL DEFAULT '{}'"],
    ['meta_initial_status', "TEXT NOT NULL DEFAULT 'PAUSED'"],
    ['schedule_start_time', "TEXT NOT NULL DEFAULT ''"],
    ['schedule_end_time', "TEXT NOT NULL DEFAULT ''"],
    ['target_atc_rate', 'REAL'],
    ['meta_campaign_id', "TEXT NOT NULL DEFAULT ''"],
    ['meta_adset_id', "TEXT NOT NULL DEFAULT ''"],
    ['meta_ad_id', "TEXT NOT NULL DEFAULT ''"]
  ];
  for (const [col, def] of matAdds) ensureColumn(d, 'ad_flow_materials', col, def);

  const metAdds = [
    ['currency', "TEXT NOT NULL DEFAULT 'TWD'"],
    ['exchange_rate', 'REAL NOT NULL DEFAULT 32'],
    ['add_to_cart_count', 'INTEGER NOT NULL DEFAULT 0'],
    ['meta_adset_id', "TEXT NOT NULL DEFAULT ''"]
  ];
  for (const [col, def] of metAdds) ensureColumn(d, 'ad_material_metrics', col, def);

  migrateLegacyFlowProductsOnce(d);
  repairLegacyTimestampsAndRatios(d);
}

/**
 * 修复历史已入库素材的两类数据问题（幂等）：
 * 1. UTC ISO ('...Z') 时间与上海时间混用导致「放行时间早于送入时间」；
 * 2. 旧素材 format_options_json 缺 aspectRatio 时被误落为 4:5（如 CR-1003 实际为 1:1）。
 */
function repairLegacyTimestampsAndRatios(d) {
  try {
    const rows = d.prepare('SELECT * FROM ad_flow_materials').all();
    if (!rows.length) return;

    const hasCrTbl = Boolean(d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='product_test_creatives'").get());
    const crById = {};
    if (hasCrTbl) {
      const crRows = d.prepare('SELECT id, title, creative_type, visual_direction, image_prompt, channel_spec_snapshot, format_options_json FROM product_test_creatives').all();
      for (const c of crRows) crById[String(c.id)] = c;
    }

    const updStmt = d.prepare(`
      UPDATE ad_flow_materials SET
        sent_at = ?, bot_ready_at = ?, last_fetched_at = ?, updated_at = ?, format_options_json = ?
      WHERE id = ?
    `);

    for (const r of rows) {
      let sentAt = normalizeShanghaiTime(r.sent_at);
      let readyAt = normalizeShanghaiTime(r.bot_ready_at);
      const fetchedAt = normalizeShanghaiTime(r.last_fetched_at);
      const updatedAt = normalizeShanghaiTime(r.updated_at);

      if (readyAt && sentAt && readyAt < sentAt) {
        readyAt = (updatedAt && updatedAt >= sentAt) ? updatedAt : sentAt;
      }

      // 检查比例是否与商品测试源记录或视觉构图一致
      const curFmt = safeJsonParse(r.format_options_json, {});
      let nextFmtJson = r.format_options_json || '{}';
      const srcCr = crById[String(r.creative_id)] || null;
      const srcFmt = srcCr ? safeJsonParse(srcCr.format_options_json, {}) : {};
      const hintTexts = [
        r.visual_direction,
        r.title,
        srcCr && srcCr.visual_direction,
        srcCr && srcCr.image_prompt,
        srcCr && srcCr.title,
        srcCr && srcCr.channel_spec_snapshot
      ];

      if (srcFmt && srcFmt.aspectRatio && srcFmt.aspectRatio !== curFmt.aspectRatio) {
        const merged = normalizeFormatOptions(Object.assign({}, curFmt, { aspectRatio: srcFmt.aspectRatio }), r.creative_type, hintTexts);
        nextFmtJson = JSON.stringify(merged);
      } else if (!curFmt.aspectRatio || (r.creative_type === 'image_ad' && curFmt.aspectRatio === '4:5')) {
        const inferred = inferAspectRatioFromTexts(hintTexts, new Set(['1:1', '4:5', '9:16', '16:9', '1.91:1']), '');
        if (inferred && inferred !== curFmt.aspectRatio) {
          const merged = normalizeFormatOptions(Object.assign({}, curFmt, { aspectRatio: inferred }), r.creative_type, hintTexts);
          nextFmtJson = JSON.stringify(merged);
        }
      }

      if (
        sentAt !== (r.sent_at || '') ||
        readyAt !== (r.bot_ready_at || '') ||
        fetchedAt !== (r.last_fetched_at || '') ||
        updatedAt !== (r.updated_at || '') ||
        nextFmtJson !== (r.format_options_json || '{}')
      ) {
        updStmt.run(sentAt, readyAt, fetchedAt, updatedAt || sentAt, nextFmtJson, r.id);
      }
    }
  } catch (e) {
    // 非阻断式修复
  }
}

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
        ready_assets_json, landing_page_url, utm_config_json, prep_status,
        target_cpa, target_roas, target_ctr, stop_loss_spend, scale_rule, perf_tier,
        sent_by, sent_at, updated_by, updated_at
      ) VALUES (
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, 'pending_review',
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
          || buildLandingPageUrl(settings.landingPageTemplate, pid, cr.code, matId, cr.target_channel);
        const srcImgsJson = cr.source_images_json || '[]';
        const fmtOpts = normalizeFormatOptions(safeJsonParse(cr.format_options_json, {}), cr.creative_type, [
          cr.visual_direction, cr.image_prompt, cr.title, cr.channel_spec_snapshot
        ]);
        const readyAssets = normalizeReadyAssets({}, cr.creative_type, cr.image_url || '');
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
          JSON.stringify(fmtOpts),
          JSON.stringify(readyAssets),
          landing,
          JSON.stringify(settings.defaultUtmConfig),
          lp.target_cpa != null ? Number(lp.target_cpa) : null,
          lp.target_roas != null ? Number(lp.target_roas) : null,
          lp.target_ctr != null ? Number(lp.target_ctr) : null,
          lp.stop_loss_spend != null ? Number(lp.stop_loss_spend) : null,
          String(lp.scale_rule || ''),
          String(cr.perf_tier || lp.perf_tier || ''),
          'migration',
          normalizeShanghaiTime(lp.created_at) || now,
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
   2. 全局配置（默认投放预设模板 · Meta 必填项 / UTM 归因 / USD↔TWD 换算）
   ============================================================================ */

function getAdAutomationSettings(d) {
  let stored = {};
  try {
    const row = d.prepare("SELECT value FROM settings WHERE key = 'ad_automation_settings'").get();
    if (row && row.value) stored = safeJsonParse(row.value, {}) || {};
  } catch (e) {
    stored = {};
  }
  const audCfg = normalizeAudienceConfig(stored.defaultAudienceConfig);
  return {
    landingPageTemplate: String(stored.landingPageTemplate || DEFAULT_LANDING_PAGE_TEMPLATE).trim() || DEFAULT_LANDING_PAGE_TEMPLATE,
    defaultUtmConfig: normalizeUtmConfig(stored.defaultUtmConfig, DEFAULT_UTM_CONFIG),
    defaultBudgetCurrency: normalizeCurrency(stored.defaultBudgetCurrency, 'TWD'),
    usdToTwdRate: normalizeUsdRate(stored.usdToTwdRate, DEFAULT_USD_TO_TWD_RATE),
    defaultDailyBudget: parseOptionalNum(stored.defaultDailyBudget, { min: 1, max: 1e7 }),
    defaultTotalBudget: parseOptionalNum(stored.defaultTotalBudget, { min: 1, max: 1e8 }),
    defaultTestDays: parseOptionalNum(stored.defaultTestDays, { min: 1, max: 365, integer: true }),
    defaultBidStrategy: BID_STRATEGY_LABELS[stored.defaultBidStrategy] !== undefined ? String(stored.defaultBidStrategy || '') : '',
    defaultBidAmount: parseOptionalNum(stored.defaultBidAmount, { min: 1, max: 1e6 }),
    defaultTargetAudience: String(stored.defaultTargetAudience || '').trim(),
    defaultAudienceConfig: audCfg,
    // Meta 必填与投放字段
    defaultMetaAdAccountId: String(stored.defaultMetaAdAccountId || '').trim(),
    defaultMetaPageId: String(stored.defaultMetaPageId || '').trim(),
    defaultMetaIgActorId: String(stored.defaultMetaIgActorId || '').trim(),
    defaultMetaPixelId: String(stored.defaultMetaPixelId || '').trim(),
    defaultMetaOptimizationGoal: META_OPTIMIZATION_GOAL_LABELS[stored.defaultMetaOptimizationGoal]
      ? String(stored.defaultMetaOptimizationGoal)
      : 'OFFSITE_CONVERSIONS',
    defaultMetaConversionEvent: META_CONVERSION_EVENT_LABELS[stored.defaultMetaConversionEvent]
      ? String(stored.defaultMetaConversionEvent)
      : 'PURCHASE',
    defaultTwAdDisclaimer: normalizeTwAdDisclaimer(stored.defaultTwAdDisclaimer),
    defaultMetaInitialStatus: META_INITIAL_STATUS_LABELS[stored.defaultMetaInitialStatus]
      ? String(stored.defaultMetaInitialStatus)
      : 'PAUSED',
    defaultScheduleStartTime: String(stored.defaultScheduleStartTime || '').trim(),
    defaultScheduleEndTime: String(stored.defaultScheduleEndTime || '').trim(),
    // 考核与止损/放量
    defaultTargetCpa: parseOptionalNum(stored.defaultTargetCpa, { min: 1, max: 1e6 }),
    defaultTargetRoas: parseOptionalNum(stored.defaultTargetRoas, { min: 0.1, max: 100 }),
    defaultTargetCtr: parseOptionalNum(stored.defaultTargetCtr, { min: 0.05, max: 100 }),
    defaultTargetAtcRate: parseOptionalNum(stored.defaultTargetAtcRate, { min: 0.1, max: 100 }),
    defaultStopLossSpend: parseOptionalNum(stored.defaultStopLossSpend, { min: 1, max: 1e7 }),
    defaultScaleRule: String(stored.defaultScaleRule || '').trim(),
    defaultPresetNote: String(stored.defaultPresetNote || '').trim(),
    updatedAt: stored.updatedAt || ''
  };
}

function saveAdAutomationSettings(d, payload = {}) {
  const cur = getAdAutomationSettings(d);
  const nextAudCfg = payload.defaultAudienceConfig !== undefined
    ? normalizeAudienceConfig(payload.defaultAudienceConfig)
    : cur.defaultAudienceConfig;
  const nextTargetAudience = payload.defaultTargetAudience !== undefined
    ? String(payload.defaultTargetAudience || '').trim()
    : (payload.defaultAudienceConfig !== undefined ? summarizeAudienceConfig(nextAudCfg, cur.defaultTargetAudience) : cur.defaultTargetAudience);

  const next = {
    landingPageTemplate: payload.landingPageTemplate !== undefined
      ? (String(payload.landingPageTemplate || '').trim() || DEFAULT_LANDING_PAGE_TEMPLATE)
      : cur.landingPageTemplate,
    defaultUtmConfig: payload.defaultUtmConfig !== undefined
      ? normalizeUtmConfig(payload.defaultUtmConfig, cur.defaultUtmConfig)
      : cur.defaultUtmConfig,
    defaultBudgetCurrency: payload.defaultBudgetCurrency !== undefined
      ? normalizeCurrency(payload.defaultBudgetCurrency, cur.defaultBudgetCurrency)
      : cur.defaultBudgetCurrency,
    usdToTwdRate: payload.usdToTwdRate !== undefined
      ? normalizeUsdRate(payload.usdToTwdRate, cur.usdToTwdRate)
      : cur.usdToTwdRate,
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
    defaultTargetAudience: nextTargetAudience,
    defaultAudienceConfig: nextAudCfg,
    defaultMetaAdAccountId: payload.defaultMetaAdAccountId !== undefined
      ? String(payload.defaultMetaAdAccountId || '').trim().slice(0, 80)
      : cur.defaultMetaAdAccountId,
    defaultMetaPageId: payload.defaultMetaPageId !== undefined
      ? String(payload.defaultMetaPageId || '').trim().slice(0, 80)
      : cur.defaultMetaPageId,
    defaultMetaIgActorId: payload.defaultMetaIgActorId !== undefined
      ? String(payload.defaultMetaIgActorId || '').trim().slice(0, 80)
      : cur.defaultMetaIgActorId,
    defaultMetaPixelId: payload.defaultMetaPixelId !== undefined
      ? String(payload.defaultMetaPixelId || '').trim().slice(0, 80)
      : cur.defaultMetaPixelId,
    defaultMetaOptimizationGoal: payload.defaultMetaOptimizationGoal !== undefined
      ? (META_OPTIMIZATION_GOAL_LABELS[payload.defaultMetaOptimizationGoal] ? String(payload.defaultMetaOptimizationGoal) : 'OFFSITE_CONVERSIONS')
      : cur.defaultMetaOptimizationGoal,
    defaultMetaConversionEvent: payload.defaultMetaConversionEvent !== undefined
      ? (META_CONVERSION_EVENT_LABELS[payload.defaultMetaConversionEvent] ? String(payload.defaultMetaConversionEvent) : 'PURCHASE')
      : cur.defaultMetaConversionEvent,
    defaultTwAdDisclaimer: payload.defaultTwAdDisclaimer !== undefined
      ? normalizeTwAdDisclaimer(payload.defaultTwAdDisclaimer)
      : cur.defaultTwAdDisclaimer,
    defaultMetaInitialStatus: payload.defaultMetaInitialStatus !== undefined
      ? (META_INITIAL_STATUS_LABELS[payload.defaultMetaInitialStatus] ? String(payload.defaultMetaInitialStatus) : 'PAUSED')
      : cur.defaultMetaInitialStatus,
    defaultScheduleStartTime: payload.defaultScheduleStartTime !== undefined
      ? String(payload.defaultScheduleStartTime || '').trim().slice(0, 40)
      : cur.defaultScheduleStartTime,
    defaultScheduleEndTime: payload.defaultScheduleEndTime !== undefined
      ? String(payload.defaultScheduleEndTime || '').trim().slice(0, 40)
      : cur.defaultScheduleEndTime,
    defaultTargetCpa: payload.defaultTargetCpa !== undefined
      ? parseOptionalNum(payload.defaultTargetCpa, { min: 1, max: 1e6 })
      : cur.defaultTargetCpa,
    defaultTargetRoas: payload.defaultTargetRoas !== undefined
      ? parseOptionalNum(payload.defaultTargetRoas, { min: 0.1, max: 100 })
      : cur.defaultTargetRoas,
    defaultTargetCtr: payload.defaultTargetCtr !== undefined
      ? parseOptionalNum(payload.defaultTargetCtr, { min: 0.05, max: 100 })
      : cur.defaultTargetCtr,
    defaultTargetAtcRate: payload.defaultTargetAtcRate !== undefined
      ? parseOptionalNum(payload.defaultTargetAtcRate, { min: 0.1, max: 100 })
      : cur.defaultTargetAtcRate,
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
   3. 接收商品测试已确认可用素材（自动带入当前默认模板，比例与时间严格一致）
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
      carousel_slides_json, ready_assets_json, landing_page_url, utm_config_json,
      prep_status,
      daily_budget, total_budget, test_days, budget_currency, usd_to_twd_rate,
      bid_strategy, bid_amount, target_audience, audience_config_json,
      meta_ad_account_id, meta_page_id, meta_ig_actor_id, meta_pixel_id,
      meta_optimization_goal, meta_conversion_event, tw_ad_disclaimer_json,
      meta_initial_status, schedule_start_time, schedule_end_time,
      target_cpa, target_roas, target_ctr, target_atc_rate, stop_loss_spend,
      scale_rule, preset_note, perf_tier,
      sent_by, sent_at, updated_by, updated_at
    ) VALUES (
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?,
      'pending_review',
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?, ?
    )
  `);
  const resyncStmt = d.prepare(`
    UPDATE ad_flow_materials SET
      creative_code = ?, product_title = ?, product_image_url = ?, product_price = ?, product_stock = ?,
      channel = ?, creative_type = ?, title = ?, angle = ?, hook = ?, primary_copy = ?,
      headline = ?, cta = ?, visual_direction = ?, image_url = ?,
      source_images_json = ?, format_options_json = ?, carousel_slides_json = ?,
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
    const rawFmt = safeJsonParse(cr.format_options_json, {});
    const fmtOpts = normalizeFormatOptions(rawFmt, cr.creative_type, [
      cr.visual_direction,
      cr.image_prompt,
      cr.title,
      cr.channel_spec_snapshot
    ]);
    const carSlides = safeJsonParse(cr.carousel_slides_json, []);
    const isImageLike = cr.creative_type === 'image_ad' || cr.creative_type === 'carousel';
    const cleanHook = isImageLike ? '' : (cr.hook || fmtOpts.first3sHook || '');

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
          cleanHook,
          cr.primary_copy || '',
          cr.headline || '',
          cr.cta || '立即選購',
          cr.visual_direction || '',
          cr.image_url || '',
          JSON.stringify(srcImgs),
          JSON.stringify(fmtOpts),
          JSON.stringify(Array.isArray(carSlides) ? carSlides : []),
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
    const landingUrl = buildLandingPageUrl(settings.landingPageTemplate, pid, cr.code, matId, cr.target_channel || 'meta_fb');
    const readyAssets = normalizeReadyAssets({}, cr.creative_type, cr.image_url || '');
    const defaultAudienceSummary = settings.defaultTargetAudience || summarizeAudienceConfig(settings.defaultAudienceConfig);

    // 新素材送入流转时自动带入当前默认模板（不再留空），并保留后续手动覆盖能力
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
      cleanHook,
      cr.primary_copy || '',
      cr.headline || '',
      cr.cta || '立即選購',
      cr.visual_direction || '',
      cr.image_url || '',
      JSON.stringify(srcImgs),
      JSON.stringify(fmtOpts),
      JSON.stringify(Array.isArray(carSlides) ? carSlides : []),
      JSON.stringify(readyAssets),
      landingUrl,
      JSON.stringify(settings.defaultUtmConfig),
      settings.defaultDailyBudget,
      settings.defaultTotalBudget,
      settings.defaultTestDays,
      settings.defaultBudgetCurrency || 'TWD',
      settings.usdToTwdRate || DEFAULT_USD_TO_TWD_RATE,
      settings.defaultBidStrategy || '',
      settings.defaultBidAmount,
      defaultAudienceSummary,
      JSON.stringify(settings.defaultAudienceConfig),
      settings.defaultMetaAdAccountId || '',
      settings.defaultMetaPageId || '',
      settings.defaultMetaIgActorId || '',
      settings.defaultMetaPixelId || '',
      settings.defaultMetaOptimizationGoal || 'OFFSITE_CONVERSIONS',
      settings.defaultMetaConversionEvent || 'PURCHASE',
      JSON.stringify(settings.defaultTwAdDisclaimer),
      settings.defaultMetaInitialStatus || 'PAUSED',
      settings.defaultScheduleStartTime || '',
      settings.defaultScheduleEndTime || '',
      settings.defaultTargetCpa,
      settings.defaultTargetRoas,
      settings.defaultTargetCtr,
      settings.defaultTargetAtcRate,
      settings.defaultStopLossSpend,
      settings.defaultScaleRule || '',
      settings.defaultPresetNote || '',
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
      ? `已将 ${importedIds.length} 条素材送入流转（已自动带入默认投放模板，状态为「待整理微调」；配齐可直投成图后可放行给 Bot）`
      : (resyncedIds.length > 0
        ? `已同步更新 ${resyncedIds.length} 条流转素材`
        : '所选素材已在广告自动化流转中，未重复写入')
  };
}

/* ============================================================================
   4. 素材微调、成图绑定、投放预设配置、5 态切换与移除
   ============================================================================ */

function updateAdFlowMaterial(d, dbMod, materialId, payload = {}, actor = 'admin') {
  const row = d.prepare('SELECT * FROM ad_flow_materials WHERE id = ?').get(String(materialId || ''));
  if (!row) throw createHttpError(404, '流转素材不存在');

  const settings = getAdAutomationSettings(d);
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
    ? normalizeFormatOptions(payload.formatOptions, nextType, [row.visual_direction, row.title])
    : normalizeFormatOptions(curFmtOpts, nextType, [row.visual_direction, row.title]);

  const curReadyAssets = safeJsonParse(row.ready_assets_json, {});
  const nextReadyAssets = payload.readyAssets !== undefined
    ? normalizeReadyAssets(payload.readyAssets, nextType, '')
    : normalizeReadyAssets(curReadyAssets, nextType, row.image_url || '');

  const curSlides = safeJsonParse(row.carousel_slides_json, []);
  const nextSlides = payload.carouselSlides !== undefined
    ? (Array.isArray(payload.carouselSlides) ? payload.carouselSlides : [])
    : (Array.isArray(curSlides) ? curSlides : []);

  const nextTitle = payload.title !== undefined ? String(payload.title || '').trim() : row.title;
  if (!nextTitle) throw createHttpError(400, '素材名称不能为空');

  const isImageLike = nextType === 'image_ad' || nextType === 'carousel';
  const nextAngle = payload.angle !== undefined ? String(payload.angle || '').trim() : row.angle;
  const nextHook = payload.hook !== undefined
    ? (isImageLike ? '' : String(payload.hook || '').trim())
    : (isImageLike ? '' : row.hook);
  const nextPrimaryCopy = payload.primaryCopy !== undefined ? String(payload.primaryCopy || '').trim() : row.primary_copy;
  const nextHeadline = payload.headline !== undefined ? String(payload.headline || '').trim() : row.headline;
  const nextCta = payload.cta !== undefined ? String(payload.cta || '').trim() : row.cta;
  const nextVisualDirection = payload.visualDirection !== undefined ? String(payload.visualDirection || '').trim() : row.visual_direction;
  const nextImageUrl = payload.imageUrl !== undefined ? String(payload.imageUrl || '').trim() : row.image_url;
  const nextLanding = payload.landingPageUrl !== undefined ? String(payload.landingPageUrl || '').trim() : row.landing_page_url;

  const curUtm = safeJsonParse(row.utm_config_json, {});
  const nextUtm = payload.utmConfig !== undefined
    ? normalizeUtmConfig(payload.utmConfig, settings.defaultUtmConfig)
    : normalizeUtmConfig(curUtm, settings.defaultUtmConfig);

  // Delivery presets & Meta required fields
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
    ? normalizeCurrency(payload.budgetCurrency, row.budget_currency || 'TWD')
    : normalizeCurrency(row.budget_currency, 'TWD');
  const nextUsdRate = payload.usdToTwdRate !== undefined
    ? normalizeUsdRate(payload.usdToTwdRate, row.usd_to_twd_rate || settings.usdToTwdRate)
    : normalizeUsdRate(row.usd_to_twd_rate, settings.usdToTwdRate);
  const nextBidStrategy = payload.bidStrategy !== undefined
    ? (BID_STRATEGY_LABELS[payload.bidStrategy] !== undefined ? String(payload.bidStrategy || '') : '')
    : (row.bid_strategy || '');
  const nextBidAmount = payload.bidAmount !== undefined
    ? parseOptionalNum(payload.bidAmount, { min: 1, max: 1e6 })
    : row.bid_amount;

  const curAudCfg = safeJsonParse(row.audience_config_json, {});
  const nextAudCfg = payload.audienceConfig !== undefined
    ? normalizeAudienceConfig(payload.audienceConfig)
    : normalizeAudienceConfig(Object.keys(curAudCfg).length ? curAudCfg : settings.defaultAudienceConfig);
  const nextAudience = payload.targetAudience !== undefined
    ? String(payload.targetAudience || '').trim()
    : (payload.audienceConfig !== undefined
      ? summarizeAudienceConfig(nextAudCfg, row.target_audience || '')
      : (row.target_audience || ''));

  const nextMetaAdAccountId = payload.metaAdAccountId !== undefined
    ? String(payload.metaAdAccountId || '').trim().slice(0, 80)
    : (row.meta_ad_account_id || '');
  const nextMetaPageId = payload.metaPageId !== undefined
    ? String(payload.metaPageId || '').trim().slice(0, 80)
    : (row.meta_page_id || '');
  const nextMetaIgActorId = payload.metaIgActorId !== undefined
    ? String(payload.metaIgActorId || '').trim().slice(0, 80)
    : (row.meta_ig_actor_id || '');
  const nextMetaPixelId = payload.metaPixelId !== undefined
    ? String(payload.metaPixelId || '').trim().slice(0, 80)
    : (row.meta_pixel_id || '');
  const nextMetaOptGoal = payload.metaOptimizationGoal !== undefined
    ? (META_OPTIMIZATION_GOAL_LABELS[payload.metaOptimizationGoal] ? String(payload.metaOptimizationGoal) : 'OFFSITE_CONVERSIONS')
    : (row.meta_optimization_goal || 'OFFSITE_CONVERSIONS');
  const nextMetaConvEvent = payload.metaConversionEvent !== undefined
    ? (META_CONVERSION_EVENT_LABELS[payload.metaConversionEvent] ? String(payload.metaConversionEvent) : 'PURCHASE')
    : (row.meta_conversion_event || 'PURCHASE');

  const curTwDisc = safeJsonParse(row.tw_ad_disclaimer_json, {});
  const nextTwDisc = payload.twAdDisclaimer !== undefined
    ? normalizeTwAdDisclaimer(payload.twAdDisclaimer)
    : normalizeTwAdDisclaimer(Object.keys(curTwDisc).length ? curTwDisc : settings.defaultTwAdDisclaimer);

  const nextMetaInitStatus = payload.metaInitialStatus !== undefined
    ? (META_INITIAL_STATUS_LABELS[payload.metaInitialStatus] ? String(payload.metaInitialStatus) : 'PAUSED')
    : (row.meta_initial_status || 'PAUSED');
  const nextSchedStart = payload.scheduleStartTime !== undefined
    ? String(payload.scheduleStartTime || '').trim().slice(0, 40)
    : (row.schedule_start_time || '');
  const nextSchedEnd = payload.scheduleEndTime !== undefined
    ? String(payload.scheduleEndTime || '').trim().slice(0, 40)
    : (row.schedule_end_time || '');

  const nextTargetCpa = payload.targetCpa !== undefined
    ? parseOptionalNum(payload.targetCpa, { min: 1, max: 1e6 })
    : row.target_cpa;
  const nextTargetRoas = payload.targetRoas !== undefined
    ? parseOptionalNum(payload.targetRoas, { min: 0.1, max: 100 })
    : row.target_roas;
  const nextTargetCtr = payload.targetCtr !== undefined
    ? parseOptionalNum(payload.targetCtr, { min: 0.05, max: 100 })
    : row.target_ctr;
  const nextTargetAtcRate = payload.targetAtcRate !== undefined
    ? parseOptionalNum(payload.targetAtcRate, { min: 0.1, max: 100 })
    : row.target_atc_rate;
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
      source_images_json = ?, format_options_json = ?, carousel_slides_json = ?,
      ready_assets_json = ?, landing_page_url = ?, utm_config_json = ?,
      daily_budget = ?, total_budget = ?, test_days = ?, budget_currency = ?, usd_to_twd_rate = ?,
      bid_strategy = ?, bid_amount = ?, target_audience = ?, audience_config_json = ?,
      meta_ad_account_id = ?, meta_page_id = ?, meta_ig_actor_id = ?, meta_pixel_id = ?,
      meta_optimization_goal = ?, meta_conversion_event = ?, tw_ad_disclaimer_json = ?,
      meta_initial_status = ?, schedule_start_time = ?, schedule_end_time = ?,
      target_cpa = ?, target_roas = ?, target_ctr = ?, target_atc_rate = ?, stop_loss_spend = ?,
      scale_rule = ?, preset_note = ?, perf_tier = ?,
      updated_by = ?, updated_at = ?
    WHERE id = ?
  `).run(
    nextChannel, nextType, nextTitle, nextAngle, nextHook, nextPrimaryCopy,
    nextHeadline, nextCta, nextVisualDirection, nextImageUrl,
    JSON.stringify(nextSrcImgs), JSON.stringify(nextFmtOpts), JSON.stringify(nextSlides),
    JSON.stringify(nextReadyAssets), nextLanding, JSON.stringify(nextUtm),
    nextDailyBudget, nextTotalBudget, nextTestDays, nextCurrency, nextUsdRate,
    nextBidStrategy, nextBidAmount, nextAudience, JSON.stringify(nextAudCfg),
    nextMetaAdAccountId, nextMetaPageId, nextMetaIgActorId, nextMetaPixelId,
    nextMetaOptGoal, nextMetaConvEvent, JSON.stringify(nextTwDisc),
    nextMetaInitStatus, nextSchedStart, nextSchedEnd,
    nextTargetCpa, nextTargetRoas, nextTargetCtr, nextTargetAtcRate, nextStopLossSpend,
    nextScaleRule, nextPresetNote, nextPerfTier,
    actor, now, row.id
  );

  if (payload.perfTier !== undefined && row.creative_id) {
    try {
      d.prepare('UPDATE product_test_creatives SET perf_tier = ?, updated_at = ? WHERE id = ?')
        .run(nextPerfTier, now, row.creative_id);
    } catch (e) {}
  }

  const updated = d.prepare('SELECT * FROM ad_flow_materials WHERE id = ?').get(row.id);
  const metricsMap = loadMaterialMetricsMap(d, settings);
  return {
    ok: true,
    material: hydrateMaterialRow(updated, metricsMap[row.id] || null, settings)
  };
}

function setAdFlowMaterialStatus(d, dbMod, materialId, payload = {}, actor = 'admin') {
  const row = d.prepare('SELECT * FROM ad_flow_materials WHERE id = ?').get(String(materialId || ''));
  if (!row) throw createHttpError(404, '流转素材不存在');

  const settings = getAdAutomationSettings(d);
  let targetStatus = '';
  if (payload.status !== undefined) {
    targetStatus = normalizePrepStatus(payload.status);
  } else if (payload.ready !== undefined) {
    targetStatus = payload.ready ? 'bot_ready' : 'pending_review';
  } else {
    throw createHttpError(400, '缺少目标状态参数');
  }

  const fmtOpts = normalizeFormatOptions(safeJsonParse(row.format_options_json, {}), row.creative_type, [row.visual_direction, row.title]);
  const readyAssets = normalizeReadyAssets(safeJsonParse(row.ready_assets_json, {}), row.creative_type, row.image_url || '');
  const assetCheck = evaluateReadyAssets(row.creative_type, fmtOpts, readyAssets);

  if (targetStatus === 'bot_ready' && !assetCheck.complete) {
    throw createHttpError(
      400,
      `成图尚未配齐，无法确认「可供 Bot 取用」：${assetCheck.missingItems.join('；')}`,
      'READY_ASSETS_INCOMPLETE'
    );
  }

  const now = nowIso();
  const sentAtNorm = normalizeShanghaiTime(row.sent_at) || now;
  const safeReadyAt = now >= sentAtNorm ? now : sentAtNorm;

  if (targetStatus === 'bot_ready') {
    d.prepare(`
      UPDATE ad_flow_materials SET
        prep_status = 'bot_ready',
        bot_ready_at = ?,
        bot_ready_by = ?,
        updated_by = ?,
        updated_at = ?
      WHERE id = ?
    `).run(safeReadyAt, actor, actor, now, row.id);
  } else {
    d.prepare(`
      UPDATE ad_flow_materials SET
        prep_status = ?,
        updated_by = ?,
        updated_at = ?
      WHERE id = ?
    `).run(targetStatus, actor, now, row.id);
  }

  const updated = d.prepare('SELECT * FROM ad_flow_materials WHERE id = ?').get(row.id);
  const metricsMap = loadMaterialMetricsMap(d, settings);
  const lbl = (PREP_STATUS_META[targetStatus] || PREP_STATUS_META.pending_review).label;
  return {
    ok: true,
    material: hydrateMaterialRow(updated, metricsMap[row.id] || null, settings),
    notice: `素材 ${row.creative_code || row.id} 状态已更新为「${lbl}」`
  };
}

function setAdFlowMaterialBotReady(d, dbMod, materialId, payload = {}, actor = 'admin') {
  return setAdFlowMaterialStatus(d, dbMod, materialId, {
    status: payload.status !== undefined ? payload.status : (payload.ready ? 'bot_ready' : 'pending_review')
  }, actor);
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
        usdToTwdRate: settings.usdToTwdRate,
        bidStrategy: settings.defaultBidStrategy,
        bidAmount: settings.defaultBidAmount,
        targetAudience: settings.defaultTargetAudience || summarizeAudienceConfig(settings.defaultAudienceConfig),
        audienceConfig: settings.defaultAudienceConfig,
        metaAdAccountId: settings.defaultMetaAdAccountId,
        metaPageId: settings.defaultMetaPageId,
        metaIgActorId: settings.defaultMetaIgActorId,
        metaPixelId: settings.defaultMetaPixelId,
        metaOptimizationGoal: settings.defaultMetaOptimizationGoal,
        metaConversionEvent: settings.defaultMetaConversionEvent,
        twAdDisclaimer: settings.defaultTwAdDisclaimer,
        metaInitialStatus: settings.defaultMetaInitialStatus,
        scheduleStartTime: settings.defaultScheduleStartTime,
        scheduleEndTime: settings.defaultScheduleEndTime,
        utmConfig: settings.defaultUtmConfig,
        landingPageTemplate: settings.landingPageTemplate,
        targetCpa: settings.defaultTargetCpa,
        targetRoas: settings.defaultTargetRoas,
        targetCtr: settings.defaultTargetCtr,
        targetAtcRate: settings.defaultTargetAtcRate,
        stopLossSpend: settings.defaultStopLossSpend,
        scaleRule: settings.defaultScaleRule,
        presetNote: settings.defaultPresetNote
      }
    : (payload.preset && typeof payload.preset === 'object' ? payload.preset : {});

  const now = nowIso();
  const stmt = d.prepare(`
    UPDATE ad_flow_materials SET
      daily_budget = ?, total_budget = ?, test_days = ?, budget_currency = ?, usd_to_twd_rate = ?,
      bid_strategy = ?, bid_amount = ?, target_audience = ?, audience_config_json = ?,
      meta_ad_account_id = ?, meta_page_id = ?, meta_ig_actor_id = ?, meta_pixel_id = ?,
      meta_optimization_goal = ?, meta_conversion_event = ?, tw_ad_disclaimer_json = ?,
      meta_initial_status = ?, schedule_start_time = ?, schedule_end_time = ?,
      landing_page_url = ?, utm_config_json = ?,
      target_cpa = ?, target_roas = ?, target_ctr = ?, target_atc_rate = ?, stop_loss_spend = ?,
      scale_rule = ?, preset_note = ?,
      updated_by = ?, updated_at = ?
    WHERE id = ?
  `);

  let updatedCount = 0;
  for (const id of ids) {
    const row = d.prepare('SELECT * FROM ad_flow_materials WHERE id = ?').get(id);
    if (!row) continue;
    const nextLp = src.landingPageTemplate
      ? buildLandingPageUrl(src.landingPageTemplate, row.product_id, row.creative_code, row.id, row.channel)
      : row.landing_page_url;
    stmt.run(
      src.dailyBudget !== undefined ? parseOptionalNum(src.dailyBudget, { min: 1, max: 1e7 }) : row.daily_budget,
      src.totalBudget !== undefined ? parseOptionalNum(src.totalBudget, { min: 1, max: 1e8 }) : row.total_budget,
      src.testDays !== undefined ? parseOptionalNum(src.testDays, { min: 1, max: 365, integer: true }) : row.test_days,
      src.budgetCurrency !== undefined ? normalizeCurrency(src.budgetCurrency, 'TWD') : normalizeCurrency(row.budget_currency, 'TWD'),
      src.usdToTwdRate !== undefined ? normalizeUsdRate(src.usdToTwdRate, settings.usdToTwdRate) : normalizeUsdRate(row.usd_to_twd_rate, settings.usdToTwdRate),
      src.bidStrategy !== undefined ? (BID_STRATEGY_LABELS[src.bidStrategy] !== undefined ? String(src.bidStrategy || '') : '') : (row.bid_strategy || ''),
      src.bidAmount !== undefined ? parseOptionalNum(src.bidAmount, { min: 1, max: 1e6 }) : row.bid_amount,
      src.targetAudience !== undefined ? String(src.targetAudience || '').trim() : (row.target_audience || ''),
      src.audienceConfig !== undefined ? JSON.stringify(normalizeAudienceConfig(src.audienceConfig)) : (row.audience_config_json || '{}'),
      src.metaAdAccountId !== undefined ? String(src.metaAdAccountId || '').trim() : (row.meta_ad_account_id || ''),
      src.metaPageId !== undefined ? String(src.metaPageId || '').trim() : (row.meta_page_id || ''),
      src.metaIgActorId !== undefined ? String(src.metaIgActorId || '').trim() : (row.meta_ig_actor_id || ''),
      src.metaPixelId !== undefined ? String(src.metaPixelId || '').trim() : (row.meta_pixel_id || ''),
      src.metaOptimizationGoal !== undefined ? String(src.metaOptimizationGoal || 'OFFSITE_CONVERSIONS') : (row.meta_optimization_goal || 'OFFSITE_CONVERSIONS'),
      src.metaConversionEvent !== undefined ? String(src.metaConversionEvent || 'PURCHASE') : (row.meta_conversion_event || 'PURCHASE'),
      src.twAdDisclaimer !== undefined ? JSON.stringify(normalizeTwAdDisclaimer(src.twAdDisclaimer)) : (row.tw_ad_disclaimer_json || '{}'),
      src.metaInitialStatus !== undefined ? String(src.metaInitialStatus || 'PAUSED') : (row.meta_initial_status || 'PAUSED'),
      src.scheduleStartTime !== undefined ? String(src.scheduleStartTime || '').trim() : (row.schedule_start_time || ''),
      src.scheduleEndTime !== undefined ? String(src.scheduleEndTime || '').trim() : (row.schedule_end_time || ''),
      nextLp,
      src.utmConfig !== undefined ? JSON.stringify(normalizeUtmConfig(src.utmConfig, settings.defaultUtmConfig)) : (row.utm_config_json || '{}'),
      src.targetCpa !== undefined ? parseOptionalNum(src.targetCpa, { min: 1, max: 1e6 }) : row.target_cpa,
      src.targetRoas !== undefined ? parseOptionalNum(src.targetRoas, { min: 0.1, max: 100 }) : row.target_roas,
      src.targetCtr !== undefined ? parseOptionalNum(src.targetCtr, { min: 0.05, max: 100 }) : row.target_ctr,
      src.targetAtcRate !== undefined ? parseOptionalNum(src.targetAtcRate, { min: 0.1, max: 100 }) : row.target_atc_rate,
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
    notice: `已为 ${updatedCount} 条素材应用完整 Meta 投放预设（含账户、Pixel、UTM 落地页与 USD↔TWD 口径）`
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
   5. 数据回传（按「素材 + 日期」严格覆盖更新，含加购数与币种换算，首笔消耗自动切「投放中」）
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

  const settings = getAdAutomationSettings(d);
  const now = nowIso();
  // 严格按 (material_id, metric_date) 覆盖更新，绝不重复累加
  const upsertStmt = d.prepare(`
    INSERT INTO ad_material_metrics (
      id, material_id, creative_id, creative_code, product_id, metric_date,
      spend, currency, exchange_rate, impressions, clicks, add_to_cart_count,
      orders_count, purchase_value, roas_7d,
      meta_ad_id, meta_adset_id, meta_campaign_id, raw_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(material_id, metric_date) DO UPDATE SET
      spend = excluded.spend,
      currency = excluded.currency,
      exchange_rate = excluded.exchange_rate,
      impressions = excluded.impressions,
      clicks = excluded.clicks,
      add_to_cart_count = excluded.add_to_cart_count,
      orders_count = excluded.orders_count,
      purchase_value = excluded.purchase_value,
      roas_7d = excluded.roas_7d,
      meta_ad_id = CASE WHEN excluded.meta_ad_id <> '' THEN excluded.meta_ad_id ELSE ad_material_metrics.meta_ad_id END,
      meta_adset_id = CASE WHEN excluded.meta_adset_id <> '' THEN excluded.meta_adset_id ELSE ad_material_metrics.meta_adset_id END,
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
    const currency = normalizeCurrency(rec.currency || rec.spendCurrency || mat.budget_currency || 'TWD', 'TWD');
    const exchangeRate = normalizeUsdRate(rec.exchangeRate || rec.usdToTwdRate || mat.usd_to_twd_rate || settings.usdToTwdRate);

    const spend = Math.max(0, Math.round((Number(rec.spend) || 0) * 100) / 100);
    const impressions = Math.max(0, Math.round(Number(rec.impressions) || 0));
    const clicks = Math.max(0, Math.round(Number(rec.clicks) || 0));
    const rawAtc = rec.addToCartCount != null ? rec.addToCartCount
      : (rec.add_to_cart_count != null ? rec.add_to_cart_count
        : (rec.addToCart != null ? rec.addToCart : rec.atcCount));
    const addToCartCount = Math.max(0, Math.round(Number(rawAtc) || 0));
    const ordersCount = Math.max(0, Math.round(Number(rec.ordersCount != null ? rec.ordersCount : rec.orders_count) || 0));
    const purchaseValue = Math.max(0, Math.round((Number(rec.purchaseValue != null ? rec.purchaseValue : rec.purchase_value) || 0) * 100) / 100);

    // 统一口径计算 ROAS（若传入 roas7d 且合法则沿用，否则按同币种计算）
    const roasRaw = rec.roas7d != null ? rec.roas7d : rec.roas_7d;
    const roas7d = roasRaw != null && Number.isFinite(Number(roasRaw))
      ? Math.round(Number(roasRaw) * 100) / 100
      : (spend > 0 ? Math.round((purchaseValue / spend) * 100) / 100 : 0);

    const metaAdId = String(rec.metaAdId || rec.meta_ad_id || '').trim();
    const metaAdsetId = String(rec.metaAdsetId || rec.meta_adset_id || '').trim();
    const metaCampaignId = String(rec.metaCampaignId || rec.meta_campaign_id || '').trim();

    const rowId = genId('amm');
    upsertStmt.run(
      rowId,
      mat.id,
      mat.creative_id,
      mat.creative_code,
      Number(mat.product_id),
      metricDate,
      spend,
      currency,
      exchangeRate,
      impressions,
      clicks,
      addToCartCount,
      ordersCount,
      purchaseValue,
      roas7d,
      metaAdId,
      metaAdsetId,
      metaCampaignId,
      JSON.stringify(rec),
      now,
      now
    );

    // 同步 Meta ID，并在收到首笔消耗 (spend > 0) 时自动切换状态为「投放中 (running)」
    const curStatus = normalizePrepStatus(mat.prep_status);
    const shouldAutoRun = spend > 0 && (curStatus === 'bot_ready' || curStatus === 'draft_created' || curStatus === 'pending_review');
    const nextStatus = shouldAutoRun ? 'running' : curStatus;
    const nextExtRef = metaAdId || metaAdsetId || metaCampaignId || mat.external_ad_ref || '';

    d.prepare(`
      UPDATE ad_flow_materials SET
        prep_status = ?,
        meta_ad_id = CASE WHEN ? <> '' THEN ? ELSE meta_ad_id END,
        meta_adset_id = CASE WHEN ? <> '' THEN ? ELSE meta_adset_id END,
        meta_campaign_id = CASE WHEN ? <> '' THEN ? ELSE meta_campaign_id END,
        external_ad_ref = CASE WHEN ? <> '' THEN ? ELSE external_ad_ref END,
        updated_at = ?
      WHERE id = ?
    `).run(
      nextStatus,
      metaAdId, metaAdId,
      metaAdsetId, metaAdsetId,
      metaCampaignId, metaCampaignId,
      nextExtRef, nextExtRef,
      now,
      mat.id
    );

    const spendTwd = convertCurrency(spend, currency, 'TWD', exchangeRate) || 0;
    const spendUsd = convertCurrency(spend, currency, 'USD', exchangeRate) || 0;
    const valueTwd = convertCurrency(purchaseValue, currency, 'TWD', exchangeRate) || 0;
    const valueUsd = convertCurrency(purchaseValue, currency, 'USD', exchangeRate) || 0;

    upserted.push({
      materialId: mat.id,
      creativeId: mat.creative_id,
      creativeCode: mat.creative_code,
      productId: Number(mat.product_id),
      metricDate,
      currency,
      exchangeRate,
      spend,
      spendTwd,
      spendUsd,
      impressions,
      clicks,
      addToCartCount,
      ordersCount,
      purchaseValue,
      purchaseValueTwd: valueTwd,
      purchaseValueUsd: valueUsd,
      roas7d,
      status: nextStatus,
      statusLabel: (PREP_STATUS_META[nextStatus] || PREP_STATUS_META.pending_review).label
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

function loadMaterialMetricsMap(d, settings) {
  const globalRate = normalizeUsdRate(settings && settings.usdToTwdRate, DEFAULT_USD_TO_TWD_RATE);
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
        currency: normalizeCurrency(r.currency, 'TWD'),
        spend: 0, // 统一 TWD 口径
        spendTwd: 0,
        spendUsd: 0,
        impressions: 0,
        clicks: 0,
        addToCartCount: 0,
        ordersCount: 0,
        purchaseValue: 0, // 统一 TWD 口径
        purchaseValueTwd: 0,
        purchaseValueUsd: 0,
        roas7d: 0,
        ctrPct: 0,
        atcRatePct: 0,
        cpa: 0, // 统一 TWD 口径
        cpaTwd: 0,
        cpaUsd: 0,
        costPerAtcTwd: 0,
        costPerAtcUsd: 0,
        metaAdId: r.meta_ad_id || '',
        metaAdsetId: r.meta_adset_id || '',
        metaCampaignId: r.meta_campaign_id || '',
        dailyRows: []
      };
    }
    const agg = map[mid];
    const rowCur = normalizeCurrency(r.currency, 'TWD');
    const rowRate = normalizeUsdRate(r.exchange_rate, globalRate);
    const rawSpend = Number(r.spend) || 0;
    const rawVal = Number(r.purchase_value) || 0;
    const rowSpendTwd = convertCurrency(rawSpend, rowCur, 'TWD', rowRate) || 0;
    const rowSpendUsd = convertCurrency(rawSpend, rowCur, 'USD', rowRate) || 0;
    const rowValTwd = convertCurrency(rawVal, rowCur, 'TWD', rowRate) || 0;
    const rowValUsd = convertCurrency(rawVal, rowCur, 'USD', rowRate) || 0;
    const rowAtc = Number(r.add_to_cart_count) || 0;

    agg.daysCount += 1;
    agg.spendTwd = Math.round((agg.spendTwd + rowSpendTwd) * 100) / 100;
    agg.spendUsd = Math.round((agg.spendUsd + rowSpendUsd) * 100) / 100;
    agg.spend = agg.spendTwd;
    agg.impressions += Number(r.impressions) || 0;
    agg.clicks += Number(r.clicks) || 0;
    agg.addToCartCount += rowAtc;
    agg.ordersCount += Number(r.orders_count) || 0;
    agg.purchaseValueTwd = Math.round((agg.purchaseValueTwd + rowValTwd) * 100) / 100;
    agg.purchaseValueUsd = Math.round((agg.purchaseValueUsd + rowValUsd) * 100) / 100;
    agg.purchaseValue = agg.purchaseValueTwd;

    if (!agg.metaAdId && r.meta_ad_id) agg.metaAdId = r.meta_ad_id;
    if (!agg.metaAdsetId && r.meta_adset_id) agg.metaAdsetId = r.meta_adset_id;
    if (!agg.metaCampaignId && r.meta_campaign_id) agg.metaCampaignId = r.meta_campaign_id;

    if (agg.dailyRows.length < 14) {
      agg.dailyRows.push({
        metricDate: r.metric_date,
        currency: rowCur,
        exchangeRate: rowRate,
        spend: rawSpend,
        spendTwd: rowSpendTwd,
        spendUsd: rowSpendUsd,
        impressions: Number(r.impressions) || 0,
        clicks: Number(r.clicks) || 0,
        addToCartCount: rowAtc,
        ordersCount: Number(r.orders_count) || 0,
        purchaseValue: rawVal,
        purchaseValueTwd: rowValTwd,
        purchaseValueUsd: rowValUsd,
        roas7d: Number(r.roas_7d) || 0,
        metaAdId: r.meta_ad_id || '',
        metaAdsetId: r.meta_adset_id || '',
        metaCampaignId: r.meta_campaign_id || ''
      });
    }
  }

  for (const mid of Object.keys(map)) {
    const agg = map[mid];
    agg.ctrPct = agg.impressions > 0 ? Math.round((agg.clicks / agg.impressions) * 10000) / 100 : 0;
    agg.atcRatePct = agg.clicks > 0 ? Math.round((agg.addToCartCount / agg.clicks) * 10000) / 100 : 0;
    agg.cpaTwd = agg.ordersCount > 0 ? Math.round((agg.spendTwd / agg.ordersCount) * 100) / 100 : 0;
    agg.cpaUsd = agg.ordersCount > 0 ? Math.round((agg.spendUsd / agg.ordersCount) * 100) / 100 : 0;
    agg.cpa = agg.cpaTwd;
    agg.costPerAtcTwd = agg.addToCartCount > 0 ? Math.round((agg.spendTwd / agg.addToCartCount) * 100) / 100 : 0;
    agg.costPerAtcUsd = agg.addToCartCount > 0 ? Math.round((agg.spendUsd / agg.addToCartCount) * 100) / 100 : 0;
    agg.roas7d = agg.spendTwd > 0 ? Math.round((agg.purchaseValueTwd / agg.spendTwd) * 100) / 100 : 0;
  }

  return map;
}

function evaluateMaterialGoalRules(row, metrics, settings) {
  const m = metrics || {
    daysCount: 0, spend: 0, spendTwd: 0, spendUsd: 0, impressions: 0, clicks: 0,
    addToCartCount: 0, atcRatePct: 0, ordersCount: 0,
    purchaseValue: 0, purchaseValueTwd: 0, purchaseValueUsd: 0,
    roas7d: 0, ctrPct: 0, cpa: 0, cpaTwd: 0, cpaUsd: 0
  };
  const presetCur = normalizeCurrency(row.budget_currency, 'TWD');
  const rate = normalizeUsdRate(row.usd_to_twd_rate || (settings && settings.usdToTwdRate), DEFAULT_USD_TO_TWD_RATE);

  const targetCpaRaw = row.target_cpa != null ? Number(row.target_cpa) : null;
  const targetCpaTwd = targetCpaRaw != null ? convertCurrency(targetCpaRaw, presetCur, 'TWD', rate) : null;
  const targetCpaUsd = targetCpaRaw != null ? convertCurrency(targetCpaRaw, presetCur, 'USD', rate) : null;

  const targetRoas = row.target_roas != null ? Number(row.target_roas) : null;
  const targetCtr = row.target_ctr != null ? Number(row.target_ctr) : null;
  const targetAtcRate = row.target_atc_rate != null ? Number(row.target_atc_rate) : null;

  const stopLossRaw = row.stop_loss_spend != null ? Number(row.stop_loss_spend) : null;
  const stopLossTwd = stopLossRaw != null ? convertCurrency(stopLossRaw, presetCur, 'TWD', rate) : null;
  const stopLossUsd = stopLossRaw != null ? convertCurrency(stopLossRaw, presetCur, 'USD', rate) : null;
  const scaleRule = String(row.scale_rule || '').trim();

  if (!m.daysCount || (m.spendTwd <= 0 && m.impressions <= 0 && m.ordersCount <= 0 && m.addToCartCount <= 0)) {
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
  if (targetCpaTwd != null && targetCpaTwd > 0) {
    totalGoals++;
    const ok = m.ordersCount > 0 && m.cpaTwd <= targetCpaTwd;
    if (ok) passedGoals++;
    checks.push({
      key: 'cpa',
      label: `目标 CPA ≤ NT$${targetCpaTwd} ($${targetCpaUsd})`,
      actual: m.ordersCount > 0 ? `NT$${m.cpaTwd} ($${m.cpaUsd})` : '尚无成交',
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
  if (targetAtcRate != null && targetAtcRate > 0) {
    totalGoals++;
    const ok = m.addToCartCount > 0 && m.atcRatePct >= targetAtcRate;
    if (ok) passedGoals++;
    checks.push({
      key: 'atc_rate',
      label: `目标加购率 ≥ ${targetAtcRate}%`,
      actual: `${m.atcRatePct}%（${m.addToCartCount} 次加购）`,
      ok
    });
  }

  let stopLossTriggered = false;
  if (stopLossTwd != null && stopLossTwd > 0) {
    const zeroAtcZeroOrder = m.ordersCount === 0 && m.addToCartCount === 0;
    const lowAtcNoOrder = m.ordersCount === 0 && targetAtcRate != null && m.atcRatePct < targetAtcRate;
    const unprofitable = m.ordersCount === 0
      ? (zeroAtcZeroOrder || lowAtcNoOrder || m.spendTwd >= stopLossTwd)
      : (targetRoas != null ? m.roas7d < targetRoas : m.roas7d < 1.2);
    stopLossTriggered = m.spendTwd >= stopLossTwd && unprofitable;
    const reasonSuffix = zeroAtcZeroOrder
      ? ' · 零加购零成交'
      : (m.ordersCount === 0 ? ` · 加购 ${m.addToCartCount} 次(${m.atcRatePct}%) 暂未成交` : '');
    checks.push({
      key: 'stop_loss',
      label: `止损线 NT$${stopLossTwd} ($${stopLossUsd})`,
      actual: stopLossTriggered
        ? `已触碰（花费 NT$${m.spendTwd} / $${m.spendUsd}${reasonSuffix}）`
        : `未触碰（花费 NT$${m.spendTwd} / $${m.spendUsd}）`,
      ok: !stopLossTriggered
    });
  }

  const atcHealthyForScale = targetAtcRate != null
    ? (m.addToCartCount > 0 && m.atcRatePct >= targetAtcRate)
    : (m.ordersCount >= 1 || m.addToCartCount >= 3);

  const scaleEligible = !stopLossTriggered && atcHealthyForScale && (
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
  } else if (m.spendTwd > 0 && m.roas7d < 1.0) {
    verdict = 'loss_making';
    verdictLabel = '偏亏待优化';
  }

  return {
    verdict,
    verdictLabel,
    stopLossTriggered,
    scaleEligible,
    unifiedCurrency: 'TWD',
    exchangeRate: rate,
    checks
  };
}

/* ============================================================================
   6. Hydrate、Bot 对外接口与后台 Bootstrap / Summary
   ============================================================================ */

function hydrateMaterialRow(row, metricsObj, settings) {
  const globalRate = normalizeUsdRate(settings && settings.usdToTwdRate, DEFAULT_USD_TO_TWD_RATE);
  const sourceImages = normalizeSourceImages(safeJsonParse(row.source_images_json, []));
  const formatOptions = normalizeFormatOptions(safeJsonParse(row.format_options_json, {}), row.creative_type, [row.visual_direction, row.title]);
  const carouselSlides = safeJsonParse(row.carousel_slides_json, []);
  const readyAssetsRaw = safeJsonParse(row.ready_assets_json, {});
  const readyAssets = normalizeReadyAssets(readyAssetsRaw, row.creative_type, row.image_url || '');
  const readyAssetStatus = evaluateReadyAssets(row.creative_type, formatOptions, readyAssets);
  const prepStatus = normalizePrepStatus(row.prep_status);

  const metrics = metricsObj || {
    materialId: row.id,
    daysCount: 0,
    lastMetricDate: '',
    currency: 'TWD',
    spend: 0,
    spendTwd: 0,
    spendUsd: 0,
    impressions: 0,
    clicks: 0,
    addToCartCount: 0,
    ordersCount: 0,
    purchaseValue: 0,
    purchaseValueTwd: 0,
    purchaseValueUsd: 0,
    roas7d: 0,
    ctrPct: 0,
    atcRatePct: 0,
    cpa: 0,
    cpaTwd: 0,
    cpaUsd: 0,
    costPerAtcTwd: 0,
    costPerAtcUsd: 0,
    metaAdId: '',
    metaAdsetId: '',
    metaCampaignId: '',
    dailyRows: []
  };

  const rate = normalizeUsdRate(row.usd_to_twd_rate, globalRate);
  const budgetCurrency = normalizeCurrency(row.budget_currency, 'TWD');
  const dailyBudget = row.daily_budget != null ? Number(row.daily_budget) : null;
  const totalBudget = row.total_budget != null ? Number(row.total_budget) : null;
  const bidAmount = row.bid_amount != null ? Number(row.bid_amount) : null;
  const targetCpa = row.target_cpa != null ? Number(row.target_cpa) : null;
  const stopLossSpend = row.stop_loss_spend != null ? Number(row.stop_loss_spend) : null;

  const audienceConfig = normalizeAudienceConfig(safeJsonParse(row.audience_config_json, {}));
  const twAdDisclaimer = normalizeTwAdDisclaimer(safeJsonParse(row.tw_ad_disclaimer_json, {}));
  const utmConfig = normalizeUtmConfig(
    safeJsonParse(row.utm_config_json, {}),
    (settings && settings.defaultUtmConfig) || DEFAULT_UTM_CONFIG
  );

  const baseLandingUrl = String(row.landing_page_url || '').trim()
    || buildLandingPageUrl(
      (settings && settings.landingPageTemplate) || DEFAULT_LANDING_PAGE_TEMPLATE,
      row.product_id,
      row.creative_code,
      row.id,
      row.channel
    );
  const finalLandingPageUrl = buildFinalLandingUrl(baseLandingUrl, utmConfig, {
    productId: row.product_id,
    creativeCode: row.creative_code,
    materialId: row.id,
    channel: row.channel
  });

  const goalEvaluation = evaluateMaterialGoalRules(row, metrics, settings);

  const metaAdAccountId = String(row.meta_ad_account_id || '').trim();
  const metaPageId = String(row.meta_page_id || '').trim();
  const metaIgActorId = String(row.meta_ig_actor_id || '').trim();
  const metaPixelId = String(row.meta_pixel_id || '').trim();
  const metaOptimizationGoal = String(row.meta_optimization_goal || 'OFFSITE_CONVERSIONS').trim();
  const metaConversionEvent = String(row.meta_conversion_event || 'PURCHASE').trim();
  const metaInitialStatus = String(row.meta_initial_status || 'PAUSED').trim();
  const scheduleStartTime = String(row.schedule_start_time || '').trim();
  const scheduleEndTime = String(row.schedule_end_time || '').trim();

  const metaCampaignId = String(row.meta_campaign_id || metrics.metaCampaignId || '').trim();
  const metaAdsetId = String(row.meta_adset_id || metrics.metaAdsetId || '').trim();
  const metaAdId = String(row.meta_ad_id || metrics.metaAdId || '').trim();

  const hasPreset = Boolean(
    dailyBudget != null || totalBudget != null || row.test_days != null
    || row.bid_strategy || bidAmount != null || row.target_audience
    || targetCpa != null || row.target_roas != null || row.target_ctr != null
    || row.target_atc_rate != null || stopLossSpend != null || row.scale_rule || row.preset_note
    || metaAdAccountId || metaPageId || metaPixelId
  );

  const metaMissingFields = [];
  if (!metaAdAccountId) metaMissingFields.push('广告账户');
  if (!metaPageId) metaMissingFields.push('主页/IG');
  if (!metaPixelId) metaMissingFields.push('Pixel');
  if (twAdDisclaimer.required && (!twAdDisclaimer.beneficiary || !twAdDisclaimer.payer)) {
    metaMissingFields.push('台湾广告实名声明');
  }

  const sentAt = normalizeShanghaiTime(row.sent_at);
  let botReadyAt = normalizeShanghaiTime(row.bot_ready_at);
  if (botReadyAt && sentAt && botReadyAt < sentAt) botReadyAt = sentAt;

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
    hook: (row.creative_type === 'image_ad' || row.creative_type === 'carousel') ? '' : (row.hook || formatOptions.first3sHook || ''),
    primaryCopy: row.primary_copy || '',
    headline: row.headline || '',
    cta: row.cta || '立即選購',
    visualDirection: row.visual_direction || '',
    imageUrl: row.image_url || '',
    sourceImages,
    formatOptions,
    carouselSlides: Array.isArray(carouselSlides) ? carouselSlides : [],
    readyAssets,
    readyAssetStatus,
    landingPageUrl: baseLandingUrl,
    utmConfig,
    finalLandingPageUrl,
    prepStatus,
    status: prepStatus,
    prepStatusLabel: (PREP_STATUS_META[prepStatus] || PREP_STATUS_META.pending_review).label,
    statusLabel: (PREP_STATUS_META[prepStatus] || PREP_STATUS_META.pending_review).label,
    botReadyAt,
    botReadyBy: row.bot_ready_by || '',
    preset: {
      dailyBudget,
      totalBudget,
      testDays: row.test_days != null ? Number(row.test_days) : null,
      budgetCurrency,
      usdToTwdRate: rate,
      twdEquivalent: {
        dailyBudget: convertCurrency(dailyBudget, budgetCurrency, 'TWD', rate),
        totalBudget: convertCurrency(totalBudget, budgetCurrency, 'TWD', rate),
        bidAmount: convertCurrency(bidAmount, budgetCurrency, 'TWD', rate),
        targetCpa: convertCurrency(targetCpa, budgetCurrency, 'TWD', rate),
        stopLossSpend: convertCurrency(stopLossSpend, budgetCurrency, 'TWD', rate)
      },
      usdEquivalent: {
        dailyBudget: convertCurrency(dailyBudget, budgetCurrency, 'USD', rate),
        totalBudget: convertCurrency(totalBudget, budgetCurrency, 'USD', rate),
        bidAmount: convertCurrency(bidAmount, budgetCurrency, 'USD', rate),
        targetCpa: convertCurrency(targetCpa, budgetCurrency, 'USD', rate),
        stopLossSpend: convertCurrency(stopLossSpend, budgetCurrency, 'USD', rate)
      },
      bidStrategy: row.bid_strategy || '',
      bidStrategyLabel: BID_STRATEGY_LABELS[row.bid_strategy || ''] || row.bid_strategy || '',
      bidAmount,
      targetAudience: row.target_audience || summarizeAudienceConfig(audienceConfig),
      audienceConfig,
      metaAdAccountId,
      metaPageId,
      metaIgActorId,
      metaPixelId,
      metaOptimizationGoal,
      metaOptimizationGoalLabel: META_OPTIMIZATION_GOAL_LABELS[metaOptimizationGoal] || metaOptimizationGoal,
      metaConversionEvent,
      metaConversionEventLabel: META_CONVERSION_EVENT_LABELS[metaConversionEvent] || metaConversionEvent,
      twAdDisclaimer,
      metaInitialStatus,
      metaInitialStatusLabel: META_INITIAL_STATUS_LABELS[metaInitialStatus] || metaInitialStatus,
      scheduleStartTime,
      scheduleEndTime,
      metaMissingFields,
      targetCpa,
      targetRoas: row.target_roas != null ? Number(row.target_roas) : null,
      targetCtr: row.target_ctr != null ? Number(row.target_ctr) : null,
      targetAtcRate: row.target_atc_rate != null ? Number(row.target_atc_rate) : null,
      stopLossSpend,
      scaleRule: row.scale_rule || '',
      presetNote: row.preset_note || '',
      hasPreset
    },
    botFetchCount: Number(row.bot_fetch_count) || 0,
    lastFetchedAt: normalizeShanghaiTime(row.last_fetched_at),
    lastFetchedBy: row.last_fetched_by || '',
    externalAdRef: row.external_ad_ref || metaAdId || metaCampaignId || '',
    metaCampaignId,
    metaAdsetId,
    metaAdId,
    perfTier: row.perf_tier || '',
    perfTierLabel: PERF_TIER_LABELS[row.perf_tier || ''] || '',
    metrics,
    goalEvaluation,
    sentBy: row.sent_by || '',
    sentAt,
    updatedBy: row.updated_by || '',
    updatedAt: normalizeShanghaiTime(row.updated_at)
  };
}

function buildBotMaterialPayload(row, baseUrl, settings) {
  const m = hydrateMaterialRow(row, null, settings);
  const absReadyImages = (m.readyAssetStatus.imageUrls || []).map((u) => toAbsoluteUrl(u, baseUrl)).filter(Boolean);
  const absVideoUrl = toAbsoluteUrl(m.readyAssetStatus.videoUrl, baseUrl);
  const absCoverUrl = toAbsoluteUrl(m.readyAssetStatus.coverUrl, baseUrl);
  const absDirectMediaUrls = (m.readyAssetStatus.directMediaUrls || []).map((u) => toAbsoluteUrl(u, baseUrl)).filter(Boolean);

  return {
    materialId: m.id,
    creativeId: m.creativeId,
    creativeCode: m.creativeCode,
    productId: m.productId,
    sourceSetCode: m.sourceSetCode,
    status: m.prepStatus,
    statusLabel: m.prepStatusLabel,
    channel: m.channel,
    channelLabel: m.channelLabel,
    creativeType: m.creativeType,
    creativeTypeLabel: m.creativeTypeLabel,
    specTag: m.specTag,
    finalLandingPageUrl: m.finalLandingPageUrl,
    readyAssets: {
      complete: m.readyAssetStatus.complete,
      creativeType: m.creativeType,
      requiredCount: m.readyAssetStatus.requiredCount,
      currentCount: m.readyAssetStatus.currentCount,
      imageUrls: absReadyImages,
      videoUrl: absVideoUrl,
      coverUrl: absCoverUrl,
      directMediaUrls: absDirectMediaUrls
    },
    product: {
      productId: m.productId,
      title: m.productTitle,
      sellPrice: m.productPrice,
      totalStock: m.productStock,
      mainImageUrl: toAbsoluteUrl(m.productImageUrl, baseUrl),
      landingPageUrl: m.landingPageUrl,
      finalLandingPageUrl: m.finalLandingPageUrl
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
      readyImageUrls: absReadyImages,
      readyMediaUrls: absDirectMediaUrls,
      videoUrl: absVideoUrl,
      coverUrl: absCoverUrl,
      carouselSlides: m.carouselSlides,
      sourceImages: m.sourceImages.map((si) => ({
        index: si.index,
        label: si.label,
        tag: si.tag,
        url: toAbsoluteUrl(si.url, baseUrl)
      })),
      formatOptions: m.formatOptions
    },
    metaConfig: {
      adAccountId: m.preset.metaAdAccountId,
      pageId: m.preset.metaPageId,
      igActorId: m.preset.metaIgActorId,
      pixelId: m.preset.metaPixelId,
      optimizationGoal: m.preset.metaOptimizationGoal,
      conversionEvent: m.preset.metaConversionEvent,
      twAdDisclaimer: m.preset.twAdDisclaimer,
      initialStatus: m.preset.metaInitialStatus || 'PAUSED',
      schedule: {
        startTime: m.preset.scheduleStartTime,
        endTime: m.preset.scheduleEndTime
      },
      targetAudience: m.preset.targetAudience,
      audienceConfig: m.preset.audienceConfig,
      utmConfig: m.utmConfig,
      finalLandingPageUrl: m.finalLandingPageUrl
    },
    deliveryPreset: {
      dailyBudget: m.preset.dailyBudget,
      totalBudget: m.preset.totalBudget,
      testDays: m.preset.testDays,
      currency: m.preset.budgetCurrency,
      usdToTwdRate: m.preset.usdToTwdRate,
      usdEquivalent: m.preset.usdEquivalent,
      twdEquivalent: m.preset.twdEquivalent,
      bidStrategy: m.preset.bidStrategy,
      bidStrategyLabel: m.preset.bidStrategyLabel,
      bidAmount: m.preset.bidAmount,
      targetAudience: m.preset.targetAudience,
      audienceConfig: m.preset.audienceConfig,
      goals: {
        targetCpa: m.preset.targetCpa,
        targetCpaUsd: m.preset.usdEquivalent.targetCpa,
        targetCpaTwd: m.preset.twdEquivalent.targetCpa,
        targetRoas: m.preset.targetRoas,
        targetCtr: m.preset.targetCtr,
        targetAtcRate: m.preset.targetAtcRate,
        stopLossSpend: m.preset.stopLossSpend,
        stopLossSpendUsd: m.preset.usdEquivalent.stopLossSpend,
        stopLossSpendTwd: m.preset.twdEquivalent.stopLossSpend,
        scaleRule: m.preset.scaleRule
      },
      presetNote: m.preset.presetNote,
      hasPreset: m.preset.hasPreset
    },
    metaRefs: {
      metaCampaignId: m.metaCampaignId,
      metaAdsetId: m.metaAdsetId,
      metaAdId: m.metaAdId,
      externalAdRef: m.externalAdRef
    },
    fetchMeta: {
      botFetchCount: m.botFetchCount,
      lastFetchedAt: m.lastFetchedAt,
      lastFetchedBy: m.lastFetchedBy,
      externalAdRef: m.externalAdRef,
      metaCampaignId: m.metaCampaignId,
      metaAdsetId: m.metaAdsetId,
      metaAdId: m.metaAdId
    },
    sentAt: m.sentAt,
    botReadyAt: m.botReadyAt,
    updatedAt: m.updatedAt
  };
}

function listBotReadyMaterials(d, dbMod, baseUrl = '', query = {}) {
  const settings = getAdAutomationSettings(d);
  const conds = ["prep_status = 'bot_ready'"];
  const params = [];

  if (query.status && PREP_STATUS_META[query.status]) {
    conds[0] = 'prep_status = ?';
    params.push(String(query.status));
  }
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

  const materials = rows.map((r) => buildBotMaterialPayload(r, baseUrl, settings));
  return {
    total: materials.length,
    materials,
    packages: materials
  };
}

function getBotMaterialById(d, dbMod, idOrCode, baseUrl = '') {
  const settings = getAdAutomationSettings(d);
  const key = String(idOrCode || '').trim();
  const row = resolveMaterialRowByKey(d, { materialId: key, creativeId: key, creativeCode: key });
  if (!row) throw createHttpError(404, '未找到对应素材', 'MATERIAL_NOT_FOUND');
  const st = normalizePrepStatus(row.prep_status);
  if (st === 'pending_review') {
    throw createHttpError(409, `素材 ${row.creative_code || row.id} 仍处于「待整理微调」，需配齐成图并由人手动确认为「可供 Bot 取用」后方可取用`, 'MATERIAL_NOT_READY');
  }
  return {
    material: buildBotMaterialPayload(row, baseUrl, settings)
  };
}

function recordBotMaterialFetch(d, dbMod, idOrCode, payload = {}, baseUrl = '') {
  const settings = getAdAutomationSettings(d);
  const key = String(idOrCode || '').trim();
  const row = resolveMaterialRowByKey(d, { materialId: key, creativeId: key, creativeCode: key });
  if (!row) throw createHttpError(404, '未找到对应素材', 'MATERIAL_NOT_FOUND');
  const curStatus = normalizePrepStatus(row.prep_status);
  if (curStatus === 'pending_review') {
    throw createHttpError(409, `素材 ${row.creative_code || row.id} 尚未被人工确认为「可供 Bot 取用」`, 'MATERIAL_NOT_READY');
  }

  const botName = String(payload.botId || payload.agentId || payload.fetchedBy || 'meta_bot').trim();
  const metaCampaignId = String(payload.metaCampaignId || payload.meta_campaign_id || '').trim();
  const metaAdsetId = String(payload.metaAdsetId || payload.meta_adset_id || '').trim();
  const metaAdId = String(payload.metaAdId || payload.meta_ad_id || '').trim();
  const extRef = String(payload.externalAdRef || metaAdId || metaAdsetId || metaCampaignId || '').trim();
  const hasMetaId = Boolean(metaCampaignId || metaAdsetId || metaAdId || extRef);

  // 收到 ack-fetch 的 Meta ID 后自动变为「已建草稿 (draft_created)」（如已进入 running/paused_review 则不回退）
  const nextStatus = (hasMetaId && curStatus === 'bot_ready') ? 'draft_created' : curStatus;
  const now = nowIso();
  const nextCnt = (Number(row.bot_fetch_count) || 0) + 1;

  d.prepare(`
    UPDATE ad_flow_materials SET
      prep_status = ?,
      bot_fetch_count = ?,
      last_fetched_at = ?,
      last_fetched_by = ?,
      meta_campaign_id = CASE WHEN ? <> '' THEN ? ELSE meta_campaign_id END,
      meta_adset_id = CASE WHEN ? <> '' THEN ? ELSE meta_adset_id END,
      meta_ad_id = CASE WHEN ? <> '' THEN ? ELSE meta_ad_id END,
      external_ad_ref = CASE WHEN ? <> '' THEN ? ELSE external_ad_ref END,
      updated_at = ?
    WHERE id = ?
  `).run(
    nextStatus,
    nextCnt, now, botName,
    metaCampaignId, metaCampaignId,
    metaAdsetId, metaAdsetId,
    metaAdId, metaAdId,
    extRef, extRef,
    now, row.id
  );

  const updated = d.prepare('SELECT * FROM ad_flow_materials WHERE id = ?').get(row.id);
  const stMeta = PREP_STATUS_META[nextStatus] || PREP_STATUS_META.bot_ready;
  return {
    ok: true,
    materialId: updated.id,
    creativeId: updated.creative_id,
    creativeCode: updated.creative_code,
    status: nextStatus,
    statusLabel: stMeta.label,
    botFetchCount: Number(updated.bot_fetch_count) || 0,
    lastFetchedAt: updated.last_fetched_at,
    lastFetchedBy: updated.last_fetched_by,
    metaCampaignId: updated.meta_campaign_id || '',
    metaAdsetId: updated.meta_adset_id || '',
    metaAdId: updated.meta_ad_id || '',
    externalAdRef: updated.external_ad_ref || '',
    material: buildBotMaterialPayload(updated, baseUrl, settings)
  };
}

function getAdAutomationSummary(d) {
  const settings = getAdAutomationSettings(d);
  const rate = normalizeUsdRate(settings.usdToTwdRate, DEFAULT_USD_TO_TWD_RATE);
  let row = null;
  let metricsMap = {};
  try {
    row = d.prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN prep_status = 'pending_review' OR prep_status NOT IN ('bot_ready','draft_created','running','paused_review') THEN 1 ELSE 0 END) AS pending_cnt,
        SUM(CASE WHEN prep_status = 'bot_ready' THEN 1 ELSE 0 END) AS bot_ready_cnt,
        SUM(CASE WHEN prep_status = 'draft_created' THEN 1 ELSE 0 END) AS draft_created_cnt,
        SUM(CASE WHEN prep_status = 'running' THEN 1 ELSE 0 END) AS running_cnt,
        SUM(CASE WHEN prep_status = 'paused_review' THEN 1 ELSE 0 END) AS paused_review_cnt,
        SUM(CASE WHEN bot_fetch_count > 0 THEN 1 ELSE 0 END) AS fetched_cnt,
        SUM(CASE WHEN daily_budget IS NOT NULL OR total_budget IS NOT NULL OR test_days IS NOT NULL OR target_audience <> '' OR bid_strategy <> '' OR meta_ad_account_id <> '' THEN 1 ELSE 0 END) AS preset_cnt
      FROM ad_flow_materials
    `).get();
    metricsMap = loadMaterialMetricsMap(d, settings);
  } catch (e) {}

  let totalSpendTwd = 0;
  let totalSpendUsd = 0;
  let totalRevenueTwd = 0;
  let totalRevenueUsd = 0;
  let totalOrders = 0;
  let totalAddToCart = 0;
  let totalClicks = 0;
  const matIds = Object.keys(metricsMap);
  for (const mid of matIds) {
    const m = metricsMap[mid];
    totalSpendTwd += m.spendTwd;
    totalSpendUsd += m.spendUsd;
    totalRevenueTwd += m.purchaseValueTwd;
    totalRevenueUsd += m.purchaseValueUsd;
    totalOrders += m.ordersCount;
    totalAddToCart += m.addToCartCount;
    totalClicks += m.clicks;
  }
  totalSpendTwd = Math.round(totalSpendTwd * 100) / 100;
  totalSpendUsd = Math.round(totalSpendUsd * 100) / 100;
  totalRevenueTwd = Math.round(totalRevenueTwd * 100) / 100;
  totalRevenueUsd = Math.round(totalRevenueUsd * 100) / 100;
  const overallRoas = totalSpendTwd > 0 ? Math.round((totalRevenueTwd / totalSpendTwd) * 100) / 100 : 0;
  const overallAtcRatePct = totalClicks > 0 ? Math.round((totalAddToCart / totalClicks) * 10000) / 100 : 0;

  return {
    materialCount: Number(row && row.total) || 0,
    pendingPrepCount: Number(row && row.pending_cnt) || 0,
    botReadyCount: Number(row && row.bot_ready_cnt) || 0,
    draftCreatedCount: Number(row && row.draft_created_cnt) || 0,
    runningCount: Number(row && row.running_cnt) || 0,
    pausedReviewCount: Number(row && row.paused_review_cnt) || 0,
    botFetchedCount: Number(row && row.fetched_cnt) || 0,
    presetConfiguredCount: Number(row && row.preset_cnt) || 0,
    metricsMaterialCount: matIds.length,
    usdToTwdRate: rate,
    totalSpend: totalSpendTwd,
    totalSpendTwd,
    totalSpendUsd,
    totalRevenue: totalRevenueTwd,
    totalRevenueTwd,
    totalRevenueUsd,
    totalAddToCart,
    overallAtcRatePct,
    totalOrders,
    overallRoas,
    openAlertCount: 0
  };
}

function getAdAutomationBootstrap(d, dbMod, query = {}) {
  const settings = getAdAutomationSettings(d);
  const metricsMap = loadMaterialMetricsMap(d, settings);
  const rows = d.prepare(`
    SELECT * FROM ad_flow_materials
    ORDER BY
      CASE prep_status
        WHEN 'pending_review' THEN 1
        WHEN 'bot_ready' THEN 2
        WHEN 'draft_created' THEN 3
        WHEN 'running' THEN 4
        WHEN 'paused_review' THEN 5
        ELSE 9
      END,
      updated_at DESC,
      sent_at DESC
  `).all();

  const materials = rows.map((r) => hydrateMaterialRow(r, metricsMap[r.id] || null, settings));

  // 按产品 ID 汇总（统一币种 + 加购汇总）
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
        draftCreatedCount: 0,
        runningCount: 0,
        pausedReviewCount: 0,
        botFetchedCount: 0,
        materialIds: [],
        materialCodes: [],
        metricsMaterialCount: 0,
        spend: 0,
        spendTwd: 0,
        spendUsd: 0,
        impressions: 0,
        clicks: 0,
        addToCartCount: 0,
        ordersCount: 0,
        purchaseValue: 0,
        purchaseValueTwd: 0,
        purchaseValueUsd: 0,
        ctrPct: 0,
        atcRatePct: 0,
        cpa: 0,
        cpaTwd: 0,
        cpaUsd: 0,
        roas7d: 0
      };
    }
    const g = prodMap[pid];
    g.materialCount += 1;
    if (m.prepStatus === 'bot_ready') g.botReadyCount += 1;
    if (m.prepStatus === 'draft_created') g.draftCreatedCount += 1;
    if (m.prepStatus === 'running') g.runningCount += 1;
    if (m.prepStatus === 'paused_review') g.pausedReviewCount += 1;
    if (m.botFetchCount > 0) g.botFetchedCount += 1;
    g.materialIds.push(m.id);
    if (m.creativeCode) g.materialCodes.push(m.creativeCode);
    if (m.metrics && m.metrics.daysCount > 0) {
      g.metricsMaterialCount += 1;
      g.spendTwd = Math.round((g.spendTwd + m.metrics.spendTwd) * 100) / 100;
      g.spendUsd = Math.round((g.spendUsd + m.metrics.spendUsd) * 100) / 100;
      g.spend = g.spendTwd;
      g.impressions += m.metrics.impressions;
      g.clicks += m.metrics.clicks;
      g.addToCartCount += m.metrics.addToCartCount || 0;
      g.ordersCount += m.metrics.ordersCount;
      g.purchaseValueTwd = Math.round((g.purchaseValueTwd + m.metrics.purchaseValueTwd) * 100) / 100;
      g.purchaseValueUsd = Math.round((g.purchaseValueUsd + m.metrics.purchaseValueUsd) * 100) / 100;
      g.purchaseValue = g.purchaseValueTwd;
    }
  }

  const productTotals = Object.values(prodMap).map((g) => {
    g.ctrPct = g.impressions > 0 ? Math.round((g.clicks / g.impressions) * 10000) / 100 : 0;
    g.atcRatePct = g.clicks > 0 ? Math.round((g.addToCartCount / g.clicks) * 10000) / 100 : 0;
    g.cpaTwd = g.ordersCount > 0 ? Math.round((g.spendTwd / g.ordersCount) * 100) / 100 : 0;
    g.cpaUsd = g.ordersCount > 0 ? Math.round((g.spendUsd / g.ordersCount) * 100) / 100 : 0;
    g.cpa = g.cpaTwd;
    g.roas7d = g.spendTwd > 0 ? Math.round((g.purchaseValueTwd / g.spendTwd) * 100) / 100 : 0;
    return g;
  }).sort((a, b) => (b.spendTwd - a.spendTwd) || (b.materialCount - a.materialCount));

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
      metaConversionEventLabels: META_CONVERSION_EVENT_LABELS,
      metaOptimizationGoalLabels: META_OPTIMIZATION_GOAL_LABELS,
      metaInitialStatusLabels: META_INITIAL_STATUS_LABELS,
      audienceGenderLabels: AUDIENCE_GENDER_LABELS,
      audiencePlacementLabels: AUDIENCE_PLACEMENT_LABELS,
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
      if (!firstReady) throw createHttpError(400, '暂无「可供 Bot 取用」的素材，请先配齐成图并放行后再联调');
      targetId = firstReady.id;
    }
    const stamp = Date.now().toString().slice(-8);
    return recordBotMaterialFetch(d, dbMod, targetId, {
      botId: payload.botId || 'meta_bot_sandbox',
      metaCampaignId: payload.metaCampaignId || `12021000${stamp}1`,
      metaAdsetId: payload.metaAdsetId || `12021000${stamp}2`,
      metaAdId: payload.metaAdId || `12021000${stamp}3`,
      externalAdRef: payload.externalAdRef || `12021000${stamp}3`
    }, baseUrl);
  }
  if (act === 'push_material_metrics') {
    let targetId = String(payload.materialId || '').trim();
    if (!targetId) {
      const firstMat = d.prepare('SELECT id FROM ad_flow_materials ORDER BY bot_fetch_count DESC, updated_at DESC LIMIT 1').get();
      if (!firstMat) throw createHttpError(400, '当前流转池暂无素材，请先从商品测试送入已确认素材');
      targetId = firstMat.id;
    }
    const currency = normalizeCurrency(payload.currency || 'USD', 'USD');
    const spend = payload.spend != null ? Number(payload.spend) : (currency === 'USD' ? 40 : 1280);
    const impressions = payload.impressions != null ? Number(payload.impressions) : 18600;
    const clicks = payload.clicks != null ? Number(payload.clicks) : 412;
    const addToCartCount = payload.addToCartCount != null ? Number(payload.addToCartCount) : 34;
    const ordersCount = payload.ordersCount != null ? Number(payload.ordersCount) : 5;
    const purchaseValue = payload.purchaseValue != null ? Number(payload.purchaseValue) : (currency === 'USD' ? 136 : 4350);
    const stamp = Date.now().toString().slice(-8);
    return ingestMaterialMetrics(d, dbMod, {
      records: [{
        materialId: targetId,
        metricDate: payload.metricDate || todayDateStr(),
        currency,
        spend,
        impressions,
        clicks,
        addToCartCount,
        ordersCount,
        purchaseValue,
        metaAdId: payload.metaAdId || `12021000${stamp}3`,
        metaAdsetId: payload.metaAdsetId || `12021000${stamp}2`,
        metaCampaignId: payload.metaCampaignId || `12021000${stamp}1`
      }]
    });
  }
  throw createHttpError(400, '不支持的模拟操作，仅支持 bot_fetch / push_material_metrics');
}

function listOpenAlertsSummary() {
  return { openCount: 0, criticalCount: 0, alerts: [] };
}

function scanSyncedProductsForAdAlerts() {
  return { ok: true, scannedCount: 0, alertsCreated: 0 };
}

module.exports = {
  PREP_STATUS_META,
  PREP_STATUS_KEYS,
  CHANNEL_LABELS,
  CREATIVE_TYPES,
  BID_STRATEGY_LABELS,
  META_CONVERSION_EVENT_LABELS,
  META_OPTIMIZATION_GOAL_LABELS,
  META_INITIAL_STATUS_LABELS,
  AUDIENCE_GENDER_LABELS,
  AUDIENCE_PLACEMENT_LABELS,
  PERF_TIER_LABELS,
  DEFAULT_USD_TO_TWD_RATE,
  DEFAULT_UTM_CONFIG,
  DEFAULT_TW_AD_DISCLAIMER,
  DEFAULT_AUDIENCE_CONFIG,
  initAdAutomationSchema,
  getAdAutomationSettings,
  saveAdAutomationSettings,
  buildLandingPageUrl,
  buildFinalLandingUrl,
  convertCurrency,
  evaluateReadyAssets,
  importConfirmedCreativesToAdFlow,
  extractCreativesIntoAdFlow: importConfirmedCreativesToAdFlow,
  updateAdFlowMaterial,
  setAdFlowMaterialBotReady,
  setAdFlowMaterialStatus,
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
