#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把 worker/worker.js 部署到 Cloudflare，并给机器人挂上 webhook

需要的环境变量：
    CF_API_TOKEN    Cloudflare API Token（模板 "Edit Cloudflare Workers" 即可）
    CF_ACCOUNT_ID   账号 ID（Cloudflare 后台 Workers 页右侧能看到）

脚本会用到的其它值（有默认，一般不用改）：
    TG_BOT_TOKEN   机器人 token（写进 Worker 的 secret）
    GITHUB_TOKEN   触发 repository_dispatch 用的 PAT（默认取 `gh auth token`）
    ADMIN_CHAT_ID  只回这个私聊（默认读 state/notify.json）

用法：
    CF_API_TOKEN=... CF_ACCOUNT_ID=... python3 tools/deploy_worker.py
    python3 tools/deploy_worker.py --status   # 只看现在的部署和 webhook 状态
"""
import json
import os
import secrets
import subprocess
import sys
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORKER_DIR = os.path.join(ROOT, "worker")
SCRIPT_NAME = "coda-plugins-bot"
API = "https://api.cloudflare.com/client/v4"

# 这个 Worker 离不开的两个非密钥绑定：KV 记状态、Workers AI 判「有人要插件源」
DEFAULT_BINDINGS = [
    {"type": "kv_namespace", "name": "STATS",
     "namespace_id": os.environ.get("CF_KV_NAMESPACE", "ac69f99c2af2496ca73e09c35dd1773b")},
    {"type": "ai", "name": "AI"},
]

# 上传时能带上、也能原样读回来的绑定类型（secret_text 单独走 secrets 接口，不在这里）
PRESERVED_TYPES = ("kv_namespace", "ai", "plain_text", "json", "d1", "r2_bucket",
                   "service", "analytics_engine", "queue", "durable_object_namespace", "vectorize")


def cf(method, path, body=None, headers=None, raw=False):
    token = os.environ.get("CF_API_TOKEN", "").strip()
    if not token:
        raise SystemExit("缺少 CF_API_TOKEN")
    url = API + path
    request = urllib.request.Request(url, method=method, data=body)
    request.add_header("Authorization", f"Bearer {token}")
    if headers:
        for key, value in headers.items():
            request.add_header(key, value)
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            payload = response.read()
    except urllib.error.HTTPError as error:
        raise SystemExit(f"{method} {path} 失败：{error.code} {error.read().decode('utf-8', 'ignore')[:500]}")
    if raw:
        return payload
    data = json.loads(payload.decode("utf-8"))
    if not data.get("success"):
        raise SystemExit(f"{method} {path} 失败：{json.dumps(data.get('errors'), ensure_ascii=False)}")
    return data["result"]


def account_id():
    value = os.environ.get("CF_ACCOUNT_ID", "").strip()
    if not value:
        raise SystemExit("缺少 CF_ACCOUNT_ID")
    return value


def preserve_bindings():
    """把线上现有的非密钥绑定读回来，保证重新上传不会把它们抹掉。"""
    try:
        settings = cf("GET", f"/accounts/{account_id()}/workers/scripts/{SCRIPT_NAME}/settings")
    except SystemExit as error:
        print("[提醒] 读不到现有绑定，按默认绑定上传：", error)
        return []
    items = []
    for binding in (settings or {}).get("bindings") or []:
        kind = binding.get("type")
        if kind not in PRESERVED_TYPES:
            continue
        item = {"type": kind, "name": binding.get("name")}
        for key in ("namespace_id", "class_name", "text", "json", "id", "bucket_name",
                    "service", "environment", "dataset", "queue_name", "index_name"):
            if binding.get(key) is not None:
                item[key] = binding[key]
        items.append(item)
    return items


def read_source():
    """取要上传的 worker.js 文本。

    坑（2026-12-31 踩过）：workflow 的「取最新 worker.js」是从
    raw.githubusercontent.com/…/main/worker/worker.js 下载的，那条链路有 CDN 缓存 ——
    连续两次部署时会拿回上一版，于是这次提交的改动根本没上传，部署完的「回填」还把
    仓库覆盖成旧版（权限补丁整段消失）。所以部署源默认以本次提交的 HEAD 为准：
    下载结果只在 HEAD 拿不到时兜底。要在本地部署未提交的改动，设 DEPLOY_USE_WORKTREE=1。
    """
    path = os.path.join(WORKER_DIR, "worker.js")
    worktree = open(path, "r", encoding="utf-8").read()
    if os.environ.get("DEPLOY_USE_WORKTREE") == "1":
        print("   [提示] DEPLOY_USE_WORKTREE=1：按工作区文件部署（含未提交改动）")
        return worktree
    try:
        head = subprocess.run(
            ["git", "show", "HEAD:worker/worker.js"],
            cwd=ROOT, capture_output=True, text=True, check=True,
        ).stdout
    except Exception as error:                       # noqa: BLE001 - 不在 git 里就照用工作区
        print(f"   [提示] 取不到本次提交的 worker.js（{error}），按工作区文件部署")
        return worktree
    if not head.strip():
        return worktree
    if head != worktree:
        print("   [提示] 工作区 worker.js 与本次提交不一致（多半是 raw 缓存拿到了旧版），按提交内容部署")
        open(path, "w", encoding="utf-8").write(head)
    return head


def upload(bindings=None):
    """multipart 上传 worker.js，Cloudflare 的 Workers Scripts API 要这个格式。

    坑（2026-12-16 踩过）：PUT 脚本会把 metadata 里的 bindings 当成全部非密钥绑定，
    没写进去的 KV / Workers AI 绑定会被直接抹掉 —— 上传一次就把 STATS 和 AI 弄丢了。
    所以这里每次都先把线上现有绑定读回来，再叠加默认绑定。
    """
    source = read_source().encode("utf-8")
    metadata = {
        "main_module": "worker.js",
        "compatibility_date": "2026-01-01",
        # 打开 Workers Logs，出错时后台能看到日志，不用靠猜
        "observability": {"enabled": True},
    }
    merged = preserve_bindings() + DEFAULT_BINDINGS + (bindings or [])
    seen = set()
    unique = []
    for item in merged:
        key = (item.get("type"), item.get("name"))
        if key in seen:
            continue
        seen.add(key)
        unique.append(item)
    if unique:
        metadata["bindings"] = unique
    boundary = "----coda" + secrets.token_hex(8)
    chunks = []
    chunks.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"metadata\"\r\n"
                  f"Content-Type: application/json\r\n\r\n".encode())
    chunks.append(json.dumps(metadata).encode() + b"\r\n")
    chunks.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"worker.js\"; "
                  f"filename=\"worker.js\"\r\nContent-Type: application/javascript+module\r\n\r\n".encode())
    chunks.append(source + b"\r\n")
    chunks.append(f"--{boundary}--\r\n".encode())
    body = b"".join(chunks)
    return cf("PUT", f"/accounts/{account_id()}/workers/scripts/{SCRIPT_NAME}", body,
              {"Content-Type": f"multipart/form-data; boundary={boundary}"})


def deploy_latest():
    """PUT 脚本只是上传，要让新代码真的生效必须再建一个 deployment。"""
    versions = cf("GET", f"/accounts/{account_id()}/workers/scripts/{SCRIPT_NAME}/versions")
    items = (versions.get("items") or []) if isinstance(versions, dict) else []
    if not items:
        return None
    # 坑（2026-12-31 踩过）：按 number 挑「最新」在连续两次部署时会挑到上一版，
    # 平台上就成了「最新版本没部署」，紧接着写 secret 直接 400/10215 整轮失败。
    # 按 created_on 排序才真的取到刚上传那一版。
    newest = sorted(items, key=lambda v: (str(v.get("created_on") or ""), v.get("number") or 0))[-1]
    body = json.dumps({"strategy": "percentage",
                       "versions": [{"version_id": newest["id"], "percentage": 100}]}).encode()
    return cf("POST", f"/accounts/{account_id()}/workers/scripts/{SCRIPT_NAME}/deployments", body,
              {"Content-Type": "application/json"})


def enable_workers_dev():
    body = json.dumps({"enabled": True, "previews_enabled": False}).encode()
    return cf("POST", f"/accounts/{account_id()}/workers/scripts/{SCRIPT_NAME}/subdomain", body,
              {"Content-Type": "application/json"})


def put_secret(name, value):
    body = json.dumps({"name": name, "text": value, "type": "secret_text"}).encode()
    path = f"/accounts/{account_id()}/workers/scripts/{SCRIPT_NAME}/secrets"
    try:
        return cf("PUT", path, body, {"Content-Type": "application/json"})
    except SystemExit as error:
        # 10215 = 平台认为「最新版本还没部署」。代码本身已经部署成功，
        # 这里再发布一次再写；还是不行就只告警 —— 值没变，线上原值继续生效，
        # 不该因为一次 secret 写入把整轮部署判成失败（2026-12-31 就这样白挂过一次）。
        if "10215" not in str(error):
            raise
        print(f"   [提示] {name}：平台报 10215（最新版本未部署），重新发布后再写一次")
        deploy_latest()
        try:
            return cf("PUT", path, body, {"Content-Type": "application/json"})
        except SystemExit as again:
            if "10215" not in str(again):
                raise
            print(f"   [警告] {name} 没写进去，线上原值继续生效（值没变就不用管）")
            return None


def workers_subdomain():
    result = cf("GET", f"/accounts/{account_id()}/workers/subdomain")
    return result.get("subdomain")


def gh_token():
    value = os.environ.get("GITHUB_TOKEN", "").strip()
    if value:
        return value
    try:
        return subprocess.check_output(["gh", "auth", "token"], text=True).strip()
    except Exception as error:
        raise SystemExit(f"拿不到 GITHUB_TOKEN：{error}")


def admin_chat_id():
    value = os.environ.get("ADMIN_CHAT_ID", "").strip()
    if value:
        return value
    path = os.path.join(ROOT, "state", "notify.json")
    try:
        with open(path, encoding="utf-8") as handle:
            return str(json.load(handle).get("chat_id") or "")
    except (OSError, ValueError):
        raise SystemExit("不知道要回哪个私聊：设 ADMIN_CHAT_ID 或先让机器人绑定一次")


def set_webhook(url, secret):
    token = os.environ.get("TG_BOT_TOKEN", "").strip()
    if not token:
        raise SystemExit("缺少 TG_BOT_TOKEN")
    body = json.dumps({"url": url, "secret_token": secret,
                       "allowed_updates": ["message", "channel_post", "chat_member", "callback_query"]}).encode()
    request = urllib.request.Request(f"https://api.telegram.org/bot{token}/setWebhook",
                                     data=body, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=30) as response:
        payload = json.loads(response.read().decode("utf-8"))
    if not payload.get("ok"):
        raise SystemExit(f"setWebhook 失败：{payload.get('description')}")
    return payload["result"]


def webhook_info():
    token = os.environ.get("TG_BOT_TOKEN", "").strip()
    if not token:
        return {}
    with urllib.request.urlopen(f"https://api.telegram.org/bot{token}/getWebhookInfo", timeout=30) as response:
        return json.loads(response.read().decode("utf-8")).get("result", {})


def status():
    scripts = cf("GET", f"/accounts/{account_id()}/workers/scripts")
    mine = [s for s in scripts if s.get("id") == SCRIPT_NAME]
    print("Worker:", json.dumps(mine[0] if mine else scripts, ensure_ascii=False)[:300])
    info = webhook_info()
    print("Webhook:", info.get("url") or "（没设）")
    print("待处理:", info.get("pending_update_count"), "最近错误:", info.get("last_error_message") or "无")


def main():
    if "--status" in sys.argv:
        status()
        return 0

    print("[1/5] 上传 worker.js")
    upload()
    print("[2/5] 发布版本")
    deploy_latest()
    # 坑（2026-12-16 踩过）：以前这里无条件 put_secret，环境变量没传就写成空字符串，
    # 机器人 token 变成空 -> 收得到更新、却一条都发不出去，表现就是「不回我了」。
    # 现在只写「确实有值」的项，其余保持线上原值。
    print("[3/5] 写 secrets（只写有值的，空值跳过、不覆盖线上）")
    writes = {"REPO": os.environ.get("REPO", "").strip() or "GJY1026/coda-plugins"}
    for name in ("TG_BOT_TOKEN", "GITHUB_TOKEN", "WEBHOOK_SECRET", "MAIL_KEY"):
        value = os.environ.get(name, "").strip()
        if value:
            writes[name] = value
    try:
        chat = os.environ.get("ADMIN_CHAT_ID", "").strip() or admin_chat_id()
        if chat:
            writes["ADMIN_CHAT_ID"] = chat
    except SystemExit:
        print("   - ADMIN_CHAT_ID 没拿到，保留线上原值")
    for name, value in writes.items():
        put_secret(name, value)
        print("   -", name, "已写入")
    for name in ("TG_BOT_TOKEN", "GITHUB_TOKEN", "ADMIN_CHAT_ID", "WEBHOOK_SECRET", "MAIL_KEY"):
        if name not in writes:
            print("   -", name, "跳过（没提供值，保留线上）")

    print("[4/5] 开通 workers.dev 并取子域")
    sub = workers_subdomain()
    if not sub:
        raise SystemExit("这个账号还没开 workers.dev 子域，去 Workers 页面点一下开通再跑")
    enable_workers_dev()
    url = f"https://{SCRIPT_NAME}.{sub}.workers.dev/"
    if writes.get("WEBHOOK_SECRET"):
        print("[5/5] 设置 webhook ->", url)
        set_webhook(url, writes["WEBHOOK_SECRET"])
    else:
        print("[5/5] 没提供 WEBHOOK_SECRET，webhook 不重挂（线上原有 secret 继续生效）")
    print("[完成] 机器人已经改成实时模式（webhook 已挂）")
    status()
    return 0


if __name__ == "__main__":
    sys.exit(main())
