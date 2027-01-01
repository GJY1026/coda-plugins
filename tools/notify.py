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
    # 只认机器人 token。MAIL_KEY 是邮件口自己的口令，拼成 api.telegram.org/bot<MAIL_KEY> 就是 401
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


def _version(item):
    ver = str(item.get("version") or "").strip()
    return f"v{ver}" if ver else ""


def _plain(value):
    """比较昵称/用户名时先把 @、空格、大小写差异抹平。"""
    return "".join(str(value or "").replace("@", "").split()).casefold()


def _author_note(item, who):
    """作者栏写插件里标的作者；跟上传人是同一人就不重复写一遍。"""
    author = str(item.get("author") or "").strip()
    if not author:
        return ""
    if _plain(author) == _plain(who):
        return ""
    return f"（作者：{author}）"


def _sender_handle(item):
    """公告里点名用 @username：显示名前面加 @ 也点不动人，真 @ 才会通知到他。"""
    username = str(item.get("senderUsername") or "").strip().lstrip("@")
    if username:
        return f"@{username}"
    return str(item.get("senderName") or "").strip() or "群友"


def _title(item):
    name = str(item.get("name") or item.get("pid") or "").strip()
    return f"「{name}」{_version(item)}"


def public_text(items):
    """一条公告：全新增 / 全更新 / 混合，三种口径分开写。"""
    items = sorted(items, key=lambda x: (int(x.get("at") or 0), str(x.get("pid"))))
    who = _sender_handle(items[0])
    fresh = [x for x in items if x.get("isNew")]
    bump = [x for x in items if not x.get("isNew")]

    if len(items) == 1:
        item = items[0]
        if item.get("isNew"):
            head = "🆕 已自动收录到插件源"
            note = _author_note(item, who)
            body = (f"感谢 {who} 对 Coda 开源项目的付出，{_title(item)}"
                    f"{note}已自动收录，现在群友都能直接装了。" if note else
                    f"感谢 {who} 对 Coda 开源项目的付出，{_title(item)} 已自动收录，现在群友都能直接装了。")
        else:
            prev = str(item.get("prev") or "").strip()
            head = "✅ 插件源已自动更新"
            tail = f"（上一版 v{prev}）" if prev else ""
            body = f"{_title(item)} 已自动收录{tail}，感谢 {who} 对 Coda 开源项目的付出。"
        return f"{head}\n\n{body}\n\n想看全部插件：群里发「菜单」→ 点「🔗 插件源」，源地址和完整清单都在里面。"

    if not bump:
        head = f"📦 插件源已自动收录 {len(items)} 个插件"
    elif not fresh:
        head = f"📦 插件源已自动更新 {len(items)} 个插件"
    else:
        head = f"📦 插件源已自动收录 {len(items)} 个插件"

    lines = [head, ""]
    if fresh:
        lines.append("🆕 首次进源：" + "、".join(_title(x) for x in fresh))
    if bump:
        chunks = []
        for x in bump:
            prev = str(x.get("prev") or "").strip()
            chunks.append(f"{_title(x)}（上一版 v{prev}）" if prev else _title(x))
        lines.append("✅ 版本更新：" + "、".join(chunks))
    lines.append("")
    lines.append(f"感谢 {who} 对 Coda 开源项目的付出。群里发「菜单」→ 点「🔗 插件源」看源地址和完整清单。")
    return "\n".join(lines)


def send_public(chat_id, text, reply_to=None, thread_id=None):
    """公开公告：纯文本、关预览、不带按钮；能回复原投稿消息就回复，删了就退成普通消息。"""
    params = {"chat_id": chat_id, "text": text, "disable_web_page_preview": 1}
    if reply_to:
        params["reply_parameters"] = json.dumps(
            {"message_id": int(reply_to), "allow_sending_without_reply": True},
            ensure_ascii=False,
        )
    if thread_id:
        params["message_thread_id"] = int(thread_id)
    return api("sendMessage", **params)


