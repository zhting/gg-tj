/* ==========================================================
   逛逛运动 · 老客套装搭配管理后台原型（单菜单极简版）
   唯一菜单「套装搭配管理」：
   1. AI 自动搭配套装：选主商品与风格偏好，一键生成多套带全身试穿图的搭配方案并一键采用
   2. 手工设置套装：手工配置模板名称/折扣率/各槽位商品/售完状态与上身效果图
   3. 实时联动：右侧手机预览实时反映改动，点击「发布至前台原型」直接同步至 shop/index.html
   ========================================================== */
(function () {
  'use strict';

  var D = window.GG_DATA || { products: [] };
  var B = window.GG_BUNDLE;
  var B_DEF = window.GG_BUNDLE_DEFAULT || JSON.parse(JSON.stringify(B));
  var root = document.getElementById('admin-root');

  var ALLOWED_CATS = { '服裝': 1, '運動鞋': 1, '包袋': 1 };
  var NATIVE_PRODUCTS = (D.products || []).filter(function (p) {
    return !!ALLOWED_CATS[(B.categories && B.categories[p.id]) || ''];
  });
  D.products = NATIVE_PRODUCTS.slice();

  var PM = {};
  D.products.forEach(function (p) { PM[p.id] = p; });

  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function decodeEntities(s) {
    return String(s == null ? '' : s)
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&');
  }
  var ADM_IMG_FALLBACK = 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160">' +
    '<rect width="160" height="160" fill="#f1f5f9"/>' +
    '<rect x="46" y="44" width="68" height="52" rx="6" fill="none" stroke="#cbd5e1" stroke-width="4"/>' +
    '<circle cx="67" cy="63" r="6" fill="#cbd5e1"/>' +
    '<path d="M52 90l18-16 14 12 10-9 14 13" fill="none" stroke="#cbd5e1" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<text x="80" y="122" text-anchor="middle" fill="#94a3b8" font-family="sans-serif" font-size="12">暂无图片</text>' +
    '</svg>'
  );
  document.addEventListener('error', function (e) {
    var el = e.target;
    if (el && el.tagName === 'IMG' && !el.getAttribute('data-fb')) {
      el.setAttribute('data-fb', '1');
      el.src = ADM_IMG_FALLBACK;
    }
  }, true);

  var ICONS = {
    layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
    sparkles: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/><path d="M5 3v4"/><path d="M3 5h4"/><path d="M19 17v4"/><path d="M17 19h4"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/>',
    list: '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>',
    box: '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    receipt: '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M8 7h8"/><path d="M8 11h8"/><path d="M8 15h5"/>',
    cpu: '<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
    edit: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
    sliders: '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="2" y1="14" x2="6" y2="14"/><line x1="10" y1="8" x2="14" y2="8"/><line x1="18" y1="16" x2="22" y2="16"/>',
    percent: '<line x1="19" y1="5" x2="5" y2="19"/><circle cx="6.5" cy="6.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/>',
    eye: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
    refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>',
    fileText: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
    external: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
    keyboard: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M6 12h.01M10 12h.01M14 12h.01M18 12h.01M7 16h10"/>',
    sidebar: '<rect x="3" y="3" width="18" height="18" rx="2"/><line x1="9" y1="3" x2="9" y2="21"/>',
    arrowLeft: '<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>',
    chevronLeft: '<polyline points="15 18 9 12 15 6"/>',
    chevronRight: '<polyline points="9 18 15 12 9 6"/>',
    chevronDown: '<polyline points="6 9 12 15 18 9"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    zap: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
    rotateCcw: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
    logOut: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
    filter: '<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>',
    send: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
    undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>',
    plug: '<path d="M12 22v-5"/><path d="M9 8V2"/><path d="M15 8V2"/><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"/>',
    save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
    puzzle: '<path d="M19.439 7.85c-.049.322.059.648.289.878l1.568 1.568c.47.47.706 1.087.706 1.704s-.235 1.233-.706 1.704l-1.611 1.611a.98.98 0 0 1-.837.276c-.47-.07-.802-.48-.968-.925a2.501 2.501 0 1 0-3.214 3.214c.446.166.855.497.925.968a.979.979 0 0 1-.276.837l-1.61 1.61a2.404 2.404 0 0 1-1.705.707 2.402 2.402 0 0 1-1.704-.706l-1.568-1.568a1.026 1.026 0 0 0-.877-.29c-.493.074-.84.504-1.02.968a2.5 2.5 0 1 1-3.237-3.237c.464-.18.894-.527.967-1.02a1.026 1.026 0 0 0-.289-.877l-1.568-1.568A2.402 2.402 0 0 1 1.998 12c0-.617.236-1.234.706-1.704L4.23 8.77c.24-.24.581-.353.917-.303.515.077.877.528 1.073 1.01a2.5 2.5 0 1 0 3.259-3.259c-.482-.196-.933-.558-1.01-1.073-.05-.336.062-.676.303-.917l1.525-1.525A2.402 2.402 0 0 1 12 1.998c.617 0 1.234.236 1.704.706l1.568 1.568c.23.23.556.338.877.29.493-.074.84-.504 1.02-.968a2.5 2.5 0 1 1 3.237 3.237c-.464.18-.894.527-.967 1.02Z"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/>',
    userCheck: '<path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><polyline points="17 11 19 13 23 9"/>',
    flask: '<path d="M10 2v7.31"/><path d="M14 9.3V2"/><path d="M8.5 2h7"/><path d="M14 9.3a6.5 6.5 0 1 1-4 0"/><path d="M5.52 16h12.96"/>',
    database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5"/><path d="M3 12a9 3 0 0 0 18 0"/>',
    activity: '<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>',
    trendingUp: '<polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/>',
    shoppingCart: '<circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/>',
    dollarSign: '<line x1="12" y1="2" x2="12" y2="22"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
    code: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>'
  };
  function ico(name, cls) {
    return '<svg class="ico-svg' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
  }
  function copyText(text, label) {
    var val = String(text || '');
    if (!val) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(val).then(function () {
        toast('已复制 ' + (label || val));
      }).catch(function () {
        fallbackCopy(val, label);
      });
    } else {
      fallbackCopy(val, label);
    }
  }
  function fallbackCopy(val, label) {
    try {
      var ta = document.createElement('textarea');
      ta.value = val;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      toast('已复制 ' + (label || val));
    } catch (e) {
      toast('复制失败，请手动复制：' + val);
    }
  }

  function money(n) { return Math.round(Number(n) || 0).toLocaleString('en-US'); }
  function listPrice(p, colorOrSku) {
    if (colorOrSku && Number(colorOrSku.price) > 0) return Number(colorOrSku.price);
    if (colorOrSku) {
      var sp = Number(colorOrSku.depletionPrice || colorOrSku.appPrice || 0);
      if (sp > 0) return sp;
    }
    if (!p) return 0;
    return Number(p.minPrice) || Number(p.maxPrice) || Number(p.originalPrice) || 0;
  }
  function catOf(pid) { return (B.categories && B.categories[pid]) || '其他'; }
  var CAT_TREE_MAP = {
    250358: ['服裝', '女裝', '短袖T恤'],
    250151: ['服裝', '男裝', '夾克外套'],
    250105: ['服裝', '男裝', '馬甲背心'],
    247941: ['服裝', '女裝', '休閑西裝外套'],
    249858: ['運動鞋', '男鞋', '戶外工裝鞋'],
    249802: ['運動鞋', '男鞋', '飛織運動鞋'],
    249800: ['運動鞋', '情侶鞋', '厚底小白鞋'],
    249878: ['包袋', '休閒包', '斜跨月牙包'],
    249453: ['包袋', '女包', '單肩托特包']
  };
  function catPathOf(pid) {
    if (CAT_TREE_MAP[pid]) return CAT_TREE_MAP[pid];
    var c1 = catOf(pid);
    return [c1, c1, c1];
  }
  function brandOf(pid) { return (B.brands && B.brands[pid]) || '逛逛自營'; }
  function prodImg(p) {
    if (!p) return '';
    if (p.productSkus && p.productSkus.length && p.productSkus[0].productImageUrl) {
      return p.productSkus[0].productImageUrl;
    }
    return p.productImageUrl || (p.carouselImages && p.carouselImages[0]) || '';
  }

  function shortColorLabel(val) {
    var s = String(val || '').trim().split(/[\s【（(]/)[0];
    return s || String(val || '').trim();
  }
  function colorHexOf(name) {
    var n = String(name || '');
    if (/白紅|白红/.test(n)) return 'linear-gradient(135deg,#fff 50%,#ef4444 50%)';
    if (/白黑/.test(n)) return 'linear-gradient(135deg,#fff 50%,#1f2937 50%)';
    if (/白蘭|白蓝|白藍/.test(n)) return 'linear-gradient(135deg,#fff 50%,#2563eb 50%)';
    if (/白綠|白绿/.test(n)) return 'linear-gradient(135deg,#fff 50%,#16a34a 50%)';
    if (/黑/.test(n)) return '#1f2937';
    if (/藏青|深藍|深蓝/.test(n)) return '#1e3a8a';
    if (/藍|蓝|蘭/.test(n)) return '#2563eb';
    if (/米白|奶白/.test(n)) return '#f5f0e1';
    if (/白/.test(n)) return '#f8fafc';
    if (/深灰/.test(n)) return '#4b5563';
    if (/灰/.test(n)) return '#9ca3af';
    if (/卡其/.test(n)) return '#c2a878';
    if (/咖|棕/.test(n)) return '#7c4a2d';
    if (/軍綠|军绿/.test(n)) return '#4d5d33';
    if (/綠|绿/.test(n)) return '#16a34a';
    if (/橙/.test(n)) return '#f97316';
    if (/紅|红/.test(n)) return '#ef4444';
    if (/粉/.test(n)) return '#ec4899';
    return '#cbd5e1';
  }
  function colorOptionsOf(p) {
    if (!p) return [];
    var attrs = Array.isArray(p.productAttributes) ? p.productAttributes : [];
    var skus = Array.isArray(p.productSkus) ? p.productSkus : [];
    var ci = -1;
    for (var i = 0; i < attrs.length; i++) {
      if (/顏色|颜色|color|colour|色/i.test(attrs[i].name || '')) { ci = i; break; }
    }
    if (ci < 0 && attrs.length) ci = 0;
    var attr = ci >= 0 ? attrs[ci] : null;
    if (attr && Array.isArray(attr.productAttributeValues) && attr.productAttributeValues.length) {
      return attr.productAttributeValues.map(function (v) {
        var matchSkus = skus.filter(function (s) {
          var sid = ci === 0 ? (s.productAttributeValueId1 || s.attrValId1) : (s.productAttributeValueId2 || s.attrValId2);
          return sid === v.id;
        });
        var pickSku = matchSkus.filter(function (s) { return Number(s.inventory) > 0; })[0] || matchSkus[0] || skus[0] || null;
        var stock = matchSkus.reduce(function (sum, s) { return sum + (Number(s.inventory) || 0); }, 0);
        return {
          id: v.id,
          name: shortColorLabel(v.value),
          rawName: String(v.value || '').trim(),
          image: (pickSku && pickSku.productImageUrl) || prodImg(p),
          price: (pickSku && (pickSku.depletionPrice || pickSku.appPrice || pickSku.price)) || p.minPrice || listPrice(p),
          stock: stock || (pickSku ? Number(pickSku.inventory) || 0 : 0),
          skuId: pickSku ? pickSku.id : null
        };
      });
    }
    var seen = {};
    var out = [];
    skus.forEach(function (s) {
      var lbl = shortColorLabel(s.attrVal1 || s.name || s.specName || '默认色');
      if (seen[lbl]) { seen[lbl].stock += Number(s.inventory) || 0; return; }
      var obj = {
        id: s.id,
        name: lbl,
        rawName: lbl,
        image: s.productImageUrl || prodImg(p),
        price: s.depletionPrice || s.appPrice || s.price || p.minPrice || listPrice(p),
        stock: Number(s.inventory) || 0,
        skuId: s.id
      };
      seen[lbl] = obj;
      out.push(obj);
    });
    return out.length ? out : [{ id: p.id, name: '默认色', rawName: '默认色', image: prodImg(p), price: p.minPrice || listPrice(p), stock: 0, skuId: null }];
  }
  function defaultColorOf(pid) {
    var p = PM[pid];
    var opts = colorOptionsOf(p);
    return opts[0] || null;
  }
  function pairMainColorOf(r) {
    if (r && r.mainColor && r.mainColor.name) return r.mainColor;
    return defaultColorOf(r && r.mainPid);
  }
  function pairMatchColorOf(r, pid) {
    if (r && r.matchColors && r.matchColors[pid] && r.matchColors[pid].name) return r.matchColors[pid];
    return defaultColorOf(pid);
  }
  function colorChipHtml(cObj, extraCls) {
    if (!cObj || !cObj.name) return '';
    return '<span class="color-chip' + (extraCls ? ' ' + extraCls : '') + '"><i class="color-dot" style="background:' + colorHexOf(cObj.name) + '"></i>' + esc(cObj.name) + '</span>';
  }
  function colorSwatchesInline(pid) {
    var opts = colorOptionsOf(PM[pid]);
    if (!opts.length) return '';
    return '<div class="color-chip-row">' +
      opts.slice(0, 5).map(function (c) { return colorChipHtml(c); }).join('') +
      (opts.length > 5 ? '<span class="pg-m">+' + (opts.length - 5) + '色</span>' : '') +
    '</div>';
  }
  function pickHarmoniousColor(targetPid, mainColorName) {
    var opts = colorOptionsOf(PM[targetPid]);
    if (!opts.length) return null;
    var mc = String(mainColorName || '');
    var prefs = [];
    if (/卡其|咖|棕|軍綠/.test(mc)) prefs = ['卡其', '咖', '米白', '軍綠', '灰', '黑', '白'];
    else if (/黑|藏青/.test(mc)) prefs = ['白', '灰', '米白', '黑', '藏青', '卡其'];
    else if (/白|米/.test(mc)) prefs = ['黑', '藏青', '灰', '卡其', '藍', '綠'];
    else if (/灰/.test(mc)) prefs = ['黑', '白', '藏青', '卡其'];
    else prefs = ['黑', '白', '灰', '卡其'];
    for (var i = 0; i < prefs.length; i++) {
      var hit = opts.filter(function (o) { return o.name.indexOf(prefs[i]) > -1; })[0];
      if (hit) return hit;
    }
    return opts[0];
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

  function loadMeta() {
    try { var raw = localStorage.getItem('gg_admin_meta_v2'); return raw ? JSON.parse(raw) : {}; } catch (e) { return {}; }
  }
  function saveMeta(m) {
    try { localStorage.setItem('gg_admin_meta_v2', JSON.stringify(m)); } catch (e) {}
  }

  function defaultPairedSets() {
    return [
      { id: 'ps_250151_250105_249800', code: 'DP-1001', auditStatus: 'approved', mainPid: 250151, matchPids: [250105, 249800], name: '经典百搭小白鞋方案', tplName: '運動穿搭三件組', rate: 0.8, source: 'ai', styleLabel: '百搭通勤', enabled: true, isLive: true, updatedAt: '2026-12-29 10:15:00' },
      { id: 'ps_250151_250105_249802', code: 'DP-1002', auditStatus: 'approved', mainPid: 250151, matchPids: [250105, 249802], name: '潮流飞织机能方案', tplName: '運動穿搭三件組', rate: 0.8, source: 'ai', styleLabel: '运动街头', enabled: true, isLive: false, updatedAt: '2026-12-29 10:15:00' },
      { id: 'ps_250151_250105_249858', code: 'DP-1003', auditStatus: 'approved', mainPid: 250151, matchPids: [250105, 249858], name: '大地色户外工装方案', tplName: '運動穿搭三件組', rate: 0.8, source: 'manual', styleLabel: '手工精调', enabled: true, isLive: false, updatedAt: '2026-12-28 18:40:00' },
      { id: 'ps_250358_250151_249800', code: 'DP-1004', auditStatus: 'approved', mainPid: 250358, matchPids: [250151, 249800], name: '女士灰T夹克小白鞋套装', tplName: '運動穿搭三件組', rate: 0.8, source: 'ai', styleLabel: '百搭通勤', enabled: true, isLive: false, updatedAt: '2026-12-29 11:02:00' },
      { id: 'ps_250358_250151_249802', code: 'DP-1005', auditStatus: 'approved', mainPid: 250358, matchPids: [250151, 249802], name: '女士运动飞织叠穿套装', tplName: '運動穿搭三件組', rate: 0.8, source: 'ai', styleLabel: '运动街头', enabled: true, isLive: false, updatedAt: '2026-12-29 11:02:00' },
      { id: 'ps_250358_250151_249858', code: 'DP-1006', auditStatus: 'approved', mainPid: 250358, matchPids: [250151, 249858], name: '女士机能工装高帮套装', tplName: '運動穿搭三件組', rate: 0.8, source: 'manual', styleLabel: '手工精调', enabled: false, isLive: false, updatedAt: '2026-12-28 16:20:00' },
      { id: 'ps_250105_250151_249800', code: 'DP-1007', auditStatus: 'approved', mainPid: 250105, matchPids: [250151, 249800], name: '马甲叠穿夹克小白鞋套装', tplName: '運動穿搭三件組', rate: 0.8, source: 'ai', styleLabel: '百搭通勤', enabled: true, isLive: false, updatedAt: '2026-12-29 09:30:00' },
      { id: 'ps_250105_250151_249802', code: 'DP-1008', auditStatus: 'approved', mainPid: 250105, matchPids: [250151, 249802], name: '马甲潮流飞织运动套装', tplName: '運動穿搭三件組', rate: 0.8, source: 'ai', styleLabel: '运动街头', enabled: true, isLive: false, updatedAt: '2026-12-29 09:30:00' },
      { id: 'ps_249800_250151_250105', code: 'DP-1009', auditStatus: 'pending', mainPid: 249800, matchPids: [250151, 250105], name: '小白鞋通勤夹克马甲套', tplName: '運動穿搭三件組', rate: 0.8, source: 'ai', styleLabel: 'AI 一键搭配', enabled: true, isLive: false, updatedAt: '2026-12-29 14:20:00' },
      { id: 'ps_249878_250358_249800', code: 'DP-1010', auditStatus: 'pending', mainPid: 249878, matchPids: [250358, 249800], name: '月牙包轻运动出行套装', tplName: '運動穿搭三件組', rate: 0.8, source: 'manual', styleLabel: '单独选品搭配', enabled: true, isLive: false, updatedAt: '2026-12-29 14:35:00' }
    ];
  }

  function loadPairedSets() {
    try {
      var raw = localStorage.getItem('gg_admin_paired_sets_v1');
      if (raw) {
        var arr = JSON.parse(raw);
        if (Array.isArray(arr) && arr.length) {
          var seq = 1001;
          arr.forEach(function (r) {
            if (!r.code) r.code = 'DP-' + (seq++);
            if (!r.auditStatus) r.auditStatus = 'approved';
          });
          return arr;
        }
      }
    } catch (e) {}
    return defaultPairedSets();
  }
  function savePairedSets() {
    if (HAS_API) return;
    try { localStorage.setItem('gg_admin_paired_sets_v1', JSON.stringify(ST.pairedSets)); } catch (e) {}
  }

  function nextPairCode() {
    var maxN = 1000;
    ST.pairedSets.forEach(function (r) {
      var m = String(r.code || '').match(/(\d+)$/);
      if (m) {
        var n = parseInt(m[1], 10);
        if (n > maxN) maxN = n;
      }
    });
    return 'DP-' + (maxN + 1);
  }

  function nowTimeLabel() {
    var now = new Date();
    var pad = function (n) { return String(n).padStart(2, '0'); };
    return now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate()) + ' '
      + pad(now.getHours()) + ':' + pad(now.getMinutes()) + ':' + pad(now.getSeconds());
  }

  function defaultModels() {
    return [
      {
        id: 'm_02', code: 'M-01', name: '活力都市女模 · Mia',
        photo: '',
        region: '台湾', gender: '女', ageGroup: '18-29岁',
        occupation: '设计/创意', heightRange: '163-169cm (标准女)', height: 165, weight: 50, size: 'S / 37',
        bodyType: '纤瘦高挑', tier: '年轻白领 · 复购主力',
        interests: ['健身瑜伽', '咖啡探店', '摄影旅行'],
        styles: ['百搭通勤', '轻运动'], seasons: ['春', '夏', '秋'], enabled: true
      },
      {
        id: 'm_04', code: 'M-02', name: '优雅通勤女模 · Chloe',
        photo: '',
        region: '台湾', gender: '女', ageGroup: '25-38岁',
        occupation: '金融/白领', heightRange: '163-169cm (标准女)', height: 168, weight: 54, size: 'M / 38',
        bodyType: '匀称标准', tier: '高频老客 · 中高客单',
        interests: ['咖啡探店', '摄影旅行'],
        styles: ['商务休闲', '百搭通勤'], seasons: ['春', '秋', '冬'], enabled: true
      }
    ];
  }
  function sanitizeLookUrl(u) {
    var s = String(u || '').trim();
    return (!s || /(?:^|\/)image\/outfits\//i.test(s)) ? '' : s;
  }
  function sanitizeOutfitLooksMap(obj) {
    var out = {};
    if (!obj || typeof obj !== 'object') return out;
    Object.keys(obj).forEach(function (k) {
      var u = sanitizeLookUrl(obj[k]);
      if (u) out[k] = u;
    });
    return out;
  }
  function loadModels() {
    try {
      var raw = localStorage.getItem('gg_admin_models_v1');
      if (raw) {
        var arr = JSON.parse(raw);
        if (Array.isArray(arr) && arr.length) {
          return arr.filter(function (m) {
            return m && !((m.id === 'm_01' || m.id === 'm_03') && m.isMock !== false);
          }).map(function (m) {
            return Object.assign({}, m, { photo: sanitizeLookUrl(m.photo) });
          });
        }
      }
    } catch (e) {}
    return defaultModels();
  }
  function saveModels() {
    if (HAS_API) return;
    try { localStorage.setItem('gg_admin_models_v1', JSON.stringify(ST.models)); } catch (e) {}
  }
  function nextModelCode() {
    var maxN = 0;
    ST.models.forEach(function (m) {
      var mm = String(m.code || '').match(/(\d+)$/);
      if (mm) {
        var n = parseInt(mm[1], 10);
        if (n > maxN) maxN = n;
      }
    });
    var next = maxN + 1;
    return 'M-' + (next < 10 ? '0' + next : next);
  }

  function defaultExtLibPids() {
    var preferred = [250151, 250105, 249800, 249858, 249878];
    var valid = preferred.filter(function (id) { return D.products.some(function (p) { return p.id === id; }); });
    return valid.length ? valid : D.products.slice(0, 5).map(function (p) { return p.id; });
  }
  function loadExtLibPids() {
    try {
      var raw = localStorage.getItem('gg_admin_ext_lib_v1');
      if (raw) {
        var arr = JSON.parse(raw);
        if (Array.isArray(arr)) return arr;
      }
    } catch (e) {}
    return defaultExtLibPids();
  }
  function saveExtLibPids() {
    if (HAS_API) return;
    try { localStorage.setItem('gg_admin_ext_lib_v1', JSON.stringify(ST.extLibPids)); } catch (e) {}
  }

  var SNAIL_MALL_CATALOG = [
    {
      id: 30101, snailCode: 'WN-88101', channel: '蜗牛购 · 台湾站',
      title: '蜗牛购 · 轻机能防风立领冲锋夹克',
      catPath: ['服裝', '男裝', '夾克外套'], brand: 'Urban Trail',
      minPrice: 890, originalPrice: 1280, maxPrice: 1280, cost: 410, stock: 168,
      skuDesc: '黑 / 军绿 / 藏青 · M-2XL',
      productImageUrl: '../image/products/p250151_sku1.jpg',
      carouselImages: ['../image/products/p250151_sku1.jpg', '../image/products/p250151_sku2.jpg', '../image/products/p250151_main.jpg'],
      productSkus: [
        { id: 9301011, specName: '军绿 / L', price: 890, inventory: 64, productImageUrl: '../image/products/p250151_sku1.jpg' },
        { id: 9301012, specName: '曜黑 / XL', price: 890, inventory: 58, productImageUrl: '../image/products/p250151_sku2.jpg' },
        { id: 9301013, specName: '藏青 / M', price: 920, inventory: 46, productImageUrl: '../image/products/p250151_main.jpg' }
      ]
    },
    {
      id: 30102, snailCode: 'WN-88102', channel: '蜗牛购 · 应季新品',
      title: '蜗牛购 · 城市通勤轻量双面羽绒马甲',
      catPath: ['服裝', '男裝', '馬甲背心'], brand: 'Urban Move',
      minPrice: 760, originalPrice: 1120, maxPrice: 1120, cost: 340, stock: 94,
      skuDesc: '深灰 / 卡其 · M-XL',
      productImageUrl: '../image/products/p250105_sku2.jpg',
      carouselImages: ['../image/products/p250105_sku2.jpg', '../image/products/p250105_sku1.jpg', '../image/products/p250105_main.jpg'],
      productSkus: [
        { id: 9301021, specName: '深灰 / L', price: 760, inventory: 48, productImageUrl: '../image/products/p250105_sku2.jpg' },
        { id: 9301022, specName: '卡其 / XL', price: 780, inventory: 46, productImageUrl: '../image/products/p250105_sku1.jpg' }
      ]
    },
    {
      id: 30103, snailCode: 'WN-88103', channel: '蜗牛购 · 爆款热销',
      title: '蜗牛购 · 冰感弹力修身运动短袖T恤',
      catPath: ['服裝', '女裝', '短袖T恤'], brand: 'GG Active',
      minPrice: 299, originalPrice: 460, maxPrice: 460, cost: 125, stock: 312,
      skuDesc: '雾霾蓝 / 浅灰 / 纯白 · S-L',
      productImageUrl: '../image/products/p250358_car1.jpg',
      carouselImages: ['../image/products/p250358_car1.jpg', '../image/products/p250358_car2.jpg', '../image/products/p250358_main.jpg'],
      productSkus: [
        { id: 9301031, specName: '浅灰 / M', price: 299, inventory: 120, productImageUrl: '../image/products/p250358_car1.jpg' },
        { id: 9301032, specName: '雾霾蓝 / S', price: 299, inventory: 96, productImageUrl: '../image/products/p250358_car2.jpg' },
        { id: 9301033, specName: '纯白 / L', price: 319, inventory: 96, productImageUrl: '../image/products/p250358_main.jpg' }
      ]
    },
    {
      id: 30104, snailCode: 'WN-88104', channel: '蜗牛购 · 台湾站',
      title: '蜗牛购 · 春秋显瘦廓形休闲西装外套',
      catPath: ['服裝', '女裝', '休閑西裝外套'], brand: 'Snail Studio',
      minPrice: 680, originalPrice: 980, maxPrice: 980, cost: 310, stock: 76,
      skuDesc: '燕麦色 / 经典黑 · S-XL',
      productImageUrl: '../image/products/p247941_main.jpg',
      carouselImages: ['../image/products/p247941_main.jpg', '../image/products/p247941_sku1.jpg', '../image/products/p247941_sku2.jpg'],
      productSkus: [
        { id: 9301041, specName: '燕麦色 / M', price: 680, inventory: 40, productImageUrl: '../image/products/p247941_main.jpg' },
        { id: 9301042, specName: '经典黑 / L', price: 680, inventory: 36, productImageUrl: '../image/products/p247941_sku2.jpg' }
      ]
    },
    {
      id: 30105, snailCode: 'WN-88105', channel: '蜗牛购 · 爆款热销',
      title: '蜗牛购 · 缓震防滑户外越野工装鞋',
      catPath: ['運動鞋', '男鞋', '戶外工裝鞋'], brand: 'TrailPro',
      minPrice: 720, originalPrice: 1090, maxPrice: 1090, cost: 330, stock: 145,
      skuDesc: '沙色 / 炭黑 · 40-44',
      productImageUrl: '../image/products/p249858_sku1.jpg',
      carouselImages: ['../image/products/p249858_sku1.jpg', '../image/products/p249858_sku2.jpg', '../image/products/p249858_main.jpg'],
      productSkus: [
        { id: 9301051, specName: '沙色 / 42', price: 720, inventory: 80, productImageUrl: '../image/products/p249858_sku1.jpg' },
        { id: 9301052, specName: '炭黑 / 43', price: 740, inventory: 65, productImageUrl: '../image/products/p249858_sku2.jpg' }
      ]
    },
    {
      id: 30106, snailCode: 'WN-88106', channel: '蜗牛购 · 应季新品',
      title: '蜗牛购 · 轻盈透气泡棉飞织慢跑鞋',
      catPath: ['運動鞋', '男鞋', '飛織運動鞋'], brand: 'Urban Move',
      minPrice: 540, originalPrice: 820, maxPrice: 820, cost: 240, stock: 205,
      skuDesc: '黑白 / 灰橙 · 39-44',
      productImageUrl: '../image/products/p249802_sku1.jpg',
      carouselImages: ['../image/products/p249802_sku1.jpg', '../image/products/p249802_sku2.jpg', '../image/products/p249802_main.jpg'],
      productSkus: [
        { id: 9301061, specName: '黑白 / 42', price: 540, inventory: 110, productImageUrl: '../image/products/p249802_sku1.jpg' },
        { id: 9301062, specName: '灰橙 / 43', price: 560, inventory: 95, productImageUrl: '../image/products/p249802_sku2.jpg' }
      ]
    },
    {
      id: 30107, snailCode: 'WN-88107', channel: '蜗牛购 · 台湾站',
      title: '蜗牛购 · 复古增高拼色情侣厚底小白鞋',
      catPath: ['運動鞋', '情侶鞋', '厚底小白鞋'], brand: 'GG Active',
      minPrice: 490, originalPrice: 740, maxPrice: 740, cost: 215, stock: 260,
      skuDesc: '白红 / 白绿 · 36-44',
      productImageUrl: '../image/products/p249800_sku2.jpg',
      carouselImages: ['../image/products/p249800_sku2.jpg', '../image/products/p249800_main.jpg', '../image/products/p249800_car1.jpg'],
      productSkus: [
        { id: 9301071, specName: '白红 / 41', price: 490, inventory: 140, productImageUrl: '../image/products/p249800_sku2.jpg' },
        { id: 9301072, specName: '白绿 / 38', price: 490, inventory: 120, productImageUrl: '../image/products/p249800_main.jpg' }
      ]
    },
    {
      id: 30108, snailCode: 'WN-88108', channel: '蜗牛购 · 爆款热销',
      title: '蜗牛购 · 轻量防水斜跨机能月牙包',
      catPath: ['包袋', '休閒包', '斜跨月牙包'], brand: 'Snail Carry',
      minPrice: 320, originalPrice: 490, maxPrice: 490, cost: 135, stock: 190,
      skuDesc: '曜石黑 / 奶白色 · 均码',
      productImageUrl: '../image/products/p249878_main.jpg',
      carouselImages: ['../image/products/p249878_main.jpg', '../image/products/p249878_sku1.jpg', '../image/products/p249878_sku2.jpg'],
      productSkus: [
        { id: 9301081, specName: '曜石黑 / 均码', price: 320, inventory: 100, productImageUrl: '../image/products/p249878_main.jpg' },
        { id: 9301082, specName: '奶白色 / 均码', price: 320, inventory: 90, productImageUrl: '../image/products/p249878_sku1.jpg' }
      ]
    },
    {
      id: 30109, snailCode: 'WN-88109', channel: '蜗牛购 · 应季新品',
      title: '蜗牛购 · 通勤大容量帆布单肩托特包',
      catPath: ['包袋', '女包', '單肩托特包'], brand: 'Snail Carry',
      minPrice: 360, originalPrice: 550, maxPrice: 550, cost: 150, stock: 128,
      skuDesc: '米杏 / 炭灰 · 均码',
      productImageUrl: '../image/products/p249453_main.jpg',
      carouselImages: ['../image/products/p249453_main.jpg', '../image/products/p249453_sku1.jpg', '../image/products/p249453_sku2.jpg'],
      productSkus: [
        { id: 9301091, specName: '米杏 / 均码', price: 360, inventory: 68, productImageUrl: '../image/products/p249453_main.jpg' },
        { id: 9301092, specName: '炭灰 / 均码', price: 360, inventory: 60, productImageUrl: '../image/products/p249453_sku1.jpg' }
      ]
    }
  ];
  var SNAIL_MALL_MAP = {};
  SNAIL_MALL_CATALOG.forEach(function (item) { SNAIL_MALL_MAP[item.id] = item; });

  var API = window.GG_API || null;
  var HAS_API = !!(API && API.available && window.GG_BOOTSTRAP);

  function loadSnailPulled() {
    try {
      var raw = localStorage.getItem('gg_admin_snail_pulled_v1');
      if (raw) {
        var arr = JSON.parse(raw);
        if (Array.isArray(arr)) return arr;
      }
    } catch (e) {}
    return [];
  }
  function saveSnailPulled() {
    if (HAS_API) return;
    try { localStorage.setItem('gg_admin_snail_pulled_v1', JSON.stringify(ST.snailPulled)); } catch (e) {}
  }

  function exchangeRate() {
    return (ST && ST.settings && Number(ST.settings.cnyToTwdRate)) || 4.4;
  }

  function normalizeWoniugouForUi(item) {
    if (!item) return null;
    if (item.snailCode && item.catPath && item.skuDesc && !item.skus) return item;
    var skus = Array.isArray(item.skus) ? item.skus : (Array.isArray(item.productSkus) ? item.productSkus : []);
    var rate = exchangeRate();
    var firstSku = skus[0] || {};
    var cny = Number(item.purchasePriceCny || firstSku.avgPurchasePrice || firstSku.purchasePrice || 0);
    var sellMin = Number(item.minPrice || firstSku.depletionPrice || firstSku.appPrice || firstSku.price || 0);
    var sellOrig = Number(item.originalPrice || item.maxPrice || sellMin);
    var stock = skus.reduce(function (sum, s) { return sum + (Number(s.inventory) || 0); }, 0);
    var catNames = Array.isArray(item.categoryNames) ? item.categoryNames.filter(Boolean) : [];
    var catIds = Array.isArray(item.categoryIds) ? item.categoryIds.map(Number).filter(Boolean) : (item.categoryId != null ? [Number(item.categoryId)] : []);
    var catPath = Array.isArray(item.catPath) && item.catPath.length
      ? item.catPath
      : [item.catL1 || '服裝', item.catL2 || item.organize || catNames[0] || '通用', item.catL3 || item.categoryName || catNames[0] || item.organize || '单品'];
    var skuNames = skus.slice(0, 3).map(function (s) { return s.name || s.specName || ''; }).filter(Boolean);
    var skuDesc = skuNames.join(' / ') + (skus.length > 3 ? ' 等 ' + skus.length + ' 项' : (skus.length ? ' · ' + skus.length + ' SKU' : '默认规格'));
    var scopeIdsStr = item.scopeIds ? String(item.scopeIds) : '';
    var channel = catNames.length
      ? ('蜗牛购 · ' + catNames[0])
      : (item.organize
        ? ('蜗牛购 · ' + item.organize + (scopeIdsStr ? ' [' + scopeIdsStr + ']' : ''))
        : ('蜗牛购 · 商城 ' + (scopeIdsStr || '主站')));
    var costTwd = item.costTwd != null ? Number(item.costTwd) : (cny > 0 ? Math.round(cny * rate) : Math.round(sellMin * 0.45));
    var mainImg = item.productImageUrl || firstSku.productImageUrl || (Array.isArray(item.carouselImages) && item.carouselImages[0]) || '../image/placeholder.png';
    return Object.assign({}, item, {
      id: Number(item.id),
      source: 'woniugou',
      sourceMall: '蜗牛购商城',
      snailCode: item.snailCode || ('WN-' + item.id),
      outerProductId: item.outerProductId ? String(item.outerProductId) : '',
      productSn: item.productSn ? String(item.productSn) : '',
      remark: item.remark ? String(item.remark) : '',
      adTags: Array.isArray(item.adTags) ? item.adTags : [],
      categoryIds: catIds,
      categoryNames: catNames,
      barcode: firstSku.barcode || item.barcode || '',
      channel: channel,
      brand: item.brand || catNames[0] || item.organize || '蝸牛購',
      catPath: catPath,
      minPrice: sellMin,
      maxPrice: Number(item.maxPrice || sellOrig || sellMin),
      originalPrice: sellOrig,
      cost: costTwd,
      costTwd: costTwd,
      purchasePriceCny: cny,
      purchaseCurrency: item.purchaseCurrency || 'CNY',
      purchasePriceRatio: Number(firstSku.purchasePriceRatio || 0),
      shopDelivery: Boolean(firstSku.shopDelivery || item.shopDelivery),
      stock: stock || Number(item.stock) || 0,
      skuDesc: skuDesc,
      productImageUrl: mainImg,
      detailImages: Array.isArray(item.detailImages) ? item.detailImages : [],
      paramRows: item.productParamsKv || item.paramRows || [],
      productSkus: skus.map(function (s) {
        return Object.assign({}, s, {
          name: s.name || s.specName || '默认规格',
          depletionPrice: Number(s.depletionPrice || s.appPrice || s.price || sellMin),
          price: Number(s.price || sellOrig || sellMin),
          productImageUrl: s.productImageUrl || mainImg
        });
      })
    });
  }

  function apiFailToast(label, err) {
    toast(label + '失败：' + (err && err.message ? err.message : '请求异常'));
  }

  function persistPair(rec, isUpdate) {
    savePairedSets();
    if (!HAS_API || !rec) return Promise.resolve(null);
    return API.savePairedSet(rec, !!isUpdate).then(function (res) {
      if (res && Array.isArray(res.pairedSets)) {
        syncPairedSetsFromPayload(res);
        render();
      }
      return res;
    }).catch(function (err) {
      apiFailToast('保存搭配', err);
      return null;
    });
  }
  function removePairApi(id) {
    savePairedSets();
    if (!HAS_API || !id) return;
    API.deletePairedSet(id).catch(function (err) { apiFailToast('删除搭配', err); });
  }
  function bulkApproveApi(ids) {
    savePairedSets();
    if (!HAS_API) return Promise.resolve(null);
    return API.bulkApprovePairedSets(ids).then(function (res) {
      if (res && Array.isArray(res.pairedSets)) {
        syncPairedSetsFromPayload(res);
        render();
      }
      return res;
    }).catch(function (err) {
      apiFailToast('批量审核', err);
      return null;
    });
  }
  function persistModel(rec, isUpdate) {
    saveModels();
    if (!HAS_API || !rec) return;
    API.saveModel(rec, !!isUpdate).then(function (res) {
      if (res && typeof res.photo === 'string' && res.photo !== rec.photo) {
        rec.photo = res.photo;
        saveModels();
        render();
      }
    }).catch(function (err) { apiFailToast('保存模特', err); });
  }
  function removeModelApi(id) {
    saveModels();
    if (!HAS_API || !id) return;
    API.deleteModel(id).catch(function (err) { apiFailToast('删除模特', err); });
  }
  function setExtLibApi(pid, inExt) {
    saveExtLibPids();
    if (!HAS_API) return;
    API.setExtLib(pid, inExt).then(function (res) {
      if (res && res.stats) ST.productStats = Object.assign({}, ST.productStats, res.stats);
      ST.extProdPage.loaded = false;
      if (ST.nav === 'todo' && ST.todoTab === 'extended') fetchExtProductsPage(false, true);
      else render();
    }).catch(function (err) { apiFailToast('更新扩展库', err); });
  }

  function mockTag(isMock, label) {
    if (isMock === false) return '';
    return '<span class="tag tag-gray" title="示例数据">' + esc(label || '示例') + '</span>';
  }
  function hasAnyMockData() {
    if (!HAS_API) return true;
    if (ST.settings && ST.settings.mode !== 'live') return true;
    return D.products.some(function (p) { return p.isMock !== false; }) ||
      ST.pairedSets.some(function (r) { return r.isMock !== false; }) ||
      ST.models.some(function (m) { return m.isMock !== false; });
  }
  function aiScenePill(sceneKey) {
    var cfg = ST.aiConfig || {};
    var sc = cfg.scenes && cfg.scenes[sceneKey];
    var modelName = (sc && sc.model) || cfg.defaultModel || 'gpt-4o-mini';
    var isLive = cfg.mode === 'live' && (!sc || sc.enabled !== false);
    return '<button type="button" class="btn btn-subtle btn-xs" data-act="nav-ai-config" title="点击前往 AI 中转站配置模型">' +
      '<span class="dot-status ' + (isLive ? 'is-ok' : 'is-warn') + '"><i></i>' + esc(modelName) + (isLive ? '' : ' · 规则') + '</span>' +
    '</button>';
  }

  var RAW = window.GG_RAW_DATA || null;
  var GGHT = window.GG_GGHT_RECO || null;
  var NB = window.GG_NANOBOT || null;
  var PTEST = window.GG_PRODUCT_TEST || null;
  var ADAUTO = window.GG_AD_AUTOMATION || null;
  var meta = loadMeta();
  var ST = {
    nav: 'bundles', // 'bundles' | 'todo' | 'products' | 'models' | 'orders' | 'raw' | 'gght-reco' | 'product-test' | 'ad-automation' | 'nanobot' | 'system'
    auditTab: 'approved', // 'approved' | 'pending'
    listViewMode: 'grid', // 'grid' | 'table'
    todoTab: 'main', // 'main' | 'extended'
    prodTab: 'snail', // 'snail' | 'local'
    sysTab: 'users', // 'users' | 'api'
    sysApiSub: 'ai', // 'ai' | 'woniugou'
    rawMenuOpen: true,
    snailProMenuOpen: true,
    sysMenuOpen: true,
    view: 'list', // 'list' | 'pick-main' | 'create'
    detailMainPid: null,
    mode: 'ai', // 'ai' | 'manual'
    editingId: null,
    draftName: '',
    draftSource: 'ai',
    draftStyleLabel: '百搭通勤',
    listFilter: { kw: '', cat: 'all', minPrice: '', maxPrice: '' },
    listPriceOpen: false,
    bundleChecked: {},
    lastCheckedBundleId: null,
    lastCheckedTodoPid: null,
    lastCheckedSnailPid: null,
    lastCheckedLocalPid: null,
    cmdOpen: false,
    cmdQuery: '',
    cmdIdx: 0,
    reviewQueue: null,
    quickEditId: null,
    discountModal: null,
    libFilter: { kw: '', cat: 'all' },
    todoFilter: { kw: '', cat1: 'all', cat2: 'all', cat3: 'all', page: 1, pageSize: 20, checked: {} },
    extFilter: { kw: '', cat1: 'all', cat2: 'all', cat3: 'all', page: 1, pageSize: 20 },
    prodFilter: { kw: '', source: 'all', cat1: 'all', page: 1, pageSize: 20, checked: {} },
    snailFilter: { kw: '', categoryId: 'all', cat1: 'all', status: 'all', page: 1, pageSize: 20, checked: {} },
    snailAddToExt: false,
    snailLastSync: HAS_API ? '已同步' : '演示模式',
    snailLoading: false,
    snailPulled: loadSnailPulled(),
    snailPulledMap: {},
    snailCatalogMode: HAS_API ? 'sample' : 'offline',
    snailTotal: HAS_API ? 0 : SNAIL_MALL_CATALOG.length,
    snailPage: 1,
    snailPageSize: 20,
    wnTestResult: null,
    wnSyncJob: null,
    productStats: { total: 0, woniugouCount: 0, nativeCount: 0, extLibCount: 0, mockCount: 0, legacyCount: 0, pairedSetCount: 0 },
    productCategories: [],
    localProdPage: { items: [], total: 0, page: 1, pageSize: 20, totalPages: 1, loading: false, loaded: false },
    todoProdPage: { items: [], total: 0, page: 1, pageSize: 20, totalPages: 1, loading: false, loaded: false },
    extProdPage: { items: [], total: 0, page: 1, pageSize: 20, totalPages: 1, loading: false, loaded: false },
    settings: {
      mode: 'sample',
      apiBase: 'https://api.woniugg.com',
      defaultApiBase: 'https://api.woniugg.com',
      testApiBase: 'http://219.145.93.10:8180',
      appKey: '',
      hasAppKey: false,
      hasAppSecret: false,
      appSecretPreview: '',
      hasToken: false,
      tokenPreview: '',
      cnyToTwdRate: 4.4
    },
    openApiConfig: {
      enabled: false,
      appKey: 'woniugou_outfit',
      hasAppKey: true,
      hasAppSecret: false,
      appSecretPreview: '',
      publicBaseUrl: '',
      onlyWoniugouDefault: false,
      secretUpdatedAt: '',
      ready: false
    },
    openApiApprovedCount: null,
    openApiSuggestedBase: '',
    openApiNewSecret: '',
    openApiTestAction: 'list',
    openApiTestPid: '',
    openApiTestColor: '',
    openApiTestCode: '',
    openApiTestResult: null,
    openApiDocCache: '',
    aiConfig: {
      enabled: false,
      mode: 'mock',
      baseUrl: 'https://api.openai.com/v1',
      hasApiKey: false,
      apiKeyPreview: '',
      defaultModel: 'gpt-4o-mini',
      defaultImageModel: 'gpt-image-1',
      refImageMode: 'auto',
      timeoutMs: 30000,
      availableModels: [],
      modelCatalog: [],
      modelsByType: { chat: [], image: [], embedding: [], other: [] },
      scenes: {
        batch_pair: { label: '待搭配商品 · AI 一键搭配', desc: '全池分槽海选后由大模型精选组合、命名与风格标签', type: 'chat', model: 'gpt-4o-mini', temperature: 0.7, enabled: true },
        create_plan: { label: '新建套装 · AI 推荐方案', desc: '从全候选池分槽召回 Top 候选后由大模型精排（支持视觉看图重排）', type: 'chat', model: 'gpt-4o-mini', temperature: 0.7, enabled: true },
        outfit_visual_profile: { label: '商品视觉建档 · VLM 增量打标（可选）', desc: '使用视觉大模型识别层级、主色、色温、版型、厚薄与面料（按图哈希缓存去重）', type: 'chat', model: 'gpt-4o-mini', temperature: 0.2, enabled: false },
        model_persona: { label: '模特管理 · AI 生成模特档案', desc: '按受众地区/年龄/职业/兴趣生成模特人设文案', type: 'chat', model: 'gpt-4o-mini', temperature: 0.8, enabled: true },
        outfit_embedding: { label: '全池召回 · 互补向量检索（可选）', desc: '开启后将商品与槽位互补需求向量化，用于万级商品池语义召回', type: 'embedding', model: 'text-embedding-3-small', temperature: null, enabled: false },
        img_flatlay: { label: 'AI 图像 · 生成单品摆拍图', desc: '上传商品真实主图/色图作为参考图，合成为高一致性的平铺/摆拍商品图', type: 'image', model: 'gpt-image-1', temperature: null, enabled: true },
        img_model_look: { label: 'AI 图像 · 生成模特上身图', desc: '上传商品真实主图/色图作为参考图，结合选定模特生成高一致性全身试穿图', type: 'image', model: 'gpt-image-1', temperature: null, enabled: true },
        img_model_photo: { label: '模特管理 · AI 生成模特头像', desc: '按人口统计与身材条件生成模特形象照片', type: 'image', model: 'gpt-image-1', temperature: null, enabled: true }
      }
    },
    aiTestResult: null,
    aiSceneTestMap: {},
    aiCatalogTab: 'chat',
    aiCatalogKw: '',
    aiCustomModelFields: {},
    aiDraftApiKey: '',
    regenPairImgId: null,
    renamingPairId: null,
    regenComboLoading: false,
    dictionaries: { organizes: [], category_tree: [], scopes: [], dpa_groups: [], purchase_groups: [] },
    dictSyncedAt: '',
    syncLogs: [],
    currentUser: HAS_API ? null : { id: 1, username: 'admin', displayName: '超级管理员', role: 'admin' },
    adminUsers: HAS_API ? [] : [
      { id: 1, username: 'admin', displayName: '超级管理员', role: 'admin', status: 'active', remark: '系统默认初始化账号（离线演示）', lastLoginAt: '当前会话', createdAt: '2026-12-26 10:00', updatedAt: '2026-12-26 10:00', activeSessions: 1 },
      { id: 2, username: 'ops_lin', displayName: '林运营', role: 'operator', status: 'active', remark: '女装搭配审核与商品拉取（离线演示）', lastLoginAt: '昨天 18:20', createdAt: '2026-12-27 09:30', updatedAt: '2026-12-27 09:30', activeSessions: 0 }
    ],
    adminUsersLoading: false,
    canManageUsers: true,
    userFilter: { kw: '', role: 'all', status: 'all' },
    orderSummary: { orderCount: 0, bundleOrderCount: 0, gmv: 0 },
    orders: [],
    ordersLoading: false,
    orderFilter: { kw: '', status: 'all' },
    analytics: null,
    styleProfileStats: null,
    embJob: null,
    visualJob: null,
    profileRebuilding: false,
    dbPath: 'data/ggtj.db',
    modelFilter: { kw: '', region: 'all', gender: 'all', ageGroup: 'all', occupation: 'all', heightRange: 'all', bodyType: 'all', interest: 'all', style: 'all' },
    modelFiltersExpanded: false,
    todoAiScope: 'all', // 'all' | 'list' | 'extended'
    todoAiStrategy: 'balanced', // 'balanced' | 'threePiece' | 'spotOnly' | 'clearanceBoost'
    todoAiImageMode: 'both', // 'both' | 'flatlay' | 'model'
    todoAiSetSize: 3, // 2 | 3 | 4 | 5 pieces per outfit
    todoAiCount: 3, // 1..30 total best-matching sets across selected scope
    todoStylePref: '',
    todoBatchLoading: false,
    todoBatchProgress: null,
    sidebarCollapsed: (function () {
      try {
        var saved = localStorage.getItem('gg_admin_side_collapsed');
        if (saved === '1') return true;
        if (saved === '0') return false;
      } catch (e) {}
      return typeof window !== 'undefined' && window.innerWidth <= 1080 && window.innerWidth > 820;
    })(),
    sidebarManual: (function () {
      try { return localStorage.getItem('gg_admin_side_collapsed') !== null; } catch (e) { return false; }
    })(),
    topMenuOpen: false,
    pairModal: null,
    extLibPids: loadExtLibPids(),
    models: loadModels(),
    pairedSets: loadPairedSets(),
    dirty: false,
    publishedAt: meta.publishedAt || null,
    ai: {
      mainPid: 250151,
      style: 'commute', // commute | street | outdoor | margin
      strategy: 'balanced', // balanced | threePiece | spotOnly | clearanceBoost
      stylePreference: '',
      attrFilter: { season: '', colorTone: '', minPrice: '', maxPrice: '' },
      filterOpen: false,
      scope: 'all', // all | extended
      setSize: 3, // 2 | 3 | 4 | 5
      useVision: false,
      skipSoldOut: true,
      matchPrefSize: true,
      generating: false,
      appliedId: null,
      plans: [],
      plansKey: '',
      plansMode: '',
      plansModel: '',
      plansNotice: '',
      visionUsed: false,
      recallStats: null,
      mainProfile: null
    },
    previewMainPid: 250151,
    previewMainColor: null,
    previewPicks: {},
    previewSlotColors: {},
    bundle: {
      id: B.bundle.id || 'T01',
      name: B.bundle.name || '運動穿搭三件組',
      enabled: B.bundle.enabled !== false,
      rate: typeof B.bundle.rate === 'number' ? B.bundle.rate : 0.8,
      targetMargin: 35,
      maxPerOrder: B.maxPerOrder || 2,
      slots: B.bundle.slots.map(function (s) { return { name: s.name, pool: s.pool.slice() }; })
    },
    justSoldOut: (B.justSoldOut || []).slice(),
    outfitLooks: sanitizeOutfitLooksMap(B.outfitLooks || {})
  };

  function hydrateFromBootstrap(boot) {
    if (!boot) return;
    ST.dbPath = boot.dbPath || ST.dbPath;
    if (boot.user) {
      ST.currentUser = boot.user;
      ST.canManageUsers = !boot.user.role || boot.user.role === 'admin';
    }
    if (Array.isArray(boot.adminUsers)) ST.adminUsers = boot.adminUsers;
    if (boot.orderSummary) ST.orderSummary = boot.orderSummary;
    if (Array.isArray(boot.rawDatasets) && RAW) RAW.setDatasets(boot.rawDatasets);
    if (boot.gghtRecoSummary && GGHT) GGHT.setInitialSummary(boot.gghtRecoSummary);
    if (boot.nanobotSummary && NB) NB.setInitialSummary(boot.nanobotSummary);
    if (boot.productTestSummary && PTEST) PTEST.setInitialSummary(boot.productTestSummary);
    if (boot.adAutomationSummary && ADAUTO) ADAUTO.setInitialSummary(boot.adAutomationSummary);
    if (boot.settings) ST.settings = boot.settings;
    if (boot.aiConfig) {
      var prevScenes = ST.aiConfig && ST.aiConfig.scenes ? ST.aiConfig.scenes : {};
      ST.aiConfig = boot.aiConfig;
      if (!ST.aiConfig.scenes || !Object.keys(ST.aiConfig.scenes).length) ST.aiConfig.scenes = prevScenes;
    }
    if (boot.openApiConfig) {
      ST.openApiConfig = Object.assign({}, ST.openApiConfig, boot.openApiConfig);
    }
    if (boot.dictionaries) ST.dictionaries = boot.dictionaries;
    if (boot.dictSyncedAt) ST.dictSyncedAt = boot.dictSyncedAt;
    if (Array.isArray(boot.syncLogs)) ST.syncLogs = boot.syncLogs;
    if (boot.publishedAt != null) ST.publishedAt = boot.publishedAt;
    if (boot.productStats) ST.productStats = Object.assign({}, ST.productStats, boot.productStats);
    if (boot.styleProfileStats) ST.styleProfileStats = boot.styleProfileStats;
    if (Array.isArray(boot.productCategories)) ST.productCategories = boot.productCategories.slice();
    if (boot.woniugouSyncJob) {
      ST.wnSyncJob = boot.woniugouSyncJob;
      if (ST.wnSyncJob.status === 'running') startWnSyncPolling();
    }
    if (boot.embeddingJob) {
      ST.embJob = boot.embeddingJob;
      if (ST.embJob.status === 'running') startEmbJobPolling();
    }
    if (boot.visualProfileJob) {
      ST.visualJob = boot.visualProfileJob;
      if (ST.visualJob.status === 'running') startVisualJobPolling();
    }

    if (HAS_API && Array.isArray(boot.woniugouSamples)) {
      var sampleArr = boot.woniugouSamples.map(normalizeWoniugouForUi).filter(Boolean);
      SNAIL_MALL_CATALOG = sampleArr;
      SNAIL_MALL_MAP = {};
      sampleArr.forEach(function (it) { SNAIL_MALL_MAP[it.id] = it; });
      ST.snailTotal = sampleArr.length;
    }

    if (Array.isArray(boot.products)) {
      var list = [];
      var pulled = [];
      ST.snailPulledMap = {};
      if (HAS_API) PM = {};
      boot.products.forEach(function (bp) {
        var item = cacheProductItem(bp);
        if (!item) return;
        list.push(item);
        if (bp.source === 'woniugou') {
          var pAt = (bp.pulledAt || '').slice(0, 16).replace('T', ' ') || '已入库';
          pulled.push({ id: item.id, pulledAt: pAt });
          ST.snailPulledMap[item.id] = pAt;
          if (!SNAIL_MALL_MAP[item.id]) SNAIL_MALL_MAP[item.id] = item;
        }
      });
      D.products = list;
      ST.snailPulled = pulled;
      if (ST.productStats.total == null) ST.productStats.total = list.length;
      if (!PM[ST.ai.mainPid]) ST.ai.mainPid = list.length ? list[0].id : 0;
      if (!PM[ST.previewMainPid]) ST.previewMainPid = list.length ? list[0].id : 0;
      ST.localProdPage.loaded = false;
      ST.todoProdPage.loaded = false;
      ST.extProdPage.loaded = false;
    }

    if (Array.isArray(boot.extLibPids)) ST.extLibPids = boot.extLibPids.slice();
    if (Array.isArray(boot.pairedSets)) {
      ST.pairedSets = boot.pairedSets.map(function (r) {
        return Object.assign({}, r, {
          modelLookUrl: sanitizeLookUrl(r.modelLookUrl),
          flatlayUrl: sanitizeLookUrl(r.flatlayUrl)
        });
      });
    }
    if (Array.isArray(boot.models)) {
      ST.models = boot.models.map(function (m) {
        return Object.assign({}, m, { photo: sanitizeLookUrl(m.photo) });
      });
    }

    if (boot.bundleCfg && boot.bundleCfg.bundle) {
      var bc = boot.bundleCfg;
      ST.bundle = {
        id: bc.bundle.id || ST.bundle.id || 'T01',
        name: bc.bundle.name || ST.bundle.name,
        enabled: bc.bundle.enabled !== false,
        rate: typeof bc.bundle.rate === 'number' ? bc.bundle.rate : ST.bundle.rate,
        targetMargin: ST.bundle.targetMargin || 35,
        maxPerOrder: typeof bc.maxPerOrder === 'number' ? bc.maxPerOrder : ST.bundle.maxPerOrder,
        slots: Array.isArray(bc.bundle.slots) ? bc.bundle.slots.map(function (s) { return { name: s.name, pool: (s.pool || []).slice() }; }) : ST.bundle.slots
      };
      if (Array.isArray(bc.justSoldOut)) ST.justSoldOut = bc.justSoldOut.slice();
      if (bc.outfitLooks && typeof bc.outfitLooks === 'object') ST.outfitLooks = sanitizeOutfitLooksMap(bc.outfitLooks);
    }
  }

  function cacheProductItem(bp) {
    if (!bp || bp.id == null) return null;
    var isWn = bp.source === 'woniugou';
    var item = isWn ? normalizeWoniugouForUi(bp) : Object.assign({}, bp, {
      source: bp.source || 'native',
      sourceMall: '',
      costTwd: bp.costTwd,
      inExtLib: !!bp.inExtLib,
      isMock: bp.isMock !== false
    });
    if (!item) return null;
    item._fullLoaded = bp._fullLoaded !== false;
    var prev = PM[item.id];
    if (prev && prev._fullLoaded && !item._fullLoaded) {
      item = Object.assign({}, prev, {
        minPrice: item.minPrice,
        maxPrice: item.maxPrice,
        originalPrice: item.originalPrice,
        inExtLib: item.inExtLib,
        updatedAt: item.updatedAt,
        _fullLoaded: true
      });
    }
    PM[item.id] = item;
    if (B.categories) B.categories[item.id] = (item.catPath && item.catPath[0]) || B.categories[item.id] || '其他';
    if (B.brands) B.brands[item.id] = item.brand || B.brands[item.id] || '逛逛自營';
    if (Array.isArray(item.catPath) && item.catPath.length) CAT_TREE_MAP[item.id] = item.catPath.slice();
    if (item.costTwd != null) COST_MAP[item.id] = item.costTwd;
    if (isWn) {
      var pAt = (bp.pulledAt || '').slice(0, 16).replace('T', ' ') || '已入库';
      ST.snailPulledMap[item.id] = pAt;
    }
    return item;
  }

  var __pairedSetsRefreshSeq = 0;
  function syncPairedSetsFromPayload(res, keepSeq) {
    if (!res) return false;
    var refList = Array.isArray(res.referencedProducts)
      ? res.referencedProducts
      : (Array.isArray(res.products) ? res.products : []);
    if (refList.length) {
      var existingIds = {};
      D.products.forEach(function (p) { if (p) existingIds[p.id] = true; });
      refList.forEach(function (bp) {
        var item = cacheProductItem(bp);
        if (item && !existingIds[item.id]) {
          existingIds[item.id] = true;
          D.products.push(item);
        }
      });
    }
    if (Array.isArray(res.pairedSets)) {
      if (!keepSeq) __pairedSetsRefreshSeq++;
      ST.pairedSets = res.pairedSets.map(function (r) {
        return Object.assign({}, r, {
          modelLookUrl: sanitizeLookUrl(r.modelLookUrl),
          flatlayUrl: sanitizeLookUrl(r.flatlayUrl)
        });
      });
      if (!HAS_API) savePairedSets();
      return true;
    }
    return false;
  }

  function refreshPairedSetsFromServer(opts) {
    if (!HAS_API || !API || typeof API.listPairedSets !== 'function') return Promise.resolve(false);
    var o = opts || {};
    var seq = ++__pairedSetsRefreshSeq;
    return API.listPairedSets().then(function (res) {
      if (seq !== __pairedSetsRefreshSeq) return false;
      var changed = syncPairedSetsFromPayload(res, true);
      if (changed && !o.silent) render();
      return changed;
    }).catch(function () {
      return false;
    });
  }

  function localProductTotalCount() {
    if (HAS_API && ST.productStats && ST.productStats.total != null) return Number(ST.productStats.total) || 0;
    return D.products.length;
  }
  function extLibTotalCount() {
    if (HAS_API && ST.productStats && ST.productStats.extLibCount != null) {
      return Number(ST.productStats.extLibCount) || 0;
    }
    return ST.extLibPids.length;
  }

  function countPairedSetsReferencingPids(pids) {
    var set = {};
    (pids || []).forEach(function (id) {
      var n = Number(id);
      if (n > 0) set[n] = true;
    });
    return (ST.pairedSets || []).filter(function (r) {
      if (!r) return false;
      if (set[Number(r.mainPid)]) return true;
      var mp = Array.isArray(r.matchPids) ? r.matchPids : [];
      return mp.some(function (id) { return !!set[Number(id)]; });
    }).length;
  }

  function applyProductDeletionResult(res, removedIds) {
    var rmSet = {};
    var delPids = (res && Array.isArray(res.deletedProductIds))
      ? res.deletedProductIds
      : (Array.isArray(removedIds) ? removedIds : []);
    delPids.forEach(function (id) {
      var n = Number(id);
      if (!n) return;
      rmSet[n] = true;
      delete PM[n];
      delete ST.snailPulledMap[n];
      if (SNAIL_MALL_MAP[n]) SNAIL_MALL_MAP[n].isPulled = false;
    });
    D.products = D.products.filter(function (p) { return !rmSet[Number(p.id)]; });
    ST.snailPulled = ST.snailPulled.filter(function (r) { return !rmSet[Number(r.id)]; });
    if (res && Array.isArray(res.extLibPids)) ST.extLibPids = res.extLibPids.slice();
    else ST.extLibPids = ST.extLibPids.filter(function (id) { return !rmSet[Number(id)]; });
    if (res && res.stats) ST.productStats = Object.assign({}, ST.productStats, res.stats);
    if (res && Array.isArray(res.categories)) ST.productCategories = res.categories.slice();
    if (res && Array.isArray(res.pairedSets)) {
      syncPairedSetsFromPayload(res);
    } else if (delPids.length) {
      ST.pairedSets = ST.pairedSets.filter(function (r) {
        if (!r) return false;
        if (rmSet[Number(r.mainPid)]) return false;
        var mp = Array.isArray(r.matchPids) ? r.matchPids : [];
        return !mp.some(function (id) { return !!rmSet[Number(id)]; });
      });
    }
    if (res && res.bundleCfg && res.bundleCfg.bundle) {
      var bc = res.bundleCfg;
      ST.bundle.slots = Array.isArray(bc.bundle.slots)
        ? bc.bundle.slots.map(function (s) { return { name: s.name, pool: (s.pool || []).slice() }; })
        : [];
      if (Array.isArray(bc.justSoldOut)) ST.justSoldOut = bc.justSoldOut.slice();
      if (bc.outfitLooks && typeof bc.outfitLooks === 'object') ST.outfitLooks = sanitizeOutfitLooksMap(bc.outfitLooks);
    }
    if (ST.prodFilter && ST.prodFilter.checked) {
      delPids.forEach(function (id) { delete ST.prodFilter.checked[id]; });
      if (res && (res.mode === 'all' || res.mode === 'legacy' || res.mode === 'native')) {
        ST.prodFilter.checked = {};
      }
    }
    if (ST.todoFilter && ST.todoFilter.checked) {
      delPids.forEach(function (id) { delete ST.todoFilter.checked[id]; });
    }
    if (!PM[ST.ai.mainPid]) ST.ai.mainPid = D.products.length ? D.products[0].id : 0;
    if (!PM[ST.previewMainPid]) ST.previewMainPid = D.products.length ? D.products[0].id : 0;
    ST.localProdPage.loaded = false;
    ST.todoProdPage.loaded = false;
    ST.extProdPage.loaded = false;
  }

  function isSnailPulled(pid) {
    if (ST.snailPulledMap && ST.snailPulledMap[pid]) return true;
    var sItem = SNAIL_MALL_MAP[pid];
    if (sItem && sItem.isPulled) return true;
    return ST.snailPulled.some(function (rec) { return rec.id === pid; });
  }
  function snailPulledRec(pid) {
    if (ST.snailPulledMap && ST.snailPulledMap[pid]) return { id: pid, pulledAt: ST.snailPulledMap[pid] };
    var sItem = SNAIL_MALL_MAP[pid];
    if (sItem && sItem.isPulled) return { id: pid, pulledAt: (sItem.pulledAt || '').slice(0, 16).replace('T', ' ') || '已入库' };
    return ST.snailPulled.filter(function (rec) { return rec.id === pid; })[0] || null;
  }

  function renderPreservingFocus(inputId) {
    var active = document.activeElement;
    var keep = active && inputId && active.id === inputId;
    var sStart = null, sEnd = null;
    if (keep) {
      try { sStart = active.selectionStart; sEnd = active.selectionEnd; } catch (e) {}
    }
    render();
    if (keep) {
      var next = document.getElementById(inputId);
      if (next) {
        next.focus();
        if (sStart != null && sEnd != null) {
          try { next.setSelectionRange(sStart, sEnd); } catch (e) {}
        }
      }
    }
  }

  var localProdReqSeq = 0;
  function fetchLocalProductsPage(resetPage, silent) {
    if (!HAS_API) return;
    var f = ST.prodFilter;
    if (resetPage) f.page = 1;
    var page = Math.max(1, Number(f.page) || 1);
    var pageSize = Math.max(10, Math.min(100, Number(f.pageSize) || 20));
    var seq = ++localProdReqSeq;
    ST.localProdPage.loading = true;
    if (!silent) renderPreservingFocus('prod_kw');
    API.listLocalProducts({
      page: page,
      pageSize: pageSize,
      source: 'all',
      cat1: f.cat1 || 'all',
      kw: (f.kw || '').trim()
    }).then(function (res) {
      if (seq !== localProdReqSeq) return;
      var items = (res && Array.isArray(res.items) ? res.items : []).map(cacheProductItem).filter(Boolean);
      ST.localProdPage = {
        items: items,
        total: Number(res && res.total) || 0,
        page: Number(res && res.page) || page,
        pageSize: Number(res && res.pageSize) || pageSize,
        totalPages: Number(res && res.totalPages) || 1,
        loading: false,
        loaded: true
      };
      f.page = ST.localProdPage.page;
      f.pageSize = ST.localProdPage.pageSize;
      if (res && res.stats) ST.productStats = Object.assign({}, ST.productStats, res.stats);
      if (res && Array.isArray(res.categories)) ST.productCategories = res.categories;
      renderPreservingFocus('prod_kw');
    }).catch(function (err) {
      if (seq !== localProdReqSeq) return;
      ST.localProdPage.loading = false;
      renderPreservingFocus('prod_kw');
      if (!silent) apiFailToast('加载已导入商品', err);
    });
  }

  var todoProdReqSeq = 0;
  function fetchTodoProductsPage(resetPage, silent) {
    if (!HAS_API) return;
    var f = ST.todoFilter;
    if (resetPage) f.page = 1;
    var page = Math.max(1, Number(f.page) || 1);
    var pageSize = Math.max(10, Math.min(100, Number(f.pageSize) || 20));
    var seq = ++todoProdReqSeq;
    ST.todoProdPage.loading = true;
    if (!silent) renderPreservingFocus('todo_kw');
    API.listLocalProducts({
      page: page,
      pageSize: pageSize,
      cat1: f.cat1 || 'all',
      cat2: f.cat2 || 'all',
      cat3: f.cat3 || 'all',
      kw: (f.kw || '').trim()
    }).then(function (res) {
      if (seq !== todoProdReqSeq) return;
      var items = (res && Array.isArray(res.items) ? res.items : []).map(cacheProductItem).filter(Boolean);
      ST.todoProdPage = {
        items: items,
        total: Number(res && res.total) || 0,
        page: Number(res && res.page) || page,
        pageSize: Number(res && res.pageSize) || pageSize,
        totalPages: Number(res && res.totalPages) || 1,
        loading: false,
        loaded: true
      };
      f.page = ST.todoProdPage.page;
      f.pageSize = ST.todoProdPage.pageSize;
      if (res && res.stats) ST.productStats = Object.assign({}, ST.productStats, res.stats);
      if (res && Array.isArray(res.categories)) ST.productCategories = res.categories;
      renderPreservingFocus('todo_kw');
    }).catch(function (err) {
      if (seq !== todoProdReqSeq) return;
      ST.todoProdPage.loading = false;
      renderPreservingFocus('todo_kw');
      if (!silent) apiFailToast('加载待搭配商品', err);
    });
  }

  var extProdReqSeq = 0;
  function fetchExtProductsPage(resetPage, silent) {
    if (!HAS_API) return;
    var f = ST.extFilter;
    if (resetPage) f.page = 1;
    var page = Math.max(1, Number(f.page) || 1);
    var pageSize = Math.max(10, Math.min(100, Number(f.pageSize) || 20));
    var seq = ++extProdReqSeq;
    ST.extProdPage.loading = true;
    if (!silent) renderPreservingFocus('ext_kw');
    API.listLocalProducts({
      page: page,
      pageSize: pageSize,
      inExtLib: 1,
      cat1: f.cat1 || 'all',
      cat2: f.cat2 || 'all',
      cat3: f.cat3 || 'all',
      kw: (f.kw || '').trim()
    }).then(function (res) {
      if (seq !== extProdReqSeq) return;
      var items = (res && Array.isArray(res.items) ? res.items : []).map(cacheProductItem).filter(Boolean);
      ST.extProdPage = {
        items: items,
        total: Number(res && res.total) || 0,
        page: Number(res && res.page) || page,
        pageSize: Number(res && res.pageSize) || pageSize,
        totalPages: Number(res && res.totalPages) || 1,
        loading: false,
        loaded: true
      };
      f.page = ST.extProdPage.page;
      f.pageSize = ST.extProdPage.pageSize;
      if (res && res.stats) ST.productStats = Object.assign({}, ST.productStats, res.stats);
      if (res && Array.isArray(res.categories)) ST.productCategories = res.categories;
      renderPreservingFocus('ext_kw');
    }).catch(function (err) {
      if (seq !== extProdReqSeq) return;
      ST.extProdPage.loading = false;
      renderPreservingFocus('ext_kw');
      if (!silent) apiFailToast('加载扩展搭配库', err);
    });
  }

  /* ---------- 蜗牛购一键全量 / 按分类同步轮询与弹窗 ---------- */
  var wnSyncPollTimer = null;
  function stopWnSyncPolling() {
    if (wnSyncPollTimer) { clearInterval(wnSyncPollTimer); wnSyncPollTimer = null; }
  }
  function startWnSyncPolling() {
    stopWnSyncPolling();
    if (!HAS_API) return;
    wnSyncPollTimer = setInterval(function () {
      API.getWoniugouSyncStatus().then(function (res) {
        if (!res) return;
        if (res.productStats) ST.productStats = Object.assign({}, ST.productStats, res.productStats);
        if (Array.isArray(res.productCategories)) ST.productCategories = res.productCategories;
        var prevStatus = ST.wnSyncJob && ST.wnSyncJob.status;
        ST.wnSyncJob = res.job || null;
        if (!ST.wnSyncJob || ST.wnSyncJob.status !== 'running') {
          stopWnSyncPolling();
          ST.localProdPage.loaded = false;
          ST.todoProdPage.loaded = false;
          ST.extProdPage.loaded = false;
          if (ST.nav === 'products' && ST.prodTab === 'snail') refreshWoniugouCatalog(true, false);
          else if (ST.nav === 'products' && ST.prodTab === 'local') fetchLocalProductsPage(false, true);
          else if (ST.nav === 'todo') {
            if (ST.todoTab === 'extended') fetchExtProductsPage(false, true);
            else fetchTodoProductsPage(false, true);
          }
          if (prevStatus === 'running' && ST.wnSyncJob) {
            var j = ST.wnSyncJob;
            var msg = j.status === 'completed'
              ? ('全量同步完成：已写入 SQLite ' + money(j.savedCount) + ' 款商品（本地库共 ' + money(localProductTotalCount()) + ' 款）')
              : (j.status === 'cancelled'
                ? ('已停止同步：已保留已写入 SQLite 的 ' + money(j.savedCount) + ' 款商品')
                : ('同步异常中止：已写入 ' + money(j.savedCount) + ' 款 · ' + (j.lastError || '请查看同步日志')));
            toast(msg, {
              actionText: '查看本地库 →',
              onAction: function () {
                ST.nav = 'products';
                ST.prodTab = 'local';
                render();
                fetchLocalProductsPage(true, false);
              }
            });
          }
        }
        if (ST.nav === 'products') render();
      }).catch(function () {});
    }, 1200);
  }

  /* ---------- 后台商品向量补建轮询与控制 ---------- */
  var embJobPollTimer = null;
  function stopEmbJobPolling() {
    if (embJobPollTimer) { clearInterval(embJobPollTimer); embJobPollTimer = null; }
  }
  function startEmbJobPolling() {
    stopEmbJobPolling();
    if (!HAS_API) return;
    embJobPollTimer = setInterval(function () {
      API.getEmbeddingIndexStatus().then(function (res) {
        if (!res) return;
        if (res.stats) ST.styleProfileStats = res.stats;
        var prevStatus = ST.embJob && ST.embJob.status;
        ST.embJob = res.job || null;
        if (!ST.embJob || ST.embJob.status !== 'running') {
          stopEmbJobPolling();
          if (prevStatus === 'running' && ST.embJob) {
            var j = ST.embJob;
            var modeZh = j.mode === 'live' ? '外部 AI 向量' : '本地语义向量';
            var msg = j.status === 'completed'
              ? ('商品向量补建完成（' + modeZh + '）：新增/更新 ' + money(j.indexedCount) + ' 款')
              : (j.status === 'cancelled'
                ? ('已停止向量补建：已完成 ' + money(j.indexedCount) + ' 款')
                : ('向量补建中止：已完成 ' + money(j.indexedCount) + ' 款 · ' + (j.lastError || '请检查模型配置')));
            toast(msg);
          }
        }
        if (ST.nav === 'system' || ST.nav === 'bundles') render();
      }).catch(function () {});
    }, 1500);
  }
  function triggerEmbIndexJob(opts) {
    if (!HAS_API) { toast('离线模式不支持后台向量索引'); return; }
    API.startEmbeddingIndex(opts || {}).then(function (res) {
      if (res && res.stats) ST.styleProfileStats = res.stats;
      if (res && res.job) ST.embJob = res.job;
      if (ST.embJob && ST.embJob.status === 'running') {
        startEmbJobPolling();
        var modeZh = ST.embJob.mode === 'live' ? ('外部 AI · ' + ST.embJob.model) : ('本地语义 · ' + ST.embJob.model);
        toast('已启动后台向量补建（' + modeZh + '，待处理 ' + money(ST.embJob.totalTarget) + ' 款）');
      } else {
        toast('全库穿戴商品已完成向量索引，无需重复构建');
      }
      render();
    }).catch(function (err) {
      apiFailToast('启动向量补建', err);
    });
  }

  /* ---------- 后台 VLM 视觉建档（3 并发增量）轮询与控制 ---------- */
  var visualJobPollTimer = null;
  function stopVisualJobPolling() {
    if (visualJobPollTimer) { clearInterval(visualJobPollTimer); visualJobPollTimer = null; }
  }
  function startVisualJobPolling() {
    stopVisualJobPolling();
    if (!HAS_API) return;
    visualJobPollTimer = setInterval(function () {
      API.getVisualProfilesStatus().then(function (res) {
        if (!res) return;
        if (res.stats) ST.styleProfileStats = res.stats;
        var prevStatus = ST.visualJob && ST.visualJob.status;
        ST.visualJob = res.job || null;
        if (!ST.visualJob || ST.visualJob.status !== 'running') {
          stopVisualJobPolling();
          if (prevStatus === 'running' && ST.visualJob) {
            var vj = ST.visualJob;
            toast(vj.status === 'completed'
              ? ('VLM 视觉建档完成：新增 ' + money(vj.liveCount) + ' 款，缓存跳过 ' + money(vj.cachedCount) + ' 款')
              : ('VLM 视觉建档已结束（' + vj.status + '）：完成 ' + money(vj.liveCount) + ' 款'));
          }
        }
        if (ST.nav === 'system') render();
      }).catch(function () {});
    }, 1800);
  }
  function triggerVisualProfileJob(opts) {
    if (!HAS_API) { toast('离线模式不支持 VLM 视觉建档'); return; }
    API.startVisualProfiles(opts || { limit: 20 }).then(function (res) {
      if (res && res.stats) ST.styleProfileStats = res.stats;
      if (res && res.job) ST.visualJob = res.job;
      if (ST.visualJob && ST.visualJob.status === 'running') {
        startVisualJobPolling();
        toast('已启动后台 VLM 视觉建档（3 并发增量，本次 ' + money(ST.visualJob.totalTarget) + ' 款）');
      } else {
        toast('待视觉建档商品已全部完成缓存');
      }
      render();
    }).catch(function (err) {
      apiFailToast('启动 VLM 视觉建档', err);
    });
  }

  function buildCurrentSnailScopeQuery() {
    var f = ST.snailFilter || {};
    var query = {};
    var parts = [];
    if (f.categoryId && f.categoryId !== 'all') {
      query.categoryId = f.categoryId;
      var flat = flattenCategoryOptions((ST.dictionaries && ST.dictionaries.category_tree) || []);
      var hit = flat.filter(function (c) { return String(c.id) === String(f.categoryId); })[0];
      parts.push('分类：' + (hit ? hit.name : ('#' + f.categoryId)));
    }
    var kw = (f.kw || '').trim();
    if (kw) {
      if (/^(?:outer|ext):/i.test(kw)) {
        query.outerProductId = kw.replace(/^(?:outer|ext):/i, '').trim();
        parts.push('外部ID：' + query.outerProductId);
      } else if (/^[\d,\s，;；]+$/.test(kw)) {
        var idTokens = kw.split(/[\s,，;；]+/).filter(Boolean);
        if (idTokens.length) {
          query.productId = idTokens.join(',');
          parts.push('指定ID (' + idTokens.length + '个)');
        }
      } else if (/^[a-zA-Z0-9_-]{12,}$/.test(kw)) {
        query.outerProductId = kw;
        parts.push('外部ID：' + kw);
      } else {
        query.title = kw;
        parts.push('标题含「' + kw + '」');
      }
    }
    return {
      query: query,
      scopeLabel: parts.length ? parts.join(' · ') : '全部线上商品',
      hasFilter: parts.length > 0
    };
  }

  function renderWnSyncJobPanel() {
    var j = ST.wnSyncJob;
    if (!j) return '';
    var isRun = j.status === 'running';
    var isOk = j.status === 'completed';
    var isErr = j.status === 'error';
    var targetTotal = j.maxPages > 0 && j.totalRemote > 0
      ? Math.min(j.totalRemote, j.maxPages * (j.pageSize || 100))
      : (j.totalRemote || j.fetchedCount || 0);
    var pct = isOk
      ? 100
      : (j.totalPages > 0
        ? Math.min(99, Math.max(4, Math.round((j.currentPage / j.totalPages) * 100)))
        : (isRun ? 8 : 0));
    var statusDot = isRun
      ? '<span class="dot-status is-pink"><i></i>后台同步中</span>'
      : (isOk
        ? '<span class="dot-status is-ok"><i></i>同步完成</span>'
        : (isErr
          ? '<span class="dot-status is-danger"><i></i>同步中止</span>'
          : '<span class="dot-status is-warn"><i></i>已手动停止</span>'));
    var panelCls = isRun ? ' is-running' : (isOk ? ' is-ok' : (isErr ? ' is-err' : ''));
    return '<div class="wn-sync-panel' + panelCls + '" id="wn_sync_panel">' +
      '<div class="wn-sync-hd">' +
        '<div class="wn-sync-hd-l">' +
          statusDot +
          '<b>' + esc(j.scopeLabel || '全量同步') + '</b>' +
          '<span class="pg-m tnum">已入库 <b>' + money(j.savedCount || 0) + '</b>' + (targetTotal ? (' / ' + money(targetTotal)) : '') + ' 款 · 第 ' + (j.currentPage || 0) + '/' + (j.totalPages || '?') + ' 页（' + pct + '%）</span>' +
        '</div>' +
        '<div class="wn-sync-hd-r">' +
          (isRun
            ? '<button type="button" class="btn btn-danger btn-xs" data-act="wn-sync-cancel">停止同步</button>'
            : ((ST.nav === 'products' && ST.prodTab === 'local')
                ? ''
                : '<button type="button" class="btn btn-primary btn-xs" data-act="switch-prod-tab" data-v="local">查看已导入商品 (' + money(localProductTotalCount()) + ') →</button>') +
              '<button type="button" class="btn btn-ghost btn-xs" data-act="wn-sync-dismiss">收起</button>') +
        '</div>' +
      '</div>' +
      '<div class="wn-sync-track"><div class="wn-sync-fill" style="width:' + pct + '%"></div></div>' +
      '<div class="wn-sync-meta tnum">' +
        '<span>模式：' + (j.mode === 'live' ? '实时 HMAC 接口（100 条/页 · 事务批量入库）' : '样本调试模式') + (j.failedPages ? (' · 失败页 ' + j.failedPages) : '') + '</span>' +
        '<span>' + (j.lastError ? ('提示：' + esc(j.lastError)) : ('已导入共 ' + money(localProductTotalCount()) + ' 款（分页按需加载，不卡顿）')) + '</span>' +
      '</div>' +
    '</div>';
  }

  function openWnSyncAllModal() {
    if (ST.wnSyncJob && ST.wnSyncJob.status === 'running') {
      toast('后台全量同步正在执行，可在进度条中查看或停止');
      return;
    }
    var scopeInfo = buildCurrentSnailScopeQuery();
    var remoteTotal = HAS_API ? Number(ST.snailTotal || 0) : SNAIL_MALL_CATALOG.length;
    var estPages = Math.max(1, Math.ceil(remoteTotal / 100));
    var estSec = Math.max(2, Math.round(estPages * 0.35));
    var estStr = estSec >= 60 ? ('约 ' + Math.ceil(estSec / 60) + ' 分钟') : ('约 ' + estSec + ' 秒');

    openModal(
      '<div class="modal-hd"><h3>' + ico('download') + ' 一键批量同步蜗牛购商品</h3><button class="modal-close" data-act="close-modal">×</button></div>' +
      '<div class="modal-bd stack" style="gap:12px">' +
        '<div class="confirm-sub">同步范围：<b>' + esc(scopeInfo.scopeLabel) + '</b> · 线上匹配 <b>' + money(remoteTotal) + '</b> 款（按 100 条/页共 <b>' + estPages + '</b> 页，预计耗时 ' + estStr + '）。</div>' +
        '<div class="field">' +
          '<label>本次同步上限</label>' +
          '<select class="sel" id="wn_sync_max_pages">' +
            '<option value="0" selected>全部同步（全部 ' + estPages + ' 页 / ' + money(remoteTotal) + ' 款）</option>' +
            (estPages > 5 ? '<option value="5">仅同步前 500 款（5 页 · 快速试拉）</option>' : '') +
            (estPages > 20 ? '<option value="20">仅同步前 2,000 款（20 页）</option>' : '') +
            (estPages > 50 ? '<option value="50">仅同步前 5,000 款（50 页）</option>' : '') +
          '</select>' +
          '<div class="hint">服务端已启用 SQLite 事务批量写入、前后台服务端分页与详情按需加载，全量同步后页面仍可流畅打开。</div>' +
        '</div>' +
        '<div class="pg-m">同步在后台异步运行，期间可随时切换其他后台页面或点击「停止同步」（已写入的数据会自动保留）。</div>' +
      '</div>' +
      '<div class="modal-ft">' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="close-modal">取消</button>' +
        '<button type="button" class="btn btn-primary btn-sm" data-act="wn-sync-start">' + ico('download', 'sm') + ' 开始后台同步</button>' +
      '</div>',
      { wide: false }
    );
  }
  function syncPulledProductsIntoCatalog() {
    if (HAS_API) return;
    var combined = NATIVE_PRODUCTS.slice();
    var seen = {};
    combined.forEach(function (p) { seen[p.id] = true; });
    ST.snailPulled.forEach(function (rec) {
      var item = SNAIL_MALL_MAP[rec.id];
      if (!item || seen[item.id]) return;
      seen[item.id] = true;
      var prod = {
        id: item.id,
        title: item.title,
        minPrice: item.minPrice,
        maxPrice: item.maxPrice,
        originalPrice: item.originalPrice,
        productImageUrl: item.productImageUrl,
        carouselImages: (item.carouselImages || []).slice(),
        productSkus: clone(item.productSkus),
        sourceMall: '蜗牛购商城',
        snailCode: item.snailCode,
        channel: item.channel,
        pulledAt: rec.pulledAt || '刚刚'
      };
      combined.push(prod);
      if (B.categories) B.categories[item.id] = item.catPath[0];
      if (B.brands) B.brands[item.id] = item.brand;
      CAT_TREE_MAP[item.id] = item.catPath.slice();
      COST_MAP[item.id] = item.cost;
    });
    D.products = combined;
    PM = {};
    D.products.forEach(function (p) { PM[p.id] = p; });
  }
  function countCategoryNodes(tree) {
    var total = 0;
    (Array.isArray(tree) ? tree : []).forEach(function (n) {
      if (!n) return;
      total += 1;
      var kids = Array.isArray(n.children) ? n.children : (Array.isArray(n.adminCategories) ? n.adminCategories : []);
      total += countCategoryNodes(kids);
    });
    return total;
  }
  function flattenCategoryOptions(tree, depth, out) {
    var list = out || [];
    var lv = depth || 0;
    (Array.isArray(tree) ? tree : []).forEach(function (n) {
      if (!n || n.id == null) return;
      var prefix = lv === 0 ? '' : (lv === 1 ? '　└ ' : '　　└ ');
      list.push({
        id: Number(n.id),
        name: String(n.name || ('分类 #' + n.id)),
        label: prefix + String(n.name || ('分类 #' + n.id)) + ' (' + n.id + ')',
        level: Number(n.level) || (lv + 1)
      });
      var kids = Array.isArray(n.children) ? n.children : (Array.isArray(n.adminCategories) ? n.adminCategories : []);
      if (kids.length) flattenCategoryOptions(kids, lv + 1, list);
    });
    return list;
  }
  function collectDescendantCatIds(tree, targetId) {
    var tid = Number(targetId);
    var out = {};
    if (!tid) return out;
    function addAll(node) {
      if (!node || node.id == null) return;
      out[Number(node.id)] = true;
      var kids = Array.isArray(node.children) ? node.children : (Array.isArray(node.adminCategories) ? node.adminCategories : []);
      kids.forEach(addAll);
    }
    function walk(nodes) {
      (Array.isArray(nodes) ? nodes : []).forEach(function (n) {
        if (!n) return;
        if (Number(n.id) === tid) { addAll(n); return; }
        var kids = Array.isArray(n.children) ? n.children : (Array.isArray(n.adminCategories) ? n.adminCategories : []);
        if (kids.length) walk(kids);
      });
    }
    walk(tree);
    out[tid] = true;
    return out;
  }

  var snailReqSeq = 0;
  function refreshWoniugouCatalog(silent, resetPage) {
    if (!HAS_API) {
      ST.snailLastSync = nowTimeLabel();
      if (!silent) { render(); toast('当前为离线演示模式，显示内置样本'); }
      return;
    }
    var f = ST.snailFilter || {};
    if (resetPage) f.page = 1;
    var reqPage = Math.max(1, Number(f.page) || 1);
    var reqSize = Math.max(1, Math.min(100, Number(f.pageSize) || 20));
    var query = { page: reqPage, pageSize: reqSize };
    if (f.categoryId && f.categoryId !== 'all') query.categoryId = f.categoryId;
    var kw = (f.kw || '').trim();
    if (kw) {
      if (/^(?:outer|ext):/i.test(kw)) {
        query.outerProductId = kw.replace(/^(?:outer|ext):/i, '').trim();
      } else if (/^[\d,\s，;；]+$/.test(kw)) {
        var idTokens = kw.split(/[\s,，;；]+/).filter(Boolean);
        if (idTokens.length) query.productId = idTokens.join(',');
      } else if (/^[a-zA-Z0-9_-]{12,}$/.test(kw)) {
        query.outerProductId = kw;
      } else {
        query.title = kw;
      }
    }
    var seq = ++snailReqSeq;
    ST.snailLoading = true;
    if (!silent) render();
    API.listWoniugouProducts(query).then(function (res) {
      if (seq !== snailReqSeq) return;
      var pulledMap = (res && res.pulledMap && typeof res.pulledMap === 'object') ? res.pulledMap : {};
      var arr = (res && Array.isArray(res.content) ? res.content : []).map(function (raw) {
        var it = normalizeWoniugouForUi(raw);
        if (!it) return null;
        if (raw && (raw.isPulled || pulledMap[it.id])) {
          it.isPulled = true;
          ST.snailPulledMap[it.id] = (raw.pulledAt || pulledMap[it.id] || '已入库').slice(0, 16).replace('T', ' ');
        } else if (res && res.pulledMap && !pulledMap[it.id]) {
          delete ST.snailPulledMap[it.id];
          it.isPulled = false;
        }
        return it;
      }).filter(Boolean);
      SNAIL_MALL_CATALOG = arr;
      arr.forEach(function (it) { SNAIL_MALL_MAP[it.id] = it; });
      ST.snailCatalogMode = res.mode || ST.settings.mode;
      ST.snailPage = Number(res.page) || reqPage;
      ST.snailPageSize = Number(res.pageSize) || reqSize;
      f.page = ST.snailPage;
      f.pageSize = ST.snailPageSize;
      ST.snailTotal = res.total != null ? Number(res.total) : (res.totalElements != null ? Number(res.totalElements) : arr.length);
      ST.snailLastSync = nowTimeLabel();
      ST.snailLoading = false;
      var activeBefore = document.activeElement;
      var keepKwFocus = activeBefore && activeBefore.id === 'snail_kw';
      var kwStart = null, kwEnd = null;
      if (keepKwFocus) {
        try { kwStart = activeBefore.selectionStart; kwEnd = activeBefore.selectionEnd; } catch (e) {}
      }
      render();
      if (keepKwFocus) {
        var nextKw = document.getElementById('snail_kw');
        if (nextKw) {
          nextKw.focus();
          if (kwStart != null && kwEnd != null) {
            try { nextKw.setSelectionRange(kwStart, kwEnd); } catch (e) {}
          }
        }
      }
      if (!silent) toast('已刷新蜗牛购列表（' + (ST.snailCatalogMode === 'live' ? '实时 API' : '样本调试') + '，本页 ' + arr.length + ' / 共 ' + ST.snailTotal + ' 款）');
    }).catch(function (err) {
      if (seq !== snailReqSeq) return;
      ST.snailLoading = false;
      render();
      apiFailToast('刷新蜗牛购列表', err);
    });
  }
  function pullSnailItems(ids, onDone) {
    if (!ids || !ids.length) return 0;
    if (HAS_API) {
      toast('正在批量拉取 ' + ids.length + ' 款蜗牛购商品入库...');
      API.pullWoniugouProducts(ids, false).then(function (res) {
        if (res && res.bootstrap) hydrateFromBootstrap(res.bootstrap);
        var tsNow = nowTimeLabel();
        if (res && Array.isArray(res.pulled)) {
          res.pulled.forEach(function (it) {
            var pidNum = Number((it && it.id) || it);
            if (pidNum) {
              ST.snailPulledMap[pidNum] = tsNow;
              if (SNAIL_MALL_MAP[pidNum]) SNAIL_MALL_MAP[pidNum].isPulled = true;
            }
          });
        }
        ST.localProdPage.loaded = false;
        ST.todoProdPage.loaded = false;
        var okCnt = (res && res.pulled ? res.pulled.length : 0);
        var failCnt = (res && res.failed ? res.failed.length : 0);
        ST.snailLastSync = tsNow;
        render();
        if (failCnt && !okCnt) {
          toast('拉取失败：' + (res.failed[0].error || '未知错误'));
        } else {
          toast('已拉取 ' + okCnt + ' 款蜗牛购商品写入商品库' + (failCnt ? '（' + failCnt + ' 款未命中/失败）' : ''));
        }
        if (onDone) onDone(okCnt, res);
      }).catch(function (err) {
        apiFailToast('拉取蜗牛购商品', err);
        if (onDone) onDone(0, null);
      });
      return ids.length;
    }
    var added = 0;
    var ts = nowTimeLabel();
    ids.forEach(function (id) {
      if (!SNAIL_MALL_MAP[id] || isSnailPulled(id)) return;
      ST.snailPulled.unshift({ id: id, pulledAt: ts });
      added++;
    });
    if (added > 0) {
      saveSnailPulled();
      if (ST.snailAddToExt) saveExtLibPids();
      syncPulledProductsIntoCatalog();
    }
    if (onDone) onDone(added, null);
    return added;
  }

  if (RAW) {
    RAW.init({
      api: API,
      hasApi: function () { return HAS_API; },
      isRawNav: function () { return ST.nav === 'raw'; },
      isViewer: function () { return !!(ST.currentUser && ST.currentUser.role === 'viewer'); },
      esc: esc,
      ico: ico,
      render: render,
      toast: toast,
      copyText: copyText,
      openModal: openModal,
      openDrawer: openDrawer,
      closeModal: closeModal,
      getProductCount: function () { return localProductTotalCount(); },
      renderSearchBox: renderSearchBox,
      renderTableSkeleton: renderTableSkeleton
    });
  }
  if (GGHT) {
    GGHT.init({
      api: API,
      hasApi: function () { return HAS_API; },
      isGghtRecoNav: function () { return ST.nav === 'gght-reco'; },
      isViewer: function () { return !!(ST.currentUser && ST.currentUser.role === 'viewer'); },
      esc: esc,
      ico: ico,
      render: render,
      toast: toast,
      copyText: copyText,
      openModal: openModal,
      openDrawer: openDrawer,
      closeModal: closeModal,
      renderSearchBox: renderSearchBox,
      renderTableSkeleton: renderTableSkeleton
    });
  }
  if (NB) {
    NB.init({
      api: API,
      hasApi: function () { return HAS_API; },
      isNanobotNav: function () { return ST.nav === 'nanobot'; },
      isViewer: function () { return !!(ST.currentUser && ST.currentUser.role === 'viewer'); },
      esc: esc,
      ico: ico,
      render: render,
      toast: toast,
      copyText: copyText
    });
  }
  if (PTEST) {
    PTEST.init({
      api: API,
      hasApi: function () { return HAS_API; },
      isProductTestNav: function () { return ST.nav === 'product-test'; },
      isViewer: function () { return !!(ST.currentUser && ST.currentUser.role === 'viewer'); },
      esc: esc,
      ico: ico,
      render: render,
      toast: toast,
      copyText: copyText,
      openModal: openModal,
      openDrawer: openDrawer,
      closeModal: closeModal,
      openTopModal: openTopModal,
      closeTopModal: closeTopModal,
      openConfirm: function (opts) {
        var o = opts || {};
        openConfirmModal({
          title: o.title || '确认操作',
          message: o.message || o.title || '确定执行该操作吗？',
          detail: o.desc || o.detail || '',
          danger: o.danger !== false,
          confirmText: o.confirmText || '确认',
          onConfirm: o.onConfirm
        });
      },
      getCategories: function () {
        var seen = {};
        var list = [];
        if (HAS_API && Array.isArray(ST.productCategories) && ST.productCategories.length) {
          ST.productCategories.forEach(function (c) {
            var l1 = Array.isArray(c) ? String(c[0] || '').trim() : String(c || '').trim();
            if (l1 && !seen[l1]) { seen[l1] = true; list.push(l1); }
          });
          return list;
        }
        (D.products || []).forEach(function (p) {
          var c = (p.catPath && p.catPath[0]) || p.catL1 || (B && B.categories && B.categories[p.id]) || '';
          if (c && !seen[c]) { seen[c] = true; list.push(c); }
        });
        return list;
      },
      getLocalProducts: function () {
        return (D.products || []).map(function (p) {
          if (!p.catPath && B && B.categories && B.categories[p.id]) {
            return Object.assign({}, p, { catPath: [B.categories[p.id]] });
          }
          return p;
        });
      },
      renderSearchBox: renderSearchBox,
      renderTableSkeleton: renderTableSkeleton
    });
  }
  if (ADAUTO) {
    ADAUTO.init({
      api: API,
      hasApi: function () { return HAS_API; },
      isAdAutomationNav: function () { return ST.nav === 'ad-automation'; },
      isViewer: function () { return !!(ST.currentUser && ST.currentUser.role === 'viewer'); },
      esc: esc,
      ico: ico,
      render: render,
      toast: toast,
      copyText: copyText,
      openModal: openModal,
      openTopModal: openTopModal,
      closeTopModal: closeTopModal,
      openDrawer: openDrawer,
      closeModal: closeModal,
      openConfirm: function (opts) {
        var o = opts || {};
        openConfirmModal({
          title: o.title || '确认操作',
          message: o.message || o.title || '确定执行该操作吗？',
          detail: o.desc || o.detail || '',
          danger: o.danger !== false,
          confirmText: o.confirmText || '确认',
          onConfirm: o.onConfirm
        });
      },
      jumpToProductTest: function () {
        ST.nav = 'product-test';
        ST.snailProMenuOpen = true;
        render();
        if (PTEST) PTEST.fetchSets({ silentRender: false });
        window.scrollTo(0, 0);
      },
      jumpToAdAutomation: function () {
        ST.nav = 'ad-automation';
        ST.snailProMenuOpen = true;
        render();
        window.scrollTo(0, 0);
      },
      renderSearchBox: renderSearchBox,
      renderTableSkeleton: renderTableSkeleton
    });
  }

  if (HAS_API) {
    hydrateFromBootstrap(window.GG_BOOTSTRAP);
  } else {
    syncPulledProductsIntoCatalog();
  }

  function markDirty() { ST.dirty = true; }

  function upsertCurrentComboToList(markLive) {
    var combo = computePreviewCombo();
    if (!combo || combo.items.length < 2) return null;
    var mainPid = ST.previewMainPid;
    var mainColor = combo.mainColor || ST.previewMainColor || defaultColorOf(mainPid);
    var matchItems = combo.items.filter(function (it) { return !it.isMain; });
    var matchPids = matchItems.map(function (it) { return it.pid; });
    var matchColors = {};
    matchItems.forEach(function (it) { matchColors[it.pid] = it.color || defaultColorOf(it.pid); });
    var source = ST.mode === 'manual' ? 'manual' : (ST.draftSource || 'ai');
    var styleObj = AI_STYLES.filter(function (s) { return s.id === ST.ai.style; })[0];
    var styleLabel = source === 'manual' ? '手工按色搭配' : (ST.draftStyleLabel || (styleObj ? styleObj.label : 'AI 推荐'));
    var colorSuffix = mainColor ? ('·' + mainColor.name) : '';
    var defaultName = ST.draftName || (PM[mainPid] ? PM[mainPid].title.slice(0, 8) + colorSuffix + '套装' : '自定义套装');
    var nowStr = nowTimeLabel();

    var target = null;
    if (ST.editingId) {
      target = ST.pairedSets.filter(function (x) { return x.id === ST.editingId; })[0] || null;
    }
    if (!target) {
      var sig = mainPid + ':' + (mainColor ? mainColor.id : '') + ':' + matchPids.join('_');
      target = ST.pairedSets.filter(function (x) {
        var xmc = pairMainColorOf(x);
        return (x.mainPid + ':' + (xmc ? xmc.id : '') + ':' + x.matchPids.join('_')) === sig;
      })[0] || null;
    }

    var existingTargetFlag = !!target;
    if (target) {
      target.mainPid = mainPid;
      target.mainColor = mainColor;
      target.matchPids = matchPids;
      target.matchColors = matchColors;
      target.name = defaultName;
      target.tplName = ST.bundle.name;
      target.rate = ST.bundle.rate;
      target.source = source;
      target.styleLabel = styleLabel;
      target.enabled = ST.bundle.enabled;
      target.updatedAt = nowStr;
      if (markLive) target.auditStatus = 'approved';
    } else {
      target = {
        id: 'ps_' + mainPid + '_' + (mainColor ? mainColor.id + '_' : '') + matchPids.join('_') + '_' + Date.now().toString(36).slice(-4),
        code: nextPairCode(),
        auditStatus: markLive ? 'approved' : (ST.auditTab === 'pending' ? 'pending' : 'approved'),
        mainPid: mainPid,
        mainColor: mainColor,
        matchPids: matchPids,
        matchColors: matchColors,
        name: defaultName,
        tplName: ST.bundle.name,
        rate: ST.bundle.rate,
        source: source,
        styleLabel: styleLabel,
        enabled: ST.bundle.enabled,
        isLive: false,
        isMock: PM[mainPid] ? PM[mainPid].isMock !== false : false,
        aiMode: source === 'ai' ? (ST.ai.plansMode || 'rule') : 'manual',
        updatedAt: nowStr
      };
      ST.pairedSets.unshift(target);
    }

    if (markLive) {
      ST.pairedSets.forEach(function (x) {
        var nextLive = (x.id === target.id);
        if (x.isLive !== nextLive) {
          x.isLive = nextLive;
          if (x.id !== target.id) persistPair(x, true);
        }
      });
    }
    ST.editingId = target.id;
    persistPair(target, !!existingTargetFlag);
    return target;
  }

  function applyPairToEditor(rec) {
    if (!rec || !PM[rec.mainPid]) return;
    var outerPid = rec.matchPids[0] || (rec.mainPid === 250151 ? 250105 : 250151);
    var shoePid = rec.matchPids[1] || 249800;
    var allOuters = [outerPid].concat(ST.bundle.slots[0] ? ST.bundle.slots[0].pool : []).filter(function (v, i, a) { return a.indexOf(v) === i && PM[v]; });
    var allShoes = [shoePid].concat(ST.bundle.slots[1] ? ST.bundle.slots[1].pool : []).filter(function (v, i, a) { return a.indexOf(v) === i && PM[v]; });
    if (ST.bundle.slots.length < 2) {
      ST.bundle.slots = [
        { name: '外套', pool: allOuters },
        { name: '運動鞋', pool: allShoes }
      ];
    } else {
      ST.bundle.slots[0].pool = allOuters;
      ST.bundle.slots[1].pool = allShoes;
    }
    ST.bundle.name = rec.tplName || ST.bundle.name;
    ST.bundle.rate = typeof rec.rate === 'number' ? rec.rate : ST.bundle.rate;
    ST.bundle.enabled = rec.enabled !== false;
    ST.previewMainPid = rec.mainPid;
    ST.previewMainColor = pairMainColorOf(rec);
    ST.ai.mainPid = rec.mainPid;
    ST.previewPicks = { 0: outerPid, 1: shoePid };
    ST.previewSlotColors = { 0: pairMatchColorOf(rec, outerPid), 1: pairMatchColorOf(rec, shoePid) };
    ST.ai.appliedId = rec.mainPid + '_' + (ST.previewMainColor ? ST.previewMainColor.id + '_' : '') + outerPid + '_' + shoePid;
    ST.editingId = rec.id;
    ST.draftName = rec.name;
    ST.draftSource = rec.source || 'ai';
    ST.draftStyleLabel = rec.styleLabel || '';
  }

  function publishConfig(fromListRec) {
    var activeLiveId = '';
    if (fromListRec) {
      fromListRec.auditStatus = 'approved';
      fromListRec.enabled = true;
      applyPairToEditor(fromListRec);
      activeLiveId = fromListRec.id;
      ST.pairedSets.forEach(function (x) {
        x.isLive = (x.id === fromListRec.id);
      });
    } else if (ST.view === 'create') {
      var savedTarget = upsertCurrentComboToList(true);
      if (savedTarget) activeLiveId = savedTarget.id;
    }
    var payload = {
      justSoldOut: ST.justSoldOut.slice(),
      maxPerOrder: ST.bundle.maxPerOrder,
      bundle: {
        id: ST.bundle.id || 'T01',
        enabled: ST.bundle.enabled,
        name: ST.bundle.name,
        rate: ST.bundle.rate,
        slots: ST.bundle.slots.map(function (s) { return { name: s.name, pool: s.pool.slice() }; })
      },
      outfitLooks: clone(ST.outfitLooks)
    };
    if (HAS_API) {
      payload.fromListId = activeLiveId;
      API.saveBundleCfg(payload).then(function (res) {
        if (res && res.publishedAt) ST.publishedAt = res.publishedAt;
        syncPairedSetsFromPayload(res);
        ST.dirty = false;
        render();
        toast(fromListRec ? '已将「' + fromListRec.name + '」事务写入 SQLite 并发布至前台！' : '已保存并发布至前台商城（SQLite 已持久化）');
      }).catch(function (err) {
        apiFailToast('发布配置', err);
      });
      return;
    }
    try { localStorage.setItem('gg_admin_bundle_cfg', JSON.stringify(payload)); } catch (e) {}
    var now = new Date();
    var ts = now.getHours().toString().padStart(2, '0') + ':' + now.getMinutes().toString().padStart(2, '0') + ':' + now.getSeconds().toString().padStart(2, '0');
    ST.publishedAt = ts;
    ST.dirty = false;
    saveMeta({ publishedAt: ts });
    render();
    toast(fromListRec ? '已将「' + fromListRec.name + '」发布至前台商城！' : '已保存并发布至前台商城！打开/刷新前台购物车即可体验最新搭配');
  }

  function resetToDefault() {
    if (HAS_API) {
      API.resetDemoData().then(function (res) {
        if (res && res.bootstrap) hydrateFromBootstrap(res.bootstrap);
        ST.listFilter = { kw: '', cat: 'all', minPrice: '', maxPrice: '' };
        ST.todoFilter = { kw: '', cat1: 'all', cat2: 'all', cat3: 'all', checked: {} };
        ST.extFilter = { kw: '', cat1: 'all', cat2: 'all', cat3: 'all' };
        ST.prodFilter = { kw: '', source: 'all', cat1: 'all', page: 1, pageSize: 20, checked: {} };
        ST.snailFilter = { kw: '', categoryId: 'all', cat1: 'all', status: 'all', page: 1, pageSize: 20, checked: {} };
        ST.modelFilter = { kw: '', region: 'all', gender: 'all', ageGroup: 'all', occupation: 'all', heightRange: 'all', bodyType: 'all', interest: 'all', style: 'all' };
        ST.pairModal = null;
        ST.nav = 'bundles';
        ST.auditTab = 'approved';
        ST.todoTab = 'main';
        ST.prodTab = 'snail';
        ST.view = 'list';
        ST.detailMainPid = null;
        ST.editingId = null;
        ST.draftName = '';
        ST.previewMainPid = D.products.length ? D.products[0].id : 0;
        ST.previewPicks = {};
        ST.ai.mainPid = D.products.length ? D.products[0].id : 0;
        ST.ai.style = 'commute';
        ST.ai.appliedId = null;
        ST.dirty = false;
        refreshWoniugouCatalog(true);
        render();
        toast('已重置 SQLite 业务数据并恢复默认配置');
      }).catch(function (err) {
        apiFailToast('恢复默认', err);
      });
      return;
    }
    try {
      localStorage.removeItem('gg_admin_bundle_cfg');
      localStorage.removeItem('gg_admin_meta_v2');
      localStorage.removeItem('gg_admin_paired_sets_v1');
      localStorage.removeItem('gg_admin_models_v1');
    } catch (e) {}
    var def = clone(B_DEF);
    ST.bundle = {
      id: def.bundle.id,
      name: def.bundle.name,
      enabled: true,
      rate: def.bundle.rate,
      targetMargin: 35,
      maxPerOrder: def.maxPerOrder,
      slots: def.bundle.slots.map(function (s) { return { name: s.name, pool: s.pool.slice() }; })
    };
    ST.justSoldOut = (def.justSoldOut || []).slice();
    ST.outfitLooks = clone(def.outfitLooks || {});
    ST.pairedSets = defaultPairedSets();
    ST.models = defaultModels();
    ST.extLibPids = defaultExtLibPids();
    ST.snailPulled = [];
    try {
      localStorage.removeItem('gg_admin_ext_lib_v1');
      localStorage.removeItem('gg_admin_snail_pulled_v1');
    } catch (e) {}
    syncPulledProductsIntoCatalog();
    ST.listFilter = { kw: '', cat: 'all', minPrice: '', maxPrice: '' };
    ST.todoFilter = { kw: '', cat1: 'all', cat2: 'all', cat3: 'all', checked: {} };
    ST.extFilter = { kw: '', cat1: 'all', cat2: 'all', cat3: 'all' };
    ST.prodFilter = { kw: '', source: 'all', cat1: 'all', page: 1, pageSize: 20, checked: {} };
    ST.snailFilter = { kw: '', categoryId: 'all', cat1: 'all', status: 'all', page: 1, pageSize: 20, checked: {} };
    ST.modelFilter = { kw: '', region: 'all', gender: 'all', ageGroup: 'all', occupation: 'all', heightRange: 'all', bodyType: 'all', interest: 'all', style: 'all' };
    ST.pairModal = null;
    ST.nav = 'bundles';
    ST.auditTab = 'approved';
    ST.todoTab = 'main';
    ST.prodTab = 'snail';
    ST.view = 'list';
    ST.detailMainPid = null;
    ST.editingId = null;
    ST.draftName = '';
    ST.previewMainPid = 250151;
    ST.previewPicks = {};
    ST.ai.mainPid = 250151;
    ST.ai.style = 'commute';
    ST.ai.appliedId = null;
    ST.dirty = false;
    ST.publishedAt = null;
    render();
    toast('已恢复默认演示搭配配置与列表');
  }

  /* ---------- 通用搭配计算 ---------- */
  function isSoldOut(pid) { return ST.justSoldOut.indexOf(pid) > -1; }
  function sellablePoolFor(slot, excludePid) {
    return slot.pool.filter(function (pid) { return pid !== excludePid && PM[pid] && !isSoldOut(pid); });
  }
  function resolveOutfitLook(pids) {
    var key = pids.slice().sort(function (a, b) { return a - b; }).join('_');
    var exact = sanitizeLookUrl(ST.outfitLooks[key]);
    if (exact) return { url: exact, exact: true, key: key };
    return { url: '', exact: false, key: key };
  }

  function computePreviewCombo() {
    var mainPid = ST.previewMainPid;
    var mp = PM[mainPid];
    if (!mp) return null;
    var mainColor = ST.previewMainColor || defaultColorOf(mainPid);
    ST.previewMainColor = mainColor;
    var items = [{
      role: '你選的', isMain: true, pid: mainPid, color: mainColor,
      list: (mainColor && mainColor.price) || mp.minPrice || listPrice(mp), cost: costOf(mainPid)
    }];
    var slotStates = [];
    ST.bundle.slots.forEach(function (slot, idx) {
      var avail = sellablePoolFor(slot, mainPid);
      var picked = ST.previewPicks[idx];
      if (!picked || avail.indexOf(picked) < 0) picked = avail[0] || null;
      var slotColor = (picked && ST.previewSlotColors && ST.previewSlotColors[idx]) || (picked ? defaultColorOf(picked) : null);
      slotStates.push({ idx: idx, slot: slot, avail: avail, picked: picked, color: slotColor });
      if (picked && PM[picked]) {
        items.push({
          role: slot.name, isMain: false, pid: picked, color: slotColor,
          list: (slotColor && slotColor.price) || listPrice(PM[picked]), cost: costOf(picked)
        });
      }
    });
    var listTotal = items.reduce(function (a, x) { return a + x.list; }, 0);
    var costTotal = items.reduce(function (a, x) { return a + x.cost; }, 0);
    var bundlePrice = Math.round(listTotal * ST.bundle.rate / 10) * 10;
    var saving = Math.max(0, listTotal - bundlePrice);
    var marginPct = bundlePrice > 0 ? ((bundlePrice - costTotal) / bundlePrice) * 100 : 0;
    var look = resolveOutfitLook(items.map(function (x) { return x.pid; }));
    return {
      items: items, slotStates: slotStates, listTotal: listTotal, costTotal: costTotal,
      bundlePrice: bundlePrice, saving: saving, marginPct: marginPct,
      marginPass: marginPct >= ST.bundle.targetMargin && saving > 0, look: look,
      mainColor: mainColor
    };
  }

  /* ---------- AI 自动搭配方案生成引擎 ---------- */
  var AI_STYLES = [
    { id: 'commute', label: '百搭通勤', desc: '黑白灰清爽叠穿，转化率最高' },
    { id: 'street', label: '运动街头', desc: '厚底飞织鞋提亮层次，年轻吸睛' },
    { id: 'outdoor', label: '户外机能', desc: '多口袋层次 + 耐磨高帮鞋' },
    { id: 'margin', label: '高毛利优先', desc: '在同价格档内优先高毛利组合' }
  ];

  function generateAiPlans() {
    var mainPid = ST.ai.mainPid;
    var mp = PM[mainPid];
    if (!mp) return [];
    var mainColor = ST.previewMainColor || defaultColorOf(mainPid);
    var mcName = mainColor ? mainColor.name : '';
    var mainCat = catOf(mainPid);
    var mainGender = detectProductGender(mainPid);

    var allProds = Array.isArray(D.products) ? D.products : [];
    var pool = allProds.filter(function (p) {
      return p.id !== mainPid && isGenderCompatible(mainGender, detectProductGender(p));
    });
    if (pool.length < 2) {
      pool = allProds.filter(function (p) { return p.id !== mainPid; });
    }
    var byCat = { '服裝': [], '運動鞋': [], '包袋': [], '其他': [] };
    pool.forEach(function (p) {
      var c = catOf(p.id);
      (byCat[c] || byCat['其他']).push(p);
    });
    var slot1Pool = mainCat === '服裝'
      ? (byCat['服裝'].length >= 2 ? byCat['服裝'] : byCat['服裝'].concat(byCat['包袋'], byCat['運動鞋']))
      : (byCat['服裝'].length ? byCat['服裝'].concat(pool) : pool);
    var slot2Pool = mainCat === '運動鞋'
      ? byCat['包袋'].concat(byCat['服裝'], pool)
      : byCat['運動鞋'].concat(byCat['包袋'], pool);

    var styleKw = {
      commute: /夹克|夾克|T恤|馬甲|马甲|西裝|西装|小白鞋|休閒|休闲|百搭/i,
      street: /飛織|飞织|街頭|街头|潮流|運動|运动|工裝|工装|寬鬆|宽松/i,
      outdoor: /戶外|户外|工裝|工装|防水|耐磨|馬甲|马甲|徒步|登山/i,
      margin: /.*/
    }[ST.ai.style] || /.*/;
    var styleLabel = (AI_STYLES.filter(function (x) { return x.id === ST.ai.style; })[0] || AI_STYLES[0]).label;

    var seen = {};
    var plans = [];
    slot1Pool.forEach(function (op) {
      slot2Pool.forEach(function (sp) {
        if (op.id === sp.id) return;
        if (!isOutfitGenderConsistent([mainPid, op.id, sp.id])) return;
        var key = [mainPid, op.id, sp.id].sort(function (a, b) { return a - b; }).join('_');
        if (seen[key]) return;
        seen[key] = true;

        var outerColor = pickHarmoniousColor(op.id, mcName) || defaultColorOf(op.id);
        var shoeColor = pickHarmoniousColor(sp.id, mcName) || defaultColorOf(sp.id);
        var listTotal = ((mainColor && mainColor.price) || mp.minPrice || listPrice(mp))
          + ((outerColor && outerColor.price) || listPrice(op))
          + ((shoeColor && shoeColor.price) || listPrice(sp));
        var costTotal = costOf(mainPid) + costOf(op.id) + costOf(sp.id);
        var bundlePrice = Math.round(listTotal * ST.bundle.rate / 10) * 10;
        var saving = Math.max(0, listTotal - bundlePrice);
        var marginPct = bundlePrice > 0 ? ((bundlePrice - costTotal) / bundlePrice) * 100 : 0;
        var pids = [mainPid, op.id, sp.id];
        var look = resolveOutfitLook(pids);
        var outfitG = resolveOutfitGender(mainPid, [op.id, sp.id]);
        var gLabel = outfitGenderLabelZh(outfitG);

        var score = 74;
        var c1 = catOf(op.id), c2 = catOf(sp.id);
        if (c1 !== c2) score += 6;
        if (c1 !== mainCat || c2 !== mainCat) score += 4;
        if (c1 === '服裝' && (c2 === '運動鞋' || c2 === '包袋')) score += 4;
        if (mainGender !== 'unisex') {
          if (detectProductGender(op.id) === mainGender) score += 3;
          if (detectProductGender(sp.id) === mainGender) score += 3;
        }
        if (styleKw.test(mp.title + ' ' + op.title + ' ' + sp.title)) score += 8;
        if (ST.ai.style === 'margin') {
          score = Math.min(99, Math.round(60 + marginPct * 0.72));
        } else {
          score = Math.min(98, Math.round(score + Math.min(5, Math.max(0, marginPct - 25) * 0.15)));
        }

        var opShort6 = String(op.title || '').slice(0, 6);
        var spShort6 = String(sp.title || '').slice(0, 6);
        var opShort10 = String(op.title || '').slice(0, 10);
        var spShort10 = String(sp.title || '').slice(0, 10);

        plans.push({
          id: mainPid + '_' + (mainColor ? mainColor.id + '_' : '') + op.id + '_' + sp.id,
          name: (mcName ? mcName + ' · ' : '') + opShort6 + '×' + spShort6 + '方案',
          score: score,
          tags: [gLabel, styleLabel, c1 !== c2 ? '跨品类互补' : '同系叠穿'],
          reason: '按' + gLabel + '（同性别一致）筛选：主品（' + (mcName || '默认色') + '）搭配' + opShort10 + '与' + spShort10 + '，套装省 NT$' + saving + '。',
          outfitGender: outfitG,
          mainPid: mainPid,
          mainColor: mainColor,
          outerPid: op.id,
          outerColor: outerColor,
          shoePid: sp.id,
          shoeColor: shoeColor,
          listTotal: listTotal,
          bundlePrice: bundlePrice,
          saving: saving,
          marginPct: marginPct,
          lookUrl: look.url,
          lookKey: look.key
        });
      });
    });

    plans.sort(function (a, b) { return b.score - a.score; });
    return plans.slice(0, 3);
  }

  function mergeServerProductsIntoCache(list) {
    if (!Array.isArray(list) || !list.length) return;
    list.forEach(function (bp) {
      var item = cacheProductItem(bp);
      if (item && !D.products.some(function (x) { return Number(x.id) === Number(item.id); })) {
        D.products.push(item);
      }
    });
  }

  function buildAiAttributeFilterPayload() {
    var af = ST.ai.attrFilter || {};
    var out = {};
    if (af.season) out.seasons = [af.season];
    if (af.colorTone) out.colorTones = [af.colorTone];
    if (af.minPrice !== '' && af.minPrice != null && Number(af.minPrice) > 0) out.minPrice = Number(af.minPrice);
    if (af.maxPrice !== '' && af.maxPrice != null && Number(af.maxPrice) > 0) out.maxPrice = Number(af.maxPrice);
    return Object.keys(out).length ? out : null;
  }

  function aiPlansCacheKey() {
    var mc = ST.previewMainColor || defaultColorOf(ST.ai.mainPid);
    var af = ST.ai.attrFilter || {};
    return [
      ST.ai.mainPid,
      mc ? mc.id : '',
      ST.ai.style,
      ST.ai.strategy || 'balanced',
      ST.ai.stylePreference || '',
      af.season || '',
      af.colorTone || '',
      af.minPrice || '',
      af.maxPrice || '',
      ST.ai.scope || 'all',
      ST.ai.setSize || 3,
      ST.ai.useVision ? 1 : 0,
      ST.bundle.rate,
      ST.ai.skipSoldOut ? 1 : 0,
      ST.ai.matchPrefSize ? 1 : 0
    ].join('|');
  }

  function fetchAiPlans(forceToast) {
    var key = aiPlansCacheKey();
    ST.ai.plansKey = key;
    if (!HAS_API) {
      ST.ai.plans = generateAiPlans();
      ST.ai.plansMode = 'offline';
      ST.ai.plansModel = '';
      ST.ai.plansNotice = '当前为离线演示模式，显示本地规则推荐方案';
      ST.ai.recallStats = null;
      ST.ai.mainProfile = null;
      ST.ai.visionUsed = false;
      ST.ai.generating = false;
      render();
      if (forceToast) toast('已刷新本地推荐方案（离线模式）');
      return;
    }
    ST.ai.generating = true;
    render();
    var mc = ST.previewMainColor || defaultColorOf(ST.ai.mainPid);
    API.recommendPlans({
      mainPid: ST.ai.mainPid,
      mainColor: mc,
      style: ST.ai.style,
      strategy: ST.ai.strategy || 'balanced',
      stylePreference: String(ST.ai.stylePreference || '').trim(),
      attributeFilter: buildAiAttributeFilterPayload(),
      scope: ST.ai.scope || 'all',
      setSize: Math.max(2, Math.min(5, Number(ST.ai.setSize) || 3)),
      useVision: Boolean(ST.ai.useVision),
      rate: ST.bundle.rate,
      skipSoldOut: ST.ai.skipSoldOut,
      matchPrefSize: ST.ai.matchPrefSize
    }).then(function (res) {
      ST.ai.generating = false;
      if (ST.ai.plansKey !== key) return;
      if (res && Array.isArray(res.referencedProducts)) {
        mergeServerProductsIntoCache(res.referencedProducts);
      }
      ST.ai.plans = Array.isArray(res && res.plans) ? res.plans : [];
      ST.ai.plansMode = (res && res.mode) || 'rule';
      ST.ai.plansModel = (res && res.model) || '';
      ST.ai.plansNotice = (res && res.notice) || '';
      ST.ai.visionUsed = Boolean(res && res.visionUsed);
      ST.ai.recallStats = (res && res.recallStats) || null;
      ST.ai.mainProfile = (res && res.mainProfile) || null;
      render();
      if (forceToast) {
        var scanned = ST.ai.recallStats ? ST.ai.recallStats.scannedCount : 0;
        toast(ST.ai.plansMode === 'live'
          ? ('AI ' + (ST.ai.visionUsed ? '视觉精排' : '模型') + '（' + (ST.ai.plansModel || '') + '）已从 ' + scanned + ' 款全池优选 ' + ST.ai.plans.length + ' 套方案')
          : ('全池分槽规则引擎已扫描 ' + scanned + ' 款并精选 ' + ST.ai.plans.length + ' 套方案'));
      }
    }).catch(function (err) {
      ST.ai.generating = false;
      ST.ai.plansNotice = '调用失败：' + ((err && err.message) || '请求异常');
      render();
      apiFailToast('获取搭配方案', err);
    });
  }

  function applyAiPlan(plan, goManual) {
    var mItems = Array.isArray(plan.matchItems) && plan.matchItems.length
      ? plan.matchItems
      : [
          plan.outerPid ? { pid: plan.outerPid, role: plan.outerRole || '搭配单品 1', color: plan.outerColor } : null,
          plan.shoePid ? { pid: plan.shoePid, role: plan.shoeRole || '搭配单品 2', color: plan.shoeColor } : null
        ].filter(Boolean);

    var nextSlots = [];
    var nextPicks = {};
    var nextSlotColors = {};
    mItems.forEach(function (it, idx) {
      var prevPool = (ST.bundle.slots[idx] && Array.isArray(ST.bundle.slots[idx].pool)) ? ST.bundle.slots[idx].pool : [];
      var mergedPool = [it.pid].concat(prevPool).filter(function (v, i, a) { return v && a.indexOf(v) === i && PM[v]; });
      nextSlots.push({
        name: it.role || ('搭配单品 ' + (idx + 1)),
        pool: mergedPool
      });
      nextPicks[idx] = it.pid;
      nextSlotColors[idx] = it.color || defaultColorOf(it.pid);
    });

    if (nextSlots.length) ST.bundle.slots = nextSlots;
    ST.bundle.enabled = true;
    ST.previewMainPid = plan.mainPid;
    ST.previewMainColor = plan.mainColor || defaultColorOf(plan.mainPid);
    ST.previewPicks = nextPicks;
    ST.previewSlotColors = nextSlotColors;
    ST.ai.appliedId = plan.id;
    ST.draftName = plan.name;
    ST.draftSource = goManual ? 'manual' : 'ai';
    ST.draftStyleLabel = plan.recipeLabel || (plan.tags && plan.tags[0]) || (plan.aiMode === 'live' ? 'AI 实时推荐' : '全池优选推荐');
    markDirty();
    if (goManual) {
      ST.mode = 'manual';
      render();
      toast('已载入「' + plan.name + '」到手工配置，可继续微调单品颜色或上身图');
    } else {
      render();
      toast('已采用「' + plan.name + '」，右侧手机预览已同步，可点击右上角保存或发布至前台');
    }
  }

  /* ---------- 视图渲染 ---------- */
  function renderPhonePreview(combo) {
    var inner;
    if (!ST.bundle.enabled) {
      inner = '<div class="pv-empty">当前套装处于 <b>停用状态</b><br>前台购物车将不展示搭配卡片</div>';
    } else if (!combo || combo.items.length < 2) {
      inner = '<div class="pv-empty">当前主商品下暂无足够的可售搭配款<br>请采用 AI 方案或在手工模式添加商品</div>';
    } else {
      var addCount = combo.items.length - 1;
      inner = '<div class="pv-card">' +
        '<div class="pv-lead"><div><div class="pt">再加 ' + addCount + ' 件湊套</div><div class="ps">仅针对 ' + esc(combo.mainColor ? combo.mainColor.name : '当前色') + ' · 省 NT$' + money(combo.saving) + '</div></div>' +
          '<span class="pbtn">一鍵加購</span></div>' +
        '<div class="pv-look">' +
          (combo.look.url
            ? '<div class="pv-look-img" data-act="zoom-look" data-url="' + esc(combo.look.url) + '" data-key="' + esc(combo.look.key) + '">' +
                '<img src="' + esc(combo.look.url) + '" alt="上身效果"><span>上身效果</span></div>'
            : '<div class="pv-look-img"><div class="pv-look-empty">' + ico('sparkles', 'sm') + '<span>待生成<br>上身图</span></div></div>') +
          '<div class="pv-look-r">' +
            combo.items.map(function (it) {
              return '<div class="pv-row"><span class="rt' + (it.isMain ? ' m' : '') + '">' + esc(it.role) + '</span>' +
                '<span class="rn">' + esc(PM[it.pid].title) + (it.color ? ' · ' + esc(it.color.name) : '') + '</span></div>';
            }).join('') +
            '<div class="pv-price"><span>套裝價 <b>NT$' + money(combo.bundlePrice) + '</b></span><s>NT$' + money(combo.listTotal) + '</s></div>' +
          '</div>' +
        '</div>' +
        combo.slotStates.map(function (ss) {
          if (!ss.avail.length) {
            return '<div class="pv-slot"><div class="pv-slot-hd"><span>搭配' + esc(ss.slot.name) + '</span><span class="tag tag-danger">无有货款</span></div></div>';
          }
          var pickedP = ss.picked ? PM[ss.picked] : null;
          var pickedOpts = pickedP ? colorOptionsOf(pickedP) : [];
          return '<div class="pv-slot">' +
            '<div class="pv-slot-hd"><span>搭配' + esc(ss.slot.name) + '（' + ss.avail.length + ' 款可换）</span><span style="color:var(--pink);font-weight:400">點圖/色卡試換</span></div>' +
            '<div class="pv-grid">' +
              ss.avail.slice(0, 3).map(function (pid) {
                var p = PM[pid], on = pid === ss.picked;
                var showImg = (on && ss.color && ss.color.image) || prodImg(p);
                return '<button type="button" class="pv-item' + (on ? ' on' : '') + '" data-act="pv-pick" data-slot="' + ss.idx + '" data-pid="' + pid + '">' +
                  '<div class="ph"><img src="' + esc(showImg) + '" alt="">' + (on ? '<i>' + esc(ss.color ? ss.color.name : '已選') + '</i>' : '') + '</div>' +
                  '<div class="nm">' + esc(p.title) + '</div></button>';
              }).join('') +
            '</div>' +
            (pickedOpts.length
              ? '<div class="color-chip-row" style="margin-top:6px">' +
                  pickedOpts.map(function (c) {
                    var cOn = ss.color && String(ss.color.id) === String(c.id);
                    return '<button type="button" class="color-btn' + (cOn ? ' on' : '') + '" style="padding:1px 6px;font-size:10px" data-act="pv-pick-color" data-slot="' + ss.idx + '" data-pid="' + ss.picked + '" data-cid="' + esc(c.id) + '">' +
                      '<i class="color-dot" style="background:' + colorHexOf(c.name) + '"></i>' + esc(c.name) +
                    '</button>';
                  }).join('') +
                '</div>'
              : '') +
          '</div>';
        }).join('') +
      '</div>';
    }

    return '<div class="phone-wrap">' +
      '<div class="phone-frame"><div class="phone-notch"></div><div class="phone-screen">' +
        '<div class="phone-bar"><span>前台购物车实时预览</span><span style="color:var(--pink);font-weight:600">' + esc(ST.bundle.name) + '</span></div>' +
        '<div class="phone-body">' + inner + '</div>' +
      '</div></div>' +
    '</div>';
  }

  function renderSearchBox(id, val, placeholder, widthPx) {
    var hasVal = !!(val && String(val).length);
    return '<div class="search-box" style="' + (widthPx ? 'width:' + widthPx + 'px' : '') + '">' +
      '<span class="sb-ico">' + ico('search', 'sm') + '</span>' +
      '<input class="inp" id="' + esc(id) + '" placeholder="' + esc(placeholder || '搜索...') + '" value="' + esc(val || '') + '">' +
      (hasVal
        ? '<button type="button" class="sb-clear" data-act="clear-search" data-target="' + esc(id) + '" title="清空搜索">×</button>'
        : '<span class="kbd sb-kbd" title="按 / 快速聚焦搜索">/</span>') +
    '</div>';
  }

  function renderAiMode() {
    var mp = PM[ST.ai.mainPid] || D.products[0];
    var mainColor = mp ? (ST.previewMainColor || defaultColorOf(mp.id)) : null;
    var mainColors = mp ? colorOptionsOf(mp) : [];
    var key = aiPlansCacheKey();
    if (mp && !ST.ai.generating && ST.ai.plansKey !== key) {
      setTimeout(function () { fetchAiPlans(false); }, 0);
    }
    var plans = (ST.ai.plans && ST.ai.plans.length) ? ST.ai.plans : (HAS_API ? [] : generateAiPlans());
    var aiScope = ST.ai.scope || 'all';
    var aiSetSize = Math.max(2, Math.min(5, Number(ST.ai.setSize) || 3));
    var rStats = ST.ai.recallStats;
    var mProf = ST.ai.mainProfile;

    var modeBadge = ST.ai.plansMode === 'live'
      ? '<span class="dot-status is-ok"><i></i>AI ' + (ST.ai.visionUsed ? '视觉精排' : '实时') + ' · ' + esc(ST.ai.plansModel || '') + '</span>'
      : (ST.ai.plansMode === 'rule'
        ? '<span class="dot-status is-warn"><i></i>全池规则引擎</span>'
        : '<span class="dot-status"><i></i>离线演示</span>');

    var profileBadgesHtml = mProf
      ? '<div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:4px">' +
          '<span class="tag tag-purple">' + esc(mProf.wearSlotLabel || mProf.wearSlot) + '</span>' +
          '<span class="tag tag-blue">' + esc(mProf.seasonLabel || mProf.season) + '</span>' +
          (mProf.patternLabel ? '<span class="tag tag-gray">' + esc(mProf.patternLabel) + '</span>' : '') +
          (Array.isArray(mProf.styleLabels) && mProf.styleLabels.length ? '<span class="tag tag-gray">' + esc(mProf.styleLabels.slice(0, 2).join(' · ')) + '</span>' : '') +
        '</div>'
      : '';

    var embBadgeHtml = '';
    if (rStats && rStats.embeddingUsed) {
      var embKindLbl = rStats.embeddingMode === 'live' ? 'AI 向量召回' : '语义向量召回';
      var embHitTxt = rStats.semanticScoredCount ? (' · ' + money(rStats.semanticScoredCount) + ' 命中') : '';
      embBadgeHtml = '<span class="tag tag-purple" title="模型：' + esc(rStats.embeddingModel || '') + '">' + embKindLbl + embHitTxt + '</span>';
    } else if (ST.embJob && ST.embJob.status === 'running') {
      embBadgeHtml = '<span class="tag tag-blue">向量补建中 ' + money(ST.embJob.processedCount || 0) + '/' + money(ST.embJob.totalTarget || 0) + '</span>';
    } else if (HAS_API) {
      embBadgeHtml = '<button type="button" class="btn btn-ghost btn-xs" data-act="emb-index-start" title="在后台为全库商品补建互补召回向量">补建向量索引</button>';
    }

    var recallBannerHtml = rStats
      ? '<div style="margin:10px 16px 0;padding:8px 12px;border-radius:8px;background:var(--bg-2);border:1px solid var(--border);color:var(--ink-2);font-size:12px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">' +
          '<span>全池海选漏斗：扫描 <b>' + money(rStats.scannedCount) + '</b> 款 → 性别/季节/部位硬过滤 <b>' + money(rStats.hardPassedCount) + '</b> 款 → 分槽召回 Top <b>' + money(rStats.recalledCount) + '</b> 款</span>' +
          '<span style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">' +
            embBadgeHtml +
            (ST.ai.visionUsed ? '<span class="tag tag-pink">视觉看图</span>' : '') +
          '</span>' +
        '</div>'
      : '';

    return '<div class="stack">' +
      '<div class="card">' +
        '<div class="card-hd">' +
          '<h2>' + ico('sparkles') + ' 全池智能搭配条件</h2>' +
          '<span class="tag tag-gray tnum">当前折扣 ' + esc(formatDiscLabel(ST.bundle.rate)) + '</span>' +
        '</div>' +
        '<div class="card-bd stack" style="gap:12px">' +
          '<div class="field"><label>主商品及 SKU 颜色</label>' +
            (mp ? '<div class="sel-main-bar">' +
              '<div class="sel-main-bar-l">' +
                '<img src="' + esc((mainColor && mainColor.image) || prodImg(mp)) + '" alt="">' +
                '<div style="min-width:0">' +
                  '<div class="mc-t">' + esc(mp.title) + ' ' + colorChipHtml(mainColor, 'on') + '</div>' +
                  '<div class="mc-s tnum">#' + mp.id + ' · ' + esc(catOf(mp.id)) + ' · NT$' + money((mainColor && mainColor.price) || mp.minPrice || listPrice(mp)) + '</div>' +
                  profileBadgesHtml +
                  '<div class="color-chip-row">' +
                    mainColors.map(function (c) {
                      var cOn = mainColor && String(mainColor.id) === String(c.id);
                      return '<button type="button" class="color-btn' + (cOn ? ' on' : '') + '" data-act="ai-main-color" data-cid="' + esc(c.id) + '">' +
                        '<i class="color-dot" style="background:' + colorHexOf(c.name) + '"></i>' + esc(c.name) +
                      '</button>';
                    }).join('') +
                  '</div>' +
                '</div>' +
              '</div>' +
              '<button type="button" class="btn btn-ghost btn-xs" data-act="open-create">更换主商品</button>' +
            '</div>' : '') +
          '</div>' +

          '<div style="display:flex;gap:14px;flex-wrap:wrap;align-items:flex-end">' +
            '<div class="field"><label>套装规格</label>' +
              '<div class="seg-group">' +
                [2, 3, 4, 5].map(function (sz) {
                  return '<button type="button" class="seg-btn' + (aiSetSize === sz ? ' on' : '') + '" style="padding:0 9px" data-act="ai-set-size" data-v="' + sz + '">' + sz + '件套</button>';
                }).join('') +
              '</div>' +
            '</div>' +
            '<div class="field"><label>候选池</label><span class="tag tag-gray tnum" style="height:28px;display:inline-flex;align-items:center">全库商品（' + money(localProductTotalCount()) + ' 款）</span></div>' +
          '</div>' +

          '<div style="display:flex;gap:14px;flex-wrap:wrap;align-items:flex-end">' +
            '<div class="field" style="flex:1;min-width:220px"><label>业务搭配策略</label>' +
              '<div class="seg-group">' +
                [
                  { id: 'balanced', lbl: '均衡推荐' },
                  { id: 'threePiece', lbl: '三件叠穿' },
                  { id: 'spotOnly', lbl: '全现货秒发' },
                  { id: 'clearanceBoost', lbl: '清仓提效' }
                ].map(function (stItem) {
                  var curSt = ST.ai.strategy || 'balanced';
                  return '<button type="button" class="seg-btn' + (curSt === stItem.id ? ' on' : '') + '" style="padding:0 9px" data-act="ai-strategy" data-v="' + stItem.id + '">' + stItem.lbl + '</button>';
                }).join('') +
              '</div>' +
            '</div>' +
            '<div class="field" style="min-width:165px"><label>偏好风格词（可选）</label>' +
              '<input class="inp" id="ai_style_pref" style="height:30px;font-size:12px" placeholder="如：法式温柔 / 老钱松弛" value="' + esc(ST.ai.stylePreference || '') + '">' +
            '</div>' +
          '</div>' +

          '<div class="field"><label>搭配风格</label>' +
            '<div class="style-pills">' +
              AI_STYLES.map(function (s) {
                return '<button type="button" class="style-pill' + (ST.ai.style === s.id ? ' on' : '') + '" data-act="ai-style" data-v="' + s.id + '">' + s.label + '</button>';
              }).join('') +
              '<button type="button" class="btn btn-ghost btn-xs" style="margin-left:auto" data-act="ai-toggle-attr">' + (ST.ai.filterOpen ? '收起进阶筛选 ▲' : '进阶属性筛选 ▼') + (buildAiAttributeFilterPayload() ? ' · 已生效' : '') + '</button>' +
            '</div>' +
            '<div class="hint">' + AI_STYLES.filter(function (s) { return s.id === ST.ai.style; })[0].desc + '</div>' +
          '</div>' +

          (ST.ai.filterOpen
            ? (function () {
                var af = ST.ai.attrFilter || {};
                return '<div style="padding:10px 12px;border-radius:8px;background:var(--bg-2);border:1px solid var(--border);display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px;align-items:end">' +
                  '<div class="field"><label style="font-size:11px">季节</label>' +
                    '<select class="sel" id="ai_af_season" style="height:30px;font-size:12px">' +
                      '<option value="">不限季节</option>' +
                      ['春秋', '夏季', '冬季', '四季'].map(function (s) { return '<option value="' + s + '"' + (af.season === s ? ' selected' : '') + '>' + s + '</option>'; }).join('') +
                    '</select>' +
                  '</div>' +
                  '<div class="field"><label style="font-size:11px">色调</label>' +
                    '<select class="sel" id="ai_af_tone" style="height:30px;font-size:12px">' +
                      '<option value="">不限色调</option>' +
                      '<option value="warm"' + (af.colorTone === 'warm' ? ' selected' : '') + '>暖色系 (warm)</option>' +
                      '<option value="cool"' + (af.colorTone === 'cool' ? ' selected' : '') + '>冷色系 (cool)</option>' +
                      '<option value="neutral"' + (af.colorTone === 'neutral' ? ' selected' : '') + '>中性百搭 (neutral)</option>' +
                    '</select>' +
                  '</div>' +
                  '<div class="field"><label style="font-size:11px">最低价 (NT$)</label>' +
                    '<input class="inp" type="number" id="ai_af_minp" style="height:30px;font-size:12px" placeholder="不限" value="' + esc(af.minPrice || '') + '">' +
                  '</div>' +
                  '<div class="field"><label style="font-size:11px">最高价 (NT$)</label>' +
                    '<input class="inp" type="number" id="ai_af_maxp" style="height:30px;font-size:12px" placeholder="不限" value="' + esc(af.maxPrice || '') + '">' +
                  '</div>' +
                  '<div><button type="button" class="btn btn-ghost btn-xs" data-act="ai-attr-clear">清空筛选</button></div>' +
                '</div>';
              })()
            : '') +

          '<div class="ai-bar">' +
            '<div class="ai-checks">' +
              '<label class="switch"><input type="checkbox"' + (ST.ai.skipSoldOut ? ' checked' : '') + ' data-ai-chk="skipSoldOut"><span class="track"></span><span>跳过零库存</span></label>' +
              '<label class="switch"><input type="checkbox"' + (ST.ai.matchPrefSize ? ' checked' : '') + ' data-ai-chk="matchPrefSize"><span class="track"></span><span>优先常用尺码</span></label>' +
              '<label class="switch" title="开启后将携带主图与各槽位 Top 候选实拍图给多模态模型做视觉看图精排（模型不支持时自动降级纯文本）"><input type="checkbox"' + (ST.ai.useVision ? ' checked' : '') + ' data-ai-chk="useVision"><span class="track"></span><span>视觉看图精排</span></label>' +
            '</div>' +
            '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
              aiScenePill('create_plan') +
              '<button class="btn btn-ai btn-sm" data-act="ai-run">' + ico('sparkles', 'sm') + ' 重新海选</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +

      (ST.ai.generating
        ? '<div class="ai-loading">正在从全候选池分槽海选并精排最优方案…</div>'
        : '<div class="card">' +
            '<div class="card-hd"><h2>推荐方案 <span class="sub tnum">' + plans.length + ' 套</span></h2>' + modeBadge + '</div>' +
            recallBannerHtml +
            (ST.ai.plansNotice ? '<div style="margin:10px 16px 0;padding:8px 11px;border-radius:7px;background:var(--warn-bg);border:1px solid var(--warn-border);color:var(--warn);font-size:12px">' + esc(ST.ai.plansNotice) + '</div>' : '') +
            '<div class="card-bd stack" style="gap:10px">' +
              (plans.length ? plans.map(function (pl, idx) {
                var isApplied = ST.ai.appliedId === pl.id;
                var matchList = Array.isArray(pl.matchItems) && pl.matchItems.length
                  ? pl.matchItems
                  : [
                      pl.outerPid ? { role: pl.outerRole || '搭配 1', pid: pl.outerPid, color: pl.outerColor } : null,
                      pl.shoePid ? { role: pl.shoeRole || '搭配 2', pid: pl.shoePid, color: pl.shoeColor } : null
                    ].filter(Boolean);
                var items = [{ role: '主品 · ' + (pl.mainRole || '核心'), pid: pl.mainPid, color: pl.mainColor, isMain: true }]
                  .concat(matchList.map(function (m) { return { role: m.role || '搭配', pid: m.pid, color: m.color, isMain: false }; }));
                var coverImg = pl.lookUrl || (pl.mainColor && pl.mainColor.image) || (PM[pl.mainPid] ? prodImg(PM[pl.mainPid]) : '');
                var paletteHtml = (pl.topColor || pl.bottomColor)
                  ? '<span style="display:inline-flex;align-items:center;gap:3px;vertical-align:middle" title="套装配色色板">' +
                      [pl.topColor, pl.innerColor, pl.bottomColor].filter(Boolean).map(function (hx) {
                        return '<i style="display:inline-block;width:10px;height:10px;border-radius:50%;border:1px solid rgba(15,23,42,.18);background:' + esc(hx) + '"></i>';
                      }).join('') +
                    '</span>'
                  : '';
                return '<div class="ai-plan' + (isApplied ? ' applied' : '') + '">' +
                  '<div class="ai-plan-look" data-act="zoom-look" data-url="' + esc(coverImg) + '" data-key="' + esc(pl.lookKey) + '">' +
                    (coverImg ? '<img src="' + esc(coverImg) + '" alt="搭配预览">' : '<div class="pv-look-empty">' + ico('sparkles', 'sm') + '</div>') +
                    '<span>' + pl.score + '%</span>' +
                  '</div>' +
                  '<div class="ai-plan-body">' +
                    '<div class="ai-plan-title">' +
                      (idx === 0 ? '<span class="tag tag-purple">首推</span>' : '<span class="tag tag-gray">#' + (idx + 1) + '</span>') +
                      '<span>' + esc(pl.name) + '</span>' +
                      paletteHtml +
                      (pl.sceneTag ? '<span class="tag tag-gray">' + esc(pl.sceneTag) + '</span>' : '') +
                      (pl.stockSummary ? '<span class="tag ' + (pl.allSpot ? 'tag-green' : 'tag-gray') + '">' + esc(pl.stockSummary) + '</span>' : '') +
                      (pl.recipeLabel ? '<span class="tag tag-blue">' + esc(pl.recipeLabel) + '</span>' : '') +
                      (isApplied ? '<span class="dot-status is-ok"><i></i>已采用</span>' : '') +
                    '</div>' +
                    '<div class="ai-plan-reason">' + esc(pl.reason) + '</div>' +
                    '<div class="ai-plan-items">' +
                      items.map(function (it) {
                        var p = PM[it.pid];
                        if (!p) return '';
                        return '<div class="ai-item-chip"><img src="' + esc((it.color && it.color.image) || prodImg(p)) + '" alt=""><div style="min-width:0"><div class="it-r">' + esc(it.role) + ' ' + colorChipHtml(it.color, it.isMain ? 'on' : '') + '</div><div class="it-n">' + esc(p.title) + '</div></div></div>';
                      }).join('') +
                    '</div>' +
                    '<div class="ai-plan-foot">' +
                      '<div class="ai-plan-nums">' +
                        '<b>NT$' + money(pl.bundlePrice) + '</b>' +
                        '<s>NT$' + money(pl.listTotal) + '</s>' +
                        '<span class="tag tag-pink">省 ' + money(pl.saving) + '</span>' +
                        '<span class="bundle-margin' + (pl.marginPct < ST.bundle.targetMargin ? ' is-low' : '') + '">毛利 ' + pl.marginPct.toFixed(1) + '%</span>' +
                      '</div>' +
                      '<div class="ai-plan-ops">' +
                        '<button class="btn btn-ghost btn-xs" data-act="ai-to-manual" data-plan="' + esc(pl.id) + '">手工微调</button>' +
                        '<button class="btn ' + (isApplied ? 'btn-ok-soft' : 'btn-primary') + ' btn-xs" data-act="ai-apply" data-plan="' + esc(pl.id) + '">' + (isApplied ? ico('check', 'sm') + ' 已采用' : '采用方案') + '</button>' +
                      '</div>' +
                    '</div>' +
                  '</div>' +
                '</div>';
              }).join('') : '<div style="text-align:center;padding:28px;color:var(--ink-3);font-size:13px">当前筛选条件下暂无满足部位互补、性别与季节兼容的组合，可切换为「全库候选」或调整件数/库存条件</div>') +
            '</div>' +
          '</div>'
      ) +
    '</div>';
  }

  function renderManualMode(combo) {
    var discountLabel = formatDiscFull(ST.bundle.rate);
    var lookKeys = Object.keys(ST.outfitLooks);

    return '<div class="stack">' +
      '<div class="card">' +
        '<div class="card-hd">' +
          '<h2>' + ico('sliders') + ' 基础规则</h2>' +
          '<label class="switch"><input type="checkbox"' + (ST.bundle.enabled ? ' checked' : '') + ' data-bind="tplEnabled"><span class="track"></span><span>' + (ST.bundle.enabled ? '已启用' : '已停用') + '</span></label>' +
        '</div>' +
        '<div class="card-bd">' +
          '<div class="form-grid-3">' +
            '<div class="field"><label>前台展示名称</label><input class="inp" value="' + esc(ST.bundle.name) + '" data-bind="tplName"></div>' +
            '<div class="field"><label>套装折扣（<b class="tnum">' + esc(discountLabel) + '</b>）</label>' +
              '<div class="disc-ctrl-row">' +
                '<input class="range" type="range" min="0.40" max="1.00" step="0.01" value="' + clampPairRate(ST.bundle.rate, 0.8) + '" data-bind="tplRate">' +
                '<div class="disc-num-wrap">' +
                  '<input class="disc-num-inp" id="manual_rate_zhe" type="number" min="4" max="10" step="0.1" value="' + rateToZhe(ST.bundle.rate) + '" aria-label="输入套装折扣">' +
                  '<span class="disc-num-unit">折</span>' +
                '</div>' +
              '</div>' +
              '<div class="qe-discount-pills">' +
                DISC_PRESETS.map(function (r) {
                  var active = Math.abs(clampPairRate(ST.bundle.rate, 0.8) - r) < 0.005;
                  return '<button type="button" class="qe-disc-btn' + (active ? ' on' : '') + '" data-act="manual-rate-preset" data-v="' + r + '">' + esc(formatDiscLabel(r)) + '</button>';
                }).join('') +
              '</div>' +
            '</div>' +
            '<div class="field"><label>每单限购</label><select class="sel" data-bind="maxPerOrder">' +
              [1, 2, 3, 5].map(function (n) { return '<option value="' + n + '"' + (ST.bundle.maxPerOrder === n ? ' selected' : '') + '>最多 ' + n + ' 套</option>'; }).join('') +
            '</select></div>' +
          '</div>' +
          (combo ? '<div class="margin-strip' + (combo.marginPass ? '' : ' fail') + '">' +
            '<span>' + (combo.marginPass ? '毛利达标（护栏 ≥ ' + ST.bundle.targetMargin + '%）' : '毛利低于 ' + ST.bundle.targetMargin + '%，建议调高折扣') + '</span>' +
            '<span class="tnum">套装价 <b>NT$' + money(combo.bundlePrice) + '</b> · 成本 NT$' + money(combo.costTotal) + ' · 毛利 <b>' + combo.marginPct.toFixed(1) + '%</b></span>' +
          '</div>' : '') +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-hd">' +
          '<h2>搭配槽位 <span class="sub">首位有货款为默认推荐</span></h2>' +
          '<button class="btn btn-ghost btn-xs" data-act="slot-add">' + ico('plus', 'sm') + ' 新增槽位</button>' +
        '</div>' +
        '<div class="card-bd stack" style="gap:10px">' +
          ST.bundle.slots.map(function (slot, sIdx) {
            var availCnt = sellablePoolFor(slot, null).length;
            return '<div class="slot-box">' +
              '<div class="slot-box-hd">' +
                '<span class="slot-idx">' + (sIdx + 1) + '</span>' +
                '<input class="inp" style="width:130px;height:26px" value="' + esc(slot.name) + '" data-slot-name="' + sIdx + '" placeholder="槽位名">' +
                '<span class="dot-status ' + (availCnt > 0 ? 'is-ok' : 'is-danger') + ' tnum"><i></i>可售 ' + availCnt + '/' + slot.pool.length + '</span>' +
                '<div style="margin-left:auto;display:flex;gap:5px">' +
                  '<button class="btn btn-primary btn-xs" data-act="open-picker" data-slot="' + sIdx + '">' + ico('plus', 'sm') + ' 添加商品</button>' +
                  (ST.bundle.slots.length > 1 ? '<button class="btn btn-subtle is-danger btn-xs" data-act="slot-del" data-slot="' + sIdx + '">删除</button>' : '') +
                '</div>' +
              '</div>' +
              '<div class="slot-list">' +
                slot.pool.map(function (pid, i) {
                  var p = PM[pid];
                  if (!p) return '';
                  var sold = isSoldOut(pid);
                  return '<div class="slot-prod-row' + (sold ? ' sold' : '') + '">' +
                    '<img src="' + esc(prodImg(p)) + '" alt="">' +
                    '<div class="sp-info">' +
                      '<div class="sp-t">' + (i === 0 ? '<span class="tag tag-pink" style="margin-right:5px">首推</span>' : '') + esc(p.title) + '</div>' +
                      '<div class="sp-m tnum">#' + pid + ' · 原价 NT$' + money(listPrice(p)) + ' · 成本 NT$' + money(costOf(pid)) + '</div>' +
                    '</div>' +
                    '<div class="sp-ops">' +
                      '<label class="switch danger"><input type="checkbox"' + (sold ? ' checked' : '') + ' data-act-sold="' + pid + '"><span class="track"></span><span>' + (sold ? '售完' : '在售') + '</span></label>' +
                      (i > 0 ? '<button class="btn btn-ghost btn-xs" data-act="pool-pin" data-slot="' + sIdx + '" data-i="' + i + '">置顶</button>' : '') +
                      (i > 0 ? '<button class="btn btn-subtle btn-xs" data-act="pool-move" data-slot="' + sIdx + '" data-i="' + i + '" data-d="-1">↑</button>' : '') +
                      (i < slot.pool.length - 1 ? '<button class="btn btn-subtle btn-xs" data-act="pool-move" data-slot="' + sIdx + '" data-i="' + i + '" data-d="1">↓</button>' : '') +
                      '<button class="btn btn-subtle is-danger btn-xs" data-act="pool-remove" data-slot="' + sIdx + '" data-pid="' + pid + '">移出</button>' +
                    '</div>' +
                  '</div>';
                }).join('') +
                (!slot.pool.length ? '<div style="text-align:center;color:var(--ink-3);padding:14px;font-size:12px">暂无商品，点击「添加商品」选品</div>' : '') +
              '</div>' +
            '</div>';
          }).join('') +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-hd">' +
          '<h2>整套上身图 <span class="sub tnum">' + lookKeys.length + ' 组</span></h2>' +
          '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
            '<button class="btn btn-ai btn-xs" data-act="regen-combo-look"' + (ST.regenComboLoading ? ' disabled' : '') + '>' + ico('sparkles', 'sm') + (ST.regenComboLoading ? ' 上传参考图生成中…' : ' 参考原图生成上身图') + '</button>' +
            '<button class="btn btn-ghost btn-xs" data-act="open-add-look">' + ico('plus', 'sm') + ' 新增组合图</button>' +
          '</div>' +
        '</div>' +
        '<div class="card-bd">' + (lookKeys.length ? '<div class="look-grid">' +
          lookKeys.map(function (k) {
            var url = ST.outfitLooks[k];
            var pids = k.split('_').map(Number);
            var names = pids.map(function (id) { return PM[id] ? PM[id].title.slice(0, 7) : '#' + id; }).join(' + ');
            return '<div class="look-card">' +
              '<div class="look-card-media" data-act="zoom-look" data-url="' + esc(url) + '" data-key="' + esc(k) + '">' +
                '<img src="' + esc(url) + '" alt="' + esc(k) + '"><span class="lc-key">' + esc(k) + '</span>' +
              '</div>' +
              '<div class="look-card-bd">' +
                '<div class="look-card-names">' + esc(names) + '</div>' +
                '<div class="look-card-ft">' +
                  '<label class="btn btn-ghost btn-xs" style="flex:1;cursor:pointer">替换<input type="file" accept="image/*" style="display:none" data-look-upload="' + esc(k) + '"></label>' +
                  '<button class="btn btn-subtle btn-xs" data-act="zoom-look" data-url="' + esc(url) + '" data-key="' + esc(k) + '">放大</button>' +
                '</div>' +
              '</div>' +
            '</div>';
          }).join('') +
        '</div>' : '<div style="text-align:center;color:var(--ink-3);padding:20px 12px;font-size:12.5px">暂无整套上身图，点击右上角「参考原图生成上身图」或「新增组合图」添加女装穿搭图</div>') + '</div>' +
      '</div>' +
    '</div>';
  }

  function allCategories() {
    var cats = ['all'];
    D.products.forEach(function (p) {
      var c = catOf(p.id);
      if (cats.indexOf(c) < 0) cats.push(c);
    });
    return cats;
  }

  function matchMultiIdsOrText(pids, textHay, rawKw) {
    var q = (rawKw || '').trim();
    if (!q) return true;
    var tokens = q.split(/[\s,，;；、]+/).map(function (t) { return t.replace(/^#/, '').trim(); }).filter(Boolean);
    var allNumeric = tokens.length > 0 && tokens.every(function (t) { return /^\d+$/.test(t); });
    if (allNumeric) {
      return tokens.some(function (tok) {
        return pids.some(function (id) { return String(id).indexOf(tok) > -1; });
      });
    }
    return textHay.toLowerCase().indexOf(q.toLowerCase()) > -1;
  }

  function pairListTotal(r) {
    var mp = PM[r.mainPid];
    if (!mp) return 0;
    var mc = pairMainColorOf(r);
    return listPrice(mp, mc) + (r.matchPids || []).reduce(function (sum, id) {
      return sum + (PM[id] ? listPrice(PM[id], pairMatchColorOf(r, id)) : 0);
    }, 0);
  }

  var DISC_PRESETS = [0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1.0];

  function clampPairRate(v, fallback) {
    var n = parseFloat(v);
    if (isNaN(n)) return fallback != null ? fallback : 0.8;
    return Math.round(Math.max(0.4, Math.min(1.0, n)) * 100) / 100;
  }

  function rateToZhe(rate) {
    return Math.round(clampPairRate(rate, 0.8) * 100) / 10;
  }

  function zheToRate(zhe, fallback) {
    var n = parseFloat(zhe);
    if (isNaN(n)) return fallback != null ? fallback : 0.8;
    var r = (n > 1.05) ? (n / 10) : n;
    return clampPairRate(r, fallback);
  }

  function formatDiscLabel(rate) {
    var r = clampPairRate(rate, 0.8);
    if (r >= 0.995) return '原价';
    return rateToZhe(r) + ' 折';
  }

  function formatDiscFull(rate) {
    var r = clampPairRate(rate, 0.8);
    if (r >= 0.995) return '原价（不打折）';
    return rateToZhe(r) + ' 折';
  }

  function discPillHtml(rec) {
    var rate = clampPairRate(typeof rec.rate === 'number' ? rec.rate : 0.8, 0.8);
    var isFull = rate >= 0.995;
    return '<button type="button" class="disc-pill-btn tnum' + (isFull ? ' is-full' : '') + '" data-act="open-discount-one" data-id="' + esc(rec.id) + '" title="点击单独设置此搭配折扣">' +
      esc(formatDiscLabel(rate)) + ico('edit', 'sm') +
    '</button>';
  }

  function pairBundlePrice(r) {
    var listTotal = pairListTotal(r);
    var rate = clampPairRate(typeof r.rate === 'number' ? r.rate : 0.8, 0.8);
    return Math.round(listTotal * rate / 10) * 10;
  }

  function filteredBundleRows(auditStatusOverride) {
    var targetAudit = auditStatusOverride || ST.auditTab;
    var kw = ST.listFilter.kw || '';
    var cat = ST.listFilter.cat || 'all';
    var minPStr = ST.listFilter.minPrice || '';
    var maxPStr = ST.listFilter.maxPrice || '';
    var minP = minPStr !== '' && !isNaN(Number(minPStr)) ? Number(minPStr) : null;
    var maxP = maxPStr !== '' && !isNaN(Number(maxPStr)) ? Number(maxPStr) : null;
    return ST.pairedSets.filter(function (r) {
      if (!PM[r.mainPid]) return false;
      var status = r.auditStatus === 'pending' ? 'pending' : 'approved';
      if (status !== targetAudit) return false;
      var pids = [r.mainPid].concat(r.matchPids);
      if (cat !== 'all') {
        var hasCat = pids.some(function (id) { return catOf(id) === cat; });
        if (!hasCat) return false;
      }
      var bp = pairBundlePrice(r);
      if (minP !== null && bp < minP) return false;
      if (maxP !== null && bp > maxP) return false;
      var mp = PM[r.mainPid];
      var textHay = [
        r.code || '',
        String(r.mainPid),
        mp.title,
        r.name,
        r.tplName || '',
        r.matchPids.map(function (id) { return '#' + id + ' ' + (PM[id] ? PM[id].title : ''); }).join(' ')
      ].join(' ');
      return matchMultiIdsOrText(pids, textHay, kw);
    });
  }

  function renderBundlesListView() {
    var isPending = ST.auditTab === 'pending';
    var kw = ST.listFilter.kw || '';
    var cat = ST.listFilter.cat || 'all';
    var minPStr = ST.listFilter.minPrice || '';
    var maxPStr = ST.listFilter.maxPrice || '';
    var hasPriceFilter = minPStr !== '' || maxPStr !== '';
    var showPriceRow = !!ST.listPriceOpen || hasPriceFilter;
    var cats = allCategories();
    var rows = filteredBundleRows();
    var viewMode = ST.listViewMode === 'table' ? 'table' : 'grid';

    var chkMap = ST.bundleChecked || {};
    var checkedIds = rows.filter(function (r) { return !!chkMap[r.id]; }).map(function (r) { return r.id; });
    var allChecked = rows.length > 0 && checkedIds.length === rows.length;
    var hasAnyFilter = !!(kw || cat !== 'all' || hasPriceFilter);

    var emptyHtml = '<div class="empty-state">' +
      '<h3>' + (isPending ? '没有待审核搭配' : '没有符合条件的搭配方案') + '</h3>' +
      '<p>' + (isPending ? '前往「待搭配商品」发起 AI 生成或手工选品搭配' : '尝试调整品类、价格范围或清空搜索关键词') + '</p>' +
      '<div style="display:inline-flex;gap:8px">' +
        (hasAnyFilter ? '<button class="btn btn-ghost btn-sm" data-act="clear-filter">重置筛选</button>' : '') +
        (isPending ? '<button class="btn btn-primary btn-sm" data-act="nav-todo">前往待搭配商品 →</button>' : '<button class="btn btn-primary btn-sm" data-act="open-create">' + ico('plus', 'sm') + ' 新建搭配</button>') +
      '</div>' +
    '</div>';

    var gridHtml = rows.length
      ? '<div class="bundle-grid">' +
          rows.map(function (r) {
            var mp = PM[r.mainPid];
            var pids = [r.mainPid].concat(r.matchPids);
            var listTotal = pairListTotal(r);
            var costTotal = pids.reduce(function (sum, id) { return sum + costOf(id); }, 0);
            var rate = typeof r.rate === 'number' ? r.rate : 0.8;
            var bundlePrice = Math.round(listTotal * rate / 10) * 10;
            var saving = Math.max(0, listTotal - bundlePrice);
            var marginPct = bundlePrice > 0 ? ((bundlePrice - costTotal) / bundlePrice) * 100 : 0;
            var look = resolveOutfitLook(pids);
            var discLabel = Math.round(rate * 100) / 10;
            var genImgs = Array.isArray(r.genImages) && r.genImages.length ? r.genImages : ['model'];
            var hasFlatlay = genImgs.indexOf('flatlay') > -1;
            var hasModel = genImgs.indexOf('model') > -1;
            var flatlayItems = pids.slice(0, 4).map(function (id) { return PM[id]; }).filter(Boolean);
            var rMainColor = pairMainColorOf(r);
            var mainFallbackImg = (rMainColor && rMainColor.image) || prodImg(mp);
            var hasGenFlatlay = Boolean(r.flatlayUrl && (String(r.flatlayUrl).indexOf('/generated/') === 0 || String(r.flatlayUrl).indexOf('data:image/') === 0 || (r.flatlayUrl !== mainFallbackImg && r.flatlayUrl !== prodImg(mp))));
            var isSel = !!chkMap[r.id];

            var flatlaySlot = hasFlatlay
              ? '<div class="bundle-media-slot is-flatlay-slot" title="点击放大摆拍图" data-act="zoom-look" data-url="' + esc(r.flatlayUrl || mainFallbackImg) + '" data-key="摆拍图 · ' + esc(r.code || '') + '">' +
                  '<div class="bundle-img-stage">' +
                    ((hasGenFlatlay || flatlayItems.length <= 1)
                      ? '<img src="' + esc(r.flatlayUrl || mainFallbackImg) + '" alt="摆拍图">'
                      : '<div class="flatlay-collage">' + flatlayItems.map(function (fp) {
                          var fc = fp.id === r.mainPid ? rMainColor : pairMatchColorOf(r, fp.id);
                          return '<img src="' + esc((fc && fc.image) || prodImg(fp)) + '" alt="">';
                        }).join('') + '</div>') +
                  '</div>' +
                  '<span class="bundle-slot-bar">' + (hasGenFlatlay ? 'AI 摆拍' : '摆拍') + '</span>' +
                '</div>'
              : '';
            var modelImgUrl = sanitizeLookUrl(r.modelLookUrl || look.url);
            var modelSlot = hasModel
              ? (modelImgUrl
                ? '<div class="bundle-media-slot is-model-slot" title="点击放大模特图" data-act="zoom-look" data-url="' + esc(modelImgUrl) + '" data-key="模特图 · ' + esc(r.matchedModel ? r.matchedModel.code + ' ' + r.matchedModel.name : look.key) + '">' +
                    '<div class="bundle-img-stage">' +
                      '<img src="' + esc(modelImgUrl) + '" alt="全身搭配图">' +
                    '</div>' +
                    '<span class="bundle-slot-bar">模特</span>' +
                  '</div>'
                : '<div class="bundle-media-slot is-model-slot" title="点击基于真实商品图生成模特上身图" data-act="regen-pair-img" data-id="' + esc(r.id) + '">' +
                    '<div class="bundle-img-stage">' +
                      '<div class="bundle-img-empty">' + ico('sparkles', 'sm') + '<span>待生成<br>模特图</span></div>' +
                    '</div>' +
                    '<span class="bundle-slot-bar">模特</span>' +
                  '</div>')
              : '';

            var statusDot = isPending
              ? '<span class="dot-status is-warn"><i></i>待审核</span>'
              : (r.isLive
                ? '<span class="dot-status is-ok"><i></i>前台生效</span>'
                : (r.enabled ? '<span class="dot-status"><i></i>就绪</span>' : '<span class="dot-status"><i></i>已停用</span>'));

            var regenBtnHtml = '<button class="btn btn-subtle btn-icon sm" data-act="regen-pair-img" data-id="' + esc(r.id) + '"' +
              (ST.regenPairImgId === r.id ? ' disabled' : '') +
              ' title="上传套装商品实拍图作为参考图重新生成搭配图">' + ico('sparkles', 'sm') + '</button>';
            var renameBtnHtml = '<button class="btn btn-subtle btn-xs" data-act="rename-outfit-set" data-id="' + esc(r.id) + '"' +
              (ST.renamingPairId === r.id ? ' disabled' : '') +
              ' title="一键生成消费者友好的精品套装名">' + (ST.renamingPairId === r.id ? '命名中…' : 'AI重命名') + '</button>';

            return '<div class="bundle-card' + (!isPending && !r.enabled ? ' is-off' : '') + (isSel ? ' is-selected' : '') + '">' +
              '<div class="bundle-media' + (hasFlatlay && hasModel ? ' is-dual' : '') + '">' +
                modelSlot + flatlaySlot +
              '</div>' +
              '<div class="bundle-bd">' +
                '<div class="bundle-top">' +
                  '<div class="bundle-top-l">' +
                    '<input type="checkbox"' + (isSel ? ' checked' : '') + ' data-bundle-chk="' + esc(r.id) + '" aria-label="选择 ' + esc(r.code || '') + '">' +
                    '<button type="button" class="dp-code" data-act="copy-text" data-copy="' + esc(r.code || 'DP-1000') + '" title="点击复制编号">' + esc(r.code || 'DP-1000') + '</button>' +
                    outfitGenderTagHtml(r.mainPid, r.matchPids) +
                    statusDot +
                    '<span class="tag ' + (r.source === 'ai' ? 'tag-purple' : 'tag-gray') + '">' + (r.source === 'ai' ? 'AI' : '手工') + '</span>' +
                    (r.sceneTag ? '<span class="tag tag-gray">' + esc(r.sceneTag) + '</span>' : '') +
                  '</div>' +
                  (!isPending
                    ? '<label class="switch" title="切换启用状态"><input type="checkbox"' + (r.enabled ? ' checked' : '') + ' data-pair-toggle="' + esc(r.id) + '"><span class="track"></span></label>'
                    : '<button type="button" class="btn btn-subtle btn-xs" data-act="open-fast-review" data-id="' + esc(r.id) + '" title="在速审模式中查看">' + ico('zap', 'sm') + ' 速审</button>') +
                '</div>' +

                '<div>' +
                  '<div class="bundle-title" data-act="quick-edit-pair" data-id="' + esc(r.id) + '" title="点击快捷编辑名称与折扣">' + esc(r.name) + '</div>' +
                  '<div class="bundle-meta tnum">' +
                    discPillHtml(r) + '<span>·</span><span>' + pids.length + ' 件套</span><span>·</span><span>' + esc(r.updatedAt || '刚刚') + '</span>' +
                    (r.matchedModel && r.matchedModel.code ? '<span>·</span><span>' + esc(r.matchedModel.code) + '</span>' : '') +
                  '</div>' +
                '</div>' +

                '<div class="bundle-items">' +
                  '<div class="bundle-item pp-clickable" data-act="preview-product" data-pid="' + mp.id + '" title="点击预览商品详情">' +
                    '<img src="' + esc((rMainColor && rMainColor.image) || prodImg(mp)) + '" alt="">' +
                    '<span class="bi-role is-main">主</span>' +
                    '<span class="bi-t">' + esc(mp.title) + '</span>' +
                    colorChipHtml(rMainColor) +
                    '<span class="bi-price">NT$' + money(listPrice(mp, rMainColor)) + '</span>' +
                  '</div>' +
                  r.matchPids.map(function (id) {
                    var p = PM[id];
                    if (!p) return '';
                    var mc = pairMatchColorOf(r, id);
                    return '<div class="bundle-item pp-clickable" data-act="preview-product" data-pid="' + id + '" title="点击预览商品详情">' +
                      '<img src="' + esc((mc && mc.image) || prodImg(p)) + '" alt="">' +
                      '<span class="bi-role">搭</span>' +
                      '<span class="bi-t">' + esc(p.title) + '</span>' +
                      colorChipHtml(mc) +
                      '<span class="bi-price">NT$' + money(listPrice(p, mc)) + '</span>' +
                    '</div>';
                  }).join('') +
                '</div>' +

                '<div class="bundle-ft">' +
                  '<div class="bundle-price-inline">' +
                    '<b>NT$' + money(bundlePrice) + '</b>' +
                    '<s>NT$' + money(listTotal) + '</s>' +
                    '<span class="bundle-margin' + (marginPct < ST.bundle.targetMargin ? ' is-low' : '') + '">毛利 ' + marginPct.toFixed(0) + '%</span>' +
                  '</div>' +
                  '<div class="pg-ops">' +
                    (isPending
                      ? '<button class="btn btn-primary btn-xs" data-act="approve-pair" data-id="' + esc(r.id) + '">' + ico('check', 'sm') + ' 通过</button>' +
                        renameBtnHtml +
                        regenBtnHtml +
                        '<button class="btn btn-subtle btn-icon sm" data-act="quick-edit-pair" data-id="' + esc(r.id) + '" title="快捷编辑">' + ico('sliders', 'sm') + '</button>' +
                        '<button class="btn btn-subtle btn-icon sm" data-act="edit-pair" data-id="' + esc(r.id) + '" title="完整编辑器">' + ico('edit', 'sm') + '</button>' +
                        '<button class="btn btn-subtle is-danger btn-icon sm" data-act="del-pair" data-id="' + esc(r.id) + '" title="删除">' + ico('trash', 'sm') + '</button>'
                      : (r.isLive
                          ? '<button class="btn btn-ghost btn-xs" data-act="publish-pair" data-id="' + esc(r.id) + '">重同步</button>'
                          : '<button class="btn btn-brand btn-xs" data-act="publish-pair" data-id="' + esc(r.id) + '">发布前台</button>') +
                        renameBtnHtml +
                        regenBtnHtml +
                        '<button class="btn btn-subtle btn-icon sm" data-act="quick-edit-pair" data-id="' + esc(r.id) + '" title="快捷编辑名称/折扣">' + ico('sliders', 'sm') + '</button>' +
                        '<button class="btn btn-subtle btn-icon sm" data-act="edit-pair" data-id="' + esc(r.id) + '" title="完整编辑器">' + ico('edit', 'sm') + '</button>' +
                        '<button class="btn btn-subtle btn-icon sm" data-act="reject-pair" data-id="' + esc(r.id) + '" title="退回待审核">' + ico('undo', 'sm') + '</button>' +
                        '<button class="btn btn-subtle is-danger btn-icon sm" data-act="del-pair" data-id="' + esc(r.id) + '" title="删除">' + ico('trash', 'sm') + '</button>') +
                  '</div>' +
                '</div>' +
              '</div>' +
            '</div>';
          }).join('') +
        '</div>'
      : emptyHtml;

    var tableHtml = rows.length
      ? '<div class="pg-card"><div class="pg-tbl-wrap"><table class="pg-tbl pg-tbl-sticky-ops">' +
          '<thead><tr>' +
            '<th style="width:36px"><input type="checkbox"' + (allChecked ? ' checked' : '') + ' data-bundle-chk-all="1" aria-label="全选"></th>' +
            '<th>搭配方案</th>' +
            '<th>主商品</th>' +
            '<th>搭配单品</th>' +
            '<th>价格与毛利</th>' +
            '<th>状态</th>' +
            '<th>操作</th>' +
          '</tr></thead>' +
          '<tbody>' +
            rows.map(function (r) {
              var mp = PM[r.mainPid];
              var pids = [r.mainPid].concat(r.matchPids);
              var listTotal = pairListTotal(r);
              var costTotal = pids.reduce(function (sum, id) { return sum + costOf(id); }, 0);
              var rate = typeof r.rate === 'number' ? r.rate : 0.8;
              var bundlePrice = Math.round(listTotal * rate / 10) * 10;
              var marginPct = bundlePrice > 0 ? ((bundlePrice - costTotal) / bundlePrice) * 100 : 0;
              var look = resolveOutfitLook(pids);
              var discLabel = Math.round(rate * 100) / 10;
              var rMainColor = pairMainColorOf(r);
              var isSel = !!chkMap[r.id];
              var tblLookUrl = sanitizeLookUrl(r.modelLookUrl || look.url);
              var tblThumbUrl = tblLookUrl || ((rMainColor && rMainColor.image) || prodImg(mp));

              return '<tr class="' + (!isPending && !r.enabled ? 'is-off' : '') + (isSel ? ' is-selected' : '') + '">' +
                '<td><input type="checkbox"' + (isSel ? ' checked' : '') + ' data-bundle-chk="' + esc(r.id) + '"></td>' +
                '<td><div class="pg-look-cell">' +
                  '<div class="look-box" data-act="zoom-look" data-url="' + esc(tblThumbUrl) + '" data-key="' + esc(r.code || '') + '">' +
                    '<img src="' + esc(tblThumbUrl) + '" alt="">' +
                  '</div>' +
                  '<div style="min-width:0">' +
                    '<div style="display:flex;align-items:center;gap:5px;margin-bottom:2px">' +
                      '<button type="button" class="dp-code" data-act="copy-text" data-copy="' + esc(r.code || 'DP-1000') + '" title="点击复制编号">' + esc(r.code || 'DP-1000') + '</button>' +
                      '<span class="tag ' + (r.source === 'ai' ? 'tag-purple' : 'tag-gray') + '">' + (r.source === 'ai' ? 'AI' : '手工') + '</span>' +
                    '</div>' +
                    '<div class="pg-look-t pp-clickable" data-act="quick-edit-pair" data-id="' + esc(r.id) + '" title="点击快捷编辑">' + esc(r.name) + '</div>' +
                    '<div class="pg-look-s tnum" style="display:flex;align-items:center;gap:6px;margin-top:2px">' + discPillHtml(r) + '<span>' + esc(r.updatedAt || '刚刚') + '</span></div>' +
                  '</div>' +
                '</div></td>' +
                '<td><div class="pg-chips"><span class="pg-chip pp-clickable" data-act="preview-product" data-pid="' + mp.id + '"><img src="' + esc((rMainColor && rMainColor.image) || prodImg(mp)) + '" alt=""><span>' + esc(mp.title) + '</span>' + colorChipHtml(rMainColor) + '</span></div>' +
                  '<div class="pg-look-s tnum">#' + mp.id + ' · NT$' + money(listPrice(mp, rMainColor)) + '</div>' +
                '</td>' +
                '<td><div class="pg-chips">' +
                  r.matchPids.map(function (id) {
                    var p = PM[id];
                    if (!p) return '';
                    var mc = pairMatchColorOf(r, id);
                    return '<span class="pg-chip pp-clickable" data-act="preview-product" data-pid="' + id + '"><img src="' + esc((mc && mc.image) || prodImg(p)) + '" alt=""><span>' + esc(p.title) + '</span>' + colorChipHtml(mc) + '</span>';
                  }).join('') +
                '</div></td>' +
                '<td class="tnum" style="white-space:nowrap">' +
                  '<div><b>NT$' + money(bundlePrice) + '</b> <s style="color:var(--ink-3);font-size:11px">NT$' + money(listTotal) + '</s></div>' +
                  '<div class="bundle-margin' + (marginPct < ST.bundle.targetMargin ? ' is-low' : '') + '">毛利 ' + marginPct.toFixed(1) + '%</div>' +
                '</td>' +
                (isPending
                  ? '<td style="white-space:nowrap"><span class="dot-status is-warn"><i></i>待审核</span></td>'
                  : '<td style="white-space:nowrap"><div style="display:flex;align-items:center;gap:8px"><label class="switch"><input type="checkbox"' + (r.enabled ? ' checked' : '') + ' data-pair-toggle="' + esc(r.id) + '"><span class="track"></span></label>' + (r.isLive ? '<span class="dot-status is-ok"><i></i>生效中</span>' : '') + '</div></td>') +
                '<td><div class="pg-ops">' +
                  (isPending
                    ? '<button class="btn btn-primary btn-xs" data-act="approve-pair" data-id="' + esc(r.id) + '">通过</button>' +
                      '<button class="btn btn-subtle btn-xs" data-act="open-discount-one" data-id="' + esc(r.id) + '">设折扣</button>' +
                      '<button class="btn btn-subtle btn-xs" data-act="edit-pair" data-id="' + esc(r.id) + '">编辑</button>' +
                      '<button class="btn btn-subtle is-danger btn-icon sm" data-act="del-pair" data-id="' + esc(r.id) + '" title="删除">' + ico('trash', 'sm') + '</button>'
                    : (r.isLive
                        ? '<button class="btn btn-ghost btn-xs" data-act="publish-pair" data-id="' + esc(r.id) + '">重同步</button>'
                        : '<button class="btn btn-brand btn-xs" data-act="publish-pair" data-id="' + esc(r.id) + '">发布</button>') +
                      '<button class="btn btn-subtle btn-xs" data-act="open-discount-one" data-id="' + esc(r.id) + '">设折扣</button>' +
                      '<button class="btn btn-subtle btn-xs" data-act="edit-pair" data-id="' + esc(r.id) + '">编辑</button>' +
                      '<button class="btn btn-subtle btn-icon sm" data-act="reject-pair" data-id="' + esc(r.id) + '" title="退回待审核">' + ico('undo', 'sm') + '</button>' +
                      '<button class="btn btn-subtle is-danger btn-icon sm" data-act="del-pair" data-id="' + esc(r.id) + '" title="删除">' + ico('trash', 'sm') + '</button>') +
                '</div></td>' +
              '</tr>';
            }).join('') +
          '</tbody>' +
        '</table></div></div>'
      : emptyHtml;

    var bulkBarHtml = checkedIds.length
      ? '<div class="bulk-bar">' +
          '<span class="bulk-count">已选 ' + checkedIds.length + ' 套</span>' +
          '<span class="bulk-div"></span>' +
          '<button type="button" class="bulk-btn is-brand" data-act="open-discount-bulk">' + ico('percent', 'sm') + ' 批量设折扣</button>' +
          (isPending
            ? '<button type="button" class="bulk-btn is-primary" data-act="bulk-bundle-approve">' + ico('check', 'sm') + ' 批量通过</button>'
            : '<button type="button" class="bulk-btn" data-act="bulk-bundle-enable">批量启用</button>' +
              '<button type="button" class="bulk-btn" data-act="bulk-bundle-disable">批量停用</button>' +
              '<button type="button" class="bulk-btn" data-act="bulk-bundle-reject">退回待审</button>') +
          '<button type="button" class="bulk-btn is-danger" data-act="bulk-bundle-delete">' + ico('trash', 'sm') + ' 批量删除</button>' +
          '<button type="button" class="bulk-clear" data-act="bulk-bundle-clear">清空 <span class="kbd dark">Esc</span></button>' +
        '</div>'
      : '';

    return '<div class="stack">' +
      '<div class="toolbar">' +
        '<div class="toolbar-l">' +
          (rows.length
            ? '<label class="toolbar-chk-pill" title="全选/取消全选当前列表搭配"><input type="checkbox"' + (allChecked ? ' checked' : '') + ' data-bundle-chk-all="1"><span>全选</span></label>'
            : '') +
          '<div class="seg-group">' +
            cats.map(function (c) {
              return '<button type="button" class="seg-btn' + (cat === c ? ' on' : '') + '" data-act="list-cat-pill" data-v="' + esc(c) + '">' + (c === 'all' ? '全部' : esc(c)) + '</button>';
            }).join('') +
          '</div>' +
          '<button type="button" class="btn ' + (showPriceRow ? 'btn-ghost' : 'btn-subtle') + ' btn-sm" data-act="toggle-list-price">' +
            ico('filter', 'sm') + ' 价格' + (hasPriceFilter ? ' · 已设' : '') +
          '</button>' +
          (hasAnyFilter ? '<button type="button" class="btn btn-subtle btn-xs" data-act="clear-filter">重置</button>' : '') +
          '<span class="pg-m tnum">共 ' + rows.length + ' 套</span>' +
        '</div>' +
        '<div class="toolbar-r">' +
          renderSearchBox('list_kw', kw, '搜索编号 / 商品ID / 名称…', 240) +
          (isPending && rows.length
            ? '<button type="button" class="btn btn-brand btn-sm" data-act="open-fast-review" title="快捷键 R">' + ico('zap', 'sm') + ' 极速审核 <span class="kbd dark">R</span></button>' +
              '<button type="button" class="btn btn-ghost btn-sm" data-act="approve-all">全部通过</button>'
            : '') +
          '<div class="seg-group" title="按 V 切换视图">' +
            '<button type="button" class="seg-btn' + (viewMode === 'grid' ? ' on' : '') + '" style="padding:0 8px" data-act="switch-list-view" data-v="grid" aria-label="卡片视图">' + ico('grid', 'sm') + '</button>' +
            '<button type="button" class="seg-btn' + (viewMode === 'table' ? ' on' : '') + '" style="padding:0 8px" data-act="switch-list-view" data-v="table" aria-label="列表视图">' + ico('list', 'sm') + '</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      (showPriceRow
        ? '<div class="filter-strip">' +
            '<span class="strip-lbl">套装价范围 (NT$)</span>' +
            '<input class="inp tnum" id="list_min_p" type="number" min="0" style="width:100px;height:28px" placeholder="最低价" value="' + esc(minPStr) + '">' +
            '<span style="color:var(--ink-3)">—</span>' +
            '<input class="inp tnum" id="list_max_p" type="number" min="0" style="width:100px;height:28px" placeholder="最高价" value="' + esc(maxPStr) + '">' +
            '<div style="display:flex;gap:4px;margin-left:4px">' +
              '<button type="button" class="qe-disc-btn" data-act="list-price-preset" data-min="" data-max="1500">1,500 以下</button>' +
              '<button type="button" class="qe-disc-btn" data-act="list-price-preset" data-min="1500" data-max="2500">1,500–2,500</button>' +
              '<button type="button" class="qe-disc-btn" data-act="list-price-preset" data-min="2500" data-max="">2,500 以上</button>' +
            '</div>' +
          '</div>'
        : '') +
      (viewMode === 'table' ? tableHtml : gridHtml) +
      bulkBarHtml +
    '</div>';
  }

  function collectCategoryCascadeOpts(c1, c2) {
    var cat1Opts = ['all'];
    var cat2Opts = ['all'];
    var cat3Opts = ['all'];
    var src = (HAS_API && Array.isArray(ST.productCategories) && ST.productCategories.length)
      ? ST.productCategories
      : D.products.map(function (p) { return catPathOf(p.id); });
    src.forEach(function (path) {
      var p1 = (path && path[0]) || '其他';
      var p2 = (path && path[1]) || '其他';
      var p3 = (path && path[2]) || '其他';
      if (cat1Opts.indexOf(p1) < 0) cat1Opts.push(p1);
      if ((c1 === 'all' || p1 === c1) && cat2Opts.indexOf(p2) < 0) cat2Opts.push(p2);
      if ((c1 === 'all' || p1 === c1) && (c2 === 'all' || p2 === c2) && cat3Opts.indexOf(p3) < 0) cat3Opts.push(p3);
    });
    return { cat1Opts: cat1Opts, cat2Opts: cat2Opts, cat3Opts: cat3Opts };
  }

  function renderPagerHtml(actName, page, totalPages, total, pageSize, itemCount, loading) {
    var curPage = Math.max(1, Number(page) || 1);
    var tp = Math.max(1, Number(totalPages) || 1);
    var tot = Math.max(0, Number(total) || 0);
    var sz = Math.max(1, Number(pageSize) || 20);
    var startRow = tot > 0 && itemCount > 0 ? ((curPage - 1) * sz + 1) : 0;
    var endRow = startRow ? (startRow + itemCount - 1) : 0;
    return '<div class="wn-pager">' +
      '<span class="tnum">当前显示 ' + (startRow ? (startRow + ' - ' + endRow) : '0') + ' 条，共 ' + money(tot) + ' 款 · 第 ' + curPage + ' / ' + tp + ' 页</span>' +
      '<div class="wn-pager-btns">' +
        '<button type="button" class="btn btn-ghost btn-xs" data-act="' + esc(actName) + '" data-v="1"' + (curPage <= 1 || loading ? ' disabled' : '') + '>首页</button>' +
        '<button type="button" class="btn btn-ghost btn-xs" data-act="' + esc(actName) + '" data-v="' + Math.max(1, curPage - 1) + '"' + (curPage <= 1 || loading ? ' disabled' : '') + '>上一页</button>' +
        '<button type="button" class="btn btn-ghost btn-xs" data-act="' + esc(actName) + '" data-v="' + Math.min(tp, curPage + 1) + '"' + (curPage >= tp || loading ? ' disabled' : '') + '>下一页</button>' +
        '<button type="button" class="btn btn-ghost btn-xs" data-act="' + esc(actName) + '" data-v="' + tp + '"' + (curPage >= tp || loading ? ' disabled' : '') + '>末页</button>' +
      '</div>' +
    '</div>';
  }

  function filteredTodoProducts() {
    if (HAS_API && ST.todoProdPage && ST.todoProdPage.loaded) {
      return ST.todoProdPage.items || [];
    }
    var kw = ST.todoFilter.kw || '';
    var c1 = ST.todoFilter.cat1 || 'all';
    var c2 = ST.todoFilter.cat2 || 'all';
    var c3 = ST.todoFilter.cat3 || 'all';
    return D.products.filter(function (p) {
      var path = catPathOf(p.id);
      if (c1 !== 'all' && path[0] !== c1) return false;
      if (c2 !== 'all' && path[1] !== c2) return false;
      if (c3 !== 'all' && path[2] !== c3) return false;
      var hay = String(p.id) + ' ' + p.title + ' ' + brandOf(p.id) + ' ' + path.join(' ');
      return matchMultiIdsOrText([p.id], hay, kw);
    });
  }

  function filteredExtProducts() {
    if (HAS_API && ST.extProdPage && ST.extProdPage.loaded) {
      return ST.extProdPage.items || [];
    }
    var kw = ST.extFilter.kw || '';
    var c1 = ST.extFilter.cat1 || 'all';
    var c2 = ST.extFilter.cat2 || 'all';
    var c3 = ST.extFilter.cat3 || 'all';
    var extSet = {};
    ST.extLibPids.forEach(function (id) { extSet[id] = true; });
    return D.products.filter(function (p) {
      if (!extSet[p.id]) return false;
      var path = catPathOf(p.id);
      if (c1 !== 'all' && path[0] !== c1) return false;
      if (c2 !== 'all' && path[1] !== c2) return false;
      if (c3 !== 'all' && path[2] !== c3) return false;
      var hay = String(p.id) + ' ' + p.title + ' ' + brandOf(p.id) + ' ' + path.join(' ');
      return matchMultiIdsOrText([p.id], hay, kw);
    });
  }

  function renderExtendedLibView() {
    var kw = ST.extFilter.kw || '';
    var c1 = ST.extFilter.cat1 || 'all';
    var c2 = ST.extFilter.cat2 || 'all';
    var c3 = ST.extFilter.cat3 || 'all';
    var curPageSize = Math.max(10, Number(ST.extFilter.pageSize) || 20);
    var catRes = collectCategoryCascadeOpts(c1, c2);
    var cat1Opts = catRes.cat1Opts;
    var cat2Opts = catRes.cat2Opts;
    var cat3Opts = catRes.cat3Opts;

    var list = filteredExtProducts();
    var totalCount = (HAS_API && ST.extProdPage.loaded) ? ST.extProdPage.total : list.length;

    return '<div class="stack">' +
      '<div class="toolbar">' +
        '<div class="toolbar-l">' +
          '<select class="sel" data-ext-filter="cat1">' +
            cat1Opts.map(function (c) {
              return '<option value="' + esc(c) + '"' + (c1 === c ? ' selected' : '') + '>' + (c === 'all' ? '一级品类' : esc(c)) + '</option>';
            }).join('') +
          '</select>' +
          '<select class="sel" data-ext-filter="cat2">' +
            cat2Opts.map(function (c) {
              return '<option value="' + esc(c) + '"' + (c2 === c ? ' selected' : '') + '>' + (c === 'all' ? '二级品类' : esc(c)) + '</option>';
            }).join('') +
          '</select>' +
          '<select class="sel" data-ext-filter="cat3">' +
            cat3Opts.map(function (c) {
              return '<option value="' + esc(c) + '"' + (c3 === c ? ' selected' : '') + '>' + (c === 'all' ? '三级品类' : esc(c)) + '</option>';
            }).join('') +
          '</select>' +
          (HAS_API
            ? '<select class="sel" data-ext-filter="pageSize" style="width:94px">' +
                [20, 50, 100].map(function (sz) {
                  return '<option value="' + sz + '"' + (curPageSize === sz ? ' selected' : '') + '>' + sz + ' 条/页</option>';
                }).join('') +
              '</select>'
            : '') +
          '<span class="pg-m tnum">共 ' + money(totalCount) + ' 款 · 仅作附属搭配池</span>' +
        '</div>' +
        '<div class="toolbar-r">' +
          renderSearchBox('ext_kw', kw, '搜索商品ID / 名称…', 230) +
          '<button class="btn btn-primary btn-sm" data-act="open-add-ext-modal">' + ico('plus', 'sm') + ' 添加商品</button>' +
        '</div>' +
      '</div>' +

      '<div class="pg-card"><div class="pg-tbl-wrap"><table class="pg-tbl pg-tbl-sticky-ops">' +
        '<thead><tr>' +
          '<th>商品</th>' +
          '<th>品类 / 品牌</th>' +
          '<th>售价</th>' +
          '<th>操作</th>' +
        '</tr></thead>' +
        '<tbody>' +
          (ST.extProdPage.loading
            ? renderTableSkeleton(4, 5, false)
            : (list.length
              ? list.map(function (p) {
                  var path = catPathOf(p.id);
                  return '<tr>' +
                    '<td><div class="pg-prod pp-clickable" data-act="preview-product" data-pid="' + p.id + '" title="点击预览商品详情">' +
                      '<img src="' + esc(prodImg(p)) + '" alt="">' +
                      '<div style="min-width:0">' +
                        '<div class="pg-t">' + esc(p.title) + '</div>' +
                        '<div class="pg-m tnum">#' + p.id + '</div>' +
                        colorSwatchesInline(p.id) +
                      '</div>' +
                    '</div></td>' +
                    '<td><div class="cat-crumb"><span>' + esc(path[0]) + '</span><span class="cat-sep">/</span><span>' + esc(path[1]) + '</span><span class="cat-sep">/</span><span class="cat-leaf">' + esc(path[2]) + '</span></div>' +
                      '<div class="pg-m">' + esc(brandOf(p.id)) + '</div></td>' +
                    '<td class="tnum" style="white-space:nowrap"><b>NT$' + money(p.minPrice || listPrice(p)) + '</b></td>' +
                    '<td><div class="pg-ops">' +
                      '<button class="btn btn-subtle btn-xs" data-act="preview-product" data-pid="' + p.id + '">预览</button>' +
                      '<button class="btn btn-subtle is-danger btn-xs" data-act="ext-remove" data-pid="' + p.id + '">移出</button>' +
                    '</div></td>' +
                  '</tr>';
                }).join('')
              : '<tr><td colspan="4" style="text-align:center;padding:34px;color:var(--ink-3)">扩展库暂无符合条件的商品</td></tr>')) +
        '</tbody>' +
      '</table></div>' +
      (HAS_API
        ? renderPagerHtml('ext-prod-page', ST.extProdPage.page, ST.extProdPage.totalPages, totalCount, curPageSize, list.length, ST.extProdPage.loading)
        : '') +
      '</div>' +
    '</div>';
  }

  function renderTodoProductsView() {
    var kw = ST.todoFilter.kw || '';
    var c1 = ST.todoFilter.cat1 || 'all';
    var c2 = ST.todoFilter.cat2 || 'all';
    var c3 = ST.todoFilter.cat3 || 'all';
    var curPageSize = Math.max(10, Number(ST.todoFilter.pageSize) || 20);
    var checkedMap = ST.todoFilter.checked || {};

    var catRes = collectCategoryCascadeOpts(c1, c2);
    var cat1Opts = catRes.cat1Opts;
    var cat2Opts = catRes.cat2Opts;
    var cat3Opts = catRes.cat3Opts;

    var countsByProd = {};
    ST.pairedSets.forEach(function (r) {
      if (!countsByProd[r.mainPid]) countsByProd[r.mainPid] = { approved: 0, pending: 0 };
      if (r.auditStatus === 'pending') countsByProd[r.mainPid].pending++;
      else countsByProd[r.mainPid].approved++;
    });

    var list = filteredTodoProducts();
    var totalCount = (HAS_API && ST.todoProdPage.loaded) ? ST.todoProdPage.total : list.length;
    var pageCheckedCount = list.filter(function (p) { return !!checkedMap[p.id]; }).length;
    var checkedIds = Object.keys(checkedMap).filter(function (k) { return !!checkedMap[k]; }).map(Number).filter(function (n) { return n > 0; });
    var allChecked = list.length > 0 && pageCheckedCount === list.length;

    var imgMode = ST.todoAiImageMode || 'both';
    var setSize = Math.max(2, Math.min(5, Math.floor(Number(ST.todoAiSetSize) || 3)));
    var aiCount = Math.max(1, Math.min(30, Math.floor(Number(ST.todoAiCount) || 3)));
    var targetDesc = checkedIds.length
      ? ('已选 ' + checkedIds.length + ' 款 · 全库配搭')
      : ('全库 ' + money(localProductTotalCount()) + ' 款');
    var batchBtnText = ST.todoBatchLoading
      ? '生成中…'
      : ('AI 生成 ' + aiCount + ' 套 · ' + setSize + '件套（' + targetDesc + '）');

    var bulkBarHtml = checkedIds.length
      ? '<div class="bulk-bar">' +
          '<span class="bulk-count">已选 ' + checkedIds.length + ' 款</span>' +
          '<span class="bulk-div"></span>' +
          '<button type="button" class="bulk-btn is-ai" data-act="ai-batch-todo">' + ico('sparkles', 'sm') + ' AI 生成 ' + aiCount + ' 套（' + setSize + '件套 · 全库搭配）</button>' +
          '<button type="button" class="bulk-clear" data-act="bulk-todo-clear">清空 <span class="kbd dark">Esc</span></button>' +
        '</div>'
      : '';

    return '<div class="stack">' +
      '<div class="compact-strip">' +
        '<div class="compact-strip-l">' +
          '<span class="strip-lbl">策略</span>' +
          '<div class="seg-group" title="搭配业务策略：均衡推荐 / 三件叠穿 / 全现货秒发 / 清仓提效">' +
            [
              { id: 'balanced', lbl: '均衡' },
              { id: 'threePiece', lbl: '三件叠穿' },
              { id: 'spotOnly', lbl: '全现货' },
              { id: 'clearanceBoost', lbl: '清仓' }
            ].map(function (stItem) {
              var curTodoSt = ST.todoAiStrategy || 'balanced';
              return '<button type="button" class="seg-btn' + (curTodoSt === stItem.id ? ' on' : '') + '" style="padding:0 8px" data-act="todo-strategy" data-v="' + stItem.id + '">' + stItem.lbl + '</button>';
            }).join('') +
          '</div>' +
          '<span class="strip-div"></span>' +
          '<span class="strip-lbl">规格</span>' +
          '<div class="seg-group" title="每次搭配生成的单品总件数（1 件主商品 + 其余搭配品）">' +
            [2, 3, 4, 5].map(function (sz) {
              return '<button type="button" class="seg-btn' + (setSize === sz ? ' on' : '') + '" style="padding:0 8px" data-act="todo-set-size" data-v="' + sz + '">' + sz + '件套</button>';
            }).join('') +
          '</div>' +
          '<span class="strip-div"></span>' +
          '<span class="strip-lbl">出图</span>' +
          '<div class="seg-group">' +
            '<button type="button" class="seg-btn' + (imgMode === 'both' ? ' on' : '') + '" data-act="todo-img-mode" data-v="both">双图</button>' +
            '<button type="button" class="seg-btn' + (imgMode === 'flatlay' ? ' on' : '') + '" data-act="todo-img-mode" data-v="flatlay">仅摆拍</button>' +
            '<button type="button" class="seg-btn' + (imgMode === 'model' ? ' on' : '') + '" data-act="todo-img-mode" data-v="model">仅模特</button>' +
          '</div>' +
          '<span class="strip-div"></span>' +
          '<span class="strip-lbl">套数</span>' +
          '<div class="seg-group">' +
            [1, 3, 5, 10].map(function (n) {
              return '<button type="button" class="seg-btn' + (aiCount === n ? ' on' : '') + '" style="padding:0 8px" data-act="todo-ai-count" data-v="' + n + '">' + n + '</button>';
            }).join('') +
          '</div>' +
          '<input type="number" class="scope-num-inp" id="todo_ai_count" min="1" max="30" step="1" value="' + aiCount + '" aria-label="自定义生成套数">' +
        '</div>' +
        '<div class="compact-strip-r">' +
          aiScenePill('batch_pair') +
          '<button class="btn btn-ai btn-sm" id="ai_batch_todo_btn" data-act="ai-batch-todo"' + (ST.todoBatchLoading ? ' disabled' : '') + '>' + ico('sparkles', 'sm') + ' ' + batchBtnText + '</button>' +
        '</div>' +
        renderBatchProgressHtml() +
      '</div>' +

      '<div class="toolbar">' +
        '<div class="toolbar-l">' +
          '<select class="sel" data-todo-filter="cat1">' +
            cat1Opts.map(function (c) {
              return '<option value="' + esc(c) + '"' + (c1 === c ? ' selected' : '') + '>' + (c === 'all' ? '一级品类' : esc(c)) + '</option>';
            }).join('') +
          '</select>' +
          '<select class="sel" data-todo-filter="cat2">' +
            cat2Opts.map(function (c) {
              return '<option value="' + esc(c) + '"' + (c2 === c ? ' selected' : '') + '>' + (c === 'all' ? '二级品类' : esc(c)) + '</option>';
            }).join('') +
          '</select>' +
          '<select class="sel" data-todo-filter="cat3">' +
            cat3Opts.map(function (c) {
              return '<option value="' + esc(c) + '"' + (c3 === c ? ' selected' : '') + '>' + (c === 'all' ? '三级品类' : esc(c)) + '</option>';
            }).join('') +
          '</select>' +
          (HAS_API
            ? '<select class="sel" data-todo-filter="pageSize" style="width:94px">' +
                [20, 50, 100].map(function (sz) {
                  return '<option value="' + sz + '"' + (curPageSize === sz ? ' selected' : '') + '>' + sz + ' 条/页</option>';
                }).join('') +
              '</select>'
            : '') +
          '<span class="pg-m tnum">共 ' + money(totalCount) + ' 款' + (checkedIds.length ? ' · 已选 ' + checkedIds.length : '') + '</span>' +
        '</div>' +
        '<div class="toolbar-r">' +
          renderSearchBox('todo_kw', kw, '搜索商品ID（多ID空格分隔）/ 名称…', 260) +
        '</div>' +
      '</div>' +

      '<div class="pg-card"><div class="pg-tbl-wrap"><table class="pg-tbl pg-tbl-sticky-ops">' +
        '<thead><tr>' +
          '<th style="width:36px"><input type="checkbox"' + (allChecked ? ' checked' : '') + ' data-todo-chk-all="1" aria-label="全选"></th>' +
          '<th>商品</th>' +
          '<th>品类 / 品牌</th>' +
          '<th>售价</th>' +
          '<th>已有搭配</th>' +
          '<th>操作</th>' +
        '</tr></thead>' +
        '<tbody>' +
          (ST.todoProdPage.loading
            ? renderTableSkeleton(6, 5, true)
            : (list.length
              ? list.map(function (p) {
                  var c = countsByProd[p.id] || { approved: 0, pending: 0 };
                  var isOn = !!checkedMap[p.id];
                  var path = catPathOf(p.id);
                  return '<tr class="' + (isOn ? 'is-selected' : '') + '">' +
                    '<td><input type="checkbox"' + (isOn ? ' checked' : '') + ' data-todo-chk="' + p.id + '"></td>' +
                    '<td><div class="pg-prod pp-clickable" data-act="preview-product" data-pid="' + p.id + '" title="点击预览商品详情">' +
                      '<img src="' + esc(prodImg(p)) + '" alt="">' +
                      '<div style="min-width:0">' +
                        '<div class="pg-t">' + esc(p.title) + '</div>' +
                        '<div class="pg-m tnum">#' + p.id + '</div>' +
                        colorSwatchesInline(p.id) +
                      '</div>' +
                    '</div></td>' +
                    '<td><div class="cat-crumb"><span>' + esc(path[0]) + '</span><span class="cat-sep">/</span><span>' + esc(path[1]) + '</span><span class="cat-sep">/</span><span class="cat-leaf">' + esc(path[2]) + '</span></div>' +
                      '<div class="pg-m">' + esc(brandOf(p.id)) + '</div></td>' +
                    '<td class="tnum" style="white-space:nowrap"><b>NT$' + money(p.minPrice || listPrice(p)) + '</b></td>' +
                    '<td class="tnum" style="white-space:nowrap">' +
                      (c.approved ? '<span class="tag tag-ok">已审 ' + c.approved + '</span> ' : '') +
                      (c.pending ? '<span class="tag tag-warn">待审 ' + c.pending + '</span>' : '') +
                      (!c.approved && !c.pending ? '<span style="color:var(--ink-3)">—</span>' : '') +
                    '</td>' +
                    '<td><div class="pg-ops">' +
                      '<button class="btn btn-primary btn-xs" data-act="open-pair-lib" data-pid="' + p.id + '">' + ico('plus', 'sm') + ' 搭配</button>' +
                      '<button class="btn btn-subtle btn-icon sm" data-act="preview-product" data-pid="' + p.id + '" title="预览商品">' + ico('eye', 'sm') + '</button>' +
                    '</div></td>' +
                  '</tr>';
                }).join('')
              : '<tr><td colspan="6" style="text-align:center;padding:34px;color:var(--ink-3)">未找到符合条件的商品</td></tr>')) +
        '</tbody>' +
      '</table></div>' +
      (HAS_API
        ? renderPagerHtml('todo-prod-page', ST.todoProdPage.page, ST.todoProdPage.totalPages, totalCount, curPageSize, list.length, ST.todoProdPage.loading)
        : '') +
      '</div>' +
      bulkBarHtml +
    '</div>';
  }

  function formatTplNameForSetSize(baseTplName, setSize) {
    var base = String(baseTplName || '運動穿搭三件組').trim() || '運動穿搭三件組';
    var zhNum = { 2: '兩', 3: '三', 4: '四', 5: '五' }[setSize];
    if (!zhNum) return base;
    if (/[二兩两三四五2345]件[組组套]/.test(base)) {
      return base.replace(/[二兩两三四五2345](件[組组套])/, zhNum + '$1');
    }
    return base;
  }

  function openPairLibraryModal() {
    var pm = ST.pairModal;
    if (!pm || !PM[pm.mainPid]) return;
    var mp = PM[pm.mainPid];
    var mainColors = colorOptionsOf(mp);
    if (!pm.mainColor) pm.mainColor = mainColors[0] || null;
    if (!pm.pickColors) pm.pickColors = {};
    var targetSize = pm.targetSetSize != null ? Number(pm.targetSetSize) : (ST.todoAiSetSize || 3);
    if (targetSize !== 0) targetSize = Math.max(2, Math.min(5, Math.floor(targetSize || 3)));
    pm.targetSetSize = targetSize;
    var needMatches = targetSize > 0 ? (targetSize - 1) : 0;
    var cats = allCategories();
    var kw = (pm.kw || '').trim();
    var list = D.products.filter(function (p) {
      if (p.id === pm.mainPid) return false;
      if (pm.cat !== 'all' && catOf(p.id) !== pm.cat) return false;
      var colorTxt = colorOptionsOf(p).map(function (c) { return c.name; }).join(' ');
      var hay = String(p.id) + ' ' + p.title + ' ' + brandOf(p.id) + ' ' + catOf(p.id) + ' ' + colorTxt;
      return matchMultiIdsOrText([p.id], hay, kw);
    });

    var pids = [pm.mainPid].concat(pm.picks);
    var listTotal = listPrice(mp, pm.mainColor) + pm.picks.reduce(function (s, id) {
      var pc = pm.pickColors && pm.pickColors[id];
      return s + (PM[id] ? listPrice(PM[id], pc) : 0);
    }, 0);
    var costTotal = pids.reduce(function (s, id) { return s + costOf(id); }, 0);
    var bundlePrice = Math.round(listTotal * ST.bundle.rate / 10) * 10;
    var saving = Math.max(0, listTotal - bundlePrice);
    var marginPct = bundlePrice > 0 ? ((bundlePrice - costTotal) / bundlePrice) * 100 : 0;

    var footerHintHtml;
    if (targetSize > 0) {
      var remain = Math.max(0, needMatches - pm.picks.length);
      footerHintHtml = remain === 0
        ? ('已齐 <b>' + targetSize + ' 件套</b> · <b>NT$' + money(bundlePrice) + '</b> · 省 ' + money(saving) + ' · 毛利 ' + marginPct.toFixed(0) + '%')
        : ('已选 <b>' + pm.picks.length + '/' + needMatches + '</b> 件搭配品（目标 ' + targetSize + ' 件套，还需 ' + remain + ' 件）');
    } else {
      footerHintHtml = pm.picks.length
        ? ('已选 <b>' + (pm.picks.length + 1) + ' 件套</b> · <b>NT$' + money(bundlePrice) + '</b> · 省 ' + money(saving) + ' · 毛利 ' + marginPct.toFixed(0) + '%')
        : '点选下方商品颜色即可加入套装';
    }

    openDrawer(
      '<div class="drawer-hd"><h3>快速按色搭配 <span class="tag tag-gray tnum">#' + mp.id + '</span>' + (targetSize > 0 ? ' <span class="tag tag-pink tnum">' + targetSize + '件套</span>' : '') + '</h3><button class="modal-close" data-act="close-modal">×</button></div>' +
      '<div class="drawer-bd stack" style="gap:12px">' +
        '<div class="sel-main-bar">' +
          '<div class="sel-main-bar-l">' +
            '<img src="' + esc((pm.mainColor && pm.mainColor.image) || prodImg(mp)) + '" alt="">' +
            '<div style="min-width:0">' +
              '<div class="mc-t">' + esc(mp.title) + '</div>' +
              '<div class="mc-s tnum">主品 NT$' + money(listPrice(mp, pm.mainColor)) + ' · 选择主品颜色</div>' +
              '<div class="color-chip-row">' +
                mainColors.map(function (c) {
                  var isOn = pm.mainColor && String(pm.mainColor.id) === String(c.id);
                  return '<button type="button" class="color-btn' + (isOn ? ' on' : '') + '" data-act="pm-main-color" data-cid="' + esc(c.id) + '" title="库存 ' + c.stock + ' 件">' +
                    '<i class="color-dot" style="background:' + colorHexOf(c.name) + '"></i>' + esc(c.name) +
                    (c.stock <= 0 ? ' (缺)' : '') +
                  '</button>';
                }).join('') +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div style="width:100%;display:flex;gap:8px;align-items:center;flex-wrap:wrap">' +
            '<input class="inp" id="pm_name" style="flex:1;min-width:180px" placeholder="套装名称（选填，留空自动命名）" value="' + esc(pm.name || '') + '">' +
            '<div class="seg-group" title="按几件套约束搭配数量">' +
              [2, 3, 4, 5, 0].map(function (sz) {
                return '<button type="button" class="seg-btn' + (targetSize === sz ? ' on' : '') + '" style="padding:0 8px" data-act="pm-set-size" data-v="' + sz + '">' + (sz === 0 ? '自由' : (sz + '件套')) + '</button>';
              }).join('') +
            '</div>' +
          '</div>' +
        '</div>' +

        '<div class="toolbar">' +
          '<div class="seg-group">' +
            cats.map(function (c) {
              return '<button type="button" class="seg-btn' + (pm.cat === c ? ' on' : '') + '" data-act="pm-cat" data-v="' + esc(c) + '">' + (c === 'all' ? '全部' : esc(c)) + '</button>';
            }).join('') +
          '</div>' +
          '<input class="inp" id="pm_kw" style="width:200px" placeholder="搜 ID / 名称 / 颜色…" value="' + esc(pm.kw || '') + '">' +
        '</div>' +

        '<div class="stack" style="gap:8px">' +
          list.map(function (p) {
            var on = pm.picks.indexOf(p.id) > -1;
            var pickedC = (pm.pickColors && pm.pickColors[p.id]) || null;
            var opts = colorOptionsOf(p);
            var showImg = (pickedC && pickedC.image) || prodImg(p);
            return '<div class="color-pick-card' + (on ? ' on' : '') + '">' +
              '<img src="' + esc(showImg) + '" alt="">' +
              '<div class="cp-info">' +
                '<div class="cp-t">' + esc(p.title) + (on && pickedC ? ' ' + colorChipHtml(pickedC, 'on') : '') + '</div>' +
                '<div class="cp-s tnum">#' + p.id + ' · ' + esc(catOf(p.id)) + ' · NT$' + money(listPrice(p, pickedC)) + '</div>' +
                '<div class="color-chip-row">' +
                  opts.map(function (c) {
                    var cOn = on && pickedC && String(pickedC.id) === String(c.id);
                    return '<button type="button" class="color-btn' + (cOn ? ' on' : '') + '" data-act="pm-toggle" data-pid="' + p.id + '" data-cid="' + esc(c.id) + '">' +
                      (cOn ? '✓ ' : '') +
                      '<i class="color-dot" style="background:' + colorHexOf(c.name) + '"></i>' + esc(c.name) +
                    '</button>';
                  }).join('') +
                '</div>' +
              '</div>' +
            '</div>';
          }).join('') +
        '</div>' +
      '</div>' +
      '<div class="drawer-ft">' +
        '<div style="font-size:12px;color:var(--ink-2)" class="tnum">' + footerHintHtml + '</div>' +
        '<div style="display:flex;gap:8px">' +
          '<button class="btn btn-ghost btn-sm" data-act="close-modal">取消</button>' +
          '<button class="btn btn-primary btn-sm" data-act="submit-pair-lib">生成至待审核</button>' +
        '</div>' +
      '</div>',
      { wide: true }
    );
  }

  function renderPickMainView() {
    var kw = (ST.libFilter.kw || '').trim().toLowerCase();
    var cat = ST.libFilter.cat || 'all';
    var pairCounts = {};
    ST.pairedSets.forEach(function (r) { pairCounts[r.mainPid] = (pairCounts[r.mainPid] || 0) + 1; });

    var cats = allCategories();
    var list = D.products.filter(function (p) {
      if (cat !== 'all' && catOf(p.id) !== cat) return false;
      var colorTxt = colorOptionsOf(p).map(function (c) { return c.name; }).join(' ');
      var hay = String(p.id) + ' ' + p.title + ' ' + brandOf(p.id) + ' ' + catOf(p.id) + ' ' + colorTxt;
      return matchMultiIdsOrText([p.id], hay, kw);
    });

    return '<div class="stack">' +
      '<div class="toolbar">' +
        '<div class="toolbar-l">' +
          '<div class="seg-group">' +
            cats.map(function (c) {
              return '<button type="button" class="seg-btn' + (cat === c ? ' on' : '') + '" data-act="lib-cat" data-v="' + esc(c) + '">' + (c === 'all' ? '全部' : esc(c)) + '</button>';
            }).join('') +
          '</div>' +
          '<span class="pg-m tnum">匹配 ' + list.length + ' 款 · 点击颜色直接进入搭配</span>' +
        '</div>' +
        '<div class="toolbar-r">' +
          renderSearchBox('lib_kw', ST.libFilter.kw, '搜索商品 / ID / 颜色…', 250) +
        '</div>' +
      '</div>' +
      (list.length
        ? '<div class="lib-list">' +
            list.map(function (p) {
              var cnt = pairCounts[p.id] || 0;
              var opts = colorOptionsOf(p);
              return '<div class="color-pick-card">' +
                '<img src="' + esc(prodImg(p)) + '" alt="">' +
                '<div class="cp-info">' +
                  '<div class="cp-t">' + esc(p.title) + '</div>' +
                  '<div class="cp-s tnum">#' + p.id + ' · ' + esc(catOf(p.id)) + ' · NT$' + money(p.minPrice || listPrice(p)) + (cnt > 0 ? ' · 已有 ' + cnt + ' 套' : '') + '</div>' +
                  '<div class="color-chip-row">' +
                    opts.map(function (c) {
                      return '<button type="button" class="color-btn" data-act="pick-main-start" data-pid="' + p.id + '" data-cid="' + esc(c.id) + '">' +
                        '<i class="color-dot" style="background:' + colorHexOf(c.name) + '"></i>' + esc(c.name) + ' →' +
                      '</button>';
                    }).join('') +
                  '</div>' +
                '</div>' +
              '</div>';
            }).join('') +
          '</div>'
        : '<div class="empty-state"><h3>未找到匹配商品</h3><p>更换搜索关键词或品类筛选</p></div>') +
    '</div>';
  }

  var MODEL_STYLES = ['百搭通勤', '商务休闲', '运动街头', '户外机能', '轻运动'];
  var MODEL_SEASONS = ['春', '夏', '秋', '冬'];
  var MODEL_AGES = ['18-25岁', '18-29岁', '25-34岁', '25-38岁', '35岁+'];
  var MODEL_BODIES = ['纤瘦高挑', '标准修身', '匀称标准', '运动健硕', '大码宽松'];
  var MODEL_TIERS = ['高频老客 · 中高客单', '年轻白领 · 复购主力', '潮流新客 · 偏好大促套装', '户外露营 · 高毛利客群', '全量通用客群'];
  var MODEL_REGIONS = ['台湾', '中国大陆', '日本', '韩国', '东南亚', '欧美', '全球通用'];
  var MODEL_OCCUPATIONS = ['互联网/科技', '金融/白领', '设计/创意', '学生/校园', '自由职业', '户外运动从业者', '全职/居家'];
  var MODEL_INTERESTS = ['露营徒步', '城市骑行', '健身瑜伽', '街头潮流', '咖啡探店', '差旅出行', '摄影旅行'];
  var MODEL_HEIGHT_RANGES = ['155-162cm (娇小)', '163-169cm (标准女)', '170-176cm (高挑女/标准男)', '177-183cm (高大)', '184cm+'];

  function renderModelsView() {
    var f = ST.modelFilter;
    var kw = (f.kw || '').trim().toLowerCase();
    var list = ST.models.filter(function (m) {
      if (f.region && f.region !== 'all' && (m.region || '台湾') !== f.region) return false;
      if (f.gender !== 'all' && m.gender !== f.gender) return false;
      if (f.ageGroup !== 'all' && m.ageGroup !== f.ageGroup) return false;
      if (f.occupation && f.occupation !== 'all' && (m.occupation || '') !== f.occupation) return false;
      if (f.heightRange && f.heightRange !== 'all' && (m.heightRange || '') !== f.heightRange) return false;
      if (f.bodyType && f.bodyType !== 'all' && (m.bodyType || '') !== f.bodyType) return false;
      if (f.interest && f.interest !== 'all' && (!m.interests || m.interests.indexOf(f.interest) < 0)) return false;
      if (f.style !== 'all' && (!m.styles || m.styles.indexOf(f.style) < 0)) return false;
      if (kw) {
        var hay = [m.code, m.name, m.region || '', m.gender, m.ageGroup, m.occupation || '', m.heightRange || '', m.size, m.bodyType, m.tier, (m.interests || []).join(' '), (m.styles || []).join(' ')].join(' ').toLowerCase();
        if (hay.indexOf(kw) < 0) return false;
      }
      return true;
    });

    var activeCnt = ST.models.filter(function (m) { return m.enabled; }).length;
    var extraKeys = ['region', 'ageGroup', 'occupation', 'heightRange', 'bodyType', 'interest'];
    var activeExtraCount = extraKeys.filter(function (k) { return f[k] && f[k] !== 'all'; }).length;
    var showExtra = !!ST.modelFiltersExpanded || activeExtraCount > 0;

    return '<div class="stack">' +
      '<div class="toolbar">' +
        '<div class="toolbar-l">' +
          '<div class="seg-group">' +
            ['all', '女', '男', '中性'].map(function (g) {
              return '<button type="button" class="seg-btn' + (f.gender === g ? ' on' : '') + '" data-act="model-gender-pill" data-v="' + esc(g) + '">' + (g === 'all' ? '全部' : g) + '</button>';
            }).join('') +
          '</div>' +
          '<select class="sel" data-model-filter="style">' +
            '<option value="all"' + (f.style === 'all' ? ' selected' : '') + '>全部风格</option>' +
            MODEL_STYLES.map(function (s) {
              return '<option value="' + esc(s) + '"' + (f.style === s ? ' selected' : '') + '>' + esc(s) + '</option>';
            }).join('') +
          '</select>' +
          '<button type="button" class="btn ' + (showExtra ? 'btn-ghost' : 'btn-subtle') + ' btn-sm" data-act="toggle-model-filters">' +
            ico('filter', 'sm') + ' 更多' + (activeExtraCount > 0 ? ' (' + activeExtraCount + ')' : '') +
          '</button>' +
          '<span class="pg-m tnum">启用 ' + activeCnt + '/' + ST.models.length + '</span>' +
        '</div>' +
        '<div class="toolbar-r">' +
          renderSearchBox('model_kw', f.kw, '搜索昵称 / 职业 / 兴趣…', 220) +
        '</div>' +
      '</div>' +

      (showExtra
        ? '<div class="filter-strip">' +
            '<select class="sel" data-model-filter="region">' +
              '<option value="all"' + ((f.region || 'all') === 'all' ? ' selected' : '') + '>地区/市场</option>' +
              MODEL_REGIONS.map(function (rg) { return '<option value="' + esc(rg) + '"' + (f.region === rg ? ' selected' : '') + '>' + esc(rg) + '</option>'; }).join('') +
            '</select>' +
            '<select class="sel" data-model-filter="ageGroup">' +
              '<option value="all"' + (f.ageGroup === 'all' ? ' selected' : '') + '>年龄段</option>' +
              MODEL_AGES.map(function (a) { return '<option value="' + esc(a) + '"' + (f.ageGroup === a ? ' selected' : '') + '>' + esc(a) + '</option>'; }).join('') +
            '</select>' +
            '<select class="sel" data-model-filter="occupation">' +
              '<option value="all"' + ((f.occupation || 'all') === 'all' ? ' selected' : '') + '>职业</option>' +
              MODEL_OCCUPATIONS.map(function (oc) { return '<option value="' + esc(oc) + '"' + (f.occupation === oc ? ' selected' : '') + '>' + esc(oc) + '</option>'; }).join('') +
            '</select>' +
            '<select class="sel" data-model-filter="heightRange">' +
              '<option value="all"' + ((f.heightRange || 'all') === 'all' ? ' selected' : '') + '>身高段</option>' +
              MODEL_HEIGHT_RANGES.map(function (hr) { return '<option value="' + esc(hr) + '"' + (f.heightRange === hr ? ' selected' : '') + '>' + esc(hr) + '</option>'; }).join('') +
            '</select>' +
            '<select class="sel" data-model-filter="bodyType">' +
              '<option value="all"' + ((f.bodyType || 'all') === 'all' ? ' selected' : '') + '>身材</option>' +
              MODEL_BODIES.map(function (b) { return '<option value="' + esc(b) + '"' + (f.bodyType === b ? ' selected' : '') + '>' + esc(b) + '</option>'; }).join('') +
            '</select>' +
            '<select class="sel" data-model-filter="interest">' +
              '<option value="all"' + ((f.interest || 'all') === 'all' ? ' selected' : '') + '>兴趣</option>' +
              MODEL_INTERESTS.map(function (it) { return '<option value="' + esc(it) + '"' + (f.interest === it ? ' selected' : '') + '>' + esc(it) + '</option>'; }).join('') +
            '</select>' +
            (activeExtraCount > 0 ? '<button type="button" class="btn btn-subtle btn-xs" data-act="clear-model-filter">清空</button>' : '') +
          '</div>'
        : '') +

      (list.length
        ? '<div class="model-grid">' +
            list.map(function (m) {
              var hasPhoto = !!(m.photo && String(m.photo).trim());
              return '<div class="model-card' + (m.enabled ? '' : ' is-off') + '">' +
                (hasPhoto
                  ? '<div class="model-photo" data-act="zoom-look" data-url="' + esc(m.photo) + '" data-key="' + esc(m.code + ' · ' + m.name) + '">' +
                      '<img src="' + esc(m.photo) + '" alt="' + esc(m.name) + '">' +
                      '<span class="mp-code">' + esc(m.code) + '</span>' +
                    '</div>'
                  : '<div class="model-photo is-empty" data-act="edit-model" data-id="' + esc(m.id) + '" title="未上传参考形象图，点击编辑可上传">' +
                      '<div class="mp-empty">' + ico('users', 'lg') + '<span>无参考图</span></div>' +
                      '<span class="mp-code">' + esc(m.code) + '</span>' +
                    '</div>') +
                '<div class="model-body">' +
                  '<div class="model-hd">' +
                    '<div class="model-title">' +
                      '<span class="pp-clickable" data-act="edit-model" data-id="' + esc(m.id) + '">' + esc(m.name) + '</span>' +
                      '<span class="tag tag-gray">' + esc(m.region || '台湾') + ' · ' + esc(m.gender) + '</span>' +
                    '</div>' +
                    '<label class="switch"><input type="checkbox"' + (m.enabled ? ' checked' : '') + ' data-model-toggle="' + esc(m.id) + '"><span class="track"></span></label>' +
                  '</div>' +
                  '<div class="cond-list">' +
                    '<div class="cond-row"><span class="cond-k">受众</span><span class="cond-v">' + esc([m.ageGroup, m.occupation || '白领', m.tier].filter(Boolean).join(' · ')) + '</span></div>' +
                    '<div class="cond-row"><span class="cond-k">身材</span><span class="cond-v tnum">' + esc(m.height + 'cm / ' + m.weight + 'kg · ' + m.size + ' · ' + m.bodyType) + '</span></div>' +
                    '<div class="cond-row"><span class="cond-k">风格</span><span class="cond-v">' + esc((m.styles || []).join('、')) + (m.seasons && m.seasons.length ? '（' + esc(m.seasons.join('/')) + '）' : '') + '</span></div>' +
                    ((m.interests && m.interests.length) ? '<div class="cond-row"><span class="cond-k">兴趣</span><span class="cond-v" style="color:var(--ink-2)">' + esc(m.interests.join(' · ')) + '</span></div>' : '') +
                  '</div>' +
                  '<div class="model-ft">' +
                    '<span class="dot-status ' + (m.enabled ? 'is-ok' : '') + '"><i></i>' + (m.enabled ? '参与匹配' : '已停用') + '</span>' +
                    '<div class="pg-ops">' +
                      '<button class="btn btn-subtle btn-xs" data-act="edit-model" data-id="' + esc(m.id) + '">编辑</button>' +
                      '<button class="btn btn-subtle is-danger btn-icon sm" data-act="del-model" data-id="' + esc(m.id) + '" title="删除">' + ico('trash', 'sm') + '</button>' +
                    '</div>' +
                  '</div>' +
                '</div>' +
              '</div>';
            }).join('') +
          '</div>'
        : '<div class="empty-state"><h3>未找到符合条件的模特</h3><p>调整筛选条件或新增模特档案</p><button class="btn btn-primary btn-sm" data-act="open-model-modal">' + ico('plus', 'sm') + ' 新增模特</button></div>') +
    '</div>';
  }

  function isPresetOutfitLookUrl(url) {
    return /(?:^|\/)image\/outfits\//i.test(String(url || '').trim());
  }

  function renderModelHeaderAvatarHtml(photoUrl) {
    var u = String(photoUrl || '').trim();
    return u ? '<img id="md_photo_preview" src="' + esc(u) + '" alt="参考形象图">' : ico('users', 'lg');
  }

  function renderModelPhotoUploadInner(photoUrl, metaLabel) {
    var u = String(photoUrl || '').trim();
    if (!u) {
      return '<div class="md-upload-empty" data-act="md-photo-pick">' +
        '<div class="md-upload-empty-l">' +
          '<span class="md-upload-ico">' + ico('upload') + '</span>' +
          '<div style="min-width:0">' +
            '<div class="md-upload-t">点击或拖拽上传参考形象图</div>' +
            '<div class="md-upload-s">非必选 · 支持 JPG / PNG / WebP（AI 生图时将作为人物形象参考）</div>' +
          '</div>' +
        '</div>' +
        '<span class="btn btn-ghost btn-xs">选择图片</span>' +
      '</div>';
    }
    var subText = metaLabel || (/^data:image\//i.test(u) ? '待保存的新上传参考图' : '已保存的参考形象图');
    return '<div class="md-upload-thumb" data-act="zoom-look" data-url="' + esc(u) + '" data-key="模特参考形象图" title="点击放大查看">' +
        '<img src="' + esc(u) + '" alt="参考形象图">' +
      '</div>' +
      '<div class="md-upload-info">' +
        '<div>' +
          '<div class="md-upload-t">' + esc(subText) + '</div>' +
          '<div class="md-upload-s">非必选 · 可随时上传替换或移除</div>' +
        '</div>' +
        '<div class="md-upload-acts">' +
          '<button type="button" class="btn btn-ghost btn-xs" data-act="md-photo-pick">' + ico('upload', 'sm') + ' 更换参考图</button>' +
          '<button type="button" class="btn btn-subtle is-danger btn-xs" data-act="md-photo-clear">' + ico('trash', 'sm') + ' 移除</button>' +
        '</div>' +
      '</div>';
  }

  function updateModelPhotoUi(photoUrl, metaLabel) {
    var u = String(photoUrl || '').trim();
    var hiddenInp = document.getElementById('md_photo');
    if (hiddenInp) hiddenInp.value = u;
    var hdrBox = document.getElementById('md_photo_preview_box');
    if (hdrBox) hdrBox.innerHTML = renderModelHeaderAvatarHtml(u);
    var zone = document.getElementById('md_photo_upload_zone');
    if (zone) {
      zone.classList.toggle('has-photo', !!u);
      zone.innerHTML = renderModelPhotoUploadInner(u, metaLabel);
    }
  }

  function handleModelPhotoFile(file) {
    if (!file) return;
    if (!/^image\//i.test(file.type || '')) {
      toast('请选择图片文件（JPG / PNG / WebP / GIF）');
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      toast('图片大小不能超过 12MB');
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      var rawDataUrl = String(reader.result || '');
      if (!rawDataUrl) return;
      // Gently resize very large images client-side so upload stays fast & crisp
      if (file.size > 1.5 * 1024 * 1024 && !/image\/gif/i.test(file.type || '')) {
        var img = new Image();
        img.onload = function () {
          try {
            var maxSide = 1600;
            var w = img.naturalWidth || img.width;
            var h = img.naturalHeight || img.height;
            if (w > maxSide || h > maxSide) {
              var scale = maxSide / Math.max(w, h);
              w = Math.round(w * scale);
              h = Math.round(h * scale);
            }
            var canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            var ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, w, h);
            var compressed = canvas.toDataURL('image/jpeg', 0.88);
            updateModelPhotoUi(compressed, file.name);
            toast('已上传预览「' + file.name + '」，点击「保存档案」生效');
          } catch (err) {
            updateModelPhotoUi(rawDataUrl, file.name);
            toast('已上传预览「' + file.name + '」，点击「保存档案」生效');
          }
        };
        img.onerror = function () {
          updateModelPhotoUi(rawDataUrl, file.name);
          toast('已上传预览「' + file.name + '」，点击「保存档案」生效');
        };
        img.src = rawDataUrl;
      } else {
        updateModelPhotoUi(rawDataUrl, file.name);
        toast('已上传预览「' + file.name + '」，点击「保存档案」生效');
      }
    };
    reader.onerror = function () { toast('读取图片文件失败，请重试'); };
    reader.readAsDataURL(file);
  }

  function openModelModal(modelId) {
    var m = modelId ? ST.models.filter(function (x) { return x.id === modelId; })[0] : null;
    var isEdit = !!m;
    var cur = m || {
      id: '', code: nextModelCode(), name: '',
      photo: '',
      region: '台湾', gender: '女', ageGroup: '25-34岁',
      occupation: '金融/白领', heightRange: '163-169cm (标准女)',
      height: 166, weight: 52, size: 'M / 37',
      bodyType: '标准修身', tier: '年轻白领 · 复购主力',
      interests: ['咖啡探店', '健身瑜伽'],
      styles: ['百搭通勤'], seasons: ['春', '秋'], enabled: true
    };
    // 编辑器中不预填系统旧版默认参考形象图，仅回显自定义上传或 AI 生成的参考图
    var initialPhoto = (cur.photo && !isPresetOutfitLookUrl(cur.photo)) ? String(cur.photo).trim() : '';

    openDrawer(
      '<div class="drawer-hd"><h3>' + (isEdit ? '编辑模特 · ' + esc(cur.code) : '新增模特档案') + '</h3><button class="modal-close" data-act="close-modal">×</button></div>' +
      '<div class="drawer-bd stack" style="gap:12px">' +
        '<div class="sel-main-bar">' +
          '<div class="sel-main-bar-l">' +
            '<div class="md-hdr-avatar" id="md_photo_preview_box">' + renderModelHeaderAvatarHtml(initialPhoto) + '</div>' +
            '<div style="min-width:0">' +
              '<div class="mc-t">AI 生成模特画像 <span id="md_ai_badge"></span></div>' +
              '<div class="mc-s">按当前所选地区、性别、年龄与职业自动补全档案</div>' +
            '</div>' +
          '</div>' +
          '<button type="button" class="btn btn-ai btn-xs" data-act="ai-gen-model">' + ico('sparkles', 'sm') + ' AI 生成</button>' +
        '</div>' +
        '<input type="hidden" id="md_id" value="' + esc(cur.id) + '">' +
        '<input type="hidden" id="md_photo" value="' + esc(initialPhoto) + '">' +
        '<input type="file" id="md_photo_file" accept="image/png,image/jpeg,image/webp,image/gif" style="display:none">' +
        '<div class="form-grid-2">' +
          '<div class="field"><label>模特名称</label><input class="inp" id="md_name" placeholder="如：台北通勤女模 · Annie" value="' + esc(cur.name) + '"></div>' +
          '<div class="field"><label>地区 / 市场</label><select class="sel" id="md_region">' +
            MODEL_REGIONS.map(function (rg) { return '<option value="' + esc(rg) + '"' + ((cur.region || '台湾') === rg ? ' selected' : '') + '>' + esc(rg) + '</option>'; }).join('') +
          '</select></div>' +
        '</div>' +
        '<div class="form-grid-3">' +
          '<div class="field"><label>性别</label><select class="sel" id="md_gender">' +
            ['男', '女', '中性'].map(function (g) { return '<option value="' + g + '"' + (cur.gender === g ? ' selected' : '') + '>' + g + '</option>'; }).join('') +
          '</select></div>' +
          '<div class="field"><label>年龄段</label><select class="sel" id="md_age">' +
            MODEL_AGES.map(function (a) { return '<option value="' + esc(a) + '"' + (cur.ageGroup === a ? ' selected' : '') + '>' + esc(a) + '</option>'; }).join('') +
          '</select></div>' +
          '<div class="field"><label>职业</label><select class="sel" id="md_occ">' +
            MODEL_OCCUPATIONS.map(function (oc) { return '<option value="' + esc(oc) + '"' + ((cur.occupation || '金融/白领') === oc ? ' selected' : '') + '>' + esc(oc) + '</option>'; }).join('') +
          '</select></div>' +
        '</div>' +
        '<div class="form-grid-2">' +
          '<div class="field"><label>目标客群</label><select class="sel" id="md_tier">' +
            MODEL_TIERS.map(function (t) { return '<option value="' + esc(t) + '"' + (cur.tier === t ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('') +
          '</select></div>' +
          '<div class="field"><label>身高段</label><select class="sel" id="md_hrange">' +
            MODEL_HEIGHT_RANGES.map(function (hr) { return '<option value="' + esc(hr) + '"' + ((cur.heightRange || '163-169cm (标准女)') === hr ? ' selected' : '') + '>' + esc(hr) + '</option>'; }).join('') +
          '</select></div>' +
        '</div>' +
        '<div class="form-grid-3">' +
          '<div class="field"><label>体型</label><select class="sel" id="md_body">' +
            MODEL_BODIES.map(function (b) { return '<option value="' + esc(b) + '"' + (cur.bodyType === b ? ' selected' : '') + '>' + esc(b) + '</option>'; }).join('') +
          '</select></div>' +
          '<div class="field"><label>身高(cm) / 体重(kg)</label>' +
            '<div style="display:flex;gap:6px"><input class="inp tnum" id="md_h" type="number" value="' + esc(cur.height) + '"><input class="inp tnum" id="md_w" type="number" value="' + esc(cur.weight) + '"></div>' +
          '</div>' +
          '<div class="field"><label>常穿尺码</label><input class="inp" id="md_size" value="' + esc(cur.size) + '" placeholder="M / 37"></div>' +
        '</div>' +
        '<div class="field">' +
          '<label>参考形象图 <span style="font-weight:400;color:var(--ink-3)">（选填）</span></label>' +
          '<div class="md-upload-zone' + (initialPhoto ? ' has-photo' : '') + '" id="md_photo_upload_zone">' +
            renderModelPhotoUploadInner(initialPhoto, '') +
          '</div>' +
        '</div>' +
        '<div class="field"><label>兴趣偏好</label><div class="pill-checks">' +
          MODEL_INTERESTS.map(function (it) {
            var chk = (cur.interests || []).indexOf(it) > -1;
            return '<label class="pill-chk"><input type="checkbox" name="md_interests" value="' + esc(it) + '"' + (chk ? ' checked' : '') + '><span>' + esc(it) + '</span></label>';
          }).join('') +
        '</div></div>' +
        '<div class="field"><label>适用风格</label><div class="pill-checks">' +
          MODEL_STYLES.map(function (s) {
            var chk = (cur.styles || []).indexOf(s) > -1;
            return '<label class="pill-chk"><input type="checkbox" name="md_styles" value="' + esc(s) + '"' + (chk ? ' checked' : '') + '><span>' + esc(s) + '</span></label>';
          }).join('') +
        '</div></div>' +
        '<div class="field"><label>适用季节</label><div class="pill-checks">' +
          MODEL_SEASONS.map(function (ss) {
            var chk = (cur.seasons || []).indexOf(ss) > -1;
            return '<label class="pill-chk"><input type="checkbox" name="md_seasons" value="' + esc(ss) + '"' + (chk ? ' checked' : '') + '><span>' + esc(ss) + '</span></label>';
          }).join('') +
        '</div></div>' +
      '</div>' +
      '<div class="drawer-ft">' +
        '<span></span>' +
        '<div style="display:flex;gap:8px">' +
          '<button class="btn btn-ghost btn-sm" data-act="close-modal">取消</button>' +
          '<button class="btn btn-primary btn-sm" data-act="save-model">保存档案</button>' +
        '</div>' +
      '</div>',
      { wide: true }
    );
  }

  function filteredSnailProducts() {
    var f = ST.snailFilter || {};
    var kw = f.kw || '';
    var catTree = (ST.dictionaries && ST.dictionaries.category_tree) || [];
    var descSet = (!HAS_API && f.categoryId && f.categoryId !== 'all') ? collectDescendantCatIds(catTree, f.categoryId) : null;
    return SNAIL_MALL_CATALOG.filter(function (item) {
      var pulled = isSnailPulled(item.id);
      if (f.status === 'pulled' && !pulled) return false;
      if (f.status === 'unpulled' && pulled) return false;
      if (!HAS_API) {
        if (f.cat1 && f.cat1 !== 'all' && item.catPath[0] !== f.cat1) return false;
        if (descSet) {
          var cids = Array.isArray(item.categoryIds) ? item.categoryIds : (item.categoryId ? [item.categoryId] : []);
          if (!cids.some(function (cid) { return !!descSet[Number(cid)]; })) return false;
        }
        var hay = [item.id, item.snailCode, item.outerProductId || '', item.productSn || '', item.barcode || '', item.title, item.originalTitle || '', item.brand, item.organize || '', item.supplier || '', item.channel, item.catPath.join(' ')].join(' ');
        return matchMultiIdsOrText([item.id], hay, kw);
      }
      return true;
    });
  }

  function renderTableSkeleton(cols, rows, withMedia) {
    var html = '';
    var count = rows || 5;
    for (var r = 0; r < count; r++) {
      html += '<tr class="adm-sk-row">';
      for (var c = 0; c < cols; c++) {
        if (withMedia && c === 0) {
          html += '<td><div class="adm-sk" style="width:15px;height:15px;border-radius:4px"></div></td>';
        } else if (withMedia && c === 1) {
          html += '<td><div class="adm-sk-prod"><div class="adm-sk adm-sk-thumb"></div><div class="adm-sk-lines"><div class="adm-sk adm-sk-bar"></div><div class="adm-sk adm-sk-bar w70"></div></div></div></td>';
        } else if (c === cols - 1) {
          html += '<td><div class="adm-sk adm-sk-bar h18 w70"></div></td>';
        } else {
          html += '<td><div class="adm-sk adm-sk-bar ' + ((r + c) % 2 ? 'w70' : 'w50') + '"></div></td>';
        }
      }
      html += '</tr>';
    }
    return html;
  }

  function renderSnailPullView() {
    var f = ST.snailFilter || {};
    var checkedMap = f.checked || {};
    var list = filteredSnailProducts();
    var unpulledInList = list.filter(function (x) { return !isSnailPulled(x.id); });
    var checkedIds = unpulledInList.filter(function (x) { return !!checkedMap[x.id]; }).map(function (x) { return x.id; });
    var allChecked = unpulledInList.length > 0 && checkedIds.length === unpulledInList.length;
    var totalUnpulled = SNAIL_MALL_CATALOG.filter(function (x) { return !isSnailPulled(x.id); }).length;

    var mode = !HAS_API ? 'offline' : (ST.settings && ST.settings.mode === 'live' ? 'live' : 'sample');
    var appKeyLabel = (ST.settings && ST.settings.appKey) ? (' · ' + esc(ST.settings.appKey)) : '';
    var connStatus = mode === 'live'
      ? '<span class="dot-status is-ok" title="' + esc((ST.settings && ST.settings.apiBase) || 'https://api.woniugg.com') + '"><i></i>实时直连 HMAC' + appKeyLabel + '</span>'
      : (mode === 'sample'
        ? '<span class="dot-status is-warn" title="配置 App Key 与 App Secret 后即可直连蜗牛购线上商品库"><i></i>样本模式</span>'
        : '<span class="dot-status"><i></i>离线演示</span>');

    var dicts = ST.dictionaries || {};
    var catTree = Array.isArray(dicts.category_tree) ? dicts.category_tree : [];
    var catOpts = flattenCategoryOptions(catTree);
    var catNodeTotal = countCategoryNodes(catTree);

    var curPage = Math.max(1, Number(ST.snailPage || f.page || 1));
    var curPageSize = Math.max(1, Number(ST.snailPageSize || f.pageSize || 20));
    var remoteTotal = HAS_API ? Math.max(Number(ST.snailTotal || 0), SNAIL_MALL_CATALOG.length) : list.length;
    var totalPages = Math.max(1, Math.ceil(remoteTotal / curPageSize));
    var startRow = remoteTotal > 0 ? ((curPage - 1) * curPageSize + 1) : 0;
    var endRow = Math.min(remoteTotal, (curPage - 1) * curPageSize + SNAIL_MALL_CATALOG.length);

    var bulkBarHtml = checkedIds.length
      ? '<div class="bulk-bar">' +
          '<span class="bulk-count">已选 ' + checkedIds.length + ' 款</span>' +
          '<span class="bulk-div"></span>' +
          '<button type="button" class="bulk-btn is-primary" data-act="snail-pull-selected">' + ico('download', 'sm') + ' 拉取入库</button>' +
          '<button type="button" class="bulk-clear" data-act="bulk-snail-clear">清空 <span class="kbd dark">Esc</span></button>' +
        '</div>'
      : '';

    var scopeInfo = buildCurrentSnailScopeQuery();
    var syncRunning = Boolean(ST.wnSyncJob && ST.wnSyncJob.status === 'running');
    var syncAllLabel = syncRunning
      ? ('同步中 ' + (ST.wnSyncJob.currentPage || 0) + '/' + (ST.wnSyncJob.totalPages || '?') + ' 页')
      : ((scopeInfo.hasFilter ? '同步当前筛选' : '一键同步全部') + ' (' + money(remoteTotal) + ')');

    return '<div class="stack">' +
      '<div class="compact-strip">' +
        '<div class="compact-strip-l">' +
          connStatus +
          '<span class="strip-div"></span>' +
          '<button class="btn btn-subtle btn-xs" data-act="wn-open-settings">' + ico('settings', 'sm') + ' 接口配置</button>' +
          '<button class="btn btn-subtle btn-xs" data-act="wn-sync-dicts" title="同步蜗牛购 ERP 分类树（/api/external/product/categories）">' + ico('refresh', 'sm') + ' 分类树 (' + catNodeTotal + ')</button>' +
          '<button class="btn btn-subtle btn-xs" data-act="wn-open-logs">' + ico('fileText', 'sm') + ' 日志</button>' +
          '<span class="pg-m tnum">1 CNY ≈ ' + exchangeRate() + ' TWD</span>' +
        '</div>' +
        '<div class="compact-strip-r">' +
          '<div style="display:inline-flex;align-items:center;gap:4px">' +
            '<input class="inp tnum" id="wn_pull_id_inp" style="width:170px;height:28px;font-size:12px" placeholder="按 ID 拉取，如 429662,429661">' +
            '<button class="btn btn-ghost btn-sm" data-act="wn-pull-by-id">拉取</button>' +
          '</div>' +
          '<button class="btn btn-subtle btn-icon" data-act="snail-refresh" title="刷新蜗牛购列表">' + ico('refresh', 'sm') + '</button>' +
          '<button class="btn btn-brand btn-sm" id="wn_sync_all_btn" data-act="wn-open-sync-all"' + (syncRunning ? ' disabled' : '') + ' title="后台按 100 条/页自动翻页同步当前筛选的全部商品">' + ico('download', 'sm') + ' ' + syncAllLabel + '</button>' +
          (totalUnpulled > 0
            ? '<button class="btn btn-primary btn-sm" data-act="snail-pull-selected">' + ico('download', 'sm') + ' ' + (checkedIds.length ? '拉取已选 (' + checkedIds.length + ')' : '拉取本页 (' + unpulledInList.length + ')') + '</button>'
            : '<button class="btn btn-ghost btn-sm" data-act="switch-prod-tab" data-v="local">查看已导入商品 →</button>') +
        '</div>' +
        renderWnSyncJobPanel() +
      '</div>' +

      '<div class="toolbar">' +
        '<div class="toolbar-l">' +
          '<div class="seg-group">' +
            ['all', 'unpulled', 'pulled'].map(function (st) {
              var lbl = st === 'all' ? '全部' : (st === 'unpulled' ? '未拉取' : '已入库');
              return '<button type="button" class="seg-btn' + (f.status === st ? ' on' : '') + '" data-act="snail-status-pill" data-v="' + st + '">' + lbl + '</button>';
            }).join('') +
          '</div>' +
          '<select class="sel" data-snail-filter="categoryId" style="max-width:220px" title="选择父分类自动包含其下所有子分类商品">' +
            '<option value="all"' + (!f.categoryId || f.categoryId === 'all' ? ' selected' : '') + '>全部 ERP 分类 (' + catNodeTotal + ')</option>' +
            catOpts.map(function (c) {
              return '<option value="' + c.id + '"' + (String(f.categoryId) === String(c.id) ? ' selected' : '') + '>' + esc(c.label) + '</option>';
            }).join('') +
          '</select>' +
          '<select class="sel" data-snail-filter="pageSize" style="width:94px">' +
            [20, 50, 100].map(function (sz) {
              return '<option value="' + sz + '"' + (curPageSize === sz ? ' selected' : '') + '>' + sz + ' 条/页</option>';
            }).join('') +
          '</select>' +
          '<span class="pg-m tnum">' + (HAS_API ? ('线上共 ' + money(remoteTotal) + ' 款 · 本页待拉取 ' + totalUnpulled) : ('待拉取 ' + totalUnpulled + ' · 共 ' + list.length)) + '</span>' +
        '</div>' +
        '<div class="toolbar-r">' +
          renderSearchBox('snail_kw', f.kw, '搜标题 / 商品ID（逗号分隔） / 外部ID…', 260) +
        '</div>' +
      '</div>' +

      '<div class="pg-card"><div class="pg-tbl-wrap"><table class="pg-tbl pg-tbl-sticky-ops">' +
        '<thead><tr>' +
          '<th style="width:36px"><input type="checkbox"' + (allChecked ? ' checked' : '') + (unpulledInList.length ? '' : ' disabled') + ' data-snail-chk-all="1" aria-label="全选"></th>' +
          '<th>商品 / 编号</th>' +
          '<th>类目 / 规格</th>' +
          '<th>本地映射品类</th>' +
          '<th>售价 / 采购成本</th>' +
          '<th>库存</th>' +
          '<th>状态</th>' +
          '<th>操作</th>' +
        '</tr></thead>' +
        '<tbody>' +
          (ST.snailLoading
            ? renderTableSkeleton(8, 5, true)
            : (list.length
            ? list.map(function (item) {
                var pulled = isSnailPulled(item.id);
                var rec = snailPulledRec(item.id);
                var isOn = !pulled && !!checkedMap[item.id];
                var cny = Number(item.purchasePriceCny || 0);
                var subMeta = ['#' + item.id];
                if (item.productSn) subMeta.push('货号 ' + item.productSn);
                else if (item.barcode) subMeta.push(item.barcode);
                if (item.outerProductId) subMeta.push('外ID ' + (item.outerProductId.length > 14 ? item.outerProductId.slice(0, 12) + '…' : item.outerProductId));
                var erpCatLbl = (Array.isArray(item.categoryNames) && item.categoryNames.length)
                  ? item.categoryNames[0]
                  : (item.organize || '通用');
                var detailCnt = Array.isArray(item.detailImages) ? item.detailImages.length : 0;
                return '<tr class="' + (pulled ? 'is-off' : '') + (isOn ? ' is-selected' : '') + '">' +
                  '<td><input type="checkbox"' + (isOn ? ' checked' : '') + (pulled ? ' disabled' : '') + ' data-snail-chk="' + item.id + '"></td>' +
                  '<td><div class="pg-prod pp-clickable" data-act="preview-product" data-pid="' + item.id + '" title="点击预览商品详情">' +
                    '<img src="' + esc(item.productImageUrl) + '" alt="">' +
                    '<div style="min-width:0">' +
                      '<div class="pg-t">' + esc(item.title) + '</div>' +
                      '<div class="pg-m tnum">' + esc(subMeta.join(' · ')) + '</div>' +
                    '</div>' +
                  '</div></td>' +
                  '<td>' +
                    '<div style="display:flex;gap:4px;flex-wrap:wrap">' +
                      '<span class="tag tag-snail">' + esc(erpCatLbl) + '</span>' +
                      (item.shopDelivery ? '<span class="tag tag-blue">店配</span>' : '') +
                      (detailCnt > 0 ? '<span class="tag tag-gray">' + detailCnt + ' 详情图</span>' : '') +
                    '</div>' +
                    '<div class="pg-m">' + esc(item.skuDesc) + '</div>' +
                  '</td>' +
                  '<td><div class="cat-crumb"><span>' + esc(item.catPath[0]) + '</span><span class="cat-sep">/</span><span class="cat-leaf">' + esc(item.catPath[2] || item.catPath[1]) + '</span></div></td>' +
                  '<td class="tnum" style="white-space:nowrap">' +
                    '<div><b>NT$' + money(item.minPrice) + '</b>' + (item.originalPrice > item.minPrice ? ' <s style="color:var(--ink-3);font-size:11px">NT$' + money(item.originalPrice) + '</s>' : '') + '</div>' +
                    '<div class="pg-m">' + (cny > 0 ? '¥' + cny.toFixed(1) + ' · ' : '') + '成本 NT$' + money(item.cost) + '</div>' +
                  '</td>' +
                  '<td class="tnum" style="white-space:nowrap"><b>' + item.stock + '</b><div class="pg-m">' + (item.productSkus || []).length + ' SKU</div></td>' +
                  '<td style="white-space:nowrap">' +
                    (pulled
                      ? '<span class="dot-status is-ok"><i></i>已入库</span><div class="pg-m">' + esc(rec ? rec.pulledAt : '') + '</div>'
                      : '<span class="dot-status is-warn"><i></i>待拉取</span>') +
                  '</td>' +
                  '<td><div class="pg-ops">' +
                    '<button class="btn btn-subtle btn-icon sm" data-act="preview-product" data-pid="' + item.id + '" title="预览详情">' + ico('eye', 'sm') + '</button>' +
                    (pulled
                      ? '<button class="btn btn-ghost btn-xs" data-act="nav-todo" data-todotab="main">去搭配 →</button>'
                      : '<button class="btn btn-primary btn-xs" data-act="snail-pull-one" data-pid="' + item.id + '">入库</button>') +
                  '</div></td>' +
                '</tr>';
              }).join('')
            : '<tr><td colspan="8" style="text-align:center;padding:34px;color:var(--ink-3)">未找到符合条件的单品</td></tr>')) +
        '</tbody>' +
      '</table></div>' +
      (HAS_API
        ? '<div class="wn-pager">' +
            '<span class="tnum">当前显示 ' + (startRow ? (startRow + ' - ' + endRow) : '0') + ' 条，共 ' + money(remoteTotal) + ' 款 · 第 ' + curPage + ' / ' + totalPages + ' 页</span>' +
            '<div class="wn-pager-btns">' +
              '<button type="button" class="btn btn-ghost btn-xs" data-act="snail-page" data-v="1"' + (curPage <= 1 || ST.snailLoading ? ' disabled' : '') + '>首页</button>' +
              '<button type="button" class="btn btn-ghost btn-xs" data-act="snail-page" data-v="' + Math.max(1, curPage - 1) + '"' + (curPage <= 1 || ST.snailLoading ? ' disabled' : '') + '>上一页</button>' +
              '<button type="button" class="btn btn-ghost btn-xs" data-act="snail-page" data-v="' + Math.min(totalPages, curPage + 1) + '"' + (curPage >= totalPages || ST.snailLoading ? ' disabled' : '') + '>下一页</button>' +
              '<button type="button" class="btn btn-ghost btn-xs" data-act="snail-page" data-v="' + totalPages + '"' + (curPage >= totalPages || ST.snailLoading ? ' disabled' : '') + '>末页</button>' +
            '</div>' +
          '</div>'
        : '') +
      '</div>' +
      bulkBarHtml +
    '</div>';
  }

  function currentLocalProductsList() {
    var f = ST.prodFilter;
    var kw = f.kw || '';
    var useServerPage = HAS_API && ST.localProdPage && ST.localProdPage.loaded;
    return useServerPage
      ? (ST.localProdPage.items || [])
      : D.products.filter(function (p) {
          if (f.cat1 !== 'all' && catOf(p.id) !== f.cat1) return false;
          var hay = [p.id, p.snailCode || '', p.barcode || '', p.title, brandOf(p.id), p.organize || '', p.supplier || '', catPathOf(p.id).join(' ')].join(' ');
          return matchMultiIdsOrText([p.id], hay, kw);
        });
  }

  function renderLocalProductsView() {
    var f = ST.prodFilter;
    var kw = f.kw || '';
    var curPageSize = Math.max(10, Number(f.pageSize) || 20);
    var useServerPage = HAS_API && ST.localProdPage && ST.localProdPage.loaded;
    var list = currentLocalProductsList();
    var totalCount = useServerPage ? ST.localProdPage.total : list.length;
    var cats = collectCategoryCascadeOpts('all', 'all').cat1Opts;
    var checkedMap = f.checked || {};
    var checkedIds = Object.keys(checkedMap).filter(function (k) { return checkedMap[k]; }).map(Number).filter(function (n) { return n > 0; });
    var allChecked = list.length > 0 && list.every(function (p) { return !!checkedMap[p.id]; });
    var canDelete = !HAS_API || !ST.currentUser || ST.currentUser.role !== 'viewer';
    var canClearAll = !HAS_API || ST.canManageUsers;
    var legacyCnt = HAS_API && ST.productStats ? (Number(ST.productStats.legacyCount) || 0) : 0;
    var affectedPairs = checkedIds.length ? countPairedSetsReferencingPids(checkedIds) : 0;

    var bulkBarHtml = (canDelete && checkedIds.length)
      ? '<div class="bulk-bar">' +
          '<span class="bulk-count">已选 ' + checkedIds.length + ' 款商品' + (affectedPairs ? ' · 含关联搭配 ' + affectedPairs + ' 套' : '') + '</span>' +
          '<span class="bulk-div"></span>' +
          '<button type="button" class="bulk-btn is-danger" data-act="local-bulk-delete">' + ico('trash', 'sm') + ' 批量删除（含搭配）</button>' +
          '<button type="button" class="bulk-clear" data-act="local-clear-chk">清空勾选 <span class="kbd dark">Esc</span></button>' +
        '</div>'
      : '';

    return '<div class="stack">' +
      (ST.wnSyncJob ? '<div class="compact-strip">' + renderWnSyncJobPanel() + '</div>' : '') +
      '<div class="toolbar">' +
        '<div class="toolbar-l">' +
          '<select class="sel" data-prod-filter="cat1">' +
            cats.map(function (c) {
              return '<option value="' + esc(c) + '"' + (f.cat1 === c ? ' selected' : '') + '>' + (c === 'all' ? '全部品类' : esc(c)) + '</option>';
            }).join('') +
          '</select>' +
          (HAS_API
            ? '<select class="sel" data-prod-filter="pageSize" style="width:94px">' +
                [20, 50, 100].map(function (sz) {
                  return '<option value="' + sz + '"' + (curPageSize === sz ? ' selected' : '') + '>' + sz + ' 条/页</option>';
                }).join('') +
              '</select>'
            : '') +
          '<span class="pg-m tnum">共 ' + money(totalCount) + ' 款</span>' +
        '</div>' +
        '<div class="toolbar-r">' +
          (canDelete && legacyCnt > 0
            ? '<button type="button" class="btn btn-subtle is-danger btn-sm" data-act="local-delete-legacy" title="删除旧版非最新接口拉取的商品及其全部搭配">' + ico('trash', 'sm') + ' 清理旧商品 (' + money(legacyCnt) + ')</button>'
            : '') +
          (canClearAll && totalCount > 0
            ? '<button type="button" class="btn btn-subtle is-danger btn-sm" data-act="local-delete-all" title="清空已导入的全部商品及关联搭配">清空全部</button>'
            : '') +
          renderSearchBox('prod_kw', kw, '搜索商品ID / 货号 / 名称…', 240) +
        '</div>' +
      '</div>' +

      '<div class="pg-card"><div class="pg-tbl-wrap"><table class="pg-tbl pg-tbl-sticky-ops">' +
        '<thead><tr>' +
          (canDelete
            ? '<th style="width:36px"><input type="checkbox"' + (allChecked ? ' checked' : '') + (list.length ? '' : ' disabled') + ' data-local-chk-all="1" aria-label="全选本页"></th>'
            : '') +
          '<th>商品</th>' +
          '<th>品类 / 品牌</th>' +
          '<th>售价 / 成本</th>' +
          '<th>操作</th>' +
        '</tr></thead>' +
        '<tbody>' +
          (ST.localProdPage.loading
            ? renderTableSkeleton(canDelete ? 5 : 4, 6, canDelete)
            : (list.length
              ? list.map(function (p) {
                  var path = catPathOf(p.id);
                  var cny = Number(p.purchasePriceCny || 0);
                  var isOn = canDelete && !!checkedMap[p.id];
                  return '<tr class="' + (isOn ? 'is-selected' : '') + '">' +
                    (canDelete
                      ? '<td><input type="checkbox"' + (isOn ? ' checked' : '') + ' data-local-chk="' + p.id + '" aria-label="勾选商品"></td>'
                      : '') +
                    '<td><div class="pg-prod pp-clickable" data-act="preview-product" data-pid="' + p.id + '" title="点击预览商品详情">' +
                      '<img src="' + esc(prodImg(p)) + '" alt="">' +
                      '<div style="min-width:0">' +
                        '<div class="pg-t">' + esc(p.title) + '</div>' +
                        '<div class="pg-m tnum">#' + p.id + (p.barcode ? ' · ' + esc(p.barcode) : '') + (p.shopDelivery ? ' <span class="tag tag-blue" style="margin-left:4px">店配</span>' : '') + '</div>' +
                      '</div>' +
                    '</div></td>' +
                    '<td><div class="cat-crumb"><span>' + esc(path[0]) + '</span><span class="cat-sep">/</span><span>' + esc(path[1]) + '</span><span class="cat-sep">/</span><span class="cat-leaf">' + esc(path[2]) + '</span></div>' +
                      '<div class="pg-m">' + esc(brandOf(p.id)) + '</div></td>' +
                    '<td class="tnum" style="white-space:nowrap">' +
                      '<div><b>NT$' + money(p.minPrice || listPrice(p)) + '</b></div>' +
                      '<div class="pg-m">' + (cny > 0 ? '¥' + cny.toFixed(1) + ' · ' : '') + '成本 NT$' + money(costOf(p.id)) + '</div>' +
                    '</td>' +
                    '<td><div class="pg-ops">' +
                      '<button class="btn btn-primary btn-xs" data-act="open-pair-lib" data-pid="' + p.id + '">搭配</button>' +
                      '<button class="btn btn-subtle btn-icon sm" data-act="preview-product" data-pid="' + p.id + '" title="预览详情">' + ico('eye', 'sm') + '</button>' +
                      (canDelete
                        ? '<button class="btn btn-subtle is-danger btn-icon sm" data-act="snail-remove-local" data-pid="' + p.id + '" title="删除商品及关联搭配">' + ico('trash', 'sm') + '</button>'
                        : '') +
                    '</div></td>' +
                  '</tr>';
                }).join('')
              : '<tr><td colspan="' + (canDelete ? 5 : 4) + '" style="text-align:center;padding:34px;color:var(--ink-3)">暂无符合条件的商品</td></tr>')) +
        '</tbody>' +
      '</table></div>' +
      (HAS_API
        ? renderPagerHtml('local-prod-page', ST.localProdPage.page, ST.localProdPage.totalPages, totalCount, curPageSize, list.length, ST.localProdPage.loading)
        : '') +
      '</div>' +
      bulkBarHtml +
    '</div>';
  }

  function renderProductsView() {
    return ST.prodTab === 'local' ? renderLocalProductsView() : renderSnailPullView();
  }

  var COMMON_CHAT_MODELS = ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1', 'claude-3-5-sonnet-20241022', 'gemini-2.5-flash', 'deepseek-chat', 'qwen-plus'];
  var COMMON_IMG_MODELS = ['gpt-image-1', 'dall-e-3', 'flux-pro', 'flux-dev', 'sdxl'];

  function clientClassifyModel(raw) {
    var id = String((raw && typeof raw === 'object' ? (raw.id || raw.name) : raw) || '').trim();
    if (!id) return null;
    if (raw && typeof raw === 'object' && (raw.type === 'chat' || raw.type === 'image' || raw.type === 'other') && raw.subLabel) {
      return { id: id, type: raw.type, subType: raw.subType || raw.type, subLabel: raw.subLabel, ownedBy: raw.ownedBy || raw.owned_by || '' };
    }
    var ownedBy = (raw && typeof raw === 'object') ? String(raw.owned_by || raw.ownedBy || '') : '';
    if (/(?:^|[\/_-])(?:bge-)?rerank(?:er)?(?:$|[\/_.-])/i.test(id)) return { id: id, type: 'other', subType: 'rerank', subLabel: '重排', ownedBy: ownedBy };
    if (/(?:^|[\/_-])(?:text-)?embed(?:ding|der)?s?(?:$|[\/_.-])|(?:^|[\/_-])(?:bge|gte|e5|voyage|jina-embed)(?:$|[\/_.-])/i.test(id)) return { id: id, type: 'other', subType: 'embedding', subLabel: '向量嵌入', ownedBy: ownedBy };
    if (/(?:^|[\/_-])(?:sora|veo|kling|runway|pika|luma|hailuo|cogvideo|hunyuan-video|seedance|vidu|video-gen|text-to-video|image-to-video)(?:$|[\/_.-])/i.test(id)) return { id: id, type: 'other', subType: 'video', subLabel: '视频生成', ownedBy: ownedBy };
    if (/(?:^|[\/_-])(?:whisper|tts|elevenlabs|playht|cosyvoice|suno|udio|asr|speech|transcribe|audio)(?:$|[\/_.-])|gpt-4o.*(?:audio|transcribe|tts|realtime)/i.test(id)) return { id: id, type: 'other', subType: 'audio', subLabel: '语音/音频', ownedBy: ownedBy };
    if (/(?:^|[\/_-])(?:omni-)?moderation(?:$|[\/_.-])|llama-guard|shieldgemma/i.test(id)) return { id: id, type: 'other', subType: 'moderation', subLabel: '内容风控', ownedBy: ownedBy };
    if (/(?:^|[\/_-])(?:gpt-image|chatgpt-image|dall-?e|imagen|flux|stable-diffusion|sdxl|sd-?3|sd-turbo|sd-lightning|midjourney|mj[_-]|ideogram|recraft|seedream|kolors|cogview|wanx|qwen-image|z-image|hidream|kandinsky|playground-v|aura-flow|nano-banana|bria|jimeng|img-?gen|text-to-image|t2i|image-gen(?:eration)?|image-edit|kontext)(?:$|[\/_.-])|grok.*image|gemini.*image|hunyuan.*image|step-.*image|janus.*image|doubao-seedream/i.test(id)) {
      return { id: id, type: 'image', subType: 'image', subLabel: '图像生成', ownedBy: ownedBy };
    }
    if (/(?:^|[\/_-])(?:gpt-|chatgpt-|o[134](?:$|[\/_.-])|claude|gemini|deepseek|qwen|qwq|glm|chatglm|llama|mistral|mixtral|gemma|yi-|moonshot|kimi|doubao|abab|minimax|ernie|hunyuan|spark|baichuan|step-|command-|grok|sonar|phi-|jamba|nova-|codestral|devstral|pixtral|coder|sonnet|opus|haiku|flash|instruct|chat|reasoning)/i.test(id)) {
      return { id: id, type: 'chat', subType: 'chat', subLabel: '文本对话', ownedBy: ownedBy };
    }
    return { id: id, type: 'other', subType: 'unknown', subLabel: '未分类', ownedBy: ownedBy };
  }

  function getAiModelCatalog(cfg) {
    var src = (cfg && Array.isArray(cfg.modelCatalog) && cfg.modelCatalog.length)
      ? cfg.modelCatalog
      : ((cfg && Array.isArray(cfg.availableModels)) ? cfg.availableModels : []);
    var seen = {};
    var out = [];
    src.forEach(function (item) {
      var entry = clientClassifyModel(item);
      if (!entry || seen[entry.id]) return;
      seen[entry.id] = true;
      out.push(entry);
    });
    return out;
  }

  function splitCatalogByType(catalog) {
    var res = { chat: [], image: [], other: [], unknown: [] };
    (catalog || []).forEach(function (m) {
      if (m.type === 'image') res.image.push(m);
      else if (m.type === 'chat') res.chat.push(m);
      else {
        res.other.push(m);
        if (m.subType === 'unknown') res.unknown.push(m);
      }
    });
    return res;
  }

  function collectAiConfigForm() {
    var cfg = ST.aiConfig || {};
    var scenes = cfg.scenes || {};
    var outScenes = {};
    Object.keys(scenes).forEach(function (k) {
      var sc = scenes[k];
      var mEl = document.getElementById('ais_model_' + k);
      var tEl = document.getElementById('ais_temp_' + k);
      var eEl = document.getElementById('ais_en_' + k);
      var mv = mEl ? mEl.value.trim() : sc.model;
      if (mv === '__custom__') mv = sc.model || '';
      outScenes[k] = {
        model: mv,
        temperature: (sc.type === 'chat' && tEl) ? Number(tEl.value) : null,
        enabled: eEl ? eEl.checked : sc.enabled !== false
      };
    });
    var enEl = document.getElementById('aic_enabled');
    var baseEl = document.getElementById('aic_base_url');
    var keyEl = document.getElementById('aic_api_key');
    var clrEl = document.getElementById('aic_clear_key');
    var dmEl = document.getElementById('aic_default_model');
    var dimEl = document.getElementById('aic_default_img_model');
    var refModeEl = document.getElementById('aic_ref_img_mode');
    var toEl = document.getElementById('aic_timeout');
    var dmVal = dmEl ? dmEl.value.trim() : (cfg.defaultModel || 'gpt-4o-mini');
    var dimVal = dimEl ? dimEl.value.trim() : (cfg.defaultImageModel || 'gpt-image-1');
    if (dmVal === '__custom__') dmVal = cfg.defaultModel || 'gpt-4o-mini';
    if (dimVal === '__custom__') dimVal = cfg.defaultImageModel || 'gpt-image-1';
    var payload = {
      enabled: enEl ? enEl.checked : false,
      baseUrl: baseEl ? baseEl.value.trim() : (cfg.baseUrl || 'https://api.openai.com/v1'),
      defaultModel: dmVal,
      defaultImageModel: dimVal,
      refImageMode: refModeEl ? refModeEl.value : (cfg.refImageMode || 'auto'),
      timeoutMs: toEl ? (Number(toEl.value) || 30000) : (cfg.timeoutMs || 30000),
      scenes: outScenes
    };
    var draftKey = (keyEl && keyEl.value.trim()) || ST.aiDraftApiKey || '';
    if (clrEl && clrEl.checked) payload.clearApiKey = true;
    else if (draftKey) payload.apiKey = draftKey;
    return payload;
  }

  function syncAiFormToState() {
    if (!ST.aiConfig || !document.getElementById('aic_base_url')) return;
    var keyEl = document.getElementById('aic_api_key');
    if (keyEl) ST.aiDraftApiKey = keyEl.value;
    var form = collectAiConfigForm();
    ST.aiConfig.enabled = form.enabled;
    ST.aiConfig.baseUrl = form.baseUrl;
    ST.aiConfig.defaultModel = form.defaultModel;
    ST.aiConfig.defaultImageModel = form.defaultImageModel;
    ST.aiConfig.refImageMode = form.refImageMode;
    ST.aiConfig.timeoutMs = form.timeoutMs;
    if (ST.aiConfig.scenes && form.scenes) {
      Object.keys(form.scenes).forEach(function (k) {
        if (!ST.aiConfig.scenes[k]) return;
        ST.aiConfig.scenes[k].enabled = form.scenes[k].enabled;
        ST.aiConfig.scenes[k].model = form.scenes[k].model;
        if (ST.aiConfig.scenes[k].type === 'chat' && form.scenes[k].temperature != null && !Number.isNaN(form.scenes[k].temperature)) {
          ST.aiConfig.scenes[k].temperature = form.scenes[k].temperature;
        }
      });
    }
  }

  function renderModelPickerHtml(fieldId, sceneType, currentValue, grouped, placeholder) {
    var val = String(currentValue || '').trim();
    var isImg = sceneType === 'image';
    var isEmb = sceneType === 'embedding';
    var isVid = sceneType === 'video';
    var isAud = sceneType === 'audio';
    var typeLbl = isImg ? '图像' : (isEmb ? '向量' : (isVid ? '视频' : (isAud ? '语音' : '文本')));
    var typedList = isImg
      ? grouped.image
      : (isEmb
        ? (grouped.other || []).filter(function (m) { return m.subType === 'embedding'; })
        : (isVid
          ? (grouped.other || []).filter(function (m) { return m.subType === 'video'; })
          : (isAud
            ? (grouped.other || []).filter(function (m) { return m.subType === 'audio'; })
            : grouped.chat)));
    var presets = isImg
      ? COMMON_IMG_MODELS
      : (isEmb
        ? ['text-embedding-3-small', 'text-embedding-3-large', 'bge-m3', 'text-embedding-v3']
        : (isVid
          ? ['kling-v1-6', 'seedance-1-0', 'wan-2.1-i2v', 'sora', 'veo-2']
          : (isAud
            ? ['tts-1', 'tts-1-hd', 'gpt-4o-mini-tts', 'cosyvoice-v2']
            : COMMON_CHAT_MODELS)));
    var typedIds = {};
    typedList.forEach(function (m) { typedIds[m.id] = true; });
    var presetList = presets.filter(function (id) { return !typedIds[id]; });
    var presetIds = {};
    presetList.forEach(function (id) { presetIds[id] = true; });
    var unknownList = grouped.unknown.filter(function (m) { return !typedIds[m.id] && !presetIds[m.id]; });
    var unknownIds = {};
    unknownList.forEach(function (m) { unknownIds[m.id] = true; });

    var knownOption = !val || typedIds[val] || presetIds[val] || unknownIds[val];
    var forceCustom = Boolean(ST.aiCustomModelFields && ST.aiCustomModelFields[fieldId]);
    var useCustom = forceCustom || !knownOption;

    if (useCustom) {
      return '<div class="ai-picker-row">' +
        '<input class="inp" id="' + esc(fieldId) + '" value="' + esc(val) + '" placeholder="' + esc(placeholder || ('输入' + typeLbl + '模型 ID')) + '">' +
        '<button type="button" class="ai-picker-toggle" data-act="ai-model-mode" data-field="' + esc(fieldId) + '" data-mode="select">选列表</button>' +
      '</div>';
    }

    var optsHtml = '';
    if (typedList.length) {
      optsHtml += '<optgroup label="中转站 · ' + typeLbl + '模型（' + typedList.length + ' 个）">' +
        typedList.map(function (m) {
          return '<option value="' + esc(m.id) + '"' + (m.id === val ? ' selected' : '') + '>' + esc(m.id) + (m.ownedBy ? ' · ' + esc(m.ownedBy) : '') + '</option>';
        }).join('') +
      '</optgroup>';
    }
    if (presetList.length) {
      optsHtml += '<optgroup label="常用推荐 · ' + typeLbl + '模型（' + presetList.length + ' 个）">' +
        presetList.map(function (id) {
          return '<option value="' + esc(id) + '"' + (id === val ? ' selected' : '') + '>' + esc(id) + '</option>';
        }).join('') +
      '</optgroup>';
    }
    if (unknownList.length) {
      optsHtml += '<optgroup label="中转站 · 未分类模型（' + unknownList.length + ' 个）">' +
        unknownList.map(function (m) {
          return '<option value="' + esc(m.id) + '"' + (m.id === val ? ' selected' : '') + '>' + esc(m.id) + (m.ownedBy ? ' · ' + esc(m.ownedBy) : '') + '</option>';
        }).join('') +
      '</optgroup>';
    }
    optsHtml += '<option value="__custom__">手动输入自定义模型 ID…</option>';

    return '<div class="ai-picker-row">' +
      '<select class="inp ai-model-sel" id="' + esc(fieldId) + '" data-aic-picker="1" data-prev="' + esc(val) + '">' + optsHtml + '</select>' +
      '<button type="button" class="ai-picker-toggle" data-act="ai-model-mode" data-field="' + esc(fieldId) + '" data-mode="custom" title="切换为手动输入任意模型 ID">自定义</button>' +
    '</div>';
  }

  function renderVectorIndexCardHtml(cfg) {
    var st = ST.styleProfileStats || {};
    var total = Number(st.total) || localProductTotalCount();
    var profiled = Number(st.profiled) || 0;
    var wearableTotal = st.wearableTotal != null ? Number(st.wearableTotal) : total;
    var embeddedWearable = st.embeddedWearable != null ? Number(st.embeddedWearable) : (Number(st.embedded) || 0);
    var embeddedLive = Number(st.embeddedLive) || 0;
    var embeddedLocal = Number(st.embeddedLocal) || 0;
    var unembedded = st.unembeddedWearable != null ? Number(st.unembeddedWearable) : Math.max(0, wearableTotal - embeddedWearable);
    var covPct = wearableTotal > 0 ? Math.min(100, Math.round((embeddedWearable / wearableTotal) * 100)) : 0;

    var embScene = (cfg && cfg.scenes && cfg.scenes.outfit_embedding) || {};
    var liveEmbReady = Boolean(cfg && cfg.mode === 'live' && embScene.enabled && embScene.model);
    var engineHint = liveEmbReady
      ? ('外部 AI 向量模型（' + esc(embScene.model) + '）已就绪，点击「后台补建 / 升级向量」将自动升级全库为高精度语义向量')
      : '当前使用内置时尚语义向量（local-fashion-vec-v1，零 API 费用，自动随启动与同步补建）；如需更高精度可开启上方「全池召回 · 互补向量检索」场景';

    var job = ST.embJob || null;
    var isRunning = Boolean(job && job.status === 'running');
    var statusDot = isRunning
      ? '<span class="dot-status is-ok"><i></i>后台补建中</span>'
      : (wearableTotal > 0 && unembedded === 0
        ? '<span class="dot-status is-ok"><i></i>全库已就绪 (' + covPct + '%)</span>'
        : '<span class="dot-status is-warn"><i></i>已覆盖 ' + covPct + '%</span>');

    var jobBarHtml = '';
    if (job) {
      var jTotal = Math.max(1, Number(job.totalTarget) || 0);
      var jProc = Math.min(jTotal, Number(job.processedCount) || 0);
      var jPct = job.status === 'completed' ? 100 : Math.min(99, Math.round((jProc / jTotal) * 100));
      var jModeTag = job.mode === 'live'
        ? '<span class="tag tag-purple">外部 AI · ' + esc(job.model || '') + '</span>'
        : '<span class="tag tag-blue">本地语义 · ' + esc(job.model || 'local-fashion-vec-v1') + '</span>';
      var jStatusLbl = job.status === 'running' ? '正在后台构建向量索引…'
        : (job.status === 'completed' ? '最近一次后台补建已完成'
          : (job.status === 'cancelled' ? '任务已手动停止' : '任务异常中止'));
      jobBarHtml =
        '<div style="margin-top:12px;padding:10px 12px;border-radius:8px;background:var(--bg-2);border:1px solid var(--border)">' +
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px">' +
            '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;font-weight:600;color:var(--ink)">' +
              '<span>' + jStatusLbl + '</span>' + jModeTag +
            '</div>' +
            '<div style="display:flex;align-items:center;gap:8px">' +
              '<span class="tnum" style="font-size:12px;color:var(--ink-2)">' + money(jProc) + ' / ' + money(job.totalTarget || 0) + ' 款（已写入 ' + money(job.indexedCount || 0) + '）</span>' +
              (isRunning ? '<button type="button" class="btn btn-danger btn-xs" data-act="emb-index-cancel">停止</button>' : '') +
            '</div>' +
          '</div>' +
          '<div style="height:6px;border-radius:99px;background:var(--border);overflow:hidden">' +
            '<div style="height:100%;width:' + jPct + '%;background:' + (job.status === 'error' ? 'var(--danger)' : (job.mode === 'live' ? '#7c3aed' : '#2563eb')) + ';transition:width .25s ease"></div>' +
          '</div>' +
          (job.lastError ? '<div style="margin-top:6px;font-size:11px;color:var(--danger)">' + esc(job.lastError) + '</div>' : '') +
        '</div>';
    }

    var visualProfiled = Number(st.visualProfiled) || 0;
    var visualEligible = st.visualEligible != null ? Number(st.visualEligible) : wearableTotal;
    var visualJob = ST.visualJob || null;
    var isVlmRunning = Boolean(visualJob && visualJob.status === 'running');
    var vlmScene = (cfg && cfg.scenes && cfg.scenes.outfit_visual_profile) || {};
    var liveVlmReady = Boolean(cfg && cfg.mode === 'live' && vlmScene.enabled && vlmScene.model);

    var vlmBarHtml = '';
    if (visualJob) {
      var vTotal = Math.max(1, Number(visualJob.totalTarget) || 0);
      var vProc = Math.min(vTotal, Number(visualJob.processedCount) || 0);
      var vPct = visualJob.status === 'completed' ? 100 : Math.min(99, Math.round((vProc / vTotal) * 100));
      var vLbl = visualJob.status === 'running' ? '正在执行 VLM 视觉建档（3并发增量）…'
        : (visualJob.status === 'completed' ? '最近一次 VLM 视觉建档已完成'
          : (visualJob.status === 'cancelled' ? 'VLM 建档已停止' : 'VLM 建档中止'));
      vlmBarHtml =
        '<div style="margin-top:10px;padding:10px 12px;border-radius:8px;background:var(--bg-2);border:1px solid var(--border)">' +
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px">' +
            '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;font-weight:600;color:var(--ink)">' +
              '<span>' + vLbl + '</span>' +
              (visualJob.model ? '<span class="tag tag-purple">' + esc(visualJob.model) + '</span>' : '') +
            '</div>' +
            '<div style="display:flex;align-items:center;gap:8px">' +
              '<span class="tnum" style="font-size:12px;color:var(--ink-2)">' + money(vProc) + ' / ' + money(visualJob.totalTarget || 0) + '（新增 ' + money(visualJob.liveCount || 0) + ' · 缓存 ' + money(visualJob.cachedCount || 0) + '）</span>' +
              (isVlmRunning ? '<button type="button" class="btn btn-danger btn-xs" data-act="vlm-profile-cancel">停止</button>' : '') +
            '</div>' +
          '</div>' +
          '<div style="height:6px;border-radius:99px;background:var(--border);overflow:hidden">' +
            '<div style="height:100%;width:' + vPct + '%;background:' + (visualJob.status === 'error' ? 'var(--danger)' : '#db2777') + ';transition:width .25s ease"></div>' +
          '</div>' +
          (visualJob.lastError ? '<div style="margin-top:6px;font-size:11px;color:var(--danger)">' + esc(visualJob.lastError) + '</div>' : '') +
        '</div>';
    }

    return '<div class="ai-cfg-card">' +
      '<div class="ai-cfg-hd">' +
        '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">' +
          '<h3>全池穿搭画像、VLM 视觉建档与向量索引</h3>' +
          statusDot +
        '</div>' +
        '<button type="button" class="btn btn-ghost btn-xs" data-act="emb-index-refresh">刷新统计</button>' +
      '</div>' +
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin-top:8px">' +
        '<div style="padding:10px 12px;border-radius:8px;background:var(--bg-2);border:1px solid var(--border)">' +
          '<div style="font-size:11px;color:var(--ink-3)">穿搭画像覆盖（层级/色值/厚薄/版型）</div>' +
          '<div class="tnum" style="font-size:18px;font-weight:700;color:var(--ink);margin-top:2px">' + money(profiled) + ' <span style="font-size:12px;font-weight:400;color:var(--ink-3)">/ ' + money(total) + '</span></div>' +
        '</div>' +
        '<div style="padding:10px 12px;border-radius:8px;background:var(--bg-2);border:1px solid var(--border)">' +
          '<div style="font-size:11px;color:var(--ink-3)">穿戴商品向量覆盖</div>' +
          '<div class="tnum" style="font-size:18px;font-weight:700;color:var(--ink);margin-top:2px">' + money(embeddedWearable) + ' <span style="font-size:12px;font-weight:400;color:var(--ink-3)">/ ' + money(wearableTotal) + ' (' + covPct + '%)</span></div>' +
        '</div>' +
        '<div style="padding:10px 12px;border-radius:8px;background:var(--bg-2);border:1px solid var(--border)">' +
          '<div style="font-size:11px;color:var(--ink-3)">VLM 视觉建档缓存（哈希去重）</div>' +
          '<div class="tnum" style="font-size:18px;font-weight:700;color:var(--ink);margin-top:2px">' + money(visualProfiled) + ' <span style="font-size:12px;font-weight:400;color:var(--ink-3)">/ ' + money(visualEligible) + '</span></div>' +
        '</div>' +
        '<div style="padding:10px 12px;border-radius:8px;background:var(--bg-2);border:1px solid var(--border)">' +
          '<div style="font-size:11px;color:var(--ink-3)">向量来源分布</div>' +
          '<div class="tnum" style="font-size:12px;color:var(--ink-2);margin-top:6px">外部 AI <b>' + money(embeddedLive) + '</b> · 本地语义 <b>' + money(embeddedLocal) + '</b> · 待补 <b>' + money(unembedded) + '</b></div>' +
        '</div>' +
      '</div>' +
      '<div class="pg-m" style="margin-top:8px">' + engineHint + '</div>' +
      jobBarHtml +
      vlmBarHtml +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">' +
        '<button type="button" class="btn btn-primary btn-sm" data-act="emb-index-start"' + (isRunning ? ' disabled' : '') + '>' + (liveEmbReady ? '后台补建 / 升级为 AI 向量' : '后台补建向量 (自动)') + '</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="emb-index-local"' + (isRunning ? ' disabled' : '') + '>仅本地语义补建</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="emb-index-rebuild"' + (isRunning ? ' disabled' : '') + '>强制全量重建</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="vlm-profile-start"' + (isVlmRunning ? ' disabled' : '') + ' title="' + (liveVlmReady ? '按 3 并发对未建档的高库存商品执行 VLM 视觉打标（每次最多 20 款）' : '请先启用上方「商品视觉建档 · VLM 增量打标」场景') + '">VLM 视觉建档 (20款/3并发)</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="rebuild-style-profiles"' + (ST.profileRebuilding ? ' disabled' : '') + '>' + (ST.profileRebuilding ? '刷新画像中…' : '刷新全库穿搭画像') + '</button>' +
      '</div>' +
    '</div>';
  }

  function renderAiConfigView() {
    var cfg = ST.aiConfig || {
      enabled: false, mode: 'mock', baseUrl: 'https://api.openai.com/v1',
      hasApiKey: false, apiKeyPreview: '', defaultModel: 'gpt-4o-mini',
      defaultImageModel: 'gpt-image-1', refImageMode: 'auto', timeoutMs: 30000, availableModels: [], modelCatalog: [], scenes: {}
    };
    var scenes = cfg.scenes || {};
    var sceneKeys = Object.keys(scenes);
    var liveReady = cfg.mode === 'live';
    var catalog = getAiModelCatalog(cfg);
    var grouped = splitCatalogByType(catalog);
    var totalFetched = catalog.length;
    var activeTab = ST.aiCatalogTab || 'chat';
    if (!['chat', 'image', 'other', 'all'].includes(activeTab)) activeTab = 'chat';
    var kw = String(ST.aiCatalogKw || '').trim().toLowerCase();
    var tabList = activeTab === 'all' ? catalog : (grouped[activeTab] || []);
    var filteredCatalog = kw
      ? tabList.filter(function (m) {
          return m.id.toLowerCase().indexOf(kw) > -1 ||
            (m.ownedBy && m.ownedBy.toLowerCase().indexOf(kw) > -1) ||
            (m.subLabel && m.subLabel.toLowerCase().indexOf(kw) > -1);
        })
      : tabList;

    var testRes = ST.aiTestResult || null;
    var keyHint = cfg.hasApiKey
      ? ('已保存：' + (cfg.apiKeyPreview || '••••') + '（留空保留原 Key）')
      : '未配置 Key 时自动走规则引擎';

    return '<div class="stack">' +
      (testRes
        ? '<div class="ai-test-res' + (testRes.pending ? '' : (testRes.ok ? ' is-ok' : ' is-err')) + '">' + esc(testRes.msg) + '</div>'
        : (cfg.lastTestStatus ? '<div class="ai-test-res">上次测试（' + esc(cfg.lastTestedAt || '-') + '）：' + esc(cfg.lastTestStatus) + '</div>' : '')) +

      '<div class="ai-cfg-card">' +
        '<div class="ai-cfg-hd">' +
          '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">' +
            '<h3>中转站连接</h3>' +
            (liveReady
              ? '<span class="dot-status is-ok"><i></i>实时中转</span>'
              : '<span class="dot-status is-warn"><i></i>规则模式</span>') +
            (totalFetched ? '<span class="tag tag-gray tnum">已拉取 ' + totalFetched + ' 模型</span>' : '') +
          '</div>' +
          '<label class="switch"><input type="checkbox" id="aic_enabled"' + (cfg.enabled ? ' checked' : '') + '><span class="track"></span><span>' + (cfg.enabled ? '启用实时调用' : '仅规则引擎') + '</span></label>' +
        '</div>' +
        '<div class="ai-cfg-grid">' +
          '<div class="field span-2"><label>Base URL（OpenAI 兼容 /v1 接口）</label>' +
            '<input class="inp" id="aic_base_url" placeholder="https://api.openai.com/v1" value="' + esc(cfg.baseUrl || '') + '">' +
            '<div class="ai-presets">' +
              '<button type="button" class="ai-preset-btn" data-act="ai-cfg-preset" data-url="https://api.openai.com/v1">OpenAI</button>' +
              '<button type="button" class="ai-preset-btn" data-act="ai-cfg-preset" data-url="https://openrouter.ai/api/v1">OpenRouter</button>' +
              '<button type="button" class="ai-preset-btn" data-act="ai-cfg-preset" data-url="https://api.deepseek.com/v1">DeepSeek</button>' +
              '<button type="button" class="ai-preset-btn" data-act="ai-cfg-preset" data-url="http://127.0.0.1:3001/v1">OneAPI / NewAPI</button>' +
            '</div>' +
          '</div>' +
          '<div class="field"><label>API Key</label>' +
            '<input class="inp" type="password" id="aic_api_key" placeholder="sk-..." value="' + esc(ST.aiDraftApiKey || '') + '">' +
            '<div class="hint">' + esc(keyHint) + '</div>' +
            (cfg.hasApiKey ? '<label class="pill-chk" style="margin-top:6px;width:fit-content"><input type="checkbox" id="aic_clear_key"><span>清空已保存 Key</span></label>' : '') +
          '</div>' +
          '<div class="field"><label>超时（ms）</label>' +
            '<input class="inp tnum" type="number" id="aic_timeout" min="5000" max="180000" step="1000" value="' + esc(cfg.timeoutMs || 30000) + '">' +
            '<div class="hint">生图场景建议 ≥ 30000ms</div>' +
          '</div>' +
          '<div class="field"><label>默认文本模型</label>' +
            renderModelPickerHtml('aic_default_model', 'chat', cfg.defaultModel || 'gpt-4o-mini', grouped, 'gpt-4o-mini') +
          '</div>' +
          '<div class="field"><label>默认图像模型</label>' +
            renderModelPickerHtml('aic_default_img_model', 'image', cfg.defaultImageModel || 'gpt-image-1', grouped, 'gpt-image-1') +
          '</div>' +
          '<div class="field span-2"><label>搭配生图 · 商品参考图上传协议</label>' +
            '<select class="sel" id="aic_ref_img_mode" style="width:100%">' +
              '<option value="auto"' + ((cfg.refImageMode || 'auto') === 'auto' ? ' selected' : '') + '>自动适配协议（推荐 · 上传商品实拍图并按模型兼容顺序尝试）</option>' +
              '<option value="edits"' + (cfg.refImageMode === 'edits' ? ' selected' : '') + '>表单上传 POST /images/edits（GPT-Image / Flux Kontext / NewAPI）</option>' +
              '<option value="chat"' + (cfg.refImageMode === 'chat' ? ' selected' : '') + '>多模态对话 POST /chat/completions（Gemini Image / Nano-Banana / GPT-4o-Image）</option>' +
              '<option value="generations"' + (cfg.refImageMode === 'generations' ? ' selected' : '') + '>JSON 参考图 POST /images/generations（豆包 Seedream / 即梦等）</option>' +
            '</select>' +
            '<div class="hint">生成摆拍图与模特上身图时，自动上传套装全部商品的真实主图/SKU色图作参考。</div>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="ai-cfg-card">' +
        '<div class="ai-cfg-hd">' +
          '<div><h3>分场景模型路由 <span class="pg-m tnum">' + sceneKeys.length + ' 项</span></h3></div>' +
        '</div>' +
        '<div class="pg-tbl-wrap"><table class="ai-scene-tbl">' +
          '<thead><tr>' +
            '<th style="width:52px">启用</th>' +
            '<th style="min-width:200px">业务场景</th>' +
            '<th style="width:64px">类型</th>' +
            '<th style="min-width:250px;width:270px">指定模型</th>' +
            '<th style="width:86px">Temp</th>' +
            '<th style="min-width:104px">试调</th>' +
          '</tr></thead>' +
          '<tbody>' +
            sceneKeys.map(function (k) {
              var sc = scenes[k];
              var isImg = sc.type === 'image';
              var isEmb = sc.type === 'embedding';
              var isVid = sc.type === 'video';
              var isAud = sc.type === 'audio';
              var tagCls = isImg ? 'tag-pink' : (isEmb ? 'tag-purple' : (isVid ? 'tag-warn' : (isAud ? 'tag-ok' : 'tag-blue')));
              var tagTxt = isImg ? '图像' : (isEmb ? '向量' : (isVid ? '视频' : (isAud ? '语音' : '文本')));
              var fbModel = isImg ? 'gpt-image-1' : (isEmb ? 'text-embedding-3-small' : (isVid ? 'kling-v1-6' : (isAud ? 'tts-1' : 'gpt-4o-mini')));
              var st = (ST.aiSceneTestMap && ST.aiSceneTestMap[k]) || null;
              return '<tr>' +
                '<td><label class="switch"><input type="checkbox" id="ais_en_' + esc(k) + '"' + (sc.enabled !== false ? ' checked' : '') + '><span class="track"></span></label></td>' +
                '<td><div style="font-weight:600;color:var(--ink)">' + esc(sc.label) + '</div><div class="pg-m">' + esc(sc.desc) + '</div></td>' +
                '<td><span class="tag ' + tagCls + '">' + tagTxt + '</span></td>' +
                '<td>' + renderModelPickerHtml('ais_model_' + k, sc.type, sc.model || '', grouped, fbModel) + '</td>' +
                '<td>' + ((isImg || isEmb || isVid || isAud)
                  ? '<span class="pg-m">—</span>'
                  : '<input class="inp tnum" type="number" step="0.1" min="0" max="2" style="width:70px;height:28px;font-size:12px" id="ais_temp_' + esc(k) + '" value="' + esc(sc.temperature != null ? sc.temperature : 0.7) + '">') +
                '</td>' +
                '<td><div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
                  '<button type="button" class="btn btn-ghost btn-xs" data-act="ai-scene-test" data-scene="' + esc(k) + '">试调</button>' +
                  (st ? '<span style="font-size:11px;color:' + (st.pending ? 'var(--ink-3)' : (st.ok ? (st.mode === 'mock' ? 'var(--warn)' : 'var(--ok)') : 'var(--danger)')) + '">' + esc(st.msg) + '</span>' : '') +
                '</div></td>' +
              '</tr>';
            }).join('') +
          '</tbody>' +
        '</table></div>' +
      '</div>' +

      renderVectorIndexCardHtml(cfg) +

      '<div class="ai-cfg-card">' +
        '<div class="ai-cfg-hd">' +
          '<div><h3>可用模型目录 <span class="pg-m tnum">' + totalFetched + ' 个</span></h3></div>' +
        '</div>' +
        '<div class="ai-cat-bar">' +
          '<div class="seg-group">' +
            '<button type="button" class="seg-btn' + (activeTab === 'chat' ? ' on' : '') + '" data-act="ai-cat-tab" data-v="chat">文本 <span class="cnt">' + grouped.chat.length + '</span></button>' +
            '<button type="button" class="seg-btn' + (activeTab === 'image' ? ' on' : '') + '" data-act="ai-cat-tab" data-v="image">图像 <span class="cnt">' + grouped.image.length + '</span></button>' +
            '<button type="button" class="seg-btn' + (activeTab === 'other' ? ' on' : '') + '" data-act="ai-cat-tab" data-v="other">其他 <span class="cnt">' + grouped.other.length + '</span></button>' +
            '<button type="button" class="seg-btn' + (activeTab === 'all' ? ' on' : '') + '" data-act="ai-cat-tab" data-v="all">全部 <span class="cnt">' + totalFetched + '</span></button>' +
          '</div>' +
          renderSearchBox('aic_catalog_kw', ST.aiCatalogKw || '', '筛选模型 ID / 厂商…', 220) +
        '</div>' +
        (!totalFetched
          ? '<div class="pg-m" style="padding:8px 0">点击右上角「测试 & 拉取模型」自动获取中转站全部可用模型。</div>'
          : (!filteredCatalog.length
            ? '<div class="pg-m" style="padding:8px 0">当前筛选条件下无匹配模型。</div>'
            : '<div class="ai-cat-list">' +
                filteredCatalog.map(function (m) {
                  var tagCls = m.type === 'image' ? 'tag-pink' : (m.type === 'chat' ? 'tag-blue' : 'tag-gray');
                  var opsHtml = '';
                  if (m.type === 'chat') {
                    opsHtml = '<button type="button" class="ai-cat-act" data-act="ai-cat-apply" data-target="default_chat" data-model="' + esc(m.id) + '">默认</button>' +
                      '<button type="button" class="ai-cat-act" data-act="ai-cat-apply" data-target="all_chat" data-model="' + esc(m.id) + '">全文本</button>';
                  } else if (m.type === 'image') {
                    opsHtml = '<button type="button" class="ai-cat-act" data-act="ai-cat-apply" data-target="default_image" data-model="' + esc(m.id) + '">默认</button>' +
                      '<button type="button" class="ai-cat-act" data-act="ai-cat-apply" data-target="all_image" data-model="' + esc(m.id) + '">全图像</button>';
                  } else if (m.subType === 'unknown') {
                    opsHtml = '<button type="button" class="ai-cat-act" data-act="ai-cat-apply" data-target="default_chat" data-model="' + esc(m.id) + '">文本</button>' +
                      '<button type="button" class="ai-cat-act" data-act="ai-cat-apply" data-target="default_image" data-model="' + esc(m.id) + '">图像</button>';
                  }
                  return '<div class="ai-cat-item">' +
                    '<div class="ai-cat-item-top">' +
                      '<span class="ai-cat-id" title="' + esc(m.id) + '">' + esc(m.id) + '</span>' +
                      '<span class="tag ' + tagCls + '" style="flex-shrink:0">' + esc(m.subLabel) + '</span>' +
                    '</div>' +
                    '<div class="ai-cat-item-bot">' +
                      '<span class="ai-cat-vendor">' + esc(m.ownedBy || '中转站') + '</span>' +
                      (opsHtml ? '<div class="ai-cat-ops">' + opsHtml + '</div>' : '') +
                    '</div>' +
                  '</div>';
                }).join('') +
              '</div>')) +
      '</div>' +
    '</div>';
  }

  /* ---------- 系统管理：用户管理 & 统一 API 配置 ---------- */
  function adminRoleLabel(role) {
    if (role === 'admin') return '超级管理员';
    if (role === 'viewer') return '只读访客';
    return '运营人员';
  }
  function adminRoleTagHtml(role) {
    if (role === 'admin') return '<span class="tag tag-pink">' + ico('shield', 'sm') + ' 超级管理员</span>';
    if (role === 'viewer') return '<span class="tag tag-gray">只读访客</span>';
    return '<span class="tag tag-blue">运营人员</span>';
  }
  function formatShortIso(ts) {
    var s = String(ts || '').trim();
    if (!s) return '—';
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) {
      var d = new Date(s);
      if (!isNaN(d.getTime())) {
        var p = function (n) { return n < 10 ? '0' + n : String(n); };
        return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
      }
      return s.slice(0, 16).replace('T', ' ');
    }
    return s;
  }

  function fetchAdminUsers(silent) {
    if (!HAS_API) return;
    if (!silent) { ST.adminUsersLoading = true; render(); }
    API.listAdminUsers().then(function (res) {
      ST.adminUsersLoading = false;
      if (res && Array.isArray(res.users)) ST.adminUsers = res.users;
      if (res && typeof res.canManageUsers === 'boolean') ST.canManageUsers = res.canManageUsers;
      render();
    }).catch(function (err) {
      ST.adminUsersLoading = false;
      render();
      if (!silent) apiFailToast('加载用户列表', err);
    });
  }

  function isCurrentAdminUser(u) {
    if (!u || !ST.currentUser) return false;
    if (ST.currentUser.id != null && Number(ST.currentUser.id) === Number(u.id)) return true;
    return String(ST.currentUser.username || '') === String(u.username || '');
  }

  function renderSystemUsersView() {
    var users = Array.isArray(ST.adminUsers) ? ST.adminUsers : [];
    var uf = ST.userFilter || { kw: '', role: 'all', status: 'all' };
    var kw = String(uf.kw || '').trim().toLowerCase();
    var activeCnt = users.filter(function (u) { return u.status !== 'disabled'; }).length;
    var disabledCnt = users.length - activeCnt;
    var adminCnt = users.filter(function (u) { return u.role === 'admin' && u.status !== 'disabled'; }).length;
    var sessionCnt = users.reduce(function (s, u) { return s + (Number(u.activeSessions) || 0); }, 0);
    var curUser = ST.currentUser || { username: 'admin', displayName: '超级管理员', role: 'admin' };

    var filtered = users.filter(function (u) {
      if (uf.role && uf.role !== 'all' && u.role !== uf.role) return false;
      if (uf.status && uf.status !== 'all') {
        var st = u.status === 'disabled' ? 'disabled' : 'active';
        if (st !== uf.status) return false;
      }
      if (!kw) return true;
      var hay = (String(u.username || '') + ' ' + String(u.displayName || '') + ' ' + String(u.remark || '') + ' ' + adminRoleLabel(u.role)).toLowerCase();
      return hay.indexOf(kw) > -1;
    });

    return '<div class="stack">' +
      '<div class="kpi-strip">' +
        '<div class="kpi-cell"><div class="k-lbl">后台账号总数</div><div class="k-val">' + users.length + '</div><div class="k-sub">启用 ' + activeCnt + ' · 禁用 ' + disabledCnt + '</div></div>' +
        '<div class="kpi-cell"><div class="k-lbl">超级管理员</div><div class="k-val">' + adminCnt + '</div><div class="k-sub">拥有用户与系统配置权限</div></div>' +
        '<div class="kpi-cell"><div class="k-lbl">在线会话数</div><div class="k-val">' + sessionCnt + '</div><div class="k-sub">HttpOnly Session 安全校验</div></div>' +
        '<div class="kpi-cell"><div class="k-lbl">当前登录账号</div><div class="k-val" style="font-size:17px">' + esc(curUser.username || 'admin') + '</div><div class="k-sub">' + esc(adminRoleLabel(curUser.role || 'admin')) + ' · scrypt 加盐存储</div></div>' +
      '</div>' +

      (!ST.canManageUsers
        ? '<div class="ai-test-res">当前账号为「' + esc(adminRoleLabel(curUser.role)) + '」，仅可查看本人资料与修改登录密码；新增/编辑/禁用其他用户需使用超级管理员账号。</div>'
        : '') +

      '<div class="toolbar">' +
        '<div class="toolbar-l">' +
          '<div class="seg-group">' +
            ['all', 'admin', 'operator', 'viewer'].map(function (r) {
              var lbl = r === 'all' ? '全部角色' : adminRoleLabel(r);
              return '<button type="button" class="seg-btn' + ((uf.role || 'all') === r ? ' on' : '') + '" data-act="sys-user-role" data-v="' + r + '">' + lbl + '</button>';
            }).join('') +
          '</div>' +
          '<div class="seg-group">' +
            ['all', 'active', 'disabled'].map(function (st) {
              var lbl = st === 'all' ? '全部状态' : (st === 'active' ? '已启用' : '已禁用');
              return '<button type="button" class="seg-btn' + ((uf.status || 'all') === st ? ' on' : '') + '" data-act="sys-user-status" data-v="' + st + '">' + lbl + '</button>';
            }).join('') +
          '</div>' +
          '<span class="pg-m tnum">共 ' + filtered.length + ' 个账号</span>' +
        '</div>' +
        '<div class="toolbar-r">' +
          renderSearchBox('user_kw', uf.kw || '', '搜索用户名 / 姓名 / 备注…', 220) +
        '</div>' +
      '</div>' +

      '<div class="pg-card"><div class="pg-tbl-wrap"><table class="pg-tbl pg-tbl-sticky-ops">' +
        '<thead><tr>' +
          '<th>账号 / 姓名</th>' +
          '<th>角色</th>' +
          '<th>状态</th>' +
          '<th>在线会话</th>' +
          '<th>最近登录 / 创建</th>' +
          '<th>备注</th>' +
          '<th>操作</th>' +
        '</tr></thead>' +
        '<tbody>' +
          (ST.adminUsersLoading
            ? renderTableSkeleton(7, 3, false)
            : (filtered.length
              ? filtered.map(function (u) {
                  var isSelf = isCurrentAdminUser(u);
                  var isDis = u.status === 'disabled';
                  var av = String(u.displayName || u.username || 'U').slice(0, 1).toUpperCase();
                  var sessNum = Number(u.activeSessions) || 0;
                  return '<tr>' +
                    '<td><div class="sys-user-cell">' +
                      '<span class="sys-user-av' + (u.role === 'admin' ? ' is-admin' : '') + (isDis ? ' is-disabled' : '') + '">' + esc(av) + '</span>' +
                      '<div style="min-width:0">' +
                        '<div class="sys-user-name-row">' +
                          '<span>' + esc(u.displayName || u.username) + '</span>' +
                          (isSelf ? '<span class="tag tag-ok">当前账号</span>' : '') +
                        '</div>' +
                        '<div class="sys-user-uname">@' + esc(u.username) + ' · #' + esc(u.id) + '</div>' +
                      '</div>' +
                    '</div></td>' +
                    '<td style="white-space:nowrap">' + adminRoleTagHtml(u.role) + '</td>' +
                    '<td style="white-space:nowrap">' +
                      (isDis
                        ? '<span class="dot-status is-danger"><i></i>已禁用</span>'
                        : '<span class="dot-status is-ok"><i></i>已启用</span>') +
                    '</td>' +
                    '<td class="tnum" style="white-space:nowrap">' +
                      (sessNum > 0
                        ? '<span class="tag tag-ok tnum">' + sessNum + ' 在线</span>'
                        : '<span class="pg-m">离线</span>') +
                    '</td>' +
                    '<td class="tnum" style="white-space:nowrap">' +
                      '<div style="font-size:12px;color:var(--ink)">' + esc(formatShortIso(u.lastLoginAt)) + '</div>' +
                      '<div class="pg-m">建于 ' + esc(formatShortIso(u.createdAt)) + '</div>' +
                    '</td>' +
                    '<td style="max-width:220px"><div class="pg-m" style="white-space:normal">' + esc(u.remark || '—') + '</div></td>' +
                    '<td><div class="pg-ops">' +
                      (ST.canManageUsers
                        ? '<button type="button" class="btn btn-subtle btn-xs" data-act="open-user-modal" data-uid="' + u.id + '">' + ico('edit', 'sm') + ' 编辑</button>'
                        : '') +
                      (isSelf || ST.canManageUsers
                        ? '<button type="button" class="btn btn-subtle btn-xs" data-act="open-user-pwd" data-uid="' + u.id + '">' + ico('key', 'sm') + ' ' + (isSelf ? '改密' : '重置密码') + '</button>'
                        : '') +
                      (ST.canManageUsers && !isSelf
                        ? '<button type="button" class="btn btn-subtle btn-xs" data-act="toggle-user-status" data-uid="' + u.id + '">' + (isDis ? '启用' : '禁用') + '</button>'
                        : '') +
                      (ST.canManageUsers && sessNum > 0 && !(isSelf && sessNum <= 1)
                        ? '<button type="button" class="btn btn-subtle btn-xs" data-act="kick-user" data-uid="' + u.id + '" title="强制清理在线会话">下线</button>'
                        : '') +
                      (ST.canManageUsers && !isSelf
                        ? '<button type="button" class="btn btn-subtle btn-icon sm" data-act="delete-user" data-uid="' + u.id + '" title="删除用户">' + ico('trash', 'sm') + '</button>'
                        : '') +
                    '</div></td>' +
                  '</tr>';
                }).join('')
              : '<tr><td colspan="7" style="text-align:center;padding:34px;color:var(--ink-3)">暂无匹配的后台用户</td></tr>')) +
        '</tbody>' +
      '</table></div></div>' +
    '</div>';
  }

  function renderWoniugouApiConfigView() {
    var s = ST.settings || {};
    var isLive = HAS_API && s.mode === 'live' && s.hasToken;
    var catNodeTotal = countCategoryNodes((ST.dictionaries && ST.dictionaries.category_tree) || []);
    var secretHint = s.hasAppSecret
      ? ('已保存密钥：' + (s.appSecretPreview || '••••') + '（留空保留原密钥）')
      : '未配置完整 App Key / App Secret 时默认使用样本模式';
    var hasAnyCred = Boolean(s.hasAppKey || s.hasAppSecret || s.hasToken);

    return '<div class="stack">' +
      '<div class="ai-cfg-card">' +
        '<div class="ai-cfg-hd">' +
          '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">' +
            '<h3>蜗牛购对外商品接口（HMAC-SHA256）</h3>' +
            (isLive
              ? '<span class="dot-status is-ok"><i></i>实时直连 · ' + esc(s.appKey || 'HMAC') + '</span>'
              : '<span class="dot-status is-warn"><i></i>样本调试模式</span>') +
            '<span class="tag tag-gray tnum">ERP 分类 ' + catNodeTotal + ' 节点</span>' +
          '</div>' +
          '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
            '<button type="button" class="btn btn-subtle btn-xs" data-act="wn-sync-dicts">' + ico('refresh', 'sm') + ' 同步分类树</button>' +
            '<button type="button" class="btn btn-subtle btn-xs" data-act="wn-open-logs">' + ico('fileText', 'sm') + ' 同步日志</button>' +
          '</div>' +
        '</div>' +

        '<div class="ai-cfg-grid">' +
          '<div class="field span-2">' +
            '<label>API 根地址（apiBase）</label>' +
            '<input class="inp" id="wn_api_base" value="' + esc(s.apiBase || 'https://api.woniugg.com') + '" placeholder="https://api.woniugg.com">' +
            '<div class="wn-env-pills">' +
              '<button type="button" class="btn btn-subtle btn-xs" data-act="wn-fill-env" data-v="prod">线上环境（api.woniugg.com）</button>' +
              '<button type="button" class="btn btn-subtle btn-xs" data-act="wn-fill-env" data-v="test">测试环境（219.145.93.10:8180）</button>' +
            '</div>' +
            '<div class="hint">自动拼接 <code>/api/external/product/categories</code> 与 <code>/api/external/product/list</code>，无需包含路径后缀。</div>' +
          '</div>' +
          '<div class="field">' +
            '<label>运行模式</label>' +
            '<select class="sel" id="wn_mode">' +
              '<option value="live"' + (s.mode === 'live' ? ' selected' : '') + '>实时直连（HMAC 签名）</option>' +
              '<option value="sample"' + (s.mode !== 'live' ? ' selected' : '') + '>样本调试</option>' +
            '</select>' +
          '</div>' +
          '<div class="field">' +
            '<label>CNY → TWD 汇率</label>' +
            '<input class="inp tnum" type="number" step="0.05" id="wn_rate" value="' + esc(s.cnyToTwdRate || 4.4) + '">' +
            '<div class="hint">用于按采购价估算新台币成本与搭配毛利率</div>' +
          '</div>' +
          '<div class="field">' +
            '<label>App Key（请求头 X-App-Key）</label>' +
            '<input class="inp" id="wn_app_key" value="' + esc(s.appKey || '') + '" placeholder="例如 tw_supplier" autocomplete="off">' +
          '</div>' +
          '<div class="field">' +
            '<label>App Secret（HMAC-SHA256 签名密钥）</label>' +
            '<input class="inp" type="password" id="wn_app_secret" placeholder="粘贴 App Secret（留空保留已保存密钥）" autocomplete="new-password">' +
            '<div class="hint">' + esc(secretHint) + '</div>' +
            (hasAnyCred ? '<label class="pill-chk" style="margin-top:6px;width:fit-content"><input type="checkbox" id="wn_clear_creds"><span>清空凭据并切回样本模式</span></label>' : '') +
          '</div>' +
        '</div>' +

        '<div id="wn_test_result" style="margin-top:12px">' + renderWnTestBoxHtml(ST.wnTestResult) + '</div>' +
        '<div class="confirm-sub" style="margin-top:12px">签名算法：<code>HMAC-SHA256(appSecret, appKey + timestamp + nonce)</code>。凭据仅保存在服务端 SQLite（<code>' + esc(ST.dbPath) + '</code>）或 <code>.env</code>（<code>WONIUGOU_APP_KEY</code> / <code>WONIUGOU_APP_SECRET</code>），接口永不明文回显密钥。</div>' +
      '</div>' +
    '</div>';
  }

  function fetchOpenApiConfig(silent) {
    if (!HAS_API) return;
    API.getOpenApiConfig().then(function (res) {
      if (res && res.openApiConfig) ST.openApiConfig = Object.assign({}, ST.openApiConfig, res.openApiConfig);
      if (res && res.approvedOutfitCount != null) ST.openApiApprovedCount = Number(res.approvedOutfitCount);
      if (res && res.suggestedBaseUrl) ST.openApiSuggestedBase = String(res.suggestedBaseUrl);
      render();
    }).catch(function (err) {
      if (!silent) apiFailToast('加载对外开放接口配置', err);
    });
  }

  function renderOpenApiConfigView() {
    var cfg = ST.openApiConfig || {};
    var approvedLocalCnt = ST.pairedSets.filter(function (r) { return r && r.auditStatus === 'approved' && r.enabled !== false && PM[r.mainPid]; }).length;
    var exportCnt = (HAS_API && ST.openApiApprovedCount != null) ? ST.openApiApprovedCount : approvedLocalCnt;
    var originFallback = (typeof window !== 'undefined' && window.location && /^https?:/.test(window.location.origin)) ? window.location.origin : 'https://your-domain.com';
    var effBase = (cfg.publicBaseUrl || ST.openApiSuggestedBase || originFallback).replace(/\/+$/, '');
    var isReady = Boolean(cfg.enabled && cfg.hasAppKey && cfg.hasAppSecret);
    var secretHint = cfg.hasAppSecret
      ? ('已保存密钥：' + (cfg.appSecretPreview || '••••') + (cfg.secretUpdatedAt ? (' · 更新于 ' + cfg.secretUpdatedAt) : '') + '（留空保留原密钥）')
      : '尚未生成 App Secret，可点击「生成/重置 48位密钥」或启用保存时自动生成';
    var endpoints = [
      { path: '/api/external/outfits/list', desc: '分页 / 增量（updatedSince）拉取已审核且已启用的搭配套装' },
      { path: '/api/external/outfits/by-product', desc: '按商品 ID / outerProductId 及可选颜色实时反查适用套装' },
      { path: '/api/external/outfits/detail', desc: '按套装 id 或编号（如 code=DP-1001）查询单个套装详情' },
      { path: '/api/external/outfits/ping', desc: 'HMAC-SHA256 签名连通性与服务器时钟校准探针' }
    ];
    var actVal = ST.openApiTestAction || 'list';
    var tRes = ST.openApiTestResult;

    return '<div class="stack">' +
      '<div class="ai-cfg-card">' +
        '<div class="ai-cfg-hd">' +
          '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">' +
            '<h3>对外开放接口 · 搭配套装导出（HMAC-SHA256）</h3>' +
            (isReady
              ? '<span class="dot-status is-ok"><i></i>已启用 · ' + esc(cfg.appKey || 'HMAC') + '</span>'
              : '<span class="dot-status is-warn"><i></i>' + (cfg.enabled ? '待生成密钥' : '未启用') + '</span>') +
            '<span class="tag tag-gray tnum">可导出已审核套装 ' + money(exportCnt) + ' 套</span>' +
          '</div>' +
          '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
            '<button type="button" class="btn btn-subtle btn-xs" data-act="oapi-open-doc">' + ico('fileText', 'sm') + ' 对接文档</button>' +
            '<button type="button" class="btn btn-subtle btn-xs" data-act="oapi-open-logs">' + ico('receipt', 'sm') + ' 调用日志</button>' +
          '</div>' +
        '</div>' +

        '<div class="ai-cfg-grid">' +
          '<div class="field">' +
            '<label>接口服务状态</label>' +
            '<label class="pill-chk" style="width:fit-content;margin-top:4px">' +
              '<input type="checkbox" id="oapi_enabled"' + (cfg.enabled ? ' checked' : '') + '>' +
              '<span>启用对外套装获取 API（供蜗牛购 HMAC 签名调用）</span>' +
            '</label>' +
            '<div class="hint">开启后仅暴露「已审核通过且已启用」的搭配套装，自动剥离成本、采购价与供应商等内部字段。</div>' +
          '</div>' +
          '<div class="field">' +
            '<label>默认商品来源范围</label>' +
            '<label class="pill-chk" style="width:fit-content;margin-top:4px">' +
              '<input type="checkbox" id="oapi_only_wn"' + (cfg.onlyWoniugouDefault ? ' checked' : '') + '>' +
              '<span>默认仅导出全部单品来自蜗牛购的套装（排除示例商品）</span>' +
            '</label>' +
            '<div class="hint">调用方也可通过查询参数 <code>onlyWoniugou=1</code> 或 <code>0</code> 按次覆盖。</div>' +
          '</div>' +
          '<div class="field">' +
            '<label>分配给蜗牛购的 App Key（请求头 X-App-Key）</label>' +
            '<input class="inp" id="oapi_app_key" value="' + esc(cfg.appKey || 'woniugou_outfit') + '" placeholder="例如 woniugou_outfit" autocomplete="off">' +
          '</div>' +
          '<div class="field">' +
            '<label>App Secret（HMAC-SHA256 签名密钥）</label>' +
            '<div style="display:flex;gap:8px;align-items:center">' +
              '<input class="inp" type="password" id="oapi_app_secret" placeholder="留空保留已保存密钥，或点击右侧自动生成" autocomplete="new-password" style="flex:1">' +
              '<button type="button" class="btn btn-ghost btn-sm" data-act="oapi-rotate-secret" style="flex-shrink:0">' + ico('key', 'sm') + ' 生成 / 重置密钥</button>' +
            '</div>' +
            '<div class="hint">' + esc(secretHint) + '</div>' +
          '</div>' +
          '<div class="field span-2">' +
            '<label>对外公网根地址（publicBaseUrl，用于补全摆拍图 / 模特图完整 URL）</label>' +
            '<input class="inp" id="oapi_public_base" value="' + esc(cfg.publicBaseUrl || '') + '" placeholder="留空自动使用访问域名（当前推导：' + esc(effBase) + '）">' +
            '<div class="hint">若通过反向代理（Nginx / 域名）对外提供服务，建议填写完整公网前缀（如 <code>https://outfit.example.com</code>），以确保生成的图片地址外网可直接访问。</div>' +
          '</div>' +
        '</div>' +

        (ST.openApiNewSecret
          ? '<div class="oapi-secret-banner">' +
              '<div class="oapi-secret-banner-hd">' +
                '<b>新生成的 App Secret（仅本次明文显示，请立即复制发送给蜗牛购对接方）</b>' +
                '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
                  '<button type="button" class="btn btn-primary btn-xs" data-act="copy-text" data-copy="' + esc(ST.openApiNewSecret) + '">复制 App Secret</button>' +
                  '<button type="button" class="btn btn-ghost btn-xs" data-act="oapi-copy-bundle">复制完整接入信息</button>' +
                  '<button type="button" class="btn btn-ghost btn-xs" data-act="oapi-dismiss-secret">我已保存</button>' +
                '</div>' +
              '</div>' +
              '<div class="oapi-secret-code" id="oapi_new_secret_val">' + esc(ST.openApiNewSecret) + '</div>' +
            '</div>'
          : '') +

        '<div class="confirm-sub" style="margin-top:12px">鉴权协议与蜗牛购对外商品接口完全一致：请求头携带 <code>X-App-Key</code>、<code>X-Timestamp</code>（10 位秒级时间戳，±300s 有效）、<code>X-Nonce</code>（5 分钟内防重放）、<code>X-Sign</code> = <code>hexLower(HMAC-SHA256(appSecret, appKey + timestamp + nonce))</code>（查询参数不参与签名）。</div>' +
      '</div>' +

      '<div class="ai-cfg-card">' +
        '<div class="ai-cfg-hd">' +
          '<h3>对外接口路径速览</h3>' +
          '<button type="button" class="btn btn-subtle btn-xs" data-act="oapi-open-doc">' + ico('fileText', 'sm') + ' 查看完整字段说明与代码示例</button>' +
        '</div>' +
        '<div class="oapi-endpoints">' +
          endpoints.map(function (ep) {
            var fullUrl = effBase + ep.path;
            return '<div class="oapi-ep-item">' +
              '<div style="min-width:0">' +
                '<div class="oapi-ep-path">GET ' + esc(ep.path) + '</div>' +
                '<div class="oapi-ep-desc">' + esc(ep.desc) + '</div>' +
              '</div>' +
              '<button type="button" class="btn btn-subtle btn-xs" data-act="copy-text" data-copy="' + esc(fullUrl) + '" style="flex-shrink:0">复制地址</button>' +
            '</div>';
          }).join('') +
        '</div>' +
      '</div>' +

      '<div class="ai-cfg-card">' +
        '<div class="ai-cfg-hd">' +
          '<h3>在线 HMAC-SHA256 签名联调测试台</h3>' +
          '<span class="pg-m">使用已保存的密钥在服务端真实签名并请求</span>' +
        '</div>' +
        '<div class="oapi-test-row">' +
          '<div class="field" style="min-width:190px">' +
            '<label>测试接口</label>' +
            '<select class="sel" id="oapi_test_action">' +
              '<option value="list"' + (actVal === 'list' ? ' selected' : '') + '>GET /list（分页列表）</option>' +
              '<option value="by-product"' + (actVal === 'by-product' ? ' selected' : '') + '>GET /by-product（按商品反查）</option>' +
              '<option value="detail"' + (actVal === 'detail' ? ' selected' : '') + '>GET /detail（单个详情）</option>' +
              '<option value="ping"' + (actVal === 'ping' ? ' selected' : '') + '>GET /ping（签名探测）</option>' +
            '</select>' +
          '</div>' +
          '<div class="field" style="width:150px">' +
            '<label>商品 ID（可选）</label>' +
            '<input class="inp tnum" id="oapi_test_pid" value="' + esc(ST.openApiTestPid || '') + '" placeholder="如 250358">' +
          '</div>' +
          '<div class="field" style="width:120px">' +
            '<label>颜色（可选）</label>' +
            '<input class="inp" id="oapi_test_color" value="' + esc(ST.openApiTestColor || '') + '" placeholder="如 黑色">' +
          '</div>' +
          '<div class="field" style="width:130px">' +
            '<label>套装编号（可选）</label>' +
            '<input class="inp" id="oapi_test_code" value="' + esc(ST.openApiTestCode || '') + '" placeholder="如 DP-1001">' +
          '</div>' +
          '<button type="button" class="btn btn-primary btn-sm" data-act="oapi-run-test">' + ico('plug', 'sm') + ' 发起签名试调</button>' +
        '</div>' +

        (tRes
          ? '<div style="margin-top:12px" class="stack">' +
              (tRes.loading
                ? '<div class="wn-test-box">正在服务端生成 HMAC-SHA256 签名并发起请求…</div>'
                : (tRes.ok
                    ? '<div class="wn-test-box is-ok"><b>试调成功</b> · HTTP ' + esc(tRes.status || 200) + ' · 耗时 ' + esc(tRes.latencyMs != null ? tRes.latencyMs : '-') + 'ms · <code>' + esc((tRes.request && tRes.request.url) || '') + '</code></div>'
                    : '<div class="wn-test-box is-err"><b>试调失败（HTTP ' + esc(tRes.status || '-') + '）：</b>' + esc(tRes.error || '请求失败') + '</div>')) +
              (tRes.request && tRes.request.headers
                ? '<pre class="oapi-pre">GET ' + esc(tRes.request.url || tRes.request.path) + '\n' +
                    'X-App-Key: ' + esc(tRes.request.headers['X-App-Key']) + '\n' +
                    'X-Timestamp: ' + esc(tRes.request.headers['X-Timestamp']) + '\n' +
                    'X-Nonce: ' + esc(tRes.request.headers['X-Nonce']) + '\n' +
                    'X-Sign: ' + esc(tRes.request.headers['X-Sign']) + '\n' +
                    '# signingText = ' + esc(tRes.request.signingText || '') + '</pre>'
                : '') +
              (tRes.response
                ? '<pre class="oapi-pre">' + esc(JSON.stringify(tRes.response, null, 2)) + '</pre>'
                : '') +
            '</div>'
          : '') +
      '</div>' +
    '</div>';
  }

  function openOpenApiLogsModal() {
    openDrawer(
      '<div class="drawer-hd"><h3>对外套装接口调用日志（最近 50 条）</h3><button class="modal-close" data-act="close-modal">×</button></div>' +
      '<div class="drawer-bd"><div id="oapi_logs_body"><div class="pg-m" style="padding:24px;text-align:center">加载中…</div></div></div>' +
      '<div class="drawer-ft"><span></span><button type="button" class="btn btn-ghost btn-sm" data-act="close-modal">关闭</button></div>',
      { wide: true }
    );
    if (!HAS_API) {
      var offEl = document.getElementById('oapi_logs_body');
      if (offEl) offEl.innerHTML = '<div class="pg-m" style="padding:24px;text-align:center">离线演示模式无实时日志，请启动 Node 服务后查看</div>';
      return;
    }
    API.getOpenApiLogs(50).then(function (res) {
      var el = document.getElementById('oapi_logs_body');
      if (!el) return;
      var rows = (res && Array.isArray(res.logs)) ? res.logs : [];
      el.innerHTML = rows.length
        ? '<table class="wn-log-tbl"><thead><tr><th>时间</th><th>App Key</th><th>路径与参数</th><th>状态</th><th>返回数</th><th>耗时</th><th>来源 IP</th></tr></thead><tbody>' +
            rows.map(function (r) {
              var ok = Number(r.statusCode) >= 200 && Number(r.statusCode) < 300;
              return '<tr>' +
                '<td class="tnum" style="white-space:nowrap">' + esc((r.createdAt || '').slice(0, 19).replace('T', ' ')) + '</td>' +
                '<td style="white-space:nowrap"><b>' + esc(r.appKey || '-') + '</b></td>' +
                '<td><code>' + esc(r.path + (r.queryStr ? '?' + r.queryStr : '')) + '</code>' + (r.errCode ? '<div class="pg-m" style="color:var(--danger)">' + esc(r.errCode) + '</div>' : '') + '</td>' +
                '<td><span class="tag ' + (ok ? 'tag-ok' : 'tag-danger') + ' tnum">' + esc(r.statusCode) + '</span></td>' +
                '<td class="tnum">' + esc(r.resultCount) + '</td>' +
                '<td class="tnum">' + esc(r.latencyMs) + 'ms</td>' +
                '<td class="tnum">' + esc(r.ip || '-') + '</td>' +
              '</tr>';
            }).join('') +
          '</tbody></table>'
        : '<div class="pg-m" style="padding:28px;text-align:center">暂无外部调用记录（可先在测试台发起一次签名试调）</div>';
    }).catch(function (err) {
      var el = document.getElementById('oapi_logs_body');
      if (el) el.innerHTML = '<div style="padding:20px;color:var(--danger)">加载失败：' + esc(err && err.message) + '</div>';
    });
  }

  function openOpenApiDocModal() {
    openDrawer(
      '<div class="drawer-hd"><h3>对外搭配套装获取 API 对接文档（供蜗牛购研发）</h3><button class="modal-close" data-act="close-modal">×</button></div>' +
      '<div class="drawer-bd"><div id="oapi_doc_body"><div class="pg-m" style="padding:24px;text-align:center">加载对接文档中…</div></div></div>' +
      '<div class="drawer-ft">' +
        '<div style="display:flex;gap:8px">' +
          '<button type="button" class="btn btn-ghost btn-sm" data-act="oapi-copy-doc">复制 Markdown</button>' +
          '<button type="button" class="btn btn-primary btn-sm" data-act="oapi-download-doc">' + ico('download', 'sm') + ' 下载对接文档 (.md)</button>' +
        '</div>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="close-modal">关闭</button>' +
      '</div>',
      { wide: true }
    );
    var renderDoc = function (md) {
      ST.openApiDocCache = md || '';
      var el = document.getElementById('oapi_doc_body');
      if (el) el.innerHTML = '<pre class="oapi-doc-pre">' + esc(md || '暂无文档内容') + '</pre>';
    };
    if (!HAS_API) {
      renderDoc('# 对外搭配套装获取 API（HMAC-SHA256）\n\n接口清单：\n- GET /api/external/outfits/ping\n- GET /api/external/outfits/list\n- GET /api/external/outfits/by-product\n- GET /api/external/outfits/detail\n\n完整 Markdown 文档位于仓库 docs/API对接文档-对外搭配套装获取接口.md（运行后端服务后可在此完整预览与下载）。');
      return;
    }
    API.getOpenApiDoc().then(function (res) {
      renderDoc((res && res.markdown) || '');
    }).catch(function (err) {
      var el = document.getElementById('oapi_doc_body');
      if (el) el.innerHTML = '<div style="padding:20px;color:var(--danger)">加载失败：' + esc(err && err.message) + '</div>';
    });
  }

  function renderSystemApiView() {
    var apiSub = (ST.sysApiSub === 'woniugou' || ST.sysApiSub === 'open_api') ? ST.sysApiSub : 'ai';
    var aiCfg = ST.aiConfig || {};
    var aiLive = Boolean(aiCfg.enabled && aiCfg.hasApiKey);
    var aiModelCnt = (Array.isArray(aiCfg.modelCatalog) && aiCfg.modelCatalog.length)
      ? aiCfg.modelCatalog.length
      : (Array.isArray(aiCfg.availableModels) ? aiCfg.availableModels.length : 0);
    var wnCfg = ST.settings || {};
    var wnLive = HAS_API && wnCfg.mode === 'live' && wnCfg.hasToken;
    var catNodeTotal = countCategoryNodes((ST.dictionaries && ST.dictionaries.category_tree) || []);
    var oapiCfg = ST.openApiConfig || {};
    var oapiReady = Boolean(oapiCfg.enabled && oapiCfg.hasAppKey && oapiCfg.hasAppSecret);

    return '<div class="stack">' +
      '<div class="sys-api-bar">' +
        '<button type="button" class="sys-api-card' + (apiSub === 'ai' ? ' on' : '') + '" data-act="switch-sys-api" data-v="ai">' +
          '<div class="sys-api-card-l">' +
            '<span class="sys-api-ico">' + ico('cpu') + '</span>' +
            '<div style="min-width:0">' +
              '<div class="sys-api-title">AI 中转站配置</div>' +
              '<div class="sys-api-sub">' + esc(aiCfg.baseUrl || 'OpenAI 兼容 /v1') + (aiModelCnt ? ' · ' + aiModelCnt + ' 模型' : '') + '</div>' +
            '</div>' +
          '</div>' +
          (aiLive
            ? '<span class="dot-status is-ok"><i></i>实时中转</span>'
            : '<span class="dot-status is-warn"><i></i>规则模式</span>') +
        '</button>' +
        '<button type="button" class="sys-api-card' + (apiSub === 'woniugou' ? ' on' : '') + '" data-act="switch-sys-api" data-v="woniugou">' +
          '<div class="sys-api-card-l">' +
            '<span class="sys-api-ico">' + ico('plug') + '</span>' +
            '<div style="min-width:0">' +
              '<div class="sys-api-title">蜗牛购商品接口</div>' +
              '<div class="sys-api-sub">' + esc(wnCfg.apiBase || 'https://api.woniugg.com') + ' · ' + catNodeTotal + ' 分类节点</div>' +
            '</div>' +
          '</div>' +
          (wnLive
            ? '<span class="dot-status is-ok"><i></i>实时直连</span>'
            : '<span class="dot-status is-warn"><i></i>样本模式</span>') +
        '</button>' +
        '<button type="button" class="sys-api-card' + (apiSub === 'open_api' ? ' on' : '') + '" data-act="switch-sys-api" data-v="open_api">' +
          '<div class="sys-api-card-l">' +
            '<span class="sys-api-ico">' + ico('send') + '</span>' +
            '<div style="min-width:0">' +
              '<div class="sys-api-title">对外开放接口（套装）</div>' +
              '<div class="sys-api-sub">供蜗牛购拉取已审核套装 · ' + esc(oapiCfg.appKey || 'woniugou_outfit') + '</div>' +
            '</div>' +
          '</div>' +
          (oapiReady
            ? '<span class="dot-status is-ok"><i></i>已启用</span>'
            : '<span class="dot-status is-warn"><i></i>未启用</span>') +
        '</button>' +
      '</div>' +
      (apiSub === 'woniugou'
        ? renderWoniugouApiConfigView()
        : (apiSub === 'open_api' ? renderOpenApiConfigView() : renderAiConfigView())) +
    '</div>';
  }

  function renderSystemView() {
    return ST.sysTab === 'api' ? renderSystemApiView() : renderSystemUsersView();
  }

  function openUserModal(uid) {
    var editing = uid != null
      ? (ST.adminUsers || []).filter(function (u) { return Number(u.id) === Number(uid); })[0] || null
      : null;
    var isSelf = editing ? isCurrentAdminUser(editing) : false;
    var roleVal = editing ? (editing.role || 'operator') : 'operator';
    var statusVal = editing ? (editing.status || 'active') : 'active';

    openDrawer(
      '<div class="drawer-hd"><h3>' + (editing ? ('编辑用户 <span class="tag tag-gray">@' + esc(editing.username) + '</span>') : '新增后台用户') + '</h3><button class="modal-close" data-act="close-modal">×</button></div>' +
      '<div class="drawer-bd stack" style="gap:12px">' +
        '<input type="hidden" id="um_id" value="' + (editing ? esc(editing.id) : '') + '">' +
        (editing
          ? '<div class="field"><label>登录用户名</label><input class="inp" value="' + esc(editing.username) + '" disabled><div class="hint">用户名创建后不可修改</div></div>'
          : '<div class="field"><label>登录用户名 *</label><input class="inp" id="um_username" placeholder="3~32位字母/数字/._-，如 ops_amy" autocomplete="off"><div class="hint">用于后台登录，全局唯一（不区分大小写）</div></div>') +
        '<div class="field"><label>显示名称</label><input class="inp" id="um_display_name" value="' + esc(editing ? (editing.displayName || '') : '') + '" placeholder="如 运营-小林（选填，留空默认使用用户名）"></div>' +
        (!editing
          ? '<div class="form-grid-2">' +
              '<div class="field"><label>初始密码 *</label><input class="inp" type="password" id="um_password" placeholder="至少 6 位字符" autocomplete="new-password"></div>' +
              '<div class="field"><label>确认密码 *</label><input class="inp" type="password" id="um_password2" placeholder="再次输入初始密码" autocomplete="new-password"></div>' +
            '</div>'
          : '') +
        '<div class="form-grid-2">' +
          '<div class="field"><label>角色权限</label><select class="sel" id="um_role">' +
            '<option value="admin"' + (roleVal === 'admin' ? ' selected' : '') + '>超级管理员（含用户管理）</option>' +
            '<option value="operator"' + (roleVal === 'operator' ? ' selected' : '') + '>运营人员（搭配/商品/订单）</option>' +
            '<option value="viewer"' + (roleVal === 'viewer' ? ' selected' : '') + '>只读访客（观察员）</option>' +
          '</select></div>' +
          '<div class="field"><label>账号状态</label><select class="sel" id="um_status"' + (isSelf ? ' disabled' : '') + '>' +
            '<option value="active"' + (statusVal !== 'disabled' ? ' selected' : '') + '>启用</option>' +
            '<option value="disabled"' + (statusVal === 'disabled' ? ' selected' : '') + '>禁用（立即下线）</option>' +
          '</select>' + (isSelf ? '<div class="hint">当前登录账号不可禁用</div>' : '') + '</div>' +
        '</div>' +
        '<div class="field"><label>备注说明</label><input class="inp" id="um_remark" value="' + esc(editing ? (editing.remark || '') : '') + '" placeholder="如 负责女装穿搭审核 / 供应链对接"></div>' +
        '<div class="confirm-sub">密码使用 Node <code>scrypt</code> 随机盐哈希保存至 SQLite <code>admin_users</code> 表，禁用或删除账号将自动吊销对应会话。</div>' +
      '</div>' +
      '<div class="drawer-ft">' +
        '<span></span>' +
        '<div style="display:flex;gap:8px">' +
          '<button type="button" class="btn btn-ghost btn-sm" data-act="close-modal">取消</button>' +
          '<button type="button" class="btn btn-primary btn-sm" data-act="save-user-modal">' + (editing ? '保存修改' : '创建用户') + '</button>' +
        '</div>' +
      '</div>',
      { narrow: true }
    );
  }

  function openUserPasswordModal(uid) {
    var target = (ST.adminUsers || []).filter(function (u) { return Number(u.id) === Number(uid); })[0] || null;
    if (!target && ST.currentUser && (uid == null || Number(uid) === Number(ST.currentUser.id))) {
      target = ST.currentUser;
    }
    if (!target) { toast('未找到目标用户'); return; }
    var isSelf = isCurrentAdminUser(target);

    openDrawer(
      '<div class="drawer-hd"><h3>' + (isSelf ? '修改当前账号密码' : ('重置用户密码 <span class="tag tag-gray">@' + esc(target.username) + '</span>')) + '</h3><button class="modal-close" data-act="close-modal">×</button></div>' +
      '<div class="drawer-bd stack" style="gap:12px">' +
        '<input type="hidden" id="up_uid" value="' + esc(target.id) + '">' +
        '<input type="hidden" id="up_is_self" value="' + (isSelf ? '1' : '0') + '">' +
        '<div class="confirm-sub">目标账号：<b>' + esc(target.displayName || target.username) + '</b>（<code>@' + esc(target.username) + '</code> · ' + esc(adminRoleLabel(target.role)) + '）</div>' +
        (isSelf
          ? '<div class="field"><label>当前密码 *</label><input class="inp" type="password" id="up_cur_pwd" placeholder="请输入当前登录密码" autocomplete="current-password"></div>'
          : '') +
        '<div class="field"><label>新密码 *</label><input class="inp" type="password" id="up_new_pwd" placeholder="请输入至少 6 位新密码" autocomplete="new-password"></div>' +
        '<div class="field"><label>确认新密码 *</label><input class="inp" type="password" id="up_new_pwd2" placeholder="请再次输入新密码" autocomplete="new-password"></div>' +
        '<div class="confirm-sub">' + (isSelf ? '修改成功后当前浏览器保持登录，其他设备上的历史会话将自动失效。' : '重置成功后该用户的所有在线会话将立即失效，需使用新密码重新登录。') + '</div>' +
      '</div>' +
      '<div class="drawer-ft">' +
        '<span></span>' +
        '<div style="display:flex;gap:8px">' +
          '<button type="button" class="btn btn-ghost btn-sm" data-act="close-modal">取消</button>' +
          '<button type="button" class="btn btn-primary btn-sm" data-act="save-user-pwd">' + (isSelf ? '确认修改' : '确认重置') + '</button>' +
        '</div>' +
      '</div>',
      { narrow: true }
    );
  }

  function fetchOrdersAndAnalytics(silent) {
    if (!HAS_API) return;
    if (!silent) { ST.ordersLoading = true; render(); }
    Promise.all([API.getAdminOrders(100), API.getAdminAnalytics()]).then(function (results) {
      ST.ordersLoading = false;
      ST.orders = (results[0] && Array.isArray(results[0].orders)) ? results[0].orders : [];
      ST.analytics = results[1] || null;
      if (ST.analytics) {
        ST.orderSummary = {
          orderCount: ST.analytics.orderCount || 0,
          bundleOrderCount: ST.analytics.bundleOrderCount || 0,
          gmv: ST.analytics.gmv || 0
        };
      }
      render();
    }).catch(function (err) {
      ST.ordersLoading = false;
      render();
      apiFailToast('加载订单与转化数据', err);
    });
  }

  var EVENT_LABELS = {
    bundle_view: '推荐卡曝光',
    bundle_swap: '换款 / 换套',
    bundle_item_click: '查看推荐单品',
    bundle_add: '一键加购套装',
    bundle_checkout: '套装下单成交',
    bundle_close: '关闭推荐卡',
    bundle_remove: '移除购物车套装'
  };

  function formatEventSummary(ev) {
    var p = ev && ev.payload && typeof ev.payload === 'object' ? ev.payload : {};
    var parts = [];
    if (p.order_no) parts.push('单号 ' + p.order_no);
    if (p.total != null) parts.push('实付 NT$' + money(p.total));
    if (p.bundle_price != null) parts.push('套装价 NT$' + money(p.bundle_price));
    if (p.saving != null) parts.push('省 NT$' + money(p.saving));
    if (p.bundle_count != null) parts.push('套装 ' + p.bundle_count + ' 套');
    if (p.spu_id) parts.push('SPU #' + p.spu_id);
    if (p.from_spu && p.to_spu) parts.push('#' + p.from_spu + ' → #' + p.to_spu);
    if (p.mode) parts.push(p.mode);
    if (!parts.length) {
      var raw = JSON.stringify(p);
      return raw === '{}' ? '—' : raw.slice(0, 80);
    }
    return parts.join(' · ');
  }

  function renderOrdersView() {
    if (!HAS_API) {
      return '<div class="empty-state"><h3>当前为离线演示模式</h3><p>运行 <code>npm start</code> 启动本地服务后，可查看真实订单、SKU 扣减与转化漏斗。</p></div>';
    }
    var a = ST.analytics || {};
    var ec = a.eventCounts || {};
    var evTotal = Object.keys(ec).reduce(function (s, k) { return s + (Number(ec[k]) || 0); }, 0);
    var orders = ST.orders || [];
    var of = ST.orderFilter || { kw: '', status: 'all' };
    var kw = String(of.kw || '').trim().toLowerCase();
    var filteredOrders = orders.filter(function (o) {
      if (of.status && of.status !== 'all' && o.status !== of.status) return false;
      if (kw) {
        var addr = o.address || {};
        var hay = [o.no || o.orderNo || '', addr.name || '', addr.phone || '', addr.store || '', addr.city || '', addr.detail || ''].join(' ').toLowerCase();
        if (hay.indexOf(kw) < 0) return false;
      }
      return true;
    });
    var payName = { cod: '货到付款', card: '信用卡', jko: '街口支付' };
    var statusTag = {
      pending_shipment: '<span class="dot-status is-ok"><i></i>待发货</span>',
      pending_payment: '<span class="dot-status is-warn"><i></i>待支付</span>'
    };

    var vView = Number(ec.bundle_view || 0);
    var vSwap = Number(ec.bundle_swap || 0);
    var vAdd = Number(ec.bundle_add || 0);
    var vCheckout = Number(ec.bundle_checkout || 0);
    var maxV = Math.max(1, vView, vSwap, vAdd, vCheckout);
    var pctSwap = Math.min(100, Math.round((vSwap * 100) / maxV));
    var pctAdd = Math.min(100, Math.round((vAdd * 100) / maxV));
    var pctChk = Math.min(100, Math.round((vCheckout * 100) / maxV));
    var rateAdd = vView > 0 ? ((vAdd * 100) / vView).toFixed(1) + '%' : '—';
    var rateOrder = vAdd > 0 ? ((vCheckout * 100) / vAdd).toFixed(1) + '%' : '—';
    var rateSwap = vView > 0 ? ((vSwap * 100) / vView).toFixed(1) + '%' : '—';

    return '<div class="stack">' +
      '<div class="kpi-strip">' +
        '<div class="kpi-cell"><div class="k-lbl">订单总数</div><div class="k-val">' + (a.orderCount || 0) + '</div><div class="k-sub">SQLite 实时记录</div></div>' +
        '<div class="kpi-cell"><div class="k-lbl">含套装订单</div><div class="k-val">' + (a.bundleOrderCount || 0) + '</div><div class="k-sub">占比 ' + (a.orderCount ? Math.round((a.bundleOrderCount || 0) * 100 / a.orderCount) : 0) + '%</div></div>' +
        '<div class="kpi-cell"><div class="k-lbl">累计成交额</div><div class="k-val">NT$' + money(a.gmv || 0) + '</div><div class="k-sub">SKU 实价结算</div></div>' +
        '<div class="kpi-cell"><div class="k-lbl">埋点事件</div><div class="k-val">' + evTotal + '</div><div class="k-sub">曝光→加购 ' + rateAdd + ' · 成交 ' + rateOrder + '</div></div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-hd">' +
          '<h2>订单记录 <span class="sub tnum">' + filteredOrders.length + ' 笔</span></h2>' +
          '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
            '<div class="seg-group">' +
              ['all', 'pending_shipment', 'pending_payment'].map(function (st) {
                var lbl = st === 'all' ? '全部' : (st === 'pending_shipment' ? '待发货' : '待支付');
                return '<button type="button" class="seg-btn' + ((of.status || 'all') === st ? ' on' : '') + '" data-act="order-status-pill" data-v="' + st + '">' + lbl + '</button>';
              }).join('') +
            '</div>' +
            renderSearchBox('order_kw', of.kw || '', '订单号 / 收货人 / 手机…', 210) +
          '</div>' +
        '</div>' +
        (ST.ordersLoading
          ? '<div class="pg-tbl-wrap"><table class="pg-tbl"><thead><tr><th>订单号</th><th>状态</th><th>支付</th><th>收货人</th><th>明细</th><th>实付</th><th>时间</th><th>操作</th></tr></thead><tbody>' + renderTableSkeleton(8, 4, false) + '</tbody></table></div>'
          : (!filteredOrders.length
            ? '<div class="card-bd"><div class="pg-m" style="text-align:center;padding:24px 0">' + (orders.length ? '无匹配订单' : '暂无订单记录，前往前台下单后将实时显示') + '</div></div>'
            : '<div class="pg-tbl-wrap"><table class="pg-tbl pg-tbl-sticky-ops"><thead><tr><th>订单号</th><th>状态</th><th>支付</th><th>收货人</th><th>明细</th><th>实付</th><th>时间</th><th>操作</th></tr></thead><tbody>' +
                filteredOrders.map(function (o) {
                  var ordNo = o.no || o.orderNo || '';
                  var addr = o.address || {};
                  var lineCount = (o.lines || []).reduce(function (s, l) { return s + (Number(l.qty) || 1); }, 0);
                  var bundleCount = (o.bundles || []).reduce(function (s, b) { return s + (Number(b.qty) || 1); }, 0);
                  return '<tr class="ord-row-click" data-act="view-order-detail" data-ord="' + esc(ordNo) + '">' +
                    '<td class="tnum"><b>' + esc(ordNo) + '</b></td>' +
                    '<td>' + (statusTag[o.status] || esc(o.status)) + '</td>' +
                    '<td>' + esc(payName[o.pay] || o.pay) + '</td>' +
                    '<td>' + esc(addr.name || '-') + '<div class="pg-m tnum">' + esc(addr.phone || '') + '</div></td>' +
                    '<td class="tnum">单品 ' + lineCount + ' · 套装 ' + bundleCount + '</td>' +
                    '<td class="tnum"><b>NT$' + money((o.totals && o.totals.total) || 0) + '</b></td>' +
                    '<td class="pg-m tnum" style="white-space:nowrap">' + esc(o.createdAt || '') + '</td>' +
                    '<td><button type="button" class="btn btn-subtle btn-xs" data-act="view-order-detail" data-ord="' + esc(ordNo) + '">明细</button></td>' +
                  '</tr>';
                }).join('') +
              '</tbody></table></div>')) +
      '</div>' +

      '<div class="card">' +
        '<div class="card-hd"><h2>转化漏斗</h2></div>' +
        '<div class="card-bd">' +
          '<div class="funnel-grid">' +
            '<div class="funnel-step"><div class="fs-lbl">1 · 推荐卡曝光</div><div class="fs-val">' + vView + '</div><div class="fs-bar"><i style="width:' + (vView ? 100 : 0) + '%"></i></div><div class="fs-rate">基准 100%</div></div>' +
            '<div class="funnel-step"><div class="fs-lbl">2 · 换款互动</div><div class="fs-val">' + vSwap + '</div><div class="fs-bar"><i style="width:' + pctSwap + '%"></i></div><div class="fs-rate">互动率 ' + rateSwap + '</div></div>' +
            '<div class="funnel-step"><div class="fs-lbl">3 · 一键加购</div><div class="fs-val">' + vAdd + '</div><div class="fs-bar"><i style="width:' + pctAdd + '%"></i></div><div class="fs-rate">曝光→加购 ' + rateAdd + '</div></div>' +
            '<div class="funnel-step is-accent"><div class="fs-lbl">4 · 下单成交</div><div class="fs-val">' + vCheckout + '</div><div class="fs-bar"><i style="width:' + pctChk + '%"></i></div><div class="fs-rate">加购→成交 ' + rateOrder + '</div></div>' +
          '</div>' +
          ((a.recentEvents || []).length
            ? '<div class="pg-tbl-wrap"><table class="pg-tbl"><thead><tr><th>事件</th><th>访客</th><th>明细</th><th>时间</th></tr></thead><tbody>' +
                (a.recentEvents || []).slice(0, 15).map(function (ev) {
                  var lbl = EVENT_LABELS[ev.eventName] || ev.eventName;
                  var tagCls = ev.eventName === 'bundle_checkout' ? 'tag-ok' : (ev.eventName === 'bundle_add' ? 'tag-pink' : 'tag-gray');
                  return '<tr><td><span class="tag ' + tagCls + '">' + esc(lbl) + '</span></td>' +
                    '<td class="pg-m" style="font-family:var(--font-mono)">' + esc(ev.visitorId || '-') + '</td>' +
                    '<td style="font-size:12px;color:var(--ink-2)">' + esc(formatEventSummary(ev)) + '</td>' +
                    '<td class="pg-m tnum" style="white-space:nowrap">' + esc(ev.createdAt || '') + '</td></tr>';
                }).join('') +
              '</tbody></table></div>'
            : '<div class="pg-m" style="text-align:center;padding:12px 0">暂无转化埋点事件</div>') +
        '</div>' +
      '</div>' +
    '</div>';
  }

  var isImeComposing = false;
  var searchDebounceTimer = null;

  function render() {
    if (searchDebounceTimer) { clearTimeout(searchDebounceTimer); searchDebounceTimer = null; }
    if (ST.nav === 'ai-config') {
      ST.nav = 'system';
      ST.sysTab = 'api';
      ST.sysApiSub = 'ai';
    }
    var isTodo = ST.nav === 'todo';
    var isProducts = ST.nav === 'products';
    var isModels = ST.nav === 'models';
    var isSystem = ST.nav === 'system';
    var isOrders = ST.nav === 'orders';
    var isRaw = ST.nav === 'raw';
    var isGghtReco = ST.nav === 'gght-reco';
    var isNanobot = ST.nav === 'nanobot';
    var isProductTest = ST.nav === 'product-test';
    var isAdAutomation = ST.nav === 'ad-automation';
    var isBundles = !isTodo && !isProducts && !isModels && !isSystem && !isOrders && !isRaw && !isGghtReco && !isNanobot && !isProductTest && !isAdAutomation;
    var isCreate = isBundles && ST.view === 'create';
    var isPickMain = isBundles && ST.view === 'pick-main';
    var combo = isCreate ? computePreviewCombo() : null;
    var approvedCount = ST.pairedSets.filter(function (r) { return r.auditStatus !== 'pending' && PM[r.mainPid]; }).length;
    var pendingCount = ST.pairedSets.filter(function (r) { return r.auditStatus === 'pending' && PM[r.mainPid]; }).length;
    var unpulledCount = SNAIL_MALL_CATALOG.filter(function (x) { return !isSnailPulled(x.id); }).length;
    var adminUserCount = Array.isArray(ST.adminUsers) ? ST.adminUsers.length : 0;
    var anyApiLive = Boolean(
      (ST.aiConfig && ST.aiConfig.mode === 'live') ||
      (HAS_API && ST.settings && ST.settings.mode === 'live' && ST.settings.hasToken) ||
      (ST.openApiConfig && ST.openApiConfig.ready)
    );
    var hasMock = hasAnyMockData();
    var syncPill = ST.dirty
      ? '<span class="sync-pill dirty"><i></i>未发布修改</span>'
      : '<span class="sync-pill" title="前台配置已同步"><i></i>' + (ST.publishedAt ? '已同步 ' + ST.publishedAt : '已同步') + '</span>';

    var topLeft, topRight, bodyHtml;
    if (isNanobot && NB) {
      topLeft = NB.renderTopLeft();
      topRight = NB.renderTopRight();
      bodyHtml = NB.renderView();
    } else if (isAdAutomation && ADAUTO) {
      topLeft = ADAUTO.renderTopLeft();
      topRight = ADAUTO.renderTopRight();
      bodyHtml = ADAUTO.renderView();
    } else if (isProductTest && PTEST) {
      topLeft = PTEST.renderTopLeft();
      topRight = PTEST.renderTopRight();
      bodyHtml = PTEST.renderView();
    } else if (isGghtReco && GGHT) {
      topLeft = GGHT.renderTopLeft();
      topRight = GGHT.renderTopRight();
      bodyHtml = GGHT.renderView();
    } else if (isRaw && RAW) {
      topLeft = RAW.renderTopLeft();
      topRight = RAW.renderTopRight();
      bodyHtml = RAW.renderView();
    } else if (isOrders) {
      topLeft = '<div class="adm-top-l"><h1>订单与转化</h1></div>';
      topRight = '<div class="adm-top-r">' +
        '<button class="btn btn-ghost btn-sm" data-act="refresh-orders">' + ico('refresh', 'sm') + ' 刷新</button>' +
      '</div>';
      bodyHtml = renderOrdersView();
    } else if (isSystem) {
      var isApiTab = ST.sysTab === 'api';
      var isWnApiSub = isApiTab && ST.sysApiSub === 'woniugou';
      var isOpenApiSub = isApiTab && ST.sysApiSub === 'open_api';
      topLeft = '<div class="adm-top-l">' +
        '<h1>系统管理</h1>' +
        '<span class="adm-top-sep"></span>' +
        '<div class="seg-group">' +
          '<button type="button" class="seg-btn' + (!isApiTab ? ' on' : '') + '" data-act="switch-sys-tab" data-v="users">用户管理' + (adminUserCount ? ' <span class="cnt">' + adminUserCount + '</span>' : '') + '</button>' +
          '<button type="button" class="seg-btn' + (isApiTab ? ' on' : '') + '" data-act="switch-sys-tab" data-v="api">API 配置</button>' +
        '</div>' +
      '</div>';
      if (!isApiTab) {
        topRight = '<div class="adm-top-r">' +
          '<button class="btn btn-ghost btn-sm" data-act="refresh-admin-users">' + ico('refresh', 'sm') + ' 刷新</button>' +
          '<button class="btn btn-ghost btn-sm" data-act="open-self-pwd">' + ico('key', 'sm') + ' 修改密码</button>' +
          (ST.canManageUsers
            ? '<button class="btn btn-primary btn-sm" data-act="open-user-modal" title="快捷键 N">' + ico('plus', 'sm') + ' 新增用户 <span class="kbd dark">N</span></button>'
            : '') +
        '</div>';
      } else if (isWnApiSub) {
        topRight = '<div class="adm-top-r">' +
          '<button class="btn btn-ghost btn-sm" data-act="wn-test-conn">' + ico('plug', 'sm') + ' 测试连接</button>' +
          '<button class="btn btn-primary btn-sm" data-act="wn-save-settings">' + ico('save', 'sm') + ' 保存配置</button>' +
        '</div>';
      } else if (isOpenApiSub) {
        topRight = '<div class="adm-top-r">' +
          '<button class="btn btn-ghost btn-sm" data-act="oapi-open-doc">' + ico('fileText', 'sm') + ' 对接文档</button>' +
          '<button class="btn btn-ghost btn-sm" data-act="oapi-open-logs">' + ico('receipt', 'sm') + ' 调用日志</button>' +
          '<button class="btn btn-primary btn-sm" data-act="oapi-save-config">' + ico('save', 'sm') + ' 保存配置</button>' +
        '</div>';
      } else {
        topRight = '<div class="adm-top-r">' +
          '<button class="btn btn-ghost btn-sm" data-act="ai-cfg-test">' + ico('plug', 'sm') + ' 测试 & 拉取模型</button>' +
          '<button class="btn btn-primary btn-sm" data-act="ai-cfg-save">' + ico('save', 'sm') + ' 保存配置</button>' +
        '</div>';
      }
      bodyHtml = renderSystemView();
    } else if (isProducts) {
      var isLocalTab = ST.prodTab === 'local';
      var syncBusyTop = !!(ST.wnSyncJob && ST.wnSyncJob.status === 'running');
      topLeft = '<div class="adm-top-l">' +
        '<h1>商品管理</h1>' +
        '<span class="adm-top-sep"></span>' +
        '<div class="seg-group">' +
          '<button type="button" class="seg-btn' + (!isLocalTab ? ' on' : '') + (unpulledCount > 0 ? ' has-warn' : '') + '" data-act="switch-prod-tab" data-v="snail">蜗牛购拉取 <span class="cnt">' + unpulledCount + '</span></button>' +
          '<button type="button" class="seg-btn' + (isLocalTab ? ' on' : '') + '" data-act="switch-prod-tab" data-v="local">已导入商品 <span class="cnt tnum">' + money(localProductTotalCount()) + '</span></button>' +
        '</div>' +
      '</div>';
      topRight = '<div class="adm-top-r">' +
        syncPill +
        (isLocalTab
          ? '<button class="btn btn-primary btn-sm" data-act="switch-prod-tab" data-v="snail">' + ico('download', 'sm') + ' 去拉取商品</button>'
          : '<button class="btn btn-ghost btn-sm" data-act="snail-pull-all">' + ico('download', 'sm') + ' 拉取本页 (' + unpulledCount + ')</button>' +
            '<button class="btn btn-primary btn-sm" data-act="wn-open-sync-all"' + (syncBusyTop ? ' disabled' : '') + '>' + ico('refresh', 'sm') + (syncBusyTop ? ' 同步中…' : ' 一键同步全部') + '</button>') +
      '</div>';
      bodyHtml = renderProductsView();
    } else if (isModels) {
      topLeft = '<div class="adm-top-l"><h1>模特档案</h1></div>';
      topRight = '<div class="adm-top-r">' +
        '<button class="btn btn-primary btn-sm" data-act="open-model-modal" title="快捷键 N">' + ico('plus', 'sm') + ' 新增模特 <span class="kbd dark">N</span></button>' +
      '</div>';
      bodyHtml = renderModelsView();
    } else if (isTodo) {
      topLeft = '<div class="adm-top-l">' +
        '<h1>待搭配商品</h1>' +
        '<span class="tag tag-gray tnum">' + money(localProductTotalCount()) + ' 款</span>' +
      '</div>';
      topRight = '<div class="adm-top-r">' +
        syncPill +
        '<button class="btn btn-ghost btn-sm" data-act="nav-bundles" data-audit="pending">待审核 (' + pendingCount + ') →</button>' +
      '</div>';
      bodyHtml = renderTodoProductsView();
    } else if (isPickMain) {
      topLeft = '<div class="adm-top-l">' +
        '<button type="button" class="back-btn" data-act="back-list">' + ico('arrowLeft', 'sm') + ' 返回</button>' +
        '<h1>新建搭配 · 选择主商品</h1>' +
      '</div>';
      topRight = '<div class="adm-top-r">' + syncPill + '</div>';
      bodyHtml = renderPickMainView();
    } else if (isCreate) {
      topLeft = '<div class="adm-top-l">' +
        '<button type="button" class="back-btn" data-act="back-list">' + ico('arrowLeft', 'sm') + ' 返回</button>' +
        '<h1 class="tnum">' + (ST.editingId ? '编辑搭配 #' + ST.previewMainPid : '新建搭配 #' + ST.previewMainPid) + '</h1>' +
        '<span class="adm-top-sep"></span>' +
        '<div class="seg-group">' +
          '<button type="button" class="seg-btn' + (ST.mode === 'ai' ? ' on' : '') + '" data-act="mode" data-v="ai">' + ico('sparkles', 'sm') + ' AI 智能搭配</button>' +
          '<button type="button" class="seg-btn' + (ST.mode === 'manual' ? ' on' : '') + '" data-act="mode" data-v="manual">' + ico('sliders', 'sm') + ' 手工精调</button>' +
        '</div>' +
      '</div>';
      topRight = '<div class="adm-top-r">' +
        syncPill +
        '<button class="btn btn-ghost btn-sm" data-act="save-back">保存返回</button>' +
        '<button class="btn btn-brand btn-sm" data-act="publish">' + ico('send', 'sm') + ' 发布前台</button>' +
      '</div>';
      bodyHtml = '<div class="grid-2">' +
        '<div class="stack">' +
          (ST.mode === 'ai' ? renderAiMode() : renderManualMode(combo)) +
        '</div>' +
        renderPhonePreview(combo) +
      '</div>';
    } else {
      var isPendingTab = ST.auditTab === 'pending';
      topLeft = '<div class="adm-top-l">' +
        '<h1>套装搭配</h1>' +
        '<span class="adm-top-sep"></span>' +
        '<div class="seg-group">' +
          '<button type="button" class="seg-btn' + (!isPendingTab ? ' on' : '') + '" data-act="switch-audit" data-v="approved">已审核 <span class="cnt">' + approvedCount + '</span></button>' +
          '<button type="button" class="seg-btn' + (isPendingTab ? ' on' : '') + (pendingCount > 0 ? ' has-warn' : '') + '" data-act="switch-audit" data-v="pending">待审核 <span class="cnt">' + pendingCount + '</span></button>' +
        '</div>' +
      '</div>';
      topRight = '<div class="adm-top-r">' +
        syncPill +
        '<button class="btn btn-ghost btn-sm" data-act="open-discount-bulk" title="批量设置商品搭配折扣或默认折扣">' + ico('percent', 'sm') + ' 批量设折扣</button>' +
        '<button class="btn btn-primary btn-sm" data-act="open-create" title="快捷键 N">' + ico('plus', 'sm') + ' 新建搭配 <span class="kbd dark">N</span></button>' +
      '</div>';
      bodyHtml = renderBundlesListView();
    }

    var sideCol = !!ST.sidebarCollapsed;
    var rawOpen = ST.rawMenuOpen !== false;
    var snailProOpen = ST.snailProMenuOpen !== false;
    var sysOpen = ST.sysMenuOpen !== false;
    var rawDatasets = RAW ? RAW.getDatasets() : [];
    var rawActiveCat = RAW ? RAW.getActiveCategory() : 'orders';
    var curUserObj = ST.currentUser || {};
    var curUsername = curUserObj.username || 'admin';
    var curDisplayName = curUserObj.displayName || curUsername;
    var curRoleLabel = curUserObj.role === 'operator' ? '运营账号' : (curUserObj.role === 'viewer' ? '只读账号' : '超级管理员');
    var userInitial = curUsername.slice(0, 1).toUpperCase();
    var adAlertCnt = (ADAUTO && typeof ADAUTO.getOpenAlertCount === 'function') ? ADAUTO.getOpenAlertCount() : 0;
    ST.topMenuOpen = false;
    var topUtils = '<div class="adm-top-utils">' +
      (adAlertCnt > 0
        ? '<button type="button" class="adm-util-btn adf-top-alert-btn" data-act="nav-ad-alerts" title="广告流转实时报警（拒审/缺货当场处理）">' +
            '<span class="adf-pulse-dot"></span>' +
            '<span class="adm-util-lbl">广告报警 (' + adAlertCnt + ')</span>' +
          '</button>'
        : '') +
      '<a class="adm-util-btn" href="../shop/index.html" target="_blank" title="新标签页打开前台商城">' +
        ico('external', 'sm') +
        '<span class="adm-util-lbl">前台商城</span>' +
      '</a>' +
      '<div class="adm-menu-wrap" id="adm-top-menu-wrap">' +
        '<button type="button" class="adm-user-trigger" data-act="toggle-top-menu" aria-haspopup="menu" aria-expanded="false" title="' + (hasMock ? '含示例数据 · 点击展开账号与工具' : '生产数据 · 点击展开账号与工具') + '">' +
          '<span class="adm-env-dot' + (hasMock ? ' is-warn' : '') + '" aria-hidden="true"></span>' +
          (HAS_API
            ? '<span class="adm-user-avatar">' + esc(userInitial) + '</span><span class="adm-user-trigger-name">' + esc(curUsername) + '</span>'
            : '<span class="adm-user-trigger-name">' + (hasMock ? '含示例数据' : '生产数据') + '</span>') +
          '<span class="adm-menu-caret">' + ico('chevronDown', 'sm') + '</span>' +
        '</button>' +
        '<div class="adm-top-menu" role="menu">' +
          '<div class="adm-menu-hd">' +
            (HAS_API
              ? '<div class="adm-menu-user">' +
                  '<span class="adm-user-avatar">' + esc(userInitial) + '</span>' +
                  '<div class="adm-menu-user-info">' +
                    '<div class="adm-menu-user-name">' + esc(curDisplayName) + '</div>' +
                    '<div class="adm-menu-user-role">' + esc(curUsername) + ' · ' + esc(curRoleLabel) + '</div>' +
                  '</div>' +
                '</div>'
              : '') +
            '<div class="adm-menu-env">' +
              '<span>当前环境</span>' +
              '<span class="dot-status ' + (hasMock ? 'is-warn' : 'is-ok') + '"><i></i>' + (hasMock ? '含示例数据' : '生产数据') + '</span>' +
            '</div>' +
          '</div>' +
          '<div class="adm-menu-sep"></div>' +
          '<a class="adm-menu-item" href="../shop/index.html" target="_blank" data-close-top-menu="1" role="menuitem">' + ico('external', 'sm') + '<span>前台商城</span></a>' +
          '<a class="adm-menu-item" href="../gght-reco/index.html" target="_blank" data-close-top-menu="1" role="menuitem" title="打开逛逛海淘移动端推荐原型">' + ico('external', 'sm') + '<span>海淘推荐原型</span></a>' +
          '<button type="button" class="adm-menu-item" data-act="open-shortcuts" role="menuitem">' + ico('keyboard', 'sm') + '<span>快捷键</span><span class="kbd">?</span></button>' +
          (HAS_API
            ? '<button type="button" class="adm-menu-item" data-act="open-self-pwd" role="menuitem">' + ico('key', 'sm') + '<span>修改密码</span></button>'
            : '') +
          '<div class="adm-menu-sep"></div>' +
          '<button type="button" class="adm-menu-item is-danger" data-act="reset-all" role="menuitem">' + ico('rotateCcw', 'sm') + '<span>恢复默认</span></button>' +
          (HAS_API
            ? '<button type="button" class="adm-menu-item is-danger" data-act="admin-logout" role="menuitem">' + ico('logOut', 'sm') + '<span>退出登录</span></button>'
            : '') +
        '</div>' +
      '</div>' +
    '</div>';

    root.innerHTML = '<div class="adm-shell' + (sideCol ? ' is-side-collapsed' : '') + '">' +
      '<aside class="adm-side">' +
        '<div class="adm-brand">' +
          '<div class="adm-brand-logo"><img src="../image/logo-72.png" alt="GG"></div>' +
          '<div class="adm-brand-txt"><div class="bt1">逛逛运动</div><div class="bt2">搭配管理后台</div></div>' +
          '<button type="button" class="adm-side-toggle" data-act="toggle-sidebar" title="' + (sideCol ? '展开侧栏 [' : '折叠侧栏 [') + '" aria-label="切换侧栏" aria-expanded="' + (!sideCol) + '">' + ico('sidebar', 'sm') + '</button>' +
        '</div>' +

        '<div class="adm-cmd-wrap">' +
          '<button type="button" class="adm-cmd-trigger" data-act="open-cmd" title="快捷搜索与命令 (⌘K / Ctrl+K)">' +
            ico('search', 'sm') +
            '<span>搜索 / 跳转…</span>' +
            '<span class="kbd">⌘K</span>' +
          '</button>' +
        '</div>' +

        '<nav class="adm-nav">' +
          '<div class="adm-nav-sec">运营</div>' +
          '<button class="adm-nav-item' + (isBundles ? ' on' : '') + '" data-act="nav-bundles" data-audit="' + esc(ST.auditTab || 'approved') + '" title="套装搭配 (1)">' +
            '<span class="ico">' + ico('layers') + (pendingCount > 0 ? '<i class="adm-ico-dot"></i>' : '') + '</span>' +
            '<span class="adm-nav-lbl">套装搭配</span>' +
            (pendingCount > 0 ? '<span class="adm-nav-badge is-warn" title="待审核 ' + pendingCount + ' 套">' + pendingCount + '</span>' : '<span class="adm-nav-badge">' + approvedCount + '</span>') +
          '</button>' +
          '<button class="adm-nav-item' + (isTodo ? ' on' : '') + '" data-act="nav-todo" data-todotab="' + esc(ST.todoTab || 'main') + '" title="待搭配商品 (2)">' +
            '<span class="ico">' + ico('puzzle') + '</span>' +
            '<span class="adm-nav-lbl">待搭配商品</span>' +
            '<span class="adm-nav-badge tnum">' + money(localProductTotalCount()) + '</span>' +
          '</button>' +
          '<button class="adm-nav-item' + (isModels ? ' on' : '') + '" data-act="nav-models" title="模特档案 (4)">' +
            '<span class="ico">' + ico('users') + '</span>' +
            '<span class="adm-nav-lbl">模特档案</span>' +
            '<span class="adm-nav-badge">' + ST.models.length + '</span>' +
          '</button>' +

          '<div class="adm-nav-sec">数据与系统</div>' +
          '<button class="adm-nav-item' + (isOrders ? ' on' : '') + '" data-act="nav-orders" title="订单与转化 (5)">' +
            '<span class="ico">' + ico('receipt') + '</span>' +
            '<span class="adm-nav-lbl">订单与转化</span>' +
            ((ST.orderSummary && ST.orderSummary.orderCount) ? '<span class="adm-nav-badge">' + ST.orderSummary.orderCount + '</span>' : '') +
          '</button>' +
          (RAW
            ? '<div class="adm-nav-group' + (rawOpen ? ' is-open' : '') + '">' +
                '<button class="adm-nav-item' + ((isRaw || isProducts) && !rawOpen ? ' on' : '') + '" data-act="toggle-raw-menu" title="原始数据 (6)">' +
                  '<span class="ico">' + ico('database') + '</span>' +
                  '<span class="adm-nav-lbl">原始数据</span>' +
                  '<span class="adm-nav-badge tnum">' + rawDatasets.length + '</span>' +
                  '<span class="adm-nav-caret">' + ico('chevronRight', 'sm') + '</span>' +
                '</button>' +
                (rawOpen
                  ? '<div class="adm-nav-sub">' +
                      rawDatasets.map(function (ds) {
                        if (ds.categoryKey === 'products') {
                          var prodTotalCnt = localProductTotalCount();
                          return '<button class="adm-nav-sub-item' + (isProducts ? ' on' : '') + '" data-act="nav-products" data-prodtab="' + esc(ST.prodTab || 'snail') + '" title="商品管理 (3) · 蜗牛购 API 拉取与已导入商品库">' +
                            '<span class="ico">' + ico('box', 'sm') + (unpulledCount > 0 ? '<i class="adm-ico-dot"></i>' : '') + '</span>' +
                            '<span class="adm-nav-lbl">商品管理</span>' +
                            (prodTotalCnt ? '<span class="adm-nav-badge tnum">' + money(prodTotalCnt) + '</span>' : (unpulledCount > 0 ? '<span class="adm-nav-badge tnum">' + unpulledCount + '</span>' : '')) +
                          '</button>';
                        }
                        var subOn = isRaw && rawActiveCat === ds.categoryKey;
                        return '<button class="adm-nav-sub-item' + (subOn ? ' on' : '') + '" data-act="nav-raw-cat" data-rawcat="' + esc(ds.categoryKey) + '" title="' + esc(ds.categoryName) + '（样本 ' + money(ds.storedCount) + ' / 远端 ' + money(ds.totalElements) + '）">' +
                          '<span class="ico">' + ico(ds.icon || 'fileText', 'sm') + '</span>' +
                          '<span class="adm-nav-lbl">' + esc(ds.shortName || ds.categoryName) + '</span>' +
                          (ds.storedCount ? '<span class="adm-nav-badge tnum">' + money(ds.storedCount) + '</span>' : '') +
                        '</button>';
                      }).join('') +
                    '</div>'
                  : '') +
              '</div>'
            : '<button class="adm-nav-item' + (isProducts ? ' on' : '') + '" data-act="nav-products" data-prodtab="' + esc(ST.prodTab || 'snail') + '" title="商品管理 (3)">' +
                '<span class="ico">' + ico('box') + '</span>' +
                '<span class="adm-nav-lbl">商品管理</span>' +
              '</button>') +
          (GGHT || PTEST || ADAUTO
            ? '<div class="adm-nav-group' + (snailProOpen ? ' is-open' : '') + '">' +
                '<button class="adm-nav-item' + ((isGghtReco || isProductTest || isAdAutomation) && !snailProOpen ? ' on' : '') + '" data-act="toggle-snailpro-menu" title="蜗牛pro (7)">' +
                  '<span class="ico">' + ico('zap') + (adAlertCnt > 0 ? '<i class="adm-ico-dot"></i>' : '') + '</span>' +
                  '<span class="adm-nav-lbl">蜗牛pro</span>' +
                  '<span class="adm-nav-caret">' + ico('chevronRight', 'sm') + '</span>' +
                '</button>' +
                (snailProOpen
                  ? '<div class="adm-nav-sub">' +
                      (GGHT
                        ? '<button class="adm-nav-sub-item' + (isGghtReco ? ' on' : '') + '" data-act="nav-gght-reco" title="海淘三档推荐 (7)">' +
                            '<span class="ico">' + ico('trendingUp', 'sm') + '</span>' +
                            '<span class="adm-nav-lbl">海淘三档推荐</span>' +
                            (GGHT.getOnSaleCount() ? '<span class="adm-nav-badge tnum">' + money(GGHT.getOnSaleCount()) + '</span>' : '') +
                          '</button>'
                        : '') +
                      (PTEST
                        ? '<button class="adm-nav-sub-item' + (isProductTest ? ' on' : '') + '" data-act="nav-product-test" title="商品测试">' +
                            '<span class="ico">' + ico('flask', 'sm') + '</span>' +
                            '<span class="adm-nav-lbl">商品测试</span>' +
                            (PTEST.getBadgeCount() ? '<span class="adm-nav-badge tnum">' + money(PTEST.getBadgeCount()) + '</span>' : '') +
                          '</button>'
                        : '') +
                      (ADAUTO
                        ? '<button class="adm-nav-sub-item' + (isAdAutomation ? ' on' : '') + '" data-act="nav-ad-automation" title="广告自动化流转（已确认素材整理 · 投放预设 · Bot 取用 · 按素材回传）">' +
                            '<span class="ico">' + ico('sparkles', 'sm') + (adAlertCnt > 0 ? '<i class="adm-ico-dot"></i>' : '') + '</span>' +
                            '<span class="adm-nav-lbl">广告自动化流转</span>' +
                            (adAlertCnt > 0
                              ? '<span class="adm-nav-badge is-warn tnum" style="background:#dc2626;color:#fff">' + adAlertCnt + '</span>'
                              : (ADAUTO.getBadgeCount() ? '<span class="adm-nav-badge tnum">' + money(ADAUTO.getBadgeCount()) + '</span>' : '')) +
                          '</button>'
                        : '') +
                    '</div>'
                  : '') +
              '</div>'
            : '') +
          (NB
            ? (function () {
                var nbBadge = NB.getSidebarBadge();
                return '<button class="adm-nav-item' + (isNanobot ? ' on' : '') + '" data-act="nav-nanobot" title="蜗牛bot · AI 工作台 (8)">' +
                  '<span class="ico">' + ico('sparkles') + '</span>' +
                  '<span class="adm-nav-lbl">蜗牛bot</span>' +
                  (nbBadge && nbBadge.text ? '<span class="adm-nav-badge' + (nbBadge.cls ? ' ' + nbBadge.cls : '') + '">' + esc(nbBadge.text) + '</span>' : '') +
                '</button>';
              })()
            : '') +
          '<div class="adm-nav-group' + (sysOpen ? ' is-open' : '') + '">' +
            '<button class="adm-nav-item' + (isSystem && !sysOpen ? ' on' : '') + '" data-act="toggle-sys-menu" title="系统管理 (9)">' +
              '<span class="ico">' + ico('settings') + '</span>' +
              '<span class="adm-nav-lbl">系统管理</span>' +
              '<span class="adm-nav-caret">' + ico('chevronRight', 'sm') + '</span>' +
            '</button>' +
            (sysOpen
              ? '<div class="adm-nav-sub">' +
                  '<button class="adm-nav-sub-item' + (isSystem && ST.sysTab !== 'api' ? ' on' : '') + '" data-act="nav-system" data-systab="users">' +
                    '<span class="ico">' + ico('userCheck', 'sm') + '</span>' +
                    '<span class="adm-nav-lbl">用户管理</span>' +
                    (adminUserCount ? '<span class="adm-nav-badge">' + adminUserCount + '</span>' : '') +
                  '</button>' +
                  '<button class="adm-nav-sub-item' + (isSystem && ST.sysTab === 'api' ? ' on' : '') + '" data-act="nav-system" data-systab="api">' +
                    '<span class="ico">' + ico('cpu', 'sm') + '</span>' +
                    '<span class="adm-nav-lbl">API 配置</span>' +
                    (anyApiLive
                      ? '<span class="adm-nav-badge is-ok">实时</span>'
                      : '<span class="adm-nav-badge">规则</span>') +
                  '</button>' +
                '</div>'
              : '') +
          '</div>' +
        '</nav>' +
      '</aside>' +

      '<main class="adm-main">' +
        '<header class="adm-top">' + topLeft + '<div class="adm-top-end">' + topRight + '<span class="adm-top-sep adm-top-util-sep"></span>' + topUtils + '</div></header>' +
        '<section class="adm-body">' + bodyHtml + '</section>' +
      '</main>' +
    '</div>';
  }

  var UNISEX_RE = /情侶|情侣|男女同款|男女通用|男女款|男女皆宜|男女适用|男女適用|中性款?|通用款|\bunisex\b/i;
  var STRIP_BOTH_GENDER_RE = /男女同款|男女通用|男女款|男女皆宜|男女適用|男女适用|男女/g;
  var FEMALE_CAT_RE = /女裝|女装|女鞋|女包|女襪|女袜|女士|女款|女童|女帽|女飾|女饰|女表|女錶|女內衣|女内衣|內衣女|内衣女|文胸|胸罩|絲襪|丝袜|打底褲|打底裤|洋裝|洋装|連衣裙|连衣裙|半身裙|短裙|長裙|长裙|高跟|淑女|\bwomen'?s?\b|\bladies\b|\bfemale\b/i;
  var MALE_CAT_RE = /男裝|男装|男鞋|男包|男襪|男袜|男士|男款|男童|男帽|男飾|男饰|男表|男錶|男內衣|男内衣|\bmen'?s?\b|\bmale\b/i;
  var FEMALE_TITLE_RE = /女士|女款|女裝|女装|女鞋|女包|女襪|女袜|襪子女|袜子女|短襪女|短袜女|中筒襪女|中筒袜女|長襪女|长袜女|船襪女|船袜女|絲襪|丝袜|褲襪|裤袜|打底褲|打底裤|女生|少女|淑女|女神|辣妹|御姐|名媛|媽媽|妈妈|孕婦|孕妇|洋裝|洋装|連衣裙|连衣裙|半身裙|百褶裙|A字裙|短裙|長裙|长裙|碎花裙|吊帶裙|吊带裙|高跟鞋|瑪麗珍|玛丽珍|芭蕾鞋|小香風|小香风|露臍|露脐|吊帶|吊带|文胸|胸罩|抹胸|雪紡|雪纺|蕾絲|蕾丝|花邊|花边|顯瘦|显瘦|高腰|打底衫|減齡|减龄|女(?!友|伴|神节|神節)|\bwomen'?s?\b|\bladies\b|\bfemale\b/i;
  var MALE_TITLE_RE = /男士|男款|男裝|男装|男鞋|男包|男襪|男袜|襪子男|袜子男|男生|紳士|绅士|型男|男(?!友|女)|\bmen'?s?\b|\bmale\b/i;

  function detectProductGender(pOrId) {
    var p = (pOrId && typeof pOrId === 'object') ? pOrId : PM[pOrId];
    if (!p) return 'unisex';
    var catPath = (Array.isArray(p.catPath) && p.catPath.length) ? p.catPath : catPathOf(p.id);
    var catText = (catPath || []).concat([p.organize || '', p.categoryName || '']).concat(Array.isArray(p.categoryNames) ? p.categoryNames : []).join(' ');
    if (catText && !UNISEX_RE.test(catText)) {
      var catF = FEMALE_CAT_RE.test(catText);
      var catM = MALE_CAT_RE.test(catText);
      if (catF && !catM) return 'female';
      if (catM && !catF) return 'male';
    }
    var primaryTitle = ((p.title || '') + ' ' + (p.originalTitle || '')).trim();
    var fullText = (primaryTitle + ' ' + (p.keywords || '')).trim();
    var cleanPrimary = primaryTitle.replace(STRIP_BOTH_GENDER_RE, ' ');
    var headTitle = cleanPrimary.slice(0, 12);
    var headF = FEMALE_TITLE_RE.test(headTitle);
    var headM = MALE_TITLE_RE.test(headTitle);
    if (headF && !headM) return 'female';
    if (headM && !headF) return 'male';
    if (UNISEX_RE.test(primaryTitle)) return 'unisex';
    var cleanFull = fullText.replace(STRIP_BOTH_GENDER_RE, ' ');
    var titleF = FEMALE_TITLE_RE.test(cleanFull);
    var titleM = MALE_TITLE_RE.test(cleanFull);
    if (titleF && !titleM) return 'female';
    if (titleM && !titleF) return 'male';
    if (titleF && titleM) {
      var idxF = cleanFull.search(FEMALE_TITLE_RE);
      var idxM = cleanFull.search(MALE_TITLE_RE);
      if (idxF >= 0 && (idxM < 0 || idxF < idxM)) return 'female';
      if (idxM >= 0 && (idxF < 0 || idxM < idxF)) return 'male';
    }
    if (p.gender === 2 || p.gender === '2' || p.gender === '女' || p.gender === 'female') return 'female';
    if (p.gender === 1 || p.gender === '1' || p.gender === '男' || p.gender === 'male') return 'male';
    return 'unisex';
  }
  function hasEnabledMaleModel() {
    return (ST.models || []).some(function (m) { return m && m.enabled && m.gender === '男'; });
  }
  function isGenderCompatible(g1, g2) {
    if (!hasEnabledMaleModel() && g1 !== 'male' && g2 === 'male') return false;
    if (!g1 || !g2 || g1 === 'unisex' || g2 === 'unisex') return true;
    return g1 === g2;
  }
  function isOutfitGenderConsistent(pids) {
    var seen = null;
    for (var i = 0; i < (pids || []).length; i++) {
      var g = detectProductGender(pids[i]);
      if (g === 'unisex') continue;
      if (seen && seen !== g) return false;
      seen = g;
    }
    return true;
  }
  function resolveOutfitGender(mainPid, matchPids) {
    var maleCnt = 0, femaleCnt = 0;
    var mainG = detectProductGender(mainPid);
    if (mainG === 'male') maleCnt++;
    else if (mainG === 'female') femaleCnt++;
    (matchPids || []).forEach(function (id) {
      var g = detectProductGender(id);
      if (g === 'male') maleCnt++;
      else if (g === 'female') femaleCnt++;
    });
    if (femaleCnt > 0 && maleCnt === 0) return 'female';
    if (maleCnt > 0 && femaleCnt === 0) return 'male';
    if (femaleCnt > 0 && maleCnt > 0) {
      if (mainG === 'female' || mainG === 'male') return mainG;
      return femaleCnt >= maleCnt ? 'female' : 'male';
    }
    return 'unisex';
  }
  function outfitGenderLabelZh(g) {
    if (g === 'female') return '女装搭配';
    if (g === 'male') return '男装搭配';
    return '中性百搭';
  }
  function outfitGenderTagHtml(mainPid, matchPids) {
    var g = resolveOutfitGender(mainPid, matchPids);
    if (g === 'female') return '<span class="tag tag-pink">女装</span>';
    if (g === 'male') return '<span class="tag tag-blue">男装</span>';
    return '<span class="tag tag-gray">中性</span>';
  }

  function pickModelForProduct(mainPid, matchPids) {
    var allModels = ST.models || [];
    var active = allModels.filter(function (m) { return m && m.enabled; });
    var outfitG = resolveOutfitGender(mainPid, matchPids);
    if (outfitG === 'female') {
      var fHit = active.filter(function (m) { return m.gender === '女'; })[0] || allModels.filter(function (m) { return m && m.gender === '女'; })[0];
      if (fHit) return fHit;
      var fn = active.filter(function (m) { return m.gender === '中性'; })[0];
      if (fn) return Object.assign({}, fn, { gender: '女' });
      return { code: '', name: '女装默认模特', region: '台湾', gender: '女', ageGroup: '25-34岁', photo: '' };
    }
    if (outfitG === 'male') {
      var mHit = active.filter(function (m) { return m.gender === '男'; })[0];
      if (mHit) return mHit;
      var fFallback = active.filter(function (m) { return m.gender === '女'; })[0] || allModels.filter(function (m) { return m && m.gender === '女'; })[0];
      if (fFallback) return fFallback;
      var mn = active.filter(function (m) { return m.gender === '中性'; })[0];
      if (mn) return Object.assign({}, mn, { gender: '女' });
      return { code: '', name: '女装默认模特', region: '台湾', gender: '女', ageGroup: '25-34岁', photo: '' };
    }
    var fUnisex = active.filter(function (m) { return m.gender === '女'; })[0] || allModels.filter(function (m) { return m && m.gender === '女'; })[0];
    if (fUnisex) return fUnisex;
    var nHit = active.filter(function (m) { return m.gender === '中性'; })[0];
    return nHit ? Object.assign({}, nHit, { gender: '女' }) : { code: '', name: '女装默认模特', region: '台湾', gender: '女', ageGroup: '25-34岁', photo: '' };
  }

  function buildAiPairForProduct(mainPid, scope, listPids, imageMode, variantOpts) {
    var mp = PM[mainPid];
    if (!mp) return null;
    var cat = catOf(mainPid);
    var mainG = detectProductGender(mainPid);
    var opts = variantOpts || {};
    var vIdx = Number(opts.variantIdx) || 0;
    var totalCount = Math.max(1, Number(opts.totalCount) || 1);
    var usedKeys = opts.usedComboKeys || {};
    var pool = [];
    if (scope === 'list') {
      pool = (listPids || []).filter(function (id) { return id !== mainPid && PM[id]; });
    } else {
      pool = D.products.map(function (p) { return p.id; }).filter(function (id) { return id !== mainPid && PM[id]; });
    }
    pool = pool.filter(function (id) { return isGenderCompatible(mainG, detectProductGender(id)); });
    if (!pool.length) return null;
    var diffCat = pool.filter(function (id) { return catOf(id) !== cat; });
    var sameCat = pool.filter(function (id) { return catOf(id) === cat; });
    var ordered = diffCat.concat(sameCat);
    var combos = [];
    var seenCombo = {};
    function pushCombo(arr) {
      if (!arr.length) return;
      if (!isOutfitGenderConsistent([mainPid].concat(arr))) return;
      var k = arr.slice().sort(function (a, b) { return a - b; }).join('_');
      if (seenCombo[k]) return;
      seenCombo[k] = true;
      combos.push(arr);
    }
    if (ordered.length === 1) {
      pushCombo([ordered[0]]);
    } else {
      for (var i = 0; i < diffCat.length && combos.length < 40; i++) {
        var ci = catOf(diffCat[i]);
        for (var j = i + 1; j < diffCat.length && combos.length < 40; j++) {
          if (catOf(diffCat[j]) !== ci) pushCombo([diffCat[i], diffCat[j]]);
        }
      }
      for (var i2 = 0; i2 < diffCat.length && combos.length < 40; i2++) {
        for (var j2 = 0; j2 < ordered.length && combos.length < 40; j2++) {
          if (diffCat[i2] !== ordered[j2]) pushCombo([diffCat[i2], ordered[j2]]);
        }
      }
      for (var i3 = 0; i3 < sameCat.length && combos.length < 40; i3++) {
        for (var j3 = i3 + 1; j3 < sameCat.length && combos.length < 40; j3++) {
          pushCombo([sameCat[i3], sameCat[j3]]);
        }
      }
      if (!combos.length) {
        for (var i4 = 0; i4 < ordered.length && combos.length < 40; i4++) pushCombo([ordered[i4]]);
      }
    }
    if (!combos.length) return null;
    var mainColors = colorOptionsOf(mp);
    var mainColorPool = mainColors.length ? mainColors : [null];
    var mainColor = mainColorPool[vIdx % mainColorPool.length];
    var matchPids = null;
    for (var ci0 = 0; ci0 < combos.length; ci0++) {
      var comboOnlyKey = 'pids:' + combos[ci0].slice().sort(function (a, b) { return a - b; }).join('_');
      if (!usedKeys[comboOnlyKey]) {
        matchPids = combos[ci0];
        usedKeys[comboOnlyKey] = true;
        var mcK0 = mainColor ? (mainColor.id || mainColor.name || '') : '';
        usedKeys[mcK0 + '|' + combos[ci0].slice().sort(function (a, b) { return a - b; }).join('_')] = true;
        break;
      }
    }
    for (var cs = 0; cs < mainColorPool.length && !matchPids; cs++) {
      var candMc = mainColorPool[(vIdx + cs) % mainColorPool.length];
      var mcKey = candMc ? (candMc.id || candMc.name || '') : '';
      for (var ci2 = 0; ci2 < combos.length; ci2++) {
        var ck = mcKey + '|' + combos[ci2].slice().sort(function (a, b) { return a - b; }).join('_');
        if (!usedKeys[ck]) {
          mainColor = candMc;
          matchPids = combos[ci2];
          usedKeys[ck] = true;
          break;
        }
      }
    }
    if (!matchPids) return null;
    var mode = imageMode || ST.todoAiImageMode || 'both';
    var genImages = mode === 'both' ? ['flatlay', 'model'] : (mode === 'flatlay' ? ['flatlay'] : ['model']);
    var pids = [mainPid].concat(matchPids);
    var look = resolveOutfitLook(pids);
    var outfitG = resolveOutfitGender(mainPid, matchPids);
    var mod = pickModelForProduct(mainPid, matchPids);
    var matchColors = {};
    matchPids.forEach(function (mpid) {
      matchColors[mpid] = pickHarmoniousColor(mpid, mainColor && mainColor.name) || defaultColorOf(mpid);
    });
    var colorLabel = (mainColor ? mainColor.name : '') + (matchPids.length ? ' × ' + matchPids.map(function (id) { return matchColors[id] ? matchColors[id].name : ''; }).filter(Boolean).join('/') : '');
    return {
      id: 'ps_' + mainPid + '_' + (mainColor ? mainColor.id + '_' : '') + matchPids.join('_') + '_' + Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 5),
      code: nextPairCode(),
      auditStatus: 'pending',
      mainPid: mainPid,
      mainColor: mainColor,
      matchPids: matchPids,
      matchColors: matchColors,
      name: mp.title.slice(0, 8) + (mainColor ? '·' + mainColor.name : '') + ' AI搭配' + (totalCount > 1 ? ' 方案' + (vIdx + 1) : ''),
      tplName: ST.bundle.name,
      rate: ST.bundle.rate,
      source: 'ai',
      genImages: genImages,
      flatlayUrl: (mainColor && mainColor.image) || prodImg(mp),
      modelLookUrl: look.url || '',
      matchedModel: mod ? { code: mod.code || '', name: mod.name, region: mod.region || '台湾', gender: mod.gender, ageGroup: mod.ageGroup } : null,
      styleLabel: outfitGenderLabelZh(outfitG) + ' · ' + (scope === 'list' ? '当前列表 · ' : '全库商品 · ') + (colorLabel || 'SKU配色'),
      enabled: true,
      isLive: false,
      isMock: true,
      updatedAt: nowTimeLabel()
    };
  }

  function buildBestAiPairsOffline(targets, scope, listPids, imageMode, totalCount, setSize) {
    var mode = imageMode || ST.todoAiImageMode || 'both';
    var pieceCount = Math.max(2, Math.min(5, Math.floor(Number(setSize || ST.todoAiSetSize) || 3)));
    var matchCount = pieceCount - 1;
    var genImages = mode === 'both' ? ['flatlay', 'model'] : (mode === 'flatlay' ? ['flatlay'] : ['model']);
    var hasApparel = targets.some(function (p) { return /服裝|服装|衣/.test(catOf(p.id)); });
    function stockOf(pid) {
      var p = PM[pid];
      if (!p || !Array.isArray(p.productSkus)) return 0;
      return p.productSkus.reduce(function (s, k) { return s + (Number(k.inventory) || 0); }, 0);
    }
    function priceOf(pid) {
      var p = PM[pid];
      return p ? (Number(p.minPrice) || Number(p.originalPrice) || 0) : 0;
    }
    function setKeyOf(mpid, arr) {
      return [Number(mpid)].concat(arr.map(Number)).sort(function (a, b) { return a - b; }).join('_');
    }
    function fullKeyOf(mpid, mc, arr, mcs) {
      var parts = [{ pid: Number(mpid), c: mc ? (mc.id || mc.name || '') : '' }];
      arr.forEach(function (id) {
        var c = mcs && mcs[id];
        parts.push({ pid: Number(id), c: c ? (c.id || c.name || '') : '' });
      });
      return parts.sort(function (a, b) { return a.pid - b.pid; }).map(function (x) { return x.pid + ':' + x.c; }).join(',');
    }
    function scoreCand(mpid, mc, arr, mcs) {
      if (!isOutfitGenderConsistent([mpid].concat(arr))) return -999;
      var cats = {};
      cats[catOf(mpid)] = 1;
      arr.forEach(function (id) { cats[catOf(id)] = 1; });
      var catCnt = Object.keys(cats).length;
      var sc = catCnt >= 4 ? 72 : (catCnt === 3 ? 60 : (catCnt === 2 ? 32 : 0));
      var mG = detectProductGender(mpid);
      if (mG !== 'unisex') {
        arr.forEach(function (id) { if (detectProductGender(id) === mG) sc += 6; });
      }
      var mCat = catOf(mpid);
      if (/服裝|服装|衣/.test(mCat)) sc += 12;
      else if (hasApparel && /包|袋/.test(mCat)) sc -= 4;
      var allIn = stockOf(mpid) > 0;
      var stSum = stockOf(mpid);
      var prSum = priceOf(mpid);
      arr.forEach(function (id) {
        var st = stockOf(id);
        if (st <= 0) allIn = false;
        stSum += st;
        prSum += priceOf(id);
        if (mc && mcs[id]) sc += 8;
      });
      sc += allIn ? 15 : -30;
      sc += Math.min(10, Math.floor(Math.log(Math.max(10, stSum)) / Math.LN10 * 3));
      if (prSum >= 800) sc += 6;
      if (arr.length >= 2) sc += 8;
      return sc;
    }

    var base = [];
    var alt = [];
    targets.forEach(function (mp) {
      var mpid = mp.id;
      var mCat = catOf(mpid);
      var mGender = detectProductGender(mpid);
      var pool = scope === 'list'
        ? (listPids || []).filter(function (id) { return id !== mpid && PM[id]; })
        : D.products.map(function (p) { return p.id; }).filter(function (id) { return id !== mpid && PM[id]; });
      pool = pool.filter(function (id) { return isGenderCompatible(mGender, detectProductGender(id)); });
      if (pool.length < matchCount) return;

      var byCat = {};
      pool.forEach(function (id) {
        var c = catOf(id) || '其他';
        if (!byCat[c]) byCat[c] = [];
        byCat[c].push(id);
      });
      Object.keys(byCat).forEach(function (c) {
        byCat[c].sort(function (a, b) { return stockOf(b) - stockOf(a); });
      });
      var diffCats = Object.keys(byCat).filter(function (c) { return c !== mCat; });
      var diffCat = [];
      var round = 0;
      var added = true;
      while (added) {
        added = false;
        diffCats.forEach(function (c) {
          if (round < byCat[c].length) {
            diffCat.push(byCat[c][round]);
            added = true;
          }
        });
        round++;
      }
      var sameCat = byCat[mCat] || [];
      var ordered = diffCat.concat(sameCat).slice(0, 24);
      var combos = [];
      var seen = {};
      function pushC(arr) {
        if (arr.length !== matchCount || combos.length >= 24) return;
        if (!isOutfitGenderConsistent([mpid].concat(arr))) return;
        var k = arr.slice().sort(function (a, b) { return a - b; }).join('_');
        if (seen[k]) return;
        seen[k] = true;
        combos.push(arr.slice());
      }
      function genC(srcPool, startIdx, chosen, distinctCats, needDiff) {
        if (combos.length >= 24) return;
        if (chosen.length === matchCount) {
          if (needDiff && !chosen.some(function (id) { return catOf(id) !== mCat; })) return;
          pushC(chosen);
          return;
        }
        var need = matchCount - chosen.length;
        for (var i = startIdx; i <= srcPool.length - need && combos.length < 24; i++) {
          var cid = srcPool[i];
          if (distinctCats) {
            var cc = catOf(cid);
            if (chosen.some(function (x) { return catOf(x) === cc; })) continue;
          }
          chosen.push(cid);
          genC(srcPool, i + 1, chosen, distinctCats, needDiff);
          chosen.pop();
        }
      }
      if (diffCat.length >= matchCount) genC(diffCat.slice(0, 20), 0, [], true, true);
      if (combos.length < 24) genC(ordered, 0, [], true, true);
      if (combos.length < 24 && diffCat.length > 0) genC(ordered, 0, [], false, true);
      if (combos.length < 24) genC(ordered, 0, [], false, false);

      var mColors = colorOptionsOf(mp);
      var primaryMc = mColors[0] || null;
      combos.forEach(function (combo) {
        var mcs = {};
        combo.forEach(function (id) { mcs[id] = pickHarmoniousColor(id, primaryMc && primaryMc.name) || defaultColorOf(id); });
        base.push({ mp: mp, mainPid: mpid, mainColor: primaryMc, matchPids: combo, matchColors: mcs, baseScore: scoreCand(mpid, primaryMc, combo, mcs), setKey: setKeyOf(mpid, combo), fullKey: fullKeyOf(mpid, primaryMc, combo, mcs) });
        for (var ci = 1; ci < Math.min(4, mColors.length); ci++) {
          var amc = mColors[ci];
          var amcs = {};
          combo.forEach(function (id, k) {
            var opts = colorOptionsOf(PM[id]);
            amcs[id] = opts.length ? opts[(ci + k) % opts.length] : null;
          });
          alt.push({ mp: mp, mainPid: mpid, mainColor: amc, matchPids: combo, matchColors: amcs, baseScore: scoreCand(mpid, amc, combo, amcs) - 2, setKey: setKeyOf(mpid, combo), fullKey: fullKeyOf(mpid, amc, combo, amcs) });
        }
      });
    });

    var usedSet = {};
    var usedFull = {};
    var mainUsed = {};
    var itemUsed = {};
    var picked = [];
    function runPass(pool, uniqueSet) {
      while (picked.length < totalCount) {
        var best = null;
        var bestSc = -Infinity;
        for (var i = 0; i < pool.length; i++) {
          var c = pool[i];
          if (usedFull[c.fullKey]) continue;
          if (uniqueSet && usedSet[c.setKey]) continue;
          var mPen = (mainUsed[c.mainPid] || 0) * 26;
          var iPen = c.matchPids.reduce(function (s, id) { return s + (itemUsed[id] || 0) * 9; }, 0);
          var eff = c.baseScore - mPen - iPen;
          if (eff > bestSc) { bestSc = eff; best = c; }
        }
        if (!best) break;
        picked.push(best);
        usedSet[best.setKey] = true;
        usedFull[best.fullKey] = true;
        mainUsed[best.mainPid] = (mainUsed[best.mainPid] || 0) + 1;
        best.matchPids.forEach(function (id) { itemUsed[id] = (itemUsed[id] || 0) + 1; });
      }
    }
    runPass(base, true);
    if (picked.length < totalCount) runPass(alt, false);
    if (picked.length < totalCount) runPass(base, false);

    var baseCodeNum = parseInt(String(nextPairCode()).replace(/\D+/g, ''), 10) || 1001;
    var finalTplName = formatTplNameForSetSize(ST.bundle.name, pieceCount);
    return picked.map(function (c, idx) {
      var pids = [c.mainPid].concat(c.matchPids);
      var look = resolveOutfitLook(pids);
      var outfitG = resolveOutfitGender(c.mainPid, c.matchPids);
      var mod = pickModelForProduct(c.mainPid, c.matchPids);
      var colorLabel = (c.mainColor ? c.mainColor.name : '') + (c.matchPids.length ? ' × ' + c.matchPids.map(function (id) { return c.matchColors[id] ? c.matchColors[id].name : ''; }).filter(Boolean).join('/') : '');
      return {
        id: 'ps_' + c.mainPid + '_' + (c.mainColor ? c.mainColor.id + '_' : '') + c.matchPids.join('_') + '_' + Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 5),
        code: 'DP-' + (baseCodeNum + idx),
        auditStatus: 'pending',
        mainPid: c.mainPid,
        mainColor: c.mainColor,
        matchPids: c.matchPids,
        matchColors: c.matchColors,
        name: c.mp.title.slice(0, 8) + (c.mainColor ? '·' + c.mainColor.name : '') + ' ' + pieceCount + '件套',
        tplName: finalTplName,
        rate: ST.bundle.rate,
        source: 'ai',
        genImages: genImages,
        flatlayUrl: (c.mainColor && c.mainColor.image) || prodImg(c.mp),
        modelLookUrl: look.url || '',
        matchedModel: mod ? { code: mod.code || '', name: mod.name, region: mod.region || '台湾', gender: mod.gender, ageGroup: mod.ageGroup } : null,
        styleLabel: outfitGenderLabelZh(outfitG) + ' · ' + pieceCount + '件套 · ' + (scope === 'list' ? '当前列表 · ' : '全库商品 · ') + (colorLabel || 'SKU配色'),
        enabled: true,
        isLive: false,
        isMock: true,
        updatedAt: nowTimeLabel()
      };
    });
  }

  /* ---------- 弹窗、右侧抽屉、命令面板 & Toast ---------- */
  var pendingConfirmFn = null;
  var previewDetailReqSeq = 0;
  var previewCurrentPid = null;
  function openModal(html, opts) {
    closeCommandPalette();
    closeModal();
    var m = document.createElement('div');
    m.id = 'adm-modal';
    var extraCls = (opts && opts.cls ? ' ' + opts.cls : '') + (opts && opts.wide ? ' modal-wide' : '');
    m.innerHTML = '<div class="modal-mask" data-act="close-modal"><div class="modal' + extraCls + '">' + html + '</div></div>';
    document.body.appendChild(m);
  }
  function openDrawer(html, opts) {
    closeCommandPalette();
    closeModal();
    var m = document.createElement('div');
    m.id = 'adm-modal';
    var sizeCls = opts && opts.studio ? ' is-studio' : (opts && opts.wide ? ' is-wide' : (opts && opts.narrow ? ' is-narrow' : ''));
    m.innerHTML = '<div class="drawer-mask" data-act="close-modal"><div class="adm-drawer' + sizeCls + '">' + html + '</div></div>';
    document.body.appendChild(m);
  }
  function openPreviewDrawer(html, opts) {
    closeCommandPalette();
    var existing = document.getElementById('adm-preview-modal');
    if (existing) existing.remove();
    var m = document.createElement('div');
    m.id = 'adm-preview-modal';
    var sizeCls = opts && opts.wide ? ' is-wide' : (opts && opts.narrow ? ' is-narrow' : '');
    m.innerHTML = '<div class="drawer-mask is-preview-layer" data-act="close-preview-modal"><div class="adm-drawer' + sizeCls + '">' + html + '</div></div>';
    document.body.appendChild(m);
  }
  function closePreviewModal() {
    previewDetailReqSeq++;
    previewCurrentPid = null;
    var m = document.getElementById('adm-preview-modal');
    if (m) m.remove();
  }
  function openTopModal(html, opts) {
    closeCommandPalette();
    var existing = document.getElementById('adm-top-modal');
    if (existing) existing.remove();
    var m = document.createElement('div');
    m.id = 'adm-top-modal';
    var cls = opts && opts.cls ? (' ' + opts.cls) : (opts && opts.wide ? ' modal-wide' : '');
    m.innerHTML = '<div class="modal-mask is-top-layer" data-act="close-top-modal"><div class="modal' + cls + '">' + html + '</div></div>';
    document.body.appendChild(m);
  }
  function closeTopModal() {
    var m = document.getElementById('adm-top-modal');
    if (m) m.remove();
  }
  function openLightboxModal(html, opts) {
    closeCommandPalette();
    var existing = document.getElementById('adm-lightbox-modal');
    if (existing) existing.remove();
    var m = document.createElement('div');
    m.id = 'adm-lightbox-modal';
    var wideCls = opts && opts.wide ? ' modal-wide' : '';
    m.innerHTML = '<div class="modal-mask is-lightbox-layer" data-act="close-lightbox-modal"><div class="modal' + wideCls + '">' + html + '</div></div>';
    document.body.appendChild(m);
  }
  function closeLightboxModal() {
    var m = document.getElementById('adm-lightbox-modal');
    if (m) m.remove();
  }
  function closeModal() {
    closeLightboxModal();
    closeTopModal();
    closePreviewModal();
    pendingConfirmFn = null;
    ST.reviewQueue = null;
    ST.quickEditId = null;
    ST.discountModal = null;
    if (searchDebounceTimer) { clearTimeout(searchDebounceTimer); searchDebounceTimer = null; }
    var m = document.getElementById('adm-modal');
    if (m) m.remove();
  }
  function openConfirmModal(opts) {
    var o = opts || {};
    var danger = o.danger !== false;
    openModal(
      '<div class="modal-hd"><h3>' + esc(o.title || '确认操作') + '</h3><button class="modal-close" data-act="close-modal">×</button></div>' +
      '<div class="modal-bd">' +
        '<div class="confirm-msg">' + esc(o.message || '确定要执行此操作吗？') + '</div>' +
        (o.detail ? '<div class="confirm-sub' + (danger ? ' is-danger' : '') + '">' + esc(o.detail) + '</div>' : '') +
      '</div>' +
      '<div class="modal-ft">' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="close-modal">' + esc(o.cancelText || '取消') + '</button>' +
        '<button type="button" class="btn ' + (danger ? 'btn-danger' : 'btn-primary') + ' btn-sm" data-act="confirm-modal-ok">' + esc(o.confirmText || '确认') + '</button>' +
      '</div>'
    );
    pendingConfirmFn = typeof o.onConfirm === 'function' ? o.onConfirm : null;
  }

  /* ---------- 全局快捷命令面板 (⌘K / Ctrl+K) ---------- */
  function buildCommandItems(rawQuery) {
    var q = String(rawQuery || '').trim().toLowerCase();
    var pendingCnt = ST.pairedSets.filter(function (r) { return r.auditStatus === 'pending' && PM[r.mainPid]; }).length;
    var items = [];
    function push(group, title, sub, iconName, img, run, kbd) {
      var hay = (title + ' ' + (sub || '') + ' ' + group).toLowerCase();
      if (q && hay.indexOf(q) < 0) return;
      items.push({ group: group, title: title, sub: sub || '', ico: iconName || '', img: img || '', run: run, kbd: kbd || '' });
    }

    push('快捷操作', '新建套装搭配', '选择主商品开始 AI / 手工搭配', 'plus', '', function () {
      ST.nav = 'bundles'; ST.view = 'pick-main'; ST.libFilter = { kw: '', cat: 'all' }; ST.editingId = null; render();
    }, 'N');
    push('快捷操作', '批量设置搭配折扣', '按已勾选 / 当前筛选 / 已审核 / 待审核 / 全部统一调整折扣', 'percent', '', function () {
      ST.nav = 'bundles'; ST.view = 'list'; render(); openDiscountModal({ mode: 'bulk' });
    });
    if (pendingCnt > 0) {
      push('快捷操作', '极速审核待审搭配（' + pendingCnt + ' 套）', '键盘 A 通过 / D 删除 / 方向键切换', 'zap', '', function () {
        ST.nav = 'bundles'; ST.auditTab = 'pending'; ST.view = 'list'; render(); openFastReviewModal(null);
      }, 'R');
    }
    push('快捷操作', '切换卡片 / 列表视图', '当前：' + (ST.listViewMode === 'table' ? '列表视图' : '卡片视图'), ST.listViewMode === 'table' ? 'grid' : 'list', '', function () {
      ST.nav = 'bundles'; ST.view = 'list'; ST.listViewMode = ST.listViewMode === 'table' ? 'grid' : 'table'; render();
    }, 'V');
    push('快捷操作', ST.sidebarCollapsed ? '展开左侧导航栏' : '折叠左侧导航栏', '为表格腾出更大空间', 'sidebar', '', function () {
      ST.sidebarCollapsed = !ST.sidebarCollapsed; ST.sidebarManual = true;
      try { localStorage.setItem('gg_admin_side_collapsed', ST.sidebarCollapsed ? '1' : '0'); } catch (e) {}
      render();
    }, '[');
    push('快捷操作', '查看全部快捷键', '键盘速查指南', 'keyboard', '', function () { openShortcutsModal(); }, '?');
    push('快捷操作', '打开前台商城', '新标签页查看 shop/index.html', 'external', '', function () { window.open('../shop/index.html', '_blank'); });

    push('页面导航', '套装搭配 · 已审核', '管理与发布已审核搭配方案', 'layers', '', function () {
      ST.nav = 'bundles'; ST.auditTab = 'approved'; ST.view = 'list'; render();
    }, '1');
    push('页面导航', '套装搭配 · 待审核（' + pendingCnt + '）', '审核 AI 或手工生成的搭配方案', 'layers', '', function () {
      ST.nav = 'bundles'; ST.auditTab = 'pending'; ST.view = 'list'; render();
    });
    push('页面导航', '待搭配商品', '单品搭配与全库 AI 批量优选生成', 'puzzle', '', function () {
      ST.nav = 'todo'; ST.todoTab = 'main'; render();
      if (HAS_API) fetchTodoProductsPage(!ST.todoProdPage.loaded, false);
    }, '2');
    push('页面导航', '原始数据 · 商品管理（蜗牛购拉取）', '从蜗牛购接口拉取商品入库', 'box', '', function () {
      ST.nav = 'products'; ST.prodTab = 'snail'; ST.rawMenuOpen = true; render(); if (HAS_API) refreshWoniugouCatalog(true);
    }, '3');
    push('页面导航', '原始数据 · 商品管理（已导入商品）', '管理已通过 API 导入的商品', 'box', '', function () {
      ST.nav = 'products'; ST.prodTab = 'local'; ST.rawMenuOpen = true; render();
      if (HAS_API) fetchLocalProductsPage(!ST.localProdPage.loaded, false);
    });
    push('页面导航', '模特档案', '管理受众画像与试穿模特', 'users', '', function () {
      ST.nav = 'models'; render();
    }, '4');
    push('页面导航', '订单与转化', '查看实时订单与转化漏斗', 'receipt', '', function () {
      ST.nav = 'orders'; render(); fetchOrdersAndAnalytics(false);
    }, '5');
    if (RAW) {
      RAW.getDatasets().forEach(function (ds, idx) {
        if (ds.categoryKey === 'products') return;
        push('页面导航', '原始数据 · ' + ds.categoryName, ds.description || ('查看原始数据分类（' + ds.storedCount + ' 条）'), ds.icon || 'database', '', function () {
          ST.nav = 'raw'; ST.rawMenuOpen = true; RAW.selectCategory(ds.categoryKey, false);
        }, idx === 0 ? '6' : '');
      });
    }
    if (GGHT) {
      push('页面导航', '蜗牛pro · 海淘三档推荐', '管理 1档搭配 / 2档相似 / 3档首页推荐、订单导入与模板导出', 'trendingUp', '', function () {
        ST.nav = 'gght-reco'; ST.snailProMenuOpen = true; render(); GGHT.fetchList({ silentRender: false });
      }, '7');
      push('快捷操作', '蜗牛pro · 导入订单数据', '上传 .xlsx / .csv / .json 订单表或同步原始订单重算三档推荐', 'upload', '', function () {
        ST.nav = 'gght-reco'; ST.snailProMenuOpen = true; render(); GGHT.handleClick('gght-open-import');
      });
      push('快捷操作', '蜗牛pro · 导出 3 档 Excel', '按后台导出模板.xlsx 导出双工作表 3 档推荐结果', 'download', '', function () {
        GGHT.handleClick('gght-export-all');
      });
      push('快捷操作', '打开海淘移动端推荐原型', '新标签页查看 gght-reco/index.html（实时联动最新结果）', 'external', '', function () {
        window.open('../gght-reco/index.html', '_blank');
      });
    }
    if (NB) {
      push('页面导航', '蜗牛bot · AI 工作台', '打开官方 HKUDS/nanobot 多会话工作台、查数分析与智能运营', 'sparkles', '', function () {
        ST.nav = 'nanobot'; render(); NB.fetchStatus({ silentRender: false });
      }, '8');
      push('快捷操作', '蜗牛bot · 同步 AI 与 MCP 技能', '将当前 AI 中转站配置与 12 项业务 MCP 工具同步到 Nanobot', 'sliders', '', function () {
        ST.nav = 'nanobot'; render(); NB.handleClick('nb-sync');
      });
    }
    if (PTEST) {
      push('页面导航', '蜗牛pro · 商品测试', 'AI 或手动选品建测试集、选原图逐条生成候选素材并确认可用', 'flask', '', function () {
        ST.nav = 'product-test'; ST.snailProMenuOpen = true; render(); PTEST.fetchSets({ silentRender: false });
      });
      push('快捷操作', '商品测试 · AI 智能选品建测试集', '由 AI 从商品库筛选待测商品并加入测试集（默认 Facebook 渠道）', 'sparkles', '', function () {
        ST.nav = 'product-test'; ST.snailProMenuOpen = true; render(); PTEST.openAiCreateModal('new', '');
      });
      push('快捷操作', '商品测试 · 手动选品建测试集', '从商品库手动挑选商品加入测试集，随后选原图制作候选素材', 'plus', '', function () {
        ST.nav = 'product-test'; ST.snailProMenuOpen = true; render(); PTEST.openManualPickerModal('new', '');
      });
    }
    if (ADAUTO) {
      push('页面导航', '蜗牛pro · 广告自动化流转', '接收商品测试已确认素材，微调与配置预算周期预设，供 Bot 取用并按素材回传数据', 'sparkles', '', function () {
        ST.nav = 'ad-automation'; ST.snailProMenuOpen = true; render(); ADAUTO.fetchBootstrap({ silentRender: false });
      });
    }
    push('页面导航', '系统管理 · 用户管理', '管理后台登录账号、角色权限与密码', 'userCheck', '', function () {
      ST.nav = 'system'; ST.sysTab = 'users'; ST.sysMenuOpen = true; render(); fetchAdminUsers(false);
    }, '9');
    push('页面导航', '系统管理 · API 配置（AI 中转站）', '管理中转站地址、模型目录与分场景路由', 'cpu', '', function () {
      ST.nav = 'system'; ST.sysTab = 'api'; ST.sysApiSub = 'ai'; ST.sysMenuOpen = true; render();
    });
    push('页面导航', '系统管理 · API 配置（蜗牛购接口）', '配置蜗牛购 HMAC-SHA256 签名地址与密钥', 'plug', '', function () {
      ST.nav = 'system'; ST.sysTab = 'api'; ST.sysApiSub = 'woniugou'; ST.sysMenuOpen = true; render();
    });
    push('页面导航', '系统管理 · API 配置（对外开放套装接口）', '管理供蜗牛购拉取搭配套装的 HMAC 密钥、试调与对接文档', 'send', '', function () {
      ST.nav = 'system'; ST.sysTab = 'api'; ST.sysApiSub = 'open_api'; ST.sysMenuOpen = true; render(); fetchOpenApiConfig(true);
    });
    push('快捷操作', '修改当前账号密码', '更新登录密码并清理其他设备会话', 'key', '', function () {
      openUserPasswordModal(ST.currentUser && ST.currentUser.id);
    });

    var maxEnt = q ? 8 : 4;
    var bCnt = 0;
    ST.pairedSets.forEach(function (r) {
      if (bCnt >= maxEnt || !PM[r.mainPid]) return;
      var hay = (String(r.code || '') + ' ' + r.name + ' ' + r.mainPid + ' ' + PM[r.mainPid].title).toLowerCase();
      if (q && hay.indexOf(q) < 0) return;
      bCnt++;
      var look = resolveOutfitLook([r.mainPid].concat(r.matchPids || []));
      var cmdMc = pairMainColorOf(r);
      var cmdImg = sanitizeLookUrl(r.modelLookUrl || look.url) || ((cmdMc && cmdMc.image) || prodImg(PM[r.mainPid]));
      items.push({
        group: '搭配方案',
        title: (r.code || '') + ' · ' + r.name,
        sub: (r.auditStatus === 'pending' ? '待审核' : (r.isLive ? '前台生效' : '已审核')) + ' · NT$' + money(pairBundlePrice(r)) + ' · 快捷改价/编辑',
        img: cmdImg,
        run: function () {
          ST.nav = 'bundles';
          ST.auditTab = r.auditStatus === 'pending' ? 'pending' : 'approved';
          ST.view = 'list';
          render();
          openBundleQuickEditDrawer(r.id);
        }
      });
    });

    var pCnt = 0;
    D.products.forEach(function (p) {
      if (pCnt >= maxEnt) return;
      var hay = (String(p.id) + ' ' + p.title + ' ' + (p.barcode || '') + ' ' + catOf(p.id)).toLowerCase();
      if (q && hay.indexOf(q) < 0) return;
      pCnt++;
      items.push({
        group: '商品库',
        title: p.title,
        sub: '#' + p.id + ' · ' + catOf(p.id) + ' · NT$' + money(p.minPrice || listPrice(p)),
        img: prodImg(p),
        run: function () { openProductPreviewModal(p.id); }
      });
    });

    if (q) {
      ST.models.forEach(function (m) {
        var hay = (m.code + ' ' + m.name + ' ' + (m.region || '') + ' ' + (m.occupation || '')).toLowerCase();
        if (hay.indexOf(q) < 0) return;
        items.push({
          group: '模特档案',
          title: m.code + ' · ' + m.name,
          sub: (m.region || '台湾') + ' · ' + m.gender + ' · ' + m.ageGroup,
          img: m.photo || '',
          ico: 'users',
          run: function () { ST.nav = 'models'; render(); openModelModal(m.id); }
        });
      });
      (ST.orders || []).slice(0, 20).forEach(function (o) {
        var no = o.no || o.orderNo || '';
        var addr = o.address || {};
        var hay = (no + ' ' + (addr.name || '') + ' ' + (addr.phone || '')).toLowerCase();
        if (hay.indexOf(q) < 0) return;
        items.push({
          group: '订单',
          title: '订单 ' + no,
          sub: (addr.name || '-') + ' · NT$' + money((o.totals && o.totals.total) || 0),
          ico: 'receipt',
          run: function () { ST.nav = 'orders'; render(); openOrderDetailModal(no); }
        });
      });
    }

    return items;
  }

  var cmdCurrentItems = [];
  function renderCommandPaletteList() {
    var listEl = document.getElementById('adm_cmd_list');
    if (!listEl) return;
    cmdCurrentItems = buildCommandItems(ST.cmdQuery);
    if (ST.cmdIdx >= cmdCurrentItems.length) ST.cmdIdx = 0;
    if (ST.cmdIdx < 0) ST.cmdIdx = Math.max(0, cmdCurrentItems.length - 1);
    if (!cmdCurrentItems.length) {
      listEl.innerHTML = '<div style="padding:28px 14px;text-align:center;font-size:12.5px;color:var(--ink-3)">未找到匹配的功能、商品或搭配方案</div>';
      return;
    }
    var html = '';
    var lastGroup = '';
    cmdCurrentItems.forEach(function (it, idx) {
      if (it.group !== lastGroup) {
        html += '<div class="cmd-group-lbl">' + esc(it.group) + '</div>';
        lastGroup = it.group;
      }
      html += '<button type="button" class="cmd-item' + (idx === ST.cmdIdx ? ' is-active' : '') + '" data-cmd-idx="' + idx + '">' +
        '<span class="ci-ico">' + (it.img ? '<img src="' + esc(it.img) + '" alt="">' : ico(it.ico || 'search', 'sm')) + '</span>' +
        '<span class="ci-body"><div class="ci-t">' + esc(it.title) + '</div>' + (it.sub ? '<div class="ci-s">' + esc(it.sub) + '</div>' : '') + '</span>' +
        (it.kbd ? '<span class="kbd">' + esc(it.kbd) + '</span>' : '') +
      '</button>';
    });
    listEl.innerHTML = html;
    var activeEl = listEl.querySelector('.cmd-item.is-active');
    if (activeEl && activeEl.scrollIntoView) activeEl.scrollIntoView({ block: 'nearest' });
  }
  function openCommandPalette() {
    ST.cmdOpen = true;
    ST.cmdQuery = '';
    ST.cmdIdx = 0;
    var existing = document.getElementById('adm-cmd');
    if (existing) existing.remove();
    var wrap = document.createElement('div');
    wrap.id = 'adm-cmd';
    wrap.innerHTML =
      '<div class="cmd-mask" data-act="close-cmd">' +
        '<div class="cmd-box">' +
          '<div class="cmd-inp-wrap">' +
            ico('search') +
            '<input class="cmd-inp" id="adm_cmd_inp" placeholder="输入命令、页面、搭配编号（如 DP-1001）或商品 ID…" autocomplete="off">' +
            '<span class="kbd">Esc</span>' +
          '</div>' +
          '<div class="cmd-list" id="adm_cmd_list"></div>' +
          '<div class="cmd-foot">' +
            '<div class="cmd-foot-hints">' +
              '<span><span class="kbd">↑</span><span class="kbd">↓</span> 移动</span>' +
              '<span><span class="kbd">↵</span> 执行</span>' +
            '</div>' +
            '<span>全局快捷命令</span>' +
          '</div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(wrap);
    renderCommandPaletteList();
    var inp = document.getElementById('adm_cmd_inp');
    if (inp) {
      inp.focus();
      inp.addEventListener('input', function () {
        ST.cmdQuery = inp.value;
        ST.cmdIdx = 0;
        renderCommandPaletteList();
      });
    }
    wrap.addEventListener('mousemove', function (e) {
      var item = e.target.closest('[data-cmd-idx]');
      if (!item) return;
      var i = +item.getAttribute('data-cmd-idx');
      if (i !== ST.cmdIdx) {
        ST.cmdIdx = i;
        var all = wrap.querySelectorAll('.cmd-item');
        for (var k = 0; k < all.length; k++) all[k].classList.toggle('is-active', k === i);
      }
    });
    wrap.addEventListener('click', function (e) {
      var item = e.target.closest('[data-cmd-idx]');
      if (item) {
        var idx = +item.getAttribute('data-cmd-idx');
        var target = cmdCurrentItems[idx];
        closeCommandPalette();
        if (target && typeof target.run === 'function') target.run();
      }
    });
  }
  function closeCommandPalette() {
    ST.cmdOpen = false;
    var el = document.getElementById('adm-cmd');
    if (el) el.remove();
  }

  /* ---------- 快捷键帮助弹窗 (?) ---------- */
  function openShortcutsModal() {
    openModal(
      '<div class="modal-hd"><h3>' + ico('keyboard') + ' 快捷操作指南</h3><button class="modal-close" data-act="close-modal">×</button></div>' +
      '<div class="modal-bd">' +
        '<div class="kbd-grid">' +
          '<div class="kbd-sec"><h4>全局快捷</h4>' +
            '<div class="kbd-row"><span>全局命令与搜索</span><span class="kbd-keys"><span class="kbd">⌘K</span><span class="kbd">Ctrl K</span></span></div>' +
            '<div class="kbd-row"><span>聚焦当前搜索框</span><span class="kbd-keys"><span class="kbd">/</span></span></div>' +
            '<div class="kbd-row"><span>关闭弹窗 / 清空勾选</span><span class="kbd-keys"><span class="kbd">Esc</span></span></div>' +
            '<div class="kbd-row"><span>折叠 / 展开侧栏</span><span class="kbd-keys"><span class="kbd">[</span></span></div>' +
            '<div class="kbd-row"><span>切换模块 1–9</span><span class="kbd-keys"><span class="kbd">1</span>–<span class="kbd">9</span></span></div>' +
            '<div class="kbd-row"><span>快捷键指南</span><span class="kbd-keys"><span class="kbd">?</span></span></div>' +
          '</div>' +
          '<div class="kbd-sec"><h4>高效批量与审核</h4>' +
            '<div class="kbd-row"><span>新建搭配 / 新增模特 / 新增用户</span><span class="kbd-keys"><span class="kbd">N</span></span></div>' +
            '<div class="kbd-row"><span>切换卡片 / 列表视图</span><span class="kbd-keys"><span class="kbd">V</span></span></div>' +
            '<div class="kbd-row"><span>开启待审核极速模式</span><span class="kbd-keys"><span class="kbd">R</span></span></div>' +
            '<div class="kbd-row"><span>速审：通过 / 删除</span><span class="kbd-keys"><span class="kbd">A</span><span class="kbd">D</span></span></div>' +
            '<div class="kbd-row"><span>速审：上 / 下一套</span><span class="kbd-keys"><span class="kbd">←</span><span class="kbd">→</span></span></div>' +
            '<div class="kbd-row"><span>表格连续区间多选</span><span class="kbd-keys"><span class="kbd">Shift</span>+点击</span></div>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="modal-ft"><button class="btn btn-primary btn-sm" data-act="close-modal">知道了</button></div>',
      { wide: false }
    );
  }

  /* ---------- 搭配快捷改名 / 改折扣抽屉 ---------- */
  function updateQuickEditDom(source) {
    var rateEl = document.getElementById('qe_rate');
    if (!rateEl) return;
    var rate = clampPairRate(rateEl.value, 0.8);
    var listTotal = Number(rateEl.getAttribute('data-qe-list')) || 0;
    var costTotal = Number(rateEl.getAttribute('data-qe-cost')) || 0;
    var bp = Math.round(listTotal * rate / 10) * 10;
    var saving = Math.max(0, listTotal - bp);
    var margin = bp > 0 ? ((bp - costTotal) / bp) * 100 : 0;
    var lblEl = document.getElementById('qe_rate_lbl');
    var zheEl = document.getElementById('qe_rate_zhe');
    var bpEl = document.getElementById('qe_bp');
    var svEl = document.getElementById('qe_save');
    var mgEl = document.getElementById('qe_margin');
    if (lblEl) lblEl.textContent = formatDiscFull(rate);
    if (zheEl && source !== 'zhe') zheEl.value = String(rateToZhe(rate));
    if (bpEl) bpEl.textContent = 'NT$' + money(bp);
    if (svEl) svEl.textContent = saving > 0 ? ('省 NT$' + money(saving)) : '不打折';
    if (mgEl) {
      mgEl.textContent = '毛利 ' + margin.toFixed(1) + '%';
      mgEl.classList.toggle('is-low', margin < ST.bundle.targetMargin);
    }
    var pills = document.querySelectorAll('[data-act="qe-rate-preset"]');
    for (var i = 0; i < pills.length; i++) {
      var pv = parseFloat(pills[i].getAttribute('data-v'));
      pills[i].classList.toggle('on', Math.abs(rate - pv) < 0.005);
    }
  }

  function saveQuickEditDrawer(recId) {
    var id = recId || ST.quickEditId;
    var rec = ST.pairedSets.filter(function (x) { return x.id === id; })[0];
    if (!rec) return;
    var nmEl = document.getElementById('qe_name');
    var tplEl = document.getElementById('qe_tpl');
    var rateEl = document.getElementById('qe_rate');
    var zheEl = document.getElementById('qe_rate_zhe');
    var enEl = document.getElementById('qe_enabled');
    var nextName = nmEl ? nmEl.value.trim() : rec.name;
    if (!nextName) { toast('请填写套装名称'); if (nmEl) nmEl.focus(); return; }
    rec.name = nextName;
    if (tplEl && tplEl.value.trim()) rec.tplName = tplEl.value.trim();
    if (zheEl && zheEl.value !== '') rec.rate = zheToRate(zheEl.value, rec.rate || 0.8);
    else if (rateEl) rec.rate = clampPairRate(rateEl.value, rec.rate || 0.8);
    if (enEl) rec.enabled = !!enEl.checked;
    rec.updatedAt = nowTimeLabel();
    persistPair(rec, true);
    closeModal();
    render();
    toast('已更新「' + (rec.code ? rec.code + ' · ' : '') + rec.name + '」（' + formatDiscLabel(rec.rate) + '）');
  }

  function openBundleQuickEditDrawer(recId) {
    var rec = ST.pairedSets.filter(function (x) { return x.id === recId; })[0];
    if (!rec || !PM[rec.mainPid]) return;
    var mp = PM[rec.mainPid];
    var pids = [rec.mainPid].concat(rec.matchPids || []);
    var listTotal = pairListTotal(rec);
    var costTotal = pids.reduce(function (s, id) { return s + costOf(id); }, 0);
    var rate = clampPairRate(typeof rec.rate === 'number' ? rec.rate : 0.8, 0.8);
    var bp = Math.round(listTotal * rate / 10) * 10;
    var saving = Math.max(0, listTotal - bp);
    var margin = bp > 0 ? ((bp - costTotal) / bp) * 100 : 0;
    var look = resolveOutfitLook(pids);
    var qeMc = pairMainColorOf(rec);
    var qeThumb = sanitizeLookUrl(rec.modelLookUrl || look.url) || ((qeMc && qeMc.image) || prodImg(mp));
    var isPending = rec.auditStatus === 'pending';

    openDrawer(
      '<div class="drawer-hd"><h3>快捷编辑 <span class="dp-code" data-act="copy-text" data-copy="' + esc(rec.code || '') + '">' + esc(rec.code || '') + '</span></h3><button class="modal-close" data-act="close-modal">×</button></div>' +
      '<div class="drawer-bd stack" style="gap:14px">' +
        '<div style="display:flex;gap:12px;align-items:center">' +
          '<img src="' + esc(qeThumb) + '" alt="" style="width:68px;height:90px;object-fit:cover;object-position:top;border-radius:8px;border:1px solid var(--border);cursor:pointer" data-act="zoom-look" data-url="' + esc(qeThumb) + '" data-key="' + esc(rec.code || '') + '">' +
          '<div style="flex:1;min-width:0">' +
            '<div style="font-size:13.5px;font-weight:600;color:var(--ink)">' + esc(rec.name) + '</div>' +
            '<div class="pg-m" style="margin-top:3px">主品 #' + mp.id + ' · 共 ' + pids.length + ' 件 · ' + (isPending ? '待审核' : (rec.isLive ? '前台生效中' : '已审核')) + '</div>' +
            '<div style="margin-top:8px"><button type="button" class="btn btn-ghost btn-xs" data-act="edit-pair" data-id="' + esc(rec.id) + '">' + ico('edit', 'sm') + ' 打开完整编辑器 →</button></div>' +
          '</div>' +
        '</div>' +

        '<div class="field"><label for="qe_name">套装名称</label><input class="inp" id="qe_name" value="' + esc(rec.name) + '"></div>' +
        '<div class="field"><label for="qe_tpl">前台展示模板名</label><input class="inp" id="qe_tpl" value="' + esc(rec.tplName || ST.bundle.name) + '"></div>' +

        '<div class="field">' +
          '<label>套装折扣：<b class="tnum" id="qe_rate_lbl">' + esc(formatDiscFull(rate)) + '</b></label>' +
          '<div class="disc-ctrl-row">' +
            '<input class="range" id="qe_rate" type="range" min="0.40" max="1.00" step="0.01" value="' + rate + '" data-qe-list="' + listTotal + '" data-qe-cost="' + costTotal + '">' +
            '<div class="disc-num-wrap">' +
              '<input class="disc-num-inp" id="qe_rate_zhe" type="number" min="4" max="10" step="0.1" value="' + rateToZhe(rate) + '" aria-label="输入套装折扣">' +
              '<span class="disc-num-unit">折</span>' +
            '</div>' +
          '</div>' +
          '<div class="qe-discount-pills">' +
            DISC_PRESETS.map(function (r) {
              var on = Math.abs(rate - r) < 0.005;
              return '<button type="button" class="qe-disc-btn' + (on ? ' on' : '') + '" data-act="qe-rate-preset" data-v="' + r + '">' + esc(formatDiscLabel(r)) + '</button>';
            }).join('') +
          '</div>' +
        '</div>' +

        '<div class="pp-price-card" id="qe_price_box">' +
          '<div><span class="pp-price-main tnum" id="qe_bp">NT$' + money(bp) + '</span><span class="pp-price-orig tnum">NT$' + money(listTotal) + '</span></div>' +
          '<div style="display:flex;gap:8px;align-items:center">' +
            '<span class="tag tag-pink tnum" id="qe_save">省 NT$' + money(saving) + '</span>' +
            '<span class="bundle-margin' + (margin < ST.bundle.targetMargin ? ' is-low' : '') + '" id="qe_margin">毛利 ' + margin.toFixed(1) + '%</span>' +
          '</div>' +
        '</div>' +

        (!isPending
          ? '<div style="display:flex;align-items:center;justify-content:space-between;padding:10px 12px;border-radius:8px;border:1px solid var(--border);background:var(--bg)">' +
              '<div><div style="font-size:12.5px;font-weight:600">启用状态</div><div class="pg-m">关闭后该套装不参与前台展示</div></div>' +
              '<label class="switch"><input type="checkbox" id="qe_enabled"' + (rec.enabled ? ' checked' : '') + '><span class="track"></span></label>' +
            '</div>'
          : '') +

        '<div><div class="pp-sec-hd">包含单品（点击预览）</div><div class="bundle-items">' +
          pids.map(function (id, idx) {
            var p = PM[id];
            if (!p) return '';
            var col = idx === 0 ? pairMainColorOf(rec) : pairMatchColorOf(rec, id);
            return '<div class="bundle-item pp-clickable" data-act="preview-product" data-pid="' + id + '">' +
              '<img src="' + esc((col && col.image) || prodImg(p)) + '" alt="">' +
              '<span class="bi-role' + (idx === 0 ? ' is-main' : '') + '">' + (idx === 0 ? '主' : '搭') + '</span>' +
              '<span class="bi-t">' + esc(p.title) + '</span>' +
              colorChipHtml(col) +
              '<span class="bi-price">NT$' + money(listPrice(p, col)) + '</span>' +
            '</div>';
          }).join('') +
        '</div></div>' +
      '</div>' +
      '<div class="drawer-ft">' +
        '<span class="pg-m">按 Enter 快速保存</span>' +
        '<div style="display:flex;gap:8px">' +
          '<button type="button" class="btn btn-ghost btn-sm" data-act="close-modal">取消</button>' +
          '<button type="button" class="btn btn-primary btn-sm" data-act="qe-save" data-id="' + esc(rec.id) + '">保存更改</button>' +
        '</div>' +
      '</div>',
      { narrow: false }
    );
    // openDrawer invokes closeModal() which clears ST.quickEditId, so set it after
    ST.quickEditId = rec.id;
    var nmInp = document.getElementById('qe_name');
    if (nmInp) { nmInp.focus(); nmInp.select(); }
  }

  /* ---------- 搭配折扣设置抽屉（支持单独设置 & 批量设置） ---------- */
  function getDiscountScopeCounts() {
    var chkMap = ST.bundleChecked || {};
    var filtered = filteredBundleRows(ST.auditTab);
    var selected = filtered.filter(function (r) { return !!chkMap[r.id]; });
    var approved = ST.pairedSets.filter(function (r) { return r.auditStatus !== 'pending' && PM[r.mainPid]; });
    var pending = ST.pairedSets.filter(function (r) { return r.auditStatus === 'pending' && PM[r.mainPid]; });
    var all = ST.pairedSets.filter(function (r) { return !!PM[r.mainPid]; });
    return { selected: selected, filtered: filtered, approved: approved, pending: pending, all: all };
  }

  function getDiscountTargetRecs(dm) {
    if (!dm) return [];
    if (dm.mode === 'single') {
      var one = ST.pairedSets.filter(function (x) { return x.id === dm.id && PM[x.mainPid]; })[0];
      return one ? [one] : [];
    }
    var counts = getDiscountScopeCounts();
    return counts[dm.scope] || [];
  }

  function renderDiscountPreviewHtml(dm) {
    if (!dm) return '';
    var rate = clampPairRate(dm.rate, 0.8);
    var targets = getDiscountTargetRecs(dm);
    if (dm.mode === 'single') {
      var rec = targets[0];
      if (!rec) return '<div class="confirm-sub">未找到目标搭配方案</div>';
      var pids = [rec.mainPid].concat(rec.matchPids || []);
      var listTotal = pairListTotal(rec);
      var costTotal = pids.reduce(function (s, id) { return s + costOf(id); }, 0);
      var oldRate = clampPairRate(typeof rec.rate === 'number' ? rec.rate : 0.8, 0.8);
      var oldBp = Math.round(listTotal * oldRate / 10) * 10;
      var newBp = Math.round(listTotal * rate / 10) * 10;
      var saving = Math.max(0, listTotal - newBp);
      var margin = newBp > 0 ? ((newBp - costTotal) / newBp) * 100 : 0;
      return '<div class="pp-price-card">' +
        '<div>' +
          '<span class="pp-price-main tnum">NT$' + money(newBp) + '</span>' +
          '<span class="pp-price-orig tnum">原价 NT$' + money(listTotal) + '</span>' +
          (oldBp !== newBp ? '<div class="pg-m tnum" style="margin-top:2px">原套餐价 NT$' + money(oldBp) + '（' + esc(formatDiscLabel(oldRate)) + '） → 新套餐价 NT$' + money(newBp) + '（' + esc(formatDiscLabel(rate)) + '）</div>' : '') +
        '</div>' +
        '<div style="display:flex;gap:8px;align-items:center">' +
          (saving > 0 ? '<span class="tag tag-pink tnum">省 NT$' + money(saving) + '</span>' : '<span class="tag tag-gray">不打折</span>') +
          '<span class="bundle-margin' + (margin < ST.bundle.targetMargin ? ' is-low' : '') + '">毛利 ' + margin.toFixed(1) + '%</span>' +
        '</div>' +
      '</div>' +
      (margin < ST.bundle.targetMargin
        ? '<div class="confirm-sub is-danger" style="margin-top:0">当前毛利率 ' + margin.toFixed(1) + '% 低于毛利护栏（' + ST.bundle.targetMargin + '%），请留意利润空间。</div>'
        : '');
    }

    if (!targets.length) {
      return '<div class="confirm-sub">' +
        (dm.updateDefaultRate
          ? '当前范围内无搭配记录，保存后将仅更新新建/AI 搭配默认折扣为 <b>' + esc(formatDiscFull(rate)) + '</b>。'
          : '当前所选范围内暂无搭配记录，请切换应用范围或勾选「同时设为默认折扣」。') +
      '</div>';
    }

    var sumMargin = 0;
    var lowMarginCnt = 0;
    var rowsData = targets.map(function (r) {
      var pids = [r.mainPid].concat(r.matchPids || []);
      var listTotal = pairListTotal(r);
      var costTotal = pids.reduce(function (s, id) { return s + costOf(id); }, 0);
      var oldRate = clampPairRate(typeof r.rate === 'number' ? r.rate : 0.8, 0.8);
      var oldBp = Math.round(listTotal * oldRate / 10) * 10;
      var newBp = Math.round(listTotal * rate / 10) * 10;
      var margin = newBp > 0 ? ((newBp - costTotal) / newBp) * 100 : 0;
      sumMargin += margin;
      if (margin < ST.bundle.targetMargin) lowMarginCnt++;
      return { r: r, oldRate: oldRate, oldBp: oldBp, newBp: newBp, margin: margin };
    });
    var avgMargin = rowsData.length ? (sumMargin / rowsData.length) : 0;

    return '<div class="disc-summary-grid">' +
      '<div class="disc-summary-cell"><div class="disc-summary-k">本次影响搭配</div><div class="disc-summary-v">' + rowsData.length + ' 套</div></div>' +
      '<div class="disc-summary-cell"><div class="disc-summary-k">调整后平均毛利</div><div class="disc-summary-v">' + avgMargin.toFixed(1) + '%</div></div>' +
      '<div class="disc-summary-cell' + (lowMarginCnt > 0 ? ' is-warn' : '') + '"><div class="disc-summary-k">低于护栏 (&lt;' + ST.bundle.targetMargin + '%)</div><div class="disc-summary-v">' + lowMarginCnt + ' 套</div></div>' +
    '</div>' +
    '<div class="disc-preview-wrap">' +
      '<table class="disc-preview-tbl">' +
        '<thead><tr><th>搭配方案</th><th>原折扣 → 新折扣</th><th>折后套餐价</th><th>新毛利</th></tr></thead>' +
        '<tbody>' +
          rowsData.slice(0, 8).map(function (it) {
            return '<tr>' +
              '<td><span class="dp-code" style="margin-right:4px">' + esc(it.r.code || '') + '</span><span class="disc-preview-name" title="' + esc(it.r.name) + '">' + esc(it.r.name) + '</span></td>' +
              '<td class="tnum"><span style="color:var(--ink-3)">' + esc(formatDiscLabel(it.oldRate)) + '</span> → <b>' + esc(formatDiscLabel(rate)) + '</b></td>' +
              '<td class="tnum"><span style="color:var(--ink-3)">NT$' + money(it.oldBp) + '</span> → <b>NT$' + money(it.newBp) + '</b></td>' +
              '<td class="tnum"><span class="bundle-margin' + (it.margin < ST.bundle.targetMargin ? ' is-low' : '') + '">' + it.margin.toFixed(1) + '%</span></td>' +
            '</tr>';
          }).join('') +
          (rowsData.length > 8
            ? '<tr><td colspan="4" style="text-align:center;color:var(--ink-3)">… 其余 ' + (rowsData.length - 8) + ' 套也将同步更新为 ' + esc(formatDiscFull(rate)) + '</td></tr>'
            : '') +
        '</tbody>' +
      '</table>' +
    '</div>';
  }

  function updateDiscountModalDom(source) {
    var dm = ST.discountModal;
    if (!dm) return;
    var rate = clampPairRate(dm.rate, 0.8);
    dm.rate = rate;
    var lblEl = document.getElementById('dm_rate_lbl');
    if (lblEl) lblEl.textContent = formatDiscFull(rate);
    var rngEl = document.getElementById('dm_rate_range');
    if (rngEl && source !== 'range') rngEl.value = String(rate);
    var zheEl = document.getElementById('dm_rate_zhe');
    if (zheEl && source !== 'zhe') zheEl.value = String(rateToZhe(rate));

    var presets = document.querySelectorAll('[data-act="dm-rate-preset"]');
    for (var i = 0; i < presets.length; i++) {
      var pv = parseFloat(presets[i].getAttribute('data-v'));
      presets[i].classList.toggle('on', Math.abs(rate - pv) < 0.005);
    }
    var scopes = document.querySelectorAll('[data-act="dm-scope"]');
    for (var j = 0; j < scopes.length; j++) {
      scopes[j].classList.toggle('on', scopes[j].getAttribute('data-v') === dm.scope);
    }
    var prevBox = document.getElementById('dm_preview_box');
    if (prevBox) prevBox.innerHTML = renderDiscountPreviewHtml(dm);

    var targets = getDiscountTargetRecs(dm);
    var submitBtn = document.getElementById('dm_submit_btn');
    if (submitBtn) {
      if (dm.mode === 'single') {
        submitBtn.textContent = '保存折扣';
        submitBtn.disabled = !targets.length;
      } else {
        submitBtn.textContent = targets.length
          ? ('确认批量应用（' + targets.length + ' 套）')
          : (dm.updateDefaultRate ? '仅更新默认折扣' : '暂无可应用搭配');
        submitBtn.disabled = !targets.length && !dm.updateDefaultRate;
      }
    }
  }

  function openDiscountModal(opts) {
    var o = opts || {};
    var isSingle = o.mode === 'single' || !!o.id;
    var counts = getDiscountScopeCounts();
    var targetRec = isSingle ? ST.pairedSets.filter(function (x) { return x.id === o.id && PM[x.mainPid]; })[0] : null;
    if (isSingle && !targetRec) {
      toast('未找到该搭配方案');
      return;
    }

    var initScope = o.scope || (counts.selected.length > 0 ? 'selected' : (counts.filtered.length > 0 ? 'filtered' : 'all'));
    var initRate = ST.bundle.rate || 0.8;
    if (o.rate != null) {
      initRate = clampPairRate(o.rate, 0.8);
    } else if (isSingle && targetRec) {
      initRate = clampPairRate(typeof targetRec.rate === 'number' ? targetRec.rate : 0.8, 0.8);
    } else {
      var initTargets = counts[initScope] || [];
      if (initTargets.length) {
        var r0 = clampPairRate(typeof initTargets[0].rate === 'number' ? initTargets[0].rate : 0.8, 0.8);
        var allSame = initTargets.every(function (x) { return Math.abs(clampPairRate(x.rate, 0.8) - r0) < 0.005; });
        if (allSame) initRate = r0;
      }
    }

    var dm = {
      mode: isSingle ? 'single' : 'bulk',
      id: isSingle ? targetRec.id : null,
      scope: initScope,
      rate: initRate,
      updateDefaultRate: false
    };

    var headHtml = '';
    var scopeSectionHtml = '';
    if (isSingle) {
      var mp = PM[targetRec.mainPid];
      var pids = [targetRec.mainPid].concat(targetRec.matchPids || []);
      var look = resolveOutfitLook(pids);
      var rMc = pairMainColorOf(targetRec);
      var thumb = sanitizeLookUrl(targetRec.modelLookUrl || look.url) || ((rMc && rMc.image) || prodImg(mp));
      headHtml = '<h3>设置搭配折扣 <span class="dp-code">' + esc(targetRec.code || '') + '</span></h3>';
      scopeSectionHtml =
        '<div style="display:flex;gap:10px;align-items:center;padding:10px 12px;border-radius:8px;border:1px solid var(--border);background:var(--bg)">' +
          '<img src="' + esc(thumb) + '" alt="" style="width:46px;height:60px;object-fit:cover;object-position:top;border-radius:6px;border:1px solid var(--border)">' +
          '<div style="flex:1;min-width:0">' +
            '<div style="font-size:13px;font-weight:600;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(targetRec.name) + '</div>' +
            '<div class="pg-m tnum" style="margin-top:2px">主品 #' + mp.id + ' · ' + pids.length + ' 件套 · 当前 ' + esc(formatDiscLabel(targetRec.rate)) + '</div>' +
          '</div>' +
        '</div>';
    } else {
      var scopeDefs = [
        { k: 'selected', lbl: '已勾选搭配', cnt: counts.selected.length },
        { k: 'filtered', lbl: '当前列表筛选', cnt: counts.filtered.length },
        { k: 'approved', lbl: '全部已审核', cnt: counts.approved.length },
        { k: 'pending', lbl: '全部待审核', cnt: counts.pending.length },
        { k: 'all', lbl: '全部搭配方案', cnt: counts.all.length }
      ];
      headHtml = '<h3>批量设置搭配折扣</h3>';
      scopeSectionHtml =
        '<div class="field">' +
          '<label>应用范围</label>' +
          '<div class="disc-scope-grid">' +
            scopeDefs.map(function (sd) {
              var dis = sd.k === 'selected' && sd.cnt === 0;
              return '<button type="button" class="disc-scope-btn' + (dm.scope === sd.k ? ' on' : '') + '" data-act="dm-scope" data-v="' + sd.k + '"' + (dis ? ' disabled title="请先勾选至少一套搭配"' : '') + '>' +
                esc(sd.lbl) + ' <span class="cnt">' + sd.cnt + '</span>' +
              '</button>';
            }).join('') +
          '</div>' +
        '</div>';
    }

    var targets = getDiscountTargetRecs(dm);
    var submitText = isSingle
      ? '保存折扣'
      : (targets.length ? ('确认批量应用（' + targets.length + ' 套）') : '暂无可应用搭配');

    openDrawer(
      '<div class="drawer-hd">' + headHtml + '<button class="modal-close" data-act="close-modal">×</button></div>' +
      '<div class="drawer-bd stack" style="gap:14px">' +
        scopeSectionHtml +
        '<div class="field">' +
          '<label>目标折扣：<b class="tnum" id="dm_rate_lbl">' + esc(formatDiscFull(dm.rate)) + '</b></label>' +
          '<div class="disc-ctrl-row">' +
            '<input class="range" id="dm_rate_range" type="range" min="0.40" max="1.00" step="0.01" value="' + dm.rate + '">' +
            '<div class="disc-num-wrap">' +
              '<input class="disc-num-inp" id="dm_rate_zhe" type="number" min="4" max="10" step="0.1" value="' + rateToZhe(dm.rate) + '" aria-label="输入折扣">' +
              '<span class="disc-num-unit">折</span>' +
            '</div>' +
          '</div>' +
          '<div class="qe-discount-pills">' +
            DISC_PRESETS.map(function (r) {
              var on = Math.abs(dm.rate - r) < 0.005;
              return '<button type="button" class="qe-disc-btn' + (on ? ' on' : '') + '" data-act="dm-rate-preset" data-v="' + r + '">' + esc(formatDiscLabel(r)) + '</button>';
            }).join('') +
          '</div>' +
          '<div class="hint">支持 4.0 折 ~ 10.0 折（原价），精确到 0.1 折；套装价按十位四舍五入并实时同步至前台商城。</div>' +
        '</div>' +
        '<label class="pill-chk" style="width:fit-content">' +
          '<input type="checkbox" id="dm_update_default">' +
          '<span>同时设为新建 / AI 搭配默认折扣（当前默认 ' + esc(formatDiscLabel(ST.bundle.rate)) + '）</span>' +
        '</label>' +
        '<div id="dm_preview_box" class="stack" style="gap:10px">' + renderDiscountPreviewHtml(dm) + '</div>' +
      '</div>' +
      '<div class="drawer-ft">' +
        '<span class="pg-m">按 Enter 快速保存</span>' +
        '<div style="display:flex;gap:8px">' +
          '<button type="button" class="btn btn-ghost btn-sm" data-act="close-modal">取消</button>' +
          '<button type="button" class="btn btn-primary btn-sm" id="dm_submit_btn" data-act="dm-apply"' + (!targets.length ? ' disabled' : '') + '>' + esc(submitText) + '</button>' +
        '</div>' +
      '</div>',
      { narrow: isSingle, wide: !isSingle }
    );
    // openDrawer calls closeModal() which clears ST.discountModal, so assign afterwards
    ST.discountModal = dm;
    var zheInp = document.getElementById('dm_rate_zhe');
    if (zheInp) { zheInp.focus(); zheInp.select(); }
  }

  function applyDiscountModal() {
    var dm = ST.discountModal;
    if (!dm) return;
    var zheEl = document.getElementById('dm_rate_zhe');
    var rate = zheEl && zheEl.value !== '' ? zheToRate(zheEl.value, dm.rate) : clampPairRate(dm.rate, 0.8);
    var defEl = document.getElementById('dm_update_default');
    var updateDefault = defEl ? !!defEl.checked : !!dm.updateDefaultRate;
    var targets = getDiscountTargetRecs(dm);
    if (!targets.length && !updateDefault) {
      toast('当前范围内暂无可更新的搭配方案');
      return;
    }
    var targetIds = targets.map(function (r) { return r.id; });
    var isBulk = dm.mode === 'bulk';

    if (HAS_API) {
      var btn = document.getElementById('dm_submit_btn');
      if (btn) { btn.disabled = true; btn.textContent = '保存中…'; }
      API.bulkUpdatePairedSetRate({
        ids: targetIds,
        scope: targetIds.length ? '' : dm.scope,
        rate: rate,
        updateDefaultRate: updateDefault
      }).then(function (res) {
        syncPairedSetsFromPayload(res);
        if (res && res.bundleCfg && res.bundleCfg.bundle && typeof res.bundleCfg.bundle.rate === 'number') {
          ST.bundle.rate = res.bundleCfg.bundle.rate;
        } else if (updateDefault) {
          ST.bundle.rate = rate;
        }
        if (res && res.publishedAt) ST.publishedAt = res.publishedAt;
        if (isBulk) {
          ST.bundleChecked = {};
          ST.lastCheckedBundleId = null;
        }
        closeModal();
        render();
        var cnt = res && res.count != null ? res.count : targetIds.length;
        toast(cnt > 0
          ? ('已将 ' + cnt + ' 套搭配折扣设为 ' + formatDiscFull(rate) + (updateDefault ? '，并更新默认折扣' : ''))
          : ('已将新建搭配默认折扣更新为 ' + formatDiscFull(rate)));
      }).catch(function (err) {
        if (btn) { btn.disabled = false; updateDiscountModalDom('sync'); }
        apiFailToast('设置搭配折扣', err);
      });
      return;
    }

    var ts = nowTimeLabel();
    var touchedLive = false;
    targets.forEach(function (r) {
      r.rate = rate;
      r.updatedAt = ts;
      if (r.isLive) touchedLive = true;
    });
    if (updateDefault || touchedLive) {
      ST.bundle.rate = rate;
      markDirty();
    }
    savePairedSets();
    if (isBulk) {
      ST.bundleChecked = {};
      ST.lastCheckedBundleId = null;
    }
    closeModal();
    render();
    toast(targets.length > 0
      ? ('已将 ' + targets.length + ' 套搭配折扣设为 ' + formatDiscFull(rate) + (updateDefault ? '，并更新默认折扣' : ''))
      : ('已将新建搭配默认折扣更新为 ' + formatDiscFull(rate)));
  }

  /* ---------- 待审核极速审核工作台 (Fast Audit Review) ---------- */
  function openFastReviewModal(startId) {
    var pendingRows = filteredBundleRows('pending');
    if (!pendingRows.length) {
      closeModal();
      toast('所有待审核搭配已处理完毕');
      return;
    }
    var ids = pendingRows.map(function (r) { return r.id; });
    var idx = startId ? Math.max(0, ids.indexOf(startId)) : 0;
    ST.reviewQueue = { ids: ids, idx: idx };
    renderFastReviewCurrent();
  }
  function renderFastReviewCurrent() {
    var q = ST.reviewQueue;
    if (!q || !q.ids.length) { closeModal(); toast('待审核队列已全部处理完成'); return; }
    if (q.idx >= q.ids.length) q.idx = q.ids.length - 1;
    if (q.idx < 0) q.idx = 0;
    var rec = ST.pairedSets.filter(function (x) { return x.id === q.ids[q.idx]; })[0];
    if (!rec || !PM[rec.mainPid]) {
      q.ids.splice(q.idx, 1);
      renderFastReviewCurrent();
      return;
    }
    var mp = PM[rec.mainPid];
    var pids = [rec.mainPid].concat(rec.matchPids || []);
    var listTotal = pairListTotal(rec);
    var costTotal = pids.reduce(function (s, id) { return s + costOf(id); }, 0);
    var rate = typeof rec.rate === 'number' ? rec.rate : 0.8;
    var bp = Math.round(listTotal * rate / 10) * 10;
    var saving = Math.max(0, listTotal - bp);
    var margin = bp > 0 ? ((bp - costTotal) / bp) * 100 : 0;
    var look = resolveOutfitLook(pids);
    var rMainColor = pairMainColorOf(rec);
    var revLookUrl = sanitizeLookUrl(rec.modelLookUrl || look.url);
    var revCollageItems = pids.slice(0, 4).map(function (id) { return PM[id]; }).filter(Boolean);

    openModal(
      '<div class="modal-hd">' +
        '<h3>' + ico('zap') + ' 极速审核 <span class="tag tag-gray tnum">' + (q.idx + 1) + ' / ' + q.ids.length + '</span> <span class="dp-code">' + esc(rec.code || '') + '</span></h3>' +
        '<button class="modal-close" data-act="close-modal">×</button>' +
      '</div>' +
      '<div class="modal-bd">' +
        '<div class="review-grid">' +
          '<div class="review-media">' +
            (revLookUrl
              ? '<div class="review-main-img" data-act="zoom-look" data-url="' + esc(revLookUrl) + '" data-key="' + esc(rec.code || '') + '">' +
                  '<img src="' + esc(revLookUrl) + '" alt="搭配预览">' +
                '</div>'
              : '<div class="review-main-img"><div class="review-main-empty">' +
                  '<div class="flatlay-collage">' + revCollageItems.map(function (fp) {
                    var fc = fp.id === rec.mainPid ? rMainColor : pairMatchColorOf(rec, fp.id);
                    return '<img src="' + esc((fc && fc.image) || prodImg(fp)) + '" alt="">';
                  }).join('') + '</div>' +
                  '<span class="review-main-empty-tag">待生成模特上身图</span>' +
                '</div></div>') +
            (rec.matchedModel ? '<div class="pg-m" style="text-align:center">模特：' + esc(rec.matchedModel.code + ' · ' + rec.matchedModel.name) + '</div>' : '') +
          '</div>' +
          '<div class="stack" style="gap:12px">' +
            '<div>' +
              '<div style="font-size:16px;font-weight:700;color:var(--ink)">' + esc(rec.name) + '</div>' +
              '<div class="pg-m" style="margin-top:4px;display:flex;align-items:center;gap:6px;flex-wrap:wrap"><span>' + (rec.source === 'ai' ? 'AI 生成' : '手工创建') + '</span><span>·</span>' + discPillHtml(rec) + (rec.styleLabel ? '<span>·</span><span>' + esc(rec.styleLabel) + '</span>' : '') + '</div>' +
            '</div>' +
            '<div class="pp-price-card">' +
              '<div><span class="pp-price-main tnum">NT$' + money(bp) + '</span><span class="pp-price-orig tnum">NT$' + money(listTotal) + '</span></div>' +
              '<div style="display:flex;gap:8px;align-items:center">' +
                '<span class="tag tag-pink tnum">省 NT$' + money(saving) + '</span>' +
                '<span class="bundle-margin' + (margin < ST.bundle.targetMargin ? ' is-low' : '') + '">毛利 ' + margin.toFixed(1) + '%</span>' +
              '</div>' +
            '</div>' +
            '<div>' +
              '<div class="pp-sec-hd">套装单品（' + pids.length + ' 件）</div>' +
              '<div class="bundle-items">' +
                pids.map(function (id, i) {
                  var p = PM[id];
                  if (!p) return '';
                  var col = i === 0 ? rMainColor : pairMatchColorOf(rec, id);
                  return '<div class="bundle-item">' +
                    '<img src="' + esc((col && col.image) || prodImg(p)) + '" alt="">' +
                    '<span class="bi-role' + (i === 0 ? ' is-main' : '') + '">' + (i === 0 ? '主' : '搭') + '</span>' +
                    '<span class="bi-t">' + esc(p.title) + '</span>' +
                    colorChipHtml(col) +
                    '<span class="bi-price">NT$' + money(listPrice(p, col)) + '</span>' +
                  '</div>';
                }).join('') +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="modal-ft">' +
        '<div class="review-action-bar">' +
          '<div class="review-nav-btns">' +
            '<button type="button" class="btn btn-ghost btn-sm" data-act="rev-prev"' + (q.idx <= 0 ? ' disabled' : '') + '>' + ico('chevronLeft', 'sm') + ' 上一套 <span class="kbd">←</span></button>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-act="rev-next"' + (q.idx >= q.ids.length - 1 ? ' disabled' : '') + '>下一套 <span class="kbd">→</span> ' + ico('chevronRight', 'sm') + '</button>' +
          '</div>' +
          '<div class="review-ops">' +
            '<button type="button" class="btn btn-subtle is-danger btn-sm" data-act="rev-delete">' + ico('trash', 'sm') + ' 删除 <span class="kbd">D</span></button>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-act="rev-edit">' + ico('edit', 'sm') + ' 编辑 <span class="kbd">E</span></button>' +
            '<button type="button" class="btn btn-primary btn-sm" data-act="rev-approve">' + ico('check', 'sm') + ' 通过并下一套 <span class="kbd dark">A</span></button>' +
          '</div>' +
        '</div>' +
      '</div>',
      { wide: true }
    );
    // keep reviewQueue alive (openModal called closeModal which cleared it)
    ST.reviewQueue = q;
  }

  function fastReviewApprove() {
    var q = ST.reviewQueue;
    if (!q || !q.ids.length) return;
    var curId = q.ids[q.idx];
    var rec = ST.pairedSets.filter(function (x) { return x.id === curId; })[0];
    if (!rec) return;
    rec.auditStatus = 'approved';
    rec.updatedAt = nowTimeLabel();
    persistPair(rec, true);
    if (ST.bundleChecked) delete ST.bundleChecked[rec.id];
    q.ids.splice(q.idx, 1);
    render();
    if (q.ids.length) {
      renderFastReviewCurrent();
    } else {
      closeModal();
    }
    toast('已通过 ' + (rec.code || rec.name) + (q.ids.length ? (' · 剩余 ' + q.ids.length + ' 套') : ' · 队列全部审核完成'), {
      actionText: '撤销',
      onAction: function () {
        rec.auditStatus = 'pending';
        rec.isLive = false;
        rec.updatedAt = nowTimeLabel();
        persistPair(rec, true);
        render();
        toast('已撤销，' + (rec.code || '') + ' 已退回待审核');
      }
    });
  }

  function fastReviewDelete() {
    var q = ST.reviewQueue;
    if (!q || !q.ids.length) return;
    var curId = q.ids[q.idx];
    var rec = ST.pairedSets.filter(function (x) { return x.id === curId; })[0];
    if (!rec) return;
    ST.pairedSets = ST.pairedSets.filter(function (x) { return x.id !== curId; });
    removePairApi(curId);
    if (ST.bundleChecked) delete ST.bundleChecked[curId];
    q.ids.splice(q.idx, 1);
    render();
    if (q.ids.length) {
      renderFastReviewCurrent();
    } else {
      closeModal();
    }
    toast('已删除 ' + (rec.code || rec.name));
  }

  function fastReviewEdit() {
    var q = ST.reviewQueue;
    if (!q || !q.ids.length) return;
    var curId = q.ids[q.idx];
    var rec = ST.pairedSets.filter(function (x) { return x.id === curId; })[0];
    if (!rec) return;
    applyPairToEditor(rec);
    closeModal();
    ST.nav = 'bundles';
    ST.view = 'create';
    ST.mode = rec.source === 'manual' ? 'manual' : 'ai';
    render();
    window.scrollTo(0, 0);
  }

  var toastTimer = null;
  var toastActionFn = null;
  var toastHoverPaused = false;
  var toastLastDuration = 2400;
  function clearToast() {
    clearTimeout(toastTimer);
    toastTimer = null;
    toastActionFn = null;
    toastHoverPaused = false;
    var t = document.getElementById('adm-toast');
    if (t) t.innerHTML = '';
  }
  function scheduleToastHide(ms) {
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      if (!toastHoverPaused) clearToast();
    }, ms || toastLastDuration || 2400);
  }
  function toast(msg, opts) {
    var o = (opts && typeof opts === 'object') ? opts : {};
    var t = document.getElementById('adm-toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'adm-toast';
      t.addEventListener('mouseenter', function () {
        toastHoverPaused = true;
        clearTimeout(toastTimer);
      });
      t.addEventListener('mouseleave', function () {
        if (!toastHoverPaused) return;
        toastHoverPaused = false;
        scheduleToastHide(2000);
      });
      document.body.appendChild(t);
    }
    toastActionFn = typeof o.onAction === 'function' ? o.onAction : null;
    toastLastDuration = o.duration || (o.actionText ? 5500 : 2400);
    toastHoverPaused = false;
    t.innerHTML = '<div class="adm-toast' + (o.actionText ? ' has-action' : '') + '">' +
      '<span class="adm-toast-msg">' + esc(msg) + '</span>' +
      (o.actionText ? '<button type="button" class="adm-toast-act" data-act="toast-action">' + esc(o.actionText) + '</button>' : '') +
      (o.actionText ? '<button type="button" class="adm-toast-close" data-act="toast-close" aria-label="关闭提示">×</button>' : '') +
    '</div>';
    scheduleToastHide(toastLastDuration);
  }
  function goPendingAudit(opts) {
    var o = opts || {};
    ST.nav = 'bundles';
    ST.view = 'list';
    ST.auditTab = 'pending';
    ST.detailMainPid = null;
    ST.editingId = null;
    ST.bundleChecked = {};
    ST.lastCheckedBundleId = null;
    if (o.clearFilter) {
      ST.listFilter = { kw: '', cat: 'all', minPrice: '', maxPrice: '' };
    }
    render();
    window.scrollTo(0, 0);
    if (HAS_API && !o.skipFetch) refreshPairedSetsFromServer();
  }
  function goTodoProducts() {
    ST.nav = 'todo';
    ST.todoTab = 'main';
    render();
    if (HAS_API) fetchTodoProductsPage(!ST.todoProdPage.loaded, false);
    window.scrollTo(0, 0);
  }

  var todoBatchTimer = null;
  function batchProgressStepsHtml(p) {
    var szLbl = p.setSize ? (' · ' + p.setSize + '件套') : '';
    var steps = [
      { idx: 0, label: '优选组合（' + p.totalCount + ' 套' + szLbl + '）' },
      { idx: 1, label: '上传商品参考图生成' + p.modeLbl },
      { idx: 2, label: '写入待审核库' }
    ];
    return steps.map(function (st) {
      var cls = st.idx < p.stage ? ' is-done' : (st.idx === p.stage ? ' is-active' : '');
      var mark = st.idx < p.stage ? '✓' : String(st.idx + 1);
      return '<div class="ai-prog-step' + cls + '"><span class="st-dot">' + mark + '</span><span>' + esc(st.label) + '</span></div>';
    }).join('');
  }
  function renderBatchProgressHtml() {
    var p = ST.todoBatchProgress;
    if (!ST.todoBatchLoading || !p) return '';
    var szTxt = p.setSize ? (p.setSize + '件套 · ') : '';
    return '<div class="ai-prog-panel" id="ai_prog_panel">' +
      '<div class="ai-prog-hd">' +
        '<span>正在执行：<b>' + esc(p.scopeLbl) + ' · 生成 ' + p.totalCount + ' 套</b>（' + esc(szTxt + p.modeLbl) + '）</span>' +
        '<span class="ai-prog-meta" id="ai_prog_meta">' + Math.round(p.pct) + '% · ' + p.elapsedSec + 's</span>' +
      '</div>' +
      '<div class="ai-prog-track"><div class="ai-prog-fill" id="ai_prog_fill" style="width:' + Math.round(p.pct) + '%"></div></div>' +
      '<div class="ai-prog-steps" id="ai_prog_steps">' + batchProgressStepsHtml(p) + '</div>' +
    '</div>';
  }
  function updateBatchProgressDom() {
    var p = ST.todoBatchProgress;
    if (!p) return;
    var fill = document.getElementById('ai_prog_fill');
    var meta = document.getElementById('ai_prog_meta');
    var stepsEl = document.getElementById('ai_prog_steps');
    if (fill) fill.style.width = Math.round(p.pct) + '%';
    if (meta) meta.textContent = Math.round(p.pct) + '% · ' + p.elapsedSec + 's';
    if (stepsEl) stepsEl.innerHTML = batchProgressStepsHtml(p);
  }
  function startBatchProgress(meta) {
    stopBatchProgress();
    ST.todoBatchLoading = true;
    ST.todoBatchProgress = {
      stage: 0,
      pct: 16,
      totalCount: meta.totalCount || 3,
      setSize: meta.setSize || 3,
      modeLbl: meta.modeLbl || '双图',
      scopeLbl: meta.scopeLbl || '当前列表',
      startAt: Date.now(),
      elapsedSec: 0
    };
    todoBatchTimer = setInterval(function () {
      var p = ST.todoBatchProgress;
      if (!p) return;
      p.elapsedSec = Math.max(0, Math.floor((Date.now() - p.startAt) / 1000));
      if (p.elapsedSec >= 2 && p.stage < 1) {
        p.stage = 1;
        p.pct = Math.max(p.pct, 48);
      } else if (p.stage === 1 && p.pct < 86) {
        p.pct = Math.min(86, p.pct + 4);
      } else if (p.stage === 0 && p.pct < 42) {
        p.pct = Math.min(42, p.pct + 8);
      }
      updateBatchProgressDom();
    }, 650);
  }
  function stopBatchProgress() {
    if (todoBatchTimer) { clearInterval(todoBatchTimer); todoBatchTimer = null; }
    ST.todoBatchLoading = false;
    ST.todoBatchProgress = null;
  }

  function openOrderDetailModal(orderNo) {
    var ord = (ST.orders || []).filter(function (o) { return String(o.no || o.orderNo) === String(orderNo); })[0];
    if (!ord) { toast('未找到订单 ' + orderNo); return; }
    var addr = ord.address || {};
    var tot = ord.totals || {};
    var payName = { cod: '货到付款', card: '信用卡', jko: '街口支付' };
    var statusTag = {
      pending_shipment: '<span class="dot-status is-ok"><i></i>待发货</span>',
      pending_payment: '<span class="dot-status is-warn"><i></i>待支付</span>'
    };
    var addrLine = addr.type === 'store'
      ? ('7-11 门市取货 · ' + (addr.store || '-'))
      : ([addr.city || '', addr.area || '', addr.detail || ''].filter(Boolean).join(' ') || '-');
    var lines = Array.isArray(ord.lines) ? ord.lines : [];
    var bundles = Array.isArray(ord.bundles) ? ord.bundles : [];
    var noStr = ord.no || ord.orderNo;

    var linesHtml = lines.length
      ? '<div style="margin-bottom:12px"><div class="pp-sec-hd">单品明细（' + lines.length + ' 项）</div>' +
          '<div class="pg-tbl-wrap"><table class="pg-tbl"><thead><tr><th>商品 / SKU</th><th>物流</th><th>单价</th><th>数量</th><th>小计</th></tr></thead><tbody>' +
            lines.map(function (l) {
              var unit = Number(l.price) || 0;
              var qty = Number(l.qty) || 1;
              return '<tr>' +
                '<td><b>#' + esc(l.pid) + '</b> ' + esc(l.title || (PM[l.pid] && PM[l.pid].title) || '') +
                  (l.skuName ? '<div class="pg-m">' + esc(l.skuName) + (l.skuId ? ' #' + esc(l.skuId) : '') + '</div>' : '') + '</td>' +
                '<td>' + (l.ship === 'air' ? '空运' : '海运') + '</td>' +
                '<td class="tnum">NT$' + money(unit) + '</td>' +
                '<td class="tnum">×' + qty + '</td>' +
                '<td class="tnum"><b>NT$' + money(unit * qty) + '</b></td>' +
              '</tr>';
            }).join('') +
          '</tbody></table></div></div>'
      : '';

    var bundlesHtml = bundles.length
      ? '<div style="margin-bottom:12px"><div class="pp-sec-hd">套装明细与分摊价（' + bundles.length + ' 组）</div>' +
          bundles.map(function (b) {
            var bItems = Array.isArray(b.items) ? b.items : [];
            return '<div class="ord-bundle-blk">' +
              '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px">' +
                '<div><b>' + esc(b.name || '穿搭套装') + '</b> <span class="tag tag-gray tnum">×' + (b.qty || 1) + '</span></div>' +
                '<div class="tnum" style="font-size:13px;font-weight:700;color:var(--ink)">NT$' + money(b.price || 0) + '</div>' +
              '</div>' +
              '<div class="pg-tbl-wrap"><table class="pg-tbl"><thead><tr><th>单品</th><th>规格</th><th>原价</th><th>分摊价</th></tr></thead><tbody>' +
                bItems.map(function (it) {
                  return '<tr>' +
                    '<td>#' + esc(it.pid) + ' ' + esc(it.title || (PM[it.pid] && PM[it.pid].title) || '') + '</td>' +
                    '<td class="pg-m">' + esc(it.skuName || (it.skuId ? 'SKU #' + it.skuId : '-')) + '</td>' +
                    '<td class="tnum">NT$' + money(it.list || 0) + '</td>' +
                    '<td class="tnum"><b>NT$' + money(it.alloc || 0) + '</b></td>' +
                  '</tr>';
                }).join('') +
              '</tbody></table></div>' +
            '</div>';
          }).join('') +
        '</div>'
      : '';

    openDrawer(
      '<div class="drawer-hd">' +
        '<h3>订单详情 <button type="button" class="dp-code" data-act="copy-text" data-copy="' + esc(noStr) + '" title="复制订单号">' + esc(noStr) + '</button> ' + (statusTag[ord.status] || '') + '</h3>' +
        '<button class="modal-close" data-act="close-modal">×</button>' +
      '</div>' +
      '<div class="drawer-bd">' +
        '<div class="ord-detail-grid">' +
          '<div class="ord-detail-box">' +
            '<h4>订单与支付</h4>' +
            '<div>支付：' + esc(payName[ord.pay] || ord.pay || '-') + '</div>' +
            '<div class="tnum">时间：' + esc(ord.createdAt || '-') + '</div>' +
            '<div>库存：<span class="dot-status is-ok"><i></i>已扣减 SKU</span></div>' +
          '</div>' +
          '<div class="ord-detail-box">' +
            '<h4>收货信息</h4>' +
            '<div><b>' + esc(addr.name || '-') + '</b> · ' + esc(addr.phone || '-') + '</div>' +
            '<div>' + esc(addrLine) + '</div>' +
            (ord.note ? '<div>留言：' + esc(ord.note) + '</div>' : '') +
          '</div>' +
        '</div>' +
        linesHtml +
        bundlesHtml +
        '<div class="ord-totals-box">' +
          '<div class="ord-totals-row"><span>商品原价</span><span>NT$' + money(tot.goods || tot.total || 0) + '</span></div>' +
          (tot.bundleSave > 0 ? '<div class="ord-totals-row"><span>套装立省</span><span style="color:var(--pink)">-NT$' + money(tot.bundleSave) + '</span></div>' : '') +
          (tot.disc > 0 ? '<div class="ord-totals-row"><span>折价券</span><span style="color:var(--pink)">-NT$' + money(tot.disc) + '</span></div>' : '') +
          '<div class="ord-totals-row"><span>运费</span><span>' + (tot.freight > 0 ? 'NT$' + money(tot.freight) : '免运费') + '</span></div>' +
          '<div class="ord-totals-row is-total"><span>实付总额</span><b>NT$' + money(tot.total || 0) + '</b></div>' +
        '</div>' +
      '</div>' +
      '<div class="drawer-ft"><span></span><button type="button" class="btn btn-primary btn-sm" data-act="close-modal">关闭</button></div>',
      { wide: true }
    );
  }

  function openProductPreviewModal(pid) {
    if (!Number.isFinite(pid) || pid <= 0) return;
    previewCurrentPid = pid;
    var localP = PM[pid];
    var snailItem = SNAIL_MALL_MAP[pid];
    var p = localP || snailItem;
    if (!p) {
      if (HAS_API) {
        var reqSeqMiss = ++previewDetailReqSeq;
        openPreviewDrawer(
          '<div class="drawer-hd"><h3>商品详情 <span class="dp-code">#' + pid + '</span></h3><button class="modal-close" data-act="close-preview-modal">×</button></div>' +
          '<div class="drawer-bd"><div class="pg-m" style="padding:36px;text-align:center">正在从 SQLite 加载商品详情…</div></div>',
          { wide: true }
        );
        API.getLocalProduct(pid).then(function (res) {
          if (reqSeqMiss !== previewDetailReqSeq || previewCurrentPid !== pid) return;
          if (res && res.product) {
            cacheProductItem(res.product);
            openProductPreviewModal(pid);
          } else {
            toast('未找到商品 #' + pid);
            closePreviewModal();
          }
        }).catch(function () {
          if (reqSeqMiss === previewDetailReqSeq) { toast('未找到商品 #' + pid); closePreviewModal(); }
        });
        return;
      }
      toast('未找到商品 #' + pid);
      return;
    }

    var needFullDetail = !!(HAS_API && localP && localP._fullLoaded === false);
    if (needFullDetail) {
      var reqSeqFull = ++previewDetailReqSeq;
      API.getLocalProduct(pid).then(function (res) {
        if (reqSeqFull !== previewDetailReqSeq || previewCurrentPid !== pid) return;
        if (res && res.product) {
          cacheProductItem(res.product);
          if (document.getElementById('pp_main_img')) openProductPreviewModal(pid);
        }
      }).catch(function () {});
    }

    var isSnail = !!snailItem || p.sourceMall === '蜗牛购商城' || p.source === 'woniugou';
    var isPulled = !!localP;
    var path = (p.catPath && p.catPath.length) ? p.catPath : (snailItem ? snailItem.catPath : catPathOf(pid));
    var brand = p.brand || (snailItem ? snailItem.brand : brandOf(pid));
    var sellPrice = p.minPrice || listPrice(p);
    var origPrice = Math.max(p.originalPrice || 0, p.maxPrice || 0, sellPrice);
    var cost = p.costTwd != null ? p.costTwd : (snailItem ? snailItem.cost : costOf(pid));
    var cny = Number(p.purchasePriceCny || (snailItem && snailItem.purchasePriceCny) || 0);
    var marginPct = sellPrice > 0 ? ((sellPrice - cost) / sellPrice) * 100 : 0;

    var skus = Array.isArray(p.productSkus) ? p.productSkus : [];
    var totalStock = skus.reduce(function (sum, s) { return sum + (Number(s.inventory) || 0); }, 0) || (snailItem ? snailItem.stock : 120);
    var firstSku = skus[0] || {};
    var barcode = firstSku.barcode || p.barcode || '';
    var shopDelivery = Boolean(p.shopDelivery || firstSku.shopDelivery);
    var sourceUrl = p.sourceUrl || firstSku.sourceUrl || '';
    var videos = Array.isArray(p.productVideos) ? p.productVideos : [];

    var imgs = [];
    function pushImg(u) { if (u && imgs.indexOf(u) < 0 && imgs.length < 8) imgs.push(u); }
    pushImg(prodImg(p));
    pushImg(p.productImageUrl);
    (p.carouselImages || []).forEach(pushImg);
    skus.forEach(function (s) { pushImg(s.productImageUrl); });
    if (!imgs.length) pushImg('../image/placeholder.png');

    var detailImgs = Array.isArray(p.detailImages) && p.detailImages.length
      ? p.detailImages
      : (snailItem && Array.isArray(snailItem.detailImages) ? snailItem.detailImages : []);

    var relatedSets = ST.pairedSets.filter(function (r) {
      return r.mainPid === pid || (r.matchPids && r.matchPids.indexOf(pid) > -1);
    });
    var inExt = ST.extLibPids.indexOf(pid) > -1;

    var paramRows = Array.isArray(p.paramRows) && p.paramRows.length
      ? p.paramRows
      : (snailItem && Array.isArray(snailItem.paramRows) ? snailItem.paramRows : []);
    var metaParamList = [];
    if (isSnail) {
      if (p.outerProductId) metaParamList.push({ label: '外部 ID', value: p.outerProductId });
      if (p.productSn) metaParamList.push({ label: '商品货号', value: p.productSn });
      if (barcode) metaParamList.push({ label: '条形码', value: barcode });
      if (Array.isArray(p.categoryNames) && p.categoryNames.length) metaParamList.push({ label: 'ERP 分类', value: p.categoryNames.join(' / ') });
      else if (p.organize) metaParamList.push({ label: '分组', value: p.organize });
      if (p.weight != null && p.weight > 0) metaParamList.push({ label: '重量', value: p.weight + ' g' });
      if (p.supplier) metaParamList.push({ label: '供应商', value: p.supplier });
      if (cny > 0) metaParamList.push({ label: '采购价', value: '¥' + cny.toFixed(2) });
      if (p.remark) metaParamList.push({ label: '备注', value: p.remark });
      if (videos.length) metaParamList.push({ label: '视频', value: videos.length + ' 条' });
    }
    var combinedParams = metaParamList.concat(paramRows).slice(0, 12);
    var paramHtml = combinedParams.length
      ? '<div class="pp-params">' +
          combinedParams.map(function (row) {
            return '<div><span style="color:var(--ink-3)">' + esc(decodeEntities(row.label || row[0] || '')) + '：</span><b>' + esc(decodeEntities(row.value || row[1] || '')) + '</b></div>';
          }).join('') +
          (sourceUrl && /^https?:\/\//.test(sourceUrl)
            ? '<div style="grid-column:1/-1"><a href="' + esc(sourceUrl) + '" target="_blank" rel="noopener" style="color:var(--pink);text-decoration:underline">打开货源链接 ↗</a></div>'
            : '') +
        '</div>'
      : '';

    var detailStripHtml = detailImgs.length
      ? '<div>' +
          '<div class="pp-sec-hd">商品详情图（' + detailImgs.length + ' 张，点击可大图预览）</div>' +
          '<div class="pp-detail-strip">' +
            detailImgs.slice(0, 12).map(function (u) {
              return '<button type="button" class="pp-detail-thumb" data-act="pp-thumb" data-url="' + esc(u) + '" title="点击查看详情图"><img src="' + esc(u) + '" alt="" loading="lazy"></button>';
            }).join('') +
          '</div>' +
        '</div>'
      : (needFullDetail ? '<div class="pg-m" style="padding:6px 0">正在按需加载商品详情图与完整参数…</div>' : '');

    openPreviewDrawer(
      '<div class="drawer-hd">' +
        '<h3>商品详情 <button type="button" class="dp-code" data-act="copy-text" data-copy="' + pid + '" title="点击复制 SPU ID">#' + pid + '</button>' +
          (barcode ? ' <button type="button" class="dp-code" data-act="copy-text" data-copy="' + esc(barcode) + '" title="点击复制条码">' + esc(barcode) + '</button>' : '') +
        '</h3>' +
        '<button class="modal-close" data-act="close-preview-modal">×</button>' +
      '</div>' +
      '<div class="drawer-bd">' +
        '<div class="pp-grid">' +
          '<div class="pp-gallery">' +
            '<div class="pp-main-wrap"><img id="pp_main_img" src="' + esc(imgs[0]) + '" alt="' + esc(p.title) + '"></div>' +
            (imgs.length > 1
              ? '<div class="pp-thumbs">' +
                  imgs.map(function (u, i) {
                    return '<button type="button" class="pp-thumb' + (i === 0 ? ' on' : '') + '" data-act="pp-thumb" data-url="' + esc(u) + '"><img src="' + esc(u) + '" alt=""></button>';
                  }).join('') +
                '</div>'
              : '') +
          '</div>' +

          '<div class="pp-info">' +
            '<div class="pp-badges">' +
              (shopDelivery ? '<span class="tag tag-blue">店配</span>' : '') +
              '<span class="tag tag-gray">' + esc(path.join(' / ')) + '</span>' +
              '<span class="tag tag-gray">' + esc(brand) + '</span>' +
              (isSoldOut(pid) ? '<span class="tag tag-danger">售完</span>' : '') +
            '</div>' +

            '<div>' +
              '<div class="pp-title">' + esc(p.title) + '</div>' +
              (p.originalTitle ? '<div class="pg-m" style="margin-top:2px">' + esc(p.originalTitle) + '</div>' : '') +
              (p.description ? '<div class="pp-desc" style="margin-top:4px">' + esc(p.description) + '</div>' : '') +
            '</div>' +

            '<div class="pp-price-card">' +
              '<div>' +
                '<span class="pp-price-main" id="pp_price">NT$' + money(sellPrice) + '</span>' +
                (origPrice > sellPrice ? '<span class="pp-price-orig">NT$' + money(origPrice) + '</span>' : '') +
                (cny > 0 ? '<span class="tag tag-cny" style="margin-left:6px">¥' + cny.toFixed(1) + '</span>' : '') +
              '</div>' +
              '<div style="display:flex;gap:8px;align-items:center">' +
                '<span class="bundle-margin' + (marginPct < ST.bundle.targetMargin ? ' is-low' : '') + '">毛利 ' + marginPct.toFixed(1) + '%</span>' +
                '<span class="tag tag-gray tnum" id="pp_stock_tag">库存 ' + totalStock + '</span>' +
              '</div>' +
            '</div>' +

            '<div class="pp-meta-grid">' +
              '<div class="pp-meta-box"><div class="pp-meta-k">折合成本</div><div class="pp-meta-v">NT$' + money(cost) + '</div></div>' +
              '<div class="pp-meta-box"><div class="pp-meta-k">SKU 数</div><div class="pp-meta-v">' + Math.max(1, skus.length) + '</div></div>' +
              '<div class="pp-meta-box"><div class="pp-meta-k">关联套装</div><div class="pp-meta-v">' + relatedSets.length + ' 套</div></div>' +
            '</div>' +

            (skus.length
              ? '<div>' +
                  '<div class="pp-sec-hd">规格 SKU</div>' +
                  '<div class="pp-sku-list">' +
                    skus.slice(0, 16).map(function (s, idx) {
                      var sName = s.name || s.specName || ('规格 ' + (idx + 1));
                      var sPrice = s.depletionPrice || s.appPrice || s.price || sellPrice;
                      var sInv = s.inventory != null ? s.inventory : totalStock;
                      var sImg = s.productImageUrl || imgs[0];
                      return '<button type="button" class="pp-sku' + (idx === 0 ? ' on' : '') + '" data-act="pp-sku" data-url="' + esc(sImg) + '" data-price="' + sPrice + '" data-inv="' + sInv + '" data-barcode="' + esc(s.barcode || '') + '">' + esc(sName) + '</button>';
                    }).join('') +
                  '</div>' +
                  '<div id="pp_sku_barcode" class="pg-m tnum" style="margin-top:4px">' + (firstSku.barcode ? '条码：' + esc(firstSku.barcode) : '') + '</div>' +
                '</div>'
              : '') +

            paramHtml +
            detailStripHtml +

            (relatedSets.length
              ? '<div>' +
                  '<div class="pp-sec-hd">已参与搭配（' + relatedSets.length + '）</div>' +
                  '<div style="display:flex;gap:5px;flex-wrap:wrap">' +
                    relatedSets.slice(0, 6).map(function (r) {
                      return '<button type="button" class="dp-code" data-act="quick-edit-pair" data-id="' + esc(r.id) + '">' + esc(r.code || '') + ' · ' + esc(r.name) + '</button>';
                    }).join('') +
                  '</div>' +
                '</div>'
              : '') +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="drawer-ft">' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
          (isPulled
            ? '<button class="btn btn-primary btn-sm" data-act="open-pair-lib" data-pid="' + pid + '">' + ico('plus', 'sm') + ' 发起搭配</button>'
            : '<button class="btn btn-primary btn-sm" data-act="pp-pull-now" data-pid="' + pid + '">' + ico('download', 'sm') + ' 拉取入库</button>') +
          (isPulled
            ? '<a class="btn btn-ghost btn-sm" href="../shop/index.html#/p/' + pid + '" target="_blank">前台预览 ↗</a>'
            : '') +
        '</div>' +
        '<button class="btn btn-ghost btn-sm" data-act="close-preview-modal">关闭</button>' +
      '</div>',
      { wide: true }
    );
  }

  function renderWnTestBoxHtml(res) {
    if (!res) return '';
    if (res.loading) {
      return '<div class="wn-test-box">正在发起 HMAC-SHA256 签名请求校验分类树与商品列表…</div>';
    }
    if (res.ok) {
      return '<div class="wn-test-box is-ok"><b>连接成功</b>（耗时 ' + esc(res.latencyMs) + 'ms）· 一级分类 <b>' + esc(res.rootCount) + '</b> 个 · 全部类目节点 <b>' + esc(res.nodeCount) + '</b> 个 · 在售商品 <b>' + money(res.totalProducts || 0) + '</b> 款（分类树已同步）</div>';
    }
    return '<div class="wn-test-box is-err"><b>连接失败：</b>' + esc(res.error || '请检查地址与 App Key / App Secret') + '</div>';
  }

  function openWoniugouSettingsModal() {
    var s = ST.settings || {};
    var secretHint = s.hasAppSecret
      ? ('已保存密钥：' + (s.appSecretPreview || '••••') + '（留空保留原密钥）')
      : '未配置完整 App Key / App Secret 时默认使用样本模式';
    var hasAnyCred = Boolean(s.hasAppKey || s.hasAppSecret || s.hasToken);
    openDrawer(
      '<div class="drawer-hd"><h3>蜗牛购对外接口配置（HMAC-SHA256）</h3><button class="modal-close" data-act="close-modal">×</button></div>' +
      '<div class="drawer-bd stack" style="gap:12px">' +
        '<div class="field">' +
          '<label>API 根地址（apiBase）</label>' +
          '<input class="inp" id="wn_api_base" value="' + esc(s.apiBase || 'https://api.woniugg.com') + '" placeholder="https://api.woniugg.com">' +
          '<div class="wn-env-pills">' +
            '<button type="button" class="btn btn-subtle btn-xs" data-act="wn-fill-env" data-v="prod">线上环境（api.woniugg.com）</button>' +
            '<button type="button" class="btn btn-subtle btn-xs" data-act="wn-fill-env" data-v="test">测试环境（219.145.93.10:8180）</button>' +
          '</div>' +
          '<div class="hint">自动拼接 <code>/api/external/product/categories</code> 与 <code>/api/external/product/list</code>，无需包含路径后缀。</div>' +
        '</div>' +
        '<div class="form-grid-2">' +
          '<div class="field"><label>运行模式</label><select class="sel" id="wn_mode">' +
            '<option value="live"' + (s.mode === 'live' ? ' selected' : '') + '>实时直连（HMAC 签名）</option>' +
            '<option value="sample"' + (s.mode !== 'live' ? ' selected' : '') + '>样本调试</option>' +
          '</select></div>' +
          '<div class="field"><label>CNY → TWD 汇率</label><input class="inp tnum" type="number" step="0.05" id="wn_rate" value="' + esc(s.cnyToTwdRate || 4.4) + '"></div>' +
        '</div>' +
        '<div class="field">' +
          '<label>App Key（请求头 X-App-Key）</label>' +
          '<input class="inp" id="wn_app_key" value="' + esc(s.appKey || '') + '" placeholder="例如 tw_supplier" autocomplete="off">' +
        '</div>' +
        '<div class="field">' +
          '<label>App Secret（HMAC-SHA256 签名密钥）</label>' +
          '<input class="inp" type="password" id="wn_app_secret" placeholder="粘贴 App Secret（留空保留已保存密钥）" autocomplete="new-password">' +
          '<div class="hint">' + esc(secretHint) + '</div>' +
        '</div>' +
        (hasAnyCred ? '<label class="pill-chk" style="width:fit-content"><input type="checkbox" id="wn_clear_creds"><span>清空凭据并切回样本模式</span></label>' : '') +
        '<div id="wn_test_result">' + renderWnTestBoxHtml(ST.wnTestResult) + '</div>' +
        '<div class="confirm-sub">签名算法：<code>HMAC-SHA256(appSecret, appKey + timestamp + nonce)</code>。凭据仅保存在服务端 SQLite（' + esc(ST.dbPath) + '）或 <code>.env</code>（<code>WONIUGOU_APP_KEY</code> / <code>WONIUGOU_APP_SECRET</code>），接口永不明文回显密钥。</div>' +
      '</div>' +
      '<div class="drawer-ft">' +
        '<button class="btn btn-ghost btn-sm" data-act="wn-test-conn">' + ico('plug', 'sm') + ' 测试连接</button>' +
        '<div style="display:flex;gap:8px">' +
          '<button class="btn btn-ghost btn-sm" data-act="close-modal">取消</button>' +
          '<button class="btn btn-primary btn-sm" data-act="wn-save-settings">保存配置</button>' +
        '</div>' +
      '</div>',
      { narrow: true }
    );
  }

  function openSyncLogsModal(tab) {
    var curTab = tab || 'sync';
    openDrawer(
      '<div class="drawer-hd"><h3>同步与上下架日志</h3><button class="modal-close" data-act="close-modal">×</button></div>' +
      '<div class="drawer-bd stack" style="gap:10px">' +
        '<div class="seg-group" style="width:fit-content">' +
          '<button type="button" class="seg-btn' + (curTab === 'sync' ? ' on' : '') + '" data-act="wn-logs-tab" data-v="sync">入库同步日志</button>' +
          '<button type="button" class="seg-btn' + (curTab === 'updown' ? ' on' : '') + '" data-act="wn-logs-tab" data-v="updown">上下架记录</button>' +
        '</div>' +
        '<div id="wn_logs_body"><div class="pg-m" style="padding:20px;text-align:center">加载中…</div></div>' +
      '</div>' +
      '<div class="drawer-ft"><span></span><button class="btn btn-ghost btn-sm" data-act="close-modal">关闭</button></div>',
      { wide: true }
    );
    if (!HAS_API) {
      var offEl = document.getElementById('wn_logs_body');
      if (offEl) offEl.innerHTML = '<div class="pg-m" style="padding:24px;text-align:center">离线模式无 SQLite 日志，请运行 npm start 启动本地服务</div>';
      return;
    }
    if (curTab === 'updown') {
      API.getUpDownLogs().then(function (res) {
        var el = document.getElementById('wn_logs_body');
        if (!el) return;
        var rows = (res && Array.isArray(res.content)) ? res.content : [];
        var noteTxt = (res && (res.notice || res.note)) || '';
        el.innerHTML = '<div class="pg-m" style="margin-bottom:6px">' + (res.mode === 'live' ? '实时接口' : '样本模式') + (noteTxt ? ' · ' + esc(noteTxt) : '') + '</div>' +
          (rows.length
            ? '<table class="wn-log-tbl"><thead><tr><th>时间</th><th>商品 ID</th><th>动作 / 备注</th></tr></thead><tbody>' +
                rows.map(function (r) {
                  return '<tr><td class="tnum">' + esc(r.createdAt || r.created_at || r.time || '') + '</td><td class="tnum">#' + esc(r.productId || r.id || '') + '</td><td>' + esc([r.action, r.reason, r.operator ? '(' + r.operator + ')' : ''].filter(Boolean).join(' · ') || r.message || JSON.stringify(r)) + '</td></tr>';
                }).join('') +
              '</tbody></table>'
            : '<div class="pg-m" style="padding:24px;text-align:center">暂无上下架记录</div>');
      }).catch(function (err) {
        var el = document.getElementById('wn_logs_body');
        if (el) el.innerHTML = '<div style="padding:20px;color:var(--danger)">加载失败：' + esc(err.message) + '</div>';
      });
    } else {
      API.getSyncLogs().then(function (res) {
        var el = document.getElementById('wn_logs_body');
        if (!el) return;
        var rows = (res && Array.isArray(res.logs)) ? res.logs : [];
        el.innerHTML = rows.length
          ? '<table class="wn-log-tbl"><thead><tr><th>时间</th><th>操作</th><th>模式</th><th>目标</th><th>数量</th><th>状态</th><th>说明</th></tr></thead><tbody>' +
              rows.map(function (r) {
                var stCls = r.status === 'ok' ? 'tag-ok' : (r.status === 'partial' ? 'tag-warn' : 'tag-gray');
                return '<tr><td class="tnum" style="white-space:nowrap">' + esc((r.createdAt || r.created_at || '').slice(0, 19).replace('T', ' ')) + '</td>' +
                  '<td style="white-space:nowrap"><b>' + esc(r.action) + '</b></td>' +
                  '<td><span class="tag ' + (r.mode === 'live' ? 'tag-ok' : 'tag-warn') + '">' + esc(r.mode) + '</span></td>' +
                  '<td>' + esc(r.target || '-') + '</td>' +
                  '<td class="tnum">' + esc(r.count) + '</td>' +
                  '<td><span class="tag ' + stCls + '">' + esc(r.status) + '</span></td>' +
                  '<td>' + esc(r.detail || '') + '</td></tr>';
              }).join('') +
            '</tbody></table>'
          : '<div class="pg-m" style="padding:24px;text-align:center">暂无同步记录</div>';
      }).catch(function (err) {
        var el = document.getElementById('wn_logs_body');
        if (el) el.innerHTML = '<div style="padding:20px;color:var(--danger)">加载失败：' + esc(err.message) + '</div>';
      });
    }
  }

  function openProductPicker(slotIdx, kw) {
    var slot = ST.bundle.slots[slotIdx];
    if (!slot) return;
    var q = (kw || '').trim().toLowerCase();
    var list = D.products.filter(function (p) {
      if (!q) return true;
      return String(p.id).indexOf(q) > -1 || p.title.toLowerCase().indexOf(q) > -1 || catOf(p.id).indexOf(q) > -1;
    });
    openDrawer(
      '<div class="drawer-hd"><h3>为槽位「' + esc(slot.name) + '」添加商品</h3><button class="modal-close" data-act="close-modal">×</button></div>' +
      '<div class="drawer-bd stack" style="gap:10px">' +
        '<input class="inp" id="pk_kw" placeholder="搜索 ID / 名称 / 类目…" value="' + esc(kw || '') + '" data-pk-slot="' + slotIdx + '">' +
        '<div class="pick-list">' +
          list.map(function (p) {
            var has = slot.pool.indexOf(p.id) > -1;
            return '<div class="pick-row"><img src="' + esc(prodImg(p)) + '" alt="">' +
              '<div class="pr-info"><div class="pr-t">' + esc(p.title) + '</div><div class="pr-s tnum">#' + p.id + ' · ' + esc(catOf(p.id)) + ' · NT$' + money(listPrice(p)) + '</div></div>' +
              (has
                ? '<button class="btn btn-ok-soft btn-xs" data-act="pk-toggle" data-slot="' + slotIdx + '" data-pid="' + p.id + '">已加入</button>'
                : '<button class="btn btn-primary btn-xs" data-act="pk-toggle" data-slot="' + slotIdx + '" data-pid="' + p.id + '">+ 加入</button>') +
            '</div>';
          }).join('') +
        '</div>' +
      '</div>' +
      '<div class="drawer-ft"><span></span><button class="btn btn-primary btn-sm" data-act="close-modal">完成</button></div>',
      { narrow: false }
    );
  }

  function openAddLookModal() {
    var apparels = D.products.filter(function (p) { return catOf(p.id) === '服裝'; });
    var shoes = D.products.filter(function (p) { return catOf(p.id) === '運動鞋'; });
    openDrawer(
      '<div class="drawer-hd"><h3>新增组合上身图</h3><button class="modal-close" data-act="close-modal">×</button></div>' +
      '<div class="drawer-bd stack" style="gap:12px">' +
        '<div class="field"><label>主服装</label><select class="sel" id="ml_p1">' + apparels.map(function (p) { return '<option value="' + p.id + '">#' + p.id + ' · ' + esc(p.title) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label>搭配外套</label><select class="sel" id="ml_p2">' + apparels.map(function (p, i) { return '<option value="' + p.id + '"' + (i === 1 ? ' selected' : '') + '>#' + p.id + ' · ' + esc(p.title) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label>搭配运动鞋</label><select class="sel" id="ml_p3">' + shoes.map(function (p) { return '<option value="' + p.id + '">#' + p.id + ' · ' + esc(p.title) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label>图片路径 / URL</label><input class="inp" id="ml_url" value="" placeholder="输入图片路径或 URL（如 /generated/xxx.png）"></div>' +
      '</div>' +
      '<div class="drawer-ft"><span></span><div style="display:flex;gap:8px"><button class="btn btn-ghost btn-sm" data-act="close-modal">取消</button><button class="btn btn-primary btn-sm" data-act="save-add-look">保存映射</button></div></div>',
      { narrow: true }
    );
  }

  function openAddExtLibModal(kw) {
    var k = (kw || '').trim();
    var list = D.products.filter(function (p) {
      var hay = String(p.id) + ' ' + p.title + ' ' + brandOf(p.id) + ' ' + catPathOf(p.id).join(' ');
      return matchMultiIdsOrText([p.id], hay, k);
    });
    openDrawer(
      '<div class="drawer-hd"><h3>添加到扩展搭配库 <span class="tag tag-gray tnum">' + ST.extLibPids.length + ' 款</span></h3><button class="modal-close" data-act="close-modal">×</button></div>' +
      '<div class="drawer-bd stack" style="gap:10px">' +
        '<input class="inp" id="ext_m_kw" placeholder="搜索商品ID / 名称 / 品类…" value="' + esc(k) + '">' +
        '<div class="pick-list">' +
          list.map(function (p) {
            var inExt = ST.extLibPids.indexOf(p.id) > -1;
            var path = catPathOf(p.id);
            return '<div class="pick-item">' +
              '<img src="' + esc(prodImg(p)) + '" alt="">' +
              '<div class="pi-m">' +
                '<div class="pi-t">' + esc(p.title) + '</div>' +
                '<div class="pi-s tnum">#' + p.id + ' · ' + esc(path.join(' / ')) + ' · NT$' + money(p.minPrice || listPrice(p)) + '</div>' +
              '</div>' +
              (inExt
                ? '<button class="btn btn-ok-soft btn-xs" data-act="ext-modal-toggle" data-pid="' + p.id + '">已加入</button>'
                : '<button class="btn btn-primary btn-xs" data-act="ext-modal-toggle" data-pid="' + p.id + '">+ 加入</button>') +
            '</div>';
          }).join('') +
        '</div>' +
      '</div>' +
      '<div class="drawer-ft"><span></span><button class="btn btn-primary btn-sm" data-act="close-modal">完成</button></div>',
      { narrow: false }
    );
  }

  function setTopMenuOpen(open) {
    ST.topMenuOpen = !!open;
    var wrap = document.getElementById('adm-top-menu-wrap');
    if (wrap) {
      wrap.classList.toggle('is-open', ST.topMenuOpen);
      var trig = wrap.querySelector('[data-act="toggle-top-menu"]');
      if (trig) trig.setAttribute('aria-expanded', ST.topMenuOpen ? 'true' : 'false');
    }
  }

  /* ---------- 事件委派 ---------- */
  document.addEventListener('click', function (e) {
    if (ST.topMenuOpen) {
      var inTopMenu = e.target.closest('#adm-top-menu-wrap');
      var closeLink = e.target.closest('[data-close-top-menu]');
      if (!inTopMenu || closeLink) {
        setTopMenuOpen(false);
      }
    }
    var el = e.target.closest('[data-act]');
    if (!el) return;
    var act = el.getAttribute('data-act');
    if (act === 'toggle-top-menu') {
      setTopMenuOpen(!ST.topMenuOpen);
      return;
    }
    if (ST.topMenuOpen) {
      setTopMenuOpen(false);
    }
    var v = el.getAttribute('data-v');
    var sIdx = +el.getAttribute('data-slot');
    var pid = +el.getAttribute('data-pid');
    var recId = el.getAttribute('data-id');

    switch (act) {
      case 'nav-bundles':
        ST.nav = 'bundles';
        ST.auditTab = el.getAttribute('data-audit') || 'approved';
        ST.view = 'list';
        ST.editingId = null;
        ST.bundleChecked = {};
        ST.lastCheckedBundleId = null;
        render();
        if (HAS_API) refreshPairedSetsFromServer();
        window.scrollTo(0, 0);
        break;
      case 'nav-todo':
        ST.nav = 'todo';
        ST.todoTab = 'main';
        render();
        if (HAS_API) fetchTodoProductsPage(!ST.todoProdPage.loaded, false);
        window.scrollTo(0, 0);
        break;
      case 'switch-todo-tab':
        ST.todoTab = 'main';
        render();
        if (HAS_API) fetchTodoProductsPage(!ST.todoProdPage.loaded, false);
        break;
      case 'ext-toggle':
        var nextExt;
        if (ST.extLibPids.indexOf(pid) > -1) {
          ST.extLibPids = ST.extLibPids.filter(function (x) { return x !== pid; });
          nextExt = false;
          toast('已从搭配扩展库移出 #' + pid);
        } else {
          ST.extLibPids.push(pid);
          nextExt = true;
          toast('已加入搭配扩展库 #' + pid);
        }
        setExtLibApi(pid, nextExt);
        render();
        if (document.getElementById('pp_main_img')) openProductPreviewModal(pid);
        break;
      case 'ext-remove':
        ST.extLibPids = ST.extLibPids.filter(function (x) { return x !== pid; });
        setExtLibApi(pid, false);
        render();
        toast('已从搭配扩展库移出 #' + pid);
        break;
      case 'open-add-ext-modal':
        openAddExtLibModal('');
        break;
      case 'ext-modal-toggle':
        var mNextExt;
        if (ST.extLibPids.indexOf(pid) > -1) {
          ST.extLibPids = ST.extLibPids.filter(function (x) { return x !== pid; });
          mNextExt = false;
        } else {
          ST.extLibPids.push(pid);
          mNextExt = true;
        }
        setExtLibApi(pid, mNextExt);
        var ekEl = document.getElementById('ext_m_kw');
        var curEk = ekEl ? ekEl.value : '';
        render();
        openAddExtLibModal(curEk);
        break;
      case 'preview-product':
        openProductPreviewModal(pid);
        break;
      case 'pp-thumb':
        var tUrl = el.getAttribute('data-url');
        var mainImg = document.getElementById('pp_main_img');
        if (mainImg && tUrl) mainImg.src = tUrl;
        Array.prototype.slice.call(document.querySelectorAll('.pp-thumb')).forEach(function (b) {
          b.classList.toggle('on', b === el);
        });
        break;
      case 'pp-sku':
        var sUrl = el.getAttribute('data-url');
        var sPr = +el.getAttribute('data-price');
        var sInv = el.getAttribute('data-inv');
        var sBc = el.getAttribute('data-barcode') || '';
        var mainImg2 = document.getElementById('pp_main_img');
        if (mainImg2 && sUrl) mainImg2.src = sUrl;
        var prEl = document.getElementById('pp_price');
        if (prEl && sPr) prEl.textContent = 'NT$' + money(sPr);
        var stEl = document.getElementById('pp_stock_tag');
        if (stEl && sInv !== null) stEl.textContent = '库存 ' + sInv + ' 件';
        var bcEl = document.getElementById('pp_sku_barcode');
        if (bcEl) bcEl.textContent = sBc ? ('当前 SKU 条码：' + sBc) : '';
        Array.prototype.slice.call(document.querySelectorAll('.pp-sku')).forEach(function (b) {
          b.classList.toggle('on', b === el);
        });
        Array.prototype.slice.call(document.querySelectorAll('.pp-thumb')).forEach(function (b) {
          b.classList.toggle('on', b.getAttribute('data-url') === sUrl);
        });
        break;
      case 'pp-pull-now':
        pullSnailItems([pid], function () {
          if (document.getElementById('pp_main_img')) openProductPreviewModal(pid);
        });
        break;
      case 'wn-open-settings':
        ST.wnTestResult = null;
        openWoniugouSettingsModal();
        break;
      case 'wn-fill-env':
        var baseInp = document.getElementById('wn_api_base');
        if (baseInp) {
          var targetUrl = v === 'test'
            ? ((ST.settings && ST.settings.testApiBase) || 'http://219.145.93.10:8180')
            : ((ST.settings && ST.settings.defaultApiBase) || 'https://api.woniugg.com');
          baseInp.value = targetUrl;
          toast('已填入' + (v === 'test' ? '测试环境' : '线上环境') + '地址：' + targetUrl);
        }
        break;
      case 'wn-test-conn':
        if (!HAS_API) { toast('离线模式无法测试连接，请运行 npm start 启动本地服务'); break; }
        var tBase = (document.getElementById('wn_api_base') ? document.getElementById('wn_api_base').value : '').trim();
        var tKey = (document.getElementById('wn_app_key') ? document.getElementById('wn_app_key').value : '').trim();
        var tSec = (document.getElementById('wn_app_secret') ? document.getElementById('wn_app_secret').value : '').trim();
        ST.wnTestResult = { loading: true };
        var resBox = document.getElementById('wn_test_result');
        if (resBox) resBox.innerHTML = renderWnTestBoxHtml(ST.wnTestResult);
        API.testWoniugouConfig({ apiBase: tBase, appKey: tKey, appSecret: tSec, syncCategories: true }).then(function (res) {
          ST.wnTestResult = res || { ok: false, error: '返回为空' };
          if (res && res.dictionaries) ST.dictionaries = res.dictionaries;
          if (res && res.syncedAt) ST.dictSyncedAt = res.syncedAt;
          var box2 = document.getElementById('wn_test_result');
          if (box2) box2.innerHTML = renderWnTestBoxHtml(ST.wnTestResult);
          if (res && res.ok) {
            toast('连接成功：' + res.rootCount + ' 个一级分类 · ' + res.nodeCount + ' 个节点 · 在售 ' + money(res.totalProducts || 0) + ' 款');
          } else {
            toast('连接失败：' + ((res && res.error) || '请检查配置'));
          }
        }).catch(function (err) {
          ST.wnTestResult = { ok: false, error: (err && err.message) || '请求失败' };
          var box3 = document.getElementById('wn_test_result');
          if (box3) box3.innerHTML = renderWnTestBoxHtml(ST.wnTestResult);
          apiFailToast('测试蜗牛购接口', err);
        });
        break;
      case 'wn-save-settings':
        if (!HAS_API) { toast('离线模式无法保存配置，请运行 npm start 启动本地服务'); break; }
        var sBase = (document.getElementById('wn_api_base').value || '').trim();
        var sMode = document.getElementById('wn_mode').value;
        var sRate = Number(document.getElementById('wn_rate').value) || 4.4;
        var sAppKey = (document.getElementById('wn_app_key') ? document.getElementById('wn_app_key').value : '').trim();
        var sAppSecret = (document.getElementById('wn_app_secret') ? document.getElementById('wn_app_secret').value : '').trim();
        var clrEl = document.getElementById('wn_clear_creds');
        var payloadCfg = { apiBase: sBase, mode: sMode, cnyToTwdRate: sRate };
        if (clrEl && clrEl.checked) {
          payloadCfg.clearCredentials = true;
          payloadCfg.mode = 'sample';
        } else {
          payloadCfg.appKey = sAppKey;
          if (sAppSecret) payloadCfg.appSecret = sAppSecret;
        }
        API.saveSettings(payloadCfg).then(function (res) {
          if (res && res.settings) ST.settings = res.settings;
          ST.wnTestResult = null;
          closeModal();
          if (ST.settings.mode === 'live') {
            API.syncDictionaries().then(function (dRes) {
              if (dRes && dRes.dictionaries) ST.dictionaries = dRes.dictionaries;
              if (dRes && dRes.syncedAt) ST.dictSyncedAt = dRes.syncedAt;
              refreshWoniugouCatalog(true, true);
            }).catch(function () {
              refreshWoniugouCatalog(true, true);
            });
          } else {
            refreshWoniugouCatalog(true, true);
          }
          render();
          toast('配置已保存到 SQLite（当前模式：' + (ST.settings.mode === 'live' ? '实时直连 HMAC' : '样本调试') + '）');
        }).catch(function (err) {
          apiFailToast('保存接口配置', err);
        });
        break;
      case 'wn-sync-dicts':
        if (!HAS_API) { toast('离线模式无法同步分类树'); break; }
        toast('正在同步蜗牛购 ERP 分类树...');
        API.syncDictionaries().then(function (res) {
          if (res && res.dictionaries) ST.dictionaries = res.dictionaries;
          if (res && res.syncedAt) ST.dictSyncedAt = res.syncedAt;
          render();
          var rCnt = res.rootCount != null ? res.rootCount : ((res.counts && res.counts.category_tree) || 0);
          var nCnt = res.nodeCount != null ? res.nodeCount : countCategoryNodes((res.dictionaries && res.dictionaries.category_tree) || []);
          toast('分类树已同步：一级分类 ' + rCnt + ' 个 · 全部类目节点 ' + nCnt + ' 个');
        }).catch(function (err) {
          apiFailToast('同步分类树', err);
        });
        break;
      case 'wn-open-logs':
        openSyncLogsModal('sync');
        break;
      case 'wn-logs-tab':
        openSyncLogsModal(v === 'updown' ? 'updown' : 'sync');
        break;
      case 'wn-pull-by-id':
        var rawIds = (document.getElementById('wn_pull_id_inp') ? document.getElementById('wn_pull_id_inp').value : '').trim();
        var parsedIds = rawIds.split(/[\s,，;；]+/).map(function (x) { return parseInt(x, 10); }).filter(Boolean);
        if (!parsedIds.length) { toast('请输入至少一个蜗牛购商品 ID（例如 429662,429661）'); break; }
        pullSnailItems(parsedIds, function (okCnt) {
          if (okCnt > 0) {
            var inp = document.getElementById('wn_pull_id_inp');
            if (inp) inp.value = '';
          }
        });
        break;
      case 'wn-open-sync-all':
        openWnSyncAllModal();
        break;
      case 'wn-sync-start':
        var maxPgEl = document.getElementById('wn_sync_max_pages');
        var syncMaxPages = maxPgEl ? (parseInt(maxPgEl.value, 10) || 0) : 0;
        var scopeInfo = buildCurrentSnailScopeQuery();
        closeModal();
        if (HAS_API) {
          var syncBody = Object.assign({}, scopeInfo.query, {
            scopeLabel: scopeInfo.scopeLabel,
            addToExt: false,
            maxPages: syncMaxPages
          });
          API.startWoniugouSync(syncBody).then(function (res) {
            if (res && res.job) ST.wnSyncJob = res.job;
            startWnSyncPolling();
            render();
            toast('已启动后台同步：' + scopeInfo.scopeLabel + '（100 条/页事务入库）');
          }).catch(function (err) {
            apiFailToast('启动后台同步', err);
          });
        } else {
          var offAllIds = SNAIL_MALL_CATALOG.map(function (x) { return x.id; });
          var offTotal = offAllIds.length;
          ST.wnSyncJob = {
            id: 'offline_' + Date.now(),
            status: 'running',
            mode: 'sample',
            scopeLabel: scopeInfo.scopeLabel,
            addToExt: syncAddExt,
            totalRemote: offTotal,
            targetTotal: offTotal,
            totalPages: 1,
            currentPage: 1,
            savedCount: Math.max(1, Math.floor(offTotal / 2)),
            failedPages: 0,
            lastError: ''
          };
          render();
          toast('离线演示：正在同步 ' + scopeInfo.scopeLabel + '…');
          if (window.__offWnSyncTimer) clearTimeout(window.__offWnSyncTimer);
          window.__offWnSyncTimer = setTimeout(function () {
            window.__offWnSyncTimer = null;
            if (!ST.wnSyncJob || ST.wnSyncJob.status !== 'running') return;
            var unpulledOff = offAllIds.filter(function (id) { return !isSnailPulled(id); });
            if (unpulledOff.length) pullSnailItems(unpulledOff);
            ST.snailLastSync = nowTimeLabel();
            ST.wnSyncJob = Object.assign({}, ST.wnSyncJob, {
              status: 'completed',
              savedCount: offTotal,
              currentPage: 1,
              totalPages: 1
            });
            render();
            toast('离线演示同步完成：已同步 ' + offTotal + ' 款商品到本地商品库');
          }, 350);
        }
        break;
      case 'wn-sync-cancel':
        if (HAS_API) {
          API.cancelWoniugouSync().then(function (res) {
            if (res && res.job) ST.wnSyncJob = res.job;
            render();
            toast('已发送停止同步请求，当前页写入完成后自动停止');
          }).catch(function (err) {
            apiFailToast('停止同步', err);
          });
        } else {
          if (window.__offWnSyncTimer) { clearTimeout(window.__offWnSyncTimer); window.__offWnSyncTimer = null; }
          if (ST.wnSyncJob) ST.wnSyncJob.status = 'cancelled';
          render();
          toast('已停止同步');
        }
        break;
      case 'wn-sync-dismiss':
        ST.wnSyncJob = null;
        render();
        break;
      case 'snail-page':
        var nextPg = Math.max(1, parseInt(v, 10) || 1);
        ST.snailFilter.page = nextPg;
        ST.snailFilter.checked = {};
        refreshWoniugouCatalog(true, false);
        window.scrollTo(0, 0);
        break;
      case 'local-prod-page':
        ST.prodFilter.page = Math.max(1, parseInt(v, 10) || 1);
        if (HAS_API) fetchLocalProductsPage(false, false);
        else render();
        window.scrollTo(0, 0);
        break;
      case 'todo-prod-page':
        ST.todoFilter.page = Math.max(1, parseInt(v, 10) || 1);
        ST.todoFilter.checked = {};
        if (HAS_API) fetchTodoProductsPage(false, false);
        else render();
        window.scrollTo(0, 0);
        break;
      case 'ext-prod-page':
        ST.extFilter.page = Math.max(1, parseInt(v, 10) || 1);
        if (HAS_API) fetchExtProductsPage(false, false);
        else render();
        window.scrollTo(0, 0);
        break;
      case 'nav-products':
        ST.nav = 'products';
        ST.rawMenuOpen = true;
        ST.prodTab = el.getAttribute('data-prodtab') || ST.prodTab || 'snail';
        render();
        if (HAS_API) {
          if (ST.prodTab === 'local') fetchLocalProductsPage(!ST.localProdPage.loaded, false);
          else refreshWoniugouCatalog(true);
        }
        window.scrollTo(0, 0);
        break;
      case 'switch-prod-tab':
        ST.prodTab = v === 'local' ? 'local' : 'snail';
        render();
        if (HAS_API) {
          if (ST.prodTab === 'local') fetchLocalProductsPage(!ST.localProdPage.loaded, false);
          else refreshWoniugouCatalog(true);
        }
        break;
      case 'snail-refresh':
        refreshWoniugouCatalog(false);
        break;
      case 'snail-pull-one':
        if (ST.snailFilter.checked) delete ST.snailFilter.checked[pid];
        pullSnailItems([pid]);
        if (!HAS_API) render();
        break;
      case 'snail-pull-selected':
        var curSnail = filteredSnailProducts().filter(function (x) { return !isSnailPulled(x.id); });
        var sChkMap = ST.snailFilter.checked || {};
        var selSnailIds = curSnail.filter(function (x) { return !!sChkMap[x.id]; }).map(function (x) { return x.id; });
        var targetIds = selSnailIds.length ? selSnailIds : curSnail.map(function (x) { return x.id; });
        if (!targetIds.length) { toast('当前筛选列表没有待拉取的单品'); break; }
        ST.snailFilter.checked = {};
        pullSnailItems(targetIds);
        if (!HAS_API) { ST.snailLastSync = nowTimeLabel(); render(); }
        break;
      case 'snail-pull-all':
        var allUnpulled = SNAIL_MALL_CATALOG.filter(function (x) { return !isSnailPulled(x.id); }).map(function (x) { return x.id; });
        if (!allUnpulled.length) { toast('蜗牛购当前列表单品均已拉取完毕'); break; }
        ST.snailFilter.checked = {};
        pullSnailItems(allUnpulled);
        if (!HAS_API) { ST.snailLastSync = nowTimeLabel(); render(); }
        break;
      case 'snail-remove-local':
        var rmProd = PM[pid];
        var rmPairsCnt = countPairedSetsReferencingPids([pid]);
        openConfirmModal({
          title: '删除商品及关联搭配',
          message: '确定将商品 #' + pid + (rmProd ? '「' + rmProd.title + '」' : '') + ' 删除吗？',
          detail: rmPairsCnt > 0
            ? '删除后将同步级联删除关联该商品的 ' + rmPairsCnt + ' 套搭配方案，并清理前台购物车中的相关引用。'
            : '删除后如有关联搭配方案也将一并删除，操作不可撤销。',
          confirmText: '确认删除',
          danger: true,
          onConfirm: function () {
            if (HAS_API) {
              API.deleteProduct(pid).then(function (res) {
                applyProductDeletionResult(res, [pid]);
                if (ST.nav === 'products' && ST.prodTab === 'local') fetchLocalProductsPage(false, true);
                else render();
                var delP = Number(res && res.deletedPairedSetCount) || 0;
                toast('已删除商品 #' + pid + (delP > 0 ? '，并同步清理 ' + delP + ' 套关联搭配' : ''));
              }).catch(function (err) {
                apiFailToast('删除商品', err);
              });
            } else {
              applyProductDeletionResult({ deletedProductIds: [pid] }, [pid]);
              saveSnailPulled();
              saveExtLibPids();
              savePairedSets();
              render();
              toast('已删除商品 #' + pid + (rmPairsCnt > 0 ? ' 及 ' + rmPairsCnt + ' 套关联搭配' : ''));
            }
          }
        });
        break;
      case 'local-clear-chk':
        if (ST.prodFilter) ST.prodFilter.checked = {};
        ST.lastCheckedLocalPid = null;
        render();
        break;
      case 'local-bulk-delete':
        var chkObj = (ST.prodFilter && ST.prodFilter.checked) || {};
        var selDelIds = Object.keys(chkObj).filter(function (k) { return chkObj[k]; }).map(Number).filter(function (n) { return n > 0; });
        if (!selDelIds.length) { toast('请先勾选需要删除的商品'); break; }
        var bulkPairCnt = countPairedSetsReferencingPids(selDelIds);
        openConfirmModal({
          title: '批量删除商品及关联搭配',
          message: '确定永久删除已勾选的 ' + selDelIds.length + ' 款商品吗？',
          detail: bulkPairCnt > 0
            ? '将同步级联删除涉及这些商品的 ' + bulkPairCnt + ' 套搭配方案，并清理前台购物车引用，操作不可撤销。'
            : '将同步删除涉及这些商品的所有关联搭配方案与 SKU 数据，操作不可撤销。',
          confirmText: '确认批量删除',
          danger: true,
          onConfirm: function () {
            if (HAS_API) {
              API.bulkDeleteProducts({ mode: 'ids', ids: selDelIds }).then(function (res) {
                applyProductDeletionResult(res, selDelIds);
                if (ST.nav === 'products' && ST.prodTab === 'local') fetchLocalProductsPage(false, true);
                else render();
                toast('已删除 ' + (res.deletedProductCount || selDelIds.length) + ' 款商品，同步删除 ' + (res.deletedPairedSetCount || 0) + ' 套关联搭配');
              }).catch(function (err) {
                apiFailToast('批量删除商品', err);
              });
            } else {
              applyProductDeletionResult({ deletedProductIds: selDelIds }, selDelIds);
              saveSnailPulled();
              saveExtLibPids();
              savePairedSets();
              render();
              toast('离线演示：已删除 ' + selDelIds.length + ' 款商品及 ' + bulkPairCnt + ' 套关联搭配');
            }
          }
        });
        break;
      case 'local-delete-legacy':
        var legCnt = HAS_API && ST.productStats ? (Number(ST.productStats.legacyCount) || 0) : 0;
        openConfirmModal({
          title: '清理历史旧商品及关联搭配',
          message: '确定删除全部 ' + (legCnt > 0 ? legCnt + ' 款' : '') + '旧版历史商品（内置示例/非最新接口拉取）及其关联搭配吗？',
          detail: '通过最新蜗牛购 HMAC 接口拉取的实时商品及仅由新商品组成的搭配方案将完整保留。',
          confirmText: '确认清理',
          danger: true,
          onConfirm: function () {
            if (HAS_API) {
              API.bulkDeleteProducts({ mode: 'legacy' }).then(function (res) {
                applyProductDeletionResult(res);
                if (ST.nav === 'products' && ST.prodTab === 'local') fetchLocalProductsPage(false, true);
                else render();
                toast('已清理历史商品 ' + (res.deletedProductCount || 0) + ' 款，关联搭配 ' + (res.deletedPairedSetCount || 0) + ' 套');
              }).catch(function (err) {
                apiFailToast('清理旧商品', err);
              });
            }
          }
        });
        break;
      case 'local-delete-all':
        var allProdCnt = localProductTotalCount();
        var allPairCnt = (ST.pairedSets || []).length;
        openConfirmModal({
          title: '清空全部本地商品与搭配',
          message: '确定清空当前全部 ' + money(allProdCnt) + ' 款商品及 ' + money(allPairCnt) + ' 套搭配方案吗？',
          detail: '此操作会永久删除本地全部商品、SKU、搭配方案及购物车中的关联记录，但保留管理员账号、模特档案与 API 配置。清空后需重新从蜗牛购同步商品。',
          confirmText: '确认全部清空',
          danger: true,
          onConfirm: function () {
            if (HAS_API) {
              API.bulkDeleteProducts({ mode: 'all' }).then(function (res) {
                applyProductDeletionResult(res);
                if (ST.nav === 'products' && ST.prodTab === 'local') fetchLocalProductsPage(false, true);
                else render();
                toast('已清空全部 ' + (res.deletedProductCount || 0) + ' 款商品及 ' + (res.deletedPairedSetCount || 0) + ' 套搭配方案');
              }).catch(function (err) {
                apiFailToast('清空商品与搭配', err);
              });
            } else {
              var allIds = D.products.map(function (p) { return p.id; });
              applyProductDeletionResult({ mode: 'all', deletedProductIds: allIds }, allIds);
              saveSnailPulled();
              saveExtLibPids();
              savePairedSets();
              render();
              toast('离线演示：已清空全部商品与搭配');
            }
          }
        });
        break;
      case 'nav-models':
        ST.nav = 'models';
        render();
        window.scrollTo(0, 0);
        break;
      case 'nav-orders':
        ST.nav = 'orders';
        render();
        fetchOrdersAndAnalytics(false);
        window.scrollTo(0, 0);
        break;
      case 'refresh-orders':
        fetchOrdersAndAnalytics(false);
        break;
      case 'view-order-detail':
        openOrderDetailModal(el.getAttribute('data-ord') || '');
        break;
      case 'toggle-model-filters':
        ST.modelFiltersExpanded = !ST.modelFiltersExpanded;
        render();
        break;
      case 'admin-logout':
        if (HAS_API) {
          API.logout().then(function () {
            window.location.reload();
          }).catch(function () {
            window.location.reload();
          });
        }
        break;
      case 'toggle-raw-menu':
        if (ST.sidebarCollapsed || (ST.nav !== 'raw' && ST.nav !== 'products')) {
          ST.nav = 'raw';
          ST.rawMenuOpen = true;
          if (RAW) {
            var initCat = RAW.getActiveCategory();
            RAW.selectCategory(initCat === 'products' ? 'orders' : initCat, false);
          } else render();
          window.scrollTo(0, 0);
        } else {
          ST.rawMenuOpen = !ST.rawMenuOpen;
          render();
        }
        break;
      case 'nav-raw-cat': {
        var reqRawCat = el.getAttribute('data-rawcat') || (RAW ? RAW.getActiveCategory() : 'orders');
        if (reqRawCat === 'products') {
          ST.nav = 'products';
          ST.rawMenuOpen = true;
          render();
          if (HAS_API) {
            if (ST.prodTab === 'local') fetchLocalProductsPage(!ST.localProdPage.loaded, false);
            else refreshWoniugouCatalog(true);
          }
          window.scrollTo(0, 0);
          break;
        }
        ST.nav = 'raw';
        ST.rawMenuOpen = true;
        if (RAW) RAW.selectCategory(reqRawCat, false);
        else render();
        window.scrollTo(0, 0);
        break;
      }
      case 'toggle-snailpro-menu':
        if (ST.sidebarCollapsed || (ST.nav !== 'gght-reco' && ST.nav !== 'product-test' && ST.nav !== 'ad-automation')) {
          ST.nav = GGHT ? 'gght-reco' : (PTEST ? 'product-test' : 'ad-automation');
          ST.snailProMenuOpen = true;
          render();
          if (ST.nav === 'gght-reco' && GGHT) GGHT.fetchList({ silentRender: false });
          else if (ST.nav === 'product-test' && PTEST) PTEST.fetchSets({ silentRender: false });
          else if (ST.nav === 'ad-automation' && ADAUTO) ADAUTO.fetchBootstrap({ silentRender: false });
          window.scrollTo(0, 0);
        } else {
          ST.snailProMenuOpen = !ST.snailProMenuOpen;
          render();
        }
        break;
      case 'nav-gght-reco':
        ST.nav = 'gght-reco';
        ST.snailProMenuOpen = true;
        render();
        if (GGHT) GGHT.fetchList({ silentRender: false });
        window.scrollTo(0, 0);
        break;
      case 'nav-nanobot':
        ST.nav = 'nanobot';
        render();
        if (NB) NB.fetchStatus({ silentRender: false });
        window.scrollTo(0, 0);
        break;
      case 'nav-product-test':
        ST.nav = 'product-test';
        ST.snailProMenuOpen = true;
        render();
        if (PTEST) PTEST.fetchSets({ silentRender: false });
        window.scrollTo(0, 0);
        break;
      case 'nav-ad-automation':
        ST.nav = 'ad-automation';
        ST.snailProMenuOpen = true;
        render();
        if (ADAUTO) ADAUTO.fetchBootstrap({ silentRender: false });
        window.scrollTo(0, 0);
        break;
      case 'nav-ad-alerts':
        ST.nav = 'ad-automation';
        ST.snailProMenuOpen = true;
        if (ADAUTO && typeof ADAUTO.openGlobalAlertsModal === 'function') {
          ADAUTO.openGlobalAlertsModal();
        } else {
          render();
        }
        window.scrollTo(0, 0);
        break;
      case 'toggle-sys-menu':
        if (ST.sidebarCollapsed || ST.nav !== 'system') {
          ST.nav = 'system';
          ST.sysMenuOpen = true;
          render();
          if (HAS_API) {
            if (ST.sysTab !== 'api') fetchAdminUsers(true);
            else {
              API.getAiConfig().then(function (res) { if (res && res.aiConfig) { ST.aiConfig = res.aiConfig; render(); } }).catch(function () {});
              API.getSettings().then(function (res) { if (res && res.apiBase) { ST.settings = res; render(); } }).catch(function () {});
              fetchOpenApiConfig(true);
            }
          }
          window.scrollTo(0, 0);
        } else {
          ST.sysMenuOpen = !ST.sysMenuOpen;
          render();
        }
        break;
      case 'nav-system':
        var reqSysTab = el.getAttribute('data-systab') || ST.sysTab || 'users';
        var reqApiSub = el.getAttribute('data-apisub') || '';
        ST.nav = 'system';
        ST.sysTab = reqSysTab === 'api' ? 'api' : 'users';
        ST.sysMenuOpen = true;
        if (reqApiSub === 'ai' || reqApiSub === 'woniugou' || reqApiSub === 'open_api') ST.sysApiSub = reqApiSub;
        render();
        if (HAS_API) {
          if (ST.sysTab === 'api') {
            API.getAiConfig().then(function (res) { if (res && res.aiConfig) { ST.aiConfig = res.aiConfig; render(); } }).catch(function () {});
            API.getSettings().then(function (res) { if (res && res.apiBase) { ST.settings = res; render(); } }).catch(function () {});
            fetchOpenApiConfig(true);
          } else {
            fetchAdminUsers(true);
          }
        }
        window.scrollTo(0, 0);
        break;
      case 'switch-sys-tab':
        if (ST.sysTab === 'api' && ST.sysApiSub === 'ai') syncAiFormToState();
        ST.sysTab = v === 'api' ? 'api' : 'users';
        render();
        if (HAS_API) {
          if (ST.sysTab === 'api') {
            API.getAiConfig().then(function (res) { if (res && res.aiConfig) { ST.aiConfig = res.aiConfig; render(); } }).catch(function () {});
            API.getSettings().then(function (res) { if (res && res.apiBase) { ST.settings = res; render(); } }).catch(function () {});
            fetchOpenApiConfig(true);
          } else {
            fetchAdminUsers(true);
          }
        }
        break;
      case 'switch-sys-api':
        if (ST.sysApiSub === 'ai') syncAiFormToState();
        ST.sysApiSub = (v === 'woniugou' || v === 'open_api') ? v : 'ai';
        render();
        if (HAS_API && ST.sysApiSub === 'open_api') fetchOpenApiConfig(true);
        if (HAS_API && ST.sysApiSub === 'ai') {
          API.getEmbeddingIndexStatus().then(function (res) {
            if (!res) return;
            if (res.stats) ST.styleProfileStats = res.stats;
            if (res.job !== undefined) ST.embJob = res.job;
            if (ST.embJob && ST.embJob.status === 'running') startEmbJobPolling();
            if (ST.nav === 'system' && ST.sysApiSub === 'ai') render();
          }).catch(function () {});
        }
        break;
      case 'oapi-save-config':
        var oEn = document.getElementById('oapi_enabled') ? !!document.getElementById('oapi_enabled').checked : false;
        var oOnlyWn = document.getElementById('oapi_only_wn') ? !!document.getElementById('oapi_only_wn').checked : false;
        var oKey = (document.getElementById('oapi_app_key') ? document.getElementById('oapi_app_key').value : '').trim();
        var oSec = (document.getElementById('oapi_app_secret') ? document.getElementById('oapi_app_secret').value : '').trim();
        var oBase = (document.getElementById('oapi_public_base') ? document.getElementById('oapi_public_base').value : '').trim();
        if (HAS_API) {
          var oPayload = {
            enabled: oEn,
            onlyWoniugouDefault: oOnlyWn,
            appKey: oKey || 'woniugou_outfit',
            publicBaseUrl: oBase
          };
          if (oSec) oPayload.appSecret = oSec;
          API.saveOpenApiConfig(oPayload).then(function (res) {
            if (res && res.openApiConfig) ST.openApiConfig = Object.assign({}, ST.openApiConfig, res.openApiConfig);
            if (res && res.approvedOutfitCount != null) ST.openApiApprovedCount = Number(res.approvedOutfitCount);
            if (res && res.suggestedBaseUrl) ST.openApiSuggestedBase = String(res.suggestedBaseUrl);
            if (res && res.generatedSecret) ST.openApiNewSecret = String(res.generatedSecret);
            render();
            toast(res && res.generatedSecret
              ? '已保存并自动生成 48 位 App Secret，请及时复制给蜗牛购'
              : ('对外开放接口配置已保存（' + (ST.openApiConfig.ready ? '已启用' : '未启用') + '）'));
          }).catch(function (err) {
            apiFailToast('保存对外开放接口配置', err);
          });
        } else {
          var offGen = (oEn && !ST.openApiConfig.hasAppSecret && !oSec) ? ('demo_' + Date.now().toString(16) + 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4').slice(0, 48) : '';
          var effSec = oSec || offGen;
          ST.openApiConfig = Object.assign({}, ST.openApiConfig, {
            enabled: oEn,
            onlyWoniugouDefault: oOnlyWn,
            appKey: oKey || 'woniugou_outfit',
            hasAppKey: true,
            hasAppSecret: Boolean(ST.openApiConfig.hasAppSecret || effSec),
            appSecretPreview: effSec ? (effSec.slice(0, 4) + '••••' + effSec.slice(-4)) : ST.openApiConfig.appSecretPreview,
            publicBaseUrl: oBase,
            secretUpdatedAt: effSec ? nowTimeLabel() : ST.openApiConfig.secretUpdatedAt,
            ready: Boolean(oEn && (ST.openApiConfig.hasAppSecret || effSec))
          });
          if (offGen) ST.openApiNewSecret = offGen;
          render();
          toast('离线演示：对外开放接口配置已更新');
        }
        break;
      case 'oapi-rotate-secret':
        var hasOldSec = Boolean(ST.openApiConfig && ST.openApiConfig.hasAppSecret);
        var doRotate = function () {
          var curKeyVal = (document.getElementById('oapi_app_key') ? document.getElementById('oapi_app_key').value : '').trim() || (ST.openApiConfig && ST.openApiConfig.appKey) || 'woniugou_outfit';
          var curBaseVal = (document.getElementById('oapi_public_base') ? document.getElementById('oapi_public_base').value : '').trim();
          var curOnlyWn = document.getElementById('oapi_only_wn') ? !!document.getElementById('oapi_only_wn').checked : !!(ST.openApiConfig && ST.openApiConfig.onlyWoniugouDefault);
          if (HAS_API) {
            API.saveOpenApiConfig({
              enabled: true,
              appKey: curKeyVal,
              publicBaseUrl: curBaseVal,
              onlyWoniugouDefault: curOnlyWn,
              rotateSecret: true
            }).then(function (res) {
              if (res && res.openApiConfig) ST.openApiConfig = Object.assign({}, ST.openApiConfig, res.openApiConfig);
              if (res && res.approvedOutfitCount != null) ST.openApiApprovedCount = Number(res.approvedOutfitCount);
              if (res && res.suggestedBaseUrl) ST.openApiSuggestedBase = String(res.suggestedBaseUrl);
              ST.openApiNewSecret = (res && res.generatedSecret) || '';
              render();
              toast('已生成新的 48 位 HMAC App Secret 并启用接口，请立即复制保存');
            }).catch(function (err) {
              apiFailToast('生成密钥', err);
            });
          } else {
            var fakeHex = '';
            var hexChars = '0123456789abcdef';
            for (var hi = 0; hi < 48; hi++) fakeHex += hexChars[Math.floor(Math.random() * 16)];
            ST.openApiConfig = Object.assign({}, ST.openApiConfig, {
              enabled: true,
              appKey: curKeyVal,
              hasAppKey: true,
              hasAppSecret: true,
              appSecretPreview: fakeHex.slice(0, 4) + '••••' + fakeHex.slice(-4),
              publicBaseUrl: curBaseVal,
              onlyWoniugouDefault: curOnlyWn,
              secretUpdatedAt: nowTimeLabel(),
              ready: true
            });
            ST.openApiNewSecret = fakeHex;
            render();
            toast('离线演示：已生成 48 位演示 App Secret');
          }
        };
        if (hasOldSec) {
          openConfirmModal({
            title: '重置对外接口 App Secret',
            message: '确定重新生成 App Secret 吗？',
            detail: '重置后旧密钥会立即失效，蜗牛购侧需同步更新为新密钥才能继续通过 HMAC-SHA256 鉴权。',
            confirmText: '确认重置并生成新密钥',
            danger: true,
            onConfirm: doRotate
          });
        } else {
          doRotate();
        }
        break;
      case 'oapi-dismiss-secret':
        ST.openApiNewSecret = '';
        render();
        break;
      case 'oapi-copy-bundle':
        var bCfg = ST.openApiConfig || {};
        var bOrigin = (typeof window !== 'undefined' && window.location && /^https?:/.test(window.location.origin)) ? window.location.origin : 'https://your-domain.com';
        var bUrl = (bCfg.publicBaseUrl || ST.openApiSuggestedBase || bOrigin).replace(/\/+$/, '');
        var bundleTxt = [
          '【逛逛搭配套装对外开放接口接入信息】',
          'Base URL: ' + bUrl,
          'App Key (X-App-Key): ' + (bCfg.appKey || 'woniugou_outfit'),
          'App Secret: ' + (ST.openApiNewSecret || '(请使用已保存的密钥)'),
          '签名算法: hexLower(HMAC-SHA256(appSecret, appKey + timestamp + nonce))',
          '接口路径:',
          '  GET ' + bUrl + '/api/external/outfits/ping',
          '  GET ' + bUrl + '/api/external/outfits/list?page=1&pageSize=20',
          '  GET ' + bUrl + '/api/external/outfits/by-product?productId=商品ID',
          '  GET ' + bUrl + '/api/external/outfits/detail?code=DP-1001'
        ].join('\n');
        copyText(bundleTxt);
        break;
      case 'oapi-run-test':
        var tAct = document.getElementById('oapi_test_action') ? document.getElementById('oapi_test_action').value : 'list';
        var tPid = (document.getElementById('oapi_test_pid') ? document.getElementById('oapi_test_pid').value : '').trim();
        var tCol = (document.getElementById('oapi_test_color') ? document.getElementById('oapi_test_color').value : '').trim();
        var tCode = (document.getElementById('oapi_test_code') ? document.getElementById('oapi_test_code').value : '').trim();
        ST.openApiTestAction = tAct;
        ST.openApiTestPid = tPid;
        ST.openApiTestColor = tCol;
        ST.openApiTestCode = tCode;
        if (HAS_API) {
          ST.openApiTestResult = { loading: true };
          render();
          API.testOpenApi({
            action: tAct,
            productId: tPid,
            color: tCol,
            code: tCode,
            page: 1,
            pageSize: 5
          }).then(function (res) {
            ST.openApiTestResult = res || { ok: false, error: '返回为空' };
            render();
            toast(res && res.ok ? 'HMAC 签名试调成功（HTTP ' + res.status + '）' : ('试调失败：' + ((res && res.error) || '请检查配置')));
          }).catch(function (err) {
            ST.openApiTestResult = { ok: false, status: err && err.status, error: (err && err.message) || '请求失败' };
            render();
            apiFailToast('签名试调', err);
          });
        } else {
          var sampleApproved = ST.pairedSets.filter(function (r) { return r && r.auditStatus === 'approved' && r.enabled !== false && PM[r.mainPid]; }).slice(0, 2);
          var demoTs = String(Math.floor(Date.now() / 1000));
          var demoKey = (ST.openApiConfig && ST.openApiConfig.appKey) || 'woniugou_outfit';
          var demoNonce = 'demo-nonce-' + demoTs;
          ST.openApiTestResult = {
            ok: true,
            status: 200,
            latencyMs: 3,
            request: {
              method: 'GET',
              path: '/api/external/outfits/' + tAct,
              url: ((typeof window !== 'undefined' && window.location) ? window.location.origin : '') + '/api/external/outfits/' + tAct,
              signingText: demoKey + demoTs + demoNonce,
              headers: {
                'X-App-Key': demoKey,
                'X-Timestamp': demoTs,
                'X-Nonce': demoNonce,
                'X-Sign': '(离线演示模式，生产环境由服务端实时计算 64 位 HMAC-SHA256)'
              }
            },
            response: {
              code: 0,
              errCode: 0,
              message: 'OK',
              body: {
                page: 1,
                pageSize: 5,
                total: sampleApproved.length,
                content: sampleApproved.map(function (r) {
                  return {
                    id: r.id,
                    code: r.code,
                    name: r.name,
                    discountRate: r.rate,
                    mainProductId: r.mainPid,
                    matchProductIds: r.matchPids
                  };
                })
              }
            }
          };
          render();
          toast('离线演示：已模拟返回对外套装响应');
        }
        break;
      case 'oapi-open-logs':
        openOpenApiLogsModal();
        break;
      case 'oapi-open-doc':
        openOpenApiDocModal();
        break;
      case 'oapi-copy-doc':
        if (ST.openApiDocCache) copyText(ST.openApiDocCache);
        else toast('文档尚未加载完成');
        break;
      case 'oapi-download-doc':
        if (!ST.openApiDocCache) { toast('文档尚未加载完成'); break; }
        try {
          var blob = new Blob([ST.openApiDocCache], { type: 'text/markdown;charset=utf-8' });
          var dUrl = URL.createObjectURL(blob);
          var a = document.createElement('a');
          a.href = dUrl;
          a.download = 'API对接文档-对外搭配套装获取接口.md';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(function () { URL.revokeObjectURL(dUrl); }, 1000);
          toast('已下载对接文档 Markdown');
        } catch (err) {
          toast('下载失败，请改用复制 Markdown');
        }
        break;
      case 'nav-ai-config':
        ST.nav = 'system';
        ST.sysTab = 'api';
        ST.sysApiSub = 'ai';
        ST.sysMenuOpen = true;
        render();
        if (HAS_API) {
          API.getAiConfig().then(function (res) {
            if (res && res.aiConfig) { ST.aiConfig = res.aiConfig; render(); }
          }).catch(function () {});
        }
        window.scrollTo(0, 0);
        break;
      case 'refresh-admin-users':
        if (HAS_API) fetchAdminUsers(false);
        else toast('离线演示模式，当前展示示例账号');
        break;
      case 'sys-user-role':
        ST.userFilter.role = v || 'all';
        render();
        break;
      case 'sys-user-status':
        ST.userFilter.status = v || 'all';
        render();
        break;
      case 'open-user-modal':
        var editUidAttr = el.getAttribute('data-uid');
        openUserModal(editUidAttr ? Number(editUidAttr) : null);
        break;
      case 'save-user-modal':
        var umIdRaw = document.getElementById('um_id') ? document.getElementById('um_id').value.trim() : '';
        var umDisplay = (document.getElementById('um_display_name') ? document.getElementById('um_display_name').value : '').trim();
        var umRole = document.getElementById('um_role') ? document.getElementById('um_role').value : 'operator';
        var umStatus = document.getElementById('um_status') ? document.getElementById('um_status').value : 'active';
        var umRemark = (document.getElementById('um_remark') ? document.getElementById('um_remark').value : '').trim();
        if (!umIdRaw) {
          var umUsername = (document.getElementById('um_username') ? document.getElementById('um_username').value : '').trim();
          var umPwd = document.getElementById('um_password') ? document.getElementById('um_password').value : '';
          var umPwd2 = document.getElementById('um_password2') ? document.getElementById('um_password2').value : '';
          if (!/^[a-zA-Z0-9._-]{3,32}$/.test(umUsername)) {
            toast('用户名需为 3~32 位字母、数字或 . _ - 字符');
            break;
          }
          if (umPwd.length < 6) { toast('初始密码至少需要 6 位字符'); break; }
          if (umPwd !== umPwd2) { toast('两次输入的密码不一致'); break; }
          if (HAS_API) {
            API.createAdminUser({
              username: umUsername,
              password: umPwd,
              displayName: umDisplay || umUsername,
              role: umRole,
              status: umStatus,
              remark: umRemark
            }).then(function (res) {
              if (res && Array.isArray(res.users)) ST.adminUsers = res.users;
              closeModal();
              render();
              toast('已创建用户 @' + umUsername);
            }).catch(function (err) {
              apiFailToast('创建用户', err);
            });
          } else {
            var dupOff = (ST.adminUsers || []).some(function (u) { return String(u.username || '').toLowerCase() === umUsername.toLowerCase(); });
            if (dupOff) { toast('用户名「' + umUsername + '」已存在'); break; }
            var nextOffId = (ST.adminUsers || []).reduce(function (m, u) { return Math.max(m, Number(u.id) || 0); }, 0) + 1;
            ST.adminUsers.push({
              id: nextOffId,
              username: umUsername,
              displayName: umDisplay || umUsername,
              role: umRole,
              status: umStatus,
              remark: umRemark,
              lastLoginAt: '',
              createdAt: nowTimeLabel(),
              updatedAt: nowTimeLabel(),
              activeSessions: 0
            });
            closeModal();
            render();
            toast('离线演示：已创建用户 @' + umUsername);
          }
        } else {
          var updUid = Number(umIdRaw);
          if (HAS_API) {
            API.updateAdminUser(updUid, {
              displayName: umDisplay,
              role: umRole,
              status: umStatus,
              remark: umRemark
            }).then(function (res) {
              if (res && Array.isArray(res.users)) ST.adminUsers = res.users;
              if (res && res.user && ST.currentUser && Number(ST.currentUser.id) === Number(res.user.id)) {
                ST.currentUser.displayName = res.user.displayName;
                ST.currentUser.role = res.user.role;
                ST.canManageUsers = res.user.role === 'admin';
              }
              closeModal();
              render();
              toast('已保存用户修改');
            }).catch(function (err) {
              apiFailToast('保存用户修改', err);
            });
          } else {
            var offTarget = (ST.adminUsers || []).filter(function (u) { return Number(u.id) === updUid; })[0];
            if (offTarget) {
              if (isCurrentAdminUser(offTarget) && umStatus !== 'active') { toast('不能禁用当前登录账号'); break; }
              var otherAdmins = (ST.adminUsers || []).filter(function (u) { return Number(u.id) !== updUid && u.role === 'admin' && u.status !== 'disabled'; }).length;
              if (offTarget.role === 'admin' && offTarget.status !== 'disabled' && (umRole !== 'admin' || umStatus !== 'active') && otherAdmins < 1) {
                toast('系统至少需保留 1 个启用状态的超级管理员账号');
                break;
              }
              offTarget.displayName = umDisplay || offTarget.username;
              offTarget.role = umRole;
              offTarget.status = umStatus;
              offTarget.remark = umRemark;
              offTarget.updatedAt = nowTimeLabel();
              if (umStatus === 'disabled') offTarget.activeSessions = 0;
            }
            closeModal();
            render();
            toast('离线演示：已更新用户信息');
          }
        }
        break;
      case 'open-user-pwd':
        var pwdUidAttr = el.getAttribute('data-uid');
        openUserPasswordModal(pwdUidAttr ? Number(pwdUidAttr) : null);
        break;
      case 'open-self-pwd':
        openUserPasswordModal(ST.currentUser && ST.currentUser.id);
        break;
      case 'save-user-pwd':
        var pUid = Number(document.getElementById('up_uid') ? document.getElementById('up_uid').value : 0);
        var pIsSelf = (document.getElementById('up_is_self') ? document.getElementById('up_is_self').value : '') === '1';
        var pCur = document.getElementById('up_cur_pwd') ? document.getElementById('up_cur_pwd').value : '';
        var pNew = document.getElementById('up_new_pwd') ? document.getElementById('up_new_pwd').value : '';
        var pNew2 = document.getElementById('up_new_pwd2') ? document.getElementById('up_new_pwd2').value : '';
        if (pIsSelf && !pCur) { toast('请输入当前登录密码'); break; }
        if (pNew.length < 6) { toast('新密码至少需要 6 位字符'); break; }
        if (pNew !== pNew2) { toast('两次输入的新密码不一致'); break; }
        if (HAS_API) {
          API.updateAdminUserPassword(pUid, {
            currentPassword: pIsSelf ? pCur : undefined,
            newPassword: pNew
          }).then(function (res) {
            if (res && Array.isArray(res.users)) ST.adminUsers = res.users;
            closeModal();
            render();
            toast((pIsSelf ? '登录密码已修改' : '用户密码已重置') + (res && res.revokedSessions ? '（已清理 ' + res.revokedSessions + ' 个旧会话）' : ''));
          }).catch(function (err) {
            apiFailToast(pIsSelf ? '修改密码' : '重置密码', err);
          });
        } else {
          closeModal();
          toast('离线演示：密码已更新（生产环境将写入 SQLite scrypt 哈希）');
        }
        break;
      case 'toggle-user-status':
        var tgUid = Number(el.getAttribute('data-uid'));
        var tgUser = (ST.adminUsers || []).filter(function (u) { return Number(u.id) === tgUid; })[0];
        if (!tgUser) break;
        var nextSt = tgUser.status === 'disabled' ? 'active' : 'disabled';
        var runToggleStatus = function () {
          if (HAS_API) {
            API.updateAdminUser(tgUid, { status: nextSt }).then(function (res) {
              if (res && Array.isArray(res.users)) ST.adminUsers = res.users;
              render();
              toast('已' + (nextSt === 'active' ? '启用' : '禁用') + '账号 @' + tgUser.username);
            }).catch(function (err) {
              apiFailToast('切换账号状态', err);
            });
          } else {
            var otherAdm = (ST.adminUsers || []).filter(function (u) { return Number(u.id) !== tgUid && u.role === 'admin' && u.status !== 'disabled'; }).length;
            if (nextSt === 'disabled' && tgUser.role === 'admin' && otherAdm < 1) {
              toast('系统至少需保留 1 个启用状态的超级管理员账号');
              return;
            }
            tgUser.status = nextSt;
            if (nextSt === 'disabled') tgUser.activeSessions = 0;
            render();
            toast('离线演示：已' + (nextSt === 'active' ? '启用' : '禁用') + '账号 @' + tgUser.username);
          }
        };
        if (nextSt === 'disabled') {
          openConfirmModal({
            title: '禁用后台账号',
            message: '确定禁用账号「' + (tgUser.displayName || tgUser.username) + '」（@' + tgUser.username + '）吗？',
            detail: '禁用后该账号将无法登录，现有在线会话会立即失效。',
            confirmText: '确认禁用',
            danger: true,
            onConfirm: runToggleStatus
          });
        } else {
          runToggleStatus();
        }
        break;
      case 'kick-user':
        var kickUid = Number(el.getAttribute('data-uid'));
        var kickUser = (ST.adminUsers || []).filter(function (u) { return Number(u.id) === kickUid; })[0];
        if (!kickUser) break;
        openConfirmModal({
          title: '强制下线会话',
          message: '确定清理「' + (kickUser.displayName || kickUser.username) + '」（@' + kickUser.username + '）的在线登录会话吗？',
          detail: isCurrentAdminUser(kickUser) ? '将清理除当前浏览器外的其他设备会话。' : '清理后该用户需重新输入密码登录后台。',
          confirmText: '确认下线',
          danger: true,
          onConfirm: function () {
            if (HAS_API) {
              API.kickAdminUser(kickUid).then(function (res) {
                if (res && Array.isArray(res.users)) ST.adminUsers = res.users;
                render();
                toast('已清理 @' + kickUser.username + ' 的 ' + (res && res.revokedSessions || 0) + ' 个会话');
              }).catch(function (err) {
                apiFailToast('强制下线', err);
              });
            } else {
              kickUser.activeSessions = isCurrentAdminUser(kickUser) ? 1 : 0;
              render();
              toast('离线演示：已清理会话');
            }
          }
        });
        break;
      case 'delete-user':
        var delUid = Number(el.getAttribute('data-uid'));
        var delUser = (ST.adminUsers || []).filter(function (u) { return Number(u.id) === delUid; })[0];
        if (!delUser) break;
        openConfirmModal({
          title: '删除后台账号',
          message: '确定永久删除账号「' + (delUser.displayName || delUser.username) + '」（@' + delUser.username + '）吗？',
          detail: '删除后该账号及其所有在线会话将立即清除且不可恢复。',
          confirmText: '确认删除',
          danger: true,
          onConfirm: function () {
            if (HAS_API) {
              API.deleteAdminUser(delUid).then(function (res) {
                if (res && Array.isArray(res.users)) ST.adminUsers = res.users;
                render();
                toast('已删除用户 @' + delUser.username);
              }).catch(function (err) {
                apiFailToast('删除用户', err);
              });
            } else {
              if (isCurrentAdminUser(delUser)) { toast('不能删除当前登录账号'); return; }
              ST.adminUsers = (ST.adminUsers || []).filter(function (u) { return Number(u.id) !== delUid; });
              render();
              toast('离线演示：已删除用户 @' + delUser.username);
            }
          }
        });
        break;
      case 'ai-cfg-preset':
        var presetUrl = el.getAttribute('data-url') || '';
        var baseEl = document.getElementById('aic_base_url');
        if (baseEl && presetUrl) {
          baseEl.value = presetUrl;
          toast('已填入中转站地址：' + presetUrl);
        }
        break;
      case 'ai-cfg-test':
        if (!HAS_API) { toast('离线模式无法测试中转站，请运行 npm start 启动本地服务'); break; }
        syncAiFormToState();
        var tb = (ST.aiConfig && ST.aiConfig.baseUrl) || '';
        var tk = (ST.aiDraftApiKey || '').trim();
        ST.aiTestResult = { pending: true, msg: '正在请求 ' + tb + '/models 检测连通性并拉取全部模型...' };
        render();
        API.testAiConfig({ baseUrl: tb, apiKey: tk }).then(function (res) {
          if (res && res.aiConfig) {
            ST.aiConfig.availableModels = res.aiConfig.availableModels || [];
            ST.aiConfig.modelCatalog = res.aiConfig.modelCatalog || [];
            ST.aiConfig.modelsByType = res.aiConfig.modelsByType || { chat: [], image: [], other: [] };
            ST.aiConfig.lastTestedAt = res.aiConfig.lastTestedAt || '';
            ST.aiConfig.lastTestStatus = res.aiConfig.lastTestStatus || '';
          }
          if (res && res.ok) {
            var mbt = res.modelsByType || { chat: [], image: [], other: [] };
            var totalCnt = res.models ? res.models.length : 0;
            ST.aiTestResult = {
              ok: true,
              msg: '连接成功！耗时 ' + res.latencyMs + 'ms，共拉取 ' + totalCnt + ' 个模型（文本 ' + mbt.chat.length + ' / 图像 ' + mbt.image.length + ' / 其他 ' + mbt.other.length + '），已按类型填入下拉列表。'
            };
            toast('AI 中转站连接成功，共分类 ' + totalCnt + ' 个模型');
          } else {
            ST.aiTestResult = { ok: false, msg: '连接失败（' + (res && res.latencyMs ? res.latencyMs + 'ms' : '-') + '）：' + ((res && res.error) || '未知错误') };
            toast('AI 中转站测试失败');
          }
          render();
        }).catch(function (err) {
          ST.aiTestResult = { ok: false, msg: '请求失败：' + (err && err.message ? err.message : '网络异常') };
          render();
        });
        break;
      case 'ai-cfg-save':
        if (!HAS_API) { toast('离线模式无法保存 AI 中转站配置，请运行 npm start 启动本地服务'); break; }
        var cfgPayload = collectAiConfigForm();
        API.saveAiConfig(cfgPayload).then(function (res) {
          if (res && res.aiConfig) ST.aiConfig = res.aiConfig;
          ST.aiDraftApiKey = '';
          render();
          toast('AI 中转站及各场景模型配置已写入 SQLite（' + (ST.aiConfig.mode === 'live' ? '实时中转' : '规则模式') + '）');
        }).catch(function (err) {
          apiFailToast('保存 AI 中转站配置', err);
        });
        break;
      case 'ai-cat-tab':
        syncAiFormToState();
        ST.aiCatalogTab = v || 'chat';
        render();
        break;
      case 'ai-cat-apply':
        syncAiFormToState();
        var applyModel = el.getAttribute('data-model') || '';
        var applyTarget = el.getAttribute('data-target') || '';
        if (!applyModel || !ST.aiConfig) break;
        if (applyTarget === 'default_chat') {
          ST.aiConfig.defaultModel = applyModel;
          delete ST.aiCustomModelFields.aic_default_model;
          toast('已将默认文本模型设为 ' + applyModel + '（记得保存配置）');
        } else if (applyTarget === 'default_image') {
          ST.aiConfig.defaultImageModel = applyModel;
          delete ST.aiCustomModelFields.aic_default_img_model;
          toast('已将默认图像模型设为 ' + applyModel + '（记得保存配置）');
        } else if (applyTarget === 'all_chat') {
          ST.aiConfig.defaultModel = applyModel;
          delete ST.aiCustomModelFields.aic_default_model;
          Object.keys(ST.aiConfig.scenes || {}).forEach(function (k) {
            if (ST.aiConfig.scenes[k].type === 'chat') {
              ST.aiConfig.scenes[k].model = applyModel;
              delete ST.aiCustomModelFields['ais_model_' + k];
            }
          });
          toast('已将全部文本场景设为 ' + applyModel + '（记得保存配置）');
        } else if (applyTarget === 'all_image') {
          ST.aiConfig.defaultImageModel = applyModel;
          delete ST.aiCustomModelFields.aic_default_img_model;
          Object.keys(ST.aiConfig.scenes || {}).forEach(function (k) {
            if (ST.aiConfig.scenes[k].type === 'image') {
              ST.aiConfig.scenes[k].model = applyModel;
              delete ST.aiCustomModelFields['ais_model_' + k];
            }
          });
          toast('已将全部图像场景设为 ' + applyModel + '（记得保存配置）');
        }
        render();
        break;
      case 'ai-model-mode':
        syncAiFormToState();
        var fId = el.getAttribute('data-field') || '';
        var fMode = el.getAttribute('data-mode') || 'custom';
        if (fId) {
          if (fMode === 'custom') ST.aiCustomModelFields[fId] = true;
          else delete ST.aiCustomModelFields[fId];
          render();
          if (fMode === 'custom') {
            var nextInp = document.getElementById(fId);
            if (nextInp) { nextInp.focus(); if (nextInp.select) nextInp.select(); }
          }
        }
        break;
      case 'ai-scene-test':
        var scKey = el.getAttribute('data-scene');
        if (!HAS_API) { toast('离线模式无法试调模型'); break; }
        syncAiFormToState();
        ST.aiSceneTestMap[scKey] = { pending: true, msg: '试调中...' };
        render();
        var testRefs = [];
        if ((scKey === 'img_flatlay' || scKey === 'img_model_look') && D.products && D.products.length) {
          var sampleProd = D.products[0];
          var sampleColor = defaultColorOf(sampleProd.id);
          var sampleUrl = (sampleColor && sampleColor.image) || prodImg(sampleProd);
          if (sampleUrl) testRefs.push({ url: sampleUrl, label: sampleProd.title });
        }
        var testPrompt = scKey === 'img_flatlay'
          ? 'Clean minimalist e-commerce flatlay photo on pure white background reproducing the exact product in Reference Image 1 with 100% fidelity. No text, no watermark.'
          : (scKey === 'img_model_look'
            ? 'Full-body studio lookbook photo of an East Asian fashion model wearing the exact product shown in Reference Image 1 with 100% fidelity. Clean neutral background.'
            : (scKey.indexOf('img_') === 0
              ? 'minimalist studio flatlay of white sport sneakers, clean white background'
              : '请仅回复“连通成功”四个字。'));
        API.runAiScene(scKey, testPrompt, null, testRefs).then(function (res) {
          if (res && res.ok) {
            var refTxt = res.refCount ? ('已上传 ' + res.refCount + ' 张参考图' + (res.protocol ? ' · ' + res.protocol : '') + ' · ') : '';
            ST.aiSceneTestMap[scKey] = {
              ok: true,
              mode: res.mode,
              msg: res.mode === 'mock'
                ? '模拟：' + (res.message || '未启用实时中转')
                : ('✓ ' + res.latencyMs + 'ms · ' + refTxt + (res.imageUrl ? '已返回生成图片' : String(res.content || '').slice(0, 40)))
            };
          } else {
            ST.aiSceneTestMap[scKey] = { ok: false, msg: '✕ ' + ((res && res.error) || '调用失败') };
          }
          render();
        }).catch(function (err) {
          ST.aiSceneTestMap[scKey] = { ok: false, msg: '✕ ' + (err && err.message ? err.message : '异常') };
          render();
        });
        break;
      case 'emb-index-start':
        triggerEmbIndexJob({ mode: 'auto', force: false });
        break;
      case 'emb-index-local':
        triggerEmbIndexJob({ mode: 'local', force: false, onlyMissing: true });
        break;
      case 'emb-index-rebuild':
        triggerEmbIndexJob({ mode: 'auto', force: true });
        break;
      case 'emb-index-cancel':
        if (!HAS_API) break;
        API.cancelEmbeddingIndex().then(function (res) {
          if (res && res.stats) ST.styleProfileStats = res.stats;
          if (res && res.job) ST.embJob = res.job;
          render();
          toast('已发送停止向量补建请求，当前批次完成后自动停止');
        }).catch(function (err) {
          apiFailToast('停止向量补建', err);
        });
        break;
      case 'emb-index-refresh':
        if (!HAS_API) break;
        API.getProfileStats().then(function (res) {
          if (res && res.stats) ST.styleProfileStats = res.stats;
          if (res && res.job !== undefined) ST.embJob = res.job;
          if (res && res.visualJob !== undefined) ST.visualJob = res.visualJob;
          if (ST.embJob && ST.embJob.status === 'running') startEmbJobPolling();
          if (ST.visualJob && ST.visualJob.status === 'running') startVisualJobPolling();
          render();
          toast('已刷新全库画像、视觉建档与向量覆盖统计');
        }).catch(function (err) {
          apiFailToast('刷新向量统计', err);
        });
        break;
      case 'vlm-profile-start':
        triggerVisualProfileJob({ limit: 20, force: false });
        break;
      case 'vlm-profile-cancel':
        if (!HAS_API) break;
        API.cancelVisualProfiles().then(function (res) {
          if (res && res.stats) ST.styleProfileStats = res.stats;
          if (res && res.job) ST.visualJob = res.job;
          render();
          toast('已发送停止 VLM 视觉建档请求');
        }).catch(function (err) {
          apiFailToast('停止 VLM 视觉建档', err);
        });
        break;
      case 'rename-outfit-set':
        if (ST.renamingPairId) break;
        var renRec = ST.pairedSets.filter(function (x) { return x.id === recId; })[0];
        if (!renRec) break;
        if (!HAS_API) { toast('离线模式暂不支持套装化重命名'); break; }
        ST.renamingPairId = renRec.id;
        render();
        API.renameOutfit({ pairId: renRec.id, persist: true }).then(function (res) {
          ST.renamingPairId = null;
          syncPairedSetsFromPayload(res);
          render();
          toast('已重命名为「' + ((res && res.name) || renRec.name) + '」' + (res && res.mode === 'live' ? '（AI 生成）' : '（规则衍生）'));
        }).catch(function (err) {
          ST.renamingPairId = null;
          render();
          apiFailToast('套装化重命名', err);
        });
        break;
      case 'rebuild-style-profiles':
        if (!HAS_API) { toast('离线模式无需重建数据库画像'); break; }
        if (ST.profileRebuilding) break;
        ST.profileRebuilding = true;
        render();
        API.rebuildProfiles().then(function (res) {
          ST.profileRebuilding = false;
          if (res && res.stats) ST.styleProfileStats = res.stats;
          render();
          var updCnt = (res && res.summary && res.summary.updatedCount) || 0;
          toast('已刷新全库 ' + money(updCnt) + ' 款商品的部位/季节/风格/色系画像');
        }).catch(function (err) {
          ST.profileRebuilding = false;
          render();
          apiFailToast('刷新穿搭画像', err);
        });
        break;
      case 'regen-pair-img':
        if (ST.regenPairImgId) break;
        if (!HAS_API) { toast('离线模式无法调用 AI 中转站参考原图生图'); break; }
        var targetRec = ST.pairedSets.filter(function (x) { return x.id === recId; })[0];
        if (!targetRec) break;
        ST.regenPairImgId = targetRec.id;
        render();
        toast('正在上传 ' + (1 + (targetRec.matchPids || []).length) + ' 件商品实拍图作为参考图生成搭配图…', { duration: 4000 });
        API.generateOutfitImages({ pairId: targetRec.id }).then(function (res) {
          ST.regenPairImgId = null;
          syncPairedSetsFromPayload(res);
          render();
          if (res && res.ok) {
            var protoTxt = (res.protocols && res.protocols.length) ? ('（' + res.protocols.join(' / ') + '）') : '';
            toast('已上传 ' + (res.refCount || 0) + ' 张商品参考图重绘 ' + (targetRec.code || '') + ' 搭配图' + protoTxt, { duration: 4500 });
          } else {
            var warnMsg = (res && res.warnings && res.warnings[0]) || '参考原图生图未成功，请检查 AI 中转站配置';
            toast(warnMsg, { duration: 5500 });
          }
        }).catch(function (err) {
          ST.regenPairImgId = null;
          render();
          apiFailToast('参考原图生图', err);
        });
        break;
      case 'regen-combo-look':
        if (ST.regenComboLoading) break;
        if (!HAS_API) { toast('离线模式无法调用 AI 中转站参考原图生图'); break; }
        var curCombo = computePreviewCombo();
        var mainItem = curCombo && curCombo.items && curCombo.items[0];
        if (!curCombo || !mainItem || !PM[mainItem.pid]) { toast('请先选择主商品与搭配单品'); break; }
        ST.regenComboLoading = true;
        render();
        var matchColorsMap = {};
        var comboMatchPids = [];
        curCombo.items.slice(1).forEach(function (ci) {
          if (ci && ci.pid) {
            comboMatchPids.push(ci.pid);
            if (ci.color) matchColorsMap[ci.pid] = ci.color;
          }
        });
        var targetLookKey = (curCombo.look && curCombo.look.key) || [mainItem.pid].concat(comboMatchPids).sort(function (a, b) { return a - b; }).join('_');
        toast('正在上传 ' + (1 + comboMatchPids.length) + ' 件商品实拍图作为参考图生成全身试穿图…', { duration: 4000 });
        API.generateOutfitImages({
          mainPid: mainItem.pid,
          mainColor: curCombo.mainColor,
          matchPids: comboMatchPids,
          matchColors: matchColorsMap,
          imageMode: 'model'
        }).then(function (res) {
          ST.regenComboLoading = false;
          if (res && res.ok && res.modelLookUrl) {
            ST.outfitLooks[targetLookKey] = res.modelLookUrl;
            markDirty();
            render();
            var protoLbl = (res.protocols && res.protocols.length) ? ('（' + res.protocols.join(' / ') + '）') : '';
            toast('已上传 ' + (res.refCount || 0) + ' 张商品参考图生成上身图' + protoLbl + '，已应用到当前预览', { duration: 4500 });
          } else {
            render();
            var failMsg = (res && res.warnings && res.warnings[0]) || '参考原图生成上身图失败';
            toast(failMsg, { duration: 5500 });
          }
        }).catch(function (err) {
          ST.regenComboLoading = false;
          render();
          apiFailToast('参考原图生成上身图', err);
        });
        break;
      case 'open-model-modal':
        openModelModal(null);
        break;
      case 'edit-model':
        openModelModal(recId);
        break;
      case 'del-model':
        var delMd = ST.models.filter(function (x) { return x.id === recId; })[0];
        openConfirmModal({
          title: '删除模特档案',
          message: '确定要删除模特档案' + (delMd ? '「' + (delMd.code ? delMd.code + ' · ' : '') + delMd.name + '」' : '') + '吗？',
          detail: '删除后该模特将不再参与后续 AI 搭配的自动匹配，此操作无法撤销。',
          confirmText: '确认删除',
          danger: true,
          onConfirm: function () {
            ST.models = ST.models.filter(function (x) { return x.id !== recId; });
            removeModelApi(recId);
            render();
            toast('已删除该模特档案');
          }
        });
        break;
      case 'ai-gen-model':
        var rg = document.getElementById('md_region').value || '台湾';
        var gd = document.getElementById('md_gender').value || '女';
        var ag = document.getElementById('md_age').value || '25-34岁';
        var oc = document.getElementById('md_occ').value || '金融/白领';
        var hr = document.getElementById('md_hrange').value || '';
        var bt = document.getElementById('md_body').value || '';
        var applyModelProfile = function (prof, mode, notice) {
          if (!prof) return;
          if (prof.name) document.getElementById('md_name').value = prof.name;
          if (prof.heightRange) document.getElementById('md_hrange').value = prof.heightRange;
          if (prof.bodyType) document.getElementById('md_body').value = prof.bodyType;
          if (prof.height) document.getElementById('md_h').value = prof.height;
          if (prof.weight) document.getElementById('md_w').value = prof.weight;
          if (prof.size) document.getElementById('md_size').value = prof.size;
          if (prof.tier) document.getElementById('md_tier').value = prof.tier;
          if (prof.photo && !isPresetOutfitLookUrl(prof.photo)) {
            updateModelPhotoUi(prof.photo, 'AI 生成参考形象图');
          }
          if (Array.isArray(prof.interests)) {
            Array.prototype.slice.call(document.querySelectorAll('input[name="md_interests"]')).forEach(function (c) {
              c.checked = prof.interests.indexOf(c.value) > -1;
            });
          }
          if (Array.isArray(prof.styles)) {
            Array.prototype.slice.call(document.querySelectorAll('input[name="md_styles"]')).forEach(function (c) {
              c.checked = prof.styles.indexOf(c.value) > -1;
            });
          }
          if (Array.isArray(prof.seasons)) {
            Array.prototype.slice.call(document.querySelectorAll('input[name="md_seasons"]')).forEach(function (c) {
              c.checked = prof.seasons.indexOf(c.value) > -1;
            });
          }
          var badgeEl = document.getElementById('md_ai_badge');
          if (badgeEl) {
            badgeEl.innerHTML = mode === 'live'
              ? '<span class="tag tag-ok">AI 实时生成</span>'
              : '<span class="tag tag-warn">规则档案生成</span>';
          }
          toast(notice || ('已按「' + rg + ' · ' + gd + ' · ' + ag + ' · ' + oc + '」生成模特档案'));
        };

        if (HAS_API) {
          var genBtn = el;
          genBtn.disabled = true;
          genBtn.textContent = '生成中…';
          API.generateModel({
            region: rg, gender: gd, ageGroup: ag, occupation: oc,
            heightRange: hr, bodyType: bt, generatePhoto: true
          }).then(function (res) {
            genBtn.disabled = false;
            genBtn.innerHTML = ico('sparkles', 'sm') + ' AI 生成';
            applyModelProfile(res && res.profile, res && res.mode, res && res.notice);
          }).catch(function (err) {
            genBtn.disabled = false;
            genBtn.innerHTML = ico('sparkles', 'sm') + ' AI 生成';
            apiFailToast('生成模特档案', err);
          });
          break;
        }
        toast('当前为离线模式，无法调用后端生成服务');
        break;
      case 'md-photo-pick':
        var mdFileInp = document.getElementById('md_photo_file');
        if (mdFileInp) mdFileInp.click();
        break;
      case 'md-photo-clear':
        updateModelPhotoUi('', '');
        toast('已移除参考形象图');
        break;
      case 'save-model':
        var mdId = document.getElementById('md_id').value;
        var mdName = document.getElementById('md_name').value.trim();
        if (!mdName) { toast('请填写模特名称 / 昵称'); break; }
        var mdInterests = Array.prototype.slice.call(document.querySelectorAll('input[name="md_interests"]:checked')).map(function (c) { return c.value; });
        var mdStyles = Array.prototype.slice.call(document.querySelectorAll('input[name="md_styles"]:checked')).map(function (c) { return c.value; });
        var mdSeasons = Array.prototype.slice.call(document.querySelectorAll('input[name="md_seasons"]:checked')).map(function (c) { return c.value; });
        var mdPhotoEl = document.getElementById('md_photo');
        var mdPayload = {
          name: mdName,
          region: document.getElementById('md_region').value,
          gender: document.getElementById('md_gender').value,
          ageGroup: document.getElementById('md_age').value,
          occupation: document.getElementById('md_occ').value,
          heightRange: document.getElementById('md_hrange').value,
          bodyType: document.getElementById('md_body').value,
          height: +document.getElementById('md_h').value || 170,
          weight: +document.getElementById('md_w').value || 55,
          size: document.getElementById('md_size').value,
          tier: document.getElementById('md_tier').value,
          photo: mdPhotoEl ? mdPhotoEl.value.trim() : '',
          interests: mdInterests.length ? mdInterests : ['咖啡探店'],
          styles: mdStyles.length ? mdStyles : ['日常休闲'],
          seasons: mdSeasons.length ? mdSeasons : ['秋']
        };
        if (mdId) {
          var existMd = ST.models.filter(function (x) { return x.id === mdId; })[0];
          if (existMd) {
            Object.keys(mdPayload).forEach(function (k) { existMd[k] = mdPayload[k]; });
            persistModel(existMd, true);
          }
          toast('已更新模特受众定义「' + mdName + '」');
        } else {
          var newMd = Object.assign({
            id: 'mod_' + Date.now(),
            code: nextModelCode(),
            enabled: true,
            isMock: false
          }, mdPayload);
          ST.models.unshift(newMd);
          persistModel(newMd, false);
          toast('已新增模特档案「' + newMd.code + ' · ' + mdName + '」');
        }
        closeModal();
        render();
        break;
      case 'switch-audit':
        ST.auditTab = v === 'pending' ? 'pending' : 'approved';
        ST.bundleChecked = {};
        ST.lastCheckedBundleId = null;
        render();
        if (HAS_API) refreshPairedSetsFromServer();
        break;
      case 'switch-list-view':
        ST.listViewMode = v === 'table' ? 'table' : 'grid';
        render();
        break;
      case 'approve-pair':
        var ap = ST.pairedSets.filter(function (x) { return x.id === recId; })[0];
        if (ap) {
          ap.auditStatus = 'approved';
          ap.updatedAt = nowTimeLabel();
          if (ST.bundleChecked) delete ST.bundleChecked[ap.id];
          persistPair(ap, true);
          render();
          toast('搭配 ' + (ap.code || '') + ' 已审核通过', {
            actionText: '撤销',
            onAction: function () {
              ap.auditStatus = 'pending';
              ap.isLive = false;
              ap.updatedAt = nowTimeLabel();
              persistPair(ap, true);
              render();
              toast('已撤销，' + (ap.code || '') + ' 已退回待审核');
            }
          });
        }
        break;
      case 'approve-all':
        var pendingToApprove = ST.pairedSets.filter(function (r) { return r.auditStatus === 'pending' && PM[r.mainPid]; });
        if (!pendingToApprove.length) { toast('当前没有待审核的搭配方案'); break; }
        openConfirmModal({
          title: '批量审核通过',
          message: '确定将全部 ' + pendingToApprove.length + ' 套待审核搭配方案一次性审核通过吗？',
          detail: '通过后这些方案将移入「已审核搭配」列表，可供运营随时发布至前台商城。',
          confirmText: '确认全部通过（' + pendingToApprove.length + ' 套）',
          danger: false,
          onConfirm: function () {
            var cnt = 0;
            var approvedIds = [];
            ST.pairedSets.forEach(function (r) {
              if (r.auditStatus === 'pending') {
                r.auditStatus = 'approved';
                r.updatedAt = nowTimeLabel();
                approvedIds.push(r.id);
                cnt++;
              }
            });
            ST.bundleChecked = {};
            ST.lastCheckedBundleId = null;
            bulkApproveApi(approvedIds);
            render();
            toast('已将 ' + cnt + ' 套待审核搭配全部审核通过');
          }
        });
        break;
      case 'reject-pair':
        var rj = ST.pairedSets.filter(function (x) { return x.id === recId; })[0];
        if (rj) {
          var prevLive = !!rj.isLive;
          rj.auditStatus = 'pending';
          rj.isLive = false;
          rj.updatedAt = nowTimeLabel();
          if (ST.bundleChecked) delete ST.bundleChecked[rj.id];
          persistPair(rj, true);
          render();
          toast('已将 ' + (rj.code || '') + ' 退回至「待审核」', {
            actionText: '撤销',
            onAction: function () {
              rj.auditStatus = 'approved';
              rj.isLive = prevLive;
              rj.updatedAt = nowTimeLabel();
              persistPair(rj, true);
              render();
              toast('已撤销退回，' + (rj.code || '') + ' 已恢复至已审核');
            }
          });
        }
        break;
      case 'open-pair-lib':
        ST.pairModal = {
          mainPid: pid,
          mainColor: defaultColorOf(pid),
          picks: [],
          pickColors: {},
          targetSetSize: Math.max(2, Math.min(5, Math.floor(Number(ST.todoAiSetSize) || 3))),
          kw: '',
          cat: 'all',
          name: PM[pid] ? PM[pid].title.slice(0, 8) + '自定义套装' : '自定义套装'
        };
        openPairLibraryModal();
        break;
      case 'pm-main-color':
        if (ST.pairModal) {
          var pmCid = +el.getAttribute('data-cid');
          var pmOpts = colorOptionsOf(PM[ST.pairModal.mainPid]);
          var pmHit = pmOpts.filter(function (c) { return String(c.id) === String(pmCid); })[0] || pmOpts[0];
          if (pmHit) ST.pairModal.mainColor = pmHit;
          openPairLibraryModal();
        }
        break;
      case 'pm-set-size':
        if (ST.pairModal) {
          var parsedPmSz = parseInt(v, 10);
          var nextPmSz = parsedPmSz === 0 ? 0 : Math.max(2, Math.min(5, parsedPmSz || 3));
          ST.pairModal.targetSetSize = nextPmSz;
          if (nextPmSz > 0 && ST.pairModal.picks.length > nextPmSz - 1) {
            var keepCnt = nextPmSz - 1;
            var trimmed = ST.pairModal.picks.slice(keepCnt);
            ST.pairModal.picks = ST.pairModal.picks.slice(0, keepCnt);
            trimmed.forEach(function (rid) {
              if (ST.pairModal.pickColors) delete ST.pairModal.pickColors[rid];
            });
            toast('已切换为 ' + nextPmSz + ' 件套，已保留前 ' + keepCnt + ' 件搭配品');
          }
          openPairLibraryModal();
        }
        break;
      case 'pm-cat':
        if (ST.pairModal) {
          ST.pairModal.cat = v || 'all';
          openPairLibraryModal();
        }
        break;
      case 'pm-toggle':
        if (ST.pairModal) {
          var pmPickCid = el.getAttribute('data-cid');
          var pOpts = colorOptionsOf(PM[pid]);
          var chosenC = pmPickCid ? pOpts.filter(function (c) { return String(c.id) === String(pmPickCid); })[0] : null;
          if (!ST.pairModal.pickColors) ST.pairModal.pickColors = {};
          var idx = ST.pairModal.picks.indexOf(pid);
          var maxMatch = ST.pairModal.targetSetSize > 0 ? (ST.pairModal.targetSetSize - 1) : 0;
          if (idx < 0 && maxMatch > 0 && ST.pairModal.picks.length >= maxMatch) {
            toast('当前已设为 ' + ST.pairModal.targetSetSize + ' 件套（主品 + ' + maxMatch + ' 件搭配品），请切换规格或先取消已选单品');
            break;
          }
          if (chosenC) {
            var curC = ST.pairModal.pickColors[pid];
            if (idx > -1 && curC && String(curC.id) === String(chosenC.id)) {
              ST.pairModal.picks.splice(idx, 1);
              delete ST.pairModal.pickColors[pid];
            } else {
              if (idx < 0) ST.pairModal.picks.push(pid);
              ST.pairModal.pickColors[pid] = chosenC;
            }
          } else {
            if (idx > -1) {
              ST.pairModal.picks.splice(idx, 1);
              delete ST.pairModal.pickColors[pid];
            } else {
              ST.pairModal.picks.push(pid);
              ST.pairModal.pickColors[pid] = pickHarmoniousColor(pid, ST.pairModal.mainColor && ST.pairModal.mainColor.name) || pOpts[0] || null;
            }
          }
          openPairLibraryModal();
        }
        break;
      case 'submit-pair-lib':
        if (!ST.pairModal) break;
        var pm = ST.pairModal;
        if (!pm.picks.length) { toast('请至少选择 1 件搭配单品颜色'); break; }
        if (pm.targetSetSize > 0 && pm.picks.length !== pm.targetSetSize - 1) {
          var needPm = pm.targetSetSize - 1;
          var diffPm = needPm - pm.picks.length;
          toast(diffPm > 0
            ? ('当前规格为 ' + pm.targetSetSize + ' 件套，还需选择 ' + diffPm + ' 件搭配品（也可切换规格或选「自由」）')
            : ('当前规格为 ' + pm.targetSetSize + ' 件套，最多选择 ' + needPm + ' 件搭配品'));
          break;
        }
        var finalPieces = pm.picks.length + 1;
        var finalMainColor = pm.mainColor || defaultColorOf(pm.mainPid);
        var finalMatchColors = {};
        pm.picks.forEach(function (mpid) {
          finalMatchColors[mpid] = (pm.pickColors && pm.pickColors[mpid]) || defaultColorOf(mpid);
        });
        var colorSuffix = finalMainColor ? ('（' + finalMainColor.name + '）') : '';
        var pmOutfitG = resolveOutfitGender(pm.mainPid, pm.picks);
        var pmMod = pickModelForProduct(pm.mainPid, pm.picks);
        var newRec = {
          id: 'ps_' + pm.mainPid + '_' + (finalMainColor ? finalMainColor.id + '_' : '') + pm.picks.join('_') + '_' + Date.now().toString(36).slice(-4),
          code: nextPairCode(),
          auditStatus: 'pending',
          mainPid: pm.mainPid,
          mainColor: finalMainColor,
          matchPids: pm.picks.slice(),
          matchColors: finalMatchColors,
          name: (pm.name || '').trim() || (PM[pm.mainPid] ? PM[pm.mainPid].title.slice(0, 8) + colorSuffix + ' ' + finalPieces + '件套' : '自定义套装'),
          tplName: formatTplNameForSetSize(ST.bundle.name, finalPieces),
          rate: ST.bundle.rate,
          source: 'manual',
          matchedModel: pmMod ? { code: pmMod.code || '', name: pmMod.name, region: pmMod.region || '台湾', gender: pmMod.gender, ageGroup: pmMod.ageGroup } : null,
          styleLabel: outfitGenderLabelZh(pmOutfitG) + ' · ' + finalPieces + '件套 · 按 SKU 颜色搭配',
          enabled: true,
          isLive: false,
          isMock: PM[pm.mainPid] ? PM[pm.mainPid].isMock !== false : false,
          aiMode: 'manual',
          updatedAt: nowTimeLabel()
        };
        ST.pairedSets.unshift(newRec);
        persistPair(newRec, false);
        ST.pairModal = null;
        closeModal();
        goPendingAudit({ clearFilter: true, skipFetch: true });
        toast('已生成「' + (finalMainColor ? finalMainColor.name : '') + '」' + finalPieces + '件套搭配 ' + newRec.code + '，已自动刷新至「套装搭配 · 待审核」', {
          actionText: '继续待搭配',
          onAction: goTodoProducts
        });
        break;
      case 'toast-action':
        var fnToast = toastActionFn;
        clearToast();
        if (typeof fnToast === 'function') fnToast();
        break;
      case 'toast-close':
        clearToast();
        break;
      case 'toggle-sidebar':
        ST.sidebarCollapsed = !ST.sidebarCollapsed;
        ST.sidebarManual = true;
        try { localStorage.setItem('gg_admin_side_collapsed', ST.sidebarCollapsed ? '1' : '0'); } catch (e) {}
        render();
        break;
      case 'todo-scope':
        ST.todoAiScope = 'all';
        render();
        break;
      case 'todo-strategy':
        ST.todoAiStrategy = ['balanced', 'threePiece', 'spotOnly', 'clearanceBoost'].indexOf(v) > -1 ? v : 'balanced';
        if (ST.todoAiStrategy === 'threePiece' && Number(ST.todoAiSetSize) < 3) ST.todoAiSetSize = 3;
        render();
        break;
      case 'todo-set-size':
        ST.todoAiSetSize = Math.max(2, Math.min(5, Math.floor(Number(v) || 3)));
        render();
        break;
      case 'todo-img-mode':
        ST.todoAiImageMode = (v === 'flatlay' || v === 'model') ? v : 'both';
        render();
        break;
      case 'todo-ai-count':
        ST.todoAiCount = Math.max(1, Math.min(30, Math.floor(Number(v) || 3)));
        render();
        break;
      case 'ai-batch-todo':
        if (ST.todoBatchLoading) break;
        var checkedMap = ST.todoFilter.checked || {};
        var checkedIds = Object.keys(checkedMap).filter(function (k) { return !!checkedMap[k]; }).map(Number).filter(function (n) { return n > 0; });
        var scope = 'all';
        var batchStrategy = ST.todoAiStrategy || 'balanced';
        var setSize = Math.max(2, Math.min(5, Math.floor(Number(ST.todoAiSetSize) || 3)));
        var imgMode = ST.todoAiImageMode || 'both';
        var countInp = document.getElementById('todo_ai_count');
        if (countInp) ST.todoAiCount = Math.max(1, Math.min(30, Math.floor(Number(countInp.value) || 3)));
        var totalCount = Math.max(1, Math.min(30, Math.floor(Number(ST.todoAiCount) || 3)));
        if (localProductTotalCount() < 2) {
          toast('当前商品库商品不足 2 款，请先在「商品管理」中同步商品入库');
          break;
        }
        var modeLbl = imgMode === 'both' ? '摆拍图 + 模特图' : (imgMode === 'flatlay' ? '摆拍图' : '模特图');
        var scopeLbl = checkedIds.length ? ('已选 ' + checkedIds.length + ' 款 · 全库配搭') : '全库商品';
        if (HAS_API) {
          startBatchProgress({ totalCount: totalCount, setSize: setSize, modeLbl: modeLbl, scopeLbl: scopeLbl });
          render();
          API.batchPair({
            productIds: checkedIds,
            fullCatalogTargets: checkedIds.length === 0,
            scope: 'all',
            listPids: [],
            imageMode: imgMode,
            totalCount: totalCount,
            setSize: setSize,
            strategy: batchStrategy,
            mode: checkedIds.length === 1 ? 'hero' : (checkedIds.length >= 2 ? 'scope' : 'catalog')
          }).then(function (res) {
            if (ST.todoBatchProgress) {
              ST.todoBatchProgress.stage = 2;
              ST.todoBatchProgress.pct = 100;
              updateBatchProgressDom();
            }
            var hasRefs = Boolean(res && Array.isArray(res.referencedProducts));
            syncPairedSetsFromPayload(res);
            ST.todoFilter.checked = {};
            var cntCreated = (res && Array.isArray(res.created)) ? res.created.length : 0;
            var engineLbl = (res && res.mode === 'live') ? 'AI 实时' : '全池规则引擎';
            var scannedTxt = (res && res.recallStats && res.recallStats.scannedCount) ? (' · 扫描全库 ' + res.recallStats.scannedCount + ' 款') : '';
            var vecTxt = (res && res.embeddingUsed)
              ? (res.embeddingMode === 'live' ? ' · AI向量召回' : ' · 语义向量召回')
              : '';
            var warnTxt = (res && Array.isArray(res.warnings) && res.warnings.length) ? ('（提示：' + res.warnings[0] + '）') : '';
            setTimeout(function () {
              stopBatchProgress();
              if (cntCreated > 0) {
                goPendingAudit({ clearFilter: true, skipFetch: hasRefs });
                toast(engineLbl + '（' + scopeLbl + scannedTxt + vecTxt + ' · ' + setSize + '件套 · ' + modeLbl + '）已优选生成 ' + cntCreated + ' 套搭配，已自动刷新至「套装搭配 · 待审核」' + warnTxt, {
                  actionText: '继续待搭配',
                  onAction: goTodoProducts
                });
              } else {
                render();
                toast(engineLbl + '（' + scopeLbl + scannedTxt + vecTxt + ' · ' + setSize + '件套 · ' + modeLbl + '）未生成新的搭配' + warnTxt);
              }
            }, 320);
          }).catch(function (err) {
            stopBatchProgress();
            render();
            apiFailToast('优选生成搭配', err);
          });
          break;
        }
        var offlineTargets = checkedIds.length
          ? checkedIds.map(function (id) { return PM[id]; }).filter(Boolean)
          : D.products.slice();
        if (!offlineTargets.length) { toast('当前商品库暂无可搭配的商品'); break; }
        startBatchProgress({ totalCount: totalCount, setSize: setSize, modeLbl: modeLbl, scopeLbl: scopeLbl });
        render();
        setTimeout(function () {
          if (ST.todoBatchProgress) {
            ST.todoBatchProgress.stage = 1;
            ST.todoBatchProgress.pct = 62;
            updateBatchProgressDom();
          }
          setTimeout(function () {
            var pickedPairs = buildBestAiPairsOffline(offlineTargets, 'all', D.products.map(function (p) { return p.id; }), imgMode, totalCount, setSize);
            pickedPairs.forEach(function (rec) {
              ST.pairedSets.unshift(rec);
              persistPair(rec, false);
            });
            if (ST.todoBatchProgress) {
              ST.todoBatchProgress.stage = 2;
              ST.todoBatchProgress.pct = 100;
              updateBatchProgressDom();
            }
            ST.todoFilter.checked = {};
            setTimeout(function () {
              stopBatchProgress();
              if (!pickedPairs.length) {
                render();
                toast('全库中同性别可组合商品不足，未能生成 ' + setSize + ' 件套，请调小件数或同步更多商品');
              } else {
                goPendingAudit({ clearFilter: true, skipFetch: true });
                toast('离线规则已从全库优选生成 ' + pickedPairs.length + '/' + totalCount + ' 套（' + setSize + '件套），已自动刷新至「套装搭配 · 待审核」', {
                  actionText: '继续待搭配',
                  onAction: goTodoProducts
                });
              }
            }, 220);
          }, 260);
        }, 240);
        break;
      case 'open-create':
        ST.nav = 'bundles';
        ST.view = 'pick-main';
        ST.libFilter = { kw: '', cat: 'all' };
        ST.detailMainPid = null;
        ST.editingId = null;
        render();
        window.scrollTo(0, 0);
        break;
      case 'lib-cat':
        ST.libFilter.cat = v || 'all';
        render();
        break;
      case 'pick-main-start':
        var startCid = el.getAttribute('data-cid');
        var startOpts = colorOptionsOf(PM[pid]);
        var startColor = startCid ? (startOpts.filter(function (c) { return String(c.id) === String(startCid); })[0] || startOpts[0]) : startOpts[0];
        ST.view = 'create';
        ST.mode = 'ai';
        ST.editingId = null;
        ST.draftName = '';
        ST.draftSource = 'ai';
        ST.ai.mainPid = pid;
        ST.previewMainPid = pid;
        ST.previewMainColor = startColor || null;
        ST.previewPicks = {};
        ST.previewSlotColors = {};
        ST.ai.appliedId = null;
        render();
        window.scrollTo(0, 0);
        break;
      case 'back-list':
        ST.nav = 'bundles';
        ST.view = 'list';
        ST.detailMainPid = null;
        ST.editingId = null;
        render();
        if (HAS_API) refreshPairedSetsFromServer();
        window.scrollTo(0, 0);
        break;
      case 'save-back':
        var saved = upsertCurrentComboToList(false);
        ST.nav = 'bundles';
        ST.view = 'list';
        ST.editingId = null;
        if (saved) {
          ST.auditTab = saved.auditStatus === 'pending' ? 'pending' : 'approved';
          ST.listFilter = { kw: '', cat: 'all', minPrice: '', maxPrice: '' };
        }
        render();
        window.scrollTo(0, 0);
        toast(saved ? '已保存「' + saved.name + '」（' + saved.code + '），已自动刷新至套装搭配' : '已返回搭配列表');
        break;
      case 'edit-pair':
        var editRec = ST.pairedSets.filter(function (x) { return x.id === recId; })[0];
        if (editRec) {
          closeModal();
          applyPairToEditor(editRec);
          ST.nav = 'bundles';
          ST.view = 'create';
          ST.mode = editRec.source === 'manual' ? 'manual' : 'ai';
          render();
          window.scrollTo(0, 0);
        }
        break;
      case 'publish-pair':
        var pubRec = ST.pairedSets.filter(function (x) { return x.id === recId; })[0];
        if (pubRec) publishConfig(pubRec);
        break;
      case 'del-pair':
        var delRec = ST.pairedSets.filter(function (x) { return x.id === recId; })[0];
        openConfirmModal({
          title: '删除搭配方案',
          message: '确定要删除搭配方案' + (delRec ? '「' + (delRec.code ? delRec.code + ' · ' : '') + delRec.name + '」' : '') + '吗？',
          detail: delRec && delRec.isLive
            ? '注意：该搭配当前正在「前台生效」展示中，删除后将从搭配列表移除，此操作无法撤销。'
            : '删除后无法恢复该条搭配记录。',
          confirmText: '确认删除',
          danger: true,
          onConfirm: function () {
            ST.pairedSets = ST.pairedSets.filter(function (x) { return x.id !== recId; });
            if (ST.bundleChecked) delete ST.bundleChecked[recId];
            removePairApi(recId);
            render();
            toast('已删除该条搭配记录');
          }
        });
        break;
      case 'clear-filter':
        ST.listFilter = { kw: '', cat: 'all', minPrice: '', maxPrice: '' };
        ST.listPriceOpen = false;
        render();
        break;
      case 'clear-search':
        var clearTarget = el.getAttribute('data-target') || '';
        if (clearTarget === 'list_kw') ST.listFilter.kw = '';
        else if (clearTarget === 'ext_kw') {
          ST.extFilter.kw = '';
          ST.extFilter.page = 1;
          if (HAS_API) fetchExtProductsPage(true, true);
        }
        else if (clearTarget === 'todo_kw') {
          ST.todoFilter.kw = '';
          ST.todoFilter.page = 1;
          ST.todoFilter.checked = {};
          if (HAS_API) fetchTodoProductsPage(true, true);
        }
        else if (clearTarget === 'lib_kw') ST.libFilter.kw = '';
        else if (clearTarget === 'model_kw') ST.modelFilter.kw = '';
        else if (clearTarget === 'snail_kw') {
          ST.snailFilter.kw = '';
          ST.snailFilter.page = 1;
          if (HAS_API) refreshWoniugouCatalog(true, true);
        }
        else if (clearTarget === 'prod_kw') {
          ST.prodFilter.kw = '';
          ST.prodFilter.page = 1;
          if (HAS_API) fetchLocalProductsPage(true, true);
        }
        else if (clearTarget === 'aic_catalog_kw') { syncAiFormToState(); ST.aiCatalogKw = ''; }
        else if (clearTarget === 'order_kw') ST.orderFilter.kw = '';
        else if (clearTarget === 'user_kw') ST.userFilter.kw = '';
        else if (clearTarget === 'raw_kw' && RAW) { RAW.handleClearSearch('raw_kw'); break; }
        else if (clearTarget === 'gght_reco_kw' && GGHT) { GGHT.handleClearSearch('gght_reco_kw'); break; }
        else if ((clearTarget === 'pt_kw' || clearTarget === 'pt_set_kw') && PTEST) { PTEST.handleClearSearch(clearTarget); break; }
        else if ((clearTarget === 'adf_kw' || clearTarget === 'adf_pkg_kw') && ADAUTO) { ADAUTO.handleClearSearch(clearTarget); break; }
        render();
        var clearedInp = clearTarget ? document.getElementById(clearTarget) : null;
        if (clearedInp) clearedInp.focus();
        break;
      case 'list-cat-pill':
        ST.listFilter.cat = v || 'all';
        render();
        break;
      case 'toggle-list-price':
        ST.listPriceOpen = !ST.listPriceOpen;
        render();
        break;
      case 'list-price-preset':
        ST.listFilter.minPrice = el.getAttribute('data-min') || '';
        ST.listFilter.maxPrice = el.getAttribute('data-max') || '';
        ST.listPriceOpen = true;
        render();
        break;
      case 'manual-rate-preset':
        ST.bundle.rate = clampPairRate(v, 0.8);
        markDirty();
        render();
        break;
      case 'copy-text':
        copyText(el.getAttribute('data-copy') || '');
        break;
      case 'open-cmd':
        openCommandPalette();
        break;
      case 'close-cmd':
        if (!el.classList.contains('cmd-mask') || e.target === el) closeCommandPalette();
        break;
      case 'open-shortcuts':
        openShortcutsModal();
        break;
      case 'quick-edit-pair':
        openBundleQuickEditDrawer(recId);
        break;
      case 'qe-rate-preset':
        var qeRateInp = document.getElementById('qe_rate');
        if (qeRateInp && v) {
          qeRateInp.value = v;
          updateQuickEditDom('preset');
        }
        break;
      case 'qe-save':
        saveQuickEditDrawer(recId || ST.quickEditId);
        break;
      case 'open-discount-one':
        openDiscountModal({ mode: 'single', id: recId });
        break;
      case 'open-discount-bulk':
        openDiscountModal({ mode: 'bulk' });
        break;
      case 'dm-scope':
        if (ST.discountModal && v) {
          ST.discountModal.scope = v;
          updateDiscountModalDom('scope');
        }
        break;
      case 'dm-rate-preset':
        if (ST.discountModal && v) {
          ST.discountModal.rate = clampPairRate(v, 0.8);
          updateDiscountModalDom('preset');
        }
        break;
      case 'dm-apply':
        applyDiscountModal();
        break;
      case 'open-fast-review':
        openFastReviewModal(recId || null);
        break;
      case 'rev-prev':
        if (ST.reviewQueue && ST.reviewQueue.idx > 0) {
          ST.reviewQueue.idx--;
          renderFastReviewCurrent();
        }
        break;
      case 'rev-next':
        if (ST.reviewQueue && ST.reviewQueue.idx < ST.reviewQueue.ids.length - 1) {
          ST.reviewQueue.idx++;
          renderFastReviewCurrent();
        }
        break;
      case 'rev-approve':
        fastReviewApprove();
        break;
      case 'rev-delete':
        fastReviewDelete();
        break;
      case 'rev-edit':
        fastReviewEdit();
        break;
      case 'bulk-bundle-approve':
        var bChk = ST.bundleChecked || {};
        var bApproveRecs = filteredBundleRows('pending').filter(function (r) { return !!bChk[r.id]; });
        if (!bApproveRecs.length) { toast('请先勾选待审核搭配'); break; }
        var bApproveIds = [];
        bApproveRecs.forEach(function (r) {
          r.auditStatus = 'approved';
          r.updatedAt = nowTimeLabel();
          bApproveIds.push(r.id);
        });
        ST.bundleChecked = {};
        ST.lastCheckedBundleId = null;
        bulkApproveApi(bApproveIds);
        render();
        toast('已批量审核通过 ' + bApproveRecs.length + ' 套搭配');
        break;
      case 'bulk-bundle-enable':
      case 'bulk-bundle-disable':
        var nextEn = act === 'bulk-bundle-enable';
        var bToggleChk = ST.bundleChecked || {};
        var bToggleRecs = filteredBundleRows('approved').filter(function (r) { return !!bToggleChk[r.id]; });
        if (!bToggleRecs.length) { toast('请先勾选搭配方案'); break; }
        bToggleRecs.forEach(function (r) {
          r.enabled = nextEn;
          r.updatedAt = nowTimeLabel();
          persistPair(r, true);
        });
        ST.bundleChecked = {};
        ST.lastCheckedBundleId = null;
        render();
        toast((nextEn ? '已批量启用 ' : '已批量停用 ') + bToggleRecs.length + ' 套搭配');
        break;
      case 'bulk-bundle-reject':
        var bRejChk = ST.bundleChecked || {};
        var bRejRecs = filteredBundleRows('approved').filter(function (r) { return !!bRejChk[r.id]; });
        if (!bRejRecs.length) { toast('请先勾选搭配方案'); break; }
        bRejRecs.forEach(function (r) {
          r.auditStatus = 'pending';
          r.isLive = false;
          r.updatedAt = nowTimeLabel();
          persistPair(r, true);
        });
        ST.bundleChecked = {};
        ST.lastCheckedBundleId = null;
        render();
        toast('已将 ' + bRejRecs.length + ' 套搭配退回待审核');
        break;
      case 'bulk-bundle-delete':
        var bDelChk = ST.bundleChecked || {};
        var bDelRecs = filteredBundleRows(ST.auditTab).filter(function (r) { return !!bDelChk[r.id]; });
        if (!bDelRecs.length) { toast('请先勾选搭配方案'); break; }
        var bDelIds = bDelRecs.map(function (r) { return r.id; });
        openConfirmModal({
          title: '批量删除搭配方案',
          message: '确定永久删除已选中的 ' + bDelIds.length + ' 套搭配方案吗？',
          detail: '删除后无法恢复，包含正在前台展示的搭配也会被移除。',
          confirmText: '确认删除（' + bDelIds.length + ' 套）',
          danger: true,
          onConfirm: function () {
            var delSet = {};
            bDelIds.forEach(function (id) { delSet[id] = true; removePairApi(id); });
            ST.pairedSets = ST.pairedSets.filter(function (r) { return !delSet[r.id]; });
            ST.bundleChecked = {};
            ST.lastCheckedBundleId = null;
            render();
            toast('已批量删除 ' + bDelIds.length + ' 套搭配');
          }
        });
        break;
      case 'bulk-bundle-clear':
        ST.bundleChecked = {};
        ST.lastCheckedBundleId = null;
        render();
        break;
      case 'bulk-todo-ext-add':
      case 'bulk-todo-ext-remove':
        var addExt = act === 'bulk-todo-ext-add';
        var tdChk = ST.todoFilter.checked || {};
        var tdTargets = filteredTodoProducts().filter(function (p) { return !!tdChk[p.id]; });
        if (!tdTargets.length) { toast('请先勾选商品'); break; }
        var changedExt = 0;
        tdTargets.forEach(function (p) {
          var exists = ST.extLibPids.indexOf(p.id) > -1;
          if (addExt && !exists) {
            ST.extLibPids.push(p.id);
            setExtLibApi(p.id, true);
            changedExt++;
          } else if (!addExt && exists) {
            ST.extLibPids = ST.extLibPids.filter(function (x) { return x !== p.id; });
            setExtLibApi(p.id, false);
            changedExt++;
          }
        });
        ST.todoFilter.checked = {};
        ST.lastCheckedTodoPid = null;
        render();
        toast(changedExt
          ? (addExt ? '已将 ' + changedExt + ' 款商品加入扩展搭配库' : '已将 ' + changedExt + ' 款商品移出扩展搭配库')
          : (addExt ? '选中商品均已在扩展搭配库中' : '选中商品均不在扩展搭配库中'));
        break;
      case 'bulk-todo-clear':
        ST.todoFilter.checked = {};
        ST.lastCheckedTodoPid = null;
        render();
        break;
      case 'bulk-snail-clear':
        ST.snailFilter.checked = {};
        ST.lastCheckedSnailPid = null;
        render();
        break;
      case 'model-gender-pill':
        ST.modelFilter.gender = v || 'all';
        render();
        break;
      case 'clear-model-filter':
        ST.modelFilter.region = 'all';
        ST.modelFilter.ageGroup = 'all';
        ST.modelFilter.occupation = 'all';
        ST.modelFilter.heightRange = 'all';
        ST.modelFilter.bodyType = 'all';
        ST.modelFilter.interest = 'all';
        render();
        break;
      case 'snail-status-pill':
        ST.snailFilter.status = v || 'all';
        render();
        break;
      case 'prod-source-pill':
        ST.prodFilter.source = v || 'all';
        ST.prodFilter.page = 1;
        if (HAS_API) fetchLocalProductsPage(true, false);
        else render();
        break;
      case 'order-status-pill':
        ST.orderFilter.status = v || 'all';
        render();
        break;
      case 'mode': ST.mode = v; render(); break;
      case 'publish': publishConfig(); break;
      case 'reset-all':
        openConfirmModal({
          title: '恢复系统默认数据',
          message: '确定要重置当前搭配与编辑配置，恢复为系统初始示例数据吗？',
          detail: '此操作将覆盖当前未保存的搭配槽位、折扣及默认配置，请谨慎确认。',
          confirmText: '确认恢复默认',
          danger: true,
          onConfirm: function () { resetToDefault(); }
        });
        break;
      case 'confirm-modal-ok':
        var confirmFn = pendingConfirmFn;
        closeModal();
        if (typeof confirmFn === 'function') confirmFn();
        break;
      case 'close-modal':
        if ((!el.classList.contains('modal-mask') && !el.classList.contains('drawer-mask')) || e.target === el) closeModal();
        break;
      case 'close-preview-modal':
        if ((!el.classList.contains('modal-mask') && !el.classList.contains('drawer-mask')) || e.target === el) closePreviewModal();
        break;
      case 'close-top-modal':
        if ((!el.classList.contains('modal-mask') && !el.classList.contains('drawer-mask')) || e.target === el) closeTopModal();
        break;
      case 'close-lightbox-modal':
        if ((!el.classList.contains('modal-mask') && !el.classList.contains('drawer-mask')) || e.target === el) closeLightboxModal();
        break;
      case 'pv-pick':
        ST.previewPicks[sIdx] = pid;
        if (ST.previewSlotColors) delete ST.previewSlotColors[sIdx];
        render();
        break;
      case 'pv-pick-color':
        var pcCid = el.getAttribute('data-cid');
        var pcOpts = colorOptionsOf(PM[pid]);
        var pcHit = pcOpts.filter(function (c) { return String(c.id) === String(pcCid); })[0] || pcOpts[0];
        ST.previewPicks[sIdx] = pid;
        if (!ST.previewSlotColors) ST.previewSlotColors = {};
        if (pcHit) ST.previewSlotColors[sIdx] = pcHit;
        render();
        break;
      case 'ai-main-color':
        var amCid = el.getAttribute('data-cid');
        var amOpts = colorOptionsOf(PM[ST.ai.mainPid]);
        var amHit = amOpts.filter(function (c) { return String(c.id) === String(amCid); })[0] || amOpts[0];
        if (amHit) ST.previewMainColor = amHit;
        render();
        break;
      case 'ai-main':
        ST.ai.mainPid = pid;
        ST.previewMainPid = pid;
        ST.previewMainColor = defaultColorOf(pid);
        ST.previewPicks = {};
        ST.previewSlotColors = {};
        render();
        break;
      case 'ai-style':
        ST.ai.style = v;
        render();
        break;
      case 'ai-strategy':
        ST.ai.strategy = ['balanced', 'threePiece', 'spotOnly', 'clearanceBoost'].indexOf(v) > -1 ? v : 'balanced';
        if (ST.ai.strategy === 'threePiece' && Number(ST.ai.setSize) < 3) ST.ai.setSize = 3;
        render();
        break;
      case 'ai-toggle-attr':
        ST.ai.filterOpen = !ST.ai.filterOpen;
        render();
        break;
      case 'ai-attr-clear':
        ST.ai.attrFilter = { season: '', colorTone: '', minPrice: '', maxPrice: '' };
        ST.ai.stylePreference = '';
        render();
        break;
      case 'ai-scope':
        ST.ai.scope = 'all';
        render();
        break;
      case 'ai-set-size':
        ST.ai.setSize = Math.max(2, Math.min(5, Math.floor(Number(v) || 3)));
        render();
        break;
      case 'ai-run':
        fetchAiPlans(true);
        break;
      case 'ai-apply':
      case 'ai-to-manual':
        var planId = el.getAttribute('data-plan');
        var planPool = (ST.ai.plans && ST.ai.plans.length) ? ST.ai.plans : (HAS_API ? [] : generateAiPlans());
        var plan = planPool.filter(function (x) { return x.id === planId; })[0];
        if (plan) applyAiPlan(plan, act === 'ai-to-manual');
        break;
      case 'slot-add':
        ST.bundle.slots.push({ name: '新槽位', pool: [] });
        markDirty(); render(); toast('已新增槽位，点击「+ 添加商品」即可选品');
        break;
      case 'slot-del':
        var delSlot = ST.bundle.slots[sIdx];
        var delSlotIdx = sIdx;
        openConfirmModal({
          title: '删除搭配槽位',
          message: '确定要删除槽位「' + (delSlot ? delSlot.name : ('槽位 ' + (delSlotIdx + 1))) + '」吗？',
          detail: delSlot && delSlot.pool && delSlot.pool.length
            ? '该槽位当前包含 ' + delSlot.pool.length + ' 款候选商品，删除后这些槽位配置将被移除。'
            : '删除后该槽位将从当前套装模板中移除。',
          confirmText: '确认删除槽位',
          danger: true,
          onConfirm: function () {
            ST.bundle.slots.splice(delSlotIdx, 1);
            ST.previewPicks = {};
            markDirty(); render(); toast('已删除槽位');
          }
        });
        break;
      case 'open-picker':
        openProductPicker(sIdx, '');
        break;
      case 'pk-toggle':
        var slot = ST.bundle.slots[sIdx];
        if (!slot) break;
        if (slot.pool.indexOf(pid) > -1) slot.pool = slot.pool.filter(function (x) { return x !== pid; });
        else slot.pool.push(pid);
        markDirty();
        var kwEl = document.getElementById('pk_kw');
        var curKw = kwEl ? kwEl.value : '';
        render();
        openProductPicker(sIdx, curKw);
        break;
      case 'pool-pin':
        var pi = +el.getAttribute('data-i');
        var parr = ST.bundle.slots[sIdx].pool;
        parr.unshift(parr.splice(pi, 1)[0]);
        markDirty(); render(); toast('已置顶为默认首推');
        break;
      case 'pool-move':
        var mi = +el.getAttribute('data-i'), md = +el.getAttribute('data-d');
        var marr = ST.bundle.slots[sIdx].pool;
        var mt = mi + md;
        if (mt >= 0 && mt < marr.length) { var sw = marr[mi]; marr[mi] = marr[mt]; marr[mt] = sw; markDirty(); render(); }
        break;
      case 'pool-remove':
        ST.bundle.slots[sIdx].pool = ST.bundle.slots[sIdx].pool.filter(function (x) { return x !== pid; });
        markDirty(); render(); toast('已从槽位移出');
        break;
      case 'zoom-look':
        var url = el.getAttribute('data-url'), key = el.getAttribute('data-key');
        var zoomTitle = el.getAttribute('data-title') || '整套上身效果图预览';
        openLightboxModal(
          '<div class="modal-hd"><h3>' + esc(zoomTitle) + (key ? ' <span class="tag tag-gray">' + esc(key) + '</span>' : '') + '</h3><button type="button" class="modal-close" data-act="close-lightbox-modal">×</button></div>' +
          '<div class="modal-bd" style="text-align:center;background:#ececec;padding:12px"><img src="' + esc(url) + '" style="max-width:100%;max-height:74vh;margin:0 auto;border-radius:8px;display:block"></div>',
          { wide: true }
        );
        break;
      case 'open-add-look':
        openAddLookModal();
        break;
      case 'save-add-look':
        var p1 = +document.getElementById('ml_p1').value;
        var p2 = +document.getElementById('ml_p2').value;
        var p3 = +document.getElementById('ml_p3').value;
        var lu = document.getElementById('ml_url').value.trim();
        if (p1 === p2) { toast('主服装与搭配外套不能相同'); break; }
        if (!lu) { toast('请填写图片路径'); break; }
        var lk = [p1, p2, p3].sort(function (a, b) { return a - b; }).join('_');
        ST.outfitLooks[lk] = lu;
        markDirty(); closeModal(); render(); toast('已新增组合上身图：' + lk);
        break;
      default:
        if (RAW && RAW.handleClick(act, el, e)) break;
        if (GGHT && GGHT.handleClick(act, el, e)) break;
        if (NB && NB.handleClick(act, el, e)) break;
        if (PTEST && PTEST.handleClick(act, el, e)) break;
        if (ADAUTO && ADAUTO.handleClick(act, el, e)) break;
        break;
    }
  });

  function syncTodoBatchCountUi(rawVal) {
    var parsed = Math.floor(Number(rawVal));
    var aiCount = Math.max(1, Math.min(30, parsed || 3));
    ST.todoAiCount = aiCount;
    var setSize = Math.max(2, Math.min(5, Math.floor(Number(ST.todoAiSetSize) || 3)));
    var pills = document.querySelectorAll('[data-act="todo-ai-count"]');
    for (var i = 0; i < pills.length; i++) {
      var pv = Number(pills[i].getAttribute('data-v'));
      pills[i].classList.toggle('on', pv === aiCount);
    }
    var checkedMap = ST.todoFilter.checked || {};
    var checkedCount = Object.keys(checkedMap).filter(function (k) { return !!checkedMap[k]; }).length;
    var targetDesc = checkedCount
      ? ('已选 ' + checkedCount + ' 款 · 全库配搭')
      : ('全库 ' + money(localProductTotalCount()) + ' 款');
    var btnEl = document.getElementById('ai_batch_todo_btn');
    if (btnEl && !ST.todoBatchLoading) {
      btnEl.innerHTML = ico('sparkles', 'sm') + ' AI 生成 ' + aiCount + ' 套 · ' + setSize + '件套（' + targetDesc + '）';
    }
    var bulkAiBtn = document.querySelector('.bulk-bar [data-act="ai-batch-todo"]');
    if (bulkAiBtn && !ST.todoBatchLoading) {
      bulkAiBtn.innerHTML = ico('sparkles', 'sm') + ' AI 生成 ' + aiCount + ' 套（' + setSize + '件套 · 全库搭配）';
    }
    return aiCount;
  }

  function scheduleSearchRender(t, applyFn, renderFn, immediate) {
    if (!t || !t.id) return;
    if (isImeComposing && !immediate) return;
    var targetId = t.id;
    var run = function () {
      searchDebounceTimer = null;
      var cur = document.getElementById(targetId);
      if (!cur) return;
      var val = cur.value;
      var selStart = null, selEnd = null;
      try { selStart = cur.selectionStart; selEnd = cur.selectionEnd; } catch (err) {}
      applyFn(val);
      renderFn(val);
      var next = document.getElementById(targetId);
      if (next) {
        next.focus();
        if (selStart != null && selEnd != null) {
          try { next.setSelectionRange(selStart, selEnd); } catch (err) {}
        }
      }
    };
    if (searchDebounceTimer) { clearTimeout(searchDebounceTimer); searchDebounceTimer = null; }
    if (immediate) run();
    else searchDebounceTimer = setTimeout(run, 160);
  }

  function scheduleServerProdSearch(timerKey, inputId, filterObj, fetchFn, immediate) {
    if (window[timerKey]) { clearTimeout(window[timerKey]); window[timerKey] = null; }
    if (isImeComposing && !immediate) return;
    var run = function () {
      window[timerKey] = null;
      var el = document.getElementById(inputId);
      if (el) filterObj.kw = el.value;
      filterObj.page = 1;
      if (filterObj.checked) filterObj.checked = {};
      fetchFn(true, true);
    };
    if (immediate) run();
    else window[timerKey] = setTimeout(run, 320);
  }

  function handleSearchInput(t, immediate) {
    if (!t || !t.id) return false;
    switch (t.id) {
      case 'aic_catalog_kw':
        scheduleSearchRender(t, function (v) { syncAiFormToState(); ST.aiCatalogKw = v; }, render, immediate);
        return true;
      case 'list_kw':
        scheduleSearchRender(t, function (v) { ST.listFilter.kw = v; }, render, immediate);
        return true;
      case 'list_min_p':
        scheduleSearchRender(t, function (v) { ST.listFilter.minPrice = v; }, render, immediate);
        return true;
      case 'list_max_p':
        scheduleSearchRender(t, function (v) { ST.listFilter.maxPrice = v; }, render, immediate);
        return true;
      case 'lib_kw':
        scheduleSearchRender(t, function (v) { ST.libFilter.kw = v; }, render, immediate);
        return true;
      case 'todo_kw':
        if (HAS_API) {
          ST.todoFilter.kw = t.value;
          scheduleServerProdSearch('__todoKwTimer', 'todo_kw', ST.todoFilter, fetchTodoProductsPage, immediate);
        } else {
          scheduleSearchRender(t, function (v) { ST.todoFilter.kw = v; ST.todoFilter.page = 1; }, render, immediate);
        }
        return true;
      case 'ext_kw':
        if (HAS_API) {
          ST.extFilter.kw = t.value;
          scheduleServerProdSearch('__extKwTimer', 'ext_kw', ST.extFilter, fetchExtProductsPage, immediate);
        } else {
          scheduleSearchRender(t, function (v) { ST.extFilter.kw = v; ST.extFilter.page = 1; }, render, immediate);
        }
        return true;
      case 'ext_m_kw':
        scheduleSearchRender(t, function () {}, function (v) { openAddExtLibModal(v); }, immediate);
        return true;
      case 'snail_kw':
        if (HAS_API) {
          ST.snailFilter.kw = t.value;
          if (window.__snailKwTimer) { clearTimeout(window.__snailKwTimer); window.__snailKwTimer = null; }
          if (isImeComposing && !immediate) return true;
          var runSnailSearch = function () {
            window.__snailKwTimer = null;
            var elKw = document.getElementById('snail_kw');
            if (elKw) ST.snailFilter.kw = elKw.value;
            refreshWoniugouCatalog(true, true);
          };
          if (immediate) runSnailSearch();
          else window.__snailKwTimer = setTimeout(runSnailSearch, 420);
        } else {
          scheduleSearchRender(t, function (v) { ST.snailFilter.kw = v; }, render, immediate);
        }
        return true;
      case 'prod_kw':
        if (HAS_API) {
          ST.prodFilter.kw = t.value;
          scheduleServerProdSearch('__prodKwTimer', 'prod_kw', ST.prodFilter, fetchLocalProductsPage, immediate);
        } else {
          scheduleSearchRender(t, function (v) { ST.prodFilter.kw = v; ST.prodFilter.page = 1; }, render, immediate);
        }
        return true;
      case 'model_kw':
        scheduleSearchRender(t, function (v) { ST.modelFilter.kw = v; }, render, immediate);
        return true;
      case 'order_kw':
        scheduleSearchRender(t, function (v) { ST.orderFilter.kw = v; }, render, immediate);
        return true;
      case 'user_kw':
        scheduleSearchRender(t, function (v) { ST.userFilter.kw = v; }, render, immediate);
        return true;
      case 'raw_kw':
        return !!(RAW && RAW.handleSearchInput(t, immediate));
      case 'gght_reco_kw':
        return !!(GGHT && GGHT.handleSearchInput(t, immediate));
      case 'pt_kw':
      case 'pt_set_kw':
      case 'pt_pick_kw':
        return !!(PTEST && PTEST.handleSearchInput(t, immediate));
      case 'adf_kw':
      case 'adf_pkg_kw':
      case 'adf_pick_kw':
        return !!(ADAUTO && ADAUTO.handleSearchInput(t, immediate));
      case 'pm_kw':
        if (ST.pairModal) {
          scheduleSearchRender(t, function (v) { if (ST.pairModal) ST.pairModal.kw = v; }, function () { if (ST.pairModal) openPairLibraryModal(); }, immediate);
        }
        return true;
      case 'pk_kw':
        var ps = +t.getAttribute('data-pk-slot');
        scheduleSearchRender(t, function () {}, function (v) { openProductPicker(ps, v); }, immediate);
        return true;
      default:
        return false;
    }
  }

  /* ---------- Shift+Click 区间多选辅助 ---------- */
  var lastShiftHeld = false;
  document.addEventListener('mousedown', function (e) {
    lastShiftHeld = !!e.shiftKey;
  }, true);

  function applyRangeSelection(orderedIds, checkedMap, lastId, currentId, isChecked) {
    if (lastShiftHeld && lastId !== null && lastId !== undefined) {
      var i1 = orderedIds.indexOf(lastId);
      var i2 = orderedIds.indexOf(currentId);
      if (i1 > -1 && i2 > -1) {
        var lo = Math.min(i1, i2);
        var hi = Math.max(i1, i2);
        for (var k = lo; k <= hi; k++) {
          if (isChecked) checkedMap[orderedIds[k]] = true;
          else delete checkedMap[orderedIds[k]];
        }
        return;
      }
    }
    if (isChecked) checkedMap[currentId] = true;
    else delete checkedMap[currentId];
  }

  document.addEventListener('compositionstart', function () {
    isImeComposing = true;
    if (searchDebounceTimer) { clearTimeout(searchDebounceTimer); searchDebounceTimer = null; }
  });
  document.addEventListener('compositionend', function (e) {
    isImeComposing = false;
    handleSearchInput(e.target, true);
  });

  document.addEventListener('input', function (e) {
    var t = e.target;
    if (PTEST && PTEST.handleInput && PTEST.handleInput(t)) return;
    if (ADAUTO && ADAUTO.handleInput && ADAUTO.handleInput(t)) return;
    var bind = t.getAttribute('data-bind');
    if (t.id === 'qe_rate') {
      updateQuickEditDom('range');
      return;
    }
    if (t.id === 'qe_rate_zhe') {
      if (t.value !== '') {
        var qr = document.getElementById('qe_rate');
        if (qr) qr.value = String(zheToRate(t.value, parseFloat(qr.value) || 0.8));
        updateQuickEditDom('zhe');
      }
      return;
    }
    if (t.id === 'dm_rate_range') {
      if (ST.discountModal) {
        ST.discountModal.rate = clampPairRate(t.value, 0.8);
        updateDiscountModalDom('range');
      }
      return;
    }
    if (t.id === 'dm_rate_zhe') {
      if (ST.discountModal && t.value !== '') {
        ST.discountModal.rate = zheToRate(t.value, ST.discountModal.rate);
        updateDiscountModalDom('zhe');
      }
      return;
    }
    if (t.id === 'todo_ai_count') {
      if (t.value !== '') syncTodoBatchCountUi(t.value);
      return;
    }
    if (t.id === 'aic_api_key') { ST.aiDraftApiKey = t.value; return; }
    if (bind === 'tplName') { ST.bundle.name = t.value; markDirty(); return; }
    if (bind === 'tplRate') { ST.bundle.rate = clampPairRate(t.value, 0.8); markDirty(); render(); return; }
    if (t.hasAttribute('data-slot-name')) { ST.bundle.slots[+t.getAttribute('data-slot-name')].name = t.value; markDirty(); return; }
    if (t.id === 'pm_name') {
      if (ST.pairModal) ST.pairModal.name = t.value;
      return;
    }
    handleSearchInput(t, false);
  });

  document.addEventListener('change', function (e) {
    var t = e.target;
    if (RAW && RAW.handleChange(t)) return;
    if (GGHT && GGHT.handleChange(t)) return;
    if (PTEST && PTEST.handleChange(t)) return;
    if (ADAUTO && ADAUTO.handleChange(t)) return;
    var bind = t.getAttribute('data-bind');
    if (t.id === 'dm_rate_zhe') {
      if (ST.discountModal) {
        ST.discountModal.rate = zheToRate(t.value, ST.discountModal.rate);
        updateDiscountModalDom('sync');
      }
      return;
    }
    if (t.id === 'dm_update_default') {
      if (ST.discountModal) {
        ST.discountModal.updateDefaultRate = !!t.checked;
        updateDiscountModalDom('default');
      }
      return;
    }
    if (t.id === 'qe_rate_zhe') {
      var qRange = document.getElementById('qe_rate');
      if (qRange) qRange.value = String(zheToRate(t.value, parseFloat(qRange.value) || 0.8));
      updateQuickEditDom('sync');
      return;
    }
    if (t.id === 'manual_rate_zhe') {
      ST.bundle.rate = zheToRate(t.value, ST.bundle.rate || 0.8);
      markDirty();
      render();
      return;
    }
    if (bind === 'tplEnabled') { ST.bundle.enabled = t.checked; markDirty(); render(); return; }
    if (bind === 'maxPerOrder') { ST.bundle.maxPerOrder = +t.value; markDirty(); render(); return; }
    if (bind === 'previewMainPid') { ST.previewMainPid = +t.value; ST.previewPicks = {}; render(); return; }
    if (t.hasAttribute('data-list-filter')) {
      var fk = t.getAttribute('data-list-filter');
      ST.listFilter[fk] = t.value;
      render();
      return;
    }
    if (t.hasAttribute('data-order-filter')) {
      var ofk = t.getAttribute('data-order-filter');
      ST.orderFilter[ofk] = t.value;
      render();
      return;
    }
    if (t.id === 'md_photo_file') {
      var pickedPhoto = t.files && t.files[0];
      if (pickedPhoto) handleModelPhotoFile(pickedPhoto);
      t.value = '';
      return;
    }
    if (t.hasAttribute('data-model-filter')) {
      var mfk = t.getAttribute('data-model-filter');
      ST.modelFilter[mfk] = t.value;
      render();
      return;
    }
    if (t.hasAttribute('data-model-toggle')) {
      var mid = t.getAttribute('data-model-toggle');
      var mrec = ST.models.filter(function (x) { return x.id === mid; })[0];
      if (mrec) {
        mrec.enabled = t.checked;
        persistModel(mrec, true);
        render();
        toast(mrec.enabled ? '已启用模特「' + mrec.name + '」' : '已停用模特「' + mrec.name + '」');
      }
      return;
    }
    if (t.id === 'todo_ai_count') {
      t.value = syncTodoBatchCountUi(t.value);
      return;
    }
    if (t.id === 'ai_style_pref') {
      ST.ai.stylePreference = String(t.value || '').trim().slice(0, 24);
      render();
      return;
    }
    if (t.id === 'ai_af_season' || t.id === 'ai_af_tone' || t.id === 'ai_af_minp' || t.id === 'ai_af_maxp') {
      if (!ST.ai.attrFilter) ST.ai.attrFilter = { season: '', colorTone: '', minPrice: '', maxPrice: '' };
      if (t.id === 'ai_af_season') ST.ai.attrFilter.season = t.value;
      else if (t.id === 'ai_af_tone') ST.ai.attrFilter.colorTone = t.value;
      else if (t.id === 'ai_af_minp') ST.ai.attrFilter.minPrice = t.value;
      else if (t.id === 'ai_af_maxp') ST.ai.attrFilter.maxPrice = t.value;
      render();
      return;
    }
    if (t.hasAttribute('data-todo-filter')) {
      var tfk = t.getAttribute('data-todo-filter');
      ST.todoFilter[tfk] = tfk === 'pageSize' ? (parseInt(t.value, 10) || 20) : t.value;
      if (tfk === 'cat1') { ST.todoFilter.cat2 = 'all'; ST.todoFilter.cat3 = 'all'; }
      if (tfk === 'cat2') { ST.todoFilter.cat3 = 'all'; }
      ST.todoFilter.page = 1;
      ST.todoFilter.checked = {};
      if (HAS_API) fetchTodoProductsPage(true, false);
      else render();
      return;
    }
    if (t.hasAttribute('data-ext-filter')) {
      var efk = t.getAttribute('data-ext-filter');
      ST.extFilter[efk] = efk === 'pageSize' ? (parseInt(t.value, 10) || 20) : t.value;
      if (efk === 'cat1') { ST.extFilter.cat2 = 'all'; ST.extFilter.cat3 = 'all'; }
      if (efk === 'cat2') { ST.extFilter.cat3 = 'all'; }
      ST.extFilter.page = 1;
      if (HAS_API) fetchExtProductsPage(true, false);
      else render();
      return;
    }
    if (t.hasAttribute('data-snail-filter')) {
      var sfk = t.getAttribute('data-snail-filter');
      ST.snailFilter[sfk] = sfk === 'pageSize' ? (parseInt(t.value, 10) || 20) : t.value;
      ST.snailFilter.page = 1;
      ST.snailFilter.checked = {};
      if (HAS_API && (sfk === 'categoryId' || sfk === 'pageSize')) refreshWoniugouCatalog(true, true);
      else render();
      return;
    }
    if (t.hasAttribute('data-prod-filter')) {
      var pfk = t.getAttribute('data-prod-filter');
      ST.prodFilter[pfk] = pfk === 'pageSize' ? (parseInt(t.value, 10) || 20) : t.value;
      ST.prodFilter.page = 1;
      if (HAS_API) fetchLocalProductsPage(true, false);
      else render();
      return;
    }
    if (t.hasAttribute('data-snail-add-ext')) {
      ST.snailAddToExt = t.checked;
      render();
      return;
    }
    if (t.hasAttribute('data-bundle-chk')) {
      var bid = t.getAttribute('data-bundle-chk');
      if (!ST.bundleChecked) ST.bundleChecked = {};
      var bOrder = filteredBundleRows(ST.auditTab).map(function (r) { return r.id; });
      applyRangeSelection(bOrder, ST.bundleChecked, ST.lastCheckedBundleId, bid, t.checked);
      ST.lastCheckedBundleId = bid;
      render();
      return;
    }
    if (t.hasAttribute('data-bundle-chk-all')) {
      if (!ST.bundleChecked) ST.bundleChecked = {};
      filteredBundleRows(ST.auditTab).forEach(function (r) {
        if (t.checked) ST.bundleChecked[r.id] = true;
        else delete ST.bundleChecked[r.id];
      });
      ST.lastCheckedBundleId = null;
      render();
      return;
    }
    if (t.hasAttribute('data-snail-chk')) {
      var spid = +t.getAttribute('data-snail-chk');
      if (!ST.snailFilter.checked) ST.snailFilter.checked = {};
      var sOrder = filteredSnailProducts().filter(function (x) { return !isSnailPulled(x.id); }).map(function (x) { return x.id; });
      applyRangeSelection(sOrder, ST.snailFilter.checked, ST.lastCheckedSnailPid, spid, t.checked);
      ST.lastCheckedSnailPid = spid;
      render();
      return;
    }
    if (t.hasAttribute('data-snail-chk-all')) {
      if (!ST.snailFilter.checked) ST.snailFilter.checked = {};
      filteredSnailProducts().forEach(function (item) {
        if (isSnailPulled(item.id)) return;
        if (t.checked) ST.snailFilter.checked[item.id] = true;
        else delete ST.snailFilter.checked[item.id];
      });
      ST.lastCheckedSnailPid = null;
      render();
      return;
    }
    if (t.hasAttribute('data-todo-chk')) {
      var cpid = +t.getAttribute('data-todo-chk');
      if (!ST.todoFilter.checked) ST.todoFilter.checked = {};
      var tOrder = filteredTodoProducts().map(function (p) { return p.id; });
      applyRangeSelection(tOrder, ST.todoFilter.checked, ST.lastCheckedTodoPid, cpid, t.checked);
      ST.lastCheckedTodoPid = cpid;
      render();
      return;
    }
    if (t.hasAttribute('data-todo-chk-all')) {
      if (!ST.todoFilter.checked) ST.todoFilter.checked = {};
      filteredTodoProducts().forEach(function (p) {
        if (t.checked) ST.todoFilter.checked[p.id] = true;
        else delete ST.todoFilter.checked[p.id];
      });
      ST.lastCheckedTodoPid = null;
      render();
      return;
    }
    if (t.hasAttribute('data-local-chk')) {
      var lpid = +t.getAttribute('data-local-chk');
      if (!ST.prodFilter.checked) ST.prodFilter.checked = {};
      var lOrder = currentLocalProductsList().map(function (p) { return p.id; });
      applyRangeSelection(lOrder, ST.prodFilter.checked, ST.lastCheckedLocalPid, lpid, t.checked);
      ST.lastCheckedLocalPid = lpid;
      render();
      return;
    }
    if (t.hasAttribute('data-local-chk-all')) {
      if (!ST.prodFilter.checked) ST.prodFilter.checked = {};
      currentLocalProductsList().forEach(function (p) {
        if (t.checked) ST.prodFilter.checked[p.id] = true;
        else delete ST.prodFilter.checked[p.id];
      });
      ST.lastCheckedLocalPid = null;
      render();
      return;
    }
    if (t.hasAttribute('data-pair-toggle')) {
      var tid = t.getAttribute('data-pair-toggle');
      var rec = ST.pairedSets.filter(function (x) { return x.id === tid; })[0];
      if (rec) {
        var prevEn = !!rec.enabled;
        rec.enabled = t.checked;
        persistPair(rec, true);
        render();
        toast(rec.enabled ? '已启用「' + rec.name + '」' : '已停用「' + rec.name + '」', {
          actionText: '撤销',
          onAction: function () {
            rec.enabled = prevEn;
            persistPair(rec, true);
            render();
            toast('已恢复「' + rec.name + '」原状态');
          }
        });
      }
      return;
    }
    if (t.id === 'aic_enabled') {
      syncAiFormToState();
      ST.aiConfig.enabled = t.checked;
      render();
      return;
    }
    if (t.id === 'aic_ref_img_mode') {
      syncAiFormToState();
      return;
    }
    if (t.hasAttribute('data-aic-picker')) {
      if (t.value === '__custom__') {
        var prevVal = t.getAttribute('data-prev') || '';
        t.value = prevVal;
        syncAiFormToState();
        ST.aiCustomModelFields[t.id] = true;
        render();
        var customInp = document.getElementById(t.id);
        if (customInp) { customInp.focus(); if (customInp.select) customInp.select(); }
      } else {
        syncAiFormToState();
        t.setAttribute('data-prev', t.value);
      }
      return;
    }
    if (t.hasAttribute('data-slot-name')) { render(); return; }
    if (t.hasAttribute('data-ai-chk')) { ST.ai[t.getAttribute('data-ai-chk')] = t.checked; render(); return; }
    if (t.hasAttribute('data-act-sold')) {
      var sp = +t.getAttribute('data-act-sold');
      if (t.checked) { if (ST.justSoldOut.indexOf(sp) < 0) ST.justSoldOut.push(sp); }
      else ST.justSoldOut = ST.justSoldOut.filter(function (x) { return x !== sp; });
      markDirty(); render(); toast(t.checked ? '已标记为刚售完' : '已恢复在售');
      return;
    }
    if (t.hasAttribute('data-look-upload')) {
      var lk = t.getAttribute('data-look-upload');
      var file = t.files && t.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        ST.outfitLooks[lk] = reader.result;
        markDirty(); render(); toast('已替换上身图，点击「发布至前台商城」生效');
      };
      reader.readAsDataURL(file);
    }
  });

  /* ---------- 模特参考形象图拖拽上传 ---------- */
  document.addEventListener('dragover', function (e) {
    var zone = e.target && e.target.closest ? e.target.closest('#md_photo_upload_zone') : null;
    if (!zone) return;
    e.preventDefault();
    zone.classList.add('is-dragover');
  });
  document.addEventListener('dragleave', function (e) {
    var zone = e.target && e.target.closest ? e.target.closest('#md_photo_upload_zone') : null;
    if (!zone) return;
    if (!zone.contains(e.relatedTarget)) zone.classList.remove('is-dragover');
  });
  document.addEventListener('drop', function (e) {
    var zone = e.target && e.target.closest ? e.target.closest('#md_photo_upload_zone') : null;
    if (!zone) return;
    e.preventDefault();
    zone.classList.remove('is-dragover');
    var file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) handleModelPhotoFile(file);
  });

  /* ---------- 全局键盘快捷键系统 ---------- */
  function isEditableTarget(el) {
    if (!el) return false;
    var tag = (el.tagName || '').toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
  }

  document.addEventListener('keydown', function (e) {
    lastShiftHeld = !!e.shiftKey;
    if (e.isComposing || isImeComposing) return;

    var key = e.key || '';
    var lower = key.toLowerCase();
    var hasMod = e.metaKey || e.ctrlKey;

    // ⌘K / Ctrl+K 全局命令面板
    if (hasMod && lower === 'k') {
      e.preventDefault();
      if (ST.cmdOpen) closeCommandPalette();
      else openCommandPalette();
      return;
    }

    // 命令面板打开时的键盘导航
    if (ST.cmdOpen) {
      if (key === 'Escape') {
        e.preventDefault();
        closeCommandPalette();
        return;
      }
      if (key === 'ArrowDown') {
        e.preventDefault();
        if (cmdCurrentItems.length) {
          ST.cmdIdx = (ST.cmdIdx + 1) % cmdCurrentItems.length;
          renderCommandPaletteList();
        }
        return;
      }
      if (key === 'ArrowUp') {
        e.preventDefault();
        if (cmdCurrentItems.length) {
          ST.cmdIdx = (ST.cmdIdx - 1 + cmdCurrentItems.length) % cmdCurrentItems.length;
          renderCommandPaletteList();
        }
        return;
      }
      if (key === 'Enter') {
        e.preventDefault();
        var activeItem = cmdCurrentItems[ST.cmdIdx];
        closeCommandPalette();
        if (activeItem && typeof activeItem.run === 'function') activeItem.run();
        return;
      }
      return;
    }

    var modalEl = document.getElementById('adm-modal');
    var previewModalEl = document.getElementById('adm-preview-modal');
    var topModalEl = document.getElementById('adm-top-modal');
    var lightboxModalEl = document.getElementById('adm-lightbox-modal');
    var active = document.activeElement;

    // 快捷编辑抽屉 Enter 快速保存
    if (!lightboxModalEl && !topModalEl && !previewModalEl && modalEl && ST.quickEditId && key === 'Enter' && !e.shiftKey && !hasMod) {
      if (active && (active.id === 'qe_name' || active.id === 'qe_tpl' || active.id === 'qe_rate' || active.id === 'qe_rate_zhe')) {
        e.preventDefault();
        saveQuickEditDrawer(ST.quickEditId);
        return;
      }
    }

    // 搭配折扣设置抽屉 Enter 快速保存
    if (!lightboxModalEl && !topModalEl && !previewModalEl && modalEl && ST.discountModal && key === 'Enter' && !e.shiftKey && !hasMod) {
      if (active && (active.id === 'dm_rate_zhe' || active.id === 'dm_rate_range')) {
        e.preventDefault();
        applyDiscountModal();
        return;
      }
    }

    // 商品测试手动选品弹窗与广告流转提取创意弹窗搜索回车
    if (!lightboxModalEl && !topModalEl && !previewModalEl && modalEl && key === 'Enter' && active && active.id === 'pt_pick_kw' && PTEST) {
      e.preventDefault();
      PTEST.handleSearchInput(active, true);
      return;
    }
    if (!lightboxModalEl && !topModalEl && !previewModalEl && modalEl && key === 'Enter' && active && active.id === 'adf_pick_kw' && ADAUTO) {
      e.preventDefault();
      ADAUTO.handleSearchInput(active, true);
      return;
    }

    // 蜗牛购按 ID 拉取输入框回车
    if (!modalEl && !previewModalEl && !topModalEl && !lightboxModalEl && key === 'Enter' && active && active.id === 'wn_pull_id_inp') {
      e.preventDefault();
      var pullBtn = document.querySelector('[data-act="wn-pull-by-id"]');
      if (pullBtn) pullBtn.click();
      return;
    }

    // 蜗牛购及本地商品搜索框回车立即查询
    if (!modalEl && !previewModalEl && !topModalEl && !lightboxModalEl && key === 'Enter' && active && HAS_API) {
      if (active.id === 'snail_kw') {
        e.preventDefault();
        if (window.__snailKwTimer) { clearTimeout(window.__snailKwTimer); window.__snailKwTimer = null; }
        ST.snailFilter.kw = active.value;
        refreshWoniugouCatalog(true, true);
        return;
      }
      if (active.id === 'prod_kw') {
        e.preventDefault();
        ST.prodFilter.kw = active.value;
        scheduleServerProdSearch('__prodKwTimer', 'prod_kw', ST.prodFilter, fetchLocalProductsPage, true);
        return;
      }
      if (active.id === 'todo_kw') {
        e.preventDefault();
        ST.todoFilter.kw = active.value;
        scheduleServerProdSearch('__todoKwTimer', 'todo_kw', ST.todoFilter, fetchTodoProductsPage, true);
        return;
      }
      if (active.id === 'ext_kw') {
        e.preventDefault();
        ST.extFilter.kw = active.value;
        scheduleServerProdSearch('__extKwTimer', 'ext_kw', ST.extFilter, fetchExtProductsPage, true);
        return;
      }
    }

    // Escape：依次关闭图片放大预览 -> 顶层确认/广告预览弹窗 -> 商品详情抽屉 -> 弹窗/抽屉 -> 顶栏下拉菜单 -> 失焦输入框 -> 清空当前多选
    if (key === 'Escape') {
      if (lightboxModalEl) {
        e.preventDefault();
        closeLightboxModal();
        return;
      }
      if (topModalEl) {
        e.preventDefault();
        closeTopModal();
        return;
      }
      if (previewModalEl) {
        e.preventDefault();
        closePreviewModal();
        return;
      }
      if (modalEl) {
        e.preventDefault();
        closeModal();
        return;
      }
      if (ST.topMenuOpen) {
        e.preventDefault();
        setTopMenuOpen(false);
        return;
      }
      if (isEditableTarget(active)) {
        active.blur();
        return;
      }
      var hadSel = false;
      if (ST.bundleChecked && Object.keys(ST.bundleChecked).length) {
        ST.bundleChecked = {};
        ST.lastCheckedBundleId = null;
        hadSel = true;
      }
      if (ST.todoFilter && ST.todoFilter.checked && Object.keys(ST.todoFilter.checked).length) {
        ST.todoFilter.checked = {};
        ST.lastCheckedTodoPid = null;
        hadSel = true;
      }
      if (ST.snailFilter && ST.snailFilter.checked && Object.keys(ST.snailFilter.checked).length) {
        ST.snailFilter.checked = {};
        ST.lastCheckedSnailPid = null;
        hadSel = true;
      }
      if (ST.prodFilter && ST.prodFilter.checked && Object.keys(ST.prodFilter.checked).length) {
        ST.prodFilter.checked = {};
        ST.lastCheckedLocalPid = null;
        hadSel = true;
      }
      if (hadSel) {
        e.preventDefault();
        render();
      }
      return;
    }

    // 商品测试广告预览顶层弹窗键盘切换（左右方向键翻页）
    if (!lightboxModalEl && topModalEl && !isEditableTarget(active) && !hasMod && !e.altKey) {
      if (PTEST && PTEST.handleKeydown && PTEST.handleKeydown(e, key)) return;
      return;
    }

    // 待审核极速审核模式快捷键
    if (!lightboxModalEl && !topModalEl && !previewModalEl && modalEl && ST.reviewQueue && !isEditableTarget(active) && !hasMod && !e.altKey) {
      if (lower === 'a') {
        e.preventDefault();
        fastReviewApprove();
        return;
      }
      if (lower === 'd' || key === 'Backspace') {
        e.preventDefault();
        fastReviewDelete();
        return;
      }
      if (lower === 'e') {
        e.preventDefault();
        fastReviewEdit();
        return;
      }
      if (key === 'ArrowLeft' || lower === 'k') {
        e.preventDefault();
        if (ST.reviewQueue.idx > 0) {
          ST.reviewQueue.idx--;
          renderFastReviewCurrent();
        }
        return;
      }
      if (key === 'ArrowRight' || lower === 'j') {
        e.preventDefault();
        if (ST.reviewQueue.idx < ST.reviewQueue.ids.length - 1) {
          ST.reviewQueue.idx++;
          renderFastReviewCurrent();
        }
        return;
      }
      return;
    }

    // 以下全局单键快捷键仅在无弹窗且未聚焦输入框时生效
    if (modalEl || previewModalEl || topModalEl || lightboxModalEl || isEditableTarget(active) || hasMod || e.altKey) return;

    if (key === '/') {
      var searchInp = root.querySelector('.search-box input');
      if (searchInp) {
        e.preventDefault();
        searchInp.focus();
        if (searchInp.select) searchInp.select();
      }
      return;
    }
    if (key === '?') {
      e.preventDefault();
      openShortcutsModal();
      return;
    }
    if (key === '[') {
      e.preventDefault();
      ST.sidebarCollapsed = !ST.sidebarCollapsed;
      ST.sidebarManual = true;
      try { localStorage.setItem('gg_admin_side_collapsed', ST.sidebarCollapsed ? '1' : '0'); } catch (err) {}
      render();
      return;
    }
    if (key >= '1' && key <= '9') {
      e.preventDefault();
      var navMap = { '1': 'bundles', '2': 'todo', '3': 'products', '4': 'models', '5': 'orders', '6': 'raw', '7': 'gght-reco', '8': 'nanobot', '9': 'system' };
      var targetNav = navMap[key];
      ST.nav = targetNav;
      if (targetNav === 'bundles') { ST.view = 'list'; ST.editingId = null; ST.bundleChecked = {}; ST.lastCheckedBundleId = null; }
      if (targetNav === 'raw' || targetNav === 'products') ST.rawMenuOpen = true;
      if (targetNav === 'gght-reco') ST.snailProMenuOpen = true;
      if (targetNav === 'system') ST.sysMenuOpen = true;
      if (targetNav === 'raw' && RAW) {
        var kbRawCat = RAW.getActiveCategory();
        RAW.selectCategory(kbRawCat === 'products' ? 'orders' : kbRawCat, false);
        window.scrollTo(0, 0);
        return;
      }
      render();
      if (targetNav === 'gght-reco' && GGHT) {
        GGHT.fetchList({ silentRender: false });
      }
      if (targetNav === 'nanobot' && NB) {
        NB.fetchStatus({ silentRender: false });
      }
      if (targetNav === 'todo' && HAS_API) {
        if (ST.todoTab === 'extended') fetchExtProductsPage(!ST.extProdPage.loaded, false);
        else fetchTodoProductsPage(!ST.todoProdPage.loaded, false);
      }
      if (targetNav === 'products' && HAS_API) {
        if (ST.prodTab === 'local') fetchLocalProductsPage(!ST.localProdPage.loaded, false);
        else refreshWoniugouCatalog(true);
      }
      if (targetNav === 'orders') fetchOrdersAndAnalytics(false);
      if (targetNav === 'system' && HAS_API && ST.sysTab !== 'api') fetchAdminUsers(true);
      window.scrollTo(0, 0);
      return;
    }
    if (lower === 'n') {
      e.preventDefault();
      if (ST.nav === 'models') {
        openModelModal(null);
      } else if (ST.nav === 'system' && ST.sysTab !== 'api' && ST.canManageUsers) {
        openUserModal(null);
      } else {
        ST.nav = 'bundles';
        ST.view = 'pick-main';
        ST.libFilter = { kw: '', cat: 'all' };
        ST.editingId = null;
        render();
        window.scrollTo(0, 0);
      }
      return;
    }
    if (lower === 'v') {
      if (ST.nav === 'bundles' && ST.view === 'list') {
        e.preventDefault();
        ST.listViewMode = ST.listViewMode === 'table' ? 'grid' : 'table';
        render();
        toast(ST.listViewMode === 'table' ? '已切换为列表视图' : '已切换为卡片视图');
      }
      return;
    }
    if (lower === 'r') {
      var pendCnt = ST.pairedSets.filter(function (r) { return r.auditStatus === 'pending' && PM[r.mainPid]; }).length;
      if (pendCnt > 0) {
        e.preventDefault();
        ST.nav = 'bundles';
        ST.auditTab = 'pending';
        ST.view = 'list';
        render();
        openFastReviewModal(null);
      } else {
        toast('当前没有待审核搭配');
      }
    }
  });

  document.addEventListener('keyup', function (e) {
    lastShiftHeld = !!e.shiftKey;
  });

  var sideResizeTimer = null;
  window.addEventListener('resize', function () {
    if (ST.sidebarManual) return;
    if (sideResizeTimer) clearTimeout(sideResizeTimer);
    sideResizeTimer = setTimeout(function () {
      var wantCollapsed = window.innerWidth <= 1080 && window.innerWidth > 820;
      if (wantCollapsed !== ST.sidebarCollapsed) {
        ST.sidebarCollapsed = wantCollapsed;
        var sh = root.querySelector('.adm-shell');
        var btn = root.querySelector('.adm-side-toggle');
        if (sh) sh.classList.toggle('is-side-collapsed', wantCollapsed);
        if (btn) {
          btn.innerHTML = ico('sidebar', 'sm');
          btn.title = wantCollapsed ? '展开侧栏 [' : '折叠侧栏 [';
          btn.setAttribute('aria-expanded', String(!wantCollapsed));
        }
      }
    }, 150);
  });

  render();
  if (HAS_API) refreshWoniugouCatalog(true);
})();
