/* ==========================================================
   逛逛运动 · 蜗牛pro「商品测试与放量系统」工作台
   一、测试集创建与选择：
       - 后台「测试集列表」展示与多条件实时查询，点击特定测试集进入内部商品「产品图平铺」视图（亦支持切换列表视图）
       - 支持 AI 智能选品建集（策略/数量/类目/关键词）与手动勾选商品建集，数据实时写入后台 SQLite
   二、测试参数配置与规则设置：
       - 单款商品关联测试金额、日预算、周期、渠道（多选）、出价、受众、目标（CPA/ROAS/CTR）、止损线、放量规则
       - 渠道默认全部勾选 Facebook；其余测试参数与出价默认为空（选填项），亦提供可选「填入智能参考」
       - 渠道数据联动：自动加载所选渠道的标准素材规范（画幅比例/字数上限/安全区/合规与CTA），指导第三步素材生成
   三、素材生成（AI 创意库）：
       - 支持手动触发「AI 生成创意」并提供「同时 AI 生图」可选项
       - 单条素材完整涵盖：创意名称、形式、切入角度、开场钩子、短标题与 CTA、主文案或分镜脚本、视觉构图、配图
   四、素材管理与整理：
       - 支持编辑、复制文案、一键采纳、AI 配图、删除，以及 5 态流转（待审核/已采纳/投放中/跑量爆款/已淘汰）
   ========================================================== */
