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

  var meta = loadMeta();
  var ST = {
    mode: 'ai', // 'ai' | 'manual'
    dirty: false,
    publishedAt: meta.publishedAt || null,
    ai: {
      mainPid: 250151,
      style: 'commute', // commute | street | outdoor | margin
      skipSoldOut: true,
      matchPrefSize: true,
      generating: false,
      appliedId: null
    },
    previewMainPid: 250151,
    previewPicks: {},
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
    outfitLooks: clone(B.outfitLooks || {})
  };

  function markDirty() { ST.dirty = true; }

  function publishConfig() {
    var payload = {
      justSoldOut: ST.justSoldOut.slice(),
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
    saveMeta({ publishedAt: ts });
    render();
    toast('已发布至前台原型！打开/刷新前台购物车即可体验最新搭配');
  }

  function resetToDefault() {
    try {
      localStorage.removeItem('gg_admin_bundle_cfg');
      localStorage.removeItem('gg_admin_meta_v2');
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
    ST.previewMainPid = 250151;
    ST.previewPicks = {};
    ST.ai.mainPid = 250151;
    ST.ai.style = 'commute';
    ST.ai.appliedId = null;
    ST.dirty = false;
    ST.publishedAt = null;
    render();
    toast('已恢复默认演示搭配配置');
  }

  /* ---------- 通用搭配计算 ---------- */
  function isSoldOut(pid) { return ST.justSoldOut.indexOf(pid) > -1; }
  function sellablePoolFor(slot, excludePid) {
    return slot.pool.filter(function (pid) { return pid !== excludePid && PM[pid] && !isSoldOut(pid); });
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
    var items = [{ role: '你選的', isMain: true, pid: mainPid, list: mp.minPrice || listPrice(mp), cost: costOf(mainPid) }];
    var slotStates = [];
    ST.bundle.slots.forEach(function (slot, idx) {
      var avail = sellablePoolFor(slot, mainPid);
      var picked = ST.previewPicks[idx];
      if (!picked || avail.indexOf(picked) < 0) picked = avail[0] || null;
      slotStates.push({ idx: idx, slot: slot, avail: avail, picked: picked });
      if (picked && PM[picked]) {
        items.push({ role: slot.name, isMain: false, pid: picked, list: listPrice(PM[picked]), cost: costOf(picked) });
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
      marginPass: marginPct >= ST.bundle.targetMargin && saving > 0, look: look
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
    var outerPid = mainPid === 250151 ? 250105 : 250151;
    var shoeDefs = [
      {
        pid: 249800,
        name: '经典百搭小白鞋方案',
        tags: ['百搭通勤', '爆款共购'],
        scores: { commute: 96, street: 90, outdoor: 82, margin: 93 },
        reason: mainPid === 250358
          ? '灰印花 T 恤 + 黑色翻领夹克叠穿，配白红厚底小白鞋提亮下半身比例，最符合老客通勤休闲高频复购偏好。'
          : '黑色夹克与灰色多口袋马甲同属低饱和暗色系，搭配白红厚底小白鞋清爽提亮，视觉层次最均衡。'
      },
      {
        pid: 249802,
        name: '潮流飞织机能方案',
        tags: ['运动街头', '新品加权'],
        scores: { commute: 90, street: 97, outdoor: 88, margin: 89 },
        reason: '黑白撞色镂空厚底飞织运动鞋与暗色外套呼应，兼具透气脚感与街头辨识度，适合年轻运动客群。'
      },
      {
        pid: 249858,
        name: '大地色户外工装方案',
        tags: ['户外机能', '秋冬耐磨'],
        scores: { commute: 83, street: 86, outdoor: 96, margin: 91 },
        reason: '卡其麂皮高帮侧拉链运动鞋与夹克卡其内领颜色呼应，突出秋冬保暖与户外机能感，拉升客单价明显。'
      }
    ];

    var plans = shoeDefs.map(function (sd) {
      var pids = [mainPid, outerPid, sd.pid];
      var mp = PM[mainPid], op = PM[outerPid], sp = PM[sd.pid];
      var listTotal = (mp.minPrice || listPrice(mp)) + listPrice(op) + listPrice(sp);
      var costTotal = costOf(mainPid) + costOf(outerPid) + costOf(sd.pid);
      var bundlePrice = Math.round(listTotal * ST.bundle.rate / 10) * 10;
      var saving = Math.max(0, listTotal - bundlePrice);
      var marginPct = bundlePrice > 0 ? ((bundlePrice - costTotal) / bundlePrice) * 100 : 0;
      var look = resolveOutfitLook(pids);
      var baseScore = sd.scores[ST.ai.style] || 90;
      if (ST.ai.style === 'margin') baseScore = Math.min(99, Math.round(62 + marginPct * 0.72));
      return {
        id: mainPid + '_' + outerPid + '_' + sd.pid,
        name: sd.name,
        score: baseScore,
        tags: sd.tags,
        reason: sd.reason,
        mainPid: mainPid,
        outerPid: outerPid,
        shoePid: sd.pid,
        listTotal: listTotal,
        bundlePrice: bundlePrice,
        saving: saving,
        marginPct: marginPct,
        lookUrl: look.url,
        lookKey: look.key
      };
    });

    plans.sort(function (a, b) { return b.score - a.score; });
    return plans;
  }

  function applyAiPlan(plan, goManual) {
    // 调整槽位顺序，使该 AI 方案中的外套和运动鞋排在各自槽位的首位（默认推荐）
    var allOuters = [plan.outerPid, 250151, 247941, 250105].filter(function (v, i, a) { return a.indexOf(v) === i && PM[v]; });
    var allShoes = [plan.shoePid, 249800, 249802, 249858].filter(function (v, i, a) { return a.indexOf(v) === i && PM[v]; });

    if (ST.bundle.slots.length < 2) {
      ST.bundle.slots = [
        { name: '外套', pool: allOuters },
        { name: '運動鞋', pool: allShoes }
      ];
    } else {
      ST.bundle.slots[0].pool = allOuters;
      ST.bundle.slots[1].pool = allShoes;
    }
    if (ST.ai.skipSoldOut && ST.justSoldOut.indexOf(247941) < 0) {
      ST.justSoldOut.push(247941);
    }
    ST.bundle.enabled = true;
    ST.previewMainPid = plan.mainPid;
    ST.previewPicks = { 0: plan.outerPid, 1: plan.shoePid };
    ST.ai.appliedId = plan.id;
    markDirty();
    if (goManual) {
      ST.mode = 'manual';
      render();
      toast('已载入「' + plan.name + '」到手工配置，可继续微调单品或上身图');
    } else {
      render();
      toast('已采用「' + plan.name + '」，右侧手机预览已同步，点击右上角即可发布至前台');
    }
  }

  /* ---------- 视图渲染 ---------- */
  function renderPhonePreview(combo) {
    var mainOptions = [250151, 250358, 250105].filter(function (id) { return PM[id]; });
    var inner;
    if (!ST.bundle.enabled) {
      inner = '<div class="pv-empty">当前套装处于 <b>停用状态</b><br>前台购物车将不展示搭配卡片</div>';
    } else if (!combo || combo.items.length < 2) {
      inner = '<div class="pv-empty">当前主商品下暂无足够的可售搭配款<br>请采用 AI 方案或在手工模式添加商品</div>';
    } else {
      var addCount = combo.items.length - 1;
      inner = '<div class="pv-card">' +
        '<div class="pv-lead"><div><div class="pt">再加 ' + addCount + ' 件湊套</div><div class="ps">省 NT$' + money(combo.saving) + ' · 可享免運</div></div>' +
          '<span class="pbtn">一鍵加入</span></div>' +
        '<div class="pv-look">' +
          '<div class="pv-look-img" data-act="zoom-look" data-url="' + esc(combo.look.url) + '" data-key="' + esc(combo.look.key) + '">' +
            (combo.look.url ? '<img src="' + esc(combo.look.url) + '" alt="上身效果">' : '') +
            '<span>上身效果</span></div>' +
          '<div class="pv-look-r">' +
            combo.items.map(function (it) {
              return '<div class="pv-row"><span class="rt' + (it.isMain ? ' m' : '') + '">' + esc(it.role) + '</span>' +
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
      '</div>';
    }

    return '<div class="phone-wrap">' +
      '<div class="card" style="margin-bottom:10px"><div class="card-bd" style="padding:11px 13px">' +
        '<div class="field"><label>前台预览主商品（切换查看男女款上身效果）</label>' +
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

  function renderAiMode() {
    var mainCandidates = [250151, 250358, 250105].filter(function (id) { return PM[id]; });
    var plans = generateAiPlans();

    return '<div class="stack">' +
      '<div class="card">' +
        '<div class="card-hd">' +
          '<h2>✨ AI 自动搭配条件 <span class="sub">选择主服装与风格目标，AI 自动匹配同档在售单品与全身试穿效果图</span></h2>' +
          '<span class="tag tag-purple">当前折扣 ' + (Math.round(ST.bundle.rate * 100) / 10) + ' 折</span>' +
        '</div>' +
        '<div class="card-bd stack" style="gap:14px">' +
          '<div class="field"><label>1. 选择搭配主商品（仅服装类可触发）</label>' +
            '<div class="ai-chips">' +
              mainCandidates.map(function (id) {
                var p = PM[id], on = ST.ai.mainPid === id;
                return '<button type="button" class="ai-main-chip' + (on ? ' on' : '') + '" data-act="ai-main" data-pid="' + id + '">' +
                  '<img src="' + esc(prodImg(p)) + '"><div><div class="mc-t">' + esc(p.title) + '</div><div class="mc-s">#' + id + ' · NT$' + money(p.minPrice || listPrice(p)) + '</div></div></button>';
              }).join('') +
            '</div>' +
          '</div>' +

          '<div class="field"><label>2. 选择 AI 搭配偏好</label>' +
            '<div class="style-pills">' +
              AI_STYLES.map(function (s) {
                return '<button type="button" class="style-pill' + (ST.ai.style === s.id ? ' on' : '') + '" data-act="ai-style" data-v="' + s.id + '">' + s.label + '</button>';
              }).join('') +
            '</div>' +
            '<div class="hint">' + AI_STYLES.filter(function (s) { return s.id === ST.ai.style; })[0].desc + '</div>' +
          '</div>' +

          '<div class="ai-bar">' +
            '<div class="ai-checks">' +
              '<label class="switch"><input type="checkbox"' + (ST.ai.skipSoldOut ? ' checked' : '') + ' data-ai-chk="skipSoldOut"><span class="track"></span><span>自动跳过刚售完款（#247941）</span></label>' +
              '<label class="switch"><input type="checkbox"' + (ST.ai.matchPrefSize ? ' checked' : '') + ' data-ai-chk="matchPrefSize"><span class="track"></span><span>仅推老客常用尺码有货款</span></label>' +
            '</div>' +
            '<button class="btn btn-ai" data-act="ai-run">✨ 重新生成搭配方案</button>' +
          '</div>' +
        '</div>' +
      '</div>' +

      (ST.ai.generating
        ? '<div class="ai-loading">✨ AI 正在结合商品风格、共购热度、尺码库存与全身试穿素材生成推荐方案...</div>'
        : '<div class="card">' +
            '<div class="card-hd"><h2>AI 推荐套装方案（共 ' + plans.length + ' 套）<span class="sub">按匹配度从高到低排序，点击「一键采用」立即生效</span></h2></div>' +
            '<div class="card-bd stack" style="gap:12px">' +
              plans.map(function (pl, idx) {
                var isApplied = ST.ai.appliedId === pl.id;
                var items = [
                  { role: '主商品', pid: pl.mainPid },
                  { role: '搭配外套', pid: pl.outerPid },
                  { role: '搭配运动鞋', pid: pl.shoePid }
                ];
                return '<div class="ai-plan' + (isApplied ? ' applied' : '') + '">' +
                  '<div class="ai-plan-look" data-act="zoom-look" data-url="' + esc(pl.lookUrl) + '" data-key="' + esc(pl.lookKey) + '">' +
                    '<img src="' + esc(pl.lookUrl) + '" alt="AI 上身效果">' +
                    '<span>匹配 ' + pl.score + '%</span>' +
                  '</div>' +
                  '<div class="ai-plan-body">' +
                    '<div class="ai-plan-top">' +
                      '<div class="ai-plan-title">' +
                        (idx === 0 ? '<span class="tag tag-purple">AI 首推</span>' : '<span class="tag tag-gray">方案 ' + (idx + 1) + '</span>') +
                        '<span>' + esc(pl.name) + '</span>' +
                        pl.tags.map(function (t) { return '<span class="tag tag-pink">' + esc(t) + '</span>'; }).join('') +
                        (isApplied ? '<span class="tag tag-ok">✓ 当前采用</span>' : '') +
                      '</div>' +
                    '</div>' +
                    '<div class="ai-plan-reason">' + esc(pl.reason) + '</div>' +
                    '<div class="ai-plan-items">' +
                      items.map(function (it) {
                        var p = PM[it.pid];
                        return '<div class="ai-item-chip"><img src="' + esc(prodImg(p)) + '"><div style="min-width:0"><div class="it-r">' + it.role + '</div><div class="it-n">' + esc(p.title) + '</div></div></div>';
                      }).join('') +
                    '</div>' +
                    '<div class="ai-plan-foot">' +
                      '<div class="ai-plan-nums">' +
                        '<span>套裝價 <b>NT$' + money(pl.bundlePrice) + '</b></span>' +
                        '<s>原價 NT$' + money(pl.listTotal) + '</s>' +
                        '<span class="tag tag-pink">省 NT$' + money(pl.saving) + '</span>' +
                        '<span class="tag ' + (pl.marginPct >= ST.bundle.targetMargin ? 'tag-ok' : 'tag-warn') + '">毛利 ' + pl.marginPct.toFixed(1) + '%</span>' +
                      '</div>' +
                      '<div class="ai-plan-ops">' +
                        '<button class="btn btn-ghost btn-sm" data-act="ai-to-manual" data-plan="' + esc(pl.id) + '">转入手工微调</button>' +
                        '<button class="btn btn-primary btn-sm" data-act="ai-apply" data-plan="' + esc(pl.id) + '">' + (isApplied ? '已采用' : '一键采用此方案') + '</button>' +
                      '</div>' +
                    '</div>' +
                  '</div>' +
                '</div>';
              }).join('') +
            '</div>' +
          '</div>'
      ) +
    '</div>';
  }

  function renderManualMode(combo) {
    var discountLabel = Math.round(ST.bundle.rate * 100) / 10;
    var lookKeys = Object.keys(ST.outfitLooks);

    return '<div class="stack">' +
      '<div class="card">' +
        '<div class="card-hd">' +
          '<h2>✋ 套装基础规则 <span class="sub">手工自定义前台展示名、折扣率、限购与启停状态</span></h2>' +
          '<label class="switch"><input type="checkbox"' + (ST.bundle.enabled ? ' checked' : '') + ' data-bind="tplEnabled"><span class="track"></span><span>' + (ST.bundle.enabled ? '已启用（前台展示）' : '已停用（前台隐藏）') + '</span></label>' +
        '</div>' +
        '<div class="card-bd">' +
          '<div class="form-grid-3">' +
            '<div class="field"><label>前台展示名称（繁体）</label><input class="inp" value="' + esc(ST.bundle.name) + '" data-bind="tplName"></div>' +
            '<div class="field"><label>套装折扣率（当前 ' + discountLabel + ' 折）</label>' +
              '<input class="range" type="range" min="0.55" max="0.95" step="0.01" value="' + ST.bundle.rate + '" data-bind="tplRate">' +
              '<div class="hint">原价合计 × ' + ST.bundle.rate.toFixed(2) + '（取整至 10 元）</div>' +
            '</div>' +
            '<div class="field"><label>每笔订单限购套数</label><select class="sel" data-bind="maxPerOrder">' +
              [1, 2, 3, 5].map(function (n) { return '<option value="' + n + '"' + (ST.bundle.maxPerOrder === n ? ' selected' : '') + '>最多 ' + n + ' 套</option>'; }).join('') +
            '</select></div>' +
          '</div>' +
          (combo ? '<div class="margin-strip' + (combo.marginPass ? '' : ' fail') + '">' +
            '<span>' + (combo.marginPass ? '✓ 毛利校验通过（护栏 ≥ ' + ST.bundle.targetMargin + '%）' : '⚠ 当前毛利低于 ' + ST.bundle.targetMargin + '%，建议调高折扣率') + '</span>' +
            '<span>套装价 <b style="color:var(--pink)">NT$' + money(combo.bundlePrice) + '</b> · 成本 NT$' + money(combo.costTotal) + ' · 预估毛利 <b>' + combo.marginPct.toFixed(1) + '%</b></span>' +
          '</div>' : '') +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-hd">' +
          '<h2>搭配槽位与商品配置 <span class="sub">排在首位且有货的款式为前台默认推荐，支持置顶、排序、售完模拟与添加全店商品</span></h2>' +
          '<button class="btn btn-soft btn-sm" data-act="slot-add">+ 新增槽位</button>' +
        '</div>' +
        '<div class="card-bd stack" style="gap:12px">' +
          ST.bundle.slots.map(function (slot, sIdx) {
            var availCnt = sellablePoolFor(slot, null).length;
            return '<div class="slot-box">' +
              '<div class="slot-box-hd">' +
                '<span class="slot-idx">#' + (sIdx + 1) + '</span>' +
                '<input class="inp" style="width:140px;height:28px" value="' + esc(slot.name) + '" data-slot-name="' + sIdx + '" placeholder="槽位名">' +
                '<span class="tag ' + (availCnt > 0 ? 'tag-ok' : 'tag-danger') + '">可售 ' + availCnt + ' / ' + slot.pool.length + ' 款</span>' +
                '<div style="margin-left:auto;display:flex;gap:6px">' +
                  '<button class="btn btn-primary btn-xs" data-act="open-picker" data-slot="' + sIdx + '">+ 添加商品</button>' +
                  (ST.bundle.slots.length > 1 ? '<button class="btn btn-ghost btn-xs" style="color:var(--danger)" data-act="slot-del" data-slot="' + sIdx + '">删除槽位</button>' : '') +
                '</div>' +
              '</div>' +
              '<div class="slot-list">' +
                slot.pool.map(function (pid, i) {
                  var p = PM[pid];
                  if (!p) return '';
                  var sold = isSoldOut(pid);
                  return '<div class="slot-prod-row' + (sold ? ' sold' : '') + '">' +
                    '<img src="' + esc(prodImg(p)) + '">' +
                    '<div class="sp-info">' +
                      '<div class="sp-t">' + (i === 0 ? '<span class="tag tag-pink" style="margin-right:5px">默认首位</span>' : '') + esc(p.title) + '</div>' +
                      '<div class="sp-m">#' + pid + ' · ' + esc(brandOf(pid)) + ' · 原价 NT$' + money(listPrice(p)) + ' · 成本 NT$' + money(costOf(pid)) + '</div>' +
                    '</div>' +
                    '<div class="sp-ops">' +
                      '<label class="switch danger"><input type="checkbox"' + (sold ? ' checked' : '') + ' data-act-sold="' + pid + '"><span class="track"></span><span>' + (sold ? '刚售完' : '在售') + '</span></label>' +
                      (i > 0 ? '<button class="btn btn-soft btn-xs" data-act="pool-pin" data-slot="' + sIdx + '" data-i="' + i + '">置顶</button>' : '') +
                      (i > 0 ? '<button class="btn btn-ghost btn-xs" data-act="pool-move" data-slot="' + sIdx + '" data-i="' + i + '" data-d="-1">↑</button>' : '') +
                      (i < slot.pool.length - 1 ? '<button class="btn btn-ghost btn-xs" data-act="pool-move" data-slot="' + sIdx + '" data-i="' + i + '" data-d="1">↓</button>' : '') +
                      '<button class="btn btn-ghost btn-xs" style="color:var(--danger)" data-act="pool-remove" data-slot="' + sIdx + '" data-pid="' + pid + '">移出</button>' +
                    '</div>' +
                  '</div>';
                }).join('') +
                (!slot.pool.length ? '<div style="text-align:center;color:var(--ink-3);padding:16px">暂无商品，请点击「+ 添加商品」选品</div>' : '') +
              '</div>' +
            '</div>';
          }).join('') +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-hd">' +
          '<h2>整套上身效果图管理 <span class="sub">当前已配置 ' + lookKeys.length + ' 套全身试穿图，前台换款同步切换</span></h2>' +
          '<button class="btn btn-soft btn-sm" data-act="open-add-look">+ 新增组合上身图</button>' +
        '</div>' +
        '<div class="card-bd"><div class="look-grid">' +
          lookKeys.map(function (k) {
            var url = ST.outfitLooks[k];
            var pids = k.split('_').map(Number);
            var names = pids.map(function (id) { return PM[id] ? PM[id].title.slice(0, 8) : '#' + id; }).join(' + ');
            return '<div class="look-card">' +
              '<div class="look-card-media" data-act="zoom-look" data-url="' + esc(url) + '" data-key="' + esc(k) + '">' +
                '<img src="' + esc(url) + '" alt="' + esc(k) + '"><span class="lc-key">' + esc(k) + '</span>' +
              '</div>' +
              '<div class="look-card-bd">' +
                '<div class="look-card-names">' + esc(names) + '</div>' +
                '<div class="look-card-ft">' +
                  '<label class="btn btn-soft btn-xs" style="flex:1;cursor:pointer">替换图片<input type="file" accept="image/*" style="display:none" data-look-upload="' + esc(k) + '"></label>' +
                  '<button class="btn btn-ghost btn-xs" data-act="zoom-look" data-url="' + esc(url) + '" data-key="' + esc(k) + '">大图</button>' +
                '</div>' +
              '</div>' +
            '</div>';
          }).join('') +
        '</div></div>' +
      '</div>' +
    '</div>';
  }

  function render() {
    var combo = computePreviewCombo();
    var syncPill = ST.dirty
      ? '<span class="sync-pill dirty"><i></i>有未发布修改</span>'
      : '<span class="sync-pill"><i></i>' + (ST.publishedAt ? '已于 ' + ST.publishedAt + ' 同步前台' : '与前台默认配置一致') + '</span>';

    root.innerHTML = '<div class="adm-shell">' +
      '<aside class="adm-side">' +
        '<div class="adm-brand"><img src="../image/logo-72.png" alt=""><div><div class="bt1">逛逛运动 · 搭配后台</div><div class="bt2">老客套装运营台</div></div></div>' +
        '<nav class="adm-nav">' +
          '<button class="adm-nav-item"><span class="ico">✨</span><span>套装搭配管理</span></button>' +
        '</nav>' +
        '<div class="adm-side-foot">' +
          '<div>生效套装：<b>' + esc(ST.bundle.name) + '</b></div>' +
          '<a href="../shop/index.html#/cart?demo=basic" target="_blank">📱 打开前台商城验证 ↗</a>' +
        '</div>' +
      '</aside>' +

      '<main class="adm-main">' +
        '<header class="adm-top">' +
          '<div class="adm-top-l"><h1>套装搭配管理</h1><p>支持 AI 一键智能搭配，或手工配置槽位商品与全身试穿效果图，发布后直接同步前台原型</p></div>' +
          '<div class="adm-top-r">' +
            syncPill +
            '<button class="btn btn-ghost" data-act="reset-all">恢复默认</button>' +
            '<a class="btn btn-soft" href="../shop/index.html#/cart?demo=basic" target="_blank">打开前台原型 ↗</a>' +
            '<button class="btn btn-primary" data-act="publish">发布至前台原型</button>' +
          '</div>' +
        '</header>' +

        '<section class="adm-body"><div class="grid-2">' +
          '<div class="stack">' +
            '<div class="mode-switch">' +
              '<button type="button" class="mode-btn' + (ST.mode === 'ai' ? ' on-ai' : '') + '" data-act="mode" data-v="ai">' +
                '<span class="mb-ico">✨</span><div><div class="mb-t">AI 自动搭配套装</div><div class="mb-d">选主商品与风格目标，自动生成多套方案并配齐上身图</div></div>' +
              '</button>' +
              '<button type="button" class="mode-btn' + (ST.mode === 'manual' ? ' on-manual' : '') + '" data-act="mode" data-v="manual">' +
                '<span class="mb-ico">✋</span><div><div class="mb-t">手工设置套装</div><div class="mb-d">自由挑选各槽位商品、调顺序、设折扣与替换上身效果图</div></div>' +
              '</button>' +
            '</div>' +
            (ST.mode === 'ai' ? renderAiMode() : renderManualMode(combo)) +
          '</div>' +
          renderPhonePreview(combo) +
        '</div></section>' +
      '</main>' +
    '</div>';
  }

  /* ---------- 弹窗 & Toast ---------- */
  function openModal(html) {
    closeModal();
    var m = document.createElement('div');
    m.id = 'adm-modal';
    m.innerHTML = '<div class="modal-mask" data-act="close-modal"><div class="modal">' + html + '</div></div>';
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

  function openProductPicker(slotIdx, kw) {
    var slot = ST.bundle.slots[slotIdx];
    if (!slot) return;
    var q = (kw || '').trim().toLowerCase();
    var list = D.products.filter(function (p) {
      if (!q) return true;
      return String(p.id).indexOf(q) > -1 || p.title.toLowerCase().indexOf(q) > -1 || catOf(p.id).indexOf(q) > -1;
    });
    openModal(
      '<div class="modal-hd"><h3>为槽位「' + esc(slot.name) + '」添加商品</h3><button class="modal-close" data-act="close-modal">×</button></div>' +
      '<div class="modal-bd stack" style="gap:10px">' +
        '<input class="inp" id="pk_kw" placeholder="搜索 SPU ID / 商品名 / 类目..." value="' + esc(kw || '') + '" data-pk-slot="' + slotIdx + '">' +
        '<div class="pick-list">' +
          list.map(function (p) {
            var has = slot.pool.indexOf(p.id) > -1;
            return '<div class="pick-row"><img src="' + esc(prodImg(p)) + '">' +
              '<div class="pr-info"><div class="pr-t">' + esc(p.title) + '</div><div class="pr-s">#' + p.id + ' · ' + esc(catOf(p.id)) + ' · NT$' + money(listPrice(p)) + '</div></div>' +
              (has
                ? '<button class="btn btn-ghost btn-xs" data-act="pk-toggle" data-slot="' + slotIdx + '" data-pid="' + p.id + '">已加入（移出）</button>'
                : '<button class="btn btn-primary btn-xs" data-act="pk-toggle" data-slot="' + slotIdx + '" data-pid="' + p.id + '">+ 加入</button>') +
            '</div>';
          }).join('') +
        '</div>' +
      '</div>' +
      '<div class="modal-ft"><button class="btn btn-primary" data-act="close-modal">完成</button></div>'
    );
  }

  function openAddLookModal() {
    var apparels = D.products.filter(function (p) { return catOf(p.id) === '服裝'; });
    var shoes = D.products.filter(function (p) { return catOf(p.id) === '運動鞋'; });
    openModal(
      '<div class="modal-hd"><h3>新增组合上身效果图</h3><button class="modal-close" data-act="close-modal">×</button></div>' +
      '<div class="modal-bd stack" style="gap:12px">' +
        '<div class="field"><label>主服装</label><select class="sel" id="ml_p1">' + apparels.map(function (p) { return '<option value="' + p.id + '">#' + p.id + ' · ' + esc(p.title) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label>搭配外套</label><select class="sel" id="ml_p2">' + apparels.map(function (p, i) { return '<option value="' + p.id + '"' + (i === 1 ? ' selected' : '') + '>#' + p.id + ' · ' + esc(p.title) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label>搭配运动鞋</label><select class="sel" id="ml_p3">' + shoes.map(function (p) { return '<option value="' + p.id + '">#' + p.id + ' · ' + esc(p.title) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label>上身效果图路径或 URL</label><input class="inp" id="ml_url" value="../image/outfits/outfit_249800_250105_250151.jpg"></div>' +
      '</div>' +
      '<div class="modal-ft"><button class="btn btn-ghost" data-act="close-modal">取消</button><button class="btn btn-primary" data-act="save-add-look">保存映射</button></div>'
    );
  }

  /* ---------- 事件委派 ---------- */
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]');
    if (!el) return;
    var act = el.getAttribute('data-act');
    var v = el.getAttribute('data-v');
    var sIdx = +el.getAttribute('data-slot');
    var pid = +el.getAttribute('data-pid');

    switch (act) {
      case 'mode': ST.mode = v; render(); break;
      case 'publish': publishConfig(); break;
      case 'reset-all': resetToDefault(); break;
      case 'close-modal':
        if (!el.classList.contains('modal-mask') || e.target === el) closeModal();
        break;
      case 'pv-pick': ST.previewPicks[sIdx] = pid; render(); break;
      case 'ai-main':
        ST.ai.mainPid = pid;
        ST.previewMainPid = pid;
        ST.previewPicks = {};
        render();
        break;
      case 'ai-style':
        ST.ai.style = v;
        render();
        break;
      case 'ai-run':
        ST.ai.generating = true;
        render();
        setTimeout(function () {
          ST.ai.generating = false;
          render();
          toast('AI 已根据当前偏好刷新 3 套全身搭配方案');
        }, 320);
        break;
      case 'ai-apply':
      case 'ai-to-manual':
        var planId = el.getAttribute('data-plan');
        var plan = generateAiPlans().filter(function (x) { return x.id === planId; })[0];
        if (plan) applyAiPlan(plan, act === 'ai-to-manual');
        break;
      case 'slot-add':
        ST.bundle.slots.push({ name: '新槽位', pool: [] });
        markDirty(); render(); toast('已新增槽位，点击「+ 添加商品」即可选品');
        break;
      case 'slot-del':
        ST.bundle.slots.splice(sIdx, 1);
        ST.previewPicks = {};
        markDirty(); render(); toast('已删除槽位');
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
        var lu = document.getElementById('ml_url').value.trim();
        if (p1 === p2) { toast('主服装与搭配外套不能相同'); break; }
        if (!lu) { toast('请填写图片路径'); break; }
        var lk = [p1, p2, p3].sort(function (a, b) { return a - b; }).join('_');
        ST.outfitLooks[lk] = lu;
        markDirty(); closeModal(); render(); toast('已新增组合上身图：' + lk);
        break;
    }
  });

  document.addEventListener('input', function (e) {
    var t = e.target;
    var bind = t.getAttribute('data-bind');
    if (bind === 'tplName') { ST.bundle.name = t.value; markDirty(); return; }
    if (bind === 'tplRate') { ST.bundle.rate = parseFloat(t.value) || 0.8; markDirty(); render(); return; }
    if (t.hasAttribute('data-slot-name')) { ST.bundle.slots[+t.getAttribute('data-slot-name')].name = t.value; markDirty(); return; }
    if (t.id === 'pk_kw') {
      var ps = +t.getAttribute('data-pk-slot');
      var val = t.value;
      openProductPicker(ps, val);
      var ni = document.getElementById('pk_kw');
      if (ni) { ni.focus(); ni.setSelectionRange(val.length, val.length); }
    }
  });

  document.addEventListener('change', function (e) {
    var t = e.target;
    var bind = t.getAttribute('data-bind');
    if (bind === 'tplEnabled') { ST.bundle.enabled = t.checked; markDirty(); render(); return; }
    if (bind === 'maxPerOrder') { ST.bundle.maxPerOrder = +t.value; markDirty(); render(); return; }
    if (bind === 'previewMainPid') { ST.previewMainPid = +t.value; ST.previewPicks = {}; render(); return; }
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
        markDirty(); render(); toast('已替换上身图，点击「发布至前台原型」生效');
      };
      reader.readAsDataURL(file);
    }
  });

  render();
})();
