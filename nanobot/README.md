# 蜗牛bot（HKUDS/nanobot 集成说明）

本项目已原生集成开源轻量级个人与运营 AI Agent 框架 [HKUDS/nanobot](https://github.com/HKUDS/nanobot)（作为 Python 边车服务运行），并在管理后台提供独立一级菜单「**蜗牛bot**」。

## 架构概览
- **官方 Nanobot 边车网关**：仅监听本机回环地址 `127.0.0.1:18765`（WebUI / WebSocket）与 `127.0.0.1:18790`（健康检查），通过 `trustedProxyAuth` 与 `gg-tj` 管理后台会话对接，无需二次输入密码。
- **鉴权反向代理**：`gg-tj` 对 `/nanobot/*` 的 HTTP 与 WebSocket 流量执行 `gg_admin_session` 会话校验，校验通过后注入私密内部断言头 `X-GG-Admin-Auth` 并转发至本机 Nanobot 网关。
- **零依赖业务 MCP Server**（`server/ggtj-mcp-server.js`）：以 `stdio` MCP 协议向 `蜗牛bot` 暴露 12 个实时业务工具，覆盖原始数据 6 大表查数、利润异常分析、商品与搭配检索、AI 搭配建议、订单漏斗及海淘三档推荐查询/重算/原始订单同步/Excel 模板导出。
- **内置运营 Skills**：`nanobot/workspace/skills/` 预置 `ggtj-data-analyst`、`gght-reco-ops`、`ggtj-outfit-ops`，在首次初始化或点击「同步配置与技能」时自动同步至 `data/nanobot/workspace/skills/`。

## 快速安装与启用
```bash
# 1. 安装 nanobot-ai 到独立虚拟环境（支持 uv 或 python3.11+ venv，带国内镜像回退）
bash nanobot/setup-nanobot.sh

# 2. 启动 gg-tj 后进入管理后台 → 左侧菜单「蜗牛bot」→ 点击「一键启动」
# （可选）在 .env 中开启随主服务自动拉起：
# NANOBOT_AUTOSTART=1
```

## 可选环境变量
| 变量名 | 默认值 | 说明 |
|---|---|---|
| `NANOBOT_BIN` | 自动探测 | `nanobot` 可执行文件路径（默认依次探测 `/opt/gg-tj/nanobot-venv/bin/nanobot`、`.nanobot-venv/bin/nanobot`、`PATH`） |
| `NANOBOT_HOME` | `data/nanobot` | Nanobot 实例数据目录（持久化会话、记忆与配置，部署 rsync 默认保留 `data/`） |
| `NANOBOT_WEB_PORT` | `18765` | Nanobot WebUI / WebSocket 本机监听端口 |
| `NANOBOT_GATEWAY_PORT` | `18790` | Nanobot 网关健康检查本机监听端口 |
| `NANOBOT_AUTOSTART` | `0` | 设为 `1` 时，若检测到 `nanobot` 已安装则随 `gg-tj` 自动启动 |
| `NANOBOT_MODE` | `managed` | `managed`（由 `gg-tj` 托管子进程）或 `external`（对接独立 systemd 服务） |

## 生产 Nginx 反向代理配置（WebSocket 必需）
若服务器在 `gg-tj`（默认 `127.0.0.1:13002`）前挂载了 Nginx，请确保放行 `/nanobot/ws` 的 WebSocket 协议升级，否则页面会出现「本地网关已断开，正在重连...」：

```nginx
location /nanobot/ws {
    proxy_pass http://127.0.0.1:13002;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 3600s;
}
```

