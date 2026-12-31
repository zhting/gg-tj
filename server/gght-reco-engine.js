'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const xlsxUtil = require('./xlsx-util');
const rawDataMod = require('./raw-data');

const ROOT_DIR = path.resolve(__dirname, '..');
const SEED_DIR = path.resolve(__dirname, 'seed', 'gght-reco');
const TEMPLATE_XLSX_PATH = path.join(SEED_DIR, '后台导出模板.xlsx');
const SEED_PRODUCTS_GZ = path.join(SEED_DIR, 'products.json.gz');
const SEED_COPAIRS_GZ = path.join(SEED_DIR, 'co_pairs.json.gz');
const SEED_ONLINE_JSON = path.join(SEED_DIR, 'online.json');
const DEFAULT_STATE_PATH = path.resolve(ROOT_DIR, process.env.GGHT_RECO_STATE_PATH || 'data/gght-reco-state.json.gz');

const IMG_BASE = 'https://d30pge6d875wp9.cloudfront.net/';
const TIER_LIMIT = 16;

const DOMAIN_EXCEL_LABEL = {
  home: '家居',
  women: '女装',
  men: '男装',
  acc: '配饰',
  beauty: '美妆',
  elec: '电子',
  underwear: '内衣',
  kids: '童装',
  sport: '运动',
  other: '综合'
};

const DOMAIN_PROTO_LABEL = {
  women: '女装及女鞋女包',
  men: '男装及男鞋男包',
  acc: '配饰',
  beauty: '美妆护肤',
  home: '家居生活',
  kids: '童装及玩具',
  elec: '电子数码',
  sport: '运动户外',
  underwear: '内衣家居服',
  other: '综合'
};

const ROLE_LABEL = {
  top: '上衣',
  vest: '背心/吊带',
  dress: '洋装',
  bottom: '下装/裙裤',
  outer: '外套',
  set: '套装',
  shoes: '女鞋',
  bag: '女包',
  homewear: '睡衣/内著',
  sport_w: '运动女装',
  m_top: '男上衣',
  m_bottom: '男下装',
  m_outer: '男外套',
  m_set: '男套装',
  m_shoes: '男鞋',
  m_bag: '男包',
  m_inner: '男内著',
  acc: '配饰',
  beauty: '美妆',
  home: '家居',
  kids: '童装',
  elec: '电子',
  sport: '运动',
  underwear: '内衣',
  other: '综合'
};

const SEASON_LABEL = {
  none: '未标季节',
  summer: '夏季/薄款',
  winter: '冬季/保暖'
};

const WOMEN_ROLES = new Set(['top', 'vest', 'dress', 'bottom', 'outer', 'set', 'shoes', 'bag', 'homewear', 'sport_w']);
const MEN_ROLES = new Set(['m_top', 'm_bottom', 'm_outer', 'm_set', 'm_shoes', 'm_bag', 'm_inner']);

const ROLE_COMPLEMENT_ORDER = {
  top: ['bottom', 'outer', 'shoes', 'bag', 'vest', 'set', 'dress', 'homewear'],
  vest: ['outer', 'bottom', 'top', 'shoes', 'bag', 'set', 'dress'],
  bottom: ['top', 'outer', 'shoes', 'bag', 'vest', 'set', 'dress'],
  outer: ['top', 'bottom', 'dress', 'vest', 'shoes', 'bag', 'set'],
  dress: ['outer', 'shoes', 'bag', 'vest', 'top', 'bottom', 'set'],
  set: ['shoes', 'bag', 'outer', 'top', 'bottom', 'dress', 'vest'],
  shoes: ['bottom', 'dress', 'top', 'bag', 'outer', 'set', 'vest'],
  bag: ['dress', 'top', 'outer', 'shoes', 'bottom', 'set', 'vest'],
  homewear: ['top', 'bottom', 'shoes', 'bag', 'outer', 'vest'],
  sport_w: ['shoes', 'bag', 'top', 'bottom', 'outer', 'set'],
  m_top: ['m_bottom', 'm_outer', 'm_shoes', 'm_bag', 'm_set', 'm_inner'],
  m_bottom: ['m_top', 'm_outer', 'm_shoes', 'm_bag', 'm_set', 'm_inner'],
  m_outer: ['m_top', 'm_bottom', 'm_shoes', 'm_bag', 'm_set', 'm_inner'],
  m_set: ['m_shoes', 'm_bag', 'm_outer', 'm_top', 'm_bottom', 'm_inner'],
  m_shoes: ['m_bottom', 'm_top', 'm_outer', 'm_bag', 'm_set', 'm_inner'],
  m_bag: ['m_top', 'm_bottom', 'm_outer', 'm_shoes', 'm_set'],
  m_inner: ['m_top', 'm_bottom', 'm_shoes', 'm_outer', 'm_bag']
};

const ADJACENT_DOMAINS = {
  women: ['acc', 'underwear', 'beauty', 'home', 'sport'],
  men: ['acc', 'sport', 'elec', 'home', 'underwear'],
  acc: ['women', 'beauty', 'home', 'men', 'underwear'],
  beauty: ['women', 'acc', 'home', 'underwear'],
  underwear: ['women', 'home', 'acc', 'beauty'],
  home: ['elec', 'beauty', 'acc', 'kids', 'sport'],
  elec: ['home', 'sport', 'acc', 'men'],
  kids: ['home', 'women', 'acc', 'sport'],
  sport: ['home', 'elec', 'acc', 'women', 'men'],
  other: ['home', 'acc', 'beauty', 'elec']
};

const BOTTOM_NOTES = [
  null,
  '相似商品候选不足，已放宽：同细分分类内进一步放宽价格范围。仍不跨到无关品类。',
  '同细分分类候选较少，已补充同一二级分类的相邻细分类。仍不跨到无关品类。',
  '相似商品候选不足，已放宽：同细分分类价格放宽到上下50%。仍不跨到无关品类。',
  '相似商品候选不足，已放宽：同细分分类价格放宽到上下80%。仍不跨到无关品类。'
];

/* ---------- Reason codes ----------
   Tier 1:
     0: 同单共购（共购N单）
     1: 搭配补位（共购伙伴关联）
     2: 搭配补位（共购伙伴关联·同单仅N次）
     3: 搭配补位（同单仅N次，未计入共购）
     4: 搭配补位（无同单共购）
     5: 搭配补位（同大类互补热销）
   Tier 2:
     10: 同类替代
     11: 同类替代（价格放宽±50%）
     12: 同类替代（价格放宽±80%）
     13: 同类替代（同二级相邻细分类）
     14: 同类替代（同细分类放宽价位）
   Tier 3:
     20: 当前商品（首页置顶）
     21: 首页·同单共购（共购N单）
     22: 首页·同品类热销
     23: 首页·搭配补位（无同单共购）
     24: 首页·搭配补位（同大类互补热销）
     25: 首页·同二级热销
     26: 首页·相邻品类
*/
function formatExcelReason(code, co) {
  switch (code) {
    case 0: return `同单共购（共购${co}单）`;
    case 1: return '搭配补位（共购伙伴关联）';
    case 2: return `搭配补位（共购伙伴关联·同单仅${co || 1}次）`;
    case 3: return `搭配补位（同单仅${co || 1}次，未计入共购）`;
    case 4: return '搭配补位（无同单共购）';
    case 5: return '搭配补位（同大类互补热销）';
    case 10: return '同类替代';
    case 11: return '同类替代（价格放宽±50%）';
    case 12: return '同类替代（价格放宽±80%）';
    case 13: return '同类替代（同二级相邻细分类）';
    case 14: return '同类替代（同细分类放宽价位）';
    case 20: return '当前商品（首页置顶）';
    case 21: return `首页·同单共购（共购${co}单）`;
    case 22: return '首页·同品类热销';
    case 23: return '首页·搭配补位（无同单共购）';
    case 24: return '首页·搭配补位（同大类互补热销）';
    case 25: return '首页·同二级热销';
    case 26: return '首页·相邻品类';
    default: return '推荐';
  }
}

function protoReasonBadge(code) {
  if (code === 0 || code === 21) return '同单共购';
  if (code >= 1 && code <= 5 || code === 23 || code === 24) return '搭配补位';
  if (code >= 10 && code <= 14) return '同类替代';
  if (code === 22 || code === 25) return '同品类热销';
  if (code === 26) return '相邻品类';
  if (code === 20) return '当前商品';
  return '推荐';
}

function nowIso() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function todayYmd() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function fullImgUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith('http://') || s.startsWith('https://')) return s;
  if (s.startsWith('//')) return 'https:' + s;
  return IMG_BASE + s;
}

function compactImgPath(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith(IMG_BASE)) return s.slice(IMG_BASE.length);
  if (s.startsWith('//d30pge6d875wp9.cloudfront.net/')) return s.slice('//d30pge6d875wp9.cloudfront.net/'.length);
  return s;
}

/* ---------- Domain / Role / Season 规则分类器（与 gght-reco 口径一致） ---------- */
const WINTER_RE = /冬季|冬款|秋冬|加絨|加绒|加厚|保暖|毛呢|羽絨|羽绒|棉服|大衣|毛衣|針織|针织|打底褲|打底裤|發熱|发热|德絨|德绒|羊羔絨|羊羔绒|羊絨|羊绒|刷毛|厚外套|雪地靴|長袖|长袖|衛衣|卫衣|絨面|绒面|鋪棉|铺棉/;
const SUMMER_RE = /夏季|夏款|春夏|薄款|冰絲|冰丝|涼感|凉感|短袖|無袖|无袖|背心|吊帶|吊带|防曬|防晒|透氣|透气|涼鞋|凉鞋|雪紡|雪纺|短褲|短裤|短裙|涼蓆|凉席|涼被|凉被|清涼|清凉/;

function classifySeason(title, c3) {
  const txt = `${title || ''} ${c3 || ''}`;
  const isW = WINTER_RE.test(txt);
  const isS = SUMMER_RE.test(txt);
  if (isW && !isS) return 'winter';
  if (isS && !isW) return 'summer';
  if (isW && isS) {
    if (/冬|加絨|加绒|加厚|羽絨|羽绒|棉服|毛呢|保暖|德絨|德绒|羊羔/.test(txt)) return 'winter';
    if (/夏|冰絲|冰丝|短袖|涼鞋|凉鞋|防曬|防晒/.test(txt)) return 'summer';
  }
  return 'none';
}

