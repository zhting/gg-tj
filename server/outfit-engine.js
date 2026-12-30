'use strict';

const woniugou = require('./woniugou');

const CURRENT_PROFILE_VERSION = 1;

const WEAR_SLOT_LABELS = {
  top_inner: '上衣/内搭',
  outerwear: '外套/叠穿',
  bottom: '下装',
  onepiece: '连衣裙/连体',
  shoes: '鞋履',
  bag: '包袋',
  accessory: '配饰',
  non_wearable: '非穿戴',
  other: '其他'
};

const SEASON_LABELS = {
  summer: '夏季',
  winter: '冬季',
  spring_autumn: '春秋',
  all_season: '四季'
};

const STYLE_LABELS = {
  commute: '通勤知性',
  casual: '日常百搭',
  sporty: '运动轻动',
  street: '街头潮流',
  outdoor: '户外机能',
  sweet_french: '法式韩系',
  vintage: '复古文艺'
};

const PATTERN_LABELS = {
  solid: '纯色简约',
  subtle: '细纹/拼接',
  bold: '印花/图案'
};

const FIT_LABELS = {
  slim: '修身',
  regular: '常规',
  loose: '宽松'
};

const NON_WEARABLE_CAT_RE = /家居|家纺|家紡|美妝|美妆|電子|电子|日用|清潔|清洁|洗護|洗护|個護|个护|廚房|厨房|餐具|食品|零食|寵物|宠物|母嬰用品|母婴用品|數碼|数码|家電|家电|文具|五金|汽配|健身器材|運動恢復|运动恢复/i;
const NON_WEARABLE_TITLE_RE = /肥皂|香皂|手工皂|潔面皂|洁面皂|硫磺皂|裸皂|冷製皂|冷制皂|除蟎皂|除螨皂|皂$|洗衣液|洗衣凝珠|洗髮水|洗发水|沐浴露|護髮素|护发素|牙膏|牙刷|紙巾|纸巾|濕巾|湿巾|垃圾袋|拖把|抹布|刷子|清潔劑|清洁剂|洗碗|水杯|保溫杯|保温杯|馬克杯|马克杯|數據線|数据线|充電器|充电器|充電寶|充电宝|耳機|耳机|收納盒|收纳盒|掛鉤|挂钩|擺件|摆件|香薰|精油|面膜|口紅|口红|粉底|防曬霜|防晒霜|乳液|面霜|精華|精华|卸妝|卸妆|瑜伽墊|瑜伽垫|啞鈴|哑铃|筋膜槍|筋膜枪|泡沫軸|泡沫轴|跳繩|跳绳|彈力帶|弹力带|護膝|护膝|護腕|护腕/i;
const WEARABLE_WHITELIST_RE = /服裝|服装|女裝|女装|男裝|男装|運動鞋|运动鞋|包袋|鞋|靴|襪|袜|帽|圍巾|围巾|絲巾|丝巾|腰帶|腰带|皮帶|皮带|墨鏡|墨镜|眼鏡|眼镜|項鏈|项链|耳環|耳环|耳釘|耳钉|手鏈|手链|手鐲|手镯|戒指|手錶|手表|髮夾|发夹|髮圈|发圈|髮箍|发箍|鑰匙扣|钥匙扣|領帶|领带|胸針|胸针|手套|上衣|外套|夾克|夹克|馬甲|马甲|西裝|西装|褲|裤|裙|洋裝|洋装|襯衫|衬衫|衛衣|卫衣|毛衣|針織|针织|T恤/i;

const ACCESSORY_TITLE_RE = /襪|袜|絲襪|丝袜|褲襪|裤袜|船襪|船袜|中筒襪|中筒袜|短襪|短袜|長襪|长袜|帽子|鴨舌帽|鸭舌帽|棒球帽|漁夫帽|渔夫帽|貝雷帽|贝雷帽|毛線帽|毛线帽|針織帽|针织帽|草帽|遮陽帽|遮阳帽|圍巾|围巾|絲巾|丝巾|披肩圍巾|腰帶|腰带|皮帶|皮带|墨鏡|墨镜|太陽鏡|太阳镜|眼鏡|眼镜|項鏈|项链|鎖骨鏈|锁骨链|耳環|耳环|耳釘|耳钉|耳夾|耳夹|手鏈|手链|手鐲|手镯|戒指|指環|指环|手錶|手表|髮夾|发夹|鯊魚夾|鲨鱼夹|髮圈|发圈|髮繩|发绳|髮箍|发箍|頭飾|头饰|胸針|胸针|領帶|领带|領結|领结|手套|鑰匙扣|钥匙扣|掛飾|挂饰/i;
const ACCESSORY_CAT_RE = /配飾|配饰|飾品|饰品|首飾|首饰|帽子|圍巾|围巾|襪子|袜子|眼鏡|眼镜|手錶|手表|腰帶|腰带/i;

const SHOE_RE = /鞋|靴|涼鞋|凉鞋|拖鞋|高跟|瑪麗珍|玛丽珍|樂福|乐福|豆豆鞋|穆勒|芭蕾鞋|老爹鞋|小白鞋|板鞋|帆布鞋|慢跑鞋|球鞋|靴子|短靴|長靴|长靴|馬丁靴|马丁靴|切爾西|切尔西|雪地靴|勃肯|sneaker|shoe|boot|loafer|sandal/i;
const BAG_RE = /包|袋|托特|月牙包|斜挎|斜跨|斜背|側肩|侧肩|單肩|单肩|雙肩|双肩|後背|后背|手提|腋下包|水桶包|鏈條包|链条包|郵差包|邮差包|胸包|腰包|帆布包|媽咪包|媽媽包|手拿包|零錢包|卡包|錢包|钱包|公文包|通勤包|旅行包|tote|bag|backpack|clutch/i;
const BAG_FALSE_POS_RE = /包臀|包身|包裹|包邊|包边|包郵|包邮|麵包服|面包服|打包|禮盒包|礼盒包|錢包袋口/i;

const ONEPIECE_RE = /連衣裙|连衣裙|洋裝|洋装|吊帶裙|吊带裙|背帶裙|背带裙|襯衫裙|衬衫裙|針織裙|针织裙|碎花裙|茶歇裙|魚尾連衣裙|連體褲|连体裤|連體衣|连体衣|連身褲|连身裤|連身裙|连身裙|旗袍|禮服裙|礼服裙|長裙洋裝|套裝裙|套装裙|onepiece|dress|jumpsuit|romper/i;
const OUTERWEAR_RE = /外套|夾克|夹克|風衣|风衣|大衣|羽絨|羽绒|棉服|棉衣|麵包服|面包服|西裝|西装|西服|馬甲|马甲|背心外套|開衫|开衫|針織開衫|针织开衫|衝鋒衣|冲锋衣|皮衣|皮夾克|皮夹克|防曬衣|防晒衣|防曬服|防晒服|棒球服|飛行員|飞行员|牛仔外套|牛仔夾克|牛仔夹克|衛衣外套|卫衣外套|毛呢外套|羊羔毛|搖粒絨|摇粒绒|斗篷|披肩|小香風外套|小香风外套|jacket|coat|blazer|cardigan|vest|trench|parka/i;
const BOTTOM_RE = /半身裙|半裙|百褶裙|A字裙|a字裙|包臀裙|短裙|長裙|长裙|傘裙|伞裙|魚尾裙|鱼尾裙|牛仔裙|格子裙|皮裙|蛋糕裙|網紗裙|网纱裙|蓬蓬裙|褲裙|裤裙|裙褲|裙裤|牛仔褲|牛仔裤|休閒褲|休闲裤|闊腿褲|阔腿裤|直筒褲|直筒裤|運動褲|运动裤|衛褲|卫裤|短褲|短裤|熱褲|热裤|五分褲|五分裤|七分褲|七分裤|九分褲|九分裤|西褲|西裤|西裝褲|西装裤|工裝褲|工装裤|哈倫褲|哈伦裤|束腳褲|束脚裤|喇叭褲|喇叭裤|打底褲|打底裤|瑜伽褲|瑜伽裤|鯊魚褲|鲨鱼裤|緊身褲|紧身裤|煙管褲|烟管裤|微喇褲|微喇裤|奶奶褲|奶奶裤|老爹褲|老爹裤|拖地褲|拖地裤|褲子|裤子|長褲|长裤|褲裝|裤装|裙裝|裙装|pants|trousers|jeans|skirt|shorts|leggings/i;
const TOP_INNER_RE = /T恤|t恤|短袖|長袖|长袖|襯衫|衬衫|襯衣|衬衣|針織衫|针织衫|毛衣|打底衫|衛衣|卫衣|大學T|大学T|帽T|帽t|POLO|polo|吊帶|吊带|抹胸|小背心|無袖背心|无袖背心|雪紡衫|雪纺衫|蕾絲衫|蕾丝衫|上衣|罩衫|娃娃衫|小衫|內搭|内搭|運動內衣|运动内衣|背心|體恤|体恤|tee|shirt|blouse|sweater|hoodie|knitwear|pullover|top/i;

