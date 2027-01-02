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
    image_ad: '单图',
    carousel: '轮播图',
    short_video: '视频',
    ugc_review: 'UGC 种草'
  };
  var GEN_TYPE_KEYS = ['image_ad', 'carousel', 'short_video'];
  var VIDEO_DURATION_PRESETS = [6, 10, 15, 30, 45];
  var VIDEO_PACING_OPTIONS = ['快节奏种草', '痛点反转', '实穿展示', '开箱实测'];
  var VIDEO_AUDIO_OPTIONS = ['繁中大字字幕 + 口播旁白', '纯繁中大字字幕 + BGM', '真人对镜原声 + 字幕'];
  var CREATIVE_STATUS_META = {
    draft: { label: '待确认', cls: 'tag-gray' },
    approved: { label: '可用', cls: 'tag-ok' },
    rejected: { label: '淘汰', cls: 'tag-danger' }
  };
  var PERF_TIER_META = {
    preferred: { label: '优选备投', cls: 'tag-blue' },
    hero: { label: '主推优选', cls: 'tag-purple' }
  };
  function normalizeCreativeStatus(st) {
    if (st === 'approved' || st === 'testing' || st === 'winner') return 'approved';
    if (st === 'rejected') return 'rejected';
    return 'draft';
  }

  var state = {
    viewTab: 'sets', // 'sets' | 'all'
    activeSetId: '',
    expandedSets: {}, // setId -> true（点击测试集原地展开平铺产品图）
    setItemFilters: {}, // setId -> { status, channel }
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
    adPreview: null,
    pendingTopConfirm: null,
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
      selectionReason: '毛利空间稳健 · 主力客单价带 · 现货充足',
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

    var validSetIds = {};
    state.sets.forEach(function (s) { validSetIds[s.id] = true; });
    Object.keys(state.expandedSets || {}).forEach(function (sid) {
      if (!validSetIds[sid]) delete state.expandedSets[sid];
    });
    if (preferSetId && validSetIds[preferSetId]) {
      state.activeSetId = preferSetId;
      state.expandedSets[preferSetId] = true;
    } else if (state.activeSetId && !validSetIds[state.activeSetId]) {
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

  function getSetItemFilter(setId) {
    if (!state.setItemFilters) state.setItemFilters = {};
    if (!state.setItemFilters[setId]) state.setItemFilters[setId] = { status: 'all', channel: 'all' };
    return state.setItemFilters[setId];
  }

  function getSetFilteredItems(setObj) {
    if (!setObj) return [];
    var f = getSetItemFilter(setObj.id);
    var raw = setObj.items || [];
    return raw.filter(function (it) {
      if (f.status !== 'all' && it.status !== f.status) return false;
      var chs = itemChannels(it);
      if (f.channel !== 'all' && chs.indexOf(f.channel) < 0) return false;
      return true;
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
    var confirmedTotal = Number(s.approvedCreativeCount) || 0;
    return '<div class="kpi-strip">' +
      '<div class="kpi-cell">' +
        '<div class="k-lbl">测试集数量</div>' +
        '<div class="k-val tnum">' + fmtInt(s.setCount) + '</div>' +
        '<div class="k-sub tnum">测试中 ' + fmtInt(s.testingSetCount) + ' · 草稿 ' + fmtInt(s.draftSetCount) + '</div>' +
      '</div>' +
      '<div class="kpi-cell">' +
        '<div class="k-lbl">测试集商品总数</div>' +
        '<div class="k-val tnum">' + fmtInt(s.itemCount) + '</div>' +
        '<div class="k-sub tnum">待测 ' + fmtInt(s.pendingItemCount) + ' · 测试中 ' + fmtInt(s.testingItemCount) + ' · 通过 ' + fmtInt(s.passedItemCount) + '</div>' +
      '</div>' +
      '<div class="kpi-cell">' +
        '<div class="k-lbl">已生成候选素材</div>' +
        '<div class="k-val tnum">' + fmtInt(s.creativeCount) + '</div>' +
        '<div class="k-sub tnum">按渠道规范生成文案/钩子/脚本与可选配图</div>' +
      '</div>' +
      '<div class="kpi-cell">' +
        '<div class="k-lbl">已确认可用素材</div>' +
        '<div class="k-val tnum" style="color:var(--ok)">' + fmtInt(confirmedTotal) + '</div>' +
        '<div class="k-sub tnum">标为「可用」后，由人手动点击送入广告自动化流转</div>' +
      '</div>' +
    '</div>';
  }

  function renderBulkBarHtml(checkedCount, writable) {
    if (!writable || !checkedCount) return '';
    return '<div class="pt-bulk-bar">' +
      '<span class="tnum">已选中 <b>' + checkedCount + '</b> 款商品</span>' +
      '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-bulk-status" data-v="testing">设为测试中</button>' +
      '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-bulk-status" data-v="passed">标记通过</button>' +
      '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-bulk-status" data-v="paused">批量暂停</button>' +
      '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-open-bulk-config">' + ico('sliders', 'sm') + ' 批量配置渠道</button>' +
      '<button type="button" class="btn btn-subtle is-danger btn-xs" data-act="pt-bulk-del">' + ico('trash', 'sm') + ' 批量移除</button>' +
    '</div>';
  }

  /* ---------- 视图一：测试集列表（点击展开后原地平铺显示产品图） ---------- */
  function renderSetListView() {
    var sets = getFilteredSets();
    var writable = canWrite();
    var anyExpanded = sets.some(function (s) { return !!state.expandedSets[s.id]; });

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
        '<span class="pg-m tnum">共 ' + fmtInt(sets.length) + ' 个测试集 · 点击展开平铺产品图</span>' +
        (sets.length
          ? '<button type="button" class="btn btn-ghost btn-xs" data-act="pt-toggle-all-sets" data-v="' + (anyExpanded ? 'collapse' : 'expand') + '">' +
              ico(anyExpanded ? 'chevronDown' : 'chevronRight', 'sm') + (anyExpanded ? ' 全部收起' : ' 全部展开') +
            '</button>'
          : '') +
        '<div class="seg-group">' +
          '<button type="button" class="seg-btn' + (state.displayMode !== 'table' ? ' on' : '') + '" data-act="pt-display-mode" data-v="grid" title="产品图平铺">' + ico('grid', 'sm') + ' 平铺</button>' +
          '<button type="button" class="seg-btn' + (state.displayMode === 'table' ? ' on' : '') + '" data-act="pt-display-mode" data-v="table" title="紧凑列表">' + ico('list', 'sm') + ' 列表</button>' +
        '</div>' +
      '</div>' +
    '</div>';

    var body = sets.length
      ? '<div class="pt-acc-list">' +
          sets.map(function (s) {
            var isOpen = !!state.expandedSets[s.id];
            var srcMeta = SET_SOURCE_META[s.source] || SET_SOURCE_META.manual;
            var stMeta = SET_STATUS_META[s.status] || SET_STATUS_META.draft;
            var previews = Array.isArray(s.previewImages) && s.previewImages.length
              ? s.previewImages
              : (s.items || []).slice(0, 5).map(function (it) {
                  return { productId: it.productId, title: (it.product && it.product.title) || '', imageUrl: (it.product && it.product.productImageUrl) || '' };
                });
            var chList = Array.isArray(s.channelsSummary) && s.channelsSummary.length ? s.channelsSummary : ['meta_fb'];
            var extraCnt = Math.max(0, (s.itemCount || (s.items || []).length || 0) - previews.length);

            var expandedHtml = '';
            if (isOpen) {
              var sf = getSetItemFilter(s.id);
              var setItems = getSetFilteredItems(s);
              var setAllChecked = setItems.length > 0 && setItems.every(function (it) { return !!state.checked[it.id]; });
              var setCheckedCnt = setItems.filter(function (it) { return !!state.checked[it.id]; }).length;
              expandedHtml = '<div class="pt-acc-body">' +
                '<div class="pt-acc-subbar">' +
                  '<div class="pt-acc-subbar-l">' +
                    '<label class="pt-chk-line"><input type="checkbox"' + (setAllChecked ? ' checked' : '') + ' data-pt-set-chk-all="' + esc(s.id) + '"><span>全选本集</span></label>' +
                    '<select class="sel pt-acc-mini-sel" data-pt-set-item-filter="status" data-set-id="' + esc(s.id) + '">' +
                      '<option value="all"' + (sf.status === 'all' ? ' selected' : '') + '>全部商品状态</option>' +
                      Object.keys(ITEM_STATUS_META).map(function (k) {
                        return '<option value="' + k + '"' + (sf.status === k ? ' selected' : '') + '>' + ITEM_STATUS_META[k].label + '</option>';
                      }).join('') +
                    '</select>' +
                    '<select class="sel pt-acc-mini-sel" data-pt-set-item-filter="channel" data-set-id="' + esc(s.id) + '">' +
                      '<option value="all"' + (sf.channel === 'all' ? ' selected' : '') + '>全部渠道</option>' +
                      CHANNEL_KEYS.map(function (k) {
                        return '<option value="' + k + '"' + (sf.channel === k ? ' selected' : '') + '>' + CHANNEL_LABELS[k] + '</option>';
                      }).join('') +
                    '</select>' +
                    '<span class="pg-m tnum">显示 ' + fmtInt(setItems.length) + ' / ' + fmtInt((s.items || []).length) + ' 款</span>' +
                  '</div>' +
                  '<div class="pt-acc-subbar-r">' +
                    (writable
                      ? '<button type="button" class="btn btn-ghost btn-xs" data-act="pt-open-manual" data-v="append" data-id="' + esc(s.id) + '">' + ico('plus', 'sm') + ' 手动添加商品</button>' +
                        '<button type="button" class="btn btn-ghost btn-xs" data-act="pt-open-ai" data-v="append" data-id="' + esc(s.id) + '">' + ico('sparkles', 'sm') + ' AI 补充选品</button>'
                      : '') +
                  '</div>' +
                '</div>' +
                renderBulkBarHtml(setCheckedCnt, writable) +
                (setItems.length
                  ? (state.displayMode === 'table'
                      ? renderItemsTable(setItems, setAllChecked, writable)
                      : renderItemsTileGrid(setItems, writable))
                  : '<div class="pt-acc-empty">当前筛选条件下暂无待测商品，可切换筛选或点击上方添加商品。</div>') +
              '</div>';
            }

            return '<section class="pt-acc-card' + (isOpen ? ' is-open' : '') + '" data-pt-set-id="' + esc(s.id) + '">' +
              '<div class="pt-acc-hd">' +
                '<div class="pt-acc-hd-main pp-clickable" data-act="pt-toggle-set" data-id="' + esc(s.id) + '" title="' + (isOpen ? '点击收起测试集' : '点击展开平铺显示产品图') + '">' +
                  '<span class="pt-acc-caret" aria-hidden="true">' + ico('chevronRight', 'sm') + '</span>' +
                  '<div class="pt-acc-hd-info">' +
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
                '</div>' +
                (!isOpen
                  ? '<div class="pt-acc-thumbs pp-clickable" data-act="pt-toggle-set" data-id="' + esc(s.id) + '" title="点击展开平铺查看全部商品图">' +
                      (previews.length
                        ? previews.slice(0, 5).map(function (imgObj) {
                            return '<img src="' + esc(imgObj.imageUrl || '../image/placeholder.png') + '" alt="' + esc(imgObj.title || '') + '">';
                          }).join('') + (extraCnt > 0 ? '<span class="pt-set-thumb-more tnum">+' + extraCnt + '</span>' : '')
                        : '<span class="pg-m">暂无商品</span>') +
                    '</div>'
                  : '') +
                '<div class="pt-acc-stats pp-clickable" data-act="pt-toggle-set" data-id="' + esc(s.id) + '">' +
                  '<div class="pt-ch-tags">' +
                    chList.slice(0, 2).map(function (c) {
                      return '<span class="tag ' + (c === 'meta_fb' ? 'tag-blue' : 'tag-gray') + '">' + esc(CHANNEL_LABELS[c] || c) + '</span>';
                    }).join('') +
                    (chList.length > 2 ? '<span class="tag tag-gray">+' + (chList.length - 2) + '</span>' : '') +
                  '</div>' +
                  '<div class="pt-acc-stat-nums tnum">' +
                    '<span><b>' + fmtInt(s.itemCount || (s.items || []).length) + '</b> 款商品</span>' +
                    '<span class="pt-acc-sep">·</span>' +
                    '<span><b>' + fmtInt(s.creativeTotal || 0) + '</b> 条候选素材</span>' +
                    '<span class="pt-acc-sep">·</span>' +
                    '<span style="color:var(--ok)">可用 <b>' + fmtInt((s.items || []).reduce(function (sum, it) { return sum + Number((it.creativeStats && (it.creativeStats.confirmed != null ? it.creativeStats.confirmed : it.creativeStats.approved)) || 0); }, 0)) + '</b> 条</span>' +
                  '</div>' +
                '</div>' +
                '<div class="pt-acc-ops">' +
                  (writable
                    ? '<select class="sel pt-set-status-sel" data-pt-set-status="' + esc(s.id) + '" title="切换测试集状态">' +
                        Object.keys(SET_STATUS_META).map(function (k) {
                          return '<option value="' + k + '"' + (s.status === k ? ' selected' : '') + '>' + SET_STATUS_META[k].label + '</option>';
                        }).join('') +
                      '</select>'
                    : '<span class="tag ' + stMeta.cls + '">' + esc(stMeta.label) + '</span>') +
                  '<button type="button" class="btn ' + (isOpen ? 'btn-ghost' : 'btn-primary') + ' btn-xs" data-act="pt-toggle-set" data-id="' + esc(s.id) + '">' +
                    ico(isOpen ? 'chevronDown' : 'grid', 'sm') + (isOpen ? ' 收起' : ' 展开') +
                  '</button>' +
                  (writable
                    ? '<button type="button" class="btn btn-subtle btn-icon sm" data-act="pt-edit-set" data-id="' + esc(s.id) + '" title="编辑测试集">' + ico('edit', 'sm') + '</button>' +
                      '<button type="button" class="btn btn-subtle is-danger btn-icon sm" data-act="pt-del-set" data-id="' + esc(s.id) + '" title="删除测试集">' + ico('trash', 'sm') + '</button>'
                    : '') +
                '</div>' +
              '</div>' +
              expandedHtml +
            '</section>';
          }).join('') +
        '</div>'
      : '<div style="padding:36px 20px;text-align:center;color:var(--ink-3);font-size:13px">未查询到符合条件的测试集，请调整搜索关键词或筛选条件。</div>';

    return '<div class="pg-card pt-set-list-shell">' + toolbar + body + '</div>';
  }

  /* ---------- 判断是否已填写可选测试参数 & 清洗选品理由避免与售价/毛利/库存重复 ---------- */
  function hasConfiguredTestParams(it) {
    if (!it) return false;
    return Boolean(
      hasOptNum(it.testBudget) ||
      hasOptNum(it.dailyBudget) ||
      hasOptNum(it.testDays) ||
      (it.bidStrategy && BID_LABELS[it.bidStrategy]) ||
      hasOptNum(it.targetCpa) ||
      hasOptNum(it.targetRoas) ||
      hasOptNum(it.targetCtr) ||
      hasOptNum(it.stopLossSpend) ||
      String(it.targetAudience || '').trim() ||
      String(it.scaleRule || '').trim()
    );
  }

  function cleanSelectionReasonText(raw) {
    var s = String(raw || '').trim();
    if (!s) return '';
    var parts = s.split(/\s*[·|｜；;，,]+\s*/).map(function (seg) {
      return seg.trim();
    }).filter(function (seg) {
      if (!seg) return false;
      if (/^(预估)?毛利(率)?\s*\d+/i.test(seg)) return false;
      if (/^(现货|在售)?库存\s*\d+/i.test(seg)) return false;
      if (/^现货充足\s*[（(]?\d+\s*件[)）]?$/i.test(seg)) return false;
      if (/^售价\s*NT\$/i.test(seg)) return false;
      return true;
    });
    return parts.slice(0, 2).join(' · ');
  }

  /* ---------- 视图二主体：商品「产品图平铺」网格（默认） ---------- */
  function renderItemsTileGrid(items, writable) {
    return '<div class="pt-tile-grid">' +
      items.map(function (it) {
        var p = it.product || {};
        var isSel = !!state.checked[it.id];
        var cStat = it.creativeStats || { total: 0, confirmed: 0, approved: 0, inAdFlow: false, sentToAdFlowCount: 0 };
        var totalCr = Number(cStat.total) || 0;
        var confirmedCr = Number(cStat.confirmed != null ? cStat.confirmed : cStat.approved) || 0;
        var inAdFlow = Boolean(cStat.inAdFlow);
        var sentCnt = Number(cStat.sentToAdFlowCount) || 0;
        var chs = itemChannels(it);
        var hasParams = hasConfiguredTestParams(it);
        var cleanReason = cleanSelectionReasonText(it.selectionReason);
        var srcTag = it.selectionSource === 'ai'
          ? '<span class="pt-tile-src is-ai tnum">AI ' + (it.priorityScore || 75) + '</span>'
          : '<span class="pt-tile-src">手动</span>';

        var flowBadgeHtml = inAdFlow
          ? '<span class="pt-flow-pill is-sent tnum" title="' + esc('已送入广告流转 ' + sentCnt + ' 条' + (cStat.botReadyCount ? (' · 可供 Bot 取用 ' + cStat.botReadyCount + ' 条') : '')) + '">✓ 已送入流转' + (sentCnt > 0 ? (' ' + sentCnt + '条') : '') + '</span>'
          : '<span class="pt-flow-pill">未送入流转</span>';

        var sendBtnLabel = inAdFlow
          ? (confirmedCr > sentCnt ? ('送入新确认 (' + (confirmedCr - sentCnt) + ')') : '已送流转 · 查看')
          : (confirmedCr > 0 ? ('送入广告流转 (' + confirmedCr + ')') : '送入广告流转');
        var sendBtnCls = (!inAdFlow && confirmedCr > 0)
          ? 'btn btn-primary btn-xs pt-send-flow-btn'
          : (inAdFlow && confirmedCr > sentCnt
            ? 'btn btn-primary btn-xs pt-send-flow-btn'
            : 'btn btn-subtle btn-xs pt-send-flow-btn' + (inAdFlow ? ' is-sent' : ''));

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

            '<div class="pt-tile-econ tnum">' +
              (p.sellPrice ? '<b>NT$' + fmtInt(p.sellPrice) + '</b>' : '<span>未定价</span>') +
              (p.grossMarginPct ? '<span>毛利 ' + p.grossMarginPct + '%</span>' : '') +
              '<span>库存 ' + fmtInt(p.totalStock || 0) + '</span>' +
            '</div>' +

            '<div class="pt-ch-tags">' +
              chs.map(function (c) {
                return '<span class="tag ' + (c === 'meta_fb' ? 'tag-blue' : 'tag-gray') + '">' + esc(CHANNEL_LABELS[c] || c) + '</span>';
              }).join('') +
              (cleanReason ? '<span class="pt-tile-reason" title="' + esc(cleanReason) + '">' + esc(cleanReason) + '</span>' : '') +
            '</div>' +

            '<div class="pt-tile-cr-box">' +
              '<div class="pt-tile-cr-counts tnum">' +
                '<span>候选 <b>' + totalCr + '</b></span>' +
                '<span class="pt-cr-dot">·</span>' +
                '<span class="' + (confirmedCr > 0 ? 'is-ok' : '') + '">可用 <b>' + confirmedCr + '</b></span>' +
              '</div>' +
              flowBadgeHtml +
            '</div>' +

            '<div class="pt-tile-foot">' +
              '<div class="pt-tile-foot-top">' +
                '<button type="button" class="pt-cr-btn' + (totalCr > 0 ? ' has-data' : '') + '" style="flex:1;justify-content:center" data-act="pt-open-creatives" data-pid="' + it.productId + '" data-id="' + esc(it.id) + '">' +
                  ico('sparkles', 'sm') +
                  '<span>' + (totalCr > 0 ? '查看/确认素材' : '生成候选素材') + '</span>' +
                '</button>' +
                (writable && window.GG_AD_AUTOMATION
                  ? '<button type="button" class="' + sendBtnCls + '" style="flex:1;justify-content:center" data-act="pt-prod-send-adflow" data-pid="' + it.productId + '" data-id="' + esc(it.id) + '" title="' + (confirmedCr > 0 ? '将已确认可用的候选素材送入广告自动化流转' : '请先生成并确认可用素材后再送入流转') + '">' +
                      esc(sendBtnLabel) +
                    '</button>'
                  : '') +
              '</div>' +
              '<div class="pt-tile-foot-bot">' +
                '<button type="button" class="btn btn-ghost btn-xs" data-act="pt-open-config" data-id="' + esc(it.id) + '" title="设置投放渠道（决定候选素材比例与文案长度规范）">' +
                  ico('sliders', 'sm') + ' 投放渠道' +
                '</button>' +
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
        '<th>待测商品</th>' +
        '<th>投放渠道</th>' +
        '<th>候选素材与确认</th>' +
        '<th>广告流转状态</th>' +
        '<th style="width:100px">测试状态</th>' +
        '<th style="width:200px;text-align:right">操作</th>' +
      '</tr></thead>' +
      '<tbody>' +
        items.map(function (it) {
          var p = it.product || {};
          var isSel = !!state.checked[it.id];
          var cStat = it.creativeStats || { total: 0, confirmed: 0, approved: 0, inAdFlow: false, sentToAdFlowCount: 0 };
          var totalCr = Number(cStat.total) || 0;
          var confirmedCr = Number(cStat.confirmed != null ? cStat.confirmed : cStat.approved) || 0;
          var inAdFlow = Boolean(cStat.inAdFlow);
          var sentCnt = Number(cStat.sentToAdFlowCount) || 0;
          var chs = itemChannels(it);
          var cleanReason = cleanSelectionReasonText(it.selectionReason);
          var srcTag = it.selectionSource === 'ai'
            ? '<span class="tag tag-purple tnum">AI · ' + (it.priorityScore || 75) + '分</span>'
            : '<span class="tag tag-gray">手动</span>';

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
                  (p.grossMarginPct ? '<span>毛利 ' + p.grossMarginPct + '%</span>' : '') +
                  '<span>库存 ' + fmtInt(p.totalStock || 0) + '</span>' +
                '</div>' +
                '<div class="pt-prod-tags">' +
                  srcTag +
                  (state.viewTab === 'all' && it._setCode ? '<span class="tag tag-gray">' + esc(it._setCode) + '</span>' : '') +
                  (cleanReason ? '<span class="pt-reason" title="' + esc(cleanReason) + '">' + esc(cleanReason) + '</span>' : '') +
                '</div>' +
              '</div>' +
            '</div></td>' +
            '<td>' +
              '<div class="pt-ch-tags" style="margin-bottom:4px">' +
                chs.map(function (c) { return '<span class="tag ' + (c === 'meta_fb' ? 'tag-blue' : 'tag-gray') + '">' + esc(CHANNEL_LABELS[c] || c) + '</span>'; }).join('') +
              '</div>' +
              '<button type="button" class="btn btn-ghost btn-xs" data-act="pt-open-config" data-id="' + esc(it.id) + '">' + ico('sliders', 'sm') + ' 投放渠道</button>' +
            '</td>' +
            '<td class="tnum">' +
              '<div style="font-size:12.5px">候选 <b>' + totalCr + '</b> 条 · <span style="color:' + (confirmedCr > 0 ? 'var(--ok)' : 'var(--ink-3)') + '">可用 <b>' + confirmedCr + '</b> 条</span></div>' +
              '<button type="button" class="btn btn-ghost btn-xs" style="margin-top:4px" data-act="pt-open-creatives" data-pid="' + it.productId + '" data-id="' + esc(it.id) + '">' + ico('sparkles', 'sm') + (totalCr > 0 ? ' 查看/确认素材' : ' 生成候选素材') + '</button>' +
            '</td>' +
            '<td class="tnum">' +
              (inAdFlow
                ? '<span class="tag tag-ok">✓ 已送入流转' + (sentCnt > 0 ? (' (' + sentCnt + '条)') : '') + '</span>' +
                  (cStat.botReadyCount ? '<div class="pg-m" style="margin-top:3px">可供 Bot 取用 ' + cStat.botReadyCount + ' 条</div>' : '')
                : '<span class="tag tag-gray">未送入流转</span>') +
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
            '<td style="text-align:right"><div class="pg-ops" style="justify-content:flex-end">' +
              (writable && window.GG_AD_AUTOMATION
                ? '<button type="button" class="btn ' + ((!inAdFlow && confirmedCr > 0) ? 'btn-primary' : 'btn-subtle') + ' btn-xs" data-act="pt-prod-send-adflow" data-pid="' + it.productId + '" data-id="' + esc(it.id) + '">' +
                    (inAdFlow ? (confirmedCr > sentCnt ? '送入新确认' : '已送流转 · 查看') : ('送入广告流转' + (confirmedCr > 0 ? (' (' + confirmedCr + ')') : ''))) +
                  '</button>'
                : '') +
              '<button type="button" class="btn btn-subtle btn-icon sm" data-act="preview-product" data-pid="' + it.productId + '" title="预览详情">' + ico('eye', 'sm') + '</button>' +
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
          '<p>可由 AI 智能选品或手动勾选商品建立测试集，选定商品原图并按投放渠道规范逐条生成候选素材，由人确认可用后手动送入广告自动化流转。</p>' +
          (writableEmpty
            ? '<div class="pt-empty-acts">' +
                '<button type="button" class="btn btn-primary btn-sm" data-act="pt-open-ai" data-v="new">' + ico('sparkles', 'sm') + ' AI 智能选品建测试集</button>' +
                '<button type="button" class="btn btn-ghost btn-sm" data-act="pt-open-manual" data-v="new">' + ico('plus', 'sm') + ' 手动选择商品建测试集</button>' +
              '</div>'
            : '') +
        '</div>' +
      '</div>';
    }

    // 视图一：测试集列表（点击任意测试集原地展开，平铺显示产品图）
    if (state.viewTab !== 'all') {
      return '<div class="stack">' +
        errHtml +
        renderKpis() +
        renderSetListView() +
      '</div>';
    }

    // 视图二：「全部待测商品」跨集平铺/列表视图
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

    var bulkBar = renderBulkBarHtml(checkedIds.length, writable);

    var itemsBody = items.length
      ? (state.displayMode === 'table' ? renderItemsTable(items, allChecked, writable) : renderItemsTileGrid(items, writable))
      : '<div style="padding:36px 20px;text-align:center;color:var(--ink-3);font-size:13px">当前条件下暂无待测商品，可点击上方按钮建立测试集或添加商品。</div>';

    return '<div class="stack">' +
      errHtml +
      renderKpis() +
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
        '<p class="pg-m" style="margin-top:2px">按策略、数量、类目与关键词从商品库筛选待测商品；默认勾选 Facebook 渠道（渠道决定候选素材规范）</p>' +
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
      '<span class="pg-m" style="margin-right:auto">建集后默认勾选 Facebook 渠道；预算、出价与止损放量规则在广告流转配置</span>' +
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
      state.expandedSets[setObj.id] = true;
      recalcOfflineSummary();
      saveOfflineState();
      ctx.closeModal();
      ctx.render();
      ctx.toast('已筛选 ' + allLocal.length + ' 款商品并展开产品图平铺视图');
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
        '<p class="pg-m" style="margin-top:2px">勾选商品即可加入测试集（默认勾选 Facebook 渠道；点击商品可预览详情）</p>' +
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
          aiSummary: '手动建集加入 ' + pids.length + ' 款商品，默认勾选 Facebook 渠道。',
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
      state.expandedSets[setObj.id] = true;
      state.picker = null;
      recalcOfflineSummary();
      saveOfflineState();
      ctx.closeModal();
      ctx.render();
      ctx.toast('已加入 ' + pids.length + ' 款商品（默认 Facebook 渠道）');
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
    var chs = itemChannels(it);
    var writable = canWrite();

    var html = '<div class="drawer-hd">' +
      '<div>' +
        '<h3>投放渠道设置</h3>' +
        '<p class="pg-m" style="margin-top:2px">渠道决定候选素材画幅比例与文案长度规范（默认勾选 Facebook，支持多选）</p>' +
      '</div>' +
      '<button type="button" class="btn btn-subtle btn-icon sm" data-act="close-modal">' + ico('x', 'sm') + '</button>' +
    '</div>' +
    '<div class="drawer-bd">' +
      '<div class="stack">' +
        '<div class="pt-drawer-prod pp-clickable" data-act="preview-product" data-pid="' + it.productId + '" title="点击预览商品详情">' +
          '<img src="' + esc(p.productImageUrl || '../image/placeholder.png') + '" alt="">' +
          '<div class="pt-drawer-prod-info">' +
            '<div class="pt-drawer-prod-t">' + esc(p.title || ('商品 #' + it.productId)) + '</div>' +
            '<div class="pt-drawer-prod-s tnum">#' + it.productId + ' · ' + esc(p.catText || '') + ' · 售价 NT$' + fmtInt(p.sellPrice) + ' · 毛利率 ' + (p.grossMarginPct || 0) + '% · 库存 ' + fmtInt(p.totalStock) + '</div>' +
          '</div>' +
          '<span class="pt-drawer-prod-act">' + ico('eye', 'sm') + ' 查看详情</span>' +
        '</div>' +

        '<div class="pt-sec-title">投放渠道（默认勾选 Facebook，支持多选）</div>' +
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
            '<span>' + ico('sparkles', 'sm') + ' <b>已选渠道标准素材规范（自动联动至候选素材库）</b></span>' +
          '</div>' +
          '<div id="ptc_channel_specs_box">' + renderChannelSpecsHtml(chs, false) + '</div>' +
        '</div>' +

        '<div class="f-row"><label>备注（选填）</label><input class="inp" id="ptc_note" value="' + esc(it.note || '') + '" placeholder="记录商品卖点或做素材注意事项…"></div>' +

        '<div class="pg-m" style="padding:10px 12px;border-radius:8px;background:var(--bg-2);border:1px solid var(--border)">' +
          '分工说明：商品测试仅维护投放渠道（决定素材比例与文案长度）；预算、周期、出价与受众等投放预设在「广告自动化流转」配置并供 Bot 取用。' +
        '</div>' +
      '</div>' +
    '</div>' +
    '<div class="drawer-ft">' +
      '<button type="button" class="btn btn-subtle btn-sm" data-act="pt-open-creatives" data-pid="' + it.productId + '" data-id="' + esc(it.id) + '">' + ico('sparkles', 'sm') + ' 进入候选素材库</button>' +
      '<div style="display:flex;gap:8px">' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="close-modal">取消</button>' +
        (writable ? '<button type="button" class="btn btn-primary btn-sm" data-act="pt-save-config" data-id="' + esc(it.id) + '">' + ico('save', 'sm') + ' 保存渠道设置</button>' : '') +
      '</div>' +
    '</div>';

    ctx.openDrawer(html, { wide: true });
  }

  function fillSmartReferenceIntoForm() {}

  function clearConfigFormToDefaults() {
    var noteEl = document.getElementById('ptc_note');
    if (noteEl) noteEl.value = '';
    var boxes = document.querySelectorAll('input[data-ptc-ch]');
    for (var i = 0; i < boxes.length; i++) {
      var k = boxes[i].getAttribute('data-ptc-ch');
      boxes[i].checked = (k === 'meta_fb');
      if (boxes[i].parentElement) boxes[i].parentElement.classList.toggle('is-on', boxes[i].checked);
    }
    refreshConfigChannelSpecsDom();
    ctx.toast('已恢复默认勾选 Facebook（点击保存生效）');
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
      ctx.toast('已保存投放渠道设置');
      return;
    }

    ctx.api.updateProductTestItem(itemId, payload).then(function (res) {
      applyServerPayload(res);
      ctx.closeModal();
      ctx.render();
      ctx.toast('投放渠道与素材规范联动已保存');
    }).catch(function (err) {
      ctx.toast('保存失败：' + ((err && err.message) || ''));
    });
  }

  /* ---------- Drawer 2: 商品候选素材工作台（选原图 → 选渠道与单图/轮播/视频 → 单条生成 → 确认可用 → 人手动送入流转） ---------- */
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
    var m = s.match(/^\d{4}-(\d{2}-\d{2})\s+(\d{2}:\d{2})/);
    if (m) return m[1] + ' ' + m[2];
    return s;
  }

  var GEN_BASIS_META = {
    images_only: {
      key: 'images_only',
      label: '只取源头原图',
      shortLabel: '只取原图',
      desc: '仅依据左侧所选原图生成'
    },
    images_and_brief: {
      key: 'images_and_brief',
      label: '源头原图 + 卖点信息',
      shortLabel: '原图 + 卖点',
      desc: '结合所选原图与已确认卖点生成'
    },
    brief_only: {
      key: 'brief_only',
      label: '只取已确认卖点（不取原图）',
      shortLabel: '仅凭卖点',
      desc: '不取原图，纯按已确认卖点生成'
    }
  };
  var GEN_BASIS_KEYS = ['images_only', 'images_and_brief', 'brief_only'];

  function resolveDrawerChannel(cd) {
    var ch = (cd && cd.genOpts && cd.genOpts.channel) || '';
    if (CHANNEL_LABELS[ch]) return ch;
    var linked = (cd && cd.testContext && Array.isArray(cd.testContext.channels) && cd.testContext.channels.length)
      ? cd.testContext.channels[0]
      : 'meta_fb';
    return CHANNEL_LABELS[linked] ? linked : 'meta_fb';
  }

  function getDrawerOriginalImages(cd) {
    var p = (cd && cd.product) || {};
    if (Array.isArray(p.originalImages) && p.originalImages.length) return p.originalImages;
    if (p.productImageUrl) {
      return [{ index: 1, label: '原图 #1', tag: '主图', url: p.productImageUrl }];
    }
    return [];
  }

  function getDrawerSelectedSourceImages(cd) {
    var allImgs = getDrawerOriginalImages(cd);
    var map = (cd && cd.genOpts && cd.genOpts.selectedImageUrls) || {};
    return allImgs.filter(function (img) { return !!map[img.url]; });
  }

  function isBriefConfirmed(cd) {
    if (!cd || !cd.sellingBrief) return false;
    return cd.sellingBrief.status === 'confirmed' && !cd.briefDirty && String(cd.briefDraftText || '').trim().length >= 6;
  }

  function parseBriefLinesClient(text) {
    var out = [];
    function push(raw) {
      var s = String(raw || '')
        .replace(/^[\s\-•·●▪︎✔✅★☆\d.、)）]+/, '')
        .replace(/^【[^】]+】\s*/, '')
        .trim();
      if (!s || s.length < 3) return;
      if (out.indexOf(s) >= 0) return;
      out.push(s.slice(0, 120));
    }
    var str = String(text || '').trim();
    if (!str) return out;
    var spMatch = str.match(/【核心卖点】([\s\S]*?)(?=【|$)/);
    if (spMatch && spMatch[1]) {
      spMatch[1].split(/\r?\n/).forEach(push);
    }
    if (out.length < 4) {
      str.split(/\r?\n/).forEach(function (line) {
        if (/^【[^】]+】\s*$/.test(line.trim())) return;
        push(line);
      });
    }
    return out.slice(0, 12);
  }

  function syncCarouselDraftSlides(cd, opts) {
    if (!cd || !cd.genOpts) return [];
    var g = cd.genOpts;
    var count = Math.max(2, Math.min(10, Math.round(Number(g.carouselCount) || 4)));
    var basis = g.generationBasis || 'images_and_brief';
    var selImgs = basis === 'brief_only' ? [] : getDrawerSelectedSourceImages(cd);
    var briefPts = parseBriefLinesClient(cd.briefDraftText || (cd.sellingBrief && cd.sellingBrief.content) || '');
    var prev = Array.isArray(g.carouselSlides) ? g.carouselSlides : [];
    var forceRefillPoints = !!(opts && opts.forceRefillPoints);
    var next = [];
    for (var i = 0; i < count; i++) {
      var old = prev[i] || {};
      var chosenUrl = '';
      var chosenLbl = '';
      if (basis !== 'brief_only' && selImgs.length) {
        var keepOldImg = old.imageUrl && selImgs.some(function (x) { return x.url === old.imageUrl; });
        var targetImg = keepOldImg
          ? selImgs.find(function (x) { return x.url === old.imageUrl; })
          : selImgs[i % selImgs.length];
        chosenUrl = targetImg ? targetImg.url : '';
        chosenLbl = targetImg ? targetImg.label : '';
      }
      var spText = (!forceRefillPoints && old.sellingPoint !== undefined && old.sellingPoint !== '')
        ? old.sellingPoint
        : (basis === 'images_only' ? '' : (briefPts[i] || briefPts[i % Math.max(1, briefPts.length)] || ''));
      next.push({
        index: i + 1,
        imageUrl: chosenUrl,
        sourceImageLabel: chosenLbl,
        sellingPoint: spText
      });
    }
    g.carouselSlides = next;
    return next;
  }

  function buildFormatOptionsFromGenOpts(genOpts) {
    var g = genOpts || {};
    var cType = GEN_TYPE_KEYS.indexOf(g.creativeType) > -1 ? g.creativeType : 'image_ad';
    if (cType === 'carousel') {
      var cnt = Math.max(2, Math.min(10, Math.round(Number(g.carouselCount) || 4)));
      return {
        carouselCount: cnt,
        aspectRatio: g.carouselRatio || '1:1',
        slidePlan: String(g.carouselSlidePlan || '').trim()
      };
    }
    if (cType === 'short_video') {
      var dur = Math.max(5, Math.min(90, Math.round(Number(g.videoDuration) || 15)));
      return {
        durationSec: dur,
        aspectRatio: g.videoRatio || '9:16',
        first3sHook: String(g.videoFirst3s || '').trim(),
        pacing: g.videoPacing || '快节奏种草',
        audioStyle: g.videoAudio || '繁中大字字幕 + 口播旁白',
        sceneNote: String(g.videoSceneNote || '').trim()
      };
    }
    return {
      aspectRatio: g.singleRatio || '4:5',
      styleNote: String(g.singleStyle || '').trim()
    };
  }

  function formatCreativeSpecTag(c) {
    var fo = (c && c.formatOptions && typeof c.formatOptions === 'object') ? c.formatOptions : {};
    if (c.creativeType === 'carousel') {
      return '轮播 ' + (Number(fo.carouselCount) || 4) + ' 张' + (fo.aspectRatio ? (' · ' + fo.aspectRatio) : ' · 1:1');
    }
    if (c.creativeType === 'short_video') {
      var parts = ['视频 ' + (Number(fo.durationSec) || 15) + 's'];
      if (fo.aspectRatio) parts.push(fo.aspectRatio);
      if (fo.pacing) parts.push(fo.pacing);
      return parts.join(' · ');
    }
    return '单图' + (fo.aspectRatio ? (' · ' + fo.aspectRatio) : ' · 4:5');
  }

  function syncCreativeGenOptsFromDom() {
    var cd = state.creativeDrawer;
    if (!cd || !cd.genOpts) return;
    var g = cd.genOpts;
    var briefEl = document.getElementById('ptcr_brief_content');
    if (briefEl) cd.briefDraftText = briefEl.value;
    var hintEl = document.getElementById('ptcr_brief_hint');
    if (hintEl) cd.briefHint = hintEl.value;

    var chEl = document.getElementById('ptcr_gen_ch');
    var instEl = document.getElementById('ptcr_gen_inst');
    var imgEl = document.getElementById('ptcr_gen_img');
    var sRatioEl = document.getElementById('ptcr_gen_single_ratio');
    var sStyleEl = document.getElementById('ptcr_gen_single_style');
    var cCntEl = document.getElementById('ptcr_gen_car_cnt');
    var cRatioEl = document.getElementById('ptcr_gen_car_ratio');
    var vDurEl = document.getElementById('ptcr_gen_vid_dur');
    var vRatioEl = document.getElementById('ptcr_gen_vid_ratio');
    var vFirst3sEl = document.getElementById('ptcr_gen_vid_first3s');
    var vPacingEl = document.getElementById('ptcr_gen_vid_pacing');
    var vAudioEl = document.getElementById('ptcr_gen_vid_audio');
    var vSceneEl = document.getElementById('ptcr_gen_vid_scene');

    if (chEl && CHANNEL_LABELS[chEl.value]) g.channel = chEl.value;
    if (instEl) g.instruction = instEl.value;
    if (imgEl) g.withImage = !!imgEl.checked;
    if (sRatioEl) g.singleRatio = sRatioEl.value || '4:5';
    if (sStyleEl) g.singleStyle = sStyleEl.value;
    if (cCntEl) g.carouselCount = Math.max(2, Math.min(10, Math.round(Number(cCntEl.value) || 4)));
    if (cRatioEl) g.carouselRatio = cRatioEl.value || '1:1';
    if (vDurEl) g.videoDuration = Math.max(5, Math.min(90, Math.round(Number(vDurEl.value) || 15)));
    if (vRatioEl) g.videoRatio = vRatioEl.value || '9:16';
    if (vFirst3sEl) g.videoFirst3s = vFirst3sEl.value;
    if (vPacingEl) g.videoPacing = vPacingEl.value || '快节奏种草';
    if (vAudioEl) g.videoAudio = vAudioEl.value || '繁中大字字幕 + 口播旁白';
    if (vSceneEl) g.videoSceneNote = vSceneEl.value;

    // 同步轮播图逐张卖点编辑框
    var slideAreas = document.querySelectorAll('[data-ptcr-slide-sp]');
    if (slideAreas && slideAreas.length && Array.isArray(g.carouselSlides)) {
      for (var i = 0; i < slideAreas.length; i++) {
        var idx = Number(slideAreas[i].getAttribute('data-ptcr-slide-sp'));
        if (g.carouselSlides[idx]) g.carouselSlides[idx].sellingPoint = slideAreas[i].value;
      }
    }
    var slideImgSels = document.querySelectorAll('[data-ptcr-slide-img]');
    if (slideImgSels && slideImgSels.length && Array.isArray(g.carouselSlides)) {
      var selImgs = getDrawerSelectedSourceImages(cd);
      for (var j = 0; j < slideImgSels.length; j++) {
        var sIdx = Number(slideImgSels[j].getAttribute('data-ptcr-slide-img'));
        var u = slideImgSels[j].value || '';
        if (g.carouselSlides[sIdx]) {
          var foundImg = selImgs.find(function (x) { return x.url === u; });
          g.carouselSlides[sIdx].imageUrl = u;
          g.carouselSlides[sIdx].sourceImageLabel = foundImg ? foundImg.label : '';
        }
      }
    }
  }

  function renderCreativeSpecQuickPills(chKeys) {
    var specs = getSpecsMap();
    var keys = normalizeChannels(chKeys);
    var firstSp = specs[keys[0]] || DEFAULT_CHANNEL_SPECS[keys[0]] || DEFAULT_CHANNEL_SPECS.meta_fb;
    var primaryMax = (firstSp.copyRules && firstSp.copyRules.primaryMaxChars) || 125;
    var headlineMax = (firstSp.copyRules && firstSp.copyRules.headlineMaxChars) || 40;
    return '<span class="ptcr-spec-pill">单图 4:5 / 1:1 / 9:16</span>' +
      '<span class="ptcr-spec-pill">轮播 1:1 / 4:5 · 默认 4 张</span>' +
      '<span class="ptcr-spec-pill">视频 9:16 · 默认 15s</span>' +
      '<span class="ptcr-spec-pill tnum">正文 ≤ ' + primaryMax + '字</span>' +
      '<span class="ptcr-spec-pill tnum">标题 ≤ ' + headlineMax + '字</span>';
  }

  function refreshCreativeSpecPanelDom() {
    var cd = state.creativeDrawer;
    var chEl = document.getElementById('ptcr_gen_ch');
    if (!cd) return;
    if (chEl && CHANNEL_LABELS[chEl.value]) cd.genOpts.channel = chEl.value;
    var activeCh = resolveDrawerChannel(cd);
    var targetChs = [activeCh];
    var pillsEl = document.getElementById('ptcr_spec_pills');
    if (pillsEl) pillsEl.innerHTML = renderCreativeSpecQuickPills(targetChs);
    var chLblEl = document.getElementById('ptcr_spec_ch_lbl');
    if (chLblEl) chLblEl.textContent = CHANNEL_LABELS[activeCh] || activeCh;
    var box = document.getElementById('ptcr_linked_specs');
    if (box) box.innerHTML = renderChannelSpecsHtml(targetChs, true);
  }

  function parseCrCodeNum(code) {
    var m = String(code || '').match(/(\d+)/);
    return m ? Number(m[1]) : 999999;
  }

  function getFilteredCreatives(cd) {
    var allCr = ((cd && cd.creatives) || []).slice().sort(function (a, b) {
      var na = parseCrCodeNum(a && a.code);
      var nb = parseCrCodeNum(b && b.code);
      if (na !== nb) return na - nb;
      return String((a && a.code) || '').localeCompare(String((b && b.code) || ''));
    });
    var kw = String((cd && cd.kw) || '').trim().toLowerCase();
    var stFilter = (cd && cd.statusFilter) || 'all';
    var typeFilter = (cd && cd.typeFilter) || 'all';
    return allCr.filter(function (c) {
      var stKey = normalizeCreativeStatus(c && c.status);
      if (stFilter !== 'all' && stKey !== stFilter) return false;
      if (typeFilter !== 'all' && c.creativeType !== typeFilter) return false;
      if (kw) {
        var slideTxt = Array.isArray(c.carouselSlides)
          ? c.carouselSlides.map(function (s) { return (s.sellingPoint || '') + ' ' + (s.headline || ''); }).join(' ')
          : '';
        var hay = [
          c.code, c.title, c.angle, c.primaryCopy, c.headline, c.cta,
          c.visualDirection, slideTxt, CHANNEL_LABELS[c.targetChannel] || c.targetChannel
        ].join(' ').toLowerCase();
        if (hay.indexOf(kw) < 0) return false;
      }
      return true;
    });
  }

  function getCreativeCarouselSlides(c) {
    if (!c || c.creativeType !== 'carousel') return [];
    if (Array.isArray(c.carouselSlides) && c.carouselSlides.length) return c.carouselSlides;
    // 兼容历史轮播数据（如 CR-1016），自动按行解析以便把卖点展示在对应图片下方
    var fo = (c.formatOptions && typeof c.formatOptions === 'object') ? c.formatOptions : {};
    var cnt = Math.max(2, Math.min(10, Number(fo.carouselCount) || 4));
    var imgs = Array.isArray(c.sourceImages) ? c.sourceImages : [];
    var lines = String(c.primaryCopy || '').split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
    var out = [];
    for (var i = 0; i < cnt; i++) {
      var img = imgs.length ? imgs[i % imgs.length] : null;
      var txt = String(lines[i] || '').replace(/^【第\s*\d+\s*张[^】]*】\s*/, '').replace(/^\(依据[^)]+\)\s*/, '').trim();
      out.push({
        index: i + 1,
        imageUrl: img ? img.url : (c.imageUrl || ''),
        sourceImageLabel: img ? img.label : '',
        sellingPoint: txt || ('第 ' + (i + 1) + ' 张卖点'),
        headline: ''
      });
    }
    return out;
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
          '<div class="ptcr-empty-t">当前筛选条件下暂无匹配创意</div>' +
          '<p class="ptcr-empty-s">可尝试切换状态分组、形式或清空搜索关键词</p>' +
          '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-cr-clear-filter">重置筛选条件</button>' +
        '</div>';
      }
      var briefOk = isBriefConfirmed(cd);
      return '<div class="ptcr-empty">' +
        '<div class="ptcr-empty-ico is-ai">' + ico('sparkles', 'lg') + '</div>' +
        '<div class="ptcr-empty-t">该商品暂未生成广告创意</div>' +
        '<p class="ptcr-empty-s">' +
          (briefOk
            ? '卖点信息已确认，请在上方选择生成依据（只取原图 / 原图+卖点 / 只取卖点）及单图、轮播图或视频格式，点击生成。'
            : '请先在左侧选择原图（可选）并点击「AI 提炼卖点信息」，审阅编辑后点击「确认卖点信息」，再在此生成 Facebook 格式广告创意。') +
        '</p>' +
      '</div>';
    }

    var specs = getSpecsMap();
    return '<div class="ptcr-feed">' +
      visibleCr.map(function (c) {
        var isImageLike = c.creativeType === 'image_ad' || c.creativeType === 'carousel';
        var isEditing = cd.editingId === c.id;
        if (isEditing) {
          var eFo = (c.formatOptions && typeof c.formatOptions === 'object') ? c.formatOptions : {};
          var eSlides = c.creativeType === 'carousel' ? getCreativeCarouselSlides(c) : [];
          return '<div class="ptcr-card is-editing">' +
            '<div class="ptcr-edit-hd">' +
              '<div class="ptcr-edit-hl"><span class="ptcr-code tnum">' + esc(c.code) + '</span><strong>编辑广告创意</strong></div>' +
              '<button type="button" class="btn btn-ghost btn-xs" data-act="pt-cr-cancel-edit">取消编辑</button>' +
            '</div>' +
            '<div class="form-grid-3">' +
              '<div class="f-row"><label>创意名称 *</label><input class="inp" id="ptcr_e_title" value="' + esc(c.title) + '"></div>' +
              '<div class="f-row"><label>素材形式</label><select class="sel" id="ptcr_e_type">' +
                GEN_TYPE_KEYS.map(function (k) { return '<option value="' + k + '"' + (c.creativeType === k ? ' selected' : '') + '>' + CREATIVE_TYPE_LABELS[k] + '</option>'; }).join('') +
              '</select></div>' +
              '<div class="f-row"><label>切入角度</label><input class="inp" id="ptcr_e_angle" value="' + esc(c.angle || '') + '"></div>' +
            '</div>' +
            '<div class="form-grid-3">' +
              '<div class="f-row"><label>适用渠道</label><select class="sel" id="ptcr_e_ch">' +
                CHANNEL_KEYS.map(function (k) { return '<option value="' + k + '"' + ((c.targetChannel || 'meta_fb') === k ? ' selected' : '') + '>' + CHANNEL_LABELS[k] + '</option>'; }).join('') +
              '</select></div>' +
              (isImageLike
                ? '<div class="f-row"><label>短标题 (≤40字)</label><input class="inp" id="ptcr_e_headline" value="' + esc(c.headline || '') + '"></div>' +
                  '<div class="f-row"><label>CTA 按钮</label><input class="inp" id="ptcr_e_cta" value="' + esc(c.cta || '立即選購') + '"></div>'
                : '<div class="f-row"><label>前三秒呈现设定（选填）</label><input class="inp" id="ptcr_e_hook" value="' + esc(eFo.first3sHook || c.hook || '') + '" placeholder="选填：前 3 秒重点展示画面或文案"></div>' +
                  '<div class="f-row"><label>短标题 & CTA</label><div style="display:flex;gap:6px"><input class="inp" id="ptcr_e_headline" value="' + esc(c.headline || '') + '" style="flex:1"><input class="inp" id="ptcr_e_cta" value="' + esc(c.cta || '立即選購') + '" style="width:92px"></div></div>') +
            '</div>' +
            (c.creativeType === 'carousel'
              ? '<div class="form-grid-2">' +
                  '<div class="f-row"><label>轮播张数（默认 4 张）</label><input class="inp tnum" type="number" min="2" max="10" id="ptcr_e_car_cnt" value="' + esc(eFo.carouselCount || 4) + '"></div>' +
                  '<div class="f-row"><label>轮播画幅比例</label><select class="sel" id="ptcr_e_ratio"><option value="1:1"' + ((eFo.aspectRatio || '1:1') === '1:1' ? ' selected' : '') + '>1:1 方形</option><option value="4:5"' + (eFo.aspectRatio === '4:5' ? ' selected' : '') + '>4:5 竖版</option></select></div>' +
                '</div>' +
                '<div class="f-row"><label>每张图对应卖点（显示在对应图片下方）</label>' +
                  '<div class="ptcr-car-edit-grid">' +
                    eSlides.map(function (sl, sIdx) {
                      return '<div class="ptcr-car-edit-card">' +
                        '<div class="ptcr-car-edit-img">' +
                          (sl.imageUrl ? '<img src="' + esc(sl.imageUrl) + '" alt="">' : '<span class="ptcr-car-noimg">第 ' + (sIdx + 1) + ' 张</span>') +
                          '<span class="ptcr-car-idx tnum">第 ' + (sIdx + 1) + ' 张</span>' +
                        '</div>' +
                        '<textarea class="inp" rows="2" data-ptcr-e-slide="' + sIdx + '">' + esc(sl.sellingPoint || '') + '</textarea>' +
                      '</div>';
                    }).join('') +
                  '</div>' +
                '</div>'
              : (c.creativeType === 'short_video'
                ? '<div class="form-grid-3">' +
                    '<div class="f-row"><label>视频时长（秒）</label><input class="inp tnum" type="number" min="5" max="90" id="ptcr_e_vid_dur" value="' + esc(eFo.durationSec || 15) + '"></div>' +
                    '<div class="f-row"><label>视频画幅</label><select class="sel" id="ptcr_e_ratio">' +
                      ['9:16', '4:5', '1:1', '16:9'].map(function (r) { return '<option value="' + r + '"' + ((eFo.aspectRatio || '9:16') === r ? ' selected' : '') + '>' + r + '</option>'; }).join('') +
                    '</select></div>' +
                    '<div class="f-row"><label>节奏风格</label><input class="inp" id="ptcr_e_vid_pacing" value="' + esc(eFo.pacing || '快节奏种草') + '"></div>' +
                  '</div>'
                : '<div class="f-row"><label>单图画幅比例</label><select class="sel" id="ptcr_e_ratio">' +
                    ['4:5', '1:1', '9:16'].map(function (r) { return '<option value="' + r + '"' + ((eFo.aspectRatio || '4:5') === r ? ' selected' : '') + '>' + r + '</option>'; }).join('') +
                  '</select></div>')) +
            '<div class="f-row"><label>' + (c.creativeType === 'short_video' ? '视频脚本 / 分镜' : '广告正文（建议 ≤ 125 字）') + '</label><textarea class="inp" id="ptcr_e_copy" rows="4">' + esc(c.primaryCopy || '') + '</textarea></div>' +
            '<div class="f-row"><label>视觉构图 / 拍摄设定</label><textarea class="inp" id="ptcr_e_vis" rows="2">' + esc(c.visualDirection || '') + '</textarea></div>' +
            '<div class="form-grid-2">' +
              '<div class="f-row"><label>广告图片链接 (URL)</label><input class="inp" id="ptcr_e_img" value="' + esc(c.imageUrl || '') + '" placeholder="留空或输入图片 URL"></div>' +
              '<div class="f-row"><label>AI 生图 Prompt</label><input class="inp" id="ptcr_e_prompt" value="' + esc(c.imagePrompt || '') + '"></div>' +
            '</div>' +
            '<div class="ptcr-edit-ft">' +
              '<button type="button" class="btn btn-ghost btn-xs" data-act="pt-cr-cancel-edit">取消</button>' +
              '<button type="button" class="btn btn-primary btn-xs" data-act="pt-cr-save-edit" data-id="' + esc(c.id) + '">' + ico('save', 'sm') + ' 保存修改</button>' +
            '</div>' +
          '</div>';
        }

        var imgBusy = cd.imgBusyId === c.id;
        var stKey = normalizeCreativeStatus(c.status);
        var stMeta = CREATIVE_STATUS_META[stKey];
        var perfMeta = c.perfTier && PERF_TIER_META[c.perfTier] ? PERF_TIER_META[c.perfTier] : null;
        var chKey = c.targetChannel || 'meta_fb';
        var chSpec = specs[chKey] || DEFAULT_CHANNEL_SPECS[chKey] || DEFAULT_CHANNEL_SPECS.meta_fb;
        var primaryMax = (chSpec.copyRules && chSpec.copyRules.primaryMaxChars) || 125;
        var headlineMax = (chSpec.copyRules && chSpec.copyRules.headlineMaxChars) || 40;
        var copyLen = String(c.primaryCopy || '').trim().length;
        var headLen = String(c.headline || '').trim().length;
        var isVideoType = c.creativeType === 'short_video';
        var srcImgs = Array.isArray(c.sourceImages) ? c.sourceImages : [];
        var fo = (c.formatOptions && typeof c.formatOptions === 'object') ? c.formatOptions : {};
        var basisKey = c.generationBasis || (srcImgs.length ? 'images_and_brief' : 'brief_only');
        var basisLbl = (GEN_BASIS_META[basisKey] && GEN_BASIS_META[basisKey].shortLabel) || c.generationBasisLabel || '原图 + 卖点';

        var statusControl = writable
          ? '<select class="ptcr-status-sel is-' + esc(stKey) + '" data-pt-cr-status="' + esc(c.id) + '" title="切换素材状态（待确认 / 可用 / 淘汰；仅由人手动切换，不自动送入流转）">' +
              Object.keys(CREATIVE_STATUS_META).map(function (k) {
                return '<option value="' + k + '"' + (stKey === k ? ' selected' : '') + '>' + CREATIVE_STATUS_META[k].label + '</option>';
              }).join('') +
            '</select>'
          : '<span class="ptcr-status-badge is-' + esc(stKey) + '">' + esc(stMeta.label) + '</span>';

        var quickStatusBtn = '';
        if (writable) {
          if (stKey === 'draft' || stKey === 'rejected') {
            quickStatusBtn = '<button type="button" class="btn btn-primary btn-xs" data-act="pt-cr-quick-status" data-id="' + esc(c.id) + '" data-v="approved">' + ico('check', 'sm') + ' 确认可用</button>';
          } else if (stKey === 'approved') {
            quickStatusBtn = '<button type="button" class="btn btn-ghost btn-xs" data-act="pt-cr-quick-status" data-id="' + esc(c.id) + '" data-v="rejected">淘汰</button>';
          }
        }

        var sendOneBtn = '';
        if (writable && stKey === 'approved' && window.GG_AD_AUTOMATION) {
          if (c.inAdFlow) {
            sendOneBtn = '<button type="button" class="btn btn-subtle btn-xs" data-act="pt-cr-send-one" data-id="' + esc(c.id) + '" data-pid="' + c.productId + '" title="已送入广告自动化流转，点击前往查看">✓ 已送流转 · 查看</button>';
          } else {
            sendOneBtn = '<button type="button" class="btn btn-primary btn-xs" data-act="pt-cr-send-one" data-id="' + esc(c.id) + '" data-pid="' + c.productId + '" title="由人手动送入广告自动化流转">送入广告流转 →</button>';
          }
        }

        var metaParts = [
          '<span class="ptcr-meta-chip">' + esc(formatCreativeSpecTag(c)) + '</span>',
          '<span class="ptcr-meta-chip">' + esc(CHANNEL_LABELS[chKey] || chKey) + '</span>',
          '<span class="ptcr-meta-chip is-basis">依据：' + esc(basisLbl) + '</span>'
        ];
        if (c.angle) metaParts.push('<span class="ptcr-meta-angle">' + esc(c.angle) + '</span>');
        if (perfMeta) {
          metaParts.push('<span class="tag ' + perfMeta.cls + '">回传评级：' + esc(perfMeta.label) + '</span>');
        }
        if (c.inAdFlow) {
          metaParts.push('<span class="tag tag-ok">✓ 已送入流转' + (c.adMaterialPrepLabel ? (' · ' + esc(c.adMaterialPrepLabel)) : '') + (c.adMaterialBotFetchCount > 0 ? (' · Bot 已取 ' + c.adMaterialBotFetchCount + ' 次') : '') + '</span>');
        }
        if (c.updatedAt) metaParts.push('<span class="ptcr-meta-time tnum">' + esc(fmtShortTime(c.updatedAt)) + '</span>');

        var srcImgsHtml = '<div class="ptcr-src-imgs">' +
          '<span class="ptcr-src-imgs-lbl">生成依据：</span>' +
          '<span class="tag ' + (basisKey === 'brief_only' ? 'tag-blue' : 'tag-gray') + '">' + esc((GEN_BASIS_META[basisKey] && GEN_BASIS_META[basisKey].label) || basisLbl) + '</span>' +
          (srcImgs.length
            ? '<div class="ptcr-src-imgs-list">' +
                srcImgs.map(function (si) {
                  return '<button type="button" class="ptcr-src-img-chip" data-act="zoom-look" data-url="' + esc(si.url) + '" data-key="' + esc(si.label || '原图') + '" data-title="' + esc((si.label || '原图') + (si.tag ? (' · ' + si.tag) : '')) + '" title="点击放大查看依据原图">' +
                    '<img src="' + esc(si.url) + '" alt="' + esc(si.label || '原图') + '">' +
                    '<span class="tnum">' + esc(si.label || ('原图 #' + si.index)) + '</span>' +
                  '</button>';
                }).join('') +
              '</div>'
            : '<span class="pg-m">' + (basisKey === 'brief_only' ? '不取原图，纯凭已确认卖点生成' : '未记录具体原图') + '</span>') +
        '</div>';

        var videoSettingHtml = isVideoType
          ? '<div class="ptcr-vid-meta tnum">' +
              '<span>时长：<b>' + (Number(fo.durationSec) || 15) + ' 秒</b></span>' +
              '<span>画幅：<b>' + esc(fo.aspectRatio || '9:16') + '</b></span>' +
              (fo.pacing ? '<span>节奏：<b>' + esc(fo.pacing) + '</b></span>' : '') +
              (fo.audioStyle ? '<span>字幕/配音：<b>' + esc(fo.audioStyle) + '</b></span>' : '') +
            '</div>'
          : '';

        // 轮播图：卖点信息拆到每张图并直接展示在对应图片下方
        var carouselGridHtml = '';
        if (c.creativeType === 'carousel') {
          var slides = getCreativeCarouselSlides(c);
          carouselGridHtml = '<div class="ptcr-car-view">' +
            '<div class="ptcr-car-view-hd">轮播图逐张卖点（共 ' + slides.length + ' 张 · 卖点信息对应在每张图下方）</div>' +
            '<div class="ptcr-car-cards">' +
              slides.map(function (sl, sIdx) {
                var slImg = sl.imageUrl || (srcImgs[sIdx] && srcImgs[sIdx].url) || '';
                return '<div class="ptcr-car-slide-card">' +
                  '<div class="ptcr-car-slide-img">' +
                    (slImg
                      ? '<img src="' + esc(slImg) + '" alt="第 ' + (sIdx + 1) + ' 张" data-act="zoom-look" data-url="' + esc(slImg) + '" data-key="第 ' + (sIdx + 1) + ' 张" data-title="' + esc(c.code + ' · 第 ' + (sIdx + 1) + ' 张') + '">'
                      : '<div class="ptcr-car-slide-ph"><span>第 ' + (sIdx + 1) + ' 张</span><em>仅凭卖点</em></div>') +
                    '<span class="ptcr-car-idx tnum">第 ' + (sIdx + 1) + ' 张' + (sl.sourceImageLabel ? (' · ' + esc(sl.sourceImageLabel)) : '') + '</span>' +
                  '</div>' +
                  '<div class="ptcr-car-slide-bd">' +
                    (sl.headline ? '<div class="ptcr-car-slide-hl">' + esc(sl.headline) + '</div>' : '') +
                    '<div class="ptcr-car-slide-sp">' + esc(sl.sellingPoint || sl.copy || '—') + '</div>' +
                  '</div>' +
                '</div>';
              }).join('') +
            '</div>' +
          '</div>';
        }

        // 视频：仅在设置了前三秒信息时显示「前三秒呈现设定」；单图与轮播图彻底不显示「开场钩子 · HOOK」
        var videoFirst3sVal = isVideoType ? String(fo.first3sHook || c.hook || '').trim() : '';

        return '<article class="ptcr-card is-st-' + esc(stKey) + (stKey === 'rejected' ? ' is-off' : '') + '">' +
          '<div class="ptcr-card-hd">' +
            '<div class="ptcr-card-hl">' +
              '<span class="ptcr-code tnum">' + esc(c.code) + '</span>' +
              '<h4 class="ptcr-card-title">' + esc(c.title) + '</h4>' +
              '<span class="ptcr-src-pill ' + (c.source === 'ai' ? 'is-ai' : 'is-manual') + '">' + (c.source === 'ai' ? 'AI' : '手工') + '</span>' +
              (c.inAdFlow ? '<span class="tag tag-ok">已送流转</span>' : '') +
            '</div>' +
            '<div class="ptcr-card-hr">' + statusControl + '</div>' +
          '</div>' +
          '<div class="ptcr-card-meta">' + metaParts.join('<span class="ptcr-meta-dot" aria-hidden="true">·</span>') + '</div>' +
          srcImgsHtml +
          videoSettingHtml +
          carouselGridHtml +
          '<div class="ptcr-card-body">' +
            '<div class="ptcr-media">' +
              (c.imageUrl
                ? '<div class="ptcr-media-frame">' +
                    '<img src="' + esc(c.imageUrl) + '" alt="广告图片" title="点击放大查看" data-act="zoom-look" data-url="' + esc(c.imageUrl) + '" data-key="' + esc(c.code) + '" data-title="广告图片预览">' +
                    '<span class="ptcr-media-zoom-pill">' + ico('eye', 'sm') + ' 点击放大</span>' +
                  '</div>' +
                  '<div class="ptcr-media-acts">' +
                    '<button type="button" class="ptcr-media-btn" data-act="pt-cr-preview-ad" data-id="' + esc(c.id) + '" title="查看 Facebook 移动端版位预览">' + ico('eye', 'sm') + ' 版位预览</button>' +
                    (writable
                      ? '<button type="button" class="ptcr-media-btn" data-act="pt-cr-gen-img" data-id="' + esc(c.id) + '"' + (imgBusy ? ' disabled' : '') + ' title="手动触发 AI 重新生图">' + ico('sparkles', 'sm') + (imgBusy ? ' 生图中' : ' 重生图') + '</button>'
                      : '') +
                  '</div>'
                : '<div class="ptcr-media-empty">' +
                    (srcImgs[0] && srcImgs[0].url
                      ? '<img src="' + esc(srcImgs[0].url) + '" alt="原图" style="width:76px;height:76px;border-radius:8px;object-fit:cover;border:1px solid var(--border);margin-bottom:4px" data-act="zoom-look" data-url="' + esc(srcImgs[0].url) + '" data-key="' + esc(srcImgs[0].label || '原图') + '" data-title="依据原图">'
                      : '<span class="ptcr-media-empty-ico">' + ico('sparkles', 'sm') + '</span>') +
                    '<span class="ptcr-media-empty-t">' + (srcImgs.length ? ('已关联 ' + srcImgs.length + ' 张原图') : (basisKey === 'brief_only' ? '纯卖点生图' : '未生成 AI 广告图')) + '</span>' +
                    (writable && !isVideoType
                      ? '<button type="button" class="btn btn-primary btn-xs" data-act="pt-cr-gen-img" data-id="' + esc(c.id) + '"' + (imgBusy ? ' disabled' : '') + '>' + ico('sparkles', 'sm') + (imgBusy ? ' 生图中…' : ' AI 生图') + '</button>'
                      : '') +
                  '</div>') +
            '</div>' +
            '<div class="ptcr-copy-col">' +
              (videoFirst3sVal
                ? '<div class="ptcr-hook">' +
                    '<div class="ptcr-field-lbl is-hook">前三秒呈现设定（可选）</div>' +
                    '<div class="ptcr-hook-txt">' + esc(videoFirst3sVal) + '</div>' +
                  '</div>'
                : '') +
              (c.primaryCopy
                ? '<div class="ptcr-script">' +
                    '<div class="ptcr-field-hd">' +
                      '<span class="ptcr-field-lbl">' + (isVideoType ? '视频脚本 / 分镜' : (c.creativeType === 'carousel' ? '轮播总览正文' : 'Facebook 广告正文')) + '</span>' +
                      '<span class="ptcr-char-cnt tnum' + (!isVideoType && copyLen > primaryMax ? ' is-over' : '') + '">' +
                        copyLen + (isVideoType ? ' 字' : (' / ' + primaryMax + ' 字')) +
                      '</span>' +
                    '</div>' +
                    '<div class="ptcr-script-txt">' + esc(c.primaryCopy).replace(/\n/g, '<br>') + '</div>' +
                  '</div>'
                : '') +
              ((c.headline || c.cta)
                ? '<div class="ptcr-ad-bar">' +
                    '<div class="ptcr-ad-bar-l">' +
                      '<div class="ptcr-field-hd">' +
                        '<span class="ptcr-field-lbl">短标题</span>' +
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
                  '</div>'
                : '') +
            '</div>' +
          '</div>' +
          '<div class="ptcr-card-ft">' +
            '<div class="ptcr-card-ft-l">' +
              quickStatusBtn +
              sendOneBtn +
              '<button type="button" class="btn btn-ghost btn-xs ptcr-act-pv" data-act="pt-cr-preview-ad" data-id="' + esc(c.id) + '">' + ico('eye', 'sm') + ' 版位预览</button>' +
              '<button type="button" class="btn btn-ghost btn-xs" data-act="pt-cr-copy" data-id="' + esc(c.id) + '">' + ico('copy', 'sm') + ' 复制文案</button>' +
              (c.imageUrl
                ? '<button type="button" class="btn btn-ghost btn-xs" data-act="pt-cr-download-img" data-id="' + esc(c.id) + '">' + ico('download', 'sm') + ' 下载图片</button>'
                : '') +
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
    var initChannel = CHANNEL_LABELS[initChannels[0]] ? initChannels[0] : 'meta_fb';
    var initProd = found ? found.item.product : null;

    state.adPreview = null;
    state.creativeDrawer = {
      productId: productId,
      testItemId: itemId || '',
      product: initProd,
      testContext: found ? {
        itemId: found.item.id,
        channel: initChannel,
        channels: initChannels
      } : {
        itemId: '',
        channel: 'meta_fb',
        channels: ['meta_fb']
      },
      // 卖点信息提炼与确认状态（绝不自动提炼，也不自动确认）
      sellingBrief: { exists: false, productId: productId, status: 'empty', content: '', sellingPointLines: [], confirmedAt: '', confirmedBy: '' },
      briefDraftText: '',
      briefHint: '',
      briefDirty: false,
      briefExtracting: false,
      briefSaving: false,
      creatives: [],
      loading: true,
      generating: false,
      imgBusyId: '',
      statusFilter: 'all',
      typeFilter: 'all',
      kw: '',
      rightTab: 'ai', // 'ai' | 'manual'
      specExpanded: false,
      editingId: '',
      genOpts: {
        channel: initChannel,
        creativeType: 'image_ad',
        generationBasis: 'brief_only', // 勾选原图后默认可切「原图 + 卖点」；未选原图时天然支持「只取已确认卖点」
        selectedImageUrls: {},         // 原图非必选：打开时不强制勾选，由人自由勾选或保持不选
        singleRatio: '4:5',
        singleStyle: '',
        carouselCount: 4,
        carouselRatio: '1:1',
        carouselSlides: [],
        videoDuration: 15,
        videoRatio: '9:16',
        videoFirst3s: '',
        videoPacing: '快节奏种草',
        videoAudio: '繁中大字字幕 + 口播旁白',
        videoSceneNote: '',
        instruction: '',
        withImage: true // 单图默认确认后 AI 出图
      }
    };
    renderCreativeDrawer({ forceNew: true });

    if (!ctx.hasApi()) {
      ensureOfflineLoaded();
      state.creativeDrawer.loading = false;
      state.creativeDrawer.creatives = (state.offlineCreatives[productId] || []).slice();
      renderCreativeDrawer({ skipSync: true });
      return;
    }

    ctx.api.listProductCreatives(productId, itemId ? { testItemId: itemId } : undefined).then(function (res) {
      if (!state.creativeDrawer || state.creativeDrawer.productId !== productId) return;
      var cdCur = state.creativeDrawer;
      cdCur.loading = false;
      if (res.channelSpecs) state.channelSpecs = res.channelSpecs;
      cdCur.product = res.product || cdCur.product;
      cdCur.testContext = res.testContext || cdCur.testContext;
      var linkedChs = (cdCur.testContext && Array.isArray(cdCur.testContext.channels) && cdCur.testContext.channels.length)
        ? cdCur.testContext.channels
        : ['meta_fb'];
      cdCur.genOpts.channel = CHANNEL_LABELS[linkedChs[0]] ? linkedChs[0] : 'meta_fb';

      if (res.sellingBrief) {
        cdCur.sellingBrief = res.sellingBrief;
        cdCur.briefDraftText = res.sellingBrief.content || '';
        cdCur.briefDirty = false;
        // 恢复提炼时选过的原图（若之前选过）
        if (Array.isArray(res.sellingBrief.sourceImages) && res.sellingBrief.sourceImages.length) {
          var restored = {};
          res.sellingBrief.sourceImages.forEach(function (img) { if (img && img.url) restored[img.url] = true; });
          cdCur.genOpts.selectedImageUrls = restored;
          cdCur.genOpts.generationBasis = 'images_and_brief';
        }
      }
      syncCarouselDraftSlides(cdCur);

      cdCur.adFlowStatus = res.adFlowStatus || { inAdFlow: false, sentCount: 0 };
      cdCur.creatives = Array.isArray(res.creatives) ? res.creatives : [];
      renderCreativeDrawer({ skipSync: true });
    }).catch(function (err) {
      if (!state.creativeDrawer) return;
      state.creativeDrawer.loading = false;
      renderCreativeDrawer({ skipSync: true });
      ctx.toast('加载做素材工作台失败：' + ((err && err.message) || ''));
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
    var activeCh = resolveDrawerChannel(cd);
    var specs = getSpecsMap();
    var activeSp = specs[activeCh] || DEFAULT_CHANNEL_SPECS[activeCh] || DEFAULT_CHANNEL_SPECS.meta_fb;
    var origImgs = getDrawerOriginalImages(cd);
    var selImgs = getDrawerSelectedSourceImages(cd);
    var g = cd.genOpts;
    var curType = GEN_TYPE_KEYS.indexOf(g.creativeType) > -1 ? g.creativeType : 'image_ad';
    var curBasis = GEN_BASIS_KEYS.indexOf(g.generationBasis) > -1 ? g.generationBasis : (selImgs.length ? 'images_and_brief' : 'brief_only');
    var brief = cd.sellingBrief || { status: 'empty', content: '' };
    var briefConfirmed = isBriefConfirmed(cd);

    var countByStatus = { draft: 0, approved: 0, rejected: 0 };
    allCr.forEach(function (c) {
      var k = normalizeCreativeStatus(c.status);
      countByStatus[k] = (countByStatus[k] || 0) + 1;
    });
    var readyCount = countByStatus.approved;

    // 左侧步骤 1：商品原始图片（可选，可不选）
    var step1OrigHtml = '<div class="ptcr-step-box">' +
      '<div class="ptcr-step-hd">' +
        '<span class="ptcr-step-num">1</span>' +
        '<div class="ptcr-step-title"><b>选择商品原始图片</b><span class="ptcr-step-opt">可选 · 可不选</span></div>' +
        '<span class="ptcr-step-cnt tnum">已选 ' + selImgs.length + ' / ' + origImgs.length + '</span>' +
      '</div>' +
      '<div class="ptcr-step-sub">勾选想要作为参考的源头原图；也可以不选，直接凭已确认卖点信息生成。' +
        (writable && origImgs.length > 0
          ? '<span class="ptcr-step-quick">' +
              '<button type="button" class="ptcr-mini-act" data-act="pt-cr-img-sel-top4">选前 4 张</button>' +
              '<button type="button" class="ptcr-mini-act" data-act="pt-cr-img-sel-clear">不选原图</button>' +
            '</span>'
          : '') +
      '</div>' +
      (origImgs.length
        ? '<div class="ptcr-orig-grid">' +
            origImgs.map(function (img) {
              var isOn = !!(g.selectedImageUrls && g.selectedImageUrls[img.url]);
              return '<div class="ptcr-orig-item' + (isOn ? ' is-on' : '') + '">' +
                '<button type="button" class="ptcr-orig-sel-btn" data-act="pt-cr-toggle-orig-img" data-url="' + esc(img.url) + '"' + (writable ? '' : ' disabled') + ' title="点击勾选/取消 ' + esc(img.label) + '">' +
                  '<img src="' + esc(img.url) + '" alt="' + esc(img.label) + '" loading="lazy">' +
                  '<span class="ptcr-orig-chk">' + (isOn ? '✓' : '') + '</span>' +
                  '<span class="ptcr-orig-lbl tnum">' + esc(img.label) + '</span>' +
                  '<span class="ptcr-orig-tag">' + esc(img.tag) + '</span>' +
                '</button>' +
                '<button type="button" class="ptcr-orig-zoom" data-act="zoom-look" data-url="' + esc(img.url) + '" data-key="' + esc(img.label) + '" data-title="' + esc(img.label + ' · ' + img.tag) + '" title="放大查看原图">' + ico('eye', 'sm') + '</button>' +
              '</div>';
            }).join('') +
          '</div>'
        : '<div class="pg-m" style="padding:6px 0">该商品暂无同步原始图片（可直接进行步骤 2 提炼卖点）</div>') +
    '</div>';

    // 左侧步骤 2 + 步骤 3：AI 提炼卖点信息 -> 编辑并确认
    var briefStatusTag = briefConfirmed
      ? '<span class="tag tag-ok">✓ 已确认卖点</span>'
      : (cd.briefDirty && brief.status === 'confirmed'
        ? '<span class="tag tag-warn">已修改 · 待重新确认</span>'
        : (brief.status === 'draft' || String(cd.briefDraftText || '').trim()
          ? '<span class="tag tag-warn">草稿 · 待确认</span>'
          : '<span class="tag tag-gray">未提炼</span>'));

    var step2And3BriefHtml = '<div class="ptcr-step-box ' + (briefConfirmed ? 'is-done' : 'is-focus') + '">' +
      '<div class="ptcr-step-hd">' +
        '<span class="ptcr-step-num">2</span>' +
        '<div class="ptcr-step-title"><b>AI 提炼商品卖点信息</b></div>' +
        briefStatusTag +
      '</div>' +
      '<div class="ptcr-step-sub">手动点击 AI，综合商品的历史信息、设计亮点、核心卖点与材料质感合成卖点信息（不自动执行）。</div>' +
      (writable
        ? '<div class="ptcr-br-extract-row">' +
            '<input class="inp" id="ptcr_brief_hint" value="' + esc(cd.briefHint || '') + '" placeholder="选填关注方向，如：显瘦版型 / 保暖面料 / 冬季通勤">' +
            '<button type="button" class="btn btn-subtle btn-sm ptcr-br-ai-btn" data-act="pt-br-ai-extract"' + (cd.briefExtracting ? ' disabled' : '') + '>' +
              ico('sparkles', 'sm') + (cd.briefExtracting ? ' 提炼中…' : (cd.briefDraftText ? ' 重新 AI 提炼' : ' AI 提炼信息')) +
            '</button>' +
          '</div>'
        : '') +
      '<div class="ptcr-step-hd" style="margin-top:12px;padding-top:10px;border-top:1px dashed var(--border)">' +
        '<span class="ptcr-step-num">3</span>' +
        '<div class="ptcr-step-title"><b>编辑并确认卖点信息</b><span class="ptcr-step-opt">确认后才可生成创意</span></div>' +
      '</div>' +
      '<textarea class="inp ptcr-brief-ta" id="ptcr_brief_content" rows="10" placeholder="点击上方「AI 提炼信息」生成卖点草稿，或直接在此手动输入/编辑：【历史与基础信息】、【设计亮点】、【核心卖点】、【材料与质感】…"' + (writable ? '' : ' disabled') + '>' + esc(cd.briefDraftText || '') + '</textarea>' +
      (briefConfirmed && brief.confirmedAt
        ? '<div class="ptcr-brief-ok-bar">' + ico('check', 'sm') + '<span>已确认（' + esc(brief.confirmedBy || '素材人员') + ' · ' + esc(fmtShortTime(brief.confirmedAt)) + '），右侧已解锁生成最终广告创意</span></div>'
        : '<div class="ptcr-brief-warn-bar">卖点信息未确认前，右侧「生成最终广告创意」保持锁定；确认后后续生成将以此为参考核心。</div>') +
      (writable
        ? '<div class="ptcr-brief-acts">' +
            '<button type="button" class="btn btn-ghost btn-sm" data-act="pt-br-save-draft"' + (cd.briefSaving ? ' disabled' : '') + '>保存草稿</button>' +
            '<button type="button" class="btn btn-primary btn-sm" style="flex:1" data-act="pt-br-confirm"' + (cd.briefSaving ? ' disabled' : '') + '>' +
              ico('check', 'sm') + (cd.briefSaving ? ' 保存中…' : (briefConfirmed ? ' 已确认（再次保存）' : ' 确认卖点信息')) +
            '</button>' +
          '</div>'
        : '') +
    '</div>';

    var leftPanelHtml = step1OrigHtml + step2And3BriefHtml;

    // 右侧顶部：步骤 4 生成最终广告创意（Facebook 格式）
    var step4Html = '';
    if (writable) {
      var specAccHtml = '<div class="ptcr-spec-acc' + (cd.specExpanded ? ' is-open' : '') + '" style="margin-top:8px">' +
        '<button type="button" class="ptcr-spec-acc-hd" data-act="pt-cr-toggle-spec" aria-expanded="' + (cd.specExpanded ? 'true' : 'false') + '">' +
          '<div class="ptcr-spec-acc-hl">' +
            '<span class="ptcr-spec-acc-t">渠道格式规范</span>' +
            '<span class="ptcr-spec-acc-ch" id="ptcr_spec_ch_lbl">' + esc(CHANNEL_LABELS[activeCh] || activeCh) + '</span>' +
          '</div>' +
          '<span class="ptcr-spec-acc-toggle">' + (cd.specExpanded ? '收起' : '展开详情') + ico('chevronDown', 'sm') + '</span>' +
        '</button>' +
        '<div class="ptcr-spec-pills" id="ptcr_spec_pills">' + renderCreativeSpecQuickPills([activeCh]) + '</div>' +
        (cd.specExpanded
          ? '<div class="ptcr-spec-acc-bd" id="ptcr_linked_specs">' + renderChannelSpecsHtml([activeCh], true) + '</div>'
          : '<div class="ptcr-spec-acc-bd is-hidden" id="ptcr_linked_specs"></div>') +
      '</div>';

      if (cd.rightTab === 'manual') {
        step4Html = '<div class="ptcr-step4-card">' +
          '<div class="ptcr-step4-hd">' +
            '<div class="ptcr-step4-hl"><span class="ptcr-step-num is-right">4</span><h3>手工录入广告创意</h3></div>' +
            '<div class="ptcr-mode-tabs is-inline">' +
              '<button type="button" class="ptcr-mode-tab" data-act="pt-cr-right-tab" data-v="ai">' + ico('sparkles', 'sm') + ' AI 生成最终创意</button>' +
              '<button type="button" class="ptcr-mode-tab on" data-act="pt-cr-right-tab" data-v="manual">' + ico('plus', 'sm') + ' 手工录入</button>' +
            '</div>' +
          '</div>' +
          '<div class="ptcr-step4-bd">' +
            '<div class="form-grid-3">' +
              '<div class="f-row"><label>创意名称 *</label><input class="inp" id="ptcr_m_title" placeholder="例如：4:5 单图实穿主打"></div>' +
              '<div class="f-row"><label>广告形式</label><select class="sel" id="ptcr_m_type">' +
                GEN_TYPE_KEYS.map(function (k) { return '<option value="' + k + '">' + CREATIVE_TYPE_LABELS[k] + '</option>'; }).join('') +
              '</select></div>' +
              '<div class="f-row"><label>渠道（默认 Facebook）</label><select class="sel" id="ptcr_m_ch">' +
                CHANNEL_KEYS.map(function (k) { return '<option value="' + k + '"' + (k === activeCh ? ' selected' : '') + '>' + CHANNEL_LABELS[k] + '</option>'; }).join('') +
              '</select></div>' +
            '</div>' +
            '<div class="form-grid-3">' +
              '<div class="f-row"><label>切入角度</label><input class="inp" id="ptcr_m_angle" placeholder="显瘦百搭 / 面料细节"></div>' +
              '<div class="f-row"><label>短标题 (≤40字)</label><input class="inp" id="ptcr_m_headline" placeholder="短标题"></div>' +
              '<div class="f-row"><label>CTA 按钮</label><input class="inp" id="ptcr_m_cta" value="立即選購"></div>' +
            '</div>' +
            '<div class="f-row"><label>正文 / 视频脚本（Facebook 正文建议 ≤125 字）</label><textarea class="inp" id="ptcr_m_copy" rows="3" placeholder="输入广告正文或视频分镜脚本…"></textarea></div>' +
            '<div class="form-grid-2">' +
              '<div class="f-row"><label>视觉构图 / 拍摄设定</label><input class="inp" id="ptcr_m_vis" placeholder="画幅比例与构图重点…"></div>' +
              '<div class="f-row"><label>广告图片 URL（选填）</label><input class="inp" id="ptcr_m_img" placeholder="留空可在保存后点击 AI 生图"></div>' +
            '</div>' +
            '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px">' +
              '<button type="button" class="btn btn-ghost btn-sm" data-act="pt-cr-right-tab" data-v="ai">返回 AI 生成</button>' +
              '<button type="button" class="btn btn-primary btn-sm" data-act="pt-cr-create-manual">' + ico('save', 'sm') + ' 保存创意</button>' +
            '</div>' +
          '</div>' +
        '</div>';
      } else if (!briefConfirmed) {
        step4Html = '<div class="ptcr-step4-card is-locked">' +
          '<div class="ptcr-step4-hd">' +
            '<div class="ptcr-step4-hl"><span class="ptcr-step-num is-locked">4</span><h3>生成最终广告创意（Meta / Facebook 格式）</h3><span class="tag tag-warn">待左侧确认卖点信息</span></div>' +
            '<div class="ptcr-mode-tabs is-inline">' +
              '<button type="button" class="ptcr-mode-tab on" data-act="pt-cr-right-tab" data-v="ai">' + ico('sparkles', 'sm') + ' AI 生成</button>' +
              '<button type="button" class="ptcr-mode-tab" data-act="pt-cr-right-tab" data-v="manual">' + ico('plus', 'sm') + ' 手工录入</button>' +
            '</div>' +
          '</div>' +
          '<div class="ptcr-step4-lock-bd">' +
            '<div class="ptcr-lock-msg">' +
              '<b>未确认卖点信息前，不能生成最终广告创意</b>' +
              '<p>请先在左侧：① 勾选商品原图（也可不选）→ ② 点击「AI 提炼信息」→ ③ 编辑并点击「确认卖点信息」。确认后此处立即解锁单图、轮播图与视频生成。</p>' +
            '</div>' +
            '<button type="button" class="btn btn-primary btn-sm" disabled>' + ico('sparkles', 'sm') + ' 请先确认左侧卖点信息</button>' +
          '</div>' +
        '</div>';
      } else {
        // Step 4 UNLOCKED!
        var slidesDraft = curType === 'carousel' ? syncCarouselDraftSlides(cd) : [];
        var typeFieldsHtml = '';
        if (curType === 'carousel') {
          typeFieldsHtml = '<div class="ptcr-type-panel">' +
            '<div class="ptcr-car-ctrl-row">' +
              '<div class="f-row" style="width:120px"><label>轮播数量（默认 4 张）</label><input class="inp tnum" type="number" min="2" max="10" id="ptcr_gen_car_cnt" value="' + esc(g.carouselCount || 4) + '"></div>' +
              '<div class="f-row" style="width:150px"><label>轮播画幅（FB 规范）</label><select class="sel" id="ptcr_gen_car_ratio">' +
                '<option value="1:1"' + ((g.carouselRatio || '1:1') === '1:1' ? ' selected' : '') + '>1:1 方形（默认）</option>' +
                '<option value="4:5"' + (g.carouselRatio === '4:5' ? ' selected' : '') + '>4:5 竖版</option>' +
              '</select></div>' +
              '<div class="f-row" style="flex:1;min-width:160px"><label>卖点逐张拆解</label>' +
                '<button type="button" class="btn btn-subtle btn-sm" data-act="pt-cr-split-brief">从已确认卖点重新拆解到各张</button>' +
              '</div>' +
            '</div>' +
            '<div class="ptcr-car-edit-hint">每张图对着下方的对应卖点生成（可直接修改每张图下方的卖点文字）：</div>' +
            '<div class="ptcr-car-edit-grid">' +
              slidesDraft.map(function (sl, sIdx) {
                return '<div class="ptcr-car-edit-card">' +
                  '<div class="ptcr-car-edit-img">' +
                    (sl.imageUrl
                      ? '<img src="' + esc(sl.imageUrl) + '" alt="第 ' + (sIdx + 1) + ' 张">'
                      : '<div class="ptcr-car-noimg"><span>第 ' + (sIdx + 1) + ' 张</span><em>' + (curBasis === 'brief_only' ? '不取原图' : '未选原图') + '</em></div>') +
                    '<span class="ptcr-car-idx tnum">第 ' + (sIdx + 1) + ' 张</span>' +
                  '</div>' +
                  (curBasis !== 'brief_only' && selImgs.length > 1
                    ? '<select class="sel ptcr-car-img-sel" data-ptcr-slide-img="' + sIdx + '">' +
                        selImgs.map(function (si) {
                          return '<option value="' + esc(si.url) + '"' + (sl.imageUrl === si.url ? ' selected' : '') + '>' + esc(si.label + ' · ' + si.tag) + '</option>';
                        }).join('') +
                      '</select>'
                    : '') +
                  '<textarea class="inp ptcr-car-sp-ta" rows="2" data-ptcr-slide-sp="' + sIdx + '" placeholder="第 ' + (sIdx + 1) + ' 张图对应的卖点信息…">' + esc(sl.sellingPoint || '') + '</textarea>' +
                '</div>';
              }).join('') +
            '</div>' +
            '<div class="f-row"><label>补充要求（选填）</label><input class="inp" id="ptcr_gen_inst" value="' + esc(g.instruction || '') + '" placeholder="如：突出冬季限时特惠、台湾口吻简洁直给…"></div>' +
            '<label class="ptcr-img-opt' + (g.withImage ? ' is-on' : '') + '">' +
              '<input type="checkbox" id="ptcr_gen_img"' + (g.withImage ? ' checked' : '') + '>' +
              '<span class="ptcr-img-opt-txt"><b>同时 AI 生成封面广告图（选填）</b><span>开启后同步生成 1 张轮播首图；关闭则保留各张原图与逐张卖点</span></span>' +
            '</label>' +
          '</div>';
        } else if (curType === 'short_video') {
          typeFieldsHtml = '<div class="ptcr-type-panel">' +
            '<div class="form-grid-3">' +
              '<div class="f-row"><label>视频时长（默认 15 秒）</label>' +
                '<div style="display:flex;gap:4px;align-items:center">' +
                  '<input class="inp tnum" type="number" min="5" max="90" id="ptcr_gen_vid_dur" value="' + esc(g.videoDuration || 15) + '" style="width:68px">' +
                  '<div class="ptcr-dur-pills">' +
                    VIDEO_DURATION_PRESETS.map(function (sec) {
                      return '<button type="button" class="ptcr-dur-pill' + (Number(g.videoDuration) === sec ? ' is-on' : '') + '" data-act="pt-cr-vid-dur" data-v="' + sec + '">' + sec + 's</button>';
                    }).join('') +
                  '</div>' +
                '</div>' +
              '</div>' +
              '<div class="f-row"><label>视频画幅（默认 9:16）</label><select class="sel" id="ptcr_gen_vid_ratio">' +
                ['9:16', '4:5', '1:1', '16:9'].map(function (r) {
                  return '<option value="' + r + '"' + ((g.videoRatio || '9:16') === r ? ' selected' : '') + '>' + r + (r === '9:16' ? ' 竖屏（默认）' : '') + '</option>';
                }).join('') +
              '</select></div>' +
              '<div class="f-row"><label>节奏 / 字幕设定</label><select class="sel" id="ptcr_gen_vid_pacing">' +
                VIDEO_PACING_OPTIONS.map(function (pOpt) {
                  return '<option value="' + esc(pOpt) + '"' + ((g.videoPacing || '快节奏种草') === pOpt ? ' selected' : '') + '>' + esc(pOpt) + '</option>';
                }).join('') +
              '</select></div>' +
            '</div>' +
            '<div class="f-row">' +
              '<label>前三秒要呈现的信息（选填，不填也可生成）</label>' +
              '<input class="inp" id="ptcr_gen_vid_first3s" value="' + esc(g.videoFirst3s || '') + '" placeholder="选填：如「前 3 秒近景特写奶油黄麻花纹理＋大字『软糯不扎肤』」；留空则由 AI 自然编排">' +
            '</div>' +
            '<div class="form-grid-2">' +
              '<div class="f-row"><label>字幕 / 旁白风格</label><select class="sel" id="ptcr_gen_vid_audio">' +
                VIDEO_AUDIO_OPTIONS.map(function (aOpt) {
                  return '<option value="' + esc(aOpt) + '"' + ((g.videoAudio || '繁中大字字幕 + 口播旁白') === aOpt ? ' selected' : '') + '>' + esc(aOpt) + '</option>';
                }).join('') +
              '</select></div>' +
              '<div class="f-row"><label>镜头 / 场景补充（选填）</label><input class="inp" id="ptcr_gen_vid_scene" value="' + esc(g.videoSceneNote || '') + '" placeholder="如：通勤街拍转场、拉近拍面料"></div>' +
            '</div>' +
            '<div class="f-row"><label>视频脚本补充说明（选填）</label><textarea class="inp" id="ptcr_gen_inst" rows="2" placeholder="输入额外想突出的卖点、口吻或行动指引…">' + esc(g.instruction || '') + '</textarea></div>' +
          '</div>';
        } else {
          // single image (单图)
          typeFieldsHtml = '<div class="ptcr-type-panel">' +
            '<div class="form-grid-2">' +
              '<div class="f-row"><label>单图画幅（Facebook 标准，默认 4:5）</label><select class="sel" id="ptcr_gen_single_ratio">' +
                '<option value="4:5"' + ((g.singleRatio || '4:5') === '4:5' ? ' selected' : '') + '>4:5 (1080×1350 · 默认推荐)</option>' +
                '<option value="1:1"' + (g.singleRatio === '1:1' ? ' selected' : '') + '>1:1 (1080×1080 · 方形)</option>' +
                '<option value="9:16"' + (g.singleRatio === '9:16' ? ' selected' : '') + '>9:16 (1080×1920 · 竖屏)</option>' +
              '</select></div>' +
              '<div class="f-row"><label>画面风格偏向（选填）</label><input class="inp" id="ptcr_gen_single_style" value="' + esc(g.singleStyle || '') + '" placeholder="如：干净棚拍 / 日常通勤街拍"></div>' +
            '</div>' +
            '<div class="f-row"><label>单图补充说明（选填）</label><textarea class="inp" id="ptcr_gen_inst" rows="2" placeholder="输入单图重点构图、促销价格或风格要求（正文控制在 125 字内、短标题 ≤ 40 字）…">' + esc(g.instruction || '') + '</textarea></div>' +
            '<label class="ptcr-img-opt' + (g.withImage ? ' is-on' : '') + '">' +
              '<input type="checkbox" id="ptcr_gen_img"' + (g.withImage ? ' checked' : '') + '>' +
              '<span class="ptcr-img-opt-txt"><b>确认后同步 AI 生图（按单图标准直接出图）</b><span>按所选生成依据与 ' + esc(g.singleRatio || '4:5') + ' 标准生成广告图片；取消勾选则先生成文案与生图 Prompt</span></span>' +
            '</label>' +
          '</div>';
        }

        var genBtnLabel = curType === 'carousel'
          ? ('AI 生成 ' + (g.carouselCount || 4) + ' 张轮播广告创意')
          : (curType === 'short_video'
            ? ('AI 生成 ' + (g.videoDuration || 15) + 's 视频广告创意')
            : (g.withImage ? 'AI 生成单图广告创意并出图' : 'AI 生成单图广告创意'));

        step4Html = '<div class="ptcr-step4-card">' +
          '<div class="ptcr-step4-hd">' +
            '<div class="ptcr-step4-hl">' +
              '<span class="ptcr-step-num is-ok">4</span>' +
              '<h3>生成最终广告创意（Facebook 格式）</h3>' +
              '<select class="sel ptcr-ch-mini-sel" id="ptcr_gen_ch" title="投放渠道（默认 Facebook）">' +
                CHANNEL_KEYS.map(function (k) {
                  return '<option value="' + k + '"' + (activeCh === k ? ' selected' : '') + '>' + CHANNEL_LABELS[k] + (k === 'meta_fb' ? '（默认）' : '') + '</option>';
                }).join('') +
              '</select>' +
            '</div>' +
            '<div class="ptcr-mode-tabs is-inline">' +
              '<button type="button" class="ptcr-mode-tab on" data-act="pt-cr-right-tab" data-v="ai">' + ico('sparkles', 'sm') + ' AI 生成</button>' +
              '<button type="button" class="ptcr-mode-tab" data-act="pt-cr-right-tab" data-v="manual">' + ico('plus', 'sm') + ' 手工录入</button>' +
            '</div>' +
          '</div>' +
          '<div class="ptcr-step4-bd">' +
            '<div class="ptcr-basis-bar">' +
              '<span class="ptcr-basis-lbl">生成依据：</span>' +
              '<div class="ptcr-basis-seg">' +
                GEN_BASIS_KEYS.map(function (bk) {
                  var bm = GEN_BASIS_META[bk];
                  var needImgsWarn = (bk !== 'brief_only' && selImgs.length === 0);
                  return '<button type="button" class="ptcr-basis-btn' + (curBasis === bk ? ' on' : '') + (needImgsWarn ? ' is-need-img' : '') + '" data-act="pt-cr-pick-basis" data-v="' + bk + '" title="' + esc(bm.desc) + '">' +
                    '<b>' + esc(bm.label) + '</b>' +
                    '<span>' + (bk === 'brief_only' ? '无需选原图' : (selImgs.length ? ('已选 ' + selImgs.length + ' 张原图') : '需先在左侧选原图')) + '</span>' +
                  '</button>';
                }).join('') +
              '</div>' +
            '</div>' +
            '<div class="ptcr-type-seg" style="margin:8px 0">' +
              GEN_TYPE_KEYS.map(function (k) {
                return '<button type="button" class="ptcr-type-seg-btn' + (curType === k ? ' on' : '') + '" data-act="pt-cr-pick-type" data-v="' + k + '">' +
                  esc(CREATIVE_TYPE_LABELS[k]) +
                  (k === 'image_ad' ? (' · ' + (g.singleRatio || '4:5')) : (k === 'carousel' ? (' · ' + (g.carouselCount || 4) + '张 ' + (g.carouselRatio || '1:1')) : (' · ' + (g.videoDuration || 15) + 's ' + (g.videoRatio || '9:16')))) +
                '</button>';
              }).join('') +
            '</div>' +
            typeFieldsHtml +
            '<div class="ptcr-step4-submit-row">' +
              '<span class="pg-m">依据：<b>' + esc(GEN_BASIS_META[curBasis].label) + '</b> · 需经二次确认后才调用 AI</span>' +
              '<button type="button" class="btn btn-primary btn-sm" data-act="pt-cr-ai-gen"' + (cd.generating ? ' disabled' : '') + '>' +
                ico('sparkles', 'sm') + (cd.generating ? ' 正在生成…' : (' ' + genBtnLabel)) +
              '</button>' +
            '</div>' +
            specAccHtml +
          '</div>' +
        '</div>';
      }
    }

    // 右侧创意筛选栏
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
        '<input class="ptcr-search-inp" id="ptcr_search_kw" value="' + esc(cd.kw || '') + '" placeholder="搜索编号、名称、正文或轮播卖点…">' +
      '</div>' +
      '<select class="sel ptcr-type-sel" id="ptcr_type_filter" title="按素材类型筛选">' +
        '<option value="all"' + (cd.typeFilter === 'all' ? ' selected' : '') + '>全部类型</option>' +
        GEN_TYPE_KEYS.map(function (k) {
          return '<option value="' + k + '"' + (cd.typeFilter === k ? ' selected' : '') + '>' + CREATIVE_TYPE_LABELS[k] + '</option>';
        }).join('') +
      '</select>' +
      '<span class="ptcr-filter-count tnum" id="ptcr_filter_count">显示 ' + visibleCr.length + ' / ' + allCr.length + ' 条</span>' +
      (visibleCr.length > 0
        ? '<button type="button" class="btn btn-ghost btn-xs ptcr-act-pv" data-act="pt-cr-preview-ad" data-id="' + esc(visibleCr[0].id) + '" title="按 Facebook 移动端版位预览效果">' + ico('eye', 'sm') + ' 版位预览</button>'
        : '') +
      (readyCount > 0
        ? '<button type="button" class="btn btn-ghost btn-xs" data-act="pt-cr-copy-approved" title="一键复制所有已确认可用文案">' + ico('copy', 'sm') + ' 复制可用文案 (' + readyCount + ')</button>'
        : '') +
    '</div>';

    var genBannerHtml = cd.generating
      ? '<div class="ptcr-gen-banner">' + ico('sparkles', 'sm') + '<span>AI 正在按 ' + esc(activeSp.label) + ' 格式（' + esc(GEN_BASIS_META[curBasis].label) + '）生成「' + esc(CREATIVE_TYPE_LABELS[curType]) + '」广告创意，请稍候…</span></div>'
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
            '<span>流程：① 选原图（可选）→ ② AI 提炼卖点 → ③ 编辑并确认卖点 → ④ 右侧生成 Facebook 广告创意</span>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="ptcr-hd-acts">' +
        '<button type="button" class="btn btn-ghost btn-xs" data-act="preview-product" data-pid="' + cd.productId + '">' + ico('eye', 'sm') + ' 商品详情</button>' +
        (cd.testItemId
          ? '<button type="button" class="btn btn-ghost btn-xs" data-act="pt-open-config" data-id="' + esc(cd.testItemId) + '">' + ico('sliders', 'sm') + ' 投放渠道</button>'
          : '') +
        '<button type="button" class="btn btn-subtle btn-icon sm" data-act="close-modal" title="关闭 (Esc)">' + ico('x', 'sm') + '</button>' +
      '</div>' +
    '</div>' +
    '<div class="ptcr-workspace">' +
      '<aside class="ptcr-side ptcr-side-brief">' + leftPanelHtml + '</aside>' +
      '<section class="ptcr-main">' +
        '<div class="ptcr-stage">' +
          step4Html +
          '<div class="ptcr-toolbar is-inline">' +
            statusTabsHtml +
            filterBarHtml +
          '</div>' +
          genBannerHtml +
          '<div id="ptcr_feed_zone">' + cardsHtml + '</div>' +
        '</div>' +
      '</section>' +
    '</div>' +
    '<div class="drawer-ft ptcr-ft">' +
      '<div class="ptcr-ft-stats tnum">' +
        '<span>共 <b>' + allCr.length + '</b> 条创意</span>' +
        '<span class="ptcr-meta-dot">·</span>' +
        '<span>待确认 <b>' + countByStatus.draft + '</b></span>' +
        '<span class="ptcr-meta-dot">·</span>' +
        '<span style="color:var(--ok)">可用 <b>' + readyCount + '</b></span>' +
        '<span class="ptcr-meta-dot">·</span>' +
        '<span>淘汰 <b>' + countByStatus.rejected + '</b></span>' +
        (allCr.filter(function (x) { return x.inAdFlow; }).length > 0
          ? '<span class="ptcr-meta-dot">·</span><span style="color:#0b6e6e">已送入流转 <b>' + allCr.filter(function (x) { return x.inAdFlow; }).length + '</b></span>'
          : '') +
      '</div>' +
      '<div style="display:flex;gap:8px;align-items:center">' +
        (writable && allCr.length > 0 && window.GG_AD_AUTOMATION
          ? '<button type="button" class="btn ' + (readyCount > 0 ? 'btn-primary' : 'btn-subtle') + ' btn-sm" data-act="pt-prod-send-adflow" data-pid="' + cd.productId + '"' + (readyCount === 0 ? ' disabled title="请先将创意标为「可用」，再手动送入广告流转"' : '') + '>' +
              (readyCount > 0 ? ('送入广告流转（全部可用 ' + readyCount + ' 条）→') : '请先确认可用素材') +
            '</button>'
          : '') +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="close-modal">关闭</button>' +
      '</div>' +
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

  /* ---------- 顶层叠加二次确认（不关闭创意工作台） ---------- */
  function openTopConfirm(opts) {
    var o = opts || {};
    state.pendingTopConfirm = typeof o.onConfirm === 'function' ? o.onConfirm : null;
    var danger = !!o.danger;
    var html = '<div class="modal-hd">' +
      '<h3>' + esc(o.title || '确认操作') + '</h3>' +
      '<button type="button" class="btn btn-subtle btn-icon sm" data-act="close-top-modal">' + ico('x', 'sm') + '</button>' +
    '</div>' +
    '<div class="modal-bd">' +
      '<div class="confirm-msg">' + esc(o.message || '确定继续执行此操作吗？') + '</div>' +
      (o.detail ? '<div class="confirm-sub' + (danger ? ' is-danger' : '') + '">' + esc(o.detail) + '</div>' : '') +
    '</div>' +
    '<div class="modal-ft">' +
      '<button type="button" class="btn btn-ghost btn-sm" data-act="close-top-modal">' + esc(o.cancelText || '取消') + '</button>' +
      '<button type="button" class="btn ' + (danger ? 'btn-danger' : 'btn-primary') + ' btn-sm" data-act="pt-top-confirm-ok">' + esc(o.confirmText || '确认') + '</button>' +
    '</div>';
    if (ctx.openTopModal) ctx.openTopModal(html);
    else ctx.openModal(html);
  }

  function openGenerateConfirmModal() {
    var cd = state.creativeDrawer;
    if (!cd || cd.generating) return;
    syncCreativeGenOptsFromDom();

    if (!isBriefConfirmed(cd)) {
      ctx.toast('请先在左侧点击「AI 提炼信息」，编辑并点击「确认卖点信息」后再生成广告创意', 'warn');
      return;
    }

    var selImgs = getDrawerSelectedSourceImages(cd);
    var basisKey = GEN_BASIS_KEYS.indexOf(cd.genOpts.generationBasis) > -1 ? cd.genOpts.generationBasis : (selImgs.length ? 'images_and_brief' : 'brief_only');
    if ((basisKey === 'images_only' || basisKey === 'images_and_brief') && !selImgs.length) {
      ctx.toast('当前选择了需要源头原图的生成依据，请先在左侧勾选原图，或改选「只取已确认卖点（不取原图）」', 'warn');
      return;
    }

    var p = cd.product || { id: cd.productId, title: '商品 #' + cd.productId, sellPrice: 0 };
    var activeCh = resolveDrawerChannel(cd);
    var curType = GEN_TYPE_KEYS.indexOf(cd.genOpts.creativeType) > -1 ? cd.genOpts.creativeType : 'image_ad';
    var fmtOpts = buildFormatOptionsFromGenOpts(cd.genOpts);
    var instTxt = String(cd.genOpts.instruction || '').trim();
    var withImg = curType !== 'short_video' && !!cd.genOpts.withImage;
    var fmtDesc = curType === 'carousel'
      ? ('轮播图 · ' + fmtOpts.carouselCount + ' 张 · ' + fmtOpts.aspectRatio)
      : (curType === 'short_video'
        ? ('视频 · ' + fmtOpts.durationSec + ' 秒 · ' + fmtOpts.aspectRatio + (fmtOpts.first3sHook ? (' · 前3秒：' + fmtOpts.first3sHook.slice(0, 24)) : ''))
        : ('单图标准 · ' + fmtOpts.aspectRatio + (fmtOpts.styleNote ? (' · ' + fmtOpts.styleNote) : '')));

    var html = '<div class="modal-hd">' +
      '<div style="display:flex;align-items:center;gap:7px">' +
        '<span class="ptcr-cfm-ico">' + ico('sparkles', 'sm') + '</span>' +
        '<h3>确认生成 1 条 ' + esc(CHANNEL_LABELS[activeCh] || activeCh) + ' 广告创意</h3>' +
      '</div>' +
      '<button type="button" class="btn btn-subtle btn-icon sm" data-act="close-top-modal">' + ico('x', 'sm') + '</button>' +
    '</div>' +
    '<div class="modal-bd"><div class="ptcr-cfm-body">' +
      '<div class="ptcr-cfm-prod">' +
        '<img src="' + esc((basisKey !== 'brief_only' && selImgs[0] && selImgs[0].url) || p.productImageUrl || '../image/placeholder.png') + '" alt="">' +
        '<div class="ptcr-cfm-prod-info">' +
          '<div class="ptcr-cfm-prod-t">' + esc(p.title || ('商品 #' + cd.productId)) + '</div>' +
          '<div class="ptcr-cfm-prod-s tnum">#' + cd.productId + (p.sellPrice ? (' · 售价 NT$' + fmtInt(p.sellPrice)) : '') + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="ptcr-cfm-grid">' +
        '<div class="ptcr-cfm-row"><span>生成依据</span><div class="ptcr-cfm-val"><span class="tag tag-blue">' + esc(GEN_BASIS_META[basisKey].label) + '</span></div></div>' +
        '<div class="ptcr-cfm-row"><span>格式与设定</span><div class="ptcr-cfm-val tnum"><b>' + esc(CHANNEL_LABELS[activeCh] || activeCh) + '</b> · ' + esc(fmtDesc) + '</div></div>' +
        '<div class="ptcr-cfm-row"><span>源头原图</span><div class="ptcr-cfm-val">' +
          (basisKey === 'brief_only'
            ? '<span class="pg-m">本次不取原图，纯凭已确认卖点信息生成</span>'
            : '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
                selImgs.map(function (si) {
                  return '<span class="ptcr-src-img-chip" style="cursor:default"><img src="' + esc(si.url) + '" alt=""><span>' + esc(si.label) + '</span></span>';
                }).join('') +
              '</div>') +
        '</div></div>' +
        (basisKey !== 'images_only'
          ? '<div class="ptcr-cfm-row"><span>已确认卖点</span><div class="ptcr-cfm-val" style="max-height:74px;overflow:auto;white-space:pre-wrap;font-size:11.5px">' + esc(String(cd.briefDraftText || '').slice(0, 220)) + (String(cd.briefDraftText || '').length > 220 ? '…' : '') + '</div></div>'
          : '') +
        (instTxt ? '<div class="ptcr-cfm-row"><span>补充说明</span><div class="ptcr-cfm-val">' + esc(instTxt) + '</div></div>' : '') +
      '</div>' +
      (curType !== 'short_video'
        ? '<label class="ptcr-img-opt' + (withImg ? ' is-on' : '') + '">' +
            '<input type="checkbox" id="ptcr_cfm_img"' + (withImg ? ' checked' : '') + '>' +
            '<span class="ptcr-img-opt-txt"><b>同步 AI 出图（按 ' + esc(fmtOpts.aspectRatio || '4:5') + ' 标准）</b><span>开启后直接生成广告图片；关闭则先生成文案与生图 Prompt</span></span>' +
          '</label>'
        : '') +
      '<div class="ptcr-cfm-tip">生成后创意状态为「待确认」，需由人审阅标为「可用」后，再由人手动点击送入广告自动化流转。</div>' +
    '</div></div>' +
    '<div class="modal-ft">' +
      '<button type="button" class="btn btn-ghost btn-sm" data-act="close-top-modal">返回修改</button>' +
      '<button type="button" class="btn btn-primary btn-sm" data-act="pt-cr-confirm-gen">' + ico('sparkles', 'sm') + ' 确认生成</button>' +
    '</div>';

    if (ctx.openTopModal) ctx.openTopModal(html);
    else ctx.openModal(html);
  }

  /* ---------- 可投放文案构建 & 配图下载 ---------- */
  function buildAdReadyCopy(hit, mode) {
    if (!hit) return '';
    var isImageLike = hit.creativeType === 'image_ad' || hit.creativeType === 'carousel';
    var copy = String(hit.primaryCopy || '').trim();
    var first3s = (!isImageLike) ? String((hit.formatOptions && hit.formatOptions.first3sHook) || hit.hook || '').trim() : '';
    var body = isImageLike
      ? copy
      : ((first3s && copy && copy.indexOf(first3s) < 0) ? ('【前 3 秒】' + first3s + '\n\n' + copy) : (copy || first3s));
    if (mode === 'body') return body;
    if (mode === 'headline') return String(hit.headline || '').trim();
    if (mode === 'ad') {
      var parts = [body];
      if (hit.creativeType === 'carousel') {
        var sls = getCreativeCarouselSlides(hit);
        if (sls.length) {
          parts.push(sls.map(function (s, i) { return '第 ' + (i + 1) + ' 张：' + (s.sellingPoint || s.copy || ''); }).join('\n'));
        }
      }
      if (hit.headline) parts.push('短标题：' + hit.headline);
      if (hit.cta) parts.push('行动按钮 (CTA)：' + hit.cta);
      return parts.filter(Boolean).join('\n\n');
    }
    return [
      hit.title ? ('【创意名称】' + hit.title) : '',
      first3s ? ('【前三秒设定】' + first3s) : '',
      copy ? ('【广告正文】\n' + copy) : '',
      hit.headline ? ('【短标题】' + hit.headline) : '',
      hit.cta ? ('【CTA】' + hit.cta) : '',
      hit.visualDirection ? ('【视觉构图】' + hit.visualDirection) : ''
    ].filter(Boolean).join('\n');
  }

  function downloadCreativeImage(hit) {
    if (!hit || !hit.imageUrl) {
      ctx.toast('当前素材暂无配图，请先生成配图');
      return;
    }
    try {
      var a = document.createElement('a');
      a.href = hit.imageUrl;
      a.download = (hit.code || 'ad_creative') + '.jpg';
      a.target = '_blank';
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
      ctx.toast('已开始下载 ' + (hit.code || '') + ' 广告配图');
    } catch (e) {
      window.open(hit.imageUrl, '_blank', 'noopener');
    }
  }

  /* ---------- 多渠道广告效果预览弹窗（顶层叠加，不关闭创意工作台） ---------- */
  function openAdPreviewModal(creativeId) {
    var cd = state.creativeDrawer;
    if (!cd) return;
    var list = getFilteredCreatives(cd);
    if (!list.length) list = cd.creatives || [];
    if (!list.length) { ctx.toast('暂无可预览的广告素材'); return; }
    var target = creativeId ? list.find(function (c) { return c.id === creativeId; }) : list[0];
    if (!target) target = (cd.creatives || []).find(function (c) { return c.id === creativeId; }) || list[0];
    if (!target) return;

    state.adPreview = {
      creativeId: target.id,
      channel: CHANNEL_LABELS[target.targetChannel] ? target.targetChannel : 'meta_fb',
      expandedCopy: false,
      safeZone: false
    };
    renderAdPreviewModal();
  }

  function renderAdPreviewMockupHtml(c, p, chKey, expandedCopy, safeZone) {
    var imgUrl = c.imageUrl || (c.sourceImages && c.sourceImages[0] && c.sourceImages[0].url) || (p && p.productImageUrl) || '../image/placeholder.png';
    var isFallbackImg = !c.imageUrl;
    var adBody = buildAdReadyCopy(c, 'body') || '点击立即探索人气新品！';
    var headline = c.headline || (p && p.title) || c.title || '限时人气推荐';
    var cta = c.cta || '立即選購';
    var specs = getSpecsMap();
    var sp = specs[chKey] || DEFAULT_CHANNEL_SPECS.meta_fb;
    var foldLimit = (sp.copyRules && sp.copyRules.primaryMaxChars) || 125;
    var isLong = adBody.length > foldLimit;
    var shownCopy = (isLong && !expandedCopy) ? (adBody.slice(0, foldLimit) + '…') : adBody;
    var imgFallbackBadge = isFallbackImg ? '<span class="ptpv-img-tag">暂用商品图预览</span>' : '';
    var fo = (c.formatOptions && typeof c.formatOptions === 'object') ? c.formatOptions : {};
    var isCarousel = c.creativeType === 'carousel';
    var isVideo = c.creativeType === 'short_video';

    var safeZoneOverlay = '';
    if (safeZone) {
      if (chKey === 'tiktok') {
        safeZoneOverlay = '<div class="ptpv-sz-overlay is-tt">' +
          '<div class="ptpv-sz-top">顶部 14% 避让区</div>' +
          '<div class="ptpv-sz-right">右侧 15% 互动区</div>' +
          '<div class="ptpv-sz-bot">底部 25% 文案 / 按钮安全区</div>' +
        '</div>';
      } else if (chKey === 'meta_ig') {
        safeZoneOverlay = '<div class="ptpv-sz-overlay is-ig">' +
          '<div class="ptpv-sz-top">顶部 14% 账号栏安全区</div>' +
          '<div class="ptpv-sz-bot">底部 20% 行动按钮安全区</div>' +
        '</div>';
      } else {
        safeZoneOverlay = '<div class="ptpv-sz-overlay is-fb">' +
          '<div class="ptpv-sz-center">核心商品主体安全区（占比 ≥ 60% · 图面文字建议 &lt; 20%）</div>' +
        '</div>';
      }
    }

    if (chKey === 'tiktok') {
      return '<div class="ptpv-phone is-dark">' +
        '<div class="ptpv-notch"><span>9:41</span><span>5G · 100%</span></div>' +
        '<div class="ptpv-tt-stage">' +
          '<img class="ptpv-tt-bg" src="' + esc(imgUrl) + '" alt="TikTok 广告预览" data-act="zoom-look" data-url="' + esc(imgUrl) + '" data-key="' + esc(c.code) + '" data-title="广告配图原图预览">' +
          '<div class="ptpv-tt-scrim"></div>' +
          imgFallbackBadge +
          safeZoneOverlay +
          '<div class="ptpv-tt-rail">' +
            '<div class="ptpv-tt-av">逛</div>' +
            '<div class="ptpv-tt-ic"><b>♥</b><span>2.4k</span></div>' +
            '<div class="ptpv-tt-ic"><b>💬</b><span>168</span></div>' +
            '<div class="ptpv-tt-ic"><b>★</b><span>512</span></div>' +
            '<div class="ptpv-tt-ic"><b>↗</b><span>94</span></div>' +
          '</div>' +
          '<div class="ptpv-tt-info">' +
            '<div class="ptpv-tt-handle">@guangguang_tw <span class="ptpv-tt-ad">赞助</span></div>' +
            '<div class="ptpv-tt-caption">' + esc(shownCopy).replace(/\n/g, ' ') +
              (isLong ? ' <button type="button" class="ptpv-more-btn is-light" data-act="pt-pv-toggle-copy">' + (expandedCopy ? '收起' : '展开') + '</button>' : '') +
            '</div>' +
            '<div class="ptpv-tt-cta"><span>' + esc(cta) + '</span><span>›</span></div>' +
          '</div>' +
        '</div>' +
      '</div>';
    }

    if (chKey === 'meta_ig') {
      return '<div class="ptpv-phone">' +
        '<div class="ptpv-notch"><span>9:41</span><span>5G · 100%</span></div>' +
        '<div class="ptpv-ig-hd">' +
          '<div class="ptpv-ig-av">逛</div>' +
          '<div class="ptpv-ig-meta"><b>guangguang_official</b><span>赞助内容 · Sponsored</span></div>' +
          '<span class="ptpv-dots">•••</span>' +
        '</div>' +
        '<div class="ptpv-media-wrap is-4x5">' +
          '<img src="' + esc(imgUrl) + '" alt="Instagram 广告预览" data-act="zoom-look" data-url="' + esc(imgUrl) + '" data-key="' + esc(c.code) + '" data-title="广告配图原图预览">' +
          imgFallbackBadge +
          safeZoneOverlay +
        '</div>' +
        '<div class="ptpv-ig-cta-strip"><span>' + esc(cta) + '</span><span>›</span></div>' +
        '<div class="ptpv-ig-acts"><span>♡ &nbsp; 💬 &nbsp; ✈</span><span>🔖</span></div>' +
        '<div class="ptpv-ig-cap">' +
          '<b>guangguang_official</b> ' + esc(shownCopy).replace(/\n/g, '<br>') +
          (isLong ? ' <button type="button" class="ptpv-more-btn" data-act="pt-pv-toggle-copy">' + (expandedCopy ? '收起' : '更多') + '</button>' : '') +
        '</div>' +
      '</div>';
    }

    if (chKey === 'google_pmax') {
      return '<div class="ptpv-phone">' +
        '<div class="ptpv-notch"><span>9:41</span><span>5G · 100%</span></div>' +
        '<div class="ptpv-gp-card">' +
          '<div class="ptpv-media-wrap is-16x10">' +
            '<img src="' + esc(imgUrl) + '" alt="Google PMax 广告预览" data-act="zoom-look" data-url="' + esc(imgUrl) + '" data-key="' + esc(c.code) + '" data-title="广告配图原图预览">' +
            imgFallbackBadge +
            safeZoneOverlay +
          '</div>' +
          '<div class="ptpv-gp-bd">' +
            '<div class="ptpv-gp-top"><span class="ptpv-gp-badge">赞助</span><span>逛逛运动官方优选 · guangguang.tw</span></div>' +
            '<div class="ptpv-gp-title">' + esc(headline) + '</div>' +
            '<div class="ptpv-gp-desc">' + esc(shownCopy).replace(/\n/g, ' ') + '</div>' +
            '<div class="ptpv-gp-ft">' +
              (p && p.sellPrice ? '<span class="tnum">NT$' + fmtInt(p.sellPrice) + '</span>' : '<span>官方现货</span>') +
              '<span class="ptpv-gp-cta">' + esc(cta) + '</span>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>';
    }

    if (chKey === 'line_lap') {
      return '<div class="ptpv-phone">' +
        '<div class="ptpv-notch"><span>9:41</span><span>5G · 100%</span></div>' +
        '<div class="ptpv-line-card">' +
          '<div class="ptpv-line-hd">' +
            '<div class="ptpv-line-av">逛</div>' +
            '<div><b>逛逛运动官方旗舰</b><span>LINE 推廣 · 廣告</span></div>' +
          '</div>' +
          '<div class="ptpv-media-wrap is-1x1">' +
            '<img src="' + esc(imgUrl) + '" alt="LINE LAP 广告预览" data-act="zoom-look" data-url="' + esc(imgUrl) + '" data-key="' + esc(c.code) + '" data-title="广告配图原图预览">' +
            imgFallbackBadge +
            safeZoneOverlay +
          '</div>' +
          '<div class="ptpv-line-bd">' +
            '<div class="ptpv-line-title">' + esc(headline) + '</div>' +
            '<div class="ptpv-line-desc">' + esc(shownCopy).replace(/\n/g, ' ') + '</div>' +
            '<div class="ptpv-line-cta">' + esc(cta) + '</div>' +
          '</div>' +
        '</div>' +
      '</div>';
    }

    // Default: Facebook Mobile Feed (meta_fb) — 完整支持单图 / 轮播图 / 视频清晰展示
    var fbMediaHtml = '';
    if (isCarousel) {
      var pvSlides = getCreativeCarouselSlides(c);
      var carRatioCls = fo.aspectRatio === '4:5' ? 'is-4x5' : 'is-1x1';
      fbMediaHtml = '<div class="ptpv-fb-car-wrap">' +
        '<div class="ptpv-fb-car-track">' +
          pvSlides.map(function (sl, sIdx) {
            var slUrl = sl.imageUrl || imgUrl;
            var slHeadline = sl.headline || (headline + ' · #' + (sIdx + 1));
            var slDesc = sl.sellingPoint || sl.copy || '';
            return '<div class="ptpv-fb-car-card">' +
              '<div class="ptpv-media-wrap ' + carRatioCls + '">' +
                '<img src="' + esc(slUrl) + '" alt="第 ' + (sIdx + 1) + ' 张" data-act="zoom-look" data-url="' + esc(slUrl) + '" data-key="' + esc(c.code + ' #' + (sIdx + 1)) + '" data-title="轮播第 ' + (sIdx + 1) + ' 张预览">' +
                '<span class="ptpv-car-badge tnum">' + (sIdx + 1) + '/' + pvSlides.length + '</span>' +
              '</div>' +
              '<div class="ptpv-fb-car-bd">' +
                '<div class="ptpv-fb-car-hl">' + esc(slHeadline) + '</div>' +
                '<div class="ptpv-fb-car-sp">' + esc(slDesc) + '</div>' +
                '<div class="ptpv-fb-car-ft">' +
                  '<span class="ptpv-fb-domain">GUANGGUANG.TW</span>' +
                  '<span class="ptpv-fb-cta is-sm">' + esc(cta) + '</span>' +
                '</div>' +
              '</div>' +
            '</div>';
          }).join('') +
        '</div>' +
        '<div class="ptpv-fb-car-tip tnum">← 左右滑动查看全部 ' + pvSlides.length + ' 张轮播卡片（卖点位于对应图下方）→</div>' +
      '</div>';
    } else if (isVideo) {
      var vidRatioCls = fo.aspectRatio === '1:1' ? 'is-1x1' : (fo.aspectRatio === '16:9' ? 'is-16x10' : 'is-4x5');
      var vFirst3s = String(fo.first3sHook || c.hook || '').trim();
      fbMediaHtml = '<div class="ptpv-media-wrap ' + vidRatioCls + ' is-video">' +
        '<img src="' + esc(imgUrl) + '" alt="Facebook 视频广告预览" data-act="zoom-look" data-url="' + esc(imgUrl) + '" data-key="' + esc(c.code) + '" data-title="视频封面参考图">' +
        '<div class="ptpv-vid-scrim"></div>' +
        '<span class="ptpv-vid-play" aria-hidden="true">▶</span>' +
        '<span class="ptpv-vid-badge tnum">视频 · ' + (Number(fo.durationSec) || 15) + 's · ' + esc(fo.aspectRatio || '9:16') + '</span>' +
        (vFirst3s ? '<div class="ptpv-vid-first3s"><b>前 3 秒：</b>' + esc(vFirst3s) + '</div>' : '') +
        safeZoneOverlay +
      '</div>' +
      '<div class="ptpv-fb-bar">' +
        '<div class="ptpv-fb-bar-l">' +
          '<div class="ptpv-fb-domain">GUANGGUANG.TW</div>' +
          '<div class="ptpv-fb-headline">' + esc(headline) + '</div>' +
          (p && p.sellPrice ? '<div class="ptpv-fb-sub tnum">热卖现货 · NT$' + fmtInt(p.sellPrice) + '</div>' : '') +
        '</div>' +
        '<span class="ptpv-fb-cta">' + esc(cta) + '</span>' +
      '</div>';
    } else {
      var fbRatioCls = fo.aspectRatio === '1:1' ? 'is-1x1' : (fo.aspectRatio === '9:16' ? 'is-9x16-fit' : 'is-4x5');
      fbMediaHtml = '<div class="ptpv-media-wrap ' + fbRatioCls + '">' +
        '<img src="' + esc(imgUrl) + '" alt="Facebook 广告预览" data-act="zoom-look" data-url="' + esc(imgUrl) + '" data-key="' + esc(c.code) + '" data-title="广告配图原图预览">' +
        imgFallbackBadge +
        safeZoneOverlay +
      '</div>' +
      '<div class="ptpv-fb-bar">' +
        '<div class="ptpv-fb-bar-l">' +
          '<div class="ptpv-fb-domain">GUANGGUANG.TW</div>' +
          '<div class="ptpv-fb-headline">' + esc(headline) + '</div>' +
          (p && p.sellPrice ? '<div class="ptpv-fb-sub tnum">热卖现货 · NT$' + fmtInt(p.sellPrice) + '</div>' : '') +
        '</div>' +
        '<span class="ptpv-fb-cta">' + esc(cta) + '</span>' +
      '</div>';
    }

    return '<div class="ptpv-phone">' +
      '<div class="ptpv-notch"><span>9:41</span><span>5G · 100%</span></div>' +
      '<div class="ptpv-fb-hd">' +
        '<div class="ptpv-fb-av">逛</div>' +
        '<div class="ptpv-fb-meta"><b>逛逛运动 · 官方优选</b><span>赞助 · Sponsored · 公开</span></div>' +
        '<span class="ptpv-dots">•••</span>' +
      '</div>' +
      '<div class="ptpv-fb-copy">' +
        esc(shownCopy).replace(/\n/g, '<br>') +
        (isLong ? ' <button type="button" class="ptpv-more-btn" data-act="pt-pv-toggle-copy">' + (expandedCopy ? '收起' : '查看更多') + '</button>' : '') +
      '</div>' +
      fbMediaHtml +
      '<div class="ptpv-fb-social"><span>👍 赞</span><span>💬 评论</span><span>↗ 分享</span></div>' +
    '</div>';
  }

  function renderAdPreviewModal() {
    var cd = state.creativeDrawer;
    var pv = state.adPreview;
    if (!cd || !pv) return;
    var list = getFilteredCreatives(cd);
    if (!list.length) list = cd.creatives || [];
    var idx = list.findIndex(function (x) { return x.id === pv.creativeId; });
    if (idx < 0) {
      list = cd.creatives || [];
      idx = list.findIndex(function (x) { return x.id === pv.creativeId; });
    }
    if (idx < 0) {
      if (ctx.closeTopModal) ctx.closeTopModal();
      state.adPreview = null;
      return;
    }
    var c = list[idx];
    var p = cd.product || { id: cd.productId, title: '商品 #' + cd.productId };
    var chKey = CHANNEL_LABELS[pv.channel] ? pv.channel : (c.targetChannel || 'meta_fb');
    var specs = getSpecsMap();
    var sp = specs[chKey] || DEFAULT_CHANNEL_SPECS.meta_fb;
    var writable = canWrite();
    var stKey = normalizeCreativeStatus(c.status);
    var perfMeta = c.perfTier && PERF_TIER_META[c.perfTier] ? PERF_TIER_META[c.perfTier] : null;

    var adBody = buildAdReadyCopy(c, 'body');
    var primaryMax = (sp.copyRules && sp.copyRules.primaryMaxChars) || 125;
    var headlineMax = (sp.copyRules && sp.copyRules.headlineMaxChars) || 40;
    var bodyLen = adBody.length;
    var headLen = String(c.headline || '').trim().length;
    var imgBusy = cd.imgBusyId === c.id;
    var previewImgUrl = c.imageUrl || (c.sourceImages && c.sourceImages[0] && c.sourceImages[0].url) || (p && p.productImageUrl) || '';

    var quickBtn = '';
    if (writable) {
      if (stKey === 'draft' || stKey === 'rejected') {
        quickBtn = '<button type="button" class="btn btn-primary btn-xs" data-act="pt-cr-quick-status" data-id="' + esc(c.id) + '" data-v="approved">' + ico('check', 'sm') + ' 确认可用</button>';
      } else {
        quickBtn = '<span class="ptcr-approved-pill">' + ico('check', 'sm') + ' 已确认可用</span>' +
          '<button type="button" class="btn btn-ghost btn-xs" data-act="pt-cr-quick-status" data-id="' + esc(c.id) + '" data-v="rejected">淘汰</button>';
      }
    }

    var html = '<div class="modal-hd ptpv-hd">' +
      '<div class="ptpv-hd-l">' +
        '<span class="ptcr-code tnum">' + esc(c.code) + '</span>' +
        '<h3>广告版位预览 · ' + esc(c.title) + '</h3>' +
        '<span class="ptcr-meta-chip">' + esc(formatCreativeSpecTag(c)) + '</span>' +
      '</div>' +
      '<div class="ptpv-hd-r">' +
        '<div class="ptpv-pager tnum">' +
          '<button type="button" class="btn btn-ghost btn-xs" data-act="pt-pv-step" data-v="-1"' + (idx <= 0 ? ' disabled' : '') + ' title="上一条 (←)">' + ico('chevronLeft', 'sm') + ' 上一条</button>' +
          '<span>' + (idx + 1) + ' / ' + list.length + '</span>' +
          '<button type="button" class="btn btn-ghost btn-xs" data-act="pt-pv-step" data-v="1"' + (idx >= list.length - 1 ? ' disabled' : '') + ' title="下一条 (→)">下一条 ' + ico('chevronRight', 'sm') + '</button>' +
        '</div>' +
        '<button type="button" class="btn btn-subtle btn-icon sm" data-act="close-top-modal" title="关闭预览 (Esc)">' + ico('x', 'sm') + '</button>' +
      '</div>' +
    '</div>' +
    '<div class="ptpv-ctrl-bar">' +
      '<div class="ptpv-ch-tabs">' +
        CHANNEL_KEYS.map(function (k) {
          var isTarget = (c.targetChannel || 'meta_fb') === k;
          return '<button type="button" class="ptpv-ch-tab' + (chKey === k ? ' on' : '') + '" data-act="pt-pv-ch" data-v="' + k + '">' +
            esc(CHANNEL_LABELS[k]) + (isTarget ? ' <em>适配</em>' : '') +
          '</button>';
        }).join('') +
      '</div>' +
      '<div class="ptpv-ctrl-r">' +
        '<label class="ptpv-sz-chk"><input type="checkbox" id="ptpv_safezone"' + (pv.safeZone ? ' checked' : '') + '><span>安全区参考线</span></label>' +
        (previewImgUrl
          ? '<button type="button" class="btn btn-ghost btn-xs" data-act="zoom-look" data-url="' + esc(previewImgUrl) + '" data-key="' + esc(c.code) + '" data-title="广告配图原图预览">' + ico('eye', 'sm') + ' 查看原图</button>'
          : '') +
      '</div>' +
    '</div>' +
    '<div class="ptpv-body">' +
      '<div class="ptpv-stage">' +
        renderAdPreviewMockupHtml(c, p, chKey, pv.expandedCopy, pv.safeZone) +
        '<div class="ptpv-stage-hint">模拟 ' + esc(sp.label) + ' 移动端信息流排版效果（素材在商品测试确认并修正后，由人手动送入广告自动化流转供 Bot 取用）</div>' +
      '</div>' +
      '<aside class="ptpv-inspector">' +
        '<div class="ptpv-sec">' +
          '<div class="ptpv-sec-hd">渠道规范自检 · ' + esc(sp.label) + '</div>' +
          '<div class="ptpv-checks">' +
            '<div class="ptpv-chk-item ' + (bodyLen <= primaryMax ? 'is-ok' : 'is-warn') + '">' +
              '<b>' + (bodyLen <= primaryMax ? '✓' : '!') + '</b>' +
              '<div><span>广告正文 <strong class="tnum">' + bodyLen + ' / ' + primaryMax + ' 字</strong></span><em>' +
                (bodyLen <= primaryMax ? '首屏完整展示，不易触发折叠' : '超过首屏折叠线，建议确保前 ' + primaryMax + ' 字包含核心卖点与价格') +
              '</em></div>' +
            '</div>' +
            '<div class="ptpv-chk-item ' + (headLen > 0 && headLen <= headlineMax ? 'is-ok' : 'is-warn') + '">' +
              '<b>' + (headLen > 0 && headLen <= headlineMax ? '✓' : '!') + '</b>' +
              '<div><span>短标题 <strong class="tnum">' + headLen + ' / ' + headlineMax + ' 字</strong></span><em>' +
                (headLen <= headlineMax ? '符合 ' + esc(sp.label) + ' 标题长度规范' : '超出建议长度，移动端可能被截断') +
              '</em></div>' +
            '</div>' +
            '<div class="ptpv-chk-item ' + (c.imageUrl ? 'is-ok' : 'is-warn') + '">' +
              '<b>' + (c.imageUrl ? '✓' : '!') + '</b>' +
              '<div><span>广告图片 <strong>' + (c.imageUrl ? '已生成 AI 广告图' : '暂借用商品图预览') + '</strong></span><em>' +
                (c.imageUrl ? ('当前画幅：' + esc((c.formatOptions && c.formatOptions.aspectRatio) || '4:5')) : '可选操作：可按 Facebook 规范点击 AI 生图') +
              '</em></div>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="ptpv-sec">' +
          '<div class="ptpv-sec-hd">复制与导出广告素材</div>' +
          '<div class="ptpv-copy-grid">' +
            '<button type="button" class="btn btn-ghost btn-xs" data-act="pt-pv-copy-part" data-id="' + esc(c.id) + '" data-v="body">' + ico('copy', 'sm') + ' 复制广告正文</button>' +
            '<button type="button" class="btn btn-ghost btn-xs" data-act="pt-pv-copy-part" data-id="' + esc(c.id) + '" data-v="headline">' + ico('copy', 'sm') + ' 复制短标题</button>' +
            '<button type="button" class="btn btn-ghost btn-xs" data-act="pt-pv-copy-part" data-id="' + esc(c.id) + '" data-v="ad">' + ico('copy', 'sm') + ' 复制完整文案</button>' +
            (c.imageUrl
              ? '<button type="button" class="btn btn-ghost btn-xs" data-act="pt-cr-download-img" data-id="' + esc(c.id) + '">' + ico('download', 'sm') + ' 下载广告图</button>'
              : (writable && c.creativeType !== 'short_video'
                  ? '<button type="button" class="btn btn-ghost btn-xs" data-act="pt-cr-gen-img" data-id="' + esc(c.id) + '"' + (imgBusy ? ' disabled' : '') + '>' + ico('sparkles', 'sm') + (imgBusy ? ' 生图中…' : ' AI 生图') + '</button>'
                  : '')) +
          '</div>' +
        '</div>' +
        '<div class="ptpv-sec">' +
          '<div class="ptpv-sec-hd">广告素材状态</div>' +
          '<div class="ptpv-status-row">' +
            quickBtn +
            (writable
              ? '<select class="ptcr-status-sel is-' + esc(stKey) + '" data-pt-cr-status="' + esc(c.id) + '" title="切换素材状态">' +
                  Object.keys(CREATIVE_STATUS_META).map(function (k) {
                    return '<option value="' + k + '"' + (stKey === k ? ' selected' : '') + '>' + CREATIVE_STATUS_META[k].label + '</option>';
                  }).join('') +
                '</select>'
              : '<span class="ptcr-status-badge is-' + esc(stKey) + '">' + esc(CREATIVE_STATUS_META[stKey].label) + '</span>') +
            (perfMeta ? '<span class="tag ' + perfMeta.cls + '" title="由投放数据回路根据实际投放表现标记">' + esc(perfMeta.label) + '</span>' : '') +
          '</div>' +
        '</div>' +
      '</aside>' +
    '</div>';

    if (ctx.openTopModal) ctx.openTopModal(html, { cls: 'ptpv-modal' });
    else ctx.openModal(html, { wide: true });
  }

  /* ---------- 步骤 2 & 3：AI 提炼卖点信息 & 人工编辑确认（绝不自动触发） ---------- */
  function executeAiExtractBrief() {
    var cd = state.creativeDrawer;
    if (!cd || cd.briefExtracting) return;
    syncCreativeGenOptsFromDom();
    var selImgs = getDrawerSelectedSourceImages(cd);
    var hint = String(cd.briefHint || '').trim();

    if (!ctx.hasApi()) {
      var p = cd.product || { id: cd.productId, title: '测试商品 #' + cd.productId, sellPrice: 680 };
      var lines = [
        '【历史与基础信息】',
        (p.title || ('商品 #' + cd.productId)) + '；售价 NT$' + fmtInt(p.sellPrice || 680) + (p.catText ? ('；类目：' + p.catText) : ''),
        '',
        '【设计亮点】',
        '剪裁贴合日常穿搭与通勤需求，上身比例自然修身，易与衣橱基础款叠穿。',
        '',
        '【核心卖点】',
        '- 实穿百搭不挑人，单穿内搭皆可轻松驾驭',
        '- 细节走线与版型经得起近景检视，上身质感在线',
        '- 限时特惠价 NT$' + fmtInt(p.sellPrice || 680) + '，现货快速出货',
        (hint ? ('- 重点方向：' + hint) : '- 满足日常通勤、约会与休闲多场景穿搭需求'),
        '',
        '【材料与质感】',
        '选用亲肤舒适面料，兼顾手感与日常耐穿度，适合台湾日常气候实穿。'
      ].join('\n');
      cd.sellingBrief = {
        exists: true,
        productId: cd.productId,
        status: 'draft',
        content: lines,
        sourceImages: selImgs,
        aiMode: 'rule',
        confirmedBy: '',
        confirmedAt: '',
        updatedAt: nowStr()
      };
      cd.briefDraftText = lines;
      cd.briefDirty = false;
      syncCarouselDraftSlides(cd, { forceRefillPoints: true });
      renderCreativeDrawer({ skipSync: true });
      ctx.toast('已提炼商品卖点信息草稿，请编辑后点击「确认卖点信息」');
      return;
    }

    cd.briefExtracting = true;
    renderCreativeDrawer({ skipSync: true });
    ctx.api.aiExtractProductSellingBrief(cd.productId, {
      sourceImages: selImgs,
      hint: hint
    }).then(function (res) {
      if (!state.creativeDrawer || state.creativeDrawer.productId !== cd.productId) return;
      var cur = state.creativeDrawer;
      cur.briefExtracting = false;
      if (res.sellingBrief) {
        cur.sellingBrief = res.sellingBrief;
        cur.briefDraftText = res.sellingBrief.content || '';
        cur.briefDirty = false;
      }
      syncCarouselDraftSlides(cur, { forceRefillPoints: true });
      renderCreativeDrawer({ skipSync: true });
      ctx.toast((res.mode === 'live' ? 'AI 已提炼卖点信息草稿' : '已提炼商品卖点草稿') + (res.notice ? (' · ' + res.notice) : '，请审核编辑后点击「确认卖点信息」'));
    }).catch(function (err) {
      if (state.creativeDrawer) {
        state.creativeDrawer.briefExtracting = false;
        renderCreativeDrawer({ skipSync: true });
      }
      ctx.toast('AI 提炼卖点信息失败：' + ((err && err.message) || '未知错误'));
    });
  }

  function saveSellingBrief(wantConfirm) {
    var cd = state.creativeDrawer;
    if (!cd || cd.briefSaving) return;
    syncCreativeGenOptsFromDom();
    var content = String(cd.briefDraftText || '').trim();
    if (wantConfirm && content.length < 6) {
      ctx.toast('请先点击「AI 提炼信息」或填写至少 6 个字的卖点信息，再点击确认', 'warn');
      return;
    }
    var selImgs = getDrawerSelectedSourceImages(cd);

    if (!ctx.hasApi()) {
      var ts = nowStr();
      cd.sellingBrief = Object.assign({}, cd.sellingBrief || { productId: cd.productId }, {
        exists: true,
        status: wantConfirm ? 'confirmed' : 'draft',
        content: content,
        sourceImages: selImgs,
        confirmedBy: wantConfirm ? '素材人员' : '',
        confirmedAt: wantConfirm ? ts : '',
        updatedAt: ts
      });
      cd.briefDraftText = content;
      cd.briefDirty = false;
      if (selImgs.length && cd.genOpts.generationBasis === 'brief_only') {
        cd.genOpts.generationBasis = 'images_and_brief';
      } else if (!selImgs.length) {
        cd.genOpts.generationBasis = 'brief_only';
      }
      syncCarouselDraftSlides(cd, { forceRefillPoints: !!wantConfirm });
      renderCreativeDrawer({ skipSync: true });
      ctx.toast(wantConfirm ? '卖点信息已确认，右侧已解锁生成 Facebook 广告创意' : '已保存卖点草稿');
      return;
    }

    cd.briefSaving = true;
    renderCreativeDrawer({ skipSync: true });
    ctx.api.saveProductSellingBrief(cd.productId, {
      content: content,
      confirm: !!wantConfirm,
      sourceImages: selImgs
    }).then(function (res) {
      if (!state.creativeDrawer || state.creativeDrawer.productId !== cd.productId) return;
      var cur = state.creativeDrawer;
      cur.briefSaving = false;
      if (res.sellingBrief) {
        cur.sellingBrief = res.sellingBrief;
        cur.briefDraftText = res.sellingBrief.content || content;
        cur.briefDirty = false;
      }
      if (selImgs.length && cur.genOpts.generationBasis === 'brief_only') {
        cur.genOpts.generationBasis = 'images_and_brief';
      } else if (!selImgs.length) {
        cur.genOpts.generationBasis = 'brief_only';
      }
      syncCarouselDraftSlides(cur, { forceRefillPoints: !!wantConfirm });
      renderCreativeDrawer({ skipSync: true });
      ctx.toast(res.notice || (wantConfirm ? '卖点信息已确认，右侧已解锁生成广告创意' : '已保存卖点草稿'));
    }).catch(function (err) {
      if (state.creativeDrawer) {
        state.creativeDrawer.briefSaving = false;
        renderCreativeDrawer({ skipSync: true });
      }
      ctx.toast('保存卖点信息失败：' + ((err && err.message) || '未知错误'));
    });
  }

  function executeAiGenerateCreatives() {
    var cd = state.creativeDrawer;
    if (!cd || cd.generating) return;
    if (!isBriefConfirmed(cd)) {
      ctx.toast('卖点信息尚未确认，请先在左侧点击「确认卖点信息」后再生成广告创意', 'warn');
      return;
    }
    cd.genOpts.instruction = String(cd.genOpts.instruction || '').trim();
    var activeCh = resolveDrawerChannel(cd);
    var curType = GEN_TYPE_KEYS.indexOf(cd.genOpts.creativeType) > -1 ? cd.genOpts.creativeType : 'image_ad';
    var allSelImgs = getDrawerSelectedSourceImages(cd);
    var basisKey = GEN_BASIS_KEYS.indexOf(cd.genOpts.generationBasis) > -1
      ? cd.genOpts.generationBasis
      : (allSelImgs.length ? 'images_and_brief' : 'brief_only');
    if ((basisKey === 'images_only' || basisKey === 'images_and_brief') && !allSelImgs.length) {
      ctx.toast('当前生成依据需要源头原图，请先在左侧勾选原图，或改选「只取已确认卖点（不取原图）」', 'warn');
      return;
    }
    var selImgs = basisKey === 'brief_only' ? [] : allSelImgs;
    var fmtOpts = buildFormatOptionsFromGenOpts(cd.genOpts);
    var carSlides = curType === 'carousel' ? syncCarouselDraftSlides(cd) : [];
    var withImg = curType !== 'short_video' && !!cd.genOpts.withImage;

    if (!ctx.hasApi()) {
      ensureOfflineLoaded();
      var p = cd.product || { id: cd.productId, title: '测试商品 #' + cd.productId, sellPrice: 680 };
      var arr = state.offlineCreatives[cd.productId] || [];
      var specs = getSpecsMap();
      var sp = specs[activeCh] || DEFAULT_CHANNEL_SPECS[activeCh] || DEFAULT_CHANNEL_SPECS.meta_fb;
      var briefPts = parseBriefLinesClient(cd.briefDraftText || '');
      var primaryMax = (sp.copyRules && sp.copyRules.primaryMaxChars) || 125;
      var headMax = (sp.copyRules && sp.copyRules.headlineMaxChars) || 40;
      var imgDesc = basisKey === 'brief_only'
        ? '仅依据已确认卖点（不取原图）'
        : (basisKey === 'images_only'
          ? ('仅依据原图：' + selImgs.map(function (x) { return x.label; }).join('、'))
          : ('依据原图 ' + selImgs.map(function (x) { return x.label; }).join('、') + ' + 已确认卖点'));
      var titleTxt = '';
      var angleTxt = '';
      var hookTxt = '';
      var copyTxt = '';
      var visTxt = '';
      var savedSlides = [];
      if (curType === 'carousel') {
        var carCnt = Number(fmtOpts.carouselCount) || 4;
        titleTxt = carCnt + ' 张轮播 · ' + String(p.title || '').slice(0, 12);
        angleTxt = '轮播多视角卖点拆解';
        hookTxt = ''; // 图片类不显示单独开场钩子
        savedSlides = carSlides.map(function (sl, sIdx) {
          var point = String(sl.sellingPoint || '').trim() || briefPts[sIdx] || ('卖点亮点 #' + (sIdx + 1));
          return {
            index: sIdx + 1,
            imageUrl: basisKey === 'brief_only' ? '' : (sl.imageUrl || (selImgs[sIdx % Math.max(1, selImgs.length)] || {}).url || ''),
            sourceImageLabel: basisKey === 'brief_only' ? '' : (sl.sourceImageLabel || ''),
            sellingPoint: point,
            headline: (String(p.title || '').slice(0, 10) + ' · 卖点 ' + (sIdx + 1)).slice(0, headMax),
            copy: point
          };
        });
        copyTxt = (String(p.title || '').slice(0, 16) + ' ' + carCnt + ' 组实穿卖点逐张拆解，现享 NT$' + fmtInt(p.sellPrice || 680) + ' 现货速发，右滑查看每张图下方核心亮点！').slice(0, primaryMax);
        visTxt = '【' + sp.label + ' · 轮播 ' + carCnt + ' 张 · ' + (fmtOpts.aspectRatio || '1:1') + '】' + imgDesc;
      } else if (curType === 'short_video') {
        var durSec = Number(fmtOpts.durationSec) || 15;
        var first3s = String(fmtOpts.first3sHook || '').trim();
        titleTxt = durSec + 's 视频 · ' + String(p.title || '').slice(0, 12);
        angleTxt = '场景穿搭 / 卖点演示';
        hookTxt = first3s;
        copyTxt = '【0-3秒】' + (first3s || ('商品近景特写切入，清晰展示「' + String(p.title || '').slice(0, 10) + '」核心卖点')) +
          '\n【4-' + Math.max(6, durSec - 4) + '秒】展示材质细节、上身效果与已确认卖点' + (cd.genOpts.instruction ? ('（' + cd.genOpts.instruction + '）') : '') +
          '\n【最后 3 秒】限时 NT$' + fmtInt(p.sellPrice || 680) + ' 现货直发，点击立即选购！';
        visTxt = '【' + sp.label + ' · 视频 ' + durSec + 's · ' + (fmtOpts.aspectRatio || '9:16') + '】节奏：' + (fmtOpts.pacing || '快节奏种草') + '；字幕/配音：' + (fmtOpts.audioStyle || '繁中大字字幕 + 口播旁白') + '（' + imgDesc + '）';
      } else {
        titleTxt = '单图转化 · ' + String(p.title || '').slice(0, 12);
        angleTxt = '核心卖点 / 高清实拍';
        hookTxt = ''; // 图片类不显示单独开场钩子
        copyTxt = ((basisKey !== 'images_only' && briefPts[0]) ? (briefPts.slice(0, 2).join('，') + '。') : '剪裁立体显比例，日常百搭好驾驭。') +
          (cd.genOpts.instruction ? (cd.genOpts.instruction + '。') : '') +
          '限时特惠 NT$' + fmtInt(p.sellPrice || 680) + '，现货快速出货，点击下方立即选购！';
        copyTxt = copyTxt.slice(0, primaryMax);
        visTxt = '【' + sp.label + ' · 单图 ' + (fmtOpts.aspectRatio || '4:5') + '】' + imgDesc + (fmtOpts.styleNote ? ('；风格：' + fmtOpts.styleNote) : '；干净主视觉，商品主体突出');
      }
      arr.unshift({
        id: 'ptc_' + Date.now().toString(36),
        productId: cd.productId,
        code: 'CR-' + (1001 + arr.length),
        title: titleTxt,
        creativeType: curType,
        angle: angleTxt,
        hook: hookTxt,
        primaryCopy: copyTxt,
        headline: (String(p.title || '').slice(0, 14) + ' · NT$' + fmtInt(p.sellPrice || 680) + ' 限时特惠').slice(0, headMax),
        cta: (sp.ctaOptions && sp.ctaOptions[0]) || '立即選購',
        visualDirection: visTxt,
        imagePrompt: 'Clean commercial fashion ad photo for ' + (p.title || 'product') + ', ' + sp.label + ' ' + (fmtOpts.aspectRatio || '4:5'),
        imageUrl: withImg ? ((selImgs[0] && selImgs[0].url) || (basisKey !== 'brief_only' ? (p.productImageUrl || '') : '')) : '',
        sourceImages: selImgs,
        formatOptions: fmtOpts,
        generationBasis: basisKey,
        generationBasisLabel: (GEN_BASIS_META[basisKey] && GEN_BASIS_META[basisKey].label) || basisKey,
        briefSnapshot: basisKey === 'images_only' ? '' : String(cd.briefDraftText || ''),
        carouselSlides: savedSlides,
        targetChannel: activeCh,
        channelSpecSnapshot: getChannelSpecSummary([activeCh]),
        status: 'draft',
        perfTier: '',
        source: 'ai',
        aiMode: 'rule',
        score: 88,
        createdAt: nowStr(),
        updatedAt: nowStr()
      });
      state.offlineCreatives[cd.productId] = arr;
      cd.creatives = arr.slice();
      cd.statusFilter = 'all';
      cd.typeFilter = 'all';
      cd.kw = '';
      recalcOfflineSummary();
      saveOfflineState();
      renderCreativeDrawer({ scrollMainTop: true, skipSync: true });
      ctx.render();
      ctx.toast('已按 ' + (CHANNEL_LABELS[activeCh] || activeCh) + ' 格式生成 1 条「' + (CREATIVE_TYPE_LABELS[curType] || curType) + '」广告创意');
      return;
    }

    cd.generating = true;
    renderCreativeDrawer({ skipSync: true });
    ctx.api.aiGenerateProductCreatives(cd.productId, {
      channel: activeCh,
      channels: [activeCh],
      creativeType: curType,
      generationBasis: basisKey,
      count: 1,
      sourceImages: selImgs,
      formatOptions: fmtOpts,
      carouselSlides: carSlides,
      instruction: cd.genOpts.instruction,
      withImage: withImg,
      testItemId: cd.testItemId
    }).then(function (res) {
      if (!state.creativeDrawer || state.creativeDrawer.productId !== cd.productId) return;
      state.creativeDrawer.generating = false;
      state.creativeDrawer.creatives = Array.isArray(res.creatives) ? res.creatives : state.creativeDrawer.creatives;
      state.creativeDrawer.statusFilter = 'all';
      state.creativeDrawer.typeFilter = 'all';
      state.creativeDrawer.kw = '';
      if (res.summary) state.summary = res.summary;
      renderCreativeDrawer({ scrollMainTop: true, skipSync: true });
      fetchSets({ silentRender: true }).then(function () { if (ctx.isProductTestNav()) ctx.render(); });
      var imgTip = res.imageGeneratedCount ? ('（含 AI 广告图）') : '';
      var lbl = res.mode === 'live' ? 'AI 已生成 ' : '已按 Facebook 规范生成 ';
      ctx.toast(lbl + ((res.created && res.created.length) || 1) + ' 条广告创意' + imgTip + (res.notice ? ' · ' + res.notice : ''));
    }).catch(function (err) {
      if (state.creativeDrawer) {
        state.creativeDrawer.generating = false;
        renderCreativeDrawer({ skipSync: true });
      }
      ctx.toast('生成广告创意失败：' + ((err && err.message) || '未知错误'));
    });
  }

  function updateCreativeStatus(cid, nextCrSt) {
    var normSt = normalizeCreativeStatus(nextCrSt);
    if (!ctx.hasApi()) {
      var cd = state.creativeDrawer;
      if (cd) {
        (state.offlineCreatives[cd.productId] || []).forEach(function (c) {
          if (c.id === cid) { c.status = normSt; c.updatedAt = nowStr(); }
        });
        cd.creatives = (state.offlineCreatives[cd.productId] || []).slice();
        recalcOfflineSummary(); saveOfflineState(); renderCreativeDrawer(); ctx.render();
        if (state.adPreview && document.getElementById('adm-top-modal')) renderAdPreviewModal();
      }
      ctx.toast('已更新状态为「' + ((CREATIVE_STATUS_META[normSt] || {}).label || normSt) + '」');
      return;
    }
    ctx.api.updateProductCreative(cid, { status: normSt }).then(function (res) {
      if (state.creativeDrawer && res.creative) {
        state.creativeDrawer.creatives = state.creativeDrawer.creatives.map(function (c) { return c.id === cid ? res.creative : c; });
        if (res.summary) state.summary = res.summary;
        renderCreativeDrawer();
        if (state.adPreview && document.getElementById('adm-top-modal')) renderAdPreviewModal();
        fetchSets({ silentRender: true }).then(function () { if (ctx.isProductTestNav()) ctx.render(); });
      }
      ctx.toast('已更新状态为「' + ((CREATIVE_STATUS_META[normSt] || {}).label || normSt) + '」');
    }).catch(function (err) { ctx.toast('更新失败：' + ((err && err.message) || '')); });
  }

  /* ---------- 其他编辑弹窗（测试集编辑 / 批量配置渠道） ---------- */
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
      '<div class="modal-hd"><h3>批量设置投放渠道与状态（已选 ' + ids.length + ' 款）</h3><button type="button" class="btn btn-subtle btn-icon sm" data-act="close-modal">' + ico('x', 'sm') + '</button></div>' +
      '<div class="modal-bd"><div class="stack">' +
        '<p class="pg-m">渠道决定候选素材的画幅比例与文案长度；预算、出价、受众、考核止损与放量规则已统一移至「广告自动化流转」设置。</p>' +
        '<div class="f-row"><label>统一覆盖投放渠道（不勾选则保持各自渠道）</label>' +
          '<div class="pt-ch-chk-grid">' +
            CHANNEL_KEYS.map(function (k) {
              return '<label class="pt-ch-chk-item"><input type="checkbox" data-ptbk-ch="' + k + '"><span>' + esc(CHANNEL_LABELS[k]) + '</span></label>';
            }).join('') +
          '</div>' +
        '</div>' +
        '<div class="f-row"><label>统一测试状态（选填）</label><select class="sel" id="pt_bk_status">' +
          '<option value="">保持各自状态</option>' +
          Object.keys(ITEM_STATUS_META).map(function (k) { return '<option value="' + k + '">' + ITEM_STATUS_META[k].label + '</option>'; }).join('') +
        '</select></div>' +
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
      case 'pt-prod-send-adflow': {
        if (!pid || !window.GG_AD_AUTOMATION || typeof window.GG_AD_AUTOMATION.extractFromProductTest !== 'function') {
          return true;
        }
        var targetPidNum = Number(pid);
        var foundEntry = id ? findItemById(id) : null;
        if (!foundEntry) {
          for (var si = 0; si < state.sets.length && !foundEntry; si++) {
            var sItems = state.sets[si].items || [];
            for (var ii = 0; ii < sItems.length; ii++) {
              if (Number(sItems[ii].productId) === targetPidNum) {
                foundEntry = { set: state.sets[si], item: sItems[ii] };
                break;
              }
            }
          }
        }
        var cdNow = (state.creativeDrawer && Number(state.creativeDrawer.productId) === targetPidNum) ? state.creativeDrawer : null;
        var totalCnt = 0;
        var confirmedCnt = 0;
        var alreadyInFlow = false;
        var sentCntNow = 0;
        if (cdNow && Array.isArray(cdNow.creatives)) {
          totalCnt = cdNow.creatives.filter(function (c) { return normalizeCreativeStatus(c.status) !== 'rejected'; }).length;
          confirmedCnt = cdNow.creatives.filter(function (c) { return normalizeCreativeStatus(c.status) === 'approved'; }).length;
          sentCntNow = cdNow.creatives.filter(function (c) { return c.inAdFlow; }).length;
          alreadyInFlow = sentCntNow > 0 || Boolean(cdNow.adFlowStatus && cdNow.adFlowStatus.inAdFlow);
        } else if (foundEntry && foundEntry.item && foundEntry.item.creativeStats) {
          var cs = foundEntry.item.creativeStats;
          totalCnt = Number(cs.total) || 0;
          confirmedCnt = Number(cs.confirmed != null ? cs.confirmed : cs.approved) || 0;
          alreadyInFlow = Boolean(cs.inAdFlow);
          sentCntNow = Number(cs.sentToAdFlowCount) || 0;
        }

        if (totalCnt === 0 && !alreadyInFlow) {
          openCreativeDrawer(targetPidNum, (foundEntry && foundEntry.item && foundEntry.item.id) || id || '');
          if (ctx && ctx.toast) ctx.toast('请先为该商品生成候选素材，并标为「可用」后再送入广告流转', 'warn');
          return true;
        }
        if (confirmedCnt === 0 && !alreadyInFlow) {
          openCreativeDrawer(targetPidNum, (foundEntry && foundEntry.item && foundEntry.item.id) || id || '');
          if (ctx && ctx.toast) ctx.toast('该商品尚无「可用」候选素材，请先确认可用素材后再送入广告流转', 'warn');
          return true;
        }
        if (alreadyInFlow && confirmedCnt <= sentCntNow && confirmedCnt > 0) {
          ctx.closeModal();
          if (typeof window.GG_AD_AUTOMATION.focusProductInAdFlow === 'function') {
            window.GG_AD_AUTOMATION.focusProductInAdFlow(targetPidNum);
          } else if (typeof ctx.jumpToAdAutomation === 'function') {
            ctx.jumpToAdAutomation();
          }
          return true;
        }

        ctx.closeModal();
        window.GG_AD_AUTOMATION.extractFromProductTest({
          productIds: [targetPidNum],
          onlyApproved: true
        }, true).then(function () {
          fetchSets({ silent: true, silentRender: true });
        }).catch(function () {});
        return true;
      }
      case 'pt-toggle-set':
        if (id) {
          state.viewTab = 'sets';
          if (state.expandedSets[id]) delete state.expandedSets[id];
          else state.expandedSets[id] = true;
          ctx.render();
        }
        return true;
      case 'pt-toggle-all-sets': {
        var fSets = getFilteredSets();
        if (v === 'collapse') {
          state.expandedSets = {};
        } else {
          fSets.forEach(function (s) { state.expandedSets[s.id] = true; });
        }
        ctx.render();
        return true;
      }
      case 'pt-select-set':
        state.viewTab = 'sets';
        if (id) state.expandedSets[id] = true;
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
        var sVal = (document.getElementById('pt_bk_status') || {}).value;
        if (sVal) patch.status = sVal;
        if (Object.keys(patch).length <= 1) { ctx.toast('请至少勾选投放渠道或选择测试状态'); return true; }
        if (!ctx.hasApi()) {
          bIds.forEach(function (iid) {
            var f = findItemById(iid);
            if (!f) return;
            if (patch.channels) { f.item.channels = patch.channels.slice(); f.item.channel = patch.channels[0]; }
            if (patch.status) f.item.status = patch.status;
          });
          recalcOfflineSummary(); saveOfflineState(); state.checked = {}; ctx.closeModal(); ctx.render(); ctx.toast('批量设置已生效');
          return true;
        }
        ctx.api.bulkUpdateProductTestItems(patch).then(function (res) {
          applyServerPayload(res);
          state.checked = {};
          ctx.closeModal();
          ctx.render();
          ctx.toast('已批量更新 ' + (res.updatedCount || bIds.length) + ' 款商品的渠道 / 状态');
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
      /* ---------- 创意库抽屉 & 卖点提炼确认 & 广告预览事件 ---------- */
      case 'pt-open-creatives':
        openCreativeDrawer(pid, id || '');
        return true;
      case 'pt-br-ai-extract':
        executeAiExtractBrief();
        return true;
      case 'pt-br-save-draft':
        saveSellingBrief(false);
        return true;
      case 'pt-br-confirm':
        saveSellingBrief(true);
        return true;
      case 'pt-cr-toggle-orig-img': {
        var cdImg = state.creativeDrawer;
        var imgUrl = el.getAttribute('data-url');
        if (cdImg && imgUrl) {
          syncCreativeGenOptsFromDom();
          if (!cdImg.genOpts.selectedImageUrls) cdImg.genOpts.selectedImageUrls = {};
          if (cdImg.genOpts.selectedImageUrls[imgUrl]) delete cdImg.genOpts.selectedImageUrls[imgUrl];
          else cdImg.genOpts.selectedImageUrls[imgUrl] = true;
          var nowSel = getDrawerSelectedSourceImages(cdImg);
          if (nowSel.length > 0 && cdImg.genOpts.generationBasis === 'brief_only') {
            cdImg.genOpts.generationBasis = 'images_and_brief';
          } else if (nowSel.length === 0) {
            cdImg.genOpts.generationBasis = 'brief_only';
          }
          syncCarouselDraftSlides(cdImg);
          renderCreativeDrawer({ skipSync: true });
        }
        return true;
      }
      case 'pt-cr-img-sel-top4': {
        var cdT4 = state.creativeDrawer;
        if (cdT4) {
          syncCreativeGenOptsFromDom();
          var allOrig = getDrawerOriginalImages(cdT4);
          var nextMap = {};
          allOrig.slice(0, 4).forEach(function (img) { nextMap[img.url] = true; });
          cdT4.genOpts.selectedImageUrls = nextMap;
          if (allOrig.length > 0 && cdT4.genOpts.generationBasis === 'brief_only') {
            cdT4.genOpts.generationBasis = 'images_and_brief';
          }
          syncCarouselDraftSlides(cdT4);
          renderCreativeDrawer({ skipSync: true });
        }
        return true;
      }
      case 'pt-cr-img-sel-clear': {
        var cdClr = state.creativeDrawer;
        if (cdClr) {
          syncCreativeGenOptsFromDom();
          cdClr.genOpts.selectedImageUrls = {};
          cdClr.genOpts.generationBasis = 'brief_only';
          syncCarouselDraftSlides(cdClr);
          renderCreativeDrawer({ skipSync: true });
        }
        return true;
      }
      case 'pt-cr-pick-basis': {
        var cdBs = state.creativeDrawer;
        if (cdBs && v && GEN_BASIS_KEYS.indexOf(v) > -1) {
          syncCreativeGenOptsFromDom();
          cdBs.genOpts.generationBasis = v;
          syncCarouselDraftSlides(cdBs);
          renderCreativeDrawer({ skipSync: true });
        }
        return true;
      }
      case 'pt-cr-split-brief': {
        var cdSp = state.creativeDrawer;
        if (cdSp) {
          syncCreativeGenOptsFromDom();
          syncCarouselDraftSlides(cdSp, { forceRefillPoints: true });
          renderCreativeDrawer({ skipSync: true });
          ctx.toast('已将已确认卖点重新拆解到各张轮播图下方');
        }
        return true;
      }
      case 'pt-cr-pick-type': {
        var cdTp = state.creativeDrawer;
        if (cdTp && v && GEN_TYPE_KEYS.indexOf(v) > -1) {
          syncCreativeGenOptsFromDom();
          cdTp.genOpts.creativeType = v;
          if (v === 'carousel') syncCarouselDraftSlides(cdTp);
          renderCreativeDrawer({ skipSync: true });
        }
        return true;
      }
      case 'pt-cr-vid-dur': {
        var cdVd = state.creativeDrawer;
        if (cdVd) {
          syncCreativeGenOptsFromDom();
          var durVal = Math.max(5, Math.min(90, Number(v) || 15));
          cdVd.genOpts.videoDuration = durVal;
          renderCreativeDrawer({ skipSync: true });
        }
        return true;
      }
      case 'pt-cr-send-one': {
        var cdOne = state.creativeDrawer;
        if (!id || !window.GG_AD_AUTOMATION) return true;
        var hitOne = cdOne && (cdOne.creatives || []).find(function (c) { return c.id === id; });
        if (!hitOne) return true;
        if (normalizeCreativeStatus(hitOne.status) !== 'approved') {
          ctx.toast('请先将此条素材标为「可用」，再手动送入广告自动化流转', 'warn');
          return true;
        }
        if (hitOne.inAdFlow) {
          ctx.closeModal();
          if (typeof window.GG_AD_AUTOMATION.focusProductInAdFlow === 'function') {
            window.GG_AD_AUTOMATION.focusProductInAdFlow(hitOne.productId, hitOne.id);
          } else if (typeof ctx.jumpToAdAutomation === 'function') {
            ctx.jumpToAdAutomation();
          }
          return true;
        }
        if (typeof window.GG_AD_AUTOMATION.extractFromProductTest === 'function') {
          window.GG_AD_AUTOMATION.extractFromProductTest({
            creativeIds: [hitOne.id],
            onlyApproved: true
          }, false).then(function () {
            if (state.creativeDrawer && state.creativeDrawer.productId === hitOne.productId) {
              openCreativeDrawer(hitOne.productId, state.creativeDrawer.testItemId);
            }
            fetchSets({ silent: true, silentRender: true }).then(function () { if (ctx.isProductTestNav()) ctx.render(); });
          }).catch(function () {});
        }
        return true;
      }
      case 'pt-cr-ai-gen':
        openGenerateConfirmModal();
        return true;
      case 'pt-cr-confirm-gen': {
        var cdCfg = state.creativeDrawer;
        if (cdCfg) {
          var cfmImgEl = document.getElementById('ptcr_cfm_img');
          if (cfmImgEl) cdCfg.genOpts.withImage = !!cfmImgEl.checked;
        }
        if (ctx.closeTopModal) ctx.closeTopModal();
        executeAiGenerateCreatives();
        return true;
      }
      case 'pt-top-confirm-ok': {
        var fn = state.pendingTopConfirm;
        state.pendingTopConfirm = null;
        if (ctx.closeTopModal) ctx.closeTopModal();
        if (typeof fn === 'function') fn();
        return true;
      }
      case 'pt-cr-preview-ad':
        openAdPreviewModal(id || '');
        return true;
      case 'pt-pv-ch':
        if (state.adPreview && v) {
          state.adPreview.channel = v;
          state.adPreview.expandedCopy = false;
          renderAdPreviewModal();
        }
        return true;
      case 'pt-pv-step': {
        var cdS = state.creativeDrawer;
        var pvS = state.adPreview;
        if (!cdS || !pvS) return true;
        var pvList = getFilteredCreatives(cdS);
        if (!pvList.length) pvList = cdS.creatives || [];
        var curIdx = pvList.findIndex(function (x) { return x.id === pvS.creativeId; });
        var delta = Number(v) || 0;
        var nextIdx = curIdx + delta;
        if (nextIdx >= 0 && nextIdx < pvList.length) {
          var nextCr = pvList[nextIdx];
          pvS.creativeId = nextCr.id;
          pvS.channel = CHANNEL_LABELS[nextCr.targetChannel] ? nextCr.targetChannel : pvS.channel;
          pvS.expandedCopy = false;
          renderAdPreviewModal();
        }
        return true;
      }
      case 'pt-pv-toggle-copy':
        if (state.adPreview) {
          state.adPreview.expandedCopy = !state.adPreview.expandedCopy;
          renderAdPreviewModal();
        }
        return true;
      case 'pt-pv-copy-part': {
        var cdP = state.creativeDrawer;
        var hitP = cdP && (cdP.creatives || []).find(function (c) { return c.id === id; });
        if (hitP && ctx.copyText) {
          var partMode = v || 'ad';
          var txtP = buildAdReadyCopy(hitP, partMode);
          var lblP = partMode === 'body' ? '广告正文' : (partMode === 'headline' ? '广告短标题' : '完整投放文案');
          if (txtP) ctx.copyText(txtP, hitP.code + ' ' + lblP);
          else ctx.toast('该字段暂无内容');
        }
        return true;
      }
      case 'pt-cr-download-img': {
        var cdDl = state.creativeDrawer;
        var hitDl = cdDl && (cdDl.creatives || []).find(function (c) { return c.id === id; });
        downloadCreativeImage(hitDl);
        return true;
      }
      case 'pt-cr-right-tab':
      case 'pt-cr-side-tab':
        if (state.creativeDrawer) {
          if (state.creativeDrawer.rightTab !== 'manual') syncCreativeGenOptsFromDom();
          state.creativeDrawer.rightTab = v === 'manual' ? 'manual' : 'ai';
          renderCreativeDrawer({ skipSync: true });
        }
        return true;
      case 'pt-cr-toggle-manual':
        if (state.creativeDrawer) {
          if (state.creativeDrawer.rightTab !== 'manual') syncCreativeGenOptsFromDom();
          state.creativeDrawer.rightTab = state.creativeDrawer.rightTab === 'manual' ? 'ai' : 'manual';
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
          return normalizeCreativeStatus(c.status) === 'approved';
        });
        if (!ready.length) { ctx.toast('暂无已确认「可用」的广告素材'); return true; }
        var batchText = ready.map(function (hit) {
          var stLbl = (CREATIVE_STATUS_META[normalizeCreativeStatus(hit.status)] || {}).label || '可用';
          var chLbl = CHANNEL_LABELS[hit.targetChannel] || hit.targetChannel || 'Facebook';
          return '=== ' + hit.code + ' · ' + (hit.title || '') + ' [' + stLbl + ' / ' + chLbl + '] ===\n' + buildAdReadyCopy(hit, 'ad');
        }).join('\n\n');
        ctx.copyText(batchText, ready.length + ' 条可用广告素材文案');
        return true;
      }
      case 'pt-cr-create-manual': {
        var cd = state.creativeDrawer;
        if (!cd) return true;
        var title = ((document.getElementById('ptcr_m_title') || {}).value || '').trim();
        if (!title) { ctx.toast('请输入创意名称'); return true; }
        var chSel = (document.getElementById('ptcr_m_ch') || {}).value || 'meta_fb';
        var manType = (document.getElementById('ptcr_m_type') || {}).value || 'image_ad';
        var manIsImgLike = manType === 'image_ad' || manType === 'carousel';
        var manSelImgs = getDrawerSelectedSourceImages(cd);
        var manBasis = manSelImgs.length
          ? (isBriefConfirmed(cd) ? 'images_and_brief' : 'images_only')
          : 'brief_only';
        var manFmtOpts = manType === 'carousel'
          ? { carouselCount: Number(cd.genOpts.carouselCount) || 4, aspectRatio: cd.genOpts.carouselRatio || '1:1' }
          : (manType === 'short_video'
            ? { durationSec: Number(cd.genOpts.videoDuration) || 15, aspectRatio: cd.genOpts.videoRatio || '9:16', first3sHook: String(cd.genOpts.videoFirst3s || '').trim(), pacing: cd.genOpts.videoPacing || '快节奏种草', audioStyle: cd.genOpts.videoAudio || '繁中大字字幕 + 口播旁白' }
            : { aspectRatio: cd.genOpts.singleRatio || '4:5' });
        var manSlides = manType === 'carousel' ? syncCarouselDraftSlides(cd) : [];
        var body = {
          title: title,
          creativeType: manType,
          angle: ((document.getElementById('ptcr_m_angle') || {}).value || '').trim(),
          hook: manIsImgLike ? '' : ((document.getElementById('ptcr_m_hook') || {}).value || '').trim(),
          headline: ((document.getElementById('ptcr_m_headline') || {}).value || '').trim(),
          cta: ((document.getElementById('ptcr_m_cta') || {}).value || '立即選購').trim(),
          primaryCopy: ((document.getElementById('ptcr_m_copy') || {}).value || '').trim(),
          visualDirection: ((document.getElementById('ptcr_m_vis') || {}).value || '').trim(),
          imageUrl: ((document.getElementById('ptcr_m_img') || {}).value || '').trim(),
          sourceImages: manSelImgs,
          formatOptions: manFmtOpts,
          generationBasis: manBasis,
          briefSnapshot: String(cd.briefDraftText || '').trim(),
          carouselSlides: manSlides,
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
          cd.rightTab = 'ai';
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
          state.creativeDrawer.rightTab = 'ai';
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
        var origCr = (cdE.creatives || []).find(function (c) { return c.id === id; }) || {};
        var editCh = (document.getElementById('ptcr_e_ch') || {}).value || 'meta_fb';
        var editType = (document.getElementById('ptcr_e_type') || {}).value || origCr.creativeType || 'image_ad';
        var editIsImgLike = editType === 'image_ad' || editType === 'carousel';
        var nextFmtOpts = Object.assign({}, (origCr.formatOptions && typeof origCr.formatOptions === 'object') ? origCr.formatOptions : {});
        var eRatioEl = document.getElementById('ptcr_e_ratio');
        if (eRatioEl && eRatioEl.value) nextFmtOpts.aspectRatio = eRatioEl.value;
        var eCarCntEl = document.getElementById('ptcr_e_car_cnt');
        if (eCarCntEl && eCarCntEl.value) nextFmtOpts.carouselCount = Math.max(2, Math.min(10, Number(eCarCntEl.value) || 4));
        var eVidDurEl = document.getElementById('ptcr_e_vid_dur');
        if (eVidDurEl && eVidDurEl.value) nextFmtOpts.durationSec = Math.max(5, Math.min(90, Number(eVidDurEl.value) || 15));
        var eVidPacingEl = document.getElementById('ptcr_e_vid_pacing');
        if (eVidPacingEl) nextFmtOpts.pacing = eVidPacingEl.value.trim();

        var eHookVal = editIsImgLike ? '' : (((document.getElementById('ptcr_e_hook') || {}).value || '').trim());
        if (editType === 'short_video') {
          nextFmtOpts.first3sHook = eHookVal;
        }

        var nextCarSlides;
        if (editType === 'carousel') {
          var baseSlides = getCreativeCarouselSlides(origCr);
          var slideEls = document.querySelectorAll('[data-ptcr-e-slide]');
          if (slideEls && slideEls.length) {
            nextCarSlides = baseSlides.map(function (sl, sIdx) {
              var foundEl = null;
              for (var k = 0; k < slideEls.length; k++) {
                if (Number(slideEls[k].getAttribute('data-ptcr-e-slide')) === sIdx) { foundEl = slideEls[k]; break; }
              }
              var spTxt = foundEl ? foundEl.value.trim() : (sl.sellingPoint || '');
              return Object.assign({}, sl, { index: sIdx + 1, sellingPoint: spTxt, copy: spTxt });
            });
          } else {
            nextCarSlides = baseSlides;
          }
        }

        var patchCr = {
          title: ((document.getElementById('ptcr_e_title') || {}).value || '').trim(),
          creativeType: editType,
          angle: ((document.getElementById('ptcr_e_angle') || {}).value || '').trim(),
          targetChannel: editCh,
          channelSpecSnapshot: getChannelSpecSummary([editCh]),
          hook: eHookVal,
          headline: ((document.getElementById('ptcr_e_headline') || {}).value || '').trim(),
          cta: ((document.getElementById('ptcr_e_cta') || {}).value || '').trim(),
          primaryCopy: ((document.getElementById('ptcr_e_copy') || {}).value || '').trim(),
          visualDirection: ((document.getElementById('ptcr_e_vis') || {}).value || '').trim(),
          imageUrl: ((document.getElementById('ptcr_e_img') || {}).value || '').trim(),
          imagePrompt: ((document.getElementById('ptcr_e_prompt') || {}).value || '').trim(),
          formatOptions: nextFmtOpts
        };
        if (nextCarSlides !== undefined) patchCr.carouselSlides = nextCarSlides;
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
          ctx.copyText(buildAdReadyCopy(hit, 'ad'), hit.code + ' 广告素材文案');
        }
        return true;
      }
      case 'pt-cr-gen-img': {
        var cdI = state.creativeDrawer;
        if (!cdI || cdI.imgBusyId) return true;
        var targetCr = (cdI.creatives || []).find(function (c) { return c.id === id; });
        var doGenImg = function () {
          if (!ctx.hasApi()) {
            ctx.toast('AI 生图需在服务端并配置 AI 中转站生图模型后使用');
            return;
          }
          cdI.imgBusyId = id;
          renderCreativeDrawer();
          if (state.adPreview && document.getElementById('adm-top-modal')) renderAdPreviewModal();
          ctx.api.generateProductCreativeImage(id, {}).then(function (res) {
            if (!state.creativeDrawer) return;
            state.creativeDrawer.imgBusyId = '';
            if (res.creative) {
              state.creativeDrawer.creatives = state.creativeDrawer.creatives.map(function (c) { return c.id === id ? res.creative : c; });
            }
            renderCreativeDrawer();
            if (state.adPreview && document.getElementById('adm-top-modal')) renderAdPreviewModal();
            ctx.toast('已按 Facebook 标准生成 AI 广告图片');
          }).catch(function (err) {
            if (state.creativeDrawer) {
              state.creativeDrawer.imgBusyId = '';
              renderCreativeDrawer();
              if (state.adPreview && document.getElementById('adm-top-modal')) renderAdPreviewModal();
            }
            ctx.toast('AI 生图失败：' + ((err && err.message) || '未知错误'));
          });
        };
        if (targetCr && targetCr.imageUrl) {
          openTopConfirm({
            title: '确认重新生成广告图片？',
            message: '将为「' + targetCr.code + ' ' + (targetCr.title || '') + '」按当前画幅标准重新生成 AI 广告图片。',
            detail: '重新生成会覆盖当前已有图片，并消耗一次 AI 生图模型调用。',
            confirmText: '确认重新生成',
            danger: false,
            onConfirm: doGenImg
          });
        } else {
          doGenImg();
        }
        return true;
      }
      case 'pt-cr-del': {
        var cdD = state.creativeDrawer;
        if (!cdD) return true;
        var delHit = (cdD.creatives || []).find(function (c) { return c.id === id; });
        openTopConfirm({
          title: '确认删除此条广告创意？',
          message: '即将删除「' + ((delHit && (delHit.code + ' ' + delHit.title)) || '所选素材') + '」。',
          detail: '删除后不可恢复，但不会影响该商品的其余创意与已确认卖点信息。',
          confirmText: '确认删除',
          danger: true,
          onConfirm: function () {
            if (!state.creativeDrawer) return;
            if (!ctx.hasApi()) {
              state.offlineCreatives[cdD.productId] = (state.offlineCreatives[cdD.productId] || []).filter(function (c) { return c.id !== id; });
              cdD.creatives = state.offlineCreatives[cdD.productId].slice();
              recalcOfflineSummary(); saveOfflineState();
              renderCreativeDrawer(); ctx.render(); ctx.toast('已删除广告创意');
              return;
            }
            ctx.api.deleteProductCreative(id).then(function (res) {
              if (!state.creativeDrawer) return;
              state.creativeDrawer.creatives = state.creativeDrawer.creatives.filter(function (c) { return c.id !== id; });
              if (res.summary) state.summary = res.summary;
              renderCreativeDrawer();
              fetchSets({ silentRender: true }).then(function () { if (ctx.isProductTestNav()) ctx.render(); });
              ctx.toast('已删除广告创意');
            }).catch(function (err) { ctx.toast('删除失败：' + ((err && err.message) || '')); });
          }
        });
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
    if (t.id === 'ptcr_brief_content' && state.creativeDrawer) {
      var cdBc = state.creativeDrawer;
      cdBc.briefDraftText = t.value;
      var wasConf = !!(cdBc.sellingBrief && cdBc.sellingBrief.status === 'confirmed');
      var dirtyNow = wasConf && t.value.trim() !== String(cdBc.sellingBrief.content || '').trim();
      if (cdBc.briefDirty !== dirtyNow) {
        cdBc.briefDirty = dirtyNow;
        renderCreativeDrawer({ skipSync: true });
      }
      return true;
    }
    if (t.hasAttribute('data-ptcr-slide-img') && state.creativeDrawer) {
      syncCreativeGenOptsFromDom();
      renderCreativeDrawer({ skipSync: true });
      return true;
    }
    if (
      (t.id === 'ptcr_gen_car_cnt' || t.id === 'ptcr_gen_car_ratio' ||
       t.id === 'ptcr_gen_single_ratio' || t.id === 'ptcr_gen_vid_dur' ||
       t.id === 'ptcr_gen_vid_ratio' || t.id === 'ptcr_gen_vid_pacing' ||
       t.id === 'ptcr_gen_vid_audio') && state.creativeDrawer
    ) {
      syncCreativeGenOptsFromDom();
      if (t.id === 'ptcr_gen_car_cnt') {
        syncCarouselDraftSlides(state.creativeDrawer);
      }
      if (
        t.id === 'ptcr_gen_car_cnt' || t.id === 'ptcr_gen_car_ratio' ||
        t.id === 'ptcr_gen_single_ratio' || t.id === 'ptcr_gen_vid_dur' ||
        t.id === 'ptcr_gen_vid_ratio'
      ) {
        renderCreativeDrawer({ skipSync: true });
      }
      return true;
    }
    if (t.id === 'ptcr_gen_img' && state.creativeDrawer) {
      state.creativeDrawer.genOpts.withImage = !!t.checked;
      if (t.parentElement) t.parentElement.classList.toggle('is-on', !!t.checked);
      renderCreativeDrawer({ skipSync: true });
      return true;
    }
    if (t.id === 'ptcr_cfm_img' && state.creativeDrawer) {
      state.creativeDrawer.genOpts.withImage = !!t.checked;
      if (t.parentElement) t.parentElement.classList.toggle('is-on', !!t.checked);
      var mainImgChk = document.getElementById('ptcr_gen_img');
      if (mainImgChk) {
        mainImgChk.checked = !!t.checked;
        if (mainImgChk.parentElement) mainImgChk.parentElement.classList.toggle('is-on', !!t.checked);
      }
      return true;
    }
    if (t.id === 'ptpv_safezone' && state.adPreview) {
      state.adPreview.safeZone = !!t.checked;
      renderAdPreviewModal();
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
    if (t.hasAttribute('data-pt-set-item-filter')) {
      var fk = t.getAttribute('data-pt-set-item-filter');
      var fSid = t.getAttribute('data-set-id');
      if (fSid) {
        var sf = getSetItemFilter(fSid);
        sf[fk] = t.value;
        ctx.render();
      }
      return true;
    }
    if (t.hasAttribute('data-pt-set-chk-all')) {
      var chkSid = t.getAttribute('data-pt-set-chk-all');
      var targetS = state.sets.find(function (x) { return x.id === chkSid; });
      if (targetS) {
        getSetFilteredItems(targetS).forEach(function (it) {
          if (t.checked) state.checked[it.id] = true;
          else delete state.checked[it.id];
        });
        ctx.render();
      }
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
        applyServerPayload(res, state.expandedSets[sid] ? sid : '');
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

  function handleKeydown(e, key) {
    if (!state.adPreview || !state.creativeDrawer) return false;
    var pvModal = document.querySelector('#adm-top-modal .ptpv-modal');
    if (!pvModal) return false;
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      e.preventDefault();
      var pvList = getFilteredCreatives(state.creativeDrawer);
      if (!pvList.length) pvList = state.creativeDrawer.creatives || [];
      var idx = pvList.findIndex(function (x) { return x.id === state.adPreview.creativeId; });
      var nextIdx = idx + (key === 'ArrowRight' ? 1 : -1);
      if (nextIdx >= 0 && nextIdx < pvList.length) {
        var nextCr = pvList[nextIdx];
        state.adPreview.creativeId = nextCr.id;
        state.adPreview.channel = CHANNEL_LABELS[nextCr.targetChannel] ? nextCr.targetChannel : state.adPreview.channel;
        state.adPreview.expandedCopy = false;
        renderAdPreviewModal();
      }
      return true;
    }
    return false;
  }

  function handleInput(t) {
    if (!t) return false;
    if (t.id === 'ptcr_brief_content' && state.creativeDrawer) {
      var cdB = state.creativeDrawer;
      cdB.briefDraftText = t.value;
      if (cdB.sellingBrief && cdB.sellingBrief.status === 'confirmed') {
        cdB.briefDirty = t.value.trim() !== String(cdB.sellingBrief.content || '').trim();
      }
      return true;
    }
    if (t.id === 'ptcr_brief_hint' && state.creativeDrawer) {
      state.creativeDrawer.briefHint = t.value;
      return true;
    }
    if (t.hasAttribute('data-ptcr-slide-sp') && state.creativeDrawer && state.creativeDrawer.genOpts && Array.isArray(state.creativeDrawer.genOpts.carouselSlides)) {
      var slIdx = Number(t.getAttribute('data-ptcr-slide-sp'));
      if (state.creativeDrawer.genOpts.carouselSlides[slIdx]) {
        state.creativeDrawer.genOpts.carouselSlides[slIdx].sellingPoint = t.value;
      }
      return true;
    }
    if (t.id === 'ptcr_search_kw' && state.creativeDrawer) {
      state.creativeDrawer.kw = t.value;
      refreshCreativeFeedOnly();
      return true;
    }
    if (t.id === 'ptcr_gen_inst' && state.creativeDrawer && state.creativeDrawer.genOpts) {
      state.creativeDrawer.genOpts.instruction = t.value;
      return true;
    }
    if (t.id === 'ptcr_gen_single_style' && state.creativeDrawer && state.creativeDrawer.genOpts) {
      state.creativeDrawer.genOpts.singleStyle = t.value;
      return true;
    }
    if (t.id === 'ptcr_gen_car_plan' && state.creativeDrawer && state.creativeDrawer.genOpts) {
      state.creativeDrawer.genOpts.carouselSlidePlan = t.value;
      return true;
    }
    if (t.id === 'ptcr_gen_vid_first3s' && state.creativeDrawer && state.creativeDrawer.genOpts) {
      state.creativeDrawer.genOpts.videoFirst3s = t.value;
      return true;
    }
    if (t.id === 'ptcr_gen_vid_scene' && state.creativeDrawer && state.creativeDrawer.genOpts) {
      state.creativeDrawer.genOpts.videoSceneNote = t.value;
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
    handleKeydown: handleKeydown,
    handleSearchInput: handleSearchInput,
    handleClearSearch: handleClearSearch,
    openAiCreateModal: openAiCreateModal,
    openManualPickerModal: openManualPickerModal
  };
})();