function classifyDomainAndRole(c1, c2, c3, title) {
  const s1 = String(c1 || '').trim();
  const s2 = String(c2 || '').trim();
  const s3 = String(c3 || '').trim();
  const t = String(title || '').trim();
  const all = `${s1} ${s2} ${s3} ${t}`;

  if (s1 === '美妝' || s1 === '美妆' || /彩妆|护肤|美妝|美髮/.test(s2)) {
    return { domain: 'beauty', role: 'beauty' };
  }
  if (s1 === '配飾' || s1 === '配饰') {
    return { domain: 'acc', role: 'acc' };
  }
  if (s1 === '電子' || s1 === '电子') {
    return { domain: 'elec', role: 'elec' };
  }
  if (/童装|童裝|兒童玩具|儿童玩具/.test(s2) || /童装|童裝/.test(s1)) {
    return { domain: 'kids', role: 'kids' };
  }
  if (s2 === '內衣' || s2 === '内衣' || s2 === '襪品' || s2 === '袜品') {
    return { domain: 'underwear', role: 'underwear' };
  }
  if (/運動用品|运动用品/.test(s2)) {
    return { domain: 'sport', role: 'sport' };
  }
  // Women domain
  if (/女裝|女装|女鞋|女包/.test(s2)) {
    if (s2.includes('女鞋') || s1 === '鞋子') return { domain: 'women', role: 'shoes' };
    if (s2.includes('女包') || s1 === '包包') return { domain: 'women', role: 'bag' };
    if (/運動|运动/.test(s2)) return { domain: 'women', role: 'sport_w' };
    if (/套裝|套装/.test(s3)) return { domain: 'women', role: 'set' };
    if (/洋裝|洋装|連衣裙|连衣裙/.test(s3) || /連衣裙|连衣裙|洋裝|洋装/.test(t)) return { domain: 'women', role: 'dress' };
    if (/外套|棉服|大衣|夾克|夹克|風衣|风衣|開衫|开衫/.test(s3)) return { domain: 'women', role: 'outer' };
    if (/背心|吊帶|吊带|內搭|内搭/.test(s3)) return { domain: 'women', role: 'vest' };
    if (/褲|裤|裙/.test(s3)) return { domain: 'women', role: 'bottom' };
    if (/睡衣|家居服|內著|内著|內衣|内衣/.test(s3)) return { domain: 'women', role: 'homewear' };
    return { domain: 'women', role: 'top' };
  }
  // Men domain
  if (/男装|男裝|男鞋|男包/.test(s2)) {
    if (s2.includes('男鞋') || s1 === '鞋子') return { domain: 'men', role: 'm_shoes' };
    if (s2.includes('男包') || s1 === '包包') return { domain: 'men', role: 'm_bag' };
    if (/套裝|套装/.test(s3)) return { domain: 'men', role: 'm_set' };
    if (/外套|棉服|大衣|夾克|夹克|風衣|风衣/.test(s3)) return { domain: 'men', role: 'm_outer' };
    if (/內著|内著|內褲|内裤|睡衣/.test(s3)) return { domain: 'men', role: 'm_inner' };
    if (/褲|裤/.test(s3)) return { domain: 'men', role: 'm_bottom' };
    return { domain: 'men', role: 'm_top' };
  }
  if (/家居|家纺|家紡|鍋廠|锅厂/.test(s1)) {
    return { domain: 'home', role: 'home' };
  }
  if (/女士|女款|女裝|女装|女鞋|女包|連衣裙|洋裝/.test(all) && !/男/.test(all)) {
    if (/鞋|靴/.test(all)) return { domain: 'women', role: 'shoes' };
    if (/包|皮夾|錢包/.test(all)) return { domain: 'women', role: 'bag' };
    if (/褲|裤|裙/.test(all)) return { domain: 'women', role: 'bottom' };
    if (/外套|大衣|夾克/.test(all)) return { domain: 'women', role: 'outer' };
    return { domain: 'women', role: 'top' };
  }
  if (/男士|男款|男裝|男装|男鞋|男包/.test(all) && !/女/.test(all)) {
    if (/鞋|靴/.test(all)) return { domain: 'men', role: 'm_shoes' };
    if (/包|皮夾|錢包/.test(all)) return { domain: 'men', role: 'm_bag' };
    if (/褲|裤/.test(all)) return { domain: 'men', role: 'm_bottom' };
    if (/外套|大衣|夾克/.test(all)) return { domain: 'men', role: 'm_outer' };
    return { domain: 'men', role: 'm_top' };
  }
  return { domain: 'home', role: 'home' };
}

function isHardCompatible(a, b) {
  if (!a || !b || a.id === b.id) return false;
  if ((a.domain === 'women' && b.domain === 'men') || (a.domain === 'men' && b.domain === 'women')) return false;
  if ((a.season === 'summer' && b.season === 'winter') || (a.season === 'winter' && b.season === 'summer')) return false;
  return true;
}

