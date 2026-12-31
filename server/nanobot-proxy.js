'use strict';

/* ==========================================================
   蜗牛bot（HKUDS/nanobot）鉴权 HTTP + WebSocket 反向代理
   - 仅放行通过 gg_admin_session 鉴权的管理端请求
   - 剥离外部伪造的 X-GG-Admin-Auth，仅在回环跳转注入真实管理员用户名
   - 将 nanobot 根路径 WebUI (/webui/bootstrap, /api/*, /assets/*, /ws)
     透明挂载到 /nanobot/ 子路径下，避免与 gg-tj 的 /api/settings 等路由冲突
   - 原生 Node.js net.connect 实现 WebSocket 升级隧道（零第三方依赖）
   ========================================================== */

const http = require('http');
const net = require('net');
const nanobotManager = require('./nanobot-manager');

const PREFIX = '/nanobot';

// Nanobot 专属根静态路径（gg-tj 本身无此类目录，用于兼容 Vite 动态 chunk / 字体 / 音频加载）
function isNanobotExclusiveAssetPath(pathname) {
  return (
    pathname.startsWith('/assets/') ||
    pathname.startsWith('/brand/') ||
    pathname.startsWith('/fonts/') ||
    pathname === '/notification.wav' ||
    pathname === '/asset-manifest.json'
  );
}

function isNanobotProxyPath(pathname) {
  return pathname === PREFIX || pathname.startsWith(PREFIX + '/') || isNanobotExclusiveAssetPath(pathname);
}

function buildSubpathShimScript() {
  return `<script>
(function(){
  var P = "${PREFIX}";
  if (window.__GG_NANOBOT_SHIM__) return;
  window.__GG_NANOBOT_SHIM__ = true;
  function rewritePath(u) {
    if (typeof u !== "string") return u;
    if (!u || u.indexOf(P + "/") === 0 || u === P) return u;
    if (/^(?:\\/api\\/|\\/webui\\/|\\/auth\\/|\\/media\\/|\\/assets\\/|\\/brand\\/|\\/fonts\\/|\\/ws(?:$|\\?|\\/)|\\/notification\\.wav|\\/manifest\\.json|\\/asset-manifest\\.json)/.test(u)) {
      return P + u;
    }
    try {
      var parsed = new URL(u, window.location.origin);
      if (parsed.origin === window.location.origin) {
        var pn = parsed.pathname || "";
        if (pn.indexOf(P + "/") !== 0 && /^(?:\\/api\\/|\\/webui\\/|\\/auth\\/|\\/media\\/|\\/assets\\/|\\/brand\\/|\\/fonts\\/|\\/ws(?:$|\\/)|\\/notification\\.wav|\\/manifest\\.json|\\/asset-manifest\\.json)/.test(pn)) {
          return parsed.origin + P + pn + parsed.search + parsed.hash;
        }
      }
    } catch (e) {}
    return u;
  }
  var origFetch = window.fetch;
  if (typeof origFetch === "function") {
    window.fetch = function(input, init) {
      if (typeof input === "string") {
        input = rewritePath(input);
      } else if (input && typeof input === "object" && typeof input.url === "string") {
        var nextUrl = rewritePath(input.url);
        if (nextUrl !== input.url && typeof Request === "function") {
          try { input = new Request(nextUrl, input); } catch (e) {}
        }
      }
      return origFetch.call(this, input, init);
    };
  }
  if (window.XMLHttpRequest && window.XMLHttpRequest.prototype) {
    var origOpen = window.XMLHttpRequest.prototype.open;
    window.XMLHttpRequest.prototype.open = function(method, url) {
      var args = Array.prototype.slice.call(arguments);
      if (typeof url === "string") args[1] = rewritePath(url);
      return origOpen.apply(this, args);
    };
  }
  if (typeof window.EventSource === "function") {
    var OrigES = window.EventSource;
    window.EventSource = function(url, cfg) {
      return new OrigES(rewritePath(String(url || "")), cfg);
    };
    window.EventSource.prototype = OrigES.prototype;
  }
  if (typeof window.WebSocket === "function") {
    var OrigWS = window.WebSocket;
    window.WebSocket = function(url, protocols) {
      var s = String(url || "");
      try {
        var u = new URL(s, window.location.href);
        var isWsPath = u.pathname === "/ws" || u.pathname === "/ws/" || u.pathname === P + "/ws" || u.pathname === P + "/ws/";
        if (isWsPath) {
          u.protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
          u.host = window.location.host;
          u.pathname = P + "/ws";
          s = u.toString();
        }
      } catch (e) {}
      return protocols !== undefined ? new OrigWS(s, protocols) : new OrigWS(s);
    };
    window.WebSocket.prototype = OrigWS.prototype;
    window.WebSocket.CONNECTING = OrigWS.CONNECTING;
    window.WebSocket.OPEN = OrigWS.OPEN;
    window.WebSocket.CLOSING = OrigWS.CLOSING;
    window.WebSocket.CLOSED = OrigWS.CLOSED;
  }
  // 防止 nanobot 的根路径 sw.js 劫持 gg-tj 管理后台作用域
  if (navigator && navigator.serviceWorker && typeof navigator.serviceWorker.register === "function") {
    navigator.serviceWorker.register = function() {
      return Promise.resolve({
        scope: window.location.origin + P + "/",
        active: null,
        installing: null,
        waiting: null,
        update: function() { return Promise.resolve(); },
        unregister: function() { return Promise.resolve(true); },
        addEventListener: function() {},
        removeEventListener: function() {}
      });
    };
  }
})();
</script>`;
}

