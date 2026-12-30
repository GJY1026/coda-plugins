# Coda 个人插件源

为音乐 App **Coda** 维护的个人插件源，托管在 GitHub。仓库里除了一堆插件包，还跑着两套配套服务——GitHub Actions 管收件、巡检、出包和部署，Cloudflare Worker 管镜像加速、群机器人和音频中转。

**主线是 Apple Music 换区插件，当前 5.6.0**：区服随手切，FairPlay 曲目按「同一条录音」换成可播地址，四档音质，八档内置音源逐档兜底。想知道它到底能做到什么、做不到什么，直接看 [Apple Music 插件（5.6.0）](#apple-music-插件560)。

插件源两条入口，内容同源：GitHub 直链实时最新，自建镜像走边缘缓存、最多滞后 5 分钟。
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

镜像源里的清单和插件包都由这台机器人反代（边缘缓存 5 分钟），手机上不会直连 `raw.githubusercontent.com`。GitHub 那边下载偶发 `HTTP 429`（raw 对同一出口 IP 有频率限制，移动网络常见）时，换用这个镜像源装就没有这个问题；机器人侧也会自动在两上游之间切换（raw 取不到就换 jsDelivr 的同一份文件）。

## 当前收录（17 个）

| 插件 | id | 版本 | 来源 | 说明 |
| --- | --- | --- | --- | --- |
| Apple Music | `applemusic` | **5.6.0** | 锅小洋 | 换区播放、四档音质、八档内置音源、逐字歌词、跨区收藏同步，本仓库主线插件 |
| 映匣 | `aloha-channels` | 2.4.0 | Aloha | 只做播放解析：运行时读 `bright-harbor.pages.dev/v1/tvbox.json` 的六通道聚合，跨平台歌曲先认录音再换源 |
| YouTube | `youtube` | 1.3.30 | Aloha | 公开歌单收藏、搜索、登录、音乐库、歌词与评论 |
| YouTube Music | `youtube-music` | 1.2.9 | FeoEarth | 非官方 YT Music，自带 `updateURL` 可自更新 |
| Bilibili | `bilibili` | 1.2.6 | FeoEarth | 音乐区、热歌、合集与多 P 视频，短信／扫码登录与收藏夹同步 |
| Emby | `emby` | 1.0.6 | FeoEarth | 连自己的 Emby 服务器听音乐和视频 |
| 波点音乐 | `bodian` | 1.0.2 | coda-plugins | 扫码登录、曲库歌单、搜索、首页推荐、排行榜，按会员权限给到母带 |
| 酷狗音乐 | `kugou` | 1.1.0 | coda-plugins | 搜索、歌单、取流，另带酷狗歌词源 |
| 酷我音乐 | `kuwo` | 1.20.6 | coda-plugins | 搜索、歌单、取流；登录在面板里直接填手机号／图形码／短信码 |
| 咪咕音乐 | `migu` | 0.9.7 | coda-plugins | 搜索、取流；音质标记不可全信，虚标会退回上一档 |
| 我的服务器 | `myserver` | 1.1.1 | HAo Studio | 自己的 Navidrome / Jellyfin，两个音源可同时登录 |
| 网易云音乐 | `netease` | 1.1.0 | coda-plugins | 搜索、歌单、取流，含私人漫游／心动模式／排行榜 |
| 网易云播客 | `podcast` | 1.0.1 | HAo Studio | 播客搜索、推荐、热门与分类节目，登录可读订阅 |
| 汽水音乐 | `qishui` | 1.1.1 | coda-plugins | 搜索、歌单、取流，带逐字歌词与评论 |
| QQ 音乐 | `qq` | 1.1.0 | coda-plugins | 搜索、歌单、取流，支持加密格式下载 |
| Spotify | `spotify` | 1.0.4 | coda-plugins | 搜索、推荐、歌单、歌词与收藏同步；不提供音源，播放时交给其它平台匹配 |
| WebDAV 网盘 | `webdav` | 1.0.0 | HAo Studio | 坚果云／Nextcloud／群晖／AList，同名歌词自动匹配 |

版本、描述、SHA256 都以 `index.json` 为准；上表只是方便人看的快照。

## Apple Music 插件（5.6.0）

这个插件是本仓库唯一自己写、自己维护的插件，也是唯一一个「换区 + 自己找播放地址」的插件。

### 它解决什么问题

Apple Music 的音频是 FairPlay 加密的，跨区曲库大多数只给加密流或试听片段，Coda 拿去也播不了。所以插件把两件事拆开：

1. **区服随便切**：港区、日区、美区、台区……切的是曲库与榜单，资料库和收藏仍然属于你自己的账号；
2. **播放交给内置音源**：AM 那边只取元数据、歌词、封面和资料库，真正的播放地址由插件内置的八档音源去找——**只认「同一条录音」，认不上就试这首歌的另一条同名上架，绝不拿翻唱顶替**。

### 换区与区服日志

搜索框输入「换区」会列出快捷指令；输入「港区」「/jp」直接切到对应区服；输入「跟随」回到账号所在地区。

5.6.0 起，每次跟随区服落定时会在插件日志里写一行，明说是哪个区：

```
[区服] 跟随=日区(jp)
```

29 个区服都有中文标签（国区／港区／台区／澳门／日区／韩区／新加坡／马来西亚／泰国／印尼／菲律宾／越南／美区／加拿大／墨西哥／巴西／英区／德国／法国／意大利／西班牙／荷兰／澳洲／新西兰／俄罗斯／土耳其／印度／阿联酋／沙特／南非）。同一句 10 分钟内只写一次，不会把日志刷满。

### 音质：四档，不虚标

曲目长按 →「音质」，四档全列：

| 档位 | 说明 |
| --- | --- |
| 标准 | 128 kbps |
| 极高 | 320 kbps |
| 无损 | 16-bit |
| 母带 | 24-bit |

曲目有全景声版本时会再多一档。选中哪档就按哪档去取，**取不到才退一档**；试听片段永远不算「播放成功」，也不会被当成正式音质返回。

### 内置音源：八档（5.6.0 新增「栖弦」）

| 档位 | 名称 | 备注 |
| --- | --- | --- |
| 1 | 星海 | |
| 2 | HYW | |
| 3 | 安妮 | |
| 4 | 宇宙 | |
| 5 | 拾光 | |
| 6 | 星尘 | |
| 7 | 非常刀 | |
| 8 | **栖弦** | 5.6.0 新增，参与各平台兜底链 |

（另有一条「酷我直连」直连通道，不进逐档链。）

工作方式是「按平台配候选链、逐档试」：比如 QQ 系偏向「星海 → 拾光 → 星尘 → 栖弦」，某档取到合法地址就停，某档失败只降一档，不会回头重试已经确认死掉的地址。同一首歌在不同档拿到的可能是不同 CDN，所以插件每次取流都把上游响应头透传回来（`content-type`、`content-range`、`accept-ranges`、`content-length`）——无损档必须靠 `content-length` 与时长算出的字节数对得上才算真无损，虚标直接退回上一档。这就是「不虚标」的实现方式，也是 5.6.0 修的一件事。

### 严格匹配：不做翻唱兜底（明确不做）

5.7.0 一度加过「同名翻唱手动放行」，已回退并停在 5.6.0。理由很简单：音质和速度可以慢慢磨，但把翻唱当原唱放出来是错事。现在的规则是——原版全网下架就直说「没有可用的播放版本」，不给替身，也不留后门。

### 资料库与收藏

不登录也能搜。登录后才有资料库和收藏，且是「多区服 ↔ AM 官方 App ↔ 本机」三方实时同步：点了星立刻亮，几秒内与官方对齐；未登录时数据只存本机。

### 搜索框指令

所有设置都在 Coda 搜索框里输指令完成，写歌名就是普通搜索；输入任意字符时联想词会列出全部指令。

| 指令 | 作用 |
| --- | --- |
| `换区` | 列出快捷换区指令 |
| `港区` `台区` `日区` `美区` … / `jp` `us` … | 直接切到该区服 |
| `跟随` | 回到账号所在地区 |
| `音质` | 选默认取流档位 |
| `狂暴` | 开＝探索页分类全铺开；关＝约 50 个歌单 |
| `同步资料库` | 各区收藏对齐到你的账号 |
| `缓存` | 看插件占用的空间 |

### 打包、校验与更新

| 环节 | 工具 | 说明 |
| --- | --- | --- |
| 源码 | `src/applemusic/` | `index.js`、`plugin.json`、插件自述 `README.md` |
| 打包 | `tools/am_pack.py` | 确定性打包：同一份源码在 macOS / Linux / CI 上打出的包逐字节一致；`--dry-run` 只算不写，`--verify` 校验版本与哈希 |
| 门禁 | `tools/am_check.js` | 静态检查：八档内置源、`init`、链接与指令表 |
| 成品 | `plugins/applemusic.codaplugin` | 5.6.0 · 544,968 B · `sha256 5c9c3be136283feef83e2edead0e99bd505fed32aa6c27df779a5db084a21f67` |
| 更新提示 | `updates/applemusic.json` | `plugin.json` 的 `updateURL` 指向它，宿主直接读这个文件提示更新 |
| CI | `am-pack-check.yml` | 改到 `src/applemusic` 或包时自动跑门禁与重打包比对 |

### 已知边界

- **插件只管「取流」，不接管宿主界面**。音源列表、播放页封面（包括动态封面）都是宿主的：插件只能给一个 URL 字符串，宿主统一走静态图缓存并只取第一帧，所以歌单的动态封面在插件侧做不出来。
- **认不上就播不了**。FairPlay 曲目如果八档都找不到同一条录音，会直接报无可播版本——这是严格匹配的代价，也是它和「随便找个能响的」类插件的根本区别。
- **搜索、跳转、歌词**这些读操作走 AM 官方接口，需要插件申请的那些域名可访问；网络环境被墙得只剩一两个域名时，表现会退化。

## 目录结构

```
coda-plugins/
├── index.json              # 插件源清单（build_index.py 生成，勿手改）
├── plugins/                # 插件包本体（.codaplugin，本质是 ZIP）
├── updates/                # 各插件的更新提示文件（version / url / sha256）
├── worker/worker.js        # Cloudflare Worker：镜像反代、群机器人、音频中转
├── relay/                  # B 站中转脚本（SCF / Workers 两种入口 + README）
├── src/applemusic/         # Apple Music 插件源码与 plugin.json
├── tools/                  # 收件、巡检、出包、部署、统计脚本
├── .github/workflows/      # 6 条流水线，见「自动化流水线」
├── reports/                # 音源体检报告（自动跑出来的，可随时删）
└── state/                  # 记忆：收到哪条消息、跟哪些来源、日志发到哪个私聊
```

`tools/` 里各管一段，互不耦合：

| 脚本 | 做什么 |
| --- | --- |
| `build_index.py` | 扫描 `plugins/`，读包内 `plugin.json`，算 SHA256，生成 `index.json` 与 `updates/` |
| `tg_ingest.py` | 从群里收 `.codaplugin` 和插件链接，比版本后落盘 |
| `source_sync.py` | 按 `state/sources.json` 回访来源，有新版本就换包 |
| `sync_upstream.py` | 巡检上游 `update.json`（6 小时一轮） |
| `am_pack.py` / `am_check.js` | Apple Music 插件的打包与静态门禁 |
| `deploy_worker.py` | 把 `worker/worker.js` 部署到 Cloudflare，读回线上 bindings 后只改有值的 secrets |
| `cf_kv.py` / `kv_usage.py` | Worker 的 KV 读写与用量统计 |
| `notify.py` | 把运行日志推到 Telegram 私聊 |
| `一键更新.command` | 双击跑完「重建清单 + 推送」 |

## 日常管理（无需懂代码）

### 新增 / 更新插件
1. 把新的（或更新版本的）`.codaplugin` 文件拖进 `plugins/` 文件夹，同名直接覆盖。
2. 双击运行 `tools/一键更新.command`。
3. 等待提示「更新完成」即可，脚本会自动生成清单并推送到 GitHub。

### 删除插件
1. 把 `plugins/` 里对应的 `.codaplugin` 移到废纸篓。
2. 双击 `一键更新.command`，清单会自动移除该插件。

### 改 Apple Music 插件
源码在 `src/applemusic/`，改完跑：

```
node tools/am_check.js          # 静态门禁
python3 tools/am_pack.py        # 打包 + 重建 index.json / updates
```

`am_pack.py` 不带参数就是「按当前版本重新打包并重建清单」；升版加 `--bump patch|minor|major`。版本号约定三段式、每段只一位（`5.6.0` → `5.7.0` → `6.0.0`），`plugin.json` 里的 `version` 必须与包内一致。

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
4. 之后 `.github/workflows/tg-ingest.yml` 每 5 分钟轮询一次；群里由 Worker 机器人接到的投稿会走 `repository_dispatch`（`tg_update`）立刻插队，不用等下一轮。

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

用 `index.json` 或 `.codaplugin` 直链收下来的插件，地址会写进 `state/sources.json`，`sync-upstream.yml` 每 6 小时顺着它再核一遍。也可以手动核：

```
python3 tools/source_sync.py --tracked            # 核对已记录的全部来源
python3 tools/source_sync.py <index.json 地址>     # 立即同步一个源
python3 tools/source_sync.py <x.codaplugin 直链>   # 直接收一个包
python3 tools/source_sync.py --check <地址>        # 只看有没有新版，不写文件
```

> 只信任 `raw.githubusercontent.com`、`cdn.jsdelivr.net` 等几个托管站点，其它地址（含内网、`file://`）一律拒绝。
> 索引里声明了 `sha256` 就一定校验，对不上直接判失败，不写半个文件。

## 群里的「Coda 小助理」（`worker/worker.js`）

另一个机器人 **[@codaxiaozhulibot](https://t.me/codaxiaozhulibot)** 跑在 Cloudflare Worker 上，走 Telegram webhook，状态存在 KV（绑定名 `STATS`）。它负责群里那半边：

- **群友面板**：群里发「菜单」或 `/菜单`，回一张可点面板——插件源、音源、文件使用说明、怎么装 Coda、CarPlay、灵动岛、原版、群友二改版、赞助作者。点按钮就等于发对应指令。
- **音源面板**：一条音源一个按钮，标题用完整文件名，越往下越新，新发的自动接在最后，最多挂 8 条；管理员删掉那条消息，按钮跟着撤。
- **投稿入口**：群里发 `.codaplugin` 或插件链接，机器人先判断要不要收录（`.zip` 得带「源」字样、`.js` 一律认），再 `repository_dispatch` 触发收件流水线；带审批白名单，别人的包不会自己进源。
- **群管（自动拦截）**：广告/刷屏拦截默认开着，而且排在这条群里所有问答分支之前判——正文里带「hello」「插件源」这种词的广告不会先被命令匹配接走。硬特征直接删——群邀请链接、博彩/色情引流、币圈兑换、收益诱导＋拉人、新人发纯数字或随机串试水；碰不到硬规则的先过模型，模型也拿不准才发卡给你判。每次删除累计一次违规，满 `AD_KICK_AFTER`（默认 3）次自动踢出。
- **群管（外语/昵称一票封）**：这条不吃「累计 3 次」。正文只要不是中文语种（阿语、希伯来、西里尔、泰、老挝、高棉、缅甸、天城、孟加拉、泰米尔、格鲁吉亚、亚美尼亚、埃塞俄比亚、越南语，外加拉丁文的拉私聊词 dm/whatsapp/hookup/mensaje…），或者昵称本身就是外语——命中即删消息 + 永久封号（`revoke_messages` 连他发过的消息一起撤），不 unban。进群这一步就先看名字：外语昵称的号**进群直接封**，不等他开口，也不再发欢迎面板，只在你私聊留一条会自动替换的计数提示。带汉字或日韩文的整条放行（群里有人叫「月亮 搬」，也有人用日文昵称贴日文歌名）。开关 `/广告开`、`/广告关`，`/广告` 看状态，`/测 原文` 试判。
- **群管白名单**：群主、群主与管理员、二改作者、你自己发的东西一律不判——**发消息和进群两处都生效**，自己人进群连洪水窗口都不入（不然他们的外语昵称会被算成可疑，把同批真人一起带走）。管理员名单每次现拉、缓存 10 分钟；二改作者按 uid 绑定；绑了 uid 的槽位不再靠昵称免检（README 里这些作者名是公开的，改个名就能蹭），没绑 uid 的仍按昵称认。手写名单用 `/white 看名单`、`/white add 数字id`、`/white del 数字id`，不用再去 Cloudflare 后台敲 KV。**黑名单优先级更高**：被你拉黑过的号，就算在白名单里也照删。
- **误封恢复**：`/unban 数字id` 解封时会顺手给一张 7 天的名字豁免——这期间他再进群、再说话都不拿名字判（正文是外语照旧删），免得刚放回来又被同一个外语昵称踢出去。
- **群管（进群洪水，只处置人）**：同一条邀请链接 10 分钟内进来 6 个人、其中至少 3 个名字是外语（这一条最硬，推广词和随机串不算数，免得把正常放人的真人一起扫进去），就按农场批量导人处理——这一波窗口里已经在的连同当前这个一起封（`revoke_messages` 撤历史消息），封完把窗口清零，下一波重新数。**邀请链接一个字都不动**：不标脏、不撤销，`revokeChatInviteLink` 在整个 worker 里已经没有了；后面再从这条链接涌进来，照样一批一批按人封。通知只说人：进来几个、几个名字可疑、封了谁。
- **群管（手动清扫）**：自动拦不住的那些（比如一整波外来号刷屏，正文是外语闲聊、不带链接不带 @）——群里「回复」那条消息发 `/ban`，封人并把他在群里发过的消息一起清掉；要一批就把他那些消息多选转发给机器人私聊，发 `/banall`，点「全部封禁」；封错了 `/unban 数字id` 解开。机器人不自己认人，只在你点名之后动手。
- **二改作者跟版**：作者在群里发安装包（`.ipa` / `.apk` / Windows 包）、GitHub Release 链接，或者贴自己仓库里的任意一条链接，机器人都认成「发版」，只问他本人一句要不要把群友面板那个按钮指过去；仓库登记在作者名下但发帖人对不上号时，不猜人，改成给你一张一键确认的卡。目标统一落在这个仓库的 Releases 页，永远指向最新那一版。
- **私聊**：`/start` 出私聊面板，赞助收款码也从这里领。
- **镜像**：`/index.json`、`/plugins/index.json` 反代 GitHub raw，边缘缓存 5 分钟，就是上面那条「自建镜像」地址。

另外两条给机器用的路由：`/__am_audio_7d3f` 是音频中转（B 站直链不带 Referer 就 403，宿主机又加不了请求头，只能过一手），`/__health_9c4f2b7e` 是健康检查。

改完 `worker/worker.js` 提交后**不会自动部署**——部署流水线的 push 触发只监听它自己和 `tools/deploy_worker.py`，否则「部署成功回填 worker.js」的提交会再触发一轮、自己套自己。要上线就在 Actions 页手动触发 `deploy-worker.yml`：不填参数就从仓库 raw 取这份 `worker/worker.js`，也可以填一个别的 `worker_src` 覆盖。部署脚本会先读回线上 bindings，只在 secrets 有值时才写，不会把绑定的 KV 冲掉。

## 自动化流水线

| 流水线 | 触发 | 做什么 |
| --- | --- | --- |
| `tg-ingest.yml` | 每 5 分钟 / `repository_dispatch` / 手动 | 收群里和投稿来的插件，比版本、校验、落盘、重建清单、推送 |
| `sync-upstream.yml` | 每 6 小时 / 手动 | 回访 `state/sources.json` 里的来源和 `UPSTREAMS`，有新版本就换包 |
| `deploy-worker.yml` | 改 `worker/worker.js` 或本流水线 / 手动 | 部署 Worker，成功后把线上那份回填仓库 |
| `am-pack-check.yml` | 改 `src/applemusic` 或包 | Apple Music 插件打包与静态检查（八档内置源、版本与哈希一致性） |
| `am-source-check.yml` | 每周一 10:00 / 手动 | 把仓库里的音源与插件内置的**八档**逐字节比，再加真网络探针；值得换就开 issue，不值得只留报告 |
| `kv-usage.yml` | 每小时 / 手动 | 取 Cloudflare 官方计数写进 KV 的 `meta:kv_usage`，机器人自检读这个键 |

失败时部署流水线会把日志写进仓库根目录的 `deploy-error.log`（`run` 号和账号长度都在里面），下次翻这一个文件就知道挂在哪一步。

> 用 `GITHUB_TOKEN` 推送的提交不会再触发其它流水线（GitHub 的防递归规则），所以流水线里自己推送的改动，别指望能再触发下游检查。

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

## 常见问题

- **双击 .command 提示无法打开 / 没有权限**：在终端执行一次
  `chmod +x tools/一键更新.command`（本仓库已配置好，一般无需操作）。
- **推送失败**：运行 `gh auth status` 检查登录状态，失效则执行 `gh auth login` 重新授权。
- **装完插件包 sha256 校验失败**：多半是走了带缓存的中转（jsDelivr 或旧镜像未过期）。换 GitHub 直链再装一次，或等镜像缓存过期。
- **Apple Music 里某首歌播不了**：先看插件日志里那几档内置音源的取流结果；八档全没过就是「没有可用的播放版本」——原版可能已被下架，或被换成了别的录音版本，按严格匹配的规则不会用替身顶上。
- **想改插件源名称**：编辑 `tools/build_index.py` 顶部的 `SOURCE_NAME` 后重新运行一键更新。
