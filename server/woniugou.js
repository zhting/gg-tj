'use strict';

const crypto = require('crypto');

const DEFAULT_API_BASE = 'https://api.woniugg.com';
const TEST_API_BASE = 'http://219.145.93.10:8180';

const EXTERNAL_ERR_LABELS = {
  SIGN_MISSING: '签名请求头缺失（需 X-App-Key / X-Timestamp / X-Nonce / X-Sign）',
  APP_KEY_INVALID: 'X-App-Key 无效或已停用，请核对应用标识',
  TIMESTAMP_INVALID: 'X-Timestamp 须为 10 位秒级时间戳',
  TIMESTAMP_EXPIRED: '服务器时间与蜗牛购偏差超过 300 秒，请校准系统时钟',
  SIGN_INVALID: 'HMAC-SHA256 签名不匹配，请核对 App Key 与 App Secret',
  NONCE_REPLAY: '请求 Nonce 重复（5 分钟内不可复用）',
  PRODUCT_ID_INVALID: 'productId 参数格式非法（仅支持正整数，逗号/空格分隔，最多 1000 个）',
  QUERY_FAILED: '蜗牛购列表查询内部异常，请稍后重试'
};

function normalizeBaseUrl(base) {
  let u = String(base || DEFAULT_API_BASE).trim();
  if (!u) u = DEFAULT_API_BASE;
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  // 兼容旧配置 https://api.woniugg.com/api/admin/ -> https://api.woniugg.com
  u = u.replace(/\/+$/, '');
  u = u.replace(/\/api\/(admin|external)(\/.*)?$/i, '');
  u = u.replace(/\/api$/i, '');
  return u || DEFAULT_API_BASE;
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

function extractDetailImagesFromHtml(html) {
  if (!html) return [];
  const out = [];
  const seen = new Set();
  const re = /<img[^>]+src=(["'])([^"']+)\1/gi;
  let m;
  while ((m = re.exec(String(html))) !== null) {
    const u = normalizeUrl(m[2]);
    if (u && !seen.has(u) && out.length < 40) {
      seen.add(u);
      out.push(u);
    }
  }
  return out;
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

function normalizeCategoryTree(tree) {
  if (!Array.isArray(tree)) return [];
  return tree.map((node) => {
    const rawKids = Array.isArray(node.children)
      ? node.children
      : (Array.isArray(node.adminCategories) ? node.adminCategories : []);
    return {
      id: Number(node.id),
      name: String(node.name || ''),
      parentId: Number(node.parentId || 0),
      orderNum: Number(node.orderNum || 0),
      children: normalizeCategoryTree(rawKids)
    };
  });
}

function countCategoryNodes(tree) {
  if (!Array.isArray(tree)) return 0;
  let total = 0;
  for (const node of tree) {
    total += 1;
    const kids = node.children || node.adminCategories || [];
    if (kids.length) total += countCategoryNodes(kids);
  }
  return total;
}

function collectDescendantCategoryIds(tree, targetId) {
  const tid = Number(targetId);
  const out = new Set();
  function collectAll(node) {
    out.add(Number(node.id));
    const kids = node.children || node.adminCategories || [];
    for (const k of kids) collectAll(k);
  }
  function walk(nodes) {
    if (!Array.isArray(nodes)) return false;
    for (const node of nodes) {
      if (Number(node.id) === tid) {
        collectAll(node);
        return true;
      }
      const kids = node.children || node.adminCategories || [];
      if (kids.length && walk(kids)) return true;
    }
    return false;
  }
  walk(tree);
  if (!out.size && tid) out.add(tid);
  return out;
}

function findCategoryPathInTree(tree, targetId, trail) {
  if (!Array.isArray(tree)) return null;
  for (const node of tree) {
    const curTrail = trail.concat([node.name]);
    if (Number(node.id) === Number(targetId)) return curTrail;
    const children = node.children || node.adminCategories || [];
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
  const l1 = String((catPath && catPath[0]) || '').trim();
  const l2 = String((catPath && catPath[1]) || '').trim();
  const l3 = String((catPath && catPath[2]) || '').trim();
  const catText = `${l1} ${l2} ${l3} ${organize || ''}`.toLowerCase();
  if (/鞋|靴|shoe|sneaker|涼鞋|凉鞋|拖鞋/.test(catText)) return '運動鞋';
  if (/包|袋|bag|tote|背囊|背包|斜跨|斜挎/.test(catText)) return '包袋';
  if (/服飾|服饰|服裝|服装|女裝|女装|男裝|男装|童裝|童装|內衣|内衣|上衣|外套|洋裝|洋装|連衣裙|连衣裙|褲|裤|裙|針織|针织|毛衣|衛衣|卫衣|襯衫|衬衫|夾克|夹克|馬甲|马甲|西裝|西装|羽絨|羽绒|風衣|风衣|t恤/.test(catText)) return '服裝';
  // 保留配飾/美妝/家居/電子/家纺/運動等非穿戴大类的原始一级类目
  if (l1 && l1 !== '其他') return l1;
  const titleText = String(title || '').toLowerCase();
  if (/鞋|靴|老爹鞋|小白鞋|涼鞋|凉鞋/.test(titleText)) return '運動鞋';
  if (/包|袋|托特|月牙包|斜跨|斜挎/.test(titleText)) return '包袋';
  if (/衣|褲|裤|裙|外套|夾克|夹克|馬甲|马甲|西裝|西装|襯衫|衬衫|衛衣|卫衣|毛衣|針織|针织|t恤/.test(titleText)) return '服裝';
  return l1 || '其他';
}

const GENDER_UNISEX_RE = /情侶|情侣|男女同款|男女通用|男女款|男女皆宜|男女适用|男女適用|中性款?|通用款|\bunisex\b/i;
const GENDER_STRIP_BOTH_RE = /男女同款|男女通用|男女款|男女皆宜|男女適用|男女适用|男女/g;
const GENDER_FEMALE_CAT_RE = /女裝|女装|女鞋|女包|女襪|女袜|女士|女款|女童|女帽|女飾|女饰|女表|女錶|女內衣|女内衣|內衣女|内衣女|文胸|胸罩|絲襪|丝袜|打底褲|打底裤|洋裝|洋装|連衣裙|连衣裙|半身裙|短裙|長裙|长裙|高跟|淑女|\bwomen'?s?\b|\bladies\b|\bfemale\b/i;
const GENDER_MALE_CAT_RE = /男裝|男装|男鞋|男包|男襪|男袜|男士|男款|男童|男帽|男飾|男饰|男表|男錶|男內衣|男内衣|\bmen'?s?\b|\bmale\b/i;
const GENDER_FEMALE_TITLE_RE = /女士|女款|女裝|女装|女鞋|女包|女襪|女袜|襪子女|袜子女|短襪女|短袜女|中筒襪女|中筒袜女|長襪女|长袜女|船襪女|船袜女|絲襪|丝袜|褲襪|裤袜|打底褲|打底裤|女生|少女|淑女|女神|辣妹|御姐|名媛|媽媽|妈妈|孕婦|孕妇|洋裝|洋装|連衣裙|连衣裙|半身裙|百褶裙|A字裙|短裙|長裙|长裙|碎花裙|吊帶裙|吊带裙|高跟鞋|瑪麗珍|玛丽珍|芭蕾鞋|小香風|小香风|露臍|露脐|吊帶|吊带|文胸|胸罩|抹胸|雪紡|雪纺|蕾絲|蕾丝|花邊|花边|顯瘦|显瘦|高腰|打底衫|減齡|减龄|女(?!友|伴|神节|神節)|\bwomen'?s?\b|\bladies\b|\bfemale\b/i;
const GENDER_MALE_TITLE_RE = /男士|男款|男裝|男装|男鞋|男包|男襪|男袜|襪子男|袜子男|男生|紳士|绅士|型男|男(?!友|女)|\bmen'?s?\b|\bmale\b/i;

function inferGenderLabel({ catText = '', title = '', originalTitle = '', keywords = '', explicitGender = 0 } = {}) {
  const cat = String(catText || '');
  if (cat && !GENDER_UNISEX_RE.test(cat)) {
    const catF = GENDER_FEMALE_CAT_RE.test(cat);
    const catM = GENDER_MALE_CAT_RE.test(cat);
    if (catF && !catM) return 'female';
    if (catM && !catF) return 'male';
  }

  const primaryTitle = `${title || ''} ${originalTitle || ''}`.trim();
  const fullText = `${primaryTitle} ${keywords || ''}`.trim();
  const cleanPrimary = primaryTitle.replace(GENDER_STRIP_BOTH_RE, ' ');
  const headTitle = cleanPrimary.slice(0, 12);
  const headF = GENDER_FEMALE_TITLE_RE.test(headTitle);
  const headM = GENDER_MALE_TITLE_RE.test(headTitle);
  if (headF && !headM) return 'female';
  if (headM && !headF) return 'male';

  if (GENDER_UNISEX_RE.test(primaryTitle)) return 'unisex';

  const cleanFull = fullText.replace(GENDER_STRIP_BOTH_RE, ' ');
  const fullF = GENDER_FEMALE_TITLE_RE.test(cleanFull);
  const fullM = GENDER_MALE_TITLE_RE.test(cleanFull);
  if (fullF && !fullM) return 'female';
  if (fullM && !fullF) return 'male';
  if (fullF && fullM) {
    const idxF = cleanFull.search(GENDER_FEMALE_TITLE_RE);
    const idxM = cleanFull.search(GENDER_MALE_TITLE_RE);
    if (idxF >= 0 && (idxM < 0 || idxF < idxM)) return 'female';
    if (idxM >= 0 && (idxF < 0 || idxM < idxF)) return 'male';
  }

  const g = Number(explicitGender);
  if (g === 2 || explicitGender === '女' || explicitGender === 'female') return 'female';
  if (g === 1 || explicitGender === '男' || explicitGender === 'male') return 'male';
  return 'unisex';
}

function inferGenderFromProduct(catPath, title, explicitGender, extra = {}) {
  const cp = Array.isArray(catPath) ? catPath.join(' ') : String(catPath || '');
  const catText = [
    cp,
    extra && extra.organize ? extra.organize : '',
    extra && extra.categoryName ? extra.categoryName : '',
    Array.isArray(extra && extra.categoryNames) ? extra.categoryNames.join(' ') : ''
  ].filter(Boolean).join(' ');
  const label = inferGenderLabel({
    catText,
    title: String(title || ''),
    originalTitle: String((extra && extra.originalTitle) || ''),
    keywords: String((extra && extra.keywords) || ''),
    explicitGender
  });
  return label === 'female' ? 2 : (label === 'male' ? 1 : 0);
}

/* ---------- 实测样本与本地调试数据集（无 AppKey/AppSecret 时用于本地联调） ---------- */
const SAMPLE_DICTIONARIES = {
  organizes: ['服饰', '鞋子', '包包', '配飾', '運動', '家居', '美妝', '電子', '家纺'],
  category_tree: [
    {
      id: 78, name: '服饰', parentId: 0, orderNum: 0,
      children: [
        {
          id: 79, name: '女裝', parentId: 78, orderNum: 0,
          children: [
            { id: 87, name: '洋裝', parentId: 79, orderNum: 1, children: [] },
            { id: 91, name: '女士裤子', parentId: 79, orderNum: 2, children: [] },
            { id: 93, name: '女士針織衫/毛衣', parentId: 79, orderNum: 3, children: [] },
            { id: 121, name: '短袖T恤', parentId: 79, orderNum: 4, children: [] },
            { id: 122, name: '休閑西裝外套', parentId: 79, orderNum: 5, children: [] }
          ]
        },
        {
          id: 80, name: '男装', parentId: 78, orderNum: 1,
          children: [
            { id: 111, name: '夾克外套', parentId: 80, orderNum: 1, children: [] },
            { id: 112, name: '馬甲背心', parentId: 80, orderNum: 2, children: [] }
          ]
        }
      ]
    },
    {
      id: 82, name: '鞋子', parentId: 0, orderNum: 1,
      children: [
        {
          id: 125, name: '女鞋', parentId: 82, orderNum: 1,
          children: [
            { id: 127, name: '女士單鞋', parentId: 125, orderNum: 1, children: [] },
            { id: 133, name: '女士运动鞋', parentId: 125, orderNum: 5, children: [] }
          ]
        },
        {
          id: 126, name: '男鞋', parentId: 82, orderNum: 2,
          children: [
            { id: 134, name: '戶外工裝鞋', parentId: 126, orderNum: 1, children: [] },
            { id: 135, name: '飛織運動鞋', parentId: 126, orderNum: 2, children: [] }
          ]
        }
      ]
    },
    {
      id: 83, name: '包包', parentId: 0, orderNum: 2,
      children: [
        {
          id: 142, name: '女包', parentId: 83, orderNum: 1,
          children: [
            { id: 144, name: '單肩托特包', parentId: 142, orderNum: 1, children: [] }
          ]
        },
        {
          id: 143, name: '男包', parentId: 83, orderNum: 2,
          children: [
            { id: 145, name: '斜跨月牙包', parentId: 143, orderNum: 1, children: [] }
          ]
        }
      ]
    }
  ],
  scopes: [],
  dpa_groups: [],
  purchase_groups: []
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

function computeHmacSign(appKey, appSecret, timestamp, nonce) {
  const signingText = `${appKey}${timestamp}${nonce}`;
  return crypto
    .createHmac('sha256', String(appSecret))
    .update(signingText, 'utf8')
    .digest('hex');
}

function buildSignedHeaders(appKey, appSecret) {
  const key = String(appKey || '').trim();
  const secret = String(appSecret || '').trim();
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = crypto.randomUUID();
  const sign = computeHmacSign(key, secret, timestamp, nonce);
  return {
    'X-App-Key': key,
    'X-Timestamp': timestamp,
    'X-Nonce': nonce,
    'X-Sign': sign,
    Accept: 'application/json'
  };
}

function formatExternalError(codeMsg, httpStatus, relPath, rawText) {
  const key = String(codeMsg || '').trim();
  const friendly = EXTERNAL_ERR_LABELS[key];
  if (friendly) return `${friendly}（${key}）`;
  if (key) return `蜗牛购接口返回错误（HTTP ${httpStatus}）: ${key}`;
  return `蜗牛购接口请求失败 HTTP ${httpStatus}: ${relPath}${rawText ? ' ' + rawText.slice(0, 160) : ''}`;
}

function unwrapExternalResponse(rawJson, httpStatus, relPath) {
  // 经网关返回时外层还会包一层 {"body":{BaseResponse},"headers":{...},"statusCode":200}
  const baseResp = (
    rawJson &&
    typeof rawJson === 'object' &&
    rawJson.body &&
    typeof rawJson.body === 'object' &&
    !Array.isArray(rawJson.body) &&
    'code' in rawJson.body &&
    'body' in rawJson.body
  )
    ? rawJson.body
    : rawJson;

  if (!baseResp || typeof baseResp !== 'object') {
    const err = new Error(`蜗牛购接口返回空响应（HTTP ${httpStatus}，请确认接口地址包含 /api 前缀）: ${relPath}`);
    err.status = httpStatus >= 400 ? httpStatus : 502;
    throw err;
  }
  if (Number(baseResp.code) !== 0) {
    const status = Number(baseResp.errCode) || (httpStatus >= 400 ? httpStatus : 502);
    const err = new Error(formatExternalError(baseResp.message, status, relPath));
    err.status = status;
    err.errCode = baseResp.errCode || status;
    err.remoteCode = baseResp.message || '';
    throw err;
  }
  return baseResp.body;
}

const LIST_PRODUCTS_CACHE = new Map();
const LIST_PRODUCTS_INFLIGHT = new Map();
const LIST_CACHE_FRESH_MS = 15 * 1000;
const LIST_CACHE_STALE_MS = 30 * 60 * 1000;
const LIST_CACHE_MAX_ENTRIES = 60;

function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableExternalError(err) {
  if (!err) return false;
  const st = Number(err.status || 0);
  const rc = String(err.remoteCode || '').toUpperCase();
  if (rc === 'QUERY_FAILED' || rc === 'NONCE_REPLAY' || rc === 'TIMESTAMP_EXPIRED') return true;
  if (st === 408 || st === 429 || st >= 500) return true;
  if (st === 0) return true; // network / socket TypeError from fetch()
  return false;
}

async function fetchExternalJsonOnce(config, relPath, query) {
  const base = normalizeBaseUrl(config.apiBase);
  const pathPart = relPath.startsWith('/') ? relPath : '/' + relPath;
  const url = new URL(base + pathPart);
  if (query && typeof query === 'object') {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== '' && v !== 'all') {
        url.searchParams.set(k, String(v));
      }
    }
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Number(config.timeoutMs) || 20000);
  try {
    const resp = await fetch(url.toString(), {
      method: 'GET',
      headers: buildSignedHeaders(config.appKey, config.appSecret),
      signal: ctrl.signal
    });
    clearTimeout(timer);
    const text = await resp.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch (e) {}
    if (!resp.ok) {
      const inner = (json && json.body && typeof json.body === 'object' && 'code' in json.body) ? json.body : json;
      const msg = inner && inner.message ? inner.message : '';
      const err = new Error(formatExternalError(msg, resp.status, pathPart, text));
      err.status = resp.status;
      err.remoteCode = msg;
      throw err;
    }
    if (!json) {
      const err = new Error(`蜗牛购接口返回非 JSON 或空包（HTTP ${resp.status}）: ${pathPart}`);
      err.status = 502;
      throw err;
    }
    return unwrapExternalResponse(json, resp.status, pathPart);
  } catch (err) {
    clearTimeout(timer);
    if (err && err.name === 'AbortError') {
      const te = new Error(`蜗牛购接口请求超时（${pathPart}）`);
      te.status = 504;
      throw te;
    }
    if (err && !err.status) {
      const ne = new Error(`蜗牛购接口网络连接异常（${pathPart}）: ${err.message || 'fetch failed'}`);
      ne.status = 502;
      ne.cause = err;
      throw ne;
    }
    throw err;
  }
}

async function fetchExternalJson(config, relPath, query) {
  const maxAttempts = 3;
  let lastErr = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fetchExternalJsonOnce(config, relPath, query);
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts && isRetryableExternalError(err)) {
        await sleepMs(220 * attempt + Math.floor(Math.random() * 140));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

function pickBestSkuImage(skus) {
  if (!Array.isArray(skus)) return '';
  const inStock = skus.find((s) => s && s.productImageUrl && Number(s.inventory) > 0);
  if (inStock) return inStock.productImageUrl;
  const any = skus.find((s) => s && s.productImageUrl);
  return any ? any.productImageUrl : '';
}

function normalizeProductAttributes(body) {
  if (!body || typeof body !== 'object') return [];
  const rawAttrs = Array.isArray(body.attributes)
    ? body.attributes
    : (Array.isArray(body.productAttributes) ? body.productAttributes : []);
  return rawAttrs
    .filter((a) => a && a.name)
    .slice()
    .sort((a, b) => (Number(a.priority) || 0) - (Number(b.priority) || 0))
    .map((a) => {
      const rawVals = (Array.isArray(a.values)
        ? a.values
        : (Array.isArray(a.productAttributeValues) ? a.productAttributeValues : [])).filter((v) => v && typeof v === 'object');
      return {
        id: Number(a.id),
        productId: Number(a.productId || body.id),
        name: String(a.name),
        priority: a.priority != null ? Number(a.priority) : 0,
        productAttributeValues: rawVals.map((v) => ({
          id: Number(v.id),
          value: String(v.value != null ? v.value : ''),
          status: v.status != null ? Number(v.status) : 1
        }))
      };
    });
}

function normalizeProductDetail(body, categoryTree) {
  if (!body || typeof body !== 'object') return null;
  const numId = Number(body.id);
  if (!Number.isFinite(numId) || numId <= 0) return null;
  const ext = (body.productExt && typeof body.productExt === 'object') ? body.productExt : {};
  const suppliers = (Array.isArray(body.productSuppliers) ? body.productSuppliers : []).filter((s) => s && typeof s === 'object');
  const defaultSupplier = suppliers.find((s) => s.isDefault === 1) || suppliers[0] || {};

  const categoryIds = Array.isArray(body.categoryIds)
    ? body.categoryIds.map(Number).filter(Boolean)
    : (body.categoryId != null ? [Number(body.categoryId)] : []);
  const categoryNames = Array.isArray(body.categoryNames)
    ? body.categoryNames.map((n) => String(n || '').trim()).filter(Boolean)
    : (body.categoryName ? [String(body.categoryName).trim()] : []);
  const primaryCatId = categoryIds.length ? categoryIds[0] : null;
  const primaryCatName = categoryNames.length ? categoryNames[0] : (body.categoryName || '');

  const rawPath = resolveCategoryPath(primaryCatId, primaryCatName, categoryTree, ext.organize);
  const topCat = mapToAllowedTopCat(rawPath, ext.organize || rawPath[0], body.title);
  const catPath = [topCat, rawPath[1] || rawPath[0], rawPath[2] || rawPath[1] || rawPath[0]];
  const gender = inferGenderFromProduct(rawPath, body.title, body.gender, {
    organize: ext.organize || '',
    categoryName: primaryCatName,
    categoryNames,
    originalTitle: ext.originalTitle || '',
    keywords: body.keywords || ''
  });

  const rawSkus = (Array.isArray(body.skus)
    ? body.skus
    : (Array.isArray(body.productSkus) ? body.productSkus : [])).filter((s) => s && typeof s === 'object');

  const skus = rawSkus.map((s) => {
    const val1 = s.attrValue1 != null ? String(s.attrValue1) : (s.productAttributeValue1 || '');
    const val2 = s.attrValue2 != null ? String(s.attrValue2) : (s.productAttributeValue2 || '');
    const val3 = s.attrValue3 != null ? String(s.attrValue3) : (s.productAttributeValue3 || '');
    const depPrice = Number(s.depletionPrice) || Number(s.appPrice) || Number(s.price) || Number(body.minPrice) || 0;
    const sellPrice = Number(s.price) || Number(body.maxPrice) || depPrice || Number(body.minPrice) || 0;
    const appPrice = Number(s.appPrice) || depPrice || sellPrice;
    const purchase = Number(s.purchasePrice) || 0;
    return {
      id: Number(s.id),
      productId: Number(s.productId || body.id),
      code: s.code || '',
      barcode: s.barcode || '',
      name: s.name || [val1, val2, val3].filter(Boolean).join(' / ') || '默认规格',
      attrValId1: s.attrValueId1 != null ? Number(s.attrValueId1) : (s.productAttributeValueId1 != null ? Number(s.productAttributeValueId1) : null),
      attrValId2: s.attrValueId2 != null ? Number(s.attrValueId2) : (s.productAttributeValueId2 != null ? Number(s.productAttributeValueId2) : null),
      attrValId3: s.attrValueId3 != null ? Number(s.attrValueId3) : null,
      attrVal1: val1,
      attrVal2: val2,
      attrVal3: val3,
      price: sellPrice,
      appPrice,
      depletionPrice: depPrice,
      beforeDiscountPrice: Number(s.beforeDiscountPrice) || Number(body.originalPrice) || 0,
      purchasePrice: purchase,
      avgPurchasePrice: Number(s.avgPurchasePrice) || purchase,
      purchasePriceRatio: Number(s.purchasePriceRatio) || 0,
      appPurchasePriceRatio: Number(s.appPurchasePriceRatio) || 0,
      inventory: Number(s.inventory) || 0,
      shopDelivery: s.shopDelivery === 1 || s.shopDelivery === true || s.shopDelivery === '1',
      weight: s.weight != null ? Number(s.weight) : null,
      sourceId: s.sourceId || '',
      sourceName: s.sourceName || '',
      sourceUrl: s.sourceUrl || '',
      productImageUrl: normalizeUrl(s.imageUrl || s.productImageUrl || '')
    };
  });

  const legacyImages = (Array.isArray(body.productImages) ? body.productImages : [])
    .filter((im) => im && im.url && im.status !== 0 && im.status !== '0' && im.status !== false)
    .slice()
    .sort((a, b) => (a.priority || 0) - (b.priority || 0))
    .map((im) => normalizeUrl(im.url));

  const extCarousel = (Array.isArray(body.carouselImages) ? body.carouselImages : [])
    .map(normalizeUrl)
    .filter(Boolean);

  const rawMainUrl = normalizeUrl(body.mainImage || body.productImageUrl || '');
  const skuMainImage = pickBestSkuImage(skus);
  const mainImage =
    rawMainUrl ||
    skuMainImage ||
    extCarousel[0] ||
    legacyImages[0] ||
    '../image/placeholder.png';

  const carouselImages = [];
  const pushU = (u) => { if (u && !carouselImages.includes(u) && carouselImages.length < 12) carouselImages.push(u); };
  pushU(rawMainUrl);
  extCarousel.forEach(pushU);
  skus.forEach((sk) => pushU(sk.productImageUrl));
  legacyImages.forEach(pushU);
  if (!carouselImages.length) pushU(mainImage);

  const productDetailsHtml = normalizeHtmlMediaUrls(body.productDetails || '');
  const productParamsHtml = normalizeHtmlMediaUrls(body.productParams || '');
  const detailImages = (Array.isArray(body.detailImages) && body.detailImages.length
    ? body.detailImages.map(normalizeUrl).filter(Boolean)
    : extractDetailImagesFromHtml(productDetailsHtml));

  const videos = (Array.isArray(body.productVideos) ? body.productVideos : [])
    .filter((v) => v && typeof v === 'object')
    .map((v) => ({
      ...v,
      videoUrl: normalizeUrl(v.videoUrl),
      videoImageUrl: normalizeUrl(v.videoImageUrl)
    }));

  const purchasePrices = skus.map((s) => s.avgPurchasePrice || s.purchasePrice || 0).filter((n) => n > 0);
  const firstPurchaseCny = purchasePrices.length ? Math.min(...purchasePrices) : 0;
  const skuMinPrices = skus.map((s) => s.depletionPrice || s.appPrice || s.price || 0).filter((n) => n > 0);
  const skuMaxPrices = skus.map((s) => s.price || s.depletionPrice || 0).filter((n) => n > 0);
  const minPrice = Number(body.minPrice) || (skuMinPrices.length ? Math.min(...skuMinPrices) : 0);
  const maxPrice = Number(body.maxPrice) || (skuMaxPrices.length ? Math.max(...skuMaxPrices) : minPrice);
  const adTags = Array.isArray(body.adTags) ? body.adTags.map(String).filter(Boolean) : [];
  const mergedTags = [body.tags || '', adTags.join(',')].filter(Boolean).join(',');

  return {
    id: Number(body.id),
    source: 'woniugou',
    outerProductId: body.outerProductId ? String(body.outerProductId) : '',
    productSn: body.productSn ? String(body.productSn) : '',
    remark: body.remark ? String(body.remark) : '',
    adTags,
    weight: body.weight != null ? Number(body.weight) : null,
    title: body.title || `商品 #${body.id}`,
    originalTitle: ext.originalTitle || '',
    description: body.description || '',
    keywords: body.keywords || '',
    currency: body.currency || 'TWD',
    originalPrice: Number(body.originalPrice) || maxPrice || minPrice,
    minPrice,
    maxPrice,
    status: body.status != null ? Number(body.status) : 10,
    tags: mergedTags,
    flag: body.flag || '',
    gender,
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
    categoryId: primaryCatId,
    categoryIds,
    categoryName: primaryCatName,
    categoryNames,
    catL1: catPath[0],
    catL2: catPath[1],
    catL3: catPath[2],
    organize: ext.organize || rawPath[1] || rawPath[0] || primaryCatName || '',
    brand: defaultSupplier.spGroupName || rawPath[1] || rawPath[0] || '蝸牛購自營',
    supplier: ext.supplier || defaultSupplier.supplierName || '',
    sourceProductId: ext.sourceProductId || (body.outerProductId ? String(body.outerProductId) : ''),
    sourceUrl: ext.sourceUrl || '',
    purchaseCurrency: ext.purchaseCurrency || 'CNY',
    purchasePriceCny: firstPurchaseCny,
    storehouseIds: ext.storehouseIds || '',
    storageTypeId: ext.storageTypeId != null ? Number(ext.storageTypeId) : null,
    isPrePurchased: ext.isPrePurchased != null ? Number(ext.isPrePurchased) : 0,
    isStockReserve: ext.isStockReserve != null ? Number(ext.isStockReserve) : 0,
    productParamsHtml,
    productParamsKv: parseProductParamsHtml(productParamsHtml),
    productDetailsHtml,
    productImageUrl: mainImage,
    carouselImages,
    detailImages,
    productVideos: videos,
    productAttributes: normalizeProductAttributes(body),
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
  const hasCreds = Boolean(
    config &&
    config.appKey && String(config.appKey).trim() &&
    config.appSecret && String(config.appSecret).trim()
  );
  if (config && config.mode === 'sample') return 'sample';
  if (hasCreds) return 'live';
  return 'sample';
}

async function syncDictionaries(config) {
  const mode = getEffectiveMode(config);
  if (mode === 'sample') {
    const tree = normalizeCategoryTree(SAMPLE_DICTIONARIES.category_tree);
    return {
      mode: 'sample',
      rootCount: tree.length,
      nodeCount: countCategoryNodes(tree),
      dictionaries: Object.assign({}, SAMPLE_DICTIONARIES, { category_tree: tree })
    };
  }
  const rawTree = await fetchExternalJson(config, '/api/external/product/categories');
  const tree = normalizeCategoryTree(Array.isArray(rawTree) ? rawTree : []);
  const organizes = tree.map((c) => c.name).filter(Boolean);
  return {
    mode: 'live',
    rootCount: tree.length,
    nodeCount: countCategoryNodes(tree),
    dictionaries: {
      organizes,
      category_tree: tree,
      scopes: [],
      dpa_groups: [],
      purchase_groups: []
    }
  };
}

async function testConnection(config) {
  const apiBase = normalizeBaseUrl(config && config.apiBase);
  const appKey = String((config && config.appKey) || '').trim();
  const appSecret = String((config && config.appSecret) || '').trim();
  if (!appKey) {
    const err = new Error('请先填写 App Key（X-App-Key）');
    err.status = 400;
    throw err;
  }
  if (!appSecret) {
    const err = new Error('请先填写或保存 App Secret');
    err.status = 400;
    throw err;
  }
  const testCfg = { apiBase, appKey, appSecret, mode: 'live', timeoutMs: 15000 };
  const t0 = Date.now();
  const [rawTree, pageVo] = await Promise.all([
    fetchExternalJson(testCfg, '/api/external/product/categories'),
    fetchExternalJson(testCfg, '/api/external/product/list', { page: 1, pageSize: 1 })
  ]);
  const latencyMs = Date.now() - t0;
  const tree = normalizeCategoryTree(Array.isArray(rawTree) ? rawTree : []);
  return {
    ok: true,
    apiBase,
    latencyMs,
    rootCount: tree.length,
    nodeCount: countCategoryNodes(tree),
    totalProducts: Number((pageVo && pageVo.total) || 0),
    dictionaries: {
      organizes: tree.map((c) => c.name).filter(Boolean),
      category_tree: tree,
      scopes: [],
      dpa_groups: [],
      purchase_groups: []
    }
  };
}

function normalizeProductIdParam(raw) {
  if (!raw) return '';
  const list = [];
  const seen = new Set();
  for (const tok of String(raw).split(/[\s,，;；]+/)) {
    const s = tok.trim();
    if (!s) continue;
    if (!/^\d{1,19}$/.test(s)) {
      const err = new Error(EXTERNAL_ERR_LABELS.PRODUCT_ID_INVALID);
      err.status = 400;
      throw err;
    }
    if (!seen.has(s)) {
      seen.add(s);
      list.push(s);
      if (list.length >= 1000) break;
    }
  }
  return list.join(',');
}

async function listProducts(config, query, categoryTree) {
  const mode = getEffectiveMode(config);
  const rawPage = Number(query && query.page);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const rawSize = Number(query && (query.pageSize != null ? query.pageSize : query.size));
  const pageSize = Math.max(1, Math.min(100, Number.isFinite(rawSize) && rawSize > 0 ? Math.floor(rawSize) : 20));
  const tree = Array.isArray(categoryTree) && categoryTree.length ? categoryTree : SAMPLE_DICTIONARIES.category_tree;

  const productIdParam = normalizeProductIdParam((query && (query.productId || query.ids)) || '');
  const outerProductId = String((query && query.outerProductId) || '').trim();
  const categoryId = (query && query.categoryId && query.categoryId !== 'all') ? String(query.categoryId).trim() : '';
  const title = String((query && query.title) || '').trim();

  if (mode === 'sample') {
    let items = SAMPLE_PRODUCTS.map((raw) => normalizeProductDetail(raw, tree));
    if (productIdParam) {
      const idSet = new Set(productIdParam.split(',').map(Number));
      items = items.filter((p) => idSet.has(p.id));
    }
    if (outerProductId) {
      items = items.filter((p) => p.outerProductId === outerProductId || p.sourceProductId === outerProductId);
    }
    if (categoryId) {
      const descIds = collectDescendantCategoryIds(tree, categoryId);
      items = items.filter((p) => (p.categoryIds || []).some((cid) => descIds.has(Number(cid))));
    }
    if (title) {
      const kw = title.toLowerCase();
      items = items.filter((p) =>
        p.title.toLowerCase().includes(kw) ||
        String(p.id).includes(kw) ||
        p.skus.some((s) => s.barcode.toLowerCase().includes(kw))
      );
    }
    const total = items.length;
    const start = (page - 1) * pageSize;
    const content = items.slice(start, start + pageSize);
    return { mode: 'sample', page, pageSize, total, totalElements: total, content };
  }

  const params = { page, pageSize };
  if (productIdParam) params.productId = productIdParam;
  if (outerProductId) params.outerProductId = outerProductId;
  if (categoryId) params.categoryId = categoryId;
  if (title) params.title = title;

  const cacheKey = JSON.stringify({
    apiBase: normalizeBaseUrl(config && config.apiBase),
    appKey: String((config && config.appKey) || '').trim(),
    params
  });
  const nowMs = Date.now();
  const cached = LIST_PRODUCTS_CACHE.get(cacheKey);
  if (cached && (nowMs - cached.ts) < LIST_CACHE_FRESH_MS) {
    return { ...cached.data, content: cached.data.content.slice(), cached: true };
  }

  let promise = LIST_PRODUCTS_INFLIGHT.get(cacheKey);
  if (!promise) {
    promise = (async () => {
      const body = await fetchExternalJson(config, '/api/external/product/list', params);
      const rawList = Array.isArray(body && body.list) ? body.list : [];
      const total = body && typeof body.total === 'number' ? body.total : rawList.length;
      const effPage = body && typeof body.page === 'number' ? body.page : page;
      const effSize = body && typeof body.pageSize === 'number' ? body.pageSize : pageSize;
      const out = {
        mode: 'live',
        page: effPage,
        pageSize: effSize,
        total,
        totalElements: total,
        content: rawList.map((row) => normalizeProductDetail(row, tree)).filter(Boolean)
      };
      if (LIST_PRODUCTS_CACHE.size >= LIST_CACHE_MAX_ENTRIES) {
        const oldestKey = LIST_PRODUCTS_CACHE.keys().next().value;
        if (oldestKey !== undefined) LIST_PRODUCTS_CACHE.delete(oldestKey);
      }
      LIST_PRODUCTS_CACHE.set(cacheKey, { ts: Date.now(), data: out });
      return out;
    })();
    LIST_PRODUCTS_INFLIGHT.set(cacheKey, promise);
  }

  try {
    const fresh = await promise;
    return { ...fresh, content: fresh.content.slice() };
  } catch (err) {
    if (cached && (Date.now() - cached.ts) < LIST_CACHE_STALE_MS && isRetryableExternalError(err)) {
      return {
        ...cached.data,
        content: cached.data.content.slice(),
        stale: true,
        warning: `蜗牛购线上接口临时波动（${err.message || '请求异常'}），已自动展示最近缓存数据`
      };
    }
    throw err;
  } finally {
    if (LIST_PRODUCTS_INFLIGHT.get(cacheKey) === promise) {
      LIST_PRODUCTS_INFLIGHT.delete(cacheKey);
    }
  }
}

async function getProductsByIds(config, ids, categoryTree) {
  const mode = getEffectiveMode(config);
  const tree = Array.isArray(categoryTree) && categoryTree.length ? categoryTree : SAMPLE_DICTIONARIES.category_tree;
  const cleanIds = [];
  const seen = new Set();
  for (const rawId of (Array.isArray(ids) ? ids : [])) {
    const n = Number(rawId);
    if (Number.isInteger(n) && n > 0 && !seen.has(n)) {
      seen.add(n);
      cleanIds.push(n);
    }
  }
  if (!cleanIds.length) return { mode, products: [], missingIds: [] };

  if (mode === 'sample') {
    const foundMap = new Map();
    for (const raw of SAMPLE_PRODUCTS) {
      if (seen.has(Number(raw.id))) foundMap.set(Number(raw.id), normalizeProductDetail(raw, tree));
    }
    const products = [];
    const missingIds = [];
    for (const id of cleanIds) {
      if (foundMap.has(id)) products.push(foundMap.get(id));
      else missingIds.push(id);
    }
    return { mode: 'sample', products, missingIds };
  }

  // 对外列表接口支持 productId 逗号分隔（最多 1000 个），每页最多 100 条 -> 按 100 分片批量拉取
  const foundMap = new Map();
  for (let i = 0; i < cleanIds.length; i += 100) {
    const chunk = cleanIds.slice(i, i + 100);
    const res = await listProducts(config, { productId: chunk.join(','), page: 1, pageSize: 100 }, tree);
    for (const p of (res.content || [])) {
      foundMap.set(Number(p.id), p);
    }
  }
  const products = [];
  const missingIds = [];
  for (const id of cleanIds) {
    if (foundMap.has(id)) products.push(foundMap.get(id));
    else missingIds.push(id);
  }
  return { mode: 'live', products, missingIds };
}

async function getProductDetail(config, id, categoryTree) {
  const pid = Number(id);
  const res = await getProductsByIds(config, [pid], categoryTree);
  if (!res.products.length) {
    const msg = res.mode === 'sample'
      ? `样本库中未找到商品 #${pid}（请在「接口配置」填写 App Key 与 App Secret 拉取蜗牛购线上商品）`
      : `蜗牛购线上未找到已上架商品 #${pid}（对外接口仅返回 status=10 的已上架商品）`;
    const err = new Error(msg);
    err.status = 404;
    throw err;
  }
  return { mode: res.mode, product: res.products[0] };
}

async function getUpDownLogs(config) {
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
  return {
    mode: 'live',
    notice: '当前已对接对外开放接口（/api/external/product/*），列表仅返回已上架商品（status=10），不包含历史上下架流水。',
    content: []
  };
}

module.exports = {
  DEFAULT_API_BASE,
  TEST_API_BASE,
  SAMPLE_DICTIONARIES,
  SAMPLE_PRODUCTS,
  normalizeBaseUrl,
  normalizeUrl,
  normalizeCategoryTree,
  countCategoryNodes,
  collectDescendantCategoryIds,
  computeHmacSign,
  buildSignedHeaders,
  unwrapExternalResponse,
  parseProductParamsHtml,
  inferGenderLabel,
  inferGenderFromProduct,
  normalizeProductDetail,
  pickBestSkuImage,
  getEffectiveMode,
  syncDictionaries,
  testConnection,
  listProducts,
  getProductsByIds,
  getProductDetail,
  getUpDownLogs
};