const proxyDiag = {
  wsUpgradeCount: 0,
  wsActiveCount: 0,
  lastWsUpgradeAt: '',
  nonUpgradeWsHits: 0,
  lastNonUpgradeWsAt: '',
  lastWsError: ''
};

function nowIso() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function getProxyDiagnostics() {
  return {
    wsUpgradeCount: proxyDiag.wsUpgradeCount,
    wsActiveCount: proxyDiag.wsActiveCount,
    lastWsUpgradeAt: proxyDiag.lastWsUpgradeAt,
    nonUpgradeWsHits: proxyDiag.nonUpgradeWsHits,
    lastNonUpgradeWsAt: proxyDiag.lastNonUpgradeWsAt,
    wsUpgradeMissing: proxyDiag.nonUpgradeWsHits > 0 && proxyDiag.wsUpgradeCount === 0,
    lastWsError: proxyDiag.lastWsError
  };
}

function rewriteNanobotHtml(html) {
  let out = String(html || '');
  out = out.replace(/(src|href)="\/(assets|brand|fonts)\//g, `$1="${PREFIX}/$2/`);
  out = out.replace(/href="\/(manifest\.json|favicon\.ico|asset-manifest\.json)"/g, `href="${PREFIX}/$1"`);
  const shim = buildSubpathShimScript();
  if (/<head[^>]*>/i.test(out)) {
    out = out.replace(/<head[^>]*>/i, (m) => m + '\n' + shim);
  } else {
    out = shim + out;
  }
  return out;
}

function rewriteBootstrapPayload(rawBody) {
  try {
    const data = JSON.parse(rawBody);
    // 仅下发相对路径 ws_path 并移除 ws_url，让浏览器严格按当前页面的协议 (https→wss / http→ws) 与域名直连，
    // 彻底避免 Nginx 未透传 Host 或 X-Forwarded-Proto 导致的 ws:// 混合内容拦截或 127.0.0.1 错连
    data.ws_path = `${PREFIX}/ws`;
    delete data.ws_url;
    return JSON.stringify(data);
  } catch {
    return rawBody;
  }
}

function sanitizeUpstreamHeaders(reqHeaders, assertionHeader, username, forceIdentityEncoding) {
  const out = {};
  const hopByHop = new Set([
    'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
    'te', 'trailers', 'transfer-encoding', 'upgrade'
  ]);
  const lowerAssertion = assertionHeader.toLowerCase();
  for (const [k, v] of Object.entries(reqHeaders || {})) {
    const lk = k.toLowerCase();
    if (hopByHop.has(lk) || lk === lowerAssertion || lk === 'x-gg-internal-mcp-token') continue;
    out[k] = v;
  }
  if (forceIdentityEncoding) {
    out['accept-encoding'] = 'identity';
  }
  out[assertionHeader] = String(username || 'admin');
  return out;
}

function sendOfflineFallback(res, upstreamPath) {
  if (upstreamPath.startsWith('/api/') || upstreamPath.startsWith('/webui/')) {
    const body = JSON.stringify({ error: '蜗牛bot 服务未启动，请先在后台「蜗牛bot → 服务与配置」中启动' });
    res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(body);
    return;
  }
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>蜗牛bot 未启动</title>
  <style>body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#f8fafc;color:#18181b;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0}
  .box{max-width:440px;background:#fff;border:1px solid #e4e4e7;border-radius:14px;padding:28px;text-align:center;box-shadow:0 8px 30px rgba(0,0,0,.05)}
  h2{margin:0 0 8px;font-size:18px}p{margin:0;color:#71717a;font-size:13.5px;line-height:1.6}</style></head>
  <body><div class="box"><h2>🐌 蜗牛bot 暂未运行</h2><p>请在管理后台「蜗牛bot → 服务与配置」中点击启动，或执行 <code>bash nanobot/setup-nanobot.sh</code> 完成环境安装。</p></div></body></html>`;
  res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(html);
}

function proxyNanobotHttp(req, res, urlObj, adminSession) {
  if (!adminSession) {
    if (urlObj.pathname.startsWith(PREFIX + '/api/') || urlObj.pathname.startsWith(PREFIX + '/webui/')) {
      res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: '请先登录管理后台', code: 'AUTH_REQUIRED' }));
    } else {
      res.writeHead(302, { Location: '/admin/index.html', 'Cache-Control': 'no-store' });
      res.end();
    }
    return;
  }

  if (urlObj.pathname === PREFIX) {
    res.writeHead(302, { Location: PREFIX + '/' + (urlObj.search || ''), 'Cache-Control': 'no-store' });
    res.end();
    return;
  }

  let upstreamPath;
  if (urlObj.pathname.startsWith(PREFIX + '/')) {
    upstreamPath = urlObj.pathname.slice(PREFIX.length) || '/';
  } else {
    upstreamPath = urlObj.pathname;
  }

  // 检测前置 Nginx 未配置 WebSocket Upgrade 转发的典型症状
  if ((upstreamPath === '/ws' || upstreamPath === '/ws/') && String(req.headers.upgrade || '').toLowerCase() !== 'websocket') {
    proxyDiag.nonUpgradeWsHits++;
    proxyDiag.lastNonUpgradeWsAt = nowIso();
    if (proxyDiag.nonUpgradeWsHits <= 3 || proxyDiag.nonUpgradeWsHits % 10 === 0) {
      nanobotManager.pushLog('proxy', `收到非 WebSocket 升级请求 GET ${urlObj.pathname}（upgrade=${req.headers.upgrade || '空'}），请检查前置 Nginx 是否已配置 proxy_http_version 1.1 与 Upgrade/Connection 转发`);
    }
    res.writeHead(426, { 'Content-Type': 'application/json; charset=utf-8', Upgrade: 'websocket', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ error: '需要 WebSocket Upgrade，请检查前置反代（Nginx）配置' }));
    return;
  }

  const upstreamFullPath = upstreamPath + (urlObj.search || '');
  const ep = nanobotManager.getTargetEndpoint();

  const needsHtmlRewrite = req.method === 'GET' && (upstreamPath === '/' || upstreamPath === '/index.html');
  const needsBootstrapRewrite = req.method === 'GET' && upstreamPath === '/webui/bootstrap';
  const headers = sanitizeUpstreamHeaders(req.headers, ep.assertionHeader, adminSession.username, needsHtmlRewrite || needsBootstrapRewrite);

  const proxyReq = http.request(
    {
      host: ep.host,
      port: ep.webPort,
      path: upstreamFullPath,
      method: req.method,
      headers,
      timeout: 120000
    },
    (proxyRes) => {
      const respHeaders = Object.assign({}, proxyRes.headers);
      // 允许被同源管理后台 iframe 嵌入，同时防止跨站点击劫持
      delete respHeaders['x-frame-options'];
      respHeaders['x-frame-options'] = 'SAMEORIGIN';
      if (typeof respHeaders['content-security-policy'] === 'string') {
        respHeaders['content-security-policy'] = respHeaders['content-security-policy'].replace(/frame-ancestors\s+'none'/gi, "frame-ancestors 'self'");
      }

      const ct = String(respHeaders['content-type'] || '').toLowerCase();
      if ((needsHtmlRewrite && ct.includes('text/html')) || (needsBootstrapRewrite && ct.includes('application/json'))) {
        const chunks = [];
        proxyRes.on('data', (c) => chunks.push(c));
        proxyRes.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          const rewritten = needsBootstrapRewrite
            ? rewriteBootstrapPayload(raw)
            : rewriteNanobotHtml(raw);
          const buf = Buffer.from(rewritten, 'utf8');
          delete respHeaders['content-encoding'];
          delete respHeaders['transfer-encoding'];
          delete respHeaders['etag'];
          respHeaders['content-length'] = String(buf.length);
          respHeaders['cache-control'] = 'no-store';
          res.writeHead(proxyRes.statusCode || 200, respHeaders);
          res.end(buf);
        });
        return;
      }

      res.writeHead(proxyRes.statusCode || 200, respHeaders);
      proxyRes.pipe(res);
    }
  );

  proxyReq.on('error', () => {
    if (!res.headersSent) {
      sendOfflineFallback(res, upstreamPath);
    } else {
      res.end();
    }
  });

  proxyReq.on('timeout', () => {
    proxyReq.destroy();
    if (!res.headersSent) {
      res.writeHead(504, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: '蜗牛bot 响应超时' }));
    }
  });

  req.pipe(proxyReq);
}

