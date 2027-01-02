/* ============================================================================
   逛逛运动 / 逛逛海淘 · 广告自动化流转模块（素材成图 · Meta 预设 · 5 态流转 · Bot 对接）
   ----------------------------------------------------------------------------
   统一 5 态（与蜗牛bot MCP 一致）：
   待整理微调 (pending_review) → 可供 Bot 取用 (bot_ready) → 已建草稿 (draft_created)
   → 投放中 (running) → 已暂停/复盘 (paused_review)
   ============================================================================ */
(function () {
  'use strict';

  var ctx = null;

  var PREP_STATUS_META = {
    pending_review: { key: 'pending_review', label: '待整理微调', cls: 'tag-warn' },
    bot_ready: { key: 'bot_ready', label: '可供 Bot 取用', cls: 'tag-ok' },
    draft_created: { key: 'draft_created', label: '已建草稿', cls: 'tag-blue' },
    running: { key: 'running', label: '投放中', cls: 'tag-running' },
    paused_review: { key: 'paused_review', label: '已暂停/复盘', cls: 'tag-gray' }
  };
  var PREP_STATUS_KEYS = ['pending_review', 'bot_ready', 'draft_created', 'running', 'paused_review'];

  var CHANNEL_LABELS = {
    meta_fb: 'Facebook',
    meta_ig: 'Instagram',
    tiktok: 'TikTok',
    google_pmax: 'Google PMax',
    line_lap: 'LINE LAP'
  };

  var CREATIVE_TYPE_LABELS = {
    image_ad: '单图',
    carousel: '轮播图',
    short_video: '视频',
    ugc_review: 'UGC 种草'
  };

  var BID_STRATEGY_LABELS = {
    '': '不限 / 未设定',
    lowest_cost: '最低单次成效 (Lowest Cost)',
    cost_cap: '成本上限 (Cost Cap)',
    roas_goal: '目标 ROAS 出价'
  };

  var META_CONVERSION_EVENTS = {
    PURCHASE: '购买 (Purchase)',
    ADD_TO_CART: '加入购物车 (AddToCart)',
    INITIATE_CHECKOUT: '开始结账 (InitiateCheckout)',
    VIEW_CONTENT: '查看商品详情 (ViewContent)',
    LEAD: '潜在客户 (Lead)'
  };

  var META_OPT_GOALS = {
    OFFSITE_CONVERSIONS: '网站转化量 (OFFSITE_CONVERSIONS)',
    VALUE: '转化价值最大化 (VALUE)',
    LANDING_PAGE_VIEWS: '落地页浏览 (LANDING_PAGE_VIEWS)',
    LINK_CLICKS: '链接点击 (LINK_CLICKS)'
  };

  var META_INIT_STATUSES = {
    PAUSED: '暂停草稿 (PAUSED · 默认)',
    ACTIVE: '直接启用 (ACTIVE)'
  };

  var AUDIENCE_GENDERS = {
    all: '不限性别',
    female: '仅女性',
    male: '仅男性'
  };

  var AUDIENCE_PLACEMENTS = {
    advantage_plus: 'Advantage+ 自动版位',
    fb_ig_feed: 'FB + IG 信息流精选',
    fb_feed_only: '仅 Facebook 信息流',
    reels_stories: 'Reels & Stories 竖屏'
  };

  var PERF_TIER_META = {
    '': { label: '未评级', cls: 'tag-gray' },
    preferred: { label: '优选备投', cls: 'tag-blue' },
    hero: { label: '主推优选', cls: 'tag-ok' }
  };

  var VERDICT_META = {
    no_data: { label: '待回传数据', cls: 'tag-gray' },
    observing: { label: '观察中', cls: 'tag-blue' },
    profitable: { label: '盈利跑量', cls: 'tag-ok' },
    scale_ready: { label: '达标可放量', cls: 'tag-ok' },
    loss_making: { label: '偏亏待优化', cls: 'tag-warn' },
    stop_loss_hit: { label: '触碰止损', cls: 'tag-danger' }
  };

  var DEFAULT_UTM = {
    utmSource: 'facebook',
    utmMedium: 'paid_social',
    utmCampaign: 'gg_{product_id}_{creative_code}',
    utmContent: '{creative_code}',
    utmTerm: '',
    siteAttribution: 'gg_src=meta_ad&gg_mid={material_id}&gg_cid={creative_code}&gg_pid={product_id}'
  };

  var state = {
    loaded: false,
    loading: false,
    tab: 'materials', // 'materials' | 'presets' | 'metrics' | 'api'
    summary: {
      materialCount: 0,
      pendingPrepCount: 0,
      botReadyCount: 0,
      draftCreatedCount: 0,
      runningCount: 0,
      pausedReviewCount: 0,
      botFetchedCount: 0,
      presetConfiguredCount: 0,
      metricsMaterialCount: 0,
      usdToTwdRate: 32,
      totalSpend: 0,
      totalSpendTwd: 0,
      totalSpendUsd: 0,
      totalRevenue: 0,
      totalRevenueTwd: 0,
      totalRevenueUsd: 0,
      totalAddToCart: 0,
      overallAtcRatePct: 0,
      totalOrders: 0,
      overallRoas: 0,
      openAlertCount: 0
    },
    settings: {
      landingPageTemplate: 'https://shop.guangguang.tw/product/{product_id}',
      defaultUtmConfig: Object.assign({}, DEFAULT_UTM),
      defaultBudgetCurrency: 'TWD',
      usdToTwdRate: 32,
      defaultDailyBudget: null,
      defaultTotalBudget: null,
      defaultTestDays: null,
      defaultBidStrategy: '',
      defaultBidAmount: null,
      defaultTargetAudience: '',
      defaultAudienceConfig: { countries: ['TW'], ageMin: 22, ageMax: 48, gender: 'all', interests: [], customAudiences: [], excludedAudiences: [], placements: 'advantage_plus' },
      defaultMetaAdAccountId: '',
      defaultMetaPageId: '',
      defaultMetaIgActorId: '',
      defaultMetaPixelId: '',
      defaultMetaOptimizationGoal: 'OFFSITE_CONVERSIONS',
      defaultMetaConversionEvent: 'PURCHASE',
      defaultTwAdDisclaimer: { required: true, beneficiary: '', payer: '', authCode: '', note: '' },
      defaultMetaInitialStatus: 'PAUSED',
      defaultScheduleStartTime: '',
      defaultScheduleEndTime: '',
      defaultTargetCpa: null,
      defaultTargetRoas: null,
      defaultTargetCtr: null,
      defaultTargetAtcRate: null,
      defaultStopLossSpend: null,
      defaultScaleRule: '',
      defaultPresetNote: ''
    },
    openApiConfig: null,
    publicBaseUrl: '',
    materials: [],
    productTotals: [],
    filter: {
      prepStatus: 'all', // 'all' | 5 states
      channel: 'all',
      creativeType: 'all',
      productId: 0,
      kw: ''
    },
    metricsView: 'material', // 'material' | 'product'
    metricsFilterPid: 0,
    presetSelected: {},
    busyId: ''
  };

  function esc(s) { return ctx ? ctx.esc(s) : String(s == null ? '' : s); }
  function ico(n, sz) { return ctx ? ctx.ico(n, sz) : ''; }
  function canWrite() { return !(ctx && ctx.isViewer && ctx.isViewer()); }
  function fmtInt(n) { return Math.round(Number(n) || 0).toLocaleString('en-US'); }
  function fmtMoney(n) {
    var v = Number(n) || 0;
    return v.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  }
  function fmtUsd(n) {
    var v = Number(n) || 0;
    return '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function fmtDualMoney(twd, usd) {
    return 'NT$' + fmtMoney(twd) + ' (' + fmtUsd(usd) + ')';
  }
  function fmtShortTime(iso) {
    if (!iso) return '—';
    var s = String(iso).trim();
    // 兼容历史带 Z 的 UTC 时间，统一按上海时间 UTC+8 展示，防止早 8 小时
    if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
      var d = new Date(s);
      if (isFinite(d.getTime())) {
        var sh = new Date(d.getTime() + 8 * 3600 * 1000);
        var pad = function (x) { return String(x).padStart(2, '0'); };
        return pad(sh.getUTCMonth() + 1) + '-' + pad(sh.getUTCDate()) + ' ' + pad(sh.getUTCHours()) + ':' + pad(sh.getUTCMinutes());
      }
    }
    var clean = s.replace('T', ' ');
    return clean.length >= 16 ? clean.slice(5, 16) : clean;
  }

  function convertAmt(val, fromCur, toCur, rate) {
    if (val === '' || val === null || val === undefined) return null;
    var n = Number(val);
    if (!isFinite(n)) return null;
    var r = Number(rate) > 0 ? Number(rate) : 32;
    var src = String(fromCur || 'TWD').toUpperCase() === 'USD' ? 'USD' : 'TWD';
    var dst = String(toCur || 'TWD').toUpperCase() === 'USD' ? 'USD' : 'TWD';
    if (src === dst) return Math.round(n * 100) / 100;
    return src === 'USD' ? Math.round(n * r * 100) / 100 : Math.round((n / r) * 100) / 100;
  }

  function buildPreviewFinalUrl(tpl, utm, vars) {
    var v = vars || { productId: '101205', creativeCode: 'CR-1001', materialId: 'adm_demo01', channel: 'meta_fb' };
    var rep = function (s) {
      return String(s || '')
        .replace(/\{product_id\}/gi, String(v.productId || ''))
        .replace(/\{creative_code\}/gi, String(v.creativeCode || ''))
        .replace(/\{material_id\}/gi, String(v.materialId || ''))
        .replace(/\{channel\}/gi, String(v.channel || 'meta_fb'));
    };
    var base = rep(String(tpl || 'https://shop.guangguang.tw/product/{product_id}').trim());
    var u = utm || {};
    var pairs = [];
    if (u.utmSource) pairs.push(['utm_source', rep(u.utmSource)]);
    if (u.utmMedium) pairs.push(['utm_medium', rep(u.utmMedium)]);
    if (u.utmCampaign) pairs.push(['utm_campaign', rep(u.utmCampaign)]);
    if (u.utmContent) pairs.push(['utm_content', rep(u.utmContent)]);
    if (u.utmTerm) pairs.push(['utm_term', rep(u.utmTerm)]);
    if (u.siteAttribution) {
      rep(u.siteAttribution).replace(/^\?+/, '').split('&').forEach(function (seg) {
        var idx = seg.indexOf('=');
        if (idx > 0) pairs.push([seg.slice(0, idx).trim(), seg.slice(idx + 1).trim()]);
      });
    }
    try {
      var urlObj = new URL(base);
      pairs.forEach(function (kv) { if (kv[0] && kv[1] !== '') urlObj.searchParams.set(kv[0], kv[1]); });
      return urlObj.toString();
    } catch (e) {
      var qs = pairs.filter(function (kv) { return kv[0] && kv[1] !== ''; }).map(function (kv) {
        return encodeURIComponent(kv[0]) + '=' + encodeURIComponent(kv[1]);
      }).join('&');
      return qs ? (base + (base.indexOf('?') >= 0 ? '&' : '?') + qs) : base;
    }
  }

  function init(c) { ctx = c; }
  function setInitialSummary(s) {
    if (s && typeof s === 'object') state.summary = Object.assign({}, state.summary, s);
  }
  function getBadgeCount() { return Number(state.summary && state.summary.materialCount) || 0; }
  function getOpenAlertCount() { return 0; }

  function applyBootstrap(res) {
    if (!res) return;
    if (res.summary) state.summary = Object.assign({}, state.summary, res.summary);
    if (res.settings) state.settings = Object.assign({}, state.settings, res.settings);
    if (res.openApiConfig !== undefined) state.openApiConfig = res.openApiConfig;
    if (res.publicBaseUrl) state.publicBaseUrl = res.publicBaseUrl;
    if (Array.isArray(res.materials)) state.materials = res.materials;
    if (Array.isArray(res.productTotals)) state.productTotals = res.productTotals;
    state.loaded = true;
    var existMap = {};
    state.materials.forEach(function (m) { existMap[m.id] = true; });
    Object.keys(state.presetSelected).forEach(function (id) {
      if (!existMap[id]) delete state.presetSelected[id];
    });
  }

  function fetchBootstrap(opts) {
    var silentRender = !!(opts && opts.silentRender);
    if (!ctx || !ctx.hasApi()) {
      state.loaded = true;
      if (!silentRender && ctx && ctx.isAdAutomationNav()) ctx.render();
      return Promise.resolve();
    }
    state.loading = true;
    if (!silentRender && ctx.isAdAutomationNav()) ctx.render();
    return ctx.api.getAdAutomationBootstrap().then(function (res) {
      state.loading = false;
      applyBootstrap(res);
      if (ctx.isAdAutomationNav() || !silentRender) ctx.render();
      return res;
    }).catch(function (err) {
      state.loading = false;
      if (ctx.isAdAutomationNav()) ctx.render();
      if (!(opts && opts.silent)) {
        ctx.toast('加载广告自动化流转数据失败：' + ((err && err.message) || ''));
      }
      throw err;
    });
  }

  function extractFromProductTest(payload, jumpToFlow) {
    if (!ctx || !ctx.hasApi()) {
      ctx && ctx.toast('当前为离线演示模式，需连接服务端后送入广告自动化流转', 'warn');
      return Promise.resolve(null);
    }
    return ctx.api.extractAdCreativesFromTests(payload || {}).then(function (res) {
      applyBootstrap(res);
      ctx.toast(res.notice || '已将已确认素材送入广告自动化流转');
      if (jumpToFlow) {
        state.tab = 'materials';
        state.filter.productId = (payload && Array.isArray(payload.productIds) && payload.productIds.length === 1)
          ? (Number(payload.productIds[0]) || 0) : 0;
        if (ctx.jumpToAdAutomation) ctx.jumpToAdAutomation();
        else ctx.render();
      } else if (ctx.isAdAutomationNav()) {
        ctx.render();
      }
      return res;
    }).catch(function (err) {
      ctx.toast('送入广告自动化流转失败：' + ((err && err.message) || '未知错误'), 'warn');
      throw err;
    });
  }

  function focusProductInAdFlow(pid) {
    state.tab = 'materials';
    state.filter.productId = Number(pid) || 0;
    state.filter.prepStatus = 'all';
    state.filter.channel = 'all';
    state.filter.creativeType = 'all';
    state.filter.kw = '';
    if (ctx && ctx.jumpToAdAutomation) ctx.jumpToAdAutomation();
    fetchBootstrap({ silentRender: false });
  }

  function findMaterial(id) {
    return (state.materials || []).find(function (m) { return m.id === id; }) || null;
  }

  function getFilteredMaterials() {
    var list = state.materials || [];
    var f = state.filter;
    var kw = String(f.kw || '').trim().toLowerCase();
    return list.filter(function (m) {
      var st = m.status || m.prepStatus || 'pending_review';
      if (f.prepStatus !== 'all' && st !== f.prepStatus) return false;
      if (f.channel !== 'all' && m.channel !== f.channel) return false;
      if (f.creativeType !== 'all' && m.creativeType !== f.creativeType) return false;
      if (f.productId > 0 && Number(m.productId) !== Number(f.productId)) return false;
      if (kw) {
        var hay = [
          m.creativeCode, m.id, '#' + m.productId, String(m.productId),
          m.productTitle, m.title, m.angle, m.primaryCopy, m.headline, m.sourceSetCode,
          m.metaAdId, m.metaAdsetId, m.metaCampaignId
        ].join(' ').toLowerCase();
        if (hay.indexOf(kw) < 0) return false;
      }
      return true;
    });
  }

  function buildLocalBotJson(m) {
    var base = state.publicBaseUrl || (window.location ? window.location.origin : '');
    function abs(u) {
      var s = String(u || '').trim();
      if (!s || /^https?:\/\//i.test(s) || s.indexOf('data:') === 0) return s;
      return base ? (base.replace(/\/+$/, '') + (s.charAt(0) === '/' ? s : '/' + s)) : s;
    }
    var pr = m.preset || {};
    var ras = m.readyAssetStatus || { complete: false, imageUrls: [], videoUrl: '', coverUrl: '', directMediaUrls: [] };
    var absImgs = (ras.imageUrls || []).map(abs).filter(Boolean);
    var absDirect = (ras.directMediaUrls || []).map(abs).filter(Boolean);
    return {
      materialId: m.id,
      creativeId: m.creativeId,
      creativeCode: m.creativeCode,
      productId: m.productId,
      sourceSetCode: m.sourceSetCode,
      status: m.status || m.prepStatus,
      statusLabel: m.statusLabel || m.prepStatusLabel,
      channel: m.channel,
      channelLabel: m.channelLabel,
      creativeType: m.creativeType,
      creativeTypeLabel: m.creativeTypeLabel,
      specTag: m.specTag,
      finalLandingPageUrl: m.finalLandingPageUrl || m.landingPageUrl,
      readyAssets: {
        complete: !!ras.complete,
        requiredCount: ras.requiredCount || 1,
        currentCount: ras.currentCount || 0,
        imageUrls: absImgs,
        videoUrl: abs(ras.videoUrl),
        coverUrl: abs(ras.coverUrl),
        directMediaUrls: absDirect
      },
      product: {
        productId: m.productId,
        title: m.productTitle,
        sellPrice: m.productPrice,
        totalStock: m.productStock,
        mainImageUrl: abs(m.productImageUrl),
        landingPageUrl: m.landingPageUrl,
        finalLandingPageUrl: m.finalLandingPageUrl || m.landingPageUrl
      },
      creative: {
        title: m.title,
        angle: m.angle,
        hook: m.hook,
        primaryCopy: m.primaryCopy,
        headline: m.headline,
        cta: m.cta,
        visualDirection: m.visualDirection,
        referenceImageUrl: abs(m.imageUrl),
        readyImageUrls: absImgs,
        readyMediaUrls: absDirect,
        videoUrl: abs(ras.videoUrl),
        coverUrl: abs(ras.coverUrl),
        formatOptions: m.formatOptions || {}
      },
      metaConfig: {
        adAccountId: pr.metaAdAccountId || '',
        pageId: pr.metaPageId || '',
        igActorId: pr.metaIgActorId || '',
        pixelId: pr.metaPixelId || '',
        optimizationGoal: pr.metaOptimizationGoal || 'OFFSITE_CONVERSIONS',
        conversionEvent: pr.metaConversionEvent || 'PURCHASE',
        twAdDisclaimer: pr.twAdDisclaimer || {},
        initialStatus: pr.metaInitialStatus || 'PAUSED',
        schedule: { startTime: pr.scheduleStartTime || '', endTime: pr.scheduleEndTime || '' },
        targetAudience: pr.targetAudience || '',
        audienceConfig: pr.audienceConfig || {},
        utmConfig: m.utmConfig || {},
        finalLandingPageUrl: m.finalLandingPageUrl || m.landingPageUrl
      },
      deliveryPreset: {
        dailyBudget: pr.dailyBudget,
        totalBudget: pr.totalBudget,
        testDays: pr.testDays,
        currency: pr.budgetCurrency || 'TWD',
        usdToTwdRate: pr.usdToTwdRate || 32,
        usdEquivalent: pr.usdEquivalent || {},
        twdEquivalent: pr.twdEquivalent || {},
        bidStrategy: pr.bidStrategy || '',
        bidAmount: pr.bidAmount,
        goals: {
          targetCpa: pr.targetCpa,
          targetRoas: pr.targetRoas,
          targetCtr: pr.targetCtr,
          targetAtcRate: pr.targetAtcRate,
          stopLossSpend: pr.stopLossSpend,
          scaleRule: pr.scaleRule || ''
        },
        presetNote: pr.presetNote || ''
      },
      metaRefs: {
        metaCampaignId: m.metaCampaignId || '',
        metaAdsetId: m.metaAdsetId || '',
        metaAdId: m.metaAdId || '',
        externalAdRef: m.externalAdRef || ''
      }
    };
  }

  /* ==========================================================================
     顶部栏 & 5 态步骤条 & KPI
     ========================================================================== */
  function renderTopLeft() {
    var s = state.summary || {};
    return '<div class="adm-top-title">' +
      '<span>广告自动化流转</span>' +
      '<span class="adm-top-sub tnum">素材 ' + fmtInt(s.materialCount) + ' · 待取用 ' + fmtInt(s.botReadyCount) + ' · 已建草稿 ' + fmtInt(s.draftCreatedCount) + ' · 投放中 ' + fmtInt(s.runningCount) + '</span>' +
    '</div>';
  }

  function renderTopRight() {
    return '<div style="display:flex;gap:8px;align-items:center">' +
      '<button type="button" class="btn btn-subtle btn-sm" data-act="adf-goto-pt">' + ico('flask', 'sm') + ' 前往商品测试确认素材</button>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-act="adf-refresh"' + (state.loading ? ' disabled' : '') + '>' + ico('refresh', 'sm') + (state.loading ? ' 刷新中…' : ' 刷新') + '</button>' +
    '</div>';
  }

  function renderFlowBannerHtml() {
    var s = state.summary || {};
    var tabs = [
      { key: 'materials', label: '① 素材整理与微调', count: s.materialCount || 0 },
      { key: 'presets', label: '② 投放预设配置', count: s.presetConfiguredCount || 0 },
      { key: 'metrics', label: '③ 素材数据回传', count: s.metricsMaterialCount || 0 },
      { key: 'api', label: 'Bot 对接接口', count: s.botReadyCount || 0 }
    ];
    return '<div class="adm-flow-head">' +
      '<div class="adm-flow-steps">' +
        '<span class="adm-step-pill is-ext">① 待整理微调（配齐成图）</span>' +
        '<span class="adm-step-arrow">→</span>' +
        '<span class="adm-step-pill' + (state.tab === 'materials' ? ' is-on' : '') + '">② 可供 Bot 取用</span>' +
        '<span class="adm-step-arrow">→</span>' +
        '<span class="adm-step-pill' + (state.tab === 'api' ? ' is-on' : '') + '">③ 已建草稿（ack-fetch 回传 Meta ID）</span>' +
        '<span class="adm-step-arrow">→</span>' +
        '<span class="adm-step-pill' + (state.tab === 'metrics' ? ' is-on' : '') + '">④ 投放中（首笔消耗回传）</span>' +
        '<span class="adm-step-arrow">→</span>' +
        '<span class="adm-step-pill">⑤ 已暂停/复盘</span>' +
      '</div>' +
      '<div class="adm-subtabs">' +
        tabs.map(function (t) {
          return '<button type="button" class="adm-subtab' + (state.tab === t.key ? ' on' : '') + '" data-act="adf-tab" data-v="' + t.key + '">' +
            '<span>' + esc(t.label) + '</span>' +
            '<span class="cnt tnum">' + fmtInt(t.count) + '</span>' +
          '</button>';
        }).join('') +
      '</div>' +
    '</div>';
  }

  function renderKpisHtml() {
    var s = state.summary || {};
    return '<div class="adm-kpi-grid">' +
      '<div class="adm-kpi-card"><div class="adm-kpi-l">待整理微调 / 可供取用</div><div class="adm-kpi-v tnum"><span style="color:var(--warn)">' + fmtInt(s.pendingPrepCount) + '</span> / <span style="color:var(--ok)">' + fmtInt(s.botReadyCount) + '</span></div><div class="adm-kpi-s">共 ' + fmtInt(s.materialCount) + ' 条 · 未配齐成图禁放行</div></div>' +
      '<div class="adm-kpi-card"><div class="adm-kpi-l">已建草稿 / 投放中</div><div class="adm-kpi-v tnum"><span style="color:var(--blue)">' + fmtInt(s.draftCreatedCount) + '</span> / <span style="color:#059669">' + fmtInt(s.runningCount) + '</span></div><div class="adm-kpi-s">已暂停/复盘 ' + fmtInt(s.pausedReviewCount) + ' 条</div></div>' +
      '<div class="adm-kpi-card"><div class="adm-kpi-l">统一币种总花费</div><div class="adm-kpi-v tnum">NT$' + fmtMoney(s.totalSpendTwd || s.totalSpend) + '</div><div class="adm-kpi-s tnum">折合 ' + fmtUsd(s.totalSpendUsd || 0) + '（1 USD = ' + (s.usdToTwdRate || 32) + ' TWD）</div></div>' +
      '<div class="adm-kpi-card"><div class="adm-kpi-l">总加购数 / 加购率</div><div class="adm-kpi-v tnum">' + fmtInt(s.totalAddToCart || 0) + '</div><div class="adm-kpi-s tnum">综合加购率 ' + (s.overallAtcRatePct || 0) + '%</div></div>' +
      '<div class="adm-kpi-card"><div class="adm-kpi-l">总成交单数 / 销售额</div><div class="adm-kpi-v tnum">' + fmtInt(s.totalOrders) + ' 单</div><div class="adm-kpi-s tnum">NT$' + fmtMoney(s.totalRevenueTwd || s.totalRevenue) + ' (' + fmtUsd(s.totalRevenueUsd || 0) + ')</div></div>' +
      '<div class="adm-kpi-card"><div class="adm-kpi-l">综合 7 日 ROAS</div><div class="adm-kpi-v tnum" style="color:' + (s.overallRoas >= 2 ? 'var(--ok)' : (s.overallRoas > 0 ? 'var(--fg)' : 'var(--muted)')) + '">' + ((s.totalSpendTwd || s.totalSpend) > 0 ? s.overallRoas.toFixed(2) : '—') + '</div><div class="adm-kpi-s">已回传 ' + fmtInt(s.metricsMaterialCount) + ' 条素材</div></div>' +
    '</div>';
  }

  function renderPresetSummaryPills(pr) {
    if (!pr || !pr.hasPreset) {
      return '<span class="adm-preset-empty">未设定投放预设（点击「编辑预设」配置 Meta 账户、Pixel、预算与 UTM）</span>';
    }
    var cur = pr.budgetCurrency || 'TWD';
    var usdEq = pr.usdEquivalent || {};
    var twdEq = pr.twdEquivalent || {};
    var parts = [];
    if (pr.metaAdAccountId) parts.push('<span class="adm-pr-chip"><b>账户</b> ' + esc(pr.metaAdAccountId) + '</span>');
    if (pr.metaPixelId) parts.push('<span class="adm-pr-chip"><b>Pixel</b> ' + esc(pr.metaPixelId) + '</span>');
    if (pr.metaConversionEvent) parts.push('<span class="adm-pr-chip"><b>转化</b> ' + esc(pr.metaConversionEvent) + '</span>');
    if (pr.dailyBudget != null) {
      var dual = cur === 'USD'
        ? (fmtUsd(pr.dailyBudget) + ' ≈ NT$' + fmtMoney(twdEq.dailyBudget))
        : ('NT$' + fmtMoney(pr.dailyBudget) + ' ≈ ' + fmtUsd(usdEq.dailyBudget));
      parts.push('<span class="adm-pr-chip tnum"><b>日预算</b> ' + esc(dual) + '</span>');
    }
    if (pr.testDays != null) parts.push('<span class="adm-pr-chip tnum"><b>周期</b> ' + pr.testDays + ' 天</span>');
    if (pr.metaInitialStatus) parts.push('<span class="adm-pr-chip"><b>初始</b> ' + esc(pr.metaInitialStatus === 'PAUSED' ? '暂停草稿' : '启用') + '</span>');
    if (pr.targetRoas != null) parts.push('<span class="adm-pr-chip tnum"><b>ROAS</b> ≥ ' + pr.targetRoas + '</span>');
    if (pr.targetAtcRate != null) parts.push('<span class="adm-pr-chip tnum"><b>加购率</b> ≥ ' + pr.targetAtcRate + '%</span>');
    if (pr.stopLossSpend != null) {
      parts.push('<span class="adm-pr-chip tnum"><b>止损</b> NT$' + fmtMoney(twdEq.stopLossSpend != null ? twdEq.stopLossSpend : pr.stopLossSpend) + ' (' + fmtUsd(usdEq.stopLossSpend || 0) + ')</span>');
    }
    if (pr.metaMissingFields && pr.metaMissingFields.length) {
      parts.push('<span class="tag tag-warn">缺 Meta 项：' + esc(pr.metaMissingFields.join('、')) + '</span>');
    }
    return parts.join('');
  }

  /* ==========================================================================
     Tab ① 素材整理与微调（可直投成图绑定 + 未配齐禁放行 + 统一 5 态 + Meta ID）
     ========================================================================== */
  function renderReadyAssetsCardBlock(m, writable) {
    var ras = m.readyAssetStatus || { complete: false, requiredCount: 1, currentCount: 0, statusLabel: '未配齐', missingItems: [], imageUrls: [], videoUrl: '', coverUrl: '' };
    var slotsHtml = '';
    if (m.creativeType === 'short_video') {
      slotsHtml = '<div class="adm-ra-vid-grid">' +
        '<div class="adm-ra-slot' + (ras.videoUrl ? ' is-ok' : ' is-miss') + '">' +
          '<span class="adm-ra-slot-lbl">视频直链</span>' +
          (ras.videoUrl
            ? '<a class="adm-ra-url" href="' + esc(ras.videoUrl) + '" target="_blank" rel="noopener">' + esc(ras.videoUrl) + '</a>'
            : '<span class="adm-ra-empty">未绑定视频直链</span>') +
        '</div>' +
        '<div class="adm-ra-slot' + (ras.coverUrl ? ' is-ok' : ' is-miss') + '">' +
          '<span class="adm-ra-slot-lbl">视频封面图</span>' +
          (ras.coverUrl
            ? '<img class="adm-ra-thumb" src="' + esc(ras.coverUrl) + '" alt="封面" data-act="zoom-look" data-url="' + esc(ras.coverUrl) + '" data-key="' + esc(m.creativeCode) + '" data-title="视频封面成图">'
            : '<span class="adm-ra-empty">未绑定封面图</span>') +
        '</div>' +
      '</div>';
    } else {
      var need = ras.requiredCount || 1;
      var imgs = Array.isArray(ras.imageUrls) ? ras.imageUrls : [];
      var slots = [];
      for (var i = 0; i < need; i++) {
        var u = imgs[i] || '';
        slots.push(
          '<div class="adm-ra-img-slot' + (u ? ' is-ok' : ' is-miss') + '">' +
            (u
              ? '<img src="' + esc(u) + '" alt="成图 #' + (i + 1) + '" data-act="zoom-look" data-url="' + esc(u) + '" data-key="' + esc(m.creativeCode + ' #' + (i + 1)) + '" data-title="可直投成图 #' + (i + 1) + '">'
              : '<span class="adm-ra-slot-ph">缺图 #' + (i + 1) + '</span>') +
            '<span class="adm-ra-slot-idx tnum">' + (i + 1) + '</span>' +
          '</div>'
        );
      }
      slotsHtml = '<div class="adm-ra-img-grid' + (need === 1 ? ' is-single' : '') + '">' + slots.join('') + '</div>';
    }

    return '<div class="adm-ra-box ' + (ras.complete ? 'is-ok' : 'is-miss') + '">' +
      '<div class="adm-ra-hd">' +
        '<div><b>可直投成图绑定</b> <span class="tag ' + (ras.complete ? 'tag-ok' : 'tag-warn') + '">' + esc(ras.statusLabel) + '</span></div>' +
        (writable ? '<button type="button" class="btn btn-subtle btn-xs" data-act="adf-open-assets" data-id="' + esc(m.id) + '">' + ico('edit', 'sm') + ' 绑定成图</button>' : '') +
      '</div>' +
      slotsHtml +
      (!ras.complete && ras.missingItems && ras.missingItems.length
        ? '<div class="adm-ra-warn">' + esc(ras.missingItems.join('；')) + '</div>'
        : '') +
    '</div>';
  }

  function renderMaterialsTab() {
    var writable = canWrite();
    var all = state.materials || [];
    var filtered = getFilteredMaterials();
    var f = state.filter;
    var countMap = { pending_review: 0, bot_ready: 0, draft_created: 0, running: 0, paused_review: 0 };
    all.forEach(function (m) {
      var k = m.status || m.prepStatus || 'pending_review';
      if (countMap[k] !== undefined) countMap[k]++;
    });

    var filterBar = '<div class="adm-filter-bar">' +
      '<div class="adm-seg-pills">' +
        '<button type="button" class="adm-seg-pill' + (f.prepStatus === 'all' ? ' on' : '') + '" data-act="adf-filter-prep" data-v="all">全部 <span class="tnum">' + all.length + '</span></button>' +
        PREP_STATUS_KEYS.map(function (k) {
          var meta = PREP_STATUS_META[k];
          return '<button type="button" class="adm-seg-pill' + (f.prepStatus === k ? ' on' : '') + '" data-act="adf-filter-prep" data-v="' + k + '">' +
            esc(meta.label) + ' <span class="tnum">' + (countMap[k] || 0) + '</span>' +
          '</button>';
        }).join('') +
      '</div>' +
      '<div class="adm-filter-r">' +
        (f.productId > 0
          ? '<span class="tag tag-blue">仅看商品 #' + f.productId + ' <button type="button" class="adm-tag-x" data-act="adf-clear-pid" title="查看全部商品">×</button></span>'
          : '') +
        '<select class="sel sel-sm" id="adf_ch_filter">' +
          '<option value="all"' + (f.channel === 'all' ? ' selected' : '') + '>全部渠道</option>' +
          Object.keys(CHANNEL_LABELS).map(function (k) {
            return '<option value="' + k + '"' + (f.channel === k ? ' selected' : '') + '>' + CHANNEL_LABELS[k] + '</option>';
          }).join('') +
        '</select>' +
        '<select class="sel sel-sm" id="adf_type_filter">' +
          '<option value="all"' + (f.creativeType === 'all' ? ' selected' : '') + '>全部类型</option>' +
          ['image_ad', 'carousel', 'short_video', 'ugc_review'].map(function (k) {
            return '<option value="' + k + '"' + (f.creativeType === k ? ' selected' : '') + '>' + CREATIVE_TYPE_LABELS[k] + '</option>';
          }).join('') +
        '</select>' +
        (ctx.renderSearchBox
          ? ctx.renderSearchBox({ id: 'adf_kw', val: f.kw, placeholder: '搜索编号 / 商品 / Meta ID / 文案…', width: 220 })
          : '<input class="inp inp-sm" id="adf_kw" value="' + esc(f.kw) + '" placeholder="搜索素材…">') +
      '</div>' +
    '</div>';

    if (!all.length) {
      return filterBar +
        '<div class="adm-empty-box">' +
          '<div class="adm-empty-ico">' + ico('sparkles', 'lg') + '</div>' +
          '<h3>广告自动化流转池暂无素材</h3>' +
          '<p>本模块仅接收在「商品测试」中已由人确认「可用」后手动送入的素材。新送入素材自动带入默认 Meta 模板，绑定成图配齐后即可放行供 Bot 取用。</p>' +
          '<button type="button" class="btn btn-primary btn-sm" data-act="adf-goto-pt">' + ico('flask', 'sm') + ' 前往商品测试确认并送入素材</button>' +
        '</div>';
    }

    if (!filtered.length) {
      return filterBar +
        '<div class="adm-empty-box">' +
          '<h3>当前筛选条件下没有匹配的素材</h3>' +
          '<p>可以切换状态分组、渠道、类型或清空关键词重试。</p>' +
          '<button type="button" class="btn btn-subtle btn-sm" data-act="adf-reset-filter">重置筛选条件</button>' +
        '</div>';
    }

    return filterBar +
      '<div class="adm-mat-list">' +
        filtered.map(function (m) {
          var st = m.status || m.prepStatus || 'pending_review';
          var stMeta = PREP_STATUS_META[st] || PREP_STATUS_META.pending_review;
          var ras = m.readyAssetStatus || { complete: false, missingItems: [] };
          var isBusy = state.busyId === m.id;
          var fo = m.formatOptions || {};
          var srcImgs = Array.isArray(m.sourceImages) ? m.sourceImages : [];
          var perfMeta = m.perfTier && PERF_TIER_META[m.perfTier] ? PERF_TIER_META[m.perfTier] : null;
          var met = m.metrics || {};
          var isImageLike = m.creativeType === 'image_ad' || m.creativeType === 'carousel';

          var formatDetailHtml = '';
          if (m.creativeType === 'short_video') {
            formatDetailHtml = '<div class="adm-fmt-strip tnum">' +
              '<span>视频时长：<b>' + (Number(fo.durationSec) || 15) + 's</b></span>' +
              '<span>画幅：<b>' + esc(fo.aspectRatio || '9:16') + '</b></span>' +
              (fo.pacing ? '<span>节奏：<b>' + esc(fo.pacing) + '</b></span>' : '') +
              (fo.audioStyle ? '<span>字幕/配音：<b>' + esc(fo.audioStyle) + '</b></span>' : '') +
              (fo.first3sHook ? '<span>前三秒：<b>' + esc(fo.first3sHook) + '</b></span>' : '') +
            '</div>';
          } else if (m.creativeType === 'carousel') {
            formatDetailHtml = '<div class="adm-fmt-strip tnum">' +
              '<span>轮播张数：<b>' + (Number(fo.carouselCount) || 4) + ' 张</b></span>' +
              '<span>画幅比例：<b>' + esc(fo.aspectRatio || '1:1') + '</b></span>' +
              (fo.slidePlan ? '<span>顺序说明：<b>' + esc(fo.slidePlan) + '</b></span>' : '') +
            '</div>';
          } else {
            formatDetailHtml = '<div class="adm-fmt-strip tnum">' +
              '<span>单图画幅比例：<b>' + esc(fo.aspectRatio || '4:5') + '</b></span>' +
              (fo.styleNote ? '<span>风格偏向：<b>' + esc(fo.styleNote) + '</b></span>' : '') +
            '</div>';
          }

          var metaIdPills = [];
          if (m.metaAdId) metaIdPills.push('<span class="tag tag-blue tnum" title="Meta Ad ID">Ad: ' + esc(m.metaAdId) + '</span>');
          if (m.metaAdsetId) metaIdPills.push('<span class="tag tag-gray tnum" title="Meta AdSet ID">AdSet: ' + esc(m.metaAdsetId) + '</span>');
          if (m.metaCampaignId) metaIdPills.push('<span class="tag tag-gray tnum" title="Meta Campaign ID">Camp: ' + esc(m.metaCampaignId) + '</span>');

          var primaryActionBtn = '';
          if (writable) {
            if (st === 'pending_review') {
              var disTip = !ras.complete ? ('成图未配齐：' + (ras.missingItems || []).join('；')) : '人工确认可供 Bot 取用';
              primaryActionBtn = '<button type="button" class="btn btn-primary btn-xs" data-act="adf-set-status" data-id="' + esc(m.id) + '" data-v="bot_ready"' + ((isBusy || !ras.complete) ? ' disabled' : '') + ' title="' + esc(disTip) + '">' + ico('check', 'sm') + ' 确认可供 Bot 取用</button>';
            } else if (st === 'bot_ready') {
              primaryActionBtn = '<button type="button" class="btn btn-subtle btn-xs" data-act="adf-set-status" data-id="' + esc(m.id) + '" data-v="pending_review"' + (isBusy ? ' disabled' : '') + '>撤回为待整理</button>' +
                '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-set-status" data-id="' + esc(m.id) + '" data-v="paused_review"' + (isBusy ? ' disabled' : '') + '>暂停/复盘</button>';
            } else if (st === 'draft_created' || st === 'running') {
              primaryActionBtn = '<button type="button" class="btn btn-subtle btn-xs" data-act="adf-set-status" data-id="' + esc(m.id) + '" data-v="paused_review"' + (isBusy ? ' disabled' : '') + '>标记已暂停/复盘</button>';
            } else if (st === 'paused_review') {
              primaryActionBtn = '<button type="button" class="btn btn-subtle btn-xs" data-act="adf-set-status" data-id="' + esc(m.id) + '" data-v="pending_review"' + (isBusy ? ' disabled' : '') + '>重新回到待整理</button>';
            }
          }

          return '<article class="adm-mat-card is-st-' + esc(st) + '">' +
            '<div class="adm-mat-hd">' +
              '<div class="adm-mat-hd-l">' +
                '<span class="ptcr-code tnum">' + esc(m.creativeCode || m.id) + '</span>' +
                '<h3 class="adm-mat-title">' + esc(m.title || '未命名素材') + '</h3>' +
                '<span class="tag ' + (m.channel === 'meta_fb' ? 'tag-blue' : 'tag-gray') + '">' + esc(m.channelLabel) + '</span>' +
                '<span class="tag tag-gray tnum">' + esc(m.specTag) + '</span>' +
                (perfMeta ? '<span class="tag ' + perfMeta.cls + '">' + esc(perfMeta.label) + '</span>' : '') +
              '</div>' +
              '<div class="adm-mat-hd-r">' +
                '<span class="tag ' + esc(stMeta.cls) + '">' + esc(stMeta.label) + '</span>' +
                metaIdPills.join('') +
                (m.botFetchCount > 0
                  ? '<span class="tag tag-blue tnum" title="最近取用：' + esc(m.lastFetchedAt || '') + ' · ' + esc(m.lastFetchedBy || '') + '">Bot 已取 ' + m.botFetchCount + ' 次</span>'
                  : '<span class="adm-muted-pill">Bot 尚未取用</span>') +
              '</div>' +
            '</div>' +

            '<div class="adm-mat-prod">' +
              '<div class="adm-mat-prod-l pp-clickable" data-act="preview-product" data-pid="' + m.productId + '" title="点击查看商品详情">' +
                '<img src="' + esc(m.productImageUrl || '../image/placeholder.png') + '" alt="">' +
                '<div style="min-width:0">' +
                  '<div class="adm-mat-prod-t"><b class="tnum">#' + m.productId + '</b> ' + esc(m.productTitle) + '</div>' +
                  '<div class="adm-mat-prod-s tnum">' +
                    '售价 NT$' + fmtInt(m.productPrice) + ' · 库存 ' + fmtInt(m.productStock) +
                    (m.sourceSetCode ? (' · 测试集 ' + esc(m.sourceSetCode)) : '') +
                  '</div>' +
                  (m.finalLandingPageUrl
                    ? '<div class="adm-lp-preview tnum" title="' + esc(m.finalLandingPageUrl) + '"><b>最终落地页：</b>' + esc(m.finalLandingPageUrl) + '</div>'
                    : '') +
                '</div>' +
              '</div>' +
              (met.daysCount > 0
                ? '<div class="adm-mat-mini-met tnum" data-act="adf-jump-metric" data-id="' + esc(m.id) + '" title="点击前往素材数据回传查看详情">' +
                    '花费 ' + fmtDualMoney(met.spendTwd || met.spend, met.spendUsd || 0) + ' · 加购 ' + fmtInt(met.addToCartCount || 0) + ' (' + (met.atcRatePct || 0) + '%) · 成交 ' + fmtInt(met.ordersCount) + ' · ROAS <b>' + (met.roas7d || 0).toFixed(2) + '</b>' +
                  '</div>'
                : '') +
            '</div>' +

            formatDetailHtml +

            '<div class="adm-mat-body">' +
              '<div class="adm-mat-visual">' +
                renderReadyAssetsCardBlock(m, writable) +
                '<div class="adm-mat-vis-lbl" style="margin-top:6px">商品测试依据原图</div>' +
                '<div class="adm-mat-src-list">' +
                  (srcImgs.length
                    ? srcImgs.map(function (si) {
                        return '<button type="button" class="ptcr-src-img-chip" data-act="zoom-look" data-url="' + esc(si.url) + '" data-key="' + esc(si.label || '原图') + '" data-title="' + esc((si.label || '原图') + (si.tag ? (' · ' + si.tag) : '')) + '">' +
                          '<img src="' + esc(si.url) + '" alt="">' +
                          '<span class="tnum">' + esc(si.label || ('原图 #' + si.index)) + '</span>' +
                        '</button>';
                      }).join('')
                    : '<span class="pg-m">无附带原图</span>') +
                '</div>' +
              '</div>' +

              '<div class="adm-mat-copy">' +
                (m.angle ? '<div class="adm-copy-row"><span class="adm-copy-k">切入角度</span><div class="adm-copy-v">' + esc(m.angle) + '</div></div>' : '') +
                (!isImageLike && m.hook ? '<div class="adm-copy-row is-hook"><span class="adm-copy-k">视频前三秒呈现</span><div class="adm-copy-v">' + esc(m.hook) + '</div></div>' : '') +
                '<div class="adm-copy-row"><span class="adm-copy-k">' + (m.creativeType === 'short_video' ? '视频脚本 / 分镜' : (m.creativeType === 'carousel' ? '轮播文案 / 逐张卖点' : 'Facebook 主文案')) + '</span><div class="adm-copy-v is-pre">' + esc(m.primaryCopy || '—') + '</div></div>' +
                '<div class="adm-copy-row2">' +
                  '<div class="adm-copy-row"><span class="adm-copy-k">短标题</span><div class="adm-copy-v">' + esc(m.headline || '—') + '</div></div>' +
                  '<div class="adm-copy-row"><span class="adm-copy-k">行动按钮 (CTA)</span><div class="adm-copy-v"><b>' + esc(m.cta || '立即選購') + '</b></div></div>' +
                '</div>' +
                (m.visualDirection ? '<div class="adm-copy-row"><span class="adm-copy-k">视觉构图 / 拍摄设定</span><div class="adm-copy-v">' + esc(m.visualDirection) + '</div></div>' : '') +
              '</div>' +
            '</div>' +

            '<div class="adm-preset-bar">' +
              '<span class="adm-preset-bar-lbl">Meta 投放预设：</span>' +
              '<div class="adm-preset-chips">' + renderPresetSummaryPills(m.preset) + '</div>' +
            '</div>' +

            '<div class="adm-mat-ft">' +
              '<div class="adm-mat-ft-l">' +
                primaryActionBtn +
                (writable
                  ? '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-open-assets" data-id="' + esc(m.id) + '">' + ico('image', 'sm') + ' 绑定成图</button>' +
                    '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-open-edit" data-id="' + esc(m.id) + '">' + ico('edit', 'sm') + ' 微调素材</button>' +
                    '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-open-preset" data-id="' + esc(m.id) + '">' + ico('sliders', 'sm') + ' 编辑预设</button>'
                  : '') +
                '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-view-bot-json" data-id="' + esc(m.id) + '">' + ico('code', 'sm') + ' 查看 Bot JSON</button>' +
                '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-copy-mat" data-id="' + esc(m.id) + '">' + ico('copy', 'sm') + ' 复制文案</button>' +
              '</div>' +
              '<div class="adm-mat-ft-r">' +
                '<span class="adm-mat-time tnum">送入 ' + esc(fmtShortTime(m.sentAt)) + (m.botReadyAt ? (' · 放行 ' + esc(fmtShortTime(m.botReadyAt))) : '') + '</span>' +
                (writable
                  ? '<button type="button" class="btn btn-subtle is-danger btn-xs" data-act="adf-del-mat" data-id="' + esc(m.id) + '">' + ico('trash', 'sm') + ' 移除</button>'
                  : '') +
              '</div>' +
            '</div>' +
          '</article>';
        }).join('') +
      '</div>';
  }

  /* ==========================================================================
     Tab ② 投放预设配置（Meta 必填项 + UTM/站内归因 + 自动带入默认模板 + USD↔TWD）
     ========================================================================== */
  function renderPresetFormFields(prefix, cfg, writable, sampleVars) {
    var dis = writable ? '' : ' disabled';
    var aud = cfg.audienceConfig || { countries: ['TW'], ageMin: 22, ageMax: 48, gender: 'all', interests: [], customAudiences: [], excludedAudiences: [], placements: 'advantage_plus' };
    var tw = cfg.twAdDisclaimer || { required: true, beneficiary: '', payer: '', authCode: '', note: '' };
    var utm = cfg.utmConfig || DEFAULT_UTM;
    var cur = cfg.budgetCurrency || 'TWD';
    var rate = Number(cfg.usdToTwdRate) || 32;
    var dailyEq = cfg.dailyBudget != null ? convertAmt(cfg.dailyBudget, cur, cur === 'USD' ? 'TWD' : 'USD', rate) : null;
    var stopEq = cfg.stopLossSpend != null ? convertAmt(cfg.stopLossSpend, cur, cur === 'USD' ? 'TWD' : 'USD', rate) : null;
    var cpaEq = cfg.targetCpa != null ? convertAmt(cfg.targetCpa, cur, cur === 'USD' ? 'TWD' : 'USD', rate) : null;
    var previewUrl = buildPreviewFinalUrl(cfg.landingPageUrl, utm, sampleVars);

    return '<div class="adm-preset-sec">' +
        '<div class="adm-preset-sec-t">1. Meta 广告账户与必填合规字段</div>' +
        '<div class="form-grid-4">' +
          '<div class="f-row"><label>Meta 广告账户 ID *</label><input class="inp" id="' + prefix + '_meta_acc" value="' + esc(cfg.metaAdAccountId || '') + '" placeholder="act_1234567890"' + dis + '></div>' +
          '<div class="f-row"><label>Facebook 主页 ID *</label><input class="inp" id="' + prefix + '_meta_page" value="' + esc(cfg.metaPageId || '') + '" placeholder="Page ID"' + dis + '></div>' +
          '<div class="f-row"><label>Instagram 账号 ID</label><input class="inp" id="' + prefix + '_meta_ig" value="' + esc(cfg.metaIgActorId || '') + '" placeholder="IG Actor ID（选填）"' + dis + '></div>' +
          '<div class="f-row"><label>Meta Pixel ID *</label><input class="inp" id="' + prefix + '_meta_pixel" value="' + esc(cfg.metaPixelId || '') + '" placeholder="Pixel / Dataset ID"' + dis + '></div>' +
        '</div>' +
        '<div class="form-grid-4">' +
          '<div class="f-row"><label>转化事件 *</label><select class="sel" id="' + prefix + '_meta_event"' + dis + '>' +
            Object.keys(META_CONVERSION_EVENTS).map(function (k) {
              return '<option value="' + k + '"' + ((cfg.metaConversionEvent || 'PURCHASE') === k ? ' selected' : '') + '>' + META_CONVERSION_EVENTS[k] + '</option>';
            }).join('') +
          '</select></div>' +
          '<div class="f-row"><label>优化目标</label><select class="sel" id="' + prefix + '_meta_goal"' + dis + '>' +
            Object.keys(META_OPT_GOALS).map(function (k) {
              return '<option value="' + k + '"' + ((cfg.metaOptimizationGoal || 'OFFSITE_CONVERSIONS') === k ? ' selected' : '') + '>' + META_OPT_GOALS[k] + '</option>';
            }).join('') +
          '</select></div>' +
          '<div class="f-row"><label>广告初始状态 *</label><select class="sel" id="' + prefix + '_meta_init"' + dis + '>' +
            Object.keys(META_INIT_STATUSES).map(function (k) {
              return '<option value="' + k + '"' + ((cfg.metaInitialStatus || 'PAUSED') === k ? ' selected' : '') + '>' + META_INIT_STATUSES[k] + '</option>';
            }).join('') +
          '</select></div>' +
          '<div class="f-row"><label>台湾广告声明</label><label class="adm-inline-chk"><input type="checkbox" id="' + prefix + '_tw_req"' + (tw.required !== false ? ' checked' : '') + dis + '><span>启用台湾实名声明（受益人/出资人）</span></label></div>' +
        '</div>' +
        '<div class="form-grid-4">' +
          '<div class="f-row"><label>台湾声明 · 受益人 (Beneficiary)</label><input class="inp" id="' + prefix + '_tw_ben" value="' + esc(tw.beneficiary || '') + '" placeholder="如：逛逛運動有限公司"' + dis + '></div>' +
          '<div class="f-row"><label>台湾声明 · 出资人 (Payer)</label><input class="inp" id="' + prefix + '_tw_pay" value="' + esc(tw.payer || '') + '" placeholder="如：逛逛運動有限公司"' + dis + '></div>' +
          '<div class="f-row"><label>排期开始时间（上海/台北）</label><input class="inp tnum" id="' + prefix + '_sched_start" value="' + esc(cfg.scheduleStartTime || '') + '" placeholder="如：2027-01-03 00:00"' + dis + '></div>' +
          '<div class="f-row"><label>排期结束时间（选填）</label><input class="inp tnum" id="' + prefix + '_sched_end" value="' + esc(cfg.scheduleEndTime || '') + '" placeholder="留空表示持续投放"' + dis + '></div>' +
        '</div>' +
      '</div>' +

      '<div class="adm-preset-sec">' +
        '<div class="adm-preset-sec-t">2. 结构化受众定向</div>' +
        '<div class="form-grid-4">' +
          '<div class="f-row"><label>国家/地区（逗号分隔）</label><input class="inp" id="' + prefix + '_aud_countries" value="' + esc((aud.countries || ['TW']).join(',')) + '" placeholder="TW"' + dis + '></div>' +
          '<div class="f-row"><label>年龄区间</label><div style="display:flex;gap:6px;align-items:center"><input class="inp tnum" type="number" min="18" max="65" id="' + prefix + '_aud_amin" value="' + esc(aud.ageMin || 22) + '"' + dis + '><span>-</span><input class="inp tnum" type="number" min="18" max="65" id="' + prefix + '_aud_amax" value="' + esc(aud.ageMax || 48) + '"' + dis + '></div></div>' +
          '<div class="f-row"><label>性别</label><select class="sel" id="' + prefix + '_aud_gender"' + dis + '>' +
            Object.keys(AUDIENCE_GENDERS).map(function (k) {
              return '<option value="' + k + '"' + ((aud.gender || 'all') === k ? ' selected' : '') + '>' + AUDIENCE_GENDERS[k] + '</option>';
            }).join('') +
          '</select></div>' +
          '<div class="f-row"><label>投放版位</label><select class="sel" id="' + prefix + '_aud_place"' + dis + '>' +
            Object.keys(AUDIENCE_PLACEMENTS).map(function (k) {
              return '<option value="' + k + '"' + ((aud.placements || 'advantage_plus') === k ? ' selected' : '') + '>' + AUDIENCE_PLACEMENTS[k] + '</option>';
            }).join('') +
          '</select></div>' +
        '</div>' +
        '<div class="form-grid-3">' +
          '<div class="f-row"><label>兴趣关键词（逗号分隔）</label><input class="inp" id="' + prefix + '_aud_int" value="' + esc((aud.interests || []).join(', ')) + '" placeholder="如：女裝穿搭, 韓系時尚, 網購"' + dis + '></div>' +
          '<div class="f-row"><label>自定义受众 ID（选填）</label><input class="inp" id="' + prefix + '_aud_custom" value="' + esc((aud.customAudiences || []).join(', ')) + '" placeholder="Custom Audience IDs"' + dis + '></div>' +
          '<div class="f-row"><label>受众文字摘要（展示用）</label><input class="inp" id="' + prefix + '_aud" value="' + esc(cfg.targetAudience || '') + '" placeholder="留空自动由结构化受众生成"' + dis + '></div>' +
        '</div>' +
      '</div>' +

      '<div class="adm-preset-sec">' +
        '<div class="adm-preset-sec-t">3. 落地页 URL 模板 + UTM 与站内归因追踪参数</div>' +
        '<div class="form-grid-2">' +
          '<div class="f-row"><label>落地页 URL 模板（支持 {product_id}）</label><input class="inp" id="' + prefix + '_lp" value="' + esc(cfg.landingPageUrl || 'https://shop.guangguang.tw/product/{product_id}') + '"' + dis + '></div>' +
          '<div class="f-row"><label>站内归因追踪参数（Query 格式）</label><input class="inp" id="' + prefix + '_utm_attr" value="' + esc(utm.siteAttribution || DEFAULT_UTM.siteAttribution) + '" placeholder="gg_src=meta_ad&gg_mid={material_id}&gg_cid={creative_code}&gg_pid={product_id}"' + dis + '></div>' +
        '</div>' +
        '<div class="form-grid-4">' +
          '<div class="f-row"><label>utm_source</label><input class="inp" id="' + prefix + '_utm_src" value="' + esc(utm.utmSource || '') + '" placeholder="facebook"' + dis + '></div>' +
          '<div class="f-row"><label>utm_medium</label><input class="inp" id="' + prefix + '_utm_med" value="' + esc(utm.utmMedium || '') + '" placeholder="paid_social"' + dis + '></div>' +
          '<div class="f-row"><label>utm_campaign</label><input class="inp" id="' + prefix + '_utm_camp" value="' + esc(utm.utmCampaign || '') + '" placeholder="gg_{product_id}_{creative_code}"' + dis + '></div>' +
          '<div class="f-row"><label>utm_content</label><input class="inp" id="' + prefix + '_utm_cnt" value="' + esc(utm.utmContent || '') + '" placeholder="{creative_code}"' + dis + '></div>' +
        '</div>' +
        '<div class="adm-final-url-box">' +
          '<span>输出最终落地页链接预览：</span>' +
          '<code id="' + prefix + '_final_lp_preview">' + esc(previewUrl) + '</code>' +
        '</div>' +
      '</div>' +

      '<div class="adm-preset-sec">' +
        '<div class="adm-preset-sec-t">4. 预算周期、USD↔TWD 换算口径与考核止损（含加购率）</div>' +
        '<div class="form-grid-4">' +
          '<div class="f-row"><label>预算/考核币种</label><select class="sel" id="' + prefix + '_cur"' + dis + '>' +
            '<option value="TWD"' + (cur === 'TWD' ? ' selected' : '') + '>TWD (新台币 NT$)</option>' +
            '<option value="USD"' + (cur === 'USD' ? ' selected' : '') + '>USD (美元 $ · 对齐 Meta 扣费)</option>' +
          '</select></div>' +
          '<div class="f-row"><label>USD ↔ TWD 换算汇率</label><input class="inp tnum" type="number" step="0.1" min="1" id="' + prefix + '_rate" value="' + esc(rate) + '" placeholder="32"' + dis + '></div>' +
          '<div class="f-row"><label>日预算 (' + esc(cur) + ') <em class="adm-fx-hint tnum" id="' + prefix + '_fx_daily">' + (dailyEq != null ? ('≈ ' + (cur === 'USD' ? ('NT$' + fmtMoney(dailyEq)) : fmtUsd(dailyEq))) : '') + '</em></label><input class="inp tnum" type="number" step="0.01" min="1" id="' + prefix + '_daily" value="' + esc(cfg.dailyBudget != null ? cfg.dailyBudget : '') + '" placeholder="如 1500"' + dis + '></div>' +
          '<div class="f-row"><label>测试周期（天） / 总预算</label><div style="display:flex;gap:6px"><input class="inp tnum" type="number" min="1" max="365" id="' + prefix + '_days" value="' + esc(cfg.testDays != null ? cfg.testDays : '') + '" placeholder="5 天" style="width:78px"' + dis + '><input class="inp tnum" type="number" step="0.01" min="1" id="' + prefix + '_total" value="' + esc(cfg.totalBudget != null ? cfg.totalBudget : '') + '" placeholder="总预算" style="flex:1"' + dis + '></div></div>' +
        '</div>' +
        '<div class="form-grid-4">' +
          '<div class="f-row"><label>出价方式</label><select class="sel" id="' + prefix + '_bid"' + dis + '>' +
            Object.keys(BID_STRATEGY_LABELS).map(function (k) {
              return '<option value="' + k + '"' + ((cfg.bidStrategy || '') === k ? ' selected' : '') + '>' + BID_STRATEGY_LABELS[k] + '</option>';
            }).join('') +
          '</select></div>' +
          '<div class="f-row"><label>出价上限 (' + esc(cur) + ' · 选填)</label><input class="inp tnum" type="number" step="0.01" min="1" id="' + prefix + '_bid_amt" value="' + esc(cfg.bidAmount != null ? cfg.bidAmount : '') + '" placeholder="留空不限制"' + dis + '></div>' +
          '<div class="f-row"><label>目标 CPA (' + esc(cur) + ') <em class="adm-fx-hint tnum" id="' + prefix + '_fx_cpa">' + (cpaEq != null ? ('≈ ' + (cur === 'USD' ? ('NT$' + fmtMoney(cpaEq)) : fmtUsd(cpaEq))) : '') + '</em></label><input class="inp tnum" type="number" step="0.01" min="1" id="' + prefix + '_cpa" value="' + esc(cfg.targetCpa != null ? cfg.targetCpa : '') + '" placeholder="如 350"' + dis + '></div>' +
          '<div class="f-row"><label>止损花费线 (' + esc(cur) + ') <em class="adm-fx-hint tnum" id="' + prefix + '_fx_stop">' + (stopEq != null ? ('≈ ' + (cur === 'USD' ? ('NT$' + fmtMoney(stopEq)) : fmtUsd(stopEq))) : '') + '</em></label><input class="inp tnum" type="number" step="0.01" min="1" id="' + prefix + '_stop" value="' + esc(cfg.stopLossSpend != null ? cfg.stopLossSpend : '') + '" placeholder="如 1500"' + dis + '></div>' +
        '</div>' +
        '<div class="form-grid-4">' +
          '<div class="f-row"><label>目标 ROAS</label><input class="inp tnum" type="number" step="0.1" min="0.1" id="' + prefix + '_roas" value="' + esc(cfg.targetRoas != null ? cfg.targetRoas : '') + '" placeholder="如 2.2"' + dis + '></div>' +
          '<div class="f-row"><label>目标 CTR (%)</label><input class="inp tnum" type="number" step="0.1" min="0.1" id="' + prefix + '_ctr" value="' + esc(cfg.targetCtr != null ? cfg.targetCtr : '') + '" placeholder="如 1.8"' + dis + '></div>' +
          '<div class="f-row"><label>目标加购率 (%)</label><input class="inp tnum" type="number" step="0.1" min="0.1" id="' + prefix + '_atc" value="' + esc(cfg.targetAtcRate != null ? cfg.targetAtcRate : '') + '" placeholder="如 7.0"' + dis + '></div>' +
          '<div class="f-row"><label>给 Bot 备注（选填）</label><input class="inp" id="' + prefix + '_note" value="' + esc(cfg.presetNote || '') + '" placeholder="命名规则 / 特别说明"' + dis + '></div>' +
        '</div>' +
        '<div class="f-row"><label>放量规则</label><input class="inp" id="' + prefix + '_scale" value="' + esc(cfg.scaleRule || '') + '" placeholder="如：连续 2 天 ROAS ≥ 2.5 且加购率 ≥ 7% 时加预算 30%"' + dis + '></div>' +
      '</div>';
  }

  function readPresetFormFields(prefix) {
    var splitCsv = function (s) {
      return String(s || '').split(/[,，、;\n]+/).map(function (x) { return x.trim(); }).filter(Boolean);
    };
    var twReqEl = document.getElementById(prefix + '_tw_req');
    return {
      metaAdAccountId: readVal(prefix + '_meta_acc').trim(),
      metaPageId: readVal(prefix + '_meta_page').trim(),
      metaIgActorId: readVal(prefix + '_meta_ig').trim(),
      metaPixelId: readVal(prefix + '_meta_pixel').trim(),
      metaConversionEvent: readVal(prefix + '_meta_event') || 'PURCHASE',
      metaOptimizationGoal: readVal(prefix + '_meta_goal') || 'OFFSITE_CONVERSIONS',
      metaInitialStatus: readVal(prefix + '_meta_init') || 'PAUSED',
      twAdDisclaimer: {
        required: twReqEl ? !!twReqEl.checked : true,
        beneficiary: readVal(prefix + '_tw_ben').trim(),
        payer: readVal(prefix + '_tw_pay').trim(),
        authCode: '',
        note: ''
      },
      scheduleStartTime: readVal(prefix + '_sched_start').trim(),
      scheduleEndTime: readVal(prefix + '_sched_end').trim(),
      audienceConfig: {
        countries: splitCsv(readVal(prefix + '_aud_countries') || 'TW').map(function (c) { return c.toUpperCase(); }),
        ageMin: Number(readVal(prefix + '_aud_amin')) || 22,
        ageMax: Number(readVal(prefix + '_aud_amax')) || 48,
        gender: readVal(prefix + '_aud_gender') || 'all',
        placements: readVal(prefix + '_aud_place') || 'advantage_plus',
        interests: splitCsv(readVal(prefix + '_aud_int')),
        customAudiences: splitCsv(readVal(prefix + '_aud_custom')),
        excludedAudiences: []
      },
      targetAudience: readVal(prefix + '_aud').trim(),
      landingPageUrl: readVal(prefix + '_lp').trim(),
      utmConfig: {
        utmSource: readVal(prefix + '_utm_src').trim(),
        utmMedium: readVal(prefix + '_utm_med').trim(),
        utmCampaign: readVal(prefix + '_utm_camp').trim(),
        utmContent: readVal(prefix + '_utm_cnt').trim(),
        utmTerm: '',
        siteAttribution: readVal(prefix + '_utm_attr').trim()
      },
      budgetCurrency: readVal(prefix + '_cur') || 'TWD',
      usdToTwdRate: Number(readVal(prefix + '_rate')) || 32,
      dailyBudget: readVal(prefix + '_daily'),
      totalBudget: readVal(prefix + '_total'),
      testDays: readVal(prefix + '_days'),
      bidStrategy: readVal(prefix + '_bid'),
      bidAmount: readVal(prefix + '_bid_amt'),
      targetCpa: readVal(prefix + '_cpa'),
      targetRoas: readVal(prefix + '_roas'),
      targetCtr: readVal(prefix + '_ctr'),
      targetAtcRate: readVal(prefix + '_atc'),
      stopLossSpend: readVal(prefix + '_stop'),
      scaleRule: readVal(prefix + '_scale').trim(),
      presetNote: readVal(prefix + '_note').trim()
    };
  }

  function renderPresetsTab() {
    var writable = canWrite();
    var st = state.settings || {};
    var list = state.materials || [];
    var selIds = Object.keys(state.presetSelected).filter(function (id) { return state.presetSelected[id]; });
    var allChecked = list.length > 0 && selIds.length === list.length;

    var tplCfg = {
      metaAdAccountId: st.defaultMetaAdAccountId,
      metaPageId: st.defaultMetaPageId,
      metaIgActorId: st.defaultMetaIgActorId,
      metaPixelId: st.defaultMetaPixelId,
      metaConversionEvent: st.defaultMetaConversionEvent,
      metaOptimizationGoal: st.defaultMetaOptimizationGoal,
      metaInitialStatus: st.defaultMetaInitialStatus,
      twAdDisclaimer: st.defaultTwAdDisclaimer,
      scheduleStartTime: st.defaultScheduleStartTime,
      scheduleEndTime: st.defaultScheduleEndTime,
      audienceConfig: st.defaultAudienceConfig,
      targetAudience: st.defaultTargetAudience,
      landingPageUrl: st.landingPageTemplate,
      utmConfig: st.defaultUtmConfig,
      budgetCurrency: st.defaultBudgetCurrency,
      usdToTwdRate: st.usdToTwdRate,
      dailyBudget: st.defaultDailyBudget,
      totalBudget: st.defaultTotalBudget,
      testDays: st.defaultTestDays,
      bidStrategy: st.defaultBidStrategy,
      bidAmount: st.defaultBidAmount,
      targetCpa: st.defaultTargetCpa,
      targetRoas: st.defaultTargetRoas,
      targetCtr: st.defaultTargetCtr,
      targetAtcRate: st.defaultTargetAtcRate,
      stopLossSpend: st.defaultStopLossSpend,
      scaleRule: st.defaultScaleRule,
      presetNote: st.defaultPresetNote
    };

    var tplCard = '<div class="card adm-preset-tpl-card">' +
      '<div class="card-hd">' +
        '<div><h3>默认 Meta 投放预设模板（新素材送入自动带入 · 保留单条手动覆盖）</h3>' +
        '<p class="pg-m">保存后，从「商品测试」新送入流转的素材将自动继承此模板中的 Meta 必填项、UTM/归因链接、受众与 USD↔TWD 预算考核口径。</p></div>' +
        (writable ? '<button type="button" class="btn btn-primary btn-sm" data-act="adf-save-settings">' + ico('save', 'sm') + ' 保存默认模板</button>' : '') +
      '</div>' +
      '<div class="card-bd">' +
        renderPresetFormFields('adf_set', tplCfg, writable, { productId: '101205', creativeCode: 'CR-1001', materialId: 'adm_demo01', channel: 'meta_fb' }) +
      '</div>' +
    '</div>';

    var batchBar = '<div class="adm-batch-bar">' +
      '<div class="adm-batch-l tnum">已勾选 <b>' + selIds.length + '</b> / ' + list.length + ' 条素材</div>' +
      '<div style="display:flex;gap:8px;align-items:center">' +
        (writable && selIds.length > 0
          ? '<button type="button" class="btn btn-primary btn-xs" data-act="adf-batch-apply-default">将默认模板应用到已选 ' + selIds.length + ' 条</button>' +
            '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-preset-clear-sel">清空勾选</button>'
          : '<span class="pg-m">勾选下方已有素材可批量覆写为默认模板，或点击「编辑预设」单条微调</span>') +
      '</div>' +
    '</div>';

    var tblHtml = !list.length
      ? '<div class="adm-empty-box"><p>暂无流转素材，请先在商品测试确认并送入素材。</p></div>'
      : '<div class="card"><div class="tbl-wrap"><table class="tbl">' +
          '<thead><tr>' +
            '<th style="width:36px"><input type="checkbox" id="adf_preset_chk_all"' + (allChecked ? ' checked' : '') + (writable ? '' : ' disabled') + '></th>' +
            '<th>素材编号 / 商品</th>' +
            '<th>Meta 账户 / Pixel / 转化</th>' +
            '<th>预算与 USD↔TWD 口径</th>' +
            '<th>受众与最终落地页</th>' +
            '<th>考核（含加购率）与止损</th>' +
            '<th>5 态状态</th>' +
            '<th style="width:92px">操作</th>' +
          '</tr></thead>' +
          '<tbody>' +
            list.map(function (m) {
              var pr = m.preset || {};
              var usdEq = pr.usdEquivalent || {};
              var twdEq = pr.twdEquivalent || {};
              var stMeta = PREP_STATUS_META[m.status || m.prepStatus] || PREP_STATUS_META.pending_review;
              var metaTxt = [
                pr.metaAdAccountId ? ('账户 ' + pr.metaAdAccountId) : '',
                pr.metaPageId ? ('主页 ' + pr.metaPageId) : '',
                pr.metaPixelId ? ('Pixel ' + pr.metaPixelId) : '',
                pr.metaConversionEvent ? pr.metaConversionEvent : ''
              ].filter(Boolean).join(' · ');
              var budgetTxt = pr.dailyBudget != null
                ? ('日 ' + fmtDualMoney(twdEq.dailyBudget, usdEq.dailyBudget) + (pr.testDays ? (' · ' + pr.testDays + '天') : ''))
                : '';
              var goalTxt = [
                pr.targetRoas != null ? ('ROAS ≥ ' + pr.targetRoas) : '',
                pr.targetCpa != null ? ('CPA ≤ ' + fmtDualMoney(twdEq.targetCpa, usdEq.targetCpa)) : '',
                pr.targetAtcRate != null ? ('加购率 ≥ ' + pr.targetAtcRate + '%') : '',
                pr.stopLossSpend != null ? ('止损 ' + fmtDualMoney(twdEq.stopLossSpend, usdEq.stopLossSpend)) : ''
              ].filter(Boolean).join(' / ');
              return '<tr>' +
                '<td><input type="checkbox" data-adf-preset-chk="' + esc(m.id) + '"' + (state.presetSelected[m.id] ? ' checked' : '') + (writable ? '' : ' disabled') + '></td>' +
                '<td><div><b class="tnum">' + esc(m.creativeCode || m.id) + '</b> ' + esc(m.title) + '</div><div class="pg-m tnum">#' + m.productId + ' ' + esc(m.specTag) + '</div></td>' +
                '<td>' + (metaTxt ? ('<div>' + esc(metaTxt) + '</div>') : '<span class="pg-m">未配 Meta 字段</span>') +
                  (pr.metaMissingFields && pr.metaMissingFields.length ? '<div class="pg-m" style="color:var(--warn)">缺：' + esc(pr.metaMissingFields.join('、')) + '</div>' : '<div class="pg-m" style="color:var(--ok)">✓ Meta 必填齐备 · ' + esc(pr.metaInitialStatus === 'PAUSED' ? '暂停草稿' : '启用') + '</div>') +
                '</td>' +
                '<td class="tnum">' + (budgetTxt ? esc(budgetTxt) : '<span class="pg-m">未设定</span>') + '</td>' +
                '<td style="max-width:240px"><div class="pg-m">' + esc(pr.targetAudience || '—') + '</div><div class="adm-lp-mini tnum" title="' + esc(m.finalLandingPageUrl || '') + '">' + esc(m.finalLandingPageUrl || '—') + '</div></td>' +
                '<td class="tnum">' + (goalTxt ? esc(goalTxt) : '<span class="pg-m">未设定</span>') + '</td>' +
                '<td><span class="tag ' + esc(stMeta.cls) + '">' + esc(stMeta.label) + '</span></td>' +
                '<td>' + (writable ? '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-open-preset" data-id="' + esc(m.id) + '">编辑预设</button>' : '—') + '</td>' +
              '</tr>';
            }).join('') +
          '</tbody>' +
        '</table></div></div>';

    return tplCard + batchBar + tblHtml;
  }

  /* ==========================================================================
     Tab ③ 素材数据回传（5 态 + Meta ID + 加购数/加购率 + 统一币种考核止损）
     ========================================================================== */
  function renderMetricsTab() {
    var writable = canWrite();
    var all = state.materials || [];
    var prodTotals = state.productTotals || [];
    var shownMats = state.metricsFilterPid > 0
      ? all.filter(function (m) { return Number(m.productId) === Number(state.metricsFilterPid); })
      : all;

    var bar = '<div class="adm-filter-bar">' +
      '<div class="adm-seg-pills">' +
        '<button type="button" class="adm-seg-pill' + (state.metricsView === 'material' ? ' on' : '') + '" data-act="adf-metrics-view" data-v="material">按素材明细（默认） <span class="tnum">' + all.length + '</span></button>' +
        '<button type="button" class="adm-seg-pill' + (state.metricsView === 'product' ? ' on' : '') + '" data-act="adf-metrics-view" data-v="product">按产品 ID 合计 <span class="tnum">' + prodTotals.length + '</span></button>' +
      '</div>' +
      '<div class="adm-filter-r">' +
        (state.metricsView === 'material' && state.metricsFilterPid > 0
          ? '<span class="tag tag-blue">仅看商品 #' + state.metricsFilterPid + ' 的素材 <button type="button" class="adm-tag-x" data-act="adf-metrics-clear-pid">×</button></span>'
          : '') +
        '<span class="pg-m">按「素材 + 日期」覆盖更新（不累加）；收到首笔消耗自动变为「投放中」；统一按 TWD / USD 换算口径判定考核与止损</span>' +
      '</div>' +
    '</div>';

    if (!all.length) {
      return bar + '<div class="adm-empty-box"><p>暂无流转素材与回传数据，请先从商品测试送入已确认素材。</p></div>';
    }

    if (state.metricsView === 'product') {
      return bar +
        '<div class="card"><div class="tbl-wrap"><table class="tbl">' +
          '<thead><tr>' +
            '<th>商品 ID / 名称</th>' +
            '<th>关联素材</th>' +
            '<th class="tnum">合计花费 (TWD / USD)</th>' +
            '<th class="tnum">曝光 / 点击 (CTR)</th>' +
            '<th class="tnum">加购数 / 加购率</th>' +
            '<th class="tnum">下单 / CPA</th>' +
            '<th class="tnum">购买金额</th>' +
            '<th class="tnum">综合 7 日 ROAS</th>' +
          '</tr></thead>' +
          '<tbody>' +
            prodTotals.map(function (pt) {
              return '<tr>' +
                '<td><div style="display:flex;gap:8px;align-items:center">' +
                  '<img src="' + esc(pt.productImageUrl || '../image/placeholder.png') + '" alt="" style="width:36px;height:36px;border-radius:6px;object-fit:cover">' +
                  '<div><b class="tnum">#' + pt.productId + '</b> ' + esc(pt.productTitle) + '<div class="pg-m tnum">素材 ' + pt.materialCount + ' 条 · 投放中 ' + (pt.runningCount || 0) + ' · 草稿 ' + (pt.draftCreatedCount || 0) + '</div></div>' +
                '</div></td>' +
                '<td><div style="display:flex;gap:4px;flex-wrap:wrap">' +
                  (pt.materialCodes || []).map(function (code) {
                    return '<button type="button" class="tag tag-blue" data-act="adf-metrics-by-pid" data-pid="' + pt.productId + '" style="cursor:pointer">' + esc(code) + '</button>';
                  }).join('') +
                '</div></td>' +
                '<td class="tnum"><div>NT$' + fmtMoney(pt.spendTwd || pt.spend) + '</div><div class="pg-m">' + fmtUsd(pt.spendUsd || 0) + '</div></td>' +
                '<td class="tnum">' + fmtInt(pt.impressions) + ' / ' + fmtInt(pt.clicks) + ' (' + pt.ctrPct + '%)</td>' +
                '<td class="tnum"><b>' + fmtInt(pt.addToCartCount || 0) + '</b> <span class="pg-m">(' + (pt.atcRatePct || 0) + '%)</span></td>' +
                '<td class="tnum">' + fmtInt(pt.ordersCount) + (pt.ordersCount > 0 ? ('<div class="pg-m">NT$' + fmtMoney(pt.cpaTwd || pt.cpa) + ' / ' + fmtUsd(pt.cpaUsd || 0) + '</div>') : '') + '</td>' +
                '<td class="tnum"><div>NT$' + fmtMoney(pt.purchaseValueTwd || pt.purchaseValue) + '</div><div class="pg-m">' + fmtUsd(pt.purchaseValueUsd || 0) + '</div></td>' +
                '<td class="tnum"><b>' + ((pt.spendTwd || pt.spend) > 0 ? pt.roas7d.toFixed(2) : '—') + '</b></td>' +
              '</tr>';
            }).join('') +
          '</tbody>' +
        '</table></div></div>';
    }

    return bar +
      '<div class="card"><div class="tbl-wrap"><table class="tbl">' +
        '<thead><tr>' +
          '<th>素材 / 商品 / Meta 广告编号</th>' +
          '<th>5 态状态</th>' +
          '<th class="tnum">花费 (TWD / USD)</th>' +
          '<th class="tnum">曝光 / 点击 (CTR)</th>' +
          '<th class="tnum">加购数 / 加购率</th>' +
          '<th class="tnum">下单 / CPA</th>' +
          '<th class="tnum">销售额 / ROAS</th>' +
          '<th>考核与止损（统一币种）</th>' +
          '<th>评级</th>' +
          '<th style="width:155px">操作</th>' +
        '</tr></thead>' +
        '<tbody>' +
          shownMats.map(function (m) {
            var met = m.metrics || {};
            var st = m.status || m.prepStatus || 'pending_review';
            var stMeta = PREP_STATUS_META[st] || PREP_STATUS_META.pending_review;
            var ev = m.goalEvaluation || { verdict: 'no_data', verdictLabel: '待回传数据', checks: [] };
            var vm = VERDICT_META[ev.verdict] || VERDICT_META.no_data;
            var pm = PERF_TIER_META[m.perfTier || ''] || PERF_TIER_META[''];
            var ras = m.readyAssetStatus || {};
            var thumb = (ras.imageUrls && ras.imageUrls[0]) || m.imageUrl || (m.sourceImages && m.sourceImages[0] && m.sourceImages[0].url) || m.productImageUrl || '../image/placeholder.png';
            var metaIdsLine = [
              m.metaAdId ? ('Ad:' + m.metaAdId) : '',
              m.metaAdsetId ? ('AdSet:' + m.metaAdsetId) : '',
              m.metaCampaignId ? ('Camp:' + m.metaCampaignId) : ''
            ].filter(Boolean).join(' · ');
            return '<tr>' +
              '<td><div style="display:flex;gap:8px;align-items:flex-start">' +
                '<img src="' + esc(thumb) + '" alt="" style="width:40px;height:40px;border-radius:6px;object-fit:cover;flex-shrink:0">' +
                '<div>' +
                  '<div><b class="tnum">' + esc(m.creativeCode || m.id) + '</b> ' + esc(m.title) + '</div>' +
                  '<div class="pg-m tnum">#' + m.productId + ' ' + esc(m.productTitle) + '</div>' +
                  (metaIdsLine ? '<div class="pg-m tnum" style="color:var(--blue)">' + esc(metaIdsLine) + '</div>' : '<div class="pg-m">尚未关联 Meta 广告编号</div>') +
                '</div>' +
              '</div></td>' +
              '<td><span class="tag ' + esc(stMeta.cls) + '">' + esc(stMeta.label) + '</span><div class="pg-m">' + esc(m.specTag) + '</div></td>' +
              '<td class="tnum">' + (met.daysCount > 0 ? ('<div>NT$' + fmtMoney(met.spendTwd || met.spend) + '</div><div class="pg-m">' + fmtUsd(met.spendUsd || 0) + '</div>') : '—') + '</td>' +
              '<td class="tnum">' + (met.daysCount > 0 ? (fmtInt(met.impressions) + ' / ' + fmtInt(met.clicks) + '<div class="pg-m">CTR ' + met.ctrPct + '%</div>') : '—') + '</td>' +
              '<td class="tnum">' + (met.daysCount > 0 ? ('<b>' + fmtInt(met.addToCartCount || 0) + '</b><div class="pg-m">加购率 ' + (met.atcRatePct || 0) + '%</div>') : '—') + '</td>' +
              '<td class="tnum">' + (met.daysCount > 0 ? ('<b>' + fmtInt(met.ordersCount) + '</b>' + (met.ordersCount > 0 ? ('<div class="pg-m">NT$' + fmtMoney(met.cpaTwd || met.cpa) + ' / ' + fmtUsd(met.cpaUsd || 0) + '</div>') : '')) : '—') + '</td>' +
              '<td class="tnum">' + (met.daysCount > 0 ? ('<div>NT$' + fmtMoney(met.purchaseValueTwd || met.purchaseValue) + '</div><div>ROAS <b>' + (met.roas7d || 0).toFixed(2) + '</b></div>' + (met.lastMetricDate ? '<div class="pg-m">' + esc(met.lastMetricDate) + '</div>' : '')) : '—') + '</td>' +
              '<td><span class="tag ' + vm.cls + '">' + esc(ev.verdictLabel) + '</span>' +
                (ev.checks && ev.checks.length
                  ? '<div class="pg-m" style="margin-top:4px;line-height:1.45">' + ev.checks.map(function (ck) {
                      return '<span style="display:block;color:' + (ck.ok ? 'var(--ok)' : 'var(--danger)') + '">' + (ck.ok ? '✓ ' : '✗ ') + esc(ck.label) + '：' + esc(ck.actual) + '</span>';
                    }).join('') + '</div>'
                  : '') +
              '</td>' +
              '<td><span class="tag ' + pm.cls + '">' + esc(pm.label) + '</span></td>' +
              '<td><div style="display:flex;gap:5px;flex-wrap:wrap">' +
                (writable
                  ? '<button type="button" class="btn btn-subtle btn-xs" data-act="adf-open-manual-metric" data-id="' + esc(m.id) + '">录入数据</button>' +
                    '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-open-perf" data-id="' + esc(m.id) + '">考核/评级</button>' +
                    (st !== 'paused_review'
                      ? '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-set-status" data-id="' + esc(m.id) + '" data-v="paused_review">暂停/复盘</button>'
                      : '')
                  : '—') +
              '</div></td>' +
            '</tr>';
          }).join('') +
        '</tbody>' +
      '</table></div></div>';
  }

  /* ==========================================================================
     Tab ④ Bot 对接接口（4 个对外接口 + 完整 HMAC-SHA256 签名规则与调用示例）
     ========================================================================== */
  function renderApiTab() {
    var writable = canWrite();
    var cfg = state.openApiConfig || {};
    var base = state.publicBaseUrl || (window.location ? window.location.origin : 'https://wn.tangletang.top');
    var readyList = (state.materials || []).filter(function (m) { return (m.status || m.prepStatus) === 'bot_ready'; });
    var allList = state.materials || [];
    var sampleMat = allList[0] || null;
    var sampleCode = (sampleMat && sampleMat.creativeCode) || 'CR-1001';
    var sampleId = (sampleMat && sampleMat.id) || 'adm_xxxxxxxx';
    var sampleAppKey = cfg.appKey || 'YOUR_APP_KEY';

    var readySample = JSON.stringify({
      code: 0,
      errCode: 0,
      message: 'OK',
      body: {
        total: 1,
        materials: [{
          materialId: sampleId,
          creativeCode: sampleCode,
          status: 'bot_ready',
          finalLandingPageUrl: 'https://shop.guangguang.tw/product/101205?utm_source=facebook&utm_medium=paid_social&utm_campaign=gg_101205_CR-1001&utm_content=CR-1001&gg_src=meta_ad&gg_mid=' + sampleId + '&gg_cid=' + sampleCode + '&gg_pid=101205',
          readyAssets: {
            complete: true,
            imageUrls: ['https://wn.tangletang.top/uploads/ad_ready_1.jpg'],
            videoUrl: '',
            coverUrl: '',
            directMediaUrls: ['https://wn.tangletang.top/uploads/ad_ready_1.jpg']
          },
          metaConfig: {
            adAccountId: 'act_1234567890',
            pageId: '10099887766',
            igActorId: '1784140012345',
            pixelId: '9876543210123',
            optimizationGoal: 'OFFSITE_CONVERSIONS',
            conversionEvent: 'PURCHASE',
            twAdDisclaimer: { required: true, beneficiary: '逛逛運動有限公司', payer: '逛逛運動有限公司' },
            initialStatus: 'PAUSED',
            schedule: { startTime: '2027-01-03 00:00', endTime: '' },
            audienceConfig: { countries: ['TW'], ageMin: 22, ageMax: 48, gender: 'female', placements: 'advantage_plus' }
          },
          deliveryPreset: {
            currency: 'TWD',
            usdToTwdRate: 32,
            dailyBudget: 1600,
            usdEquivalent: { dailyBudget: 50, targetCpa: 10.94, stopLossSpend: 46.88 }
          }
        }]
      }
    }, null, 2);

    var ackSample = JSON.stringify({
      botId: 'meta_bot_prod',
      metaCampaignId: '120210000001000',
      metaAdsetId: '120210000001100',
      metaAdId: '120210000001234'
    }, null, 2);

    var metricsSample = JSON.stringify({
      records: [{
        materialId: sampleId,
        creativeCode: sampleCode,
        metricDate: new Date().toISOString().slice(0, 10),
        currency: 'USD',
        spend: 38.5,
        impressions: 16500,
        clicks: 380,
        addToCartCount: 29,
        ordersCount: 4,
        purchaseValue: 120.6,
        metaAdId: '120210000001234',
        metaAdsetId: '120210000001100',
        metaCampaignId: '120210000001000'
      }]
    }, null, 2);

    var hmacNodeSample = [
      "const crypto = require('crypto');",
      '',
      "const BASE_URL = '" + base + "';",
      "const APP_KEY = '" + sampleAppKey + "';",
      "const APP_SECRET = 'YOUR_APP_SECRET';",
      '',
      'function signHeaders() {',
      '  const timestamp = String(Math.floor(Date.now() / 1000)); // 10 位秒级时间戳（±300s 有效）',
      "  const nonce = crypto.randomBytes(12).toString('hex');    // 6-128 位随机串（5 分钟内不可复用）",
      '  const signingText = `${APP_KEY}${timestamp}${nonce}`;    // 直接拼接，无分隔符',
      "  const sign = crypto.createHmac('sha256', APP_SECRET).update(signingText, 'utf8').digest('hex').toLowerCase();",
      '  return {',
      "    'X-App-Key': APP_KEY,",
      "    'X-Timestamp': timestamp,",
      "    'X-Nonce': nonce,",
      "    'X-Sign': sign,",
      "    'Content-Type': 'application/json'",
      '  };',
      '}',
      '',
      '// 1. 拉取可供 Bot 取用的素材',
      "const res = await fetch(`${BASE_URL}/api/external/ad-materials/ready`, { headers: signHeaders() });",
      'console.log(await res.json());'
    ].join('\n');

    var hmacPySample = [
      'import hashlib, hmac, time, uuid, requests',
      '',
      'BASE_URL = "' + base + '"',
      'APP_KEY = "' + sampleAppKey + '"',
      'APP_SECRET = "YOUR_APP_SECRET"',
      '',
      'def sign_headers():',
      '    ts = str(int(time.time()))',
      '    nonce = uuid.uuid4().hex',
      '    sign = hmac.new(APP_SECRET.encode(), f"{APP_KEY}{ts}{nonce}".encode(), hashlib.sha256).hexdigest().lower()',
      '    return {"X-App-Key": APP_KEY, "X-Timestamp": ts, "X-Nonce": nonce, "X-Sign": sign}',
      '',
      '# 拉取素材 / 回传 ack-fetch / 回传 metrics（按素材+日期覆盖更新）',
      'r = requests.get(f"{BASE_URL}/api/external/ad-materials/ready", headers=sign_headers(), timeout=15)',
      'print(r.json())'
    ].join('\n');

    var hmacCurlSample = [
      'APP_KEY="' + sampleAppKey + '"',
      'APP_SECRET="YOUR_APP_SECRET"',
      'TS=$(date +%s)',
      'NONCE=$(openssl rand -hex 12)',
      'SIGN=$(printf "%s%s%s" "$APP_KEY" "$TS" "$NONCE" | openssl dgst -sha256 -hmac "$APP_SECRET" | awk \'{print tolower($2)}\')',
      '',
      'curl -s "' + base + '/api/external/ad-materials/ready" \\',
      '  -H "X-App-Key: $APP_KEY" \\',
      '  -H "X-Timestamp: $TS" \\',
      '  -H "X-Nonce: $NONCE" \\',
      '  -H "X-Sign: $SIGN"'
    ].join('\n');

    return '<div class="stack">' +
      '<div class="card">' +
        '<div class="card-hd"><div><h3>HMAC-SHA256 签名规则说明（4 个对外接口通用）</h3><p class="pg-m">复用「系统管理 → API 配置 → 对外开放接口」中的 AppKey / AppSecret，不依赖后台登录态，支持防重放与时钟偏移校验。</p></div>' +
          '<span class="tag ' + (cfg.enabled ? 'tag-ok' : 'tag-warn') + '">' + (cfg.enabled ? ('已启用 · AppKey: ' + esc(cfg.appKey || '—')) : '请先在系统管理启用对外开放接口') + '</span>' +
        '</div>' +
        '<div class="card-bd">' +
          '<div class="adm-hmac-rules">' +
            '<div><b>1. 必填请求头：</b><code>X-App-Key</code>（应用标识）、<code>X-Timestamp</code>（10 位 Unix 秒级时间戳，误差 ±300 秒）、<code>X-Nonce</code>（6~128 位随机字符串，5 分钟内单次有效防重放）、<code>X-Sign</code>（64 位小写十六进制签名）。</div>' +
            '<div><b>2. 签名原文与算法：</b>将 <code>appKey + timestamp + nonce</code> 直接拼接（无分隔符、不参与 Body/Query 拼接），使用 <code>HMAC-SHA256(key = appSecret, message = signingText)</code> 输出小写 hex。</div>' +
            '<div><b>3. 常见鉴权错误码：</b><code>403 OPEN_API_DISABLED</code>（未启用）、<code>401 SIGN_MISSING</code>（缺头/Nonce 长度非法）、<code>401 APP_KEY_INVALID</code>、<code>401 TIMESTAMP_INVALID / TIMESTAMP_EXPIRED</code>、<code>401 SIGN_INVALID</code>、<code>401 NONCE_REPLAY</code>。</div>' +
          '</div>' +
          '<div class="form-grid-3" style="margin-top:10px">' +
            '<div><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px"><b style="font-size:12px">Node.js 调用示例</b><button type="button" class="btn btn-ghost btn-xs" data-act="adf-copy-code" data-target="adf_code_node">复制</button></div><pre class="adm-bot-json" id="adf_code_node">' + esc(hmacNodeSample) + '</pre></div>' +
            '<div><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px"><b style="font-size:12px">Python 调用示例</b><button type="button" class="btn btn-ghost btn-xs" data-act="adf-copy-code" data-target="adf_code_py">复制</button></div><pre class="adm-bot-json" id="adf_code_py">' + esc(hmacPySample) + '</pre></div>' +
            '<div><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px"><b style="font-size:12px">cURL / Shell 示例</b><button type="button" class="btn btn-ghost btn-xs" data-act="adf-copy-code" data-target="adf_code_curl">复制</button></div><pre class="adm-bot-json" id="adf_code_curl">' + esc(hmacCurlSample) + '</pre></div>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-hd"><div><h3>Bot 对接 4 个对外接口契约</h3><p class="pg-m">全部返回 <code>{ code: 0, errCode: 0, message: "OK", body: ... }</code> 标准外层结构。</p></div></div>' +
        '<div class="card-bd">' +
          '<div class="adm-api-grid">' +
            '<div class="adm-api-item">' +
              '<div class="adm-api-hd"><span class="tag tag-blue">GET</span><code>' + esc(base) + '/api/external/ad-materials/ready</code></div>' +
              '<p>拉取「可供 Bot 取用」素材清单。返回<b>可直投成图直链数组</b>（<code>readyAssets.imageUrls / directMediaUrls / videoUrl / coverUrl</code>）、<b>新增 Meta 投放字段</b>（<code>metaConfig</code>：账户、主页/IG、Pixel、转化事件、台湾声明、初始 PAUSED、排期、结构化受众）、<b>最终拼装落地页</b>（<code>finalLandingPageUrl</code>）及 USD↔TWD 预算换算。筛选参数：<code>channel</code>、<code>creativeType</code>、<code>productId</code>、<code>unfetchedOnly=1</code>。</p>' +
              '<details><summary style="cursor:pointer;font-size:12px;color:var(--blue);margin-top:4px">展开响应示例 JSON</summary><pre class="adm-bot-json">' + esc(readySample) + '</pre></details>' +
            '</div>' +
            '<div class="adm-api-item">' +
              '<div class="adm-api-hd"><span class="tag tag-blue">GET</span><code>' + esc(base) + '/api/external/ad-materials/{materialId|creativeCode}</code></div>' +
              '<p>按 <code>materialId</code>、<code>creativeId</code> 或 <code>creativeCode</code>（如 <code>' + esc(sampleCode) + '</code>）精准获取单条素材详情（结构与 <code>/ready</code> 单项完全一致，含成图直链数组、Meta 投放字段与最终落地页链接）。</p>' +
            '</div>' +
            '<div class="adm-api-item">' +
              '<div class="adm-api-hd"><span class="tag tag-ok">POST</span><code>' + esc(base) + '/api/external/ad-materials/{materialId|creativeCode}/ack-fetch</code></div>' +
              '<p>Bot 建完暂停草稿后回传 <code>metaCampaignId / metaAdsetId / metaAdId</code>。后台收到任一 Meta ID 后，素材状态<b>自动由「可供 Bot 取用」变为「已建草稿」</b>并记录关联广告编号。</p>' +
              '<pre class="adm-bot-json">' + esc(ackSample) + '</pre>' +
            '</div>' +
            '<div class="adm-api-item">' +
              '<div class="adm-api-hd"><span class="tag tag-ok">POST</span><code>' + esc(base) + '/api/external/ad-materials/metrics</code></div>' +
              '<p>按素材回传广告成效。新增 <b><code>addToCartCount</code>（加购数）</b>与 <b><code>currency</code>（币种：<code>USD</code> / <code>TWD</code>）</b>；严格按<b>「素材 + 日期 (metricDate)」覆盖更新（UPSERT，禁止重复累加）</b>；收到首笔消耗（<code>spend &gt; 0</code>）后，状态<b>自动变为「投放中」</b>。</p>' +
              '<pre class="adm-bot-json">' + esc(metricsSample) + '</pre>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +

      (writable
        ? '<details class="card adm-sandbox-details">' +
            '<summary class="card-hd" style="cursor:pointer"><div><h3>开发者联调工具（验证 ack-fetch → 已建草稿 & metrics → 投放中）</h3><p class="pg-m">展开后可模拟 Bot 取用回传 Meta ID 与按素材回传 USD + 加购测试数据。</p></div></summary>' +
            '<div class="card-bd">' +
              '<div class="form-grid-2">' +
                '<div class="f-row"><label>选择联调素材</label><select class="sel" id="adf_sim_mat">' +
                  (allList.length
                    ? allList.map(function (m) {
                        return '<option value="' + esc(m.id) + '">' + esc((m.creativeCode || m.id) + ' · ' + m.title + ' [' + (m.statusLabel || m.prepStatusLabel) + ']') + '</option>';
                      }).join('')
                    : '<option value="">暂无素材</option>') +
                '</select></div>' +
                '<div class="f-row"><label>联调动作</label><div style="display:flex;gap:8px;flex-wrap:wrap">' +
                  '<button type="button" class="btn btn-subtle btn-sm" data-act="adf-sim-fetch"' + (!readyList.length ? ' disabled title="需先将至少一条素材配齐成图并标记为可供 Bot 取用"' : '') + '>模拟 ack-fetch（带 Meta ID → 已建草稿）</button>' +
                  '<button type="button" class="btn btn-subtle btn-sm" data-act="adf-sim-metrics"' + (!allList.length ? ' disabled' : '') + '>模拟 USD + 加购回传（→ 投放中）</button>' +
                '</div></div>' +
              '</div>' +
            '</div>' +
          '</details>'
        : '') +
    '</div>';
  }

  function renderView() {
    if (!state.loaded && state.loading) {
      return '<div class="adm-page">' +
        renderFlowBannerHtml() +
        (ctx && ctx.renderTableSkeleton ? ctx.renderTableSkeleton(5) : '<div class="adm-empty-box">加载中…</div>') +
      '</div>';
    }
    var body = '';
    if (state.tab === 'presets') body = renderPresetsTab();
    else if (state.tab === 'metrics') body = renderMetricsTab();
    else if (state.tab === 'api') body = renderApiTab();
    else body = renderMaterialsTab();

    return '<div class="adm-page">' +
      renderFlowBannerHtml() +
      renderKpisHtml() +
      body +
    '</div>';
  }

  /* ==========================================================================
     各类弹窗（绑定成图 / 微调素材 / 编辑预设 / 考核评级 / 手工录入数据 / Bot JSON）
     ========================================================================== */
  function openBindAssetsModal(matId) {
    var m = findMaterial(matId);
    if (!m) return;
    var ras = m.readyAssetStatus || { requiredCount: 1, imageUrls: [], videoUrl: '', coverUrl: '' };
    var candidates = [];
    if (m.imageUrl) candidates.push({ label: 'AI 广告参考图', url: m.imageUrl });
    (m.sourceImages || []).forEach(function (si) {
      if (si && si.url && !candidates.some(function (x) { return x.url === si.url; })) {
        candidates.push({ label: si.label || '依据原图', url: si.url });
      }
    });
    if (m.productImageUrl && !candidates.some(function (x) { return x.url === m.productImageUrl; })) {
      candidates.push({ label: '商品主图', url: m.productImageUrl });
    }

    var bodyHtml = '';
    if (m.creativeType === 'short_video') {
      bodyHtml = '<div class="stack">' +
        '<p class="pg-m">视频素材需同时绑定「可直投视频文件直链」与「视频封面图直链」后，才可放行「确认可供 Bot 取用」。</p>' +
        '<div class="f-row"><label>视频文件直链 (videoUrl) *</label><input class="inp" id="adf_ra_video" value="' + esc(ras.videoUrl || '') + '" placeholder="https://.../video_9x16.mp4"></div>' +
        '<div class="f-row"><label>视频封面图直链 (coverUrl) *</label><input class="inp" id="adf_ra_cover" value="' + esc(ras.coverUrl || '') + '" placeholder="https://.../cover.jpg"></div>' +
        (candidates.length
          ? '<div class="f-row"><label>快捷选用封面图</label><div style="display:flex;gap:6px;flex-wrap:wrap">' +
              candidates.map(function (c) {
                return '<button type="button" class="ptcr-src-img-chip" data-act="adf-ra-pick-cover" data-url="' + esc(c.url) + '"><img src="' + esc(c.url) + '" alt=""><span>' + esc(c.label) + '</span></button>';
              }).join('') +
            '</div></div>'
          : '') +
      '</div>';
    } else {
      var need = ras.requiredCount || (m.creativeType === 'carousel' ? 4 : 1);
      var curImgs = Array.isArray(ras.imageUrls) ? ras.imageUrls : [];
      var slotInputs = [];
      for (var i = 0; i < need; i++) {
        var val = curImgs[i] || '';
        slotInputs.push(
          '<div class="adm-ra-edit-row">' +
            '<div class="adm-ra-edit-thumb">' + (val ? '<img src="' + esc(val) + '" alt="">' : '<span class="tnum">#' + (i + 1) + '</span>') + '</div>' +
            '<div class="f-row" style="flex:1;margin:0"><label>成图 #' + (i + 1) + ' 直链 URL *</label><input class="inp" data-adf-ra-img="' + i + '" value="' + esc(val) + '" placeholder="https://.../ad_ready_' + (i + 1) + '.jpg"></div>' +
          '</div>'
        );
      }
      bodyHtml = '<div class="stack">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">' +
          '<p class="pg-m" style="margin:0">当前类型「' + esc(m.creativeTypeLabel) + '（' + esc(m.specTag) + '）」需配齐 <b>' + need + ' 张</b>可直投成图，配齐后才可点击「确认可供 Bot 取用」。</p>' +
          (candidates.length
            ? '<button type="button" class="btn btn-subtle btn-xs" data-act="adf-ra-autofill" data-id="' + esc(m.id) + '">一键从参考图/依据原图填入</button>'
            : '') +
        '</div>' +
        '<div class="stack">' + slotInputs.join('') + '</div>' +
      '</div>';
    }

    ctx.openModal(
      '<div class="modal-hd"><h3>绑定可直投成图 · ' + esc(m.creativeCode || m.id) + '</h3><button type="button" class="btn btn-subtle btn-icon sm" data-act="close-modal">' + ico('x', 'sm') + '</button></div>' +
      '<div class="modal-bd">' + bodyHtml + '</div>' +
      '<div class="modal-ft">' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="close-modal">取消</button>' +
        '<button type="button" class="btn btn-primary btn-sm" data-act="adf-save-assets" data-id="' + esc(m.id) + '">' + ico('save', 'sm') + ' 保存成图绑定</button>' +
      '</div>',
      { wide: true }
    );
  }

  function openEditMaterialModal(matId) {
    var m = findMaterial(matId);
    if (!m) return;
    var fo = m.formatOptions || {};
    var isImageLike = m.creativeType === 'image_ad' || m.creativeType === 'carousel';
    var fmtFields = '';
    if (m.creativeType === 'carousel') {
      fmtFields = '<div class="form-grid-3">' +
        '<div class="f-row"><label>轮播张数</label><input class="inp tnum" type="number" min="2" max="10" id="adf_em_car_cnt" value="' + esc(fo.carouselCount || 4) + '"></div>' +
        '<div class="f-row"><label>画幅比例</label><select class="sel" id="adf_em_ratio"><option value="1:1"' + ((fo.aspectRatio || '1:1') === '1:1' ? ' selected' : '') + '>1:1</option><option value="4:5"' + (fo.aspectRatio === '4:5' ? ' selected' : '') + '>4:5</option></select></div>' +
        '<div class="f-row"><label>轮播顺序说明</label><input class="inp" id="adf_em_car_plan" value="' + esc(fo.slidePlan || '') + '"></div>' +
      '</div>';
    } else if (m.creativeType === 'short_video') {
      fmtFields = '<div class="form-grid-4">' +
        '<div class="f-row"><label>视频时长 (秒)</label><input class="inp tnum" type="number" min="5" max="90" id="adf_em_vid_dur" value="' + esc(fo.durationSec || 15) + '"></div>' +
        '<div class="f-row"><label>画幅比例</label><select class="sel" id="adf_em_ratio">' +
          ['9:16', '4:5', '1:1', '16:9'].map(function (r) { return '<option value="' + r + '"' + ((fo.aspectRatio || '9:16') === r ? ' selected' : '') + '>' + r + '</option>'; }).join('') +
        '</select></div>' +
        '<div class="f-row"><label>节奏风格</label><input class="inp" id="adf_em_vid_pacing" value="' + esc(fo.pacing || '') + '"></div>' +
        '<div class="f-row"><label>字幕 / 配音</label><input class="inp" id="adf_em_vid_audio" value="' + esc(fo.audioStyle || '') + '"></div>' +
      '</div>' +
      '<div class="f-row"><label>前三秒呈现设定（选填）</label><input class="inp" id="adf_em_hook" value="' + esc(fo.first3sHook || m.hook || '') + '"></div>';
    } else {
      fmtFields = '<div class="form-grid-2">' +
        '<div class="f-row"><label>单图画幅比例</label><select class="sel" id="adf_em_ratio">' +
          ['1:1', '4:5', '9:16', '1.91:1'].map(function (r) { return '<option value="' + r + '"' + ((fo.aspectRatio || '4:5') === r ? ' selected' : '') + '>' + r + '</option>'; }).join('') +
        '</select></div>' +
        '<div class="f-row"><label>单图风格说明</label><input class="inp" id="adf_em_style" value="' + esc(fo.styleNote || '') + '"></div>' +
      '</div>';
    }

    ctx.openModal(
      '<div class="modal-hd"><h3>微调素材 · ' + esc(m.creativeCode || m.id) + '</h3><button type="button" class="btn btn-subtle btn-icon sm" data-act="close-modal">' + ico('x', 'sm') + '</button></div>' +
      '<div class="modal-bd"><div class="stack">' +
        '<div class="form-grid-3">' +
          '<div class="f-row"><label>素材名称 *</label><input class="inp" id="adf_em_title" value="' + esc(m.title) + '"></div>' +
          '<div class="f-row"><label>渠道</label><select class="sel" id="adf_em_ch">' +
            Object.keys(CHANNEL_LABELS).map(function (k) {
              return '<option value="' + k + '"' + (m.channel === k ? ' selected' : '') + '>' + CHANNEL_LABELS[k] + '</option>';
            }).join('') +
          '</select></div>' +
          '<div class="f-row"><label>切入角度</label><input class="inp" id="adf_em_angle" value="' + esc(m.angle || '') + '"></div>' +
        '</div>' +
        fmtFields +
        '<div class="f-row"><label>' + (m.creativeType === 'short_video' ? '视频脚本 / 分镜' : '主文案 / 轮播文案') + '</label><textarea class="inp" id="adf_em_copy" rows="4">' + esc(m.primaryCopy || '') + '</textarea></div>' +
        '<div class="form-grid-2">' +
          '<div class="f-row"><label>短标题</label><input class="inp" id="adf_em_headline" value="' + esc(m.headline || '') + '"></div>' +
          '<div class="f-row"><label>行动按钮 (CTA)</label><input class="inp" id="adf_em_cta" value="' + esc(m.cta || '立即選購') + '"></div>' +
        '</div>' +
        '<div class="f-row"><label>视觉构图 / 拍摄设定</label><textarea class="inp" id="adf_em_vis" rows="2">' + esc(m.visualDirection || '') + '</textarea></div>' +
        '<div class="form-grid-2">' +
          '<div class="f-row"><label>基础落地页 URL</label><input class="inp" id="adf_em_lp" value="' + esc(m.landingPageUrl || '') + '"></div>' +
          '<div class="f-row"><label>参考配图 URL（选填）</label><input class="inp" id="adf_em_img" value="' + esc(m.imageUrl || '') + '"></div>' +
        '</div>' +
      '</div></div>' +
      '<div class="modal-ft">' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="close-modal">取消</button>' +
        '<button type="button" class="btn btn-primary btn-sm" data-act="adf-save-edit" data-id="' + esc(m.id) + '">' + ico('save', 'sm') + ' 保存微调</button>' +
      '</div>',
      { wide: true }
    );
  }

  function openPresetModal(matId) {
    var m = findMaterial(matId);
    if (!m) return;
    var pr = m.preset || {};
    var cfg = Object.assign({}, pr, {
      landingPageUrl: m.landingPageUrl,
      utmConfig: m.utmConfig || state.settings.defaultUtmConfig
    });
    ctx.openModal(
      '<div class="modal-hd"><h3>编辑 Meta 投放预设 · ' + esc(m.creativeCode || m.id) + '</h3><button type="button" class="btn btn-subtle btn-icon sm" data-act="close-modal">' + ico('x', 'sm') + '</button></div>' +
      '<div class="modal-bd"><div class="stack">' +
        '<p class="pg-m">已默认继承全局模板，此处可针对单条素材覆盖 Meta 账户/Pixel/受众、UTM/归因落地页、USD↔TWD 预算与考核止损口径。</p>' +
        renderPresetFormFields('adf_pr', cfg, true, { productId: m.productId, creativeCode: m.creativeCode, materialId: m.id, channel: m.channel }) +
      '</div></div>' +
      '<div class="modal-ft">' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="close-modal">取消</button>' +
        '<button type="button" class="btn btn-primary btn-sm" data-act="adf-save-preset" data-id="' + esc(m.id) + '">' + ico('save', 'sm') + ' 保存预设</button>' +
      '</div>',
      { wide: true }
    );
  }

  function openPerfRatingModal(matId) {
    var m = findMaterial(matId);
    if (!m) return;
    var pr = m.preset || {};
    var cur = pr.budgetCurrency || 'TWD';
    ctx.openModal(
      '<div class="modal-hd"><h3>素材考核规则与回传评级 · ' + esc(m.creativeCode || m.id) + '</h3><button type="button" class="btn btn-subtle btn-icon sm" data-act="close-modal">' + ico('x', 'sm') + '</button></div>' +
      '<div class="modal-bd"><div class="stack">' +
        '<p class="pg-m">考核与止损按统一币种换算口径（1 USD = ' + (pr.usdToTwdRate || 32) + ' TWD）对照 ROAS、CPA、CTR、加购率与止损线。</p>' +
        '<div class="f-row"><label>投放回传评级</label><select class="sel" id="adf_pf_tier">' +
          '<option value=""' + (!m.perfTier ? ' selected' : '') + '>未评级</option>' +
          '<option value="preferred"' + (m.perfTier === 'preferred' ? ' selected' : '') + '>优选备投</option>' +
          '<option value="hero"' + (m.perfTier === 'hero' ? ' selected' : '') + '>主推优选</option>' +
        '</select></div>' +
        '<div class="form-grid-4">' +
          '<div class="f-row"><label>目标 CPA (' + esc(cur) + ')</label><input class="inp tnum" type="number" step="0.01" min="1" id="adf_pf_cpa" value="' + esc(pr.targetCpa != null ? pr.targetCpa : '') + '"></div>' +
          '<div class="f-row"><label>目标 ROAS</label><input class="inp tnum" type="number" step="0.1" min="0.1" id="adf_pf_roas" value="' + esc(pr.targetRoas != null ? pr.targetRoas : '') + '"></div>' +
          '<div class="f-row"><label>目标 CTR (%)</label><input class="inp tnum" type="number" step="0.1" min="0.1" id="adf_pf_ctr" value="' + esc(pr.targetCtr != null ? pr.targetCtr : '') + '"></div>' +
          '<div class="f-row"><label>目标加购率 (%)</label><input class="inp tnum" type="number" step="0.1" min="0.1" id="adf_pf_atc" value="' + esc(pr.targetAtcRate != null ? pr.targetAtcRate : '') + '"></div>' +
        '</div>' +
        '<div class="form-grid-2">' +
          '<div class="f-row"><label>止损花费线 (' + esc(cur) + ')</label><input class="inp tnum" type="number" step="0.01" min="1" id="adf_pf_stop" value="' + esc(pr.stopLossSpend != null ? pr.stopLossSpend : '') + '"></div>' +
          '<div class="f-row"><label>放量规则</label><input class="inp" id="adf_pf_scale" value="' + esc(pr.scaleRule || '') + '"></div>' +
        '</div>' +
      '</div></div>' +
      '<div class="modal-ft">' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="close-modal">取消</button>' +
        '<button type="button" class="btn btn-primary btn-sm" data-act="adf-save-perf" data-id="' + esc(m.id) + '">' + ico('save', 'sm') + ' 保存考核与评级</button>' +
      '</div>'
    );
  }

  function openManualMetricModal(matId) {
    var m = findMaterial(matId);
    if (!m) return;
    var today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
    ctx.openModal(
      '<div class="modal-hd"><h3>录入单条素材回传数据 · ' + esc(m.creativeCode || m.id) + '</h3><button type="button" class="btn btn-subtle btn-icon sm" data-act="close-modal">' + ico('x', 'sm') + '</button></div>' +
      '<div class="modal-bd"><div class="stack">' +
        '<p class="pg-m">按「素材 + 日期」<b>覆盖更新</b>（同一日期重复录入将覆盖原值，绝不累加）；首次回传消耗（spend &gt; 0）后自动变为「投放中」。</p>' +
        '<div class="form-grid-4">' +
          '<div class="f-row"><label>数据日期</label><input class="inp tnum" type="date" id="adf_mm_date" value="' + esc(today) + '"></div>' +
          '<div class="f-row"><label>回传币种</label><select class="sel" id="adf_mm_cur"><option value="USD" selected>USD (Meta 美元)</option><option value="TWD">TWD (新台币)</option></select></div>' +
          '<div class="f-row"><label>花费</label><input class="inp tnum" type="number" step="0.01" min="0" id="adf_mm_spend" value="0"></div>' +
          '<div class="f-row"><label>购买金额</label><input class="inp tnum" type="number" step="0.01" min="0" id="adf_mm_rev" value="0"></div>' +
        '</div>' +
        '<div class="form-grid-4">' +
          '<div class="f-row"><label>曝光次数</label><input class="inp tnum" type="number" min="0" id="adf_mm_imp" value="0"></div>' +
          '<div class="f-row"><label>点击次数</label><input class="inp tnum" type="number" min="0" id="adf_mm_clk" value="0"></div>' +
          '<div class="f-row"><label>加购数 (addToCartCount)</label><input class="inp tnum" type="number" min="0" id="adf_mm_atc" value="0"></div>' +
          '<div class="f-row"><label>下单数</label><input class="inp tnum" type="number" min="0" id="adf_mm_ord" value="0"></div>' +
        '</div>' +
        '<div class="form-grid-3">' +
          '<div class="f-row"><label>Meta Ad ID</label><input class="inp" id="adf_mm_adid" value="' + esc(m.metaAdId || m.externalAdRef || '') + '"></div>' +
          '<div class="f-row"><label>Meta AdSet ID</label><input class="inp" id="adf_mm_adset" value="' + esc(m.metaAdsetId || '') + '"></div>' +
          '<div class="f-row"><label>Meta Campaign ID</label><input class="inp" id="adf_mm_cid" value="' + esc(m.metaCampaignId || '') + '"></div>' +
        '</div>' +
      '</div></div>' +
      '<div class="modal-ft">' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="close-modal">取消</button>' +
        '<button type="button" class="btn btn-primary btn-sm" data-act="adf-save-manual-metric" data-id="' + esc(m.id) + '">' + ico('save', 'sm') + ' 覆盖保存该日数据</button>' +
      '</div>',
      { wide: true }
    );
  }

  function openBotJsonModal(matId) {
    var m = findMaterial(matId);
    if (!m) return;
    var jsonStr = JSON.stringify(buildLocalBotJson(m), null, 2);
    var st = m.status || m.prepStatus;
    ctx.openModal(
      '<div class="modal-hd"><h3>Bot 取用数据结构预览 · ' + esc(m.creativeCode || m.id) + '</h3><button type="button" class="btn btn-subtle btn-icon sm" data-act="close-modal">' + ico('x', 'sm') + '</button></div>' +
      '<div class="modal-bd"><div class="stack">' +
        '<p class="pg-m">' +
          (st !== 'pending_review'
            ? '当前状态「' + esc(m.statusLabel || m.prepStatusLabel) + '」，包含成图直链数组、Meta 必填字段、最终 UTM/归因落地页及 USD↔TWD 预算换算。'
            : '当前状态「待整理微调」，需配齐成图并人工点击「确认可供 Bot 取用」后才会出现在 <code>/ready</code> 清单中。') +
        '</p>' +
        '<pre class="adm-bot-json" id="adf_bot_json_pre">' + esc(jsonStr) + '</pre>' +
      '</div></div>' +
      '<div class="modal-ft">' +
        '<button type="button" class="btn btn-subtle btn-sm" data-act="adf-copy-bot-json">' + ico('copy', 'sm') + ' 复制 JSON</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="close-modal">关闭</button>' +
      '</div>',
      { wide: true }
    );
  }

  /* ==========================================================================
     事件交互与实时联动（UTM 最终链接预览 / USD↔TWD 双向换算）
     ========================================================================== */
  function readVal(id) {
    var el = document.getElementById(id);
    return el ? el.value : '';
  }

  function refreshLivePresetHelpers(prefix) {
    var lpEl = document.getElementById(prefix + '_final_lp_preview');
    if (lpEl) {
      var u = {
        utmSource: readVal(prefix + '_utm_src').trim(),
        utmMedium: readVal(prefix + '_utm_med').trim(),
        utmCampaign: readVal(prefix + '_utm_camp').trim(),
        utmContent: readVal(prefix + '_utm_cnt').trim(),
        utmTerm: '',
        siteAttribution: readVal(prefix + '_utm_attr').trim()
      };
      lpEl.textContent = buildPreviewFinalUrl(readVal(prefix + '_lp').trim(), u);
    }
    var cur = readVal(prefix + '_cur') || 'TWD';
    var rate = Number(readVal(prefix + '_rate')) || 32;
    var dst = cur === 'USD' ? 'TWD' : 'USD';
    var pairs = [
      ['_daily', '_fx_daily'],
      ['_cpa', '_fx_cpa'],
      ['_stop', '_fx_stop']
    ];
    pairs.forEach(function (pair) {
      var hint = document.getElementById(prefix + pair[1]);
      if (!hint) return;
      var v = readVal(prefix + pair[0]);
      var conv = convertAmt(v, cur, dst, rate);
      hint.textContent = conv != null ? ('≈ ' + (dst === 'TWD' ? ('NT$' + fmtMoney(conv)) : fmtUsd(conv))) : '';
    });
  }

  function handleClick(act, el) {
    if (!act || act.indexOf('adf-') !== 0) return false;
    var id = el.getAttribute('data-id') || '';
    var v = el.getAttribute('data-v') || '';
    var pid = el.getAttribute('data-pid') || '';

    switch (act) {
      case 'adf-tab':
        state.tab = v || 'materials';
        ctx.render();
        return true;
      case 'adf-refresh':
        fetchBootstrap({ silentRender: false });
        return true;
      case 'adf-goto-pt':
        if (ctx && ctx.jumpToProductTest) ctx.jumpToProductTest();
        return true;
      case 'adf-filter-prep':
        state.filter.prepStatus = v || 'all';
        ctx.render();
        return true;
      case 'adf-clear-pid':
        state.filter.productId = 0;
        ctx.render();
        return true;
      case 'adf-reset-filter':
        state.filter = { prepStatus: 'all', channel: 'all', creativeType: 'all', productId: 0, kw: '' };
        ctx.render();
        return true;
      case 'adf-metrics-view':
        state.metricsView = v === 'product' ? 'product' : 'material';
        ctx.render();
        return true;
      case 'adf-metrics-by-pid':
        state.metricsView = 'material';
        state.metricsFilterPid = Number(pid) || 0;
        ctx.render();
        return true;
      case 'adf-metrics-clear-pid':
        state.metricsFilterPid = 0;
        ctx.render();
        return true;
      case 'adf-jump-metric':
        state.tab = 'metrics';
        state.metricsView = 'material';
        state.metricsFilterPid = 0;
        ctx.render();
        return true;
      case 'adf-open-assets':
        openBindAssetsModal(id);
        return true;
      case 'adf-ra-pick-cover': {
        var uCov = el.getAttribute('data-url') || '';
        var covEl = document.getElementById('adf_ra_cover');
        if (covEl && uCov) covEl.value = uCov;
        return true;
      }
      case 'adf-ra-autofill': {
        var mAf = findMaterial(id);
        if (!mAf) return true;
        var pool = [];
        if (mAf.imageUrl) pool.push(mAf.imageUrl);
        (mAf.sourceImages || []).forEach(function (si) {
          if (si && si.url && pool.indexOf(si.url) < 0) pool.push(si.url);
        });
        if (mAf.productImageUrl && pool.indexOf(mAf.productImageUrl) < 0) pool.push(mAf.productImageUrl);
        var inps = document.querySelectorAll('[data-adf-ra-img]');
        for (var i = 0; i < inps.length; i++) {
          if (pool[i]) inps[i].value = pool[i];
          else if (pool.length) inps[i].value = pool[i % pool.length];
        }
        ctx.toast('已填入参考图/依据原图，请核对后点击「保存成图绑定」');
        return true;
      }
      case 'adf-save-assets': {
        var mSa = findMaterial(id);
        if (!mSa) return true;
        var payloadRa = { imageUrls: [], videoUrl: '', coverUrl: '' };
        if (mSa.creativeType === 'short_video') {
          payloadRa.videoUrl = readVal('adf_ra_video').trim();
          payloadRa.coverUrl = readVal('adf_ra_cover').trim();
        } else {
          var imgEls = document.querySelectorAll('[data-adf-ra-img]');
          for (var j = 0; j < imgEls.length; j++) {
            var uVal = imgEls[j].value.trim();
            if (uVal) payloadRa.imageUrls.push(uVal);
          }
        }
        ctx.api.updateAdMaterial(id, { readyAssets: payloadRa }).then(function (res) {
          applyBootstrap(res);
          ctx.closeModal();
          ctx.render();
          ctx.toast('已保存可直投成图绑定');
        }).catch(function (err) { ctx.toast('保存失败：' + ((err && err.message) || '')); });
        return true;
      }
      case 'adf-open-edit':
        openEditMaterialModal(id);
        return true;
      case 'adf-save-edit': {
        var m = findMaterial(id);
        if (!m) return true;
        var title = readVal('adf_em_title').trim();
        if (!title) { ctx.toast('素材名称不能为空', 'warn'); return true; }
        var fo = Object.assign({}, m.formatOptions || {});
        if (document.getElementById('adf_em_ratio')) fo.aspectRatio = readVal('adf_em_ratio').trim();
        if (document.getElementById('adf_em_car_cnt')) fo.carouselCount = Number(readVal('adf_em_car_cnt')) || 4;
        if (document.getElementById('adf_em_car_plan')) fo.slidePlan = readVal('adf_em_car_plan').trim();
        if (document.getElementById('adf_em_vid_dur')) fo.durationSec = Number(readVal('adf_em_vid_dur')) || 15;
        if (document.getElementById('adf_em_vid_pacing')) fo.pacing = readVal('adf_em_vid_pacing').trim();
        if (document.getElementById('adf_em_vid_audio')) fo.audioStyle = readVal('adf_em_vid_audio').trim();
        if (document.getElementById('adf_em_style')) fo.styleNote = readVal('adf_em_style').trim();
        var hookVal = document.getElementById('adf_em_hook') ? readVal('adf_em_hook').trim() : '';
        if (m.creativeType === 'short_video') fo.first3sHook = hookVal;

        ctx.api.updateAdMaterial(id, {
          title: title,
          channel: readVal('adf_em_ch') || m.channel,
          angle: readVal('adf_em_angle').trim(),
          hook: m.creativeType === 'short_video' ? hookVal : '',
          primaryCopy: readVal('adf_em_copy').trim(),
          headline: readVal('adf_em_headline').trim(),
          cta: readVal('adf_em_cta').trim() || '立即選購',
          visualDirection: readVal('adf_em_vis').trim(),
          landingPageUrl: readVal('adf_em_lp').trim(),
          imageUrl: readVal('adf_em_img').trim(),
          formatOptions: fo
        }).then(function (res) {
          applyBootstrap(res);
          ctx.closeModal();
          ctx.render();
          ctx.toast('已保存素材微调');
        }).catch(function (err) { ctx.toast('保存失败：' + ((err && err.message) || '')); });
        return true;
      }
      case 'adf-open-preset':
        openPresetModal(id);
        return true;
      case 'adf-save-preset': {
        var prData = readPresetFormFields('adf_pr');
        ctx.api.updateAdMaterial(id, prData).then(function (res) {
          applyBootstrap(res);
          ctx.closeModal();
          ctx.render();
          ctx.toast('已保存 Meta 投放预设（含 UTM 落地页与 USD↔TWD 换算）');
        }).catch(function (err) { ctx.toast('保存失败：' + ((err && err.message) || '')); });
        return true;
      }
      case 'adf-set-status':
      case 'adf-toggle-ready': {
        if (!id || state.busyId) return true;
        var nextStatus = act === 'adf-toggle-ready' ? (v === '1' ? 'bot_ready' : 'pending_review') : v;
        state.busyId = id;
        ctx.render();
        var reqFn = ctx.api.setAdMaterialStatus
          ? ctx.api.setAdMaterialStatus(id, { status: nextStatus })
          : ctx.api.setAdMaterialBotReady(id, { status: nextStatus, ready: nextStatus === 'bot_ready' });
        reqFn.then(function (res) {
          state.busyId = '';
          applyBootstrap(res);
          ctx.render();
          ctx.toast(res.notice || '状态已更新');
        }).catch(function (err) {
          state.busyId = '';
          ctx.render();
          ctx.toast('状态更新失败：' + ((err && err.message) || ''), 'warn');
        });
        return true;
      }
      case 'adf-view-bot-json':
        openBotJsonModal(id);
        return true;
      case 'adf-copy-bot-json': {
        var pre = document.getElementById('adf_bot_json_pre');
        if (pre && ctx.copyText) ctx.copyText(pre.textContent || '', 'Bot 素材 JSON');
        return true;
      }
      case 'adf-copy-code': {
        var tid = el.getAttribute('data-target') || '';
        var codeEl = tid ? document.getElementById(tid) : null;
        if (codeEl && ctx.copyText) ctx.copyText(codeEl.textContent || '', 'HMAC-SHA256 调用示例');
        return true;
      }
      case 'adf-copy-mat': {
        var mCopy = findMaterial(id);
        if (mCopy && ctx.copyText) {
          var txt = [
            mCopy.creativeCode ? ('【编号】' + mCopy.creativeCode) : '',
            mCopy.primaryCopy ? ('【正文 / 脚本】\n' + mCopy.primaryCopy) : '',
            mCopy.headline ? ('【短标题】' + mCopy.headline) : '',
            mCopy.cta ? ('【CTA】' + mCopy.cta) : '',
            mCopy.finalLandingPageUrl ? ('【最终落地页】' + mCopy.finalLandingPageUrl) : ''
          ].filter(Boolean).join('\n\n');
          ctx.copyText(txt, (mCopy.creativeCode || '') + ' 素材文案');
        }
        return true;
      }
      case 'adf-del-mat': {
        var mDel = findMaterial(id);
        if (!mDel) return true;
        ctx.openConfirm({
          title: '确认从广告流转移除此条素材？',
          desc: '将移除「' + (mDel.creativeCode || mDel.id) + ' ' + (mDel.title || '') + '」的流转记录，不会删除商品测试原素材。',
          danger: true,
          confirmText: '确认移除',
          onConfirm: function () {
            ctx.api.removeAdMaterial(id).then(function (res) {
              applyBootstrap(res);
              ctx.render();
              ctx.toast(res.notice || '已移除流转素材');
            }).catch(function (err) { ctx.toast('移除失败：' + ((err && err.message) || '')); });
          }
        });
        return true;
      }
      case 'adf-save-settings': {
        var setFields = readPresetFormFields('adf_set');
        ctx.api.saveAdAutomationSettings({
          landingPageTemplate: setFields.landingPageUrl,
          defaultUtmConfig: setFields.utmConfig,
          defaultBudgetCurrency: setFields.budgetCurrency,
          usdToTwdRate: setFields.usdToTwdRate,
          defaultDailyBudget: setFields.dailyBudget,
          defaultTotalBudget: setFields.totalBudget,
          defaultTestDays: setFields.testDays,
          defaultBidStrategy: setFields.bidStrategy,
          defaultBidAmount: setFields.bidAmount,
          defaultTargetAudience: setFields.targetAudience,
          defaultAudienceConfig: setFields.audienceConfig,
          defaultMetaAdAccountId: setFields.metaAdAccountId,
          defaultMetaPageId: setFields.metaPageId,
          defaultMetaIgActorId: setFields.metaIgActorId,
          defaultMetaPixelId: setFields.metaPixelId,
          defaultMetaOptimizationGoal: setFields.metaOptimizationGoal,
          defaultMetaConversionEvent: setFields.metaConversionEvent,
          defaultTwAdDisclaimer: setFields.twAdDisclaimer,
          defaultMetaInitialStatus: setFields.metaInitialStatus,
          defaultScheduleStartTime: setFields.scheduleStartTime,
          defaultScheduleEndTime: setFields.scheduleEndTime,
          defaultTargetCpa: setFields.targetCpa,
          defaultTargetRoas: setFields.targetRoas,
          defaultTargetCtr: setFields.targetCtr,
          defaultTargetAtcRate: setFields.targetAtcRate,
          defaultStopLossSpend: setFields.stopLossSpend,
          defaultScaleRule: setFields.scaleRule,
          defaultPresetNote: setFields.presetNote
        }).then(function (res) {
          applyBootstrap(res);
          ctx.render();
          ctx.toast('已保存默认 Meta 投放模板（新素材送入将自动带入）');
        }).catch(function (err) { ctx.toast('保存失败：' + ((err && err.message) || '')); });
        return true;
      }
      case 'adf-batch-apply-default': {
        var selIds = Object.keys(state.presetSelected).filter(function (k) { return state.presetSelected[k]; });
        if (!selIds.length) { ctx.toast('请先勾选需要应用预设的素材', 'warn'); return true; }
        ctx.api.batchApplyAdMaterialPreset({
          materialIds: selIds,
          useGlobalDefaults: true
        }).then(function (res) {
          applyBootstrap(res);
          state.presetSelected = {};
          ctx.render();
          ctx.toast(res.notice || '已批量应用默认投放预设');
        }).catch(function (err) { ctx.toast('应用失败：' + ((err && err.message) || '')); });
        return true;
      }
      case 'adf-preset-clear-sel':
        state.presetSelected = {};
        ctx.render();
        return true;
      case 'adf-open-perf':
        openPerfRatingModal(id);
        return true;
      case 'adf-save-perf': {
        ctx.api.updateAdMaterial(id, {
          perfTier: readVal('adf_pf_tier'),
          targetCpa: readVal('adf_pf_cpa'),
          targetRoas: readVal('adf_pf_roas'),
          targetCtr: readVal('adf_pf_ctr'),
          targetAtcRate: readVal('adf_pf_atc'),
          stopLossSpend: readVal('adf_pf_stop'),
          scaleRule: readVal('adf_pf_scale').trim()
        }).then(function (res) {
          applyBootstrap(res);
          ctx.closeModal();
          ctx.render();
          ctx.toast('已更新考核规则与回传评级');
        }).catch(function (err) { ctx.toast('保存失败：' + ((err && err.message) || '')); });
        return true;
      }
      case 'adf-open-manual-metric':
        openManualMetricModal(id);
        return true;
      case 'adf-save-manual-metric': {
        ctx.api.pushAdMaterialMetrics({
          records: [{
            materialId: id,
            metricDate: readVal('adf_mm_date'),
            currency: readVal('adf_mm_cur') || 'USD',
            spend: Number(readVal('adf_mm_spend')) || 0,
            impressions: Number(readVal('adf_mm_imp')) || 0,
            clicks: Number(readVal('adf_mm_clk')) || 0,
            addToCartCount: Number(readVal('adf_mm_atc')) || 0,
            ordersCount: Number(readVal('adf_mm_ord')) || 0,
            purchaseValue: Number(readVal('adf_mm_rev')) || 0,
            metaAdId: readVal('adf_mm_adid').trim(),
            metaAdsetId: readVal('adf_mm_adset').trim(),
            metaCampaignId: readVal('adf_mm_cid').trim()
          }]
        }).then(function (res) {
          applyBootstrap(res);
          ctx.closeModal();
          ctx.render();
          ctx.toast('已按「素材 + 日期」覆盖保存回传数据');
        }).catch(function (err) { ctx.toast('录入失败：' + ((err && err.message) || '')); });
        return true;
      }
      case 'adf-sim-fetch': {
        var matIdFetch = readVal('adf_sim_mat');
        ctx.api.simulateAdBot({ action: 'bot_fetch', materialId: matIdFetch }).then(function (res) {
          applyBootstrap(res);
          ctx.render();
          ctx.toast('联调成功：已回传 Meta ID，素材状态自动变为「已建草稿」');
        }).catch(function (err) { ctx.toast('联调失败：' + ((err && err.message) || '')); });
        return true;
      }
      case 'adf-sim-metrics': {
        var matIdMet = readVal('adf_sim_mat');
        ctx.api.simulateAdBot({ action: 'push_material_metrics', materialId: matIdMet, currency: 'USD' }).then(function (res) {
          applyBootstrap(res);
          state.tab = 'metrics';
          state.metricsView = 'material';
          ctx.render();
          ctx.toast('联调成功：已回传 USD + 加购数据，素材状态自动变为「投放中」');
        }).catch(function (err) { ctx.toast('联调失败：' + ((err && err.message) || '')); });
        return true;
      }
      default:
        return false;
    }
  }

  function handleChange(t) {
    if (!t) return false;
    if (t.id === 'adf_ch_filter') {
      state.filter.channel = t.value || 'all';
      ctx.render();
      return true;
    }
    if (t.id === 'adf_type_filter') {
      state.filter.creativeType = t.value || 'all';
      ctx.render();
      return true;
    }
    if (t.id === 'adf_preset_chk_all') {
      if (t.checked) (state.materials || []).forEach(function (m) { state.presetSelected[m.id] = true; });
      else state.presetSelected = {};
      ctx.render();
      return true;
    }
    if (t.hasAttribute('data-adf-preset-chk')) {
      var mid = t.getAttribute('data-adf-preset-chk');
      if (t.checked) state.presetSelected[mid] = true;
      else delete state.presetSelected[mid];
      ctx.render();
      return true;
    }
    if (t.id && t.id.indexOf('adf_set_') === 0) {
      refreshLivePresetHelpers('adf_set');
      return true;
    }
    if (t.id && t.id.indexOf('adf_pr_') === 0) {
      refreshLivePresetHelpers('adf_pr');
      return true;
    }
    return false;
  }

  function handleInput(t) {
    if (!t) return false;
    var prefix = '';
    if (t.id && t.id.indexOf('adf_set_') === 0) prefix = 'adf_set';
    else if (t.id && t.id.indexOf('adf_pr_') === 0) prefix = 'adf_pr';
    if (prefix) {
      if (t.id === prefix + '_daily' || t.id === prefix + '_days') {
        var dEl = document.getElementById(prefix + '_daily');
        var daysEl = document.getElementById(prefix + '_days');
        var totEl = document.getElementById(prefix + '_total');
        if (dEl && daysEl && totEl && dEl.value.trim() && daysEl.value.trim()) {
          var d = Number(dEl.value);
          var days = Number(daysEl.value);
          if (isFinite(d) && d > 0 && isFinite(days) && days > 0) {
            totEl.value = String(Math.round(d * days * 100) / 100);
          }
        }
      }
      refreshLivePresetHelpers(prefix);
      return true;
    }
    return false;
  }

  function handleSearchInput(t) {
    if (!t) return false;
    if (t.id === 'adf_kw') {
      state.filter.kw = t.value;
      ctx.render();
      var inp = document.getElementById('adf_kw');
      if (inp) {
        inp.focus();
        try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) {}
      }
      return true;
    }
    return false;
  }

  function handleClearSearch(targetId) {
    if (targetId === 'adf_kw') {
      state.filter.kw = '';
      ctx.render();
      var inp = document.getElementById('adf_kw');
      if (inp) inp.focus();
      return true;
    }
    return false;
  }

  window.GG_AD_AUTOMATION = {
    init: init,
    setInitialSummary: setInitialSummary,
    getBadgeCount: getBadgeCount,
    getOpenAlertCount: getOpenAlertCount,
    fetchBootstrap: fetchBootstrap,
    focusProductInAdFlow: focusProductInAdFlow,
    extractFromProductTest: extractFromProductTest,
    renderTopLeft: renderTopLeft,
    renderTopRight: renderTopRight,
    renderView: renderView,
    handleClick: handleClick,
    handleChange: handleChange,
    handleInput: handleInput,
    handleSearchInput: handleSearchInput,
    handleClearSearch: handleClearSearch
  };
})();
