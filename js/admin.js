/* ==========================================================
   AI 智能穿搭与模特上身图工坊 · 逛逛运动搭配管理后台
   参考工坊式单页交互：
   - 顶栏：模特库 / AI 视觉建档 / 手工新建 / 引擎切换 / 打开前台
   - 模式栏：围绕单个商品 / 按属性范围搭配 / 手工多选商品搭配 / 全库自动策略 + 我的收藏
   - 策略卡 + 偏好风格 + 生成套数 + 同时生成搭配图（模特上身图 / 无模特摆拍+起套装名）
   - 本地规则快配 (免Token) & AI 全库自动搭配 -> 一键发布至前台购物车原型
   ========================================================== */
(function () {
  'use strict';

  var D = window.GG_DATA || { products: [] };
  var B = window.GG_BUNDLE;
  var B_DEF = window.GG_BUNDLE_DEFAULT || JSON.parse(JSON.stringify(B));
  var root = document.getElementById('admin-root');

  var PM = {};
  D.products.forEach(function (p) { PM[p.id] = p; });

  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function money(n) { return Math.round(Number(n) || 0).toLocaleString('en-US'); }
  function listPrice(p) { return Math.max(p.originalPrice || 0, p.maxPrice || 0); }
  function catOf(pid) { return (B.categories && B.categories[pid]) || '其他'; }
  function brandOf(pid) { return (B.brands && B.brands[pid]) || '逛逛自營'; }
  function prodImg(p) {
    if (!p) return '';
    if (p.productSkus && p.productSkus.length && p.productSkus[0].productImageUrl) {
      return p.productSkus[0].productImageUrl;
    }
    return p.productImageUrl || (p.carouselImages && p.carouselImages[0]) || '';
  }
  function stockTotal(p) {
    if (!p || !p.productSkus) return 0;
    return p.productSkus.reduce(function (s, k) { return s + (k.inventory || 0); }, 0);
  }

  var COST_MAP = {
    250358: 310, 250151: 420, 250105: 590, 247941: 460,
    249800: 270, 249802: 330, 249858: 450,
    245360: 220, 248153: 390, 247476: 260,
    248755: 55, 247442: 75, 247323: 180, 246027: 290,
    249878: 210, 249453: 240
  };
  function costOf(pid) {
    if (COST_MAP[pid] != null) return COST_MAP[pid];
    var p = PM[pid];
    return p ? Math.round(listPrice(p) * 0.45) : 300;
  }

  var VISUAL_PROFILE = {
    250358: { indexed: true, gender: '女款', color: '黑白灰', tags: ['极简百搭', '运动通勤', '轻运动'] },
    250151: { indexed: true, gender: '通用', color: '黑白灰', tags: ['运动通勤', '秋冬叠穿', '极简百搭'] },
    250105: { indexed: true, gender: '男款', color: '黑白灰', tags: ['户外机能', '秋冬叠穿', '街头潮流'] },
    247941: { indexed: true, gender: '通用', color: '黑白灰', tags: ['运动通勤', '轻运动'] },
    249800: { indexed: true, gender: '通用', color: '黑白灰', tags: ['极简百搭', '运动通勤', '街头潮流'] },
    249802: { indexed: true, gender: '男款', color: '黑白灰', tags: ['街头潮流', '轻运动', '户外机能'] },
    249858: { indexed: true, gender: '男款', color: '大地色', tags: ['户外机能', '秋冬叠穿'] }
  };

  var WEARABLE_IDS = [250358, 250151, 250105, 247941, 249800, 249802, 249858].filter(function (id) { return PM[id]; });
  var APPAREL_IDS = [250151, 250358, 250105].filter(function (id) { return PM[id]; });

  var STRATEGIES = [
    { id: 'balanced', ico: '✨', name: '智能均衡搭配', tag: '', desc: '兼顾风格美感与日常实穿，推荐首选' },
    { id: 'layered', ico: '🧥', name: '三件套层次感', tag: '外套+内搭+鞋履', desc: '优先叠穿三件套，视觉层次更丰富' },
    { id: 'instock', ico: '⚡', name: '仅含现货可秒发', tag: '库存 > 0', desc: '全部选用当前有货的商品组合（自动跳过售完款）' },
    { id: 'highstock', ico: '📦', name: '高库存联动搭配', tag: '顺带促动销', desc: '优先将高库存/高毛利款自然融入高颜值穿搭' }
  ];

  var QUICK_STYLES = ['运动通勤', '街头潮流', '户外机能', '极简百搭', '秋冬叠穿', '轻运动'];

  var ENGINES = [
    { id: 'grsai', label: '引擎: GRSAI 默认中转 (grsai.com)', model: 'gpt-5.2-sol' },
    { id: 'gemini', label: '引擎: Gemini 视觉直连 (Google)', model: 'gemini-2.5-pro' },
    { id: 'local', label: '引擎: 本地搭配规则引擎', model: 'rule-v2-fast' }
  ];

  // 完整 6 套真实搭配母库（对应前台 6 张 3:4 全身试穿图）
  var BASE_OUTFITS = [
    {
      id: '249800_250105_250151',
      mainPid: 250151, outerPid: 250105, shoePid: 249800,
      modelName: '都市极简叠穿三件组',
      flatName: '黑白灰通勤叠穿爆款套',
      tags: ['运动通勤', '极简百搭', '秋冬叠穿'],
      reason: '黑色翻领夹克叠穿灰色多口袋马甲，配白红厚底小白鞋提亮下身比例，实穿度与复购转化最高。',
      scores: { balanced: 97, layered: 96, instock: 95, highstock: 92 }
    },
    {
      id: '249800_250151_250358',
      mainPid: 250358, outerPid: 250151, shoePid: 249800,
      modelName: '女装轻运动通勤三件组',
      flatName: '显瘦灰T叠穿夹克小白鞋套',
      tags: ['运动通勤', '轻运动', '极简百搭'],
      reason: '交叉领印花灰 T 恤打底，外搭黑夹克与白红厚底小白鞋，兼顾通勤利落感与日常舒适度。',
      scores: { balanced: 96, layered: 94, instock: 96, highstock: 90 }
    },
    {
      id: '249802_250105_250151',
      mainPid: 250151, outerPid: 250105, shoePid: 249802,
      modelName: '街头飞织机能运动三件组',
      flatName: '黑灰层次感飞织潮鞋套',
      tags: ['街头潮流', '轻运动', '秋冬叠穿'],
      reason: '镂空厚底黑白撞色飞织男鞋与暗色叠穿外套呼应，年轻街头辨识度强，适合新品联动动销。',
      scores: { balanced: 93, layered: 95, instock: 92, highstock: 95 }
    },
    {
      id: '249802_250151_250358',
      mainPid: 250358, outerPid: 250151, shoePid: 249802,
      modelName: '潮酷黑白撞色运动三件组',
      flatName: '都市机能灰T飞织潮搭套',
      tags: ['街头潮流', '运动通勤', '轻运动'],
      reason: '女装灰 T 恤配翻领夹克与镂空厚底飞织鞋，拉长腿部线条，强化运动潮牌氛围。',
      scores: { balanced: 91, layered: 90, instock: 91, highstock: 93 }
    },
    {
      id: '249858_250105_250151',
      mainPid: 250151, outerPid: 250105, shoePid: 249858,
      modelName: '秋冬大地户外工装三件组',
      flatName: '机能多口袋马甲卡其鞋套',
      tags: ['户外机能', '秋冬叠穿'],
      reason: '卡其麂皮高帮侧拉链运动鞋呼应夹克卡其内领，突出秋冬防风保暖与高客单毛利优势。',
      scores: { balanced: 89, layered: 93, instock: 90, highstock: 97 }
    },
    {
      id: '249858_250151_250358',
      mainPid: 250358, outerPid: 250151, shoePid: 249858,
      modelName: '复古大地轻户外三件组',
      flatName: '女装秋冬防风卡其鞋搭套',
      tags: ['户外机能', '极简百搭', '秋冬叠穿'],
      reason: '黑灰基础色上装叠加卡其色高帮鞋点睛，平衡休闲感与高毛利鞋款连带销售。',
      scores: { balanced: 88, layered: 89, instock: 88, highstock: 94 }
    }
  ];

  function loadStore(k, def) {
    try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch (e) { return def; }
  }
  function saveStore(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {}
  }

  var ST = {
    mode: 'auto', // 'single' | 'attr' | 'manual' | 'auto' | 'favorites'
    strategy: 'balanced',
    engine: 'grsai',
    styleText: '',
    genCount: 6,
    genImg: true,
    imgMode: 'model', // 'model' | 'flatlay'
    generating: false,
    lastGenMode: 'AI 全库自动搭配',
    anchorPid: 250151,
    attr: { cat: 'all', brand: 'all', color: 'all', rate: B.bundle.rate || 0.8 },
    manual: {
      selected: [250151, 250105, 249800],
      name: B.bundle.name || '運動穿搭三件組',
      rate: B.bundle.rate || 0.8,
      search: ''
    },
    justSoldOut: (B.justSoldOut || []).slice(),
    outfitLooks: clone(B.outfitLooks || {}),
    favorites: loadStore('gg_admin_favs_v3', ['249800_250105_250151']),
    customOutfits: loadStore('gg_admin_custom_v3', []),
    liveOutfitId: loadStore('gg_admin_live_id_v3', '249800_250105_250151'),
    generatedList: []
  };

  function resolveLook(pids) {
    var key = pids.slice().sort(function (a, b) { return a - b; }).join('_');
    if (ST.outfitLooks[key]) return ST.outfitLooks[key];
    var isWomen = pids.indexOf(250358) > -1;
    var shoe = pids.filter(function (id) { return catOf(id) === '運動鞋'; })[0] || 249800;
    var fb = isWomen ? (shoe + '_250151_250358') : (shoe + '_250105_250151');
    return ST.outfitLooks[fb] || ST.outfitLooks['249800_250105_250151'] || '';
  }

  function calcOutfit(o, rate) {
    var pids = o.pids || [o.mainPid, o.outerPid, o.shoePid].filter(Boolean);
    var r = typeof rate === 'number' ? rate : (ST.attr.rate || 0.8);
    var listTotal = pids.reduce(function (s, id, idx) {
      var p = PM[id]; if (!p) return s;
      return s + (idx === 0 ? (p.minPrice || listPrice(p)) : listPrice(p));
    }, 0);
    var costTotal = pids.reduce(function (s, id) { return s + costOf(id); }, 0);
    var bundlePrice = Math.round(listTotal * r / 10) * 10;
    var saving = Math.max(0, listTotal - bundlePrice);
    var marginPct = bundlePrice > 0 ? ((bundlePrice - costTotal) / bundlePrice) * 100 : 0;
    return {
      pids: pids,
      listTotal: listTotal,
      costTotal: costTotal,
      bundlePrice: bundlePrice,
      saving: saving,
      marginPct: marginPct,
      lookUrl: o.customLook || resolveLook(pids),
      title: ST.imgMode === 'flatlay' ? (o.flatName || o.modelName) : (o.modelName || o.flatName)
    };
  }

  function buildGeneratedList() {
    var all = BASE_OUTFITS.concat(ST.customOutfits);
    var kw = ST.styleText.trim();
    var filtered = all.filter(function (o) {
      var pids = o.pids || [o.mainPid, o.outerPid, o.shoePid];
      if (ST.mode === 'single' && pids.indexOf(ST.anchorPid) < 0) return false;
      if (ST.mode === 'attr') {
        if (ST.attr.brand !== 'all' && !pids.some(function (id) { return brandOf(id) === ST.attr.brand; })) return false;
        if (ST.attr.color !== 'all' && !pids.some(function (id) { return VISUAL_PROFILE[id] && VISUAL_PROFILE[id].color === ST.attr.color; })) return false;
      }
      return true;
    });
    if (!filtered.length) filtered = all.slice();

    var scored = filtered.map(function (o) {
      var sc = (o.scores && o.scores[ST.strategy]) || 90;
      if (kw) {
        var hit = (o.tags || []).some(function (t) { return kw.indexOf(t) > -1 || t.indexOf(kw) > -1; }) ||
          (o.reason || '').indexOf(kw) > -1 || (o.modelName || '').indexOf(kw) > -1;
        if (hit) sc = Math.min(99, sc + 5);
      }
      return Object.assign({}, o, { _score: sc });
    });
    scored.sort(function (a, b) { return b._score - a._score; });
    var count = Math.max(1, Math.min(9, parseInt(ST.genCount, 10) || 6));
    ST.generatedList = scored.slice(0, count);
  }

  function publishOutfitToFrontend(outfit, customName, customRate) {
    var pids = outfit.pids || [outfit.mainPid, outfit.outerPid, outfit.shoePid].filter(Boolean);
    var outers = pids.filter(function (id) { return catOf(id) === '服裝'; });
    var shoes = pids.filter(function (id) { return catOf(id) === '運動鞋'; });
    var outerPool = outers.concat([250151, 247941, 250105]).filter(function (v, i, a) { return a.indexOf(v) === i && PM[v]; });
    var shoePool = shoes.concat([249800, 249802, 249858]).filter(function (v, i, a) { return a.indexOf(v) === i && PM[v]; });
    var rate = typeof customRate === 'number' ? customRate : (ST.attr.rate || 0.8);
    var name = customName || outfit.modelName || '運動穿搭三件組';

    var payload = {
      justSoldOut: ST.justSoldOut.slice(),
      maxPerOrder: B.maxPerOrder || 2,
      bundle: {
        enabled: true,
        name: name,
        rate: rate,
        slots: [
          { name: '外套', pool: outerPool },
          { name: '運動鞋', pool: shoePool }
        ]
      },
      outfitLooks: clone(ST.outfitLooks)
    };
    saveStore('gg_admin_bundle_cfg', payload);
    ST.liveOutfitId = outfit.id;
    saveStore('gg_admin_live_id_v3', outfit.id);
    render();
    toast('已发布「' + name + '」至前台购物车原型！打开/刷新前台即可查看');
  }

  function resetFrontendDefault() {
    try { localStorage.removeItem('gg_admin_bundle_cfg'); } catch (e) {}
    ST.justSoldOut = (B_DEF.justSoldOut || []).slice();
    ST.outfitLooks = clone(B_DEF.outfitLooks || {});
    ST.liveOutfitId = '249800_250105_250151';
    saveStore('gg_admin_live_id_v3', ST.liveOutfitId);
    buildGeneratedList();
    render();
    toast('已恢复前台默认搭配配置');
  }

  /* ---------- 页面各模块渲染 ---------- */
  function renderHeader() {
    var eng = ENGINES.filter(function (x) { return x.id === ST.engine; })[0] || ENGINES[0];
    var indexedCnt = Object.keys(VISUAL_PROFILE).length;
    return '<header class="ws-header"><div class="ws-header-in">' +
      '<div class="ws-title-blk">' +
        '<div class="ws-logo">✨</div>' +
        '<div>' +
          '<div class="ws-title-row">' +
            '<h1>AI 智能穿搭与模特上身图工坊</h1>' +
            '<span class="pill pill-warm">逛逛运动 · ' + WEARABLE_IDS.length + ' 款可搭</span>' +
            '<span class="pill pill-blue" style="cursor:pointer" data-act="open-index">视觉建档 ' + indexedCnt + '/' + D.products.length + '</span>' +
          '</div>' +
          '<div class="ws-sub">按策略从当前店铺商品档案库自动精选 2–3 件高颜值穿搭，自动生成套装标题与上身/摆拍图，一键发布至前台购物车</div>' +
        '</div>' +
      '</div>' +
      '<div class="ws-tools">' +
        '<button class="tool-btn" data-act="open-models">👤 模特库 (2)</button>' +
        '<button class="tool-btn" data-act="open-index">👁 AI 视觉建档</button>' +
        '<button class="tool-btn" data-act="mode" data-v="manual">＋ 手工新建</button>' +
        '<select class="engine-sel" data-bind="engine">' +
          ENGINES.map(function (e) { return '<option value="' + e.id + '"' + (e.id === eng.id ? ' selected' : '') + '>' + esc(e.label) + '</option>'; }).join('') +
        '</select>' +
        '<a class="tool-btn primary" href="../shop/index.html#/cart?demo=basic" target="_blank">📱 打开前台验证 ↗</a>' +
      '</div>' +
    '</div></header>';
  }

  function renderModeBar() {
    var totalOutfits = BASE_OUTFITS.length + ST.customOutfits.length;
    var tabs = [
      { id: 'single', ico: '🎯', label: '围绕单个商品', cnt: APPAREL_IDS.length },
      { id: 'attr', ico: '🏷️', label: '按属性范围搭配', cnt: WEARABLE_IDS.length },
      { id: 'manual', ico: '☑️', label: '手工多选商品搭配', cnt: ST.manual.selected.length },
      { id: 'auto', ico: '🛍️', label: '全库自动策略', cnt: totalOutfits }
    ];
    return '<div class="mode-bar">' +
      '<div class="mode-tabs">' +
        tabs.map(function (t) {
          return '<button type="button" class="mode-tab' + (ST.mode === t.id ? ' on' : '') + '" data-act="mode" data-v="' + t.id + '">' +
            '<span>' + t.ico + '</span><span>' + t.label + '</span><span class="cnt">' + t.cnt + '</span></button>';
        }).join('') +
      '</div>' +
      '<div style="display:flex;align-items:center;gap:8px">' +
        '<button type="button" class="tool-btn" data-act="reset-default">↻ 恢复默认</button>' +
        '<button type="button" class="fav-btn' + (ST.mode === 'favorites' ? ' on' : '') + '" data-act="mode" data-v="favorites">⭐ 我的收藏 <span class="fc">' + ST.favorites.length + '</span></button>' +
      '</div>' +
    '</div>';
  }

  function renderStrategies() {
    return '<div class="strat-grid">' +
      STRATEGIES.map(function (s) {
        var on = ST.strategy === s.id;
        return '<button type="button" class="strat-card' + (on ? ' on' : '') + '" data-act="strategy" data-v="' + s.id + '">' +
          '<div class="strat-top"><span class="strat-name"><span>' + s.ico + '</span>' + s.name + '</span>' +
            (on ? '<span class="strat-chk">✓</span>' : (s.tag ? '<span class="strat-tag">' + s.tag + '</span>' : '')) +
          '</div>' +
          '<div class="strat-desc">' + s.desc + '</div>' +
        '</button>';
      }).join('') +
    '</div>';
  }

  function renderGenConfigPanel(primaryLabel) {
    var eng = ENGINES.filter(function (x) { return x.id === ST.engine; })[0] || ENGINES[0];
    var imgSummary = !ST.genImg
      ? '仅生成文字与商品组合方案（不合成配图）'
      : ST.imgMode === 'model'
      ? '自动匹配模特全身试穿效果图并生成套装名称'
      : '自动合成无模特平铺摆拍图并重起套装名称';
    var imgHint = ST.imgMode === 'model'
      ? '优先匹配模特库全身试穿图，前台换款同步切换上身效果'
      : '不带人物模特，自动合成整套平铺摆拍图并重起套装名称';

    return '<div class="panel">' +
      '<div class="cfg-grid">' +
        '<div>' +
          '<div class="cfg-lbl"><span>偏好风格 / 人群（选填）</span></div>' +
          '<input class="inp" placeholder="输入风格或点下方标签（如运动通勤 / 街头潮流 / 户外机能）" value="' + esc(ST.styleText) + '" data-bind="styleText">' +
          '<div class="style-chips">' +
            QUICK_STYLES.map(function (st) {
              var on = ST.styleText.indexOf(st) > -1;
              return '<button type="button" class="style-chip' + (on ? ' on' : '') + '" data-act="style-chip" data-v="' + esc(st) + '">' + esc(st) + '</button>';
            }).join('') +
          '</div>' +
        '</div>' +

        '<div>' +
          '<div class="cfg-lbl"><span>生成套数</span></div>' +
          '<div class="cnt-row">' +
            [3, 6, 9].map(function (n) {
              return '<button type="button" class="cnt-btn' + (ST.genCount === n ? ' on' : '') + '" data-act="gen-cnt" data-v="' + n + '">' + n + '</button>';
            }).join('') +
            '<input class="inp cnt-inp" type="number" min="1" max="9" value="' + ST.genCount + '" data-bind="genCount">' +
          '</div>' +
        '</div>' +

        '<div class="img-box' + (ST.genImg ? '' : ' off') + '">' +
          '<div class="img-box-hd"><span>📷 同时生成搭配图</span>' +
            '<label class="switch"><input type="checkbox"' + (ST.genImg ? ' checked' : '') + ' data-bind="genImg"><span class="track"></span></label>' +
          '</div>' +
          '<div class="img-mode-row">' +
            '<button type="button" class="img-mode-btn' + (ST.imgMode === 'model' ? ' on' : '') + '" data-act="img-mode" data-v="model">👗 模特上身图</button>' +
            '<button type="button" class="img-mode-btn' + (ST.imgMode === 'flatlay' ? ' on' : '') + '" data-act="img-mode" data-v="flatlay">📸 无模特摆拍+起套装名</button>' +
          '</div>' +
          '<div class="img-box-hint">' + imgHint + '</div>' +
        '</div>' +
      '</div>' +

      '<div class="cfg-foot">' +
        '<div class="cfg-summary">' +
          '<span class="model-badge">🤖 ' + esc(eng.model) + '</span>' +
          '<span>将生成 <b>' + ST.genCount + '</b> 套搭配，' + imgSummary + '</span>' +
        '</div>' +
        '<div class="cfg-actions">' +
          '<button type="button" class="btn btn-outline" data-act="run-fast">⚡ 本地规则快配 (免Token)</button>' +
          '<button type="button" class="btn btn-ai" data-act="run-ai">✨ ' + esc(primaryLabel) + '</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function renderSingleAnchorPanel() {
    return '<div class="panel">' +
      '<div class="cfg-lbl"><span>选择核心主商品（围绕该服装自动搭配外套与运动鞋）</span><span class="pill pill-purple">仅服装类可作为主商品</span></div>' +
      '<div class="anchor-grid">' +
        APPAREL_IDS.map(function (id) {
          var p = PM[id], on = ST.anchorPid === id;
          return '<button type="button" class="anchor-card' + (on ? ' on' : '') + '" data-act="anchor" data-pid="' + id + '">' +
            '<img src="' + esc(prodImg(p)) + '">' +
            '<div style="min-width:0"><div class="an-t">' + esc(p.title) + '</div>' +
            '<div class="an-s">#' + id + ' · ' + esc(brandOf(id)) + ' · NT$' + money(p.minPrice || listPrice(p)) + '</div></div>' +
          '</button>';
        }).join('') +
      '</div>' +
    '</div>';
  }

  function renderAttrFilterPanel() {
    return '<div class="panel">' +
      '<div class="cfg-lbl"><span>限定商品属性范围</span><span class="pill pill-blue">实时筛选商品档案库</span></div>' +
      '<div class="attr-grid">' +
        '<div><div class="cfg-lbl" style="font-weight:600">品牌偏好</div><select class="sel" data-attr="brand">' +
          ['all', 'GG Active', 'Urban Move', 'TrailPro'].map(function (b) {
            return '<option value="' + b + '"' + (ST.attr.brand === b ? ' selected' : '') + '>' + (b === 'all' ? '全部品牌' : b) + '</option>';
          }).join('') +
        '</select></div>' +
        '<div><div class="cfg-lbl" style="font-weight:600">色系范围</div><select class="sel" data-attr="color">' +
          ['all', '黑白灰', '大地色'].map(function (c) {
            return '<option value="' + c + '"' + (ST.attr.color === c ? ' selected' : '') + '>' + (c === 'all' ? '全部色系' : c) + '</option>';
          }).join('') +
        '</select></div>' +
        '<div><div class="cfg-lbl" style="font-weight:600">套装折扣率</div><select class="sel" data-attr="rate">' +
          [[0.75, '7.5 折（大促清仓）'], [0.8, '8.0 折（默认推荐）'], [0.85, '8.5 折（稳健毛利）'], [0.9, '9.0 折（轻优惠）']].map(function (r) {
            return '<option value="' + r[0] + '"' + (Math.abs(ST.attr.rate - r[0]) < 0.005 ? ' selected' : '') + '>' + r[1] + '</option>';
          }).join('') +
        '</select></div>' +
        '<div><div class="cfg-lbl" style="font-weight:600">售完款模拟 (#247941)</div>' +
          '<div style="height:38px;display:flex;align-items:center">' +
            '<label class="switch danger"><input type="checkbox"' + (ST.justSoldOut.indexOf(247941) > -1 ? ' checked' : '') + ' data-sold-toggle="247941"><span class="track"></span><span style="font-size:12px;color:var(--ink-2)">' + (ST.justSoldOut.indexOf(247941) > -1 ? '已售完（自动跳过）' : '正常在售') + '</span></label>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function renderManualPanel() {
    var kw = ST.manual.search.trim().toLowerCase();
    var list = D.products.filter(function (p) {
      if (!kw) return true;
      return String(p.id).indexOf(kw) > -1 || p.title.toLowerCase().indexOf(kw) > -1 || catOf(p.id).indexOf(kw) > -1;
    });
    var sel = ST.manual.selected;
    var previewCalc = sel.length >= 2 ? calcOutfit({ pids: sel, modelName: ST.manual.name }, ST.manual.rate) : null;

    return '<div class="panel">' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px">' +
        '<div>' +
          '<div style="font-size:14px;font-weight:800;color:var(--ink)">手工勾选 2–3 件商品组建套装 <span class="pill pill-purple">已选 ' + sel.length + ' 件</span></div>' +
          '<div style="font-size:12px;color:var(--ink-3);margin-top:2px">点击商品卡片勾选/取消，支持自定义套装名与折扣率，一键生成并发布至前台</div>' +
        '</div>' +
        '<input class="inp" style="width:240px;height:34px" placeholder="搜索 SPU ID / 商品名 / 类目..." value="' + esc(ST.manual.search) + '" data-bind="manualSearch">' +
      '</div>' +

      '<div class="manual-grid">' +
        list.map(function (p) {
          var on = sel.indexOf(p.id) > -1;
          var sold = ST.justSoldOut.indexOf(p.id) > -1;
          return '<div class="manual-prod' + (on ? ' on' : '') + (sold ? ' sold' : '') + '" data-act="manual-pick" data-pid="' + p.id + '">' +
            '<img src="' + esc(prodImg(p)) + '">' +
            '<div class="mp-info">' +
              '<div class="mp-t">' + esc(p.title) + '</div>' +
              '<div class="mp-s">#' + p.id + ' · ' + esc(catOf(p.id)) + ' · NT$' + money(listPrice(p)) + (sold ? ' · 刚售完' : '') + '</div>' +
            '</div>' +
            '<span class="mp-chk">' + (on ? '✓' : '') + '</span>' +
          '</div>';
        }).join('') +
      '</div>' +

      '<div class="cfg-foot" style="margin-top:16px">' +
        '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;flex:1">' +
          '<input class="inp" style="width:210px;height:36px" value="' + esc(ST.manual.name) + '" placeholder="输入前台套装名称" data-bind="manualName">' +
          '<select class="sel" style="width:136px;height:36px" data-bind="manualRate">' +
            [[0.75, '7.5 折'], [0.8, '8.0 折'], [0.85, '8.5 折'], [0.9, '9.0 折']].map(function (r) {
              return '<option value="' + r[0] + '"' + (Math.abs(ST.manual.rate - r[0]) < 0.005 ? ' selected' : '') + '>套装 ' + r[1] + '</option>';
            }).join('') +
          '</select>' +
          (previewCalc ? '<span class="pill pill-pink">套裝價 NT$' + money(previewCalc.bundlePrice) + '（省 NT$' + money(previewCalc.saving) + ' · 毛利 ' + previewCalc.marginPct.toFixed(1) + '%）</span>' : '<span class="pill pill-warn">请至少勾选 2 件商品</span>') +
        '</div>' +
        '<div class="cfg-actions">' +
          '<button type="button" class="btn btn-outline" data-act="manual-save">＋ 保存到搭配列表</button>' +
          '<button type="button" class="btn btn-pink" data-act="manual-publish">🚀 直接发布至前台原型</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function renderOutfitCard(o) {
    var c = calcOutfit(o, ST.attr.rate);
    var isFav = ST.favorites.indexOf(o.id) > -1;
    var isLive = ST.liveOutfitId === o.id;
    var roles = ['主商品', '搭配外套', '搭配运动鞋'];

    var mediaHtml = '';
    if (!ST.genImg) {
      mediaHtml = '';
    } else if (ST.imgMode === 'flatlay') {
      mediaHtml = '<div class="oc-media" data-act="zoom-outfit" data-id="' + esc(o.id) + '">' +
        '<div class="flatlay">' +
          '<div class="fl-main"><img src="' + esc(prodImg(PM[c.pids[0]])) + '" alt=""></div>' +
          '<div class="fl-sub"><img src="' + esc(prodImg(PM[c.pids[1] || c.pids[0]])) + '" alt=""></div>' +
          '<div class="fl-sub"><img src="' + esc(prodImg(PM[c.pids[2] || c.pids[0]])) + '" alt=""></div>' +
        '</div>' +
        '<span class="oc-badge-l">📸 无模特摆拍图</span>' +
        (o._score ? '<span class="oc-badge-r">匹配 ' + o._score + '%</span>' : '') +
        (isLive ? '<span class="oc-badge-live">✓ 前台生效中</span>' : '') +
      '</div>';
    } else {
      mediaHtml = '<div class="oc-media" data-act="zoom-outfit" data-id="' + esc(o.id) + '">' +
        '<img src="' + esc(c.lookUrl) + '" alt="' + esc(c.title) + '">' +
        '<span class="oc-badge-l">👗 模特上身图</span>' +
        (o._score ? '<span class="oc-badge-r">匹配 ' + o._score + '%</span>' : '') +
        (isLive ? '<span class="oc-badge-live">✓ 前台生效中</span>' : '') +
      '</div>';
    }

    return '<div class="outfit-card' + (isLive ? ' live' : '') + '">' +
      mediaHtml +
      '<div class="oc-bd">' +
        '<div class="oc-title">' + esc(c.title) + '</div>' +
        '<div class="oc-tags">' +
          (o.tags || ['自定义搭配']).map(function (t) { return '<span class="pill pill-purple">' + esc(t) + '</span>'; }).join('') +
          '<span class="pill ' + (c.marginPct >= 35 ? 'pill-ok' : 'pill-warn') + '">毛利 ' + c.marginPct.toFixed(1) + '%</span>' +
        '</div>' +
        '<div class="oc-reason">' + esc(o.reason || '运营手工精选高颜值商品组合，支持前台一键加购与换款。') + '</div>' +
        '<div class="oc-items">' +
          c.pids.map(function (pid, idx) {
            var p = PM[pid]; if (!p) return '';
            return '<div class="oc-item"><img src="' + esc(prodImg(p)) + '">' +
              '<div class="oi-info"><div class="oi-t">' + esc(p.title) + '</div>' +
              '<div class="oi-s">' + (roles[idx] || '搭配单品') + ' · #' + pid + ' · NT$' + money(idx === 0 ? (p.minPrice || listPrice(p)) : listPrice(p)) + '</div></div></div>';
          }).join('') +
        '</div>' +
        '<div class="oc-price"><div><span style="font-size:11px;color:var(--ink-3)">套装价 </span><b>NT$' + money(c.bundlePrice) + '</b><s>NT$' + money(c.listTotal) + '</s></div>' +
          '<span class="pill pill-pink">省 NT$' + money(c.saving) + '</span></div>' +
        '<div class="oc-ft">' +
          '<button type="button" class="star-btn' + (isFav ? ' on' : '') + '" data-act="toggle-fav" data-id="' + esc(o.id) + '">' + (isFav ? '★ 已收藏' : '☆ 收藏') + '</button>' +
          '<button type="button" class="btn btn-outline btn-sm" style="flex:1" data-act="edit-outfit" data-id="' + esc(o.id) + '">微调</button>' +
          '<button type="button" class="btn ' + (isLive ? 'btn-pink' : 'btn-ai') + ' btn-sm" style="flex:1.3" data-act="publish-outfit" data-id="' + esc(o.id) + '">' + (isLive ? '✓ 已发布前台' : '发布至前台') + '</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function renderResultsSection() {
    var list;
    var heading;
    if (ST.mode === 'favorites') {
      var all = BASE_OUTFITS.concat(ST.customOutfits);
      list = all.filter(function (o) { return ST.favorites.indexOf(o.id) > -1; });
      heading = '⭐ 我的收藏搭配（' + list.length + ' 套）';
    } else {
      list = ST.generatedList;
      heading = '✨ 搭配方案结果（' + list.length + ' 套）';
    }

    if (ST.generating) {
      return '<div class="ai-loading">✨ 正在执行「' + esc(ST.lastGenMode) + '」，从商品档案库智能匹配高颜值穿搭与上身效果图...</div>';
    }

    return '<div class="res-hd">' +
      '<h2>' + heading + ' <span class="pill pill-gray">来源：' + esc(ST.lastGenMode) + '</span></h2>' +
      '<div style="font-size:12px;color:var(--ink-3)">点击任意卡片上的「发布至前台」，即可同步至 <a href="../shop/index.html#/cart?demo=basic" target="_blank" style="color:var(--brand);font-weight:700">前台购物车原型 ↗</a></div>' +
    '</div>' +
    (list.length
      ? '<div class="res-grid">' + list.map(renderOutfitCard).join('') + '</div>'
      : '<div class="panel" style="text-align:center;padding:42px;color:var(--ink-3)">暂无收藏或匹配的搭配方案，点击上方生成按钮开始搭配</div>');
  }

  function render() {
    var body = renderModeBar();
    if (ST.mode === 'auto') {
      body += renderStrategies() + renderGenConfigPanel('AI 全库自动搭配') + renderResultsSection();
    } else if (ST.mode === 'single') {
      body += renderSingleAnchorPanel() + renderStrategies() + renderGenConfigPanel('AI 围绕单品搭配') + renderResultsSection();
    } else if (ST.mode === 'attr') {
      body += renderAttrFilterPanel() + renderGenConfigPanel('AI 按属性范围搭配') + renderResultsSection();
    } else if (ST.mode === 'manual') {
      body += renderManualPanel() + renderResultsSection();
    } else {
      body += renderResultsSection();
    }
    root.innerHTML = renderHeader() + '<main class="ws-body">' + body + '</main>';
  }

  /* ---------- 弹窗：模特库 / AI 视觉建档 / 大图预览 ---------- */
  function openModal(html, sm) {
    closeModal();
    var m = document.createElement('div');
    m.id = 'adm-modal';
    m.innerHTML = '<div class="modal-mask" data-act="close-modal"><div class="modal' + (sm ? ' sm' : '') + '">' + html + '</div></div>';
    document.body.appendChild(m);
  }
  function closeModal() { var m = document.getElementById('adm-modal'); if (m) m.remove(); }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeModal(); });

  var toastTimer;
  function toast(msg) {
    var t = document.getElementById('adm-toast');
    if (!t) { t = document.createElement('div'); t.id = 'adm-toast'; document.body.appendChild(t); }
    t.innerHTML = '<div class="adm-toast">' + esc(msg) + '</div>';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.innerHTML = ''; }, 2400);
  }

  function openModelLibrary() {
    openModal(
      '<div class="modal-hd"><h3>👤 模特库（2 位专属棚拍模特）</h3><button class="modal-close" data-act="close-modal">×</button></div>' +
      '<div class="modal-bd"><div class="model-grid">' +
        '<div class="model-card"><img src="../image/outfits/outfit_249800_250105_250151.jpg"><div class="mc-bd"><div style="font-weight:700;font-size:14px">男装 / 通用运动模特 · Alex</div><div style="font-size:12px;color:var(--ink-3);margin-top:2px">180cm · 浅灰极简棚拍光 · 已绑定 3 套全身试穿图</div></div></div>' +
        '<div class="model-card"><img src="../image/outfits/outfit_249800_250151_250358.jpg"><div class="mc-bd"><div style="font-weight:700;font-size:14px">女装轻运动模特 · Chloe</div><div style="font-size:12px;color:var(--ink-3);margin-top:2px">168cm · 浅灰极简棚拍光 · 已绑定 3 套全身试穿图</div></div></div>' +
      '</div></div>' +
      '<div class="modal-ft"><button class="btn btn-ai btn-sm" data-act="close-modal">知道了</button></div>'
    );
  }

  function openVisualIndex() {
    openModal(
      '<div class="modal-hd"><h3>👁 AI 视觉建档（' + Object.keys(VISUAL_PROFILE).length + '/' + D.products.length + ' 已完成穿搭特征提取）</h3><button class="modal-close" data-act="close-modal">×</button></div>' +
      '<div class="modal-bd"><table class="tbl"><thead><tr><th>商品</th><th>类目</th><th>AI 识别色系与风格标签</th><th>库存状态</th></tr></thead><tbody>' +
        D.products.map(function (p) {
          var vp = VISUAL_PROFILE[p.id];
          var sold = ST.justSoldOut.indexOf(p.id) > -1;
          return '<tr>' +
            '<td><div style="display:flex;align-items:center;gap:8px"><img src="' + esc(prodImg(p)) + '" style="width:36px;height:36px;border-radius:6px;object-fit:cover"><div><div style="font-weight:600">' + esc(p.title) + '</div><div style="font-size:11px;color:var(--ink-3)">#' + p.id + ' · NT$' + money(listPrice(p)) + '</div></div></div></td>' +
            '<td><span class="pill pill-gray">' + esc(catOf(p.id)) + '</span></td>' +
            '<td>' + (vp ? '<span class="pill pill-blue" style="margin-right:4px">' + vp.color + '</span>' + vp.tags.map(function (t) { return '<span class="pill pill-purple" style="margin-right:3px">' + t + '</span>'; }).join('') : '<span style="color:var(--ink-3)">非穿搭类目（跳过建档）</span>') + '</td>' +
            '<td>' + (sold ? '<span class="pill pill-warn">模拟刚售完</span>' : '<span class="pill pill-ok">现货 ' + money(stockTotal(p)) + '</span>') + '</td>' +
          '</tr>';
        }).join('') +
      '</tbody></table></div>' +
      '<div class="modal-ft"><button class="btn btn-ai btn-sm" data-act="close-modal">关闭</button></div>'
    );
  }

  function findOutfitById(id) {
    return BASE_OUTFITS.concat(ST.customOutfits).filter(function (o) { return o.id === id; })[0];
  }

  /* ---------- 事件委派 ---------- */
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]');
    if (!el) return;
    var act = el.getAttribute('data-act');
    var v = el.getAttribute('data-v');
    var id = el.getAttribute('data-id');
    var pid = +el.getAttribute('data-pid');

    switch (act) {
      case 'close-modal':
        if (!el.classList.contains('modal-mask') || e.target === el) closeModal();
        break;
      case 'open-models': openModelLibrary(); break;
      case 'open-index': openVisualIndex(); break;
      case 'reset-default': resetFrontendDefault(); break;
      case 'mode':
        ST.mode = v;
        if (v !== 'favorites') buildGeneratedList();
        render();
        break;
      case 'strategy':
        ST.strategy = v;
        buildGeneratedList();
        render();
        break;
      case 'style-chip':
        var parts = ST.styleText.split(/[\s、,，/]+/).filter(Boolean);
        var idx = parts.indexOf(v);
        if (idx > -1) parts.splice(idx, 1); else parts.push(v);
        ST.styleText = parts.join(' / ');
        buildGeneratedList();
        render();
        break;
      case 'gen-cnt':
        ST.genCount = +v;
        buildGeneratedList();
        render();
        break;
      case 'img-mode':
        ST.imgMode = v;
        render();
        break;
      case 'anchor':
        ST.anchorPid = pid;
        buildGeneratedList();
        render();
        break;
      case 'run-fast':
        ST.lastGenMode = '本地规则快配 (免Token)';
        buildGeneratedList();
        render();
        toast('已按本地规则秒级生成 ' + ST.generatedList.length + ' 套穿搭方案');
        break;
      case 'run-ai':
        ST.lastGenMode = ST.mode === 'single' ? 'AI 围绕单品搭配' : ST.mode === 'attr' ? 'AI 按属性范围搭配' : 'AI 全库自动搭配';
        ST.generating = true;
        render();
        setTimeout(function () {
          ST.generating = false;
          buildGeneratedList();
          render();
          toast('AI 已生成 ' + ST.generatedList.length + ' 套' + (ST.genImg ? (ST.imgMode === 'model' ? '（含模特上身图）' : '（含平铺摆拍图+套装名）') : '') + '搭配方案');
        }, 360);
        break;
      case 'toggle-fav':
        var fi = ST.favorites.indexOf(id);
        if (fi > -1) ST.favorites.splice(fi, 1); else ST.favorites.push(id);
        saveStore('gg_admin_favs_v3', ST.favorites);
        render();
        toast(fi > -1 ? '已移出我的收藏' : '已加入我的收藏');
        break;
      case 'publish-outfit':
        var po = findOutfitById(id);
        if (po) publishOutfitToFrontend(po);
        break;
      case 'edit-outfit':
        var eo = findOutfitById(id);
        if (eo) {
          ST.manual.selected = (eo.pids || [eo.mainPid, eo.outerPid, eo.shoePid]).slice();
          ST.manual.name = eo.modelName || '運動穿搭三件組';
          ST.mode = 'manual';
          render();
          toast('已载入该套装到「手工多选商品搭配」微调');
        }
        break;
      case 'zoom-outfit':
        var zo = findOutfitById(id);
        if (zo) {
          var zc = calcOutfit(zo, ST.attr.rate);
          openModal(
            '<div class="modal-hd"><h3>' + esc(zc.title) + '</h3><button class="modal-close" data-act="close-modal">×</button></div>' +
            '<div class="modal-bd" style="text-align:center;background:#ececec;padding:12px"><img src="' + esc(zc.lookUrl) + '" style="max-height:66vh;margin:0 auto;border-radius:10px"></div>' +
            '<div class="modal-ft"><button class="btn btn-pink btn-sm" data-act="publish-outfit" data-id="' + esc(zo.id) + '">发布至前台</button><button class="btn btn-outline btn-sm" data-act="close-modal">关闭</button></div>',
            true
          );
        }
        break;
      case 'manual-pick':
        var mi = ST.manual.selected.indexOf(pid);
        if (mi > -1) ST.manual.selected.splice(mi, 1);
        else {
          if (ST.manual.selected.length >= 3) { toast('每套穿搭最多选择 3 件单品'); break; }
          ST.manual.selected.push(pid);
        }
        render();
        break;
      case 'manual-save':
      case 'manual-publish':
        if (ST.manual.selected.length < 2) { toast('请至少勾选 2 件商品'); break; }
        var cid = 'custom_' + ST.manual.selected.slice().sort(function (a, b) { return a - b; }).join('_');
        var newOutfit = {
          id: cid,
          pids: ST.manual.selected.slice(),
          modelName: ST.manual.name.trim() || '手工精選穿搭組',
          flatName: ST.manual.name.trim() || '手工精選穿搭組',
          tags: ['手工新建', '运营精选'],
          reason: '运营在后台手工勾选组合，支持一键收藏与实时同步至前台购物车。',
          scores: { balanced: 99, layered: 99, instock: 99, highstock: 99 }
        };
        ST.customOutfits = [newOutfit].concat(ST.customOutfits.filter(function (x) { return x.id !== cid; }));
        saveStore('gg_admin_custom_v3', ST.customOutfits);
        ST.lastGenMode = '手工多选商品搭配';
        buildGeneratedList();
        if (act === 'manual-publish') publishOutfitToFrontend(newOutfit, newOutfit.modelName, ST.manual.rate);
        else { render(); toast('已保存手工套装「' + newOutfit.modelName + '」到下方结果列表'); }
        break;
    }
  });

  document.addEventListener('input', function (e) {
    var t = e.target;
    var bind = t.getAttribute('data-bind');
    if (bind === 'styleText') { ST.styleText = t.value; return; }
    if (bind === 'genCount') { ST.genCount = Math.max(1, Math.min(9, parseInt(t.value, 10) || 6)); buildGeneratedList(); render(); return; }
    if (bind === 'manualName') { ST.manual.name = t.value; return; }
    if (bind === 'manualSearch') {
      ST.manual.search = t.value;
      render();
      var ni = document.querySelector('[data-bind="manualSearch"]');
      if (ni) { ni.focus(); ni.setSelectionRange(t.value.length, t.value.length); }
    }
  });

  document.addEventListener('change', function (e) {
    var t = e.target;
    var bind = t.getAttribute('data-bind');
    if (bind === 'engine') { ST.engine = t.value; render(); return; }
    if (bind === 'genImg') { ST.genImg = t.checked; render(); return; }
    if (bind === 'manualRate') { ST.manual.rate = parseFloat(t.value) || 0.8; render(); return; }
    if (t.hasAttribute('data-attr')) {
      var ak = t.getAttribute('data-attr');
      ST.attr[ak] = ak === 'rate' ? (parseFloat(t.value) || 0.8) : t.value;
      buildGeneratedList();
      render();
      return;
    }
    if (t.hasAttribute('data-sold-toggle')) {
      var sp = +t.getAttribute('data-sold-toggle');
      if (t.checked) { if (ST.justSoldOut.indexOf(sp) < 0) ST.justSoldOut.push(sp); }
      else ST.justSoldOut = ST.justSoldOut.filter(function (x) { return x !== sp; });
      render();
      toast(t.checked ? '已将 #247941 标记为模拟刚售完' : '已将 #247941 恢复在售');
    }
  });

  buildGeneratedList();
  render();
})();
