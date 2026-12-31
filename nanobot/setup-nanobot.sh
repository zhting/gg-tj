#!/usr/bin/env bash
# ==========================================================
# 逛逛运动 (gg-tj) · 官方 HKUDS/nanobot (蜗牛bot) 一键安装脚本
# - 自动创建独立 Python 3.11+ 虚拟环境并安装 nanobot-ai
# - 优先使用 uv，缺失时自动回退至 python3 -m venv + pip
# - 支持国内 PyPI 镜像回退（可通过 PIP_INDEX_URL / UV_INDEX_URL 覆盖）
# ==========================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

# 生产部署默认装在 /opt/gg-tj/nanobot-venv（独立于 app rsync 目录），本地默认装在 <repo>/.nanobot-venv
if [ -n "${NANOBOT_VENV:-}" ]; then
  VENV_DIR="${NANOBOT_VENV}"
elif [ -d "/opt/gg-tj" ] && [ -w "/opt/gg-tj" ]; then
  VENV_DIR="/opt/gg-tj/nanobot-venv"
else
  VENV_DIR="${APP_ROOT}/.nanobot-venv"
fi

NANOBOT_PKG="${NANOBOT_PKG:-nanobot-ai}"
FALLBACK_INDEX="${NANOBOT_FALLBACK_INDEX:-https://pypi.tuna.tsinghua.edu.cn/simple}"

echo "[蜗牛bot] 目标虚拟环境: ${VENV_DIR}"

# 优先使用 uv（速度快且自带 Python 管理）
UV_BIN=""
for cand in "$(command -v uv 2>/dev/null || true)" "$HOME/.local/bin/uv" "/opt/pipx/bin/uv" "/usr/local/bin/uv"; do
  if [ -n "$cand" ] && [ -x "$cand" ]; then
    UV_BIN="$cand"
    break
  fi
done

if [ -n "${UV_BIN}" ]; then
  echo "[蜗牛bot] 使用 uv: ${UV_BIN}"
  if [ ! -x "${VENV_DIR}/bin/python" ]; then
    "${UV_BIN}" venv "${VENV_DIR}" --python 3.12 || "${UV_BIN}" venv "${VENV_DIR}" --python 3.11 || "${UV_BIN}" venv "${VENV_DIR}"
  fi
  if ! "${UV_BIN}" pip install --python "${VENV_DIR}/bin/python" --upgrade "${NANOBOT_PKG}"; then
    echo "[蜗牛bot] 默认源安装失败，尝试切换国内镜像: ${FALLBACK_INDEX}"
    UV_INDEX_URL="${FALLBACK_INDEX}" "${UV_BIN}" pip install --python "${VENV_DIR}/bin/python" --upgrade "${NANOBOT_PKG}"
  fi
else
  PY_BIN=""
  for p in python3.12 python3.11 python3; do
    if command -v "$p" >/dev/null 2>&1; then
      if "$p" -c 'import sys; assert sys.version_info >= (3, 11)' >/dev/null 2>&1; then
        PY_BIN="$(command -v "$p")"
        break
      fi
    fi
  done
  if [ -z "${PY_BIN}" ]; then
    echo "[蜗牛bot] 错误：未找到 Python 3.11+，请先安装 Python 3.11+ 或 uv（https://docs.astral.sh/uv/）" >&2
    exit 1
  fi
  echo "[蜗牛bot] 使用 Python: ${PY_BIN}"
  if [ ! -x "${VENV_DIR}/bin/python" ]; then
    "${PY_BIN}" -m venv "${VENV_DIR}"
  fi
  "${VENV_DIR}/bin/pip" install --upgrade pip >/dev/null 2>&1 || true
  if ! "${VENV_DIR}/bin/pip" install --upgrade "${NANOBOT_PKG}"; then
    echo "[蜗牛bot] 默认源安装失败，尝试切换国内镜像: ${FALLBACK_INDEX}"
    "${VENV_DIR}/bin/pip" install --upgrade -i "${FALLBACK_INDEX}" "${NANOBOT_PKG}"
  fi
fi

if [ ! -x "${VENV_DIR}/bin/nanobot" ]; then
  echo "[蜗牛bot] 安装异常：未找到 ${VENV_DIR}/bin/nanobot" >&2
  exit 1
fi

echo "[蜗牛bot] 安装完成: $("${VENV_DIR}/bin/nanobot" --version)"
echo "[蜗牛bot] 可在管理后台「蜗牛bot → 服务与配置」中一键启动，或在 .env 中设置："
echo "  NANOBOT_BIN=${VENV_DIR}/bin/nanobot"
echo "  NANOBOT_AUTOSTART=1"
