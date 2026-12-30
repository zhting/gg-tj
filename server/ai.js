'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const woniugou = require('./woniugou');

const ROOT_DIR = path.resolve(__dirname, '..');
const IMAGE_DIR = path.join(ROOT_DIR, 'image');
const GENERATED_DIR = path.join(ROOT_DIR, 'data', 'generated');
const MAX_REF_IMAGE_BYTES = 12 * 1024 * 1024;
const MAX_GENERATED_IMAGE_BYTES = 20 * 1024 * 1024;

function ensureGeneratedDir() {
  fs.mkdirSync(GENERATED_DIR, { recursive: true });
}

function detectImageMime(buf, hintPath = '') {
  if (Buffer.isBuffer(buf) && buf.length >= 12) {
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
      return { mime: 'image/png', ext: 'png' };
    }
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      return { mime: 'image/jpeg', ext: 'jpg' };
    }
    if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
      return { mime: 'image/webp', ext: 'webp' };
    }
    const gifHdr = buf.subarray(0, 6).toString('ascii');
    if (gifHdr === 'GIF87a' || gifHdr === 'GIF89a') {
      return { mime: 'image/gif', ext: 'gif' };
    }
  }
  const low = String(hintPath || '').toLowerCase();
  if (/\.jpe?g(\?|$)/.test(low) || low.includes('image/jpeg') || low.includes('image/jpg')) return { mime: 'image/jpeg', ext: 'jpg' };
  if (/\.webp(\?|$)/.test(low) || low.includes('image/webp')) return { mime: 'image/webp', ext: 'webp' };
  if (/\.gif(\?|$)/.test(low) || low.includes('image/gif')) return { mime: 'image/gif', ext: 'gif' };
  return { mime: 'image/png', ext: 'png' };
}

function saveImageBuffer(buf, prefix = 'img', hintMime = '') {
  ensureGeneratedDir();
  const info = detectImageMime(buf, hintMime);
  const hash = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 12);
  const filename = `${prefix}_${Date.now()}_${hash}.${info.ext}`;
  const fullPath = path.join(GENERATED_DIR, filename);
  fs.writeFileSync(fullPath, buf);
  return `/generated/${filename}`;
}

function saveBase64Image(b64Data, prefix = 'img') {
  const raw = String(b64Data || '').trim();
  const m = raw.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s);
  const hintMime = m ? m[1] : '';
  const clean = m ? m[2] : raw.replace(/^data:image\/[^;]+;base64,/, '');
  const buf = Buffer.from(clean, 'base64');
  if (!buf || buf.length < 32) {
    throw new Error('上传的图片无效或为空');
  }
  if (buf.length > MAX_REF_IMAGE_BYTES) {
    throw new Error(`上传的图片超过 ${Math.round(MAX_REF_IMAGE_BYTES / 1024 / 1024)}MB 限制`);
  }
  return saveImageBuffer(buf, prefix, hintMime);
}

async function persistGeneratedImageUrl(urlOrData, prefix = 'img') {
  const raw = String(urlOrData || '').trim();
  if (!raw) return '';
  if (raw.startsWith('/generated/')) return raw;
  if (/^data:image\//i.test(raw)) {
    return saveBase64Image(raw, prefix);
  }
  if (/^https?:\/\//i.test(raw)) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 18000);
    try {
      const resp = await fetch(raw, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; gg-tj/1.0)' },
        signal: ctrl.signal
      });
      clearTimeout(timer);
      if (resp.ok) {
        const arrBuf = await resp.arrayBuffer();
        const buf = Buffer.from(arrBuf);
        if (buf.length > 64 && buf.length <= MAX_GENERATED_IMAGE_BYTES) {
          const ct = resp.headers.get('content-type') || raw;
          return saveImageBuffer(buf, prefix, ct);
        }
      }
    } catch (e) {
      clearTimeout(timer);
    }
    return raw;
  }
  return raw;
}

function isPresetOutfitLookPath(urlOrPath) {
  const s = String(urlOrPath || '').trim().toLowerCase();
  return /(?:^|\/)image\/outfits\//.test(s);
}

function resolveProductRefImageUrl(p, colorObj) {
  if (colorObj && colorObj.image) return String(colorObj.image).trim();
  if (!p) return '';
  const skus = Array.isArray(p.productSkus) ? p.productSkus : [];
  if (p.source === 'woniugou' && skus.length) {
    const inStockSku = skus.find((s) => s && s.productImageUrl && Number(s.inventory) > 0);
    if (inStockSku && inStockSku.productImageUrl) return String(inStockSku.productImageUrl).trim();
    const anySku = skus.find((s) => s && s.productImageUrl);
    if (anySku && anySku.productImageUrl) return String(anySku.productImageUrl).trim();
  }
  if (p.productImageUrl) return String(p.productImageUrl).trim();
  if (Array.isArray(p.carouselImages) && p.carouselImages[0]) return String(p.carouselImages[0]).trim();
  const anySku = skus.find((s) => s && s.productImageUrl);
  return anySku ? String(anySku.productImageUrl).trim() : '';
}

async function loadReferenceImage(urlOrPath, label = '', index = 1) {
  const raw = String(urlOrPath || '').trim();
  if (!raw) return { ok: false, sourceUrl: '', label, error: '图片地址为空' };

  try {
    let buf = null;
    let hint = raw;

    if (/^data:(image\/[a-zA-Z0-9.+-]+);base64,/i.test(raw)) {
      const m = raw.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s);
      hint = m ? m[1] : 'image/png';
      buf = Buffer.from(m ? m[2] : '', 'base64');
    } else if (/^(?:https?:)?\/\//i.test(raw)) {
      const fetchUrl = raw.startsWith('//') ? `https:${raw}` : raw;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 15000);
      try {
        const resp = await fetch(fetchUrl, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
          },
          signal: ctrl.signal
        });
        clearTimeout(timer);
        if (!resp.ok) {
          return { ok: false, sourceUrl: raw, label, error: `下载参考图失败（HTTP ${resp.status}）` };
        }
        const ct = String(resp.headers.get('content-type') || '').toLowerCase();
        if (ct && !ct.startsWith('image/') && !ct.includes('octet-stream')) {
          return { ok: false, sourceUrl: raw, label, error: `参考图响应非图片类型（${ct.split(';')[0]}）` };
        }
        hint = ct || fetchUrl;
        buf = Buffer.from(await resp.arrayBuffer());
      } catch (err) {
        clearTimeout(timer);
        return { ok: false, sourceUrl: raw, label, error: err.name === 'AbortError' ? '下载参考图超时' : `下载参考图失败：${err.message}` };
      }
    } else {
      let localPath = '';
      if (raw.startsWith('/generated/')) {
        const rel = decodeURIComponent(raw.slice('/generated/'.length));
        const resolved = path.resolve(GENERATED_DIR, rel);
        if (resolved.startsWith(GENERATED_DIR + path.sep) && fs.existsSync(resolved)) {
          localPath = resolved;
        }
      } else {
        const cleaned = decodeURIComponent(raw.split('?')[0].replace(/^(?:\.\.\/)+/, '').replace(/^\/+/, ''));
        if (cleaned.startsWith('image/')) {
          const resolved = path.resolve(IMAGE_DIR, cleaned.slice('image/'.length));
          if (resolved.startsWith(IMAGE_DIR + path.sep) && fs.existsSync(resolved)) {
            localPath = resolved;
          }
        }
      }
      if (!localPath) {
        return { ok: false, sourceUrl: raw, label, error: `本地参考图不存在：${raw}` };
      }
      buf = fs.readFileSync(localPath);
      hint = localPath;
    }

    if (!buf || buf.length < 32) {
      return { ok: false, sourceUrl: raw, label, error: '参考图文件为空或已损坏' };
    }
    if (buf.length > MAX_REF_IMAGE_BYTES) {
      return { ok: false, sourceUrl: raw, label, error: `参考图超过 ${Math.round(MAX_REF_IMAGE_BYTES / 1024 / 1024)}MB 上限` };
    }
    const info = detectImageMime(buf, hint);
    const sha1 = crypto.createHash('sha1').update(buf).digest('hex');
    const dataUrl = `data:${info.mime};base64,${buf.toString('base64')}`;
    return {
      ok: true,
      buffer: buf,
      mime: info.mime,
      ext: info.ext,
      filename: `ref_${index}.${info.ext}`,
      dataUrl,
      sha1,
      sourceUrl: raw,
      label: String(label || `商品参考图 ${index}`)
    };
  } catch (err) {
    return { ok: false, sourceUrl: raw, label, error: err.message || '读取参考图失败' };
  }
}

async function loadReferenceImages(refSpecs, maxCount = 6) {
  const arr = (Array.isArray(refSpecs) ? refSpecs : [])
    .map((item, idx) => {
      if (typeof item === 'string') return { url: item.trim(), label: `参考图 ${idx + 1}` };
      if (item && typeof item === 'object' && item.url) {
        return { url: String(item.url).trim(), label: String(item.label || `参考图 ${idx + 1}`) };
      }
      return null;
    })
    .filter((x) => x && x.url);

  const uniqueSpecs = [];
  const seenUrl = new Set();
  for (const s of arr) {
    if (seenUrl.has(s.url)) continue;
    seenUrl.add(s.url);
    uniqueSpecs.push(s);
    if (uniqueSpecs.length >= maxCount) break;
  }

  const results = await Promise.all(uniqueSpecs.map((s, idx) => loadReferenceImage(s.url, s.label, idx + 1)));
  const loaded = [];
  const failed = [];
  const seenSha = new Set();
  for (const r of results) {
    if (r.ok) {
      if (seenSha.has(r.sha1)) continue;
      seenSha.add(r.sha1);
      r.filename = `ref_${loaded.length + 1}.${r.ext}`;
      loaded.push(r);
    } else {
      failed.push(r);
    }
  }
  return { loaded, failed };
}