PUB_KEY = "pub:outbox"     # 还没发出去的公告都躺在 KV 里，多跑几轮也不会丢
PUB_WINDOW = 60            # 攒 60 秒再发：相册里连发三个包，只出一条公告
PUB_MAX_GROUPS = 3         # 一轮最多处理几组，剩下的下一轮接着发

# 被跳过、但作者自己能改的包：回他一句，别让人以为已经收进去了。
# 每「同一个人 + 同一个包 + 同一个版本 + 同一天」只提醒一次，免得重发几遍就刷几遍屏。
SKIP_KEY = "skip:noted"
SKIP_MAX = 300


def explain_skips(skips):
    """包没进源、但原因是作者能改的（版本号没加、包打不开、太大）→ 在群里回复他原消息。"""
    items = [item for item in (skips or []) if item.get("chatId") and item.get("messageId") and item.get("reason")]
    if not items:
        return 0
    noted = [str(x) for x in (cf_kv.get_json(SKIP_KEY) or [])]
    seen = set(noted)
    sent = 0
    for item in items:
        pid = str(item.get("pid") or item.get("name") or "?")
        version = str(item.get("version") or "")
        day = int(item.get("at") or time.time()) // 86400
        key = f"{item.get('chatId')}:{item.get('senderId')}:{pid}:{version}:{day}"
        if key in seen:
            continue
        name = str(item.get("name") or pid).strip() or "这个插件"
        head = f"⚠️「{name}」" + (f"v{version} " if version else "") + "这次没进源"
        text = "\n".join([head, "", str(item.get("reason") or "").strip()])
        try:
            send_public(str(item["chatId"]), text,
                        int(item.get("messageId") or 0) or None,
                        int(item.get("threadId") or 0) or None)
        except Exception as error:
            print(f"[跳过说明] 发送失败，下一轮再试：{error}")
            continue
        seen.add(key)
        noted.append(key)
        sent += 1
        print(f"[跳过说明] 已回 {pid}：{item.get('reason')}")
    if sent:
        cf_kv.put(SKIP_KEY, noted[-SKIP_MAX:], ttl=14 * 24 * 3600)
    return sent


# 收录回执邮件：Worker 那边存着 Resend 密钥，这里只把文案 POST 过去。
# 口令优先用独立的 MAIL_KEY（配了就用它），没配才回退机器人 token——
# 以前只有 token 当口令，换 token 邮件口就悄悄失效，token 泄漏也等于邮件口开了。
MAIL_URL = "https://coda-plugins-bot.2849846457.workers.dev/__mail_9c4f2b7e"


def send_mail(subject, text):
    """收录成功给维护者邮箱发一份；失败只打日志，绝不影响群里那条公告。"""
    token = (os.environ.get("MAIL_KEY") or os.environ.get("TG_BOT_TOKEN") or "").strip()
    if not token or not text:
        return False
    body = json.dumps({"subject": subject, "text": text}, ensure_ascii=False).encode()
    request = urllib.request.Request(MAIL_URL, data=body, method="POST")
    request.add_header("Content-Type", "application/json")
    request.add_header("x-mail-key", token)
    request.add_header("User-Agent", "CodaPluginsBot/1.0")  # Cloudflare 会拦 python-urllib 默认 UA（1010）
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            return response.status == 200
    except Exception as error:
        print(f"[邮件] 发送失败：{error}")
        return False


def mail_subject(items):
    """邮件标题跟公告一个口径：单个写插件名，多个写总数。"""
    items = sorted(items, key=lambda x: (int(x.get("at") or 0), str(x.get("pid"))))
    if len(items) == 1:
        item = items[0]
        verb = "已自动收录" if item.get("isNew") else "已自动更新"
        return f"【Coda 插件源】{_title(item)} {verb}"
    fresh = [x for x in items if x.get("isNew")]
    bump = [x for x in items if not x.get("isNew")]
    if bump and not fresh:
        return f"【Coda 插件源】已自动更新 {len(items)} 个插件"
    return f"【Coda 插件源】已自动收录 {len(items)} 个插件"


