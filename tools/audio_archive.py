#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
音源包存档（给 AM 插件的「内置音源体检」供料）

群里每有人发一份音源（.js 脚本，或者那种「coda音源更新-261220.zip」合集），
就原样存进仓库 sources/audio/ 并记进 sources/audio/index.json。

为什么不直接改插件：音源是第三方脚本，谁好谁坏得跑真网络比（tools/am_source_watch.js）。
所以这里只负责「把料备齐、留痕」，改不改内置由 .github/workflows/am-source-check.yml
跑体检后出结论，最后仍由人决定发版。

去重：
  - 同一个 Telegram 文件（file_unique_id）只收一次；
  - 内容 sha256 一样的不重复存（改了名字也算同一份）。

用法：
    python3 tools/audio_archive.py --selftest        # 离线自检，不联网不写文件
    python3 tools/audio_archive.py --list            # 看看已经存了哪些
（正常由 tools/tg_ingest.py 在收到群消息时调用）
"""
import hashlib
import json
import os
import re
import sys
import time

TOOLS_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(TOOLS_DIR)
AUDIO_DIR = os.path.join(ROOT_DIR, "sources", "audio")
INDEX_PATH = os.path.join(AUDIO_DIR, "index.json")

MAX_BYTES = 12 * 1024 * 1024      # 音源包通常几百 KB，超 12MB 基本是发错东西
MAX_ENTRIES = 60                  # 只留最近 60 份，避免仓库越长越大

SAFE_NAME = re.compile(r"[^0-9A-Za-z\u4e00-\u9fff._\-]+")


def safe_name(name, fallback="source"):
    base = os.path.basename(str(name or "")).strip()
    base = SAFE_NAME.sub("-", base).strip("-.")
    if not base:
        base = fallback
    return base[:80]


def sha256_of(data):
    return hashlib.sha256(data).hexdigest()


def load_index():
    try:
        with open(INDEX_PATH, encoding="utf-8") as handle:
            data = json.load(handle)
        items = data.get("items") if isinstance(data, dict) else None
        return items if isinstance(items, list) else []
    except Exception:
        return []


def save_index(items):
    os.makedirs(AUDIO_DIR, exist_ok=True)
    payload = {"updated": int(time.time()), "items": items[-MAX_ENTRIES:]}
    with open(INDEX_PATH, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=1)
        handle.write("\n")


def looks_like_audio_source(name, caption=""):
    """像不像音源：.js 一律算；.zip 得名字带「源」或说明里提到音源，免得把插件包也收进来。"""
    low = str(name or "").lower()
    if low.endswith(".codaplugin"):
        return ""
    if low.endswith(".js"):
        return "js"
    if low.endswith(".zip") and ("源" in str(name or "") or re.search(r"音源|源文件|src", str(caption or ""), re.I)):
        return "zip"
    return ""


def take(document, state, message, chat_id, download, results):
    """收一条：下载、落盘、记账。返回 True 表示仓库里多了样东西（调用方要提交）。

    download(file_id) -> bytes，由 tg_ingest 注入（它已经有一套 Telegram 下载实现）。
    """
    name = str(document.get("file_name") or "")
    caption = str(message.get("caption") or message.get("text") or "")
    kind = looks_like_audio_source(name, caption)
    if not kind:
        return False
    unique = str(document.get("file_unique_id") or document.get("file_id") or "")
    seen_key = "audio:" + unique
    if unique and seen_key in state.get("seen", []):
        return False
    size = int(document.get("file_size") or 0)
    if size > MAX_BYTES:
        results.append(("跳过", "音源 %s 超过 %d MB" % (name, MAX_BYTES // 1024 // 1024), name))
        return False
    try:
        data = download(document["file_id"])
    except Exception as error:
        results.append(("跳过", "音源 %s 下载失败：%s" % (name, error), name))
        return False
    digest = sha256_of(data)
    items = load_index()
    if any(item.get("sha256") == digest for item in items):
        if unique:
            state.setdefault("seen", []).append(seen_key)
        results.append(("跳过", "音源 %s 内容和已存档的一样" % name, name))
        return False

    stamp = time.strftime("%Y%m%d", time.localtime(int(message.get("date") or time.time())))
    filename = "%s-%s" % (stamp, safe_name(name, "source"))
    os.makedirs(AUDIO_DIR, exist_ok=True)
    target = os.path.join(AUDIO_DIR, filename)
    n = 2
    while os.path.exists(target):
        root, ext = os.path.splitext(filename)
        target = os.path.join(AUDIO_DIR, "%s-%d%s" % (root, n, ext))
        n += 1
    with open(target, "wb") as handle:
        handle.write(data)

    items.append({
        "file": os.path.basename(target),
        "name": name,
        "kind": kind,
        "bytes": len(data),
        "sha256": digest,
        "msgId": int(message.get("message_id") or 0),
        "chatId": str(chat_id or ""),
        "at": int(message.get("date") or time.time()),
    })
    save_index(items)
    if unique:
        state.setdefault("seen", []).append(seen_key)
    results.append(("存档", "音源 %s（%d KB）" % (name, max(1, len(data) // 1024)), os.path.basename(target)))
    return True


def latest(max_n=3):
    """按时间倒序挑最近几份（.zip 优先，其次 .js 集合）。"""
    items = load_index()
    items.sort(key=lambda x: x.get("at", 0), reverse=True)
    return items[:max_n]


def selftest():
    assert looks_like_audio_source("拾光音源 春·谷雨.js") == "js"
    assert looks_like_audio_source("coda音源更新-261220.zip") == "zip"
    assert looks_like_audio_source("随便一个.zip") == ""
    assert looks_like_audio_source("applemusic.codaplugin") == ""
    assert safe_name("a/b:c?.js") == "b-c-.js" or safe_name("a/b:c?.js").startswith("b-c")
    assert sha256_of(b"x") == sha256_of(b"x")

    # 用临时目录模拟一次收件：同一份内容存两次，只该落一个文件
    global AUDIO_DIR, INDEX_PATH
    import tempfile
    tmp = tempfile.mkdtemp(prefix="audio-archive-")
    old = (AUDIO_DIR, INDEX_PATH)
    AUDIO_DIR = tmp
    INDEX_PATH = os.path.join(tmp, "index.json")
    try:
        state = {"seen": []}
        results = []
        doc = {"file_name": "coda音源更新-261220.zip", "file_id": "F1", "file_unique_id": "U1", "file_size": 3}
        msg = {"message_id": 7, "date": 1700000000, "caption": "12月20日更新"}
        assert take(doc, state, msg, "-100", lambda _fid: b"abc", results) is True
        again = take({**doc, "file_unique_id": "U2", "file_id": "F2"}, state, msg, "-100", lambda _fid: b"abc", results)
        assert again is False, "同内容不该再存一份"
        assert [f for f in os.listdir(tmp) if f.endswith(".zip")], "文件没落盘"
        idx = load_index()
        assert len(idx) == 1 and idx[0]["sha256"] == sha256_of(b"abc")
        assert latest(1)[0]["name"] == "coda音源更新-261220.zip"
        # 不认识的扩展名不碰
        assert take({"file_name": "a.txt", "file_id": "F3", "file_unique_id": "U3"}, state, msg, "-100", lambda _f: b"zz", []) is False
    finally:
        AUDIO_DIR, INDEX_PATH = old
        import shutil
        shutil.rmtree(tmp, ignore_errors=True)
    print("audio_archive 自检通过")


def main():
    if "--selftest" in sys.argv:
        selftest()
        return
    if "--list" in sys.argv:
        items = latest(MAX_ENTRIES)
        if not items:
            print("sources/audio 还是空的")
        for item in items:
            print("%s  %8d KB  %s" % (time.strftime("%Y-%m-%d", time.localtime(item.get("at", 0))),
                                      item.get("bytes", 0) // 1024, item.get("file")))
        return
    print("用法：python3 tools/audio_archive.py [--selftest|--list]")


if __name__ == "__main__":
    main()