function shortColorLabel(val) {
  const s = String(val || '').trim().split(/[\s【（(]/)[0];
  return s || String(val || '').trim();
}

function colorOptionsOf(p) {
  if (!p) return [];
  const attrs = Array.isArray(p.productAttributes) ? p.productAttributes : [];
  const skus = Array.isArray(p.productSkus) ? p.productSkus : [];
  let ci = attrs.findIndex((a) => /顏色|颜色|color|colour|色/i.test(a.name || ''));
  if (ci < 0) ci = 0;
  const attr = attrs[ci];
  if (attr && Array.isArray(attr.productAttributeValues) && attr.productAttributeValues.length) {
    return attr.productAttributeValues.map((v) => {
      const matchSkus = skus.filter((s) => (ci === 0 ? s.productAttributeValueId1 : s.productAttributeValueId2) === v.id);
      const inStockSku = matchSkus.find((s) => Number(s.inventory) > 0) || matchSkus[0] || skus[0] || null;
      const stock = matchSkus.reduce((sum, s) => sum + (Number(s.inventory) || 0), 0);
      return {
        id: v.id,
        name: shortColorLabel(v.value),
        rawName: String(v.value || '').trim(),
        image: (inStockSku && inStockSku.productImageUrl) || p.productImageUrl || '',
        skuId: inStockSku ? inStockSku.id : null,
        price: Number(inStockSku && (inStockSku.depletionPrice || inStockSku.appPrice || inStockSku.price)) || Number(p.minPrice) || Number(p.originalPrice) || 0,
        stock
      };
    });
  }
  const seen = new Map();
  for (const s of skus) {
    const label = shortColorLabel(s.attrVal1 || s.name || '默认色');
    if (!seen.has(label)) {
      seen.set(label, {
        id: s.attrValId1 || s.id,
        name: label,
        rawName: s.attrVal1 || s.name || '默认色',
        image: s.productImageUrl || p.productImageUrl || '',
        skuId: s.id,
        price: Number(s.depletionPrice || s.appPrice || s.price) || Number(p.minPrice) || 0,
        stock: Number(s.inventory) || 0
      });
    } else {
      seen.get(label).stock += Number(s.inventory) || 0;
    }
  }
  return Array.from(seen.values());
}

function defaultColorOf(p) {
  const opts = colorOptionsOf(p);
  return opts.find((o) => o.stock > 0) || opts[0] || null;
}

const COLOR_HARMONY = [
  { match: /黑/, prefer: ['白', '灰', '黑', '卡其', '杏', '红', '藍', '蓝', '藏青'] },
  { match: /白/, prefer: ['黑', '藏青', '藍', '蓝', '灰', '卡其', '米', '白'] },
  { match: /灰/, prefer: ['黑', '白', '灰', '藏青', '紅', '红'] },
  { match: /卡其|杏|米|棕|駝|驼|咖/, prefer: ['白', '黑', '卡其', '米', '杏', '棕'] },
  { match: /藍|蓝|藏青|牛仔/, prefer: ['白', '黑', '灰', '卡其'] },
  { match: /紅|红|粉|橘|橙/, prefer: ['白', '黑', '灰'] },
  { match: /綠|绿|軍|军/, prefer: ['黑', '白', '卡其', '米'] }
];

function pickHarmoniousColor(targetProduct, mainColorName) {
  const opts = colorOptionsOf(targetProduct);
  if (!opts.length) return null;
  const inStock = opts.filter((o) => o.stock > 0);
  const pool = inStock.length ? inStock : opts;
  if (!mainColorName) return pool[0];
  const rule = COLOR_HARMONY.find((r) => r.match.test(mainColorName));
  if (rule) {
    for (const pref of rule.prefer) {
      const hit = pool.find((o) => o.name.includes(pref));
      if (hit) return hit;
    }
  }
  return pool[0];
}

function totalStockOf(p) {
  const skus = Array.isArray(p && p.productSkus) ? p.productSkus : [];
  if (!skus.length) return 0;
  return skus.reduce((sum, s) => sum + (Number(s.inventory) || 0), 0);
}

function hasPrefSizeStock(p, sizePref) {
  if (!sizePref || !p) return true;
  const cat = (p.catPath && p.catPath[0]) || '';
  const want = cat === '運動鞋' ? sizePref.shoe : (cat === '服裝' ? sizePref.apparel : null);
  if (!want) return true;
  const skus = Array.isArray(p.productSkus) ? p.productSkus : [];
  const hit = skus.filter((s) => {
    const txt = `${s.name || ''} ${s.attrVal1 || ''} ${s.attrVal2 || ''}`.toUpperCase();
    return txt.includes(String(want).toUpperCase());
  });
  if (!hit.length) return true;
  return hit.some((s) => Number(s.inventory) > 0);
}

function listPriceOf(p) {
  return Math.max(Number(p && p.originalPrice) || 0, Number(p && p.maxPrice) || 0, Number(p && p.minPrice) || 0);
}

function sellPriceOf(p, colorObj) {
  if (colorObj && Number(colorObj.price) > 0) return Number(colorObj.price);
  return Number(p && (p.minPrice || p.maxPrice || p.originalPrice)) || 0;
}

function catOf(p) {
  return (p && p.catPath && p.catPath[0]) || '其他';
}

const NON_WEARABLE_CAT_RE = /家居|家纺|家紡|美妝|美妆|電子|电子|日用|清潔|清洁|洗護|洗护|個護|个护|廚房|厨房|餐具|食品|零食|寵物|宠物|母嬰用品|母婴用品|數碼|数码|家電|家电|文具/i;
const NON_WEARABLE_TITLE_RE = /肥皂|香皂|手工皂|潔面皂|洁面皂|硫磺皂|裸皂|冷製皂|冷制皂|除蟎皂|除螨皂|皂$|洗衣液|洗衣凝珠|洗髮水|洗发水|沐浴露|護髮素|护发素|牙膏|牙刷|紙巾|纸巾|濕巾|湿巾|垃圾袋|拖把|抹布|刷子|清潔劑|清洁剂|洗碗|水杯|保溫杯|保温杯|馬克杯|马克杯|數據線|数据线|充電器|充电器|充電寶|充电宝|耳機|耳机|收納盒|收纳盒|掛鉤|挂钩|擺件|摆件|香薰|精油|面膜|口紅|口红|粉底|防曬霜|防晒霜|乳液|面霜|精華|精华|卸妝|卸妆/i;

function isNonWearableConsumable(p) {
  if (!p) return false;
  const catText = [
    ...(Array.isArray(p.catPath) ? p.catPath : []),
    p.organize || '',
    p.categoryName || '',
    ...(Array.isArray(p.categoryNames) ? p.categoryNames : [])
  ].join(' ');
  const titleText = `${p.title || ''} ${p.originalTitle || ''}`.trim();
  if (/服裝|服装|運動鞋|运动鞋|包袋|鞋|靴|襪|袜|帽|圍巾|围巾|腰帶|腰带|皮帶|皮带|墨鏡|墨镜|眼鏡|眼镜|項鏈|项链|耳環|耳环|手鏈|手链|戒指|手錶|手表|髮夾|发夹|髮圈|发圈|鑰匙扣|钥匙扣/.test(titleText)) {
    return false;
  }
  if (NON_WEARABLE_TITLE_RE.test(titleText)) return true;
  if (NON_WEARABLE_CAT_RE.test(catText) && !/服裝|服装|運動鞋|运动鞋|包袋/.test(catOf(p))) return true;
  return false;
}

function hasEnabledMaleModel(models) {
  return (Array.isArray(models) ? models : []).some((m) => m && m.enabled && m.gender === '男');
}

function detectProductGender(p) {
  if (!p) return 'unisex';
  const catText = [
    ...(Array.isArray(p.catPath) ? p.catPath : []),
    p.organize || '',
    p.categoryName || '',
    ...(Array.isArray(p.categoryNames) ? p.categoryNames : [])
  ].filter(Boolean).join(' ');
  return woniugou.inferGenderLabel({
    catText,
    title: p.title || '',
    originalTitle: p.originalTitle || '',
    keywords: p.keywords || '',
    explicitGender: p.gender
  });
}

function genderLabelZh(g) {
  if (g === 'female') return '女款';
  if (g === 'male') return '男款';
  return '中性通用';
}

function genderOutfitLabelZh(g) {
  if (g === 'female') return '女装搭配';
  if (g === 'male') return '男装搭配';
  return '中性百搭';
}

function genderChar(g) {
  if (g === 'female') return '女';
  if (g === 'male') return '男';
  return '中性';
}

function isGenderCompatible(g1, g2, opts = {}) {
  const allowMale = opts.allowMale !== false;
  if (!allowMale && g1 !== 'male' && g2 === 'male') return false;
  if (!g1 || !g2 || g1 === 'unisex' || g2 === 'unisex') return true;
  return g1 === g2;
}

function isOutfitGenderConsistent(items) {
  let seen = null;
  for (const p of (Array.isArray(items) ? items : [])) {
    if (!p) continue;
    const g = detectProductGender(p);
    if (g === 'unisex') continue;
    if (seen && seen !== g) return false;
    seen = g;
  }
  return true;
}

function resolveOutfitGender(mainProduct, matchProducts) {
  let maleCnt = 0;
  let femaleCnt = 0;
  const mainG = detectProductGender(mainProduct);
  if (mainG === 'male') maleCnt++;
  else if (mainG === 'female') femaleCnt++;
  for (const p of (Array.isArray(matchProducts) ? matchProducts : [])) {
    const g = detectProductGender(p);
    if (g === 'male') maleCnt++;
    else if (g === 'female') femaleCnt++;
  }
  if (femaleCnt > 0 && maleCnt === 0) return 'female';
  if (maleCnt > 0 && femaleCnt === 0) return 'male';
  if (femaleCnt > 0 && maleCnt > 0) {
    if (mainG === 'female' || mainG === 'male') return mainG;
    return femaleCnt >= maleCnt ? 'female' : 'male';
  }
  return 'unisex';
}

function extractJsonFromText(text) {
  const raw = String(text || '').trim();
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : raw;
  try { return JSON.parse(candidate); } catch (e) {}
  const objMatch = candidate.match(/(\{[\s\S]*\}|\[[\s\S]*\])/);
  if (objMatch) {
    try { return JSON.parse(objMatch[1]); } catch (e) {}
  }
  return null;
}

async function callChatScene(cfg, sceneKey, prompt, systemPrompt) {
  const scene = cfg && cfg.scenes && cfg.scenes[sceneKey];
  if (!cfg || !cfg.enabled || !cfg.apiKey || !scene || !scene.enabled) {
    return {
      ok: true,
      mode: 'mock',
      scene: sceneKey,
      model: scene ? scene.model : '',
      message: !cfg || !cfg.enabled
        ? 'AI 中转站未启用'
        : (!scene || !scene.enabled ? '该场景已关闭 AI 调用' : '未配置 API Key')
    };
  }
  const t0 = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), cfg.timeoutMs || 30000);
  try {
    const messages = [];
    if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });
    messages.push({ role: 'user', content: prompt });
    const resp = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: scene.model,
        temperature: scene.temperature != null ? scene.temperature : 0.7,
        messages
      }),
      signal: ctrl.signal
    });
    clearTimeout(timer);
    const latencyMs = Date.now() - t0;
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const msg = (json && json.error && (json.error.message || json.error)) || `HTTP ${resp.status}`;
      return { ok: false, mode: 'live', scene: sceneKey, model: scene.model, latencyMs, error: String(msg) };
    }
    const content = json.choices && json.choices[0] && json.choices[0].message ? json.choices[0].message.content : '';
    return { ok: true, mode: 'live', scene: sceneKey, model: scene.model, latencyMs, content };
  } catch (err) {
    clearTimeout(timer);
    return {
      ok: false,
      mode: 'live',
      scene: sceneKey,
      model: scene.model,
      latencyMs: Date.now() - t0,
      error: err.name === 'AbortError' ? '请求超时' : err.message
    };
  }
}

function isChatImageModel(modelId) {
  return /(?:gemini.*image|nano-banana|gpt-4o-image|chatgpt-4o-image|sora[_-]?image)/i.test(String(modelId || ''));
}

function isJsonRefImageModel(modelId) {
  return /(?:seedream|jimeng|wanx|kolors|doubao.*image)/i.test(String(modelId || ''));
}

async function extractImageFromStandardJson(json, prefix) {
  const candidates = [];
  if (Array.isArray(json && json.data)) candidates.push(...json.data);
  if (Array.isArray(json && json.images)) candidates.push(...json.images);
  if (json && (json.b64_json || json.url || json.image)) candidates.push(json);
  for (const item of candidates) {
    if (!item) continue;
    if (typeof item === 'string' && (/^data:image\//i.test(item) || /^https?:\/\//i.test(item))) {
      return persistGeneratedImageUrl(item, prefix);
    }
    if (item.b64_json) return saveBase64Image(item.b64_json, prefix);
    if (item.url) return persistGeneratedImageUrl(item.url, prefix);
    if (typeof item.image === 'string' && item.image) return persistGeneratedImageUrl(item.image, prefix);
  }
  return '';
}

async function extractImageFromChatJson(json, prefix) {
  const msg = json && json.choices && json.choices[0] && json.choices[0].message;
  if (!msg) return '';

  // 1. OpenRouter / NewAPI Gemini message.images array
  if (Array.isArray(msg.images)) {
    for (const im of msg.images) {
      const u = (im && im.image_url && im.image_url.url) || (im && im.url) || (im && im.b64_json ? `data:image/png;base64,${im.b64_json}` : '') || (typeof im === 'string' ? im : '');
      if (u) {
        const saved = await persistGeneratedImageUrl(u, prefix);
        if (saved) return saved;
      }
    }
  }

  // 2. Multimodal content parts array
  const textParts = [];
  if (Array.isArray(msg.content)) {
    for (const part of msg.content) {
      if (!part) continue;
      if (part.type === 'image_url' && part.image_url && part.image_url.url) {
        const saved = await persistGeneratedImageUrl(part.image_url.url, prefix);
        if (saved) return saved;
      }
      if (part.inline_data && part.inline_data.data) {
        const mime = part.inline_data.mime_type || 'image/png';
        return saveBase64Image(`data:${mime};base64,${part.inline_data.data}`, prefix);
      }
      if (part.b64_json) return saveBase64Image(part.b64_json, prefix);
      if (typeof part.text === 'string') textParts.push(part.text);
    }
  } else if (typeof msg.content === 'string') {
    textParts.push(msg.content);
  }

  const fullText = textParts.join('\n');
  if (!fullText) return '';

  // 3. Inline base64 data URI in markdown or plain text
  const dataUriMatch = fullText.match(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+/);
  if (dataUriMatch) {
    return saveBase64Image(dataUriMatch[0].replace(/\s+/g, ''), prefix);
  }

  // 4. Markdown image URL ![alt](https://...)
  const mdUrlMatch = fullText.match(/!\[[^\]]*\]\((https?:\/\/[^\s)]+)\)/i);
  if (mdUrlMatch && mdUrlMatch[1]) {
    return persistGeneratedImageUrl(mdUrlMatch[1], prefix);
  }

  // 5. Bare image URL
  const bareUrlMatch = fullText.match(/https?:\/\/[^\s"'<>)]+?\.(?:png|jpe?g|webp|gif)(?:\?[^\s"'<>)]*)?/i);
  if (bareUrlMatch && bareUrlMatch[0]) {
    return persistGeneratedImageUrl(bareUrlMatch[0], prefix);
  }

  return '';
}

async function fetchWithTimeout(url, opts, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { ...opts, signal: ctrl.signal });
    clearTimeout(timer);
    return resp;
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

async function sendViaImagesEdits(cfg, model, prompt, loadedRefs, size, prefix, timeoutMs) {
  const attempt = async (fieldName) => {
    const form = new FormData();
    form.append('model', model);
    form.append('prompt', prompt);
    form.append('n', '1');
    if (size) form.append('size', size);
    for (const ref of loadedRefs) {
      form.append(fieldName, new Blob([ref.buffer], { type: ref.mime }), ref.filename);
    }
    const resp = await fetchWithTimeout(`${cfg.baseUrl}/images/edits`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.apiKey}` },
      body: form
    }, timeoutMs);
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const msg = (json && json.error && (json.error.message || json.error)) || `HTTP ${resp.status}`;
      return { ok: false, status: resp.status, error: String(msg) };
    }
    const imageUrl = await extractImageFromStandardJson(json, prefix);
    if (!imageUrl) return { ok: false, status: resp.status, error: 'images/edits 未返回图片数据' };
    return { ok: true, imageUrl, protocol: 'images/edits' };
  };

  const primaryField = loadedRefs.length > 1 ? 'image[]' : 'image';
  const first = await attempt(primaryField);
  if (first.ok) return first;
  // Retry with repeated 'image' field for OneAPI/legacy proxies that reject 'image[]'
  if (primaryField === 'image[]' && (first.status === 400 || first.status === 422)) {
    const retry = await attempt('image');
    if (retry.ok) return retry;
    return retry;
  }
  return first;
}

async function sendViaChatMultimodal(cfg, model, prompt, loadedRefs, prefix, timeoutMs) {
  const content = [{ type: 'text', text: prompt }];
  for (const ref of loadedRefs) {
    content.push({
      type: 'image_url',
      image_url: { url: ref.dataUrl }
    });
  }

  const attempt = async (withModalities) => {
    const body = {
      model,
      messages: [{ role: 'user', content }]
    };
    if (withModalities) body.modalities = ['image', 'text'];
    const resp = await fetchWithTimeout(`${cfg.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }, timeoutMs);
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const msg = (json && json.error && (json.error.message || json.error)) || `HTTP ${resp.status}`;
      return { ok: false, status: resp.status, error: String(msg) };
    }
    const imageUrl = await extractImageFromChatJson(json, prefix);
    if (!imageUrl) {
      return { ok: false, status: resp.status, error: 'chat/completions 返回内容不含图片' };
    }
    return { ok: true, imageUrl, protocol: 'chat/completions' };
  };

  const first = await attempt(true);
  if (first.ok) return first;
  if (first.status === 400 || first.status === 422) {
    const retry = await attempt(false);
    if (retry.ok) return retry;
  }
  return first;
}

