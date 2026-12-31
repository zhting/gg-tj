/* ==========================================================
   逛逛运动 · 管理后台「海淘三档推荐」工作台
   - 集成逛逛海淘推荐原型（1档中段搭配 / 2档底部相似 / 3档首页推荐，上限 16）
   - 支持导入订单明细（.xlsx / .csv / .json 或从「原始数据·原始订单」一键同步）
   - 支持全量重算、6 项硬性校验监控、单品三档抽屉检视、移动端原型直达
   - 支持严格按「后台导出模板.xlsx」导出双工作表 3 档 Excel 文件
   ========================================================== */
(function () {
  'use strict';

  var ctx = null;
  var state = {
    subTab: 'list', // 'list' | 'batches'
    meta: null,
    facets: {},
    items: [],
    total: 0,
    page: 1,
    pageSize: 20,
    totalPages: 1,
    loading: false,
    loaded: false,
    busy: false,
    error: '',
    filter: {
      kw: '',
      domain: 'all',
      c1: 'all',
      season: 'all',
      coFilter: 'all',
      sort: 'orders_desc',
      page: 1,
      pageSize: 20
    },
    reqSeq: 0,
    kwTimer: null,
    pickedFile: null,
    detailTierTab: 't1',
    detailData: null
  };

  function esc(s) { return ctx ? ctx.esc(s) : String(s == null ? '' : s); }
  function ico(n, cls) { return ctx ? ctx.ico(n, cls) : ''; }
  function fmtInt(n) { return Math.round(Number(n) || 0).toLocaleString('en-US'); }
  function fmtDec(n, d) {
    var v = Number(n);
    return Number.isFinite(v) ? v.toFixed(d != null ? d : 2) : '0';
  }

  function init(bridge) {
    ctx = bridge;
  }

  function setInitialSummary(wrap) {
    if (wrap && wrap.meta) {
      state.meta = Object.assign({}, state.meta || {}, wrap.meta);
    }
  }

  function getOnSaleCount() {
    return (state.meta && state.meta.stats && Number(state.meta.stats.onSale)) || 0;
  }

  function buildQuery(includePage) {
    var f = state.filter;
    var q = {};
    if (includePage) {
      q.page = f.page || 1;
      q.pageSize = f.pageSize || 20;
    }
    ['kw', 'domain', 'c1', 'season', 'coFilter', 'sort'].forEach(function (k) {
      var v = f[k];
      if (v !== undefined && v !== null && v !== '' && v !== 'all') q[k] = v;
    });
    return q;
  }

  function hasFilters() {
    var f = state.filter;
    return Boolean(
      (f.kw && f.kw.trim()) ||
      f.domain !== 'all' ||
      f.c1 !== 'all' ||
      f.season !== 'all' ||
      f.coFilter !== 'all'
    );
  }

  function resetFilters() {
    state.filter.kw = '';
    state.filter.domain = 'all';
    state.filter.c1 = 'all';
    state.filter.season = 'all';
    state.filter.coFilter = 'all';
    state.filter.sort = 'orders_desc';
    state.filter.page = 1;
  }

  function fetchList(opts) {
    if (!ctx || !ctx.hasApi()) {
      state.loading = false;
      state.loaded = true;
      if (ctx) ctx.render();
      return Promise.resolve(null);
    }
    var seq = ++state.reqSeq;
    state.loading = true;
    state.error = '';
    if (!opts || !opts.silentRender) ctx.render();
    return ctx.api.queryGghtRecoProducts(buildQuery(true)).then(function (res) {
      if (seq !== state.reqSeq) return res;
      state.loading = false;
      state.loaded = true;
      state.error = '';
      if (res.meta) state.meta = res.meta;
      state.facets = res.facets || {};
      state.items = Array.isArray(res.items) ? res.items : [];
      state.total = Number(res.total) || 0;
      state.page = Number(res.page) || 1;
      state.pageSize = Number(res.pageSize) || 20;
      state.totalPages = Number(res.totalPages) || 1;
      if (ctx && ctx.isGghtRecoNav()) ctx.render();
      return res;
    }).catch(function (err) {
      if (seq !== state.reqSeq) return null;
      state.loading = false;
      state.loaded = true;
      state.error = (err && err.message) || '加载海淘三档推荐数据失败';
      if (ctx && ctx.isGghtRecoNav()) ctx.render();
      return null;
    });
  }

  function renderTopLeft() {
    var batches = (state.meta && Array.isArray(state.meta.importBatches)) ? state.meta.importBatches.length : 0;
    return '<div class="adm-top-l">' +
      '<h1>海淘三档推荐</h1>' +
      '<span class="adm-top-sep"></span>' +
      '<div class="seg-group">' +
        '<button type="button" class="seg-btn' + (state.subTab !== 'batches' ? ' on' : '') + '" data-act="gght-sub-tab" data-v="list">推荐商品库 <span class="cnt tnum">' + fmtInt(getOnSaleCount()) + '</span></button>' +
        '<button type="button" class="seg-btn' + (state.subTab === 'batches' ? ' on' : '') + '" data-act="gght-sub-tab" data-v="batches">导入批次 <span class="cnt tnum">' + batches + '</span></button>' +
      '</div>' +
    '</div>';
  }

  function renderTopRight() {
    var canWrite = !(ctx && ctx.isViewer && ctx.isViewer());
    var filtered = hasFilters();
    return '<div class="adm-top-r">' +
      '<a class="btn btn-ghost btn-sm" href="../gght-reco/index.html" target="_blank" title="打开逛逛海淘移动端推荐原型（实时联动最新结果）">' + ico('external', 'sm') + ' 移动端原型</a>' +
      (canWrite
        ? '<button type="button" class="btn btn-ghost btn-sm" data-act="gght-recompute"' + (state.busy ? ' disabled' : '') + '>' + ico('refresh', 'sm') + (state.busy ? ' 计算中…' : ' 重算三档') + '</button>'
        : '') +
      (filtered
        ? '<button type="button" class="btn btn-ghost btn-sm" data-act="gght-export-filtered" title="仅导出当前筛选命中的商品">' + ico('download', 'sm') + ' 导出筛选 Excel (' + fmtInt(state.total) + ')</button>'
        : '') +
      '<button type="button" class="btn btn-ghost btn-sm" data-act="gght-export-all" title="按后台导出模板.xlsx 导出全部在售商品双工作表 3 档 Excel">' + ico('download', 'sm') + ' 导出 3 档 Excel</button>' +
      (canWrite
        ? '<button type="button" class="btn btn-primary btn-sm" data-act="gght-open-import">' + ico('upload', 'sm') + ' 导入订单数据</button>'
        : '') +
    '</div>';
  }

  function renderValidationStrip() {
    var m = state.meta || {};
    var v = m.validation;
    var ts = m.tierStats;
    var checksHtml = v
      ? '<div class="gght-val-pills">' +
          '<span class="tag ' + (v.passed ? 'tag-ok' : 'tag-danger') + '">' + (v.passed ? '✓ 6 项硬性校验全部通过' : '⚠ 校验发现异常') + '</span>' +
          '<span class="gght-val-chip">自推 <b>' + v.selfReco + '</b></span>' +
          '<span class="gght-val-chip">档内重复 <b>' + v.intraDup + '</b></span>' +
          '<span class="gght-val-chip">3档与1/2档重复 <b>' + v.t3Overlap + '</b></span>' +
          '<span class="gght-val-chip">下架 <b>' + v.offShelf + '</b></span>' +
          '<span class="gght-val-chip">跨性别 <b>' + v.genderCross + '</b></span>' +
          '<span class="gght-val-chip">夏冬冲突 <b>' + v.seasonConflict + '</b></span>' +
          (ts && ts.elapsedMs ? '<span class="pg-m tnum">重算耗时 ' + (ts.elapsedMs / 1000).toFixed(2) + 's · ' + esc(m.recomputedAt || '') + '</span>' : '') +
        '</div>'
      : '<div class="pg-m">正在加载引擎校验状态…</div>';

    return '<div class="raw-meta-bar">' +
      '<div class="raw-meta-main">' +
        '<span class="tag tag-purple">3 档推荐引擎 · 每档上限 16</span>' +
        '<span class="raw-meta-desc">' + esc(m.dataSource || '预置基线订单与商品共购图谱') + '</span>' +
      '</div>' +
      '<div class="raw-meta-details">' + checksHtml + '</div>' +
    '</div>';
  }

  function renderKpis() {
    var m = state.meta || {};
    var st = m.stats || {};
    var ts = m.tierStats || {};
    var t1 = ts.t1 || {};
    var t2 = ts.t2 || {};
    var t3 = ts.t3 || {};
    return '<div class="kpi-strip">' +
      '<div class="kpi-cell"><div class="k-lbl">可推荐在售商品</div><div class="k-val tnum">' + fmtInt(st.onSale) + '</div><div class="k-sub tnum">目录截至 ' + esc(m.catalogDate || '—') + ' · 含图 ' + fmtInt(st.withImg) + ' 款</div></div>' +
      '<div class="kpi-cell"><div class="k-lbl">累计去重订单 / 共购对</div><div class="k-val tnum">' + fmtInt(st.orders) + '</div><div class="k-sub tnum">订单行 ' + fmtInt(st.rows) + ' · 共购 ≥2 单对 ' + fmtInt(st.pairsGe2) + '</div></div>' +
      '<div class="kpi-cell"><div class="k-lbl">1档搭配 / 2档相似覆盖</div><div class="k-val tnum">' + (t1.full16Pct != null ? fmtDec(t1.full16Pct, 1) + '%' : '—') + ' <span style="font-size:13px;font-weight:500;color:var(--ink-3)">/</span> <span style="font-size:16px">' + (t2.avgCount != null ? '均 ' + fmtDec(t2.avgCount, 1) : '—') + '</span></div><div class="k-sub tnum">1档共购位 ' + fmtInt(t1.coSlots) + ' · 2档满16 ' + fmtInt(t2.full16) + ' 款（空 ' + fmtInt(t2.empty) + '）</div></div>' +
      '<div class="kpi-cell"><div class="k-lbl">3档首页推荐（上限 16）</div><div class="k-val tnum" style="color:var(--ok)">' + (t3.full16Pct != null ? fmtDec(t3.full16Pct, 1) + '%' : '—') + '</div><div class="k-sub tnum">满16款 ' + fmtInt(t3.full16) + ' · 第1位自身置顶 · 2-16位零重叠</div></div>' +
    '</div>';
  }

  function renderSelect(attrKey, curVal, allLabel, list) {
    return '<select class="sel" data-gght-filter="' + esc(attrKey) + '">' +
      '<option value="all"' + (curVal === 'all' ? ' selected' : '') + '>' + esc(allLabel) + '</option>' +
      (list || []).map(function (it) {
        var val = String(it.value);
        var lbl = (it.label || val) + ' (' + fmtInt(it.count) + ')';
        return '<option value="' + esc(val) + '"' + (String(curVal) === val ? ' selected' : '') + '>' + esc(lbl) + '</option>';
      }).join('') +
    '</select>';
  }

  function renderPager() {
    if (!state.total) return '';
    var cur = Math.max(1, state.page);
    var tp = Math.max(1, state.totalPages);
    var start = (cur - 1) * state.pageSize + 1;
    var end = start + state.items.length - 1;
    return '<div class="wn-pager">' +
      '<span class="tnum">当前显示 ' + fmtInt(start) + ' - ' + fmtInt(end) + ' 款，共 ' + fmtInt(state.total) + ' 款 · 第 ' + cur + ' / ' + tp + ' 页</span>' +
      '<div class="wn-pager-btns">' +
        '<button type="button" class="btn btn-ghost btn-xs" data-act="gght-page" data-v="1"' + (cur <= 1 || state.loading ? ' disabled' : '') + '>首页</button>' +
        '<button type="button" class="btn btn-ghost btn-xs" data-act="gght-page" data-v="' + Math.max(1, cur - 1) + '"' + (cur <= 1 || state.loading ? ' disabled' : '') + '>上一页</button>' +
        '<button type="button" class="btn btn-ghost btn-xs" data-act="gght-page" data-v="' + Math.min(tp, cur + 1) + '"' + (cur >= tp || state.loading ? ' disabled' : '') + '>下一页</button>' +
        '<button type="button" class="btn btn-ghost btn-xs" data-act="gght-page" data-v="' + tp + '"' + (cur >= tp || state.loading ? ' disabled' : '') + '>末页</button>' +
      '</div>' +
    '</div>';
  }

  function renderProductsTableCard() {
    var f = state.filter;
    var fc = state.facets || {};

    var filterBar = '<div class="raw-filter-bar">' +
      ctx.renderSearchBox('gght_reco_kw', f.kw || '', '搜索商品 ID / 标题 / 分类…', 250) +
      renderSelect('domain', f.domain, '全部人群域', fc.domains) +
      renderSelect('c1', f.c1, '全部一级分类', fc.c1s) +
      renderSelect('season', f.season, '全部季节', fc.seasons) +
      '<select class="sel" data-gght-filter="coFilter">' +
        '<option value="all"' + (f.coFilter === 'all' ? ' selected' : '') + '>全部共购/覆盖</option>' +
        '<option value="has_co"' + (f.coFilter === 'has_co' ? ' selected' : '') + '>含真实同单共购 (≥2单)</option>' +
        '<option value="cold"' + (f.coFilter === 'cold' ? ' selected' : '') + '>冷启动（0 共购全补位）</option>' +
        '<option value="t2_empty"' + (f.coFilter === 't2_empty' ? ' selected' : '') + '>2档相似为空</option>' +
      '</select>' +
      '<select class="sel" data-gght-filter="sort">' +
        '<option value="orders_desc"' + (f.sort === 'orders_desc' ? ' selected' : '') + '>按订单数 ↓（导出默认）</option>' +
        '<option value="co_desc"' + (f.sort === 'co_desc' ? ' selected' : '') + '>按 1档共购数 ↓</option>' +
        '<option value="price_desc"' + (f.sort === 'price_desc' ? ' selected' : '') + '>按参考价 ↓</option>' +
        '<option value="price_asc"' + (f.sort === 'price_asc' ? ' selected' : '') + '>按参考价 ↑</option>' +
        '<option value="t2_asc"' + (f.sort === 't2_asc' ? ' selected' : '') + '>按 2档个数 ↑</option>' +
      '</select>' +
      '<select class="sel" data-gght-filter="pageSize">' +
        [10, 20, 50, 100].map(function (n) {
          return '<option value="' + n + '"' + (Number(f.pageSize) === n ? ' selected' : '') + '>' + n + ' 条/页</option>';
        }).join('') +
      '</select>' +
      (hasFilters() ? '<button type="button" class="btn btn-subtle btn-xs" data-act="gght-clear-filters">重置筛选</button>' : '') +
    '</div>';

    var body;
    if (state.loading && !state.items.length) {
      body = '<div class="pg-tbl-wrap"><table class="pg-tbl"><thead><tr><th>商品信息</th><th>人群 / 角色 / 季节</th><th>参考价 / 口径</th><th>订单数</th><th>1档 · 中段搭配</th><th>2档 · 底部相似</th><th>3档 · 首页推荐</th><th>操作</th></tr></thead><tbody>' +
        ctx.renderTableSkeleton(8, 6, false) +
      '</tbody></table></div>';
    } else if (state.error) {
      body = '<div class="card-bd"><div class="empty-state"><h3>加载失败</h3><p>' + esc(state.error) + '</p><button type="button" class="btn btn-primary btn-sm" data-act="gght-refresh">重试</button></div></div>';
    } else if (!state.items.length) {
      body = '<div class="card-bd"><div class="empty-state"><h3>暂无匹配商品</h3><p>请放宽筛选条件或导入订单数据。</p></div></div>';
    } else {
      body = '<div class="pg-tbl-wrap"><table class="pg-tbl pg-tbl-sticky-ops' + (state.loading ? ' is-loading' : '') + '">' +
        '<thead><tr><th>商品信息</th><th>人群 / 角色 / 季节</th><th>参考价 / 口径</th><th>订单数</th><th>1档 · 中段搭配</th><th>2档 · 底部相似</th><th>3档 · 首页推荐</th><th>操作</th></tr></thead>' +
        '<tbody>' +
          state.items.map(function (p) {
            var catPath = [p.c1, p.c2, p.c3].filter(Boolean).join(' / ');
            var coBadge = p.t1Co > 0
              ? '<span class="tag tag-ok tnum">共购 ' + p.t1Co + '</span>'
              : '<span class="tag tag-warn">全补位</span>';
            var t2Cls = p.t2Count >= 16 ? 'tag-blue' : (p.t2Count > 0 ? 'tag-gray' : 'tag-danger');
            return '<tr class="ord-row-click" data-act="gght-view-detail" data-pid="' + esc(p.id) + '">' +
              '<td>' +
                '<div class="raw-prod-cell">' +
                  (p.img ? '<img class="raw-thumb" src="' + esc(p.img) + '" alt="" loading="lazy">' : '<div class="raw-thumb raw-thumb-empty">无图</div>') +
                  '<div class="raw-prod-txt">' +
                    '<div class="raw-prod-title" title="' + esc(p.name) + '">' + esc(p.name) + '</div>' +
                    '<div class="pg-m tnum">#' + esc(p.id) + (catPath ? ' · ' + esc(catPath) : '') + '</div>' +
                  '</div>' +
                '</div>' +
              '</td>' +
              '<td>' +
                '<div class="raw-tag-wrap">' +
                  '<span class="tag tag-gray">' + esc(p.domainLabel) + '</span>' +
                  '<span class="tag tag-purple">' + esc(p.roleLabel) + '</span>' +
                  (p.season !== 'none' ? '<span class="tag ' + (p.season === 'summer' ? 'tag-warn' : 'tag-blue') + '">' + esc(p.seasonLabel) + '</span>' : '') +
                '</div>' +
              '</td>' +
              '<td class="tnum"><b>NT$' + fmtInt(p.price) + '</b><div class="pg-m" style="max-width:155px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="' + esc(p.priceSrc) + '">' + esc(p.priceSrc) + '</div></td>' +
              '<td class="tnum"><b>' + fmtInt(p.orders) + '</b></td>' +
              '<td class="tnum"><b>' + p.t1Count + '</b> / 16 <div style="margin-top:3px">' + coBadge + '</div></td>' +
              '<td class="tnum"><span class="tag ' + t2Cls + '">' + p.t2Count + ' / 16</span></td>' +
              '<td class="tnum"><span class="tag tag-ok">' + p.t3Count + ' / 16</span></td>' +
              '<td style="white-space:nowrap">' +
                '<button type="button" class="btn btn-subtle btn-xs" data-act="gght-view-detail" data-pid="' + esc(p.id) + '">三档明细</button>' +
                '<a class="btn btn-subtle btn-xs" href="../gght-reco/product.html?id=' + encodeURIComponent(p.id) + '" target="_blank" data-gght-stop="1" title="在移动端原型中打开此商品">原型 ↗</a>' +
              '</td>' +
            '</tr>';
          }).join('') +
        '</tbody></table></div>' +
        renderPager();
    }

    return '<div class="card">' +
      '<div class="card-hd">' +
        '<h2>商品三档推荐列表 <span class="sub tnum">' + fmtInt(state.total) + ' 款</span></h2>' +
        (state.loading ? '<span class="tag tag-gray">加载中…</span>' : '<span class="pg-m">点击任意商品查看 1/2/3 档完整 16 条推荐明细与推荐理由</span>') +
      '</div>' +
      filterBar +
      body +
    '</div>';
  }

  function renderBatchesCard() {
    var batches = (state.meta && Array.isArray(state.meta.importBatches)) ? state.meta.importBatches : [];
    var modeMap = { baseline: '预置基线', merge: '追加合并', replace: '全量重建' };
    return '<div class="card">' +
      '<div class="card-hd"><h2>订单导入与推荐重算批次 <span class="sub tnum">' + batches.length + ' 次</span></h2></div>' +
      (!batches.length
        ? '<div class="card-bd"><div class="pg-m" style="text-align:center;padding:24px 0">暂无导入记录</div></div>'
        : '<div class="pg-tbl-wrap"><table class="pg-tbl">' +
            '<thead><tr><th>文件 / 来源</th><th>导入模式</th><th>订单行 / 去重单</th><th>商品变动</th><th>数据周期</th><th>结果在售池</th><th>导入时间</th></tr></thead>' +
            '<tbody>' +
              batches.map(function (b) {
                var cls = b.mode === 'replace' ? 'tag-pink' : (b.mode === 'merge' ? 'tag-ok' : 'tag-gray');
                var chg = b.mode === 'baseline'
                  ? '基线初始化'
                  : ('新增 ' + fmtInt(b.addedProducts) + ' · 更新 ' + fmtInt(b.updatedProducts) + (b.removedOffShelf ? ' · 剔除下架 ' + fmtInt(b.removedOffShelf) : ''));
                return '<tr>' +
                  '<td><b>' + esc(b.fileName || '—') + '</b></td>' +
                  '<td><span class="tag ' + cls + '">' + esc(modeMap[b.mode] || b.mode) + '</span></td>' +
                  '<td class="tnum">' + fmtInt(b.rowCount) + ' 行 / <b>' + fmtInt(b.orderCount) + '</b> 单</td>' +
                  '<td class="pg-m tnum">' + esc(chg) + '</td>' +
                  '<td class="pg-m tnum">' + esc(b.dateRange || '—') + '</td>' +
                  '<td class="tnum"><b>' + fmtInt(b.onSaleAfter) + '</b> 款</td>' +
                  '<td class="pg-m tnum" style="white-space:nowrap">' + esc(b.importedAt || '—') + '</td>' +
                '</tr>';
              }).join('') +
            '</tbody></table></div>') +
    '</div>';
  }

  function renderView() {
    if (!ctx || !ctx.hasApi()) {
      return '<div class="empty-state"><h3>海淘三档推荐需连接后端服务</h3><p>运行 <code>npm start</code> 后即可导入订单、重算三档推荐并导出双工作表 Excel。</p></div>';
    }
    if (!state.loaded && !state.loading) {
      setTimeout(function () { fetchList({ silentRender: true }); }, 0);
    }
    return '<div class="stack">' +
      renderValidationStrip() +
      renderKpis() +
      (state.subTab === 'batches' ? renderBatchesCard() : renderProductsTableCard()) +
    '</div>';
  }

  /* ---------- 单品三档明细抽屉 ---------- */
  function renderTierListTable(list, tierKey, note) {
    var idsCsv = list.map(function (x) { return x.id; }).join(',');
    var detailTxt = list.map(function (x, i) {
      return (i + 1) + '. ' + x.id + ' ' + x.name + ' $' + Math.round(x.price || 0) + '｜' + x.excelReason;
    }).join('\n');

    return '<div style="margin-bottom:10px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">' +
        '<div class="pg-m">共 <b class="tnum">' + list.length + '</b> / 16 条' + (note ? ' · ' + esc(note) : '') + '</div>' +
        '<div style="display:flex;gap:6px">' +
          '<button type="button" class="btn btn-ghost btn-xs" data-act="copy-text" data-copy="' + esc(idsCsv) + '">' + ico('copy', 'sm') + ' 复制 ID 列表</button>' +
          '<button type="button" class="btn btn-ghost btn-xs" data-act="copy-text" data-copy="' + esc(detailTxt) + '">' + ico('fileText', 'sm') + ' 复制导出明细文本</button>' +
        '</div>' +
      '</div>' +
      (!list.length
        ? '<div class="empty-state" style="padding:24px"><h3>该档位暂无候选</h3><p>按规则绝不拿无关全站热销硬填。</p></div>'
        : '<div class="pg-tbl-wrap"><table class="pg-tbl">' +
            '<thead><tr><th style="width:42px">#</th><th>推荐商品</th><th>人群 / 角色</th><th>参考价</th><th>推荐理由（Excel 口径）</th></tr></thead>' +
            '<tbody>' +
              list.map(function (it, idx) {
                var rCls = it.reason === '同单共购' ? 'tag-ok'
                  : (it.reason === '搭配补位' ? 'tag-warn'
                  : (it.reason === '同类替代' ? 'tag-blue'
                  : (it.reason === '当前商品' ? 'tag-pink' : 'tag-purple')));
                return '<tr>' +
                  '<td class="tnum pg-m">' + (idx + 1) + '</td>' +
                  '<td><div class="raw-prod-cell">' +
                    (it.img ? '<img class="raw-thumb sm" src="' + esc(it.img) + '" alt="" loading="lazy">' : '<div class="raw-thumb sm raw-thumb-empty">无图</div>') +
                    '<div class="raw-prod-txt">' +
                      '<div class="raw-prod-title">' + esc(it.name) + '</div>' +
                      '<div class="pg-m tnum">#' + esc(it.id) + ' · ' + esc([it.c1, it.c2, it.c3].filter(Boolean).join('/')) + '</div>' +
                    '</div>' +
                  '</div></td>' +
                  '<td><span class="tag tag-gray">' + esc(it.domainLabel) + '</span> <span class="pg-m">' + esc(it.roleLabel) + '</span></td>' +
                  '<td class="tnum"><b>NT$' + fmtInt(it.price) + '</b></td>' +
                  '<td><span class="tag ' + rCls + '">' + esc(it.excelReason) + '</span></td>' +
                '</tr>';
              }).join('') +
            '</tbody></table></div>');
  }

  function renderDetailDrawerHtml() {
    var d = state.detailData;
    if (!d || !d.product) return '';
    var p = d.product;
    var r = d.reco || {};
    var tab = state.detailTierTab || 't1';
    var t1 = r.tier1 || [];
    var t2 = r.tier2 || [];
    var t3 = r.tier3 || [];

    var activeHtml = tab === 't2'
      ? renderTierListTable(t2, 't2', r.bottomNote)
      : (tab === 't3'
        ? renderTierListTable(t3, 't3', '第 1 位固定源商品自身，第 2–16 位严格排除自身及 1/2 档')
        : renderTierListTable(t1, 't1', '真实同单共购 ' + (r.midCo || 0) + ' 个，合格共购候选 ' + (r.midCand || 0) + ' 个'));

    return '<div class="drawer-hd">' +
      '<h3>三档推荐明细 <button type="button" class="dp-code" data-act="copy-text" data-copy="' + esc(p.id) + '">#' + esc(p.id) + '</button></h3>' +
      '<button class="modal-close" data-act="close-modal">×</button>' +
    '</div>' +
    '<div class="drawer-bd">' +
      '<div class="raw-detail-hero">' +
        (p.img ? '<img class="raw-hero-img" src="' + esc(p.img) + '" alt="">' : '<div class="raw-hero-img raw-thumb-empty">暂无图</div>') +
        '<div class="raw-hero-meta">' +
          '<div class="raw-tag-wrap">' +
            '<span class="tag tag-gray">' + esc(p.domainLabel) + '</span>' +
            '<span class="tag tag-purple">' + esc(p.roleLabel) + '</span>' +
            '<span class="tag tag-blue">' + esc(p.seasonLabel) + '</span>' +
            '<span class="tag tag-pink tnum">订单数 ' + fmtInt(p.orders) + '</span>' +
          '</div>' +
          '<h4>' + esc(p.name) + '</h4>' +
          '<div class="pg-m tnum">NT$' + fmtInt(p.price) + '（' + esc(p.priceSrc) + '） · ' + esc([p.c1, p.c2, p.c3].filter(Boolean).join(' / ') || '未分类') + '</div>' +
          '<div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">' +
            '<a class="btn btn-primary btn-xs" href="../gght-reco/product.html?id=' + encodeURIComponent(p.id) + '" target="_blank">' + ico('external', 'sm') + ' 移动端详情页原型</a>' +
            '<a class="btn btn-ghost btn-xs" href="../gght-reco/home.html?from=' + encodeURIComponent(p.id) + '" target="_blank">' + ico('external', 'sm') + ' 移动端首页承接</a>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="seg-group" style="margin-bottom:12px">' +
        '<button type="button" class="seg-btn' + (tab === 't1' ? ' on' : '') + '" data-act="gght-detail-tab" data-v="t1">1档 · 中段搭配 <span class="cnt tnum">' + t1.length + '</span></button>' +
        '<button type="button" class="seg-btn' + (tab === 't2' ? ' on' : '') + '" data-act="gght-detail-tab" data-v="t2">2档 · 底部相似 <span class="cnt tnum">' + t2.length + '</span></button>' +
        '<button type="button" class="seg-btn' + (tab === 't3' ? ' on' : '') + '" data-act="gght-detail-tab" data-v="t3">3档 · 首页推荐 <span class="cnt tnum">' + t3.length + '</span></button>' +
      '</div>' +
      activeHtml +
    '</div>' +
    '<div class="drawer-ft"><span></span><button type="button" class="btn btn-primary btn-sm" data-act="close-modal">关闭</button></div>';
  }

  function openDetailDrawer(pid) {
    if (!ctx || !ctx.hasApi()) return;
    state.detailTierTab = 't1';
    state.detailData = null;
    ctx.openDrawer(
      '<div class="drawer-hd"><h3>三档推荐明细 <span class="dp-code">#' + esc(pid) + '</span></h3><button class="modal-close" data-act="close-modal">×</button></div>' +
      '<div class="drawer-bd"><div class="pg-m" style="padding:36px;text-align:center">正在加载商品三档明细…</div></div>',
      { wide: true }
    );
    ctx.api.getGghtRecoProduct(pid).then(function (res) {
      if (!res || !res.product) {
        ctx.closeModal();
        ctx.toast('未找到商品 #' + pid);
        return;
      }
      state.detailData = res;
      ctx.openDrawer(renderDetailDrawerHtml(), { wide: true });
    }).catch(function (err) {
      ctx.closeModal();
      ctx.toast('加载失败：' + (err && err.message ? err.message : '请求异常'));
    });
  }

  /* ---------- 导入订单数据弹窗 ---------- */
  function openImportModal() {
    state.pickedFile = null;
    ctx.openModal(
      '<div class="modal-hd"><h3>' + ico('upload') + ' 导入订单数据并重算三档推荐</h3><button class="modal-close" data-act="close-modal">×</button></div>' +
      '<div class="modal-bd stack" style="gap:12px">' +
        '<div class="pg-m">支持上传 <code>.xlsx</code>（如《有效订单明细表.xlsx》《商品销售明细表.xlsx》）、<code>.csv</code> 或 <code>.json</code>（支持平铺订单明细与 <code>wnsys</code> 原始订单 <code>sku_infos</code>）。系统自动按「数量×下单价格」取中位数参考价、剔除已下架商品并重算全部 3 档推荐与 6 项硬性校验。</div>' +
        '<div class="raw-upload-drop">' +
          '<input type="file" id="gght_order_file" accept=".xlsx,.csv,.json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,application/json">' +
          '<div class="raw-upload-hint">支持最大 80 MB 订单明细表直接上传</div>' +
          '<div id="gght_order_file_info" class="pg-m" style="margin-top:6px">尚未选择文件</div>' +
        '</div>' +
        '<div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap">' +
          '<label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer"><input type="radio" name="gght_imp_mode" value="merge" checked> 追加合并到当前在售与共购基线（推荐）</label>' +
          '<label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer"><input type="radio" name="gght_imp_mode" value="replace"> 仅以本次订单全量重建</label>' +
        '</div>' +
        '<div style="padding:10px 12px;border-radius:8px;background:var(--surface-subtle);border:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">' +
          '<div><div style="font-size:12.5px;font-weight:600">或从后台「原始数据 → 原始订单」直接同步</div><div class="pg-m">自动拆解已入库原始订单的 sku_infos 并关联产品监测/广告成效分类</div></div>' +
          '<button type="button" class="btn btn-ghost btn-xs" id="gght_sync_raw_btn" data-act="gght-import-from-raw">' + ico('refresh', 'sm') + ' 同步原始订单</button>' +
        '</div>' +
      '</div>' +
      '<div class="modal-ft" style="justify-content:space-between">' +
        '<button type="button" class="btn btn-subtle btn-sm" data-act="gght-reset-baseline">' + ico('rotateCcw', 'sm') + ' 恢复预置基线</button>' +
        '<div style="display:flex;gap:8px">' +
          '<button type="button" class="btn btn-ghost btn-sm" data-act="close-modal">取消</button>' +
          '<button type="button" class="btn btn-primary btn-sm" id="gght_import_submit" data-act="gght-submit-import" disabled>上传并重算</button>' +
        '</div>' +
      '</div>',
      { wide: false }
    );
  }

  function selectedImportMode() {
    var el = document.querySelector('input[name="gght_imp_mode"]:checked');
    return el ? el.value : 'merge';
  }

  function submitOrderFileImport() {
    if (!state.pickedFile || !ctx || !ctx.hasApi()) return;
    var btn = document.getElementById('gght_import_submit');
    var info = document.getElementById('gght_order_file_info');
    if (btn) { btn.disabled = true; btn.textContent = '上传并重算中…'; }
    if (info) info.textContent = '正在解析订单文件并重算全部三档推荐，大文件请耐心等待数秒…';
    state.busy = true;
    ctx.api.importGghtRecoFile(state.pickedFile, selectedImportMode()).then(function (res) {
      state.busy = false;
      if (res && res.summary && res.summary.meta) state.meta = res.summary.meta;
      ctx.closeModal();
      var b = res && res.batch ? res.batch : {};
      ctx.toast('导入成功：' + fmtInt(b.rowCount) + ' 行 / ' + fmtInt(b.orderCount) + ' 单，当前在售 ' + fmtInt(b.onSaleAfter) + ' 款');
      state.filter.page = 1;
      fetchList({ silentRender: false });
    }).catch(function (err) {
      state.busy = false;
      if (btn) { btn.disabled = false; btn.textContent = '上传并重算'; }
      if (info) info.innerHTML = '<span style="color:var(--danger)">导入失败：' + esc(err && err.message ? err.message : '请求异常') + '</span>';
      ctx.toast('导入失败：' + (err && err.message ? err.message : '请求异常'));
    });
  }

  function triggerExport(filteredOnly) {
    if (!ctx || !ctx.hasApi()) return;
    var q = filteredOnly ? buildQuery(false) : {};
    var url = ctx.api.getGghtRecoExportUrl(q);
    ctx.toast(filteredOnly ? '正在按模板生成筛选后的 3 档 Excel…' : '正在按模板生成全量 3 档 Excel（约需 3–5 秒）…');
    var a = document.createElement('a');
    a.href = url;
    a.download = '';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { a.remove(); }, 200);
  }

  /* ---------- 事件委托 ---------- */
  function handleClick(act, el, e) {
    if (e && e.target && e.target.closest && e.target.closest('[data-gght-stop="1"]')) {
      return true;
    }
    switch (act) {
      case 'gght-sub-tab':
        state.subTab = el.getAttribute('data-v') === 'batches' ? 'batches' : 'list';
        if (ctx) ctx.render();
        return true;
      case 'gght-refresh':
        fetchList({ silentRender: false });
        return true;
      case 'gght-clear-filters':
        resetFilters();
        fetchList({ silentRender: false });
        return true;
      case 'gght-page':
        state.filter.page = Math.max(1, parseInt(el.getAttribute('data-v'), 10) || 1);
        fetchList({ silentRender: false });
        window.scrollTo(0, 0);
        return true;
      case 'gght-view-detail': {
        var pid = el.getAttribute('data-pid');
        if (pid) openDetailDrawer(pid);
        return true;
      }
      case 'gght-detail-tab':
        state.detailTierTab = el.getAttribute('data-v') || 't1';
        if (state.detailData) ctx.openDrawer(renderDetailDrawerHtml(), { wide: true });
        return true;
      case 'gght-open-import':
        openImportModal();
        return true;
      case 'gght-submit-import':
        submitOrderFileImport();
        return true;
      case 'gght-import-from-raw': {
        var sbtn = document.getElementById('gght_sync_raw_btn');
        if (sbtn) { sbtn.disabled = true; sbtn.textContent = '同步重算中…'; }
        state.busy = true;
        ctx.api.importGghtRecoFromRaw(selectedImportMode()).then(function (res) {
          state.busy = false;
          if (res && res.summary && res.summary.meta) state.meta = res.summary.meta;
          ctx.closeModal();
          var b = res && res.batch ? res.batch : {};
          ctx.toast('已同步原始订单 ' + fmtInt(b.rowCount) + ' 行 / ' + fmtInt(b.orderCount) + ' 单并完成重算');
          state.filter.page = 1;
          fetchList({ silentRender: false });
        }).catch(function (err) {
          state.busy = false;
          if (sbtn) { sbtn.disabled = false; sbtn.textContent = '同步原始订单'; }
          ctx.toast('同步失败：' + (err && err.message ? err.message : '请求异常'));
        });
        return true;
      }
      case 'gght-recompute':
        if (state.busy) return true;
        state.busy = true;
        ctx.render();
        ctx.toast('正在全量重算三档推荐并执行 6 项硬性校验…');
        ctx.api.recomputeGghtReco().then(function (res) {
          state.busy = false;
          if (res && res.summary && res.summary.meta) state.meta = res.summary.meta;
          ctx.toast('全量重算完成，6 项硬性校验' + (state.meta && state.meta.validation && state.meta.validation.passed ? '全部通过' : '请检查'));
          fetchList({ silentRender: false });
        }).catch(function (err) {
          state.busy = false;
          ctx.render();
          ctx.toast('重算失败：' + (err && err.message ? err.message : '请求异常'));
        });
        return true;
      case 'gght-reset-baseline':
        if (state.busy) return true;
        state.busy = true;
        ctx.toast('正在恢复 15,096 款预置基线…');
        ctx.api.resetGghtReco().then(function (res) {
          state.busy = false;
          if (res && res.summary && res.summary.meta) state.meta = res.summary.meta;
          ctx.closeModal();
          resetFilters();
          ctx.toast('已恢复预置基线并完成三档重算');
          fetchList({ silentRender: false });
        }).catch(function (err) {
          state.busy = false;
          ctx.toast('恢复失败：' + (err && err.message ? err.message : '请求异常'));
        });
        return true;
      case 'gght-export-all':
        triggerExport(false);
        return true;
      case 'gght-export-filtered':
        triggerExport(true);
        return true;
      default:
        return false;
    }
  }

  function handleSearchInput(t, immediate) {
    if (!t || t.id !== 'gght_reco_kw') return false;
    state.filter.kw = t.value;
    state.filter.page = 1;
    if (state.kwTimer) { clearTimeout(state.kwTimer); state.kwTimer = null; }
    var run = function () {
      state.kwTimer = null;
      var cur = document.getElementById('gght_reco_kw');
      var wasFocused = !!(cur && document.activeElement === cur);
      var s1 = null, s2 = null;
      if (cur) {
        state.filter.kw = cur.value;
        try { s1 = cur.selectionStart; s2 = cur.selectionEnd; } catch (e) {}
      }
      fetchList({ silentRender: true }).then(function () {
        if (!wasFocused) return;
        var next = document.getElementById('gght_reco_kw');
        if (next) {
          next.focus();
          if (s1 != null && s2 != null) {
            try { next.setSelectionRange(s1, s2); } catch (e) {}
          }
        }
      });
    };
    if (immediate) run();
    else state.kwTimer = setTimeout(run, 260);
    return true;
  }

  function handleClearSearch(targetId) {
    if (targetId !== 'gght_reco_kw') return false;
    state.filter.kw = '';
    state.filter.page = 1;
    fetchList({ silentRender: false });
    return true;
  }

  function handleChange(t) {
    if (!t) return false;
    if (t.id === 'gght_order_file') {
      var file = t.files && t.files[0];
      state.pickedFile = file || null;
      var info = document.getElementById('gght_order_file_info');
      var btn = document.getElementById('gght_import_submit');
      if (file) {
        var mb = (file.size / 1024 / 1024).toFixed(2);
        if (info) info.innerHTML = '<span style="color:var(--ok);font-weight:600">✓ 已选择：' + esc(file.name) + '（' + mb + ' MB）</span>';
        if (btn) btn.disabled = false;
      } else {
        if (info) info.textContent = '尚未选择文件';
        if (btn) btn.disabled = true;
      }
      return true;
    }
    if (t.hasAttribute && t.hasAttribute('data-gght-filter')) {
      var fk = t.getAttribute('data-gght-filter');
      state.filter[fk] = fk === 'pageSize' ? (parseInt(t.value, 10) || 20) : t.value;
      state.filter.page = 1;
      fetchList({ silentRender: false });
      return true;
    }
    return false;
  }

  window.GG_GGHT_RECO = {
    init: init,
    setInitialSummary: setInitialSummary,
    getOnSaleCount: getOnSaleCount,
    fetchList: fetchList,
    renderTopLeft: renderTopLeft,
    renderTopRight: renderTopRight,
    renderView: renderView,
    handleClick: handleClick,
    handleSearchInput: handleSearchInput,
    handleClearSearch: handleClearSearch,
    handleChange: handleChange
  };
})();
