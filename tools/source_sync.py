#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
插件源索引（index.json）自动同步

作用：别人在群里丢的不是 .codaplugin 文件，而是一个插件源的 index.json 地址
      （形如 https://raw.githubusercontent.com/FeoEarth/Codaplugin_Bilibili/main/index.json）。
      这种地址等价于「这个插件有新版了」，所以：
        1. 读索引，取出插件 id / version / 下载地址 / sha256；
        2. 和本仓库 plugins/ 里的包比版本，只有更高才下载；
        3. 校验 sha256（索引里有就必校验）+ 包内 plugin.json 的 id/version；
        4. 落盘并把这个插件的来源记进 state/sources.json。
      之后 sync_upstream.py 每 6 小时会顺着 sources.json 再核一遍，不用等群里再发。

用法：
    python3 tools/source_sync.py <index.json 地址>   # 立即同步一个源
    python3 tools/source_sync.py <x.codaplugin 直链>  # 直接收一个插件包
    python3 tools/source_sync.py --tracked            # 只核已记录来源
    python3 tools/source_sync.py --check <url>        # 只看有没有新版，不写文件
    python3 tools/source_sync.py --selftest           # 离线自检
"""
import hashlib
import io
import json
import os
import sys
import time
import urllib.request
import zipfile
from urllib.parse import urlparse

if os.path.dirname(os.path.abspath(__file__)) not in sys.path:
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cf_kv  # noqa: E402  状态存 Cloudflare KV，别写进公开仓库

TOOLS_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(TOOLS_DIR)
PLUGINS_DIR = os.path.join(ROOT_DIR, "plugins")
SOURCES_PATH = os.path.join(ROOT_DIR, "state", "sources.json")

MAX_INDEX_BYTES = 512 * 1024        # index.json 不该比这更大
MAX_PACKAGE_BYTES = 8 * 1024 * 1024  # 和 Telegram 收件保持一致的上限
TIMEOUT = 60

# 只信任这几个托管站点，避免群友随便丢个地址让机器人去拉内网/奇怪的东西
ALLOWED_HOSTS = {
    "raw.githubusercontent.com",
    "github.com",
    "objects.githubusercontent.com",
    "cdn.jsdelivr.net",
}


# ---------------- 基础工具 ----------------

def version_tuple(text):
    """'1.2.10' -> (1, 2, 10)；非数字段按 0 处理，长度不足补 0。"""
    parts = []
    for chunk in str(text).strip().split("."):
        digits = "".join(ch for ch in chunk if ch.isdigit())
        parts.append(int(digits) if digits else 0)
    while len(parts) < 3:
        parts.append(0)
    return tuple(parts)


def sha256_of(data):
    return hashlib.sha256(data).hexdigest()


def host_allowed(url):
    try:
        parsed = urlparse(str(url).strip())
    except ValueError:
        return False
    if parsed.scheme not in ("https", "http"):
        return False
    return (parsed.hostname or "").lower() in ALLOWED_HOSTS


def fetch(url, limit):
    """带大小上限、带来源校验的下载。"""
    if not host_allowed(url):
        raise ValueError(f"不在信任的站点范围内：{url}")
    request = urllib.request.Request(
        url, headers={"Cache-Control": "no-cache", "User-Agent": "coda-plugins-sync"})
    with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
        data = response.read(limit + 1)
    if len(data) > limit:
        raise ValueError(f"内容超过 {limit // 1024} KB")
    return data


def read_manifest(data):
    """从 .codaplugin（ZIP）里读 plugin.json；不是合法包就抛 ValueError。"""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            if "plugin.json" not in archive.namelist():
                raise ValueError("包内缺少 plugin.json")
            if archive.getinfo("plugin.json").file_size > 512 * 1024:
                raise ValueError("plugin.json 过大")
            manifest = json.loads(archive.read("plugin.json").decode("utf-8"))
    except zipfile.BadZipFile:
        raise ValueError("不是有效的 ZIP/.codaplugin")
    if not isinstance(manifest, dict) or not manifest.get("id") or not manifest.get("version"):
        raise ValueError("plugin.json 缺少 id 或 version")
    return manifest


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


def parse_index(data):
    """解析插件源索引，返回 [{'id','version','url','sha256','name'}]。

    兼容两种写法：{"plugins": [...]} 和直接就是 [...]。
    """
    payload = json.loads(data.decode("utf-8"))
    entries = payload.get("plugins") if isinstance(payload, dict) else payload
    if not isinstance(entries, list):
        raise ValueError("索引里找不到 plugins 列表")
    parsed = []
    for entry in entries:
        if not isinstance(entry, dict):
            continue
        pid = str(entry.get("id") or "").strip()
        version = str(entry.get("version") or "").strip()
        url = str(entry.get("url") or "").strip()
        if not pid or not version or not url:
            continue
        parsed.append({
            "id": pid,
            "version": version,
            "url": url,
            "sha256": (entry.get("sha256") or "").strip().lower() or None,
            "name": str(entry.get("name") or pid),
        })
    if not parsed:
        raise ValueError("索引里没有可用的插件条目")
    return parsed


# ---------------- 来源记录 ----------------

def load_sources():
    remote = cf_kv.get_json("state:sources")
    if isinstance(remote, dict) and isinstance(remote.get("plugins"), dict):
        return remote["plugins"]
    try:
        with open(SOURCES_PATH, encoding="utf-8") as handle:
            payload = json.load(handle)
        if isinstance(payload, dict) and isinstance(payload.get("plugins"), dict):
            return payload["plugins"]
    except (OSError, ValueError):
        pass
    return {}


def save_sources(sources):
    os.makedirs(os.path.dirname(SOURCES_PATH), exist_ok=True)
    payload = {"plugins": dict(sorted(sources.items()))}
    with open(SOURCES_PATH, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=2)
        handle.write("\n")
    cf_kv.put("state:sources", payload)


# ---------------- 同步主体 ----------------

def sync_index(url, check_only=False):
    """拉一个插件源索引并按需更新本地包，返回 [(动作, 说明)]。"""
    url = str(url).strip()
    results = []
    try:
        entries = parse_index(fetch(url, MAX_INDEX_BYTES))
    except Exception as error:
        return [("失败", f"读取 {url} 失败：{error}" if "：" not in str(error) else f"读取源失败：{error}")]

    local = local_plugin_paths()

    for entry in entries:
        pid, offered = entry["id"], entry["version"]
        if pid in local:
            target, installed = local[pid]
        else:
            target, installed = os.path.join(PLUGINS_DIR, f"{pid}.codaplugin"), None

        if installed and version_tuple(offered) <= version_tuple(installed):
            register_source(pid, url, "index", offered, check_only=check_only)
            results.append(("跳过", f"{pid} 已在 {installed}，源为 {offered}"))
            continue

        try:
            data = fetch(entry["url"], MAX_PACKAGE_BYTES)
        except Exception as error:
            results.append(("失败", f"{pid} {offered} 下载失败：{error}"))
            continue

        digest = sha256_of(data)
        if entry["sha256"] and digest != entry["sha256"]:
            results.append(("失败", f"{pid} {offered} 的 SHA256 与索引声明不符（得到 {digest[:12]}…）"))
            continue
        try:
            manifest = read_manifest(data)
        except ValueError as error:
            results.append(("失败", f"{pid} {offered} 不是有效的插件包：{error}"))
            continue
        if str(manifest["id"]) != pid:
            results.append(("失败", f"{pid} {offered} 的包内 id 是 {manifest['id']}，与索引不一致"))
            continue
        packed = str(manifest["version"])
        if version_tuple(packed) < version_tuple(offered):
            results.append(("失败", f"{pid} 索引写 {offered}，包内只有 {packed}，拒绝写入"))
            continue

        results.append(("更新", f"{pid}：{installed or '（新插件）'} -> {packed}"))
        if check_only:
            continue

        os.makedirs(PLUGINS_DIR, exist_ok=True)
        with open(target, "wb") as handle:
            handle.write(data)
        local[pid] = (target, packed)
        register_source(pid, url, "index", packed, check_only=check_only)

    return results


def register_source(pid, url, kind, version, check_only=False):
    """把「这个插件的更新来自这个地址」记进 state/sources.json。

    kind 取 "index"（插件源索引）或 "package"（.codaplugin 直链）。
    只有内容真的变了才写盘，避免每 6 小时跑一次都改文件。
    """
    if check_only:
        return
    sources = load_sources()
    record = {
        kind: url,
        "version": version,
        "updated": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }
    current = sources.get(pid) or {}
    if current.get(kind) == url and current.get("version") == version:
        return
    sources[pid] = record
    save_sources(sources)


def sync_package(url, check_only=False):
    """直接给一个 .codaplugin 直链：下来看包内 id/version，比版本再落盘。

    不论是新版还是同版本，只要这个地址确实指向一个合法包，就把它记成更新来源，
    之后 sync_upstream.py 每 6 小时顺着这个地址再看一次（发布方原地换包就能收到）。
    """
    url = str(url).strip()
    try:
        data = fetch(url, MAX_PACKAGE_BYTES)
    except Exception as error:
        return [("失败", f"下载 {url} 失败：{error}")]
    try:
        manifest = read_manifest(data)
    except ValueError as error:
        return [("失败", f"{url} 不是有效的插件包：{error}")]

    pid = str(manifest["id"])
    packed = str(manifest["version"])
    local = local_plugin_paths()
    if pid in local:
        target, installed = local[pid]
    else:
        target, installed = os.path.join(PLUGINS_DIR, f"{pid}.codaplugin"), None

    register_source(pid, url, "package", packed, check_only=check_only)

    if installed and version_tuple(packed) <= version_tuple(installed):
        note = "同版本不同内容，跳过" if sha256_of(data) != sha256_of(open(target, "rb").read()) else "同版本同内容"
        return [("跳过", f"{pid} 已在 {installed}，链接包为 {packed}（{note}），已登记来源")]

    if check_only:
        return [("更新", f"{pid}：{installed or '（新插件）'} -> {packed}")]

    os.makedirs(PLUGINS_DIR, exist_ok=True)
    with open(target, "wb") as handle:
        handle.write(data)
    return [("更新", f"{pid}：{installed or '（新插件）'} -> {packed}")]


def check_tracked(check_only=False):
    """按 state/sources.json 记录的来源逐个核对，返回 [(动作, 说明)]。"""
    results = []
    seen_urls = set()
    for pid, info in load_sources().items():
        info = info or {}
        url = info.get("index") or info.get("package")
        if not url or url in seen_urls:
            continue
        seen_urls.add(url)
        if info.get("package") and not info.get("index"):
            results.extend(sync_package(url, check_only=check_only))
        else:
            results.extend(sync_index(url, check_only=check_only))
    return results


# ---------------- 命令行 ----------------

def selftest():
    assert version_tuple("1.2.10") > version_tuple("1.2.9")
    assert version_tuple("1.2") == version_tuple("1.2.0")
    assert host_allowed("https://raw.githubusercontent.com/a/b/main/index.json")
    assert not host_allowed("http://127.0.0.1/index.json")
    assert not host_allowed("file:///etc/passwd")
    sample = json.dumps({"name": "x", "plugins": [
        {"id": "bilibili", "version": "1.2.1", "url": "https://raw.githubusercontent.com/a/b/v1.2.1/b.codaplugin",
         "sha256": "ABC"}]}).encode("utf-8")
    entries = parse_index(sample)
    assert entries[0]["id"] == "bilibili" and entries[0]["sha256"] == "abc"
    flat = json.dumps([{"id": "p", "version": "1.0", "url": "https://cdn.jsdelivr.net/x.codaplugin"}]).encode()
    assert parse_index(flat)[0]["id"] == "p"
    try:
        parse_index(b'{"name":"empty","plugins":[]}')
    except ValueError:
        pass
    else:
        raise AssertionError("空索引应当被拒绝")
    local = local_plugin_paths()
    print(f"[自检通过] 已记录来源 {len(load_sources())} 个，本地插件 {len(local)} 个")
    return 0


def main():
    args = [a for a in sys.argv[1:]]
    if "--selftest" in args:
        return selftest()
    check_only = "--check" in args
    if "--tracked" in args:
        results = check_tracked(check_only=check_only)
        if not results:
            print("[跳过] state/sources.json 里还没有记录任何来源")
            return 0
    else:
        urls = [a for a in args if not a.startswith("--")]
        if not urls:
            print(__doc__.strip())
            return 2
        results = []
        for url in urls:
            path = url.split("?")[0].split("#")[0].lower()
            if path.endswith(".codaplugin"):
                results.extend(sync_package(url, check_only=check_only))
            else:
                results.extend(sync_index(url, check_only=check_only))
    for action, detail in results:
        print(f"[{action}] {detail}")
    print(f"完成：{sum(1 for a, _ in results if a == '更新')} 个插件{'待' if check_only else '已'}更新")
    return 0


if __name__ == "__main__":
    sys.exit(main())
