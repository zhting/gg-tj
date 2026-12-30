'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const woniugou = require('./woniugou');
const outfitEngine = require('./outfit-engine');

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

function isVisionChatModel(modelId) {
  return /(?:gpt-4o|gpt-4\.1|gpt-4-vision|gpt-5|o1|o3|o4|gemini|claude-3|claude-sonnet|claude-opus|claude-haiku|qwen.*vl|glm-4v|pixtral|doubao.*vision|step-1v|internvl|llava)/i.test(String(modelId || ''));
}

async function callVisionChatScene(cfg, sceneKey, prompt, systemPrompt, refSpecs = []) {
  const scene = cfg && cfg.scenes && cfg.scenes[sceneKey];
  if (!cfg || !cfg.enabled || !cfg.apiKey || !scene || !scene.enabled) {
    return callChatScene(cfg, sceneKey, prompt, systemPrompt);
  }
  const hasVision = isVisionChatModel(scene.model);
  if (!hasVision || !Array.isArray(refSpecs) || !refSpecs.length) {
    return callChatScene(cfg, sceneKey, prompt, systemPrompt);
  }

  const refRes = await loadReferenceImages(refSpecs, 8);
  if (!refRes.loaded.length) {
    return callChatScene(cfg, sceneKey, prompt, systemPrompt);
  }

  const t0 = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Math.max(40000, cfg.timeoutMs || 30000));
  try {
    const userParts = [{ type: 'text', text: prompt }];
    for (const ref of refRes.loaded) {
      userParts.push({
        type: 'image_url',
        image_url: { url: ref.dataUrl, detail: 'low' }
      });
    }
    const messages = [];
    if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });
    messages.push({ role: 'user', content: userParts });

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
      // Automatic fallback to text-only if relay/model rejects multimodal image parts
      const textFallback = await callChatScene(cfg, sceneKey, prompt, systemPrompt);
      return Object.assign({}, textFallback, { visionFallback: true });
    }
    const content = json.choices && json.choices[0] && json.choices[0].message ? json.choices[0].message.content : '';
    return {
      ok: true,
      mode: 'live',
      scene: sceneKey,
      model: scene.model,
      latencyMs,
      content,
      visionUsed: true,
      visionImageCount: refRes.loaded.length
    };
  } catch (err) {
    clearTimeout(timer);
    const textFallback = await callChatScene(cfg, sceneKey, prompt, systemPrompt);
    return Object.assign({}, textFallback, { visionFallback: true });
  }
}

async function callEmbeddingScene(cfg, texts) {
  const scene = cfg && cfg.scenes && cfg.scenes.outfit_embedding;
  const arr = (Array.isArray(texts) ? texts : [texts]).map((t) => String(t || '').trim()).filter(Boolean);
  if (!arr.length) return { ok: false, mode: 'mock', error: '输入文本为空', embeddings: [] };
  if (!cfg || !cfg.enabled || !cfg.apiKey || !scene || !scene.enabled || !scene.model) {
    return {
      ok: false,
      mode: 'mock',
      error: !cfg || !cfg.enabled
        ? 'AI 中转站未启用'
        : (!scene || !scene.enabled ? '向量召回场景未开启' : '未配置 Embedding 模型或 API Key'),
      embeddings: []
    };
  }
  const t0 = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Math.max(25000, cfg.timeoutMs || 30000));
  try {
    const resp = await fetch(`${cfg.baseUrl}/embeddings`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: scene.model,
        input: arr
      }),
      signal: ctrl.signal
    });
    clearTimeout(timer);
    const latencyMs = Date.now() - t0;
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const msg = (json && json.error && (json.error.message || json.error)) || `HTTP ${resp.status}`;
      return { ok: false, mode: 'live', model: scene.model, latencyMs, error: String(msg), embeddings: [] };
    }
    const data = Array.isArray(json && json.data) ? json.data : [];
    const ordered = data.slice().sort((a, b) => (Number(a.index) || 0) - (Number(b.index) || 0));
    const embeddings = ordered.map((d) => (Array.isArray(d && d.embedding) ? d.embedding : null));
    return { ok: embeddings.some(Boolean), mode: 'live', model: scene.model, latencyMs, embeddings };
  } catch (err) {
    clearTimeout(timer);
    return {
      ok: false,
      mode: 'live',
      model: scene.model,
      latencyMs: Date.now() - t0,
      error: err.name === 'AbortError' ? 'Embedding 请求超时' : err.message,
      embeddings: []
    };
  }
}

function resolvePoolEmbeddingTarget(rawPool, aiConfig) {
  const localModel = outfitEngine.LOCAL_EMBEDDING_MODEL;
  const counts = new Map();
  let totalEmbedded = 0;
  for (const p of (Array.isArray(rawPool) ? rawPool : [])) {
    if (!p || !Array.isArray(p.embedding) || !p.embedding.length) continue;
    const m = String(p.embeddingModel || p.embedding_model || localModel).trim() || localModel;
    counts.set(m, (counts.get(m) || 0) + 1);
    totalEmbedded++;
  }
  if (!totalEmbedded) {
    return { mode: 'none', model: '', count: 0, localCount: 0, totalEmbedded: 0 };
  }
  const localCount = counts.get(localModel) || 0;
  const scene = aiConfig && aiConfig.scenes && aiConfig.scenes.outfit_embedding;
  const liveReady = Boolean(aiConfig && aiConfig.enabled && aiConfig.apiKey && scene && scene.enabled && scene.model);
  if (liveReady) {
    const liveCount = counts.get(scene.model) || 0;
    if (liveCount > 0) {
      return { mode: 'live', model: scene.model, count: liveCount, localCount, totalEmbedded };
    }
  }
  if (localCount > 0) {
    return { mode: 'local', model: localModel, count: localCount, localCount, totalEmbedded };
  }
  return { mode: 'none', model: '', count: 0, localCount: 0, totalEmbedded };
}

function buildLocalSlotQueryEmbeddings(mainProduct, mainProfile, targetSlots, mainColorName, uiStyle) {
  const out = {};
  for (const slot of (Array.isArray(targetSlots) ? targetSlots : [])) {
    const vec = outfitEngine.computeSlotQueryLocalVector(mainProduct, mainProfile, slot, mainColorName, uiStyle);
    if (Array.isArray(vec) && vec.length) out[slot] = vec;
  }
  return Object.keys(out).length ? out : null;
}

