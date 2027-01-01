/* ==========================================================
   逛逛运动 · 蜗牛pro「商品测试」工作台
   - 支持 AI 从商品库智能选品建立测试集 & 手动选择具体商品建立/补充测试集
   - 支持每个商品的智能默认测试配置（测试金额/日预算/周期/渠道/出价/受众/目标CPA/ROAS/CTR/止损线/放量规则），默认值智能定义且均可自由修改与一键恢复
   - 支持每个商品独立的「测试创意库」，手动触发 AI 生成多角度测试创意及可选 AI 创意配图，支持手工新建/编辑/复制/采纳/删除
   ========================================================== */
(function () {
  'use strict';

  var ctx = null;

  var STRATEGY_LABELS = {
    balanced: '综合潜力优选',
    new_arrival: '新品首发测款',
    high_margin: '高毛利爆品测款',
    seasonal: '应季风口测款',
    clearance: '高库存动销测款'
  };
  var STRATEGY_DESCS = {
    balanced: '兼顾毛利空间、库存健康度、应季适配与未测新品优先',
    new_arrival: '优先筛选最新入库、尚未测款且库存完整的商品',
    high_margin: '优先筛选毛利率与溢价空间更高、抗投流成本能力强的商品',
    seasonal: '贴合当前季节与高频刚需品类，抢占季节流量窗口',
    clearance: '优先筛选库存深度高、急需测款起量加速周转的商品'
  };
  var BUDGET_PROFILES = {
    conservative: '保守稳健（低试错预算）',
    balanced: '标准均衡（推荐）',
    aggressive: '积极冲量（更快收集信号）'
  };
  var CHANNEL_LABELS = {
    meta_fb: 'Facebook',
    meta_ig: 'Instagram',
    tiktok: 'TikTok',
    google_pmax: 'Google PMax',
    line_lap: 'LINE LAP'
  };
  var BID_LABELS = {
    lowest_cost: '最低单次成效 (Lowest Cost)',
    cost_cap: '成本上限 (Cost Cap)',
    roas_goal: '目标 ROAS 出价'
  };
  var SET_STATUS_META = {
    draft: { label: '草稿待启', cls: 'tag-gray' },
    testing: { label: '测试进行中', cls: 'tag-blue' },
    completed: { label: '测试完成', cls: 'tag-ok' },
    archived: { label: '已归档', cls: 'tag-gray' }
  };
  var ITEM_STATUS_META = {
    pending: { label: '待测试', cls: 'tag-gray' },
    testing: { label: '测试中', cls: 'tag-blue' },
    passed: { label: '通过放量', cls: 'tag-ok' },
    paused: { label: '已暂停', cls: 'tag-warn' },
    eliminated: { label: '已淘汰', cls: 'tag-danger' }
  };
  var CREATIVE_TYPE_LABELS = {
    image_ad: '图文单图',
    carousel: '轮播多图',
    short_video: '短视频脚本',
    ugc_review: 'UGC 种草'
  };
  var CREATIVE_STATUS_META = {
    draft: { label: '待审核', cls: 'tag-gray' },
    approved: { label: '已采纳', cls: 'tag-ok' },
    testing: { label: '投放中', cls: 'tag-blue' },
    winner: { label: '跑量爆款', cls: 'tag-purple' },
    rejected: { label: '已淘汰', cls: 'tag-danger' }
  };

  var state = {
    viewTab: 'sets', // 'sets' | 'all'
    summary: null,
    sets: [],
    activeSetId: '',
    loading: false,
    loaded: false,
    busy: false,
    error: '',
    filter: {
      kw: '',
      status: 'all',
      channel: 'all'
    },
    checked: {},
    // Manual picker modal state
    picker: null,
    // Creative drawer state
    creativeDrawer: null,
    // Item config drawer state
    configItemId: '',
    // Offline fallback store
    offlineLoaded: false
  };

  function esc(s) { return ctx ? ctx.esc(s) : String(s == null ? '' : s); }
  function ico(n, cls) { return ctx ? ctx.ico(n, cls) : ''; }
  function fmtInt(n) { return Math.round(Number(n) || 0).toLocaleString('en-US'); }
  function fmtCurrency(val, cur) {
    var c = cur || 'TWD';
    var sym = c === 'USD' ? '$' : (c === 'CNY' ? '¥' : 'NT$');
    return sym + fmtInt(val);
  }
  function nowStr() {
    var d = new Date();
    var pad = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' '
      + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }

  function init(bridge) {
    ctx = bridge;
  }

  function setInitialSummary(summary) {
    if (summary && typeof summary === 'object') {
      state.summary = Object.assign({}, state.summary || {}, summary);
    }
  }

  function getBadgeCount() {
    if (state.summary && state.summary.itemCount != null) return Number(state.summary.itemCount) || 0;
    return state.sets.reduce(function (acc, s) { return acc + (s.itemCount || 0); }, 0);
  }

  function canWrite() {
    return !(ctx && ctx.isViewer && ctx.isViewer());
  }

  /* ---------- 离线演示回退计算（无后端静态打开时） ---------- */
  function offlineComputeSmart(p, profile) {
    var sellPrice = Math.round(Number(p.minPrice) || Number(p.maxPrice) || Number(p.originalPrice) || 680);
    var estCost = Math.round(sellPrice * 0.42);
    var margin = Math.max(0.2, (sellPrice - estCost) / Math.max(1, sellPrice));
    var mult = profile === 'conservative' ? 0.75 : (profile === 'aggressive' ? 1.35 : 1.0);
    var days = sellPrice < 450 ? 4 : (sellPrice >= 1200 ? 7 : 5);
    var targetCpa = Math.max(80, Math.round((sellPrice * margin * 0.56) / 10) * 10);
    var targetRoas = Number(Math.max(1.8, Math.min(4.8, (1 / margin) * 1.15)).toFixed(1));
    var daily = Math.max(250, Math.round(((targetCpa * 5.5 * mult) / days) / 50) * 50);
    var budget = daily * days;
    var stopLoss = Math.max(250, Math.round(Math.min(budget * 0.5, Math.max(targetCpa * 1.5, daily * 1.2)) / 50) * 50);
    var smart = {
      testBudget: budget,
      dailyBudget: daily,
      testDays: days,
      budgetCurrency: 'TWD',
      channel: sellPrice < 750 ? 'meta_ig' : 'meta_fb',
      bidStrategy: sellPrice >= 1200 ? 'cost_cap' : 'lowest_cost',
      targetAudience: '台湾 22-38岁 女性 · 日常穿搭/电商高复购人群',
      targetCpa: targetCpa,
      targetRoas: targetRoas,
      targetCtr: sellPrice < 500 ? 2.2 : 1.8,
      stopLossSpend: stopLoss,
      scaleRule: '消耗满 NT$' + Math.round(budget * 0.6 / 50) * 50 + ' 且 ROAS ≥ ' + targetRoas + ' → 晋级放量；消耗达 NT$' + stopLoss + ' 零加购 → 止损淘汰',
      creativeCountPlan: sellPrice >= 1100 ? 4 : 3,
      priorityScore: 84,
      selectionReason: '预估毛利率 ' + Math.round(margin * 100) + '% · 主力客单价带 · 现货充足',
      rationale: '按售价 NT$' + sellPrice + '（预估毛利 ' + Math.round(margin * 100) + '%）推算目标 CPA ≤ NT$' + targetCpa + '、ROAS ≥ ' + targetRoas + '，日预算 NT$' + daily + ' × ' + days + '天。'
    };
    return smart;
  }

  function ensureOfflineLoaded() {
    if (state.offlineLoaded) return;
    state.offlineLoaded = true;
    try {
      var raw = localStorage.getItem('gg_product_test_offline_v1');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.sets)) {
          state.sets = parsed.sets;
          state.offlineCreatives = parsed.creatives || {};
          if (state.sets.length && !state.activeSetId) state.activeSetId = state.sets[0].id;
          recalcOfflineSummary();
          return;
        }
      }
    } catch (e) {}
    state.sets = [];
    state.offlineCreatives = {};
    recalcOfflineSummary();
  }

  function saveOfflineState() {
    if (ctx && ctx.hasApi()) return;
    try {
      localStorage.setItem('gg_product_test_offline_v1', JSON.stringify({
        sets: state.sets,
        creatives: state.offlineCreatives || {}
      }));
    } catch (e) {}
  }

  function recalcOfflineSummary() {
    var crMap = state.offlineCreatives || {};
    var itemCnt = 0, testingCnt = 0, passedCnt = 0, pendingCnt = 0, budgetSum = 0;
    var pidSet = {};
    state.sets.forEach(function (s) {
      var items = s.items || [];
      s.itemCount = items.length;
      s.testingCount = items.filter(function (i) { return i.status === 'testing'; }).length;
      s.passedCount = items.filter(function (i) { return i.status === 'passed'; }).length;
      s.totalBudget = items.reduce(function (a, i) { return a + (Number(i.testBudget) || 0); }, 0);
      var cTot = 0;
      items.forEach(function (it) {
        itemCnt++;
        pidSet[it.productId] = true;
        if (it.status === 'testing') testingCnt++;
        else if (it.status === 'passed') passedCnt++;
        else if (it.status === 'pending') pendingCnt++;
        budgetSum += Number(it.testBudget) || 0;
        var list = crMap[it.productId] || [];
        it.creativeStats = {
          total: list.length,
          approved: list.filter(function (c) { return c.status === 'approved' || c.status === 'testing' || c.status === 'winner'; }).length,
          winner: list.filter(function (c) { return c.status === 'winner'; }).length,
          aiCount: list.filter(function (c) { return c.source === 'ai'; }).length,
          hasImage: list.filter(function (c) { return !!c.imageUrl; }).length
        };
        cTot += list.length;
      });
      s.creativeTotal = cTot;
    });
    var crTotal = 0, crApp = 0, crAi = 0;
    Object.keys(crMap).forEach(function (pid) {
      (crMap[pid] || []).forEach(function (c) {
        crTotal++;
        if (c.status === 'approved' || c.status === 'testing' || c.status === 'winner') crApp++;
        if (c.source === 'ai') crAi++;
      });
    });
    state.summary = {
      setCount: state.sets.length,
      testingSetCount: state.sets.filter(function (s) { return s.status === 'testing'; }).length,
      draftSetCount: state.sets.filter(function (s) { return s.status === 'draft'; }).length,
      itemCount: itemCnt,
      uniqueProductCount: Object.keys(pidSet).length,
      pendingItemCount: pendingCnt,
      testingItemCount: testingCnt,
      passedItemCount: passedCnt,
      totalBudgetTwd: Math.round(budgetSum),
      creativeCount: crTotal,
      approvedCreativeCount: crApp,
      aiCreativeCount: crAi
    };
  }

  /* ---------- 数据拉取与同步 ---------- */
  function applyServerPayload(res, preferSetId) {
    if (!res) return;
    if (res.summary) state.summary = res.summary;
    if (Array.isArray(res.sets)) state.sets = res.sets;
    if (preferSetId && state.sets.some(function (s) { return s.id === preferSetId; })) {
      state.activeSetId = preferSetId;
    } else if (!state.activeSetId || !state.sets.some(function (s) { return s.id === state.activeSetId; })) {
      state.activeSetId = state.sets.length ? state.sets[0].id : '';
    }
    // Prune stale checks
    var validIds = {};
    state.sets.forEach(function (s) {
      (s.items || []).forEach(function (it) { validIds[it.id] = true; });
    });
    Object.keys(state.checked).forEach(function (id) {
      if (!validIds[id]) delete state.checked[id];
    });
  }

  function fetchSets(opts) {
    if (!ctx || !ctx.hasApi()) {
      ensureOfflineLoaded();
      state.loading = false;
      state.loaded = true;
      if (ctx) ctx.render();
      return Promise.resolve(null);
    }
    state.loading = true;
    state.error = '';
    if (!opts || !opts.silentRender) ctx.render();
    return ctx.api.listProductTestSets().then(function (res) {
      state.loading = false;
      state.loaded = true;
      state.error = '';
      applyServerPayload(res, opts && opts.preferSetId);
      if (ctx && ctx.isProductTestNav()) ctx.render();
      return res;
    }).catch(function (err) {
      state.loading = false;
      state.loaded = true;
      state.error = (err && err.message) || '加载商品测试集失败';
      if (ctx && ctx.isProductTestNav()) ctx.render();
      return null;
    });
  }

  function getActiveSet() {
    return state.sets.find(function (s) { return s.id === state.activeSetId; }) || state.sets[0] || null;
  }

  function getAllItems() {
    var out = [];
    state.sets.forEach(function (s) {
      (s.items || []).forEach(function (it) {
        out.push(Object.assign({}, it, { _setName: s.name, _setCode: s.code, _setStatus: s.status }));
      });
    });
    return out;
  }

  function findItemById(itemId) {
    for (var i = 0; i < state.sets.length; i++) {
      var arr = state.sets[i].items || [];
      for (var j = 0; j < arr.length; j++) {
        if (arr[j].id === itemId) return { item: arr[j], set: state.sets[i] };
      }
    }
    return null;
  }

  function getVisibleItems() {
    var raw = state.viewTab === 'all'
      ? getAllItems()
      : (getActiveSet() ? (getActiveSet().items || []) : []);
    var kw = String(state.filter.kw || '').trim().toLowerCase();
    var st = state.filter.status || 'all';
    var ch = state.filter.channel || 'all';
    return raw.filter(function (it) {
      if (st !== 'all' && it.status !== st) return false;
      if (ch !== 'all' && it.channel !== ch) return false;
      if (kw) {
        var hay = [
          it.productId,
          it.product && it.product.title,
          it.product && it.product.catText,
          it.selectionReason,
          it.targetAudience,
          it._setCode,
          it._setName
        ].join(' ').toLowerCase();
        if (hay.indexOf(kw) < 0) return false;
      }
      return true;
    });
  }

  /* ---------- 顶栏渲染 ---------- */
  function renderTopLeft() {
    var s = state.summary || {};
    var setCnt = s.setCount != null ? s.setCount : state.sets.length;
    var itemCnt = s.itemCount != null ? s.itemCount : getAllItems().length;
    return '<div class="adm-top-l">' +
      '<h1>商品测试</h1>' +
      '<span class="adm-top-sep"></span>' +
      '<div class="seg-group">' +
        '<button type="button" class="seg-btn' + (state.viewTab !== 'all' ? ' on' : '') + '" data-act="pt-view-tab" data-v="sets">测试集 <span class="cnt tnum">' + fmtInt(setCnt) + '</span></button>' +
        '<button type="button" class="seg-btn' + (state.viewTab === 'all' ? ' on' : '') + '" data-act="pt-view-tab" data-v="all">全部待测商品 <span class="cnt tnum">' + fmtInt(itemCnt) + '</span></button>' +
      '</div>' +
    '</div>';
  }

  function renderTopRight() {
    var writable = canWrite();
    return '<div class="adm-top-r">' +
      '<button type="button" class="btn btn-ghost btn-sm" data-act="pt-refresh"' + (state.loading ? ' disabled' : '') + '>' + ico('refresh', 'sm') + ' 刷新</button>' +
      (writable
        ? '<button type="button" class="btn btn-ghost btn-sm" data-act="pt-open-manual" data-v="new">' + ico('plus', 'sm') + ' 手动建测试集</button>' +
          '<button type="button" class="btn btn-primary btn-sm" data-act="pt-open-ai" data-v="new"' + (state.busy ? ' disabled' : '') + '>' + ico('sparkles', 'sm') + (state.busy ? ' AI 选品中…' : ' AI 智能选品建集') + '</button>'
        : '') +
    '</div>';
  }

  /* ---------- KPI 摘要条 ---------- */
  function renderKpis() {
    var s = state.summary || {
      setCount: 0, testingSetCount: 0, draftSetCount: 0,
      itemCount: 0, pendingItemCount: 0, testingItemCount: 0, passedItemCount: 0,
      totalBudgetTwd: 0, creativeCount: 0, approvedCreativeCount: 0, aiCreativeCount: 0
    };
    var avgBudget = s.itemCount > 0 ? Math.round(s.totalBudgetTwd / s.itemCount) : 0;
    return '<div class="kpi-strip">' +
      '<div class="kpi-cell">' +
        '<div class="k-lbl">测试集数量</div>' +
        '<div class="k-val tnum">' + fmtInt(s.setCount) + '</div>' +
        '<div class="k-sub tnum">测试中 ' + fmtInt(s.testingSetCount) + ' · 草稿 ' + fmtInt(s.draftSetCount) + '</div>' +
      '</div>' +
      '<div class="kpi-cell">' +
        '<div class="k-lbl">测试集商品总数</div>' +
        '<div class="k-val tnum">' + fmtInt(s.itemCount) + '</div>' +
        '<div class="k-sub tnum">待测 ' + fmtInt(s.pendingItemCount) + ' · 测试中 ' + fmtInt(s.testingItemCount) + ' · 通过放量 ' + fmtInt(s.passedItemCount) + '</div>' +
      '</div>' +
      '<div class="kpi-cell">' +
        '<div class="k-lbl">规划测试总预算</div>' +
        '<div class="k-val tnum">NT$' + fmtInt(s.totalBudgetTwd) + '</div>' +
        '<div class="k-sub tnum">均单品预算 NT$' + fmtInt(avgBudget) + ' · 默认值智能测算</div>' +
      '</div>' +
      '<div class="kpi-cell">' +
        '<div class="k-lbl">商品创意库素材</div>' +
        '<div class="k-val tnum" style="color:var(--ok)">' + fmtInt(s.creativeCount) + '</div>' +
        '<div class="k-sub tnum">已采纳/投放 ' + fmtInt(s.approvedCreativeCount) + ' · AI 生成 ' + fmtInt(s.aiCreativeCount) + '</div>' +
      '</div>' +
    '</div>';
  }

  /* ---------- 测试集切换条 & 当前集详情条 ---------- */
  function renderSetBar() {
    if (state.viewTab === 'all' || !state.sets.length) return '';
    var active = getActiveSet();
    var writable = canWrite();
    var pills = state.sets.map(function (s) {
      var isOn = active && s.id === active.id;
      var srcBadge = s.source === 'ai'
        ? '<span class="pt-mini-badge is-ai">AI</span>'
        : (s.source === 'hybrid' ? '<span class="pt-mini-badge is-hybrid">混合</span>' : '<span class="pt-mini-badge">手工</span>');
      return '<button type="button" class="pt-set-pill' + (isOn ? ' on' : '') + '" data-act="pt-select-set" data-id="' + esc(s.id) + '">' +
        '<span class="pt-set-code tnum">' + esc(s.code) + '</span>' +
        '<span class="pt-set-name">' + esc(s.name) + '</span>' +
        srcBadge +
        '<span class="pt-set-cnt tnum">' + fmtInt(s.itemCount) + '</span>' +
      '</button>';
    }).join('');

    var stMeta = active ? (SET_STATUS_META[active.status] || SET_STATUS_META.draft) : SET_STATUS_META.draft;
    var activeDetail = active
      ? '<div class="pt-set-meta">' +
          '<div class="pt-set-meta-l">' +
            '<span class="dp-code">' + esc(active.code) + '</span>' +
            '<strong class="pt-set-title">' + esc(active.name) + '</strong>' +
            '<span class="tag ' + stMeta.cls + '">' + esc(stMeta.label) + '</span>' +
            '<span class="tag tag-gray">' + esc(STRATEGY_LABELS[active.strategy] || '综合优选') + '</span>' +
            '<span class="pg-m tnum">共 ' + fmtInt(active.itemCount) + ' 款 · 预算合计 NT$' + fmtInt(active.totalBudget) + ' · 创意 ' + fmtInt(active.creativeTotal) + ' 条</span>' +
          '</div>' +
          '<div class="pt-set-meta-r">' +
            (writable
              ? '<select class="sel pt-set-status-sel" data-pt-set-status="' + esc(active.id) + '" title="切换测试集状态">' +
                  Object.keys(SET_STATUS_META).map(function (k) {
                    return '<option value="' + k + '"' + (active.status === k ? ' selected' : '') + '>' + SET_STATUS_META[k].label + '</option>';
                  }).join('') +
                '</select>' +
                '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-open-manual" data-v="append" data-id="' + esc(active.id) + '">' + ico('plus', 'sm') + ' 手动添加商品</button>' +
                '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-open-ai" data-v="append" data-id="' + esc(active.id) + '">' + ico('sparkles', 'sm') + ' AI 补充选品</button>' +
                '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-edit-set" data-id="' + esc(active.id) + '">' + ico('edit', 'sm') + ' 编辑</button>' +
                '<button type="button" class="btn btn-subtle is-danger btn-icon sm" data-act="pt-del-set" data-id="' + esc(active.id) + '" title="删除此测试集">' + ico('trash', 'sm') + '</button>'
              : '') +
          '</div>' +
          (active.aiSummary
            ? '<div class="pt-set-summary">' + ico('sparkles', 'sm') + '<span>' + esc(active.aiSummary) + '</span></div>'
            : '') +
        '</div>'
      : '';

    return '<div class="pg-card pt-sets-card">' +
      '<div class="pt-set-pills">' + pills + '</div>' +
      activeDetail +
    '</div>';
  }

  /* ---------- 主工作区渲染 ---------- */
  function renderView() {
    if (!state.loaded && !state.loading) {
      setTimeout(function () { fetchSets({ silentRender: false }); }, 0);
    }
    var errHtml = state.error
      ? '<div class="pg-card" style="padding:14px 16px;border-color:var(--danger-border);color:var(--danger);font-size:12.5px">' + esc(state.error) + '</div>'
      : '';

    if (state.loading && !state.loaded) {
      return '<div class="stack">' + renderKpis() + (ctx.renderTableSkeleton ? ctx.renderTableSkeleton(6, 6) : '<div class="pg-card" style="padding:36px;text-align:center;color:var(--ink-3)">正在加载商品测试数据…</div>') + '</div>';
    }

    if (!state.sets.length) {
      var writable = canWrite();
      return '<div class="stack">' +
        errHtml +
        renderKpis() +
        '<div class="pg-card pt-empty-hero">' +
          '<div class="pt-empty-ico">' + ico('flask', 'lg') + '</div>' +
          '<h3>还没有商品测试集</h3>' +
          '<p>可由 AI 直接从商品库智能挑选高潜商品建立测试集，或手动挑选具体商品加入；每款商品将自动给出智能默认的测试金额、周期、目标 CPA / ROAS 与止损线（均可随时修改），并拥有专属的 AI 测试创意库。</p>' +
          (writable
            ? '<div class="pt-empty-acts">' +
                '<button type="button" class="btn btn-primary btn-sm" data-act="pt-open-ai" data-v="new">' + ico('sparkles', 'sm') + ' AI 智能选品建测试集</button>' +
                '<button type="button" class="btn btn-ghost btn-sm" data-act="pt-open-manual" data-v="new">' + ico('plus', 'sm') + ' 手动选择商品建测试集</button>' +
              '</div>'
            : '') +
        '</div>' +
      '</div>';
    }

    var items = getVisibleItems();
    var checkedIds = Object.keys(state.checked).filter(function (id) { return state.checked[id]; });
    var allChecked = items.length > 0 && items.every(function (it) { return !!state.checked[it.id]; });
    var writable = canWrite();

    var filterBar = '<div class="pg-toolbar pt-toolbar">' +
      '<div class="pg-toolbar-l">' +
        (ctx.renderSearchBox
          ? ctx.renderSearchBox('pt_kw', state.filter.kw, '搜索商品标题 / ID / 选品理由 / 受众…')
          : '<input class="inp" id="pt_kw" value="' + esc(state.filter.kw) + '" placeholder="搜索商品…">') +
        '<select class="sel" data-pt-filter="status">' +
          '<option value="all"' + (state.filter.status === 'all' ? ' selected' : '') + '>全部状态</option>' +
          Object.keys(ITEM_STATUS_META).map(function (k) {
            return '<option value="' + k + '"' + (state.filter.status === k ? ' selected' : '') + '>' + ITEM_STATUS_META[k].label + '</option>';
          }).join('') +
        '</select>' +
        '<select class="sel" data-pt-filter="channel">' +
          '<option value="all"' + (state.filter.channel === 'all' ? ' selected' : '') + '>全部渠道</option>' +
          Object.keys(CHANNEL_LABELS).map(function (k) {
            return '<option value="' + k + '"' + (state.filter.channel === k ? ' selected' : '') + '>' + CHANNEL_LABELS[k] + '</option>';
          }).join('') +
        '</select>' +
      '</div>' +
      '<div class="pg-toolbar-r">' +
        '<span class="pg-m tnum">当前显示 ' + fmtInt(items.length) + ' 款</span>' +
      '</div>' +
    '</div>';

    var bulkBar = (writable && checkedIds.length > 0)
      ? '<div class="pt-bulk-bar">' +
          '<span class="tnum">已选中 <b>' + checkedIds.length + '</b> 款商品</span>' +
          '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-bulk-status" data-v="testing">设为测试中</button>' +
          '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-bulk-status" data-v="passed">标记通过放量</button>' +
          '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-bulk-status" data-v="paused">批量暂停</button>' +
          '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-open-bulk-config">' + ico('sliders', 'sm') + ' 批量调预算/周期</button>' +
          '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-bulk-reset-smart">' + ico('rotateCcw', 'sm') + ' 恢复智能默认</button>' +
          '<button type="button" class="btn btn-subtle is-danger btn-xs" data-act="pt-bulk-del">' + ico('trash', 'sm') + ' 批量移除</button>' +
        '</div>'
      : '';

    var tableBody = items.length
      ? '<div class="pg-tbl-wrap"><table class="pg-tbl pt-tbl">' +
          '<thead><tr>' +
            '<th style="width:30px"><input type="checkbox"' + (allChecked ? ' checked' : '') + ' data-pt-chk-all="1" aria-label="全选"></th>' +
            '<th>待测商品与选品依据</th>' +
            '<th>测试预算与周期</th>' +
            '<th>智能推荐指标与止损</th>' +
            '<th style="width:106px">测试创意库</th>' +
            '<th style="width:98px">测试状态</th>' +
            '<th style="width:128px">操作</th>' +
          '</tr></thead>' +
          '<tbody>' +
            items.map(function (it) {
              var p = it.product || {};
              var isSel = !!state.checked[it.id];
              var cStat = it.creativeStats || { total: 0, approved: 0, winner: 0 };
              var cur = it.budgetCurrency || 'TWD';
              var srcTag = it.selectionSource === 'ai'
                ? '<span class="tag tag-purple tnum">AI · ' + (it.priorityScore || 75) + '分</span>'
                : '<span class="tag tag-gray">手动选入</span>';
              return '<tr class="' + (isSel ? 'is-selected' : '') + (it.status === 'eliminated' ? ' is-off' : '') + '">' +
                '<td><input type="checkbox"' + (isSel ? ' checked' : '') + ' data-pt-chk="' + esc(it.id) + '"></td>' +
                '<td><div class="pt-prod-cell pp-clickable" data-act="preview-product" data-pid="' + it.productId + '" title="点击预览商品详情">' +
                  '<img class="pt-prod-img" src="' + esc(p.productImageUrl || '../image/placeholder.png') + '" alt="">' +
                  '<div class="pt-prod-info">' +
                    '<div class="pt-prod-head">' +
                      '<span class="pt-prod-title" title="' + esc(p.title || '') + '">' + esc(p.title || ('商品 #' + it.productId)) + '</span>' +
                    '</div>' +
                    '<div class="pt-prod-sub tnum">' +
                      '<span>#' + it.productId + '</span>' +
                      (p.catText ? '<span>·</span><span>' + esc(p.catText) + '</span>' : '') +
                      (p.sellPrice ? '<span>·</span><b>NT$' + fmtInt(p.sellPrice) + '</b>' : '') +
                      (p.grossMarginPct ? '<span>毛利' + p.grossMarginPct + '%</span>' : '') +
                      '<span>库存' + fmtInt(p.totalStock) + '</span>' +
                    '</div>' +
                    '<div class="pt-prod-tags">' +
                      srcTag +
                      (state.viewTab === 'all' && it._setCode ? '<span class="tag tag-gray">' + esc(it._setCode) + '</span>' : '') +
                      (it.selectionReason ? '<span class="pt-reason" title="' + esc(it.selectionReason) + '">' + esc(it.selectionReason) + '</span>' : '') +
                    '</div>' +
                  '</div>' +
                '</div></td>' +
                '<td class="tnum">' +
                  '<div class="pt-budget-cell pp-clickable" data-act="pt-open-config" data-id="' + esc(it.id) + '" title="点击修改测试预算、周期与智能参数">' +
                    '<div class="pt-budget-main">' +
                      '<b>' + esc(fmtCurrency(it.testBudget, cur)) + '</b>' +
                      '<span class="pt-days-chip">' + fmtInt(it.testDays) + '天</span>' +
                    '</div>' +
                    '<div class="pt-budget-sub">日均 ' + esc(fmtCurrency(it.dailyBudget, cur)) + ' · ' + esc(CHANNEL_LABELS[it.channel] || it.channel) + '</div>' +
                    '<div class="pt-budget-flag">' +
                      (it.isCustomized
                        ? '<span class="tag tag-purple">已自定义</span>'
                        : '<span class="tag tag-ok">智能默认</span>') +
                      '<span class="pg-m">建议' + (it.creativeCountPlan || 3) + '组</span>' +
                    '</div>' +
                  '</div>' +
                '</td>' +
                '<td class="tnum">' +
                  '<div class="pt-metrics-col">' +
                    '<div class="pt-metric-line"><span>CPA</span><b>≤ ' + esc(fmtCurrency(it.targetCpa, cur)) + '</b><span class="pt-sep">·</span><span>ROAS</span><b>≥ ' + Number(it.targetRoas || 2.5).toFixed(1) + '</b></div>' +
                    '<div class="pt-metric-line"><span>CTR</span><b>≥ ' + Number(it.targetCtr || 1.8).toFixed(1) + '%</b><span class="pt-sep">·</span><span>止损</span><b class="is-warn">' + esc(fmtCurrency(it.stopLossSpend, cur)) + '</b></div>' +
                    (it.targetAudience ? '<div class="pt-aud-line" title="' + esc(it.targetAudience) + '">' + esc(it.targetAudience) + '</div>' : '') +
                  '</div>' +
                '</td>' +
                '<td>' +
                  '<button type="button" class="pt-cr-btn' + (cStat.total > 0 ? ' has-data' : '') + '" data-act="pt-open-creatives" data-pid="' + it.productId + '" data-id="' + esc(it.id) + '" title="' + (cStat.total > 0 ? ('已生成 ' + cStat.total + ' 条创意，采纳 ' + (cStat.approved || 0) + ' 条，点击管理或继续 AI 生成') : '打开该商品测试创意库，手动触发 AI 生成创意') + '">' +
                    ico('sparkles', 'sm') +
                    (cStat.total > 0
                      ? '<span class="tnum"><b>' + cStat.total + '</b> 条创意</span>'
                      : '<span>0 条 · 去生成</span>') +
                  '</button>' +
                '</td>' +
                '<td>' +
                  (writable
                    ? '<select class="sel pt-row-status" data-pt-item-status="' + esc(it.id) + '">' +
                        Object.keys(ITEM_STATUS_META).map(function (k) {
                          return '<option value="' + k + '"' + (it.status === k ? ' selected' : '') + '>' + ITEM_STATUS_META[k].label + '</option>';
                        }).join('') +
                      '</select>'
                    : '<span class="tag ' + ((ITEM_STATUS_META[it.status] || ITEM_STATUS_META.pending).cls) + '">' + esc((ITEM_STATUS_META[it.status] || ITEM_STATUS_META.pending).label) + '</span>') +
                '</td>' +
                '<td><div class="pg-ops">' +
                  '<button type="button" class="btn btn-subtle btn-icon sm" data-act="preview-product" data-pid="' + it.productId + '" title="预览详情">' + ico('eye', 'sm') + '</button>' +
                  '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-open-config" data-id="' + esc(it.id) + '" title="编辑测试预算、周期与智能推荐参数">' + ico('sliders', 'sm') + ' 设置</button>' +
                  (writable
                    ? '<button type="button" class="btn btn-subtle is-danger btn-icon sm" data-act="pt-del-item" data-id="' + esc(it.id) + '" title="从测试集移除">' + ico('trash', 'sm') + '</button>'
                    : '') +
                '</div></td>' +
              '</tr>';
            }).join('') +
          '</tbody>' +
        '</table></div>'
      : '<div style="padding:36px 20px;text-align:center;color:var(--ink-3);font-size:13px">当前条件下暂无待测商品，可点击上方「手动添加商品」或「AI 补充选品」。</div>';

    return '<div class="stack">' +
      errHtml +
      renderKpis() +
      renderSetBar() +
      '<div class="pg-card">' +
        filterBar +
        bulkBar +
        tableBody +
      '</div>' +
    '</div>';
  }

  /* ---------- Modal 1: AI 智能选品建集 / 补充选品 ---------- */
  function openAiCreateModal(mode, targetSetId) {
    var isAppend = mode === 'append' && targetSetId;
    var targetSet = isAppend ? state.sets.find(function (s) { return s.id === targetSetId; }) : null;
    var cats = (ctx && ctx.getCategories) ? ctx.getCategories() : [];
    var html = '<div class="modal-hd">' +
      '<div>' +
        '<h3>' + (isAppend ? ('AI 补充选品 · ' + esc(targetSet ? targetSet.name : '')) : 'AI 智能选品建立测试集') + '</h3>' +
        '<p class="pg-m" style="margin-top:2px">从商品库综合毛利、库存、季节与客单带筛选待测商品，并自动生成智能默认测试金额、周期、受众与止损线</p>' +
      '</div>' +
      '<button type="button" class="btn btn-subtle btn-icon sm" data-act="close-modal">' + ico('x', 'sm') + '</button>' +
    '</div>' +
    '<div class="modal-bd">' +
      '<div class="stack">' +
        (!isAppend
          ? '<div class="f-row"><label>测试集名称（可选，留空由 AI 自动命名）</label><input class="inp" id="pt_ai_name" placeholder="例如：春季高毛利女装第一批测款"></div>'
          : '') +
        '<div class="form-grid-2">' +
          '<div class="f-row"><label>AI 选品策略</label><select class="sel" id="pt_ai_strategy">' +
            Object.keys(STRATEGY_LABELS).map(function (k) {
              return '<option value="' + k + '">' + esc(STRATEGY_LABELS[k]) + '</option>';
            }).join('') +
          '</select><div class="pg-m" id="pt_ai_strategy_desc" style="margin-top:4px">' + esc(STRATEGY_DESCS.balanced) + '</div></div>' +
          '<div class="f-row"><label>智能预算档位（影响默认金额与周期）</label><select class="sel" id="pt_ai_profile">' +
            Object.keys(BUDGET_PROFILES).map(function (k) {
              return '<option value="' + k + '"' + (k === 'balanced' ? ' selected' : '') + '>' + esc(BUDGET_PROFILES[k]) + '</option>';
            }).join('') +
          '</select></div>' +
        '</div>' +
        '<div class="form-grid-2">' +
          '<div class="f-row"><label>选品数量（款）</label><select class="sel" id="pt_ai_count">' +
            [3, 5, 8, 10, 15, 20].map(function (n) {
              return '<option value="' + n + '"' + (n === 8 ? ' selected' : '') + '>' + n + ' 款商品</option>';
            }).join('') +
          '</select></div>' +
          '<div class="f-row"><label>限定商品类目（可选）</label><select class="sel" id="pt_ai_cat">' +
            '<option value="all">全部商品库类目</option>' +
            cats.map(function (c) { return '<option value="' + esc(c) + '">' + esc(c) + '</option>'; }).join('') +
          '</select></div>' +
        '</div>' +
        '<div class="f-row"><label>关键词偏好（可选）</label><input class="inp" id="pt_ai_kw" placeholder="例如：针织、连衣裙、防晒、小白鞋…"></div>' +
        '<div class="f-row"><label>给 AI 的补充选品要求（可选）</label><textarea class="inp" id="pt_ai_inst" rows="2" placeholder="例如：优先适合 25-35 岁通勤女装、单价在 NT$500~1200 之间且视觉卖点直观的款式"></textarea></div>' +
        '<label class="pt-chk-line"><input type="checkbox" id="pt_ai_excl" checked><span>优先排除已在测试队列或已测款通过的商品</span></label>' +
      '</div>' +
    '</div>' +
    '<div class="modal-ft">' +
      '<span class="pg-m" style="margin-right:auto">建集后每款商品参数均可逐一修改</span>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-act="close-modal">取消</button>' +
      '<button type="button" class="btn btn-primary btn-sm" data-act="pt-submit-ai" data-id="' + esc(targetSetId || '') + '">' + ico('sparkles', 'sm') + ' 开始 AI 智能选品</button>' +
    '</div>';

    ctx.openModal(html, { wide: true });
  }

  function submitAiCreate(targetSetId) {
    var strategyEl = document.getElementById('pt_ai_strategy');
    var profileEl = document.getElementById('pt_ai_profile');
    var countEl = document.getElementById('pt_ai_count');
    var catEl = document.getElementById('pt_ai_cat');
    var kwEl = document.getElementById('pt_ai_kw');
    var instEl = document.getElementById('pt_ai_inst');
    var nameEl = document.getElementById('pt_ai_name');
    var exclEl = document.getElementById('pt_ai_excl');

    var payload = {
      strategy: strategyEl ? strategyEl.value : 'balanced',
      budgetProfile: profileEl ? profileEl.value : 'balanced',
      count: countEl ? Number(countEl.value) : 8,
      cat: catEl ? catEl.value : 'all',
      kw: kwEl ? kwEl.value.trim() : '',
      extraInstruction: instEl ? instEl.value.trim() : '',
      name: nameEl ? nameEl.value.trim() : '',
      excludeTested: exclEl ? exclEl.checked : true,
      targetSetId: targetSetId || ''
    };

    if (!ctx.hasApi()) {
      ensureOfflineLoaded();
      var allLocal = (ctx.getLocalProducts ? ctx.getLocalProducts() : []).slice(0, payload.count);
      if (!allLocal.length) {
        ctx.toast('离线模式暂无商品库数据');
        return;
      }
      var setObj = targetSetId ? state.sets.find(function (s) { return s.id === targetSetId; }) : null;
      if (!setObj) {
        setObj = {
          id: 'pts_' + Date.now().toString(36),
          code: 'PT-' + (1001 + state.sets.length),
          name: payload.name || (STRATEGY_LABELS[payload.strategy] + ' · 离线演示'),
          source: 'ai',
          strategy: payload.strategy,
          budgetProfile: payload.budgetProfile,
          status: 'draft',
          aiMode: 'rule',
          aiSummary: '离线演示模式：已按毛利与客单价智能算法筛选 ' + allLocal.length + ' 款商品并填充默认测试参数。',
          createdAt: nowStr(),
          updatedAt: nowStr(),
          items: []
        };
        state.sets.unshift(setObj);
      }
      var exist = {};
      (setObj.items || []).forEach(function (i) { exist[i.productId] = true; });
      allLocal.forEach(function (p) {
        if (exist[p.id]) return;
        var sm = offlineComputeSmart(p, payload.budgetProfile);
        setObj.items.push(Object.assign({}, sm, {
          id: 'pti_' + p.id + '_' + Date.now().toString(36),
          setId: setObj.id,
          productId: p.id,
          status: 'pending',
          selectionSource: 'ai',
          smartDefaults: sm,
          isCustomized: false,
          note: '',
          createdAt: nowStr(),
          updatedAt: nowStr(),
          product: {
            id: p.id,
            title: p.title,
            productImageUrl: p.productImageUrl || '',
            catText: Array.isArray(p.catPath) ? p.catPath.join(' / ') : '',
            sellPrice: Math.round(Number(p.minPrice) || 590),
            grossMarginPct: 58,
            totalStock: Number(p.totalStock) || 100
          }
        }));
      });
      state.activeSetId = setObj.id;
      recalcOfflineSummary();
      saveOfflineState();
      ctx.closeModal();
      ctx.render();
      ctx.toast('离线演示：已智能筛选 ' + allLocal.length + ' 款商品');
      return;
    }

    var btn = document.querySelector('[data-act="pt-submit-ai"]');
    if (btn) { btn.disabled = true; btn.innerHTML = ico('sparkles', 'sm') + ' AI 选品与参数测算中…'; }
    state.busy = true;
    ctx.api.aiCreateProductTestSet(payload).then(function (res) {
      state.busy = false;
      applyServerPayload(res, res.setId);
      state.viewTab = 'sets';
      ctx.closeModal();
      ctx.render();
      var modeLbl = res.mode === 'live' ? 'AI 大模型精选' : '智能算法精选';
      ctx.toast(modeLbl + ' ' + (res.addedCount || 0) + ' 款商品并生成默认测试配置' + (res.notice ? '（' + res.notice + '）' : ''));
    }).catch(function (err) {
      state.busy = false;
      if (btn) { btn.disabled = false; btn.innerHTML = ico('sparkles', 'sm') + ' 开始 AI 智能选品'; }
      ctx.toast('AI 选品失败：' + ((err && err.message) || '未知错误'));
    });
  }

  /* ---------- Modal 2: 手动选择具体商品建集 / 补充商品 ---------- */
  function openManualPickerModal(mode, targetSetId) {
    var isAppend = mode === 'append' && targetSetId;
    var targetSet = isAppend ? state.sets.find(function (s) { return s.id === targetSetId; }) : null;
    var existingMap = {};
    if (targetSet) {
      (targetSet.items || []).forEach(function (it) { existingMap[it.productId] = true; });
    }
    state.picker = {
      mode: isAppend ? 'append' : 'new',
      targetSetId: targetSetId || '',
      targetSetName: targetSet ? targetSet.name : '',
      name: '',
      budgetProfile: (targetSet && targetSet.budgetProfile) || 'balanced',
      kw: '',
      cat: 'all',
      page: 1,
      pageSize: 12,
      total: 0,
      totalPages: 1,
      items: [],
      loading: false,
      selected: {},
      existingMap: existingMap
    };
    renderManualPickerModal();
    loadPickerPage(1);
  }

  function extractLevel1Cats(rawCats) {
    var seen = {};
    var out = [];
    (rawCats || []).forEach(function (c) {
      var l1 = Array.isArray(c) ? String(c[0] || '').trim() : String(c || '').trim();
      if (l1 && !seen[l1]) { seen[l1] = true; out.push(l1); }
    });
    return out;
  }

  function syncPickerFormFields() {
    if (!state.picker) return;
    var nameEl = document.getElementById('pt_man_name');
    var profEl = document.getElementById('pt_man_profile');
    var kwEl = document.getElementById('pt_pick_kw');
    if (nameEl) state.picker.name = nameEl.value;
    if (profEl) state.picker.budgetProfile = profEl.value;
    if (kwEl) state.picker.kw = kwEl.value;
  }

  function loadPickerPage(page) {
    var pk = state.picker;
    if (!pk) return;
    syncPickerFormFields();
    pk.page = page || 1;
    pk.error = '';
    if (!ctx.hasApi()) {
      var all = (ctx.getLocalProducts ? ctx.getLocalProducts() : []);
      var kw = (pk.kw || '').trim().toLowerCase();
      var filt = all.filter(function (p) {
        if (pk.cat !== 'all' && !(p.catPath || []).includes(pk.cat)) return false;
        if (kw && (String(p.id) + ' ' + (p.title || '')).toLowerCase().indexOf(kw) < 0) return false;
        return true;
      });
      pk.total = filt.length;
      pk.totalPages = Math.max(1, Math.ceil(filt.length / pk.pageSize));
      pk.items = filt.slice((pk.page - 1) * pk.pageSize, pk.page * pk.pageSize);
      pk.loading = false;
      renderManualPickerModal();
      return;
    }
    var listFn = ctx.api && (ctx.api.listLocalProducts || ctx.api.listProducts);
    if (typeof listFn !== 'function') {
      pk.loading = false;
      pk.error = '商品库接口未就绪，请刷新页面后重试';
      renderManualPickerModal();
      return;
    }
    pk.loading = true;
    renderManualPickerModal();
    listFn({
      page: pk.page,
      pageSize: pk.pageSize,
      kw: (pk.kw || '').trim() || undefined,
      cat1: pk.cat !== 'all' ? pk.cat : undefined,
      light: 1
    }).then(function (res) {
      if (!state.picker) return;
      state.picker.loading = false;
      state.picker.error = '';
      var arr = Array.isArray(res && res.items) ? res.items : (Array.isArray(res && res.products) ? res.products : []);
      state.picker.items = arr;
      state.picker.total = Number(res && res.total) || arr.length || 0;
      state.picker.totalPages = Math.max(1, Number(res && res.totalPages) || 1);
      if (Array.isArray(res && res.categories) && res.categories.length) {
        state.picker.categories = extractLevel1Cats(res.categories);
      }
      renderManualPickerModal();
    }).catch(function (err) {
      if (!state.picker) return;
      state.picker.loading = false;
      state.picker.error = (err && err.message) || '加载商品库失败';
      renderManualPickerModal();
      ctx.toast('加载商品库失败：' + state.picker.error);
    });
  }

  function renderManualPickerModal() {
    var pk = state.picker;
    if (!pk) return;
    var cats = (Array.isArray(pk.categories) && pk.categories.length)
      ? pk.categories
      : extractLevel1Cats((ctx && ctx.getCategories) ? ctx.getCategories() : []);
    var selCount = Object.keys(pk.selected).filter(function (k) { return pk.selected[k]; }).length;
    var isAppend = pk.mode === 'append';

    var listHtml = pk.loading
      ? '<div style="padding:36px;text-align:center;color:var(--ink-3)">正在检索商品库…</div>'
      : pk.error
        ? '<div style="padding:32px;text-align:center;color:var(--danger);font-size:12.5px">加载商品库失败：' + esc(pk.error) + '</div>'
      : (pk.items.length
          ? '<div class="pt-picker-list">' +
              pk.items.map(function (p) {
                var pid = Number(p.id);
                var inSet = !!pk.existingMap[pid];
                var checked = !!pk.selected[pid];
                var img = p.productImageUrl || ((p.productSkus && p.productSkus[0] && p.productSkus[0].productImageUrl)) || '../image/placeholder.png';
                var price = Math.round(Number(p.minPrice) || Number(p.maxPrice) || Number(p.originalPrice) || 0);
                var catTxt = Array.isArray(p.catPath) ? p.catPath.filter(Boolean).join(' / ') : (p.categoryName || p.catL1 || '');
                return '<div class="pt-picker-row' + (checked ? ' is-sel' : '') + (inSet ? ' is-disabled' : '') + '">' +
                  '<label class="pt-picker-chk" title="' + (inSet ? '已在测试集内' : '勾选此商品') + '">' +
                    '<input type="checkbox"' + (checked ? ' checked' : '') + (inSet ? ' disabled' : '') + ' data-pt-pick-pid="' + pid + '">' +
                  '</label>' +
                  '<div class="pt-picker-prod pp-clickable" data-act="preview-product" data-pid="' + pid + '" title="点击预览商品详情">' +
                    '<img src="' + esc(img) + '" alt="">' +
                    '<div class="pt-picker-info">' +
                      '<div class="pt-picker-t">' + esc(p.title || ('商品 #' + pid)) + '</div>' +
                      '<div class="pt-picker-s tnum">#' + pid + (catTxt ? ' · ' + esc(catTxt) : '') + (price ? ' · NT$' + fmtInt(price) : '') + ' · 库存 ' + fmtInt(p.totalStock || 0) + '</div>' +
                    '</div>' +
                  '</div>' +
                  (inSet ? '<span class="tag tag-gray">已在集内</span>' : '') +
                  '<button type="button" class="btn btn-subtle btn-icon sm pt-picker-eye" data-act="preview-product" data-pid="' + pid + '" title="预览详情">' + ico('eye', 'sm') + '</button>' +
                '</div>';
              }).join('') +
            '</div>'
          : '<div style="padding:32px;text-align:center;color:var(--ink-3)">未找到匹配商品，请调整关键词或类目</div>');

    var pagerHtml = pk.totalPages > 1
      ? '<div class="pt-picker-pager">' +
          '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-pick-page" data-v="' + (pk.page - 1) + '"' + (pk.page <= 1 ? ' disabled' : '') + '>上一页</button>' +
          '<span class="pg-m tnum">第 ' + pk.page + ' / ' + pk.totalPages + ' 页（共 ' + fmtInt(pk.total) + ' 款）</span>' +
          '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-pick-page" data-v="' + (pk.page + 1) + '"' + (pk.page >= pk.totalPages ? ' disabled' : '') + '>下一页</button>' +
        '</div>'
      : '<div class="pt-picker-pager"><span class="pg-m tnum">共 ' + fmtInt(pk.total) + ' 款商品</span></div>';

    var html = '<div class="modal-hd">' +
      '<div>' +
        '<h3>' + (isAppend ? ('手动添加商品 · ' + esc(pk.targetSetName)) : '手动选择商品建立测试集') + '</h3>' +
        '<p class="pg-m" style="margin-top:2px">勾选商品后将自动按商品价格/毛利/库存预填智能默认测试预算、周期与止损线，加入后随时可调</p>' +
      '</div>' +
      '<button type="button" class="btn btn-subtle btn-icon sm" data-act="close-modal">' + ico('x', 'sm') + '</button>' +
    '</div>' +
    '<div class="modal-bd">' +
      '<div class="stack">' +
        (!isAppend
          ? '<div class="form-grid-2">' +
              '<div class="f-row"><label>测试集名称</label><input class="inp" id="pt_man_name" value="' + esc(pk.name) + '" placeholder="留空自动按日期命名"></div>' +
              '<div class="f-row"><label>默认参数预算档位</label><select class="sel" id="pt_man_profile">' +
                Object.keys(BUDGET_PROFILES).map(function (k) {
                  return '<option value="' + k + '"' + (pk.budgetProfile === k ? ' selected' : '') + '>' + esc(BUDGET_PROFILES[k]) + '</option>';
                }).join('') +
              '</select></div>' +
            '</div>'
          : '') +
        '<div class="pt-picker-bar">' +
          '<input class="inp" id="pt_pick_kw" value="' + esc(pk.kw) + '" placeholder="输入商品标题或 ID 回车搜索…" style="flex:1">' +
          '<select class="sel" id="pt_pick_cat" style="width:150px">' +
            '<option value="all">全部类目</option>' +
            cats.map(function (c) { return '<option value="' + esc(c) + '"' + (pk.cat === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') +
          '</select>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-act="pt-pick-search">搜索</button>' +
          '<button type="button" class="btn btn-subtle btn-sm" data-act="pt-pick-select-page">全选本页</button>' +
        '</div>' +
        listHtml +
        pagerHtml +
      '</div>' +
    '</div>' +
    '<div class="modal-ft">' +
      '<span class="tnum" style="font-size:12.5px;margin-right:auto">已勾选 <b>' + selCount + '</b> 款商品</span>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-act="close-modal">取消</button>' +
      '<button type="button" class="btn btn-primary btn-sm" data-act="pt-submit-manual"' + (!selCount && isAppend ? ' disabled' : '') + '>' + (isAppend ? ('确认添加 (' + selCount + ' 款)') : ('建立测试集 (' + selCount + ' 款)')) + '</button>' +
    '</div>';

    ctx.openModal(html, { wide: true });
  }

  function submitManualPicker() {
    var pk = state.picker;
    if (!pk) return;
    var nameEl = document.getElementById('pt_man_name');
    var profEl = document.getElementById('pt_man_profile');
    if (nameEl) pk.name = nameEl.value.trim();
    if (profEl) pk.budgetProfile = profEl.value;
    var pids = Object.keys(pk.selected).filter(function (k) { return pk.selected[k]; }).map(Number);
    if (pk.mode === 'append' && !pids.length) {
      ctx.toast('请先勾选至少 1 款商品');
      return;
    }

    if (!ctx.hasApi()) {
      ensureOfflineLoaded();
      var allLocal = (ctx.getLocalProducts ? ctx.getLocalProducts() : []);
      var byId = {};
      allLocal.forEach(function (p) { byId[p.id] = p; });
      var setObj = pk.mode === 'append' ? state.sets.find(function (s) { return s.id === pk.targetSetId; }) : null;
      if (!setObj) {
        setObj = {
          id: 'pts_' + Date.now().toString(36),
          code: 'PT-' + (1001 + state.sets.length),
          name: pk.name || ('手动测款集 · ' + nowStr().slice(5, 10)),
          source: 'manual',
          strategy: 'balanced',
          budgetProfile: pk.budgetProfile,
          status: 'draft',
          aiMode: 'manual',
          aiSummary: '手动建集加入 ' + pids.length + ' 款商品，已自动预填智能默认测试配置。',
          createdAt: nowStr(),
          updatedAt: nowStr(),
          items: []
        };
        state.sets.unshift(setObj);
      }
      var exist = {};
      setObj.items.forEach(function (i) { exist[i.productId] = true; });
      pids.forEach(function (pid) {
        var p = byId[pid];
        if (!p || exist[pid]) return;
        var sm = offlineComputeSmart(p, pk.budgetProfile);
        setObj.items.push(Object.assign({}, sm, {
          id: 'pti_' + pid + '_' + Date.now().toString(36),
          setId: setObj.id,
          productId: pid,
          status: 'pending',
          selectionSource: 'manual',
          smartDefaults: sm,
          isCustomized: false,
          note: '',
          createdAt: nowStr(),
          updatedAt: nowStr(),
          product: {
            id: p.id,
            title: p.title,
            productImageUrl: p.productImageUrl || '',
            catText: Array.isArray(p.catPath) ? p.catPath.join(' / ') : '',
            sellPrice: Math.round(Number(p.minPrice) || 590),
            grossMarginPct: 58,
            totalStock: Number(p.totalStock) || 100
          }
        }));
      });
      state.activeSetId = setObj.id;
      state.picker = null;
      recalcOfflineSummary();
      saveOfflineState();
      ctx.closeModal();
      ctx.render();
      ctx.toast('已加入 ' + pids.length + ' 款商品并填充智能默认测试参数');
      return;
    }

    var reqPromise = pk.mode === 'append'
      ? ctx.api.addProductTestItems(pk.targetSetId, { productIds: pids, budgetProfile: pk.budgetProfile })
      : ctx.api.createProductTestSet({ name: pk.name, productIds: pids, budgetProfile: pk.budgetProfile });

    reqPromise.then(function (res) {
      applyServerPayload(res, res.setId || pk.targetSetId);
      state.viewTab = 'sets';
      state.picker = null;
      ctx.closeModal();
      ctx.render();
      ctx.toast(pk.mode === 'append'
        ? ('已添加 ' + (res.addedCount || 0) + ' 款商品并自动填充智能默认测试配置')
        : ('已建立测试集 ' + (res.code || '') + '（含 ' + (res.addedCount || 0) + ' 款商品）'));
    }).catch(function (err) {
      ctx.toast('保存失败：' + ((err && err.message) || '未知错误'));
    });
  }

  /* ---------- Drawer 1: 单品测试参数设置（智能默认 + 自由修改） ---------- */
  function openItemConfigDrawer(itemId) {
    var found = findItemById(itemId);
    if (!found) return;
    state.configItemId = itemId;
    var it = found.item;
    var p = it.product || {};
    var sm = it.smartDefaults || {};
    var cur = it.budgetCurrency || 'TWD';
    var writable = canWrite();

    var html = '<div class="drawer-hd">' +
      '<div>' +
        '<h3>商品测试参数设置</h3>' +
        '<p class="pg-m" style="margin-top:2px">默认值已按商品售价、毛利与库存智能测算，支持按需修改或一键恢复智能默认</p>' +
      '</div>' +
      '<button type="button" class="btn btn-subtle btn-icon sm" data-act="close-modal">' + ico('x', 'sm') + '</button>' +
    '</div>' +
    '<div class="drawer-bd">' +
      '<div class="stack">' +
        '<div class="pt-drawer-prod pp-clickable" data-act="preview-product" data-pid="' + it.productId + '" title="点击预览商品详情">' +
          '<img src="' + esc(p.productImageUrl || '../image/placeholder.png') + '" alt="">' +
          '<div class="pt-drawer-prod-info">' +
            '<div class="pt-drawer-prod-t">' + esc(p.title || ('商品 #' + it.productId)) + '</div>' +
            '<div class="pt-drawer-prod-s tnum">#' + it.productId + ' · ' + esc(p.catText || '') + ' · 售价 NT$' + fmtInt(p.sellPrice) + ' · 预估成本 NT$' + fmtInt(p.estCost) + ' · 毛利率 ' + (p.grossMarginPct || 0) + '% · 库存 ' + fmtInt(p.totalStock) + '</div>' +
          '</div>' +
          '<span class="pt-drawer-prod-act">' + ico('eye', 'sm') + ' 查看详情</span>' +
        '</div>' +
        (sm.rationale
          ? '<div class="pt-smart-banner">' +
              '<div class="pt-smart-banner-hd">' +
                '<span>' + ico('sparkles', 'sm') + ' <b>智能推荐依据</b></span>' +
                (writable
                  ? '<div style="display:flex;gap:6px">' +
                      '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-item-recompute" data-id="' + esc(it.id) + '">重新测算</button>' +
                      '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-item-reset-smart" data-id="' + esc(it.id) + '">恢复智能默认</button>' +
                    '</div>'
                  : '') +
              '</div>' +
              '<div class="pt-smart-banner-txt">' + esc(sm.rationale) + '</div>' +
            '</div>'
          : '') +

        '<div class="pt-sec-title">预算与测试周期</div>' +
        '<div class="form-grid-3">' +
          '<div class="f-row"><label>总测试金额</label><input class="inp tnum" type="number" min="50" step="50" id="ptc_budget" value="' + esc(it.testBudget) + '"><div class="pg-m tnum">智能推荐：' + esc(fmtCurrency(sm.testBudget || it.testBudget, cur)) + '</div></div>' +
          '<div class="f-row"><label>测试周期（天）</label><input class="inp tnum" type="number" min="1" max="90" step="1" id="ptc_days" value="' + esc(it.testDays) + '"><div class="pg-m tnum">智能推荐：' + (sm.testDays || it.testDays) + ' 天</div></div>' +
          '<div class="f-row"><label>日均预算</label><input class="inp tnum" type="number" min="10" step="50" id="ptc_daily" value="' + esc(it.dailyBudget) + '"><div class="pg-m tnum">智能推荐：' + esc(fmtCurrency(sm.dailyBudget || it.dailyBudget, cur)) + '</div></div>' +
        '</div>' +
        '<div class="form-grid-3">' +
          '<div class="f-row"><label>预算币种</label><select class="sel" id="ptc_currency">' +
            ['TWD', 'USD', 'CNY'].map(function (c) { return '<option value="' + c + '"' + (cur === c ? ' selected' : '') + '>' + c + '</option>'; }).join('') +
          '</select></div>' +
          '<div class="f-row"><label>主投渠道</label><select class="sel" id="ptc_channel">' +
            Object.keys(CHANNEL_LABELS).map(function (k) { return '<option value="' + k + '"' + (it.channel === k ? ' selected' : '') + '>' + CHANNEL_LABELS[k] + '</option>'; }).join('') +
          '</select><div class="pg-m">推荐：' + esc(CHANNEL_LABELS[sm.channel] || CHANNEL_LABELS[it.channel]) + '</div></div>' +
          '<div class="f-row"><label>出价策略</label><select class="sel" id="ptc_bid">' +
            Object.keys(BID_LABELS).map(function (k) { return '<option value="' + k + '"' + (it.bidStrategy === k ? ' selected' : '') + '>' + BID_LABELS[k] + '</option>'; }).join('') +
          '</select></div>' +
        '</div>' +

        '<div class="pt-sec-title">智能达标指标与止损风控</div>' +
        '<div class="form-grid-3">' +
          '<div class="f-row"><label>目标 CPA 上限</label><input class="inp tnum" type="number" min="1" step="10" id="ptc_cpa" value="' + esc(it.targetCpa) + '"><div class="pg-m tnum">推荐：≤ ' + esc(fmtCurrency(sm.targetCpa || it.targetCpa, cur)) + '</div></div>' +
          '<div class="f-row"><label>目标 ROAS 达标线</label><input class="inp tnum" type="number" min="0.5" max="20" step="0.1" id="ptc_roas" value="' + esc(it.targetRoas) + '"><div class="pg-m tnum">推荐：≥ ' + (sm.targetRoas || it.targetRoas) + '</div></div>' +
          '<div class="f-row"><label>目标 CTR（%）</label><input class="inp tnum" type="number" min="0.1" max="30" step="0.1" id="ptc_ctr" value="' + esc(it.targetCtr) + '"><div class="pg-m tnum">推荐：≥ ' + (sm.targetCtr || it.targetCtr) + '%</div></div>' +
        '</div>' +
        '<div class="form-grid-2">' +
          '<div class="f-row"><label>止损线金额（无转化建议停投）</label><input class="inp tnum" type="number" min="0" step="50" id="ptc_stoploss" value="' + esc(it.stopLossSpend) + '"><div class="pg-m tnum">推荐：' + esc(fmtCurrency(sm.stopLossSpend || it.stopLossSpend, cur)) + '</div></div>' +
          '<div class="f-row"><label>建议测试创意组数</label><input class="inp tnum" type="number" min="1" max="20" step="1" id="ptc_crplan" value="' + esc(it.creativeCountPlan || 3) + '"><div class="pg-m tnum">推荐：' + (sm.creativeCountPlan || 3) + ' 组</div></div>' +
        '</div>' +

        '<div class="pt-sec-title">受众定向与放量判定规则</div>' +
        '<div class="f-row"><label>推荐目标受众画像</label><input class="inp" id="ptc_aud" value="' + esc(it.targetAudience || '') + '"></div>' +
        '<div class="f-row"><label>放量 / 淘汰判定规则</label><textarea class="inp" id="ptc_rule" rows="2">' + esc(it.scaleRule || '') + '</textarea></div>' +
        '<div class="f-row"><label>测试备注</label><input class="inp" id="ptc_note" value="' + esc(it.note || '') + '" placeholder="记录投放观察、调整原因等…"></div>' +
      '</div>' +
    '</div>' +
    '<div class="drawer-ft">' +
      '<button type="button" class="btn btn-subtle btn-sm" data-act="pt-open-creatives" data-pid="' + it.productId + '" data-id="' + esc(it.id) + '">' + ico('sparkles', 'sm') + ' 打开创意库</button>' +
      '<div style="display:flex;gap:8px">' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="close-modal">取消</button>' +
        (writable ? '<button type="button" class="btn btn-primary btn-sm" data-act="pt-save-config" data-id="' + esc(it.id) + '">' + ico('save', 'sm') + ' 保存设置</button>' : '') +
      '</div>' +
    '</div>';

    ctx.openDrawer(html, { wide: true });
  }

  function saveItemConfig(itemId) {
    var payload = {
      testBudget: Number((document.getElementById('ptc_budget') || {}).value),
      testDays: Number((document.getElementById('ptc_days') || {}).value),
      dailyBudget: Number((document.getElementById('ptc_daily') || {}).value),
      budgetCurrency: (document.getElementById('ptc_currency') || {}).value || 'TWD',
      channel: (document.getElementById('ptc_channel') || {}).value || 'meta_fb',
      bidStrategy: (document.getElementById('ptc_bid') || {}).value || 'lowest_cost',
      targetCpa: Number((document.getElementById('ptc_cpa') || {}).value),
      targetRoas: Number((document.getElementById('ptc_roas') || {}).value),
      targetCtr: Number((document.getElementById('ptc_ctr') || {}).value),
      stopLossSpend: Number((document.getElementById('ptc_stoploss') || {}).value),
      creativeCountPlan: Number((document.getElementById('ptc_crplan') || {}).value),
      targetAudience: ((document.getElementById('ptc_aud') || {}).value || '').trim(),
      scaleRule: ((document.getElementById('ptc_rule') || {}).value || '').trim(),
      note: ((document.getElementById('ptc_note') || {}).value || '').trim()
    };

    if (!ctx.hasApi()) {
      var found = findItemById(itemId);
      if (found) {
        Object.assign(found.item, payload, { isCustomized: true, updatedAt: nowStr() });
        recalcOfflineSummary();
        saveOfflineState();
      }
      ctx.closeModal();
      ctx.render();
      ctx.toast('已保存测试参数设置');
      return;
    }

    ctx.api.updateProductTestItem(itemId, payload).then(function (res) {
      applyServerPayload(res);
      ctx.closeModal();
      ctx.render();
      ctx.toast('测试参数已保存');
    }).catch(function (err) {
      ctx.toast('保存失败：' + ((err && err.message) || ''));
    });
  }

  /* ---------- Drawer 2: 每款商品专属测试创意库（手动触发 AI 生成） ---------- */
  function openCreativeDrawer(pid, itemId) {
    var productId = Number(pid);
    var found = itemId ? findItemById(itemId) : null;
    state.creativeDrawer = {
      productId: productId,
      testItemId: itemId || '',
      product: found ? found.item.product : null,
      testContext: found ? {
        channel: found.item.channel,
        targetAudience: found.item.targetAudience,
        testBudget: found.item.testBudget,
        testDays: found.item.testDays,
        creativeCountPlan: found.item.creativeCountPlan
      } : null,
      creatives: [],
      loading: true,
      generating: false,
      imgBusyId: '',
      statusFilter: 'all',
      showManualForm: false,
      editingId: '',
      genOpts: {
        count: 3,
        creativeType: 'mixed',
        channel: (found && found.item.channel) || 'meta_fb',
        instruction: '',
        withImage: false
      }
    };
    renderCreativeDrawer();

    if (!ctx.hasApi()) {
      ensureOfflineLoaded();
      state.creativeDrawer.loading = false;
      state.creativeDrawer.creatives = (state.offlineCreatives[productId] || []).slice();
      renderCreativeDrawer();
      return;
    }

    ctx.api.listProductCreatives(productId).then(function (res) {
      if (!state.creativeDrawer || state.creativeDrawer.productId !== productId) return;
      state.creativeDrawer.loading = false;
      state.creativeDrawer.product = res.product || state.creativeDrawer.product;
      state.creativeDrawer.testContext = res.testContext || state.creativeDrawer.testContext;
      if (state.creativeDrawer.testContext && state.creativeDrawer.testContext.channel) {
        state.creativeDrawer.genOpts.channel = state.creativeDrawer.testContext.channel;
      }
      state.creativeDrawer.creatives = Array.isArray(res.creatives) ? res.creatives : [];
      renderCreativeDrawer();
    }).catch(function (err) {
      if (!state.creativeDrawer) return;
      state.creativeDrawer.loading = false;
      renderCreativeDrawer();
      ctx.toast('加载创意库失败：' + ((err && err.message) || ''));
    });
  }

  function renderCreativeDrawer() {
    var cd = state.creativeDrawer;
    if (!cd) return;
    var p = cd.product || { id: cd.productId, title: '商品 #' + cd.productId };
    var writable = canWrite();
    var allCr = cd.creatives || [];
    var visibleCr = allCr.filter(function (c) {
      return cd.statusFilter === 'all' || c.status === cd.statusFilter;
    });

    var aiGenPanel = writable
      ? '<div class="pt-ai-cr-box">' +
          '<div class="pt-ai-cr-hd">' +
            '<span>' + ico('sparkles', 'sm') + ' <b>AI 生成测试创意</b> <span class="pg-m">（手动触发，按需为该商品生成多角度文案、脚本与视觉方案）</span></span>' +
            '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-cr-toggle-manual">' + (cd.showManualForm ? '收起手工录入' : '+ 手工新建创意') + '</button>' +
          '</div>' +
          '<div class="pt-ai-cr-grid">' +
            '<div class="f-row"><label>生成数量</label><select class="sel" id="ptcr_gen_cnt">' +
              [2, 3, 4, 5].map(function (n) { return '<option value="' + n + '"' + (cd.genOpts.count === n ? ' selected' : '') + '>' + n + ' 条创意</option>'; }).join('') +
            '</select></div>' +
            '<div class="f-row"><label>创意形式</label><select class="sel" id="ptcr_gen_type">' +
              '<option value="mixed"' + (cd.genOpts.creativeType === 'mixed' ? ' selected' : '') + '>综合多样（图文/轮播/视频/UGC）</option>' +
              Object.keys(CREATIVE_TYPE_LABELS).map(function (k) {
                return '<option value="' + k + '"' + (cd.genOpts.creativeType === k ? ' selected' : '') + '>' + CREATIVE_TYPE_LABELS[k] + '</option>';
              }).join('') +
            '</select></div>' +
            '<div class="f-row"><label>目标投放渠道</label><select class="sel" id="ptcr_gen_ch">' +
              Object.keys(CHANNEL_LABELS).map(function (k) {
                return '<option value="' + k + '"' + (cd.genOpts.channel === k ? ' selected' : '') + '>' + CHANNEL_LABELS[k] + '</option>';
              }).join('') +
            '</select></div>' +
          '</div>' +
          '<div class="pt-ai-cr-foot">' +
            '<input class="inp" id="ptcr_gen_inst" value="' + esc(cd.genOpts.instruction || '') + '" placeholder="可选：输入想突出的卖点、促销话术或拍摄风格（如：强调显瘦、限时8折）" style="flex:1">' +
            '<label class="pt-chk-line" style="white-space:nowrap"><input type="checkbox" id="ptcr_gen_img"' + (cd.genOpts.withImage ? ' checked' : '') + '><span>同时 AI 生图</span></label>' +
            '<button type="button" class="btn btn-primary btn-sm" data-act="pt-cr-ai-gen"' + (cd.generating ? ' disabled' : '') + '>' + ico('sparkles', 'sm') + (cd.generating ? ' AI 生成中…' : ' AI 生成创意') + '</button>' +
          '</div>' +
        '</div>'
      : '';

    var manualFormHtml = (writable && cd.showManualForm)
      ? '<div class="pt-cr-form">' +
          '<div class="pt-sec-title" style="margin-top:0">手工新建测试创意</div>' +
          '<div class="form-grid-3">' +
            '<div class="f-row"><label>创意名称 *</label><input class="inp" id="ptcr_m_title" placeholder="例如：显瘦痛点对比图"></div>' +
            '<div class="f-row"><label>创意形式</label><select class="sel" id="ptcr_m_type">' +
              Object.keys(CREATIVE_TYPE_LABELS).map(function (k) { return '<option value="' + k + '">' + CREATIVE_TYPE_LABELS[k] + '</option>'; }).join('') +
            '</select></div>' +
            '<div class="f-row"><label>切入角度</label><input class="inp" id="ptcr_m_angle" placeholder="痛点解决 / 场景穿搭 / 限时促销"></div>' +
          '</div>' +
          '<div class="form-grid-2">' +
            '<div class="f-row"><label>黄金前 3 秒钩子 / 主大字</label><input class="inp" id="ptcr_m_hook" placeholder="第一眼抓住注意力的开场钩子"></div>' +
            '<div class="f-row"><label>卡片短标题 & CTA</label><div style="display:flex;gap:6px"><input class="inp" id="ptcr_m_headline" placeholder="卡片短标题" style="flex:1"><input class="inp" id="ptcr_m_cta" value="立即選購" style="width:100px"></div></div>' +
          '</div>' +
          '<div class="f-row"><label>广告主文案 / 视频脚本</label><textarea class="inp" id="ptcr_m_copy" rows="3" placeholder="完整广告文案或分秒脚本…"></textarea></div>' +
          '<div class="f-row"><label>视觉构图 / 画面建议</label><input class="inp" id="ptcr_m_vis" placeholder="画面构图、场景光线、核心卖点角标建议…"></div>' +
          '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px">' +
            '<button type="button" class="btn btn-ghost btn-xs" data-act="pt-cr-toggle-manual">取消</button>' +
            '<button type="button" class="btn btn-primary btn-xs" data-act="pt-cr-create-manual">' + ico('save', 'sm') + ' 保存到创意库</button>' +
          '</div>' +
        '</div>'
      : '';

    var statusTabs = '<div class="pt-cr-tabs">' +
      '<button type="button" class="pt-cr-tab' + (cd.statusFilter === 'all' ? ' on' : '') + '" data-act="pt-cr-filter" data-v="all">全部 (' + allCr.length + ')</button>' +
      Object.keys(CREATIVE_STATUS_META).map(function (k) {
        var cnt = allCr.filter(function (c) { return c.status === k; }).length;
        return '<button type="button" class="pt-cr-tab' + (cd.statusFilter === k ? ' on' : '') + '" data-act="pt-cr-filter" data-v="' + k + '">' + CREATIVE_STATUS_META[k].label + ' (' + cnt + ')</button>';
      }).join('') +
    '</div>';

    var cardsHtml = cd.loading
      ? '<div style="padding:36px;text-align:center;color:var(--ink-3)">正在加载该商品测试创意库…</div>'
      : (visibleCr.length
          ? '<div class="pt-cr-list">' +
              visibleCr.map(function (c) {
                var isEditing = cd.editingId === c.id;
                if (isEditing) {
                  return '<div class="pt-cr-card is-editing">' +
                    '<div class="form-grid-3">' +
                      '<div class="f-row"><label>创意名称</label><input class="inp" id="ptcr_e_title" value="' + esc(c.title) + '"></div>' +
                      '<div class="f-row"><label>形式</label><select class="sel" id="ptcr_e_type">' +
                        Object.keys(CREATIVE_TYPE_LABELS).map(function (k) { return '<option value="' + k + '"' + (c.creativeType === k ? ' selected' : '') + '>' + CREATIVE_TYPE_LABELS[k] + '</option>'; }).join('') +
                      '</select></div>' +
                      '<div class="f-row"><label>切入角度</label><input class="inp" id="ptcr_e_angle" value="' + esc(c.angle || '') + '"></div>' +
                    '</div>' +
                    '<div class="form-grid-2">' +
                      '<div class="f-row"><label>开场钩子 (Hook)</label><input class="inp" id="ptcr_e_hook" value="' + esc(c.hook || '') + '"></div>' +
                      '<div class="f-row"><label>短标题 / CTA</label><div style="display:flex;gap:6px"><input class="inp" id="ptcr_e_headline" value="' + esc(c.headline || '') + '" style="flex:1"><input class="inp" id="ptcr_e_cta" value="' + esc(c.cta || '立即選購') + '" style="width:100px"></div></div>' +
                    '</div>' +
                    '<div class="f-row"><label>主文案 / 分镜脚本</label><textarea class="inp" id="ptcr_e_copy" rows="3">' + esc(c.primaryCopy || '') + '</textarea></div>' +
                    '<div class="f-row"><label>视觉构图说明</label><input class="inp" id="ptcr_e_vis" value="' + esc(c.visualDirection || '') + '"></div>' +
                    '<div class="f-row"><label>AI 生图 Prompt</label><input class="inp" id="ptcr_e_prompt" value="' + esc(c.imagePrompt || '') + '"></div>' +
                    '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px">' +
                      '<button type="button" class="btn btn-ghost btn-xs" data-act="pt-cr-cancel-edit">取消</button>' +
                      '<button type="button" class="btn btn-primary btn-xs" data-act="pt-cr-save-edit" data-id="' + esc(c.id) + '">' + ico('save', 'sm') + ' 保存修改</button>' +
                    '</div>' +
                  '</div>';
                }
                var imgBusy = cd.imgBusyId === c.id;
                return '<div class="pt-cr-card">' +
                  '<div class="pt-cr-card-hd">' +
                    '<div class="pt-cr-card-hl">' +
                      '<span class="dp-code">' + esc(c.code) + '</span>' +
                      '<strong>' + esc(c.title) + '</strong>' +
                      '<span class="tag tag-gray">' + esc(CREATIVE_TYPE_LABELS[c.creativeType] || c.creativeType) + '</span>' +
                      (c.angle ? '<span class="tag tag-blue">' + esc(c.angle) + '</span>' : '') +
                      '<span class="tag ' + (c.source === 'ai' ? 'tag-purple' : 'tag-gray') + '">' + (c.source === 'ai' ? 'AI' : '手工') + '</span>' +
                      '<span class="pg-m tnum">评分 ' + (c.score || 80) + '</span>' +
                    '</div>' +
                    '<div class="pt-cr-card-hr">' +
                      (writable
                        ? '<select class="sel pt-cr-status-sel" data-pt-cr-status="' + esc(c.id) + '">' +
                            Object.keys(CREATIVE_STATUS_META).map(function (k) {
                              return '<option value="' + k + '"' + (c.status === k ? ' selected' : '') + '>' + CREATIVE_STATUS_META[k].label + '</option>';
                            }).join('') +
                          '</select>'
                        : '<span class="tag ' + ((CREATIVE_STATUS_META[c.status] || CREATIVE_STATUS_META.draft).cls) + '">' + esc((CREATIVE_STATUS_META[c.status] || CREATIVE_STATUS_META.draft).label) + '</span>') +
                    '</div>' +
                  '</div>' +
                  '<div class="pt-cr-body' + (c.imageUrl ? ' has-img' : '') + '">' +
                    '<div class="pt-cr-content">' +
                      (c.hook ? '<div class="pt-cr-hook"><span>HOOK</span>' + esc(c.hook) + '</div>' : '') +
                      (c.primaryCopy ? '<div class="pt-cr-copy">' + esc(c.primaryCopy).replace(/\n/g, '<br>') + '</div>' : '') +
                      '<div class="pt-cr-meta-row">' +
                        (c.headline ? '<span>标题：<b>' + esc(c.headline) + '</b></span>' : '') +
                        (c.cta ? '<span class="tag tag-gray">CTA: ' + esc(c.cta) + '</span>' : '') +
                        '<span class="pg-m">' + esc(CHANNEL_LABELS[c.targetChannel] || c.targetChannel) + ' · ' + esc(c.updatedAt || '') + '</span>' +
                      '</div>' +
                      (c.visualDirection ? '<div class="pt-cr-vis"><b>视觉/画面：</b>' + esc(c.visualDirection) + '</div>' : '') +
                    '</div>' +
                    (c.imageUrl
                      ? '<div class="pt-cr-img-box"><img src="' + esc(c.imageUrl) + '" alt="创意图" data-act="zoom-look" data-url="' + esc(c.imageUrl) + '" data-key="' + esc(c.code) + '"></div>'
                      : '') +
                  '</div>' +
                  '<div class="pt-cr-ft">' +
                    '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-cr-copy" data-id="' + esc(c.id) + '">' + ico('copy', 'sm') + ' 复制文案</button>' +
                    (writable
                      ? '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-cr-gen-img" data-id="' + esc(c.id) + '"' + (imgBusy ? ' disabled' : '') + '>' + ico('sparkles', 'sm') + (imgBusy ? ' 生图中…' : (c.imageUrl ? ' 重新 AI 生图' : ' AI 生成配图')) + '</button>' +
                        '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-cr-edit" data-id="' + esc(c.id) + '">' + ico('edit', 'sm') + ' 编辑</button>' +
                        '<button type="button" class="btn btn-subtle is-danger btn-xs" data-act="pt-cr-del" data-id="' + esc(c.id) + '">' + ico('trash', 'sm') + ' 删除</button>'
                      : '') +
                  '</div>' +
                '</div>';
              }).join('') +
            '</div>'
          : '<div style="padding:36px 20px;text-align:center;color:var(--ink-3);font-size:13px">该商品创意库暂无素材，点击上方「AI 生成创意」手动触发 AI 生成，或点击「手工新建创意」。</div>');

    var html = '<div class="drawer-hd">' +
      '<div>' +
        '<h3>商品专属测试创意库 · #' + cd.productId + '</h3>' +
        '<p class="pg-m" style="margin-top:2px">独立沉淀每款商品的测试广告创意、话术脚本与视觉配图</p>' +
      '</div>' +
      '<button type="button" class="btn btn-subtle btn-icon sm" data-act="close-modal">' + ico('x', 'sm') + '</button>' +
    '</div>' +
    '<div class="drawer-bd">' +
      '<div class="stack">' +
        '<div class="pt-drawer-prod pp-clickable" data-act="preview-product" data-pid="' + cd.productId + '" title="点击预览商品详情">' +
          '<img src="' + esc(p.productImageUrl || '../image/placeholder.png') + '" alt="">' +
          '<div class="pt-drawer-prod-info">' +
            '<div class="pt-drawer-prod-t">' + esc(p.title || ('商品 #' + cd.productId)) + '</div>' +
            '<div class="pt-drawer-prod-s tnum">售价 NT$' + fmtInt(p.sellPrice || 0) + (p.grossMarginPct ? ' · 毛利 ' + p.grossMarginPct + '%' : '') + (cd.testContext ? (' · 主投 ' + esc(CHANNEL_LABELS[cd.testContext.channel] || cd.testContext.channel) + ' · 建议 ' + (cd.testContext.creativeCountPlan || 3) + ' 组创意') : '') + '</div>' +
          '</div>' +
          '<span class="pt-drawer-prod-act">' + ico('eye', 'sm') + ' 查看详情</span>' +
        '</div>' +
        aiGenPanel +
        manualFormHtml +
        statusTabs +
        cardsHtml +
      '</div>' +
    '</div>' +
    '<div class="drawer-ft">' +
      '<span class="pg-m tnum">共 ' + allCr.length + ' 条创意</span>' +
      '<button type="button" class="btn btn-primary btn-sm" data-act="close-modal">完成</button>' +
    '</div>';

    ctx.openDrawer(html, { wide: true });
  }

  function triggerAiGenerateCreatives() {
    var cd = state.creativeDrawer;
    if (!cd || cd.generating) return;
    var cntEl = document.getElementById('ptcr_gen_cnt');
    var typeEl = document.getElementById('ptcr_gen_type');
    var chEl = document.getElementById('ptcr_gen_ch');
    var instEl = document.getElementById('ptcr_gen_inst');
    var imgEl = document.getElementById('ptcr_gen_img');
    cd.genOpts = {
      count: cntEl ? Number(cntEl.value) : 3,
      creativeType: typeEl ? typeEl.value : 'mixed',
      channel: chEl ? chEl.value : 'meta_fb',
      instruction: instEl ? instEl.value.trim() : '',
      withImage: imgEl ? imgEl.checked : false
    };

    if (!ctx.hasApi()) {
      ensureOfflineLoaded();
      var p = cd.product || { id: cd.productId, title: '测试商品 #' + cd.productId, sellPrice: 680 };
      var arr = state.offlineCreatives[cd.productId] || [];
      var angles = ['痛点解决 / 显瘦百搭', '场景穿搭 / 一衣多穿', '细节质感 / 口碑种草', 'UGC 实穿开箱', '限时促销冲量'];
      var types = ['image_ad', 'short_video', 'carousel', 'ugc_review', 'image_ad'];
      for (var i = 0; i < cd.genOpts.count; i++) {
        arr.unshift({
          id: 'ptc_' + Date.now().toString(36) + '_' + i,
          productId: cd.productId,
          code: 'CR-' + (1001 + arr.length),
          title: angles[i % angles.length].split(' / ')[0] + ' · ' + String(p.title || '').slice(0, 12),
          creativeType: cd.genOpts.creativeType === 'mixed' ? types[i % types.length] : cd.genOpts.creativeType,
          angle: angles[i % angles.length],
          hook: '还在找实穿显瘦的宝藏单品？这件直接闭眼入！',
          primaryCopy: '离线演示创意：聚焦「' + (p.title || '') + '」版型与性价比（NT$' + fmtInt(p.sellPrice || 680) + '），' + (cd.genOpts.instruction || '现货快速出货，限时优惠立即选购！'),
          headline: String(p.title || '').slice(0, 16) + ' · 限时特惠',
          cta: '立即選購',
          visualDirection: '清晰自然光棚拍构图，保留商品真实廓形与细节，右上角突出核心卖点标签。',
          imagePrompt: 'Clean studio commercial fashion ad photo',
          imageUrl: '',
          targetChannel: cd.genOpts.channel,
          status: 'draft',
          source: 'ai',
          aiMode: 'rule',
          score: 86 - i,
          createdAt: nowStr(),
          updatedAt: nowStr()
        });
      }
      state.offlineCreatives[cd.productId] = arr;
      cd.creatives = arr.slice();
      recalcOfflineSummary();
      saveOfflineState();
      renderCreativeDrawer();
      ctx.render();
      ctx.toast('离线演示：已生成 ' + cd.genOpts.count + ' 条商品测试创意');
      return;
    }

    cd.generating = true;
    renderCreativeDrawer();
    ctx.api.aiGenerateProductCreatives(cd.productId, Object.assign({}, cd.genOpts, {
      testItemId: cd.testItemId
    })).then(function (res) {
      if (!state.creativeDrawer || state.creativeDrawer.productId !== cd.productId) return;
      state.creativeDrawer.generating = false;
      state.creativeDrawer.creatives = Array.isArray(res.creatives) ? res.creatives : state.creativeDrawer.creatives;
      if (res.summary) state.summary = res.summary;
      renderCreativeDrawer();
      fetchSets({ silentRender: true }).then(function () { if (ctx.isProductTestNav()) ctx.render(); });
      var lbl = res.mode === 'live' ? 'AI 大模型已生成 ' : '已生成 ';
      ctx.toast(lbl + ((res.created && res.created.length) || 0) + ' 条创意' + (res.notice ? '（' + res.notice + '）' : ''));
    }).catch(function (err) {
      if (state.creativeDrawer) {
        state.creativeDrawer.generating = false;
        renderCreativeDrawer();
      }
      ctx.toast('AI 生成创意失败：' + ((err && err.message) || '未知错误'));
    });
  }

  /* ---------- 其他编辑弹窗（测试集编辑 / 批量调预算周期） ---------- */
  function openEditSetModal(setId) {
    var s = state.sets.find(function (x) { return x.id === setId; });
    if (!s) return;
    ctx.openModal(
      '<div class="modal-hd"><h3>编辑测试集 · ' + esc(s.code) + '</h3><button type="button" class="btn btn-subtle btn-icon sm" data-act="close-modal">' + ico('x', 'sm') + '</button></div>' +
      '<div class="modal-bd"><div class="stack">' +
        '<div class="f-row"><label>测试集名称</label><input class="inp" id="pt_es_name" value="' + esc(s.name) + '"></div>' +
        '<div class="f-row"><label>状态</label><select class="sel" id="pt_es_status">' +
          Object.keys(SET_STATUS_META).map(function (k) { return '<option value="' + k + '"' + (s.status === k ? ' selected' : '') + '>' + SET_STATUS_META[k].label + '</option>'; }).join('') +
        '</select></div>' +
        '<div class="f-row"><label>测试集备注</label><textarea class="inp" id="pt_es_note" rows="3">' + esc(s.note || '') + '</textarea></div>' +
      '</div></div>' +
      '<div class="modal-ft">' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="close-modal">取消</button>' +
        '<button type="button" class="btn btn-primary btn-sm" data-act="pt-save-set" data-id="' + esc(s.id) + '">' + ico('save', 'sm') + ' 保存</button>' +
      '</div>'
    );
  }

  function openBulkConfigModal() {
    var ids = Object.keys(state.checked).filter(function (id) { return state.checked[id]; });
    if (!ids.length) return;
    ctx.openModal(
      '<div class="modal-hd"><h3>批量调整测试预算与周期（已选 ' + ids.length + ' 款）</h3><button type="button" class="btn btn-subtle btn-icon sm" data-act="close-modal">' + ico('x', 'sm') + '</button></div>' +
      '<div class="modal-bd"><div class="stack">' +
        '<p class="pg-m">仅填写需要统一覆盖的字段，留空的字段将保持各商品原有设置不变。</p>' +
        '<div class="form-grid-2">' +
          '<div class="f-row"><label>统一总测试金额（可选）</label><input class="inp tnum" type="number" min="50" step="50" id="pt_bk_budget" placeholder="留空不修改"></div>' +
          '<div class="f-row"><label>统一测试周期天数（可选）</label><input class="inp tnum" type="number" min="1" max="90" step="1" id="pt_bk_days" placeholder="留空不修改"></div>' +
        '</div>' +
        '<div class="form-grid-2">' +
          '<div class="f-row"><label>统一主投渠道（可选）</label><select class="sel" id="pt_bk_channel">' +
            '<option value="">保持各自渠道</option>' +
            Object.keys(CHANNEL_LABELS).map(function (k) { return '<option value="' + k + '">' + CHANNEL_LABELS[k] + '</option>'; }).join('') +
          '</select></div>' +
          '<div class="f-row"><label>统一测试状态（可选）</label><select class="sel" id="pt_bk_status">' +
            '<option value="">保持各自状态</option>' +
            Object.keys(ITEM_STATUS_META).map(function (k) { return '<option value="' + k + '">' + ITEM_STATUS_META[k].label + '</option>'; }).join('') +
          '</select></div>' +
        '</div>' +
      '</div></div>' +
      '<div class="modal-ft">' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="close-modal">取消</button>' +
        '<button type="button" class="btn btn-primary btn-sm" data-act="pt-submit-bulk-config">' + ico('save', 'sm') + ' 应用到已选 ' + ids.length + ' 款</button>' +
      '</div>'
    );
  }

  /* ---------- 事件桥接（click / change / input） ---------- */
  function handleClick(act, el) {
    if (!act || act.indexOf('pt-') !== 0) return false;
    var v = el.getAttribute('data-v');
    var id = el.getAttribute('data-id');
    var pid = el.getAttribute('data-pid');

    switch (act) {
      case 'pt-view-tab':
        state.viewTab = v === 'all' ? 'all' : 'sets';
        state.checked = {};
        ctx.render();
        return true;
      case 'pt-refresh':
        fetchSets({ silentRender: false });
        return true;
      case 'pt-select-set':
        state.activeSetId = id || '';
        state.checked = {};
        ctx.render();
        return true;
      case 'pt-open-ai':
        openAiCreateModal(v || 'new', id || '');
        return true;
      case 'pt-submit-ai':
        submitAiCreate(id || '');
        return true;
      case 'pt-open-manual':
        openManualPickerModal(v || 'new', id || '');
        return true;
      case 'pt-pick-search': {
        if (!state.picker) return true;
        var kwEl = document.getElementById('pt_pick_kw');
        var catEl = document.getElementById('pt_pick_cat');
        var nEl = document.getElementById('pt_man_name');
        var pEl = document.getElementById('pt_man_profile');
        if (kwEl) state.picker.kw = kwEl.value.trim();
        if (catEl) state.picker.cat = catEl.value;
        if (nEl) state.picker.name = nEl.value;
        if (pEl) state.picker.budgetProfile = pEl.value;
        loadPickerPage(1);
        return true;
      }
      case 'pt-pick-page':
        loadPickerPage(Number(v) || 1);
        return true;
      case 'pt-pick-select-page':
        if (state.picker) {
          syncPickerFormFields();
          (state.picker.items || []).forEach(function (p) {
            if (!state.picker.existingMap[p.id]) state.picker.selected[p.id] = true;
          });
          renderManualPickerModal();
        }
        return true;
      case 'pt-submit-manual':
        submitManualPicker();
        return true;
      case 'pt-edit-set':
        openEditSetModal(id);
        return true;
      case 'pt-save-set': {
        var name = ((document.getElementById('pt_es_name') || {}).value || '').trim();
        var status = (document.getElementById('pt_es_status') || {}).value;
        var note = ((document.getElementById('pt_es_note') || {}).value || '').trim();
        if (!name) { ctx.toast('请输入测试集名称'); return true; }
        if (!ctx.hasApi()) {
          var s = state.sets.find(function (x) { return x.id === id; });
          if (s) { s.name = name; s.status = status; s.note = note; s.updatedAt = nowStr(); }
          recalcOfflineSummary(); saveOfflineState(); ctx.closeModal(); ctx.render(); ctx.toast('已更新测试集');
          return true;
        }
        ctx.api.updateProductTestSet(id, { name: name, status: status, note: note }).then(function (res) {
          applyServerPayload(res, id);
          ctx.closeModal();
          ctx.render();
          ctx.toast('测试集已更新');
        }).catch(function (err) { ctx.toast('更新失败：' + ((err && err.message) || '')); });
        return true;
      }
      case 'pt-del-set': {
        var target = state.sets.find(function (x) { return x.id === id; });
        if (!target) return true;
        ctx.openConfirm({
          title: '确认删除测试集？',
          desc: '将删除测试集「' + target.code + ' ' + target.name + '」及其待测列表（各商品已沉淀的创意库仍会保留）。',
          danger: true,
          confirmText: '确认删除',
          onConfirm: function () {
            if (!ctx.hasApi()) {
              state.sets = state.sets.filter(function (x) { return x.id !== id; });
              state.activeSetId = state.sets.length ? state.sets[0].id : '';
              recalcOfflineSummary(); saveOfflineState(); ctx.render(); ctx.toast('已删除测试集');
              return;
            }
            ctx.api.deleteProductTestSet(id).then(function (res) {
              applyServerPayload(res);
              ctx.render();
              ctx.toast('已删除测试集');
            }).catch(function (err) { ctx.toast('删除失败：' + ((err && err.message) || '')); });
          }
        });
        return true;
      }
      case 'pt-open-config':
        openItemConfigDrawer(id);
        return true;
      case 'pt-save-config':
        saveItemConfig(id);
        return true;
      case 'pt-item-reset-smart':
      case 'pt-item-recompute': {
        var isRecomp = act === 'pt-item-recompute';
        if (!ctx.hasApi()) {
          var found = findItemById(id);
          if (found) {
            var sm = found.item.smartDefaults || {};
            Object.assign(found.item, sm, { isCustomized: false, updatedAt: nowStr() });
            recalcOfflineSummary(); saveOfflineState();
            openItemConfigDrawer(id);
            ctx.render();
          }
          ctx.toast('已恢复智能默认参数');
          return true;
        }
        ctx.api.updateProductTestItem(id, isRecomp ? { recomputeSmartDefaults: true } : { resetToSmartDefaults: true }).then(function (res) {
          applyServerPayload(res);
          ctx.render();
          openItemConfigDrawer(id);
          ctx.toast(isRecomp ? '已按最新商品数据重新智能测算参数' : '已恢复智能默认测试参数');
        }).catch(function (err) { ctx.toast('操作失败：' + ((err && err.message) || '')); });
        return true;
      }
      case 'pt-del-item': {
        if (!ctx.hasApi()) {
          state.sets.forEach(function (s) { s.items = (s.items || []).filter(function (x) { return x.id !== id; }); });
          delete state.checked[id];
          recalcOfflineSummary(); saveOfflineState(); ctx.render(); ctx.toast('已从测试集移除');
          return true;
        }
        ctx.api.bulkDeleteProductTestItems([id]).then(function (res) {
          applyServerPayload(res);
          ctx.render();
          ctx.toast('已从测试集移除该商品');
        }).catch(function (err) { ctx.toast('移除失败：' + ((err && err.message) || '')); });
        return true;
      }
      case 'pt-bulk-status': {
        var ids = Object.keys(state.checked).filter(function (k) { return state.checked[k]; });
        if (!ids.length) return true;
        if (!ctx.hasApi()) {
          ids.forEach(function (iid) { var f = findItemById(iid); if (f) f.item.status = v; });
          recalcOfflineSummary(); saveOfflineState(); state.checked = {}; ctx.render(); ctx.toast('已批量更新状态');
          return true;
        }
        ctx.api.bulkUpdateProductTestItems({ ids: ids, status: v }).then(function (res) {
          applyServerPayload(res);
          state.checked = {};
          ctx.render();
          ctx.toast('已批量更新 ' + (res.updatedCount || ids.length) + ' 款商品状态');
        }).catch(function (err) { ctx.toast('批量操作失败：' + ((err && err.message) || '')); });
        return true;
      }
      case 'pt-bulk-reset-smart': {
        var rIds = Object.keys(state.checked).filter(function (k) { return state.checked[k]; });
        if (!rIds.length) return true;
        if (!ctx.hasApi()) {
          rIds.forEach(function (iid) { var f = findItemById(iid); if (f && f.item.smartDefaults) Object.assign(f.item, f.item.smartDefaults, { isCustomized: false }); });
          recalcOfflineSummary(); saveOfflineState(); state.checked = {}; ctx.render(); ctx.toast('已批量恢复智能默认');
          return true;
        }
        ctx.api.bulkUpdateProductTestItems({ ids: rIds, resetToSmartDefaults: true }).then(function (res) {
          applyServerPayload(res);
          state.checked = {};
          ctx.render();
          ctx.toast('已为 ' + (res.updatedCount || rIds.length) + ' 款商品恢复智能默认参数');
        }).catch(function (err) { ctx.toast('操作失败：' + ((err && err.message) || '')); });
        return true;
      }
      case 'pt-open-bulk-config':
        openBulkConfigModal();
        return true;
      case 'pt-submit-bulk-config': {
        var bIds = Object.keys(state.checked).filter(function (k) { return state.checked[k]; });
        if (!bIds.length) return true;
        var patch = { ids: bIds };
        var bVal = (document.getElementById('pt_bk_budget') || {}).value;
        var dVal = (document.getElementById('pt_bk_days') || {}).value;
        var cVal = (document.getElementById('pt_bk_channel') || {}).value;
        var sVal = (document.getElementById('pt_bk_status') || {}).value;
        if (bVal) patch.testBudget = Number(bVal);
        if (dVal) patch.testDays = Number(dVal);
        if (cVal) patch.channel = cVal;
        if (sVal) patch.status = sVal;
        if (Object.keys(patch).length <= 1) { ctx.toast('请至少填写一项需要批量调整的参数'); return true; }
        if (!ctx.hasApi()) {
          bIds.forEach(function (iid) {
            var f = findItemById(iid);
            if (!f) return;
            if (patch.testBudget) f.item.testBudget = patch.testBudget;
            if (patch.testDays) f.item.testDays = patch.testDays;
            if (patch.testBudget || patch.testDays) f.item.dailyBudget = Math.round(f.item.testBudget / Math.max(1, f.item.testDays));
            if (patch.channel) f.item.channel = patch.channel;
            if (patch.status) f.item.status = patch.status;
            f.item.isCustomized = true;
          });
          recalcOfflineSummary(); saveOfflineState(); state.checked = {}; ctx.closeModal(); ctx.render(); ctx.toast('批量调整已生效');
          return true;
        }
        ctx.api.bulkUpdateProductTestItems(patch).then(function (res) {
          applyServerPayload(res);
          state.checked = {};
          ctx.closeModal();
          ctx.render();
          ctx.toast('已批量更新 ' + (res.updatedCount || bIds.length) + ' 款商品测试参数');
        }).catch(function (err) { ctx.toast('批量更新失败：' + ((err && err.message) || '')); });
        return true;
      }
      case 'pt-bulk-del': {
        var dIds = Object.keys(state.checked).filter(function (k) { return state.checked[k]; });
        if (!dIds.length) return true;
        ctx.openConfirm({
          title: '批量移除 ' + dIds.length + ' 款测试商品？',
          desc: '仅从测试集中移除，不会删除商品库原商品及已保存的商品测试创意库。',
          danger: true,
          confirmText: '确认移除',
          onConfirm: function () {
            if (!ctx.hasApi()) {
              var rm = {}; dIds.forEach(function (x) { rm[x] = true; });
              state.sets.forEach(function (s) { s.items = (s.items || []).filter(function (x) { return !rm[x.id]; }); });
              state.checked = {}; recalcOfflineSummary(); saveOfflineState(); ctx.render(); ctx.toast('已批量移除');
              return;
            }
            ctx.api.bulkDeleteProductTestItems(dIds).then(function (res) {
              applyServerPayload(res);
              state.checked = {};
              ctx.render();
              ctx.toast('已批量移除 ' + dIds.length + ' 款商品');
            }).catch(function (err) { ctx.toast('批量移除失败：' + ((err && err.message) || '')); });
          }
        });
        return true;
      }
      /* ---------- 创意库抽屉事件 ---------- */
      case 'pt-open-creatives':
        openCreativeDrawer(pid, id || '');
        return true;
      case 'pt-cr-ai-gen':
        triggerAiGenerateCreatives();
        return true;
      case 'pt-cr-toggle-manual':
        if (state.creativeDrawer) {
          state.creativeDrawer.showManualForm = !state.creativeDrawer.showManualForm;
          renderCreativeDrawer();
        }
        return true;
      case 'pt-cr-create-manual': {
        var cd = state.creativeDrawer;
        if (!cd) return true;
        var title = ((document.getElementById('ptcr_m_title') || {}).value || '').trim();
        if (!title) { ctx.toast('请输入创意名称'); return true; }
        var body = {
          title: title,
          creativeType: (document.getElementById('ptcr_m_type') || {}).value || 'image_ad',
          angle: ((document.getElementById('ptcr_m_angle') || {}).value || '').trim(),
          hook: ((document.getElementById('ptcr_m_hook') || {}).value || '').trim(),
          headline: ((document.getElementById('ptcr_m_headline') || {}).value || '').trim(),
          cta: ((document.getElementById('ptcr_m_cta') || {}).value || '立即選購').trim(),
          primaryCopy: ((document.getElementById('ptcr_m_copy') || {}).value || '').trim(),
          visualDirection: ((document.getElementById('ptcr_m_vis') || {}).value || '').trim(),
          targetChannel: (cd.genOpts && cd.genOpts.channel) || 'meta_fb',
          testItemId: cd.testItemId || '',
          source: 'manual'
        };
        if (!ctx.hasApi()) {
          ensureOfflineLoaded();
          var list = state.offlineCreatives[cd.productId] || [];
          list.unshift(Object.assign({}, body, {
            id: 'ptc_' + Date.now().toString(36),
            productId: cd.productId,
            code: 'CR-' + (1001 + list.length),
            status: 'draft',
            score: 82,
            imageUrl: '',
            imagePrompt: '',
            createdAt: nowStr(),
            updatedAt: nowStr()
          }));
          state.offlineCreatives[cd.productId] = list;
          cd.creatives = list.slice();
          cd.showManualForm = false;
          recalcOfflineSummary(); saveOfflineState();
          renderCreativeDrawer(); ctx.render(); ctx.toast('已保存到该商品创意库');
          return true;
        }
        ctx.api.createProductCreative(cd.productId, body).then(function (res) {
          if (!state.creativeDrawer) return;
          state.creativeDrawer.creatives = res.creatives || state.creativeDrawer.creatives;
          state.creativeDrawer.showManualForm = false;
          if (res.summary) state.summary = res.summary;
          renderCreativeDrawer();
          fetchSets({ silentRender: true }).then(function () { if (ctx.isProductTestNav()) ctx.render(); });
          ctx.toast('已新增手工创意');
        }).catch(function (err) { ctx.toast('新增失败：' + ((err && err.message) || '')); });
        return true;
      }
      case 'pt-cr-filter':
        if (state.creativeDrawer) {
          state.creativeDrawer.statusFilter = v || 'all';
          renderCreativeDrawer();
        }
        return true;
      case 'pt-cr-edit':
        if (state.creativeDrawer) {
          state.creativeDrawer.editingId = id || '';
          renderCreativeDrawer();
        }
        return true;
      case 'pt-cr-cancel-edit':
        if (state.creativeDrawer) {
          state.creativeDrawer.editingId = '';
          renderCreativeDrawer();
        }
        return true;
      case 'pt-cr-save-edit': {
        var cdE = state.creativeDrawer;
        if (!cdE) return true;
        var patchCr = {
          title: ((document.getElementById('ptcr_e_title') || {}).value || '').trim(),
          creativeType: (document.getElementById('ptcr_e_type') || {}).value,
          angle: ((document.getElementById('ptcr_e_angle') || {}).value || '').trim(),
          hook: ((document.getElementById('ptcr_e_hook') || {}).value || '').trim(),
          headline: ((document.getElementById('ptcr_e_headline') || {}).value || '').trim(),
          cta: ((document.getElementById('ptcr_e_cta') || {}).value || '').trim(),
          primaryCopy: ((document.getElementById('ptcr_e_copy') || {}).value || '').trim(),
          visualDirection: ((document.getElementById('ptcr_e_vis') || {}).value || '').trim(),
          imagePrompt: ((document.getElementById('ptcr_e_prompt') || {}).value || '').trim()
        };
        if (!patchCr.title) { ctx.toast('创意名称不能为空'); return true; }
        if (!ctx.hasApi()) {
          var arrE = state.offlineCreatives[cdE.productId] || [];
          arrE.forEach(function (c) { if (c.id === id) Object.assign(c, patchCr, { updatedAt: nowStr() }); });
          cdE.creatives = arrE.slice();
          cdE.editingId = '';
          saveOfflineState();
          renderCreativeDrawer();
          ctx.toast('已更新创意');
          return true;
        }
        ctx.api.updateProductCreative(id, patchCr).then(function (res) {
          if (!state.creativeDrawer) return;
          state.creativeDrawer.creatives = state.creativeDrawer.creatives.map(function (c) { return c.id === id ? res.creative : c; });
          state.creativeDrawer.editingId = '';
          renderCreativeDrawer();
          ctx.toast('已保存创意修改');
        }).catch(function (err) { ctx.toast('保存失败：' + ((err && err.message) || '')); });
        return true;
      }
      case 'pt-cr-copy': {
        var cdC = state.creativeDrawer;
        var hit = cdC && (cdC.creatives || []).find(function (c) { return c.id === id; });
        if (hit && ctx.copyText) {
          var fullText = [
            hit.hook ? ('【Hook】' + hit.hook) : '',
            hit.primaryCopy || '',
            hit.headline ? ('【标题】' + hit.headline) : '',
            hit.cta ? ('【CTA】' + hit.cta) : ''
          ].filter(Boolean).join('\n');
          ctx.copyText(fullText, hit.code + ' 创意文案');
        }
        return true;
      }
      case 'pt-cr-gen-img': {
        var cdI = state.creativeDrawer;
        if (!cdI || cdI.imgBusyId) return true;
        if (!ctx.hasApi()) {
          ctx.toast('AI 生图需在服务端并配置 AI 中转站生图模型后使用');
          return true;
        }
        cdI.imgBusyId = id;
        renderCreativeDrawer();
        ctx.api.generateProductCreativeImage(id, {}).then(function (res) {
          if (!state.creativeDrawer) return;
          state.creativeDrawer.imgBusyId = '';
          if (res.creative) {
            state.creativeDrawer.creatives = state.creativeDrawer.creatives.map(function (c) { return c.id === id ? res.creative : c; });
          }
          renderCreativeDrawer();
          ctx.toast('已为创意生成 AI 配图');
        }).catch(function (err) {
          if (state.creativeDrawer) {
            state.creativeDrawer.imgBusyId = '';
            renderCreativeDrawer();
          }
          ctx.toast('AI 生图失败：' + ((err && err.message) || '未知错误'));
        });
        return true;
      }
      case 'pt-cr-del': {
        var cdD = state.creativeDrawer;
        if (!cdD) return true;
        if (!ctx.hasApi()) {
          state.offlineCreatives[cdD.productId] = (state.offlineCreatives[cdD.productId] || []).filter(function (c) { return c.id !== id; });
          cdD.creatives = state.offlineCreatives[cdD.productId].slice();
          recalcOfflineSummary(); saveOfflineState();
          renderCreativeDrawer(); ctx.render(); ctx.toast('已删除创意');
          return true;
        }
        ctx.api.deleteProductCreative(id).then(function (res) {
          if (!state.creativeDrawer) return;
          state.creativeDrawer.creatives = state.creativeDrawer.creatives.filter(function (c) { return c.id !== id; });
          if (res.summary) state.summary = res.summary;
          renderCreativeDrawer();
          fetchSets({ silentRender: true }).then(function () { if (ctx.isProductTestNav()) ctx.render(); });
          ctx.toast('已删除创意');
        }).catch(function (err) { ctx.toast('删除失败：' + ((err && err.message) || '')); });
        return true;
      }
      default:
        return false;
    }
  }

  function handleChange(t) {
    if (!t) return false;
    if (t.id === 'pt_ai_strategy') {
      var desc = document.getElementById('pt_ai_strategy_desc');
      if (desc) desc.textContent = STRATEGY_DESCS[t.value] || '';
      return true;
    }
    if (t.id === 'pt_pick_cat' && state.picker) {
      state.picker.cat = t.value;
      var kwEl = document.getElementById('pt_pick_kw');
      if (kwEl) state.picker.kw = kwEl.value.trim();
      loadPickerPage(1);
      return true;
    }
    if (t.hasAttribute('data-pt-pick-pid') && state.picker) {
      syncPickerFormFields();
      var pid = Number(t.getAttribute('data-pt-pick-pid'));
      if (t.checked) state.picker.selected[pid] = true;
      else delete state.picker.selected[pid];
      renderManualPickerModal();
      return true;
    }
    if (t.hasAttribute('data-pt-filter')) {
      var k = t.getAttribute('data-pt-filter');
      state.filter[k] = t.value;
      state.checked = {};
      ctx.render();
      return true;
    }
    if (t.hasAttribute('data-pt-chk-all')) {
      var items = getVisibleItems();
      if (t.checked) items.forEach(function (it) { state.checked[it.id] = true; });
      else state.checked = {};
      ctx.render();
      return true;
    }
    if (t.hasAttribute('data-pt-chk')) {
      var iid = t.getAttribute('data-pt-chk');
      if (t.checked) state.checked[iid] = true;
      else delete state.checked[iid];
      ctx.render();
      return true;
    }
    if (t.hasAttribute('data-pt-set-status')) {
      var sid = t.getAttribute('data-pt-set-status');
      var nextSt = t.value;
      if (!ctx.hasApi()) {
        var s = state.sets.find(function (x) { return x.id === sid; });
        if (s) { s.status = nextSt; s.updatedAt = nowStr(); }
        recalcOfflineSummary(); saveOfflineState(); ctx.render();
        return true;
      }
      ctx.api.updateProductTestSet(sid, { status: nextSt }).then(function (res) {
        applyServerPayload(res, sid);
        ctx.render();
        ctx.toast('已更新测试集状态');
      }).catch(function (err) { ctx.toast('更新失败：' + ((err && err.message) || '')); });
      return true;
    }
    if (t.hasAttribute('data-pt-item-status')) {
      var itemId = t.getAttribute('data-pt-item-status');
      var nextItemSt = t.value;
      if (!ctx.hasApi()) {
        var f = findItemById(itemId);
        if (f) { f.item.status = nextItemSt; f.item.updatedAt = nowStr(); }
        recalcOfflineSummary(); saveOfflineState(); ctx.render();
        return true;
      }
      ctx.api.updateProductTestItem(itemId, { status: nextItemSt }).then(function (res) {
        applyServerPayload(res);
        ctx.render();
        ctx.toast('已更新测试状态');
      }).catch(function (err) { ctx.toast('更新失败：' + ((err && err.message) || '')); });
      return true;
    }
    if (t.hasAttribute('data-pt-cr-status')) {
      var cid = t.getAttribute('data-pt-cr-status');
      var nextCrSt = t.value;
      if (!ctx.hasApi()) {
        var cd = state.creativeDrawer;
        if (cd) {
          (state.offlineCreatives[cd.productId] || []).forEach(function (c) { if (c.id === cid) c.status = nextCrSt; });
          cd.creatives = (state.offlineCreatives[cd.productId] || []).slice();
          recalcOfflineSummary(); saveOfflineState(); renderCreativeDrawer(); ctx.render();
        }
        return true;
      }
      ctx.api.updateProductCreative(cid, { status: nextCrSt }).then(function (res) {
        if (state.creativeDrawer && res.creative) {
          state.creativeDrawer.creatives = state.creativeDrawer.creatives.map(function (c) { return c.id === cid ? res.creative : c; });
          if (res.summary) state.summary = res.summary;
          renderCreativeDrawer();
          fetchSets({ silentRender: true }).then(function () { if (ctx.isProductTestNav()) ctx.render(); });
        }
        ctx.toast('已更新创意状态');
      }).catch(function (err) { ctx.toast('更新失败：' + ((err && err.message) || '')); });
      return true;
    }
    return false;
  }

  function handleInput(t) {
    if (!t) return false;
    // Budget / days / daily live linkage inside config drawer
    if (t.id === 'ptc_budget' || t.id === 'ptc_days') {
      var bEl = document.getElementById('ptc_budget');
      var dEl = document.getElementById('ptc_days');
      var dyEl = document.getElementById('ptc_daily');
      if (bEl && dEl && dyEl) {
        var b = Number(bEl.value);
        var d = Math.max(1, Number(dEl.value) || 1);
        if (Number.isFinite(b) && b > 0) dyEl.value = String(Math.round(b / d));
      }
      return true;
    }
    if (t.id === 'ptc_daily') {
      var bEl2 = document.getElementById('ptc_budget');
      var dEl2 = document.getElementById('ptc_days');
      var dy = Number(t.value);
      var d2 = Math.max(1, Number(dEl2 && dEl2.value) || 1);
      if (bEl2 && Number.isFinite(dy) && dy > 0) bEl2.value = String(Math.round(dy * d2));
      return true;
    }
    return false;
  }

  function handleSearchInput(t, immediate) {
    if (!t) return false;
    if (t.id === 'pt_kw') {
      state.filter.kw = t.value;
      ctx.render();
      var inp = document.getElementById('pt_kw');
      if (inp) { inp.focus(); try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) {} }
      return true;
    }
    if (t.id === 'pt_pick_kw' && state.picker) {
      state.picker.kw = t.value;
      if (immediate) loadPickerPage(1);
      return true;
    }
    return false;
  }

  function handleClearSearch(targetId) {
    if (targetId === 'pt_kw') {
      state.filter.kw = '';
      ctx.render();
      var inp = document.getElementById('pt_kw');
      if (inp) inp.focus();
      return true;
    }
    return false;
  }

  window.GG_PRODUCT_TEST = {
    init: init,
    setInitialSummary: setInitialSummary,
    getBadgeCount: getBadgeCount,
    fetchSets: fetchSets,
    renderTopLeft: renderTopLeft,
    renderTopRight: renderTopRight,
    renderView: renderView,
    handleClick: handleClick,
    handleChange: handleChange,
    handleInput: handleInput,
    handleSearchInput: handleSearchInput,
    handleClearSearch: handleClearSearch,
    openAiCreateModal: openAiCreateModal,
    openManualPickerModal: openManualPickerModal
  };
})();
