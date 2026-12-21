# sources/audio —— 群里发来的音源包存档

这个目录里放的是 Telegram 群里发出来的音源本体，**原样保存、不做任何改动**：

- `*.js`：单文件音源（洛雪 LX 风格脚本，能注入 Coda 的 lx 运行时直接跑）；
- `*音源*.zip`：合集包（通常里面分「优质/」「一般/」，带一份本期更新说明）。

收件由 `tools/tg_ingest.py` 调用 `tools/audio_archive.py` 完成：同一个 Telegram 文件只收一次，
内容 sha256 一样的不重复存，只保留最近 60 份。`index.json` 是清单（文件名、大小、sha256、来自哪条消息）。

## 存档之后干什么

`.github/workflows/am-source-check.yml` 每周一 10:00（北京时间）拿最新那份跑一次体检：

```bash
node tools/am_source_watch.js --latest        # 手动跑同上
node tools/am_source_watch.js <包.zip|目录>    # 指定某个包
node tools/am_source_watch.js --latest --no-bench   # 只比版本/字节，不联网
```

体检拿 `plugins/applemusic.codaplugin`（线上发布的那一版）当基准，逐字节比对内置的七档
（星海 / 安妮 / 宇宙 / HYW / 拾光 / 星尘 / 非常刀），再对「新面孔」和「有更新」的跑真网络探针
（QQ、网易、酷我 × 无损/320k，同一首歌同一时刻），只有明显更快或从「播不了」变「能播」才判「值得内置」。

结论写进 `reports/音源体检-<日期>.md`（自动提交），值得换的会开一个带 `am-source` 标签的 issue，
同时往 Telegram 私聊推一条（跟「从 Telegram 群同步插件」的运行日志同一个会话，没绑定就静默跳过）。
**改插件、升版本、跑用例、打包、直链验收、推送到源 —— 这些仍然由人来定**，工作流只管「报信」。

## 什么时候会通知你

| 时机 | 会不会通知 |
|---|---|
| 群里刚发来新音源包（`tg-ingest` 存档提交完成） | 立刻触发一次体检（不等每周一） |
| 体检结论是「值得内置」 | GitHub issue + Telegram 私聊，两条都发 |
| 体检结论是「无」「测不了」 | 不通知，只把报告提交进 `reports/`（安静留档） |
| 每周一 10:00 的例行体检 | 结论值得才通知；一直没变化就一直安静 |