async function buildSlotQueryEmbeddings(aiConfig, mainProduct, mainProfile, targetSlots, mainColorName, uiStyle, embTarget = null) {
  if (!Array.isArray(targetSlots) || !targetSlots.length) {
    return { embeddings: null, mode: 'none', model: '' };
  }
  const target = embTarget || {
    mode: (aiConfig && aiConfig.enabled && aiConfig.apiKey && aiConfig.scenes && aiConfig.scenes.outfit_embedding && aiConfig.scenes.outfit_embedding.enabled) ? 'live' : 'none',
    model: (aiConfig && aiConfig.scenes && aiConfig.scenes.outfit_embedding && aiConfig.scenes.outfit_embedding.model) || '',
    localCount: 0
  };
  if (target.mode === 'none') {
    return { embeddings: null, mode: 'none', model: '' };
  }
  if (target.mode === 'local') {
    const localEmb = buildLocalSlotQueryEmbeddings(mainProduct, mainProfile, targetSlots, mainColorName, uiStyle);
    return {
      embeddings: localEmb,
      mode: localEmb ? 'local' : 'none',
      model: localEmb ? outfitEngine.LOCAL_EMBEDDING_MODEL : ''
    };
  }
  const queries = targetSlots.map((slot) => outfitEngine.buildSlotComplementaryQuery(mainProduct, mainProfile, slot, mainColorName, uiStyle));
  const res = await callEmbeddingScene(aiConfig, queries);
  if (res.ok && Array.isArray(res.embeddings)) {
    const out = {};
    targetSlots.forEach((slot, idx) => {
      if (Array.isArray(res.embeddings[idx]) && res.embeddings[idx].length) {
        out[slot] = res.embeddings[idx];
      }
    });
    if (Object.keys(out).length) {
      return { embeddings: out, mode: 'live', model: res.model || target.model || '' };
    }
  }
  // Graceful fallback to local vectors only when candidate pool also contains local vectors
  if (target.localCount > 0) {
    const localEmb = buildLocalSlotQueryEmbeddings(mainProduct, mainProfile, targetSlots, mainColorName, uiStyle);
    if (localEmb) {
      return { embeddings: localEmb, mode: 'local', model: outfitEngine.LOCAL_EMBEDDING_MODEL };
    }
  }
  return { embeddings: null, mode: 'none', model: '' };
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

function summarizeScoreHighlights(mainProf, matchProfiles, matchProducts, mainProduct, mc, matchColors, marginPct, style) {
  const notes = [];
  const slots = [mainProf.wearSlot].concat(matchProfiles.map((pr) => pr.wearSlot));
  if (outfitEngine.areWearSlotsHarmonious(slots)) {
    notes.push('部位互补');
  }
  const allSeasonOk = matchProfiles.every((pr) => outfitEngine.areSeasonsCompatible(mainProf.season, pr.season));
  if (allSeasonOk) {
    notes.push(`${outfitEngine.SEASON_LABELS[mainProf.season] || '四季'}适配`);
  }
  const mainTags = new Set(mainProf.styleTags || []);
  const styleHit = matchProfiles.some((pr) => (pr.styleTags || []).some((t) => mainTags.has(t)));
  if (styleHit) {
    const shared = (mainProf.styleTags || []).find((t) => matchProfiles.some((pr) => (pr.styleTags || []).includes(t)));
    notes.push(`${outfitEngine.STYLE_LABELS[shared] || '风格'}一致`);
  }
  if (mainProf.pattern === 'bold' && matchProfiles.every((pr) => pr.pattern === 'solid')) {
    notes.push('繁简互补');
  }
  const mainColorFam = outfitEngine.extractPrimaryColorFamily(mainProduct, mc && mc.name);
  const colorOk = matchProducts.some((p, i) => {
    const cObj = matchColors[i];
    const fam = outfitEngine.normalizeColorFamily(cObj && cObj.name) || matchProfiles[i].primaryColor;
    return outfitEngine.colorFamilyHarmonyScore(mainColorFam, fam) >= 10;
  });
  if (colorOk) notes.push('色系和谐');
  if (style === 'margin' || marginPct >= 45) notes.push(`毛利 ${marginPct.toFixed(0)}%`);
  return notes.slice(0, 4);
}

function buildPlanObject({
  mainProduct,
  mainColor,
  mainProfile,
  matchProducts,
  matchColors,
  matchSlots,
  rate,
  outfitLooks,
  allowMale,
  rawScore,
  name,
  tags,
  reason,
  recipeLabel,
  aiMode,
  model,
  style,
  scoreBreakdown
}) {
  const mc = mainColor || defaultColorOf(mainProduct);
  const mcName = mc ? mc.name : '';
  const matchPids = matchProducts.map((p) => Number(p.id));
  const matchColorMap = {};
  const matchItems = matchProducts.map((p, idx) => {
    const cObj = matchColors[idx] || pickHarmoniousColor(p, mcName) || defaultColorOf(p);
    matchColorMap[p.id] = cObj;
    const slot = matchSlots[idx] || outfitEngine.getProfileFromProduct(p).wearSlot;
    return {
      pid: Number(p.id),
      slot,
      role: outfitEngine.WEAR_SLOT_LABELS[slot] || `搭配 ${idx + 1}`,
      color: cObj
    };
  });

  const listTotal = Math.round(
    sellPriceOf(mainProduct, mc) +
    matchItems.reduce((sum, it, i) => sum + sellPriceOf(matchProducts[i], it.color), 0)
  );
  const costTotal = Math.round(
    (Number(mainProduct.costTwd) || 0) +
    matchProducts.reduce((sum, p) => sum + (Number(p.costTwd) || 0), 0)
  );
  const bundlePrice = Math.round((listTotal * rate) / 10) * 10;
  const saving = Math.max(0, listTotal - bundlePrice);
  const marginPct = bundlePrice > 0 ? ((bundlePrice - costTotal) / bundlePrice) * 100 : 0;
  const outfitGender = resolveOutfitGender(mainProduct, matchProducts);
  const look = resolveLookUrl(outfitLooks, [mainProduct.id].concat(matchPids));
  const matchProfiles = matchProducts.map((p) => outfitEngine.getProfileFromProduct(p));
  const highlights = summarizeScoreHighlights(
    mainProfile,
    matchProfiles,
    matchProducts,
    mainProduct,
    mc,
    matchItems.map((it) => it.color),
    marginPct,
    style
  );

  // Normalize combo score into 62..99 display range
  let displayScore = Number(rawScore);
  if (!Number.isFinite(displayScore)) displayScore = 88;
  if (style === 'margin' && aiMode === 'rule') {
    displayScore = Math.round(58 + marginPct * 0.72 + Math.min(10, Math.max(0, (displayScore - 60) * 0.2)));
  } else if (aiMode === 'rule') {
    displayScore = Math.round(58 + Math.min(39, Math.max(0, (displayScore - 35) * 0.45)));
  }
  displayScore = Math.max(62, Math.min(99, displayScore));

  const colorPair = [mc && mc.name].concat(matchItems.map((it) => it.color && it.color.name)).filter(Boolean).join(' + ');
  const finalRecipeLabel = recipeLabel || outfitEngine.formatRecipeLabel(mainProfile.wearSlot, matchItems.map((it) => it.slot));
  const defaultTitle = `${mcName ? mcName + ' · ' : ''}${matchProducts.slice(0, 2).map((p) => p.title.slice(0, 6)).join('×')}套装`;
  const finalReason = reason ||
    `全池分槽优选（${finalRecipeLabel}）：${highlights.join(' · ') || genderOutfitLabelZh(outfitGender)}，配色「${colorPair || '默认'}」，毛利 ${marginPct.toFixed(1)}%，省 NT$${saving}。`;

  const firstItem = matchItems[0] || null;
  const secondItem = matchItems[1] || null;

  return {
    id: `${mainProduct.id}_${mc ? mc.id + '_' : ''}${matchPids.join('_')}`,
    name: sanitizeOutfitName(name || defaultTitle, outfitGender, allowMale),
    score: displayScore,
    tags: Array.isArray(tags) && tags.length
      ? tags.slice(0, 3).map(String)
      : [genderOutfitLabelZh(outfitGender)].concat(highlights.slice(0, 2)).slice(0, 3),
    highlights,
    recipeLabel: finalRecipeLabel,
    reason: finalReason,
    outfitGender,
    mainPid: Number(mainProduct.id),
    mainColor: mc,
    mainSlot: mainProfile.wearSlot,
    mainRole: outfitEngine.WEAR_SLOT_LABELS[mainProfile.wearSlot] || '主品',
    outerPid: firstItem ? firstItem.pid : null,
    outerColor: firstItem ? firstItem.color : null,
    outerRole: firstItem ? firstItem.role : '搭配 1',
    shoePid: secondItem ? secondItem.pid : null,
    shoeColor: secondItem ? secondItem.color : null,
    shoeRole: secondItem ? secondItem.role : '搭配 2',
    matchPids,
    matchColors: matchColorMap,
    matchItems,
    listTotal,
    costTotal,
    bundlePrice,
    saving,
    marginPct,
    lookUrl: look.url,
    lookKey: look.key,
    scoreBreakdown: scoreBreakdown || null,
    aiMode,
    model: model || ''
  };
}

function selectDiverseTopCombos(combos, limit = 3) {
  const picked = [];
  const usedPids = {};
  const usedRecipes = {};
  const pool = combos.slice();
  while (picked.length < limit && pool.length) {
    let bestIdx = -1;
    let bestEff = -Infinity;
    for (let i = 0; i < pool.length; i++) {
      const c = pool[i];
      const dupItemPen = c.matchPids.reduce((s, id) => s + (usedPids[id] || 0) * 14, 0);
      const dupRecPen = (usedRecipes[c.recipeLabel] || 0) * 8;
      const eff = c.comboScore - dupItemPen - dupRecPen;
      if (eff > bestEff) {
        bestEff = eff;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) break;
    const chosen = pool.splice(bestIdx, 1)[0];
    picked.push(chosen);
    usedRecipes[chosen.recipeLabel] = (usedRecipes[chosen.recipeLabel] || 0) + 1;
    chosen.matchPids.forEach((id) => { usedPids[id] = (usedPids[id] || 0) + 1; });
  }
  return picked;
}

function computeRulePlans({
  mainProduct,
  mainColor,
  recall,
  hydratedById,
  style,
  rate,
  matchCount = 2,
  allowMale = false,
  outfitLooks = {}
}) {
  const mc = mainColor || defaultColorOf(mainProduct);
  const mcName = mc ? mc.name : '';

  const combos = outfitEngine.buildRecipeCombinations({
    mainProduct,
    mainProfile: recall.mainProfile,
    recipes: recall.recipes,
    recalledBySlot: recall.recalledBySlot,
    recalledFlat: recall.recalledFlat,
    matchCount,
    maxCombos: 48,
    allowMale
  });

  const diverse = selectDiverseTopCombos(combos, 3);
  return diverse.map((combo) => {
    const matchProducts = combo.matchPids.map((id) => hydratedById.get(id)).filter(Boolean);
    if (matchProducts.length !== matchCount) return null;
    const matchColors = matchProducts.map((p) => pickHarmoniousColor(p, mcName) || defaultColorOf(p));
    return buildPlanObject({
      mainProduct,
      mainColor: mc,
      mainProfile: recall.mainProfile,
      matchProducts,
      matchColors,
      matchSlots: combo.recipeSlots,
      rate,
      outfitLooks,
      allowMale,
      rawScore: combo.comboScore,
      recipeLabel: combo.recipeLabel,
      aiMode: 'rule',
      style,
      scoreBreakdown: combo.matchEntries.map((e) => ({
        pid: e.id,
        slot: e.slot,
        score: e.score,
        ...e.breakdown
      }))
    });
  }).filter(Boolean);
}

function sanitizeOutfitName(name, outfitGender, allowMale) {
  let s = String(name || '').trim();
  if (!s) return '';
  if (outfitGender === 'female' || !allowMale) {
    s = s.replace(/男士|男装|男裝|型男|男款/g, '女士');
  }
  return s.slice(0, 40);
}

function formatSlotCatalogForPrompt(recalledBySlot, hydratedById, perSlotCap = 10) {
  const blocks = [];
  for (const [slot, entries] of Object.entries(recalledBySlot || {})) {
    if (!entries || !entries.length) continue;
    const slotZh = outfitEngine.WEAR_SLOT_LABELS[slot] || slot;
    const lines = entries.slice(0, perSlotCap).map((e) => {
      const p = hydratedById.get(e.id) || e.product;
      const prof = e.profile;
      const colors = colorOptionsOf(p).slice(0, 6).map((c) => `${c.name}(库存${c.stock})`).join('/');
      const stylesZh = (prof.styleTags || []).map((t) => outfitEngine.STYLE_LABELS[t] || t).join('/');
      return `- ID:${p.id} | 粗排:${e.score} | 性别:${genderLabelZh(detectProductGender(p))} | 季节:${outfitEngine.SEASON_LABELS[prof.season] || prof.season} | 风格:${stylesZh} | 图案:${outfitEngine.PATTERN_LABELS[prof.pattern] || prof.pattern} | 版型:${outfitEngine.FIT_LABELS[prof.fitType] || prof.fitType} | 标题:${p.title} | 售价:${sellPriceOf(p)} | 成本:${p.costTwd || 0} | 颜色:[${colors}]`;
    });
    blocks.push(`【${slotZh}（全池海选 Top ${lines.length}）】\n${lines.join('\n')}`);
  }
  return blocks.join('\n\n');
}

async function recommendPlans({
  aiConfig,
  mainProduct,
  mainColor,
  allProducts,
  candidatePool,
  hydrateByIdsFn,
  coPairCounts,
  models,
  bundleCfg,
  style = 'commute',
  rate,
  setSize = 3,
  scope = 'all',
  skipSoldOut = true,
  matchPrefSize = true,
  useVision = false
}) {
  const pieceCount = Math.max(2, Math.min(5, Math.floor(Number(setSize) || 3)));
  const matchCount = pieceCount - 1;
  const justSoldOut = new Set((bundleCfg && Array.isArray(bundleCfg.justSoldOut) ? bundleCfg.justSoldOut : []).map(Number));
  const sizePref = bundleCfg && bundleCfg.user && bundleCfg.user.sizePref;
  const outfitLooks = (bundleCfg && bundleCfg.outfitLooks) || {};
  const effectiveRate = Number(rate) || (bundleCfg && bundleCfg.bundle && Number(bundleCfg.bundle.rate)) || 0.8;
  const mc = mainColor || defaultColorOf(mainProduct);
  const mcName = mc ? mc.name : '';
  const mainGender = detectProductGender(mainProduct);
  const allowMale = Array.isArray(models) && models.length ? hasEnabledMaleModel(models) : false;
  const mainProfile = outfitEngine.getProfileFromProduct(mainProduct);
  const rawPool = Array.isArray(candidatePool) ? candidatePool : (Array.isArray(allProducts) ? allProducts : []);

  // Complementary embedding recall (live AI embedding if pool & scene ready, else zero-cost local fashion semantic vectors)
  const targetSlots = outfitEngine.getAllTargetSlotsForMain(mainProfile.wearSlot, matchCount);
  const embTarget = resolvePoolEmbeddingTarget(rawPool, aiConfig);
  const embQuery = await buildSlotQueryEmbeddings(aiConfig, mainProduct, mainProfile, targetSlots, mcName, style, embTarget);
  const slotQueryEmbeddings = embQuery.embeddings;
  const embeddingMode = slotQueryEmbeddings ? embQuery.mode : 'none';
  const embeddingModel = slotQueryEmbeddings ? embQuery.model : '';
  const embeddingUsed = Boolean(slotQueryEmbeddings);

  // Stage 1 + 2: Full-pool hard filtering & per-slot multi-factor recall (zero truncation!)
  let recall = outfitEngine.recallCandidatesBySlot({
    mainProduct,
    mainColorName: mcName,
    poolProducts: rawPool,
    matchCount,
    targetStyle: style,
    allowMale,
    skipSoldOut,
    justSoldOut,
    perSlotLimit: 14,
    coPairCounts,
    slotQueryEmbeddings,
    expectedEmbeddingModel: embeddingModel
  });

  // Relax stock constraint only if full-pool hard filter returned fewer items than needed
  if (recall.recalledFlat.length < matchCount && skipSoldOut) {
    recall = outfitEngine.recallCandidatesBySlot({
      mainProduct,
      mainColorName: mcName,
      poolProducts: rawPool,
      matchCount,
      targetStyle: style,
      allowMale,
      skipSoldOut: false,
      justSoldOut: new Set(),
      perSlotLimit: 14,
      coPairCounts,
      slotQueryEmbeddings,
      expectedEmbeddingModel: embeddingModel
    });
  }

  // Hydrate full SKU & color data ONLY for the recalled shortlist
  const hydratedById = new Map();
  hydratedById.set(Number(mainProduct.id), mainProduct);
  if (typeof hydrateByIdsFn === 'function' && recall.recalledIds.length) {
    const fullShortlist = hydrateByIdsFn(recall.recalledIds);
    for (const p of fullShortlist) hydratedById.set(Number(p.id), p);
  } else {
    for (const p of rawPool) {
      if (p && recall.recalledIds.includes(Number(p.id))) hydratedById.set(Number(p.id), p);
    }
  }

  // Apply preferred-size filter on hydrated shortlist if enough items remain
  if (matchPrefSize && sizePref) {
    const prefFilteredBySlot = {};
    const prefFilteredFlat = [];
    for (const [slot, arr] of Object.entries(recall.recalledBySlot)) {
      const kept = arr.filter((e) => {
        const hp = hydratedById.get(e.id);
        return hp ? hasPrefSizeStock(hp, sizePref) : true;
      });
      prefFilteredBySlot[slot] = kept.length ? kept : arr;
      prefFilteredBySlot[slot].forEach((e) => prefFilteredFlat.push(e));
    }
    if (prefFilteredFlat.length >= matchCount) {
      recall = Object.assign({}, recall, {
        recalledBySlot: prefFilteredBySlot,
        recalledFlat: prefFilteredFlat
      });
    }
  }

  const rulePlans = computeRulePlans({
    mainProduct,
    mainColor: mc,
    recall,
    hydratedById,
    style,
    rate: effectiveRate,
    matchCount,
    allowMale,
    outfitLooks
  });

  const mainProfileSummary = {
    wearSlot: mainProfile.wearSlot,
    wearSlotLabel: outfitEngine.WEAR_SLOT_LABELS[mainProfile.wearSlot] || mainProfile.wearSlot,
    season: mainProfile.season,
    seasonLabel: outfitEngine.SEASON_LABELS[mainProfile.season] || mainProfile.season,
    styleTags: mainProfile.styleTags,
    styleLabels: (mainProfile.styleTags || []).map((t) => outfitEngine.STYLE_LABELS[t] || t),
    pattern: mainProfile.pattern,
    patternLabel: outfitEngine.PATTERN_LABELS[mainProfile.pattern] || mainProfile.pattern,
    fitType: mainProfile.fitType,
    fitLabel: outfitEngine.FIT_LABELS[mainProfile.fitType] || mainProfile.fitType,
    primaryColor: outfitEngine.extractPrimaryColorFamily(mainProduct, mcName) || mainProfile.primaryColor || ''
  };

  const recallStats = {
    scope,
    scannedCount: recall.stats.scannedCount,
    hardPassedCount: recall.stats.hardPassedCount,
    recalledCount: recall.stats.recalledCount,
    semanticScoredCount: recall.stats.semanticScoredCount || 0,
    slotCounts: recall.stats.slotCounts,
    embeddingUsed,
    embeddingMode,
    embeddingModel
  };

  const embTagZh = embeddingUsed
    ? (embeddingMode === 'live' ? ` + AI向量召回(${recallStats.semanticScoredCount}命中)` : ` + 本地语义向量召回(${recallStats.semanticScoredCount}命中)`)
    : '';

  const collectReferencedProducts = (planList) => {
    const out = [];
    const seen = new Set();
    const pushP = (id) => {
      const n = Number(id);
      if (!n || seen.has(n)) return;
      const p = hydratedById.get(n);
      if (p) {
        seen.add(n);
        out.push(p);
      }
    };
    pushP(mainProduct.id);
    for (const pl of (planList || [])) {
      (pl.matchPids || []).forEach(pushP);
    }
    return out;
  };

  if (!aiConfig || !aiConfig.enabled || !aiConfig.apiKey || !aiConfig.scenes.create_plan.enabled) {
    return {
      ok: true,
      mode: 'rule',
      mainProfile: mainProfileSummary,
      recallStats,
      visionUsed: false,
      embeddingUsed,
      embeddingMode,
      embeddingModel,
      notice: !aiConfig || !aiConfig.enabled
        ? `已从全池 ${recallStats.scannedCount} 款中按部位槽位/季节/风格/色系/库存${embTagZh}粗排召回 ${recallStats.recalledCount} 款并由规则引擎精选（AI 中转站未启用）`
        : (!aiConfig.scenes.create_plan.enabled
          ? `新建套装 AI 场景已关闭，已从全池 ${recallStats.scannedCount} 款海选召回${embTagZh}并由规则引擎精选`
          : `未配置 API Key，已从全池 ${recallStats.scannedCount} 款海选召回${embTagZh}并由规则引擎精选`),
      plans: rulePlans,
      referencedProducts: collectReferencedProducts(rulePlans)
    };
  }

  // Stage 3: Slot-grouped LLM (or Multimodal Vision) Reranking
  const catalogBySlot = formatSlotCatalogForPrompt(recall.recalledBySlot, hydratedById, 10);
  const legalRecipesText = recall.recipes
    .slice(0, 5)
    .map((r) => outfitEngine.formatRecipeLabel(mainProfile.wearSlot, r))
    .join(' / ');

  const genderPromptRule = allowMale
    ? '性别约束（硬性）：严禁混搭男装与女装！男款主品仅配男款或中性款，女款主品仅配女款或中性款；中性主品所选搭配品之间也不得同时含男款与女款。'
    : '性别约束（硬性）：本店以女装为主营（模特库仅启女模），严禁混入男款，也严禁方案名含「男士/男装/型男」。';

  const idPlaceholder = Array.from({ length: matchCount }, (_, i) => `商品ID${i + 1}`).join(',');
  const colorPlaceholder = Array.from({ length: matchCount }, (_, i) => `"颜色${i + 1}"`).join(',');

  const prompt = [
    `主商品：ID:${mainProduct.id}，性别:${genderLabelZh(mainGender)}，部位:${mainProfileSummary.wearSlotLabel}，季节:${mainProfileSummary.seasonLabel}，风格:${mainProfileSummary.styleLabels.join('/')}，图案:${mainProfileSummary.patternLabel}，版型:${mainProfileSummary.fitLabel}，主选颜色:${mcName || '默认'}，售价:NT$${sellPriceOf(mainProduct, mc)}，标题:${mainProduct.title}`,
    `搭配要求：从下方全库海选出的分槽候选中，为主商品选出恰好 ${matchCount} 件不同搭配品，组成 3 套差异化的「${pieceCount}件套」最优方案（目标风格：${style}，折扣率：${effectiveRate}）。`,
    `推荐合法槽位配方（必须避免同部位冲突，如连衣裙不可配下装、不可出现两双鞋或两件同位上衣）：${legalRecipesText}`,
    genderPromptRule,
    '穿搭审美要求：季节兼容（严禁夏装配冬装）、风格统一、色彩和谐、繁简互补（主品印花优先配纯色基础款）、版型平衡（上松下紧/上紧下松）、兼顾毛利与库存。3 套方案应尽量覆盖不同搭配风格或不同槽位组合。',
    `以下候选池已由全库 ${recallStats.scannedCount} 款商品分槽海选出高分 Top 候选：\n${catalogBySlot}`,
    `严格只输出 JSON 数组，不要输出任何额外文字（每套 matchPids 长度必须严格等于 ${matchCount}）：`,
    `[{"name":"方案名(14字内)","matchPids":[${idPlaceholder}],"matchColors":[${colorPlaceholder}],"tags":["标签1","标签2","标签3"],"score":95,"reason":"简短专业搭配理由(强调部位/季节/风格/色系协调点)"}]`
  ].filter(Boolean).join('\n\n');

  const sysPrompt = '你是资深电商服装搭配总监，从已分槽海选的真实候选池中精选最优套装。只能使用给定候选池中的真实 ID，严守部位互斥、季节兼容与男女装隔离，只返回合法 JSON 数组。';

  let res;
  if (useVision && isVisionChatModel(aiConfig.scenes.create_plan.model)) {
    // Attach main image + top candidate images per slot (up to 8 images total) for visual rerank
    const visionRefs = [];
    const mainImg = resolveProductRefImageUrl(mainProduct, mc);
    if (mainImg) visionRefs.push({ url: mainImg, label: `主商品 #${mainProduct.id}` });
    const slotKeys = Object.keys(recall.recalledBySlot);
    let round = 0;
    while (visionRefs.length < 8 && round < 4) {
      let pushed = false;
      for (const sk of slotKeys) {
        const entry = recall.recalledBySlot[sk] && recall.recalledBySlot[sk][round];
        if (entry) {
          const hp = hydratedById.get(entry.id) || entry.product;
          const u = resolveProductRefImageUrl(hp, pickHarmoniousColor(hp, mcName) || defaultColorOf(hp));
          if (u && !visionRefs.some((x) => x.url === u)) {
            visionRefs.push({ url: u, label: `候选 #${hp.id} (${outfitEngine.WEAR_SLOT_LABELS[sk] || sk})` });
            pushed = true;
          }
          if (visionRefs.length >= 8) break;
        }
      }
      if (!pushed) break;
      round++;
    }
    res = await callVisionChatScene(aiConfig, 'create_plan', prompt, sysPrompt, visionRefs);
  } else {
    res = await callChatScene(aiConfig, 'create_plan', prompt, sysPrompt);
  }

  if (!res.ok || res.mode !== 'live') {
    return {
      ok: true,
      mode: 'rule',
      mainProfile: mainProfileSummary,
      recallStats,
      visionUsed: false,
      embeddingUsed,
      embeddingMode,
      embeddingModel,
      notice: `AI 调用失败（${res.error || res.message}），已降级为全池规则引擎精选`,
      plans: rulePlans,
      referencedProducts: collectReferencedProducts(rulePlans)
    };
  }

  const parsed = extractJsonFromText(res.content);
  const plans = [];
  const usedSetKeys = new Set();

  if (Array.isArray(parsed)) {
    for (const item of parsed) {
      const mIds = Array.isArray(item.matchPids)
        ? item.matchPids.map(Number).filter((id) => id !== Number(mainProduct.id) && hydratedById.has(id) && isGenderCompatible(mainGender, detectProductGender(hydratedById.get(id)), { allowMale }))
        : [];
      const uniq = [...new Set(mIds)].slice(0, matchCount);
      if (uniq.length !== matchCount) continue;
      const matchProds = uniq.map((id) => hydratedById.get(id));
      if (!isOutfitGenderConsistent([mainProduct].concat(matchProds))) continue;

      const matchProfs = matchProds.map((p) => outfitEngine.getProfileFromProduct(p));
      const allSlots = [mainProfile.wearSlot].concat(matchProfs.map((pr) => pr.wearSlot));
      if (!outfitEngine.areWearSlotsHarmonious(allSlots)) continue;
      if (matchProfs.some((pr) => !outfitEngine.areSeasonsCompatible(mainProfile.season, pr.season))) continue;

      const setKey = outfitSetKey(mainProduct.id, uniq);
      if (usedSetKeys.has(setKey)) continue;
      usedSetKeys.add(setKey);

      const cNames = Array.isArray(item.matchColors) ? item.matchColors : [];
      const matchColors = matchProds.map((p, idx) => (
        (cNames[idx] && colorOptionsOf(p).find((o) => o.name.includes(cNames[idx]))) ||
        pickHarmoniousColor(p, mcName) ||
        defaultColorOf(p)
      ));

      plans.push(buildPlanObject({
        mainProduct,
        mainColor: mc,
        mainProfile,
        matchProducts: matchProds,
        matchColors,
        matchSlots: matchProfs.map((pr) => pr.wearSlot),
        rate: effectiveRate,
        outfitLooks,
        allowMale,
        rawScore: Number(item.score) || 92,
        name: item.name,
        tags: item.tags,
        reason: String(item.reason || ''),
        aiMode: 'live',
        model: res.model,
        style
      }));
      if (plans.length >= 3) break;
    }
  }

  // Backfill to 3 plans from full-pool rule engine if LLM returned fewer valid plans
  for (const rp of rulePlans) {
    if (plans.length >= 3) break;
    const sk = outfitSetKey(mainProduct.id, rp.matchPids);
    if (usedSetKeys.has(sk)) continue;
    usedSetKeys.add(sk);
    plans.push(rp);
  }

  if (!plans.length) {
    return {
      ok: true,
      mode: 'rule',
      mainProfile: mainProfileSummary,
      recallStats,
      visionUsed: false,
      embeddingUsed,
      embeddingMode,
      embeddingModel,
      notice: `AI 返回内容未通过部位/季节/性别校验（${res.model}），已降级为全池规则引擎精选`,
      plans: rulePlans,
      referencedProducts: collectReferencedProducts(rulePlans)
    };
  }

  const finalPlans = plans.slice(0, 3);
  return {
    ok: true,
    mode: finalPlans.some((p) => p.aiMode === 'live') ? 'live' : 'rule',
    model: res.model,
    latencyMs: res.latencyMs,
    visionUsed: Boolean(res.visionUsed),
    visionImageCount: res.visionImageCount || 0,
    embeddingUsed,
    embeddingMode,
    embeddingModel,
    mainProfile: mainProfileSummary,
    recallStats,
    plans: finalPlans,
    referencedProducts: collectReferencedProducts(finalPlans)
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

  const mainProf = outfitEngine.getProfileFromProduct(mp);
  const matchProfs = matchPids.map((id) => outfitEngine.getProfileFromProduct(byId.get(id)));
  const allSlots = [mainProf.wearSlot].concat(matchProfs.map((pr) => pr.wearSlot));

  let score = 0;

  // Fine-grained wear-slot harmony carries top weight (prevents dress+pants, 2 shoes, 2 same tops)
  const distinctSlots = new Set(allSlots.filter((s) => s && s !== 'other'));
  if (outfitEngine.areWearSlotsHarmonious(allSlots)) {
    score += distinctSlots.size >= 4 ? 78 : (distinctSlots.size === 3 ? 66 : (distinctSlots.size === 2 ? 38 : 10));
  } else {
    score -= 120;
  }

  // Season compatibility across all items in the outfit
  for (let i = 0; i < matchProfs.length; i++) {
    const sScore = outfitEngine.seasonScore(mainProf.season, matchProfs[i].season);
    score += sScore < 0 ? -80 : sScore;
    for (let j = i + 1; j < matchProfs.length; j++) {
      if (!outfitEngine.areSeasonsCompatible(matchProfs[i].season, matchProfs[j].season)) score -= 60;
    }
  }

  // Style overlap, pattern balance (繁简互补), fit balance (上松下紧), price-band anchoring
  const mainTags = new Set(mainProf.styleTags || []);
  const mPrice = sellPriceOf(mp, mainColor);
  for (let i = 0; i < matchPids.length; i++) {
    const pObj = byId.get(matchPids[i]);
    if (!pObj) continue;
    const pr = matchProfs[i];
    const sharedStyles = (pr.styleTags || []).filter((t) => mainTags.has(t)).length;
    score += sharedStyles >= 2 ? 12 : (sharedStyles === 1 ? 8 : ((pr.styleTags || []).includes('casual') ? 2 : -4));

    if (mainProf.pattern === 'bold') {
      score += pr.pattern === 'solid' ? 9 : (pr.pattern === 'bold' ? -16 : 1);
    } else if (mainProf.pattern === 'subtle' && pr.pattern === 'bold') {
      score -= 8;
    }

    const isTopBottom =
      ((mainProf.wearSlot === 'top_inner' || mainProf.wearSlot === 'outerwear') && pr.wearSlot === 'bottom') ||
      (mainProf.wearSlot === 'bottom' && (pr.wearSlot === 'top_inner' || pr.wearSlot === 'outerwear'));
    if (isTopBottom) {
      if ((mainProf.fitType === 'loose' && pr.fitType === 'slim') || (mainProf.fitType === 'slim' && pr.fitType === 'loose')) score += 6;
    }

    const cPrice = sellPriceOf(pObj, matchColors && matchColors[matchPids[i]]);
    if (mPrice > 0 && cPrice > 0) {
      const ratio = cPrice / mPrice;
      if (ratio >= 0.45 && ratio <= 1.85) score += 7;
      else if (ratio < 0.2 || ratio > 3.5) score -= 10;
    }
  }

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
      if (pObj && isNonWearableConsumable(pObj)) score -= 120;
    }
  }

  // Prefer core apparel as the hero piece when present in the target scope
  if (['top_inner', 'outerwear', 'onepiece', 'bottom'].includes(mainProf.wearSlot)) score += 12;
  else if (targetHasApparel && mainProf.wearSlot === 'bag') score -= 4;

  // Color harmony between hero and matched items
  const mcName = mainColor ? mainColor.name : '';
  const mainFam = outfitEngine.extractPrimaryColorFamily(mp, mcName);
  let allInStock = totalStockOf(mp) > 0;
  let totalPrice = sellPriceOf(mp, mainColor);
  let stockSum = totalStockOf(mp);
  for (let i = 0; i < matchPids.length; i++) {
    const mpid = matchPids[i];
    const pObj = byId.get(mpid);
    if (!pObj) continue;
    const st = totalStockOf(pObj);
    if (st <= 0) allInStock = false;
    stockSum += st;
    const cObj = matchColors && matchColors[mpid];
    totalPrice += sellPriceOf(pObj, cObj);
    const cFam = outfitEngine.normalizeColorFamily(cObj && cObj.name) || matchProfs[i].primaryColor;
    score += Math.max(colorHarmonyScore(mcName, cObj ? cObj.name : ''), outfitEngine.colorFamilyHarmonyScore(mainFam, cFam));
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

function buildBestScoredCandidates({ targets, candidateIdsFor, byId, matchCount = 2, recallsByMainPid = null, allowMale = false }) {
  const targetHasApparel = targets.some((p) => {
    const sl = outfitEngine.getProfileFromProduct(p).wearSlot;
    return sl === 'top_inner' || sl === 'outerwear' || sl === 'onepiece' || sl === 'bottom';
  });
  const baseCandidates = [];
  const colorVariantCandidates = [];

  for (const mp of targets) {
    const mainPid = Number(mp.id);
    const cat = catOf(mp);
    const allMainColors = colorOptionsOf(mp);
    const inStockMainColors = allMainColors.filter((o) => o.stock > 0);
    const mainColorPool = inStockMainColors.length ? inStockMainColors : (allMainColors.length ? allMainColors : [null]);
    const primaryColor = mainColorPool[0];

    let comboItems = [];
    const recall = recallsByMainPid && recallsByMainPid.get(mainPid);
    if (recall && recall.recalledFlat && recall.recalledFlat.length >= matchCount) {
      const recipeCombos = outfitEngine.buildRecipeCombinations({
        mainProduct: mp,
        mainProfile: recall.mainProfile,
        recipes: recall.recipes,
        recalledBySlot: recall.recalledBySlot,
        recalledFlat: recall.recalledFlat,
        matchCount,
        maxCombos: 30,
        allowMale
      });
      comboItems = recipeCombos
        .map((c) => ({ matchPids: c.matchPids, recipeLabel: c.recipeLabel, recipeBonus: Math.round((c.comboScore || 0) * 0.35) }))
        .filter((c) => c.matchPids.every((id) => byId.has(id)));
    }
    if (!comboItems.length && typeof candidateIdsFor === 'function') {
      const candidateIds = candidateIdsFor(mainPid);
      if (!candidateIds.length) continue;
      comboItems = buildCandidateMatchCombos(candidateIds, cat, byId, 24, mp, matchCount)
        .map((arr) => ({ matchPids: arr, recipeLabel: '', recipeBonus: 0 }));
    }

    for (const item of comboItems) {
      const combo = item.matchPids;
      const matchColors = pickMatchColorsForCombo(combo, primaryColor, byId, 0);
      const baseScore = scoreOutfitCandidate(mp, primaryColor, combo, matchColors, byId, targetHasApparel) + (item.recipeBonus || 0);
      baseCandidates.push({
        mainPid,
        mp,
        mainColor: primaryColor,
        matchPids: combo.slice(),
        matchColors,
        recipeLabel: item.recipeLabel || '',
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
          recipeLabel: item.recipeLabel || '',
          baseScore: scoreOutfitCandidate(mp, altMc, combo, altMatchColors, byId, targetHasApparel) + (item.recipeBonus || 0) - 2,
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

async function batchPairProducts({
  aiConfig,
  targets,
  scope,
  listPids,
  allProducts,
  candidatePool,
  hydrateByIdsFn,
  coPairCounts,
  extLibPids,
  models,
  bundleCfg,
  imageMode,
  totalCount,
  countPerProduct,
  setSize,
  nextCodeFn
}) {
  const outfitLooks = (bundleCfg && bundleCfg.outfitLooks) || {};
  const justSoldOut = new Set((bundleCfg && Array.isArray(bundleCfg.justSoldOut) ? bundleCfg.justSoldOut : []).map(Number));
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
  const scopeLabelZh = scope === 'all' ? '全库候选池' : (scope === 'extended' ? '扩展搭配库' : '当前列表');

  // Build effective candidate pool across the ENTIRE selected scope (no arbitrary 160/30 truncation!)
  let rawPool;
  if (Array.isArray(candidatePool) && candidatePool.length) {
    rawPool = candidatePool;
  } else {
    const legacyAll = Array.isArray(allProducts) ? allProducts : [];
    const legacyById = new Map(legacyAll.map((p) => [Number(p.id), p]));
    if (scope === 'list' && Array.isArray(listPids) && listPids.length) {
      rawPool = listPids.map((id) => legacyById.get(Number(id))).filter(Boolean);
    } else if (scope === 'extended' && Array.isArray(extLibPids) && extLibPids.length) {
      rawPool = extLibPids.map((id) => legacyById.get(Number(id))).filter(Boolean);
    } else {
      rawPool = legacyAll;
    }
  }

  // Complementary embedding recall for batch pairing (single batched live call or synchronous local vectors)
  const embTarget = resolvePoolEmbeddingTarget(rawPool, aiConfig);
  const slotEmbByMainPid = new Map();
  let batchEmbMode = 'none';
  let batchEmbModel = '';
  const targetMetaList = targets.map((mp) => {
    const mpid = Number(mp.id);
    const mpProf = outfitEngine.getProfileFromProduct(mp);
    const mc = defaultColorOf(mp);
    const mcName = mc ? mc.name : '';
    const tSlots = outfitEngine.getAllTargetSlotsForMain(mpProf.wearSlot, matchCount);
    return { mp, mpid, mpProf, mc, mcName, tSlots };
  });

  if (embTarget.mode === 'live') {
    const queryTextToIdx = new Map();
    const uniqueQueries = [];
    const bindings = [];
    for (const tm of targetMetaList) {
      for (const slot of tm.tSlots) {
        const qText = outfitEngine.buildSlotComplementaryQuery(tm.mp, tm.mpProf, slot, tm.mcName, '');
        let qIdx = queryTextToIdx.get(qText);
        if (qIdx == null) {
          if (uniqueQueries.length >= 48) continue;
          qIdx = uniqueQueries.length;
          queryTextToIdx.set(qText, qIdx);
          uniqueQueries.push(qText);
        }
        bindings.push({ mpid: tm.mpid, slot, qIdx });
      }
    }
    if (uniqueQueries.length) {
      const embRes = await callEmbeddingScene(aiConfig, uniqueQueries);
      if (embRes.ok && Array.isArray(embRes.embeddings)) {
        for (const b of bindings) {
          const vec = embRes.embeddings[b.qIdx];
          if (!Array.isArray(vec) || !vec.length) continue;
          if (!slotEmbByMainPid.has(b.mpid)) slotEmbByMainPid.set(b.mpid, {});
          slotEmbByMainPid.get(b.mpid)[b.slot] = vec;
        }
        if (slotEmbByMainPid.size > 0) {
          batchEmbMode = 'live';
          batchEmbModel = embRes.model || embTarget.model || '';
        }
      }
    }
  }
  if (batchEmbMode === 'none' && (embTarget.mode === 'local' || (embTarget.mode === 'live' && embTarget.localCount > 0))) {
    for (const tm of targetMetaList) {
      const localMap = buildLocalSlotQueryEmbeddings(tm.mp, tm.mpProf, tm.tSlots, tm.mcName, '');
      if (localMap) slotEmbByMainPid.set(tm.mpid, localMap);
    }
    if (slotEmbByMainPid.size > 0) {
      batchEmbMode = 'local';
      batchEmbModel = outfitEngine.LOCAL_EMBEDDING_MODEL;
    }
  }

  // Stage 1 + 2: Full-pool per-slot recall for EVERY target product
  const recallsByMainPid = new Map();
  const shortlistedIdSet = new Set();
  const shortlistedBestScore = new Map();
  let totalScannedMax = rawPool.length;
  let totalSemanticScored = 0;
  for (const tm of targetMetaList) {
    const { mp, mpid, mcName } = tm;
    const slotQueryEmbeddings = slotEmbByMainPid.get(mpid) || null;
    let rec = outfitEngine.recallCandidatesBySlot({
      mainProduct: mp,
      mainColorName: mcName,
      poolProducts: rawPool,
      matchCount,
      allowMale,
      skipSoldOut: true,
      justSoldOut,
      perSlotLimit: 10,
      coPairCounts,
      slotQueryEmbeddings,
      expectedEmbeddingModel: batchEmbModel
    });
    if (rec.recalledFlat.length < matchCount) {
      rec = outfitEngine.recallCandidatesBySlot({
        mainProduct: mp,
        mainColorName: mcName,
        poolProducts: rawPool,
        matchCount,
        allowMale,
        skipSoldOut: false,
        justSoldOut: new Set(),
        perSlotLimit: 10,
        coPairCounts,
        slotQueryEmbeddings,
        expectedEmbeddingModel: batchEmbModel
      });
    }
    recallsByMainPid.set(mpid, rec);
    if (rec.stats.scannedCount > totalScannedMax) totalScannedMax = rec.stats.scannedCount;
    totalSemanticScored += Number(rec.stats.semanticScoredCount) || 0;
    for (const item of rec.recalledFlat) {
      shortlistedIdSet.add(item.id);
      const prev = shortlistedBestScore.get(item.id) || -Infinity;
      if (item.score > prev) shortlistedBestScore.set(item.id, item.score);
    }
  }

  // Hydrate full SKU & color details ONLY for targets + union of shortlisted recalled IDs
  const byId = new Map();
  for (const mp of targets) byId.set(Number(mp.id), mp);
  if (Array.isArray(allProducts)) {
    for (const p of allProducts) {
      if (p && !byId.has(Number(p.id))) byId.set(Number(p.id), p);
    }
  }
  const missingHydrateIds = Array.from(shortlistedIdSet).filter((id) => !byId.has(id));
  if (typeof hydrateByIdsFn === 'function' && missingHydrateIds.length) {
    const loaded = hydrateByIdsFn(missingHydrateIds);
    for (const p of loaded) byId.set(Number(p.id), p);
  } else {
    for (const p of rawPool) {
      if (p && shortlistedIdSet.has(Number(p.id)) && !byId.has(Number(p.id))) {
        byId.set(Number(p.id), p);
      }
    }
  }

  const targetById = new Map(targets.map((p) => [Number(p.id), p]));
  const candidateIdsFor = (mainPid) => {
    const rec = recallsByMainPid.get(Number(mainPid));
    if (rec && rec.recalledIds.length) {
      return rec.recalledIds.filter((id) => byId.has(id));
    }
    const mainProd = byId.get(mainPid);
    const mainGender = detectProductGender(mainProd);
    const mainWearable = !isNonWearableConsumable(mainProd);
    const rawIds = Array.from(byId.keys()).filter((id) => id !== mainPid);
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

  if (useLiveChat && shortlistedIdSet.size >= matchCount) {
    const mainPoolDesc = targets.slice(0, 24).map((pObj) => {
      const prof = outfitEngine.getProfileFromProduct(pObj);
      const colors = colorOptionsOf(pObj).slice(0, 5).map((c) => `${c.name}(库存${c.stock})`).join('/');
      const stylesZh = (prof.styleTags || []).map((t) => outfitEngine.STYLE_LABELS[t] || t).join('/');
      return `- ID:${pObj.id} | 部位:${outfitEngine.WEAR_SLOT_LABELS[prof.wearSlot] || prof.wearSlot} | 季节:${outfitEngine.SEASON_LABELS[prof.season] || prof.season} | 风格:${stylesZh} | 图案:${outfitEngine.PATTERN_LABELS[prof.pattern] || prof.pattern} | 性别:${genderLabelZh(detectProductGender(pObj))} | 标题:${pObj.title} | 售价:${sellPriceOf(pObj)} | 颜色:[${colors}]`;
    }).join('\n');

    // Rank shortlisted match candidates by highest recall score & keep slot balance up to 48 items
    const rankedShortlist = Array.from(shortlistedIdSet)
      .filter((id) => byId.has(id))
      .sort((a, b) => (shortlistedBestScore.get(b) || 0) - (shortlistedBestScore.get(a) || 0))
      .slice(0, 48);

    const matchPoolDesc = rankedShortlist.map((id) => {
      const pObj = byId.get(id);
      const prof = outfitEngine.getProfileFromProduct(pObj);
      const colors = colorOptionsOf(pObj).slice(0, 5).map((c) => `${c.name}(库存${c.stock})`).join('/');
      const stylesZh = (prof.styleTags || []).map((t) => outfitEngine.STYLE_LABELS[t] || t).join('/');
      return `- ID:${id} | 粗排:${Math.round(shortlistedBestScore.get(id) || 0)} | 部位:${outfitEngine.WEAR_SLOT_LABELS[prof.wearSlot] || prof.wearSlot} | 季节:${outfitEngine.SEASON_LABELS[prof.season] || prof.season} | 风格:${stylesZh} | 图案:${outfitEngine.PATTERN_LABELS[prof.pattern] || prof.pattern} | 性别:${genderLabelZh(detectProductGender(pObj))} | 标题:${pObj.title} | 售价:${sellPriceOf(pObj)} | 颜色:[${colors}]`;
    }).join('\n');

    const idSlotsExample = Array.from({ length: matchCount }, (_, idx) => `ID${idx + 1}`).join(',');
    const colorSlotsExample = Array.from({ length: matchCount }, (_, idx) => `"色${idx + 1}"`).join(',');
    const genderRuleText = allowMale
      ? '性别硬性约束：严格区分男装/男款与女装/女款，严禁在同一套中混搭男款与女款！男款主商品只能搭配男款或中性通用单品，女款主商品只能搭配女款或中性通用单品；中性通用主商品所选的搭配单品之间也不得同时出现男款和女款。'
      : '性别硬性约束：本店当前以女装为主营（模特库仅启用女模），严禁混入男款单品，也严禁将套装命名为「男士/男装/型男」等男装名称！所有女款与中性单品均应按女装/百搭穿搭逻辑组合与命名。';
    const prompt = [
      `请你从以下已由「${scopeLabelZh}」（共扫描 ${totalScannedMax} 款）分槽海选出的高分候选中，按搭配效果最优（部位互补不冲突、季节兼容、风格一致、繁简平衡、色彩和谐、库存充足、尽量分散不重复）原则，精选并排序出恰好 ${targetTotal} 套「${pieceCount} 件套」搭配方案。`,
      `件数与部位硬性约束：每套必须恰好为 ${pieceCount} 件套（1 主品 + ${matchCount} 件不同搭配品）。严禁部位冲突（如连衣裙+下装、两双鞋、两只包、两件同位上衣）与反季节搭配（夏装配冬装）。`,
      genderRuleText,
      `可选主商品池（共 ${targets.length} 款）：\n${mainPoolDesc}`,
      `全池海选候选搭配池（Top ${rankedShortlist.length}）：\n${matchPoolDesc}`,
      `严格只返回 JSON 对象（每套包含 1 个主商品与恰好 ${matchCount} 件不同的搭配品）：`,
      `{"plans":[{"mainPid":主ID,"mainColor":"主色","matchPids":[${idSlotsExample}],"matchColors":[${colorSlotsExample}],"name":"套装名(12字内)","styleLabel":"风格标签","reason":"简短理由"}]}`
    ].join('\n\n');
    const chatRes = await callChatScene(aiConfig, 'batch_pair', prompt, '你是资深电商服装搭配总监，只能选择给定商品池中的真实 ID，严守部位互斥、季节兼容、件数要求及男女装隔离，只输出合法 JSON 对象。');
    if (chatRes.ok && chatRes.mode === 'live') {
      const parsed = extractJsonFromText(chatRes.content);
      const rawPlans = parsed && Array.isArray(parsed.plans) ? parsed.plans : [];
      for (const pl of rawPlans) {
        if (selectedPlans.length >= targetTotal) break;
        const mpid = Number(pl && pl.mainPid);
        if (!targetById.has(mpid)) continue;
        const mp = targetById.get(mpid);
        const mpProf = outfitEngine.getProfileFromProduct(mp);
        const allowedMatch = new Set(candidateIdsFor(mpid));
        const validMatchIds = Array.isArray(pl.matchPids)
          ? [...new Set(pl.matchPids.map(Number).filter((id) => id !== mpid && (allowedMatch.has(id) || shortlistedIdSet.has(id)) && byId.has(id)))].slice(0, matchCount)
          : [];
        if (validMatchIds.length !== matchCount) continue;
        const matchObjs = validMatchIds.map((id) => byId.get(id));
        if (!isOutfitGenderConsistent([mp].concat(matchObjs))) continue;
        const matchProfs = matchObjs.map((p) => outfitEngine.getProfileFromProduct(p));
        const allSlots = [mpProf.wearSlot].concat(matchProfs.map((pr) => pr.wearSlot));
        if (!outfitEngine.areWearSlotsHarmonious(allSlots)) continue;
        if (matchProfs.some((pr) => !outfitEngine.areSeasonsCompatible(mpProf.season, pr.season))) continue;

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
        const recipeLabel = outfitEngine.formatRecipeLabel(mpProf.wearSlot, matchProfs.map((pr) => pr.wearSlot));
        selectedPlans.push({
          mainPid: mpid,
          mp,
          mainColor,
          matchPids: validMatchIds,
          matchColors,
          recipeLabel,
          aiMode: 'live',
          pairName: pl.name ? String(pl.name).slice(0, 32) : '',
          styleLabel: pl.styleLabel ? String(pl.styleLabel).slice(0, 24) : '',
          aiNote: `${chatRes.model} · 全池${totalScannedMax}款海选 · ${recipeLabel} · ${String(pl.reason || 'LLM 全局优选搭配').slice(0, 80)}`
        });
      }
      if (selectedPlans.length < targetTotal) {
        warnings.push(`AI 实时返回 ${selectedPlans.length} 套符合部位/季节/性别校验的 ${pieceCount} 件套方案，其余 ${targetTotal - selectedPlans.length} 套已由全池规则引擎优选补齐`);
      }
    } else {
      warnings.push(`AI 对话失败（${chatRes.error || chatRes.message}），已降级为全池规则引擎优选`);
    }
  }

  if (selectedPlans.length < targetTotal) {
    const { baseCandidates, colorVariantCandidates } = buildBestScoredCandidates({
      targets,
      candidateIdsFor,
      byId,
      matchCount,
      recallsByMainPid,
      allowMale
    });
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
        recipeLabel: pick.recipeLabel || '',
        aiMode: 'rule',
        pairName: '',
        styleLabel: '',
        aiNote: `全池(${totalScannedMax}款)分槽优选 · ${pick.recipeLabel || (pieceCount + '件套')} · 部位互补/季节兼容/风格色系协调`
      });
    }
    if (selectedPlans.length < targetTotal) {
      warnings.push(
        selectedPlans.length === 0
          ? `当前商品范围内符合性别/季节/部位互补条件的不重复商品不足以组成 ${pieceCount} 件套`
          : `当前商品范围符合条件的不重复 ${pieceCount} 件套组合已达上限，实际生成 ${selectedPlans.length}/${targetTotal} 套`
      );
    }
  }

  const created = [];
  const usedReferencedIds = new Set();
  for (let idx = 0; idx < selectedPlans.length; idx++) {
    const plan = selectedPlans[idx];
    const { mainPid, mp, mainColor, matchPids, matchColors, pairName, styleLabel, recipeLabel } = plan;
    usedReferencedIds.add(Number(mainPid));
    matchPids.forEach((id) => usedReferencedIds.add(Number(id)));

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
      styleLabel: styleLabel || (`${outfitGenderLbl} · ${recipeLabel || (pieceCount + '件套')} · ${scopeLabelZh} · ` + (colorLabel || 'SKU配色')),
      enabled: true,
      isLive: false,
      isMock: mp.isMock !== false && aiMode !== 'live',
      aiMode,
      aiNote
    });
  }

  const referencedProducts = Array.from(usedReferencedIds).map((id) => byId.get(id)).filter(Boolean);
  const anyLive = anyLiveChat || anyLiveImage;
  const embeddingUsed = Boolean(batchEmbMode !== 'none' && slotEmbByMainPid.size > 0);
  const embTagZh = embeddingUsed
    ? (batchEmbMode === 'live' ? ` + AI向量召回(${totalSemanticScored}命中)` : ` + 本地语义向量召回(${totalSemanticScored}命中)`)
    : '';
  return {
    ok: true,
    mode: anyLive ? 'live' : 'rule',
    setSize: pieceCount,
    totalCount: targetTotal,
    embeddingUsed,
    embeddingMode: batchEmbMode,
    embeddingModel: batchEmbModel,
    recallStats: {
      scope,
      scopeLabel: scopeLabelZh,
      scannedCount: totalScannedMax,
      shortlistedCount: shortlistedIdSet.size,
      semanticScoredCount: totalSemanticScored,
      embeddingUsed,
      embeddingMode: batchEmbMode,
      embeddingModel: batchEmbModel
    },
    created,
    referencedProducts,
    warnings,
    notice: anyLive
      ? ''
      : (!hasRelayAuth
        ? `已从${scopeLabelZh}（${totalScannedMax} 款）按部位槽位/季节/风格/色系/库存${embTagZh}海选召回并生成 ${created.length} 套 ${pieceCount} 件套（AI 中转站未启用）`
        : `AI 实时调用未产生有效 ${pieceCount} 件套方案或搭配图，已降级为全池规则引擎${embTagZh}优选完成搭配`)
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
  const out = { chat: [], image: [], embedding: [], other: [] };
  for (const m of (Array.isArray(catalog) ? catalog : [])) {
    if (m.type === 'image') out.image.push(m.id);
    else if (m.type === 'chat') out.chat.push(m.id);
    else {
      if (m.subType === 'embedding') out.embedding.push(m.id);
      out.other.push(m.id);
    }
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
  isVisionChatModel,
  callChatScene,
  callVisionChatScene,
  callEmbeddingScene,
  resolvePoolEmbeddingTarget,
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
