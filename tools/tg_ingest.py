#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Telegram 群内插件自动收件

作用：拉取机器人收到的消息，收两种投稿：
      1. .codaplugin 文件 —— 校验是合法插件包、且版本比本仓库里的高，才覆盖 plugins/ 下的包；
      2. 插件源 index.json 链接 —— 例如 FeoEarth 那种 .../main/index.json，
         按索引里的 id/version 比对，有新版本就下载回来（校验 sha256），并记住这个来源，
         之后 sync_upstream.py 会定期跟着核更新。
      两种情况都由 build_index.py 重建清单并提交推送。

需要的环境变量（GitHub Actions 里配成仓库 Secrets）：
    TG_BOT_TOKEN     机器人 Token（@BotFather 拿）
    TG_CHAT_ID       只接受这个群/频道的消息（必填，避免任意群都能投稿）
    TG_ALLOWED_USERS 可选，逗号分隔的发送者 user id；填了就只认这些人
    TG_ALLOW_NEW_IDS 可选，设为 1 允许引入仓库里还没有的插件 id

用法：
    python3 tools/tg_ingest.py            # 正常收件
    python3 tools/tg_ingest.py --selftest # 只跑内置自检，不联网、不写文件
"""
import hashlib
import io
import json
import os
import re
import sys
import time
import traceback
import urllib.parse
import urllib.request
import zipfile

TOOLS_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(TOOLS_DIR)
PLUGINS_DIR = os.path.join(ROOT_DIR, "plugins")
STATE_PATH = os.path.join(ROOT_DIR, "state", "telegram.json")

if TOOLS_DIR not in sys.path:
    sys.path.insert(0, TOOLS_DIR)
import cf_kv  # noqa: E402  状态存 Cloudflare KV，别写进公开仓库
import notify  # noqa: E402  运行日志推送到私聊
import source_sync  # noqa: E402  同目录的插件源索引同步器
import audio_archive  # noqa: E402  群里的音源包（.js / 音源 zip）原样存档，给 AM 插件体检用

URL_COOLDOWN = 600               # 同一条链接 10 分钟内不重复拉，过了就允许再核一遍
MAX_BYTES = 8 * 1024 * 1024      # 8 MB：插件包通常几十 KB，超限基本是发错了
TIMEOUT = 60


# ---------------- 基础工具 ----------------

PID_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")


def safe_pid(value):
    """id 要当文件名用，只放行安全字符；../ 这种直接判非法。"""
    pid = str(value or "").strip()
    if not pid or ".." in pid or not PID_PATTERN.match(pid):
        return ""
    return pid


def _next_version(text):
    """把 1.1.0 变成 1.1.1（最后一节 +1），给作者一个具体该填什么。"""
    parts = [p for p in str(text or "").strip().split(".") if p.isdigit()]
    if len(parts) < 2:
        return "1.0.1"
    nums = [int(p) for p in parts[:3]]
    while len(nums) < 3:
        nums.append(0)
    nums[-1] += 1
    return ".".join(str(n) for n in nums)


def version_tuple(text):
    parts = []
    for chunk in str(text).strip().split("."):
        digits = "".join(ch for ch in chunk if ch.isdigit())
        parts.append(int(digits) if digits else 0)
    while len(parts) < 3:
        parts.append(0)
    return tuple(parts)


def sha256_of(data):
    return hashlib.sha256(data).hexdigest()


def read_manifest(data):
    """从 .codaplugin（ZIP）里读 plugin.json；不是合法包就抛 ValueError。"""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            if "plugin.json" not in archive.namelist():
                raise ValueError("包内缺少 plugin.json")
            info = archive.getinfo("plugin.json")
            if info.file_size > 512 * 1024:
                raise ValueError("plugin.json 过大")
            manifest = json.loads(archive.read("plugin.json").decode("utf-8"))
    except zipfile.BadZipFile:
        raise ValueError("不是有效的 ZIP/.codaplugin")
    if not isinstance(manifest, dict) or not manifest.get("id") or not manifest.get("version"):
        raise ValueError("plugin.json 缺少 id 或 version")
    return manifest


def local_text(value):
    """plugin.json 里有的字段是多语言的（{'zh-Hans': '…', 'en': '…'}），挑一个用。"""
    if isinstance(value, str):
        return value.strip()
    if isinstance(value, dict):
        for key in ("zh-Hans", "zh-Hant", "zh", "zh_CN", "en", "default"):
            got = value.get(key)
            if isinstance(got, str) and got.strip():
                return got.strip()
        for got in value.values():
            if isinstance(got, str) and got.strip():
                return got.strip()
    return ""


def person_name(user):
    """投稿人显示名：优先 @username，没有就用昵称。"""
    user = user or {}
    handle = str(user.get("username") or "").strip()
    if handle:
        return "@" + handle
    real = " ".join(x for x in [user.get("first_name"), user.get("last_name")] if x).strip()
    return real or "群友"


def manifest_meta(path_or_id):
    """从磁盘上的包读出显示名和作者，给公开公告用。"""
    path = path_or_id
    if not os.path.isfile(path):
        path = os.path.join(PLUGINS_DIR, f"{path_or_id}.codaplugin")
    try:
        with open(path, "rb") as handle:
            manifest = read_manifest(handle.read())
    except (OSError, ValueError):
        return {"name": "", "author": ""}
    return {
        "name": local_text(manifest.get("name")),
        "author": local_text(manifest.get("author")),
    }


def local_plugin_paths():
    """仓库里已有的插件：id -> (路径, 版本)。"""
    found = {}
    if not os.path.isdir(PLUGINS_DIR):
        return found
    for name in sorted(os.listdir(PLUGINS_DIR)):
        if not name.lower().endswith(".codaplugin"):
            continue
        path = os.path.join(PLUGINS_DIR, name)
        try:
            with open(path, "rb") as handle:
                manifest = read_manifest(handle.read())
        except (ValueError, OSError):
            continue
        found[str(manifest["id"])] = (path, str(manifest["version"]))
    return found


def load_state():
    remote = cf_kv.get_json("state:telegram")
    if isinstance(remote, dict):
        remote.setdefault("offset", 0)
        remote.setdefault("seen", [])
        return remote
    try:
        with open(STATE_PATH, encoding="utf-8") as handle:
            state = json.load(handle)
    except (OSError, ValueError):
        return {"offset": 0, "seen": []}
    state.setdefault("offset", 0)
    state.setdefault("seen", [])
    return state


def save_state(state):
    os.makedirs(os.path.dirname(STATE_PATH), exist_ok=True)
    state["seen"] = state["seen"][-500:]
    with open(STATE_PATH, "w", encoding="utf-8") as handle:
        json.dump(state, handle, ensure_ascii=False, indent=2)
        handle.write("\n")
    cf_kv.put("state:telegram", state)


# ---------------- Telegram API ----------------

def api(method, **params):
    if not TOKEN:
        raise RuntimeError("缺少 TG_BOT_TOKEN")
    query = urllib.parse.urlencode({k: v for k, v in params.items() if v is not None})
    url = f"https://api.telegram.org/bot{TOKEN}/{method}"
    if query:
        url = f"{url}?{query}"
    with urllib.request.urlopen(url, timeout=TIMEOUT) as response:
        payload = json.loads(response.read().decode("utf-8"))
    if not payload.get("ok"):
        raise RuntimeError(f"{method} 失败：{payload.get('description')}")
    return payload["result"]


def download_file(file_id):
    info = api("getFile", file_id=file_id)
    path = info.get("file_path")
    if not path:
        raise RuntimeError("getFile 没有返回 file_path")
    url = f"https://api.telegram.org/file/bot{TOKEN}/{path}"
    with urllib.request.urlopen(url, timeout=TIMEOUT) as response:
        return response.read()


# ---------------- 主流程 ----------------

def extract_plugin_links(message):
    """从消息正文（或图注）里挑出插件相关链接。

    返回 [(地址, 类型)]，类型是 "index"（插件源 index.json）或 "package"（.codaplugin 直链），
    去重保序。
    """
    text = message.get("text") or message.get("caption") or ""
    entities = message.get("entities") or message.get("caption_entities") or []
    candidates = []
    for entity in entities:
        if entity.get("type") == "text_link" and entity.get("url"):
            candidates.append(entity["url"])
        elif entity.get("type") == "url":
            start, end = entity.get("offset", 0), entity.get("offset", 0) + entity.get("length", 0)
            candidates.append(text[start:end])
    candidates.extend(text.replace("\n", " ").split(" "))
    links = []
    seen = set()
    for raw in candidates:
        link = str(raw).strip().strip("()（）<>「」\"'，,。")
        if not link.lower().startswith(("http://", "https://")):
            continue
        path = link.split("?")[0].split("#")[0].lower()
        if path.endswith("index.json"):
            kind = "index"
        elif path.endswith(".codaplugin"):
            kind = "package"
        else:
            continue
        if link in seen:
            continue
        seen.add(link)
        links.append((link, kind))
    return links



MENU_TEXT = """🗂 Coda 插件源 · 操作面板