async function sendViaGenerationsJson(cfg, model, prompt, loadedRefs, size, prefix, timeoutMs) {
  const payload = { model, prompt, n: 1 };
  if (size) payload.size = size;
  if (loadedRefs && loadedRefs.length === 1) {
    payload.image = loadedRefs[0].dataUrl;
  } else if (loadedRefs && loadedRefs.length > 1) {
    payload.image = loadedRefs.map((r) => r.dataUrl);
  }
  const resp = await fetchWithTimeout(`${cfg.baseUrl}/images/generations`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  }, timeoutMs);
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const msg = (json && json.error && (json.error.message || json.error)) || `HTTP ${resp.status}`;
    return { ok: false, status: resp.status, error: String(msg) };
  }
  const imageUrl = await extractImageFromStandardJson(json, prefix);
  if (!imageUrl) {
    return { ok: false, status: resp.status, error: 'images/generations 未返回图片数据' };
  }
  return { ok: true, imageUrl, protocol: loadedRefs && loadedRefs.length ? 'images/generations(ref)' : 'images/generations' };
}

async function callImageScene(cfg, sceneKey, prompt, prefix = 'ai', options = {}) {
  const scene = cfg && cfg.scenes && cfg.scenes[sceneKey];
  if (!cfg || !cfg.enabled || !cfg.apiKey || !scene || !scene.enabled) {
    return {
      ok: false,
      mode: 'mock',
      scene: sceneKey,
      model: scene ? scene.model : '',
      error: !cfg || !cfg.enabled
        ? 'AI 中转站未启用'
        : (!scene || !scene.enabled ? '生图场景未启用' : '未配置 API Key')
    };
  }
  const t0 = Date.now();
  const timeoutMs = Math.max(60000, Number(cfg.timeoutMs) || 60000);
  const size = options.size || '1024x1024';
  const rawRefSpecs = Array.isArray(options.referenceImages) ? options.referenceImages : [];
  const wantsRefs = rawRefSpecs.length > 0;
  const refMode = String(options.refMode || cfg.refImageMode || 'auto').toLowerCase();

  try {
    let loadedRefs = [];
    let failedRefs = [];
    if (wantsRefs) {
      const refRes = await loadReferenceImages(rawRefSpecs, 6);
      loadedRefs = refRes.loaded;
      failedRefs = refRes.failed;
      if (!loadedRefs.length) {
        const failMsg = failedRefs.map((f) => `${f.label || f.sourceUrl}: ${f.error}`).slice(0, 2).join('；');
        return {
          ok: false,
          mode: 'live',
          scene: sceneKey,
          model: scene.model,
          latencyMs: Date.now() - t0,
          refCount: 0,
          error: `未能加载任何商品参考图，已中止生图以避免与实拍商品不一致（${failMsg || '商品主图地址无效'}）`
        };
      }
    }

    if (loadedRefs.length > 0) {
      let order;
      if (refMode === 'edits') order = ['edits'];
      else if (refMode === 'chat') order = ['chat'];
      else if (refMode === 'generations') order = ['generations'];
      else if (isChatImageModel(scene.model)) order = ['chat', 'edits', 'generations'];
      else if (isJsonRefImageModel(scene.model)) order = ['generations', 'edits', 'chat'];
      else order = ['edits', 'generations', 'chat'];

      const tried = [];
      let lastError = '';
      for (const proto of order) {
        tried.push(proto === 'edits' ? 'images/edits' : (proto === 'chat' ? 'chat/completions' : 'images/generations(ref)'));
        try {
          const res = proto === 'edits'
            ? await sendViaImagesEdits(cfg, scene.model, prompt, loadedRefs, size, prefix, timeoutMs)
            : (proto === 'chat'
              ? await sendViaChatMultimodal(cfg, scene.model, prompt, loadedRefs, prefix, timeoutMs)
              : await sendViaGenerationsJson(cfg, scene.model, prompt, loadedRefs, size, prefix, timeoutMs));
          if (res.ok && res.imageUrl) {
            return {
              ok: true,
              mode: 'live',
              scene: sceneKey,
              model: scene.model,
              latencyMs: Date.now() - t0,
              imageUrl: res.imageUrl,
              protocol: res.protocol,
              refCount: loadedRefs.length,
              failedRefCount: failedRefs.length,
              refLabels: loadedRefs.map((r) => r.label)
            };
          }
          lastError = res.error || '未返回图片';
        } catch (err) {
          lastError = err.name === 'AbortError' ? '生图请求超时' : (err.message || '网络异常');
        }
      }

      return {
        ok: false,
        mode: 'live',
        scene: sceneKey,
        model: scene.model,
        latencyMs: Date.now() - t0,
        refCount: loadedRefs.length,
        triedProtocols: tried,
        error: `携带 ${loadedRefs.length} 张商品参考图生图失败（已尝试 ${tried.join(' → ')}）：${lastError}。请在 AI 中转站配置中选择支持参考图编辑/多模态生图的模型（如 gpt-image-1 / gemini-2.5-flash-image / doubao-seedream-4）`
      };
    }

    // Text-only image generation (used for scenes without product reference images, e.g. img_model_photo or scene test)
    const textOrder = isChatImageModel(scene.model) ? ['chat', 'generations'] : ['generations', 'chat'];
    let lastErr = '';
    for (const proto of textOrder) {
      try {
        const res = proto === 'chat'
          ? await sendViaChatMultimodal(cfg, scene.model, prompt, [], prefix, timeoutMs)
          : await sendViaGenerationsJson(cfg, scene.model, prompt, [], size, prefix, timeoutMs);
        if (res.ok && res.imageUrl) {
          return {
            ok: true,
            mode: 'live',
            scene: sceneKey,
            model: scene.model,
            latencyMs: Date.now() - t0,
            imageUrl: res.imageUrl,
            protocol: res.protocol,
            refCount: 0
          };
        }
        lastErr = res.error || '未返回图片';
      } catch (err) {
        lastErr = err.name === 'AbortError' ? '生图请求超时' : (err.message || '网络异常');
      }
    }
    return {
      ok: false,
      mode: 'live',
      scene: sceneKey,
      model: scene.model,
      latencyMs: Date.now() - t0,
      refCount: 0,
      error: lastErr || '生图失败'
    };
  } catch (err) {
    return {
      ok: false,
      mode: 'live',
      scene: sceneKey,
      model: scene.model,
      latencyMs: Date.now() - t0,
      error: err.name === 'AbortError' ? '生图请求超时' : err.message
    };
  }
}

function resolveLookUrl(outfitLooks, pids) {
  const map = outfitLooks || {};
  const key = pids.slice().sort((a, b) => Number(a) - Number(b)).join('_');
  const exactUrl = map[key];
  if (exactUrl && !isPresetOutfitLookPath(exactUrl)) {
    return { url: exactUrl, key, exact: true };
  }
  return { url: '', key, exact: false };
}

function computeRulePlans({ mainProduct, mainColor, candidates, style, rate, skipSoldOut, matchPrefSize, justSoldOut, sizePref, outfitLooks }) {
  const mainCat = catOf(mainProduct);
  const mainGender = detectProductGender(mainProduct);
  const mc = mainColor || defaultColorOf(mainProduct);
  const mcName = mc ? mc.name : '';

  const genderMatched = candidates.filter((p) => p.id !== mainProduct.id && isGenderCompatible(mainGender, detectProductGender(p)));
  const basePool = genderMatched.length >= 2 ? genderMatched : (genderMatched.length ? genderMatched : candidates.filter((p) => p.id !== mainProduct.id));
  const eligible = basePool.filter((p) => {
    if (skipSoldOut && (justSoldOut.has(Number(p.id)) || totalStockOf(p) <= 0)) return false;
    if (matchPrefSize && !hasPrefSizeStock(p, sizePref)) return false;
    return true;
  });

  const pool = eligible.length >= 2 ? eligible : basePool;
  const byCat = { '服裝': [], '運動鞋': [], '包袋': [], '其他': [] };
  for (const p of pool) {
    const c = catOf(p);
    (byCat[c] || byCat['其他']).push(p);
  }

  // Pick complementary combinations using real SQLite products, pricing, cost, and stock
  const slot1Pool = mainCat === '服裝'
    ? (byCat['服裝'].length >= 2 ? byCat['服裝'] : byCat['服裝'].concat(byCat['包袋'], byCat['運動鞋']))
    : (byCat['服裝'].length ? byCat['服裝'].concat(pool) : pool);
  const slot2Pool = mainCat === '運動鞋'
    ? byCat['包袋'].concat(byCat['服裝'], pool)
    : byCat['運動鞋'].concat(byCat['包袋'], pool);

  const styleLabels = {
    commute: { label: '百搭通勤', kw: /夹克|夾克|T恤|馬甲|马甲|西裝|西装|小白鞋|休閒|休闲|百搭/i },
    street: { label: '运动街头', kw: /飛織|飞织|街頭|街头|潮流|運動|运动|工裝|工装|寬鬆|宽松/i },
    outdoor: { label: '户外机能', kw: /戶外|户外|工裝|工装|防水|耐磨|馬甲|马甲|徒步|登山/i },
    margin: { label: '高毛利优先', kw: /.*/ }
  };
  const activeStyle = styleLabels[style] || styleLabels.commute;

  const combos = [];
  const seenKey = new Set();
  for (const p1 of slot1Pool) {
    for (const p2 of slot2Pool) {
      if (p1.id === p2.id) continue;
      if (!isOutfitGenderConsistent([mainProduct, p1, p2])) continue;
      const key = [mainProduct.id, p1.id, p2.id].sort((a, b) => a - b).join('_');
      if (seenKey.has(key)) continue;
      seenKey.add(key);

      const c1 = pickHarmoniousColor(p1, mcName) || defaultColorOf(p1);
      const c2 = pickHarmoniousColor(p2, mcName) || defaultColorOf(p2);
      const listTotal = Math.round(sellPriceOf(mainProduct, mc) + sellPriceOf(p1, c1) + sellPriceOf(p2, c2));
      const costTotal = Math.round((Number(mainProduct.costTwd) || 0) + (Number(p1.costTwd) || 0) + (Number(p2.costTwd) || 0));
      const bundlePrice = Math.round((listTotal * rate) / 10) * 10;
      const saving = Math.max(0, listTotal - bundlePrice);
      const marginPct = bundlePrice > 0 ? ((bundlePrice - costTotal) / bundlePrice) * 100 : 0;

      const textAll = `${mainProduct.title} ${p1.title} ${p2.title} ${p1.catPath.join(' ')} ${p2.catPath.join(' ')}`;
      let score = 74;
      const cat1 = catOf(p1);
      const cat2 = catOf(p2);
      if (cat1 !== cat2) score += 6;
      if (cat1 !== mainCat || cat2 !== mainCat) score += 4;
      if (cat1 === '服裝' && (cat2 === '運動鞋' || cat2 === '包袋')) score += 4;
      if (mainGender !== 'unisex') {
        if (detectProductGender(p1) === mainGender) score += 3;
        if (detectProductGender(p2) === mainGender) score += 3;
      }
      if (activeStyle.kw.test(textAll)) score += 8;
      if (totalStockOf(p1) > 20 && totalStockOf(p2) > 20) score += 3;
      if (style === 'margin') {
        score = Math.min(99, Math.round(58 + marginPct * 0.78));
      } else {
        score = Math.min(98, Math.round(score + Math.min(5, Math.max(0, marginPct - 25) * 0.15)));
      }

      const outfitGender = resolveOutfitGender(mainProduct, [p1, p2]);
      const look = resolveLookUrl(outfitLooks, [mainProduct.id, p1.id, p2.id]);
      const colorPair = [mc && mc.name, c1 && c1.name, c2 && c2.name].filter(Boolean).join(' + ');
      combos.push({
        id: `${mainProduct.id}_${mc ? mc.id + '_' : ''}${p1.id}_${p2.id}`,
        name: `${mcName ? mcName + ' · ' : ''}${p1.title.slice(0, 6)}×${p2.title.slice(0, 6)}套装`,
        score,
        tags: [genderOutfitLabelZh(outfitGender), activeStyle.label, catOf(p1) !== catOf(p2) ? '跨品类互补' : '同系叠穿'].slice(0, 3),
        reason: `后端按${genderOutfitLabelZh(outfitGender)}、真实库存与成本计算：配色「${colorPair || '默认'}」，毛利率 ${marginPct.toFixed(1)}%，套装省 NT$${saving}。`,
        outfitGender,
        mainPid: mainProduct.id,
        mainColor: mc,
        outerPid: p1.id,
        outerColor: c1,
        shoePid: p2.id,
        shoeColor: c2,
        matchPids: [p1.id, p2.id],
        listTotal,
        costTotal,
        bundlePrice,
        saving,
        marginPct,
        lookUrl: look.url,
        lookKey: look.key,
        aiMode: 'rule'
      });
    }
  }

  combos.sort((a, b) => b.score - a.score);
  return combos.slice(0, 3);
}

