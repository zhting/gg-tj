'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT_DIR = path.resolve(__dirname, '..');
const GENERATED_DIR = path.join(ROOT_DIR, 'data', 'generated');

function ensureGeneratedDir() {
  fs.mkdirSync(GENERATED_DIR, { recursive: true });
}

function saveBase64Image(b64Data, prefix = 'img') {
  ensureGeneratedDir();
  const clean = String(b64Data || '').replace(/^data:image\/\w+;base64,/, '');
  const buf = Buffer.from(clean, 'base64');
  const hash = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 12);
  const filename = `${prefix}_${Date.now()}_${hash}.png`;
  const fullPath = path.join(GENERATED_DIR, filename);
  fs.writeFileSync(fullPath, buf);
  return `/generated/${filename}`;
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

async function callImageScene(cfg, sceneKey, prompt, prefix = 'ai') {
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
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Math.max(45000, cfg.timeoutMs || 45000));
  try {
    const resp = await fetch(`${cfg.baseUrl}/images/generations`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: scene.model, prompt, n: 1, size: '1024x1024' }),
      signal: ctrl.signal
    });
    clearTimeout(timer);
    const latencyMs = Date.now() - t0;
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const msg = (json && json.error && (json.error.message || json.error)) || `HTTP ${resp.status}`;
      return { ok: false, mode: 'live', scene: sceneKey, model: scene.model, latencyMs, error: String(msg) };
    }
    const first = json.data && json.data[0];
    let imageUrl = '';
    if (first && first.b64_json) {
      imageUrl = saveBase64Image(first.b64_json, prefix);
    } else if (first && first.url) {
      imageUrl = first.url;
    }
    if (!imageUrl) {
      return { ok: false, mode: 'live', scene: sceneKey, model: scene.model, latencyMs, error: '接口未返回图片数据' };
    }
    return { ok: true, mode: 'live', scene: sceneKey, model: scene.model, latencyMs, imageUrl };
  } catch (err) {
    clearTimeout(timer);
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
  if (map[key]) return { url: map[key], key, exact: true };
  for (const k of Object.keys(map)) {
    const parts = k.split('_').map(Number);
    if (pids.filter((id) => parts.includes(Number(id))).length >= 2) {
      return { url: map[k], key: k, exact: false };
    }
  }
  const firstKey = Object.keys(map)[0];
  return { url: firstKey ? map[firstKey] : '', key, exact: false };
}