/* ---------- 标题双字相似度工具（用于分类三为空或细分排序） ---------- */
const STOP_TITLE_RE = /[\s\dA-Za-z【】\[\]()（）《》「」『』.,，。、!！?？:：;；/\\|~`@#$%^&*_+=\-'"·‧]+/g;
const GENERIC_WORDS_RE = /新款|熱賣|热卖|爆款|特惠|買一送一|买一送一|買二送一|买二送一|買三送二|买三送二|拍一發|拍一发|入組|入组|件裝|件装|正品|官方|推薦|推荐|限時|限时|超值|好用|必備|必备|台灣|台湾|現貨|现货|包郵|包邮/g;

function extractBigrams(title) {
  const clean = String(title || '').replace(GENERIC_WORDS_RE, '').replace(STOP_TITLE_RE, '');
  const set = new Set();
  for (let i = 0; i < clean.length - 1; i++) {
    set.add(clean.slice(i, i + 2));
  }
  if (!set.size && clean.length) set.add(clean);
  return set;
}

function bigramDice(setA, setB) {
  if (!setA.size || !setB.size) return 0;
  let inter = 0;
  const small = setA.size <= setB.size ? setA : setB;
  const big = setA.size <= setB.size ? setB : setA;
  for (const g of small) {
    if (big.has(g)) inter++;
  }
  return (2 * inter) / (setA.size + setB.size);
}

function styleClusterKey(title) {
  const clean = String(title || '').replace(GENERIC_WORDS_RE, '').replace(STOP_TITLE_RE, '');
  return clean.slice(0, 4) || clean;
}

function calcMedian(arr) {
  if (!arr || !arr.length) return 0;
  const sorted = arr.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/* ---------- 角色搭配权重 ---------- */
function rolePairWeight(src, cand) {
  if (src.domain === 'women' || src.domain === 'men') {
    if (cand.domain === src.domain) {
      if (cand.role === src.role) return 0.72;
      const comp = ROLE_COMPLEMENT_ORDER[src.role] || [];
      const idx = comp.indexOf(cand.role);
      if (idx === 0 || idx === 1) return 1.55;
      if (idx === 2 || idx === 3) return 1.38;
      if (idx >= 4) return 1.18;
      return 1.05;
    }
    if (cand.domain === 'acc' || cand.domain === 'underwear') return 0.95;
    return 0.65;
  }
  if (cand.domain === src.domain) {
    if (cand.c2 && src.c2 && cand.c2 !== src.c2) return 1.32;
    if (cand.c3 && src.c3 && cand.c3 !== src.c3) return 1.12;
    return 0.92;
  }
  const adj = ADJACENT_DOMAINS[src.domain] || [];
  return adj.includes(cand.domain) ? 0.72 : 0.45;
}

function priceCompatWeight(pA, pB) {
  const a = Math.max(1, Number(pA) || 200);
  const b = Math.max(1, Number(pB) || 200);
  const ratio = Math.max(a, b) / Math.min(a, b);
  if (ratio <= 1.5) return 1.12;
  if (ratio <= 2.5) return 1.0;
  if (ratio <= 4.0) return 0.88;
  return 0.74;
}

/* ==========================================================
   核心三档推荐全量计算引擎（每档上限 16 个 + 6 项硬性校验）
   ========================================================== */
function computeAllRecommendations(productsMap, coPairsArr) {
  const t0 = Date.now();
  const prodIds = Object.keys(productsMap);
  const allProds = prodIds.map((id) => productsMap[id]);
  allProds.sort((a, b) => (b.orders - a.orders) || (Number(a.id) - Number(b.id)));

  // Index structures
  const byDomain = new Map();
  const byDomainRole = new Map();
  const byDomainC2 = new Map();
  const byC1C2 = new Map();
  const byC1C2C3 = new Map();
  const bigramsById = new Map();
  const clusterById = new Map();

  const pushMap = (map, key, val) => {
    let arr = map.get(key);
    if (!arr) { arr = []; map.set(key, arr); }
    arr.push(val);
  };

  for (const p of allProds) {
    const id = String(p.id);
    pushMap(byDomain, p.domain, p);
    pushMap(byDomainRole, `${p.domain}|${p.role}`, p);
    pushMap(byDomainC2, `${p.domain}|${p.c2 || ''}`, p);
    pushMap(byC1C2, `${p.c1 || ''}|${p.c2 || ''}`, p);
    if (p.c3) {
      pushMap(byC1C2C3, `${p.c1 || ''}|${p.c2 || ''}|${p.c3}`, p);
    }
    bigramsById.set(id, extractBigrams(p.name));
    clusterById.set(id, styleClusterKey(p.name));
  }

  // Domain -> ordered list of distinct c2 buckets (sorted by top product orders)
  const domainC2List = new Map();
  for (const [dom, list] of byDomain.entries()) {
    const c2Seen = new Set();
    const c2Arr = [];
    for (const p of list) {
      const c2k = p.c2 || '';
      if (!c2Seen.has(c2k)) {
        c2Seen.add(c2k);
        c2Arr.push(c2k);
      }
    }
    domainC2List.set(dom, c2Arr);
  }

  // Inverted bigram index per (c1|c2) bucket for fast c3-empty Tier 2 similarity
  const c1c2BigramIndex = new Map();
  for (const [key, list] of byC1C2.entries()) {
    if (list.length <= 40) continue;
    const inv = new Map();
    for (let i = 0; i < list.length; i++) {
      const bg = bigramsById.get(String(list[i].id));
      for (const g of bg) {
        let arr = inv.get(g);
        if (!arr) { arr = []; inv.set(g, arr); }
        arr.push(list[i]);
      }
    }
    // Prune overly generic bigrams (>30% of bucket)
    const maxDf = Math.max(25, Math.floor(list.length * 0.3));
    for (const [g, arr] of inv.entries()) {
      if (arr.length > maxDf) inv.delete(g);
    }
    c1c2BigramIndex.set(key, inv);
  }

  // Adjacency lists from coPairs (only active on-sale products)
  const adjGe2 = new Map(); // id -> Array<[otherId, co]>
  const adjEq1 = new Map(); // id -> Array<[otherId, 1]>
  const coLookup = new Map(); // id -> Map<otherId, co>
  let activePairsGe2 = 0;

  for (const pair of (coPairsArr || [])) {
    const a = String(pair[0]);
    const b = String(pair[1]);
    const co = Number(pair[2]) || 0;
    if (a === b || co <= 0 || !productsMap[a] || !productsMap[b]) continue;
    const pA = productsMap[a];
    const pB = productsMap[b];
    if (!isHardCompatible(pA, pB)) continue;

    let mA = coLookup.get(a);
    if (!mA) { mA = new Map(); coLookup.set(a, mA); }
    if ((mA.get(b) || 0) < co) mA.set(b, co);

    let mB = coLookup.get(b);
    if (!mB) { mB = new Map(); coLookup.set(b, mB); }
    if ((mB.get(a) || 0) < co) mB.set(a, co);
  }

  for (const [id, m] of coLookup.entries()) {
    const g2 = [];
    const g1 = [];
    for (const [oid, co] of m.entries()) {
      if (co >= 2) {
        g2.push([oid, co]);
        if (id < oid) activePairsGe2++;
      } else {
        g1.push([oid, co]);
      }
    }
    if (g2.length) {
      g2.sort((x, y) => (y[1] - x[1]) || (productsMap[y[0]].orders - productsMap[x[0]].orders));
      adjGe2.set(id, g2);
    }
    if (g1.length) {
      g1.sort((x, y) => productsMap[y[0]].orders - productsMap[x[0]].orders);
      adjEq1.set(id, g1);
    }
  }

  const recos = {};
  // Tier statistics accumulators
  const t1Stats = { full16: 0, empty: 0, totalSlots: 0, coSlots: 0, fillSlots: 0 };
  const t2Stats = { full16: 0, empty: 0, totalSlots: 0, band30: 0, band50: 0, band80: 0, bandAdjC3: 0, bandWide: 0 };
  const t3Stats = { full16: 0, empty: 0, totalSlots: 0 };

  for (let pIdx = 0; pIdx < allProds.length; pIdx++) {
    const src = allProds[pIdx];
    const sid = String(src.id);
    const isApparel = WOMEN_ROLES.has(src.role) || MEN_ROLES.has(src.role);
    const srcCoMap = coLookup.get(sid);
    const srcBigrams = bigramsById.get(sid);

    /* ---------- 1档 · 中段搭配（上限 16） ---------- */
    const t1 = [];
    const t1Set = new Set([sid]);
    let sameRoleCount = 0;
    const rawCoList = adjGe2.get(sid) || [];
    const scoredCo = [];

    for (let i = 0; i < rawCoList.length; i++) {
      const [cid, co] = rawCoList[i];
      const cand = productsMap[cid];
      if (!cand || !isHardCompatible(src, cand)) continue;
      const cos = co / Math.sqrt((Math.max(1, src.orders) + 5) * (Math.max(1, cand.orders) + 5));
      const rw = rolePairWeight(src, cand);
      const pw = priceCompatWeight(src.price, cand.price);
      const sw = (src.season !== 'none' && src.season === cand.season) ? 1.15 : 1.0;
      const score = cos * rw * pw * sw * (1 + Math.log2(co) * 0.25);
      scoredCo.push({ cid, co, cand, score });
    }
    scoredCo.sort((a, b) => b.score - a.score);

    const overflowCo = [];
    for (let i = 0; i < scoredCo.length; i++) {
      const it = scoredCo[i];
      if (t1Set.has(it.cid)) continue;
      if (t1.length >= TIER_LIMIT) {
        overflowCo.push(it);
        continue;
      }
      if (isApparel && it.cand.role === src.role) {
        if (sameRoleCount >= 2) {
          overflowCo.push(it);
          continue;
        }
        sameRoleCount++;
      }
      t1.push([it.cid, 0, it.co]);
      t1Set.add(it.cid);
    }

    const t1CoCount = t1.length;
    const t1CandCount = scoredCo.length;

    // 2-hop co-purchase partner scoring (only computed when Tier 1 needs fallback)
    let twoHopList = null;
    const getTwoHop = () => {
      if (twoHopList !== null) return twoHopList;
      const scoreMap = new Map();
      const topNeighbors = rawCoList.slice(0, 12);
      for (let i = 0; i < topNeighbors.length; i++) {
        const [nid, co1] = topNeighbors[i];
        const nList = adjGe2.get(nid) || [];
        const lim = Math.min(nList.length, 20);
        for (let j = 0; j < lim; j++) {
          const [gid, co2] = nList[j];
          if (gid === sid || t1Set.has(gid)) continue;
          const gCand = productsMap[gid];
          if (!gCand || gCand.domain !== src.domain || !isHardCompatible(src, gCand)) continue;
          const add = Math.min(co1, co2) / Math.sqrt(Math.max(1, gCand.orders) + 5);
          scoreMap.set(gid, (scoreMap.get(gid) || 0) + add);
        }
      }
      twoHopList = Array.from(scoreMap.entries())
        .sort((a, b) => b[1] - a[1] || (productsMap[b[0]].orders - productsMap[a[0]].orders))
        .map(([gid]) => gid);
      return twoHopList;
    };

    if (t1.length < TIER_LIMIT) {
      if (isApparel) {
        // First try 2-hop partners in complementary roles
        const hops = getTwoHop();
        for (let i = 0; i < hops.length && t1.length < TIER_LIMIT; i++) {
          const gid = hops[i];
          if (t1Set.has(gid)) continue;
          const gc = productsMap[gid];
          if (gc.role === src.role && sameRoleCount >= 2) continue;
          const co1 = (srcCoMap && srcCoMap.get(gid)) || 0;
          if (gc.role === src.role) sameRoleCount++;
          t1.push([gid, co1 === 1 ? 2 : 1, co1]);
          t1Set.add(gid);
        }
        // Try co === 1 in same domain
        const eq1List = adjEq1.get(sid) || [];
        for (let i = 0; i < eq1List.length && t1.length < TIER_LIMIT; i++) {
          const cid = eq1List[i][0];
          if (t1Set.has(cid)) continue;
          const cand = productsMap[cid];
          if (!cand || cand.domain !== src.domain || !isHardCompatible(src, cand)) continue;
          if (cand.role === src.role && sameRoleCount >= 2) continue;
          if (cand.role === src.role) sameRoleCount++;
          t1.push([cid, 3, 1]);
          t1Set.add(cid);
        }
        // Rotate across complementary roles in same domain
        const compRoles = ROLE_COMPLEMENT_ORDER[src.role] || [];
        const rolePools = compRoles.map((rKey) => {
          const arr = byDomainRole.get(`${src.domain}|${rKey}`) || [];
          return { arr, idx: 0 };
        });
        let progressed = true;
        while (t1.length < TIER_LIMIT && progressed) {
          progressed = false;
          for (let ri = 0; ri < rolePools.length && t1.length < TIER_LIMIT; ri++) {
            const rp = rolePools[ri];
            while (rp.idx < rp.arr.length) {
              const cand = rp.arr[rp.idx++];
              const cid = String(cand.id);
              if (t1Set.has(cid) || !isHardCompatible(src, cand)) continue;
              t1.push([cid, 4, 0]);
              t1Set.add(cid);
              progressed = true;
              break;
            }
          }
        }
      } else {
        // Non-apparel: 1) same-domain 2-hop co-purchase partners
        const hops = getTwoHop();
        for (let i = 0; i < hops.length && t1.length < TIER_LIMIT; i++) {
          const gid = hops[i];
          if (t1Set.has(gid)) continue;
          const co1 = (srcCoMap && srcCoMap.get(gid)) || 0;
          t1.push([gid, co1 === 1 ? 2 : 1, co1]);
          t1Set.add(gid);
        }
        // 2) same-domain co === 1
        const eq1List = adjEq1.get(sid) || [];
        for (let i = 0; i < eq1List.length && t1.length < TIER_LIMIT; i++) {
          const cid = eq1List[i][0];
          if (t1Set.has(cid)) continue;
          const cand = productsMap[cid];
          if (!cand || cand.domain !== src.domain || !isHardCompatible(src, cand)) continue;
          t1.push([cid, 3, 1]);
          t1Set.add(cid);
        }
        // 3) Rotate across DIFFERENT c2 buckets within same domain (complementary bestsellers)
        const c2Keys = (domainC2List.get(src.domain) || []).filter((k) => k !== (src.c2 || ''));
        const c2Pools = c2Keys.map((k) => ({ arr: byDomainC2.get(`${src.domain}|${k}`) || [], idx: 0 }));
        let progressed = true;
        while (t1.length < TIER_LIMIT && progressed) {
          progressed = false;
          for (let ci = 0; ci < c2Pools.length && t1.length < TIER_LIMIT; ci++) {
            const cp = c2Pools[ci];
            while (cp.idx < cp.arr.length) {
              const cand = cp.arr[cp.idx++];
              const cid = String(cand.id);
              if (t1Set.has(cid) || !isHardCompatible(src, cand)) continue;
              t1.push([cid, 5, 0]);
              t1Set.add(cid);
              progressed = true;
              break;
            }
          }
        }
        // 4) If domain has only 1 c2 or still < 16, fill from same domain different c3
        if (t1.length < TIER_LIMIT) {
          const domList = byDomain.get(src.domain) || [];
          for (let i = 0; i < domList.length && t1.length < TIER_LIMIT; i++) {
            const cand = domList[i];
            const cid = String(cand.id);
            if (t1Set.has(cid) || !isHardCompatible(src, cand)) continue;
            t1.push([cid, 5, 0]);
            t1Set.add(cid);
          }
        }
      }
      // Final safety fallback for tiny domains: adjacent compatible domain
      if (t1.length < TIER_LIMIT) {
        const adjDoms = ADJACENT_DOMAINS[src.domain] || [];
        for (let di = 0; di < adjDoms.length && t1.length < TIER_LIMIT; di++) {
          const list = byDomain.get(adjDoms[di]) || [];
          for (let i = 0; i < list.length && t1.length < TIER_LIMIT; i++) {
            const cand = list[i];
            const cid = String(cand.id);
            if (t1Set.has(cid) || !isHardCompatible(src, cand)) continue;
            t1.push([cid, 5, 0]);
            t1Set.add(cid);
          }
        }
      }
    }

    /* ---------- 2档 · 底部相似（上限 16） ---------- */
    const t2 = [];
    const t2Set = new Set([sid]);
    let t2NoteIdx = 0;
    const srcPrice = Math.max(1, Number(src.price) || 1);

    const scoreSim = (cand) => {
      const cid = String(cand.id);
      const dice = bigramDice(srcBigrams, bigramsById.get(cid));
      const pDiff = Math.abs((Number(cand.price) || srcPrice) - srcPrice) / srcPrice;
      const pScore = 1 / (1 + pDiff * 1.6);
      const popScore = Math.log2(Math.max(1, cand.orders) + 1) / 14;
      const seasonBonus = (src.season !== 'none' && cand.season === src.season) ? 0.12 : 0;
      return dice * 2.2 + pScore * 0.9 + popScore * 0.45 + seasonBonus;
    };

    if (src.c3) {
      const c3Key = `${src.c1 || ''}|${src.c2 || ''}|${src.c3}`;
      const c3Pool = byC1C2C3.get(c3Key) || [];
      const b30 = [], b50 = [], b80 = [], bWide = [];
      for (let i = 0; i < c3Pool.length; i++) {
        const cand = c3Pool[i];
        const cid = String(cand.id);
        if (cid === sid || cand.domain !== src.domain || !isHardCompatible(src, cand)) continue;
        const rel = Math.abs((Number(cand.price) || srcPrice) - srcPrice) / srcPrice;
        const sc = scoreSim(cand);
        if (rel <= 0.30) b30.push({ cid, sc, cand });
        else if (rel <= 0.50) b50.push({ cid, sc, cand });
        else if (rel <= 0.80) b80.push({ cid, sc, cand });
        else bWide.push({ cid, sc, cand });
      }
      const addFromBand = (band, reasonCode) => {
        if (!band.length || t2.length >= TIER_LIMIT) return 0;
        band.sort((a, b) => b.sc - a.sc);
        let added = 0;
        for (let i = 0; i < band.length && t2.length < TIER_LIMIT; i++) {
          if (t2Set.has(band[i].cid)) continue;
          const co = (srcCoMap && srcCoMap.get(band[i].cid)) || 0;
          t2.push([band[i].cid, reasonCode, co]);
          t2Set.add(band[i].cid);
          added++;
        }
        return added;
      };

      const a30 = addFromBand(b30, 10);
      const a50 = addFromBand(b50, 11);
      const a80 = addFromBand(b80, 12);
      if (a80 > 0) t2NoteIdx = 4;
      else if (a50 > 0) t2NoteIdx = 3;

      // Next: adjacent c3 within same (c1, c2) & same domain
      let aAdj = 0;
      if (t2.length < TIER_LIMIT) {
        const c2Pool = byC1C2.get(`${src.c1 || ''}|${src.c2 || ''}`) || [];
        const adjCands = [];
        const scanLim = Math.min(c2Pool.length, 320);
        for (let i = 0; i < scanLim; i++) {
          const cand = c2Pool[i];
          const cid = String(cand.id);
          if (t2Set.has(cid) || cand.domain !== src.domain || !isHardCompatible(src, cand)) continue;
          if (cand.c3 === src.c3) continue;
          if (isApparel && cand.role !== src.role) continue;
          const rel = Math.abs((Number(cand.price) || srcPrice) - srcPrice) / srcPrice;
          if (rel > 0.85) continue;
          adjCands.push({ cid, sc: scoreSim(cand), cand });
        }
        aAdj = addFromBand(adjCands, 13);
        if (aAdj > 0 && !t2NoteIdx) t2NoteIdx = 2;
      }

      // Finally: same c3 any price
      const aWide = addFromBand(bWide, 14);
      if (aWide > 0 && !t2NoteIdx) t2NoteIdx = 1;

      t2Stats.band30 += a30;
      t2Stats.band50 += a50;
      t2Stats.band80 += a80;
      t2Stats.bandAdjC3 += aAdj;
      t2Stats.bandWide += aWide;
    } else {
      // c3 is empty: match within same (c1, c2) by title bigram similarity, max 3 per style cluster
      const c2Key = `${src.c1 || ''}|${src.c2 || ''}`;
      const inv = c1c2BigramIndex.get(c2Key);
      let candidates;
      if (inv && srcBigrams.size) {
        const hitCounts = new Map();
        for (const g of srcBigrams) {
          const list = inv.get(g);
          if (!list) continue;
          for (let i = 0; i < list.length; i++) {
            const p = list[i];
            hitCounts.set(p, (hitCounts.get(p) || 0) + 1);
          }
        }
        candidates = Array.from(hitCounts.keys());
      } else {
        candidates = byC1C2.get(c2Key) || [];
      }

      const b30 = [], b50 = [], b80 = [], bWide = [];
      for (let i = 0; i < candidates.length; i++) {
        const cand = candidates[i];
        const cid = String(cand.id);
        if (cid === sid || cand.domain !== src.domain || !isHardCompatible(src, cand)) continue;
        const dice = bigramDice(srcBigrams, bigramsById.get(cid));
        if (dice < 0.08) continue;
        const rel = Math.abs((Number(cand.price) || srcPrice) - srcPrice) / srcPrice;
        const sc = dice * 3.0 + (1 / (1 + rel)) * 0.7 + (Math.log2(Math.max(1, cand.orders) + 1) / 16);
        if (rel <= 0.30) b30.push({ cid, sc, cand });
        else if (rel <= 0.50) b50.push({ cid, sc, cand });
        else if (rel <= 0.80) b80.push({ cid, sc, cand });
        else bWide.push({ cid, sc, cand });
      }

      const clusterCounts = new Map();
      const addClusterCapped = (band, reasonCode) => {
        if (!band.length || t2.length >= TIER_LIMIT) return 0;
        band.sort((a, b) => b.sc - a.sc);
        let added = 0;
        for (let i = 0; i < band.length && t2.length < TIER_LIMIT; i++) {
          const cid = band[i].cid;
          if (t2Set.has(cid)) continue;
          const ck = clusterById.get(cid) || cid;
          const curCnt = clusterCounts.get(ck) || 0;
          if (curCnt >= 3) continue;
          clusterCounts.set(ck, curCnt + 1);
          const co = (srcCoMap && srcCoMap.get(cid)) || 0;
          t2.push([cid, reasonCode, co]);
          t2Set.add(cid);
          added++;
        }
        return added;
      };

      const a30 = addClusterCapped(b30, 10);
      const a50 = addClusterCapped(b50, 11);
      const a80 = addClusterCapped(b80, 12);
      const aWide = addClusterCapped(bWide, 14);
      if (aWide > 0) t2NoteIdx = 1;
      else if (a80 > 0) t2NoteIdx = 4;
      else if (a50 > 0) t2NoteIdx = 3;

      t2Stats.band30 += a30;
      t2Stats.band50 += a50;
      t2Stats.band80 += a80;
      t2Stats.bandWide += aWide;
    }

    /* ---------- 3档 · 首页推荐（上限 16，第 1 位固定源商品自身，第 2–16 位严格排除自身及 1/2 档） ---------- */
    const t3 = [[sid, 20, 0]];
    const t3Used = new Set([sid]);
    for (let i = 0; i < t1.length; i++) t3Used.add(t1[i][0]);
    for (let i = 0; i < t2.length; i++) t3Used.add(t2[i][0]);

    // 3A: Overflow real co-purchase (co >= 2) not in Tier 1/2
    for (let i = 0; i < overflowCo.length && t3.length < TIER_LIMIT; i++) {
      const it = overflowCo[i];
      if (t3Used.has(it.cid) || !isHardCompatible(src, it.cand)) continue;
      t3.push([it.cid, 21, it.co]);
      t3Used.add(it.cid);
    }

    // 3B: Interleave same-category hot (c3/role) and complementary pairing fallback
    if (t3.length < TIER_LIMIT) {
      const hotPool = src.c3
        ? (byC1C2C3.get(`${src.c1 || ''}|${src.c2 || ''}|${src.c3}`) || [])
        : (byC1C2.get(`${src.c1 || ''}|${src.c2 || ''}`) || []);
      const pairPool = isApparel
        ? (ROLE_COMPLEMENT_ORDER[src.role] || []).reduce((acc, rk) => {
            const arr = byDomainRole.get(`${src.domain}|${rk}`) || [];
            for (let k = 0; k < Math.min(arr.length, 25); k++) acc.push(arr[k]);
            return acc;
          }, [])
        : (domainC2List.get(src.domain) || [])
            .filter((k) => k !== (src.c2 || ''))
            .reduce((acc, k) => {
              const arr = byDomainC2.get(`${src.domain}|${k}`) || [];
              for (let j = 0; j < Math.min(arr.length, 20); j++) acc.push(arr[j]);
              return acc;
            }, []);

      let hi = 0;
      let pi = 0;
      const pairCode = isApparel ? 23 : 24;
      while (t3.length < TIER_LIMIT && (hi < hotPool.length || pi < pairPool.length)) {
        // Take 1 hot
        while (hi < hotPool.length && t3.length < TIER_LIMIT) {
          const cand = hotPool[hi++];
          const cid = String(cand.id);
          if (t3Used.has(cid) || !isHardCompatible(src, cand)) continue;
          t3.push([cid, 22, 0]);
          t3Used.add(cid);
          break;
        }
        // Take 1 pair
        while (pi < pairPool.length && t3.length < TIER_LIMIT) {
          const cand = pairPool[pi++];
          const cid = String(cand.id);
          if (t3Used.has(cid) || !isHardCompatible(src, cand)) continue;
          t3.push([cid, pairCode, 0]);
          t3Used.add(cid);
          break;
        }
      }
    }

    // 3C: Same c2 bestsellers
    if (t3.length < TIER_LIMIT) {
      const c2Pool = byC1C2.get(`${src.c1 || ''}|${src.c2 || ''}`) || [];
      for (let i = 0; i < c2Pool.length && t3.length < TIER_LIMIT; i++) {
        const cand = c2Pool[i];
        const cid = String(cand.id);
        if (t3Used.has(cid) || !isHardCompatible(src, cand)) continue;
        t3.push([cid, 25, 0]);
        t3Used.add(cid);
      }
    }

    // 3D: Same domain -> adjacent domains bestsellers (guarantees 100% full 16)
    if (t3.length < TIER_LIMIT) {
      const domainSeq = [src.domain].concat(ADJACENT_DOMAINS[src.domain] || []);
      for (let di = 0; di < domainSeq.length && t3.length < TIER_LIMIT; di++) {
        const list = byDomain.get(domainSeq[di]) || [];
        for (let i = 0; i < list.length && t3.length < TIER_LIMIT; i++) {
          const cand = list[i];
          const cid = String(cand.id);
          if (t3Used.has(cid) || !isHardCompatible(src, cand)) continue;
          t3.push([cid, di === 0 ? 25 : 26, 0]);
          t3Used.add(cid);
        }
      }
    }

    // Final safety across any compatible domain if catalog is tiny
    if (t3.length < TIER_LIMIT) {
      for (let i = 0; i < allProds.length && t3.length < TIER_LIMIT; i++) {
        const cand = allProds[i];
        const cid = String(cand.id);
        if (t3Used.has(cid) || !isHardCompatible(src, cand)) continue;
        t3.push([cid, 26, 0]);
        t3Used.add(cid);
      }
    }

    // Accumulate tier stats
    if (t1.length >= TIER_LIMIT) t1Stats.full16++;
    if (t1.length === 0) t1Stats.empty++;
    t1Stats.totalSlots += t1.length;
    t1Stats.coSlots += t1CoCount;
    t1Stats.fillSlots += (t1.length - t1CoCount);

    if (t2.length >= TIER_LIMIT) t2Stats.full16++;
    if (t2.length === 0) t2Stats.empty++;
    t2Stats.totalSlots += t2.length;

    if (t3.length >= TIER_LIMIT) t3Stats.full16++;
    if (t3.length === 0) t3Stats.empty++;
    t3Stats.totalSlots += t3.length;

    recos[sid] = {
      t1,
      t1Co: t1CoCount,
      t1Cand: t1CandCount,
      t2,
      t2Note: t2NoteIdx,
      t3
    };
  }

  /* ---------- 6 项硬性校验 ---------- */
  const validation = validateAllRecommendations(productsMap, recos);
  const n = allProds.length || 1;

  const tierStats = {
    totalProducts: allProds.length,
    t1: {
      full16: t1Stats.full16,
      full16Pct: Number(((t1Stats.full16 * 100) / n).toFixed(2)),
      empty: t1Stats.empty,
      avgCount: Number((t1Stats.totalSlots / n).toFixed(2)),
      coSlots: t1Stats.coSlots,
      fillSlots: t1Stats.fillSlots
    },
    t2: {
      full16: t2Stats.full16,
      full16Pct: Number(((t2Stats.full16 * 100) / n).toFixed(2)),
      empty: t2Stats.empty,
      avgCount: Number((t2Stats.totalSlots / n).toFixed(2)),
      band30: t2Stats.band30,
      band50: t2Stats.band50,
      band80: t2Stats.band80,
      bandAdjC3: t2Stats.bandAdjC3,
      bandWide: t2Stats.bandWide
    },
    t3: {
      full16: t3Stats.full16,
      full16Pct: Number(((t3Stats.full16 * 100) / n).toFixed(2)),
      empty: t3Stats.empty,
      avgCount: Number((t3Stats.totalSlots / n).toFixed(2))
    },
    activePairsGe2,
    elapsedMs: Date.now() - t0
  };

  return { recos, tierStats, validation };
}

function validateAllRecommendations(productsMap, recos) {
  let selfReco = 0;
  let intraDup = 0;
  let t3Overlap = 0;
  let offShelf = 0;
  let genderCross = 0;
  let seasonConflict = 0;

  for (const [sid, r] of Object.entries(recos)) {
    const src = productsMap[sid];
    if (!src) continue;
    const t1 = r.t1 || [];
    const t2 = r.t2 || [];
    const t3 = r.t3 || [];

    const s1 = new Set();
    for (const [cid] of t1) {
      if (cid === sid) selfReco++;
      if (s1.has(cid)) intraDup++;
      s1.add(cid);
      const c = productsMap[cid];
      if (!c) { offShelf++; continue; }
      if ((src.domain === 'women' && c.domain === 'men') || (src.domain === 'men' && c.domain === 'women')) genderCross++;
      if ((src.season === 'summer' && c.season === 'winter') || (src.season === 'winter' && c.season === 'summer')) seasonConflict++;
    }

    const s2 = new Set();
    for (const [cid] of t2) {
      if (cid === sid) selfReco++;
      if (s2.has(cid)) intraDup++;
      s2.add(cid);
      const c = productsMap[cid];
      if (!c) { offShelf++; continue; }
      if ((src.domain === 'women' && c.domain === 'men') || (src.domain === 'men' && c.domain === 'women')) genderCross++;
      if ((src.season === 'summer' && c.season === 'winter') || (src.season === 'winter' && c.season === 'summer')) seasonConflict++;
    }

    const s3 = new Set();
    for (let i = 0; i < t3.length; i++) {
      const cid = t3[i][0];
      if (i === 0) {
        if (cid !== sid) selfReco++;
      } else {
        if (cid === sid) selfReco++;
        if (s1.has(cid) || s2.has(cid)) t3Overlap++;
      }
      if (s3.has(cid)) intraDup++;
      s3.add(cid);
      const c = productsMap[cid];
      if (!c) { offShelf++; continue; }
      if (i > 0) {
        if ((src.domain === 'women' && c.domain === 'men') || (src.domain === 'men' && c.domain === 'women')) genderCross++;
        if ((src.season === 'summer' && c.season === 'winter') || (src.season === 'winter' && c.season === 'summer')) seasonConflict++;
      }
    }
  }

  return {
    passed: selfReco === 0 && intraDup === 0 && t3Overlap === 0 && offShelf === 0 && genderCross === 0 && seasonConflict === 0,
    selfReco,
    intraDup,
    t3Overlap,
    offShelf,
    genderCross,
    seasonConflict
  };
}

/* ==========================================================
   状态加载 / 持久化（内存缓存 + data/gght-reco-state.json.gz）
   ========================================================== */
let MEM_STATE = null;
let ONLINE_SNAP = null;

function loadOnlineSnapshot() {
  if (ONLINE_SNAP) return ONLINE_SNAP;
  try {
    if (fs.existsSync(SEED_ONLINE_JSON)) {
      ONLINE_SNAP = JSON.parse(fs.readFileSync(SEED_ONLINE_JSON, 'utf8'));
      return ONLINE_SNAP;
    }
  } catch (e) {}
  ONLINE_SNAP = {};
  return ONLINE_SNAP;
}

function loadSeedProductsAndPairs() {
  if (!fs.existsSync(SEED_PRODUCTS_GZ)) {
    throw new Error(`种子商品库缺失：${SEED_PRODUCTS_GZ}`);
  }
  const P = JSON.parse(zlib.gunzipSync(fs.readFileSync(SEED_PRODUCTS_GZ)).toString('utf8'));
  const coPairs = fs.existsSync(SEED_COPAIRS_GZ)
    ? JSON.parse(zlib.gunzipSync(fs.readFileSync(SEED_COPAIRS_GZ)).toString('utf8'))
    : [];

  const products = {};
  for (const [id, arr] of Object.entries(P.items || {})) {
    const sid = String(id);
    const c1 = P.cats[arr[4]] || '';
    const c2 = P.cats[arr[5]] || '';
    const c3 = P.cats[arr[6]] || '';
    const domain = P.domains[arr[7]] || 'home';
    const role = P.roles[arr[8]] || 'home';
    const season = P.seasons[arr[9]] || 'none';
    const priceSrc = P.priceSrcs[arr[2]] || '订单表成交价中位数';
    products[sid] = {
      id: sid,
      name: String(arr[0] || ''),
      price: Math.round(Number(arr[1]) || 0),
      priceSrc,
      img: String(arr[3] || ''),
      c1,
      c2,
      c3,
      domain,
      role,
      season,
      orders: Number(arr[10]) || 0,
      banners: Array.isArray(arr[11]) ? arr[11] : []
    };
  }
  return {
    products,
    coPairs,
    seedStats: P.stats || {
      rows: 772280,
      orders: 284652,
      products: 27063,
      onSale: Object.keys(products).length,
      pairsGe2: 62323,
      withImg: 132
    }
  };
}

function saveStateToDisk(st, statePath) {
  const target = statePath || DEFAULT_STATE_PATH;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmpPath = target + '.tmp';
  const payload = zlib.gzipSync(JSON.stringify(st), { level: 6 });
  fs.writeFileSync(tmpPath, payload);
  fs.renameSync(tmpPath, target);
}

function buildBaselineState() {
  const { products, coPairs, seedStats } = loadSeedProductsAndPairs();
  const { recos, tierStats, validation } = computeAllRecommendations(products, coPairs);
  const withImg = Object.values(products).filter((p) => Boolean(p.img)).length;
  return {
    version: 1,
    meta: {
      dataSource: '《有效订单明细表.xlsx》与《商品销售明细表20261224~20261230.xlsx》（2026-05-01 至 2026-12-30，772,280 行 / 284,652 单）',
      catalogDate: '2026-12-30',
      updatedAt: nowIso(),
      recomputedAt: nowIso(),
      stats: {
        rows: seedStats.rows || 772280,
        orders: seedStats.orders || 284652,
        products: seedStats.products || Object.keys(products).length,
        onSale: Object.keys(products).length,
        pairsGe2: Math.max(seedStats.pairsGe2 || 0, tierStats.activePairsGe2 || 0),
        withImg
      },
      tierStats,
      validation,
      importBatches: [
        {
          id: 'seed_baseline',
          fileName: '预置基线：有效订单明细表 + 20261224~1230 合并目录',
          mode: 'baseline',
          rowCount: seedStats.rows || 772280,
          orderCount: seedStats.orders || 284652,
          onSaleAfter: Object.keys(products).length,
          dateRange: '2026-05-01 ~ 2026-12-30',
          importedAt: '2026-12-31 00:00:00'
        }
      ]
    },
    products,
    coPairs,
    recos
  };
}

function getState(statePath) {
  const target = statePath || DEFAULT_STATE_PATH;
  if (MEM_STATE && MEM_STATE._path === target) return MEM_STATE;
  if (fs.existsSync(target)) {
    try {
      const parsed = JSON.parse(zlib.gunzipSync(fs.readFileSync(target)).toString('utf8'));
      if (parsed && parsed.products && parsed.recos && parsed.meta) {
        parsed._path = target;
        MEM_STATE = parsed;
        return MEM_STATE;
      }
    } catch (err) {
      console.warn('[GGHT-RECO] 读取缓存失败，重建基线:', err && err.message ? err.message : err);
    }
  }
  const fresh = buildBaselineState();
  saveStateToDisk(fresh, target);
  fresh._path = target;
  MEM_STATE = fresh;
  return MEM_STATE;
}

function recomputeCurrentState(statePath) {
  const st = getState(statePath);
  const { recos, tierStats, validation } = computeAllRecommendations(st.products, st.coPairs);
  st.recos = recos;
  st.meta.tierStats = tierStats;
  st.meta.validation = validation;
  st.meta.recomputedAt = nowIso();
  st.meta.updatedAt = st.meta.recomputedAt;
  st.meta.stats.onSale = Object.keys(st.products).length;
  st.meta.stats.withImg = Object.values(st.products).filter((p) => Boolean(p.img)).length;
  st.meta.stats.pairsGe2 = Math.max(tierStats.activePairsGe2 || 0, st.meta.stats.pairsGe2 || 0);
  saveStateToDisk(st, st._path || statePath);
  return getSummary(st._path || statePath);
}

function resetToBaseline(statePath) {
  const target = statePath || DEFAULT_STATE_PATH;
  const fresh = buildBaselineState();
  saveStateToDisk(fresh, target);
  fresh._path = target;
  MEM_STATE = fresh;
  return getSummary(target);
}

/* ==========================================================
   订单数据导入（支持 .xlsx / .csv / .json / 后台原始订单表）
   ========================================================== */
const COL_ALIASES = {
  orderNo: ['订单号', '訂單號', 'order_code', 'orderno', 'order_no', 'orderid', 'order_id'],
  orderTime: ['下单时间', '下單時間', 'created_at', 'ordertime', 'createdat', '日期', '时间'],
  productId: ['商品id', '商品編號', '商品编号', 'product_id', 'productid', 'pid', 'id'],
  productName: ['商品名称', '商品名稱', '商品标题', '商品標題', 'product_title', 'producttitle', 'title', 'name'],
  status: ['商品状态', '商品狀態', '上下架状态', 'status'],
  qty: ['数量', '數量', 'quantity', 'qty', '件数'],
  price: ['下单价格(twd)', '下單價格(twd)', '下单价格', '成交价', '单价', '折后价', 'discount_price', 'price', 'min_price', 'minprice'],
  c1: ['分类一', '分類一', '一级分类', '一級分類', 'category1_name', 'categoryname1', 'c1'],
  c2: ['分类二', '分類二', '二级分类', '二級分類', 'category2_name', 'categoryname2', 'c2'],
  c3: ['分类三', '分類三', '三级分类', '三級分類', 'category3_name', 'categoryname3', 'c3'],
  img: ['商品主图', '商品图片', '主图', 'product_image_url', 'productimageurl', 'product_image', 'image', 'img']
};

function mapHeaderIndexes(headers) {
  const norm = headers.map((h) => String(h || '').trim().toLowerCase());
  const idxMap = {};
  for (const [field, aliases] of Object.entries(COL_ALIASES)) {
    let found = -1;
    for (const al of aliases) {
      const i = norm.indexOf(al.toLowerCase());
      if (i >= 0) { found = i; break; }
    }
    if (found < 0) {
      for (const al of aliases) {
        const i = norm.findIndex((h) => h.includes(al.toLowerCase()));
        if (i >= 0) { found = i; break; }
      }
    }
    idxMap[field] = found;
  }
  return idxMap;
}

function isOffShelfStatus(rawStatus) {
  const s = String(rawStatus == null ? '' : rawStatus).trim().toLowerCase();
  if (!s) return false;
  if (s.includes('下架') || s === '-1' || s === '0' || s === 'off' || s === 'false') return true;
  return false;
}

function parseOrderLinesFromBuffer(buffer, fileName) {
  const lower = String(fileName || '').toLowerCase();
  const isZip = Buffer.isBuffer(buffer) && buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4B;

  const lines = [];
  const pushNormalizedLine = (obj) => {
    const pid = String(obj.productId || '').trim().replace(/\.0+$/, '');
    if (!pid || !/^\d+$/.test(pid)) return;
    const orderNo = String(obj.orderNo || '').trim();
    const orderTime = xlsxUtil.excelSerialToDateStr(obj.orderTime || '');
    const qty = Math.max(1, Math.round(Number(obj.qty) || 1));
    const unitPrice = Number(obj.price) || 0;
    const paidAmount = unitPrice > 0 ? Math.round(unitPrice * qty) : 0;
    lines.push({
      orderNo,
      orderTime,
      productId: pid,
      productName: String(obj.productName || '').trim(),
      offShelf: isOffShelfStatus(obj.status),
      qty,
      unitPrice,
      paidAmount,
      c1: String(obj.c1 || '').trim(),
      c2: String(obj.c2 || '').trim(),
      c3: String(obj.c3 || '').trim(),
      img: compactImgPath(obj.img || '')
    });
  };

  if (lower.endsWith('.xlsx') || isZip) {
    let idxMap = null;
    xlsxUtil.parseXlsxRows(buffer, {
      onRow: (row, headers) => {
        if (!idxMap) idxMap = mapHeaderIndexes(headers);
        if (idxMap.productId < 0) return;
        const get = (k) => (idxMap[k] >= 0 ? row[idxMap[k]] : '');
        pushNormalizedLine({
          orderNo: get('orderNo'),
          orderTime: get('orderTime'),
          productId: get('productId'),
          productName: get('productName'),
          status: get('status'),
          qty: get('qty'),
          price: get('price'),
          c1: get('c1'),
          c2: get('c2'),
          c3: get('c3'),
          img: get('img')
        });
      }
    });
    if (!idxMap || idxMap.productId < 0) {
      throw new Error('Excel 表格中未识别到「商品ID」列（请确认包含 订单号、商品ID、商品名称、数量、下单价格(TWD)、分类一/二/三 等表头）');
    }
    return lines;
  }

  const text = Buffer.isBuffer(buffer) ? buffer.toString('utf8') : String(buffer || '');
  const trimmed = text.trim();
  if (lower.endsWith('.json') || trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed);
    let recs = [];
    if (Array.isArray(parsed)) {
      // Check if wnsys multi-category wrapper
      const orderCat = parsed.find((x) => x && x.category === '原始订单' && Array.isArray(x.records));
      recs = orderCat ? orderCat.records : parsed;
    } else if (parsed && Array.isArray(parsed.records)) {
      recs = parsed.records;
    } else if (parsed && Array.isArray(parsed.orders)) {
      recs = parsed.orders;
    }
    for (const r of recs) {
      if (!r || typeof r !== 'object') continue;
      if (r.sku_infos) {
        const skus = rawDataMod.parseBraceKvList(r.sku_infos);
        for (const sk of skus) {
          pushNormalizedLine({
            orderNo: r.order_code || r.order_id,
            orderTime: r.created_at || '',
            productId: sk.product_id,
            productName: sk.product_title,
            status: '已上架',
            qty: sk.quantity || 1,
            price: sk.discount_price || sk.original_price || 0,
            img: sk.product_image_url || ''
          });
        }
      } else {
        pushNormalizedLine({
          orderNo: r['订单号'] || r.order_code || r.orderNo || r.order_no || r.order_id || '',
          orderTime: r['下单时间'] || r.created_at || r.orderTime || '',
          productId: r['商品ID'] || r['商品id'] || r.product_id || r.productId || r.id || '',
          productName: r['商品名称'] || r['商品标题'] || r.product_title || r.productTitle || r.title || r.name || '',
          status: r['商品状态'] != null ? r['商品状态'] : r.status,
          qty: r['数量'] || r.quantity || r.qty || 1,
          price: r['下单价格(TWD)'] || r['下单价格'] || r.discount_price || r.price || r.min_price || r.minPrice || 0,
          c1: r['分类一'] || r.category1_name || r.categoryName1 || r.c1 || '',
          c2: r['分类二'] || r.category2_name || r.categoryName2 || r.c2 || '',
          c3: r['分类三'] || r.category3_name || r.categoryName3 || r.c3 || '',
          img: r['商品主图'] || r.product_image_url || r.productImageUrl || r.img || ''
        });
      }
    }
    return lines;
  }

  // CSV fallback
  let idxMap = null;
  xlsxUtil.parseCsvRows(text, {
    onRow: (row, headers) => {
      if (!idxMap) idxMap = mapHeaderIndexes(headers);
      if (idxMap.productId < 0) return;
      const get = (k) => (idxMap[k] >= 0 ? row[idxMap[k]] : '');
      pushNormalizedLine({
        orderNo: get('orderNo'),
        orderTime: get('orderTime'),
        productId: get('productId'),
        productName: get('productName'),
        status: get('status'),
        qty: get('qty'),
        price: get('price'),
        c1: get('c1'),
        c2: get('c2'),
        c3: get('c3'),
        img: get('img')
      });
    }
  });
  if (!idxMap || idxMap.productId < 0) {
    throw new Error('CSV 中未识别到「商品ID」列');
  }
  return lines;
}

function ingestOrderLines(lines, opts = {}) {
  const mode = opts.mode === 'replace' ? 'replace' : 'merge';
  const fileName = String(opts.fileName || '订单导入').trim();
  const statePath = opts.statePath || DEFAULT_STATE_PATH;

  if (!Array.isArray(lines) || !lines.length) {
    throw new Error('未解析到有效的订单商品行（请检查文件格式与商品ID列）');
  }

  const st = getState(statePath);
  const existingProducts = st.products || {};

  // Aggregate imported lines by product and by orderNo
  const prodAgg = new Map(); // pid -> { name, c1, c2, c3, img, paidList, orderSet, lastTime, offShelf }
  const orderBuckets = new Map(); // orderNo -> Set<pid>
  let minDate = '';
  let maxDate = '';

  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    const pid = ln.productId;
    const tStr = String(ln.orderTime || '').slice(0, 19);
    if (tStr) {
      if (!minDate || tStr < minDate) minDate = tStr;
      if (!maxDate || tStr > maxDate) maxDate = tStr;
    }

    let agg = prodAgg.get(pid);
    if (!agg) {
      agg = {
        id: pid,
        name: ln.productName,
        c1: ln.c1,
        c2: ln.c2,
        c3: ln.c3,
        img: ln.img,
        paidList: [],
        orderSet: new Set(),
        lineCount: 0,
        lastTime: tStr,
        offShelf: ln.offShelf
      };
      prodAgg.set(pid, agg);
    } else {
      if (!agg.name && ln.productName) agg.name = ln.productName;
      if (!agg.c1 && ln.c1) agg.c1 = ln.c1;
      if (!agg.c2 && ln.c2) agg.c2 = ln.c2;
      if (!agg.c3 && ln.c3) agg.c3 = ln.c3;
      if (!agg.img && ln.img) agg.img = ln.img;
      if (!tStr || !agg.lastTime || tStr >= agg.lastTime) {
        agg.lastTime = tStr || agg.lastTime;
        agg.offShelf = ln.offShelf;
        if (ln.productName) agg.name = ln.productName;
        if (ln.c1) agg.c1 = ln.c1;
        if (ln.c2) agg.c2 = ln.c2;
        if (ln.c3) agg.c3 = ln.c3;
      }
    }
    agg.lineCount++;
    if (ln.paidAmount > 0 && agg.paidList.length < 5000) agg.paidList.push(ln.paidAmount);
    if (ln.orderNo) {
      agg.orderSet.add(ln.orderNo);
      let ob = orderBuckets.get(ln.orderNo);
      if (!ob) { ob = new Set(); orderBuckets.set(ln.orderNo, ob); }
      ob.add(pid);
    }
  }

  // Build new co-purchase counts from imported orders
  const newPairCounts = new Map();
  for (const pidSet of orderBuckets.values()) {
    if (pidSet.size < 2 || pidSet.size > 40) continue;
    const arr = Array.from(pidSet).sort();
    for (let i = 0; i < arr.length; i++) {
      for (let j = i + 1; j < arr.length; j++) {
        const k = `${arr[i]}:${arr[j]}`;
        newPairCounts.set(k, (newPairCounts.get(k) || 0) + 1);
      }
    }
  }

  // Optional metadata enrichment from local SQLite raw_data (products/monitor/ad_insights) if provided
  const enrichMap = opts.enrichMap || {};

  let nextProducts = {};
  let addedProducts = 0;
  let updatedProducts = 0;
  let removedOffShelf = 0;

  if (mode === 'merge') {
    nextProducts = Object.assign({}, existingProducts);
  }

  for (const [pid, agg] of prodAgg.entries()) {
    const prev = existingProducts[pid] || null;
    const enr = enrichMap[pid] || null;

    if (agg.offShelf) {
      if (nextProducts[pid]) {
        delete nextProducts[pid];
        removedOffShelf++;
      }
      continue;
    }

    const name = agg.name || (prev && prev.name) || (enr && enr.name) || `商品 #${pid}`;
    const c1 = agg.c1 || (prev && prev.c1) || (enr && enr.c1) || '';
    const c2 = agg.c2 || (prev && prev.c2) || (enr && enr.c2) || '';
    const c3 = agg.c3 || (prev && prev.c3) || (enr && enr.c3) || '';
    const img = agg.img || (prev && prev.img) || (enr && enr.img) || '';
    const banners = (prev && Array.isArray(prev.banners) && prev.banners.length) ? prev.banners : (img ? [img] : []);

    const medianPaid = agg.paidList.length ? Math.round(calcMedian(agg.paidList)) : 0;
    let price = medianPaid || (prev ? prev.price : 0) || (enr ? enr.price : 0);
    let priceSrc = medianPaid ? '订单表实付中位数(数量×单价)' : ((prev && prev.priceSrc) || '订单表成交价中位数');
    if (prev && prev.priceSrc === '公开接口minPrice' && prev.price > 0) {
      price = prev.price;
      priceSrc = prev.priceSrc;
    }

    const addedOrders = agg.orderSet.size || agg.lineCount;
    const orders = mode === 'merge' && prev ? (prev.orders + addedOrders) : addedOrders;

    let domain, role, season;
    if (prev && (!agg.c1 || (agg.c1 === prev.c1 && agg.c2 === prev.c2 && agg.c3 === prev.c3))) {
      domain = prev.domain;
      role = prev.role;
      season = prev.season;
    } else {
      const cls = classifyDomainAndRole(c1, c2, c3, name);
      domain = cls.domain;
      role = cls.role;
      season = classifySeason(name, c3);
    }

    if (nextProducts[pid]) updatedProducts++;
    else addedProducts++;

    nextProducts[pid] = {
      id: pid,
      name,
      price,
      priceSrc,
      img,
      c1,
      c2,
      c3,
      domain,
      role,
      season,
      orders,
      banners
    };
  }

  // Merge or replace co-purchase graph
  const mergedPairs = new Map();
  if (mode === 'merge') {
    for (const [a, b, co] of (st.coPairs || [])) {
      const k = Number(a) < Number(b) ? `${a}:${b}` : `${b}:${a}`;
      mergedPairs.set(k, (mergedPairs.get(k) || 0) + (Number(co) || 0));
    }
  }
  for (const [k, co] of newPairCounts.entries()) {
    mergedPairs.set(k, (mergedPairs.get(k) || 0) + co);
  }
  const nextCoPairs = [];
  for (const [k, co] of mergedPairs.entries()) {
    const [a, b] = k.split(':');
    if (nextProducts[a] && nextProducts[b]) {
      nextCoPairs.push([Number(a), Number(b), co]);
    }
  }

  // Recompute full 3-tier recommendations
  const { recos, tierStats, validation } = computeAllRecommendations(nextProducts, nextCoPairs);

  const importedOrderCount = orderBuckets.size;
  const dateRange = minDate && maxDate ? `${minDate.slice(0, 10)} ~ ${maxDate.slice(0, 10)}` : todayYmd();
  const batchRec = {
    id: `imp_${Date.now().toString(36)}`,
    fileName,
    mode,
    rowCount: lines.length,
    orderCount: importedOrderCount,
    uniqueProducts: prodAgg.size,
    addedProducts,
    updatedProducts,
    removedOffShelf,
    newCoPairs: newPairCounts.size,
    onSaleAfter: Object.keys(nextProducts).length,
    dateRange,
    importedAt: nowIso()
  };

  const prevBatches = Array.isArray(st.meta.importBatches) ? st.meta.importBatches : [];
  const nextBatches = mode === 'replace' ? [batchRec] : [batchRec].concat(prevBatches).slice(0, 30);

  const totalRows = mode === 'replace' ? lines.length : ((st.meta.stats.rows || 0) + lines.length);
  const totalOrders = mode === 'replace' ? importedOrderCount : ((st.meta.stats.orders || 0) + importedOrderCount);
  const totalAllProds = mode === 'replace' ? prodAgg.size : Math.max(st.meta.stats.products || 0, Object.keys(nextProducts).length);
  const withImg = Object.values(nextProducts).filter((p) => Boolean(p.img)).length;

  const nextState = {
    version: 1,
    meta: {
      dataSource: mode === 'replace'
        ? `《${fileName}》（${dateRange}，${lines.length.toLocaleString('en-US')} 行 / ${importedOrderCount.toLocaleString('en-US')} 单，全量重建）`
        : `${st.meta.dataSource} + 增量导入《${fileName}》（+${lines.length.toLocaleString('en-US')} 行 / +${importedOrderCount.toLocaleString('en-US')} 单）`,
      catalogDate: (maxDate && maxDate.slice(0, 10)) || todayYmd(),
      updatedAt: nowIso(),
      recomputedAt: nowIso(),
      stats: {
        rows: totalRows,
        orders: totalOrders,
        products: totalAllProds,
        onSale: Object.keys(nextProducts).length,
        pairsGe2: tierStats.activePairsGe2,
        withImg
      },
      tierStats,
      validation,
      importBatches: nextBatches
    },
    products: nextProducts,
    coPairs: nextCoPairs,
    recos
  };

  saveStateToDisk(nextState, statePath);
  nextState._path = statePath;
  MEM_STATE = nextState;

  return {
    batch: batchRec,
    summary: getSummary(statePath)
  };
}

