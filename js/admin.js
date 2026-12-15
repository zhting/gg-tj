/* ==========================================================
   逛逛运动 · 老客套装搭配管理后台原型 (PRD §4.10 / §5 / §3.6)
   直接基于 js/mock-data.js 与 js/bundle-data.js 真实商品数据，
   修改配置后可一键「发布至前台原型」，在 shop/index.html 实时生效。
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
  function shortVal(v) { var s = String(v).trim().split(/[\s【（(]/)[0]; return s || String(v); }
  function isSizeAttr(name) { return /尺碼|尺寸|規格/.test(name); }
  function looksLikeSize(label) { return /^(XXS|XS|S|M|L|\d?XL|\d{2})$/.test(label); }

  function catOf(pid) { return (B.categories && B.categories[pid]) || '其他'; }
  function brandOf(pid) { return (B.brands && B.brands[pid]) || '逛逛自營'; }
  function prodImg(p) {
    if (!p) return '';
    if (p.productSkus && p.productSkus.length && p.productSkus[0].productImageUrl) {
      return p.productSkus[0].productImageUrl;
    }
    return p.productImageUrl || (p.carouselImages && p.carouselImages[0]) || '';
  }

  // 模拟单品采购成本（示例：约原价 42%–48%，供后台毛利校验与算法 S_margin 试算）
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

  // 模拟商品风格/共购/新品特征（供 PRD §5.3 实时打分试算）
  var PROFILE_META = {
    250358: { style: ['極簡', '休閒', '通勤'], color: '黑白灰', cop: 0.78, fresh: 0.85 },
    250151: { style: ['商務休閒', '極簡', '街頭'], color: '黑白灰', cop: 0.92, fresh: 0.90 },
    250105: { style: ['戶外機能', '街頭', '休閒'], color: '黑白灰', cop: 0.74, fresh: 0.80 },
    247941: { style: ['通勤', '極簡', '輕運動'], color: '黑白灰', cop: 0.86, fresh: 0.76 },
    249800: { style: ['街頭', '百搭', '極簡'], color: '黑白灰', cop: 0.95, fresh: 0.88 },
    249802: { style: ['機能', '跑步', '街頭'], color: '黑白灰', cop: 0.82, fresh: 0.94 },
    249858: { style: ['戶外機能', '工裝', '休閒'], color: '大地色', cop: 0.68, fresh: 0.72 }
  };
  function metaOf(pid) {
    return PROFILE_META[pid] || { style: ['休閒'], color: '黑白灰', cop: 0.55, fresh: 0.65 };
  }

  function sizesOf(p) {
    if (!p || !p.productAttributes) return [];
    var si = -1;
    for (var i = 0; i < p.productAttributes.length; i++) {
      if (isSizeAttr(p.productAttributes[i].name)) { si = i; break; }
    }
    if (si < 0) return [];
    var opts = p.productAttributes[si].productAttributeValues.map(function (v) {
      var label = shortVal(v.value);
      var stock = p.productSkus.reduce(function (sum, s) {
        var vid = si === 0 ? s.productAttributeValueId1 : s.productAttributeValueId2;
        return vid === v.id ? sum + (s.inventory || 0) : sum;
      }, 0);
      return { label: label, stock: stock };
    });
    return opts.some(function (o) { return looksLikeSize(o.label); }) ? opts : [];
  }

  /* ---------- 后台状态加载与持久化 ---------- */
  function loadAdminExtra() {
    try {
      var raw = localStorage.getItem('gg_admin_meta_v1');
      return raw ? JSON.parse(raw) : {};
    } catch (e) { return {}; }
  }
  function saveAdminExtra(meta) {
    try { localStorage.setItem('gg_admin_meta_v1', JSON.stringify(meta)); } catch (e) {}
  }

  var extra = loadAdminExtra();
  var ST = {
    tab: 'templates', // templates | pool | weights | rules | analytics
    poolSub: 'slot_0', // slot_0 | slot_1 | ... | catalog | looks
    dirty: false,
    publishedAt: extra.publishedAt || null,
    previewMainPid: 250151,
    previewPicks: {}, // slotIdx -> pid
    weightSlotIdx: 1,
    weightMainPid: 250151,
    catalogFilter: '',
    bundle: {
      id: B.bundle.id || 'T01',
      name: B.bundle.name || '運動穿搭三件組',
      enabled: B.bundle.enabled !== false,
      rate: typeof B.bundle.rate === 'number' ? B.bundle.rate : 0.8,
      targetMargin: typeof extra.targetMargin === 'number' ? extra.targetMargin : 35,
      maxPerOrder: B.maxPerOrder || 2,
      slots: B.bundle.slots.map(function (s, idx) {
        return {
          name: s.name,
          costCap: (extra.costCaps && extra.costCaps[idx]) || (idx === 0 ? 620 : 480),
          priceTier: idx === 0 ? 'P2–P3' : 'P1–P2',
          pool: s.pool.slice()
        };
      })
    },
    user: {
      brandPref: (B.user && B.user.brandPref ? B.user.brandPref.slice() : ['GG Active']),
      sizePref: clone((B.user && B.user.sizePref) || { '服裝': 'L', '運動鞋': '40' })
    },
    justSoldOut: (B.justSoldOut || []).slice(),
    blacklist: (B.blacklist || []).slice(),
    outfitLooks: clone(B.outfitLooks || {}),
    weights: extra.weights || { style: 30, copurchase: 25, pref: 20, margin: 15, fresh: 10 },
    penalties: extra.penalties || { sameBrand: 0.05, unclicked7d: 0.10, swapped: 1.0, topN: 5 },
    rules: extra.rules || {
      minOrders: 1,
      boughtWindowDays: 90,
      excludeReturned: true,
      requirePrefSize: true,
      smartInCartMerge: true
    }
  };

  function markDirty() { ST.dirty = true; }

  function publishConfig() {
    var payload = {
      user: clone(ST.user),
      justSoldOut: ST.justSoldOut.slice(),
      blacklist: ST.blacklist.slice(),
      maxPerOrder: ST.bundle.maxPerOrder,
      bundle: {
        enabled: ST.bundle.enabled,
        name: ST.bundle.name,
        rate: ST.bundle.rate,
        slots: ST.bundle.slots.map(function (s) { return { name: s.name, pool: s.pool.slice() }; })
      },
      outfitLooks: clone(ST.outfitLooks)
    };
    try { localStorage.setItem('gg_admin_bundle_cfg', JSON.stringify(payload)); } catch (e) {}
    var now = new Date();
    var ts = now.getHours().toString().padStart(2, '0') + ':' + now.getMinutes().toString().padStart(2, '0') + ':' + now.getSeconds().toString().padStart(2, '0');
    ST.publishedAt = ts;
    ST.dirty = false;
    saveAdminExtra({
      publishedAt: ts,
      targetMargin: ST.bundle.targetMargin,
      costCaps: ST.bundle.slots.map(function (s) { return s.costCap; }),
      weights: ST.weights,
      penalties: ST.penalties,
      rules: ST.rules
    });
    render();
    toast('已发布至前台原型！打开/刷新前台购物车即可实时体验');
  }

  function resetToDefault() {
    try {
      localStorage.removeItem('gg_admin_bundle_cfg');
      localStorage.removeItem('gg_admin_meta_v1');
    } catch (e) {}
    var def = clone(B_DEF);
    ST.bundle = {
      id: def.bundle.id,
      name: def.bundle.name,
      enabled: true,
      rate: def.bundle.rate,
      targetMargin: 35,
      maxPerOrder: def.maxPerOrder,
      slots: def.bundle.slots.map(function (s, idx) {
        return { name: s.name, costCap: idx === 0 ? 620 : 480, priceTier: idx === 0 ? 'P2–P3' : 'P1–P2', pool: s.pool.slice() };
      })
    };
    ST.user = clone(def.user);
    ST.justSoldOut = (def.justSoldOut || []).slice();
    ST.blacklist = [];
    ST.outfitLooks = clone(def.outfitLooks || {});
    ST.weights = { style: 30, copurchase: 25, pref: 20, margin: 15, fresh: 10 };
    ST.penalties = { sameBrand: 0.05, unclicked7d: 0.10, swapped: 1.0, topN: 5 };
    ST.rules = { minOrders: 1, boughtWindowDays: 90, excludeReturned: true, requirePrefSize: true, smartInCartMerge: true };
    ST.dirty = false;
    ST.publishedAt = null;
    ST.previewPicks = {};
    render();
    toast('已恢复默认演示配置');
  }

  /* ---------- 搭配预览 & 毛利/分摊计算 ---------- */
  function isBlocked(pid) {
    return ST.justSoldOut.indexOf(pid) > -1 || ST.blacklist.indexOf(pid) > -1;
  }

  function hasPrefSizeStock(pid) {
    var p = PM[pid];
    if (!p) return false;
    var szs = sizesOf(p);
    if (!szs.length) return p.productSkus.some(function (s) { return s.inventory > 0; });
    var pref = ST.user.sizePref[catOf(pid)];
    if (!ST.rules.requirePrefSize || !pref) return szs.some(function (x) { return x.stock > 0; });
    return szs.some(function (x) { return x.label === pref && x.stock > 0; });
  }

  function sellablePoolFor(slot, excludePid) {
    return slot.pool.filter(function (pid) {
      return pid !== excludePid && PM[pid] && !isBlocked(pid) && hasPrefSizeStock(pid);
    });
  }

  function resolveOutfitLook(pids) {
    var key = pids.slice().sort(function (a, b) { return a - b; }).join('_');
    if (ST.outfitLooks[key]) return { url: ST.outfitLooks[key], exact: true, key: key };
    var isWomen = pids.indexOf(250358) > -1;
    var shoe = pids.filter(function (id) { return catOf(id) === '運動鞋'; })[0] || 249800;
    var fbKey = isWomen ? (shoe + '_250151_250358') : (shoe + '_250105_250151');
    return { url: ST.outfitLooks[fbKey] || ST.outfitLooks['249800_250105_250151'] || '', exact: false, key: key };
  }

  function computePreviewCombo() {
    var mainPid = ST.previewMainPid;
    var mp = PM[mainPid];
    if (!mp) return null;
    var mainPrice = mp.minPrice || listPrice(mp);
    var items = [{
      role: '主商品（你選的）',
      shortRole: '你選的',
      isMain: true,
      pid: mainPid,
      list: mainPrice,
      cost: costOf(mainPid)
    }];
    var slotStates = [];
    ST.bundle.slots.forEach(function (slot, idx) {
      var avail = sellablePoolFor(slot, mainPid);
      var picked = ST.previewPicks[idx];
      if (!picked || avail.indexOf(picked) < 0) picked = avail[0] || null;
      slotStates.push({ idx: idx, slot: slot, avail: avail, picked: picked });
      if (picked && PM[picked]) {
        items.push({
          role: '槽位 ' + (idx + 1) + ' · ' + slot.name,
          shortRole: slot.name,
          isMain: false,
          pid: picked,
          list: listPrice(PM[picked]),
          cost: costOf(picked)
        });
      }
    });
    var listTotal = items.reduce(function (a, x) { return a + x.list; }, 0);
    var costTotal = items.reduce(function (a, x) { return a + x.cost; }, 0);
    var bundlePrice = Math.round(listTotal * ST.bundle.rate / 10) * 10;
    var saving = Math.max(0, listTotal - bundlePrice);
    var marginPct = bundlePrice > 0 ? ((bundlePrice - costTotal) / bundlePrice) * 100 : 0;

    // PRD §3.8 按原价比例分摊，尾差计入金额最大项
    var maxI = 0;
    var allocs = items.map(function (it, k) {
      if (it.list > items[maxI].list) maxI = k;
      return listTotal > 0 ? Math.round(bundlePrice * it.list / listTotal) : 0;
    });
    if (items.length) {
      allocs[maxI] += bundlePrice - allocs.reduce(function (a, x) { return a + x; }, 0);
    }
    items.forEach(function (it, k) {
      it.alloc = allocs[k];
      it.margin = it.alloc > 0 ? ((it.alloc - it.cost) / it.alloc) * 100 : 0;
    });

    var look = resolveOutfitLook(items.map(function (x) { return x.pid; }));
    return {
      items: items,
      slotStates: slotStates,
      listTotal: listTotal,
      costTotal: costTotal,
      bundlePrice: bundlePrice,
      saving: saving,
      marginPct: marginPct,
      marginPass: marginPct >= ST.bundle.targetMargin && saving > 0,
      look: look
    };
  }

  /* ---------- 算法打分试算（PRD §5.3） ---------- */
  function scoreCandidates(slotIdx, mainPid) {
    var slot = ST.bundle.slots[slotIdx];
    if (!slot) return [];
    var mainMeta = metaOf(mainPid);
    var mainBrand = brandOf(mainPid);
    var w = ST.weights;
    var wSum = (w.style + w.copurchase + w.pref + w.margin + w.fresh) || 100;

    var rows = slot.pool.filter(function (pid) { return pid !== mainPid && PM[pid]; }).map(function (pid) {
      var p = PM[pid];
      var m = metaOf(pid);
      var inter = m.style.filter(function (t) { return mainMeta.style.indexOf(t) > -1; }).length;
      var union = new Set(m.style.concat(mainMeta.style)).size || 1;
      var jaccard = inter / union;
      var colorHit = (m.color === '黑白灰' || mainMeta.color === '黑白灰' || m.color === mainMeta.color) ? 1 : 0.4;
      var sStyle = +(0.6 * jaccard + 0.4 * colorHit).toFixed(2);
      var sCop = m.cop;
      var brandHit = ST.user.brandPref.indexOf(brandOf(pid)) > -1 ? 1 : 0.35;
      var sPref = +(0.6 * brandHit + 0.4 * colorHit).toFixed(2);
      var lp = listPrice(p);
      var c = costOf(pid);
      var sMargin = +Math.max(0, Math.min(1, ((lp * ST.bundle.rate - c) / (lp * ST.bundle.rate || 1)) * 1.6)).toFixed(2);
      var sFresh = m.fresh;
      var pen = (brandOf(pid) === mainBrand && ST.user.brandPref.indexOf(brandOf(pid)) < 0) ? ST.penalties.sameBrand : 0;
      var total = (w.style * sStyle + w.copurchase * sCop + w.pref * sPref + w.margin * sMargin + w.fresh * sFresh) / wSum - pen;
      return {
        pid: pid, p: p, blocked: isBlocked(pid),
        sStyle: sStyle, sCop: sCop, sPref: sPref, sMargin: sMargin, sFresh: sFresh,
        pen: pen, total: +Math.max(0, total).toFixed(3)
      };
    });
    rows.sort(function (a, b) {
      if (a.blocked !== b.blocked) return a.blocked ? 1 : -1;
      return b.total - a.total;
    });
    return rows;
  }

  /* ---------- 各模块渲染 ---------- */
  var NAV_ITEMS = [
    { id: 'templates', ico: '🧩', label: '套装模板与槽位', desc: '管理模板定价、毛利校验、槽位结构与实时前台效果预览' },
    { id: 'pool', ico: '👟', label: '候选池与上身图', desc: '维护各槽位商品排序、售完模拟、全店选品与全身试穿素材映射' },
    { id: 'weights', ico: '⚖️', label: '算法权重与试算', desc: '调整 PRD §5.3 五维打分权重与惩罚参数，实时查看候选排序变化' },
    { id: 'rules', ico: '🛡️', label: '排除规则与画像', desc: '配置老客触发门槛、排除规则、黑名单与前台演示用户画像' },
    { id: 'analytics', ico: '📊', label: '搭配效果看板', desc: '监控套装曝光、加购率、AOV 提升与毛利/退货/取消护栏（示例数据）' }
  ];

  function renderPhonePreview(combo) {
    var mainOptions = [250151, 250358, 250105].filter(function (id) { return PM[id]; });
    var inner;
    if (!ST.bundle.enabled) {
      inner = '<div class="pv-empty">当前模板处于 <b>停用状态</b><br>前台购物车将不展示套装推荐卡片</div>';
    } else if (!combo || combo.items.length < 2) {
      inner = '<div class="pv-empty">当前主商品下暂无足够的可售候选商品<br>（请检查候选池或取消「模拟售完」状态）</div>';
    } else {
      var addCount = combo.items.length - 1;
      var lookTag = combo.look.exact ? '已匹配专属上身图' : '使用兜底上身图';
      inner = '<div class="pv-card">' +
        '<div class="pv-lead"><div><div class="pt">再加 ' + addCount + ' 件湊套</div><div class="ps">省 NT$' + money(combo.saving) + ' · 可享免運</div></div>' +
          '<span class="pbtn">一鍵加入</span></div>' +
        '<div class="pv-look">' +
          '<div class="pv-look-img" data-act="zoom-look" data-url="' + esc(combo.look.url) + '" data-key="' + esc(combo.look.key) + '">' +
            (combo.look.url ? '<img src="' + esc(combo.look.url) + '" alt="上身效果">' : '') +
            '<span>上身效果</span></div>' +
          '<div class="pv-look-r">' +
            combo.items.map(function (it) {
              return '<div class="pv-row"><span class="rt' + (it.isMain ? ' m' : '') + '">' + esc(it.shortRole) + '</span>' +
                '<span class="rn">' + esc(PM[it.pid].title) + '</span></div>';
            }).join('') +
            '<div class="pv-price"><span>套裝價 <b>NT$' + money(combo.bundlePrice) + '</b></span><s>NT$' + money(combo.listTotal) + '</s></div>' +
          '</div>' +
        '</div>' +
        combo.slotStates.map(function (ss) {
          if (!ss.avail.length) {
            return '<div class="pv-slot"><div class="pv-slot-hd"><span>搭配' + esc(ss.slot.name) + '</span><span class="tag tag-danger">无有货款</span></div></div>';
          }
          return '<div class="pv-slot">' +
            '<div class="pv-slot-hd"><span>搭配' + esc(ss.slot.name) + '（' + ss.avail.length + ' 款可换）</span><span style="color:var(--pink);font-weight:400">點圖試換</span></div>' +
            '<div class="pv-grid">' +
              ss.avail.slice(0, 3).map(function (pid) {
                var p = PM[pid], on = pid === ss.picked;
                return '<button type="button" class="pv-item' + (on ? ' on' : '') + '" data-act="pv-pick" data-slot="' + ss.idx + '" data-pid="' + pid + '">' +
                  '<div class="ph"><img src="' + esc(prodImg(p)) + '" alt="">' + (on ? '<i>已選</i>' : '') + '</div>' +
                  '<div class="nm">' + esc(p.title) + '</div></button>';
              }).join('') +
            '</div></div>';
        }).join('') +
        '</div>' +
        '<div style="margin-top:8px;display:flex;justify-content:space-between;align-items:center;font-size:11px;color:var(--ink-3)">' +
          '<span>组合键：<code style="font-size:10px">' + esc(combo.look.key) + '</code></span>' +
          '<span class="tag ' + (combo.look.exact ? 'tag-ok' : 'tag-warn') + '">' + lookTag + '</span>' +
        '</div>';
    }

    return '<div class="phone-wrap">' +
      '<div class="card" style="margin-bottom:12px"><div class="card-bd" style="padding:12px 14px">' +
        '<div class="field"><label>模拟购物车主商品（仅服装类可触发）</label>' +
        '<select class="sel" data-bind="previewMainPid">' +
          mainOptions.map(function (id) {
            return '<option value="' + id + '"' + (ST.previewMainPid === id ? ' selected' : '') + '>#' + id + ' · ' + esc(PM[id].title) + '</option>';
          }).join('') +
        '</select></div>' +
      '</div></div>' +
      '<div class="phone-frame"><div class="phone-notch"></div><div class="phone-screen">' +
        '<div class="phone-bar"><span>前台购物车实时预览</span><span style="color:var(--pink);font-weight:600">' + esc(ST.bundle.name) + '</span></div>' +
        '<div class="phone-body">' + inner + '</div>' +
      '</div></div>' +
    '</div>';
  }

  function renderTemplatesTab() {
    var combo = computePreviewCombo();
    var discountLabel = Math.round(ST.bundle.rate * 100) / 10;
    var marginBanner = combo
      ? '<div class="margin-banner' + (combo.marginPass ? '' : ' fail') + '">' +
          '<div class="mb-l"><span class="mb-ico">' + (combo.marginPass ? '✓' : '!') + '</span>' +
            '<div><div class="mb-t">' + (combo.marginPass ? '毛利与防套利校验通过' : '毛利低于目标阈值，建议提高折扣率或调低成本上限') + '</div>' +
            '<div class="mb-s">公式：(套装价 − 组合总成本) / 套装价 ≥ 目标毛利率 ' + ST.bundle.targetMargin + '%</div></div>' +
          '</div>' +
          '<div class="mb-nums">' +
            '<div><span>套装价</span><b style="color:var(--pink)">NT$' + money(combo.bundlePrice) + '</b></div>' +
            '<div><span>组合成本</span><b>NT$' + money(combo.costTotal) + '</b></div>' +
            '<div><span>预估毛利率</span><b style="color:' + (combo.marginPass ? 'var(--ok)' : 'var(--danger)') + '">' + combo.marginPct.toFixed(1) + '%</b></div>' +
          '</div>' +
        '</div>'
      : '';

    var slotsHtml = ST.bundle.slots.map(function (slot, idx) {
      var availCnt = sellablePoolFor(slot, null).length;
      return '<div class="slot-card">' +
        '<div class="slot-card-top">' +
          '<span class="slot-idx">#' + (idx + 1) + '</span>' +
          '<input class="inp" style="width:140px;height:30px" value="' + esc(slot.name) + '" data-slot-name="' + idx + '" placeholder="槽位展示名">' +
          '<span class="tag tag-blue">价格档 ' + esc(slot.priceTier) + '</span>' +
          '<span class="tag ' + (availCnt > 0 ? 'tag-ok' : 'tag-danger') + '">可售 ' + availCnt + ' / ' + slot.pool.length + ' 款</span>' +
          '<div style="margin-left:auto;display:flex;align-items:center;gap:6px">' +
            '<span style="font-size:11px;color:var(--ink-3)">成本上限 NT$</span>' +
            '<input class="inp" type="number" style="width:82px;height:28px" value="' + slot.costCap + '" data-slot-cap="' + idx + '">' +
            '<button class="btn btn-soft btn-xs" data-act="go-pool" data-slot="' + idx + '">管理候选池</button>' +
            (idx > 0 ? '<button class="btn btn-ghost btn-xs" data-act="slot-move" data-slot="' + idx + '" data-d="-1" title="上移">↑</button>' : '') +
            (idx < ST.bundle.slots.length - 1 ? '<button class="btn btn-ghost btn-xs" data-act="slot-move" data-slot="' + idx + '" data-d="1" title="下移">↓</button>' : '') +
            (ST.bundle.slots.length > 1 ? '<button class="btn btn-ghost btn-xs" style="color:var(--danger)" data-act="slot-del" data-slot="' + idx + '">删除</button>' : '') +
          '</div>' +
        '</div>' +
        '<div class="slot-thumbs">' +
          slot.pool.map(function (pid, pIdx) {
            var p = PM[pid];
            if (!p) return '';
            var sold = ST.justSoldOut.indexOf(pid) > -1;
            var bl = ST.blacklist.indexOf(pid) > -1;
            return '<div class="slot-thumb' + ((sold || bl) ? ' sold' : '') + '">' +
              '<img src="' + esc(prodImg(p)) + '" alt="">' +
              '<div style="min-width:0"><div class="st-n">' + (pIdx === 0 ? '★ ' : '') + esc(p.title) + '</div>' +
              '<div class="st-sub">#' + pid + ' · NT$' + money(listPrice(p)) + (sold ? ' · 刚售完' : bl ? ' · 黑名单' : '') + '</div></div>' +
            '</div>';
          }).join('') +
          (!slot.pool.length ? '<span style="font-size:12px;color:var(--ink-3)">暂无候选商品，请点击「管理候选池」添加</span>' : '') +
        '</div>' +
      '</div>';
    }).join('');

    var allocRows = combo ? combo.items.map(function (it) {
      var p = PM[it.pid];
      return '<tr>' +
        '<td><div class="prod-cell"><img src="' + esc(prodImg(p)) + '"><div><div class="pn">' + esc(p.title) + '</div><div class="pm">SPU #' + it.pid + ' · ' + esc(it.role) + '</div></div></div></td>' +
        '<td>NT$' + money(it.list) + '</td>' +
        '<td>NT$' + money(it.cost) + '</td>' +
        '<td><b style="color:var(--pink)">NT$' + money(it.alloc) + '</b></td>' +
        '<td><span class="tag ' + (it.margin >= ST.bundle.targetMargin ? 'tag-ok' : 'tag-warn') + '">' + it.margin.toFixed(1) + '%</span></td>' +
      '</tr>';
    }).join('') : '';

    return '<div class="grid-2">' +
      '<div class="stack">' +
        '<div class="card">' +
          '<div class="card-hd">' +
            '<h2>模板基础配置 <span class="tag tag-pink">' + esc(ST.bundle.id) + '</span><span class="sub">前台当前生效模板</span></h2>' +
            '<label class="switch"><input type="checkbox"' + (ST.bundle.enabled ? ' checked' : '') + ' data-bind="tplEnabled"><span class="track"></span><span>' + (ST.bundle.enabled ? '已启用（前台展示）' : '已停用（前台隐藏）') + '</span></label>' +
          '</div>' +
          '<div class="card-bd">' +
            '<div class="form-grid-3">' +
              '<div class="field"><label>前台展示模板名（繁体）</label><input class="inp" value="' + esc(ST.bundle.name) + '" data-bind="tplName"></div>' +
              '<div class="field"><label>触发主类目白名单</label><input class="inp" value="服裝（非服装不触发）" disabled style="background:#f8fafc;color:var(--ink-3)"></div>' +
              '<div class="field"><label>单笔订单同模板上限</label><select class="sel" data-bind="maxPerOrder">' +
                [1, 2, 3, 5].map(function (n) { return '<option value="' + n + '"' + (ST.bundle.maxPerOrder === n ? ' selected' : '') + '>最多 ' + n + ' 套</option>'; }).join('') +
              '</select></div>' +
              '<div class="field"><label>套装折扣率（当前 ' + discountLabel + ' 折）</label>' +
                '<input class="range" type="range" min="0.55" max="0.95" step="0.01" value="' + ST.bundle.rate + '" data-bind="tplRate">' +
                '<div class="hint">套裝價 = 原價合計 × ' + ST.bundle.rate.toFixed(2) + '（取整至 10 元，換款鎖價）</div>' +
              '</div>' +
              '<div class="field"><label>目标毛利率护栏（%）</label><input class="inp" type="number" min="10" max="70" value="' + ST.bundle.targetMargin + '" data-bind="targetMargin"><div class="hint">低于该值时将触发毛利红灯预警</div></div>' +
              '<div class="field"><label>生效时间与状态</label><input class="inp" value="长期有效 · 仅老客可见" disabled style="background:#f8fafc;color:var(--ink-3)"></div>' +
            '</div>' +
            marginBanner +
          '</div>' +
        '</div>' +

        '<div class="card">' +
          '<div class="card-hd">' +
            '<h2>推荐槽位配置（Slots）<span class="sub">按槽位展示大图换款，主商品占 Slot 0</span></h2>' +
            '<button class="btn btn-soft btn-sm" data-act="slot-add">+ 新增槽位</button>' +
          '</div>' +
          '<div class="card-bd stack" style="gap:12px">' + slotsHtml + '</div>' +
        '</div>' +

        '<div class="card">' +
          '<div class="card-hd"><h2>折扣分摊与单品毛利试算 <span class="sub">PRD §3.8 按原价比例分摊，尾差计入金额最大项</span></h2></div>' +
          '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>组合单品</th><th>原价</th><th>采购成本(示例)</th><th>套装分摊价</th><th>单品毛利率</th></tr></thead><tbody>' +
            (allocRows || '<tr><td colspan="5" style="text-align:center;color:var(--ink-3);padding:24px">暂无可试算组合</td></tr>') +
          '</tbody></table></div>' +
        '</div>' +
      '</div>' +
      renderPhonePreview(combo) +
    '</div>';
  }

  function renderPoolTab() {
    var tabs = ST.bundle.slots.map(function (s, idx) {
      return '<button class="sub-tab' + (ST.poolSub === 'slot_' + idx ? ' on' : '') + '" data-act="pool-sub" data-v="slot_' + idx + '">槽位 ' + (idx + 1) + '：' + esc(s.name) + ' (' + s.pool.length + ')</button>';
    }).join('') +
      '<button class="sub-tab' + (ST.poolSub === 'catalog' ? ' on' : '') + '" data-act="pool-sub" data-v="catalog">全店商品库 (' + D.products.length + ')</button>' +
      '<button class="sub-tab' + (ST.poolSub === 'looks' ? ' on' : '') + '" data-act="pool-sub" data-v="looks">整套上身效果图 (' + Object.keys(ST.outfitLooks).length + ')</button>';

    var content = '';
    if (ST.poolSub === 'looks') {
      var keys = Object.keys(ST.outfitLooks);
      content = '<div class="card">' +
        '<div class="card-hd">' +
          '<h2>整套上身效果图素材库 <span class="sub">按排序后的 3 件商品 SPU ID 绑定，前台换款时同步切换全身试穿图</span></h2>' +
          '<button class="btn btn-primary btn-sm" data-act="open-add-look">+ 新增组合上身图</button>' +
        '</div>' +
        '<div class="card-bd"><div class="look-grid">' +
          keys.map(function (k) {
            var url = ST.outfitLooks[k];
            var pids = k.split('_').map(Number);
            var isCustom = !B_DEF.outfitLooks || B_DEF.outfitLooks[k] !== url;
            return '<div class="look-card">' +
              '<div class="look-card-media" data-act="zoom-look" data-url="' + esc(url) + '" data-key="' + esc(k) + '">' +
                '<img src="' + esc(url) + '" alt="' + esc(k) + '">' +
                '<span class="lc-key">' + esc(k) + '</span>' +
                '<span class="lc-zoom">放大预览</span>' +
              '</div>' +
              '<div class="look-card-bd">' +
                '<div style="display:flex;justify-content:space-between;align-items:center">' +
                  '<span class="tag ' + (pids.indexOf(250358) > -1 ? 'tag-pink' : 'tag-blue') + '">' + (pids.indexOf(250358) > -1 ? '女装全身look' : '男装/中性look') + '</span>' +
                  (isCustom ? '<span class="tag tag-warn">已自定义</span>' : '<span class="tag tag-ok">前台已启用</span>') +
                '</div>' +
                '<div class="look-mini-items">' +
                  pids.map(function (id) {
                    var p = PM[id];
                    if (!p) return '';
                    return '<div class="look-mini-row"><img src="' + esc(prodImg(p)) + '"><span class="lm-t">#' + id + ' ' + esc(p.title) + '</span></div>';
                  }).join('') +
                '</div>' +
                '<div class="look-card-ft">' +
                  '<label class="btn btn-soft btn-xs" style="flex:1;cursor:pointer">替换图片<input type="file" accept="image/*" style="display:none" data-look-upload="' + esc(k) + '"></label>' +
                  '<button class="btn btn-ghost btn-xs" data-act="look-edit-url" data-key="' + esc(k) + '">改路径</button>' +
                  (B_DEF.outfitLooks && B_DEF.outfitLooks[k]
                    ? (isCustom ? '<button class="btn btn-ghost btn-xs" data-act="look-reset" data-key="' + esc(k) + '">还原</button>' : '')
                    : '<button class="btn btn-ghost btn-xs" style="color:var(--danger)" data-act="look-del" data-key="' + esc(k) + '">删除</button>') +
                '</div>' +
              '</div>' +
            '</div>';
          }).join('') +
        '</div></div>' +
      '</div>';
    } else if (ST.poolSub === 'catalog') {
      var kw = ST.catalogFilter.trim().toLowerCase();
      var list = D.products.filter(function (p) {
        if (!kw) return true;
        return String(p.id).indexOf(kw) > -1 || p.title.toLowerCase().indexOf(kw) > -1 || catOf(p.id).indexOf(kw) > -1 || brandOf(p.id).toLowerCase().indexOf(kw) > -1;
      });
      content = '<div class="card">' +
        '<div class="card-hd">' +
          '<h2>全店商品库 <span class="sub">可将任意在架商品一键加入指定搭配槽位</span></h2>' +
          '<input class="inp" style="width:240px;height:32px" placeholder="搜索 SPU ID / 商品名 / 类目..." value="' + esc(ST.catalogFilter) + '" data-bind="catalogFilter">' +
        '</div>' +
        '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>商品信息</th><th>类目 / 品牌</th><th>原价 / 成本</th><th>当前所在槽位</th><th>操作</th></tr></thead><tbody>' +
          list.map(function (p) {
            var inSlots = [];
            ST.bundle.slots.forEach(function (s, idx) { if (s.pool.indexOf(p.id) > -1) inSlots.push('#' + (idx + 1) + ' ' + s.name); });
            var cat = catOf(p.id);
            return '<tr>' +
              '<td><div class="prod-cell"><img src="' + esc(prodImg(p)) + '"><div><div class="pn">' + esc(p.title) + '</div><div class="pm">SPU #' + p.id + '</div></div></div></td>' +
              '<td><span class="tag ' + (cat === '服裝' ? 'tag-pink' : cat === '運動鞋' ? 'tag-blue' : 'tag-gray') + '">' + esc(cat) + '</span><div style="font-size:11px;color:var(--ink-3);margin-top:3px">' + esc(brandOf(p.id)) + '</div></td>' +
              '<td><b>NT$' + money(listPrice(p)) + '</b><div style="font-size:11px;color:var(--ink-3)">成本 NT$' + money(costOf(p.id)) + '</div></td>' +
              '<td>' + (inSlots.length ? inSlots.map(function (t) { return '<span class="tag tag-ok" style="margin-right:4px">' + esc(t) + '</span>'; }).join('') : '<span style="color:var(--ink-3)">未加入</span>') + '</td>' +
              '<td><div style="display:flex;gap:5px;flex-wrap:wrap">' +
                ST.bundle.slots.map(function (s, idx) {
                  var has = s.pool.indexOf(p.id) > -1;
                  return has
                    ? '<button class="btn btn-ghost btn-xs" data-act="pool-remove" data-slot="' + idx + '" data-pid="' + p.id + '">移出' + esc(s.name) + '</button>'
                    : '<button class="btn btn-soft btn-xs" data-act="pool-add" data-slot="' + idx + '" data-pid="' + p.id + '">+ 加入' + esc(s.name) + '</button>';
                }).join('') +
              '</div></td>' +
            '</tr>';
          }).join('') +
        '</tbody></table></div>' +
      '</div>';
    } else {
      var sIdx = Number(ST.poolSub.replace('slot_', '')) || 0;
      var slot = ST.bundle.slots[sIdx] || ST.bundle.slots[0];
      if (!slot) return '';
      var prefSize = ST.user.sizePref[slot.name === '運動鞋' ? '運動鞋' : '服裝'];
      content = '<div class="card">' +
        '<div class="card-hd">' +
          '<h2>槽位 ' + (sIdx + 1) + '「' + esc(slot.name) + '」候选池 <span class="sub">排在首位且有货的款式将作为前台默认推荐项；切换「模拟售完」可测试自动顺延兜底</span></h2>' +
          '<button class="btn btn-soft btn-sm" data-act="pool-sub" data-v="catalog">+ 从商品库选品</button>' +
        '</div>' +
        '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>顺位</th><th>商品信息</th><th>原价 / 成本 / 成本上限</th><th>尺码库存（红标=老客常用码）</th><th>模拟刚售完</th><th>排序与操作</th></tr></thead><tbody>' +
          slot.pool.map(function (pid, i) {
            var p = PM[pid];
            if (!p) return '';
            var sold = ST.justSoldOut.indexOf(pid) > -1;
            var bl = ST.blacklist.indexOf(pid) > -1;
            var c = costOf(pid);
            var overCap = c > slot.costCap;
            var szs = sizesOf(p);
            return '<tr style="' + ((sold || bl) ? 'opacity:.68;background:#fffafa' : '') + '">' +
              '<td><span class="tag ' + (i === 0 ? 'tag-pink' : 'tag-gray') + '">' + (i === 0 ? '默认首位' : '#' + (i + 1)) + '</span></td>' +
              '<td><div class="prod-cell"><img src="' + esc(prodImg(p)) + '"><div><div class="pn">' + esc(p.title) + '</div><div class="pm">SPU #' + pid + ' · ' + esc(brandOf(pid)) + ' · ' + esc(catOf(pid)) + (bl ? ' · <b style="color:var(--danger)">黑名单中</b>' : '') + '</div></div></div></td>' +
              '<td><b>NT$' + money(listPrice(p)) + '</b><div style="font-size:11px;color:' + (overCap ? 'var(--warn)' : 'var(--ink-3)') + '">成本 NT$' + money(c) + (overCap ? ' (超上限 ' + slot.costCap + ')' : ' (≤ ' + slot.costCap + ')') + '</div></td>' +
              '<td><div class="size-chips">' + (szs.length ? szs.slice(0, 7).map(function (o) {
                return '<span class="size-chip' + (o.label === prefSize ? ' pref' : '') + (o.stock <= 0 ? ' out' : '') + '">' + esc(o.label) + '</span>';
              }).join('') : '<span class="size-chip">均码有货</span>') + '</div></td>' +
              '<td><label class="switch danger"><input type="checkbox"' + (sold ? ' checked' : '') + ' data-act-sold="' + pid + '"><span class="track"></span><span>' + (sold ? '已售完' : '正常在售') + '</span></label></td>' +
              '<td><div style="display:flex;gap:4px;flex-wrap:wrap">' +
                (i > 0 ? '<button class="btn btn-soft btn-xs" data-act="pool-pin" data-slot="' + sIdx + '" data-i="' + i + '">置顶</button>' : '') +
                (i > 0 ? '<button class="btn btn-ghost btn-xs" data-act="pool-move" data-slot="' + sIdx + '" data-i="' + i + '" data-d="-1">↑</button>' : '') +
                (i < slot.pool.length - 1 ? '<button class="btn btn-ghost btn-xs" data-act="pool-move" data-slot="' + sIdx + '" data-i="' + i + '" data-d="1">↓</button>' : '') +
                '<button class="btn btn-ghost btn-xs" style="color:var(--danger)" data-act="pool-remove" data-slot="' + sIdx + '" data-pid="' + pid + '">移出</button>' +
              '</div></td>' +
            '</tr>';
          }).join('') +
          (!slot.pool.length ? '<tr><td colspan="6" style="text-align:center;padding:28px;color:var(--ink-3)">该槽位暂无商品，请点击右上角「从商品库选品」加入</td></tr>' : '') +
        '</tbody></table></div>' +
      '</div>';
    }

    return '<div class="stack"><div class="sub-tabs">' + tabs + '</div>' + content + '</div>';
  }

  function renderWeightsTab() {
    var w = ST.weights;
    var sum = w.style + w.copurchase + w.pref + w.margin + w.fresh;
    var ok = sum === 100;
    var slotIdx = Math.min(ST.weightSlotIdx, ST.bundle.slots.length - 1);
    var ranked = scoreCandidates(slotIdx, ST.weightMainPid);
    var items = [
      { k: 'style', name: 'S_style · 风格与色系匹配', desc: '0.6 × 风格 tag Jaccard + 0.4 × 色系搭配规则命中' },
      { k: 'copurchase', name: 'S_copurchase · 历史共购热度', desc: '同单共购 × 1.0 + 30天顺序共购 × 0.5（归一化至 [0,1]）' },
      { k: 'pref', name: 'S_pref · 老客品牌/偏好匹配', desc: '命中用户 Top3 偏好品牌、常购色系与历史 AOV 价格带' },
      { k: 'margin', name: 'S_margin · 套装毛利贡献', desc: '(分摊价 − 单品采购成本) / 分摊价 池内归一化' },
      { k: 'fresh', name: 'S_fresh · 新品与库存深度', desc: '上架 ≤ 30 天新品加权 + 尺码安全库存深度' }
    ];

    return '<div class="grid-even">' +
      '<div class="stack">' +
        '<div class="card">' +
          '<div class="card-hd">' +
            '<h2>五维排序打分权重 <span class="sub">PRD §5.3</span></h2>' +
            '<div style="display:flex;gap:6px"><button class="btn btn-soft btn-xs" data-act="w-norm">自动归一化</button><button class="btn btn-ghost btn-xs" data-act="w-reset">恢复默认</button></div>' +
          '</div>' +
          '<div class="card-bd">' +
            '<div class="w-sum' + (ok ? '' : ' bad') + '"><span>权重总和：' + sum + '%</span><span>' + (ok ? '✓ 校验通过（= 100%）' : '⚠ 必须等于 100%，可点右上角自动归一化') + '</span></div>' +
            items.map(function (it) {
              return '<div class="w-row">' +
                '<div class="w-top"><span>' + it.name + '</span><b>' + w[it.k] + '%</b></div>' +
                '<input class="range" type="range" min="0" max="70" step="5" value="' + w[it.k] + '" data-weight="' + it.k + '">' +
                '<div class="w-desc">' + it.desc + '</div>' +
              '</div>';
            }).join('') +
          '</div>' +
        '</div>' +
        '<div class="card">' +
          '<div class="card-hd"><h2>惩罚与会话负反馈参数 <span class="sub">PRD §5.4 / §5.5</span></h2></div>' +
          '<div class="card-bd form-grid">' +
            '<div class="field"><label>同套装内同品牌惩罚</label><input class="inp" type="number" step="0.01" value="' + ST.penalties.sameBrand + '" data-pen="sameBrand"><div class="hint">鼓励品牌多样（偏好品牌除外）</div></div>' +
            '<div class="field"><label>近 7 日曝光未加购惩罚</label><input class="inp" type="number" step="0.05" value="' + ST.penalties.unclicked7d + '" data-pen="unclicked7d"><div class="hint">每次未点击扣分，上限 −0.30</div></div>' +
            '<div class="field"><label>单次会话「换款」下沉值</label><input class="inp" type="number" step="0.1" value="' + ST.penalties.swapped + '" data-pen="swapped"><div class="hint">Redis 24h 会话负反馈</div></div>' +
            '<div class="field"><label>每槽下发最大候选数（Top N）</label><input class="inp" type="number" min="2" max="8" value="' + ST.penalties.topN + '" data-pen="topN"><div class="hint">前台换款循环候选数</div></div>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-hd">' +
          '<h2>实时打分与排序试算器 <span class="sub">拖动左侧滑块实时重算</span></h2>' +
          '<button class="btn btn-primary btn-sm" data-act="w-apply-order">应用此排序到候选池</button>' +
        '</div>' +
        '<div class="card-bd">' +
          '<div class="form-grid" style="margin-bottom:14px">' +
            '<div class="field"><label>试算主商品</label><select class="sel" data-bind="weightMainPid">' +
              [250151, 250358, 250105].filter(function (id) { return PM[id]; }).map(function (id) {
                return '<option value="' + id + '"' + (ST.weightMainPid === id ? ' selected' : '') + '>#' + id + ' · ' + esc(PM[id].title) + '</option>';
              }).join('') +
            '</select></div>' +
            '<div class="field"><label>试算目标槽位</label><select class="sel" data-bind="weightSlotIdx">' +
              ST.bundle.slots.map(function (s, idx) {
                return '<option value="' + idx + '"' + (slotIdx === idx ? ' selected' : '') + '>槽位 ' + (idx + 1) + '：' + esc(s.name) + '</option>';
              }).join('') +
            '</select></div>' +
          '</div>' +
          '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>预测顺位</th><th>候选商品</th><th style="width:170px">综合得分</th></tr></thead><tbody>' +
            ranked.map(function (r, idx) {
              var pct = Math.min(100, Math.round(r.total * 100));
              return '<tr style="' + (r.blocked ? 'opacity:.55' : '') + '">' +
                '<td><span class="tag ' + (idx === 0 && !r.blocked ? 'tag-pink' : 'tag-gray') + '">#' + (idx + 1) + '</span></td>' +
                '<td><div class="prod-cell"><img src="' + esc(prodImg(r.p)) + '"><div>' +
                  '<div class="pn">' + esc(r.p.title) + (r.blocked ? ' <span class="tag tag-danger">已屏蔽/售完</span>' : '') + '</div>' +
                  '<div class="sub-bars"><span>风格 ' + r.sStyle + '</span><span>共购 ' + r.sCop + '</span><span>偏好 ' + r.sPref + '</span><span>毛利 ' + r.sMargin + '</span><span>新品 ' + r.sFresh + '</span>' + (r.pen ? '<span style="color:var(--danger)">惩罚 −' + r.pen + '</span>' : '') + '</div>' +
                '</div></div></td>' +
                '<td><div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px"><b>' + r.total.toFixed(3) + '</b><span style="color:var(--ink-3)">' + pct + '分</span></div><div class="score-bar-track"><div class="score-bar-fill" style="width:' + pct + '%"></div></div></td>' +
              '</tr>';
            }).join('') +
          '</tbody></table></div>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function renderRulesTab() {
    var r = ST.rules;
    var allBrands = ['GG Active', 'Urban Move', 'TrailPro'];
    var nonApparelCats = ['運動恢復', '健身器材', '包袋'];
    return '<div class="grid-even">' +
      '<div class="stack">' +
        '<div class="card">' +
          '<div class="card-hd"><h2>全局触发与排除规则 <span class="sub">PRD §3.1 / §3.6</span></h2></div>' +
          '<div class="card-bd stack" style="gap:14px">' +
            '<div class="form-grid">' +
              '<div class="field"><label>老客判定门槛（已付款未取消订单数）</label><input class="inp" type="number" min="1" max="10" value="' + r.minOrders + '" data-rule="minOrders"></div>' +
              '<div class="field"><label>已购同款排除窗口（天）</label><input class="inp" type="number" min="0" max="365" value="' + r.boughtWindowDays + '" data-rule="boughtWindowDays"><div class="hint">窗口内已购 SPU 不再重复推荐</div></div>' +
            '</div>' +
            '<label class="switch"><input type="checkbox"' + (r.excludeReturned ? ' checked' : '') + ' data-rule-chk="excludeReturned"><span class="track"></span><span>排除该用户历史退货过的 SPU</span></label>' +
            '<label class="switch"><input type="checkbox"' + (r.requirePrefSize ? ' checked' : '') + ' data-rule-chk="requirePrefSize"><span class="track"></span><span>只推荐「老客常用尺码有货」的款式（缺码自动跳过）</span></label>' +
            '<label class="switch"><input type="checkbox"' + (r.smartInCartMerge ? ' checked' : '') + ' data-rule-chk="smartInCartMerge"><span class="track"></span><span>智能车内凑套：车内已齐直接一键合并，缺 1 件只推 1 件</span></label>' +
            '<div style="padding:10px 12px;border-radius:8px;background:#f8fafc;border:1px solid var(--line)">' +
              '<div style="font-size:12px;font-weight:700;margin-bottom:6px">非服装类目屏蔽清单（不触发穿搭套，也不入服装槽位）</div>' +
              '<div style="display:flex;gap:6px;flex-wrap:wrap">' + nonApparelCats.map(function (c) { return '<span class="tag tag-gray">✕ ' + c + '</span>'; }).join('') + '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +

        '<div class="card">' +
          '<div class="card-hd"><h2>演示老客测试画像 <span class="sub">保存发布后直接同步前台原型</span></h2></div>' +
          '<div class="card-bd stack" style="gap:14px">' +
            '<div class="field"><label>老客偏好品牌（命中时在前台高亮与加权）</label><div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:6px">' +
              allBrands.map(function (br) {
                var on = ST.user.brandPref.indexOf(br) > -1;
                return '<label class="switch"><input type="checkbox"' + (on ? ' checked' : '') + ' data-pref-brand="' + esc(br) + '"><span class="track"></span><span>' + esc(br) + '</span></label>';
              }).join('') +
            '</div></div>' +
            '<div class="form-grid">' +
              '<div class="field"><label>服装常用尺码</label><select class="sel" data-pref-size="服裝">' +
                ['M', 'L', 'XL', '2XL'].map(function (sz) { return '<option value="' + sz + '"' + (ST.user.sizePref['服裝'] === sz ? ' selected' : '') + '>' + sz + '</option>'; }).join('') +
              '</select></div>' +
              '<div class="field"><label>运动鞋常用尺码</label><select class="sel" data-pref-size="運動鞋">' +
                ['39', '40', '41', '42', '43'].map(function (sz) { return '<option value="' + sz + '"' + (ST.user.sizePref['運動鞋'] === sz ? ' selected' : '') + '>' + sz + '</option>'; }).join('') +
              '</select></div>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-hd"><h2>商品黑名单 <span class="sub">黑名单中的商品在前台永不作为搭配推荐（当前 ' + ST.blacklist.length + ' 件）</span></h2></div>' +
        '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>商品</th><th>类目</th><th>黑名单状态</th></tr></thead><tbody>' +
          D.products.filter(function (p) { return catOf(p.id) === '服裝' || catOf(p.id) === '運動鞋'; }).map(function (p) {
            var bl = ST.blacklist.indexOf(p.id) > -1;
            return '<tr>' +
              '<td><div class="prod-cell"><img src="' + esc(prodImg(p)) + '"><div><div class="pn">' + esc(p.title) + '</div><div class="pm">SPU #' + p.id + ' · ' + esc(brandOf(p.id)) + '</div></div></div></td>' +
              '<td><span class="tag tag-gray">' + esc(catOf(p.id)) + '</span></td>' +
              '<td><label class="switch danger"><input type="checkbox"' + (bl ? ' checked' : '') + ' data-act-bl="' + p.id + '"><span class="track"></span><span>' + (bl ? '已拉黑' : '允许推荐') + '</span></label></td>' +
            '</tr>';
          }).join('') +
        '</tbody></table></div>' +
      '</div>' +
    '</div>';
  }

  function renderAnalyticsTab() {
    var kpis = [
      { label: '套装卡片曝光 UV（近7日）', val: '12,840', sub: '老客加购页覆盖率 68.2%', badge: '主流量', cls: 'tag-blue' },
      { label: '套装一键加购率', val: '9.4%', sub: '目标 ≥ 8.0%（+1.4pp）', badge: '✓ 达标', cls: 'tag-ok' },
      { label: '客单价（AOV）提升', val: '+13.8%', sub: '实验组 NT$2,340 vs 对照组 NT$2,056', badge: '✓ 超目标', cls: 'tag-ok' },
      { label: '槽位换款 / 看上身图交互率', val: '34.6%', sub: '换鞋交互占比 71% · 点开大图 18.2%', badge: '高互动', cls: 'tag-pink' },
      { label: '套装订单综合毛利率', val: '41.6%', sub: '对照组 42.1%（差值 −0.5pp，护栏 ≥ −1pp）', badge: '✓ 护栏正常', cls: 'tag-ok' },
      { label: '订单取消率 / 30日退货率', val: '20.1% / 6.4%', sub: '基线 21.0% / 6.1%（均在护栏内）', badge: '✓ 护栏正常', cls: 'tag-ok' }
    ];

    var days = ['12/09', '12/10', '12/11', '12/12', '12/13', '12/14', '12/15'];
    var rates = [7.6, 8.1, 8.4, 9.0, 9.2, 9.8, 9.4];
    var pts = rates.map(function (v, i) {
      var x = 44 + i * 86;
      var y = 175 - ((v - 6) / 5) * 135;
      return { x: x, y: y, v: v, d: days[i] };
    });
    var poly = pts.map(function (p) { return p.x + ',' + p.y; }).join(' ');

    var topCombos = [
      { key: '249800_250151_250358', label: '女装灰T + 黑夹克 + 白红小白鞋', views: 3420, ctr: '11.2%', orders: 383, gmv: 762170 },
      { key: '249800_250105_250151', label: '黑夹克 + 灰马甲 + 白红小白鞋', views: 3180, ctr: '9.8%', orders: 312, gmv: 770640 },
      { key: '249802_250151_250358', label: '女装灰T + 黑夹克 + 飞织网面鞋', views: 2290, ctr: '9.1%', orders: 208, gmv: 432640 },
      { key: '249802_250105_250151', label: '黑夹克 + 灰马甲 + 飞织网面鞋', views: 1940, ctr: '8.5%', orders: 165, gmv: 407550 },
      { key: '249858_250105_250151', label: '黑夹克 + 灰马甲 + 卡其高帮鞋', views: 1120, ctr: '7.4%', orders: 83, gmv: 229080 }
    ];

    return '<div class="stack">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">' +
        '<span class="tag tag-warn">数据说明：以下指标为 PRD §1.2 原型示例数据，上线后对接 bundle_event_log 与蜗牛购订单表</span>' +
        '<span class="tag tag-blue">Meta Pixel ID: 963808868047168 · 实验分流 50% / 50%</span>' +
      '</div>' +
      '<div class="kpi-grid">' +
        kpis.map(function (k) {
          return '<div class="kpi-card"><div class="kpi-top"><span>' + k.label + '</span><span class="tag ' + k.cls + '">' + k.badge + '</span></div>' +
            '<div class="kpi-val">' + k.val + '</div><div class="kpi-sub"><span>' + k.sub + '</span></div></div>';
        }).join('') +
      '</div>' +

      '<div class="grid-even">' +
        '<div class="card">' +
          '<div class="card-hd"><h2>近 7 日套装一键加购率趋势 <span class="sub">虚线为 8.0% 目标线</span></h2></div>' +
          '<div class="card-bd chart-box">' +
            '<svg class="chart-svg" viewBox="0 0 600 210">' +
              '<line x1="36" y1="121" x2="578" y2="121" stroke="#FD2058" stroke-dasharray="5,4" stroke-opacity="0.45"/>' +
              '<text x="580" y="124" font-size="10" fill="#FD2058" text-anchor="end">目标 8.0%</text>' +
              '<line x1="36" y1="175" x2="578" y2="175" stroke="#e5e7eb"/>' +
              '<polyline fill="none" stroke="#FD2058" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" points="' + poly + '"/>' +
              pts.map(function (p) {
                return '<circle cx="' + p.x + '" cy="' + p.y + '" r="4.5" fill="#fff" stroke="#FD2058" stroke-width="2.5"/>' +
                  '<text x="' + p.x + '" y="' + (p.y - 10) + '" font-size="11" font-weight="700" fill="#181c25" text-anchor="middle">' + p.v + '%</text>' +
                  '<text x="' + p.x + '" y="196" font-size="11" fill="#8a94a6" text-anchor="middle">' + p.d + '</text>';
              }).join('') +
            '</svg>' +
          '</div>' +
        '</div>' +

        '<div class="card">' +
          '<div class="card-hd"><h2>A/B 实验核心指标对比 <span class="sub">老客随机分流 50% vs 50%</span></h2></div>' +
          '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>指标</th><th>对照组（无套装卡）</th><th>实验组（上线套装卡）</th><th>变化</th></tr></thead><tbody>' +
            '<tr><td>加购页结账转化率</td><td>24.3%</td><td><b>25.1%</b></td><td><span class="tag tag-ok">+0.8pp</span></td></tr>' +
            '<tr><td>已付款客单价 (AOV)</td><td>NT$2,056</td><td><b>NT$2,340</b></td><td><span class="tag tag-ok">+13.8%</span></td></tr>' +
            '<tr><td>笔均件数 (UPT)</td><td>1.42 件</td><td><b>2.18 件</b></td><td><span class="tag tag-ok">+0.76 件</span></td></tr>' +
            '<tr><td>订单毛利率</td><td>42.1%</td><td><b>41.6%</b></td><td><span class="tag tag-ok">−0.5pp ✓</span></td></tr>' +
            '<tr><td>订单取消率</td><td>21.0%</td><td><b>20.1%</b></td><td><span class="tag tag-ok">−0.9pp ✓</span></td></tr>' +
          '</tbody></table></div>' +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-hd"><h2>热门 3 件搭配组合转化排行 <span class="sub">含整套上身图预览与 GMV 贡献</span></h2></div>' +
        '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>排名</th><th>整套搭配组合</th><th>曝光 UV</th><th>一键加购率</th><th>成交套数</th><th>套装 GMV</th></tr></thead><tbody>' +
          topCombos.map(function (c, i) {
            var url = ST.outfitLooks[c.key] || '';
            return '<tr>' +
              '<td><span class="tag ' + (i < 2 ? 'tag-pink' : 'tag-gray') + '">TOP ' + (i + 1) + '</span></td>' +
              '<td><div class="prod-cell">' + (url ? '<img src="' + esc(url) + '" style="width:42px;height:56px;cursor:pointer" data-act="zoom-look" data-url="' + esc(url) + '" data-key="' + esc(c.key) + '">' : '') +
                '<div><div class="pn">' + esc(c.label) + '</div><div class="pm">组合键：' + esc(c.key) + '</div></div></div></td>' +
              '<td>' + money(c.views) + '</td>' +
              '<td><b style="color:var(--pink)">' + c.ctr + '</b></td>' +
              '<td>' + money(c.orders) + ' 套</td>' +
              '<td><b>NT$' + money(c.gmv) + '</b></td>' +
            '</tr>';
          }).join('') +
        '</tbody></table></div>' +
      '</div>' +
    '</div>';
  }

  /* ---------- 主渲染 ---------- */
  function render() {
    var curNav = NAV_ITEMS.filter(function (n) { return n.id === ST.tab; })[0] || NAV_ITEMS[0];
    var bodyHtml = ST.tab === 'templates' ? renderTemplatesTab()
      : ST.tab === 'pool' ? renderPoolTab()
      : ST.tab === 'weights' ? renderWeightsTab()
      : ST.tab === 'rules' ? renderRulesTab()
      : renderAnalyticsTab();

    var syncPill = ST.dirty
      ? '<span class="sync-pill dirty"><i></i>有未发布修改</span>'
      : '<span class="sync-pill"><i></i>' + (ST.publishedAt ? '已于 ' + ST.publishedAt + ' 同步前台' : '与前台默认配置一致') + '</span>';

    root.innerHTML = '<div class="adm-shell">' +
      '<aside class="adm-side">' +
        '<div class="adm-brand"><img src="../image/logo-72.png" alt=""><div><div class="bt1">逛逛运动 · 搭配后台</div><div class="bt2">老客套装推荐运营台</div></div></div>' +
        '<nav class="adm-nav">' +
          '<div class="adm-nav-group">套装搭配配置</div>' +
          NAV_ITEMS.slice(0, 4).map(function (n) {
            return '<button class="adm-nav-item' + (ST.tab === n.id ? ' on' : '') + '" data-act="nav" data-v="' + n.id + '">' +
              '<span class="ico">' + n.ico + '</span><span>' + n.label + '</span>' +
              (n.id === 'pool' ? '<span class="cnt">' + Object.keys(ST.outfitLooks).length + '套</span>' : '') +
            '</button>';
          }).join('') +
          '<div class="adm-nav-group">效果与护栏</div>' +
          '<button class="adm-nav-item' + (ST.tab === 'analytics' ? ' on' : '') + '" data-act="nav" data-v="analytics">' +
            '<span class="ico">📊</span><span>搭配效果看板</span>' +
          '</button>' +
        '</nav>' +
        '<div class="adm-side-foot">' +
          '<div>当前模板：<b>' + esc(ST.bundle.id) + ' · ' + esc(ST.bundle.name) + '</b></div>' +
          '<a href="../shop/index.html#/cart?demo=basic" target="_blank">📱 打开前台商城验证 ↗</a>' +
        '</div>' +
      '</aside>' +
      '<main class="adm-main">' +
        '<header class="adm-top">' +
          '<div class="adm-top-l"><h1>' + curNav.label + '</h1><p>' + curNav.desc + '</p></div>' +
          '<div class="adm-top-r">' +
            syncPill +
            '<button class="btn btn-ghost" data-act="reset-all">恢复默认</button>' +
            '<a class="btn btn-soft" href="../shop/index.html#/cart?demo=basic" target="_blank">打开前台原型 ↗</a>' +
            '<button class="btn btn-primary" data-act="publish">发布至前台原型</button>' +
          '</div>' +
        '</header>' +
        '<section class="adm-body">' + bodyHtml + '</section>' +
      '</main>' +
    '</div>';
  }

  /* ---------- 弹窗 & Toast ---------- */
  function openModal(html) {
    closeModal();
    var m = document.createElement('div');
    m.id = 'adm-modal';
    m.innerHTML = '<div class="modal-mask" data-act="close-modal"><div class="modal" onclick="event.stopPropagation()">' + html + '</div></div>';
    document.body.appendChild(m);
  }
  function closeModal() {
    var m = document.getElementById('adm-modal');
    if (m) m.remove();
  }
  var toastTimer;
  function toast(msg) {
    var t = document.getElementById('adm-toast');
    if (!t) { t = document.createElement('div'); t.id = 'adm-toast'; document.body.appendChild(t); }
    t.innerHTML = '<div class="adm-toast">' + esc(msg) + '</div>';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.innerHTML = ''; }, 2400);
  }

  function openAddLookModal() {
    var apparels = D.products.filter(function (p) { return catOf(p.id) === '服裝'; });
    var shoes = D.products.filter(function (p) { return catOf(p.id) === '運動鞋'; });
    openModal(
      '<div class="modal-hd"><h3>新增组合上身效果图映射</h3><button class="modal-close" data-act="close-modal">×</button></div>' +
      '<div class="modal-bd stack" style="gap:12px">' +
        '<div class="field"><label>单品 1（主服装）</label><select class="sel" id="ml_p1">' + apparels.map(function (p) { return '<option value="' + p.id + '">#' + p.id + ' · ' + esc(p.title) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label>单品 2（搭配外套）</label><select class="sel" id="ml_p2">' + apparels.map(function (p, i) { return '<option value="' + p.id + '"' + (i === 1 ? ' selected' : '') + '>#' + p.id + ' · ' + esc(p.title) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label>单品 3（运动鞋）</label><select class="sel" id="ml_p3">' + shoes.map(function (p) { return '<option value="' + p.id + '">#' + p.id + ' · ' + esc(p.title) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label>上身效果图路径或 URL</label><input class="inp" id="ml_url" value="../image/outfits/outfit_249800_250105_250151.jpg" placeholder="输入图片路径或 URL"></div>' +
      '</div>' +
      '<div class="modal-ft"><button class="btn btn-ghost" data-act="close-modal">取消</button><button class="btn btn-primary" data-act="save-add-look">保存映射</button></div>'
    );
  }

  /* ---------- 全局事件委派 ---------- */
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]');
    if (!el) return;
    var act = el.getAttribute('data-act');
    var v = el.getAttribute('data-v');
    var sIdx = +el.getAttribute('data-slot');
    var pid = +el.getAttribute('data-pid');

    switch (act) {
      case 'nav': ST.tab = v; render(); break;
      case 'pool-sub': ST.poolSub = v; render(); break;
      case 'go-pool': ST.tab = 'pool'; ST.poolSub = 'slot_' + sIdx; render(); break;
      case 'publish': publishConfig(); break;
      case 'reset-all': resetToDefault(); break;
      case 'close-modal': closeModal(); break;
      case 'pv-pick':
        ST.previewPicks[sIdx] = pid;
        render();
        break;
      case 'slot-add':
        ST.bundle.slots.push({ name: '新槽位', costCap: 400, priceTier: 'P1–P2', pool: [] });
        markDirty(); render(); toast('已新增槽位，请点击「管理候选池」选品');
        break;
      case 'slot-del':
        ST.bundle.slots.splice(sIdx, 1);
        ST.previewPicks = {};
        markDirty(); render(); toast('已删除槽位');
        break;
      case 'slot-move':
        var d = +el.getAttribute('data-d');
        var tIdx = sIdx + d;
        if (tIdx >= 0 && tIdx < ST.bundle.slots.length) {
          var tmp = ST.bundle.slots[sIdx];
          ST.bundle.slots[sIdx] = ST.bundle.slots[tIdx];
          ST.bundle.slots[tIdx] = tmp;
          ST.previewPicks = {};
          markDirty(); render();
        }
        break;
      case 'pool-pin':
        var idx = +el.getAttribute('data-i');
        var arr = ST.bundle.slots[sIdx].pool;
        var item = arr.splice(idx, 1)[0];
        arr.unshift(item);
        markDirty(); render(); toast('已置顶为默认推荐首位');
        break;
      case 'pool-move':
        var mi = +el.getAttribute('data-i'), md = +el.getAttribute('data-d');
        var marr = ST.bundle.slots[sIdx].pool;
        var mt = mi + md;
        if (mt >= 0 && mt < marr.length) {
          var sw = marr[mi]; marr[mi] = marr[mt]; marr[mt] = sw;
          markDirty(); render();
        }
        break;
      case 'pool-add':
        var ap = ST.bundle.slots[sIdx].pool;
        if (ap.indexOf(pid) < 0) { ap.push(pid); markDirty(); render(); toast('已加入「' + ST.bundle.slots[sIdx].name + '」候选池'); }
        break;
      case 'pool-remove':
        ST.bundle.slots[sIdx].pool = ST.bundle.slots[sIdx].pool.filter(function (x) { return x !== pid; });
        markDirty(); render(); toast('已从候选池移出');
        break;
      case 'w-norm':
        var w = ST.weights;
        var sum = w.style + w.copurchase + w.pref + w.margin + w.fresh;
        if (!sum) { ST.weights = { style: 20, copurchase: 20, pref: 20, margin: 20, fresh: 20 }; }
        else {
          var keys = ['style', 'copurchase', 'pref', 'margin', 'fresh'];
          var acc = 0;
          keys.forEach(function (k, i) {
            if (i === keys.length - 1) w[k] = Math.max(0, 100 - acc);
            else { w[k] = Math.round((w[k] / sum) * 100); acc += w[k]; }
          });
        }
        markDirty(); render(); toast('权重已自动归一化至 100%');
        break;
      case 'w-reset':
        ST.weights = { style: 30, copurchase: 25, pref: 20, margin: 15, fresh: 10 };
        markDirty(); render(); toast('已恢复 PRD 默认权重');
        break;
      case 'w-apply-order':
        var ws = Math.min(ST.weightSlotIdx, ST.bundle.slots.length - 1);
        var sorted = scoreCandidates(ws, ST.weightMainPid).map(function (r) { return r.pid; });
        var rest = ST.bundle.slots[ws].pool.filter(function (id) { return sorted.indexOf(id) < 0; });
        ST.bundle.slots[ws].pool = sorted.concat(rest);
        markDirty(); render(); toast('已按当前算法试算得分更新「' + ST.bundle.slots[ws].name + '」排序');
        break;
      case 'zoom-look':
        var url = el.getAttribute('data-url'), key = el.getAttribute('data-key');
        openModal(
          '<div class="modal-hd"><h3>整套上身效果图预览 <span class="tag tag-gray">' + esc(key) + '</span></h3><button class="modal-close" data-act="close-modal">×</button></div>' +
          '<div class="modal-bd" style="text-align:center;background:#ececec;padding:12px"><img src="' + esc(url) + '" style="max-height:66vh;margin:0 auto;border-radius:8px"></div>'
        );
        break;
      case 'open-add-look':
        openAddLookModal();
        break;
      case 'save-add-look':
        var p1 = +document.getElementById('ml_p1').value;
        var p2 = +document.getElementById('ml_p2').value;
        var p3 = +document.getElementById('ml_p3').value;
        var u = document.getElementById('ml_url').value.trim();
        if (p1 === p2) { toast('单品 1 与单品 2 不能相同'); break; }
        if (!u) { toast('请填写图片路径'); break; }
        var lk = [p1, p2, p3].sort(function (a, b) { return a - b; }).join('_');
        ST.outfitLooks[lk] = u;
        markDirty(); closeModal(); render(); toast('已保存组合上身图映射：' + lk);
        break;
      case 'look-edit-url':
        var ek = el.getAttribute('data-key');
        openModal(
          '<div class="modal-hd"><h3>修改上身图路径（' + esc(ek) + '）</h3><button class="modal-close" data-act="close-modal">×</button></div>' +
          '<div class="modal-bd"><div class="field"><label>图片路径或 URL</label><input class="inp" id="el_url" value="' + esc(ST.outfitLooks[ek] || '') + '"></div></div>' +
          '<div class="modal-ft"><button class="btn btn-ghost" data-act="close-modal">取消</button><button class="btn btn-primary" data-act="save-edit-look" data-key="' + esc(ek) + '">保存</button></div>'
        );
        break;
      case 'save-edit-look':
        var sk = el.getAttribute('data-key');
        var nu = document.getElementById('el_url').value.trim();
        if (!nu) { toast('路径不能为空'); break; }
        ST.outfitLooks[sk] = nu;
        markDirty(); closeModal(); render(); toast('已更新上身图路径');
        break;
      case 'look-reset':
        var rk = el.getAttribute('data-key');
        if (B_DEF.outfitLooks && B_DEF.outfitLooks[rk]) {
          ST.outfitLooks[rk] = B_DEF.outfitLooks[rk];
          markDirty(); render(); toast('已还原默认上身图');
        }
        break;
      case 'look-del':
        var dk = el.getAttribute('data-key');
        delete ST.outfitLooks[dk];
        markDirty(); render(); toast('已删除该组合上身图');
        break;
    }
  });

  document.addEventListener('input', function (e) {
    var t = e.target;
    var bind = t.getAttribute('data-bind');
    if (bind === 'tplName') { ST.bundle.name = t.value; markDirty(); return; }
    if (bind === 'tplRate') { ST.bundle.rate = parseFloat(t.value) || 0.8; markDirty(); render(); return; }
    if (bind === 'targetMargin') { ST.bundle.targetMargin = parseInt(t.value, 10) || 35; markDirty(); render(); return; }
    if (bind === 'catalogFilter') { ST.catalogFilter = t.value; render(); var inp = document.querySelector('[data-bind="catalogFilter"]'); if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); } return; }
    if (t.hasAttribute('data-slot-name')) {
      ST.bundle.slots[+t.getAttribute('data-slot-name')].name = t.value;
      markDirty();
      return;
    }
    if (t.hasAttribute('data-slot-cap')) {
      ST.bundle.slots[+t.getAttribute('data-slot-cap')].costCap = parseInt(t.value, 10) || 0;
      markDirty();
      return;
    }
    if (t.hasAttribute('data-weight')) {
      ST.weights[t.getAttribute('data-weight')] = parseInt(t.value, 10) || 0;
      markDirty(); render();
      return;
    }
    if (t.hasAttribute('data-pen')) {
      ST.penalties[t.getAttribute('data-pen')] = parseFloat(t.value) || 0;
      markDirty(); render();
      return;
    }
    if (t.hasAttribute('data-rule')) {
      ST.rules[t.getAttribute('data-rule')] = parseInt(t.value, 10) || 0;
      markDirty();
      return;
    }
  });

  document.addEventListener('change', function (e) {
    var t = e.target;
    var bind = t.getAttribute('data-bind');
    if (bind === 'tplEnabled') { ST.bundle.enabled = t.checked; markDirty(); render(); return; }
    if (bind === 'maxPerOrder') { ST.bundle.maxPerOrder = +t.value; markDirty(); render(); return; }
    if (bind === 'previewMainPid') { ST.previewMainPid = +t.value; ST.previewPicks = {}; render(); return; }
    if (bind === 'weightMainPid') { ST.weightMainPid = +t.value; render(); return; }
    if (bind === 'weightSlotIdx') { ST.weightSlotIdx = +t.value; render(); return; }
    if (t.hasAttribute('data-slot-name') || t.hasAttribute('data-slot-cap')) { render(); return; }
    if (t.hasAttribute('data-act-sold')) {
      var sp = +t.getAttribute('data-act-sold');
      if (t.checked) { if (ST.justSoldOut.indexOf(sp) < 0) ST.justSoldOut.push(sp); }
      else ST.justSoldOut = ST.justSoldOut.filter(function (x) { return x !== sp; });
      markDirty(); render(); toast(t.checked ? '已标记为刚售完（前台将自动顺延有货款）' : '已恢复正常在售');
      return;
    }
    if (t.hasAttribute('data-act-bl')) {
      var bp = +t.getAttribute('data-act-bl');
      if (t.checked) { if (ST.blacklist.indexOf(bp) < 0) ST.blacklist.push(bp); }
      else ST.blacklist = ST.blacklist.filter(function (x) { return x !== bp; });
      markDirty(); render(); toast(t.checked ? '已加入黑名单（发布后前台不再推荐）' : '已移出黑名单');
      return;
    }
    if (t.hasAttribute('data-rule-chk')) {
      ST.rules[t.getAttribute('data-rule-chk')] = t.checked;
      markDirty(); render();
      return;
    }
    if (t.hasAttribute('data-pref-brand')) {
      var br = t.getAttribute('data-pref-brand');
      if (t.checked) { if (ST.user.brandPref.indexOf(br) < 0) ST.user.brandPref.push(br); }
      else ST.user.brandPref = ST.user.brandPref.filter(function (x) { return x !== br; });
      markDirty(); render();
      return;
    }
    if (t.hasAttribute('data-pref-size')) {
      ST.user.sizePref[t.getAttribute('data-pref-size')] = t.value;
      markDirty(); render();
      return;
    }
    if (t.hasAttribute('data-look-upload')) {
      var lk = t.getAttribute('data-look-upload');
      var file = t.files && t.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        ST.outfitLooks[lk] = reader.result;
        markDirty(); render(); toast('已替换组合上身图（点击「发布至前台原型」即可同步）');
      };
      reader.readAsDataURL(file);
    }
  });

  render();
})();
