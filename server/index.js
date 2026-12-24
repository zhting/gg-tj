'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const db = require('./db');
const woniugou = require('./woniugou');

const ROOT_DIR = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';

// 加载可选的 .env 文件（不覆盖已存在的环境变量）
const envFile = path.join(ROOT_DIR, '.env');
if (fs.existsSync(envFile)) {
  const lines = fs.readFileSync(envFile, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx < 1) continue;
    const k = trimmed.slice(0, idx).trim();
    const v = trimmed.slice(idx + 1).trim();
    if (!(k in process.env)) process.env[k] = v;
  }
}

const MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp4': 'video/mp4'
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 10 * 1024 * 1024) {
        reject(new Error('Payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (e) { reject(new Error('Invalid JSON body')); }
    });
    req.on('error', reject);
  });
}

function buildBootstrapPayload() {
  const products = db.listAllProducts();
  const categories = {};
  const brands = {};
  const catTreeMap = {};
  const costMap = {};
  const extLibPids = [];

  for (const p of products) {
    categories[p.id] = p.catPath[0] || '其他';
    brands[p.id] = p.brand || '逛逛自營';
    catTreeMap[p.id] = p.catPath;
    costMap[p.id] = p.costTwd || 0;
    if (p.inExtLib) extLibPids.push(p.id);
  }

  const dictWrap = db.getDictionaries();
  const wnCfg = db.getWoniugouConfig(false);
  const sampleCatalog = wnCfg.mode === 'sample'
    ? woniugou.SAMPLE_PRODUCTS.map((p) => woniugou.normalizeProductDetail(p, dictWrap.dictionaries.category_tree))
    : [];
  return {
    serverTime: db.nowIso(),
    dbPath: path.relative(ROOT_DIR, db.dbPath),
    settings: wnCfg,
    aiConfig: db.getAiRelayConfig(false),
    woniugouSamples: sampleCatalog,
    dictionaries: dictWrap.dictionaries,
    dictSyncedAt: dictWrap.syncedAt,
    products,
    categories,
    brands,
    catTreeMap,
    costMap,
    extLibPids,
    pairedSets: db.listPairedSets(),
    models: db.listModels(),
    bundleCfg: db.getBundleCfg(),
    publishedAt: db.getPublishedAt(),
    syncLogs: db.getSyncLogs(25)
  };
}

function serveStatic(reqPath, res) {
  let cleanPath = decodeURIComponent(reqPath.split('?')[0]);
  if (cleanPath === '/favicon.ico') {
    res.writeHead(204);
    res.end();
    return;
  }
  if (cleanPath === '/') cleanPath = '/index.html';
  else if (cleanPath === '/admin' || cleanPath === '/admin/') cleanPath = '/admin/index.html';
  else if (cleanPath === '/shop' || cleanPath === '/shop/') cleanPath = '/shop/index.html';

  const resolved = path.resolve(ROOT_DIR, '.' + cleanPath);
  if (!resolved.startsWith(ROOT_DIR + path.sep) && resolved !== ROOT_DIR) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }
  if (resolved.startsWith(path.join(ROOT_DIR, 'server')) || resolved.startsWith(path.join(ROOT_DIR, 'data')) || path.basename(resolved).startsWith('.env')) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }

  fs.stat(resolved, (err, stat) => {
    if (err || !stat.isFile()) {
      sendJson(res, 404, { error: 'Not Found', path: cleanPath });
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_MAP[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' || ext === '.js' || ext === '.css' ? 'no-cache' : 'public, max-age=3600'
    });
    fs.createReadStream(resolved).pipe(res);
  });
}

