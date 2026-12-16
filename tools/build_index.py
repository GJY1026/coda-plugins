#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Coda 插件源构建脚本
作用：扫描 plugins/ 目录下所有 .codaplugin，自动提取插件信息、计算 SHA256，
      生成 GitHub 原始直链版的 index.json（不经 CDN）。
用法：python3 build_index.py
"""
import os
import sys
import json
import zipfile
import hashlib
from urllib.parse import quote

# ============ 可按需修改的配置 ============
OWNER = "GJY1026"          # GitHub 用户名
REPO = "coda-plugins"      # 仓库名
BRANCH = "main"            # 分支名
SOURCE_NAME = "锅小洋的coda插件源"  # 插件源显示名称
PLUGIN_DIR_NAME = "plugins"   # 插件存放目录名
# =========================================

# 脚本所在目录：tools/，仓库根目录是其上一级
TOOLS_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(TOOLS_DIR)
PLUGINS_DIR = os.path.join(ROOT_DIR, PLUGIN_DIR_NAME)
INDEX_PATH = os.path.join(ROOT_DIR, "index.json")


def local_text(value):
    """name/description 可能是 {zh-Hans, en} 字典，也可能是纯字符串。
    优先取简体中文，其次英文，最后兜底转字符串。"""
    if isinstance(value, dict):
        return value.get("zh-Hans") or value.get("en") or next(iter(value.values()), "")
    return value if value is not None else ""


def sha256_of_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def read_plugin_meta(path):
    """从 .codaplugin（本质是 ZIP）中读取 plugin.json。"""
    with zipfile.ZipFile(path, "r") as z:
        if "plugin.json" not in z.namelist():
            raise ValueError("包内缺少 plugin.json")
        with z.open("plugin.json") as fp:
            return json.loads(fp.read().decode("utf-8"))


def package_url(file_name):
    rel = f"{PLUGIN_DIR_NAME}/{file_name}"
    # quote 保留 /，对中文、空格等做编码
    encoded = quote(rel, safe="/")
    return f"https://raw.githubusercontent.com/{OWNER}/{REPO}/{BRANCH}/{encoded}"


RAW_BASE = f"https://raw.githubusercontent.com/{OWNER}/{REPO}/{BRANCH}/"


def update_feed_path(meta):
    """插件把 updateURL 指向本仓库时，顺带维护那份更新描述文件。

    这样插件自己就能在 App 里提示更新（宿主会读 updateURL 的
    {version, url, sha256}），而且版本号永远和实际包一致，不用手动改。
    指向外部仓库的 updateURL 一律不动。
    """
    address = meta.get("updateURL")
    if not isinstance(address, str) or not address.startswith(RAW_BASE):
        return None
    rel = address[len(RAW_BASE):].split("?")[0].split("#")[0].strip("/")
    parts = rel.split("/")
    if not rel.endswith(".json") or any(part in ("", "..") for part in parts):
        return None
    return rel


def write_update_feed(rel_path, entry):
    path = os.path.join(ROOT_DIR, *rel_path.split("/"))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    feed = {"version": entry["version"], "url": entry["url"], "sha256": entry["sha256"]}
    with open(path, "w", encoding="utf-8") as f:
        json.dump(feed, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print(f"[更新源] {entry['name']}（{entry['id']}）{entry['version']} -> {rel_path}")


def main():
    if not os.path.isdir(PLUGINS_DIR):
        print(f"[错误] 找不到插件目录：{PLUGINS_DIR}")
        sys.exit(1)

    files = sorted(
        f for f in os.listdir(PLUGINS_DIR)
        if f.lower().endswith(".codaplugin") and os.path.isfile(os.path.join(PLUGINS_DIR, f))
    )
    if not files:
        print("[错误] plugins/ 目录下没有任何 .codaplugin 文件")
        sys.exit(1)

    entries = []
    feeds = []
    for file_name in files:
        full = os.path.join(PLUGINS_DIR, file_name)
        try:
            meta = read_plugin_meta(full)
            pid = str(meta["id"])
            # 群友投的包不一定写了 name，缺了就让清单退化成 id，别整轮 KeyError 挂掉
            name = local_text(meta.get("name") or pid)
            version = str(meta["version"])
            # 渠道分类：plugin.json 可选声明 "channel": "test"；缺省为正式版。
            channel = str(meta.get("channel", "stable")).lower()
            if channel not in ("stable", "test"):
                channel = "stable"
            tag = "测试版" if channel == "test" else "正式版"
            entry = {
                "id": pid,
                "name": name,
                "version": version,
                "description": local_text(meta.get("description")),
                "author": str(meta.get("author", "")),
                "url": package_url(file_name),
                "sha256": sha256_of_file(full),
                "channel": channel,
                "tag": tag,
            }
            entries.append(entry)
            feed_path = update_feed_path(meta)
            if feed_path:
                feeds.append((feed_path, entry))
            print(f"[OK] {name}（{pid}）{version} [{tag}]  <- {file_name}")
        except Exception as e:
            print(f"[失败] 处理 {file_name} 时出错：{e}")
            sys.exit(1)

    # 正式版在前、测试版在后；同渠道内按 id 排序，保证清单顺序稳定。
    entries.sort(key=lambda e: (0 if e["channel"] == "stable" else 1, e["id"]))

    index = {"name": SOURCE_NAME, "plugins": entries}
    with open(INDEX_PATH, "w", encoding="utf-8") as f:
        json.dump(index, f, ensure_ascii=False, indent=2)
        f.write("\n")

    print(f"\n已生成 {len(entries)} 个插件的索引：{INDEX_PATH}")

    for rel_path, entry in feeds:
        write_update_feed(rel_path, entry)


if __name__ == "__main__":
    main()
