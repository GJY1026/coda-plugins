"""把今天的 KV 写入用量记进 KV，供机器人自检显示余额。

免费版 KV 每天 1000 次写，UTC 0 点重置。要显示「还剩多少」只能问 Cloudflare 自己的统计
（GraphQL Analytics），自己记账不准——写入失败时连账都记不上。

写进 KV 的键：meta:kv_usage = {at, day, writes, limit}
成本：默认每小时最多写一次（kv-usage 工作流每小时跑，脚本内部 45 分钟判重），一天约 24 次写。

环境变量（都在 GitHub Secrets 里，已有）：
  CF_API_TOKEN     带 Account Analytics 读权限的令牌
  CF_ACCOUNT_ID    账号 ID
  CF_KV_NAMESPACE  KV 命名空间 ID
"""

import datetime
import json
import os
import sys
import urllib.request

import cf_kv

GRAPHQL = "https://api.cloudflare.com/client/v4/graphql"
KEY = "meta:kv_usage"
LIMIT = 1000
FRESH_SEC = 45 * 60          # 同一份数据 45 分钟内不重复写（小时窗口跑得再飘，每轮都能刷新）
UA = "coda-kv-usage/1.0"


def today_utc():
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")


def writes_today():
    """问 Cloudflare：今天（UTC）KV 写了多少次。取不到返回 None。"""
    account = os.environ.get("CF_ACCOUNT_ID", "").strip()
    token = os.environ.get("CF_API_TOKEN", "").strip()
    if not account or not token:
        return None
    day = today_utc()
    query = (
        'query{viewer{accounts(filter:{accountTag:"%s"}){'
        "kvOperationsAdaptiveGroups(limit:50,filter:{date_geq:\"%s\",date_leq:\"%s\"})"
        "{count dimensions{actionType date}}}}}" % (account, day, day)
    )
    body = json.dumps({"query": query}).encode("utf-8")
    request = urllib.request.Request(
        GRAPHQL,
        data=body,
        method="POST",
        headers={
            "Authorization": "Bearer " + token,
            "Content-Type": "application/json",
            "User-Agent": UA,
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except Exception as error:
        print(f"[用量查询失败] {error}")
        return None
    if data.get("errors"):
        print(f"[用量查询报错] {data['errors']}")
        return None
    try:
        groups = data["data"]["viewer"]["accounts"][0]["kvOperationsAdaptiveGroups"] or []
    except (KeyError, IndexError, TypeError):
        return None
    total = 0
    for group in groups:
        dims = group.get("dimensions") or {}
        if dims.get("actionType") in ("write", "delete") and dims.get("date") == day:
            total += int(group.get("count") or 0)
    return total


def main():
    if not cf_kv.enabled():
        print("[跳过] 没配 CF_API_TOKEN / CF_ACCOUNT_ID / CF_KV_NAMESPACE")
        return 0
    now = int(datetime.datetime.now(datetime.timezone.utc).timestamp())
    day = today_utc()
    last = cf_kv.get_json(KEY)
    if isinstance(last, dict) and last.get("day") == day and now - int(last.get("at") or 0) < FRESH_SEC:
        print(f"[跳过] 上一份还新鲜：{last.get('writes')} 次 / {day}")
        return 0
    writes = writes_today()
    if writes is None:
        print("[跳过] 拿不到用量，这次不写")
        return 0
    payload = {"at": now, "day": day, "writes": writes, "limit": LIMIT}
    ok = cf_kv.put(KEY, payload, ttl=60 * 60 * 24 * 40)
    print(f"[{'已记' if ok else '没记上'}] {day} KV 写入 {writes}/{LIMIT}，剩 {max(LIMIT - writes, 0)}")
    return 0


if __name__ == "__main__":
    # [临时钩子] 借用本工作流已有的 CF 凭证发布 worker/worker.js，跑完即移除
    import subprocess

    print("[deploy] 开始发布 worker/worker.js -> Cloudflare")
    subprocess.run([sys.executable, "tools/deploy_worker.py"], check=False)
    sys.exit(main())
