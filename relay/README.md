# 哔哩哔哩音频中转

一个文件、零依赖的 HTTP 中转：给 B 站音轨补上 `Referer` + 浏览器 UA，并把整轨分段并发拉取后放进内存缓存。

## 为什么要它

B 站 upos 音频地址**同时**校验 `Referer` 和 `UA`，实测矩阵：

| 请求 | 结果 |
| --- | --- |
| Safari UA + Referer | 206 |
| Safari UA + 无 Referer | 403 |
| AppleCoreMedia（Coda 播放器 UA）+ Referer | 403 |
| curl / 带 Cookie | 403 |

Coda 宿主给播放请求加请求头的逻辑只有一处例外：`EncryptedAudio.downloadHeaders(for:)` 仅对 `qq.com` / `qqmusic` 补 `Referer`，其它域名返回空；插件和自定义音源都拿不到「给播放地址带请求头」的能力（`AudioPlaybackDeck` 调 `player.play(url:)`，`httpHeaders` 恒为空）。所以 B 站音轨**只能走中转**。

而 Cloudflare Workers 到 B 站的跨境吞吐只有 200~350KB/s：3.4MB 要 10 秒左右、7.2MB 必然撞上宿主 `openingTimeout = 12s`。国内机器同样带 Referer 拉同一地址是 5~9MB/s，经本中转（4 段并发 + 内存缓存）实测：

```
冷启动 3.8MB 整轨：ttfb 0.91s，全部 0.92s（4.2MB/s）
二次命中缓存：      2ms
```

## 跑起来

```bash
node bili-relay.mjs            # 默认 8787，打印局域网地址
PORT=9000 node bili-relay.mjs  # 指定端口（云函数用）
```

生成一条可测试的签名地址（签名与插件完全一致）：

```bash
node make-url.mjs '<B站音频直链>' http://127.0.0.1:8787
```

## 部署

### 阿里云函数计算 FC（推荐，免费额度够）

1. 新建函数 → 运行环境 **Node.js 18** → 类型「自定义运行时 / HTTP 函数」均可；
2. 代码：上传本目录，启动命令 `node bili-relay.mjs`，监听 `0.0.0.0:$PORT`（FC 会注入 `PORT=9000`）；
3. 触发器：HTTP 触发器，路径 `/*`，认证方式选「无需认证」；
4. 拿到公网地址后，`GET <地址>/health` 应返回 `ok`。

### 腾讯云 SCF（Web 函数）

1. 新建 **Web 函数**，运行环境 Node 18；
2. 代码：本目录，执行方法 `scf-handler.main_handler`；
3. 函数 URL 打开后 `GET /health` 返回 `ok`。

### 任意国内 VPS / 家里 NAS

```bash
PORT=8787 node bili-relay.mjs
```

前面挂 Nginx 反代到 HTTPS 即可（iOS 的 ATS 对 http 地址可能会拦）。

## 接口

```
GET /health
  → ok

GET /__am_audio_7d3f?u=<base64url(音频直链)>&e=<过期秒>&s=<签名>
  s = hex(HMAC-SHA256('ecc18f95e9845d7748999302am', u + '.' + e))[:24]
  → 音频字节流，支持 Range / HEAD，白名单仅 B 站 CDN 域名
```

签名键与插件 `AM_PROXY_KEY` 相同，有效期 6 小时；换键时两边一起改。

## 参数（文件顶部常量）

| 常量 | 含义 |
| --- | --- |
| `KEY` | 签名键，必须与插件一致 |
| `TRACK_MAX` | 单曲缓存上限，默认 48MB |
| `TRACKS_MAX` | 内存里保留几首，默认 10 |
| `CHUNKS` | 整轨并发分段数，默认 4 |

内存占用 ≈ `TRACKS_MAX × 单曲大小`，按最小实例（256MB）算，10 首 3~4MB 的歌没问题；若实例内存小，把 `TRACKS_MAX` 调到 3~4。