function sanitizeOutfitName(name, outfitGender, allowMale) {
  let s = String(name || '').trim();
  if (!s) return '';
  if (outfitGender === 'female' || !allowMale) {
    s = s.replace(/男士|男装|男裝|型男|男款/g, '女士');
  }
  return s.slice(0, 40);
}

async function recommendPlans({ aiConfig, mainProduct, mainColor, allProducts, models, bundleCfg, style, rate, skipSoldOut, matchPrefSize }) {
  const justSoldOut = new Set((bundleCfg && Array.isArray(bundleCfg.justSoldOut) ? bundleCfg.justSoldOut : []).map(Number));
  const sizePref = bundleCfg && bundleCfg.user && bundleCfg.user.sizePref;
  const outfitLooks = (bundleCfg && bundleCfg.outfitLooks) || {};
  const effectiveRate = Number(rate) || (bundleCfg && bundleCfg.bundle && Number(bundleCfg.bundle.rate)) || 0.8;
  const mc = mainColor || defaultColorOf(mainProduct);
  const mainGender = detectProductGender(mainProduct);
  const allowMale = Array.isArray(models) && models.length ? hasEnabledMaleModel(models) : false;
  const mainWearable = !isNonWearableConsumable(mainProduct);

  const genderCompatibleAll = allProducts.filter((p) => (
    p.id !== mainProduct.id && isGenderCompatible(mainGender, detectProductGender(p), { allowMale })
  ));
  const wearableCompatible = mainWearable
    ? genderCompatibleAll.filter((p) => !isNonWearableConsumable(p))
    : genderCompatibleAll;
  const baseCompatible = wearableCompatible.length >= 2 ? wearableCompatible : genderCompatibleAll;

  const candidates = baseCompatible.filter((p) => {
    if (p.status != null && Number(p.status) !== 10 && Number(p.status) !== 1) return false;
    if (skipSoldOut && (justSoldOut.has(Number(p.id)) || totalStockOf(p) <= 0)) return false;
    if (matchPrefSize && !hasPrefSizeStock(p, sizePref)) return false;
    return true;
  });

  const effectiveCandidates = candidates.length >= 2
    ? candidates
    : (baseCompatible.length >= 2 ? baseCompatible : (genderCompatibleAll.length >= 2 ? genderCompatibleAll : allProducts.filter((p) => p.id !== mainProduct.id)));

  const rulePlans = computeRulePlans({
    mainProduct,
    mainColor: mc,
    candidates: effectiveCandidates,
    style,
    rate: effectiveRate,
    skipSoldOut,
    matchPrefSize,
    justSoldOut,
    sizePref,
    outfitLooks
  });

  if (!aiConfig || !aiConfig.enabled || !aiConfig.apiKey || !aiConfig.scenes.create_plan.enabled) {
    return {
      ok: true,
      mode: 'rule',
      notice: !aiConfig || !aiConfig.enabled
        ? 'AI 中转站未启用，当前由后端规则引擎基于男女装匹配、真实库存、SKU 颜色与成本计算生成'
        : (!aiConfig.scenes.create_plan.enabled ? '新建套装 AI 场景已关闭，当前由后端规则引擎计算生成' : '未配置 API Key，当前由后端规则引擎计算生成'),
      plans: rulePlans
    };
  }

  const catalogLines = effectiveCandidates
    .slice(0, 40)
    .map((p) => {
      const colors = colorOptionsOf(p).slice(0, 6).map((c) => `${c.name}(库存${c.stock})`).join('/');
      return `- ID:${p.id} | 性别:${genderLabelZh(detectProductGender(p))} | 品类:${catOf(p)}/${(p.catPath || [])[2] || ''} | 标题:${p.title} | 售价:${sellPriceOf(p)} | 成本:${p.costTwd || 0} | 颜色:[${colors}]`;
    }).join('\n');

  const genderPromptRule = allowMale
    ? '性别约束（必须严格遵守）：严禁混搭男装/男款与女装/女款！男款主商品只能搭配男款或中性通用单品，女款主商品只能搭配女款或中性通用单品；中性通用主商品所选搭配单品之间也不得同时包含男款与女款。'
    : '性别约束（必须严格遵守）：本店当前以女装为主营（模特库仅配置女模），严禁混入男款单品，也严禁将方案命名为「男士/男装/型男」套装！女款与中性单品应统一按女装/百搭穿搭风格搭配与命名。';

  const wearableRule = mainWearable
    ? '穿戴协调约束：主商品为服装/鞋袜/包袋/配饰类穿戴单品，优先搭配同类或互补的穿戴时尚单品，避免把香皂、洗护清洁、厨具等非穿戴日用消耗品混入穿搭套装。'
    : '';

  const prompt = [
    `主商品：ID:${mainProduct.id}，性别:${genderLabelZh(mainGender)}，标题:${mainProduct.title}，主选颜色:${mc ? mc.name : '默认'}，品类:${catOf(mainProduct)}`,
    `风格目标：${style}，折扣率：${effectiveRate}，跳过售完：${skipSoldOut ? '是' : '否'}，匹配老客尺码：${matchPrefSize ? JSON.stringify(sizePref || {}) : '否'}`,
    genderPromptRule,
    wearableRule,
    `可选商品池：\n${catalogLines}`,
    '请从可选商品池中选择 2 件不同的互补商品，组成 3 套推荐套装方案。严格只输出 JSON 数组，不要输出任何额外解释：',
    '[{"name":"方案名","matchPids":[商品ID1,商品ID2],"matchColors":["颜色1","颜色2"],"tags":["标签1","标签2"],"score":95,"reason":"简短搭配理由"}]'
  ].filter(Boolean).join('\n\n');

  const res = await callChatScene(aiConfig, 'create_plan', prompt, '你是电商服装穿搭顾问，只返回合法 JSON 数组，只能使用给定商品池中的真实 ID，严禁男装女装混搭。');
  if (!res.ok || res.mode !== 'live') {
    return {
      ok: true,
      mode: 'rule',
      notice: `AI 调用失败（${res.error || res.message}），已降级为后端规则引擎计算`,
      plans: rulePlans
    };
  }

  const parsed = extractJsonFromText(res.content);
  const byId = new Map(allProducts.map((p) => [Number(p.id), p]));
  const plans = [];
  if (Array.isArray(parsed)) {
    for (const item of parsed) {
      const mIds = Array.isArray(item.matchPids)
        ? item.matchPids.map(Number).filter((id) => id !== mainProduct.id && byId.has(id) && isGenderCompatible(mainGender, detectProductGender(byId.get(id)), { allowMale }))
        : [];
      const uniq = [...new Set(mIds)].slice(0, 2);
      if (uniq.length < 2) continue;
      const p1 = byId.get(uniq[0]);
      const p2 = byId.get(uniq[1]);
      if (!isOutfitGenderConsistent([mainProduct, p1, p2])) continue;
      const cNames = Array.isArray(item.matchColors) ? item.matchColors : [];
      const c1 = (cNames[0] && colorOptionsOf(p1).find((o) => o.name.includes(cNames[0]))) || pickHarmoniousColor(p1, mc && mc.name) || defaultColorOf(p1);
      const c2 = (cNames[1] && colorOptionsOf(p2).find((o) => o.name.includes(cNames[1]))) || pickHarmoniousColor(p2, mc && mc.name) || defaultColorOf(p2);

      const listTotal = Math.round(sellPriceOf(mainProduct, mc) + sellPriceOf(p1, c1) + sellPriceOf(p2, c2));
      const costTotal = Math.round((Number(mainProduct.costTwd) || 0) + (Number(p1.costTwd) || 0) + (Number(p2.costTwd) || 0));
      const bundlePrice = Math.round((listTotal * effectiveRate) / 10) * 10;
      const saving = Math.max(0, listTotal - bundlePrice);
      const marginPct = bundlePrice > 0 ? ((bundlePrice - costTotal) / bundlePrice) * 100 : 0;
      const outfitGender = resolveOutfitGender(mainProduct, [p1, p2]);
      const look = resolveLookUrl(outfitLooks, [mainProduct.id, p1.id, p2.id]);
      plans.push({
        id: `${mainProduct.id}_${mc ? mc.id + '_' : ''}${p1.id}_${p2.id}`,
        name: sanitizeOutfitName(item.name || `${mc ? mc.name + ' · ' : ''}${p1.title.slice(0, 6)}套装`, outfitGender, allowMale),
        score: Math.max(60, Math.min(99, Number(item.score) || 90)),
        tags: Array.isArray(item.tags) && item.tags.length ? item.tags.slice(0, 3).map(String) : [genderOutfitLabelZh(outfitGender), 'AI 推荐'],
        reason: String(item.reason || 'AI 根据性别、品类与配色协调度推荐'),
        outfitGender,
        mainPid: mainProduct.id,
        mainColor: mc,
        outerPid: p1.id,
        outerColor: c1,
        shoePid: p2.id,
        shoeColor: c2,
        matchPids: [p1.id, p2.id],
        listTotal,
        costTotal,
        bundlePrice,
        saving,
        marginPct,
        lookUrl: look.url,
        lookKey: look.key,
        aiMode: 'live',
        model: res.model
      });
    }
  }

  if (!plans.length) {
    return {
      ok: true,
      mode: 'rule',
      notice: `AI 返回内容无法匹配性别一致的真实商品 ID（${res.model}），已降级为后端规则引擎计算`,
      plans: rulePlans
    };
  }

  return {
    ok: true,
    mode: 'live',
    model: res.model,
    latencyMs: res.latencyMs,
    plans: plans.slice(0, 3)
  };
}

function pickModelForProduct(models, mainProduct, matchProducts = []) {
  const allModels = Array.isArray(models) ? models : [];
  const enabledModels = allModels.filter((m) => m && m.enabled);
  const outfitGender = resolveOutfitGender(mainProduct, matchProducts);

  if (outfitGender === 'female') {
    const hitEnabled = enabledModels.find((m) => m.gender === '女');
    if (hitEnabled) return hitEnabled;
    const hitAny = allModels.find((m) => m && m.gender === '女');
    if (hitAny) return hitAny;
    const neutral = enabledModels.find((m) => m.gender === '中性') || allModels.find((m) => m && m.gender === '中性');
    if (neutral) return { ...neutral, gender: '女' };
    return { code: '', name: '女装默认模特', region: '台湾', gender: '女', ageGroup: '25-34岁', bodyType: '标准修身', photo: '' };
  }
  if (outfitGender === 'male') {
    // 严格遵守模特库配置：仅当模特库中明确启用了男模时才使用男模，绝不凭空编造男模
    const hitEnabled = enabledModels.find((m) => m.gender === '男');
    if (hitEnabled) return hitEnabled;
    const fallbackFemale = enabledModels.find((m) => m.gender === '女') || allModels.find((m) => m && m.gender === '女');
    if (fallbackFemale) return fallbackFemale;
    const neutral = enabledModels.find((m) => m.gender === '中性') || allModels.find((m) => m && m.gender === '中性');
    if (neutral) return { ...neutral, gender: '女' };
    return { code: '', name: '女装默认模特', region: '台湾', gender: '女', ageGroup: '25-34岁', bodyType: '标准修身', photo: '' };
  }

  // Unisex outfit: always prefer enabled female model (store catalog is womenswear-first)
  const femaleHit = enabledModels.find((m) => m.gender === '女');
  if (femaleHit) return femaleHit;
  const anyFemale = allModels.find((m) => m && m.gender === '女');
  if (anyFemale) return anyFemale;
  const neutralHit = enabledModels.find((m) => m.gender === '中性');
  if (neutralHit) return { ...neutralHit, gender: '女' };
  return { code: '', name: '女装默认模特', region: '台湾', gender: '女', ageGroup: '25-34岁', bodyType: '标准修身', photo: '' };
}

