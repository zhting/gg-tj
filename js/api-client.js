/* ==========================================================
   逛逛运动 · 生产后端 REST API 客户端
   - 本地生产部署下直连 /api/* (Node.js + SQLite + 蜗牛购 API)
   - 若直接作为静态页打开（如 GitHub Pages），自动降级使用本地 mock 数据
   ========================================================== */
(function () {
  'use strict';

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
      headers: { Accept: 'application/json' },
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
      B.outfitLooks = Object.assign({}, B.outfitLooks, cfg.outfitLooks);
    }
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
    if (role === 'shop' && window.GG_DATA && Array.isArray(data.products)) {
      var byId = {};
      (window.GG_DATA.products || []).forEach(function (p) { byId[p.id] = p; });
      var merged = [];
      var seen = {};
      data.products.forEach(function (p) {
        if (seen[p.id]) return;
        seen[p.id] = true;
        var base = byId[p.id];
        if (base && p.source !== 'woniugou') {
          merged.push(base);
        } else {
          var skus = (p.productSkus || []).map(function (s) {
            return Object.assign({}, s, {
              productAttributeValueId1: s.productAttributeValueId1 || s.attrValId1 || null,
              productAttributeValueId2: s.productAttributeValueId2 || s.attrValId2 || null,
              price: Number(s.price) || Number(p.maxPrice) || Number(p.minPrice) || 0,
              depletionPrice: Number(s.depletionPrice) || Number(s.appPrice) || Number(p.minPrice) || 0
            });
          });
          merged.push(Object.assign({}, p, {
            productAttributes: Array.isArray(p.productAttributes) ? p.productAttributes : [],
            productSkus: skus
          }));
        }
      });
      window.GG_DATA.products = merged;
    }
  }

  function injectScript(src) {
    var s = document.createElement('script');
    s.src = src;
    document.body.appendChild(s);
  }

  var api = {
    available: false,
    bootError: null,
    bootstrap: function () { return req('GET', '/api/bootstrap'); },
    shopBootstrap: function () { return req('GET', '/api/shop/bootstrap'); },
    getSettings: function () { return req('GET', '/api/settings'); },
    saveSettings: function (payload) { return req('PUT', '/api/settings', payload); },
    getAiConfig: function () { return req('GET', '/api/ai-config'); },
    saveAiConfig: function (payload) { return req('PUT', '/api/ai-config', payload); },
    testAiConfig: function (payload) { return req('POST', '/api/ai-config/test', payload || {}); },
    runAiScene: function (scene, prompt, context) {
      return req('POST', '/api/ai/run', { scene: scene, prompt: prompt, context: context });
    },
    getDictionaries: function () { return req('GET', '/api/woniugou/dictionaries'); },
    syncDictionaries: function () { return req('POST', '/api/woniugou/dictionaries/sync', {}); },
    listWoniugouProducts: function (query) { return req('GET', '/api/woniugou/products', undefined, query); },
    getWoniugouProduct: function (id) { return req('GET', '/api/woniugou/products/' + encodeURIComponent(id)); },
    pullWoniugouProducts: function (ids, addToExt) {
      return req('POST', '/api/woniugou/products/pull', { ids: ids, addToExt: Boolean(addToExt) });
    },
    getUpDownLogs: function (query) { return req('GET', '/api/woniugou/updown-logs', undefined, query); },
    setExtLib: function (pid, inExtLib) {
      return req('PATCH', '/api/products/' + encodeURIComponent(pid) + '/ext', { inExtLib: Boolean(inExtLib) });
    },
    deleteProduct: function (pid) { return req('DELETE', '/api/products/' + encodeURIComponent(pid)); },
    savePairedSet: function (rec, isUpdate) {
      return isUpdate
        ? req('PUT', '/api/paired-sets/' + encodeURIComponent(rec.id), rec)
        : req('POST', '/api/paired-sets', rec);
    },
    deletePairedSet: function (id) { return req('DELETE', '/api/paired-sets/' + encodeURIComponent(id)); },
    bulkApprovePairedSets: function (ids) { return req('POST', '/api/paired-sets/bulk-approve', { ids: ids }); },
    saveModel: function (m, isUpdate) {
      return isUpdate
        ? req('PUT', '/api/models/' + encodeURIComponent(m.id), m)
        : req('POST', '/api/models', m);
    },
    deleteModel: function (id) { return req('DELETE', '/api/models/' + encodeURIComponent(id)); },
    saveBundleCfg: function (cfg) { return req('PUT', '/api/bundle-config', cfg); },
    getSyncLogs: function () { return req('GET', '/api/sync-logs'); },
    resetDemoData: function () { return req('POST', '/api/admin/reset', {}); },
    applyBootstrapToGlobals: applyBootstrapToGlobals,
    bootApp: function (scriptSrc, role) {
      var endpoint = role === 'shop' ? '/api/shop/bootstrap' : '/api/bootstrap';
      req('GET', endpoint).then(function (data) {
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
