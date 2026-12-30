/* ==========================================================
   逛逛運動 移動端購物原型
   流程：首頁 → 商品詳情 → 選擇規格 → 加入購物車 → 購物車/結算
   數據：window.GG_DATA (js/mock-data.js)
   ========================================================== */
(function () {
  'use strict';

  var D = window.GG_DATA;
  var IMG_MAP = window.GG_IMG || null; // 內聯版(artifact)使用 base64 映射
  var root = document.getElementById('app-root');

  var IMG_FALLBACK_SVG = 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">' +
    '<rect width="240" height="240" fill="#f3f4f6"/>' +
    '<rect x="78" y="74" width="84" height="66" rx="8" fill="none" stroke="#cbd5e1" stroke-width="5"/>' +
    '<circle cx="104" cy="98" r="8" fill="#cbd5e1"/>' +
    '<path d="M84 134l24-22 18 16 14-12 16 18" fill="none" stroke="#cbd5e1" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<text x="120" y="168" text-anchor="middle" fill="#94a3b8" font-family="sans-serif" font-size="14">暫無圖片</text>' +
    '</svg>'
  );
  function img(p) { return (IMG_MAP && IMG_MAP[p]) || p || IMG_FALLBACK_SVG; }
  document.addEventListener('error', function (e) {
    var el = e.target;
    if (el && el.tagName === 'IMG' && !el.getAttribute('data-fb')) {
      el.setAttribute('data-fb', '1');
      el.src = IMG_FALLBACK_SVG;
    }
  }, true);
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function money(n) { return Number(n).toLocaleString('en-US'); }

  var ALLOWED_CATS = { '服裝': 1, '服装': 1, '運動鞋': 1, '运动鞋': 1, '包袋': 1 };
  var ALLOWED_NAV = { 2509: 1, 2510: 1, 2511: 1, 2537: 1, 2552: 1, 2569: 1, 2748: 1, 2757: 1 };
  var CATS_MAP = (window.GG_BUNDLE && window.GG_BUNDLE.categories) || {};
  var HAS_SERVER_CATALOG = Boolean(window.GG_BOOTSTRAP && Array.isArray(window.GG_BOOTSTRAP.products));
  var APPROVED_PID_SET = null;
  (function initApprovedPidSet() {
    var srcPairs = null;
    if (window.GG_BOOTSTRAP && Array.isArray(window.GG_BOOTSTRAP.pairedSets)) {
      srcPairs = window.GG_BOOTSTRAP.pairedSets;
    } else {
      try {
        var rawLocalPairs = localStorage.getItem('gg_admin_paired_sets_v1');
        if (rawLocalPairs) {
          var parsedPairs = JSON.parse(rawLocalPairs);
          if (Array.isArray(parsedPairs)) srcPairs = parsedPairs;
        }
      } catch (e) {}
    }
    if (!Array.isArray(srcPairs)) return;
    APPROVED_PID_SET = {};
    srcPairs.forEach(function (r) {
      if (!r || r.auditStatus !== 'approved' || r.enabled === false) return;
      var mp = Number(r.mainPid);
      if (mp > 0) APPROVED_PID_SET[mp] = true;
      (Array.isArray(r.matchPids) ? r.matchPids : []).forEach(function (id) {
        var n = Number(id);
        if (n > 0) APPROVED_PID_SET[n] = true;
      });
    });
  })();
  D.products = (D.products || []).filter(function (p) {
    if (!p) return false;
    if (APPROVED_PID_SET) return !!APPROVED_PID_SET[Number(p.id)];
    if (p.source === 'woniugou') return true;
    if (HAS_SERVER_CATALOG) return true;
    return !!ALLOWED_CATS[CATS_MAP[p.id]];
  });
  if (D.nav) D.nav = D.nav.filter(function (n) { return !!ALLOWED_NAV[n.id]; });

  var PM = {};
  D.products.forEach(function (p) { PM[p.id] = p; });

  /* ---------- 持久化 (sandbox 中 localStorage 可能不可用) ---------- */
  var mem = {};
  function load(k, d) { try { var v = localStorage.getItem('gg_' + k); return v ? JSON.parse(v) : d; } catch (e) { return k in mem ? mem[k] : d; } }
  function save(k, v) { mem[k] = v; try { localStorage.setItem('gg_' + k, JSON.stringify(v)); } catch (e) {} }

  var API = (window.GG_API && window.GG_API.available) ? window.GG_API : null;
  var BOOT = window.GG_BOOTSTRAP || null;
  var serverState = (BOOT && BOOT.shopState) || null;
  var syncTimer = null;
  var USE_SHOP_PAGINATION = Boolean(API && D.productsPaginated);

  function mergeShopProduct(raw) {
    if (!raw || !raw.id) return null;
    var p = (API && typeof API.normalizeShopProduct === 'function')
      ? API.normalizeShopProduct(raw)
      : raw;
    var prev = PM[p.id];
    if (prev && prev._fullLoaded === true && p._fullLoaded === false) {
      if (!p.detailImages || !p.detailImages.length) p.detailImages = prev.detailImages || [];
      if (!p.paramRows || !p.paramRows.length) p.paramRows = prev.paramRows || [];
      if (!p.description && prev.description) p.description = prev.description;
      p._fullLoaded = true;
    }
    PM[p.id] = p;
    var foundIdx = -1;
    for (var i = 0; i < D.products.length; i++) {
      if (D.products[i] && D.products[i].id === p.id) { foundIdx = i; break; }
    }
    if (foundIdx > -1) D.products[foundIdx] = p;
    else D.products.push(p);
    var bun = window.GG_BUNDLE;
    if (bun) {
      if (p.catPath && p.catPath[0]) {
        if (!bun.categories) bun.categories = {};
        bun.categories[p.id] = p.catPath[0];
      }
      if (p.brand) {
        if (!bun.brands) bun.brands = {};
        bun.brands[p.id] = p.brand;
      }
    }
    if (BOOT && BOOT.catTreeMap && Array.isArray(p.catPath) && p.catPath.length) {
      BOOT.catTreeMap[p.id] = p.catPath;
    }
    return p;
  }

  var shopFeed = {
    key: '',
    ids: [],
    page: 0,
    pageSize: 24,
    total: Number(D.productsTotal) || D.products.length,
    totalPages: Math.max(1, Math.ceil((Number(D.productsTotal) || D.products.length) / 24)),
    loading: false,
    loadingMore: false,
    loaded: false
  };
  var shopFeedReqSeq = 0;
  var detailReqSeq = 0;
  var searchReqSeq = 0;

  function fetchShopHomePage(navId, subName, page, append) {
    if (!USE_SHOP_PAGINATION) return;
    var key = String(navId || 2509) + ':' + String(subName || '');
    var reqPage = Math.max(1, Number(page) || 1);
    var seq = ++shopFeedReqSeq;
    if (!append) {
      shopFeed.key = key;
      shopFeed.loading = true;
      shopFeed.loadingMore = false;
      if (shopFeed.page === 0) shopFeed.ids = [];
    } else {
      shopFeed.loadingMore = true;
      var lmBtn = document.getElementById('shopLoadMoreBtn');
      if (lmBtn) { lmBtn.disabled = true; lmBtn.textContent = '載入中…'; }
    }
    API.listShopProducts({
      page: reqPage,
      pageSize: shopFeed.pageSize,
      navId: navId || 2509,
      subName: (subName && subName !== '全部商品') ? subName : ''
    }).then(function (res) {
      if (seq !== shopFeedReqSeq) return;
      var items = (res && Array.isArray(res.items) ? res.items : []).map(mergeShopProduct).filter(Boolean);
      var nextIds = append && shopFeed.key === key ? shopFeed.ids.slice() : [];
      var seen = {};
      nextIds.forEach(function (id) { seen[id] = true; });
      items.forEach(function (p) {
        if (!seen[p.id]) { seen[p.id] = true; nextIds.push(p.id); }
      });
      shopFeed = {
        key: key,
        ids: nextIds,
        page: Number(res && res.page) || reqPage,
        pageSize: Number(res && res.pageSize) || shopFeed.pageSize,
        total: res && res.total != null ? Number(res.total) : nextIds.length,
        totalPages: Number(res && res.totalPages) || 1,
        loading: false,
        loadingMore: false,
        loaded: true
      };
      var h = location.hash.replace(/^#/, '') || '/';
      if (h === '/' || h === '') {
        if (append) {
          S.homeScroll = window.scrollY;
          renderHome(true);
        } else {
          renderHome(false);
        }
      }
    }).catch(function () {
      if (seq !== shopFeedReqSeq) return;
      shopFeed.loading = false;
      shopFeed.loadingMore = false;
      shopFeed.loaded = true;
      var h = location.hash.replace(/^#/, '') || '/';
      if (h === '/' || h === '') renderHome(!!append);
    });
  }

  var S = {
    cat: 2509,
    sub: null,
    cart: (serverState && Array.isArray(serverState.cart)) ? serverState.cart : load('cart', []),
    address: (serverState && serverState.address) ? serverState.address : load('address', null),
    pay: 'cod',
    note: (serverState && serverState.note) || '',
    footprints: (serverState && Array.isArray(serverState.footprints)) ? serverState.footprints : load('fp', []),
    favs: (serverState && Array.isArray(serverState.favs)) ? serverState.favs : load('favs', []),
    coupon: (serverState && typeof serverState.coupon === 'boolean') ? serverState.coupon : load('coupon', false),
    addOnPage: 0,
    addOnMore: false,
    cartScroll: 0,
    bundles: (serverState && Array.isArray(serverState.bundles)) ? serverState.bundles : load('bundles', []),
    lastOrder: load('order', null),
    orders: load('orders', []),
    homeScroll: 0,
    targetKey: null,
    setIdx: 0
  };
  if (!Array.isArray(S.orders)) S.orders = [];
  if (!S.orders.length && S.lastOrder) S.orders = [S.lastOrder];
  S.cart = (S.cart || []).filter(function (c) { return !!PM[c.pid]; });
  S.bundles = (S.bundles || []).filter(function (b) {
    return b && Array.isArray(b.items) && b.items.length > 0 && b.items.every(function (it) { return it && !!PM[it.pid]; });
  });
  S.footprints = (S.footprints || []).filter(function (id) { return !!PM[id]; });
  S.favs = (S.favs || []).filter(function (id) { return !!PM[id]; });
  function syncShopStateToServer() {
    if (!API) return;
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(function () {
      API.saveShopState({
        cart: S.cart,
        bundles: S.bundles,
        address: S.address,
        coupon: S.coupon,
        note: S.note,
        favs: S.favs,
        footprints: S.footprints
      }).catch(function () {});
    }, 250);
  }
  function persist() {
    save('cart', S.cart); save('address', S.address); save('fp', S.footprints); save('favs', S.favs);
    save('coupon', S.coupon); save('bundles', S.bundles); save('order', S.lastOrder); save('orders', S.orders);
    syncShopStateToServer();
  }

  function clone(x) { return JSON.parse(JSON.stringify(x)); }

  /* ---------- 商品工具 ---------- */
  function seed(id, n) { return (id * 9301 + 49297) % n; }
  function soldOf(p) { return 300 + seed(p.id, 4700); }
  function leftOf(p) { return 3 + seed(p.id, 20); }
  function cover(p) {
    if (!p) return '';
    if (p.source === 'woniugou' && Array.isArray(p.productSkus) && p.productSkus.length) {
      var inStock = p.productSkus.filter(function (s) { return s && s.productImageUrl && Number(s.inventory) > 0; })[0];
      if (inStock) return inStock.productImageUrl;
      var anySku = p.productSkus.filter(function (s) { return s && s.productImageUrl; })[0];
      if (anySku) return anySku.productImageUrl;
    }
    return p.productImageUrl || (p.carouselImages || [])[0];
  }
  function findSku(p, v1, v2) {
    var attrs = Array.isArray(p && p.productAttributes) ? p.productAttributes : [];
    var skus = Array.isArray(p && p.productSkus) ? p.productSkus : [];
    if (!attrs.length) return skus[0] || null;
    return skus.filter(function (s) {
      return s.productAttributeValueId1 === v1 && (attrs.length < 2 || s.productAttributeValueId2 === v2);
    })[0] || null;
  }
  function skuPrice(p, sku, ship) {
    if (!sku) return ship === 'air' ? p.maxPrice : p.minPrice;
    return ship === 'air' ? (sku.price || p.maxPrice) : (sku.depletionPrice || p.minPrice);
  }
  function skuText(p, sku) {
    if (!sku) return '';
    var attrs = Array.isArray(p && p.productAttributes) ? p.productAttributes : [];
    var names = [];
    attrs.forEach(function (a, i) {
      var vid = i === 0 ? sku.productAttributeValueId1 : sku.productAttributeValueId2;
      (a.productAttributeValues || []).forEach(function (v) { if (v.id === vid) names.push(v.value); });
    });
    return names.length ? names.join(' / ') : (sku.name || '默認規格');
  }
  function cartCount() {
    return S.cart.reduce(function (a, c) { return a + c.qty; }, 0) +
      S.bundles.reduce(function (a, b) { return a + b.items.length * b.qty; }, 0);
  }
  function freightOf(total) {
    var rules = (D.freightConfig && D.freightConfig.freightRules) || [];
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      if (total >= r.minPrice && (r.maxPrice == null || total < r.maxPrice)) return r.freight;
    }
    return 0;
  }
  function freeShipAt() {
    var rules = (D.freightConfig && D.freightConfig.freightRules) || [];
    for (var i = 0; i < rules.length; i++) {
      if (!rules[i].freight && rules[i].minPrice != null) return rules[i].minPrice;
    }
    return 900;
  }
  function addFootprint(id) {
    S.footprints = [id].concat(S.footprints.filter(function (x) { return x !== id; })).slice(0, 12);
    persist();
  }

  /* ---------- 路由 ---------- */
  function openProductDetailRoute(pid) {
    var cached = PM[pid];
    if (cached) {
      renderDetail(cached);
      if (API && cached._fullLoaded === false) {
        var reqSeqBg = ++detailReqSeq;
        API.getShopProduct(pid).then(function (res) {
          if (reqSeqBg !== detailReqSeq) return;
          if (!res || !res.product) return;
          var fullP = mergeShopProduct(res.product);
          var curHash = location.hash.replace(/^#/, '') || '/';
          var layerEl = document.getElementById('gg-layer');
          var hasOpenLayer = !!(layerEl && layerEl.innerHTML);
          if (fullP && curHash.indexOf('/p/' + pid) === 0 && !hasOpenLayer) {
            renderDetailKeepScroll();
          }
        }).catch(function () {});
      }
      return;
    }
    if (API) {
      var reqSeqMiss = ++detailReqSeq;
      root.innerHTML =
        '<div class="page detail-page">' +
          '<header class="sub-header fixed-top">' +
            '<a class="hd-btn" data-act="back"><img src="' + img('../image/new/back.png') + '"></a>' +
            '<div class="hd-title">商品詳情</div>' +
            '<a class="hd-btn" data-act="tab" data-v="home"><img src="' + img('../image/news/home-44.png') + '"></a>' +
          '</header>' +
          '<div style="height:46px"></div>' +
          '<div class="shop-loading-box">正在載入商品 #' + pid + ' 詳情…</div>' +
        '</div>';
      API.getShopProduct(pid).then(function (res) {
        if (reqSeqMiss !== detailReqSeq) return;
        var curHash = location.hash.replace(/^#/, '') || '/';
        if (curHash.indexOf('/p/' + pid) !== 0) return;
        if (res && res.product) {
          var fullP = mergeShopProduct(res.product);
          if (fullP) { renderDetail(fullP); return; }
        }
        root.innerHTML =
          '<div class="page detail-page">' +
            '<header class="sub-header fixed-top"><a class="hd-btn" data-act="back"><img src="' + img('../image/new/back.png') + '"></a><div class="hd-title">商品詳情</div><a class="hd-btn" data-act="tab" data-v="home"><img src="' + img('../image/news/home-44.png') + '"></a></header>' +
            '<div style="height:46px"></div>' +
            '<div class="empty-cart"><div>找不到商品 #' + pid + ' 或已下架</div><button data-act="tab" data-v="home">返回首頁</button></div>' +
          '</div>';
      }).catch(function () {
        if (reqSeqMiss !== detailReqSeq) return;
        var curHash = location.hash.replace(/^#/, '') || '/';
        if (curHash.indexOf('/p/' + pid) !== 0) return;
        root.innerHTML =
          '<div class="page detail-page">' +
            '<header class="sub-header fixed-top"><a class="hd-btn" data-act="back"><img src="' + img('../image/new/back.png') + '"></a><div class="hd-title">商品詳情</div><a class="hd-btn" data-act="tab" data-v="home"><img src="' + img('../image/news/home-44.png') + '"></a></header>' +
            '<div style="height:46px"></div>' +
            '<div class="empty-cart"><div>找不到商品 #' + pid + ' 或載入失敗</div><button data-act="tab" data-v="home">返回首頁</button></div>' +
          '</div>';
      });
      return;
    }
    return renderHome();
  }

  function route() {
    var h = location.hash.replace(/^#/, '') || '/';
    var m;
    closeLayers();
    if ((m = h.match(/^\/p\/(\d+)/))) return openProductDetailRoute(Number(m[1]));
    if (h.indexOf('/cart') === 0 || h.indexOf('cart') === 0) {
      return renderCart();
    }
    if (h.indexOf('/favs') === 0) return renderFavs();
    if (h.indexOf('/user') === 0) return renderUser();
    if ((m = h.match(/^\/order\/([^/?#]+)/))) {
      var hitOrd = (S.orders || []).filter(function (o) { return o && o.no === decodeURIComponent(m[1]); })[0];
      if (hitOrd) { S.lastOrder = hitOrd; return renderOrder(); }
    }
    if (h.indexOf('/order') === 0) return renderOrder();
    return renderHome();
  }
  function go(h) { if (location.hash === '#' + h) route(); else location.hash = h; }
  window.addEventListener('hashchange', route);

  /* ---------- 共用片段 ---------- */
  function tabbar(active) {
    var items = [
      ['home', '首頁', '../image/tabbar/home.png', '../image/tabbar/home-c.png'],
      ['favs', '收藏', '../image/tech/like.png', '../image/tech/like-active.png'],
      ['cart', '購物車', '../image/tabbar/cart.png', '../image/tabbar/cart-c.png'],
      ['user', '我的', '../image/tabbar/user.png', '../image/tabbar/user-c.png']
    ];
    var n = cartCount();
    var fn = S.favs.length;
    return '<nav class="tabbar fixed-bottom">' + items.map(function (it) {
      var on = it[0] === active;
      var icon = on ? it[3] : it[2];
      var badge = it[0] === 'cart' && n ? '<i class="badge-num">' + n + '</i>'
        : (it[0] === 'favs' && fn ? '<i class="badge-num">' + fn + '</i>' : '');
      return '<a class="' + (on ? 'active' : '') + '" data-act="tab" data-v="' + it[0] + '"><img src="' + img(icon) + '"><span>' + it[1] + '</span>' + badge + '</a>';
    }).join('') + '</nav>';
  }
  function goodsCard(p) {
    var hasRange = Number(p.maxPrice) > Number(p.minPrice);
    var showOri = Number(p.originalPrice) > Number(p.minPrice);
    return '<div class="g-card" data-act="product" data-id="' + p.id + '">' +
      '<div class="media"><img loading="lazy" src="' + img(cover(p)) + '" alt="">' +
      (p.campaignFlag ? '<span class="badge">限時活動</span>' : '') +
      '<div class="sold">已售 ' + soldOf(p) + ' 件</div></div>' +
      '<div class="content">' +
      '<div class="title">' + (p.isNew ? '<img src="' + img('../image/new/tag-new.png') + '">' : '') + esc(p.title) + '</div>' +
      '<div class="price"><span class="now nt' + (hasRange ? ' has-range' : '') + '">' + money(p.minPrice) + '</span>' + (showOri ? '<span class="ori">' + money(p.originalPrice) + '</span>' : '') + '</div>' +
      '<div class="btn-row"><button type="button" data-act="addon" data-id="' + p.id + '">加入購物車</button><span>倒數<em>' + leftOf(p) + '</em>組</span></div>' +
      '</div></div>';
  }
  function recCard(p) {
    return '<div class="rec-card" data-act="product" data-id="' + p.id + '"><img loading="lazy" src="' + img(cover(p)) + '">' +
      '<div class="t ellipsis">' + esc(p.title) + '</div>' +
      '<div class="rc-foot"><div class="p nt">' + money(p.minPrice) + '</div><button type="button" class="rc-add" data-act="addon" data-id="' + p.id + '">+ 加購</button></div></div>';
  }

  /* ==========================================================
     1. 首頁
     ========================================================== */
  function productMatchesNavTab(p, navId) {
    if (!p) return false;
    if (navId === 2509 || navId === 2510) return true; // 精選 / 新品展示全部后台发布商品
    var catPath = Array.isArray(p.catPath) ? p.catPath : [];
    var cat1 = catOf(p.id) || catPath[0] || '';
    var txt = (catPath.join(' ') + ' ' + (p.organize || '') + ' ' + (p.title || '')).toLowerCase();
    var isShoe = /鞋|shoe|sneaker|靴|涼鞋|凉鞋|拖鞋/.test(cat1 + ' ' + txt);
    var isBag = /包|袋|bag|tote|背囊|背包|斜跨|斜挎/.test(cat1 + ' ' + txt);
    var isApp = /服|衣|外套|夾克|夹克|馬甲|马甲|褲|裤|裙|t恤|西裝|西装|襯衫|衬衫|衛衣|卫衣|毛衣|針織|针织|羽絨|羽绒|風衣|风衣|背心|上衣/.test(cat1 + ' ' + txt);
    var hasFemale = p.gender === 2 || /女|淑女|裙|女士/.test(txt);
    var hasMale = p.gender === 1 || /男|男士/.test(txt);
    var isUnisex = !hasFemale && !hasMale || /情侶|情侣|男女|中性|通用/.test(txt);

    if (navId === 2511) return isApp && (hasFemale || isUnisex); // 女裝
    if (navId === 2569) return isApp && (hasMale || isUnisex); // 男裝
    if (navId === 2537) return isShoe && (hasFemale || isUnisex); // 女鞋
    if (navId === 2748) return isShoe && (hasMale || isUnisex); // 男鞋
    if (navId === 2552) return isBag && (hasFemale || isUnisex); // 女包
    if (navId === 2757) return isBag && (hasMale || isUnisex); // 男包
    return true;
  }

  function productMatchesSubCat(p, subName) {
    if (!p || !subName || subName === '全部商品') return true;
    var catPath = Array.isArray(p.catPath) ? p.catPath : [];
    var hay = (catPath.join(' ') + ' ' + (p.title || '') + ' ' + (p.tags || '')).toLowerCase();
    var rules = [
      [/長袖t恤/, /長袖|长袖|衛衣|卫衣|打底/],
      [/短袖t恤|t恤/, /t恤|短袖|tee|上衣/],
      [/洋裝/, /洋裝|洋装|連衣裙|连衣裙/],
      [/套裝/, /套裝|套装|兩件套|两件套|三件套/],
      [/裙裝|褲裝/, /裙|褲|裤/],
      [/襯衫/, /襯衫|衬衫|恤/],
      [/外套/, /外套|夾克|夹克|西裝|西装|馬甲|马甲|背心|風衣|风衣|羽絨|羽绒|衛衣|卫衣/],
      [/涼|拖鞋/, /涼鞋|凉鞋|拖鞋/],
      [/單鞋|豆豆鞋|皮鞋/, /單鞋|单鞋|皮鞋|樂福|豆豆/],
      [/高跟|雨鞋/, /高跟|雨鞋/],
      [/戶外鞋|靴子/, /戶外|户外|工裝|工装|靴|高幫|高帮/],
      [/休閒鞋|運動鞋/, /休閒鞋|休闲鞋|運動鞋|运动鞋|小白鞋|飛織|飞织|厚底|板鞋|慢跑|球鞋/],
      [/斜背包|胸包|腰包/, /斜背|斜跨|斜挎|胸包|腰包|月牙包|休閒包|休闲包/],
      [/側肩包|媽媽包/, /單肩|单肩|側肩|侧肩|托特|手提|媽媽包|女包/],
      [/後背包|后背包/, /後背|后背|雙肩|双肩|背包/],
      [/手拿|收納包/, /手拿|收納|收纳|零錢|卡包/]
    ];
    for (var i = 0; i < rules.length; i++) {
      if (rules[i][0].test(subName.toLowerCase())) return rules[i][1].test(hay);
    }
    var parts = subName.toLowerCase().split(/[\/\s]+/).filter(Boolean);
    return parts.some(function (tok) { return hay.indexOf(tok) > -1; });
  }

  function renderHome(preserveScroll) {
    var nav = D.nav.filter(function (n) { return n.isTopNavigation !== false; });
    var cur = nav.filter(function (n) { return n.id === S.cat; })[0] || nav[0];
    var subs = (cur.childrens || []).filter(function (c) { return c.isShow !== false; });
    var activeSubObj = S.sub ? subs.filter(function (s) { return s.id === S.sub; })[0] : null;
    var activeSubName = (activeSubObj && activeSubObj.name !== '全部商品') ? activeSubObj.name : '';

    var list = [];
    var totalCount = 0;
    var hasMore = false;
    var isLoadingTab = false;

    if (USE_SHOP_PAGINATION) {
      var feedKey = String(cur.id) + ':' + activeSubName;
      if (shopFeed.key !== feedKey) {
        shopFeed.key = feedKey;
        shopFeed.ids = [];
        shopFeed.page = 0;
        shopFeed.loaded = false;
        shopFeed.loading = true;
        fetchShopHomePage(cur.id, activeSubName, 1, false);
      }
      if (shopFeed.loaded && shopFeed.key === feedKey) {
        list = shopFeed.ids.map(function (id) { return PM[id]; }).filter(Boolean);
        totalCount = shopFeed.total || list.length;
        hasMore = shopFeed.page < shopFeed.totalPages && list.length < totalCount;
      } else if (cur.id === 2509 && !activeSubName && D.products.length) {
        list = D.products.slice(0, shopFeed.pageSize);
        totalCount = Number(D.productsTotal) || list.length;
        hasMore = totalCount > list.length;
      } else {
        isLoadingTab = true;
      }
    } else {
      var staticIds = HAS_SERVER_CATALOG ? [] : ((D.categoryProductIds && D.categoryProductIds[cur.id]) || []);
      var staticSet = {};
      staticIds.forEach(function (id) { staticSet[id] = true; });
      var dynamicIds = D.products.filter(function (p) {
        if (staticSet[p.id]) return false;
        if (cur.id === 2509 || cur.id === 2510) return true;
        return productMatchesNavTab(p, cur.id);
      }).map(function (p) { return p.id; });
      var ids = dynamicIds.concat(staticIds).filter(function (id, idx, arr) { return arr.indexOf(id) === idx; });
      if (activeSubObj && activeSubObj.name !== '全部商品') {
        ids = ids.filter(function (id) { return productMatchesSubCat(PM[id], activeSubObj.name); });
      }
      list = ids.map(function (id) { return PM[id]; }).filter(Boolean);
      totalCount = list.length;
    }

    var emptyMsg = (!activeSubObj && (cur.id === 2509 || cur.id === 2510))
      ? '暫無已審核上架商品，請先於後台審核通過搭配方案'
      : '「' + esc(activeSubObj ? activeSubObj.name : cur.name) + '」暫無已審核上架商品';
    var gridContent = isLoadingTab
      ? '<div class="sub-empty">正在載入「' + esc(activeSubObj ? activeSubObj.name : cur.name) + '」商品…</div>'
      : (list.length
          ? list.map(goodsCard).join('')
          : '<div class="sub-empty">' + emptyMsg +
            (activeSubObj ? '<div><button type="button" data-act="sub-reset">查看「' + esc(cur.name) + '」全部商品</button></div>' : '') + '</div>');

    var footerHtml = '';
    if (list.length) {
      if (USE_SHOP_PAGINATION && hasMore) {
        footerHtml = '<div class="list-load-more">' +
          '<button type="button" id="shopLoadMoreBtn" data-act="shop-load-more"' + (shopFeed.loadingMore ? ' disabled' : '') + '>' +
            (shopFeed.loadingMore ? '載入中…' : '載入更多商品') +
          '</button>' +
          '<div class="lm-meta">已顯示 ' + money(list.length) + ' / ' + money(totalCount) + ' 件商品</div>' +
        '</div>';
      } else {
        footerHtml = '<div class="list-end">— 已經到底啦' + (USE_SHOP_PAGINATION && totalCount > 0 ? ('（共 ' + money(totalCount) + ' 件）') : '') + ' —</div>';
      }
    }

    var html =
      '<div class="page home-page">' +
      '<header class="home-header fixed-top">' +
        '<div class="brand-bar">' +
          '<img class="brand-ico" src="' + img('../image/logo-72.png') + '" alt="逛逛運動">' +
          '<div class="home-search-pill" data-act="search"><img src="' + img('../image/news/20.png') + '" alt=""><span>搜尋外套、T恤、運動鞋、包袋…</span></div>' +
          '<a class="fp-btn" data-act="footprints"><img src="' + img('../image/footprints.png') + '" alt="">足跡</a>' +
        '</div>' +
        '<div class="cat-tabs"><div class="tabs hide-scroll" id="catTabs">' +
          nav.map(function (n) { return '<a class="tab' + (n.id === cur.id ? ' active' : '') + '" data-act="cat" data-id="' + n.id + '">' + esc(n.name) + '</a>'; }).join('') +
        '</div></div>' +
      '</header>' +
      '<div style="height:93px"></div>' +
      (subs.length ? '<div class="sub-cats hide-scroll">' + subs.map(function (s, i) {
        var on = S.sub ? S.sub === s.id : i === 0;
        return '<a class="sub-cat' + (on ? ' active' : '') + '" data-act="sub" data-id="' + s.id + '"><img src="' + img(s.thumb) + '"><span>' + esc(s.name) + '</span></a>';
      }).join('') + '</div>' : '') +
      (cur.id === 2509 ? '<div class="home-banner"><img src="' + img('../image/banners/top_freight_banner.jpg') + '"></div>' : '') +
      '<div class="notice-bar"><span class="tag">公告</span><span class="ellipsis">全館 <b>單筆滿NT$900免運</b> · 支持7-11取貨付款 / 宅配到府</span></div>' +
      '<div class="goods-grid">' + gridContent + '</div>' +
      footerHtml +
      tabbar('home') +
      '</div>';
    root.innerHTML = html;
    var act = document.querySelector('#catTabs .tab.active');
    if (act) act.scrollIntoView({ inline: 'center', block: 'nearest' });
    window.scrollTo(0, preserveScroll ? (S.homeScroll || 0) : (S.homeScroll || 0));
  }

  /* ==========================================================
     2. 商品詳情
     ========================================================== */
  var DS = null; // 詳情頁當前狀態
  function renderDetail(p) {
    addFootprint(p.id);
    if (!DS || DS.pid !== p.id) {
      DS = { pid: p.id, v1: null, v2: null, ship: 'sea', qty: 1 };
    }
    var sku = DS.v1 != null ? findSku(p, DS.v1, DS.v2) : null;
    var imgs = (p.carouselImages && p.carouselImages.length ? p.carouselImages : [cover(p)]);
    var details = p.detailImages && p.detailImages.length ? p.detailImages : imgs;
    var recs = D.products.filter(function (x) { return x.id !== p.id; }).slice(0, 9);
    var off = p.originalPrice > 0 ? Math.round((p.minPrice / p.originalPrice) * 100) / 10 : 10;
    var fav = S.favs.indexOf(p.id) > -1;
    var attrs = Array.isArray(p.productAttributes) ? p.productAttributes : [];

    var html =
      '<div class="page detail-page">' +
      '<header class="sub-header transparent fixed-top" id="dHeader">' +
        '<a class="hd-btn" data-act="back"><img src="' + img('../image/new/back.png') + '"></a>' +
        '<div class="hd-title">商品詳情</div>' +
        '<a class="hd-btn" data-act="tab" data-v="home"><img src="' + img('../image/news/home-44.png') + '"></a>' +
      '</header>' +
      '<div class="swiper"><div class="track hide-scroll" id="swTrack">' +
        imgs.map(function (u) { return '<div class="slide"><img src="' + img(u) + '"></div>'; }).join('') +
      '</div><div class="pid">商品編號：' + p.id + '</div><div class="dots" id="swInd">' +
        imgs.map(function (u, i) { return '<i' + (i === 0 ? ' class="on"' : '') + '></i>'; }).join('') + '</div></div>' +

      '<div class="d-price"><div class="dp-row"><div><span class="now nt">' + money(p.minPrice) + '</span>' + (Number(p.originalPrice) > Number(p.minPrice) ? '<s>NT$' + money(p.originalPrice) + '</s>' : '') + '</div>' +
        '<span class="buyers">' + soldOf(p) + '人已訂購</span></div>' +
        '<div class="low">' + (Number(p.maxPrice) > Number(p.minPrice) ? ('海運低至 NT$' + money(p.minPrice) + ' · 空運 NT$' + money(p.maxPrice)) : ('全館特惠價 NT$' + money(p.minPrice))) + '</div>' +
        '<div class="coupon"><span class="hb"></span><span class="ct">您的新人專屬 <em>8折券</em> ' + (S.coupon ? '已領取' : '待領取') + '</span>' +
        '<button data-act="coupon"' + (S.coupon ? ' disabled' : '') + '>' + (S.coupon ? '已領取' : '領取') + '</button></div></div>' +

      '<div class="blk"><div class="d-title">' + (p.isNew ? '<img class="tag-new" src="' + img('../image/new/tag-new.png') + '">' : '') + esc(p.title) + '</div>' +
        '<div class="d-sub"><span>' + (off < 10 ? off + '折' : '特價') + '</span><span>7天鑑賞期</span><span>貨到付款</span>' + (p.campaignFlag ? '<span>限時活動</span>' : '') + '</div>' +
        '<div class="d-sold"><span>已售 ' + soldOf(p) + ' 件</span><span>僅剩 ' + leftOf(p) + ' 組</span></div></div>' +

      '<div class="blk">' +
        '<div class="cell" data-act="sku" data-mode="both"><div class="cl">已選</div><div class="cc">' + (sku ? esc(skuText(p, sku)) + '，' + DS.qty + '件，' + (DS.ship === 'air' ? '空運' : '海運') : (attrs.length ? '請選擇 ' + attrs.map(function (a) { return esc(a.name); }).join(' / ') : '默認規格，點擊選擇數量')) + '</div><div class="cr">›</div></div>' +
        '<div class="cell"><div class="cl">配送</div><div class="cc">7-11超商取貨 / 宅配到府<div class="gray">海運約 7-12 天到貨 · 空運約 3-6 天到貨</div></div></div>' +
        '<div class="cell"><div class="cl">運費</div><div class="cc">單筆滿 NT$900 免運，未滿運費 NT$40</div></div>' +
        '<div class="cell"><div class="cl">支付</div><div class="cc"><div class="pay-icons"><span class="pill">貨到付款</span>' +
          '<img src="' + img('../image/visa.png') + '"><img src="' + img('../image/MasterCard.png') + '"><img src="' + img('../image/jcb.png') + '"><img src="' + img('../image/new/jkopay.png') + '"></div></div></div>' +
      '</div>' +

      (p.productComments && p.productComments.length ? '<div class="blk"><div class="sec-title">買家評價<small>' + p.productComments.reduce(function (a, c) { return a + c.commentCount; }, 0) + '條評價 ›</small></div>' +
        '<div class="cm-tags">' + p.productComments.map(function (c) { return '<span>' + esc(c.content) + '<em>(' + c.commentCount + ')</em></span>'; }).join('') + '</div></div>' : '') +

      (p.paramRows && p.paramRows.length ? '<div class="blk"><div class="sec-title">商品參數</div><table class="params">' +
        p.paramRows.map(function (r) { var k = Array.isArray(r) ? r[0] : (r && r.label); var v = Array.isArray(r) ? r[1] : (r && r.value); return '<tr><td>' + esc(k || '') + '</td><td>' + esc(v || '') + '</td></tr>'; }).join('') + '</table></div>' : '') +

      '<div class="blk"><div class="sec-title">商品詳情</div>' + (p.description ? '<p style="font-size:13px;color:#555;margin-bottom:8px">' + esc(p.description) + '</p>' : '') +
        (API && p._fullLoaded === false && !(p.detailImages && p.detailImages.length) ? '<div style="font-size:12px;color:#999;padding:4px 0 8px">正在載入完整詳情圖與規格參數…</div>' : '') +
        '<div class="detail-imgs">' + details.map(function (u) { return '<img loading="lazy" src="' + img(u) + '">'; }).join('') + '</div></div>' +

      '<div class="blk policy"><div class="sec-title">購物須知</div><img loading="lazy" src="' + img('../image/banners/instructions.jpg') + '"></div>' +

      '<div class="blk"><div class="sec-title">為你推薦</div><div class="rec-grid">' + recs.map(recCard).join('') + '</div></div>' +

      '<footer class="d-footer fixed-bottom">' +
        '<a class="ic" data-act="tab" data-v="home"><img src="' + img('../image/tabbar/home.png') + '">首頁</a>' +
        '<a class="ic" data-act="fav" data-id="' + p.id + '"><img src="' + (fav ? img('../image/tech/like-active.png') : img('../image/tech/like.png')) + '">' + (fav ? '已收藏' : '收藏') + '</a>' +
        '<a class="ic" data-act="tab" data-v="cart"><img src="' + img('../image/tabbar/cart.png') + '">購物車' + (cartCount() ? '<i class="badge-num">' + cartCount() + '</i>' : '') + '</a>' +
        '<div class="btns">' +
          '<button class="air" data-act="sku" data-mode="both" data-ship="air"><b class="nt">' + money(p.maxPrice) + '</b><span>空運加購</span></button>' +
          '<button class="sea" data-act="sku" data-mode="both" data-ship="sea"><b class="nt">' + money(p.minPrice) + '</b><span>海運加購</span></button>' +
        '</div>' +
      '</footer>' +
      '</div>';
    root.innerHTML = html;
    window.scrollTo(0, 0);

    var track = document.getElementById('swTrack'), dots = document.querySelectorAll('#swInd i');
    track.addEventListener('scroll', function () {
      var idx = Math.round(track.scrollLeft / track.clientWidth);
      for (var i = 0; i < dots.length; i++) dots[i].className = i === idx ? 'on' : '';
    });
  }
  function renderDetailKeepScroll() {
    var y = window.scrollY;
    renderDetail(PM[DS.pid]);
    window.scrollTo(0, y);
  }
  window.addEventListener('scroll', function () {
    var h = document.getElementById('dHeader');
    if (h) h.classList.toggle('transparent', window.scrollY < 200);
  });

  /* ==========================================================
     3. 選擇規格彈層
     ========================================================== */
  var SK = null; // { mode: cart|buy|both|edit, cartKey }
  function autoPreselectSku(p, st) {
    if (!p || !st || st.v1 != null || st.v2 != null) return;
    var attrs = Array.isArray(p.productAttributes) ? p.productAttributes : [];
    var skus = Array.isArray(p.productSkus) ? p.productSkus : [];
    if (!attrs.length || !skus.length) return;
    var inStock = skus.filter(function (s) { return Number(s.inventory) > 0; });
    if (!inStock.length) return;
    if (attrs.length === 1) {
      var availV1 = (attrs[0].productAttributeValues || []).filter(function (v) {
        return inStock.some(function (s) { return s.productAttributeValueId1 === v.id; });
      });
      if (availV1.length === 1) st.v1 = availV1[0].id;
      return;
    }
    // 雙屬性：自動預選首個有貨主屬性（顏色）以展示對應實圖；若該色僅 1 個有貨尺碼則順帶預選
    var firstV1 = inStock[0].productAttributeValueId1;
    if (firstV1 != null) {
      st.v1 = firstV1;
      var availV2 = inStock.filter(function (s) { return s.productAttributeValueId1 === firstV1 && s.productAttributeValueId2 != null; });
      var uniqV2 = [];
      availV2.forEach(function (s) { if (uniqV2.indexOf(s.productAttributeValueId2) < 0) uniqV2.push(s.productAttributeValueId2); });
      if (uniqV2.length === 1) st.v2 = uniqV2[0];
    }
  }
  function openSku(mode, cartKey) {
    var p, st;
    if (mode === 'edit') {
      var item = S.cart.filter(function (c) { return c.key === cartKey; })[0];
      if (!item) return;
      p = PM[item.pid];
      var s0 = p.productSkus.filter(function (s) { return s.id === item.skuId; })[0];
      st = { pid: p.id, v1: s0.productAttributeValueId1, v2: s0.productAttributeValueId2, ship: item.ship, qty: item.qty };
    } else {
      p = PM[DS.pid];
      st = DS;
      autoPreselectSku(p, st);
    }
    SK = { mode: mode, cartKey: cartKey, st: st };
    drawSku();
  }
  function valueAvailable(p, idx, vid, st) {
    var skus = Array.isArray(p && p.productSkus) ? p.productSkus : [];
    var attrs = Array.isArray(p && p.productAttributes) ? p.productAttributes : [];
    // 主屬性（顏色）只要該顏色下有任一有貨 SKU 就允許直接切換，避免切色死鎖
    if (idx === 0) {
      return skus.some(function (s) {
        return s.productAttributeValueId1 === vid && Number(s.inventory) > 0;
      });
    }
    return skus.some(function (s) {
      if (s.productAttributeValueId2 !== vid) return false;
      return (st.v1 == null || attrs.length < 2 || s.productAttributeValueId1 === st.v1) && Number(s.inventory) > 0;
    });
  }
  function firstAvailableSecondVal(p, v1) {
    var attrs = Array.isArray(p && p.productAttributes) ? p.productAttributes : [];
    if (attrs.length < 2) return null;
    var skus = Array.isArray(p && p.productSkus) ? p.productSkus : [];
    var hit = skus.filter(function (s) {
      return s.productAttributeValueId1 === v1 && Number(s.inventory) > 0 && s.productAttributeValueId2 != null;
    })[0];
    return hit ? hit.productAttributeValueId2 : null;
  }
  function maxSkuQty(p, st) {
    var attrs = Array.isArray(p && p.productAttributes) ? p.productAttributes : [];
    var sku = (!attrs.length || (st.v1 != null && (attrs.length < 2 || st.v2 != null))) ? findSku(p, st.v1, st.v2) : null;
    if (!sku) return 99;
    var inv = Math.floor(Number(sku.inventory) || 0);
    return Math.max(1, Math.min(99, inv));
  }
  function drawSku() {
    var st = SK.st, p = PM[st.pid];
    var attrs = Array.isArray(p && p.productAttributes) ? p.productAttributes : [];
    var sku = (!attrs.length || (st.v1 != null && (attrs.length < 2 || st.v2 != null))) ? findSku(p, st.v1, st.v2) : null;
    var maxQty = maxSkuQty(p, st);
    if (sku && st.qty > maxQty) st.qty = maxQty;
    var price = skuPrice(p, sku, st.ship);
    var colorSku = !sku && st.v1 != null && Array.isArray(p.productSkus)
      ? p.productSkus.filter(function (s) { return s.productAttributeValueId1 === st.v1 && s.productImageUrl; })[0]
      : null;
    var pic = (sku && sku.productImageUrl) || (colorSku && colorSku.productImageUrl) || cover(p);
    var missing = attrs.filter(function (a, i) { return (i === 0 ? st.v1 : st.v2) == null; }).map(function (a) { return a.name; });
    var addr = S.address ? (S.address.type === 'store' ? '7-11 ' + S.address.store : S.address.city + S.address.area) : '請選擇收貨地址';

    var foot;
    if (SK.mode === 'both') foot = '<div class="btn-pair"><button style="background:var(--orange-grad)" data-act="sku-ok" data-mode="cart">加入購物車</button><button style="background:var(--pink-grad)" data-act="sku-ok" data-mode="buy">立即購買</button></div>';
    else foot = '<button class="btn-main' + (SK.mode === 'cart' ? ' orange' : '') + '" data-act="sku-ok" data-mode="' + SK.mode + '">' + (SK.mode === 'cart' ? '加入購物車' : SK.mode === 'buy' ? '立即購買' : '確定') + '</button>';

    var stockLine = sku
      ? ('庫存 ' + money(sku.inventory) + ' 件 · ' + (st.ship === 'air' ? '空運價' : '海運價'))
      : ('請選擇規格查看庫存 · ' + (st.ship === 'air' ? '空運價' : '海運價'));
    var inner =
      '<a class="close" data-act="close-layer">×</a>' +
      '<div class="sheet-body">' +
        '<div class="sku-head"><img class="pic" src="' + img(pic) + '"><div class="info">' +
          '<div class="p1 nt">' + money(price) + (Number(p.originalPrice) > Number(price) ? '<s>NT$' + money(p.originalPrice) + '</s>' : '') + '</div>' +
          '<div class="p2">' + stockLine + '</div>' +
          '<div class="p3 ellipsis">' + (sku ? '已選：' + esc(skuText(p, sku)) : '請選擇 ' + missing.join(' / ')) + '</div>' +
        '</div></div>' +
        '<div class="sku-addr"><img src="' + img('../image/new/address.png') + '"><span class="ellipsis">配送至：' + esc(addr) + '</span></div>' +
        p.productAttributes.map(function (a, i) {
          var cur = i === 0 ? st.v1 : st.v2;
          return '<div class="sku-group"><div class="gt">' + esc(a.name) + '</div><div class="opts">' +
            a.productAttributeValues.map(function (v) {
              var ok = valueAvailable(p, i, v.id, st);
              return '<a class="opt' + (cur === v.id ? ' active' : '') + (ok ? '' : ' disabled') + '" data-act="opt" data-i="' + i + '" data-id="' + v.id + '">' + esc(v.value) + '</a>';
            }).join('') + '</div></div>';
        }).join('') +
        '<div class="sku-group"><div class="gt">運輸方式</div><div class="opts">' +
          '<a class="opt ship' + (st.ship === 'sea' ? ' active' : '') + '" data-act="ship" data-v="sea"><b>海運 NT$' + money(skuPrice(p, sku, 'sea')) + '</b><small>約 7-12 天到貨，更划算</small></a>' +
          '<a class="opt ship' + (st.ship === 'air' ? ' active' : '') + '" data-act="ship" data-v="air"><b>空運 NT$' + money(skuPrice(p, sku, 'air')) + '</b><small>約 3-6 天到貨，更快速</small></a>' +
        '</div></div>' +
        '<div class="qty-row"><div class="gt">購買數量</div><div class="stepper">' +
          '<button data-act="qty" data-d="-1"' + (st.qty <= 1 ? ' disabled' : '') + '>−</button><input readonly value="' + st.qty + '"><button data-act="qty" data-d="1"' + (sku && st.qty >= maxQty ? ' disabled' : '') + '>+</button></div></div>' +
      '</div>' +
      '<div class="sheet-foot">' + foot + '</div>';

    // 已打開時只更新面板內容：不重建遮罩/面板，避免動畫重播和滾動位置丟失
    var sheet = document.getElementById('skuSheet');
    if (sheet) {
      var body = sheet.querySelector('.sheet-body');
      var top = body ? body.scrollTop : 0;
      sheet.innerHTML = inner;
      body = sheet.querySelector('.sheet-body');
      if (body) body.scrollTop = top;
    } else {
      layer('<div class="mask" data-act="close-layer"></div><div class="sheet" id="skuSheet">' + inner + '</div>');
    }
  }
  function confirmSku(mode) {
    var st = SK.st, p = PM[st.pid];
    var attrs = Array.isArray(p && p.productAttributes) ? p.productAttributes : [];
    var sku = (!attrs.length || (st.v1 != null && (attrs.length < 2 || st.v2 != null))) ? findSku(p, st.v1, st.v2) : null;
    if (!sku) {
      var missing = attrs.filter(function (a, i) { return (i === 0 ? st.v1 : st.v2) == null; }).map(function (a) { return a.name; });
      return toast(missing.length ? ('請選擇 ' + missing.join(' / ')) : '暫無可售規格');
    }
    var inv = Math.floor(Number(sku.inventory) || 0);
    if (inv <= 0) return toast('當前規格已售完，請選擇其他規格');
    var cappedQty = Math.max(1, Math.min(99, inv, Math.floor(Number(st.qty) || 1)));
    st.qty = cappedQty;
    if (SK.mode === 'edit') {
      var item = S.cart.filter(function (c) { return c.key === SK.cartKey; })[0];
      item.skuId = sku.id; item.ship = st.ship; item.qty = cappedQty;
      item.key = sku.id + '_' + st.ship;
      if (S.targetKey === SK.cartKey) S.targetKey = item.key;
      S.setIdx = 0; S.bundleClosed = false; BC = null; BC_KEY = null;
      mergeCart(); persist(); closeLayers(); renderCart(); return toast('已修改規格');
    }
    var key = sku.id + '_' + st.ship;
    var exist = S.cart.filter(function (c) { return c.key === key; })[0];
    var addedAt = Date.now();
    var clampedNote = '';
    if (exist) {
      var nextQty = exist.qty + cappedQty;
      if (nextQty > inv) {
        nextQty = Math.min(99, inv);
        clampedNote = '（已達最大庫存 ' + inv + ' 件）';
      }
      exist.qty = Math.min(99, nextQty); exist.checked = true; exist.addedAt = addedAt;
    } else S.cart.unshift({ key: key, pid: p.id, skuId: sku.id, ship: st.ship, qty: cappedQty, checked: true, addedAt: addedAt });
    S.targetKey = null; S.setIdx = 0; S.bundleClosed = false; BC = null; BC_KEY = null;
    if (mode === 'buy') S.cart.forEach(function (c) { c.checked = c.key === key; });
    persist();
    closeLayers();
    if (mode === 'buy') return go('/cart');
    if (/^#\/cart/.test(location.hash)) { S.cartScroll = window.scrollY; renderCart(); }
    else if (/^#\/p\//.test(location.hash)) renderDetail(p);
    else if (/^#\/favs/.test(location.hash)) renderFavs();
    else { var yHome = window.scrollY; renderHome(); window.scrollTo(0, yHome); }
    toast('已加入購物車' + clampedNote);
  }
  function mergeCart() {
    var map = {}, out = [];
    S.cart.forEach(function (c) {
      if (map[c.key]) {
        map[c.key].qty += c.qty;
        if ((c.addedAt || 0) > (map[c.key].addedAt || 0)) map[c.key].addedAt = c.addedAt;
      } else { map[c.key] = c; out.push(c); }
    });
    S.cart = out;
  }

  /* ==========================================================
     4. 購物車 / 結算
     ========================================================== */
  function cartTotals() {
    var items = S.cart.map(function (c) {
      var p = PM[c.pid]; if (!p) return null;
      var sku = p.productSkus.filter(function (s) { return s.id === c.skuId; })[0];
      return { c: c, p: p, sku: sku, price: skuPrice(p, sku, c.ship) };
    }).filter(Boolean);
    var sel = items.filter(function (x) { return x.c.checked; });
    var bsel = S.bundles.filter(function (b) { return b.checked; });
    var normal = sel.reduce(function (a, x) { return a + x.price * x.c.qty; }, 0);
    var bList = bsel.reduce(function (a, b) { return a + bundleList(b) * b.qty; }, 0);
    var bPay = bsel.reduce(function (a, b) { return a + b.price * b.qty; }, 0);
    // MVP：套裝與優惠券互斥，折價券只作用於非套裝商品（PRD §3.7）
    var coupon = S.coupon && normal > 0 ? Math.round(normal * 0.2) : 0;
    var payGoods = normal + bPay; // 免運門檻：套裝金額計入
    var freight = (sel.length || bsel.length) ? freightOf(payGoods) : 0;
    var qty = sel.reduce(function (a, x) { return a + x.c.qty; }, 0) + bsel.reduce(function (a, b) { return a + b.items.length * b.qty; }, 0);
    return { items: items, sel: sel, bsel: bsel, normal: normal, bList: bList, bPay: bPay, bSave: bList - bPay, coupon: coupon,
      goods: normal + bList, payGoods: payGoods, freight: freight, total: payGoods + freight - coupon, qty: qty };
  }

  function renderCart() {
    var T = cartTotals(), items = T.items, A = S.address;
    var hasAny = items.length + S.bundles.length > 0;
    var allOn = hasAny && T.sel.length === items.length && T.bsel.length === S.bundles.length;
    var lack = Math.max(0, freeShipAt() - T.payGoods);
    ensureCard();

    var title = !hasAny ? '購物車'
      : lack > 0 ? '還差<em>NT$' + money(lack) + '</em>免運費' : '已享<em>免運費</em>';

    var body;
    if (!hasAny) {
      body =
        '<div class="empty-cart"><img src="' + img('../image/icon-cart-empty-210421.png') + '"><div>購物車空空如也～</div><button data-act="tab" data-v="home">去逛逛選購商品</button></div>' +
        (D.products.length ? '<div class="ct-card" style="padding:12px"><div class="sec-title">猜你喜歡</div><div class="rec-grid">' + D.products.slice(0, 12).map(recCard).join('') + '</div></div>' : '');
    } else {
      // 順手買：排除購物車 / 套裝中已有的商品
      var used = usedPids();
      if (BC) BC.recs.forEach(function (r) { r.items.forEach(function (it) { used.push(it.pid); }); }); // 套裝候選不在順手買重複出現
      var pool = D.products.filter(function (p) { return used.indexOf(p.id) < 0; });
      var addN = S.addOnMore ? 6 : 2;
      var addOns = [];
      for (var i = 0; i < addN && i < pool.length; i++) addOns.push(pool[(S.addOnPage * 2 + i) % pool.length]);

      var checkedPairables = S.cart.filter(function (c) { return c.checked && isPairableCartLine(c); });
      var attachMode = checkedPairables.length > 1;
      var addonOpen = !BC || S.addOnOpen;
      var addonHtml = '';
      if (addOns.length) {
        if (!addonOpen) {
          addonHtml = '<div class="ct-card ct-addon is-collapsed"><div class="ao-hd"><span><em>順手</em>買1件</span><a data-act="addon-toggle">展開</a></div>' +
            '<div class="ao-hint">先看套裝搭配，順手買已先收起</div></div>';
        } else {
          addonHtml = '<div class="ct-card ct-addon"><div class="ao-hd"><span><em>順手</em>買1件</span>' +
            (BC ? '<span class="ao-ops"><a data-act="swap">換一組</a><a data-act="addon-toggle">收起</a></span>' : '<a data-act="swap">換一組<i class="rf">↻</i></a>') +
            '</div>' +
            addOns.map(function (p) {
              return '<div class="ao-item"><img src="' + img(cover(p)) + '" data-act="product" data-id="' + p.id + '"><div class="ib">' +
                '<div class="t ellipsis">' + esc(p.title) + '</div><div class="pct">' + (80 + seed(p.id, 19)) + '%用戶順手買</div>' +
                '<div class="bt"><span class="pr">NT$' + money(p.minPrice) + '</span><button data-act="addon" data-id="' + p.id + '">加入</button></div></div></div>';
            }).join('') +
            '<a class="more" data-act="more-rec">' + (S.addOnMore ? '收起推薦<i class="up"></i>' : '查看更多推薦<i class="dn"></i>') + '</a></div>';
        }
      }

      body =
        // 地址
        '<div class="ct-addr" data-act="address"><img class="ai" src="' + img('../image/new/address.png') + '"><div class="at">' +
          (A ? '<div class="n">' + esc(A.name) + '&nbsp;&nbsp;' + esc(A.phone) + '</div><div class="d">' +
            (A.type === 'store' ? '[7-11取貨] ' + esc(A.store) + '門市' : '[宅配] ' + esc(A.city + A.area + A.detail)) + '</div>'
            : '<div class="n">請填寫收貨地址</div><div class="d">支持 7-11 超商取貨 / 宅配到府</div>') +
        '</div><span class="arr"></span></div>' +

        // 商品列表（套裝分組在前）
        '<div class="ct-card ct-goods">' +
        S.bundles.map(bundleGroupHtml).join('') +
        items.map(function (x) {
          var eligible = isPairableCartLine(x.c);
          var isTarget = BC && BC.lineKey === x.c.key;
          var catBadge = (eligible && x.c.checked && checkedPairables.length > 1 && !isTarget)
            ? '<div class="ct-cat-row"><a class="ct-target-btn" data-act="b-target" data-k="' + x.c.key + '">為這件搭配</a></div>'
            : '';
          var maxItemQty = x.sku ? Math.max(1, Math.min(99, Math.floor(Number(x.sku.inventory) || 0))) : 99;
          return '<div class="' + (attachMode ? 'ct-item-wrap' : '') + '">' +
            '<div class="ct-item"><a class="ck' + (x.c.checked ? ' on' : '') + '" data-act="check" data-k="' + x.c.key + '"></a>' +
              '<img class="pic" src="' + img((x.sku && x.sku.productImageUrl) || cover(x.p)) + '" data-act="product" data-id="' + x.p.id + '">' +
              '<div class="ib">' + catBadge + '<div class="ct-item-hd"><div class="t ellipsis">' + esc(x.p.title) + '</div><a class="ct-del" data-act="del" data-k="' + x.c.key + '" title="刪除此商品">刪除</a></div>' +
                '<div class="spec" data-act="edit-sku" data-k="' + x.c.key + '"><span class="ellipsis">' + esc(skuText(x.p, x.sku)) + ' / ' + (x.c.ship === 'air' ? '空運' : '海運') + '</span><i class="dn"></i></div>' +
                '<div class="pr">NT$' + money(x.price) + '</div></div>' +
              '<div class="ct-step"><button data-act="cqty" data-k="' + x.c.key + '" data-d="-1">−</button><span>' + x.c.qty + '</span><button data-act="cqty" data-k="' + x.c.key + '" data-d="1"' + (x.c.qty >= maxItemQty ? ' disabled' : '') + '>+</button></div>' +
            '</div>' +
            (attachMode && isTarget ? bundleCardHtml(true) : '') +
            '</div>';
        }).join('') +
        '<a class="again" data-act="tab" data-v="home">再選一款<i>+</i></a></div>' +

        // 老客套裝推薦卡片（單件主商品時放在商品列表下方）
        (!attachMode ? bundleCardHtml(false) : '') +

        // 沒有套裝卡時，順手買維持原位；有套裝卡時改到付款方式之後並先收起
        (!BC ? addonHtml : '') +

        // 明細表（PRD §4.8：增加「套裝優惠」行與退貨規則提示）
        '<div class="ct-title" id="ctDetail">明細表</div><div class="ct-card ct-sum">' +
          '<div class="row"><span>商品總金額</span><b>NT$' + money(T.goods) + '</b></div>' +
          (T.bSave > 0 ? '<div class="row"><span>套裝優惠</span><b class="red">−NT$' + money(T.bSave) + '</b></div>' : '') +
          '<div class="row" data-act="coupon-input"><span>折價券</span>' + (T.coupon ? '<b class="red">新人8折券 −NT$' + money(T.coupon) + '</b>' : '<span class="gray">' + (S.coupon && T.bsel.length && !T.normal ? '套裝商品不適用折價券' : '輸入折價券號') + '<i class="arr"></i></span>') + '</div>' +
          '<div class="row"><span>運費</span><b><i class="q" data-act="freight-tip">?</i>NT$' + T.freight + '</b></div>' +
          '<div class="row"><span>總計</span><b>NT$' + money(T.total) + '</b></div>' +
          (T.bsel.length ? '<div class="row link" data-act="b-rule"><span>套裝商品退貨規則</span><span class="gray"><i class="arr"></i></span></div>' : '') +
        '</div>' +

        // 付款方式
        '<div class="ct-title">付款方式</div><div class="ct-card ct-pay">' +
          '<div class="pi" data-act="pay" data-v="cod"><span class="ck' + (S.pay === 'cod' ? ' on' : '') + '"></span><div class="pc"><div class="pn">貨到付款<i class="q" data-act="cod-tip">?</i></div><div class="ps">請您注意簽收, 以免影響您在平臺的信用</div></div></div>' +
          '<div class="pi" data-act="pay" data-v="card"><span class="ck' + (S.pay === 'card' ? ' on' : '') + '"></span><div class="pc"><div class="pn">信用卡<span class="cards">' +
            ['visa.png', 'jcb.png', 'MasterCard.png', 'American-Express.png', 'discover.png'].map(function (f) { return '<img src="' + img('../image/' + f) + '">'; }).join('') +
            '</span></div><div class="ps orange">信用卡付款享隨機立減, 最高可減NT$99</div></div></div>' +
          '<div class="pi" data-act="pay" data-v="jko"><span class="ck' + (S.pay === 'jko' ? ' on' : '') + '"></span><div class="pc"><div class="pn">街口支付<img class="jko" src="' + img('../image/new/jkopay.png') + '"></div><div class="ps orange">支付享隨機立減, 最高可減NT$99</div></div></div>' +
        '</div>' +

        (BC ? addonHtml : '') +

        // 訂單留言
        '<div class="ct-title">訂單留言</div><div class="ct-card ct-note"><textarea id="note" maxlength="200" placeholder="填寫備註(非必填項)">' + esc(S.note) + '</textarea><div class="cnt" id="noteCnt">' + S.note.length + '/200</div></div>';
    }

    root.innerHTML =
      '<div class="page cart-page' + (hasAny ? '' : ' empty') + '">' +
      '<header class="ct-header fixed-top"><a class="back" data-act="back"></a><div class="ttl">' + title + '</div>' +
        '<a class="kf" data-act="kefu"><img src="' + img('../image/kefu.png') + '"><span>客服</span></a></header>' +
      '<div style="height:46px"></div>' + body +
      (hasAny ?
        '<footer class="ct-footer fixed-bottom"><a class="all" data-act="check-all"><span class="ck' + (allOn ? ' on' : '') + '"></span>全選</a>' +
        '<div class="tot"><b class="nt">' + money(T.total) + '</b><a data-act="show-detail">查看明細<i class="up"></i></a></div>' +
        '<button class="submit" id="ctSubmitBtn" data-act="submit"' + (T.sel.length || T.bsel.length ? '' : ' disabled') + '>結帳(' + T.qty + ')</button></footer>'
        : tabbar('cart')) +
      '</div>';
    if (S.scrollBundleId) {
      var gid = S.scrollBundleId;
      S.scrollBundleId = null;
      var gel = document.getElementById('bg-' + gid);
      if (gel) {
        var top = gel.getBoundingClientRect().top + window.pageYOffset - 52;
        window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
      }
    } else {
      window.scrollTo(0, S.cartScroll || 0);
    }
    S.cartScroll = 0;
    var oldToast = document.getElementById('gg-toast');
    if (oldToast) oldToast.innerHTML = '';
    if (BC && BC.stockNote) {
      var stockMsg = BC.stockNote;
      BC.stockNote = '';
      setTimeout(function () { toast(stockMsg, 2200); }, 80);
    }
    var note = document.getElementById('note');
    if (note) note.addEventListener('input', function () { S.note = note.value; document.getElementById('noteCnt').textContent = note.value.length + '/200'; });
    if (BC && !viewed[BC_KEY]) {
      viewed[BC_KEY] = 1;
      var t0 = cardTotals();
      track('bundle_view', { template_id: BC.tpl.id, mode: BC.mode, list_total: t0.list, bundle_price: t0.price });
      fbq('trackCustom', 'BundleView', { template_id: BC.tpl.id, value: t0.price, currency: 'TWD' });
    }
  }

  /* ==========================================================
     5. 老客套裝搭配推薦（PRD §3 / §4 + 多商品服裝過濾 & 智能車內湊套）
     ========================================================== */
  var B = window.GG_BUNDLE || null;
  var BC = null, BC_KEY = null, viewed = {};
  var CIRCLED = ['①', '②', '③', '④', '⑤'];

  function track(ev, params) {
    try { console.log('[track]', ev, params || {}); } catch (e) {}
    if (API && typeof API.trackEvent === 'function') {
      API.trackEvent(ev, params || {});
    }
  }
  function fbq() { try { console.log.apply(console, ['[fbq]'].concat([].slice.call(arguments))); } catch (e) {} }

  function listPrice(p, skuOrId) {
    if (!p) return 0;
    var sku = skuOrId && typeof skuOrId === 'object'
      ? skuOrId
      : (skuOrId != null && p.productSkus ? p.productSkus.filter(function (s) { return s.id === skuOrId; })[0] : null);
    if (sku) return Number(sku.depletionPrice) || Number(sku.appPrice) || Number(sku.price) || Number(p.minPrice) || Number(p.maxPrice) || Number(p.originalPrice) || 0;
    return Number(p.minPrice) || Number(p.maxPrice) || Number(p.originalPrice) || 0;
  }
  function normCat(c) {
    var s = String(c || '').trim();
    if (!s) return '';
    if (s === '服装' || s === '服裝' || /上衣|外套|衛衣|卫衣|T恤|夾克|夹克|馬甲|马甲|西裝|西装|襯衫|衬衫|洋裝|洋装|連衣裙|连衣裙|褲|裤|裙|服/.test(s)) return '服裝';
    if (s === '运动鞋' || s === '運動鞋' || /鞋|靴|拖/.test(s)) return '運動鞋';
    if (s === '包袋' || /包|袋/.test(s)) return '包袋';
    return s;
  }
  function catPathOf(pid) {
    var p = PM[pid];
    if (p && Array.isArray(p.catPath) && p.catPath.length) return p.catPath;
    if (BOOT && BOOT.catTreeMap && Array.isArray(BOOT.catTreeMap[pid])) return BOOT.catTreeMap[pid];
    return [];
  }
  function catOf(pid) {
    var raw = (B && B.categories && B.categories[pid]) || '';
    if (!raw) {
      var cp = catPathOf(pid);
      raw = cp[0] || '';
    }
    if (!raw && PM[pid]) {
      var t = String(PM[pid].title || '');
      if (/鞋|靴|小白鞋|跑鞋|運動鞋|运动鞋|男鞋|女鞋/.test(t)) raw = '運動鞋';
      else if (/包|袋|托特|月牙包|背包|斜跨/.test(t)) raw = '包袋';
      else if (/衣|褲|裤|裙|外套|夾克|夹克|馬甲|马甲|西裝|西装|T恤|衛衣|卫衣|襯衫|衬衫/.test(t)) raw = '服裝';
    }
    return normCat(raw) || raw || null;
  }
  function isApparel(pid) { return catOf(pid) === '服裝'; }
  function isPairableCat(pid) {
    var c = catOf(pid);
    return c === '服裝' || c === '運動鞋' || c === '包袋';
  }
  function detectGenderSimple(p) {
    if (!p) return 'unisex';
    if (Number(p.gender) === 1) return 'male';
    if (Number(p.gender) === 2) return 'female';
    var cp = catPathOf(p.id).join(' ');
    var text = cp + ' ' + String(p.title || '') + ' ' + String(p.tags || '');
    if (/情侶|情侣|男女|中性|通用/.test(text)) return 'unisex';
    var hasF = /女裝|女装|女鞋|女包|女士|女款|女生|小西裝|小西装|洋裝|洋装|連衣裙|连衣裙|短裙|半身裙/.test(text);
    var hasM = /男裝|男装|男鞋|男包|男士|男款|男生/.test(text);
    if (hasF && !hasM) return 'female';
    if (hasM && !hasF) return 'male';
    return 'unisex';
  }
  function genderCompatible(gMain, gCand) {
    if (gMain === 'unisex' || gCand === 'unisex') return true;
    return gMain === gCand;
  }
  function isLegacyOutfitLookUrl(u) {
    return /(?:^|\/)image\/outfits\//i.test(String(u || '').trim());
  }
  function normalizeLookUrl(u) {
    var s = String(u || '').trim();
    if (!s || isLegacyOutfitLookUrl(s)) return '';
    if (/^image\//.test(s)) return '../' + s;
    return s;
  }
  function brandOf(pid) { return (B && B.brands[pid]) || '逛逛自營'; }
  function shortVal(v) { var s = String(v).trim().split(/[\s【（(]/)[0]; return s || String(v); }
  function isSizeAttr(name) { return /尺碼|尺码|尺寸|規格|规格|碼數|码数|鞋碼|鞋码|size/i.test(String(name || '')); }
  function selIdx(p) {
    var attrs = Array.isArray(p && p.productAttributes) ? p.productAttributes : [];
    for (var i = 0; i < attrs.length; i++) if (isSizeAttr(attrs[i].name)) return i;
    return 0;
  }
  function skuBy(p, si, selVid, otherVid) {
    var v = [null, null]; v[si] = selVid;
    if (p.productAttributes.length > 1) v[1 - si] = otherVid;
    return findSku(p, v[0], v[1]);
  }
  function soldOutVal(p, val) { var s = B.soldOutSizes && B.soldOutSizes[p.id]; return !!(s && s.indexOf(shortVal(val)) > -1); }
  function optionList(p, si, other) {
    var attr = p && p.productAttributes && p.productAttributes[si];
    if (!attr || !Array.isArray(attr.productAttributeValues)) return [];
    return attr.productAttributeValues.map(function (v) {
      var sku = skuBy(p, si, v.id, other);
      return { id: v.id, label: shortVal(v.value), ok: !!sku && sku.inventory > 0 && !soldOutVal(p, v.value) };
    });
  }
  function skuShort(p, sku) {
    if (!sku) return '';
    var names = [];
    (p && p.productAttributes || []).forEach(function (a, i) {
      var vid = i === 0 ? sku.productAttributeValueId1 : sku.productAttributeValueId2;
      (a.productAttributeValues || []).forEach(function (v) { if (v.id === vid) names.push(shortVal(v.value)); });
    });
    return names.join(' / ');
  }
  // 推薦候選：優先匹配用戶常用尺碼，若無該尺碼（如女碼/鞋碼/新品）自動降級取首個有貨規格
  function looksLikeSize(label) { return /^(XXS|XS|S|M|L|\d?XL|均碼|均码|\d{2}(\.5)?)$/i.test(String(label || '').trim()); }
  function candidateItem(pid) {
    var p = PM[pid];
    if (!p) return null;
    var attrs = Array.isArray(p.productAttributes) ? p.productAttributes : [];
    var skus = Array.isArray(p.productSkus) ? p.productSkus : [];
    if (!attrs.length) {
      var firstOk = skus.filter(function (s) { return s.inventory > 0; })[0] || null;
      return firstOk ? { pid: pid, skuId: firstOk.id, size: '' } : null;
    }
    var si = selIdx(p), hasSize = isSizeAttr(attrs[si] && attrs[si].name || '');
    var others = attrs.length > 1 ? (attrs[1 - si].productAttributeValues || []).map(function (v) { return v.id; }) : [null];
    var pref = B && B.user && B.user.sizePref ? B.user.sizePref[catOf(pid)] : null;
    var fallbackHit = null;
    for (var c = 0; c < others.length; c++) {
      var opts = optionList(p, si, others[c]);
      // 「規格」也可能是顏色/型號：只有選項本身是尺碼時才按常用尺碼優先匹配
      var realSize = hasSize && opts.some(function (x) { return looksLikeSize(x.label); });
      if (realSize && pref) {
        var prefHit = opts.filter(function (x) { return x.label === pref && x.ok; })[0];
        if (prefHit) {
          var prefSku = skuBy(p, si, prefHit.id, others[c]);
          if (prefSku) return { pid: pid, skuId: prefSku.id, size: prefHit.label };
        }
      }
      if (!fallbackHit) {
        var anyOk = opts.filter(function (x) { return x.ok; })[0];
        if (anyOk) {
          var anySku = skuBy(p, si, anyOk.id, others[c]);
          if (anySku) fallbackHit = { pid: pid, skuId: anySku.id, size: realSize ? anyOk.label : '' };
        }
      }
    }
    if (fallbackHit) return fallbackHit;
    var directSku = skus.filter(function (s) { return s.inventory > 0; })[0] || null;
    return directSku ? { pid: pid, skuId: directSku.id, size: '' } : null;
  }
  function hasStock(pid) { return PM[pid] && (PM[pid].productSkus || []).some(function (s) { return s.inventory > 0; }); }
  function usedPids() {
    var u = S.cart.map(function (c) { return c.pid; });
    S.bundles.forEach(function (b) { b.items.forEach(function (i) { u.push(i.pid); }); });
    return u;
  }
  function bundleList(b) { return b.items.reduce(function (a, i) { return a + i.list; }, 0); }

  function itemSellable(it) {
    if (!it || !PM[it.pid]) return false;
    if (B && B.justSoldOut && B.justSoldOut.indexOf(it.pid) > -1) return false;
    if (B && B.blacklist && B.blacklist.indexOf(it.pid) > -1) return false;
    var p = PM[it.pid];
    var sku = (p.productSkus || []).filter(function (s) { return s.id === it.skuId; })[0];
    if (!sku || !(sku.inventory > 0)) return false;
    if (it.size && soldOutVal(p, it.size)) return false;
    return true;
  }
  function lineSellable(c) {
    if (!c || !PM[c.pid]) return false;
    if (B && B.justSoldOut && B.justSoldOut.indexOf(c.pid) > -1) return false;
    if (B && B.blacklist && B.blacklist.indexOf(c.pid) > -1) return false;
    var sku = (PM[c.pid].productSkus || []).filter(function (s) { return s.id === c.skuId; })[0];
    return !!(sku && sku.inventory > 0);
  }
  function nextSellableIndex(r, from) {
    if (!r || !r.items || !r.items.length) return -1;
    for (var n = 1; n <= r.items.length; n++) {
      var j = (from + n) % r.items.length;
      if (itemSellable(r.items[j])) return j;
    }
    return -1;
  }
  function ensureAddedAt() {
    S.cart.forEach(function (c, i) { if (!c.addedAt) c.addedAt = i + 1; });
  }
  function newestLine(list) {
    var best = null;
    list.forEach(function (c) {
      if (!best || (c.addedAt || 0) >= (best.addedAt || 0)) best = c;
    });
    return best;
  }
  function getApprovedPairedSets() {
    var bootPairs = (window.GG_BOOTSTRAP && Array.isArray(window.GG_BOOTSTRAP.pairedSets))
      ? window.GG_BOOTSTRAP.pairedSets
      : ((B && Array.isArray(B.pairedSets)) ? B.pairedSets : []);
    return bootPairs.filter(function (r) {
      return r && r.auditStatus !== 'pending' && r.enabled !== false;
    });
  }
  function hasAnyPublishedPairFor(pid) {
    var n = Number(pid);
    return getApprovedPairedSets().some(function (r) {
      if (Number(r.mainPid) === n) return true;
      return Array.isArray(r.matchPids) && r.matchPids.some(function (mp) { return Number(mp) === n; });
    });
  }
  function isPairableCartLine(c) {
    return !!(c && PM[c.pid] && (isApparel(c.pid) || hasAnyPublishedPairFor(c.pid) || isPairableCat(c.pid)));
  }
  // 搭配主商品：已勾選可搭配商品（服裝/鞋履/包袋/後台已發布搭配商品）裡最近加入的那件；使用者點「為這件搭配」後沿用該選擇
  function selectMainLine() {
    ensureAddedAt();
    var checked = S.cart.filter(function (c) { return c.checked; });
    var pool = checked.filter(isPairableCartLine);
    if (!pool.length) return null;
    if (S.targetKey) {
      var hit = pool.filter(function (c) { return c.key === S.targetKey; })[0];
      if (hit) return hit;
    }
    return newestLine(pool);
  }

  function colorAttrIdx(p) {
    if (!p || !Array.isArray(p.productAttributes)) return -1;
    for (var i = 0; i < p.productAttributes.length; i++) {
      if (/顏色|颜色|color|colour|色/i.test(p.productAttributes[i].name || '')) return i;
    }
    return p.productAttributes.length ? 0 : -1;
  }
  function skuColorOf(p, sku) {
    if (!p || !sku) return null;
    var ci = colorAttrIdx(p);
    var attrs = Array.isArray(p.productAttributes) ? p.productAttributes : [];
    if (ci >= 0 && attrs[ci] && Array.isArray(attrs[ci].productAttributeValues)) {
      var vid = ci === 0 ? (sku.productAttributeValueId1 || sku.attrValId1) : (sku.productAttributeValueId2 || sku.attrValId2);
      var hit = attrs[ci].productAttributeValues.filter(function (v) { return String(v.id) === String(vid); })[0];
      if (hit) return { id: hit.id, name: shortVal(hit.value) };
    }
    var fallback = shortVal(sku.attrVal1 || sku.name || '');
    return fallback ? { id: sku.id, name: fallback } : null;
  }
  function sameColor(c1, c2) {
    if (!c1 || !c2) return false;
    if (c1.id != null && c2.id != null && String(c1.id) === String(c2.id)) return true;
    var n1 = shortVal(c1.name || c1.rawName || '');
    var n2 = shortVal(c2.name || c2.rawName || '');
    return !!(n1 && n2 && n1 === n2);
  }
  function skuSizeLabel(p, sku) {
    if (!p || !sku) return '';
    var attrs = Array.isArray(p.productAttributes) ? p.productAttributes : [];
    var si = selIdx(p);
    if (!attrs[si] || !isSizeAttr(attrs[si].name || '')) return '';
    var svid = si === 0 ? sku.productAttributeValueId1 : sku.productAttributeValueId2;
    var valObj = (attrs[si].productAttributeValues || []).filter(function (v) { return v.id === svid; })[0];
    var lbl = valObj ? shortVal(valObj.value) : '';
    return looksLikeSize(lbl) ? lbl : '';
  }
  function candidateItemForColor(pid, targetColor) {
    var p = PM[pid];
    if (!p) return null;
    var attrs = Array.isArray(p.productAttributes) ? p.productAttributes : [];
    if (!targetColor || !attrs.length) return candidateItem(pid);
    var si = selIdx(p), hasSize = isSizeAttr(attrs[si] && attrs[si].name || '');
    var pref = B && B.user && B.user.sizePref ? B.user.sizePref[catOf(pid)] : null;
    var colorSkus = (p.productSkus || []).filter(function (s) {
      return sameColor(skuColorOf(p, s), targetColor);
    });
    if (!colorSkus.length) return candidateItem(pid);
    var sellableSkus = colorSkus.filter(function (s) { return s.inventory > 0; });
    if (!sellableSkus.length) return candidateItem(pid);
    if (hasSize && pref) {
      for (var i = 0; i < sellableSkus.length; i++) {
        var sk = sellableSkus[i];
        var svid = si === 0 ? sk.productAttributeValueId1 : sk.productAttributeValueId2;
        var valObj = (attrs[si].productAttributeValues || []).filter(function (v) { return v.id === svid; })[0];
        if (valObj && shortVal(valObj.value) === pref && !soldOutVal(p, valObj.value)) {
          return { pid: pid, skuId: sk.id, size: pref, color: targetColor };
        }
      }
    }
    var firstSellable = sellableSkus.filter(function (sk) {
      var lbl = skuSizeLabel(p, sk);
      return !lbl || !soldOutVal(p, lbl);
    })[0] || sellableSkus[0];
    return { pid: pid, skuId: firstSellable.id, size: skuSizeLabel(p, firstSellable), color: targetColor };
  }
  // 3 級後台搭配匹配：1) 主品+同色精確命中 2) 搭配品+同色反向命中 3) 同 SPU 跨色兜底
  function activePairedSetsFor(linePid, lineColor) {
    var approved = getApprovedPairedSets();
    if (!approved.length) return [];
    var pidNum = Number(linePid);
    var mainGender = detectGenderSimple(PM[linePid]);
    var tier1 = [], tier2 = [], tier3 = [];

    function makeEntry(r, tier, isMainRole) {
      var companions = [];
      var seen = {};
      seen[pidNum] = true;
      function pushComp(cid, tColor) {
        var cn = Number(cid);
        if (!cn || seen[cn] || !PM[cn]) return;
        seen[cn] = true;
        companions.push({ pid: cn, targetColor: tColor || null });
      }
      if (isMainRole) {
        (r.matchPids || []).forEach(function (mpid) {
          var mc = (r.matchColors && (r.matchColors[mpid] || r.matchColors[String(mpid)])) || null;
          pushComp(mpid, mc);
        });
      } else {
        pushComp(r.mainPid, r.mainColor || null);
        (r.matchPids || []).forEach(function (mpid) {
          var mc = (r.matchColors && (r.matchColors[mpid] || r.matchColors[String(mpid)])) || null;
          pushComp(mpid, mc);
        });
      }
      if (!companions.length) return null;
      var genderOk = companions.every(function (c) { return genderCompatible(mainGender, detectGenderSimple(PM[c.pid])); });
      return {
        pair: r,
        tier: tier,
        isMainRole: isMainRole,
        genderOk: genderOk,
        companions: companions,
        lookUrl: normalizeLookUrl(r.modelLookUrl || r.flatlayUrl || '')
      };
    }

    approved.forEach(function (r) {
      var isMain = Number(r.mainPid) === pidNum;
      var matchList = Array.isArray(r.matchPids) ? r.matchPids.map(Number) : [];
      var inMatches = !isMain && matchList.indexOf(pidNum) > -1;
      if (!isMain && !inMatches) return;

      if (isMain) {
        var exactMainColor = !r.mainColor || !lineColor || sameColor(r.mainColor, lineColor);
        var eMain = makeEntry(r, exactMainColor ? 1 : 3, true);
        if (eMain) (exactMainColor ? tier1 : tier3).push(eMain);
      } else {
        var mcSelf = (r.matchColors && (r.matchColors[pidNum] || r.matchColors[String(pidNum)])) || null;
        var exactMatchColor = !mcSelf || !lineColor || sameColor(mcSelf, lineColor);
        var eMatch = makeEntry(r, exactMatchColor ? 2 : 3, false);
        if (eMatch) (exactMatchColor ? tier2 : tier3).push(eMatch);
      }
    });

    function sortEntries(arr) {
      return arr.sort(function (a, b) {
        if (a.genderOk !== b.genderOk) return (b.genderOk ? 1 : 0) - (a.genderOk ? 1 : 0);
        if (a.isMainRole !== b.isMainRole) return (b.isMainRole ? 1 : 0) - (a.isMainRole ? 1 : 0);
        return (b.pair.isLive ? 1 : 0) - (a.pair.isLive ? 1 : 0);
      });
    }
    function dedupEntries(arr) {
      var seenSig = {}, out = [];
      arr.forEach(function (en) {
        var sig = en.companions.map(function (c) { return c.pid + ':' + ((c.targetColor && c.targetColor.name) || ''); }).sort().join('|');
        if (seenSig[sig]) return;
        seenSig[sig] = true;
        out.push(en);
      });
      return out;
    }

    if (tier1.length) return dedupEntries(sortEntries(tier1));
    if (tier2.length) return dedupEntries(sortEntries(tier2));
    if (tier3.length) return dedupEntries(sortEntries(tier3));
    return [];
  }

  function seasonCompatSimple(s1, s2) {
    if (!s1 || !s2 || s1 === 'all_season' || s2 === 'all_season') return true;
    return !((s1 === 'summer' && s2 === 'winter') || (s1 === 'winter' && s2 === 'summer'));
  }

  function wearSlotCompatSimple(mainSlot, candSlot) {
    if (!mainSlot || !candSlot || mainSlot === 'other' || candSlot === 'other') return true;
    if (candSlot === 'non_wearable') return false;
    if (mainSlot === 'onepiece' && (candSlot === 'onepiece' || candSlot === 'bottom' || candSlot === 'top_mid' || candSlot === 'top_inner')) return false;
    if ((mainSlot === 'bottom' || mainSlot === 'top_mid' || mainSlot === 'top_inner') && candSlot === 'onepiece') return false;
    if (mainSlot === 'bottom' && candSlot === 'bottom') return false;
    if (mainSlot === 'shoes' && candSlot === 'shoes') return false;
    if (mainSlot === 'bag' && candSlot === 'bag') return false;
    if (mainSlot === 'outerwear' && candSlot === 'outerwear') return false;
    if (mainSlot === 'top_mid' && candSlot === 'top_mid') return false;
    if (mainSlot === 'top_inner' && candSlot === 'top_inner') return false;
    return true;
  }

  function buildDynamicSlots(line, mp, F) {
    var mainCat = catOf(line.pid) || '服裝';
    var mainGender = detectGenderSimple(mp);
    var mainSlot = (mp && mp.wearSlot) || '';
    var mainSeason = (mp && mp.season) || 'all_season';
    var baseSlots = (F && Array.isArray(F.slots)) ? F.slots : [];
    var prefByCat = { '服裝': [], '運動鞋': [], '包袋': [249878, 249453] };
    baseSlots.forEach(function (s) {
      var nc = normCat(s.name) || '服裝';
      if (!prefByCat[nc]) prefByCat[nc] = [];
      (s.pool || []).forEach(function (id) {
        if (prefByCat[nc].indexOf(id) < 0) prefByCat[nc].push(id);
      });
    });

    function filterByCompat(rawIds) {
      var genderOk = rawIds.filter(function (id) { return genderCompatible(mainGender, detectGenderSimple(PM[id])); });
      var base = genderOk.length ? genderOk : rawIds;
      var fullOk = base.filter(function (id) {
        var cp = PM[id];
        return cp && wearSlotCompatSimple(mainSlot, cp.wearSlot || '') && seasonCompatSimple(mainSeason, cp.season || 'all_season');
      });
      return fullOk.length ? fullOk : base;
    }

    function poolForCat(targetCat) {
      var rawIds = (prefByCat[targetCat] || []).slice();
      (D.products || []).forEach(function (p) {
        if (catOf(p.id) === targetCat && rawIds.indexOf(p.id) < 0) rawIds.push(p.id);
      });
      rawIds = rawIds.filter(function (id) { return id !== line.pid && !!PM[id]; });
      return filterByCompat(rawIds);
    }

    var apparelPool = poolForCat('服裝');
    var shoePool = poolForCat('運動鞋');
    var bagPool = poolForCat('包袋');

    var apparelSlotName = (mainSlot === 'top_inner' || mainSlot === 'top_mid') ? '下裝/外套'
      : (mainSlot === 'bottom' ? '上衣/外套'
      : (mainSlot === 'onepiece' ? '外套/開衫'
      : (mainCat === '服裝' ? '下裝/內搭' : '服裝')));
    var slotApparel = apparelPool.length ? { name: apparelSlotName, cat: '服裝', pool: apparelPool } : null;
    var slotShoe = shoePool.length ? { name: '運動鞋', cat: '運動鞋', pool: shoePool } : null;
    var slotBag = bagPool.length ? { name: '包袋', cat: '包袋', pool: bagPool } : null;

    var rawVariants;
    if (mainCat === '運動鞋') {
      rawVariants = [
        [slotApparel, slotBag],
        [slotApparel],
        [slotBag]
      ];
    } else if (mainCat === '包袋') {
      rawVariants = [
        [slotApparel, slotShoe],
        [slotApparel],
        [slotShoe]
      ];
    } else {
      rawVariants = [
        [slotApparel, slotShoe],
        [slotApparel, slotShoe, slotBag],
        [slotShoe, slotBag],
        [slotShoe]
      ];
    }

    var seenVar = {}, variants = [];
    rawVariants.forEach(function (list) {
      var clean = list.filter(Boolean);
      if (!clean.length) return;
      var k = clean.map(function (s) { return s.cat; }).join('+');
      if (seenVar[k]) return;
      seenVar[k] = true;
      variants.push(clean);
    });
    return variants;
  }

  function ensureCard() {
    var F = B && B.bundle;
    var line = selectMainLine();
    var count = S.bundles.filter(function (b) { return b.tplId === (F && F.id); }).reduce(function (a, b) { return a + b.qty; }, 0);
    if (!F || F.enabled === false || !line || count >= B.maxPerOrder || S.bundleClosed) { BC = null; BC_KEY = null; return null; }

    var mp = PM[line.pid];
    var msku = (mp.productSkus || []).filter(function (s) { return s.id === line.skuId; })[0];
    var mainColor = skuColorOf(mp, msku);
    var usedNow = S.cart.filter(function (c) { return c.checked && c.key !== line.key; });

    // Tier 1-3：優先匹配後台已通過搭配庫（主品同色 → 搭配品同色 → 同款跨色兜底）
    var backendEntries = activePairedSetsFor(line.pid, mainColor);
    var builtBackend = [];
    backendEntries.forEach(function (entry) {
      var pair = entry.pair;
      var claimedKeys = {};
      var recs = entry.companions.map(function (comp) {
        var mpid = comp.pid;
        var targetC = comp.targetColor;
        var inCartLine = usedNow.filter(function (c) {
          if (claimedKeys[c.key] || Number(c.pid) !== Number(mpid) || !lineSellable(c)) return false;
          var cp = PM[c.pid], csku = (cp.productSkus || []).filter(function (s) { return s.id === c.skuId; })[0];
          return !targetC || entry.tier === 3 || sameColor(skuColorOf(cp, csku), targetC);
        })[0];
        if (inCartLine) {
          claimedKeys[inCartLine.key] = true;
          var fp = PM[inCartLine.pid], fsku = (fp.productSkus || []).filter(function (k) { return k.id === inCartLine.skuId; })[0];
          return {
            name: catOf(mpid) || '搭配',
            inCart: { key: inCartLine.key, pid: inCartLine.pid, skuId: inCartLine.skuId, ship: inCartLine.ship, price: skuPrice(fp, fsku, inCartLine.ship) },
            items: [],
            idx: 0,
            switched: false
          };
        }
        var ci = candidateItemForColor(mpid, targetC);
        if (!ci || !itemSellable(ci)) ci = candidateItem(mpid);
        if (!ci || !itemSellable(ci)) return null;
        return {
          name: (targetC && targetC.name ? (catOf(mpid) || '搭配') + '·' + targetC.name : (catOf(mpid) || '搭配')),
          inCart: null,
          items: [ci],
          idx: 0,
          switched: false
        };
      }).filter(Boolean);
      if (recs.length) builtBackend.push({ entry: entry, recs: recs });
    });

    if (builtBackend.length) {
      var setCount = builtBackend.length;
      var activeIdx = (S.setIdx || 0) % setCount;
      var picked = builtBackend[activeIdx];
      var pair = picked.entry.pair;
      var recsByColor = picked.recs;

      var colorSig = line.key + '|c:' + (mainColor ? mainColor.id : '') + '|pair:' + pair.id + '|t' + picked.entry.tier + '|' +
        recsByColor.map(function (r) { return r.inCart ? r.inCart.key : r.items[0].skuId; }).join(',');
      if (BC && BC_KEY === colorSig) return BC;

      var mainPriceC = skuPrice(mp, msku, line.ship);
      var listTotalC = mainPriceC + recsByColor.reduce(function (a, r) {
        return a + (r.inCart ? r.inCart.price : listPrice(PM[r.items[0].pid], r.items[0].skuId));
      }, 0);
      var missingC = recsByColor.filter(function (r) { return !r.inCart; }).length;
      var rateC = typeof pair.rate === 'number' ? pair.rate : F.rate;
      BC = {
        tpl: Object.assign({}, F, { name: pair.tplName || pair.name || F.name, rate: rateC }),
        lineKey: line.key,
        busy: false,
        mode: missingC === 0 ? 'merge_all' : missingC === 1 ? 'lack_one' : 'normal',
        main: { pid: mp.id, skuId: line.skuId, ship: line.ship, price: mainPriceC, color: mainColor },
        price: Math.round(listTotalC * rateC / 10) * 10,
        recs: recsByColor,
        lookUrl: picked.entry.lookUrl || '',
        pairCode: pair.code || '',
        pairName: pair.name || '',
        matchTier: picked.entry.tier,
        colorLabel: mainColor ? mainColor.name : '',
        colorSetCount: setCount,
        colorSetIdx: activeIdx,
        stockNote: ''
      };
      BC_KEY = colorSig;
      return BC;
    }

    // Tier 4：後台尚未配置該商品的已審搭配時，沿用原型智能跨品類槽位搭配（性別一致 + 有貨兜底）
    var setVariants = buildDynamicSlots(line, mp, F);
    if (!setVariants.length) { BC = null; BC_KEY = null; return null; }
    var activeVarIdx = (S.setIdx || 0) % setVariants.length;
    var activeSlots = setVariants[activeVarIdx];

    var mainGender = detectGenderSimple(mp);
    var detectInCart = S.cart.filter(function (c) { return c.checked; }).length >= 2;
    var claimedCartKeys = {};
    var slotMatches = activeSlots.map(function (s) {
      if (!detectInCart) return null;
      var found = S.cart.filter(function (c) {
        return c.checked && !claimedCartKeys[c.key] && c.key !== line.key && c.pid !== line.pid &&
          lineSellable(c) && genderCompatible(mainGender, detectGenderSimple(PM[c.pid])) &&
          (catOf(c.pid) === s.cat || s.pool.indexOf(c.pid) > -1);
      })[0];
      if (!found) return null;
      claimedCartKeys[found.key] = true;
      var fp = PM[found.pid], fsku = (fp.productSkus || []).filter(function (k) { return k.id === found.skuId; })[0];
      return { key: found.key, pid: found.pid, skuId: found.skuId, ship: found.ship, price: skuPrice(fp, fsku, found.ship) };
    });

    var sig = line.key + '|dyn' + activeVarIdx + '|' + slotMatches.map(function (m) { return m ? m.key : '-'; }).join(',');
    if (BC && BC_KEY === sig) return BC;

    var used = usedPids();
    var bundleOnlyUsed = [line.pid];
    S.bundles.forEach(function (b) { b.items.forEach(function (i) { bundleOnlyUsed.push(i.pid); }); });
    slotMatches.forEach(function (m) { if (m) bundleOnlyUsed.push(m.pid); });
    var pickedPids = {};
    pickedPids[line.pid] = true;
    slotMatches.forEach(function (m) { if (m) pickedPids[m.pid] = true; });

    var recs = activeSlots.map(function (s, idx) {
      if (slotMatches[idx]) {
        return { name: s.name, inCart: slotMatches[idx], items: [], idx: 0, switched: false };
      }
      var primaryIds = s.pool.filter(function (pid) { return used.indexOf(pid) < 0 && !pickedPids[pid]; });
      var raw = primaryIds.map(candidateItem).filter(Boolean);
      var droppedDefault = raw.length > 0 && !itemSellable(raw[0]);
      var items = raw.filter(itemSellable).slice(0, 5);
      if (!items.length) {
        var fallbackIds = s.pool.filter(function (pid) { return bundleOnlyUsed.indexOf(pid) < 0 && !pickedPids[pid]; });
        items = fallbackIds.map(candidateItem).filter(itemSellable).slice(0, 5);
      }
      if (items.length) pickedPids[items[0].pid] = true;
      return { name: s.name, inCart: null, items: items, idx: 0, switched: droppedDefault && items.length > 0 };
    }).filter(function (r) { return r.inCart || r.items.length; });
    if (!recs.length) { BC = null; BC_KEY = null; return null; }
    var stockNames = [];
    recs.forEach(function (r) { if (!r.inCart && r.switched) stockNames.push(r.name); });

    var missingCount = recs.filter(function (r) { return !r.inCart; }).length;
    var mode = missingCount === 0 ? 'merge_all' : missingCount === 1 ? 'lack_one' : 'normal';
    var mainPrice = skuPrice(mp, msku, line.ship);
    var listTotal = mainPrice + recs.reduce(function (a, r) {
      return a + (r.inCart ? r.inCart.price : listPrice(PM[r.items[r.idx].pid], r.items[r.idx].skuId));
    }, 0);
    BC = {
      tpl: F, lineKey: line.key, busy: false, mode: mode,
      main: { pid: mp.id, skuId: line.skuId, ship: line.ship, price: mainPrice, color: mainColor },
      price: Math.round(listTotal * F.rate / 10) * 10, // 套裝價在卡片生成時固定，換款不變（PRD §3.5）
      recs: recs,
      lookUrl: '',
      pairCode: '',
      pairName: '精選穿搭' + (recs.length + 1) + '件組',
      matchTier: 4,
      colorLabel: mainColor ? mainColor.name : '',
      colorSetCount: setVariants.length,
      colorSetIdx: activeVarIdx,
      stockNote: stockNames.length ? '這款剛剛售完，已換成相似有貨款' : ''
    };
    BC_KEY = sig;
    return BC;
  }
  function recItem(r) { return r.items[r.idx]; }
  function cardTotals() {
    var list = BC.main.price + BC.recs.reduce(function (a, r) {
      var ri = !r.inCart ? recItem(r) : null;
      return a + (r.inCart ? r.inCart.price : listPrice(PM[ri.pid], ri.skuId));
    }, 0);
    return { list: list, price: BC.price, saving: Math.max(0, list - BC.price) };
  }
  function outfitCounts() {
    var add = BC.recs.filter(function (r) { return !r.inCart; }).length;
    var inCart = 1 + BC.recs.length - add;
    return { add: add, inCart: inCart, total: inCart + add };
  }
  function projectedPay() {
    var T = cartTotals();
    var consume = {};
    function bump(k) { if (k) consume[k] = (consume[k] || 0) + 1; }
    bump(BC.lineKey);
    BC.recs.forEach(function (r) { if (r.inCart) bump(r.inCart.key); });
    var deduct = 0;
    T.items.forEach(function (x) {
      var n = consume[x.c.key] || 0;
      if (n && x.c.checked) deduct += x.price * Math.min(n, x.c.qty);
    });
    return T.payGoods - deduct + BC.price;
  }
  function shipHintHtml() {
    var th = freeShipAt();
    var now = cartTotals().payGoods;
    var after = projectedPay();
    if (after >= th && now < th) return '<span class="ship">湊齊後可享免運</span>';
    if (after >= th) return '<span class="ship">可享免運</span>';
    return '<span class="ship">湊齊後還差 NT$' + money(Math.max(0, th - after)) + ' 免運</span>';
  }
  function leadTextHtml() {
    var t = cardTotals();
    var c = outfitCounts();
    var path = c.add === 0 ? '車裡已齊、一鍵加購' : ('再加 ' + c.add + ' 件湊套');
    return '<div class="bd-path">' + path + '</div><div class="bd-save">省 NT$' + money(t.saving) + shipHintHtml() + '</div>';
  }
  function ctaLabel() { return outfitCounts().add === 0 ? '一鍵加購' : '一鍵加入'; }
  function skuImg(pid, skuId) {
    var p = PM[pid];
    if (!p) return '';
    var sku = skuId ? (p.productSkus || []).filter(function (s) { return s.id === skuId; })[0] : null;
    return (sku && sku.productImageUrl) || cover(p);
  }
  function outfitLookUrl(pids) {
    var looks = (B && B.outfitLooks) || {};
    var key = pids.slice().sort(function (a, b) { return a - b; }).join('_');
    var exact = looks[key];
    return exact ? normalizeLookUrl(exact) : '';
  }
  function currentOutfitEntries() {
    if (!BC) return [];
    var mp = PM[BC.main.pid];
    var msku = (mp.productSkus || []).filter(function (s) { return s.id === BC.main.skuId; })[0];
    var list = [{
      role: '主品',
      isMain: true,
      inCart: true,
      slotIdx: -1,
      swapCount: 0,
      swapIdx: 0,
      pid: BC.main.pid,
      skuId: BC.main.skuId,
      title: mp.title,
      spec: skuShort(mp, msku),
      price: BC.main.price,
      attrs: 'data-act="b-quick" data-id="' + mp.id + '" data-ck="' + BC.lineKey + '"'
    }];
    BC.recs.forEach(function (r, idx) {
      if (r.inCart) {
        var cp = PM[r.inCart.pid];
        var csku = (cp.productSkus || []).filter(function (s) { return s.id === r.inCart.skuId; })[0];
        list.push({
          role: '車內',
          isMain: false,
          inCart: true,
          slotIdx: idx,
          swapCount: 0,
          swapIdx: 0,
          pid: r.inCart.pid,
          skuId: r.inCart.skuId,
          title: cp.title,
          spec: skuShort(cp, csku),
          price: r.inCart.price,
          attrs: 'data-act="b-quick" data-id="' + cp.id + '" data-ck="' + r.inCart.key + '"'
        });
      } else {
        var it = recItem(r), rp = PM[it.pid];
        var rsku = (rp.productSkus || []).filter(function (s) { return s.id === it.skuId; })[0];
        var sellable = r.items.filter(itemSellable);
        list.push({
          role: r.name,
          isMain: false,
          inCart: false,
          slotIdx: idx,
          swapCount: sellable.length,
          swapIdx: Math.min(r.idx + 1, sellable.length),
          pid: it.pid,
          skuId: it.skuId,
          title: rp.title,
          spec: skuShort(rp, rsku) || it.size || '',
          price: listPrice(rp, rsku),
          attrs: 'data-act="b-quick" data-id="' + rp.id + '" data-slot="' + idx + '"'
        });
      }
    });
    return list;
  }
  function outfitLookHtml(anim) {
    var entries = currentOutfitEntries();
    if (!entries.length) return '';
    var lookUrl = (BC && BC.lookUrl) || outfitLookUrl(entries.map(function (e) { return e.pid; }));
    return '<div class="bd-look is-unified' + (anim ? ' swap-in' : '') + '" id="bdLook">' +
      (lookUrl
        ? '<div class="bd-look-media" data-act="b-look-zoom">' +
            '<img src="' + img(lookUrl) + '" alt="整套上身效果">' +
            '<span class="look-badge">整套圖</span>' +
            '<span class="look-zoom">放大</span>' +
          '</div>'
        : '') +
      '<div class="bd-u-items">' +
        entries.map(function (e) {
          var cls = e.isMain ? ' is-main' : (e.inCart ? ' is-incart' : '');
          var specLabel = e.spec ? (esc(e.spec) + ' ▾') : (e.inCart ? '車內已有' : '選規格 ▾');
          return '<div class="bd-u-item' + cls + '" ' + e.attrs + '>' +
            '<img src="' + img(skuImg(e.pid, e.skuId)) + '" alt="">' +
            '<div class="bd-u-body">' +
              '<div class="bd-u-top">' +
                '<span class="bd-u-tag">' + esc(e.role) + '</span>' +
                '<span class="bd-u-title ellipsis">' + esc(e.title) + '</span>' +
              '</div>' +
              '<div class="bd-u-bot">' +
                '<span class="bd-u-spec">' + specLabel + '</span>' +
                '<span class="bd-u-pr">NT$' + money(e.price) + '</span>' +
                (!e.inCart && e.swapCount > 1
                  ? '<button type="button" class="bd-u-swap" data-act="b-swap" data-i="' + e.slotIdx + '">↻ 換款</button>'
                  : '') +
              '</div>' +
            '</div>' +
          '</div>';
        }).join('') +
      '</div>' +
    '</div>';
  }
  function openLookZoom(pids, price, listTotal, entries, customLookUrl) {
    var lookUrl = normalizeLookUrl(customLookUrl) || outfitLookUrl(pids);
    if (!lookUrl) return;
    var itemsHtml = (entries || []).map(function (e) {
      return '<div class="lz-item"><img src="' + img(skuImg(e.pid, e.skuId)) + '" alt="">' +
        '<div class="lz-txt"><span class="lz-role">' + esc(e.role) + '</span><span class="lz-name ellipsis">' + esc(e.title) + '</span></div></div>';
    }).join('');
    layer('<div class="mask lz-mask" data-act="close-layer"></div>' +
      '<div class="look-lightbox">' +
        '<a class="lz-close" data-act="close-layer">×</a>' +
        '<div class="lz-photo"><img src="' + img(lookUrl) + '" alt="整套上身效果"><span class="look-badge">整套上身效果</span></div>' +
        '<div class="lz-bar">' +
          '<div class="lz-items">' + itemsHtml + '</div>' +
          (price ? '<div class="lz-price"><span>套裝價 <b>NT$' + money(price) + '</b></span>' +
            (listTotal && listTotal > price ? '<em>省 NT$' + money(listTotal - price) + '</em>' : '') + '</div>' : '') +
        '</div>' +
      '</div>');
  }
  function miniHtml(pid, skuId, label, price, isMain, attrs) {
    var p = PM[pid];
    return '<div class="bd-mini' + (isMain ? ' is-main' : '') + '" ' + attrs + '>' +
      '<div class="ph"><img src="' + img(skuImg(pid, skuId)) + '" alt="">' +
      '<span class="tag">' + esc(label) + '</span></div>' +
      '<div class="nm ellipsis">' + esc(p.title) + '</div>' +
      (price ? '<div class="pr">NT$' + money(price) + '</div>' : '') +
      '</div>';
  }
  function bundleHeaderHtml() {
    var t = cardTotals();
    var c = outfitCounts();
    var text = c.add === 0
      ? ('已齊 ' + c.total + ' 件，合併省 <em>NT$' + money(t.saving) + '</em>')
      : ('加 ' + c.add + ' 件成套省 <em>NT$' + money(t.saving) + '</em>');
    return '<div class="bd-hd bd-hd-row" id="bdHdTxt">' +
      '<div class="bd-hd-main ellipsis"><span class="tag">老客專屬</span>' + text + '</div>' +
      (BC && BC.colorSetCount > 1
        ? '<button type="button" class="bd-swap-set" data-act="b-swap-set">↻ 換一套 ' + ((BC.colorSetIdx || 0) + 1) + '/' + BC.colorSetCount + '</button>'
        : '') +
    '</div>';
  }
  function bundleSubhdHtml() {
    if (!BC || !PM[BC.main.pid]) return '';
    var mp = PM[BC.main.pid];
    var targetTxt = esc(mp.title) + (BC.colorLabel ? (' · ' + esc(BC.colorLabel)) : '');
    var schemeTxt = BC.pairName ? ('<span>' + esc(BC.pairName) + '</span>') : '';
    return '<div class="bd-subhd"><span class="ellipsis">為 <b>' + targetTxt + '</b> 搭配</span>' + schemeTxt + '</div>';
  }
  function bundleBarHtml() {
    var t = cardTotals();
    return '<div class="bd-bar is-slim">' +
      '<div class="bd-sum" id="bdSum">' +
        '<div class="p1">套裝價 <b>NT$' + money(t.price) + '</b></div>' +
        '<div class="p2"><s>原價 NT$' + money(t.list) + '</s><em>省 NT$' + money(t.saving) + '</em><a data-act="b-rule">規則 ▸</a></div>' +
      '</div>' +
      '<button type="button" class="bd-add" data-act="b-add">' + ctaLabel() + '</button>' +
    '</div>';
  }
  function mainsHtml() {
    var pairables = S.cart.filter(function (c) { return c.checked && isPairableCartLine(c); });
    if (pairables.length < 2) return '';
    return '<div class="bd-for hide-scroll"><span class="lbl">為這件搭配</span>' + pairables.map(function (c) {
      var p = PM[c.pid];
      var sk = p && (p.productSkus || []).filter(function (s) { return s.id === c.skuId; })[0];
      var col = skuColorOf(p, sk);
      return '<a class="' + (c.key === BC.lineKey ? 'on' : '') + '" data-act="b-target" data-k="' + c.key + '">' + esc(p.title) + (col ? ' · ' + esc(col.name) : '') + '</a>';
    }).join('') + '</div>';
  }
  function bundleCardHtml(attached) {
    if (!BC) return '';
    return '<div class="ct-card bd-card' + (attached ? ' attached' : '') + '" id="bundleCard">' +
      '<a class="bd-close" data-act="b-close" title="關閉">×</a>' +
      bundleHeaderHtml() +
      bundleSubhdHtml() +
      mainsHtml() +
      outfitLookHtml(false) +
      bundleBarHtml() +
      '</div>';
  }
  // 縮略圖只含有貨款。若點到的款剛好售完，從列表拿掉並改選同槽下一件
  function pickRec(i, j) {
    if (!BC || BC.busy) return;
    var r = BC.recs[i];
    if (!r || r.inCart || !r.items[j]) return;
    var explain = false;
    var from = (r.items[r.idx] || r.items[j]).pid;
    if (!itemSellable(r.items[j])) {
      r.items = r.items.filter(itemSellable);
      if (!r.items.length) return toast('這款剛剛售完，暫無相似有貨款');
      j = 0;
      explain = true;
    }
    if (j === r.idx && !explain) return;
    r.idx = j;
    var look = document.getElementById('bdLook');
    if (look) look.outerHTML = outfitLookHtml(true);
    var hd = document.getElementById('bdHdTxt');
    if (hd) hd.outerHTML = bundleHeaderHtml();
    var sum = document.getElementById('bdSum');
    if (sum) {
      var t = cardTotals();
      sum.innerHTML = '<div class="p1">套裝價 <b>NT$' + money(t.price) + '</b></div>' +
        '<div class="p2"><s>原價 NT$' + money(t.list) + '</s><em>省 NT$' + money(t.saving) + '</em><a data-act="b-rule">規則 ▸</a></div>';
    }
    track('bundle_swap', { template_id: BC.tpl.id, slot_index: i + 1, mode: 'pick', from_spu: from, to_spu: recItem(r).pid, candidate_pos: j + 1 });
    fbq('trackCustom', 'BundleSwap', { template_id: BC.tpl.id, slot_index: i + 1, mode: 'pick', content_ids: [String(recItem(r).pid)] });
    if (explain) toast('這款剛剛售完，已換成相似有貨款');
  }
  function recoverRecs() {
    var names = [], blocked = false;
    BC.recs.forEach(function (r) {
      if (r.inCart) {
        if (!lineSellable({ pid: r.inCart.pid, skuId: r.inCart.skuId })) blocked = true;
        return;
      }
      var firstPid = r.items.length ? r.items[0].pid : null;
      var firstSold = r.items.length && !itemSellable(r.items[0]);
      r.items = r.items.filter(itemSellable).slice(0, 5);
      if (!r.items.length) { blocked = true; return; }
      if (r.idx >= r.items.length || !itemSellable(r.items[r.idx])) r.idx = 0;
      if (firstSold && r.items[0].pid !== firstPid) names.push(r.name);
    });
    return { blocked: blocked, names: names };
  }

  /* ---------- 推薦商品詳情彈層（支持選擇其他尺寸與 SKU，不離開購物車） ---------- */
  var QV = null;
  function openQuick(pid, ctx) {
    var p = PM[pid];
    if (!p) return;
    track('bundle_item_click', { spu_id: pid });
    var curSkuId = null;
    if (ctx && ctx.slot != null && BC && BC.recs[ctx.slot]) {
      curSkuId = recItem(BC.recs[ctx.slot]).skuId;
    } else if (ctx && ctx.ck) {
      var cl = S.cart.filter(function (c) { return c.key === ctx.ck; })[0];
      if (cl) curSkuId = cl.skuId;
    } else if (ctx && ctx.bid) {
      var bl = bundleById(ctx.bid);
      if (bl && bl.items[ctx.k]) curSkuId = bl.items[ctx.k].skuId;
    }
    var s0 = (curSkuId && p.productSkus.filter(function (s) { return s.id === curSkuId; })[0]) || p.productSkus[0];
    QV = {
      pid: pid,
      v1: s0 ? s0.productAttributeValueId1 : null,
      v2: s0 ? s0.productAttributeValueId2 : null,
      ctx: ctx || {}
    };
    drawQuick();
  }
  function drawQuick() {
    if (!QV) return;
    var p = PM[QV.pid];
    var attrs = Array.isArray(p && p.productAttributes) ? p.productAttributes : [];
    var sku = (!attrs.length || (QV.v1 != null && (attrs.length < 2 || QV.v2 != null))) ? findSku(p, QV.v1, QV.v2) : null;
    var pic = (sku && sku.productImageUrl) || cover(p);
    var missing = attrs.filter(function (a, i) { return (i === 0 ? QV.v1 : QV.v2) == null; }).map(function (a) { return a.name; });
    var imgs = p.carouselImages && p.carouselImages.length ? p.carouselImages : [cover(p)];

    var skuBox = '<div class="qv-sku-box">' +
      '<div class="qv-sku-hd"><img src="' + img(pic) + '"><div class="qh-info">' +
        '<div class="qh-sel">' + (sku ? '已選：' + esc(skuText(p, sku)) : '請選擇 ' + esc(missing.join(' / '))) + '</div>' +
        '<div class="qh-sub"><span>' + (sku ? ('庫存 ' + money(sku.inventory) + ' 件') : '請選擇規格查看庫存') + '</span><span class="qh-tag">換尺碼/規格不加價</span></div>' +
      '</div></div>' +
      attrs.map(function (a, i) {
        var cur = i === 0 ? QV.v1 : QV.v2;
        return '<div class="sku-group" style="margin-top:8px"><div class="gt">' + esc(a.name) + '</div><div class="opts">' +
          (a.productAttributeValues || []).map(function (v) {
            var ok = valueAvailable(p, i, v.id, QV) && !soldOutVal(p, v.value);
            return '<a class="opt' + (cur === v.id ? ' active' : '') + (ok ? '' : ' disabled') + '" data-act="qv-opt" data-i="' + i + '" data-id="' + v.id + '">' + esc(v.value) + '</a>';
          }).join('') + '</div></div>';
      }).join('') +
      '</div>';

    var inner = '<a class="close qv-close" data-act="close-layer">×</a>' +
      '<div class="sheet-body" style="padding:0"><div class="swiper"><div class="track hide-scroll">' +
        imgs.map(function (u) { return '<div class="slide"><img src="' + img(u) + '"></div>'; }).join('') + '</div></div>' +
      '<div style="padding:12px"><div class="d-title">' + esc(p.title) + '</div>' +
        '<div class="qv-meta"><span>原價 <b>NT$' + money(listPrice(p)) + '</b></span><span>品牌：' + esc(brandOf(QV.pid)) + '</span></div>' +
        skuBox +
        (p.paramRows && p.paramRows.length ? '<div class="sec-title" style="margin-top:14px">商品參數</div><table class="params" style="margin-top:6px">' + p.paramRows.map(function (r) { var k = Array.isArray(r) ? r[0] : (r && r.label); var v = Array.isArray(r) ? r[1] : (r && r.value); return '<tr><td>' + esc(k || '') + '</td><td>' + esc(v || '') + '</td></tr>'; }).join('') + '</table>' : '') +
        '<div class="sec-title" style="margin-top:14px">商品詳情</div><div class="detail-imgs" style="margin-top:6px">' + (p.detailImages || []).slice(0, 2).map(function (u) { return '<img src="' + img(u) + '">'; }).join('') + '</div>' +
      '</div></div>' +
      '<div class="sheet-foot"><button class="btn-main" data-act="qv-ok">' + (sku ? '確定選擇（' + esc(skuShort(p, sku) || sku.name || '默認規格') + '）' : '請選擇 ' + esc(missing.join(' / '))) + '</button></div>';

    var sheet = document.getElementById('qvSheet');
    if (sheet) {
      var body = sheet.querySelector('.sheet-body');
      var top = body ? body.scrollTop : 0;
      sheet.innerHTML = inner;
      body = sheet.querySelector('.sheet-body');
      if (body) body.scrollTop = top;
    } else {
      layer('<div class="mask" data-act="close-layer"></div><div class="sheet" id="qvSheet" style="max-height:88vh">' + inner + '</div>');
    }
  }
  function confirmQuick() {
    if (!QV) return;
    var p = PM[QV.pid];
    var attrs = Array.isArray(p && p.productAttributes) ? p.productAttributes : [];
    var sku = (!attrs.length || (QV.v1 != null && (attrs.length < 2 || QV.v2 != null))) ? findSku(p, QV.v1, QV.v2) : null;
    if (!sku) {
      var missing = attrs.filter(function (a, i) { return (i === 0 ? QV.v1 : QV.v2) == null; }).map(function (a) { return a.name; });
      return toast(missing.length ? ('請選擇 ' + missing.join(' / ')) : '暫無可售規格');
    }
    var ctx = QV.ctx || {};
    var specStr = skuShort(p, sku);
    if (ctx.slot != null && BC && BC.recs[ctx.slot]) {
      var it = recItem(BC.recs[ctx.slot]);
      it.skuId = sku.id;
      it.size = specStr;
      var look = document.getElementById('bdLook');
      if (look) look.outerHTML = outfitLookHtml(false);
      var hd = document.getElementById('bdHdTxt');
      if (hd) hd.outerHTML = bundleHeaderHtml();
      var sum = document.getElementById('bdSum');
      if (sum) {
        var tq = cardTotals();
        sum.innerHTML = '<div class="p1">套裝價 <b>NT$' + money(tq.price) + '</b></div>' +
          '<div class="p2"><s>原價 NT$' + money(tq.list) + '</s><em>省 NT$' + money(tq.saving) + '</em><a data-act="b-rule">規則 ▸</a></div>';
      }
      QV = null;
      closeLayers();
      return toast('已選擇：' + specStr + '（套裝價不變）');
    }
    if (ctx.ck) {
      var cl = S.cart.filter(function (c) { return c.key === ctx.ck; })[0];
      if (cl) {
        var oldKey = cl.key;
        cl.skuId = sku.id;
        cl.key = sku.id + '_' + cl.ship;
        if (S.targetKey === oldKey) S.targetKey = cl.key;
        S.setIdx = 0;
        mergeCart();
        BC = null; BC_KEY = null;
        persist();
      }
      QV = null;
      closeLayers();
      keepCart();
      return toast('已更新規格：' + specStr);
    }
    if (ctx.bid) {
      var bl = bundleById(ctx.bid);
      if (bl && bl.items[ctx.k]) {
        bl.items[ctx.k].skuId = sku.id;
        persist();
      }
      QV = null;
      closeLayers();
      keepCart();
      return toast('已修改套裝規格：' + specStr);
    }
    QV = null;
    closeLayers();
  }

  /* ---------- 一鍵加入 / 一鍵合併（PRD §4.4） ---------- */
  function addBundle() {
    if (!BC || BC.busy) return;
    var recov = recoverRecs();
    if (recov.blocked) return toast('推薦商品剛剛售完，暫無相似有貨款');
    var t = cardTotals();
    var mode = BC.mode;
    var items = [{ slot: 0, slotName: '你選的', pid: BC.main.pid, skuId: BC.main.skuId, ship: BC.main.ship, list: BC.main.price, fromCart: true }].concat(
      BC.recs.map(function (r, i) {
        if (r.inCart) {
          return { slot: i + 1, slotName: r.name, pid: r.inCart.pid, skuId: r.inCart.skuId, ship: r.inCart.ship, list: r.inCart.price, fromCart: true };
        }
        var it = recItem(r);
        return { slot: i + 1, slotName: r.name, pid: it.pid, skuId: it.skuId, ship: 'sea', list: listPrice(PM[it.pid], it.skuId), fromCart: false };
      }));
    // 主商品及車內已選湊套商品 → 轉為套裝行（不重複加入）
    var consumeKeys = [BC.lineKey].concat(BC.recs.filter(function (r) { return r.inCart; }).map(function (r) { return r.inCart.key; }));
    consumeKeys.forEach(function (ck) {
      var line = S.cart.filter(function (c) { return c.key === ck; })[0];
      if (line) { if (line.qty > 1) line.qty--; else S.cart = S.cart.filter(function (c) { return c !== line; }); }
    });
    var setName = BC.pairName || ('運動穿搭' + items.length + '件組');
    var setLookUrl = BC.lookUrl || outfitLookUrl(items.map(function (x) { return x.pid; }));
    var b = { id: 'b_' + Date.now().toString(36), tplId: BC.tpl.id, name: setName, lookUrl: setLookUrl, price: BC.price, qty: 1, checked: true, items: items };
    S.bundles.unshift(b);
    persist();
    var alloc = allocPrices(b);
    track('bundle_add', { bundle_id: b.id, mode: mode, sku_ids: items.map(function (x) { return x.skuId; }), bundle_price: b.price, saving: t.saving });
    fbq('track', 'AddToCart', { content_ids: items.map(function (x) { return String(x.skuId); }), content_type: 'product',
      contents: items.map(function (x, k) { return { id: String(x.skuId), quantity: 1, item_price: alloc[k] }; }), value: b.price, currency: 'TWD' }, { eventID: 'atc_' + b.id });
    fbq('trackCustom', 'BundleAdd', { template_id: b.tplId, content_ids: items.map(function (x) { return String(x.skuId); }), value: b.price, saving: t.saving, currency: 'TWD' });
    var card = document.getElementById('bundleCard');
    if (card) card.classList.add('collapse');
    var addedN = items.filter(function (x) { return !x.fromCart; }).length;
    var msg = recov.names.length
      ? '推薦款剛剛售完，已換成相似有貨款並加入套裝，省 NT$' + money(t.saving)
      : mode === 'merge_all' ? '已將車內 ' + items.length + ' 件合併為套裝，立減 NT$' + money(t.saving)
      : mode === 'lack_one' ? '已補上 ' + addedN + ' 件並合併套裝，省 NT$' + money(t.saving)
      : '已加入套裝，省 NT$' + money(t.saving);
    S.scrollBundleId = b.id;
    setTimeout(function () { BC = null; BC_KEY = null; S.cartScroll = 0; renderCart(); toast(msg); }, 260);
  }
  // 折扣分攤：按原價比例，尾差計入金額最大的一行（PRD §3.8）
  function allocPrices(b) {
    var sum = bundleList(b), maxI = 0;
    var arr = b.items.map(function (it, k) { if (it.list > b.items[maxI].list) maxI = k; return Math.round(b.price * it.list / sum); });
    var diff = b.price - arr.reduce(function (a, x) { return a + x; }, 0);
    arr[maxI] += diff;
    return arr;
  }

  /* ---------- 購物車套裝分組（PRD §4.5） ---------- */
  function bundleGroupHtml(b) {
    var list = bundleList(b);
    var bLookUrl = normalizeLookUrl(b.lookUrl) || outfitLookUrl(b.items.map(function (it) { return it.pid; }));
    return '<div class="bd-group' + (S.scrollBundleId === b.id ? ' flash' : '') + '" id="bg-' + b.id + '">' +
      '<div class="bg-hd"><a class="ck' + (b.checked ? ' on' : '') + '" data-act="b-check" data-b="' + b.id + '"></a>' +
        '<div class="bg-t"><div class="r1"><span class="tag">套裝</span><span class="nm ellipsis">' + esc(b.name) + '</span><b>NT$' + money(b.price) + '</b></div>' +
        '<div class="r2">原價 <s>NT$' + money(list) + '</s><em>省 NT$' + money(Math.max(0, list - b.price)) + '</em>' +
          (bLookUrl ? '<a class="bg-look-btn" data-act="bg-look-zoom" data-b="' + b.id + '">看上身效果 ›</a>' : '') +
        '</div></div></div>' +
      b.items.map(function (it, k) {
        var p = PM[it.pid];
        if (!p) return '';
        var sku = (p.productSkus || []).filter(function (s) { return s.id === it.skuId; })[0];
        return '<div class="bg-item"><span class="dot">·</span><img src="' + img((sku && sku.productImageUrl) || cover(p)) + '" data-act="b-quick" data-id="' + p.id + '" data-b="' + b.id + '" data-k="' + k + '">' +
          '<div class="bi"><div class="t ellipsis">' + esc(p.title) + '</div><div class="s">' + esc(skuShort(p, sku)) + ' ×' + b.qty + ((k === 0 || it.fromCart) ? '<span class="mine">你選的</span>' : '') + '</div></div>' +
          '<a class="bg-x" data-act="b-del-line" data-b="' + b.id + '" data-k="' + k + '">×</a>' +
          '</div>';
      }).join('') +
      '<div class="bg-ops"><button data-act="b-edit" data-b="' + b.id + '">修改尺碼</button>' +
        '<div class="ct-step"><button data-act="b-qty" data-b="' + b.id + '" data-d="-1">−</button><span>' + b.qty + '</span><button data-act="b-qty" data-b="' + b.id + '" data-d="1">+</button></div>' +
        '<button data-act="b-remove" data-b="' + b.id + '">移除套裝</button></div>' +
      '</div>';
  }
  function bundleById(id) { return S.bundles.filter(function (b) { return b.id === id; })[0]; }
  // 解除套裝：保留的商品按原價（一般購物車行）保留
  function dissolve(b, keep) {
    S.bundles = S.bundles.filter(function (x) { return x !== b; });
    b.items.forEach(function (it, k) {
      if (keep.indexOf(k) < 0) return;
      var ship = it.ship || 'sea';
      S.cart.unshift({ key: it.skuId + '_' + ship, pid: it.pid, skuId: it.skuId, ship: ship, qty: b.qty, checked: true, addedAt: Date.now() });
    });
    mergeCart();
    persist();
  }
  var EB = null;
  function openBundleEdit(b) {
    EB = b.id;
    var inner = '<a class="close" data-act="close-layer">×</a><div class="sheet-body"><div class="sec-title" style="margin-top:14px">修改尺碼<small>套裝價不變</small></div>' +
      b.items.map(function (it, k) {
        var p = PM[it.pid];
        if (!p || !Array.isArray(p.productAttributes) || !p.productAttributes.length) return '';
        var si = selIdx(p), sku = (p.productSkus || []).filter(function (s) { return s.id === it.skuId; })[0];
        if (!sku) return '';
        var v = [sku.productAttributeValueId1, sku.productAttributeValueId2];
        var other = p.productAttributes.length > 1 ? v[1 - si] : null;
        return '<div class="eb-item"><img src="' + img(cover(p)) + '"><div class="bi"><div class="t ellipsis">' + esc(p.title) + '</div>' +
          '<div class="bs-row"><label>' + esc(p.productAttributes[si].name) + '</label><span class="sel-wrap"><select id="eb_' + k + '">' +
          optionList(p, si, other).map(function (o) { return '<option value="' + o.id + '"' + (o.id === v[si] ? ' selected' : '') + (o.ok ? '' : ' disabled') + '>' + esc(o.label) + (o.ok ? '' : '（已售完）') + '</option>'; }).join('') +
          '</select></span></div></div></div>';
      }).join('') +
      '</div><div class="sheet-foot"><button class="btn-main" data-act="b-edit-ok">保存</button></div>';
    layer('<div class="mask" data-act="close-layer"></div><div class="sheet">' + inner + '</div>');
  }
  function saveBundleEdit() {
    var b = bundleById(EB); if (!b) return closeLayers();
    b.items.forEach(function (it, k) {
      var el = document.getElementById('eb_' + k); if (!el) return;
      var p = PM[it.pid];
      if (!p || !Array.isArray(p.productAttributes) || !p.productAttributes.length) return;
      var si = selIdx(p), sku = (p.productSkus || []).filter(function (s) { return s.id === it.skuId; })[0];
      if (!sku) return;
      var v = [sku.productAttributeValueId1, sku.productAttributeValueId2];
      var ns = skuBy(p, si, +el.value, p.productAttributes.length > 1 ? v[1 - si] : null);
      if (ns && ns.id !== it.skuId) {
        track('bundle_edit', { bundle_id: b.id, action: 'size', slot_index: k });
        it.skuId = ns.id;
      }
    });
    persist(); closeLayers(); keepCart(); toast('已修改尺碼，套裝價不變');
  }
  /* ---------- 結帳 / 訂單詳情（PRD §4.8 / §4.9） ---------- */
  var submittingOrder = false;
  function setSubmitBusy(busy) {
    submittingOrder = busy;
    var btn = document.getElementById('ctSubmitBtn');
    if (btn) {
      btn.disabled = busy;
      if (busy) btn.textContent = '提交中…';
      else {
        var T = cartTotals();
        btn.disabled = !(T.sel.length || T.bsel.length);
        btn.textContent = '結帳(' + T.qty + ')';
      }
    }
  }
  function finishOrderLocal(order, selectedBundleIds) {
    S.lastOrder = order;
    S.orders = [order].concat((S.orders || []).filter(function (o) { return o && o.no !== order.no; })).slice(0, 20);
    S.cart = S.cart.filter(function (c) { return !c.checked; });
    S.bundles = S.bundles.filter(function (b) { return !b.checked; });
    S.note = '';
    persist();
    if (order.bundles && order.bundles.length) track('bundle_checkout', { bundle_ids: selectedBundleIds });
    fbq('track', 'Purchase', { value: order.totals.total, currency: 'TWD' }, { eventID: order.no });
    var payTip = order.pay === 'cod'
      ? '請於取貨時付款，訂單已寫入後台待出貨'
      : (API
        ? '訂單已寫入資料庫（待支付），目前尚未接入信用卡 / 街口支付商戶號'
        : '（離線模式，未連接後端資料庫，未發起真實支付）');
    dialog('<div class="dc"><div class="ok-ico"></div><h3>訂單提交成功</h3><p>訂單編號：' + esc(order.no) + '<br>' + payTip + '</p></div>' +
      '<div class="df"><button data-act="order-home">繼續逛逛</button><button data-act="order-view">查看訂單</button></div>');
  }

  function submitOrder() {
    if (submittingOrder) return;
    if (!S.address) { toast('請先填寫收貨資訊'); return openAddress(); }
    var T = cartTotals();
    if (!T.sel.length && !T.bsel.length) { toast('請先選擇要結帳的商品'); return; }
    var selectedBundleIds = T.bsel.map(function (b) { return b.id; });
    var reqPayload = {
      pay: S.pay,
      address: S.address,
      note: S.note,
      coupon: Boolean(S.coupon),
      lines: T.sel.map(function (x) { return { key: x.c.key, pid: x.p.id, skuId: x.c.skuId, ship: x.c.ship, qty: x.c.qty }; }),
      bundles: T.bsel.map(function (b) {
        return {
          id: b.id,
          name: b.name,
          rate: b.rate,
          qty: b.qty,
          items: b.items.map(function (it) { return { pid: it.pid, skuId: it.skuId }; })
        };
      })
    };

    if (API) {
      setSubmitBusy(true);
      toast('正在提交訂單至伺服器…');
      API.createOrder(reqPayload).then(function (res) {
        setSubmitBusy(false);
        if (!res || !res.order) {
          toast('提交訂單失敗，請稍後重試');
          return;
        }
        // 同步扣減本地快取庫存，避免連續下單顯示舊庫存
        (res.order.lines || []).forEach(function (l) {
          var p = PM[l.pid];
          var sku = p && p.productSkus.filter(function (s) { return s.id === l.skuId; })[0];
          if (sku && typeof sku.inventory === 'number') sku.inventory = Math.max(0, sku.inventory - l.qty);
        });
        (res.order.bundles || []).forEach(function (b) {
          (b.items || []).forEach(function (it) {
            var p = PM[it.pid];
            var sku = p && p.productSkus.filter(function (s) { return s.id === it.skuId; })[0];
            if (sku && typeof sku.inventory === 'number') sku.inventory = Math.max(0, sku.inventory - b.qty);
          });
        });
        finishOrderLocal(res.order, selectedBundleIds);
      }).catch(function (err) {
        setSubmitBusy(false);
        toast('訂單提交失敗：' + ((err && err.message) || '伺服器異常'), 3000);
      });
      return;
    }

    var no = 'GG' + Date.now().toString().slice(-10);
    var order = {
      no: no, pay: S.pay, status: S.pay === 'cod' ? 'pending_shipment' : 'pending_payment', address: S.address, note: S.note,
      lines: T.sel.map(function (x) { return { pid: x.p.id, skuId: x.c.skuId, ship: x.c.ship, qty: x.c.qty, price: x.price }; }),
      bundles: T.bsel.map(function (b) { var al = allocPrices(b); return { name: b.name, price: b.price, qty: b.qty, items: b.items.map(function (it, k) { return { pid: it.pid, skuId: it.skuId, list: it.list, alloc: al[k] }; }) }; }),
      totals: { goods: T.goods, bSave: T.bSave, coupon: T.coupon, freight: T.freight, total: T.total }
    };
    finishOrderLocal(order, selectedBundleIds);
  }
  function renderOrder() {
    var o = S.lastOrder;
    if (!o) return go('/');
    var A = o.address || {};
    var payName = { cod: '貨到付款', card: '信用卡', jko: '街口支付' }[o.pay] || o.pay;
    var statusLabel = o.status === 'pending_payment' ? '待支付（未接入線上支付商戶號）' : '訂單已提交 · 待出貨';
    var bundles = Array.isArray(o.bundles) ? o.bundles : [];
    var lines = Array.isArray(o.lines) ? o.lines : [];
    var tot = o.totals || {};
    root.innerHTML = '<div class="page cart-page order-page">' +
      '<header class="ct-header fixed-top"><a class="back" data-act="back"></a><div class="ttl">訂單詳情</div><span style="width:30px"></span></header>' +
      '<div style="height:46px"></div>' +
      '<div class="od-status"><div class="s1">' + esc(statusLabel) + '</div><div class="s2">訂單編號 ' + esc(o.no || o.orderNo || '') + ' · ' + esc(payName) + (o.createdAt ? ' · ' + esc(o.createdAt) : '') + '</div></div>' +
      '<div class="ct-addr"><img class="ai" src="' + img('../image/new/address.png') + '"><div class="at"><div class="n">' + esc(A.name || '-') + '&nbsp;&nbsp;' + esc(A.phone || '') + '</div><div class="d">' +
        (A.type === 'store' ? '[7-11取貨] ' + esc(A.store || '') + '門市' : '[宅配] ' + esc((A.city || '') + (A.area || '') + (A.detail || ''))) + '</div></div></div>' +
      '<div class="ct-card ct-goods">' +
      bundles.map(function (b) {
        var bItems = Array.isArray(b.items) ? b.items : [];
        var list = bItems.reduce(function (a, i) { return a + (Number(i.list) || 0); }, 0);
        return '<div class="bd-group"><div class="bg-hd"><div class="bg-t"><div class="r1"><span class="tag">套裝</span><span class="nm ellipsis">' + esc(b.name || '穿搭套裝') + (b.qty > 1 ? ' ×' + b.qty : '') + '</span><b>NT$' + money((Number(b.price) || 0) * (Number(b.qty) || 1)) + '</b></div>' +
          '<div class="r2">原價 <s>NT$' + money(list * (Number(b.qty) || 1)) + '</s><em>省 NT$' + money(Math.max(0, (list - (Number(b.price) || 0)) * (Number(b.qty) || 1))) + '</em></div></div></div>' +
          bItems.map(function (it) {
            var p = PM[it.pid], sku = p && (p.productSkus || []).filter(function (s) { return s.id === it.skuId; })[0];
            var title = p ? p.title : (it.title || ('商品 #' + it.pid));
            var pic = (sku && sku.productImageUrl) || (p && cover(p)) || it.image || '';
            var spec = p ? skuShort(p, sku) : (it.skuText || '默認規格');
            return '<div class="bg-item"><img src="' + img(pic) + '"><div class="bi"><div class="t ellipsis">' + esc(title) + '</div>' +
              '<div class="s">' + esc(spec) + ' ×' + (b.qty || 1) + '</div><div class="al">套裝分攤價 NT$' + money(it.alloc || 0) + '（原價 NT$' + money(it.list || 0) + '）</div></div></div>';
          }).join('') + '</div>';
      }).join('') +
      lines.map(function (l) {
        var p = PM[l.pid], sku = p && (p.productSkus || []).filter(function (s) { return s.id === l.skuId; })[0];
        var title = p ? p.title : (l.title || ('商品 #' + l.pid));
        var pic = (sku && sku.productImageUrl) || (p && cover(p)) || l.image || '';
        var spec = p ? skuText(p, sku) : (l.skuText || '默認規格');
        return '<div class="ct-item"><img class="pic" src="' + img(pic) + '"><div class="ib"><div class="t ellipsis">' + esc(title) + '</div>' +
          '<div class="s" style="font-size:13px;color:#888;margin-top:4px">' + esc(spec) + ' / ' + (l.ship === 'air' ? '空運' : '海運') + ' ×' + (l.qty || 1) + '</div><div class="pr">NT$' + money(l.price || 0) + '</div></div></div>';
      }).join('') +
      '</div>' +
      '<div class="ct-title">金額明細</div><div class="ct-card ct-sum">' +
        '<div class="row"><span>商品總金額</span><b>NT$' + money(tot.goods || 0) + '</b></div>' +
        (tot.bSave ? '<div class="row"><span>套裝優惠</span><b class="red">−NT$' + money(tot.bSave) + '</b></div>' : '') +
        (tot.coupon ? '<div class="row"><span>折價券</span><b class="red">−NT$' + money(tot.coupon) + '</b></div>' : '') +
        '<div class="row"><span>運費</span><b>NT$' + (tot.freight || 0) + '</b></div>' +
        '<div class="row"><span>實付金額</span><b class="red" style="font-weight:bold">NT$' + money(tot.total || 0) + '</b></div>' +
        (bundles.length ? '<div class="row link" data-act="b-rule"><span>套裝商品退貨規則</span><span class="gray"><i class="arr"></i></span></div>' : '') +
      '</div>' +
      (o.note ? '<div class="ct-title">訂單留言</div><div class="ct-card" style="padding:12px 14px;font-size:14px;color:#555">' + esc(o.note) + '</div>' : '') +
      '<div style="padding:16px 12px"><button class="btn-main" data-act="tab" data-v="home">繼續逛逛</button></div>' +
      '</div>';
    window.scrollTo(0, 0);
  }

  function renderFavs() {
    var list = S.favs.map(function (id) { return PM[id]; }).filter(Boolean);
    var body = list.length
      ? '<div class="goods-grid">' + list.map(function (p) {
          return '<div class="g-card fav-card-wrap" data-act="product" data-id="' + p.id + '">' +
            '<a class="fav-rm" data-act="fav-rm" data-id="' + p.id + '">取消收藏</a>' +
            '<div class="media"><img loading="lazy" src="' + img(cover(p)) + '" alt=""><div class="sold">已售 ' + soldOf(p) + ' 件</div></div>' +
            '<div class="content">' +
            '<div class="title">' + (p.isNew ? '<img src="' + img('../image/new/tag-new.png') + '">' : '') + '<span>' + esc(p.title) + '</span></div>' +
            '<div class="price"><span class="now nt' + (Number(p.maxPrice) > Number(p.minPrice) ? ' has-range' : '') + '">' + money(p.minPrice) + '</span>' + (Number(p.originalPrice) > Number(p.minPrice) ? '<span class="ori">' + money(p.originalPrice) + '</span>' : '') + '</div>' +
            '<div class="btn-row"><button type="button" data-act="addon" data-id="' + p.id + '">加入購物車</button><span>倒數<em>' + leftOf(p) + '</em>組</span></div>' +
            '</div></div>';
        }).join('') + '</div>'
      : '<div class="empty-cart"><img src="' + img('../image/icon-cart-empty-210421.png') + '"><div>還沒有收藏任何商品～</div><button data-act="tab" data-v="home">去逛逛選購商品</button></div>' +
        '<div class="ct-card" style="padding:12px"><div class="sec-title">猜你喜歡</div><div class="rec-grid">' + D.products.slice(0, 9).map(recCard).join('') + '</div></div>';
    root.innerHTML = '<div class="page cart-page empty">' +
      '<header class="ct-header fixed-top"><a class="back" data-act="tab" data-v="home"></a><div class="ttl">我的收藏（' + list.length + '）</div><span style="width:30px"></span></header>' +
      '<div style="height:46px"></div>' + body + tabbar('favs') + '</div>';
    window.scrollTo(0, 0);
  }

  var userOrdersSynced = false;
  var userOrdersLoading = false;
  function syncUserOrdersFromServer() {
    if (!API || userOrdersSynced || userOrdersLoading) return;
    userOrdersLoading = true;
    API.listShopOrders().then(function (res) {
      userOrdersLoading = false;
      userOrdersSynced = true;
      var list = (res && Array.isArray(res.orders)) ? res.orders : [];
      if (list.length) {
        var byNo = {};
        var merged = [];
        list.concat(S.orders || []).forEach(function (o) {
          var no = o && (o.no || o.orderNo);
          if (!no || byNo[no]) return;
          byNo[no] = true;
          merged.push(Object.assign({}, o, { no: no }));
        });
        S.orders = merged.slice(0, 20);
        if (!S.lastOrder && S.orders.length) S.lastOrder = S.orders[0];
        save('orders', S.orders);
      }
      if (/^#\/user/.test(location.hash)) renderUser();
    }).catch(function () {
      userOrdersLoading = false;
      userOrdersSynced = true;
      if (/^#\/user/.test(location.hash)) renderUser();
    });
  }

  function userMiniCard(p) {
    return '<div class="user-mini-card" data-act="product" data-id="' + p.id + '">' +
      '<img loading="lazy" src="' + img(cover(p)) + '" alt="">' +
      '<div class="um-t ellipsis">' + esc(p.title) + '</div>' +
      '<div class="um-p">NT$' + money(p.minPrice) + '</div>' +
    '</div>';
  }

  function renderUser() {
    if (API && !userOrdersSynced) syncUserOrdersFromServer();
    var A = S.address;
    var ords = S.orders || [];
    var favList = S.favs.map(function (id) { return PM[id]; }).filter(Boolean);
    var fpList = S.footprints.map(function (id) { return PM[id]; }).filter(Boolean);
    var statusLabelMap = { pending_payment: '待支付', pending_shipment: '待出貨' };
    var body =
      '<div class="user-hero"><div class="user-avatar">逛</div><div><div style="font-size:17px;font-weight:bold">逛逛運動會員</div><div style="font-size:12px;opacity:.9;margin-top:2px">' + (S.coupon ? '新人 8 折券已領取（結帳自動抵扣）' : '全館單筆滿 NT$900 免運費') + '</div></div></div>' +
      '<div class="user-stats">' +
        '<div class="user-stat" data-act="tab" data-v="cart"><b>' + cartCount() + '</b><span>購物車</span></div>' +
        '<div class="user-stat" data-act="tab" data-v="favs"><b>' + favList.length + '</b><span>收藏</span></div>' +
        '<div class="user-stat" data-act="footprints"><b>' + fpList.length + '</b><span>足跡</span></div>' +
        '<div class="user-stat" data-act="user-scroll-orders"><b>' + ords.length + '</b><span>訂單</span></div>' +
      '</div>' +

      '<div class="ct-title">收貨地址管理</div>' +
      '<div class="ct-card">' +
        '<div class="user-addr-card" data-act="address">' +
          '<div class="user-addr-ico">📍</div>' +
          '<div class="user-addr-body">' +
            (A
              ? '<div class="user-addr-top"><span class="user-addr-tag">' + (A.type === 'store' ? '7-11 超商' : '宅配到府') + '</span><span>' + esc(A.name) + '</span><span style="font-weight:normal;color:#666;font-size:13px">' + esc(A.phone) + '</span></div>' +
                '<div class="user-addr-sub">' + (A.type === 'store' ? '7-11 ' + esc(A.store) + ' 門市取貨' : esc((A.city || '') + (A.area || '') + (A.detail || ''))) + '</div>'
              : '<div class="user-addr-top">尚未設定收貨地址</div><div class="user-addr-sub">支援 7-11 超商取貨或宅配到府，結帳時自動帶入</div>') +
          '</div>' +
          '<span class="user-addr-btn">' + (A ? '編輯' : '＋ 新增') + '</span>' +
        '</div>' +
      '</div>' +

      '<div class="user-sec-hd"><span>我的收藏（' + favList.length + '）</span><span class="u-ops"><a class="u-more" data-act="tab" data-v="favs">查看全部 ›</a></span></div>' +
      '<div class="ct-card">' +
        (favList.length
          ? '<div class="user-hstrip">' + favList.slice(0, 8).map(userMiniCard).join('') + '</div>'
          : '<div style="padding:14px 12px;display:flex;align-items:center;justify-content:space-between;font-size:12.5px;color:#888"><span>還沒有收藏商品，點擊商品頁愛心即可收藏</span><a style="color:var(--pink);font-weight:600;flex-shrink:0" data-act="tab" data-v="home">去逛逛 ›</a></div>') +
      '</div>' +

      '<div class="user-sec-hd"><span>歷史足跡（' + fpList.length + '）</span><span class="u-ops">' +
        (fpList.length ? '<a class="u-clear" data-act="clear-footprints">清空</a>' : '') +
        '<a class="u-more" data-act="footprints">全部 ›</a></span></div>' +
      '<div class="ct-card">' +
        (fpList.length
          ? '<div class="user-hstrip">' + fpList.slice(0, 8).map(userMiniCard).join('') + '</div>'
          : '<div style="padding:14px 12px;font-size:12.5px;color:#888">暫無瀏覽記錄，瀏覽過的商品會自動保留在這裡</div>') +
      '</div>' +

      '<div class="ct-title" id="userOrdersSec">我的訂單（' + ords.length + '）</div>' +
      '<div class="ct-card" style="padding:4px 14px">' +
        (userOrdersLoading && !ords.length
          ? '<div style="padding:12px 0;display:flex;flex-direction:column;gap:10px"><div class="sk-box" style="height:16px;width:72%"></div><div class="sk-box" style="height:14px;width:54%"></div></div>'
          : (ords.length
            ? ords.map(function (o) {
                var lc = (o.lines || []).reduce(function (s, l) { return s + (Number(l.qty) || 1); }, 0);
                var bc = (o.bundles || []).reduce(function (s, b) { return s + (Number(b.qty) || 1); }, 0);
                var ordNo = o.no || o.orderNo || '';
                return '<div class="user-ord" data-act="view-order" data-v="' + esc(ordNo) + '">' +
                  '<div class="user-ord-top"><span>訂單 ' + esc(ordNo) + '</span><em>' + esc(statusLabelMap[o.status] || '已提交') + '</em></div>' +
                  '<div class="user-ord-bot"><span>單品 ' + lc + ' 件' + (bc ? ' · 套裝 ' + bc + ' 套' : '') + (o.createdAt ? ' · ' + esc(String(o.createdAt).slice(0, 10)) : '') + '</span><b>實付 NT$' + money((o.totals && o.totals.total) || 0) + '</b></div>' +
                '</div>';
              }).join('')
            : '<div style="padding:24px 0;text-align:center;color:#999;font-size:13px">暫無訂單記錄</div>')) +
      '</div>' +

      '<div class="ct-card" style="padding:0 14px;margin-top:8px">' +
        '<div class="cell" data-act="kefu"><div class="cl" style="width:66px">線上客服</div><div class="cc">LINE：@guangguang</div><div class="cr">›</div></div>' +
      '</div>';
    root.innerHTML = '<div class="page cart-page empty">' + body + tabbar('user') + '</div>';
    window.scrollTo(0, 0);
  }

  /* ---------- 套裝相關事件 ---------- */
  var RB = null;
  function bundleAct(a, el, e) {
    var i = +el.getAttribute('data-i'), bid = el.getAttribute('data-b'), k = +el.getAttribute('data-k');
    var v = el.getAttribute('data-v'), rawK = el.getAttribute('data-k');
    var b = bid ? bundleById(bid) : null;
    switch (a) {
      case 'b-target':
        S.targetKey = rawK;
        S.setIdx = 0;
        S.bundleClosed = false;
        BC = null; BC_KEY = null;
        keepCart();
        toast('已改為這件搭配');
        return true;
      case 'b-cycle-main':
        var pairables = S.cart.filter(function (c) { return c.checked && isPairableCartLine(c); });
        if (pairables.length > 1 && BC) {
          var idx = pairables.map(function (c) { return c.key; }).indexOf(BC.lineKey);
          S.targetKey = pairables[(idx + 1) % pairables.length].key;
          S.setIdx = 0;
          BC = null; BC_KEY = null;
          keepCart();
          toast('已切換至另一件商品搭配');
        }
        return true;
      case 'b-swap-set':
        e.stopPropagation();
        var maxSets = (BC && BC.colorSetCount) || 1;
        S.setIdx = ((S.setIdx || 0) + 1) % maxSets;
        BC = null; BC_KEY = null;
        keepCart();
        if (BC) toast('已切換為「' + (BC.pairName || BC.colorLabel || '推薦') + '」第 ' + ((BC.colorSetIdx || 0) + 1) + '/' + (BC.colorSetCount || 1) + ' 套搭配');
        return true;
      case 'b-swap':
      case 'b-next':
        e.stopPropagation();
        if (BC && BC.recs[i] && !BC.recs[i].inCart) {
          var sellableLen = BC.recs[i].items.filter(itemSellable).length;
          if (sellableLen > 1) pickRec(i, (BC.recs[i].idx + 1) % sellableLen);
        }
        return true;
      case 'b-pick':
        e.stopPropagation();
        pickRec(i, +el.getAttribute('data-j'));
        return true;
      case 'b-look-zoom':
        if (BC) {
          var entries = currentOutfitEntries();
          var tLook = cardTotals();
          openLookZoom(entries.map(function (x) { return x.pid; }), tLook.price, tLook.list, entries, BC.lookUrl);
        }
        return true;
      case 'bg-look-zoom':
        if (b) {
          var bgEntries = b.items.map(function (it) {
            var p = PM[it.pid];
            return { role: it.slotName || '搭配', pid: it.pid, skuId: it.skuId, title: p ? p.title : '' };
          });
          openLookZoom(b.items.map(function (it) { return it.pid; }), b.price, bundleList(b), bgEntries, b.lookUrl);
        }
        return true;
      case 'addon-toggle':
        S.addOnOpen = !S.addOnOpen;
        keepCart();
        return true;
      case 'b-quick':
        var slotAttr = el.getAttribute('data-slot');
        openQuick(+el.getAttribute('data-id'), {
          slot: slotAttr != null ? +slotAttr : null,
          ck: el.getAttribute('data-ck') || null,
          bid: bid || null,
          k: k
        });
        return true;
      case 'qv-opt':
        if (el.classList.contains('disabled') || !QV) return true;
        var qi = +el.getAttribute('data-i'), qid = +el.getAttribute('data-id');
        if (qi === 0) {
          QV.v1 = QV.v1 === qid ? null : qid;
          var qp = PM[QV.pid];
          if (QV.v1 != null && qp && Array.isArray(qp.productAttributes) && qp.productAttributes.length >= 2) {
            var qSku = QV.v2 != null ? findSku(qp, QV.v1, QV.v2) : null;
            if (!qSku || Number(qSku.inventory) <= 0) QV.v2 = firstAvailableSecondVal(qp, QV.v1);
          }
        } else {
          QV.v2 = QV.v2 === qid ? null : qid;
        }
        drawQuick();
        return true;
      case 'qv-ok':
        confirmQuick();
        return true;
      case 'b-close': // 用戶手動關閉：本次瀏覽不再展示（不持久化，刷新後恢復）
        if (BC && BC.busy) return true;
        track('bundle_close', { template_id: BC && BC.tpl.id });
        S.bundleClosed = true;
        var bc = document.getElementById('bundleCard');
        if (bc) bc.classList.add('collapse');
        setTimeout(function () { BC = null; BC_KEY = null; keepCart(); }, 260);
        return true;
      case 'b-add': addBundle(); return true;
      case 'b-rule':
        dialog('<div class="dc"><h3>套裝商品退貨規則</h3><p style="text-align:left;line-height:1.7">· 整套退貨：按實付套裝價退款。<br>· 套裝內單件退貨：按該商品的「套裝分攤價」退款，分攤價按各商品原價比例計算。<br>· 7 天鑑賞期內可申請退貨，商品需保持完整。</p></div><div class="df"><button data-act="close-layer">我知道了</button></div>');
        return true;
      case 'b-check': b.checked = !b.checked; persist(); keepCart(); return true;
      case 'b-qty':
        var d = +el.getAttribute('data-d');
        if (d < 0 && b.qty <= 1) { RB = b.id; openRemoveDialog(); return true; }
        if (d > 0) {
          var same = S.bundles.filter(function (x) { return x.tplId === b.tplId; }).reduce(function (s2, x) { return s2 + x.qty; }, 0);
          if (same >= B.maxPerOrder) { toast('同一套裝每筆訂單最多 ' + B.maxPerOrder + ' 套'); return true; }
        }
        b.qty += d; track('bundle_edit', { bundle_id: b.id, action: 'qty' }); persist(); keepCart(); return true;
      case 'b-remove': RB = b.id; openRemoveDialog(); return true;
      case 'b-remove-all':
        var rb = bundleById(RB); if (rb) { S.bundles = S.bundles.filter(function (x) { return x !== rb; }); persist(); track('bundle_remove', { bundle_id: rb.id, mode: 'all' }); }
        closeLayers(); keepCart(); toast('已移除套裝'); return true;
      case 'b-keep-main':
        var kb = bundleById(RB);
        if (kb) {
          var keepMainIdx = kb.items.map(function (it, idx) { return (idx === 0 || it.fromCart) ? idx : -1; }).filter(function (idx) { return idx > -1; });
          dissolve(kb, keepMainIdx);
          track('bundle_remove', { bundle_id: kb.id, mode: 'keep_main' });
        }
        closeLayers(); keepCart(); toast('已保留你選的商品，恢復原價'); return true;
      case 'b-del-line':
        RB = b.id;
        dialog('<div class="dc"><h3>移除商品</h3><p>移除後將不再享有套裝價，其他商品恢復原價</p></div><div class="df"><button data-act="close-layer">取消</button><button data-act="b-del-line-ok" data-k="' + k + '">確定移除</button></div>');
        return true;
      case 'b-del-line-ok':
        var lb = bundleById(RB);
        if (lb) {
          var keep = lb.items.map(function (x, idx) { return idx; }).filter(function (idx) { return idx !== k; });
          dissolve(lb, keep); track('bundle_remove', { bundle_id: lb.id, mode: 'remove_line', slot_index: k });
        }
        closeLayers(); keepCart(); toast('已解除套裝，其他商品恢復原價'); return true;
      case 'b-edit': openBundleEdit(b); return true;
      case 'b-edit-ok': saveBundleEdit(); return true;
      case 'submit': submitOrder(); return true;
      case 'order-home': closeLayers(); go('/'); return true;
      case 'order-view': closeLayers(); go('/order'); return true;
    }
    return false;
  }
  function openRemoveDialog() {
    dialog('<div class="dc"><h3>移除套裝</h3><p>請選擇移除方式</p></div><div class="df col">' +
      '<button data-act="b-remove-all">全部移除</button><button data-act="b-keep-main">只保留你選的商品</button><button data-act="close-layer">取消</button></div>');
  }

  /* ---------- 地址彈層 ---------- */
  function keepCart() { S.cartScroll = window.scrollY; renderCart(); }
  var AF = null;
  function openAddress() {
    AF = JSON.parse(JSON.stringify(S.address || { type: 'store', name: '', phone: '', store: '', city: D.homeCities[0].name, area: D.homeCities[0].areas[0], detail: '' }));
    drawAddress();
  }
  function phoneHintState(val) {
    var digits = String(val || '').replace(/\D/g, '');
    if (!digits) return { cls: '', txt: '請輸入 09 開頭 10 位台灣手機號碼' };
    if (/^09\d{8}$/.test(digits)) return { cls: ' is-ok', txt: '✓ 手機號碼格式正確（10/10）' };
    if (digits.length >= 2 && digits.slice(0, 2) !== '09') return { cls: ' is-err', txt: '需以 09 開頭（目前已輸入 ' + digits.length + '/10 位）' };
    return { cls: '', txt: '已輸入 ' + digits.length + '/10 位數字' };
  }
  function drawAddress() {
    var city = D.homeCities.filter(function (c) { return c.name === AF.city; })[0] || D.homeCities[0];
    var stores = [];
    (D.sevenStores || []).forEach(function (c) { (c.children || []).forEach(function (a) { (a.children || []).forEach(function (r) { (r.children || []).forEach(function (s) { stores.push({ label: s.storeName + '（' + c.name + a.name + s.addressNumber + '）', name: s.storeName }); }); }); }); });
    var pHint = phoneHintState(AF.phone);
    var inner =
      '<a class="close" data-act="close-layer">×</a><div class="sheet-body addr-form">' +
        '<div class="sec-title" style="margin-top:14px">收貨信息</div>' +
        '<div class="seg"><div class="' + (AF.type === 'store' ? 'on' : '') + '" data-act="addr-type" data-v="store">7-11 超商取貨</div><div class="' + (AF.type === 'home' ? 'on' : '') + '" data-act="addr-type" data-v="home">宅配到府</div></div>' +
        '<div class="field-row"><div class="field"><label>收件人</label><input id="af_name" value="' + esc(AF.name) + '" placeholder="請填寫真實姓名" autocomplete="name"></div>' +
        '<div class="field"><label>手機號碼</label><input id="af_phone" type="tel" inputmode="tel" pattern="[0-9]*" autocomplete="tel" value="' + esc(AF.phone) + '" placeholder="09xxxxxxxx" maxlength="16"><div id="af_phone_hint" class="af-hint' + pHint.cls + '">' + esc(pHint.txt) + '</div></div></div>' +
        (AF.type === 'store' ?
          '<div class="field"><label>取貨門市</label><select id="af_store"><option value="">請選擇 7-11 門市</option>' + stores.map(function (s) { return '<option value="' + esc(s.name) + '"' + (AF.store === s.name ? ' selected' : '') + '>' + esc(s.label) + '</option>'; }).join('') + '</select></div>'
          :
          '<div class="field-row"><div class="field"><label>縣市</label><select id="af_city" data-act-change="city">' + D.homeCities.map(function (c) { return '<option' + (c.name === AF.city ? ' selected' : '') + '>' + c.name + '</option>'; }).join('') + '</select></div>' +
          '<div class="field"><label>區域</label><select id="af_area">' + city.areas.map(function (a) { return '<option' + (a === AF.area ? ' selected' : '') + '>' + a + '</option>'; }).join('') + '</select></div></div>' +
          '<div class="field"><label>詳細地址</label><input id="af_detail" value="' + esc(AF.detail) + '" placeholder="街道、門牌號、樓層" autocomplete="street-address"></div>') +
      '</div><div class="sheet-foot"><button class="btn-main" data-act="addr-save">保存</button></div>';
    var sheet = document.getElementById('addrSheet');
    if (sheet) sheet.innerHTML = inner;
    else layer('<div class="mask" data-act="close-layer"></div><div class="sheet" id="addrSheet">' + inner + '</div>');
    var c = document.getElementById('af_city');
    if (c) c.addEventListener('change', function () { readAddr(); AF.city = c.value; AF.area = (D.homeCities.filter(function (x) { return x.name === c.value; })[0] || {}).areas[0]; drawAddress(); });
    var ph = document.getElementById('af_phone');
    if (ph) {
      ph.addEventListener('input', function () {
        var raw = ph.value;
        var clean = raw.replace(/\D/g, '').slice(0, 10);
        if (raw !== clean) ph.value = clean;
        AF.phone = clean;
        var hEl = document.getElementById('af_phone_hint');
        if (hEl) {
          var st = phoneHintState(clean);
          hEl.className = 'af-hint' + st.cls;
          hEl.textContent = st.txt;
        }
      });
    }
    ['af_name', 'af_phone', 'af_detail'].forEach(function (fid) {
      var inp = document.getElementById(fid);
      if (inp) inp.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); saveAddress(); } });
    });
  }
  function readAddr() {
    ['name', 'phone', 'store', 'area', 'detail', 'city'].forEach(function (k) {
      var el = document.getElementById('af_' + k);
      if (!el) return;
      AF[k] = k === 'phone' ? el.value.replace(/\D/g, '').slice(0, 10) : el.value.trim();
    });
  }
  function saveAddress() {
    readAddr();
    if (!AF.name) return toast('請填寫收件人');
    if (!/^09\d{8}$/.test(AF.phone)) return toast('請填寫正確的手機號碼(09開頭10位)');
    if (AF.type === 'store' && !AF.store) return toast('請選擇取貨門市');
    if (AF.type === 'home' && !AF.detail) return toast('請填寫詳細地址');
    S.address = AF; persist(); closeLayers();
    if (/^#\/user/.test(location.hash)) renderUser();
    else renderCart();
    toast('地址已保存');
  }

  /* ---------- 首頁彈層：足跡 / 搜索 ---------- */
  function openFootprints() {
    var list = S.footprints.map(function (id) { return PM[id]; }).filter(Boolean);
    layer('<div class="mask" data-act="close-layer"></div><div class="sheet"><a class="close" data-act="close-layer">×</a><div class="sheet-body">' +
      '<div class="fp-hd"><div class="sec-title">歷史足跡（' + list.length + '）</div>' + (list.length ? '<a class="fp-clear" data-act="clear-footprints">清空足跡</a>' : '') + '</div>' +
      (list.length ? '<div class="fp-list">' + list.map(recCard).join('') + '</div>' : '<div class="empty-cart" style="padding:30px 0">暫無瀏覽記錄</div>') +
      '</div></div>');
  }
  function getHotSearchWords() {
    var candidates = ['外套', 'T恤', '馬甲', '西裝', '運動鞋', '小白鞋', '包', '裙', '褲', '夾克', '男鞋', '女裝'];
    var words = candidates.filter(function (w) {
      var lw = w.toLowerCase();
      return D.products.some(function (p) { return String(p.title || '').toLowerCase().indexOf(lw) > -1; });
    }).slice(0, 6);
    if (!words.length) {
      D.products.slice(0, 6).forEach(function (p) {
        var tok = String(p.title || '').trim().slice(0, 4);
        if (tok && words.indexOf(tok) < 0) words.push(tok);
      });
    }
    return words;
  }
  function openSearch(kw) {
    var rawKw = String(kw || '').trim();
    var q = rawKw.toLowerCase();
    var res = q ? D.products.filter(function (p) {
      return String(p.title || '').toLowerCase().indexOf(q) > -1 || String(p.id).indexOf(q) > -1;
    }) : [];
    var hotWords = getHotSearchWords();
    var initialResultHtml = '';
    if (rawKw) {
      if (USE_SHOP_PAGINATION) {
        initialResultHtml = '<div class="shop-search-meta">正在全館搜尋「' + esc(rawKw) + '」…</div>' +
          (res.length ? '<div class="fp-list">' + res.map(recCard).join('') + '</div>' : '');
      } else {
        initialResultHtml = res.length
          ? '<div class="fp-list">' + res.map(recCard).join('') + '</div>'
          : '<div class="empty-cart" style="padding:30px 0">沒有找到相關商品</div>';
      }
    }
    layer('<div class="mask" data-act="close-layer"></div><div class="sheet" style="height:80vh"><a class="close" data-act="close-layer">×</a><div class="sheet-body">' +
      '<div class="search-box" style="padding-right:28px"><input id="kw" placeholder="搜索商品名稱或編號" value="' + esc(rawKw) + '"><button data-act="do-search">搜索</button></div>' +
      (hotWords.length ? '<div class="hot-words">' + hotWords.map(function (w) { return '<span data-act="hot" data-v="' + esc(w) + '">' + esc(w) + '</span>'; }).join('') + '</div>' : '') +
      '<div id="shopSearchResults">' + initialResultHtml + '</div>' +
      '</div></div>');
    var input = document.getElementById('kw');
    if (input) {
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter') openSearch(input.value.trim()); });
    }
    if (USE_SHOP_PAGINATION && rawKw) {
      var reqSeq = ++searchReqSeq;
      API.listShopProducts({ q: rawKw, page: 1, pageSize: 30 }).then(function (data) {
        if (reqSeq !== searchReqSeq) return;
        var box = document.getElementById('shopSearchResults');
        if (!box) return;
        var list = (data && Array.isArray(data.items) ? data.items : []).map(mergeShopProduct).filter(Boolean);
        var total = data && data.total != null ? Number(data.total) : list.length;
        if (!list.length) {
          box.innerHTML = '<div class="empty-cart" style="padding:30px 0">全館沒有找到「' + esc(rawKw) + '」相關商品</div>';
        } else {
          box.innerHTML = '<div class="shop-search-meta">全館共找到 ' + money(total) + ' 件商品' + (total > list.length ? ('（顯示前 ' + list.length + ' 件）') : '') + '</div>' +
            '<div class="fp-list">' + list.map(recCard).join('') + '</div>';
        }
      }).catch(function () {
        if (reqSeq !== searchReqSeq) return;
        var box = document.getElementById('shopSearchResults');
        if (!box) return;
        box.innerHTML = res.length
          ? '<div class="fp-list">' + res.map(recCard).join('') + '</div>'
          : '<div class="empty-cart" style="padding:30px 0">沒有找到相關商品</div>';
      });
    }
  }

  /* ---------- 彈層 / 提示 ---------- */
  function layer(html) {
    var l = document.getElementById('gg-layer');
    if (!l) { l = document.createElement('div'); l.id = 'gg-layer'; document.body.appendChild(l); }
    l.innerHTML = html;
  }
  function closeLayers() { var l = document.getElementById('gg-layer'); if (l) l.innerHTML = ''; SK = null; QV = null; }
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      var l = document.getElementById('gg-layer');
      if (l && l.innerHTML) {
        e.preventDefault();
        closeLayers();
      }
    }
  });
  var toastTimer;
  function toast(msg, ms) {
    var t = document.getElementById('gg-toast');
    if (!t) { t = document.createElement('div'); t.id = 'gg-toast'; document.body.appendChild(t); }
    t.innerHTML = '<div class="toast">' + esc(msg) + '</div>';
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.innerHTML = ''; }, ms || 1600);
  }
  function dialog(html) { layer('<div class="mask"></div><div class="dialog">' + html + '</div>'); }

  /* ---------- 事件委派 ---------- */
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    var a = el.getAttribute('data-act'), id = +el.getAttribute('data-id'), v = el.getAttribute('data-v'), k = el.getAttribute('data-k');
    var item = k ? S.cart.filter(function (c) { return c.key === k; })[0] : null;
    if (bundleAct(a, el, e)) return;
    switch (a) {
      case 'cat': S.cat = id; S.sub = null; S.homeScroll = 0; renderHome(); break;
      case 'sub': S.sub = id; S.homeScroll = 0; renderHome(); break;
      case 'sub-reset': S.sub = null; S.homeScroll = 0; renderHome(); break;
      case 'shop-load-more':
        if (USE_SHOP_PAGINATION && !shopFeed.loadingMore) {
          var lmNav = D.nav.filter(function (n) { return n.isTopNavigation !== false; });
          var lmCur = lmNav.filter(function (n) { return n.id === S.cat; })[0] || lmNav[0];
          var lmSubs = (lmCur.childrens || []).filter(function (c) { return c.isShow !== false; });
          var lmSubObj = S.sub ? lmSubs.filter(function (s) { return s.id === S.sub; })[0] : null;
          var lmSubName = (lmSubObj && lmSubObj.name !== '全部商品') ? lmSubObj.name : '';
          fetchShopHomePage(lmCur.id, lmSubName, Math.max(1, shopFeed.page) + 1, true);
        }
        break;
      case 'product':
        if (location.hash.replace('#', '') === '' || location.hash === '#/') S.homeScroll = window.scrollY;
        closeLayers(); go('/p/' + id); break;
      case 'back': if (history.length > 1) history.back(); else go('/'); break;
      case 'tab':
        if (v === 'home') go('/');
        else if (v === 'favs') go('/favs');
        else if (v === 'cart') go('/cart');
        else if (v === 'user') go('/user');
        break;
      case 'fav-rm':
        e.stopPropagation();
        S.favs = S.favs.filter(function (x) { return x !== id; });
        persist();
        renderFavs();
        toast('已取消收藏');
        break;
      case 'view-order':
        if (v) go('/order/' + encodeURIComponent(v));
        break;
      case 'user-scroll-orders':
        var ordSec = document.getElementById('userOrdersSec');
        if (ordSec) ordSec.scrollIntoView({ behavior: 'smooth', block: 'start' });
        break;
      case 'clear-footprints':
        S.footprints = [];
        persist();
        closeLayers();
        if (/^#\/user/.test(location.hash)) renderUser();
        toast('已清空歷史足跡');
        break;
      case 'footprints': openFootprints(); break;
      case 'search': openSearch(''); break;
      case 'do-search': openSearch(document.getElementById('kw').value.trim()); break;
      case 'hot': openSearch(v); break;
      case 'kefu': toast('客服 LINE：@guangguang'); break;
      case 'sku':
        if (el.getAttribute('data-ship') && DS) DS.ship = el.getAttribute('data-ship');
        openSku(el.getAttribute('data-mode')); break;
      case 'fav':
        var fi = S.favs.indexOf(id);
        if (fi > -1) S.favs.splice(fi, 1); else S.favs.push(id);
        persist(); renderDetailKeepScroll(); toast(fi > -1 ? '已取消收藏' : '收藏成功'); break;
      case 'coupon': S.coupon = true; persist(); renderDetailKeepScroll(); toast('領取成功，結算時自動使用'); break;
      case 'edit-sku': openSku('edit', k); break;
      case 'close-layer': closeLayers(); if (DS && /\/p\//.test(location.hash)) renderDetail(PM[DS.pid]); break;
      case 'opt':
        if (el.classList.contains('disabled') || !SK) return;
        var i = +el.getAttribute('data-i');
        var sp = PM[SK.st.pid];
        if (i === 0) {
          SK.st.v1 = SK.st.v1 === id ? null : id;
          if (SK.st.v1 != null && sp && Array.isArray(sp.productAttributes) && sp.productAttributes.length >= 2) {
            var matchS = SK.st.v2 != null ? findSku(sp, SK.st.v1, SK.st.v2) : null;
            if (!matchS || Number(matchS.inventory) <= 0) SK.st.v2 = firstAvailableSecondVal(sp, SK.st.v1);
          }
        } else {
          SK.st.v2 = SK.st.v2 === id ? null : id;
        }
        var maxAfterOpt = maxSkuQty(sp, SK.st);
        if (SK.st.qty > maxAfterOpt) SK.st.qty = maxAfterOpt;
        drawSku(); break;
      case 'ship': SK.st.ship = v; drawSku(); break;
      case 'qty':
        if (!SK) break;
        var qp2 = PM[SK.st.pid];
        var qMax = maxSkuQty(qp2, SK.st);
        var qDelta = +el.getAttribute('data-d');
        if (qDelta > 0 && SK.st.qty >= qMax) {
          toast('已達當前規格最大庫存（' + qMax + ' 件）');
          break;
        }
        SK.st.qty = Math.max(1, Math.min(qMax, SK.st.qty + qDelta));
        drawSku(); break;
      case 'sku-ok': confirmSku(el.getAttribute('data-mode')); break;
      case 'check':
        if (!item) break;
        item.checked = !item.checked;
        BC = null; BC_KEY = null;
        persist(); keepCart(); break;
      case 'check-all':
        var on = !(S.cart.every(function (c) { return c.checked; }) && S.bundles.every(function (b) { return b.checked; }));
        S.cart.forEach(function (c) { c.checked = on; });
        S.bundles.forEach(function (b) { b.checked = on; });
        BC = null; BC_KEY = null;
        persist(); keepCart(); break;
      case 'cqty':
        if (!item) break;
        var cd = +el.getAttribute('data-d');
        if (item.qty <= 1 && cd < 0) {
          dialog('<div class="dc">確定要刪除這件商品嗎？</div><div class="df"><button data-act="close-layer">取消</button><button data-act="del-ok" data-k="' + k + '">刪除</button></div>');
          break;
        }
        var cp = PM[item.pid];
        var cSku = cp && cp.productSkus.filter(function (s) { return s.id === item.skuId; })[0];
        var cMax = cSku ? Math.max(1, Math.min(99, Math.floor(Number(cSku.inventory) || 0))) : 99;
        if (cd > 0 && item.qty >= cMax) {
          toast('已達當前規格最大庫存（' + cMax + ' 件）');
          break;
        }
        item.qty = Math.max(1, Math.min(cMax, item.qty + cd)); persist(); keepCart(); break;
      case 'addon':
        e.stopPropagation();
        if (!PM[id] && API) {
          toast('載入商品規格中…');
          API.getShopProduct(id).then(function (res) {
            if (res && res.product && mergeShopProduct(res.product)) {
              DS = { pid: id, v1: null, v2: null, ship: 'sea', qty: 1 };
              openSku('cart');
            }
          }).catch(function () { toast('商品載入失敗'); });
          break;
        }
        DS = { pid: id, v1: null, v2: null, ship: 'sea', qty: 1 };
        openSku('cart'); break;
      case 'swap': S.addOnPage++; keepCart(); break;
      case 'more-rec': S.addOnMore = !S.addOnMore; keepCart(); break;
      case 'coupon-input': if (!S.coupon) toast('暫無可用折價券，可在商品詳情頁領取新人8折券'); break;
      case 'freight-tip': e.stopPropagation(); toast('單筆滿NT$900免運費，未滿收取運費NT$40'); return;
      case 'cod-tip': e.stopPropagation(); toast('貨到付款：送達/取貨時再付款，請注意簽收'); return;
      case 'show-detail':
        var dt = document.getElementById('ctDetail');
        if (dt) window.scrollTo({ top: dt.getBoundingClientRect().top + window.scrollY - 56, behavior: 'smooth' });
        break;
      case 'del':
        e.stopPropagation();
        dialog('<div class="dc">確定要刪除這件商品嗎？</div><div class="df"><button data-act="close-layer">取消</button><button data-act="del-ok" data-k="' + k + '">刪除</button></div>'); break;
      case 'del-ok':
        S.cart = S.cart.filter(function (c) { return c.key !== k; });
        if (S.targetKey === k) { S.targetKey = null; S.setIdx = 0; }
        BC = null; BC_KEY = null;
        persist(); closeLayers(); keepCart(); toast('已刪除'); break;
      case 'pay': S.pay = v; keepCart(); break;
      case 'address': openAddress(); break;
      case 'addr-type': readAddr(); AF.type = v; drawAddress(); break;
      case 'addr-save': saveAddress(); break;
    }
  });

  route();
})();
