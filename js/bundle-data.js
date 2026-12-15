/* ==========================================================
   老客套裝搭配推薦 - 固定測試數據（PRD §4）
   原型無登錄信息：當前用戶即為老客，套裝內容固定，進入購物車直接展示
   所有數值均為【示例】，僅用於原型演示
   ========================================================== */
window.GG_BUNDLE = {
  // 測試用戶畫像（§5.1 user_profile 簡化）
  user: {
    brandPref: ['GG Active'],                      // 品牌偏好
    sizePref: { '服裝': 'L', '運動恢復': 'M', '運動鞋': '40' } // 按類目的常購尺碼
  },

  // 商品 → 類目（只有「服裝」可當穿搭主商品。「外套」「運動鞋」才是穿搭套槽位。運動恢復與健身器材、包袋一樣，不參與穿搭套）
  categories: {
    // 服裝（可觸發套裝搭配的主商品，也可進入外套槽）
    250358: '服裝', 250151: '服裝', 250105: '服裝', 247941: '服裝',
    // 運動恢復：留在類目表，但不是穿搭套槽位
    245360: '運動恢復', 248153: '運動恢復', 247476: '運動恢復',
    // 套裝推薦槽位 2：運動鞋
    249800: '運動鞋', 249802: '運動鞋', 249858: '運動鞋',
    // 其他非服裝類（不參與服裝套裝）
    248755: '健身器材', 247442: '健身器材', 247323: '健身器材', 246027: '健身器材',
    249878: '包袋', 249453: '包袋'
  },
  brands: {
    245360: 'GG Active', 248153: 'Urban Move', 247476: 'TrailPro',
    249800: 'GG Active', 249802: 'Urban Move', 249858: 'TrailPro',
    250358: 'GG Active', 250151: 'GG Active', 250105: 'Urban Move', 247941: 'GG Active'
  },

  // 原型：這件外套視為剛售完。不展示在縮圖或套裝裡，生成卡片時自動改選同槽下一件有貨外套
  justSoldOut: [247941],

  // 固定測試套裝：主商品 = 服裝類已勾選商品；推薦位按下列候選生成
  // · 同一推薦位的候選原價接近（同價格檔，PRD §3.4），換款時「原價 / 省多少」基本不變
  // · pool 按得分降序，首位為默認；只推薦有用戶常用尺碼且有貨的款式
  // 套裝價 = 生成卡片時的原價合計 × rate（取整到 10 元），之後換款不變
  bundle: {
    id: 'T01',
    name: '運動穿搭三件組',
    rate: 0.8,
    slots: [
      // 首位 250151 為默認；247941 為演示售完（不展示）；250105 價差大，只作後面的有貨候選
      { name: '外套', pool: [250151, 247941, 250105] },
      { name: '運動鞋', pool: [249800, 249802, 249858] }
    ]
  },

  // 同一訂單同一套裝最多 N 套 §3.5
  maxPerOrder: 2,

  // 整套上身效果圖（以排序後的商品 ID 組合為鍵，切換搭配款時同步更新上身圖）
  outfitLooks: {
    '249800_250105_250151': '../image/outfits/outfit_249800_250105_250151.jpg',
    '249802_250105_250151': '../image/outfits/outfit_249802_250105_250151.jpg',
    '249858_250105_250151': '../image/outfits/outfit_249858_250105_250151.jpg',
    '249800_250151_250358': '../image/outfits/outfit_249800_250151_250358.jpg',
    '249802_250151_250358': '../image/outfits/outfit_249802_250151_250358.jpg',
    '249858_250151_250358': '../image/outfits/outfit_249858_250151_250358.jpg'
  },

  // 三個獨立演示場景預設數據（互不干擾）
  demos: {
    basic: [
      { key: '5972409_sea', pid: 250151, skuId: 5972409, ship: 'sea', qty: 1, checked: true }
    ],
    apparel: [
      { key: '5972409_sea', pid: 250151, skuId: 5972409, ship: 'sea', qty: 1, checked: true }, // 服裝，較早加入（可改為「為這件搭配」）
      { key: '5874903_sea', pid: 246027, skuId: 5874903, ship: 'sea', qty: 1, checked: true }, // 健身器材（不參與）
      { key: '5966622_sea', pid: 249878, skuId: 5966622, ship: 'sea', qty: 1, checked: true }, // 包袋（不參與）
      { key: '5977302_sea', pid: 250358, skuId: 5977302, ship: 'sea', qty: 1, checked: true }  // 服裝，最近加入（默認搭配主商品）
    ],
    many_full: [
      { key: '5971477_sea', pid: 250105, skuId: 5971477, ship: 'sea', qty: 1, checked: true }, // 服裝：男士雙面穿馬甲（主商品，不重複放入外套槽）
      { key: '5972409_sea', pid: 250151, skuId: 5972409, ship: 'sea', qty: 1, checked: true }, // 外套：新款秋季夾克（車內已有槽位1）
      { key: '5964912_sea', pid: 249800, skuId: 5964912, ship: 'sea', qty: 1, checked: true }, // 運動鞋：情侶運動小白鞋（車內已有槽位2）
      { key: '5908203_sea', pid: 247442, skuId: 5908203, ship: 'sea', qty: 1, checked: true }, // 健身器材：計數握力器
      { key: '5957620_sea', pid: 249453, skuId: 5957620, ship: 'sea', qty: 1, checked: true }, // 包袋：潮流單肩托特包
      { key: '5941130_sea', pid: 248755, skuId: 5941130, ship: 'sea', qty: 1, checked: true }  // 健身器材：開肩矯姿帶
    ],
    many_lack1: [
      { key: '5971477_sea', pid: 250105, skuId: 5971477, ship: 'sea', qty: 1, checked: true }, // 服裝：男士雙面穿馬甲（主商品，不重複放入外套槽）
      { key: '5972409_sea', pid: 250151, skuId: 5972409, ship: 'sea', qty: 1, checked: true }, // 外套：新款秋季夾克（車內已有槽位1，僅缺運動鞋）
      { key: '5908203_sea', pid: 247442, skuId: 5908203, ship: 'sea', qty: 1, checked: true }, // 健身器材：計數握力器
      { key: '5957620_sea', pid: 249453, skuId: 5957620, ship: 'sea', qty: 1, checked: true }, // 包袋：潮流單肩托特包
      { key: '5941130_sea', pid: 248755, skuId: 5941130, ship: 'sea', qty: 1, checked: true }  // 健身器材：開肩矯姿帶
    ]
  }
};

// 保留預設配置快照，供後台管理頁恢復默認與同步發佈至前台原型
window.GG_BUNDLE_DEFAULT = JSON.parse(JSON.stringify(window.GG_BUNDLE));
(function applyAdminOverrides() {
  try {
    var raw = localStorage.getItem('gg_admin_bundle_cfg');
    if (!raw) return;
    var cfg = JSON.parse(raw);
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
  } catch (e) {}
})();
