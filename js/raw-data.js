/* ==========================================================
   逛逛运动 · 后台管理「原始数据」模块
   按照 wnsys_5categories_10samples.json 的 6 个数据分类提供专属展示页：
   1. 原始订单 (orders)
   2. 商品 (products)
   3. 产品监测 (monitor)
   4. 广告成效-商品成效 (ad_insights)
   5. 购物车加购 (cart)
   6. 订单利润列表 (order_profit)
   ========================================================== */
(function () {
  'use strict';

  var DEFAULT_CATS = [
    { categoryKey: 'orders', categoryName: '原始订单', shortName: '原始订单', sourceType: 'api', icon: 'fileText' },
    { categoryKey: 'products', categoryName: '商品', shortName: '商品', sourceType: 'api', icon: 'box' },
    { categoryKey: 'monitor', categoryName: '产品监测', shortName: '产品监测', sourceType: 'api', icon: 'activity' },
    { categoryKey: 'ad_insights', categoryName: '广告成效-商品成效', shortName: '广告成效-商品成效', sourceType: 'api', icon: 'trendingUp' },
    { categoryKey: 'cart', categoryName: '购物车加购', shortName: '购物车加购', sourceType: 'api', icon: 'shoppingCart' },
    { categoryKey: 'order_profit', categoryName: '订单利润列表', shortName: '订单利润列表', sourceType: 'excel', icon: 'dollarSign' }
  ];

  var CAT_ICON_MAP = {
    orders: 'fileText',
    products: 'box',
    monitor: 'activity',
    ad_insights: 'trendingUp',
    cart: 'shoppingCart',
    order_profit: 'dollarSign'
  };

  var ctx = null; // Injected by admin.js via init(bridge)

  var state = {
    datasets: DEFAULT_CATS.map(function (c) { return Object.assign({ storedCount: 0, totalElements: 0 }, c); }),
    activeCat: 'orders',
    showParams: false,
    filters: {
      orders: { kw: '', status: 'all', scope: 'all', source: 'all', userLevel: 'all', sort: 'default', page: 1, pageSize: 20 },
      products: { kw: '', status: 'all', scope: 'all', group: 'all', supplierType: 'all', sort: 'default', page: 1, pageSize: 20 },
      monitor: { kw: '', cat1: 'all', scope: 'all', status: 'all', sort: 'default', page: 1, pageSize: 20 },
      ad_insights: { kw: '', adTag: 'all', cat1: 'all', sort: 'default', page: 1, pageSize: 20 },
      cart: { kw: '', status: 'all', scope: 'all', source: 'all', itemType: 'all', sort: 'default', page: 1, pageSize: 20 },
      order_profit: { kw: '', scope: 'all', status: 'all', pay: 'all', ship: 'all', profitSign: 'all', sort: 'default', page: 1, pageSize: 20 }
    },
    pages: {}, // categoryKey -> { loading, loaded, error, dataset, facets, summary, items, total, page, pageSize, totalPages }
    reqSeq: 0,
    kwTimer: null,
    importPreview: null
  };

  function esc(s) { return ctx ? ctx.esc(s) : String(s == null ? '' : s); }
  function ico(n, cls) { return ctx ? ctx.ico(n, cls) : ''; }
  function money(n) { return Math.round(Number(n) || 0).toLocaleString('en-US'); }
  function fmtDec(n, digits) {
    var v = Number(n);
    if (!Number.isFinite(v)) return '0';
    var d = digits != null ? digits : 2;
    return v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function fmtInt(n) { return Math.round(Number(n) || 0).toLocaleString('en-US'); }
  function fmtPct(v, isRatio) {
    if (v == null || v === '' || v === '-') return '—';
    var n = Number(v);
    if (!Number.isFinite(n)) return String(v);
    return (isRatio ? (n * 100) : n).toFixed(2) + '%';
  }
  function fmtDeltaPill(pct) {
    if (pct == null || !Number.isFinite(Number(pct))) return '';
    var n = Number(pct);
    var cls = n > 0 ? 'raw-delta is-up' : (n < 0 ? 'raw-delta is-down' : 'raw-delta');
    var arrow = n > 0 ? '▲' : (n < 0 ? '▼' : '·');
    return '<span class="' + cls + '">' + arrow + Math.abs(n).toFixed(1) + '%</span>';
  }
  function safeUrl(u) {
    var s = String(u || '').trim();
    if (!s) return '';
    if (s.indexOf('//') === 0) return 'https:' + s;
    if (/^https?:\/\//i.test(s)) return s;
    return '';
  }

  function ensureFilter(catKey) {
    if (!state.filters[catKey]) {
      state.filters[catKey] = { kw: '', sort: 'default', page: 1, pageSize: 20 };
    }
    return state.filters[catKey];
  }

  function ensurePageState(catKey) {
    if (!state.pages[catKey]) {
      state.pages[catKey] = {
        loading: false,
        loaded: false,
        error: '',
        dataset: null,
        facets: {},
        summary: {},
        items: [],
        total: 0,
        page: 1,
        pageSize: 20,
        totalPages: 1
      };
    }
    return state.pages[catKey];
  }

  function setDatasets(list) {
    if (!Array.isArray(list) || !list.length) return;
    state.datasets = list.map(function (d) {
      return Object.assign({}, d, { icon: CAT_ICON_MAP[d.categoryKey] || 'fileText' });
    });
    if (!state.datasets.some(function (d) { return d.categoryKey === state.activeCat; })) {
      state.activeCat = state.datasets[0].categoryKey;
    }
  }

  function getDatasets() {
    return state.datasets;
  }

  function getActiveCategory() {
    return state.activeCat;
  }

  function getTotalStoredCount() {
    return state.datasets.reduce(function (sum, d) { return sum + (Number(d.storedCount) || 0); }, 0);
  }

  function activeDatasetMeta(catKey) {
    var k = catKey || state.activeCat;
    var pg = state.pages[k];
    if (pg && pg.dataset) return pg.dataset;
    for (var i = 0; i < state.datasets.length; i++) {
      if (state.datasets[i].categoryKey === k) return state.datasets[i];
    }
    return { categoryKey: k, categoryName: k, shortName: k, storedCount: 0, totalElements: 0 };
  }

  function init(bridge) {
    ctx = bridge;
    if (bridge && Array.isArray(bridge.initialDatasets) && bridge.initialDatasets.length) {
      setDatasets(bridge.initialDatasets);
    }
  }

  function buildQueryParams(catKey) {
    var f = ensureFilter(catKey);
    var q = { page: f.page || 1, pageSize: f.pageSize || 20 };
    Object.keys(f).forEach(function (k) {
      if (k === 'page' || k === 'pageSize') return;
      var v = f[k];
      if (v !== undefined && v !== null && v !== '' && v !== 'all' && v !== 'default') {
        q[k] = v;
      }
    });
    return q;
  }

  function hasActiveFilters(catKey) {
    var f = ensureFilter(catKey);
    return Object.keys(f).some(function (k) {
      if (k === 'page' || k === 'pageSize') return false;
      var v = f[k];
      return v !== undefined && v !== null && v !== '' && v !== 'all' && v !== 'default';
    });
  }

  function resetFilters(catKey) {
    var f = ensureFilter(catKey);
    Object.keys(f).forEach(function (k) {
      if (k === 'kw') f[k] = '';
      else if (k === 'sort') f[k] = 'default';
      else if (k === 'page') f[k] = 1;
      else if (k === 'pageSize') f[k] = f.pageSize || 20;
      else f[k] = 'all';
    });
  }

  function fetchCategory(catKey, opts) {
    var k = catKey || state.activeCat;
    var pg = ensurePageState(k);
    if (!ctx || !ctx.hasApi()) {
      pg.loading = false;
      pg.loaded = true;
      if (ctx) ctx.render();
      return Promise.resolve(null);
    }
    var seq = ++state.reqSeq;
    pg.loading = true;
    pg.error = '';
    if (!opts || !opts.silentRender) ctx.render();
    var q = buildQueryParams(k);
    return ctx.api.queryRawData(k, q).then(function (res) {
      if (seq !== state.reqSeq && k === state.activeCat) return res;
      pg.loading = false;
      pg.loaded = true;
      pg.error = '';
      pg.dataset = res.dataset || null;
      pg.facets = res.facets || {};
      pg.summary = res.summary || {};
      pg.items = Array.isArray(res.items) ? res.items : [];
      pg.total = Number(res.total) || 0;
      pg.page = Number(res.page) || 1;
      pg.pageSize = Number(res.pageSize) || 20;
      pg.totalPages = Number(res.totalPages) || 1;
      // Sync dataset badge count
      if (res.dataset) {
        for (var i = 0; i < state.datasets.length; i++) {
          if (state.datasets[i].categoryKey === k) {
            state.datasets[i] = Object.assign({}, state.datasets[i], res.dataset);
            break;
          }
        }
      }
      if (ctx && ctx.isRawNav()) ctx.render();
      return res;
    }).catch(function (err) {
      pg.loading = false;
      pg.loaded = true;
      pg.error = (err && err.message) || '加载原始数据失败';
      if (ctx && ctx.isRawNav()) ctx.render();
      return null;
    });
  }

  function refreshDatasets() {
    if (!ctx || !ctx.hasApi()) return Promise.resolve(null);
    return ctx.api.listRawDatasets().then(function (res) {
      if (res && Array.isArray(res.datasets)) {
        setDatasets(res.datasets);
        if (ctx) ctx.render();
      }
      return res;
    }).catch(function () { return null; });
  }

  function selectCategory(catKey, forceFetch) {
    var k = catKey || state.activeCat || 'orders';
    state.activeCat = k;
    state.showParams = false;
    var pg = ensurePageState(k);
    if (ctx) ctx.render();
    if (forceFetch || !pg.loaded) {
      fetchCategory(k, { silentRender: true });
    }
  }

  /* ---------- 状态与字段语义映射 ---------- */
  function orderStatusBadge(st, noPassReason) {
    var n = Number(st);
    if (n === 5 || noPassReason) {
      return '<span class="dot-status is-danger"><i></i>异常待审 (' + esc(st) + ')</span>' +
        (noPassReason ? '<div><span class="tag tag-danger" style="margin-top:3px">' + esc(noPassReason) + '</span></div>' : '');
    }
    if (n === 25) return '<span class="dot-status is-ok"><i></i>已通过 (' + esc(st) + ')</span>';
    return '<span class="dot-status"><i></i>状态 ' + esc(st) + '</span>';
  }

  function productStatusBadge(st) {
    var n = Number(st);
    if (n === 10) return '<span class="dot-status is-ok"><i></i>已上架 (10)</span>';
    if (n === 1) return '<span class="dot-status is-pink"><i></i>待上架 (1)</span>';
    if (n === 0) return '<span class="dot-status is-warn"><i></i>创建中 (0)</span>';
    if (n === -1) return '<span class="dot-status"><i></i>已下架 (-1)</span>';
    return '<span class="dot-status"><i></i>状态 ' + esc(st) + '</span>';
  }

  function adTagBadge(tag) {
    var t = String(tag || '').toUpperCase();
    if (t === 'A') return '<span class="tag tag-ok">A 级主推</span>';
    if (t === 'B') return '<span class="tag tag-blue">B 级测款</span>';
    if (t === 'N') return '<span class="tag tag-gray">N 级新品</span>';
    return '<span class="tag tag-gray">' + esc(tag || '未分级') + '</span>';
  }

  function addrTypeLabel(t) {
    var n = Number(t);
    if (n === 3) return '宅配';
    if (n === 1) return '超商取货';
    if (n === 2) return '门市自提';
    return t != null ? ('方式 #' + t) : '—';
  }

  function payTypeLabel(t) {
    var n = Number(t);
    if (n === 1) return '货到付款';
    if (n === 2) return '在线支付';
    return t != null ? ('支付 #' + t) : '—';
  }

  /* ---------- 顶栏渲染 ---------- */
  function renderTopLeft() {
    var dsList = state.datasets;
    return '<div class="adm-top-l">' +
      '<h1>原始数据</h1>' +
      '<span class="adm-top-sep"></span>' +
      '<div class="seg-group raw-top-tabs">' +
        dsList.map(function (ds) {
          if (ds.categoryKey === 'products') {
            var prodCnt = (ctx && ctx.getProductCount) ? ctx.getProductCount() : ds.storedCount;
            return '<button type="button" class="seg-btn" data-act="nav-products" title="切换到商品管理（蜗牛购 API 拉取与已导入商品库）">' +
              '商品管理' +
              ' <span class="cnt tnum">' + fmtInt(prodCnt) + '</span>' +
            '</button>';
          }
          var on = ds.categoryKey === state.activeCat;
          return '<button type="button" class="seg-btn' + (on ? ' on' : '') + '" data-act="nav-raw-cat" data-rawcat="' + esc(ds.categoryKey) + '">' +
            esc(ds.shortName || ds.categoryName) +
            ' <span class="cnt tnum">' + fmtInt(ds.storedCount) + '</span>' +
          '</button>';
        }).join('') +
      '</div>' +
    '</div>';
  }

  function renderTopRight() {
    var canWrite = !(ctx && ctx.isViewer && ctx.isViewer());
    return '<div class="adm-top-r">' +
      '<button type="button" class="btn btn-ghost btn-sm" data-act="raw-refresh" title="刷新当前分类数据">' + ico('refresh', 'sm') + ' 刷新</button>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-act="raw-export-csv" title="导出当前筛选结果为 CSV">' + ico('download', 'sm') + ' 导出 CSV</button>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-act="raw-export-json" title="导出当前筛选结果为 JSON">' + ico('fileText', 'sm') + ' JSON</button>' +
      (canWrite
        ? '<button type="button" class="btn btn-primary btn-sm" data-act="raw-open-import" title="上传或更新原始数据 JSON">' + ico('upload', 'sm') + ' 导入数据</button>'
        : '') +
    '</div>';
  }

  /* ---------- 数据源元信息条 ---------- */
  function renderSourceMetaBar(ds, summary) {
    if (!ds) return '';
    var isApi = ds.sourceType === 'api' && ds.apiEndpoint;
    var pageHref = safeUrl(ds.pageUrl);
    var qpKeys = ds.queryParams && typeof ds.queryParams === 'object' ? Object.keys(ds.queryParams) : [];
    return '<div class="raw-meta-bar">' +
      '<div class="raw-meta-main">' +
        '<span class="tag ' + (isApi ? 'tag-blue' : 'tag-purple') + '">' + (isApi ? 'API 采集样本' : '本地表格导入') + '</span>' +
        '<span class="raw-meta-desc">' + esc(ds.description || '') + '</span>' +
      '</div>' +
      '<div class="raw-meta-details">' +
        '<span class="raw-meta-kv"><span>来源页面</span>' +
          (pageHref
            ? '<a href="' + esc(pageHref) + '" target="_blank" rel="noopener noreferrer" class="raw-meta-link">' + esc(ds.pageUrl) + ' ↗</a>'
            : '<b>' + esc(ds.pageUrl || '—') + '</b>') +
        '</span>' +
        (ds.apiEndpoint
          ? '<span class="raw-meta-kv"><span>接口地址</span>' +
              '<button type="button" class="raw-code-copy" data-act="copy-text" data-copy="' + esc(ds.apiEndpoint) + '" title="点击复制接口地址">' + esc(ds.apiEndpoint) + '</button>' +
            '</span>'
          : '') +
        '<span class="raw-meta-kv tnum"><span>远端总量</span><b>' + fmtInt(ds.totalElements) + '</b></span>' +
        '<span class="raw-meta-kv tnum"><span>本地样本</span><b>' + fmtInt(ds.storedCount) + '</b>' +
          (summary && summary.filteredCount != null && summary.filteredCount !== ds.storedCount
            ? ' <span class="pg-m">（当前命中 ' + fmtInt(summary.filteredCount) + '）</span>'
            : '') +
        '</span>' +
        (qpKeys.length
          ? '<button type="button" class="btn btn-subtle btn-xs" data-act="raw-toggle-params">' +
              (state.showParams ? '收起请求参数' : '请求参数 (' + qpKeys.length + ')') +
            '</button>'
          : '') +
      '</div>' +
      (state.showParams && qpKeys.length
        ? '<div class="raw-params-box">' +
            qpKeys.map(function (k) {
              return '<span class="raw-param-chip"><i>' + esc(k) + '</i>=<b>' + esc(ds.queryParams[k]) + '</b></span>';
            }).join('') +
          '</div>'
        : '') +
    '</div>';
  }

  /* ---------- 筛选控件辅助 ---------- */
  function renderSelect(attrKey, curVal, allLabel, list, labelFn) {
    return '<select class="sel" data-raw-filter="' + esc(attrKey) + '">' +
      '<option value="all"' + (curVal === 'all' ? ' selected' : '') + '>' + esc(allLabel) + '</option>' +
      (list || []).map(function (item) {
        var val = String(item.value);
        var txt = labelFn ? labelFn(val, item.count) : (val + ' (' + item.count + ')');
        return '<option value="' + esc(val) + '"' + (String(curVal) === val ? ' selected' : '') + '>' + esc(txt) + '</option>';
      }).join('') +
    '</select>';
  }

  function renderSortSelect(curVal, options) {
    return '<select class="sel" data-raw-filter="sort" title="排序方式">' +
      options.map(function (o) {
        return '<option value="' + esc(o.v) + '"' + (curVal === o.v ? ' selected' : '') + '>' + esc(o.l) + '</option>';
      }).join('') +
    '</select>';
  }

  function renderPageSizeSelect(curSize) {
    var sizes = [10, 20, 50, 100];
    return '<select class="sel" data-raw-filter="pageSize" title="每页显示条数">' +
      sizes.map(function (n) {
        return '<option value="' + n + '"' + (Number(curSize) === n ? ' selected' : '') + '>' + n + ' 条/页</option>';
      }).join('') +
    '</select>';
  }

  function renderPager(pg) {
    if (!pg || pg.total <= 0) return '';
    var curPage = Math.max(1, Number(pg.page) || 1);
    var tp = Math.max(1, Number(pg.totalPages) || 1);
    var tot = Math.max(0, Number(pg.total) || 0);
    var sz = Math.max(1, Number(pg.pageSize) || 20);
    var itemCount = (pg.items || []).length;
    var startRow = tot > 0 && itemCount > 0 ? ((curPage - 1) * sz + 1) : 0;
    var endRow = startRow ? (startRow + itemCount - 1) : 0;
    return '<div class="wn-pager">' +
      '<span class="tnum">当前显示 ' + (startRow ? (startRow + ' - ' + endRow) : '0') + ' 条，共 ' + fmtInt(tot) + ' 条 · 第 ' + curPage + ' / ' + tp + ' 页</span>' +
      '<div class="wn-pager-btns">' +
        '<button type="button" class="btn btn-ghost btn-xs" data-act="raw-page" data-v="1"' + (curPage <= 1 || pg.loading ? ' disabled' : '') + '>首页</button>' +
        '<button type="button" class="btn btn-ghost btn-xs" data-act="raw-page" data-v="' + Math.max(1, curPage - 1) + '"' + (curPage <= 1 || pg.loading ? ' disabled' : '') + '>上一页</button>' +
        '<button type="button" class="btn btn-ghost btn-xs" data-act="raw-page" data-v="' + Math.min(tp, curPage + 1) + '"' + (curPage >= tp || pg.loading ? ' disabled' : '') + '>下一页</button>' +
        '<button type="button" class="btn btn-ghost btn-xs" data-act="raw-page" data-v="' + tp + '"' + (curPage >= tp || pg.loading ? ' disabled' : '') + '>末页</button>' +
      '</div>' +
    '</div>';
  }

  /* ==========================================================
     6 个分类的专属 KPI + 筛选栏 + 数据表渲染
     ========================================================== */

  /* 1. 原始订单 (orders) */
  function renderOrdersSection(pg) {
    var s = pg.summary || {};
    var f = ensureFilter('orders');
    var facets = pg.facets || {};
    var items = pg.items || [];

    var kpis = '<div class="kpi-strip">' +
      '<div class="kpi-cell"><div class="k-lbl">样本订单数</div><div class="k-val tnum">' + fmtInt(s.filteredCount) + '</div><div class="k-sub tnum">远端共 ' + fmtInt(pg.dataset && pg.dataset.totalElements) + ' 笔</div></div>' +
      '<div class="kpi-cell"><div class="k-lbl">订单总额 (TWD)</div><div class="k-val tnum">NT$' + money(s.totalGmv) + '</div><div class="k-sub tnum">均单 NT$' + money(s.avgOrderPrice) + ' · 运费 NT$' + money(s.totalFreight) + '</div></div>' +
      '<div class="kpi-cell"><div class="k-lbl">审核通过 / 异常</div><div class="k-val tnum">' + fmtInt(s.passedCount) + ' <span style="color:var(--ink-3);font-weight:400">/</span> <span style="color:' + (s.abnormalCount ? 'var(--danger)' : 'var(--ok)') + '">' + fmtInt(s.abnormalCount) + '</span></div><div class="k-sub">状态 25 已通过 · 状态 5 异常待审</div></div>' +
      '<div class="kpi-cell"><div class="k-lbl">商品总件数 / 老客单</div><div class="k-val tnum">' + fmtInt(s.totalQty) + ' 件</div><div class="k-sub tnum">老客标记 ' + fmtInt(s.regularCount) + ' 笔</div></div>' +
    '</div>';

    var filters = '<div class="raw-filter-bar">' +
      ctx.renderSearchBox('raw_kw', f.kw || '', '搜索订单号 / 商品 / 推广员 / 异常原因…', 260) +
      renderSelect('status', f.status, '全部状态', facets.statuses, function (v, c) {
        return (v === '5' ? '异常待审 (5)' : (v === '25' ? '已通过 (25)' : '状态 ' + v)) + ' (' + c + ')';
      }) +
      renderSelect('scope', f.scope, '全部商城', facets.scopes) +
      renderSelect('source', f.source, '全部来源', facets.sources) +
      renderSelect('userLevel', f.userLevel, '全部等级', facets.levels, function (v, c) { return v + ' 级 (' + c + ')'; }) +
      renderSortSelect(f.sort, [
        { v: 'default', l: '默认顺序' },
        { v: 'time_desc', l: '下单时间 ↓' },
        { v: 'time_asc', l: '下单时间 ↑' },
        { v: 'amount_desc', l: '订单金额 ↓' },
        { v: 'amount_asc', l: '订单金额 ↑' },
        { v: 'qty_desc', l: '件数最多' }
      ]) +
      renderPageSizeSelect(f.pageSize) +
      (hasActiveFilters('orders') ? '<button type="button" class="btn btn-subtle btn-xs" data-act="raw-clear-filters">重置筛选</button>' : '') +
    '</div>';

    var rowsHtml = items.map(function (it) {
      var r = it.raw || {};
      var c = it._computed || {};
      var skus = Array.isArray(c.skus) ? c.skus : [];
      var firstSku = skus[0] || {};
      var firstImg = safeUrl(firstSku.product_image_url);
      return '<tr class="ord-row-click" data-act="raw-view-detail" data-rowid="' + it._rowId + '">' +
        '<td>' +
          '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
            '<b class="tnum">' + esc(r.order_code || '—') + '</b>' +
            '<button type="button" class="btn btn-subtle btn-xs raw-inline-copy" data-act="copy-text" data-copy="' + esc(r.order_code || '') + '" title="复制订单号">' + ico('copy', 'sm') + '</button>' +
          '</div>' +
          '<div class="pg-m tnum" style="display:flex;align-items:center;gap:4px;flex-wrap:wrap"><span>#' + esc(r.order_id) + ' · ' + esc(r.scope_name || '—') + '</span>' +
            (r.sources ? '<span class="tag tag-blue" style="padding:0 5px">' + esc(r.sources) + '</span>' : '') +
          '</div>' +
        '</td>' +
        '<td>' + orderStatusBadge(r.status, r.no_pass_reson) + '</td>' +
        '<td>' +
          '<div class="raw-prod-cell">' +
            (firstImg ? '<img class="raw-thumb" src="' + esc(firstImg) + '" alt="" loading="lazy">' : '<div class="raw-thumb raw-thumb-empty">无图</div>') +
            '<div class="raw-prod-txt">' +
              '<div class="raw-prod-title" title="' + esc(firstSku.product_title || '') + '">' + esc(firstSku.product_title || '未解析商品') + '</div>' +
              '<div class="pg-m">' + esc(firstSku.product_sku_name || '') +
                (firstSku.combo_cn_name ? ' <span class="tag tag-purple" style="padding:0 5px">套餐</span>' : '') +
              '</div>' +
              '<div class="pg-m tnum">共 ' + c.skuCount + ' 行 / ' + c.itemQty + ' 件</div>' +
            '</div>' +
          '</div>' +
        '</td>' +
        '<td class="tnum">' +
          '<b>' + esc(r.currency || 'TWD') + ' ' + money(r.total_price) + '</b>' +
          '<div class="pg-m" style="display:flex;align-items:center;gap:4px;flex-wrap:wrap"><span>运费 ' + (Number(r.freight) > 0 ? money(r.freight) : '免邮') + '</span>' +
            (c.reductionCount ? '<span class="tag tag-pink" style="padding:0 5px">立减</span>' : '') +
          '</div>' +
        '</td>' +
        '<td>' +
          '<div><b>' + esc(r.consignee || '—') + '</b> ' +
            (r.userLevel ? '<span class="tag ' + (r.userLevel === 'S' ? 'tag-purple' : 'tag-gray') + '">' + esc(r.userLevel) + '</span>' : '') +
            (Number(r.regularUserMark) === 1 ? ' <span class="tag tag-ok">老客</span>' : '') +
          '</div>' +
          '<div class="pg-m">' + esc(addrTypeLabel(r.addressType)) + ' · ' + esc(payTypeLabel(r.payment_type)) + (c.ipRegion ? ' · ' + esc(c.ipRegion) : '') + '</div>' +
        '</td>' +
        '<td>' +
          '<div>' + esc(r.affiliate || '—') + '</div>' +
          '<div class="pg-m">' + esc(r.storehouse_name || '—') + '</div>' +
        '</td>' +
        '<td class="pg-m tnum" style="white-space:nowrap">' + esc(c.createdAt || r.created_at || '—') + '</td>' +
        '<td><button type="button" class="btn btn-subtle btn-xs" data-act="raw-view-detail" data-rowid="' + it._rowId + '">详情</button></td>' +
      '</tr>';
    }).join('');

    var table = renderTableCard(pg, '原始订单明细', filters,
      '<thead><tr><th>订单号 / 商城</th><th>审核状态</th><th>SKU 拆单商品</th><th>金额 / 运费</th><th>客户 / 配送</th><th>推广员 / 仓库</th><th>下单时间</th><th>操作</th></tr></thead>',
      rowsHtml, 8
    );
    return kpis + table;
  }

  /* 2. 商品 (products) */
  function renderProductsSection(pg) {
    var s = pg.summary || {};
    var f = ensureFilter('products');
    var facets = pg.facets || {};
    var items = pg.items || [];

    var kpis = '<div class="kpi-strip">' +
      '<div class="kpi-cell"><div class="k-lbl">样本商品数</div><div class="k-val tnum">' + fmtInt(s.filteredCount) + '</div><div class="k-sub tnum">远端共 ' + fmtInt(pg.dataset && pg.dataset.totalElements) + ' 款</div></div>' +
      '<div class="kpi-cell"><div class="k-lbl">上架状态分布</div><div class="k-val tnum">' + fmtInt(s.onShelf) + ' 上架</div><div class="k-sub tnum">待上架 ' + fmtInt(s.pending) + ' · 创建中 ' + fmtInt(s.creating) + ' · 下架 ' + fmtInt(s.offShelf) + '</div></div>' +
      '<div class="kpi-cell"><div class="k-lbl">已定价均价</div><div class="k-val tnum">' + (s.avgMinPrice ? 'NT$' + money(s.avgMinPrice) : '—') + '</div><div class="k-sub">按样本最低售价均值</div></div>' +
      '<div class="kpi-cell"><div class="k-lbl">已关联供应商</div><div class="k-val tnum">' + fmtInt(s.withSupplier) + ' 款</div><div class="k-sub">含 1688 原始货源链接</div></div>' +
    '</div>';

    var filters = '<div class="raw-filter-bar">' +
      ctx.renderSearchBox('raw_kw', f.kw || '', '搜索商品ID / 标题 / 供应商 / 创建人 / 组织…', 270) +
      renderSelect('status', f.status, '全部状态', facets.statuses, function (v, c) {
        var map = { '10': '已上架 (10)', '1': '待上架 (1)', '0': '创建中 (0)', '-1': '已下架 (-1)' };
        return (map[v] || ('状态 ' + v)) + ' (' + c + ')';
      }) +
      renderSelect('scope', f.scope, '全部投放商城', facets.scopes) +
      renderSelect('group', f.group, '全部品购分组', facets.groups) +
      renderSortSelect(f.sort, [
        { v: 'default', l: '默认顺序' },
        { v: 'id_desc', l: '商品 ID ↓' },
        { v: 'id_asc', l: '商品 ID ↑' },
        { v: 'price_desc', l: '最低价 ↓' },
        { v: 'price_asc', l: '最低价 ↑' }
      ]) +
      renderPageSizeSelect(f.pageSize) +
      (hasActiveFilters('products') ? '<button type="button" class="btn btn-subtle btn-xs" data-act="raw-clear-filters">重置筛选</button>' : '') +
    '</div>';

    var rowsHtml = items.map(function (it) {
      var r = it.raw || {};
      var c = it._computed || {};
      var img = safeUrl(c.imageUrl || r.productImageUrl);
      var srcHref = safeUrl(c.sourceUrl);
      var hasPrice = Number(r.minPrice) > 0 || Number(r.maxPrice) > 0;
      return '<tr class="ord-row-click" data-act="raw-view-detail" data-rowid="' + it._rowId + '">' +
        '<td>' +
          '<div class="raw-prod-cell">' +
            (img ? '<img class="raw-thumb" src="' + esc(img) + '" alt="" loading="lazy">' : '<div class="raw-thumb raw-thumb-empty">无图</div>') +
            '<div class="raw-prod-txt">' +
              '<div class="raw-prod-title" title="' + esc(r.title || '') + '">' +
                esc(r.title || '—') +
                (r.isNew ? ' <span class="tag tag-pink">新品</span>' : '') +
              '</div>' +
              '<div class="pg-m tnum">#' + esc(r.id) + (c.sourceProductId ? ' · ' + esc(c.sourceProductId) : '') + (r.description ? ' · ' + esc(String(r.description).slice(0, 32)) : '') + '</div>' +
            '</div>' +
          '</div>' +
        '</td>' +
        '<td>' + productStatusBadge(r.status) + '</td>' +
        '<td class="tnum">' +
          (hasPrice
            ? '<b>NT$' + money(r.minPrice) + '</b>' + (Number(r.maxPrice) > Number(r.minPrice) ? '<div class="pg-m">~ NT$' + money(r.maxPrice) + '</div>' : '')
            : '<span class="pg-m">未定价</span>') +
        '</td>' +
        '<td>' +
          '<div class="raw-tag-wrap">' +
            (c.scopes && c.scopes.length
              ? c.scopes.map(function (sc) { return '<span class="tag tag-gray">' + esc(sc) + '</span>'; }).join('')
              : '<span class="pg-m">—</span>') +
          '</div>' +
        '</td>' +
        '<td>' +
          '<div class="raw-ellipsis" style="max-width:190px" title="' + esc(r.supplier || '') + '">' + esc(r.supplier || '—') + '</div>' +
          '<div class="pg-m">' +
            (r.supplierType ? '<span class="tag tag-snail">' + esc(r.supplierType) + '</span> ' : '') +
            (srcHref ? '<a href="' + esc(srcHref) + '" target="_blank" rel="noopener noreferrer" class="raw-meta-link" data-raw-stop="1">货源链接 ↗</a>' : '') +
          '</div>' +
        '</td>' +
        '<td>' +
          '<div>' + esc(r.spGroupName || '—') + (c.organize ? ' <span class="tag tag-gray">' + esc(c.organize) + '</span>' : '') + '</div>' +
          '<div class="pg-m">创建：' + esc(r.createdBy || '—') + (r.spGroupUser ? ' · ' + esc(r.spGroupUser) : '') + '</div>' +
        '</td>' +
        '<td class="pg-m tnum" style="white-space:nowrap">' + esc(c.createdAt || r.createdAt || '—') + '</td>' +
        '<td><button type="button" class="btn btn-subtle btn-xs" data-act="raw-view-detail" data-rowid="' + it._rowId + '">详情</button></td>' +
      '</tr>';
    }).join('');

    var table = renderTableCard(pg, '商品原始列表', filters,
      '<thead><tr><th>商品信息</th><th>状态</th><th>售价区间</th><th>投放商城</th><th>供应商 / 货源</th><th>分组 / 负责人</th><th>创建时间</th><th>操作</th></tr></thead>',
      rowsHtml, 8
    );
    return kpis + table;
  }

  /* 3. 产品监测 (monitor) */
  function renderMonitorSection(pg) {
    var s = pg.summary || {};
    var f = ensureFilter('monitor');
    var facets = pg.facets || {};
    var items = pg.items || [];
    var amtMomDelta = s.totalAmountMom > 0 ? ((s.totalAmount - s.totalAmountMom) * 100) / s.totalAmountMom : null;

    var kpis = '<div class="kpi-strip">' +
      '<div class="kpi-cell"><div class="k-lbl">监测商品数</div><div class="k-val tnum">' + fmtInt(s.filteredCount) + '</div><div class="k-sub tnum">远端监测池 ' + fmtInt(pg.dataset && pg.dataset.totalElements) + ' 款</div></div>' +
      '<div class="kpi-cell"><div class="k-lbl">汇总浏览 / 曝光</div><div class="k-val tnum">' + fmtInt(s.totalView) + '</div><div class="k-sub tnum">曝光 ' + fmtInt(s.totalShow) + ' · 汇总各商城终端</div></div>' +
      '<div class="kpi-cell"><div class="k-lbl">汇总加购 / 下单</div><div class="k-val tnum">' + fmtInt(s.totalCart) + ' <span style="color:var(--ink-3);font-weight:400">/</span> ' + fmtInt(s.totalSubmit) + '</div><div class="k-sub tnum">加购率 ' + fmtDec(s.avgCartRate, 2) + '% · 转化率 ' + fmtDec(s.avgCvr, 2) + '%</div></div>' +
      '<div class="kpi-cell"><div class="k-lbl">监测成交额 (TWD)</div><div class="k-val tnum">NT$' + money(s.totalAmount) + ' ' + fmtDeltaPill(amtMomDelta) + '</div><div class="k-sub tnum">环比前日 NT$' + money(s.totalAmountMom) + '</div></div>' +
    '</div>';

    var filters = '<div class="raw-filter-bar">' +
      ctx.renderSearchBox('raw_kw', f.kw || '', '搜索商品ID / 标题 / 类目 / 选品人…', 250) +
      renderSelect('cat1', f.cat1, '全部一级类目', facets.cat1s) +
      renderSelect('scope', f.scope, '全部覆盖商城', facets.scopes) +
      renderSortSelect(f.sort, [
        { v: 'default', l: '默认顺序' },
        { v: 'view_desc', l: '浏览量 ↓' },
        { v: 'amount_desc', l: '成交额 ↓' },
        { v: 'submit_desc', l: '下单数 ↓' },
        { v: 'cart_desc', l: '加购数 ↓' },
        { v: 'cvr_desc', l: '转化率 ↓' }
      ]) +
      renderPageSizeSelect(f.pageSize) +
      (hasActiveFilters('monitor') ? '<button type="button" class="btn btn-subtle btn-xs" data-act="raw-clear-filters">重置筛选</button>' : '') +
    '</div>';

    var rowsHtml = items.map(function (it) {
      var r = it.raw || {};
      var c = it._computed || {};
      var img = safeUrl(c.imageUrl || r.product_image);
      return '<tr class="ord-row-click" data-act="raw-view-detail" data-rowid="' + it._rowId + '">' +
        '<td>' +
          '<div class="raw-prod-cell">' +
            (img ? '<img class="raw-thumb" src="' + esc(img) + '" alt="" loading="lazy">' : '<div class="raw-thumb raw-thumb-empty">无图</div>') +
            '<div class="raw-prod-txt">' +
              '<div class="raw-prod-title" title="' + esc(r.product_title || '') + '">' + esc(r.product_title || '—') + '</div>' +
              '<div class="pg-m tnum">#' + esc(r.product_id) + ' · ' + esc((c.catPath || []).join(' / ') || '未分类') + ' · ' + esc(r.created_by || '—') + '</div>' +
            '</div>' +
          '</div>' +
        '</td>' +
        '<td class="tnum"><b>NT$' + money(r.min_price) + '</b><div class="pg-m">~ NT$' + money(r.max_price) + '</div></td>' +
        '<td>' +
          '<div class="raw-tag-wrap">' +
            (c.scopeNames || []).map(function (sc) { return '<span class="tag tag-gray">' + esc(sc) + '</span>'; }).join('') +
          '</div>' +
          '<div class="pg-m tnum">' + c.statCount + ' 个终端明细</div>' +
        '</td>' +
        '<td class="tnum">' +
          '<div><b>' + fmtInt(c.totalView) + '</b> ' + fmtDeltaPill(c.viewDeltaPct) + '</div>' +
          '<div class="pg-m">曝光 ' + fmtInt(c.totalShow) + ' · 环比 ' + fmtInt(c.totalViewMom) + '</div>' +
        '</td>' +
        '<td class="tnum">' +
          '<div><b>' + fmtInt(c.totalCart) + '</b> <span class="pg-m">(' + fmtDec(c.cartRate, 1) + '%)</span></div>' +
          '<div class="pg-m">收藏 ' + fmtInt(c.totalWishlist) + '</div>' +
        '</td>' +
        '<td class="tnum">' +
          '<div><b>' + fmtInt(c.totalSubmit) + '</b> <span class="pg-m">(' + fmtDec(c.cvr, 2) + '%)</span></div>' +
          '<div class="pg-m">单品单 ' + fmtInt(c.totalSubmitSingle) + ' · 环比 ' + fmtInt(c.totalSubmitMom) + '</div>' +
        '</td>' +
        '<td class="tnum">' +
          '<div><b>NT$' + money(c.totalAmount) + '</b></div>' +
          '<div class="pg-m">环比 NT$' + money(c.totalAmountMom) + ' ' + fmtDeltaPill(c.amountDeltaPct) + '</div>' +
        '</td>' +
        '<td><button type="button" class="btn btn-subtle btn-xs" data-act="raw-view-detail" data-rowid="' + it._rowId + '">漏斗</button></td>' +
      '</tr>';
    }).join('');

    var table = renderTableCard(pg, '产品监测汇总（点击行查看分商城/分终端环比漏斗）', filters,
      '<thead><tr><th>商品 / 类目</th><th>售价区间</th><th>覆盖商城</th><th>浏览 / 曝光</th><th>加购 / 收藏</th><th>下单 / 转化率</th><th>监测成交额</th><th>操作</th></tr></thead>',
      rowsHtml, 8
    );
    return kpis + table;
  }

  /* 4. 广告成效-商品成效 (ad_insights) */
  function renderAdInsightsSection(pg) {
    var s = pg.summary || {};
    var f = ensureFilter('ad_insights');
    var facets = pg.facets || {};
    var items = pg.items || [];

    var kpis = '<div class="kpi-strip">' +
      '<div class="kpi-cell"><div class="k-lbl">广告总消耗 (USD)</div><div class="k-val tnum">$' + fmtDec(s.totalSpend, 2) + '</div><div class="k-sub tnum">样本 ' + fmtInt(s.filteredCount) + ' 款 · 远端 ' + fmtInt(pg.dataset && pg.dataset.totalElements) + ' 款</div></div>' +
      '<div class="kpi-cell"><div class="k-lbl">总曝光 / 总点击</div><div class="k-val tnum">' + fmtInt(s.totalClicks) + ' 点击</div><div class="k-sub tnum">曝光 ' + fmtInt(s.totalImpressions) + ' · CTR ' + fmtDec(s.avgCtr, 2) + '% · CPC $' + fmtDec(s.avgCpc, 2) + '</div></div>' +
      '<div class="kpi-cell"><div class="k-lbl">FB 归因成交 / 综合 ROAS</div><div class="k-val tnum">' + fmtDec(s.blendedRoas, 2) + 'x</div><div class="k-sub tnum">' + fmtInt(s.totalPurchaseCount) + ' 单 · $' + fmtDec(s.totalPurchaseValue, 2) + '</div></div>' +
      '<div class="kpi-cell"><div class="k-lbl">监测成交 / 综合 ROI</div><div class="k-val tnum" style="color:var(--ok)">' + fmtDec(s.blendedMonitorRoi, 2) + 'x</div><div class="k-sub tnum">' + fmtInt(s.totalMonitorOrders) + ' 单 · NT$' + money(s.totalMonitorValueTwd) + ' ($' + fmtDec(s.totalMonitorValueUsd, 2) + ')</div></div>' +
    '</div>';

    var filters = '<div class="raw-filter-bar">' +
      ctx.renderSearchBox('raw_kw', f.kw || '', '搜索商品ID / 标题 / 类目 / 选品人…', 250) +
      renderSelect('adTag', f.adTag, '全部广告评级', facets.adTags, function (v, c) { return v + ' 级 (' + c + ')'; }) +
      renderSelect('cat1', f.cat1, '全部一级类目', facets.cat1s) +
      renderSortSelect(f.sort, [
        { v: 'default', l: '默认顺序' },
        { v: 'spend_desc', l: '广告消耗 ↓' },
        { v: 'roas_desc', l: 'FB ROAS ↓' },
        { v: 'roi_desc', l: '监测 ROI ↓' },
        { v: 'orders_desc', l: '监测单量 ↓' },
        { v: 'ctr_desc', l: 'CTR 点击率 ↓' },
        { v: 'clicks_desc', l: '点击量 ↓' }
      ]) +
      renderPageSizeSelect(f.pageSize) +
      (hasActiveFilters('ad_insights') ? '<button type="button" class="btn btn-subtle btn-xs" data-act="raw-clear-filters">重置筛选</button>' : '') +
    '</div>';

    var rowsHtml = items.map(function (it) {
      var r = it.raw || {};
      var c = it._computed || {};
      var img = safeUrl(c.imageUrl || r.productImageUrl);
      var roas = Number(r.roas) || 0;
      var roi = Number(r.monitorRoi) || 0;
      var roasCls = roas >= 2 ? 'tag-ok' : (roas >= 1 ? 'tag-warn' : 'tag-danger');
      var roiCls = roi >= 2 ? 'tag-ok' : (roi >= 1 ? 'tag-warn' : 'tag-danger');
      return '<tr class="ord-row-click" data-act="raw-view-detail" data-rowid="' + it._rowId + '">' +
        '<td>' +
          '<div class="raw-prod-cell">' +
            (img ? '<img class="raw-thumb" src="' + esc(img) + '" alt="" loading="lazy">' : '<div class="raw-thumb raw-thumb-empty">无图</div>') +
            '<div class="raw-prod-txt">' +
              '<div class="raw-prod-title" title="' + esc(r.productTitle || '') + '">' + esc(r.productTitle || '—') + '</div>' +
              '<div class="pg-m tnum">#' + esc(r.productId) + ' · ' + esc((c.catPath || []).join(' / ') || '未分类') + ' · ' + esc(r.createdBy || '—') + '</div>' +
            '</div>' +
          '</div>' +
        '</td>' +
        '<td>' + adTagBadge(r.adTag) + '<div class="pg-m tnum" style="margin-top:3px">' + fmtInt(r.accountCount) + ' 账户</div></td>' +
        '<td class="tnum"><b>$' + fmtDec(r.totalSpend, 2) + '</b><div class="pg-m">CPM $' + fmtDec(r.avgCpm, 2) + '</div></td>' +
        '<td class="tnum">' +
          '<div><b>' + fmtInt(r.totalClicks) + '</b> <span class="pg-m">(' + fmtDec(r.avgCtr, 2) + '%)</span></div>' +
          '<div class="pg-m">曝光 ' + fmtInt(r.totalImpressions) + ' · CPC $' + fmtDec(r.avgCpc, 2) + '</div>' +
        '</td>' +
        '<td class="tnum">' +
          '<div><span class="tag ' + roasCls + '">ROAS ' + fmtDec(roas, 2) + '</span></div>' +
          '<div class="pg-m" style="margin-top:3px">' + fmtInt(r.totalPurchaseCount) + ' 单 · $' + fmtDec(r.totalPurchaseValue, 2) + '</div>' +
        '</td>' +
        '<td class="tnum">' +
          '<div><span class="tag ' + roiCls + '">ROI ' + fmtDec(roi, 2) + '</span></div>' +
          '<div class="pg-m" style="margin-top:3px">' + fmtInt(r.monitorOrderCount) + ' 单 · NT$' + money(r.monitorOrderValue) + '</div>' +
        '</td>' +
        '<td class="tnum">' +
          '<div>结算 ' + fmtDec(r.monitorClickSettleRate, 2) + '%</div>' +
          '<div class="pg-m">连带 ' + fmtDec(r.monitorAttachRate, 2) + '</div>' +
        '</td>' +
        '<td><button type="button" class="btn btn-subtle btn-xs" data-act="raw-view-detail" data-rowid="' + it._rowId + '">详情</button></td>' +
      '</tr>';
    }).join('');

    var table = renderTableCard(pg, 'Facebook 广告商品日成效与站内监测归因', filters,
      '<thead><tr><th>商品 / 类目</th><th>评级 / 账户</th><th>消耗 / CPM</th><th>点击 / 曝光 / CTR</th><th>FB 归因 / ROAS</th><th>站内监测 / ROI</th><th>结算 / 连带</th><th>操作</th></tr></thead>',
      rowsHtml, 8
    );
    return kpis + table;
  }

  /* 5. 购物车加购 (cart) */
  function renderCartSection(pg) {
    var s = pg.summary || {};
    var f = ensureFilter('cart');
    var facets = pg.facets || {};
    var items = pg.items || [];

    var kpis = '<div class="kpi-strip">' +
      '<div class="kpi-cell"><div class="k-lbl">加购记录数</div><div class="k-val tnum">' + fmtInt(s.filteredCount) + '</div><div class="k-sub tnum">远端共 ' + fmtInt(pg.dataset && pg.dataset.totalElements) + ' 条</div></div>' +
      '<div class="kpi-cell"><div class="k-lbl">加购预估金额</div><div class="k-val tnum">NT$' + money(s.totalLineAmt) + '</div><div class="k-sub tnum">累计 ' + fmtInt(s.totalQty) + ' 件</div></div>' +
      '<div class="kpi-cell"><div class="k-lbl">已转下单 / 转化率</div><div class="k-val tnum">' + fmtInt(s.convertedCount) + ' 单</div><div class="k-sub tnum">样本转下单率 ' + fmtDec(s.convertRate, 1) + '%</div></div>' +
      '<div class="kpi-cell"><div class="k-lbl">套餐加购 / 老客</div><div class="k-val tnum">' + fmtInt(s.comboCount) + ' 套餐</div><div class="k-sub tnum">老客标记 ' + fmtInt(s.regularCount) + ' 条</div></div>' +
    '</div>';

    var filters = '<div class="raw-filter-bar">' +
      ctx.renderSearchBox('raw_kw', f.kw || '', '搜索商品 / SKU / 套餐 / 手机 / 推广员 / 订单号…', 270) +
      renderSelect('status', f.status, '全部转化状态', facets.statuses, function (v, c) {
        return (v === '1' ? '已转下单 (1)' : '加购未下单 (0)') + ' (' + c + ')';
      }) +
      renderSelect('scope', f.scope, '全部商城', facets.scopes) +
      renderSelect('itemType', f.itemType, '全部类型', facets.itemTypes, function (v, c) {
        return (v === 'combo' ? '套餐组合' : '单品 SKU') + ' (' + c + ')';
      }) +
      renderSelect('source', f.source, '全部渠道', facets.sources) +
      renderSortSelect(f.sort, [
        { v: 'default', l: '默认顺序' },
        { v: 'time_desc', l: '加购时间 ↓' },
        { v: 'price_desc', l: '加购金额 ↓' },
        { v: 'qty_desc', l: '数量 ↓' }
      ]) +
      renderPageSizeSelect(f.pageSize) +
      (hasActiveFilters('cart') ? '<button type="button" class="btn btn-subtle btn-xs" data-act="raw-clear-filters">重置筛选</button>' : '') +
    '</div>';

    var rowsHtml = items.map(function (it) {
      var r = it.raw || {};
      var c = it._computed || {};
      var img = safeUrl(c.imageUrl || r.productImageUrl);
      var converted = Number(r.status) === 1 || Boolean(r.orderCode);
      var addr = r.userAddress || {};
      return '<tr class="ord-row-click" data-act="raw-view-detail" data-rowid="' + it._rowId + '">' +
        '<td>' +
          '<div class="raw-prod-cell">' +
            (img ? '<img class="raw-thumb" src="' + esc(img) + '" alt="" loading="lazy">' : '<div class="raw-thumb raw-thumb-empty">无图</div>') +
            '<div class="raw-prod-txt">' +
              '<div class="raw-prod-title" title="' + esc(r.productTitle || '') + '">' + esc(r.productTitle || '—') + '</div>' +
              '<div class="pg-m">' +
                (c.isCombo
                  ? '<span class="tag tag-purple">套餐</span> ' + esc(c.comboName || ('#' + r.comboId))
                  : esc(r.productSkuName || '默认规格')) +
              '</div>' +
              '<div class="pg-m tnum">加购 #' + esc(r.id) + ' · 商品 #' + esc(r.productId) + '</div>' +
            '</div>' +
          '</div>' +
        '</td>' +
        '<td>' +
          '<div>' + esc(c.scopeName || '—') + ' <span class="tag tag-gray">' + esc(r.userTerminal || 'h5') + '</span></div>' +
          '<div class="pg-m">' + (r.sources ? '<span class="tag tag-blue">' + esc(r.sources) + '</span>' : '自然/未标记') + '</div>' +
        '</td>' +
        '<td class="tnum">' +
          '<b>NT$' + money(c.lineTotal) + '</b>' +
          '<div class="pg-m">NT$' + money(r.shoppingPrice) + ' × ' + fmtInt(r.quantity) + (r.isSelect ? ' · 已勾选' : ' · 未勾选') + '</div>' +
        '</td>' +
        '<td>' +
          (converted
            ? '<span class="dot-status is-ok"><i></i>已转下单</span>' +
              (r.orderCode ? '<div class="pg-m tnum">' + esc(r.orderCode) + '</div>' : '')
            : '<span class="dot-status"><i></i>未下单</span>') +
        '</td>' +
        '<td>' +
          '<div class="tnum"><b>' + esc(r.tel || '—') + '</b> ' +
            (r.userLevel ? '<span class="tag tag-gray">' + esc(r.userLevel) + '</span>' : '') +
            (Number(r.regularUserMark) === 1 ? ' <span class="tag tag-ok">老客</span>' : '') +
          '</div>' +
          '<div class="pg-m">' + esc(addr.consignee || '') + (addr.city ? ' · ' + esc(addr.city) : '') + '</div>' +
        '</td>' +
        '<td>' +
          '<div>' + esc(r.sourceAffiliate || '—') + '</div>' +
          (r.sourceAffiliateProductId ? '<div class="pg-m tnum">引流 #' + esc(r.sourceAffiliateProductId) + '</div>' : '') +
        '</td>' +
        '<td class="pg-m tnum" style="white-space:nowrap">' + esc(c.createdAt || r.createdAt || '—') + '</td>' +
        '<td><button type="button" class="btn btn-subtle btn-xs" data-act="raw-view-detail" data-rowid="' + it._rowId + '">详情</button></td>' +
      '</tr>';
    }).join('');

    var table = renderTableCard(pg, '购物车加购记录', filters,
      '<thead><tr><th>商品 / SKU 或套餐</th><th>商城 / 渠道</th><th>加购金额 × 数量</th><th>转化状态</th><th>用户信息</th><th>推广归因</th><th>加购时间</th><th>操作</th></tr></thead>',
      rowsHtml, 8
    );
    return kpis + table;
  }

  /* 6. 订单利润列表 (order_profit) */
  function renderOrderProfitSection(pg) {
    var s = pg.summary || {};
    var f = ensureFilter('order_profit');
    var facets = pg.facets || {};
    var items = pg.items || [];
    var sumProfit = Number(s.sumProfit) || 0;
    var profitColor = sumProfit > 0 ? 'var(--ok)' : (sumProfit < 0 ? 'var(--danger)' : 'var(--ink)');

    var kpis = '<div class="kpi-strip">' +
      '<div class="kpi-cell"><div class="k-lbl">核算订单 / 签收率</div><div class="k-val tnum">' + fmtInt(s.filteredCount) + ' <span style="font-size:13px;font-weight:600;color:var(--ok)">' + fmtDec(s.signRate, 1) + '%</span></div><div class="k-sub tnum">签收 ' + fmtInt(s.signedCount) + ' · 拒收 ' + fmtInt(s.rejectedCount) + (s.dateRange ? ' · ' + esc(s.dateRange) : '') + '</div></div>' +
      '<div class="kpi-cell"><div class="k-lbl">订单总额 / 预计签收</div><div class="k-val tnum">NT$' + money(s.sumOrderAmt) + '</div><div class="k-sub tnum">预计签收 NT$' + money(s.sumEstAmt) + (s.sumRefundAmt > 0 ? ' · 退款 NT$' + money(s.sumRefundAmt) : '') + '</div></div>' +
      '<div class="kpi-cell"><div class="k-lbl">核心成本汇总</div><div class="k-val tnum" style="font-size:16px">广告 $' + fmtDec(s.sumAdUsd, 0) + ' · 采 ¥' + fmtInt(s.sumPurchRmb) + '</div><div class="k-sub tnum">物流 ¥' + fmtInt(s.sumLogRmb) + ' · 采运 ¥' + fmtInt(s.sumPurchShipRmb) + ' · 仓储 ¥' + fmtInt(s.sumWhRmb) + '</div></div>' +
      '<div class="kpi-cell"><div class="k-lbl">累计订单毛利润 (RMB)</div><div class="k-val tnum" style="color:' + profitColor + '">' + (sumProfit >= 0 ? '¥' : '-¥') + fmtDec(Math.abs(sumProfit), 2) + '</div><div class="k-sub tnum">盈利 ' + fmtInt(s.profitPosCount) + ' 单 (' + fmtDec(s.profitRatePct, 1) + '%) · 亏损 ' + fmtInt(s.profitNegCount) + ' · 签收均毛利率 ' + fmtDec(s.avgSignedMargin, 1) + '%</div></div>' +
    '</div>';

    var filters = '<div class="raw-filter-bar">' +
      ctx.renderSearchBox('raw_kw', f.kw || '', '搜索订单号 / 发货单号 / 物流单号 / 收件人 / 电话…', 280) +
      renderSelect('scope', f.scope, '全部商城', facets.malls) +
      renderSelect('status', f.status, '全部签收状态', facets.statuses) +
      renderSelect('profitSign', f.profitSign, '全部盈亏', facets.profitSigns, function (v, c) {
        var m = { profit: '盈利订单', loss: '亏损订单', zero: '盈亏持平' };
        return (m[v] || v) + ' (' + c + ')';
      }) +
      renderSelect('pay', f.pay, '全部支付方式', facets.payMethods) +
      renderSelect('ship', f.ship, '全部配送方式', facets.shipMethods) +
      renderSortSelect(f.sort, [
        { v: 'default', l: '表格原序' },
        { v: 'time_desc', l: '下单时间 ↓' },
        { v: 'time_asc', l: '下单时间 ↑' },
        { v: 'profit_desc', l: '毛利润 ↓' },
        { v: 'profit_asc', l: '毛利润 ↑' },
        { v: 'margin_desc', l: '毛利率 ↓' },
        { v: 'amount_desc', l: '订单金额 ↓' },
        { v: 'ad_desc', l: '广告成本 ↓' },
        { v: 'purch_desc', l: '采购成本 ↓' },
        { v: 'ship_desc', l: '物流成本 ↓' }
      ]) +
      renderPageSizeSelect(f.pageSize) +
      (hasActiveFilters('order_profit') ? '<button type="button" class="btn btn-subtle btn-xs" data-act="raw-clear-filters">重置筛选</button>' : '') +
    '</div>';

    var rowsHtml = items.map(function (it) {
      var r = it.raw || {};
      var c = it._computed || {};
      var isSigned = c.status === '已签收';
      var pVal = Number(c.profit) || 0;
      var pCls = pVal > 0 ? 'raw-num-pos' : (pVal < 0 ? 'raw-num-neg' : 'pg-m');
      return '<tr class="ord-row-click" data-act="raw-view-detail" data-rowid="' + it._rowId + '">' +
        '<td>' +
          '<div style="display:flex;align-items:center;gap:5px">' +
            '<b class="tnum">' + esc(c.orderNo || '—') + '</b>' +
            '<button type="button" class="btn btn-subtle btn-xs raw-inline-copy" data-act="copy-text" data-copy="' + esc(c.orderNo || '') + '" title="复制订单号">' + ico('copy', 'sm') + '</button>' +
          '</div>' +
          '<div class="pg-m"><span class="tag tag-gray" style="padding:0 5px">' + esc(c.mall || '—') + '</span> <span class="tnum">' + esc(r['发货单号'] || '') + '</span></div>' +
        '</td>' +
        '<td>' +
          (isSigned
            ? '<span class="dot-status is-ok"><i></i>已签收</span>'
            : '<span class="dot-status is-danger"><i></i>' + esc(c.status || '未知') + '</span>') +
          '<div class="pg-m">' + esc(c.payMethod || '—') + ' · ' + esc(c.shipMethod || '—') + '</div>' +
        '</td>' +
        '<td class="tnum">' +
          '<b>NT$' + money(c.orderAmt) + '</b>' +
          '<div class="pg-m">签收 NT$' + money(c.estAmt) + (c.refundAmt > 0 ? ' · 退 ' + money(c.refundAmt) : '') + '</div>' +
        '</td>' +
        '<td class="tnum">' +
          '<div>$' + fmtDec(c.adCostUsd, 2) + '</div>' +
          '<div class="pg-m">' + esc(r['广告成本占比%'] || '—') + '</div>' +
        '</td>' +
        '<td class="tnum">' +
          '<div>¥' + fmtDec(c.purchCostRmb, 2) + '</div>' +
          '<div class="pg-m">运 ¥' + fmtDec(c.purchShipRmb, 2) + (r['采购成本占比%'] && r['采购成本占比%'] !== '-' ? ' · ' + esc(r['采购成本占比%']) : '') + '</div>' +
        '</td>' +
        '<td class="tnum">' +
          '<div>¥' + fmtDec(c.logCostRmb, 2) + '</div>' +
          '<div class="pg-m">仓 ¥' + fmtDec(c.whCostRmb, 2) + (r['物流成本占比%'] && r['物流成本占比%'] !== '-' ? ' · ' + esc(r['物流成本占比%']) : '') + '</div>' +
        '</td>' +
        '<td class="tnum">' +
          '<b class="' + pCls + '">' + (pVal > 0 ? '+¥' : (pVal < 0 ? '-¥' : '¥')) + fmtDec(Math.abs(pVal), 2) + '</b>' +
          '<div class="pg-m">' + (c.margin ? fmtDec(c.margin, 2) + '%' : (isSigned ? '0.00%' : '—')) + '</div>' +
        '</td>' +
        '<td>' +
          '<div>' + esc(r['收件人'] || '—') + ' <span class="pg-m tnum">' + esc(r['电话'] || '') + '</span></div>' +
          '<div class="pg-m tnum" style="white-space:nowrap">' + esc(c.orderTime || '—') + '</div>' +
        '</td>' +
        '<td><button type="button" class="btn btn-subtle btn-xs" data-act="raw-view-detail" data-rowid="' + it._rowId + '">明细</button></td>' +
      '</tr>';
    }).join('');

    var table = renderTableCard(pg, '订单利润核算明细', filters,
      '<thead><tr><th>订单号 / 商城</th><th>状态 / 支付配送</th><th>订单金额</th><th>广告成本</th><th>采购成本</th><th>物流 / 仓储</th><th>毛利润 / 毛利率</th><th>收件人 / 下单时间</th><th>操作</th></tr></thead>',
      rowsHtml, 9
    );
    return kpis + table;
  }

  /* 通用表格卡片包装器 */
  function renderTableCard(pg, title, filterBarHtml, theadHtml, rowsHtml, colSpan) {
    var bodyContent;
    if (pg.loading && !pg.items.length) {
      bodyContent = '<div class="pg-tbl-wrap"><table class="pg-tbl">' + theadHtml + '<tbody>' + ctx.renderTableSkeleton(colSpan, 5, false) + '</tbody></table></div>';
    } else if (pg.error) {
      bodyContent = '<div class="card-bd"><div class="empty-state"><h3>加载失败</h3><p>' + esc(pg.error) + '</p><button type="button" class="btn btn-primary btn-sm" data-act="raw-refresh">重试</button></div></div>';
    } else if (!pg.items.length) {
      bodyContent = '<div class="card-bd"><div class="empty-state"><h3>暂无匹配记录</h3><p>调整筛选条件或导入最新原始数据 JSON。</p>' +
        (hasActiveFilters(state.activeCat) ? '<button type="button" class="btn btn-ghost btn-sm" data-act="raw-clear-filters">清除筛选</button>' : '') +
      '</div></div>';
    } else {
      bodyContent = '<div class="pg-tbl-wrap">' +
        '<table class="pg-tbl pg-tbl-sticky-ops' + (pg.loading ? ' is-loading' : '') + '">' +
          theadHtml +
          '<tbody>' + rowsHtml + '</tbody>' +
        '</table>' +
      '</div>' +
      renderPager(pg);
    }

    return '<div class="card">' +
      '<div class="card-hd">' +
        '<h2>' + esc(title) + ' <span class="sub tnum">' + fmtInt(pg.total) + ' 条</span></h2>' +
        (pg.loading ? '<span class="tag tag-gray">加载中…</span>' : '') +
      '</div>' +
      filterBarHtml +
      bodyContent +
    '</div>';
  }

  /* ---------- 主页面视图入口 ---------- */
  function renderView() {
    if (!ctx || !ctx.hasApi()) {
      return '<div class="empty-state">' +
        '<h3>原始数据模块需连接后端服务</h3>' +
        '<p>请运行 <code>npm start</code> 启动本地服务并登录管理后台，即可查看 6 个原始数据分类表与 1,071 条入库样本。</p>' +
      '</div>';
    }
    var catKey = state.activeCat || 'orders';
    var pg = ensurePageState(catKey);
    if (!pg.loaded && !pg.loading) {
      setTimeout(function () { fetchCategory(catKey, { silentRender: true }); }, 0);
    }
    var ds = activeDatasetMeta(catKey);
    var metaBar = renderSourceMetaBar(ds, pg.summary);
    var sectionHtml = '';
    if (catKey === 'orders') sectionHtml = renderOrdersSection(pg);
    else if (catKey === 'products') sectionHtml = renderProductsSection(pg);
    else if (catKey === 'monitor') sectionHtml = renderMonitorSection(pg);
    else if (catKey === 'ad_insights') sectionHtml = renderAdInsightsSection(pg);
    else if (catKey === 'cart') sectionHtml = renderCartSection(pg);
    else if (catKey === 'order_profit') sectionHtml = renderOrderProfitSection(pg);
    else sectionHtml = renderGenericSection(pg);

    return '<div class="stack">' + metaBar + sectionHtml + '</div>';
  }

  /* 兜底：若后续导入了 6 类之外的自定义分类 */
  function renderGenericSection(pg) {
    var items = pg.items || [];
    var f = ensureFilter(state.activeCat);
    var sampleKeys = items.length ? Object.keys(items[0].raw || {}).slice(0, 7) : [];
    var filters = '<div class="raw-filter-bar">' +
      ctx.renderSearchBox('raw_kw', f.kw || '', '全文关键词搜索…', 240) +
      renderPageSizeSelect(f.pageSize) +
    '</div>';
    var thead = '<thead><tr>' + sampleKeys.map(function (k) { return '<th>' + esc(k) + '</th>'; }).join('') + '<th>操作</th></tr></thead>';
    var rows = items.map(function (it) {
      var r = it.raw || {};
      return '<tr class="ord-row-click" data-act="raw-view-detail" data-rowid="' + it._rowId + '">' +
        sampleKeys.map(function (k) {
          var v = r[k];
          var txt = (v && typeof v === 'object') ? JSON.stringify(v).slice(0, 60) : String(v == null ? '—' : v).slice(0, 60);
          return '<td>' + esc(txt) + '</td>';
        }).join('') +
        '<td><button type="button" class="btn btn-subtle btn-xs" data-act="raw-view-detail" data-rowid="' + it._rowId + '">详情</button></td>' +
      '</tr>';
    }).join('');
    return renderTableCard(pg, activeDatasetMeta(state.activeCat).categoryName, filters, thead, rows, sampleKeys.length + 1);
  }

  /* ==========================================================
     记录详情抽屉（结构化领域视图 + 原始 JSON 字段检验）
     ========================================================== */
  function kvRow(k, vHtml) {
    return '<div class="raw-kv-row"><span>' + esc(k) + '</span><div>' + vHtml + '</div></div>';
  }

  function renderDetailBody(catKey, rec) {
    var r = rec.raw || {};
    var c = rec._computed || {};
    var structured = '';

    if (catKey === 'orders') {
      var skus = Array.isArray(c.skus) ? c.skus : [];
      var reds = Array.isArray(r.reductions) ? r.reductions : [];
      var trackers = Array.isArray(c.trackers) ? c.trackers : [];
      structured =
        '<div class="ord-detail-grid">' +
          '<div class="ord-detail-box">' +
            '<h4>订单与风控状态</h4>' +
            kvRow('订单号 / ID', '<b class="tnum">' + esc(r.order_code) + '</b> <span class="pg-m">#' + esc(r.order_id) + '</span>') +
            kvRow('审核状态', orderStatusBadge(r.status, r.no_pass_reson)) +
            kvRow('所属商城', esc(r.scope_name || '—') + ' <span class="pg-m">(#' + esc(r.scope_id) + ')</span>') +
            kvRow('支付 / 配送', esc(payTypeLabel(r.payment_type)) + ' · ' + esc(addrTypeLabel(r.addressType))) +
            kvRow('发货仓库', esc(r.storehouse_name || '—')) +
            kvRow('下单时间', '<span class="tnum">' + esc(c.createdAt || r.created_at || '—') + '</span>') +
            kvRow('进单时间', '<span class="tnum">' + esc(c.inTime || r.in_time || '—') + '</span>') +
          '</div>' +
          '<div class="ord-detail-box">' +
            '<h4>客户、流量与金额</h4>' +
            kvRow('收货人 / 电话', '<b>' + esc(r.consignee || '—') + '</b> · <span class="tnum">' + esc(r.tel || '—') + '</span>') +
            kvRow('地区 / 地址', esc([r.city, r.district, r.address || r.detail].filter(Boolean).join(' ') || '—')) +
            kvRow('等级 / 老客', esc(r.userLevel || '—') + (Number(r.regularUserMark) === 1 ? ' · 老客' : '')) +
            kvRow('流量 / 推广员', esc(r.sources || '直接/未标记') + ' · <b>' + esc(r.affiliate || '—') + '</b>') +
            kvRow('IP 与归属地', '<span class="tnum">' + esc(c.ip || '—') + '</span> ' + esc(c.ipRegion || '')) +
            kvRow('金额 / 运费', '<b class="tnum">' + esc(r.currency || 'TWD') + ' ' + money(r.total_price) + '</b>（运费 ' + money(r.freight) + '）') +
          '</div>' +
        '</div>' +
        '<div style="margin-bottom:14px">' +
          '<div class="pp-sec-hd">SKU 拆单明细（' + skus.length + ' 项）</div>' +
          '<div class="pg-tbl-wrap"><table class="pg-tbl"><thead><tr><th>商品</th><th>规格 / 条码</th><th>原价</th><th>折后价</th><th>数量</th><th>套餐活动</th></tr></thead><tbody>' +
            skus.map(function (sk) {
              var img = safeUrl(sk.product_image_url);
              return '<tr>' +
                '<td><div class="raw-prod-cell">' +
                  (img ? '<img class="raw-thumb sm" src="' + esc(img) + '" alt="">' : '') +
                  '<div class="raw-prod-txt"><div class="raw-prod-title">' + esc(sk.product_title || '—') + '</div><div class="pg-m tnum">#' + esc(sk.product_id) + '</div></div>' +
                '</div></td>' +
                '<td>' + esc(sk.product_sku_name || '—') + '<div class="pg-m tnum">' + esc(sk.product_sku_barcode || '') + '</div></td>' +
                '<td class="tnum">' + esc(sk.original_price || '0') + '</td>' +
                '<td class="tnum"><b>' + esc(sk.discount_price || '0') + '</b></td>' +
                '<td class="tnum">×' + esc(sk.quantity || '1') + '</td>' +
                '<td>' + (sk.combo_cn_name ? '<span class="tag tag-purple">' + esc(sk.combo_cn_name) + '</span>' : '<span class="pg-m">—</span>') + '</td>' +
              '</tr>';
            }).join('') +
          '</tbody></table></div>' +
        '</div>' +
        (reds.length
          ? '<div style="margin-bottom:14px"><div class="pp-sec-hd">优惠立减记录（' + reds.length + ' 条）</div>' +
              '<div class="pg-tbl-wrap"><table class="pg-tbl"><thead><tr><th>立减码</th><th>来源</th><th>折扣/金额</th><th>状态</th><th>创建时间</th></tr></thead><tbody>' +
                reds.map(function (rd) {
                  return '<tr><td class="tnum"><code>' + esc(rd.code || '—') + '</code></td><td>' + esc(rd.source || '—') + '</td><td class="tnum"><b>' + esc(rd.reductionPrice) + '</b></td><td>' + esc(rd.status) + '</td><td class="pg-m tnum">' + esc(rd.createdAt || '') + '</td></tr>';
                }).join('') +
              '</tbody></table></div></div>'
          : '') +
        (trackers.length
          ? '<div style="margin-bottom:14px"><div class="pp-sec-hd">物流追踪信息</div><pre class="raw-json-pre">' + esc(JSON.stringify(trackers, null, 2)) + '</pre></div>'
          : '');
    } else if (catKey === 'products') {
      var ext = r.productExt || {};
      var img = safeUrl(c.imageUrl || r.productImageUrl);
      var srcHref = safeUrl(c.sourceUrl || ext.sourceUrl);
      structured =
        '<div class="raw-detail-hero">' +
          (img ? '<img class="raw-hero-img" src="' + esc(img) + '" alt="">' : '<div class="raw-hero-img raw-thumb-empty">暂无主图</div>') +
          '<div class="raw-hero-meta">' +
            '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
              productStatusBadge(r.status) +
              (r.isNew ? '<span class="tag tag-pink">新品</span>' : '') +
              (r.saleStrategy ? '<span class="tag tag-gray">策略：' + esc(r.saleStrategy) + '</span>' : '') +
            '</div>' +
            '<h4>' + esc(r.title || '—') + '</h4>' +
            (r.description ? '<p class="pg-m">' + esc(r.description) + '</p>' : '') +
            '<div class="raw-tag-wrap" style="margin-top:6px">' +
              (c.scopes || []).map(function (sc) { return '<span class="tag tag-blue">' + esc(sc) + '</span>'; }).join('') +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="ord-detail-grid">' +
          '<div class="ord-detail-box">' +
            '<h4>基础与定价</h4>' +
            kvRow('商品 ID', '<b class="tnum">#' + esc(r.id) + '</b>') +
            kvRow('售价区间', Number(r.minPrice) > 0 ? '<b class="tnum">NT$' + money(r.minPrice) + ' ~ NT$' + money(r.maxPrice) + '</b>' : '未定价') +
            kvRow('投放商城 ID', '<span class="tnum">' + esc(r.scopeIds || '—') + '</span>') +
            kvRow('创建人 / 时间', esc(r.createdBy || '—') + ' · <span class="tnum">' + esc(c.createdAt || r.createdAt || '—') + '</span>') +
            kvRow('品购分组 / 成员', esc(r.spGroupName || '—') + (r.spGroupUser ? ' (' + esc(r.spGroupUser) + ')' : '')) +
          '</div>' +
          '<div class="ord-detail-box">' +
            '<h4>供应链与扩展信息 (productExt)</h4>' +
            kvRow('供应商', esc(r.supplier || '—') + (r.supplierType ? ' <span class="tag tag-snail">' + esc(r.supplierType) + '</span>' : '')) +
            kvRow('货源商品 ID', '<code>' + esc(ext.sourceProductId || '—') + '</code>') +
            kvRow('组织 / 采购币种', esc(ext.organize || '—') + ' · ' + esc(ext.purchaseCurrency || '—')) +
            kvRow('仓库 / 预采 / 备货', '仓 ' + esc(ext.storehouseIds || '—') + ' · 预采 ' + (ext.isPrePurchased ? '是' : '否') + ' · 备货 ' + (ext.isStockReserve ? '是' : '否')) +
            kvRow('货源链接', srcHref ? '<a href="' + esc(srcHref) + '" target="_blank" rel="noopener noreferrer" class="raw-meta-link">' + esc(srcHref) + ' ↗</a>' : '—') +
          '</div>' +
        '</div>';
    } else if (catKey === 'monitor') {
      var stats = Array.isArray(r.statistics) ? r.statistics : [];
      var mImg = safeUrl(c.imageUrl || r.product_image);
      var supHref = safeUrl(r.supplier_url);
      structured =
        '<div class="raw-detail-hero">' +
          (mImg ? '<img class="raw-hero-img" src="' + esc(mImg) + '" alt="">' : '<div class="raw-hero-img raw-thumb-empty">暂无图</div>') +
          '<div class="raw-hero-meta">' +
            '<h4>' + esc(r.product_title || '—') + '</h4>' +
            '<div class="pg-m tnum">#' + esc(r.product_id) + ' · ' + esc((c.catPath || []).join(' / ') || '未分类') + ' · NT$' + money(r.min_price) + ' ~ ' + money(r.max_price) + '</div>' +
            '<div class="pg-m" style="margin-top:4px">创建：' + esc(r.created_by || '—') + ' (' + esc(c.createdAt || '—') + ') · 上下架：' + esc(c.upDownTime || '—') +
              (supHref ? ' · <a href="' + esc(supHref) + '" target="_blank" rel="noopener noreferrer" class="raw-meta-link">1688 货源 ↗</a>' : '') +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div style="margin-bottom:14px">' +
          '<div class="pp-sec-hd">分商城 × 分终端漏斗与环比 (MoM) 明细（' + stats.length + ' 组）</div>' +
          '<div class="pg-tbl-wrap"><table class="pg-tbl"><thead><tr><th>商城 / 终端</th><th>曝光 (环比)</th><th>浏览 (环比)</th><th>加购 (加购率)</th><th>下单 (转化率)</th><th>独立单</th><th>成交额 (环比)</th></tr></thead><tbody>' +
            stats.map(function (st) {
              var vw = Number(st.VIEW) || 0;
              var vwMom = Number(st.VIEW_MOM) || 0;
              var amt = Number(st.TOTAL_AMOUNT) || 0;
              var amtMom = Number(st.TOTAL_AMOUNT_MOM) || 0;
              return '<tr>' +
                '<td><b>' + esc(st.scope_name || ('#' + st.scope_id)) + '</b> <span class="tag tag-gray">' + esc(st.terminal || st.user_terminal || '—') + '</span></td>' +
                '<td class="tnum">' + fmtInt(st.SHOW) + '<div class="pg-m">昨 ' + fmtInt(st.SHOW_MOM) + '</div></td>' +
                '<td class="tnum"><b>' + fmtInt(vw) + '</b><div class="pg-m">昨 ' + fmtInt(vwMom) + '</div></td>' +
                '<td class="tnum">' + fmtInt(st.ADD_TO_CART) + '<div class="pg-m">' + fmtPct(st.CLICK_RATE, true) + '</div></td>' +
                '<td class="tnum"><b>' + fmtInt(st.SUBMIT) + '</b><div class="pg-m">' + fmtPct(st.VIEW_SUBMIT_RATE, true) + '</div></td>' +
                '<td class="tnum">' + fmtInt(st.INDEPENDENT_COUNT) + '<div class="pg-m">' + fmtPct(st.independentRate, true) + '</div></td>' +
                '<td class="tnum"><b>NT$' + money(amt) + '</b><div class="pg-m">昨 NT$' + money(amtMom) + '</div></td>' +
              '</tr>';
            }).join('') +
          '</tbody></table></div>' +
        '</div>';
    } else if (catKey === 'ad_insights') {
      var aImg = safeUrl(c.imageUrl || r.productImageUrl);
      structured =
        '<div class="raw-detail-hero">' +
          (aImg ? '<img class="raw-hero-img" src="' + esc(aImg) + '" alt="">' : '<div class="raw-hero-img raw-thumb-empty">暂无图</div>') +
          '<div class="raw-hero-meta">' +
            '<div style="display:flex;align-items:center;gap:6px">' + adTagBadge(r.adTag) + '<span class="tag tag-gray tnum">' + fmtInt(r.accountCount) + ' 投放账户</span></div>' +
            '<h4>' + esc(r.productTitle || '—') + '</h4>' +
            '<div class="pg-m tnum">#' + esc(r.productId) + ' · ' + esc((c.catPath || []).join(' / ') || '未分类') + ' · NT$' + money(r.minPrice) + '~' + money(r.maxPrice) + ' · 选品：' + esc(r.createdBy || '—') + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="ord-detail-grid">' +
          '<div class="ord-detail-box">' +
            '<h4>Facebook 广告投放数据</h4>' +
            kvRow('广告花费 (USD)', '<b class="tnum">$' + fmtDec(r.totalSpend, 2) + '</b>') +
            kvRow('曝光 / 触达', '<span class="tnum">' + fmtInt(r.totalImpressions) + ' / ' + fmtInt(r.totalReach) + '</span>') +
            kvRow('点击 / 外链点击', '<span class="tnum">' + fmtInt(r.totalClicks) + ' / ' + fmtInt(r.totalOutboundClicks) + '</span>') +
            kvRow('CTR / CPC / CPM', '<span class="tnum">' + fmtDec(r.avgCtr, 2) + '% · $' + fmtDec(r.avgCpc, 2) + ' · $' + fmtDec(r.avgCpm, 2) + '</span>') +
            kvRow('FB 归因购买 / 金额', '<b class="tnum">' + fmtInt(r.totalPurchaseCount) + ' 单 · $' + fmtDec(r.totalPurchaseValue, 2) + '</b>') +
            kvRow('FB ROAS', '<b class="tnum">' + fmtDec(r.roas, 2) + 'x</b>') +
          '</div>' +
          '<div class="ord-detail-box">' +
            '<h4>站内监测归因成效</h4>' +
            kvRow('监测订单数', '<b class="tnum">' + fmtInt(r.monitorOrderCount) + ' 单</b>') +
            kvRow('监测成交额 (TWD)', '<b class="tnum">NT$' + money(r.monitorOrderValue) + '</b>') +
            kvRow('监测成交额 (USD)', '<b class="tnum">$' + fmtDec(r.monitorOrderValueUsd, 2) + '</b>') +
            kvRow('监测 ROI', '<b class="tnum" style="color:var(--ok)">' + fmtDec(r.monitorRoi, 2) + 'x</b>') +
            kvRow('点击结算率 / 连带率', '<span class="tnum">' + fmtDec(r.monitorClickSettleRate, 2) + '% · ' + fmtDec(r.monitorAttachRate, 2) + '</span>') +
            kvRow('同步时间', '<span class="tnum">' + esc(r.syncedAt || '—') + '</span>') +
          '</div>' +
        '</div>';
    } else if (catKey === 'cart') {
      var cImg = safeUrl(c.imageUrl || r.productImageUrl);
      var combo = r.combo || null;
      var comboList = combo && Array.isArray(combo.comboDetailList) ? combo.comboDetailList : [];
      var addr = r.userAddress || {};
      structured =
        '<div class="raw-detail-hero">' +
          (cImg ? '<img class="raw-hero-img" src="' + esc(cImg) + '" alt="">' : '<div class="raw-hero-img raw-thumb-empty">暂无图</div>') +
          '<div class="raw-hero-meta">' +
            '<h4>' + esc(r.productTitle || '—') + '</h4>' +
            '<div class="pg-m tnum">加购 #' + esc(r.id) + ' · 商品 #' + esc(r.productId) + ' · ' + esc(c.scopeName) + ' (' + esc(r.userTerminal || 'h5') + ')</div>' +
            '<div class="tnum" style="margin-top:4px"><b>NT$' + money(r.shoppingPrice) + ' × ' + fmtInt(r.quantity) + ' = NT$' + money(c.lineTotal) + '</b></div>' +
          '</div>' +
        '</div>' +
        '<div class="ord-detail-grid">' +
          '<div class="ord-detail-box">' +
            '<h4>加购与转化状态</h4>' +
            kvRow('转化状态', Number(r.status) === 1 || r.orderCode ? '<span class="dot-status is-ok"><i></i>已转下单</span>' : '<span class="dot-status"><i></i>加购未下单</span>') +
            kvRow('关联订单号', r.orderCode ? '<b class="tnum">' + esc(r.orderCode) + '</b>' : '—') +
            kvRow('转单时间', '<span class="tnum">' + esc(c.submitToOrderDate || '—') + '</span>') +
            kvRow('推广员 / 渠道', esc(r.sourceAffiliate || '—') + ' · ' + esc(c.sourceLabel || '—')) +
            kvRow('加购时间', '<span class="tnum">' + esc(c.createdAt || r.createdAt || '—') + '</span>') +
          '</div>' +
          '<div class="ord-detail-box">' +
            '<h4>客户与地址信息</h4>' +
            kvRow('手机号', '<b class="tnum">' + esc(r.tel || '—') + '</b>') +
            kvRow('用户等级 / 老客', esc(r.userLevel || '—') + (Number(r.regularUserMark) === 1 ? ' · 老客' : '')) +
            kvRow('收货人', esc(addr.consignee || '—') + ' · ' + esc(addrTypeLabel(addr.addressType))) +
            kvRow('地区 / 地址', esc([addr.province, addr.city, addr.district, addr.detail].filter(Boolean).join(' ') || '—')) +
            kvRow('访问 IP', '<span class="tnum" style="word-break:break-all">' + esc(r.ip || '—') + '</span>') +
          '</div>' +
        '</div>' +
        (combo
          ? '<div style="margin-bottom:14px"><div class="pp-sec-hd">套餐组合：' + esc(combo.cnName || ('#' + combo.id)) + '（共 ' + fmtInt(combo.totalQuantity) + ' 件 · 套餐价 NT$' + money(combo.totalPrice) + '）</div>' +
              (comboList.length
                ? '<div class="pg-tbl-wrap"><table class="pg-tbl"><thead><tr><th>子商品</th><th>SKU ID / 条码</th><th>数量</th><th>原价</th><th>折后价</th></tr></thead><tbody>' +
                    comboList.map(function (cd) {
                      var cdImg = safeUrl(cd.imageUrl);
                      return '<tr>' +
                        '<td><div class="raw-prod-cell">' + (cdImg ? '<img class="raw-thumb sm" src="' + esc(cdImg) + '" alt="">' : '') + '<span>' + esc(cd.name || '—') + '</span></div></td>' +
                        '<td class="tnum">#' + esc(cd.productSkuId) + '<div class="pg-m">' + esc(cd.productSkuBarcode || '') + '</div></td>' +
                        '<td class="tnum">×' + fmtInt(cd.quantity) + '</td>' +
                        '<td class="tnum">NT$' + money(cd.price) + '</td>' +
                        '<td class="tnum"><b>NT$' + money(cd.depletionPrice) + '</b></td>' +
                      '</tr>';
                    }).join('') +
                  '</tbody></table></div>'
                : '') +
            '</div>'
          : '');
    } else if (catKey === 'order_profit') {
      var pVal = Number(c.profit) || 0;
      var pCls = pVal > 0 ? 'raw-num-pos' : (pVal < 0 ? 'raw-num-neg' : '');
      structured =
        '<div class="ord-detail-grid">' +
          '<div class="ord-detail-box">' +
            '<h4>订单与物流信息</h4>' +
            kvRow('订单号', '<b class="tnum">' + esc(c.orderNo || '—') + '</b>') +
            kvRow('所属商城', '<span class="tag tag-gray">' + esc(c.mall || '—') + '</span>') +
            kvRow('发货单状态', c.status === '已签收' ? '<span class="dot-status is-ok"><i></i>已签收</span>' : '<span class="dot-status is-danger"><i></i>' + esc(c.status || '—') + '</span>') +
            kvRow('支付 / 配送', esc(c.payMethod || '—') + ' · ' + esc(c.shipMethod || '—')) +
            kvRow('发货单号 / 物流单号', '<span class="tnum">' + esc(r['发货单号'] || '—') + ' / ' + esc(r['物流单号'] || '—') + '</span>') +
            kvRow('下单 / 发货时间', '<span class="tnum">' + esc(c.orderTime || '—') + '<br>' + esc(c.shipTime || '—') + '</span>') +
          '</div>' +
          '<div class="ord-detail-box">' +
            '<h4>收件人信息</h4>' +
            kvRow('收件人', '<b>' + esc(r['收件人'] || '—') + '</b>') +
            kvRow('联系电话', '<span class="tnum">' + esc(r['电话'] || '—') + '</span>') +
            kvRow('收件地址', esc(r['地址'] || '—')) +
            kvRow('物流费用上传', '<span class="tnum">' + esc(c.feeUploadTime || '—') + '</span>') +
          '</div>' +
        '</div>' +
        '<div style="margin-bottom:14px">' +
          '<div class="pp-sec-hd">收入、成本与毛利拆解</div>' +
          '<div class="ord-totals-box">' +
            '<div class="ord-totals-row"><span>订单金额 (TWD)</span><b class="tnum">NT$' + money(c.orderAmt) + '</b></div>' +
            '<div class="ord-totals-row"><span>预计签收金额 (TWD)</span><span class="tnum">NT$' + money(c.estAmt) + '</span></div>' +
            '<div class="ord-totals-row"><span>退款金额 (TWD)</span><span class="tnum">NT$' + money(c.refundAmt) + '</span></div>' +
            '<div class="ord-totals-row"><span>广告成本 (USD) · 占比 ' + esc(r['广告成本占比%'] || '—') + '</span><span class="tnum">$' + fmtDec(c.adCostUsd, 2) + '</span></div>' +
            '<div class="ord-totals-row"><span>采购成本 (RMB) · 占比 ' + esc(r['采购成本占比%'] || '—') + '</span><span class="tnum">¥' + fmtDec(c.purchCostRmb, 2) + '</span></div>' +
            '<div class="ord-totals-row"><span>采购运费成本 (RMB)</span><span class="tnum">¥' + fmtDec(c.purchShipRmb, 2) + '</span></div>' +
            '<div class="ord-totals-row"><span>物流成本 (RMB) · 占比 ' + esc(r['物流成本占比%'] || '—') + '</span><span class="tnum">¥' + fmtDec(c.logCostRmb, 2) + '</span></div>' +
            '<div class="ord-totals-row"><span>仓储成本 (RMB) · 占比 ' + esc(r['仓储成本占比%'] || '—') + '</span><span class="tnum">¥' + fmtDec(c.whCostRmb, 2) + '</span></div>' +
            '<div class="ord-totals-row"><span>退款手续费 / 信用卡手续费 (NT$)</span><span class="tnum">NT$' + fmtDec(c.refundFeeTwd, 2) + ' / NT$' + fmtDec(c.cardFeeTwd, 2) + '</span></div>' +
            '<div class="ord-totals-row is-total"><span>订单毛利润 (RMB) · 毛利率 ' + fmtDec(c.margin, 2) + '%</span><b class="tnum ' + pCls + '">' + (pVal > 0 ? '+¥' : (pVal < 0 ? '-¥' : '¥')) + fmtDec(Math.abs(pVal), 2) + '</b></div>' +
          '</div>' +
        '</div>';
    }

    var rawJsonStr = JSON.stringify(r, null, 2);
    return structured +
      '<div class="raw-json-sec">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">' +
          '<div class="pp-sec-hd" style="margin:0">完整原始字段 (JSON · ' + Object.keys(r).length + ' 个字段)</div>' +
          '<button type="button" class="btn btn-ghost btn-xs" data-act="raw-copy-detail-json">' + ico('copy', 'sm') + ' 复制 JSON</button>' +
        '</div>' +
        '<pre class="raw-json-pre" id="raw_detail_json_pre">' + esc(rawJsonStr) + '</pre>' +
      '</div>';
  }

  function openDetailDrawer(rowId) {
    var catKey = state.activeCat;
    var pg = ensurePageState(catKey);
    var rec = null;
    for (var i = 0; i < (pg.items || []).length; i++) {
      if (String(pg.items[i]._rowId) === String(rowId)) { rec = pg.items[i]; break; }
    }
    var ds = activeDatasetMeta(catKey);
    var renderDrawer = function (item) {
      var keyLbl = item._recordKey ? ('#' + item._recordKey) : ('行 #' + item._rowId);
      ctx.openDrawer(
        '<div class="drawer-hd">' +
          '<h3>' + esc(ds.categoryName || catKey) + ' · 记录详情 ' +
            '<button type="button" class="dp-code" data-act="copy-text" data-copy="' + esc(item._recordKey || '') + '" title="点击复制">' + esc(keyLbl) + '</button>' +
          '</h3>' +
          '<button class="modal-close" data-act="close-modal">×</button>' +
        '</div>' +
        '<div class="drawer-bd">' + renderDetailBody(catKey, item) + '</div>' +
        '<div class="drawer-ft"><span></span><button type="button" class="btn btn-primary btn-sm" data-act="close-modal">关闭</button></div>',
        { wide: true }
      );
    };

    if (rec) {
      renderDrawer(rec);
      return;
    }
    if (ctx && ctx.hasApi()) {
      ctx.api.getRawDataRecord(catKey, rowId).then(function (res) {
        if (res && res.record) renderDrawer(res.record);
        else ctx.toast('未找到该条原始记录');
      }).catch(function (err) {
        ctx.toast('加载记录失败：' + (err && err.message ? err.message : '请求异常'));
      });
    }
  }

  /* ==========================================================
     导出 CSV / JSON
     ========================================================== */
  function csvCell(v) {
    var s = v == null ? '' : (typeof v === 'object' ? JSON.stringify(v) : String(v));
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function downloadBlob(filename, content, mime) {
    var blob = new Blob([content], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(url);
      a.remove();
    }, 100);
  }

  function exportCurrent(format) {
    if (!ctx || !ctx.hasApi()) return;
    var catKey = state.activeCat;
    var ds = activeDatasetMeta(catKey);
    var q = buildQueryParams(catKey);
    q.exportAll = '1';
    ctx.toast('正在准备导出数据…');
    ctx.api.queryRawData(catKey, q).then(function (res) {
      var list = (res && Array.isArray(res.items)) ? res.items : [];
      if (!list.length) { ctx.toast('当前筛选结果为空，无需导出'); return; }
      var rawList = list.map(function (it) { return it.raw || {}; });
      var ts = new Date().toISOString().slice(0, 10);
      var baseName = 'raw_' + catKey + '_' + ts;
      if (format === 'json') {
        downloadBlob(baseName + '.json', JSON.stringify(rawList, null, 2), 'application/json;charset=utf-8');
        ctx.toast('已导出 ' + rawList.length + ' 条 JSON 记录（' + (ds.categoryName || catKey) + '）');
        return;
      }
      var colSet = {};
      var cols = [];
      rawList.forEach(function (r) {
        Object.keys(r).forEach(function (k) {
          if (!colSet[k]) { colSet[k] = true; cols.push(k); }
        });
      });
      var lines = [cols.map(csvCell).join(',')];
      rawList.forEach(function (r) {
        lines.push(cols.map(function (k) { return csvCell(r[k]); }).join(','));
      });
      downloadBlob(baseName + '.csv', '\uFEFF' + lines.join('\r\n'), 'text/csv;charset=utf-8');
      ctx.toast('已导出 ' + rawList.length + ' 条 CSV 记录（' + (ds.categoryName || catKey) + '）');
    }).catch(function (err) {
      ctx.toast('导出失败：' + (err && err.message ? err.message : '请求异常'));
    });
  }

  /* ==========================================================
     导入原始数据 JSON / 恢复默认样本弹窗
     ========================================================== */
  function openImportModal() {
    state.importPreview = null;
    var ds = activeDatasetMeta(state.activeCat);
    ctx.openModal(
      '<div class="modal-hd"><h3>' + ico('upload') + ' 导入原始数据 JSON</h3><button class="modal-close" data-act="close-modal">×</button></div>' +
      '<div class="modal-bd stack" style="gap:12px">' +
        '<div class="pg-m">支持上传与 <code>wnsys_5categories_10samples.json</code> 相同结构的多分类 JSON 数组（自动匹配分类入库），或直接上传单分类记录数组写入当前分类（<b>' + esc(ds.categoryName) + '</b>）。</div>' +
        '<div class="raw-upload-drop">' +
          '<input type="file" id="raw_import_file" accept=".json,application/json">' +
          '<div class="raw-upload-hint">选择本地 <code>.json</code> 数据文件</div>' +
          '<div id="raw_import_summary" class="pg-m" style="margin-top:6px">尚未选择文件</div>' +
        '</div>' +
        '<div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap">' +
          '<label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer"><input type="radio" name="raw_import_mode" value="replace" checked> 覆盖对应分类现有记录</label>' +
          '<label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer"><input type="radio" name="raw_import_mode" value="append"> 追加到现有记录末尾</label>' +
        '</div>' +
      '</div>' +
      '<div class="modal-ft" style="justify-content:space-between">' +
        '<button type="button" class="btn btn-subtle btn-sm" data-act="raw-reset-seed" title="从内置种子文件恢复默认数据">' + ico('rotateCcw', 'sm') + ' 恢复默认样本</button>' +
        '<div style="display:flex;gap:8px">' +
          '<button type="button" class="btn btn-ghost btn-sm" data-act="close-modal">取消</button>' +
          '<button type="button" class="btn btn-primary btn-sm" id="raw_import_submit" data-act="raw-submit-import" disabled>开始导入</button>' +
        '</div>' +
      '</div>',
      { wide: false }
    );
  }

  function handleImportFilePicked(file) {
    var sumEl = document.getElementById('raw_import_summary');
    var btnEl = document.getElementById('raw_import_submit');
    if (!file) return;
    if (sumEl) sumEl.textContent = '正在解析 ' + file.name + '…';
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var parsed = JSON.parse(String(reader.result || ''));
        var payload = null;
        var summaryText = '';
        if (Array.isArray(parsed) && parsed.length && parsed[0] && Array.isArray(parsed[0].records) && parsed[0].category) {
          payload = { datasets: parsed };
          var tot = parsed.reduce(function (s, b) { return s + (Array.isArray(b.records) ? b.records.length : 0); }, 0);
          summaryText = '检测到多分类数据：' + parsed.map(function (b) { return b.category + '(' + (b.records || []).length + ')'; }).join('、') + '，合计 ' + tot + ' 条';
        } else if (Array.isArray(parsed)) {
          var ds = activeDatasetMeta(state.activeCat);
          payload = { categoryKey: state.activeCat, category: ds.categoryName, records: parsed };
          summaryText = '检测到单分类记录数组：共 ' + parsed.length + ' 条，将导入至「' + ds.categoryName + '」';
        } else if (parsed && Array.isArray(parsed.records)) {
          payload = parsed;
          if (!payload.categoryKey && !payload.category) payload.categoryKey = state.activeCat;
          summaryText = '检测到单分类对象：共 ' + parsed.records.length + ' 条记录';
        } else {
          throw new Error('JSON 顶层需为多分类数组或记录数组');
        }
        state.importPreview = payload;
        if (sumEl) sumEl.innerHTML = '<span style="color:var(--ok);font-weight:600">✓ ' + esc(summaryText) + '</span>';
        if (btnEl) btnEl.disabled = false;
      } catch (err) {
        state.importPreview = null;
        if (sumEl) sumEl.innerHTML = '<span style="color:var(--danger)">解析失败：' + esc(err && err.message ? err.message : '无效 JSON') + '</span>';
        if (btnEl) btnEl.disabled = true;
      }
    };
    reader.readAsText(file, 'utf-8');
  }

  function submitImport() {
    if (!state.importPreview || !ctx || !ctx.hasApi()) return;
    var modeEl = document.querySelector('input[name="raw_import_mode"]:checked');
    var mode = modeEl ? modeEl.value : 'replace';
    var btnEl = document.getElementById('raw_import_submit');
    if (btnEl) { btnEl.disabled = true; btnEl.textContent = '导入中…'; }
    var body = Object.assign({}, state.importPreview, { mode: mode });
    ctx.api.importRawData(body).then(function (res) {
      if (res && Array.isArray(res.datasets)) setDatasets(res.datasets);
      // Mark all cached pages dirty so next view reloads fresh data
      Object.keys(state.pages).forEach(function (k) { state.pages[k].loaded = false; });
      ctx.closeModal();
      var cnt = (res && Array.isArray(res.results))
        ? res.results.reduce(function (s, r) { return s + (Number(r.insertedCount) || 0); }, 0)
        : 0;
      ctx.toast('已成功导入 ' + cnt + ' 条原始数据');
      fetchCategory(state.activeCat, { silentRender: false });
    }).catch(function (err) {
      if (btnEl) { btnEl.disabled = false; btnEl.textContent = '开始导入'; }
      ctx.toast('导入失败：' + (err && err.message ? err.message : '请求异常'));
    });
  }

  function resetSeedData() {
    if (!ctx || !ctx.hasApi()) return;
    ctx.api.resetRawData('').then(function (res) {
      if (res && Array.isArray(res.datasets)) setDatasets(res.datasets);
      Object.keys(state.pages).forEach(function (k) { state.pages[k].loaded = false; });
      ctx.closeModal();
      ctx.toast('已恢复全部 6 个分类的默认样本数据');
      fetchCategory(state.activeCat, { silentRender: false });
    }).catch(function (err) {
      ctx.toast('恢复失败：' + (err && err.message ? err.message : '请求异常'));
    });
  }

  /* ==========================================================
     统一事件处理（由 admin.js 委托调用）
     ========================================================== */
  function handleClick(act, el, e) {
    if (e && e.target && e.target.closest && e.target.closest('[data-raw-stop="1"]')) {
      return true;
    }
    switch (act) {
      case 'raw-refresh':
        refreshDatasets();
        fetchCategory(state.activeCat, { silentRender: false });
        return true;
      case 'raw-toggle-params':
        state.showParams = !state.showParams;
        if (ctx) ctx.render();
        return true;
      case 'raw-clear-filters':
        resetFilters(state.activeCat);
        fetchCategory(state.activeCat, { silentRender: false });
        return true;
      case 'raw-page': {
        var nextP = parseInt(el.getAttribute('data-v'), 10) || 1;
        var f = ensureFilter(state.activeCat);
        f.page = Math.max(1, nextP);
        fetchCategory(state.activeCat, { silentRender: false });
        window.scrollTo(0, 0);
        return true;
      }
      case 'raw-view-detail': {
        var rid = el.getAttribute('data-rowid');
        if (rid) openDetailDrawer(rid);
        return true;
      }
      case 'raw-copy-detail-json': {
        var pre = document.getElementById('raw_detail_json_pre');
        if (pre && ctx) ctx.copyText(pre.textContent || '', '原始 JSON');
        return true;
      }
      case 'raw-export-csv':
        exportCurrent('csv');
        return true;
      case 'raw-export-json':
        exportCurrent('json');
        return true;
      case 'raw-open-import':
        openImportModal();
        return true;
      case 'raw-submit-import':
        submitImport();
        return true;
      case 'raw-reset-seed':
        resetSeedData();
        return true;
      default:
        return false;
    }
  }

  function handleSearchInput(t, immediate) {
    if (!t || t.id !== 'raw_kw') return false;
    var f = ensureFilter(state.activeCat);
    f.kw = t.value;
    f.page = 1;
    if (state.kwTimer) { clearTimeout(state.kwTimer); state.kwTimer = null; }
    var run = function () {
      state.kwTimer = null;
      var cur = document.getElementById('raw_kw');
      var wasFocused = !!(cur && document.activeElement === cur);
      var selStart = null, selEnd = null;
      if (cur) {
        f.kw = cur.value;
        try { selStart = cur.selectionStart; selEnd = cur.selectionEnd; } catch (err) {}
      }
      fetchCategory(state.activeCat, { silentRender: true }).then(function () {
        if (!wasFocused) return;
        var next = document.getElementById('raw_kw');
        if (next) {
          next.focus();
          if (selStart != null && selEnd != null) {
            try { next.setSelectionRange(selStart, selEnd); } catch (err) {}
          }
        }
      });
    };
    if (immediate) run();
    else state.kwTimer = setTimeout(run, 260);
    return true;
  }

  function handleClearSearch(targetId) {
    if (targetId !== 'raw_kw') return false;
    var f = ensureFilter(state.activeCat);
    f.kw = '';
    f.page = 1;
    fetchCategory(state.activeCat, { silentRender: false });
    return true;
  }

  function handleChange(t) {
    if (!t) return false;
    if (t.id === 'raw_import_file') {
      var file = t.files && t.files[0];
      if (file) handleImportFilePicked(file);
      return true;
    }
    if (t.hasAttribute && t.hasAttribute('data-raw-filter')) {
      var fk = t.getAttribute('data-raw-filter');
      var f = ensureFilter(state.activeCat);
      f[fk] = fk === 'pageSize' ? (parseInt(t.value, 10) || 20) : t.value;
      f.page = 1;
      fetchCategory(state.activeCat, { silentRender: false });
      return true;
    }
    return false;
  }

  window.GG_RAW_DATA = {
    init: init,
    setDatasets: setDatasets,
    getDatasets: getDatasets,
    getActiveCategory: getActiveCategory,
    getTotalStoredCount: getTotalStoredCount,
    selectCategory: selectCategory,
    refreshDatasets: refreshDatasets,
    fetchCategory: fetchCategory,
    renderTopLeft: renderTopLeft,
    renderTopRight: renderTopRight,
    renderView: renderView,
    handleClick: handleClick,
    handleSearchInput: handleSearchInput,
    handleClearSearch: handleClearSearch,
    handleChange: handleChange
  };
})();