const SEASON_SUMMER_RE = /夏|夏季|春夏|短袖|無袖|无袖|吊帶|吊带|背心|防曬|防晒|冰絲|冰丝|涼感|凉感|透氣薄|透气薄|超薄|輕薄|轻薄|薄款|雪紡|雪纺|亞麻|亚麻|棉麻|短褲|短裤|熱褲|热裤|涼鞋|凉鞋|拖鞋|露臍|露脐|抹胸|沙灘|沙滩/i;
const SEASON_WINTER_RE = /冬|冬季|秋冬|加絨|加绒|加厚|刷毛|抓絨|抓绒|羽絨|羽绒|棉服|棉衣|麵包服|面包服|毛呢|羊羔毛|羊絨|羊绒|搖粒絨|摇粒绒|保暖|發熱|发热|厚款|大衣|雪地靴|高領毛衣|高领毛衣|厚底毛靴|皮草|貂絨|貂绒|防寒/i;
const SEASON_SPRING_AUTUMN_RE = /春|秋|春秋|早春|早秋|初秋|過渡季|过渡季|長袖|长袖|衛衣|卫衣|襯衫|衬衫|針織|针织|夾克|夹克|風衣|风衣|西裝|西装|開衫|开衫|馬甲|马甲|中厚|適中|适中/i;
const SEASON_ALL_RE = /四季|全年|通用|一年四季|四季通用|四季皆宜/i;

const STYLE_RULES = [
  { key: 'commute', re: /通勤|西裝|西装|西服|襯衫|衬衫|OL|ol|知性|氣質|气质|職場|职场|商務|商务|利落|幹練|干练|高腰西褲|煙管褲|乐福|樂福|托特|優雅|优雅|輕熟|轻熟|簡約|简约|極簡|极简/i },
  { key: 'casual', re: /百搭|休閒|休闲|日常|基礎|基础|純棉|纯棉|舒適|舒适|牛仔|T恤|t恤|小白鞋|帆布|簡約|简约|顯瘦|显瘦|韓系日常|隨性|随性/i },
  { key: 'sporty', re: /運動|运动|飛織|飞织|跑步|慢跑|健身|瑜伽|速乾|速干|透氣網面|透气网面|網布|网布|球鞋|衛衣|卫衣|衛褲|卫裤|鯊魚褲|鲨鱼裤|輕運動|轻运动|減震|减震|氣墊|气垫|拉鍊運動|athletic|sport/i },
  { key: 'street', re: /街頭|街头|潮流|潮牌|嘻哈|美式|港風|港风|寬鬆|宽松|oversize|重磅|工裝|工装|老爹鞋|厚底增高|炸街|辣妹|暗黑|酷颯|酷飒|個性|个性|印花|破洞|塗鴉|涂鸦|街拍|hiphop|street/i },
  { key: 'outdoor', re: /戶外|户外|機能|机能|衝鋒|冲锋|防水|防風|防风|徒步|登山|露營|露营|耐磨|工裝鞋|工装鞋|防滑|山地|越野|多口袋|馬甲|马甲|outdoor|trail/i },
  { key: 'sweet_french', re: /法式|溫柔|温柔|甜美|淑女|韓版|韩版|韓系|韩系|ins|小香風|小香风|名媛|少女|減齡|减龄|碎花|蕾絲|蕾丝|雪紡|雪纺|泡泡袖|荷葉邊|荷叶边|蝴蝶結|蝴蝶结|瑪麗珍|玛丽珍|芭蕾|茶歇|仙女|純欲|纯欲|初戀|初恋/i },
  { key: 'vintage', re: /復古|复古|文藝|文艺|學院|学院|英倫|英伦|格紋|格纹|格子|燈芯絨|灯芯绒|森系|法式復古|中古|做舊|做旧|水洗|麻花|菱格|美拉德|大地色|vintage|retro/i }
];

const PATTERN_BOLD_RE = /碎花|印花|大花|花卉|波點|波点|圓點|圆点|豹紋|豹纹|斑馬紋|斑马纹|迷彩|滿印|满印|塗鴉|涂鸦|字母印花|大圖案|大图案|卡通|印花圖案|提花|扎染|紮染|漸變|渐变|民族風|民族风|佩斯利|國潮印花/i;
const PATTERN_SUBTLE_RE = /條紋|条纹|細條紋|细条纹|格紋|格纹|格子|千鳥格|千鸟格|菱格|暗紋|暗纹|拚色|拼色|撞色|刺繡|刺绣|繡花|绣花|水洗|破洞|磨破|蕾絲|蕾丝|鏤空|镂空|網紗|网纱|坑條|坑条|羅紋|罗纹|麻花|肌理|褶皺|褶皱|壓褶|压褶/i;

const FIT_SLIM_RE = /修身|緊身|紧身|收腰|顯瘦|显瘦|包臀|貼身|贴身|掐腰|塑形|打底|彈力修身|高腰修身|露臍|露脐|短款修身|slim|fitted/i;
const FIT_LOOSE_RE = /寬鬆|宽松|oversize|闊腿|阔腿|慵懶|慵懒|落肩|廓形|大碼|大码|寬大|宽大|寬版|宽版|BF風|bf風|灯笼|燈籠|垂墜闊腿|拖地|寬鬆遮肉|loose|relaxed|wide/i;

const COLOR_FAMILY_RULES = [
  { family: 'black', re: /黑|炭黑|曜石|墨黑|black/i },
  { family: 'white', re: /白|奶白|乳白|象牙|本白|米白|pearl|white/i },
  { family: 'gray', re: /灰|銀|银|麻灰|淺灰|浅灰|深灰|炭灰|鐵灰|铁灰|煙灰|烟灰|gray|grey|silver/i },
  { family: 'beige_earth', re: /卡其|杏|米|燕麥|燕麦|奶茶|駝|驼|棕|咖|咖啡|焦糖|栗|沙色|大地|麥色|麦色|暖沙|淺棕|浅棕|深棕|米杏|米色|香檳|香槟|beige|khaki|brown|camel|tan/i },
  { family: 'blue_denim', re: /藍|蓝|藏青|藏藍|藏蓝|海軍|海军|牛仔|丹寧|丹宁|天藍|天蓝|霧霾藍|雾霾蓝|寶藍|宝蓝|深藍|深蓝|淺藍|浅蓝|靛藍|靛蓝|青色|blue|navy|denim/i },
  { family: 'red_pink', re: /紅|红|酒紅|酒红|棗紅|枣红|磚紅|砖红|粉|玫紅|玫红|珊瑚|桃|豆沙|裸粉|櫻花粉|樱花粉|藕粉|西柚|red|pink|rose|wine|burgundy/i },
  { family: 'green', re: /綠|绿|軍綠|军绿|墨綠|墨绿|牛油果|抹茶|草綠|草绿|豆綠|豆绿|橄欖|橄榄|薄荷|青綠|青绿|green|olive|mint/i },
  { family: 'yellow_orange', re: /黃|黄|薑黃|姜黄|芥末|鵝黃|鹅黄|奶黃|奶黄|橘|橙|焦橘|南瓜|金|香橙|yellow|orange|gold|mustard/i },
  { family: 'purple', re: /紫|香芋|薰衣草|丁香|葡萄紫|梅子|purple|lavender|violet/i }
];

const NEUTRAL_COLOR_FAMILIES = new Set(['black', 'white', 'gray', 'beige_earth']);

const COLOR_FAMILY_HARMONY = {
  black: ['white', 'gray', 'beige_earth', 'blue_denim', 'black', 'red_pink', 'green', 'yellow_orange'],
  white: ['black', 'blue_denim', 'beige_earth', 'gray', 'green', 'red_pink', 'purple', 'white'],
  gray: ['black', 'white', 'blue_denim', 'beige_earth', 'red_pink', 'gray', 'purple'],
  beige_earth: ['white', 'black', 'beige_earth', 'blue_denim', 'green', 'red_pink', 'gray'],
  blue_denim: ['white', 'black', 'beige_earth', 'gray', 'red_pink', 'yellow_orange', 'blue_denim'],
  red_pink: ['white', 'black', 'gray', 'beige_earth', 'blue_denim'],
  green: ['white', 'black', 'beige_earth', 'blue_denim', 'gray'],
  yellow_orange: ['white', 'black', 'blue_denim', 'beige_earth', 'gray'],
  purple: ['white', 'black', 'gray', 'beige_earth', 'blue_denim']
};