function computeRulePlans({ mainProduct, mainColor, candidates, style, rate, skipSoldOut, matchPrefSize, justSoldOut, sizePref, outfitLooks }) {
  const mainCat = catOf(mainProduct);
  const mc = mainColor || defaultColorOf(mainProduct);
  const mcName = mc ? mc.name : '';

  const eligible = candidates.filter((p) => {
    if (p.id === mainProduct.id) return false;
    if (skipSoldOut && (justSoldOut.has(Number(p.id)) || totalStockOf(p) <= 0)) return false;
    if (matchPrefSize && !hasPrefSizeStock(p, sizePref)) return false;
    return true;
  });

  const pool = eligible.length >= 2 ? eligible : candidates.filter((p) => p.id !== mainProduct.id);
  const byCat = { '服裝': [], '運動鞋': [], '包袋': [], '其他': [] };
  for (const p of pool) {
    const c = catOf(p);
    (byCat[c] || byCat['其他']).push(p);
  }

  // Pick complementary combinations using real SQLite products, pricing, cost, and stock
  const slot1Pool = mainCat === '服裝'
    ? (byCat['服裝'].length ? byCat['服裝'] : byCat['包袋'].concat(byCat['運動鞋']))
    : (byCat['服裝'].length ? byCat['服裝'] : pool);
  const slot2Pool = mainCat === '運動鞋'
    ? (byCat['包袋'].concat(byCat['服裝']))
    : (byCat['運動鞋'].length ? byCat['運動鞋'] : byCat['包袋'].concat(pool));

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
      let score = 76;
      if (catOf(p1) !== catOf(p2)) score += 6;
      if (catOf(p1) !== mainCat || catOf(p2) !== mainCat) score += 4;
      if (activeStyle.kw.test(textAll)) score += 8;
      if (totalStockOf(p1) > 20 && totalStockOf(p2) > 20) score += 3;
      if (style === 'margin') {
        score = Math.min(99, Math.round(58 + marginPct * 0.78));
      } else {
        score = Math.min(98, Math.round(score + Math.min(5, Math.max(0, marginPct - 25) * 0.15)));
      }

      const look = resolveLookUrl(outfitLooks, [mainProduct.id, p1.id, p2.id]);
      const colorPair = [mc && mc.name, c1 && c1.name, c2 && c2.name].filter(Boolean).join(' + ');
      combos.push({
        id: `${mainProduct.id}_${mc ? mc.id + '_' : ''}${p1.id}_${p2.id}`,
        name: `${mcName ? mcName + ' · ' : ''}${p1.title.slice(0, 6)}×${p2.title.slice(0, 6)}套装`,
        score,
        tags: [activeStyle.label, catOf(p1) !== catOf(p2) ? '跨品类互补' : '同系叠穿'],
        reason: `后端按真实库存与成本计算：配色「${colorPair || '默认'}」，毛利率 ${marginPct.toFixed(1)}%，套装省 NT$${saving}。`,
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

async function recommendPlans({ aiConfig, mainProduct, mainColor, allProducts, bundleCfg, style, rate, skipSoldOut, matchPrefSize }) {
  const justSoldOut = new Set((bundleCfg && Array.isArray(bundleCfg.justSoldOut) ? bundleCfg.justSoldOut : []).map(Number));
  const sizePref = bundleCfg && bundleCfg.user && bundleCfg.user.sizePref;
  const outfitLooks = (bundleCfg && bundleCfg.outfitLooks) || {};
  const effectiveRate = Number(rate) || (bundleCfg && bundleCfg.bundle && Number(bundleCfg.bundle.rate)) || 0.8;
  const mc = mainColor || defaultColorOf(mainProduct);

  const candidates = allProducts.filter((p) => {
    if (p.id === mainProduct.id) return false;
    if (p.status != null && Number(p.status) !== 10 && Number(p.status) !== 1) return false;
    if (skipSoldOut && (justSoldOut.has(Number(p.id)) || totalStockOf(p) <= 0)) return false;
    if (matchPrefSize && !hasPrefSizeStock(p, sizePref)) return false;
    return true;
  });

  const rulePlans = computeRulePlans({
    mainProduct,
    mainColor: mc,
    candidates: candidates.length >= 2 ? candidates : allProducts.filter((p) => p.id !== mainProduct.id),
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
        ? 'AI 中转站未启用，当前由后端规则引擎基于真实商品库存、SKU 颜色与成本计算生成'
        : (!aiConfig.scenes.create_plan.enabled ? '新建套装 AI 场景已关闭，当前由后端规则引擎计算生成' : '未配置 API Key，当前由后端规则引擎计算生成'),
      plans: rulePlans
    };
  }

  const catalogLines = (candidates.length >= 2 ? candidates : allProducts.filter((p) => p.id !== mainProduct.id))
    .slice(0, 40)
    .map((p) => {
      const colors = colorOptionsOf(p).slice(0, 6).map((c) => `${c.name}(库存${c.stock})`).join('/');
      return `- ID:${p.id} | 品类:${catOf(p)}/${(p.catPath || [])[2] || ''} | 标题:${p.title} | 售价:${sellPriceOf(p)} | 成本:${p.costTwd || 0} | 颜色:[${colors}]`;
    }).join('\n');

  const prompt = [
    `主商品：ID:${mainProduct.id}，标题:${mainProduct.title}，主选颜色:${mc ? mc.name : '默认'}，品类:${catOf(mainProduct)}`,
    `风格目标：${style}，折扣率：${effectiveRate}，跳过售完：${skipSoldOut ? '是' : '否'}，匹配老客尺码：${matchPrefSize ? JSON.stringify(sizePref || {}) : '否'}`,
    `可选商品池：\n${catalogLines}`,
    '请从可选商品池中选择 2 件不同的互补商品，组成 3 套推荐套装方案。严格只输出 JSON 数组，不要输出任何额外解释：',
    '[{"name":"方案名","matchPids":[商品ID1,商品ID2],"matchColors":["颜色1","颜色2"],"tags":["标签1","标签2"],"score":95,"reason":"简短搭配理由"}]'
  ].join('\n\n');

  const res = await callChatScene(aiConfig, 'create_plan', prompt, '你是电商服装穿搭顾问，只返回合法 JSON 数组，只能使用给定商品池中的真实 ID。');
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
      const mIds = Array.isArray(item.matchPids) ? item.matchPids.map(Number).filter((id) => id !== mainProduct.id && byId.has(id)) : [];
      const uniq = [...new Set(mIds)].slice(0, 2);
      if (uniq.length < 2) continue;
      const p1 = byId.get(uniq[0]);
      const p2 = byId.get(uniq[1]);
      const cNames = Array.isArray(item.matchColors) ? item.matchColors : [];
      const c1 = (cNames[0] && colorOptionsOf(p1).find((o) => o.name.includes(cNames[0]))) || pickHarmoniousColor(p1, mc && mc.name) || defaultColorOf(p1);
      const c2 = (cNames[1] && colorOptionsOf(p2).find((o) => o.name.includes(cNames[1]))) || pickHarmoniousColor(p2, mc && mc.name) || defaultColorOf(p2);

      const listTotal = Math.round(sellPriceOf(mainProduct, mc) + sellPriceOf(p1, c1) + sellPriceOf(p2, c2));
      const costTotal = Math.round((Number(mainProduct.costTwd) || 0) + (Number(p1.costTwd) || 0) + (Number(p2.costTwd) || 0));
      const bundlePrice = Math.round((listTotal * effectiveRate) / 10) * 10;
      const saving = Math.max(0, listTotal - bundlePrice);
      const marginPct = bundlePrice > 0 ? ((bundlePrice - costTotal) / bundlePrice) * 100 : 0;
      const look = resolveLookUrl(outfitLooks, [mainProduct.id, p1.id, p2.id]);
      plans.push({
        id: `${mainProduct.id}_${mc ? mc.id + '_' : ''}${p1.id}_${p2.id}`,
        name: String(item.name || `${mc ? mc.name + ' · ' : ''}${p1.title.slice(0, 6)}套装`).slice(0, 40),
        score: Math.max(60, Math.min(99, Number(item.score) || 90)),
        tags: Array.isArray(item.tags) && item.tags.length ? item.tags.slice(0, 3).map(String) : ['AI 推荐'],
        reason: String(item.reason || 'AI 根据品类与配色协调度推荐'),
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
      notice: `AI 返回内容无法匹配真实商品 ID（${res.model}），已降级为后端规则引擎计算`,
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

function pickModelForProduct(models, mainProduct) {
  let active = (models || []).filter((m) => m.enabled);
  if (!active.length) active = models || [];
  if (!active.length) return null;
  const title = (mainProduct && mainProduct.title) || '';
  const wantFemale = /女|裙|淑女/.test(title);
  const wantMale = /男/.test(title);
  const matched = active.filter((m) => {
    if (wantFemale) return m.gender === '女';
    if (wantMale) return m.gender === '男';
    return true;
  });
  return matched[0] || active[0];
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
    photo: (existingModels && existingModels.find((m) => m.gender === gender && m.photo)?.photo) || ''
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
  const cats = new Set(items.map((p) => catOf(p)));
  let score = 0;

  // Cross-category coordination carries the highest weight
  if (cats.size >= 3) score += 60;
  else if (cats.size === 2) score += 32;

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

function buildCandidateMatchCombos(candidateIds, mainCat, byId, limit = 24) {
  const diffCat = candidateIds.filter((id) => catOf(byId.get(id)) !== mainCat);
  const sameCat = candidateIds.filter((id) => catOf(byId.get(id)) === mainCat);
  const ordered = diffCat.concat(sameCat);
  const combos = [];
  const seen = new Set();
  const pushCombo = (arr) => {
    if (!arr.length || combos.length >= limit) return;
    const key = arr.slice().sort((a, b) => a - b).join('_');
    if (seen.has(key)) return;
    seen.add(key);
    combos.push(arr);
  };
  if (ordered.length === 1) {
    pushCombo([ordered[0]]);
    return combos;
  }
  for (let i = 0; i < diffCat.length && combos.length < limit; i++) {
    const ci = catOf(byId.get(diffCat[i]));
    for (let j = i + 1; j < diffCat.length && combos.length < limit; j++) {
      if (catOf(byId.get(diffCat[j])) !== ci) pushCombo([diffCat[i], diffCat[j]]);
    }
  }
  for (let i = 0; i < diffCat.length && combos.length < limit; i++) {
    for (let j = 0; j < ordered.length && combos.length < limit; j++) {
      if (diffCat[i] !== ordered[j]) pushCombo([diffCat[i], ordered[j]]);
    }
  }
  for (let i = 0; i < sameCat.length && combos.length < limit; i++) {
    for (let j = i + 1; j < sameCat.length && combos.length < limit; j++) {
      pushCombo([sameCat[i], sameCat[j]]);
    }
  }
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

function buildBestScoredCandidates({ targets, candidateIdsFor, byId }) {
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
    const combos = buildCandidateMatchCombos(candidateIds, cat, byId, 24);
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

async function batchPairProducts({ aiConfig, targets, scope, listPids, allProducts, extLibPids, models, bundleCfg, imageMode, totalCount, countPerProduct, nextCodeFn }) {
  const byId = new Map(allProducts.map((p) => [Number(p.id), p]));
  const outfitLooks = (bundleCfg && bundleCfg.outfitLooks) || {};
  const tplName = (bundleCfg && bundleCfg.bundle && bundleCfg.bundle.name) || '運動穿搭三件組';
  const rate = (bundleCfg && bundleCfg.bundle && typeof bundleCfg.bundle.rate === 'number') ? bundleCfg.bundle.rate : 0.8;
  const imgMode = (imageMode === 'flatlay' || imageMode === 'model') ? imageMode : 'both';
  const genImages = imgMode === 'both' ? ['flatlay', 'model'] : [imgMode];
  const rawTotal = totalCount != null ? Number(totalCount) : (countPerProduct != null ? targets.length * Math.max(1, Number(countPerProduct)) : 3);
  const targetTotal = Math.max(1, Math.min(MAX_TOTAL_BATCH_PAIRS, Math.floor(rawTotal || 3)));

  const useLiveChat = Boolean(aiConfig && aiConfig.enabled && aiConfig.apiKey && aiConfig.scenes.batch_pair && aiConfig.scenes.batch_pair.enabled);
  const useLiveFlatlay = useLiveChat && genImages.includes('flatlay') && aiConfig.scenes.img_flatlay && aiConfig.scenes.img_flatlay.enabled;
  const useLiveModelLook = useLiveChat && genImages.includes('model') && aiConfig.scenes.img_model_look && aiConfig.scenes.img_model_look.enabled;

  const targetById = new Map(targets.map((p) => [Number(p.id), p]));
  const candidateIdsFor = (mainPid) => {
    if (scope === 'list') {
      return (listPids || []).map(Number).filter((id) => id !== mainPid && byId.has(id));
    }
    const extPool = (extLibPids || []).map(Number).filter((id) => id !== mainPid && byId.has(id));
    return extPool.length ? extPool : allProducts.map((p) => Number(p.id)).filter((id) => id !== mainPid);
  };

  const warnings = [];
  const usedSetKeys = new Set();
  const usedFullKeys = new Set();
  const mainUsed = {};
  const itemUsed = {};
  const selectedPlans = [];
  let anyLiveChat = false;

  if (useLiveChat) {
    const mainPoolDesc = targets.slice(0, 30).map((pObj) => {
      const colors = colorOptionsOf(pObj).slice(0, 6).map((c) => `${c.name}(库存${c.stock})`).join('/');
      return `- ID:${pObj.id} | 品类:${catOf(pObj)} | 标题:${pObj.title} | 售价:${sellPriceOf(pObj)} | 颜色:[${colors}]`;
    }).join('\n');
    const matchPoolSet = new Set();
    targets.forEach((mp) => candidateIdsFor(Number(mp.id)).forEach((id) => matchPoolSet.add(id)));
    const matchPoolDesc = Array.from(matchPoolSet).slice(0, 30).map((id) => {
      const pObj = byId.get(id);
      const colors = colorOptionsOf(pObj).slice(0, 6).map((c) => `${c.name}(库存${c.stock})`).join('/');
      return `- ID:${id} | 品类:${catOf(pObj)} | 标题:${pObj.title} | 售价:${sellPriceOf(pObj)} | 颜色:[${colors}]`;
    }).join('\n');
    const prompt = [
      `请你从以下商品范围中，按搭配效果最优（跨品类协调、色彩和谐、库存充足、尽量分散不重复）原则，精选并排序出恰好 ${targetTotal} 套搭配方案。`,
      `可选主商品池（共 ${targets.length} 款）：\n${mainPoolDesc}`,
      `候选搭配单品池（${scope === 'extended' ? '扩展搭配库' : '当前列表'}）：\n${matchPoolDesc}`,
      '严格只返回 JSON 对象（每套包含 1 个主商品与 1~2 件不同的搭配品）：',
      '{"plans":[{"mainPid":主ID,"mainColor":"主色","matchPids":[ID1,ID2],"matchColors":["色1","色2"],"name":"套装名(12字内)","styleLabel":"风格标签","reason":"简短理由"}]}'
    ].join('\n\n');
    const chatRes = await callChatScene(aiConfig, 'batch_pair', prompt, '你是电商服装搭配专家，只能选择给定商品池中的真实 ID，只输出合法 JSON 对象。');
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
          ? [...new Set(pl.matchPids.map(Number).filter((id) => id !== mpid && allowedMatch.has(id) && byId.has(id)))].slice(0, 2)
          : [];
        if (!validMatchIds.length) continue;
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
          aiNote: `${chatRes.model} · ${String(pl.reason || 'LLM 全局优选搭配').slice(0, 80)}`
        });
      }
      if (selectedPlans.length < targetTotal) {
        warnings.push(`AI 实时返回 ${selectedPlans.length} 套有效不重复方案，其余 ${targetTotal - selectedPlans.length} 套已由规则引擎优选补齐`);
      }
    } else {
      warnings.push(`AI 对话失败（${chatRes.error || chatRes.message}），已降级为规则引擎全局优选`);
    }
  }

  if (selectedPlans.length < targetTotal) {
    const { baseCandidates, colorVariantCandidates } = buildBestScoredCandidates({ targets, candidateIdsFor, byId });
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
        aiNote: '后端规则引擎按跨品类、色彩和谐与库存优选搭配'
      });
    }
    if (selectedPlans.length < targetTotal) {
      warnings.push(`当前商品范围可用不重复组合已达上限，实际生成 ${selectedPlans.length}/${targetTotal} 套`);
    }
  }

  const created = [];
  for (let idx = 0; idx < selectedPlans.length; idx++) {
    const plan = selectedPlans[idx];
    const { mainPid, mp, mainColor, matchPids, matchColors, aiMode, pairName, styleLabel } = plan;
    let aiNote = plan.aiNote;
    const mod = pickModelForProduct(models, mp);
    const look = resolveLookUrl(outfitLooks, [mainPid].concat(matchPids));
    let flatlayUrl = (mainColor && mainColor.image) || mp.productImageUrl || '';
    let modelLookUrl = (mod && mod.photo) ? mod.photo : look.url;
    const imgNotes = [];
    const imgSuffix = selectedPlans.length > 1 ? `_s${idx + 1}` : '';

    if (useLiveFlatlay) {
      const itemsText = [mp].concat(matchPids.map((id) => byId.get(id))).map((pObj, k) => {
        const cObj = k === 0 ? mainColor : matchColors[pObj.id];
        return `${cObj ? cObj.name + ' ' : ''}${pObj.title}`;
      }).join(', ');
      const imgRes = await callImageScene(
        aiConfig,
        'img_flatlay',
        `Clean minimalist e-commerce flatlay photography of an athletic casual outfit set on pure white studio background: ${itemsText}. Crisp lighting, no text, no watermark.`,
        `flatlay_${mainPid}${imgSuffix}`
      );
      if (imgRes.ok && imgRes.imageUrl) {
        flatlayUrl = imgRes.imageUrl;
        imgNotes.push('已生成AI摆拍图');
      } else {
        warnings.push(`第 ${idx + 1} 套（#${mainPid}）摆拍图生成失败：${imgRes.error || '未知错误'}`);
      }
    }

    if (useLiveModelLook) {
      const itemsText = [mp].concat(matchPids.map((id) => byId.get(id))).map((pObj, k) => {
        const cObj = k === 0 ? mainColor : matchColors[pObj.id];
        return `${cObj ? cObj.name + ' ' : ''}${pObj.title}`;
      }).join(', ');
      const modelDesc = mod ? `${mod.region} ${mod.gender === '女' ? 'female' : 'male'} model, ${mod.ageGroup}, ${mod.bodyType}` : 'East Asian fashion model';
      const imgRes = await callImageScene(
        aiConfig,
        'img_model_look',
        `Full-body studio lookbook photo of ${modelDesc}, wearing complete coordinated outfit: ${itemsText}. Clean neutral background, natural daylight, editorial e-commerce style.`,
        `look_${mainPid}${imgSuffix}`
      );
      if (imgRes.ok && imgRes.imageUrl) {
        modelLookUrl = imgRes.imageUrl;
        imgNotes.push('已生成AI模特图');
      } else {
        warnings.push(`第 ${idx + 1} 套（#${mainPid}）模特图生成失败：${imgRes.error || '未知错误'}`);
      }
    }

    if (imgNotes.length) aiNote += ` · ${imgNotes.join(' / ')}`;
    const colorLabel = (mainColor ? mainColor.name : '') + (matchPids.length ? ' × ' + matchPids.map((id) => (matchColors[id] ? matchColors[id].name : '')).filter(Boolean).join('/') : '');
    const defaultName = `${mp.title.slice(0, 8)}${mainColor ? '·' + mainColor.name : ''} ${aiMode === 'live' ? 'AI优选' : '优选搭配'}`;
    created.push({
      id: `ps_${mainPid}_${mainColor ? mainColor.id + '_' : ''}${matchPids.join('_')}_${Date.now().toString(36).slice(-4)}${crypto.randomBytes(2).toString('hex')}`,
      code: nextCodeFn(),
      auditStatus: 'pending',
      mainPid,
      mainColor,
      matchPids,
      matchColors,
      name: pairName || defaultName,
      tplName,
      rate,
      source: aiMode === 'live' ? 'ai' : 'rule',
      genImages,
      flatlayUrl,
      modelLookUrl,
      matchedModel: mod ? { code: mod.code, name: mod.name, region: mod.region || '台湾', gender: mod.gender, ageGroup: mod.ageGroup } : null,
      styleLabel: styleLabel || ((scope === 'extended' ? '扩展库 · ' : '当前列表 · ') + (colorLabel || 'SKU配色')),
      enabled: true,
      isLive: false,
      isMock: mp.isMock !== false && aiMode !== 'live',
      aiMode,
      aiNote
    });
  }

  return {
    ok: true,
    mode: anyLiveChat ? 'live' : 'rule',
    totalCount: targetTotal,
    created,
    warnings,
    notice: anyLiveChat
      ? ''
      : (!useLiveChat
        ? 'AI 中转站未启用或未填写 API Key，已使用后端规则引擎按跨品类、色彩和谐与库存优选搭配（未调用外部生图模型）'
        : 'AI 实时调用未产生有效方案，已降级为后端规则引擎优选完成搭配')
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
  extractJsonFromText,
  callChatScene,
  callImageScene,
  resolveLookUrl,
  pickModelForProduct,
  recommendPlans,
  generateModelProfile,
  batchPairProducts,
  classifyModel,
  buildModelCatalog,
  groupModelsByType
};
