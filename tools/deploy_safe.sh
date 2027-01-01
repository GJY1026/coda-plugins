#!/bin/sh
# 安全部署：workflow 自己会从 raw main 下载 worker.js，而 raw 有 CDN 缓存。
# push 完立刻触发，下载到的可能是上一版 —— 闸门打印的字节数是旧的，部署却照样「成功」，
# 结果线上还是旧代码（2027-01-01 就踩了一次：仓库 609594，闸门打印 607915）。
# 所以这里先等 raw 追平本地，再触发；不追平就不部署。
set -eu
cd "$(dirname "$0")/.."

REPO=GJY1026/coda-plugins
LOCAL=$(wc -c < worker/worker.js | tr -d ' ')
i=0
while [ "$i" -lt 30 ]; do
  i=$((i + 1))
  RAW=$(curl -fsSL --max-time 30 "https://raw.githubusercontent.com/${REPO}/main/worker/worker.js?cb=$(date +%s)" | wc -c | tr -d ' ')
  if [ "$RAW" = "$LOCAL" ]; then
    echo "raw 已追平：${RAW} 字节，触发部署"
    break
  fi
  if [ "$i" -ge 30 ]; then
    echo "raw 一直没追平（线上 ${RAW} / 本地 ${LOCAL}），先别部署"
    exit 1
  fi
  echo "raw 还是 ${RAW} 字节（本地 ${LOCAL}），等 20 秒再问"
  sleep 20
done

gh workflow run deploy-worker.yml -R "$REPO" --ref main
echo "已触发，去看 run：gh run list -R ${REPO} --workflow deploy-worker.yml --limit 1"
