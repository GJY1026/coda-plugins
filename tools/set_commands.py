#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
设置机器人的指令菜单（聊天框旁边那个「/」列表）

跑一次就行，之后改文案再跑一次。需要环境变量 TG_BOT_TOKEN。

用法：
    python3 tools/set_commands.py
    python3 tools/set_commands.py --show   # 只看现在设了什么
"""
import json
import os
import sys
import urllib.parse
import urllib.request

# 顺序就是菜单里的顺序；description 要短，手机上一行才放得下
COMMANDS = [
    {"command": "menu", "description": "打开操作面板（所有功能都在上面）"},
    {"command": "status", "description": "现在什么状态：几个插件、在跟哪些来源"},
    {"command": "plugins", "description": "列出源里所有插件和版本"},
    {"command": "log", "description": "最近一轮收件发生了什么"},
    {"command": "source", "description": "插件源地址 + 全部插件清单"},
    {"command": "sync", "description": "立刻核对所有来源，有新版本马上收"},
    {"command": "help", "description": "使用说明"},
]


def api(method, **params):
    token = os.environ.get("TG_BOT_TOKEN", "").strip()
    if not token:
        raise RuntimeError("缺少 TG_BOT_TOKEN")
    url = f"https://api.telegram.org/bot{token}/{method}"
    data = urllib.parse.urlencode(params).encode("utf-8") if params else None
    request = urllib.request.Request(url, data=data)
    with urllib.request.urlopen(request, timeout=30) as response:
        payload = json.loads(response.read().decode("utf-8"))
    if not payload.get("ok"):
        raise RuntimeError(f"{method} 失败：{payload.get('description')}")
    return payload["result"]


def main():
    if "--show" in sys.argv:
        for item in api("getMyCommands"):
            print(f"/{item['command']}  {item['description']}")
        return 0
    api("setMyCommands", commands=json.dumps(COMMANDS, ensure_ascii=False))
    print(f"[完成] 已设置 {len(COMMANDS)} 条指令")
    for item in api("getMyCommands"):
        print(f"/{item['command']}  {item['description']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
