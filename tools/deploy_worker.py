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


def upload(bindings=None):
    """multipart 上传 worker.js，Cloudflare 的 Workers Scripts API 要这个格式。

    bindings 传 [{...}] 可附加非密钥绑定（比如 Workers AI），默认不带。
    """
    with open(os.path.join(WORKER_DIR, "worker.js"), "rb") as handle:
        source = handle.read()
    metadata = {
        "main_module": "worker.js",
        "compatibility_date": "2026-01-01",
    }
    if bindings:
        metadata["bindings"] = bindings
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
    newest = sorted(items, key=lambda v: v.get("number", 0))[-1]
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
    return cf("PUT", f"/accounts/{account_id()}/workers/scripts/{SCRIPT_NAME}/secrets", body,
              {"Content-Type": "application/json"})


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
    print("[3/5] 写入 secrets")
    secret = os.environ.get("WEBHOOK_SECRET") or secrets.token_urlsafe(24)
    put_secret("TG_BOT_TOKEN", os.environ.get("TG_BOT_TOKEN", "").strip())
    put_secret("ADMIN_CHAT_ID", admin_chat_id())
    put_secret("WEBHOOK_SECRET", secret)
    put_secret("GITHUB_TOKEN", gh_token())
    put_secret("REPO", "GJY1026/coda-plugins")
    print("[4/5] 开通 workers.dev 并取子域")
    sub = workers_subdomain()
    if not sub:
        raise SystemExit("这个账号还没开 workers.dev 子域，去 Workers 页面点一下开通再跑")
    enable_workers_dev()
    url = f"https://{SCRIPT_NAME}.{sub}.workers.dev/"
    print("[5/5] 设置 webhook ->", url)
    set_webhook(url, secret)
    print("[完成] 机器人已经改成实时模式（webhook 已挂）")
    status()
    return 0


if __name__ == "__main__":
    sys.exit(main())
