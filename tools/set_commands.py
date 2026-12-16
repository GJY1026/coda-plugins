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
# 群友只留四件事：源、清单、装法、说明。后台运维指令只在私聊出现。
GROUP_COMMANDS = [
    {"command": "source", "description": "插件源地址（只回你一人）"},
    {"command": "plugins", "description": "所有插件和版本"},
    {"command": "install", "description": "文件使用说明"},
    {"command": "help", "description": "再看一遍面板"},
]

PRIVATE_COMMANDS = [
    # 这条菜单 3646 个群友都能看到，所以只放他们真用得上的四件事；
    # 后台那几条标注「管理员」，点了也不给非管理员数据。
    {"command": "start", "description": "打开面板（按钮都在这里）"},
    {"command": "source", "description": "插件源地址"},
    {"command": "plugins", "description": "插件清单和版本"},
    {"command": "install", "description": "文件后缀名对照"},
    {"command": "log", "description": "同步日志（管理员）"},
    {"command": "stats", "description": "问答统计（管理员）"},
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
        for scope, items in (
            ("私聊", api("getMyCommands")),
            ("群内", api("getMyCommands", scope=json.dumps({"type": "all_group_chats"}))),
        ):
            print(f"[{scope}]")
            for item in items:
                flag = " (仅自己可见)" if item.get("is_ephemeral") else ""
                print(f"/{item['command']}  {item['description']}{flag}")
        return 0

    # 私聊：后台全套
    api("setMyCommands", commands=json.dumps(PRIVATE_COMMANDS, ensure_ascii=False))

    # 群内：只有群友真正用得上的四条，全部 ephemeral（点了只有他本人看得到）
    group_commands = [dict(item, is_ephemeral=True) for item in GROUP_COMMANDS]
    api(
        "setMyCommands",
        commands=json.dumps(group_commands, ensure_ascii=False),
        scope=json.dumps({"type": "all_group_chats"}),
    )

    print(f"[完成] 私聊 {len(PRIVATE_COMMANDS)} 条；群内 {len(group_commands)} 条（ephemeral）")
    for item in api("getMyCommands", scope=json.dumps({"type": "all_group_chats"})):
        print(f"/{item['command']}  {item['description']}{'  ← 仅自己可见' if item.get('is_ephemeral') else ''}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