async function handleApi(req, res, urlObj) {
  const method = req.method.toUpperCase();
  const pathname = urlObj.pathname;
  const query = Object.fromEntries(urlObj.searchParams.entries());

  try {
    if (method === 'GET' && pathname === '/api/health') {
      const cfg = db.getWoniugouConfig(false);
      return sendJson(res, 200, {
        ok: true,
        mode: cfg.mode,
        hasToken: cfg.hasToken,
        productCount: db.listAllProducts().length,
        serverTime: db.nowIso()
      });
    }

    if (method === 'GET' && (pathname === '/api/bootstrap' || pathname === '/api/shop/bootstrap')) {
      return sendJson(res, 200, buildBootstrapPayload());
    }

    if (method === 'GET' && pathname === '/api/settings') {
      return sendJson(res, 200, db.getWoniugouConfig(false));
    }

    if (method === 'PUT' && pathname === '/api/settings') {
      const body = await readBody(req);
      const updated = db.updateWoniugouConfig(body);
      db.addSyncLog('更新接口配置', updated.mode, updated.apiBase, 0, 'ok', updated.hasToken ? '已保存 authorization 令牌' : '当前无令牌，使用样本调试模式');
      return sendJson(res, 200, { ok: true, settings: updated });
    }

    if (method === 'GET' && pathname === '/api/ai-config') {
      return sendJson(res, 200, { aiConfig: db.getAiRelayConfig(false) });
    }

    if (method === 'PUT' && pathname === '/api/ai-config') {
      const body = await readBody(req);
      const updated = db.updateAiRelayConfig(body || {});
      db.addSyncLog('更新AI中转站配置', updated.mode, updated.baseUrl, Object.keys(updated.scenes).length, 'ok', updated.enabled ? (updated.hasApiKey ? '已启用并保存各场景模型' : '已启用但尚未填写 API Key') : '已切回本地模拟模式');
      return sendJson(res, 200, { ok: true, aiConfig: updated });
    }

    if (method === 'POST' && pathname === '/api/ai-config/test') {
      const body = await readBody(req);
      const saved = db.getAiRelayConfig(true);
      const baseUrl = String(body.baseUrl || saved.baseUrl || '').trim().replace(/\/+$/, '');
      const apiKey = (typeof body.apiKey === 'string' && body.apiKey.trim()) ? body.apiKey.trim() : saved.apiKey;
      if (!baseUrl) return sendJson(res, 400, { ok: false, error: '请填写中转站 Base URL' });
      if (!apiKey) return sendJson(res, 400, { ok: false, error: '请先填写或保存中转站 API Key' });
      const t0 = Date.now();
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), Math.min(20000, saved.timeoutMs || 15000));
      try {
        const resp = await fetch(`${baseUrl}/models`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
          signal: ctrl.signal
        });
        clearTimeout(timer);
        const latencyMs = Date.now() - t0;
        const txt = await resp.text();
        let json = null;
        try { json = JSON.parse(txt); } catch (e) {}
        if (!resp.ok) {
          const msg = (json && json.error && (json.error.message || json.error)) || `HTTP ${resp.status}: ${txt.slice(0, 160)}`;
          db.updateAiRelayConfig({ lastTestedAt: db.nowIso(), lastTestStatus: `失败: ${msg}` });
          return sendJson(res, 200, { ok: false, latencyMs, error: String(msg), aiConfig: db.getAiRelayConfig(false) });
        }
        const list = Array.isArray(json && json.data) ? json.data.map((m) => m.id).filter(Boolean).sort().slice(0, 200) : [];
        const updated = db.updateAiRelayConfig({
          availableModels: list,
          lastTestedAt: db.nowIso(),
          lastTestStatus: `连接成功 · 获取 ${list.length} 个模型 (${latencyMs}ms)`
        });
        db.addSyncLog('测试AI中转站', 'live', baseUrl, list.length, 'ok', `耗时 ${latencyMs}ms，可用模型 ${list.length} 个`);
        return sendJson(res, 200, { ok: true, latencyMs, models: list, aiConfig: updated });
      } catch (err) {
        clearTimeout(timer);
        const latencyMs = Date.now() - t0;
        const msg = err.name === 'AbortError' ? '连接超时' : (err.message || '网络请求失败');
        db.updateAiRelayConfig({ lastTestedAt: db.nowIso(), lastTestStatus: `失败: ${msg}` });
        return sendJson(res, 200, { ok: false, latencyMs, error: msg, aiConfig: db.getAiRelayConfig(false) });
      }
    }

    if (method === 'POST' && pathname === '/api/ai/run') {
      const body = await readBody(req);
      const sceneKey = String(body.scene || 'batch_pair');
      const cfg = db.getAiRelayConfig(true);
      const scene = cfg.scenes[sceneKey];
      if (!scene) return sendJson(res, 400, { ok: false, error: `未知 AI 场景：${sceneKey}` });
      if (!cfg.enabled || !cfg.apiKey || !scene.enabled) {
        return sendJson(res, 200, {
          ok: true,
          mode: 'mock',
          scene: sceneKey,
          model: scene.model,
          message: !cfg.enabled ? 'AI 中转站未启用，当前走本地模拟输出' : (!scene.enabled ? '该场景已关闭 AI 调用，走本地模拟' : '未配置 API Key，当前走本地模拟输出')
        });
      }
      const prompt = String(body.prompt || '请用一句话确认模型连通性。');
      const t0 = Date.now();
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), cfg.timeoutMs || 30000);
      try {
        if (scene.type === 'image') {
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
            return sendJson(res, 200, { ok: false, mode: 'live', scene: sceneKey, model: scene.model, latencyMs, error: String(msg) });
          }
          const first = json.data && json.data[0];
          return sendJson(res, 200, { ok: true, mode: 'live', scene: sceneKey, model: scene.model, latencyMs, imageUrl: first && (first.url || (first.b64_json ? 'data:image/png;base64,' + first.b64_json : '')) });
        }
        const resp = await fetch(`${cfg.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: scene.model,
            temperature: scene.temperature != null ? scene.temperature : 0.7,
            messages: [{ role: 'user', content: prompt }]
          }),
          signal: ctrl.signal
        });
        clearTimeout(timer);
        const latencyMs = Date.now() - t0;
        const json = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          const msg = (json && json.error && (json.error.message || json.error)) || `HTTP ${resp.status}`;
          return sendJson(res, 200, { ok: false, mode: 'live', scene: sceneKey, model: scene.model, latencyMs, error: String(msg) });
        }
        const content = json.choices && json.choices[0] && json.choices[0].message ? json.choices[0].message.content : '';
        return sendJson(res, 200, { ok: true, mode: 'live', scene: sceneKey, model: scene.model, latencyMs, content });
      } catch (err) {
        clearTimeout(timer);
        return sendJson(res, 200, { ok: false, mode: 'live', scene: sceneKey, model: scene.model, latencyMs: Date.now() - t0, error: err.name === 'AbortError' ? '请求超时' : err.message });
      }
    }

    if (method === 'GET' && pathname === '/api/woniugou/dictionaries') {
      return sendJson(res, 200, db.getDictionaries());
    }

    if (method === 'POST' && pathname === '/api/woniugou/dictionaries/sync') {
      const cfg = db.getWoniugouConfig(true);
      const result = await woniugou.syncDictionaries(cfg);
      db.saveDictionaries(result.dictionaries);
      const counts = {
        organizes: (result.dictionaries.organizes || []).length,
        category_tree: (result.dictionaries.category_tree || []).length,
        scopes: (result.dictionaries.scopes || []).length,
        dpa_groups: (result.dictionaries.dpa_groups || []).length,
        purchase_groups: (result.dictionaries.purchase_groups || []).length
      };
      db.addSyncLog('同步基础字典', result.mode, '5个字典接口', 5, 'ok', `分组 ${counts.organizes} · 分类树 ${counts.category_tree} · 商城 ${counts.scopes} · 投放组 ${counts.dpa_groups} · 品购组 ${counts.purchase_groups}`);
      return sendJson(res, 200, { ok: true, mode: result.mode, counts, ...db.getDictionaries() });
    }

    if (method === 'GET' && pathname === '/api/woniugou/products') {
      const cfg = db.getWoniugouConfig(true);
      const dict = db.getDictionaries().dictionaries;
      const result = await woniugou.listProducts(cfg, query, dict.category_tree);
      return sendJson(res, 200, result);
    }

    const wnDetailMatch = pathname.match(/^\/api\/woniugou\/products\/(\d+)$/);
    if (method === 'GET' && wnDetailMatch) {
      const cfg = db.getWoniugouConfig(true);
      const dict = db.getDictionaries().dictionaries;
      const result = await woniugou.getProductDetail(cfg, wnDetailMatch[1], dict.category_tree);
      return sendJson(res, 200, result);
    }

    if (method === 'POST' && pathname === '/api/woniugou/products/pull') {
      const body = await readBody(req);
      const ids = Array.isArray(body.ids) ? body.ids.map(Number).filter(Boolean) : [];
      const addToExt = Boolean(body.addToExt);
      if (!ids.length) return sendJson(res, 400, { error: '请提供至少一个商品 ID' });

      const cfg = db.getWoniugouConfig(true);
      const dict = db.getDictionaries().dictionaries;
      const pulled = [];
      const failed = [];
      let effectiveMode = cfg.mode;

      for (const id of ids) {
        try {
          const detailRes = await woniugou.getProductDetail(cfg, id, dict.category_tree);
          effectiveMode = detailRes.mode;
          db.upsertProduct(detailRes.product, { inExtLib: addToExt ? true : undefined, isMock: detailRes.mode !== 'live' });
          pulled.push(detailRes.product.id);
        } catch (err) {
          failed.push({ id, error: err.message });
        }
      }

      db.addSyncLog(
        '拉取商品入库',
        effectiveMode,
        pulled.slice(0, 6).map((x) => '#' + x).join(', ') + (pulled.length > 6 ? ' ...' : ''),
        pulled.length,
        failed.length ? (pulled.length ? 'partial' : 'error') : 'ok',
        failed.length ? `成功 ${pulled.length}，失败 ${failed.length}: ${failed[0].error}` : `成功写入 SQLite（含 SKU、条码、采购价与解析参数）${addToExt ? '，并加入扩展库' : ''}`
      );
      return sendJson(res, 200, {
        ok: pulled.length > 0 || failed.length === 0,
        mode: effectiveMode,
        pulled,
        failed,
        bootstrap: buildBootstrapPayload()
      });
    }

    if (method === 'GET' && pathname === '/api/woniugou/updown-logs') {
      const cfg = db.getWoniugouConfig(true);
      const logs = await woniugou.getUpDownLogs(cfg, query);
      return sendJson(res, 200, logs);
    }

    if (method === 'GET' && pathname === '/api/products') {
      return sendJson(res, 200, { products: db.listAllProducts() });
    }

    const extMatch = pathname.match(/^\/api\/products\/(\d+)\/ext$/);
    if (method === 'PATCH' && extMatch) {
      const body = await readBody(req);
      db.setProductExtLib(extMatch[1], Boolean(body.inExtLib));
      return sendJson(res, 200, { ok: true });
    }

    const delProdMatch = pathname.match(/^\/api\/products\/(\d+)$/);
    if (method === 'DELETE' && delProdMatch) {
      db.deleteProduct(delProdMatch[1]);
      return sendJson(res, 200, { ok: true });
    }

    if (method === 'GET' && pathname === '/api/paired-sets') {
      return sendJson(res, 200, { pairedSets: db.listPairedSets() });
    }
    if (method === 'POST' && pathname === '/api/paired-sets') {
      const body = await readBody(req);
      db.upsertPairedSet(body);
      return sendJson(res, 200, { ok: true, id: body.id });
    }
    if (method === 'POST' && pathname === '/api/paired-sets/bulk-approve') {
      const body = await readBody(req);
      db.bulkApprovePending(body.ids);
      return sendJson(res, 200, { ok: true });
    }
    const pairMatch = pathname.match(/^\/api\/paired-sets\/([^/]+)$/);
    if (pairMatch) {
      if (method === 'PUT') {
        const body = await readBody(req);
        body.id = decodeURIComponent(pairMatch[1]);
        db.upsertPairedSet(body);
        return sendJson(res, 200, { ok: true });
      }
      if (method === 'DELETE') {
        db.deletePairedSet(decodeURIComponent(pairMatch[1]));
        return sendJson(res, 200, { ok: true });
      }
    }

    if (method === 'GET' && pathname === '/api/models') {
      return sendJson(res, 200, { models: db.listModels() });
    }
    if (method === 'POST' && pathname === '/api/models') {
      const body = await readBody(req);
      db.upsertModel(body);
      return sendJson(res, 200, { ok: true, id: body.id });
    }
    const modelMatch = pathname.match(/^\/api\/models\/([^/]+)$/);
    if (modelMatch) {
      if (method === 'PUT') {
        const body = await readBody(req);
        body.id = decodeURIComponent(modelMatch[1]);
        db.upsertModel(body);
        return sendJson(res, 200, { ok: true });
      }
      if (method === 'DELETE') {
        db.deleteModel(decodeURIComponent(modelMatch[1]));
        return sendJson(res, 200, { ok: true });
      }
    }

    if (method === 'GET' && pathname === '/api/bundle-config') {
      return sendJson(res, 200, { bundleCfg: db.getBundleCfg(), publishedAt: db.getPublishedAt() });
    }
    if (method === 'PUT' && pathname === '/api/bundle-config') {
      const body = await readBody(req);
      const saved = db.saveBundleCfg(body);
      return sendJson(res, 200, { ok: true, bundleCfg: saved, publishedAt: db.getPublishedAt() });
    }

    if (method === 'GET' && pathname === '/api/sync-logs') {
      return sendJson(res, 200, { logs: db.getSyncLogs(50) });
    }

    if (method === 'POST' && pathname === '/api/admin/reset') {
      db.resetDemoData();
      return sendJson(res, 200, { ok: true, bootstrap: buildBootstrapPayload() });
    }

    return sendJson(res, 404, { error: 'API endpoint not found', method, pathname });
  } catch (err) {
    console.error(`[API ERROR] ${method} ${pathname}:`, err.message);
    return sendJson(res, err.status || 500, { error: err.message || 'Internal Server Error' });
  }
}

db.initDb();

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (urlObj.pathname.startsWith('/api/')) {
    handleApi(req, res, urlObj);
    return;
  }
  serveStatic(urlObj.pathname, res);
});

server.listen(PORT, HOST, () => {
  const cfg = db.getWoniugouConfig(false);
  console.log(`========================================================`);
  console.log(`  逛逛运动 · 老客套装搭配生产系统 已在本地启动`);
  console.log(`  SQLite 数据库 : ${path.relative(ROOT_DIR, db.dbPath)}`);
  console.log(`  蜗牛购 API    : ${cfg.apiBase} (${cfg.mode === 'live' ? '实时直连' : '样本调试模式'})`);
  console.log(`  管理后台地址  : http://127.0.0.1:${PORT}/admin/index.html`);
  console.log(`  前台商城地址  : http://127.0.0.1:${PORT}/shop/index.html`);
  console.log(`========================================================`);
});
