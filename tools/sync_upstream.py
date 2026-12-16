#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
上游插件自动同步

作用：对少数「插件自带 updateURL 自更新」的第三方插件，定期检查上游是否有新版，
      有则下载、校验 SHA256、覆盖 plugins/ 下的包文件，再由 build_index.py 重建清单。

用法：
    python3 tools/sync_upstream.py          # 检查并同步
    python3 tools/sync_upstream.py --check  # 只检查，不写文件（退出码 0 始终表示成功）

约定：每个插件只需在 UPSTREAMS 里加一行。上游给的是它自己的 update.json，
      形如 {"version": "1.2.9", "url": "...codaplugin", "sha256": "..."}。
"""
import hashlib
import json
import os
import sys
import time
import urllib.request
import zipfile

TOOLS_DIR = os.path.dirname(os.path.abspath(__file__))
if TOOLS_DIR not in sys.path:
    sys.path.insert(0, TOOLS_DIR)
import notify  # noqa: E402  运行日志推送到私聊
import source_sync  # noqa: E402  群里收过的插件源索引，靠它定期跟着核更新

# ============ 可按需增删的上游表 ============
# 键：本仓库 plugins/ 下的文件名；值：上游 update.json 地址
# 说明：群里发过 index.json 链接的插件不用填这里，source_sync 会把来源记进
#       state/sources.json，下面的第二次循环会自动跟着核。
UPSTREAMS = {
    "youtube-music.codaplugin": "https://raw.githubusercontent.com/FeoEarth/Codaplugin_YTMusic/main/update.json",
}
# ==========================================

TOOLS_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(TOOLS_DIR)
PLUGINS_DIR = os.path.join(ROOT_DIR, "plugins")

TIMEOUT = 60


def version_tuple(text):
    """'1.2.10' -> (1, 2, 10)；非数字段按 0 处理，长度不足补 0。"""
    parts = []
    for chunk in str(text).strip().split("."):
        digits = "".join(ch for ch in chunk if ch.isdigit())
        parts.append(int(digits) if digits else 0)
    while len(parts) < 3:
        parts.append(0)
    return tuple(parts)


def local_version(path):
    """读包内 plugin.json 的 version；文件不存在或损坏返回 None。"""
    if not os.path.exists(path):
        return None
    try:
        with zipfile.ZipFile(path, "r") as archive:
            if "plugin.json" not in archive.namelist():
                return None
            return json.loads(archive.read("plugin.json").decode("utf-8")).get("version")
    except (zipfile.BadZipFile, ValueError, KeyError):
        return None


def fetch(url):
    request = urllib.request.Request(url, headers={"Cache-Control": "no-cache", "User-Agent": "coda-plugins-sync"})
    with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
        return response.read()


def sha256_of(data):
    return hashlib.sha256(data).hexdigest()


def main():
    check_only = "--check" in sys.argv
    changed = []
    failed = False
    results = []

    for filename, update_url in UPSTREAMS.items():
        target = os.path.join(PLUGINS_DIR, filename)
        installed = local_version(target)
        try:
            offer = json.loads(fetch(update_url).decode("utf-8"))
        except Exception as error:  # 网络或格式问题不影响其它插件
            print(f"[跳过] {filename}：读取上游 update.json 失败（{error}）")
            results.append(("失败", f"{filename}：读取上游 update.json 失败"))
            failed = True
            continue

        offered = offer.get("version")
        package_url = offer.get("url")
        expected = offer.get("sha256")
        if not offered or not package_url:
            print(f"[跳过] {filename}：上游 update.json 缺少 version/url")
            results.append(("失败", f"{filename}：上游 update.json 缺少 version/url"))
            failed = True
            continue

        if installed and version_tuple(offered) <= version_tuple(installed):
            print(f"[最新] {filename}：本地 {installed}，上游 {offered}")
            results.append(("最新", f"{filename} 已是最新 {installed}"))
            continue

        try:
            data = fetch(package_url)
        except Exception as error:
            print(f"[失败] {filename}：下载 {offered} 失败（{error}）")
            results.append(("失败", f"{filename}：下载 {offered} 失败"))
            failed = True
            continue

        digest = sha256_of(data)
        if expected and digest != expected:
            print(f"[拒绝] {filename}：{offered} 的 SHA256 与上游声明不符（得到 {digest}）")
            results.append(("拒绝", f"{filename}：{offered} 校验不通过，未写入"))
            failed = True
            continue

        # 落盘前先确认这确实是一个含 plugin.json 的插件包，避免写入半个文件
        temp_path = target + ".download"
        with open(temp_path, "wb") as handle:
            handle.write(data)
        if not local_version(temp_path):
            os.remove(temp_path)
            print(f"[拒绝] {filename}：{offered} 不是有效的插件包")
            results.append(("拒绝", f"{filename}：{offered} 不是有效插件包，未写入"))
            failed = True
            continue

        print(f"[更新] {filename}：{installed or '未安装'} -> {offered}（{len(data)} B，sha256 {digest[:12]}…）")
        results.append(("更新", f"{filename}：{installed or '新安装'} -> {offered}"))
        if check_only:
            os.remove(temp_path)
        else:
            os.replace(temp_path, target)
        changed.append(filename)

    # 第二段：群里收过的插件源（state/sources.json 里记的 index.json 地址），顺着核一遍
    tracked = source_sync.check_tracked(check_only=check_only)
    for action, detail in tracked:
        print(f"[来源·{action}] {detail}")
        results.append((action, detail))
        if action == "失败":
            failed = True
        elif action == "更新":
            changed.append(detail)

    if changed and not check_only:
        print("[提示] 请运行 python3 tools/build_index.py 重建 index.json")
    if failed:
        print("[注意] 有上游未处理成功，见上方日志")
    print(f"完成：{len(changed)} 个插件待更新")

    # 每 6 小时一次的巡检只在本轮有更新/报错时推送；UTC 0 点那轮再补一条每日心跳
    tracked = len(source_sync.load_sources().get("plugins", {})) + len(UPSTREAMS)
    notify.write_run("sync", results, tracked=tracked, changed=bool(changed) and not check_only,
                     daily=(time.gmtime().tm_hour == 0 and not check_only))
    return 0


if __name__ == "__main__":
    sys.exit(main())