async function generateModelProfile({ aiConfig, input, existingModels }) {
  const region = String(input.region || '台湾');
  const gender = String(input.gender || '女');
  const ageGroup = String(input.ageGroup || '25-34岁');
  const occupation = String(input.occupation || '金融/白领');
  const heightRange = String(input.heightRange || (gender === '女' ? '163-169cm (标准女)' : '177-183cm (高大)'));
  const bodyType = String(input.bodyType || (gender === '女' ? '纤瘦高挑' : '标准修身'));
  const wantPhoto = Boolean(input.generatePhoto !== false);

  const fallback = {
    name: `${region === '台湾' ? '台北' : region === '日本' ? '东京' : region === '韩国' ? '首尔' : region === '欧美' ? '纽约' : region}${occupation.split('/')[0]}${gender}模 · ${gender === '女' ? ['Vivian', 'Chloe', 'Claire', 'Yuna', 'Sophie', 'Iris'][crypto.randomInt(6)] : ['Ethan', 'Lucas', 'Kevin', 'Ren', 'Ryan', 'Noah'][crypto.randomInt(6)]}`,
    heightRange,
    bodyType,
    height: gender === '女' ? 165 + crypto.randomInt(5) : 176 + crypto.randomInt(7),
    weight: gender === '女' ? 48 + crypto.randomInt(7) : 68 + crypto.randomInt(8),
    size: gender === '女' ? 'M / 37' : 'L / 42',
    tier: occupation === '学生/校园' ? '潮流新客 · 偏好大促套装' : (gender === '女' ? '年轻白领 · 复购主力' : '高频老客 · 中高客单'),
    interests: occupation === '户外运动从业者' ? ['露营徒步', '摄影旅行'] : (occupation === '学生/校园' ? ['街头潮流', '城市骑行'] : (gender === '女' ? ['健身瑜伽', '咖啡探店'] : ['城市骑行', '差旅出行'])),
    styles: occupation === '户外运动从业者' ? ['户外机能', '运动街头'] : (occupation === '学生/校园' ? ['运动街头', '轻运动'] : ['百搭通勤', '商务休闲']),
    seasons: ['春', '秋'],
    photo: ''
  };

  let mode = 'rule';
  let notices = [];
  let profile = { ...fallback };
  let personaModel = '';
  let photoModel = '';

  if (aiConfig && aiConfig.enabled && aiConfig.apiKey && aiConfig.scenes.model_persona.enabled) {
    const prompt = [
      `请为运动休闲电商生成 1 个符合以下条件的虚拟穿搭模特档案：`,
      `地区：${region}，性别：${gender}，年龄段：${ageGroup}，职业：${occupation}，身高范围：${heightRange}，体型：${bodyType}。`,
      '严格只输出 JSON 对象：',
      '{"name":"昵称含地区风格","height":168,"weight":52,"size":"M / 37","heightRange":"163-169cm (标准女)","bodyType":"纤瘦高挑","tier":"客群标签","interests":["兴趣1","兴趣2"],"styles":["风格1","风格2"],"seasons":["春","秋"],"photoPrompt":"English photorealistic portrait prompt for full body studio fashion lookbook"}'
    ].join('\n');
    const res = await callChatScene(aiConfig, 'model_persona', prompt, '你是电商品牌视觉策划，只输出合法 JSON 对象。');
    if (res.ok && res.mode === 'live') {
      const parsed = extractJsonFromText(res.content);
      if (parsed && parsed.name) {
        mode = 'live';
        personaModel = res.model;
        profile = {
          ...profile,
          name: String(parsed.name).slice(0, 40),
          height: Number(parsed.height) || profile.height,
          weight: Number(parsed.weight) || profile.weight,
          size: String(parsed.size || profile.size),
          heightRange: String(parsed.heightRange || profile.heightRange),
          bodyType: String(parsed.bodyType || profile.bodyType),
          tier: String(parsed.tier || profile.tier),
          interests: Array.isArray(parsed.interests) && parsed.interests.length ? parsed.interests.slice(0, 4).map(String) : profile.interests,
          styles: Array.isArray(parsed.styles) && parsed.styles.length ? parsed.styles.slice(0, 4).map(String) : profile.styles,
          seasons: Array.isArray(parsed.seasons) && parsed.seasons.length ? parsed.seasons.slice(0, 4).map(String) : profile.seasons
        };
        if (wantPhoto && aiConfig.scenes.img_model_photo && aiConfig.scenes.img_model_photo.enabled) {
          const imgPrompt = parsed.photoPrompt || `Photorealistic e-commerce fashion lookbook portrait, ${region} ${gender === '女' ? 'female' : 'male'} model, age ${ageGroup}, ${bodyType}, wearing minimalist athletic casual outfit, clean light gray studio background`;
          const imgRes = await callImageScene(aiConfig, 'img_model_photo', imgPrompt, 'model');
          if (imgRes.ok && imgRes.imageUrl) {
            profile.photo = imgRes.imageUrl;
            photoModel = imgRes.model;
          } else {
            notices.push(`头像生图未成功：${imgRes.error || '未知错误'}`);
          }
        }
      } else {
        notices.push('AI 人设返回格式无法解析，已使用规则参数');
      }
    } else {
      notices.push(`AI 人设调用失败：${res.error || res.message}`);
    }
  } else {
    notices.push('AI 中转站未启用或未填写 API Key，已按人口统计规则生成基础档案（未生成 AI 照片）');
  }

  return {
    ok: true,
    mode,
    personaModel,
    photoModel,
    notice: notices.join('；'),
    profile
  };
}

const MAX_TOTAL_BATCH_PAIRS = 30;

function outfitSetKey(mainPid, matchPids) {
  return [Number(mainPid)].concat(matchPids.map(Number)).sort((a, b) => a - b).join('_');
}

function buildFullOutfitKey(mainPid, mainColor, matchPids, matchColors) {
  const parts = [{ pid: Number(mainPid), c: mainColor ? (mainColor.id || mainColor.name || '') : '' }];
  matchPids.forEach((id) => {
    const c = matchColors && matchColors[id];
    parts.push({ pid: Number(id), c: c ? (c.id || c.name || '') : '' });
  });
  return parts.sort((a, b) => a.pid - b.pid).map((x) => `${x.pid}:${x.c}`).join(',');
}

function colorHarmonyScore(mainColorName, matchColorName) {
  if (!mainColorName || !matchColorName) return 0;
  const rule = COLOR_HARMONY.find((r) => r.match.test(mainColorName));
  if (!rule) return 0;
  const idx = rule.prefer.findIndex((pref) => matchColorName.includes(pref));
  if (idx < 0) return 0;
  return Math.max(4, 14 - idx);
}

function scoreOutfitCandidate(mp, mainColor, matchPids, matchColors, byId, targetHasApparel) {
  const items = [mp].concat(matchPids.map((id) => byId.get(id)).filter(Boolean));
  if (!isOutfitGenderConsistent(items)) return -999;
  const cats = new Set(items.map((p) => catOf(p)));
  let score = 0;

  // Cross-category coordination carries the highest weight
  if (cats.size >= 4) score += 72;
  else if (cats.size === 3) score += 60;
  else if (cats.size === 2) score += 32;

  // Reward coherent gendered styling (e.g. menswear + men's shoes, womenswear + women's bag)
  const mainG = detectProductGender(mp);
  if (mainG !== 'unisex') {
    for (const mpid of matchPids) {
      const pObj = byId.get(mpid);
      if (pObj && detectProductGender(pObj) === mainG) score += 6;
    }
  }

  // Penalize mixing non-wearable household/personal-care consumables (e.g. soap) into wearable fashion outfits
  const mainWearable = !isNonWearableConsumable(mp);
  if (mainWearable) {
    for (const mpid of matchPids) {
      const pObj = byId.get(mpid);
      if (pObj && isNonWearableConsumable(pObj)) score -= 80;
    }
  }

  // Prefer apparel as the hero piece when present in the target scope
  const mainCat = catOf(mp);
  if (/服裝|服装|衣/.test(mainCat)) score += 12;
  else if (targetHasApparel && /包|袋/.test(mainCat)) score -= 4;

  // Color harmony between hero and matched items
  const mcName = mainColor ? mainColor.name : '';
  let allInStock = totalStockOf(mp) > 0;
  let totalPrice = sellPriceOf(mp);
  let stockSum = totalStockOf(mp);
  for (const mpid of matchPids) {
    const pObj = byId.get(mpid);
    if (!pObj) continue;
    const st = totalStockOf(pObj);
    if (st <= 0) allInStock = false;
    stockSum += st;
    totalPrice += sellPriceOf(pObj);
    const cObj = matchColors && matchColors[mpid];
    score += colorHarmonyScore(mcName, cObj ? cObj.name : '');
    if (cObj && cObj.stock > 0) score += 3;
  }
  if (mainColor && mainColor.stock > 0) score += 3;

  // Stock readiness & bundle price completeness
  score += allInStock ? 15 : -30;
  score += Math.min(10, Math.floor(Math.log10(Math.max(10, stockSum)) * 3));
  if (totalPrice >= 800) score += 6;
  if (matchPids.length >= 2) score += 8;

  return score;
}

function buildCandidateMatchCombos(candidateIds, mainCat, byId, limit = 24, mainProduct = null, matchCount = 2) {
  const k = Math.max(1, Math.min(4, Math.floor(Number(matchCount) || 2)));
  const mainGender = mainProduct ? detectProductGender(mainProduct) : 'unisex';
  const genderPool = candidateIds.filter((id) => isGenderCompatible(mainGender, detectProductGender(byId.get(id))));
  if (genderPool.length < k) return [];

  // Order pool by category diversity (non-main categories interleaved first) and in-stock priority
  const byCat = new Map();
  for (const id of genderPool) {
    const c = catOf(byId.get(id)) || '其他';
    if (!byCat.has(c)) byCat.set(c, []);
    byCat.get(c).push(id);
  }
  for (const arr of byCat.values()) {
    arr.sort((a, b) => totalStockOf(byId.get(b)) - totalStockOf(byId.get(a)));
  }
  const diffCats = [...byCat.keys()].filter((c) => c !== mainCat);
  const diffCat = [];
  let round = 0;
  let added = true;
  while (added) {
    added = false;
    for (const c of diffCats) {
      const list = byCat.get(c);
      if (round < list.length) {
        diffCat.push(list[round]);
        added = true;
      }
    }
    round++;
  }
  const sameCat = byCat.get(mainCat) || [];
  const ordered = diffCat.concat(sameCat).slice(0, 24);

  const combos = [];
  const seen = new Set();
  const pushCombo = (arr) => {
    if (arr.length !== k || combos.length >= limit) return;
    const outfitItems = (mainProduct ? [mainProduct] : []).concat(arr.map((id) => byId.get(id)).filter(Boolean));
    if (!isOutfitGenderConsistent(outfitItems)) return;
    const key = arr.slice().sort((a, b) => a - b).join('_');
    if (seen.has(key)) return;
    seen.add(key);
    combos.push(arr.slice());
  };

  function genCombos(pool, startIdx, chosen, requireDistinctCats, requireHasDiffCat) {
    if (combos.length >= limit) return;
    if (chosen.length === k) {
      if (requireHasDiffCat && !chosen.some((id) => catOf(byId.get(id)) !== mainCat)) return;
      pushCombo(chosen);
      return;
    }
    const need = k - chosen.length;
    for (let i = startIdx; i <= pool.length - need && combos.length < limit; i++) {
      const cid = pool[i];
      if (requireDistinctCats) {
        const c = catOf(byId.get(cid));
        if (chosen.some((x) => catOf(byId.get(x)) === c)) continue;
      }
      chosen.push(cid);
      genCombos(pool, i + 1, chosen, requireDistinctCats, requireHasDiffCat);
      chosen.pop();
    }
  }

  // Pass 1: all chosen items from distinct non-main categories
  if (diffCat.length >= k) genCombos(diffCat.slice(0, 20), 0, [], true, true);
  // Pass 2: all chosen items from distinct categories (may include mainCat)
  if (combos.length < limit) genCombos(ordered, 0, [], true, true);
  // Pass 3: at least one item from a different category than mainCat
  if (combos.length < limit && diffCat.length > 0) genCombos(ordered, 0, [], false, true);
  // Pass 4: any gender-consistent k-item combo from the pool
  if (combos.length < limit) genCombos(ordered, 0, [], false, false);

  return combos;
}

