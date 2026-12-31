/* ==========================================================
   逛逛运动 · 管理后台独立一级菜单「蜗牛bot」（HKUDS/nanobot）
   - 内嵌官方 HKUDS/nanobot WebUI 工作台（鉴权反代 + trustedProxyAuth 免二次登录）
   - 展示并同步 3 套内置业务 Skills 与 12 项 ggtj MCP 实时查数/运营工具
   - 提供边车进程一键启停/重启、AI 中转站自动同步、配置表单与实时日志查看
   ========================================================== */
(function () {
  'use strict';

  var ctx = null;
  var state = {
    tab: 'workbench', // 'workbench' | 'tools' | 'config'
    loading: false,
    loaded: false,
    busy: false,
    busyText: '',
    error: '',
    status: null,
    initialSummary: null,
    logs: [],
    logsLoading: false,
    frameNonce: 1
  };

  var QUICK_PROMPTS = [
    {
      label: '📊 全站数据与利润体检',
      text: '请使用 $ggtj-data-analyst 帮我先看下全站概览，然后分析「订单利润列表」的整体营收、总毛利、亏损率，并列出亏损最多的前 5 笔异常订单及可能原因。'
    },
    {
      label: '🎯 海淘三档冷启动排查',
      text: '请使用 $gght-reco-ops 检查海淘三档推荐当前 6 项硬性校验状态，并找出订单数最高的 10 款冷启动（0共购全补位）或 2 档为空的商品，给出优化建议。'
    },
    {
      label: '📥 导出海淘三档 Excel',
      text: '请帮我调用 gght_reco_operate 执行一次海淘美妆域（domain=beauty）的 3 档 Excel 模板导出，并给我文件大小和下载链接。'
    },
    {
      label: '👕 套装毛利与搭配评估',
      text: '请使用 $ggtj-outfit-ops 查看当前已审核与待审核套装列表，找出毛利率偏低（<35%）的套装并结合商品库给出调价或替换建议。'
    }
  ];

  function esc(s) { return ctx ? ctx.esc(s) : String(s == null ? '' : s); }
  function ico(n, cls) { return ctx ? ctx.ico(n, cls) : ''; }

  function init(bridge) {
    ctx = bridge;
  }

  function setInitialSummary(summary) {
    if (summary && typeof summary === 'object') {
      state.initialSummary = summary;
    }
  }

  function getSidebarBadge() {
    if (state.status) {
      if (state.status.ready) return { text: '在线', cls: 'is-ok' };
      if (state.status.installed) return { text: '已装', cls: '' };
      return { text: '待装', cls: '' };
    }
    if (state.initialSummary && state.initialSummary.installed) {
      return { text: '已装', cls: '' };
    }
    return { text: 'AI', cls: '' };
  }

  function fetchStatus(opts) {
    if (!ctx || !ctx.hasApi()) {
      state.loaded = true;
      state.loading = false;
      if (ctx && ctx.isNanobotNav()) ctx.render();
      return Promise.resolve(null);
    }
    state.loading = true;
    state.error = '';
    if (!opts || !opts.silentRender) ctx.render();
    return ctx.api.getNanobotStatus().then(function (res) {
      state.loading = false;
      state.loaded = true;
      state.status = (res && res.status) || null;
      if (ctx && ctx.isNanobotNav()) ctx.render();
      return state.status;
    }).catch(function (err) {
      state.loading = false;
      state.loaded = true;
      state.error = (err && err.message) || '获取蜗牛bot 状态失败';
      if (ctx && ctx.isNanobotNav()) ctx.render();
      return null;
    });
  }

  function fetchLogs(silent) {
    if (!ctx || !ctx.hasApi()) return Promise.resolve([]);
    state.logsLoading = true;
    if (!silent && ctx.isNanobotNav()) ctx.render();
    return ctx.api.getNanobotLogs(160).then(function (res) {
      state.logsLoading = false;
      state.logs = (res && Array.isArray(res.logs)) ? res.logs : [];
      if (ctx && ctx.isNanobotNav()) ctx.render();
      return state.logs;
    }).catch(function () {
      state.logsLoading = false;
      if (ctx && ctx.isNanobotNav()) ctx.render();
      return [];
    });
  }

  function runAction(label, promiseFactory, opts) {
    if (state.busy || !ctx || !ctx.hasApi()) return;
    state.busy = true;
    state.busyText = label;
    ctx.render();
    promiseFactory().then(function (res) {
      state.busy = false;
      state.busyText = '';
      if (res && res.status) state.status = res.status;
      if (opts && opts.bumpFrame) state.frameNonce++;
      ctx.toast((opts && opts.okMsg) ? opts.okMsg(res) : (label + '完成'));
      if (state.tab === 'config') fetchLogs(true);
      ctx.render();
    }).catch(function (err) {
      state.busy = false;
      state.busyText = '';
      ctx.toast(label + '失败：' + ((err && err.message) || '请求异常'));
      fetchStatus({ silentRender: false });
    });
  }

  function renderTopLeft() {
    var st = state.status;
    var dotCls = st && st.ready ? 'is-ok' : (st && st.installed ? 'is-warn' : '');
    var dotTxt = st ? (st.ready ? '在线运行' : (st.installed ? '已安装·未启动' : '未安装环境')) : '检测中…';
    var mcpCnt = (st && Array.isArray(st.mcpTools)) ? st.mcpTools.length : 12;
    return '<div class="adm-top-l">' +
      '<h1>蜗牛bot</h1>' +
      '<span class="dot-status ' + dotCls + '"><i></i>' + esc(dotTxt) + '</span>' +
      '<span class="adm-top-sep"></span>' +
      '<div class="seg-group">' +
        '<button type="button" class="seg-btn' + (state.tab === 'workbench' ? ' on' : '') + '" data-act="nb-tab" data-v="workbench">AI 工作台</button>' +
        '<button type="button" class="seg-btn' + (state.tab === 'tools' ? ' on' : '') + '" data-act="nb-tab" data-v="tools">技能与 MCP <span class="cnt tnum">' + mcpCnt + '</span></button>' +
        '<button type="button" class="seg-btn' + (state.tab === 'config' ? ' on' : '') + '" data-act="nb-tab" data-v="config">服务与配置</button>' +
      '</div>' +
    '</div>';
  }

  function renderTopRight() {
    var st = state.status;
    var canWrite = !(ctx && ctx.isViewer && ctx.isViewer());
    var ready = Boolean(st && st.ready);
    var installed = Boolean(st && st.installed);
    var managed = !st || st.mode !== 'external';
    var dis = state.busy ? ' disabled' : '';

    return '<div class="adm-top-r">' +
      (ready
        ? '<a class="btn btn-ghost btn-sm" href="../nanobot/" target="_blank" title="在新标签页全屏打开官方 Nanobot WebUI">' + ico('external', 'sm') + ' 全屏打开</a>'
        : '') +
      '<button type="button" class="btn btn-ghost btn-sm" data-act="nb-refresh"' + dis + '>' + ico('refresh', 'sm') + ' 刷新</button>' +
      (canWrite
        ? '<button type="button" class="btn btn-ghost btn-sm" data-act="nb-sync"' + dis + ' title="将当前 AI 中转站密钥/模型与 3 套业务 Skills、12 项 MCP 工具同步至 Nanobot">' + ico('sliders', 'sm') + ' 同步配置与技能</button>'
        : '') +
      (canWrite && managed && ready
        ? '<button type="button" class="btn btn-ghost btn-sm" data-act="nb-restart"' + dis + '>重启</button>' +
          '<button type="button" class="btn btn-subtle btn-sm" data-act="nb-stop"' + dis + '>停止</button>'
        : '') +
      (canWrite && managed && !ready && installed
        ? '<button type="button" class="btn btn-primary btn-sm" data-act="nb-start"' + dis + '>' + ico('zap', 'sm') + (state.busy ? (' ' + esc(state.busyText || '启动中…')) : ' 一键启动蜗牛bot') + '</button>'
        : '') +
    '</div>';
  }

  function renderWorkbenchTab() {
    var st = state.status;
    var canWrite = !(ctx && ctx.isViewer && ctx.isViewer());

    if (state.loading && !st) {
      return '<div class="card"><div class="card-bd" style="padding:48px 24px;text-align:center"><div class="pg-m">正在检测 蜗牛bot（HKUDS/nanobot）运行状态…</div></div></div>';
    }

    if (st && st.ready) {
      var diag = st.proxyDiag || {};
      var nginxSnippet = 'location /nanobot/ws {\n  proxy_pass http://127.0.0.1:13002;\n  proxy_http_version 1.1;\n  proxy_set_header Upgrade $http_upgrade;\n  proxy_set_header Connection "upgrade";\n  proxy_set_header Host $host;\n  proxy_read_timeout 3600s;\n}';
      var wsWarnHtml = diag.wsUpgradeMissing
        ? '<div class="raw-meta-bar" style="border-color:var(--warn);background:var(--warn-bg)">' +
            '<div class="raw-meta-main">' +
              '<span class="tag tag-warn">⚠ 检测到前置 Nginx 未转发 WebSocket</span>' +
              '<span class="raw-meta-desc">已收到 ' + diag.nonUpgradeWsHits + ' 次未带 Upgrade 头的 /nanobot/ws 请求（最近 ' + esc(diag.lastNonUpgradeWsAt) + '），会导致页面提示「本地网关已断开」。请在服务器 Nginx 配置中添加 WebSocket 转发并 reload。</span>' +
            '</div>' +
            '<div class="raw-meta-details">' +
              '<button type="button" class="btn btn-primary btn-xs" data-act="copy-text" data-copy="' + esc(nginxSnippet) + '">' + ico('copy', 'sm') + ' 复制 Nginx WebSocket 配置</button>' +
            '</div>' +
          '</div>'
        : '';
      return '<div class="nb-workbench">' +
        wsWarnHtml +
        '<div class="nb-prompt-bar">' +
          '<span class="nb-prompt-lbl">' + ico('sparkles', 'sm') + ' 快捷指令（点击复制后在下方发送）：</span>' +
          '<div class="nb-prompt-list">' +
            QUICK_PROMPTS.map(function (q) {
              return '<button type="button" class="nb-prompt-chip" data-act="copy-text" data-copy="' + esc(q.text) + '" title="' + esc(q.text) + '">' + esc(q.label) + '</button>';
            }).join('') +
          '</div>' +
          '<button type="button" class="btn btn-subtle btn-xs" data-act="nb-reload-frame" title="重新加载内嵌 WebUI">' + ico('refresh', 'sm') + ' 重载画面</button>' +
        '</div>' +
        '<div class="nb-frame-wrap">' +
          '<iframe id="nb_webui_frame" class="nb-frame" src="../nanobot/?v=' + state.frameNonce + '" title="蜗牛bot · HKUDS/nanobot WebUI" allow="clipboard-read; clipboard-write"></iframe>' +
        '</div>' +
      '</div>';
    }

    var installed = Boolean(st && st.installed);
    var setupCmd = (st && st.setupCommand) || 'bash nanobot/setup-nanobot.sh';
    return '<div class="stack">' +
      '<div class="card">' +
        '<div class="card-bd nb-empty-hero">' +
          '<div class="nb-empty-badge">🐌 官方 HKUDS/nanobot 边车工作台</div>' +
          '<h2>' + (installed ? '蜗牛bot 环境已就绪，点击即可启动' : '尚未安装 HKUDS/nanobot 运行环境') + '</h2>' +
          '<p class="pg-m" style="max-width:640px;margin:6px auto 16px;line-height:1.65">' +
            (installed
              ? ('检测到 <code>' + esc(st.version || 'nanobot') + '</code>（' + esc(st.binPath) + '）。启动后将自动同步当前 AI 中转站模型、<code>ggtj</code> 12 项实时查数/运营 MCP 工具及 3 套业务 Skills，并通过管理后台会话免密进入完整 WebUI。')
              : '本项目以官方 <code>HKUDS/nanobot</code> Python 边车方式提供多会话工作台、长期记忆（Memory）、自定义 Skills 与外部 MCP 生态。在服务器执行一次安装脚本后即可在本页一键拉起。') +
          '</p>' +
          (installed
            ? (canWrite
                ? '<div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">' +
                    '<button type="button" class="btn btn-primary" data-act="nb-start"' + (state.busy ? ' disabled' : '') + '>' + ico('zap', 'sm') + (state.busy ? (' ' + esc(state.busyText || '正在启动…')) : ' 一键启动蜗牛bot') + '</button>' +
                    '<button type="button" class="btn btn-ghost" data-act="nb-tab" data-v="config">查看服务与端口配置</button>' +
                  '</div>'
                : '<div class="tag tag-warn">当前为只读账号，请联系管理员启动蜗牛bot 服务</div>')
            : '<div class="nb-cmd-box">' +
                '<code>' + esc(setupCmd) + '</code>' +
                '<button type="button" class="btn btn-primary btn-xs" data-act="copy-text" data-copy="' + esc(setupCmd) + '">' + ico('copy', 'sm') + ' 复制安装命令</button>' +
              '</div>' +
              '<div style="display:flex;gap:10px;justify-content:center;margin-top:14px;flex-wrap:wrap">' +
                '<button type="button" class="btn btn-ghost btn-sm" data-act="nb-refresh">' + ico('refresh', 'sm') + ' 安装完成后点此重新检测</button>' +
                '<button type="button" class="btn btn-subtle btn-sm" data-act="nb-tab" data-v="config">手动指定路径 / 对接外部实例</button>' +
              '</div>') +
        '</div>' +
      '</div>' +
      renderCapabilitiesGrid() +
    '</div>';
  }

  function renderCapabilitiesGrid() {
    var st = state.status || {};
    var skills = Array.isArray(st.skills) ? st.skills : [];
    var tools = Array.isArray(st.mcpTools) ? st.mcpTools : [];
    return '<div class="nb-cap-grid">' +
      '<div class="card">' +
        '<div class="card-hd"><h2>内置业务 Skills <span class="sub tnum">' + skills.length + ' 套</span></h2><span class="pg-m">在对话中输入 <code>$技能名</code> 即可触发</span></div>' +
        '<div class="card-bd stack" style="gap:10px">' +
          (skills.length
            ? skills.map(function (sk) {
                return '<div class="nb-skill-card">' +
                  '<div class="nb-skill-hd"><span class="nb-skill-emoji">' + esc(sk.emoji || '🧩') + '</span><b>$' + esc(sk.name) + '</b><span class="pg-m" style="margin-left:auto">' + esc(sk.path) + '</span></div>' +
                  '<div class="pg-m" style="line-height:1.55">' + esc(sk.description) + '</div>' +
                '</div>';
              }).join('')
            : '<div class="pg-m">暂无已加载技能</div>') +
        '</div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="card-hd"><h2>已接入 MCP 业务工具（@ggtj） <span class="sub tnum">' + tools.length + ' 项</span></h2><span class="pg-m">零依赖回环对接实时数据库与三档引擎</span></div>' +
        '<div class="pg-tbl-wrap"><table class="pg-tbl">' +
          '<thead><tr><th style="width:190px">工具名称</th><th>业务能力说明</th></tr></thead>' +
          '<tbody>' +
            (tools.length
              ? tools.map(function (t) {
                  return '<tr><td><code class="dp-code">' + esc(t.name) + '</code></td><td style="font-size:12.5px;color:var(--ink-2)">' + esc(t.description) + '</td></tr>';
                }).join('')
              : '<tr><td colspan="2" class="pg-m" style="text-align:center;padding:20px">请刷新状态查看工具清单</td></tr>') +
          '</tbody></table></div>' +
      '</div>' +
    '</div>';
  }

  function renderToolsTab() {
    var canWrite = !(ctx && ctx.isViewer && ctx.isViewer());
    return '<div class="stack">' +
      '<div class="raw-meta-bar">' +
        '<div class="raw-meta-main">' +
          '<span class="tag tag-purple">MCP Server: ggtj (stdio)</span>' +
          '<span class="raw-meta-desc">通过本机回环受限内部令牌直连当前运行中的 gg-tj 进程（严禁访问用户账号与密钥接口），在 Nanobot 中可直接 @ggtj 或自然语言调用。</span>' +
        '</div>' +
        (canWrite
          ? '<div class="raw-meta-details"><button type="button" class="btn btn-primary btn-xs" data-act="nb-sync"' + (state.busy ? ' disabled' : '') + '>' + ico('refresh', 'sm') + ' 同步配置与最新 Skills</button></div>'
          : '') +
      '</div>' +
      renderCapabilitiesGrid() +
    '</div>';
  }

  function renderConfigTab() {
    var st = state.status || {};
    var cfg = st.settings || {};
    var canWrite = !(ctx && ctx.isViewer && ctx.isViewer());
    var isExt = cfg.mode === 'external';

    var diag = st.proxyDiag || {};
    var wsSub = diag.wsUpgradeMissing
      ? '<span style="color:var(--warn);font-weight:600">前置 Nginx 未转发 WebSocket（拦截 ' + diag.nonUpgradeWsHits + ' 次）</span>'
      : ('健康端口 ' + esc(cfg.gatewayPort || 18790) + ' · WS 活跃 ' + (diag.wsActiveCount || 0) + ' / 累计 ' + (diag.wsUpgradeCount || 0));
    var kpis = '<div class="kpi-strip">' +
      '<div class="kpi-cell"><div class="k-lbl">运行状态</div><div class="k-val" style="color:' + (st.ready ? 'var(--ok)' : 'var(--ink-2)') + '">' + (st.ready ? '在线运行' : (st.installed ? '已停止' : '未安装')) + '</div><div class="k-sub tnum">' + (st.pid ? ('PID ' + st.pid + ' · 启动于 ' + esc(st.startedAt)) : ('模式：' + (isExt ? '外部服务' : '后台托管'))) + '</div></div>' +
      '<div class="kpi-cell"><div class="k-lbl">Nanobot 版本</div><div class="k-val" style="font-size:16px">' + esc(st.version || '未检测到') + '</div><div class="k-sub" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="' + esc(st.binPath || '') + '">' + esc(st.binPath || '运行 bash nanobot/setup-nanobot.sh 安装') + '</div></div>' +
      '<div class="kpi-cell"><div class="k-lbl">当前默认模型</div><div class="k-val" style="font-size:16px">' + esc(st.activeModel || st.aiRelayModel || '待配置') + '</div><div class="k-sub">' + (st.aiRelayReady ? '已就绪：可自动同步系统 AI 中转站' : '未检测到 AI 中转站 Key，可在 WebUI 中直接配置') + '</div></div>' +
      '<div class="kpi-cell"><div class="k-lbl">网关与 WebSocket 隧道</div><div class="k-val tnum">' + esc(cfg.webPort || 18765) + '</div><div class="k-sub tnum">' + wsSub + '</div></div>' +
    '</div>';

    var formHtml = '<div class="card">' +
      '<div class="card-hd"><h2>边车服务与鉴权代理配置</h2><span class="pg-m">数据目录：<code>' + esc(st.homeDir || 'data/nanobot') + '</code>（随 data/ 持久化保留）</span></div>' +
      '<div class="card-bd stack" style="gap:14px">' +
        '<div class="form-grid-3">' +
          '<label class="fld"><span>运行模式</span><select class="sel" id="nb_cfg_mode">' +
            '<option value="managed"' + (!isExt ? ' selected' : '') + '>后台托管子进程（推荐）</option>' +
            '<option value="external"' + (isExt ? ' selected' : '') + '>对接外部独立服务（systemd / Docker）</option>' +
          '</select></label>' +
          '<label class="fld"><span>WebUI 本机端口</span><input class="inp" type="number" id="nb_cfg_web_port" value="' + esc(cfg.webPort || 18765) + '" min="1024" max="65535"></label>' +
          '<label class="fld"><span>网关健康端口</span><input class="inp" type="number" id="nb_cfg_gw_port" value="' + esc(cfg.gatewayPort || 18790) + '" min="1024" max="65535"></label>' +
        '</div>' +
        '<div class="form-grid-3">' +
          '<label class="fld"><span>自定义 nanobot 路径（留空自动探测）</span><input class="inp" id="nb_cfg_bin" value="' + esc(cfg.binPath || '') + '" placeholder="/opt/gg-tj/nanobot-venv/bin/nanobot"></label>' +
          '<label class="fld"><span>实例数据目录（留空默认 data/nanobot）</span><input class="inp" id="nb_cfg_home" value="' + esc(cfg.homeDir || '') + '" placeholder="data/nanobot"></label>' +
          '<label class="fld"><span>机器人名称</span><input class="inp" id="nb_cfg_bot_name" value="' + esc(cfg.botName || '蜗牛bot') + '"></label>' +
        '</div>' +
        '<div style="display:flex;align-items:center;gap:20px;flex-wrap:wrap">' +
          '<label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-size:12.5px"><input type="checkbox" id="nb_cfg_sync_ai"' + (cfg.syncAiRelay !== false ? ' checked' : '') + '> 自动同步「系统管理 → API 配置（AI 中转站）」的模型与密钥</label>' +
          '<label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-size:12.5px"><input type="checkbox" id="nb_cfg_autostart"' + (cfg.autostart ? ' checked' : '') + '> 随 gg-tj 主服务启动时自动拉起 蜗牛bot</label>' +
        '</div>' +
        (canWrite
          ? '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
              '<button type="button" class="btn btn-primary btn-sm" data-act="nb-save-settings"' + (state.busy ? ' disabled' : '') + '>' + ico('save', 'sm') + ' 保存并同步配置</button>' +
              '<button type="button" class="btn btn-ghost btn-sm" data-act="nb-restart"' + (state.busy || !st.installed ? ' disabled' : '') + '>' + ico('refresh', 'sm') + ' 保存后重启生效</button>' +
            '</div>'
          : '') +
      '</div>' +
    '</div>';

    var logLines = state.logs.length
      ? state.logs.map(function (l) { return '[' + l.ts + '] [' + l.stream + '] ' + l.line; }).join('\n')
      : '暂无运行日志（点击启动蜗牛bot 后可在此查看实时输出）。';

    var logsHtml = '<div class="card">' +
      '<div class="card-hd">' +
        '<h2>边车运行日志 <span class="sub tnum">' + state.logs.length + ' 行</span></h2>' +
        '<button type="button" class="btn btn-ghost btn-xs" data-act="nb-refresh-logs"' + (state.logsLoading ? ' disabled' : '') + '>' + ico('refresh', 'sm') + ' 刷新日志</button>' +
      '</div>' +
      '<div class="card-bd"><pre class="raw-json-pre">' + esc(logLines) + '</pre></div>' +
    '</div>';

    return '<div class="stack">' + kpis + formHtml + logsHtml + '</div>';
  }

  function renderView() {
    if (!ctx || !ctx.hasApi()) {
      return '<div class="empty-state"><h3>蜗牛bot 需连接后端服务</h3><p>运行 <code>npm start</code> 后即可在后台启停并访问官方 HKUDS/nanobot AI 工作台。</p></div>';
    }
    if (!state.loaded && !state.loading) {
      setTimeout(function () { fetchStatus({ silentRender: false }); }, 0);
    }
    if (state.tab === 'tools') return renderToolsTab();
    if (state.tab === 'config') return renderConfigTab();
    return renderWorkbenchTab();
  }

  function handleClick(act, el) {
    switch (act) {
      case 'nb-tab': {
        var nextTab = el.getAttribute('data-v') || 'workbench';
        state.tab = nextTab;
        ctx.render();
        if (nextTab === 'config') fetchLogs(false);
        return true;
      }
      case 'nb-refresh':
        fetchStatus({ silentRender: false });
        if (state.tab === 'config') fetchLogs(true);
        return true;
      case 'nb-reload-frame':
        state.frameNonce++;
        ctx.render();
        return true;
      case 'nb-refresh-logs':
        fetchLogs(false);
        return true;
      case 'nb-start':
        runAction('启动蜗牛bot', function () { return ctx.api.startNanobot(); }, {
          bumpFrame: true,
          okMsg: function (res) {
            return (res && res.status && res.status.ready)
              ? '蜗牛bot 已启动并就绪'
              : '已发起启动，请稍候片刻刷新状态';
          }
        });
        return true;
      case 'nb-stop':
        runAction('停止蜗牛bot', function () { return ctx.api.stopNanobot(); }, {
          okMsg: function () { return '蜗牛bot 已停止'; }
        });
        return true;
      case 'nb-restart':
        runAction('重启蜗牛bot', function () { return ctx.api.restartNanobot(); }, {
          bumpFrame: true,
          okMsg: function (res) {
            return (res && res.status && res.status.ready)
              ? '蜗牛bot 重启成功'
              : '重启已完成，正在等待 WebUI 就绪';
          }
        });
        return true;
      case 'nb-sync':
        runAction('同步配置与技能', function () { return ctx.api.syncNanobotConfig(); }, {
          bumpFrame: true,
          okMsg: function (res) {
            var s = (res && res.sync) || {};
            return '已同步 ' + (s.mcpToolCount || 12) + ' 项 MCP 工具与 ' + ((s.syncedSkills && s.syncedSkills.length) || 3) + ' 套 Skills' + (s.aiSynced ? ('（模型：' + s.syncedModel + '）') : '');
          }
        });
        return true;
      case 'nb-save-settings': {
        var payload = {
          mode: (document.getElementById('nb_cfg_mode') || {}).value || 'managed',
          webPort: Number((document.getElementById('nb_cfg_web_port') || {}).value) || 18765,
          gatewayPort: Number((document.getElementById('nb_cfg_gw_port') || {}).value) || 18790,
          binPath: ((document.getElementById('nb_cfg_bin') || {}).value || '').trim(),
          homeDir: ((document.getElementById('nb_cfg_home') || {}).value || '').trim(),
          botName: ((document.getElementById('nb_cfg_bot_name') || {}).value || '蜗牛bot').trim(),
          syncAiRelay: Boolean((document.getElementById('nb_cfg_sync_ai') || {}).checked),
          autostart: Boolean((document.getElementById('nb_cfg_autostart') || {}).checked)
        };
        runAction('保存配置', function () { return ctx.api.saveNanobotSettings(payload); }, {
          okMsg: function () { return '蜗牛bot 配置已保存并写入 config.json'; }
        });
        return true;
      }
      default:
        return false;
    }
  }

  window.GG_NANOBOT = {
    init: init,
    setInitialSummary: setInitialSummary,
    getSidebarBadge: getSidebarBadge,
    fetchStatus: fetchStatus,
    renderTopLeft: renderTopLeft,
    renderTopRight: renderTopRight,
    renderView: renderView,
    handleClick: handleClick
  };
})();
