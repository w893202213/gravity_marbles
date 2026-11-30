#!/usr/bin/env bash
# =====================================================
# 引力弹珠 · 本地启动脚本（Mac / Linux）
# 双击此文件即可自动启动本地服务器并打开浏览器
# 依赖：系统自带的 python3（Mac 自带；大多数 Linux 也自带）
# =====================================================

set -e

# 脚本所在目录 = web/
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

# 找一个空闲端口（从 8765 开始）
PORT=8765
while lsof -ti:$PORT >/dev/null 2>&1; do
  PORT=$((PORT + 1))
done

echo ""
echo "=========================================="
echo "  引力弹珠 · Gravity Marbles"
echo "=========================================="
echo ""
echo "  启动本地服务器..."
echo "  URL: http://localhost:${PORT}/"
echo ""

# 用 python3 起 HTTP server（零依赖，纯标准库）
# 先检测 python3 是否存在
if command -v python3 >/dev/null 2>&1; then
  PY=python3
elif command -v python >/dev/null 2>&1; then
  PY=python
else
  echo "❌ 未检测到 python3/python，请先安装 Python 3"
  echo "   下载: https://www.python.org/downloads/"
  echo "   安装时记得勾选 'Add Python to PATH'"
  echo ""
  read -n 1 -s -r -p "按任意键退出..."
  exit 1
fi

# 后台启动 server，记录 PID
$PY -m http.server $PORT >/tmp/gravity-marbles.log 2>&1 &
SERVER_PID=$!

# 等 server 起来
sleep 1

# 自动打开浏览器
URL="http://localhost:${PORT}/index.html"
if command -v open >/dev/null 2>&1; then
  open "$URL"          # Mac
elif command -v xdg-open >/dev/null 2>&1; then
  xdg-open "$URL"      # Linux
else
  echo "👉 请手动在浏览器打开: $URL"
fi

echo "✅ 浏览器已打开"
echo ""
echo "游戏过程中请勿关闭此窗口。"
echo "关闭游戏：按 Ctrl + C 停止服务器。"
echo ""

# 等用户 Ctrl+C 退出，然后杀 server
trap "echo ''; echo '🛑 停止服务器...'; kill $SERVER_PID 2>/dev/null; echo '👋 再见'; exit 0" SIGINT SIGTERM
wait $SERVER_PID