function pickMatchColorsForCombo(matchPids, mainColor, byId, offset) {
  const out = {};
  matchPids.forEach((mpid, idx) => {
    const pObj = byId.get(mpid);
    if (!offset) {
      out[mpid] = pickHarmoniousColor(pObj, mainColor && mainColor.name) || defaultColorOf(pObj);
      return;
    }
    const opts = colorOptionsOf(pObj);
    const inStock = opts.filter((o) => o.stock > 0);
    const pool = inStock.length ? inStock : opts;
    if (!pool.length) {
      out[mpid] = null;
      return;
    }
    const base = pickHarmoniousColor(pObj, mainColor && mainColor.name) || pool[0];
    const baseIdx = Math.max(0, pool.findIndex((o) => o.id === base.id && o.name === base.name));
    out[mpid] = pool[(baseIdx + offset + idx) % pool.length];
  });
  return out;
}

function buildBestScoredCandidates({ targets, candidateIdsFor, byId, matchCount = 2 }) {
  const targetHasApparel = targets.some((p) => /服裝|服装|衣/.test(catOf(p)));
  const baseCandidates = [];
  const colorVariantCandidates = [];

  for (const mp of targets) {
    const mainPid = Number(mp.id);
    const cat = catOf(mp);
    const candidateIds = candidateIdsFor(mainPid);
    if (!candidateIds.length) continue;

    const allMainColors = colorOptionsOf(mp);
    const inStockMainColors = allMainColors.filter((o) => o.stock > 0);
    const mainColorPool = inStockMainColors.length ? inStockMainColors : (allMainColors.length ? allMainColors : [null]);
    const combos = buildCandidateMatchCombos(candidateIds, cat, byId, 24, mp, matchCount);
    const primaryColor = mainColorPool[0];

    for (const combo of combos) {
      const matchColors = pickMatchColorsForCombo(combo, primaryColor, byId, 0);
      const baseScore = scoreOutfitCandidate(mp, primaryColor, combo, matchColors, byId, targetHasApparel);
      baseCandidates.push({
        mainPid,
        mp,
        mainColor: primaryColor,
        matchPids: combo.slice(),
        matchColors,
        baseScore,
        setKey: outfitSetKey(mainPid, combo),
        fullKey: buildFullOutfitKey(mainPid, primaryColor, combo, matchColors)
      });

      // Prepare secondary color variants only if unique unordered item sets cannot fill totalCount
      for (let cIdx = 1; cIdx < Math.min(4, mainColorPool.length); cIdx++) {
        const altMc = mainColorPool[cIdx];
        const altMatchColors = pickMatchColorsForCombo(combo, altMc, byId, cIdx);
        colorVariantCandidates.push({
          mainPid,
          mp,
          mainColor: altMc,
          matchPids: combo.slice(),
          matchColors: altMatchColors,
          baseScore: scoreOutfitCandidate(mp, altMc, combo, altMatchColors, byId, targetHasApparel) - 2,
          setKey: outfitSetKey(mainPid, combo),
          fullKey: buildFullOutfitKey(mainPid, altMc, combo, altMatchColors)
        });
      }
    }
  }

  return { baseCandidates, colorVariantCandidates };
}

function selectBestOutfits(baseCandidates, colorVariantCandidates, neededCount, usedSetKeys, usedFullKeys, initialMainUsed = {}, initialItemUsed = {}) {
  const picked = [];
  const mainUsed = { ...initialMainUsed };
  const itemUsed = { ...initialItemUsed };

  function pickFromPool(pool, enforceUniqueSet) {
    while (picked.length < neededCount) {
      let best = null;
      let bestScore = -Infinity;
      for (const cand of pool) {
        if (usedFullKeys.has(cand.fullKey)) continue;
        if (enforceUniqueSet && usedSetKeys.has(cand.setKey)) continue;
        const mPenalty = (mainUsed[cand.mainPid] || 0) * 26;
        const iPenalty = cand.matchPids.reduce((sum, id) => sum + (itemUsed[id] || 0) * 9, 0);
        const effScore = cand.baseScore - mPenalty - iPenalty;
        if (effScore > bestScore) {
          bestScore = effScore;
          best = cand;
        }
      }
      if (!best) break;
      picked.push({ ...best, score: bestScore });
      usedSetKeys.add(best.setKey);
      usedFullKeys.add(best.fullKey);
      mainUsed[best.mainPid] = (mainUsed[best.mainPid] || 0) + 1;
      best.matchPids.forEach((id) => { itemUsed[id] = (itemUsed[id] || 0) + 1; });
    }
  }

  // Pass 1: strictly distinct unordered product sets across the scope
  pickFromPool(baseCandidates, true);
  // Pass 2: if pool is small, allow color variants of existing product sets (deduped by fullKey)
  if (picked.length < neededCount) pickFromPool(colorVariantCandidates, false);
  if (picked.length < neededCount) pickFromPool(baseCandidates, false);

  return picked;
}

function collectOutfitReferenceImages(mainProduct, mainColor, matchProducts, matchColors) {
  const entries = [];
  const list = [
    { role: 'Main Product', roleZh: '主商品', product: mainProduct, color: mainColor }
  ];
  (Array.isArray(matchProducts) ? matchProducts : []).forEach((p, idx) => {
    if (!p) return;
    list.push({
      role: `Matching Item ${idx + 1}`,
      roleZh: `搭配单品 ${idx + 1}`,
      product: p,
      color: (matchColors && matchColors[p.id]) || defaultColorOf(p)
    });
  });

  for (const item of list) {
    if (!item.product) continue;
    const url = resolveProductRefImageUrl(item.product, item.color);
    const colorName = item.color && item.color.name ? item.color.name : '';
    const cat = catOf(item.product);
    const label = `${item.roleZh} #${item.product.id} (${cat}${colorName ? ' · ' + colorName : ''}) ${item.product.title}`;
    const enLabel = `${item.role} [${cat}${colorName ? ', ' + colorName : ''}]: ${item.product.title}`;
    if (url) {
      entries.push({ url, label, enLabel, pid: item.product.id });
    }
  }
  return entries;
}

function buildFlatlayReferencePrompt(productRefs) {
  const refLines = productRefs
    .map((r, i) => `- Reference Image ${i + 1}: ${r.enLabel}`)
    .join('\n');
  return [
    'Create a clean, photorealistic e-commerce flatlay outfit photograph on a pure white studio background using ONLY the exact products shown in the uploaded reference images:',
    refLines,
    'STRICT PRODUCT FIDELITY RULES:',
    '1. Reproduce every single item from Reference Images 1..' + productRefs.length + ' with 100% visual consistency — preserve each item\'s exact silhouette, garment cut, color tone, print/pattern, logos, zippers, buttons, pockets, shoe upper/sole structure, and bag hardware.',
    '2. Do NOT substitute, redesign, recolor, or hallucinate different garments, shoes, or accessories.',
    '3. Arrange all reference items neatly together as a cohesive styled flatlay outfit set with balanced composition, soft natural studio lighting, crisp shadows, no human body, no text, no watermark.'
  ].join('\n');
}

function buildModelLookReferencePrompt(productRefs, modelProfile, hasModelPortraitRef, outfitGender = 'unisex') {
  const refLines = productRefs
    .map((r, i) => `- Reference Image ${i + 1}: ${r.enLabel}`)
    .join('\n');
  // 优先遵循已选定模特档案的性别（当店铺模特库仅启用女模时，杜绝生图模型误出男模）；仅当明确选用男模或男装且未指定女模时才用男模；中性/未指定默认女模
  let effectiveGender = 'female';
  if (modelProfile && modelProfile.gender === '女') {
    effectiveGender = 'female';
  } else if (modelProfile && modelProfile.gender === '男') {
    effectiveGender = outfitGender === 'female' ? 'female' : 'male';
  } else if (outfitGender === 'male') {
    effectiveGender = 'male';
  } else {
    effectiveGender = 'female';
  }
  const genderWord = effectiveGender === 'male' ? 'male' : 'female';
  const genderRule = effectiveGender === 'male'
    ? 'GENDER & FIT REQUIREMENT: This is a MENSWEAR outfit. The model MUST be a male fashion model (man) with natural masculine proportions and menswear styling.'
    : 'GENDER & FIT REQUIREMENT: This is a WOMENSWEAR outfit. The model MUST be a female fashion model (woman) with natural feminine proportions and womenswear styling. NEVER depict a male model or man.';
  const modelDesc = modelProfile
    ? `${modelProfile.region || 'East Asian'} ${genderWord} fashion model, age ${modelProfile.ageGroup || '25-34'}, ${modelProfile.bodyType || 'well-proportioned build'}`
    : `East Asian ${genderWord} fashion model`;
  const modelRefNote = hasModelPortraitRef
    ? `- Reference Image ${productRefs.length + 1}: Model identity reference ONLY (preserve face, hairstyle, and build; completely replace whatever clothes are in this image with the exact items from Reference Images 1..${productRefs.length}).`
    : '';
  return [
    `Create a full-body studio fashion lookbook photograph of ${modelDesc} wearing the complete coordinated outfit composed of the EXACT products shown in the uploaded reference images:`,
    refLines,
    modelRefNote,
    genderRule,
    'STRICT PRODUCT FIDELITY RULES:',
    '1. The model MUST wear the exact garments, shoes, and bag from Reference Images 1..' + productRefs.length + ' — faithfully preserve every item\'s exact design, cut, color, material texture, logos, patterns, seams, collars, cuffs, and shoe soles.',
    '2. Do NOT replace any reference product with generic lookalikes or alter its color/details.',
    '3. Full-body standing shot head-to-toe showing every paired item clearly (including shoes/bag if included), clean light neutral studio background, natural editorial daylight, sharp focus, no text, no watermark.'
  ].filter(Boolean).join('\n');
}

async function generateOutfitImages({ aiConfig, mainProduct, mainColor, matchProducts, matchColors, modelProfile, imageMode, imgSuffix = '', labelPrefix = '' }) {
  const imgMode = (imageMode === 'flatlay' || imageMode === 'model') ? imageMode : 'both';
  const genImages = imgMode === 'both' ? ['flatlay', 'model'] : [imgMode];
  const hasRelayAuth = Boolean(aiConfig && aiConfig.enabled && aiConfig.apiKey);
  const wantFlatlay = genImages.includes('flatlay') && aiConfig && aiConfig.scenes && aiConfig.scenes.img_flatlay && aiConfig.scenes.img_flatlay.enabled;
  const wantModelLook = genImages.includes('model') && aiConfig && aiConfig.scenes && aiConfig.scenes.img_model_look && aiConfig.scenes.img_model_look.enabled;

  const outfitGender = resolveOutfitGender(mainProduct, matchProducts);
  const outfitGenderLabel = genderOutfitLabelZh(outfitGender);
  const effectiveModelGender = (modelProfile && modelProfile.gender === '女')
    ? '女'
    : ((modelProfile && modelProfile.gender === '男' && outfitGender !== 'female') ? '男' : '女');
  const modelGenderChar = effectiveModelGender;
  const productRefs = collectOutfitReferenceImages(mainProduct, mainColor, matchProducts, matchColors);
  const notes = [];
  const warnings = [];
  const protocols = [];
  let flatlayUrl = '';
  let modelLookUrl = '';
  let generatedFlatlay = false;
  let generatedModelLook = false;
  let maxRefCount = 0;

  if (!hasRelayAuth) {
    return {
      ok: false,
      mode: 'rule',
      outfitGender,
      outfitGenderLabel,
      flatlayUrl,
      modelLookUrl,
      generatedFlatlay,
      generatedModelLook,
      refCount: productRefs.length,
      protocols,
      notes,
      warnings: ['AI 中转站未启用或未配置 API Key，无法调用参考图生图']
    };
  }

  if (wantFlatlay) {
    const prompt = buildFlatlayReferencePrompt(productRefs);
    const imgRes = await callImageScene(
      aiConfig,
      'img_flatlay',
      prompt,
      `flatlay_${mainProduct.id}${imgSuffix}`,
      { referenceImages: productRefs }
    );
    if (imgRes.ok && imgRes.imageUrl) {
      flatlayUrl = imgRes.imageUrl;
      generatedFlatlay = true;
      maxRefCount = Math.max(maxRefCount, imgRes.refCount || 0);
      if (imgRes.protocol) protocols.push(`摆拍:${imgRes.protocol}`);
      notes.push(`已上传 ${imgRes.refCount || productRefs.length} 张商品参考图生成AI摆拍图${imgRes.protocol ? '（' + imgRes.protocol + '）' : ''}`);
    } else {
      warnings.push(`${labelPrefix}摆拍图生成失败：${imgRes.error || '未知错误'}`);
    }
  }

  if (wantModelLook) {
    // Only pass model photo as identity reference if it is a dedicated portrait (not an old preset outfit look) AND its gender does not conflict with a female outfit
    const modelGenderConflict = outfitGender === 'female' && modelProfile && modelProfile.gender === '男';
    const modelPhotoUrl = (!modelGenderConflict && modelProfile && modelProfile.photo && !isPresetOutfitLookPath(modelProfile.photo))
      ? String(modelProfile.photo).trim()
      : '';
    const lookRefs = productRefs.slice();
    let hasModelRef = false;
    if (modelPhotoUrl && !lookRefs.some((r) => r.url === modelPhotoUrl)) {
      lookRefs.push({ url: modelPhotoUrl, label: `模特形象参考 · ${modelProfile.name || modelProfile.code || '模特'}` });
      hasModelRef = true;
    }
    const effectiveModelProfile = modelGenderConflict ? null : modelProfile;
    const prompt = buildModelLookReferencePrompt(productRefs, effectiveModelProfile, hasModelRef, outfitGender);
    const imgRes = await callImageScene(
      aiConfig,
      'img_model_look',
      prompt,
      `look_${mainProduct.id}${imgSuffix}`,
      { referenceImages: lookRefs }
    );
    if (imgRes.ok && imgRes.imageUrl) {
      modelLookUrl = imgRes.imageUrl;
      generatedModelLook = true;
      maxRefCount = Math.max(maxRefCount, imgRes.refCount || 0);
      if (imgRes.protocol) protocols.push(`模特(${modelGenderChar}):${imgRes.protocol}`);
      notes.push(`已上传 ${imgRes.refCount || lookRefs.length} 张参考图生成${outfitGenderLabel}${modelGenderChar}模上身图${imgRes.protocol ? '（' + imgRes.protocol + '）' : ''}`);
    } else {
      warnings.push(`${labelPrefix}模特图生成失败：${imgRes.error || '未知错误'}`);
    }
  }

  const anyLiveImage = generatedFlatlay || generatedModelLook;
  return {
    ok: anyLiveImage,
    mode: anyLiveImage ? 'live' : 'rule',
    outfitGender,
    outfitGenderLabel,
    flatlayUrl,
    modelLookUrl,
    generatedFlatlay,
    generatedModelLook,
    refCount: maxRefCount || productRefs.length,
    refLabels: productRefs.map((r) => r.label),
    protocols,
    notes,
    warnings
  };
}

