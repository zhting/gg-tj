'use strict';

const crypto = require('crypto');

const DEFAULT_API_BASE = 'https://api.woniugg.com/api/admin/';

function normalizeBaseUrl(base) {
  let u = String(base || DEFAULT_API_BASE).trim();
  if (!u.endsWith('/')) u += '/';
  return u;
}

function normalizeUrl(url) {
  if (!url) return '';
  const s = String(url).trim();
  if (s.startsWith('//')) return 'https:' + s;
  return s;
}

function normalizeHtmlMediaUrls(html) {
  if (!html) return '';
  return String(html).replace(/(src|href)=(["'])\/\//gi, '$1=$2https://');
}

function stripTags(s) {
  return String(s || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseProductParamsHtml(html) {
  if (!html) return [];
  const rows = [];
  const trMatches = String(html).match(/<tr[\s\S]*?<\/tr>/gi) || [];
  for (const tr of trMatches) {
    const cells = tr.match(/<t[dh][\s\S]*?<\/t[dh]>/gi) || [];
    if (cells.length >= 2) {
      const label = stripTags(cells[0]);
      const value = stripTags(cells[1]);
      if (label || value) rows.push({ label, value });
    }
  }
  return rows;
}

function findCategoryPathInTree(tree, targetId, trail) {
  if (!Array.isArray(tree)) return null;
  for (const node of tree) {
    const curTrail = trail.concat([node.name]);
    if (Number(node.id) === Number(targetId)) return curTrail;
    const children = node.adminCategories || node.children || [];
    if (Array.isArray(children) && children.length) {
      const found = findCategoryPathInTree(children, targetId, curTrail);
      if (found) return found;
    }
  }
  return null;
}

function resolveCategoryPath(categoryId, categoryName, categoryTree, fallbackOrganize) {
  const found = categoryId ? findCategoryPathInTree(categoryTree, categoryId, []) : null;
  if (found && found.length) {
    const l1 = found[0] || categoryName || fallbackOrganize || '其他';
    const l2 = found[1] || found[0] || categoryName || l1;
    const l3 = found[2] || found[1] || categoryName || l2;
    return [l1, l2, l3];
  }
  const c = categoryName || fallbackOrganize || '其他';
  return [c, c, c];
}

function mapToAllowedTopCat(catPath, organize, title) {
  const text = (catPath.join(' ') + ' ' + (organize || '') + ' ' + (title || '')).toLowerCase();
  if (/鞋|shoe|sneaker|靴|涼鞋|凉鞋|拖鞋/.test(text)) return '運動鞋';
  if (/包|袋|bag|tote|背囊|背包|斜跨|斜挎/.test(text)) return '包袋';
  if (/服|衣|外套|夾克|夹克|馬甲|马甲|褲|裤|裙|t恤|t-shirt|西裝|西装|襯衫|衬衫|衛衣|卫衣|毛衣|針織|针织|羽絨|羽绒|風衣|风衣|背心|上衣/.test(text)) return '服裝';
  return catPath[0] || '其他';
}

/* ---------- 实测样本与本地调试数据集（无 authorization token 时用于本地联调） ---------- */
const SAMPLE_DICTIONARIES = {
  organizes: ['服裝', '女鞋', '男鞋', '運動鞋', '包袋', '彩妝套裝', '婴幼童', '居家生活'],
  category_tree: [
    {
      id: 100, name: '服裝', parentId: 0, level: 1, orderNum: 1, scopeId: 24,
      adminCategories: [
        {
          id: 110, name: '男裝', parentId: 100, level: 2, orderNum: 1,
          adminCategories: [
            { id: 111, name: '夾克外套', parentId: 110, level: 3, orderNum: 1 },
            { id: 112, name: '馬甲背心', parentId: 110, level: 3, orderNum: 2 }
          ]
        },
        {
          id: 120, name: '女裝', parentId: 100, level: 2, orderNum: 2,
          adminCategories: [
            { id: 121, name: '短袖T恤', parentId: 120, level: 3, orderNum: 1 },
            { id: 122, name: '休閑西裝外套', parentId: 120, level: 3, orderNum: 2 }
          ]
        }
      ]
    },
    {
      id: 130, name: '運動鞋', parentId: 0, level: 1, orderNum: 2, scopeId: 24,
      adminCategories: [
        {
          id: 131, name: '女鞋', parentId: 130, level: 2, orderNum: 1,
          adminCategories: [
            { id: 133, name: '女士运动鞋', parentId: 131, level: 3, orderNum: 1 }
          ]
        },
        {
          id: 132, name: '男鞋', parentId: 130, level: 2, orderNum: 2,
          adminCategories: [
            { id: 134, name: '戶外工裝鞋', parentId: 132, level: 3, orderNum: 1 },
            { id: 135, name: '飛織運動鞋', parentId: 132, level: 3, orderNum: 2 }
          ]
        },
        {
          id: 136, name: '情侶鞋', parentId: 130, level: 2, orderNum: 3,
          adminCategories: [
            { id: 137, name: '厚底小白鞋', parentId: 136, level: 3, orderNum: 1 }
          ]
        }
      ]
    },
    {
      id: 140, name: '包袋', parentId: 0, level: 1, orderNum: 3, scopeId: 24,
      adminCategories: [
        {
          id: 141, name: '休閒包', parentId: 140, level: 2, orderNum: 1,
          adminCategories: [
            { id: 143, name: '斜跨月牙包', parentId: 141, level: 3, orderNum: 1 }
          ]
        },
        {
          id: 142, name: '女包', parentId: 140, level: 2, orderNum: 2,
          adminCategories: [
            { id: 144, name: '單肩托特包', parentId: 142, level: 3, orderNum: 1 }
          ]
        }
      ]
    }
  ],
  scopes: [
    { id: 24, name: '逛逛運動 · 台灣站', domains: 'tw.woniugg.com', manager: 'zhting' },
    { id: 28, name: '蝸牛購 H5 主站', domains: 'h5.woniugg.com', manager: 'ops-tw' },
    { id: 29, name: '蝸牛購 APP', domains: 'app.woniugg.com', manager: 'ops-app' },
    { id: 30, name: '香港站', domains: 'hk.woniugg.com', manager: 'ops-hk' }
  ],
  dpa_groups: [
    { id: 1, name: '投放分组1', remark: '25~45岁 · 通勤人群' },
    { id: 2, name: '投放分组2', remark: '18~34岁 · 运动潮流' },
    { id: 3, name: '投放分组3', remark: '35~65岁 · 舒适百搭' }
  ],
  purchase_groups: [
    { id: 1, group_name: '品购一组', user_names: 'zhangsan,lisi', yn: 1 },
    { id: 2, group_name: '品购二组', user_names: 'wangwu,lirong', yn: 1 },
    { id: 3, group_name: '品购三组', user_names: 'caojiayuan,zhouzejun', yn: 1 }
  ]
};

const SAMPLE_PRODUCTS = [
  {
    id: 427295,
    title: '新款韓版ins厚底增高運動鞋',
    description: '時尚厚底 增高舒適 百搭休閑（API文档实测样本）',
    keywords: '小白鞋,增高,韓版,厚底',
    currency: 'TWD',
    originalPrice: 686.0,
    minPrice: 399.0,
    maxPrice: 499.0,
    status: 10,
    tags: '熱賣爆款',
    flag: 'clean',
    gender: 2,
    saleStrategy: 'clean',
    scopeIds: '24,28,29,30',
    scopeAdGroupIds: '1,2,3',
    saleChannel: 'app,dpa,h5',
    specialFlag: 0,
    autoPurchaseStatus: 1,
    productType: 1,
    isNew: false,
    isNewEndTime: '2026-12-20 14:59:58',
    pushAreas: 'tw,hk',
    categoryId: 133,
    categoryName: '女士运动鞋',
    productParams: '<div><table><tr><td>鞋面材質</td><td>超纖合成革 + 透氣網布</td></tr><tr><td>鞋底材質</td><td>輕量橡膠厚底（約4.5cm）</td></tr><tr><td>閉合方式</td><td>繫帶</td></tr><tr><td>適用季節</td><td>四季通用</td></tr><tr><td>貨源產地</td><td>中國大陸 · 溫縣</td></tr></table></div>',
    productDetails: '<p>實測樣本商品 427295：圖片默認本地映射，填寫真實 authorization token 後自動拉取 CloudFront 原圖。</p>',
    createdBy: 'lirong',
    updatedBy: 'system',
    createdAt: '2026-12-10 14:49:15 GMT+08:00',
    updatedAt: '2026-12-20 15:00:00 GMT+08:00',
    productAttributes: [
      {
        id: 751839, productId: 427295, name: '顏色', priority: 0,
        productAttributeValues: [
          { id: 4108544, value: '咖色', status: 1 },
          { id: 4108545, value: '米白', status: 1 }
        ]
      },
      {
        id: 751840, productId: 427295, name: '尺碼', priority: 1,
        productAttributeValues: [
          { id: 4108537, value: '35', status: 1 },
          { id: 4108538, value: '37', status: 1 },
          { id: 4108539, value: '38', status: 1 }
        ]
      }
    ],
    productSkus: [
      {
        id: 9656837, productId: 427295, code: '427295-4108544-4108537', barcode: '589656837',
        name: '咖色 / 35', productAttributeValueId1: 4108544, productAttributeValueId2: 4108537,
        productAttributeValue1: '咖色', productAttributeValue2: '35',
        price: 499.0, appPrice: 399.0, depletionPrice: 399, beforeDiscountPrice: 399,
        purchasePrice: 14.0, avgPurchasePrice: 14.0, purchasePriceRatio: 16.49, appPurchasePriceRatio: 16.49,
        inventory: 4817, shopDelivery: true,
        sourceId: '632ca8b750f971b01b8a13eb31b3df4c', sourceName: 'M150皮革女~咖色【盒裝】 / 35',
        sourceUrl: 'https://detail.1688.com/offer/1029549336761.html?',
        productImageUrl: '../image/products/p249800_main.jpg'
      },
      {
        id: 9656838, productId: 427295, code: '427295-4108544-4108538', barcode: '589656838',
        name: '咖色 / 37', productAttributeValueId1: 4108544, productAttributeValueId2: 4108538,
        productAttributeValue1: '咖色', productAttributeValue2: '37',
        price: 499.0, appPrice: 399.0, depletionPrice: 399, beforeDiscountPrice: 399,
        purchasePrice: 14.0, avgPurchasePrice: 14.0, purchasePriceRatio: 16.49, appPurchasePriceRatio: 16.49,
        inventory: 2450, shopDelivery: true,
        sourceId: '632ca8b750f971b01b8a13eb31b3df4d', sourceName: 'M150皮革女~咖色【盒裝】 / 37',
        sourceUrl: 'https://detail.1688.com/offer/1029549336761.html?',
        productImageUrl: '../image/products/p249800_sku2.jpg'
      },
      {
        id: 9656839, productId: 427295, code: '427295-4108545-4108539', barcode: '589656839',
        name: '米白 / 38', productAttributeValueId1: 4108545, productAttributeValueId2: 4108539,
        productAttributeValue1: '米白', productAttributeValue2: '38',
        price: 499.0, appPrice: 399.0, depletionPrice: 399, beforeDiscountPrice: 399,
        purchasePrice: 14.0, avgPurchasePrice: 14.0, purchasePriceRatio: 16.49, appPurchasePriceRatio: 16.49,
        inventory: 1860, shopDelivery: true,
        sourceId: '632ca8b750f971b01b8a13eb31b3df4e', sourceName: 'M150皮革女~米白【盒裝】 / 38',
        sourceUrl: 'https://detail.1688.com/offer/1029549336761.html?',
        productImageUrl: '../image/products/p249800_car1.jpg'
      }
    ],
    productImages: [
      { id: 38248319, productId: 427295, url: '../image/products/p249800_main.jpg', type: 0, priority: 0, status: 1 },
      { id: 38248320, productId: 427295, url: '../image/products/p249800_sku2.jpg', type: 1, priority: 1, status: 1 },
      { id: 38248321, productId: 427295, url: '../image/products/p249800_car1.jpg', type: 1, priority: 2, status: 1 }
    ],
    productVideos: [],
    productExt: {
      id: 426294, productId: 427295, organize: '女鞋',
      originalTitle: '2026秋季小白鞋新款韩版ins厚底增高休闲运动鞋女',
      sourceProductId: '1688-1029549336761',
      sourceUrl: 'https://detail.1688.com/offer/1029549336761.html?',
      autoPurchasedSourceUrl: 'https://detail.1688.com/offer/1029549336761.html?',
      purchaseCurrency: 'CNY',
      supplier: '温县品步商贸有限公司',
      storehouseIds: '8', storageTypeId: 4, isPrePurchased: 1, isStockReserve: 0
    },
    productSuppliers: [
      {
        supplierId: 9101, supplierName: '温县品步商贸有限公司',
        sourceUrl: 'https://detail.1688.com/offer/1029549336761.html?',
        isDefault: 1, isEffective: 1, blackTag: 0,
        spGroupId: 3, spGroupName: '品购三组', spGroupUser: 'caojiayuan,zhouzejun'
      }
    ]
  },
  {
    id: 427301,
    title: '輕機能防風立領衝鋒夾克外套',
    description: '防潑水透氣面料 城市通勤戶外兩穿',
    keywords: '夾克,防風,衝鋒衣,男裝',
    currency: 'TWD', originalPrice: 1280, minPrice: 799, maxPrice: 890,
    status: 10, tags: '新品主推', flag: 'new', gender: 1, saleStrategy: 'normal',
    scopeIds: '24,28,29', scopeAdGroupIds: '1,2', saleChannel: 'app,dpa,h5',
    specialFlag: 0, autoPurchaseStatus: 1, productType: 1, isNew: true, pushAreas: 'tw',
    categoryId: 111, categoryName: '夾克外套',
    productParams: '<div><table><tr><td>面料材質</td><td>100% 聚酯纖維（防潑水塗層）</td></tr><tr><td>版型</td><td>寬鬆立領</td></tr><tr><td>適用季節</td><td>春 / 秋 / 初冬</td></tr></table></div>',
    productDetails: '', createdBy: 'lirong', updatedBy: 'system',
    createdAt: '2026-12-18 10:20:00 GMT+08:00', updatedAt: '2026-12-23 16:00:00 GMT+08:00',
    productAttributes: [
      { id: 752001, productId: 427301, name: '顏色', productAttributeValues: [{ id: 411001, value: '軍綠', status: 1 }, { id: 411002, value: '曜黑', status: 1 }] },
      { id: 752002, productId: 427301, name: '尺碼', productAttributeValues: [{ id: 411011, value: 'L', status: 1 }, { id: 411012, value: 'XL', status: 1 }] }
    ],
    productSkus: [
      {
        id: 9660011, productId: 427301, code: '427301-411001-411011', barcode: '589660011',
        name: '軍綠 / L', productAttributeValue1: '軍綠', productAttributeValue2: 'L',
        price: 890, appPrice: 799, depletionPrice: 799, beforeDiscountPrice: 1280,
        purchasePrice: 52.0, avgPurchasePrice: 52.0, purchasePriceRatio: 26.8, appPurchasePriceRatio: 29.9,
        inventory: 640, shopDelivery: true,
        productImageUrl: '../image/products/p250151_sku1.jpg'
      },
      {
        id: 9660012, productId: 427301, code: '427301-411002-411012', barcode: '589660012',
        name: '曜黑 / XL', productAttributeValue1: '曜黑', productAttributeValue2: 'XL',
        price: 890, appPrice: 799, depletionPrice: 799, beforeDiscountPrice: 1280,
        purchasePrice: 52.0, avgPurchasePrice: 52.0, purchasePriceRatio: 26.8, appPurchasePriceRatio: 29.9,
        inventory: 520, shopDelivery: true,
        productImageUrl: '../image/products/p250151_sku2.jpg'
      }
    ],
    productImages: [
      { id: 3825001, productId: 427301, url: '../image/products/p250151_sku1.jpg', type: 0, priority: 0, status: 1 },
      { id: 3825002, productId: 427301, url: '../image/products/p250151_sku2.jpg', type: 1, priority: 1, status: 1 },
      { id: 3825003, productId: 427301, url: '../image/products/p250151_main.jpg', type: 1, priority: 2, status: 1 }
    ],
    productVideos: [],
    productExt: {
      organize: '服裝', originalTitle: '轻机能防风立领冲锋夹克外套男',
      sourceProductId: '1688-882011004521', sourceUrl: 'https://detail.1688.com/offer/882011004521.html',
      purchaseCurrency: 'CNY', supplier: '石狮市跃动服饰有限公司',
      storehouseIds: '8', storageTypeId: 4, isPrePurchased: 1, isStockReserve: 1
    },
    productSuppliers: [{ supplierId: 9102, supplierName: '石狮市跃动服饰有限公司', isDefault: 1, isEffective: 1, blackTag: 0, spGroupId: 2, spGroupName: '品购二组', spGroupUser: 'wangwu,lirong' }]
  },
  {
    id: 427302,
    title: '城市通勤輕量雙面穿羽絨馬甲',
    description: '一衣兩穿 多口袋收納 疊穿利器',
    keywords: '馬甲,背心,雙面穿,男裝',
    currency: 'TWD', originalPrice: 1120, minPrice: 699, maxPrice: 760,
    status: 10, tags: '應季熱銷', flag: 'hot', gender: 1, saleStrategy: 'normal',
    scopeIds: '24,28,29', scopeAdGroupIds: '1,3', saleChannel: 'app,h5',
    specialFlag: 0, autoPurchaseStatus: 1, productType: 1, isNew: true, pushAreas: 'tw',
    categoryId: 112, categoryName: '馬甲背心',
    productParams: '<div><table><tr><td>填充物</td><td>輕量仿絲棉 / 鎖溫內膽</td></tr><tr><td>工藝</td><td>雙面可穿 + 防風拉鏈</td></tr></table></div>',
    productDetails: '', createdBy: 'lirong', updatedBy: 'system',
    createdAt: '2026-12-19 09:00:00 GMT+08:00', updatedAt: '2026-12-23 11:30:00 GMT+08:00',
    productAttributes: [
      { id: 752010, productId: 427302, name: '顏色', productAttributeValues: [{ id: 411101, value: '深灰', status: 1 }, { id: 411102, value: '卡其', status: 1 }] }
    ],
    productSkus: [
      {
        id: 9660021, productId: 427302, code: '427302-411101', barcode: '589660021',
        name: '深灰 / L', productAttributeValue1: '深灰', productAttributeValue2: 'L',
        price: 760, appPrice: 699, depletionPrice: 699, beforeDiscountPrice: 1120,
        purchasePrice: 44.0, avgPurchasePrice: 44.0, purchasePriceRatio: 26.6, appPurchasePriceRatio: 28.9,
        inventory: 390, shopDelivery: true, productImageUrl: '../image/products/p250105_sku2.jpg'
      },
      {
        id: 9660022, productId: 427302, code: '427302-411102', barcode: '589660022',
        name: '卡其 / XL', productAttributeValue1: '卡其', productAttributeValue2: 'XL',
        price: 760, appPrice: 699, depletionPrice: 699, beforeDiscountPrice: 1120,
        purchasePrice: 44.0, avgPurchasePrice: 44.0, purchasePriceRatio: 26.6, appPurchasePriceRatio: 28.9,
        inventory: 310, shopDelivery: true, productImageUrl: '../image/products/p250105_sku1.jpg'
      }
    ],
    productImages: [
      { id: 3825011, productId: 427302, url: '../image/products/p250105_sku2.jpg', type: 0, priority: 0, status: 1 },
      { id: 3825012, productId: 427302, url: '../image/products/p250105_sku1.jpg', type: 1, priority: 1, status: 1 },
      { id: 3825013, productId: 427302, url: '../image/products/p250105_main.jpg', type: 1, priority: 2, status: 1 }
    ],
    productVideos: [],
    productExt: {
      organize: '服裝', originalTitle: '城市通勤轻量双面穿马甲男',
      sourceProductId: '1688-882011004522', sourceUrl: 'https://detail.1688.com/offer/882011004522.html',
      purchaseCurrency: 'CNY', supplier: '石狮市跃动服饰有限公司',
      storehouseIds: '8', storageTypeId: 4, isPrePurchased: 0, isStockReserve: 1
    },
    productSuppliers: [{ supplierId: 9102, supplierName: '石狮市跃动服饰有限公司', isDefault: 1, isEffective: 1, blackTag: 0, spGroupId: 2, spGroupName: '品购二组', spGroupUser: 'wangwu,lirong' }]
  },
  {
    id: 427303,
    title: '冰感彈力修身運動短袖T恤女',
    description: '速乾透氣 運動休閒百搭',
    keywords: 'T恤,女裝,速乾,短袖',
    currency: 'TWD', originalPrice: 460, minPrice: 259, maxPrice: 299,
    status: 10, tags: '爆款引流', flag: 'clean', gender: 2, saleStrategy: 'clean',
    scopeIds: '24,28,29,30', scopeAdGroupIds: '2', saleChannel: 'app,dpa,h5',
    specialFlag: 0, autoPurchaseStatus: 1, productType: 1, isNew: false, pushAreas: 'tw,hk',
    categoryId: 121, categoryName: '短袖T恤',
    productParams: '<div><table><tr><td>面料</td><td>88% 錦綸 + 12% 氨綸</td></tr><tr><td>特點</td><td>涼感速乾 / 高彈修身</td></tr></table></div>',
    productDetails: '', createdBy: 'lirong', updatedBy: 'system',
    createdAt: '2026-12-12 11:00:00 GMT+08:00', updatedAt: '2026-12-22 14:15:00 GMT+08:00',
    productAttributes: [
      { id: 752020, productId: 427303, name: '顏色', productAttributeValues: [{ id: 411201, value: '淺灰', status: 1 }, { id: 411202, value: '霧霾藍', status: 1 }] }
    ],
    productSkus: [
      {
        id: 9660031, productId: 427303, code: '427303-411201', barcode: '589660031',
        name: '淺灰 / M', productAttributeValue1: '淺灰', productAttributeValue2: 'M',
        price: 299, appPrice: 259, depletionPrice: 259, beforeDiscountPrice: 460,
        purchasePrice: 12.5, avgPurchasePrice: 12.5, purchasePriceRatio: 19.2, appPurchasePriceRatio: 22.1,
        inventory: 1280, shopDelivery: true, productImageUrl: '../image/products/p250358_car1.jpg'
      },
      {
        id: 9660032, productId: 427303, code: '427303-411202', barcode: '589660032',
        name: '霧霾藍 / S', productAttributeValue1: '霧霾藍', productAttributeValue2: 'S',
        price: 299, appPrice: 259, depletionPrice: 259, beforeDiscountPrice: 460,
        purchasePrice: 12.5, avgPurchasePrice: 12.5, purchasePriceRatio: 19.2, appPurchasePriceRatio: 22.1,
        inventory: 940, shopDelivery: true, productImageUrl: '../image/products/p250358_car2.jpg'
      }
    ],
    productImages: [
      { id: 3825021, productId: 427303, url: '../image/products/p250358_car1.jpg', type: 0, priority: 0, status: 1 },
      { id: 3825022, productId: 427303, url: '../image/products/p250358_car2.jpg', type: 1, priority: 1, status: 1 }
    ],
    productVideos: [],
    productExt: {
      organize: '服裝', originalTitle: '冰感弹力修身运动短袖T恤女',
      sourceProductId: '1688-882011004523', sourceUrl: 'https://detail.1688.com/offer/882011004523.html',
      purchaseCurrency: 'CNY', supplier: '义乌市清风运动服饰厂',
      storehouseIds: '8', storageTypeId: 4, isPrePurchased: 1, isStockReserve: 0
    },
    productSuppliers: [{ supplierId: 9103, supplierName: '义乌市清风运动服饰厂', isDefault: 1, isEffective: 1, blackTag: 0, spGroupId: 1, spGroupName: '品购一组', spGroupUser: 'zhangsan,lisi' }]
  },
  {
    id: 427304,
    title: '緩震防滑戶外越野工裝鞋男',
    description: '耐磨防滑大底 徒步露營首選',
    keywords: '工裝鞋,越野,男鞋,戶外',
    currency: 'TWD', originalPrice: 1090, minPrice: 649, maxPrice: 720,
    status: 10, tags: '戶外爆款', flag: 'hot', gender: 1, saleStrategy: 'normal',
    scopeIds: '24,28,29', scopeAdGroupIds: '1,3', saleChannel: 'app,dpa,h5',
    specialFlag: 0, autoPurchaseStatus: 1, productType: 1, isNew: true, pushAreas: 'tw',
    categoryId: 134, categoryName: '戶外工裝鞋',
    productParams: '<div><table><tr><td>鞋面材質</td><td>反毛皮 + 透氣網布</td></tr><tr><td>鞋底</td><td>深齒防滑橡膠底</td></tr></table></div>',
    productDetails: '', createdBy: 'lirong', updatedBy: 'system',
    createdAt: '2026-12-16 15:10:00 GMT+08:00', updatedAt: '2026-12-23 09:40:00 GMT+08:00',
    productAttributes: [
      { id: 752030, productId: 427304, name: '顏色', productAttributeValues: [{ id: 411301, value: '沙色', status: 1 }, { id: 411302, value: '炭黑', status: 1 }] }
    ],
    productSkus: [
      {
        id: 9660041, productId: 427304, code: '427304-411301', barcode: '589660041',
        name: '沙色 / 42', productAttributeValue1: '沙色', productAttributeValue2: '42',
        price: 720, appPrice: 649, depletionPrice: 649, beforeDiscountPrice: 1090,
        purchasePrice: 41.0, avgPurchasePrice: 41.0, purchasePriceRatio: 26.2, appPurchasePriceRatio: 29.1,
        inventory: 415, shopDelivery: false, productImageUrl: '../image/products/p249858_sku1.jpg'
      },
      {
        id: 9660042, productId: 427304, code: '427304-411302', barcode: '589660042',
        name: '炭黑 / 43', productAttributeValue1: '炭黑', productAttributeValue2: '43',
        price: 720, appPrice: 649, depletionPrice: 649, beforeDiscountPrice: 1090,
        purchasePrice: 41.0, avgPurchasePrice: 41.0, purchasePriceRatio: 26.2, appPurchasePriceRatio: 29.1,
        inventory: 330, shopDelivery: false, productImageUrl: '../image/products/p249858_sku2.jpg'
      }
    ],
    productImages: [
      { id: 3825031, productId: 427304, url: '../image/products/p249858_sku1.jpg', type: 0, priority: 0, status: 1 },
      { id: 3825032, productId: 427304, url: '../image/products/p249858_sku2.jpg', type: 1, priority: 1, status: 1 }
    ],
    productVideos: [],
    productExt: {
      organize: '男鞋', originalTitle: '缓震防滑户外越野工装鞋男高帮',
      sourceProductId: '1688-882011004524', sourceUrl: 'https://detail.1688.com/offer/882011004524.html',
      purchaseCurrency: 'CNY', supplier: '泉州步履户外鞋业有限公司',
      storehouseIds: '8', storageTypeId: 4, isPrePurchased: 0, isStockReserve: 1
    },
    productSuppliers: [{ supplierId: 9104, supplierName: '泉州步履户外鞋业有限公司', isDefault: 1, isEffective: 1, blackTag: 0, spGroupId: 3, spGroupName: '品购三组', spGroupUser: 'caojiayuan,zhouzejun' }]
  },
  {
    id: 427305,
    title: '輕量防水斜跨機能月牙包',
    description: '多隔層大容量 通勤騎行皆宜',
    keywords: '月牙包,斜跨包,防水,包袋',
    currency: 'TWD', originalPrice: 490, minPrice: 289, maxPrice: 320,
    status: 10, tags: '百搭配件', flag: 'clean', gender: 0, saleStrategy: 'clean',
    scopeIds: '24,28,29,30', scopeAdGroupIds: '1,2', saleChannel: 'app,h5',
    specialFlag: 0, autoPurchaseStatus: 1, productType: 1, isNew: false, pushAreas: 'tw,hk',
    categoryId: 143, categoryName: '斜跨月牙包',
    productParams: '<div><table><tr><td>材質</td><td>防潑水尼龍布</td></tr><tr><td>重量</td><td>約 260g</td></tr></table></div>',
    productDetails: '', createdBy: 'lirong', updatedBy: 'system',
    createdAt: '2026-12-15 16:00:00 GMT+08:00', updatedAt: '2026-12-21 19:20:00 GMT+08:00',
    productAttributes: [
      { id: 752040, productId: 427305, name: '顏色', productAttributeValues: [{ id: 411401, value: '曜石黑', status: 1 }, { id: 411402, value: '奶白色', status: 1 }] }
    ],
    productSkus: [
      {
        id: 9660051, productId: 427305, code: '427305-411401', barcode: '589660051',
        name: '曜石黑 / 均碼', productAttributeValue1: '曜石黑', productAttributeValue2: '均碼',
        price: 320, appPrice: 289, depletionPrice: 289, beforeDiscountPrice: 490,
        purchasePrice: 15.0, avgPurchasePrice: 15.0, purchasePriceRatio: 21.5, appPurchasePriceRatio: 23.8,
        inventory: 820, shopDelivery: true, productImageUrl: '../image/products/p249878_main.jpg'
      },
      {
        id: 9660052, productId: 427305, code: '427305-411402', barcode: '589660052',
        name: '奶白色 / 均碼', productAttributeValue1: '奶白色', productAttributeValue2: '均碼',
        price: 320, appPrice: 289, depletionPrice: 289, beforeDiscountPrice: 490,
        purchasePrice: 15.0, avgPurchasePrice: 15.0, purchasePriceRatio: 21.5, appPurchasePriceRatio: 23.8,
        inventory: 690, shopDelivery: true, productImageUrl: '../image/products/p249878_sku1.jpg'
      }
    ],
    productImages: [
      { id: 3825041, productId: 427305, url: '../image/products/p249878_main.jpg', type: 0, priority: 0, status: 1 },
      { id: 3825042, productId: 427305, url: '../image/products/p249878_sku1.jpg', type: 1, priority: 1, status: 1 }
    ],
    productVideos: [],
    productExt: {
      organize: '包袋', originalTitle: '轻量防水斜跨机能月牙包饺子包',
      sourceProductId: '1688-882011004525', sourceUrl: 'https://detail.1688.com/offer/882011004525.html',
      purchaseCurrency: 'CNY', supplier: '保定白沟轻途箱包厂',
      storehouseIds: '8', storageTypeId: 4, isPrePurchased: 1, isStockReserve: 0
    },
    productSuppliers: [{ supplierId: 9105, supplierName: '保定白沟轻途箱包厂', isDefault: 1, isEffective: 1, blackTag: 0, spGroupId: 1, spGroupName: '品购一组', spGroupUser: 'zhangsan,lisi' }]
  }
];

function buildHeaders(token) {
  return {
    authorization: token,
    requesttime: String(Date.now()),
    requestid: crypto.randomUUID(),
    Accept: 'application/json'
  };
}

async function fetchWoniugouJson(config, relPath, query) {
  const base = normalizeBaseUrl(config.apiBase);
  const url = new URL(relPath.replace(/^\//, ''), base);
  if (query && typeof query === 'object') {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== '' && v !== 'all') {
        url.searchParams.set(k, String(v));
      }
    }
  }
  const resp = await fetch(url.toString(), {
    method: 'GET',
    headers: buildHeaders(config.token)
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    const err = new Error(`蜗牛购接口请求失败 HTTP ${resp.status}: ${relPath} ${errText.slice(0, 180)}`);
    err.status = resp.status;
    throw err;
  }
  const json = await resp.json();
  return json && json.body !== undefined ? json.body : json;
}

function pickBestSkuImage(skus) {
  if (!Array.isArray(skus)) return '';
  const inStock = skus.find((s) => s && s.productImageUrl && Number(s.inventory) > 0);
  if (inStock) return inStock.productImageUrl;
  const any = skus.find((s) => s && s.productImageUrl);
  return any ? any.productImageUrl : '';
}

function normalizeProductDetail(body, categoryTree) {
  const ext = body.productExt || {};
  const suppliers = Array.isArray(body.productSuppliers) ? body.productSuppliers : [];
  const defaultSupplier = suppliers.find((s) => s.isDefault === 1) || suppliers[0] || {};
  const rawPath = resolveCategoryPath(body.categoryId, body.categoryName, categoryTree, ext.organize);
  const topCat = mapToAllowedTopCat(rawPath, ext.organize, body.title);
  const catPath = [topCat, rawPath[1] || rawPath[0], rawPath[2] || rawPath[1] || rawPath[0]];

  const images = (Array.isArray(body.productImages) ? body.productImages : [])
    .filter((im) => im && im.url && im.status !== 0 && im.status !== '0' && im.status !== false)
    .slice()
    .sort((a, b) => (a.priority || 0) - (b.priority || 0))
    .map((im) => ({ ...im, url: normalizeUrl(im.url) }));

  const skus = (Array.isArray(body.productSkus) ? body.productSkus : []).map((s) => ({
    id: Number(s.id),
    productId: Number(s.productId || body.id),
    code: s.code || '',
    barcode: s.barcode || '',
    name: s.name || [s.productAttributeValue1, s.productAttributeValue2].filter(Boolean).join(' / ') || '默认规格',
    attrValId1: s.productAttributeValueId1 || null,
    attrValId2: s.productAttributeValueId2 || null,
    attrVal1: s.productAttributeValue1 || '',
    attrVal2: s.productAttributeValue2 || '',
    price: Number(s.price) || 0,
    appPrice: Number(s.appPrice) || Number(s.price) || 0,
    depletionPrice: Number(s.depletionPrice) || Number(s.appPrice) || Number(s.price) || 0,
    beforeDiscountPrice: Number(s.beforeDiscountPrice) || 0,
    purchasePrice: Number(s.purchasePrice) || 0,
    avgPurchasePrice: Number(s.avgPurchasePrice) || Number(s.purchasePrice) || 0,
    purchasePriceRatio: Number(s.purchasePriceRatio) || 0,
    appPurchasePriceRatio: Number(s.appPurchasePriceRatio) || 0,
    inventory: Number(s.inventory) || 0,
    shopDelivery: Boolean(s.shopDelivery),
    sourceId: s.sourceId || '',
    sourceName: s.sourceName || '',
    sourceUrl: s.sourceUrl || '',
    productImageUrl: normalizeUrl(s.productImageUrl || '')
  }));

  const videos = (Array.isArray(body.productVideos) ? body.productVideos : []).map((v) => ({
    ...v,
    videoUrl: normalizeUrl(v.videoUrl),
    videoImageUrl: normalizeUrl(v.videoImageUrl)
  }));

  // Woniugou productImages[0] / productImageUrl frequently contains a size chart,
  // while SKU photos show the actual product variant (matching admin's prodImg()).
  const rawMainUrl = normalizeUrl(body.productImageUrl);
  const skuMainImage = pickBestSkuImage(skus);
  const mainImage =
    skuMainImage ||
    rawMainUrl ||
    (images[0] && images[0].url) ||
    '../image/products/p249800_main.jpg';

  const carouselImages = [];
  const pushU = (u) => { if (u && !carouselImages.includes(u) && carouselImages.length < 12) carouselImages.push(u); };
  pushU(mainImage);
  skus.forEach((sk) => pushU(sk.productImageUrl));
  images.forEach((im) => pushU(im.url));
  pushU(rawMainUrl);

  const firstPurchaseCny = skus.length ? (skus[0].avgPurchasePrice || skus[0].purchasePrice || 0) : 0;

  return {
    id: Number(body.id),
    source: 'woniugou',
    title: body.title || `商品 #${body.id}`,
    originalTitle: ext.originalTitle || '',
    description: body.description || '',
    keywords: body.keywords || '',
    currency: body.currency || 'TWD',
    originalPrice: Number(body.originalPrice) || 0,
    minPrice: Number(body.minPrice) || (skus[0] ? skus[0].appPrice || skus[0].price : 0),
    maxPrice: Number(body.maxPrice) || Number(body.originalPrice) || 0,
    status: body.status != null ? Number(body.status) : 10,
    tags: body.tags || '',
    flag: body.flag || '',
    gender: body.gender != null ? Number(body.gender) : 0,
    saleStrategy: body.saleStrategy || '',
    scopeIds: body.scopeIds || '',
    scopeAdGroupIds: body.scopeAdGroupIds || '',
    saleChannel: body.saleChannel || '',
    specialFlag: body.specialFlag != null ? Number(body.specialFlag) : 0,
    autoPurchaseStatus: body.autoPurchaseStatus != null ? Number(body.autoPurchaseStatus) : 0,
    productType: body.productType != null ? Number(body.productType) : 1,
    isNew: Boolean(body.isNew),
    isNewEndTime: body.isNewEndTime || '',
    pushAreas: body.pushAreas || '',
    categoryId: body.categoryId != null ? Number(body.categoryId) : null,
    categoryName: body.categoryName || '',
    catL1: catPath[0],
    catL2: catPath[1],
    catL3: catPath[2],
    organize: ext.organize || body.categoryName || '',
    brand: defaultSupplier.spGroupName || ext.organize || '蝸牛購自營',
    supplier: ext.supplier || defaultSupplier.supplierName || '',
    sourceProductId: ext.sourceProductId || '',
    sourceUrl: ext.sourceUrl || '',
    purchaseCurrency: ext.purchaseCurrency || 'CNY',
    purchasePriceCny: firstPurchaseCny,
    storehouseIds: ext.storehouseIds || '',
    storageTypeId: ext.storageTypeId != null ? Number(ext.storageTypeId) : null,
    isPrePurchased: ext.isPrePurchased != null ? Number(ext.isPrePurchased) : 0,
    isStockReserve: ext.isStockReserve != null ? Number(ext.isStockReserve) : 0,
    productParamsHtml: body.productParams || '',
    productParamsKv: parseProductParamsHtml(body.productParams || ''),
    productDetailsHtml: normalizeHtmlMediaUrls(body.productDetails || ''),
    productImageUrl: mainImage,
    carouselImages,
    productVideos: videos,
    productAttributes: Array.isArray(body.productAttributes) ? body.productAttributes : [],
    productSuppliers: suppliers,
    skus,
    createdBy: body.createdBy || '',
    updatedBy: body.updatedBy || '',
    createdAt: body.createdAt || '',
    updatedAt: body.updatedAt || '',
    raw: body
  };
}

function getEffectiveMode(config) {
  const hasToken = Boolean(config && config.token && String(config.token).trim());
  if (config && config.mode === 'sample') return 'sample';
  if (hasToken) return 'live';
  return 'sample';
}

async function syncDictionaries(config) {
  const mode = getEffectiveMode(config);
  if (mode === 'sample') {
    return { mode: 'sample', dictionaries: SAMPLE_DICTIONARIES };
  }
  const [organizes, category_tree, scopesRaw, dpa_groups, purchase_groups] = await Promise.all([
    fetchWoniugouJson(config, 'product/organizes'),
    fetchWoniugouJson(config, 'erp/category/tree'),
    fetchWoniugouJson(config, 'scope/list', { page: 0, size: 100 }),
    fetchWoniugouJson(config, 'dpa/group'),
    fetchWoniugouJson(config, 'purchase-groups/query')
  ]);
  const scopes = Array.isArray(scopesRaw)
    ? scopesRaw
    : (scopesRaw && Array.isArray(scopesRaw.content) ? scopesRaw.content : []);
  return {
    mode: 'live',
    dictionaries: {
      organizes: Array.isArray(organizes) ? organizes : [],
      category_tree: Array.isArray(category_tree) ? category_tree : [],
      scopes,
      dpa_groups: Array.isArray(dpa_groups) ? dpa_groups : [],
      purchase_groups: Array.isArray(purchase_groups) ? purchase_groups : []
    }
  };
}

async function listProducts(config, query, categoryTree) {
  const mode = getEffectiveMode(config);
  const page = Number(query.page) || 0;
  const size = Number(query.size) || 30;

  if (mode === 'sample') {
    let items = SAMPLE_PRODUCTS.map((raw) => normalizeProductDetail(raw, categoryTree || SAMPLE_DICTIONARIES.category_tree));
    if (query.ids) {
      const idSet = new Set(String(query.ids).split(/[,;\s]+/).map((s) => Number(s.trim())).filter(Boolean));
      if (idSet.size) items = items.filter((p) => idSet.has(p.id));
    }
    if (query.title) {
      const kw = String(query.title).trim().toLowerCase();
      items = items.filter((p) =>
        p.title.toLowerCase().includes(kw) ||
        String(p.id).includes(kw) ||
        p.supplier.toLowerCase().includes(kw) ||
        p.skus.some((s) => s.barcode.toLowerCase().includes(kw))
      );
    }
    if (query.productSkuBarcode) {
      const bc = String(query.productSkuBarcode).trim().toLowerCase();
      items = items.filter((p) => p.skus.some((s) => s.barcode.toLowerCase().includes(bc)));
    }
    if (query.organizes && query.organizes !== 'all') {
      items = items.filter((p) => p.organize === query.organizes || p.catL1 === query.organizes);
    }
    if (query.categoryId && query.categoryId !== 'all') {
      items = items.filter((p) => Number(p.categoryId) === Number(query.categoryId));
    }
    if (query.scopeId && query.scopeId !== 'all') {
      const sid = String(query.scopeId);
      items = items.filter((p) => p.scopeIds.split(',').includes(sid));
    }
    if (query.status && query.status !== 'all') {
      items = items.filter((p) => Number(p.status) === Number(query.status));
    }
    if (query.spGroupId && query.spGroupId !== 'all') {
      items = items.filter((p) => p.productSuppliers.some((sp) => Number(sp.spGroupId) === Number(query.spGroupId)));
    }
    if (query.stockReserve && query.stockReserve !== 'all') {
      items = items.filter((p) => Number(p.isStockReserve) === Number(query.stockReserve));
    }
    const totalElements = items.length;
    const content = items.slice(page * size, page * size + size);
    return { mode: 'sample', page, size, totalElements, content };
  }

  const params = {
    page,
    size,
    ids: query.ids,
    title: query.title,
    productSkuBarcode: query.productSkuBarcode,
    organizes: query.organizes,
    categoryId: query.categoryId,
    scopeId: query.scopeId,
    status: query.status,
    spGroupId: query.spGroupId,
    supplierName: query.supplierName,
    stockReserve: query.stockReserve,
    autoPurchaseStatusStr: query.autoPurchaseStatusStr,
    productCreatedBeginTime: query.productCreatedBeginTime,
    productCreatedEndTime: query.productCreatedEndTime
  };
  const body = await fetchWoniugouJson(config, 'product/list', params);
  const rawList = Array.isArray(body) ? body : (body && Array.isArray(body.content) ? body.content : []);
  const totalElements = (body && typeof body.totalElements === 'number') ? body.totalElements : rawList.length;
  return {
    mode: 'live',
    page,
    size,
    totalElements,
    content: rawList.map((row) => normalizeProductDetail(row, categoryTree || []))
  };
}

async function getProductDetail(config, id, categoryTree) {
  const mode = getEffectiveMode(config);
  const pid = Number(id);
  if (mode === 'sample') {
    const raw = SAMPLE_PRODUCTS.find((p) => p.id === pid);
    if (!raw) {
      const err = new Error(`样本库中未找到商品 #${pid}（可在「接口配置」填写真实 authorization 令牌拉取线上全量商品）`);
      err.status = 404;
      throw err;
    }
    return { mode: 'sample', product: normalizeProductDetail(raw, categoryTree || SAMPLE_DICTIONARIES.category_tree) };
  }
  const body = await fetchWoniugouJson(config, `product/${pid}`);
  if (!body || !body.id) {
    const err = new Error(`蜗牛购接口未返回有效商品数据 #${pid}`);
    err.status = 404;
    throw err;
  }
  return { mode: 'live', product: normalizeProductDetail(body, categoryTree || []) };
}

async function getUpDownLogs(config, query) {
  const mode = getEffectiveMode(config);
  if (mode === 'sample') {
    return {
      mode: 'sample',
      content: [
        { id: 1, productId: 427295, action: 'UP', reason: '库存充足自动上架', operator: 'system', createdAt: '2026-12-20 15:00:00 GMT+08:00' },
        { id: 2, productId: 427301, action: 'UP', reason: '冬季新款上线', operator: 'lirong', createdAt: '2026-12-23 16:00:00 GMT+08:00' }
      ]
    };
  }
  const body = await fetchWoniugouJson(config, 'product/updown/log/list', {
    createdAtBegin: query.createdAtBegin,
    createdAtEnd: query.createdAtEnd,
    page: query.page || 0,
    size: query.size || 30
  });
  return { mode: 'live', content: Array.isArray(body) ? body : (body && body.content ? body.content : []) };
}

module.exports = {
  DEFAULT_API_BASE,
  SAMPLE_DICTIONARIES,
  SAMPLE_PRODUCTS,
  normalizeBaseUrl,
  normalizeUrl,
  parseProductParamsHtml,
  normalizeProductDetail,
  pickBestSkuImage,
  getEffectiveMode,
  syncDictionaries,
  listProducts,
  getProductDetail,
  getUpDownLogs
};
