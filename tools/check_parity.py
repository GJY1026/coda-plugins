#!/usr/bin/env python3
"""原版与国区两份插件源码的一致性检查。

两份源码只允许三类差异：
  1. SESSION_SLOT（会话密文槽位不能共用）
  2. FORCE_STOREFRONT（国区强制 cn）
  3. 来源 id / 登录页标题（'applemusic' vs 'applemusic-cn'）

其余任何差异都会让两个插件的「原版体验」分叉，直接判失败。
（1.4.6 起国区专属的编辑货架函数也进了共用代码，靠 FORCE_STOREFRONT 判断是否走。）
"""
import io, json, re, sys

BASE = "/tmp/unp4/index.js"
CN = "/tmp/unpcn4/index.js"


def strip_cn_editorial(src):
    """删掉 cnEditorialPlaylists 整个函数块（按花括号配对，不靠行号）。"""
    key = "async function cnEditorialPlaylists()"
    i = src.find(key)
    if i < 0:
        return src
    # 回退到该函数前面的注释块开头
    start = src.rfind("\n\n", 0, i)
    start = start + 1 if start >= 0 else i
    j = src.index("{", i)
    depth = 0
    while j < len(src):
        if src[j] == "{":
            depth += 1
        elif src[j] == "}":
            depth -= 1
            if depth == 0:
                break
        j += 1
    end = j + 1
    while end < len(src) and src[end] in "\n ":
        end += 1
    return src[:start] + src[end:]


def normalize(src):
    src = re.sub(r"var SESSION_SLOT = '[^']*';", "var SESSION_SLOT = '<slot>';", src)
    src = re.sub(r"var FORCE_STOREFRONT = '[^']*';", "var FORCE_STOREFRONT = '<sf>';", src)
    src = re.sub(r"id: 'applemusic(-cn)?'", "id: '<id>'", src)
    src = re.sub(r"title: 'Apple Music (国区)?登录'", "title: '<login>'", src)
    src = strip_cn_editorial(src)   # 兼容 1.4.5 及更早的旧布局
    return "\n".join(line.rstrip() for line in src.splitlines() if line.strip())



def manifest_source_id(manifest_path):
    m = json.load(io.open(manifest_path, encoding="utf-8"))
    src = (m.get("sources") or [{}])[0]
    return str(m.get("id") or ""), str(src.get("id") or "")


def check_ids():
    """清单声明的来源 id 必须和代码注册的一致。

    宿主对不上就整插件不加载（1.5.9 之前的国区分身就是这样：代码注册 applemusic、
    清单只声明 applemusic-cn，设置页刷三条 "Source applemusic is not declared in plugin.json"）。
    """
    ok = True
    for root in ("/tmp/unp4", "/tmp/unpcn4"):
        pkg_id, src_id = manifest_source_id(root + "/plugin.json")
        code = io.open(root + "/index.js", encoding="utf-8").read()
        m = re.search(r"coda\.sources\.register\(\{\s*\n\s*id: '([^']+)'", code)
        if not m:
            # 1.7.0 起定义对象先赋给 __pluginDef 再注册，两种写法都要认
            m = re.search(r"var __pluginDef = \{\s*\n\s*id: '([^']+)'", code)
        reg_id = m.group(1) if m else ""
        if not src_id or reg_id != src_id or pkg_id != src_id:
            print("[FAIL] %s：清单 id=%s，声明来源 id=%s，代码注册 id=%s" % (root, pkg_id, src_id, reg_id))
            ok = False
        else:
            print("[OK] %s：清单 / 来源 / 代码注册 id 一致（%s）" % (root, src_id))
    return ok


def main():
    ids_ok = check_ids()
    a = normalize(io.open(BASE, encoding="utf-8").read())
    b = normalize(io.open(CN, encoding="utf-8").read())
    if a == b:
        print("[OK] 两份源码除白名单差异外完全一致（%d 行）" % len(a.splitlines()))
        return 0 if ids_ok else 1
    la, lb = a.splitlines(), b.splitlines()
    print("[FAIL] 两份源码出现非白名单差异：")
    shown = 0
    for i in range(max(len(la), len(lb))):
        x = la[i] if i < len(la) else "<缺行>"
        y = lb[i] if i < len(lb) else "<缺行>"
        if x != y:
            print("  第 %d 行\n    原版: %s\n    国区: %s" % (i + 1, x[:100], y[:100]))
            shown += 1
            if shown >= 10:
                print("  …")
                break
    return 1


if __name__ == "__main__":
    sys.exit(main())