function importOrdersFromBuffer(buffer, opts = {}) {
  const lines = parseOrderLinesFromBuffer(buffer, opts.fileName || '');
  return ingestOrderLines(lines, opts);
}

function importOrdersFromRawDb(db, opts = {}) {
  const rawOrders = rawDataMod.queryRawData(db, 'orders', { exportAll: '1' });
  const enrichMap = {};

  // Enrich titles/categories/images from raw_data monitor, ad_insights, products if available
  const tryLoadCat = (catKey, mapper) => {
    try {
      const res = rawDataMod.queryRawData(db, catKey, { exportAll: '1' });
      for (const it of (res.items || [])) mapper(it.raw || {});
    } catch (e) {}
  };
  tryLoadCat('monitor', (r) => {
    const pid = String(r.product_id || '');
    if (!pid) return;
    enrichMap[pid] = {
      name: r.product_title || '',
      c1: r.category1_name || '',
      c2: r.category2_name || '',
      c3: r.category3_name || '',
      price: Math.round(Number(r.min_price) || 0),
      img: compactImgPath(r.product_image || '')
    };
  });
  tryLoadCat('ad_insights', (r) => {
    const pid = String(r.productId || '');
    if (!pid) return;
    const prev = enrichMap[pid] || {};
    enrichMap[pid] = {
      name: prev.name || r.productTitle || '',
      c1: prev.c1 || r.categoryName1 || '',
      c2: prev.c2 || r.categoryName2 || '',
      c3: prev.c3 || r.categoryName3 || '',
      price: prev.price || Math.round(Number(r.minPrice) || 0),
      img: prev.img || compactImgPath(r.productImageUrl || '')
    };
  });

  const lines = [];
  for (const it of (rawOrders.items || [])) {
    const r = it.raw || {};
    const skus = (it._computed && Array.isArray(it._computed.skus)) ? it._computed.skus : rawDataMod.parseBraceKvList(r.sku_infos);
    for (const sk of skus) {
      const pid = String(sk.product_id || '').trim();
      if (!pid || !/^\d+$/.test(pid)) continue;
      const qty = Math.max(1, Math.round(Number(sk.quantity) || 1));
      const unitPrice = Number(sk.discount_price || sk.original_price) || 0;
      const enr = enrichMap[pid] || {};
      lines.push({
        orderNo: String(r.order_code || r.order_id || ''),
        orderTime: (it._computed && it._computed.createdAt) || r.created_at || '',
        productId: pid,
        productName: sk.product_title || enr.name || '',
        offShelf: false,
        qty,
        unitPrice,
        paidAmount: Math.round(unitPrice * qty),
        c1: enr.c1 || '',
        c2: enr.c2 || '',
        c3: enr.c3 || '',
        img: compactImgPath(sk.product_image_url || enr.img || '')
      });
    }
  }

  return ingestOrderLines(lines, {
    mode: opts.mode || 'merge',
    fileName: '原始数据·原始订单同步',
    enrichMap,
    statePath: opts.statePath
  });
}

