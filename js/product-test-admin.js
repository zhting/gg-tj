/* ==========================================================
   逛逛海淘 / 逛逛运动 · 蜗牛pro「线下产品广告自动化流转中心」
   （原地升级替换原商品测试模块，覆盖 STEP 1 ~ STEP 7 全链路状态机与系统端实时报警）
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

  var FORMAT_META = {
    image: { optNo: '1', label: '投图', pkgLabel: '图片交付包', desc: '只生成 4:5 / 1:1 / 9:16 独立构图三比例成品图，不生成视频' },
    video: { optNo: '2', label: '投视频', pkgLabel: '视频交付包', desc: '只生成 9:16 成品视频 + 封面（含字幕/旁白/文字层/LOGO，前 2 秒看清产品）' },
    both: { optNo: '3', label: '图和视频都投', pkgLabel: '视频 + 图片双包', desc: '三比例成品图与 9:16 成品视频一并产出，Meta 版位覆盖最全' }
  };

  var ALERT_TYPE_LABELS = {
    AD_DISAPPROVED: 'Meta 广告被拒审',
    OUT_OF_STOCK: '产品缺货当场报警',
    OFF_SHELF: '产品下架报警',
    PRICE_MISMATCH: '站内改价偏离预警',
    NON_PAUSED_AD: '严重违规：非暂停建广告',
    INSPECT_CIRCUIT_BREAK: '四项回检连续失败熔断'
  };

  var state = {
    loaded: false,
    loading: false,
    generatingPid: 0,
    activeTab: 'intake', // 'intake' | 'packages' | 'boss' | 'metrics' | 'alerts' | 'config'
    pkgStatusFilter: 'all',
    kw: '',
    summary: {
      enrolledProductCount: 0,
      readinessPassedCount: 0,
      packageCount: 0,
      pendingReviewCount: 0,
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
    // Catalog picker state
    pickerItems: [],
    pickerSelected: {},
    pickerKw: '',
    pickerLoading: false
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

  function applyBootstrap(res) {
    if (!res) return;
    if (res.summary) state.summary = Object.assign({}, state.summary, res.summary);
    if (res.settings) state.settings = Object.assign({}, state.settings, res.settings);
    if (res.mediaCaps) state.mediaCaps = res.mediaCaps;
    if (res.openApiConfig) state.openApiConfig = res.openApiConfig;
    if (res.meta) state.meta = res.meta;
    if (Array.isArray(res.flowProducts)) state.flowProducts = res.flowProducts;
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
      if (ctx.isProductTestNav()) ctx.render();
    }
    return ctx.api.getAdAutomationBootstrap().then(function (res) {
      state.loading = false;
      applyBootstrap(res);
      if (!o.silentRender) ctx.render();
      return res;
    }).catch(function (err) {
      state.loading = false;
      if (ctx.toast) ctx.toast('加载广告流转数据失败：' + (err.message || err), 'err');
      if (ctx.isProductTestNav()) ctx.render();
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
     Topbar & Header Renderers
     ========================================================== */

  function renderTopLeft() {
    var s = state.summary;
    var bossWait = Number(s.adCreatedCount) || 0;
    var alertOpen = Number(s.openAlertCount) || 0;
    return '<div class="adm-top-l">' +
      '<h1>线下产品广告自动化流转</h1>' +
      '<span class="adm-top-sep"></span>' +
      '<div class="seg-group">' +
        '<button type="button" class="seg-btn' + (state.activeTab === 'intake' ? ' on' : '') + '" data-act="adf-tab" data-v="intake">① 建档与选形式 <span class="cnt">' + fmtNum(s.enrolledProductCount) + '</span></button>' +
        '<button type="button" class="seg-btn' + (state.activeTab === 'packages' ? ' on' : '') + '" data-act="adf-tab" data-v="packages">② 交付包与预检抽检 <span class="cnt">' + fmtNum(s.packageCount) + '</span></button>' +
        '<button type="button" class="seg-btn' + (state.activeTab === 'boss' ? ' on' : '') + (bossWait > 0 ? ' has-warn' : '') + '" data-act="adf-tab" data-v="boss">③ Jason 拍板台 <span class="cnt">' + fmtNum(bossWait) + '</span></button>' +
        '<button type="button" class="seg-btn' + (state.activeTab === 'metrics' ? ' on' : '') + '" data-act="adf-tab" data-v="metrics">④ 数据回路</button>' +
        '<button type="button" class="seg-btn' + (state.activeTab === 'alerts' ? ' on' : '') + (alertOpen > 0 ? ' has-warn' : '') + '" data-act="adf-tab" data-v="alerts">⑤ 实时报警' + (alertOpen > 0 ? ' <span class="cnt" style="background:#dc2626;color:#fff">' + alertOpen + '</span>' : '') + '</button>' +
        '<button type="button" class="seg-btn' + (state.activeTab === 'config' ? ' on' : '') + '" data-act="adf-tab" data-v="config">⑥ 规则与联调</button>' +
      '</div>' +
    '</div>';
  }

  function renderTopRight() {
    var isViewer = ctx && ctx.isViewer();
    return '<div class="adm-top-r">' +
      '<button type="button" class="btn btn-ghost btn-sm" data-act="adf-refresh">' + ico('refresh', 'sm') + ' 刷新</button>' +
      (!isViewer
        ? '<button type="button" class="btn btn-primary btn-sm" data-act="adf-open-enroll">' + ico('plus', 'sm') + ' 同步选入蜗牛购产品</button>'
        : '') +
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
        '<strong>异常即时回告（共 ' + openList.length + ' 条待当场处理 · 不等日报）</strong>' +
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
      { key: 'pending_review', label: '待检', cnt: s.pendingReviewCount, cls: '' },
      { key: 'ready', label: '可投放', cnt: s.readyCount, cls: 'is-ready', hint: 'Grok Bot 唯一取包态' },
      { key: 'ad_created', label: '已建广告', cnt: s.adCreatedCount, cls: 'is-boss', hint: 'Meta 暂停等 Jason 拍板' },
      { key: 'delivering', label: '投放中', cnt: s.deliveringCount, cls: 'is-live', hint: '按产品 ID 回传数据' },
      { key: 'paused_void', label: '已暂停 / 作废', cnt: s.pausedVoidCount, cls: 'is-dead' }
    ];
    var insight = state.meta && state.meta.closedLoopInsight;
    return '<div class="adf-sm-card">' +
      '<div class="adf-sm-top">' +
        '<div>' +
          '<span class="adf-sm-title">广告包状态机</span>' +
          '<span class="pg-m" style="margin-left:10px">流转只认状态不认人 · 选择在前、按需生成 · 成品直投零二次加工</span>' +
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
     Tab 1: STEP 1 建档门禁 + 前置投放形式选择 + 按需生成
     ========================================================== */

  function renderIntakeView() {
    var list = state.flowProducts || [];
    var kw = String(state.kw || '').trim().toLowerCase();
    if (kw) {
      list = list.filter(function (p) {
        return String(p.productId).indexOf(kw) > -1 || String(p.titleZhTw || '').toLowerCase().indexOf(kw) > -1;
      });
    }
    var isViewer = ctx && ctx.isViewer();

    var toolbar = '<div class="adf-sec-bar">' +
      '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">' +
        '<strong>STEP 1 蜗牛购产品入后台 & 投放形式前置选择</strong>' +
        '<span class="pg-m">产品 ID 全程不变 · 7 项数据齐全才解锁形式选择 · 选什么只生成什么</span>' +
      '</div>' +
      '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
        (ctx && ctx.renderSearchBox ? ctx.renderSearchBox('pt_kw', state.kw, '搜产品 ID / 繁中名称…', 220) : '') +
        (!isViewer ? '<button type="button" class="btn btn-primary btn-sm" data-act="adf-open-enroll">' + ico('plus', 'sm') + ' 从蜗牛购同步选入产品</button>' : '') +
      '</div>' +
    '</div>';

    if (!list.length) {
      return toolbar +
        '<div class="adf-empty">' +
          '<div class="adf-empty-title">暂无待流转的线下产品</div>' +
          '<p class="pg-m">线下产品先录入蜗牛购，再点击下方按钮按商品 ID 同步或从本地已同步库选入，完成 7 项建档核验后即可选择投放形式并按需生成成品广告包。</p>' +
          (!isViewer ? '<button type="button" class="btn btn-primary" style="margin-top:10px" data-act="adf-open-enroll">' + ico('plus', 'sm') + ' 选入蜗牛购产品开始流转</button>' : '') +
        '</div>';
    }

    return toolbar + '<div class="adf-prod-grid">' +
      list.map(function (item) {
        var r = item.readiness || { passed: false, passedCount: 0, checks: [] };
        var isGenerating = state.generatingPid === item.productId;
        var curFmt = item.deliveryFormat || '';
        var latestPkg = item.latestPackage;

        return '<div class="adf-prod-card' + (r.passed ? ' is-ready-arch' : ' is-incomplete') + '">' +
          '<div class="adf-prod-hd">' +
            '<img class="adf-prod-thumb" src="' + esc(item.originImageUrl || '../image/placeholder.png') + '" alt="">' +
            '<div class="adf-prod-meta">' +
              '<div class="adf-prod-idrow">' +
                '<span class="adf-pid-pill tnum">产品 ID #' + item.productId + '</span>' +
                '<span class="tag ' + (r.passed ? 'tag-ok' : 'tag-warn') + '">建档 ' + r.passedCount + '/7 ' + (r.passed ? '已齐套' : '待补全') + '</span>' +
                (latestPkg ? '<button type="button" class="tag ' + ((STATUS_META[latestPkg.status] && STATUS_META[latestPkg.status].cls) || 'tag-gray') + '" style="cursor:pointer;border:0" data-act="adf-open-pkg" data-id="' + esc(latestPkg.id) + '">' + esc(latestPkg.packageCode) + ' · ' + esc(latestPkg.statusLabel) + ' ↗</button>' : '') +
              '</div>' +
              '<div class="adf-prod-title">' + esc(item.titleZhTw || item.rawTitle) + '</div>' +
              '<div class="adf-prod-nums tnum">' +
                '<span>售价 <b>NT$' + fmtNum(item.sellPrice) + '</b></span>' +
                '<span>预估毛利 <b>' + item.grossMarginPct + '%</b></span>' +
                '<span class="' + (item.totalStock <= 0 ? 'txt-danger' : '') + '">库存 <b>' + fmtNum(item.totalStock) + ' 件</b></span>' +
              '</div>' +
            '</div>' +
            (!isViewer
              ? '<div style="display:flex;gap:6px;flex-shrink:0">' +
                  '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-edit-archive" data-pid="' + item.productId + '">编辑建档</button>' +
                  '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-del-product" data-pid="' + item.productId + '" title="移除">✕</button>' +
                '</div>'
              : '') +
          '</div>' +

          '<div class="adf-checks-row">' +
            (r.checks || []).map(function (c) {
              return '<span class="adf-chk-pill ' + (c.passed ? 'ok' : 'fail') + '" title="' + esc(c.reason) + '">' +
                (c.passed ? '✓ ' : '✕ ') + esc(c.label) +
              '</span>';
            }).join('') +
          '</div>' +

          '<div class="adf-format-box">' +
            '<div class="adf-format-lbl">前置决策 · 这个产品投什么？（生成前先定形式，三选一）</div>' +
            '<div class="adf-format-choices">' +
              ['image', 'video', 'both'].map(function (fk) {
                var fm = FORMAT_META[fk];
                var on = curFmt === fk;
                var disabled = !r.passed || isViewer || isGenerating;
                return '<button type="button" class="adf-fmt-btn' + (on ? ' on' : '') + '" data-act="adf-pick-format" data-pid="' + item.productId + '" data-fmt="' + fk + '"' + (disabled ? ' disabled' : '') + ' title="' + esc(fm.desc) + '">' +
                  '<span class="opt-no">' + fm.optNo + '</span>' +
                  '<div class="opt-txt">' +
                    '<strong>' + esc(fm.label) + '</strong>' +
                    '<span>→ ' + esc(fm.pkgLabel) + '</span>' +
                  '</div>' +
                '</button>';
              }).join('') +
            '</div>' +
          '</div>' +

          '<div class="adf-prod-foot">' +
            '<div class="pg-m" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:62%" title="' + esc(item.landingPageUrl) + '">落地页：' + esc(item.landingPageUrl || '未配置') + '</div>' +
            (!isViewer
              ? '<button type="button" class="btn btn-primary btn-sm" data-act="adf-generate-pkg" data-pid="' + item.productId + '"' + ((!r.passed || !curFmt || isGenerating) ? ' disabled' : '') + '>' +
                  (isGenerating
                    ? '正在按需生成 & 四项回检组包…'
                    : (curFmt ? ('STEP 2 按「' + FORMAT_META[curFmt].label + '」生成成品包') : '请先选择投放形式')) +
                '</button>'
              : '') +
          '</div>' +
        '</div>';
      }).join('') +
    '</div>';
  }

  /* ==========================================================
     Tab 2: STEP 2~4 交付包列表、规则预检与批次人工抽检
     ========================================================== */

  function renderPackagesView() {
    var pkgs = state.packages || [];
    var filter = state.pkgStatusFilter || 'all';
    var kw = String(state.kw || '').trim().toLowerCase();
    var isViewer = ctx && ctx.isViewer();
    var curMode = (state.settings && state.settings.samplingMode) || 'full_100';

    var precheckPassedWaitingSample = pkgs.filter(function (p) {
      return p.status === 'pending_review' && p.precheckPassed && p.samplingStatus === 'pending';
    });
    var pendingBatches = (state.samplingBatches || []).filter(function (b) { return b.status === 'pending'; });

    var filtered = pkgs.filter(function (p) {
      if (filter !== 'all' && p.status !== filter) return false;
      if (kw) {
        var hay = (p.packageCode + ' ' + p.productId + ' ' + p.titleZhTw + ' ' + p.metaCampaignId).toLowerCase();
        if (hay.indexOf(kw) < 0) return false;
      }
      return true;
    });

    var samplingBanner = '<div class="adf-batch-card">' +
      '<div class="adf-batch-l">' +
        '<div><strong>STEP 4 规则预检 + 人工批次抽检工作台</strong></div>' +
        '<div class="pg-m">规则预检（禁用词/未确认承诺/站内实时比价/LOGO完整性）不过检不进下一关；预检通过后按批次抽检解锁「可投放」。当前已过预检待抽检：<b>' + precheckPassedWaitingSample.length + '</b> 包</div>' +
      '</div>' +
      (!isViewer
        ? '<div class="adf-batch-r">' +
            '<div class="seg-group">' +
              '<button type="button" class="seg-btn' + (curMode === 'full_100' ? ' on' : '') + '" data-act="adf-set-sample-mode" data-v="full_100">首批全检 (100%)</button>' +
              '<button type="button" class="seg-btn' + (curMode === 'stable_10' ? ' on' : '') + '" data-act="adf-set-sample-mode" data-v="stable_10">稳定期抽检 (10%)</button>' +
            '</div>' +
            '<button type="button" class="btn btn-primary btn-sm" data-act="adf-create-batch"' + (!precheckPassedWaitingSample.length ? ' disabled' : '') + '>生成抽检批次 (' + precheckPassedWaitingSample.length + ')</button>' +
          '</div>'
        : '') +
    '</div>';

    var pendingBatchesHtml = pendingBatches.length
      ? '<div class="adf-pending-batches">' +
          pendingBatches.map(function (b) {
            return '<div class="adf-pbatch-item">' +
              '<div>' +
                '<span class="tag tag-purple">' + esc(b.batchCode) + '</span> ' +
                '<strong>' + (b.samplingMode === 'full_100' ? '首批全检 (100%)' : '稳定期批次抽检 (10%)') + '</strong> · ' +
                '<span class="tnum">本批共 <b>' + b.totalCount + '</b> 包，抽中核验 <b>' + b.sampledCount + '</b> 包</span> ' +
                '<span class="pg-m">（抽中样本：' + b.sampledPackageIds.map(function (id) {
                  var hit = pkgs.find(function (x) { return x.id === id; });
                  return hit ? hit.packageCode : id;
                }).join('、') + '）</span>' +
              '</div>' +
              (!isViewer
                ? '<div style="display:flex;gap:8px">' +
                    '<button type="button" class="btn btn-primary btn-xs" data-act="adf-review-batch" data-id="' + esc(b.id) + '" data-decision="approve">✓ 批次抽检通过 → 整批解锁「可投放」</button>' +
                    '<button type="button" class="btn btn-danger btn-xs" data-act="adf-review-batch" data-id="' + esc(b.id) + '" data-decision="reject">✕ 驳回整批</button>' +
                  '</div>'
                : '') +
            '</div>';
          }).join('') +
        '</div>'
      : '';

    var filterBar = '<div class="adf-sec-bar">' +
      '<div class="seg-group">' +
        [['all', '全部包 (' + pkgs.length + ')'], ['pending_review', '待检'], ['ready', '可投放'], ['ad_created', '已建广告'], ['delivering', '投放中'], ['paused_void', '已暂停/作废']].map(function (pair) {
          return '<button type="button" class="seg-btn' + (filter === pair[0] ? ' on' : '') + '" data-act="adf-pkg-filter" data-v="' + pair[0] + '">' + pair[1] + '</button>';
        }).join('') +
      '</div>' +
      (ctx && ctx.renderSearchBox ? ctx.renderSearchBox('pt_set_kw', state.kw, '搜包号 / 产品 ID / Meta ID…', 230) : '') +
    '</div>';

    if (!filtered.length) {
      return samplingBanner + pendingBatchesHtml + filterBar +
        '<div class="adf-empty"><div class="adf-empty-title">当前筛选下暂无广告交付包</div><p class="pg-m">请先在「① 建档与选形式」选定投放形式并点击按需生成。</p></div>';
    }

    return samplingBanner + pendingBatchesHtml + filterBar +
      '<div class="pg-tbl-wrap"><table class="adm-tbl">' +
        '<thead><tr>' +
          '<th>交付包号 / 产品 ID</th>' +
          '<th>投放形式 & 组装包</th>' +
          '<th>后台四项回检</th>' +
          '<th>STEP 4 规则预检</th>' +
          '<th>广告包状态</th>' +
          '<th>Meta 广告 ID / 预算</th>' +
          '<th style="text-align:right">操作</th>' +
        '</tr></thead>' +
        '<tbody>' +
          filtered.map(function (p) {
            var sm = STATUS_META[p.status] || STATUS_META.pending_review;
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
                '<div><strong>' + esc(p.packageTypeLabel) + '</strong></div>' +
                '<div class="pg-m">成品 ' + p.assets.length + ' 件 · 繁中文案 ' + p.copyGroups.length + ' 组</div>' +
              '</td>' +
              '<td>' +
                (p.inspectPassed
                  ? '<span class="tag tag-ok">✓ 四项全过</span>' + (p.retryCount > 0 ? '<div class="pg-m">自动打回重生 ' + p.retryCount + ' 次</div>' : '')
                  : '<span class="tag tag-danger">不过检</span>') +
              '</td>' +
              '<td>' +
                (p.precheckPassed
                  ? '<span class="tag tag-ok">✓ 预检通过</span>'
                  : '<span class="tag tag-danger">拦截 · ' + p.precheckIssues.length + ' 项问题</span>') +
              '</td>' +
              '<td><span class="tag ' + sm.cls + '">' + esc(sm.label) + '</span></td>' +
              '<td class="tnum">' +
                (p.metaCampaignId
                  ? '<div style="font-size:12px">Camp: <b>' + esc(p.metaCampaignId) + '</b></div>' +
                    '<div class="pg-m">Meta态: ' + esc(p.metaEffectiveStatus || 'PAUSED') + (p.approvedDailyBudget ? ' · NT$' + fmtNum(p.approvedDailyBudget) + '/日' : '') + '</div>'
                  : '<span class="pg-m">待 Grok Bot 建广告</span>') +
              '</td>' +
              '<td style="text-align:right;white-space:nowrap">' +
                '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-open-pkg" data-id="' + esc(p.id) + '">查看成品包</button> ' +
                (!isViewer && p.status === 'ready'
                  ? '<button type="button" class="btn btn-subtle btn-xs" data-act="adf-sim-grok-create" data-id="' + esc(p.id) + '" title="模拟 Grok Bot 取可投放包在 Meta 建暂停广告">模拟 Bot 建暂停广告</button> '
                  : '') +
                (!isViewer && p.status === 'ad_created'
                  ? '<button type="button" class="btn btn-primary btn-xs" data-act="adf-jump-boss">去拍板 →</button>'
                  : '') +
              '</td>' +
            '</tr>';
          }).join('') +
        '</tbody>' +
      '</table></div>';
  }

  /* ==========================================================
     Tab 3: STEP 6 Jason 后台专属拍板台
     ========================================================== */

  function renderBossConsoleView() {
    var pkgs = state.packages || [];
    var awaitingBoss = pkgs.filter(function (p) { return p.status === 'ad_created'; });
    var livePkgs = pkgs.filter(function (p) { return p.status === 'delivering'; });
    var pendingCmds = (state.approvalCommands || []).filter(function (c) { return c.status === 'pending'; });
    var isViewer = ctx && ctx.isViewer();

    var headerHtml = '<div class="adf-boss-banner">' +
      '<div>' +
        '<h3>STEP 6 后台专属拍板台（启用与预算由 Jason 拍板 → 投放）</h3>' +
        '<p class="pg-m">Grok Bot 在 Meta 建好的广告一律停在 <b>PAUSED（暂停状态）</b> 等待确认；唯有在此处确认预算并点击「拍板启用」后才下发激活指令开跑，自动化绝不越过资金红线。</p>' +
      '</div>' +
      (!isViewer && pendingCmds.length
        ? '<button type="button" class="btn btn-subtle btn-sm" data-act="adf-sim-grok-ack">模拟 Grok Bot 同步执行拍板指令 (' + pendingCmds.length + ')</button>'
        : '') +
    '</div>';

    var awaitingHtml = !awaitingBoss.length
      ? '<div class="adf-empty" style="padding:28px"><div class="adf-empty-title">当前没有等待拍板的暂停广告包</div><p class="pg-m">当广告包解锁为「可投放」并由 Grok Bot 在 Meta 建好暂停广告回填 ID 后，会自动出现在此拍板台。</p></div>'
      : '<div class="adf-boss-grid">' +
          awaitingBoss.map(function (p) {
            var suggestedDaily = Math.max(300, Math.round((p.priceSnapshot * 2.2) / 50) * 50);
            var isQueued = p.pipelineStage === 'cmd_activate_queued';
            var coverAsset = p.assets.find(function (a) { return a.role === 'image_4x5' || a.role === 'video_cover_9x16' || a.mediaType === 'image'; });
            return '<div class="adf-boss-card">' +
              '<div class="adf-boss-card-top">' +
                '<img src="' + esc((coverAsset && coverAsset.assetUrl) || p.originImageUrl || '../image/placeholder.png') + '" class="adf-boss-preview" alt="">' +
                '<div style="flex:1;min-width:0">' +
                  '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
                    '<strong class="tnum">' + esc(p.packageCode) + '</strong>' +
                    '<span class="adf-pid-inline">产品 ID #' + p.productId + '</span>' +
                    '<span class="tag tag-warn">Meta 已建 · PAUSED 暂停待拍板</span>' +
                    (isQueued ? '<span class="tag tag-blue">已拍板 · 待 Grok Bot 开启</span>' : '') +
                  '</div>' +
                  '<div style="font-weight:700;margin-top:4px">' + esc(p.titleZhTw) + '</div>' +
                  '<div class="pg-m tnum" style="margin-top:4px">售价 NT$' + fmtNum(p.priceSnapshot) + ' · 预估毛利 ' + p.grossMarginPct + '% · 保本 ROAS ' + p.breakevenRoas + ' · 现货库存 ' + fmtNum(p.liveStock != null ? p.liveStock : 0) + ' 件</div>' +
                  '<div class="pg-m tnum" style="margin-top:4px">Meta Campaign: <b>' + esc(p.metaCampaignId) + '</b> · AdSet: ' + esc(p.metaAdsetId || '-') + ' · 形式: <b>' + esc(p.packageTypeLabel) + '</b></div>' +
                  '<div style="margin-top:6px"><button type="button" class="btn btn-ghost btn-xs" data-act="adf-open-pkg" data-id="' + esc(p.id) + '">预览全部直投成品与繁中文案 →</button></div>' +
                '</div>' +
              '</div>' +
              (!isViewer
                ? '<div class="adf-boss-form">' +
                    '<div class="field"><label>拍板日预算 (NT$/日)</label><input class="inp tnum" type="number" min="100" step="50" id="boss_daily_' + esc(p.id) + '" value="' + esc(p.approvedDailyBudget || suggestedDaily) + '"></div>' +
                    '<div class="field"><label>总预算上限 (NT$ · 选填)</label><input class="inp tnum" type="number" min="100" step="100" id="boss_total_' + esc(p.id) + '" placeholder="不限或测试总预算" value="' + esc(p.approvedTotalBudget || '') + '"></div>' +
                    '<div class="field"><label>拍板备注</label><input class="inp" type="text" id="boss_note_' + esc(p.id) + '" placeholder="如：首批冷启动测款" value="' + esc(p.bossNote || '') + '"></div>' +
                    '<div class="adf-boss-btns">' +
                      '<button type="button" class="btn btn-primary" data-act="adf-boss-approve" data-id="' + esc(p.id) + '">✓ Jason 拍板启用</button>' +
                      '<button type="button" class="btn btn-danger btn-sm" data-act="adf-pkg-pause" data-id="' + esc(p.id) + '">作废</button>' +
                    '</div>' +
                  '</div>'
                : '') +
            '</div>';
          }).join('') +
        '</div>';

    var liveHtml = livePkgs.length
      ? '<div class="ai-cfg-card" style="margin-top:16px">' +
          '<div class="ai-cfg-hd"><h3>当前「投放中」广告包（' + livePkgs.length + '）</h3></div>' +
          '<div class="pg-tbl-wrap"><table class="adm-tbl"><thead><tr><th>包号 / 产品 ID</th><th>形式</th><th>拍板预算</th><th>拍板人 / 时间</th><th>累计花费 / 7日ROAS</th><th style="text-align:right">管控</th></tr></thead><tbody>' +
            livePkgs.map(function (p) {
              return '<tr>' +
                '<td class="tnum"><b>' + esc(p.packageCode) + '</b> · PID #' + p.productId + '<div class="pg-m">' + esc(p.titleZhTw) + '</div></td>' +
                '<td>' + esc(p.packageTypeLabel) + '</td>' +
                '<td class="tnum"><b>NT$' + fmtNum(p.approvedDailyBudget || 0) + '/日</b>' + (p.approvedTotalBudget ? '<div class="pg-m">总上限 NT$' + fmtNum(p.approvedTotalBudget) + '</div>' : '') + '</td>' +
                '<td>' + esc(p.approvedBy || 'Jason') + '<div class="pg-m">' + esc(p.approvedAt) + '</div></td>' +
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
     Tab 4: STEP 7 数据回路（按产品 ID 回传对账）
     ========================================================== */

  function renderMetricsLoopView() {
    var s = state.summary;
    var rows = state.productPerformance || [];
    var isViewer = ctx && ctx.isViewer();
    var insight = state.meta && state.meta.closedLoopInsight;

    var kpis = '<div class="kpi-row" style="margin-bottom:14px">' +
      '<div class="kpi-cell"><div class="k-lbl">累计广告花费</div><div class="k-val tnum">NT$' + fmtNum(s.totalSpend) + '</div><div class="k-sub">Grok Bot 按产品 ID 回传汇总</div></div>' +
      '<div class="kpi-cell"><div class="k-lbl">累计购买金额</div><div class="k-val tnum">NT$' + fmtNum(s.totalRevenue) + '</div><div class="k-sub">归因成交 ' + fmtNum(s.totalOrders) + ' 单</div></div>' +
      '<div class="kpi-cell"><div class="k-lbl">全局综合 ROAS</div><div class="k-val tnum">' + s.overallRoas + '</div><div class="k-sub">对账唯一主键：product_id</div></div>' +
      '<div class="kpi-cell"><div class="k-lbl">闭环策略反哺</div><div class="k-val" style="font-size:15px">' + (insight ? esc('优选：' + insight.recommendedFormatLabel + ' (ROAS ' + insight.avgRoas7d + ')') : '积累回传数据中') + '</div><div class="k-sub">指导下一轮选品与形式决策</div></div>' +
    '</div>';

    var bar = '<div class="adf-sec-bar">' +
      '<div><strong>STEP 7 产品级盈亏对账看板（哪个产品赚钱、哪个烧钱，一眼可查）</strong></div>' +
      (!isViewer && state.packages.length
        ? '<button type="button" class="btn btn-subtle btn-xs" data-act="adf-sim-push-metrics">模拟 Grok Bot 回传一轮 6 项成效数据</button>'
        : '') +
    '</div>';

    if (!rows.length) {
      return kpis + bar + '<div class="adf-empty"><div class="adf-empty-title">暂无回传投放数据</div><p class="pg-m">Grok Bot 调用 POST /api/external/ad-packages/metrics 按产品 ID 回传花费、曝光、点击、下单、购买金额与 7 日 ROAS 后将在此处实时汇总。</p></div>';
    }

    return kpis + bar +
      '<div class="pg-tbl-wrap"><table class="adm-tbl">' +
        '<thead><tr>' +
          '<th>产品 ID（唯一对账钥匙）</th>' +
          '<th>投放形式 / 广告包</th>' +
          '<th>花费</th>' +
          '<th>曝光 / 点击 (CTR)</th>' +
          '<th>下单</th>' +
          '<th>购买金额</th>' +
          '<th>7 日 ROAS（保本线）</th>' +
          '<th>赚钱 / 烧钱诊断</th>' +
        '</tr></thead>' +
        '<tbody>' +
          rows.map(function (r) {
            return '<tr>' +
              '<td>' +
                '<div style="display:flex;align-items:center;gap:10px">' +
                  '<img src="' + esc(r.imageUrl || '../image/placeholder.png') + '" style="width:38px;height:38px;border-radius:6px;object-fit:cover">' +
                  '<div><strong class="tnum">PID #' + r.productId + '</strong><div class="pg-m" style="max-width:190px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(r.titleZhTw) + '</div></div>' +
                '</div>' +
              '</td>' +
              '<td>' + esc(r.deliveryFormatLabel) + '<div class="pg-m tnum">' + esc(r.packageCodes.join(', ') || '-') + '</div></td>' +
              '<td class="tnum"><b>NT$' + fmtNum(r.spend) + '</b></td>' +
              '<td class="tnum">' + fmtNum(r.impressions) + ' / ' + fmtNum(r.clicks) + ' <span class="pg-m">(' + r.ctrPct + '%)</span></td>' +
              '<td class="tnum"><b>' + fmtNum(r.ordersCount) + '</b> 单</td>' +
              '<td class="tnum"><b>NT$' + fmtNum(r.purchaseValue) + '</b></td>' +
              '<td class="tnum"><b style="font-size:14px">' + r.roas7d + '</b> <span class="pg-m">(保本 ' + r.breakevenRoas + ')</span></td>' +
              '<td>' +
                (r.isProfitable
                  ? '<span class="tag tag-ok">赚钱 +NT$' + fmtNum(r.netProfitEst) + '</span>'
                  : '<span class="tag tag-danger">烧钱 NT$' + fmtNum(r.netProfitEst) + '</span>') +
              '</td>' +
            '</tr>';
          }).join('') +
        '</tbody>' +
      '</table></div>';
  }

  /* ==========================================================
     Tab 5: 系统端实时报警中心
     ========================================================== */

  function renderAlertsCenterView() {
    var list = state.alerts || [];
    var isViewer = ctx && ctx.isViewer();
    return '<div class="adf-sec-bar">' +
      '<div><strong>系统端异常即时报警中心</strong> <span class="pg-m">广告被拒审、蜗牛购同步缺货/下架、价格异动当场触发，不等日报</span></div>' +
      (!isViewer
        ? '<div style="display:flex;gap:8px">' +
            '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-scan-stock">立即巡检在投产品站内库存/价格</button>' +
            '<button type="button" class="btn btn-subtle btn-xs" data-act="adf-sim-disapproved">模拟触发 Meta 拒审报警</button>' +
          '</div>'
        : '') +
    '</div>' +
    (!list.length
      ? '<div class="adf-empty"><div class="adf-empty-title">当前系统零异常报警</div><p class="pg-m">所有在投产品库存充足、价格一致且无 Meta 拒审上报。</p></div>'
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
     Tab 6: 预检规则设置与 Grok Bot OpenAPI 对接说明
     ========================================================== */

  function renderConfigAndGrokDocView() {
    var cfg = state.settings || {};
    var caps = state.mediaCaps || {};
    var oapi = state.openApiConfig || {};
    var isViewer = ctx && ctx.isViewer();

    return '<div class="stack">' +
      '<div class="ai-cfg-card">' +
        '<div class="ai-cfg-hd">' +
          '<div><h3>宿主媒体合成与接口环境自检</h3></div>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
            '<span class="tag ' + (caps.hasPillow ? 'tag-ok' : 'tag-danger') + '">Pillow 三比例合成: ' + (caps.hasPillow ? '已就绪' : '未安装') + '</span>' +
            '<span class="tag ' + (caps.hasFfmpeg ? 'tag-ok' : 'tag-danger') + '">FFmpeg 9:16视频合成: ' + (caps.hasFfmpeg ? '已就绪' : '未安装') + '</span>' +
            '<span class="tag ' + (caps.hasCjkFont ? 'tag-ok' : 'tag-warn') + '">Noto 繁中字库: ' + (caps.hasCjkFont ? '已就绪' : '默认回退') + '</span>' +
            '<span class="tag ' + (oapi.ready ? 'tag-ok' : 'tag-warn') + '">HMAC 开放接口: ' + (oapi.ready ? ('已启用 (' + esc(oapi.appKey) + ')') : '待前往系统管理启用') + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="ai-cfg-grid" style="margin-top:10px">' +
          '<div class="field span-2"><label>站内标准投放落地页模版（自动替换 {product_id}）</label><input class="inp" id="adcfg_landing_tpl" value="' + esc(cfg.landingPageTemplate || '') + '"></div>' +
          '<div class="field"><label>默认抽检策略（STEP 4）</label>' +
            '<select class="sel" id="adcfg_sample_mode" style="width:100%">' +
              '<option value="full_100"' + (cfg.samplingMode !== 'stable_10' ? ' selected' : '') + '>首批全检 (100%)</option>' +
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
          '<thead><tr><th>HTTP 方法 & 路径</th><th>执行时机与硬性门禁</th></tr></thead>' +
          '<tbody>' +
            '<tr><td class="tnum"><code>GET /api/external/ad-packages/ready</code></td><td>Grok Bot 取包入口：<b>SQL 硬编码只返回「可投放 (ready)」状态的包</b>，非此状态一律不可见。</td></tr>' +
            '<tr><td class="tnum"><code>POST /api/external/ad-packages/:id/claim</code></td><td>领包 15 分钟幂等锁，防并发重复建广告。</td></tr>' +
            '<tr><td class="tnum"><code>POST /api/external/ad-packages/:id/meta-created</code></td><td>回填 Meta Campaign/AdSet/Ad ID；<b>强制校验 effectiveStatus === "PAUSED"</b>，否则拒绝并触发高危报警。状态进入「已建广告」。</td></tr>' +
            '<tr><td class="tnum"><code>GET /api/external/ad-packages/commands</code></td><td>拉取 Jason 在后台专属拍板台确认的 <code>ACTIVATE</code>（含预算）或 <code>PAUSE</code> 指令。</td></tr>' +
            '<tr><td class="tnum"><code>POST /api/external/ad-packages/commands/:cmdId/ack</code></td><td>Grok Bot 在 Meta 写入预算开启后回执，状态切为「投放中」。</td></tr>' +
            '<tr><td class="tnum"><code>POST /api/external/ad-packages/metrics</code></td><td>STEP 7 按唯一 <code>productId</code> 回传：花费、曝光、点击、下单、购买金额、7 日 ROAS。</td></tr>' +
            '<tr><td class="tnum"><code>POST /api/external/ad-packages/alerts</code></td><td>STEP 7 异常即时回告（如 <code>AD_DISAPPROVED</code> 广告拒审），当场触发系统顶栏与工作台红灯报警。</td></tr>' +
          '</tbody>' +
        '</table></div>' +
      '</div>' +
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
     Modals & Drawers: Enroll Woniugou Product / Edit 7-Field Archive / Package Detail
     ========================================================== */

  function openEnrollModal() {
    if (!ctx) return;
    state.pickerSelected = {};
    state.pickerLoading = true;
    renderEnrollModalBody();
    ctx.api.listProducts({ page: 1, pageSize: 30, kw: state.pickerKw || '' }).then(function (res) {
      state.pickerLoading = false;
      state.pickerItems = (res && res.items) || [];
      renderEnrollModalBody();
    }).catch(function () {
      state.pickerLoading = false;
      state.pickerItems = ctx.getLocalProducts ? ctx.getLocalProducts().slice(0, 30) : [];
      renderEnrollModalBody();
    });
  }

  function renderEnrollModalBody() {
    var enrolledSet = {};
    (state.flowProducts || []).forEach(function (x) { enrolledSet[x.productId] = true; });
    var selCount = Object.keys(state.pickerSelected).length;

    var html = '<div class="modal-hd"><h3>STEP 1 同步选入蜗牛购产品入后台</h3><button type="button" class="icon-btn" data-act="close-modal">✕</button></div>' +
      '<div class="modal-bd stack">' +
        '<div style="padding:12px;border-radius:10px;background:var(--bg-2);border:1px solid var(--border)">' +
          '<label style="font-size:12px;font-weight:700;display:block;margin-bottom:6px">方式一：输入蜗牛购商品 ID 实时拉取并建档（支持逗号分隔多个 ID）</label>' +
          '<div style="display:flex;gap:8px">' +
            '<input class="inp tnum" id="adf_wn_pids" placeholder="例如：250151, 250358（先在蜗牛购录入，此处直接同步入流转台）" style="flex:1">' +
            '<button type="button" class="btn btn-primary btn-sm" data-act="adf-enroll-by-id">同步并建档</button>' +
          '</div>' +
        '</div>' +
        '<div>' +
          '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;gap:8px">' +
            '<label style="font-size:12px;font-weight:700">方式二：从已同步本地商品库勾选（已选 ' + selCount + ' 款）</label>' +
            '<div style="display:flex;gap:6px">' +
              '<input class="inp" id="pt_pick_kw" value="' + esc(state.pickerKw) + '" placeholder="搜索已同步商品…" style="width:190px;height:30px">' +
              '<button type="button" class="btn btn-ghost btn-xs" data-act="adf-picker-search">搜索</button>' +
            '</div>' +
          '</div>' +
          '<div class="adf-picker-list">' +
            (state.pickerLoading
              ? '<div class="pg-m" style="padding:20px;text-align:center">正在加载已同步商品库…</div>'
              : (!state.pickerItems.length
                ? '<div class="pg-m" style="padding:20px;text-align:center">未找到匹配商品，可使用上方方式一直接按蜗牛购商品 ID 拉取</div>'
                : state.pickerItems.map(function (p) {
                    var pid = Number(p.id);
                    var already = Boolean(enrolledSet[pid]);
                    var checked = Boolean(state.pickerSelected[pid]);
                    var stock = p.totalStock != null ? p.totalStock : (p.stock != null ? p.stock : 0);
                    var price = p.minPrice || p.price || p.originalPrice || 0;
                    var img = p.productImageUrl || (p.carouselImages && p.carouselImages[0]) || '../image/placeholder.png';
                    return '<label class="adf-picker-row' + (checked ? ' on' : '') + (already ? ' is-disabled' : '') + '">' +
                      '<input type="checkbox" data-act="adf-picker-toggle" data-pid="' + pid + '"' + (checked ? ' checked' : '') + (already ? ' disabled' : '') + '>' +
                      '<img src="' + esc(img) + '" alt="">' +
                      '<div style="flex:1;min-width:0">' +
                        '<div style="font-weight:600;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><span class="tnum">#' + pid + '</span> ' + esc(p.title) + '</div>' +
                        '<div class="pg-m tnum">NT$' + fmtNum(price) + ' · 库存 ' + fmtNum(stock) + ' 件</div>' +
                      '</div>' +
                      (already ? '<span class="tag tag-gray">已入流转台</span>' : '') +
                    '</label>';
                  }).join(''))) +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="modal-ft">' +
        '<button type="button" class="btn btn-ghost" data-act="close-modal">取消</button>' +
        '<button type="button" class="btn btn-primary" data-act="adf-enroll-selected"' + (!selCount ? ' disabled' : '') + '>选入勾选产品 (' + selCount + ')</button>' +
      '</div>';

    ctx.openModal(html);
  }

  function openArchiveDrawer(pid) {
    var item = (state.flowProducts || []).find(function (x) { return x.productId === Number(pid); });
    if (!item || !ctx) return;
    var r = item.readiness || { checks: [] };

    var html = '<div class="drawer-hd">' +
        '<div><h3>STEP 1 产品建档 7 项齐套核验 · PID #' + item.productId + '</h3><div class="pg-m">产品 ID 全程只读锁定；数据全部绿灯后即可选定投放形式</div></div>' +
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
          '<div style="font-weight:700;font-size:12px;margin-bottom:8px">7 项齐套校验明细</div>' +
          '<div style="display:grid;gap:6px">' +
            (r.checks || []).map(function (c) {
              return '<div style="display:flex;justify-content:space-between;font-size:12px">' +
                '<span>' + (c.passed ? '🟢 ' : '🔴 ') + '<b>' + esc(c.label) + '</b>：' + esc(c.reason) + '</span>' +
                '<span class="pg-m tnum">' + esc(c.value) + '</span>' +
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

  function openPackageDrawer(pkgId) {
    var pkg = (state.packages || []).find(function (x) { return x.id === pkgId || x.packageCode === pkgId; });
    if (!pkg || !ctx) return;
    var sm = STATUS_META[pkg.status] || STATUS_META.pending_review;
    var insp = pkg.inspectReport || {};
    var isViewer = ctx.isViewer();
    var editableCopy = !isViewer && (pkg.status === 'pending_review' || pkg.status === 'paused_void');

    var imgAssets = pkg.assets.filter(function (a) { return a.mediaType === 'image' && a.role !== 'video_cover_9x16'; });
    var vidAsset = pkg.assets.find(function (a) { return a.role === 'video_9x16'; });
    var covAsset = pkg.assets.find(function (a) { return a.role === 'video_cover_9x16'; });

    var html = '<div class="drawer-hd">' +
        '<div>' +
          '<div style="display:flex;align-items:center;gap:8px">' +
            '<h3 class="tnum">' + esc(pkg.packageCode) + ' · ' + esc(pkg.packageTypeLabel) + '</h3>' +
            '<span class="tag ' + sm.cls + '">' + esc(sm.label) + '</span>' +
            '<span class="adf-pid-inline">PID #' + pkg.productId + '</span>' +
          '</div>' +
          '<div class="pg-m">' + esc(pkg.titleZhTw) + ' · 快照价 NT$' + fmtNum(pkg.priceSnapshot) + ' · 包内容严格匹配「' + esc(pkg.deliveryFormatLabel) + '」零多余素材</div>' +
        '</div>' +
        '<button type="button" class="icon-btn" data-act="close-modal">✕</button>' +
      '</div>' +
      '<div class="drawer-bd stack">' +

        '<div class="adf-insp-box">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">' +
            '<strong>后台回检四项（全部通过才组装入包）</strong>' +
            '<span class="pg-m">检验尝试：第 ' + (insp.attemptsUsed || 1) + ' 次通过</span>' +
          '</div>' +
          '<div class="adf-insp-grid">' +
            ((insp.checks && insp.checks.length) ? insp.checks : [
              { label: '产品与原图一致（颜色/形状/件数未变形）', passed: true },
              { label: '画面无乱入文字、无伪 LOGO', passed: true },
              { label: '前 2 秒看清产品是什么', passed: true },
              { label: '比例与分辨率正确', passed: true }
            ]).map(function (c) {
              return '<div class="adf-insp-item ' + (c.passed ? 'ok' : 'fail') + '">' + (c.passed ? '✓ ' : '✕ ') + esc(c.label) + '</div>';
            }).join('') +
          '</div>' +
        '</div>' +

        '<div class="adf-precheck-box ' + (pkg.precheckPassed ? 'is-ok' : 'is-err') + '">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">' +
            '<strong>STEP 4 规则预检：' + (pkg.precheckPassed ? '✓ 禁用词 / 未确认承诺 / 站内实时价格 / LOGO 完整性全部通过' : ('✕ 发现 ' + pkg.precheckIssues.length + ' 项合规问题（已拦截不进下一关）')) + '</strong>' +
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
              '<div style="font-weight:700;font-size:13px;margin-bottom:8px">成品 9:16 直投视频（1080×1920 · 含前 2 秒清晰主体 + 繁中字幕 + 旁白音轨 + 官方 LOGO + 封面）</div>' +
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
          '<div style="font-weight:700;font-size:13px;margin-bottom:8px">繁中直投文案组（' + pkg.copyGroups.length + ' 组不同切入角）</div>' +
          '<div class="stack" style="gap:10px">' +
            pkg.copyGroups.map(function (g, idx) {
              return '<div style="padding:12px;border-radius:10px;border:1px solid var(--border);background:var(--bg-2)">' +
                '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">' +
                  '<strong>第 ' + (idx + 1) + ' 组 · ' + esc(g.angle || '核心卖点') + '</strong>' +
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

  function handleClick(act, el) {
    if (!ctx) return false;
    if (act === 'adf-tab') {
      state.activeTab = el.getAttribute('data-v') || 'intake';
      ctx.render();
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
      openEnrollModal();
      return true;
    }
    if (act === 'adf-picker-search') {
      var kwInp = document.getElementById('pt_pick_kw');
      state.pickerKw = kwInp ? kwInp.value.trim() : '';
      state.pickerLoading = true;
      renderEnrollModalBody();
      ctx.api.listProducts({ page: 1, pageSize: 30, kw: state.pickerKw }).then(function (res) {
        state.pickerLoading = false;
        state.pickerItems = (res && res.items) || [];
        renderEnrollModalBody();
      }).catch(function () {
        state.pickerLoading = false;
        renderEnrollModalBody();
      });
      return true;
    }
    if (act === 'adf-picker-toggle') {
      var pid = Number(el.getAttribute('data-pid'));
      if (el.checked) state.pickerSelected[pid] = true;
      else delete state.pickerSelected[pid];
      renderEnrollModalBody();
      return true;
    }
    if (act === 'adf-enroll-by-id') {
      var idInp = document.getElementById('adf_wn_pids');
      var raw = idInp ? idInp.value.trim() : '';
      if (!raw) { ctx.toast('请输入蜗牛购商品 ID', 'warn'); return true; }
      ctx.api.enrollAdFlowProducts({ woniugouProductId: raw, forceSyncWoniugou: true }).then(function (res) {
        applyBootstrap(res);
        ctx.closeModal();
        ctx.toast('已同步并选入 ' + (res.enrolledIds ? res.enrolledIds.length : 0) + ' 款产品', 'ok');
        ctx.render();
      }).catch(function (err) { ctx.toast(err.message || '同步失败', 'err'); });
      return true;
    }
    if (act === 'adf-enroll-selected') {
      var pids = Object.keys(state.pickerSelected).map(Number).filter(Boolean);
      if (!pids.length) return true;
      ctx.api.enrollAdFlowProducts({ productIds: pids }).then(function (res) {
        applyBootstrap(res);
        ctx.closeModal();
        ctx.toast('已选入 ' + pids.length + ' 款产品进入 STEP 1 建档', 'ok');
        ctx.render();
      }).catch(function (err) { ctx.toast(err.message || '选入失败', 'err'); });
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
        ctx.toast(res.readiness && res.readiness.passed ? '7 项建档全部齐套，已解锁投放形式选择' : '已保存，仍有未齐套项请补全', res.readiness && res.readiness.passed ? 'ok' : 'warn');
        ctx.render();
      }).catch(function (err) { ctx.toast(err.message || '保存失败', 'err'); });
      return true;
    }
    if (act === 'adf-del-product') {
      var delPid = Number(el.getAttribute('data-pid'));
      ctx.openConfirm({
        title: '移除流转台产品 #' + delPid,
        message: '确定将该产品从流转建档台移除吗？（不影响商品库原始数据）',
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
      ctx.api.updateAdFlowProduct(fmtPid, { deliveryFormat: fmt }).then(function (res) {
        applyBootstrap(res);
        ctx.toast('已锁定投放形式：' + (FORMAT_META[fmt] ? FORMAT_META[fmt].label : fmt), 'ok');
        ctx.render();
      }).catch(function (err) { ctx.toast(err.message || '形式选择失败', 'err'); });
      return true;
    }
    if (act === 'adf-generate-pkg') {
      var genPid = Number(el.getAttribute('data-pid'));
      state.generatingPid = genPid;
      ctx.render();
      ctx.api.generateAdPackage(genPid, {}).then(function (res) {
        state.generatingPid = 0;
        applyBootstrap(res);
        ctx.toast('成品包 ' + res.packageCode + ' 已通过四项回检并组装完成！', 'ok');
        state.activeTab = 'packages';
        state.pkgStatusFilter = 'all';
        ctx.render();
        openPackageDrawer(res.packageId);
      }).catch(function (err) {
        state.generatingPid = 0;
        ctx.toast(err.message || '生成成品包失败', 'err');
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
        ctx.toast(res.passed ? '规则预检全部通过！' : ('仍有 ' + res.issues.length + ' 项预检问题'), res.passed ? 'ok' : 'warn');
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
        ctx.toast(res.passed ? '文案已更新且规则预检通过！' : '文案已保存，请继续修正剩余预检问题', res.passed ? 'ok' : 'warn');
      }).catch(function (err) { ctx.toast(err.message || '保存文案失败', 'err'); });
      return true;
    }
    if (act === 'adf-set-sample-mode') {
      var smode = el.getAttribute('data-v');
      ctx.api.saveAdAutomationSettings({ samplingMode: smode }).then(function (res) {
        state.settings = res.settings;
        ctx.toast('已切换抽检策略为：' + (smode === 'stable_10' ? '稳定期批次抽检 10%' : '首批全检 100%'), 'ok');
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
    if (act === 'adf-review-batch') {
      var bid = el.getAttribute('data-id');
      var dec = el.getAttribute('data-decision');
      ctx.api.reviewAdSamplingBatch(bid, { decision: dec }).then(function (res) {
        applyBootstrap(res);
        ctx.toast(dec === 'approve' ? ('抽检通过！已解锁 ' + res.unlockedCount + ' 个包进入「可投放」状态') : '已整批驳回该抽检批次', dec === 'approve' ? 'ok' : 'warn');
        ctx.render();
      }).catch(function (err) { ctx.toast(err.message || '审批批次失败', 'err'); });
      return true;
    }
    if (act === 'adf-sim-grok-create') {
      var simPkgId = el.getAttribute('data-id');
      ctx.api.simulateGrokBot({ action: 'create_meta_paused', packageId: simPkgId }).then(function (res) {
        applyBootstrap(res);
        ctx.toast('Grok Bot 已原样取包在 Meta 建出 PAUSED 暂停广告并回填 ID，请前往 Jason 拍板台启用', 'ok');
        ctx.render();
      }).catch(function (err) { ctx.toast(err.message || '模拟建广告失败', 'err'); });
      return true;
    }
    if (act === 'adf-boss-approve') {
      var bPkgId = el.getAttribute('data-id');
      var dailyVal = Number((document.getElementById('boss_daily_' + bPkgId) || {}).value || 0);
      var totalRaw = (document.getElementById('boss_total_' + bPkgId) || {}).value;
      var noteVal = (document.getElementById('boss_note_' + bPkgId) || {}).value || '';
      ctx.api.bossApproveAdPackage(bPkgId, {
        dailyBudget: dailyVal,
        totalBudget: totalRaw ? Number(totalRaw) : null,
        note: noteVal,
        approverName: 'Jason'
      }).then(function (res) {
        applyBootstrap(res);
        ctx.toast('Jason 拍板已确认预算 NT$' + fmtNum(dailyVal) + '/日！激活指令已下发至 Grok Bot 队列', 'ok');
        ctx.render();
      }).catch(function (err) { ctx.toast(err.message || '拍板失败', 'err'); });
      return true;
    }
    if (act === 'adf-sim-grok-ack') {
      ctx.api.simulateGrokBot({ action: 'ack_all_commands' }).then(function (res) {
        applyBootstrap(res);
        ctx.toast('Grok Bot 已在 Meta 写入预算并切换 ACTIVE，状态已进入「投放中」', 'ok');
        ctx.render();
      }).catch(function (err) { ctx.toast(err.message || '执行回执失败', 'err'); });
      return true;
    }
    if (act === 'adf-pkg-pause') {
      var pId = el.getAttribute('data-id');
      ctx.openConfirm({
        title: '暂停 / 作废该广告包',
        message: '确认立即暂停或作废该广告包（若已在 Meta 建广告将同步向 Grok Bot 下发关停指令）？',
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
        ctx.toast('已按 product_id 回传 ' + recs.length + ' 款产品成效指标', 'ok');
        ctx.render();
      }).catch(function (err) { ctx.toast(err.message || '回传失败', 'err'); });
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
    if (act === 'adf-sim-disapproved') {
      var refPkg = state.packages[0];
      var refPid = refPkg ? refPkg.productId : ((state.flowProducts[0] && state.flowProducts[0].productId) || 250151);
      ctx.api.simulateGrokBot({
        action: 'trigger_alert',
        alertType: 'AD_DISAPPROVED',
        productId: refPid,
        packageId: refPkg ? refPkg.id : '',
        detail: 'Meta 审核反馈：广告素材或落地页触发政策复审（Grok Bot 实时捕获当场回告）'
      }).then(function (res) {
        applyBootstrap(res);
        ctx.toast('【当场报警】收到 Meta 广告拒审即时回告！', 'err');
        ctx.render();
      }).catch(function (err) { ctx.toast(err.message || '触发失败', 'err'); });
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
        state.settings = res.settings;
        ctx.toast('流转与规则预检配置已保存', 'ok');
        ctx.render();
      }).catch(function (err) { ctx.toast(err.message || '保存失败', 'err'); });
      return true;
    }
    return false;
  }

  function handleSearchInput(el, immediate) {
    if (!el) return false;
    if (el.id === 'pt_kw' || el.id === 'pt_set_kw') {
      state.kw = el.value || '';
      if (immediate && ctx) ctx.render();
      else if (ctx) ctx.render();
      return true;
    }
    if (el.id === 'pt_pick_kw' && immediate) {
      handleClick('adf-picker-search', el);
      return true;
    }
    return false;
  }

  function handleClearSearch(targetId) {
    if (targetId === 'pt_kw' || targetId === 'pt_set_kw') {
      state.kw = '';
      if (ctx) ctx.render();
      return true;
    }
    return false;
  }

  window.GG_PRODUCT_TEST = {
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
    fetchSets: fetchBootstrap,
    openAiCreateModal: openEnrollModal,
    openManualPickerModal: openEnrollModal,
    renderTopLeft: renderTopLeft,
    renderTopRight: renderTopRight,
    renderView: renderView,
    handleClick: handleClick,
    handleSearchInput: handleSearchInput,
    handleClearSearch: handleClearSearch,
    handleInput: function () { return false; },
    handleChange: function () { return false; },
    handleKeydown: function () { return false; }
  };
})();
