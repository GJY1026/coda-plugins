# Coda 个人插件源

为音乐 App **Coda** 提供的个人插件源，托管在 GitHub；同时提供 GitHub 直链与自建镜像两条入口，内容同源、最多滞后 5 分钟。
**只要不删除本仓库，插件源地址永久有效。**

## 插件源地址（在 App「添加插件源」中填写）

GitHub 直链（主）：

```
https://raw.githubusercontent.com/GJY1026/coda-plugins/main/index.json
```

自建镜像（备用，国内更顺畅）：

```
https://coda-plugins-bot.2849846457.workers.dev/index.json
```

当前包含：Apple Music、波点音乐、酷狗音乐、酷我音乐、网易云音乐、汽水音乐、QQ 音乐、Spotify、YouTube Music。

## 目录结构

```
coda-plugins/
├── index.json              # 插件源清单（由脚本自动生成，勿手动改）
├── plugins/                # 所有插件放这里（.codaplugin）
│   ├── applemusic.codaplugin
│   ├── bodian.codaplugin
│   ├── kugou.codaplugin
│   ├── kuwo.codaplugin
│   ├── netease.codaplugin
│   ├── qishui.codaplugin
│   ├── qq.codaplugin
│   ├── spotify.codaplugin
│   └── youtube-music.codaplugin
├── state/                  # 记忆：收到哪条消息、哪些来源要定期跟、日志发到哪个私聊
└── tools/
    ├── build_index.py      # 扫描插件、计算 SHA256、生成 index.json
    ├── tg_ingest.py        # 从群里收插件、收链接
    ├── source_sync.py      # 按来源核对并下载新版
    ├── sync_upstream.py    # 定时巡检上游
    ├── notify.py           # 把运行日志推到 Telegram 私聊
    └── 一键更新.command      # 双击即可完成全部更新
```

## 日常管理（无需懂代码）

### 新增 / 更新插件
1. 把新的（或更新版本的）`.codaplugin` 文件拖进 `plugins/` 文件夹，同名直接覆盖。
2. 双击运行 `tools/一键更新.command`。
3. 等待提示「更新完成」即可，脚本会自动生成清单并推送到 GitHub。

### 删除插件
1. 把 `plugins/` 里对应的 `.codaplugin` 移到废纸篓。
2. 双击 `一键更新.command`，清单会自动移除该插件。

### 运行日志（手机上就能看到）
机器人会在私聊里汇报它干了什么，不用去 GitHub 翻 Actions 日志：

- **收到新插件**：谁发的、哪个插件、从哪个版本升到哪个版本；
- **上游巡检**：发现新版并换包时会说；每天早上一轮「一切正常」的日报；
- **出问题**：偶尔挂一次不吵你，**连着失败到第 3 次**才推「运行失败」；修好之后补一条「这轮已经跑通了」。

绑定方式：私聊机器人 `@GuoXiaoYangCodaBot` 发一句 `/start`（或在聊天里点 `/start` 按钮）。
它会在下一次收件时记住这个会话，并存进 `state/notify.json`，只认第一个绑定的会话。

> 没有新动静的轮次不会发消息——平均每天 1～3 条，不会刷屏。

私聊里还能问它几句。现在是 **webhook 实时通道**（Cloudflare Worker），发完 1～2 秒就回；
webhook 万一掉线会自动退回「每 5 分钟轮询」兜底，不会漏消息。机器人也注册了指令菜单：
聊天框旁点 `/` 就能看到下面这几条，手机上一键发出。

| 指令 | 作用 |
| --- | --- |
| `/status` | 源里几个插件、在跟哪些来源、最近一轮什么时候跑的 |
| `/plugins` | 列出所有插件和当前版本 |
| `/log` | 最近一轮干了什么（收了哪个包、跳过了什么） |
| `/sync` | 立刻把所有跟的来源核一遍，有新版本马上收进来（不用等 6 小时定时） |
| `/help` | 使用说明 |
| `/menu` 或直接打「菜单」 | 发一张可点面板，里面每条指令点一下就等于发出去 |