/* ==========================================================
   查询 / 详情 / 移动端原型动态数据接口
   ========================================================== */
function getSummary(statePath) {
  const st = getState(statePath);
  const sampleIds = ['298439', '363475', '426359', '340471', '253652'];
  const samples = sampleIds
    .filter((id) => Boolean(st.products[id] && st.recos[id]))
    .map((id) => formatProductSummary(st, id));

  // If replace mode doesn't have the 5 classic sample IDs, provide top 5 by orders
  if (!samples.length) {
    const top5 = Object.values(st.products)
      .sort((a, b) => b.orders - a.orders)
      .slice(0, 5);
    for (const p of top5) samples.push(formatProductSummary(st, p.id));
  }

  return {
    meta: st.meta,
    samples
  };
}

function formatProductSummary(st, id) {
  const p = st.products[String(id)];
  const r = st.recos[String(id)];
  if (!p) return null;
  return {
    id: p.id,
    name: p.name,
    price: p.price,
    priceSrc: p.priceSrc,
    img: fullImgUrl(p.img),
    c1: p.c1,
    c2: p.c2,
    c3: p.c3,
    domain: p.domain,
    domainLabel: DOMAIN_EXCEL_LABEL[p.domain] || p.domain,
    domainProtoLabel: DOMAIN_PROTO_LABEL[p.domain] || p.domain,
    role: p.role,
    roleLabel: ROLE_LABEL[p.role] || p.role,
    season: p.season,
    seasonLabel: SEASON_LABEL[p.season] || '未标季节',
    orders: p.orders,
    t1Count: r ? r.t1.length : 0,
    t1Co: r ? r.t1Co : 0,
    t1Cand: r ? r.t1Cand : 0,
    t2Count: r ? r.t2.length : 0,
    t3Count: r ? r.t3.length : 0
  };
}