function shortColorLabel(val) {
  const s = String(val || '').trim().split(/[\s【（(]/)[0];
  return s || String(val || '').trim();
}

function normalizeColorFamily(colorName) {
  const s = String(colorName || '').trim();
  if (!s) return '';
  if (/圖片色|图片色|主圖色|主图色|默認|默认|均碼|均码|隨機|随机/.test(s)) return '';
  for (const r of COLOR_FAMILY_RULES) {
    if (r.re.test(s)) return r.family;
  }
  return '';
}

function colorFamilyHarmonyScore(famA, famB) {
  if (!famA || !famB) return 0;
  const pref = COLOR_FAMILY_HARMONY[famA];
  if (!pref) return 0;
  const idx = pref.indexOf(famB);
  if (idx >= 0) return Math.max(4, 15 - idx * 2);
  if (NEUTRAL_COLOR_FAMILIES.has(famA) || NEUTRAL_COLOR_FAMILIES.has(famB)) return 6;
  return -6;
}

function priceTierOf(price) {
  const p = Number(price) || 0;
  if (p <= 0) return 2;
  if (p < 300) return 1;
  if (p < 600) return 2;
  if (p < 1100) return 3;
  if (p < 2000) return 4;
  return 5;
}

function isNonWearableProduct(p) {
  if (!p) return false;
  const catText = [
    ...(Array.isArray(p.catPath) ? p.catPath : [p.cat_l1, p.cat_l2, p.cat_l3]),
    p.organize || '',
    p.categoryName || p.category_name || '',
    ...(Array.isArray(p.categoryNames) ? p.categoryNames : [])
  ].filter(Boolean).join(' ');
  const titleText = `${p.title || ''} ${p.originalTitle || p.original_title || ''}`.trim();
  if (NON_WEARABLE_TITLE_RE.test(titleText)) return true;
  if (WEARABLE_WHITELIST_RE.test(titleText)) return false;
  const topCat = (Array.isArray(p.catPath) && p.catPath[0]) || p.cat_l1 || '';
  if (NON_WEARABLE_CAT_RE.test(catText) && !/服裝|服装|運動鞋|运动鞋|包袋/.test(topCat)) return true;
  return false;
}

function detectWearSlot(p) {
  if (!p) return 'other';
  if (isNonWearableProduct(p)) return 'non_wearable';

  const catArr = Array.isArray(p.catPath)
    ? p.catPath
    : [p.cat_l1, p.cat_l2, p.cat_l3];
  const catText = [
    ...catArr,
    p.organize || '',
    p.categoryName || p.category_name || '',
    ...(Array.isArray(p.categoryNames) ? p.categoryNames : [])
  ].filter(Boolean).join(' ');
  const titleText = `${p.title || ''} ${p.originalTitle || p.original_title || ''}`.trim();
  const titleCleanBag = titleText.replace(BAG_FALSE_POS_RE, ' ');
  const combined = `${catText} ${titleText}`;

  // 1. Accessories first when explicitly socks/hats/scarves/jewelry/belts (prevents "裤袜" matching bottom or "帽T" matching accessory)
  const titleNoHoodie = titleText.replace(/連帽|连帽|帶帽|带帽|帽T|帽t|帽衫/gi, ' ');
  if (ACCESSORY_TITLE_RE.test(titleNoHoodie)) return 'accessory';
  if (ACCESSORY_CAT_RE.test(catText) && !SHOE_RE.test(titleText) && !BAG_RE.test(titleCleanBag) && !ONEPIECE_RE.test(titleText) && !OUTERWEAR_RE.test(titleText) && !BOTTOM_RE.test(titleText) && !TOP_INNER_RE.test(titleText)) {
    return 'accessory';
  }

  // 2. Shoes
  if (catArr[0] === '運動鞋' || /鞋|靴/.test(catText) || SHOE_RE.test(titleText)) {
    if (!/鞋袋|鞋盒|鞋墊|鞋垫|鞋帶|鞋带/.test(titleText)) return 'shoes';
  }

  // 3. Bags (guard against "包臀裙" / "面包服")
  if (catArr[0] === '包袋' || /包袋|女包|男包|背包|斜背|托特/.test(catText)) {
    return 'bag';
  }
  if (BAG_RE.test(titleCleanBag) && !ONEPIECE_RE.test(titleText) && !OUTERWEAR_RE.test(titleText) && !BOTTOM_RE.test(titleText) && !TOP_INNER_RE.test(titleText)) {
    return 'bag';
  }

  // 4. Apparel sub-slots: One-piece > Outerwear > Bottom > Top/Inner
  // Check title first for high precision, then category path
  if (ONEPIECE_RE.test(titleText) || ONEPIECE_RE.test(catText)) {
    if (!/半身裙|半裙|短褲|短裤|長褲|长裤/.test(titleText)) return 'onepiece';
  }

  // Outerwear before bottom/top so "牛仔外套" -> outerwear, "西装外套" -> outerwear, "马甲背心" -> outerwear
  // Guard against "西装裤" (bottom) and "大衣裙" / "外套内搭T恤"
  const titleWithoutBottomSuffix = titleText.replace(/西裝褲|西装裤|風衣裙|风衣裙/gi, ' ');
  if (OUTERWEAR_RE.test(titleWithoutBottomSuffix)) {
    // Pure "背心" without "马甲" or "外套" is usually an inner/summer top unless explicitly waistcoat
    const onlyPlainTank = /背心/.test(titleWithoutBottomSuffix) &&
      !/馬甲|马甲|外套|夾克|夹克|風衣|风衣|大衣|羽絨|羽绒|棉服|西裝|西装|西服|開衫|开衫|衝鋒|冲锋|皮衣|防曬|防晒|棒球服|斗篷|披肩|jacket|coat|blazer|cardigan|vest/i.test(titleWithoutBottomSuffix);
    if (!onlyPlainTank) return 'outerwear';
  }

  if (BOTTOM_RE.test(titleText) || BOTTOM_RE.test(catText)) {
    if (!ONEPIECE_RE.test(titleText)) return 'bottom';
  }

  if (OUTERWEAR_RE.test(catText)) return 'outerwear';

  if (TOP_INNER_RE.test(titleText) || TOP_INNER_RE.test(catText)) return 'top_inner';

  // Fallback by top category
  if (catArr[0] === '服裝' || /服裝|服装|女裝|女装|男裝|男装|服飾|服饰/.test(combined)) {
    return 'top_inner';
  }
  if (ACCESSORY_CAT_RE.test(catText)) return 'accessory';
  return 'other';
}

function readParamRows(p) {
  if (Array.isArray(p && p.paramRows)) return p.paramRows;
  if (Array.isArray(p && p.productParamsKv)) return p.productParamsKv;
  return [];
}

function readCatPath(p) {
  if (Array.isArray(p && p.catPath)) return p.catPath;
  return [
    (p && (p.catL1 || p.cat_l1)) || '',
    (p && (p.catL2 || p.cat_l2)) || '',
    (p && (p.catL3 || p.cat_l3)) || ''
  ];
}

function detectSeason(p, wearSlot) {
  const paramRows = readParamRows(p);
  let paramSeasonText = '';
  let paramThickText = '';
  for (const row of paramRows) {
    if (!row) continue;
    const lbl = String(row.label || '');
    const val = String(row.value || '');
    if (/季節|季节|適用季節|适用季节|年份季節/i.test(lbl)) paramSeasonText += ' ' + val;
    if (/厚薄|厚度|面料厚/i.test(lbl)) paramThickText += ' ' + val;
  }

  const titleText = `${p.title || ''} ${p.originalTitle || p.original_title || ''} ${p.keywords || ''} ${p.tags || ''}`;
  const catText = readCatPath(p).filter(Boolean).join(' ');

  // Bags & accessories default to all_season unless clearly winter (e.g. wool scarf/gloves/beanie) or summer (straw hat/sunglasses)
  if (wearSlot === 'bag') return { season: 'all_season', thickness: 'medium' };
  if (wearSlot === 'accessory') {
    if (/毛線帽|毛线帽|針織帽|针织帽|圍巾|围巾|手套|加絨|加绒|保暖|羊毛/.test(titleText)) return { season: 'winter', thickness: 'thick' };
    if (/草帽|遮陽|遮阳|墨鏡|墨镜|太陽鏡|太阳镜|防曬|防晒|冰絲|冰丝/.test(titleText)) return { season: 'summer', thickness: 'thin' };
    return { season: 'all_season', thickness: 'medium' };
  }

  const paramAll = `${paramSeasonText} ${paramThickText}`.trim();
  if (SEASON_ALL_RE.test(paramSeasonText) || SEASON_ALL_RE.test(titleText)) {
    return { season: 'all_season', thickness: 'medium' };
  }

  const combined = `${paramAll} ${titleText} ${catText}`;
  const hasSummer = SEASON_SUMMER_RE.test(combined);
  const hasWinter = SEASON_WINTER_RE.test(combined);
  const hasSpAu = SEASON_SPRING_AUTUMN_RE.test(combined);

  // Explicit param wins
  if (paramSeasonText) {
    if (/冬/.test(paramSeasonText) && !/夏/.test(paramSeasonText)) return { season: 'winter', thickness: 'thick' };
    if (/夏/.test(paramSeasonText) && !/冬/.test(paramSeasonText)) return { season: 'summer', thickness: 'thin' };
    if (/春|秋/.test(paramSeasonText) && !/夏/.test(paramSeasonText) && !/冬/.test(paramSeasonText)) return { season: 'spring_autumn', thickness: 'medium' };
  }

  if (hasWinter && !hasSummer) return { season: 'winter', thickness: 'thick' };
  if (hasSummer && !hasWinter) {
    if (wearSlot === 'shoes' && !/涼鞋|凉鞋|拖鞋|鏤空|镂空|網面薄|网面薄/.test(titleText)) {
      return { season: 'all_season', thickness: 'medium' };
    }
    return { season: 'summer', thickness: 'thin' };
  }
  if (hasSpAu && !hasSummer && !hasWinter) return { season: 'spring_autumn', thickness: 'medium' };
  if (hasWinter && hasSpAu) return { season: 'winter', thickness: 'thick' };

  // Shoes default to all_season unless sandals/snow boots
  if (wearSlot === 'shoes') {
    if (/雪地靴|加絨|加绒|棉靴|毛毛鞋/.test(titleText)) return { season: 'winter', thickness: 'thick' };
    if (/涼鞋|凉鞋|拖鞋|夾腳|夹脚/.test(titleText)) return { season: 'summer', thickness: 'thin' };
    return { season: 'all_season', thickness: 'medium' };
  }
  if (wearSlot === 'outerwear') {
    if (/羽絨|羽绒|棉服|棉衣|大衣|羊羔毛|加厚|加絨|加绒|毛呢/.test(combined)) return { season: 'winter', thickness: 'thick' };
    if (/防曬|防晒|冰絲|冰丝|薄款開衫|薄款开衫/.test(combined)) return { season: 'summer', thickness: 'thin' };
    return { season: 'spring_autumn', thickness: 'medium' };
  }
  return { season: 'all_season', thickness: 'medium' };
}

function areSeasonsCompatible(s1, s2) {
  if (!s1 || !s2 || s1 === 'all_season' || s2 === 'all_season') return true;
  if (s1 === s2) return true;
  if ((s1 === 'summer' && s2 === 'winter') || (s1 === 'winter' && s2 === 'summer')) return false;
  // spring_autumn is compatible with both summer and winter (with lower bonus than exact match)
  return true;
}

function seasonScore(s1, s2) {
  if (!s1 || !s2) return 0;
  if ((s1 === 'summer' && s2 === 'winter') || (s1 === 'winter' && s2 === 'summer')) return -40;
  if (s1 === s2) return 10;
  if (s1 === 'all_season' || s2 === 'all_season') return 7;
  return 3;
}

function detectStyleTags(p, wearSlot) {
  const paramText = readParamRows(p)
    .map((r) => `${r.label || ''} ${r.value || ''}`)
    .join(' ');
  const text = [
    p.title || '',
    p.originalTitle || p.original_title || '',
    p.description || '',
    p.keywords || '',
    p.tags || '',
    ...readCatPath(p),
    paramText
  ].filter(Boolean).join(' ');

  const hits = [];
  for (const r of STYLE_RULES) {
    if (r.re.test(text)) hits.push(r.key);
  }
  if (!hits.length) {
    if (wearSlot === 'shoes' && /運動|运动/.test(text)) hits.push('sporty');
    hits.push('casual');
  }
  return hits.slice(0, 4);
}

function detectPattern(p) {
  const text = `${p.title || ''} ${p.originalTitle || p.original_title || ''} ${p.keywords || ''}`;
  if (PATTERN_BOLD_RE.test(text)) return 'bold';
  if (PATTERN_SUBTLE_RE.test(text)) return 'subtle';
  return 'solid';
}

function detectFitType(p) {
  const paramText = readParamRows(p)
    .map((r) => `${r.label || ''} ${r.value || ''}`)
    .join(' ');
  const text = `${p.title || ''} ${p.originalTitle || p.original_title || ''} ${paramText}`;
  const isSlim = FIT_SLIM_RE.test(text);
  const isLoose = FIT_LOOSE_RE.test(text);
  if (isLoose && !isSlim) return 'loose';
  if (isSlim && !isLoose) return 'slim';
  return 'regular';
}

function extractPrimaryColorFamily(p, overrideColorName = '') {
  if (overrideColorName) {
    const f = normalizeColorFamily(overrideColorName);
    if (f) return f;
  }
  // Try in-stock SKU color names first
  const skus = Array.isArray(p && (p.productSkus || p.skus)) ? (p.productSkus || p.skus) : [];
  const inStockSku = skus.find((s) => Number(s.inventory) > 0 && (s.attrVal1 || s.name)) || skus[0];
  if (inStockSku) {
    const c1 = normalizeColorFamily(inStockSku.attrVal1 || inStockSku.productAttributeValue1 || inStockSku.name || '');
    if (c1) return c1;
    const c2 = normalizeColorFamily(inStockSku.attrVal2 || inStockSku.productAttributeValue2 || '');
    if (c2) return c2;
  }
  // Try productAttributes color values
  const attrs = Array.isArray(p && p.productAttributes) ? p.productAttributes : [];
  const colorAttr = attrs.find((a) => /顏色|颜色|color|colour|色/i.test(a.name || '')) || attrs[0];
  if (colorAttr && Array.isArray(colorAttr.productAttributeValues)) {
    for (const v of colorAttr.productAttributeValues) {
      const fam = normalizeColorFamily(v && v.value);
      if (fam) return fam;
    }
  }
  // Fallback: detect color keyword in title
  return normalizeColorFamily(p && p.title) || '';
}

function extractTotalStock(p) {
  if (p && p.totalStock != null && !Array.isArray(p.productSkus) && !Array.isArray(p.skus)) {
    return Number(p.totalStock) || 0;
  }
  const skus = Array.isArray(p && (p.productSkus || p.skus)) ? (p.productSkus || p.skus) : [];
  if (skus.length) {
    return skus.reduce((sum, s) => sum + Math.max(0, Number(s && s.inventory) || 0), 0);
  }
  return Number(p && (p.totalStock != null ? p.totalStock : p.total_stock)) || 0;
}

function extractStyleProfile(p) {
  const wearSlot = detectWearSlot(p);
  const { season, thickness } = detectSeason(p, wearSlot);
  const styleTags = detectStyleTags(p, wearSlot);
  const pattern = detectPattern(p);
  const fitType = detectFitType(p);
  const primaryColor = extractPrimaryColorFamily(p);
  const refPrice = Number(p && (p.minPrice || p.min_price || p.maxPrice || p.max_price || p.originalPrice || p.original_price)) || 0;
  const priceTier = priceTierOf(refPrice);
  const isBasic = pattern === 'solid' && (!primaryColor || NEUTRAL_COLOR_FAMILIES.has(primaryColor) || primaryColor === 'blue_denim') ? 1 : 0;
  const totalStock = extractTotalStock(p);

  return {
    wearSlot,
    season,
    thickness,
    styleTags,
    pattern,
    fitType,
    primaryColor,
    priceTier,
    isBasic,
    totalStock,
    profileVersion: CURRENT_PROFILE_VERSION
  };
}

function getProfileFromProduct(p) {
  if (p && p.wearSlot && p.season && Array.isArray(p.styleTags)) {
    return {
      wearSlot: p.wearSlot,
      season: p.season,
      thickness: p.thickness || (p.season === 'winter' ? 'thick' : (p.season === 'summer' ? 'thin' : 'medium')),
      styleTags: p.styleTags,
      pattern: p.pattern || 'solid',
      fitType: p.fitType || 'regular',
      primaryColor: p.primaryColor || '',
      priceTier: p.priceTier || priceTierOf(p.minPrice || p.originalPrice),
      isBasic: p.isBasic ? 1 : 0,
      totalStock: extractTotalStock(p)
    };
  }
  return extractStyleProfile(p);
}

/* ---------- 合法穿搭槽位配方矩阵（支持 2~5 件套，严禁部位冲突） ---------- */
const SLOT_RECIPES_BY_MAIN = {
  top_inner: {
    1: [['bottom'], ['outerwear'], ['shoes'], ['bag']],
    2: [
      ['bottom', 'shoes'],
      ['outerwear', 'bottom'],
      ['bottom', 'bag'],
      ['outerwear', 'shoes'],
      ['shoes', 'bag'],
      ['bottom', 'accessory']
    ],
    3: [
      ['outerwear', 'bottom', 'shoes'],
      ['bottom', 'shoes', 'bag'],
      ['outerwear', 'bottom', 'bag'],
      ['bottom', 'shoes', 'accessory'],
      ['outerwear', 'shoes', 'bag']
    ],
    4: [
      ['outerwear', 'bottom', 'shoes', 'bag'],
      ['outerwear', 'bottom', 'shoes', 'accessory'],
      ['bottom', 'shoes', 'bag', 'accessory']
    ]
  },
  outerwear: {
    1: [['top_inner'], ['bottom'], ['onepiece'], ['shoes'], ['bag']],
    2: [
      ['top_inner', 'bottom'],
      ['onepiece', 'shoes'],
      ['top_inner', 'shoes'],
      ['bottom', 'shoes'],
      ['onepiece', 'bag'],
      ['shoes', 'bag']
    ],
    3: [
      ['top_inner', 'bottom', 'shoes'],
      ['top_inner', 'bottom', 'bag'],
      ['onepiece', 'shoes', 'bag'],
      ['top_inner', 'shoes', 'bag'],
      ['bottom', 'shoes', 'bag']
    ],
    4: [
      ['top_inner', 'bottom', 'shoes', 'bag'],
      ['top_inner', 'bottom', 'shoes', 'accessory'],
      ['onepiece', 'shoes', 'bag', 'accessory']
    ]
  },
  bottom: {
    1: [['top_inner'], ['outerwear'], ['shoes'], ['bag']],
    2: [
      ['top_inner', 'shoes'],
      ['top_inner', 'outerwear'],
      ['top_inner', 'bag'],
      ['outerwear', 'shoes'],
      ['shoes', 'bag'],
      ['top_inner', 'accessory']
    ],
    3: [
      ['top_inner', 'outerwear', 'shoes'],
      ['top_inner', 'shoes', 'bag'],
      ['top_inner', 'outerwear', 'bag'],
      ['top_inner', 'shoes', 'accessory']
    ],
    4: [
      ['top_inner', 'outerwear', 'shoes', 'bag'],
      ['top_inner', 'outerwear', 'shoes', 'accessory'],
      ['top_inner', 'shoes', 'bag', 'accessory']
    ]
  },
  onepiece: {
    1: [['outerwear'], ['shoes'], ['bag'], ['accessory']],
    2: [
      ['outerwear', 'shoes'],
      ['shoes', 'bag'],
      ['outerwear', 'bag'],
      ['shoes', 'accessory'],
      ['bag', 'accessory'],
      ['outerwear', 'accessory']
    ],
    3: [
      ['outerwear', 'shoes', 'bag'],
      ['shoes', 'bag', 'accessory'],
      ['outerwear', 'shoes', 'accessory'],
      ['outerwear', 'bag', 'accessory']
    ],
    4: [
      ['outerwear', 'shoes', 'bag', 'accessory']
    ]
  },
  shoes: {
    1: [['top_inner'], ['bottom'], ['onepiece'], ['outerwear'], ['bag']],
    2: [
      ['top_inner', 'bottom'],
      ['onepiece', 'bag'],
      ['outerwear', 'bottom'],
      ['onepiece', 'outerwear'],
      ['top_inner', 'bag'],
      ['outerwear', 'bag']
    ],
    3: [
      ['top_inner', 'bottom', 'outerwear'],
      ['top_inner', 'bottom', 'bag'],
      ['onepiece', 'outerwear', 'bag'],
      ['top_inner', 'outerwear', 'bag'],
      ['top_inner', 'bottom', 'accessory']
    ],
    4: [
      ['top_inner', 'bottom', 'outerwear', 'bag'],
      ['top_inner', 'bottom', 'outerwear', 'accessory'],
      ['onepiece', 'outerwear', 'bag', 'accessory']
    ]
  },
  bag: {
    1: [['onepiece'], ['top_inner'], ['outerwear'], ['shoes'], ['bottom']],
    2: [
      ['top_inner', 'bottom'],
      ['onepiece', 'shoes'],
      ['outerwear', 'shoes'],
      ['top_inner', 'shoes'],
      ['onepiece', 'outerwear'],
      ['bottom', 'shoes']
    ],
    3: [
      ['top_inner', 'bottom', 'shoes'],
      ['onepiece', 'outerwear', 'shoes'],
      ['top_inner', 'outerwear', 'shoes'],
      ['top_inner', 'bottom', 'outerwear']
    ],
    4: [
      ['top_inner', 'bottom', 'outerwear', 'shoes'],
      ['onepiece', 'outerwear', 'shoes', 'accessory']
    ]
  },
  accessory: {
    1: [['top_inner'], ['onepiece'], ['outerwear'], ['shoes'], ['bag']],
    2: [
      ['top_inner', 'bottom'],
      ['onepiece', 'shoes'],
      ['top_inner', 'shoes'],
      ['outerwear', 'shoes'],
      ['shoes', 'bag']
    ],
    3: [
      ['top_inner', 'bottom', 'shoes'],
      ['onepiece', 'outerwear', 'shoes'],
      ['top_inner', 'shoes', 'bag']
    ],
    4: [
      ['top_inner', 'bottom', 'outerwear', 'shoes'],
      ['top_inner', 'bottom', 'shoes', 'bag']
    ]
  },
  other: {
    1: [['top_inner'], ['shoes'], ['bag'], ['outerwear'], ['bottom']],
    2: [
      ['top_inner', 'shoes'],
      ['outerwear', 'shoes'],
      ['top_inner', 'bag'],
      ['shoes', 'bag'],
      ['top_inner', 'bottom']
    ],
    3: [
      ['top_inner', 'bottom', 'shoes'],
      ['outerwear', 'shoes', 'bag']
    ],
    4: [
      ['top_inner', 'bottom', 'shoes', 'bag']
    ]
  }
};

function getOutfitSlotRecipes(mainSlot, matchCount = 2) {
  const k = Math.max(1, Math.min(4, Math.floor(Number(matchCount) || 2)));
  const byMain = SLOT_RECIPES_BY_MAIN[mainSlot] || SLOT_RECIPES_BY_MAIN.other;
  return (byMain[k] || SLOT_RECIPES_BY_MAIN.other[k] || []).map((r) => r.slice());
}

function getAllTargetSlotsForMain(mainSlot, matchCount = 2) {
  const recipes = getOutfitSlotRecipes(mainSlot, matchCount);
  const out = [];
  const seen = new Set();
  for (const r of recipes) {
    for (const s of r) {
      if (!seen.has(s)) {
        seen.add(s);
        out.push(s);
      }
    }
  }
  return out;
}

/**
 * 硬冲突校验：检查一组单品的部位槽位是否存在穿戴互斥
 * - 不可出现两件连衣裙(onepiece)
 * - 连衣裙(onepiece)不可与下装(bottom)同穿
 * - 不可出现两双鞋、两只包、两条下装、两件外套、两件同位内搭
 */
function areWearSlotsHarmonious(slots) {
  const counts = {};
  for (const s of slots) {
    if (!s || s === 'other') continue;
    counts[s] = (counts[s] || 0) + 1;
  }
  if (counts.onepiece > 1) return false;
  if (counts.onepiece > 0 && counts.bottom > 0) return false;
  if (counts.shoes > 1) return false;
  if (counts.bag > 1) return false;
  if (counts.bottom > 1) return false;
  if (counts.outerwear > 1) return false;
  if (counts.top_inner > 1) return false;
  if (counts.accessory > 2) return false;
  return true;
}

function formatRecipeLabel(mainSlot, matchSlots) {
  return [mainSlot].concat(matchSlots)
    .map((s) => WEAR_SLOT_LABELS[s] || s)
    .join(' + ');
}

function detectGenderFast(p) {
  if (!p) return 'unisex';
  if (p._genderLabel) return p._genderLabel;
  const gNum = Number(p.gender);
  if (gNum === 2) return 'female';
  if (gNum === 1) return 'male';
  // Only run regex fallback when explicit gender is 0/unset
  const catText = [
    ...(Array.isArray(p.catPath) ? p.catPath : [p.cat_l1, p.cat_l2, p.cat_l3]),
    p.organize || '',
    p.categoryName || p.category_name || ''
  ].filter(Boolean).join(' ');
  return woniugou.inferGenderLabel({
    catText,
    title: p.title || '',
    originalTitle: p.originalTitle || p.original_title || '',
    keywords: p.keywords || '',
    explicitGender: p.gender
  });
}

function isGenderCompatible(g1, g2, opts = {}) {
  const allowMale = opts.allowMale !== false;
  if (!allowMale && g1 !== 'male' && g2 === 'male') return false;
  if (!g1 || !g2 || g1 === 'unisex' || g2 === 'unisex') return true;
  return g1 === g2;
}

function cosineSimilarity(vecA, vecB) {
  if (!Array.isArray(vecA) || !Array.isArray(vecB) || !vecA.length || vecA.length !== vecB.length) return 0;
  let dot = 0;
  let nA = 0;
  let nB = 0;
  for (let i = 0; i < vecA.length; i++) {
    const a = Number(vecA[i]) || 0;
    const b = Number(vecB[i]) || 0;
    dot += a * b;
    nA += a * a;
    nB += b * b;
  }
  if (nA <= 0 || nB <= 0) return 0;
  return dot / (Math.sqrt(nA) * Math.sqrt(nB));
}

function mapUiStyleToTag(uiStyle) {
  if (uiStyle === 'commute') return 'commute';
  if (uiStyle === 'street') return 'street';
  if (uiStyle === 'outdoor') return 'outdoor';
  if (uiStyle === 'sweet') return 'sweet_french';
  if (uiStyle === 'sporty') return 'sporty';
  return '';
}

function sellPriceFast(p) {
  return Number(p && (p.minPrice || p.min_price || p.maxPrice || p.max_price || p.originalPrice || p.original_price)) || 0;
}

/**
 * 阶段 2：全池单品对主品的逐槽位精细打分（纯标量运算，万级商品 < 20ms）
 */
function scoreCandidateAgainstMain(mainProd, mainProf, mainColorFam, candProd, candProf, opts = {}) {
  const {
    targetStyle = '',
    allowMale = false,
    coPairCounts = null,
    slotQueryEmbedding = null
  } = opts;

  const mainGender = detectGenderFast(mainProd);
  const candGender = detectGenderFast(candProd);
  if (!isGenderCompatible(mainGender, candGender, { allowMale })) {
    return { score: -999, breakdown: { rejected: 'gender' } };
  }

  // Non-wearable penalty
  if (mainProf.wearSlot !== 'non_wearable' && candProf.wearSlot === 'non_wearable') {
    return { score: -999, breakdown: { rejected: 'non_wearable' } };
  }

  // Season compatibility
  const sScore = seasonScore(mainProf.season, candProf.season);
  if (sScore < 0) {
    return { score: -500, breakdown: { rejected: 'season' } };
  }

  let score = 40;
  const breakdown = {
    season: sScore,
    style: 0,
    color: 0,
    pattern: 0,
    fit: 0,
    price: 0,
    stock: 0,
    margin: 0,
    coop: 0,
    semantic: 0
  };

  // 1. Season alignment (+3 ~ +10)
  score += sScore;

  // 2. Style tag overlap + UI target style alignment
  const mainTags = new Set(mainProf.styleTags || []);
  const candTags = Array.isArray(candProf.styleTags) ? candProf.styleTags : [];
  let overlap = 0;
  for (const t of candTags) {
    if (mainTags.has(t)) overlap++;
  }
  if (overlap >= 2) breakdown.style += 16;
  else if (overlap === 1) breakdown.style += 10;
  else if (candTags.includes('casual') || mainTags.has('casual')) breakdown.style += 4;
  else breakdown.style -= 4;

  const uiStyleTag = mapUiStyleToTag(targetStyle);
  if (uiStyleTag) {
    if (candTags.includes(uiStyleTag)) breakdown.style += 10;
    else if (uiStyleTag === 'commute' && candTags.includes('casual')) breakdown.style += 4;
  }
  score += breakdown.style;

  // 3. Color harmony
  const mCol = mainColorFam || mainProf.primaryColor || '';
  const cCol = candProf.primaryColor || '';
  if (mCol && cCol) {
    breakdown.color = colorFamilyHarmonyScore(mCol, cCol);
  } else if (candProf.isBasic) {
    breakdown.color = 6;
  }
  score += breakdown.color;

  // 4. Pattern balance (繁简互补：花配素加分，花配花扣分)
  if (mainProf.pattern === 'bold') {
    if (candProf.pattern === 'solid') breakdown.pattern = 10;
    else if (candProf.pattern === 'subtle') breakdown.pattern = 2;
    else breakdown.pattern = -16;
  } else if (mainProf.pattern === 'subtle') {
    if (candProf.pattern === 'solid') breakdown.pattern = 7;
    else if (candProf.pattern === 'subtle') breakdown.pattern = 2;
    else breakdown.pattern = -8;
  } else {
    // Main is solid: solid/subtle/bold all work well, subtle/basic slightly preferred
    breakdown.pattern = candProf.pattern === 'solid' ? 5 : (candProf.pattern === 'subtle' ? 6 : 4);
  }
  if (candProf.isBasic) breakdown.pattern += 3;
  score += breakdown.pattern;

  // 5. Silhouette / Fit balance (上松下紧 / 上紧下松)
  const isTopBottomPair =
    ((mainProf.wearSlot === 'top_inner' || mainProf.wearSlot === 'outerwear') && candProf.wearSlot === 'bottom') ||
    (mainProf.wearSlot === 'bottom' && (candProf.wearSlot === 'top_inner' || candProf.wearSlot === 'outerwear'));
  if (isTopBottomPair) {
    if ((mainProf.fitType === 'loose' && candProf.fitType === 'slim') || (mainProf.fitType === 'slim' && candProf.fitType === 'loose')) {
      breakdown.fit = 8;
    } else if (mainProf.fitType === 'loose' && candProf.fitType === 'loose') {
      breakdown.fit = -3;
    } else {
      breakdown.fit = 3;
    }
  }
  score += breakdown.fit;

  // 6. Price band anchoring (避免 NT$299 配 NT$3999)
  const mPrice = sellPriceFast(mainProd);
  const cPrice = sellPriceFast(candProd);
  if (mPrice > 0 && cPrice > 0) {
    const ratio = cPrice / mPrice;
    if (ratio >= 0.45 && ratio <= 1.85) breakdown.price = 10;
    else if (ratio >= 0.3 && ratio <= 2.5) breakdown.price = 5;
    else if (ratio >= 0.2 && ratio <= 3.5) breakdown.price = 0;
    else breakdown.price = -12;
  }
  score += breakdown.price;

  // 7. Gender exactness bonus
  if (mainGender !== 'unisex' && candGender === mainGender) {
    score += 5;
  }

  // 8. Stock health & commercial signals (new/hot/margin)
  const stock = extractTotalStock(candProd);
  if (stock > 100) breakdown.stock = 10;
  else if (stock > 20) breakdown.stock = 8;
  else if (stock > 0) breakdown.stock = 4;
  else breakdown.stock = -35;
  score += breakdown.stock;

  const cost = Number(candProd.costTwd || candProd.cost_twd) || 0;
  if (cPrice > 0 && cost > 0) {
    const estMargin = ((cPrice * 0.8 - cost) / (cPrice * 0.8)) * 100;
    if (targetStyle === 'margin') {
      breakdown.margin = Math.round(Math.max(-10, Math.min(28, estMargin * 0.42)));
    } else {
      breakdown.margin = Math.round(Math.max(-4, Math.min(8, (estMargin - 20) * 0.2)));
    }
  }
  if (candProd.isNew || candProd.is_new) breakdown.margin += 2;
  if (/熱賣|热卖|爆款|主推|必買|必买/.test(String(candProd.tags || ''))) breakdown.margin += 3;
  score += breakdown.margin;

  // 9. Historical co-occurrence / approved pair boost
  if (coPairCounts && coPairCounts.size) {
    const cId = Number(candProd.id);
    const hitCnt = coPairCounts.get(cId) || 0;
    if (hitCnt > 0) {
      breakdown.coop = Math.min(8, 3 + hitCnt * 2);
      score += breakdown.coop;
    }
  }

  // 10. Optional complementary embedding similarity (model-aligned & dimension-safe)
  const expectedModel = opts.expectedEmbeddingModel || '';
  const candModel = candProd.embeddingModel || candProd.embedding_model || '';
  const modelAligned = !expectedModel || !candModel || expectedModel === candModel;
  if (modelAligned && slotQueryEmbedding && Array.isArray(candProd.embedding) && candProd.embedding.length === slotQueryEmbedding.length) {
    const sim = cosineSimilarity(slotQueryEmbedding, candProd.embedding);
    if (sim > 0) {
      breakdown.semantic = Math.round(Math.min(20, sim * 22));
      score += breakdown.semantic;
    }
  }

  return { score, breakdown };
}

/**
 * 全池分槽多路召回：对全量候选池按目标槽位分别召回 Top K
 * 支持 17,000+ 商品零截断全量参与打分！
 */
function recallCandidatesBySlot({
  mainProduct,
  mainColorName = '',
  poolProducts = [],
  matchCount = 2,
  targetStyle = '',
  allowMale = false,
  skipSoldOut = true,
  justSoldOut = new Set(),
  perSlotLimit = 14,
  coPairCounts = null,
  slotQueryEmbeddings = null,
  expectedEmbeddingModel = ''
}) {
  const mainId = Number(mainProduct.id);
  const mainProf = getProfileFromProduct(mainProduct);
  const mainColorFam = extractPrimaryColorFamily(mainProduct, mainColorName);
  const recipes = getOutfitSlotRecipes(mainProf.wearSlot, matchCount);
  const targetSlots = getAllTargetSlotsForMain(mainProf.wearSlot, matchCount);
  const targetSlotSet = new Set(targetSlots);

  const buckets = new Map();
  for (const s of targetSlots) buckets.set(s, []);
  const fallbackBucket = [];

  let scannedCount = 0;
  let hardPassedCount = 0;
  let semanticScoredCount = 0;
  const rejectedReasons = { soldOut: 0, status: 0, gender: 0, season: 0, nonWearable: 0, conflictSlot: 0 };

  for (const cand of poolProducts) {
    if (!cand) continue;
    const cid = Number(cand.id);
    if (cid === mainId) continue;
    scannedCount++;

    if (cand.status != null && Number(cand.status) !== 10 && Number(cand.status) !== 1) {
      rejectedReasons.status++;
      continue;
    }
    const candStock = extractTotalStock(cand);
    if (skipSoldOut && (justSoldOut.has(cid) || candStock <= 0)) {
      rejectedReasons.soldOut++;
      continue;
    }

    const candProf = getProfileFromProduct(cand);
    const slotEmbedding = slotQueryEmbeddings && slotQueryEmbeddings[candProf.wearSlot];
    const scored = scoreCandidateAgainstMain(mainProduct, mainProf, mainColorFam, cand, candProf, {
      targetStyle,
      allowMale,
      coPairCounts,
      slotQueryEmbedding: slotEmbedding,
      expectedEmbeddingModel
    });
    if (scored.breakdown && scored.breakdown.semantic > 0) semanticScoredCount++;

    if (scored.score <= -400) {
      const rj = scored.breakdown && scored.breakdown.rejected;
      if (rj === 'gender') rejectedReasons.gender++;
      else if (rj === 'season') rejectedReasons.season++;
      else if (rj === 'non_wearable') rejectedReasons.nonWearable++;
      continue;
    }

    // Check slot compatibility with mainProduct
    if (!areWearSlotsHarmonious([mainProf.wearSlot, candProf.wearSlot])) {
      rejectedReasons.conflictSlot++;
      continue;
    }

    hardPassedCount++;
    const entry = {
      id: cid,
      product: cand,
      profile: candProf,
      slot: candProf.wearSlot,
      score: scored.score,
      breakdown: scored.breakdown
    };

    if (targetSlotSet.has(candProf.wearSlot)) {
      buckets.get(candProf.wearSlot).push(entry);
    } else if (candProf.wearSlot !== 'non_wearable') {
      fallbackBucket.push(entry);
    }
  }

  const recalledBySlot = {};
  const recalledFlat = [];
  const recalledIdSet = new Set();

  for (const s of targetSlots) {
    const arr = buckets.get(s) || [];
    arr.sort((a, b) => b.score - a.score || extractTotalStock(b.product) - extractTotalStock(a.product));
    const top = arr.slice(0, perSlotLimit);
    recalledBySlot[s] = top;
    for (const item of top) {
      if (!recalledIdSet.has(item.id)) {
        recalledIdSet.add(item.id);
        recalledFlat.push(item);
      }
    }
  }

  // If primary target slots have fewer total items than matchCount, pull from fallbackBucket
  if (recalledFlat.length < matchCount && fallbackBucket.length) {
    fallbackBucket.sort((a, b) => b.score - a.score);
    for (const item of fallbackBucket.slice(0, Math.max(perSlotLimit, matchCount * 3))) {
      if (!recalledIdSet.has(item.id)) {
        recalledIdSet.add(item.id);
        recalledFlat.push(item);
        if (!recalledBySlot[item.slot]) recalledBySlot[item.slot] = [];
        recalledBySlot[item.slot].push(item);
      }
    }
  }

  return {
    mainProfile: mainProf,
    mainColorFamily: mainColorFam,
    recipes,
    targetSlots,
    recalledBySlot,
    recalledFlat,
    recalledIds: recalledFlat.map((x) => x.id),
    stats: {
      scannedCount,
      hardPassedCount,
      recalledCount: recalledFlat.length,
      semanticScoredCount,
      slotCounts: Object.fromEntries(Object.entries(recalledBySlot).map(([k, v]) => [k, v.length])),
      rejectedReasons
    }
  };
}

/**
 * 组合级候选生成器：基于合法槽位配方，从各槽位召回的 Top 候选中生成高质量组合
 */
function buildRecipeCombinations({
  mainProduct,
  mainProfile,
  recipes,
  recalledBySlot,
  recalledFlat,
  matchCount = 2,
  maxCombos = 48,
  allowMale = false
}) {
  const combos = [];
  const seenKey = new Set();
  const mainId = Number(mainProduct.id);
  const mainGender = detectGenderFast(mainProduct);

  const tryPush = (entries, recipeSlots, recipeRank) => {
    if (entries.length !== matchCount || combos.length >= maxCombos) return;
    const ids = entries.map((e) => Number(e.id));
    if (new Set(ids).size !== matchCount) return;

    // Cross-item gender consistency (prevent male + female mix when main is unisex)
    let seenG = mainGender === 'unisex' ? null : mainGender;
    for (const e of entries) {
      const g = detectGenderFast(e.product);
      if (!isGenderCompatible(mainGender, g, { allowMale })) return;
      if (g !== 'unisex') {
        if (seenG && seenG !== g) return;
        seenG = g;
      }
    }

    // Cross-item season consistency (prevent summer + winter inside match items)
    for (let i = 0; i < entries.length; i++) {
      for (let j = i + 1; j < entries.length; j++) {
        if (!areSeasonsCompatible(entries[i].profile.season, entries[j].profile.season)) return;
      }
    }

    const key = [mainId].concat(ids).sort((a, b) => a - b).join('_');
    if (seenKey.has(key)) return;
    seenKey.add(key);

    // Pairwise coherence bonus between matched items (e.g., color/pattern/style between bottom & shoes)
    let crossBonus = 0;
    for (let i = 0; i < entries.length; i++) {
      for (let j = i + 1; j < entries.length; j++) {
        const pA = entries[i].profile;
        const pB = entries[j].profile;
        // Bold + bold between matched items penalty
        if (pA.pattern === 'bold' && pB.pattern === 'bold') crossBonus -= 14;
        // Style overlap between matched items
        const tagsA = new Set(pA.styleTags || []);
        if ((pB.styleTags || []).some((t) => tagsA.has(t))) crossBonus += 4;
        // Color harmony between matched items
        crossBonus += Math.round(colorFamilyHarmonyScore(pA.primaryColor, pB.primaryColor) * 0.35);
      }
    }

    const avgItemScore = entries.reduce((sum, e) => sum + e.score, 0) / entries.length;
    const recipeBonus = Math.max(0, 12 - recipeRank * 2);
    const totalScore = Math.round(avgItemScore + recipeBonus + crossBonus);

    combos.push({
      key,
      mainPid: mainId,
      matchEntries: entries,
      matchPids: ids,
      recipeSlots: recipeSlots.slice(),
      recipeLabel: formatRecipeLabel(mainProfile.wearSlot, recipeSlots),
      comboScore: totalScore,
      crossBonus
    });
  };

  // Pass 1: Strict recipe matching with fair per-recipe quota so later recipes are never starved
  const perSlotExpand = matchCount <= 2 ? 5 : (matchCount === 3 ? 4 : 3);
  const activeRecipeCount = Math.min(4, recipes.filter((r) => r.every((s) => (recalledBySlot[s] || []).length > 0)).length) || 1;
  const perRecipeCap = Math.max(10, Math.ceil(maxCombos / activeRecipeCount));
  for (let rIdx = 0; rIdx < recipes.length && combos.length < maxCombos; rIdx++) {
    const recipe = recipes[rIdx];
    const slotLists = recipe.map((s) => (recalledBySlot[s] || []).slice(0, perSlotExpand));
    if (slotLists.some((list) => list.length === 0)) continue;

    const recipeStartCount = combos.length;
    function backtrack(pos, chosen, usedIds) {
      if (combos.length >= maxCombos || (combos.length - recipeStartCount) >= perRecipeCap) return;
      if (pos === recipe.length) {
        tryPush(chosen, recipe, rIdx);
        return;
      }
      for (const cand of slotLists[pos]) {
        if (usedIds.has(cand.id)) continue;
        usedIds.add(cand.id);
        chosen.push(cand);
        backtrack(pos + 1, chosen, usedIds);
        chosen.pop();
        usedIds.delete(cand.id);
      }
    }
    backtrack(0, [], new Set([mainId]));
  }

  // Pass 2: If strict recipes couldn't produce enough combos (small catalog), assemble harmonious slot combos from recalledFlat
  if (combos.length < Math.min(8, maxCombos) && recalledFlat.length >= matchCount) {
    const flatTop = recalledFlat.slice(0, 20);
    function genRelaxed(startIdx, chosen, requireHarmonious) {
      if (combos.length >= maxCombos) return;
      if (chosen.length === matchCount) {
        const allSlots = [mainProfile.wearSlot].concat(chosen.map((e) => e.slot));
        if (requireHarmonious && !areWearSlotsHarmonious(allSlots)) return;
        tryPush(chosen, chosen.map((e) => e.slot), recipes.length + (requireHarmonious ? 1 : 4));
        return;
      }
      const need = matchCount - chosen.length;
      for (let i = startIdx; i <= flatTop.length - need && combos.length < maxCombos; i++) {
        chosen.push(flatTop[i]);
        genRelaxed(i + 1, chosen, requireHarmonious);
        chosen.pop();
      }
    }
    genRelaxed(0, [], true);
    if (combos.length < 3) genRelaxed(0, [], false);
  }

  combos.sort((a, b) => b.comboScore - a.comboScore);
  return combos;
}

const LOCAL_EMBEDDING_MODEL = 'local-fashion-vec-v1';
const LOCAL_EMBEDDING_DIM = 128;

// 48 curated fashion semantic axes (aesthetics, fabrics, silhouettes, occasions, details, color moods)
// occupying dims 0..47, plus deterministic hashed CJK/Latin n-grams in dims 48..127.
const FASHION_CONCEPT_AXES = [
  /通勤|職場|职场|商務|商务|OL|ol|幹練|干练|利落|西裝|西装|襯衫|衬衫/i,
  /法式|溫柔|温柔|茶歇|浪漫|淑女|優雅|优雅|名媛|小香風|小香风|初戀|初恋/i,
  /韓版|韩版|韓系|韩系|ins|減齡|减龄|少女|甜美|純欲|纯欲|軟糯|软糯/i,
  /運動|运动|輕運動|轻运动|健身|瑜伽|慢跑|跑步|速乾|速干|飛織|飞织|減震|减震|氣墊|气垫/i,
  /街頭|街头|潮流|潮牌|嘻哈|美式|港風|港风|炸街|酷颯|酷飒|個性|个性|辣妹|暗黑/i,
  /戶外|户外|機能|机能|衝鋒|冲锋|徒步|登山|露營|露营|防水|防風|防风|多口袋|越野/i,
  /復古|复古|文藝|文艺|學院|学院|英倫|英伦|森系|中古|做舊|做旧|美拉德|old money/i,
  /簡約|简约|極簡|极简|基礎|基础|百搭|日常|休閒|休闲|舒適|舒适|隨性|随性/i,
  /純棉|纯棉|全棉|棉質|棉质|重磅棉|精梳棉|親膚|亲肤|透氣|透气/i,
  /雪紡|雪纺|真絲|真丝|冰絲|冰丝|絲滑|丝滑|垂墜|垂坠|飄逸|飘逸|輕薄|轻薄/i,
  /針織|针织|毛衣|羊絨|羊绒|羊毛|坑條|坑条|羅紋|罗纹|開衫|开衫|麻花/i,
  /牛仔|丹寧|丹宁|水洗|磨白|破洞|硬挺/i,
  /亞麻|亚麻|棉麻|麻料|透氣亞麻|森系棉麻/i,
  /蕾絲|蕾丝|網紗|网纱|鏤空|镂空|花邊|花边|荷葉邊|荷叶边|泡泡袖|蝴蝶結|蝴蝶结/i,
  /毛呢|粗花呢|羊羔毛|搖粒絨|摇粒绒|燈芯絨|灯芯绒|絲絨|丝绒|金絲絨|金丝绒/i,
  /皮質|皮质|PU|pu|真皮|漆皮|麂皮|超纖|超纤|皮革|皮衣/i,
  /羽絨|羽绒|白鴨絨|白鸭绒|棉服|加絨|加绒|加厚|刷毛|抓絨|抓绒|保暖|防寒/i,
  /防曬|防晒|涼感|凉感|透氣網布|透气网布|網面|网面|薄款/i,
  /修身|緊身|紧身|顯瘦|显瘦|收腰|掐腰|包臀|塑形|打底|高腰修身/i,
  /寬鬆|宽松|oversize|廓形|落肩|慵懶|慵懒|遮肉|大碼|大码|寬版|宽版/i,
  /高腰|顯高|显高|拉長比例|拉长比例|短款|露臍|露脐|croptop/i,
  /直筒|闊腿|阔腿|垂感|拖地|微喇|喇叭|煙管|烟管|哈倫|哈伦|A字|a字/i,
  /厚底|增高|內增高|内增高|老爹鞋|小白鞋|板鞋|帆布鞋/i,
  /瑪麗珍|玛丽珍|樂福|乐福|芭蕾|單鞋|单鞋|穆勒|高跟|低跟|平底|豆豆鞋/i,
  /短靴|長靴|长靴|馬丁靴|马丁靴|切爾西|切尔西|工裝靴|工装靴|雪地靴/i,
  /涼鞋|凉鞋|拖鞋|一字帶|一字带|沙灘|沙滩|度假/i,
  /托特|大容量|通勤包|單肩|单肩|手提|公文包/i,
  /腋下包|月牙包|斜挎|斜跨|斜背|鏈條|链条|水桶包|小方包|法棍包/i,
  /雙肩|双肩|後背|后背|胸包|腰包|機能包|机能包|旅行包/i,
  /純色|纯色|素色|無印花|极简纯色|純色簡約/i,
  /條紋|条纹|格紋|格纹|格子|千鳥格|千鸟格|菱格|拼色|撞色|刺繡|刺绣/i,
  /碎花|印花|波點|波点|豹紋|豹纹|滿印|满印|塗鴉|涂鸦|大圖案|大图案|提花/i,
  /黑|炭黑|曜石|墨黑|black/i,
  /白|米白|奶白|象牙|本白|white/i,
  /灰|淺灰|浅灰|深灰|炭灰|麻灰|銀|银|gray|grey/i,
  /卡其|杏|米色|燕麥|燕麦|奶茶|駝|驼|棕|咖|咖啡|焦糖|大地|beige|khaki|brown/i,
  /藍|蓝|藏青|藏藍|藏蓝|天藍|天蓝|霧霾藍|雾霾蓝|淺藍|浅蓝|深藍|深蓝|blue|navy/i,
  /粉|紅|红|酒紅|酒红|豆沙|裸粉|櫻花粉|樱花粉|珊瑚|玫紅|玫红|pink|red/i,
  /綠|绿|軍綠|军绿|墨綠|墨绿|抹茶|牛油果|薄荷|橄欖|橄榄|green/i,
  /黃|黄|橘|橙|薑黃|姜黄|奶黃|奶黄|紫|香芋|薰衣草|yellow|orange|purple/i,
  /夏|夏季|春夏|短袖|無袖|无袖|吊帶|吊带|短褲|短裤|熱褲|热裤/i,
  /春秋|早春|早秋|初秋|長袖|长袖|衛衣|卫衣|夾克|夹克|風衣|风衣/i,
  /冬|冬季|秋冬|大衣|毛呢|棉衣|加厚|羽絨|羽绒|保暖/i,
  /四季|全年|通用|四季通用/i,
  /上衣|內搭|内搭|T恤|t恤|打底衫|小衫|上裝|上装/i,
  /外套|夾克|夹克|西裝|西装|開衫|开衫|馬甲|马甲|風衣|风衣|大衣/i,
  /下裝|下装|褲|裤|半身裙|半裙|短裙|百褶裙|牛仔褲|牛仔裤/i,
  /連衣裙|连衣裙|洋裝|洋装|連體褲|连体裤|鞋|包|配飾|配饰|襪|袜|帽/i
];

function fnv1a32(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function computeLocalFashionVector(text, dim = LOCAL_EMBEDDING_DIM) {
  const vec = new Float64Array(dim);
  const raw = String(text || '').toLowerCase();
  if (!raw.trim()) return Array.from(vec);

  // 1) Explicit fashion concept axes (high signal-to-noise weight)
  const conceptCount = Math.min(FASHION_CONCEPT_AXES.length, dim);
  for (let i = 0; i < conceptCount; i++) {
    if (FASHION_CONCEPT_AXES[i].test(raw)) {
      vec[i] += 2.2;
    }
  }

  // 2) Signed feature hashing over CJK bigrams & Latin/word tokens in remaining dimensions
  const hashStart = conceptCount;
  const hashSpan = Math.max(1, dim - hashStart);
  const cleaned = raw.replace(/[\s|:,，。、！!？?【】\[\]()（）《》"'`·\-_/\\]+/g, ' ').trim();
  const tokens = cleaned.split(' ').filter(Boolean);
  for (const tok of tokens) {
    if (/^[a-z0-9]+$/.test(tok)) {
      if (tok.length >= 2) {
        const h = fnv1a32(tok);
        const idx = hashStart + (h % hashSpan);
        vec[idx] += (h & 1) ? 0.65 : -0.65;
      }
      continue;
    }
    // CJK bigrams & unigrams
    for (let i = 0; i < tok.length; i++) {
      if (i + 1 < tok.length) {
        const bg = tok.slice(i, i + 2);
        const h = fnv1a32(bg);
        const idx = hashStart + (h % hashSpan);
        vec[idx] += (h & 1) ? 0.55 : -0.55;
      }
    }
  }

  // L2 normalize and round to 4 decimals
  let normSq = 0;
  for (let i = 0; i < dim; i++) normSq += vec[i] * vec[i];
  const norm = Math.sqrt(normSq) || 1;
  const out = new Array(dim);
  for (let i = 0; i < dim; i++) {
    out[i] = Math.round((vec[i] / norm) * 10000) / 10000;
  }
  return out;
}

function buildProductEmbeddingText(p, prof) {
  const profile = prof || getProfileFromProduct(p);
  const slotZh = WEAR_SLOT_LABELS[profile.wearSlot] || profile.wearSlot;
  const seasonZh = SEASON_LABELS[profile.season] || profile.season;
  const stylesZh = (profile.styleTags || []).map((s) => STYLE_LABELS[s] || s).join('、');
  const patZh = PATTERN_LABELS[profile.pattern] || profile.pattern;
  const fitZh = FIT_LABELS[profile.fitType] || profile.fitType;
  const catStr = readCatPath(p).filter(Boolean).join('/');
  const kw = p.keywords || '';
  const tags = p.tags || '';
  return `部位:${slotZh} | 品类:${catStr} | 季节:${seasonZh} | 风格:${stylesZh} | 图案:${patZh} | 版型:${fitZh} | 色系:${profile.primaryColor || '通用'} | 标题:${p.title || ''}${kw ? ' | 关键词:' + kw : ''}${tags ? ' | 标签:' + tags : ''}`;
}

function buildSlotComplementaryQuery(mainProd, mainProf, targetSlot, mainColorName = '', uiStyle = '') {
  const targetSlotZh = WEAR_SLOT_LABELS[targetSlot] || targetSlot;
  const seasonZh = SEASON_LABELS[mainProf.season] || '四季';
  const styles = (mainProf.styleTags || []).slice();
  const uiTag = mapUiStyleToTag(uiStyle);
  if (uiTag && !styles.includes(uiTag)) styles.unshift(uiTag);
  const styleZh = styles.map((s) => STYLE_LABELS[s] || s).join('、') || '日常百搭';
  const patHint = mainProf.pattern === 'bold' ? '纯色简约基础款' : '简约百搭或细微质感';
  const fitHint = mainProf.fitType === 'loose' ? '修身利落版型' : (mainProf.fitType === 'slim' ? '宽松或直筒版型' : '常规舒适版型');
  const mainFam = extractPrimaryColorFamily(mainProd, mainColorName) || mainProf.primaryColor || '';
  const harmFams = (COLOR_FAMILY_HARMONY[mainFam] || ['white', 'black', 'beige_earth']).slice(0, 3).join('/');
  return `寻找搭配主商品「${mainProd.title || ''}」的${targetSlotZh}：要求${seasonZh}适配、${styleZh}风格、${patHint}、${fitHint}、色系和谐(${harmFams})`;
}

function computeProductLocalVector(p, prof) {
  return computeLocalFashionVector(buildProductEmbeddingText(p, prof));
}

function computeSlotQueryLocalVector(mainProd, mainProf, targetSlot, mainColorName = '', uiStyle = '') {
  return computeLocalFashionVector(buildSlotComplementaryQuery(mainProd, mainProf, targetSlot, mainColorName, uiStyle));
}

module.exports = {
  CURRENT_PROFILE_VERSION,
  LOCAL_EMBEDDING_MODEL,
  LOCAL_EMBEDDING_DIM,
  WEAR_SLOT_LABELS,
  SEASON_LABELS,
  STYLE_LABELS,
  PATTERN_LABELS,
  FIT_LABELS,
  NEUTRAL_COLOR_FAMILIES,
  shortColorLabel,
  normalizeColorFamily,
  colorFamilyHarmonyScore,
  priceTierOf,
  isNonWearableProduct,
  detectWearSlot,
  detectSeason,
  areSeasonsCompatible,
  seasonScore,
  detectStyleTags,
  detectPattern,
  detectFitType,
  extractPrimaryColorFamily,
  extractTotalStock,
  extractStyleProfile,
  getProfileFromProduct,
  getOutfitSlotRecipes,
  getAllTargetSlotsForMain,
  areWearSlotsHarmonious,
  formatRecipeLabel,
  detectGenderFast,
  isGenderCompatible,
  cosineSimilarity,
  scoreCandidateAgainstMain,
  recallCandidatesBySlot,
  buildRecipeCombinations,
  computeLocalFashionVector,
  computeProductLocalVector,
  computeSlotQueryLocalVector,
  buildProductEmbeddingText,
  buildSlotComplementaryQuery
};
