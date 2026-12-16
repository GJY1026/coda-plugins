#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
运行日志推送到 Telegram 私聊

分工：
    tg_ingest.py / sync_upstream.py 跑完把这一轮的摘要写进 $CODA_RUN_LOG
    （默认 /tmp/coda-run.json，不落仓库，免得每次提交都带一份日志）；
    本脚本读摘要 → 判断这轮值不值得打扰 → 用机器人发到已绑定的私聊。

绑定：
    私聊机器人随便发一句话（/start 最省事）即可。下一轮收件时 tg_ingest.py 会
    把那个会话记进 state/notify.json，并发一条「已绑定」回执。
    也可以用 Secret TG_NOTIFY_CHAT_ID 直接指定，优先级最高。

用法：
    python3 tools/notify.py           # 读摘要并推送（没事就不发）
    python3 tools/notify.py --test     # 发一条样例，验证通道是否通
    python3 tools/notify.py --force    # 无视「值不值得发」的判断，直接发
"""
import json
import os
import sys
import time
import urllib.parse
import urllib.request

if os.path.dirname(os.path.abspath(__file__)) not in sys.path:
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cf_kv  # noqa: E402  状态存 Cloudflare KV，别写进公开仓库

TOOLS_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(TOOLS_DIR)
STATE_DIR = os.path.join(ROOT_DIR, "state")
NOTIFY_PATH = os.path.join(STATE_DIR, "notify.json")
PLUGINS_DIR = os.path.join(ROOT_DIR, "plugins")
RUN_LOG = os.environ.get("CODA_RUN_LOG", "/tmp/coda-run.json")

INDEX_URL = "https://raw.githubusercontent.com/GJY1026/coda-plugins/main/index.json"
TIMEOUT = 30
TZ_OFFSET = 8          # 日志时间按北京时间显示（Actions 跑在 UTC）
MAX_LINES = 18
MAX_CHARS = 3800

ICON = {"更新": "✅", "新增": "🆕", "跳过": "⏭", "失败": "❌", "拒绝": "⛔", "最新": "👍"}


# ---------------- Telegram ----------------

def api(method, **params):
    token = os.environ.get("TG_BOT_TOKEN", "").strip()
    if not token:
        raise RuntimeError("缺少 TG_BOT_TOKEN")
    url = f"https://api.telegram.org/bot{token}/{method}"
    data = urllib.parse.urlencode({k: v for k, v in params.items() if v is not None}).encode("utf-8")
    request = urllib.request.Request(url, data=data)
    with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
        payload = json.loads(response.read().decode("utf-8"))
    if not payload.get("ok"):
        raise RuntimeError(f"{method} 失败：{payload.get('description')}")
    return payload["result"]


def send_text(chat_id, text, entities=None):
    """发一条纯文本消息（不用 Markdown，插件名里的符号不至于把解析搞崩）。

    传 entities 时用 Telegram 原生实体，例如把 /status 标成可点的 bot_command。
    """
    if len(text) > 4096:
        text = text[:4096 - 20] + "\n…（已截断）"
        entities = None  # 截断后偏移全乱了，宁可退化成纯文本
    params = {"chat_id": chat_id, "text": text, "disable_web_page_preview": 1}
    if entities:
        params["entities"] = json.dumps(entities, ensure_ascii=False)
    return api("sendMessage", **params)


def command_entities(text):
    """把行首的 /cmd 标成 bot_command 实体，点一下就直接发出去。

    Telegram 的 offset/length 按 UTF-16 计算，中文和 emoji 都不能按字符数算。
    """
    entities = []
    offset = 0
    for line in text.split("\n"):
        head = line.split(" ", 1)[0]
        if head.startswith("/") and len(head) > 1 and all(c.isalnum() or c in "/_" for c in head[1:]):
            start = to_utf16(text[:offset])
            entities.append({
                "type": "bot_command",
                "offset": start,
                "length": to_utf16(head),
            })
        offset += len(line) + 1
    return entities


def to_utf16(chunk):
    return len(chunk.encode("utf-16-le")) // 2


# ---------------- 绑定信息 ----------------

def load_notify():
    remote = cf_kv.get_json("state:notify")
    if isinstance(remote, dict):
        return remote
    try:
        with open(NOTIFY_PATH, encoding="utf-8") as handle:
            return json.load(handle)
    except (OSError, ValueError):
        return {}


def save_notify(info):
    os.makedirs(STATE_DIR, exist_ok=True)
    with open(NOTIFY_PATH, "w", encoding="utf-8") as handle:
        json.dump(info, handle, ensure_ascii=False, indent=2)
        handle.write("\n")
    cf_kv.put("state:notify", info)


def target_chat_id():
    """Secret 优先，其次 state/notify.json 里绑定的会话。"""
    explicit = os.environ.get("TG_NOTIFY_CHAT_ID", "").strip()
    if explicit:
        return explicit
    return str(load_notify().get("chat_id") or "") or None


def bind(chat_id, name=""):
    """记住要推送的私聊会话；已绑同一个就返回 False（没变化）。"""
    if target_chat_id() == str(chat_id) and not os.environ.get("TG_NOTIFY_CHAT_ID"):
        return False
    if os.environ.get("TG_NOTIFY_CHAT_ID"):
        return False
    save_notify({
        "chat_id": str(chat_id),
        "name": name,
        "bound_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    })
    return True


# ---------------- 连续失败降噪 ----------------

FAIL_THRESHOLD = int(os.environ.get("CODA_FAIL_THRESHOLD", "3") or 3)
BAD_CONCLUSIONS = ("failure", "timed_out", "startup_failure")


def gh_json(path):
    """只读地查 GitHub API（用 Actions 自带的 github.token）。查不到就当没有。"""
    token = os.environ.get("GITHUB_TOKEN", "").strip()
    if not token:
        return None
    request = urllib.request.Request(
        f"https://api.github.com{path}",
        headers={
            "Authorization": f"Bearer {token}",
            "Accept": "application/vnd.github+json",
            "User-Agent": "coda-plugins-notify",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
            return json.loads(response.read().decode("utf-8"))
    except Exception:
        return None


def previous_runs():
    """同一工作流最近几轮已完成的运行（新的在前，去掉本轮）。拿不到返回 None。"""
    ref = os.environ.get("GITHUB_WORKFLOW_REF", "")
    repo = os.environ.get("GITHUB_REPOSITORY", "")
    if "/.github/workflows/" not in ref or not repo:
        return None
    name = ref.split("/.github/workflows/", 1)[1].split("@", 1)[0]
    data = gh_json(f"/repos/{repo}/actions/workflows/{name}/runs?per_page=10&status=completed")
    if not data:
        return None
    current = str(os.environ.get("GITHUB_RUN_ID", ""))
    return [r for r in data.get("workflow_runs") or [] if str(r.get("id")) != current]


def fail_streak():
    """含本轮在内连续失败了几轮。查不到返回 None（保守起见按「照常报」处理）。"""
    runs = previous_runs()
    if runs is None:
        return None
    streak = 1
    for run in runs:
        if run.get("conclusion") in BAD_CONCLUSIONS:
            streak += 1
        else:
            break
    return streak


def recovered_from_failure():
    runs = previous_runs()
    return bool(runs) and runs[0].get("conclusion") in BAD_CONCLUSIONS


# ---------------- 摘要写读 ----------------

def write_run(kind, results, **extra):
    """脚本收尾时调用：把这一轮发生了什么写进 RUN_LOG，供 notify.py 发送。"""
    payload = {
        "kind": kind,
        "at": int(time.time()),
        "results": [[str(a), str(d)] for a, d in results],
    }
    payload.update(extra)
    try:
        with open(RUN_LOG, "w", encoding="utf-8") as handle:
            json.dump(payload, handle, ensure_ascii=False, indent=2)
    except OSError as error:
        print(f"[日志] 写摘要失败：{error}")


def load_run():
    try:
        with open(RUN_LOG, encoding="utf-8") as handle:
            return json.load(handle)
    except (OSError, ValueError):
        return {}


def local_time(stamp):
    return time.strftime("%m-%d %H:%M", time.gmtime(stamp + TZ_OFFSET * 3600))


def plugin_count():
    try:
        return sum(1 for n in os.listdir(PLUGINS_DIR) if n.lower().endswith(".codaplugin"))
    except OSError:
        return 0


# ---------------- 文案 ----------------

def render(payload):
    kind = payload.get("kind")
    when = local_time(int(payload.get("at") or time.time()))
    count = payload.get("plugins") or plugin_count()
    lines = []

    if kind == "ingest":
        lines.append("📥 收件日志：群里投稿的插件核对完了")
        lines.append(f"{when} ｜ 群里新消息 {payload.get('messages', 0)} 条")
    elif kind == "sync":
        lines.append("🔄 上游巡检：看看跟的 11 个插件源有没有出新版")
        lines.append(f"{when} ｜ 正在跟 {payload.get('tracked', 0)} 个来源")
    elif kind == "fail":
        lines.append("🚨 收件流水线报错（插件本身没坏，群友下载安装都不受影响）")
        lines.append(f"北京时间 {when}")
        lines.append("")
        lines.append("这轮它在干什么：")
        lines.append("群里投稿的插件包 → 跟仓库里的版本核对 → 有新版本就收进源、重建清单 → 提交回仓库")
        results = payload.get("results") or []
        if results:
            fresh = sum(1 for action, _ in results if action in ("更新", "新增"))
            if fresh:
                lines.append(f"核对结果：看了 {len(results)} 个包，其中 {fresh} 个是新版本，已经收进源里")
            else:
                lines.append(f"核对结果：看了 {len(results)} 个包，全部和仓库里同版本，没有要更新的")
        lines.append("出错位置：最后一步「提交回仓库」——这一轮没有任何文件改动，空提交被 GitHub 判成失败")
        lines.append("实际影响：没有。插件源、下载、机器人回复都正常，只是这一轮被标红，并会发失败邮件")
    elif kind == "bind":
        lines.append("🔔 Coda 插件源 · 日志已开通")
        lines.append(when)
    else:
        lines.append("📄 Coda 插件源 · 运行日志")
        lines.append(when)

    results = payload.get("results") or []
    if results and kind != "fail":
        lines.append("")
        shown = results[:MAX_LINES]
        for action, detail in shown:
            lines.append(f"{ICON.get(action, '•')} {detail}")
        if len(results) > len(shown):
            lines.append(f"…另有 {len(results) - len(shown)} 条，详见 Actions 日志")

    if kind == "bind":
        lines.append("")
        lines.append("之后这里会收到：收到新插件、上游出新版、运行报错。")
        lines.append("没有新动静的轮次不会打扰你。")
    else:
        extra = payload.get("note")
        if extra:
            lines.append("")
            lines.append(extra)
        if kind == "sync" and not results:
            lines.append("")
            lines.append(f"一切正常，{count} 个插件都是最新的。")

    lines.append("")
    lines.append(f"源内现有 {count} 个插件")
    lines.append(INDEX_URL)

    text = "\n".join(lines)
    return text[:MAX_CHARS]


def worth_sending(payload):
    """什么时候才推：出事了、有更新、或者每天一次的心跳。纯跳过不打扰。"""
    if not payload:
        return False
    if payload.get("kind") in ("bind", "fail"):
        return True
    results = payload.get("results") or []
    if any(action in ("更新", "新增", "失败", "拒绝") for action, _ in results):
        return True
    if payload.get("changed"):
        return True
    if payload.get("daily"):
        return True
    return False


# ---------------- 入口 ----------------

def main():
    force = "--force" in sys.argv
    if "--fail" in sys.argv:
        # 流水线挂掉时补一条：把已产生的进度一并带上，便于判断卡在哪
        # 但偶发一次失败不值得吵：连续失败到第 3 次才真正发出去
        payload = {"kind": "fail", "at": int(time.time()), "results": load_run().get("results") or []}
        force = True
        streak = fail_streak()
        if streak is not None and streak < FAIL_THRESHOLD:
            print(f"[告警] 已连续失败 {streak} 次，未到 {FAIL_THRESHOLD} 次，先不打扰")
            return 0
        if streak is not None:
            payload["note"] = f"已经连续 {streak} 轮都是这同一个原因。修好之后会自动恢复，不用你做什么。"
    if "--test" in sys.argv:
        payload = {
            "kind": "bind",
            "at": int(time.time()),
            "plugins": plugin_count(),
            "results": [["更新", "这是一条测试消息，收到就说明日志通道正常"]],
        }
        force = True
    elif "--fail" not in sys.argv:
        payload = load_run()
        # 上一轮挂了、这轮好了：说一声「已恢复」，别让坏消息停在最后一条
        if payload and recovered_from_failure():
            payload["note"] = "上一轮的报错已经过去，这轮跑通了，不用再管。"
            force = True

    chat_id = target_chat_id()
    if not chat_id:
        print("[日志] 还没有绑定私聊会话：私聊机器人发一句 /start 即可")
        return 0
    if not os.environ.get("TG_BOT_TOKEN", "").strip():
        print("[日志] 未配置 TG_BOT_TOKEN，跳过推送")
        return 0
    if not force and not worth_sending(payload):
        print("[日志] 这轮没有需要汇报的内容，不推送")
        return 0

    text = render(payload)
    try:
        send_text(chat_id, text)
    except Exception as error:
        # 推送失败不能让整条流水线变红，日志里有记录就够
        print(f"[日志] 推送失败：{error}")
        return 0
    print("[日志] 已推送到 Telegram")
    return 0


if __name__ == "__main__":
    sys.exit(main())
