#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
换内置音源 —— 把 LX_BUNDLE 里某一档的脚本换成新的，然后自动打包

    python3 tools/am_swap.py --id shiguang --file ~/新拾光.js            # 换脚本 + 升 patch + 打包 + 自检
    python3 tools/am_swap.py --id shiguang --file ~/新拾光.js --bump none # 只换，不升版本
    python3 tools/am_swap.py --id shiguang --file ~/新拾光.js --dry-run   # 只比，不写

为什么要有这个：换一档音源过去是手工把 1 MB 的 index.js 里那一段转义字符串整段替换掉，
一不小心就漏个引号或者转义坏了。这里用 JSON 转义规则生成字符串（跟 JS 字面量等价），
替换前后都能验：`--dry-run` 会告诉你字节省了多少、语法能不能过。

换完记得看 `reports/` 里那份体检报告确认这档确实更值得，再真机验一遍再推。
"""
import argparse
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INDEX_JS = os.path.join(ROOT, "src", "applemusic", "index.js")


def die(msg):
    print("✗ " + msg)
    sys.exit(1)


def entry_re(pid):
    return re.compile(
        r'(\{\s*id:\s*"' + re.escape(pid) + r'",\s*label:\s*"([^"]*)",\s*src:\s*")((?:[^"\\]|\\.)*)("\s*\})'
    )


def main():
    parser = argparse.ArgumentParser(description="换 AM 插件内置音源的某一档")
    parser.add_argument("--id", required=True, help="LX_BUNDLE 里的 id，例如 shiguang / xinghai")
    parser.add_argument("--file", required=True, help="新的音源 .js 路径")
    parser.add_argument("--label", help="顺便改显示名（默认不动）")
    parser.add_argument("--bump", choices=["patch", "minor", "none"], default="patch",
                        help="换完升不升版本（默认 patch）")
    parser.add_argument("--dry-run", action="store_true", help="只算不写")
    parser.add_argument("--skip-verify", action="store_true",
                        help="跳过「src 与线上包一致」的检查（你正在改代码、还没打包时用）")
    args = parser.parse_args()

    # 换音源必须换在「最新版源码」上：src/ 是唯一真源，但它跟线上的包必须对得上。
    # 万一是先出了新版（比如从 CDN 拉了新包直接覆盖 plugins/）却没同步 src，
    # 这里就会拦住，免得在旧代码上改完一打包把新功能覆盖回去。
    if not args.skip_verify:
        verify = subprocess.run([sys.executable, os.path.join(ROOT, "tools", "am_pack.py"), "--verify"],
                                cwd=ROOT, capture_output=True, text=True)
        if verify.returncode != 0:
            print(verify.stdout.strip() or verify.stderr.strip())
            die("src/applemusic/ 跟仓库里那个成品包对不上 —— 可能先出了新版没同步源码。\n"
                "  先对齐（把包解开覆盖 src/applemusic/，或重新打包）再来换音源；\n"
                "  确实要在改动中的源码上换，加 --skip-verify。")
        print("基准：src/applemusic/ 与线上包一致 ✓")

    if not os.path.exists(args.file):
        die("找不到新脚本：" + args.file)
    new_js = open(args.file, encoding="utf-8").read()
    if len(new_js) < 500:
        die("新脚本只有 %d 字节，不像一份音源" % len(new_js))

    text = open(INDEX_JS, encoding="utf-8").read()
    found = list(entry_re(args.id).finditer(text))
    if len(found) != 1:
        die("LX_BUNDLE 里找到 %d 处 id=%s（应该正好 1 处；新加一档请手动加）" % (len(found), args.id))
    match = found[0]
    old_label = match.group(2)
    old_src = json.loads('"' + match.group(3) + '"')
    label = args.label or old_label

    print("目标：%s（%s）" % (args.id, old_label))
    print("  旧脚本 %d 字节，新脚本 %d 字节" % (len(old_src), len(new_js)))
    same = old_src == new_js
    if same and not args.label:
        print("  内容完全一致 —— 什么都不用换")
        if not args.dry_run:
            return

    # 用 JSON 的转义规则生成 JS 字符串字面量的内容（去掉首尾引号）：\n、\"、\\ 都一样
    escaped = json.dumps(new_js, ensure_ascii=False)[1:-1]
    head = match.group(1)                       # { id: "x", label: "旧名", src: "
    if args.label:
        head = head.replace('label: "%s"' % old_label, 'label: "%s"' % label, 1)
    new_block = head + escaped + match.group(4)  # 4 是收尾的 " }
    updated = text[:match.start()] + new_block + text[match.end():]

    if args.dry_run:
        print("  替换后 index.js %d -> %d 字节" % (len(text), len(updated)))
        print("（--dry-run，没写任何文件）")
        return

    open(INDEX_JS, "w", encoding="utf-8").write(updated)
    print("  已写回 src/applemusic/index.js")

    check = subprocess.run(["node", os.path.join(ROOT, "tools", "am_check.js")], cwd=ROOT)
    if check.returncode != 0:
        die("换完之后结构自检没过，先别打包（改动已落盘，看清楚再决定留还是回滚）")

    if args.bump == "none":
        print("  没升版本 —— 记得至少跑一次 python3 tools/am_pack.py 重打包，不然线上还是旧内容")
        return
    subprocess.run([sys.executable, os.path.join(ROOT, "tools", "am_pack.py"), "--bump", args.bump], cwd=ROOT, check=True)


if __name__ == "__main__":
    main()