function formatTplNameForSetSize(baseTplName, setSize) {
  const base = String(baseTplName || '運動穿搭三件組').trim() || '運動穿搭三件組';
  const zhNum = { 2: '兩', 3: '三', 4: '四', 5: '五' }[setSize];
  if (!zhNum) return base;
  if (/[二兩两三四五2345]件[組组套]/.test(base)) {
    return base.replace(/[二兩两三四五2345](件[組组套])/, `${zhNum}$1`);
  }
  return base;
}

async function batchPairProducts({ aiConfig, targets, scope, listPids, allProducts, extLibPids, models, bundleCfg, imageMode, totalCount, countPerProduct, setSize, nextCodeFn }) {
  const byId = new Map(allProducts.map((p) => [Number(p.id), p]));
  const outfitLooks = (bundleCfg && bundleCfg.outfitLooks) || {};
  const pieceCount = Math.max(2, Math.min(5, Math.floor(Number(setSize) || 3)));
  const matchCount = pieceCount - 1;
  const baseTplName = (bundleCfg && bundleCfg.bundle && bundleCfg.bundle.name) || '運動穿搭三件組';
  const tplName = formatTplNameForSetSize(baseTplName, pieceCount);
  const rate = (bundleCfg && bundleCfg.bundle && typeof bundleCfg.bundle.rate === 'number') ? bundleCfg.bundle.rate : 0.8;
  const imgMode = (imageMode === 'flatlay' || imageMode === 'model') ? imageMode : 'both';
  const genImages = imgMode === 'both' ? ['flatlay', 'model'] : [imgMode];
  const rawTotal = totalCount != null ? Number(totalCount) : (countPerProduct != null ? targets.length * Math.max(1, Number(countPerProduct)) : 3);
  const targetTotal = Math.max(1, Math.min(MAX_TOTAL_BATCH_PAIRS, Math.floor(rawTotal || 3)));

  const hasRelayAuth = Boolean(aiConfig && aiConfig.enabled && aiConfig.apiKey);
  const useLiveChat = hasRelayAuth && Boolean(aiConfig.scenes.batch_pair && aiConfig.scenes.batch_pair.enabled);
  const useLiveFlatlay = hasRelayAuth && genImages.includes('flatlay') && Boolean(aiConfig.scenes.img_flatlay && aiConfig.scenes.img_flatlay.enabled);
  const useLiveModelLook = hasRelayAuth && genImages.includes('model') && Boolean(aiConfig.scenes.img_model_look && aiConfig.scenes.img_model_look.enabled);

  const allowMale = hasEnabledMaleModel(models);
  const targetById = new Map(targets.map((p) => [Number(p.id), p]));
  const candidateIdsFor = (mainPid) => {
    const mainProd = byId.get(mainPid);
    const mainGender = detectProductGender(mainProd);
    const mainWearable = !isNonWearableConsumable(mainProd);
    let rawIds;
    if (scope === 'list') {
      rawIds = (listPids || []).map(Number).filter((id) => id !== mainPid && byId.has(id));
    } else {
      const extPool = (extLibPids || []).map(Number).filter((id) => id !== mainPid && byId.has(id));
      rawIds = extPool.length ? extPool : allProducts.map((p) => Number(p.id)).filter((id) => id !== mainPid);
    }
    const genderMatched = rawIds.filter((id) => isGenderCompatible(mainGender, detectProductGender(byId.get(id)), { allowMale }));
    if (mainWearable) {
      const wearableMatched = genderMatched.filter((id) => !isNonWearableConsumable(byId.get(id)));
      if (wearableMatched.length >= matchCount) return wearableMatched;
    }
    return genderMatched;
  };

  const warnings = [];
  const usedSetKeys = new Set();
  const usedFullKeys = new Set();
  const mainUsed = {};
  const itemUsed = {};
  const selectedPlans = [];
  let anyLiveChat = false;
  let anyLiveImage = false;

  if (useLiveChat) {
    const mainPoolDesc = targets.slice(0, 30).map((pObj) => {
      const colors = colorOptionsOf(pObj).slice(0, 6).map((c) => `${c.name}(库存${c.stock})`).join('/');
      return `- ID:${pObj.id} | 性别:${genderLabelZh(detectProductGender(pObj))} | 品类:${catOf(pObj)} | 标题:${pObj.title} | 售价:${sellPriceOf(pObj)} | 颜色:[${colors}]`;
    }).join('\n');
    const matchPoolSet = new Set();
    targets.forEach((mp) => candidateIdsFor(Number(mp.id)).forEach((id) => matchPoolSet.add(id)));
    const matchPoolDesc = Array.from(matchPoolSet).slice(0, 30).map((id) => {
      const pObj = byId.get(id);
      const colors = colorOptionsOf(pObj).slice(0, 6).map((c) => `${c.name}(库存${c.stock})`).join('/');
      return `- ID:${id} | 性别:${genderLabelZh(detectProductGender(pObj))} | 品类:${catOf(pObj)} | 标题:${pObj.title} | 售价:${sellPriceOf(pObj)} | 颜色:[${colors}]`;
    }).join('\n');
    const idSlotsExample = Array.from({ length: matchCount }, (_, idx) => `ID${idx + 1}`).join(',');
    const colorSlotsExample = Array.from({ length: matchCount }, (_, idx) => `"色${idx + 1}"`).join(',');
    const genderRuleText = allowMale
      ? '性别硬性约束：严格区分男装/男款与女装/女款，严禁在同一套中混搭男款与女款！男款主商品只能搭配男款或中性通用单品，女款主商品只能搭配女款或中性通用单品；中性通用主商品所选的搭配单品之间也不得同时出现男款和女款。'
      : '性别硬性约束：本店当前以女装为主营（模特库仅启用女模），严禁混入男款单品，也严禁将套装命名为「男士/男装/型男」等男装名称！所有女款与中性单品均应按女装/百搭穿搭逻辑组合与命名。';
    const prompt = [
      `请你从以下商品范围中，按搭配效果最优（性别严格一致、跨品类协调、色彩和谐、库存充足、尽量分散不重复）原则，精选并排序出恰好 ${targetTotal} 套「${pieceCount} 件套」搭配方案。`,
      `件数硬性约束：每套必须恰好为 ${pieceCount} 件套，即 1 个主商品（mainPid）+ 恰好 ${matchCount} 件互不相同且不同于主商品的搭配品（matchPids 数组长度必须严格等于 ${matchCount}）。`,
      genderRuleText,
      '穿戴协调约束：服装/鞋靴/袜子/包袋/配饰类穿戴主商品必须优先搭配穿戴时尚单品，避免把香皂/裸皂/日化清洁/家居日杂等非穿戴消耗品混入穿搭套装。',
      `可选主商品池（共 ${targets.length} 款）：\n${mainPoolDesc}`,
      `候选搭配单品池（${scope === 'extended' ? '扩展搭配库' : '当前列表'}）：\n${matchPoolDesc}`,
      `严格只返回 JSON 对象（每套包含 1 个主商品与恰好 ${matchCount} 件不同的搭配品）：`,
      `{"plans":[{"mainPid":主ID,"mainColor":"主色","matchPids":[${idSlotsExample}],"matchColors":[${colorSlotsExample}],"name":"套装名(12字内)","styleLabel":"风格标签","reason":"简短理由"}]}`
    ].join('\n\n');
    const chatRes = await callChatScene(aiConfig, 'batch_pair', prompt, '你是电商服装搭配专家，只能选择给定商品池中的真实 ID，严格遵守件数要求且严禁男装女装混搭，只输出合法 JSON 对象。');
    if (chatRes.ok && chatRes.mode === 'live') {
      const parsed = extractJsonFromText(chatRes.content);
      const rawPlans = parsed && Array.isArray(parsed.plans) ? parsed.plans : [];
      for (const pl of rawPlans) {
        if (selectedPlans.length >= targetTotal) break;
        const mpid = Number(pl && pl.mainPid);
        if (!targetById.has(mpid)) continue;
        const mp = targetById.get(mpid);
        const allowedMatch = new Set(candidateIdsFor(mpid));
        const validMatchIds = Array.isArray(pl.matchPids)
          ? [...new Set(pl.matchPids.map(Number).filter((id) => id !== mpid && allowedMatch.has(id) && byId.has(id)))].slice(0, matchCount)
          : [];
        if (validMatchIds.length !== matchCount) continue;
        if (!isOutfitGenderConsistent([mp].concat(validMatchIds.map((id) => byId.get(id))))) continue;
        const mOpts = colorOptionsOf(mp);
        const mainColor = (pl.mainColor ? mOpts.find((o) => o.name.includes(pl.mainColor)) : null) || defaultColorOf(mp);
        const matchColors = {};
        const cNames = Array.isArray(pl.matchColors) ? pl.matchColors : [];
        validMatchIds.forEach((id, idx) => {
          const pObj = byId.get(id);
          const hit = cNames[idx] ? colorOptionsOf(pObj).find((o) => o.name.includes(cNames[idx])) : null;
          matchColors[id] = hit || pickHarmoniousColor(pObj, mainColor && mainColor.name) || defaultColorOf(pObj);
        });
        const sk = outfitSetKey(mpid, validMatchIds);
        const fk = buildFullOutfitKey(mpid, mainColor, validMatchIds, matchColors);
        if (usedSetKeys.has(sk) || usedFullKeys.has(fk)) continue;
        anyLiveChat = true;
        usedSetKeys.add(sk);
        usedFullKeys.add(fk);
        mainUsed[mpid] = (mainUsed[mpid] || 0) + 1;
        validMatchIds.forEach((id) => { itemUsed[id] = (itemUsed[id] || 0) + 1; });
        selectedPlans.push({
          mainPid: mpid,
          mp,
          mainColor,
          matchPids: validMatchIds,
          matchColors,
          aiMode: 'live',
          pairName: pl.name ? String(pl.name).slice(0, 32) : '',
          styleLabel: pl.styleLabel ? String(pl.styleLabel).slice(0, 24) : '',
          aiNote: `${chatRes.model} · ${pieceCount}件套 · ${String(pl.reason || 'LLM 全局优选搭配').slice(0, 80)}`
        });
      }
      if (selectedPlans.length < targetTotal) {
        warnings.push(`AI 实时返回 ${selectedPlans.length} 套性别一致的 ${pieceCount} 件套方案，其余 ${targetTotal - selectedPlans.length} 套已由规则引擎优选补齐`);
      }
    } else {
      warnings.push(`AI 对话失败（${chatRes.error || chatRes.message}），已降级为规则引擎全局优选`);
    }
  }

  if (selectedPlans.length < targetTotal) {
    const { baseCandidates, colorVariantCandidates } = buildBestScoredCandidates({ targets, candidateIdsFor, byId, matchCount });
    const rulePicks = selectBestOutfits(
      baseCandidates,
      colorVariantCandidates,
      targetTotal - selectedPlans.length,
      usedSetKeys,
      usedFullKeys,
      mainUsed,
      itemUsed
    );
    for (const pick of rulePicks) {
      selectedPlans.push({
        mainPid: pick.mainPid,
        mp: pick.mp,
        mainColor: pick.mainColor,
        matchPids: pick.matchPids,
        matchColors: pick.matchColors,
        aiMode: 'rule',
        pairName: '',
        styleLabel: '',
        aiNote: `后端规则引擎按 ${pieceCount} 件套、男女装匹配、跨品类、色彩和谐与库存优选搭配`
      });
    }
    if (selectedPlans.length < targetTotal) {
      warnings.push(
        selectedPlans.length === 0
          ? `当前商品范围内同性别不重复商品不足以组成 ${pieceCount} 件套（需至少 ${pieceCount} 款同性别商品）`
          : `当前商品范围性别一致且不重复的 ${pieceCount} 件套组合已达上限，实际生成 ${selectedPlans.length}/${targetTotal} 套`
      );
    }
  }

  const created = [];
  for (let idx = 0; idx < selectedPlans.length; idx++) {
    const plan = selectedPlans[idx];
    const { mainPid, mp, mainColor, matchPids, matchColors, pairName, styleLabel } = plan;
    let aiMode = plan.aiMode;
    let aiNote = plan.aiNote;
    const matchProducts = matchPids.map((id) => byId.get(id)).filter(Boolean);
    const outfitGender = resolveOutfitGender(mp, matchProducts);
    const outfitGenderLbl = genderOutfitLabelZh(outfitGender);
    const mod = pickModelForProduct(models, mp, matchProducts);
    const look = resolveLookUrl(outfitLooks, [mainPid].concat(matchPids));
    let flatlayUrl = resolveProductRefImageUrl(mp, mainColor);
    let modelLookUrl = look.url || '';
    const imgSuffix = selectedPlans.length > 1 ? `_s${idx + 1}` : '';

    if (useLiveFlatlay || useLiveModelLook) {
      const genRes = await generateOutfitImages({
        aiConfig,
        mainProduct: mp,
        mainColor,
        matchProducts,
        matchColors,
        modelProfile: mod,
        imageMode: imgMode,
        imgSuffix,
        labelPrefix: `第 ${idx + 1} 套（#${mainPid}）`
      });
      if (genRes.generatedFlatlay && genRes.flatlayUrl) {
        flatlayUrl = genRes.flatlayUrl;
        anyLiveImage = true;
      }
      if (genRes.generatedModelLook && genRes.modelLookUrl) {
        modelLookUrl = genRes.modelLookUrl;
        anyLiveImage = true;
      }
      if (genRes.generatedFlatlay || genRes.generatedModelLook) {
        aiMode = 'live';
      }
      if (genRes.notes.length) aiNote += ` · ${genRes.notes.join(' / ')}`;
      if (genRes.warnings.length) warnings.push(...genRes.warnings);
    }

    const colorLabel = (mainColor ? mainColor.name : '') + (matchPids.length ? ' × ' + matchPids.map((id) => (matchColors[id] ? matchColors[id].name : '')).filter(Boolean).join('/') : '');
    const defaultName = `${mp.title.slice(0, 8)}${mainColor ? '·' + mainColor.name : ''} ${pieceCount}件套`;
    const safePairName = sanitizeOutfitName(pairName, outfitGender, allowMale);
    created.push({
      id: `ps_${mainPid}_${mainColor ? mainColor.id + '_' : ''}${matchPids.join('_')}_${Date.now().toString(36).slice(-4)}${crypto.randomBytes(2).toString('hex')}`,
      code: nextCodeFn(),
      auditStatus: 'pending',
      mainPid,
      mainColor,
      matchPids,
      matchColors,
      name: safePairName || defaultName,
      tplName,
      rate,
      source: aiMode === 'live' ? 'ai' : 'rule',
      genImages,
      flatlayUrl,
      modelLookUrl,
      matchedModel: mod ? { code: mod.code || '', name: mod.name, region: mod.region || '台湾', gender: mod.gender, ageGroup: mod.ageGroup } : null,
      styleLabel: styleLabel || (`${outfitGenderLbl} · ${pieceCount}件套 · ` + (scope === 'extended' ? '扩展库 · ' : '当前列表 · ') + (colorLabel || 'SKU配色')),
      enabled: true,
      isLive: false,
      isMock: mp.isMock !== false && aiMode !== 'live',
      aiMode,
      aiNote
    });
  }

  const anyLive = anyLiveChat || anyLiveImage;
  return {
    ok: true,
    mode: anyLive ? 'live' : 'rule',
    setSize: pieceCount,
    totalCount: targetTotal,
    created,
    warnings,
    notice: anyLive
      ? ''
      : (!hasRelayAuth
        ? `AI 中转站未启用或未填写 API Key，已使用后端规则引擎按 ${pieceCount} 件套、跨品类、色彩和谐与库存优选搭配（未调用外部生图模型）`
        : `AI 实时调用未产生有效 ${pieceCount} 件套方案或搭配图，已降级为后端规则引擎优选完成搭配`)
  };
}