(function () {
  'use strict';

  var ctx = null;

  var STRATEGY_LABELS = {
    balanced: '综合潜力优选',
    new_arrival: '新品首发测款',
    high_margin: '高毛利爆品测款',
    seasonal: '应季风口测款',
    clearance: '高库存动销测款'
  };
  var STRATEGY_DESCS = {
    balanced: '兼顾毛利空间、库存健康度、应季适配与未测新品优先',
    new_arrival: '优先筛选最新入库、尚未测款且库存完整的商品',
    high_margin: '优先筛选毛利率与溢价空间更高、抗投流成本能力强的商品',
    seasonal: '贴合当前季节与高频刚需品类，抢占季节流量窗口',
    clearance: '优先筛选库存深度高、急需测款起量加速周转的商品'
  };
  var CHANNEL_KEYS = ['meta_fb', 'meta_ig', 'tiktok', 'google_pmax', 'line_lap'];
  var CHANNEL_LABELS = {
    meta_fb: 'Facebook',
    meta_ig: 'Instagram',
    tiktok: 'TikTok',
    google_pmax: 'Google PMax',
    line_lap: 'LINE LAP'
  };
  var DEFAULT_CHANNEL_SPECS = {
    meta_fb: {
      key: 'meta_fb',
      label: 'Facebook',
      shortLabel: 'Facebook',
      placements: '动态消息 Feed / Reels / Marketplace / 右栏广告',
      aspectRatios: ['1:1 (1080×1080)', '4:5 (1080×1350)', '9:16 Reels (1080×1920)'],
      imageSize: '1024x1024',
      recommendedTypes: ['image_ad', 'carousel', 'short_video', 'ugc_review'],
      copyRules: {
        primaryMaxChars: 125,
        primarySummary: '主文案前 125 字符内抛出核心痛点与优惠（折叠前完整可读）',
        headlineMaxChars: 40,
        headlineSummary: '短标题建议 ≤ 40 字符，突出核心利益点/价格',
        hookRule: '前 3 秒或主图首屏直给痛点、实穿效果或限时价格钩子'
      },
      videoRule: '建议 15 秒内，前 3 秒强视觉钩子＋静音可读大字幕，9:16 竖屏或 4:5 信息流比例',
      visualSpec: '画面主体清晰占比 60%+，图面文字占比建议 <20%，避免夸张前后对比与绝对化违禁用词',
      ctaOptions: ['立即選購', '了解更多', '領取優惠', '立即搶購']
    },
    meta_ig: {
      key: 'meta_ig',
      label: 'Instagram',
      shortLabel: 'Instagram',
      placements: 'IG Feed / Stories / Reels / Explore',
      aspectRatios: ['4:5 Feed (1080×1350)', '9:16 Stories/Reels (1080×1920)', '1:1 (1080×1080)'],
      imageSize: '1024x1024',
      recommendedTypes: ['image_ad', 'carousel', 'short_video', 'ugc_review'],
      copyRules: {
        primaryMaxChars: 125,
        primarySummary: '首句 125 字符内直入视觉/穿搭主题，可配 3-5 个精准话题标签',
        headlineMaxChars: 35,
        headlineSummary: '短标题 ≤ 35 字符，强调氛围感与穿搭价值',
        hookRule: '以高颜值上身场景、氛围光影或第一视角试穿开场'
      },
      videoRule: 'Reels/Stories 建议 7-15 秒竖屏，顶部留 14%、底部留 20% UI 安全区避开头像与按钮',
      visualSpec: '强调时尚氛围感与自然实拍质感，低广告感，优先生活穿搭/细节近景与柔和色调',
      ctaOptions: ['立即選購', '逛逛看', '了解更多']
    },
    tiktok: {
      key: 'tiktok',
      label: 'TikTok',
      shortLabel: 'TikTok',
      placements: 'TikTok In-Feed 信息流 / Spark Ads',
      aspectRatios: ['9:16 全屏竖屏 (1080×1920)'],
      imageSize: '1024x1024',
      recommendedTypes: ['short_video', 'ugc_review', 'image_ad'],
      copyRules: {
        primaryMaxChars: 100,
        primarySummary: '配文 40-100 字符口语化精炼表达，画面大字钩子 8-16 字',
        headlineMaxChars: 30,
        headlineSummary: '短标题 ≤ 30 字符，强好奇心或痛点反差',
        hookRule: '前 2-3 秒强反差动作/提问/痛点直击，立刻锁住滑屏手指'
      },
      videoRule: '9-21 秒黄金转化节奏，9:16 全屏竖屏，底部 25% 与右侧 15% 避让点赞/文案安全区，配快节奏口播与字幕',
      visualSpec: '强原生 UGC 开箱/实穿对比/快切分镜风格，真实生活光线，避免传统硬广海报感',
      ctaOptions: ['立即選購', '立即搶購', '逛逛看']
    },
    google_pmax: {
      key: 'google_pmax',
      label: 'Google PMax',
      shortLabel: 'Google PMax',
      placements: 'YouTube / Discover / Display / Shopping / Gmail',
      aspectRatios: ['1.91:1 横图 (1200×628)', '1:1 方图 (1200×1200)', '4:5 竖图 (960×1200)'],
      imageSize: '1024x1024',
      recommendedTypes: ['image_ad', 'carousel', 'short_video'],
      copyRules: {
        primaryMaxChars: 90,
        primarySummary: '描述文案 ≤ 90 字符，清晰传递商品品类、核心功能与价格/现货优势',
        headlineMaxChars: 30,
        headlineSummary: '短标题 ≤ 30 字符（便于多组标题自动轮播组合），长标题 ≤ 90 字符',
        hookRule: '直白搜索意图匹配：品类词 + 核心卖点 + 价格/促销权益'
      },
      videoRule: 'YouTube 建议 10-30 秒，前 5 秒清晰展示商品全貌、核心卖点与品牌标识',
      visualSpec: '高清干净商品主体图（白底/浅色或极简场景），无杂乱贴纸、无大面积叠字，便于多版位自动裁切',
      ctaOptions: ['立即選購', '了解更多', '領取優惠']
    },
    line_lap: {
      key: 'line_lap',
      label: 'LINE LAP',
      shortLabel: 'LINE LAP',
      placements: 'LINE 聊天列表 / VOOM / LINE TODAY / 钱包',
      aspectRatios: ['1:1 方形 (1080×1080)', '1.91:1 卡片 (1200×628)', '9:16 VOOM (1080×1920)'],
      imageSize: '1024x1024',
      recommendedTypes: ['image_ad', 'carousel', 'short_video'],
      copyRules: {
        primaryMaxChars: 75,
        primarySummary: '内文严格精简在 75 字符以内，亲切自然台湾口吻，直给优惠与现货',
        headlineMaxChars: 20,
        headlineSummary: '标题建议 ≤ 20 字符，一眼看懂商品与促销钩子',
        hookRule: '小图缩略图下仍一眼看清商品主体与价格/折扣卖点'
      },
      videoRule: '5-15 秒轻快直给，适配台湾本地移动端碎片化浏览场景，静音字幕清晰',
      visualSpec: '小尺寸高辨识度构图，主体放大居中，利益点清晰简洁（如现货、限时特惠、高CP值）',
      ctaOptions: ['立即選購', '查看詳情', '領取優惠']
    }
  };
  var BID_LABELS = {
    lowest_cost: '最低单次成效 (Lowest Cost)',
    cost_cap: '成本上限 (Cost Cap)',
    roas_goal: '目标 ROAS 出价'
  };
  var SET_STATUS_META = {
    draft: { label: '草稿待启', cls: 'tag-gray' },
    testing: { label: '测试进行中', cls: 'tag-blue' },
    completed: { label: '测试完成', cls: 'tag-ok' },
    archived: { label: '已归档', cls: 'tag-gray' }
  };
  var SET_SOURCE_META = {
    ai: { label: 'AI 选品', cls: 'is-ai' },
    manual: { label: '手动建集', cls: '' },
    hybrid: { label: '混合选品', cls: 'is-hybrid' }
  };
  var ITEM_STATUS_META = {
    pending: { label: '待测试', cls: 'tag-gray' },
    testing: { label: '测试中', cls: 'tag-blue' },
    passed: { label: '通过放量', cls: 'tag-ok' },
    paused: { label: '已暂停', cls: 'tag-warn' },
    eliminated: { label: '已淘汰', cls: 'tag-danger' }
  };
  var CREATIVE_TYPE_LABELS = {
    image_ad: '图文单图',
    carousel: '轮播多图',
    short_video: '短视频脚本',
    ugc_review: 'UGC 种草'
  };
  var CREATIVE_STATUS_META = {
    draft: { label: '待审核', cls: 'tag-gray' },
    approved: { label: '已采纳', cls: 'tag-ok' },
    testing: { label: '投放中', cls: 'tag-blue' },
    winner: { label: '跑量爆款', cls: 'tag-purple' },
    rejected: { label: '已淘汰', cls: 'tag-danger' }
  };

  var state = {
    viewTab: 'sets', // 'sets' | 'all'
    activeSetId: '', // '' => 测试集列表; non-empty => 特定测试集（产品图平铺）
    displayMode: 'grid', // 'grid' (默认产品图平铺) | 'table'
    summary: null,
    sets: [],
    channelSpecs: DEFAULT_CHANNEL_SPECS,
    loading: false,
    loaded: false,
    busy: false,
    error: '',
    setFilter: {
      kw: '',
      status: 'all',
      source: 'all'
    },
    filter: {
      kw: '',
      status: 'all',
      channel: 'all'
    },
    checked: {},
    picker: null,
    creativeDrawer: null,
    configItemId: '',
    offlineLoaded: false
  };

  function esc(s) { return ctx ? ctx.esc(s) : String(s == null ? '' : s); }
  function ico(n, cls) { return ctx ? ctx.ico(n, cls) : ''; }
  function fmtInt(n) { return Math.round(Number(n) || 0).toLocaleString('en-US'); }
  function fmtCurrency(val, cur) {
    var c = cur || 'TWD';
    var sym = c === 'USD' ? '$' : (c === 'CNY' ? '¥' : 'NT$');
    return sym + fmtInt(val);
  }
  function nowStr() {
    var d = new Date();
    var pad = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' '
      + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }
  function getSpecsMap() {
    return (state.channelSpecs && typeof state.channelSpecs === 'object') ? state.channelSpecs : DEFAULT_CHANNEL_SPECS;
  }
  function normalizeChannels(raw, fallback) {
    var specs = getSpecsMap();
    var arr = Array.isArray(raw) ? raw : [];
    var out = [];
    var seen = {};
    arr.forEach(function (ch) {
      var k = String(ch || '').trim();
      if (k && (specs[k] || CHANNEL_LABELS[k]) && !seen[k]) {
        seen[k] = true;
        out.push(k);
      }
    });
    if (!out.length) {
      var fb = String(fallback || '').trim();
      out.push((fb && (specs[fb] || CHANNEL_LABELS[fb])) ? fb : 'meta_fb');
    }
    return out;
  }
  function itemChannels(it) {
    if (!it) return ['meta_fb'];
    return normalizeChannels(it.channels, it.channel);
  }
  function hasOptNum(v) {
    return v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) && Number(v) > 0;
  }
  function parseInputOptNum(elId) {
    var el = document.getElementById(elId);
    if (!el) return null;
    var raw = String(el.value == null ? '' : el.value).trim();
    if (!raw) return null;
    var n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  function getChannelSpecSummary(chList) {
    var specs = getSpecsMap();
    return normalizeChannels(chList).map(function (k) {
      var sp = specs[k] || DEFAULT_CHANNEL_SPECS[k];
      if (!sp) return CHANNEL_LABELS[k] || k;
      return sp.label + '（' + (sp.aspectRatios || []).slice(0, 2).join(' / ') + ' · 正文≤' + (sp.copyRules ? sp.copyRules.primaryMaxChars : 125) + '字 · 标题≤' + (sp.copyRules ? sp.copyRules.headlineMaxChars : 40) + '字）';
    }).join('；');
  }

  function init(bridge) {
    ctx = bridge;
  }

  function setInitialSummary(summary) {
    if (summary && typeof summary === 'object') {
      state.summary = Object.assign({}, state.summary || {}, summary);
    }
  }

  function getBadgeCount() {
    if (state.summary && state.summary.itemCount != null) return Number(state.summary.itemCount) || 0;
    return state.sets.reduce(function (acc, s) { return acc + (s.itemCount || 0); }, 0);
  }

  function canWrite() {
    return !(ctx && ctx.isViewer && ctx.isViewer());
  }

  /* ---------- 离线演示回退计算（无后端静态打开时，与后端默认规则保持一致） ---------- */
  function offlineComputeSmart(p) {
    var sellPrice = Math.round(Number(p.minPrice) || Number(p.maxPrice) || Number(p.originalPrice) || 680);
    var estCost = Math.round(sellPrice * 0.42);
    var margin = Math.max(0.2, (sellPrice - estCost) / Math.max(1, sellPrice));
    var days = sellPrice < 450 ? 4 : (sellPrice >= 1200 ? 7 : 5);
    var targetCpa = Math.max(80, Math.round((sellPrice * margin * 0.56) / 10) * 10);
    var targetRoas = Number(Math.max(1.8, Math.min(4.8, (1 / margin) * 1.15)).toFixed(1));
    var daily = Math.max(250, Math.round(((targetCpa * 5.5) / days) / 50) * 50);
    var budget = daily * days;
    var stopLoss = Math.max(250, Math.round(Math.min(budget * 0.5, Math.max(targetCpa * 1.5, daily * 1.2)) / 50) * 50);
    return {
      testBudget: budget,
      dailyBudget: daily,
      testDays: days,
      budgetCurrency: 'TWD',
      channel: 'meta_fb',
      channels: ['meta_fb'],
      bidStrategy: sellPrice >= 1200 ? 'cost_cap' : 'lowest_cost',
      targetAudience: '台湾 22-38岁 女性 · 日常穿搭/电商高复购人群',
      targetCpa: targetCpa,
      targetRoas: targetRoas,
      targetCtr: sellPrice < 500 ? 2.2 : 1.8,
      stopLossSpend: stopLoss,
      scaleRule: '消耗满 NT$' + Math.round(budget * 0.6 / 50) * 50 + ' 且 ROAS ≥ ' + targetRoas + ' → 晋级放量；消耗达 NT$' + stopLoss + ' 零加购 → 止损淘汰',
      creativeCountPlan: sellPrice >= 1100 ? 4 : 3,
      priorityScore: 84,
      selectionReason: '预估毛利率 ' + Math.round(margin * 100) + '% · 主力客单价带 · 现货充足',
      rationale: '参考测算：按售价 NT$' + sellPrice + '（预估毛利 ' + Math.round(margin * 100) + '%）建议目标 CPA ≤ NT$' + targetCpa + '、ROAS ≥ ' + targetRoas + '，日预算 NT$' + daily + ' × ' + days + '天。'
    };
  }

  function buildEmptyDefaultItem(setId, p, source, smart) {
    var sellPrice = Math.round(Number(p.minPrice) || Number(p.maxPrice) || Number(p.originalPrice) || 590);
    return {
      id: 'pti_' + p.id + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5),
      setId: setId,
      productId: p.id,
      status: 'pending',
      selectionSource: source === 'manual' ? 'manual' : 'ai',
      priorityScore: smart.priorityScore || 80,
      selectionReason: smart.selectionReason || '',
      // 严格遵循需求默认规则：渠道默认勾选 Facebook，其余测试参数与出价默认留空
      testBudget: null,
      dailyBudget: null,
      testDays: null,
      budgetCurrency: 'TWD',
      channel: 'meta_fb',
      channels: ['meta_fb'],
      bidStrategy: '',
      targetAudience: '',
      targetCpa: null,
      targetRoas: null,
      targetCtr: null,
      stopLossSpend: null,
      scaleRule: '',
      creativeCountPlan: null,
      hasConfiguredParams: false,
      smartDefaults: smart,
      isCustomized: false,
      note: '',
      createdAt: nowStr(),
      updatedAt: nowStr(),
      product: {
        id: p.id,
        title: p.title,
        productImageUrl: p.productImageUrl || '',
        catText: Array.isArray(p.catPath) ? p.catPath.join(' / ') : '',
        sellPrice: sellPrice,
        estCost: Math.round(sellPrice * 0.42),
        grossMarginPct: 58,
        totalStock: Number(p.totalStock) || 100
      }
    };
  }

  function ensureOfflineLoaded() {
    if (state.offlineLoaded) return;
    state.offlineLoaded = true;
    try {
      var raw = localStorage.getItem('gg_product_test_offline_v2');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.sets)) {
          state.sets = parsed.sets;
          state.offlineCreatives = parsed.creatives || {};
          recalcOfflineSummary();
          return;
        }
      }
    } catch (e) {}
    state.sets = [];
    state.offlineCreatives = {};
    recalcOfflineSummary();
  }

  function saveOfflineState() {
    if (ctx && ctx.hasApi()) return;
    try {
      localStorage.setItem('gg_product_test_offline_v2', JSON.stringify({
        sets: state.sets,
        creatives: state.offlineCreatives || {}
      }));
    } catch (e) {}
  }

  function recalcOfflineSummary() {
    var crMap = state.offlineCreatives || {};
    var itemCnt = 0, testingCnt = 0, passedCnt = 0, pendingCnt = 0, budgetSum = 0, cfgBudgetCnt = 0;
    var pidSet = {};
    state.sets.forEach(function (s) {
      var items = s.items || [];
      s.itemCount = items.length;
      s.testingCount = items.filter(function (i) { return i.status === 'testing'; }).length;
      s.passedCount = items.filter(function (i) { return i.status === 'passed'; }).length;
      s.configuredBudgetCount = items.filter(function (i) { return hasOptNum(i.testBudget); }).length;
      s.totalBudget = items.reduce(function (a, i) { return a + (hasOptNum(i.testBudget) ? Number(i.testBudget) : 0); }, 0);
      s.previewImages = items.slice(0, 4).map(function (it) {
        return {
          productId: it.productId,
          title: (it.product && it.product.title) || ('商品 #' + it.productId),
          imageUrl: (it.product && it.product.productImageUrl) || ''
        };
      });
      var chSeen = {};
      var chArr = [];
      var cTot = 0;
      items.forEach(function (it) {
        itemCnt++;
        pidSet[it.productId] = true;
        if (it.status === 'testing') testingCnt++;
        else if (it.status === 'passed') passedCnt++;
        else if (it.status === 'pending') pendingCnt++;
        if (hasOptNum(it.testBudget)) {
          cfgBudgetCnt++;
          budgetSum += Number(it.testBudget);
        }
        it.channels = itemChannels(it);
        it.channel = it.channels[0] || 'meta_fb';
        it.channels.forEach(function (c) { if (!chSeen[c]) { chSeen[c] = true; chArr.push(c); } });
        it.hasConfiguredParams = Boolean(
          hasOptNum(it.testBudget) || hasOptNum(it.dailyBudget) || hasOptNum(it.testDays) ||
          it.bidStrategy || it.targetAudience || hasOptNum(it.targetCpa) ||
          hasOptNum(it.targetRoas) || hasOptNum(it.targetCtr) || hasOptNum(it.stopLossSpend) ||
          it.scaleRule || hasOptNum(it.creativeCountPlan)
        );
        var list = crMap[it.productId] || [];
        it.creativeStats = {
          total: list.length,
          approved: list.filter(function (c) { return c.status === 'approved' || c.status === 'testing' || c.status === 'winner'; }).length,
          winner: list.filter(function (c) { return c.status === 'winner'; }).length,
          aiCount: list.filter(function (c) { return c.source === 'ai'; }).length,
          hasImage: list.filter(function (c) { return !!c.imageUrl; }).length
        };
        cTot += list.length;
      });
      s.channelsSummary = chArr;
      s.creativeTotal = cTot;
    });
    var crTotal = 0, crApp = 0, crAi = 0;
    Object.keys(crMap).forEach(function (pid) {
      (crMap[pid] || []).forEach(function (c) {
        crTotal++;
        if (c.status === 'approved' || c.status === 'testing' || c.status === 'winner') crApp++;
        if (c.source === 'ai') crAi++;
      });
    });
    state.summary = {
      setCount: state.sets.length,
      testingSetCount: state.sets.filter(function (s) { return s.status === 'testing'; }).length,
      draftSetCount: state.sets.filter(function (s) { return s.status === 'draft'; }).length,
      itemCount: itemCnt,
      uniqueProductCount: Object.keys(pidSet).length,
      pendingItemCount: pendingCnt,
      testingItemCount: testingCnt,
      passedItemCount: passedCnt,
      configuredBudgetCount: cfgBudgetCnt,
      totalBudgetTwd: Math.round(budgetSum),
      creativeCount: crTotal,
      approvedCreativeCount: crApp,
      aiCreativeCount: crAi
    };
  }

  /* ---------- 数据拉取与同步 ---------- */
  function applyServerPayload(res, preferSetId) {
    if (!res) return;
    if (res.summary) state.summary = res.summary;
    if (res.meta && res.meta.channelSpecs) state.channelSpecs = res.meta.channelSpecs;
    if (Array.isArray(res.sets)) state.sets = res.sets;

    if (preferSetId && state.sets.some(function (s) { return s.id === preferSetId; })) {
      state.activeSetId = preferSetId;
    } else if (state.activeSetId && !state.sets.some(function (s) { return s.id === state.activeSetId; })) {
      state.activeSetId = '';
    }
    var validIds = {};
    state.sets.forEach(function (s) {
      (s.items || []).forEach(function (it) { validIds[it.id] = true; });
    });
    Object.keys(state.checked).forEach(function (id) {
      if (!validIds[id]) delete state.checked[id];
    });
  }

  function fetchSets(opts) {
    if (!ctx || !ctx.hasApi()) {
      ensureOfflineLoaded();
      state.loading = false;
      state.loaded = true;
      if (ctx) ctx.render();
      return Promise.resolve(null);
    }
    state.loading = true;
    state.error = '';
    if (!opts || !opts.silentRender) ctx.render();
    return ctx.api.listProductTestSets().then(function (res) {
      state.loading = false;
      state.loaded = true;
      state.error = '';
      applyServerPayload(res, opts && opts.preferSetId);
      if (ctx && ctx.isProductTestNav()) ctx.render();
      return res;
    }).catch(function (err) {
      state.loading = false;
      state.loaded = true;
      state.error = (err && err.message) || '加载商品测试集失败';
      if (ctx && ctx.isProductTestNav()) ctx.render();
      return null;
    });
  }

  function getActiveSet() {
    if (!state.activeSetId) return null;
    return state.sets.find(function (s) { return s.id === state.activeSetId; }) || null;
  }

  function getFilteredSets() {
    var kw = String(state.setFilter.kw || '').trim().toLowerCase();
    var st = state.setFilter.status || 'all';
    var src = state.setFilter.source || 'all';
    return (state.sets || []).filter(function (s) {
      if (st !== 'all' && s.status !== st) return false;
      if (src !== 'all' && s.source !== src) return false;
      if (kw) {
        var itemHay = (s.items || []).map(function (it) {
          return it.productId + ' ' + ((it.product && it.product.title) || '');
        }).join(' ');
        var hay = [s.code, s.name, s.note, s.aiSummary, STRATEGY_LABELS[s.strategy] || '', itemHay].join(' ').toLowerCase();
        if (hay.indexOf(kw) < 0) return false;
      }
      return true;
    });
  }

  function getAllItems() {
    var out = [];
    state.sets.forEach(function (s) {
      (s.items || []).forEach(function (it) {
        out.push(Object.assign({}, it, { _setName: s.name, _setCode: s.code, _setStatus: s.status }));
      });
    });
    return out;
  }

  function findItemById(itemId) {
    for (var i = 0; i < state.sets.length; i++) {
      var arr = state.sets[i].items || [];
      for (var j = 0; j < arr.length; j++) {
        if (arr[j].id === itemId) return { item: arr[j], set: state.sets[i] };
      }
    }
    return null;
  }

  function getVisibleItems() {
    var raw = state.viewTab === 'all'
      ? getAllItems()
      : (getActiveSet() ? (getActiveSet().items || []) : []);
    var kw = String(state.filter.kw || '').trim().toLowerCase();
    var st = state.filter.status || 'all';
    var ch = state.filter.channel || 'all';
    return raw.filter(function (it) {
      if (st !== 'all' && it.status !== st) return false;
      var chs = itemChannels(it);
      if (ch !== 'all' && chs.indexOf(ch) < 0) return false;
      if (kw) {
        var hay = [
          it.productId,
          it.product && it.product.title,
          it.product && it.product.catText,
          it.selectionReason,
          it.targetAudience,
          it.scaleRule,
          chs.map(function (c) { return CHANNEL_LABELS[c] || c; }).join(' '),
          it._setCode,
          it._setName
        ].join(' ').toLowerCase();
        if (hay.indexOf(kw) < 0) return false;
      }
      return true;
    });
  }

  /* ---------- 渠道标准素材规范渲染（第二步配置 & 第三步创意库联动复用） ---------- */
  function renderChannelSpecsHtml(chKeys, compact) {
    var specs = getSpecsMap();
    var keys = normalizeChannels(chKeys);
    return '<div class="pt-spec-cards' + (compact ? ' is-compact' : '') + '">' +
      keys.map(function (k) {
        var sp = specs[k] || DEFAULT_CHANNEL_SPECS[k];
        if (!sp) return '';
        return '<div class="pt-spec-card">' +
          '<div class="pt-spec-card-hd">' +
            '<span class="tag tag-blue">' + esc(sp.label) + '</span>' +
            '<span class="pg-m">' + esc(sp.placements || '') + '</span>' +
          '</div>' +
          '<div class="pt-spec-rows">' +
            '<div><span>画幅比例：</span><b>' + esc((sp.aspectRatios || []).join(' / ')) + '</b></div>' +
            '<div><span>文案规范：</span>' + esc((sp.copyRules && sp.copyRules.primarySummary) || '') + '；' + esc((sp.copyRules && sp.copyRules.headlineSummary) || '') + '</div>' +
            '<div><span>视频/安全区：</span>' + esc(sp.videoRule || '') + '</div>' +
            '<div><span>视觉与合规：</span>' + esc(sp.visualSpec || '') + '</div>' +
            '<div><span>推荐 CTA：</span>' + (sp.ctaOptions || []).map(function (c) { return '<span class="tag tag-gray">' + esc(c) + '</span>'; }).join(' ') + '</div>' +
          '</div>' +
        '</div>';
      }).join('') +
    '</div>';
  }

  /* ---------- 顶栏渲染 ---------- */
  function renderTopLeft() {
    var s = state.summary || {};
    var setCnt = s.setCount != null ? s.setCount : state.sets.length;
    var itemCnt = s.itemCount != null ? s.itemCount : getAllItems().length;
    return '<div class="adm-top-l">' +
      '<h1>商品测试</h1>' +
      '<span class="adm-top-sep"></span>' +
      '<div class="seg-group">' +
        '<button type="button" class="seg-btn' + (state.viewTab !== 'all' ? ' on' : '') + '" data-act="pt-view-tab" data-v="sets">测试集列表 <span class="cnt tnum">' + fmtInt(setCnt) + '</span></button>' +
        '<button type="button" class="seg-btn' + (state.viewTab === 'all' ? ' on' : '') + '" data-act="pt-view-tab" data-v="all">全部待测商品 <span class="cnt tnum">' + fmtInt(itemCnt) + '</span></button>' +
      '</div>' +
    '</div>';
  }

  function renderTopRight() {
    var writable = canWrite();
    return '<div class="adm-top-r">' +
      '<button type="button" class="btn btn-ghost btn-sm" data-act="pt-refresh"' + (state.loading ? ' disabled' : '') + '>' + ico('refresh', 'sm') + ' 刷新</button>' +
      (writable
        ? '<button type="button" class="btn btn-ghost btn-sm" data-act="pt-open-manual" data-v="new">' + ico('plus', 'sm') + ' 手动建测试集</button>' +
          '<button type="button" class="btn btn-primary btn-sm" data-act="pt-open-ai" data-v="new"' + (state.busy ? ' disabled' : '') + '>' + ico('sparkles', 'sm') + (state.busy ? ' AI 选品中…' : ' AI 智能选品建集') + '</button>'
        : '') +
    '</div>';
  }

  /* ---------- KPI 摘要条 ---------- */
  function renderKpis() {
    var s = state.summary || {
      setCount: 0, testingSetCount: 0, draftSetCount: 0,
      itemCount: 0, pendingItemCount: 0, testingItemCount: 0, passedItemCount: 0,
      configuredBudgetCount: 0, totalBudgetTwd: 0,
      creativeCount: 0, approvedCreativeCount: 0, aiCreativeCount: 0
    };
    var cfgCnt = Number(s.configuredBudgetCount) || 0;
    return '<div class="kpi-strip">' +
      '<div class="kpi-cell">' +
        '<div class="k-lbl">测试集数量</div>' +
        '<div class="k-val tnum">' + fmtInt(s.setCount) + '</div>' +
        '<div class="k-sub tnum">测试中 ' + fmtInt(s.testingSetCount) + ' · 草稿 ' + fmtInt(s.draftSetCount) + '</div>' +
      '</div>' +
      '<div class="kpi-cell">' +
        '<div class="k-lbl">测试集商品总数</div>' +
        '<div class="k-val tnum">' + fmtInt(s.itemCount) + '</div>' +
        '<div class="k-sub tnum">待测 ' + fmtInt(s.pendingItemCount) + ' · 测试中 ' + fmtInt(s.testingItemCount) + ' · 通过放量 ' + fmtInt(s.passedItemCount) + '</div>' +
      '</div>' +
      '<div class="kpi-cell">' +
        '<div class="k-lbl">已配置测试预算</div>' +
        '<div class="k-val tnum">' + (cfgCnt > 0 ? ('NT$' + fmtInt(s.totalBudgetTwd)) : '选填待配') + '</div>' +
        '<div class="k-sub tnum">' + (cfgCnt > 0 ? ('已配置 ' + fmtInt(cfgCnt) + ' 款 · 其余默认留空') : '渠道默认 Facebook · 参数与出价默认留空') + '</div>' +
      '</div>' +
      '<div class="kpi-cell">' +
        '<div class="k-lbl">商品创意库素材</div>' +
        '<div class="k-val tnum" style="color:var(--ok)">' + fmtInt(s.creativeCount) + '</div>' +
        '<div class="k-sub tnum">已采纳/投放 ' + fmtInt(s.approvedCreativeCount) + ' · AI 生成 ' + fmtInt(s.aiCreativeCount) + '</div>' +
      '</div>' +
    '</div>';
  }

  /* ---------- 视图一：后台「测试集列表」（支持实时查询，点击进入产品图平铺） ---------- */
  function renderSetListView() {
    var sets = getFilteredSets();
    var writable = canWrite();

    var toolbar = '<div class="pg-toolbar pt-toolbar">' +
      '<div class="pg-toolbar-l">' +
        (ctx.renderSearchBox
          ? ctx.renderSearchBox('pt_set_kw', state.setFilter.kw, '查询测试集名称 / 编号 / 备注 / 集内商品…')
          : '<input class="inp" id="pt_set_kw" value="' + esc(state.setFilter.kw) + '" placeholder="查询测试集…">') +
        '<select class="sel" data-pt-set-filter="status">' +
          '<option value="all"' + (state.setFilter.status === 'all' ? ' selected' : '') + '>全部状态</option>' +
          Object.keys(SET_STATUS_META).map(function (k) {
            return '<option value="' + k + '"' + (state.setFilter.status === k ? ' selected' : '') + '>' + SET_STATUS_META[k].label + '</option>';
          }).join('') +
        '</select>' +
        '<select class="sel" data-pt-set-filter="source">' +
          '<option value="all"' + (state.setFilter.source === 'all' ? ' selected' : '') + '>全部建集方式</option>' +
          '<option value="ai"' + (state.setFilter.source === 'ai' ? ' selected' : '') + '>AI 智能选品</option>' +
          '<option value="manual"' + (state.setFilter.source === 'manual' ? ' selected' : '') + '>手动建集</option>' +
          '<option value="hybrid"' + (state.setFilter.source === 'hybrid' ? ' selected' : '') + '>混合选品</option>' +
        '</select>' +
      '</div>' +
      '<div class="pg-toolbar-r">' +
        '<span class="pg-m tnum">共 ' + fmtInt(sets.length) + ' 个测试集 · 点击任意测试集平铺浏览内部商品</span>' +
      '</div>' +
    '</div>';

    var body = sets.length
      ? '<div class="pg-tbl-wrap"><table class="pg-tbl pt-set-list-tbl">' +
          '<thead><tr>' +
            '<th>测试集名称与摘要</th>' +
            '<th style="width:196px">商品图预览</th>' +
            '<th style="width:130px">投放渠道</th>' +
            '<th style="width:118px">商品 / 创意</th>' +
            '<th style="width:118px">测试预算</th>' +
            '<th style="width:116px">状态</th>' +
            '<th style="width:134px">更新时间</th>' +
            '<th style="width:144px">操作</th>' +
          '</tr></thead>' +
          '<tbody>' +
            sets.map(function (s) {
              var srcMeta = SET_SOURCE_META[s.source] || SET_SOURCE_META.manual;
              var stMeta = SET_STATUS_META[s.status] || SET_STATUS_META.draft;
              var previews = Array.isArray(s.previewImages) && s.previewImages.length
                ? s.previewImages
                : (s.items || []).slice(0, 4).map(function (it) {
                    return { productId: it.productId, title: (it.product && it.product.title) || '', imageUrl: (it.product && it.product.productImageUrl) || '' };
                  });
              var chList = Array.isArray(s.channelsSummary) && s.channelsSummary.length ? s.channelsSummary : ['meta_fb'];
              var extraCnt = Math.max(0, (s.itemCount || 0) - previews.length);
              return '<tr class="pt-set-row">' +
                '<td>' +
                  '<div class="pt-set-list-main pp-clickable" data-act="pt-select-set" data-id="' + esc(s.id) + '" title="点击进入该测试集（产品图平铺视图）">' +
                    '<div class="pt-set-list-head">' +
                      '<span class="dp-code tnum">' + esc(s.code) + '</span>' +
                      '<span class="pt-set-list-name">' + esc(s.name) + '</span>' +
                      '<span class="pt-mini-badge ' + srcMeta.cls + '">' + esc(srcMeta.label) + '</span>' +
                      '<span class="tag tag-gray">' + esc(STRATEGY_LABELS[s.strategy] || '综合优选') + '</span>' +
                    '</div>' +
                    (s.aiSummary || s.note
                      ? '<div class="pt-set-list-desc">' + esc(s.note || s.aiSummary) + '</div>'
                      : '') +
                  '</div>' +
                '</td>' +
                '<td>' +
                  '<div class="pt-set-thumbs pp-clickable" data-act="pt-select-set" data-id="' + esc(s.id) + '" title="点击平铺查看集内商品">' +
                    (previews.length
                      ? previews.map(function (imgObj) {
                          return '<img src="' + esc(imgObj.imageUrl || '../image/placeholder.png') + '" alt="' + esc(imgObj.title || '') + '">';
                        }).join('') + (extraCnt > 0 ? '<span class="pt-set-thumb-more tnum">+' + extraCnt + '</span>' : '')
                      : '<span class="pg-m">暂无商品</span>') +
                  '</div>' +
                '</td>' +
                '<td><div class="pt-ch-tags">' +
                  chList.slice(0, 3).map(function (c) {
                    return '<span class="tag ' + (c === 'meta_fb' ? 'tag-blue' : 'tag-gray') + '">' + esc(CHANNEL_LABELS[c] || c) + '</span>';
                  }).join('') +
                  (chList.length > 3 ? '<span class="tag tag-gray">+' + (chList.length - 3) + '</span>' : '') +
                '</div></td>' +
                '<td class="tnum">' +
                  '<div><b>' + fmtInt(s.itemCount) + '</b> 款商品</div>' +
                  '<div class="pg-m">创意 ' + fmtInt(s.creativeTotal || 0) + ' 条</div>' +
                '</td>' +
                '<td class="tnum">' +
                  (s.configuredBudgetCount > 0 || s.totalBudget > 0
                    ? '<div><b>NT$' + fmtInt(s.totalBudget) + '</b></div><div class="pg-m">已配 ' + fmtInt(s.configuredBudgetCount || 0) + ' 款</div>'
                    : '<span class="pg-m">选填未配</span>') +
                '</td>' +
                '<td>' +
                  (writable
                    ? '<select class="sel pt-set-status-sel" data-pt-set-status="' + esc(s.id) + '">' +
                        Object.keys(SET_STATUS_META).map(function (k) {
                          return '<option value="' + k + '"' + (s.status === k ? ' selected' : '') + '>' + SET_STATUS_META[k].label + '</option>';
                        }).join('') +
                      '</select>'
                    : '<span class="tag ' + stMeta.cls + '">' + esc(stMeta.label) + '</span>') +
                '</td>' +
                '<td class="tnum"><span class="pg-m">' + esc((s.updatedAt || s.createdAt || '').slice(0, 16)) + '</span></td>' +
                '<td><div class="pg-ops">' +
                  '<button type="button" class="btn btn-primary btn-xs" data-act="pt-select-set" data-id="' + esc(s.id) + '">' + ico('grid', 'sm') + ' 查看</button>' +
                  (writable
                    ? '<button type="button" class="btn btn-subtle btn-icon sm" data-act="pt-edit-set" data-id="' + esc(s.id) + '" title="编辑测试集">' + ico('edit', 'sm') + '</button>' +
                      '<button type="button" class="btn btn-subtle is-danger btn-icon sm" data-act="pt-del-set" data-id="' + esc(s.id) + '" title="删除测试集">' + ico('trash', 'sm') + '</button>'
                    : '') +
                '</div></td>' +
              '</tr>';
            }).join('') +
          '</tbody>' +
        '</table></div>'
      : '<div style="padding:36px 20px;text-align:center;color:var(--ink-3);font-size:13px">未查询到符合条件的测试集，请调整搜索关键词或筛选条件。</div>';

    return '<div class="pg-card">' + toolbar + body + '</div>';
  }

  /* ---------- 视图二头部：特定测试集信息条 + 返回列表 + 快捷切换 ---------- */
  function renderActiveSetHeader(active) {
    if (!active) return '';
    var writable = canWrite();
    var stMeta = SET_STATUS_META[active.status] || SET_STATUS_META.draft;
    var pills = state.sets.map(function (s) {
      var isOn = s.id === active.id;
      var srcMeta = SET_SOURCE_META[s.source] || SET_SOURCE_META.manual;
      return '<button type="button" class="pt-set-pill' + (isOn ? ' on' : '') + '" data-act="pt-select-set" data-id="' + esc(s.id) + '">' +
        '<span class="pt-set-code tnum">' + esc(s.code) + '</span>' +
        '<span class="pt-set-name">' + esc(s.name) + '</span>' +
        '<span class="pt-mini-badge ' + srcMeta.cls + '">' + esc(srcMeta.label.slice(0, 2)) + '</span>' +
        '<span class="pt-set-cnt tnum">' + fmtInt(s.itemCount) + '</span>' +
      '</button>';
    }).join('');

    return '<div class="pg-card pt-sets-card">' +
      '<div class="pt-set-nav-row">' +
        '<button type="button" class="btn btn-ghost btn-xs pt-back-btn" data-act="pt-back-sets">' + ico('arrowLeft', 'sm') + ' 返回测试集列表</button>' +
        '<div class="pt-set-pills">' + pills + '</div>' +
      '</div>' +
      '<div class="pt-set-meta">' +
        '<div class="pt-set-meta-l">' +
          '<span class="dp-code">' + esc(active.code) + '</span>' +
          '<strong class="pt-set-title">' + esc(active.name) + '</strong>' +
          '<span class="tag ' + stMeta.cls + '">' + esc(stMeta.label) + '</span>' +
          '<span class="tag tag-gray">' + esc(STRATEGY_LABELS[active.strategy] || '综合优选') + '</span>' +
          '<span class="pg-m tnum">共 ' + fmtInt(active.itemCount) + ' 款' +
            (active.totalBudget > 0 ? (' · 已配预算 NT$' + fmtInt(active.totalBudget)) : ' · 参数选填未配') +
            ' · 创意 ' + fmtInt(active.creativeTotal || 0) + ' 条</span>' +
        '</div>' +
        '<div class="pt-set-meta-r">' +
          (writable
            ? '<select class="sel pt-set-status-sel" data-pt-set-status="' + esc(active.id) + '" title="切换测试集状态">' +
                Object.keys(SET_STATUS_META).map(function (k) {
                  return '<option value="' + k + '"' + (active.status === k ? ' selected' : '') + '>' + SET_STATUS_META[k].label + '</option>';
                }).join('') +
              '</select>' +
              '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-open-manual" data-v="append" data-id="' + esc(active.id) + '">' + ico('plus', 'sm') + ' 手动添加商品</button>' +
              '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-open-ai" data-v="append" data-id="' + esc(active.id) + '">' + ico('sparkles', 'sm') + ' AI 补充选品</button>' +
              '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-edit-set" data-id="' + esc(active.id) + '">' + ico('edit', 'sm') + ' 编辑</button>' +
              '<button type="button" class="btn btn-subtle is-danger btn-icon sm" data-act="pt-del-set" data-id="' + esc(active.id) + '" title="删除此测试集">' + ico('trash', 'sm') + '</button>'
            : '') +
        '</div>' +
        (active.aiSummary || active.note
          ? '<div class="pt-set-summary">' + ico('sparkles', 'sm') + '<span>' + esc(active.note || active.aiSummary) + '</span></div>'
          : '') +
      '</div>' +
    '</div>';
  }

  /* ---------- 单品测试参数摘要片段（兼容全留空 / 部分填写） ---------- */
  function renderItemParamBadges(it) {
    var cur = it.budgetCurrency || 'TWD';
    var lines = [];
    var budgetParts = [];
    if (hasOptNum(it.testBudget)) budgetParts.push('预算 <b>' + esc(fmtCurrency(it.testBudget, cur)) + '</b>');
    if (hasOptNum(it.dailyBudget)) budgetParts.push('日均 <b>' + esc(fmtCurrency(it.dailyBudget, cur)) + '</b>');
    if (hasOptNum(it.testDays)) budgetParts.push('<b>' + fmtInt(it.testDays) + '天</b>');
    if (budgetParts.length) lines.push('<div class="pt-tile-param-row tnum">' + budgetParts.join(' · ') + '</div>');

    if (it.bidStrategy && BID_LABELS[it.bidStrategy]) {
      lines.push('<div class="pt-tile-param-row"><span>出价：</span><b>' + esc(BID_LABELS[it.bidStrategy]) + '</b></div>');
    }

    var goalParts = [];
    if (hasOptNum(it.targetCpa)) goalParts.push('CPA ≤ <b>' + esc(fmtCurrency(it.targetCpa, cur)) + '</b>');
    if (hasOptNum(it.targetRoas)) goalParts.push('ROAS ≥ <b>' + Number(it.targetRoas).toFixed(1) + '</b>');
    if (hasOptNum(it.targetCtr)) goalParts.push('CTR ≥ <b>' + Number(it.targetCtr).toFixed(1) + '%</b>');
    if (hasOptNum(it.stopLossSpend)) goalParts.push('止损 <b class="is-warn">' + esc(fmtCurrency(it.stopLossSpend, cur)) + '</b>');
    if (goalParts.length) lines.push('<div class="pt-tile-param-row tnum">' + goalParts.join(' · ') + '</div>');

    if (it.targetAudience) {
      lines.push('<div class="pt-tile-param-row pt-ellipsis" title="' + esc(it.targetAudience) + '"><span>受众：</span>' + esc(it.targetAudience) + '</div>');
    }
    if (it.scaleRule) {
      lines.push('<div class="pt-tile-param-row pt-ellipsis" title="' + esc(it.scaleRule) + '"><span>放量：</span>' + esc(it.scaleRule) + '</div>');
    }

    if (!lines.length) {
      return '<div class="pt-tile-param-empty">测试参数与出价：默认留空（选填，点击配置）</div>';
    }
    return lines.join('');
  }

  /* ---------- 视图二主体：商品「产品图平铺」网格（默认） ---------- */
  function renderItemsTileGrid(items, writable) {
    return '<div class="pt-tile-grid">' +
      items.map(function (it) {
        var p = it.product || {};
        var isSel = !!state.checked[it.id];
        var cStat = it.creativeStats || { total: 0, approved: 0, winner: 0 };
        var chs = itemChannels(it);
        var srcTag = it.selectionSource === 'ai'
          ? '<span class="pt-tile-src is-ai tnum">AI ' + (it.priorityScore || 75) + '</span>'
          : '<span class="pt-tile-src">手动</span>';
        return '<div class="pt-tile-card' + (isSel ? ' is-selected' : '') + (it.status === 'eliminated' ? ' is-off' : '') + '">' +
          '<div class="pt-tile-media">' +
            '<div class="pt-tile-img-wrap pp-clickable" data-act="preview-product" data-pid="' + it.productId + '" title="点击查看商品详情">' +
              '<img src="' + esc(p.productImageUrl || '../image/placeholder.png') + '" alt="' + esc(p.title || '') + '" loading="lazy">' +
            '</div>' +
            '<label class="pt-tile-chk" title="勾选此商品"><input type="checkbox"' + (isSel ? ' checked' : '') + ' data-pt-chk="' + esc(it.id) + '"></label>' +
            '<div class="pt-tile-media-tr">' +
              srcTag +
              '<button type="button" class="pt-tile-eye" data-act="preview-product" data-pid="' + it.productId + '" title="查看商品详情">' + ico('eye', 'sm') + '</button>' +
            '</div>' +
            '<div class="pt-tile-media-bl tnum">' +
              (p.sellPrice ? '<b>NT$' + fmtInt(p.sellPrice) + '</b>' : '') +
              (p.grossMarginPct ? '<span>毛利 ' + p.grossMarginPct + '%</span>' : '') +
              '<span>库存 ' + fmtInt(p.totalStock || 0) + '</span>' +
            '</div>' +
          '</div>' +
          '<div class="pt-tile-body">' +
            '<div class="pt-tile-title-wrap pp-clickable" data-act="preview-product" data-pid="' + it.productId + '" title="点击查看商品详情">' +
              '<div class="pt-prod-title">' + esc(p.title || ('商品 #' + it.productId)) + '</div>' +
              '<div class="pt-tile-sub tnum">' +
                '<span>#' + it.productId + '</span>' +
                (p.catText ? '<span>·</span><span class="pt-ellipsis">' + esc(p.catText) + '</span>' : '') +
                (state.viewTab === 'all' && it._setCode ? '<span class="tag tag-gray">' + esc(it._setCode) + '</span>' : '') +
              '</div>' +
            '</div>' +
            '<div class="pt-ch-tags">' +
              chs.map(function (c) {
                return '<span class="tag ' + (c === 'meta_fb' ? 'tag-blue' : 'tag-gray') + '">' + esc(CHANNEL_LABELS[c] || c) + '</span>';
              }).join('') +
              (it.selectionReason ? '<span class="pt-tile-reason" title="' + esc(it.selectionReason) + '">' + esc(it.selectionReason) + '</span>' : '') +
            '</div>' +
            '<div class="pt-tile-params pp-clickable" data-act="pt-open-config" data-id="' + esc(it.id) + '" title="点击配置渠道、出价与测试参数">' +
              renderItemParamBadges(it) +
            '</div>' +
            '<div class="pt-tile-foot">' +
              '<div class="pt-tile-foot-top">' +
                '<button type="button" class="btn btn-subtle btn-xs" style="flex:1" data-act="pt-open-config" data-id="' + esc(it.id) + '">' + ico('sliders', 'sm') + ' 测试参数</button>' +
                '<button type="button" class="pt-cr-btn' + (cStat.total > 0 ? ' has-data' : '') + '" style="flex:1;justify-content:center" data-act="pt-open-creatives" data-pid="' + it.productId + '" data-id="' + esc(it.id) + '">' +
                  ico('sparkles', 'sm') +
                  (cStat.total > 0 ? ('<span class="tnum"><b>' + cStat.total + '</b> 条创意</span>') : '<span>生成创意</span>') +
                '</button>' +
              '</div>' +
              '<div class="pt-tile-foot-bot">' +
                (writable
                  ? '<select class="sel pt-row-status" style="flex:1" data-pt-item-status="' + esc(it.id) + '">' +
                      Object.keys(ITEM_STATUS_META).map(function (k) {
                        return '<option value="' + k + '"' + (it.status === k ? ' selected' : '') + '>' + ITEM_STATUS_META[k].label + '</option>';
                      }).join('') +
                    '</select>' +
                    '<button type="button" class="btn btn-subtle is-danger btn-icon sm" data-act="pt-del-item" data-id="' + esc(it.id) + '" title="从测试集移除">' + ico('trash', 'sm') + '</button>'
                  : '<span class="tag ' + ((ITEM_STATUS_META[it.status] || ITEM_STATUS_META.pending).cls) + '">' + esc((ITEM_STATUS_META[it.status] || ITEM_STATUS_META.pending).label) + '</span>') +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>';
      }).join('') +
    '</div>';
  }

  /* ---------- 视图二可选：紧凑表格视图 ---------- */
  function renderItemsTable(items, allChecked, writable) {
    return '<div class="pg-tbl-wrap"><table class="pg-tbl pt-tbl">' +
      '<thead><tr>' +
        '<th style="width:30px"><input type="checkbox"' + (allChecked ? ' checked' : '') + ' data-pt-chk-all="1" aria-label="全选"></th>' +
        '<th>待测商品与选品依据</th>' +
        '<th>渠道 / 预算与周期</th>' +
        '<th>出价 / 目标指标与止损</th>' +
        '<th style="width:106px">测试创意库</th>' +
        '<th style="width:98px">测试状态</th>' +
        '<th style="width:128px">操作</th>' +
      '</tr></thead>' +
      '<tbody>' +
        items.map(function (it) {
          var p = it.product || {};
          var isSel = !!state.checked[it.id];
          var cStat = it.creativeStats || { total: 0, approved: 0, winner: 0 };
          var cur = it.budgetCurrency || 'TWD';
          var chs = itemChannels(it);
          var srcTag = it.selectionSource === 'ai'
            ? '<span class="tag tag-purple tnum">AI · ' + (it.priorityScore || 75) + '分</span>'
            : '<span class="tag tag-gray">手动选入</span>';
          var hasBudgetInfo = hasOptNum(it.testBudget) || hasOptNum(it.dailyBudget) || hasOptNum(it.testDays);
          var metricParts = [];
          if (hasOptNum(it.targetCpa)) metricParts.push('<span>CPA</span><b>≤ ' + esc(fmtCurrency(it.targetCpa, cur)) + '</b>');
          if (hasOptNum(it.targetRoas)) metricParts.push('<span>ROAS</span><b>≥ ' + Number(it.targetRoas).toFixed(1) + '</b>');
          var metricParts2 = [];
          if (hasOptNum(it.targetCtr)) metricParts2.push('<span>CTR</span><b>≥ ' + Number(it.targetCtr).toFixed(1) + '%</b>');
          if (hasOptNum(it.stopLossSpend)) metricParts2.push('<span>止损</span><b class="is-warn">' + esc(fmtCurrency(it.stopLossSpend, cur)) + '</b>');

          return '<tr class="' + (isSel ? 'is-selected' : '') + (it.status === 'eliminated' ? ' is-off' : '') + '">' +
            '<td><input type="checkbox"' + (isSel ? ' checked' : '') + ' data-pt-chk="' + esc(it.id) + '"></td>' +
            '<td><div class="pt-prod-cell pp-clickable" data-act="preview-product" data-pid="' + it.productId + '" title="点击预览商品详情">' +
              '<img class="pt-prod-img" src="' + esc(p.productImageUrl || '../image/placeholder.png') + '" alt="">' +
              '<div class="pt-prod-info">' +
                '<div class="pt-prod-head">' +
                  '<span class="pt-prod-title" title="' + esc(p.title || '') + '">' + esc(p.title || ('商品 #' + it.productId)) + '</span>' +
                '</div>' +
                '<div class="pt-prod-sub tnum">' +
                  '<span>#' + it.productId + '</span>' +
                  (p.catText ? '<span>·</span><span>' + esc(p.catText) + '</span>' : '') +
                  (p.sellPrice ? '<span>·</span><b>NT$' + fmtInt(p.sellPrice) + '</b>' : '') +
                  (p.grossMarginPct ? '<span>毛利' + p.grossMarginPct + '%</span>' : '') +
                  '<span>库存' + fmtInt(p.totalStock) + '</span>' +
                '</div>' +
                '<div class="pt-prod-tags">' +
                  srcTag +
                  (state.viewTab === 'all' && it._setCode ? '<span class="tag tag-gray">' + esc(it._setCode) + '</span>' : '') +
                  (it.selectionReason ? '<span class="pt-reason" title="' + esc(it.selectionReason) + '">' + esc(it.selectionReason) + '</span>' : '') +
                '</div>' +
              '</div>' +
            '</div></td>' +
            '<td class="tnum">' +
              '<div class="pt-budget-cell pp-clickable" data-act="pt-open-config" data-id="' + esc(it.id) + '" title="点击配置渠道、预算、周期与出价">' +
                '<div class="pt-ch-tags">' +
                  chs.map(function (c) { return '<span class="tag ' + (c === 'meta_fb' ? 'tag-blue' : 'tag-gray') + '">' + esc(CHANNEL_LABELS[c] || c) + '</span>'; }).join('') +
                '</div>' +
                (hasBudgetInfo
                  ? '<div class="pt-budget-main">' +
                      (hasOptNum(it.testBudget) ? '<b>' + esc(fmtCurrency(it.testBudget, cur)) + '</b>' : '') +
                      (hasOptNum(it.testDays) ? '<span class="pt-days-chip">' + fmtInt(it.testDays) + '天</span>' : '') +
                    '</div>' +
                    (hasOptNum(it.dailyBudget) ? '<div class="pt-budget-sub">日均 ' + esc(fmtCurrency(it.dailyBudget, cur)) + '</div>' : '')
                  : '<div class="pg-m">预算/周期：留空（选填）</div>') +
              '</div>' +
            '</td>' +
            '<td class="tnum">' +
              '<div class="pt-metrics-col">' +
                (it.bidStrategy && BID_LABELS[it.bidStrategy] ? '<div class="pt-metric-line"><span>出价</span><b>' + esc(BID_LABELS[it.bidStrategy]) + '</b></div>' : '') +
                (metricParts.length ? '<div class="pt-metric-line">' + metricParts.join('<span class="pt-sep">·</span>') + '</div>' : '') +
                (metricParts2.length ? '<div class="pt-metric-line">' + metricParts2.join('<span class="pt-sep">·</span>') + '</div>' : '') +
                (it.targetAudience ? '<div class="pt-aud-line" title="' + esc(it.targetAudience) + '">' + esc(it.targetAudience) + '</div>' : '') +
                (!it.bidStrategy && !metricParts.length && !metricParts2.length && !it.targetAudience
                  ? '<div class="pg-m">出价与目标：默认留空（选填）</div>'
                  : '') +
              '</div>' +
            '</td>' +
            '<td>' +
              '<button type="button" class="pt-cr-btn' + (cStat.total > 0 ? ' has-data' : '') + '" data-act="pt-open-creatives" data-pid="' + it.productId + '" data-id="' + esc(it.id) + '" title="' + (cStat.total > 0 ? ('已生成 ' + cStat.total + ' 条创意，采纳 ' + (cStat.approved || 0) + ' 条，点击管理或继续 AI 生成') : '打开该商品测试创意库，手动触发 AI 生成创意') + '">' +
                ico('sparkles', 'sm') +
                (cStat.total > 0
                  ? '<span class="tnum"><b>' + cStat.total + '</b> 条创意</span>'
                  : '<span>0 条 · 去生成</span>') +
              '</button>' +
            '</td>' +
            '<td>' +
              (writable
                ? '<select class="sel pt-row-status" data-pt-item-status="' + esc(it.id) + '">' +
                    Object.keys(ITEM_STATUS_META).map(function (k) {
                      return '<option value="' + k + '"' + (it.status === k ? ' selected' : '') + '>' + ITEM_STATUS_META[k].label + '</option>';
                    }).join('') +
                  '</select>'
                : '<span class="tag ' + ((ITEM_STATUS_META[it.status] || ITEM_STATUS_META.pending).cls) + '">' + esc((ITEM_STATUS_META[it.status] || ITEM_STATUS_META.pending).label) + '</span>') +
            '</td>' +
            '<td><div class="pg-ops">' +
              '<button type="button" class="btn btn-subtle btn-icon sm" data-act="preview-product" data-pid="' + it.productId + '" title="预览详情">' + ico('eye', 'sm') + '</button>' +
              '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-open-config" data-id="' + esc(it.id) + '" title="编辑渠道、出价与测试参数">' + ico('sliders', 'sm') + ' 设置</button>' +
              (writable
                ? '<button type="button" class="btn btn-subtle is-danger btn-icon sm" data-act="pt-del-item" data-id="' + esc(it.id) + '" title="从测试集移除">' + ico('trash', 'sm') + '</button>'
                : '') +
            '</div></td>' +
          '</tr>';
        }).join('') +
      '</tbody>' +
    '</table></div>';
  }

  /* ---------- 主工作区渲染 ---------- */
  function renderView() {
    if (!state.loaded && !state.loading) {
      setTimeout(function () { fetchSets({ silentRender: false }); }, 0);
    }
    var errHtml = state.error
      ? '<div class="pg-card" style="padding:14px 16px;border-color:var(--danger-border);color:var(--danger);font-size:12.5px">' + esc(state.error) + '</div>'
      : '';

    if (state.loading && !state.loaded) {
      return '<div class="stack">' + renderKpis() + (ctx.renderTableSkeleton ? ctx.renderTableSkeleton(6, 6) : '<div class="pg-card" style="padding:36px;text-align:center;color:var(--ink-3)">正在加载商品测试数据…</div>') + '</div>';
    }

    if (!state.sets.length) {
      var writableEmpty = canWrite();
      return '<div class="stack">' +
        errHtml +
        renderKpis() +
        '<div class="pg-card pt-empty-hero">' +
          '<div class="pt-empty-ico">' + ico('flask', 'lg') + '</div>' +
          '<h3>还没有商品测试集</h3>' +
          '<p>可由 AI 按策略、数量、类目与关键词智能选品建立测试集，或手动勾选商品建集；商品默认勾选 Facebook 渠道（其余测试参数与出价默认留空选填），并联动所选渠道标准素材规范驱动第三步 AI 创意库生成。</p>' +
          (writableEmpty
            ? '<div class="pt-empty-acts">' +
                '<button type="button" class="btn btn-primary btn-sm" data-act="pt-open-ai" data-v="new">' + ico('sparkles', 'sm') + ' AI 智能选品建测试集</button>' +
                '<button type="button" class="btn btn-ghost btn-sm" data-act="pt-open-manual" data-v="new">' + ico('plus', 'sm') + ' 手动选择商品建测试集</button>' +
              '</div>'
            : '') +
        '</div>' +
      '</div>';
    }

    // 视图一：测试集列表（默认入口，点击特定测试集进入产品图平铺）
    if (state.viewTab === 'sets' && !state.activeSetId) {
      return '<div class="stack">' +
        errHtml +
        renderKpis() +
        renderSetListView() +
      '</div>';
    }

    // 视图二：特定测试集内部商品（默认产品图平铺）或「全部待测商品」
    var activeSet = state.viewTab === 'sets' ? getActiveSet() : null;
    if (state.viewTab === 'sets' && !activeSet) {
      state.activeSetId = '';
      return '<div class="stack">' + errHtml + renderKpis() + renderSetListView() + '</div>';
    }

    var items = getVisibleItems();
    var checkedIds = Object.keys(state.checked).filter(function (id) { return state.checked[id]; });
    var allChecked = items.length > 0 && items.every(function (it) { return !!state.checked[it.id]; });
    var writable = canWrite();

    var filterBar = '<div class="pg-toolbar pt-toolbar">' +
      '<div class="pg-toolbar-l">' +
        '<label class="pt-chk-line" style="margin-right:2px"><input type="checkbox"' + (allChecked ? ' checked' : '') + ' data-pt-chk-all="1"><span>全选</span></label>' +
        (ctx.renderSearchBox
          ? ctx.renderSearchBox('pt_kw', state.filter.kw, '搜索商品标题 / ID / 渠道 / 受众…')
          : '<input class="inp" id="pt_kw" value="' + esc(state.filter.kw) + '" placeholder="搜索商品…">') +
        '<select class="sel" data-pt-filter="status">' +
          '<option value="all"' + (state.filter.status === 'all' ? ' selected' : '') + '>全部状态</option>' +
          Object.keys(ITEM_STATUS_META).map(function (k) {
            return '<option value="' + k + '"' + (state.filter.status === k ? ' selected' : '') + '>' + ITEM_STATUS_META[k].label + '</option>';
          }).join('') +
        '</select>' +
        '<select class="sel" data-pt-filter="channel">' +
          '<option value="all"' + (state.filter.channel === 'all' ? ' selected' : '') + '>全部渠道</option>' +
          CHANNEL_KEYS.map(function (k) {
            return '<option value="' + k + '"' + (state.filter.channel === k ? ' selected' : '') + '>' + CHANNEL_LABELS[k] + '</option>';
          }).join('') +
        '</select>' +
      '</div>' +
      '<div class="pg-toolbar-r">' +
        '<span class="pg-m tnum">当前显示 ' + fmtInt(items.length) + ' 款</span>' +
        '<div class="seg-group">' +
          '<button type="button" class="seg-btn' + (state.displayMode !== 'table' ? ' on' : '') + '" data-act="pt-display-mode" data-v="grid" title="产品图平铺">' + ico('grid', 'sm') + ' 平铺</button>' +
          '<button type="button" class="seg-btn' + (state.displayMode === 'table' ? ' on' : '') + '" data-act="pt-display-mode" data-v="table" title="紧凑列表">' + ico('list', 'sm') + ' 列表</button>' +
        '</div>' +
      '</div>' +
    '</div>';

    var bulkBar = (writable && checkedIds.length > 0)
      ? '<div class="pt-bulk-bar">' +
          '<span class="tnum">已选中 <b>' + checkedIds.length + '</b> 款商品</span>' +
          '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-bulk-status" data-v="testing">设为测试中</button>' +
          '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-bulk-status" data-v="passed">标记通过放量</button>' +
          '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-bulk-status" data-v="paused">批量暂停</button>' +
          '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-open-bulk-config">' + ico('sliders', 'sm') + ' 批量配置渠道/参数</button>' +
          '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-bulk-clear-params">' + ico('rotateCcw', 'sm') + ' 清空选填参数</button>' +
          '<button type="button" class="btn btn-subtle is-danger btn-xs" data-act="pt-bulk-del">' + ico('trash', 'sm') + ' 批量移除</button>' +
        '</div>'
      : '';

    var itemsBody = items.length
      ? (state.displayMode === 'table' ? renderItemsTable(items, allChecked, writable) : renderItemsTileGrid(items, writable))
      : '<div style="padding:36px 20px;text-align:center;color:var(--ink-3);font-size:13px">当前条件下暂无待测商品，可点击上方「手动添加商品」或「AI 补充选品」。</div>';

    return '<div class="stack">' +
      errHtml +
      renderKpis() +
      (activeSet ? renderActiveSetHeader(activeSet) : '') +
      '<div class="pg-card">' +
        filterBar +
        bulkBar +
        itemsBody +
      '</div>' +
    '</div>';
  }

  /* ---------- Modal 1: AI 智能选品建集 / 补充选品 ---------- */
  function openAiCreateModal(mode, targetSetId) {
    var isAppend = mode === 'append' && targetSetId;
    var targetSet = isAppend ? state.sets.find(function (s) { return s.id === targetSetId; }) : null;
    var cats = (ctx && ctx.getCategories) ? ctx.getCategories() : [];
    var html = '<div class="modal-hd">' +
      '<div>' +
        '<h3>' + (isAppend ? ('AI 补充选品 · ' + esc(targetSet ? targetSet.name : '')) : 'AI 智能选品建立测试集') + '</h3>' +
        '<p class="pg-m" style="margin-top:2px">按策略、数量、类目与关键词从商品库筛选待测商品；默认勾选 Facebook 渠道，测试参数与出价默认留空（选填）</p>' +
      '</div>' +
      '<button type="button" class="btn btn-subtle btn-icon sm" data-act="close-modal">' + ico('x', 'sm') + '</button>' +
    '</div>' +
    '<div class="modal-bd">' +
      '<div class="stack">' +
        (!isAppend
          ? '<div class="f-row"><label>测试集名称（可选，留空由 AI 自动命名）</label><input class="inp" id="pt_ai_name" placeholder="例如：春季高毛利女装第一批测款"></div>'
          : '') +
        '<div class="form-grid-2">' +
          '<div class="f-row"><label>AI 选品策略</label><select class="sel" id="pt_ai_strategy">' +
            Object.keys(STRATEGY_LABELS).map(function (k) {
              return '<option value="' + k + '">' + esc(STRATEGY_LABELS[k]) + '</option>';
            }).join('') +
          '</select><div class="pg-m" id="pt_ai_strategy_desc" style="margin-top:4px">' + esc(STRATEGY_DESCS.balanced) + '</div></div>' +
          '<div class="f-row"><label>选品数量（款）</label><select class="sel" id="pt_ai_count">' +
            [3, 5, 8, 10, 15, 20].map(function (n) {
              return '<option value="' + n + '"' + (n === 8 ? ' selected' : '') + '>' + n + ' 款商品</option>';
            }).join('') +
          '</select></div>' +
        '</div>' +
        '<div class="form-grid-2">' +
          '<div class="f-row"><label>限定商品类目（可选）</label><select class="sel" id="pt_ai_cat">' +
            '<option value="all">全部商品库类目</option>' +
            cats.map(function (c) { return '<option value="' + esc(c) + '">' + esc(c) + '</option>'; }).join('') +
          '</select></div>' +
          '<div class="f-row"><label>关键词筛选（可选）</label><input class="inp" id="pt_ai_kw" placeholder="例如：针织、连衣裙、防晒、小白鞋…"></div>' +
        '</div>' +
        '<div class="f-row"><label>给 AI 的补充选品要求（可选）</label><textarea class="inp" id="pt_ai_inst" rows="2" placeholder="例如：优先适合 25-35 岁通勤女装、单价在 NT$500~1200 之间且视觉卖点直观的款式"></textarea></div>' +
        '<label class="pt-chk-line"><input type="checkbox" id="pt_ai_excl" checked><span>优先排除已在测试队列或已测款通过的商品</span></label>' +
      '</div>' +
    '</div>' +
    '<div class="modal-ft">' +
      '<span class="pg-m" style="margin-right:auto">建集后默认勾选 Facebook 渠道，测试参数与出价留空选填</span>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-act="close-modal">取消</button>' +
      '<button type="button" class="btn btn-primary btn-sm" data-act="pt-submit-ai" data-id="' + esc(targetSetId || '') + '">' + ico('sparkles', 'sm') + ' 开始 AI 智能选品</button>' +
    '</div>';

    ctx.openModal(html, { wide: true });
  }

  function submitAiCreate(targetSetId) {
    var strategyEl = document.getElementById('pt_ai_strategy');
    var countEl = document.getElementById('pt_ai_count');
    var catEl = document.getElementById('pt_ai_cat');
    var kwEl = document.getElementById('pt_ai_kw');
    var instEl = document.getElementById('pt_ai_inst');
    var nameEl = document.getElementById('pt_ai_name');
    var exclEl = document.getElementById('pt_ai_excl');

    var payload = {
      strategy: strategyEl ? strategyEl.value : 'balanced',
      count: countEl ? Number(countEl.value) : 8,
      cat: catEl ? catEl.value : 'all',
      kw: kwEl ? kwEl.value.trim() : '',
      extraInstruction: instEl ? instEl.value.trim() : '',
      name: nameEl ? nameEl.value.trim() : '',
      excludeTested: exclEl ? exclEl.checked : true,
      targetSetId: targetSetId || ''
    };

    if (!ctx.hasApi()) {
      ensureOfflineLoaded();
      var allLocal = (ctx.getLocalProducts ? ctx.getLocalProducts() : []).filter(function (p) {
        if (payload.cat && payload.cat !== 'all' && !(p.catPath || []).includes(payload.cat)) return false;
        if (payload.kw && (String(p.id) + ' ' + (p.title || '')).toLowerCase().indexOf(payload.kw.toLowerCase()) < 0) return false;
        return true;
      }).slice(0, payload.count);
      if (!allLocal.length) {
        ctx.toast('暂无符合筛选条件的商品');
        return;
      }
      var setObj = targetSetId ? state.sets.find(function (s) { return s.id === targetSetId; }) : null;
      if (!setObj) {
        setObj = {
          id: 'pts_' + Date.now().toString(36),
          code: 'PT-' + (1001 + state.sets.length),
          name: payload.name || (STRATEGY_LABELS[payload.strategy] + ' · ' + nowStr().slice(5, 10)),
          source: 'ai',
          strategy: payload.strategy,
          budgetProfile: 'balanced',
          status: 'draft',
          aiMode: 'rule',
          aiSummary: '按「' + STRATEGY_LABELS[payload.strategy] + '」筛选 ' + allLocal.length + ' 款商品建集（默认勾选 Facebook 渠道，测试参数与出价默认留空选填）。',
          createdAt: nowStr(),
          updatedAt: nowStr(),
          items: []
        };
        state.sets.unshift(setObj);
      }
      var exist = {};
      (setObj.items || []).forEach(function (i) { exist[i.productId] = true; });
      allLocal.forEach(function (p) {
        if (exist[p.id]) return;
        var sm = offlineComputeSmart(p);
        setObj.items.push(buildEmptyDefaultItem(setObj.id, p, 'ai', sm));
      });
      state.viewTab = 'sets';
      state.activeSetId = setObj.id;
      recalcOfflineSummary();
      saveOfflineState();
      ctx.closeModal();
      ctx.render();
      ctx.toast('已筛选 ' + allLocal.length + ' 款商品并进入产品图平铺视图');
      return;
    }

    var btn = document.querySelector('[data-act="pt-submit-ai"]');
    if (btn) { btn.disabled = true; btn.innerHTML = ico('sparkles', 'sm') + ' AI 选品中…'; }
    state.busy = true;
    ctx.api.aiCreateProductTestSet(payload).then(function (res) {
      state.busy = false;
      applyServerPayload(res, res.setId);
      state.viewTab = 'sets';
      ctx.closeModal();
      ctx.render();
      var modeLbl = res.mode === 'live' ? 'AI 大模型精选' : '智能算法精选';
      ctx.toast(modeLbl + ' ' + (res.addedCount || 0) + ' 款商品（默认 Facebook 渠道，参数选填）' + (res.notice ? '（' + res.notice + '）' : ''));
    }).catch(function (err) {
      state.busy = false;
      if (btn) { btn.disabled = false; btn.innerHTML = ico('sparkles', 'sm') + ' 开始 AI 智能选品'; }
      ctx.toast('AI 选品失败：' + ((err && err.message) || '未知错误'));
    });
  }

  /* ---------- Modal 2: 手动选择具体商品建集 / 补充商品 ---------- */
  function openManualPickerModal(mode, targetSetId) {
    var isAppend = mode === 'append' && targetSetId;
    var targetSet = isAppend ? state.sets.find(function (s) { return s.id === targetSetId; }) : null;
    var existingMap = {};
    if (targetSet) {
      (targetSet.items || []).forEach(function (it) { existingMap[it.productId] = true; });
    }
    state.picker = {
      mode: isAppend ? 'append' : 'new',
      targetSetId: targetSetId || '',
      targetSetName: targetSet ? targetSet.name : '',
      name: '',
      kw: '',
      cat: 'all',
      page: 1,
      pageSize: 12,
      total: 0,
      totalPages: 1,
      items: [],
      loading: false,
      selected: {},
      existingMap: existingMap
    };
    renderManualPickerModal();
    loadPickerPage(1);
  }

  function extractLevel1Cats(rawCats) {
    var seen = {};
    var out = [];
    (rawCats || []).forEach(function (c) {
      var l1 = Array.isArray(c) ? String(c[0] || '').trim() : String(c || '').trim();
      if (l1 && !seen[l1]) { seen[l1] = true; out.push(l1); }
    });
    return out;
  }

  function syncPickerFormFields() {
    if (!state.picker) return;
    var nameEl = document.getElementById('pt_man_name');
    var kwEl = document.getElementById('pt_pick_kw');
    if (nameEl) state.picker.name = nameEl.value;
    if (kwEl) state.picker.kw = kwEl.value;
  }

  function loadPickerPage(page) {
    var pk = state.picker;
    if (!pk) return;
    syncPickerFormFields();
    pk.page = page || 1;
    pk.error = '';
    if (!ctx.hasApi()) {
      var all = (ctx.getLocalProducts ? ctx.getLocalProducts() : []);
      var kw = (pk.kw || '').trim().toLowerCase();
      var filt = all.filter(function (p) {
        if (pk.cat !== 'all' && !(p.catPath || []).includes(pk.cat)) return false;
        if (kw && (String(p.id) + ' ' + (p.title || '')).toLowerCase().indexOf(kw) < 0) return false;
        return true;
      });
      pk.total = filt.length;
      pk.totalPages = Math.max(1, Math.ceil(filt.length / pk.pageSize));
      pk.items = filt.slice((pk.page - 1) * pk.pageSize, pk.page * pk.pageSize);
      pk.loading = false;
      renderManualPickerModal();
      return;
    }
    var listFn = ctx.api && (ctx.api.listLocalProducts || ctx.api.listProducts);
    if (typeof listFn !== 'function') {
      pk.loading = false;
      pk.error = '商品库接口未就绪，请刷新页面后重试';
      renderManualPickerModal();
      return;
    }
    pk.loading = true;
    renderManualPickerModal();
    listFn({
      page: pk.page,
      pageSize: pk.pageSize,
      kw: (pk.kw || '').trim() || undefined,
      cat1: pk.cat !== 'all' ? pk.cat : undefined,
      light: 1
    }).then(function (res) {
      if (!state.picker) return;
      state.picker.loading = false;
      state.picker.error = '';
      var arr = Array.isArray(res && res.items) ? res.items : (Array.isArray(res && res.products) ? res.products : []);
      state.picker.items = arr;
      state.picker.total = Number(res && res.total) || arr.length || 0;
      state.picker.totalPages = Math.max(1, Number(res && res.totalPages) || 1);
      if (Array.isArray(res && res.categories) && res.categories.length) {
        state.picker.categories = extractLevel1Cats(res.categories);
      }
      renderManualPickerModal();
    }).catch(function (err) {
      if (!state.picker) return;
      state.picker.loading = false;
      state.picker.error = (err && err.message) || '加载商品库失败';
      renderManualPickerModal();
      ctx.toast('加载商品库失败：' + state.picker.error);
    });
  }

  function renderManualPickerModal() {
    var pk = state.picker;
    if (!pk) return;
    var cats = (Array.isArray(pk.categories) && pk.categories.length)
      ? pk.categories
      : extractLevel1Cats((ctx && ctx.getCategories) ? ctx.getCategories() : []);
    var selCount = Object.keys(pk.selected).filter(function (k) { return pk.selected[k]; }).length;
    var isAppend = pk.mode === 'append';

    var listHtml = pk.loading
      ? '<div style="padding:36px;text-align:center;color:var(--ink-3)">正在检索商品库…</div>'
      : pk.error
        ? '<div style="padding:32px;text-align:center;color:var(--danger);font-size:12.5px">加载商品库失败：' + esc(pk.error) + '</div>'
      : (pk.items.length
          ? '<div class="pt-picker-list">' +
              pk.items.map(function (p) {
                var pid = Number(p.id);
                var inSet = !!pk.existingMap[pid];
                var checked = !!pk.selected[pid];
                var img = p.productImageUrl || ((p.productSkus && p.productSkus[0] && p.productSkus[0].productImageUrl)) || '../image/placeholder.png';
                var price = Math.round(Number(p.minPrice) || Number(p.maxPrice) || Number(p.originalPrice) || 0);
                var catTxt = Array.isArray(p.catPath) ? p.catPath.filter(Boolean).join(' / ') : (p.categoryName || p.catL1 || '');
                return '<div class="pt-picker-row' + (checked ? ' is-sel' : '') + (inSet ? ' is-disabled' : '') + '">' +
                  '<label class="pt-picker-chk" title="' + (inSet ? '已在测试集内' : '勾选此商品') + '">' +
                    '<input type="checkbox"' + (checked ? ' checked' : '') + (inSet ? ' disabled' : '') + ' data-pt-pick-pid="' + pid + '">' +
                  '</label>' +
                  '<div class="pt-picker-prod pp-clickable" data-act="preview-product" data-pid="' + pid + '" title="点击预览商品详情">' +
                    '<img src="' + esc(img) + '" alt="">' +
                    '<div class="pt-picker-info">' +
                      '<div class="pt-picker-t">' + esc(p.title || ('商品 #' + pid)) + '</div>' +
                      '<div class="pt-picker-s tnum">#' + pid + (catTxt ? ' · ' + esc(catTxt) : '') + (price ? ' · NT$' + fmtInt(price) : '') + ' · 库存 ' + fmtInt(p.totalStock || 0) + '</div>' +
                    '</div>' +
                  '</div>' +
                  (inSet ? '<span class="tag tag-gray">已在集内</span>' : '') +
                  '<button type="button" class="btn btn-subtle btn-icon sm pt-picker-eye" data-act="preview-product" data-pid="' + pid + '" title="预览详情">' + ico('eye', 'sm') + '</button>' +
                '</div>';
              }).join('') +
            '</div>'
          : '<div style="padding:32px;text-align:center;color:var(--ink-3)">未找到匹配商品，请调整关键词或类目</div>');

    var pagerHtml = pk.totalPages > 1
      ? '<div class="pt-picker-pager">' +
          '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-pick-page" data-v="' + (pk.page - 1) + '"' + (pk.page <= 1 ? ' disabled' : '') + '>上一页</button>' +
          '<span class="pg-m tnum">第 ' + pk.page + ' / ' + pk.totalPages + ' 页（共 ' + fmtInt(pk.total) + ' 款）</span>' +
          '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-pick-page" data-v="' + (pk.page + 1) + '"' + (pk.page >= pk.totalPages ? ' disabled' : '') + '>下一页</button>' +
        '</div>'
      : '<div class="pt-picker-pager"><span class="pg-m tnum">共 ' + fmtInt(pk.total) + ' 款商品</span></div>';

    var html = '<div class="modal-hd">' +
      '<div>' +
        '<h3>' + (isAppend ? ('手动添加商品 · ' + esc(pk.targetSetName)) : '手动选择商品建立测试集') + '</h3>' +
        '<p class="pg-m" style="margin-top:2px">勾选商品即可加入测试集（默认勾选 Facebook 渠道，测试参数与出价默认留空选填；点击商品可预览详情）</p>' +
      '</div>' +
      '<button type="button" class="btn btn-subtle btn-icon sm" data-act="close-modal">' + ico('x', 'sm') + '</button>' +
    '</div>' +
    '<div class="modal-bd">' +
      '<div class="stack">' +
        (!isAppend
          ? '<div class="f-row"><label>测试集名称</label><input class="inp" id="pt_man_name" value="' + esc(pk.name) + '" placeholder="留空自动按日期命名"></div>'
          : '') +
        '<div class="pt-picker-bar">' +
          '<input class="inp" id="pt_pick_kw" value="' + esc(pk.kw) + '" placeholder="输入商品标题或 ID 回车搜索…" style="flex:1">' +
          '<select class="sel" id="pt_pick_cat" style="width:150px">' +
            '<option value="all">全部类目</option>' +
            cats.map(function (c) { return '<option value="' + esc(c) + '"' + (pk.cat === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') +
          '</select>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-act="pt-pick-search">搜索</button>' +
          '<button type="button" class="btn btn-subtle btn-sm" data-act="pt-pick-select-page">全选本页</button>' +
        '</div>' +
        listHtml +
        pagerHtml +
      '</div>' +
    '</div>' +
    '<div class="modal-ft">' +
      '<span class="tnum" style="font-size:12.5px;margin-right:auto">已勾选 <b>' + selCount + '</b> 款商品</span>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-act="close-modal">取消</button>' +
      '<button type="button" class="btn btn-primary btn-sm" data-act="pt-submit-manual"' + (!selCount && isAppend ? ' disabled' : '') + '>' + (isAppend ? ('确认添加 (' + selCount + ' 款)') : ('建立测试集 (' + selCount + ' 款)')) + '</button>' +
    '</div>';

    ctx.openModal(html, { wide: true });
  }

  function submitManualPicker() {
    var pk = state.picker;
    if (!pk) return;
    var nameEl = document.getElementById('pt_man_name');
    if (nameEl) pk.name = nameEl.value.trim();
    var pids = Object.keys(pk.selected).filter(function (k) { return pk.selected[k]; }).map(Number);
    if (pk.mode === 'append' && !pids.length) {
      ctx.toast('请先勾选至少 1 款商品');
      return;
    }

    if (!ctx.hasApi()) {
      ensureOfflineLoaded();
      var allLocal = (ctx.getLocalProducts ? ctx.getLocalProducts() : []);
      var byId = {};
      allLocal.forEach(function (p) { byId[p.id] = p; });
      var setObj = pk.mode === 'append' ? state.sets.find(function (s) { return s.id === pk.targetSetId; }) : null;
      if (!setObj) {
        setObj = {
          id: 'pts_' + Date.now().toString(36),
          code: 'PT-' + (1001 + state.sets.length),
          name: pk.name || ('手动测款集 · ' + nowStr().slice(5, 10)),
          source: 'manual',
          strategy: 'balanced',
          budgetProfile: 'balanced',
          status: 'draft',
          aiMode: 'manual',
          aiSummary: '手动建集加入 ' + pids.length + ' 款商品，默认勾选 Facebook 渠道，测试参数与出价默认留空（选填）。',
          createdAt: nowStr(),
          updatedAt: nowStr(),
          items: []
        };
        state.sets.unshift(setObj);
      }
      var exist = {};
      setObj.items.forEach(function (i) { exist[i.productId] = true; });
      pids.forEach(function (pid) {
        var p = byId[pid];
        if (!p || exist[pid]) return;
        var sm = offlineComputeSmart(p);
        setObj.items.push(buildEmptyDefaultItem(setObj.id, p, 'manual', sm));
      });
      state.viewTab = 'sets';
      state.activeSetId = setObj.id;
      state.picker = null;
      recalcOfflineSummary();
      saveOfflineState();
      ctx.closeModal();
      ctx.render();
      ctx.toast('已加入 ' + pids.length + ' 款商品（默认 Facebook 渠道，测试参数默认留空）');
      return;
    }

    var reqPromise = pk.mode === 'append'
      ? ctx.api.addProductTestItems(pk.targetSetId, { productIds: pids })
      : ctx.api.createProductTestSet({ name: pk.name, productIds: pids });

    reqPromise.then(function (res) {
      applyServerPayload(res, res.setId || pk.targetSetId);
      state.viewTab = 'sets';
      state.picker = null;
      ctx.closeModal();
      ctx.render();
      ctx.toast(pk.mode === 'append'
        ? ('已添加 ' + (res.addedCount || 0) + ' 款商品（默认 Facebook 渠道，参数选填）')
        : ('已建立测试集 ' + (res.code || '') + '（含 ' + (res.addedCount || 0) + ' 款商品）'));
    }).catch(function (err) {
      ctx.toast('保存失败：' + ((err && err.message) || '未知错误'));
    });
  }

  /* ---------- Drawer 1 (第二步): 单品测试参数配置与渠道规范联动 ---------- */
  function readCheckedConfigChannels() {
    var boxes = document.querySelectorAll('input[data-ptc-ch]');
    var out = [];
    for (var i = 0; i < boxes.length; i++) {
      if (boxes[i].checked) out.push(boxes[i].getAttribute('data-ptc-ch'));
    }
    return out;
  }

  function refreshConfigChannelSpecsDom() {
    var box = document.getElementById('ptc_channel_specs_box');
    if (!box) return;
    var chs = readCheckedConfigChannels();
    if (!chs.length) {
      box.innerHTML = '<div class="pg-m" style="padding:8px 0;color:var(--warn)">请至少勾选 1 个投放渠道（默认 Facebook）</div>';
      return;
    }
    box.innerHTML = renderChannelSpecsHtml(chs, false);
  }

  function openItemConfigDrawer(itemId) {
    var found = findItemById(itemId);
    if (!found) return;
    state.configItemId = itemId;
    var it = found.item;
    var p = it.product || {};
    var sm = it.smartDefaults || {};
    var cur = it.budgetCurrency || 'TWD';
    var chs = itemChannels(it);
    var writable = canWrite();
    var optVal = function (v) { return hasOptNum(v) ? String(v) : ''; };

    var html = '<div class="drawer-hd">' +
      '<div>' +
        '<h3>测试参数配置与规则设置</h3>' +
        '<p class="pg-m" style="margin-top:2px">渠道默认勾选 Facebook（可多选，并自动联动渠道素材规范至创意库）；测试参数与出价均为选填、默认留空</p>' +
      '</div>' +
      '<button type="button" class="btn btn-subtle btn-icon sm" data-act="close-modal">' + ico('x', 'sm') + '</button>' +
    '</div>' +
    '<div class="drawer-bd">' +
      '<div class="stack">' +
        '<div class="pt-drawer-prod pp-clickable" data-act="preview-product" data-pid="' + it.productId + '" title="点击预览商品详情">' +
          '<img src="' + esc(p.productImageUrl || '../image/placeholder.png') + '" alt="">' +
          '<div class="pt-drawer-prod-info">' +
            '<div class="pt-drawer-prod-t">' + esc(p.title || ('商品 #' + it.productId)) + '</div>' +
            '<div class="pt-drawer-prod-s tnum">#' + it.productId + ' · ' + esc(p.catText || '') + ' · 售价 NT$' + fmtInt(p.sellPrice) + ' · 预估成本 NT$' + fmtInt(p.estCost) + ' · 毛利率 ' + (p.grossMarginPct || 0) + '% · 库存 ' + fmtInt(p.totalStock) + '</div>' +
          '</div>' +
          '<span class="pt-drawer-prod-act">' + ico('eye', 'sm') + ' 查看详情</span>' +
        '</div>' +

        '<div class="pt-sec-title">1. 投放渠道（默认勾选 Facebook，支持多选）</div>' +
        '<div class="pt-ch-chk-grid">' +
          CHANNEL_KEYS.map(function (k) {
            var isChk = chs.indexOf(k) > -1;
            return '<label class="pt-ch-chk-item' + (isChk ? ' is-on' : '') + '">' +
              '<input type="checkbox" data-ptc-ch="' + k + '"' + (isChk ? ' checked' : '') + (writable ? '' : ' disabled') + '>' +
              '<span>' + esc(CHANNEL_LABELS[k]) + '</span>' +
              (k === 'meta_fb' ? '<em class="pt-ch-def">默认</em>' : '') +
            '</label>';
          }).join('') +
        '</div>' +

        '<div class="pt-spec-box">' +
          '<div class="pt-spec-box-hd">' +
            '<span>' + ico('sparkles', 'sm') + ' <b>已选渠道标准素材规范（自动联动至第三步 AI 创意库）</b></span>' +
          '</div>' +
          '<div id="ptc_channel_specs_box">' + renderChannelSpecsHtml(chs, false) + '</div>' +
        '</div>' +

        '<div class="pt-sec-title" style="display:flex;align-items:center;justify-content:space-between">' +
          '<span>2. 预算、周期与出价（均为选填，默认留空）</span>' +
          (writable
            ? '<div style="display:flex;gap:6px;font-weight:400">' +
                '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-item-fill-smart" data-id="' + esc(it.id) + '" title="按商品毛利/客单价填入参考值（可再修改）">' + ico('sparkles', 'sm') + ' 填入智能参考</button>' +
                '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-item-clear-params" data-id="' + esc(it.id) + '" title="清空全部选填参数并恢复仅勾选 Facebook">清空选填</button>' +
              '</div>'
            : '') +
        '</div>' +
        '<div class="form-grid-3">' +
          '<div class="f-row"><label>测试金额（选填）</label><input class="inp tnum" type="number" min="1" step="50" id="ptc_budget" value="' + esc(optVal(it.testBudget)) + '" placeholder="留空（选填）">' + (sm.testBudget ? '<div class="pg-m tnum">参考：' + esc(fmtCurrency(sm.testBudget, cur)) + '</div>' : '') + '</div>' +
          '<div class="f-row"><label>日预算（选填）</label><input class="inp tnum" type="number" min="1" step="50" id="ptc_daily" value="' + esc(optVal(it.dailyBudget)) + '" placeholder="留空（选填）">' + (sm.dailyBudget ? '<div class="pg-m tnum">参考：' + esc(fmtCurrency(sm.dailyBudget, cur)) + '</div>' : '') + '</div>' +
          '<div class="f-row"><label>测试周期（天 · 选填）</label><input class="inp tnum" type="number" min="1" max="365" step="1" id="ptc_days" value="' + esc(optVal(it.testDays)) + '" placeholder="留空（选填）">' + (sm.testDays ? '<div class="pg-m tnum">参考：' + sm.testDays + ' 天</div>' : '') + '</div>' +
        '</div>' +
        '<div class="form-grid-3">' +
          '<div class="f-row"><label>预算币种</label><select class="sel" id="ptc_currency">' +
            ['TWD', 'USD', 'CNY'].map(function (c) { return '<option value="' + c + '"' + (cur === c ? ' selected' : '') + '>' + c + '</option>'; }).join('') +
          '</select></div>' +
          '<div class="f-row"><label>出价（默认留空）</label><select class="sel" id="ptc_bid">' +
            '<option value=""' + (!it.bidStrategy ? ' selected' : '') + '>不设置（默认留空）</option>' +
            Object.keys(BID_LABELS).map(function (k) { return '<option value="' + k + '"' + (it.bidStrategy === k ? ' selected' : '') + '>' + BID_LABELS[k] + '</option>'; }).join('') +
          '</select></div>' +
          '<div class="f-row"><label>规划创意组数（选填）</label><input class="inp tnum" type="number" min="1" max="50" step="1" id="ptc_crplan" value="' + esc(optVal(it.creativeCountPlan)) + '" placeholder="留空（选填）"></div>' +
        '</div>' +

        '<div class="pt-sec-title">3. 目标（CPA / ROAS / CTR）与止损线（选填，默认留空）</div>' +
        '<div class="form-grid-2">' +
          '<div class="f-row"><label>目标 CPA 上限（选填）</label><input class="inp tnum" type="number" min="1" step="10" id="ptc_cpa" value="' + esc(optVal(it.targetCpa)) + '" placeholder="留空（选填）">' + (sm.targetCpa ? '<div class="pg-m tnum">参考：≤ ' + esc(fmtCurrency(sm.targetCpa, cur)) + '</div>' : '') + '</div>' +
          '<div class="f-row"><label>目标 ROAS（选填）</label><input class="inp tnum" type="number" min="0.1" max="30" step="0.1" id="ptc_roas" value="' + esc(optVal(it.targetRoas)) + '" placeholder="留空（选填）">' + (sm.targetRoas ? '<div class="pg-m tnum">参考：≥ ' + sm.targetRoas + '</div>' : '') + '</div>' +
        '</div>' +
        '<div class="form-grid-2">' +
          '<div class="f-row"><label>目标 CTR %（选填）</label><input class="inp tnum" type="number" min="0.1" max="50" step="0.1" id="ptc_ctr" value="' + esc(optVal(it.targetCtr)) + '" placeholder="留空（选填）">' + (sm.targetCtr ? '<div class="pg-m tnum">参考：≥ ' + sm.targetCtr + '%</div>' : '') + '</div>' +
          '<div class="f-row"><label>止损线金额（选填）</label><input class="inp tnum" type="number" min="1" step="50" id="ptc_stoploss" value="' + esc(optVal(it.stopLossSpend)) + '" placeholder="留空（选填）">' + (sm.stopLossSpend ? '<div class="pg-m tnum">参考：' + esc(fmtCurrency(sm.stopLossSpend, cur)) + '</div>' : '') + '</div>' +
        '</div>' +

        '<div class="pt-sec-title">4. 受众与放量规则（选填，默认留空）</div>' +
        '<div class="f-row"><label>目标受众（选填）</label><input class="inp" id="ptc_aud" value="' + esc(it.targetAudience || '') + '" placeholder="选填：如 台湾 22-38岁 女性 · 日常穿搭与高复购人群"></div>' +
        '<div class="f-row"><label>放量规则（选填）</label><textarea class="inp" id="ptc_rule" rows="2" placeholder="选填：如 消耗满 NT$1,000 且 ROAS ≥ 2.5 → 晋级放量；达止损线零加购 → 淘汰">' + esc(it.scaleRule || '') + '</textarea></div>' +
        '<div class="f-row"><label>测试备注（选填）</label><input class="inp" id="ptc_note" value="' + esc(it.note || '') + '" placeholder="记录投放观察、调整原因等…"></div>' +
      '</div>' +
    '</div>' +
    '<div class="drawer-ft">' +
      '<button type="button" class="btn btn-subtle btn-sm" data-act="pt-open-creatives" data-pid="' + it.productId + '" data-id="' + esc(it.id) + '">' + ico('sparkles', 'sm') + ' 进入测试创意库</button>' +
      '<div style="display:flex;gap:8px">' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="close-modal">取消</button>' +
        (writable ? '<button type="button" class="btn btn-primary btn-sm" data-act="pt-save-config" data-id="' + esc(it.id) + '">' + ico('save', 'sm') + ' 保存设置</button>' : '') +
      '</div>' +
    '</div>';

    ctx.openDrawer(html, { wide: true });
  }

  function fillSmartReferenceIntoForm(itemId) {
    var found = findItemById(itemId);
    if (!found) return;
    var sm = found.item.smartDefaults;
    if (!sm || !sm.testBudget) {
      sm = offlineComputeSmart(found.item.product || {});
    }
    var setVal = function (id, val) {
      var el = document.getElementById(id);
      if (el && val != null && val !== '') el.value = String(val);
    };
    setVal('ptc_budget', sm.testBudget);
    setVal('ptc_daily', sm.dailyBudget);
    setVal('ptc_days', sm.testDays);
    setVal('ptc_cpa', sm.targetCpa);
    setVal('ptc_roas', sm.targetRoas);
    setVal('ptc_ctr', sm.targetCtr);
    setVal('ptc_stoploss', sm.stopLossSpend);
    setVal('ptc_crplan', sm.creativeCountPlan);
    setVal('ptc_aud', sm.targetAudience);
    setVal('ptc_rule', sm.scaleRule);
    ctx.toast('已将智能参考值填入表单（出价仍默认留空，可按需调整后点击保存）');
  }

  function clearConfigFormToDefaults() {
    ['ptc_budget', 'ptc_daily', 'ptc_days', 'ptc_cpa', 'ptc_roas', 'ptc_ctr', 'ptc_stoploss', 'ptc_crplan', 'ptc_aud', 'ptc_rule', 'ptc_note'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.value = '';
    });
    var bidEl = document.getElementById('ptc_bid');
    if (bidEl) bidEl.value = '';
    var boxes = document.querySelectorAll('input[data-ptc-ch]');
    for (var i = 0; i < boxes.length; i++) {
      var k = boxes[i].getAttribute('data-ptc-ch');
      boxes[i].checked = (k === 'meta_fb');
      if (boxes[i].parentElement) boxes[i].parentElement.classList.toggle('is-on', boxes[i].checked);
    }
    refreshConfigChannelSpecsDom();
    ctx.toast('已清空全部选填参数并恢复默认勾选 Facebook（点击保存生效）');
  }

  function saveItemConfig(itemId) {
    var checkedChannels = readCheckedConfigChannels();
    if (!checkedChannels.length) {
      ctx.toast('请至少勾选 1 个投放渠道');
      return;
    }
    var payload = {
      channels: checkedChannels,
      channel: checkedChannels[0],
      testBudget: parseInputOptNum('ptc_budget'),
      dailyBudget: parseInputOptNum('ptc_daily'),
      testDays: parseInputOptNum('ptc_days'),
      budgetCurrency: (document.getElementById('ptc_currency') || {}).value || 'TWD',
      bidStrategy: (document.getElementById('ptc_bid') || {}).value || '',
      targetCpa: parseInputOptNum('ptc_cpa'),
      targetRoas: parseInputOptNum('ptc_roas'),
      targetCtr: parseInputOptNum('ptc_ctr'),
      stopLossSpend: parseInputOptNum('ptc_stoploss'),
      creativeCountPlan: parseInputOptNum('ptc_crplan'),
      targetAudience: ((document.getElementById('ptc_aud') || {}).value || '').trim(),
      scaleRule: ((document.getElementById('ptc_rule') || {}).value || '').trim(),
      note: ((document.getElementById('ptc_note') || {}).value || '').trim()
    };

    if (!ctx.hasApi()) {
      var found = findItemById(itemId);
      if (found) {
        Object.assign(found.item, payload, { updatedAt: nowStr() });
        recalcOfflineSummary();
        saveOfflineState();
      }
      ctx.closeModal();
      ctx.render();
      ctx.toast('已保存测试参数与渠道设置');
      return;
    }

    ctx.api.updateProductTestItem(itemId, payload).then(function (res) {
      applyServerPayload(res);
      ctx.closeModal();
      ctx.render();
      ctx.toast('测试参数与渠道规范联动已保存');
    }).catch(function (err) {
      ctx.toast('保存失败：' + ((err && err.message) || ''));
    });
  }

  /* ---------- Drawer 2 (第三步 & 第四步): 商品专属测试创意工作台 ---------- */
  var CREATIVE_QUICK_PROMPTS = [
    '显瘦修饰版型',
    '面料质感与做工细节',
    '限时特惠促单',
    '日常通勤一衣多穿',
    '实穿好评种草'
  ];

  function fmtShortTime(str) {
    var s = String(str || '').trim();
    if (!s) return '';
    // '2027-01-01 23:23:09' -> '01-01 23:23'
    var m = s.match(/^\d{4}-(\d{2}-\d{2})\s+(\d{2}:\d{2})/);
    if (m) return m[1] + ' ' + m[2];
    return s;
  }

  function resolveDrawerActiveChannels(cd) {
    var linked = (cd && cd.testContext && Array.isArray(cd.testContext.channels) && cd.testContext.channels.length)
      ? cd.testContext.channels
      : ['meta_fb'];
    var sel = (cd && cd.genOpts && cd.genOpts.channel) || 'linked';
    if (sel === 'linked') return linked;
    return normalizeChannels([sel], linked[0]);
  }

  function syncCreativeGenOptsFromDom() {
    var cd = state.creativeDrawer;
    if (!cd || !cd.genOpts) return;
    var cntEl = document.getElementById('ptcr_gen_cnt');
    var typeEl = document.getElementById('ptcr_gen_type');
    var chEl = document.getElementById('ptcr_gen_ch');
    var instEl = document.getElementById('ptcr_gen_inst');
    var imgEl = document.getElementById('ptcr_gen_img');
    if (cntEl) cd.genOpts.count = Number(cntEl.value) || 3;
    if (typeEl) cd.genOpts.creativeType = typeEl.value || 'mixed';
    if (chEl) cd.genOpts.channel = chEl.value || 'linked';
    if (instEl) cd.genOpts.instruction = instEl.value;
    if (imgEl) cd.genOpts.withImage = !!imgEl.checked;
  }

  function renderCreativeSpecQuickPills(chKeys) {
    var specs = getSpecsMap();
    var keys = normalizeChannels(chKeys);
    var firstSp = specs[keys[0]] || DEFAULT_CHANNEL_SPECS[keys[0]] || DEFAULT_CHANNEL_SPECS.meta_fb;
    var ratioShort = (firstSp.aspectRatios || []).slice(0, 2).map(function (r) {
      return String(r || '').split('(')[0].trim();
    }).filter(Boolean).join(' / ');
    var primaryMax = (firstSp.copyRules && firstSp.copyRules.primaryMaxChars) || 125;
    var headlineMax = (firstSp.copyRules && firstSp.copyRules.headlineMaxChars) || 40;
    return (ratioShort ? '<span class="ptcr-spec-pill">' + esc(ratioShort) + '</span>' : '') +
      '<span class="ptcr-spec-pill tnum">正文 ≤ ' + primaryMax + '字</span>' +
      '<span class="ptcr-spec-pill tnum">标题 ≤ ' + headlineMax + '字</span>' +
      (keys.length > 1 ? '<span class="ptcr-spec-pill">共 ' + keys.length + ' 渠道联动</span>' : '');
  }

  function refreshCreativeSpecPanelDom() {
    var cd = state.creativeDrawer;
    var chEl = document.getElementById('ptcr_gen_ch');
    if (!cd) return;
    if (chEl) cd.genOpts.channel = chEl.value;
    var targetChs = resolveDrawerActiveChannels(cd);
    var pillsEl = document.getElementById('ptcr_spec_pills');
    if (pillsEl) pillsEl.innerHTML = renderCreativeSpecQuickPills(targetChs);
    var chLblEl = document.getElementById('ptcr_spec_ch_lbl');
    if (chLblEl) chLblEl.textContent = targetChs.map(function (c) { return CHANNEL_LABELS[c] || c; }).join(' / ');
    var box = document.getElementById('ptcr_linked_specs');
    if (box) box.innerHTML = renderChannelSpecsHtml(targetChs, true);
  }

  function renderCreativeTestBriefHtml(tc) {
    if (!tc) return '';
    var rows = [];
    if (hasOptNum(tc.testBudget) || hasOptNum(tc.dailyBudget) || hasOptNum(tc.testDays)) {
      var parts = [];
      if (hasOptNum(tc.testBudget)) parts.push('总预算 ' + fmtCurrency(tc.testBudget, tc.budgetCurrency));
      if (hasOptNum(tc.dailyBudget)) parts.push('日预算 ' + fmtCurrency(tc.dailyBudget, tc.budgetCurrency));
      if (hasOptNum(tc.testDays)) parts.push(tc.testDays + ' 天');
      rows.push({ k: '预算周期', v: parts.join(' · ') });
    }
    if (tc.bidStrategy) {
      rows.push({ k: '出价方式', v: BID_LABELS[tc.bidStrategy] || tc.bidStrategy });
    }
    var goals = [];
    if (hasOptNum(tc.targetCpa)) goals.push('CPA ≤ ' + fmtCurrency(tc.targetCpa, tc.budgetCurrency));
    if (hasOptNum(tc.targetRoas)) goals.push('ROAS ≥ ' + tc.targetRoas);
    if (hasOptNum(tc.targetCtr)) goals.push('CTR ≥ ' + tc.targetCtr + '%');
    if (goals.length) rows.push({ k: '考核目标', v: goals.join(' / ') });
    if (hasOptNum(tc.stopLossSpend)) rows.push({ k: '止损红线', v: '消耗 ' + fmtCurrency(tc.stopLossSpend, tc.budgetCurrency) });
    if (tc.targetAudience) rows.push({ k: '目标受众', v: tc.targetAudience });
    if (tc.scaleRule) rows.push({ k: '放量规则', v: tc.scaleRule });
    if (!rows.length) return '';
    return '<div class="ptcr-brief-card">' +
      '<div class="ptcr-brief-hd">第二步测试参数参考</div>' +
      '<div class="ptcr-brief-rows">' +
        rows.map(function (r) {
          return '<div class="ptcr-brief-row"><span>' + esc(r.k) + '</span><b>' + esc(r.v) + '</b></div>';
        }).join('') +
      '</div>' +
    '</div>';
  }

  function getFilteredCreatives(cd) {
    var allCr = (cd && cd.creatives) || [];
    var kw = String((cd && cd.kw) || '').trim().toLowerCase();
    var stFilter = (cd && cd.statusFilter) || 'all';
    var typeFilter = (cd && cd.typeFilter) || 'all';
    return allCr.filter(function (c) {
      if (stFilter !== 'all' && c.status !== stFilter) return false;
      if (typeFilter !== 'all' && c.creativeType !== typeFilter) return false;
      if (kw) {
        var hay = [
          c.code, c.title, c.angle, c.hook, c.primaryCopy, c.headline, c.cta,
          c.visualDirection, CHANNEL_LABELS[c.targetChannel] || c.targetChannel
        ].join(' ').toLowerCase();
        if (hay.indexOf(kw) < 0) return false;
      }
      return true;
    });
  }

  function renderCreativeCardsHtml(cd, writable, visibleCr, allCr) {
    if (cd.loading) {
      return '<div class="ptcr-skeleton-list">' +
        '<div class="ptcr-skeleton-card"><div class="ptcr-sk-line w40"></div><div class="ptcr-sk-body"><div class="ptcr-sk-media"></div><div class="ptcr-sk-col"><div class="ptcr-sk-line w85"></div><div class="ptcr-sk-line w100"></div><div class="ptcr-sk-line w70"></div></div></div></div>' +
        '<div class="ptcr-skeleton-card"><div class="ptcr-sk-line w35"></div><div class="ptcr-sk-body"><div class="ptcr-sk-media"></div><div class="ptcr-sk-col"><div class="ptcr-sk-line w90"></div><div class="ptcr-sk-line w95"></div><div class="ptcr-sk-line w60"></div></div></div></div>' +
      '</div>';
    }
    if (!visibleCr.length) {
      var hasFilter = cd.statusFilter !== 'all' || cd.typeFilter !== 'all' || !!String(cd.kw || '').trim();
      if (allCr.length && hasFilter) {
        return '<div class="ptcr-empty">' +
          '<div class="ptcr-empty-ico">' + ico('search', 'lg') + '</div>' +
          '<div class="ptcr-empty-t">当前筛选条件下暂无匹配素材</div>' +
          '<p class="ptcr-empty-s">可尝试切换状态分组、形式或清空搜索关键词</p>' +
          '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-cr-clear-filter">重置筛选条件</button>' +
        '</div>';
      }
      return '<div class="ptcr-empty">' +
        '<div class="ptcr-empty-ico is-ai">' + ico('sparkles', 'lg') + '</div>' +
        '<div class="ptcr-empty-t">该商品创意库暂未生成素材</div>' +
        '<p class="ptcr-empty-s">在左侧确认适用渠道与创意方向，点击「AI 生成创意」按渠道标准素材规范生成完整 8 项素材字段，或切换至「手工新建」录入。</p>' +
        (writable
          ? '<button type="button" class="btn btn-primary btn-sm" data-act="pt-cr-ai-gen"' + (cd.generating ? ' disabled' : '') + '>' + ico('sparkles', 'sm') + (cd.generating ? ' AI 生成中…' : ' 立即生成测试创意') + '</button>'
          : '') +
      '</div>';
    }

    var specs = getSpecsMap();
    return '<div class="ptcr-feed">' +
      visibleCr.map(function (c) {
        var isEditing = cd.editingId === c.id;
        if (isEditing) {
          return '<div class="ptcr-card is-editing">' +
            '<div class="ptcr-edit-hd">' +
              '<div class="ptcr-edit-hl"><span class="ptcr-code tnum">' + esc(c.code) + '</span><strong>编辑测试素材</strong></div>' +
              '<button type="button" class="btn btn-ghost btn-xs" data-act="pt-cr-cancel-edit">取消编辑</button>' +
            '</div>' +
            '<div class="form-grid-3">' +
              '<div class="f-row"><label>创意名称 *</label><input class="inp" id="ptcr_e_title" value="' + esc(c.title) + '"></div>' +
              '<div class="f-row"><label>素材形式</label><select class="sel" id="ptcr_e_type">' +
                Object.keys(CREATIVE_TYPE_LABELS).map(function (k) { return '<option value="' + k + '"' + (c.creativeType === k ? ' selected' : '') + '>' + CREATIVE_TYPE_LABELS[k] + '</option>'; }).join('') +
              '</select></div>' +
              '<div class="f-row"><label>切入角度</label><input class="inp" id="ptcr_e_angle" value="' + esc(c.angle || '') + '"></div>' +
            '</div>' +
            '<div class="form-grid-3">' +
              '<div class="f-row"><label>适用渠道</label><select class="sel" id="ptcr_e_ch">' +
                CHANNEL_KEYS.map(function (k) { return '<option value="' + k + '"' + ((c.targetChannel || 'meta_fb') === k ? ' selected' : '') + '>' + CHANNEL_LABELS[k] + '</option>'; }).join('') +
              '</select></div>' +
              '<div class="f-row"><label>开场钩子 (Hook)</label><input class="inp" id="ptcr_e_hook" value="' + esc(c.hook || '') + '"></div>' +
              '<div class="f-row"><label>短标题 & CTA</label><div style="display:flex;gap:6px"><input class="inp" id="ptcr_e_headline" value="' + esc(c.headline || '') + '" style="flex:1"><input class="inp" id="ptcr_e_cta" value="' + esc(c.cta || '立即選購') + '" style="width:92px"></div></div>' +
            '</div>' +
            '<div class="f-row"><label>主文案或分镜脚本</label><textarea class="inp" id="ptcr_e_copy" rows="4">' + esc(c.primaryCopy || '') + '</textarea></div>' +
            '<div class="f-row"><label>视觉构图</label><textarea class="inp" id="ptcr_e_vis" rows="2">' + esc(c.visualDirection || '') + '</textarea></div>' +
            '<div class="form-grid-2">' +
              '<div class="f-row"><label>配图链接 (URL)</label><input class="inp" id="ptcr_e_img" value="' + esc(c.imageUrl || '') + '" placeholder="留空或输入图片 URL"></div>' +
              '<div class="f-row"><label>AI 生图 Prompt</label><input class="inp" id="ptcr_e_prompt" value="' + esc(c.imagePrompt || '') + '"></div>' +
            '</div>' +
            '<div class="ptcr-edit-ft">' +
              '<button type="button" class="btn btn-ghost btn-xs" data-act="pt-cr-cancel-edit">取消</button>' +
              '<button type="button" class="btn btn-primary btn-xs" data-act="pt-cr-save-edit" data-id="' + esc(c.id) + '">' + ico('save', 'sm') + ' 保存修改</button>' +
            '</div>' +
          '</div>';
        }

        var imgBusy = cd.imgBusyId === c.id;
        var stKey = CREATIVE_STATUS_META[c.status] ? c.status : 'draft';
        var stMeta = CREATIVE_STATUS_META[stKey];
        var chKey = c.targetChannel || 'meta_fb';
        var chSpec = specs[chKey] || DEFAULT_CHANNEL_SPECS[chKey] || DEFAULT_CHANNEL_SPECS.meta_fb;
        var primaryMax = (chSpec.copyRules && chSpec.copyRules.primaryMaxChars) || 125;
        var headlineMax = (chSpec.copyRules && chSpec.copyRules.headlineMaxChars) || 40;
        var copyLen = String(c.primaryCopy || '').trim().length;
        var headLen = String(c.headline || '').trim().length;
        var isScriptType = c.creativeType === 'short_video' || c.creativeType === 'carousel';

        var statusControl = writable
          ? '<select class="ptcr-status-sel is-' + esc(stKey) + '" data-pt-cr-status="' + esc(c.id) + '" title="切换素材状态">' +
              Object.keys(CREATIVE_STATUS_META).map(function (k) {
                return '<option value="' + k + '"' + (stKey === k ? ' selected' : '') + '>' + CREATIVE_STATUS_META[k].label + '</option>';
              }).join('') +
            '</select>'
          : '<span class="ptcr-status-badge is-' + esc(stKey) + '">' + esc(stMeta.label) + '</span>';

        var quickStatusBtn = '';
        if (writable) {
          if (stKey === 'draft' || stKey === 'rejected') {
            quickStatusBtn = '<button type="button" class="btn btn-primary btn-xs" data-act="pt-cr-quick-status" data-id="' + esc(c.id) + '" data-v="approved">' + ico('check', 'sm') + ' 采纳素材</button>';
          } else if (stKey === 'approved') {
            quickStatusBtn = '<button type="button" class="btn btn-subtle btn-xs ptcr-act-blue" data-act="pt-cr-quick-status" data-id="' + esc(c.id) + '" data-v="testing">设为投放中</button>';
          } else if (stKey === 'testing') {
            quickStatusBtn = '<button type="button" class="btn btn-subtle btn-xs ptcr-act-winner" data-act="pt-cr-quick-status" data-id="' + esc(c.id) + '" data-v="winner">' + ico('sparkles', 'sm') + ' 标记跑量爆款</button>';
          } else if (stKey === 'winner') {
            quickStatusBtn = '<span class="ptcr-winner-pill">' + ico('sparkles', 'sm') + ' 跑量爆款</span>';
          }
        }

        var metaParts = [
          '<span class="ptcr-meta-chip">' + esc(CREATIVE_TYPE_LABELS[c.creativeType] || c.creativeType) + '</span>',
          '<span class="ptcr-meta-chip">' + esc(CHANNEL_LABELS[chKey] || chKey) + '</span>'
        ];
        if (c.angle) metaParts.push('<span class="ptcr-meta-angle">角度：' + esc(c.angle) + '</span>');
        if (c.updatedAt) metaParts.push('<span class="ptcr-meta-time tnum">' + esc(fmtShortTime(c.updatedAt)) + '</span>');

        return '<article class="ptcr-card is-st-' + esc(stKey) + (stKey === 'rejected' ? ' is-off' : '') + '">' +
          '<div class="ptcr-card-hd">' +
            '<div class="ptcr-card-hl">' +
              '<span class="ptcr-code tnum">' + esc(c.code) + '</span>' +
              '<h4 class="ptcr-card-title">' + esc(c.title) + '</h4>' +
              '<span class="ptcr-src-pill ' + (c.source === 'ai' ? 'is-ai' : 'is-manual') + '">' + (c.source === 'ai' ? 'AI' : '手工') + '</span>' +
            '</div>' +
            '<div class="ptcr-card-hr">' + statusControl + '</div>' +
          '</div>' +
          '<div class="ptcr-card-meta">' + metaParts.join('<span class="ptcr-meta-dot" aria-hidden="true">·</span>') + '</div>' +
          '<div class="ptcr-card-body">' +
            '<div class="ptcr-media">' +
              (c.imageUrl
                ? '<div class="ptcr-media-frame">' +
                    '<img src="' + esc(c.imageUrl) + '" alt="素材配图" title="点击放大查看配图" data-act="zoom-look" data-url="' + esc(c.imageUrl) + '" data-key="' + esc(c.code) + '" data-title="素材配图预览">' +
                    '<span class="ptcr-media-zoom-pill">' + ico('eye', 'sm') + ' 点击放大</span>' +
                  '</div>' +
                  (writable
                    ? '<button type="button" class="ptcr-media-btn" data-act="pt-cr-gen-img" data-id="' + esc(c.id) + '"' + (imgBusy ? ' disabled' : '') + '>' + ico('sparkles', 'sm') + (imgBusy ? ' 生图中…' : ' 重新 AI 生图') + '</button>'
                    : '')
                : '<div class="ptcr-media-empty">' +
                    '<span class="ptcr-media-empty-ico">' + ico('sparkles', 'sm') + '</span>' +
                    '<span class="ptcr-media-empty-t">暂未生成配图</span>' +
                    (writable
                      ? '<button type="button" class="btn btn-ghost btn-xs" data-act="pt-cr-gen-img" data-id="' + esc(c.id) + '"' + (imgBusy ? ' disabled' : '') + '>' + ico('sparkles', 'sm') + (imgBusy ? ' 生图中…' : ' AI 生成配图') + '</button>'
                      : '') +
                  '</div>') +
            '</div>' +
            '<div class="ptcr-copy-col">' +
              (c.hook
                ? '<div class="ptcr-hook">' +
                    '<div class="ptcr-field-lbl is-hook">开场钩子 · HOOK</div>' +
                    '<div class="ptcr-hook-txt">' + esc(c.hook) + '</div>' +
                  '</div>'
                : '') +
              (c.primaryCopy
                ? '<div class="ptcr-script">' +
                    '<div class="ptcr-field-hd">' +
                      '<span class="ptcr-field-lbl">' + (isScriptType ? '分镜 / 轮播脚本' : '广告主文案') + '</span>' +
                      '<span class="ptcr-char-cnt tnum' + (!isScriptType && copyLen > primaryMax ? ' is-over' : '') + '">' +
                        copyLen + (isScriptType ? ' 字' : (' / ' + primaryMax + ' 字')) +
                      '</span>' +
                    '</div>' +
                    '<div class="ptcr-script-txt">' + esc(c.primaryCopy).replace(/\n/g, '<br>') + '</div>' +
                  '</div>'
                : '') +
              ((c.headline || c.cta)
                ? '<div class="ptcr-ad-bar">' +
                    '<div class="ptcr-ad-bar-l">' +
                      '<div class="ptcr-field-hd">' +
                        '<span class="ptcr-field-lbl">广告短标题</span>' +
                        (c.headline
                          ? '<span class="ptcr-char-cnt tnum' + (headLen > headlineMax ? ' is-over' : '') + '">' + headLen + ' / ' + headlineMax + ' 字</span>'
                          : '') +
                      '</div>' +
                      '<div class="ptcr-ad-headline">' + esc(c.headline || '—') + '</div>' +
                    '</div>' +
                    (c.cta ? '<span class="ptcr-ad-cta">' + esc(c.cta) + '</span>' : '') +
                  '</div>'
                : '') +
              ((c.visualDirection || c.channelSpecSnapshot)
                ? '<div class="ptcr-vis">' +
                    (c.visualDirection
                      ? '<div class="ptcr-vis-row"><b>视觉构图</b><span>' + esc(c.visualDirection) + '</span></div>'
                      : '') +
                    (c.channelSpecSnapshot
                      ? '<div class="ptcr-vis-spec" title="' + esc(c.channelSpecSnapshot) + '">渠道规范：' + esc(c.channelSpecSnapshot) + '</div>'
                      : '') +
                  '</div>'
                : '') +
            '</div>' +
          '</div>' +
          '<div class="ptcr-card-ft">' +
            '<div class="ptcr-card-ft-l">' +
              quickStatusBtn +
              '<button type="button" class="btn btn-ghost btn-xs" data-act="pt-cr-copy" data-id="' + esc(c.id) + '">' + ico('copy', 'sm') + ' 复制文案</button>' +
              (writable
                ? '<button type="button" class="btn btn-ghost btn-xs" data-act="pt-cr-edit" data-id="' + esc(c.id) + '">' + ico('edit', 'sm') + ' 编辑</button>'
                : '') +
            '</div>' +
            (writable
              ? '<div class="ptcr-card-ft-r">' +
                  '<button type="button" class="btn btn-subtle is-danger btn-xs" data-act="pt-cr-del" data-id="' + esc(c.id) + '">' + ico('trash', 'sm') + ' 删除</button>' +
                '</div>'
              : '') +
          '</div>' +
        '</article>';
      }).join('') +
    '</div>';
  }

  function refreshCreativeFeedOnly() {
    var cd = state.creativeDrawer;
    if (!cd) return;
    var zone = document.getElementById('ptcr_feed_zone');
    if (!zone) { renderCreativeDrawer(); return; }
    var allCr = cd.creatives || [];
    var visibleCr = getFilteredCreatives(cd);
    zone.innerHTML = renderCreativeCardsHtml(cd, canWrite(), visibleCr, allCr);
    var cntEl = document.getElementById('ptcr_filter_count');
    if (cntEl) cntEl.textContent = '显示 ' + visibleCr.length + ' / ' + allCr.length + ' 条';
  }

  function openCreativeDrawer(pid, itemId) {
    var productId = Number(pid);
    var found = itemId ? findItemById(itemId) : null;
    var initChannels = found ? itemChannels(found.item) : ['meta_fb'];
    state.creativeDrawer = {
      productId: productId,
      testItemId: itemId || '',
      product: found ? found.item.product : null,
      testContext: found ? {
        itemId: found.item.id,
        channel: initChannels[0],
        channels: initChannels,
        bidStrategy: found.item.bidStrategy || '',
        targetAudience: found.item.targetAudience || '',
        budgetCurrency: found.item.budgetCurrency || 'TWD',
        testBudget: found.item.testBudget,
        dailyBudget: found.item.dailyBudget,
        testDays: found.item.testDays,
        targetCpa: found.item.targetCpa,
        targetRoas: found.item.targetRoas,
        targetCtr: found.item.targetCtr,
        stopLossSpend: found.item.stopLossSpend,
        scaleRule: found.item.scaleRule || '',
        creativeCountPlan: found.item.creativeCountPlan
      } : {
        itemId: '',
        channel: 'meta_fb',
        channels: ['meta_fb']
      },
      creatives: [],
      loading: true,
      generating: false,
      imgBusyId: '',
      statusFilter: 'all',
      typeFilter: 'all',
      kw: '',
      sideTab: 'ai',
      specExpanded: false,
      editingId: '',
      genOpts: {
        count: 3,
        creativeType: 'mixed',
        channel: initChannels.length > 1 ? 'linked' : initChannels[0],
        instruction: '',
        withImage: false
      }
    };
    renderCreativeDrawer({ forceNew: true });

    if (!ctx.hasApi()) {
      ensureOfflineLoaded();
      state.creativeDrawer.loading = false;
      state.creativeDrawer.creatives = (state.offlineCreatives[productId] || []).slice();
      renderCreativeDrawer();
      return;
    }

    ctx.api.listProductCreatives(productId, itemId ? { testItemId: itemId } : undefined).then(function (res) {
      if (!state.creativeDrawer || state.creativeDrawer.productId !== productId) return;
      state.creativeDrawer.loading = false;
      if (res.channelSpecs) state.channelSpecs = res.channelSpecs;
      state.creativeDrawer.product = res.product || state.creativeDrawer.product;
      state.creativeDrawer.testContext = res.testContext || state.creativeDrawer.testContext;
      var linkedChs = (state.creativeDrawer.testContext && Array.isArray(state.creativeDrawer.testContext.channels) && state.creativeDrawer.testContext.channels.length)
        ? state.creativeDrawer.testContext.channels
        : ['meta_fb'];
      state.creativeDrawer.genOpts.channel = linkedChs.length > 1 ? 'linked' : linkedChs[0];
      state.creativeDrawer.creatives = Array.isArray(res.creatives) ? res.creatives : [];
      renderCreativeDrawer();
    }).catch(function (err) {
      if (!state.creativeDrawer) return;
      state.creativeDrawer.loading = false;
      renderCreativeDrawer();
      ctx.toast('加载创意库失败：' + ((err && err.message) || ''));
    });
  }

  function renderCreativeDrawer(opts) {
    var cd = state.creativeDrawer;
    if (!cd) return;
    if (!(opts && opts.skipSync)) syncCreativeGenOptsFromDom();

    var p = cd.product || { id: cd.productId, title: '商品 #' + cd.productId };
    var writable = canWrite();
    var allCr = cd.creatives || [];
    var visibleCr = getFilteredCreatives(cd);
    var linkedChs = (cd.testContext && Array.isArray(cd.testContext.channels) && cd.testContext.channels.length)
      ? cd.testContext.channels
      : ['meta_fb'];
    var activeSpecChs = resolveDrawerActiveChannels(cd);
    var defaultCh = linkedChs[0] || 'meta_fb';

    var countByStatus = { draft: 0, approved: 0, testing: 0, winner: 0, rejected: 0 };
    allCr.forEach(function (c) {
      var k = CREATIVE_STATUS_META[c.status] ? c.status : 'draft';
      countByStatus[k] = (countByStatus[k] || 0) + 1;
    });
    var readyCount = countByStatus.approved + countByStatus.testing + countByStatus.winner;

    // Collapsible live-linked channel spec card
    var specAccordionHtml = '<div class="ptcr-spec-acc' + (cd.specExpanded ? ' is-open' : '') + '">' +
      '<button type="button" class="ptcr-spec-acc-hd" data-act="pt-cr-toggle-spec" aria-expanded="' + (cd.specExpanded ? 'true' : 'false') + '">' +
        '<div class="ptcr-spec-acc-hl">' +
          '<span class="ptcr-spec-acc-t">渠道规范联动</span>' +
          '<span class="ptcr-spec-acc-ch" id="ptcr_spec_ch_lbl">' + esc(activeSpecChs.map(function (c) { return CHANNEL_LABELS[c] || c; }).join(' / ')) + '</span>' +
        '</div>' +
        '<span class="ptcr-spec-acc-toggle">' + (cd.specExpanded ? '收起' : '展开详情') + ico('chevronDown', 'sm') + '</span>' +
      '</button>' +
      '<div class="ptcr-spec-pills" id="ptcr_spec_pills">' + renderCreativeSpecQuickPills(activeSpecChs) + '</div>' +
      (cd.specExpanded
        ? '<div class="ptcr-spec-acc-bd" id="ptcr_linked_specs">' + renderChannelSpecsHtml(activeSpecChs, true) + '</div>'
        : '<div class="ptcr-spec-acc-bd is-hidden" id="ptcr_linked_specs"></div>') +
    '</div>';

    var briefHtml = renderCreativeTestBriefHtml(cd.testContext);

    // Left Control Panel (AI Generator / Manual Creation)
    var leftPanelHtml = '';
    if (writable) {
      var modeTabsHtml = '<div class="ptcr-mode-tabs">' +
        '<button type="button" class="ptcr-mode-tab' + (cd.sideTab !== 'manual' ? ' on' : '') + '" data-act="pt-cr-side-tab" data-v="ai">' + ico('sparkles', 'sm') + ' AI 生成创意</button>' +
        '<button type="button" class="ptcr-mode-tab' + (cd.sideTab === 'manual' ? ' on' : '') + '" data-act="pt-cr-side-tab" data-v="manual">' + ico('plus', 'sm') + ' 手工新建</button>' +
      '</div>';

      if (cd.sideTab === 'manual') {
        leftPanelHtml = modeTabsHtml +
          '<div class="ptcr-side-form">' +
            '<div class="ptcr-side-hint">按 8 项标准字段录入专属测试素材，保存后立即写入创意库。</div>' +
            '<div class="f-row"><label>创意名称 *</label><input class="inp" id="ptcr_m_title" placeholder="例如：显瘦痛点对比图"></div>' +
            '<div class="ptcr-side-row2">' +
              '<div class="f-row"><label>素材形式</label><select class="sel" id="ptcr_m_type">' +
                Object.keys(CREATIVE_TYPE_LABELS).map(function (k) { return '<option value="' + k + '">' + CREATIVE_TYPE_LABELS[k] + '</option>'; }).join('') +
              '</select></div>' +
              '<div class="f-row"><label>适用渠道</label><select class="sel" id="ptcr_m_ch">' +
                CHANNEL_KEYS.map(function (k) { return '<option value="' + k + '"' + (k === defaultCh ? ' selected' : '') + '>' + CHANNEL_LABELS[k] + '</option>'; }).join('') +
              '</select></div>' +
            '</div>' +
            '<div class="f-row"><label>切入角度</label><input class="inp" id="ptcr_m_angle" placeholder="痛点解决 / 场景穿搭 / 限时促销"></div>' +
            '<div class="f-row"><label>开场钩子 (Hook)</label><input class="inp" id="ptcr_m_hook" placeholder="前 3 秒或首屏抓人卖点"></div>' +
            '<div class="f-row"><label>主文案或分镜脚本</label><textarea class="inp" id="ptcr_m_copy" rows="4" placeholder="完整广告主文案或分镜/轮播脚本…"></textarea></div>' +
            '<div class="ptcr-side-row2">' +
              '<div class="f-row"><label>短标题</label><input class="inp" id="ptcr_m_headline" placeholder="广告短标题"></div>' +
              '<div class="f-row"><label>CTA 按钮</label><input class="inp" id="ptcr_m_cta" value="立即選購"></div>' +
            '</div>' +
            '<div class="f-row"><label>视觉构图</label><textarea class="inp" id="ptcr_m_vis" rows="2" placeholder="画幅比例、构图重点、安全区与光线建议…"></textarea></div>' +
            '<div class="f-row"><label>配图链接（选填）</label><input class="inp" id="ptcr_m_img" placeholder="留空可在保存后一键 AI 生图"></div>' +
            '<div class="ptcr-side-actions">' +
              '<button type="button" class="btn btn-ghost btn-sm" data-act="pt-cr-side-tab" data-v="ai">返回 AI 生成</button>' +
              '<button type="button" class="btn btn-primary btn-sm" style="flex:1" data-act="pt-cr-create-manual">' + ico('save', 'sm') + ' 保存到创意库</button>' +
            '</div>' +
          '</div>';
      } else {
        leftPanelHtml = modeTabsHtml +
          '<div class="ptcr-side-form">' +
            '<div class="f-row"><label>适用渠道规范</label><select class="sel" id="ptcr_gen_ch">' +
              (linkedChs.length > 1
                ? '<option value="linked"' + (cd.genOpts.channel === 'linked' ? ' selected' : '') + '>联动第二步全部渠道（' + esc(linkedChs.map(function (k) { return CHANNEL_LABELS[k]; }).join('+')) + '）</option>'
                : '') +
              CHANNEL_KEYS.map(function (k) {
                var isStep2 = linkedChs.indexOf(k) > -1;
                return '<option value="' + k + '"' + (cd.genOpts.channel === k ? ' selected' : '') + '>' + CHANNEL_LABELS[k] + (isStep2 ? '（第二步已选）' : '') + '</option>';
              }).join('') +
            '</select></div>' +
            '<div class="ptcr-side-row2">' +
              '<div class="f-row"><label>生成数量</label><select class="sel" id="ptcr_gen_cnt">' +
                [2, 3, 4, 5].map(function (n) { return '<option value="' + n + '"' + (cd.genOpts.count === n ? ' selected' : '') + '>' + n + ' 条素材</option>'; }).join('') +
              '</select></div>' +
              '<div class="f-row"><label>素材形式</label><select class="sel" id="ptcr_gen_type">' +
                '<option value="mixed"' + (cd.genOpts.creativeType === 'mixed' ? ' selected' : '') + '>综合多样</option>' +
                Object.keys(CREATIVE_TYPE_LABELS).map(function (k) {
                  return '<option value="' + k + '"' + (cd.genOpts.creativeType === k ? ' selected' : '') + '>' + CREATIVE_TYPE_LABELS[k] + '</option>';
                }).join('') +
              '</select></div>' +
            '</div>' +
            '<div class="f-row">' +
              '<label>卖点 / 风格补充（选填）</label>' +
              '<textarea class="inp" id="ptcr_gen_inst" rows="3" placeholder="输入希望突出的核心卖点、促销话术或画面风格…">' + esc(cd.genOpts.instruction || '') + '</textarea>' +
              '<div class="ptcr-quick-chips">' +
                CREATIVE_QUICK_PROMPTS.map(function (chip) {
                  return '<button type="button" class="ptcr-quick-chip" data-act="pt-cr-add-chip" data-v="' + esc(chip) + '">+ ' + esc(chip) + '</button>';
                }).join('') +
              '</div>' +
            '</div>' +
            '<label class="ptcr-img-opt' + (cd.genOpts.withImage ? ' is-on' : '') + '">' +
              '<input type="checkbox" id="ptcr_gen_img"' + (cd.genOpts.withImage ? ' checked' : '') + '>' +
              '<span class="ptcr-img-opt-txt"><b>同时 AI 生成配图</b><span>按所选渠道画幅自动生成视觉配图</span></span>' +
            '</label>' +
            '<button type="button" class="btn btn-primary ptcr-gen-btn" data-act="pt-cr-ai-gen"' + (cd.generating ? ' disabled' : '') + '>' +
              ico('sparkles', 'sm') + (cd.generating ? ' 正在按渠道规范生成中…' : ' AI 生成创意') +
            '</button>' +
          '</div>' +
          specAccordionHtml +
          briefHtml;
      }
    } else {
      leftPanelHtml = '<div class="ptcr-side-hint">当前为只读模式，可查看渠道素材规范并复制素材文案。</div>' +
        specAccordionHtml +
        briefHtml;
    }

    // Right Stage Toolbar (Status Filter + Search + Type Filter + Batch Copy)
    var statusTabsHtml = '<div class="ptcr-status-tabs">' +
      '<button type="button" class="ptcr-st-tab' + (cd.statusFilter === 'all' ? ' on' : '') + '" data-act="pt-cr-filter" data-v="all">全部 <span class="cnt tnum">' + allCr.length + '</span></button>' +
      Object.keys(CREATIVE_STATUS_META).map(function (k) {
        var cnt = countByStatus[k] || 0;
        return '<button type="button" class="ptcr-st-tab is-' + k + (cd.statusFilter === k ? ' on' : '') + '" data-act="pt-cr-filter" data-v="' + k + '">' +
          '<i class="ptcr-st-dot" aria-hidden="true"></i>' + CREATIVE_STATUS_META[k].label +
          ' <span class="cnt tnum">' + cnt + '</span>' +
        '</button>';
      }).join('') +
    '</div>';

    var filterBarHtml = '<div class="ptcr-filter-bar">' +
      '<div class="ptcr-search-wrap">' +
        ico('search', 'sm') +
        '<input class="ptcr-search-inp" id="ptcr_search_kw" value="' + esc(cd.kw || '') + '" placeholder="搜索编号、名称、钩子、文案或角度…">' +
      '</div>' +
      '<select class="sel ptcr-type-sel" id="ptcr_type_filter" title="按素材形式筛选">' +
        '<option value="all"' + (cd.typeFilter === 'all' ? ' selected' : '') + '>全部形式</option>' +
        Object.keys(CREATIVE_TYPE_LABELS).map(function (k) {
          return '<option value="' + k + '"' + (cd.typeFilter === k ? ' selected' : '') + '>' + CREATIVE_TYPE_LABELS[k] + '</option>';
        }).join('') +
      '</select>' +
      '<span class="ptcr-filter-count tnum" id="ptcr_filter_count">显示 ' + visibleCr.length + ' / ' + allCr.length + ' 条</span>' +
      (readyCount > 0
        ? '<button type="button" class="btn btn-ghost btn-xs" data-act="pt-cr-copy-approved" title="一键复制所有已采纳/投放中/爆款素材文案">' + ico('copy', 'sm') + ' 复制可用文案 (' + readyCount + ')</button>'
        : '') +
    '</div>';

    var genBannerHtml = cd.generating
      ? '<div class="ptcr-gen-banner">' + ico('sparkles', 'sm') + '<span>AI 正在严格按照所选渠道标准规范生成素材' + (cd.genOpts.withImage ? '并绘制配图' : '') + '，请稍候…</span></div>'
      : '';

    var cardsHtml = renderCreativeCardsHtml(cd, writable, visibleCr, allCr);

    var innerHtml = '<div class="ptcr-hd">' +
      '<div class="ptcr-hd-prod pp-clickable" data-act="preview-product" data-pid="' + cd.productId + '" title="点击预览商品详情">' +
        '<img src="' + esc(p.productImageUrl || '../image/placeholder.png') + '" alt="">' +
        '<div class="ptcr-hd-info">' +
          '<div class="ptcr-hd-line1">' +
            '<h3>' + esc(p.title || ('商品 #' + cd.productId)) + '</h3>' +
            '<span class="ptcr-code tnum">#' + cd.productId + '</span>' +
            '<span class="ptcr-hd-price tnum">NT$' + fmtInt(p.sellPrice || 0) + '</span>' +
            (p.grossMarginPct ? '<span class="ptcr-hd-margin tnum">毛利 ' + p.grossMarginPct + '%</span>' : '') +
          '</div>' +
          '<div class="ptcr-hd-line2">' +
            '<span>商品专属测试创意库</span>' +
            '<span class="ptcr-meta-dot">·</span>' +
            '<span>已选渠道：' + esc(linkedChs.map(function (c) { return CHANNEL_LABELS[c] || c; }).join(' / ')) + '</span>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="ptcr-hd-acts">' +
        '<button type="button" class="btn btn-ghost btn-xs" data-act="preview-product" data-pid="' + cd.productId + '">' + ico('eye', 'sm') + ' 商品详情</button>' +
        (cd.testItemId
          ? '<button type="button" class="btn btn-ghost btn-xs" data-act="pt-open-config" data-id="' + esc(cd.testItemId) + '">' + ico('sliders', 'sm') + ' 测试参数</button>'
          : '') +
        '<button type="button" class="btn btn-subtle btn-icon sm" data-act="close-modal" title="关闭 (Esc)">' + ico('x', 'sm') + '</button>' +
      '</div>' +
    '</div>' +
    '<div class="ptcr-workspace">' +
      '<aside class="ptcr-side">' + leftPanelHtml + '</aside>' +
      '<section class="ptcr-main">' +
        '<div class="ptcr-toolbar">' +
          statusTabsHtml +
          filterBarHtml +
        '</div>' +
        '<div class="ptcr-stage">' +
          genBannerHtml +
          '<div id="ptcr_feed_zone">' + cardsHtml + '</div>' +
        '</div>' +
      '</section>' +
    '</div>' +
    '<div class="drawer-ft ptcr-ft">' +
      '<div class="ptcr-ft-stats tnum">' +
        '<span>共 <b>' + allCr.length + '</b> 条素材</span>' +
        '<span class="ptcr-meta-dot">·</span>' +
        '<span>待审核 <b>' + countByStatus.draft + '</b></span>' +
        '<span class="ptcr-meta-dot">·</span>' +
        '<span>已采纳 <b>' + countByStatus.approved + '</b></span>' +
        '<span class="ptcr-meta-dot">·</span>' +
        '<span>投放中 <b>' + countByStatus.testing + '</b></span>' +
        '<span class="ptcr-meta-dot">·</span>' +
        '<span>跑量爆款 <b>' + countByStatus.winner + '</b></span>' +
      '</div>' +
      '<button type="button" class="btn btn-primary btn-sm" data-act="close-modal">完成</button>' +
    '</div>';

    var existingDrawer = !(opts && opts.forceNew)
      ? document.querySelector('#adm-modal .adm-drawer.is-studio[data-pt-studio-pid="' + cd.productId + '"]')
      : null;

    if (existingDrawer) {
      var prevSide = existingDrawer.querySelector('.ptcr-side');
      var prevMain = existingDrawer.querySelector('.ptcr-main');
      var sideScroll = prevSide ? prevSide.scrollTop : 0;
      var mainScroll = prevMain ? prevMain.scrollTop : 0;
      existingDrawer.innerHTML = innerHtml;
      var nextSide = existingDrawer.querySelector('.ptcr-side');
      var nextMain = existingDrawer.querySelector('.ptcr-main');
      if (nextSide) nextSide.scrollTop = sideScroll;
      if (nextMain) nextMain.scrollTop = (opts && opts.scrollMainTop) ? 0 : mainScroll;
    } else {
      ctx.openDrawer(innerHtml, { studio: true });
      var newDrawer = document.querySelector('#adm-modal .adm-drawer.is-studio');
      if (newDrawer) newDrawer.setAttribute('data-pt-studio-pid', String(cd.productId));
    }
  }

  function triggerAiGenerateCreatives() {
    var cd = state.creativeDrawer;
    if (!cd || cd.generating) return;
    syncCreativeGenOptsFromDom();
    cd.genOpts.instruction = String(cd.genOpts.instruction || '').trim();
    var targetChannels = resolveDrawerActiveChannels(cd);

    if (!ctx.hasApi()) {
      ensureOfflineLoaded();
      var p = cd.product || { id: cd.productId, title: '测试商品 #' + cd.productId, sellPrice: 680 };
      var arr = state.offlineCreatives[cd.productId] || [];
      var specs = getSpecsMap();
      var angles = ['痛点解决 / 显瘦百搭', '场景穿搭 / 一衣多穿', '细节质感 / 口碑种草', 'UGC 实穿开箱', '限时促销冲量'];
      var types = ['image_ad', 'short_video', 'carousel', 'ugc_review', 'image_ad'];
      for (var i = 0; i < cd.genOpts.count; i++) {
        var chKey = targetChannels[i % targetChannels.length] || 'meta_fb';
        var sp = specs[chKey] || DEFAULT_CHANNEL_SPECS.meta_fb;
        var cType = cd.genOpts.creativeType === 'mixed'
          ? (sp.recommendedTypes && sp.recommendedTypes.indexOf(types[i % types.length]) > -1 ? types[i % types.length] : (sp.recommendedTypes[0] || 'image_ad'))
          : cd.genOpts.creativeType;
        var ratioHint = (sp.aspectRatios && sp.aspectRatios[0]) || '1:1 (1080×1080)';
        arr.unshift({
          id: 'ptc_' + Date.now().toString(36) + '_' + i,
          productId: cd.productId,
          code: 'CR-' + (1001 + arr.length),
          title: angles[i % angles.length].split(' / ')[0] + ' · ' + String(p.title || '').slice(0, 12),
          creativeType: cType,
          angle: angles[i % angles.length],
          hook: '还在找实穿显瘦的宝藏单品？这件直接闭眼入！',
          primaryCopy: '聚焦「' + (p.title || '') + '」版型与高性价比（NT$' + fmtInt(p.sellPrice || 680) + '），' + (cd.genOpts.instruction || '现货快速出货，限时优惠立即选购！'),
          headline: (String(p.title || '').slice(0, 14) + ' · 限时特惠').slice(0, (sp.copyRules && sp.copyRules.headlineMaxChars) || 35),
          cta: (sp.ctaOptions && sp.ctaOptions[0]) || '立即選購',
          visualDirection: '【' + sp.label + ' · ' + ratioHint + '】' + (sp.visualSpec || '清晰自然光棚拍构图，保留商品真实廓形与细节。'),
          imagePrompt: 'Clean commercial fashion ad photo for ' + (p.title || 'product') + ', ' + sp.label + ' ' + ratioHint,
          imageUrl: cd.genOpts.withImage ? (p.productImageUrl || '') : '',
          targetChannel: chKey,
          channelSpecSnapshot: getChannelSpecSummary([chKey]),
          status: 'draft',
          source: 'ai',
          aiMode: 'rule',
          score: 86 - i,
          createdAt: nowStr(),
          updatedAt: nowStr()
        });
      }
      state.offlineCreatives[cd.productId] = arr;
      cd.creatives = arr.slice();
      cd.statusFilter = 'all';
      cd.typeFilter = 'all';
      cd.kw = '';
      recalcOfflineSummary();
      saveOfflineState();
      renderCreativeDrawer({ scrollMainTop: true, skipSync: true });
      ctx.render();
      ctx.toast('已按 ' + targetChannels.map(function (c) { return CHANNEL_LABELS[c] || c; }).join(' / ') + ' 素材规范生成 ' + cd.genOpts.count + ' 条素材');
      return;
    }

    cd.generating = true;
    renderCreativeDrawer({ skipSync: true });
    ctx.api.aiGenerateProductCreatives(cd.productId, Object.assign({}, cd.genOpts, {
      channels: targetChannels,
      testItemId: cd.testItemId
    })).then(function (res) {
      if (!state.creativeDrawer || state.creativeDrawer.productId !== cd.productId) return;
      state.creativeDrawer.generating = false;
      state.creativeDrawer.creatives = Array.isArray(res.creatives) ? res.creatives : state.creativeDrawer.creatives;
      state.creativeDrawer.statusFilter = 'all';
      state.creativeDrawer.typeFilter = 'all';
      state.creativeDrawer.kw = '';
      if (res.summary) state.summary = res.summary;
      renderCreativeDrawer({ scrollMainTop: true, skipSync: true });
      fetchSets({ silentRender: true }).then(function () { if (ctx.isProductTestNav()) ctx.render(); });
      var lbl = res.mode === 'live' ? 'AI 大模型已按渠道规范生成 ' : '已按渠道规范生成 ';
      ctx.toast(lbl + ((res.created && res.created.length) || 0) + ' 条素材' + (res.notice ? '（' + res.notice + '）' : ''));
    }).catch(function (err) {
      if (state.creativeDrawer) {
        state.creativeDrawer.generating = false;
        renderCreativeDrawer({ skipSync: true });
      }
      ctx.toast('AI 生成创意失败：' + ((err && err.message) || '未知错误'));
    });
  }

  function updateCreativeStatus(cid, nextCrSt) {
    if (!ctx.hasApi()) {
      var cd = state.creativeDrawer;
      if (cd) {
        (state.offlineCreatives[cd.productId] || []).forEach(function (c) {
          if (c.id === cid) { c.status = nextCrSt; c.updatedAt = nowStr(); }
        });
        cd.creatives = (state.offlineCreatives[cd.productId] || []).slice();
        recalcOfflineSummary(); saveOfflineState(); renderCreativeDrawer(); ctx.render();
      }
      ctx.toast('已更新状态为「' + ((CREATIVE_STATUS_META[nextCrSt] || {}).label || nextCrSt) + '」');
      return;
    }
    ctx.api.updateProductCreative(cid, { status: nextCrSt }).then(function (res) {
      if (state.creativeDrawer && res.creative) {
        state.creativeDrawer.creatives = state.creativeDrawer.creatives.map(function (c) { return c.id === cid ? res.creative : c; });
        if (res.summary) state.summary = res.summary;
        renderCreativeDrawer();
        fetchSets({ silentRender: true }).then(function () { if (ctx.isProductTestNav()) ctx.render(); });
      }
      ctx.toast('已更新状态为「' + ((CREATIVE_STATUS_META[nextCrSt] || {}).label || nextCrSt) + '」');
    }).catch(function (err) { ctx.toast('更新失败：' + ((err && err.message) || '')); });
  }

  /* ---------- 其他编辑弹窗（测试集编辑 / 批量配置渠道与参数） ---------- */
  function openEditSetModal(setId) {
    var s = state.sets.find(function (x) { return x.id === setId; });
    if (!s) return;
    ctx.openModal(
      '<div class="modal-hd"><h3>编辑测试集 · ' + esc(s.code) + '</h3><button type="button" class="btn btn-subtle btn-icon sm" data-act="close-modal">' + ico('x', 'sm') + '</button></div>' +
      '<div class="modal-bd"><div class="stack">' +
        '<div class="f-row"><label>测试集名称</label><input class="inp" id="pt_es_name" value="' + esc(s.name) + '"></div>' +
        '<div class="f-row"><label>状态</label><select class="sel" id="pt_es_status">' +
          Object.keys(SET_STATUS_META).map(function (k) { return '<option value="' + k + '"' + (s.status === k ? ' selected' : '') + '>' + SET_STATUS_META[k].label + '</option>'; }).join('') +
        '</select></div>' +
        '<div class="f-row"><label>测试集备注</label><textarea class="inp" id="pt_es_note" rows="3">' + esc(s.note || '') + '</textarea></div>' +
      '</div></div>' +
      '<div class="modal-ft">' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="close-modal">取消</button>' +
        '<button type="button" class="btn btn-primary btn-sm" data-act="pt-save-set" data-id="' + esc(s.id) + '">' + ico('save', 'sm') + ' 保存</button>' +
      '</div>'
    );
  }

  function openBulkConfigModal() {
    var ids = Object.keys(state.checked).filter(function (id) { return state.checked[id]; });
    if (!ids.length) return;
    ctx.openModal(
      '<div class="modal-hd"><h3>批量配置渠道与测试参数（已选 ' + ids.length + ' 款）</h3><button type="button" class="btn btn-subtle btn-icon sm" data-act="close-modal">' + ico('x', 'sm') + '</button></div>' +
      '<div class="modal-bd"><div class="stack">' +
        '<p class="pg-m">仅填写或勾选需要统一覆盖的项；留空字段将保持各商品原有设置不变。</p>' +
        '<div class="f-row"><label>统一覆盖投放渠道（不勾选则保持各自渠道）</label>' +
          '<div class="pt-ch-chk-grid">' +
            CHANNEL_KEYS.map(function (k) {
              return '<label class="pt-ch-chk-item"><input type="checkbox" data-ptbk-ch="' + k + '"><span>' + esc(CHANNEL_LABELS[k]) + '</span></label>';
            }).join('') +
          '</div>' +
        '</div>' +
        '<div class="form-grid-2">' +
          '<div class="f-row"><label>统一测试金额（选填）</label><input class="inp tnum" type="number" min="1" step="50" id="pt_bk_budget" placeholder="留空不修改"></div>' +
          '<div class="f-row"><label>统一测试周期天数（选填）</label><input class="inp tnum" type="number" min="1" max="365" step="1" id="pt_bk_days" placeholder="留空不修改"></div>' +
        '</div>' +
        '<div class="form-grid-2">' +
          '<div class="f-row"><label>统一出价（选填）</label><select class="sel" id="pt_bk_bid">' +
            '<option value="__keep__">保持各自出价</option>' +
            '<option value="">清空出价（留空）</option>' +
            Object.keys(BID_LABELS).map(function (k) { return '<option value="' + k + '">' + BID_LABELS[k] + '</option>'; }).join('') +
          '</select></div>' +
          '<div class="f-row"><label>统一测试状态（选填）</label><select class="sel" id="pt_bk_status">' +
            '<option value="">保持各自状态</option>' +
            Object.keys(ITEM_STATUS_META).map(function (k) { return '<option value="' + k + '">' + ITEM_STATUS_META[k].label + '</option>'; }).join('') +
          '</select></div>' +
        '</div>' +
      '</div></div>' +
      '<div class="modal-ft">' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="close-modal">取消</button>' +
        '<button type="button" class="btn btn-primary btn-sm" data-act="pt-submit-bulk-config">' + ico('save', 'sm') + ' 应用到已选 ' + ids.length + ' 款</button>' +
      '</div>'
    );
  }

  /* ---------- 事件桥接（click / change / input） ---------- */
  function handleClick(act, el) {
    if (!act || act.indexOf('pt-') !== 0) return false;
    var v = el.getAttribute('data-v');
    var id = el.getAttribute('data-id');
    var pid = el.getAttribute('data-pid');

    switch (act) {
      case 'pt-view-tab':
        state.viewTab = v === 'all' ? 'all' : 'sets';
        if (state.viewTab === 'sets') state.activeSetId = '';
        state.checked = {};
        ctx.render();
        return true;
      case 'pt-back-sets':
        state.viewTab = 'sets';
        state.activeSetId = '';
        state.checked = {};
        ctx.render();
        return true;
      case 'pt-display-mode':
        state.displayMode = v === 'table' ? 'table' : 'grid';
        ctx.render();
        return true;
      case 'pt-refresh':
        fetchSets({ silentRender: false });
        return true;
      case 'pt-select-set':
        state.viewTab = 'sets';
        state.activeSetId = id || '';
        state.checked = {};
        ctx.render();
        return true;
      case 'pt-open-ai':
        openAiCreateModal(v || 'new', id || '');
        return true;
      case 'pt-submit-ai':
        submitAiCreate(id || '');
        return true;
      case 'pt-open-manual':
        openManualPickerModal(v || 'new', id || '');
        return true;
      case 'pt-pick-search': {
        if (!state.picker) return true;
        var kwEl = document.getElementById('pt_pick_kw');
        var catEl = document.getElementById('pt_pick_cat');
        var nEl = document.getElementById('pt_man_name');
        if (kwEl) state.picker.kw = kwEl.value.trim();
        if (catEl) state.picker.cat = catEl.value;
        if (nEl) state.picker.name = nEl.value;
        loadPickerPage(1);
        return true;
      }
      case 'pt-pick-page':
        loadPickerPage(Number(v) || 1);
        return true;
      case 'pt-pick-select-page':
        if (state.picker) {
          syncPickerFormFields();
          (state.picker.items || []).forEach(function (p) {
            if (!state.picker.existingMap[p.id]) state.picker.selected[p.id] = true;
          });
          renderManualPickerModal();
        }
        return true;
      case 'pt-submit-manual':
        submitManualPicker();
        return true;
      case 'pt-edit-set':
        openEditSetModal(id);
        return true;
      case 'pt-save-set': {
        var name = ((document.getElementById('pt_es_name') || {}).value || '').trim();
        var status = (document.getElementById('pt_es_status') || {}).value;
        var note = ((document.getElementById('pt_es_note') || {}).value || '').trim();
        if (!name) { ctx.toast('请输入测试集名称'); return true; }
        if (!ctx.hasApi()) {
          var s = state.sets.find(function (x) { return x.id === id; });
          if (s) { s.name = name; s.status = status; s.note = note; s.updatedAt = nowStr(); }
          recalcOfflineSummary(); saveOfflineState(); ctx.closeModal(); ctx.render(); ctx.toast('已更新测试集');
          return true;
        }
        ctx.api.updateProductTestSet(id, { name: name, status: status, note: note }).then(function (res) {
          applyServerPayload(res, state.activeSetId ? id : '');
          ctx.closeModal();
          ctx.render();
          ctx.toast('测试集已更新');
        }).catch(function (err) { ctx.toast('更新失败：' + ((err && err.message) || '')); });
        return true;
      }
      case 'pt-del-set': {
        var target = state.sets.find(function (x) { return x.id === id; });
        if (!target) return true;
        ctx.openConfirm({
          title: '确认删除测试集？',
          desc: '将删除测试集「' + target.code + ' ' + target.name + '」及其待测列表（各商品已沉淀的创意库仍会保留）。',
          danger: true,
          confirmText: '确认删除',
          onConfirm: function () {
            if (!ctx.hasApi()) {
              state.sets = state.sets.filter(function (x) { return x.id !== id; });
              if (state.activeSetId === id) state.activeSetId = '';
              recalcOfflineSummary(); saveOfflineState(); ctx.render(); ctx.toast('已删除测试集');
              return;
            }
            ctx.api.deleteProductTestSet(id).then(function (res) {
              if (state.activeSetId === id) state.activeSetId = '';
              applyServerPayload(res);
              ctx.render();
              ctx.toast('已删除测试集');
            }).catch(function (err) { ctx.toast('删除失败：' + ((err && err.message) || '')); });
          }
        });
        return true;
      }
      case 'pt-open-config':
        openItemConfigDrawer(id);
        return true;
      case 'pt-save-config':
        saveItemConfig(id);
        return true;
      case 'pt-item-fill-smart':
        fillSmartReferenceIntoForm(id);
        return true;
      case 'pt-item-clear-params':
        clearConfigFormToDefaults();
        return true;
      case 'pt-del-item': {
        if (!ctx.hasApi()) {
          state.sets.forEach(function (s) { s.items = (s.items || []).filter(function (x) { return x.id !== id; }); });
          delete state.checked[id];
          recalcOfflineSummary(); saveOfflineState(); ctx.render(); ctx.toast('已从测试集移除');
          return true;
        }
        ctx.api.bulkDeleteProductTestItems([id]).then(function (res) {
          applyServerPayload(res);
          ctx.render();
          ctx.toast('已从测试集移除该商品');
        }).catch(function (err) { ctx.toast('移除失败：' + ((err && err.message) || '')); });
        return true;
      }
      case 'pt-bulk-status': {
        var ids = Object.keys(state.checked).filter(function (k) { return state.checked[k]; });
        if (!ids.length) return true;
        if (!ctx.hasApi()) {
          ids.forEach(function (iid) { var f = findItemById(iid); if (f) f.item.status = v; });
          recalcOfflineSummary(); saveOfflineState(); state.checked = {}; ctx.render(); ctx.toast('已批量更新状态');
          return true;
        }
        ctx.api.bulkUpdateProductTestItems({ ids: ids, status: v }).then(function (res) {
          applyServerPayload(res);
          state.checked = {};
          ctx.render();
          ctx.toast('已批量更新 ' + (res.updatedCount || ids.length) + ' 款商品状态');
        }).catch(function (err) { ctx.toast('批量操作失败：' + ((err && err.message) || '')); });
        return true;
      }
      case 'pt-bulk-clear-params': {
        var cIds = Object.keys(state.checked).filter(function (k) { return state.checked[k]; });
        if (!cIds.length) return true;
        if (!ctx.hasApi()) {
          cIds.forEach(function (iid) {
            var f = findItemById(iid);
            if (!f) return;
            Object.assign(f.item, {
              testBudget: null, dailyBudget: null, testDays: null,
              channel: 'meta_fb', channels: ['meta_fb'], bidStrategy: '',
              targetAudience: '', targetCpa: null, targetRoas: null, targetCtr: null,
              stopLossSpend: null, scaleRule: '', creativeCountPlan: null,
              hasConfiguredParams: false, isCustomized: false
            });
          });
          recalcOfflineSummary(); saveOfflineState(); state.checked = {}; ctx.render(); ctx.toast('已清空选填参数并恢复默认 Facebook 渠道');
          return true;
        }
        ctx.api.bulkUpdateProductTestItems({ ids: cIds, clearOptionalParams: true }).then(function (res) {
          applyServerPayload(res);
          state.checked = {};
          ctx.render();
          ctx.toast('已为 ' + (res.updatedCount || cIds.length) + ' 款商品清空选填参数');
        }).catch(function (err) { ctx.toast('操作失败：' + ((err && err.message) || '')); });
        return true;
      }
      case 'pt-open-bulk-config':
        openBulkConfigModal();
        return true;
      case 'pt-submit-bulk-config': {
        var bIds = Object.keys(state.checked).filter(function (k) { return state.checked[k]; });
        if (!bIds.length) return true;
        var patch = { ids: bIds };
        var bkChBoxes = document.querySelectorAll('input[data-ptbk-ch]:checked');
        var bkChs = [];
        for (var bi = 0; bi < bkChBoxes.length; bi++) bkChs.push(bkChBoxes[bi].getAttribute('data-ptbk-ch'));
        if (bkChs.length) {
          patch.channels = bkChs;
          patch.channel = bkChs[0];
        }
        var bVal = (document.getElementById('pt_bk_budget') || {}).value;
        var dVal = (document.getElementById('pt_bk_days') || {}).value;
        var bidVal = (document.getElementById('pt_bk_bid') || {}).value;
        var sVal = (document.getElementById('pt_bk_status') || {}).value;
        if (bVal) patch.testBudget = Number(bVal);
        if (dVal) patch.testDays = Number(dVal);
        if (bidVal !== '__keep__') patch.bidStrategy = bidVal;
        if (sVal) patch.status = sVal;
        if (Object.keys(patch).length <= 1) { ctx.toast('请至少填写或勾选一项需要批量调整的参数'); return true; }
        if (!ctx.hasApi()) {
          bIds.forEach(function (iid) {
            var f = findItemById(iid);
            if (!f) return;
            if (patch.channels) { f.item.channels = patch.channels.slice(); f.item.channel = patch.channels[0]; }
            if (patch.testBudget) f.item.testBudget = patch.testBudget;
            if (patch.testDays) f.item.testDays = patch.testDays;
            if (hasOptNum(f.item.testBudget) && hasOptNum(f.item.testDays)) {
              f.item.dailyBudget = Math.round(f.item.testBudget / Math.max(1, f.item.testDays));
            }
            if (patch.bidStrategy !== undefined) f.item.bidStrategy = patch.bidStrategy;
            if (patch.status) f.item.status = patch.status;
          });
          recalcOfflineSummary(); saveOfflineState(); state.checked = {}; ctx.closeModal(); ctx.render(); ctx.toast('批量配置已生效');
          return true;
        }
        ctx.api.bulkUpdateProductTestItems(patch).then(function (res) {
          applyServerPayload(res);
          state.checked = {};
          ctx.closeModal();
          ctx.render();
          ctx.toast('已批量更新 ' + (res.updatedCount || bIds.length) + ' 款商品测试参数');
        }).catch(function (err) { ctx.toast('批量更新失败：' + ((err && err.message) || '')); });
        return true;
      }
      case 'pt-bulk-del': {
        var dIds = Object.keys(state.checked).filter(function (k) { return state.checked[k]; });
        if (!dIds.length) return true;
        ctx.openConfirm({
          title: '批量移除 ' + dIds.length + ' 款测试商品？',
          desc: '仅从测试集中移除，不会删除商品库原商品及已保存的商品测试创意库。',
          danger: true,
          confirmText: '确认移除',
          onConfirm: function () {
            if (!ctx.hasApi()) {
              var rm = {}; dIds.forEach(function (x) { rm[x] = true; });
              state.sets.forEach(function (s) { s.items = (s.items || []).filter(function (x) { return !rm[x.id]; }); });
              state.checked = {}; recalcOfflineSummary(); saveOfflineState(); ctx.render(); ctx.toast('已批量移除');
              return;
            }
            ctx.api.bulkDeleteProductTestItems(dIds).then(function (res) {
              applyServerPayload(res);
              state.checked = {};
              ctx.render();
              ctx.toast('已批量移除 ' + dIds.length + ' 款商品');
            }).catch(function (err) { ctx.toast('批量移除失败：' + ((err && err.message) || '')); });
          }
        });
        return true;
      }
      /* ---------- 创意库抽屉事件 ---------- */
      case 'pt-open-creatives':
        openCreativeDrawer(pid, id || '');
        return true;
      case 'pt-cr-ai-gen':
        triggerAiGenerateCreatives();
        return true;
      case 'pt-cr-side-tab':
        if (state.creativeDrawer) {
          if (state.creativeDrawer.sideTab !== 'manual') syncCreativeGenOptsFromDom();
          state.creativeDrawer.sideTab = v === 'manual' ? 'manual' : 'ai';
          renderCreativeDrawer({ skipSync: true });
        }
        return true;
      case 'pt-cr-toggle-manual':
        if (state.creativeDrawer) {
          if (state.creativeDrawer.sideTab !== 'manual') syncCreativeGenOptsFromDom();
          state.creativeDrawer.sideTab = state.creativeDrawer.sideTab === 'manual' ? 'ai' : 'manual';
          renderCreativeDrawer({ skipSync: true });
        }
        return true;
      case 'pt-cr-toggle-spec':
        if (state.creativeDrawer) {
          state.creativeDrawer.specExpanded = !state.creativeDrawer.specExpanded;
          renderCreativeDrawer();
        }
        return true;
      case 'pt-cr-add-chip': {
        if (!state.creativeDrawer || !v) return true;
        var instEl = document.getElementById('ptcr_gen_inst');
        var cur = instEl ? instEl.value.trim() : String(state.creativeDrawer.genOpts.instruction || '').trim();
        if (cur.indexOf(v) < 0) {
          var next = cur ? (cur + '、' + v) : v;
          state.creativeDrawer.genOpts.instruction = next;
          if (instEl) { instEl.value = next; instEl.focus(); }
        } else if (instEl) {
          instEl.focus();
        }
        return true;
      }
      case 'pt-cr-clear-filter':
        if (state.creativeDrawer) {
          state.creativeDrawer.statusFilter = 'all';
          state.creativeDrawer.typeFilter = 'all';
          state.creativeDrawer.kw = '';
          renderCreativeDrawer();
        }
        return true;
      case 'pt-cr-copy-approved': {
        var cdA = state.creativeDrawer;
        if (!cdA || !ctx.copyText) return true;
        var ready = (cdA.creatives || []).filter(function (c) {
          return c.status === 'approved' || c.status === 'testing' || c.status === 'winner';
        });
        if (!ready.length) { ctx.toast('暂无已采纳、投放中或爆款素材'); return true; }
        var batchText = ready.map(function (hit) {
          var stLbl = (CREATIVE_STATUS_META[hit.status] || {}).label || hit.status;
          var chLbl = CHANNEL_LABELS[hit.targetChannel] || hit.targetChannel || 'Facebook';
          return [
            '=== ' + hit.code + ' · ' + (hit.title || '') + ' [' + stLbl + ' / ' + chLbl + '] ===',
            hit.hook ? ('【开场钩子】' + hit.hook) : '',
            hit.primaryCopy ? ('【主文案/脚本】\n' + hit.primaryCopy) : '',
            hit.headline ? ('【短标题】' + hit.headline) : '',
            hit.cta ? ('【CTA】' + hit.cta) : '',
            hit.visualDirection ? ('【视觉构图】' + hit.visualDirection) : ''
          ].filter(Boolean).join('\n');
        }).join('\n\n');
        ctx.copyText(batchText, ready.length + ' 条可用测试素材文案');
        return true;
      }
      case 'pt-cr-create-manual': {
        var cd = state.creativeDrawer;
        if (!cd) return true;
        var title = ((document.getElementById('ptcr_m_title') || {}).value || '').trim();
        if (!title) { ctx.toast('请输入创意名称'); return true; }
        var chSel = (document.getElementById('ptcr_m_ch') || {}).value || 'meta_fb';
        var body = {
          title: title,
          creativeType: (document.getElementById('ptcr_m_type') || {}).value || 'image_ad',
          angle: ((document.getElementById('ptcr_m_angle') || {}).value || '').trim(),
          hook: ((document.getElementById('ptcr_m_hook') || {}).value || '').trim(),
          headline: ((document.getElementById('ptcr_m_headline') || {}).value || '').trim(),
          cta: ((document.getElementById('ptcr_m_cta') || {}).value || '立即選購').trim(),
          primaryCopy: ((document.getElementById('ptcr_m_copy') || {}).value || '').trim(),
          visualDirection: ((document.getElementById('ptcr_m_vis') || {}).value || '').trim(),
          imageUrl: ((document.getElementById('ptcr_m_img') || {}).value || '').trim(),
          targetChannel: chSel,
          channelSpecSnapshot: getChannelSpecSummary([chSel]),
          testItemId: cd.testItemId || '',
          source: 'manual'
        };
        if (!ctx.hasApi()) {
          ensureOfflineLoaded();
          var list = state.offlineCreatives[cd.productId] || [];
          list.unshift(Object.assign({}, body, {
            id: 'ptc_' + Date.now().toString(36),
            productId: cd.productId,
            code: 'CR-' + (1001 + list.length),
            status: 'draft',
            score: 82,
            imagePrompt: '',
            createdAt: nowStr(),
            updatedAt: nowStr()
          }));
          state.offlineCreatives[cd.productId] = list;
          cd.creatives = list.slice();
          cd.sideTab = 'ai';
          cd.statusFilter = 'all';
          cd.typeFilter = 'all';
          cd.kw = '';
          recalcOfflineSummary(); saveOfflineState();
          renderCreativeDrawer({ scrollMainTop: true, skipSync: true }); ctx.render(); ctx.toast('已保存到该商品创意库');
          return true;
        }
        ctx.api.createProductCreative(cd.productId, body).then(function (res) {
          if (!state.creativeDrawer) return;
          state.creativeDrawer.creatives = res.creatives || state.creativeDrawer.creatives;
          state.creativeDrawer.sideTab = 'ai';
          state.creativeDrawer.statusFilter = 'all';
          state.creativeDrawer.typeFilter = 'all';
          state.creativeDrawer.kw = '';
          if (res.summary) state.summary = res.summary;
          renderCreativeDrawer({ scrollMainTop: true, skipSync: true });
          fetchSets({ silentRender: true }).then(function () { if (ctx.isProductTestNav()) ctx.render(); });
          ctx.toast('已新增手工素材');
        }).catch(function (err) { ctx.toast('新增失败：' + ((err && err.message) || '')); });
        return true;
      }
      case 'pt-cr-filter':
        if (state.creativeDrawer) {
          state.creativeDrawer.statusFilter = v || 'all';
          renderCreativeDrawer();
        }
        return true;
      case 'pt-cr-quick-status':
        if (id && v) updateCreativeStatus(id, v);
        return true;
      case 'pt-cr-edit':
        if (state.creativeDrawer) {
          state.creativeDrawer.editingId = id || '';
          renderCreativeDrawer();
        }
        return true;
      case 'pt-cr-cancel-edit':
        if (state.creativeDrawer) {
          state.creativeDrawer.editingId = '';
          renderCreativeDrawer();
        }
        return true;
      case 'pt-cr-save-edit': {
        var cdE = state.creativeDrawer;
        if (!cdE) return true;
        var editCh = (document.getElementById('ptcr_e_ch') || {}).value || 'meta_fb';
        var patchCr = {
          title: ((document.getElementById('ptcr_e_title') || {}).value || '').trim(),
          creativeType: (document.getElementById('ptcr_e_type') || {}).value,
          angle: ((document.getElementById('ptcr_e_angle') || {}).value || '').trim(),
          targetChannel: editCh,
          channelSpecSnapshot: getChannelSpecSummary([editCh]),
          hook: ((document.getElementById('ptcr_e_hook') || {}).value || '').trim(),
          headline: ((document.getElementById('ptcr_e_headline') || {}).value || '').trim(),
          cta: ((document.getElementById('ptcr_e_cta') || {}).value || '').trim(),
          primaryCopy: ((document.getElementById('ptcr_e_copy') || {}).value || '').trim(),
          visualDirection: ((document.getElementById('ptcr_e_vis') || {}).value || '').trim(),
          imageUrl: ((document.getElementById('ptcr_e_img') || {}).value || '').trim(),
          imagePrompt: ((document.getElementById('ptcr_e_prompt') || {}).value || '').trim()
        };
        if (!patchCr.title) { ctx.toast('创意名称不能为空'); return true; }
        if (!ctx.hasApi()) {
          var arrE = state.offlineCreatives[cdE.productId] || [];
          arrE.forEach(function (c) { if (c.id === id) Object.assign(c, patchCr, { updatedAt: nowStr() }); });
          cdE.creatives = arrE.slice();
          cdE.editingId = '';
          saveOfflineState();
          renderCreativeDrawer();
          ctx.toast('已更新素材');
          return true;
        }
        ctx.api.updateProductCreative(id, patchCr).then(function (res) {
          if (!state.creativeDrawer) return;
          state.creativeDrawer.creatives = state.creativeDrawer.creatives.map(function (c) { return c.id === id ? res.creative : c; });
          state.creativeDrawer.editingId = '';
          renderCreativeDrawer();
          ctx.toast('已保存素材修改');
        }).catch(function (err) { ctx.toast('保存失败：' + ((err && err.message) || '')); });
        return true;
      }
      case 'pt-cr-copy': {
        var cdC = state.creativeDrawer;
        var hit = cdC && (cdC.creatives || []).find(function (c) { return c.id === id; });
        if (hit && ctx.copyText) {
          var fullText = [
            hit.title ? ('【创意名称】' + hit.title) : '',
            hit.hook ? ('【开场钩子】' + hit.hook) : '',
            hit.primaryCopy ? ('【主文案/分镜脚本】\n' + hit.primaryCopy) : '',
            hit.headline ? ('【短标题】' + hit.headline) : '',
            hit.cta ? ('【CTA】' + hit.cta) : '',
            hit.visualDirection ? ('【视觉构图】' + hit.visualDirection) : ''
          ].filter(Boolean).join('\n');
          ctx.copyText(fullText, hit.code + ' 创意文案');
        }
        return true;
      }
      case 'pt-cr-gen-img': {
        var cdI = state.creativeDrawer;
        if (!cdI || cdI.imgBusyId) return true;
        if (!ctx.hasApi()) {
          ctx.toast('AI 生图需在服务端并配置 AI 中转站生图模型后使用');
          return true;
        }
        cdI.imgBusyId = id;
        renderCreativeDrawer();
        ctx.api.generateProductCreativeImage(id, {}).then(function (res) {
          if (!state.creativeDrawer) return;
          state.creativeDrawer.imgBusyId = '';
          if (res.creative) {
            state.creativeDrawer.creatives = state.creativeDrawer.creatives.map(function (c) { return c.id === id ? res.creative : c; });
          }
          renderCreativeDrawer();
          ctx.toast('已按渠道规范生成 AI 配图');
        }).catch(function (err) {
          if (state.creativeDrawer) {
            state.creativeDrawer.imgBusyId = '';
            renderCreativeDrawer();
          }
          ctx.toast('AI 生图失败：' + ((err && err.message) || '未知错误'));
        });
        return true;
      }
      case 'pt-cr-del': {
        var cdD = state.creativeDrawer;
        if (!cdD) return true;
        if (!ctx.hasApi()) {
          state.offlineCreatives[cdD.productId] = (state.offlineCreatives[cdD.productId] || []).filter(function (c) { return c.id !== id; });
          cdD.creatives = state.offlineCreatives[cdD.productId].slice();
          recalcOfflineSummary(); saveOfflineState();
          renderCreativeDrawer(); ctx.render(); ctx.toast('已删除素材');
          return true;
        }
        ctx.api.deleteProductCreative(id).then(function (res) {
          if (!state.creativeDrawer) return;
          state.creativeDrawer.creatives = state.creativeDrawer.creatives.filter(function (c) { return c.id !== id; });
          if (res.summary) state.summary = res.summary;
          renderCreativeDrawer();
          fetchSets({ silentRender: true }).then(function () { if (ctx.isProductTestNav()) ctx.render(); });
          ctx.toast('已删除素材');
        }).catch(function (err) { ctx.toast('删除失败：' + ((err && err.message) || '')); });
        return true;
      }
      default:
        return false;
    }
  }

  function handleChange(t) {
    if (!t) return false;
    if (t.id === 'pt_ai_strategy') {
      var desc = document.getElementById('pt_ai_strategy_desc');
      if (desc) desc.textContent = STRATEGY_DESCS[t.value] || '';
      return true;
    }
    if (t.id === 'pt_pick_cat' && state.picker) {
      state.picker.cat = t.value;
      var kwEl = document.getElementById('pt_pick_kw');
      if (kwEl) state.picker.kw = kwEl.value.trim();
      loadPickerPage(1);
      return true;
    }
    if (t.hasAttribute('data-pt-pick-pid') && state.picker) {
      syncPickerFormFields();
      var pid = Number(t.getAttribute('data-pt-pick-pid'));
      if (t.checked) state.picker.selected[pid] = true;
      else delete state.picker.selected[pid];
      renderManualPickerModal();
      return true;
    }
    if (t.hasAttribute('data-ptc-ch')) {
      if (t.parentElement) t.parentElement.classList.toggle('is-on', t.checked);
      refreshConfigChannelSpecsDom();
      return true;
    }
    if (t.hasAttribute('data-ptbk-ch')) {
      if (t.parentElement) t.parentElement.classList.toggle('is-on', t.checked);
      return true;
    }
    if (t.id === 'ptcr_gen_ch') {
      refreshCreativeSpecPanelDom();
      return true;
    }
    if (t.id === 'ptcr_gen_cnt' && state.creativeDrawer) {
      state.creativeDrawer.genOpts.count = Number(t.value) || 3;
      return true;
    }
    if (t.id === 'ptcr_gen_type' && state.creativeDrawer) {
      state.creativeDrawer.genOpts.creativeType = t.value || 'mixed';
      return true;
    }
    if (t.id === 'ptcr_gen_img' && state.creativeDrawer) {
      state.creativeDrawer.genOpts.withImage = !!t.checked;
      if (t.parentElement) t.parentElement.classList.toggle('is-on', !!t.checked);
      return true;
    }
    if (t.id === 'ptcr_type_filter' && state.creativeDrawer) {
      state.creativeDrawer.typeFilter = t.value || 'all';
      refreshCreativeFeedOnly();
      return true;
    }
    if (t.hasAttribute('data-pt-set-filter')) {
      var sk = t.getAttribute('data-pt-set-filter');
      state.setFilter[sk] = t.value;
      ctx.render();
      return true;
    }
    if (t.hasAttribute('data-pt-filter')) {
      var k = t.getAttribute('data-pt-filter');
      state.filter[k] = t.value;
      state.checked = {};
      ctx.render();
      return true;
    }
    if (t.hasAttribute('data-pt-chk-all')) {
      var items = getVisibleItems();
      if (t.checked) items.forEach(function (it) { state.checked[it.id] = true; });
      else state.checked = {};
      ctx.render();
      return true;
    }
    if (t.hasAttribute('data-pt-chk')) {
      var iid = t.getAttribute('data-pt-chk');
      if (t.checked) state.checked[iid] = true;
      else delete state.checked[iid];
      ctx.render();
      return true;
    }
    if (t.hasAttribute('data-pt-set-status')) {
      var sid = t.getAttribute('data-pt-set-status');
      var nextSt = t.value;
      if (!ctx.hasApi()) {
        var s = state.sets.find(function (x) { return x.id === sid; });
        if (s) { s.status = nextSt; s.updatedAt = nowStr(); }
        recalcOfflineSummary(); saveOfflineState(); ctx.render();
        return true;
      }
      ctx.api.updateProductTestSet(sid, { status: nextSt }).then(function (res) {
        applyServerPayload(res, state.activeSetId ? sid : '');
        ctx.render();
        ctx.toast('已更新测试集状态');
      }).catch(function (err) { ctx.toast('更新失败：' + ((err && err.message) || '')); });
      return true;
    }
    if (t.hasAttribute('data-pt-item-status')) {
      var itemId = t.getAttribute('data-pt-item-status');
      var nextItemSt = t.value;
      if (!ctx.hasApi()) {
        var f = findItemById(itemId);
        if (f) { f.item.status = nextItemSt; f.item.updatedAt = nowStr(); }
        recalcOfflineSummary(); saveOfflineState(); ctx.render();
        return true;
      }
      ctx.api.updateProductTestItem(itemId, { status: nextItemSt }).then(function (res) {
        applyServerPayload(res);
        ctx.render();
        ctx.toast('已更新测试状态');
      }).catch(function (err) { ctx.toast('更新失败：' + ((err && err.message) || '')); });
      return true;
    }
    if (t.hasAttribute('data-pt-cr-status')) {
      updateCreativeStatus(t.getAttribute('data-pt-cr-status'), t.value);
      return true;
    }
    return false;
  }

  function handleInput(t) {
    if (!t) return false;
    if (t.id === 'ptcr_search_kw' && state.creativeDrawer) {
      state.creativeDrawer.kw = t.value;
      refreshCreativeFeedOnly();
      return true;
    }
    if (t.id === 'ptcr_gen_inst' && state.creativeDrawer && state.creativeDrawer.genOpts) {
      state.creativeDrawer.genOpts.instruction = t.value;
      return true;
    }
    // 仅在相关数值均填写为正数时自动联动计算，保留选填留空行为
    if (t.id === 'ptc_budget' || t.id === 'ptc_days') {
      var bEl = document.getElementById('ptc_budget');
      var dEl = document.getElementById('ptc_days');
      var dyEl = document.getElementById('ptc_daily');
      if (bEl && dEl && dyEl && bEl.value.trim() && dEl.value.trim()) {
        var b = Number(bEl.value);
        var d = Number(dEl.value);
        if (Number.isFinite(b) && b > 0 && Number.isFinite(d) && d > 0) {
          dyEl.value = String(Math.max(1, Math.round(b / d)));
        }
      }
      return true;
    }
    if (t.id === 'ptc_daily') {
      var bEl2 = document.getElementById('ptc_budget');
      var dEl2 = document.getElementById('ptc_days');
      if (bEl2 && dEl2 && t.value.trim() && dEl2.value.trim()) {
        var dy = Number(t.value);
        var d2 = Number(dEl2.value);
        if (Number.isFinite(dy) && dy > 0 && Number.isFinite(d2) && d2 > 0) {
          bEl2.value = String(Math.round(dy * d2));
        }
      }
      return true;
    }
    return false;
  }

  function handleSearchInput(t, immediate) {
    if (!t) return false;
    if (t.id === 'pt_set_kw') {
      state.setFilter.kw = t.value;
      ctx.render();
      var inpS = document.getElementById('pt_set_kw');
      if (inpS) { inpS.focus(); try { inpS.setSelectionRange(inpS.value.length, inpS.value.length); } catch (e) {} }
      return true;
    }
    if (t.id === 'pt_kw') {
      state.filter.kw = t.value;
      ctx.render();
      var inp = document.getElementById('pt_kw');
      if (inp) { inp.focus(); try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) {} }
      return true;
    }
    if (t.id === 'pt_pick_kw' && state.picker) {
      state.picker.kw = t.value;
      if (immediate) loadPickerPage(1);
      return true;
    }
    return false;
  }

  function handleClearSearch(targetId) {
    if (targetId === 'pt_set_kw') {
      state.setFilter.kw = '';
      ctx.render();
      var inpS = document.getElementById('pt_set_kw');
      if (inpS) inpS.focus();
      return true;
    }
    if (targetId === 'pt_kw') {
      state.filter.kw = '';
      ctx.render();
      var inp = document.getElementById('pt_kw');
      if (inp) inp.focus();
      return true;
    }
    return false;
  }

  window.GG_PRODUCT_TEST = {
    init: init,
    setInitialSummary: setInitialSummary,
    getBadgeCount: getBadgeCount,
    fetchSets: fetchSets,
    renderTopLeft: renderTopLeft,
    renderTopRight: renderTopRight,
    renderView: renderView,
    handleClick: handleClick,
    handleChange: handleChange,
    handleInput: handleInput,
    handleSearchInput: handleSearchInput,
    handleClearSearch: handleClearSearch,
    openAiCreateModal: openAiCreateModal,
    openManualPickerModal: openManualPickerModal
  };
})();