function handleNanobotUpgrade(req, socket, head, getAdminSessionFromReq) {
  let urlObj;
  try {
    urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch {
    socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }

  if (!urlObj.pathname.startsWith(PREFIX + '/') && urlObj.pathname !== '/ws') {
    socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }

  const adminSession = getAdminSessionFromReq(req);
  if (!adminSession) {
    socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }

  const upstreamPath = urlObj.pathname.startsWith(PREFIX + '/')
    ? (urlObj.pathname.slice(PREFIX.length) || '/ws')
    : urlObj.pathname;
  const upstreamTarget = upstreamPath + (urlObj.search || '');
  const ep = nanobotManager.getTargetEndpoint();

  // 禁用 Node HTTP server 默认空闲超时并开启 TCP keepalive，保障 WebSocket 长连接不断开
  try {
    socket.setTimeout(0);
    socket.setNoDelay(true);
    socket.setKeepAlive(true, 30000);
  } catch {}

  let activeTracked = false;
  const releaseActive = () => {
    if (activeTracked) {
      activeTracked = false;
      proxyDiag.wsActiveCount = Math.max(0, proxyDiag.wsActiveCount - 1);
    }
  };

  const upstream = net.connect(ep.webPort, ep.host, () => {
    try {
      upstream.setTimeout(0);
      upstream.setNoDelay(true);
      upstream.setKeepAlive(true, 30000);
    } catch {}
    proxyDiag.wsUpgradeCount++;
    proxyDiag.wsActiveCount++;
    proxyDiag.lastWsUpgradeAt = nowIso();
    proxyDiag.lastWsError = '';
    activeTracked = true;

    const rawHeaders = [];
    const lowerAssertion = ep.assertionHeader.toLowerCase();
    for (let i = 0; i < (req.rawHeaders || []).length; i += 2) {
      const k = req.rawHeaders[i];
      const v = req.rawHeaders[i + 1];
      const lk = String(k).toLowerCase();
      if (lk === lowerAssertion || lk === 'x-gg-internal-mcp-token') continue;
      rawHeaders.push(`${k}: ${v}`);
    }
    rawHeaders.push(`${ep.assertionHeader}: ${adminSession.username}`);
    const reqLine = `${req.method || 'GET'} ${upstreamTarget} HTTP/1.1\r\n${rawHeaders.join('\r\n')}\r\n\r\n`;
    upstream.write(reqLine);
    if (head && head.length) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });

  upstream.on('error', (err) => {
    releaseActive();
    proxyDiag.lastWsError = err ? (err.code || err.message) : 'upstream error';
    nanobotManager.pushLog('proxy', `WebSocket 上游连接失败 (${ep.host}:${ep.webPort}): ${proxyDiag.lastWsError}`);
    try {
      socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
    } catch {}
    socket.destroy();
  });

  upstream.on('close', () => {
    releaseActive();
    if (!socket.destroyed) socket.end();
  });

  socket.on('error', () => {
    releaseActive();
    upstream.destroy();
  });

  socket.on('close', () => {
    releaseActive();
    if (!upstream.destroyed) upstream.end();
  });
}

module.exports = {
  PREFIX,
  isNanobotProxyPath,
  proxyNanobotHttp,
  handleNanobotUpgrade,
  getProxyDiagnostics
};