function filterProductList(st, opts = {}) {
  const kw = String(opts.kw || '').trim().toLowerCase();
  const domain = opts.domain && opts.domain !== 'all' ? String(opts.domain) : '';
  const c1 = opts.c1 && opts.c1 !== 'all' ? String(opts.c1) : '';
  const season = opts.season && opts.season !== 'all' ? String(opts.season) : '';
  const coFilter = opts.coFilter && opts.coFilter !== 'all' ? String(opts.coFilter) : '';
  const sort = String(opts.sort || 'orders_desc');

  const all = Object.values(st.products);
  const domains = {};
  const c1s = {};
  const seasons = {};
  for (const p of all) {
    domains[p.domain] = (domains[p.domain] || 0) + 1;
    if (p.c1) c1s[p.c1] = (c1s[p.c1] || 0) + 1;
    seasons[p.season] = (seasons[p.season] || 0) + 1;
  }

  const filtered = all.filter((p) => {
    const r = st.recos[p.id];
    if (domain && p.domain !== domain) return false;
    if (c1 && p.c1 !== c1) return false;
    if (season && p.season !== season) return false;
    if (coFilter === 'has_co' && (!r || r.t1Co <= 0)) return false;
    if (coFilter === 'cold' && r && r.t1Co > 0) return false;
    if (coFilter === 't2_empty' && r && r.t2.length > 0) return false;
    if (kw) {
      const hay = `${p.id} ${p.name} ${p.c1} ${p.c2} ${p.c3}`.toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    const ra = st.recos[a.id];
    const rb = st.recos[b.id];
    if (sort === 'orders_asc') return a.orders - b.orders;
    if (sort === 'price_desc') return b.price - a.price;
    if (sort === 'price_asc') return a.price - b.price;
    if (sort === 'co_desc') return ((rb && rb.t1Co) || 0) - ((ra && ra.t1Co) || 0) || (b.orders - a.orders);
    if (sort === 't2_asc') return ((ra && ra.t2.length) || 0) - ((rb && rb.t2.length) || 0) || (b.orders - a.orders);
    return (b.orders - a.orders) || (Number(a.id) - Number(b.id));
  });

  const toFacets = (obj) => Object.entries(obj)
    .sort((a, b) => b[1] - a[1])
    .map(([value, count]) => ({ value, count }));

  return {
    filtered,
    facets: {
      domains: toFacets(domains).map((x) => ({ value: x.value, label: DOMAIN_EXCEL_LABEL[x.value] || x.value, count: x.count })),
      c1s: toFacets(c1s),
      seasons: toFacets(seasons).map((x) => ({ value: x.value, label: SEASON_LABEL[x.value] || x.value, count: x.count }))
    }
  };
}

function queryProducts(opts = {}, statePath) {
  const st = getState(statePath);
  const { filtered, facets } = filterProductList(st, opts);
  const pageSize = Math.max(1, Math.min(200, Math.floor(Number(opts.pageSize) || 20)));
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.max(1, Math.min(totalPages, Math.floor(Number(opts.page) || 1)));
  const offset = (page - 1) * pageSize;

  const items = filtered.slice(offset, offset + pageSize).map((p) => formatProductSummary(st, p.id));
  return {
    meta: st.meta,
    facets,
    items,
    total,
    page,
    pageSize,
    totalPages
  };
}

function expandRecoItem(st, tuple) {
  const [cid, code, co] = tuple;
  const p = st.products[String(cid)];
  if (!p) return null;
  return {
    id: p.id,
    name: p.name,
    price: p.price,
    priceSrc: p.priceSrc,
    img: fullImgUrl(p.img),
    c1: p.c1,
    c2: p.c2,
    c3: p.c3,
    domain: p.domain,
    domainLabel: DOMAIN_EXCEL_LABEL[p.domain] || p.domain,
    role: p.role,
    roleLabel: ROLE_LABEL[p.role] || p.role,
    orders: p.orders,
    reasonCode: code,
    reason: protoReasonBadge(code),
    excelReason: formatExcelReason(code, co),
    co: Number(co) || 0
  };
}

const topByDomainCache = new WeakMap();

function getTopByDomain(st) {
  const hit = topByDomainCache.get(st);
  if (hit) return hit;
  const map = {};
  const all = Object.values(st.products || {});
  all.sort((a, b) => (b.orders - a.orders) || (Number(a.id) - Number(b.id)));
  for (let i = 0; i < all.length; i++) {
    const p = all[i];
    if (!map[p.domain]) map[p.domain] = [];
    if (map[p.domain].length < 48) map[p.domain].push(p);
  }
  topByDomainCache.set(st, map);
  return map;
}

function buildPrototypeHomeScreens(st, sid, r) {
  // Screen 1: up to 16 interleaved (~50% 同类替代, ~30% 搭配, ~20% 同品类热销) matching gght-reco/assets/app.js
  const src = st.products[sid];
  const srcDom = src.domain;
  const topByDomain = getTopByDomain(st);
  const used = new Set([sid]);
  const simPool = (r.t2 || []).map((t) => expandRecoItem(st, t)).filter(Boolean);
  const pairPool = (r.t1 || []).map((t) => expandRecoItem(st, t)).filter(Boolean);
  const t3Rest = (r.t3 || []).slice(1).map((t) => expandRecoItem(st, t)).filter(Boolean);
  const hotPool = t3Rest.filter((x) => x.reasonCode === 22 || x.reasonCode === 25);
  const adjPool = t3Rest.filter((x) => x.reasonCode === 26);

  const takeUnique = (pool, maxN) => {
    const out = [];
    for (let i = 0; i < pool.length && out.length < maxN; i++) {
      if (used.has(pool[i].id)) continue;
      used.add(pool[i].id);
      out.push(pool[i]);
    }
    return out;
  };

  const s1Sim = takeUnique(simPool, 8);
  const s1Pair = takeUnique(pairPool, 5);
  const s1Hot = takeUnique(hotPool, 3);
  if (s1Hot.length < 3) {
    const extraHot = (topByDomain[srcDom] || []).filter((p) => !used.has(p.id) && isHardCompatible(src, p));
    for (let i = 0; i < extraHot.length && s1Hot.length < 3; i++) {
      used.add(extraHot[i].id);
      const item = expandRecoItem(st, [extraHot[i].id, 22, 0]);
      if (item) s1Hot.push(item);
    }
  }

  // Interleave smoothly: sim, sim, pair, sim, hot, pair...
  const home1 = [];
  let iS = 0, iP = 0, iH = 0;
  while (home1.length < 16 && (iS < s1Sim.length || iP < s1Pair.length || iH < s1Hot.length)) {
    if (iS < s1Sim.length) home1.push(s1Sim[iS++]);
    if (iS < s1Sim.length && home1.length < 16) home1.push(s1Sim[iS++]);
    if (iP < s1Pair.length && home1.length < 16) home1.push(s1Pair[iP++]);
    if (iH < s1Hot.length && home1.length < 16) home1.push(s1Hot[iH++]);
  }
  // Top up home1 if short
  for (const extra of takeUnique(t3Rest.concat(simPool, pairPool), 16 - home1.length)) {
    home1.push(extra);
  }

  // Screen 2: remaining same-domain items
  const home2 = takeUnique(
    simPool.concat(pairPool, t3Rest).filter((x) => x.domain === srcDom),
    16
  );
  if (home2.length < 16) {
    const sameDomTop = (topByDomain[srcDom] || []).filter((p) => !used.has(p.id) && isHardCompatible(src, p));
    for (let i = 0; i < sameDomTop.length && home2.length < 16; i++) {
      used.add(sameDomTop[i].id);
      const item = expandRecoItem(st, [sameDomTop[i].id, 25, 0]);
      if (item) home2.push(item);
    }
  }

  // Screen 3: adjacent domain items (interleaved across ADJACENT_DOMAINS[srcDom])
  const home3 = takeUnique(adjPool.concat(t3Rest.filter((x) => x.domain !== srcDom)), 16);
  if (home3.length < 16) {
    const adjDoms = ADJACENT_DOMAINS[srcDom] || [];
    const pools = adjDoms.map((d) => ({ arr: topByDomain[d] || [], idx: 0 }));
    let progressed = true;
    while (home3.length < 16 && progressed) {
      progressed = false;
      for (let pi = 0; pi < pools.length && home3.length < 16; pi++) {
        const pl = pools[pi];
        while (pl.idx < pl.arr.length) {
          const cand = pl.arr[pl.idx++];
          if (used.has(cand.id) || !isHardCompatible(src, cand)) continue;
          used.add(cand.id);
          const item = expandRecoItem(st, [cand.id, 26, 0]);
          if (item) home3.push(item);
          progressed = true;
          break;
        }
      }
    }
  }

  return { home1, home2, home3 };
}

function getProductDetail(pid, statePath) {
  const st = getState(statePath);
  const sid = String(pid || '').trim();
  const p = st.products[sid];
  const r = st.recos[sid];
  if (!p || !r) return null;

  const t1 = (r.t1 || []).map((t) => expandRecoItem(st, t)).filter(Boolean);
  const t2 = (r.t2 || []).map((t) => expandRecoItem(st, t)).filter(Boolean);
  const t3 = (r.t3 || []).map((t) => expandRecoItem(st, t)).filter(Boolean);
  const screens = buildPrototypeHomeScreens(st, sid, r);
  const online = loadOnlineSnapshot();

  return {
    product: Object.assign(formatProductSummary(st, sid), {
      banners: (p.banners && p.banners.length ? p.banners : (p.img ? [p.img] : [])).map(fullImgUrl)
    }),
    reco: {
      tier1: t1,
      midCo: r.t1Co || 0,
      midCand: r.t1Cand || 0,
      tier2: t2,
      bottomNote: BOTTOM_NOTES[r.t2Note] || null,
      tier3: t3,
      home1: screens.home1,
      home2: screens.home2,
      home3: screens.home3
    },
    onlineSnapshot: online[sid] || null,
    meta: st.meta
  };
}

/* ==========================================================
   按「后台导出模板.xlsx」生成 3 档推荐 Excel Buffer
   ========================================================== */
function formatTierDetailLines(st, list) {
  const ids = [];
  const lines = [];
  for (let i = 0; i < list.length; i++) {
    const [cid, code, co] = list[i];
    const p = st.products[String(cid)];
    if (!p) continue;
    ids.push(String(p.id));
    lines.push(`${i + 1}. ${p.id} ${p.name} $${Math.round(p.price || 0)}｜${formatExcelReason(code, co)}`);
  }
  return {
    count: ids.length,
    idsStr: ids.join(','),
    detailStr: lines.join('\n')
  };
}

function generateExcelBuffer(opts = {}, statePath) {
  const st = getState(statePath);
  const { filtered } = filterProductList(st, Object.assign({}, opts, { sort: 'orders_desc' }));
  const isFiltered = filtered.length < Object.keys(st.products).length;

  const records = [];
  let fT1Full = 0, fT1Empty = 0, fT1Slots = 0, fT1Co = 0, fT1Fill = 0;
  let fT2Full = 0, fT2Empty = 0, fT2Slots = 0, fB30 = 0, fB50 = 0, fB80 = 0, fBAdj = 0, fBWide = 0;
  let fT3Full = 0, fT3Slots = 0;

  for (let i = 0; i < filtered.length; i++) {
    const p = filtered[i];
    const r = st.recos[p.id] || { t1: [], t1Co: 0, t2: [], t3: [] };
    const t1Fmt = formatTierDetailLines(st, (r.t1 || []).slice(0, TIER_LIMIT));
    const t2Fmt = formatTierDetailLines(st, (r.t2 || []).slice(0, TIER_LIMIT));
    const t3Fmt = formatTierDetailLines(st, (r.t3 || []).slice(0, TIER_LIMIT));

    if (t1Fmt.count >= TIER_LIMIT) fT1Full++;
    if (t1Fmt.count === 0) fT1Empty++;
    fT1Slots += t1Fmt.count;
    const rowCo = (r.t1 || []).slice(0, TIER_LIMIT).filter((x) => x[1] === 0).length;
    fT1Co += rowCo;
    fT1Fill += (t1Fmt.count - rowCo);

    if (t2Fmt.count >= TIER_LIMIT) fT2Full++;
    if (t2Fmt.count === 0) fT2Empty++;
    fT2Slots += t2Fmt.count;
    for (const x of (r.t2 || []).slice(0, TIER_LIMIT)) {
      if (x[1] === 10) fB30++;
      else if (x[1] === 11) fB50++;
      else if (x[1] === 12) fB80++;
      else if (x[1] === 13) fBAdj++;
      else if (x[1] === 14) fBWide++;
    }

    if (t3Fmt.count >= TIER_LIMIT) fT3Full++;
    fT3Slots += t3Fmt.count;

    records.push({
      id: String(p.id),
      name: p.name,
      c1: p.c1,
      c2: p.c2,
      c3: p.c3,
      domainLabel: DOMAIN_EXCEL_LABEL[p.domain] || p.domain,
      roleLabel: ROLE_LABEL[p.role] || p.role,
      seasonLabel: SEASON_LABEL[p.season] || '未标季节',
      price: Math.round(Number(p.price) || 0),
      priceSrc: p.priceSrc || '订单表成交价中位数',
      orders: Math.round(Number(p.orders) || 0),
      t1Count: t1Fmt.count,
      t2Count: t2Fmt.count,
      t3Count: t3Fmt.count,
      t1Ids: t1Fmt.idsStr,
      t1Detail: t1Fmt.detailStr,
      t2Ids: t2Fmt.idsStr,
      t2Detail: t2Fmt.detailStr,
      t3Ids: t3Fmt.idsStr,
      t3Detail: t3Fmt.detailStr
    });
  }

  const n = records.length || 1;
  const v = st.meta.validation || { selfReco: 0, intraDup: 0, t3Overlap: 0, offShelf: 0, genderCross: 0, seasonConflict: 0 };
  const pct = (c) => `${((c * 100) / n).toFixed(2)}%`;

  const summaryCells = {
    B2: todayYmd(),
    B3: `${st.meta.dataSource}${isFiltered ? `（当前按条件筛选导出 ${records.length.toLocaleString('en-US')} / ${Object.keys(st.products).length.toLocaleString('en-US')} 款）` : ''}`,
    B4: `${records.length.toLocaleString('en-US')} 个（截至 ${st.meta.catalogDate || todayYmd()} 确认已上架、已剔除下架商品）`,
    B6: `${v.passed ? '全部通过' : '发现异常'}：自推违规 ${v.selfReco}、档内重复 ${v.intraDup}、3档与1/2档重复 ${v.t3Overlap}、下架违规 ${v.offShelf}、女装/男装跨类违规 ${v.genderCross}、夏冬冲突违规 ${v.seasonConflict}`,
    B8: `满16个 ${fT1Full.toLocaleString('en-US')} 款（${pct(fT1Full)}），空值 ${fT1Empty} 款，平均 ${(fT1Slots / n).toFixed(2)} 个；共购位 ${fT1Co.toLocaleString('en-US')}，补位 ${fT1Fill.toLocaleString('en-US')}`,
    B9: `满16个 ${fT2Full.toLocaleString('en-US')} 款（${pct(fT2Full)}），空值 ${fT2Empty} 款，平均 ${(fT2Slots / n).toFixed(2)} 个；±30% ${fB30.toLocaleString('en-US')} / ±50% ${fB50.toLocaleString('en-US')} / ±80% ${fB80.toLocaleString('en-US')} / 相邻细分类 ${fBAdj.toLocaleString('en-US')} / 放宽价位 ${fBWide.toLocaleString('en-US')}`,
    B10: `第1位固定源商品自身，第2–16位严格排除自身及1/2档；满16个 ${fT3Full.toLocaleString('en-US')} 款（${pct(fT3Full)}），平均 ${(fT3Slots / n).toFixed(2)} 个`
  };

  const buffer = xlsxUtil.exportThreeTierXlsx({
    templatePath: TEMPLATE_XLSX_PATH,
    summaryCells,
    records
  });

  const fileName = `gght_3tier_reco_16_${todayYmd().replace(/-/g, '')}${isFiltered ? '_filtered' : ''}.xlsx`;
  return { buffer, fileName, rowCount: records.length, validation: v };
}

function getSummaryFast(statePath) {
  const target = statePath || DEFAULT_STATE_PATH;
  if (MEM_STATE && MEM_STATE._path === target) return { ready: true, meta: MEM_STATE.meta };
  if (fs.existsSync(target)) {
    const st = getState(target);
    return { ready: true, meta: st.meta };
  }
  return {
    ready: false,
    meta: {
      stats: { onSale: 15096, orders: 284652, pairsGe2: 62323, withImg: 132 }
    }
  };
}

module.exports = {
  TEMPLATE_XLSX_PATH,
  DEFAULT_STATE_PATH,
  DOMAIN_EXCEL_LABEL,
  DOMAIN_PROTO_LABEL,
  ROLE_LABEL,
  SEASON_LABEL,
  getState,
  getSummary,
  getSummaryFast,
  queryProducts,
  getProductDetail,
  importOrdersFromBuffer,
  importOrdersFromRawDb,
  recomputeCurrentState,
  resetToBaseline,
  generateExcelBuffer,
  validateAllRecommendations
};
