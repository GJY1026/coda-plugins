# src/ —— 插件源码

现在只有 `applemusic/` 一个：`index.js`（约 1 MB，全部逻辑）、`plugin.json`（清单）、`README.md`（插件内说明页）。

**`src/applemusic/` 是唯一真源，`plugins/applemusic.codaplugin` 只是它打出来的成品。**
改代码请改 `src/`，不要直接动成品包。

## 改一版的完整流程

```bash
# 1. 改 src/applemusic/index.js（版本号先不动）
# 2. 结构自检：版本一致 / 七档内置在 / 每个音源语法和 init 正常 / 链路 id 有效 / 关键能力没丢
node tools/am_check.js

# 3. 升版本并打包：改两处版本号（plugin.json + index.js 的 PLUGIN_VERSION），
#    出包、算 sha256、写 updates/applemusic.json、重建 index.json，最后自动再校验一遍
python3 tools/am_pack.py --bump patch

# 4. 成品在 plugins/applemusic.codaplugin，回执里有字节数和 sha256
```

版本号规矩：三段式、**每段一位数字**（3.4.9 之后是 3.5.0，不存在 3.4.10）。`am_pack.py` 会自动进位并拦住不合规的写法。

## 换某一档内置音源（体检说要换的时候）

```bash
# 换掉 LX_BUNDLE 里 id=shiguang 那一段脚本，自动跑结构自检 → 升 patch → 打包 → 校验
python3 tools/am_swap.py --id shiguang --file ~/新拾光音源.js

# 只想看看换了会怎样
python3 tools/am_swap.py --id shiguang --file ~/新拾光音源.js --dry-run
```

换的是那一段转义字符串，拼错了自检会炸；同一份内容重复换会识别成「完全一致」直接退出，不会白升版本。
如果这档换了名字（比如上游改名），加 `--label 新名字`（同时要改 `LX_LABEL` 与描述里的音源列表，这两处目前还是手工，`am_check.js` 会提醒 `LX_LABEL` 缺 id）。

## CI 会替你盯什么

| 工作流 | 触发 | 干什么 |
|---|---|---|
| `am-pack-check.yml` | 改动 `src/`、成品包、`updates/`、`index.json` 或两个工具脚本时 | 源码自检 + 成品包自检 + 三处（源码/包/清单）一致 + 重打一次必须字节一致 |
| `am-source-check.yml` | 每周一 10:00（北京时间）+ 手动 | 先跑一遍上面的自洽校验，再拿 `sources/audio/` 里最新的音源包做体检，值得换就开 issue |

成品包被手改过（字节对不上重打结果）会直接红 —— 这是故意的，成品必须能从源码复现。