> 群里只有「`.codaplugin` 文件」和「带插件链接的文字」才会触发收件，普通聊天不惊动流水线。
> 收件与巡检共用一把排队的锁（`concurrency`），连着来几个包也不会互相踩脚。

### 第三方插件自动跟随上游
YouTube Music 这类插件自带 `updateURL`（自更新），上游一放新版，设备就会自己提示更新。
如果希望本仓库也自动跟上：

1. 在 `tools/sync_upstream.py` 顶部的 `UPSTREAMS` 里加一行（包文件名 → 上游 `update.json` 地址）。
2. 其余交给 `.github/workflows/sync-upstream.yml`：每 6 小时检查一次，有新版本就下载、
   校验 SHA256、覆盖 `plugins/` 下的包、重建 `index.json` 并提交推送（也可在 Actions 页手动触发）。

> 同步只接受上游 `update.json` 里声明的版本与哈希，哈希对不上或包结构不完整会直接跳过，不会写入半成品。

> 手机端重新进入插件源即可看到最新内容；GitHub 直链推送后刷新即最新，自建镜像边缘缓存 5 分钟。

## 从 Telegram 群自动收插件

在群里发 `.codaplugin`，仓库自己比对版本、换包、重建清单并推送，不用手动下载再拖进 `plugins/`。

