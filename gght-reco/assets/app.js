(function () {
  'use strict';

  var REASON_CLASS = {
    '同单共购': 'r-co',
    '搭配补位': 'r-pair',
    '同类替代': 'r-sim',
    '同品类热销': 'r-hot',
    '之前浏览同类': 'r-hist',
    '相邻品类': 'r-adj'
  };

  var SAMPLE_DESC = {
    '298439': { label: '冷启动 · 搭配补位 + 线上对照', desc: '女装上衣，无 ≥ 2 单共购伙伴；中段全部走搭配补位，页面底部附线上现状快照对照。' },
    '363475': { label: '强共购 · 真实同单共购', desc: '女装背心，中段高比例来自真实同单共购；底部同类价格按阶梯放宽。' },
    '426359': { label: '非女装对照 · 美妆面膜', desc: '美妆品类，检验中段与底部严格留在美妆域内，不混入无关热销。' },
    '340471': { label: '分类三为空 · 家居香薰', desc: '家居「生活雜物」，分类三为空，底部依赖标题双字相近度匹配相似香薰/香氛。' },
    '253652': { label: '鞋类搭配 · 女鞋', desc: '女士休闲鞋，检验女鞋的互补搭配角色与首页女装域承接。' }
  };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function fetchJson(url) {
    return fetch(url, { cache: 'no-store' }).then(function (resp) {
      return resp.json().then(function (data) {
        if (!resp.ok) throw new Error((data && data.error) || ('HTTP ' + resp.status));
        return data;
      });
    });
  }

  var NO_IMG_HTML = '<div class="no-img-box"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 15l-5-5-6 6-2-2-5 5"/></svg><span>暂无图片</span></div>';

  window.GGHT_IMG_ERR = function (el) {
    if (el && el.parentNode) el.parentNode.innerHTML = NO_IMG_HTML;
  };

  function imgHtml(src, alt) {
    if (!src) return NO_IMG_HTML;
    return '<img src="' + esc(src) + '" alt="' + esc(alt) + '" loading="lazy" onerror="this.onerror=null;window.GGHT_IMG_ERR(this)" />';
  }

  function formatBadgeText(item) {
    if (item.reason === '同单共购' && item.co >= 2) {
      return '同单共购 · 共购 ' + item.co + ' 单';
    }
    if (item.excelReason) {
      return item.excelReason.replace(/^首页·/, '');
    }
    return item.reason || '推荐';
  }

  function legendHtml() {
    return (
      '<div class="legend-wrap reason-only">' +
        '<div class="legend-card">' +
          '<div class="legend-head"><strong>推荐理由</strong>（实时联动后台三档推荐引擎）</div>' +
          '<div class="legend-list">' +
            '<div class="legend-item"><span class="r-badge r-co">同单共购</span><span>同一订单里一起买过，且共购 ≥ 2 单</span></div>' +
            '<div class="legend-item"><span class="r-badge r-pair">搭配补位</span><span>同单不足时，按品类/二跳共购规则补上</span></div>' +
            '<div class="legend-item"><span class="r-badge r-sim">同类替代</span><span>同类、价格接近的替代款</span></div>' +
            '<div class="legend-item"><span class="r-badge r-hot">同品类热销</span><span>同品类里订单数较高的款</span></div>' +
            '<div class="legend-item"><span class="r-badge r-hist">之前浏览同类</span><span>连续浏览时保留的前一件同类</span></div>' +
            '<div class="legend-item"><span class="r-badge r-adj">相邻品类</span><span>第一、二屏之后放宽到的相邻品类</span></div>' +
          '</div>' +
        '</div>' +
      '</div>'
    );
  }

  function getHist() {
    try {
      var raw = sessionStorage.getItem('gght_hist');
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr.map(String) : [];
    } catch (e) { return []; }
  }

  function pushHist(id) {
    if (!id) return;
    id = String(id);
    var hist = getHist().filter(function (x) { return x !== id; });
    hist.push(id);
    if (hist.length > 8) hist = hist.slice(hist.length - 8);
    try { sessionStorage.setItem('gght_hist', JSON.stringify(hist)); } catch (e) {}
  }

  function initReasonToggle() {
    var sw = document.getElementById('reason-switch');
    if (!sw) return;
    var show = true;
    try {
      if (sessionStorage.getItem('gght_show_reasons') === '0') show = false;
    } catch (e) {}
    sw.checked = show;
    document.body.classList.toggle('hide-reasons', !show);
    sw.addEventListener('change', function () {
      var on = sw.checked;
      document.body.classList.toggle('hide-reasons', !on);
      try { sessionStorage.setItem('gght_show_reasons', on ? '1' : '0'); } catch (e) {}
    });
  }

  var toastTimer = null;
  function showToast(msg) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('is-show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('is-show'); }, 1800);
  }

  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-toast]');
    if (t) showToast(t.getAttribute('data-toast'));
  });

  function renderGrid2Card(item, opts) {
    var rc = REASON_CLASS[item.reason] || 'r-sim';
    var badgeTxt = formatBadgeText(item);
    var pills = opts && opts.withPills
      ? '<div class="p-card-pills"><span class="pill-solid">搶單下殺</span><span class="pill-outline">倒數55折</span></div>'
      : '';
    return (
      '<a class="p-card" href="product.html?id=' + encodeURIComponent(item.id) + '">' +
        '<div class="p-card-img">' + imgHtml(item.img, item.name) + '</div>' +
        '<div class="p-card-body">' +
          '<div class="p-card-title">' + esc(item.name) + '</div>' +
          '<div class="p-card-price"><small>NT$</small>' + esc(item.price) + '</div>' +
          pills +
          '<div class="p-card-foot reason-only">' +
            '<span class="r-badge wrap ' + rc + '">' + esc(badgeTxt) + '</span>' +
          '</div>' +
        '</div>' +
      '</a>'
    );
  }

  function renderMidCard(item) {
    var rc = REASON_CLASS[item.reason] || 'r-pair';
    var badgeTxt = formatBadgeText(item);
    return (
      '<a class="mid-card" href="product.html?id=' + encodeURIComponent(item.id) + '">' +
        '<div class="prod-img-wrap">' + imgHtml(item.img, item.name) + '</div>' +
        '<div class="mid-title">' + esc(item.name) + '</div>' +
        '<div class="prod-price"><small>NT$</small>' + esc(item.price) + '</div>' +
        '<div class="reason-only"><span class="r-badge wrap ' + rc + '">' + esc(badgeTxt) + '</span></div>' +
      '</a>'
    );
  }

  function renderCompareSection(pid, snap) {
    if (!snap) return '';
    function renderCards(list) {
      return (list || []).map(function (it) {
        return (
          '<div class="compare-card">' +
            '<div class="prod-img-wrap">' + imgHtml(it.img, it.name) + '</div>' +
            '<div class="compare-card-title">' + esc(it.name) + '</div>' +
            '<div class="prod-price" style="font-size:12.5px"><small>NT$</small>' + esc(it.price) + '</div>' +
          '</div>'
        );
      }).join('');
    }
    return (
      '<section class="compare-box" id="online-compare">' +
        '<div class="compare-head">' +
          '<h2>线上现状对照（商品 ' + esc(pid) + '）</h2>' +
          '<span class="compare-tag">快照 ' + esc(snap.fetchedAt) + '</span>' +
        '</div>' +
        '<p class="compare-desc">以下为线上公开接口原始返回快照，<strong>仅作对照，不与上方原型结果混在一起</strong>。线上详情页底部实际调用全站 <code>hotRecommend</code>，同接口的 <code>similarProducts</code> 目前被注释未启用。</p>' +
        '<div class="compare-tabs">' +
          '<button type="button" class="compare-tab is-active" data-ctab="rec">线上中段 recommendProducts (' + (snap.recommendProducts || []).length + ')</button>' +
          '<button type="button" class="compare-tab" data-ctab="hot">线上底部 hotRecommend (' + (snap.hotRecommend || []).length + ')</button>' +
          '<button type="button" class="compare-tab" data-ctab="sim">未启用 similarProducts (' + (snap.similarProducts || []).length + ')</button>' +
        '</div>' +
        '<div class="compare-grid" data-cpanel="rec">' + renderCards(snap.recommendProducts) + '</div>' +
        '<div class="compare-grid" data-cpanel="hot" style="display:none">' + renderCards(snap.hotRecommend) + '</div>' +
        '<div class="compare-grid" data-cpanel="sim" style="display:none">' + renderCards((snap.similarProducts || []).slice(0, 12)) + '</div>' +
      '</section>'
    );
  }

  function renderProductPage() {
    var root = document.getElementById('product-root');
    if (!root) return;
    var params = new URLSearchParams(window.location.search);
    var pid = params.get('id') || '298439';

    fetchJson('/api/gght-reco/public/product/' + encodeURIComponent(pid)).then(function (data) {
      var p = data.product;
      var r = data.reco;
      var snap = data.onlineSnapshot;
      pushHist(p.id);
      document.title = p.name.slice(0, 18) + ' · 商品詳情 · 逛逛海淘推荐原型';

      var backBtn = document.getElementById('pd-back');
      if (backBtn) {
        backBtn.addEventListener('click', function (e) {
          if (window.history.length > 1 && document.referrer && document.referrer.indexOf('gght-reco') !== -1) {
            e.preventDefault();
            window.history.back();
          }
        });
      }

      var banners = (p.banners && p.banners.length) ? p.banners : (p.img ? [p.img] : []);
      var heroSrc = banners[0] || p.img;
      var thumbsHtml = banners.length > 1
        ? '<div class="hero-thumbs">' + banners.slice(0, 8).map(function (u, i) {
            return '<div class="hero-thumb' + (i === 0 ? ' is-active' : '') + '" data-hero-idx="' + i + '"><img src="' + esc(u) + '" alt="" /></div>';
          }).join('') + '</div>'
        : '';

      var catPath = [p.c1, p.c2, p.c3].filter(Boolean).join(' / ');
      var domRole = (p.domainProtoLabel || p.domainLabel) + ' · ' + (p.roleLabel || p.role);
      var midAll = r.tier1 || [];
      var midShown = midAll.slice(0, 6);
      var midCo6 = midShown.filter(function (x) { return x.reason === '同单共购'; }).length;

      var midCallout = '';
      if (r.midCo === 0) {
        midCallout = '这件商品没有达到门槛的同单共购（同一订单共同出现 ≥ 2 单）。中段 1 档共 ' + midAll.length + ' 款，全部由「搭配补位」产生。';
      } else {
        midCallout = '中段 1 档共 ' + midAll.length + ' 款（其中 ' + r.midCo + ' 款来自真实同单共购，前 6 位含 ' + midCo6 + ' 款共购；合格共购候选 ' + r.midCand + ' 个）。';
      }

      var bottomList = r.tier2 || [];
      var bottomNoteHtml = r.bottomNote ? '<div class="callout-note">' + esc(r.bottomNote) + '</div>' : '';
      var bottomHtml = bottomList.length
        ? '<div class="grid-2 is-white">' + bottomList.map(function (it) { return renderGrid2Card(it, { withPills: true }); }).join('') + '</div>'
        : '<div class="empty-tip">本细分类暂无符合条件的相似商品，未用跨品类热销填充。</div>';

      root.innerHTML =
        '<div class="hero-media" id="hero-media">' +
          imgHtml(heroSrc, p.name) +
          (banners.length > 1 ? '<span class="hero-count" id="hero-count">1 / ' + banners.length + '</span>' : '') +
        '</div>' +
        thumbsHtml +
        '<div class="price-strip">' +
          '<div class="price-strip-main"><span class="price-currency">NT$</span><span class="price-num">' + esc(p.price) + '</span></div>' +
          '<div class="price-src-meta">价格来源：' + esc(p.priceSrc) + ' · 商品 ' + esc(p.id) + '</div>' +
        '</div>' +
        '<section class="card-section">' +
          '<h1 class="detail-title">' + esc(p.name) + '</h1>' +
          '<div class="meta-chips">' +
            '<span class="chip">' + esc(catPath || '未分类') + '</span>' +
            '<span class="chip">' + esc(domRole) + '</span>' +
            '<span class="chip">' + esc(p.seasonLabel || '未标季节') + '</span>' +
            '<span class="chip chip-pink">订单数 ' + esc(p.orders) + '</span>' +
            '<span class="chip">已上架</span>' +
          '</div>' +
        '</section>' +
        '<section class="card-section">' +
          '<div class="service-row">' +
            '<span>🚚 免運</span>' +
            '<span>✓ 7天無憂退換</span>' +
            '<span>✓ 支持貨到付款</span>' +
          '</div>' +
        '</section>' +
        legendHtml() +
        '<section style="margin-top:8px;background:#fff">' +
          '<div class="sec-head">' +
            '<h2>其他顧客還買了</h2>' +
            (midAll.length > 6
              ? '<button type="button" class="sec-more" id="toggle-mid-all" style="background:none;border:0;cursor:pointer;color:#f42856;font-weight:600">展开全部 ' + midAll.length + ' 款 ›</button>'
              : '<span class="sec-more">共 ' + midAll.length + ' 款</span>') +
          '</div>' +
          '<div class="callout-note">' + esc(midCallout) + '</div>' +
          '<div class="mid-grid" id="mid-grid">' +
            (midShown.length ? midShown.map(renderMidCard).join('') : '<div class="empty-tip">本品类暂无可搭配候选。</div>') +
          '</div>' +
        '</section>' +
        '<section class="shop-notice" style="margin-top:8px">' +
          '<div class="shop-notice-title">🛍️歡迎光臨我們的賣場🛍️</div>' +
          '<div>■ 我們很重視服務品質，也有完整的售後服務，請放心購買喔；</div>' +
          '<div>■ 我們的商品CP值都很高！不過像小線頭、輕微脫線、一點點味道、色差或尺寸誤差，都算是正常現象；</div>' +
          '<div>■ 因為是海外商品，運送時間會比較久，如果急著要收到的話，可能要請您斟酌一下再下單；</div>' +
          '<div>■ 如果收到包裹後，發現有少寄、或是有瑕疵之類的問題，都麻煩您先跟客服反應喔！</div>' +
        '</section>' +
        '<section style="background:#fff">' +
          '<div class="sec-head">' +
            '<h2>相似商品</h2>' +
            '<span class="sec-more">共 ' + bottomList.length + ' 款</span>' +
          '</div>' +
          bottomNoteHtml +
          bottomHtml +
        '</section>' +
        renderCompareSection(p.id, snap) +
        '<div class="bottom-bar">' +
          '<a class="bb-home" href="home.html?from=' + encodeURIComponent(p.id) + '" id="go-home-btn">' +
            '<span class="bb-home-icon" aria-hidden="true">' +
              '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 10v10h14V10"/></svg>' +
            '</span>' +
            '<span>首頁</span>' +
          '</a>' +
          '<button class="bb-btn-cart" type="button" data-toast="原型模拟：已加入購物車（未真实下单）">加入購物車</button>' +
          '<button class="bb-btn-buy" type="button" data-toast="原型模拟：立即購買 NT$' + esc(p.price) + '">立即購買 NT$' + esc(p.price) + '</button>' +
        '</div>';

      // Expand/collapse all 16 Tier 1 items
      var toggleMid = document.getElementById('toggle-mid-all');
      if (toggleMid) {
        var expanded = false;
        toggleMid.addEventListener('click', function () {
          expanded = !expanded;
          var mg = document.getElementById('mid-grid');
          if (mg) mg.innerHTML = (expanded ? midAll : midShown).map(renderMidCard).join('');
          toggleMid.textContent = expanded ? '收起为前 6 款 ‹' : ('展开全部 ' + midAll.length + ' 款 ›');
        });
      }

      if (banners.length > 1) {
        var heroBox = document.getElementById('hero-media');
        var thumbs = root.querySelectorAll('.hero-thumb');
        thumbs.forEach(function (th) {
          th.addEventListener('click', function () {
            var i = parseInt(th.getAttribute('data-hero-idx'), 10);
            var img = heroBox.querySelector('img');
            if (img && banners[i]) img.src = banners[i];
            var cnt = document.getElementById('hero-count');
            if (cnt) cnt.textContent = (i + 1) + ' / ' + banners.length;
            thumbs.forEach(function (x) { x.classList.remove('is-active'); });
            th.classList.add('is-active');
          });
        });
      }

      var ctabs = root.querySelectorAll('.compare-tab');
      var cpanels = root.querySelectorAll('[data-cpanel]');
      ctabs.forEach(function (btn) {
        btn.addEventListener('click', function () {
          var key = btn.getAttribute('data-ctab');
          ctabs.forEach(function (b) { b.classList.remove('is-active'); });
          btn.classList.add('is-active');
          cpanels.forEach(function (pl) {
            pl.style.display = pl.getAttribute('data-cpanel') === key ? 'grid' : 'none';
          });
        });
      });
    }).catch(function (err) {
      root.innerHTML =
        '<div class="card-section" style="text-align:center;padding:36px 20px">' +
          '<h2 style="font-size:16px;margin-bottom:8px">未找到商品 ' + esc(pid) + '</h2>' +
          '<p style="font-size:12.5px;color:#6b7280;margin-bottom:16px">' + esc(err.message || '该商品不在当前在售推荐池中') + '</p>' +
          '<a class="ex-btn-primary" style="display:inline-block;padding:9px 20px;border-radius:999px" href="index.html">返回示例列表</a>' +
        '</div>';
    });
  }

  function renderHomePage() {
    var root = document.getElementById('home-root');
    if (!root) return;
    var params = new URLSearchParams(window.location.search);
    var fromId = params.get('from') || '';
    var hist = getHist();
    if (!fromId && hist.length) fromId = hist[hist.length - 1];

    if (!fromId) {
      root.innerHTML =
        '<div class="source-card" style="flex-direction:column;align-items:flex-start;padding:18px">' +
          '<strong style="font-size:15px;margin-bottom:6px">未携带来源商品</strong>' +
          '<p style="font-size:12.5px;color:#6b7280;line-height:1.6;margin-bottom:12px">请从示例列表进入一个商品详情页，再点击底部「首頁」体验三屏承接效果。</p>' +
          '<a class="ex-btn-primary" style="display:inline-block;padding:8px 18px;border-radius:999px" href="index.html">选择示例商品</a>' +
        '</div>';
      return;
    }

    pushHist(fromId);
    hist = getHist();
    var prevId = hist.length >= 2 ? hist[hist.length - 2] : '';

    var detailHref = 'product.html?id=' + encodeURIComponent(fromId);
    var retBtn = document.getElementById('hm-return-detail');
    var backBtn = document.getElementById('hm-back');
    if (retBtn) retBtn.setAttribute('href', detailHref);
    if (backBtn) backBtn.setAttribute('href', detailHref);

    var reqs = [fetchJson('/api/gght-reco/public/product/' + encodeURIComponent(fromId))];
    if (prevId && prevId !== fromId) {
      reqs.push(fetchJson('/api/gght-reco/public/product/' + encodeURIComponent(prevId)).catch(function () { return null; }));
    }

    Promise.all(reqs).then(function (results) {
      var data = results[0];
      var prevData = results[1] || null;
      var p = data.product;
      var r = data.reco;

      document.title = '首頁承接 · 来自 ' + p.id + ' · 逛逛海淘推荐原型';

      var histHtml = hist.map(function (hid, idx) {
        var cls = 'hist-chip' + (hid === p.id ? ' is-current' : '');
        var sep = idx > 0 ? '<span style="color:#b0b5bf">›</span>' : '';
        return sep + '<a class="' + cls + '" href="home.html?from=' + encodeURIComponent(hid) + '">' + esc(hid) + '</a>';
      }).join('');

      var home1 = r.home1 || [];
      var usedSet = {};
      usedSet[p.id] = true;
      home1.forEach(function (x) { usedSet[x.id] = true; });

      var prevSimItems = [];
      if (prevData && prevData.product && prevData.product.domain === p.domain) {
        var pBot = (prevData.reco && prevData.reco.tier2) || [];
        for (var i = 0; i < pBot.length && prevSimItems.length < 2; i++) {
          if (!usedSet[pBot[i].id]) {
            prevSimItems.push(Object.assign({}, pBot[i], { reason: '之前浏览同类', excelReason: '之前浏览同类' }));
            usedSet[pBot[i].id] = true;
          }
        }
      }

      var home2Final = prevSimItems.slice();
      (r.home2 || []).forEach(function (it) {
        if (home2Final.length < 16 && !usedSet[it.id]) {
          home2Final.push(it);
          usedSet[it.id] = true;
        }
      });

      var home3Final = [];
      (r.home3 || []).forEach(function (it) {
        if (home3Final.length < 16 && !usedSet[it.id]) {
          home3Final.push(it);
          usedSet[it.id] = true;
        }
      });

      var cntSim = home1.filter(function (x) { return x.reason === '同类替代'; }).length;
      var cntPair = home1.filter(function (x) { return x.reason === '同单共购' || x.reason === '搭配补位'; }).length;
      var cntHot = home1.filter(function (x) { return x.reason === '同品类热销'; }).length;

      root.innerHTML =
        '<div class="source-card">' +
          '<div class="source-thumb">' + imgHtml(p.img, p.name) + '</div>' +
          '<div class="source-meta">' +
            '<div class="source-meta-title">来自详情页：' + esc(p.name) + '</div>' +
            '<div class="source-meta-sub">商品 ' + esc(p.id) + ' · ' + esc([p.c2, p.c3].filter(Boolean).join(' / ')) + ' · NT$' + esc(p.price) + '</div>' +
            '<div class="source-meta-note">第一屏约一半同类替代、约三成可搭配、约两成同品类热销。（本例：' + cntSim + ' 同类 / ' + cntPair + ' 搭配 / ' + cntHot + ' 热销）</div>' +
          '</div>' +
        '</div>' +
        '<div class="hist-row"><span>浏览顺序：</span>' + histHtml + '</div>' +
        legendHtml() +
        '<div class="home-sec-label"><h3>第一屏 · 与刚才商品相关</h3><span>' + home1.length + ' 款 · 交错排布</span></div>' +
        '<div class="grid-2">' + home1.map(function (it) { return renderGrid2Card(it, { withPills: false }); }).join('') + '</div>' +
        (home2Final.length
          ? '<div class="home-sec-label"><h3>第二屏 · 继续相关款</h3><span>' + (prevSimItems.length ? '含 ' + prevSimItems.length + ' 款之前浏览同类' : '仍限同人群范围内') + '</span></div>' +
            '<div class="grid-2">' + home2Final.map(function (it) { return renderGrid2Card(it, { withPills: false }); }).join('') + '</div>'
          : '') +
        (home3Final.length
          ? '<div class="home-sec-label"><h3>继续逛 · 相邻品类</h3><span>第一、二屏之后逐渐放宽</span></div>' +
            '<div class="grid-2">' + home3Final.map(function (it) { return renderGrid2Card(it, { withPills: false }); }).join('') + '</div>'
          : '');
    }).catch(function (err) {
      root.innerHTML =
        '<div class="source-card" style="flex-direction:column;align-items:flex-start;padding:18px">' +
          '<strong style="font-size:15px;margin-bottom:6px">加载来源商品失败</strong>' +
          '<p style="font-size:12.5px;color:#6b7280;margin-bottom:12px">' + esc(err.message || '请求异常') + '</p>' +
          '<a class="ex-btn-primary" style="display:inline-block;padding:8px 18px;border-radius:999px" href="index.html">返回示例入口</a>' +
        '</div>';
    });
  }

  function renderExamplesPage() {
    var grid = document.getElementById('ex-grid');
    if (!grid) return;

    fetchJson('/api/gght-reco/public/summary').then(function (data) {
      var meta = data.meta || {};
      var stats = meta.stats || {};
      var samples = data.samples || [];

      var dateEl = document.getElementById('ex-meta-date');
      if (dateEl) dateEl.textContent = '目录截至：' + (meta.catalogDate || '—') + ' · 更新：' + (meta.recomputedAt || '');
      var srcEl = document.getElementById('ex-meta-source');
      if (srcEl && meta.dataSource) {
        srcEl.innerHTML = '<strong>实时联动后端三档推荐引擎</strong> · ' + esc(meta.dataSource);
      }

      var statsEl = document.getElementById('ex-stats');
      if (statsEl) {
        statsEl.innerHTML =
          '<div class="ex-stat"><strong>' + Number(stats.orders || 0).toLocaleString() + '</strong><span>去重订单总数</span></div>' +
          '<div class="ex-stat"><strong>' + Number(stats.onSale || 0).toLocaleString() + '</strong><span>可推荐在售商品</span></div>' +
          '<div class="ex-stat"><strong>' + Number(stats.pairsGe2 || 0).toLocaleString() + '</strong><span>共购 ≥ 2 单商品对</span></div>' +
          '<div class="ex-stat"><strong>' + Number(stats.withImg || 0).toLocaleString() + '</strong><span>已补全真实图片商品</span></div>';
      }

      grid.innerHTML = samples.map(function (p) {
        var info = SAMPLE_DESC[p.id] || {
          label: (p.domainLabel || '') + ' · ' + (p.roleLabel || ''),
          desc: '历史订单 ' + p.orders + ' 单，1档 ' + p.t1Count + ' 个（共购 ' + p.t1Co + ' 个），2档 ' + p.t2Count + ' 个，3档 ' + p.t3Count + ' 个。'
        };
        var midSummary = p.t1Co > 0
          ? ('1档 ' + p.t1Co + '/' + p.t1Count + ' 共购')
          : ('1档 0/' + p.t1Count + ' 共购（全补位）');
        return (
          '<article class="ex-card">' +
            '<div class="ex-card-media">' +
              imgHtml(p.img, p.name) +
              '<span class="ex-card-id">ID ' + esc(p.id) + '</span>' +
            '</div>' +
            '<div class="ex-card-body">' +
              '<div class="ex-card-tags">' +
                '<span>' + esc(info.label) + '</span>' +
                '<span>' + esc(midSummary) + '</span>' +
              '</div>' +
              '<div class="ex-card-title">' + esc(p.name) + '</div>' +
              '<div class="ex-card-desc">' + esc(info.desc) + '</div>' +
              '<div class="ex-card-meta"><strong>NT$' + esc(p.price) + '</strong><span>订单数 ' + esc(p.orders) + ' · ' + esc([p.c1, p.c2].filter(Boolean).join('/')) + '</span></div>' +
              '<div class="ex-card-actions">' +
                '<a class="ex-btn-primary" href="product.html?id=' + encodeURIComponent(p.id) + '">看详情页原型</a>' +
                '<a class="ex-btn-ghost" href="home.html?from=' + encodeURIComponent(p.id) + '">直达首页承接</a>' +
              '</div>' +
            '</div>' +
          '</article>'
        );
      }).join('');
    }).catch(function (err) {
      grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:36px;color:#dc2626">加载失败：' + esc(err.message || '请确认后端服务已启动') + '</div>';
    });

    var form = document.getElementById('ex-search-form');
    var input = document.getElementById('ex-search-input');
    var resBox = document.getElementById('ex-search-res');
    if (form && input && resBox) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var q = (input.value || '').trim();
        if (!q) { resBox.innerHTML = ''; return; }
        resBox.innerHTML = '<div class="ex-search-res"><span style="font-size:12.5px;color:#6b7280">搜索中…</span></div>';
        fetchJson('/api/gght-reco/public/search?q=' + encodeURIComponent(q) + '&limit=15').then(function (res) {
          var matches = res.items || [];
          if (!matches.length) {
            resBox.innerHTML = '<div class="ex-search-res"><span style="font-size:12.5px;color:#6b7280">未找到匹配的在售商品：' + esc(q) + '</span></div>';
            return;
          }
          resBox.innerHTML =
            '<div class="ex-search-res">' +
              '<div style="font-size:12px;font-weight:700;color:#4b5563">共匹配 ' + Number(res.total || matches.length).toLocaleString() + ' 条在售商品（展示前 ' + matches.length + ' 条）：</div>' +
              matches.map(function (p) {
                return (
                  '<a class="ex-search-item" href="product.html?id=' + encodeURIComponent(p.id) + '">' +
                    '<span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><strong>' + esc(p.id) + '</strong> · ' + esc(p.name) + '</span>' +
                    '<span style="white-space:nowrap;color:#f42856;font-weight:700">NT$' + esc(p.price) + ' <small style="color:#6b7280;font-weight:500">(' + (p.t1Co || 0) + '共购 · ' + p.orders + '单)</small></span>' +
                  '</a>'
                );
              }).join('') +
            '</div>';
        }).catch(function (err) {
          resBox.innerHTML = '<div class="ex-search-res"><span style="font-size:12.5px;color:#dc2626">搜索失败：' + esc(err.message || '') + '</span></div>';
        });
      });
    }
  }

  initReasonToggle();
  var page = document.body.getAttribute('data-page');
  if (page === 'product') renderProductPage();
  else if (page === 'home') renderHomePage();
  else renderExamplesPage();
})();
