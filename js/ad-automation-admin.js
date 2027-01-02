/* ============================================================================
   逛逛运动 / 逛逛海淘 · 广告自动化流转模块（素材整理 · 投放预设 · Bot 对接 · 按素材回传）
   ----------------------------------------------------------------------------
   职责边界：
   - 只接收商品测试中已由人确认「可用」并手动送入的素材；不再重做素材、不做成品包、不做预检/抽检/拍板。
   - 不在本后台开关广告投放，不维护投放中/已暂停状态；广告实际由外部 Bot 去 Facebook / Meta 处理。
   - 所有流转动作（送入、微调、应用预设、标记可供 Bot 取用、评级）均由人手动触发，无自动跃迁。
   ============================================================================ */
(function () {
  'use strict';

  var ctx = null;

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

  var state = {
    loaded: false,
    loading: false,
    tab: 'materials', // 'materials' | 'presets' | 'metrics' | 'api'
    summary: {
      materialCount: 0,
      pendingPrepCount: 0,
      botReadyCount: 0,
      botFetchedCount: 0,
      presetConfiguredCount: 0,
      metricsMaterialCount: 0,
      totalSpend: 0,
      totalRevenue: 0,
      totalOrders: 0,
      overallRoas: 0,
      openAlertCount: 0
    },
    settings: {
      landingPageTemplate: 'https://shop.guangguang.tw/product/{product_id}',
      defaultBudgetCurrency: 'TWD',
      defaultDailyBudget: null,
      defaultTotalBudget: null,
      defaultTestDays: null,
      defaultBidStrategy: '',
      defaultBidAmount: null,
      defaultTargetAudience: '',
      defaultTargetCpa: null,
      defaultTargetRoas: null,
      defaultTargetCtr: null,
      defaultStopLossSpend: null,
      defaultScaleRule: '',
      defaultPresetNote: ''
    },
    openApiConfig: null,
    publicBaseUrl: '',
    materials: [],
    productTotals: [],
    filter: {
      prepStatus: 'all', // 'all' | 'pending_review' | 'bot_ready'
      channel: 'all',
      creativeType: 'all',
      productId: 0,
      kw: ''
    },
    metricsView: 'material', // 'material' | 'product'
    metricsFilterPid: 0,
    presetSelected: {}, // { [materialId]: true }
    busyId: ''
  };

  function esc(s) {
    return ctx ? ctx.esc(s) : String(s == null ? '' : s);
  }
  function ico(n, sz) {
    return ctx ? ctx.ico(n, sz) : '';
  }
  function canWrite() {
    return !(ctx && ctx.isViewer && ctx.isViewer());
  }
  function fmtInt(n) {
    var v = Math.round(Number(n) || 0);
    return v.toLocaleString('en-US');
  }
  function fmtMoney(n) {
    var v = Number(n) || 0;
    return v.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  }
  function fmtShortTime(iso) {
    if (!iso) return '—';
    var s = String(iso).replace('T', ' ');
    return s.length >= 16 ? s.slice(5, 16) : s;
  }

  function init(c) {
    ctx = c;
  }

  function setInitialSummary(s) {
    if (s && typeof s === 'object') {
      state.summary = Object.assign({}, state.summary, s);
    }
  }

  function getBadgeCount() {
    return Number(state.summary && state.summary.materialCount) || 0;
  }

  function getOpenAlertCount() {
    return 0;
  }

  function applyBootstrap(res) {
    if (!res) return;
    if (res.summary) state.summary = Object.assign({}, state.summary, res.summary);
    if (res.settings) state.settings = Object.assign({}, state.settings, res.settings);
    if (res.openApiConfig !== undefined) state.openApiConfig = res.openApiConfig;
    if (res.publicBaseUrl) state.publicBaseUrl = res.publicBaseUrl;
    if (Array.isArray(res.materials)) state.materials = res.materials;
    if (Array.isArray(res.productTotals)) state.productTotals = res.productTotals;
    state.loaded = true;
    // 清理已不存在的勾选 ID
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

  /**
   * 供「商品测试」模块手动点击「送入广告流转」时调用。
   * 严格只接收已确认「可用」的素材，入池后状态为「待整理微调」（绝不自动标为可供 Bot 取用）。
   */
  function extractFromProductTest(payload, jumpToFlow) {
    if (!ctx || !ctx.hasApi()) {
      ctx && ctx.toast('当前为离线演示模式，需连接服务端后送入广告自动化流转', 'warn');
      return Promise.resolve(null);
    }
    return ctx.api.extractAdCreativesFromTests(payload || {}).then(function (res) {
      applyBootstrap(res);
      if (res.notice) ctx.toast(res.notice);
      else ctx.toast('已将已确认素材送入广告自动化流转');
      if (jumpToFlow) {
        state.tab = 'materials';
        if (payload && Array.isArray(payload.productIds) && payload.productIds.length === 1) {
          state.filter.productId = Number(payload.productIds[0]) || 0;
        } else {
          state.filter.productId = 0;
        }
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
      if (f.prepStatus !== 'all' && m.prepStatus !== f.prepStatus) return false;
      if (f.channel !== 'all' && m.channel !== f.channel) return false;
      if (f.creativeType !== 'all' && m.creativeType !== f.creativeType) return false;
      if (f.productId > 0 && Number(m.productId) !== Number(f.productId)) return false;
      if (kw) {
        var hay = [
          m.creativeCode, m.id, '#' + m.productId, String(m.productId),
          m.productTitle, m.title, m.angle, m.hook, m.primaryCopy, m.headline, m.sourceSetCode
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
        mainImageUrl: abs(m.productImageUrl),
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
        referenceImageUrl: abs(m.imageUrl),
        sourceImages: (m.sourceImages || []).map(function (si) {
          return { index: si.index, label: si.label, tag: si.tag, url: abs(si.url) };
        }),
        formatOptions: m.formatOptions || {}
      },
      deliveryPreset: {
        dailyBudget: pr.dailyBudget,
        totalBudget: pr.totalBudget,
        testDays: pr.testDays,
        currency: pr.budgetCurrency || 'TWD',
        bidStrategy: pr.bidStrategy || '',
        bidStrategyLabel: pr.bidStrategyLabel || '',
        bidAmount: pr.bidAmount,
        targetAudience: pr.targetAudience || '',
        goals: {
          targetCpa: pr.targetCpa,
          targetRoas: pr.targetRoas,
          targetCtr: pr.targetCtr,
          stopLossSpend: pr.stopLossSpend,
          scaleRule: pr.scaleRule || ''
        },
        presetNote: pr.presetNote || ''
      },
      fetchMeta: {
        botFetchCount: m.botFetchCount || 0,
        lastFetchedAt: m.lastFetchedAt || '',
        lastFetchedBy: m.lastFetchedBy || '',
        externalAdRef: m.externalAdRef || ''
      }
    };
  }

  /* ==========================================================================
     顶部栏渲染
     ========================================================================== */
  function renderTopLeft() {
    var s = state.summary || {};
    return '<div class="adm-top-title">' +
      '<span>广告自动化流转</span>' +
      '<span class="adm-top-sub tnum">素材 ' + fmtInt(s.materialCount) + ' 条 · 可供 Bot 取用 ' + fmtInt(s.botReadyCount) + ' 条</span>' +
    '</div>';
  }

  function renderTopRight() {
    return '<div style="display:flex;gap:8px;align-items:center">' +
      '<button type="button" class="btn btn-subtle btn-sm" data-act="adf-goto-pt">' + ico('flask', 'sm') + ' 前往商品测试确认素材</button>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-act="adf-refresh"' + (state.loading ? ' disabled' : '') + '>' + ico('refresh', 'sm') + (state.loading ? ' 刷新中…' : ' 刷新') + '</button>' +
    '</div>';
  }

  /* ==========================================================================
     主视图与 4 个子页签
     ========================================================================== */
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
        '<span class="adm-step-pill is-ext">商品测试：选原图生成 → 确认可用 → 人手动送入</span>' +
        '<span class="adm-step-arrow">→</span>' +
        '<span class="adm-step-pill' + (state.tab === 'materials' ? ' is-on' : '') + '">1. 整理查看与微调</span>' +
        '<span class="adm-step-arrow">→</span>' +
        '<span class="adm-step-pill' + (state.tab === 'presets' ? ' is-on' : '') + '">2. 配置预算与周期预设</span>' +
        '<span class="adm-step-arrow">→</span>' +
        '<span class="adm-step-pill' + (state.tab === 'api' ? ' is-on' : '') + '">3. 人工标为可供 Bot 取用（Bot 去 Meta 处理）</span>' +
        '<span class="adm-step-arrow">→</span>' +
        '<span class="adm-step-pill' + (state.tab === 'metrics' ? ' is-on' : '') + '">4. 按素材回传数据复盘</span>' +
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
      '<div class="adm-kpi-card"><div class="adm-kpi-l">已接收确认素材</div><div class="adm-kpi-v tnum">' + fmtInt(s.materialCount) + '</div><div class="adm-kpi-s">仅来自商品测试手动送入</div></div>' +
      '<div class="adm-kpi-card"><div class="adm-kpi-l">待整理微调</div><div class="adm-kpi-v tnum" style="color:var(--warn)">' + fmtInt(s.pendingPrepCount) + '</div><div class="adm-kpi-s">整理完毕由人手动放行</div></div>' +
      '<div class="adm-kpi-card"><div class="adm-kpi-l">可供 Bot 取用</div><div class="adm-kpi-v tnum" style="color:var(--ok)">' + fmtInt(s.botReadyCount) + '</div><div class="adm-kpi-s">Bot 已取用 ' + fmtInt(s.botFetchedCount) + ' 条</div></div>' +
      '<div class="adm-kpi-card"><div class="adm-kpi-l">已配预算周期预设</div><div class="adm-kpi-v tnum">' + fmtInt(s.presetConfiguredCount) + '</div><div class="adm-kpi-s">随 Bot 取用一并带走</div></div>' +
      '<div class="adm-kpi-card"><div class="adm-kpi-l">按素材回传总花费</div><div class="adm-kpi-v tnum">NT$' + fmtMoney(s.totalSpend) + '</div><div class="adm-kpi-s">已回传 ' + fmtInt(s.metricsMaterialCount) + ' 条素材</div></div>' +
      '<div class="adm-kpi-card"><div class="adm-kpi-l">回传综合 ROAS</div><div class="adm-kpi-v tnum" style="color:' + (s.overallRoas >= 2 ? 'var(--ok)' : (s.overallRoas > 0 ? 'var(--fg)' : 'var(--muted)')) + '">' + (s.totalSpend > 0 ? s.overallRoas.toFixed(2) : '—') + '</div><div class="adm-kpi-s">成交 ' + fmtInt(s.totalOrders) + ' 单 · NT$' + fmtMoney(s.totalRevenue) + '</div></div>' +
    '</div>';
  }

  function renderPresetSummaryPills(pr) {
    if (!pr || !pr.hasPreset) {
      return '<span class="adm-preset-empty">未设定预算 / 周期预设（点击「预算与周期预设」配置，供 Bot 取用时一并带走）</span>';
    }
    var cur = pr.budgetCurrency || 'TWD';
    var parts = [];
    if (pr.dailyBudget != null) parts.push('<span class="adm-pr-chip tnum"><b>日预算</b> ' + esc(cur) + ' ' + fmtMoney(pr.dailyBudget) + '</span>');
    if (pr.totalBudget != null) parts.push('<span class="adm-pr-chip tnum"><b>总预算</b> ' + esc(cur) + ' ' + fmtMoney(pr.totalBudget) + '</span>');
    if (pr.testDays != null) parts.push('<span class="adm-pr-chip tnum"><b>周期</b> ' + pr.testDays + ' 天</span>');
    if (pr.bidStrategy) parts.push('<span class="adm-pr-chip"><b>出价</b> ' + esc(pr.bidStrategyLabel || pr.bidStrategy) + (pr.bidAmount != null ? (' ' + fmtMoney(pr.bidAmount)) : '') + '</span>');
    if (pr.targetAudience) parts.push('<span class="adm-pr-chip"><b>受众</b> ' + esc(pr.targetAudience) + '</span>');
    if (pr.targetRoas != null) parts.push('<span class="adm-pr-chip tnum"><b>目标 ROAS</b> ≥ ' + pr.targetRoas + '</span>');
    if (pr.targetCpa != null) parts.push('<span class="adm-pr-chip tnum"><b>目标 CPA</b> ≤ ' + fmtMoney(pr.targetCpa) + '</span>');
    if (pr.stopLossSpend != null) parts.push('<span class="adm-pr-chip tnum"><b>止损</b> ' + fmtMoney(pr.stopLossSpend) + '</span>');
    if (pr.presetNote) parts.push('<span class="adm-pr-chip"><b>备注</b> ' + esc(pr.presetNote) + '</span>');
    return parts.join('');
  }

  function renderMaterialsTab() {
    var writable = canWrite();
    var all = state.materials || [];
    var filtered = getFilteredMaterials();
    var f = state.filter;
    var pendingCnt = all.filter(function (m) { return m.prepStatus !== 'bot_ready'; }).length;
    var readyCnt = all.filter(function (m) { return m.prepStatus === 'bot_ready'; }).length;

    var filterBar = '<div class="adm-filter-bar">' +
      '<div class="adm-seg-pills">' +
        '<button type="button" class="adm-seg-pill' + (f.prepStatus === 'all' ? ' on' : '') + '" data-act="adf-filter-prep" data-v="all">全部 <span class="tnum">' + all.length + '</span></button>' +
        '<button type="button" class="adm-seg-pill' + (f.prepStatus === 'pending_review' ? ' on' : '') + '" data-act="adf-filter-prep" data-v="pending_review">待整理微调 <span class="tnum">' + pendingCnt + '</span></button>' +
        '<button type="button" class="adm-seg-pill' + (f.prepStatus === 'bot_ready' ? ' on' : '') + '" data-act="adf-filter-prep" data-v="bot_ready">可供 Bot 取用 <span class="tnum">' + readyCnt + '</span></button>' +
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
          ? ctx.renderSearchBox({ id: 'adf_kw', val: f.kw, placeholder: '搜索编号 / 商品 / 钩子 / 文案…', width: 220 })
          : '<input class="inp inp-sm" id="adf_kw" value="' + esc(f.kw) + '" placeholder="搜索素材…">') +
      '</div>' +
    '</div>';

    if (!all.length) {
      return filterBar +
        '<div class="adm-empty-box">' +
          '<div class="adm-empty-ico">' + ico('sparkles', 'lg') + '</div>' +
          '<h3>广告自动化流转池暂无素材</h3>' +
          '<p>本模块仅接收在「商品测试」中已由人选原图生成、修正并确认「可用」后手动送入的素材。可在此整理微调、配置预算与周期预设、标记可供 Bot 取用，并按单条素材查看回传广告数据。</p>' +
          '<button type="button" class="btn btn-primary btn-sm" data-act="adf-goto-pt">' + ico('flask', 'sm') + ' 前往商品测试确认并送入素材</button>' +
        '</div>';
    }

    if (!filtered.length) {
      return filterBar +
        '<div class="adm-empty-box">' +
          '<h3>当前筛选条件下没有匹配的素材</h3>' +
          '<p>可以切换整理状态、渠道、类型或清空关键词重试。</p>' +
          '<button type="button" class="btn btn-subtle btn-sm" data-act="adf-reset-filter">重置筛选条件</button>' +
        '</div>';
    }

    return filterBar +
      '<div class="adm-mat-list">' +
        filtered.map(function (m) {
          var isReady = m.prepStatus === 'bot_ready';
          var isBusy = state.busyId === m.id;
          var fo = m.formatOptions || {};
          var srcImgs = Array.isArray(m.sourceImages) ? m.sourceImages : [];
          var perfMeta = m.perfTier && PERF_TIER_META[m.perfTier] ? PERF_TIER_META[m.perfTier] : null;
          var met = m.metrics || {};

          var formatDetailHtml = '';
          if (m.creativeType === 'short_video') {
            formatDetailHtml = '<div class="adm-fmt-strip tnum">' +
              '<span>视频时长：<b>' + (Number(fo.durationSec) || 15) + 's</b></span>' +
              '<span>画幅：<b>' + esc(fo.aspectRatio || '9:16') + '</b></span>' +
              (fo.pacing ? '<span>节奏：<b>' + esc(fo.pacing) + '</b></span>' : '') +
              (fo.audioStyle ? '<span>字幕/配音：<b>' + esc(fo.audioStyle) + '</b></span>' : '') +
              (fo.sceneNote ? '<span>镜头设定：<b>' + esc(fo.sceneNote) + '</b></span>' : '') +
            '</div>';
          } else if (m.creativeType === 'carousel') {
            formatDetailHtml = '<div class="adm-fmt-strip tnum">' +
              '<span>轮播张数：<b>' + (Number(fo.carouselCount) || 4) + ' 张</b></span>' +
              '<span>画幅：<b>' + esc(fo.aspectRatio || '1:1') + '</b></span>' +
              (fo.slidePlan ? '<span>顺序说明：<b>' + esc(fo.slidePlan) + '</b></span>' : '') +
            '</div>';
          } else {
            formatDetailHtml = '<div class="adm-fmt-strip tnum">' +
              '<span>单图画幅：<b>' + esc(fo.aspectRatio || '4:5') + '</b></span>' +
              (fo.styleNote ? '<span>风格偏向：<b>' + esc(fo.styleNote) + '</b></span>' : '') +
            '</div>';
          }

          return '<article class="adm-mat-card ' + (isReady ? 'is-ready' : 'is-pending') + '">' +
            '<div class="adm-mat-hd">' +
              '<div class="adm-mat-hd-l">' +
                '<span class="ptcr-code tnum">' + esc(m.creativeCode || m.id) + '</span>' +
                '<h3 class="adm-mat-title">' + esc(m.title || '未命名素材') + '</h3>' +
                '<span class="tag ' + (m.channel === 'meta_fb' ? 'tag-blue' : 'tag-gray') + '">' + esc(m.channelLabel) + '</span>' +
                '<span class="tag tag-gray">' + esc(m.specTag) + '</span>' +
                (perfMeta ? '<span class="tag ' + perfMeta.cls + '">' + esc(perfMeta.label) + '</span>' : '') +
              '</div>' +
              '<div class="adm-mat-hd-r">' +
                (isReady
                  ? '<span class="tag tag-ok">✓ 可供 Bot 取用</span>'
                  : '<span class="tag tag-warn">待整理微调</span>') +
                (m.botFetchCount > 0
                  ? '<span class="tag tag-blue tnum" title="最近取用：' + esc(m.lastFetchedAt || '') + ' · ' + esc(m.lastFetchedBy || '') + '">Bot 已取 ' + m.botFetchCount + ' 次</span>'
                  : '<span class="adm-muted-pill">Bot 尚未取用</span>') +
              '</div>' +
            '</div>' +

            '<div class="adm-mat-prod">' +
              '<div class="adm-mat-prod-l pp-clickable" data-act="preview-product" data-pid="' + m.productId + '" title="点击查看商品详情">' +
                '<img src="' + esc(m.productImageUrl || '../image/placeholder.png') + '" alt="">' +
                '<div>' +
                  '<div class="adm-mat-prod-t"><b class="tnum">#' + m.productId + '</b> ' + esc(m.productTitle) + '</div>' +
                  '<div class="adm-mat-prod-s tnum">' +
                    '售价 NT$' + fmtInt(m.productPrice) + ' · 库存 ' + fmtInt(m.productStock) +
                    (m.sourceSetCode ? (' · 测试集 ' + esc(m.sourceSetCode)) : '') +
                    (m.landingPageUrl ? (' · 落地页 ' + esc(m.landingPageUrl)) : '') +
                  '</div>' +
                '</div>' +
              '</div>' +
              (met.daysCount > 0
                ? '<div class="adm-mat-mini-met tnum" data-act="adf-jump-metric" data-id="' + esc(m.id) + '" title="点击前往素材数据回传查看详情">' +
                    '花费 NT$' + fmtMoney(met.spend) + ' · 成交 ' + fmtInt(met.ordersCount) + ' 单 · ROAS <b>' + (met.roas7d || 0).toFixed(2) + '</b>' +
                  '</div>'
                : '') +
            '</div>' +

            formatDetailHtml +

            '<div class="adm-mat-body">' +
              '<div class="adm-mat-visual">' +
                '<div class="adm-mat-vis-lbl">参考图与依据原图</div>' +
                (m.imageUrl
                  ? '<div class="adm-mat-ref-img">' +
                      '<img src="' + esc(m.imageUrl) + '" alt="参考图" data-act="zoom-look" data-url="' + esc(m.imageUrl) + '" data-key="' + esc(m.creativeCode) + '" data-title="参考配图">' +
                      '<span class="adm-mat-ref-cap">参考配图（点击放大）</span>' +
                    '</div>'
                  : '<div class="adm-mat-ref-none">未另配 AI 参考图（直接使用下方依据原图）</div>') +
                '<div class="adm-mat-src-list">' +
                  (srcImgs.length
                    ? srcImgs.map(function (si) {
                        return '<button type="button" class="ptcr-src-img-chip" data-act="zoom-look" data-url="' + esc(si.url) + '" data-key="' + esc(si.label || '原图') + '" data-title="' + esc((si.label || '原图') + (si.tag ? (' · ' + si.tag) : '')) + '">' +
                          '<img src="' + esc(si.url) + '" alt="">' +
                          '<span class="tnum">' + esc(si.label || ('原图 #' + si.index)) + '</span>' +
                        '</button>';
                      }).join('')
                    : '<span class="pg-m">未附带指定原图（Bot 可读取商品主图）</span>') +
                '</div>' +
              '</div>' +

              '<div class="adm-mat-copy">' +
                (m.angle ? '<div class="adm-copy-row"><span class="adm-copy-k">切入角度</span><div class="adm-copy-v">' + esc(m.angle) + '</div></div>' : '') +
                '<div class="adm-copy-row is-hook"><span class="adm-copy-k">开场钩子</span><div class="adm-copy-v">' + esc(m.hook || '—') + '</div></div>' +
                '<div class="adm-copy-row"><span class="adm-copy-k">' + (m.creativeType === 'short_video' ? '视频脚本 / 分镜' : (m.creativeType === 'carousel' ? '轮播文案 / 分张说明' : '主文案')) + '</span><div class="adm-copy-v is-pre">' + esc(m.primaryCopy || '—') + '</div></div>' +
                '<div class="adm-copy-row2">' +
                  '<div class="adm-copy-row"><span class="adm-copy-k">短标题</span><div class="adm-copy-v">' + esc(m.headline || '—') + '</div></div>' +
                  '<div class="adm-copy-row"><span class="adm-copy-k">行动按钮 (CTA)</span><div class="adm-copy-v"><b>' + esc(m.cta || '立即選購') + '</b></div></div>' +
                '</div>' +
                (m.visualDirection ? '<div class="adm-copy-row"><span class="adm-copy-k">视觉构图 / 拍摄设定</span><div class="adm-copy-v">' + esc(m.visualDirection) + '</div></div>' : '') +
              '</div>' +
            '</div>' +

            '<div class="adm-preset-bar">' +
              '<span class="adm-preset-bar-lbl">投放预设（供 Bot 取用）：</span>' +
              '<div class="adm-preset-chips">' + renderPresetSummaryPills(m.preset) + '</div>' +
            '</div>' +

            '<div class="adm-mat-ft">' +
              '<div class="adm-mat-ft-l">' +
                (writable
                  ? (isReady
                      ? '<button type="button" class="btn btn-subtle btn-xs" data-act="adf-toggle-ready" data-id="' + esc(m.id) + '" data-v="0"' + (isBusy ? ' disabled' : '') + '>撤回为待整理</button>'
                      : '<button type="button" class="btn btn-primary btn-xs" data-act="adf-toggle-ready" data-id="' + esc(m.id) + '" data-v="1"' + (isBusy ? ' disabled' : '') + '>' + ico('check', 'sm') + ' 确认可供 Bot 取用</button>')
                  : '') +
                (writable
                  ? '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-open-edit" data-id="' + esc(m.id) + '">' + ico('edit', 'sm') + ' 微调素材</button>' +
                    '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-open-preset" data-id="' + esc(m.id) + '">' + ico('sliders', 'sm') + ' 预算与周期预设</button>'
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

  function renderPresetsTab() {
    var writable = canWrite();
    var st = state.settings || {};
    var list = state.materials || [];
    var selIds = Object.keys(state.presetSelected).filter(function (id) { return state.presetSelected[id]; });
    var allChecked = list.length > 0 && selIds.length === list.length;

    var tplCard = '<div class="card adm-preset-tpl-card">' +
      '<div class="card-hd">' +
        '<div><h3>默认投放预设模板（供快速批量套用，不自动覆盖）</h3>' +
        '<p class="pg-m">预设包含日预算、总预算、测试周期、出价、受众、考核与止损放量规则，供 Bot 取用素材时一并带走；此处不控制 Meta 广告开关。</p></div>' +
        (writable ? '<button type="button" class="btn btn-primary btn-sm" data-act="adf-save-settings">' + ico('save', 'sm') + ' 保存默认模板</button>' : '') +
      '</div>' +
      '<div class="card-bd">' +
        '<div class="form-grid-3">' +
          '<div class="f-row"><label>默认日预算 (' + esc(st.defaultBudgetCurrency || 'TWD') + ')</label><input class="inp tnum" type="number" min="1" id="adf_set_daily" value="' + esc(st.defaultDailyBudget != null ? st.defaultDailyBudget : '') + '" placeholder="如 1500"' + (writable ? '' : ' disabled') + '></div>' +
          '<div class="f-row"><label>默认总预算 (' + esc(st.defaultBudgetCurrency || 'TWD') + ')</label><input class="inp tnum" type="number" min="1" id="adf_set_total" value="' + esc(st.defaultTotalBudget != null ? st.defaultTotalBudget : '') + '" placeholder="如 7500"' + (writable ? '' : ' disabled') + '></div>' +
          '<div class="f-row"><label>默认测试周期（天）</label><input class="inp tnum" type="number" min="1" max="365" id="adf_set_days" value="' + esc(st.defaultTestDays != null ? st.defaultTestDays : '') + '" placeholder="如 5"' + (writable ? '' : ' disabled') + '></div>' +
        '</div>' +
        '<div class="form-grid-3">' +
          '<div class="f-row"><label>默认出价方式</label><select class="sel" id="adf_set_bid"' + (writable ? '' : ' disabled') + '>' +
            Object.keys(BID_STRATEGY_LABELS).map(function (k) {
              return '<option value="' + k + '"' + ((st.defaultBidStrategy || '') === k ? ' selected' : '') + '>' + BID_STRATEGY_LABELS[k] + '</option>';
            }).join('') +
          '</select></div>' +
          '<div class="f-row"><label>默认出价上限（选填）</label><input class="inp tnum" type="number" min="1" id="adf_set_bid_amt" value="' + esc(st.defaultBidAmount != null ? st.defaultBidAmount : '') + '" placeholder="留空表示不设上限"' + (writable ? '' : ' disabled') + '></div>' +
          '<div class="f-row"><label>落地页 URL 模板</label><input class="inp" id="adf_set_lp" value="' + esc(st.landingPageTemplate || '') + '" placeholder="https://shop.guangguang.tw/product/{product_id}"' + (writable ? '' : ' disabled') + '></div>' +
        '</div>' +
        '<div class="form-grid-2">' +
          '<div class="f-row"><label>默认目标受众定向</label><input class="inp" id="adf_set_aud" value="' + esc(st.defaultTargetAudience || '') + '" placeholder="如：台湾 25-45 岁女性 · 运动穿搭兴趣"' + (writable ? '' : ' disabled') + '></div>' +
          '<div class="f-row"><label>默认预设备注（传给 Bot）</label><input class="inp" id="adf_set_note" value="' + esc(st.defaultPresetNote || '') + '" placeholder="如：新建广告保持暂停，由运营在 Meta 复核后启用"' + (writable ? '' : ' disabled') + '></div>' +
        '</div>' +
        '<div class="form-grid-4">' +
          '<div class="f-row"><label>考核目标 CPA</label><input class="inp tnum" type="number" min="1" id="adf_set_cpa" value="' + esc(st.defaultTargetCpa != null ? st.defaultTargetCpa : '') + '" placeholder="如 350"' + (writable ? '' : ' disabled') + '></div>' +
          '<div class="f-row"><label>考核目标 ROAS</label><input class="inp tnum" type="number" step="0.1" min="0.1" id="adf_set_roas" value="' + esc(st.defaultTargetRoas != null ? st.defaultTargetRoas : '') + '" placeholder="如 2.2"' + (writable ? '' : ' disabled') + '></div>' +
          '<div class="f-row"><label>考核目标 CTR (%)</label><input class="inp tnum" type="number" step="0.1" min="0.1" id="adf_set_ctr" value="' + esc(st.defaultTargetCtr != null ? st.defaultTargetCtr : '') + '" placeholder="如 1.8"' + (writable ? '' : ' disabled') + '></div>' +
          '<div class="f-row"><label>止损花费线</label><input class="inp tnum" type="number" min="1" id="adf_set_stop" value="' + esc(st.defaultStopLossSpend != null ? st.defaultStopLossSpend : '') + '" placeholder="如 1500"' + (writable ? '' : ' disabled') + '></div>' +
        '</div>' +
        '<div class="f-row"><label>默认放量规则</label><input class="inp" id="adf_set_scale" value="' + esc(st.defaultScaleRule || '') + '" placeholder="如：连续 2 天 ROAS ≥ 2.5 且订单 ≥ 3 单，预算提高 30%"' + (writable ? '' : ' disabled') + '></div>' +
      '</div>' +
    '</div>';

    var batchBar = '<div class="adm-batch-bar">' +
      '<div class="adm-batch-l tnum">已勾选 <b>' + selIds.length + '</b> / ' + list.length + ' 条素材</div>' +
      '<div style="display:flex;gap:8px;align-items:center">' +
        (writable && selIds.length > 0
          ? '<button type="button" class="btn btn-primary btn-xs" data-act="adf-batch-apply-default">将默认模板应用到已选 ' + selIds.length + ' 条</button>' +
            '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-preset-clear-sel">清空勾选</button>'
          : '<span class="pg-m">勾选下方素材后可手动批量应用默认模板，或逐条单独编辑预设</span>') +
      '</div>' +
    '</div>';

    var tblHtml = !list.length
      ? '<div class="adm-empty-box"><p>暂无流转素材，请先在商品测试确认并送入素材。</p></div>'
      : '<div class="card"><div class="tbl-wrap"><table class="tbl">' +
          '<thead><tr>' +
            '<th style="width:36px"><input type="checkbox" id="adf_preset_chk_all"' + (allChecked ? ' checked' : '') + (writable ? '' : ' disabled') + '></th>' +
            '<th>素材编号 / 商品</th>' +
            '<th>渠道与类型</th>' +
            '<th>预算与周期预设</th>' +
            '<th>出价与目标受众</th>' +
            '<th>考核与止损放量</th>' +
            '<th>整理状态</th>' +
            '<th style="width:96px">操作</th>' +
          '</tr></thead>' +
          '<tbody>' +
            list.map(function (m) {
              var pr = m.preset || {};
              var cur = pr.budgetCurrency || 'TWD';
              var budgetTxt = [
                pr.dailyBudget != null ? ('日 ' + cur + ' ' + fmtMoney(pr.dailyBudget)) : '',
                pr.totalBudget != null ? ('总 ' + cur + ' ' + fmtMoney(pr.totalBudget)) : '',
                pr.testDays != null ? (pr.testDays + ' 天') : ''
              ].filter(Boolean).join(' · ');
              var bidAudTxt = [
                pr.bidStrategy ? (pr.bidStrategyLabel || pr.bidStrategy) : '',
                pr.bidAmount != null ? ('上限 ' + fmtMoney(pr.bidAmount)) : '',
                pr.targetAudience || ''
              ].filter(Boolean).join(' · ');
              var goalTxt = [
                pr.targetRoas != null ? ('ROAS ≥ ' + pr.targetRoas) : '',
                pr.targetCpa != null ? ('CPA ≤ ' + fmtMoney(pr.targetCpa)) : '',
                pr.targetCtr != null ? ('CTR ≥ ' + pr.targetCtr + '%') : '',
                pr.stopLossSpend != null ? ('止损 ' + fmtMoney(pr.stopLossSpend)) : ''
              ].filter(Boolean).join(' / ');
              return '<tr>' +
                '<td><input type="checkbox" data-adf-preset-chk="' + esc(m.id) + '"' + (state.presetSelected[m.id] ? ' checked' : '') + (writable ? '' : ' disabled') + '></td>' +
                '<td><div><b class="tnum">' + esc(m.creativeCode || m.id) + '</b> ' + esc(m.title) + '</div><div class="pg-m tnum">#' + m.productId + ' ' + esc(m.productTitle) + '</div></td>' +
                '<td><span class="tag tag-gray">' + esc(m.channelLabel) + '</span> <span class="tag tag-gray">' + esc(m.specTag) + '</span></td>' +
                '<td class="tnum">' + (budgetTxt ? esc(budgetTxt) : '<span class="pg-m">未设定</span>') + '</td>' +
                '<td>' + (bidAudTxt ? esc(bidAudTxt) : '<span class="pg-m">未设定</span>') + '</td>' +
                '<td class="tnum">' + (goalTxt ? esc(goalTxt) : '<span class="pg-m">未设定</span>') + (pr.scaleRule ? '<div class="pg-m">放量：' + esc(pr.scaleRule) + '</div>' : '') + '</td>' +
                '<td><span class="tag ' + (m.prepStatus === 'bot_ready' ? 'tag-ok' : 'tag-warn') + '">' + esc(m.prepStatusLabel) + '</span></td>' +
                '<td>' + (writable ? '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-open-preset" data-id="' + esc(m.id) + '">编辑预设</button>' : '—') + '</td>' +
              '</tr>';
            }).join('') +
          '</tbody>' +
        '</table></div></div>';

    return tplCard + batchBar + tblHtml;
  }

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
        '<span class="pg-m">Bot 按素材编号（materialId / creativeCode）回传成效，产品合计仅作辅助汇总，不替代单条素材数据</span>' +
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
            '<th>关联素材（点击查看单条明细）</th>' +
            '<th class="tnum">合计花费</th>' +
            '<th class="tnum">曝光 / 点击 (CTR)</th>' +
            '<th class="tnum">下单 / CPA</th>' +
            '<th class="tnum">购买金额</th>' +
            '<th class="tnum">综合 7 日 ROAS</th>' +
          '</tr></thead>' +
          '<tbody>' +
            prodTotals.map(function (pt) {
              return '<tr>' +
                '<td><div style="display:flex;gap:8px;align-items:center">' +
                  '<img src="' + esc(pt.productImageUrl || '../image/placeholder.png') + '" alt="" style="width:36px;height:36px;border-radius:6px;object-fit:cover">' +
                  '<div><b class="tnum">#' + pt.productId + '</b> ' + esc(pt.productTitle) + '<div class="pg-m tnum">素材 ' + pt.materialCount + ' 条（已回传 ' + pt.metricsMaterialCount + ' 条）</div></div>' +
                '</div></td>' +
                '<td>' +
                  '<div style="display:flex;gap:4px;flex-wrap:wrap">' +
                    (pt.materialCodes || []).map(function (code) {
                      return '<button type="button" class="tag tag-blue" data-act="adf-metrics-by-pid" data-pid="' + pt.productId + '" style="cursor:pointer">' + esc(code) + '</button>';
                    }).join('') +
                  '</div>' +
                '</td>' +
                '<td class="tnum">NT$' + fmtMoney(pt.spend) + '</td>' +
                '<td class="tnum">' + fmtInt(pt.impressions) + ' / ' + fmtInt(pt.clicks) + ' (' + pt.ctrPct + '%)</td>' +
                '<td class="tnum">' + fmtInt(pt.ordersCount) + (pt.ordersCount > 0 ? (' · NT$' + fmtMoney(pt.cpa)) : '') + '</td>' +
                '<td class="tnum">NT$' + fmtMoney(pt.purchaseValue) + '</td>' +
                '<td class="tnum"><b>' + (pt.spend > 0 ? pt.roas7d.toFixed(2) : '—') + '</b></td>' +
              '</tr>';
            }).join('') +
          '</tbody>' +
        '</table></div></div>';
    }

    return bar +
      '<div class="card"><div class="tbl-wrap"><table class="tbl">' +
        '<thead><tr>' +
          '<th>素材编号 / 标题 / 商品</th>' +
          '<th>渠道与类型</th>' +
          '<th class="tnum">花费</th>' +
          '<th class="tnum">曝光 / 点击 (CTR)</th>' +
          '<th class="tnum">下单 / CPA</th>' +
          '<th class="tnum">购买金额</th>' +
          '<th class="tnum">7 日 ROAS</th>' +
          '<th>考核与止损判定</th>' +
          '<th>回传评级</th>' +
          '<th style="width:150px">操作</th>' +
        '</tr></thead>' +
        '<tbody>' +
          shownMats.map(function (m) {
            var met = m.metrics || {};
            var ev = m.goalEvaluation || { verdict: 'no_data', verdictLabel: '待回传数据', checks: [] };
            var vm = VERDICT_META[ev.verdict] || VERDICT_META.no_data;
            var pm = PERF_TIER_META[m.perfTier || ''] || PERF_TIER_META[''];
            var thumb = m.imageUrl || (m.sourceImages && m.sourceImages[0] && m.sourceImages[0].url) || m.productImageUrl || '../image/placeholder.png';
            return '<tr>' +
              '<td><div style="display:flex;gap:8px;align-items:flex-start">' +
                '<img src="' + esc(thumb) + '" alt="" style="width:40px;height:40px;border-radius:6px;object-fit:cover;flex-shrink:0">' +
                '<div>' +
                  '<div><b class="tnum">' + esc(m.creativeCode || m.id) + '</b> ' + esc(m.title) + '</div>' +
                  '<div class="pg-m tnum">#' + m.productId + ' ' + esc(m.productTitle) + (met.metaAdId ? (' · Meta Ad: ' + esc(met.metaAdId)) : '') + '</div>' +
                '</div>' +
              '</div></td>' +
              '<td><span class="tag tag-gray">' + esc(m.channelLabel) + '</span><div class="pg-m">' + esc(m.specTag) + '</div></td>' +
              '<td class="tnum">' + (met.daysCount > 0 ? ('NT$' + fmtMoney(met.spend)) : '—') + '</td>' +
              '<td class="tnum">' + (met.daysCount > 0 ? (fmtInt(met.impressions) + ' / ' + fmtInt(met.clicks) + ' (' + met.ctrPct + '%)') : '—') + '</td>' +
              '<td class="tnum">' + (met.daysCount > 0 ? (fmtInt(met.ordersCount) + (met.ordersCount > 0 ? (' · NT$' + fmtMoney(met.cpa)) : '')) : '—') + '</td>' +
              '<td class="tnum">' + (met.daysCount > 0 ? ('NT$' + fmtMoney(met.purchaseValue)) : '—') + '</td>' +
              '<td class="tnum"><b>' + (met.spend > 0 ? met.roas7d.toFixed(2) : '—') + '</b>' + (met.lastMetricDate ? '<div class="pg-m">' + esc(met.lastMetricDate) + '</div>' : '') + '</td>' +
              '<td><span class="tag ' + vm.cls + '">' + esc(ev.verdictLabel) + '</span>' +
                (ev.checks && ev.checks.length
                  ? '<div class="pg-m" style="margin-top:3px">' + ev.checks.slice(0, 2).map(function (ck) {
                      return (ck.ok ? '✓ ' : '✗ ') + esc(ck.label);
                    }).join(' · ') + '</div>'
                  : '') +
              '</td>' +
              '<td><span class="tag ' + pm.cls + '">' + esc(pm.label) + '</span></td>' +
              '<td><div style="display:flex;gap:4px;flex-wrap:wrap">' +
                (writable
                  ? '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-open-perf" data-id="' + esc(m.id) + '">考核/评级</button>' +
                    '<button type="button" class="btn btn-subtle btn-xs" data-act="adf-open-manual-metric" data-id="' + esc(m.id) + '">录入数据</button>'
                  : '—') +
              '</div></td>' +
            '</tr>';
          }).join('') +
        '</tbody>' +
      '</table></div></div>';
  }

  function renderApiTab() {
    var writable = canWrite();
    var cfg = state.openApiConfig || {};
    var base = state.publicBaseUrl || (window.location ? window.location.origin : 'https://wn.tangletang.top');
    var readyList = (state.materials || []).filter(function (m) { return m.prepStatus === 'bot_ready'; });
    var allList = state.materials || [];

    var metricsSample = JSON.stringify({
      records: [{
        materialId: (allList[0] && allList[0].id) || 'adm_xxxxxxxx',
        creativeCode: (allList[0] && allList[0].creativeCode) || 'CR-1001',
        metricDate: new Date().toISOString().slice(0, 10),
        spend: 1200,
        impressions: 16500,
        clicks: 380,
        ordersCount: 4,
        purchaseValue: 3860,
        roas7d: 3.22,
        metaAdId: '120210000001234',
        metaCampaignId: '120210000001000'
      }]
    }, null, 2);

    return '<div class="stack">' +
      '<div class="card">' +
        '<div class="card-hd"><div><h3>Bot 对接开放接口（HMAC-SHA256 鉴权）</h3><p class="pg-m">复用「系统管理 → API 配置 → 对外开放接口」的 AppKey / AppSecret 签名方式，供外部 Bot 取用「可供 Bot 取用」的素材及预算周期预设，并按素材回传广告数据。</p></div>' +
          '<span class="tag ' + (cfg.enabled ? 'tag-ok' : 'tag-warn') + '">' + (cfg.enabled ? ('已启用 · AppKey: ' + esc(cfg.appKey || '—')) : '请先在系统管理启用对外开放接口') + '</span>' +
        '</div>' +
        '<div class="card-bd">' +
          '<div class="adm-api-grid">' +
            '<div class="adm-api-item">' +
              '<div class="adm-api-hd"><span class="tag tag-blue">GET</span><code>' + esc(base) + '/api/external/ad-materials/ready</code></div>' +
              '<p>拉取所有人工标记为「可供 Bot 取用」的素材清单，包含商品信息、依据原图、文案/脚本、画幅/时长设定及预算/周期/出价/受众预设。支持筛选参数：<code>channel</code>、<code>creativeType</code>、<code>productId</code>、<code>unfetchedOnly=1</code>。</p>' +
            '</div>' +
            '<div class="adm-api-item">' +
              '<div class="adm-api-hd"><span class="tag tag-blue">GET</span><code>' + esc(base) + '/api/external/ad-materials/{materialId|creativeCode}</code></div>' +
              '<p>按 <code>materialId</code>、<code>creativeId</code> 或 <code>creativeCode</code>（如 <code>CR-1001</code>）精准获取单条「可供 Bot 取用」素材及完整预设。</p>' +
            '</div>' +
            '<div class="adm-api-item">' +
              '<div class="adm-api-hd"><span class="tag tag-ok">POST</span><code>' + esc(base) + '/api/external/ad-materials/{materialId|creativeCode}/ack-fetch</code></div>' +
              '<p>Bot 取用素材后上报回执，记录取用次数、时间、Bot 标识（<code>botId</code>）与外部 Meta 广告 ID 引用（<code>externalAdRef</code>）。</p>' +
            '</div>' +
            '<div class="adm-api-item">' +
              '<div class="adm-api-hd"><span class="tag tag-ok">POST</span><code>' + esc(base) + '/api/external/ad-materials/metrics</code></div>' +
              '<p>按素材回传广告数据。每条记录必须携带 <code>materialId</code> / <code>creativeId</code> / <code>creativeCode</code> 之一，后台自动归因到对应素材并汇总产品合计。</p>' +
              '<pre class="adm-bot-json">' + esc(metricsSample) + '</pre>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +

      (writable
        ? '<details class="card adm-sandbox-details">' +
            '<summary class="card-hd" style="cursor:pointer"><div><h3>开发者联调工具（非日常操作，仅用于验证 Bot 接口链路）</h3><p class="pg-m">展开后可模拟 Bot 拉取回执与按素材回传测试数据。</p></div></summary>' +
            '<div class="card-bd">' +
              '<div class="form-grid-2">' +
                '<div class="f-row"><label>选择联调素材</label><select class="sel" id="adf_sim_mat">' +
                  (allList.length
                    ? allList.map(function (m) {
                        return '<option value="' + esc(m.id) + '">' + esc((m.creativeCode || m.id) + ' · ' + m.title + ' [' + m.prepStatusLabel + ']') + '</option>';
                      }).join('')
                    : '<option value="">暂无素材</option>') +
                '</select></div>' +
                '<div class="f-row"><label>联调动作</label><div style="display:flex;gap:8px;flex-wrap:wrap">' +
                  '<button type="button" class="btn btn-subtle btn-sm" data-act="adf-sim-fetch"' + (!readyList.length ? ' disabled title="需先将至少一条素材标记为可供 Bot 取用"' : '') + '>模拟 Bot 取用回执</button>' +
                  '<button type="button" class="btn btn-subtle btn-sm" data-act="adf-sim-metrics"' + (!allList.length ? ' disabled' : '') + '>模拟按素材回传测试数据</button>' +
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
     各类弹窗（微调素材 / 编辑预算与周期预设 / 考核与评级 / 录入数据 / Bot JSON）
     ========================================================================== */
  function openEditMaterialModal(matId) {
    var m = findMaterial(matId);
    if (!m) return;
    var fo = m.formatOptions || {};
    var fmtFields = '';
    if (m.creativeType === 'carousel') {
      fmtFields = '<div class="form-grid-3">' +
        '<div class="f-row"><label>轮播张数</label><input class="inp tnum" type="number" min="2" max="10" id="adf_em_car_cnt" value="' + esc(fo.carouselCount || 4) + '"></div>' +
        '<div class="f-row"><label>画幅比例</label><input class="inp" id="adf_em_ratio" value="' + esc(fo.aspectRatio || '1:1') + '"></div>' +
        '<div class="f-row"><label>轮播顺序说明</label><input class="inp" id="adf_em_car_plan" value="' + esc(fo.slidePlan || '') + '"></div>' +
      '</div>';
    } else if (m.creativeType === 'short_video') {
      fmtFields = '<div class="form-grid-4">' +
        '<div class="f-row"><label>视频时长 (秒)</label><input class="inp tnum" type="number" min="5" max="90" id="adf_em_vid_dur" value="' + esc(fo.durationSec || 15) + '"></div>' +
        '<div class="f-row"><label>画幅比例</label><input class="inp" id="adf_em_ratio" value="' + esc(fo.aspectRatio || '9:16') + '"></div>' +
        '<div class="f-row"><label>节奏风格</label><input class="inp" id="adf_em_vid_pacing" value="' + esc(fo.pacing || '') + '"></div>' +
        '<div class="f-row"><label>字幕 / 配音</label><input class="inp" id="adf_em_vid_audio" value="' + esc(fo.audioStyle || '') + '"></div>' +
      '</div>' +
      '<div class="f-row"><label>镜头 / 场景设定</label><input class="inp" id="adf_em_vid_scene" value="' + esc(fo.sceneNote || '') + '"></div>';
    } else {
      fmtFields = '<div class="form-grid-2">' +
        '<div class="f-row"><label>单图画幅比例</label><input class="inp" id="adf_em_ratio" value="' + esc(fo.aspectRatio || '4:5') + '"></div>' +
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
        '<div class="f-row"><label>开场钩子 (Hook)</label><input class="inp" id="adf_em_hook" value="' + esc(m.hook || '') + '"></div>' +
        '<div class="f-row"><label>' + (m.creativeType === 'short_video' ? '视频脚本 / 分镜' : '主文案 / 轮播脚本') + '</label><textarea class="inp" id="adf_em_copy" rows="5">' + esc(m.primaryCopy || '') + '</textarea></div>' +
        '<div class="form-grid-2">' +
          '<div class="f-row"><label>短标题</label><input class="inp" id="adf_em_headline" value="' + esc(m.headline || '') + '"></div>' +
          '<div class="f-row"><label>行动按钮 (CTA)</label><input class="inp" id="adf_em_cta" value="' + esc(m.cta || '立即選購') + '"></div>' +
        '</div>' +
        '<div class="f-row"><label>视觉构图 / 拍摄设定</label><textarea class="inp" id="adf_em_vis" rows="2">' + esc(m.visualDirection || '') + '</textarea></div>' +
        '<div class="form-grid-2">' +
          '<div class="f-row"><label>落地页 URL（供 Bot 填广告链接）</label><input class="inp" id="adf_em_lp" value="' + esc(m.landingPageUrl || '') + '"></div>' +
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
    ctx.openModal(
      '<div class="modal-hd"><h3>预算、周期与投放预设 · ' + esc(m.creativeCode || m.id) + '</h3><button type="button" class="btn btn-subtle btn-icon sm" data-act="close-modal">' + ico('x', 'sm') + '</button></div>' +
      '<div class="modal-bd"><div class="stack">' +
        '<p class="pg-m">预设将随素材在 Bot 取用时一并带走，供 Bot 去 Meta 配置广告；此处不会直接开启或暂停投放。</p>' +
        '<div class="form-grid-4">' +
          '<div class="f-row"><label>币种</label><input class="inp" id="adf_pr_cur" value="' + esc(pr.budgetCurrency || 'TWD') + '"></div>' +
          '<div class="f-row"><label>日预算</label><input class="inp tnum" type="number" min="1" id="adf_pr_daily" value="' + esc(pr.dailyBudget != null ? pr.dailyBudget : '') + '" placeholder="如 1500"></div>' +
          '<div class="f-row"><label>总预算</label><input class="inp tnum" type="number" min="1" id="adf_pr_total" value="' + esc(pr.totalBudget != null ? pr.totalBudget : '') + '" placeholder="如 7500"></div>' +
          '<div class="f-row"><label>测试周期（天）</label><input class="inp tnum" type="number" min="1" max="365" id="adf_pr_days" value="' + esc(pr.testDays != null ? pr.testDays : '') + '" placeholder="如 5"></div>' +
        '</div>' +
        '<div class="form-grid-2">' +
          '<div class="f-row"><label>出价方式</label><select class="sel" id="adf_pr_bid">' +
            Object.keys(BID_STRATEGY_LABELS).map(function (k) {
              return '<option value="' + k + '"' + ((pr.bidStrategy || '') === k ? ' selected' : '') + '>' + BID_STRATEGY_LABELS[k] + '</option>';
            }).join('') +
          '</select></div>' +
          '<div class="f-row"><label>出价上限（选填）</label><input class="inp tnum" type="number" min="1" id="adf_pr_bid_amt" value="' + esc(pr.bidAmount != null ? pr.bidAmount : '') + '" placeholder="留空表示不限制"></div>' +
        '</div>' +
        '<div class="f-row"><label>目标受众定向</label><input class="inp" id="adf_pr_aud" value="' + esc(pr.targetAudience || '') + '" placeholder="如：台湾 25-45 岁女性，近 30 天关注健身/休闲服饰"></div>' +
        '<div class="form-grid-4">' +
          '<div class="f-row"><label>考核目标 CPA</label><input class="inp tnum" type="number" min="1" id="adf_pr_cpa" value="' + esc(pr.targetCpa != null ? pr.targetCpa : '') + '"></div>' +
          '<div class="f-row"><label>考核目标 ROAS</label><input class="inp tnum" type="number" step="0.1" min="0.1" id="adf_pr_roas" value="' + esc(pr.targetRoas != null ? pr.targetRoas : '') + '"></div>' +
          '<div class="f-row"><label>考核目标 CTR (%)</label><input class="inp tnum" type="number" step="0.1" min="0.1" id="adf_pr_ctr" value="' + esc(pr.targetCtr != null ? pr.targetCtr : '') + '"></div>' +
          '<div class="f-row"><label>止损花费线</label><input class="inp tnum" type="number" min="1" id="adf_pr_stop" value="' + esc(pr.stopLossSpend != null ? pr.stopLossSpend : '') + '"></div>' +
        '</div>' +
        '<div class="f-row"><label>放量规则</label><input class="inp" id="adf_pr_scale" value="' + esc(pr.scaleRule || '') + '" placeholder="如：ROAS ≥ 2.5 且单量 ≥ 3 时加预算 30%"></div>' +
        '<div class="f-row"><label>给 Bot 的预设备注</label><textarea class="inp" id="adf_pr_note" rows="2" placeholder="如：Meta 建广告系列命名规则、版位偏好等">' + esc(pr.presetNote || '') + '</textarea></div>' +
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
    ctx.openModal(
      '<div class="modal-hd"><h3>素材考核规则与回传评级 · ' + esc(m.creativeCode || m.id) + '</h3><button type="button" class="btn btn-subtle btn-icon sm" data-act="close-modal">' + ico('x', 'sm') + '</button></div>' +
      '<div class="modal-bd"><div class="stack">' +
        '<p class="pg-m">根据实际回传数据对照目标 CPA / ROAS / CTR 与止损线，并可在此将表现优异的素材标为「优选备投」或「主推优选」（同步显示在商品测试页）。</p>' +
        '<div class="f-row"><label>投放回传评级</label><select class="sel" id="adf_pf_tier">' +
          '<option value=""' + (!m.perfTier ? ' selected' : '') + '>未评级</option>' +
          '<option value="preferred"' + (m.perfTier === 'preferred' ? ' selected' : '') + '>优选备投</option>' +
          '<option value="hero"' + (m.perfTier === 'hero' ? ' selected' : '') + '>主推优选</option>' +
        '</select></div>' +
        '<div class="form-grid-4">' +
          '<div class="f-row"><label>目标 CPA</label><input class="inp tnum" type="number" min="1" id="adf_pf_cpa" value="' + esc(pr.targetCpa != null ? pr.targetCpa : '') + '"></div>' +
          '<div class="f-row"><label>目标 ROAS</label><input class="inp tnum" type="number" step="0.1" min="0.1" id="adf_pf_roas" value="' + esc(pr.targetRoas != null ? pr.targetRoas : '') + '"></div>' +
          '<div class="f-row"><label>目标 CTR (%)</label><input class="inp tnum" type="number" step="0.1" min="0.1" id="adf_pf_ctr" value="' + esc(pr.targetCtr != null ? pr.targetCtr : '') + '"></div>' +
          '<div class="f-row"><label>止损花费线</label><input class="inp tnum" type="number" min="1" id="adf_pf_stop" value="' + esc(pr.stopLossSpend != null ? pr.stopLossSpend : '') + '"></div>' +
        '</div>' +
        '<div class="f-row"><label>放量规则</label><input class="inp" id="adf_pf_scale" value="' + esc(pr.scaleRule || '') + '"></div>' +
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
    var today = new Date().toISOString().slice(0, 10);
    ctx.openModal(
      '<div class="modal-hd"><h3>录入单条素材回传数据 · ' + esc(m.creativeCode || m.id) + '</h3><button type="button" class="btn btn-subtle btn-icon sm" data-act="close-modal">' + ico('x', 'sm') + '</button></div>' +
      '<div class="modal-bd"><div class="stack">' +
        '<p class="pg-m">通常由外部 Bot 调用 <code>POST /api/external/ad-materials/metrics</code> 自动回传；此处也可手工补录该素材某日的 Meta 投放数据。</p>' +
        '<div class="form-grid-3">' +
          '<div class="f-row"><label>数据日期</label><input class="inp tnum" type="date" id="adf_mm_date" value="' + esc(today) + '"></div>' +
          '<div class="f-row"><label>花费 (NT$)</label><input class="inp tnum" type="number" step="0.01" min="0" id="adf_mm_spend" value="0"></div>' +
          '<div class="f-row"><label>购买金额 (NT$)</label><input class="inp tnum" type="number" step="0.01" min="0" id="adf_mm_rev" value="0"></div>' +
        '</div>' +
        '<div class="form-grid-3">' +
          '<div class="f-row"><label>曝光次数</label><input class="inp tnum" type="number" min="0" id="adf_mm_imp" value="0"></div>' +
          '<div class="f-row"><label>点击次数</label><input class="inp tnum" type="number" min="0" id="adf_mm_clk" value="0"></div>' +
          '<div class="f-row"><label>下单数</label><input class="inp tnum" type="number" min="0" id="adf_mm_ord" value="0"></div>' +
        '</div>' +
        '<div class="form-grid-2">' +
          '<div class="f-row"><label>Meta Ad ID（选填）</label><input class="inp" id="adf_mm_adid" value="' + esc(m.externalAdRef || '') + '"></div>' +
          '<div class="f-row"><label>Meta Campaign ID（选填）</label><input class="inp" id="adf_mm_cid" value=""></div>' +
        '</div>' +
      '</div></div>' +
      '<div class="modal-ft">' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="close-modal">取消</button>' +
        '<button type="button" class="btn btn-primary btn-sm" data-act="adf-save-manual-metric" data-id="' + esc(m.id) + '">' + ico('save', 'sm') + ' 保存回传数据</button>' +
      '</div>'
    );
  }

  function openBotJsonModal(matId) {
    var m = findMaterial(matId);
    if (!m) return;
    var jsonStr = JSON.stringify(buildLocalBotJson(m), null, 2);
    ctx.openModal(
      '<div class="modal-hd"><h3>Bot 取用数据结构预览 · ' + esc(m.creativeCode || m.id) + '</h3><button type="button" class="btn btn-subtle btn-icon sm" data-act="close-modal">' + ico('x', 'sm') + '</button></div>' +
      '<div class="modal-bd"><div class="stack">' +
        '<p class="pg-m">' +
          (m.prepStatus === 'bot_ready'
            ? '该素材已标记为「可供 Bot 取用」，外部 Bot 调用 <code>GET /api/external/ad-materials/ready</code> 或 <code>GET /api/external/ad-materials/' + esc(m.creativeCode || m.id) + '</code> 即可拿到以下完整 JSON。'
            : '该素材当前为「待整理微调」，尚不会出现在 Bot 拉取清单中；人工点击「确认可供 Bot 取用」后即对外可见。') +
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
     事件交互（全部以 adf- 前缀派发）
     ========================================================================== */
  function readVal(id) {
    var el = document.getElementById(id);
    return el ? el.value : '';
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
        if (document.getElementById('adf_em_vid_scene')) fo.sceneNote = readVal('adf_em_vid_scene').trim();
        if (document.getElementById('adf_em_style')) fo.styleNote = readVal('adf_em_style').trim();

        ctx.api.updateAdMaterial(id, {
          title: title,
          channel: readVal('adf_em_ch') || m.channel,
          angle: readVal('adf_em_angle').trim(),
          hook: readVal('adf_em_hook').trim(),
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
        ctx.api.updateAdMaterial(id, {
          budgetCurrency: readVal('adf_pr_cur').trim() || 'TWD',
          dailyBudget: readVal('adf_pr_daily'),
          totalBudget: readVal('adf_pr_total'),
          testDays: readVal('adf_pr_days'),
          bidStrategy: readVal('adf_pr_bid'),
          bidAmount: readVal('adf_pr_bid_amt'),
          targetAudience: readVal('adf_pr_aud').trim(),
          targetCpa: readVal('adf_pr_cpa'),
          targetRoas: readVal('adf_pr_roas'),
          targetCtr: readVal('adf_pr_ctr'),
          stopLossSpend: readVal('adf_pr_stop'),
          scaleRule: readVal('adf_pr_scale').trim(),
          presetNote: readVal('adf_pr_note').trim()
        }).then(function (res) {
          applyBootstrap(res);
          ctx.closeModal();
          ctx.render();
          ctx.toast('已保存预算与周期预设（供 Bot 取用时一并带走）');
        }).catch(function (err) { ctx.toast('保存失败：' + ((err && err.message) || '')); });
        return true;
      }
      case 'adf-toggle-ready': {
        if (!id || state.busyId) return true;
        var ready = v === '1';
        state.busyId = id;
        ctx.render();
        ctx.api.setAdMaterialBotReady(id, { ready: ready }).then(function (res) {
          state.busyId = '';
          applyBootstrap(res);
          ctx.render();
          ctx.toast(res.notice || (ready ? '已确认可供 Bot 取用' : '已撤回为待整理微调'));
        }).catch(function (err) {
          state.busyId = '';
          ctx.render();
          ctx.toast('更新失败：' + ((err && err.message) || ''));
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
      case 'adf-copy-mat': {
        var mCopy = findMaterial(id);
        if (mCopy && ctx.copyText) {
          var txt = [
            mCopy.creativeCode ? ('【编号】' + mCopy.creativeCode) : '',
            mCopy.hook ? ('【开场钩子】' + mCopy.hook) : '',
            mCopy.primaryCopy ? ('【正文 / 脚本】\n' + mCopy.primaryCopy) : '',
            mCopy.headline ? ('【短标题】' + mCopy.headline) : '',
            mCopy.cta ? ('【CTA】' + mCopy.cta) : '',
            mCopy.landingPageUrl ? ('【落地页】' + mCopy.landingPageUrl) : ''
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
        ctx.api.saveAdAutomationSettings({
          landingPageTemplate: readVal('adf_set_lp').trim(),
          defaultDailyBudget: readVal('adf_set_daily'),
          defaultTotalBudget: readVal('adf_set_total'),
          defaultTestDays: readVal('adf_set_days'),
          defaultBidStrategy: readVal('adf_set_bid'),
          defaultBidAmount: readVal('adf_set_bid_amt'),
          defaultTargetAudience: readVal('adf_set_aud').trim(),
          defaultTargetCpa: readVal('adf_set_cpa'),
          defaultTargetRoas: readVal('adf_set_roas'),
          defaultTargetCtr: readVal('adf_set_ctr'),
          defaultStopLossSpend: readVal('adf_set_stop'),
          defaultScaleRule: readVal('adf_set_scale').trim(),
          defaultPresetNote: readVal('adf_set_note').trim()
        }).then(function (res) {
          applyBootstrap(res);
          ctx.render();
          ctx.toast('已保存默认投放预设模板');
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
            spend: Number(readVal('adf_mm_spend')) || 0,
            impressions: Number(readVal('adf_mm_imp')) || 0,
            clicks: Number(readVal('adf_mm_clk')) || 0,
            ordersCount: Number(readVal('adf_mm_ord')) || 0,
            purchaseValue: Number(readVal('adf_mm_rev')) || 0,
            metaAdId: readVal('adf_mm_adid').trim(),
            metaCampaignId: readVal('adf_mm_cid').trim()
          }]
        }).then(function (res) {
          applyBootstrap(res);
          ctx.closeModal();
          ctx.render();
          ctx.toast('已记录该条素材的回传广告数据');
        }).catch(function (err) { ctx.toast('录入失败：' + ((err && err.message) || '')); });
        return true;
      }
      case 'adf-sim-fetch': {
        var matIdFetch = readVal('adf_sim_mat');
        ctx.api.simulateAdBot({ action: 'bot_fetch', materialId: matIdFetch }).then(function (res) {
          applyBootstrap(res);
          ctx.render();
          ctx.toast('联调成功：已模拟 Bot 取用并记录回执');
        }).catch(function (err) { ctx.toast('联调失败：' + ((err && err.message) || '')); });
        return true;
      }
      case 'adf-sim-metrics': {
        var matIdMet = readVal('adf_sim_mat');
        ctx.api.simulateAdBot({ action: 'push_material_metrics', materialId: matIdMet }).then(function (res) {
          applyBootstrap(res);
          state.tab = 'metrics';
          state.metricsView = 'material';
          ctx.render();
          ctx.toast('联调成功：已按素材回传测试广告数据');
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
      if (t.checked) {
        (state.materials || []).forEach(function (m) { state.presetSelected[m.id] = true; });
      } else {
        state.presetSelected = {};
      }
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
    return false;
  }

  function handleInput(t) {
    if (!t) return false;
    // 在预设弹窗中：日预算 & 周期天数联动计算总预算（仅当两者均为正数时）
    if (t.id === 'adf_pr_daily' || t.id === 'adf_pr_days') {
      var dEl = document.getElementById('adf_pr_daily');
      var daysEl = document.getElementById('adf_pr_days');
      var totEl = document.getElementById('adf_pr_total');
      if (dEl && daysEl && totEl && dEl.value.trim() && daysEl.value.trim()) {
        var d = Number(dEl.value);
        var days = Number(daysEl.value);
        if (Number.isFinite(d) && d > 0 && Number.isFinite(days) && days > 0) {
          totEl.value = String(Math.round(d * days));
        }
      }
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