下面每一条都能直接点，点了就等于发给我。

/status    当前状态：几个插件、在跟哪些来源、上一轮什么时候跑的
/plugins   列出源里所有插件和当前版本
/source    插件源地址 + 全部插件清单（也可以直接发「插件源」三个字）
/log       最近一轮干了什么（收了哪个包、跳过了什么）
/sync      立刻把跟的来源全核一遍，有新版本马上收进来
/help      这份说明
/menu      重新发这张面板

平时我不啰嗦：收到新插件、上游出新版、或者连着跑挂了，才会主动找你。"""

HELP_TEXT = MENU_TEXT


def _reply(chat_id, text, with_buttons=False):
    try:
        notify.send_text(chat_id, text,
                         notify.command_entities(text) if with_buttons else None)
    except Exception as error:
        print(f"[私聊] 回复失败：{error}")


def _status_text(state):
    local = local_plugin_paths()
    last = state.get("last_run") or {}
    when = time.strftime("%m-%d %H:%M", time.gmtime(int(last.get("at") or 0) + 9 * 3600)) if last else "暂无"
    count = len(last.get("results") or [])
    try:
        sources = source_sync.load_sources()
        tracked = len(sources)
        names = "、".join(sorted(sources)) or "无"
    except Exception:
        tracked, names = 0, "未知"
    return "\n".join([
        "📊 当前状态",
        "",
        f"插件源里：{len(local)} 个插件",
        f"定期跟的来源：{tracked} 个（{names}）",
        f"最近一轮：{when} JST，" + (f"有 {count} 条结果" if last else "还没跑过"),
        "日志推送：已绑定这个会话",
        "",
        "https://raw.githubusercontent.com/GJY1026/coda-plugins/main/index.json",
    ])


def _plugins_text():
    """插件清单：id、版本、作者。作者优先取 index.json（和 App 里看到的一致）。"""
    rows = []
    try:
        with open(os.path.join(ROOT_DIR, "index.json"), encoding="utf-8") as handle:
            for item in json.load(handle).get("plugins") or []:
                # 显示名用 App 导入后看到的名字，内部 id 只作兜底
                title = str(item.get("name") or item.get("id") or "").strip()
                rows.append((title, str(item.get("version") or ""),
                             str(item.get("author") or "").strip()))
    except (OSError, ValueError):
        rows = []
    if not rows:
        rows = [(pid, ver, "") for pid, (_, ver) in sorted(local_plugin_paths().items())]

    lines = []
    for pid, ver, author in sorted(rows):
        line = f"{pid} {ver}".strip()
        lines.append(f"{line} · 作者：{author}" if author else line)
    if not lines:
        return "源里还没有插件。"
    return "\n".join([f"🎵 源里的插件（{len(lines)}）", ""] + lines)


def _source_text():
    """插件源地址 + 全部插件清单，用户发「插件源」三个字就发这个。"""
    return "\n".join([
        "Coda 插件源（自动同步Coda Music群内插件更新）",
        "",
        "添加方法：设置 → 插件 → 插件源 → 添加插件源，粘贴下面任意一条地址。",
        "",
        "① GitHub（推荐）",
        "更新最快，服务端不缓存，发版后立刻可见：",
        "https://raw.githubusercontent.com/GJY1026/coda-plugins/main/index.json",
        "",
        "② 自建镜像（国内访问更顺）",
        "Cloudflare 边缘缓存 5 分钟，刚发版可能晚几分钟：",
        "https://coda-plugins-bot.2849846457.workers.dev/index.json",
        "",
        _plugins_text(),
    ])


def _log_text(state):
    last = state.get("last_run") or {}
    if not last:
        return "还没有运行记录，等下一条投稿进来就有了。"
    when = time.strftime("%m-%d %H:%M", time.gmtime(int(last.get("at") or 0) + 9 * 3600))
    results = last.get("results") or []
    lines = [f"📄 最近一轮：{when} JST（{last.get('kind') or '收件'}）", ""]
    if results:
        for action, detail in results[:12]:
            lines.append(f"{notify.ICON.get(action, '•')} {detail}")
    else:
        lines.append("这一轮没有收到插件，也没发现新版本。")
    lines.append("")
    lines.append("源地址：https://raw.githubusercontent.com/GJY1026/coda-plugins/main/index.json")
    return "\n".join(lines)


def _handle_private(chat, message, results, state):
    """私聊：发指令就回话；第一句同时把日志推送绑定到这个会话。"""
    chat_id = chat.get("id")
    if not chat_id:
        return
    bound = notify.target_chat_id()
    if bound and str(bound) != str(chat_id):
        _reply(chat_id, "这个机器人已经把日志推给别的会话了，不再重复推送。\n直接去插件源用就行：\n"
                        "https://raw.githubusercontent.com/GJY1026/coda-plugins/main/index.json")
        return

    sender = message.get("from") or {}
    name = " ".join(x for x in [sender.get("first_name"), sender.get("last_name")] if x)
    if not bound and notify.bind(chat_id, name):
        results.append(("日志", f"已绑定私聊日志会话 {name or chat_id}", None))

    command = (message.get("text") or "").strip().lower().split()[0] if (message.get("text") or "").strip() else ""
    if command in ("/start", "/help", "/menu", "/命令", "菜单", "menu"):
        _reply(chat_id, MENU_TEXT, with_buttons=True)
    elif command == "/status":
        _reply(chat_id, _status_text(state))
    elif command in ("/plugins", "/list"):
        _reply(chat_id, _plugins_text())
    elif command in ("/source", "插件源", "插件源链接"):
        _reply(chat_id, _source_text())
    elif command == "/log":
        _reply(chat_id, _log_text(state))
    elif command in ("/sync", "/syncnow", "同步"):
        # 正常情况这条由实时网关（Cloudflare Worker）当场处理；落到这里说明 webhook 没挂
        _reply(chat_id, "🔄 立刻核对上游要走实时通道，现在 webhook 掉线了，暂时触发不了。\n"
                        "别急：6 小时一次的定时巡检照常在跑，一有新版本我照样会发你。")
    else:
        _reply(chat_id, "收到。我是插件同步机器人，干活的结果会主动发你。\n发 /menu 看能点哪些指令。")


def _url_cooling(state, link, now=None):
    """同一个链接短时间内重复发就别重复拉；隔一会儿再发是允许的——人家可能是更新了。"""
    now = now or time.time()
    stamps = state.setdefault("url_seen", {})
    last = float(stamps.get(link) or 0)
    if now - last < URL_COOLDOWN:
        return True
    stamps[link] = now
    if len(stamps) > 300:
        for key in sorted(stamps, key=stamps.get)[:100]:
            stamps.pop(key, None)
    return False


def process_documents(updates, state, approved=(), receipts=None, skips=None, failures=None):
    """处理一批 update，返回 (结果列表, 是否动了插件目录)。

    approved：管理员在私聊卡片上点了「收进插件源」的插件 id 名单。
    只对这一次 payload 生效 —— 等于「这一个 id 我人工看过了」，不动全局开关。
    receipts：有人真的把插件写进源时，往这里追加一条回执，交给 notify.py 发公开公告。
    """
    local = local_plugin_paths()
    allow_ids = {x.strip() for x in os.environ.get("TG_ALLOW_NEW_IDS", "").split(",") if x.strip()}
    allow_new = os.environ.get("TG_ALLOW_NEW_IDS", "").strip() == "1"
    approved = {str(x).strip() for x in (approved or []) if str(x).strip()}
    allow_ids |= approved
    results = []
    for update in updates:
        seen_before = len(state["seen"])  # 这条 update 失败时要把去重标记退回去，否则重派也白跑
        try:
            if not approved:  # 批准重放的 update_id 是 Worker 现造的，别拿去推 offset
                state["offset"] = max(state["offset"], int(update.get("update_id", 0)) + 1)
            message = update.get("message") or update.get("channel_post") or {}
            chat = message.get("chat") or {}
            if chat.get("type") == "private":
                _handle_private(chat, message, results, state)
                continue
            chat_id = str(chat.get("id", ""))
            if not chat_id or (CHAT_ID and chat_id != CHAT_ID):
                continue
            sender = str((message.get("from") or {}).get("id", ""))
            if ALLOWED_USERS and sender not in ALLOWED_USERS and not approved:
                results.append(("跳过", f"发送者 {sender} 不在白名单", None))
                continue
            context = {
                "chatId": chat_id,
                "messageId": int(message.get("message_id") or 0),
                "threadId": int(message.get("message_thread_id") or 0),
                "senderId": sender,
                "senderName": person_name(message.get("from")),
                "senderUsername": str((message.get("from") or {}).get("username") or ""),
                "at": int(message.get("date") or time.time()),
            }
            document = message.get("document")
            if document:
                _take_document(document, state, local, allow_new, allow_ids, results, receipts, context, skips)
                # 音源本体（.js / 「音源更新」zip）不进插件目录，只归到 sources/audio/，
                # 由 am-source-check.yml 跑体检后再决定要不要内置进 AM 插件
                audio_archive.take(document, state, message, chat_id, download_file, results)
            # 同一条消息只处理一次（Worker 偶尔会重投），但同一个链接过一阵再发要再核一遍
            message_key = f"msg:{chat_id}:{message.get('message_id')}"
            if message_key in state["seen"]:
                continue
            state["seen"].append(message_key)

            for link, kind in extract_plugin_links(message):
                if _url_cooling(state, link):
                    print(f"[跳过] {link} 10 分钟内刚拉过")
                    continue
                before = dict(local)
                if kind == "package":
                    outcome = source_sync.sync_package(link)
                else:
                    outcome = source_sync.sync_index(link)
                for action, detail in outcome:
                    results.append((action, detail, link.rsplit("/", 1)[-1]))
                local = local_plugin_paths()  # 有新包落盘，后面的比较要用最新状态
                if receipts is not None:
                    _collect_link_receipts(before, local, receipts, context)
        except Exception as error:  # 单个坏包不能把整轮收件拖挂
            traceback.print_exc()
            results.append(("失败", f"update {update.get('update_id')} 处理出错：{error}", None))
            # 关键：这一条既不能算「已收」（否则 Worker 对账重派会被 seen_updates 挡掉），
            # 也不能留着 seen 里的去重标记（否则重派跑到 _take_document 又直接 return）。
            # 回滚到进来之前，重派才是一次真正的重试。已收进去的包重跑一次是幂等的（同版本同内容跳过）。
            state["seen"] = state["seen"][:seen_before]
            if failures is not None:
                failures.append(str(update.get("update_id")))
    return results


def _collect_link_receipts(before, after, receipts, context):
    """链接投稿一次可能拉进来好几个包，按目录变化补回执。"""
    for pid, (path, version) in after.items():
        previous = before.get(pid)
        if previous is not None and previous[1] == version:
            continue
        if previous is None and any(r["pid"] == pid and r["version"] == version for r in receipts):
            continue
        meta = manifest_meta(path)
        receipts.append({
            "pid": pid,
            "name": meta["name"] or pid,
            "author": meta["author"],
            "version": version,
            "prev": previous[1] if previous else "",
            "isNew": previous is None,
            **context,
        })


def _take_document(document, state, local, allow_new, allow_ids, results, receipts=None, context=None,
                   skips=None):
    """处理一条 .codaplugin 文件消息，结果追加进 results。"""
    name = str(document.get("file_name") or "")
    if not name.lower().endswith(".codaplugin"):
        return
    unique = str(document.get("file_unique_id") or document.get("file_id"))
    if unique in state["seen"]:
        return
    state["seen"].append(unique)

    size = int(document.get("file_size") or 0)
    if size > MAX_BYTES:
        results.append(("跳过", f"{name} 超过 {MAX_BYTES // 1024 // 1024} MB", name))
        if skips is not None and context:
            skips.append({**context, "name": name, "reason": f"包太大（{size // 1024 // 1024} MB），源这边一次只收 8 MB 以内的"})
        return
    try:
        data = download_file(document["file_id"])
        manifest = read_manifest(data)
    except Exception as error:
        results.append(("跳过", f"{name} 无法解析：{error}", name))
        # 打不开的包要说一声：投稿的人以为进去了，其实源里什么都没有
        if skips is not None and context:
            skips.append({**context, "name": name, "reason": "这个包打不开（不是完整的 ZIP，或者里面没有 plugin.json）"})
        return

    pid = safe_pid(manifest.get("id"))
    if not pid:
        results.append(("跳过", f"{name} 的 id「{manifest.get('id')}」不合法（只允许字母数字和 . _ -）", name))
        return
    offered = str(manifest["version"])
    if pid not in local:
        if not (allow_new or pid in allow_ids):
            results.append(("跳过", f"{name} 的 id {pid} 不在本仓库，未允许新增", name))
            return
        target = os.path.join(PLUGINS_DIR, f"{pid}.codaplugin")
        installed = None
    else:
        target, installed = local[pid]

    if installed and version_tuple(offered) <= version_tuple(installed):
        changed = sha256_of(data) != sha256_of(open(target, "rb").read())
        note = ("同版本但内容不一样，得把版本号往上加一位才能收" if changed
                else "同版本同内容，什么都不用做")
        results.append(("跳过", f"{pid} 已在 {installed}，收到 {offered}（{note}）", name))
        # 只有「版本没变但内容变了」才需要作者动手，也最容易让人以为收进去了 —— 一定回他一句
        if changed and skips is not None and context:
            meta = manifest_meta(target) if installed else {}
            skips.append({
                **context,
                "pid": pid,
                "name": local_text(manifest.get("name")) or meta.get("name") or pid,
                "version": offered,
                "installed": installed,
                "reason": (f"源里已经是 v{installed}，这个包的内容和它不一样，但版本号没往上加。"
                           f"客户端是按版本号判断更新的，装过的人收不到这个改动。"
                           f"把 plugin.json 的 version 往上挪一位（{_next_version(installed)}）再发一次，就会自动收录。"),
            })
        return

    with open(target, "wb") as handle:
        handle.write(data)
    local[pid] = (target, offered)
    results.append(("更新", f"{pid}：{installed or '（新插件）'} -> {offered}", os.path.basename(target)))
    if receipts is not None and context:
        receipts.append({
            "pid": pid,
            "name": local_text(manifest.get("name")) or pid,
            "author": local_text(manifest.get("author")),
            "version": offered,
            "prev": installed or "",
            "isNew": installed is None,
            **context,
        })


def selftest():
    """离线自检：版本比大小、包校验、id 识别、链接抽取。"""
    assert version_tuple("0.2.19") > version_tuple("0.2.18")
    assert version_tuple("1.2.10") > version_tuple("1.2.9"), "多位数版本号要按数值比"
    assert version_tuple("1.2") == version_tuple("1.2.0")
    local = local_plugin_paths()
    assert local, "plugins/ 目录里没有可读的插件包"
    sample_id, (path, version) = next(iter(sorted(local.items())))
    with open(path, "rb") as handle:
        data = handle.read()
    manifest = read_manifest(data)
    assert manifest["id"] == sample_id and manifest["version"] == version
    try:
        read_manifest(b"not a zip")
    except ValueError:
        pass
    else:
        raise AssertionError("非 ZIP 内容应当被拒绝")

    # 链接投稿：正文里的插件源地址要认得出来，普通链接和别的文件不能误判
    links = extract_plugin_links({"text": (
        "Bilibili 1.2.1\n-修复已知问题\n\n"
        "https://raw.githubusercontent.com/FeoEarth/Codaplugin_Bilibili/main/index.json\n"
        "https://github.com/GJY1026/coda-plugins （我的源）\n"
        "https://raw.githubusercontent.com/GJY1026/coda-plugins/main/plugins/qq.codaplugin\n"
        "https://example.com/song.mp3")})
    assert links == [
        ("https://raw.githubusercontent.com/FeoEarth/Codaplugin_Bilibili/main/index.json", "index"),
        ("https://raw.githubusercontent.com/GJY1026/coda-plugins/main/plugins/qq.codaplugin", "package"),
    ], links
    assert extract_plugin_links({"text": "看这个 https://raw.githubusercontent.com/a/b/main/index.json",
                                "entities": [{"type": "url", "offset": 3, "length": 47}]})[0][1] == "index"
    assert not extract_plugin_links({"text": "普通消息，没有链接"})
    audio_archive.selftest()  # 音源存档本身也自检一遍（纯离线）
    print(f"[自检通过] 可识别 {len(local)} 个本地插件，样本 {sample_id} {version}，链接抽取正常，音源存档正常")
    return 0


def _payload_updates():
    """--payload <文件>：从 repository_dispatch 的事件里取出这一批 update 和批准名单。

    Worker 一次可能派发好几条（同一波投稿合批，见 worker 里 queueIngestUpdate 的注释）：
    payload 里要么是 update（一条），要么是 updates（多条），两种都认。
    """
    if "--payload" not in sys.argv:
        return None
    index = sys.argv.index("--payload")
    if index + 1 >= len(sys.argv):
        print("[跳过] --payload 后面要跟事件 JSON 的路径")
        return None
    path = sys.argv[index + 1]
    try:
        with open(path, encoding="utf-8") as handle:
            event = json.load(handle)
    except (OSError, ValueError) as error:
        print(f"[跳过] 读不到事件内容：{error}")
        return None
    payload = event.get("client_payload") or {}
    single = payload.get("update")
    batch = payload.get("updates")
    updates = []
    if isinstance(single, dict):
        updates.append(single)
    if isinstance(batch, list):
        updates += [item for item in batch if isinstance(item, dict)]
    # 同一条 update_id 只处理一次（合批和单条可能同时带上）
    unique = []
    seen_ids = set()
    for update in updates:
        key = update.get("update_id")
        if key is not None:
            if key in seen_ids:
                continue
            seen_ids.add(key)
        unique.append(update)
    if not unique:
        print("[跳过] 事件里没有 client_payload.update(s)（手动触发或类型不对）")
        return None
    approved = payload.get("approved")
    if isinstance(approved, str):
        approved = [approved]
    if not isinstance(approved, list):
        approved = []
    approved = [str(x).strip() for x in approved if str(x).strip()]
    # update 里也带一份（Worker 的重试队列就是这么存的），两处都认
    for update in unique:
        for extra in (update.get("approved"),):
            if isinstance(extra, list):
                approved += [str(x).strip() for x in extra if str(x).strip() and str(x).strip() not in approved]
    return unique, approved


def main():
    if "--selftest" in sys.argv:
        return selftest()
    # 没配密钥时安静跳过：定时任务每 10 分钟跑一次，不该每次都报错刷邮件
    if not TOKEN:
        print("[跳过] 未配置 TG_BOT_TOKEN，收件流程待启用")
        return 0
    if not CHAT_ID:
        print("[跳过] 未配置 TG_CHAT_ID：为避免任意群都能投稿，必须指定接收的群/频道")
        return 0

    # Cloudflare Worker 收到群消息会立刻 dispatch 过来，这里只处理这一批，不用轮询
    got = _payload_updates()
    batch, approved = (got if got else ([], []))
    if got is None and "--payload" in sys.argv:
        return 0  # 手动触发或事件类型不对，不退回轮询（webhook 模式下轮询会 409）
    if got is not None:
        state = load_state()
        # 幂等：Worker 那边转发失败会进队列、由定时器补交，同一条 update 可能被送进来两次。
        # 处理过就跳过，免得同一个插件包被收两遍（多打一次包、多推一个提交）。
        handled = state.setdefault("seen_updates", [])
        fresh = []
        for update in batch:
            update_id = update.get("update_id")
            if not approved and update_id is not None and update_id in handled:
                print(f"[跳过] update {update_id} 已经收过，不重复处理")
                continue
            fresh.append(update)
        if not fresh:
            print("[跳过] 这一批都收过了")
            return 0
        if len(fresh) > 1:
            print(f"[合批] 这一轮一共 {len(fresh)} 条投稿，一起处理")
        if approved:
            print(f"[批准] 管理员批准新增：{'、'.join(approved)}")
        receipts = []
        skips = []
        failures = []
        results = process_documents(fresh, state, approved, receipts, skips, failures)
        if not approved:
            for update in fresh:
                update_id = update.get("update_id")
                if update_id is None or update_id in handled:
                    continue
                if str(update_id) in failures:
                    # 这轮它崩了：不记已收，留给 Worker 的 run 对账去重派
                    print(f"[重试] update {update_id} 这轮处理失败，不记为已收")
                    continue
                handled.append(update_id)
            state["seen_updates"] = handled[-300:]
        state["last_run"] = {
            "at": int(time.time()),
            "kind": "approve" if approved else "ingest",
            "messages": len(fresh),
            "results": [[a, d] for a, d, _ in results],
        }
        save_state(state)
        notify.write_run("ingest", [(a, d) for a, d, _ in results], messages=len(fresh), receipts=receipts)
        # 被跳过的包里，凡是作者自己能改的，直接在群里回他一句（同一个包一天只提一次）
        notify.explain_skips(skips)
        for action, detail, _ in results:
            print(f"[{action}] {detail}")
        print(f"完成：{sum(1 for a, _, _ in results if a == '更新')} 个插件已更新")
        return 0

    # 一旦挂了 webhook（Cloudflare Worker 实时模式），getUpdates 会 409，
    # 这里主动跳过，定时任务留着当兜底但不再抢消息。
    try:
        if api("getWebhookInfo").get("url"):
            print("[跳过] 机器人已切到 webhook 实时模式，轮询不再使用")
            return 0
    except Exception as error:
        print(f"[提示] 查不到 webhook 状态（{error}），按原来的轮询继续")

    state = load_state()
    updates = api("getUpdates", offset=state["offset"], timeout=0, limit=100,
                  allowed_updates=json.dumps(["message", "channel_post", "chat_member"]))
    if not updates:
        print("没有新消息")
        save_state(state)
        return 0

    receipts = []
    results = process_documents(updates, state, (), receipts)
    # 记下这一轮，私聊里问 /log、/status 时用得着
    state["last_run"] = {
        "at": int(time.time()),
        "kind": "ingest",
        "messages": len(updates),
        "results": [[a, d] for a, d, _ in results],
    }
    save_state(state)
    notify.write_run("ingest", [(a, d) for a, d, _ in results], messages=len(updates), receipts=receipts)
    if not results:
        print(f"处理 {len(updates)} 条消息，没有 .codaplugin 也没有插件源链接")
        return 0
    for action, detail, file_name in results:
        print(f"[{action}] {detail}")
    updated = sum(1 for action, _, _ in results if action == "更新")
    print(f"完成：{updated} 个插件已更新")
    return 0


TOKEN = os.environ.get("TG_BOT_TOKEN", "").strip()
CHAT_ID = os.environ.get("TG_CHAT_ID", "").strip()
ALLOWED_USERS = {x.strip() for x in os.environ.get("TG_ALLOWED_USERS", "").split(",") if x.strip()}

if __name__ == "__main__":
    sys.exit(main())
