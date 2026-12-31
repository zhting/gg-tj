'use strict';

/* ==========================================================
   蜗牛bot（官方 HKUDS/nanobot）Python 边车进程与配置管理器
   - 自动探测 nanobot 可执行文件（env / /opt/gg-tj/nanobot-venv / .nanobot-venv / PATH）
   - 同步 gg-tj 的 AI 中转站配置、ggtj stdio MCP Server 与工作区 3 套业务 Skills
   - 配置 channels.websocket.trustedProxyAuth（仅回环 + 私密断言头），与后台会话无缝衔接
   - 提供 start / stop / restart / status / logs / syncConfig 全生命周期管理
   ========================================================== */

const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');
const db = require('./db');
const { TOOLS: MCP_TOOLS } = require('./ggtj-mcp-server');

const ROOT_DIR = path.resolve(__dirname, '..');
const TEMPLATE_WORKSPACE_DIR = path.join(ROOT_DIR, 'nanobot', 'workspace');
const MCP_SERVER_SCRIPT = path.join(ROOT_DIR, 'server', 'ggtj-mcp-server.js');
const SETTING_KEY = 'nanobot_runtime_config';
const ASSERTION_HEADER = 'X-GG-Admin-Auth';
const MAX_LOG_LINES = 250;

// 进程内随机 MCP 内部鉴权令牌（仅注入 stdio 子进程环境变量，不落盘日志）
const INTERNAL_MCP_TOKEN = crypto.randomBytes(24).toString('hex');

const DEFAULT_SETTINGS = {
  mode: String(process.env.NANOBOT_MODE || 'managed').toLowerCase() === 'external' ? 'external' : 'managed',
  binPath: String(process.env.NANOBOT_BIN || '').trim(),
  homeDir: String(process.env.NANOBOT_HOME || '').trim(),
  webPort: clampPort(process.env.NANOBOT_WEB_PORT, 18765),
  gatewayPort: clampPort(process.env.NANOBOT_GATEWAY_PORT, 18790),
  externalHost: '127.0.0.1',
  autostart: String(process.env.NANOBOT_AUTOSTART || '') === '1',
  syncAiRelay: true,
  botName: '蜗牛bot',
  botIcon: '🐌'
};

let childProc = null;
let childPid = null;
let startedAt = '';
let lastExitCode = null;
let lastExitSignal = null;
let lastError = '';
let lastSyncAt = '';
let currentServerPort = Number(process.env.PORT) || 3000;
let versionCache = { bin: '', version: '' };
const logBuffer = [];

function clampPort(v, fallback) {
  const n = Number(v);
  if (Number.isInteger(n) && n >= 1024 && n <= 65535) return n;
  return fallback;
}

function nowIso() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function stripAnsi(str) {
  return String(str || '').replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
}

function pushLog(stream, rawText) {
  const lines = stripAnsi(rawText).split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trimEnd();
    if (!trimmed) continue;
    // 防止意外泄露内部令牌
    const safe = trimmed.split(INTERNAL_MCP_TOKEN).join('***');
    logBuffer.push({ ts: nowIso(), stream, line: safe });
    if (logBuffer.length > MAX_LOG_LINES) logBuffer.shift();
  }
}

