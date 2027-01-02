/* ==========================================================
   逛逛海淘 / 逛逛运动 · 蜗牛pro「广告自动化流转」
   目标流程：接收「商品测试」已确认素材 → 逐条筛选确认 → 选定投放形式 → 生成成品包 → 预检抽检与建广告 → 拍板投放 → 数据回传
   ========================================================== */
(function () {
  'use strict';

  var ctx = null;
  var alertPollTimer = null;

  var STATUS_META = {
    pending_review: { label: '待检', cls: 'tag-gray', badgeCls: 'st-pending' },
    ready: { label: '可投放', cls: 'tag-ok', badgeCls: 'st-ready' },
    ad_created: { label: '已建广告', cls: 'tag-warn', badgeCls: 'st-created' },
    delivering: { label: '投放中', cls: 'tag-blue', badgeCls: 'st-live' },
    paused_void: { label: '已暂停 / 作废', cls: 'tag-danger', badgeCls: 'st-dead' }
  };

  var SUB_STATUS_META = {
    awaiting_precheck: { label: '待预检', cls: 'tag-gray' },
    precheck_failed: { label: '预检未过', cls: 'tag-danger' },
    awaiting_sampling: { label: '待抽检', cls: 'tag-warn' },
    sampling_rejected: { label: '抽检驳回', cls: 'tag-danger' },
    ready: { label: '可投放', cls: 'tag-ok' },
    ad_created: { label: '已建广告', cls: 'tag-warn' },
    delivering: { label: '投放中', cls: 'tag-blue' },
    paused_void: { label: '已暂停 / 作废', cls: 'tag-danger' }
  };

  var BID_STRATEGY_LABELS = {
    lowest_cost: '最低单次成效 (Lowest Cost)',
    cost_cap: '成本上限 (Cost Cap)',
    roas_goal: '目标 ROAS 出价'
  };

  var PERF_TIER_META = {
    '': { label: '未评级', cls: 'tag-gray' },
    preferred: { label: '优选备投', cls: 'tag-blue' },
    hero: { label: '主推优选', cls: 'tag-purple' }
  };

  var FORMAT_META = {
    image: {
      optNo: '1',
      label: '投图',
      pkgLabel: '图片成品包（3 张）',
      desc: '生成 4:5 / 1:1 / 9:16 独立构图三比例繁中成品图，不生成视频'
    },
    video: {
      optNo: '2',
      label: '投视频',
      pkgLabel: '视频成品包（视频+封面）',
      desc: '生成 9:16 竖版成品视频 + 封面（1080×1920，含字幕/旁白/官方 LOGO）'
    },
    both: {
      optNo: '3',
      label: '图和视频都投',
      pkgLabel: '图 + 视频双成品包（5 件）',
      desc: '三比例成品静图与 9:16 成品视频一并产出，覆盖全部主流版位'
    }
  };

  var CHANNEL_LABELS = {
    meta_fb: 'Facebook',
    meta_ig: 'Instagram',
    tiktok: 'TikTok',
    google_pmax: 'Google Ads',
    line_lap: 'LINE LAP'
  };

  var CREATIVE_TYPE_LABELS = {
    image_ad: '图文单图',
    carousel: '轮播多图',
    short_video: '短视频脚本',
    ugc_review: 'UGC 种草'
  };

  // 与「商品测试」保持一致的三档候选素材状态（优选备投/主推优选在投放数据回路根据实际投放结果标记）
  var CR_STATUS_LABELS = {
    approved: { label: '可用', cls: 'tag-ok' },
    draft: { label: '待确认', cls: 'tag-gray' },
    rejected: { label: '淘汰', cls: 'tag-danger' },
    testing: { label: '可用', cls: 'tag-ok' },
    winner: { label: '可用', cls: 'tag-ok' }
  };

  var ALERT_TYPE_LABELS = {
    AD_DISAPPROVED: 'Meta 广告被拒审',
    OUT_OF_STOCK: '产品缺货当场报警',
    OFF_SHELF: '产品下架报警',
    PRICE_MISMATCH: '站内改价偏离预警',
    NON_PAUSED_AD: '严重违规：非暂停建广告',
    INSPECT_CIRCUIT_BREAK: '比例与分辨率检查失败',
    ASPECT_RESOLUTION_FAILED: '比例与分辨率检查失败'
  };

  var state = {
    loaded: false,
    loading: false,
    generatingPid: 0,
    generateErrors: {}, // pid -> { message, inspectReport }
    focusedPid: 0,
    activeTab: 'intake', // 'intake' | 'packages' | 'boss' | 'metrics' | 'alerts' | 'config'
    pkgStatusFilter: 'all',
    kw: '',
    summary: {
      enrolledProductCount: 0,
      readinessPassedCount: 0,
      packageCount: 0,
      pendingReviewCount: 0,
      awaitingPrecheckCount: 0,
      precheckFailedCount: 0,
      awaitingSamplingCount: 0,
      samplingRejectedCount: 0,
      readyCount: 0,
      adCreatedCount: 0,
      deliveringCount: 0,
      pausedVoidCount: 0,
      openAlertCount: 0,
      criticalAlertCount: 0,
      totalSpend: 0,
      totalRevenue: 0,
      totalOrders: 0,
      overallRoas: 0
    },
    settings: {
      samplingMode: 'full_100',
      samplingRate: 1.0,
      landingPageTemplate: 'https://shop.guangguang.tw/product/{product_id}',
      defaultBrandLogoKey: 'default',
      bannedWords: [],
      unconfirmedPromises: [],
      customBannedWords: [],
      customUnconfirmedPromises: [],
      confirmedPromisesWhitelist: []
    },
    mediaCaps: null,
    openApiConfig: null,
    meta: {},
    flowProducts: [],
    packages: [],
    samplingBatches: [],
    approvalCommands: [],
    alerts: [],
    openAlertsQuick: [],
    productPerformance: [],
    // 步骤 1 卡片内「本次留用」勾选草稿与展开态
    cardCreativeDrafts: {}, // pid -> { cid: true }
    editingCreativesPid: {}, // pid -> true
    expandedCopyIds: {}, // crId -> true
    // 步骤 2 批次抽检中单独勾选待驳回的不合格包
    batchRejectChecked: {}, // batchId -> { pkgId: true }
    // 从商品测试补送已确认素材选择页状态（严格只看已确认可用素材）
    testSources: {
      sets: [],
      candidates: [],
      totalCreativesCount: 0,
      confirmedCreativesCount: 0,
      unextractedConfirmedCount: 0,
      withCreativesProductCount: 0,
      emptyProductCount: 0
    },
    pickerOnlyPid: 0,
    pickerSetId: 'all',
    pickerTypeFilter: 'all',
    pickerHideExtracted: false,
    pickerShowEmptyProducts: false,
    pickerActivePid: 0, // 左侧当前选中商品 ID（0 表示同屏浏览全部匹配商品）
    pickerKw: '',
    pickerSelectedCreatives: {},
    pickerLoading: false,
    devSandboxSimPkgId: ''
  };

  function esc(s) {
    return ctx && ctx.esc ? ctx.esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function ico(name, sz) {
    return ctx && ctx.ico ? ctx.ico(name, sz) : '';
  }

  function fmtNum(n) {
    var v = Number(n) || 0;
    return v.toLocaleString('en-US');
  }

  function parseCodeNum(code) {
    var m = String(code || '').match(/(\d+)/);
    return m ? Number(m[1]) : 999999;
  }

  function sortCreativesByCode(list) {
    return (Array.isArray(list) ? list.slice() : []).sort(function (a, b) {
      var na = parseCodeNum(a && a.code);
      var nb = parseCodeNum(b && b.code);
      if (na !== nb) return na - nb;
      return String((a && a.code) || '').localeCompare(String((b && b.code) || ''));
    });
  }

  function isConfirmedStatus(st) {
    return st === 'approved' || st === 'testing' || st === 'winner';
  }

  function isSelfNav() {
    if (!ctx) return false;
    if (typeof ctx.isAdAutomationNav === 'function') return ctx.isAdAutomationNav();
    return false;
  }

  function syncCardDraftsFromFlowProducts(flowProducts) {
    (flowProducts || []).forEach(function (fp) {
      var pid = Number(fp.productId);
      var validMap = {};
      (fp.extractedCreatives || []).forEach(function (c) { validMap[String(c.id)] = true; });
      var confirmed = Array.isArray(fp.confirmedCreativeIds) && fp.confirmedCreativeIds.length
        ? fp.confirmedCreativeIds
        : (fp.extractedCreatives || []).map(function (c) { return String(c.id); });
      var nextDraft = {};
      confirmed.forEach(function (cid) {
        if (validMap[String(cid)]) nextDraft[String(cid)] = true;
      });
      if (!Object.keys(nextDraft).length) {
        (fp.extractedCreatives || []).forEach(function (c) { nextDraft[String(c.id)] = true; });
      }
      state.cardCreativeDrafts[pid] = nextDraft;
    });
  }

  function getCardDraftSelectedIds(item) {
    var pid = Number(item.productId);
    var draft = state.cardCreativeDrafts[pid];
    if (!draft) {
      syncCardDraftsFromFlowProducts([item]);
      draft = state.cardCreativeDrafts[pid] || {};
    }
    return (item.extractedCreatives || [])
      .map(function (c) { return String(c.id); })
      .filter(function (id) { return Boolean(draft[id]); });
  }

  function recommendFormatForCreatives(creatives) {
    var list = Array.isArray(creatives) ? creatives : [];
    var hasVideo = list.some(function (c) { return c && (c.creativeType === 'short_video' || c.creativeType === 'ugc_review'); });
    var hasImage = list.some(function (c) { return c && (c.creativeType === 'image_ad' || c.creativeType === 'carousel'); });
    if (hasVideo && hasImage) return 'both';
    if (hasVideo) return 'video';
    return 'image';
  }

  function applyBootstrap(res) {
    if (!res) return;
    if (res.summary) state.summary = Object.assign({}, state.summary, res.summary);
    if (res.settings) state.settings = Object.assign({}, state.settings, res.settings);
    if (res.mediaCaps) state.mediaCaps = res.mediaCaps;
    if (res.openApiConfig) state.openApiConfig = res.openApiConfig;
    if (res.meta) state.meta = res.meta;
    if (res.testSources) state.testSources = res.testSources;
    if (Array.isArray(res.flowProducts)) {
      state.flowProducts = res.flowProducts;
      syncCardDraftsFromFlowProducts(res.flowProducts);
    }
    if (Array.isArray(res.packages)) state.packages = res.packages;
    if (Array.isArray(res.samplingBatches)) state.samplingBatches = res.samplingBatches;
    if (Array.isArray(res.approvalCommands)) state.approvalCommands = res.approvalCommands;
    if (Array.isArray(res.alerts)) {
      state.alerts = res.alerts;
      state.openAlertsQuick = res.alerts.filter(function (a) { return a.status === 'open'; });
    }
    if (Array.isArray(res.productPerformance)) state.productPerformance = res.productPerformance;
    state.loaded = true;
  }

  function fetchBootstrap(opts) {
    var o = opts || {};
    if (!ctx || !ctx.hasApi()) return Promise.resolve();
    if (!o.silent) {
      state.loading = true;
      if (isSelfNav()) ctx.render();
    }
    return ctx.api.getAdAutomationBootstrap().then(function (res) {
      state.loading = false;
      applyBootstrap(res);
      if (!o.silentRender) ctx.render();
      return res;
    }).catch(function (err) {
      state.loading = false;
      if (ctx.toast) ctx.toast('加载广告流转数据失败：' + (err.message || err), 'err');
      if (isSelfNav()) ctx.render();
    });
  }

  function pollOpenAlerts() {
    if (!ctx || !ctx.hasApi()) return;
    ctx.api.getOpenAdAlerts(20).then(function (res) {
      if (!res) return;
      var prevOpen = Number(state.summary.openAlertCount) || 0;
      var nextOpen = Number(res.openCount) || 0;
      state.summary.openAlertCount = nextOpen;
      state.summary.criticalAlertCount = Number(res.criticalCount) || 0;
      if (Array.isArray(res.alerts)) state.openAlertsQuick = res.alerts;
      if (nextOpen > prevOpen && res.alerts && res.alerts[0] && ctx.toast) {
        ctx.toast('【当场报警】' + res.alerts[0].title, 'err');
      }
      if (nextOpen !== prevOpen) ctx.render();
    }).catch(function () {});
  }

  function startAlertPolling() {
    if (alertPollTimer) clearInterval(alertPollTimer);
    setTimeout(pollOpenAlerts, 1800);
    alertPollTimer = setInterval(pollOpenAlerts, 25000);
  }

  /* ==========================================================
     Topbar & Header Renderers（连续 4 步主流程 + 独立报警/规则页签）
     ========================================================== */

  function renderTopLeft() {
    var s = state.summary;
    var bossWait = Number(s.adCreatedCount) || 0;
    var alertOpen = Number(s.openAlertCount) || 0;
    return '<div class="adm-top-l">' +
      '<h1>广告自动化流转</h1>' +
      '<span class="adm-top-sep"></span>' +
      '<div class="seg-group">' +
        '<button type="button" class="seg-btn' + (state.activeTab === 'intake' ? ' on' : '') + '" data-act="adf-tab" data-v="intake">① 本次留用与生成 <span class="cnt">' + fmtNum(s.enrolledProductCount) + '</span></button>' +
        '<button type="button" class="seg-btn' + (state.activeTab === 'packages' ? ' on' : '') + '" data-act="adf-tab" data-v="packages">② 预检与建广告 <span class="cnt">' + fmtNum(s.packageCount) + '</span></button>' +
        '<button type="button" class="seg-btn' + (state.activeTab === 'boss' ? ' on' : '') + (bossWait > 0 ? ' has-warn' : '') + '" data-act="adf-tab" data-v="boss">③ 拍板与投放 <span class="cnt">' + fmtNum(bossWait) + '</span></button>' +
        '<button type="button" class="seg-btn' + (state.activeTab === 'metrics' ? ' on' : '') + '" data-act="adf-tab" data-v="metrics">④ 投放数据回路</button>' +
      '</div>' +
      '<div class="seg-group" style="margin-left:6px">' +
        '<button type="button" class="seg-btn' + (state.activeTab === 'alerts' ? ' on' : '') + (alertOpen > 0 ? ' has-warn' : '') + '" data-act="adf-tab" data-v="alerts">实时报警' + (alertOpen > 0 ? ' <span class="cnt" style="background:#dc2626;color:#fff">' + alertOpen + '</span>' : '') + '</button>' +
        '<button type="button" class="seg-btn' + (state.activeTab === 'config' ? ' on' : '') + '" data-act="adf-tab" data-v="config">规则与接口</button>' +
      '</div>' +
    '</div>';
  }

  function renderTopRight() {
    var isViewer = ctx && ctx.isViewer();
    return '<div class="adm-top-r">' +
      '<button type="button" class="btn btn-primary btn-sm" data-act="adf-goto-ptest">前往商品测试送入素材 →</button>' +
      (!isViewer
        ? '<button type="button" class="btn btn-ghost btn-sm" data-act="adf-open-enroll" title="仅用于补送在商品测试已确认可用的素材">' + ico('plus', 'sm') + ' 补送已确认素材</button>'
        : '') +
      '<button type="button" class="btn btn-ghost btn-sm" data-act="adf-refresh">' + ico('refresh', 'sm') + ' 刷新</button>' +
    '</div>';
  }

  function renderEmergencyAlertStrip() {
    var openList = (state.alerts || []).filter(function (a) { return a.status === 'open'; });
    if (!openList.length && state.openAlertsQuick.length) openList = state.openAlertsQuick;
    if (!openList.length) return '';
    var isViewer = ctx && ctx.isViewer();
    return '<div class="adf-alert-strip">' +
      '<div class="adf-alert-strip-hd">' +
        '<span class="adf-pulse-dot"></span>' +
        '<strong>异常即时报警（共 ' + openList.length + ' 条待当场处理 · 不等日报）</strong>' +
        '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-tab" data-v="alerts">查看全部报警 →</button>' +
      '</div>' +
      '<div class="adf-alert-strip-list">' +
        openList.slice(0, 3).map(function (a) {
          return '<div class="adf-alert-strip-item">' +
            '<div class="adf-alert-main">' +
              '<span class="tag ' + (a.severity === 'critical' ? 'tag-danger' : 'tag-warn') + '">' + esc(ALERT_TYPE_LABELS[a.alertType] || a.alertType) + '</span>' +
              '<strong>' + esc(a.title) + '</strong>' +
              '<span class="pg-m">' + esc(a.detail) + '</span>' +
            '</div>' +
            (!isViewer
              ? '<div class="adf-alert-ops">' +
                  (a.packageId ? '<button type="button" class="btn btn-danger btn-xs" data-act="adf-alert-resolve" data-id="' + esc(a.id) + '" data-mode="pause_package">当场关停广告包</button>' : '') +
                  '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-alert-resolve" data-id="' + esc(a.id) + '" data-mode="mark_resolved">标记已处理</button>' +
                '</div>'
              : '') +
          '</div>';
        }).join('') +
      '</div>' +
    '</div>';
  }

  function renderStateMachineBar() {
    var s = state.summary;
    var nodes = [
      { key: 'awaiting_precheck', label: '待预检', cnt: s.awaitingPrecheckCount || 0, cls: '', hint: '尚未执行规则预检' },
      { key: 'precheck_failed', label: '预检未过', cnt: s.precheckFailedCount || 0, cls: (s.precheckFailedCount > 0 ? 'is-dead' : ''), hint: '命中违规需修正' },
      { key: 'awaiting_sampling', label: '待抽检', cnt: s.awaitingSamplingCount || 0, cls: '', hint: (s.samplingRejectedCount > 0 ? ('另有 ' + s.samplingRejectedCount + ' 包抽检驳回') : '稳定期批次抽检') },
      { key: 'ready', label: '可投放', cnt: s.readyCount, cls: 'is-ready', hint: 'Bot 领取 → 建广告 → 回填' },
      { key: 'ad_created', label: '已建广告', cnt: s.adCreatedCount, cls: 'is-boss', hint: '暂停态待拍板' },
      { key: 'delivering', label: '投放中', cnt: s.deliveringCount, cls: 'is-live', hint: '按产品 ID 回传' },
      { key: 'paused_void', label: '已暂停 / 作废', cnt: s.pausedVoidCount, cls: 'is-dead' }
    ];
    var insight = state.meta && state.meta.closedLoopInsight;
    return '<div class="adf-sm-card">' +
      '<div class="adf-sm-top">' +
        '<div>' +
          '<span class="adf-sm-title">成品包流转总览</span>' +
          '<span class="pg-m" style="margin-left:10px">商品测试标「可用」送入 → 本次留用 → 选形式并核验商品建档生成成品包 → 预检放行 → 拍板投放</span>' +
        '</div>' +
        (insight ? '<span class="tag tag-ok">↺ ' + esc(insight.message) + '</span>' : '') +
      '</div>' +
      '<div class="adf-sm-track">' +
        nodes.map(function (n, idx) {
          var active = state.activeTab === 'packages' && state.pkgStatusFilter === n.key;
          return (idx > 0 ? '<span class="adf-sm-arr">→</span>' : '') +
            '<button type="button" class="adf-sm-node ' + n.cls + (active ? ' is-selected' : '') + '" data-act="adf-jump-status" data-status="' + n.key + '">' +
              '<span class="adf-sm-lbl">' + esc(n.label) + '</span>' +
              '<span class="adf-sm-cnt tnum">' + fmtNum(n.cnt) + '</span>' +
              (n.hint ? '<span class="adf-sm-sub">' + esc(n.hint) + '</span>' : '') +
            '</button>';
        }).join('') +
      '</div>' +
    '</div>';
  }

  /* ==========================================================
     步骤 1（① 本次留用与生成）：默认保留已确认素材（仅剔除这次不投的）→ 选定投放形式 → 核验 7 项建档后生成成品包
     ========================================================== */

  function renderFlowProductCard(item, isViewer) {
    var pid = Number(item.productId);
    var r = item.readiness || { passed: false, passedCount: 0, totalChecks: 7, checks: [] };
    var totalArchChecks = Number(r.totalChecks) || 7;
    var isGenerating = state.generatingPid === pid;
    var latestPkg = item.latestPackage;
    var allCrs = sortCreativesByCode(item.extractedCreatives || []);
    var selectedIds = getCardDraftSelectedIds(item);
    var selectedSet = {};
    selectedIds.forEach(function (id) { selectedSet[id] = true; });
    var confirmedCrs = allCrs.filter(function (c) { return Boolean(selectedSet[String(c.id)]); });

    // 商品测试已确认「可用」的素材默认全部留用；仅当操作人主动展开调整剔除时显示完整列表
    var isEditingKeep = Boolean(state.editingCreativesPid[pid]) || allCrs.length === 0;
    var hasRetained = confirmedCrs.length > 0;
    var curFmt = item.deliveryFormat || '';
    var recFmt = recommendFormatForCreatives(confirmedCrs.length ? confirmedCrs : allCrs);
    var recMeta = FORMAT_META[recFmt] || FORMAT_META.image;

    var step1Cls = hasRetained ? (isEditingKeep ? 'is-active' : 'is-done') : 'is-active';
    var step2Cls = !hasRetained ? 'is-locked' : (curFmt ? 'is-done' : 'is-active');
    var step3Cls = (hasRetained && curFmt) ? 'is-active' : 'is-locked';

    // Stage 1 Body: 本次留用（默认已全部保留，点击「调整本次留用」可剔除本次不投的素材）
    var step1Html = '';
    if (isEditingKeep) {
      step1Html = '<div class="adf-stage-panel is-active">' +
        '<div class="adf-stage-hd">' +
          '<div>' +
            '<span class="adf-stage-num">1</span>' +
            '<strong>本次留用素材（默认保留已确认素材，取消勾选即剔除这次不投的）</strong>' +
          '</div>' +
          (!isViewer
            ? '<div style="display:flex;gap:6px;align-items:center">' +
                '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-card-select-all" data-pid="' + pid + '">全部留用 (' + allCrs.length + ')</button>' +
                '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-pick-prod-creatives" data-pid="' + pid + '">+ 补送已确认素材</button>' +
              '</div>'
            : '') +
        '</div>' +
        (allCrs.length
          ? '<div class="adf-cr-screen-list">' +
              allCrs.map(function (cr) {
                var cid = String(cr.id);
                var checked = Boolean(selectedSet[cid]);
                var csm = CR_STATUS_LABELS[cr.status] || CR_STATUS_LABELS.approved;
                var imgSrc = cr.effectiveImageUrl || cr.imageUrl || item.originImageUrl || '../image/placeholder.png';
                var hasDedImg = Boolean(cr.hasDedicatedImage || cr.imageUrl);
                var isExpanded = Boolean(state.expandedCopyIds[cid]);
                var copyText = String(cr.primaryCopy || '').trim();
                var needExpandToggle = copyText.length > 130;

                return '<div class="adf-cr-screen-card' + (checked ? ' is-checked' : ' is-excluded') + '">' +
                  '<div class="adf-cr-screen-media">' +
                    '<img src="' + esc(imgSrc) + '" alt="' + esc(cr.code) + '" data-act="zoom-look" data-url="' + esc(imgSrc) + '" data-key="' + esc(cr.code) + '" data-title="' + esc(cr.code + ' · ' + (cr.title || '')) + '" title="点击放大查看高清图">' +
                    '<span class="adf-cr-img-tag ' + (hasDedImg ? 'is-ded' : 'is-orig') + '">' + (hasDedImg ? '候选配图' : '商品主图') + '</span>' +
                  '</div>' +
                  '<div class="adf-cr-screen-main">' +
                    '<div class="adf-cr-screen-top">' +
                      '<label class="adf-cr-chk-lbl">' +
                        (!isViewer ? '<input type="checkbox" data-act="adf-card-cr-toggle" data-pid="' + pid + '" data-cid="' + esc(cid) + '"' + (checked ? ' checked' : '') + '>' : '') +
                        '<span class="adf-cr-code tnum">' + esc(cr.code) + '</span>' +
                        '<span class="adf-cr-state-pill ' + (checked ? 'is-keep' : 'is-drop') + '">' + (checked ? '本次留用' : '本次剔除') + '</span>' +
                      '</label>' +
                      '<div class="adf-cr-screen-tags">' +
                        '<span class="tag ' + csm.cls + '">' + esc(csm.label) + '</span>' +
                        '<span class="tag tag-blue">' + esc(CREATIVE_TYPE_LABELS[cr.creativeType] || cr.creativeTypeLabel || cr.creativeType) + '</span>' +
                        '<span class="tag tag-gray">' + esc(CHANNEL_LABELS[cr.targetChannel] || cr.targetChannel || 'Facebook') + '</span>' +
                        (!isViewer && allCrs.length > 1
                          ? '<button type="button" class="btn btn-ghost btn-xs" style="height:22px;padding:0 6px;color:var(--ink-3)" data-act="adf-remove-one-cr" data-pid="' + pid + '" data-cid="' + esc(cid) + '" title="从当前流转商品中移除该条素材">移除</button>'
                          : '') +
                      '</div>' +
                    '</div>' +
                    (cr.angle ? '<div class="adf-cr-angle">切入角度：<b>' + esc(cr.angle) + '</b>' + (cr.headline ? (' · 短标题：' + esc(cr.headline)) : '') + '</div>' : '') +
                    (cr.hook ? '<div class="adf-cr-hook"><span>钩子：</span>' + esc(cr.hook) + '</div>' : '') +
                    (copyText
                      ? '<div class="adf-cr-copy' + (isExpanded ? ' is-full' : '') + '">' + esc(copyText) + '</div>' +
                        (needExpandToggle
                          ? '<button type="button" class="adf-link-btn" data-act="adf-toggle-cr-copy" data-cid="' + esc(cid) + '">' + (isExpanded ? '收起正文 ▴' : '展开完整正文 ▾') + '</button>'
                          : '')
                      : '') +
                  '</div>' +
                '</div>';
              }).join('') +
            '</div>' +
            (!isViewer
              ? '<div class="adf-stage-ft">' +
                  '<span class="pg-m tnum">本次留用 <b>' + selectedIds.length + '</b> / ' + allCrs.length + ' 条素材</span>' +
                  '<div style="display:flex;gap:8px">' +
                    '<button type="button" class="btn btn-ghost btn-sm" data-act="adf-cancel-edit-creatives" data-pid="' + pid + '">取消</button>' +
                    '<button type="button" class="btn btn-primary btn-sm" data-act="adf-confirm-creatives" data-pid="' + pid + '"' + (!selectedIds.length ? ' disabled' : '') + '>保存本次留用 (' + selectedIds.length + ' 条)</button>' +
                  '</div>' +
                '</div>'
              : '')
          : '<div class="pg-m" style="padding:12px 0;color:var(--danger)">尚未选入已确认素材，请前往「商品测试」确认可用素材后送入，或点击上方「+ 补送已确认素材」。</div>') +
      '</div>';
    } else {
      step1Html = '<div class="adf-stage-done-bar">' +
        '<div class="adf-stage-done-l">' +
          '<span class="adf-done-check">✓</span>' +
          '<div class="adf-done-thumbs">' +
            confirmedCrs.slice(0, 4).map(function (cr) {
              var u = cr.effectiveImageUrl || cr.imageUrl || item.originImageUrl || '../image/placeholder.png';
              return '<img src="' + esc(u) + '" alt="' + esc(cr.code) + '" title="' + esc(cr.code + ' · ' + (cr.hook || cr.title || '')) + '" data-act="zoom-look" data-url="' + esc(u) + '" data-key="' + esc(cr.code) + '" data-title="' + esc(cr.code) + '">';
            }).join('') +
          '</div>' +
          '<div>' +
            '<div style="font-size:12.5px;font-weight:700;color:var(--ink)">本次留用 ' + confirmedCrs.length + ' 条素材（' + esc(confirmedCrs.map(function (c) { return c.code; }).join('、')) + '）</div>' +
            '<div class="pg-m">来自商品测试已确认「可用」候选素材 · 默认全部留用' + (allCrs.length > confirmedCrs.length ? (' · 已剔除 ' + (allCrs.length - confirmedCrs.length) + ' 条本次不投') : '') + '</div>' +
          '</div>' +
        '</div>' +
        (!isViewer
          ? '<div style="display:flex;gap:6px;align-items:center">' +
              '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-reopen-creatives" data-pid="' + pid + '">调整本次留用 / 剔除</button>' +
              '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-pick-prod-creatives" data-pid="' + pid + '">+ 补送素材</button>' +
            '</div>'
          : '') +
      '</div>';
    }

    // Stage 2 Body: Select Delivery Format (ALWAYS available once >=1 creative is retained — NOT blocked by 7-field archive!)
    var step2Html = '';
    if (hasRetained) {
      step2Html = '<div class="adf-stage-panel' + (!curFmt ? ' is-active' : '') + '">' +
        '<div class="adf-stage-hd">' +
          '<div>' +
            '<span class="adf-stage-num">' + (curFmt ? '✓' : '2') + '</span>' +
            '<strong>选定投放形式</strong>' +
            '<span class="tag tag-ok" style="margin-left:8px">按留用素材推荐：' + esc(recMeta.label) + '</span>' +
          '</div>' +
          '<span class="pg-m">选什么只生成什么，成品图与成品视频在下一步合成</span>' +
        '</div>' +
        '<div class="adf-format-choices">' +
          ['image', 'video', 'both'].map(function (fk) {
            var fm = FORMAT_META[fk];
            var on = curFmt === fk;
            var isRec = recFmt === fk;
            return '<button type="button" class="adf-fmt-btn' + (on ? ' on' : '') + '" data-act="adf-pick-format" data-pid="' + pid + '" data-fmt="' + fk + '"' + ((isViewer || isGenerating) ? ' disabled' : '') + '>' +
              '<span class="opt-no">' + fm.optNo + '</span>' +
              '<div class="opt-txt">' +
                '<strong>' + esc(fm.label) + (isRec ? ' <em class="adf-rec-chip">推荐</em>' : '') + '</strong>' +
                '<span>' + esc(fm.pkgLabel) + '</span>' +
              '</div>' +
            '</button>';
          }).join('') +
        '</div>' +
      '</div>';
    }

    // Stage 3 Body: Check 7-Field Product Archive right before Generating Finished Package
    var step3Html = '';
    if (hasRetained && curFmt) {
      var curFmtMeta = FORMAT_META[curFmt] || FORMAT_META.image;
      var genErr = state.generateErrors && state.generateErrors[pid];
      var genErrHtml = '';
      if (genErr && !isGenerating) {
        var rep = genErr.inspectReport || {};
        var failedList = Array.isArray(rep.failedItems) && rep.failedItems.length
          ? rep.failedItems
          : (Array.isArray(rep.checks) ? rep.checks.filter(function (c) { return c && !c.passed; }) : []);
        var failTag = rep.failureSummaryLabel || '比例与分辨率检查失败';
        genErrHtml = '<div class="adf-gen-err-box">' +
          '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
            '<span class="tag tag-danger">✕ ' + esc(failTag) + '</span>' +
            '<strong>未组装入包，请先修正比例或分辨率问题后再重试</strong>' +
          '</div>' +
          (failedList.length
            ? '<ul>' + failedList.map(function (it) {
                return '<li>' + esc(it.detail || it.label || '') + '</li>';
              }).join('') + '</ul>'
            : '<div style="margin-top:6px">' + esc(genErr.message || '') + '</div>') +
        '</div>';
      }

      var archPreGenHtml = '';
      if (!r.passed) {
        var missingLabels = (r.checks || []).filter(function (c) { return !c.passed; }).map(function (c) { return c.label + '（' + c.reason + '）'; });
        archPreGenHtml = '<div class="adf-arch-warn">' +
          '<div><strong>生成成品包前需补齐 7 项商品资料建档（当前 ' + r.passedCount + '/' + totalArchChecks + '）：</strong><span>' + esc(missingLabels.join('；')) + '</span></div>' +
          (!isViewer ? '<button type="button" class="btn btn-primary btn-xs" data-act="adf-edit-archive" data-pid="' + pid + '">去补齐 7 项商品资料</button>' : '') +
        '</div>';
      }

      step3Html = archPreGenHtml +
        '<div class="adf-stage-panel' + (r.passed ? ' is-active' : '') + ' adf-gen-panel">' +
          '<div class="adf-gen-panel-l">' +
            '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
              '<span class="adf-stage-num">3</span>' +
              '<strong>生成「' + esc(curFmtMeta.label) + '」成品包</strong>' +
              (r.passed
                ? '<span class="tag tag-ok">✓ 7 项商品建档齐套 (7/7)</span>'
                : '<span class="tag tag-warn">商品建档 ' + r.passedCount + '/' + totalArchChecks + ' 待补齐</span>') +
              '<span class="pg-m">' + esc(curFmtMeta.desc) + '</span>' +
            '</div>' +
            '<div class="pg-m" style="margin-top:3px">锁定落地页：<span class="tnum">' + esc(item.landingPageUrl || '未配置') + '</span></div>' +
          '</div>' +
          (!isViewer
            ? '<button type="button" class="btn btn-primary" data-act="adf-generate-pkg" data-pid="' + pid + '"' + ((isGenerating || !r.passed) ? ' disabled' : '') + (!r.passed ? ' title="请先补齐上方 7 项商品资料建档后再生成成品包"' : '') + '>' +
                (isGenerating
                  ? '正在合成成品并检查比例与分辨率…'
                  : ('生成「' + curFmtMeta.label + '」成品包 →')) +
              '</button>'
            : '') +
        '</div>' + genErrHtml;
    }

    var latestSubMeta = latestPkg
      ? (SUB_STATUS_META[latestPkg.subStatus] || STATUS_META[latestPkg.status] || STATUS_META.pending_review)
      : null;

    return '<div class="adf-flow-card' + (state.focusedPid === pid ? ' is-focused' : '') + '" id="adf_flow_card_' + pid + '">' +
      '<div class="adf-prod-hd">' +
        '<img class="adf-prod-thumb" src="' + esc(item.originImageUrl || '../image/placeholder.png') + '" alt="">' +
        '<div class="adf-prod-meta">' +
          '<div class="adf-prod-idrow">' +
            '<span class="adf-pid-pill tnum">产品 ID #' + pid + '</span>' +
            (item.sourceSetCode ? '<span class="tag tag-purple" title="' + esc(item.sourceSetName || '') + '">测试集 ' + esc(item.sourceSetCode) + '</span>' : '') +
            '<button type="button" class="tag ' + (r.passed ? 'tag-ok' : 'tag-warn') + '" style="cursor:pointer;border:0" data-act="adf-edit-archive" data-pid="' + pid + '" title="点击查看或补全 7 项商品资料建档（生成成品包前核验）">商品资料 ' + r.passedCount + '/' + totalArchChecks + '</button>' +
            (latestPkg ? '<button type="button" class="tag ' + latestSubMeta.cls + '" style="cursor:pointer;border:0" data-act="adf-open-pkg" data-id="' + esc(latestPkg.id) + '">最新包 ' + esc(latestPkg.packageCode) + ' · ' + esc(latestPkg.subStatusLabel || latestPkg.statusLabel) + ' ↗</button>' : '') +
          '</div>' +
          '<div class="adf-prod-title" title="' + esc(item.titleZhTw || item.rawTitle) + '">' + esc(item.titleZhTw || item.rawTitle) + '</div>' +
          '<div class="adf-prod-nums tnum">' +
            '<span>售价 <b>NT$' + fmtNum(item.sellPrice) + '</b></span>' +
            '<span>预估毛利 <b>' + item.grossMarginPct + '%</b></span>' +
            '<span class="' + (item.totalStock <= 0 ? 'txt-danger' : '') + '">库存 <b>' + fmtNum(item.totalStock) + ' 件</b></span>' +
          '</div>' +
        '</div>' +
        (!isViewer
          ? '<div style="display:flex;gap:6px;flex-shrink:0;align-items:center">' +
              '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-edit-archive" data-pid="' + pid + '">商品建档</button>' +
              '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-del-product" data-pid="' + pid + '" title="从流转台移除">移除</button>' +
            '</div>'
          : '') +
      '</div>' +

      '<div class="adf-card-stepper">' +
        '<div class="adf-cstep ' + step1Cls + '"><i>' + (hasRetained && !isEditingKeep ? '✓' : '1') + '</i><span>本次留用 (' + confirmedCrs.length + '条)</span></div>' +
        '<span class="adf-cstep-sep">→</span>' +
        '<div class="adf-cstep ' + step2Cls + '"><i>' + (curFmt ? '✓' : '2') + '</i><span>选投放形式' + (curFmt && FORMAT_META[curFmt] ? ('：' + FORMAT_META[curFmt].label) : '') + '</span></div>' +
        '<span class="adf-cstep-sep">→</span>' +
        '<div class="adf-cstep ' + step3Cls + '"><i>3</i><span>核验建档并生成成品包</span></div>' +
      '</div>' +

      step1Html +
      step2Html +
      step3Html +
    '</div>';
  }

  function renderIntakeView() {
    var list = state.flowProducts || [];
    var kw = String(state.kw || '').trim().toLowerCase();
    if (kw) {
      list = list.filter(function (p) {
        return String(p.productId).indexOf(kw) > -1
          || String(p.titleZhTw || '').toLowerCase().indexOf(kw) > -1
          || String(p.sourceSetCode || '').toLowerCase().indexOf(kw) > -1;
      });
    }
    var isViewer = ctx && ctx.isViewer();
    var ts = state.testSources || {};
    var unextractedConfirmed = Number(ts.unextractedConfirmedCount) || 0;
    var totalConfirmed = Number(ts.confirmedCreativesCount) || 0;

    var toolbar = '<div class="adf-sec-bar">' +
      '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">' +
        '<strong>步骤 1 · 本次留用 → 选定投放形式 → 生成成品包（' + list.length + ' 款）</strong>' +
        '<span class="pg-m">主路径由「商品测试」标为「可用」后送入；默认保留已确认素材，可按需剔除这次不投的</span>' +
        (unextractedConfirmed > 0
          ? '<span class="tag tag-purple">商品测试还有 ' + unextractedConfirmed + ' 条已确认可用素材未送入</span>'
          : '') +
      '</div>' +
      '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
        (ctx && ctx.renderSearchBox ? ctx.renderSearchBox('adf_kw', state.kw, '搜产品 ID / 繁中名称 / 测试集号…', 230) : '') +
      '</div>' +
    '</div>';

    if (!list.length) {
      return toolbar +
        '<div class="adf-empty">' +
          '<div class="adf-empty-title">当前暂无待处理的广告流转素材</div>' +
          '<p class="pg-m">请先在「商品测试」选商品、按渠道生成候选素材并标为「可用」，然后直接点击「送入广告流转」。' +
            (totalConfirmed > 0 ? ('（当前商品测试已有 ' + totalConfirmed + ' 条可用素材，也可点击右侧按钮补送）') : '') + '</p>' +
          (!isViewer
            ? '<div style="display:flex;gap:10px;justify-content:center;margin-top:12px">' +
                '<button type="button" class="btn btn-primary" data-act="adf-goto-ptest">前往「商品测试」送入可用素材 →</button>' +
                (totalConfirmed > 0
                  ? '<button type="button" class="btn btn-ghost" data-act="adf-open-enroll">' + ico('plus', 'sm') + ' 补送已确认素材 (' + totalConfirmed + ' 条)</button>'
                  : '') +
              '</div>'
            : '') +
        '</div>';
    }

    return toolbar + '<div class="adf-flow-list">' +
      list.map(function (item) {
        return renderFlowProductCard(item, isViewer);
      }).join('') +
    '</div>';
  }

  /* ==========================================================
     步骤 2（② 预检与建广告）：规则预检、批次抽检与 Bot 建广告三节点进度
     ========================================================== */

  function renderBotProgressHtml(p, compact) {
    var bp = p.botProgress || {
      stageKey: p.metaCampaignId ? 'completed' : (p.status === 'ready' ? 'wait_claim' : 'locked'),
      stopLabel: p.metaCampaignId ? ('Camp #' + p.metaCampaignId) : (p.status === 'ready' ? '停在：待领取' : '未解锁'),
      detail: '',
      nodes: [
        { key: 'claim', label: '领取', state: p.metaCampaignId ? 'done' : (p.status === 'ready' ? 'active' : 'todo') },
        { key: 'build', label: '建广告', state: p.metaCampaignId ? 'done' : 'todo' },
        { key: 'callback', label: '回填', state: p.metaCampaignId ? 'done' : 'todo' }
      ]
    };

    var nodesHtml = '<div class="adf-bot-nodes">' +
      (bp.nodes || []).map(function (n, idx) {
        var iconTxt = n.state === 'done' ? '✓' : (n.state === 'active' ? '●' : (n.state === 'warn' ? '!' : '○'));
        return (idx > 0 ? '<span class="adf-bot-arr">→</span>' : '') +
          '<span class="adf-bot-node is-' + esc(n.state) + '"><i>' + iconTxt + '</i>' + esc(n.label) + '</span>';
      }).join('') +
    '</div>';

    var stopCls = bp.stageKey === 'callback_timeout' ? 'is-warn'
      : (bp.stageKey === 'live' || bp.stageKey === 'completed' ? 'is-ok'
        : (bp.stageKey === 'locked' ? 'is-muted' : 'is-active'));

    return '<div class="adf-bot-prog' + (compact ? ' is-compact' : '') + '">' +
      nodesHtml +
      '<div class="adf-bot-stop ' + stopCls + '">' + esc(bp.stopLabel) + '</div>' +
      (bp.detail ? '<div class="adf-bot-detail" title="' + esc(bp.detail) + '">' + esc(bp.detail) + '</div>' : '') +
    '</div>';
  }

  function getPkgSubStatus(p) {
    if (p && p.subStatus && SUB_STATUS_META[p.subStatus]) return p.subStatus;
    if (!p || p.status !== 'pending_review') return (p && p.status) || 'awaiting_precheck';
    if (p.samplingStatus === 'rejected' || p.pipelineStage === 'sampling_rejected') return 'sampling_rejected';
    if (!p.precheckCheckedAt) return 'awaiting_precheck';
    if (!p.precheckPassed) return 'precheck_failed';
    return 'awaiting_sampling';
  }

  function renderPackagesView() {
    var pkgs = state.packages || [];
    var filter = state.pkgStatusFilter || 'all';
    var kw = String(state.kw || '').trim().toLowerCase();
    var isViewer = ctx && ctx.isViewer();
    var curMode = (state.settings && state.settings.samplingMode) || 'full_100';

    var precheckPassedWaitingSample = pkgs.filter(function (p) {
      return getPkgSubStatus(p) === 'awaiting_sampling';
    });
    var pendingBatches = (state.samplingBatches || []).filter(function (b) { return b.status === 'pending'; });

    var countByFilter = {
      awaiting_precheck: 0,
      precheck_failed: 0,
      awaiting_sampling: 0,
      sampling_rejected: 0,
      ready: 0,
      ad_created: 0,
      delivering: 0,
      paused_void: 0
    };
    pkgs.forEach(function (p) {
      var ss = getPkgSubStatus(p);
      if (countByFilter[ss] !== undefined) countByFilter[ss]++;
    });

    var filtered = pkgs.filter(function (p) {
      var ss = getPkgSubStatus(p);
      if (filter !== 'all') {
        if (filter === 'pending_review') {
          if (p.status !== 'pending_review') return false;
        } else if (ss !== filter && p.status !== filter) {
          return false;
        }
      }
      if (kw) {
        var hay = (p.packageCode + ' ' + p.productId + ' ' + p.titleZhTw + ' ' + p.metaCampaignId + ' ' + (p.sourceCreativeCodes || []).join(' ')).toLowerCase();
        if (hay.indexOf(kw) < 0) return false;
      }
      return true;
    });

    var samplingDesc = curMode === 'full_100'
      ? '当前为 <b>全检直通模式</b>：规则预检（禁用词 / 未确认承诺 / 站内实时比价 / LOGO 完整性）全部通过且无问题时，成品包<b>自动进入「可投放」</b>，无需额外人工批次放行；抽检仅用于切换为「稳定期抽检 (10%)」后按比例抽查。'
      : '当前为 <b>稳定期批次抽检 (10%)</b>：规则预检通过后进入「待抽检」，发起抽检批次核验样本并放行；抽检时支持仅驳回不合格的单个包，不影响同批其余合格包。当前待抽检：<b>' + precheckPassedWaitingSample.length + '</b> 包';

    var samplingBanner = '<div class="adf-batch-card">' +
      '<div class="adf-batch-l">' +
        '<div><strong>步骤 2 · 规则预检、抽检放行与 Bot 建广告跟踪</strong></div>' +
        '<div class="pg-m">' + samplingDesc + '</div>' +
      '</div>' +
      (!isViewer
        ? '<div class="adf-batch-r">' +
            '<div class="seg-group">' +
              '<button type="button" class="seg-btn' + (curMode === 'full_100' ? ' on' : '') + '" data-act="adf-set-sample-mode" data-v="full_100">全检直通 (预检通过直进可投放)</button>' +
              '<button type="button" class="seg-btn' + (curMode === 'stable_10' ? ' on' : '') + '" data-act="adf-set-sample-mode" data-v="stable_10">稳定期抽检 (10%)</button>' +
            '</div>' +
            ((curMode === 'stable_10' || precheckPassedWaitingSample.length > 0)
              ? '<button type="button" class="btn btn-primary btn-sm" data-act="adf-create-batch"' + (!precheckPassedWaitingSample.length ? ' disabled' : '') + '>生成抽检批次 (' + precheckPassedWaitingSample.length + ')</button>'
              : '') +
          '</div>'
        : '') +
    '</div>';

    var pendingBatchesHtml = pendingBatches.length
      ? '<div class="adf-pending-batches">' +
          pendingBatches.map(function (b) {
            var rejMap = (state.batchRejectChecked && state.batchRejectChecked[b.id]) || {};
            var batchPkgIds = Array.isArray(b.packageIds) ? b.packageIds : [];
            var sampledSet = {};
            (b.sampledPackageIds || []).forEach(function (sid) { sampledSet[sid] = true; });
            var checkedRejIds = batchPkgIds.filter(function (pid) { return Boolean(rejMap[pid]); });
            var passRemainCnt = batchPkgIds.length - checkedRejIds.length;

            var pkgChipsHtml = '<div class="adf-pbatch-pkgs">' +
              batchPkgIds.map(function (pkgId) {
                var hit = pkgs.find(function (x) { return x.id === pkgId; });
                var isRej = Boolean(rejMap[pkgId]);
                var isSampled = Boolean(sampledSet[pkgId]);
                return '<div class="adf-pbatch-pkg-chip' + (isRej ? ' is-rej' : '') + '">' +
                  (!isViewer
                    ? '<label class="adf-pbatch-chk" title="勾选表示此包抽检不合格，仅驳回此包">' +
                        '<input type="checkbox" data-act="adf-batch-rej-toggle" data-bid="' + esc(b.id) + '" data-pkg-id="' + esc(pkgId) + '"' + (isRej ? ' checked' : '') + '>' +
                        '<span>' + (isRej ? '标为不合格' : '合格') + '</span>' +
                      '</label>'
                    : '') +
                  '<button type="button" class="adf-link-btn tnum" data-act="adf-open-pkg" data-id="' + esc(pkgId) + '">' +
                    esc(hit ? (hit.packageCode + ' (#' + hit.productId + ')') : pkgId) +
                  '</button>' +
                  (isSampled ? '<span class="tag tag-purple" style="font-size:10px;padding:1px 5px">抽中样本</span>' : '') +
                '</div>';
              }).join('') +
            '</div>';

            return '<div class="adf-pbatch-item is-detailed">' +
              '<div class="adf-pbatch-hd">' +
                '<div>' +
                  '<span class="tag tag-purple">' + esc(b.batchCode) + '</span> ' +
                  '<strong>' + (b.samplingMode === 'full_100' ? '全检批次' : '稳定期批次抽检 (10%)') + '</strong> · ' +
                  '<span class="tnum">本批共 <b>' + batchPkgIds.length + '</b> 包，抽中核验 <b>' + b.sampledCount + '</b> 包</span>' +
                  '<span class="pg-m" style="margin-left:8px">（若个别包不合格，勾选对应包即可单独驳回，不连带影响同批合格包）</span>' +
                '</div>' +
                (!isViewer
                  ? '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
                      (passRemainCnt > 0
                        ? '<button type="button" class="btn btn-primary btn-xs" data-act="adf-review-batch" data-id="' + esc(b.id) + '" data-decision="approve">' +
                            (checkedRejIds.length > 0
                              ? ('✓ 放行其余 ' + passRemainCnt + ' 个合格包（并驳回勾选 ' + checkedRejIds.length + ' 个）')
                              : ('✓ 全部合格通过（' + passRemainCnt + ' 包）→ 解锁可投放')) +
                          '</button>'
                        : '') +
                      (checkedRejIds.length > 0
                        ? '<button type="button" class="btn btn-danger btn-xs" data-act="adf-review-batch" data-id="' + esc(b.id) + '" data-decision="reject_selected">✕ 仅驳回已勾选 ' + checkedRejIds.length + ' 个包</button>'
                        : '') +
                    '</div>'
                  : '') +
              '</div>' +
              pkgChipsHtml +
            '</div>';
          }).join('') +
        '</div>'
      : '';

    var filterDefs = [
      ['all', '全部 (' + pkgs.length + ')'],
      ['awaiting_precheck', '待预检 (' + countByFilter.awaiting_precheck + ')'],
      ['precheck_failed', '预检未过 (' + countByFilter.precheck_failed + ')'],
      ['awaiting_sampling', '待抽检 (' + countByFilter.awaiting_sampling + ')'],
      ['sampling_rejected', '抽检驳回 (' + countByFilter.sampling_rejected + ')'],
      ['ready', '可投放 (' + countByFilter.ready + ')'],
      ['ad_created', '已建广告 (' + countByFilter.ad_created + ')'],
      ['delivering', '投放中 (' + countByFilter.delivering + ')'],
      ['paused_void', '已暂停/作废 (' + countByFilter.paused_void + ')']
    ];

    var filterBar = '<div class="adf-sec-bar">' +
      '<div class="seg-group" style="flex-wrap:wrap">' +
        filterDefs.map(function (pair) {
          return '<button type="button" class="seg-btn' + (filter === pair[0] ? ' on' : '') + '" data-act="adf-pkg-filter" data-v="' + pair[0] + '">' + pair[1] + '</button>';
        }).join('') +
      '</div>' +
      (ctx && ctx.renderSearchBox ? ctx.renderSearchBox('adf_pkg_kw', state.kw, '搜包号 / 产品 ID / 素材编号 / Meta ID…', 240) : '') +
    '</div>';

    if (!filtered.length) {
      return samplingBanner + pendingBatchesHtml + filterBar +
        '<div class="adf-empty"><div class="adf-empty-title">当前筛选下暂无成品包</div><p class="pg-m">请先在「① 本次留用与生成」选定投放形式、核验商品建档并生成成品包。</p></div>';
    }

    return samplingBanner + pendingBatchesHtml + filterBar +
      '<div class="pg-tbl-wrap"><table class="adm-tbl">' +
        '<thead><tr>' +
          '<th>成品包号 / 产品 ID</th>' +
          '<th>留用素材 & 交付内容</th>' +
          '<th>比例与分辨率检查</th>' +
          '<th>规则预检</th>' +
          '<th>当前状态</th>' +
          '<th>Bot 建广告进度（领取 → 建广告 → 回填）</th>' +
          '<th style="text-align:right">操作</th>' +
        '</tr></thead>' +
        '<tbody>' +
          filtered.map(function (p) {
            var ss = getPkgSubStatus(p);
            var ssm = SUB_STATUS_META[ss] || STATUS_META[p.status] || STATUS_META.pending_review;
            var crCodes = p.sourceCreativeCodes || [];
            var failReasonTag = (p.inspectReport && p.inspectReport.failureSummaryLabel) || '比例或分辨率不合格';
            var precheckTagHtml = !p.precheckCheckedAt
              ? '<span class="tag tag-gray">待执行预检</span>'
              : (p.precheckPassed
                ? '<span class="tag tag-ok">✓ 预检通过</span>'
                : '<span class="tag tag-danger">未通过 · ' + p.precheckIssues.length + ' 项问题</span>');

            return '<tr>' +
              '<td>' +
                '<div style="display:flex;align-items:center;gap:10px">' +
                  '<img src="' + esc(p.originImageUrl || '../image/placeholder.png') + '" style="width:42px;height:42px;border-radius:8px;object-fit:cover;border:1px solid var(--border)">' +
                  '<div>' +
                    '<div style="font-weight:700;color:var(--ink)" class="tnum">' + esc(p.packageCode) + ' <span class="adf-pid-inline">PID #' + p.productId + '</span></div>' +
                    '<div class="pg-m" style="max-width:210px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(p.titleZhTw) + ' · NT$' + fmtNum(p.priceSnapshot) + '</div>' +
                  '</div>' +
                '</div>' +
              '</td>' +
              '<td>' +
                '<div><strong>' + esc(p.packageTypeLabel) + '</strong>' + (p.sourceSetCode ? ' <span class="tag tag-purple">' + esc(p.sourceSetCode) + '</span>' : '') + '</div>' +
                '<div class="pg-m tnum">成品 ' + p.assets.length + ' 件 · 素材：' + esc(crCodes.length ? crCodes.slice(0, 4).join(', ') : (p.copyGroups.length + ' 组')) + '</div>' +
              '</td>' +
              '<td>' +
                (p.inspectPassed
                  ? '<span class="tag tag-ok">✓ 比例与分辨率合格</span>'
                  : '<span class="tag tag-danger">✕ ' + esc(failReasonTag) + '</span>') +
              '</td>' +
              '<td>' + precheckTagHtml + '</td>' +
              '<td><span class="tag ' + ssm.cls + '">' + esc(p.subStatusLabel || ssm.label) + '</span></td>' +
              '<td>' + renderBotProgressHtml(p, true) + '</td>' +
              '<td style="text-align:right;white-space:nowrap">' +
                '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-open-pkg" data-id="' + esc(p.id) + '">查看成品包</button>' +
                (!isViewer && p.status === 'ad_created'
                  ? ' <button type="button" class="btn btn-primary btn-xs" data-act="adf-jump-boss">去拍板 →</button>'
                  : '') +
              '</td>' +
            '</tr>';
          }).join('') +
        '</tbody>' +
      '</table></div>';
  }

  /* ==========================================================
     步骤 3（③ 拍板与投放）：后台拍板台（确认预算、出价、受众后启用投放）
     ========================================================== */

  function renderBossConsoleView() {
    var pkgs = state.packages || [];
    var awaitingBoss = pkgs.filter(function (p) { return p.status === 'ad_created'; });
    var livePkgs = pkgs.filter(function (p) { return p.status === 'delivering'; });
    var pendingCmds = (state.approvalCommands || []).filter(function (c) { return c.status === 'pending'; });
    var isViewer = ctx && ctx.isViewer();

    var headerHtml = '<div class="adf-boss-banner">' +
      '<div>' +
        '<h3>步骤 3 · 后台拍板台（确认预算、出价与受众 → 正式投放）</h3>' +
        '<p class="pg-m">Bot 在 Meta 建好的广告一律停在 <b>PAUSED（暂停状态）</b> 等待拍板；在此统一确认日预算、总预算上限、出价方式与目标受众，点击「确认拍板并启用」后才下发激活指令开跑。' +
        (pendingCmds.length ? (' 当前有 <b>' + pendingCmds.length + '</b> 条已拍板激活指令等待 Bot 同步回执。') : '') + '</p>' +
      '</div>' +
    '</div>';

    var awaitingHtml = !awaitingBoss.length
      ? '<div class="adf-empty" style="padding:28px"><div class="adf-empty-title">当前没有等待拍板的暂停广告包</div><p class="pg-m">当成品包在「② 预检与建广告」完成领取、Meta 建暂停广告并回填 ID 后，会自动出现在此拍板台。</p></div>'
      : '<div class="adf-boss-grid">' +
          awaitingBoss.map(function (p) {
            var suggestedDaily = p.suggestedDailyBudget || Math.max(300, Math.round((p.priceSnapshot * 2.2) / 50) * 50);
            var suggestedTotal = p.suggestedTotalBudget || '';
            var curBid = p.approvedBidStrategy || p.suggestedBidStrategy || 'lowest_cost';
            var curBidAmt = p.approvedBidAmount != null ? p.approvedBidAmount : (p.suggestedBidAmount != null ? p.suggestedBidAmount : '');
            var curAud = p.approvedTargetAudience || p.suggestedTargetAudience || '';
            var isQueued = p.pipelineStage === 'cmd_activate_queued';
            var coverAsset = p.assets.find(function (a) { return a.role === 'image_4x5' || a.role === 'video_cover_9x16' || a.mediaType === 'image'; });
            return '<div class="adf-boss-card">' +
              '<div class="adf-boss-card-top">' +
                '<img src="' + esc((coverAsset && coverAsset.assetUrl) || p.originImageUrl || '../image/placeholder.png') + '" class="adf-boss-preview" alt="">' +
                '<div style="flex:1;min-width:0">' +
                  '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
                    '<strong class="tnum">' + esc(p.packageCode) + '</strong>' +
                    '<span class="adf-pid-inline">产品 ID #' + p.productId + '</span>' +
                    (p.sourceSetCode ? '<span class="tag tag-purple">来源测试集 ' + esc(p.sourceSetCode) + '</span>' : '') +
                    '<span class="tag tag-warn">Meta 已建 · PAUSED 暂停待拍板</span>' +
                    (isQueued ? '<span class="tag tag-blue">已拍板 · 待 Bot 执行开启</span>' : '') +
                  '</div>' +
                  '<div style="font-weight:700;margin-top:4px">' + esc(p.titleZhTw) + '</div>' +
                  '<div class="pg-m tnum" style="margin-top:4px">售价 NT$' + fmtNum(p.priceSnapshot) + ' · 预估毛利 ' + p.grossMarginPct + '% · 保本 ROAS ' + p.breakevenRoas + ' · 现货库存 ' + fmtNum(p.liveStock != null ? p.liveStock : 0) + ' 件</div>' +
                  '<div class="pg-m tnum" style="margin-top:4px">Meta Campaign: <b>' + esc(p.metaCampaignId) + '</b> · 形式: <b>' + esc(p.packageTypeLabel) + '</b> · 选用素材: ' + esc((p.sourceCreativeCodes || []).join(', ') || '-') + '</div>' +
                  '<div style="margin-top:6px"><button type="button" class="btn btn-ghost btn-xs" data-act="adf-open-pkg" data-id="' + esc(p.id) + '">预览全部直投成品与繁中文案 →</button></div>' +
                '</div>' +
              '</div>' +
              (!isViewer
                ? '<div class="adf-boss-form adf-boss-form-v2">' +
                    '<div class="field"><label>拍板日预算 (NT$/日' + (p.suggestedDailyBudget ? ' · 历史参考 ' + p.suggestedDailyBudget : '') + ')</label><input class="inp tnum" type="number" min="100" step="50" id="boss_daily_' + esc(p.id) + '" value="' + esc(p.approvedDailyBudget || suggestedDaily) + '"></div>' +
                    '<div class="field"><label>总预算上限 (NT$ · 选填)</label><input class="inp tnum" type="number" min="100" step="100" id="boss_total_' + esc(p.id) + '" placeholder="不限或测试总预算" value="' + esc(p.approvedTotalBudget || suggestedTotal) + '"></div>' +
                    '<div class="field"><label>出价方式</label><select class="sel" id="boss_bid_' + esc(p.id) + '" style="width:100%">' +
                      Object.keys(BID_STRATEGY_LABELS).map(function (bk) {
                        return '<option value="' + bk + '"' + (curBid === bk ? ' selected' : '') + '>' + esc(BID_STRATEGY_LABELS[bk]) + '</option>';
                      }).join('') +
                    '</select></div>' +
                    '<div class="field"><label>出价上限 / 目标值（选填）</label><input class="inp tnum" type="number" min="0" step="0.1" id="boss_bid_amt_' + esc(p.id) + '" placeholder="如 Cost Cap NT$ 或目标 ROAS" value="' + esc(curBidAmt) + '"></div>' +
                    '<div class="field adf-boss-span2"><label>目标受众（年龄 / 地区 / 兴趣标签）</label><input class="inp" type="text" id="boss_aud_' + esc(p.id) + '" placeholder="如：台湾 22-45 岁女性 · 穿搭/运动/通勤兴趣" value="' + esc(curAud) + '"></div>' +
                    '<div class="field"><label>拍板备注（选填）</label><input class="inp" type="text" id="boss_note_' + esc(p.id) + '" placeholder="如：首批冷启动测款" value="' + esc(p.bossNote || '') + '"></div>' +
                    '<div class="adf-boss-btns">' +
                      '<button type="button" class="btn btn-primary" data-act="adf-boss-approve" data-id="' + esc(p.id) + '">✓ 确认拍板并启用</button>' +
                      '<button type="button" class="btn btn-danger btn-sm" data-act="adf-pkg-pause" data-id="' + esc(p.id) + '">作废</button>' +
                    '</div>' +
                  '</div>'
                : '') +
            '</div>';
          }).join('') +
        '</div>';

    var liveHtml = livePkgs.length
      ? '<div class="ai-cfg-card" style="margin-top:16px">' +
          '<div class="ai-cfg-hd"><h3>当前「投放中」成品包（' + livePkgs.length + '）</h3></div>' +
          '<div class="pg-tbl-wrap"><table class="adm-tbl"><thead><tr><th>包号 / 产品 ID</th><th>形式</th><th>拍板预算</th><th>出价与目标受众</th><th>拍板人 / 时间</th><th>累计花费 / 7日ROAS</th><th style="text-align:right">管控</th></tr></thead><tbody>' +
            livePkgs.map(function (p) {
              var bidLbl = BID_STRATEGY_LABELS[p.approvedBidStrategy] || '最低单次成效';
              return '<tr>' +
                '<td class="tnum"><b>' + esc(p.packageCode) + '</b> · PID #' + p.productId + '<div class="pg-m">' + esc(p.titleZhTw) + '</div></td>' +
                '<td>' + esc(p.packageTypeLabel) + '</td>' +
                '<td class="tnum"><b>NT$' + fmtNum(p.approvedDailyBudget || 0) + '/日</b>' + (p.approvedTotalBudget ? '<div class="pg-m">总上限 NT$' + fmtNum(p.approvedTotalBudget) + '</div>' : '') + '</td>' +
                '<td>' +
                  '<div style="font-size:12px;font-weight:600">' + esc(bidLbl) + (p.approvedBidAmount != null ? (' · ' + p.approvedBidAmount) : '') + '</div>' +
                  '<div class="pg-m" style="max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="' + esc(p.approvedTargetAudience || '未指定受众') + '">' + esc(p.approvedTargetAudience || '默认广泛受众') + '</div>' +
                '</td>' +
                '<td>' + esc(p.approvedBy || '管理员') + '<div class="pg-m">' + esc(p.approvedAt) + '</div></td>' +
                '<td class="tnum">NT$' + fmtNum(p.metrics.spend) + ' / <b>ROAS ' + p.metrics.roas7d + '</b> <span class="tag ' + (p.metrics.profitState === 'profitable' ? 'tag-ok' : (p.metrics.profitState === 'burning' ? 'tag-danger' : 'tag-gray')) + '">' + esc(p.metrics.profitLabel) + '</span></td>' +
                '<td style="text-align:right">' +
                  (!isViewer ? '<button type="button" class="btn btn-danger btn-xs" data-act="adf-pkg-pause" data-id="' + esc(p.id) + '">紧急暂停关停</button>' : '') +
                '</td>' +
              '</tr>';
            }).join('') +
          '</tbody></table></div>' +
        '</div>'
      : '';

    return headerHtml + awaitingHtml + liveHtml;
  }

  /* ==========================================================
     步骤 4（④ 投放数据回路）：按产品 ID 回传对账 + 考核目标 / 止损红线 / 放量规则 + 投放后优选/主推评级
     ========================================================== */

  function renderGoalPill(label, actualStr, targetStr, statusKey) {
    var cls = statusKey === 'met' ? 'is-ok' : (statusKey === 'missed' ? 'is-fail' : 'is-muted');
    var icoStr = statusKey === 'met' ? '✓ ' : (statusKey === 'missed' ? '✕ ' : '');
    return '<div class="adf-goal-pill ' + cls + ' tnum">' +
      '<span>' + icoStr + esc(label) + ' <b>' + esc(actualStr) + '</b></span>' +
      (targetStr ? '<em>' + esc(targetStr) + '</em>' : '') +
    '</div>';
  }

  function renderMetricsLoopView() {
    var s = state.summary;
    var rows = state.productPerformance || [];
    var insight = state.meta && state.meta.closedLoopInsight;
    var isViewer = ctx && ctx.isViewer();

    var kpis = '<div class="kpi-row" style="margin-bottom:14px">' +
      '<div class="kpi-cell"><div class="k-lbl">累计广告花费</div><div class="k-val tnum">NT$' + fmtNum(s.totalSpend) + '</div><div class="k-sub">按产品 ID 汇总</div></div>' +
      '<div class="kpi-cell"><div class="k-lbl">累计购买金额</div><div class="k-val tnum">NT$' + fmtNum(s.totalRevenue) + '</div><div class="k-sub">归因成交 ' + fmtNum(s.totalOrders) + ' 单</div></div>' +
      '<div class="kpi-cell"><div class="k-lbl">全局综合 ROAS</div><div class="k-val tnum">' + s.overallRoas + '</div><div class="k-sub">对账唯一主键：product_id</div></div>' +
      '<div class="kpi-cell"><div class="k-lbl">闭环形式反哺</div><div class="k-val" style="font-size:15px">' + (insight ? esc('优选：' + insight.recommendedFormatLabel + ' (ROAS ' + insight.avgRoas7d + ')') : '积累回传数据中') + '</div><div class="k-sub">指导下一轮选品与形式选择</div></div>' +
    '</div>';

    var bar = '<div class="adf-sec-bar">' +
      '<div><strong>步骤 4 · 产品级投放数据回路与考核 / 止损 / 放量对账</strong> <span class="pg-m">按产品 ID 对照 CPA / ROAS / CTR 目标、止损红线与放量规则，并根据实际投放结果标记「优选备投 / 主推优选」</span></div>' +
    '</div>';

    if (!rows.length) {
      return kpis + bar + '<div class="adf-empty"><div class="adf-empty-title">暂无投放数据与流转商品</div><p class="pg-m">当商品进入广告流转并由 Bot 调用 POST /api/external/ad-packages/metrics 按产品 ID 回传花费、曝光、点击、下单、购买金额与 7 日 ROAS 后，将在此处实时汇总并对照考核止损与放量规则。</p></div>';
    }

    return kpis + bar +
      '<div class="pg-tbl-wrap"><table class="adm-tbl">' +
        '<thead><tr>' +
          '<th>产品 ID & 投放评级</th>' +
          '<th>状态 / 成品包</th>' +
          '<th>花费 / 成交 / 购买金额</th>' +
          '<th>考核对照（CPA / ROAS / CTR）</th>' +
          '<th>止损与放量判定</th>' +
          '<th style="text-align:right">规则与评级</th>' +
        '</tr></thead>' +
        '<tbody>' +
          rows.map(function (r) {
            var gr = r.goalRules || {};
            var ge = r.goalEvaluation || {};
            var tierMeta = PERF_TIER_META[r.perfTier || ''] || PERF_TIER_META[''];
            var gradedCreatives = (r.creatives || []).filter(function (c) { return Boolean(c.perfTier); });

            var cpaActual = r.hasMetrics ? (r.cpa != null ? ('NT$' + r.cpa) : '0单') : '—';
            var roasActual = r.hasMetrics ? String(r.roas7d) : '—';
            var ctrActual = r.hasMetrics ? (r.ctrPct + '%') : '—';

            var actionBadge = !r.hasMetrics
              ? '<span class="tag tag-gray">待回传数据</span>'
              : (ge.stopLossHit
                ? '<span class="tag tag-danger">✕ 触碰止损线 · 建议止损</span>'
                : (ge.canScale
                  ? '<span class="tag tag-ok">✓ 达标可放量</span>'
                  : '<span class="tag tag-warn">观察调优</span>'));

            var profitTag = !r.hasMetrics
              ? ''
              : (r.isProfitable
                ? '<span class="tag tag-ok">赚钱 +NT$' + fmtNum(r.netProfitEst) + '</span>'
                : '<span class="tag tag-danger">烧钱 NT$' + fmtNum(r.netProfitEst) + '</span>');

            return '<tr>' +
              '<td>' +
                '<div style="display:flex;align-items:center;gap:10px">' +
                  '<img src="' + esc(r.imageUrl || '../image/placeholder.png') + '" style="width:40px;height:40px;border-radius:6px;object-fit:cover">' +
                  '<div>' +
                    '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
                      '<strong class="tnum">PID #' + r.productId + '</strong>' +
                      (r.perfTier ? '<span class="tag ' + tierMeta.cls + '">' + esc(tierMeta.label) + '</span>' : '') +
                    '</div>' +
                    '<div class="pg-m" style="max-width:190px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(r.titleZhTw) + '</div>' +
                    (gradedCreatives.length
                      ? '<div class="pg-m" style="margin-top:2px">' + gradedCreatives.map(function (c) {
                          return esc(c.code + ':' + (c.perfTierLabel || ''));
                        }).join(' · ') + '</div>'
                      : '') +
                  '</div>' +
                '</div>' +
              '</td>' +
              '<td>' +
                '<div><strong>' + esc(r.deliveryFormatLabel) + '</strong> · <span class="pg-m">' + esc(r.activeStatus) + '</span></div>' +
                '<div class="pg-m tnum">' + esc(r.packageCodes.join(', ') || '尚未生成包') + '</div>' +
              '</td>' +
              '<td class="tnum">' +
                (r.hasMetrics
                  ? '<div>花费 <b>NT$' + fmtNum(r.spend) + '</b> · ' + fmtNum(r.ordersCount) + ' 单</div>' +
                    '<div class="pg-m">购买 NT$' + fmtNum(r.purchaseValue) + ' · 曝光 ' + fmtNum(r.impressions) + ' / 点击 ' + fmtNum(r.clicks) + '</div>' +
                    '<div style="margin-top:4px">' + profitTag + '</div>'
                  : '<span class="pg-m">尚未回传投放数据</span>') +
              '</td>' +
              '<td>' +
                '<div class="adf-goal-stack">' +
                  renderGoalPill('ROAS', roasActual, gr.targetRoas ? ('目标 ≥ ' + gr.targetRoas) : ('保本 ' + r.breakevenRoas), ge.roasStatus) +
                  renderGoalPill('CPA', cpaActual, gr.targetCpa ? ('目标 ≤ NT$' + gr.targetCpa) : '未设目标', ge.cpaStatus) +
                  renderGoalPill('CTR', ctrActual, gr.targetCtr ? ('目标 ≥ ' + gr.targetCtr + '%') : '未设目标', ge.ctrStatus) +
                '</div>' +
              '</td>' +
              '<td>' +
                '<div>' + actionBadge + '</div>' +
                '<div class="pg-m tnum" style="margin-top:4px">' +
                  (gr.stopLossSpend ? ('止损线：NT$' + fmtNum(gr.stopLossSpend)) : '止损线：未设置') +
                '</div>' +
                (gr.scaleRule ? '<div class="pg-m" style="max-width:190px;white-space:normal" title="' + esc(gr.scaleRule) + '">放量：' + esc(gr.scaleRule) + '</div>' : '') +
              '</td>' +
              '<td style="text-align:right;white-space:nowrap">' +
                (!isViewer
                  ? '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-open-perf-rules" data-pid="' + r.productId + '">考核规则与评级</button>'
                  : '<span class="tag ' + tierMeta.cls + '">' + esc(tierMeta.label) + '</span>') +
              '</td>' +
            '</tr>';
          }).join('') +
        '</tbody>' +
      '</table></div>';
  }

  function openPerfRulesModal(pid) {
    var r = (state.productPerformance || []).find(function (x) { return Number(x.productId) === Number(pid); });
    if (!r || !ctx) return;
    var gr = r.goalRules || {};
    var crs = Array.isArray(r.creatives) ? r.creatives : [];

    var html = '<div class="modal-hd">' +
      '<div>' +
        '<h3>投放考核规则、止损放量与投放后评级 · PID #' + r.productId + '</h3>' +
        '<div class="pg-m">' + esc(r.titleZhTw) + ' · 售价 NT$' + fmtNum(r.sellPrice) + ' · 预估毛利 ' + r.grossMarginPct + '% · 保本 ROAS ' + r.breakevenRoas + '</div>' +
      '</div>' +
      '<button type="button" class="icon-btn" data-act="close-modal">✕</button>' +
    '</div>' +
    '<div class="modal-bd"><div class="stack">' +
      '<div class="form-grid-2">' +
        '<div class="f-row"><label>目标 CPA（NT$/单 · 低于此值达标）</label><input class="inp tnum" type="number" min="0" step="10" id="perf_cpa" placeholder="留空不限制" value="' + esc(gr.targetCpa != null ? gr.targetCpa : '') + '"></div>' +
        '<div class="f-row"><label>目标 7 日 ROAS（高于此值达标，保本 ' + r.breakevenRoas + '）</label><input class="inp tnum" type="number" min="0" step="0.1" id="perf_roas" placeholder="如：' + r.breakevenRoas + '" value="' + esc(gr.targetRoas != null ? gr.targetRoas : '') + '"></div>' +
      '</div>' +
      '<div class="form-grid-2">' +
        '<div class="f-row"><label>目标点击率 CTR（% · 高于此值达标）</label><input class="inp tnum" type="number" min="0" step="0.1" id="perf_ctr" placeholder="如：1.8" value="' + esc(gr.targetCtr != null ? gr.targetCtr : '') + '"></div>' +
        '<div class="f-row"><label>止损红线花费（NT$ · 达此花费未达标触发止损）</label><input class="inp tnum" type="number" min="0" step="50" id="perf_stop_loss" placeholder="如：1500" value="' + esc(gr.stopLossSpend != null ? gr.stopLossSpend : '') + '"></div>' +
      '</div>' +
      '<div class="f-row"><label>放量规则说明（选填）</label><input class="inp" id="perf_scale_rule" placeholder="如：连续 2 日 ROAS ≥ 2.5 且 CPA 达标，日预算递增 30%" value="' + esc(gr.scaleRule || '') + '"></div>' +
      '<div class="f-row"><label>产品投放后评级（根据实际回传投放结果标记）</label>' +
        '<select class="sel" id="perf_tier" style="width:100%">' +
          '<option value=""' + (!r.perfTier ? ' selected' : '') + '>未评级（常规投放）</option>' +
          '<option value="preferred"' + (r.perfTier === 'preferred' ? ' selected' : '') + '>优选备投（表现良好，可复投）</option>' +
          '<option value="hero"' + (r.perfTier === 'hero' ? ' selected' : '') + '>主推优选（跑量达标，重点放量）</option>' +
        '</select>' +
      '</div>' +
      (crs.length
        ? '<div class="f-row"><label>单条素材投放后评级（根据实际投放表现标记，同步回显至商品测试库）</label>' +
            '<div class="adf-perf-cr-list">' +
              crs.map(function (c) {
                return '<div class="adf-perf-cr-row">' +
                  '<div style="min-width:0;flex:1"><span class="tnum" style="font-weight:700">' + esc(c.code) + '</span> <span class="pg-m">' + esc(c.title) + '</span></div>' +
                  '<select class="sel" style="height:28px;width:130px" data-perf-cr-tier="' + esc(c.id) + '">' +
                    '<option value=""' + (!c.perfTier ? ' selected' : '') + '>未评级</option>' +
                    '<option value="preferred"' + (c.perfTier === 'preferred' ? ' selected' : '') + '>优选备投</option>' +
                    '<option value="hero"' + (c.perfTier === 'hero' ? ' selected' : '') + '>主推优选</option>' +
                  '</select>' +
                '</div>';
              }).join('') +
            '</div>' +
          '</div>'
        : '') +
    '</div></div>' +
    '<div class="modal-ft">' +
      '<button type="button" class="btn btn-ghost btn-sm" data-act="close-modal">取消</button>' +
      '<button type="button" class="btn btn-primary btn-sm" data-act="adf-save-perf-rules" data-pid="' + r.productId + '">保存规则与评级</button>' +
    '</div>';

    ctx.openModal(html, { wide: true });
  }

  /* ==========================================================
     实时报警页签（日常运营巡检与处置，无模拟按钮干扰）
     ========================================================== */

  function renderAlertsCenterView() {
    var list = state.alerts || [];
    var isViewer = ctx && ctx.isViewer();
    return '<div class="adf-sec-bar">' +
      '<div><strong>异常即时报警中心</strong> <span class="pg-m">广告被拒审、蜗牛购同步缺货/下架、价格异动当场触发，不等日报</span></div>' +
      (!isViewer
        ? '<div style="display:flex;gap:8px">' +
            '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-scan-stock">立即巡检在投产品站内库存与价格</button>' +
          '</div>'
        : '') +
    '</div>' +
    (!list.length
      ? '<div class="adf-empty"><div class="adf-empty-title">当前零异常报警</div><p class="pg-m">所有在投产品库存充足、价格一致且无 Meta 拒审上报。</p></div>'
      : '<div class="pg-tbl-wrap"><table class="adm-tbl">' +
          '<thead><tr><th>时间</th><th>报警类型</th><th>产品 ID / 包号</th><th>异常详情</th><th>状态</th><th style="text-align:right">当场处置</th></tr></thead>' +
          '<tbody>' +
            list.map(function (a) {
              var isOpen = a.status === 'open';
              return '<tr>' +
                '<td class="tnum pg-m">' + esc(a.createdAt) + '</td>' +
                '<td><span class="tag ' + (a.severity === 'critical' ? 'tag-danger' : 'tag-warn') + '">' + esc(ALERT_TYPE_LABELS[a.alertType] || a.alertType) + '</span></td>' +
                '<td class="tnum">' + (a.productId ? ('<b>PID #' + a.productId + '</b> ') : '') + (a.packageCode ? '<span class="pg-m">(' + esc(a.packageCode) + ')</span>' : '') + '</td>' +
                '<td><div style="font-weight:600">' + esc(a.title) + '</div><div class="pg-m">' + esc(a.detail) + '</div></td>' +
                '<td>' + (isOpen ? '<span class="tag tag-danger">待当场处理</span>' : '<span class="tag tag-ok">已处理 (' + esc(a.resolvedBy) + ')</span>') + '</td>' +
                '<td style="text-align:right;white-space:nowrap">' +
                  (isOpen && !isViewer
                    ? (a.packageId ? '<button type="button" class="btn btn-danger btn-xs" data-act="adf-alert-resolve" data-id="' + esc(a.id) + '" data-mode="pause_package">当场暂停广告包</button> ' : '') +
                      '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-alert-resolve" data-id="' + esc(a.id) + '" data-mode="mark_resolved">确认已处理</button>'
                    : '<span class="pg-m">' + esc(a.resolvedAt || '—') + '</span>') +
                '</td>' +
              '</tr>';
            }).join('') +
          '</tbody>' +
        '</table></div>');
  }

  /* ==========================================================
     规则与接口页签（含折叠式开发联调沙盒，移出所有日常页面模拟按钮）
     ========================================================== */

  function renderConfigAndGrokDocView() {
    var cfg = state.settings || {};
    var caps = state.mediaCaps || {};
    var oapi = state.openApiConfig || {};
    var isViewer = ctx && ctx.isViewer();
    var readyPkgs = (state.packages || []).filter(function (p) { return p.status === 'ready'; });
    var pendingCmds = (state.approvalCommands || []).filter(function (c) { return c.status === 'pending'; });
    var chosenSimPkgId = state.devSandboxSimPkgId || (readyPkgs[0] && readyPkgs[0].id) || '';

    return '<div class="stack">' +
      '<div class="ai-cfg-card">' +
        '<div class="ai-cfg-hd">' +
          '<div><h3>宿主媒体合成与接口环境状态</h3></div>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
            '<span class="tag ' + (caps.hasPillow ? 'tag-ok' : 'tag-danger') + '">Pillow 三比例合成: ' + (caps.hasPillow ? '已就绪' : '未安装') + '</span>' +
            '<span class="tag ' + (caps.hasFfmpeg ? 'tag-ok' : 'tag-danger') + '">FFmpeg 9:16视频合成: ' + (caps.hasFfmpeg ? '已就绪' : '未安装') + '</span>' +
            '<span class="tag ' + (caps.hasCjkFont ? 'tag-ok' : 'tag-warn') + '">Noto 繁中字库: ' + (caps.hasCjkFont ? '已就绪' : '默认回退') + '</span>' +
            '<span class="tag ' + (oapi.ready ? 'tag-ok' : 'tag-warn') + '">HMAC 开放接口: ' + (oapi.ready ? ('已启用 (' + esc(oapi.appKey) + ')') : '待前往系统管理启用') + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="ai-cfg-grid" style="margin-top:10px">' +
          '<div class="field span-2"><label>站内标准投放落地页模版（自动替换 {product_id}）</label><input class="inp" id="adcfg_landing_tpl" value="' + esc(cfg.landingPageTemplate || '') + '"></div>' +
          '<div class="field"><label>默认抽检策略（步骤 2）</label>' +
            '<select class="sel" id="adcfg_sample_mode" style="width:100%">' +
              '<option value="full_100"' + (cfg.samplingMode !== 'stable_10' ? ' selected' : '') + '>全检直通（规则预检通过自动可投放）</option>' +
              '<option value="stable_10"' + (cfg.samplingMode === 'stable_10' ? ' selected' : '') + '>质量稳定后批次抽检 (10%)</option>' +
            '</select>' +
          '</div>' +
          '<div class="field"><label>默认合成官方品牌 LOGO</label>' +
            '<select class="sel" id="adcfg_logo_key" style="width:100%">' +
              ((state.meta && state.meta.brandLogos) || [{ key: 'default', label: '逛逛精選' }]).map(function (b) {
                return '<option value="' + esc(b.key) + '"' + (cfg.defaultBrandLogoKey === b.key ? ' selected' : '') + '>' + esc(b.label) + '</option>';
              }).join('') +
            '</select>' +
          '</div>' +
          '<div class="field"><label>自定义补充广告禁用词（逗号或换行分隔）</label><textarea class="inp" rows="3" id="adcfg_banned">' + esc((cfg.customBannedWords || []).join('，')) + '</textarea><div class="hint">内置已含：100%根治、永久有效、全網第一、最便宜、醫療級療效等 ' + ((cfg.bannedWords || []).length) + ' 词</div></div>' +
          '<div class="field"><label>自定义未确认承诺词（逗号或换行分隔）</label><textarea class="inp" rows="3" id="adcfg_promises">' + esc((cfg.customUnconfirmedPromises || []).join('，')) + '</textarea><div class="hint">内置已含：終身保固、當日閃電必達、假一賠十等</div></div>' +
        '</div>' +
        (!isViewer ? '<div style="margin-top:12px"><button type="button" class="btn btn-primary btn-sm" data-act="adf-save-settings">保存流转与预检配置</button></div>' : '') +
      '</div>' +

      '<div class="ai-cfg-card">' +
        '<div class="ai-cfg-hd"><h3>Grok Bot HMAC-SHA256 对接接口规范（复用系统「对外开放接口」AppKey/AppSecret）</h3></div>' +
        '<div class="pg-tbl-wrap"><table class="adm-tbl">' +
          '<thead><tr><th>HTTP 方法 & 路径</th><th>执行时机与状态说明</th></tr></thead>' +
          '<tbody>' +
            '<tr><td class="tnum"><code>GET /api/external/ad-packages/ready</code></td><td>取包入口：<b>仅返回「可投放 (ready)」状态的成品包</b>，非此状态一律不可见。</td></tr>' +
            '<tr><td class="tnum"><code>POST /api/external/ad-packages/:id/claim</code></td><td>节点 1（领取）：加 15 分钟幂等锁，状态显示为「已领取 / 建广告中」。</td></tr>' +
            '<tr><td class="tnum"><code>POST /api/external/ad-packages/:id/progress</code></td><td>节点 2（建广告子进度）：上报 <code>building</code>（建广告中）或 <code>pending_callback</code>（已建待回填）。</td></tr>' +
            '<tr><td class="tnum"><code>POST /api/external/ad-packages/:id/meta-created</code></td><td>节点 3（回填）：回填 Meta Campaign/AdSet/Ad ID；<b>强制校验 effectiveStatus === "PAUSED"</b>，进入「已建广告」。</td></tr>' +
            '<tr><td class="tnum"><code>GET /api/external/ad-packages/commands</code></td><td>拉取后台拍板台确认的 <code>ACTIVATE</code>（含预算 / 出价方式 / 目标受众）或 <code>PAUSE</code> 指令。</td></tr>' +
            '<tr><td class="tnum"><code>POST /api/external/ad-packages/commands/:cmdId/ack</code></td><td>Bot 在 Meta 写入预算与出价受众开启后回执，状态切为「投放中」。</td></tr>' +
            '<tr><td class="tnum"><code>POST /api/external/ad-packages/metrics</code></td><td>按唯一 <code>productId</code> 回传花费、曝光、点击、下单、购买金额、7 日 ROAS，自动对照考核、止损与放量规则。</td></tr>' +
            '<tr><td class="tnum"><code>POST /api/external/ad-packages/alerts</code></td><td>异常即时回告（如 <code>AD_DISAPPROVED</code> 广告拒审），当场触发系统报警。</td></tr>' +
          '</tbody>' +
        '</table></div>' +
      '</div>' +

      (!isViewer
        ? '<details class="adf-dev-sandbox">' +
            '<summary>开发联调沙盒（仅接口联调自测使用，已移出日常操作界面）</summary>' +
            '<div class="adf-dev-sandbox-bd">' +
              '<div class="pg-m" style="margin-bottom:10px">以下工具仅供技术人员在未启动外部 Bot 进程时验证状态流转，日常运营无需操作：</div>' +
              '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
                '<select class="sel" id="adf_sandbox_pkg" style="height:30px;min-width:200px">' +
                  (readyPkgs.length
                    ? readyPkgs.map(function (rp) {
                        return '<option value="' + esc(rp.id) + '"' + (rp.id === chosenSimPkgId ? ' selected' : '') + '>' + esc(rp.packageCode + ' · PID #' + rp.productId) + '</option>';
                      }).join('')
                    : '<option value="">当前无「可投放」状态成品包</option>') +
                '</select>' +
                '<button type="button" class="btn btn-subtle btn-xs" data-act="adf-sim-claim-only"' + (!readyPkgs.length ? ' disabled' : '') + '>联调：仅领取（停在建广告中）</button>' +
                '<button type="button" class="btn btn-subtle btn-xs" data-act="adf-sim-pending-cb"' + (!readyPkgs.length ? ' disabled' : '') + '>联调：标记已建待回填</button>' +
                '<button type="button" class="btn btn-subtle btn-xs" data-act="adf-sim-grok-create"' + (!readyPkgs.length ? ' disabled' : '') + '>联调：完成回填暂停广告</button>' +
                '<button type="button" class="btn btn-subtle btn-xs" data-act="adf-sim-grok-ack"' + (!pendingCmds.length ? ' disabled' : '') + '>联调：回执拍板指令 (' + pendingCmds.length + ')</button>' +
                '<button type="button" class="btn btn-subtle btn-xs" data-act="adf-sim-push-metrics"' + (!state.packages.length ? ' disabled' : '') + '>联调：推送测试成效</button>' +
                '<button type="button" class="btn btn-subtle btn-xs" data-act="adf-sim-disapproved">联调：触发测试拒审报警</button>' +
              '</div>' +
            '</div>' +
          '</details>'
        : '') +
    '</div>';
  }

  function renderView() {
    if (!state.loaded && !state.loading && ctx && ctx.hasApi()) {
      fetchBootstrap({ silent: false });
    }
    if (state.loading && !state.loaded) {
      return ctx && ctx.renderTableSkeleton ? ctx.renderTableSkeleton(6) : '<div style="padding:32px">加载中…</div>';
    }
    var contentHtml = '';
    if (state.activeTab === 'packages') contentHtml = renderPackagesView();
    else if (state.activeTab === 'boss') contentHtml = renderBossConsoleView();
    else if (state.activeTab === 'metrics') contentHtml = renderMetricsLoopView();
    else if (state.activeTab === 'alerts') contentHtml = renderAlertsCenterView();
    else if (state.activeTab === 'config') contentHtml = renderConfigAndGrokDocView();
    else contentHtml = renderIntakeView();

    return '<div class="adf-wrap stack">' +
      renderEmergencyAlertStrip() +
      renderStateMachineBar() +
      contentHtml +
    '</div>';
  }

  /* ==========================================================
     宽屏左右分栏补送页：仅允许从「商品测试」补送已确认「可用」候选素材
     ========================================================== */

  function filterCreativeInPicker(cr) {
    if (!cr || !isConfirmedStatus(cr.status)) return false;
    if (state.pickerTypeFilter !== 'all' && cr.creativeType !== state.pickerTypeFilter) return false;
    if (state.pickerHideExtracted && cr.alreadyExtracted) return false;
    var kw = String(state.pickerKw || '').trim().toLowerCase();
    if (kw) {
      var hay = [cr.code, cr.title, cr.angle, cr.hook, cr.primaryCopy, cr.headline].join(' ').toLowerCase();
      if (hay.indexOf(kw) < 0) return false;
    }
    return true;
  }

  function computePickerViewData() {
    var ts = state.testSources || { sets: [], candidates: [] };
    var rawCandidates = Array.isArray(ts.candidates) ? ts.candidates : [];
    var setId = state.pickerSetId || 'all';
    var kw = String(state.pickerKw || '').trim().toLowerCase();

    var bySet = rawCandidates.filter(function (c) {
      if (state.pickerOnlyPid && Number(c.productId) !== Number(state.pickerOnlyPid)) return false;
      if (setId !== 'all' && String(c.setId) !== String(setId)) return false;
      if (kw) {
        var prodMatch = String(c.productId).indexOf(kw) > -1
          || String(c.title || '').toLowerCase().indexOf(kw) > -1
          || String(c.setCode || '').toLowerCase().indexOf(kw) > -1
          || String(c.setName || '').toLowerCase().indexOf(kw) > -1;
        var crMatch = (c.creatives || []).some(function (cr) {
          if (!isConfirmedStatus(cr.status)) return false;
          return [cr.code, cr.title, cr.angle, cr.hook, cr.primaryCopy, cr.headline].join(' ').toLowerCase().indexOf(kw) > -1;
        });
        if (!prodMatch && !crMatch) return false;
      }
      return true;
    });

    var withCreatives = [];
    var emptyProducts = [];
    bySet.forEach(function (cand) {
      var sortedAll = sortCreativesByCode(cand.creatives || []);
      var confirmedCrs = sortedAll.filter(function (cr) { return isConfirmedStatus(cr.status); });
      var draftCount = sortedAll.filter(function (cr) { return cr.status === 'draft'; }).length;

      if (!confirmedCrs.length && !state.pickerOnlyPid) {
        emptyProducts.push(Object.assign({}, cand, { draftCount: draftCount }));
        return;
      }

      var prodKwMatch = !kw
        || String(cand.productId).indexOf(kw) > -1
        || String(cand.title || '').toLowerCase().indexOf(kw) > -1
        || String(cand.setCode || '').toLowerCase().indexOf(kw) > -1;

      var visibleCrs = confirmedCrs.filter(function (cr) {
        if (state.pickerTypeFilter !== 'all' && cr.creativeType !== state.pickerTypeFilter) return false;
        if (state.pickerHideExtracted && cr.alreadyExtracted) return false;
        if (kw && !prodKwMatch) {
          var hay = [cr.code, cr.title, cr.angle, cr.hook, cr.primaryCopy, cr.headline].join(' ').toLowerCase();
          if (hay.indexOf(kw) < 0) return false;
        }
        return true;
      });

      withCreatives.push(Object.assign({}, cand, {
        draftCount: draftCount,
        allCreativesSorted: confirmedCrs,
        visibleCreatives: visibleCrs
      }));
    });

    return {
      sets: ts.sets || [],
      withCreatives: withCreatives,
      emptyProducts: emptyProducts
    };
  }

  function ensureValidPickerActivePid(withCreatives) {
    if (!withCreatives.length) {
      state.pickerActivePid = 0;
      return;
    }
    if (state.pickerOnlyPid) {
      state.pickerActivePid = Number(state.pickerOnlyPid);
      return;
    }
    if (state.pickerActivePid === 0) return;
    var exists = withCreatives.some(function (c) { return Number(c.productId) === Number(state.pickerActivePid); });
    if (!exists) {
      var firstWithVis = withCreatives.find(function (c) { return c.visibleCreatives.length > 0; }) || withCreatives[0];
      state.pickerActivePid = Number(firstWithVis.productId);
    }
  }

  function openEnrollModal(onlyPid) {
    if (!ctx) return;
    state.pickerOnlyPid = onlyPid ? Number(onlyPid) : 0;
    state.pickerSelectedCreatives = {};
    state.pickerSetId = 'all';
    state.pickerTypeFilter = 'all';
    state.pickerHideExtracted = false;
    state.pickerShowEmptyProducts = false;
    state.pickerKw = '';
    state.pickerActivePid = onlyPid ? Number(onlyPid) : -1;
    state.pickerLoading = true;
    renderEnrollModalBody(true);

    ctx.api.getAdTestSources({ setId: 'all', kw: '' }).then(function (res) {
      state.pickerLoading = false;
      if (res) state.testSources = res;
      var vd = computePickerViewData();
      if (state.pickerActivePid === -1) {
        var firstHit = vd.withCreatives.find(function (c) { return c.visibleCreatives.length > 0; }) || vd.withCreatives[0];
        state.pickerActivePid = firstHit ? Number(firstHit.productId) : 0;
      }
      renderEnrollModalBody(false);
    }).catch(function () {
      state.pickerLoading = false;
      renderEnrollModalBody(false);
    });
  }

  function buildSelectionBreakdown() {
    var cands = (state.testSources && state.testSources.candidates) || [];
    var crToPid = {};
    cands.forEach(function (cand) {
      (cand.creatives || []).forEach(function (cr) {
        if (!isConfirmedStatus(cr.status)) return;
        crToPid[String(cr.id)] = {
          productId: Number(cand.productId),
          title: cand.title,
          code: cr.code
        };
      });
    });

    var selIds = Object.keys(state.pickerSelectedCreatives).filter(function (id) {
      return Boolean(state.pickerSelectedCreatives[id]) && Boolean(crToPid[id]);
    });
    var byPid = {};
    var pidOrder = [];
    selIds.forEach(function (id) {
      var info = crToPid[id];
      if (!byPid[info.productId]) {
        byPid[info.productId] = { productId: info.productId, title: info.title, count: 0, codes: [] };
        pidOrder.push(info.productId);
      }
      byPid[info.productId].count++;
      byPid[info.productId].codes.push(info.code);
    });

    return {
      selectedIds: selIds,
      totalSelected: selIds.length,
      productGroups: pidOrder.map(function (pid) { return byPid[pid]; }),
      byPidMap: byPid
    };
  }

  function renderPickerRightProductSection(cand) {
    var visCrs = cand.visibleCreatives || [];
    var confirmedCrs = cand.allCreativesSorted || [];
    var sentCodes = cand.extractedCreativeCodes || [];
    var unextractedConfirmedInView = visCrs.filter(function (c) { return isConfirmedStatus(c.status) && !c.alreadyExtracted; });
    var selectedInProd = confirmedCrs.filter(function (c) { return Boolean(state.pickerSelectedCreatives[c.id]); }).length;

    return '<section class="adfpk-prod-sec" data-prod-sec="' + cand.productId + '">' +
      '<div class="adfpk-sticky-hd">' +
        '<div class="adfpk-sticky-l">' +
          '<img src="' + esc(cand.mainImage || '../image/placeholder.png') + '" alt="">' +
          '<div class="adfpk-sticky-meta">' +
            '<div class="adfpk-sticky-title-row">' +
              '<span class="adf-pid-pill tnum">#' + cand.productId + '</span>' +
              (cand.setCode ? '<span class="tag tag-purple">' + esc(cand.setCode) + '</span>' : '') +
              (cand.alreadyInAdFlow
                ? '<span class="tag tag-ok">已送入流转 (' + sentCodes.length + '条' + (cand.adPackageCode ? (' · ' + esc(cand.adPackageCode + ' ' + cand.adPackageStatusLabel)) : '') + ')</span>'
                : '<span class="tag tag-gray">未入流转</span>') +
              '<h4>' + esc(cand.title) + '</h4>' +
            '</div>' +
            '<div class="adfpk-sticky-sub tnum">' +
              '<span>售价 <b>NT$' + fmtNum(cand.sellPrice) + '</b></span>' +
              (cand.grossMarginPct ? '<span>· 毛利 ' + cand.grossMarginPct + '%</span>' : '') +
              '<span>· 库存 ' + fmtNum(cand.totalStock) + ' 件</span>' +
              '<span>· 当前显示 <b>' + visCrs.length + '</b> / 已确认可用 ' + confirmedCrs.length + ' 条</span>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="adfpk-sticky-r">' +
          '<button type="button" class="btn btn-subtle btn-xs" data-act="adf-picker-prod-unext" data-pid="' + cand.productId + '"' + (!unextractedConfirmedInView.length ? ' disabled' : '') + '>勾选本品未送入 (' + unextractedConfirmedInView.length + ')</button>' +
          (selectedInProd > 0
            ? '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-picker-prod-clear" data-pid="' + cand.productId + '">清空本品 (' + selectedInProd + ')</button>'
            : '') +
        '</div>' +
      '</div>' +

      (!visCrs.length
        ? '<div class="adfpk-sec-empty">' +
            (!confirmedCrs.length
              ? '<span>该商品暂无已确认「可用」的候选素材' + (cand.draftCount > 0 ? ('（另有 ' + cand.draftCount + ' 条待确认草稿，补送仅接受已标为「可用」的素材）') : '') + '。</span> ' +
                '<button type="button" class="adf-link-btn" data-act="adf-goto-ptest">前往商品测试标为「可用」 →</button>'
              : '<span>该商品在当前筛选条件下没有可显示的已确认素材（已标为「可用」 ' + confirmedCrs.length + ' 条，已送入流转 ' + cand.extractedCount + ' 条）。</span>' +
                (state.pickerHideExtracted && cand.extractedCount > 0
                  ? ' <button type="button" class="adf-link-btn" data-act="adf-picker-show-extracted">显示已送入流转素材</button>'
                  : '')) +
          '</div>'
        : '<div class="adfpk-cr-grid">' +
            visCrs.map(function (cr) {
              var checked = Boolean(state.pickerSelectedCreatives[cr.id]);
              var csm = CR_STATUS_LABELS[cr.status] || CR_STATUS_LABELS.approved;
              var imgUrl = cr.effectiveImageUrl || cr.imageUrl || cand.mainImage || '../image/placeholder.png';
              var hasDedImg = Boolean(cr.hasDedicatedImage || cr.imageUrl);

              return '<div class="adfpk-cr-card' + (checked ? ' is-checked' : '') + (cr.alreadyExtracted ? ' is-already-sent' : '') + '">' +
                '<div class="adfpk-cr-card-hd">' +
                  '<label class="adfpk-cr-chk-wrap">' +
                    '<input type="checkbox" data-act="adf-picker-cr-toggle" data-cid="' + esc(cr.id) + '"' + (checked ? ' checked' : '') + '>' +
                    '<span class="adfpk-cr-code tnum">' + esc(cr.code) + '</span>' +
                    '<strong class="adfpk-cr-title">' + esc(cr.title || '候选素材') + '</strong>' +
                  '</label>' +
                  '<div class="adfpk-cr-badges">' +
                    '<span class="tag ' + csm.cls + '">' + esc(csm.label) + '</span>' +
                    '<span class="tag tag-blue">' + esc(CREATIVE_TYPE_LABELS[cr.creativeType] || cr.creativeTypeLabel || cr.creativeType) + '</span>' +
                    '<span class="tag tag-gray">' + esc(CHANNEL_LABELS[cr.targetChannel] || cr.targetChannel || 'Facebook') + '</span>' +
                    (cr.alreadyExtracted
                      ? '<span class="adfpk-sent-pill">✓ 已送入流转' + (cr.adPackageCode ? (' · ' + esc(cr.adPackageCode) + (cr.adPackageStatusLabel ? (' ' + esc(cr.adPackageStatusLabel)) : '')) : '') + '</span>'
                      : '<span class="adfpk-unsent-pill">未送入</span>') +
                  '</div>' +
                '</div>' +
                '<div class="adfpk-cr-card-bd">' +
                  '<div class="adfpk-cr-media">' +
                    '<img src="' + esc(imgUrl) + '" alt="' + esc(cr.code) + '" data-act="zoom-look" data-url="' + esc(imgUrl) + '" data-key="' + esc(cr.code) + '" data-title="' + esc(cr.code + ' · ' + (cr.title || '')) + '" title="点击放大查看图片">' +
                    '<span class="adfpk-img-badge ' + (hasDedImg ? 'is-ded' : 'is-orig') + '">' + (hasDedImg ? '参考配图 · 点击放大' : '商品主图（未单独生图）') + '</span>' +
                  '</div>' +
                  '<div class="adfpk-cr-copy-col">' +
                    (cr.angle ? '<div class="adfpk-cr-angle">切入角度：<b>' + esc(cr.angle) + '</b></div>' : '') +
                    (cr.hook
                      ? '<div class="adfpk-cr-hook"><span class="adfpk-lbl">钩子 Hook</span><div class="adfpk-hook-txt">' + esc(cr.hook) + '</div></div>'
                      : '') +
                    (cr.primaryCopy
                      ? '<div class="adfpk-cr-body"><span class="adfpk-lbl">候选文案 / 脚本</span><div class="adfpk-body-txt">' + esc(cr.primaryCopy) + '</div></div>'
                      : '') +
                    ((cr.headline || cr.cta)
                      ? '<div class="adfpk-cr-headline-bar">' +
                          '<span><b>短标题：</b>' + esc(cr.headline || '—') + '</span>' +
                          '<span class="tag tag-gray">CTA: ' + esc(cr.cta || '立即選購') + '</span>' +
                        '</div>'
                      : '') +
                  '</div>' +
                '</div>' +
              '</div>';
            }).join('') +
          '</div>') +
    '</section>';
  }

  function renderEnrollModalBody(forceOpen) {
    if (!ctx) return;
    var vd = computePickerViewData();
    ensureValidPickerActivePid(vd.withCreatives);
    var breakdown = buildSelectionBreakdown();
    var selCount = breakdown.totalSelected;

    var rightTargets = state.pickerActivePid === 0
      ? vd.withCreatives
      : vd.withCreatives.filter(function (c) { return Number(c.productId) === Number(state.pickerActivePid); });

    var batchUnextCount = 0;
    vd.withCreatives.forEach(function (c) {
      (c.visibleCreatives || []).forEach(function (cr) {
        if (isConfirmedStatus(cr.status) && !cr.alreadyExtracted) batchUnextCount++;
      });
    });

    var html = '<div class="modal-hd adfpk-hd">' +
        '<div>' +
          '<h3>从「商品测试」补送已确认素材</h3>' +
          '<div class="pg-m">主路径建议在「商品测试」标为「可用」后直接送出；此处仅用于补送，严格限定已确认「可用」的候选素材（待确认草稿不可选）</div>' +
        '</div>' +
        '<button type="button" class="icon-btn" data-act="close-modal" title="关闭">✕</button>' +
      '</div>' +

      '<div class="adfpk-toolbar">' +
        '<div class="adfpk-toolbar-l">' +
          (!state.pickerOnlyPid
            ? '<select class="sel" id="adf_modal_set" style="height:32px;min-width:176px">' +
                '<option value="all"' + (state.pickerSetId === 'all' ? ' selected' : '') + '>全部测试集</option>' +
                vd.sets.map(function (s) {
                  return '<option value="' + esc(s.id) + '"' + (state.pickerSetId === s.id ? ' selected' : '') + '>' +
                    esc(s.code + ' · ' + s.name) + '（可用 ' + (s.approvedCreativesCount || 0) + ' 条）' +
                  '</option>';
                }).join('') +
              '</select>'
            : '<span class="tag tag-purple">当前定向补送：产品 #' + state.pickerOnlyPid + '</span>') +
          '<span class="tag tag-ok">严格限定：仅已确认「可用」素材</span>' +
          '<select class="sel" id="adf_modal_type" style="height:32px">' +
            '<option value="all"' + (state.pickerTypeFilter === 'all' ? ' selected' : '') + '>全部形式</option>' +
            Object.keys(CREATIVE_TYPE_LABELS).map(function (tk) {
              return '<option value="' + tk + '"' + (state.pickerTypeFilter === tk ? ' selected' : '') + '>' + CREATIVE_TYPE_LABELS[tk] + '</option>';
            }).join('') +
          '</select>' +
          '<label class="adfpk-hide-chk">' +
            '<input type="checkbox" id="adf_modal_hide_ext"' + (state.pickerHideExtracted ? ' checked' : '') + '>' +
            '<span>隐藏已送入流转</span>' +
          '</label>' +
          '<input class="inp" id="adf_pick_kw" value="' + esc(state.pickerKw) + '" placeholder="搜商品 ID / 标题 / CR-编号 / 钩子 / 文案…" style="width:220px;height:32px">' +
        '</div>' +
        '<div class="adfpk-toolbar-r">' +
          '<button type="button" class="btn btn-subtle btn-xs" data-act="adf-picker-select-unextracted"' + (!batchUnextCount ? ' disabled' : '') + '>全选未送入可用素材 (' + batchUnextCount + ')</button>' +
          '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-picker-clear-all"' + (!selCount ? ' disabled' : '') + '>清空已选</button>' +
        '</div>' +
      '</div>' +

      '<div class="adfpk-split">' +
        (state.pickerLoading
          ? '<div class="adfpk-loading">正在读取「商品测试」已确认「可用」候选素材…</div>'
          : (!vd.withCreatives.length && !vd.emptyProducts.length
            ? '<div class="adfpk-loading">' +
                '<div style="font-weight:700;font-size:14px;color:var(--ink);margin-bottom:6px">未找到匹配的「商品测试」商品或可用素材</div>' +
                '<div class="pg-m" style="margin-bottom:12px">请前往「商品测试」生成候选素材并标为「可用」后再送入广告流转。</div>' +
                '<button type="button" class="btn btn-primary btn-sm" data-act="adf-goto-ptest">前往商品测试 →</button>' +
              '</div>'
            : '<aside class="adfpk-left">' +
                (!state.pickerOnlyPid && vd.withCreatives.length > 1
                  ? '<button type="button" class="adfpk-all-btn' + (state.pickerActivePid === 0 ? ' is-active' : '') + '" data-act="adf-picker-select-prod" data-pid="0">' +
                      '<span>同屏浏览全部有可用素材商品</span>' +
                      '<span class="cnt tnum">' + vd.withCreatives.length + ' 款</span>' +
                    '</button>'
                  : '') +
                '<div class="adfpk-prod-list">' +
                  (vd.withCreatives.length
                    ? vd.withCreatives.map(function (cand) {
                        var isAct = Number(state.pickerActivePid) === Number(cand.productId);
                        var prodSelInfo = breakdown.byPidMap[cand.productId];
                        var prodSelCnt = prodSelInfo ? prodSelInfo.count : 0;
                        return '<button type="button" class="adfpk-prod-item' + (isAct ? ' is-active' : '') + '" data-act="adf-picker-select-prod" data-pid="' + cand.productId + '">' +
                          '<img src="' + esc(cand.mainImage || '../image/placeholder.png') + '" alt="">' +
                          '<div class="adfpk-prod-item-main">' +
                            '<div class="adfpk-prod-item-top">' +
                              '<span class="tnum adfpk-pid">#' + cand.productId + '</span>' +
                              (cand.setCode ? '<span class="adfpk-mini-set">' + esc(cand.setCode) + '</span>' : '') +
                              (cand.alreadyInAdFlow ? '<span class="adfpk-mini-sent">已入流转 ' + cand.extractedCount + '</span>' : '') +
                              (prodSelCnt > 0 ? '<span class="adfpk-mini-sel tnum">已选 ' + prodSelCnt + '</span>' : '') +
                            '</div>' +
                            '<div class="adfpk-prod-item-title">' + esc(cand.title) + '</div>' +
                            '<div class="adfpk-prod-item-sub tnum">' +
                              '<span>可用 <b>' + cand.confirmedCount + '</b> 条</span>' +
                              (cand.visibleCreatives.length !== cand.confirmedCount ? '<span>· 匹配 ' + cand.visibleCreatives.length + '</span>' : '') +
                            '</div>' +
                          '</div>' +
                        '</button>';
                      }).join('')
                    : '<div class="pg-m" style="padding:18px 12px;text-align:center">当前测试集暂无已标为「可用」的商品</div>') +
                '</div>' +
                (vd.emptyProducts.length > 0
                  ? '<div class="adfpk-empty-fold">' +
                      '<button type="button" class="adfpk-empty-toggle" data-act="adf-picker-toggle-empty">' +
                        '<span>' + (state.pickerShowEmptyProducts ? '▾ 收起暂无可用素材商品' : '▸ 查看暂无可用素材商品') + '（' + vd.emptyProducts.length + ' 款已折叠）</span>' +
                      '</button>' +
                      (state.pickerShowEmptyProducts
                        ? '<div class="adfpk-empty-list">' +
                            vd.emptyProducts.map(function (ep) {
                              return '<div class="adfpk-empty-row">' +
                                '<img src="' + esc(ep.mainImage || '../image/placeholder.png') + '" alt="">' +
                                '<div style="flex:1;min-width:0">' +
                                  '<div style="font-size:12px;font-weight:600;color:var(--ink-2)" class="tnum">#' + ep.productId + ' ' + esc(ep.setCode ? ('· ' + ep.setCode) : '') + '</div>' +
                                  '<div class="adfpk-empty-title">' + esc(ep.title) + '</div>' +
                                  '<div class="pg-m" style="font-size:11px">' + (ep.draftCount > 0 ? ('仅有 ' + ep.draftCount + ' 条待确认草稿') : '暂无素材') + '</div>' +
                                '</div>' +
                                '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-goto-ptest">去确认 →</button>' +
                              '</div>';
                            }).join('') +
                          '</div>'
                        : '') +
                    '</div>'
                  : '') +
              '</aside>' +
              '<main class="adfpk-right">' +
                (rightTargets.length
                  ? rightTargets.map(function (cand) {
                      return renderPickerRightProductSection(cand);
                    }).join('')
                  : '<div class="adfpk-loading"><div class="pg-m">暂无已确认「可用」的候选素材，请先在「商品测试」标为「可用」</div></div>') +
              '</main>')) +
      '</div>' +

      '<div class="modal-ft adfpk-ft">' +
        '<div class="adfpk-ft-summary">' +
          (selCount > 0
            ? '<span>已选 <b class="tnum">' + selCount + '</b> 条已确认素材，属于 <b class="tnum">' + breakdown.productGroups.length + '</b> 款商品：</span>' +
              '<div class="adfpk-ft-chips">' +
                breakdown.productGroups.slice(0, 6).map(function (g) {
                  return '<span class="adfpk-ft-chip tnum">#' + g.productId + ' × ' + g.count + '条</span>';
                }).join('') +
                (breakdown.productGroups.length > 6 ? '<span class="pg-m">等 ' + breakdown.productGroups.length + ' 款</span>' : '') +
              '</div>'
            : '<span class="pg-m">请勾选要补送进入广告流转的已确认「可用」素材（已送入流转的默认不重复勾选）</span>') +
        '</div>' +
        '<div class="adfpk-ft-btns">' +
          (selCount > 0 ? '<button type="button" class="btn btn-ghost btn-sm" data-act="adf-picker-clear-all">清空已选</button>' : '') +
          '<button type="button" class="btn btn-ghost btn-sm" data-act="close-modal">取消</button>' +
          '<button type="button" class="btn btn-primary btn-sm" data-act="adf-extract-selected"' + (!selCount ? ' disabled' : '') + '>确认补送进入流转 (' + selCount + ' 条)</button>' +
        '</div>' +
      '</div>';

    var existingModal = !forceOpen ? document.querySelector('#adm-modal .modal.adf-picker-modal') : null;
    if (existingModal) {
      var prevLeft = existingModal.querySelector('.adfpk-left');
      var prevRight = existingModal.querySelector('.adfpk-right');
      var leftTop = prevLeft ? prevLeft.scrollTop : 0;
      var rightTop = prevRight ? prevRight.scrollTop : 0;
      var activeInputId = document.activeElement && existingModal.contains(document.activeElement) ? document.activeElement.id : '';
      var selStart = activeInputId && document.activeElement.selectionStart != null ? document.activeElement.selectionStart : null;
      existingModal.innerHTML = html;
      var nextLeft = existingModal.querySelector('.adfpk-left');
      var nextRight = existingModal.querySelector('.adfpk-right');
      if (nextLeft) nextLeft.scrollTop = leftTop;
      if (nextRight) nextRight.scrollTop = rightTop;
      if (activeInputId) {
        var refocus = document.getElementById(activeInputId);
        if (refocus) {
          refocus.focus();
          if (selStart != null && refocus.setSelectionRange) {
            try { refocus.setSelectionRange(selStart, selStart); } catch (e) {}
          }
        }
      }
    } else {
      ctx.openModal(html, { cls: 'adf-picker-modal' });
    }
  }

  /* ==========================================================
     抽屉 1：产品建档 7 项齐套核验（严格统一 7/7，生成成品包前检查）
     ========================================================== */

  function openArchiveDrawer(pid) {
    var item = (state.flowProducts || []).find(function (x) { return x.productId === Number(pid); });
    if (!item || !ctx) return;
    var r = item.readiness || { passedCount: 0, totalChecks: 7, checks: [] };

    var html = '<div class="drawer-hd">' +
        '<div><h3>产品建档 7 项齐套核验 · PID #' + item.productId + '（当前 ' + r.passedCount + '/7）</h3><div class="pg-m">产品 ID 全程只读锁定；7 项商品资料建档齐套后即可在步骤 3 生成成品包（不影响先确认本次留用素材与选定投放形式）</div></div>' +
        '<button type="button" class="icon-btn" data-act="close-modal">✕</button>' +
      '</div>' +
      '<div class="drawer-bd stack">' +
        '<div style="display:flex;gap:12px;align-items:center;padding:10px 12px;border-radius:10px;background:var(--bg-2);border:1px solid var(--border)">' +
          '<img src="' + esc(item.originImageUrl || '../image/placeholder.png') + '" style="width:64px;height:64px;border-radius:10px;object-fit:cover">' +
          '<div style="flex:1">' +
            '<div class="tnum" style="font-weight:700">唯一对账产品 ID：#' + item.productId + '（不可修改）</div>' +
            '<div class="pg-m tnum">蜗牛购站内售价：<b>NT$' + fmtNum(item.sellPrice) + '</b> · 实时在售库存：<b>' + fmtNum(item.totalStock) + ' 件</b> · 预估毛利：<b>' + item.grossMarginPct + '%</b></div>' +
          '</div>' +
          '<button type="button" class="btn btn-subtle btn-xs" data-act="adf-ai-polish" data-pid="' + item.productId + '">✨ AI 提炼繁中名称与卖点</button>' +
        '</div>' +

        '<div class="field">' +
          '<label>繁中名称（必填 · 严禁残留简体字）</label>' +
          '<input class="inp" id="arch_title_tw" value="' + esc(item.titleZhTw) + '">' +
        '</div>' +
        '<div class="field">' +
          '<label>核心卖点（必填 · 每行 1 条，至少 2 条繁中卖点）</label>' +
          '<textarea class="inp" rows="4" id="arch_points">' + esc((item.sellingPoints || []).join('\n')) + '</textarea>' +
        '</div>' +
        '<div class="field">' +
          '<label>投放落地页 URL（必填 · 自动附加 product_id 对账参数）</label>' +
          '<input class="inp" id="arch_landing" value="' + esc(item.landingPageUrl) + '">' +
        '</div>' +
        '<div class="field">' +
          '<label>商品原图 URL（默认继承蜗牛购实拍主图）</label>' +
          '<input class="inp" id="arch_img" value="' + esc(item.originImageUrl) + '">' +
        '</div>' +
        '<div class="field">' +
          '<label>合成官方品牌 LOGO 徽标</label>' +
          '<select class="sel" id="arch_logo" style="width:100%">' +
            ((state.meta && state.meta.brandLogos) || [{ key: 'default', label: '逛逛精選' }]).map(function (b) {
              return '<option value="' + esc(b.key) + '"' + (item.brandLogoKey === b.key ? ' selected' : '') + '>' + esc(b.label) + '</option>';
            }).join('') +
          '</select>' +
        '</div>' +

        '<div style="padding:12px;border-radius:10px;border:1px solid var(--border)">' +
          '<div style="font-weight:700;font-size:12px;margin-bottom:8px">7 项建档核验明细（' + r.passedCount + '/7）</div>' +
          '<div style="display:grid;gap:6px">' +
            (r.checks || []).map(function (c) {
              return '<div style="display:flex;justify-content:space-between;font-size:12px;gap:10px">' +
                '<span>' + (c.passed ? '✓ ' : '✕ ') + '<b style="color:' + (c.passed ? 'var(--ok)' : 'var(--danger)') + '">' + esc(c.label) + '</b>：' + esc(c.reason) + '</span>' +
                '<span class="pg-m tnum" style="max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(c.value) + '</span>' +
              '</div>';
            }).join('') +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="drawer-ft">' +
        '<button type="button" class="btn btn-ghost" data-act="close-modal">关闭</button>' +
        '<button type="button" class="btn btn-primary" data-act="adf-save-archive" data-pid="' + item.productId + '">自动转繁中并保存核验</button>' +
      '</div>';

    ctx.openDrawer(html);
  }

  /* ==========================================================
     抽屉 2：成品交付包详情（含比例与分辨率检查、拆分规则预检与 Bot 领取/建广告/回填三节点进度）
     ========================================================== */

  function openPackageDrawer(pkgId) {
    var pkg = (state.packages || []).find(function (x) { return x.id === pkgId || x.packageCode === pkgId; });
    if (!pkg || !ctx) return;
    var ss = getPkgSubStatus(pkg);
    var ssm = SUB_STATUS_META[ss] || STATUS_META[pkg.status] || STATUS_META.pending_review;
    var insp = pkg.inspectReport || {};
    var isViewer = ctx.isViewer();
    var editableCopy = !isViewer && (pkg.status === 'pending_review' || pkg.status === 'paused_void');

    var imgAssets = pkg.assets.filter(function (a) { return a.mediaType === 'image' && a.role !== 'video_cover_9x16'; });
    var vidAsset = pkg.assets.find(function (a) { return a.role === 'video_9x16'; });
    var covAsset = pkg.assets.find(function (a) { return a.role === 'video_cover_9x16'; });

    var roleLabels = {
      image_4x5: '4:5 成品图',
      image_1x1: '1:1 成品图',
      image_9x16: '9:16 成品图',
      video_9x16: '9:16 成品视频',
      video_cover_9x16: '9:16 视频封面'
    };
    var rawChecks = Array.isArray(insp.checks) ? insp.checks.filter(function (c) {
      return c && c.key !== 'origin_consistent' && c.key !== 'no_garbled_fake_logo' && c.key !== 'first_2s_clear';
    }) : [];
    var specChecks = rawChecks.length ? rawChecks : (pkg.assets || []).map(function (a) {
      var lbl = roleLabels[a.role] || a.aspectRatio || a.role;
      var ok = !a.checks || a.checks.aspectResolution !== false;
      return {
        label: lbl + '：比例 ' + (a.aspectRatio || '-') + ' · 分辨率 ' + (a.width || 0) + '×' + (a.height || 0),
        passed: ok
      };
    });
    if (!specChecks.length) {
      specChecks = [{ label: '比例与分辨率正确', passed: Boolean(pkg.inspectPassed) }];
    }

    var precheckBoxCls = !pkg.precheckCheckedAt ? 'is-pending' : (pkg.precheckPassed ? 'is-ok' : 'is-err');
    var precheckHeadline = !pkg.precheckCheckedAt
      ? '待执行规则预检（尚未校验禁用词 / 未确认承诺 / 站内实时价格 / LOGO 完整性）'
      : (pkg.precheckPassed
        ? ('✓ 禁用词 / 未确认承诺 / 站内实时价格 / LOGO 完整性全部通过' + (pkg.samplingStatus === 'full_auto_pass' ? '（全检直通已自动解锁可投放）' : ''))
        : ('✕ 发现 ' + pkg.precheckIssues.length + ' 项合规问题（已拦截，修正后可重跑预检）'));

    var hasApprovedParams = Boolean(pkg.approvedDailyBudget || pkg.approvedBidStrategy || pkg.approvedTargetAudience);
    var approvedBidLbl = BID_STRATEGY_LABELS[pkg.approvedBidStrategy] || pkg.approvedBidStrategy || '最低单次成效';

    var html = '<div class="drawer-hd">' +
        '<div>' +
          '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
            '<h3 class="tnum">' + esc(pkg.packageCode) + ' · ' + esc(pkg.packageTypeLabel) + '</h3>' +
            '<span class="tag ' + ssm.cls + '">' + esc(pkg.subStatusLabel || ssm.label) + '</span>' +
            '<span class="adf-pid-inline">PID #' + pkg.productId + '</span>' +
          '</div>' +
          '<div class="pg-m">' + esc(pkg.titleZhTw) + ' · 快照价 NT$' + fmtNum(pkg.priceSnapshot) + ' · 选用素材：' + esc((pkg.sourceCreativeCodes || []).join(', ') || '-') + '</div>' +
        '</div>' +
        '<button type="button" class="icon-btn" data-act="close-modal">✕</button>' +
      '</div>' +
      '<div class="drawer-bd stack">' +

        '<div style="padding:12px;border-radius:10px;border:1px solid var(--border);background:var(--bg-2)">' +
          '<div style="font-weight:700;font-size:12.5px;margin-bottom:8px">Bot 建广告与回填进度（领取 → 建广告 → 回填）</div>' +
          renderBotProgressHtml(pkg, false) +
        '</div>' +

        (hasApprovedParams
          ? '<div style="padding:10px 12px;border-radius:10px;border:1px solid var(--border);background:#f8fafc;font-size:12.5px">' +
              '<strong>已拍板投放配置：</strong>' +
              '<span class="tnum">日预算 <b>NT$' + fmtNum(pkg.approvedDailyBudget || 0) + '</b>' +
              (pkg.approvedTotalBudget ? (' · 总上限 NT$' + fmtNum(pkg.approvedTotalBudget)) : '') +
              ' · 出价：<b>' + esc(approvedBidLbl) + (pkg.approvedBidAmount != null ? (' (' + pkg.approvedBidAmount + ')') : '') + '</b></span>' +
              (pkg.approvedTargetAudience ? '<div class="pg-m" style="margin-top:4px">目标受众：' + esc(pkg.approvedTargetAudience) + '</div>' : '') +
              (pkg.approvedBy ? '<div class="pg-m" style="margin-top:2px">拍板人：' + esc(pkg.approvedBy) + (pkg.approvedAt ? (' · ' + esc(pkg.approvedAt)) : '') + '</div>' : '') +
            '</div>'
          : '') +

        '<div class="adf-insp-box' + (pkg.inspectPassed ? '' : ' is-err') + '">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">' +
            '<strong>比例与分辨率检查（通过后才组装入包）</strong>' +
            (pkg.inspectPassed
              ? '<span class="tag tag-ok">✓ 比例与分辨率合格</span>'
              : '<span class="tag tag-danger">✕ ' + esc(insp.failureSummaryLabel || '比例或分辨率不合格') + '</span>') +
          '</div>' +
          '<div class="adf-insp-grid">' +
            specChecks.map(function (c) {
              return '<div class="adf-insp-item ' + (c.passed ? 'ok' : 'fail') + '">' + (c.passed ? '✓ ' : '✕ ') + esc(c.label) + '</div>';
            }).join('') +
          '</div>' +
        '</div>' +

        '<div class="adf-precheck-box ' + precheckBoxCls + '">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">' +
            '<strong>步骤 2 规则预检：' + precheckHeadline + '</strong>' +
            (!isViewer ? '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-rerun-precheck" data-id="' + esc(pkg.id) + '">同步站内最新价并重跑预检</button>' : '') +
          '</div>' +
          (!pkg.precheckPassed && pkg.precheckIssues.length
            ? '<ul style="margin:8px 0 0;padding-left:18px;font-size:12px;color:var(--danger)">' +
                pkg.precheckIssues.map(function (iss) {
                  return '<li><b>[' + esc(iss.rule) + ']</b> ' + esc(iss.message) + '</li>';
                }).join('') +
              '</ul>'
            : '') +
        '</div>' +

        (vidAsset
          ? '<div>' +
              '<div style="font-weight:700;font-size:13px;margin-bottom:8px">成品 9:16 直投视频（1080×1920 · 含繁中字幕 + 旁白音轨 + 官方 LOGO + 封面）</div>' +
              '<div class="adf-video-showcase">' +
                '<div class="adf-vid-col">' +
                  '<video controls playsinline preload="metadata" poster="' + esc((covAsset && covAsset.assetUrl) || '') + '" src="' + esc(vidAsset.assetUrl) + '" style="width:220px;border-radius:12px;border:1px solid var(--border);background:#0f172a"></video>' +
                  '<div class="pg-m tnum" style="margin-top:4px">9:16 成品视频 · ' + vidAsset.width + '×' + vidAsset.height + ' · ' + vidAsset.durationSec + 's</div>' +
                '</div>' +
                (covAsset
                  ? '<div class="adf-vid-col">' +
                      '<img src="' + esc(covAsset.assetUrl) + '" style="width:200px;border-radius:12px;border:1px solid var(--border)" alt="9:16视频封面">' +
                      '<div class="pg-m tnum" style="margin-top:4px">9:16 合成封面 · ' + covAsset.width + '×' + covAsset.height + '</div>' +
                    '</div>'
                  : '') +
              '</div>' +
            '</div>'
          : '') +

        (imgAssets.length
          ? '<div>' +
              '<div style="font-weight:700;font-size:13px;margin-bottom:8px">成品静态图三比例（各自独立构图 · 繁中文字与官方 LOGO 已合成到位）</div>' +
              '<div class="adf-img-grid">' +
                imgAssets.map(function (a) {
                  return '<div class="adf-img-card">' +
                    '<a href="' + esc(a.assetUrl) + '" target="_blank" title="新标签打开高清原尺寸成品图"><img src="' + esc(a.assetUrl) + '" alt="' + esc(a.aspectRatio) + '"></a>' +
                    '<div class="adf-img-cap tnum"><b>' + esc(a.aspectRatio) + '</b> (' + a.width + '×' + a.height + ') · 直投成品 ↗</div>' +
                  '</div>';
                }).join('') +
              '</div>' +
            '</div>'
          : '') +

        '<div>' +
          '<div style="font-weight:700;font-size:13px;margin-bottom:8px">繁中直投文案组（源自已确认测试素材 · 共 ' + pkg.copyGroups.length + ' 组）</div>' +
          '<div class="stack" style="gap:10px">' +
            pkg.copyGroups.map(function (g, idx) {
              return '<div style="padding:12px;border-radius:10px;border:1px solid var(--border);background:var(--bg-2)">' +
                '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap">' +
                  '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
                    (g.sourceCreativeCode ? '<span class="tag tag-purple tnum">' + esc(g.sourceCreativeCode) + '</span>' : '') +
                    '<strong>角度：' + esc(g.angle || ('文案组 #' + (idx + 1))) + '</strong>' +
                  '</div>' +
                  '<span class="tag tag-blue">CTA: ' + esc(g.cta || '立即選購') + '</span>' +
                '</div>' +
                (editableCopy
                  ? '<div class="field" style="margin-bottom:6px"><label>短标题</label><input class="inp" id="pkg_hl_' + idx + '" value="' + esc(g.headline || '') + '"></div>' +
                    '<div class="field"><label>主文案正文</label><textarea class="inp" rows="3" id="pkg_cp_' + idx + '">' + esc(g.primaryCopy || '') + '</textarea></div>'
                  : '<div style="font-weight:700;font-size:13px;margin-bottom:4px">标题：' + esc(g.headline) + '</div>' +
                    '<div style="font-size:12.5px;white-space:pre-line;color:var(--ink-2)">' + esc(g.primaryCopy) + '</div>') +
              '</div>';
            }).join('') +
          '</div>' +
        '</div>' +

        '<div style="padding:10px 12px;border-radius:8px;background:var(--bg-2);font-size:12px">' +
          '<strong>锁定投放落地页：</strong><span class="tnum" style="word-break:break-all">' + esc(pkg.landingPageUrl) + '</span>' +
        '</div>' +
      '</div>' +
      '<div class="drawer-ft">' +
        '<button type="button" class="btn btn-ghost" data-act="close-modal">关闭</button>' +
        (editableCopy
          ? '<button type="button" class="btn btn-primary" data-act="adf-save-pkg-copy" data-id="' + esc(pkg.id) + '" data-cnt="' + pkg.copyGroups.length + '">保存文案并同步站内价重新预检</button>'
          : '') +
      '</div>';

    ctx.openDrawer(html);
  }

  function openGlobalAlertsModal() {
    state.activeTab = 'alerts';
    if (!state.loaded) fetchBootstrap({ silent: false });
    if (ctx) ctx.render();
  }

  /* ==========================================================
     Event Handlers
     ========================================================== */

  function getSandboxSelectedPkgId() {
    var sel = document.getElementById('adf_sandbox_pkg');
    if (sel && sel.value) {
      state.devSandboxSimPkgId = sel.value;
      return sel.value;
    }
    var readyPkg = (state.packages || []).find(function (p) { return p.status === 'ready'; });
    return readyPkg ? readyPkg.id : '';
  }

  function handleClick(act, el) {
    if (!ctx) return false;
    if (act === 'adf-tab') {
      state.activeTab = el.getAttribute('data-v') || 'intake';
      ctx.render();
      return true;
    }
    if (act === 'adf-goto-ptest') {
      ctx.closeModal();
      if (typeof ctx.jumpToProductTest === 'function') {
        ctx.jumpToProductTest();
      }
      return true;
    }
    if (act === 'adf-jump-status') {
      state.activeTab = 'packages';
      state.pkgStatusFilter = el.getAttribute('data-status') || 'all';
      ctx.render();
      return true;
    }
    if (act === 'adf-jump-boss') {
      state.activeTab = 'boss';
      ctx.render();
      return true;
    }
    if (act === 'adf-pkg-filter') {
      state.pkgStatusFilter = el.getAttribute('data-v') || 'all';
      ctx.render();
      return true;
    }
    if (act === 'adf-refresh') {
      fetchBootstrap({ silent: false });
      return true;
    }
    if (act === 'adf-open-enroll') {
      openEnrollModal(0);
      return true;
    }
    if (act === 'adf-pick-prod-creatives') {
      openEnrollModal(Number(el.getAttribute('data-pid')));
      return true;
    }

    /* ---------- 补送页（宽屏左右分栏，仅限已确认「可用」素材）交互 ---------- */
    if (act === 'adf-picker-select-prod') {
      state.pickerActivePid = Number(el.getAttribute('data-pid')) || 0;
      renderEnrollModalBody(false);
      var rightPane = document.querySelector('#adm-modal .modal.adf-picker-modal .adfpk-right');
      if (rightPane) rightPane.scrollTop = 0;
      return true;
    }
    if (act === 'adf-picker-toggle-empty') {
      state.pickerShowEmptyProducts = !state.pickerShowEmptyProducts;
      renderEnrollModalBody(false);
      return true;
    }
    if (act === 'adf-picker-show-extracted') {
      state.pickerHideExtracted = false;
      renderEnrollModalBody(false);
      return true;
    }
    if (act === 'adf-picker-cr-toggle') {
      var cid = el.getAttribute('data-cid');
      if (el.checked) state.pickerSelectedCreatives[cid] = true;
      else delete state.pickerSelectedCreatives[cid];
      renderEnrollModalBody(false);
      return true;
    }
    if (act === 'adf-picker-prod-unext') {
      var targetPid = Number(el.getAttribute('data-pid'));
      var vd = computePickerViewData();
      var hitCand = vd.withCreatives.find(function (c) { return Number(c.productId) === targetPid; });
      if (hitCand) {
        (hitCand.visibleCreatives || []).forEach(function (cr) {
          if (isConfirmedStatus(cr.status) && !cr.alreadyExtracted) {
            state.pickerSelectedCreatives[cr.id] = true;
          }
        });
        renderEnrollModalBody(false);
      }
      return true;
    }
    if (act === 'adf-picker-prod-clear') {
      var clrPid = Number(el.getAttribute('data-pid'));
      var candsAll = (state.testSources && state.testSources.candidates) || [];
      var hitClr = candsAll.find(function (c) { return Number(c.productId) === clrPid; });
      if (hitClr && hitClr.creatives) {
        hitClr.creatives.forEach(function (cr) { delete state.pickerSelectedCreatives[cr.id]; });
        renderEnrollModalBody(false);
      }
      return true;
    }
    if (act === 'adf-picker-select-unextracted') {
      var vdAll = computePickerViewData();
      vdAll.withCreatives.forEach(function (cand) {
        (cand.visibleCreatives || []).forEach(function (cr) {
          if (isConfirmedStatus(cr.status) && !cr.alreadyExtracted) {
            state.pickerSelectedCreatives[cr.id] = true;
          }
        });
      });
      renderEnrollModalBody(false);
      return true;
    }
    if (act === 'adf-picker-clear-all') {
      state.pickerSelectedCreatives = {};
      renderEnrollModalBody(false);
      return true;
    }
    if (act === 'adf-extract-selected') {
      var bd = buildSelectionBreakdown();
      if (!bd.selectedIds.length) return true;
      ctx.api.extractAdCreativesFromTests({
        creativeIds: bd.selectedIds,
        onlyApproved: true
      }).then(function (res) {
        applyBootstrap(res);
        ctx.closeModal();
        state.activeTab = 'intake';
        if (res.enrolledIds && res.enrolledIds.length === 1) {
          state.focusedPid = Number(res.enrolledIds[0]);
        }
        ctx.toast('已补送 ' + (res.extractedCreativeCount || bd.selectedIds.length) + ' 条已确认素材（共 ' + (res.enrolledIds ? res.enrolledIds.length : bd.productGroups.length) + ' 款产品），默认全部本次留用，可直接选定投放形式', 'ok');
        ctx.render();
      }).catch(function (err) { ctx.toast(err.message || '补送素材失败', 'err'); });
      return true;
    }

    /* ---------- 步骤 1 卡片内：本次留用调整 → 选形式 → 核验 7 项建档生成成品包 ---------- */
    if (act === 'adf-card-cr-toggle') {
      var cardPid = Number(el.getAttribute('data-pid'));
      var cardCid = String(el.getAttribute('data-cid'));
      if (!state.cardCreativeDrafts[cardPid]) state.cardCreativeDrafts[cardPid] = {};
      if (el.checked) state.cardCreativeDrafts[cardPid][cardCid] = true;
      else delete state.cardCreativeDrafts[cardPid][cardCid];
      ctx.render();
      return true;
    }
    if (act === 'adf-card-select-all') {
      var saPid = Number(el.getAttribute('data-pid'));
      var saItem = (state.flowProducts || []).find(function (x) { return Number(x.productId) === saPid; });
      if (saItem) {
        var nextMap = {};
        (saItem.extractedCreatives || []).forEach(function (c) { nextMap[String(c.id)] = true; });
        state.cardCreativeDrafts[saPid] = nextMap;
        ctx.render();
      }
      return true;
    }
    if (act === 'adf-toggle-cr-copy') {
      var expCid = String(el.getAttribute('data-cid'));
      if (state.expandedCopyIds[expCid]) delete state.expandedCopyIds[expCid];
      else state.expandedCopyIds[expCid] = true;
      ctx.render();
      return true;
    }
    if (act === 'adf-remove-one-cr') {
      var rmPid = Number(el.getAttribute('data-pid'));
      var rmCid = String(el.getAttribute('data-cid'));
      ctx.api.updateAdFlowProduct(rmPid, { removeCreativeId: rmCid }).then(function (res) {
        applyBootstrap(res);
        ctx.toast('已从本次留用列表中剔除该条素材', 'ok');
        ctx.render();
      }).catch(function (err) { ctx.toast(err.message || '剔除素材失败', 'err'); });
      return true;
    }
    if (act === 'adf-confirm-creatives') {
      var cfmPid = Number(el.getAttribute('data-pid'));
      var cfmItem = (state.flowProducts || []).find(function (x) { return Number(x.productId) === cfmPid; });
      if (!cfmItem) return true;
      var chosenIds = getCardDraftSelectedIds(cfmItem);
      if (!chosenIds.length) {
        ctx.toast('请至少保留 1 条本次留用素材', 'warn');
        return true;
      }
      ctx.api.updateAdFlowProduct(cfmPid, {
        confirmedCreativeIds: chosenIds,
        creativesConfirmed: true
      }).then(function (res) {
        delete state.editingCreativesPid[cfmPid];
        applyBootstrap(res);
        ctx.toast('已保存本次留用 ' + chosenIds.length + ' 条素材', 'ok');
        ctx.render();
      }).catch(function (err) { ctx.toast(err.message || '保存本次留用失败', 'err'); });
      return true;
    }
    if (act === 'adf-reopen-creatives') {
      var rePid = Number(el.getAttribute('data-pid'));
      state.editingCreativesPid[rePid] = true;
      ctx.render();
      return true;
    }
    if (act === 'adf-cancel-edit-creatives') {
      var cePid = Number(el.getAttribute('data-pid'));
      delete state.editingCreativesPid[cePid];
      var ceItem = (state.flowProducts || []).find(function (x) { return Number(x.productId) === cePid; });
      if (ceItem) syncCardDraftsFromFlowProducts([ceItem]);
      ctx.render();
      return true;
    }

    if (act === 'adf-edit-archive') {
      openArchiveDrawer(Number(el.getAttribute('data-pid')));
      return true;
    }
    if (act === 'adf-ai-polish') {
      var polishPid = Number(el.getAttribute('data-pid'));
      ctx.toast('正在提炼台湾繁中名称与核心卖点…', 'info');
      ctx.api.aiPolishAdFlowProduct(polishPid).then(function (res) {
        applyBootstrap(res);
        openArchiveDrawer(polishPid);
        ctx.toast('繁中名称与卖点已更新', 'ok');
      }).catch(function (err) { ctx.toast(err.message || '提炼失败', 'err'); });
      return true;
    }
    if (act === 'adf-save-archive') {
      var savePid = Number(el.getAttribute('data-pid'));
      var payload = {
        titleZhTw: (document.getElementById('arch_title_tw') || {}).value || '',
        sellingPoints: (document.getElementById('arch_points') || {}).value || '',
        landingPageUrl: (document.getElementById('arch_landing') || {}).value || '',
        originImageUrl: (document.getElementById('arch_img') || {}).value || '',
        brandLogoKey: (document.getElementById('arch_logo') || {}).value || 'default',
        autoConvertTraditional: true
      };
      ctx.api.updateAdFlowProduct(savePid, payload).then(function (res) {
        applyBootstrap(res);
        ctx.closeModal();
        ctx.toast(res.readiness && res.readiness.passed ? '7 项产品建档全部齐套 (7/7)，可生成成品包' : '已保存，仍有未齐套项请补全', res.readiness && res.readiness.passed ? 'ok' : 'warn');
        ctx.render();
      }).catch(function (err) { ctx.toast(err.message || '保存失败', 'err'); });
      return true;
    }
    if (act === 'adf-del-product') {
      var delPid = Number(el.getAttribute('data-pid'));
      ctx.openConfirm({
        title: '移除流转台产品 #' + delPid,
        message: '确定将该产品从广告自动化流转台移除吗？（不影响商品测试与商品库原始数据）',
        onConfirm: function () {
          ctx.api.removeAdFlowProduct(delPid).then(function (res) {
            applyBootstrap(res);
            ctx.toast('已移除产品 #' + delPid, 'ok');
            ctx.render();
          }).catch(function (err) { ctx.toast(err.message || '移除失败', 'err'); });
        }
      });
      return true;
    }
    if (act === 'adf-pick-format') {
      var fmtPid = Number(el.getAttribute('data-pid'));
      var fmt = el.getAttribute('data-fmt');
      delete state.generateErrors[fmtPid];
      ctx.api.updateAdFlowProduct(fmtPid, { deliveryFormat: fmt }).then(function (res) {
        applyBootstrap(res);
        ctx.toast('已选定投放形式：' + (FORMAT_META[fmt] ? FORMAT_META[fmt].label : fmt), 'ok');
        ctx.render();
      }).catch(function (err) { ctx.toast(err.message || '形式选择失败', 'err'); });
      return true;
    }
    if (act === 'adf-generate-pkg') {
      var genPid = Number(el.getAttribute('data-pid'));
      delete state.generateErrors[genPid];
      state.generatingPid = genPid;
      ctx.render();
      ctx.api.generateAdPackage(genPid, {}).then(function (res) {
        state.generatingPid = 0;
        delete state.generateErrors[genPid];
        applyBootstrap(res);
        var genMsg = (res.precheck && res.precheck.autoUnlocked)
          ? ('成品包 ' + res.packageCode + ' 已通过比例与分辨率检查及规则预检，按全检直通自动进入「可投放」！')
          : ((res.precheck && res.precheck.passed)
            ? ('成品包 ' + res.packageCode + ' 已通过比例与分辨率检查及规则预检，当前进入「待抽检」')
            : ('成品包 ' + res.packageCode + ' 已组装完成，规则预检发现问题请核查修正'));
        ctx.toast(genMsg, (res.precheck && res.precheck.passed) ? 'ok' : 'warn');
        state.activeTab = 'packages';
        state.pkgStatusFilter = 'all';
        ctx.render();
        openPackageDrawer(res.packageId);
      }).catch(function (err) {
        state.generatingPid = 0;
        state.generateErrors[genPid] = {
          message: (err && err.message) || '生成成品包失败',
          inspectReport: (err && err.data && err.data.inspectReport) || null
        };
        ctx.toast((err && err.message) || '生成成品包失败', 'err');
        ctx.render();
        fetchBootstrap({ silent: true });
      });
      return true;
    }
    if (act === 'adf-open-pkg') {
      openPackageDrawer(el.getAttribute('data-id'));
      return true;
    }
    if (act === 'adf-rerun-precheck') {
      var preId = el.getAttribute('data-id');
      ctx.api.runAdPackagePrecheck(preId, { syncLivePrice: true }).then(function (res) {
        applyBootstrap(res);
        openPackageDrawer(preId);
        var msg = res.autoUnlocked
          ? '规则预检全部通过，已按全检直通自动解锁进入「可投放」！'
          : (res.passed ? '规则预检全部通过！当前进入「待抽检」' : ('仍有 ' + res.issues.length + ' 项预检问题'));
        ctx.toast(msg, res.passed ? 'ok' : 'warn');
      }).catch(function (err) { ctx.toast(err.message || '预检失败', 'err'); });
      return true;
    }
    if (act === 'adf-save-pkg-copy') {
      var cpPkgId = el.getAttribute('data-id');
      var cnt = Number(el.getAttribute('data-cnt')) || 0;
      var pkgObj = (state.packages || []).find(function (x) { return x.id === cpPkgId; });
      if (!pkgObj) return true;
      var nextGroups = pkgObj.copyGroups.map(function (g, i) {
        var hlEl = i < cnt ? document.getElementById('pkg_hl_' + i) : null;
        var cpEl = i < cnt ? document.getElementById('pkg_cp_' + i) : null;
        return Object.assign({}, g, {
          headline: hlEl ? hlEl.value.trim() : g.headline,
          primaryCopy: cpEl ? cpEl.value.trim() : g.primaryCopy
        });
      });
      ctx.api.updateAdPackageCopy(cpPkgId, { copyGroups: nextGroups, syncLivePriceSnapshot: true }).then(function (res) {
        applyBootstrap(res);
        openPackageDrawer(cpPkgId);
        var msg = res.autoUnlocked
          ? '文案已更新且规则预检通过，已自动解锁进入「可投放」！'
          : (res.passed ? '文案已更新且规则预检通过！' : '文案已保存，请继续修正剩余预检问题');
        ctx.toast(msg, res.passed ? 'ok' : 'warn');
      }).catch(function (err) { ctx.toast(err.message || '保存文案失败', 'err'); });
      return true;
    }
    if (act === 'adf-set-sample-mode') {
      var smode = el.getAttribute('data-v');
      ctx.api.saveAdAutomationSettings({ samplingMode: smode }).then(function (res) {
        applyBootstrap(res);
        ctx.toast(
          smode === 'stable_10'
            ? '已切换为「稳定期批次抽检 (10%)」：预检通过后进入待抽检'
            : '已切换为「全检直通」：规则预检通过且无问题将自动进入「可投放」',
          'ok'
        );
        ctx.render();
      }).catch(function (err) { ctx.toast(err.message || '切换失败', 'err'); });
      return true;
    }
    if (act === 'adf-create-batch') {
      ctx.api.createAdSamplingBatch({ samplingMode: state.settings.samplingMode }).then(function (res) {
        applyBootstrap(res);
        ctx.toast('已生成抽检批次 ' + res.batchCode + '（抽中 ' + res.sampledCount + '/' + res.totalCount + ' 包）', 'ok');
        ctx.render();
      }).catch(function (err) { ctx.toast(err.message || '创建抽检批次失败', 'err'); });
      return true;
    }
    if (act === 'adf-batch-rej-toggle') {
      var rBid = el.getAttribute('data-bid');
      var rPkgId = el.getAttribute('data-pkg-id');
      if (!state.batchRejectChecked[rBid]) state.batchRejectChecked[rBid] = {};
      if (el.checked) state.batchRejectChecked[rBid][rPkgId] = true;
      else delete state.batchRejectChecked[rBid][rPkgId];
      ctx.render();
      return true;
    }
    if (act === 'adf-review-batch') {
      var bid = el.getAttribute('data-id');
      var dec = el.getAttribute('data-decision') || 'approve';
      var rejMap = (state.batchRejectChecked && state.batchRejectChecked[bid]) || {};
      var rejIds = Object.keys(rejMap).filter(function (k) { return Boolean(rejMap[k]); });
      ctx.api.reviewAdSamplingBatch(bid, { decision: dec, rejectedPackageIds: rejIds }).then(function (res) {
        delete state.batchRejectChecked[bid];
        applyBootstrap(res);
        var msg = '';
        if (dec === 'reject_selected') {
          msg = '已单独驳回 ' + (res.rejectedCount || rejIds.length) + ' 个不合格包，其余合格包保留在批次中不受影响';
        } else if (dec === 'approve') {
          msg = (res.rejectedCount || 0) > 0
            ? ('抽检完成：已放行 ' + (res.unlockedCount || 0) + ' 个合格包进入「可投放」，单独驳回 ' + res.rejectedCount + ' 个不合格包')
            : ('抽检通过！已解锁 ' + (res.unlockedCount || 0) + ' 个包进入「可投放（待领取）」状态');
        } else {
          msg = '已驳回该抽检批次（共 ' + (res.rejectedCount || 0) + ' 包）';
        }
        ctx.toast(msg, dec === 'approve' ? 'ok' : 'warn');
        ctx.render();
      }).catch(function (err) { ctx.toast(err.message || '审批批次失败', 'err'); });
      return true;
    }
    if (act === 'adf-boss-approve') {
      var bPkgId = el.getAttribute('data-id');
      var dailyVal = Number((document.getElementById('boss_daily_' + bPkgId) || {}).value || 0);
      var totalRaw = (document.getElementById('boss_total_' + bPkgId) || {}).value;
      var bidVal = (document.getElementById('boss_bid_' + bPkgId) || {}).value || 'lowest_cost';
      var bidAmtRaw = (document.getElementById('boss_bid_amt_' + bPkgId) || {}).value;
      var audVal = (document.getElementById('boss_aud_' + bPkgId) || {}).value || '';
      var noteVal = (document.getElementById('boss_note_' + bPkgId) || {}).value || '';
      ctx.api.bossApproveAdPackage(bPkgId, {
        dailyBudget: dailyVal,
        totalBudget: totalRaw !== '' && totalRaw != null ? Number(totalRaw) : null,
        bidStrategy: bidVal,
        bidAmount: bidAmtRaw !== '' && bidAmtRaw != null ? Number(bidAmtRaw) : null,
        targetAudience: audVal.trim(),
        note: noteVal
      }).then(function (res) {
        applyBootstrap(res);
        ctx.toast('拍板已确认（日预算 NT$' + fmtNum(dailyVal) + ' · ' + (BID_STRATEGY_LABELS[bidVal] || bidVal) + '），激活指令已进入 Bot 执行队列', 'ok');
        ctx.render();
      }).catch(function (err) { ctx.toast(err.message || '拍板失败', 'err'); });
      return true;
    }
    if (act === 'adf-open-perf-rules') {
      openPerfRulesModal(Number(el.getAttribute('data-pid')));
      return true;
    }
    if (act === 'adf-save-perf-rules') {
      var prPid = Number(el.getAttribute('data-pid'));
      var cpaRaw = (document.getElementById('perf_cpa') || {}).value;
      var roasRaw = (document.getElementById('perf_roas') || {}).value;
      var ctrRaw = (document.getElementById('perf_ctr') || {}).value;
      var stopRaw = (document.getElementById('perf_stop_loss') || {}).value;
      var scaleRaw = (document.getElementById('perf_scale_rule') || {}).value || '';
      var tierVal = (document.getElementById('perf_tier') || {}).value || '';
      var creativePerfTiers = {};
      document.querySelectorAll('#adm-modal select[data-perf-cr-tier]').forEach(function (selEl) {
        var cidKey = selEl.getAttribute('data-perf-cr-tier');
        if (cidKey) creativePerfTiers[cidKey] = selEl.value || '';
      });
      ctx.api.updateAdProductPerfRules(prPid, {
        targetCpa: cpaRaw !== '' && cpaRaw != null ? Number(cpaRaw) : null,
        targetRoas: roasRaw !== '' && roasRaw != null ? Number(roasRaw) : null,
        targetCtr: ctrRaw !== '' && ctrRaw != null ? Number(ctrRaw) : null,
        stopLossSpend: stopRaw !== '' && stopRaw != null ? Number(stopRaw) : null,
        scaleRule: scaleRaw.trim(),
        perfTier: tierVal,
        creativePerfTiers: creativePerfTiers
      }).then(function (res) {
        applyBootstrap(res);
        ctx.closeModal();
        ctx.toast('产品 #' + prPid + ' 的投放考核规则与评级已保存', 'ok');
        ctx.render();
      }).catch(function (err) { ctx.toast(err.message || '保存考核规则与评级失败', 'err'); });
      return true;
    }
    if (act === 'adf-pkg-pause') {
      var pId = el.getAttribute('data-id');
      ctx.openConfirm({
        title: '暂停 / 作废该成品包',
        message: '确认立即暂停或作废该成品包（若已在 Meta 建广告将同步下发关停指令）？',
        onConfirm: function () {
          ctx.api.pauseVoidAdPackage(pId, { reason: '后台拍板人工关停/作废' }).then(function (res) {
            applyBootstrap(res);
            ctx.toast('已切换为「已暂停 / 作废」', 'ok');
            ctx.render();
          }).catch(function (err) { ctx.toast(err.message || '操作失败', 'err'); });
        }
      });
      return true;
    }
    if (act === 'adf-scan-stock') {
      ctx.api.simulateGrokBot({ action: 'scan_stock' }).then(function (res) {
        applyBootstrap(res);
        var cnt = (res.simResult && res.simResult.triggered) || 0;
        ctx.toast(cnt > 0 ? ('巡检触发 ' + cnt + ' 条缺货/价格异动报警！') : '巡检完成：所有在投产品库存与价格正常', cnt > 0 ? 'warn' : 'ok');
        ctx.render();
      }).catch(function (err) { ctx.toast(err.message || '巡检失败', 'err'); });
      return true;
    }
    if (act === 'adf-alert-resolve') {
      var aid = el.getAttribute('data-id');
      var rmode = el.getAttribute('data-mode') || 'mark_resolved';
      ctx.api.resolveAdAlert(aid, { action: rmode }).then(function (res) {
        applyBootstrap(res);
        ctx.toast(rmode === 'pause_package' ? '已当场关停对应广告包并解除报警' : '已标记报警处理完成', 'ok');
        ctx.render();
      }).catch(function (err) { ctx.toast(err.message || '处置失败', 'err'); });
      return true;
    }
    if (act === 'adf-save-settings') {
      var payloadCfg = {
        landingPageTemplate: (document.getElementById('adcfg_landing_tpl') || {}).value || '',
        samplingMode: (document.getElementById('adcfg_sample_mode') || {}).value || 'full_100',
        defaultBrandLogoKey: (document.getElementById('adcfg_logo_key') || {}).value || 'default',
        customBannedWords: (document.getElementById('adcfg_banned') || {}).value || '',
        customUnconfirmedPromises: (document.getElementById('adcfg_promises') || {}).value || ''
      };
      ctx.api.saveAdAutomationSettings(payloadCfg).then(function (res) {
        applyBootstrap(res);
        ctx.toast('流转与规则预检配置已保存', 'ok');
        ctx.render();
      }).catch(function (err) { ctx.toast(err.message || '保存失败', 'err'); });
      return true;
    }

    /* ---------- 折叠式开发联调沙盒动作（仅在「规则与接口」底部展开使用） ---------- */
    if (act === 'adf-sim-claim-only') {
      var claimPkgId = getSandboxSelectedPkgId();
      if (!claimPkgId) return true;
      ctx.api.simulateGrokBot({ action: 'claim_only', packageId: claimPkgId, substage: 'building' }).then(function (res) {
        applyBootstrap(res);
        ctx.toast('联调：已更新为「已领取 · Meta 建广告中」', 'ok');
        ctx.render();
      }).catch(function (err) { ctx.toast(err.message || '联调失败', 'err'); });
      return true;
    }
    if (act === 'adf-sim-pending-cb') {
      var cbPkgId = getSandboxSelectedPkgId();
      if (!cbPkgId) return true;
      ctx.api.simulateGrokBot({ action: 'update_progress', packageId: cbPkgId, substage: 'pending_callback' }).then(function (res) {
        applyBootstrap(res);
        ctx.toast('联调：已更新为「已建待回填」', 'ok');
        ctx.render();
      }).catch(function (err) { ctx.toast(err.message || '联调失败', 'err'); });
      return true;
    }
    if (act === 'adf-sim-grok-create') {
      var simPkgId = el.getAttribute('data-id') || getSandboxSelectedPkgId();
      if (!simPkgId) return true;
      ctx.api.simulateGrokBot({ action: 'create_meta_paused', packageId: simPkgId }).then(function (res) {
        applyBootstrap(res);
        ctx.toast('联调：已完成领取 → 建广告 → 回填暂停广告 ID', 'ok');
        ctx.render();
      }).catch(function (err) { ctx.toast(err.message || '联调建广告失败', 'err'); });
      return true;
    }
    if (act === 'adf-sim-grok-ack') {
      ctx.api.simulateGrokBot({ action: 'ack_all_commands' }).then(function (res) {
        applyBootstrap(res);
        ctx.toast('联调：已同步预算与出价受众并切换为「投放中」', 'ok');
        ctx.render();
      }).catch(function (err) { ctx.toast(err.message || '执行回执失败', 'err'); });
      return true;
    }
    if (act === 'adf-sim-push-metrics') {
      var targetPkgs = (state.packages || []).filter(function (p) { return p.status === 'delivering' || p.status === 'ad_created' || p.status === 'ready'; });
      if (!targetPkgs.length && state.packages.length) targetPkgs = [state.packages[0]];
      var recs = targetPkgs.slice(0, 5).map(function (p, idx) {
        var spend = 1200 + idx * 450;
        var orders = idx % 2 === 0 ? 7 : 1;
        var rev = orders * (p.priceSnapshot || 690);
        return {
          productId: p.productId,
          packageId: p.id,
          spend: spend,
          impressions: 18500 + idx * 4200,
          clicks: 410 + idx * 80,
          ordersCount: orders,
          purchaseValue: rev,
          roas7d: Number((rev / spend).toFixed(2))
        };
      });
      ctx.api.simulateGrokBot({ action: 'push_metrics', records: recs }).then(function (res) {
        applyBootstrap(res);
        ctx.toast('联调：已按 product_id 回传 ' + recs.length + ' 款产品成效数据', 'ok');
        ctx.render();
      }).catch(function (err) { ctx.toast(err.message || '回传失败', 'err'); });
      return true;
    }
    if (act === 'adf-sim-disapproved') {
      var refPkg = state.packages[0];
      var refPid = refPkg ? refPkg.productId : ((state.flowProducts[0] && state.flowProducts[0].productId) || 250151);
      ctx.api.simulateGrokBot({
        action: 'trigger_alert',
        alertType: 'AD_DISAPPROVED',
        productId: refPid,
        packageId: refPkg ? refPkg.id : '',
        detail: 'Meta 审核反馈：广告素材或落地页触发政策复审（联调测试报警）'
      }).then(function (res) {
        applyBootstrap(res);
        ctx.toast('联调：已触发 Meta 拒审报警', 'warn');
        ctx.render();
      }).catch(function (err) { ctx.toast(err.message || '触发失败', 'err'); });
      return true;
    }

    return false;
  }

  function handleSearchInput(el) {
    if (!el) return false;
    if (el.id === 'adf_kw' || el.id === 'adf_pkg_kw') {
      state.kw = el.value || '';
      if (ctx) ctx.render();
      return true;
    }
    if (el.id === 'adf_pick_kw') {
      state.pickerKw = el.value || '';
      renderEnrollModalBody(false);
      return true;
    }
    return false;
  }

  function handleInput(el) {
    if (!el) return false;
    if (el.id === 'adf_pick_kw') {
      state.pickerKw = el.value || '';
      renderEnrollModalBody(false);
      return true;
    }
    return false;
  }

  function handleClearSearch(targetId) {
    if (targetId === 'adf_kw' || targetId === 'adf_pkg_kw') {
      state.kw = '';
      if (ctx) ctx.render();
      return true;
    }
    return false;
  }

  function handleChange(el) {
    if (!el) return false;
    if (el.id === 'adf_modal_set') {
      state.pickerSetId = el.value || 'all';
      renderEnrollModalBody(false);
      return true;
    }
    if (el.id === 'adf_modal_type') {
      state.pickerTypeFilter = el.value || 'all';
      renderEnrollModalBody(false);
      return true;
    }
    if (el.id === 'adf_modal_hide_ext') {
      state.pickerHideExtracted = Boolean(el.checked);
      renderEnrollModalBody(false);
      return true;
    }
    if (el.id === 'adf_sandbox_pkg') {
      state.devSandboxSimPkgId = el.value || '';
      return true;
    }
    return false;
  }

  function focusProductInAdFlow(pid) {
    state.activeTab = 'intake';
    state.focusedPid = Number(pid) || 0;
    if (ctx && typeof ctx.jumpToAdAutomation === 'function') {
      ctx.jumpToAdAutomation();
    } else if (ctx) {
      ctx.render();
    }
    setTimeout(function () {
      var card = document.getElementById('adf_flow_card_' + Number(pid));
      if (card && card.scrollIntoView) {
        card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 120);
  }

  function extractFromProductTest(payload, jumpToFlow) {
    if (!ctx || !ctx.hasApi()) return Promise.resolve();
    var reqPayload = Object.assign({ onlyApproved: true }, payload || {});
    return ctx.api.extractAdCreativesFromTests(reqPayload).then(function (res) {
      applyBootstrap(res);
      if (res && res.enrolledIds && res.enrolledIds.length === 1) {
        state.focusedPid = Number(res.enrolledIds[0]);
      }
      if (jumpToFlow) {
        state.activeTab = 'intake';
        if (typeof ctx.jumpToAdAutomation === 'function') {
          ctx.jumpToAdAutomation();
        }
      } else {
        ctx.render();
      }
      if (ctx.toast) {
        ctx.toast('已送入 ' + (res.extractedCreativeCount || 0) + ' 条已确认素材进入「广告自动化流转」（默认全部本次留用，可直接选定投放形式）', 'ok');
      }
      return res;
    }).catch(function (err) {
      if (ctx.toast) ctx.toast(err.message || '送入广告流转失败', 'err');
      throw err;
    });
  }

  window.GG_AD_AUTOMATION = {
    init: function (c) {
      ctx = c;
      if (ctx && ctx.hasApi()) {
        startAlertPolling();
      }
    },
    setInitialSummary: function (s) {
      if (s && typeof s === 'object') {
        state.summary = Object.assign({}, state.summary, s);
      }
    },
    getBadgeCount: function () {
      return Number(state.summary.packageCount || state.summary.enrolledProductCount || 0);
    },
    getOpenAlertCount: function () {
      return Number(state.summary.openAlertCount || 0);
    },
    openGlobalAlertsModal: openGlobalAlertsModal,
    fetchBootstrap: fetchBootstrap,
    openExtractModal: openEnrollModal,
    focusProductInAdFlow: focusProductInAdFlow,
    extractFromProductTest: extractFromProductTest,
    renderTopLeft: renderTopLeft,
    renderTopRight: renderTopRight,
    renderView: renderView,
    handleClick: handleClick,
    handleSearchInput: handleSearchInput,
    handleClearSearch: handleClearSearch,
    handleInput: handleInput,
    handleChange: handleChange,
    handleKeydown: function () { return false; }
  };
})();