当前使用的机器人：[@GuoXiaoYangCodaBot](https://t.me/GuoXiaoYangCodaBot)（已加入 Coda Music 群，隐私模式已关闭）。

**一次性配置**

1. 找 @BotFather 建机器人，拿到 Token。
2. 把机器人拉进目标群；群设置里把它的 **Group Privacy 关掉**（BotFather → `/setprivacy` → Disable），否则它看不到群里的文件消息。
3. 仓库 Settings → Secrets and variables → Actions 里加：
   - `TG_BOT_TOKEN`：机器人 Token（必填）
   - `TG_CHAT_ID`：只接受这个群的消息，例如 `-1001234567890`（必填，防止别的群投稿）
   - `TG_ALLOWED_USERS`：可选，逗号分隔的发送者 user id，填了就只认这些人
   - `TG_ALLOW_NEW_IDS`：可选，设为 `1` 才允许引入仓库里还没有的插件 id
4. 之后 `.github/workflows/tg-ingest.yml` 每 10 分钟拉一次消息。

**收件规则（都会在 Actions 日志里写明原因）**

| 情况 | 处理 |
| --- | --- |
| 版本高于仓库里的 | 覆盖 `plugins/` 下的包，重建清单并推送 |
| 版本相同/更低 | 跳过，只在日志里记一笔（同版本不同内容会特别标注） |
| `plugin.json` 里的 id 不在本仓库 | 作为新插件收录（本仓库已开启 `TG_ALLOW_NEW_IDS=1`），落成 `plugins/<id>.codaplugin` |
| 发送者不在白名单 / 不是指定群 | 跳过 |
| 不是合法 ZIP、缺 `plugin.json`、超过 8 MB | 跳过 |

> ⚠️ 开了 `TG_ALLOW_NEW_IDS=1` 之后，群里任何人发的合法插件包都能以新 id 进源，内容不会被人工复核。
> 想收紧就把它改回白名单形式（`TG_ALLOW_NEW_IDS=id1,id2`）或删掉这个 Secret。

### 也可以只发一条链接

群里常见的另一种投稿是只贴地址，不传文件。两种地址都认：

| 链接形式 | 例子 | 处理方式 |
| --- | --- | --- |
| 插件源索引 | `.../main/index.json` | 读索引取 `id`/`version`/`url`/`sha256`，比版本 → 下载 → 校验 → 落盘，**并记住来源**定期跟更新 |
| 插件包直链 | `.../v1.2.1/bilibili.codaplugin` | 直接下载这个包，读包内 `plugin.json` 的 `id`/`version` 比版本 → 校验 → 落盘，**同样记住这条地址**定期回访 |

举例：

```
https://raw.githubusercontent.com/FeoEarth/Codaplugin_Bilibili/main/index.json
https://raw.githubusercontent.com/FeoEarth/Codaplugin_Bilibili/v1.2.1/bilibili.codaplugin
```

两条规则一样：只有版本比仓库里高才写，包内的 `id` 必须和索引一致，同一条链接只处理一次
（记在 `state/telegram.json` 里）。

**两种链接都会被登记成更新来源**（`state/sources.json`），`sync-upstream.yml` 每 6 小时回访一次：

- 索引来源读索引拿新版本；
- 包直链重新下这个地址，版本比仓库高就换包。所以对方「原地覆盖同一个文件」能自动跟上；
  但如果对方用的是 `v1.2.1/xxx.codaplugin` 这种带版本号的固定路径，永远拿到同一份，
  就只能靠他再发一条新地址。想稳定跟更新，让对方发索引链接最省事。
- 群里直接发 `.codaplugin` 文件没有地址可回访，只收一次，后续更新得再发。

用 `index.json` 或 `.codaplugin` 直链收下来的插件，地址会写进 `state/sources.json`，
`sync-upstream.yml` 每 6 小时顺着它再核一遍，所以上游再出新版不用等群里重新发链接。也可以用命令手动核：

```
python3 tools/source_sync.py --tracked            # 核对已记录的全部来源
python3 tools/source_sync.py <index.json 地址>     # 立即同步一个源
python3 tools/source_sync.py <x.codaplugin 直链>   # 直接收一个包
python3 tools/source_sync.py --check <地址>        # 只看有没有新版，不写文件
```

> 只信任 `raw.githubusercontent.com`、`cdn.jsdelivr.net` 等几个托管站点，其它地址（含内网、`file://`）一律拒绝。
> 索引里声明了 `sha256` 就一定校验，对不上直接判失败，不写半个文件。

> Bot API 的下载上限是 20 MB，本仓库这些插件包都在几十 KB，不受影响。
> 机器人只能拿到它入群之后的消息，历史文件需要重新发一次。

## 工作原理

- `build_index.py` 会读取每个 `.codaplugin`（本质是 ZIP）内的 `plugin.json`，
  提取名称、版本、描述，并对整个文件计算 SHA256 校验值，生成 App 要求的 `index.json`。
- **版本渠道分类**：插件清单 `plugin.json` 可声明 `"channel": "test"` 标记为测试版；
  不声明则默认为正式版（`stable`）。生成的清单条目带 `channel`（`stable`/`test`）
  与 `tag`（`正式版`/`测试版`）字段，正式版排在前面、测试版排在后面。
- 插件下载地址指向 GitHub 原始文件：`https://raw.githubusercontent.com/用户名/仓库/分支/路径`。
- **插件独立提示更新**：`plugin.json` 里的 `updateURL` 指向本仓库时（例如
  `https://raw.githubusercontent.com/GJY1026/coda-plugins/main/updates/applemusic.json`），
  `build_index.py` 会自动生成/更新 `updates/` 下那份 `{version, url, sha256}`，
  与包的实际版本、哈希始终一致，不用手改。宿主读它就能在 App 里直接提示更新，
  不依赖插件源是否刷新。
- **两条入口同步**：GitHub 直链实时最新；自建镜像是 Cloudflare Worker 反代 GitHub raw，边缘缓存 5 分钟。
  之前用的 jsDelivr 对 `@main` 有最长 12 小时缓存、purge 打不穿，会出现「清单写 1.2.3、包已经是 1.2.4」，
  下载后 sha256 校验直接失败，所以换掉了。

> 说明：宿主 App 目前按名称、版本、描述展示插件，渠道字段用于本插件源的归类与后续扩展；
> 测试版在名称与版本号上也会标注「测试版 / `-test`」以便在 App 内直接辨认。

## 常见问题

- **双击 .command 提示无法打开 / 没有权限**：在终端执行一次
  `chmod +x tools/一键更新.command`（本仓库已配置好，一般无需操作）。
- **推送失败**：运行 `gh auth status` 检查登录状态，失效则执行 `gh auth login` 重新授权。
- **想改插件源名称**：编辑 `tools/build_index.py` 顶部的 `SOURCE_NAME` 后重新运行一键更新。