function isExecutableFile(filePath) {
  if (!filePath) return false;
  try {
    fs.accessSync(filePath, fs.constants.X_OK);
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function sanitizeExternalHost(raw) {
  const h = String(raw || '127.0.0.1').trim();
  // 严格限制仅本机或私网地址，防止 SSRF
  if (h === '127.0.0.1' || h === 'localhost' || h === '::1') return h;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return h;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(h)) return h;
  if (/^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(h)) return h;
  return '127.0.0.1';
}

function getSettings() {
  let saved = {};
  try {
    const raw = db.getAppSetting(SETTING_KEY, '');
    if (raw) saved = JSON.parse(raw);
  } catch {
    saved = {};
  }
  const merged = Object.assign({}, DEFAULT_SETTINGS, saved);
  merged.mode = merged.mode === 'external' ? 'external' : 'managed';
  merged.binPath = String(merged.binPath || '').trim();
  merged.homeDir = String(merged.homeDir || '').trim();
  merged.webPort = clampPort(merged.webPort, DEFAULT_SETTINGS.webPort);
  merged.gatewayPort = clampPort(merged.gatewayPort, DEFAULT_SETTINGS.gatewayPort);
  merged.externalHost = sanitizeExternalHost(merged.externalHost);
  merged.autostart = Boolean(merged.autostart);
  merged.syncAiRelay = merged.syncAiRelay !== false;
  merged.botName = String(merged.botName || '蜗牛bot').trim().slice(0, 40) || '蜗牛bot';
  merged.botIcon = String(merged.botIcon || '🐌').trim().slice(0, 8) || '🐌';
  return merged;
}

function updateSettings(patch = {}) {
  const cur = getSettings();
  const next = Object.assign({}, cur);
  if (patch.mode !== undefined) next.mode = patch.mode === 'external' ? 'external' : 'managed';
  if (patch.binPath !== undefined) next.binPath = String(patch.binPath || '').trim();
  if (patch.homeDir !== undefined) next.homeDir = String(patch.homeDir || '').trim();
  if (patch.webPort !== undefined) next.webPort = clampPort(patch.webPort, cur.webPort);
  if (patch.gatewayPort !== undefined) next.gatewayPort = clampPort(patch.gatewayPort, cur.gatewayPort);
  if (patch.externalHost !== undefined) next.externalHost = sanitizeExternalHost(patch.externalHost);
  if (patch.autostart !== undefined) next.autostart = Boolean(patch.autostart);
  if (patch.syncAiRelay !== undefined) next.syncAiRelay = Boolean(patch.syncAiRelay);
  if (patch.botName !== undefined) next.botName = String(patch.botName || '蜗牛bot').trim().slice(0, 40) || '蜗牛bot';
  if (patch.botIcon !== undefined) next.botIcon = String(patch.botIcon || '🐌').trim().slice(0, 8) || '🐌';
  db.setAppSetting(SETTING_KEY, JSON.stringify(next));
  versionCache = { bin: '', version: '' };
  return next;
}

function resolveHomeDir(cfg) {
  const c = cfg || getSettings();
  if (c.homeDir) return path.resolve(c.homeDir);
  if (process.env.NANOBOT_HOME) return path.resolve(process.env.NANOBOT_HOME);
  return path.join(ROOT_DIR, 'data', 'nanobot');
}

function detectNanobotBinary(customBin) {
  const c = getSettings();
  const candidates = [];
  if (customBin) candidates.push(customBin);
  if (c.binPath) candidates.push(c.binPath);
  if (process.env.NANOBOT_BIN) candidates.push(process.env.NANOBOT_BIN);
  candidates.push(
    '/opt/gg-tj/nanobot-venv/bin/nanobot',
    path.join(ROOT_DIR, '.nanobot-venv', 'bin', 'nanobot'),
    path.join(process.env.HOME || '/home/antigravity', '.local', 'bin', 'nanobot'),
    '/usr/local/bin/nanobot'
  );
  for (const cand of candidates) {
    if (isExecutableFile(cand)) return cand;
  }
  try {
    const found = execFileSync('which', ['nanobot'], { encoding: 'utf8', timeout: 2500, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (found && isExecutableFile(found)) return found;
  } catch {}
  return '';
}

function getBinaryVersion(binPath) {
  if (!binPath) return '';
  if (versionCache.bin === binPath && versionCache.version) return versionCache.version;
  try {
    const out = execFileSync(binPath, ['--version'], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    versionCache = { bin: binPath, version: stripAnsi(out) };
    return versionCache.version;
  } catch {
    return '';
  }
}

function listManagedSkills() {
  const skillsDir = path.join(TEMPLATE_WORKSPACE_DIR, 'skills');
  if (!fs.existsSync(skillsDir)) return [];
  const entries = fs.readdirSync(skillsDir, { withFileTypes: true }).filter((d) => d.isDirectory());
  return entries.map((d) => {
    const file = path.join(skillsDir, d.name, 'SKILL.md');
    let description = '';
    let emoji = '🧩';
    let name = d.name;
    try {
      const content = fs.readFileSync(file, 'utf8');
      const fm = content.match(/^---\n([\s\S]*?)\n---/);
      if (fm) {
        const nameM = fm[1].match(/^name:\s*(.+)$/m);
        const descM = fm[1].match(/^description:\s*(.+)$/m);
        const metaM = fm[1].match(/^metadata:\s*(.+)$/m);
        if (nameM) name = nameM[1].trim().replace(/^["']|["']$/g, '');
        if (descM) description = descM[1].trim().replace(/^["']|["']$/g, '');
        if (metaM) {
          try {
            const mObj = JSON.parse(metaM[1].trim());
            if (mObj && mObj.nanobot && mObj.nanobot.emoji) emoji = mObj.nanobot.emoji;
          } catch {}
        }
      }
    } catch {}
    return { id: d.name, name, emoji, description, path: `nanobot/workspace/skills/${d.name}/SKILL.md` };
  });
}

function syncWorkspaceFiles(homeDir) {
  const wsDir = path.join(homeDir, 'workspace');
  const wsSkillsDir = path.join(wsDir, 'skills');
  const wsExportsDir = path.join(wsDir, 'exports');
  fs.mkdirSync(wsSkillsDir, { recursive: true });
  fs.mkdirSync(wsExportsDir, { recursive: true });

  // 模板指引文件：仅首次不存在时写入，保留管理员在 WebUI 中自定义的内容
  for (const fname of ['AGENTS.md', 'SOUL.md', 'USER.md']) {
    const src = path.join(TEMPLATE_WORKSPACE_DIR, fname);
    const dst = path.join(wsDir, fname);
    if (fs.existsSync(src) && !fs.existsSync(dst)) {
      fs.copyFileSync(src, dst);
    }
  }

  // 托管业务 Skills：始终保持最新，随代码发布自动更新
  const srcSkillsDir = path.join(TEMPLATE_WORKSPACE_DIR, 'skills');
  const syncedSkills = [];
  if (fs.existsSync(srcSkillsDir)) {
    for (const entry of fs.readdirSync(srcSkillsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const srcSkill = path.join(srcSkillsDir, entry.name, 'SKILL.md');
      if (!fs.existsSync(srcSkill)) continue;
      const dstDir = path.join(wsSkillsDir, entry.name);
      fs.mkdirSync(dstDir, { recursive: true });
      fs.copyFileSync(srcSkill, path.join(dstDir, 'SKILL.md'));
      syncedSkills.push(entry.name);
    }
  }
  return { wsDir, syncedSkills };
}

function syncConfigAndWorkspace(opts = {}) {
  const cfg = getSettings();
  const homeDir = resolveHomeDir(cfg);
  fs.mkdirSync(homeDir, { recursive: true });
  const { wsDir, syncedSkills } = syncWorkspaceFiles(homeDir);
  const serverPort = Number(opts.serverPort) || currentServerPort || 3000;

  const configPath = path.join(homeDir, 'config.json');
  let existing = {};
  if (fs.existsSync(configPath)) {
    try {
      existing = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    } catch {
      existing = {};
    }
  }

  const next = Object.assign({}, existing);
  next.gateway = Object.assign({}, existing.gateway || {}, {
    host: '127.0.0.1',
    port: cfg.gatewayPort
  });

  next.channels = Object.assign({}, existing.channels || {});
  next.channels.websocket = Object.assign({}, (existing.channels && existing.channels.websocket) || {}, {
    enabled: true,
    host: '127.0.0.1',
    port: cfg.webPort,
    path: '/ws',
    allowFrom: ['*'],
    streaming: true,
    websocketRequiresToken: true,
    trustedProxyAuth: {
      trustedPeerCidrs: ['127.0.0.1/32', '::1/128'],
      assertionHeader: ASSERTION_HEADER
    }
  });

  next.agents = Object.assign({}, existing.agents || {});
  next.agents.defaults = Object.assign({}, (existing.agents && existing.agents.defaults) || {}, {
    workspace: wsDir,
    botName: cfg.botName,
    botIcon: cfg.botIcon
  });

  next.tools = Object.assign({}, existing.tools || {});
  if (next.tools.restrictToWorkspace === undefined) {
    next.tools.restrictToWorkspace = true;
  }
  next.tools.mcpServers = Object.assign({}, (existing.tools && existing.tools.mcpServers) || {});
  next.tools.mcpServers.ggtj = {
    type: 'stdio',
    command: process.execPath,
    args: [MCP_SERVER_SCRIPT],
    env: {
      GGTJ_INTERNAL_URL: `http://127.0.0.1:${serverPort}`,
      GGTJ_INTERNAL_TOKEN: INTERNAL_MCP_TOKEN,
      NANOBOT_WORKSPACE: wsDir
    },
    toolTimeout: 60
  };

  let aiSynced = false;
  let syncedModel = '';
  if (cfg.syncAiRelay) {
    const aiCfg = db.getAiRelayConfig(true);
    if (aiCfg && aiCfg.baseUrl && aiCfg.apiKey) {
      next.providers = Object.assign({}, existing.providers || {});
      next.providers.custom = Object.assign({}, (existing.providers && existing.providers.custom) || {}, {
        displayName: '逛逛 AI 中转站',
        apiKey: aiCfg.apiKey,
        apiBase: aiCfg.baseUrl
      });
      next.modelPresets = Object.assign({}, existing.modelPresets || {});
      const modelId = String(aiCfg.defaultModel || 'gpt-4o-mini').trim();
      next.modelPresets.gg_primary = Object.assign({}, (existing.modelPresets && existing.modelPresets.gg_primary) || {}, {
        provider: 'custom',
        model: modelId,
        supportsImages: true,
        maxTokens: 8192,
        contextWindowTokens: 128000,
        temperature: 0.2
      });
      // 若尚未指定 modelPreset 或仍为 gg_primary，则同步为当前默认模型
      if (!next.agents.defaults.modelPreset || next.agents.defaults.modelPreset === 'gg_primary') {
        next.agents.defaults.modelPreset = 'gg_primary';
        next.agents.defaults.model = modelId;
        next.agents.defaults.provider = 'custom';
      }
      aiSynced = true;
      syncedModel = modelId;
    }
  }

  const tmpPath = configPath + '.tmp';
  fs.writeFileSync(tmpPath, JSON.stringify(next, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmpPath, configPath);
  lastSyncAt = nowIso();

  return {
    configPath,
    workspaceDir: wsDir,
    syncedSkills,
    aiSynced,
    syncedModel,
    mcpToolCount: MCP_TOOLS.length,
    syncedAt: lastSyncAt
  };
}

function probeHttp(host, port, urlPath, headers = {}, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const req = http.request({ host, port, path: urlPath, method: 'GET', headers, timeout: timeoutMs }, (res) => {
      let body = '';
      res.on('data', (c) => { if (body.length < 4096) body += c; });
      res.on('end', () => resolve({ ok: res.statusCode >= 200 && res.statusCode < 400, status: res.statusCode, body }));
    });
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, status: 0, error: 'timeout' }); });
    req.on('error', (err) => resolve({ ok: false, status: 0, error: err.code || err.message }));
    req.end();
  });
}

function getTargetEndpoint() {
  const cfg = getSettings();
  const host = cfg.mode === 'external' ? cfg.externalHost : '127.0.0.1';
  return {
    host,
    webPort: cfg.webPort,
    gatewayPort: cfg.gatewayPort,
    assertionHeader: ASSERTION_HEADER
  };
}

async function getStatus() {
  const cfg = getSettings();
  const homeDir = resolveHomeDir(cfg);
  const binPath = detectNanobotBinary();
  const version = binPath ? getBinaryVersion(binPath) : '';
  const ep = getTargetEndpoint();
  const [gwHealth, webProbe] = await Promise.all([
    probeHttp(ep.host, ep.gatewayPort, '/health', {}, 1200),
    probeHttp(ep.host, ep.webPort, '/webui/bootstrap', { [ASSERTION_HEADER]: 'gg-healthcheck' }, 1500)
  ]);

  let bootstrapModel = '';
  if (webProbe.ok && webProbe.body) {
    try {
      const parsed = JSON.parse(webProbe.body);
      bootstrapModel = parsed.model_name || '';
    } catch {}
  }

  const managedRunning = Boolean(childProc && !childProc.killed && childProc.exitCode === null);
  const ready = Boolean(webProbe.ok);
  const aiCfg = db.getAiRelayConfig(false);

  return {
    installed: Boolean(binPath),
    binPath,
    version,
    mode: cfg.mode,
    managedRunning,
    pid: managedRunning ? childPid : null,
    startedAt: managedRunning ? startedAt : '',
    ready,
    gatewayHealthy: Boolean(gwHealth.ok),
    webuiReachable: Boolean(webProbe.ok),
    webuiStatus: webProbe.status || 0,
    activeModel: bootstrapModel,
    homeDir,
    configExists: fs.existsSync(path.join(homeDir, 'config.json')),
    lastSyncAt,
    lastExitCode,
    lastExitSignal,
    lastError,
    settings: cfg,
    aiRelayReady: Boolean(aiCfg && aiCfg.hasApiKey && aiCfg.baseUrl),
    aiRelayModel: aiCfg ? aiCfg.defaultModel : '',
    skills: listManagedSkills(),
    mcpTools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
    webuiPath: '/nanobot/',
    setupCommand: 'bash nanobot/setup-nanobot.sh'
  };
}

function getLogs(limit = 120) {
  const n = Math.max(10, Math.min(MAX_LOG_LINES, Number(limit) || 120));
  return logBuffer.slice(-n);
}

async function waitUntilReady(timeoutMs = 22000) {
  const ep = getTargetEndpoint();
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (childProc && childProc.exitCode !== null) {
      throw new Error(`nanobot 进程提前退出 (code=${childProc.exitCode})：${lastError || '请查看运行日志'}`);
    }
    const [webProbe, gwProbe] = await Promise.all([
      probeHttp(ep.host, ep.webPort, '/webui/bootstrap', { [ASSERTION_HEADER]: 'gg-healthcheck' }, 1000),
      probeHttp(ep.host, ep.gatewayPort, '/health', {}, 1000)
    ]);
    if (webProbe.ok && gwProbe.ok) return true;
    await new Promise((r) => setTimeout(r, 350));
  }
  return false;
}

async function start(opts = {}) {
  if (opts.serverPort) currentServerPort = Number(opts.serverPort);
  const cfg = getSettings();
  if (cfg.mode === 'external') {
    syncConfigAndWorkspace({ serverPort: currentServerPort });
    return await getStatus();
  }

  const existingStatus = await getStatus();
  if (existingStatus.managedRunning && existingStatus.ready) {
    return existingStatus;
  }

  const binPath = detectNanobotBinary();
  if (!binPath) {
    lastError = '未检测到 nanobot 可执行文件，请先在服务器运行 bash nanobot/setup-nanobot.sh 安装 nanobot-ai';
    throw new Error(lastError);
  }

  // 如果已有托管子进程但未响应，先清理
  if (childProc && childProc.exitCode === null) {
    await stop();
  }

  const syncRes = syncConfigAndWorkspace({ serverPort: currentServerPort });
  const homeDir = resolveHomeDir(cfg);
  lastError = '';
  lastExitCode = null;
  lastExitSignal = null;

  pushLog('sys', `正在启动 ${binPath} --home ${homeDir} gateway --foreground (WebUI :${cfg.webPort}, Health :${cfg.gatewayPort})`);
  const env = Object.assign({}, process.env, {
    PYTHONUNBUFFERED: '1',
    NANOBOT_HOME: homeDir
  });

  const proc = spawn(binPath, ['--home', homeDir, 'gateway', '--foreground'], {
    cwd: ROOT_DIR,
    env,
    stdio: ['ignore', 'pipe', 'pipe']
  });

  childProc = proc;
  childPid = proc.pid;
  startedAt = nowIso();

  proc.stdout.on('data', (chunk) => pushLog('stdout', chunk.toString('utf8')));
  proc.stderr.on('data', (chunk) => pushLog('stderr', chunk.toString('utf8')));
  proc.on('error', (err) => {
    lastError = err.message;
    pushLog('err', `进程启动失败: ${err.message}`);
  });
  proc.on('exit', (code, signal) => {
    lastExitCode = code;
    lastExitSignal = signal;
    pushLog('sys', `nanobot 进程已退出 (code=${code}, signal=${signal || 'none'})`);
    if (childProc === proc) {
      childProc = null;
      childPid = null;
    }
  });

  const ready = await waitUntilReady(opts.timeoutMs || 22000);
  if (!ready) {
    pushLog('sys', '等待 WebUI 就绪超时，进程可能仍在初始化 MCP 或依赖，请稍后刷新状态');
  }
  const st = await getStatus();
  st.sync = syncRes;
  return st;
}

async function stop() {
  const proc = childProc;
  if (!proc || proc.exitCode !== null) {
    childProc = null;
    childPid = null;
    return await getStatus();
  }
  pushLog('sys', `正在停止 nanobot 进程 (PID ${proc.pid})…`);
  await new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    proc.once('exit', finish);
    try { proc.kill('SIGTERM'); } catch {}
    setTimeout(() => {
      if (!settled) {
        try { proc.kill('SIGKILL'); } catch {}
        setTimeout(finish, 300);
      }
    }, 4500);
  });
  childProc = null;
  childPid = null;
  return await getStatus();
}

async function restart(opts = {}) {
  await stop();
  return await start(opts);
}

function setServerPort(port) {
  if (Number(port) > 0) currentServerPort = Number(port);
}

function verifyInternalMcpToken(req) {
  const remote = String((req.socket && req.socket.remoteAddress) || '');
  const isLoopback = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
  if (!isLoopback) return false;
  const supplied = String(req.headers['x-gg-internal-mcp-token'] || '');
  if (!supplied || supplied.length !== INTERNAL_MCP_TOKEN.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(INTERNAL_MCP_TOKEN));
  } catch {
    return false;
  }
}

function maybeAutostart(serverPort) {
  setServerPort(serverPort);
  const cfg = getSettings();
  if (!cfg.autostart || cfg.mode !== 'managed') return;
  const bin = detectNanobotBinary();
  if (!bin) return;
  start({ serverPort }).catch((err) => {
    pushLog('err', `自动启动失败: ${err.message}`);
  });
}

function shutdownSync() {
  if (childProc && childProc.exitCode === null) {
    try { childProc.kill('SIGTERM'); } catch {}
  }
}

process.on('exit', shutdownSync);

module.exports = {
  ASSERTION_HEADER,
  getSettings,
  updateSettings,
  getTargetEndpoint,
  detectNanobotBinary,
  listManagedSkills,
  syncConfigAndWorkspace,
  getStatus,
  getLogs,
  pushLog,
  start,
  stop,
  restart,
  setServerPort,
  verifyInternalMcpToken,
  maybeAutostart,
  shutdownSync
};
