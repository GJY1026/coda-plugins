#!/bin/bash
# ============================================================
# Coda 插件源 · 一键更新（双击运行）
# 自动完成：扫描插件 → 生成 index.json → 提交推送 GitHub → 清理 jsdelivr 缓存
# ============================================================

# 定位仓库根目录（本脚本位于 tools/ 内）
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"
cd "$ROOT_DIR" || exit 1

OWNER="GJY1026"
REPO="coda-plugins"
BRANCH="main"
SOURCE_URL="https://raw.githubusercontent.com/$OWNER/$REPO/$BRANCH/index.json"
CDN_PURGE="https://purge.jsdelivr.net/gh/$OWNER/$REPO@$BRANCH"

pause() {
    echo
    read -r -p "按回车键关闭本窗口..." _
}

echo "============================================================"
echo "            Coda 插件源 · 一键更新"
echo "============================================================"

# ---------- 1. 构建索引 ----------
echo
echo "[1/4] 扫描插件并生成 index.json ..."
if ! python3 tools/build_index.py; then
    echo ">>> 构建失败，请检查插件文件是否完整。"
    pause
    exit 1
fi

# ---------- 2. 检查变更 ----------
echo
echo "[2/4] 检查文件变更 ..."
if [ -z "$(git status --porcelain)" ]; then
    echo "没有检测到任何改动，插件源已是最新，无需上传。"
    pause
    exit 0
fi
echo "检测到变更，开始上传："
git status --short

# ---------- 3. 提交并推送 ----------
echo
echo "[3/4] 提交并推送到 GitHub ..."
git add -A || { echo ">>> git add 失败"; pause; exit 1; }
git commit -m "更新插件源 $(date '+%Y-%m-%d %H:%M:%S')" || { echo ">>> git commit 失败"; pause; exit 1; }
if ! git push origin "$BRANCH"; then
    echo ">>> 推送失败，请检查网络或 GitHub 登录状态（可运行 gh auth status 查看）。"
    pause
    exit 1
fi

# ---------- 4. 清理 jsdelivr CDN 缓存 ----------
echo
echo "[4/4] 清理 jsdelivr CDN 缓存 ..."
curl -fsS "$CDN_PURGE/" >/dev/null || true
curl -fsS "$CDN_PURGE/index.json" >/dev/null || true
echo "CDN 缓存已清理（个别边缘节点若仍有缓存，稍后自动刷新）。"

echo
echo "============================================================"
echo "  更新完成！"
echo "  插件源地址（长期有效）："
echo "  $SOURCE_URL"
echo "  jsdelivr CDN 镜像："
echo "  https://cdn.jsdelivr.net/gh/$OWNER/$REPO@$BRANCH/index.json"
echo "============================================================"
pause
