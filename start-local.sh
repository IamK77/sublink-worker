#!/usr/bin/env bash
#
# 一键本地启动 sublink-worker（Node 服务，无需 Cloudflare 登录）
#
#   ./start-local.sh            # 默认端口 8787
#   PORT=9000 ./start-local.sh  # 自定义端口
#
set -euo pipefail

cd "$(dirname "$0")"

PORT="${PORT:-8787}"

# 1) 依赖（首次或缺失时安装）
if [ ! -d node_modules ]; then
  echo "==> installing dependencies (npm install)"
  npm install
fi

# 2) 构建 Node bundle
echo "==> building node server bundle"
npm run build:node

# 3) 启动
echo "==> starting on http://localhost:${PORT}  (Ctrl-C 退出)"
PORT="${PORT}" exec node dist/node-server.cjs