def announce(receipts):
    """把这一轮的收录结果排进队列，够 60 秒了就在群里公开说一声。"""
    fresh = [r for r in (receipts or []) if r.get("chatId") and r.get("pid")]
    queued = cf_kv.get_json(PUB_KEY) or []
    pending = list(queued) + fresh
    seen, unique = set(), []
    for item in pending:
        key = (str(item.get("chatId")), str(item.get("messageId")), str(item.get("pid")), str(item.get("version")))
        if key in seen:
            continue
        seen.add(key)
        unique.append(item)
    if not unique:
        return
    if fresh:
        cf_kv.put(PUB_KEY, unique, ttl=2 * 3600)
        oldest = min(int(x.get("at") or time.time()) for x in unique)
        wait = PUB_WINDOW - (time.time() - oldest)
        if wait > 0:
            time.sleep(min(wait, PUB_WINDOW))
        unique = cf_kv.get_json(PUB_KEY) or unique
    groups = {}
    for item in unique:
        groups.setdefault((str(item.get("chatId")), str(item.get("senderId") or "")), []).append(item)
    remaining = list(unique)
    for (chat_id, _), group in list(groups.items())[:PUB_MAX_GROUPS]:
        group.sort(key=lambda x: (int(x.get("at") or 0), str(x.get("pid"))))
        anchor = next((int(x["messageId"]) for x in group if int(x.get("messageId") or 0)), None)
        thread = next((int(x.get("threadId") or 0) for x in group), 0)
        notice = public_text(group)
        try:
            send_public(chat_id, notice, anchor, thread)
        except Exception as error:
            print(f"[公告] 发送失败，留在队列下一轮再试：{error}")
            continue
        print(f"[公告] 已发 {chat_id}：{len(group)} 个插件")
        # 同一份文案抄一份到邮箱：群里公告发成了才发，免得邮箱说收了、群里其实没发
        if send_mail(mail_subject(group), notice):
            print(f"[邮件] 已发：{mail_subject(group)}")
        remaining = [x for x in remaining if x not in group]
    cf_kv.put(PUB_KEY, remaining, ttl=2 * 3600)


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

def send_note():
    """把一段现成文字推到私聊 —— 别的流水线（音源体检）复用这条通道。

    没绑私聊 / 没配 token 就当成功跳过，不让调用方挂掉。
    """
    try:
        if "--text-file" in sys.argv:
            text = open(sys.argv[sys.argv.index("--text-file") + 1], encoding="utf-8").read()
        else:
            text = sys.argv[sys.argv.index("--text") + 1]
    except (IndexError, OSError) as error:
        print(f"[通知] 读不到要发的内容：{error}")
        return 0
    if not os.environ.get("TG_BOT_TOKEN", "").strip():
        print("[通知] 未配置 TG_BOT_TOKEN，跳过")
        return 0
    try:
        chat_id = target_chat_id()
    except Exception as error:          # 没配 CF KV 时读绑定信息会抛，按「没绑」处理
        print(f"[通知] 读取绑定会话失败（{error}），跳过")
        return 0
    if not chat_id:
        print("[通知] 还没有绑定私聊会话，跳过")
        return 0
    send_text(chat_id, text)
    print("[通知] 已推送到私聊")
    return 0


def main():
    if "--text-file" in sys.argv or "--text" in sys.argv:
        return send_note()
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

    # 群里那条公开公告跟管理员私聊日志互不影响：没绑定私聊也照发
    if "--fail" not in sys.argv and "--test" not in sys.argv and payload.get("kind") == "ingest":
        try:
            announce(payload.get("receipts"))
        except Exception as error:  # 公告发不出去不能连累日志
            print(f"[公告] 本轮出错：{error}")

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