const OTHER_MODEL_RULES = [
  { subType: 'rerank', subLabel: '重排', re: /(?:^|[\/_-])(?:bge-)?rerank(?:er)?(?:$|[\/_.-])/i },
  { subType: 'embedding', subLabel: '向量嵌入', re: /(?:^|[\/_-])(?:text-)?embed(?:ding|der)?s?(?:$|[\/_.-])|(?:^|[\/_-])(?:bge|gte|e5|voyage|jina-embed)(?:$|[\/_.-])/i },
  { subType: 'video', subLabel: '视频生成', re: /(?:^|[\/_-])(?:sora|veo|kling|runway|pika|luma|hailuo|cogvideo|hunyuan-video|seedance|vidu|wan\d.*(?:t2v|i2v|video)|video-gen|text-to-video|image-to-video)(?:$|[\/_.-])/i },
  { subType: 'audio', subLabel: '语音/音频', re: /(?:^|[\/_-])(?:whisper|tts|elevenlabs|playht|cosyvoice|suno|udio|asr|speech|transcribe|audio)(?:$|[\/_.-])|gpt-4o.*(?:audio|transcribe|tts|realtime)/i },
  { subType: 'moderation', subLabel: '内容风控', re: /(?:^|[\/_-])(?:omni-)?moderation(?:$|[\/_.-])|llama-guard|shieldgemma/i }
];

const IMAGE_MODEL_RE = /(?:^|[\/_-])(?:gpt-image|chatgpt-image|dall-?e|imagen|flux|stable-diffusion|sdxl|sd-?3|sd-turbo|sd-lightning|midjourney|mj[_-]|ideogram|recraft|seedream|kolors|cogview|wanx|qwen-image|z-image|hidream|kandinsky|playground-v|aura-flow|nano-banana|bria|jimeng|img-?gen|text-to-image|t2i|image-gen(?:eration)?|image-edit|kontext)(?:$|[\/_.-])|grok.*image|gemini.*image|hunyuan.*image|step-.*image|janus.*image|doubao-seedream/i;

const CHAT_MODEL_RE = /(?:^|[\/_-])(?:gpt-|chatgpt-|o[134](?:$|[\/_.-])|claude|gemini|deepseek|qwen|qwq|glm|chatglm|llama|mistral|mixtral|gemma|yi-|moonshot|kimi|doubao|abab|minimax|ernie|hunyuan|spark|baichuan|step-|command-|grok|sonar|phi-|jamba|nova-|codestral|devstral|pixtral|coder|sonnet|opus|haiku|flash|instruct|chat|reasoning)/i;

function classifyModel(rawItem) {
  const isObj = rawItem && typeof rawItem === 'object';
  const id = String(isObj ? (rawItem.id || rawItem.name || rawItem.model || '') : (rawItem || '')).trim();
  const ownedBy = isObj ? String(rawItem.owned_by || rawItem.ownedBy || rawItem.provider || '').trim() : '';

  if (!id) return null;

  // Preserve previously classified compact meta entries if passed back
  if (isObj && (rawItem.type === 'chat' || rawItem.type === 'image' || rawItem.type === 'other') && rawItem.subLabel && !rawItem.supported_endpoint_types && !rawItem.architecture) {
    return {
      id,
      type: rawItem.type,
      subType: String(rawItem.subType || rawItem.type),
      subLabel: String(rawItem.subLabel),
      ownedBy
    };
  }

  // 1. Check explicit relay metadata (OneAPI/NewAPI supported_endpoint_types, OpenRouter architecture/modalities, type/task/capabilities)
  const endpoints = isObj && Array.isArray(rawItem.supported_endpoint_types)
    ? rawItem.supported_endpoint_types.map((x) => String(x || '').toLowerCase())
    : [];
  const rawType = isObj ? String(rawItem.type || rawItem.task || rawItem.category || '').toLowerCase() : '';
  const archModality = isObj && rawItem.architecture && typeof rawItem.architecture.modality === 'string'
    ? rawItem.architecture.modality.toLowerCase()
    : '';
  const outputMods = isObj && Array.isArray(rawItem.output_modalities)
    ? rawItem.output_modalities.map((x) => String(x || '').toLowerCase())
    : (isObj && rawItem.architecture && Array.isArray(rawItem.architecture.output_modalities)
      ? rawItem.architecture.output_modalities.map((x) => String(x || '').toLowerCase())
      : (archModality.includes('->') ? archModality.split('->')[1].split('+').map((s) => s.trim()) : []));
  const caps = isObj && rawItem.capabilities && typeof rawItem.capabilities === 'object' ? rawItem.capabilities : null;

  if (endpoints.some((e) => e.includes('embed')) || /embedding/.test(rawType)) {
    return { id, type: 'other', subType: 'embedding', subLabel: '向量嵌入', ownedBy };
  }
  if (endpoints.some((e) => e.includes('rerank')) || /rerank/.test(rawType)) {
    return { id, type: 'other', subType: 'rerank', subLabel: '重排', ownedBy };
  }
  if (/video|t2v|i2v/.test(rawType) || (outputMods.includes('video') && !outputMods.includes('text'))) {
    return { id, type: 'other', subType: 'video', subLabel: '视频生成', ownedBy };
  }
  if (/audio|tts|stt|whisper|speech|transcri/.test(rawType) || endpoints.some((e) => e.includes('audio') || e.includes('tts') || e.includes('transcri'))) {
    return { id, type: 'other', subType: 'audio', subLabel: '语音/音频', ownedBy };
  }
  if (/moderation/.test(rawType) || endpoints.some((e) => e.includes('moderation'))) {
    return { id, type: 'other', subType: 'moderation', subLabel: '内容风控', ownedBy };
  }

  const metaSaysImage =
    endpoints.some((e) => e.includes('image') || e.includes('dalle') || e.includes('midjourney') || e === 'mj') ||
    /image[_-]?gen|text[_-]?to[_-]?image|t2i|dalle|diffusion/.test(rawType) ||
    outputMods.includes('image') ||
    Boolean(caps && (caps.image_generation || caps.imageGeneration));

  if (metaSaysImage) {
    return { id, type: 'image', subType: 'image', subLabel: '图像生成', ownedBy };
  }

  // 2. Check model ID patterns (non-chat/non-image first, then image, then chat)
  for (const rule of OTHER_MODEL_RULES) {
    if (rule.re.test(id)) {
      return { id, type: 'other', subType: rule.subType, subLabel: rule.subLabel, ownedBy };
    }
  }
  if (IMAGE_MODEL_RE.test(id)) {
    return { id, type: 'image', subType: 'image', subLabel: '图像生成', ownedBy };
  }
  if (
    endpoints.some((e) => ['openai', 'openai-response', 'anthropic', 'gemini', 'chat'].includes(e)) ||
    /chat|completion|text|llm|language/.test(rawType) ||
    CHAT_MODEL_RE.test(id)
  ) {
    return { id, type: 'chat', subType: 'chat', subLabel: '文本对话', ownedBy };
  }

  return { id, type: 'other', subType: 'unknown', subLabel: '未分类', ownedBy };
}

function buildModelCatalog(rawItems, maxItems = 2000) {
  const arr = Array.isArray(rawItems) ? rawItems : [];
  const seen = new Map();
  for (const item of arr) {
    const entry = classifyModel(item);
    if (!entry) continue;
    if (!seen.has(entry.id)) seen.set(entry.id, entry);
  }
  return Array.from(seen.values())
    .sort((a, b) => a.id.localeCompare(b.id))
    .slice(0, maxItems);
}

function groupModelsByType(catalog) {
  const out = { chat: [], image: [], other: [] };
  for (const m of (Array.isArray(catalog) ? catalog : [])) {
    if (m.type === 'image') out.image.push(m.id);
    else if (m.type === 'chat') out.chat.push(m.id);
    else out.other.push(m.id);
  }
  return out;
}

module.exports = {
  GENERATED_DIR,
  colorOptionsOf,
  defaultColorOf,
  pickHarmoniousColor,
  sellPriceOf,
  listPriceOf,
  totalStockOf,
  catOf,
  detectProductGender,
  isNonWearableConsumable,
  hasEnabledMaleModel,
  genderLabelZh,
  genderOutfitLabelZh,
  isGenderCompatible,
  isOutfitGenderConsistent,
  resolveOutfitGender,
  extractJsonFromText,
  resolveProductRefImageUrl,
  saveBase64Image,
  loadReferenceImage,
  loadReferenceImages,
  collectOutfitReferenceImages,
  buildModelLookReferencePrompt,
  callChatScene,
  callImageScene,
  generateOutfitImages,
  resolveLookUrl,
  pickModelForProduct,
  recommendPlans,
  generateModelProfile,
  batchPairProducts,
  classifyModel,
  buildModelCatalog,
  groupModelsByType
};
