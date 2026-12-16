"""把 state 从公开仓库挪到 Cloudflare KV。

state/*.json 以前跟着 Actions 提交进仓库，而仓库是 public——谁翻 raw 链接都能看到
收件轮次、跳过原因、通知目标 chat_id。现在改存 KV：只有 Worker 和 Cloudflare 账号能看到。

没配环境变量时（本地跑、刚 clone）自动退回读写本地文件，行为跟以前一模一样：
  CF_API_TOKEN      有 KV 编辑权限的令牌
  CF_ACCOUNT_ID     账号 ID
  CF_KV_NAMESPACE   KV 命名空间 ID
"""

import json
import os
import urllib.parse
import urllib.request

API = "https://api.cloudflare.com/client/v4"


def _conf():
    return (
        os.environ.get("CF_ACCOUNT_ID", "").strip(),
        os.environ.get("CF_API_TOKEN", "").strip(),
        os.environ.get("CF_KV_NAMESPACE", "").strip(),
    )


def enabled():
    return all(_conf())


def _url(key):
    account, _, namespace = _conf()
    safe = urllib.parse.quote(key, safe="")
    return f"{API}/accounts/{account}/storage/kv/namespaces/{namespace}/values/{safe}"


def get(key):
    """读 KV；没配或读不到返回 None。"""
    if not enabled():
        return None
    _, token, _ = _conf()
    request = urllib.request.Request(_url(key), headers={"Authorization": f"Bearer {token}"})
    try:
        with urllib.request.urlopen(request, timeout=20) as resp:
            return resp.read().decode("utf-8")
    except Exception:
        return None


def get_json(key):
    raw = get(key)
    if not raw:
        return None
    try:
        return json.loads(raw)
    except ValueError:
        return None


def put(key, payload, ttl=None):
    """写 KV；payload 可以是 dict 或字符串。失败只打印，不打断收件流程。"""
    if not enabled():
        return False
    _, token, _ = _conf()
    body = payload if isinstance(payload, str) else json.dumps(payload, ensure_ascii=False)
    url = _url(key)
    if ttl:
        url += f"?expiration_ttl={int(ttl)}"
    request = urllib.request.Request(
        url,
        data=body.encode("utf-8"),
        method="PUT",
        headers={"Authorization": f"Bearer {token}", "Content-Type": "text/plain"},
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as resp:
            return 200 <= resp.status < 300
    except Exception as error:
        print(f"[KV 写入失败] {key}: {error}")
        return False
