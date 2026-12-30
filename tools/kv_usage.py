"""把今天的 KV 用量记进 KV，供机器人自检显示余额。

免费版 KV 四项额度各自独立：读 100000 次/天，写、删、列（list）各 1000 次/天，
UTC 0 点重置。要显示「还剩多少」只能问 Cloudflare 自己的统计（GraphQL Analytics），
自己记账不准——写入失败时连账都记不上。

写进 KV 的键：meta:kv_usage
  {
    at, day,
    writes, limit,            # 保守口径 = write + delete，跟历史显示对得上
    count:  {read, write, delete, list},
    limits: {read, write, delete, list},
    tightest: {kind, used, limit, pct}    # 今天最先撞墙的那一项
  }
只显示 writes 是不够的：写入还剩一半的时候，list 可能已经吃掉三成，
真正会先撞墙的往往不是写入。所以四项一起记，自检才有得看。
成本：默认每小时最多写一次（kv-usage 工作流每小时跑，脚本内部 45 分钟判重），一天约 24 次写。
      要跳过判重立刻刷新（手动查账用）加 --force。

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
LIMIT = 1000                 # 写额度，writes 字段沿用它做分母
LIMITS = {"read": 100000, "write": 1000, "delete": 1000, "list": 1000}
FRESH_SEC = 45 * 60          # 同一份数据 45 分钟内不重复写（小时窗口跑得再飘，每轮都能刷新）
UA = "coda-kv-usage/1.1"
KINDS = ("read", "write", "delete", "list")

# 中文名只用于打印，键名一律英文，免得前端跟着变
LABEL = {"read": "读", "write": "写", "delete": "删", "list": "列"}


def today_utc():
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")


def usage_today():
    """问 Cloudflare：今天（UTC）KV 的读/写/删/列各多少次。取不到返回 None。"""
    account = os.environ.get("CF_ACCOUNT_ID", "").strip()
    token = os.environ.get("CF_API_TOKEN", "").strip()
    if not account or not token:
        return None
    day = today_utc()
    query = (
        'query{viewer{accounts(filter:{accountTag:"%s"}){'
        "kvOperationsAdaptiveGroups(limit:100,filter:{date_geq:\"%s\",date_leq:\"%s\"})"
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
    count = {kind: 0 for kind in KINDS}
    for group in groups:
        dims = group.get("dimensions") or {}
        kind = dims.get("actionType")
        if dims.get("date") != day or kind not in count:
            continue
        count[kind] += int(group.get("count") or 0)
    return count


def tightest_of(count):
    """今天占用比例最高的那一项——额度真的撞墙时，先撞的是它。"""
    worst = None
    for kind in KINDS:
        limit = LIMITS[kind]
        used = int(count.get(kind) or 0)
        pct = round(used / limit * 100, 1) if limit else 0.0
        if worst is None or pct > worst["pct"]:
            worst = {"kind": kind, "used": used, "limit": limit, "pct": pct}
    return worst or {}


def main():
    if not cf_kv.enabled():
        print("[跳过] 没配 CF_API_TOKEN / CF_ACCOUNT_ID / CF_KV_NAMESPACE")
        return 0
    force = "--force" in sys.argv
    now = int(datetime.datetime.now(datetime.timezone.utc).timestamp())
    day = today_utc()
    last = cf_kv.get_json(KEY)
    if not force and isinstance(last, dict) and last.get("day") == day and now - int(last.get("at") or 0) < FRESH_SEC:
        print(f"[跳过] 上一份还新鲜：{last.get('writes')} 次 / {day}")
        return 0
    count = usage_today()
    if count is None:
        print("[跳过] 拿不到用量，这次不写")
        return 0
    writes = int(count.get("write") or 0) + int(count.get("delete") or 0)
    worst = tightest_of(count)
    payload = {
        "at": now,
        "day": day,
        "writes": writes,
        "limit": LIMIT,
        "count": count,
        "limits": dict(LIMITS),
        "tightest": worst,
    }
    ok = cf_kv.put(KEY, payload, ttl=60 * 60 * 24 * 40)
    detail = " · ".join(f"{LABEL[kind]} {count[kind]}" for kind in KINDS)
    print(
        f"[{'已记' if ok else '没记上'}] {day} {detail} ｜ 写额度 {writes}/{LIMIT}，"
        f"最紧的是「{LABEL.get(worst.get('kind'), '?')}」{worst.get('pct')}%"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
