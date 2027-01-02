/* ==========================================================
   逛逛运动 · 生产后端 REST API 客户端
   - 本地/生产部署直连 /api/* (Node.js + SQLite + 蜗牛购 API + AI 中转)
   - 管理端先校验登录态（账号 + 密码 + 图形验证码）
   - 若直接作为静态页打开（如 GitHub Pages），自动降级使用本地 mock 数据
   ========================================================== */
(function () {
  'use strict';

  function getVisitorId() {
    var key = 'gg_visitor_id';
    try {
      var id = localStorage.getItem(key);
      if (!id) {
        id = (window.crypto && crypto.randomUUID)
          ? 'v_' + crypto.randomUUID().replace(/-/g, '')
          : 'v_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
        localStorage.setItem(key, id);
      }
      return id;
    } catch (e) {
      return 'v_session';
    }
  }

  function buildUrl(path, query) {
    if (!query) return path;
    var parts = [];
    Object.keys(query).forEach(function (k) {
      var v = query[k];
      if (v !== undefined && v !== null && v !== '' && v !== 'all') {
        parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(v)));
      }
    });
    return parts.length ? path + (path.indexOf('?') > -1 ? '&' : '?') + parts.join('&') : path;
  }

  function req(method, path, body, query) {
    var opts = {
      method: method,
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        'X-Visitor-Id': getVisitorId()
      },
      cache: 'no-store'
    };
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    return fetch(buildUrl(path, query), opts).then(function (resp) {
      return resp.text().then(function (txt) {
        var data = null;
        try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = null; }
        if (!resp.ok) {
          var err = new Error((data && data.error) || ('HTTP ' + resp.status));
          err.status = resp.status;
          err.data = data;
          if (resp.status === 401 && data && data.code === 'AUTH_REQUIRED' && typeof api.onAuthRequired === 'function') {
            api.onAuthRequired(err);
          }
          throw err;
        }
        return data;
      });
    });
  }

  function applyBundleCfgToGlobal(cfg) {
    if (!cfg || !window.GG_BUNDLE) return;
    var B = window.GG_BUNDLE;
    if (cfg.user) {
      if (Array.isArray(cfg.user.brandPref)) B.user.brandPref = cfg.user.brandPref;
      if (cfg.user.sizePref) B.user.sizePref = Object.assign({}, B.user.sizePref, cfg.user.sizePref);
    }
    if (Array.isArray(cfg.justSoldOut)) B.justSoldOut = cfg.justSoldOut;
    if (Array.isArray(cfg.blacklist)) B.blacklist = cfg.blacklist;
    if (typeof cfg.maxPerOrder === 'number') B.maxPerOrder = cfg.maxPerOrder;
    if (cfg.bundle) {
      if (typeof cfg.bundle.enabled === 'boolean') B.bundle.enabled = cfg.bundle.enabled;
      if (cfg.bundle.name) B.bundle.name = cfg.bundle.name;
      if (typeof cfg.bundle.rate === 'number') B.bundle.rate = cfg.bundle.rate;
      if (Array.isArray(cfg.bundle.slots) && cfg.bundle.slots.length) B.bundle.slots = cfg.bundle.slots;
    }
    if (cfg.outfitLooks && typeof cfg.outfitLooks === 'object') {
      var cleanLooks = {};
      Object.keys(cfg.outfitLooks).forEach(function (k) {
        var u = String(cfg.outfitLooks[k] || '').trim();
        if (u && !/(?:^|\/)image\/outfits\//i.test(u)) cleanLooks[k] = u;
      });
      B.outfitLooks = cleanLooks;
    }
  }

  var nativeShopById = {};
  function normalizeShopProduct(p, base) {
    if (!p) return null;
    var refBase = (base && typeof base === 'object') ? base : nativeShopById[p.id];
    var skus = (p.productSkus || []).map(function (s) {
      return Object.assign({}, s, {
        productAttributeValueId1: s.productAttributeValueId1 || s.attrValId1 || null,
        productAttributeValueId2: s.productAttributeValueId2 || s.attrValId2 || null,
        productAttributeValueId3: s.productAttributeValueId3 || s.attrValId3 || null,
        price: Number(s.price) || Number(p.maxPrice) || Number(p.minPrice) || 0,
        depletionPrice: Number(s.depletionPrice) || Number(s.appPrice) || Number(p.minPrice) || 0,
        inventory: s.inventory != null ? Number(s.inventory) : 0
      });
    });
    if (refBase && p.source !== 'woniugou') {
      var skuMap = {};
      skus.forEach(function (s) { skuMap[s.id] = s; });
      var updatedSkus = (refBase.productSkus || []).map(function (bs) {
        var live = skuMap[bs.id];
        return live ? Object.assign({}, bs, { inventory: live.inventory, price: live.price || bs.price, depletionPrice: live.depletionPrice || bs.depletionPrice }) : bs;
      });
      return Object.assign({}, refBase, { productSkus: updatedSkus, _fullLoaded: true });
    }
    var skuImg = '';
    if (p.source === 'woniugou') {
      var inStockSku = skus.filter(function (s) { return s && s.productImageUrl && Number(s.inventory) > 0; })[0];
      var anySku = skus.filter(function (s) { return s && s.productImageUrl; })[0];
      skuImg = (inStockSku && inStockSku.productImageUrl) || (anySku && anySku.productImageUrl) || '';
    }
    var hasRealMain = Boolean(p.productImageUrl && !/placeholder\.png$/i.test(p.productImageUrl));
    var mainImg = (hasRealMain ? p.productImageUrl : '') || skuImg || (p.carouselImages && p.carouselImages[0]) || (skus[0] && skus[0].productImageUrl) || '../image/placeholder.png';
    var carImgs = [];
    var pushCar = function (u) { if (u && carImgs.indexOf(u) < 0 && carImgs.length < 12) carImgs.push(u); };
    if (p.source === 'woniugou') {
      pushCar(mainImg);
      (Array.isArray(p.carouselImages) ? p.carouselImages : []).forEach(pushCar);
      skus.forEach(function (s) { pushCar(s.productImageUrl); });
      pushCar(p.productImageUrl);
    } else {
      (Array.isArray(p.carouselImages) ? p.carouselImages : []).forEach(pushCar);
      if (!carImgs.length) pushCar(mainImg);
    }
    return Object.assign({}, p, {
      productImageUrl: mainImg,
      carouselImages: carImgs,
      detailImages: Array.isArray(p.detailImages) ? p.detailImages : [],
      productDetailsHtml: p.productDetailsHtml || '',
      productAttributes: Array.isArray(p.productAttributes) ? p.productAttributes : [],
      productSkus: skus,
      _fullLoaded: p._fullLoaded !== false
    });
  }

  function applyBootstrapToGlobals(data, role) {
    window.GG_BOOTSTRAP = data;
    if (!data) return;
    var B = window.GG_BUNDLE;
    if (B) {
      if (data.categories) B.categories = Object.assign({}, B.categories || {}, data.categories);
      if (data.brands) B.brands = Object.assign({}, B.brands || {}, data.brands);
      applyBundleCfgToGlobal(data.bundleCfg);
    }
    if (role === 'shop' && window.GG_DATA) {
      if (Array.isArray(data.freightRules) && data.freightRules.length) {
        window.GG_DATA.freightConfig = { freightRules: data.freightRules };
      }
      if (Array.isArray(data.products)) {
        (window.GG_DATA.products || []).forEach(function (p) { if (p && !nativeShopById[p.id]) nativeShopById[p.id] = p; });
        var merged = [];
        var seen = {};
        data.products.forEach(function (p) {
          if (!p || seen[p.id]) return;
          seen[p.id] = true;
          merged.push(normalizeShopProduct(p, nativeShopById[p.id]));
        });
        window.GG_DATA.products = merged;
      }
      window.GG_DATA.productsTotal = data.productsTotal != null ? Number(data.productsTotal) : (window.GG_DATA.products || []).length;
      window.GG_DATA.productsPaginated = Boolean(data.productsPaginated);
    }
  }

  function injectScript(src) {
    var s = document.createElement('script');
    s.src = src;
    document.body.appendChild(s);
  }

  function renderAdminLogin(scriptSrc, noticeMsg) {
    var root = document.getElementById('admin-root');
    if (!root) return;
    var captchaId = '';
    var busy = false;

    root.innerHTML =
      '<div class="adm-login-wrap">' +
        '<div class="adm-login-card">' +
          '<div class="adm-login-brand">' +
            '<div class="adm-login-logo">GG</div>' +
            '<div>' +
              '<h1>逛逛运动 · 搭配后台</h1>' +
              '<p>套装搭配与商品运营控制台</p>' +
            '</div>' +
          '</div>' +
          '<div id="login-err" class="adm-login-err" style="' + (noticeMsg ? '' : 'display:none') + '">' + (noticeMsg || '') + '</div>' +
          '<form id="adm-login-form" class="adm-login-form" autocomplete="on" novalidate>' +
            '<div class="adm-login-field">' +
              '<label for="lg_user">账号</label>' +
              '<input class="inp" id="lg_user" name="username" type="text" placeholder="管理员账号" autocomplete="username" autofocus>' +
            '</div>' +
            '<div class="adm-login-field">' +
              '<label for="lg_pass">密码</label>' +
              '<div class="adm-pass-wrap">' +
                '<input class="inp" id="lg_pass" name="password" type="password" placeholder="登录密码" autocomplete="current-password">' +
                '<button type="button" class="adm-pass-eye" id="lg_eye" title="显示/隐藏密码">显示</button>' +
              '</div>' +
            '</div>' +
            '<div class="adm-login-field">' +
              '<label for="lg_cap">验证码</label>' +
              '<div class="adm-captcha-row">' +
                '<input class="inp" id="lg_cap" name="captcha" type="text" maxlength="6" placeholder="右侧字符" autocomplete="off">' +
                '<button type="button" class="adm-captcha-box" id="lg_cap_btn" title="点击刷新验证码">加载中…</button>' +
              '</div>' +
              '<div class="adm-captcha-tip">点击图形刷新，不区分大小写</div>' +
            '</div>' +
            '<button type="submit" class="btn btn-primary adm-login-submit" id="lg_submit">登录</button>' +
          '</form>' +
          '<div class="adm-login-foot">' +
            '<span>Session 安全校验</span>' +
            '<a href="../shop/index.html" target="_blank">前台商城 ↗</a>' +
          '</div>' +
        '</div>' +
      '</div>';

    var errEl = document.getElementById('login-err');
    var capBtn = document.getElementById('lg_cap_btn');
    var capInp = document.getElementById('lg_cap');
    var eyeBtn = document.getElementById('lg_eye');
    var passInp = document.getElementById('lg_pass');
    var submitBtn = document.getElementById('lg_submit');
    var form = document.getElementById('adm-login-form');

    function showErr(msg) {
      if (!errEl) return;
      if (!msg) { errEl.style.display = 'none'; errEl.textContent = ''; return; }
      errEl.style.display = 'block';
      errEl.textContent = msg;
    }

    function loadCaptcha() {
      capBtn.textContent = '刷新中…';
      return api.getCaptcha().then(function (res) {
        captchaId = res.captchaId || '';
        capBtn.innerHTML = res.svg || '重试';
        if (capInp) capInp.value = '';
      }).catch(function () {
        capBtn.textContent = '点击重试';
      });
    }

    capBtn.addEventListener('click', loadCaptcha);
    eyeBtn.addEventListener('click', function () {
      var show = passInp.type === 'password';
      passInp.type = show ? 'text' : 'password';
      eyeBtn.textContent = show ? '隐藏' : '显示';
    });
    form.addEventListener('input', function () { showErr(''); });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (busy) return;
      var userInp = document.getElementById('lg_user');
      var username = (userInp && userInp.value || '').trim();
      var password = passInp.value || '';
      var captchaCode = (capInp.value || '').trim();
      if (!username) { showErr('请输入管理员账号'); if (userInp) userInp.focus(); return; }
      if (!password) { showErr('请输入登录密码'); passInp.focus(); return; }
      if (!captchaCode) { showErr('请输入图形验证码'); capInp.focus(); return; }

      busy = true;
      submitBtn.disabled = true;
      submitBtn.textContent = '验证中…';
      showErr('');

      api.login({
        username: username,
        password: password,
        captchaId: captchaId,
        captchaCode: captchaCode
      }).then(function () {
        return api.bootstrap();
      }).then(function (data) {
        api.available = true;
        applyBootstrapToGlobals(data, 'admin');
        root.innerHTML = '';
        injectScript(scriptSrc);
      }).catch(function (err) {
        busy = false;
        submitBtn.disabled = false;
        submitBtn.textContent = '登录';
        showErr((err && err.message) || '登录失败，请重试');
        loadCaptcha();
      });
    });

    loadCaptcha();
  }

  function renderShopBootSkeleton() {
    var root = document.getElementById('app-root');
    if (!root || root.childNodes.length) return;
    var cards = '';
    for (var i = 0; i < 4; i++) {
      cards += '<div class="gg-boot-sk-card">' +
        '<div class="sk-box gg-boot-sk-img"></div>' +
        '<div class="sk-box gg-boot-sk-line"></div>' +
        '<div class="sk-box gg-boot-sk-line short"></div>' +
        '<div class="sk-box gg-boot-sk-price"></div>' +
      '</div>';
    }
    root.innerHTML =
      '<div class="gg-boot-sk" aria-busy="true" aria-label="正在加載商品資料">' +
        '<div class="gg-boot-sk-hd">' +
          '<div class="gg-boot-sk-top">' +
            '<div class="sk-box gg-boot-sk-logo"></div>' +
            '<div class="sk-box gg-boot-sk-search"></div>' +
            '<div class="sk-box gg-boot-sk-ico"></div>' +
          '</div>' +
          '<div class="gg-boot-sk-tabs">' +
            '<div class="sk-box gg-boot-sk-tab"></div>' +
            '<div class="sk-box gg-boot-sk-tab"></div>' +
            '<div class="sk-box gg-boot-sk-tab"></div>' +
            '<div class="sk-box gg-boot-sk-tab"></div>' +
            '<div class="sk-box gg-boot-sk-tab"></div>' +
          '</div>' +
        '</div>' +
        '<div class="sk-box gg-boot-sk-banner"></div>' +
        '<div class="gg-boot-sk-grid">' + cards + '</div>' +
        '<div class="gg-boot-sk-tabbar">' +
          '<div class="sk-box gg-boot-sk-nav"></div>' +
          '<div class="sk-box gg-boot-sk-nav"></div>' +
          '<div class="sk-box gg-boot-sk-nav"></div>' +
          '<div class="sk-box gg-boot-sk-nav"></div>' +
        '</div>' +
      '</div>';
  }

  function renderAdminBootSkeleton() {
    var root = document.getElementById('admin-root');
    if (!root || root.childNodes.length) return;
    var navItems = '';
    for (var i = 0; i < 6; i++) {
      navItems += '<div class="adm-sk-dark" style="height:36px;width:100%"></div>';
    }
    var kpis = '';
    for (var j = 0; j < 4; j++) {
      kpis += '<div class="adm-boot-sk-kpi"><div class="adm-sk" style="height:12px;width:45%"></div><div class="adm-sk" style="height:24px;width:60%"></div><div class="adm-sk" style="height:10px;width:75%"></div></div>';
    }
    var rows = '';
    for (var r = 0; r < 5; r++) {
      rows += '<div style="display:flex;gap:12px;align-items:center">' +
        '<div class="adm-sk" style="width:42px;height:42px;flex-shrink:0"></div>' +
        '<div style="flex:1;display:flex;flex-direction:column;gap:6px"><div class="adm-sk" style="height:13px;width:55%"></div><div class="adm-sk" style="height:10px;width:35%"></div></div>' +
        '<div class="adm-sk" style="width:84px;height:24px"></div>' +
      '</div>';
    }
    root.innerHTML =
      '<div class="adm-boot-sk" aria-busy="true" aria-label="正在加载管理后台">' +
        '<div class="adm-boot-sk-side">' +
          '<div class="adm-sk-dark" style="height:40px;margin-bottom:8px"></div>' +
          navItems +
        '</div>' +
        '<div class="adm-boot-sk-main">' +
          '<div class="adm-boot-sk-top">' +
            '<div class="adm-sk" style="height:22px;width:220px"></div>' +
            '<div class="adm-sk" style="height:32px;width:120px"></div>' +
          '</div>' +
          '<div class="adm-boot-sk-body">' +
            '<div class="adm-boot-sk-kpis">' + kpis + '</div>' +
            '<div class="adm-boot-sk-card">' + rows + '</div>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  var api = {
    available: false,
    bootError: null,
    onAuthRequired: null,
    getVisitorId: getVisitorId,
    // Auth
    getCaptcha: function () { return req('GET', '/api/auth/captcha'); },
    authMe: function () { return req('GET', '/api/auth/me'); },
    login: function (payload) { return req('POST', '/api/auth/login', payload); },
    logout: function () { return req('POST', '/api/auth/logout', {}); },
    // Bootstrap
    bootstrap: function () { return req('GET', '/api/bootstrap'); },
    shopBootstrap: function () { return req('GET', '/api/shop/bootstrap'); },
    // Settings & AI
    getSettings: function () { return req('GET', '/api/settings'); },
    saveSettings: function (payload) { return req('PUT', '/api/settings', payload); },
    getAiConfig: function () { return req('GET', '/api/ai-config'); },
    saveAiConfig: function (payload) { return req('PUT', '/api/ai-config', payload); },
    testAiConfig: function (payload) { return req('POST', '/api/ai-config/test', payload || {}); },
    runAiScene: function (scene, prompt, context, referenceImages) {
      return req('POST', '/api/ai/run', { scene: scene, prompt: prompt, context: context, referenceImages: referenceImages || [] });
    },
    recommendPlans: function (payload) { return req('POST', '/api/ai/recommend-plans', payload); },
    batchPair: function (payload) { return req('POST', '/api/ai/batch-pair', payload); },
    renameOutfit: function (payload) { return req('POST', '/api/ai/rename-outfit', payload || {}); },
    generateOutfitImages: function (payload) { return req('POST', '/api/ai/generate-outfit-images', payload); },
    generateModel: function (payload) { return req('POST', '/api/ai/generate-model', payload); },
    indexEmbeddings: function (payload) {
      var body = (payload && typeof payload === 'object') ? payload : { limit: payload || 50 };
      return req('POST', '/api/ai/index-embeddings', body);
    },
    startEmbeddingIndex: function (payload) { return req('POST', '/api/ai/index-embeddings/start', payload || {}); },
    getEmbeddingIndexStatus: function () { return req('GET', '/api/ai/index-embeddings/status'); },
    cancelEmbeddingIndex: function () { return req('POST', '/api/ai/index-embeddings/cancel', {}); },
    startVisualProfiles: function (payload) { return req('POST', '/api/ai/visual-profiles/start', payload || {}); },
    getVisualProfilesStatus: function () { return req('GET', '/api/ai/visual-profiles/status'); },
    cancelVisualProfiles: function () { return req('POST', '/api/ai/visual-profiles/cancel', {}); },
    // Woniugou
    testWoniugouConfig: function (payload) { return req('POST', '/api/woniugou/test', payload || {}); },
    getDictionaries: function () { return req('GET', '/api/woniugou/dictionaries'); },
    syncDictionaries: function () { return req('POST', '/api/woniugou/dictionaries/sync', {}); },
    listWoniugouProducts: function (query) { return req('GET', '/api/woniugou/products', undefined, query); },
    getWoniugouProduct: function (id) { return req('GET', '/api/woniugou/products/' + encodeURIComponent(id)); },
    pullWoniugouProducts: function (ids, addToExt) {
      return req('POST', '/api/woniugou/products/pull', { ids: ids, addToExt: Boolean(addToExt) });
    },
    startWoniugouSync: function (payload) { return req('POST', '/api/woniugou/sync/start', payload || {}); },
    getWoniugouSyncStatus: function () { return req('GET', '/api/woniugou/sync/status'); },
    cancelWoniugouSync: function () { return req('POST', '/api/woniugou/sync/cancel', {}); },
    getUpDownLogs: function (query) { return req('GET', '/api/woniugou/updown-logs', undefined, query); },
    // Admin domain data
    listLocalProducts: function (query) { return req('GET', '/api/products', undefined, query); },
    listProducts: function (query) { return req('GET', '/api/products', undefined, query); },
    getLocalProduct: function (pid) { return req('GET', '/api/products/' + encodeURIComponent(pid)); },
    getProfileStats: function () { return req('GET', '/api/products/profile-stats'); },
    rebuildProfiles: function () { return req('POST', '/api/products/rebuild-profiles', {}); },
    setExtLib: function (pid, inExtLib) {
      return req('PATCH', '/api/products/' + encodeURIComponent(pid) + '/ext', { inExtLib: Boolean(inExtLib) });
    },
    deleteProduct: function (pid) { return req('DELETE', '/api/products/' + encodeURIComponent(pid)); },
    bulkDeleteProducts: function (payload) { return req('POST', '/api/products/bulk-delete', payload || {}); },
    listPairedSets: function () { return req('GET', '/api/paired-sets'); },
    savePairedSet: function (rec, isUpdate) {
      return isUpdate
        ? req('PUT', '/api/paired-sets/' + encodeURIComponent(rec.id), rec)
        : req('POST', '/api/paired-sets', rec);
    },
    deletePairedSet: function (id) { return req('DELETE', '/api/paired-sets/' + encodeURIComponent(id)); },
    bulkApprovePairedSets: function (ids) { return req('POST', '/api/paired-sets/bulk-approve', { ids: ids }); },
    bulkUpdatePairedSetRate: function (payload) { return req('POST', '/api/paired-sets/bulk-rate', payload || {}); },
    saveModel: function (m, isUpdate) {
      return isUpdate
        ? req('PUT', '/api/models/' + encodeURIComponent(m.id), m)
        : req('POST', '/api/models', m);
    },
    deleteModel: function (id) { return req('DELETE', '/api/models/' + encodeURIComponent(id)); },
    saveBundleCfg: function (cfg) { return req('PUT', '/api/bundle-config', cfg); },
    getSyncLogs: function () { return req('GET', '/api/sync-logs'); },
    listAdminUsers: function () { return req('GET', '/api/admin/users'); },
    createAdminUser: function (payload) { return req('POST', '/api/admin/users', payload); },
    updateAdminUser: function (id, payload) { return req('PUT', '/api/admin/users/' + encodeURIComponent(id), payload); },
    updateAdminUserPassword: function (id, payload) { return req('POST', '/api/admin/users/' + encodeURIComponent(id) + '/password', payload); },
    kickAdminUser: function (id) { return req('POST', '/api/admin/users/' + encodeURIComponent(id) + '/kick', {}); },
    deleteAdminUser: function (id) { return req('DELETE', '/api/admin/users/' + encodeURIComponent(id)); },
    getAdminOrders: function (limit) { return req('GET', '/api/admin/orders', undefined, { limit: limit || 100 }); },
    getAdminAnalytics: function () { return req('GET', '/api/admin/analytics'); },
    getOpenApiConfig: function () { return req('GET', '/api/open-api/config'); },
    saveOpenApiConfig: function (payload) { return req('PUT', '/api/open-api/config', payload || {}); },
    testOpenApi: function (payload) { return req('POST', '/api/open-api/test', payload || {}); },
    getOpenApiLogs: function (limit) { return req('GET', '/api/open-api/logs', undefined, { limit: limit || 50 }); },
    getOpenApiDoc: function () { return req('GET', '/api/open-api/doc'); },
    // Raw Data datasets
    listRawDatasets: function () { return req('GET', '/api/raw-data/datasets'); },
    queryRawData: function (categoryKey, query) {
      return req('GET', '/api/raw-data/' + encodeURIComponent(categoryKey), undefined, query);
    },
    getRawDataRecord: function (categoryKey, rowId) {
      return req('GET', '/api/raw-data/' + encodeURIComponent(categoryKey) + '/' + encodeURIComponent(rowId));
    },
    importRawData: function (payload) { return req('POST', '/api/raw-data/import', payload); },
    resetRawData: function (categoryKey) {
      return req('POST', '/api/raw-data/reset', categoryKey ? { categoryKey: categoryKey } : {});
    },
    // GGHT 3-tier recommendations
    getGghtRecoSummary: function () { return req('GET', '/api/gght-reco/summary'); },
    queryGghtRecoProducts: function (query) { return req('GET', '/api/gght-reco/products', undefined, query); },
    getGghtRecoProduct: function (pid) { return req('GET', '/api/gght-reco/products/' + encodeURIComponent(pid)); },
    importGghtRecoFromRaw: function (mode) { return req('POST', '/api/gght-reco/import-from-raw', { mode: mode || 'merge' }); },
    recomputeGghtReco: function () { return req('POST', '/api/gght-reco/recompute', {}); },
    resetGghtReco: function () { return req('POST', '/api/gght-reco/reset', {}); },
    getGghtRecoExportUrl: function (query) { return buildUrl('/api/gght-reco/export.xlsx', query); },
    // Product Test (蜗牛pro · 商品测试)
    listProductTestChannelSpecs: function () { return req('GET', '/api/product-tests/channel-specs'); },
    listProductTestSets: function (query) { return req('GET', '/api/product-tests/sets', undefined, query); },
    createProductTestSet: function (payload) { return req('POST', '/api/product-tests/sets', payload || {}); },
    aiCreateProductTestSet: function (payload) { return req('POST', '/api/product-tests/sets/ai-create', payload || {}); },
    updateProductTestSet: function (setId, payload) {
      return req('PUT', '/api/product-tests/sets/' + encodeURIComponent(setId), payload || {});
    },
    deleteProductTestSet: function (setId) {
      return req('DELETE', '/api/product-tests/sets/' + encodeURIComponent(setId));
    },
    addProductTestItems: function (setId, payload) {
      return req('POST', '/api/product-tests/sets/' + encodeURIComponent(setId) + '/items', payload || {});
    },
    updateProductTestItem: function (itemId, payload) {
      return req('PUT', '/api/product-tests/items/' + encodeURIComponent(itemId), payload || {});
    },
    bulkUpdateProductTestItems: function (payload) {
      return req('POST', '/api/product-tests/items/bulk-update', payload || {});
    },
    bulkDeleteProductTestItems: function (ids) {
      return req('POST', '/api/product-tests/items/bulk-delete', { ids: ids || [] });
    },
    listProductCreatives: function (pid, query) {
      return req('GET', '/api/product-tests/products/' + encodeURIComponent(pid) + '/creatives', undefined, query);
    },
    createProductCreative: function (pid, payload) {
      return req('POST', '/api/product-tests/products/' + encodeURIComponent(pid) + '/creatives', payload || {});
    },
    aiGenerateProductCreatives: function (pid, payload) {
      return req('POST', '/api/product-tests/products/' + encodeURIComponent(pid) + '/creatives/ai-generate', payload || {});
    },
    updateProductCreative: function (creativeId, payload) {
      return req('PUT', '/api/product-tests/creatives/' + encodeURIComponent(creativeId), payload || {});
    },
    deleteProductCreative: function (creativeId) {
      return req('DELETE', '/api/product-tests/creatives/' + encodeURIComponent(creativeId));
    },
    generateProductCreativeImage: function (creativeId, payload) {
      return req('POST', '/api/product-tests/creatives/' + encodeURIComponent(creativeId) + '/generate-image', payload || {});
    },
    // Offline Product Ad Automation (蜗牛pro · 广告自动化流转 · 从商品测试提取创意)
    getAdAutomationBootstrap: function (query) { return req('GET', '/api/ad-automation/bootstrap', undefined, query); },
    getAdTestSources: function (query) { return req('GET', '/api/ad-automation/test-sources', undefined, query); },
    extractAdCreativesFromTests: function (payload) { return req('POST', '/api/ad-automation/extract-from-tests', payload || {}); },
    syncAdProductCreatives: function (pid, payload) {
      return req('POST', '/api/ad-automation/products/' + encodeURIComponent(pid) + '/sync-creatives', payload || {});
    },
    getOpenAdAlerts: function (limit) { return req('GET', '/api/ad-automation/alerts/open', undefined, { limit: limit || 25 }); },
    resolveAdAlert: function (alertId, payload) {
      return req('POST', '/api/ad-automation/alerts/' + encodeURIComponent(alertId) + '/resolve', payload || {});
    },
    saveAdAutomationSettings: function (payload) { return req('PUT', '/api/ad-automation/settings', payload || {}); },
    enrollAdFlowProducts: function (payload) { return req('POST', '/api/ad-automation/extract-from-tests', payload || {}); },
    updateAdFlowProduct: function (pid, payload) {
      return req('PUT', '/api/ad-automation/products/' + encodeURIComponent(pid), payload || {});
    },
    updateAdProductPerfRules: function (pid, payload) {
      return req('PUT', '/api/ad-automation/products/' + encodeURIComponent(pid) + '/perf-rules', payload || {});
    },
    removeAdFlowProduct: function (pid) {
      return req('DELETE', '/api/ad-automation/products/' + encodeURIComponent(pid));
    },
    aiPolishAdFlowProduct: function (pid) {
      return req('POST', '/api/ad-automation/products/' + encodeURIComponent(pid) + '/ai-polish', {});
    },
    generateAdPackage: function (pid, payload) {
      return req('POST', '/api/ad-automation/products/' + encodeURIComponent(pid) + '/generate-package', payload || {});
    },
    getAdPackageDetail: function (pkgId) {
      return req('GET', '/api/ad-automation/packages/' + encodeURIComponent(pkgId));
    },
    runAdPackagePrecheck: function (pkgId, payload) {
      return req('POST', '/api/ad-automation/packages/' + encodeURIComponent(pkgId) + '/precheck', payload || {});
    },
    updateAdPackageCopy: function (pkgId, payload) {
      return req('PUT', '/api/ad-automation/packages/' + encodeURIComponent(pkgId) + '/copy', payload || {});
    },
    createAdSamplingBatch: function (payload) {
      return req('POST', '/api/ad-automation/sampling-batches', payload || {});
    },
    reviewAdSamplingBatch: function (batchId, payload) {
      return req('POST', '/api/ad-automation/sampling-batches/' + encodeURIComponent(batchId) + '/review', payload || {});
    },
    bossApproveAdPackage: function (pkgId, payload) {
      return req('POST', '/api/ad-automation/packages/' + encodeURIComponent(pkgId) + '/boss-approve', payload || {});
    },
    pauseVoidAdPackage: function (pkgId, payload) {
      return req('POST', '/api/ad-automation/packages/' + encodeURIComponent(pkgId) + '/pause-void', payload || {});
    },
    simulateGrokBot: function (payload) {
      return req('POST', '/api/ad-automation/grok-simulate', payload || {});
    },
    importGghtRecoFile: function (file, mode) {
      var url = buildUrl('/api/gght-reco/import-orders', {
        filename: file && file.name ? file.name : 'orders.xlsx',
        mode: mode || 'merge'
      });
      return fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/octet-stream',
          Accept: 'application/json',
          'X-Visitor-Id': getVisitorId()
        },
        body: file
      }).then(function (resp) {
        return resp.text().then(function (txt) {
          var data = null;
          try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = null; }
          if (!resp.ok) {
            var err = new Error((data && data.error) || ('HTTP ' + resp.status));
            err.status = resp.status;
            err.data = data;
            throw err;
          }
          return data;
        });
      });
    },
    // Nanobot (蜗牛bot) sidecar management
    getNanobotStatus: function () { return req('GET', '/api/nanobot/status'); },
    startNanobot: function () { return req('POST', '/api/nanobot/start', {}); },
    stopNanobot: function () { return req('POST', '/api/nanobot/stop', {}); },
    restartNanobot: function () { return req('POST', '/api/nanobot/restart', {}); },
    syncNanobotConfig: function () { return req('POST', '/api/nanobot/sync-config', {}); },
    saveNanobotSettings: function (payload) { return req('PUT', '/api/nanobot/settings', payload || {}); },
    getNanobotLogs: function (limit) { return req('GET', '/api/nanobot/logs', undefined, { limit: limit || 120 }); },
    resetDemoData: function () { return req('POST', '/api/admin/reset', {}); },
    // Public Shop persistence
    listShopProducts: function (query) { return req('GET', '/api/shop/products', undefined, query); },
    getShopProduct: function (pid) { return req('GET', '/api/shop/products/' + encodeURIComponent(pid)); },
    getShopState: function () { return req('GET', '/api/shop/state'); },
    saveShopState: function (state) { return req('PUT', '/api/shop/state', state); },
    listShopOrders: function () { return req('GET', '/api/shop/orders'); },
    createOrder: function (payload) { return req('POST', '/api/shop/orders', payload); },
    trackEvent: function (event, params) {
      return req('POST', '/api/shop/events', { event: event, params: params || {} }).catch(function () {});
    },
    applyBootstrapToGlobals: applyBootstrapToGlobals,
    normalizeShopProduct: normalizeShopProduct,
    renderAdminLogin: renderAdminLogin,
    renderShopBootSkeleton: renderShopBootSkeleton,
    renderAdminBootSkeleton: renderAdminBootSkeleton,
    bootApp: function (scriptSrc, role) {
      if (role === 'admin') {
        renderAdminBootSkeleton();
        api.onAuthRequired = function () {
          window.location.reload();
        };
        req('GET', '/api/auth/me').then(function (me) {
          api.available = true;
          if (!me || !me.authenticated) {
            renderAdminLogin(scriptSrc, '');
            return null;
          }
          return req('GET', '/api/bootstrap').then(function (data) {
            applyBootstrapToGlobals(data, 'admin');
            injectScript(scriptSrc);
          });
        }).catch(function (err) {
          api.available = false;
          api.bootError = err && err.message;
          injectScript(scriptSrc);
        });
        return;
      }
      renderShopBootSkeleton();
      req('GET', '/api/shop/bootstrap').then(function (data) {
        api.available = true;
        applyBootstrapToGlobals(data, role);
        injectScript(scriptSrc);
      }).catch(function (err) {
        api.available = false;
        api.bootError = err && err.message;
        injectScript(scriptSrc);
      });
    }
  };

  window.GG_API = api;
})();

