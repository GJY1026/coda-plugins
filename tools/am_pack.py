#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
AM 插件打包器 —— 从 src/applemusic/ 出成品包，顺手把清单写齐

以前这一步是手工敲 zip / shasum / 改 updates/*.json，容易漏一处（版本号对不上、
sha256 没同步、index.json 忘了重建）。现在一条命令：

    python3 tools/am_pack.py --bump patch      # 3.4.3 -> 3.4.4，改源码版本号后打包
    python3 tools/am_pack.py                   # 版本不动，只重打（改完代码但没升版）
    python3 tools/am_pack.py --verify          # 只检查，不写任何文件（CI 用这个）

它做这些事：
  1. 校验版本号：三段式、每段一位数字（禁止 3.4.10；3.4.9 之后是 3.5.0）；
  2. src/applemusic/plugin.json 与 index.js 里的 PLUGIN_VERSION 必须一致；
  3. temp 目录里 zip -X 出包，算 sha256，覆盖 plugins/applemusic.codaplugin；
  4. 重写 updates/applemusic.json（version / url / sha256）；
  5. 跑 tools/build_index.py 重建 index.json；
  6. --verify 模式下反向核对：src 与成品包逐文件一致、updates / index.json 里的版本与 sha 都对得上。
"""
import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import time
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "src", "applemusic")
PKG = os.path.join(ROOT, "plugins", "applemusic.codaplugin")
UPDATES = os.path.join(ROOT, "updates", "applemusic.json")
INDEX = os.path.join(ROOT, "index.json")
URL = "https://raw.githubusercontent.com/GJY1026/coda-plugins/main/plugins/applemusic.codaplugin"
FILES = ["index.js", "plugin.json", "README.md"]
FIXED_MTIME = 946684800        # 2000-01-01 00:00:00 UTC：zip 会把文件时间写进包头，
                               # 不固定的话「同样的源码换台机器打出来的包 sha256 不一样」
LOCAL_FIXED_MTIME = time.mktime((2000, 1, 1, 0, 0, 0, 0, 0, -1))
                               # 同上，但按本机时区反推：zip 存的是本地时间，直接用
                               # FIXED_MTIME 在 UTC+8 机器上会写成 08:00，跨时区 sha 就不一致
VERSION_RE = re.compile(r"^\d\.\d\.\d$")          # 每段一位，跟 App 的版本比较规则一致


def die(msg):
    print("✗ " + msg)
    sys.exit(1)


def sha256_of(path):
    with open(path, "rb") as handle:
        return hashlib.sha256(handle.read()).hexdigest()


def read_src():
    manifest = json.load(open(os.path.join(SRC, "plugin.json"), encoding="utf-8"))
    js = open(os.path.join(SRC, "index.js"), encoding="utf-8").read()
    found = re.search(r"var PLUGIN_VERSION\s*=\s*'([^']+)'", js)
    return manifest, js, (found.group(1) if found else None)


def check_version(manifest, js_version):
    version = str(manifest.get("version") or "")
    if not VERSION_RE.match(version):
        die("版本号 %r 不合规：必须三段式、每段一位数字（例：3.4.4，不许 3.4.10）" % version)
    if js_version != version:
        die("plugin.json 是 %s，index.js 里 PLUGIN_VERSION 是 %s —— 两处必须一致（单引号那份）"
            % (version, js_version))
    for name in FILES:
        if not os.path.exists(os.path.join(SRC, name)):
            die("src/applemusic/ 少了 %s" % name)
    return version


def bump(version, part):
    major, minor, patch = (int(x) for x in version.split("."))
    if part == "major":
        major, minor, patch = major + 1, 0, 0
    elif part == "minor":
        minor, patch = minor + 1, 0
        if minor > 9:                     # 同理，minor 到 10 就进位到 major
            major, minor = major + 1, 0
    elif part == "patch":
        patch += 1
        if patch > 9:                     # 禁止两位，进位
            minor, patch = minor + 1, 0
        if minor > 9:
            major, minor = major + 1, 0
    if major > 9:
        die("major 位要超过一位了（%d.x.x）；版本号规则是每段一位，这种时候得商量一下怎么接着排" % (major + 1))
    return "%d.%d.%d" % (major, minor, patch)


def apply_bump(version, new_version):
    pj = os.path.join(SRC, "plugin.json")
    text = open(pj, encoding="utf-8").read()
    text = re.sub(r'("version"\s*:\s*")' + re.escape(version) + r'"', r"\g<1>" + new_version + '"', text, count=1)
    open(pj, "w", encoding="utf-8").write(text)
    js_path = os.path.join(SRC, "index.js")
    js = open(js_path, encoding="utf-8").read()
    js = js.replace("var PLUGIN_VERSION = '%s';" % version, "var PLUGIN_VERSION = '%s';" % new_version, 1)
    open(js_path, "w", encoding="utf-8").write(js)


def build():
    tmp = tempfile.mkdtemp(prefix="am-pack-")
    try:
        for name in FILES:
            dst = os.path.join(tmp, name)
            shutil.copyfile(os.path.join(SRC, name), dst)
            os.utime(dst, (LOCAL_FIXED_MTIME, LOCAL_FIXED_MTIME))
        out = os.path.join(tmp, "applemusic.codaplugin")
        env = dict(os.environ); env["TZ"] = "UTC"      # 双保险：包内时间与进程时区都固定
        subprocess.run(["zip", "-q", "-X", out] + FILES, cwd=tmp, check=True, env=env)
        return open(out, "rb").read()
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def write_updates(version, digest):
    payload = {"version": version, "url": URL, "sha256": digest}
    with open(UPDATES, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=2)
        handle.write("\n")


def verify():
    manifest, js, js_version = read_src()
    version = check_version(manifest, js_version)
    if not os.path.exists(PKG):
        die("plugins/applemusic.codaplugin 不存在，先跑一次不带 --verify 的打包")
    digest = sha256_of(PKG)
    updates = json.load(open(UPDATES, encoding="utf-8"))
    if updates.get("version") != version:
        die("updates/applemusic.json 写的是 %s，src 是 %s" % (updates.get("version"), version))
    if updates.get("sha256") != digest:
        die("updates/applemusic.json 的 sha256 跟成品包不一致（%s vs %s）" % (updates.get("sha256")[:12], digest[:12]))
    index = json.load(open(INDEX, encoding="utf-8"))
    items = index.get("plugins", index)
    entry = next((p for p in items if p.get("id") == "applemusic"), None)
    if not entry:
        die("index.json 里没有 applemusic")
    if entry.get("version") != version or entry.get("sha256") != digest:
        die("index.json 里的版本/sha 跟成品包不一致（%s / %s）" % (entry.get("version"), str(entry.get("sha256"))[:12]))
    # src 与包内每个文件必须逐字节一致，否则说明有人改了源码没重新打包
    for name in FILES:
        packed = subprocess.run(["unzip", "-p", PKG, name], capture_output=True, check=True).stdout
        if hashlib.sha256(packed).hexdigest() != sha256_of(os.path.join(SRC, name)):
            die("成品包里的 %s 跟 src/applemusic/%s 不一致 —— 改了源码没重新打包？" % (name, name))
    print("✓ 校验通过：%s  %s  %d B  %s" % (manifest.get("id"), version, os.path.getsize(PKG), digest))


def main():
    parser = argparse.ArgumentParser(description="AM 插件打包 / 校验")
    parser.add_argument("--bump", choices=["patch", "minor", "major"], help="升版本（改源码两处版本号）")
    parser.add_argument("--verify", action="store_true", help="只校验不写文件")
    parser.add_argument("--dry-run", action="store_true", help="算但不落盘")
    args = parser.parse_args()

    if args.verify:
        verify()
        return

    manifest, _js, js_version = read_src()
    version = check_version(manifest, js_version)
    if args.bump:
        new_version = bump(version, args.bump)
        apply_bump(version, new_version)
        print("版本：%s -> %s" % (version, new_version))
        version = new_version
        manifest, _js, js_version = read_src()
        check_version(manifest, js_version)

    data = build()
    digest = hashlib.sha256(data).hexdigest()
    print("打包完成：%s  %d B  sha256 %s" % (version, len(data), digest))
    if args.dry_run:
        print("（--dry-run，没写任何文件）")
        return
    with open(PKG, "wb") as handle:
        handle.write(data)
    write_updates(version, digest)
    subprocess.run([sys.executable, os.path.join(ROOT, "tools", "build_index.py")], cwd=ROOT, check=True)
    verify()


if __name__ == "__main__":
    main()
