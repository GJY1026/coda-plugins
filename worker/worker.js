/**
 * Coda 插件源 · Telegram 机器人（Cloudflare Worker）
 *
 * 干两件事：
 *   1. 私聊里的指令（/status /plugins /log /menu）当场回，延迟 1 秒级；
 *   2. 群里的投稿不在这里处理，直接转发给 GitHub，由 Actions 跑收件脚本（几秒后开始）。
 *
 * 需要的环境变量（Worker Secrets）：
 *   TG_BOT_TOKEN      机器人 token
 *   ADMIN_CHAT_ID     只回这个私聊会话
 *   WEBHOOK_SECRET    和 setWebhook 时传的 secret_token 一致，防止别人乱打
 *   GITHUB_TOKEN      有 repo 权限的 PAT，用来触发 repository_dispatch
 *   REPO              默认 GJY1026/coda-plugins
 *
 * 说明：Worker 里不存插件数据，/status 之类现读 GitHub 上的公开 JSON（带 60 秒缓存）。
 */

const REPO_RAW = 'https://raw.githubusercontent.com/GJY1026/coda-plugins/main';
const INDEX_URL = `${REPO_RAW}/index.json`;
// 自建镜像：Worker 反代 GitHub raw，边缘缓存 5 分钟。jsDelivr 对 @main 有最长 12 小时缓存，
// 会出现「清单写 1.2.3、包已经是 1.2.4」这种错配，装的时候 sha 校验直接失败。
const INDEX_MIRROR = 'https://coda-plugins-bot.2849846457.workers.dev/index.json';
const MIRROR_ORIGIN = INDEX_MIRROR.replace(/\/index\.json$/, '');   // 镜像站自己的域名（包地址改写要用）
/** 插件包第二上游：raw 被按 IP 限流（429）时改走 jsDelivr 的同一份文件 */
const PLUGIN_CDN = 'https://cdn.jsdelivr.net/gh/GJY1026/coda-plugins@main/plugins';
const PLUGIN_FILE_RE = /^\/plugins\/([A-Za-z0-9._-]{1,120}\.codaplugin)$/;
const BOT_USERNAME = 'codaxiaozhulibot';

// 音源卡：一条音源一个按钮，按钮标题就是文件名，卡片末尾自己接新的（不再编号）。
// 这两个写死的只是 KV 还没收到过东西时的兜底，正常轮不到它们出场；
// 它们比自动收录早上线，抓不到原始文件名，按群里叫法起个同款名字顶上。
const AUDIO_SOURCES = [
  { label: '最新上传', name: 'coda音源更新-最新上传（包）.zip', url: 'https://t.me/c/5717500651/28430', msgId: 28430 },
  { label: '早前合集', name: 'coda音源更新-早前合集（包）.zip', url: 'https://t.me/c/5717500651/26612', msgId: 26612 },
];

// 群内消息直达：统一用 t.me/c/ 链接（tg://openmessage 实测在手机上打不开，别再用）。
function msgDeepLink(messageId) {
  // 群里的普通消息链接：TG 客户端里点会直接跳到那条，网页端未登录会提示登录
  return `https://t.me/c/5717500651/${messageId}`;
}

// 群友看到的面板：一个按钮顶一条指令，不想打字就点
// 标题别写「插件源」——这里是菜单本身，写成「插件源」会让人以为点开就是源地址
// 「插件源」和「音源」是群里最高频的误会：前者是订阅地址，后者是 .js 文件，一句话点清各是什么
const HELP_GROUP = `🗂 Coda 小助理 · 菜单

先补这两样，功能才齐：
🔗 插件源：在 Coda 里订阅这个地址，插件才会出现
🎵 音源：群里那个 .js 文件，导入后才有歌可听

📦 装法、CarPlay / 灵动岛、原版 / 二改版、赞助，都在下面按钮里。`;

// 群里有人 @ 机器人但没说具体东西：把面板公开摆出来，让不会触发的人也能看见；
// 他们点按钮后的回复还是只有自己可见（p:* 走 ephemeral），这张卡片和引它的那条 @ 1 分钟后自动撤
// 面板正文分三种：只推给本人的（删不掉，就别承诺撤）、@ 出来的、回复「喂饭」摆出来的（后两种 1 分钟后连引子一起撤）
const PUBLIC_PANEL_TEXT = `${HELP_GROUP}

（下面按钮点出来的回复只有你自己看得见。这张卡只发给你一个人，群里别人看不到。）`;
const PUBLIC_PANEL_TEXT_PUB = `${HELP_GROUP}

（下面按钮点出来的回复只有你自己看得见。这张菜单和上面那条 @，1 分钟后一起撤。）`;
// 回复「喂饭」摆出来的那张：引子是那条「喂饭」，不是 @，两段话别串用
const FEED_PANEL_TEXT = `${HELP_GROUP}

（下面按钮点出来的回复只有你自己看得见。这张菜单和上面那条「喂饭」，1 分钟后一起撤。）`;
// 置顶卡要长期挂着，不能写「1 分钟后撤」
const PIN_PANEL_TEXT = `${HELP_GROUP}

（下面按钮点出来的回复只有你自己看得见。这条是群置顶，不会撤。）`;

const PANEL_KEY_PREFIX = 'panel:';            // 一批待删消息一个 key：panel:<到期毫秒>:<群id>:<消息id,消息id…>
const PANEL_DUE_KEY = 'meta:panel_due';       // 最早要到期的时刻；没有它就不 list，省 KV 的 list 额度
const PANEL_TTL = 1 * 60 * 1000;              // 公开面板活 1 分钟（cron 每分钟扫，实际 1~2 分钟内消失）

// 按钮组：动能自己走，别让人记指令
// 所有群友卡的「回去」都长这一样：一级卡底部一行回菜单，二级卡先回上一级、再回菜单
const BACK_ROW = [{ text: '🏠 回菜单', callback_data: 'p:help' }];
// 管理员卡办完事也别把键盘清空 —— 结果留在卡上看，但得能回面板
const ADMIN_BACK_ROW = [{ text: '⬅️ 回后台面板', callback_data: 'a:panel' }];

const PANEL_KEYBOARD = {
  inline_keyboard: [
    // 卡是原地翻的（点一张换一张，不新发），所以必须留一条回菜单的路，否则进了子卡回不去
    [{ ...BACK_ROW[0] }],
    [{ text: '🔗 插件源', callback_data: 'p:source' }, { text: '🎵 音源', callback_data: 'p:audio' }],
    [{ text: '📦 文件使用说明', callback_data: 'p:install' }, { text: '📲 怎么装 Coda', callback_data: 'p:coda' }],
    [{ text: '📢 关于 CarPlay', callback_data: 'p:carplay' }, { text: '📢 关于灵动岛', callback_data: 'p:island' }],
    [{ text: '🎧 Coda 原版', callback_data: 'p:orig' }],
    [{ text: '🧩 群友二改版', callback_data: 'p:modified' }],
    // 赞助永远放最后一行，不跟别的按钮挤位置
    [{ text: '❤️ 赞助 Coda 作者', callback_data: 'p:donate' }],
  ],
};

// 赞助二维码（Coda 官方仓库 site/assets 下那两张），原图内嵌进来自己上传，
// 不再让 Telegram 去 jsDelivr / GitHub 抓 —— 抓不到就只剩文字，群里就是那样翻车的
const DONATE_IMAGE = { name: 'coda-donate.png', b64: 'iVBORw0KGgoAAAANSUhEUgAABbQAAAMgCAIAAAB053PvAABFEUlEQVR42u3de5QcZYE//Ke6e5KZSUJISEgC4X4LoCCrLCAKHIQ1rIKCoPIq6r7ghbNejuxKXFD5ueteUIkrKB6PeH6vaBSJunvQXVlYEWQhsChG18UAEUKAJISEJJNJZiYz3fX+MUmczC09YTrVVc/nc/Yy9HSqu56ueuo7366uTtI0DQAAGVm9enX/D3PmzDEaAEAmSoYAAAAAiJlyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACIWqXA65YkiRd4t9I0LdjI179GjXiejXj0vKxRI7aQRjx6tltyXraQ4s0MMc/JyCr2i2Y7ZuUlA+TldS9erihe/ine/m5OLiRnjgAAAABRU44AAAAAUVOOAAAAAFFTjgAAAABRU44AAAAAUVOOAAAAAFFTjgAAAABRU44AAAAAUVOOAAAAAFFTjgAAAABRU44AAAAAUVOOAAAAAFFTjgAAAABRqxiCEEKapgVboyRJCjae9a9Rtuue7aM34jWqf43qX2a2j56XLTnbeal4Ix/znIysEs9+kZc5Ni9H9rwcMbPdQrJ9no14jYq3d5iTZZU6OXMEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiFrFEIxJkiQZPnqapgVb92zXqBGPXv8o1f/o2S4zL3tHI0apeHtxto9uTgb7hVHK1yhlm5Rilm2iK17uNdtQJ2eOAAAAAFFTjgAAAABRU44AAAAAUVOOAAAAAFFTjgAAAABRU44AAAAAUVOOAAAAAFFTjgAAAABRU44AAAAAUVOOAAAAAFFTjgAAAABRU44AAAAAUVOOAAAAAFGrGAIylCRJnfdM03Tcl9kI2T7PRoxn8balmPejbLd5gDzKyyyXl+NgI8Yz2/wTc6aSASgYZ44AAAAAUVOOAAAAAFFTjgAAAABRU44AAAAAUVOOAAAAAFFTjgAAAABRU44AAAAAUVOOAAAAAFFTjgAAAABRU44AAAAAUVOOAAAAAFFTjgAAAABRU44AAAAAUasYAuqUpmmd90ySpGDrXv8a1T9K9d+zEc8z21FqxFaXlzUq3v4OYJbL13GweAmkeClRQoZMOHMEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiFrFEIxJmqYGYRxHKUmSgr1GjVijbGX7GmU7no3Ylupfo7xsydk+T3My2C/MxvmajYuXK2JOC2Ybo1QwzhwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAolYxBCGEJEkMwjiOUpqm0T7P+pfZiOeZ7ZZcvHW3zZuTwX5RVHk5ZhVvmXJFkV6jmNfdnFxIzhwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAolYp8LqlaeoFzmQ8kyQp2DLr14jnWbxtPtvXKC/bfCPkZTzBsZXmGc9sl5mX40teMkDxxrN4ZBUy5MwRAAAAIGrKEQAAACBqyhEAAAAgasoRAAAAIGrKEQAAACBqyhEAAAAgasoRAAAAIGrKEQAAACBqyhEAAAAgasoRAAAAIGrKEQAAACBqyhEAAAAgasoRAAAAIGoVQ9AgSZKM+zLTNM3FozdCXta9EY+e7Ro1Yt2z3ZaKt33mZS+OeU6G5tzaG7ENZzvLSSDNP3c14nlmu0wJpEivZvG2EKlmTJw5AgAAAERNOQIAAABETTkCAAAARE05AgAAAERNOQIAAABETTkCAAAARE05AgAAAERNOQIAAABETTkCAAAARE05AgAAAERNOQIAAABETTkCAAAARE05AgAAAEStYghCCEmSjPsy0zTNcI3qf/T6173+ezbi0fMySjG/mo3Y47Jd97y8msVbZrazd7ZHmWyPHdg24tmG85J/pK/mX3dHtyLNS8XbQuSKMXHmCAAAABA15QgAAAAQNeUIAAAAEDXlCAAAABA15QgAAAAQNeUIAAAAEDXlCAAAABA15QgAAAAQNeUIAAAAEDXlCAAAABA15QgAAAAQNeUIAAAAEDXlCAAAABC1SoHXLUmSOu+Zpum4L7MRj96Idc+LbF+jbLfPvOxHxduLizczZDtKednqsh15YpOXPT3b/bd4c1deZs5sRz7bLTnb1z0v657t88zLKGW7F2c78rnjzBEAAAAgasoRAAAAIGrKEQAAACBqyhEAAAAgasoRAAAAIGrKEQAAACBqyhEAAAAgasoRAAAAIGrKEQAAACBqyhEAAAAgasoRAAAAIGrKEQAAACBqyhEAAAAgapUCr1uapgV79CRJcrHueXme9T96I9Yo22UWb5sv3ryUl1ezEVtyXralvMx1NLPiHV/ykn8cX4q0LeXldY/5iJnteBYvzcoVDeLMEQAAACBqyhEAAAAgasoRAAAAIGrKEQAAACBqyhEAAAAgasoRAAAAIGrKEQAAACBqyhEAAAAgasoRAAAAIGrKEQAAACBqyhEAAAAgasoRAAAAIGrKEQAAACBqlQKvW5Ikdd4zTdNxv2f9j16/vDx6/fdsxKuZF9m+msV7no149LxsdY14jRoxf+ZlSwZbZgzztqwi89uS877MvGS/bOf54q1RQzlzBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIhaxRBkLk3TDJeZJEm0I1//usc8no1Yo0aMZyP2o7zMDHl5jWKeGaA599/iHVvtlUUapbwcX4q3x8U8gxUv//ircEycOQIAAABETTkCAAAARE05AgAAAERNOQIAAABETTkCAAAARE05AgAAAERNOQIAAABETTkCAAAARE05AgAAAERNOQIAAABETTkCAAAARE05AgAAAERNOQIAAABErVLgdUvTtM57Jkky7svM9tEbscyYX83irVH9y2zEGmW7zOLtcY14nsWbQ7Jdo+KNJ7HNcnnZK/MyGzdilDzPOI9Exft7J+a0IFdkzpkjAAAAQNSUIwAAAEDUlCMAAABA1JQjAAAAQNSUIwAAAEDUlCMAAABA1JQjAAAAQNSUIwAAAEDUlCMAAABA1JQjAAAAQNSUIwAAAEDUlCMAAABA1JQjAAAAQNQqhiCEkKZpwR492zVKkiQXa5SX55ntq5nteOZlC6n/0bNdZrave8xbcl7WndhSTczH67wcC/IyHzZi3fOSK/JyHMzLo+dl7yjeHierBGeOAAAAAJFTjgAAAABRU44AAAAAUVOOAAAAAFFTjgAAAABRU44AAAAAUVOOAAAAAFFTjgAAAABRU44AAAAAUasYAojQqaeemq8n3NfXt3nz5s2bN69bt27btm1eQQCQQJpqjWQVyLskTVOjwDhvVUky7susf0NtxKM34nmyZ6rV6tNPP/34448/9NBD99xzzyOPPNLb25v5FtKIR8/LNp+XvcPM0MxWr17d/8OcOXOMRjzH6+LliuJllUasu6yCVNOcs43tMyhHKF7Y8idQVDo6OhYvXnzrrbfed999QnaEMSIvYcvMMDrlSJzH6+LlimjLkSRJarWaHWocs4p5Kc5UoxzJfvMzCkQbYvwJZPsUsuPZO8wMzUw5Eud8aN5u/hmpnud57rnnXn/99SeddJIdigIcr/My1ylHGqRi18rRrhVzOIi5cKF+d99999VXX7106dICbJ/Fm22yDQdmBvxp4Xn6I8QfSzFnlbwUBDEfhc0MmfNtNUBxnHvuuY8++ui3v/3tadOmGQ0AQFYB6lTkj9V4LzerR3dBsr32/Gs7FH6qKu1Q52vx5JNPXnDBBcuWLbN9mm3ytcw4+VhNkfJPzB8JdOaIrCKrmOtiOCIUuUBQjhTyoBvzH2DFjjtpmvb09GzdurW7u7uvry+2v7iSJKlUKq2tre3t7RMnThz9ddm0adM73/nOO++80/ZptlGOKEeUI8oR5chee56yiqxirlOOKEeEA+WIPz4bOFl0d3d3dnZ2dXUNeu+lVCqVy+ViX/sgTdNqtTp0xdva2iZPntza2jrSP6xWq1dfffXChQttn2Yb5YhyRDmiHFGONPp5yiqyirlOOZJrRb4gKxRDb2/vhg0burq6tu+0lUp7e3tbW1ulUil81BgaO/r6+rq6urZu3drX17dly5YtW7a0tbVNmzatpaVl6D8pl8s33HBDCGFQ5gAAZBVZBRjImSNNMY1muEbOHMlq3etRq9U2b97cHzWSJJk0aVJra2ulotMMIYS+vr7u7u4tW7b0j3lbW9uUKVNKpWEuMl2tVt/85jfvPGfV9mm2yfvMUDzOHClS/nHmSPPPCeP7PGUVWcVcF9sRwcdqhAPliHLEn0A5tmnTplNPPbX/mme2T7ONmaHZKEfi/INBOdL8W4i5S1YpxpZcvHXPdpR8lS9Ajk2dOvWOO+7wnXkAgKwCDEs5AkThqKOOuvHGG40DACCrAEMpR4BYvOtd73rVq15lHAAAWQUYRDkCxCJJks9//vPGAQCQVYBBlCPQLGq1mkFo9JCee+65hgUAdmvYI6asIqtAgSlHoFls3rzZIBhSAMhckiTXX3+9A6usAlEp8peQN+JLhhrxZUgxf6FaXl6j8X30M88889577x10Y29vb1dX19SpU81K46irq6u9vb2lpWXQ7WedddZ9991XmD0u2+cZ89f4QXNu7Xn56tm8zB5x5rQzzjjjpJNOklWKlFWy/SvGnJzVMov39eoN5cwR2Nsuu+yyoTdu2LDByDTCsAM77EsAAMgqsgpESzkCe1VLS8sll1wy6Mbu7u6uri597bhLkqSrq6u7u3vQ7ZdccsnQt2gAAFlFVoFoKUdgrzr55JP32WefQTd2dnaGECZNmmR8xlf/kPYP70D77LPPySefbHwAQFaRVYB+yhHYq84+++xBt6Rp2tXVFUJobW01PuOrf0i7urqGft5y6AsBAMgqsgpESzkCe9Wpp5466Jaenp5arVapVCqVivEZX/2jWqvVenp6dvtCAACyiqwC0VKOwF51zDHHDLpl69atIYT29naD0wj9A9s/yKO/EACArCKrQLSUI7D3TJgw4bDDDht0Y/8luNra2oxPI/QP7NDrnB122GETJkwwPgAgq8gqQFCOwN40c+bMcrk88JY0Tfv6+kIIzlNtkP6B7evrG/RR3nK5PGPGDOMDALKKrAKEEMxxsPdMnjx50C21Wq3/QDgoiBRVmoZqLfTWQl8tTdLQOiGpNLih7R/YNE1rtdqgQZ4yZYptEgBkFVkFCMoR2JuGHuFqtVoIoVQqJUlS4ISxrZb29oWevnRTd/r8htoz66tPr6tNrCRnH9ty4oGV1pYGPoEkSUqlUq1WEzgAQFaRVYCRKEdgL+5vQ85H7Q8cRXorppaG3r60qzd0bqtt2hrWb6k9t6H29It9T66tLV9Xfeal6rqtobu7FmohhOT4g8o3XzrltUdUGvqeTLlc7g8cu305AEBWkVVkFYh0AjQEkLlcvxVTS0NvNe3aFrZsq23uDhu21lZ31J55sbp8be23z/et3FBdu7nW3ZuGWghJEkpJSEIoJ6GShDT87+ra71ZXX3VQeZ/WxPACgKwiqwBZUY4AY5OG0FtNt/aELdtqnd1h49ba6k21Feuqf1jbt3xt7amXqqs31Tp7amlfCKUklJMQBvywIwKEEEISQho2d6V9NYMKAMgqQJaUI/2zX71l7aCLSFujl/noYzjIZTry9T96IYv/NITevtDVW+vsDp09tY1b0zU7EsaTa6tPr6+t7qh2dqXbTwXtf7+llIQJ/ZliR7zYPkA7b9yROBJzSDM+z9xsnOZkzB653dO9VW48ZRXH1vz+HVH/8zTX5YhyBBgxYWzpCZ3dtU1b09UdtRXrqk+9UH1ybd/T66urN9U6utNaXwhJCEkI5RCSJAy8VlkybNpIBv82OFoAALIKkD3lCBBCCGkaunvDhq21zu7apq70hU21Feuqy1+oLn+h7+n1tdUbqx1dabUvhNKA/2kZkCSSPUgb8gYAIKsATUE5AoSu3vCHF3p/+0zfr1b0Pbm276m1tVWbqh1b02othLT/zZYQSiFMDIODQjLCmahhUARJhosdAgcAIKsATUE5ArHr7g0PP9n7+X/rvH9ZT2d3/3XaQyiFkIRQ2ZEJhv36upHSxmgf3B2YM8QNAEBWAZqCcgRi9/zG6td/vuWnj3aHCaUwIeySCYamjT++D/MyT09N5A0AQFYBmoRyBKKWpmHNxtpDf+gNLaU/BotkQLAYlDaSMCRVhGHebxmYTZLh3oTpv3PiizkAAFkFyJ5yBKJWTcOW7lpHT7rL2y/JkNgx9D8Hp41df5eMfHrqLuepek8GAJBVgOwpRyBuaagOyhMjnZ469BTT4dNGMuD+Q05VHeYTvBIHACCrABlTjgC7SxvJkDCx52lj0BXgE4EDAJBVgMwpR0DaqC9tDHP2aTJ4QcnIV3ofNoIEeQMAkFWA7ClHgP7Dfjry6al1pI06P7jr8u8AgKwCNB/lCESfNPr/725PTx0xbYx0eupu00YSgivAAwCyCpA95QgwJIKM8iZMGHRy6Uinp+74t2myyx2TpLY9Zmz/b+MNAMgqQOaUIyGEkKb1VsJJTubHRqxR/ctsyEEwJ88z3yFjt6enhl0jwrCnp6Y7fkpDUkpaKqG9kkxqCVNaS/tMSlonhFUb0pUd6ba+odml+UYl062uEbNNts+z/kfPy2yT7cgT3TxduC2zeOlL/pFVxt2SJUuKkVUa8ejZziF5yX6yinIE2KPMEYacTTp82kh2vX+y84TTJIRyOWkrJ5NawuTW0vTJpQP2DYdMLx8xs3TUzPJh08OkiaWfL6/+3U97nlxf2+VxAQBkFSA7yhFgx4d4B6aNZEgW2Jk2+v9/GvoL7nIS2iaE9pYweWJpantp/31KB01PjphRPmpG+bg5yZyp5SkTk9KAJc2fF/7vw6WnNtSqqUudAQCyCtAUlCMQvWRIqhj6wd00CbXt10KrJKG1kkxqCZMnlvaZlMzcp3TIvqXDZ5aOnFk+YkZp7rTStLZSpTzio5VLyYSWZPt5g07fAwBkFaAJKEeAIWkj3eX01HKStLWE/oQxpb00c5/k4Onlw2eWjp5ROnxm+aB9S/u2l1rKLyfseFMGAJBVgCwpR4AQQhKSZPslytKkXAqt5VL/Z3GntIeZ+5QOnl4+fL/SkfuXjpxZmbtvafqkPU4YAx9R0gAAZBWgKShHgB2Xf09DuZTMnFQ+elbp8P3LR8wsHzmzdMTMykHTStPbkwmVcU0HSRL6r4ktcwAAsgqQNeUI8McvxJs1pfT/nj7hPae0HbxfaWIlaexjpiF4RwYAkFWAJqAcAfqP+0lIw6sPrrz1Va1HzSrvpUcEAJBVgCZQMgTAzhDQ1pK0tRgIAEBWAeLizBFge9rov/BYshfeJNn5ECVvyAAAsgqQPeUIMPDDtMlefNC9+4AAgKwiqwAj8LEaoH8mSPZi2NjxWNIGACCrAE0yzQDRy+L4X3L5dwBAVgGago/VNEra/73o9cz0dX9sshHLzPgol+m617/MCMLG9m+r2+sRJ0tLlixp5v2oEdtnI9Yo23nJXoxc0WxH4bw8erYzZzMv89RTT93t8VFW2WtOO+20hx56KKo9Li9/Q+Ul1UhfY+LMEWBHANhr747s8t6PN2QAAFkFyJgzR4BBoWMvJg5hAwCQVYAmoBwBQgg7vqlu7yUAV4AHAGQVoGnmGEMAhGTnyaN76/hf8lYMACCrAM1COQKEHWlj7z9a4oRVAEBWATLnYzXAXn0bJrOIAwDIKrIKMALlCDAgAeydL6/d+VaMyAEAyCpAE1COALt8W93eSjZ7/TEBAFlFVgFGoBwBMjrwSxsAgKwCNAcXZAV2XAF+ryUAUQMAkFWAZuLMEWBH5kj29vmqWV1dDQCQVWQVYCBnjgBhl6P+XggAiU/xAgCyCtBEnDkCwsbAnxoeAtIQ0rQ/cyQhNfoAgKwCZE85EkIISQO+Eqz+ZaZpmotlZrvuedlC8rJGo4SORmeOrt7QXQ21NAffjZftvpmX7TNJEvsmFP6Y1Yhl5mWOzct8GMEsJ6s0XeYvXq4o3t+k2W4hueNjNUAISQilvXHqaJqGXz2fvrApqSUmIQBAVgGahTNHgB2ZIzQqc1RroXNb+uKW8Nja9JZfps9tNtwAgKwCNBHlCIga/f+bjm/c6OlLX9gcVnemqzvCms7wXEe6ckPyuxfSZetDV1+660MDAMgqQJaUI8AfD/4vX2dPumJjWL6utvylsGxtWLUxXdUZ1m5NN3Yl3dU0TXc9N9WHGwEAWQVoAsoRYGfYeFlXgO/sSX/3Qrh/Re2Xz4bHX6w91xE2dKe1NAn913svD1l8UnIFeABAVgGagXIE2HHK6MvIG0+sq/1/v6z96+/SlRvTLdUQ0hBKSUj6/2fowyXb34fxZgwAIKsATUA5AlFL01CtJb21l3WRsyfXpTcvqX13abpua5r2L2R7zhg1bQwIOwAAsgqQIeUIRG1rb3hqXa2rZ8+P+xu60h/9rvb9/0lf3JLu+Ixusj1zDMkaobRrwvA5XgBAVgGagHIE4tXTFx5Z2Xfb0t6+WgjlJKRhD3LHr55P/31Z+kJHuj1MjPQmTEhCaWDUCCEk433VeQBAVpFVgD2hHIG49NbCus3pyo3VJ9aFpc9Xf/FU7XeraqG8h4f9zm3pw8+mv30hTZNR08ag01MH/FwSOAAAWQXImnIEim/LtrBiffX3L6TL1lb/8FK68qX0xc6weWvasS3dtC2t7vwIb39cGIsXNocnXkw39aTbP7g77KmnpWSE01OTUAoTKnucdgAAWUVWAcaHcgQKa1s1/GFd9WdP9C1ZUXtybbphS62jJ9nSF7qraTXdccjffiX2JISwB19Wt25reHFzSGtJKNfzJsyOQLPjPNVKKUxtDZWy1woAZBVZBciScgQKKA1hzab0u49uu+O3fU+tS9d3h+6+NA1JCOn278Ab+MbLzkww9q/H66mGnmqo7/TUXdNGCCENU1vDnMlhosABALKKrAJkqsjlSFL3xaXTNI12mcV7jeq/5xiO3w1YZuPU0vDk2toN9/b82/9U125N+9Kdh/+dB/4Qdjk9dcd/pWPebForYWLLcDGlVBocPkIYfCpsGo6eEWZPCZVS7rfPbJeZl3Uv3kwLzblfZHsU9uhFylSySvNnleL9DZVtPpdVlCNAoTyzIf3SfT23/7JvU9+uUWPwIX/YCDK2N2RmTgqzppSSci0dKW0MfRNmwK/OPCTMnuwVAwBZRVYBMlYyBFAkm7rCTx/rXfxo36a+sP2qY8OmjV3enElGzAS7M3tycuysML11x2eAk6TetJGGY/YP5xwRprd50QBAVpFVgIwpR6BQVm6s3b6076WuXdPG9muz7zw9dUcIGBgIkpEu4D6a1pZw+sHJnxxQ2hFiBi1gxBwzuSVcflI4cXZoMQkBgKwiqwBZs69DcXT3hd+/UH10VS2Udr102fBvwgwTCMrlUCmNIXUkIZw4J3nr8cnh05JdPga8M+4kydD3YSZVwvtfEy46Lkxv9aIBgKwiqwDZc80RKI7OnvTJtWnnljRURkgbYeS0kYQQQtvEZGLL2B508oTw1mOT9VtL33gkfXZTCOUdyxz2xNdaOGRa+IuTwv9zQjhkaiglXjQAkFVkFSB7yhEojp6+8MKW2h8vXz1i2hjycxJCCOVSMq0tTJkw5sedPSVc/ppkv/bwrUfD0jVh286PEA+ca1rCQfuEsw4Nbz02/OmBYeakUJY2AEBWkVWA5qAcgeJIQ0hryZB3QkY9PfWPR/1kYinM3TeZPGHMQaCUhDmTw6UnJifOCQ+sDA+tTJ/amGzeFkpJmNoaDpgcDp8ejpkRjp8ZDpkWZk0KrSYeAJBVZBWgmdjvoTgmlsP0SUkohTGdnrr99jTs2xaOnJ60lPfkoZMkTGsNp8wN82aEi45LOnrCtmooJ2FCJbRVwuQJYdKEMGWCc1MBQFaRVYBmpByB4pg0MTlqRtI6MekeeLJoskvi2PXGPyaPUhIOmlZ65eyXlQgqpbBfe9ivPYQQ0rF+1R4AIKvIKkBGfFsNFEdbJRwzu3z8rHKojS1thFoysy254LjSnH3GLSRIGwCArALkhXIEiiNJwuHTSm87sTyhZUjaSEZOG2kyuSWce3T5XSeVW0wJAICsAsTH7AKFsm97OP/4ygXHV0I1hDSM8MHdHRdCS5KQJlMq4fzjyp84s3TQVOMHAMgqQIxccwQKpZyEo2cmHz+rUk3DTx6r9lbD9q+hG/QmTAihmpSTcNh+yTtOLL37T0pH7pe4AhkAIKsAcVKOhBBCktQ70aZ//Fr2giwzWzGve+NMKIdXzy195s8qx80q/fB/+p5cH6p9A9JGKZQrYd+25Oj9ktcdVjrnqOSEOaX9J8V4bfbTTjvtoYceKsD+nu2+2YiZNuY1MoNJIHnfNrJdo0bsldnOXXs/U5166qlLliyRVYo3h2R7JGpE/slL+srLMiUQ5QgU08RyeOXs0px9SucdW370+eoTL6brtoRaGiZPTGZNTg7aNxw8PTl4ajJjUrJfe5hQNmAAgKwCRE05AtlrRFNbLoVZk8PMSckrZlc6e0J3NQ1pqJRDayVpbwkTKxHlDEU4AMgqsgowOuUIZKlUKoUQqtVqo5afhKmtYWpriPnr6vqHt3+oB+rr67MFAsDoB0dZRVaBWP40MwSQ5R5YKoUQarWadwwaJE3TWq02bODYvHmz8QGA0Q+OsoqsArH8aWYIIMs9sFTqv6JS496QiVz/wCZJInAAwG4NW47IKrIKRPGnmSGADCVJUqlUgtMmG6Z/YCuVyqDLeler1XXr1hkfABho3bp1g0oQWUVWgUgoRyBjra2tIYSuri5D0Qj9A9s/yAM9/fTT27ZtMz4AMNC2bduefvppWUVWgQgpRyBj7e3tIYStW7caikboH9j+QR7o8ccfNzgAMNTQQ6SsIqtADJQjkLGJEyeWSqW+vj5nq467/lEtlUoTJ04c9KuHHnrI+ADAUEMPkbKKrAIxUI5AxpIkaWtrCyF0d3cbjfHVP6RtbW2DPsQbQrjnnnuMDwAMNfQQKavIKhAD5Qhkb/LkySGELVu2GIrx1T+k/cM7UEdHxyOPPGJ8AGCoRx55pKOjQ1aRVSA2yhHIXmtra1tbW5qmhmJ8pWna1tY29Apnixcv7u3tNT4AMFRvb+/ixYtlFVkFYqMcgaYwbdo0g7DXBvbWW281MgAwkm9/+9uyiqwCsakYghBC/S340E8DWmZ+ZTVKSZL86le/Oumkkwbe2NLS0v9pXsZRW1tbS0vLoBt//etf33///Vlt841YZrYzg2NHnPMnjm7mw2Z7jRoxSoPIKnstq4QQ7rvvvqy2On+bNP/MkO3zLDBnjkAGk+mCBQuG3j5lyhSDM76GHdIFCxY4TgDAeB1YMaRQDMoRyMDdd9999913D94bS/bH8Z7ghhvSoSMPAOzxgRVDCgXZHw0BZOLqq692/gIAAEAzUI5ANpYuXbpo0SLjAAAAkDnlCGTmox/96JNPPmkcAAAAsqUcgcxs2LDhggsu2LRpk6EAAADIkK/yhSwtW7bsne98509+8pNyuTz0t7VabfPmzV1dXSGEJEkmTZrU2tpaqdhtQwihr6+vu7t7y5Yt/ZduaWtrmzJliquaAcDeJKvIKlAYSYEvCVm87+gu3neJG6V+V1111Q033DDSb3t7ezds2NAfO0IIlUqlvb29ra2tUqmUy+Vsv+N9b0rTtFqt9vX1dXV1bd26ta+vr//2tra2adOmtbS0ZLglZz4yGW7zjZiTG7HuxTseFcnq1av7f5gzZ050OSziDGA+LNKcIKuMb1bJdraR5CUl5YjAYZmm1CxH6aqrrvr85z8/7Pkj/bq7uzs7O7u6umq12sDbS6VS4WNHf9QYuuJtbW2TJ09ubW3N/MDjjwGHfOWIckRWMR+aE2SV8coqyhHliHJEOSJwKEeiHqX58+ffdtttU6dOHf2Z9PT0bN26tbu7u6+vL7b5LkmSSqXS2tra3t4+ceLEPRtt5YhDvnJEOSKrKEeUIw19FWSVl5lVlCPKEeWIckTgUI7EPkrz5s274447jjrqqDqfVW2Hwk9VpR1e/naoHHHIV44oR2QV5YhyZK+9IrKKckQ5IinlhaslQRNZtmzZKaeccuONN77rXe/a7fyYJEm5XB7lkzgAANn+QS6rAHnhasnQXDZs2HDZZZe9+tWvvvvuu40GAADAXuDMkRDycwJqtid6Fe/09WyX6SS38fXrX/96wYIF9TRKeTkNshGKdwp9XvZN+zvNub0V7+iWlwyQlzRLnMfBvPwNlZfZxjyfI84cgWZ31llnffOb3+zo6DAUQ3V0dHzzm98866yznGsDADRzVjEU0ORckHVs8vK+a/FeVhfRbGlpOfnkk88+++xTTz31mGOOOeyww+L8BG+1Wn366acff/zxhx566J577nnkkUd6e3sz3zuKt78X+wsXY5s/m1/MF2SNOSlJC1klT7NcVlnFuavNvyXHfNlaSSkoR5ph4xbuxZ09WPcJEybMnDlz8uTJU6ZMqVS2fz5uyZIl4/48TzvttGYYrr6+vs2bN3d2dr744ovbtm1TJRR7jfKybzJelCNxJiVpoUh/UjZCtgmk/ky183nuNqsoR5p/S1aORJ6UlCPZb9zCvbgT20GieH/6KkdsIbwcypE4k5K0UKS0ULxXU04znsVYd+XImLjmCAAAABA15QgAAAAQNeUIAAAAEDXlCAAAABA15QgAAAAQNeUIAAAAEDXlCAAAABA15QgAAAAQNeUIAAAAELVKgdctTdNxX2aSJBk+z/ofvRHPM9uRz3Y8s92Wsh3P4o18tvt7tvKyzWe71RVv5CnGXhnzujdiv8jLkT3mLSQvo1S8/FO8v01izhWMiTNHAAAAgKgpRwAAAICoKUcAAACAqClHAAAAgKgpRwAAAICoKUcAAACAqClHAAAAgKgpRwAAAICoKUcAAACAqClHAAAAgKgpRwAAAICoKUcAAACAqClHAAAAgKhVDEGDpGla5z2TJMnw0Ruh/jWq/3lmu0aNWPfiPbr93etejPnTfkTet/a8HDEb8Tzzkr7ykv3Mh81/JMp2f892q2vEKOVlm7e/N4gzRwAAAICoKUcAAACAqClHAAAAgKgpRwAAAICoKUcAAACAqClHAAAAgKgpRwAAAICoKUcAAACAqClHAAAAgKgpRwAAAICoKUcAAACAqClHAAAAgKgpRwAAAICoVQzBmKRpmotlJkmSi1FqxPPMy3g24nnmZZtvhGxfo/ofPdtlNmI863/0bGeGmOdkYpu7sp2Ripe+6l/3vOzpMc+xednmJSV/xZAJZ44AAAAAUVOOAAAAAFFTjgAAAABRU44AAAAAUVOOAAAAAFFTjgAAAABRU44AAAAAUVOOAAAAAFFTjgAAAABRU44AAAAAUVOOAAAAAFFTjgAAAABRU44AAAAAUasUeN2SJMnF80zTNBfLrH888zLyjRjPRoxS8baQRoxnI9Yo2/HMy1zXiEfPyxaSl+2T2I4vjVhmXta9eIku2zlWko/zdS9ekvd3LnVy5ggAAAAQNeUIAAAAEDXlCAAAABA15QgAAAAQNeUIAAAAEDXlCAAAABA15QgAAAAQNeUIAAAAEDXlCAAAABA15QgAAAAQNeUIAAAAEDXlCAAAABA15QgAAAAQtYohyJEkScZ9mWmajvs9G7FG9T96tstsxMg3Yo2y3eqK9xplu+55mUPyMkrF24uJ7cie7f4b87GgeHNsts+zESOf7R4X87EgL0neUThyzhwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAolYxBA2SpmkulpkkScGeZyMevRGyXSOve1ajVLwZLNttqRFbSCOWmZd5iWKkhbzMXdnulXkZz2zXPS9H9mzn2LzscbbkrEYp222+eH9DNZQzRwAAAICoKUcAAACAqClHAAAAgKgpRwAAAICoKUcAAACAqClHAAAAgKgpRwAAAICoKUcAAACAqClHAAAAgKgpRwAAAICoKUcAAACAqClHAAAAgKgpRwAAAICoVQzBmKRpOu7LTJJk3B+9/mVmu+6NWGa2I5/t8yzeyBdvlOp/ntlun40Yz+JtIXmZQ2hm2e5r2eaKmPNPzEeNvLya2e6bRt4RoRh7ce44cwQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACIWqXA65amabTPsxHLTJIk2i2k/nVvxDJj3jeLN/LZ7pvZjnwjZPs863/0vIwnsko8W2a2R436Hz3b51m840vxjm7FS/KyChly5ggAAAAQNeUIAAAAEDXlCAAAABA15QgAAAAQNeUIAAAAEDXlCAAAABA15QgAAAAQNeUIAAAAEDXlCAAAABA15QgAAAAQNeUIAAAAEDXlCAAAABA15QgAAAAQtUqB1y1JEi/wbqVpmotHb8Srme0yG7Hu2S4zLyNvtmn+Ucp2XsrL/ImsIqt4nsXekvNy1Mj2eRYvS8f8ahbvr63cceYIAAAAEDXlCAAAABA15QgAAAAQNeUIAAAAEDXlCAAAABA15QgAAAAQNeUIAAAAEDXlCAAAABA15QgAAAAQNeUIAAAAEDXlCAAAABA15QgAAAAQNeUIAAAAELWKIQghpGlasDVKkiQXo5Tt88zLKDViPLN9NRvxGjVimdk+el62eXsHyCrNkwHktOY/vuTlmNWIR8/2SFS89GWmlX/GnTNHAAAAgKgpRwAAAICoKUcAAACAqClHAAAAgKgpRwAAAICoKUcAAACAqClHAAAAgKgpRwAAAICoKUcAAACAqClHAAAAgKgpRwAAAICoKUcAAACAqClHAAAAgKhVDMGYJEmS4aOnaZqLda//edZ/z/ofvRGvUSOeZ7ave15ezeLtR3nZ5vMyK+ZlrmvEMsEcu3cePS97erZzV14Ub92Ll3tlFTLkzBEAAAAgasoRAAAAIGrKEQAAACBqyhEAAAAgasoRAAAAIGrKEQAAACBqyhEAAAAgasoRAAAAIGrKEQAAACBqyhEAAAAgasoRAAAAIGrKEQAAACBqyhEAAAAgahVDQC6kaVrnPZMkyXCZjVijbDViPLN93bN9jbIdz0aMUsx7cbbjCeT3ONiIZWZ7FI45q+Ql1fg7Is4MkO28lDvOHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiVjEE1ClN0zrvmSRJLpbZiHWvX/1rlBeNWKNGLLMRW11e9qO8bMnZvkZADEeivMyHxTsSFS+jFi+f5yUh5yVT5WVmIDhzBAAAAIiccgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIiacgQAAACImnIEAAAAiJpyBAAAAIhaxRCMSZqmBqHJRz5JEutu72jaka//no0Yz5gf3byEI6Z1z+OjN2LmjPlYEHOmcmzNavuM+dXMHWeOAAAAAFFTjgAAAABRU44AAAAAUVOOAAAAAFFTjgAAAABRU44AAAAAUVOOAAAAAFFTjgAAAABRU44AAAAAUVOOAAAAAFFTjgAAAABRU44AAAAAUVOOAAAAAFGrGIIQQpIkBmEcpWmai5FvxPOsf5mN2D7zskYx75vZjme2I5/tzJDtyOfldUdWwRbSPFklL8esmF/34r2ajXj0vCT5vPx10FDOHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiVinwuqVp6gX2GhXgeTbi0Y28Pc7zBFs7cWYAo2T7tEZ5T90x/3XQUM4cAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKKmHAEAAACiphwBAAAAoqYcAQAAAKJWMQTQtNasWfPggw+uXr161Q6dnZ3Tp0+fPXv2rFmzZs+effrpp5900kk5Xbve3t5HH3106O2zZ88+5JBDvPoAIKvIKsBeoxyBplOr1e69995Fixb97Gc/q1arg367cuXKgf958MEHv+Utb3nb2952xBFH5Gs1H3zwwXe/+91Dbz/99NNvu+02mwEAyCqyCrDX+FgNNJfFixefdtpp733ve++6666haWOolStX3nTTTWefffY//MM/dHd3G0AAQFYBGCvlCDSL3t7ea6655qqrrlq1atVY/22tVvva1772xje+8ZFHHjGSAICsAjAmyhFoCmvXrn3729/+7W9/++Us5KmnnnrHO95x//33G08AQFYBqJ9yBLK3efPmt771rb/85S9f/qJ6e3uvuOKK3/72t0YVAJBVAOqkHIHs/Z//83+effbZ8Vra1q1bL7vssj043xUAQFYB4uTbaiBj//Ef/3H77bePfp8TTjjhjDPOOPTQQ/fbb7+NGzc+/vjj//Zv/zZKRnnppZcWLlz4xS9+0fACALIKwG4pRyBL69evX7BgwSh3OPHEE6+++uozzjhj0O3XXnvtt771reuuu26kq8QvXrz4L//yLw877DCDDADIKgCjU45AlhYtWrR+/fqRfnv22Wd//etfb21tHfa3733ve48++ugPfvCDGzZsGPrbWq22cOHCm266qZ6n0dXVtWbNmtWrV69Zs6ZSqcyZM+eAAw6YNWtWpbLnU0RPT89zzz23cuXKdevWzZ07d968edOmTRvHoevp6Xn++efXr1+/bt26zs7OyZMnz5gxY8aMGQceeOCECRNsWgAgq8gqQP2UI5ClO+64Y6RfnXXWWbfccktLS8so//y000778Y9/fM4553R3dw/97V133VWr1UqlES8ttG7dusWLF99+++3Lly8f+tskSU4++eR3vOMdb37zm9vb2+tfqQcffPCrX/3qL37xi0G3z549+4wzzrjmmmv222+/PR6xzs7Of/3Xf/3Zz372X//1X8OudXt7+5lnnnnuueeef/75I2U1AEBWkVWAXaaUNE2NAmTi8ccfP+ecc4b9VWtr67333nvggQfWs5xPfvKTixYtGvZXd91117HHHjv09o6Ojk9/+tN33HFHX1/fbpc/adKkK6644uMf/3i5XB79nmvXrv3ABz7wq1/9apT77Lvvvtddd93FF1983333vfvd7x56h9NPP/22224benutVrvtttu+8IUvrFu3rp5hmTt37nXXXTd//nxbGjS51atX9/8wZ84cowGyiqwCZMK31UBmRnkr5sorr6wzbYQQLr/88pF+tXTp0qE3PvbYY29605t+9KMf1ZM2Qghbtmz58pe/fOmll7744ouj3O3ZZ5+96KKLRk8bIYSNGzd+/OMf/9KXvjSmsdq2bdvll1++YMGCOtNGCOG55557//vf/zd/8ze2NACQVWQVYHTKEcjMnXfeOeztSZL8xV/8Rf3LOeqoo84888xhf/X73/9+0C2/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OQJZuvjii0844YRRDrfz58+//vrrhx5En3/++fe///1f+tKXRvq3bW1tH/7wh3f+58EHH/zqV7962Hvedttt3/3ud4fe/qlPfeqxxx4b9p9ccMEFpdL22eOUU05pb28f9m6//vWvP/jBD3Z1dQ28cdOmTZdddlmd1y0b6frzv/nNb4be+Pzzz3/iE5+wUQGArCKrAGPlmiOQ6R5YqfzzP//zeeed19PTM+wdOjs7v/KVr9xyyy2vfOUrDz300BkzZmzcuPGxxx4b9og70OWXXz5jxoyBt1x44YUjnTu6YMGCpUuXfuhDHzr88MNrtdpvfvObhQsX3nvvvSMt/MILL9z584QJE173utfdddddw97z7rvvfu1rX/u+973v0EMPDSEsW7bs1ltv7ejoqHN85s6dO+wHiT/5yU9OnTr19a9/ff9/9vb2PvTQQx/72MdefPFFGxUAyCqyCjBWSZqmRgGy9Y1vfONv//Zvx3GB8+bN+9GPfjRlypSBN3Z1dZ133nm7/da63frzP//zr3/96wNvWbJkydvf/vbxevKnn376bbfd1v/z1Vdf/b3vfW+kex599NGHH3742rVr//d//3ekxLbTP/3TP73rXe+ysUET2nk1gZGuCwDIKrIK0Gg+VgPZu+KKK84555zxWtrBBx+8aNGiQWkjhNDW1vaVr3xlpJM/6zR79uzrr79+0I2nnXbaeeed14iRGT0iPPHEE3feeeejjz6627QBAMgqsgowCuUIZC9JkltuueXKK698+YuaOXPmokWL9t9//2F/+4pXvOKTn/zkHi+8XC7feOON++6779BfffrTn25raxvT0i644ILd3ufEE08866yzbCEAIKvIKkBDKUegKZTL5Wuuuebmm28e62F7oPPPP/+uu+7q/8TsSD7wgQ8sXLiwtbV1rAufPXv2D37wg9NOO23Y3x500EHf/e53h74FNJL58+fXeXbrTTfdNPoaDXTFFVe8853vtDkBgKwiqwBjohyBJnL++ef/+Mc/vvDCCydMmDDWNHDLLbfcfPPNgy5sNqxLLrnkjjvuOOKII+pf/hlnnHHnnXfu/Eq8Yb3mNa9ZvHjxzJkzd7u0Sy+9dKTv5Btq3333vf32208//fTR79bS0vKhD33oU5/6lK0IAGQVWQUYK+UINJdjjjnmxhtv/OUvf/mZz3xmt5lg8uTJb3vb22699dYlS5a88Y1vrP9Rjj322HvuuWfRokXnn3/+KOFm6tSp73vf+376058uWrRov/322+1ijz/++AceeOCzn/3sAQccMNLa/fCHP/z85z8/ZcqUkb5Ub+jtc+bM+d73vrdw4cJTTjll6P0rlcr8+fPvueeea6+9tlwuj/R21st5mwsAkFVkFSg231YDTW3VqlWrVq16/vnnV61atXr16tbW1lqtNmvWrFmzZs2ePfuEE07Yg5NOB9m0adNTTz21evXqVatWbdu2raura8aMGXPmzJkzZ87RRx89ceLEPVhmX1/fY489tnLlypUrV4YQJk6cOG/evHnz5tWTWka3Zs2ap556as2aNS0tLZVK5aijjjr00EMrFd9KDjnm22pAVpFVgMwpRwCALClHAIDM+VgNAAAAEDXlCAAAABA15QgAAAAQNeUIAAAAEDXlCAAAABA15QgAAAAQNeUIAAAAEDXlCAAAABA15QgAAAAQNeUIAAAAEDXlCAAAABA15QgAAAAQNeUIAAAAEDXlCAAAABA15QgAAAAQNeUIAAAAEDXlCAAAABA15QgAAAAQNeUIAAAAEDXlCAAAABA15QgAAAAQNeUIAAAAEDXlCAAAABA15QgAAAAQNeUIAAAAEDXlCAAAABA15QgAAAAQNeUIAAAAEDXlCAAAABA15QgAAAAQNeUIAAAAEDXlCAAAABA15QgAAAAQNeUIAAAAEDXlCAAAABA15QgAAAAQNeUIAAAAEDXlCAAAABA15QgAAAAQNeUIAAAAEDXlCAAAABA15QgAAAAQNeUIAAAAEDXlCAAAABA15QgAAAAQtf8f3kPTtrCkQvUAAAAASUVORK5CYII=' };

// 抓不到图时的老路：给 Telegram 一条图片地址，让它自己去下
const DONATE_PAIRS = [
  ['https://cdn.jsdelivr.net/gh/Wow-CaiCai/Coda@main/site/assets/donate-wechat.png',
    'https://cdn.jsdelivr.net/gh/Wow-CaiCai/Coda@main/site/assets/donate-alipay.png'],
  ['https://raw.githubusercontent.com/Wow-CaiCai/Coda/main/site/assets/donate-wechat.png',
    'https://raw.githubusercontent.com/Wow-CaiCai/Coda/main/site/assets/donate-alipay.png'],
];

// CarPlay 说明：群友反复问「支不支持 CarPlay」，文案只留这一份，按钮、关键词、私聊都取它
const CARPLAY_TEXT = `📢 关于本音乐 App CarPlay 相关说明

1、官方原生 CarPlay 规则
苹果原生 CarPlay 音频扩展，正常要求应用上架 App Store 走官方审核，普通自签证书打包的 IPA，默认不支持直接出现在车机 CarPlay 列表。

2、巨魔（TrollStore）版本说明
计划后续单独提供巨魔专用 IPA 尝试适配 CarPlay；但不是写了就一定稳定可用，还受系统版本、CarPlay校验机制影响，属于探索性功能，不保证全版本、所有车型都正常。

3、其他方案（第三方插件）
也有越狱/巨魔插件可以强制把任意 App 投射到 CarPlay（例如 OpenAnyApp 这类），属于第三方破解方案，不属于本软件官方支持范围，稳定性、安全风险自行承担，我们不提供该插件的教程与技术支持。

4、CarPlay功能自行研究，可以群内交流，但请勿反复询问是否适配和相关bug`;

// 灵动岛说明：自签包跳不过去是证书限制，问的人一样多，文案同样只留这一份
const ISLAND_TEXT = `📢关于灵动岛：
灵动岛无法跳转coda是自签限制，和软件无关。（如果跳转全能签，也是全能签自己的问题）

⬇️自签软件如何强行灵动岛跳转？
可以在签名coda时，修改bundle ID为你自己的证书里的专属bundle ID，然后安装即可。

部分签名软件点击证书详情就能看到bundle ID，找不到的把自己的证书文件发给ai分析

图文教程点击链接https://t.me/c/5717500651/4522/4918

（感谢群友zhay 分享的方法👏）`;

// 音源卡：一条音源一个按钮，标题就是文件名；越往下越新，群里新发的自动接在后面
const AUDIO_TEXT = `🎵 音源文件

按钮就是文件名，越往下越新，挑一个点开。
装法：Coda → 设置 → 自定义源管理 → 本地导入，选 .js（拿到 zip 先解压）
一个包里多个源就逐个导入；没声音、搜不到歌就换一个。
这些是群内消息，要用群里的账号才打得开。`;

// ---------------- 群里发的音源，自动进卡 ----------------
// 以前加一条音源得改代码重发版；现在群里有人发 .js（音源本体）或名字带「源」的 zip，
// 记一条进 KV，音源卡上的那一个按钮自动跟到最新。只认真文件：文本里贴 .js 链接不算，
// 否则谁都能拿一句话蹭一个按钮上去。
const AUDIO_AUTO_KEY = 'meta:audio_auto';
// 卡面最多 8 个按钮（一行两个）：再往上加就翻不动了，新的进来把最老的顶掉
const AUDIO_AUTO_MAX = 8;

/**
 * 音源卡：一条音源一个 key（`audio-auto:<msgId>`，metadata 里带 {name, kind, at, url, fromId, fromName}）。
 *
 * 原来整张卡是一个 JSON 数组，读出来 unshift 再写回。两个人同时发 .js 的时候，
 * 后写的会把先写的那张整卡盖掉 —— 先发的那个人明明收到了「已接在卡最后」，
 * 卡上却没有他的按钮。一条一条写之后，各写各的。
 *
 * 旧数组（`meta:audio_auto`）不删，读到空卡时迁一遍。
 */
const AUDIO_AUTO_PREFIX = 'audio-auto:';

async function audioAutoList(env) {
  if (!env || !env.STATS) return [];
  try {
    let list = [];
    const res = await env.STATS.list({ prefix: AUDIO_AUTO_PREFIX, limit: AUDIO_AUTO_MAX + 20 });
    for (const k of ((res && res.keys) || [])) {
      const msgId = Number(String((k && k.name) || '').slice(AUDIO_AUTO_PREFIX.length)) || 0;
      if (!msgId) continue;
      const md = (k && k.metadata) || {};
      if (!md.url) continue;
      list.push({
        msgId,
        url: String(md.url),
        kind: String(md.kind || 'js'),
        name: String(md.name || '音源'),
        at: Number(md.at) || 0,
        fromId: Number(md.fromId) || 0,
        fromName: String(md.fromName || ''),
      });
    }
    list.sort((a, b) => b.at - a.at);   // 新的在前
    if (!list.length) {
      const raw = await env.STATS.get(AUDIO_AUTO_KEY);
      const legacy = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(legacy) || !legacy.length) return [];
      for (const item of legacy) {
        if (!item || !item.msgId || !item.url) continue;
        const rec = { ...item, msgId: Number(item.msgId), at: Number(item.at) || Date.now() };
        list.push(rec);
        try {
          await env.STATS.put(AUDIO_AUTO_PREFIX + rec.msgId, '1', { metadata: audioMeta(rec) });
        } catch { /* 迁不动下次再来 */ }
      }
      list.sort((a, b) => b.at - a.at);
    }
    return list.slice(0, AUDIO_AUTO_MAX);
  } catch { return []; }
}

function audioMeta(rec) {
  return {
    url: String(rec.url || '').slice(0, 200),
    kind: String(rec.kind || 'js').slice(0, 8),
    name: String(rec.name || '音源').slice(0, 40),
    at: Number(rec.at) || Date.now(),
    fromId: Number(rec.fromId) || 0,
    fromName: String(rec.fromName || '').slice(0, 32),
  };
}

/** 用 list 覆盖卡面：写进来的都写，不在里面的删掉（`ao:del` 移除也走这里） */
async function audioAutoSave(env, list) {
  if (!env || !env.STATS) return false;
  const keep = (list || []).slice(0, AUDIO_AUTO_MAX);
  const keepIds = new Set(keep.map((x) => String(x.msgId)));
  try {
    for (const rec of keep) {
      await env.STATS.put(AUDIO_AUTO_PREFIX + String(rec.msgId), '1', { metadata: audioMeta(rec) });
    }
    const res = await env.STATS.list({ prefix: AUDIO_AUTO_PREFIX, limit: AUDIO_AUTO_MAX + 20 });
    for (const k of ((res && res.keys) || [])) {
      const name = String((k && k.name) || '');
      const id = name.slice(AUDIO_AUTO_PREFIX.length);
      if (id && !keepIds.has(id)) {
        try { await env.STATS.delete(name); } catch { /* 下次再删 */ }
      }
    }
    return true;
  } catch { return false; }
}

/** 卡面只有 8 格：多人同时加的时候，把最旧的顶掉（每个人只删自己认为最旧的那条，删不干净也不会丢新的） */
async function audioTrim(env) {
  const list = await audioAutoList(env);
  if (list.length <= AUDIO_AUTO_MAX) return;
  for (const rec of list.slice(AUDIO_AUTO_MAX)) {
    try { await env.STATS.delete(AUDIO_AUTO_PREFIX + String(rec.msgId)); } catch { /* 下次再删 */ }
  }
}

/** 像不像音源：.js 一律算；zip 得文件名带「源」或者他配了说明，免得把插件包也收进来 */
function audioSourceCandidate(message) {
  const doc = message.document || {};
  const name = String(doc.file_name || '');
  if (!name) return null;
  const low = name.toLowerCase();
  const said = String(message.caption || message.text || '');
  if (/\.js$/i.test(low)) return { kind: 'js', name };
  if (/\.zip$/i.test(low) && (/源/.test(name) || /音源|源文件|src/i.test(said))) {
    return { kind: 'zip', name };
  }
  return null;
}

/** 收一条：同一 msgId 只记一次，新的排前面，超上限顶掉最旧 */
async function audioAutoAdd(env, message, item) {
  const msgId = Number(message.message_id) || 0;
  if (!msgId) return null;
  const from = message.from || {};
  const rec = {
    msgId,
    url: msgDeepLink(msgId),
    kind: item.kind,
    name: item.name.slice(0, 40),
    at: Date.now(),
    fromId: from.id || 0,
    fromName: from.username ? `@${from.username}` : (from.first_name || ''),
  };
  try {
    // 同一条消息（webhook 重投）写的是同一个 key，天然只算一次
    if (await env.STATS.get(AUDIO_AUTO_PREFIX + msgId)) return null;
    await env.STATS.put(AUDIO_AUTO_PREFIX + msgId, '1', { metadata: audioMeta(rec) });
  } catch { return null; }
  await audioTrim(env);
  return rec;
}

async function audioListKeyboard(env) {
  const auto = await audioAutoList(env);   // 新的在前
  const rows = [];
  // 一行一个：文件名长（coda音源更新-261219（包）.zip 这种），并排两个会被截成「coda音源更新-2…」
  const buttons = auto.length
    ? auto.slice().reverse().map((item) => ({ text: String(item.name || '音源'), url: item.url }))
    // KV 还是空的（刚装、或被人清过）：退回写死的那两条
    : (AUDIO_SOURCES || []).filter((item) => item && item.url)
      .map((item) => ({ text: String(item.name || item.label || '音源'), url: item.url }));
  buttons.forEach((button) => {
    const text = button.text.slice(0, 44).trim() || '音源';
    rows.push([{ text, url: button.url }]);
  });
  rows.push(BACK_ROW);
  return { inline_keyboard: rows };
}

/** 群里发来音源：入卡（自动成为卡上最新那条）、告诉他一声、给管理员一个撤回按钮 */
async function maybeTrackAudioSource(message, env) {
  const chat = message.chat || {};
  if (!chat.id || chat.type === 'private') return false;
  if (!env.TG_BOT_TOKEN) return false;
  const item = audioSourceCandidate(message);
  if (!item) return false;
  const from = message.from || {};
  // 一个人一天最多往音源卡上加一条：卡面只有 8 格，
  // 谁都能连发 .js 的话，一排按钮会被一个人的文件整排顶掉，主人的私聊还会被连着刷。
  // 主人自己不受限（他要换音源是正事）。
  const who = String(from.id || '');
  const quotaKey = who && who !== String(env.ADMIN_CHAT_ID || '') ? `audio-add:${who}` : '';
  if (quotaKey && await cached(quotaKey)) {
    await sendEphemeral(env, chat.id, from.id,
      '🎵 这个号今天已经加过一条音源了。\n卡面就 8 格，明天再来；急用的话直接把文件私聊发给主人。');
    return true;
  }
  const rec = await audioAutoAdd(env, message, item);
  if (!rec) return false;
  if (quotaKey) await remember(quotaKey, 86400);

  await sendEphemeral(
    env, chat.id, from.id,
    `🎵 收到了，「${rec.name}」已经接在音源卡最后。\n点「🎵 音源」就能跳回这条。`,
  );
  if (env.ADMIN_CHAT_ID && String(from.id) !== String(env.ADMIN_CHAT_ID)) {
    await sendMessage(
      env, String(env.ADMIN_CHAT_ID),
      [
        '🎵 群里有人发音源，已自动加进音源卡',
        `谁：${rec.fromName || rec.fromId}`,
        `文件：${rec.name}`,
        '按钮已接在音源卡最后（标题就是文件名）',
      ].join('\n'),
      false, null,
      { inline_keyboard: [[{ text: '🗑 从音源卡撤掉', callback_data: `ao:del:${rec.msgId}` }]] },
      true,
    );
  }
  return true;
}

// Coda 原版：正式版 / 测试版各指一条群消息，同样是 KV 说了算，作者发新版自动跟上
const ORIGINAL_MSG_KEY = 'meta:original_msg';          // { stable: {...}, beta: {...} }
const ORIGINAL_UID = '7927277791';                     // 糖纸 包不住的甜（原版作者），只有他发的算原版
const ORIGINAL_DEFAULT = {
  stable: { msgId: 16615, url: 'https://t.me/c/5717500651/16615' },
  beta: { msgId: 19138, url: 'https://t.me/c/5717500651/19138' },
};

const ORIGINAL_TEXT = `🎧 Coda 原版

作者自己发的原版，不掺群友改动。

正式版：日常用，稳定。
测试版：新功能先上，可能崩、可能闪退，介意就别装。

按钮每次都指向作者最新发的那条，不用自己翻历史。`;

/** 原版卡上的两个按钮：正式版在上，测试版在下；链接全从 KV 读，改了链接不用重发卡 */
async function originalKb(env) {
  const map = await readOriginalMap(env);
  const rows = [];
  if (map.stable && map.stable.url) rows.push([{ text: '最新正式版', url: map.stable.url }]);
  if (map.beta && map.beta.url) rows.push([{ text: '最新测试版', url: map.beta.url }]);
  rows.push(BACK_ROW);
  return { inline_keyboard: rows };
}

// 群友二改版：每个作者一个按钮，指到哪条由 KV 说了算，换链接不用重发置顶卡
const MODIFIED_MSG_KEY = 'meta:modified_msg';          // { "<slot>": {url,msgId,at,fromId,fromName,file} }
const MODIFIED_AUTHOR_KEY = 'meta:modified_author';    // { "<uid>": {slot,name,at} }
const MODIFIED_NOTE_KEY = 'meta:modified_note';        // { "<slot>": {at,msgId,url,brief,ver} } 作者发过的文字说明
const MODIFIED_PLAT_KEY = 'meta:modified_plat';        // { "<slot>:<plat>": {url,msgId,at,fromId,fromName,file} }
const MODIFIED_LINK_KEY = 'meta:modified_link';        // { "<uid>_<msgId>": {url,at} } 作者只发链接时，等他自己点确认

// 作者发链接说更新的两种形态：
//   ① t.me 的消息链接（含论坛群 /c/<群>/<话题>/<消息>）
//   ② GitHub Release（他把自己那份二改版放自己仓库里发版，本群只丢一条 release 链接）
const MODIFIED_TG_LINK_RE = /https?:\/\/t\.me\/(?:c\/\d+|[A-Za-z0-9_]{4,})\/(?:\d+\/)?\d+/i;
const MODIFIED_GH_RELEASE_RE = /https?:\/\/(?:www\.)?github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/releases(?:\/(?:tag|latest|download)[^\s)]*)?/i;

// 作者贴自己仓库里任意一条链接（安全公告页、commit、tag、仓库首页）也算在发版：
// 这些页面本身不是下载入口，所以目标折算成该仓库的 Releases 页
// 正文里可能只写了 github.com/... 不带 https://（Telegram 自己会给它加链接），所以协议可选
const MODIFIED_GH_REPO_RE = /(?<![\w./-])(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(\/[^\s)）]*)?/i;
// github.com 自己的功能页，不是某个仓库
const GH_RESERVED_OWNER = /^(topics|search|marketplace|sponsors|orgs|users|settings|features|pricing|login)$/i;

/** 正文里第一条指向某个仓库的 GitHub 链接（含路径），认不出返回 null */
function modifiedGhRepoLink(text) {
  const m = String(text || '').match(MODIFIED_GH_REPO_RE);
  if (!m) return null;
  const owner = m[1];
  const repo = m[2].replace(/\.git$/i, '');
  if (GH_RESERVED_OWNER.test(owner) || !repo) return null;
  return { url: `https://github.com/${owner}/${repo}`, owner, repo, path: (m[3] || '').toLowerCase() };
}

/** 这个仓库是不是这位作者自己登记的：不是就不算他的发版 */
function slotOwnsRepo(slot, repoLink) {
  const repos = (slot && slot.repos) || [];
  const want = `${repoLink.owner}/${repoLink.repo}`.toLowerCase();
  return repos.some((r) => String(r).toLowerCase() === want);
}

/** 仓库的 Releases 页：告警页 / commit / 仓库首页都折算到这里，永远是最新的下载口 */
function repoReleasesUrl(repoLink) {
  return `https://github.com/${repoLink.owner}/${repoLink.repo}/releases`;
}

/** 仓库名或正文里带 android / windows 就能定平台，定不出来就交给作者自己看 */
function platFromRepoHint(slot, repoLink, text) {
  const plats = (slot && slot.plats) || [];
  if (!plats.length) return null;
  const hay = `${repoLink.owner}/${repoLink.repo} ${text}`.toLowerCase();
  if (plats.includes('android') && /android|安卓|apk/.test(hay)) return 'android';
  if (plats.includes('windows') && /windows|win64|win32|exe|msi/.test(hay)) return 'windows';
  return null;
}

/** 正文里那条能当「新版」的链接：必须同时有更新字样或版本号，闲聊里随手贴的链接不认 */
function modifiedLinkTarget(text) {
  const said = String(text || '');
  if (!said) return null;
  // GitHub Release 本身就是「发版」这个动作，不用再要求写更新日志
  const gh = said.match(MODIFIED_GH_RELEASE_RE);
  if (gh) return gh[0];
  // 群里那条 t.me 链接只是「指路」，得配一句更新说明或版本号才算
  const tg = said.match(MODIFIED_TG_LINK_RE);
  if (!tg) return null;
  if (!MODIFIED_NOTE_RE.test(said) && !MODIFIED_VER_RE.test(said)) return null;
  return tg[0];
}

/** 链接更新的待确认表：过一天自动清掉，免得一直堆在 KV 里 */
async function readModifiedPending(env) {
  try {
    const raw = await env.STATS.get(MODIFIED_LINK_KEY);
    if (!raw) return {};
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return {};
    const now = Date.now();
    const out = {};
    for (const [key, value] of Object.entries(data)) {
      if (value && Number(value.at) && now - Number(value.at) < 24 * 3600 * 1000) out[key] = value;
    }
    return out;
  } catch {
    return {};
  }
}

/** 跨平台版本的叫法：按钮、卡片、询问卡统一从这里取，别再各处手写 */
const MODIFIED_PLATS = {
  android: { label: '安卓版' },
  windows: { label: 'Windows 版' },
};

// 文件名怎么认平台。iOS 只认 ipa；安卓认 apk/xapk；Windows 必须带 windows/x64 这类字样，
// 否则群里随便一个 .zip（插件包、素材包）都会被当成 Windows 安装包
const MODIFIED_PLAT_RULES = [
  ['ios', /\.(ipa|tipa)$/i],
  ['android', /\.(apk|apks|xapk)$/i],
  ['windows', /(windows|win64|win32|x64|x86_64)[^/]*\.(exe|msi|zip|7z)$/i],
  ['windows', /\.(exe|msi)$/i],
];

function modifiedPackPlat(fileName) {
  const name = String(fileName || '');
  if (!name) return null;
  for (const [plat, re] of MODIFIED_PLAT_RULES) {
    if (re.test(name)) return plat;
  }
  return null;
}

/** 二改版的各个作者：key 只在本文件里用，按钮文字统一是「昵称二改版」，不额外加符号 */
const MODIFIED_SLOTS = [
  {
    key: '7obu',
    who: '7obu',
    defaultUrl: 'https://t.me/c/5717500651/25193',
    hint: /7obu/i,
  },
  {
    key: 'robinson',
    who: 'ℛℴ𝒷𝓈ℴ𝓃',
    defaultUrl: 'https://t.me/c/5717500651/25496',
    hint: /robinson|ℛℴ𝒷𝓈ℴ𝓃|罗宾逊/i,
    // 这位作者同时发安卓版和 Windows 版：点他这行不是直跳，先开他自己的面板，
    // 面板里 iOS / 安卓 / Windows 各一个按钮，点哪个跳哪条
    plats: ['android', 'windows'],
    // 他暂时没做 iOS 版：作者面板里先不摆 iOS 那个按钮。
    // 哪天他真发了 ipa、确认换上之后，KV 里就有了 iOS 记录，按钮会自动回来
    hideIos: true,
    // 他自己的仓库：他在群里贴这个仓库的任何一条链接（公告页、commit、tag、仓库首页）
    // 都算在发版，目标折算成这个仓库的 Releases 页，仍然要他本人点确认才换
    // CodaWindows 是他 Windows 版发版的仓库（0.1.6 起），只登记 CodaAndroid 时
    // 他贴 CodaWindows 的 tag 会被当成「只是在说事情」，群主看不到任何动静
    repos: ['FeoEarth/CodaAndroid', 'FeoEarth/CodaWindows'],
    // 默认值可以写消息 id，也可以写完整链接（论坛群的 topic 链接要原样保留 /1/ 那段）
    platDefaults: {
      windows: 26776,
      android: 'https://t.me/c/5717500651/1/24052',
    },
  },
  {
    // 耗子尾汁（@haoziweizi2022，ID 2140932684）：安卓车机版二改，作品发在群里那条消息里
    key: 'dyn-2140932684',
    who: '耗子尾汁',
    defaultUrl: 'https://t.me/c/5717500651/27731',
    hint: /haoziweizi|耗子尾汁/i,
  },
  {
    // 五月天（@TheSkyJie，ID 5223276656）：映匣 UI 版二改
    key: 'dyn-5223276656',
    who: '五月天',
    defaultUrl: 'https://t.me/c/5717500651/27844',
    hint: /TheSkyJie|五月天/i,
  },
  {
    // 影 @（GitHub ying-zi）：仿 QQ 音乐简洁版，发版直接放 Cadence-iOS 的 Release，
    // 群里只留一句说明 + 链接，所以默认指向他的 Releases 页（永远是最新那版）
    key: 'yingzi',
    who: '影 @',
    defaultUrl: 'https://github.com/ying-zi/Cadence-iOS/releases',
    hint: /ying-?zi|影\s*@/i,
    repos: ['ying-zi/Cadence-iOS'],
  },
];

/** 每位作者的版本路子，一句话写在按钮上；没登记的就只显示「昵称 二改」 */
const MODIFIED_TAGS = {
  '7obu': '增强Pro版',
  robinson: '安卓 / Windows 移植版',
  'dyn-8839627849': '自用插件带小组件版', // Jiu Meizi（作者本人要求把「插件注入版」改叫这个名字）
  'dyn-581826304': 'UI优化版',    // zhay
  'dyn-2140932684': '安卓车机版', // 耗子尾汁
  'dyn-5223276656': '映匣UI版',   // 五月天
  yingzi: '仿QQ音乐简洁版',  // 影 @
};

/** 按钮文字只有一种写法：作者昵称 + 二改 · 备注 */
function slotLabel(who, key) {
  const tag = (key && MODIFIED_TAGS[key]) || '';
  return tag ? `${who} 二改 · ${tag}` : `${who} 二改`;
}

const MODIFIED_TEXT = `🧩 群友二改版

这里收的是群友自己改的 Coda，不是官方发行，也不归小助理维护。

点下面的按钮直接跳到群里那条消息，说明和下载都在里面。

⚠️ 二改版可能动过界面或音源逻辑，稳定性和兼容性没人担保；装出问题先找对应的作者，别当成官方 bug。`;

/** 二改版卡上的按钮：一个作者一行；内置两位在前，后来新增的作者接在后面 */
async function modifiedKb(env) {
  const map = await readModifiedMap(env);
  const slots = await readModifiedSlots(env);
  const rows = [];
  for (const slot of slots) {
    const item = map && map[slot.key];
    const raw = String(slot.defaultUrl || '');
    // 默认值有两种：群内消息 id / t.me 链接，以及作者自己的外链（GitHub Releases）
    const extUrl = /^https?:\/\//i.test(raw) && !/^https?:\/\/t\.me\//i.test(raw);
    const msgId = (item && item.msgId) || (extUrl ? 0 : Number(raw.split('/').pop()));
    // 记录里存的是完整链接就用它（作者的 GitHub Release 直接跳过去），否则按消息 id 拼群内链接
    const url = (item && item.url) || (extUrl ? raw : (msgId ? msgDeepLink(msgId) : ''));
    // 多平台作者：这一行不直跳，点开是他自己的面板，里面再按平台分按钮
    if ((slot.plats || []).length) {
      rows.push([{ text: `${slot.label} ›`, callback_data: `p:mods:${slot.key}` }]);
      continue;
    }
    if (!url) continue;
    rows.push([{ text: slot.label, url }]);
  }
  // 这张卡以前没留回头路：点进来就只能再发一次「菜单」，多一张废卡
  rows.push(BACK_ROW);
  return { inline_keyboard: rows };
}

const DONATE_TEXT = `❤️ 赞助 Coda 作者

Coda 开源免费，一直靠作者自己维护。
如果它帮到了你，可以自愿捐赠，支持后续开发。

左边微信扫一扫，右边支付宝扫一扫

（收款码来自 Coda 官方仓库 README）`;

// 私发不出去（没跟机器人私聊过）时，群里只给他本人看的说明
const DONATE_FALLBACK = `❤️ 赞助 Coda 作者

Coda 开源免费，一直靠作者自己维护。
如果它帮到了你，可以自愿捐赠，支持后续开发。

图和码不能直接发在群里（Telegram 只允许机器人发文字给你一个人看）。
点下面「💬 领收款码」，进去按一下「开始」，微信和支付宝两张码就自动发你。`;

// 兜底提示只有一个按钮：直接把这个人的私聊窗口带出来，省得他去找
const DONATE_KB = {
  inline_keyboard: [
    [{ text: '💬 领收款码', url: `https://t.me/${BOT_USERNAME}?start=donate` }],
    [{ ...BACK_ROW[0] }],
  ],
};

const DONATE_DM_OK = `❤️ 二维码已经私发给你了，微信/支付宝扫一扫就行。

谢谢支持 Coda，也谢谢你用这个插件源。`;

// 群友能看到的每一张卡都在这里登记：群命令、按钮回调、管理员预览共用同一份定义
const GROUP_CARDS = [
  { kind: 'menu', label: '🗂 群友面板', build: async () => HELP_GROUP },
  { kind: 'source', label: '🔗 插件源', build: async () => sourceText() },
  { kind: 'audio', label: '🎵 音源', build: async (env) => ({ text: AUDIO_TEXT, kb: await audioListKeyboard(env) }) },
  { kind: 'install', label: '📦 文件使用说明', build: async () => installText() },
  { kind: 'coda', label: '📲 怎么装 Coda', build: async () => codaText() },
  { kind: 'carplay', label: '📢 关于 CarPlay', build: async () => CARPLAY_TEXT },
  { kind: 'island', label: '📢 关于灵动岛', build: async () => ISLAND_TEXT },
  { kind: 'original', label: '🎧 Coda 原版', build: async (env) => ({ text: ORIGINAL_TEXT, kb: await originalKb(env) }) },
  { kind: 'modified', label: '🧩 群友二改版', build: async (env) => ({ text: MODIFIED_TEXT, kb: await modifiedKb(env) }) },
  { kind: 'donate', label: '❤️ 赞助 Coda 作者', scope: 'private', build: async () => DONATE_TEXT },
  { kind: 'private', label: '💬 私聊面板', scope: 'private', build: async () => PRIVATE_HELLO },
  { kind: 'welcome', label: '👋 欢迎卡', build: async () => welcomeText() },
];

// 群 id 兜底：环境变量 → KV 里记的 → 写死的这个群
const GROUP_CHAT_FALLBACK = '-1005717500651';

async function groupChatId(env) {
  if (env.GROUP_CHAT_ID) return String(env.GROUP_CHAT_ID);
  // 记在函数自己身上，60 秒内不再读 KV：群消息每条都要问一次「是不是本群」，读额度经不起这么花
  const now = Date.now();
  const memo = groupChatId._memo;
  if (memo && memo.id && now - memo.at < 60 * 1000) return memo.id;
  if (env.STATS) {
    try {
      const remembered = await env.STATS.get('meta:group');
      if (remembered) {
        groupChatId._memo = { id: String(remembered), at: now };
        return String(remembered);
      }
    } catch { /* 读不到就用兜底 */ }
  }
  groupChatId._memo = { id: GROUP_CHAT_FALLBACK, at: now };
  return GROUP_CHAT_FALLBACK;
}

/**
 * 全部命令的中文按钮表：每一个能用的命令都在这里有一个中文按钮。
 * data 指到已有 callback（a:*）的直接复用；指到 c:<key> 的由 cmdButton 分发。
 * 加新命令时先加一行到这里，面板上就自动有入口 —— 「面板没入口」不该靠人记得补。
 * 两列一行：inline 键盘一行塞三个中文按钮，客户端会挤成两行小字，一屏看不清。
 */
const ADMIN_CMDS = [
  {
    group: '看与查',
    items: [
      { label: '📊 运行状态', data: 'a:status' },
      { label: '🎵 插件清单', data: 'a:plugins' },
      { label: '🔗 插件源地址', data: 'c:source' },
      { label: '📄 文件后缀说明', data: 'c:install' },
      { label: '📜 同步日志', data: 'c:log' },
      { label: '📥 投稿记录', data: 'c:feed' },
      { label: '🗂 待审投稿', data: 'a:inbox' },
      { label: '🎉 欢迎卡', data: 'c:welcome' },
      { label: '🗓 本周周报', data: 'a:weekly' },
      { label: '📋 申诉记录', data: 'a:appeals' },
      { label: '🩺 自检', data: 'a:diag' },
      { label: '📜 运行记录', data: 'a:run' },
    ],
  },
  {
    group: '广告拦截',
    items: [
      { label: '🛡 拦截状态', data: 'a:spam' },
      { label: '✅ 打开拦截', data: 'c:spamon' },
      { label: '⏸ 关闭拦截', data: 'c:spamoff' },
      { label: '🔤 关键词', data: 'a:rules' },
      { label: '📢 误封申诉说明', data: 'a:appealnotice' },
      { label: '🧾 白名单', data: 'c:white' },
      { label: '🧪 试判一条', data: 'c:test' },
      { label: '🔐 进群验证', data: 'c:gate' },
    ],
  },
  {
    group: '处罚',
    items: [
      { label: '📋 封禁记录', data: 'sl:0' },
      { label: '📤 导出处罚CSV', data: 'a:csv' },
      { label: '🗑 一键解封', data: 'a:unbanall' },
      { label: '📋 待封清单', data: 'c:sweep' },
      { label: '🧹 清空待封清单', data: 'c:banclear' },
      { label: '🧹 清扫用法（四条命令怎么用）', data: 'c:banhelp' },
      { label: '🚫 封一个人', data: 'c:ban' },
      { label: '🚫 批量封', data: 'c:banall' },
      { label: '↩️ 解封一个人', data: 'c:unban' },
      { label: '➕ 加白名单', data: 'c:whiteadd' },
      { label: '➖ 删白名单', data: 'c:whitedel' },
    ],
  },
  {
    group: '其它',
    items: [
      { label: '🔄 现在核对上游', data: 'a:sync' },
      { label: '📌 重发群入口', data: 'a:pin' },
      { label: '🧩 二改版指向', data: 'a:mod' },
      { label: '👀 预览消息', data: 'a:preview' },
      { label: '收件开关', data: 'pause', dynamic: true },
    ],
  },
];

/** 注册表摊平（「暂停收件 / 恢复收件」共用一个位置，方向跟着真实状态写） */
function adminCmdFlat(paused = false) {
  const out = [];
  for (const group of ADMIN_CMDS) {
    for (const item of group.items) {
      if (item.dynamic) out.push({ label: paused ? '▶️ 恢复收件' : '⏸ 暂停收件', data: paused ? 'a:resume' : 'a:pause' });
      else out.push({ label: item.label, data: item.data });
    }
  }
  return out;
}

function adminCmdKeyboard(paused = false) {
  const flat = adminCmdFlat(paused).concat([{ label: '⬅️ 回后台面板', data: 'a:panel' }]);
  const rows = [];
  for (let i = 0; i < flat.length; i += 2) {
    const row = [{ text: flat[i].label, callback_data: flat[i].data }];
    if (flat[i + 1]) row.push({ text: flat[i + 1].label, callback_data: flat[i + 1].data });
    rows.push(row);
  }
  return { inline_keyboard: rows };
}

function adminCmdText() {
  const groups = ADMIN_CMDS.map((g) => `· ${g.group}：${g.items.length} 条`);
  return [
    '🧾 全部命令（每个按钮就是一条命令）',
    '',
    `一共 ${adminCmdFlat(false).length} 条，分四组：`,
    ...groups,
    '',
    '能直接跑的点一下就出结果；需要你补一句的（封谁、解封谁、加谁进白名单）会弹一张中文说明，写清把哪句话发给我。',
    '',
    '也不用记：面板上都有。',
  ].join('\n');
}

/** 需要你补一句的那几条：给一张中文说明卡，不假装能替你点名 */
function adminCmdHintText(key) {
  const common = {
    inline_keyboard: [
      [{ text: '📋 全部命令', callback_data: 'c:list' }, { text: '⬅️ 回后台面板', callback_data: 'a:panel' }],
    ],
  };
  if (key === 'test') {
    return {
      text: [
        '🧪 试判一条',
        '',
        '发「/测 原文」或者「广告 原文」，把要试的那句话贴进来就行。',
        '例：/测 专业博彩平台 日赚千元',
        '',
        '我会告诉你：命中哪一条规则、会怎么处置（删 / 移出 / 封）、会不会给你发卡。',
        '试判不改任何状态，也不给你发卡——纯预演。',
      ].join('\n'),
      kb: common,
    };
  }
  if (key === 'ban') {
    return {
      text: [
        '🚫 封一个人',
        '',
        '在群里「回复」他发的那条消息，然后发 /ban —— 我封人，并把他在群里发过的消息一起撤掉。',
        '这条必须在群里发：要带上「回复的是谁」这个信息，私聊没有可回复的对象。',
        '',
        '不在群里也能办：把他的任意一条消息「多选转发」给我，攒好清单后点「🚫 批量封」。',
      ].join('\n'),
      kb: {
        inline_keyboard: [
          [{ text: '📋 待封清单', callback_data: 'c:sweep' }, { text: '🚫 批量封', callback_data: 'c:banall' }],
          [{ text: '📋 全部命令', callback_data: 'c:list' }],
        ],
      },
    };
  }
  if (key === 'banall') {
    return {
      text: [
        '🚫 批量封',
        '',
        '1）把要清的人的消息「多选转发」到我这儿（转一条就够，我认得出是谁）；',
        '2）转完点「📋 待封清单」，看一眼名单对不对；',
        '3）在清单上点「全部封禁」，我逐个封并撤历史消息。',
        '',
        '封完如实报：成功几个、失败几个、失败的为什么。',
      ].join('\n'),
      kb: {
        inline_keyboard: [
          [{ text: '📋 待封清单', callback_data: 'c:sweep' }, { text: '🧹 清空待封清单', callback_data: 'c:banclear' }],
          [{ text: '📋 全部命令', callback_data: 'c:list' }],
        ],
      },
    };
  }
  if (key === 'unban') {
    return {
      text: [
        '↩️ 解封一个人',
        '',
        '发「/unban 数字id」（id 在待封清单里、申诉卡上、或者他自己发你）。',
        '解封是一整套：解开 + 摘黑名单 + 违规次数清零 + 7 天名字豁免——少一样，他一进群就会被同一个外语昵称再踢一次。',
        '',
        '要一次解一批（比如黑名单里几百个）：点「🗑 一键解封」，先确认再动手。',
      ].join('\n'),
      kb: {
        inline_keyboard: [
          [{ text: '🗑 一键解封', callback_data: 'a:unbanall' }, { text: '📋 待封清单', callback_data: 'c:sweep' }],
          [{ text: '📋 全部命令', callback_data: 'c:list' }],
        ],
      },
    };
  }
  if (key === 'whiteadd' || key === 'whitedel') {
    const add = key === 'whiteadd';
    return {
      text: [
        add ? '➕ 加白名单' : '➖ 删白名单',
        '',
        add
          ? '发「/white add 数字id」。加完立刻生效：他发消息、进群都不判。'
          : '发「/white del 数字id」。删完立刻生效，下一次发消息就按正常规则判。',
        '',
        '白名单里的人不删不封、也不进进群洪水窗口；但黑名单优先级更高——被你拉黑过的号，就算在白名单里也照删。',
      ].join('\n'),
      kb: {
        inline_keyboard: [
          [{ text: '🧾 白名单', callback_data: 'c:white' }, { text: '📋 全部命令', callback_data: 'c:list' }],
        ],
      },
    };
  }
  return { text: '这条按钮没认出来，回「全部命令」重挑一个。', kb: common };
}

/** 清空待封清单：破坏性动作，先要一次明确的点 */
function sweepClearConfirm() {
  return {
    text: [
      '🧹 清空待封清单',
      '',
      '清单里现在的人会被全部丢掉，**一个都不封**。',
      '这一步不能撤销（要再封只能重新把消息转发给我）。',
    ].join('\n'),
    kb: {
      inline_keyboard: [[
        { text: '🧹 确认清空', callback_data: 'ub:clear' },
        { text: '⬅️ 算了，回清单', callback_data: 'c:sweep' },
      ]],
    },
  };
}

/**
 * 面板上那些没有独立 callback 的命令，统一在这里执行。
 * 返回 true 表示已经处理完（调用方直接 return）。
 */
async function cmdButton(env, cq, adminChat, data) {
  const key = data.startsWith('c:') ? data.slice(2) : data.slice(3);

  if (key === 'list') {
    await swapPanel(env, cq, adminChat, adminCmdText(), adminCmdKeyboard(await intakePaused(env)));
    return;
  }
  if (key === 'source') {
    await swapPanel(env, cq, adminChat, await sourceText(), await backKb(env));
    return;
  }
  if (key === 'install') {
    await swapPanel(env, cq, adminChat, installText(), await backKb(env));
    return;
  }
  if (key === 'log') {
    for (const part of await logText(env, '')) await sendMessage(env, adminChat, part, false, null, RUN_KEYBOARD);
    return;
  }
  if (key === 'feed') {
    for (const part of await feedText(env, '')) await sendMessage(env, adminChat, part, false, null, RUN_KEYBOARD);
    return;
  }
  if (key === 'welcome') {
    await swapPanel(env, cq, adminChat, welcomeText(), PANEL_KEYBOARD);
    return;
  }
  if (key === 'white') {
    await swapPanel(env, cq, adminChat, await whiteListText(env), await backKb(env));
    return;
  }
  if (key === 'sweep') {
    const list = await sweepRead(env);
    if (!list.length) {
      await swapPanel(env, cq, adminChat, [
        '📋 待封清单是空的。',
        '',
        '把群里要清的人的消息「多选转发」到我这儿，转一条就够，我认得出是谁；转完回这里看名单。',
      ].join('\n'), await backKb(env));
      return;
    }
    await swapPanel(env, cq, adminChat, sweepCard(list), SWEEP_KEYBOARD);
    return;
  }
  if (key === 'banclear') {
    const card = sweepClearConfirm();
    await swapPanel(env, cq, adminChat, card.text, card.kb);
    return;
  }
  if (key === 'gate') {
    const on = await gateEnabled(env);
    const kickNow = await gateKickEnabled(env);
    await swapPanel(env, cq, adminChat, await gateStatusText(env, on, kickNow), gatePanelKb(on, kickNow));
    return;
  }
  if (key === 'spamon' || key === 'spamoff') {
    const toOff = key === 'spamoff';
    const switched = await spamSwitch(env, toOff);
    if (!switched) {
      // 写不进 KV 就别嘴上说「已关」——最危险的一种撒谎
      await swapPanel(env, cq, adminChat, '⚠️ 这次没改成（多半是 KV 写入额度今天用完），过一会儿再点一次。', spamKb(await spamOff(env)));
      return;
    }
    await swapPanel(env, cq, adminChat, await spamStatusText(env), spamKb(toOff));
    return;
  }
  if (key === 'banhelp') {
    await swapPanel(env, cq, adminChat, sweepHelpText(), await backKb(env));
    return;
  }
  if (key === 'clear') {
    await sweepWrite(env, []);
    await swapPanel(env, cq, adminChat, '🧹 清单已清空，没有封任何人。', await backKb(env));
    return;
  }

  // 剩下的是「要你补一句」的：给中文说明卡，不假装能替你点名
  const hint = adminCmdHintText(key);
  await swapPanel(env, cq, adminChat, hint.text, hint.kb);
}

/**
 * 后台键盘：只放每天真要点的六件 + 一个「更多」。
 * 低频的（插件清单、状态、预览消息、二改版指向）收进二级，首屏不再一屏铺九行。
 * 「暂停收件」两个方向共用一个位置，状态直接写在按钮上，不会点错。
 */
function adminKeyboard(paused = false) {
  return {
    inline_keyboard: [
      [{ text: '🔄 现在核对上游', callback_data: 'a:sync' }, { text: '🛡 广告拦截', callback_data: 'a:spam' }],
      [{ text: '📜 运行记录', callback_data: 'a:run' }, { text: '🩺 自检', callback_data: 'a:diag' }],
      [{ text: '📌 重发群入口', callback_data: 'a:pin' }, { text: '🧰 更多', callback_data: 'a:more' }],
      [{ text: '🧾 全部命令', callback_data: 'c:list' }, { text: paused ? '▶️ 恢复收件' : '⏸ 暂停收件', callback_data: paused ? 'a:resume' : 'a:pause' }],
    ],
  };
}

/** 低频的那几个不占首屏，点「更多」才展开 */
const ADMIN_MORE_KEYBOARD = {
  inline_keyboard: [
    [{ text: '🎵 插件清单', callback_data: 'a:plugins' }, { text: '📊 状态', callback_data: 'a:status' }],
    [{ text: '🗂 待审投稿', callback_data: 'a:inbox' }, { text: '👀 预览消息', callback_data: 'a:preview' }],
    [{ text: '🧩 二改版指向', callback_data: 'a:mod' }, { text: '📋 申诉记录', callback_data: 'a:appeals' }],
    [{ text: '🔤 关键词', callback_data: 'a:rules' }, { text: '📤 导出处罚CSV', callback_data: 'a:csv' }],
    [{ text: '🗑 一键解封', callback_data: 'a:unbanall' }, { text: '🗓 本周周报', callback_data: 'a:weekly' }],
    [{ text: '🧾 全部命令（一条都不用记）', callback_data: 'c:list' }],
    [{ text: '⬅️ 回后台面板', callback_data: 'a:panel' }],
  ],
};

/**
 * 回执该带的键盘：永远按当前收件状态现算。
 * 以前几十处直接发 ADMIN_KEYBOARD（写死的「未暂停」），收件真暂停时会显示成
 * 「⏸ 暂停收件」——点下去等于又暂停一次，而真正该点的「恢复」不在屏上。
 */
async function backKb(env) {
  return adminKeyboard(await intakePaused(env));
}

/** 面板之间切换优先就地改这条消息，改不动（消息被删、太老）才新发一条，屏幕上不留一摞旧面板 */
async function swapPanel(env, cq, chatId, text, keyboard) {
  const msgId = Number(cq && cq.message && cq.message.message_id) || 0;
  if (msgId && chatId) {
    const edited = await editCard(env, chatId, msgId, text, keyboard);
    if (edited) return true;
  }
  return await sendMessage(env, chatId, text, false, null, keyboard);
}

const ADMIN_KEYBOARD = adminKeyboard(false);

/** 运行记录：今天 / 昨天 / 上一轮 / GitHub 失败，都属"发生过什么" */
const RUN_KEYBOARD = {
  inline_keyboard: [
    [{ text: '📅 今天', callback_data: 'a:run' }, { text: '📅 昨天', callback_data: 'a:run_y' },
      { text: '🧾 上一轮', callback_data: 'a:run_last' }],
    [{ text: '🔎 GitHub 失败', callback_data: 'a:ghfail' }],
    [{ text: '⬅️ 回后台面板', callback_data: 'a:panel' }],
  ],
};

const PANEL_ADMIN = '🗂 插件源后台（只有你能看到）';

/** 收件开关：暂停后群里投稿不再转发 GitHub，源保持不变 */
async function intakePaused(env) {
  if (!env.STATS) return false;
  try { return (await env.STATS.get('meta:intake')) === 'paused'; } catch { return false; }
}

// 面板上「待审 n 个」要现数（决定你去不去处理积压），但不是每一下点击都得数：
// 同一个 isolate 里 20 秒内复用上一次的结果，来回翻面板只花一次 list。
// 20 秒也不会让「刚收下的投稿」卡在旧数字上，人眼根本分辨不出。
async function panelReviewCount(env) {
  if (!env.STATS) return '';
  // 连着点几下按钮不该每下都扫一遍：同一个 isolate 里 20 秒内用上一次的结果。
  // 20 秒足够让「刚收下的投稿」出现在面板上，也挡住了来回翻面板时的重复 list（list 额度一天 1000）。
  const now = Date.now();
  const memo = panelReviewCount._memo;
  if (memo && memo.env === env && now - memo.at < 20 * 1000) return memo.text;
  try {
    const res = await env.STATS.list({ prefix: 'review:', limit: 50 });
    const n = (res.keys || []).length;
    const text = n ? (res.list_complete ? `${n} 个` : `${n}+ 个`) : '';
    panelReviewCount._memo = { env, at: now, text };
    return text;
  } catch { return ''; }
}

/** 面板首屏就把该知道的说完：源多大、收件开没开、拦截开没开、上轮干了什么、有没有积压 */
async function adminPanelText(env) {
  // 八件事互不依赖，一次并发问完。以前是「两个并发 → 暂停一路 → 待补交一路」串四趟，
  // 每趟都得等一个网络往返，首屏要慢一秒多。
  // 待审只做一次轻量 list（不逐条 get）：够判断「有没有积压」，不把首屏拖重。
  const reviewProbe = panelReviewCount(env);
  const [index, state, paused, pending, blocked, queue, off, reviewCount] = await Promise.all([
    fetchJson(INDEX_URL),
    stateJson(env, 'telegram'),
    intakePaused(env),
    readPendingDispatch(env),
    spamBlockList(env),
    sweepRead(env),
    spamOff(env),
    reviewProbe,
  ]);
  const plugins = (index && index.plugins) || [];
  const last = (state && state.last_run) || null;
  const results = last && Array.isArray(last.results) ? last.results : [];
  const moved = results.filter(([a]) => a === '更新' || a === '新增').length;
  const lines = [
    PANEL_ADMIN,
    '',
    plugins.length ? `源：${plugins.length} 个插件` : '源：清单没读到（进「🧰 更多」→「🎵 插件清单」重试）',
    paused ? '收件：⏸ 已暂停，群里投稿不会转发（源不会变）' : '收件：正常，群里投稿会自动转发核对',
  ];
  // 拦截开关是后台最该一眼看到的东西。以前只有 /广告 一条命令能看，
  // 面板上不写就等于「后台看不见今天有没有在拦人」。
  lines.push(off
    ? '拦截：⏸ 已关，群里发广告不删也不问你'
    : `拦截：✅ 开着 · 黑名单 ${blocked.length} 人 · 待封 ${queue.length} 人`);
  if (last && last.at) {
    const what = last.kind === 'sync' ? '巡检' : '收件';
    lines.push(`上轮：${what} · ${jst(last.at)}（${agoText(last.at)}）· ${results.length} 条${moved ? `，更新 ${moved} 个` : '，没动文件'}`);
  } else {
    lines.push('上轮：还没跑过，等第一条投稿');
  }
  // 待审投稿比「待补交」更该先看到：压着不处理，群友就一直装不到
  if (reviewCount) lines.push(`🗂 待审：${reviewCount}投稿等你确认（「🧰 更多」里处理）`);
  // 只有真的积压时才多这一行，平时不占地方
  const pendingQ = pending;
  if (pendingQ.length) {
    const oldest = Math.min(...pendingQ.map((item) => Number(item.at || 0)).filter(Boolean));
    lines.push(
      `⚠️ 待补交：${pendingQ.length} 条（转发 GitHub 失败过的投稿，最早 ${oldest ? agoText(oldest) : '刚刚'}开始排队，每 5 分钟自动再试）`,
    );
  }
  lines.push('', '点按钮就行，不用记指令。');
  return lines.join('\n');
}

/** 上一次发出去的入口卡 id：重发时先把它撤下来，群里不留两张一样的钉住入口 */
const ENTRY_KEY = 'meta:group_entry';

async function readGroupEntry(env) {
  if (!env.STATS) return 0;
  try { return Number(await env.STATS.get(ENTRY_KEY)) || 0; } catch { return 0; }
}

async function saveGroupEntry(env, messageId) {
  if (!env.STATS || !messageId) return;
  try {
    await env.STATS.put(ENTRY_KEY, String(messageId), { expirationTtl: 60 * 60 * 24 * 90 });
  } catch { /* KV 写额度用完就算了，下次重发再记 */ }
}

/** 群内入口卡被刷走了群友就找不到入口：一键重发 + 置顶（真静默：不弹通知） */
async function repostGroupEntry(env) {
  const groupId = await groupChatId(env);
  if (!groupId) return '⚠️ 不知道群 id，先在群里发一次「菜单」再来。';

  // 先把上一张入口卡收掉：撤钉 + 尽量删除（超过 48 小时删不掉，但钉已经撤了）
  const prevId = await readGroupEntry(env);
  let cleared = false;
  if (prevId) {
    await unpinMessage(env, groupId, prevId);
    await deleteMessage(env, groupId, prevId);
    cleared = true;
  } else {
    // 没有记账（老版本发过的卡）：看看群里现在钉的是不是机器人自己那张入口卡
    // 只认「机器人发 + 文案是入口卡」，别人钉的公告一律不碰
    const stale = await pinnedEntryId(env, groupId);
    if (stale) {
      await unpinMessage(env, groupId, stale);
      await deleteMessage(env, groupId, stale);
      cleared = true;
    }
  }

  // 第 4 个参数是「给 /命令 加高亮」，静默要看第 7 个参数
  const sent = await sendMessage(env, groupId, HELP_GROUP, false, null, PANEL_KEYBOARD, true);
  if (!sent) return '⚠️ 群里发不出去：先确认我还是群管理员，且没被禁言。';
  const messageId = typeof sent === 'number' ? sent : 0;
  if (messageId) await saveGroupEntry(env, messageId);
  const pinned = messageId ? await pinMessage(env, groupId, messageId) : false;
  const lines = [
    pinned
      ? '📌 入口卡已重发到群里并置顶（静默发，不弹通知）。群友点「插件源」就能取。'
      : '📌 入口卡已重发到群里（静默发），置顶没成功（可能缺「置顶消息」权限），手动置顶一下即可。',
  ];
  if (cleared) lines.push('（上一张入口卡已撤钉并删除，群里不会留两张）');
  return lines.join('\n');
}

/** 群里当前置顶的那条如果是机器人自己的入口卡，就返回它的 id（别人的置顶不认） */
async function pinnedEntryId(env, groupId) {
  try {
    const response = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/getChat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: groupId }),
    });
    if (!response.ok) return 0;
    const data = await response.json();
    const pinned = data && data.result && data.result.pinned_message;
    if (!pinned || !pinned.message_id) return 0;
    const from = pinned.from || {};
    const mine = String(from.username || '').toLowerCase() === BOT_USERNAME;
    const looksEntry = String(pinned.text || '').includes('Coda 插件源 · 小助理');
    return mine || looksEntry ? Number(pinned.message_id) : 0;
  } catch {
    return 0;
  }
}

/** 撤掉某条消息的置顶（置顶是多条共存，重发前必须显式撤） */
async function unpinMessage(env, chatId, messageId) {
  try {
    const response = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/unpinChatMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, message_id: messageId }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function pinMessage(env, chatId, messageId) {
  try {
    const response = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/pinChatMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, message_id: messageId, disable_notification: true }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

const ICON = { 更新: '✅', 新增: '🆕', 跳过: '⏭', 失败: '❌', 拒绝: '⛔', 最新: '👍', 日志: '🔧' };

/** 线上自检口：GET /__health_9c4f2b7e 只读，回报绑定状态和面板能不能生成，不往任何聊天里发东西 */
const HEALTH_PATH = '/__health_9c4f2b7e';

/** 收录回执口：Actions 收录完把公告文案 POST 过来，由这里代发邮件（机器人 token 当口令，不再多存一份密钥） */
const MAIL_PATH = '/__mail_9c4f2b7e';

/**
 * 音频中转口：GET /__am_audio_7d3f?u=<base64url 上游地址>&e=<过期秒>&s=<签名>
 *
 * 为什么要有它：B 站音视频 CDN 对没有 Referer 的请求一律 403，而 Coda 宿主播放时
 * 用的是它自己的网络栈，插件没法给播放地址附请求头。插件于是把地址交给这里，
 * 由 Worker 带着 Referer 去取，再把字节（含 Range/206）原样吐回去。
 *
 * 边界：只认 B 站自家域名，签名对不上或过期一律拒，绝不成为公共代理。
 */
const AM_AUDIO_PATH = '/__am_audio_7d3f';
const AM_AUDIO_KEY = 'ecc18f95e9845d7748999302am';
const AM_AUDIO_HOSTS = /(?:^|\.)(?:bilivideo\.(?:com|cn|net)|akamaized\.net|hdslb\.com|bilibili\.com)$/i;
const AM_AUDIO_FORWARD = ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified'];
const AM_AUDIO_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) '
  + 'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

function amHex(buffer) {
  return Array.from(new Uint8Array(buffer)).map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function amSign(text) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(AM_AUDIO_KEY),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text));
  return amHex(mac).slice(0, 24);
}

function amTarget(encoded) {
  const text = String(encoded || '').replace(/-/g, '+').replace(/_/g, '/');
  const padded = text + '='.repeat((4 - (text.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

async function amAudioResponse(request, url) {
  const deny = (status, body) => new Response(body, {
    status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  });
  const u = url.searchParams.get('u') || '';
  const e = url.searchParams.get('e') || '';
  const s = url.searchParams.get('s') || '';
  if (!u || !e || !s) return deny(400, 'bad request');
  const exp = Number(e);
  // 过期后再留 4 小时余量：播放中途跨过过期点也不会断
  if (!Number.isFinite(exp) || exp * 1000 + 4 * 3600 * 1000 < Date.now()) return deny(410, 'link expired');
  if (await amSign(`${u}.${e}`) !== s) return deny(403, 'bad signature');

  let target;
  try { target = new URL(amTarget(u)); } catch { return deny(400, 'bad target'); }
  if (target.protocol !== 'https:' || !AM_AUDIO_HOSTS.test(target.hostname)) return deny(403, 'host not allowed');

  const headers = new Headers();
  headers.set('Referer', 'https://www.bilibili.com/');
  headers.set('Origin', 'https://www.bilibili.com');
  headers.set('User-Agent', AM_AUDIO_UA);
  headers.set('Accept', '*/*');
  headers.set('Accept-Encoding', 'identity');
  const range = request.headers.get('range');
  if (range) headers.set('Range', range);

  let upstream;
  try {
    // 不能交给 fetch 自己 follow：那样 3xx 一跳就绕过了上面的域名白名单，
    // 拿到签名的人可以把这一跳指到任意外站，这里就成了带 Referer 的通用代理。
    // 自己跟，每一跳都重新过一遍 host 白名单。
    upstream = await fetch(target.toString(), {
      method: request.method === 'HEAD' ? 'HEAD' : 'GET', headers, redirect: 'manual',
    });
    for (let hop = 0; hop < 3; hop += 1) {
      if (!(upstream.status >= 300 && upstream.status < 400)) break;
      const location = upstream.headers.get('location');
      if (!location) break;
      let next = null;
      try { next = new URL(location, target); } catch { break; }
      if (next.protocol !== 'https:' || !AM_AUDIO_HOSTS.test(next.hostname)) {
        return deny(403, 'redirect host not allowed');
      }
      upstream = await fetch(next.toString(), {
        method: request.method === 'HEAD' ? 'HEAD' : 'GET', headers, redirect: 'manual',
      });
    }
  } catch (error) {
    return deny(502, 'upstream failed');
  }

  const out = new Headers();
  for (const name of AM_AUDIO_FORWARD) {
    const value = upstream.headers.get(name);
    if (value) out.set(name, value);
  }
  if (!out.has('accept-ranges')) out.set('accept-ranges', 'bytes');
  out.set('Access-Control-Allow-Origin', '*');
  out.set('Cache-Control', 'public, max-age=300');
  return new Response(request.method === 'HEAD' ? null : upstream.body, {
    status: upstream.status, headers: out,
  });
}

/**
 * 出错必须说出来。
 * 以前所有异常都只 console.error，线上没人看日志 —— 表现就是「机器人不回我了」，
 * 而且完全查不出原因（这次就吃过一次：部署脚本把 TG_BOT_TOKEN 写成了空值）。
 */
let errorMarks = [];
async function reportAdminError(env, where, error) {
  const now = Date.now();
  errorMarks = errorMarks.filter((stamp) => now - stamp < 60 * 1000);
  if (errorMarks.length >= 3) return; // 一分钟最多三条，别把自己刷屏
  errorMarks.push(now);
  const detail = String((error && (error.message || error.stack)) || error || '未知错误').slice(0, 300);
  try {
    if (!env.TG_BOT_TOKEN || !env.ADMIN_CHAT_ID) return;
    await sendMessage(env, String(env.ADMIN_CHAT_ID),
      `⚠️ 我处理一条消息时出错了（${where}）\n\n${detail}\n\n这条不用你管，我记下来了。`);
  } catch {
    /* 连报错都发不出去就只能算了 */
  }
}


/**
 * 兜底通道：Telegram 解析不到 workers.dev 域名时（setWebhook 报
 * "Failed to resolve host"），钩子就挂不上，消息一条都进不来。
 * 这里反过来由我们去拉：定时器每轮 getUpdates 拿一次，谁都不依赖谁解析谁。
 * 钩子一旦挂上（getWebhookInfo 的 url 非空）就立刻让位，两条通道不会重复处理。
 */
async function pollUpdates(env) {
  if (!env.STATS || !env.TG_BOT_TOKEN) return;
  const tg = async (method, payload) => {
    const response = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    });
    return response.json().catch(() => ({}));
  };
  const ALLOWED = ['message', 'channel_post', 'callback_query', 'chat_member'];

  const info = await tg('getWebhookInfo').catch(() => ({}));
  const hookUrl = ((info && info.result) || {}).url || '';
  if (hookUrl) return; // 钩子活着，走钩子，不抢

  let offset = Number((await env.STATS.get('meta:poll_offset')) || 0);
  if (!offset) {
    // 第一轮只认最新一条的 id：不把停机期间的历史消息一次性放出来吓人
    const seed = await tg('getUpdates', { offset: -1, limit: 1, timeout: 0 });
    const last = (((seed && seed.result) || [])[0]) || null;
    if (last) await env.STATS.put('meta:poll_offset', String(last.update_id + 1));
    return;
  }

  const pending = [];
  const shim = { waitUntil: (promise) => { if (promise && promise.catch) pending.push(promise.catch(() => {})); } };
  let handled = 0;

  for (let round = 0; round < 3; round += 1) {
    const res = await tg('getUpdates', { offset, limit: 50, timeout: 0, allowed_updates: ALLOWED });
    if (!res || !res.ok) break;
    const updates = res.result || [];
    if (!updates.length) break;
    for (const update of updates) {
      offset = update.update_id + 1;
      try {
        await route(update, env, shim);
        handled += 1;
      } catch (error) {
        console.error('拉取处理失败', error && error.stack ? error.stack : error);
      }
    }
    await env.STATS.put('meta:poll_offset', String(offset));
  }

  if (pending.length) {
    const done = await Promise.allSettled(pending);
    if (done.some((d) => d.status === 'rejected')) console.error('拉取后台任务有失败');
  }
  if (handled) console.log('拉取', handled, '条');
}

/** 自建插件源镜像：清单和包都反代，边缘缓存 5 分钟，手机不用直连 raw（绕开 429） */
async function indexMirrorResponse(request, env) {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=300' };
  // 自检是在本机直接调这个函数、手里没有 request，所以不能拿 request.url 硬拼域名。
  // 站点域名本身就是固定的（INDEX_MIRROR 指向它），从那里派生一份即可。
  const origin = request && request.url ? new URL(request.url).origin : MIRROR_ORIGIN;
  try {
    const upstream = await fetch(INDEX_URL, { cf: { cacheTtl: 300, cacheEverything: true } });
    const body = await upstream.text();
    if (!upstream.ok) {
      return new Response(body, { status: 502, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' } });
    }
    // 包地址改写成本站：谁用这个镜像源，装插件也走这里，raw 那边就不会被同一个 IP 反复锤到 429
    let out = body;
    try {
      const parsed = JSON.parse(body);
      if (parsed && Array.isArray(parsed.plugins)) {
        parsed.plugins = parsed.plugins.map((item) => {
          const address = String((item && item.url) || '');
          // 只改写本仓库自己的包，别人仓库的包原样保留
          if (!address.startsWith(`${REPO_RAW}/plugins/`)) return item;
          const file = address.split('/').pop() || '';
          return PLUGIN_FILE_RE.test(`/plugins/${file}`) ? { ...item, url: `${origin}/plugins/${file}` } : item;
        });
        out = JSON.stringify(parsed);
      }
    } catch { /* 清单不是合法 JSON 就原样给出 */ }
    return new Response(out, { status: 200, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' } });
  } catch (error) {
    return new Response(JSON.stringify({ ok: false, error: '镜像暂时取不到，先用 GitHub 那条' }),
      { status: 502, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' } });
  }
}

/** 清单里这个包该是多少字节的指纹：用来挡住 CDN 上的旧版本（Coda 会做 sha256 校验） */
async function pluginExpectedSha(fileName) {
  try {
    const res = await fetch(INDEX_URL, { cf: { cacheTtl: 300, cacheEverything: true } });
    if (!res.ok) return null;
    const data = await res.json();
    const hit = (data.plugins || []).find((item) => String((item && item.url) || '').split('/').pop() === fileName);
    return (hit && hit.sha256 ? String(hit.sha256).toLowerCase() : null);
  } catch {
    return null;
  }
}

async function sha256Hex(buffer) {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** 插件包反代：raw 优先，被限流就换 jsDelivr（只认和清单指纹一致的那份），边缘缓存 5 分钟 */
async function pluginMirrorResponse(env, fileName) {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'public, max-age=300',
    'Content-Type': 'application/zip',
  };
  const sources = [`${REPO_RAW}/plugins/${fileName}`, `${PLUGIN_CDN}/${fileName}`];
  const tried = [];
  for (let index = 0; index < sources.length; index += 1) {
    const source = sources[index];
    const host = new URL(source).host;
    try {
      const upstream = await fetch(source, { cf: { cacheTtl: 300, cacheEverything: true } });
      if (!upstream.ok) {
        tried.push(`${upstream.status}@${host}`);
        continue;
      }
      const body = await upstream.arrayBuffer();
      if (index > 0) {
        // 备用源可能是 CDN 上的旧版本，指纹不对就别给手机，免得 Coda 报校验失败
        const expected = await pluginExpectedSha(fileName);
        if (expected && (await sha256Hex(body)) !== expected) {
          tried.push(`STALE@${host}`);
          continue;
        }
      }
      return new Response(body, {
        status: 200,
        headers: { ...headers, 'Content-Length': String(body.byteLength), 'X-Plugin-Upstream': host },
      });
    } catch (error) {
      tried.push(`ERR@${host}`);
    }
  }
  return new Response(JSON.stringify({ ok: false, error: '这个包暂时取不到，稍后再试，或改用 GitHub 直链那个源', tried }),
    { status: 502, headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' } });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // 音频中转：已下线。
    // 2026-12-31 查了在架的 18 个包（含 bilibili 1.2.6 和 applemusic 5.9.0）：没有一个在用这条口，
    // B 站插件停更后它就成了遗留水管，而签名密钥一直写在公开仓库里。
    // 这里直接 410，下面的 amAudioResponse/amSign 都留着；哪天真要重启，把这里换回那个 return 就恢复。
    if (url.pathname === AM_AUDIO_PATH) {
      return new Response('relay disabled', { status: 410, headers: { 'Cache-Control': 'no-store' } });
    }

    // 收录回执邮件口：动作在 Actions 那边跑，密钥只有一个机器人 token，这里对一下再用 Resend 代发
    if (url.pathname === MAIL_PATH && request.method === 'POST') {
      const key = request.headers.get('x-mail-key') || '';
      const json = (body, status) => new Response(JSON.stringify(body), {
        status, headers: { 'Content-Type': 'application/json' },
      });
      // 邮件口自己的钥匙优先；没配 MAIL_KEY 就回退 bot token（过渡期兼容）。
      // 以前只有 bot token 当口令：换 token 时邮件口会跟着悄悄失效，token 进过一次日志也等于邮件口开了。
      // 在 Actions 里配好 MAIL_KEY 之后，这里自动切过去，不用改代码。
      const expectedKey = String(env.MAIL_KEY || '').trim() || String(env.TG_BOT_TOKEN || '').trim();
      if (!expectedKey || key !== expectedKey) return json({ ok: false, error: 'forbidden' }, 403);
      try {
        const body = await request.json();
        const subject = String((body && body.subject) || 'Coda 插件源').slice(0, 120);
        const text = String((body && body.text) || '').slice(0, 4000);
        if (!text) return json({ ok: false, error: 'empty' }, 400);
        const sent = await sendResend(env, subject, text);
        return json({ ok: sent, subject }, sent ? 200 : 502);
      } catch (error) {
        return json({ ok: false, error: String((error && error.message) || error) }, 400);
      }
    }

    if (request.method !== 'POST') {
      // 自建插件源镜像：反代 GitHub raw，边缘缓存 5 分钟，替代会滞后半天的 jsDelivr
      const pluginFile = url.pathname.match(PLUGIN_FILE_RE);
      if (pluginFile) {
        return pluginMirrorResponse(env, pluginFile[1]);
      }
      if (url.pathname === '/index.json' || url.pathname === '/plugins/index.json') {
        return indexMirrorResponse(request, env);
      }
      if (url.pathname === HEALTH_PATH) {
        const runsKey = request.headers.get('x-selftest-key') || '';
        // 这个路径写在公开仓库里，等于公开地址：不带 x-selftest-key 时只回最小健康状态。
        // 以前不带钥匙也把后台面板原文、token 长度、待补交队列、cron 时间全吐出去，
        // 谁 curl 一下就知道源里有几个插件、黑名单几个人、有几个投稿卡着。
        const detailed = Boolean(env.WEBHOOK_SECRET) && runsKey === env.WEBHOOK_SECRET;
        const out = {
          ok: true,
          bindings: { kv: Boolean(env.STATS), ai: Boolean(env.AI), token: Boolean(env.TG_BOT_TOKEN), repo: Boolean(env.REPO) },
          detailed,
        };
        if (detailed) {
          out.tokenLen = String(env.TG_BOT_TOKEN || '').length;
          try {
            const panel = await adminPanelText(env);
            out.panelChars = panel.length;
            out.panel = panel;
          } catch (error) {
            out.panelError = String((error && error.stack) || error);
          }
          try {
            out.pollOffset = await env.STATS.get('meta:poll_offset');
            out.cronAt = await env.STATS.get('meta:cron_at');
            out.hookState = await env.STATS.get('meta:hook_state');
            out.mailError = await env.STATS.get('meta:mail_error');
          } catch (error) {
            out.stateError = String(error);
          }
          out.donateLastError = donateLastError;
          // 待补交队列：正常情况下应该是空的
          try {
            const pending = await readPendingDispatch(env);
            out.pendingDispatch = pending.map((item) => ({ id: item.id, tries: item.tries || 0, at: item.at }));
          } catch (error) {
            out.pendingError = String(error);
          }
          // KV 写额度满时投稿会暂存在缓存队列，这里一并报个数，方便自测确认
          try {
            const cached = await readPendingCache();
            out.pendingCache = cached.map((item) => ({ id: item.id, tries: item.tries || 0, at: item.at }));
          } catch (error) {
            out.pendingCacheError = String(error);
          }
        }
        // ?ailine=1 + x-selftest-key：看夸/怼今天放行了几条、某个人还在不在冷却（只读，不发消息）
        if (url.searchParams.has('ailine') && runsKey && runsKey === env.WEBHOOK_SECRET) {
          const clock = beijingClock();
          const state = await readAiLineState(env);
          out.aiLine = {
            day: clock.day,
            hour: clock.hour,
            sentToday: state.total,
            lastAt: state.all || 0,
            targets: Object.keys(state.t || {}).length,
            whitelist: AI_LINE_WHITELIST,
            froms: Object.keys(state.f || {}).length,
          };
          const uid = url.searchParams.get('uid');
          if (uid) {
            const rec = state.t[uid] || { at: 0, n: 0 };
            out.aiLine.targetCooling = Boolean(rec.at) && Date.now() - rec.at < AI_LINE_GAP_TARGET * 1000;
            out.aiLine.targetToday = Number(rec.n) || 0;
          }
        }
        // ?runs=1 + x-selftest-key：看最近几次收件工作流的真实耗时（判断同步快不快，只读）
        // ?aiprobe=1 + x-selftest-key：看哪个夸人模型现在能用（只读，不往任何聊天里发）
        if (url.searchParams.has('aiprobe') && runsKey && runsKey === env.WEBHOOK_SECRET) {
          const models = ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/qwen/qwen2.5-7b-instruct', '@cf/meta/llama-4-scout-17b-16e-instruct'];
          out.aiProbe = [];
          for (const model of models) {
            const startedAt = Date.now();
            try {
              const res = await env.AI.run(model, {
                messages: [
                  { role: 'system', content: '你只输出一句中文夸奖，20 到 30 个字，不用 emoji，不加引号和解释。' },
                  { role: 'user', content: '夸夸一个在群里分享自己歌单的人' },
                ],
                max_tokens: 80,
              });
              out.aiProbe.push({ model, ms: Date.now() - startedAt, text: String((res && (res.response || res.result)) || '').trim() });
            } catch (error) {
              out.aiProbe.push({ model, ms: Date.now() - startedAt, error: String((error && error.message) || error) });
            }
          }
        }
        if (url.searchParams.has('runs') && runsKey && runsKey === env.WEBHOOK_SECRET) {
          try {
            const repo = env.REPO || 'GJY1026/coda-plugins';
            const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/tg-ingest.yml/runs?per_page=5`, {
              headers: {
                Authorization: `Bearer ${env.GITHUB_TOKEN}`,
                Accept: 'application/vnd.github+json',
                'User-Agent': 'coda-plugins-worker',
              },
            });
            const data = await res.json();
            out.ingestRuns = (data.workflow_runs || []).map((run) => ({
              at: run.created_at,
              event: run.event,
              status: run.status,
              result: run.conclusion,
              startDelaySec: run.run_started_at ? Math.round((Date.parse(run.run_started_at) - Date.parse(run.created_at)) / 1000) : null,
              runSec: run.updated_at && run.run_started_at ? Math.round((Date.parse(run.updated_at) - Date.parse(run.run_started_at)) / 1000) : null,
            }));
          } catch (error) {
            out.ingestRunsError = String(error);
          }
        }
        // 自测口的统一门槛：必须在请求头 x-selftest-key 里带 WEBHOOK_SECRET。
        // 以前是写进 URL（?seedpending=<密钥>），只要健康口地址泄露就能被别人触发假投稿，
        // 而且密钥会留在访问日志里，所以改成请求头。
        const selftestKey = request.headers.get('x-selftest-key') || '';
        out.selftest = Boolean(env.WEBHOOK_SECRET) && selftestKey === env.WEBHOOK_SECRET;

        // ?diagtext=1 + x-selftest-key：只看自检报告原文，不往私聊发消息（排查用）
        if (out.selftest && url.searchParams.has('diagtext')) {
          try {
            out.diagText = await diagText(env);
          } catch (error) {
            out.diagTextError = String((error && error.stack) || error);
          }
        }

        // 自测口：?seedpending=1 + x-selftest-key 塞一条假投稿进队列，验证排队链路通不通
        if (out.selftest && url.searchParams.has('seedpending')) {
          const stamp = Math.floor(Date.now() / 1000);
          const fake = {
            update_id: stamp,
            message: {
              message_id: stamp,
              date: stamp,
              chat: { id: Number(await groupChatId(env)) || -1, title: 'Coda Music' },
              from: { id: 0, first_name: '自测', is_bot: false },
              text: '同步自测（可忽略）',
            },
          };
          out.seedPending = await enqueuePendingDispatch(env, fake);
          out.seedId = String(stamp);
        }
        // 自测口：?retrynow=1 + x-selftest-key 立刻跑一次补交，不用等 5 分钟一轮
        if (out.selftest && url.searchParams.has('retrynow')) {
          try {
            out.retryNow = await retryPendingDispatch(env);
          } catch (error) {
            out.retryNow = { ok: false, detail: String((error && error.stack) || error) };
          }
        }
        // 自测口：?dispatchtest=1 + x-selftest-key 不经过队列，直接敲一次 GitHub，验证令牌和网络
        if (out.selftest && url.searchParams.has('dispatchtest')) {
          const stamp = Math.floor(Date.now() / 1000);
          out.dispatchTest = await pushUpdateToGitHub(env, {
            update_id: stamp,
            message: {
              message_id: stamp,
              date: stamp,
              chat: { id: Number(await groupChatId(env)) || -1, title: 'Coda Music' },
              from: { id: 0, first_name: '自测', is_bot: false },
              text: '同步自测（可忽略）',
            },
          }, null, false);
        }
        // 自测口：?mod=1 + x-selftest-key 只看二改版这条线算不算得对，不发任何消息
        // 用法带参数：?mod=1&name=Coda二改版.ipa&said=新版本
        if (out.selftest && url.searchParams.has('mod')) {
          try {
            const name = url.searchParams.get('name') || '';
            const said = url.searchParams.get('said') || '';
            const map = await readModifiedMap(env);
            const fromName = url.searchParams.get('from') || '';
            const fromUid = url.searchParams.get('uid') || '';
            const authors = await readModifiedAuthors(env);
            const bound = Object.values(authors).filter((a) => a && a.slot).map((a) => a.slot);
            out.modified = {
              urls: (await readModifiedSlots(env)).map((slot) => ({
                key: slot.key,
                label: slot.label,
                url: (map[slot.key] && map[slot.key].url) || slot.defaultUrl || '',
                custom: Boolean(map[slot.key] && map[slot.key].url),
                dynamic: Boolean(slot.dynamic),
              })),
              authors,
              whitelist: bound,
              isPack: MODIFIED_PACK_RE.test(name),
              slot: guessModifiedSlot(`${name}\n${said}`),
              nameSlot: fromName ? guessModifiedSlot(fromName) : null,
              authorSlot: fromUid ? ((authors[fromUid] && authors[fromUid].slot) || null) : null,
              claimByName: Boolean(fromName && guessModifiedSlot(fromName) && !bound.includes(guessModifiedSlot(fromName))),
              hit: MODIFIED_PACK_RE.test(name)
                && (MODIFIED_HINT_RE.test(name) || MODIFIED_HINT_RE.test(said)),
            };
          } catch (error) {
            out.modifiedError = String((error && error.message) || error);
          }
        }
        // 自测口：?reviewdemo=1 + x-selftest-key 发一张「源里没有的插件」样例卡（按钮是真的，数据是假的）
        if (out.selftest && url.searchParams.has('reviewdemo')) {
          try {
            const stamp = Math.floor(Date.now() / 1000);
            const demo = {
              uid: `demo${stamp}`,
              pid: 'demo-plugin',
              name: '示例插件',
              version: '1.0.0',
              author: '锅小洋',
              desc: '这是一张样例卡：真有人发新插件的时候，你看到的就是这个样子。',
              fileName: 'demo-plugin.codaplugin',
              size: 512 * 1024,
              fileId: 'demo',
              sender: '示例群友（8839627849）',
              senderId: '0',
              chatId: await groupChatId(env),
              messageId: 0,
              threadId: 0,
              at: stamp,
            };
            const sent = await sendReviewCard(env, demo);
            const mailed = await mailPendingReview(env, demo);
            out.reviewDemoUid = demo.uid;
            out.reviewDemoMailed = mailed;
            out.reviewDemo = { messageId: sent.messageId, saved: sent.saved, text: sent.text };
            if (sent.messageId) {
              await sendMessage(env, String(env.ADMIN_CHAT_ID || ''),
                '（上面那张是样例卡：数据是假的，点按钮会真的派发，后台会记一条「无法解析」，不会动插件源）');
            }
          } catch (error) {
            out.reviewDemo = { ok: false, detail: String((error && error.stack) || error) };
          }
        }
        // 自测口：?donate=1 + x-selftest-key 真的发一次赞助图给管理员，把 Telegram 的原文回给你
        if (out.selftest && url.searchParams.has('donate')) {
          try {
            const res = await uploadPhoto(env, String(env.ADMIN_CHAT_ID || ''), DONATE_IMAGE, DONATE_TEXT, null, PANEL_KEYBOARD);
            out.donateTest = res;
          } catch (error) {
            out.donateTest = { ok: false, detail: String((error && error.stack) || error) };
          }
        }
        return Response.json(out);
      }
      return new Response('coda-bot ok');
    }

    const secret = request.headers.get('x-telegram-bot-api-secret-token') || '';
    // 变量没绑也算不通过。以前是 `env.WEBHOOK_SECRET && ...`：一旦这个 secret 掉了（改名、漏配、哪天手滑删掉），
    // 短路就让所有人进来 —— 任何人都能伪造 update，把 from.id 写成群主来当管理员用。
    // 宁可配错时全线 403（立刻看得出来），也不要静默裸奔。
    if (!env.WEBHOOK_SECRET || secret !== env.WEBHOOK_SECRET) {
      return new Response('forbidden', { status: 403 });
    }

    // 自测口：POST ?probe=1 {"text":"插件源呢"} —— 只告诉你这句话会被判成什么，不动群里任何东西
    if (new URL(request.url).searchParams.get('probe')) {
      const payload = await request.json().catch(() => ({}));
      const text = String(payload.text || '');
      const model = new URL(request.url).searchParams.get('model') || INTENT_MODEL;
      const fake = { text, chat: { id: -1 }, from: { id: 0 } };
      const rule = matchSourceAsk(fake);
      const verdict = rule === 'weak' ? await classifyAsk(env, text, model) : null;
      const carplay = matchCarPlayAsk(fake);
      const island = matchIslandAsk(fake);
      const audio = matchAudioAsk(fake);
      return Response.json({
        text,
        carplay,
        island,
        audio,
        rule,
        final: rule === 'weak' ? (verdict && verdict.yes ? 'weak' : null) : rule,
        ai: Boolean(env.AI),
        aiRaw: verdict ? verdict.raw : null,
        aiError: verdict ? verdict.error || null : null,
      });
    }

    // 关键：先立刻回 200，把活丢给 waitUntil。
    // 以前是「处理完才回 200」，只要有一次处理卡住（比如转发 GitHub 慢），
    // Telegram 就一直重投这条、后面的消息全被堵在队里 —— 表现出来就是「机器人不说话了」。
    let update = null;
    try {
      update = await request.clone().json();
    } catch {
      return new Response('bad request', { status: 400 });
    }
    ctx.waitUntil(route(update, env, ctx).catch((error) => {
      console.error('处理失败', error && error.stack ? error.stack : error);
      return reportAdminError(env, '消息分发', error);
    }));
    return new Response('ok');
  },

  async scheduled(event, env, ctx) {
    // 每分钟那条 cron 只干一件事：删到期的公开面板。别让它把整轮巡检也带着跑
    const cronExpr = String((event && event.cron) || '');
    if (cronExpr === '* * * * *') {
      ctx.waitUntil(purgePanelQueue(env));
      // 投稿合批：到点才派发，没到点只有一次 KV 读（别让同一波三个包互相顶掉）
      ctx.waitUntil(flushIngestBatch(env).catch(() => 0));
      // 派发对账：dispatch 成功但 Actions 那条 run 挂了/被取消，自动重派（闲着就是一次 KV 读）
      ctx.waitUntil(flushIngestConfirm(env).catch(() => 0));
      // 进群验证的超时清理也挂这一条：没到期就是一次 KV 读，不 list
      ctx.waitUntil(gateSweep(env));
      // 群日报也挂这一条：不会为了它新增定时任务，22 点前每分钟只做一次缓存判断
      ctx.waitUntil(maybeDailyReport(env));
      return;
    }
    ctx.waitUntil((async () => {
      // 健康口要能看到「上一次定时任务什么时候跑的」；半小时写一次就够，不跟 KV 写额度抢
      try {
        if (env.STATS) {
          const last = Number(await env.STATS.get('meta:cron_at')) || 0;
          const now = Math.floor(Date.now() / 1000);
          if (now - last >= 1800) await env.STATS.put('meta:cron_at', String(now));
        }
      } catch { /* 记不上不影响主流程 */ }
      await rescueWebhook(env);
      await pollUpdates(env);
      await retryPendingDispatch(env);
      await selfTestPendingQueue(env);
      await reportHeal(env);
      await syncCommandMenu(env);
      await remindPendingReviews(env);
      await recordFeedRun(env);
      // 周报：靠「最近一个周一 09:00」时间戳自查，不新增 cron（见 maybeWeeklyReport 注释）
      await maybeWeeklyReport(env);
    })());
  },
};

/** 真正干活的地方：分发各类更新（已经回 200 了，这里慢慢来） */
async function route(update, env, ctx) {
  if (!update || typeof update !== 'object') return;

  if (update.chat_member) {
    try {
      await handleChatMember(update.chat_member, env);
    } catch (error) {
      console.error('处理进群事件失败', error && error.stack ? error.stack : error);
    }
    return;
  }

  if (update.callback_query) {
    // Webhook 响应慢的时候 Telegram 会把同一次点击重投一遍，去重挡住，
    // 否则一下点击会变成两条「已更新」通知、卡片被改两次
    const stamp = update.update_id ? `cb-once-${update.update_id}` : '';
    if (stamp && await cached(stamp)) return;
    if (stamp) await remember(stamp, 15 * 60);
    try {
      await handleCallback(update.callback_query, env);
    } catch (error) {
      console.error('处理按钮失败', error && error.stack ? error.stack : error);
      // 出了异常也必须回一句：不应答的话客户端会一直转圈，用户只会看到「点了没反应」。
      // 以前这里只写日志，于是任何一处意外都会表现成「永远在加载」。
      await answerCallback(env, update.callback_query.id, '刚才那下没处理完，再点一次').catch(() => {});
    }
    return;
  }

  const message = update.message || update.channel_post || update.edited_message;
  if (!message) return;
  // 编辑过的消息只借它的正文跑「拦截 / 命令 / 问答」，不重走收件：
  // 收件口下游只认 update.message，拿一条只有 edited_message 的 update 去发 dispatch，
  // Actions 那边解析不出来（白烧一次 run），日报里还会多一条「匿名、没文件」的空投稿。
  const editedOnly = !update.message && !update.channel_post && Boolean(update.edited_message);

  try {
    // 发给别家机器人的命令（/start@SmartVerifyBot 这种）先清掉：对本群没用，留着只添乱
    if (await dropForeignBotCommand(message, env)) return;
    // 入群提示（「已通过邀请链接加入群组」）：该封的号连这条提示一起删，别留一屏脏记录
    if (await handleJoinNotice(message, env)) return;
    // 管理员清扫命令（/ban、转发收集、/banall…）先过一遍：不是管理员直接放行，不影响任何人
    if (await handleSweep(message, env)) return;
    if ((message.chat || {}).type === 'private') {
      await handlePrivate(message, env);
    } else if (await guardGroupSpam(message, env)) {
      // 广告拦截放在群消息的第一位：以前排在一串问答分支后面，
      // 正文里带「hello」「插件源」这种词的广告会被前面那条命令匹配接走，永远扫不到。
      // 带文件的消息它自己不碰（开头就 return false），投稿、发版、音源都不受影响。
    } else if (groupCommand(message.text)) {
      await handleGroupCommand(message, env, ctx);
    } else if (await answerPraise(env, message)) {
      // 回复某人 + 「夸他 / 怼他」（@ 可选）：生成一句，公开回复被回复的那个人
    } else if (await handleFeedPanel(env, message)) {
      // 回复任意一条消息 + 发「喂饭」：公开摆一张菜单面板，1 分钟后连那条「喂饭」一起撤
    } else if (await publishPublicPanel(env, message)) {
      // 只 @ 了机器人、没说具体东西：公开一张面板让所有人看见，5 分钟后自动撤
    } else if (await maybeTrackOriginal(env, message.chat || {}, message)) {
      // 原版作者发版：按钮已经指过去，这条不是插件、不往下走收件
    } else if (await maybeAskModifiedUpdate(env, message.chat || {}, message)) {
      // 二改作者发了新版：安装包或 GitHub Release 链接都归这里，只问他本人一句。
      // 必须排在收件前面——他自己仓库的 release 链接不是插件投稿，别拿去问管理员
    } else if (await maybeTrackAudioSource(message, env)) {
      // 群里发了音源文件：已经记进音源卡，剩下的都不用管
    } else if (!editedOnly && looksLikeSubmission(message)) {
      // 源里没有的插件先拦下来私聊问管理员，别默默丢掉（见 holdUnknownPlugin）
      const held = await holdUnknownPlugin(update, env);
      if (!held) await forwardToGitHub(update, env);
    } else if (matchCarPlayAsk(message)) {
      await answerCarPlayAsk(message, env, 'strong');
    } else if (matchIslandAsk(message)) {
      await answerIslandAsk(message, env, 'strong');
    } else if (matchAudioAsk(message)) {
      await answerAudioAsk(message, env, 'strong');
    } else {
      const decision = await decideAsk(message, env);
      if (decision.rule) {
        if (decision.final) await answerSourceAsk(message, env, decision.final);
      }
    }
  } catch (error) {
    console.error('处理失败', error && error.stack ? error.stack : error);
    await reportAdminError(env, (message.chat || {}).type === 'private' ? '私聊' : '群消息', error);
  }
}


// ---------------- 私聊 ----------------

async function handlePrivate(message, env) {
  const chatId = String((message.chat || {}).id || '');
  if (!chatId) return;

  // 群友私聊：只给「源 / 清单 / 装法 / 面板」，后台指令一律不给。
  // 顺手把话说明白 —— 之前这里回「不接受外部指令」，但群里又提示「点我头像发 /start」，自相矛盾。
  if (env.ADMIN_CHAT_ID && chatId !== String(env.ADMIN_CHAT_ID)) {
    // 被判过的人先私聊我申诉：我先把当初的判定理清，再交给你拍板（比让他去找群主快一步）
    if (await handleAppeal(env, chatId, message)) return;
    // 从群里「💬 领收款码」进来的人带的是 /start donate —— 进门就把码发给他，不用再点按钮
    const raw = String(message.text || '').trim();
    const [head, ...rest] = raw.split(/\s+/);
    if (/^\/start(@\w+)?$/i.test(head || '') && (rest[0] || '').toLowerCase() === 'donate') {
      const okSent = await sendDonate(env, chatId, null);
      if (!okSent) await sendMessage(env, chatId, DONATE_TEXT, false, null, PANEL_KEYBOARD);
      return;
    }
    const kind = groupCommand(message.text);
    if (!kind) {
      if (matchCarPlayAsk(message)) {
        await sendMessage(env, chatId, CARPLAY_TEXT, false, null, PANEL_KEYBOARD);
        return;
      }
      if (matchIslandAsk(message)) {
        await sendMessage(env, chatId, ISLAND_TEXT, false, null, PANEL_KEYBOARD);
        return;
      }
      if (matchAudioAsk(message)) {
        await sendMessage(env, chatId, AUDIO_TEXT, false, null, await audioListKeyboard(env));
        return;
      }
      await sendMessage(env, chatId, PRIVATE_HELLO, false, null, PANEL_KEYBOARD);
      return;
    }
    const card = await cardPayload(kind, env);
    await sendMessage(env, chatId, `${card.text}\n\n（私发已开通，以后回群里发「插件源」就行）`, false, null, card.kb);
    return;
  }

  const text = (message.text || '').trim();
  const command = text ? text.split(/\s+/)[0].toLowerCase() : '';

  // 私聊也认「广告 原文」这个前缀，跟群里 @我 广告 一致，省得两处记两套说法
  // 但只对群主生效：别人发过来以前能拿到真实判定，等于让所有人试出拦截规则在哪
  const isOwnerHere = Boolean(env.ADMIN_CHAT_ID) && String(chatId) === String(env.ADMIN_CHAT_ID);

  // 上一屏点了「🔎 按 uid 放回」：他下面发来的这串数字就是 uid，别当普通对话吞掉
  if (isOwnerHere && text) {
    let askAt = 0;
    try { askAt = Number(await env.STATS.get('meta:spamlog_ask')) || 0; } catch { /* 没标记就当没问过 */ }
    if (askAt && Date.now() - askAt < 15 * 60 * 1000) {
      if (/^\/(取消|cancel)$/i.test(text)) {
        try { await env.STATS.delete('meta:spamlog_ask'); } catch {}
        await sendMessage(env, chatId, '好，那先不动他。要再找人就点「📋 封禁记录」。', false, null, await backKb(env));
        return;
      }
      const hit = text.match(/\d{5,20}/);
      if (hit) {
        try { await env.STATS.delete('meta:spamlog_ask'); } catch {}
        const uid = hit[0];
        let rec = null;
        try { rec = await spamCaseRead(env, uid); } catch { /* 读不到按没有处理 */ }
        if (!rec) {
          await sendMessage(env, chatId, `档案里没有 ${uid}：可能已经放回来了，或者超过 30 天留档期。`, false, null, await backKb(env));
          return;
        }
        const [row] = await spamLogFillNames(env, [{ uid, rec }]);
        await sendMessage(env, chatId, spamLogOneText(uid, row.rec), false, null, spamLogOneKb(uid, 0));
        return;
      }
      await sendMessage(env, chatId, '这条里没看到 uid。发一串数字就行（例如 7465475603），不想弄了发 /取消。');
      return;
    }
  }

  if (/^广告[\s,，:：]/.test(text) || command === '/测' || command === '/测广告' || command === '/spamtest' || command === '/test') {
    if (!isOwnerHere) {
      await sendMessage(env, chatId, PROBE_PRIVATE_HINT, false, null, await backKb(env));
    } else if (/^广告[\s,，:：]/.test(text)) {
      await sendMessage(env, chatId, await spamTestText(env, text.replace(/^广告[\s,，:：]+/, '').trim()), false, null, await backKb(env));
    } else {
      const arg = text.replace(/^\/(?:测|测广告|spamtest|test)(?:@\w+)?\s*/i, '').trim();
      await sendMessage(env, chatId, await spamTestText(env, arg), false, null, await backKb(env));
    }
  } else if (command === '/广告关' || command === '/关广告' || command === '/spamoff') {
    const ok = await spamSwitch(env, true);
    // 关掉之后把「现在确实是关着的」连同开回来的按钮一起摆在屏上：
    // 以前只回一句文字、没有键盘，想开回去还得自己再记一条命令
    if (!ok) await sendMessage(env, chatId, '⚠️ 没写进 KV，开关没变。点「🩺 自检」看一眼 KV 绑定。');
    else await sendMessage(env, chatId, await spamStatusText(env), false, null, spamKb(true));
  } else if (command === '/广告开' || command === '/开广告' || command === '/spamon') {
    const ok = await spamSwitch(env, false);
    if (!ok) await sendMessage(env, chatId, '⚠️ 没写进 KV，开关没变。点「🩺 自检」看一眼 KV 绑定。');
    else await sendMessage(env, chatId, await spamStatusText(env), false, null, spamKb(false));
  } else if (command === '/广告' || command === '/广告状态' || command === '/spam') {
    await sendMessage(env, chatId, await spamStatusText(env), false, null, spamKb(await spamOff(env)));
  } else if (['/start', '/help', '/menu', '/命令', '菜单', 'menu', '帮助', '面板', '小助手'].includes(command)) {
    // 面板 + 按钮一起发；万一按钮被 Telegram 拒了，退回纯文字也得让他看见东西
    const panel = await adminPanelText(env);
    const sentOk = await sendMessage(env, chatId, panel, false, null, await backKb(env));
    if (!sentOk) await sendMessage(env, chatId, `${panel}\n\n（按钮没发出去，先给你文字版：/status 看状态、/log 看记录）`);
  } else if (command === '/diag' || command === '/自检' || command === '自检') {
    await sendMessage(env, chatId, await diagText(env), false, null, DIAG_KEYBOARD);
  } else if (command === '/appeals' || command === '申诉记录' || command === '/申诉看板' || command === '/申诉') {
    // 申诉看板：谁能看、谁还没定、点一下就放人（和私聊卡同一个处理器，不另写一套逻辑）
    const rows = await appealLogAll(env);
    await sendMessage(env, chatId, await appealsText(env), false, null, appealBoardKb(rows));
  } else if (command === '/csv' || command === '导出处罚' || command === '/导出' || command === '/导出处罚') {
    const dump = await spamCasesCsv(env);
    if (!dump.count) {
      await sendMessage(env, chatId, '📤 现在没有可导出的处罚记录（档案只留 30 天，过期的已经清掉了）。', false, null, await backKb(env));
    } else {
      const stamp = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
      const sent = await sendCsvDocument(
        env, chatId, `处罚记录-${stamp}.csv`, dump.csv,
        `📤 处罚记录 ${dump.count} 条${dump.truncated ? '（KV 一次最多列 200 条，可能没导全）' : ''}`,
      );
      if (!sent) await sendMessage(env, chatId, '⚠️ 文件没发出去（Telegram 接口报错），过一会儿再发一次 /csv。', false, null, await backKb(env));
    }
  } else if (command === '/unbanall' || command === '全部解封' || command === '/全解封') {
    const info = await unbanAllText(env);
    const kb = info.ids.length
      ? {
        inline_keyboard: [[
          { text: `🗑 确认全解（${info.ids.length} 人）`, callback_data: 'ua:yes' },
          { text: '⬅️ 算了，别解', callback_data: 'ua:no' },
        ]],
      }
      : { inline_keyboard: [[{ text: '⬅️ 回后台面板', callback_data: 'a:panel' }]] };
    await sendMessage(env, chatId, info.text, false, null, kb);
  } else if (command === '/rule' || command === '/关键词' || command === '关键词') {
    // 热更新关键词：/rule 看 · /rule add 词 · /rule add soft 词 · /rule del 词
    const parts = text.trim().split(/\s+/);
    const sub = (parts[1] || '').toLowerCase();
    if (sub === 'add' || sub === 'del') {
      let level = 'hard';
      let idx = 2;
      const levelWord = (parts[2] || '').toLowerCase();
      if (levelWord === 'soft' || levelWord === 'hard') { level = levelWord; idx = 3; }
      const word = parts.slice(idx).join(' ').trim();
      if (!word) {
        await sendMessage(env, chatId, `用法：/rule ${sub === 'add' ? 'add' : 'del'} 词（想加弱信号就写 /rule ${sub === 'add' ? 'add' : 'del'} soft 词）`);
      } else {
        const rules = await spamCustomRules(env);
        if (sub === 'add') {
          rules[level] = [...rules[level].filter((x) => x !== word), word];
        } else if (levelWord === 'soft' || levelWord === 'hard') {
          rules[level] = rules[level].filter((x) => x !== word);
        } else {
          // 没说桶：两边都摘，删就得删干净
          rules.hard = rules.hard.filter((x) => x !== word);
          rules.soft = rules.soft.filter((x) => x !== word);
        }
        const saved = await spamCustomSave(env, rules);
        const after = await spamCustomRules(env);
        await sendMessage(
          env, chatId,
          saved
            ? `✅ ${sub === 'add' ? '已加' : '已删'}${sub === 'add' ? `到${level === 'soft' ? '弱信号' : '硬规则'}` : ''}「${word}」，下一次群消息就按新规则判（不用部署）。`
            : '⚠️ 没写进 KV，规则没变。过一会儿再发一次。',
          false, null,
          saved ? ruleKb(after) : null,
        );
      }
    } else {
      await sendMessage(env, chatId, await ruleText(env), false, null, ruleKb(await spamCustomRules(env)));
    }
  } else if (command === '/weekly' || command === '/周报' || command === '周报') {
    const report = await weeklyReportText(env);
    await sendMessage(env, chatId, report.text, false, null, {
      inline_keyboard: [
        [{ text: '📋 申诉记录', callback_data: 'a:appeals' }, { text: '📤 导出CSV', callback_data: 'a:csv' }],
        [{ text: '⬅️ 回后台面板', callback_data: 'a:panel' }],
      ],
    });
  } else if (command === '/status') {
    await sendMessage(env, chatId, await statusText(env), false, null, await backKb(env));
  } else if (command === '/plugins' || command === '/list' || command === '清单') {
    await sendMessage(env, chatId, await pluginsText(), false, null, await backKb(env));
  } else if (command === '/source' || command === '插件源' || command === '插件源链接'
             || (message.text || '').trim() === '插件源') {
    await sendMessage(env, chatId, await sourceText(), false, null, await backKb(env));
  } else if (command === '/install' || command === '装法' || command === '安装') {
    await sendMessage(env, chatId, installText(), false, null, await backKb(env));
  } else if (command === '/log' || command.startsWith('/log@') || command === '日志') {
    const arg = text.replace(/^\/?log(@\w+)?/i, '').replace(/^日志/, '').trim();
    const parts = await logText(env, arg);
    for (const part of parts) await sendMessage(env, chatId, part, false, null, LOG_KEYBOARD);
  } else if (command === '/feed' || command === '投稿' || command === '今日投稿' || command === '投稿记录') {
    const feedArg = text.replace(/^\/(feed|投稿)(@\w+)?/i, '').replace(/^(今日投稿|投稿记录|今日|投稿)/, '').trim();
    for (const part of await feedText(env, feedArg)) await sendMessage(env, chatId, part, false, null, feedKeyboard());
  } else if (command === '/sync' || command === '/syncnow' || command === '同步') {
    const ok = await triggerSync(env);
    await sendMessage(env, chatId, ok
      ? '🔄 核对已提交，正在跑。\n有新版本或出错我会立刻发你；全都一样就不打扰了（想确认有没有跑，点「📜 运行记录」）。'
      : '⚠️ 没启动成功（令牌或工作流有问题），点「🩺 自检」看一眼。');
  } else if (command === '/welcome' || command === '/hello' || command === '重新欢迎我' || command === '欢迎我' || command === '再看欢迎卡') {
    await sendMessage(env, chatId, welcomeText(), false, null, PANEL_KEYBOARD);
  } else if (command === '/待审' || command === '待审' || command === '/pending' || command === '收件箱') {
    const inbox = await reviewInbox(env);
    await sendMessage(env, chatId, inbox.text, false, null, inbox.keyboard);
  } else if (['source', 'plugins', 'install', 'modified', 'carplay', 'island'].includes(groupCommand(text))) {
    // 你自己在私聊发「插件源 / 清单 / 装法 / 二改版」，回的就是群友会拿到的那张卡，方便先看一眼再决定要不要发群
    const card = await cardPayload(groupCommand(text), env);
    await sendMessage(env, chatId, card.text, false, null, card.kb);
  } else if (groupCommand(text) === 'donate') {
    const sent = await sendDonate(env, chatId, null);
    if (!sent) await sendMessage(env, chatId, DONATE_TEXT, false, null, PANEL_KEYBOARD);
  } else {
    // 直接把广告原文粘过来，就当他想让我试判——不用记命令。
    // 不是广告才走开场白，免得「发什么都是欢迎语」让人以为机器人没听
    if (spamRules(text, false)) {
      await sendMessage(env, chatId, await spamTestText(env, text), false, null, await backKb(env));
    } else {
      // 不认识的私聊内容 → 就是开场白（关于/简介用的是同一份，别让人三处看到三种话）
      await sendMessage(env, chatId, PRIVATE_HELLO, false, null, await backKb(env));
    }
  }
}

/** state 优先读 KV（Actions 会写进那里），没有就回落到仓库里的旧文件 */
async function stateJson(env, name) {
  if (env.STATS) {
    try {
      const raw = await env.STATS.get(`state:${name}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch (error) {
      console.error('读 KV state 失败', name, error && error.message);
    }
  }
  return fetchJson(`${REPO_RAW}/state/${name}.json`);
}

/** 一键自检：机器人、webhook、GitHub 令牌、清单、KV 全过一遍，只发管理员私聊 */
async function diagText(env) {
  const lines = ['🩺 自检报告', ''];
  const t0 = Date.now();

  const timed = async (fn) => {
    const start = Date.now();
    try {
      const value = await fn();
      return { value, ms: Date.now() - start, error: null };
    } catch (error) {
      return { value: null, ms: Date.now() - start, error: String((error && error.message) || error) };
    }
  };

  const tg = async (method, payload) => {
    const response = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    });
    const data = await response.json().catch(() => ({}));
    return { status: response.status, ok: Boolean(data.ok), result: data.result, error: data.description };
  };

  // 1) 机器人本身
  const me = await timed(() => tg('getMe'));
  if (me.value && me.value.ok) {
    const u = me.value.result || {};
    lines.push(`✅ 机器人：@${u.username}（${u.first_name || ''}） · ${me.ms}ms`);
  } else {
    lines.push(`❌ 机器人：连不上 Telegram · ${(me.error || (me.value && me.value.error) || '未知')} · ${me.ms}ms`);
  }

  // 2) webhook：有没有挂、有没有堆积、最近报错
  const hook = await timed(() => tg('getWebhookInfo'));
  if (hook.value && hook.value.ok) {
    const info = hook.value.result || {};
    const urlOk = (info.url || '').includes('workers.dev');
    const pending = info.pending_update_count || 0;
    lines.push(`${urlOk ? '✅' : '⚠️'} webhook：${info.url ? '已挂' : '没挂 · 值守会在一分钟内自动补挂'} · 待处理 ${pending} 条`);
    if (info.last_error_message) {
      const mins = info.last_error_date ? Math.round((Date.now() / 1000 - info.last_error_date) / 60) : null;
      const fresh = mins !== null && mins <= 10;
      lines.push(`${fresh ? '⚠️' : 'ℹ️'} 投递：最近一次失败 · ${info.last_error_message}${mins !== null ? ` · ${mins} 分钟前${fresh ? ' · 还在发生' : ' · 是历史残留'}` : ''}`);
    } else {
      lines.push('✅ 投递：近期没有失败');
    }
    if (pending > 0) lines.push('⚠️ 积压：值守会自己处理 · 等一分钟再点「🔄 再检一次」看数字降没降');
  } else {
    lines.push(`❌ webhook：读不到状态 · ${hook.ms}ms`);
  }

  // 3) GitHub 令牌（投稿转发、立即同步都靠它）
  const gh = await timed(async () => {
    const repo = env.REPO || 'GJY1026/coda-plugins';
    const response = await fetch(`https://api.github.com/repos/${repo}`, {
      headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'coda-bot' },
    });
    return { status: response.status, body: await response.text() };
  });
  if (gh.value && gh.value.status === 200) {
    lines.push(`✅ GitHub 令牌：可用 · ${gh.ms}ms`);
  } else if (gh.value) {
    const hint = gh.value.status === 401 ? '令牌过期或被撤销' : gh.value.status === 403 ? '限流或权限不足' : `HTTP ${gh.value.status}`;
    lines.push(`❌ GitHub 令牌：${hint} · ${gh.ms}ms · 投稿转发和「立即同步」会失败`);
  } else {
    lines.push(`❌ GitHub 令牌：连不上 · ${gh.error} · ${gh.ms}ms`);
  }

  // 4) 插件清单：主地址 + 镜像各拉一次
  const idx = await timed(async () => {
    const response = await fetch(INDEX_URL, { cf: { cacheTtl: 30, cacheEverything: true } });
    const data = await response.json();
    return { count: (data.plugins || []).length, name: data.name };
  });
  if (idx.value) lines.push(`✅ 清单主地址：${idx.value.count} 个插件 · ${idx.ms}ms`);
  else lines.push(`❌ 清单主地址：读不到 · ${idx.error}`);

  // 镜像在本机上验：直接走镜像自己的处理逻辑，不去 fetch 自己的域名（Worker 请求自己的路由会被拦，会误报）
  const mirror = await timed(async () => {
    const response = await indexMirrorResponse(null, env);
    const text = await response.text();
    if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
    const data = JSON.parse(text);
    return (data.plugins || []).length;
  });
  if (mirror.value !== null && mirror.value !== undefined) lines.push(`✅ 清单镜像：${mirror.value} 个插件 · ${mirror.ms}ms`);
  else lines.push(`⚠️ 清单镜像：读不到 · ${mirror.error} · 群友先用 GitHub 主地址也能装`);

  // 自检的「写探」一天只做一次：记下是哪天探过（北京日），别每次都烧 1 写 1 删
const KV_PROBE_DAY_KEY = 'meta:kv_probe_day';
// KV 当天还剩多少写：Actions 每小时把 Cloudflare 的统计写进 meta:kv_usage，这里只读。
  // 先读它：下面的写探测本身要花掉一次写额度，余额快见底时不该让「自检」替谁烧掉最后一次。
  const usage = await timed(async () => {
    const raw = await env.STATS.get('meta:kv_usage');
    if (!raw) throw new Error('还没记账');
    const data = JSON.parse(raw);
    if (!data || typeof data.writes !== 'number') throw new Error('记账格式不对');
    return data;
  });
  const leftWrites = usage.value
    ? Math.max((Number(usage.value.limit) || 1000) - (Number(usage.value.writes) || 0), 0)
    : null;

  // 5) KV 读写（钩子状态、群 chat_id 缓存靠它）
  // 写探一次要花「1 写 + 1 删」，而写额度一天只有 1000。改成**每天只真写探一次**：
  // 当天第一次自检验到写，之后自检只验读（读额度 10 万，随便读）。
  // 写权限真坏了也不会漏掉：业务里每次写失败都会抛错进日志，不用靠自检替谁烧额度。
  const skipKvWrite = leftWrites !== null && leftWrites <= 20;
  const kvDay = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  let kvProbedDay = '';
  try { kvProbedDay = String((await env.STATS.get(KV_PROBE_DAY_KEY)) || ''); } catch { /* 读不到就当没探过 */ }
  const wantWriteProbe = !skipKvWrite && kvProbedDay !== kvDay;
  const kv = await timed(async () => {
    if (!env.STATS) throw new Error('没绑 KV');
    if (!wantWriteProbe) return 'ok';        // 只验读：绑定在、能读到东西就算通
    const key = `diag:${Date.now()}`;
    await env.STATS.put(key, 'ok', { expirationTtl: 60 });
    const back = await env.STATS.get(key);
    await env.STATS.delete(key);
    try { await env.STATS.put(KV_PROBE_DAY_KEY, kvDay, { expirationTtl: 2 * 24 * 3600 }); } catch { /* 记不上就下次再探 */ }
    return back;
  });
  if (skipKvWrite) {
    lines.push(`⚠️ KV 读写：这次没探写 · 今天只剩 ${leftWrites} 次写，探一次就少一次 · 读不受影响`);
  } else if (kv.value === 'ok') {
    lines.push(wantWriteProbe ? `✅ KV 读写：正常 · ${kv.ms}ms（今天的写探已经做过，今天不再花写额度）`
      : `✅ KV 读：正常 · ${kv.ms}ms · 写今天探过了 · 省额度不再重探`);
  }
  else if (/limit exceeded|quota/i.test(String(kv.error || ''))) {
    lines.push('⚠️ KV 读写：写额度今天用完了 · 免费版每天 1000 次写 · UTC 0 点重置');
    lines.push('ℹ️ KV 读写：读不受影响 · 少量记账写不进 · 机器人照常回消息');
  } else lines.push(`❌ KV 读写：不可用 · ${kv.error || '读回来是空的'}`);

  if (usage.value) {
    const limit = Number(usage.value.limit) || 1000;
    const used = Math.max(0, Number(usage.value.writes) || 0);
    const ageMin = Math.max(0, Math.round((Date.now() / 1000 - Number(usage.value.at || 0)) / 60));
    const left = Math.max(limit - used, 0);
    const counts = usage.value.count || null;
    const ways = counts ? `（写 ${Number(counts.write) || 0} + 删 ${Number(counts.delete) || 0}）` : '';
    lines.push(`${left > 0 ? '✅' : '⚠️'} KV 写额度：剩 ${left} / ${limit} · 今日已用 ${used}${ways} · ${ageMin} 分钟前统计 · 北京 8 点重置`);
    // 写额度还剩一半不代表安全：list 往往先撞墙，四项都得摆出来才有得看
    if (counts) {
      const caps = usage.value.limits || {};
      const label = { read: '读', delete: '删', list: '列' };
      const rows = ['list', 'delete', 'read'].map((kind) => {
        const cap = Number(caps[kind]) || (kind === 'read' ? 100000 : 1000);
        const gone = Number(counts[kind]) || 0;
        return { kind, gone, cap, pct: cap ? Math.round((gone / cap) * 1000) / 10 : 0 };
      });
      const tight = usage.value.tightest || rows.slice().sort((a, b) => b.pct - a.pct)[0];
      const tightName = label[tight.kind] || tight.kind;
      const shown = rows.map((row) => `${label[row.kind]} ${row.gone}/${row.cap}（${row.pct}%）`).join(' · ');
      lines.push(`${Number(tight.pct) >= 60 ? '⚠️' : '✅'} KV 其他额度：${shown} · 最紧「${tightName}」${tight.pct}%`);
    }
  } else {
    lines.push('⚠️ KV 写额度：暂时查不到 · Actions 每小时记一次账 · 稍后再看');
  }

  // 6) Workers AI（弱命中复核用）
  lines.push(`${env.AI ? '✅' : '⚠️'} Workers AI：${env.AI ? '已绑定' : '没绑，弱问句不会回'}`);

  // 一屏十几个 ✅ 等于没结论：最后必须有一句「现在到底有没有事」
  const labelOf = (line) => line.replace(/^(?:❌|⚠️|ℹ️|✅)\s*/, '').split('：')[0];
  const badLines = lines.filter((line) => line.startsWith('❌'));
  const warnLines = lines.filter((line) => line.startsWith('⚠️'));
  lines.push('');
  if (badLines.length) {
    lines.push(`结论：有 ${badLines.length} 项不通（${badLines.map(labelOf).join('、')}），先修这一项，其余多半是连带`);
  } else if (warnLines.length) {
    lines.push(`结论：核心都通，${warnLines.length} 项提醒（${warnLines.map(labelOf).join('、')}），不影响群友用`);
  } else {
    lines.push('结论：全部正常，不用管');
  }

  lines.push('', `⏱ 总耗时：${Date.now() - t0}ms`);
  return lines.join('\n');
}

const DIAG_KEYBOARD = {
  inline_keyboard: [
    [{ text: '🔄 再检一次', callback_data: 'a:diag' }],
    [{ text: '🔧 只重挂钩子（不动积压）', callback_data: 'a:fixhook' }],
    [{ text: '🧹 重挂钩子并清空积压', callback_data: 'a:fixhookdrop' }],
    [{ text: '⬅️ 回后台面板', callback_data: 'a:panel' }],
  ],
};

/** webhook 卡住（连接被重置、更新一直不消化）时一键重挂：先删再挂，积压不动 */
async function resetWebhook(env, dropPending = false) {
  const tg = async (method, payload) => {
    const response = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    });
    return response.json().catch(() => ({}));
  };

  const before = await tg('getWebhookInfo');
  const url = (before && before.result && before.result.url) || 'https://coda-plugins-bot.2849846457.workers.dev/';

  // 一条命令搞定：setWebhook 自带 drop_pending_updates，
  // 不再先 delete 再 set —— 中间那一步失败就会把机器人弄成「地址空、彻底聋」。
  const set = await tg('setWebhook', {
    url,
    secret_token: env.WEBHOOK_SECRET || undefined,
    allowed_updates: ['message', 'channel_post', 'callback_query', 'chat_member'],
    drop_pending_updates: Boolean(dropPending),
  });

  let after = await tg('getWebhookInfo');
  let info = (after && after.result) || {};
  if (!info.url) {
    // 万一没挂上，立刻再补一次，避免留一个空钩子
    await tg('setWebhook', {
      url,
      secret_token: env.WEBHOOK_SECRET || undefined,
      allowed_updates: ['message', 'channel_post', 'callback_query', 'chat_member'],
    });
    after = await tg('getWebhookInfo');
    info = (after && after.result) || {};
  }

  const lines = [
    dropPending ? '🔧 钩子已重挂，并清空了积压' : '🔧 钩子已重挂',
    '',
    `挂新钩子：${set.ok ? '成功' : `失败（${set.description || '未知'}）`}`,
    `当前地址：${info.url ? '正常' : '空的（值守会自动补挂）'} · 待处理 ${info.pending_update_count || 0} 条`,
  ];
  if (info.last_error_message) lines.push(`最近的报错：${info.last_error_message}`);
  else lines.push('当前没有报错记录。');
  return lines.join('\n');
}

async function statusText(env) {
  const [index, state, sources] = await Promise.all([
    fetchJson(INDEX_URL),
    stateJson(env, 'telegram'),
    stateJson(env, 'sources'),
  ]);
  const plugins = (index && index.plugins) || [];
  const tracked = Object.keys((sources && sources.plugins) || {}).sort();
  const last = (state && state.last_run) || null;
  const lines = [
    '📊 状态',
    '',
    `插件 ${plugins.length} 个${tracked.length ? ` · 跟 ${tracked.length} 个上游` : ' · 暂未跟上游'}`,
  ];
  if (last && last.at) {
    const n = (last.results || []).length;
    lines.push(`上轮 ${jst(last.at)}（${last.kind === 'sync' ? '巡检' : '收件'}，${n} 条）`);
    if (tracked.length) lines.push(`跟的是：${tracked.join('、')}`);
  } else {
    lines.push('上轮：还没有记录');
  }
  lines.push('', INDEX_URL);
  return lines.join('\n');
}

/** 源里的插件逐条列出来（用 App 导入后真正显示的名字 name，不是内部 id） */
async function pluginRows() {
  const index = await fetchJson(INDEX_URL);
  const plugins = (index && index.plugins) || [];
  return plugins
    .map((p) => `${String(p.name || p.id || '').trim()} ${p.version}`)
    .sort((a, b) => a.localeCompare(b, 'zh'));
}

async function pluginsText() {
  const rows = await pluginRows();
  if (!rows.length) return '没读到插件清单，稍后再试。';
  return [`🎵 ${rows.length} 个插件`, '', ...rows].join('\n');
}

/** 三种文件各装哪里 —— 群里第二高频的问题 */
function installText() {
  return [
    '📦 群文件先看后缀名，别装错地方',
    '',
    '① .codaplugin —— Coda 插件',
    'Coda 里点设置 → 插件 → 从文件安装',
    '',
    '② .js —— 音源文件',
    '拿到的是 zip 就先解压，再 Coda 设置 → 自定义源管理 → 本地导入，选里面的 .js',
    '',
    '③ .dylib / .deb —— 注入类插件（第三方开发，不是必需）',
    '用签名软件或巨魔、越狱注入进 Coda 本体，跟 Coda 设置无关',
  ].join('\n');
}

/** 连 Coda 本体都还没装的人：先给安装包，再说怎么装 */
function codaText() {
  return [
    '📲 怎么安装 Coda',
    '',
    '① 安装包从哪来（二选一）',
    '· 群文件里面寻找相应安装包',
    '· 开源仓库的 Releases 页面下载',
    'github.com/Wow-CaiCai/Coda/releases',
    '',
    '② iOS系统使用 .ipa 安装包：用巨魔（TrollStore）或自签工具安装',
    '③ Mac系统使用 .zip 安装包：解压后把「Coda.app」拖进「应用程序」文件夹',
  ].join('\n');
}

async function sourceText() {
  const lines = [
    '🔗 插件源合集-自动同步',
    '（复制下方任意一条链接添加）',
    '',
    '① GitHub直链（推荐，更新最快）',
    INDEX_URL,
    '',
    '② 镜像链接（国内更顺畅，最多滞后 5 分钟）',
    INDEX_MIRROR,
    '',
    '添加方法：设置 → 插件 → 插件源 → 添加插件源',
    '',
    '⚠️ 插件安装不上或更新不了时：把这条插件源删掉，再用上面的链接重新添加一次',
    '（多数是本地缓存的旧清单卡住了，重加一遍就好，插件本身不用卸载）',
  ];
  // 清单原来是一个单独按钮，现在并在这一条里：加完源就能直接看到源里有什么
  const rows = await pluginRows();
  if (rows.length) {
    lines.push('', '———— 源里现在有什么 ————', '', `🎵 ${rows.length} 个插件`, '', ...rows);
  }
  return lines.join('\n');
}

/** 日志：默认只给一条汇总，细分走下面的按钮（回调 l:*），分类表见 LOG_SECTIONS */
/**
 * 日志分类登记表 —— 唯一入口。
 * 新增分类只在这里加一行：汇总会自动多一行、键盘会自动多一个按钮、/log 别名自动生效。
 * actions: 对应上方「收件/巡检」结果里的动作名；不写就是全部。
 */
const LOG_SECTIONS = [
  { id: 'update', label: '✅ 更新', aliases: ['update', 'upd', '更新'], actions: ['更新'] },
  { id: 'add', label: '🆕 新增', aliases: ['add', 'new', '新增'], actions: ['新增'] },
  { id: 'skip', label: '⏭ 跳过', aliases: ['skip', '跳过'], actions: ['跳过'] },
  { id: 'latest', label: '👍 已最新', aliases: ['latest', '最新'], actions: ['最新'] },
  { id: 'fail', label: '❌ 失败', aliases: ['fail', 'err', 'error', '失败', '错误', '报错'], actions: ['失败'] },
  { id: 'deny', label: '⛔ 被拒', aliases: ['deny', 'reject', '拒绝', '被拒'], actions: ['拒绝'] },
  { id: 'note', label: '🔧 提示', aliases: ['note', 'log', '提示', '日志'], actions: ['日志'] },
  { id: 'all', label: '📄 全部', aliases: ['all', '全部', '所有'], actions: null },
];

const LOG_BY_ID = Object.fromEntries(LOG_SECTIONS.map((item) => [item.id, item]));

const LOG_ALIASES = (() => {
  const map = {};
  for (const item of LOG_SECTIONS) {
    map[item.id] = item.id;
    for (const alias of item.aliases) map[alias.toLowerCase()] = item.id;
  }
  return map;
})();

/** 一条汇总 + 三个按钮：想自己催一次就点「现在核对」，要翻细节点「逐条明细」，看完能回面板 */
const LOG_KEYBOARD = { inline_keyboard: [
  [{ text: '🔄 现在核对上游', callback_data: 'a:sync' }],
  [{ text: '📄 逐条明细', callback_data: 'l:all' }],
  [{ text: '⬅️ 回后台面板', callback_data: 'a:panel' }],
] };
const LOG_BACK_KEYBOARD = { inline_keyboard: [
  [{ text: '🔄 现在核对上游', callback_data: 'a:sync' }],
  [{ text: '↩️ 只看汇总', callback_data: 'l:refresh' }],
  [{ text: '⬅️ 回后台面板', callback_data: 'a:panel' }],
] };

/** 定时巡检每 6 小时整点（北京 2/8/14/20 点），算出下一次是几点 */
function nextSyncHint() {
  const now = Date.now();
  for (let step = 0; step <= 1; step += 1) {
    for (const hour of [2, 8, 14, 20]) {
      const base = new Date(now + 8 * 3600 * 1000);
      const stamp = Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() + step, hour) - 8 * 3600 * 1000;
      if (stamp > now) {
        const date = new Date(stamp + 8 * 3600 * 1000);
        return `${String(date.getUTCHours()).padStart(2, '0')}:00`;
      }
    }
  }
  return '';
}

/** 按行切，单条消息不超 Telegram 的 4096 上限 */
function splitText(text, limit = 3500) {
  const out = [];
  let buf = '';
  for (const line of String(text).split('\n')) {
    if (buf && buf.length + line.length + 1 > limit) { out.push(buf); buf = line; }
    else buf = buf ? `${buf}\n${line}` : line;
  }
  if (buf) out.push(buf);
  return out;
}

/** 日志里把内部 id（bilibili）换成人看得懂的名字；取不到就原样 */
let PLUGIN_NAME_CACHE = { at: 0, map: {} };
async function pluginNames() {
  const fresh = Date.now() - PLUGIN_NAME_CACHE.at < 30 * 60 * 1000;
  if (fresh && Object.keys(PLUGIN_NAME_CACHE.map).length) return PLUGIN_NAME_CACHE.map;
  try {
    const index = await fetchJson(INDEX_URL);
    const map = {};
    for (const item of (index && index.plugins) || []) {
      if (item && item.id && item.name) map[String(item.id).toLowerCase()] = String(item.name);
    }
    PLUGIN_NAME_CACHE = { at: Date.now(), map };
  } catch { /* 名字不重要，取不到就显示 id */ }
  return PLUGIN_NAME_CACHE.map;
}

function prettyDetail(detail, names) {
  const text = String(detail);
  const head = text.match(/^([A-Za-z0-9._-]+)(\s|，)/);
  if (!head) return text;
  const cn = names[head[1].toLowerCase()];
  return cn ? `${cn}${text.slice(head[1].length)}` : text;
}

/** 投稿记录与"运行记录"共用一套按钮：今天 / 昨天 / 上一轮 / GitHub 失败 */
function feedKeyboard() {
  return RUN_KEYBOARD;
}

/** 人名的统一写法：名字 + @username */
function personName(user) {
  const u = user || {};
  const real = [u.first_name, u.last_name].filter(Boolean).join(' ').trim();
  const handle = u.username ? `@${u.username}` : '';
  if (real && handle) return `${real}（${handle}）`;
  if (real) return real;
  if (handle) return handle;
  return u.id ? `id ${u.id}` : '匿名';
}

/**
 * 记一条「投稿事件」：谁、在哪个群/频道、什么时候、传了什么文件。
 * 结果（更新了哪个版本）由 recordFeedRun 按时间配到这一条上。
 */
async function recordSubmission(env, message) {
  if (!env.STATS) return;
  const chat = message.chat || {};
  const from = message.from || message.sender_chat || {};
  const doc = message.document || {};
  const at = Number(message.date || Math.floor(Date.now() / 1000));
  const day = dayKeyOf(at);
  const key = `feed:${day}`;
  let feed = {};
  try { feed = JSON.parse((await env.STATS.get(key)) || '{}') || {}; } catch { /* 坏了重建 */ }
  const subs = Array.isArray(feed.subs) ? feed.subs : [];
  subs.push({
    at,
    name: personName(from),
    uid: from.id || 0,
    where: chat.title || (chat.type === 'private' ? '私聊' : chat.username || String(chat.id || '')),
    files: doc.file_name ? [doc.file_name] : [],
    caption: String(message.caption || '').replace(/\s+/g, ' ').slice(0, 60),
  });
  try {
    await env.STATS.put(key, JSON.stringify({ ...feed, subs: subs.slice(-80) }), { expirationTtl: 60 * 60 * 24 * 35 });
  } catch (error) {
    console.error('写投稿事件失败', error && error.message);
  }
}

/** 北京时间自然日，YYYY-MM-DD */
function dayKeyOf(seconds) {
  const date = new Date(Number(seconds) * 1000 + 8 * 3600 * 1000);
  return date.toISOString().slice(0, 10);
}

function shortTime(seconds) {
  const date = new Date(Number(seconds) * 1000 + 8 * 3600 * 1000);
  return `${String(date.getUTCHours()).padStart(2, '0')}:${String(date.getUTCMinutes()).padStart(2, '0')}`;
}

/**
 * 把每一轮收件/巡检的结果按天记下来（feed:<北京日>），动作记录只落一次。
 * 一天几轮就是几次读+两次写，量很小；配额满时静默跳过，不影响收件。
 */
async function recordFeedRun(env) {
  if (!env.STATS) return;
  let state = null;
  try { state = await stateJson(env, 'telegram'); } catch { return; }
  const last = (state && state.last_run) || null;
  if (!last || !last.at) return;

  const day = dayKeyOf(last.at);
  const key = `feed:${day}`;
  let feed = {};
  try { feed = JSON.parse((await env.STATS.get(key)) || '{}') || {}; } catch { /* 坏了就重建 */ }
  const runs = Array.isArray(feed.runs) ? feed.runs : [];
  if (runs.some((run) => Number(run.at) === Number(last.at))) return;
  runs.unshift({ at: Number(last.at), kind: last.kind || 'ingest', results: (last.results || []).slice(0, 40) });
  try {
    // 必须把 subs 一起带上：同一天里「投稿事件」和「处理结果」都在这一个 key 上，
    // 这里只写 runs 会把当天已经记下的投稿整段抹掉，日报里就只剩处理结果、没有人。
    await env.STATS.put(key, JSON.stringify({ ...feed, runs: runs.slice(0, 60) }), { expirationTtl: 60 * 60 * 24 * 35 });
  } catch (error) {
    console.error('写投稿记录失败', error && error.message);
  }
}

/** 一天的投稿：一次投稿一行，说明动了什么；点「逐条明细」看每一包的原文 */
async function feedText(env, arg) {
  const raw = String(arg || '').trim();
  let stamp = Date.now() / 1000;
  if (raw === '昨天' || raw === 'yesterday') stamp -= 86400;
  else if (raw === '前天') stamp -= 172800;
  else if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) stamp = Date.parse(`${raw}T12:00:00+08:00`) / 1000;
  const day = dayKeyOf(stamp);
  const names = await pluginNames();

  let feed = {};
  if (env.STATS) {
    try { feed = JSON.parse((await env.STATS.get(`feed:${day}`)) || '{}') || {}; } catch { /* 没记录 */ }
  }
  const runs = (Array.isArray(feed.runs) ? feed.runs : [])
    .filter((run) => run && run.at)
    .sort((a, b) => b.at - a.at);

  // 投稿事件聚批次：同一个人、同一个群、间隔 3 分钟内的多条消息算一次投稿（一次拖 11 个包就是 11 条消息）
  const subs = (Array.isArray(feed.subs) ? feed.subs : []).slice().sort((a, b) => a.at - b.at);
  const batches = [];
  for (const sub of subs) {
    const last = batches[batches.length - 1];
    if (last && last.name === sub.name && last.where === sub.where && sub.at - last.end <= 180) {
      last.end = sub.at;
      last.files.push(...(sub.files || []));
      if (!last.caption && sub.caption) last.caption = sub.caption;
    } else {
      batches.push({
        at: sub.at, end: sub.at, name: sub.name, where: sub.where,
        files: [...(sub.files || [])], caption: sub.caption || '', used: false,
      });
    }
  }

  if (!runs.length && !batches.length) {
    return [`📥 ${day} 没有投稿记录。\n\n（记录从今天开始按天存，只留 35 天；想看某天发「投稿 12-15」）`];
  }

  const all = runs.flatMap((run) => (run.results || []));
  const count = (action) => all.filter(([a]) => a === action).length;
  const lines = [
    `📥 ${day} · ${batches.length} 次投稿 · ${runs.length} 轮处理 · ${all.length} 个包`,
  ];
  const parts = ['更新', '新增', '失败', '拒绝', '跳过', '最新']
    .map((a) => [a, count(a)])
    .filter(([, n]) => n > 0)
    .map(([a, n]) => `${ICON[a] || '•'} ${a} ${n}`);
  if (parts.length) lines.push(parts.join(' · '));

  // 每轮处理配最近的、还没配过的投稿批次（10 分钟内）
  const ordered = runs.slice().sort((a, b) => a.at - b.at);
  const pairs = [];
  for (const run of ordered) {
    let best = null;
    for (const batch of batches) {
      if (batch.used) continue;
      if (batch.at > run.at + 60) continue;
      if (run.at - batch.end > 900) continue;
      if (!best || Math.abs(run.at - batch.end) < Math.abs(run.at - best.end)) best = batch;
    }
    if (best) best.used = true;
    pairs.push({ run, batch: best });
  }
  for (const batch of batches) {
    if (!batch.used) pairs.push({ run: null, batch });
  }

  const filesText = (files) => {
    const unique = [...new Set(files.filter(Boolean))];
    if (!unique.length) return '一条消息';
    if (unique.length <= 2) return unique.join('、');
    return `${unique.length} 个文件`;
  };

  for (const { run, batch } of pairs) {
    const when = shortTime(run ? run.at : batch.at);
    const who = batch
      ? `${batch.name}在「${batch.where}」投稿 ${filesText(batch.files)}`
      : `${run.kind === 'sync' ? '定时巡检' : '收到投稿'}`;
    lines.push('', `${when} ${who}`);

    if (!run) {
      lines.push('  ⏳ 还在处理，出结果我再更新到这条');
      continue;
    }
    const items = (run.results || []).map(([a, d]) => [a, prettyDetail(d, names)]);
    const moved = items.filter(([a]) => ['更新', '新增', '失败', '拒绝', '日志'].includes(a));
    if (moved.length) {
      for (const [a, d] of moved) lines.push(`  ${ICON[a] || '•'} ${d}`);
      const skipped = items.length - moved.length;
      if (skipped) lines.push(`  ⏭ 另外 ${skipped} 个同版本，没动`);
    } else {
      lines.push(items.length ? `  ⏭ ${items.length} 个全部同版本，没动` : '  （这一轮没有包）');
    }
  }
  // 真的分开返回：以前这里 splitText(...) 之后又 join('\n')，等于没切，
  // 一天几十轮处理 + 几十条投稿时整段会超过 Telegram 的 4096 字上限，一条都发不出去。
  const pages = splitText(lines.join('\n'));
  return pages.length > 1 ? pages.map((page, i) => `${page}\n（${i + 1}/${pages.length}）`) : pages;
}

async function logText(env, arg) {
  const state = await stateJson(env, 'telegram');
  const last = (state && state.last_run) || null;
  if (!last || !last.at) return ['还没有运行记录，等下一条投稿进来就有了。'];

  const when = jst(last.at);
  const kind = last.kind === 'sync' ? '定时巡检' : '收到投稿';
  const names = await pluginNames();
  const results = (last.results || [])
    .filter((r) => Array.isArray(r) && r.length === 2)
    .map(([a, d]) => [a, prettyDetail(d, names)]);
  const raw = String(arg || '').trim().toLowerCase();
  const want = raw === 'refresh' ? null : LOG_ALIASES[raw] || null;
  const unknown = raw && raw !== 'refresh' && !want ? `⚠️ 没有「${arg}」这个分类，先给你汇总：\n\n` : '';
  const countOf = (section) => results.filter(([a]) => section.actions && section.actions.includes(a)).length;

  // 不带参数：一条汇总，只说人真正关心的三件事：动没动、失败没失败、什么时候
  if (!want) {
    if (!results.length) return [`${unknown}🧾 上一轮：${kind} · ${when}（${agoText(last.at)}）\n\n这一轮没有收到包。`];
    const lines = [`🧾 上一轮：${kind} · ${when}（${agoText(last.at)}）· 共 ${results.length} 条`];

    const quiet = ['skip', 'latest'].map((id) => LOG_BY_ID[id]).filter((sec) => countOf(sec) > 0);
    if (quiet.length) {
      lines.push(quiet.map((sec) => `${sec.label} ${countOf(sec)}`).join(' · '));
      const skipped = results.filter(([a]) => a === '跳过' || a === '最新').map(([, d]) => String(d));
      const sameVersion = skipped.length > 0 && skipped.every((d) => /已在|同版本|已是最新|源为/.test(d));
      if (sameVersion) {
        const names = [...new Set(skipped.map((d) => d.split(/[ 　，]/)[0]).filter(Boolean))];
        const brief = names.slice(0, 8).join('、') + (names.length > 8 ? ` 等 ${names.length} 个` : '');
        lines.push(`（${brief}：版本和仓库里的一样，不用动）`);
      }
    }
    const notable = ['update', 'add', 'fail', 'deny', 'note'].map((id) => LOG_BY_ID[id]).filter((sec) => countOf(sec) > 0);
    if (!notable.length) {
      lines.push('', '这一轮没动任何文件。');
      lines.push(`（下次定时巡检 ${nextSyncHint()}；有人投稿会立刻刷新，也可以点下面「现在核对上游」）`);
      return [`${unknown}${lines.join('\n')}`];
    }
    for (const sec of notable) {
      lines.push('', `${sec.label} ${countOf(sec)}`);
      const list = results.filter(([a]) => sec.actions.includes(a));
      let shown = list;
      let tail = 0;
      if (sec.id === 'note' && list.length > 5) { shown = list.slice(0, 5); tail = list.length - 5; }
      for (const [a, d] of shown) lines.push(`${ICON[a] || '•'} ${d}`);
      if (tail) lines.push(`…还有 ${tail} 条，点「📄 逐条明细」看全`);
    }
    return [`${unknown}${lines.join('\n')}`];
  }

  // 指定分类（只支持 /log 更新 这类手动用法，界面上不再给按钮）
  const section = LOG_BY_ID[want];
  const list = section.actions ? results.filter(([a]) => section.actions.includes(a)) : results;
  const head = `${section.label} · ${list.length} 条（上一轮 ${when}，${agoText(last.at)}）`;
  if (!list.length) return [`${head}\n\n上一轮没有这一类，说明没发生过。`];

  const body = `${head}\n\n${list.map(([a, d]) => `${ICON[a] || '•'} ${d}`).join('\n')}`;
  const parts = splitText(body);
  return parts.length > 1 ? parts.map((part, i) => `${part}\n（${i + 1}/${parts.length}）`) : parts;
}

// ---------------- 群里的命令 ----------------

const SOURCE_WORDS = ['插件源', '插件源链接', '插件源地址', '/source', '插件', '平台插件'];
const LIST_WORDS = ['清单', '插件清单', '插件列表', '/plugins', '/list'];   // 清单已并进插件源卡
const AUDIO_WORDS = ['音源', '/audio', '音源文件', '音源链接', '音源地址', '音源在哪', '音源消息'];
// 群里也常把音源叫「自定义源」，认这个说法，但这几个词不能单独当整条命令
const AUDIO_NOUNS = ['音源', '自定义源', '自定源'];
const INSTALL_WORDS = ['装法', '安装', '怎么装', '怎么安装', '/install'];
const START_WORDS = ['/start', '/menu', '/help', '/命令', '菜单', '帮助', '面板'];
const DONATE_WORDS = ['赞助', '赞助coda', '赞助 Coda', '捐赠', '打赏'];
const WELCOME_WORDS = ['/welcome', '/hello', '重新欢迎我', '欢迎我', '再看欢迎卡', '欢迎卡'];
const CARPLAY_WORDS = ['carplay', '/carplay', 'car play', '关于carplay', 'carplay说明'];
const ISLAND_WORDS = ['灵动岛', '/island', '关于灵动岛', '灵动岛说明', 'dynamic island'];
const MODIFIED_WORDS = ['二改版', '群友二改版', 'coda二改版', '/modified', '7obu', '7obu修改版'];

/**
 * 触发词命中：返回 { kind, strong }。
 *   strong=true  —— 整条消息就是这个词本身（「菜单」「插件源」「/装法@机器人」这种，
 *                   允许前面点名、后面挂一个 @机器人，但不许夹带别的话）；
 *   strong=false —— 弱匹配：靠「取第一个词去比」「被点名后再按包含找」这类沾上的，
 *                   比如「@机器人 怎么装插件」「菜单 一下」。弱匹配一律不删人家原话。
 * 只认「整条就是这个词」或 slash 命令，绝不吃正常聊天里的半句话。
 */
function commandMatch(text) {
  const hit = (kind, strong = true) => ({ kind, strong });
  // 先把开头点名的 @机器人 去掉：「@Bot /help」和「/help」一样对待
  const value = String(text || '')
    .trim()
    .replace(new RegExp(`^@${BOT_USERNAME}[,\\s]+`, 'i'), '')
    .replace(new RegExp(`@${BOT_USERNAME}$`, 'i'), '') // 「/菜单@机器人」这种结尾点名的也认
    .trim();
  if (!value) return null;
  // 「@我 广告 原文」= 试判一条消息。必须「广告」单独成词（后面跟空白/冒号，或者就到头），
  // 「广告词」「这个广告怎么样」这类正常说话不能误伤
  if (value === '广告') return hit('probe');
  if (/^广告[\s,，:：]/.test(value)) {
    // 「广告 原文」= 明确让我判这一条；后面还挂着一串词的当正常说话，不撤他的消息
    const parts = value.split(/[\s,，:：]+/).filter(Boolean);
    return hit('probe', parts.length === 2);
  }
  // 「小助手」三个字也是叫面板的口令：整条就这三个字（允许末尾一个标点），
  // 不跟着别的字走 —— 「小助手 怎么装插件」这类正常提问不能被它劫走
  if (/^小助手[!！。.，,~～]?$/.test(value)) return hit('menu');
  if (SOURCE_WORDS.includes(value)) return hit('source');
  if (LIST_WORDS.includes(value)) return hit('source');
  if (INSTALL_WORDS.includes(value)) return hit('install');
  if (START_WORDS.includes(value)) return hit('menu');
  if (DONATE_WORDS.includes(value)) return hit('donate');
  if (WELCOME_WORDS.includes(value)) return hit('welcome');
  // 重新要一张验证卡：被收权的人卡丢了（老客户端不显示 ephemeral / 自己划掉了）就靠这句自救
  if (/^\/?(?:验证|verify|重新验证)$/i.test(value)) return hit('gate');
  if (CARPLAY_WORDS.includes(value.toLowerCase())) return hit('carplay');
  if (ISLAND_WORDS.includes(value.toLowerCase())) return hit('island');
  if (MODIFIED_WORDS.includes(value.toLowerCase())) return hit('modified');
  if (AUDIO_WORDS.includes(value.toLowerCase())) return hit('audio');
  // 从这里往下都是弱匹配的范畴：只看第一个词、或者按包含找。
  // 只有「整条就一个词」（「/装法」「菜单@机器人」这种剥完只剩一个 token）才算强命中
  const tokens = value.split(/[\s@]+/).filter(Boolean);
  const whole = tokens.length === 1;
  const head = tokens[0].toLowerCase();
  const bare = head.replace(/^\//, '');   // 「/菜单」「/帮助」和「菜单」「帮助」一样处理
  if (bare === 'source') return hit('source', whole);
  if (bare === 'plugins' || bare === 'list') return hit('source', whole);   // 清单已并进插件源卡
  if (bare === 'install') return hit('install', whole);
  // 「/测 原文」：试判一条消息，只回管理员
  if (bare === '测' || bare === '测广告' || bare === 'test' || bare === 'spamtest') return hit('probe', whole);
  if (START_WORDS.map((w) => w.replace(/^\//, '').toLowerCase()).includes(bare)) return hit('menu', whole);
  if (DONATE_WORDS.map((w) => w.replace(/^\//, '').toLowerCase()).includes(bare)) return hit('donate', whole);
  if (WELCOME_WORDS.map((w) => w.replace(/^\//, '').toLowerCase()).includes(bare)) return hit('welcome', whole);
  if (bare === 'carplay') return hit('carplay', whole);
  if (bare === 'island' || bare === '灵动岛') return hit('island', whole);
  if (bare === 'audio' || bare === '音源') return hit('audio', whole);

  // 点名了（@机器人）或者写了斜杠命令，就当他是在问这件事：
  // 「@机器人 怎么装插件」「/菜单 一下」这种不再因为多了几个字被无视
  const raw = String(text || '');
  const addressed = new RegExp(`@${BOT_USERNAME}`, 'i').test(raw) || value.startsWith('/');
  if (addressed) {
    const groups = [
      ['source', [...SOURCE_WORDS, ...LIST_WORDS]], ['install', INSTALL_WORDS],
      ['menu', START_WORDS], ['donate', DONATE_WORDS], ['welcome', WELCOME_WORDS],
      ['carplay', CARPLAY_WORDS], ['island', ISLAND_WORDS],
    ];
    const lower = value.toLowerCase();
    for (const [kind, words] of groups) {
      const found = words.some((w) => {
        const t = String(w).toLowerCase();
        return lower.includes(t) || lower.includes(t.replace(/^\//, ''));
      });
      if (found) return hit(kind, false);
    }
  }
  return null;
}

/** 只要命中类型的老接口：私聊/群里判断「这条要不要交给命令处理」都是它 */
function groupCommand(text) {
  const m = commandMatch(text);
  return m ? m.kind : null;
}

/**
 * 群里有人发「插件源」或点了 /start，按优先级给到只有他本人看得见的内容：
 *   1. 群内 ephemeral 消息（Bot API 10.2 起支持）：直接显示在群里，但只有他一个人看得到，
 *      不用他先私聊机器人，也不用把内容在群里公开一瞬；
 *   2. 万一平台不收这个参数（老版本回 400），退回私聊发给他；
 *   3. 还不行（从没私聊过机器人）就发一条提示，提示 HINT_LINGER 秒后自己撤掉，不给群里留垃圾。
 * 发成功之后，把他那条命令消息删掉（普通文本「插件源」别人是看得见的；ephemeral 命令本来就不可见）。
 */
async function handleGroupCommand(message, env, ctx) {
  const chat = message.chat || {};
  const from = message.from || {};
  const userId = from.id;
  if (!userId) return;

  const match = commandMatch(message.text);
  const kind = match ? match.kind : null;
  // 强命中（整条就是那个词）才配撤掉他自己发的那条；弱匹配是「沾上的」，
  // 人家可能正在正常说话，原话一个字都不动
  const strong = Boolean(match && match.strong);

  // 试判：群里 @我 发「/测 原文」，结论只给管理员一个人看，他那条指令也撤掉，不在群里刷屏
  if (kind === 'probe') {
    const arg = String(message.text || '')
      .replace(new RegExp(`^@${BOT_USERNAME}[,\\s]+`, 'i'), '')
      .replace(/^广告[\s,，:：]*/i, '')
      .replace(/^\/(?:测|测广告|test|spamtest)(?:@\w+)?\s*/i, '')
      .trim();
    const isAdmin = env.ADMIN_CHAT_ID && String(userId) === String(env.ADMIN_CHAT_ID);
    if (!isAdmin) {
      // 别人发这句不能白放过——否则「@我 广告 <广告正文>」就成了一条绕过拦截的后门，
      // 所以照样交回广告检测，只是不给判定结果
      await guardGroupSpam(message, env);
      return;
    }
    const target = message.reply_to_message || null;
    if (arg) {
      await sendEphemeral(env, chat.id, userId, await spamTestText(env, arg));
    } else if (target) {
      // 回复某条广告 +「@我 广告」：这是在给这条定性，不只想看结论
      await sendEphemeral(env, chat.id, userId, await spamActOnReply(env, chat, target));
    } else {
      await sendEphemeral(env, chat.id, userId, [
        '想让我判哪条，两种说法都行：',
        '',
        '· 点那条消息「回复」，发「广告」',
        '· 或者把原文跟在我后面：@我 广告 原文',
      ].join('\n'));
    }
    if (strong && message.message_id) await deleteMessage(env, chat.id, message.message_id);
    return;
  }

  // 自助要验证卡：只有他本人能点（gv 回调会核对 uid），点了立刻还权；不进 KV
  if (kind === 'gate') {
    const body = [
      '🔐 验证卡',
      '',
      '点下面这个按钮，我立刻把发言权还给你。',
      '这个按钮不过期，早看到晚看到点都行。',
    ].join('\n');
    const shown = await sendEphemeral(env, chat.id, userId, body, gateKb(userId, false));
    if (!shown) await sendEphemeral(env, chat.id, userId, '先私聊我发一句「验证」，我把卡发到私聊里。');
    if (strong && message.message_id) await deleteMessage(env, chat.id, message.message_id);
    return;
  }

  const card = await cardPayload(kind, env);

  // 赞助：图不能走 ephemeral，先私发两张码；私发不出去再给一条带说明的文字卡
  if (kind === 'donate') {
    await rememberGroup(env, chat.id);
    // 先私发给他本人；私发不进去再只对他本人说一句怎么开通
    const sent = await sendDonate(env, String(userId), null);
    if (sent) {
      await sendEphemeral(env, chat.id, userId, DONATE_DM_OK, PANEL_KEYBOARD);
    } else {
      await sendEphemeral(env, chat.id, userId, DONATE_FALLBACK, DONATE_KB);
    }
    if (strong && message.message_id) await deleteMessage(env, chat.id, message.message_id);
    return;
  }
  // 顺手记下群 id：ephemeral 的按钮回调可能不带 message，兜底要用
  await rememberGroup(env, chat.id);
  // 强命中的触发词（整条就是「菜单/插件源/装法」或纯 slash 命令）才撤掉他那条：
  // 卡片已经只发给他一个人了，群里那条留着就是一句没人接的话。
  // 弱匹配（「@机器人 怎么装插件」「菜单 一下」）是他自己的话，留着不动
  const removable = strong && Boolean(message.message_id);
  const privateBody = card.text;

  // 1) 首选：群内只有他可见的临时消息
  if (await sendEphemeral(env, chat.id, userId, privateBody, card.kb)) {
    if (removable) await deleteMessage(env, chat.id, message.message_id);
    return;
  }

  // 2) 退路：私聊
  const sent = await sendMessage(env, String(userId), card.text, false, null, card.kb);
  if (sent) {
    // 私发成功：把群里那条命令抹掉，别让闲聊里堆满 /start@Bot
    if (removable) await deleteMessage(env, chat.id, message.message_id);
    // 之前如果给他留过「先点 /start」的提示，也一起收掉
    const stale = await recall(`hint-msg:${chat.id}:${userId}`);
    if (stale) await deleteMessage(env, chat.id, Number(stale));
    return;
  }

  // 3) 兜底：先再试一次 ephemeral（上一次可能只是网络抖动），还是不行才公开发一条自我撤回的提示
  const who = from.username ? `@${from.username}` : (from.first_name || '你');
  const hintText = lastResortHint(who);
  if (await sendEphemeral(env, chat.id, userId, hintText)) return;

  const key = `source-hint:${chat.id}:${userId}`;
  if (await cached(key)) return;
  await remember(key, 86400);

  const hintId = await sendMessage(
    env,
    chat.id,
    `${hintText}\n（这条提示 ${HINT_LINGER} 秒后自动消失）`,
    false,
    message.message_id,
  );
  if (!hintId) return;

  await rememberValue(`hint-msg:${chat.id}:${userId}`, hintId, 86400);
  // 提示先留 HINT_LINGER 秒，随后自动删除（借 waitUntil 撑住这次请求）
  ctx.waitUntil(
    (async () => {
      await sleep(HINT_LINGER * 1000);
      await deleteMessage(env, chat.id, hintId);
    })(),
  );
}

// ---------------- 群广告拦截 ----------------
// 刻意收窄的边界（宁漏不误伤）：
//   1. 只处理群里的文字/图文消息；带文件的（插件投稿）一律不碰，那是收件流程的活。
//   2. 只删不封：不做自动踢人/禁言。拉黑谁由管理员点按钮决定。
//   3. 拿不准的不删，只发一张带按钮的卡给管理员，人来定。
//   4. 删掉的每条都留档给管理员，误删能看见删的是什么、能还原判断。
//   5. 机器人没删消息权限时不反复重试，一天最多提醒一次。
//   6. KV 放一个 meta:spam_off 就整体停用，不用改代码重发版。

const SPAM_OFF_KEY = 'meta:spam_off';
const SPAM_BLOCK_KEY = 'meta:spam_block';
const SPAM_NEWBIE_MS = 30 * 60 * 1000;
// 进群洪水提醒（同一邀请链接 15 分钟进 5 人以上就发一张撤链接的卡）：
// 2026-12-24 用户明确说「别给我发这个了」，关掉推送；改回 true 就恢复，逻辑一行没删
// 进群洪水 2026-12-31 起改成自动处置，不再靠这张卡（保留常量只为兼容老配置里的引用）

// 强特征：出现就删，不问模型。只收「正常讨论里几乎不可能出现」的写法
// 明确黑产词：这些在本群没有任何正常用途，第一次就封（老的「推广话术」那条仍按累计次数
// 走，因为里面还混着「代开发票」这种可能被群友拿来问一嘴的词）
const SPAM_HARD_BAN_NOW = ['黑产话术'];
const SPAM_HARD = [
  [/t\.me\/(?:\+|joinchat)/i, '群邀请链接'],
  [/(?:博彩|菠菜|棋牌|时时彩|六合彩|下注|洗码|包赔包赚|日赚|躺赚|刷单|跑分|代收款)/, '黑产话术'],
  [/(?:博彩|菠菜|棋牌|时时彩|六合彩|下注|洗码|包赔包赚|日赚|躺赚|刷单|跑分|代收款|无抵押|秒下款|代开发票)/, '推广话术'],
  [/(?:约炮|裸聊|上门服务|特殊服务|一夜情|楼凤)/, '色情引流'],
];

// 下面这套是「组合判定」用的零件。单看哪个词都可能是人话，
// 但「币圈词 + 金额/收益词/@账号」同时出现，在这个群里就不可能是正常聊天。
// 起因：2026-12-21「小额 BC 兑换 百来块都能滚雪球 @eiwo2e」整条漏网——
// 兑换类广告既不写「日赚」也没有链接，硬词表一条都没碰到。
const SPAM_CRYPTO = /(?:usdt|泰达币|trc20|erc20|u商|u卡|场外|otc|上分|下分|上下分|走u|收u|出u|币圈|虚拟币|btc|eth)/i;
const SPAM_MONEY = /(?:\d+|[零一二两三四五六七八九十百千万]+)\s*[来多]?\s*(?:块|元|刀|u|usdt|人民币|rmb|cny|万)/i;
const SPAM_GROW = /(?:滚雪球|翻倍|回本|保本|稳赚|包赚|日结|周结|返水|返利|彩金|首存|高佣|佣金|分成|收益|日入|月入|年入|日进|躺赚)/;
const SPAM_AT = /@[A-Za-z0-9_]{4,}/;
// 「稳定赚过仟」「轻松日入几百」这类：光有「赚」不算，得有「稳定/轻松/在家/日结」这种拉人话术垫着，
// 或者「赚 + 一个钱数」。这样才能既不漏（2026-12-31「有微支来稳定赚过仟 @Mitzoh」），
// 又不误伤（群众正常说「今天赚了好多」「这插件能赚钱吗」都不算）。
const SPAM_SCAM_EARN = /(?:稳定|轻松|躺|在家|手机|每天|日结|周结|一天|下班)[^。！？\n]{0,6}(?:赚|挣|入账|收米)|(?:赚|挣|收)[^。！？\n]{0,4}(?:仟|千|百|万|米|块|元)/;
// 黑产专属词。不单拎出来判死——群里真会有人问「有微支吗」「代收付是什么梗」，
// 必须和「收益话术」或「@一个人」同现、且不是提问语气，才算广告。
const SPAM_BLACK_WORD = /(?:微支|支微|薇支|支富宝|支付保|薇信我|加薇|加微|v信我|加我vx|加我wx|代收付|卡商|接码平台|发卡网|接单群|带单群|刷流水|跑分日结|洗码)/;
// 提问语气：正常群友问「是什么梗」「有这个吗」，广告不会这么问
const SPAM_ASKING = /(?:吗|呢|么|啥|什么|怎么|为什么|是不是|有没有|问一下|请教)/;
// 本群的正常话题词：出现这些就说明他在聊插件/音乐，不是拉人赚钱
const SPAM_GROUP_CONTEXT = /(?:插件|音源|coda|安装|装在|版本|歌词|播放|音质|歌单|闪退|崩溃|下载|ipa|apk|dylib|面板|作者|群主|管理员|封禁|机器人)/i;
// 昵称本身就是整套广告：「一单 挣 二百 主页详情」这种，收益词 + 金额同时在名字里。
// 单看「挣」不算，必须配上钱数（「接单小李」放过，「接单200一天」判死）。
const SPAM_NAME_EARN = /(?:挣|赚|一单|接单|带单|放单|日结|日赚|月入|佣金|返佣|散户|车队|代收|刷单|兼职|代做|招商|接活|有活|找活|带赚)/;
const SPAM_AD_NUM = /(?:\d{2,}|[二三四五六七八九十百千万壹贰叁肆伍陆柒捌玖]{2,})/;
// 「已放主页」「看主页」「主页详情」：这套文案不写链接，把人往主页/频道里引
// 「简介」这一族：黑产把「看主页」换成同音的「简介瞧瞧」，只写「主页」的词表就抓不到。
// 昵称里写「简介」的真人几乎没有，按引流算。注意同音生造的「剪芥悄悄」四个字全换掉、
// 一个原字都不留，正则永远够不着它——那一档只能靠「带悄悄/瞧瞧」这种邀请式尾巴去认，
// 误伤面是「真人也拿悄悄当昵称」，所以没混进这条一票封的规则里，单独放着
const SPAM_LURE_PAGE = /(?:已放主页|放主页了|看我主页|看主页|主页详情|主页有活|进主页|见我主页|主页领取|简介)/;
// 「召散户或车队」「收代理」「招徒弟」：拉人做灰产的行话，音乐插件群里绝不会有这种正常聊天
// （名字跟 SPAM_RECRUIT 区分开，那个管正文里的「招人/兼职」语气）
const SPAM_RECRUIT_AD = /(?:招|召|找|收|拉)\s*(?:散户|车队|代理|会员|徒弟|下线|卡农|刷手)/;
// 「介绍有活 一单 200」「有活，一单三百」：比「招散户」更口语的派活行话——不写链接、不提日结，
// 只报个单价，词表里那些硬词一条都碰不到（2027-01-01 群里 @KutSSNiXfOqo 就是这套）。
// 只认「介绍/安排 + 活」或「一单 + 钱数」这种结构，光有「找活」「接活」不算。
const SPAM_JOB_AD = /(?:(?:介绍|推荐|安排|派)\s*有?\s*活|有活[，,、\s]*一单|一单\s*[0-9一二三四五六七八九十百千]{2,}|一单\s*[一二三四五六七八九十]{1,2}[百千万])/;
// 黑产号常用「已销号用户 / Deleted Account」当昵称：真注销的号发不了言，
// 能说话还能反复进群的，就是在拿这个身份躲检查（2026-12-31 那波 @Mitzoh 广告全是这种）。
const SPAM_FAKE_DEAD = /(?:已\s*销\s*号|已\s*注\s*销|注销账号|账号已注销|已封号|deleted\s*(?:account|user)|tác\s*tài\s*khoản)/i;
// 「介绍日入20oo」这类：收益词后面直接跟一个钱数，但故意不写「元/块」单位，
// 好绕开 SPAM_MONEY。所以单独认一次「收益词 + 数字」，字母 O 当 0 后再比。
// 2026-12-23 漏网案例：同一个人 20 分钟里连发 4 条「介绍日入20oo」，三层规则一条都没碰到。
const SPAM_EARN_PAY = /(?:日入|月入|年入|日进|日赚|日结|周结|提成|介绍费|佣金|分红)\s*[:：]?\s*[¥￥$]?\s*\d[\d.,]*\s*(?:k|w|万|千)?/i;

// 昵称/用户名里的广告。引流号最省事的做法：文案干净得像路人，广告全写在名字上
// （「USDT 兑换 +v xxxx」「BC 兑换」），或者名字就是掩码（3Ooo、yitian8000）。
// 所以判断要看人，不能只看他发了什么。
const SPAM_NAME_WORD = /(?:兑换|换汇|汇率|结汇|代充|首存|返水|返利|彩金|usdt|泰达币|trc20|erc20|u商|场外|otc|上分|下分|跑分|接码|刷单|博彩|菠菜|棋牌|彩票|包赚|带赚|躺赚|日赚|加v|加微|加薇|私聊|私我|引流|招商|接单|兼职|名额|有活|找活|接活|缺人|招人|临时工|小时工|日薪)/i;
const SPAM_NAME_CONTACT = /(?:t\.me\/|wa\.me\/|whatsapp|@[A-Za-z0-9_]{4,}|\+?\d{7,}|vx|wx|v信|威信|薇信)/i;
const SPAM_NAME_DIGITS = /\d{4,}/;

/** 命中了返回原因（给日志和卡片用），没命中返回空串 */
function spamNameHit(from) {
  const name = [from && from.first_name, from && from.last_name, from && from.username]
    .filter(Boolean).join(' ').trim();
  if (!name) return '';
  // 昵称本身就是外语（阿语/俄语/泰语/印地…）：这批刷屏号清一色是这种名字，
  // 名字先暴露了，正文再干净也照封。带汉字或日韩文的不算（群里有人叫「月亮 搬」）。
  // 伪装成「已注销账号」的：真注销号发不了言，能说话的都是在冒充，直接封
  if (SPAM_FAKE_DEAD.test(name)) return '昵称伪装成注销号';
  // 名字就是一句广告：收益/招人词 + 钱数（「一单 挣 二百 主页详情」「接单200一天」）
  if (SPAM_NAME_EARN.test(name) && SPAM_AD_NUM.test(name)) return '昵称是整套广告';
  // 名字在往主页/频道里兜人（「主页详情」「已放主页」），这种名字没有正常用途
  if (SPAM_LURE_PAGE.test(name)) return '昵称在往主页引流';
  // 名字就是一句招募广告（「召散户或车队」「收代理 日结」）
  if (SPAM_RECRUIT_AD.test(name)) return '昵称是招人广告';
  if (!HAS_HAN.test(name) && !HAS_JA_KO.test(name)
    && (FOREIGN_SCRIPT.test(name) || VIET_SCRIPT.test(name))) return '昵称是外语';
  if (SPAM_NAME_WORD.test(name)) return '昵称带推广词';
  if (SPAM_NAME_CONTACT.test(name) && (SPAM_NAME_DIGITS.test(name) || name.indexOf('@') >= 0)) {
    return '昵称带联系方式';
  }
  // 纯「字母+数字」的机器人名（yitian8000、kq2024x、3Ooo）：注册机批量生成的样子。
  // 这一档只算弱信号，交给模型，不直接删——真人也会起 tom2024 这种名字。
  const compact = name.replace(/[\s_\-.]+/g, '');
  if (/^(?:[A-Za-z]{2,}\d{2,}|\d{2,}[A-Za-z]{2,})$/.test(compact)) return '昵称像随机串';
  return '';
}

/** 全角转半角 + 去掉零宽字符，广告常用这些花样拆词（ＢＣ／B\u200bC） */
function spamFlatten(text) {
  return String(text || '')
    .replace(/[\u200b-\u200f\u2060\ufeff]/g, '')
    .replace(/[\uff01-\uff5e]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, ' ');
}

/** 只给「像不像在试探」用的骨架：字母 O/o 当 0、l/I/| 当 1，3Ooo → 3000 */
function spamSkeleton(text) {
  return spamFlatten(text).replace(/[Oo]/g, '0').replace(/[lI|]/g, '1');
}

/** 纯数字的短消息（3Ooo、3000）：引流号进来先发一条试水，看会不会被删 */
function spamProbeShape(text) {
  const flat = spamSkeleton(text).replace(/[\s.,，、:：;；~\-—_=+/]+/g, '');
  if (!flat || flat.length > 12 || !/^[0-9]+$/.test(flat)) return false;
  // 「666」「8888」这类是夸人，别当试探
  if (/^(\d)\1+$/.test(flat)) return false;
  return flat.length >= 4;
}

/**
 * 字母+数字拼成的一串码（yitian7000、kq2024x）：注册机批量生成的号，
 * 进群也是先丢一串码试水。只认「整条消息就是一个 token」的短消息，
 * 正常句子一律不碰；iPhone16 这种设备名单独放过。
 */
function spamProbeCode(text) {
  const flat = spamFlatten(text).trim();
  if (!flat || flat.length > 16) return false;
  if (!/^[A-Za-z][A-Za-z0-9]{4,15}$/.test(flat)) return false;
  if (!/\d{2,}/.test(flat)) return false;
  if (/(?:iphone|ipad|ipod|ios|airpods|coda|carplay|apple)/i.test(flat)) return false;
  return true;
}

// 弱特征：可疑，但要过一遍模型再定
const SPAM_SOFT = [
  [/https?:\/\//i, '外链'],
  [/(?:微信|威信|薇信|vx|VX|qq|QQ)\s*[:：]?\s*[A-Za-z0-9_-]{5,}/, '联系方式'],
  [/\b1[3-9]\d{9}\b/, '手机号'],
];

// 第三档：不含链接、也没有硬词的纯文字推广。单靠这几句话判定会误伤，
// 所以它只负责「把消息送去让模型看一眼」，删不删由模型说了算
const SPAM_HINT = /(?:私我|私信我|加我|名额|限时|免费领|领券|优惠券|带你赚|月入|接单)/;

// 外语私聊引流。2026-12-31 这波阿拉伯语号就是这么进来的：昵称全是装饰符号、
// 正文是擦边闲聊、不带链接不带 @、一个中文推广词都没有，上面整套 SPAM_* 一条都碰不到，
// 连「拿不准问模型」那一步都进不去（spamRules 没命中就直接 return false），
// 于是它们能在群里一直刷。这一波是阿语打头，「ملل」这种一个词、没链接没联系方式，
// 靠词表判就永远漏。这个群是中文音乐插件群，非中文文字正常不会出现，所以认语种就够。
//
// 覆盖：阿语/希伯来/西里尔（俄乌）/泰/老挝/高棉/缅甸/天城文（印地）/孟加拉/泰米尔/
//       格鲁吉亚/亚美尼亚/埃塞俄比亚 —— 这些在本群没有任何正常用途，一票封。
//       越南语单列：拉丁字母但带 ă â đ ê ô ơ ư 与调符，中文群同样不该出现。
// 不覆盖：日文假名、韩文谚文 —— 这个群天天有人贴日韩歌名歌词，一刀切会误封自己人。
//       拉丁字母也不一刀切（英文提问是日常），只认「拉私聊/要联系方式」的强词。
// 护栏：正文里出现汉字就不走这条路（贴阿语歌词来问「这是什么意思」不会被封）。
// 「这段文字像外语」的全部区块。缺一个区块，那一国的刷屏号就能整批混过去。
// 2026-12-31 补齐南亚与阿拉伯表现形式：卡纳达/马拉雅拉姆/僧伽罗/奥里亚/古吉拉特/
// 果鲁穆奇/藏文/缅甸扩展，以及阿语的 FB50-FDFF、FE70-FEFF（艺术字昵称常用这套连写形式，
// 0600-06FF 认不到）。刻意不放进希腊 0370-03FF：音乐群有人拿 Ω、π 当装饰，会误伤。
const FOREIGN_SCRIPT = /[\u0600-\u06FF\u0750-\u077F\u0590-\u05FF\u0400-\u04FF\u0530-\u058F\u10A0-\u10FF\u0E00-\u0E7F\u0E80-\u0EFF\u1780-\u17FF\u1000-\u109F\u0900-\u09FF\u0A00-\u0AFF\u0B00-\u0BFF\u0C00-\u0CFF\u0D00-\u0DFF\u0F00-\u0FFF\u1200-\u137F\uAA60-\uAA7F\uFB50-\uFDFF\uFE70-\uFEFF]/;
const VIET_SCRIPT = /[ăâđêôơưĂÂĐÊÔƠƯ]|[\u1EA0-\u1EF9]/;
const HAS_HAN = /[\u4e00-\u9fff]/;
const HAS_JA_KO = /[\u3040-\u30ff\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/;
// 拉丁字母里只认「拉私聊/要联系方式」这类强信号，不碰 line、solo、chica 这种日常词
const LATIN_SOLICIT = /(?:\bdm\b|\bpm\b|\bpv\b|\bhmu\b|\bfwb\b|\bhook\s?up\b|\bonlyfans\b|\bwhatsapp\b|\bwa\.me\b|\btelegram\b|\bsnapchat\b|\bkik\b|\bprivado\b|\bprivate\b|\bmensaje\b|\bmensagem\b|\bescr[ií]beme\b|\bchatear\b|\bconversar\b|\bkausap\b|\bkenalan\b|\bcasada\b|\bsoltera\b)/i;

// 第四档：招募/引流结构。这类广告不写「日赚」「刷单」，改用同音字（收洣=收米、吴须压=无需押）
// 加 @用户名 拉人，单看哪个词都正常，所以改成凑分：够 4 分才送去让模型读语义。
const SPAM_RECRUIT = /(?:来做|过来做|找人|招人|需要人|都可做|都可以做|散户|车队|群演|兼职|代理|跟着做|带你做)/;
const SPAM_PAY = /(?:给\s*[一二三四五六七八九十百千\d]+|[一二三四五六七八九十百千\d]+\s*(?:元|块|个|条|次|天|单|群|一个))/;
const SPAM_AVOID = /(?:无需|吴须|不用押|免押|包过|包教|零门槛|无门槛)/;
const SPAM_TOPIC_OK = /(?:插件|歌词|音源|安装|装法|封面|播放|版本|更新|Coda|CarPlay|灵动岛|歌单|专辑)/i;
const SPAM_ASK_WORD = /(?:怎么|如何|为什么|能不能|可以吗|[?？])/;

/** 结构打分：只决定「要不要请模型看一眼」，绝不直接删。分数够了就走 soft。 */
function spamScore(text) {
  let score = 0;
  const why = [];
  const flat = spamFlatten(text);
  if (/@[A-Za-z0-9_]{4,}/.test(text)) { score += 2; why.push('@账号'); }
  if (SPAM_RECRUIT.test(text)) { score += 2; why.push('招募话术'); }
  if (SPAM_PAY.test(text)) { score += 2; why.push('报酬承诺'); }
  if (SPAM_AVOID.test(text)) { score += 1; why.push('规避表述'); }
  if (SPAM_CRYPTO.test(flat)) { score += 2; why.push('币圈话术'); }
  if (SPAM_GROW.test(flat)) { score += 2; why.push('收益诱导'); }
  if (SPAM_MONEY.test(flat)) { score += 1; why.push('金额'); }
  if (SPAM_EARN_PAY.test(spamSkeleton(flat))) { score += 2; why.push('收益承诺'); }
  if (text.length <= 80) { score += 1; why.push('短消息'); }
  if (SPAM_TOPIC_OK.test(text)) { score -= 2; why.push('本群主题'); }
  if (SPAM_ASK_WORD.test(text)) { score -= 3; why.push('在提问'); }
  return { score, why };
}

// 正常语境里本来就有的域名，带这些就不算「可疑外链」
// 特别注意 t.me/c/：群内消息深链，插件源和二改面板天天在用，绝不能当广告
// 抖音分享链接（v.douyin.com/xxx）也是群里的日常，别当外链删
const SPAM_HOST_OK = /(?:github\.com|githubusercontent\.com|gitee\.com|doubao\.com|doubaocdn\.com|bilibili\.com|youtube\.com|douyin\.com|iesdouyin\.com|pan\.baidu\.com|aliyundrive\.com|123pan\.com|lanzou[a-z]?\.com|quark\.cn|weiyun\.com|icloud\.com|t\.me\/c\/)/i;

function spamText(message) {
  const text = String(message.text || message.caption || '').trim();
  return text.slice(0, 1200);
}

/**
 * 已知作者（二改作者、管理员）发的消息一律不判：他们的说法本来就像推广。
 * 已绑定 uid 的二改作者槽位 + 他们的 uid。
 * 「绑定」= 作者自己点过确认卡（`meta:modified_author` 里记了 uid → 槽位）。
 * 绑了之后这个槽位就只认 id，不再按昵称认人 —— 以前只排除 dyn- 开头的动态槽位，
 * 内置那几个（7obu / robinson…）名字写在 README 里，改个昵称就能蹭免检。
 * 三级缓存和名单同款：内存 2 分钟 → 边缘缓存 → KV（每条群消息都读一次 KV 太贵）。
 */
const MODIFIED_AUTHOR_CACHE = 'modified-authors-idx';
const MODIFIED_AUTHOR_MEMO_TTL = 120000;

async function modifiedAuthorMeta(env) {
  const memo = memoTake(MODIFIED_AUTHOR_CACHE, MODIFIED_AUTHOR_MEMO_TTL);
  if (memo !== undefined) return memo;
  const authors = await readModifiedAuthors(env);
  const slots = new Set();
  const uids = new Set();
  for (const [uid, item] of Object.entries(authors || {})) {
    if (!uid) continue;
    uids.add(String(uid));
    if (item && item.slot) slots.add(String(item.slot));
  }
  const meta = { slots, uids };
  memoPut(MODIFIED_AUTHOR_CACHE, meta, MODIFIED_AUTHOR_MEMO_TTL);
  return meta;
}

const DYN_SLOT_RE = /^dyn-(\d+)$/;   // 预编译：这条以前每条群消息都新建两次正则
let AUTHOR_IDS_ONCE = null;          // MODIFIED_SLOTS / MODIFIED_TAGS 是常量，算一遍就够

function spamExemptAuthorIds() {
  if (AUTHOR_IDS_ONCE) return AUTHOR_IDS_ONCE;
  AUTHOR_IDS_ONCE = [...new Set(
    [...MODIFIED_SLOTS.map((slot) => slot.key), ...Object.keys(MODIFIED_TAGS)]
      .map((key) => DYN_SLOT_RE.exec(key || ''))
      .filter(Boolean)
      .map((hit) => String(hit[1])),
  )];
  return AUTHOR_IDS_ONCE;
}

/**
 * 昵称兜底只留给「还没绑 uid」的槽位。绑过的槽位走 id 名单（见 spamExemptIds），
 * 这样改昵称一字不差也蹭不到豁免。
 */
async function spamExemptAuthor(env, message) {
  const from = message.from || {};
  if (!from.id || from.is_bot) return true;
  const name = [from.first_name, from.last_name, from.username].filter(Boolean).join(' ');
  const { slots } = await modifiedAuthorMeta(env);
  return MODIFIED_SLOTS.some((slot) => slot.hint
    && !DYN_SLOT_RE.test(slot.key || '')
    && !slots.has(String(slot.key))
    && slot.hint.test(name));
}

// 白名单：群主、管理员、二改作者、主人自己发的东西一律不判。
// 名字匹配容易被蹭（改个昵称就豁免），所以真正管用的是 id 名单：
// 管理员从 Telegram 现拉（缓存 10 分钟），二改作者从面板登记里取，另加一份手写 KV 名单。
const SPAM_EXEMPT_KEY = 'meta:spam_exempt';
const TG_GROUP_ANON = '1087968824'; // 匿名管理员（GroupAnonymousBot）
const TG_SERVICE_ID = '777000';     // 频道转发/系统消息
const SPAM_ADMIN_TTL = 600;

/**
 * 热点名单的内存层。
 * 为什么需要：caches.default 是按数据中心独立的，同一个人 A 机房写的缓存 B 机房读不到，
 * 所以「按消息读名单」在这个 5,800 人的群上基本等于没缓存 —— 每条群消息都要打一次
 * getChatAdministrators、读一次 KV 名单。一天几千条消息就白白烧掉一大半 KV 读额度。
 * 内存层只在一个 isolate 内有效（不能当持久缓存用），所以 TTL 只给到 1～2 分钟，
 * 作用是「同一批消息共用一次结果」，而不是「长期记住」。
 *
 * 缓存一共四层，「上一层命中就不往下走」：
 *   1) 模块内存（isolate 内，30 秒～2 分钟）：挡同一批消息里的重复读，最便宜
 *   2) caches.default（同机房共享，分钟级）：挡同机房不同 isolate
 *   3) KV（全局，唯一真相）：跨机房、跨 isolate 都认它
 *   4) KV 的 list()（spam-block: / panel: / review: 这些前缀）：只在第 3 层没有汇总值时兜底
 *
 * ⚠️ 两条硬边界，改代码时别踩：
 *   - caches.default 按机房各存一份，跨机房挡不住重复 —— 只给「重复一次代价很小」的节流用
 *     （多提示一句、多一张二手卡）。申诉次数/升级标记/冷却这类重复一次就出错的，一律走 KV。
 *   - KV 的 list() 是最终一致的（跨机房滞后通常几十秒到一分钟），
 *     任何「先 list 再据结果写回」的逻辑都不能当强一致用；
 *     名单/计数一律维护一个汇总 key（`spam-block-list` 这种）来读，list 只做迁移与兜底。
 */
const SPAM_MEMO = new Map();
const SPAM_MEMO_MAX = 400;

function memoTake(key, ttlMs) {
  const hit = SPAM_MEMO.get(key);
  if (!hit) return undefined;
  if (Date.now() - hit.at > ttlMs) {
    SPAM_MEMO.delete(key);
    return undefined;
  }
  return hit.value;
}

function memoPut(key, value, ttlMs) {
  const now = Date.now();
  SPAM_MEMO.set(key, { at: now, value });
  if (SPAM_MEMO.size <= SPAM_MEMO_MAX) return;
  for (const [k, item] of SPAM_MEMO) if (now - item.at > ttlMs) SPAM_MEMO.delete(k);
  if (SPAM_MEMO.size <= SPAM_MEMO_MAX) return;
  // 还超：按插入顺序砍掉最老的一半，别让 Map 无限长
  let drop = Math.ceil(SPAM_MEMO.size / 2);
  for (const k of [...SPAM_MEMO.keys()]) {
    if (drop <= 0) break;
    SPAM_MEMO.delete(k);
    drop -= 1;
  }
}

/** 名单被改过就清掉内存层，让当前 isolate 立刻用上新名单 */
function memoClear(key) {
  SPAM_MEMO.delete(key);
}

const SPAM_ADMIN_MEMO_TTL = 120000;

/** 要读返回体的 Telegram 调用（tgCall 只回成功与否） */
async function tgCallJson(env, method, payload) {
  if (!env.TG_BOT_TOKEN) return null;
  try {
    const response = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      console.error(method, '失败', response.status, (await response.text()).slice(0, 200));
      return null;
    }
    return await response.json();
  } catch (error) {
    console.error(method, '异常', error && error.message);
    return null;
  }
}

/**
 * 群主 + 管理员 id（含 creator）。三级：内存 2 分钟 → 边缘缓存 10 分钟 → API。
 * 拿不到时返回 null（而不是空数组）：空数组的意思是「这个群没有管理员」，
 * 一旦把 API 抖动当成这个结论写进缓存，接下来 60 秒里所有管理员都会被当成外人判。
 */
async function spamAdminIds(env, chatId) {
  const cacheKey = `spam-admins:${chatId}`;
  const memo = memoTake(cacheKey, SPAM_ADMIN_MEMO_TTL);
  if (memo !== undefined) return memo;
  const cached = await recall(cacheKey);
  if (cached !== null) {
    const ids = cached ? cached.split(',').filter(Boolean) : [];
    memoPut(cacheKey, ids, SPAM_ADMIN_MEMO_TTL);
    return ids;
  }
  const data = await tgCallJson(env, 'getChatAdministrators', { chat_id: chatId });
  if (!data || !data.ok || !Array.isArray(data.result)) {
    // 抖动：什么都不写，下一个请求再来一遍。
    // 这里刻意不做「失败退避」——退避期间管理员会持续不被豁免，他发一条阿语歌名就被删，
    // 代价比多撞一次 API 高得多。失败本身很少见，撞几次就能恢复。
    return null;
  }
  const ids = data.result.map((item) => String((item.user || {}).id || '')).filter(Boolean);
  await rememberValue(cacheKey, ids.join(','), SPAM_ADMIN_TTL);
  memoPut(cacheKey, ids, SPAM_ADMIN_MEMO_TTL);
  return ids;
}

const SPAM_EXEMPT_CACHE = 'spam-exempt-manual';
const SPAM_EXEMPT_TTL = 60;
const SPAM_EXEMPT_MEMO_TTL = 60000;

/** KV 手写名单（原始字符串）。三级：内存 60 秒 → 边缘缓存 60 秒 → KV。改名单时要把两层都打掉 */
async function spamExemptManual(env) {
  const memo = memoTake(SPAM_EXEMPT_CACHE, SPAM_EXEMPT_MEMO_TTL);
  if (memo !== undefined) return memo === '-' ? '' : memo;
  const hit = await recall(SPAM_EXEMPT_CACHE);
  if (hit !== null) {
    memoPut(SPAM_EXEMPT_CACHE, hit === '-' ? '-' : hit, SPAM_EXEMPT_MEMO_TTL);
    return hit === '-' ? '' : hit;
  }
  let raw;
  try {
    raw = (await env.STATS.get(SPAM_EXEMPT_KEY)) || '';
  } catch {
    // KV 抖了一下：这一次当空名单，但不写缓存，免得把故障当成「名单真的空」记 60 秒
    return '';
  }
  await rememberValue(SPAM_EXEMPT_CACHE, raw || '-', SPAM_EXEMPT_TTL);
  memoPut(SPAM_EXEMPT_CACHE, raw || '-', SPAM_EXEMPT_MEMO_TTL);
  return raw;
}

/**
 * 白名单 id：面板里登记的二改作者 + KV 手写名单（逗号/空格/换行分隔）。
 * 作者 id 要同时从 MODIFIED_SLOTS 和 MODIFIED_TAGS 里取 —— Jiu Meizi(8839627849) 和
 * zhay(581826304) 只登记在 TAGS 里，以前不在 id 名单上：前者是群管理员还能靠 API 名单兜着
 * （API 一抖就漏），后者连昵称 hint 都没有，等于完全没有豁免路径。
 */
async function spamExemptIds(env) {
  const authorIds = spamExemptAuthorIds();
  // 点过确认卡的二改作者按 uid 免检：以前只算 dyn- 槽位与手写名单，
  // 内置槽位的真作者反而只能靠昵称豁免，一条改名就失效。
  const { uids } = await modifiedAuthorMeta(env);
  const raw = await spamExemptManual(env);
  const manual = raw ? String(raw).split(/[\s,，、]+/).filter(Boolean) : [];
  return [...authorIds, ...uids, ...manual];
}

/**
 * 你亲手 /unban 过的号：7 天内名字不再判（正文照判）。
 * 不然解封一个人，他再进群还是那个外语昵称，当场又被封回去 —— 解封等于没解。
 */
const SPAM_PASS_TTL = 604800;

async function spamPassed(env, uid) {
  const id = String(uid || '');
  if (!id) return false;
  try {
    return Boolean(await env.STATS.get(`spam-pass:${id}`));
  } catch {
    return false;
  }
}

async function spamPassSet(env, uid) {
  try {
    await env.STATS.put(`spam-pass:${uid}`, String(Date.now()), { expirationTtl: SPAM_PASS_TTL });
    return true;
  } catch {
    return false;
  }
}

async function spamPassClear(env, uid) {
  try {
    await env.STATS.delete(`spam-pass:${uid}`);
    return true;
  } catch {
    return false;
  }
}

async function spamExemptId(env, chatId, uid) {
  const id = String(uid || '');
  if (!id) return false;
  if (id === TG_GROUP_ANON || id === TG_SERVICE_ID) return true;
  if (env.ADMIN_CHAT_ID && id === String(env.ADMIN_CHAT_ID)) return true;
  if ((await spamExemptIds(env)).includes(id)) return true;
  // 名单没拿到（API 抖动）时按「不是管理员」处理，和以前一样；
  // 但只影响这一次判断，不再写成 60 秒的空白名单。
  const admins = await spamAdminIds(env, chatId);
  return Array.isArray(admins) ? admins.includes(id) : false;
}

function spamHash(text) {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  return hash.toString(36);
}

/** 整体开关：KV 里写了 meta:spam_off 就当关掉。开/关都缓存 5 分钟，别每条消息都读 KV */
async function spamOff(env) {
  const flag = await recall('spam-flag');
  if (flag === 'on') return true;
  if (flag === 'off') return false;
  try {
    const value = await env.STATS.get(SPAM_OFF_KEY);
    await rememberValue('spam-flag', value ? 'on' : 'off', 300);
    return Boolean(value);
  } catch {
    // 读不到就按「开着」处理，反正是拦截不是放行
    return false;
  }
}

/**
 * 黑名单：一个号一条自己的 key（`spam-block:<uid>`），不再把所有人攒进一个 JSON 数组。
 *
 * 原来的写法是「读数组 → push → 写回」。KV 没有原子操作，两个管理员同时点「拉黑」、
 * 或者拉黑和定时任务撞在一起时，后写的会把先写的那条盖掉——被拉黑的人凭空从名单里消失，
 * 而他下一条广告照样发得出去。拆成一个号一条 key 之后，谁写谁的那条，永远不会互相覆盖。
 *
 * 旧数据（`meta:spam_block` 那个数组）保留原地不动，第一次读到空名单时顺手迁一遍。
 */
const SPAM_BLOCK_PREFIX = 'spam-block:';
const SPAM_BLOCK_LEGACY_MAX = 200;

// 名单改过之后边缘 key 里只留这个标记，谁读到谁去 KV 重建：
// 拉黑是「读旧名单 → 加一个人 → 写回」，两个人同时拉黑时后写的会把前一个盖掉，
// 被盖掉的那个照样发言、照样发广告。留标记不读内容，就没有「覆盖」这回事。
const SPAM_BLOCK_STALE = '!';

async function spamBlockList(env) {
  const hit = await recall('spam-block-list');
  if (hit && hit !== SPAM_BLOCK_STALE) return hit === '-' ? [] : hit.split(',');
  try {
    let users = [];
    try {
      const out = await env.STATS.list({ prefix: SPAM_BLOCK_PREFIX, limit: SPAM_BLOCK_LEGACY_MAX });
      users = ((out && Array.isArray(out.keys)) ? out.keys : [])
        .map((k) => String((k && k.name) || '').slice(SPAM_BLOCK_PREFIX.length))
        .filter(Boolean);
    } catch {
      users = [];
    }
    if (!users.length) {
      // 一条 per-uid key 都没有：要么真没拉黑过人，要么是升级前的老名单——迁一遍
      const raw = await env.STATS.get(SPAM_BLOCK_KEY);
      const legacy = raw ? JSON.parse(raw) : [];
      users = Array.isArray(legacy) ? legacy.map(String).filter(Boolean) : [];
      for (const uid of users) {
        try { await env.STATS.put(SPAM_BLOCK_PREFIX + uid, '1'); } catch { /* 迁不动下次再来 */ }
      }
    }
    await rememberValue('spam-block-list', users.length ? users.join(',') : '-', 300);
    return users;
  } catch {
    return [];
  }
}

async function spamAddBlock(env, uid) {
  const uidText = String(uid || '');
  if (!uidText) return false;
  try {
    // 只写这一个人的这一条，不碰别人的
    await env.STATS.put(SPAM_BLOCK_PREFIX + uidText, '1');
    // 边缘层打失效标记：下一个读的人去 KV 重建，谁也不用「读旧再写回」
    await rememberValue('spam-block-list', SPAM_BLOCK_STALE, 5);
    await spamBlockList(env);
    return true;
  } catch {
    return false;
  }
}

/** 确认误封之后要从黑名单里摘掉他：不然他一进群就被「黑名单里的号又进来了」再封一次 */
async function spamRemoveBlock(env, uid) {
  const uidText = String(uid || '');
  if (!uidText) return false;
  try {
    await env.STATS.delete(SPAM_BLOCK_PREFIX + uidText);
    // 升级前的老名单里也摘掉，否则下次迁移又把他写回来
    try {
      const raw = await env.STATS.get(SPAM_BLOCK_KEY);
      if (raw) {
        let legacy = [];
        try { legacy = JSON.parse(raw); } catch { legacy = []; }
        if (Array.isArray(legacy)) {
          const next = legacy.map(String).filter((x) => x !== uidText);
          if (next.length !== legacy.length) {
            if (next.length) await env.STATS.put(SPAM_BLOCK_KEY, JSON.stringify(next));
            else await env.STATS.delete(SPAM_BLOCK_KEY);
          }
        }
      }
    } catch { /* 老名单读不到不影响 per-uid key 已经删掉这件事 */ }
    // 同样走失效标记：删完立刻生效，也不会因为并发把别人的条目写没
    await rememberValue('spam-block-list', SPAM_BLOCK_STALE, 5);
    await spamBlockList(env);
    return true;
  } catch {
    return false;
  }
}

// ---------------- 累计违规：发广告超过 N 次直接踢 ----------------
// 只数「已经确认是广告」的那几类（硬特征命中、模型也判是、黑名单命中），
// 拿不准但没删的一律不计数，免得误伤攒成踢人。
const SPAM_STRIKE_TTL = 30 * 24 * 3600;   // 30 天没再犯就自动清零
const SPAM_KICK_DEFAULT = 3;              // 想改就设环境变量 AD_KICK_AFTER；设 0 = 只删不踢

function spamKickLimit(env) {
  const raw = Number(env.AD_KICK_AFTER);
  if (!Number.isFinite(raw) || raw < 0) return SPAM_KICK_DEFAULT;
  return Math.floor(raw);
}

// 旧版本把次数攒成「一个数字」，留在原地当迁移源，不再写它
function spamStrikeKey(chatId, uid) { return `adstrike:${chatId}:${uid}`; }
// 新版本：一次违规一条 key，谁数谁的那条
function spamStrikePrefix(chatId, uid) { return `adstrike2:${chatId}:${uid}:`; }

/**
 * 违规次数：一次广告一条 key（`adstrike2:群:人:<id>`），数次数 = 数 key 条数。
 *
 * 原来是「get 数字 → +1 → put 回去」。同一个人连发两条广告（这恰恰是最常见的情形：
 * 一条被删了不疼，接着再发），两条消息会并发读到同一个旧值，都写 N+1——次数少记一次，
 * 于是该踢的没踢，他还留在群里。改成一次一条 key 后，两写互不覆盖，次数是真的。
 *
 * 旧的数字 key 在第一次读到空列表时迁过来（最多 9 次，够了，默认阈值才 3）。
 */
async function spamStrikeKeys(env, chatId, uid, limit = 24) {
  try {
    const out = await env.STATS.list({ prefix: spamStrikePrefix(chatId, uid), limit });
    return ((out && Array.isArray(out.keys)) ? out.keys : []).map((k) => String((k && k.name) || '')).filter(Boolean);
  } catch {
    return [];
  }
}

async function spamStrikeCount(env, chatId, uid) {
  let keys = await spamStrikeKeys(env, chatId, uid);
  if (!keys.length) {
    // 升级前的老数字：搬成一堆占位 key，之后统一按 key 数
    try {
      const legacy = Number(await env.STATS.get(spamStrikeKey(chatId, uid))) || 0;
      if (legacy > 0) {
        const n = Math.min(legacy, 9);
        for (let i = 0; i < n; i += 1) {
          await env.STATS.put(`${spamStrikePrefix(chatId, uid)}legacy${i}`, '1', { expirationTtl: SPAM_STRIKE_TTL });
        }
        await env.STATS.delete(spamStrikeKey(chatId, uid));
        keys = await spamStrikeKeys(env, chatId, uid);
      }
    } catch { /* 迁不动就按 0 算，下一条广告重新开始数 */ }
  }
  return keys.length;
}

async function spamAddStrike(env, chatId, uid, eventId) {
  const prefix = spamStrikePrefix(chatId, uid);
  const stamp = `${eventId || 'e'}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  try {
    await env.STATS.put(prefix + stamp, '1', { expirationTtl: SPAM_STRIKE_TTL });
  } catch (error) {
    // 写不进去也把这次算上，别让阈值当场失灵
    console.error('记违规次数失败', error && error.message);
  }
  // 只数一次：写完直接数，key 里有本条就算进去了；没看见（跨机房还没同步）就把本条补上。
  // 以前是「数一次 → 写 → 再数一次」，多花的那次 list 换来的结论和这一次完全一样。
  let keys = await spamStrikeKeys(env, chatId, uid);
  // 「除了本条这次、一条别的记录都没有」才可能是升级前的老数字：这时才去看一眼老 key。
  // 这个判断得排除刚写进去的那条，否则写完就有 key 了，老记录永远迁不过来。
  if (!keys.filter((k) => k !== prefix + stamp).length) {
    // 升级前攒成一个数字的老记录：只在别的记录一条都没有时迁一次，正常人不走这一步
    try {
      const legacy = Number(await env.STATS.get(spamStrikeKey(chatId, uid))) || 0;
      const n = Math.min(legacy, 9);
      if (n > 0) {
        for (let i = 0; i < n; i += 1) {
          await env.STATS.put(`${prefix}legacy${i}`, '1', { expirationTtl: SPAM_STRIKE_TTL });
        }
        await env.STATS.delete(spamStrikeKey(chatId, uid));
        keys = await spamStrikeKeys(env, chatId, uid);
      }
    } catch { /* 迁不动就按本条算第一次 */ }
  }
  const seen = keys.some((k) => k === prefix + stamp);
  return keys.length + (seen ? 0 : 1);
}

/** 管理员点「这条其实是误删」时把次数退回去，别让一次误判把人送上断头台 */
async function spamReduceStrike(env, chatId, uid) {
  const keys = await spamStrikeKeys(env, chatId, uid);
  // 本来就没记过就退无可退，别再为了一个 0 连数两遍
  if (!keys.length) return 0;
  // 退掉最早记的那一条（key 名里带时间，但顺序不重要，删一条就少一次）
  try { await env.STATS.delete(keys[0]); } catch { /* 删不掉就算了，下次再点 */ }
  return Math.max(0, keys.length - 1);
}

/** 封号 / 自愈之后把一个人的违规记录整批清掉 */
async function spamClearStrike(env, chatId, uid) {
  try { await env.STATS.delete(spamStrikeKey(chatId, uid)); } catch { /* 旧的没有就算了 */ }
  const keys = await spamStrikeKeys(env, chatId, uid, 40);
  for (const key of keys) {
    try { await env.STATS.delete(key); } catch { /* 单条删不掉不影响封号本身 */ }
  }
}

/** 调一次 Bot API，只关心成不成；踢人这类操作用（删消息有专门的 deleteMessage） */
async function tgCall(env, method, payload) {
  if (!env.TG_BOT_TOKEN) return false;
  try {
    const response = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (response.ok) return true;
    console.error(method, '失败', response.status, (await response.text()).slice(0, 200));
    return false;
  } catch (error) {
    console.error(method, '异常', error && error.message);
    return false;
  }
}

/**
 * 解封时「放回来」不等于「给特权」。
 * Telegram 的 unbanChatMember 会把这个人身上的限制整片清空，他随后按群默认权限走；
 * 很多群默认是宽松的，后台就显示成一屏加号（拉人、置顶、改群资料全都允许），
 * 比正常群友还多权。所以每次解封后显式写一份「普通群友」权限：
 * 能说话、能发文件、能发贴纸和投票、能出链接预览；拉人、置顶、改群资料、管理话题一律没有。
 */
const MEMBER_RIGHTS = {
  // 群主定的档 = 群里正常群友的面板（截图核对过）：发送消息 + 发送媒体文件 10/10 全开 + 添加成员；
  // 管理类一律不给（置顶消息、编辑成员标签、创建话题、修改群组信息）。
  can_send_messages: true,
  can_send_photos: true,          // 发送图片
  can_send_videos: true,          // 发送视频
  can_send_other_messages: true,  // 发送贴纸和 GIF 动态图
  can_send_audios: true,          // 发送音乐
  can_send_documents: true,       // 发送文件
  can_send_voice_notes: true,     // 发送语音消息
  can_send_video_notes: true,     // 发送视频消息
  can_add_web_page_previews: true,// 嵌入链接预览
  can_send_polls: true,           // 发起投票
  can_invite_users: true,         // 添加成员
  can_change_info: false,         // 修改群组信息
  can_pin_messages: false,        // 置顶消息
  can_manage_topics: false,       // 创建/管理话题
};

/** 把某个人的权限钉成普通群友（解封之后必须调一次，否则他比群友多权） */
async function unrestrictMember(env, chatId, uid) {
  if (!chatId || !uid) return false;
  const res = await tgResult(env, 'restrictChatMember', {
    chat_id: Number(chatId),
    user_id: Number(uid),
    permissions: MEMBER_RIGHTS,
    // 独立权限：不被群默认「补齐」掉，写什么就是什么
    use_independent_chat_permissions: true,
  });
  if (!res.ok) console.error('解封后收权限失败', uid, res.error || '无返回');
  return res.ok;
}

// ============ 进群验证（新人先点一下按钮才放说话） ============
// 走的是行业里最常见的那套：进群先收发言权 → 只有他本人看到的验证卡 → 点了才还权 → 不点就请出去。
// 开关默认关：没开之前进群行为跟以前完全一样（一个 API 都不多打）。
const GATE_KEY_PREFIX = 'gate:';            // 等验证的人各一条（cron 扫这个前缀）
const GATE_DUE_KEY = 'meta:gate_due';       // 最早该扫的时间：cron 每分钟只读它，不 list（list 一天只有 1000）
const GATE_ON_KEY = 'meta:gate_on';         // 开关本身；这个键不存在 = 关
const GATE_WAIT_MS = 90 * 1000;             // 给 90 秒点按钮（cron 一分钟一扫，实际 1~2 分钟内请出去）
const GATE_OK_KEY = 'gateok:';              // 边缘缓存记「这个人验过」，30 天内再进不用重验（零 KV）
const GATE_KICK_KEY = 'meta:gate_kick';     // 「超时自动踢」的开关。默认关 = 整套验证零 KV 写、零删

/** 验证期权限：只留着能看群，说不了话。跟 MEMBER_RIGHTS 一一对应，方便对照 */
const GATE_RIGHTS = {
  can_send_messages: false,
  can_send_photos: false,
  can_send_videos: false,
  can_send_other_messages: false,
  can_send_audios: false,
  can_send_documents: false,
  can_send_voice_notes: false,
  can_send_video_notes: false,
  can_add_web_page_previews: false,
  can_send_polls: false,
  can_invite_users: false,
  can_change_info: false,
  can_pin_messages: false,
  can_manage_topics: false,
};

async function gateEnabled(env) {
  // 2027-01-01：进群验证改成「默认开」。群里以前靠第三方 bot（SmartVerifyBot）验人，
  // 现在换回自己这套，靠默认值生效 —— 不用等谁去点面板，也不用本地拿 token 写 KV。
  // 键不存在 = 开；管理员在面板上关掉会写 '0'，那才是关。
  try {
    const raw = await env.STATS.get(GATE_ON_KEY);
    if (raw === null) return true;
    return raw !== '0';
  } catch {
    // KV 读挂了也别把这道关一起关掉：收权限/还权走的是 Telegram，不依赖 KV
    return true;
  }
}

/** 开/关只写一个键；写不进就返回 false，调用方别嘴上说「已开」 */
async function gateSwitch(env, on) {
  try {
    // 关的时候必须写 '0' 而不是删键：键不存在现在的含义是「默认开」，删了等于又开回来
    if (on) await env.STATS.put(GATE_ON_KEY, String(Date.now()));
    else await env.STATS.put(GATE_ON_KEY, '0');
    return true;
  } catch {
    return false;
  }
}

async function gateKickEnabled(env) {
  try {
    return Boolean(await env.STATS.get(GATE_KICK_KEY));
  } catch {
    return false;
  }
}

async function gateKickSwitch(env, on) {
  try {
    if (on) await env.STATS.put(GATE_KICK_KEY, String(Date.now()));
    else await env.STATS.delete(GATE_KICK_KEY);
    return true;
  } catch {
    return false;
  }
}

function gateName(user) {
  const u = user || {};
  return [u.first_name, u.last_name].filter(Boolean).join(' ').slice(0, 24) || (u.username ? '@' + u.username : '新来的');
}

function gateText(user, kick = false) {
  const lines = [
    `👋 ${gateName(user)}，进来先点一下`,
    '',
    '我是群里的 Coda小助理。点下面这个按钮，我立刻把发言权还给你。',
  ];
  // 「超时请出去」只在真开了自动踢的时候说。没开的时候不能嘴上吓人 —— 不点的人只是一直只读
  if (kick) lines.push(`⏳ ${Math.round(GATE_WAIT_MS / 1000)} 秒内点，超时我只能先把你请出去 —— 点错了也能重新进。`);
  else {
    lines.push('没点之前你在群里是只读的（能看不能说），点了马上恢复。');
    lines.push('卡找不到了就发一句「验证」，我再给你一张。');
  }
  return lines.join('\n');
}

function gateKb(uid, kick = false) {
  // 第三段是「这次记录过没有」：带着它，点按钮时不用读 KV 就知道删不删那条记录
  return { inline_keyboard: [[{ text: '✅ 我不是机器人，让我说话', callback_data: `gv:${uid}:${kick ? 1 : 0}` }]] };
}

/**
 * 开始验证：收权限 → 落一条待验证记录 → 把卡递到他眼前。
 * 返回 'gateless'（没开/不用验）、'started'、'failed'（收不了权限，已放过他）。
 */
async function gateStart(env, chat, user) {
  const uid = Number((user || {}).id) || 0;
  const chatId = Number((chat || {}).id) || 0;
  if (!uid || !chatId) return 'gateless';
  // 先收权限。收不动就别假验证 —— 让人正常说话，比自己以为「已经限制住」强
  const restricted = await tgResult(env, 'restrictChatMember', {
    chat_id: chatId,
    user_id: uid,
    permissions: GATE_RIGHTS,
    use_independent_chat_permissions: true,
  });
  if (!restricted.ok) {
    console.error('进群验证收权限失败', uid, restricted.error || '无返回');
    return 'failed';
  }
  // 省 KV：默认不记录任何人。「超时自动踢」开着才写这一条（每人 1 写 + 通过时 1 删）。
  // 不记录也能工作：点按钮时直接还权（幂等，只有他本人点得动），只是没人超时不踢 —— 那类号哑着发不出广告。
  const kick = await gateKickEnabled(env);
  if (kick) {
    const at = Date.now();
    try {
      await env.STATS.put(`${GATE_KEY_PREFIX}${uid}`, JSON.stringify({ chat: chatId, at, name: gateName(user) }), { expirationTtl: 3600 });
    } catch { /* 记不住就没人清超时，人哑着但不会误踢 */ }
    try {
      const due = at + GATE_WAIT_MS;
      const prev = Number(await env.STATS.get(GATE_DUE_KEY)) || 0;
      if (!prev || due < prev) await env.STATS.put(GATE_DUE_KEY, String(due), { expirationTtl: 3600 });
    } catch { /* 标记写不进，cron 那轮不扫，下一轮再说 */ }
  }

  // 优先只让他自己看到（ephemeral 删不掉但也不占群里的位置）；递不到才公开一条，一分钟后撤
  const shown = await sendEphemeral(env, chatId, uid, gateText(user, kick), gateKb(uid, kick));
  if (!shown) {
    const msgId = await sendMessage(env, chatId, gateText(user, kick), false, null, gateKb(uid, kick), true);
    if (msgId) await enqueuePanelDeletion(env, chatId, msgId, 60 * 1000);
  }
  return 'started';
}

/**
 * 这个按钮能不能放他进来。抽成纯函数是为了能测：
 * 别人替他点不算；记录没了（已经过了/已经被清了）也不算。
 */
function gateCanPass(clickerUid, targetUid) {
  const clicker = Number(clickerUid) || 0;
  const target = Number(targetUid) || 0;
  if (!target) return { ok: false, reason: '这个按钮过期了' };
  if (!clicker || clicker !== target) return { ok: false, reason: '这个按钮不是给你的，别替他点' };
  // 不再要求「有记录」：默认模式压根没写记录，而且还权是幂等的 —— 已经能说话的人再点一次也没坏处
  return { ok: true };
}

/**
 * 点对了：还他正常群友的权限，并记 30 天免验（边缘缓存，不花 KV）。
 * recorded=true 才去删那条待验证记录 —— 默认模式没记录，别为一个不存在的键白花一次删除额度。
 */
async function gatePass(env, uid, chatId, recorded = false) {
  const done = await unrestrictMember(env, chatId, uid);
  if (!done) return false;
  if (recorded) {
    try { await env.STATS.delete(`${GATE_KEY_PREFIX}${uid}`); } catch { /* 删不掉顶多被扫时放过 */ }
  }
  await remember(`${GATE_OK_KEY}${uid}`, 30 * 86400);
  return true;
}

/**
 * cron 每分钟：先看到期标记，没活儿直接返回（不 list）。
 * 到点了才按前缀扫一遍：还没点的请他出去（ban+unban，人还能再进），并把下一个到期时间写回去。
 */
async function gateSweep(env) {
  // 没开「超时踢」就没人记录，扫了也是空跑：一次读直接退（每分钟 1 读，读额度 10 万/天，占 1%）
  if (!(await gateKickEnabled(env))) return 0;
  const now = Date.now();
  let due = 0;
  try {
    due = Number(await env.STATS.get(GATE_DUE_KEY)) || 0;
  } catch {
    return 0;
  }
  if (!due || due > now) return 0;

  const keys = [];
  let cursor = null;
  for (let guard = 0; guard < 5; guard += 1) {
    let page;
    try {
      page = await env.STATS.list({ prefix: GATE_KEY_PREFIX, cursor, limit: 100 });
    } catch {
      return 0;
    }
    keys.push(...(page.keys || []).map((k) => k.name));
    if (page.list_complete) { cursor = null; break; }
    cursor = page.cursor;
  }

  let nextDue = 0;
  const kicked = [];
  for (const key of keys) {
    const uid = Number(key.slice(GATE_KEY_PREFIX.length)) || 0;
    if (!uid) continue;
    let rec = null;
    try { rec = await env.STATS.get(key); } catch { continue; }
    if (!rec) continue;   // 值已经没了（刚通过那次删的）：等 TTL 自然消失
    let info = {};
    try { info = JSON.parse(rec) || {}; } catch { info = {}; }
    const deadline = (Number(info.at) || 0) + GATE_WAIT_MS;
    if (deadline > now) {
      if (!nextDue || deadline < nextDue) nextDue = deadline;
      continue;
    }
    // 超时没点：先封后解 = 请出去但还能再进；进来会重新弹一次验证
    await spamKick(env, info.chat || 0, uid);
    try { await env.STATS.delete(key); } catch { /* 删不掉就等 TTL */ }
    kicked.push(gateName({ first_name: info.name }));
  }

  try {
    if (nextDue) await env.STATS.put(GATE_DUE_KEY, String(nextDue), { expirationTtl: 3600 });
    else await env.STATS.delete(GATE_DUE_KEY);
  } catch { /* 下一轮还会再扫 */ }

  // 踢了才报一声（合并成一条，静默）：没踢就一个字都不说，不打扰
  if (kicked.length && env.ADMIN_CHAT_ID) {
    const names = kicked.slice(0, 10).join('、');
    await sendMessage(env, String(env.ADMIN_CHAT_ID), [
      `🔐 进群验证：${kicked.length} 个没点按钮，已经请出去了`,
      names + (kicked.length > 10 ? ` 等 ${kicked.length} 个` : ''),
      '',
      '他们点错了链接还能再进，进来会重新弹一次。',
    ].join('\n'), false, null, null, true);
  }
  return kicked.length;
}

/** 面板上的状态卡：两个开关各自的状态 + 到底花不花 KV */
async function gateStatusText(env, on, kick = false) {
  const lines = [
    '🔐 进群验证',
    '',
    `验证：${on ? '已开启' : '已关闭'}`,
    `超时自动踢：${kick ? '已开启（花 KV：每人 1 写 + 1 删）' : '已关闭（零 KV）'}`,
  ];
  if (on) lines.push('（这套是默认开的：第三方验证 bot 一撤，新人直接走这里）');
  if (on) {
    lines.push(
      '',
      `新人进群先收发言权，只给他一个人看到「点一下」的按钮，点了立刻还回正常群友权限。`,
      '验过一次的人 30 天内再进不用重验（边缘缓存，不花 KV）。',
    );
    if (kick) {
      lines.push(
        '',
        `不给按钮的人 ${Math.round(GATE_WAIT_MS / 1000)} 秒后请出去（还能重新进），名单记在 KV 里。`,
        '一天进 50 人 ≈ 100 次 KV 操作，吃免费额度的一成。',
      );
    } else {
      lines.push(
        '',
        `不点按钮的人不会自动踢，只是一直不能说话 —— 他哪天自己点了就恢复。`,
        '这样整套验证零 KV 写、零删，只占一点读额度。想自动清理再开上面那个开关。',
      );
    }
    lines.push(
      '',
      '挡得住：脚本号、不会读题的批量注册号。',
      '挡不住：有人在手动操作的真号 —— 那类还得靠外语昵称/外语正文/同链接洪水那几条判定。',
      '',
      '别家验证 bot（SmartVerifyBot 之类）还挂着的话，新人会被两边同时收权、点了没反应：先点下面「别家验证 bot」清掉。',
    );
  } else {
    lines.push(
      '',
      '关着的时候新人进群跟以前完全一样：不发验证卡、不收权限。',
      '打开后立刻对新进来的人生效（已经在群里的人不受影响）。',
    );
  }
  return lines.join('\n');
}

function gatePanelKb(on, kick = false) {
  const rows = [
    on
      ? [{ text: '⏸ 关闭验证', callback_data: 'g:off' }]
      : [{ text: '✅ 开启验证', callback_data: 'g:on' }],
    kick
      ? [{ text: '🧹 超时自动踢：开 → 关（省 KV）', callback_data: 'g:kickoff' }]
      : [{ text: '🧹 超时自动踢：关 → 开（花 KV）', callback_data: 'g:kickon' }],
  ];
  rows.push([{ text: '🧹 别家验证 bot（SmartVerify 之类）', callback_data: 'g:bots' }]);
  return { inline_keyboard: rows.concat([[{ text: '⬅️ 回后台面板', callback_data: 'a:panel' }]]) };
}

/** 群里除我以外的机器人管理员。做进群验证必须有封禁权限，所以别家验证 bot 一定在这张列表里 */
async function gateOtherBots(env, chatId) {
  const data = await tgCallJson(env, 'getChatAdministrators', { chat_id: chatId });
  if (!data || !data.ok || !Array.isArray(data.result)) return null;
  return data.result
    .map((item) => item.user || {})
    .filter((u) => u.is_bot && String(u.username || '').toLowerCase() !== BOT_USERNAME)
    .map((u) => ({
      id: Number(u.id) || 0,
      name: [u.first_name, u.last_name].filter(Boolean).join(' ') || '别的机器人',
      username: u.username ? '@' + u.username : '',
    }))
    .filter((b) => b.id);
}

function gateBotLabel(bot) {
  const b = bot || {};
  return b.username || b.name || '别的机器人';
}

/** 列表卡：一个 bot 一行按钮，点了才进确认页（不在一屏上直接踢） */
async function gateBotsCard(env, chatId) {
  const bots = await gateOtherBots(env, chatId);
  const on = await gateEnabled(env);
  const kick = await gateKickEnabled(env);
  const back = gatePanelKb(on, kick);
  if (bots === null) {
    return {
      text: ['🧹 别家验证 bot', '', '管理员列表没读到（Telegram 那边抖一下），过十秒再点一次。'].join('\n'),
      kb: back,
    };
  }
  if (!bots.length) {
    return {
      text: ['🧹 别家验证 bot', '', '群里没有别的机器人管理员 —— 新人只会收到我这里的一张验证卡。'].join('\n'),
      kb: back,
    };
  }
  const lines = [
    '🧹 别家验证 bot',
    '',
    `群里还有 ${bots.length} 个机器人管理员：`,
    ...bots.map((b, i) => `${i + 1}. ${gateBotLabel(b)}${b.name && b.username ? '（' + b.name + '）' : ''}`),
    '',
    '它们只要还拿着封禁权限，新人就可能被两边同时收权，出现「点了没反应」。',
    '要清哪个点下面那一行，我会再问一次才动手。',
  ];
  const rows = bots.map((b) => [{
    text: `🧹 移出 ${gateBotLabel(b)}`.slice(0, 60),
    callback_data: `g:botkick:${b.id}`,
  }]);
  return { text: lines.join('\n'), kb: { inline_keyboard: rows.concat(back.inline_keyboard) } };
}

/** 确认页：这一页只说后果，动作按钮单独一行 */
async function gateBotConfirmCard(env, chatId, botId) {
  const bots = await gateOtherBots(env, chatId);
  const on = await gateEnabled(env);
  const kick = await gateKickEnabled(env);
  const back = gatePanelKb(on, kick);
  const bot = (bots || []).find((b) => Number(b.id) === Number(botId));
  if (!bot) {
    return { text: '这个机器人已经不在管理员列表里了（可能已经移出）。', kb: back };
  }
  const text = [
    `🧹 要把 ${gateBotLabel(bot)} 移出群吗？`,
    '',
    '他留在这儿，新人会被两个机器人同时验证，经常「点了没反应」。',
    '移出 = 先封后解（跟踢人一样）：他以后还能被别人加回来，不是永久封号。',
  ].join('\n');
  const kb = { inline_keyboard: [
    [{ text: `✅ 确定移出 ${gateBotLabel(bot)}`.slice(0, 60), callback_data: `g:botkick2:${bot.id}` }],
    [{ text: '⬅️ 算了，回上一页', callback_data: 'g:bots' }],
  ] };
  return { text, kb };
}

/** 真移出：封 + 解（踢），不 revoke 消息，别把群里正常的系统消息一起吞了 */
async function gateKickBot(env, chatId, botId) {
  const banned = await tgCall(env, 'banChatMember', { chat_id: chatId, user_id: botId, revoke_messages: false });
  await tgCall(env, 'unbanChatMember', { chat_id: chatId, user_id: botId, only_if_banned: true });
  return Boolean(banned);
}

/** 先封后解 = 踢出群（消息一并收回），人还能被重新邀请；计数不清零，再犯一次又是踢 */
async function spamKick(env, chatId, uid) {
  const banned = await tgCall(env, 'banChatMember', { chat_id: chatId, user_id: uid, revoke_messages: true });
  await tgCall(env, 'unbanChatMember', { chat_id: chatId, user_id: uid, only_if_banned: true });
  return banned;
}

/**
 * 一票封：删掉他发过的全部消息 + 永久封，不再 unban。
 * 阿语刷屏这批是批量注册号，只踢不封能立刻重新加回来 —— 封才停得住。
 */
async function spamBanNow(env, chat, message) {
  const uid = Number((message.from || {}).id);
  if (!uid || !chat || !chat.id) return null;
  const banned = await tgCall(env, 'banChatMember', { chat_id: chat.id, user_id: uid, revoke_messages: true });
  if (banned) {
    await spamClearStrike(env, chat.id, uid);
    // 判死档封掉的人顺手进黑名单：以前只有群主点「以后自动删此人」才记，
    // 结果封过的号被放回来、或者换个邀请链接进来，还得从头再判断一遍
    // （2026-12-31 那波「已销号用户」就是封了又来、来了又发）。
    // 每人 1 次写；进群时一旦命中黑名单，handleChatMember 一句话都不听直接再封。
    await spamAddBlock(env, uid);
  }
  return { count: 1, kicked: banned, limit: 1, banned: true };
}

/** 删掉一条广告后调用：+1，满次数就踢。返回 { count, kicked, limit }，没删成功就别调 */
async function spamStrike(env, chat, message, escalate = false) {
  const uid = Number((message.from || {}).id);
  if (!uid || !chat || !chat.id) return null;
  const base = spamKickLimit(env);
  // 新人发纯数字/随机串试水：第一次删、第二次直接踢，不陪着试到第 3 次
  const limit = escalate && base > 0 ? Math.min(base, 2) : base;
  const count = await spamAddStrike(env, chat.id, uid, (message || {}).message_id);
  if (!limit || count < limit) return { count, kicked: false, limit };
  const kicked = await spamKick(env, chat.id, uid);
  return { count, kicked, limit };
}

/** 一键开关：写完 KV 顺手把 5 分钟读缓存对齐，点完立刻生效，不用等下一轮 */
async function spamSwitch(env, off) {
  try {
    if (off) await env.STATS.put(SPAM_OFF_KEY, String(Date.now()));
    else await env.STATS.delete(SPAM_OFF_KEY);
    await rememberValue('spam-flag', off ? 'on' : 'off', 300);
    return true;
  } catch {
    return false;
  }
}

/**
 * 拦截状态卡：只讲「现在是什么状态」。
 * 原来十几行规则说明和状态挤在一张卡里，开关和黑名单反而被压到看不见。
 */
async function spamStatusText(env) {
  const [off, blocked, queue] = await Promise.all([spamOff(env), spamBlockList(env), sweepRead(env)]);
  const shown = blocked.slice(-6).reverse();
  return [
    '🛡 广告拦截',
    '',
    off ? '⏸ 已关——一条都不删，也不会来问你' : '✅ 开着',
    blocked.length
      ? `黑名单：${blocked.length} 人（${shown.join('、')}${blocked.length > shown.length ? ' …' : ''}）`
      : '黑名单：空',
    queue.length ? `待封：${queue.length} 人 · /banall 一次封完 · /banclear 清空` : '待封：空',
    spamKickLimit(env)
      ? `踢人：同一个号累计 ${spamKickLimit(env)} 条广告就踢出（30 天不犯自动清零，误删点卡片上的「误删」会退一次）`
      : '踢人：已关（AD_KICK_AFTER=0，只删不踢）',
    '',
    '外语昵称 / 外语正文 / 纯拉丁拉私聊：一票封，不等累计。',
    '名字可疑但正文干净、纯数字试探号、进群洪水各有各的处理，细节点「📖 规则明细」。',
    '',
    '试判：把消息原文直接发我，先看拦不拦得住，再决定要不要加规则。',
  ].join('\n');
}

/** 规则明细：把原来压在状态卡里的那十来条搬出来，一条不少、也不加新说法 */
function spamRuleText() {
  return [
    '📖 拦截规则明细',
    '',
    '· 外语昵称（阿语/俄语/泰语/印地/越南语等非中朝日韩语种）的号：进群直接封，不等他开口；发话也是秒删 + 封号。',
    '· 正文是外语，不管第几次、有没有联系方式词，都直接删消息 + 封号。',
    '· 纯拉丁字母的「拉私聊/要联系方式」（dm、whatsapp、telegram、mensaje…）同样一票封。',
    '· 不含汉字才判：贴外语歌词来问「这是什么意思」不会被封；日文、韩文一律不动（群里天天贴歌名）。',
    '· 昵称带推广词（兑换/USDT/加v/有活…）的新人进群会单独给你一张卡：他只进不开口，也先让你知道。',
    '· 新人发纯数字、掩码或随机串（3000、3Ooo、yitian7000）算试探：第一次删，第二次直接踢出。',
    '· 黑名单里的号换名字再进群，进来就封，不等他先贴广告。',
    '· 进群洪水：同一条邀请链接 10 分钟内进来 6 个、里面好几个名字是外语，按农场处理，这一波一起封（撤历史消息）。链接我不撤也不标，后面再涌进来照样一批一批按人封。',
    '',
    '开关：「/广告关」「/广告开」，或点拦截卡上的按钮。',
    '试判：群里 @我 发「/测 原文」，结论只有你看得见；名字也可疑就写「/测 昵称：xxx 正文：yyy」。',
  ].join('\n');
}

/** 拦截卡键盘：开关按钮直接写「点了会变成什么」，不用先读文本再猜 */
function spamKb(off) {
  return {
    inline_keyboard: [
      [{ text: off ? '✅ 打开拦截' : '⏸ 关掉拦截', callback_data: off ? 'a:spamon' : 'a:spamoff' }],
      [{ text: '📖 规则明细', callback_data: 'a:spamrule' }],
      [{ text: '⬅️ 回后台面板', callback_data: 'a:panel' }],
    ],
  };
}

/**
 * 试判：把一条原文交给现在的规则跑一遍，只回结论。
 * 不删消息、不动黑名单。唯一的副作用是把「这条文案模型怎么判」写进 6 小时缓存，
 * 以后同一条真发到群里就不用再花一次 AI 调用。
 * 新人身份这里按老成员算（试判时不知道是谁发的），所以命中可疑时会额外提醒一句。
 */
async function spamTestText(env, raw) {
  let text = String(raw || '').trim().slice(0, 1200);
  // 支持「昵称：xxx 正文：yyy」——很多漏网广告，问题全出在名字上，正文干净
  let namePart = '';
  const nm = /^(?:昵称|名字)\s*[:：]\s*/.exec(text);
  if (nm) {
    const rest = text.slice(nm[0].length);
    const split = /^(.*?)\s+(?:正文|文本|内容)\s*[:：]\s*([\s\S]*)$/.exec(rest);
    if (split) {
      namePart = split[1].trim();
      text = split[2].trim();
    } else {
      namePart = rest.trim();
      text = '';
    }
  }
  if (!text && !namePart) {
    return [
      '🧪 试判',
      '',
      '把消息原文直接粘给我就行，不用加命令；群里可以 @我 发「/测 原文」，结论只有你看得见。',
      '名字可疑、正文正常的，写「/测 昵称：xxx 正文：yyy 」，名字也一起判。',
      '',
      '我会告诉你：命中哪一档、结构得几分、模型怎么判、换个普通群友发会不会被删。',
      '只判不删，也不会拉黑谁。',
    ].join('\n');
  }

  const nameHit = namePart ? spamNameHit({ first_name: namePart }) : '';
  const shaped = spamScore(text);
  const lines = ['🧪 试判结果', ''];
  if (namePart) {
    lines.push(`昵称：${namePart} → ${nameHit ? `⚠️ ${nameHit}` : '✅ 名字没特征'}`);
  }
  lines.push(`结构得分 ${shaped.score} 分${shaped.why.length ? `（${shaped.why.join('、')}）` : '（没有任何特征）'}`);
  lines.push('');

  if (await spamOff(env)) {
    lines.push('⏸ 不过拦截整体是关着的，这条不会被删。要开回来发「/广告开」。');
    return lines.join('\n');
  }

  const hit = spamRules(text, false, nameHit);
  if (!hit) {
    lines.push('✅ 拦不住');
    lines.push('');
    lines.push('换个普通群友发，这条会原样留在群里。要拦就把原文发我，我给它补一条。');
    return lines.join('\n');
  }

  if (hit.level === 'hard') {
    lines.push(`🚫 直接删（${hit.reason}）`);
    lines.push('');
    lines.push('硬特征，不过模型，发出来就删，顺带给你一张卡。');
    lines.push('刚进群 30 分钟内的新人发同一个词，也是这一档。');
    return lines.join('\n');
  }

  lines.push(`⚠️ 可疑 · ${hit.reason}`);
  lines.push('');
  const verdict = await spamJudge(env, text);
  if (verdict.verdict === true) lines.push('🤖 模型：是广告 → 删掉并报你');
  else if (verdict.verdict === false) lines.push('🤖 模型：不是广告 → 放行');
  else lines.push('🤖 模型没给出结论 → 不删，只发卡问你');
  if (verdict.cached) lines.push('（用的是 6 小时内的旧结论）');
  lines.push('');
  lines.push('注意：这条要是刚进群的新人发的，可疑会直接升级成删。');
  return lines.join('\n');
}

/**
 * 管理员「回复某条消息 + @我 广告」：判定 + 处理。
 * 这种场景几乎全是自动规则漏网之后人工发现的，所以管理员的话算数——能删就删，
 * 只留一个例外：规则和模型都明确说「不是广告」，那是他自己的规则在反对，别硬删。
 * 顺手把原文回显出来，他直接复制转发就能让我补规则。
 */
async function spamActOnReply(env, chat, target) {
  const text = spamText(target);
  const from = (target && target.from) || {};
  const who = [from.first_name, from.last_name].filter(Boolean).join(' ') || '这个人';
  const uname = from.username ? ` @${from.username}` : '';
  const lines = ['🧪 判完了', '', `对象：${who}${uname}`];

  if (!text) {
    lines.push('', '这条没有文字内容（纯图/文件/语音），我不判这种东西。要删就长按手动删。');
    return lines.join('\n');
  }
  if (from.is_bot) {
    lines.push('', '这是我自己的消息，不判。');
    return lines.join('\n');
  }

  const shaped = spamScore(text);
  lines.push(`结构得分 ${shaped.score} 分${shaped.why.length ? `（${shaped.why.join('、')}）` : '（没有任何特征）'}`);
  lines.push('');

  const newbie = from.id ? await spamNewbie(from.id) : false;
  const blocked = from.id ? (await spamBlockList(env)).includes(String(from.id)) : false;
  const exempt = await spamExemptAuthor(env, target);
  const nameHit = spamNameHit(from);
  const hit = spamRules(text, newbie, nameHit);
  let willDelete = false;

  if (blocked) {
    lines.push('🚫 此人在黑名单里 → 删');
    willDelete = true;
  } else if (exempt) {
    lines.push('⚠️ 这个人是已知作者（二改/管理员），平时我不判他的消息');
    lines.push('既然你说了，就按你的来 → 删');
    willDelete = true;
  } else if (!hit) {
    lines.push('⚠️ 我的规则漏了这条（没有特征命中）');
    lines.push('按你的判定 → 删');
    willDelete = true;
  } else if (hit.level === 'hard') {
    lines.push(`🚫 硬特征（${hit.reason}）→ 删`);
    willDelete = true;
  } else {
    lines.push(`⚠️ 可疑（${hit.reason}）`);
    const verdict = await spamJudge(env, text);
    // 管理员亲手指认过了，模型的意见就只当参考，不再一票否决——
    // 不然「我说这是广告」和「它没删」自相矛盾，谁都不知道该信谁
    if (verdict.verdict === true) lines.push('🤖 模型：也判成广告 → 删');
    else if (verdict.verdict === false) lines.push('🤖 模型：觉得不像广告，但你是管理员 → 按你说的删');
    else lines.push('🤖 模型没给结论 → 按你的判定，删');
    willDelete = true;
  }

  if (!willDelete) {
    lines.push('', '这条我没删。你要是坚持，长按自己删就行。');
    return lines.join('\n');
  }

  const ok = await deleteMessage(env, chat.id, target.message_id);
  lines.push('');
  if (!ok) {
    lines.push('⚠️ 删不掉 —— 我在这个群没有「删除消息」权限，去群设置给我勾上。');
    await spamNoteNoPerm(env);
    return lines.join('\n');
  }

  lines.push('🧹 删掉了');
  if (!hit && !blocked) {
    lines.push('', '这条是漏网的。把下面原文发我，我补进规则：');
    lines.push(`「${text.slice(0, 300)}」`);
  }
  return lines.join('\n');
}

/** 入群时间（进群欢迎时记的），用来给新人抬一档敏感度；读不到就当老成员 */
async function spamNewbie(userId) {
  const stamp = await recall(`joined:${userId}`);
  if (!stamp) return false;
  const at = Number(stamp);
  if (!at) return false;
  return Date.now() - at < SPAM_NEWBIE_MS;
}

function spamRules(text, newbie, nameHit = '', foreignText = false) {
  const flat = spamFlatten(text);
  // 外语正文（非中文语种）一票制：删消息 + 封号，不看是不是新人、不等累计
  if (foreignText) {
    if (FOREIGN_SCRIPT.test(text) || VIET_SCRIPT.test(text)) {
      return { level: 'hard', reason: '外语正文（非中文语种）', banNow: true };
    }
    return { level: 'hard', reason: '外语拉私聊（联系方式类词）', banNow: true };
  }
  // 昵称本身就是广告：新人直接删（这种号不会改名字，只会换文案）
  // 「昵称像随机串」只是弱信号，不参与这条升级，避免误伤 tom2024 这种真人名
  const weakName = nameHit === '昵称像随机串';
  // 昵称是外语：不等他发什么、不等累计，直接删消息 + 封号
  if (nameHit === '昵称是外语') {
    return { level: 'hard', reason: '昵称是外语（刷屏号特征）', banNow: true };
  }
  // 冒充「已销号用户」的号：这种昵称本身没有任何正常用途，一票封，不看是不是新人
  if (nameHit === '昵称伪装成注销号') {
    return { level: 'hard', reason: '昵称伪装成已注销账号', banNow: true };
  }
  // 名字就是广告 / 名字在往主页兜人：一票封，不等他开口
  if (nameHit === '昵称是整套广告' || nameHit === '昵称在往主页引流' || nameHit === '昵称是招人广告') {
    return { level: 'hard', reason: nameHit, banNow: true };
  }
  if (nameHit && newbie && !weakName) return { level: 'hard', reason: `新人 + ${nameHit}` };
  for (const [re, why] of SPAM_HARD) {
    if (re.test(flat) || re.test(text)) {
      return { level: 'hard', reason: why, banNow: SPAM_HARD_BAN_NOW.includes(why) };
    }
  }
  // 黑产变体词（微支/加微/代收付/卡商）：配上收益话术或 @ 一个人就判死；提问语气放过
  if (SPAM_BLACK_WORD.test(flat) && !SPAM_GROUP_CONTEXT.test(flat)
    && (SPAM_SCAM_EARN.test(flat) || (SPAM_AT.test(text) && !SPAM_ASKING.test(flat)))) {
    // 一票封：本群是聊音乐插件的，没人会拿 @ 一个人讲「稳定赚过仟」「加微日结」
    return { level: 'hard', reason: '黑产引流话术', banNow: true };
  }
  // 招募行话（「一单一结」「召散户」「收车队」）：不带 @、不带链接也照封，本群没人这么说话
  if (SPAM_RECRUIT_AD.test(flat) && (SPAM_AD_NUM.test(flat) || SPAM_SCAM_EARN.test(flat))) {
    return { level: 'hard', reason: '招人做灰产', banNow: true };
  }
  // 往主页兜人 + 钱数：不写链接也不 @ 人，光看词表永远漏（「有个好活 已放主页 二百壹单」）
  if (SPAM_LURE_PAGE.test(flat) && SPAM_AD_NUM.test(flat)) {
    return { level: 'hard', reason: '往主页引流 + 报价', banNow: true };
  }
  // 「介绍有活 一单 200」：招人做灰产的派活广告，只报单价、不写链接不 @ 人。
  // 问句（「有活吗」）和带本群语境的话（「这个插件一单 200 太贵」）都放过。
  if (SPAM_JOB_AD.test(flat) && !SPAM_ASKING.test(flat) && !SPAM_GROUP_CONTEXT.test(flat)) {
    return { level: 'hard', reason: '招活做灰产', banNow: true };
  }
  // 结构特征：一条短句、只 @ 一个人、讲「稳定赚多少」，而且整条不提插件/音乐这些本群的东西。
  // 词表天天被改一个字就绕过去，但结构很难改——拉人赚钱的文案总是短、总是 @ 一个人、总不提插件。
  const compactText = flat.replace(/[\s,，.。!！?？~～、:：;；]+/g, '');
  if (compactText.length > 0 && compactText.length <= 42
    && SPAM_AT.test(text) && SPAM_SCAM_EARN.test(flat) && !SPAM_GROUP_CONTEXT.test(flat)) {
    return { level: 'hard', reason: '收益诱导 + 只 @ 一个人', banNow: true };
  }
  // 组合特征：币圈/收益 + 金额或 @账号。兑换类广告没有链接、不写「日赚」，单靠硬词永远漏
  if (SPAM_CRYPTO.test(flat) && (SPAM_MONEY.test(flat) || SPAM_GROW.test(flat) || SPAM_AT.test(text))) {
    return { level: 'hard', reason: '币圈兑换推广' };
  }
  if (SPAM_GROW.test(flat) && SPAM_MONEY.test(flat) && SPAM_AT.test(text)) {
    return { level: 'hard', reason: '收益诱导 + 拉人' };
  }
  // 「BC 兑换」「BC 汇率」这种：BC 单独出现不算，和兑换/上分同现且带金额或 @ 才算
  if (/(?:^|[^a-z0-9])bc(?:[^a-z0-9]|$)/i.test(flat)
    && /(?:兑换|换汇|汇率|首存|上分|下分|滚雪球)/.test(flat)
    && (SPAM_MONEY.test(flat) || SPAM_AT.test(text) || /(?:私我|加我|需要的|滴滴)/.test(flat))) {
    return { level: 'hard', reason: 'BC 兑换推广' };
  }
  // 进来先发一串数字/掩码/随机串试水（3Ooo、3000、yitian7000），看会不会被删，随后才发广告
  if (spamProbeShape(text) || spamProbeCode(text)) {
    if (newbie) return { level: 'hard', reason: '新人发纯数字/随机串试探', escalate: true };
    return { level: 'soft', reason: '纯数字/随机串短消息' };
  }
  // 收益词 + 没写单位的钱数（介绍日入20oo）：新人直接删，老号先让模型读一遍再定
  if (SPAM_EARN_PAY.test(spamSkeleton(flat))) {
    if (newbie) return { level: 'hard', reason: '新人 + 收益承诺（没写单位的钱数）' };
    return { level: 'soft', reason: '收益承诺 + 数字' };
  }
  for (const [re, why] of SPAM_SOFT) {
    if (!re.test(text)) continue;
    if (why === '外链' && SPAM_HOST_OK.test(text)) continue;
    if (newbie) return { level: 'hard', reason: `新人 + ${why}` };
    return { level: 'soft', reason: why };
  }
  if (SPAM_HINT.test(flat)) return { level: 'soft', reason: '推广语气' };
  if (SPAM_CRYPTO.test(flat)) return { level: 'soft', reason: '币圈话术' };
  if (SPAM_GROW.test(flat) && SPAM_MONEY.test(flat)) return { level: 'soft', reason: '收益诱导 + 金额' };
  // 名字带广告、话却正常：先让模型看话，再看人
  if (nameHit) return { level: 'soft', reason: nameHit };
  const shaped = spamScore(text);
  if (shaped.score >= 4) return { level: 'soft', reason: `招募/引流结构（${shaped.why.join('、')}）` };
  return null;
}

/** 只有「可疑但不确定」才请模型；结论缓存 6 小时，同一条文案不反复花钱 */
async function spamJudge(env, text) {
  if (!env.AI || !text) return { verdict: null, reason: 'no-ai' };
  // 注意：没绑模型 / 调用失败都回 null，不许在这里静默放过 ——
  // 静默放过等于「模型一挂，软广告就全放行」，比刷屏更危险。
  // 上层已经做了去重（同一条文案 6 小时一次、每小时最多 5 张卡），不会刷屏。
  const key = `spam-ai:${spamHash(text)}`;
  const hit = await recall(key);
  if (hit === 'YES') return { verdict: true, cached: true };
  if (hit === 'NO') return { verdict: false, cached: true };
  try {
    const result = await env.AI.run(INTENT_MODEL, {
      messages: [
        {
          role: 'system',
          content:
            '判断一条群消息是不是广告、推广或引流，只回 YES 或 NO。'
            + '注意对方会用同音字、错别字、生僻字规避（如「收洣」=收米、「吴须压」=无需押、「码邦」=码帮），'
            + '读意思不要读字面。招募兼职、拉人进群给报酬、留 @用户名 让人私聊的，都算广告。'
            + '讨论插件、求助、反馈问题、闲聊、互相 @ 问题，都回 NO。',
        },
        { role: 'user', content: '消息：「出个稳赚项目，日结，私我」' },
        { role: 'assistant', content: 'YES' },
        { role: 'user', content: '消息：「徕点码邦收洣，散户个马或车对都可 @tus25a」' },
        { role: 'assistant', content: 'YES' },
        { role: 'user', content: '消息：「手脚灵活的过来做群演 一个群给二十，吴须压 @mrisa158」' },
        { role: 'assistant', content: 'YES' },
        { role: 'user', content: '消息：「这个插件的封面图为什么是灰的」' },
        { role: 'assistant', content: 'NO' },
        { role: 'user', content: '@某人 这个源怎么加，一直提示失败' },
        { role: 'assistant', content: 'NO' },
        { role: 'user', content: '消息：「新版本 0.8.6 修了逐字歌词，链接在置顶」' },
        { role: 'assistant', content: 'NO' },
        { role: 'user', content: `消息：「${text.slice(0, 400)}」` },
      ],
      max_tokens: 4,
    });
    const raw = String((result && result.response) || '').trim();
    const yes = /^\s*yes/i.test(raw);
    await rememberValue(key, yes ? 'YES' : 'NO', 6 * 3600);
    return { verdict: yes, raw };
  } catch (error) {
    console.error('广告判定失败', error && error.message);
    return { verdict: null, error: String((error && error.message) || error) };
  }
}

/** 删不掉多半是没给管理员权限，一天提醒一次就够，别每条都喊 */
async function spamNoteNoPerm(env) {
  if (!env.ADMIN_CHAT_ID) return;
  if (await cached('spam-noperm')) return;
  await remember('spam-noperm', 86400);
  await sendMessage(
    env,
    String(env.ADMIN_CHAT_ID),
    '⚠️ 广告拦到了，但我删不掉群消息。\n把机器人设成群管理员并勾上「删除消息」，拦截才会真的生效。',
    true,
    null,
    null,
    true,
  );
}

/** 单条处置卡的正文（原样保留，供第一条/非合并路径用） */
function spamCardText(message, verdict, deleted) {
  const from = message.from || {};
  const who = from.username ? `@${from.username}` : (from.first_name || '某人');
  const body = spamText(message).slice(0, 300) || '（无文字，可能只有图片）';
  const lines = [
    verdict.header || (deleted ? '🧹 删了一条疑似广告' : '🤔 这条拿不准，没动'),
    `谁：${who}（${from.id || '?'}）`,
    `为什么：${verdict.reason || '黑名单'}`,
  ];
  if (verdict.strike) {
    const st = verdict.strike;
    if (st.note) lines.push(st.note);
    else if (st.banned) lines.push('处置：已删消息 + 已封号（不再放回来）');
    else lines.push(st.kicked
      ? `次数：累计第 ${st.count} 次 —— 已踢出群`
      : `次数：累计第 ${st.count}/${st.limit} 次（满 ${st.limit} 次自动踢）`);
  }
  if (verdict.ai === true) lines.push('模型：也判成广告');
  if (verdict.ai === false) lines.push('模型：觉得是正常消息');
  if (verdict.told === true) lines.push('告知：已单独告诉他一句（群里只有他能看到）');
  else if (verdict.told === false) lines.push('告知：没递到他手里（多半已经不在群里了）');
  lines.push(`内容：${body}`);
  return lines.join('\n');
}

function spamCardKeyboard(chat, message, deleted) {
  const from = message.from || {};
  const rows = [];
  if (deleted && message.message_id) {
    rows.push([{
      text: '↩️ 这条其实是误删',
      callback_data: `s:fail:${chat.id}:${message.message_id}:${from.id || 0}`,
    }]);
  } else if (message.message_id) {
    rows.push([{ text: '🗑 删掉', callback_data: `s:del:${chat.id}:${message.message_id}:${from.id || 0}` }]);
  }
  const tail = [];
  if (from.id) tail.push({ text: '🚫 以后自动删此人', callback_data: `s:ban:${from.id}` });
  tail.push({ text: '✅ 不用管', callback_data: 's:ok' });
  rows.push(tail);
  return { inline_keyboard: rows };
}

// 处置通知合并：同一个人连着处理几条（外语正文一票封最容易这样连发），
// 以前每条一张卡，私聊两三分钟就被刷成一堵墙。现在 90 秒里只留一条消息，
// 后续的往同一条里并（编辑那条消息，不新增、不弹通知）。
const SPAM_DIGEST_TTL = 90 * 1000;
const SPAM_DIGEST_MAX = 12;

function spamDigestLine(message, verdict) {
  const from = message.from || {};
  const who = from.username ? `@${from.username}` : (from.first_name || '某人');
  const st = verdict.strike || {};
  const act = st.banned ? '已删+已封'
    : (st.kicked ? '已删+踢出' : `已删·第 ${st.count || 1}/${st.limit || 1} 次`);
  const body = spamText(message).slice(0, 36).replace(/\s+/g, ' ') || '（无文字）';
  return `· ${who}（${from.id || '?'}）${verdict.reason || '广告'}｜「${body}」→ ${act}`;
}

function spamDigestText(items, total) {
  const hidden = Math.max(0, total - items.length);
  return [
    `🧹 刚连着处理了 ${total} 条，合成一张给你看${hidden ? `（前 ${hidden} 条没列）` : ''}`,
    '',
    ...items.map((x) => x.line),
    '',
    '要复核：/unban 上面括号里的数字id（顺手给他 7 天名字豁免）；或把那条消息转发给我。',
    '这张卡 90 秒内会继续更新，不再一条一张地弹你。',
  ].join('\n');
}

async function spamDigestNotify(env, chat, message, verdict) {
  const admin = String(env.ADMIN_CHAT_ID);
  const key = `meta:spam_dg:${admin}`;
  const now = Date.now();
  let buf = null;
  try {
    const raw = await env.STATS.get(key);
    buf = raw ? JSON.parse(raw) : null;
  } catch { buf = null; }
  const within = Boolean(buf && Array.isArray(buf.items) && now - Number(buf.at || 0) <= SPAM_DIGEST_TTL);
  const prev = within ? buf.items : [];
  const item = {
    line: spamDigestLine(message, verdict),
    text: spamCardText(message, verdict, true),
    msgId: Number(message.message_id) || 0,
    uid: Number((message.from || {}).id) || 0,
  };
  const items = prev.concat([item]).slice(-SPAM_DIGEST_MAX);
  const total = within ? Number(buf.total || prev.length) + 1 : 1;
  const save = async (msgId) => {
    try {
      await env.STATS.put(key, JSON.stringify({ at: now, msgId: Number(msgId) || 0, total, items }), { expirationTtl: 900 });
    } catch { /* 记不上就退化成每条一张，不影响处置本身 */ }
  };

  // 第一条：还是原来那张单条卡（「这条其实是误删」这些按钮不能丢）
  if (!within || !buf.msgId) {
    const sent = await sendMessage(env, admin, item.text, false, null, spamCardKeyboard(chat, message, true), true);
    await save(sent && sent !== true ? sent : 0);
    return;
  }

  // 后面几条：编辑同一条消息，不新增、不弹新通知
  const card = { inline_keyboard: [[{ text: '✅ 知道了', callback_data: 's:ok' }]] };
  const edited = await editCard(env, admin, Number(buf.msgId), spamDigestText(items, total), card);
  if (edited) { await save(buf.msgId); return; }
  const sent = await sendMessage(env, admin, spamDigestText(items, total), false, null, card, true);
  await save(sent && sent !== true ? sent : 0);
}

async function spamNotifyAdmin(env, chat, message, verdict, deleted) {
  if (!env.ADMIN_CHAT_ID) return;
  // 已删的处置走合并；「拿不准、没动」本来就有小时/条数节流，直接发
  if (deleted) { await spamDigestNotify(env, chat, message, verdict); return; }
  await sendMessage(env, String(env.ADMIN_CHAT_ID), spamCardText(message, verdict, false), false, null,
    spamCardKeyboard(chat, message, false), true);
}

// ---------------- 动手之前先跟本人说清楚 ----------------
// 删了不说话，被删的人只当消息「莫名其妙没了」，换个说法还会再来。
// 只走群内 ephemeral：群里只有他一个人看得见，别人看不到，也不留痕。
// 不碰私聊（陌生号一律 403，等于白写），也不开申诉入口。
//
// 顺序是关键：必须排在「消息删掉之后、踢人封号之前」。
// 人一旦被移出群，群内单人消息就递不到他手里（官方原文也只说不保证送达），
// 这一句以前排在踢/封后面，所以被踢被封的人从来没收到过任何说明。

/** 这一条会发生什么（只读，不改状态）：给他说明时得说准「第几次、会不会被移出」 */
async function spamPlanStrike(env, chatId, uid, opts = {}) {
  const base = spamKickLimit(env);
  const limit = opts.escalate && base > 0 ? Math.min(base, 2) : base;
  let count = 1;
  try {
    count = (await spamStrikeCount(env, chatId, uid)) + 1;
  } catch { /* 读不到就按第 1 次说，别把次数编大 */ }
  const action = opts.banNow && base > 0 ? 'ban' : (limit && count >= limit ? 'kick' : 'delete');
  return { count, limit, action, appealable: opts.appealable === true };
}

/**
 * 群内单人说明。action = delete / kick / ban，kind = join（进群就被封，没有消息可删）。
 * 返回 true 表示这句真递到本人手里了。
 */
async function spamTellTarget(env, chat, target, plan, quote = '') {
  if (!chat || !chat.id || !target || !target.id) return false;
  if (target.is_bot) return false;
  if (env.ADMIN_CHAT_ID && String(target.id) === String(env.ADMIN_CHAT_ID)) return false;

  const action = plan.action || 'delete';
  // 刷屏时别把提醒发成刷屏；但「这次要踢/要封」一定要说 —— 那是他最后一次还在群里
  const tellKey = `spam-tell:${chat.id}:${target.id}`;
  if (action === 'delete' && plan.kind !== 'manual' && (await cached(tellKey))) return false;
  await remember(tellKey, 300);

  // 顺手记一份处置档案：他等下来申诉，我得说得出「当初为什么」
  await spamCaseSave(env, chat, target, plan, quote);

  const lines = [];
  const isJoinish = plan.kind === 'join' || plan.kind === 'flood';
  lines.push(plan.title || (plan.kind === 'join'
    ? '🔇 我是 Coda 小助理，你的昵称看着像批量注册的推广号。'
    : (plan.kind === 'flood'
      ? '🔇 我是 Coda 小助理，你们这一批是拿着同一条邀请链接涌进来的。'
      : '🔇 我是 Coda 小助理，你这条当广告处理了。')));
  lines.push('');
  if (plan.reason) lines.push(`判定：${plan.reason}`);
  const shownQuote = String(quote || '').slice(0, 120);
  if (shownQuote && !isJoinish) lines.push(`原文：${shownQuote}`);

  if (action === 'ban') {
    lines.push('', plan.kind === 'join' || plan.kind === 'flood'
      ? '处理：已经把你封掉，不能再加进来。'
      : '处理：按刷屏处理——这条删掉，号也一起封，之后不能再加回来。');
  } else if (action === 'kick') {
    lines.push('', `处理：累计第 ${plan.count} 次——这条删掉，人也移出群。`);
  } else if (plan.kind === 'manual') {
    lines.push('', '处理：这条已经删掉了。');
  } else if (plan.limit) {
    lines.push('', `处理：这条删掉。这是第 ${plan.count}/${plan.limit} 次，满 ${plan.limit} 次会自动移出群。`);
  } else {
    lines.push('', '处理：这条删掉。');
  }

  // 群主要求：不管哪一档，都给一句申诉路子。以前「判死档」不给，本意是省噪声，
  // 结果真被误判的人连门都摸不到 —— 现在一律告诉他可以申诉，接不接由我初审。
  const tellTail = `这个群只聊 Coda。觉得自己是被误判，直接私聊 @${BOT_USERNAME} 发一句「申诉」：我先把当初的判定理清，判准了我直接放你回来，拿不准的交群主定。`;
  lines.push('', plan.tail || tellTail);

  const shown = await sendEphemeral(env, chat.id, target.id, lines.join('\n'));
  if (!shown) console.log('处置说明没递到本人', target.id, action);
  return shown;
}

/**
 * 这条处置记录还接不接申诉。
 * 默认看档案里的 appealable：判死的档写 false，就不接、不回。
 * 例外是「只凭昵称判」的那一档（外语昵称 / 名字可疑 / 昵称看着像批量号）——
 * 这类本来就可能看走眼，早期档案又被写成 appealable=false，人在私聊里申诉过来
 * 会被机器人一言不发吞掉，等于没有申诉口子。所以按 reason 兜一层，老档案也受理。
 */
function appealVerdictClosed(rec) {
  // 群主要求「全部提示申诉」，所以这里不再拦任何一档：谁申诉过来我都接。
  // 判得死不死交给下面的初审（appealTone）分档：拿准误封我直接放回，
  // 看着判得没错我直接回绝并把话说清楚，拿不准的才进群主的待办。
  if (!rec) return false;
  return false;
}

// ---------------- 误封申诉：他先找我，我再找你 ----------------
// 以前文案让被处置的人「去找群主」，等于把活推给一个不在场的人。
// 现在他私聊我发一句「申诉」，我先把当初怎么判的、判得站不站得住理清，
// 再连着他的原话一起放到你面前 —— 你只需要点一下「放他回来」或「维持」。
const CASE_PREFIX = 'spam-case:';
const CASE_TTL = 30 * 24 * 3600;      // 30 天内都答得出「当初为什么」
const APPEAL_COOL = 6 * 3600;         // 同一个人 6 小时只受理一次
const APPEAL_MAX = 3;                 // 一个人最多申诉 3 次，别拿它当骚扰通道
const APPEAL_TIMES_TTL = 30 * 24 * 3600;
// 第 4 次起只升级一次：挂过群主之后再来只回一句，别让他反复刷、也别反复震你
const APPEAL_ESCALATE_TTL = 30 * 24 * 3600;
// 只记事实：什么时候、按什么判的、原文、第几次。不记猜测，也不记他申诉了几次以外的画像。
async function spamCaseSave(env, chat, target, plan, quote = '') {
  if (!chat || !chat.id || !target || !target.id) return false;
  const rec = {
    chat: Number(chat.id),
    at: Date.now(),
    action: plan.action || 'delete',
    // 记名字：封禁记录点开要认得出是谁，否则一屏 uid 等于没记
    name: target.username ? `@${target.username}` : String(target.first_name || '').slice(0, 24),
    reason: String(plan.reason || ''),
    quote: String(quote || '').slice(0, 200),
    count: Number(plan.count) || 0,
    limit: Number(plan.limit) || 0,
    // 只当备注留着（哪些档本来就不该给口子）；申诉闸门已经改成全接，
    // 接不接由初审分档决定，不再看这个字段。
    appealable: plan.appealable === true,
  };
  try {
    await env.STATS.put(`${CASE_PREFIX}${target.id}`, JSON.stringify(rec), { expirationTtl: CASE_TTL });
    return true;
  } catch {
    return false;   // 档案写不进去就算了，别让申诉功能连累处置本身
  }
}

async function spamCaseRead(env, uid) {
  try {
    const raw = await env.STATS.get(`${CASE_PREFIX}${uid}`);
    if (!raw) return null;
    const rec = JSON.parse(raw);
    return rec && rec.at ? rec : null;
  } catch {
    return null;
  }
}

// ---------- 申诉待办：只喊一次，之后并进同一条消息 ----------
// 群主明确说过「不想被频繁打扰」。所以第一次发一条，后面同一张卡原地更新条数；
// 待办清空就把那张卡改成「清空了」，不删（删了会以为消息丢了）。
async function appealPing(env, latestText = '', tone = null) {
  if (!env.ADMIN_CHAT_ID || !env.STATS) return false;
  const admin = String(env.ADMIN_CHAT_ID);
  const rows = await appealLogAll(env);
  const pending = rows.filter((r) => !/^(ok|no|auto-ok|auto-no)$/.test(String(r.state || 'pending')));
  const key = `meta:appeal_ping:${admin}`;
  let msgId = 0;
  try { msgId = Number(await env.STATS.get(key)) || 0; } catch { msgId = 0; }

  let text;
  const kb = { inline_keyboard: [[
    { text: '📋 打开申诉记录', callback_data: 'a:appeals' },
    { text: '📋 封禁记录', callback_data: 'sl:0' },
  ]] };
  if (!pending.length) {
    text = [
      '✅ 申诉待办清空了。',
      '',
      '拿准误封的我已经直接放回来了（放进「📋 申诉记录」里有痕），不用你点。',
    ].join('\n');
  } else {
    const top = pending[0];
    const lines = [
      `📮 有 ${pending.length} 条申诉等你定（都并在这张卡里，不另外弹）`,
      '',
      `最近一条：${top.name || '某人'}（${top.uid}）`,
      `当初判定：${top.reason || '—'}`,
      top.quote ? `原文：${String(top.quote).slice(0, 60)}` : null,
    ];
    if (latestText) lines.push(`他说的：${String(latestText).slice(0, 120)}`);
    if (tone && tone.note) lines.push(`我的初筛：${APPEAL_TONE_TEXT[tone.tone]} —— ${tone.note}`);
    lines.push('', '「放回」= 解封 + 撤标记 + 次数清零 + 私聊他一条一次性入群链接。');
    text = lines.filter((x) => x !== null && x !== undefined).join('\n');
  }

  if (msgId) {
    if (await editCard(env, admin, msgId, text, kb)) return true;
  }
  const sent = await sendMessage(env, admin, text, false, null, kb, true);
  try { await env.STATS.put(key, String(sent && sent !== true ? sent : 0), { expirationTtl: 30 * 24 * 3600 }); } catch {}
  return Boolean(sent);
}

// ---------- 封禁记录：一份清单，点一下就看 ----------
// 不额外记账：直接拿处置档案（spam-case:，30 天）当清单 —— 每条处置本来就写了一份，
// 再单开一套等于把 KV 写额度用两遍。放回的人档案会被删，所以这里是「现在还在封着的人」。
const SPAMLOG_PAGE = 20;   // 一页 20 人：39 个人只剩 2 页。列表本身不带按钮，一行一个不怕挤

/** 封禁记录的日期小标题：今天的写「今天」，其余写 12-29 这样，一屏就知道哪些是刚封的 */
function spamLogDay(at, nowMs = Date.now()) {
  const shift = 8 * 3600 * 1000;              // 一律按北京时间分天，免得凌晨封的人算到前一天
  const day = (ms) => new Date(Number(ms) + shift).toISOString().slice(0, 10);
  const thisDay = day(nowMs);
  const thatDay = day(at);
  if (thatDay === thisDay) return '📅 今天';
  const y = day(nowMs - 24 * 3600 * 1000);
  if (thatDay === y) return '📅 昨天';
  return `📅 ${thatDay.slice(5)}`;
}

async function spamLogRows(env) {
  if (!env.STATS) return [];
  let keys = [];
  try {
    const out = await env.STATS.list({ prefix: CASE_PREFIX, limit: 300 });
    keys = ((out && out.keys) || []).map((k) => String((k && k.name) || '')).filter(Boolean);
  } catch { return []; }
  const rows = [];
  for (const key of keys) {
    const uid = key.slice(CASE_PREFIX.length);
    const rec = await spamCaseRead(env, uid);
    if (rec) rows.push({ uid, rec });
  }
  return rows.sort((a, b) => Number(b.rec.at) - Number(a.rec.at));
}

function spamLogText(rows, page = 0, note = '') {
  const total = rows.length;
  const pages = Math.max(1, Math.ceil(total / SPAMLOG_PAGE));
  const cur = Math.min(Math.max(0, Number(page) || 0), pages - 1);
  const head = '📋 封禁记录（现在还在封着的 · 30 天内留档）';
  if (!total) {
    return [head, '', '这一栏是空的：目前没有封着的人。', '（放回的人会自动从这份清单里消失）'].join('\n');
  }
  const lines = [head, '', `共 ${total} 人 · 第 ${cur + 1}/${pages} 页 · 一页 ${SPAMLOG_PAGE} 个`];
  if (note) lines.push('', note);
  // 一行一个人：名字 + uid + 处置 + 多久之前 + 判定。原文、细节都在详情页里看。
  // 按天加小标题：一屏 20 人，没有分隔就只能靠「21 分钟前」自己算哪些是今天的。
  let lastDay = '';
  for (const { uid, rec } of rows.slice(cur * SPAMLOG_PAGE, cur * SPAMLOG_PAGE + SPAMLOG_PAGE)) {
    const day = spamLogDay(rec.at);
    if (day !== lastDay) { lines.push('', day); lastDay = day; }
    const act = rec.action === 'kick' ? '踢出' : (rec.action === 'delete' ? '只删' : '封号');
    const why = rec.reason ? ` · ${String(rec.reason).replace(/（.*?）/g, '').slice(0, 12)}` : '';
    lines.push(`· ${rec.name || '（名字没取到）'}（${uid}）· ${act} · ${agoText(Number(rec.at) / 1000)}${why}`);
  }
  lines.push('', '要放谁回来：点「🔎 按 uid 放回」把 uid 发给我，我先把详情摆出来，再点「确认放回」才动他。');
  return lines.join('\n');
}

function spamLogKb(rows, page = 0) {
  const total = rows.length;
  const pages = Math.max(1, Math.ceil(total / SPAMLOG_PAGE));
  const cur = Math.min(Math.max(0, Number(page) || 0), pages - 1);
  const kb = [];
  // 列表页一个记录按钮都不放：纯文字看着快，也就不存在「手滑点中谁」
  if (total) kb.push([{ text: '🔎 按 uid 放回', callback_data: 'sl:find' }]);
  // 翻页单独一行（无害动作），回面板压在最底 —— 跟记录按钮隔开，滑屏不会顺手碰到
  const nav = [];
  if (cur > 0) nav.push({ text: '⬅️ 上一页', callback_data: `sl:p:${cur - 1}` });
  if (cur + 1 < pages) nav.push({ text: '下一页 ➡️', callback_data: `sl:p:${cur + 1}` });
  if (nav.length) kb.push(nav);
  kb.push([{ text: '⬅️ 回后台面板', callback_data: 'a:panel' }]);
  return { inline_keyboard: kb };
}

/**
 * 补名字。之前几批档案是「只有 uid」写进去的（洪水那批直接 `{id}` 传进去），
 * 清单里就成了一屏「某人（1234567）」，等于没有信息。
 * 这里按当前页回查 getChatMember 拿回昵称，并顺手写回档案，下次不用再查。
 */
async function spamLogFillNames(env, rows) {
  const out = [];
  for (const row of rows) {
    if (row.rec && row.rec.name) { out.push(row); continue; }
    const chatId = Number((row.rec || {}).chat || 0);
    let label = '';
    if (chatId) {
      try {
        const got = await tgResult(env, 'getChatMember', { chat_id: chatId, user_id: Number(row.uid) });
        const u = (got && got.ok && got.result && got.result.user) || null;
        if (u) label = u.username ? `@${u.username}` : [u.first_name, u.last_name].filter(Boolean).join(' ').slice(0, 24);
      } catch { /* 查不到就留空，不影响清单 */ }
    }
    const rec = label ? { ...(row.rec || {}), name: label } : (row.rec || {});
    if (label) {
      try {
        await env.STATS.put(`${CASE_PREFIX}${row.uid}`, JSON.stringify(rec), { expirationTtl: CASE_TTL });
      } catch { /* 写不回就算了，下次再查一遍 */ }
    }
    out.push({ uid: row.uid, rec });
  }
  return out;
}

/** 时间戳按北京时间写死，别让「21 分钟前」这种相对时间当唯一依据 */
function spamLogTime(ms) {
  const d = new Date(Number(ms) + 8 * 3600 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** 单人详情页：先看清楚是谁、为什么、原文，再决定要不要放回 */
function spamLogOneText(uid, rec, note = '') {
  const act = rec && rec.action === 'kick' ? '踢出群' : (rec && rec.action === 'delete' ? '只删了消息' : '封号');
  const lines = ['👤 这一条封禁的详情', ''];
  lines.push(`名字：${(rec && rec.name) || '（名字没取到）'}`);
  lines.push(`uid：${uid}`);
  lines.push(`处置：${act}`);
  if (rec && rec.at) lines.push(`时间：${spamLogTime(rec.at)}（${agoText(Number(rec.at) / 1000)}）`);
  if (rec && rec.reason) lines.push(`判定：${rec.reason}`);
  if (rec && rec.quote) lines.push(`原文：${String(rec.quote).slice(0, 200)}`);
  if (rec && rec.count) lines.push(`记录次数：${rec.count}`);
  if (note) lines.push('', note);
  lines.push('');
  lines.push('点「↩️ 确认放回」才会真的动他：解封 + 撤标记 + 次数清零 + 私聊一条一次性入群链接（7 天、限 1 人）+ 7 天名字豁免。');
  lines.push('不想动他就点「⬅️ 回清单」，什么都不会发生。');
  return lines.join('\n');
}

/** 详情页按钮：确认放回单独一行，回清单单独一行，两个别并排 */
function spamLogOneKb(uid, page = 0) {
  return {
    inline_keyboard: [
      [{ text: '↩️ 确认放回', callback_data: `sl:ok:${uid}:${Number(page) || 0}` }],
      [{ text: '⬅️ 回清单', callback_data: `sl:no:${uid}:${Number(page) || 0}` }],
    ],
  };
}

// ==================== 管理增强：申诉看板 / 处罚导出 / 批量解封 / 关键词热更新 / 周报 ====================
// 这一组只为你（群主）服务，入口都在私聊面板「🧰 更多」和命令里，群里任何人碰不到。

// ---------- 申诉记录（看板与周报共用一份数据） ----------
// 一人一条 key，不攒数组：KV 没有原子操作，攒起来并发就会互相覆盖。
const APPEAL_LOG_PREFIX = 'appeal-log:';
const APPEAL_LOG_TTL = 30 * 24 * 3600;
const APPEAL_LOG_MAX = 30;      // 看板最多拉 30 人，再多就没意义了（还费 KV 读）

async function appealLogSave(env, uid, patch) {
  if (!env.STATS || !uid) return false;
  const key = `${APPEAL_LOG_PREFIX}${uid}`;
  let old = {};
  try { old = JSON.parse((await env.STATS.get(key)) || '{}') || {}; } catch { old = {}; }
  const next = { ...old, ...patch, uid: String(uid) };
  next.at = Number((patch && patch.at) || old.at) || Date.now();
  try {
    await env.STATS.put(key, JSON.stringify(next), { expirationTtl: APPEAL_LOG_TTL });
    return true;
  } catch { return false; }
}

async function appealLogAll(env) {
  if (!env.STATS) return [];
  let names = [];
  try {
    const out = await env.STATS.list({ prefix: APPEAL_LOG_PREFIX, limit: APPEAL_LOG_MAX });
    names = ((out && out.keys) || []).map((k) => String((k && k.name) || '')).filter(Boolean);
  } catch { return []; }
  const rows = [];
  for (const name of names) {
    try {
      const raw = await env.STATS.get(name);
      if (!raw) continue;
      const rec = JSON.parse(raw);
      if (rec && rec.uid) rows.push(rec);
    } catch { /* 坏一条不影响别人 */ }
  }
  return rows.sort((a, b) => Number(b.at) - Number(a.at));
}

function appealStateText(state) {
  if (state === 'ok') return '↩️ 已放回';
  if (state === 'auto-ok') return '🤖 我直接放回';
  if (state === 'no') return '✅ 已维持';
  if (state === 'auto-no') return '🤖 我直接回绝';
  return '⏳ 等你定';
}

/** 还没办完、也没被我直接回绝的，才算「等你定」 */
function appealIsPending(rec) {
  return !/^(ok|no|auto-ok|auto-no)$/.test(String((rec && rec.state) || 'pending'));
}

/** 看板正文：最近 8 条，写明每条现在什么状态；只有没处理的才给按钮 */
async function appealsText(env) {
  const rows = await appealLogAll(env);
  const head = '📋 申诉记录（最近 30 天）';
  if (!rows.length) {
    return [
      head, '',
      '还没有人申诉过。',
      '',
      '被误封的人私聊我发「申诉」，我会把当初的判定理清、连他的原话一起发到这里，你点一下就放他回来。',
    ].join('\n');
  }
  const pending = rows.filter(appealIsPending);
  const done = rows.length - pending.length;
  const lines = [head, '', `共 ${rows.length} 人 · 等你定 ${pending.length} · 已处理 ${done}`, ''];
  for (const rec of rows.slice(0, 8)) {
    lines.push(`${appealStateText(rec.state)} · ${rec.name || '某人'}（${rec.uid}）· ${agoText(Number(rec.at) / 1000)}`);
    const bits = [rec.reason && `判：${rec.reason}`];
    if (rec.quote) bits.push(`原文：${String(rec.quote).slice(0, 40)}`);
    if (bits.length) lines.push(`　${bits.join(' · ')}`);
  }
  if (rows.length > 8) lines.push('', `（只列最近 8 条，还有 ${rows.length - 8} 条没显示）`);
  if (pending.length) lines.push('', '下面的按钮直接对「等你定」的那几条：放回他会解封并私聊他一条一次性入群链接。');
  return lines.join('\n');
}

function appealBoardKb(rows) {
  const kb = [];
  for (const rec of rows) {
    if (!appealIsPending(rec)) continue;
    if (kb.length >= 4) break;   // 最多 4 条，再多按钮就成一片了
    const who = String(rec.name || rec.uid).slice(0, 10);
    kb.push([
      { text: `↩️ 放回 ${who}`, callback_data: `ap:ok:${rec.uid}` },
      { text: `✅ 维持 ${who}`, callback_data: `ap:no:${rec.uid}` },
    ]);
  }
  kb.push([{ text: '⬅️ 回后台面板', callback_data: 'a:panel' }]);
  return { inline_keyboard: kb };
}

// ---------- 处罚记录导出 CSV ----------
function csvCell(value) {
  const text = String(value === undefined || value === null ? '' : value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** 把处置档案导成 CSV。一条档案一行；KV 里有多少导多少（上限 200，够看清楚了） */
async function spamCasesCsv(env) {
  if (!env.STATS) return { csv: '', count: 0, truncated: false };
  let keys = [];
  let complete = true;
  try {
    const out = await env.STATS.list({ prefix: CASE_PREFIX, limit: 200 });
    keys = ((out && out.keys) || []).map((k) => String((k && k.name) || '')).filter(Boolean);
    complete = Boolean(out && out.list_complete);
  } catch {
    return { csv: '', count: 0, truncated: false };
  }
  const rows = [];
  for (const key of keys) {
    try {
      const raw = await env.STATS.get(key);
      if (!raw) continue;
      const rec = JSON.parse(raw);
      if (!rec || !rec.at) continue;
      rows.push({ uid: key.slice(CASE_PREFIX.length), rec });
    } catch { /* 坏一条跳过 */ }
  }
  rows.sort((a, b) => Number(a.rec.at) - Number(b.rec.at));
  const header = ['用户id', '时间(东八区)', '处置', '判定理由', '原文', '第几次', '满几次踢', '可申诉'];
  const lines = [header.join(',')];
  for (const { uid, rec } of rows) {
    lines.push([
      uid,
      jst(Number(rec.at) / 1000),
      appealActionText(rec.action),
      rec.reason || '',
      String(rec.quote || '').slice(0, 120),
      rec.count || '',
      rec.limit || '',
      rec.appealable === false ? '不给' : '给',
    ].map(csvCell).join(','));
  }
  // 带 BOM：Excel 直接双击打开不乱码
  return { csv: `\ufeff${lines.join('\n')}\n`, count: rows.length, truncated: !complete };
}

/** 发文件（CSV 这类）。Bot API 收 multipart，不能走 JSON */
async function sendCsvDocument(env, chatId, filename, content, caption = '') {
  if (!env.TG_BOT_TOKEN) return false;
  try {
    const form = new FormData();
    form.append('chat_id', String(chatId));
    if (caption) form.append('caption', String(caption).slice(0, 1000));
    form.append('document', new Blob([content], { type: 'text/csv;charset=utf-8' }), filename);
    const res = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/sendDocument`, {
      method: 'POST', body: form,
    });
    if (!res.ok) {
      console.error('sendDocument 失败', res.status, (await res.text()).slice(0, 200));
      return false;
    }
    return true;
  } catch (error) {
    console.error('sendDocument 异常', error && error.message);
    return false;
  }
}

// ---------- 批量解封（/unbanall） ----------
// 语义：把黑名单里的人一次性全放回来。分两步，先给一张确认卡 —— 这一下是一条命令撤掉几百条记录，
// 手抖点一次不该直接生效。
async function unbanAllText(env) {
  const list = await spamBlockList(env);
  const ids = [...new Set(list.filter(Boolean))];
  if (!ids.length) return { text: '🗑 黑名单现在是空的，没有要解的人。', ids };
  return {
    text: [
      '🗑 一键解封（黑名单全清）',
      '',
      `黑名单里现在有 ${ids.length} 人。点下面的按钮，我会：`,
      '· 逐个解封（只对真被封着的人生效）',
      '· 删掉每一条黑名单标记',
      '· 各给 7 天名字豁免',
      '',
      '解完会如实告诉你成功几个、失败几个、失败的是谁。',
      '这个动作不能撤销（要再拉黑只能重新点）。',
    ].join('\n'),
    ids,
  };
}

async function unbanAllRun(env, chatId) {
  const list = await spamBlockList(env);
  const ids = [...new Set(list.filter(Boolean))].slice(0, SPAM_BLOCK_LEGACY_MAX);
  const groupId = Number(await (async () => {
    try { return (await env.STATS.get('meta:group')) || chatId; } catch { return chatId; }
  })());
  let ok = 0;
  const failed = [];
  for (let i = 0; i < ids.length; i += 5) {
    const batch = ids.slice(i, i + 5);
    const results = await Promise.all(batch.map(async (uid) => {
      const res = await tgResult(env, 'unbanChatMember', {
        chat_id: groupId, user_id: Number(uid), only_if_banned: true,
      });
      if (!res.ok) return { uid, ok: false, error: res.error };
      await unrestrictMember(env, groupId, uid);   // 解封=恢复普通群友，不是给特权
      await spamRemoveBlock(env, uid);
      await spamPassSet(env, uid);
      await spamClearStrike(env, groupId, uid);
      return { uid, ok: true };
    }));
    for (const item of results) {
      if (item.ok) ok += 1;
      else failed.push(item);
    }
  }
  // 名单已经全删了，汇总 key 要打失效标记，别让面板还显示旧人数
  await rememberValue('spam-block-list', SPAM_BLOCK_STALE, 5);
  const lines = [
    `🗑 批量解封完成：成功 ${ok} 个${failed.length ? `，失败 ${failed.length} 个` : ''}`,
    `名单原有 ${ids.length} 人（KV 一次最多看 ${SPAM_BLOCK_LEGACY_MAX} 条）。`,
  ];
  if (failed.length) {
    lines.push('', '没解开的（多半是 Telegram 那边返回「没被封」或权限不足）：');
    for (const item of failed.slice(0, 20)) lines.push(`· ${item.uid}${item.error ? ` —— ${item.error}` : ''}`);
    if (failed.length > 20) lines.push(`· …还有 ${failed.length - 20} 个`);
  }
  return lines.join('\n');
}

// ---------- 关键词热更新 ----------
// 遇到新广告词不用再改代码、再等一轮部署：词表存在 KV，你发一句就生效。
// 只做「字面包含」，不做正则 —— 让手滑写错一个括号就把整条拦截带崩，不值。
const RULES_KEY = 'meta:rules';
const RULES_MEMO = 'spam-custom-rules';
const RULES_MEMO_TTL = 60000;
const RULES_MAX = 200;            // 一条消息最多核 200 个词，再多就该并词了

async function spamCustomRules(env) {
  const memo = memoTake(RULES_MEMO, RULES_MEMO_TTL);
  if (memo !== undefined) return memo;
  let rules = { hard: [], soft: [] };
  try {
    const raw = await env.STATS.get(RULES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        rules = {
          hard: (Array.isArray(parsed.hard) ? parsed.hard : []).map((x) => String(x)).filter(Boolean).slice(0, RULES_MAX),
          soft: (Array.isArray(parsed.soft) ? parsed.soft : []).map((x) => String(x)).filter(Boolean).slice(0, RULES_MAX),
        };
      }
    }
  } catch { /* 读不到就当没配，不影响内置规则 */ }
  memoPut(RULES_MEMO, rules, RULES_MEMO_TTL);
  return rules;
}

async function spamCustomSave(env, rules) {
  try {
    await env.STATS.put(RULES_KEY, JSON.stringify({
      hard: [...new Set(rules.hard.map((x) => String(x).trim()).filter(Boolean))].slice(0, RULES_MAX),
      soft: [...new Set(rules.soft.map((x) => String(x).trim()).filter(Boolean))].slice(0, RULES_MAX),
    }));
    memoClear(RULES_MEMO);   // 改完立刻生效，不用等 1 分钟
    return true;
  } catch { return false; }
}

/** 字面命中：原文和扁平化后的文本都查一遍（广告常把词拆开加符号） */
function spamCustomHit(rules, text) {
  if (!rules || (!rules.hard.length && !rules.soft.length)) return null;
  const raw = String(text || '').toLowerCase();
  const flat = spamFlatten(text).toLowerCase();
  const hit = (word) => {
    const key = String(word || '').toLowerCase();
    if (!key) return false;
    return raw.includes(key) || flat.includes(key);
  };
  for (const word of rules.hard) if (hit(word)) return { level: 'hard', reason: `自定义关键词「${word}」` };
  for (const word of rules.soft) if (hit(word)) return { level: 'soft', reason: `自定义弱信号「${word}」` };
  return null;
}

async function ruleText(env) {
  const rules = await spamCustomRules(env);
  const lines = [
    '🔤 自定义关键词（改完立刻生效，不用重新部署）',
    '',
    `硬规则 ${rules.hard.length} 条：命中直接删（和内置硬特征同一个待遇）。`,
    rules.hard.length ? `· ${rules.hard.join('、')}` : '· （空）',
    '',
    `弱信号 ${rules.soft.length} 条：命中先过模型，模型也拿不准才问你。`,
    rules.soft.length ? `· ${rules.soft.join('、')}` : '· （空）',
    '',
    '加：/rule add 词（默认硬规则）· /rule add soft 词（弱信号）',
    '删：/rule del 词 · 看：/rule',
    '',
    '只按「字面包含」匹配，不写正则——手滑一个括号会把整条拦截带崩。',
  ];
  return lines.join('\n');
}

function ruleKb(rules) {
  const kb = [];
  for (const word of rules.hard.slice(0, 4)) {
    kb.push([{ text: `🗑 删硬词「${word.slice(0, 12)}」`, callback_data: `ru:del:hard:${word}`.slice(0, 64) }]);
  }
  for (const word of rules.soft.slice(0, 2)) {
    kb.push([{ text: `🗑 删弱词「${word.slice(0, 12)}」`, callback_data: `ru:del:soft:${word}`.slice(0, 64) }]);
  }
  kb.push([{ text: '⬅️ 回后台面板', callback_data: 'a:panel' }]);
  return { inline_keyboard: kb };
}

// ---------- 每周周报 ----------
// 不新增 cron：现有那条几十分钟一次的定时任务里检查「最近一个周一 09:00（北京）有没有发过」。
// 这样不用动 Cloudflare 的定时配置，也就不会因为忘改配置而永远不发。
const WEEKLY_KEY = 'meta:weekly_sent';

/** 最近一个已经过去的「周一 09:00 北京时间」的毫秒时间戳 */
function lastWeeklyPoint(now = Date.now()) {
  const bj = new Date(now + 8 * 3600 * 1000);
  const day = bj.getUTCDay();              // 0=周日，1=周一
  const sinceMonday = (day + 6) % 7;
  const monday = Date.UTC(
    bj.getUTCFullYear(), bj.getUTCMonth(), bj.getUTCDate() - sinceMonday, 9, 0, 0,
  ) - 8 * 3600 * 1000;
  return now >= monday ? monday : monday - 7 * 24 * 3600 * 1000;
}

async function weeklyReportText(env) {
  const end = lastWeeklyPoint();
  const start = end - 7 * 24 * 3600 * 1000;
  // 处置：直接从档案里数（不新增计数器，计数器在 KV 上并发一定会丢）
  let cases = [];
  try {
    const out = await env.STATS.list({ prefix: CASE_PREFIX, limit: 200 });
    for (const key of ((out && out.keys) || [])) {
      const raw = await env.STATS.get(String(key.name || ''));
      if (!raw) continue;
      const rec = JSON.parse(raw);
      if (rec && rec.at >= start && rec.at < end) cases.push(rec);
    }
  } catch { cases = []; }
  const byAction = (action) => cases.filter((rec) => String(rec.action || 'delete') === action).length;
  const deletes = byAction('delete');
  const kicks = byAction('kick');
  const bans = byAction('ban');

  const appeals = (await appealLogAll(env)).filter((rec) => rec.at >= start && rec.at < end);
  const apPending = appeals.filter(appealIsPending).length;
  const apAuto = appeals.filter((rec) => rec.state === 'auto-ok' || rec.state === 'auto-no').length;
  const apOk = appeals.filter((rec) => rec.state === 'ok').length;
  const apNo = appeals.filter((rec) => rec.state === 'no').length;

  // 投稿：按天记的 feed:<yyyymmdd>，读 7 天
  let subs = 0;
  let runs = 0;
  for (let i = 0; i < 7; i += 1) {
    const day = dayKeyOf((end - i * 24 * 3600 * 1000) / 1000);
    try {
      const feed = JSON.parse((await env.STATS.get(`feed:${day}`)) || '{}') || {};
      subs += Array.isArray(feed.subs) ? feed.subs.length : 0;
      runs += Array.isArray(feed.runs) ? feed.runs.length : 0;
    } catch { /* 那天没记录 */ }
  }

  const blocked = await spamBlockList(env);
  const off = await spamOff(env);
  const queue = await sweepRead(env);
  let memberCount = 0;
  try {
    const res = await tgResult(env, 'getChatMemberCount', { chat_id: Number(await env.STATS.get('meta:group')) });
    if (res.ok && res.result) memberCount = Number(res.result) || 0;
  } catch { memberCount = 0; }
  let kvUsed = '';
  // 以前这里直接把 meta:kv_usage 的原文贴进周报，是一串 JSON。改成一句人话。
  try {
    const raw = await env.STATS.get('meta:kv_usage');
    const row = raw ? JSON.parse(raw) : null;
    if (row && row.count) {
      const c = row.count;
      const caps = row.limits || {};
      kvUsed = `写 ${Number(row.writes) || 0}/${Number(row.limit) || 1000} · 列 ${Number(c.list) || 0}/${Number(caps.list) || 1000} · 读 ${Number(c.read) || 0}/${Number(caps.read) || 100000}`;
    } else if (row) {
      kvUsed = `写 ${Number(row.writes) || 0}/${Number(row.limit) || 1000}`;
    }
  } catch { kvUsed = ''; }

  const lines = [
    '🗓 群管周报（东八区）',
    '',
    `${jst(start / 1000)} → ${jst(end / 1000)}`,
    '',
    `处置：删消息 ${deletes} 次 · 移出群 ${kicks} 次 · 封号 ${bans} 次（共 ${cases.length} 条档案）`,
    `申诉：${appeals.length} 人 · 等你定 ${apPending} · 我直接办了 ${apAuto} 条 · 你放回 ${apOk} · 你维持 ${apNo}`,
    `投稿：${subs} 条消息 · ${runs} 轮处理`,
  ];
  if (memberCount) lines.push(`群人数：${memberCount}`);
  lines.push(
    '',
    off ? '拦截：⏸ 已关（这周群里没在拦）' : `拦截：✅ 开着 · 黑名单 ${blocked.length} 人 · 待封 ${queue.length} 人`,
  );
  if (kvUsed) lines.push(`KV 用量：${kvUsed}`);
  if (apPending) lines.push('', `⚠️ 有 ${apPending} 条申诉还没定，点下面「📋 申诉记录」看。`);
  lines.push('', '数字都来自 KV 里的真实档案，不是估的。');
  return { text: lines.join('\n'), hasPending: Boolean(apPending) };
}

/**
 * 周报触发：只在「最近一个周一 09:00 之后还没发过」时发一次。
 * 为什么不在 Cloudflare 后台加一条「每周一」的 cron：那条 cron 是手工配的，
 * 代码里看不见，改天换环境一重建就丢，丢了也不报错——周报会安静地永远停掉。
 * 用现有那条几十分钟一次的 cron 自查时间戳，最坏情况是晚几十分钟发，但不会丢。
 */
async function maybeWeeklyReport(env) {
  if (!env.ADMIN_CHAT_ID || !env.STATS) return false;
  const point = lastWeeklyPoint();
  let last = 0;
  try { last = Number(await env.STATS.get(WEEKLY_KEY)) || 0; } catch { return false; }
  if (last >= point) return false;
  const report = await weeklyReportText(env);
  const sent = await sendMessage(env, String(env.ADMIN_CHAT_ID), report.text, false, null, {
    inline_keyboard: [
      [{ text: '📋 申诉记录', callback_data: 'a:appeals' }, { text: '📤 导出CSV', callback_data: 'a:csv' }],
      [{ text: '⬅️ 回后台面板', callback_data: 'a:panel' }],
    ],
  });
  // 发失败就不写标记：下一轮 cron 再试。宁可能重试，也不要「标记写了但你没收到」
  if (sent) {
    try { await env.STATS.put(WEEKLY_KEY, String(point)); } catch { /* 写不进去最多下周多发一次 */ }
  }
  return sent;
}

// ---------- 群日报：给群友看的「今天干了什么」 ----------
// 零新增写：数字全部从已有数据里数出来（处置档案 + 进群即封的计数），
// 不为了统计多写一次 KV。全量扫描一天只跑一次（22 点后第一次定时任务）。
const DAILY_SENT_KEY = 'meta:daily_report_sent';
const DAILY_TICK_KEY = 'daily-report-tick';
const DAILY_HOUR_CST = 22;   // 北京 22 点之后发当天小结

/** 北京今天 0 点的毫秒时间戳 */
function cstDayStart(now = Date.now()) {
  const bj = new Date(now + 8 * 3600 * 1000);
  return Date.UTC(bj.getUTCFullYear(), bj.getUTCMonth(), bj.getUTCDate()) - 8 * 3600 * 1000;
}

async function dailyReportText(env, now = Date.now()) {
  const start = cstDayStart(now);
  // 处置：从档案里数（档案按人存一份，天然去重）。一天扫一次，不新增计数器
  let cases = [];
  try {
    const out = await env.STATS.list({ prefix: CASE_PREFIX, limit: 1000 });
    for (const key of ((out && out.keys) || [])) {
      const raw = await env.STATS.get(String(key.name || ''));
      if (!raw) continue;
      try {
        const rec = JSON.parse(raw);
        if (rec && Number(rec.at) >= start) cases.push(rec);
      } catch { /* 坏档案跳过，别让一条脏数据带崩整篇 */ }
    }
  } catch { cases = []; }
  const of = (action) => cases.filter((rec) => String(rec.action || 'delete') === action).length;
  const del = of('delete');
  const kick = of('kick');
  const ban = of('ban');
  // 「进群就被挡」记在 meta:foreign_join_count，是滚动 24 小时的，文案按这个口径说
  let joinBan = 0;
  try { joinBan = Number(await env.STATS.get('meta:foreign_join_count')) || 0; } catch { joinBan = 0; }
  let members = 0;
  try {
    const gid = Number(await env.STATS.get('meta:group'));
    if (gid) {
      const res = await tgResult(env, 'getChatMemberCount', { chat_id: gid });
      if (res.ok && res.result) members = Number(res.result) || 0;
    }
  } catch { members = 0; }

  const day = dayKeyOf(now / 1000);   // 2027-01-01
  const md = `${Number(day.slice(5, 7))}月${Number(day.slice(8, 10))}日`;
  const sep = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const lines = [`📋 Coda小助理${md}拦截日报`, ''];
  if (!cases.length && !joinBan) {
    lines.push('今天群里很安静，一条广告都没有。');
  } else {
    // 只说数，不点名、不贴 id、不提审核流程、不提后台
    lines.push(`今天拦下 ${cases.length} 个发广告的号`);
    const parts = [];
    if (ban) parts.push(`封禁 ${ban} 个`);
    if (kick) parts.push(`移出群 ${kick} 个`);
    if (del) parts.push(`只删了消息 ${del} 个`);
    if (parts.length) lines.push(`· ${parts.join(' · ')}`);
    if (joinBan) lines.push(`· 另有 ${joinBan} 个名字本身就是广告或外语刷屏号，进群就被挡在门外（近 24 小时）`);
  }
  if (members) lines.push('', `群人数：${sep(members)}`);
  lines.push('', '被误伤了？私聊我发一句「申诉」，我核对当时的记录。');
  return lines.join('\n');
}

/** 22 点后发当天小结，一天只发一次；关掉用 DAILY_REPORT=0，改点用 DAILY_REPORT_HOUR */
async function maybeDailyReport(env, now = Date.now()) {
  if (String(env.DAILY_REPORT || '') === '0') return false;
  if (!env.STATS || !env.TG_BOT_TOKEN) return false;
  const bjHour = new Date(now + 8 * 3600 * 1000).getUTCHours();
  const hour = Number(env.DAILY_REPORT_HOUR || DAILY_HOUR_CST);
  if (bjHour < hour) return false;
  // 每分钟那条 cron 都会进来：先在边缘缓存上挡 5 分钟，别为了「今天发过没」反复读 KV
  if (await cached(DAILY_TICK_KEY)) return false;
  await remember(DAILY_TICK_KEY, 300);
  const day = dayKeyOf(now / 1000);
  let sentDay = '';
  try { sentDay = String((await env.STATS.get(DAILY_SENT_KEY)) || ''); } catch { sentDay = ''; }
  if (sentDay === day) return false;
  let gid = 0;
  try { gid = Number(await env.STATS.get('meta:group')) || 0; } catch { gid = 0; }
  if (!gid) return false;
  const text = await dailyReportText(env, now);
  const sent = await sendMessage(env, gid, text);
  // 发失败不写标记：下一个 5 分钟再试，宁可能重试也不要「标了但你没看到」
  if (sent) {
    try { await env.STATS.put(DAILY_SENT_KEY, day); } catch { /* 写不进去最多今天多来一条 */ }
  }
  return Boolean(sent);
}

// ==================== 管理增强结束 ====================

/** 「申诉 / 误封 / 我没发广告」这十来种说法都认；长段话当提问，不吸进申诉 */
function appealIntent(text) {
  const raw = String(text || '').trim().toLowerCase();
  if (!raw) return false;
  if (/^\/(申诉|appeal|误封|解封)(@\w+)?$/.test(raw)) return true;
  if (raw.length > 60) return false;
  return /申诉|误封|误判|冤枉|我没发广告|我没发过广告|解除封禁|放我回|解封我/.test(raw);
}

/** 初筛：只看记录，不装判案。三档 + 一句为什么 */
function appealTone(rec) {
  const why = String((rec && rec.reason) || '');
  if (/外语昵称|外语正文|语种|昵称是外语/.test(why)) {
    return { tone: 'high', note: '判的是语种或昵称，而真人用外文昵称很常见，这一类最容易误伤' };
  }
  if (/黑名单|被群主标记/.test(why)) {
    return { tone: 'low', note: '这个号是你之前亲手拉黑的，除非那一次拉错人，否则不算误封' };
  }
  if (/同款广告|邀请链接|博彩|币圈|兑换|收益|带单|拉人|拉私聊|随机串/.test(why)) {
    return { tone: 'low', note: '命中的是硬特征（链接、拉人、兑换这类），这类规则很少冤枉人' };
  }
  if (/模型|疑似/.test(why)) {
    return { tone: 'mid', note: '这条是模型判的，模型会看走眼' };
  }
  return { tone: 'mid', note: '这类规则我没法只凭记录判死，得你看一眼原文' };
}

const APPEAL_TONE_TEXT = {
  high: '看起来更像误封',
  mid: '我拿不准，得你定',
  low: '看着判得没错',
};

function appealActionText(action) {
  if (action === 'ban') return '封号';
  if (action === 'kick') return '移出群';
  return '删消息';
}

/**
 * 私聊申诉入口。命中申诉意图返回 true（这条私聊我接了），否则 false 让原链路继续。
 * 关键：不主动编结论。三档初筛都写了依据，卡片上明说「只是初筛，不是结论」。
 */
async function handleAppeal(env, chatId, message) {
  const from = message.from || {};
  const uid = String(from.id || '');
  if (!uid) return false;
  const text = String(message.text || '').trim();
  if (!appealIntent(text)) return false;

  const rec = await spamCaseRead(env, uid);

  // 冷却走 KV 而不是 caches.default：caches.default 按机房各存一份，
  // 他换个出口 IP 落到别的机房，6 小时冷却就白设了，重点是你会被同一件事刷两遍。
  const coolKey = `appeal-cool:${uid}`;
  let cooled = false;
  try { cooled = Boolean(await env.STATS.get(coolKey)); } catch { cooled = false; }
  if (cooled) {
    await sendMessage(env, chatId, '这条申诉我刚收到了，正在处理（或已经挂给群主了），不用再发一遍。');
    return true;
  }

  const timesKey = `appeal-times:${uid}`;
  let times = 0;
  try { times = Number(await env.STATS.get(timesKey)) || 0; } catch { times = 0; }

  const who = from.username ? `@${from.username}` : (from.first_name || '某人');

  // 第 4 次起：挂进你的待办（并进那张一直不换的卡），只挂一次，别让他反复刷、也别反复震你
  if (times >= APPEAL_MAX) {
    const escKey = `appeal-escalated:${uid}`;
    let escalated = false;
    try { escalated = Boolean(await env.STATS.get(escKey)); } catch { escalated = false; }
    if (!escalated) {
      try { await env.STATS.put(escKey, '1', { expirationTtl: APPEAL_ESCALATE_TTL }); } catch { /* 写不进去也不拦他这一句 */ }
      await sendMessage(env, chatId, [
        `你已经申诉过 ${times} 次，前几次我都处理过了。`,
        '',
        '这次我单独挂到群主那儿，他会再看一遍。挂上之后不用再发第 5 次。',
      ].join('\n'));
      await appealLogSave(env, uid, {
        name: who,
        reason: rec ? (rec.reason || '广告特征') : '档案已过期',
        action: rec ? rec.action : '',
        quote: rec && rec.quote ? String(rec.quote).slice(0, 200) : '',
        state: 'pending',
        escalated: true,
      });
      await appealPing(env);
      return true;
    }
    await sendMessage(env, chatId, '这次申诉已经挂在群主那儿了，不用再发——他看完会私聊你。');
    return true;
  }

  try { await env.STATS.put(coolKey, '1', { expirationTtl: APPEAL_COOL }); } catch { /* 写不进去最多再收一条 */ }

  if (!rec) {
    await sendMessage(env, chatId, [
      '我这边没有你的处置记录。',
      '',
      '可能是没被处理过、记录超过 30 天已经清掉了，或者你是批量清理那一批（一次几十个，我不会逐个留档）。',
      '要是你已经放回来了，这条不用再发；要是确实还进不来，把当时的提示截图发给群主，或者让他把你的数字 id 发我一句 /unban。',
    ].join('\n'));
    return true;
  }

  const tone = appealTone(rec);
  const when = new Date(rec.at + 8 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');
  const actionText = appealActionText(rec.action);
  const why = rec.reason || '广告特征';
  const strikeText = rec.limit && rec.count ? `（累计第 ${rec.count}/${rec.limit} 次）` : '';

  try { await env.STATS.put(timesKey, String(times + 1), { expirationTtl: APPEAL_TIMES_TTL }); } catch {}

  // ── 一档：拿准是误封 —— 不等群主，我直接放他回来 ─────────────────
  // 走到这里的只有「按语种/昵称判」这一类：真人用外文昵称太常见，
  // 他既然主动申诉过来，基本就是被昵称带走的本人。放回是五件事一套（appealUnban）。
  if (tone.tone === 'high') {
    const res = await appealUnban(env, uid, rec);
    await sendMessage(env, chatId, res.ok
      ? [
        '✅ 我这边判下来了：这一类是按语种/昵称判的，最容易误伤真人，已经把你放回来了。',
        '',
        `时间：${when}（东八区）`,
        `当时判定：${why}`,
        rec.quote ? `原文：${rec.quote.slice(0, 80)}` : null,
        '',
        res.link
          ? `这是给你一个人的入群链接（只能进 1 个人，7 天内有效）：\n${res.link}`
          : '入群链接我没能生成（我在群里可能没有「邀请用户」权限），让群主在群设置里发你一条。',
        '',
        '进来正常说话就行：违规次数已清零，另外 7 天内不会再拿昵称判你（正文是外语照旧删）。',
      ].filter((x) => x !== null && x !== undefined).join('\n')
      : [
        `我这边判下来是误封，但解封没成功：${res.error}`,
        '把这句话截图发给群主，让他手动解。',
      ].join('\n'));
    // 记进申诉记录（留个痕），但不进「等你定」——已经办完了
    await appealLogSave(env, uid, {
      name: who,
      reason: why,
      action: rec.action,
      quote: rec.quote ? String(rec.quote).slice(0, 200) : '',
      state: res.ok ? 'auto-ok' : 'pending',
      tone: 'high',
      auto: true,
    });
    if (!res.ok) await appealPing(env);   // 只有「判了误封却没解开」才值得喊你
    return true;
  }

  // ── 二档：看着判得没错 —— 第一次直接回绝，不占你的待办 ─────────────
  // 这一档是硬特征（链接、拉人、兑换、黑名单）。他自己知道发了什么，
  // 真觉得冤会再来；第二次就进你的待办（见下面），既不吵你，也不把真冤的堵死。
  if (tone.tone === 'low' && times === 0) {
    await sendMessage(env, chatId, [
      '📮 收到，我把当初的情况理清了：',
      '',
      `时间：${when}（东八区）`,
      `当时判定：${why}`,
      `处置：${actionText}${strikeText}`,
      rec.quote ? `原文：${rec.quote.slice(0, 80)}` : null,
      '',
      '我这边看，当初那一条判得不算冤：这类规则看的是链接、拉人、兑换这些硬特征。',
      '要是确实不是你发的（号被盗、手机借人了），再发一句「申诉」并说明情况，我这次会直接交群主。',
    ].filter((x) => x !== null && x !== undefined).join('\n'));
    await appealLogSave(env, uid, {
      name: who,
      reason: why,
      action: rec.action,
      quote: rec.quote ? String(rec.quote).slice(0, 200) : '',
      state: 'auto-no',
      tone: 'low',
      auto: true,
    });
    return true;
  }

  // ── 三档：我拿不准（含「判得没错但他说不是本人」）—— 进你的待办 ─────
  await sendMessage(env, chatId, [
    '📮 收到，我把当初的情况理清了：',
    '',
    `时间：${when}（东八区）`,
    `当时判定：${why}`,
    `处置：${actionText}${strikeText}`,
    rec.quote ? `原文：${rec.quote.slice(0, 80)}` : null,
    '',
    tone.tone === 'low'
      ? '你说这种情况，我判不了，已经把原文和记录交给群主了，他看一眼就能定。'
      : '我这边判不准，已经把原文和记录交给群主了，他看一眼就能定。',
  ].filter((x) => x !== null && x !== undefined).join('\n'));

  await appealLogSave(env, uid, {
    name: who,
    reason: why,
    action: rec.action,
    quote: rec.quote ? String(rec.quote).slice(0, 200) : '',
    state: 'pending',
    tone: tone.tone,
  });
  // 不再一条一条推卡：全并到同一张「申诉待办」卡里，只有条数在变
  await appealPing(env, text, tone);
  return true;
}
/**
 * 给他一扇门：一次性入群链接（只能进 1 个人、7 天有效）。
 * 解封只是「不拦他」，他手上未必还有能用的邀请链接 —— 不给门，等于放回来了还进不来。
 * 一人一条，也不会被进群洪水当成「同一波人攥着同一条链接涌进来」。
 */
async function appealInviteLink(env, chatId, uid) {
  if (!chatId) return '';
  const res = await tgResult(env, 'createChatInviteLink', {
    chat_id: Number(chatId),
    name: `申诉放回 ${uid}`.slice(0, 32),
    expire_date: Math.floor(Date.now() / 1000) + 7 * 24 * 3600,
    member_limit: 1,
  });
  const link = res.ok && res.result && res.result.invite_link ? String(res.result.invite_link) : '';
  if (!link) console.error('申诉放回：生成入群链接失败', res.error || '无返回');
  return link;
}

/**
 * 确认误封：解封 + 撤黑名单 + 次数清零 + 7 天名字豁免 + 一条一次性入群链接。
 * 五件事是一套：少任何一件都会变成「说放回来了，但他还是进不来 / 一进来又被封」。
 */
async function appealUnban(env, uid, rec = null) {
  const groupId = (rec && rec.chat) || (await env.STATS.get('meta:group'));
  if (!groupId) return { ok: false, error: '还不知道是哪个群' };
  const res = await tgResult(env, 'unbanChatMember', {
    chat_id: Number(groupId), user_id: Number(uid), only_if_banned: true,
  });
  if (!res.ok) return res;
  // 先收权限再放人：不清限制的话他一进来就是「全部允许」，比群友多权
  await unrestrictMember(env, groupId, uid);
  await spamRemoveBlock(env, uid);   // 平反就要把标记一起撤，否则他进群立刻又被封
  await spamPassSet(env, uid);
  await spamClearStrike(env, Number(groupId), String(uid));
  try { await env.STATS.delete(`${CASE_PREFIX}${uid}`); } catch { /* 删不掉也不影响解封 */ }
  const link = await appealInviteLink(env, groupId, uid);
  return { ok: true, link };
}

// ---------------- 拿差不多的内容连着刷屏 ----------------
// 判的是「同一个人、短时间、几乎一样的内容连着发」，不是「重复说了句话」：
// 窗口 90 秒、要凑到 3 条同款才算。处置按群主要的口径：先删掉这几条并警告，
// 警告累计到第 3 次直接封（不是踢出去让他再进来）。
// 窗口记忆放模块内存（isolate 内），只有真命中才写 KV 记警告次数 —— 每条消息都写 KV 会把写额度打爆。
const FLOOD_REPEAT_WINDOW_MS = 90 * 1000;
const FLOOD_REPEAT_MIN = 3;              // 窗口里同款凑到几条就判刷屏
const FLOOD_REPEAT_MAX_LEN = 400;        // 更长的重复不判（更像转发/引用/贴歌词）
const FLOOD_REPEAT_BAN_AT = 3;           // 第几次警告直接封
const FLOOD_REPEAT_WARN_TTL = 1800;      // 半小时没再刷就从头数
const floodRepeatMem = new Map();

/** 把一条消息压成「像不像同一条」的签名：去空白、去 ASCII 与中文标点、统一小写、取前 60 字 */
function floodRepeatSig(text) {
  const norm = String(text || '')
    .replace(/https?:\/\/\S+/gi, ' url ')
    .replace(/[\s\u200b\u200c\u200d\ufeff]+/g, '')
    .replace(/[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/g, '')
    .replace(/[。，、；：？！…—～·「」『』【】《》（）“”‘’]/g, '')
    .toLowerCase();
  // 只剩标点表情（「。」「😂😂😂」这种）不参与判定：真人聊天就爱连发这些，不能当刷屏
  if (norm.length < 2) return '';
  if (!/[\p{L}\p{N}]/u.test(norm)) return '';
  return norm.slice(0, 60);
}

/** 记一条，返回「这次凑够同款了」的清单；没凑够返回 null */
// 机器人自己的指令词：连着发三次「菜单」只是卡没出来、想再要一张，不是刷屏。
// 2026-12-31 @Zmay19ta 连发「菜单」被当成同款刷屏删了并警告 —— 这种误伤比漏判更伤群友。
const FLOOD_BARE_CMD = ['菜单', '帮助', '面板', '小助手', '小助理', '喂饭', '插件源', '装法', '投稿', '设置', '规则', '验证', 'verify'];

/** 整条消息就是一个指令（「菜单」「/menu」「菜单@机器人」「@机器人 菜单」）→ 不算刷屏 */
function floodIsBareCommand(text) {
  const bare = spamFlatten(String(text || ''))
    .replace(new RegExp(`@${BOT_USERNAME}`, 'ig'), '')
    .replace(/^@\S+\s*/, '')
    .replace(/[\s,，.。!！?？~～、:：;；]+$/g, '')
    .trim();
  if (!bare || bare.length > 12) return false;
  if (/^\/[a-z]{2,12}$/i.test(bare)) return true;   // /start、/menu、/ban 这类
  if (/^\/[^\s]{1,10}$/.test(bare)) return true;    // /命令 这类中文 slash 命令
  return FLOOD_BARE_CMD.includes(bare);
}

function floodRepeatMark(chatId, uid, message, text) {
  // 指令不算刷屏：他在要菜单，不是在打广告
  if (floodIsBareCommand(text)) return null;
  const sig = floodRepeatSig(text);
  if (!sig || String(text).length > FLOOD_REPEAT_MAX_LEN) return null;
  const key = `${chatId}:${uid}`;
  const now = Date.now();
  if (floodRepeatMem.size > 400) {
    for (const [k, v] of floodRepeatMem) {
      if (!v || !v.length || now - v[v.length - 1].at > FLOOD_REPEAT_WINDOW_MS) floodRepeatMem.delete(k);
    }
  }
  const list = (floodRepeatMem.get(key) || []).filter((x) => now - x.at <= FLOOD_REPEAT_WINDOW_MS);
  const same = list.filter((x) => x.sig === sig);
  list.push({ sig, at: now, msgId: Number(message.message_id) || 0 });
  floodRepeatMem.set(key, list.slice(-10));
  if (same.length + 1 < FLOOD_REPEAT_MIN) return null;
  return { count: same.length + 1, ids: same.map((x) => x.msgId).filter(Boolean) };
}

async function floodRepeatPunish(env, chat, message, from, text) {
  const hit = floodRepeatMark(chat.id, from.id, message, text);
  if (!hit) return false;
  const chatId = chat.id;
  const key = `flood-warn:${chatId}:${from.id}`;
  let round = 1;
  try {
    round = (Number(await env.STATS.get(key)) || 0) + 1;
    await env.STATS.put(key, String(round), { expirationTtl: FLOOD_REPEAT_WARN_TTL });
  } catch {
    round = 1;   // 记账失败就按第一次说：绝不能因为记不上数就把人封了
  }
  const banNow = round >= FLOOD_REPEAT_BAN_AT;
  // 先删这一条，再删刚那几条一样的；删完人在群里还能收到说明
  const ok = await deleteMessage(env, chatId, message.message_id);
  if (!ok) await spamNoteNoPerm(env);
  for (const id of hit.ids) { await deleteMessage(env, chatId, id); }
  const wins = Math.round(FLOOD_REPEAT_WINDOW_MS / 1000);
  const plan = {
    kind: 'flood',
    reason: `短时间连发相同内容（${wins} 秒内 ${hit.count} 条）`,
    action: banNow ? 'ban' : 'delete',
    appealable: true,
    count: round,
    limit: FLOOD_REPEAT_BAN_AT,
    title: `🔇 我是 Coda 小助理，你 ${wins} 秒内连着发了 ${hit.count} 条几乎一样的内容。`,
    tail: banNow
      ? '处理：这几条一起删了，号也封掉。觉得是误封，私聊我发一句「申诉」，我先把原委理清再交给群主定。'
      : `处理：这几条删掉。这是第 ${round}/${FLOOD_REPEAT_BAN_AT} 次警告，再连着刷一次就直接封号；觉得是误封，私聊我发一句「申诉」。`,
  };
  const told = await spamTellTarget(env, chat, from, plan, text);
  const banned = banNow ? Boolean(await spamBanNow(env, chat, message)) : false;
  if (banned) { try { await env.STATS.delete(key); } catch { /* 清不掉也没关系 */ } }
  await spamNotifyAdmin(env, chat, message, {
    header: banNow ? '🚫 连发同款刷屏，按第 3 次警告直接封' : '🧹 连发同款刷屏：删了并警告',
    reason: plan.reason,
    strike: {
      count: round, limit: FLOOD_REPEAT_BAN_AT, kicked: false, banned,
      note: banned
        ? `刷屏：第 ${round}/${FLOOD_REPEAT_BAN_AT} 次警告 —— 已删这几条并封号`
        : `刷屏：第 ${round}/${FLOOD_REPEAT_BAN_AT} 次警告 —— 已删这几条并告诉他下次封`,
    },
    told,
  }, ok);
  return true;
}

/**
 * 群消息兜底判断。返回 true 表示「这事我接了，别再往下走问答」。
 * 注意调用位置：必须排在命令/投稿/二改识别之后，否则会把正经消息抢走。
 */
// 群友发给他家机器人的命令：/start@SmartVerifyBot、/verify@xxxBot —— 对本群没有任何用处，
// 一条都不留（2027-01-01 群里一屏全是这种，看着像垃圾）。
// 只认「整条就是一个 slash 命令、并且 @ 的是别人」这一种形态：发给自己的命令、中文命令、
// 夹了别的字的话都不碰。想留手就设环境变量 DROP_FOREIGN_CMD=0。
const FOREIGN_CMD_RE = /^\/([A-Za-z][A-Za-z0-9_]{0,31})@([A-Za-z0-9_]{4,32})$/;

async function dropForeignBotCommand(message, env) {
  const chat = message.chat || {};
  if (!chat.id || chat.type === 'private' || chat.type === 'channel') return false;
  const from = message.from || {};
  if (!from.id || from.is_bot) return false;
  if (String(env.DROP_FOREIGN_CMD || '') === '0') return false;
  const hit = FOREIGN_CMD_RE.exec(String(message.text || '').trim());
  if (!hit) return false;
  if (hit[2].toLowerCase() === BOT_USERNAME.toLowerCase()) return false;   // 发给自己的不动
  const ok = await deleteMessage(env, chat.id, message.message_id);
  if (!ok) await spamNoteNoPerm(env);
  return true;   // 删不掉也接管，别让它再往下走问答
}

async function guardGroupSpam(message, env) {
  const chat = message.chat || {};
  if (!chat.id || chat.type === 'private') return false;
  // 频道帖（channel_post）一律不管：它没有 from，以前是「恰好被 !from.id 豁免」躲过去，
  // 但每条都要先读一次黑名单 KV 才走到那一步。这里直接挡在门口。
  if (chat.type === 'channel') return false;
  if (!env.TG_BOT_TOKEN) return false;
  // 带文件的走投稿收件，这里一个都不碰
  if (message.document || message.video || message.audio || message.voice || message.animation) return false;
  const from = message.from || {};
  // 黑名单优先：已经被人手动拉黑的号，改个昵称蹭作者名也没用
  const blocked = (await spamBlockList(env)).includes(String(from.id));
  if (!blocked) {
    // 白名单：二改作者（id 名单 + 昵称兜底）、群主与管理员、匿名管理员、主人自己
    if (await spamExemptAuthor(env, message)) return false;
    if (await spamExemptId(env, chat.id, from.id)) return false;
    if (await spamOff(env)) return false;
  }

  const text = spamText(message);
  if (!text) return false;

  if (blocked) {
    // 先算清这一条会怎么处理，删完立刻告诉他，再踢/封 —— 人还在群里才递得到
    const plan = await spamPlanStrike(env, chat.id, from.id);
    const ok = await deleteMessage(env, chat.id, message.message_id);
    if (!ok) await spamNoteNoPerm(env);
    const told = ok
      ? await spamTellTarget(env, chat, from, { ...plan, reason: '这个号之前被群主标记过' }, text)
      : false;
    const strike = ok ? await spamStrike(env, chat, message) : null;
    const verdict = { reason: '黑名单', strike, told };
    await spamNotifyAdmin(env, chat, message, verdict, ok);
    return true;
  }

  // 只认「像外语」这回事，不数次数；普通消息（含汉字、或只有日韩文）不进这条
  const foreignText = !HAS_HAN.test(text)
    && (FOREIGN_SCRIPT.test(text) || VIET_SCRIPT.test(text) || (!HAS_JA_KO.test(text) && LATIN_SOLICIT.test(text)));
  const rule = spamRules(text, await spamNewbie(from.id), spamNameHit(from), foreignText);
  // 同一条广告换个号重发：7 天内删过的文案，再见到就直接删，不再走规则和模型
  const seenKey = `spam-seen:${spamHash(text)}`;
  let hitRule = rule;
  // 你临时加的关键词（/rule add）：内置规则没命中才看它，绝不覆盖内置判定
  if (!hitRule) hitRule = spamCustomHit(await spamCustomRules(env), text);
  if (!hitRule && (await recall(seenKey))) hitRule = { level: 'hard', reason: '同款广告（删过的文案又出现）' };
  if (!hitRule) {
    // 规则没命中：再看这一个人是不是在拿差不多的内容连着刷屏（先删+警告，第 3 次封）
    if (await floodRepeatPunish(env, chat, message, from, text)) return true;
    return false;
  }

  if (hitRule.level === 'hard') {
    const banNow = Boolean(hitRule.banNow) && spamKickLimit(env) > 0;
    const plan = await spamPlanStrike(env, chat.id, from.id, { banNow, escalate: Boolean(hitRule.escalate) });
    const ok = await deleteMessage(env, chat.id, message.message_id);
    if (!ok) await spamNoteNoPerm(env);
    const told = ok ? await spamTellTarget(env, chat, from, { ...plan, reason: hitRule.reason }, text) : false;
    const strike = ok
      ? (banNow
        ? await spamBanNow(env, chat, message)
        : await spamStrike(env, chat, message, Boolean(hitRule.escalate)))
      : null;
    const verdict = { reason: hitRule.reason, strike, told };
    if (ok) await remember(seenKey, 604800); // 7 天内同文案再来直接删
    await spamNotifyAdmin(env, chat, message, verdict, ok);
    return true;
  }

  // 弱特征：先问模型。模型说正常就彻底不动，拿不准才交给管理员
  const verdict = await spamJudge(env, text);
  if (verdict.verdict === false) return false;
  if (verdict.verdict === true) {
    // 这一条是「规则只是弱信号、模型也说是广告」——模型会看走眼，给他留一条申诉的路
    const plan = await spamPlanStrike(env, chat.id, from.id, { appealable: true });
    const ok = await deleteMessage(env, chat.id, message.message_id);
    if (!ok) await spamNoteNoPerm(env);
    const told = ok ? await spamTellTarget(env, chat, from, { ...plan, reason: hitRule.reason }, text) : false;
    const strike = ok ? await spamStrike(env, chat, message) : null;
    const judged = { reason: hitRule.reason, ai: true, strike, told };
    await spamNotifyAdmin(env, chat, message, judged, ok);
    return true;
  }
  // 模型挂了、或者拿不准：还是要告诉主人一声，但同一条文案只打扰一次（6 小时），
  // 而且一小时最多 5 张卡 —— 模型抖动的时候弱信号会把私聊刷成一堵墙。
  const softKey = `spam-soft-notice:${spamHash(text)}`;
  const hourKey = `spam-soft-hour:${Math.floor(Date.now() / 3600000)}`;
  const hourUsed = Number((await recall(hourKey)) || 0);
  if (!(await cached(softKey)) && hourUsed < 5) {
    await remember(softKey, 6 * 3600);
    await rememberValue(hourKey, String(hourUsed + 1), 3600);
    await spamNotifyAdmin(env, chat, message, { reason: rule.reason }, false);
  }
  return true;
}

/**
 * 把公开面板（以及引它的那条 @ 消息）记进待删名单：cron 每分钟扫一次，到点一起撤。
 * 一条消息一个 key，不做「整数组读出来改完写回去」——KV 最终一致，cron 读到旧快照会把刚写进来的新记录写没。
 */
async function enqueuePanelDeletion(env, chatId, msgIds, ttlMs = PANEL_TTL) {
  const ids = (Array.isArray(msgIds) ? msgIds : [msgIds]).map(Number).filter((n) => n > 0);
  if (!ids.length) return;
  const expire = Date.now() + (Number(ttlMs) > 0 ? Number(ttlMs) : PANEL_TTL);
  // 同一批的一次写进同一个 key（id 用逗号串），一次加拍就够，不必一条消息一次写
  const unique = [...new Set(ids)];
  await env.STATS
    .put(`${PANEL_KEY_PREFIX}${expire}:${chatId}:${unique.join(',')}`, '1', { expirationTtl: 7200 })
    .catch((error) => console.error('记录待删消息失败', unique.join(','), error && error.message));
  // 留个「最早几点该干活」的标记：cron 每分钟只读这一条，没活儿就不 list（list 额度一天只有 1000）
  try {
    const prev = Number(await env.STATS.get(PANEL_DUE_KEY)) || 0;
    if (!prev || expire < prev) await env.STATS.put(PANEL_DUE_KEY, String(expire), { expirationTtl: 7200 });
  } catch (error) {
    console.error('记录面板到期时间失败', error && error.message);
  }
}

/**
 * cron 每分钟跑一次：先看到期标记，没活儿直接返回（不 list，省额度）；
 * 到点了才按前缀扫一遍，把面板和那条 @ 一起删掉。只逐个 DELETE，不读改同一个键。
 * 删不掉（早被别人删了 / 超过 48 小时）也照样清 key，不反复试。
 */
async function purgePanelQueue(env) {
  const now = Date.now();
  let due = 0;
  try {
    due = Number(await env.STATS.get(PANEL_DUE_KEY)) || 0;
  } catch {
    return;
  }
  if (!due || due > now) return;

  let cursor = null;
  let nextDue = 0;
  for (let guard = 0; guard < 5; guard += 1) {
    let page;
    try {
      page = await env.STATS.list({ prefix: PANEL_KEY_PREFIX, cursor: cursor || undefined });
    } catch (error) {
      console.error('扫待删面板失败', error && error.message);
      return;
    }
    const keys = (page && page.keys) || [];
    for (const key of keys) {
      const name = String((key && key.name) || '');
      const parts = name.slice(PANEL_KEY_PREFIX.length).split(':');
      const expire = Number(parts[0]) || 0;
      const chatId = parts[1] || '';
      const msgIds = String(parts[2] || '').split(',').filter(Boolean);
      if (!chatId || !msgIds.length) { await env.STATS.delete(name).catch(() => {}); continue; }
      if (expire > now) { if (!nextDue || expire < nextDue) nextDue = expire; continue; }
      for (const msgId of msgIds) await deleteMessage(env, chatId, msgId);
      await env.STATS.delete(name).catch(() => {});
    }
    if (!page || page.list_complete || !page.cursor) break;
    cursor = page.cursor;
  }

  // 还有没到点的，把标记挪到最早那一条；全清完了就把标记撤掉，明天也不用为此 list
  try {
    if (nextDue) await env.STATS.put(PANEL_DUE_KEY, String(nextDue), { expirationTtl: 7200 });
    else await env.STATS.delete(PANEL_DUE_KEY);
  } catch { /* 下分钟再来 */ }
}

/**
 * 群里有人 @ 机器人、但没带任何具体命令：公开摆一张面板。
 * 目的是让不会触发的人也能看见入口；点按钮后的回复依旧只有本人可见（ephemeral）。
 * 两个闸：全群每分钟最多一张、同一个人十分钟一次。
 */
// ---------------- 群友互动：夸一句 / 怼一句 ----------------
// 夸/怼一句话生成后留 1 分钟就撤（他和机器人这两条都撤），群里不积玩梗记录
const AI_LINE_TTL_MS = 60 * 1000;
// 用法：回复某人的消息发「夸他」/「怼他」，@机器人在不在都行（整条消息只有这几个字才算）；
// 发「夸我」「怼我」则是夸/怼自己。
// 只在群里、只认回复对象，生成一句就公开回复给他，永久留在群里（不进待删队列）。
// 刷屏护栏：全群 60 秒一条、同一人 10 分钟一次、单对象每天 3 次、单人每天 10 次、全群每天 80 条、凌晨 1–7 点不出声。
const PRAISE_WORDS = ['夸他', '夸她', '夸一下', '夸一夸', '夸夸', '夸夸他', '夸夸她'];
const ROAST_WORDS = ['怼他', '怼她', '怼一下', '怼一怼', '怼怼', '怼怼他', '怼怼她'];
const AI_LINE_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
// 防刷屏：整体节奏、单对象、单人、每天总量，四道闸全走缓存不耗 KV 额度
const AI_LINE_GAP_ALL = 60;          // 全群 60 秒最多一条
const AI_LINE_GAP_TARGET = 10 * 60;  // 同一个人 10 分钟内只被夸/怼一次
const AI_LINE_GAP_FROM = 2 * 60;     // 同一个人 2 分钟内只能点一次
const AI_LINE_DAY_TARGET = 3;        // 同一个人一天最多被点名 3 次
const AI_LINE_DAY_FROM = 10;         // 同一个人一天最多点 10 次
const AI_LINE_DAY_TOTAL = 80;        // 全群一天最多 80 条
const AI_LINE_QUIET = null;          // 静默期已按你的要求关掉；要恢复改成 [1, 7] 即可（北京时间 1:00–7:00 不出声）
const AI_LINE_STATE_KEY = 'meta:ailine';   // 计数放 KV 单键：Cache 每个机房各存一份，跨机房挡不住
// 白名单：自己人调试、演示时不受任何闸门限制，也不写进今天的用量
const AI_LINE_WHITELIST = [
  '6510569958',   // 锅小洋（你自己）
  '7927277791',   // 糖纸 包不住的甜（原版作者）
  '1504822441',   // 7obu
  '8326740430',   // ℛℴ𝒷𝓈ℴ𝓃
  '8839627849',   // Jiu Meizi
  '581826304',    // zhay
];
// 兜底与过滤：模型偶尔会跑偏，这里最后拦一道
const AI_LINE_BLOCK = ['傻', '蠢', '死', '滚', '妈的', '他妈', '神经', '废物', '丑', '胖', '穷', '贱', '垃圾', '狗'];

/** 只认「夸他 / 怼他 / 夸我 / 怼我」这种两三个字，避免把长句当指令 */
function aiLineAsk(text) {
  const value = String(text || '')
    .replace(new RegExp(`@${BOT_USERNAME}`, 'ig'), ' ')
    .replace(/[，。！？、,.!?~～\s]+/g, '')
    .trim();
  if (!value || value.length > 5) return null;
  if (PRAISE_WORDS.includes(value)) return { kind: 'praise', self: false };
  if (ROAST_WORDS.includes(value)) return { kind: 'roast', self: false };
  if (value === '夸我') return { kind: 'praise', self: true };
  if (value === '怼我') return { kind: 'roast', self: true };
  return null;
}

function beijingClock() {
  const now = new Date(Date.now() + 8 * 60 * 60 * 1000);
  return { hour: now.getUTCHours(), day: now.toISOString().slice(0, 10) };
}

/** 夸/怼的计数全放一条 KV 里：跨机房一致，一条消息只花 1 读 + 1 写 */
async function readAiLineState(env) {
  const clock = beijingClock();
  const blank = { day: clock.day, total: 0, all: 0, t: {}, f: {} };
  try {
    const raw = await env.STATS.get(AI_LINE_STATE_KEY);
    if (!raw) return blank;
    const data = JSON.parse(raw) || {};
    if (data.day !== clock.day) return blank;
    return {
      day: clock.day,
      total: Number(data.total) || 0,
      all: Number(data.all) || 0,
      t: data.t && typeof data.t === 'object' ? data.t : {},
      f: data.f && typeof data.f === 'object' ? data.f : {},
    };
  } catch {
    return blank;
  }
}

async function saveAiLineState(env, state) {
  const now = Date.now();
  const keep = 24 * 60 * 60 * 1000;
  for (const bucket of ['t', 'f']) {
    for (const [uid, rec] of Object.entries(state[bucket] || {})) {
      if (!rec || !rec.at || now - rec.at > keep) delete state[bucket][uid];
    }
  }
  try {
    await env.STATS.put(AI_LINE_STATE_KEY, JSON.stringify(state), { expirationTtl: 2 * 24 * 60 * 60 });
  } catch (error) {
    console.error('记录夸/怼计数失败', error && error.message);
  }
}

function aiLineName(user) {
  const u = user || {};
  const full = [u.first_name, u.last_name].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  return (full || u.username || '这位群友').slice(0, 20);
}

/** 被回复的那句话：去链接、去 @、压成一行，最多 80 字，防止把奇怪内容喂给模型 */
function aiLineSnippet(message) {
  const raw = String((message && (message.text || message.caption)) || '');
  const clean = raw
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(new RegExp(`@[A-Za-z0-9_]+`, 'g'), ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.slice(0, 80);
}

async function aiLineGenerate(env, kind, name, snippet) {
  const praise = kind === 'praise';
  const system = praise
    ? '你是中文群里的一位老群友，负责用一句话夸人。只输出一句话，18 到 40 个字；口语、真诚、不肉麻；不用 emoji，不加引号，不做解释；不评价对方的外貌、身材、年龄、身份、地域；不复述对方原话。'
    : '你是中文群里的一位老群友，负责用一句话损人。只输出一句话，12 到 35 个字；像熟人之间开玩笑的毒舌，好笑、有梗、不刻薄；不用 emoji，不加引号，不做解释；严禁攻击外貌、身材、年龄、家人、地域、职业、疾病；严禁脏话、侮辱和诅咒；不复述对方原话。';
  const situation = snippet ? `群友「${name}」刚在群里说：${snippet}` : `群友「${name}」刚在群里冒了个泡`;
  try {
    const res = await env.AI.run(AI_LINE_MODEL, {
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: `${situation}。${praise ? '夸他一句。' : '损他一句。'}` },
      ],
      max_tokens: 120,
      temperature: 0.9,
    });
    const line = String((res && (res.response || res.result)) || '')
      .replace(/[\r\n]+/g, ' ')
      .replace(/^["“”'「」『』]+|["“”'「」『』]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!line || line.length > 60) return '';
    if (AI_LINE_BLOCK.some((word) => line.includes(word))) return '';
    return line;
  } catch (error) {
    console.error('生成夸/怼失败', error && error.message);
    return '';
  }
}

/** 还要等多久：说得像人话 */
function aiLineWait(ms) {
  const total = Math.max(1, Math.ceil(ms / 1000));
  if (total < 60) return `${total} 秒`;
  return `${Math.ceil(total / 60)} 分钟`;
}

/** 被限制挡下时的那段话：说清原因、说清消息有没有撤掉 */
function aiLineBlockedText(reason, gone) {
  let tail = '这条只有你自己看得见。';
  if (gone === true) tail = '你刚发的那条我已经撤掉了，这条只有你自己看得见。';
  else if (gone === false) tail = '你刚发的那条我没能撤掉（可能太久或权限不够），这条只有你自己看得见。';
  return ['🧩 这句没发出去', '', reason, '', tail].join('\n');
}

/** 没回复任何人就想夸/怼：引导他先回复 */
function aiLineTargetHint(kind) {
  const say = kind === 'praise' ? '夸他' : '怼他';
  return `要${say}谁？先回复他那条消息，再 @我 发「${say}」。`;
}

/**
 * 被限制挡下时：只告诉他本人为什么、还差多久，并把他刚发的那句撤掉。
 * 撤不掉（超过 48 小时、权限问题）就照实说，不假装删了。
 */
async function aiLineBlocked(env, chat, message, from, reason, deleteIt = true) {
  const chatId = chat && chat.id;
  const uid = from && from.id;
  const mid = Number(message && message.message_id) || 0;
  if (!chatId || !uid) return true;
  // 同一个人 30 秒内只解释一次，反复刷的人不会收到一串重复说明
  const quietKey = `ailine-blocked:${uid}`;
  const already = await cached(quietKey);
  if (!already) await remember(quietKey, 30);
  // 他自己 @ 了机器人 = 明确在叫它，可以撤；只是随口说了两个字就不动人家的消息
  const gone = deleteIt ? (mid ? await deleteMessage(env, chatId, mid) : false) : null;
  if (already) return true;
  const text = aiLineBlockedText(reason, gone);
  // 群里那张 ephemeral 只有他本人看得见（message_id 恒为 0，要删得走 deleteEphemeralMessage），发出去就算完
  if (await sendEphemeral(env, chatId, uid, text)) return true;
  // 退回私聊的那条能删，就只留一分钟
  const dm = await sendMessage(env, String(uid), text, false, null, null);
  const holder = Number(dm) || 0;
  if (!holder) console.error('夸/怼被挡后没能通知本人', uid);
  if (holder) await enqueuePanelDeletion(env, String(uid), [holder], AI_LINE_TTL_MS);
  return true;
}

async function answerPraise(env, message) {
  const chat = message.chat || {};
  if (!chat || chat.type === 'private') return false;
  const raw = String(message.text || '');
  // 先做纯文本判断：群消息九成不是夸/怼，命中之前不读 KV、不占任何额度
  const ask = aiLineAsk(raw);
  if (!ask) return false;
  if (String(chat.id) !== String(await groupChatId(env))) return false;
  // 不 @ 也行：整条消息去掉标点后就正好是「怼他 / 夸他」那两个字才算，
  // 所以「这也太离谱了怼他吧」这种长句不会被当成指令，@ 只是让他自己更确定
  const explicit = new RegExp(`@${BOT_USERNAME}`, 'i').test(raw);
  const from = message.from || {};
  if (from.is_bot) return false;

  const boss = AI_LINE_WHITELIST.includes(String(from.id || ''));
  // 同一条消息被 Telegram 重投时不重复生成（白名单也走这一道，防手抖连点出两条）
  const mid = Number(message.message_id) || 0;
  if (mid) {
    if (await cached(`ailine:mid:${chat.id}:${mid}`)) return true;
    await remember(`ailine:mid:${chat.id}:${mid}`, 60);
  }

  // 粗闸：静默期（现已关闭，AI_LINE_QUIET 为 null 时整段跳过）。白名单本来就不受这道闸
  if (!boss && AI_LINE_QUIET) {
    const clock = beijingClock();
    if (clock.hour >= AI_LINE_QUIET[0] && clock.hour < AI_LINE_QUIET[1]) {
      return await aiLineBlocked(env, chat, message, from,
        `现在是 ${AI_LINE_QUIET[0]}:00–${AI_LINE_QUIET[1]}:00 的静默时段，这个点我不在群里接话。`);
    }
  }

  const replied = message.reply_to_message || null;
  const repliedFrom = (replied && replied.from) || {};
  let target = null;
  let anchor = Number(message.message_id) || 0;
  if (replied && !repliedFrom.is_bot) {
    target = repliedFrom;
    anchor = Number(replied.message_id) || anchor;
  } else if (ask.self) {
    target = from;
  }
  if (!target) {
    // 没 @我、也没回复谁：多半是群友之间随口说的，这句就当我没听见，
    // 也不往下走随口问（否则机器人会对「怼他」两个字回一段无关的话）
    if (!explicit) return true;
    const say = ask.kind === 'praise' ? '夸他' : '怼他';
    const hint = await sendMessage(env, chat.id, aiLineTargetHint(ask.kind), false, Number(message.message_id) || null);
    if (hint) await enqueuePanelDeletion(env, chat.id, [hint, Number(message.message_id)].filter(Boolean));
    return true;
  }

  // 闸门：全群节奏、单对象、单人、每天总量。白名单整段跳过，连计数都不写
  const targetId = target.id || 0;
  const fromId = from.id || 0;
  if (!boss) {
    const now = Date.now();
    const state = await readAiLineState(env);
    const targetKey = String(targetId);
    const fromKey = String(fromId);
    const targetRec = (targetId && state.t[targetKey]) || { at: 0, n: 0 };
    const fromRec = (fromId && state.f[fromKey]) || { at: 0, n: 0 };
    const sayWord = ask.kind === 'praise' ? '夸' : '怼';
    let blockReason = '';
    if (state.all && now - state.all < AI_LINE_GAP_ALL * 1000) {
      blockReason = `群里刚有人夸/怼过一句，全群一分钟只能一条，还要等 ${aiLineWait(AI_LINE_GAP_ALL * 1000 - (now - state.all))}。`;
    } else if (targetId && targetRec.at && now - targetRec.at < AI_LINE_GAP_TARGET * 1000) {
      blockReason = `${aiLineName(target)} 十分钟内已经被${sayWord}过一次了，还要等 ${aiLineWait(AI_LINE_GAP_TARGET * 1000 - (now - targetRec.at))}。`;
    } else if (fromId && fromRec.at && now - fromRec.at < AI_LINE_GAP_FROM * 1000) {
      blockReason = `你两分钟内已经点过一次了，还要等 ${aiLineWait(AI_LINE_GAP_FROM * 1000 - (now - fromRec.at))}。`;
    } else if (targetId && (Number(targetRec.n) || 0) >= AI_LINE_DAY_TARGET) {
      blockReason = `${aiLineName(target)} 今天已经被点名 ${AI_LINE_DAY_TARGET} 次了，明天再说吧。`;
    } else if (fromId && (Number(fromRec.n) || 0) >= AI_LINE_DAY_FROM) {
      blockReason = `你今天已经点了 ${AI_LINE_DAY_FROM} 次，到上限了，明天再来。`;
    } else if (state.total >= AI_LINE_DAY_TOTAL) {
      blockReason = `今天全群 ${AI_LINE_DAY_TOTAL} 条的额度用完了，明天零点恢复。`;
    }
    if (blockReason) return await aiLineBlocked(env, chat, message, from, blockReason, explicit);

    // 放行之后才记数，被挡掉的不占额度
    state.all = now;
    state.total += 1;
    if (targetId) state.t[targetKey] = { at: now, n: (Number(targetRec.n) || 0) + 1 };
    if (fromId) state.f[fromKey] = { at: now, n: (Number(fromRec.n) || 0) + 1 };
    await saveAiLineState(env, state);
  }

  const name = aiLineName(target);
  const line = await aiLineGenerate(env, ask.kind, name, aiLineSnippet(replied));
  const fallback = ask.kind === 'praise'
    ? `${name} 这句说得挺在点子上，群里就该多点这样的人。`
    : `${name} 这话我竟一时接不上，服了。`;
  const sent = await sendMessage(env, chat.id, line || fallback, false, anchor || null);
  // 夸/怼是玩梗，不留痕：机器人这句和他发的那条指令，一分钟后一起撤
  // （cron 每分钟扫一次，实际在 1–2 分钟内消失；超过 48 小时的消息 Telegram 不让删，会留一条失败日志）
  if (sent) {
    await enqueuePanelDeletion(env, chat.id, [sent, mid].filter(Boolean), AI_LINE_TTL_MS);
  }
  return true;
}

// @ 机器人的面板节流：只放内存，不进 KV、不查缓存（子请求也算消耗，能省就省）
const panelPubMemo = new Map();
function panelPubTake(uid) {
  const now = Date.now();
  if ((Number(panelPubMemo.get('all')) || 0) > now) return false;
  const key = String(uid || '');
  if (key && (Number(panelPubMemo.get(key)) || 0) > now) return false;
  panelPubMemo.set('all', now + 60 * 1000);
  if (key) panelPubMemo.set(key, now + 10 * 60 * 1000);
  if (panelPubMemo.size > 500) {
    for (const [k, v] of panelPubMemo) if (!(Number(v) > now)) panelPubMemo.delete(k);
  }
  return true;
}

async function publishPublicPanel(env, message) {
  const chat = message.chat || {};
  if (!chat || chat.type === 'private') return false;
  const raw = String(message.text || message.caption || '');
  // 纯字符串先判断：没 @ 就立刻走人，连群 id 都不问（每天几百条群消息都省在这一步）
  if (!new RegExp(`@${BOT_USERNAME}`, 'i').test(raw)) return false;
  if (String(chat.id) !== String(await groupChatId(env))) return false;
  const from = message.from || {};
  if (from.is_bot) return false;

  // 节流记在内存里：全群 60 秒一张、同一人 10 分钟一张。零 KV、零子请求；
  // 代价是 isolate 重启后可能多弹一张，而这张卡很快就消失，用这点风险换掉每次 @ 的 4 次缓存读写
  if (!panelPubTake(from.id)) return false;

  // 只发给他一个人看（ephemeral）：群里不出现半截对话，零 KV 写、零 cron 扫描。
  // 这种消息的 message_id 恒为 0，删它得用 deleteEphemeralMessage（普通 deleteMessage 会 400），
  // 但它本来就只对他可见、不占群里的位置，所以不排进待删队列；
  // 只把 ephemeral_message_id 记进边缘缓存，接下来点按钮就能在同一张卡上原地翻（见 ephCardKey）
  const shown = await sendEphemeral(env, chat.id, from.id, PUBLIC_PANEL_TEXT, PANEL_KEYBOARD);
  if (shown) {
    if (Number(shown) > 1) {
      ephMemoSet(ephCardKey(chat.id, from.id), Number(shown));
      await rememberValue(ephCardKey(chat.id, from.id), Number(shown), EPH_CARD_TTL);
    }
    return true;
  }

  // 万一这个群拿不到 ephemeral，退回公开面板，照旧一分钟连 @ 一起消失
  const msgId = await sendMessage(env, chat.id, PUBLIC_PANEL_TEXT_PUB, false, message.message_id || null, PANEL_KEYBOARD);
  if (!msgId) return false;
  const ask = Number(message.message_id) || 0;
  await enqueuePanelDeletion(env, chat.id, ask && ask !== Number(msgId) ? [msgId, ask] : [msgId]);
  return true;
}

/**
 * 群里「喂饭」：回复任意一条消息，发「喂饭」两个字 —— 公开摆一张菜单面板给全群看，
 * 面板和那条「喂饭」一起在 1 分钟后撤掉（走 cron 的待删队列，实际 1~2 分钟内消失）。
 * 跟 @ 我出面板的区别：那条只推给点的人自己看（ephemeral），这条是真公开的，
 * 适合在群里「把菜单喂给所有人」。
 */
async function handleFeedPanel(env, message) {
  const chat = message.chat || {};
  if (!chat || chat.type === 'private') return false;
  const raw = String(message.text || '').trim();
  if (!raw) return false;
  // 去掉 @机器人 和前后空白，「喂饭」「喂饭。」「@我 喂饭」都认
  const said = raw
    .replace(new RegExp(`@${BOT_USERNAME}`, 'ig'), '')
    .replace(/[。.!！~～]+$/, '')
    .trim();
  if (said !== '喂饭') return false;
  if (String(chat.id) !== String(await groupChatId(env))) return false;
  const from = message.from || {};
  if (from.is_bot) return false;
  // 全群 60 秒一张、同一人 10 分钟一张，跟 @ 出面板共用一个节流闸（纯内存，不写 KV）
  if (!panelPubTake(from.id)) return false;

  const msgId = await sendMessage(env, chat.id, FEED_PANEL_TEXT, false, message.message_id || null, PANEL_KEYBOARD);
  if (!msgId) return false;
  const ask = Number(message.message_id) || 0;
  const ids = ask && ask !== Number(msgId) ? [Number(msgId), ask] : [Number(msgId)];
  // 跟夸他 / 怼他走同一条 cron 待删队列（实测 waitUntil 接力在 30 秒上限边上，删不掉）
  await enqueuePanelDeletion(env, chat.id, ids, PANEL_TTL);
  return true;
}

/** 群里那条公开、20 秒自删的兜底提示（只有极端情况才会走到） */
function lastResortHint(who) {
  return `${who} 我私发不过去 —— 先点我头像发「菜单」两个字，再回来发「插件源」，我就只回你一个人。`;
}

/** 投稿转发失败时私聊管理员的告警 */
function dispatchFailText(status, opts = {}) {
  const head = [
    '⚠️ 群里有投稿，但转发 GitHub 失败（已经自动重试 3 次）。',
    '',
    `状态码 ${status || '网络错'}。多半是 Worker 里的 GITHUB_TOKEN 过期，或者 GitHub 一时抽风。`,
  ];
  if (opts.queued) {
    head.push(
      '',
      '这条已经存进待补队列了：评论不用你管，机器每 5 分钟自己再交一次，交上去会告诉你。',
      '要是十几分钟后还没消息，再看这一步——',
      '① 点「🩺 自检」确认令牌；② 令牌确实过期就去换，换完队列会自动补交。',
      `队列超过 24 小时或重试 ${PENDING_TRYS} 次还没成功，我才会放弃并告诉你。`,
    );
  } else {
    head.push(
      '',
      '队列也没写进去（多半是 KV 写额度当天用完了），这条只能让作者重发一次。',
      '点「🩺 自检」能确认令牌到底行不行。',
    );
  }
  return head.join('\n');
}

/**
 * 某位作者的平台面板：群里点「XX二改版」之后那张。
 * 真实点击和后台预览共用这一份，改文案只改这里。
 */
async function modifiedAuthorPanel(env, slotKey) {
  const slot = await slotByKey(env, slotKey);
  if (!slot) return null;
  const plats = slot.plats || [];
  const map = await readModifiedMap(env);
  const item = map[slot.key] || null;
  const iosMsgId = (item && Number(item.msgId)) || Number(String(slot.defaultUrl || '').split('/').pop()) || 0;
  const iosUrl = (item && item.url) || (iosMsgId ? msgDeepLink(iosMsgId) : '');

  const targets = {};
  for (const plat of plats) targets[plat] = await modifiedPlatTarget(env, slot, plat);
  const platBtn = (plat) => {
    const label = (MODIFIED_PLATS[plat] || {}).label || plat;
    const tgt = targets[plat];
    return tgt ? { text: label, url: tgt.url } : { text: label, callback_data: `p:modp:${slot.key}:${plat}` };
  };

  // iOS 有没有：作者明确没做就先不摆；等他发过 ipa 并确认（KV 里有记录）再自动出现
  const confirmedIos = Boolean(item && Number(item.msgId));
  const showIos = Boolean(iosUrl) && (!slot.hideIos || confirmedIos);

  // 平台按钮平铺，一行最多两个；没发过包的平台照样显示，点一下会说「还没发」
  const platBtns = [];
  if (showIos) platBtns.push({ text: 'iOS 版', url: iosUrl });
  for (const plat of plats) platBtns.push(platBtn(plat));
  const rows = [];
  for (let i = 0; i < platBtns.length; i += 2) rows.push(platBtns.slice(i, i + 2));
  rows.push([{ text: '🔙 返回二改版', callback_data: 'p:modified' }], BACK_ROW);

  const platNames = [
    ...(showIos ? ['iOS'] : []),
    ...plats.map((p) => (MODIFIED_PLATS[p] || {}).label || p),
  ].join('、');
  const text = [
    `🧩 ${slot.who} 二改版`,
    '',
    `这位作者目前发 ${platNames}，按平台分开，点哪个就跳到群里对应那条。`,
    '',
    '群友自己改的 Coda，不是官方发行，稳定性和兼容性没人担保，装出问题找作者。',
    '',
    '（这条只有你自己看得见）',
  ].join('\n');
  return { text, kb: { inline_keyboard: rows }, slot, showIos };
}

/** 某个平台还没发过包时点进去的那张：有包就去下载，没包就说还没发 */
async function modifiedPlatPanel(env, slotKey, plat) {
  const slot = await slotByKey(env, slotKey);
  const platMeta = MODIFIED_PLATS[plat];
  if (!slot || !platMeta) return null;
  const target = await modifiedPlatTarget(env, slot, plat);
  const back = [{ text: '🔙 返回二改版', callback_data: 'p:modified' }];
  const platName = `${slot.who} ${platMeta.label}`;
  const text = target
    ? [
      `🧩 ${platName}`,
      '',
      `这是群友自己弄的 ${platMeta.label}，不是官方发行，稳定性没人担保，装出问题找作者。`,
      '',
      /^https?:\/\/t\.me\//i.test(target.url)
        ? '点下面按钮，直接跳到群里那条带安装包的消息，说明也写在里面。'
        : '点下面按钮直接去作者的下载页，那里永远是最新那一版。',
      '',
      '（这条只有你自己看得见）',
    ].join('\n')
    : [
      `🧩 ${platName}`,
      '',
      `作者还没在群里发过 ${platMeta.label} 的包，这里先空着。`,
      '他一发我马上补上，到时候这个按钮点开就是链接。',
      '',
      '（这条只有你自己看得见）',
    ].join('\n');
  const kb = {
    inline_keyboard: [
      ...(target ? [[{ text: '⬇️ 去下载', url: target.url }]] : []),
      back,
      BACK_ROW,
    ],
  };
  return { text, kb, ready: Boolean(target), slot, platMeta };
}

// ---------------- 消息预览：机器人会发的每一句话，管理员都能先看一遍 ----------------
// where: 'group' = 群里只有一个人可见；'private' = 私聊；'photo' = 图片+文字
const PREVIEWS = [
  { id: 'menu', label: '🗂 菜单卡', where: 'group', text: async () => HELP_GROUP, kb: 'panel' },
  { id: 'source', label: '🔗 插件源卡', where: 'group', text: async () => sourceText(), kb: 'panel' },
  { id: 'plugins', label: '🎵 插件清单', where: 'group', text: async () => pluginsText(), kb: 'panel' },
  { id: 'install', label: '📦 文件说明', where: 'group', text: async () => installText(), kb: 'panel' },
  { id: 'coda', label: '📲 怎么装 Coda', where: 'group', text: async () => codaText(), kb: 'panel' },
  { id: 'ask', label: '💬 随口问的回复', where: 'group', text: async () => sourceBrief(), kb: 'panel' },
  { id: 'audio', label: '🎵 音源卡', where: 'group', text: async () => AUDIO_TEXT, kb: async (env) => await audioListKeyboard(env) },
  { id: 'carplay', label: '📢 CarPlay 卡', where: 'group', text: async () => CARPLAY_TEXT, kb: 'panel' },
  { id: 'island', label: '📢 灵动岛卡', where: 'group', text: async () => ISLAND_TEXT, kb: 'panel' },
  { id: 'modified', label: '🧩 群友二改版', where: 'group', text: async () => MODIFIED_TEXT, kb: 'modified' },
  { id: 'welcome', label: '👋 新人欢迎卡', where: 'group', text: async () => welcomeText(), kb: 'panel' },
  { id: 'donate-cold', label: '🚫 没私聊过点赞助', where: 'group', text: async () => DONATE_FALLBACK, kb: 'donate' },
  { id: 'donate-ok', label: '✅ 赞助已私发确认', where: 'group', text: async () => DONATE_DM_OK, kb: 'panel' },
  { id: 'donate-photo', label: '❤️ 赞助双码图', where: 'photo', text: async () => DONATE_TEXT },
  // 群里发不出去时的退路：这些卡会改成私聊发给他，形态和群里一样
  { id: 'dm-menu', label: '私聊·菜单卡', where: 'private', text: async () => HELP_GROUP, kb: 'panel' },
  { id: 'dm-source', label: '私聊·插件源', where: 'private', text: async () => sourceText(), kb: 'panel' },
  { id: 'dm-plugins', label: '私聊·插件清单', where: 'private', text: async () => pluginsText(), kb: 'panel' },
  { id: 'dm-install', label: '私聊·文件说明', where: 'private', text: async () => installText(), kb: 'panel' },
  { id: 'dm-coda', label: '私聊·怎么装 Coda', where: 'private', text: async () => codaText(), kb: 'panel' },
  { id: 'dm-ask', label: '私聊·随口问的回复', where: 'private', text: async () => sourceBrief(), kb: 'panel' },
  { id: 'dm-tail', label: '私聊·卡片带尾注', where: 'private', text: async () => `${HELP_GROUP}\n\n（私发已开通，以后回群里发「插件源」就行）`, kb: 'panel' },
  { id: 'hello', label: '👋 私聊开场', where: 'private', text: async () => PRIVATE_HELLO, kb: 'panel' },
  { id: 'hint', label: '⚠️ 私发失败的提示', where: 'group', text: async () => `${lastResortHint('@someone')}\n（真发出来时是公开的，${HINT_LINGER} 秒后自删）`, kb: null },
  { id: 'dispatch-fail', label: '⚠️ 投稿转发失败', where: 'private', text: async () => dispatchFailText(502, { queued: true }), kb: 'admin' },
  // 群置顶卡、后台自己的卡、以及二改这条线上的每一张
  { id: 'public-panel', label: '📌 群置顶卡', where: 'group', text: async () => PIN_PANEL_TEXT, kb: 'panel' },
  { id: 'admin-panel', label: '🗂 后台面板', where: 'private', text: async (env) => adminPanelText(env), kb: async (env) => backKb(env) },
  { id: 'diag', label: '🩺 自检报告', where: 'private', text: async (env) => diagText(env), kb: async () => DIAG_KEYBOARD },
  { id: 'feed', label: '📜 运行记录', where: 'private', text: async (env) => (await feedText(env, ''))[0] || '（今天还没有记录）', kb: async () => RUN_KEYBOARD },
  { id: 'mods-author', label: '🧩 二改·作者面板', where: 'group', build: async (env) => modifiedAuthorPanel(env, 'robinson') },
  { id: 'mods-plat', label: '🧩 二改·平台没发包', where: 'group', build: async (env) => modifiedPlatPanel(env, 'dyn-8839627849', 'windows') },
  { id: 'mods-status', label: '🧩 二改·后台状态', where: 'private', text: async (env) => modifiedStatusText(env), kb: null },
  { id: 'review-card', label: '🧩 二改·待审卡', where: 'private', build: async (env) => modifiedReviewCard('路人甲', 123456789, 'Coda-myui.ipa', msgDeepLink(26879), 26879) },
  { id: 'ailine-blocked', label: '🔇 夸怼被限制', where: 'group', text: async () => aiLineBlockedText('群里刚有人夸/怼过一句，全群一分钟只能一条，还要等 18 秒。', true), kb: null },
  { id: 'ailine-target', label: '❓ 要怼谁引导', where: 'group', text: async () => aiLineTargetHint('roast'), kb: null },
];

const PREVIEW_BY_ID = Object.fromEntries(PREVIEWS.map((item) => [item.id, item]));

const PREVIEW_TEXT = [
  '👀 消息预览',
  '',
  '机器人会发的每一句话都在这儿，点一条就按真实形态发一遍：',
  '· 群里发的 → 发进群里，但只有你能看见',
  '· 私聊·开头的 → 直接私发给你，就是群友私聊收到的样子',
  '· 双码图 → 直接发图',
  '',
  '清单会自己跟上：以后新加了卡，点这张面板上任意一条，按钮就补全了。',
].join('\n');

/** 旧面板上的按钮数量对不上当前清单时，就地刷成最新的（失败就算了，不影响本次预览） */
async function syncPreviewPanel(env, cq) {
  const msg = (cq && cq.message) || {};
  const rows = ((msg.reply_markup || {}).inline_keyboard) || [];
  const have = rows.reduce((n, row) => n + (Array.isArray(row) ? row.length : 0), 0);
  if (have === PREVIEWS.length + 1) return false;   // +1 是底部的「回后台面板」
  const chatId = (msg.chat || {}).id;
  if (!chatId || !msg.message_id) return false;
  return await editCard(env, chatId, msg.message_id, PREVIEW_TEXT, previewListKeyboard());
}

/** 预览面板的按钮：新增一条预览会自动多一个按钮 */
function previewListKeyboard() {
  const items = PREVIEWS.map((item) => ({ text: item.label, callback_data: `v:${item.id}` }));
  const rows = [];
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
  rows.push([{ text: '⬅️ 回后台面板', callback_data: 'a:panel' }]);
  return { inline_keyboard: rows };
}

/** 一个 kind 对应一张卡，群命令、按钮点击、私聊共用 */
// 群友私聊机器人时看到的开场（后台预览与真实回复共用这一句）
const PRIVATE_HELLO = `👋 欢迎使用 Coda 小助理

私聊或群里发「菜单」获取操作面板

本机器人由（锅小洋）提供相关支持
使用中有bug或者有更好的优化建议请联系反馈`;

/** 试判只给群主：别人私聊发 /测 以前能拿到真实判定，等于把拦截规则摊开给人研究 */
const PROBE_PRIVATE_HINT = `🧪 试判是群主自测用的

这条命令只在群主私聊里生效，判定过程不对外给。
你要是想知道自己那条会不会被拦：正常发就行，真拦了我会单独告诉你原因。
觉得判错了，私聊发「申诉」两个字给我。`;

/** 卡片统一出口：字符串就是正文（配面板键盘）；对象 { text, kb } 可以自带按钮 */
async function cardPayload(kind, env) {
  // 试判没有「卡」：只有群主在私聊里看，别人问到就回一句为什么
  if (kind === 'probe') return { text: PROBE_PRIVATE_HINT, kb: PANEL_KEYBOARD };
  const card = GROUP_CARDS.find((c) => c.kind === kind);
  const built = card ? await card.build(env) : HELP_GROUP;
  if (typeof built === 'string') return { text: built, kb: PANEL_KEYBOARD };
  return { text: built.text, kb: built.kb || PANEL_KEYBOARD };
}

async function cardText(kind, env) {
  return (await cardPayload(kind, env)).text;
}

// ---------------- 按钮点击 ----------------

const CALLBACK_KINDS = { 'p:audio': 'audio', 'p:source': 'source', 'p:plugins': 'source', 'p:install': 'install', 'p:coda': 'coda', 'p:help': 'menu', 'p:donate': 'donate', 'p:carplay': 'carplay', 'p:island': 'island', 'p:orig': 'original', 'p:modified': 'modified' };

async function answerCallback(env, id, text) {
  const body = { callback_query_id: id };
  if (text) body.text = text;
  const response = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/answerCallbackQuery`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) console.error('answerCallbackQuery 失败', response.status, await response.text());
}

/**
 * 点了卡片上的按钮：只给点的人看结果，不往群里冒泡。
 * 群里点 → 新的 ephemeral；私聊点 → 就是私聊消息。
 */
async function handleCallback(cq, env) {
  const userId = (cq.from || {}).id;
  let chat = (cq.message || {}).chat || null;
  const data = String(cq.data || '');
  const kind = CALLBACK_KINDS[data];

  // 清扫卡的按钮（sw:all / sw:clear）：管理员专用，先拦下来
  if (data.startsWith('sw:')) {
    await handleSweepCallback(cq, env);
    return;
  }

  // ephemeral 卡片的回调有可能不带 message，用之前记下的群 id 顶上
  if (!chat && env.STATS) {
    try {
      const remembered = await env.STATS.get('meta:group');
      if (remembered) chat = { id: Number(remembered), type: 'supergroup' };
    } catch { /* 读不到就只能提示他重新发菜单 */ }
  }

  // 音源卡：管理员点「撤掉」，把这条从自动收录里摘掉
  if (data.startsWith('ao:')) {
    if (!env.ADMIN_CHAT_ID || String(userId) !== String(env.ADMIN_CHAT_ID)) {
      await answerCallback(env, cq.id, '这不是给你点的');
      return;
    }
    const [, action, arg] = data.split(':');
    if (action === 'del') {
      const list = await audioAutoList(env);
      const next = list.filter((x) => String(x.msgId) !== String(arg));
      const done = await audioAutoSave(env, next);
      if ((cq.message || {}).chat && (cq.message || {}).message_id) {
        await editCard(
          env, cq.message.chat.id, cq.message.message_id,
          done ? '🗑 已从音源卡撤掉这个按钮。' : '⚠️ 没写进 KV，再点一次试试。',
          { inline_keyboard: [] },
        );
      }
      await answerCallback(env, cq.id, done ? '已撤掉' : '没写进去');
      return;
    }
    await answerCallback(env, cq.id, '没认出来');
    return;
  }

  // 管理员面板的中文按钮：一个按钮就是一条命令。
  // 能直接跑的就地跑；需要你补一句的（封谁、解封谁、加谁进白名单）给一张中文说明卡。
  // 回执一律发到你的私聊（ADMIN_CHAT_ID），不按 cq.message.chat——套餐面板里的按钮偶尔不带 chat，
  // 兜底逻辑会把它当成群 id，那样后台输出就发到群里去了。
  if (data.startsWith('c:') || data.startsWith('ub:')) {
    if (!env.ADMIN_CHAT_ID || String(userId) !== String(env.ADMIN_CHAT_ID)) {
      await answerCallback(env, cq.id, '这个按钮只对管理员开放');
      return;
    }
    await cmdButton(env, cq, String(env.ADMIN_CHAT_ID), data);
    await answerCallback(env, cq.id, null);
    return;
  }

  // 进群验证：新人点「我不是机器人」才放行。按钮 data 是固定的，所以必须核对点的人就是他本人。
  if (data.startsWith('gv:')) {
    // gv:<uid>:<0|1> —— 第三段表示「这次记录过没有」，所以这里一次 KV 都不用读
    const gvParts = data.split(':');
    const targetUid = Number(gvParts[1]) || 0;
    const recorded = gvParts[2] === '1';
    const verdict = gateCanPass(userId, targetUid);
    if (!verdict.ok) {
      await answerCallback(env, cq.id, verdict.reason);
      return;
    }
    const passChat = Number((chat || {}).id) || 0;
    const done = await gatePass(env, targetUid, passChat, recorded);
    await answerCallback(env, cq.id, done ? '过了，可以说话了' : '我这边没改成功，等两秒再点一次');
    return;
  }

  // 进群验证开关（明确设开/关，不做「点一次翻一次」，免得看不出现在是什么状态）
  if (data === 'g:on' || data === 'g:off') {
    if (!env.ADMIN_CHAT_ID || String(userId) !== String(env.ADMIN_CHAT_ID)) {
      await answerCallback(env, cq.id, '这不是给你点的');
      return;
    }
    const want = data === 'g:on';
    const switched = await gateSwitch(env, want);
    if (!switched) {
      await answerCallback(env, cq.id, '没改成（多半是 KV 写入额度满了）');
      return;
    }
    const kickNow = await gateKickEnabled(env);
    const cardChat = (cq.message || {}).chat;
    const cardMsg = (cq.message || {}).message_id;
    const cardText = await gateStatusText(env, want, kickNow);
    if (cardChat && cardChat.id && cardMsg) await editCard(env, cardChat.id, cardMsg, cardText, gatePanelKb(want, kickNow));
    else await sendMessage(env, String(env.ADMIN_CHAT_ID), cardText, false, null, gatePanelKb(want, kickNow));
    await answerCallback(env, cq.id, want ? '已开启进群验证' : '已关闭进群验证');
    return;
  }

  // 「超时自动踢」单独一个开关：它才花 KV，所以跟总开关分开，由你决定要不要花
  if (data === 'g:kickon' || data === 'g:kickoff') {
    if (!env.ADMIN_CHAT_ID || String(userId) !== String(env.ADMIN_CHAT_ID)) {
      await answerCallback(env, cq.id, '这不是给你点的');
      return;
    }
    const wantKick = data === 'g:kickon';
    const okKick = await gateKickSwitch(env, wantKick);
    if (!okKick) {
      await answerCallback(env, cq.id, '没改成（多半是 KV 写入额度满了）');
      return;
    }
    const onNow = await gateEnabled(env);
    const cardChat2 = (cq.message || {}).chat;
    const cardMsg2 = (cq.message || {}).message_id;
    const text2 = await gateStatusText(env, onNow, wantKick);
    if (cardChat2 && cardChat2.id && cardMsg2) await editCard(env, cardChat2.id, cardMsg2, text2, gatePanelKb(onNow, wantKick));
    else await sendMessage(env, String(env.ADMIN_CHAT_ID), text2, false, null, gatePanelKb(onNow, wantKick));
    await answerCallback(env, cq.id, wantKick ? '开：超时自动踢（会花 KV）' : '关：不记录、不踢（零 KV）');
    return;
  }

  // 别家验证 bot：列表 → 确认 → 移出。步骤拆开是因为踢错一个 bot 群里会立刻少一层防护
  if (data === 'g:bots' || data.startsWith('g:botkick:')) {
    if (!env.ADMIN_CHAT_ID || String(userId) !== String(env.ADMIN_CHAT_ID)) {
      await answerCallback(env, cq.id, '这不是给你点的');
      return;
    }
    const listChat = (cq.message || {}).chat;
    const listMsg = (cq.message || {}).message_id;
    const chatId = Number((listChat || {}).id) || Number(env.ADMIN_CHAT_ID);
    const card = data === 'g:bots'
      ? await gateBotsCard(env, chatId)
      : await gateBotConfirmCard(env, chatId, Number(data.split(':')[2]) || 0);
    if (listChat && listChat.id && listMsg) await editCard(env, listChat.id, listMsg, card.text, card.kb);
    else await sendMessage(env, String(env.ADMIN_CHAT_ID), card.text, false, null, card.kb);
    await answerCallback(env, cq.id, null);
    return;
  }

  // 确认之后才真动手
  if (data.startsWith('g:botkick2:')) {
    if (!env.ADMIN_CHAT_ID || String(userId) !== String(env.ADMIN_CHAT_ID)) {
      await answerCallback(env, cq.id, '这不是给你点的');
      return;
    }
    const kChat = (cq.message || {}).chat;
    const kMsg = (cq.message || {}).message_id;
    const chatId = Number((kChat || {}).id) || Number(env.ADMIN_CHAT_ID);
    const botId = Number(data.split(':')[2]) || 0;
    const before = await gateOtherBots(env, chatId);
    const target = (before || []).find((b) => Number(b.id) === botId);
    const label = target ? gateBotLabel(target) : String(botId);
    const done = botId ? await gateKickBot(env, chatId, botId) : false;
    const on = await gateEnabled(env);
    const kick = await gateKickEnabled(env);
    const text = done
      ? [`✅ 已经移出 ${label}`, '', '新人现在只会收到我这里的那张验证卡。', '要再确认一次点「🧹 别家验证 bot」看列表。'].join('\n')
      : [`⚠️ 没移出 ${label}`, '', '可能是它已经不在群里、它是群主，或者我在群里没有「封禁用户」权限。', '到群设置 → 管理员里手动移除也一样。'].join('\n');
    if (kChat && kChat.id && kMsg) await editCard(env, kChat.id, kMsg, text, gatePanelKb(on, kick));
    else await sendMessage(env, String(env.ADMIN_CHAT_ID), text, false, null, gatePanelKb(on, kick));
    await answerCallback(env, cq.id, done ? '已移出' : '没移出');
    return;
  }

  // 封禁记录：翻页 / 就地放回。清单就是处置档案本身，不另存一份
  // sl:find 别忘了：它是「按 uid 放回」那个按钮，漏在外面就成了点了没反应的死按钮
  if (data === 'sl:0' || data === 'sl:find' || data.startsWith('sl:p:') || data.startsWith('sl:ok:')
      || data.startsWith('sl:u:') || data.startsWith('sl:no:')) {
    if (!env.ADMIN_CHAT_ID || String(userId) !== String(env.ADMIN_CHAT_ID)) {
      await answerCallback(env, cq.id, '这不是给你点的');
      return;
    }
    const admin = String(env.ADMIN_CHAT_ID);
    const cardMsgId = (cq.message || {}).message_id || null;
    const [, slAction, slA, slB] = data.split(':');

    // 列表点「按 uid 放回」→ 让群主直接把 uid 发过来，比在十几页里翻人快
    if (slAction === 'find') {
      try {
        await env.STATS.put('meta:spamlog_ask', String(Date.now()), { expirationTtl: 900 });
      } catch {}
      await sendMessage(env, admin,
        '把要放回的人的 uid 发给我（从上面清单里抄，长按消息里的数字就能复制）。\n\n我只摆详情，你点了「确认放回」才会动他；发 /取消 可以放弃。',
        false, null, { force_reply: true, input_field_placeholder: '粘贴 uid，例如 7465475603' });
      await answerCallback(env, cq.id, '等你发 uid');
      return;
    }

    // 详情/列表切换
    if (slAction === 'u') {
      const targetUid = String(slA || '');
      const page = Number(slB) || 0;
      const rec = await spamCaseRead(env, targetUid);
      if (!rec) {
        const rows0 = await spamLogRows(env);
        if (cardMsgId) await editCard(env, admin, cardMsgId, spamLogText(rows0, page, '这个人已经不在这份清单里了（大概已经被放回）。'), spamLogKb(rows0, page));
        await answerCallback(env, cq.id, '他不在了');
        return;
      }
      const [one] = await spamLogFillNames(env, [{ uid: targetUid, rec }]);
      if (cardMsgId) await editCard(env, admin, cardMsgId, spamLogOneText(targetUid, one.rec), spamLogOneKb(targetUid, page));
      await answerCallback(env, cq.id, null);
      return;
    }

    // 详情页「回清单」→ 退回列表，什么都没做
    if (slAction === 'no') {
      const page = Number(slB) || 0;
      const rows1 = await spamLogFillNames(env, await spamLogRows(env));
      if (cardMsgId) await editCard(env, admin, cardMsgId, spamLogText(rows1, page), spamLogKb(rows1, page));
      await answerCallback(env, cq.id, '没放，退回来了');
      return;
    }

    if (slAction === 'ok') {
      const targetUid = slA;
      const page = Number(slB) || 0;
      const rec = await spamCaseRead(env, targetUid);
      const res = await appealUnban(env, targetUid, rec);
      if (res.ok) {
        await sendMessage(env, String(targetUid), [
          '✅ 群主从封禁记录里把你放回来了：封禁已撤、违规次数清零。',
          '',
          res.link
            ? `这是给你一个人的入群链接（只能进 1 个人，7 天内有效）：\n${res.link}`
            : '入群链接我没能生成（我在群里可能没有「邀请用户」权限），让群主在群设置里发你一条。',
          '',
          '另外给了你 7 天名字豁免：这期间不会再拿昵称判你（正文是外语照旧删）。',
        ].join('\n'));
        await appealLogSave(env, targetUid, {
          name: (rec && rec.name) || String(targetUid),
          reason: (rec && rec.reason) || '群主从封禁记录里放回',
          action: (rec && rec.action) || 'ban',
          quote: rec && rec.quote ? String(rec.quote).slice(0, 200) : '',
          state: 'ok',
          handledAt: Date.now(),
        });
      }
      const rows = await spamLogFillNames(env, await spamLogRows(env));
      const note = res.ok
        ? `↩️ 已放回 ${(rec && rec.name) || targetUid}：解封、撤标记、次数清零，并私聊了他一条一次性入群链接。`
        : `⚠️ 放回没成功：${res.error}`;
      if (cardMsgId) await editCard(env, admin, cardMsgId, spamLogText(rows, page, note), spamLogKb(rows, page));
      await answerCallback(env, cq.id, res.ok ? '已放回来' : '没解开');
      return;
    }

    const page = slAction === 'p' ? (Number(slA) || 0) : 0;
    const rows = await spamLogFillNames(env, await spamLogRows(env));
    if (cardMsgId) await editCard(env, admin, cardMsgId, spamLogText(rows, page), spamLogKb(rows, page));
    await answerCallback(env, cq.id, `第 ${page + 1} 页`);
    return;
  }

  // 申诉卡：确认误封 / 维持处理。只有你能点，点完两边都有回音
  if (data.startsWith('ap:')) {
    if (!env.ADMIN_CHAT_ID || String(userId) !== String(env.ADMIN_CHAT_ID)) {
      await answerCallback(env, cq.id, '这不是给你点的');
      return;
    }
    const [, action, argUid] = data.split(':');
    const cardChat = (cq.message || {}).chat;
    const cardMsg = (cq.message || {}).message_id;
    // 这张卡是从「📋 申诉记录」看板点的？点完要把看板刷新一遍，而不是把整块看板换成一行结果
    const fromBoard = String((cq.message || {}).text || '').startsWith('📋 申诉记录');
    if (!argUid) { await answerCallback(env, cq.id, '没认出来'); return; }
    const rec = await spamCaseRead(env, argUid);
    const head = rec
      ? `当初：${rec.reason || '广告特征'}（${appealActionText(rec.action)}${rec.limit && rec.count ? `，第 ${rec.count}/${rec.limit} 次` : ''}）`
      : '档案已过期（超过 30 天）';

    if (action === 'ok') {
      const res = await appealUnban(env, argUid, rec);
      // 主动私聊他：他刚申诉过，会话还在，正常能发到；发不到就如实写在卡上
      const toHim = res.ok
        ? [
          '✅ 群主确认是误封，封禁已经撤了。',
          '',
          res.link
            ? `这是给你一个人的入群链接（只能进 1 个人，7 天内有效）：\n${res.link}`
            : '入群链接我没能生成（我在群里可能没有「邀请用户」权限），让群主在群设置里发你一条。',
          '',
          '进来之后正常说话就行：违规次数已清零，另外给了 7 天名字豁免——这期间再进群、再说话都不会拿昵称判你（正文是外语照旧删）。',
        ].join('\n')
        : `群主确认是误封，但解封没成功：${res.error}\n把这句话截图发给群主，让他手动解。`;
      const notified = await sendMessage(env, String(argUid), toHim);
      if (res.ok) await appealLogSave(env, argUid, { state: 'ok', handledAt: Date.now() });
      if (cardChat && cardMsg) {
        if (fromBoard) {
          await editCard(env, cardChat.id, cardMsg, await appealsText(env), appealBoardKb(await appealLogAll(env)));
        } else {
          await editCard(env, cardChat.id, cardMsg, [
            res.ok
              ? '↩️ 已确认误封：解封、撤黑名单、次数清零、7 天名字豁免。'
              : `⚠️ 确认了误封，但没解开：${res.error}`,
            res.ok
              ? (res.link ? '已私聊他一条一次性入群链接（1 人、7 天）。' : '⚠️ 入群链接没生成：检查我有没有「邀请用户」权限。')
              : '',
            notified ? '消息递到他手里了。' : '没能通知到他（他可能把我删了）。',
            head,
          ].filter(Boolean).join('\n'), { inline_keyboard: [] });
        }
      }
      await appealPing(env);   // 待办卡跟着减：办完一条就少一条，不另发新消息
      await answerCallback(env, cq.id, res.ok ? '已放回来' : '没解开');
      return;
    }

    if (action === 'no') {
      const notified = await sendMessage(env, String(argUid), '群主看过了，维持原来的处理。\n要是你有新证据（截图、当时不是你本人在用这个号），让群主私聊你，或者他在群里发 /unban 加你的数字id。');
      await appealLogSave(env, argUid, { state: 'no', handledAt: Date.now() });
      if (cardChat && cardMsg) {
        if (fromBoard) {
          await editCard(env, cardChat.id, cardMsg, await appealsText(env), appealBoardKb(await appealLogAll(env)));
        } else {
          await editCard(env, cardChat.id, cardMsg, [
            '✅ 已维持处理。',
            notified ? '也私聊通知他了。' : '没能通知到他（他可能把我删了）。',
            head,
          ].join('\n'), { inline_keyboard: [] });
        }
      }
      await appealPing(env);   // 维持也算办完：待办卡同步减一条
      await answerCallback(env, cq.id, '维持');
      return;
    }
    await answerCallback(env, cq.id, '没认出来');
    return;
  }

  // 自定义关键词：删词（ru:del:hard:词 / ru:del:soft:词）
  if (data.startsWith('ru:del:')) {
    if (!env.ADMIN_CHAT_ID || String(userId) !== String(env.ADMIN_CHAT_ID)) {
      await answerCallback(env, cq.id, '这不是给你点的');
      return;
    }
    const rest = data.slice('ru:del:'.length);
    const cut = rest.indexOf(':');
    const level = cut >= 0 ? rest.slice(0, cut) : 'hard';
    const word = cut >= 0 ? rest.slice(cut + 1) : rest;
    const rules = await spamCustomRules(env);
    const bucket = level === 'soft' ? 'soft' : 'hard';
    const before = rules[bucket].length;
    rules[bucket] = rules[bucket].filter((x) => x !== word);
    const saved = await spamCustomSave(env, rules);
    const cardChat = (cq.message || {}).chat;
    const cardMsg = (cq.message || {}).message_id;
    const after = await spamCustomRules(env);
    if (cardChat && cardMsg) {
      await editCard(env, cardChat.id, cardMsg, await ruleText(env), ruleKb(after));
    }
    await answerCallback(env, cq.id, saved
      ? (rules[bucket].length < before ? `已删「${word}」` : `没找到「${word}」`)
      : '存不进去，稍后再试');
    return;
  }

  // 一键解封确认（ua:yes / ua:no）：一条命令撤几百条记录，先要一次明确的点
  if (data.startsWith('ua:')) {
    if (!env.ADMIN_CHAT_ID || String(userId) !== String(env.ADMIN_CHAT_ID)) {
      await answerCallback(env, cq.id, '这不是给你点的');
      return;
    }
    const cardChat = (cq.message || {}).chat;
    const cardMsg = (cq.message || {}).message_id;
    if (data === 'ua:no') {
      if (cardChat && cardMsg) await editCard(env, cardChat.id, cardMsg, '🗑 已取消，黑名单没动。', { inline_keyboard: [] });
      await answerCallback(env, cq.id, '已取消');
      return;
    }
    await answerCallback(env, cq.id, '开始解封，稍等');
    if (cardChat && cardMsg) await editCard(env, cardChat.id, cardMsg, '🗑 正在逐个解封，完成后把结果发到这里…', { inline_keyboard: [] });
    const result = await unbanAllRun(env, cardChat ? cardChat.id : Number(env.ADMIN_CHAT_ID));
    await sendMessage(env, cardChat ? String(cardChat.id) : String(env.ADMIN_CHAT_ID), result);
    return;
  }

  // 广告拦截卡：只有管理员能点。动作都很具体——删一条、拉黑一个人、或者承认误判
  if (data.startsWith('s:')) {
    if (!env.ADMIN_CHAT_ID || String(userId) !== String(env.ADMIN_CHAT_ID)) {
      await answerCallback(env, cq.id, '这不是给你点的');
      return;
    }
    const [, action, argA, argB, argC] = data.split(':');
    const cardChatId = (cq.message || {}).chat ? cq.message.chat.id : null;
    const cardMsgId = (cq.message || {}).message_id || null;

    if (action === 'ok') {
      if (cardChatId && cardMsgId) {
        // 合并卡和单条卡共用这个按钮：一句话收掉，别写「原消息没动」（被封的那批消息早就撤了）
        await editCard(env, cardChatId, cardMsgId, '✅ 收到，这条/这批不再提醒。', { inline_keyboard: [] });
      }
      await answerCallback(env, cq.id, '好，放行');
      return;
    }

    if (action === 'ban') {
      const done = await spamAddBlock(env, argA);
      if (cardChatId && cardMsgId) {
        await editCard(
          env, cardChatId, cardMsgId,
          done
            ? `🚫 已把 ${argA} 拉黑：以后这个号发什么都会被删。\n要解除跟我说一句，我清掉 meta:spam_block 里的记录。`
            : '⚠️ 没写进 KV，可能抽风了，再点一次试试。',
          { inline_keyboard: [] },
        );
      }
      await answerCallback(env, cq.id, done ? '已拉黑' : '没写进去');
      return;
    }



    if (action === 'del') {
      const targetChat = argA || (chat && chat.id);
      const targetUid = Number(argC) || 0;
      // 他还在群里，删之前先跟他说一句；老卡片没有 uid 就跳过（不猜是谁）
      const told = targetUid
        ? await spamTellTarget(env, { id: targetChat }, { id: targetUid }, {
          kind: 'manual', reason: '群主看了觉得不合适', action: 'delete',
          title: '🔇 我是 Coda 小助理，你这条被群主删了。',
          tail: '这里只聊 Coda。觉得删错了，在群里 @ 群主说一声。',
        })
        : false;
      const removed = await deleteMessage(env, targetChat, argB);
      if (cardChatId && cardMsgId) {
        await editCard(
          env, cardChatId, cardMsgId,
          removed
            ? `🗑 已删除。${targetUid ? (told ? '\n已单独跟他说了一句。' : '\n单独说明没递到他手里。') : ''}`
            : '⚠️ 删不掉：先确认我是群管理员，并且勾了「删除消息」权限。',
          { inline_keyboard: [] },
        );
      }
      await answerCallback(env, cq.id, removed ? '已删' : '删不掉');
      return;
    }

    if (action === 'fail') {
      // 误删登记：把这次违规次数退回去，别让一次误判把人送到「再发一条就被踢」
      const uid = Number(argC) || 0;
      let note = '';
      if (uid) {
        const left = await spamReduceStrike(env, argA, uid);
        note = `\n已把 TA 的次数减 1（现在 ${left} 次）。`;
      }
      if (cardChatId && cardMsgId) {
        await editCard(
          env, cardChatId, cardMsgId,
          `记下了，这条算误判。${note}\n想少误伤：把那个词从硬规则里去掉，或者让我把这个功能暂时停掉。`,
          { inline_keyboard: [] },
        );
      }
      await answerCallback(env, cq.id, '记下了');
      return;
    }

    await answerCallback(env, cq.id, '没认出来');
    return;
  }

  // 多平台作者：点「XX二改版」先开他自己的面板，按平台列按钮，只有点的人看得见
  // 点的是哪张卡？三种情况得分开处理，弄错就会「点了没反应」：
  //   ① 他点的是「仅你可见」的卡：能原地换，换的就是他眼前这张
  //   ② 他点的是群里那张公开菜单卡（置顶那种）：那张一改全群都变，绝不能动 —— 只能给他新发一张
  //   ③ 回调里两样都没有（老客户端/卡已过期）：退回按上次记的位置改
  const cardHint = (message) => {
    const cm = message || {};
    if (Number(cm.ephemeral_message_id) > 0) return Number(cm.ephemeral_message_id);
    if (Number(cm.message_id) > 0) return -1;
    return 0;
  };

  if (data.startsWith('p:mods:')) {
    const slotKey = data.split(':')[2];
    const panel = await modifiedAuthorPanel(env, slotKey);
    if (!panel) {
      await answerCallback(env, cq.id, '这个按钮过期了');
      return;
    }
    // 这里必须取 panel 自己的文案：写成 { text, kb } 会去抓外层同名变量，
    // 而这一层根本没有 text/kb —— 一点按钮就抛 ReferenceError，客户端只会一直转圈
    const card = { text: panel.text, kb: panel.kb };
    // 跟其它群友卡一样原地翻：点进来是换掉上一张，不再多占一条
    if (chat && chat.type === 'private') {
      await replyPrivateCard(env, chat.id, (cq.message || {}).message_id, card);
    } else if (chat && chat.id) {
      await replyGroupCard(env, chat.id, userId, card, cardHint(cq.message));
    } else {
      await sendMessage(env, String(userId), text, false, null, kb);
    }
    await answerCallback(env, cq.id, null);
    return;
  }

  // 某个平台还没发过包：点按钮给一句「还没发」，不跳空链接
  if (data.startsWith('p:modp:')) {
    const [, , slotKey, plat] = data.split(':');
    const panel = await modifiedPlatPanel(env, slotKey, plat);
    if (!panel) {
      await answerCallback(env, cq.id, '这个按钮过期了');
      return;
    }
    const { text, kb, ready: target } = panel;
    const card = { text, kb };
    if (chat && chat.type === 'private') {
      await replyPrivateCard(env, chat.id, (cq.message || {}).message_id, card);
    } else if (chat && chat.id) {
      await replyGroupCard(env, chat.id, userId, card, cardHint(cq.message));
    } else {
      await sendMessage(env, String(userId), text, false, null, kb);   // 连群 id 都没记住：退私聊，别静默丢掉
    }
    await answerCallback(env, cq.id, target ? null : '作者还没发这个平台的包');
    return;
  }

  // 群里那张「源里没有的插件」卡片：收 / 不收，只有管理员能点
  if (data.startsWith('q:')) {
    if (!env.ADMIN_CHAT_ID || String(userId) !== String(env.ADMIN_CHAT_ID)) {
      await answerCallback(env, cq.id, '这个按钮只对管理员开放');
      return;
    }
    const parts = data.split(':');
    const act = parts[1] || '';
    const uid = parts.slice(2).join(':');
    const card = cq.message || {};
    const cardChat = String((card.chat || {}).id || userId);
    const cardId = card.message_id;
    const rawCardText = String(card.text || '');
    let item = null;
    try {
      item = await readReviewItem(env, uid, rawCardText);
    } catch {
      item = null;
    }
    // 回写卡片时把「凭据」那行去掉，免得越叠越长
    const base = rawCardText.split(/\n/).filter((line) => !line.startsWith('#r')).join('\n').trim();

    if (act === 'n') {
      await answerCallback(env, cq.id, '已忽略，源没动');
      await editCard(env, cardChat, cardId, `${base}\n\n🚫 已忽略，插件源没有变化。`, { inline_keyboard: [ADMIN_BACK_ROW] });
      if (item) {
        try {
          await env.STATS.delete(`review:${uid}`);
        } catch (error) {
          console.error('清理待审项失败', error && error.message);
        }
        // 只跟投稿人本人说一句，群里一点动静都没有
        await tellSubmitter(env, item, rejectReceiptText());
      }
      return;
    }

    if (!item) {
      await answerCallback(env, cq.id, '这条记录过期了');
      await editCard(env, cardChat, cardId,
        `${base}\n\n⌛ 这条记录过期了（超过 7 天，或者当时没存进 KV），让他再发一次。`,
        { inline_keyboard: [ADMIN_BACK_ROW] });
      return;
    }

    await answerCallback(env, cq.id, '收到，正在处理');
    const update = rebuildApprovedUpdate(item);
    const res = await pushUpdateToGitHub(env, update);
    try {
      await env.STATS.delete(`review:${uid}`);
    } catch (error) {
      console.error('清理待审项失败', error && error.message);
    }
    // 收下之后按钮就撤掉（只留「打开原消息」），免得手抖点两下重复入库
    const keepLink = messageLink(item.chatId, item.messageId, item.threadId);
    const keepKeyboard = keepLink
      ? { inline_keyboard: [[{ text: '🔗 打开原消息', url: keepLink }], ADMIN_BACK_ROW] }
      : { inline_keyboard: [ADMIN_BACK_ROW] };
    const doneText = `${base}\n\n✅ 已交后台写进源，大约 20～30 秒清单就更新，写入结果会另外发一条给你。`;
    if (res.ok) {
      // 从 /待审 列表点的按钮没有卡片可改，就另发一条，别让人以为没反应
      const edited = await editCard(env, cardChat, cardId, doneText, keepKeyboard);
      if (!edited) {
        await sendMessage(env, String(env.ADMIN_CHAT_ID),
          `✅ 「${item.name}」${item.version ? `v${item.version}` : ''} 已交后台写进源，20～30 秒后清单会更新，收录公告会发到群里。`,
          false, null, { inline_keyboard: keepKeyboard.inline_keyboard });
      }
    } else {
      const queued = await enqueuePendingDispatch(env, update);
      const failText = `${base}\n\n⚠️ 通知 GitHub 失败（${res.status || '网络'}）${queued
        ? '，已排队，下一轮定时任务自动补交'
        : '，也没排上队；点一下「🔄 现在核对上游」或让他重发一次'}。`;
      const edited = await editCard(env, cardChat, cardId, failText, null);
      if (!edited) await sendMessage(env, String(env.ADMIN_CHAT_ID), failText.replace(base, `「${item.name}」通知 GitHub 失败。`), false, null, null);
    }
    return;
  }

  // 新增一位二改作者：群里多一行「昵称二改版」，并把发帖人记进白名单
  if (data.startsWith('m:new:')) {
    const who = cq.from || {};
    const isAdmin = Boolean(env.ADMIN_CHAT_ID) && String(who.id) === String(env.ADMIN_CHAT_ID);
    if (!isAdmin) {
      await answerCallback(env, cq.id, '这个按钮只对管理员开放');
      return;
    }
    const msgId = Number(data.slice('m:new:'.length));
    const cardText = (cq.message && cq.message.text) || '';
    const m = cardText.match(/发送人：(.+?)（(\d+)）/);
    const authorId = m ? Number(m[2]) : 0;
    const nick = (m ? m[1] : '').trim() || '群友';
    const saidFile = cardText.match(/文件名：(.+)/);
    if (!Number.isFinite(msgId) || msgId <= 0 || !authorId) {
      await answerCallback(env, cq.id, '这张卡少了信息，重发一次包再看');
      return;
    }
    const key = dynamicSlotKey(authorId);
    const label = slotLabel(nick, key);
    const record = await applyModified(env, key, msgId, { id: authorId, first_name: nick }, saidFile ? saidFile[1].trim() : '', true, { who: nick, label });
    const cardChat = (cq.message && cq.message.chat && cq.message.chat.id) || chat.id;
    const cardId = cq.message && cq.message.message_id;
    const doneText = [
      `✅ 加上了「${label}」`,
      '',
      '群友面板「🧩 群友二改版」现在多一行，点它直接跳到这条：',
      record.url,
      '',
      `也把 ${nick}（${authorId}）记进了作者白名单：以后他再发新版，只在群里问他本人一句，你这边不会再收到审核卡。`,
      '置顶卡不用重发，按钮是回调的，下一个人点开就能看到这一行。',
    ].join('\n');
    const edited = cardId ? await editCard(env, cardChat, cardId, doneText, null) : false;
    if (!edited) await sendMessage(env, String(env.ADMIN_CHAT_ID), doneText, false, null, await backKb(env));
    await answerCallback(env, cq.id, '加上了');
    return;
  }

  // 认不出作者、只有仓库对得上：管理员点一下才换
  if (data.startsWith('m:linkadmin:')) {
    const [, , slotKey, pendKey] = data.split(':');
    const who = cq.from || {};
    if (!env.ADMIN_CHAT_ID || String(who.id) !== String(env.ADMIN_CHAT_ID)) {
      await answerCallback(env, cq.id, '这个按钮只对管理员开放');
      return;
    }
    const slot = await slotByKey(env, slotKey);
    const pending = await readModifiedPending(env);
    const item = pendKey ? pending[pendKey] : null;
    if (!slot || !item) {
      await answerCallback(env, cq.id, '这条确认过期了，让他再发一次');
      return;
    }
    const msgId = Number(pendKey.split('_')[1]) || 0;
    const plat = item.plat && (MODIFIED_PLATS[item.plat] && (slot.plats || []).includes(item.plat)) ? item.plat : null;
    const record = plat
      ? await applyModifiedPlat(env, slot.key, plat, msgId, who, '', false, { url: item.url })
      : await applyModified(env, slot.key, msgId, who, '', false, { url: item.url });
    delete pending[pendKey];
    try {
      await env.STATS.put(MODIFIED_LINK_KEY, JSON.stringify(pending));
    } catch { /* 清不掉就等它自己过期 */ }
    const platLabel = plat ? (MODIFIED_PLATS[plat] || {}).label || plat : '';
    const target = plat ? `${slot.who} ${platLabel}` : slot.who;
    const cardChat = (cq.message && cq.message.chat && cq.message.chat.id) || chat.id;
    const cardId = cq.message && cq.message.message_id;
    const doneText = [
      '✅ 已经换上了',
      '',
      `「${target}」现在指向：`,
      record.url,
      '',
      '发帖人没认出来是作者本人，所以没把他记进作者白名单；以后真身发版还会正常问你。',
    ].join('\n');
    const edited = cardId ? await editCard(env, cardChat, cardId, doneText, null) : false;
    if (!edited && env.ADMIN_CHAT_ID) await sendMessage(env, String(env.ADMIN_CHAT_ID), doneText, false, null, null);
    await answerCallback(env, cq.id, '换上了');
    return;
  }

  // 二改版指向：作者本人确认，或者你（管理员）替他确认，才换
  // 作者只发了链接，点了「✅ 换到」：把暂存的那条链接写进按钮
  if (data.startsWith('m:link:')) {
    const [, , slotKey, pendKey] = data.split(':');
    const who = cq.from || {};
    const slot = await slotByKey(env, slotKey);
    const pending = await readModifiedPending(env);
    const item = pendKey ? pending[pendKey] : null;
    if (!slot || !item) {
      await answerCallback(env, cq.id, '这条确认过期了，让他再发一次链接');
      return;
    }
    // 按平台登记的作者（安卓 / Windows 各一条），链接只换对应那个平台
    const itemPlat = item.plat && (MODIFIED_PLATS[item.plat] && (slot.plats || []).includes(item.plat))
      ? item.plat
      : null;
    const itemTarget = itemPlat ? `${slot.who} ${(MODIFIED_PLATS[itemPlat] || {}).label || itemPlat}` : slot.label;
    const owner = String(pendKey.split('_')[0] || '');
    if (!who.id || String(who.id) !== owner) {
      await answerCallback(env, cq.id, '这条只有他自己能点');
      return;
    }
    const msgId = Number(pendKey.split('_')[1]) || 0;
    const before = itemPlat
      ? ((await readModifiedPlatMap(env))[`${slotKey}:${itemPlat}`] || null)
      : ((await readModifiedMap(env))[slotKey] || null);
    if (before && before.url === item.url) {
      await answerCallback(env, cq.id, '已经是这条了');
      const seenChat = (cq.message && cq.message.chat && cq.message.chat.id) || chat.id;
      const seenId = cq.message && cq.message.message_id;
      if (seenId) {
        await editCard(env, seenChat, seenId, [
          '✅ 这条早就换上了',
          '',
          `「${itemTarget}」现在指的就是这条：`,
          before.url || item.url,
          '',
          '这次没做任何改动，也不会再发通知。',
        ].join('\n'), null);
      }
      return;
    }
    await answerCallback(env, cq.id, '换上了');
    const record = itemPlat
      ? await applyModifiedPlat(env, slot.key, itemPlat, msgId, who, '', true, { url: item.url })
      : await applyModified(env, slot.key, msgId, who, '', true, { url: item.url });
    delete pending[pendKey];
    try {
      await env.STATS.put(MODIFIED_LINK_KEY, JSON.stringify(pending));
    } catch { /* 清不掉就等它自己过期 */ }
    const cardChat = (cq.message && cq.message.chat && cq.message.chat.id) || chat.id;
    const cardId = cq.message && cq.message.message_id;
    const doneText = [
      '✅ 已经换上了',
      '',
      `群友再点「🧩 群友二改版」，「${itemTarget}」那个按钮就指向这条：`,
      record.url,
      '',
      '以后你再发新版（安装包或者链接都行），我都会先问你一句。',
    ].join('\n');
    const edited = cardId ? await editCard(env, cardChat, cardId, doneText, null) : false;
    if (!edited && who.id) await sendMessage(env, String(who.id), doneText, false, null, null);
    if (env.ADMIN_CHAT_ID && String(who.id) !== String(env.ADMIN_CHAT_ID)) {
      await sendMessage(env, String(env.ADMIN_CHAT_ID), [
        '🧩 二改版链接已更新',
        '',
        `${record.fromName || '作者'} 自己确认了「${itemTarget}」的新版：${record.url}`,
        itemPlat ? '只换了这个平台，别的平台没动。' : '群友面板那个按钮已经指过去，置顶卡不用重发。',
      ].join('\n'), false, null, null);
    }
    return;
  }

  if (data.startsWith('m:set:') || data.startsWith('m:ask:') || data === 'm:skip') {
    const who = cq.from || {};
    const isAdmin = Boolean(env.ADMIN_CHAT_ID) && String(who.id) === String(env.ADMIN_CHAT_ID);
    if (data === 'm:skip') {
      await answerCallback(env, cq.id, '好，保持原样');
      const cardChat = (cq.message && cq.message.chat && cq.message.chat.id) || chat.id;
      const cardId = cq.message && cq.message.message_id;
      if (cardId) await editCard(env, cardChat, cardId, '🧩 二改版链接保持原样，没动。\n\n下次你发新安装包，我还会先问你一句。', null);
      return;
    }
    if (data.startsWith('m:ask:') && !isAdmin) {
      await answerCallback(env, cq.id, '这个按钮只对管理员开放');
      return;
    }
    // 新格式 m:set:<slot>:<msgId> / m:ask:<slot>:<msgId> / 平台卡 m:set:<slot>:<plat>:<msgId>
    // 老卡片是 m:set:<msgId>，按 7obu 处理
    const parts = data.split(':');
    const legacy = parts.length === 3;
    const slotKey = legacy ? '7obu' : parts[2];
    const plat = parts.length === 5 ? parts[3] : null;
    const msgId = Number(legacy ? parts[2] : parts[plat ? 4 : 3]);
    const slot = await slotByKey(env, slotKey);
    if (!slot || !Number.isFinite(msgId) || msgId <= 0) {
      await answerCallback(env, cq.id, '这个按钮过期了');
      return;
    }
    if (plat && !(MODIFIED_PLATS[plat] && (slot.plats || []).includes(plat))) {
      await answerCallback(env, cq.id, '这个平台还没开');
      return;
    }
    // 点按钮的人必须是发这条包的人。这张卡是 ephemeral 只发本人，但按钮 data 是固定的，
    // 少这一道就等于「谁点到谁就是作者」——而作者身份会进按 id 的名单。
    // m:ask 是管理员替他认，上面已经用 isAdmin 拦过，不受这里影响。
    if (data.startsWith('m:set:')) {
      try {
        const packOwner = await env.STATS.get(`modified-pend:${msgId}`);
        if (packOwner && String(packOwner) !== String(who.id)) {
          await answerCallback(env, cq.id, '这个按钮只对发这条包的人开放');
          return;
        }
      } catch { /* 读不到就按老卡片放行，别把正常确认卡住 */ }
    }
    // 已经指着这条了就别再来一遍：不改 KV、不给你发通知，只把卡片说清楚
    const before = plat
      ? ((await readModifiedPlatMap(env))[`${slotKey}:${plat}`] || null)
      : ((await readModifiedMap(env))[slotKey] || null);
    if (before && Number(before.msgId) === Number(msgId)) {
      await answerCallback(env, cq.id, '已经是这条了');
      const seenChat = (cq.message && cq.message.chat && cq.message.chat.id) || chat.id;
      const seenId = cq.message && cq.message.message_id;
      if (seenId) {
        await editCard(env, seenChat, seenId, [
          '✅ 这条早就换上了',
          '',
          `「${plat ? `${slot.who} ${(MODIFIED_PLATS[plat] || {}).label || plat}` : slot.label}」现在指的就是这条：`,
          before.url || groupMessageUrl(msgId),
          '',
          '这次没做任何改动，也不会再发通知。',
        ].join('\n'), null);
      }
      return;
    }
    await answerCallback(env, cq.id, '换上了');
    const saidFile = ((cq.message && cq.message.text) || '').match(/文件名：(.+)/);
    const byAdmin = data.startsWith('m:ask:');
    // 两种确认都把人记进白名单：作者本人认，或者你替他认——你认了就别再反复打扰你
    const record = plat
      ? await applyModifiedPlat(env, slot.key, plat, msgId, who, saidFile ? saidFile[1].trim() : '', true)
      : await applyModified(env, slot.key, msgId, who, saidFile ? saidFile[1].trim() : '', true);
    const cardChat = (cq.message && cq.message.chat && cq.message.chat.id) || chat.id;
    const cardId = cq.message && cq.message.message_id;
    const platLabel = plat ? (MODIFIED_PLATS[plat] || {}).label || plat : '';
    const doneTarget = plat ? `${slot.who} ${platLabel}` : slot.who;
    const doneText = [
      '✅ 已经换上了',
      '',
      `群友再点「🧩 群友二改版」，「${doneTarget}」那个按钮就指向这条：`,
      record.url,
      '',
      plat
        ? `「${slot.label}」（iOS 那条）没动，安卓和 Windows 各走各的。`
        : (byAdmin
          ? `也把他记成了「${slot.who}」的作者：以后他发新版我直接问他本人，不再打扰你。`
          : '以后你再发新版安装包，我会先问你一句，你点一下就换，不用管。'),
    ].join('\n');
    const edited = cardId ? await editCard(env, cardChat, cardId, doneText, null) : false;
    if (!edited && who.id) await sendMessage(env, String(who.id), doneText, false, null, null);
    if (env.ADMIN_CHAT_ID && String(who.id) !== String(env.ADMIN_CHAT_ID)) {
      // 这是被动通知，别带后台键盘——每来一条就把整块按钮重新推一遍，屏幕全是重复的
      await sendMessage(env, String(env.ADMIN_CHAT_ID), [
        '🧩 二改版链接已更新',
        '',
        `${record.fromName || '作者'} 自己确认了「${plat ? `${slot.who} ${platLabel}` : slot.who}」的新版：${record.url}`,
        '群友面板那个按钮已经指过去，置顶卡不用重发。',
      ].join('\n'), false, null, null);
    }
    return;
  }

  // 后台按钮（a:*）、日志明细（l:*）、群友卡预览（g:*）只在管理员私聊里生效
  if (data.startsWith('a:') || data.startsWith('l:') || data.startsWith('g:') || data.startsWith('v:')) {
    if (!env.ADMIN_CHAT_ID || String(userId) !== String(env.ADMIN_CHAT_ID)) {
      await answerCallback(env, cq.id, '这个按钮只对管理员开放');
      return;
    }
    const adminChat = String((chat && chat.id) || userId);

    // 消息预览：机器人会发的每一句，按真实形态发到这里/群里，只有你能看见
    if (data.startsWith('v:')) {
      // 面板按钮是消息固化下来的：先把它刷成当前清单，新加的卡才不会看不见
      await syncPreviewPanel(env, cq);
      const item = PREVIEW_BY_ID[data.slice(2)];
      if (!item) {
        await answerCallback(env, cq.id, '这条预览没了，重开面板');
        return;
      }
      let text = '';
      let kb = null;
      if (typeof item.build === 'function') {
        // 整张卡交给生成函数（二改面板这类要读 KV 且文案与键盘成套）
        const built = await item.build(env);
        if (!built) {
          await answerCallback(env, cq.id, '这张现在拿不到数据，可能是作者还没发过包');
          return;
        }
        text = built.text;
        kb = built.kb || null;
      } else {
        text = await item.text(env);
        kb = typeof item.kb === 'function'
          ? await item.kb(env)
          : item.kb === 'panel' ? PANEL_KEYBOARD
            : item.kb === 'admin' ? await backKb(env)
              : item.kb === 'donate' ? DONATE_KB
                : item.kb === 'modified' ? await modifiedKb(env) : null;
      }
      let ok = false;
      if (item.where === 'private') {
        ok = await sendMessage(env, adminChat, text, false, null, kb);
      } else if (item.where === 'photo') {
        ok = await sendDonate(env, adminChat);
      } else {
        const groupId = await groupChatId(env);
        ok = Boolean(groupId) && await sendEphemeral(env, groupId, userId, text, kb);
        if (!ok) ok = await sendMessage(env, adminChat, `${text}\n\n（群里发不出去，先私发你看）`, false, null, kb);
      }
      await answerCallback(env, cq.id, ok ? '就是这条' : '没发出去，重试一次');
      return;
    }

    await answerCallback(env, cq.id, null);
    if (data.startsWith('l:')) {
      const view = data.slice(2);
      const kb = view === 'all' ? LOG_BACK_KEYBOARD : LOG_KEYBOARD;
      for (const part of await logText(env, view)) {
        await sendMessage(env, adminChat, part, false, null, kb);
      }
      return;
    }
    const action = data.slice(2);
    let body = null;
    if (action === 'status') body = await statusText(env);
    else if (action === 'plugins') body = await pluginsText();
    else if (action === 'source') body = await sourceText();
    else if (action === 'install') body = installText();
    else if (action === 'coda') body = codaText();
    else if (action === 'diag') {
      // 就地刷新那张卡：自检最常连点，每点一次都新发一条的话屏幕上全是历史报告
      await swapPanel(env, cq, adminChat, await diagText(env), DIAG_KEYBOARD);
      await answerCallback(env, cq.id, null);
      return;
    }
    else if (action === 'fixhook') {
      await swapPanel(env, cq, adminChat, await resetWebhook(env, false), DIAG_KEYBOARD);
      await answerCallback(env, cq.id, '重挂完了');
      return;
    }
    else if (action === 'fixhookdrop') {
      // 清积压会把「已经派过来、还没接手」的更新一起丢掉，里面可能有群友刚发的投稿。先问一句。
      await swapPanel(env, cq, adminChat, [
        '🧹 确认清空积压并重挂钩子？',
        '',
        '会丢掉：Telegram 已经派过来、机器人还没接手的那批更新——里面可能有群友这几分钟刚发的投稿。',
        '不会动：群里已有的消息、已经转进 GitHub 的投稿、插件源。',
        '',
        '如果只是想修好「群友发消息没反应」，点上面「🔧 只重挂钩子」就够了，不用清积压。',
      ].join('\n'), {
        inline_keyboard: [
          [{ text: '✅ 确认清空并重挂', callback_data: 'a:fixhookdrop2' }],
          [{ text: '↩️ 只重挂，不清', callback_data: 'a:fixhook' }],
        ],
      });
      await answerCallback(env, cq.id, null);
      return;
    }
    else if (action === 'fixhookdrop2') {
      const report = await resetWebhook(env, true);
      await swapPanel(env, cq, adminChat, `${report}\n\n（只丢掉排队没送进来的旧更新，群里已有的消息不受影响）`, DIAG_KEYBOARD);
      await answerCallback(env, cq.id, '清空积压并重挂完成');
      return;
    }
    else if (action === 'donate') {
      const sent = await sendDonate(env, adminChat);
      if (!sent) await sendMessage(env, adminChat, '二维码没发出去，图床可能抽风，稍后再点一次。');
      await answerCallback(env, cq.id, null);
      return;
    }
    else if (action === 'more') {
      await swapPanel(env, cq, adminChat, [
        '🧰 更多',
        '',
        '不常点的都收在这儿，省得首屏铺九行：',
        '· 📊 状态 —— 跟了几个上游、上轮几点跑的',
        '· 👀 预览消息 —— 机器人会发的每一句，按真实形态发一遍',
        '· 🧩 二改版指向 —— 群友点「二改版」时按钮指向哪条消息',
        '',
        '「⬅️ 回后台面板」在最后一行。',
      ].join('\n'), ADMIN_MORE_KEYBOARD);
      await answerCallback(env, cq.id, null);
      return;
    }
    else if (action === 'spam') {
      // 拦截状态独立成卡：以前只有 /广告 命令能看，面板上完全看不见今天有没有在拦人
      await swapPanel(env, cq, adminChat, await spamStatusText(env), spamKb(await spamOff(env)));
      await answerCallback(env, cq.id, null);
      return;
    }
    else if (action === 'spamrule') {
      await swapPanel(env, cq, adminChat, spamRuleText(), spamKb(await spamOff(env)));
      await answerCallback(env, cq.id, null);
      return;
    }
    else if (action === 'spamon' || action === 'spamoff') {
      const toOff = action === 'spamoff';
      const switched = await spamSwitch(env, toOff);
      if (!switched) {
        // 写不进 KV 就别嘴上说「已关」——那是最危险的一种撒谎
        await swapPanel(env, cq, adminChat, '⚠️ 这次没改成（多半是 KV 写入额度今天用完），过一会儿再点一次。', spamKb(await spamOff(env)));
        await answerCallback(env, cq.id, '没改成');
        return;
      }
      await swapPanel(env, cq, adminChat, await spamStatusText(env), spamKb(toOff));
      await answerCallback(env, cq.id, toOff ? '已关掉拦截' : '已打开拦截');
      return;
    }
    else if (action === 'inbox') {
      // 待审投稿原来只有 /待审 一条命令能进，面板上完全没入口
      const inbox = await reviewInbox(env);
      await swapPanel(env, cq, adminChat, inbox.text, inbox.keyboard);
      await answerCallback(env, cq.id, null);
      return;
    }
    else if (action === 'preview') {
      await swapPanel(env, cq, adminChat, PREVIEW_TEXT, previewListKeyboard());
      return;
    }
    else if (action === 'pin') {
      const report = await repostGroupEntry(env);
      await swapPanel(env, cq, adminChat, report, await backKb(env));
      await answerCallback(env, cq.id, report.startsWith('📌') ? '已重发到群里' : '没发出去');
      return;
    }
    else if (action === 'mod') {
      const map = await readModifiedMap(env);
      const hasAny = Object.keys(map).length > 0;
      // 文本里的 https 链接方便你复制，但点了会开浏览器；按钮才是直达消息
      const slots = await readModifiedSlots(env);
      const rows = [];
      for (const slot of slots) {
        const item = map[slot.key];
        const msgId = (item && item.msgId) || Number(String(slot.defaultUrl || '').split('/').pop());
        if (!msgId) continue;
        rows.push([{ text: `👀 直接打开 ${slot.who} 这条`, url: msgDeepLink(msgId) }]);
      }
      if (hasAny) rows.push([{ text: '↩️ 全部恢复默认', callback_data: 'a:modreset' }]);
      rows.push([{ text: '⬅️ 回后台面板', callback_data: 'a:panel' }]);
      await swapPanel(env, cq, adminChat, await modifiedStatusText(env), { inline_keyboard: rows });
      await answerCallback(env, cq.id, null);
      return;
    }
    else if (action === 'modreset') {
      // 一键清掉所有指向和「认下的作者」是破坏性的：点错一次，作者得重新认一遍。先问一句。
      await swapPanel(env, cq, adminChat, [
        '↩️ 确认全部恢复默认？',
        '',
        '会清掉：每条二改版现在指向哪条消息、以及你认下过的作者。',
        '不会动：群里的消息、插件包、索引清单，一个都不删。',
        '清完回到写死的那两条默认链接，群友点「🧩 群友二改版」照样能打开。',
      ].join('\n'), {
        inline_keyboard: [
          [{ text: '✅ 确认恢复默认', callback_data: 'a:modreset2' }, { text: '↩️ 算了，先看看', callback_data: 'a:mod' }],
        ],
      });
      await answerCallback(env, cq.id, null);
      return;
    }
    else if (action === 'modreset2') {
      let done = false;
      try {
        // 指向和「认下的作者」一起清：恢复默认就是这条线从头再来
        await env.STATS.delete(MODIFIED_MSG_KEY);
        await env.STATS.delete(MODIFIED_AUTHOR_KEY);
        await env.STATS.delete(MODIFIED_PLAT_KEY);
        done = true;
      } catch { done = false; }
      await swapPanel(env, cq, adminChat, done
        ? [
          '↩️ 已全部恢复默认',
          '',
          ...MODIFIED_SLOTS.map((slot) => `${slotLabel(slot.who, slot.key)} → ${slot.defaultUrl}`),
          '新增的作者按钮也一起清掉了，面板回到上面这两行。',
          '',
          '（KV 有最长 60 秒的生效延迟，稍等一下就是新的了）',
        ].join('\n')
        : '⚠️ 这次没改成（多半是 KV 写入额度今天用完），过一会儿再点一次。', await backKb(env));
      await answerCallback(env, cq.id, done ? '已恢复默认' : '没改成');
      return;
    }
    else if (action === 'pause' || action === 'resume') {
      const toPause = action === 'pause';
      let written = false;
      try {
        await env.STATS.put('meta:intake', toPause ? 'paused' : 'on', { expirationTtl: 60 * 60 * 24 * 30 });
        written = (await env.STATS.get('meta:intake')) === (toPause ? 'paused' : 'on');
      } catch { written = false; }
      if (!written) {
        // 免费额度用完时 KV 写不进去。别嘴上说「已暂停」实际照转，直接说实话
        await swapPanel(env, cq, adminChat, [
          '⚠️ 这次没改成功',
          '',
          '原因是云端的 KV 写入额度今天用完了（免费版每天 1000 次，UTC 0 点复位，约等于北京时间 08:00）。',
          toPause ? '所以收件还是正常状态，没暂停。' : '所以收件本来就是正常的，不用恢复。',
          '',
          '额度回来之后再点一次就好。',
        ].join('\n'), await backKb(env));
        await answerCallback(env, cq.id, '额度用完，没改成');
        return;
      }
      const text = toPause
        ? ['⏸ 收件已暂停', '',
          '现在群里有人发插件包，机器人只记一笔，不会转发 GitHub，源不会变。',
          '恢复点面板最下面「▶️ 恢复收件」。',
          '注意：暂停期间发来的包不会自动补，恢复后让对方重发一次。'].join('\n')
        : ['▶️ 收件已恢复', '', '群里再有人投稿，会照常转发、核对、更新源。'].join('\n');
      await swapPanel(env, cq, adminChat, text, adminKeyboard(toPause));
      await answerCallback(env, cq.id, toPause ? '已暂停收件' : '已恢复收件');
      return;
    }
    else if (action === 'run' || action === 'run_y') {
      for (const part of await feedText(env, action === 'run_y' ? '昨天' : '')) {
        await sendMessage(env, adminChat, part, false, null, RUN_KEYBOARD);
      }
      return;
    }
    else if (action === 'run_last') {
      for (const part of await logText(env)) {
        await sendMessage(env, adminChat, part, false, null, RUN_KEYBOARD);
      }
      return;
    }
    else if (action === 'ghfail') {
      await swapPanel(env, cq, adminChat, await githubFailText(env), RUN_KEYBOARD);
      await answerCallback(env, cq.id, null);
      return;
    }
    else if (action === 'appeals') {
      await swapPanel(env, cq, adminChat, await appealsText(env), appealBoardKb(await appealLogAll(env)));
      await answerCallback(env, cq.id, null);
      return;
    }
    else if (action === 'appealnotice') {
      // 封完一批之后补一条全群可见的说明：已封的人看不到，但还在群里的朋友能转给他
      const posted = await postAppealNotice(env);
      await answerCallback(env, cq.id, posted ? '已在群里发了' : '没发出去');
      if (!posted) {
        await swapPanel(env, cq, adminChat, '⚠️ 那条群消息没发出去（可能没发消息权限，或群 ID 不对）。过一会儿再点一次。', await backKb(env));
      }
      return;
    }
    else if (action === 'rules') {
      await swapPanel(env, cq, adminChat, await ruleText(env), ruleKb(await spamCustomRules(env)));
      await answerCallback(env, cq.id, null);
      return;
    }
    else if (action === 'csv') {
      await answerCallback(env, cq.id, '正在导出…');
      const dump = await spamCasesCsv(env);
      if (!dump.count) {
        await swapPanel(env, cq, adminChat, '📤 现在没有可导出的处罚记录（档案只留 30 天，过期的已经清掉了）。', await backKb(env));
        return;
      }
      const stamp = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
      const sent = await sendCsvDocument(
        env, adminChat, `处罚记录-${stamp}.csv`, dump.csv,
        `📤 处罚记录 ${dump.count} 条${dump.truncated ? '（KV 一次最多列 200 条，可能没导全）' : ''}`,
      );
      if (!sent) {
        await swapPanel(env, cq, adminChat, '⚠️ 文件没发出去（Telegram 接口报错），过一会儿再点一次。', await backKb(env));
      }
      return;
    }
    else if (action === 'unbanall') {
      const info = await unbanAllText(env);
      const kb = info.ids.length
        ? {
          inline_keyboard: [[
            { text: `🗑 确认全解（${info.ids.length} 人）`, callback_data: 'ua:yes' },
            { text: '⬅️ 算了，别解', callback_data: 'ua:no' },
          ]],
        }
        : { inline_keyboard: [[{ text: '⬅️ 回后台面板', callback_data: 'a:panel' }]] };
      await swapPanel(env, cq, adminChat, info.text, kb);
      await answerCallback(env, cq.id, null);
      return;
    }
    else if (action === 'weekly') {
      const report = await weeklyReportText(env);
      await swapPanel(env, cq, adminChat, report.text, {
        inline_keyboard: [
          [{ text: '📋 申诉记录', callback_data: 'a:appeals' }, { text: '📤 导出CSV', callback_data: 'a:csv' }],
          [{ text: '⬅️ 回后台面板', callback_data: 'a:panel' }],
        ],
      });
      await answerCallback(env, cq.id, null);
      return;
    }
    else if (action === 'panel') {
      await swapPanel(env, cq, adminChat, await adminPanelText(env), await backKb(env));
      await answerCallback(env, cq.id, null);
      return;
    }
    else if (action === 'log' || action === 'feed_y' || action === 'feed') {
      // 老消息上的按钮：统一并到「运行记录」，不再单独维护
      const arg = action === 'log' ? 'last' : action === 'feed_y' ? '昨天' : '';
      const parts = arg === 'last' ? await logText(env) : await feedText(env, arg);
      for (const part of parts) await sendMessage(env, adminChat, part, false, null, RUN_KEYBOARD);
      return;
    } else if (action === 'sync') {
      const ok = await triggerSync(env);
      body = ok
        ? '🔄 核对已开始，有新版我直接收进来，20~60 秒后把结果发你。'
        : '⚠️ 没启动成功（GitHub 令牌或工作流有问题），点「🩺 自检」看一眼。';
    }
    if (!body) {
      await swapPanel(env, cq, adminChat, await adminPanelText(env), await backKb(env));
      await answerCallback(env, cq.id, '这个按钮过期了，面板已重发');
      return;
    }
    await swapPanel(env, cq, adminChat, body, await backKb(env));
    return;
  }

  if (!kind || !userId || !chat) {
    await answerCallback(env, cq.id, '这张卡过期了，发「菜单」再拿一份');
    return;
  }

  const card = await cardPayload(kind, env);

  // 赞助卡是图片：私聊发给他本人（群里发图必然公开，没有「仅他可见的图」这种东西）
  if (kind === 'donate') {
    const replyTo = cq.message && cq.message.message_id ? cq.message.message_id : null;
    if (chat.type === 'private') {
      const sent = await sendDonate(env, String(chat.id), null);
      if (!sent) await sendMessage(env, String(chat.id), DONATE_TEXT, false, null, PANEL_KEYBOARD);
      await answerCallback(env, cq.id, sent ? null : '发图失败，先看文字说明');
      return;
    }
    const sentPrivate = await sendDonate(env, String(userId), null);
    const ephHint = cardHint(cq.message);
    if (sentPrivate) {
      await replyGroupCard(env, chat.id, userId, { text: DONATE_DM_OK, kb: PANEL_KEYBOARD }, ephHint);
      await answerCallback(env, cq.id, '已私发');
      return;
    }
    // 没跟机器人私聊过：Telegram 不允许机器人主动开私聊，图发不过去，只能先给他本人一条文字 + 领码按钮
    await replyGroupCard(env, chat.id, userId, { text: DONATE_FALLBACK, kb: DONATE_KB }, ephHint);
    await answerCallback(env, cq.id, '点「💬 领收款码」按开始，两张码就发你');
    return;
  }

  if (chat.type === 'private') {
    // 私聊也是原地改：连点几下只留一张卡，屏幕不被一叠历史卡糊住
    await replyPrivateCard(env, chat.id, (cq.message || {}).message_id, card);
    await answerCallback(env, cq.id, null);
    return;
  }

  // 群内这张卡是 ephemeral：只有他一个人看得见，所以能就地翻，不打扰别人。
  // 回调偶尔不带 message（老客户端，或者那张卡已经被顶掉了），用上次发卡时记下的位置顶上，不花 KV
  await replyGroupCard(env, chat.id, userId, card, cardHint(cq.message));
  await answerCallback(env, cq.id, null);
}

const HINT_LINGER = 20;

/**
 * 群内「只有他自己看得到」的消息（Bot API 10.2 的 ephemeral message）。
 * 机器人是群管理员，所以随时可发，不要求他刚点过按钮。
 *
 * 返回值：成功给 ephemeral_message_id（数字，>1），失败给 0。
 * 老调用方都按真假判断（`if (await sendEphemeral(...))`），数字照样是真值。
 * 极少数情况 Telegram 回了 200 却没带 id，那时给 1（只表示「发出去了」），别拿它去改卡。
 */
async function sendEphemeral(env, chatId, userId, text, keyboard = null) {
  if (!chatId || !userId) return 0;
  const response = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      disable_web_page_preview: true,
      ephemeral_message_parameters: { receiver_user_id: userId },
      ...(keyboard ? { reply_markup: keyboard } : {}),
    }),
  });
  const raw = await response.text();
  if (!response.ok) {
    console.error('ephemeral 发送失败', response.status, raw);
    return 0;
  }
  try {
    const payload = JSON.parse(raw);
    if (payload && payload.ok === false) {
      console.error('ephemeral 被拒', payload.description || raw);
      return 0;
    }
    // 这种消息的 message_id 恒为 0，真身是 ephemeral_message_id。
    // 改它、删它都得连 receiver_user_id 一起给，所以两个值都要留着。
    const result = (payload && payload.result) || {};
    return Number(result.ephemeral_message_id) || 1;
  } catch {
    return 1;
  }
}

/**
 * 原地改一条已有的 ephemeral 卡（官方专用方法，Bot API 10.2 起）。
 * 注意：这不是 editMessageText——那个按 message_id 找消息，而 ephemeral 的 message_id 恒为 0，
 * 拿 0 去改必然 400。改这条必须给齐 chat_id + receiver_user_id + ephemeral_message_id。
 * 卡过期、被顶掉、或他刚换了设备时可能改不动，调用方要留一条「发新的」的退路。
 */
async function editEphemeralCard(env, chatId, uid, ephId, text, keyboard) {
  if (!chatId || !uid || !ephId) return false;
  const body = {
    chat_id: chatId,
    receiver_user_id: uid,
    ephemeral_message_id: ephId,
    text,
    link_preview_options: { is_disabled: true },
  };
  if (keyboard !== undefined && keyboard !== null) body.reply_markup = keyboard;
  const response = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/editEphemeralMessageText`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    console.error('editEphemeralMessageText 失败', response.status, await response.text());
    return false;
  }
  return true;
}

/** 撤掉一条 ephemeral 卡（官方专用方法）。普通 deleteMessage 删不掉它，会 400 message not found */
async function deleteEphemeralCard(env, chatId, uid, ephId) {
  if (!chatId || !uid || !ephId) return false;
  const response = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/deleteEphemeralMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, receiver_user_id: uid, ephemeral_message_id: ephId }),
  });
  if (!response.ok) {
    console.error('deleteEphemeralMessage 失败', response.status, await response.text());
    return false;
  }
  return true;
}

/** 记住「某人在某个群里的那张卡」在哪，好让下次点按钮原地改它（边缘缓存，零 KV） */
const EPH_CARD_PREFIX = 'ephcard:';
const EPH_CARD_TTL = 15 * 60;
// 位置两级记：isolate 内存（同机房连续点击必中）+ 边缘缓存（跨 isolate 兜底）。
// 先前只有边缘缓存，换机房就丢位置、只能再发一张新卡，用户看到的就是「怎么又新发了」。
const EPH_CARD_MEMO = new Map();
const EPH_CARD_MEMO_MAX = 400;
function ephMemoSet(key, id) {
  EPH_CARD_MEMO.delete(key);
  EPH_CARD_MEMO.set(key, id);
  if (EPH_CARD_MEMO.size > EPH_CARD_MEMO_MAX) EPH_CARD_MEMO.delete(EPH_CARD_MEMO.keys().next().value);
}
function ephMemoGet(key) {
  return Number(EPH_CARD_MEMO.get(key)) || 0;
}

function ephCardKey(chatId, uid) {
  return `${EPH_CARD_PREFIX}${chatId}:${uid}`;
}

/**
 * 群友点按钮后给他的那张卡：能在原地改就原地改，改不动才发新的。
 * 一张卡从头翻到尾，群里就不会堆起一串「只有他一个人看得见」的历史卡。
 * 返回 'edited' / 'new' / 'dm'，出问题时好定位走的是哪条路。
 */
async function replyGroupCard(env, chatId, uid, card, ephIdHint = 0) {
  const placeKey = ephCardKey(chatId, uid);
  const hint = Number(ephIdHint) || 0;
  // 负数 = 他是从群里那张公开卡点进来的：那张卡不能改（改全群都变），旧的那张只对他可见的卡
  // 也不再翻出来给他看 —— 他要的是「现在这张卡」，所以新发一张，并把上一张删掉，屏幕上仍然只有一张
  if (hint < 0) {
    const stale = ephMemoGet(placeKey) || Number(await recall(placeKey)) || 0;
    const fresh = Number(await sendEphemeral(env, chatId, uid, card.text, card.kb)) || 0;
    if (fresh) {
      if (fresh > 1) {
        ephMemoSet(placeKey, fresh);
        await rememberValue(placeKey, fresh, EPH_CARD_TTL);
        if (stale > 1) await deleteEphemeralCard(env, chatId, uid, stale);
      }
      return 'new';
    }
    await sendMessage(env, String(uid), card.text, false, null, card.kb);
    return 'dm';
  }
  const ephId = hint > 0 ? hint : (ephMemoGet(placeKey) || Number(await recall(placeKey)) || 0);
  if (ephId && await editEphemeralCard(env, chatId, uid, ephId, card.text, card.kb)) {
    ephMemoSet(placeKey, ephId);
    await rememberValue(placeKey, ephId, EPH_CARD_TTL);
    return 'edited';
  }
  // 没卡可改（第一次点、卡过期了、换机房丢了位置）就发一张新的，顺手记下位置
  const sent = Number(await sendEphemeral(env, chatId, uid, card.text, card.kb)) || 0;
  if (sent) {
    // 1 只代表「发出去了没带回 id」，那种别记，记了下次也改不动
    if (sent > 1) {
      ephMemoSet(placeKey, sent);
      await rememberValue(placeKey, sent, EPH_CARD_TTL);
    }
    return 'new';
  }
  await sendMessage(env, String(uid), card.text, false, null, card.kb);
  return 'dm';
}

/** 私聊里的同类卡：私聊消息是真 id，直接 editMessageText 原地改，别刷屏 */
async function replyPrivateCard(env, chatId, messageId, card) {
  const mid = Number(messageId) || 0;
  const edited = mid ? await editCard(env, String(chatId), mid, card.text, card.kb) : false;
  if (!edited) await sendMessage(env, String(chatId), card.text, false, null, card.kb);
  return edited ? 'edited' : 'new';
}

/** 删掉群里的一条消息（需要机器人是管理员且有删除消息权限） */
async function deleteMessage(env, chatId, messageId) {
  if (!chatId || !messageId) return false;
  const response = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/deleteMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, message_id: messageId }),
  });
  if (!response.ok) {
    console.error('deleteMessage 失败', response.status, await response.text());
    return false;
  }
  return true;
}

// ---------------- 群友随口问「插件源在哪」 ----------------

// 名词：必须出现，否则一律不认（这是防误判的第一道闸）
const SOURCE_NOUNS = ['插件源', '订阅源', '插件源链接', '插件源地址', '源的地址'];
// 索要意图词：和名词同时出现才算「强命中」
const ASK_WORDS = ['在哪', '哪里', '哪儿', '上哪', '怎么加', '怎么添加', '怎么弄', '怎么用', '咋加', '咋弄',
  '如何加', '如何添加', '求', '有没有', '找不到', '没找到', '谁有', '给个', '发个', '入口', '地址', '链接'];
// 反向词：出现这些基本是在讨论「更新/故障/音源」等，不是在问地址
const NEGATIVE_WORDS = ['更新', '挂了', '失效', '报错', '删了', '跑路', '封了', '源码', '音源',
  '资源', '用不了', '打不开', '加载不', '是不是'];

// 群里有人随口问「插件源在哪」时回的也是这一份：和发「插件源」拿到的完全一致，
// 免得两个入口两套说法（之前这里还写着 jsDelivr，早就不用了）
function sourceBrief() {
  return sourceText();
}

/** 只靠规则判断：返回 'strong' / 'weak' / null。拿不准就 null。 */
function matchSourceAsk(message) {
  const raw = (message.text || message.caption || '').trim();
  if (!raw || raw.startsWith('/')) return null;
  const text = raw.toLowerCase();
  if (!SOURCE_NOUNS.some((w) => text.includes(w))) return null;
  if (NEGATIVE_WORDS.some((w) => text.includes(w))) return null;
  // 明确在跟某个人说话（@别人 / 引用）就别插话；@ 机器人自己不算，那是直接点名问它
  const entities = message.entities || message.caption_entities || [];
  const foreignMention = entities
    .filter((e) => e.type === 'mention' || e.type === 'text_mention')
    .some((e) => {
      if (e.type === 'text_mention') {
        const name = String(((e.user || {}).username) || '').toLowerCase();
        return name !== BOT_USERNAME;
      }
      const slice = raw.slice(e.offset, e.offset + e.length).toLowerCase();
      return slice !== `@${BOT_USERNAME}`;
    });
  if (foreignMention) return null;
  if (text.split(`@${BOT_USERNAME}`).join('').includes('@')) return null;
  const len = [...raw].length;
  if (len > 60) return null;
  if (ASK_WORDS.some((w) => text.includes(w)) && len <= 40) return 'strong';
  // 短到只剩一个问号在问（「插件源？」）也算明白的索要
  if (/[?？]/.test(raw) && len <= 12) return 'strong';
  if (/[?？]|吗$|呢$|么$/.test(raw)) return 'weak';
  return null;
}

/**
 * 强命中直接用；弱命中（只带问号、没有明显索要词）交给模型二次确认。
 * 没接模型时弱命中一律不搭理 —— 宁可漏答，也不在群里乱插话。
 */
const INTENT_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
// 一天里问到第几次，私聊提你一句「该把入口加进置顶了」

const INTENT_SYSTEM = [
  '你在看一个 Coda 音乐播放器插件群的聊天。判断这条消息是不是「想要插件源地址 / 想知道插件源在哪找、怎么添加」。',
  'YES：想让别人给他插件源地址，问在哪、怎么加、有没有、求一个。',
  'NO：在讨论插件源本身（重要性、可靠性、是否收费、是否官方、更新没更新、挂了没）、在跟某个具体的人说话、跟插件源无关。',
  '只回答 YES 或 NO。',
].join('\n');

// 几个例子比长篇规则管用，尤其能压住「插件源会收费吗」这类
const INTENT_EXAMPLES = [
  ['插件源吗', 'YES'],
  ['插件源怎么加', 'YES'],
  ['插件源会收费吗', 'NO'],
  ['插件源是官方那个吗', 'NO'],
];

async function classifyAsk(env, text, model = INTENT_MODEL) {
  if (!env.AI) return { supported: false, yes: false, raw: null };
  try {
    const result = await env.AI.run(model, {
      messages: [
        { role: 'system', content: INTENT_SYSTEM },
        ...INTENT_EXAMPLES.map(([q, a]) => [
          { role: 'user', content: `消息：「${q}」` },
          { role: 'assistant', content: a },
        ]).flat(),
        { role: 'user', content: `消息：「${String(text || '').slice(0, 120)}」` },
      ],
      max_tokens: 4,
    });
    const raw = String((result && result.response) || '').trim();
    return { supported: true, yes: /^\s*yes/i.test(raw), raw };
  } catch (error) {
    console.error('意图判别失败', error && error.message);
    return { supported: true, yes: false, raw: null, error: String((error && error.message) || error) };
  }
}

async function sourceAskKind(message, env) {
  const decision = await decideAsk(message, env);
  return decision.final;
}

/** 一次判断的完整结果：规则怎么说、模型怎么说、最后要不要回 */
async function decideAsk(message, env) {
  const rule = matchSourceAsk(message);
  if (!rule) return { rule: null, final: null, ai: null };
  if (rule === 'strong') return { rule, final: 'strong', ai: null };
  const verdict = await classifyAsk(env, message.text || '');
  return { rule, final: verdict.yes ? 'weak' : null, ai: verdict.raw || null, aiError: verdict.error || null };
}

function jstDay(stamp) {
  const base = stamp === undefined ? Date.now() : Number(stamp);
  return new Date(base + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

function jstClock() {
  return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(11, 16);
}

/**
 * 有人问「插件源在哪」：只给他一个人发一张卡片，不在群里冒泡。
 * 如果是「确定就是在要插件源」的强命中，发完之后把他那条问句也删掉（别人本来也看不到答案，留着只是一句悬空提问）；
 * 弱命中（只有问号/呢、靠模型猜的）不动他的消息，宁可留痕也不误删正常聊天。
 * 十分钟内同一个人只发一次；实在发不出去就静默（绝不公开发）。
 */
async function answerSourceAsk(message, env, kind) {
  const chat = message.chat || {};
  const from = message.from || {};
  const userId = from.id;
  if (!userId) return;

  const key = `ask-source:${chat.id}:${userId}`;
  if (await cached(key)) return;
  await remember(key, 600);

  const body = await sourceBrief();
  const delivered = (await sendEphemeral(env, chat.id, userId, body, PANEL_KEYBOARD))
    || (await sendMessage(env, String(userId), body, false, null, PANEL_KEYBOARD)); // 私聊也算安静，发不出去就算了

  if (delivered && kind === 'strong' && message.message_id) {
    await deleteMessage(env, chat.id, message.message_id);
  }
}

/**
 * 有人问「支不支持 CarPlay」：这是群里被问烂的同一件事，统一给这份说明，不在群里公开回。
 * 只认「提到 CarPlay + 明显在问支持/适配」的短句；单纯提到 CarPlay 聊两句、或在讨论报错，不插话。
 */
const CARPLAY_Q_WORDS = ['支持', '适配', '能用', '可用', '能不能', '可不可以', '有没有', '行不行',
  '可以吗', '会不会', '什么时候', '何时', '后续', '以后', '吗', '呢', '?', '？'];

function matchCarPlayAsk(message) {
  const raw = (message.text || message.caption || '').trim();
  if (!raw || raw.startsWith('/')) return null;
  const text = raw.toLowerCase();
  const hasNoun = text.includes('carplay') || text.includes('car play')
    || (text.includes('车机') && /支持|适配|能不能|可不可以|能用|可用|行不行|吗|呢|？|\?/.test(text));
  if (!hasNoun) return null;
  const len = [...raw].length;
  if (len > 60) return null;
  // 明确在跟别人说话就别接（@ 机器人自己不算）
  const entities = message.entities || message.caption_entities || [];
  const foreignMention = entities
    .filter((e) => e.type === 'mention' || e.type === 'text_mention')
    .some((e) => {
      if (e.type === 'text_mention') {
        const name = String(((e.user || {}).username) || '').toLowerCase();
        return name !== BOT_USERNAME;
      }
      const slice = raw.slice(e.offset, e.offset + e.length).toLowerCase();
      return slice !== `@${BOT_USERNAME}`;
    });
  if (foreignMention) return null;
  if (!CARPLAY_Q_WORDS.some((w) => text.includes(w))) return null;
  return 'strong';
}

/** 只给他本人发一份 CarPlay 说明，然后把那条问句删掉（别人看不到答案，留着只是一句悬空提问） */
async function answerQuietAsk(message, env, keyPrefix, text, kind, kb) {
  const chat = message.chat || {};
  const userId = (message.from || {}).id;
  if (!userId) return;

  const key = `${keyPrefix}:${chat.id}:${userId}`;
  if (await cached(key)) return;
  await remember(key, 600);

  const delivered = (await sendEphemeral(env, chat.id, userId, text, kb || PANEL_KEYBOARD))
    || (await sendMessage(env, String(userId), text, false, null, kb || PANEL_KEYBOARD));

  if (delivered && kind === 'strong' && message.message_id) {
    await deleteMessage(env, chat.id, message.message_id);
  }
}

async function answerCarPlayAsk(message, env, kind) {
  return answerQuietAsk(message, env, 'ask-carplay', CARPLAY_TEXT, kind);
}

// 灵动岛：问「能不能跳」「怎么设置」「跳不过去」都算，同一套只给本人看的处理
const ISLAND_Q_WORDS = ['跳转', '跳不', '不跳', '无法', '不能', '支持', '适配', '怎么', '如何',
  '能不能', '可不可以', '有没有', '行不行', '可以吗', '会不会', '吗', '呢', '?', '？',
  '报错', '失败', '打不开', '没反应', '设置'];

function matchIslandAsk(message) {
  const raw = (message.text || message.caption || '').trim();
  if (!raw || raw.startsWith('/')) return null;
  const text = raw.toLowerCase();
  if (!text.includes('灵动岛') && !text.includes('dynamic island') && !text.includes('灵岛')) return null;
  if ([...raw].length > 60) return null;
  const entities = message.entities || message.caption_entities || [];
  const foreignMention = entities
    .filter((e) => e.type === 'mention' || e.type === 'text_mention')
    .some((e) => {
      if (e.type === 'text_mention') {
        const name = String(((e.user || {}).username) || '').toLowerCase();
        return name !== BOT_USERNAME;
      }
      const slice = raw.slice(e.offset, e.offset + e.length).toLowerCase();
      return slice !== `@${BOT_USERNAME}`;
    });
  if (foreignMention) return null;
  if (!ISLAND_Q_WORDS.some((w) => text.includes(w))) return null;
  return 'strong';
}

async function answerIslandAsk(message, env, kind) {
  return answerQuietAsk(message, env, 'ask-island', ISLAND_TEXT, kind);
}

// 音源：只认「在问音源文件在哪/怎么装」，聊音源插件好坏不插话
const AUDIO_ASK_WORDS = ['在哪', '哪里', '哪儿', '地址', '链接', '文件', '下载', '要', '求', '有没有',
  '谁有', '给我', '发个', '分享', '怎么加', '怎么装', '怎么用', '安装', '入口', '打不开', '找不到',
  '没找到', '怎么获取', '导入', '怎么导', '咋导', '怎么弄'];

function matchAudioAsk(message) {
  const raw = (message.text || message.caption || '').trim();
  if (!raw || raw.startsWith('/')) return null;
  const text = raw.toLowerCase();
  if (!AUDIO_NOUNS.some((w) => text.includes(w))) return null;
  if ([...raw].length > 60) return null;
  const entities = message.entities || message.caption_entities || [];
  const foreignMention = entities
    .filter((e) => e.type === 'mention' || e.type === 'text_mention')
    .some((e) => {
      if (e.type === 'text_mention') {
        const name = String(((e.user || {}).username) || '').toLowerCase();
        return name !== BOT_USERNAME;
      }
      const slice = raw.slice(e.offset, e.offset + e.length).toLowerCase();
      return slice !== `@${BOT_USERNAME}`;
    });
  if (foreignMention) return null;
  if (!AUDIO_ASK_WORDS.some((w) => text.includes(w))) return null;
  return 'strong';
}

async function answerAudioAsk(message, env, kind) {
  return answerQuietAsk(message, env, 'ask-audio', AUDIO_TEXT, kind, await audioListKeyboard(env));
}

// ---------------- 新人进群 ----------------

/** 欢迎卡：一句话说清 Coda 是什么，其余交给下面的按钮 */
function welcomeText() {
  return [
    '👋 欢迎来到 Coda Music',
    '',
    'Coda 是开源的原生 iOS / iPadOS / macOS 音乐客户端',
    '源码：github.com/Wow-CaiCai/Coda',
    '',
    '登录页空白就是还没装插件：点「🔗 插件源」加源，功能才会出现',
    '要听歌，再点「🎵 音源」',
    '',
    '💬 找 Coda 小助理帮忙',
    '',
    '群里或私聊发「菜单」',
    '或点下面按钮',
  ].join('\n');
}

const WELCOME_SEEN = new Map();
// 上一次没递到他手上（客户端太旧、群里不支持 ephemeral、他当场就退了）：
// 记一笔，他 20 分钟内再进来一次时补发 —— 「进群都发欢迎卡」不能卡在第一次没送出去上
const WELCOME_MISS = new Map();

/** 同一个人进群可能连发几条 chat_member，10 分钟内只欢迎一次，别刷屏也别重复耗接口 */
function welcomeOnce(chatId, userId) {
  const key = `${chatId}:${userId}`;
  const now = Date.now();
  const missed = WELCOME_MISS.get(key) || 0;
  const retry = missed && now - missed <= 20 * 60 * 1000;
  if (!retry && now - (WELCOME_SEEN.get(key) || 0) < 10 * 60 * 1000) return false;
  WELCOME_SEEN.set(key, now);
  if (WELCOME_SEEN.size > 500) {
    for (const [k, v] of WELCOME_SEEN) if (now - v > 10 * 60 * 1000) WELCOME_SEEN.delete(k);
  }
  return true;
}

/**
 * 有人进群、而且人还留在群里：给他发欢迎卡。
 * 先走群内 ephemeral（群里只有他自己看得到，不留痕），递不到再退一步私聊
 * （对方没点过机器人就发不出去，也不吵人），两次都不成记一笔等他下次进来补。
 */
async function sendWelcomeCard(env, chat, user) {
  if (!chat || !chat.id || !user || !user.id) return false;
  const key = `${chat.id}:${user.id}`;
  const delivered = await sendEphemeral(env, chat.id, user.id, welcomeText(), PANEL_KEYBOARD);
  if (delivered) { WELCOME_MISS.delete(key); return true; }
  const dmed = await sendMessage(env, String(user.id), welcomeText(), false, null, PANEL_KEYBOARD);
  if (dmed) WELCOME_MISS.delete(key);
  else WELCOME_MISS.set(key, Date.now());
  return Boolean(dmed);
}

/** 有人进群：只给他本人发一张欢迎卡，群里不留痕，也不记账 */
// ---------------- 管理员手动清扫：回复 /ban 单条，转发收集 + /banall 批量 ----------------
// 为什么自动拦截之外还要留这一套：自动那套只认「特征明显」的广告（链接、@、收益话术）。
// 像一波阿拉伯语/外语刷屏——正文是闲聊擦边、不带链接不带 @、昵称全是装饰符号，
// 硬特征全踩空，模型也未必判 YES，它就静静躺在群里。漏网的就靠这里：人点名，机器执行。
// 机器人不自己判定，只认管理员的手：群内回复谁就封谁，转发几条就收几个。
const SWEEP_Q_KEY = 'meta:sweep_q';            // [{ id, name, at }] 待封清单
const SWEEP_NOTICE_KEY = 'meta:sweep_notice';  // 上一条「已收录 N 个」的 message_id，用来撤旧的
const SWEEP_Q_MAX = 300;

function sweepOwner(env, userId) {
  return Boolean(env.ADMIN_CHAT_ID) && String(userId) === String(env.ADMIN_CHAT_ID);
}

/** 和 tgCall 的区别：这里要把 Telegram 的失败原因带回来给人看（多半是权限没给） */
async function tgResult(env, method, payload) {
  if (!env.TG_BOT_TOKEN) return { ok: false, error: '没配 token' };
  try {
    const response = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    });
    const raw = await response.text();
    let data = null;
    try { data = JSON.parse(raw); } catch { /* 不是 JSON 就把原文当错误 */ }
    if (!response.ok || (data && data.ok === false)) {
      return { ok: false, error: (data && data.description) || raw.slice(0, 160) };
    }
    return { ok: true, result: (data && data.result) || null };
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) };
  }
}

function sweepLabel(user) {
  const name = [user.first_name, user.last_name].filter(Boolean).join(' ') || user.title || '';
  const tag = user.username ? `@${user.username}` : '';
  return `${tag} ${name}`.trim() || String(user.id || '');
}

/** 从一条转发来的消息里认出原发送者；对方隐藏转发来源时返回 { hidden } */
function sweepForwardTarget(message) {
  const origin = message.forward_origin || null;
  if (origin) {
    if (origin.type === 'user' && origin.sender_user) return origin.sender_user;
    if (origin.type === 'hidden_user') return { hidden: true, name: origin.sender_user_name || '' };
    return null;
  }
  if (message.forward_from) return message.forward_from;   // 老字段，兼容
  return null;
}

/**
 * 待封清单：一个人一条 key（`sweep-q:<uid>`，metadata 里存 {name, at}）。
 *
 * 原来整份清单是一个 JSON 数组，读出来 push 再写回。两个人同时多选转发、
 * 或者一个人连发几串，后写的会把先写的整份盖掉 —— 被收录的人凭空从清单里消失，
 * 点了「全部封禁」也没人可封。一个人一条 key 之后，谁收录谁的那条，互不覆盖。
 *
 * 旧数组（`meta:sweep_q`）不删，读到空清单时迁一遍。
 */
const SWEEP_Q_PREFIX = 'sweep-q:';

async function sweepRead(env) {
  try {
    let list = [];
    const res = await env.STATS.list({ prefix: SWEEP_Q_PREFIX, limit: SWEEP_Q_MAX + 40 });
    for (const k of ((res && res.keys) || [])) {
      const id = String((k && k.name) || '').slice(SWEEP_Q_PREFIX.length);
      if (!id) continue;
      const md = (k && k.metadata) || {};
      list.push({ id, name: String(md.name || ''), at: Number(md.at) || 0 });
    }
    list.sort((a, b) => a.at - b.at);
    if (!list.length) {
      const raw = await env.STATS.get(SWEEP_Q_KEY);
      const legacy = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(legacy) || !legacy.length) return [];
      for (const item of legacy) {
        const id = String(item.id || '');
        if (!id) continue;
        const rec = { id, name: String(item.name || ''), at: Number(item.at) || Date.now() };
        list.push(rec);
        try {
          await env.STATS.put(SWEEP_Q_PREFIX + id, '1', { metadata: { name: rec.name.slice(0, 60), at: rec.at } });
        } catch { /* 迁不动下次再来 */ }
      }
    }
    // 超过上限就砍最旧的（读的时候顺手裁，不等到写）
    if (list.length > SWEEP_Q_MAX) {
      for (const item of list.slice(0, list.length - SWEEP_Q_MAX)) {
        try { await env.STATS.delete(SWEEP_Q_PREFIX + item.id); } catch { /* 删不掉就先留着 */ }
      }
      list = list.slice(-SWEEP_Q_MAX);
    }
    return list;
  } catch { return []; }
}

/** 用 list 覆盖清单：写进来的都写，不在里面的删掉（出队、封完、清空都走这里） */
async function sweepWrite(env, list) {
  const kept = (list || []).slice(-SWEEP_Q_MAX);
  const keepIds = new Set(kept.map((item) => String(item.id)));
  try {
    for (const item of kept) {
      await env.STATS.put(SWEEP_Q_PREFIX + String(item.id), '1', {
        metadata: { name: String(item.name || '').slice(0, 60), at: Number(item.at) || Date.now() },
      });
    }
    const res = await env.STATS.list({ prefix: SWEEP_Q_PREFIX, limit: SWEEP_Q_MAX + 40 });
    for (const k of ((res && res.keys) || [])) {
      const name = String((k && k.name) || '');
      const id = name.slice(SWEEP_Q_PREFIX.length);
      if (id && !keepIds.has(id)) {
        try { await env.STATS.delete(name); } catch { /* 下次再删 */ }
      }
    }
    return kept;
  } catch (error) {
    console.error('写待封清单失败', error && error.message);
    return kept;
  }
}

async function sweepAdd(env, user) {
  const id = String(user.id);
  // 一个人一条 key：同时收录谁也不会盖掉谁
  try {
    if (await env.STATS.get(SWEEP_Q_PREFIX + id)) {
      return { list: await sweepRead(env), added: false };
    }
    await env.STATS.put(SWEEP_Q_PREFIX + id, '1', {
      metadata: { name: sweepLabel(user).slice(0, 60), at: Date.now() },
    });
    return { list: await sweepRead(env), added: true };
  } catch (error) {
    console.error('写待封清单失败', error && error.message);
    return { list: await sweepRead(env), added: false };
  }
}

/** 收集提示只留最新一条：转十个人就来十句会把私聊刷满 */
async function sweepNotice(env, chatId, text) {
  const prev = (await env.STATS.get(SWEEP_NOTICE_KEY)) || '';
  const sent = await sendMessage(env, chatId, text, false, null, null, true);
  if (prev) await deleteMessage(env, chatId, Number(prev));
  if (sent && sent !== true) await env.STATS.put(SWEEP_NOTICE_KEY, String(sent));
  return sent;
}

const SWEEP_KEYBOARD = {
  inline_keyboard: [
    [{ text: '🚫 全部封禁', callback_data: 'sw:all' }],
    [{ text: '🗑 清空清单', callback_data: 'sw:clear' }],
    // 这张卡以前点进来只能「全封 / 清空」，看完了回不去，只能重敲命令
    [{ text: '⬅️ 回后台面板', callback_data: 'a:panel' }],
  ],
};

const LINK_FLOOD_WINDOW = 600;   // 10 分钟
const LINK_FLOOD_LIMIT = 6;      // 同一条邀请链接 10 分钟进 6 个人
const LINK_FLOOD_SUSPECT = 3;    // 这一批里至少 3 个名字就可疑，才按农场处理

/**
 * 一条邀请链接的进群节奏，返回 { linkHash, ids: [{id, bad, n}], count, bad }。
 * 只记人，不记链接的好坏 —— 链接一个字都不动，撤和标脏都不做。
 *
 * 存法：**每进来一个人，写一条他自己的 key**（`spam-join2:<群>:<链接>:<uid>`，
 * metadata 里带 {at, bad, n}），判定时用 list 前缀聚合。
 *
 * 为什么不把这一波攒成一个数组：KV 没有原子操作，「读数组 → push → 写回」在并发下
 * 后写的会整段盖掉先写的。农场批量导人恰好是同一秒涌进七八个号、还分散在好几个机房，
 * 盖一次就凭空少算一个人——本来该 6 个触发，实际只数到 4 个，整批放进来。
 * 一个人一条 key 之后，各写各的，谁也不会被谁盖掉；同一个人重复进群也天然只算一次。
 *
 * 清窗口也不再改这批人的记录，只写一个时间戳（`spam-join2r:<群>:<链接>`），
 * 聚合时只看这之后进来的——写时间戳是幂等的，并发再写也不会算错。
 *
 * 为什么不用 caches.default：按数据中心独立，一批人落 3 个机房就是 3 份互不相干的账。
 */
const LINK_JOIN_PREFIX = 'spam-join2:';
const LINK_JOIN_RESET = 'spam-join2r:';

async function linkFloodMark(env, chat, inviteLink, user) {
  const linkHash = spamHash(inviteLink);
  const prefix = `${LINK_JOIN_PREFIX}${chat.id}:${linkHash}:`;
  const resetKey = `${LINK_JOIN_RESET}${chat.id}:${linkHash}`;
  const named = [user.first_name, user.last_name].filter(Boolean).join(' ') || (user.username ? '@' + user.username : '某人');
  const uid = String(user.id || '');

  try {
    if (uid) {
      // 只把「昵称是外语」算进可疑数：带推广词/随机串的判定留给他发话那一层，
      // 拿它们凑数会在正常放人时把一批真人一起封掉。
      await env.STATS.put(prefix + uid, '1', {
        expirationTtl: LINK_FLOOD_WINDOW,
        metadata: { at: Date.now(), bad: spamNameHit(user) === '昵称是外语' ? 1 : 0, n: named.slice(0, 24) },
      });
    }
  } catch {
    // KV 写不进去就这一波少记一个人，别把进群流程搞崩
  }

  let from = 0;
  try { from = Number(await env.STATS.get(resetKey)) || 0; } catch { from = 0; }
  let keys = [];
  try {
    const out = await env.STATS.list({ prefix, limit: 60 });
    keys = (out && Array.isArray(out.keys)) ? out.keys : [];
  } catch { keys = []; }

  const ids = [];
  const seen = new Set();
  for (const k of keys) {
    const id = String((k && k.name) || '').slice(prefix.length);
    if (!id || seen.has(id)) continue;
    const md = (k && k.metadata) || {};
    const at = Number(md.at) || 0;
    if (from && at && at < from) continue;   // 清零之前进来的不算这一波
    seen.add(id);
    ids.push({ id, bad: md.bad ? 1 : 0, n: String(md.n || '') });
  }
  return {
    linkHash,
    ids: ids.slice(-40),
    count: ids.length,
    bad: ids.filter((x) => x.bad).length,
  };
}

const FLOOD_ALERT_TTL = 300;   // 同一波只报一次：5 分钟内同一个链接不再重复通知

/**
 * 同一波并发进群时，每个人都会各自看到「够 6 个了」，于是 11 个人同时涌进来，
 * 主人的私聊里会排上 6 条一模一样的「同一条邀请链接进来 N 个」。
 * 封人是幂等的（同一个人封两次没有坏处，封失败还会逐条列出来），但通知不能这样刷：
 * 内存层挡住同一个 isolate 里的并发（一批人基本落同一个机房），
 * KV 层再挡一次跨机房的重复。
 */
async function floodAlertAllowed(env, chat, linkHash) {
  const key = `spam-alert:${chat.id}:${linkHash}`;
  if (memoTake(key, FLOOD_ALERT_TTL * 1000)) return false;
  memoPut(key, '1', FLOOD_ALERT_TTL * 1000);
  try {
    if (await env.STATS.get(key)) return false;
    await env.STATS.put(key, String(Date.now()), { expirationTtl: FLOOD_ALERT_TTL });
  } catch { /* 读不了就当能报，宁可多一条也别漏报整波 */ }
  return true;
}

/** 封完一批就把窗口清零，让下一波重新数（不然每进来一个人就把整批再封一遍） */
async function clearLinkFlood(env, chat, linkHash) {
  try {
    await env.STATS.put(`${LINK_JOIN_RESET}${chat.id}:${linkHash}`, String(Date.now()), { expirationTtl: LINK_FLOOD_WINDOW });
  } catch {}
}

/**
 * 把这一波已经进来的全封掉。
 * 返回 { done, ids }：done 是真封掉的个数，ids 是真封掉的那些 id。
 * 分开返回是因为封号会失败（权限、对方已自行退群、API 抖动），
 * 通知里不能把「进群数」当成「封掉数」写，否则数字对不上人。
 */
async function banFloodBatch(env, chat, items) {
  const list = (Array.isArray(items) ? items : [])
    .map((x) => {
      if (!x) return null;
      // 带对象进来的按对象里的 bad 分档；只传一串 id 的旧调用方式，当成「这一批都要封」（本来的语义）
      if (typeof x === 'object') return { id: x.id, bad: x.bad ? 1 : 0, n: x.n || '' };
      return { id: x, bad: 1, n: '' };
    })
    .filter((x) => x && x.id);
  // 按人判，不按批判：以前是「这一波凑够可疑数就把整批 id 全封」，
  // 跟着朋友链接一起进来的真人（09:11 那批里的 Allen）就是这么被带走的。
  const badOnes = list.filter((x) => x.bad);
  const cleanOnes = list.filter((x) => !x.bad);
  const banned = [];
  let told = 0;
  // 一批可能十几个号：说明最多试 6 次，够让还留在群里的人收到，也不至于把 API 打满。
  // 以前是「第一个人递不到就整批放弃」，但那一个人的可达性不代表别人：这批人常常是
  // 有人还在群里、有人已经退群，一刀切会让还在的那几个也拿不到申诉入口。
  let tellBudget = 6;
  let missStreak = 0;
  for (const item of badOnes) {
    // 昵称一起带上：只传 id 存出来的档案就是「某人（1234567）」，清单里没法认人
    const one = { id: Number(item.id), first_name: String(item.n || '').slice(0, 32) };
    let toldThis = false;
    if (missStreak < 2 && tellBudget > 0) {
      tellBudget -= 1;
      // 先说明再封：封完他就收不到群内消息了
      toldThis = await spamTellTarget(env, chat, one, {
        kind: 'flood', reason: '同一批邀请链接涌进来', action: 'ban', appealable: true,
      });
      if (toldThis) { told += 1; missStreak = 0; }
      else missStreak += 1;
    }
    // 说明只发前 6 个（省 API），但档案要全员留：以前第 4 个人起来申诉，我只会回
    // 「我这边没有你的处置记录」——真被朋友拉进那一波的人就彻底没路了。
    // 洪水不算「百分百确定」，这一档从开始就给口子；现在其它档也都给了（见 spamTellTarget）。
    if (!toldThis) {
      await spamCaseSave(env, chat, one, {
        kind: 'flood', reason: '同一批邀请链接涌进来', action: 'ban', appealable: true,
      });
    }
    const ok = await tgCall(env, 'banChatMember', { chat_id: (chat || {}).id, user_id: Number(item.id), revoke_messages: true });
    if (ok) banned.push(String(item.id));
  }
  // 名字看着正常的：群里一个都不动，只进待封清单，等群主自己点「全部封禁」
  const kept = [];
  for (const item of cleanOnes) {
    kept.push({ id: String(item.id), n: String(item.n || '') });
    try {
      await sweepAdd(env, { id: Number(item.id), first_name: String(item.n || '') });
    } catch { /* 清单写不进去就少一条记录，人照旧留在群里 */ }
  }
  return { done: banned.length, ids: banned, told, kept };
}

/**
 * 一波按农场处理后的通知：链接一个字没动，只说人。
 * 进来多少（seen）和封掉多少（banned）是两个数，必须分开写 ——
 * 封号会失败（权限、对方已退群、API 抖动），把两者混成一个数就是在编数字。
 */
async function floodAlert(env, inviteLink, seen, banned, badCount, people, bannedIds, told = 0, keptList = []) {
  if (!env.ADMIN_CHAT_ID) return;
  const rows = Array.isArray(people) ? people : [];
  const doneIds = Array.isArray(bannedIds) ? bannedIds.map(String) : [];
  const kept = Array.isArray(keptList) ? keptList : [];
  const keptIds = kept.map((x) => String(x.id));
  const lines = [
    `🚪 同一条邀请链接 10 分钟内进来 ${seen} 个，其中 ${badCount} 个名字就可疑`,
    `链接（我没动它）：${inviteLink}`,
    '',
  ];
  const badRows = rows.filter((item) => item.bad);
  const missed = badRows.filter((item) => !doneIds.includes(String(item.id)));
  if (doneIds.length) lines.push(`按人判：名字可疑的 ${doneIds.length} 个封了，连他们发过的消息一起撤。`);
  if (missed.length) {
    lines.push(`还有 ${missed.length} 个我封不掉（权限 / 已退群 / 接口抖动），你自己试一下：`);
    missed.slice(0, 20).forEach((item) => lines.push(`· ${item.n || '?'}（${item.id}）`));
  }
  if (kept.length) {
    lines.push('');
    lines.push(`名字看着正常的 ${kept.length} 个，我一个都没动 —— 已放进待封清单：`);
    kept.slice(0, 20).forEach((item) => lines.push(`· ${item.n || '?'}（${item.id}）`));
    lines.push('确认是同一波就点下面「全部封禁」；不想动就放着，清单自己会过期。');
  }
  if (rows.length) {
    lines.push('');
    lines.push('这一波都有谁：');
    rows.slice(0, 20).forEach((item) => {
      const mark = doneIds.includes(String(item.id)) ? '已封'
        : (keptIds.includes(String(item.id)) ? '名字正常·未动（进清单）' : '未封');
      lines.push(`· ${item.n || '?'}（${item.id}）${mark}`);
    });
    if (rows.length > 20) lines.push(`…另外 ${rows.length - 20} 个`);
  }
  lines.push('');
  lines.push(told
    ? `说明：其中 ${told} 个收到了单独说明（群里只有他自己能看到）。`
    : '说明：这批人刚进来就走，单独说明没递到他们手里。');
  lines.push('封错了就 /unban 上面括号里的数字id，会顺手给他 7 天名字豁免；被封的人私聊我发「申诉」也能走复核。');
  lines.push('链接不撤也不标，后面再涌进来还是按人判：名字可疑的当场封，名字正常的进清单等你点头。');
  const rowsKb = [
    ...(kept.length ? SWEEP_KEYBOARD.inline_keyboard : []),
    ...APPEAL_NOTICE_KB.inline_keyboard,
  ];
  await sendMessage(env, String(env.ADMIN_CHAT_ID), lines.join('\n'), false, null,
    rowsKb.length ? { inline_keyboard: rowsKb } : APPEAL_NOTICE_KB, false);
}

/**
 * 一批人攥着同一条链接进来，但名字都没暴露（Willow、Avery Abraham 这种纯英文名）——
 * 判不了，也不能封。但静默是更差的选择：你只能靠肉眼发现。
 * 所以这里只做「报一声」：不封任何人、不动链接、不清窗口，纯观测。
 * 同一条链接 30 分钟只报一次，农场一直进人也只占你一屏一行。
 */
const FLOOD_NOTICE_TTL = 1800;

async function floodNotice(env, chat, inviteLink, seen, badCount) {
  if (!env.ADMIN_CHAT_ID) return;
  const key = `meta:flood_note:${chat.id}:${spamHash(inviteLink)}`;
  // 冷却也走 KV：边缘缓存是按机房独立的，同一波人落几个机房就会报几次，比静默更糟
  try {
    if (await env.STATS.get(key)) return;
    await env.STATS.put(key, String(Date.now()), { expirationTtl: FLOOD_NOTICE_TTL });
  } catch {
    // KV 不可用就干脆不报：宁可少一条提示，也不能一波人刷你六屏
    return;
  }
  await sendMessage(
    env,
    String(env.ADMIN_CHAT_ID),
    [
      `👀 同一条邀请链接 10 分钟内进来 ${seen} 个，只有 ${badCount} 个名字看得出来可疑`,
      `链接（我没动它）：${inviteLink}`,
      '',
      '这批名字都是正常的英文名，我判不了，所以一个人都没动。',
      '如果他们一开口就是外语或者引流，删+封照旧；名字这关他们绕过去了，只能等他们说话。',
      '觉得整批不对：客户端多选转发给我，我 /banall 一起封。',
    ].join('\n'),
    false,
    null,
    null,
    false,
  );
}

/**
 * 进群时看一眼个人简介（bio）里有没有 Telegram 邀请链接 / 频道链接。
 * chat_member 事件本身不带简介，只能单独 getChat 一次（对私有会话会返回 bio）。
 * 返回命中的那一段链接；没命中、取不到、接口失败都返回空串 —— 宁可漏判，不能因为一次
 * 接口抖动就把人封了（这一步只用来做「直接封」的判据，不参与任何自动放行）。
 */
const BIO_INVITE_RE = /(?:https?:\/\/)?(?:t\.me|telegram\.me|telegram\.dog)\/(?:\+[A-Za-z0-9_-]{6,}|joinchat\/[A-Za-z0-9_-]{6,}|[A-Za-z0-9_]{4,})/i;

// 一次性拉人私链（+xxx / joinchat/xxx）在正常群友的简介里没有任何用处 —— 这是拉人链，铁证。
// 公开频道 / 用户名链接（t.me/xxx）可能是本人在放自己的频道或作品 —— 算「看着像」，照封但给申诉。
const BIO_HARD_RE = /(?:\+[A-Za-z0-9_-]{6,}|joinchat\/)/i;

async function joinBioInviteLink(env, uid) {
  if (!uid || !env.TG_BOT_TOKEN) return null;
  const body = await tgCallJson(env, 'getChat', { chat_id: Number(uid) });
  const bio = String((body && body.ok && body.result && body.result.bio) || '');
  if (!bio) return null;
  const hit = bio.match(BIO_INVITE_RE);
  if (!hit) return null;
  return { link: hit[0], hard: BIO_HARD_RE.test(hit[0]) };
}

/**
 * 发一条全群可见的申诉说明（普通消息，不是 ephemeral）。
 * 为什么要这条：被封的人当场就被移出群了，群内单人消息递不到，他也看不到群公告；
 * 但他朋友还在群里，能被转给他 —— 这是「已经封完了」之后唯一还能补上的一条路。
 * 只在管理员点按钮时发，不自动刷群。
 */
async function postAppealNotice(env) {
  const groupId = await groupChatId(env);
  if (!groupId) return false;
  const text = [
    '📢 关于刚才那批清理，统一说一次',
    '',
    '本群只聊 Coda：招募、拉人、带单、导流到私聊一律不留。',
    '刚才清掉的一批，是按两件事判的：昵称像批量注册的外语推广名，或者跟着同一条可疑邀请链接一起进来。',
    '',
    '这两条都是「看着像」，不是铁证，确实有看走眼的可能。',
    `如果你或你的朋友其实是正常来听歌的：私聊 @${BOT_USERNAME} 发一句「申诉」，`,
    '我会把当初的判定和原文调出来给你看：按语种/昵称判的，我判准了当场就放回来（附一条一次性入群链接）；',
    '拿不准的才交给群主，他点一下也能放回来。',
    '',
    '（这条只在群里发一次；被清掉的人看不到，麻烦还在群里的朋友转一下。）',
  ].join('\n');
  return Boolean(await sendMessage(env, String(groupId), text, false, null, null, false));
}

/**
 * 昵称是外语的号进群：这批刷屏号名字先暴露了，不等他开口，进来就封
 * （banChatMember + revoke_messages，连他之前发过的消息一起撤）。
 * 提示只留一条会自我替换的消息 —— 洪水进群也不会刷你一屏卡。
 */
const APPEAL_NOTICE_KB = {
  inline_keyboard: [[{ text: '📢 群里发申诉说明', callback_data: 'a:appealnotice' }]],
};

/**
 * 「X 已通过邀请链接加入群组」这类入群提示，是 Telegram 自己发的服务消息（不是我们发的卡）。
 * 那批刷屏号被踢掉之后，这条提示还留在群里，一屏全是「已通过邀请链接加入群组」，
 * 看上去像是没人管。所以：判定该封的人，连他这条入群提示一起删掉。
 * 判定只看得到的东西（昵称 + 黑名单），不依赖 chat_member 那条更新 —— 两条更新谁先到都有可能。
 */
async function handleJoinNotice(message, env) {
  const joiners = message && message.new_chat_members;
  if (!Array.isArray(joiners) || !joiners.length) return false;
  const mode = String(env.DEL_JOIN_NOTICE == null ? '' : env.DEL_JOIN_NOTICE).toLowerCase();
  if (mode === '0' || mode === 'keep') return false; // 想留着看谁进来了就设 0
  const chat = (message && message.chat) || {};
  const mid = Number(message.message_id) || 0;
  if (!chat.id || !mid) return false;
  // 一条提示里通常是 1 个人；有几个就看有几个该封，只要中一个就整条撤掉
  // 默认全删：以前默认只删「进群那一刻就判死」的号，于是先混进来、过一会儿才因为
  // 发广告被封的号，那条提示一直挂在群里 —— 封完还留一行「已通过邀请链接加入群组」，
  // 看着就是没人管。封禁路径没法倒回去删一条服务消息（chat_member 更新不给 message_id），
  // 所以入口这一侧直接不留：DEL_JOIN_NOTICE=1 才退回「只删判死的」
  const all = mode !== '1' && mode !== 'bad';
  let doomed = all;
  if (!all) {
    const blocklist = await spamBlockList(env);
    doomed = joiners.some((u) => {
      if (!u || !u.id || u.is_bot) return false;
      if (blocklist.includes(String(u.id))) return true;
      const hit = spamNameHit(u);
      // 「昵称像随机串」进群不处置（真人也叫 tom2024），那就不删他的提示
      return Boolean(hit) && hit !== '昵称像随机串';
    });
  }
  if (!doomed) return false;
  await deleteMessage(env, chat.id, mid);
  return true;
}

async function foreignJoinBan(env, chat, user, reason = '外语昵称', appealable = true) {
  if (!user || !user.id) return false;
  // 他刚进来、人还在群里，先说明再封；封完这条就递不到了。
  // 按昵称判的这一档本来就可能看走眼（正常的外国用户、用了外语名的老群友），
  // 所以给申诉口子：文案里直接告诉他「私聊我发一句申诉」。
  const told = await spamTellTarget(env, chat, user, { kind: 'join', reason, action: 'ban', appealable });
  const banned = await tgCall(env, 'banChatMember', {
    chat_id: (chat || {}).id, user_id: user.id, revoke_messages: true,
  });
  // 名字判死的档（整套广告/主页引流/招人/伪装注销）封成功就顺手进黑名单：
  // 他改个昵称、换个邀请链接再进来，进群那一刻就被挡住，不再指望名字还能认出来。
  // 外语昵称那一档不写（真人用外文名很常见，误伤一个就是永久拉黑），靠昵称每次重判。
  if (banned && /整套广告|主页引流|招人广告|伪装成已注销/.test(String(reason))) {
    await spamAddBlock(env, user.id);
  }
  if (!env.ADMIN_CHAT_ID) return banned;
  // 「今天第几个」必须准（你会拿它判断这波有多凶），仍旧记在 KV：每人 1 写。
  // 「哪一张卡」这种重复一次也只是多一张卡的状态，放边缘缓存，不花额度。
  let round = 0;
  try {
    round = (Number(await env.STATS.get('meta:foreign_join_count')) || 0) + 1;
    await env.STATS.put('meta:foreign_join_count', String(round), { expirationTtl: 86400 });
  } catch { round = 0; }
  await foreignJoinCard(env, String(env.ADMIN_CHAT_ID), {
    uid: String(user.id), name: sweepLabel(user).slice(0, 28), banned, told, round,
  }, reason, appealable);
  return banned;
}

/**
 * 外语号进群的私聊卡：60 秒内连着进来的，全并到同一张卡上原地改。
 * 以前是「一人一条、发新的删旧的」，一波 11 个就是 11 次发 + 10 次删，私聊里闪个不停。
 * 现在这一波只留一张卡，人数、名单、今天第几个都在上面，你点 /unban 还是照旧看 uid。
 * 卡的位置记在边缘缓存里（按机房各一份）：最坏结果是多出一两张卡，代价很小，不值得为它花 KV 写。
 */
const FOREIGN_JOIN_CARD = 'foreignjoin-card';
const FOREIGN_JOIN_MERGE_MS = 60 * 1000;

async function foreignJoinCard(env, admin, item, reason, appealable) {
  const now = Date.now();
  let buf = null;
  try { const raw = await recall(FOREIGN_JOIN_CARD); buf = raw ? JSON.parse(raw) : null; } catch { buf = null; }
  const fresh = Boolean(buf && buf.id && buf.at && now - buf.at < FOREIGN_JOIN_MERGE_MS);
  let items = (fresh && Array.isArray(buf.items) ? buf.items : []).filter((x) => x && x.uid !== item.uid);
  items = items.slice(-11);
  items.push(item);

  const gone = items.filter((x) => !x.banned);
  const rounds = items.map((x) => Number(x.round) || 0).filter((n) => n > 0);
  const first = rounds.length ? Math.min(...rounds) : 0;
  const last = rounds.length ? Math.max(...rounds) : 0;
  const span = first ? (first === last ? `今天第 ${last} 个` : `今天第 ${first}–${last} 个`) : '';
  const toldCount = items.filter((x) => x.told).length;

  const head = items.length === 1
    ? (item.banned ? `⛔ 刚进来一个${reason}的号，已经封掉` : `⚠️ 刚进来一个${reason}的号，我封不掉`)
    : `⛔ 刚处理了 ${items.length} 个${reason}的号（${span}）`;
  const lines = [head, ''];
  items.forEach((x, i) => {
    lines.push(`${i + 1}. ${x.banned ? '⛔' : '⚠️'} ${x.name || '某人'}（${x.uid}）${x.banned ? '' : ' · 没封掉'}`);
  });
  if (items.length === 1 && span) lines.push('', `${span}。`);
  if (toldCount) lines.push('', `说明：${toldCount} 个还留在群里的，我单独告诉他一句了。`);
  if (gone.length) lines.push('', '⚠️ 有封不掉的：检查我有没有「封禁用户」权限。');
  lines.push('', `封错了私聊 /unban ${item.uid}。`);

  const text = lines.join('\n');
  const kb = appealable ? APPEAL_NOTICE_KB : null;

  if (fresh && buf && buf.id) {
    if (await editCard(env, admin, Number(buf.id), text, kb)) {
      await rememberValue(FOREIGN_JOIN_CARD, JSON.stringify({ id: Number(buf.id), at: Number(buf.at), items }), 15 * 60);
      return true;
    }
  }
  const sent = await sendMessage(env, admin, text, false, null, kb, true);
  const msgId = sent && sent !== true ? Number(sent) : 0;
  // 换新卡时把上一张撤掉：私聊里始终只留一张外语封禁卡，不堆
  if (buf && buf.id && Number(buf.id) !== msgId) await deleteMessage(env, admin, Number(buf.id)).catch(() => {});
  if (msgId) {
    await rememberValue(FOREIGN_JOIN_CARD, JSON.stringify({ id: msgId, at: now, items }), 15 * 60);
  }
  return Boolean(sent);
}

function sweepCard(list) {
  const head = list.slice(0, 20).map((item, i) => `${i + 1}. ${item.name || item.id}\n    id ${item.id}`);
  const more = list.length > 20 ? `\n… 还有 ${list.length - 20} 个` : '';
  return [
    `🧹 待封：${list.length} 个账号`,
    '',
    head.join('\n') + more,
    '',
    '「全部封禁」= 逐个封号并清掉他在群里发过的消息（revoke_messages）。',
    '「清空清单」= 只丢清单，不封任何人。',
    '封错了私聊发 /unban 数字id 解开。',
  ].join('\n');
}

/** 封一个：默认连他发过的消息一起清 */
async function sweepBanOne(env, chatId, userId) {
  return tgResult(env, 'banChatMember', {
    chat_id: chatId,
    user_id: Number(userId),
    revoke_messages: true,
  });
}

async function sweepBanMany(env, chatId, list) {
  const ok = [];
  const failed = [];
  let told = 0;
  let tellBudget = 3; // 最多试 3 次说明：一次几十个号，别把 API 调用堆成一片
  let tellReachable = true; // 第一个就递不到，基本说明这批人早都不在群里了，后面别硬耗
  for (const item of list) {
    if (item.id && tellReachable && tellBudget > 0) {
      tellBudget -= 1;
      if (await spamTellTarget(env, { id: chatId }, item, { reason: '被管理员批量清理', action: 'ban' })) {
        told += 1;
      } else {
        tellReachable = false;
      }
    }
    const res = await sweepBanOne(env, chatId, item.id);
    if (res.ok) ok.push(item);
    else failed.push({ ...item, error: res.error || '' });
  }
  return { ok, failed, told };
}

/**
 * 清扫入口。不是管理员一律返回 false，原链路照走，群友一点感觉都没有。
 * 群内：回复目标发 /ban。私聊：转发收集、/banall、/banclear、/unban、/banhelp。
 */
/** 清扫用法说明。命令 /banhelp 和面板「🧹 清扫用法」共用一份 */
function sweepHelpText() {
  return [
    '🧹 清扫用法',
    '',
    '1）单条：在群里「回复」刷屏那条消息，发 /ban',
    '2）批量：把要清的消息多选转发到这儿，转完发 /banall，点「全部封禁」',
    '3）误封：/unban 123456789（顺手给你 7 天名字豁免，他重进不会被名字再踢）',
    '4）白名单：/white 看名单 · /white add 数字id · /white del 数字id',
    '5）开关：/广告开 /广告关 /广告 看自动拦截状态',
    '',
    '机器人不自己判谁是广告，只在你点名之后动手。',
  ].join('\n');
}

/** 白名单名册正文。命令 /white 和面板按钮 c:white 共用一份，不各写一套（两套迟早写成两个口径） */
async function whiteListText(env) {
  const raw = await spamExemptManual(env);
  const list = raw ? String(raw).split(/[\s,，、]+/).filter(Boolean) : [];
  const authors = MODIFIED_SLOTS
    .map((slot) => /^dyn-(\d+)$/.exec(slot.key || ''))
    .filter(Boolean)
    .map((hit) => hit[1]);
  const lines = ['🧾 群管白名单', ''];
  lines.push(`· 写死的：匿名管理员、频道转发、你自己（${env.ADMIN_CHAT_ID || '未配'}）`);
  lines.push(`· 二改作者（自动，uid 绑定）：${authors.length ? authors.join('、') : '没有已绑 uid 的作者'}`);
  lines.push(`· 群主+管理员：每次现拉，缓存 10 分钟`);
  lines.push(`· 手写名单（${list.length} 个）：${list.length ? list.join('、') : '空'}`);
  lines.push('', '加人：/white add 123456789', '删人：/white del 123456789（面板上也有「➕ 加白名单」「➖ 删白名单」）');
  lines.push('', '白名单只在「发消息」和「进群」两处生效；这里的人不删不封、也不进洪水窗口。');
  lines.push('黑名单优先级更高：被你拉黑过的号，就算在白名单里也会被删。');
  return lines.join('\n');
}

async function handleSweep(message, env) {
  const from = message.from || {};
  if (!sweepOwner(env, from.id)) return false;
  const chat = message.chat || {};
  const text = String(message.text || '').trim();
  const head = text.split(/\s+/)[0] || '';
  const command = head.replace(/^\/+/, '').replace(/@\w+$/, '').toLowerCase();

  if (chat.type === 'private') {
    // 带文件的转发不改道：那可能是他自己把别人的插件包转过来收件，别被清扫截胡
    const carriesFile = Boolean(message.document || message.video || message.audio || message.voice || message.animation);
    const target = carriesFile ? null : sweepForwardTarget(message);
    if (target) {
      if (target.hidden) {
        await sweepNotice(env, chat.id, '这条的转发来源被对方隐藏了，认不出 id。\n改用群里「回复他的消息 + /ban」。');
        return true;
      }
      const { list, added } = await sweepAdd(env, target);
      await sweepNotice(env, chat.id, added
        ? `已收录 ${list.length} 个：${sweepLabel(target)}\n全部转完发 /banall。`
        : `这个号已在清单里（共 ${list.length} 个）：${sweepLabel(target)}`);
      return true;
    }

    // /日报：先把今天这篇小结算一遍给你看，满意的话 22 点它自己会发到群里
    if (command === 'daily' || command === '日报' || command === 'report') {
      const preview = await dailyReportText(env);
      await sendMessage(env, chat.id, `${preview}\n\n—— 以上是预览，只发给你。\n${Number(env.DAILY_REPORT_HOUR || DAILY_HOUR_CST)} 点后它会自己发到群里，一天一次。\n不想发就设环境变量 DAILY_REPORT=0。`);
      return true;
    }

    if (command === 'banall') {
      const list = await sweepRead(env);
      if (!list.length) {
        await sendMessage(env, chat.id, '清单是空的。\n把群里要清的账号消息多选转发给我，转完再发 /banall。');
        return true;
      }
      await sendMessage(env, chat.id, sweepCard(list), false, null, SWEEP_KEYBOARD);
      return true;
    }

    if (command === 'banclear') {
      await sweepWrite(env, []);
      await sendMessage(env, chat.id, '清单已清空，没有封任何人。');
      return true;
    }

    if (command === 'unban') {
      const arg = (text.split(/\s+/)[1] || '').replace(/^@/, '');
      if (!/^\d{4,}$/.test(arg)) {
        await sendMessage(env, chat.id, '用法：/unban 数字id\n（id 在 /banall 的清单里）');
        return true;
      }
      const groupId = await env.STATS.get('meta:group');
      if (!groupId) {
        await sendMessage(env, chat.id, '还不知道解封哪个群，先在群里发一次「菜单」。');
        return true;
      }
      const res = await tgResult(env, 'unbanChatMember', { chat_id: Number(groupId), user_id: Number(arg), only_if_banned: true });
      // 不管他当初是不是被封着，都把权限钉回普通群友：
      // 反过来最常出问题的就是「人其实在群里，只是解封动作把他的限制清空了」，这时 unban 是空操作，
      // 但权限已经放开（后台一屏加号）—— 这条命令就是他收权限的入口。
      const rights = await unrestrictMember(env, Number(groupId), arg);
      // 顺手给一张 7 天的名字豁免：他再进来时名字不判，免得刚放回来又被同一个外语昵称踢出去
      if (res.ok) await spamPassSet(env, arg);
      // 黑名单也一起摘掉：解封的语义就是「我判错了」，留着标记他一进群又会被封（和申诉卡同一个道理）
      const unbanned = res.ok ? await spamRemoveBlock(env, arg) : false;
      await sendMessage(env, chat.id, res.ok
        ? [
          `已解封 ${arg}。`,
          unbanned ? '如果他在黑名单里，标记也一起摘掉了（不然他一进群又会被当成「黑名单的号又回来了」再封一次）。' : '',
          '名字豁免给了 7 天：这期间他再进群、再说话，都不拿名字判他（正文是外语照旧删）。',
          rights ? '权限已经钉回普通群友：能说话发文件，拉人/置顶/改群资料都收掉了。' : '⚠️ 权限没收掉（我可能缺「限制成员」权限），去群里手动设一下。',
        ].filter(Boolean).join('\n')
        : `解封失败：${res.error}`);
      return true;
    }

    if (command === 'white') {
      const parts = text.split(/\s+/).slice(1);
      const action = (parts[0] || '').toLowerCase();
      const arg = (parts[1] || '').replace(/^@/, '');
      const raw = await spamExemptManual(env);
      let list = raw ? String(raw).split(/[\s,，、]+/).filter(Boolean) : [];

      if (!action || action === 'list') {
        await sendMessage(env, chat.id, await whiteListText(env));
        return true;
      }

      if (action !== 'add' && action !== 'del') {
        await sendMessage(env, chat.id, '用法：/white 看名单 · /white add 数字id · /white del 数字id');
        return true;
      }
      if (!/^\d{4,}$/.test(arg)) {
        await sendMessage(env, chat.id, `用法：/white ${action} 数字id`);
        return true;
      }

      if (action === 'add') {
        if (list.includes(arg)) {
          await sendMessage(env, chat.id, `${arg} 已经在手写名单里了（共 ${list.length} 个）。`);
          return true;
        }
        list.push(arg);
        await env.STATS.put(SPAM_EXEMPT_KEY, list.join(','));
        await rememberValue(SPAM_EXEMPT_CACHE, list.join(','), SPAM_EXEMPT_TTL);
        memoClear(SPAM_EXEMPT_CACHE);
        await sendMessage(env, chat.id, `已加进白名单：${arg}（共 ${list.length} 个）。立刻生效，他发消息、进群都不判。`);
        return true;
      }

      if (!list.includes(arg)) {
        await sendMessage(env, chat.id, `${arg} 不在手写名单里（共 ${list.length} 个）。\n看名单：/white`);
        return true;
      }
      list = list.filter((item) => item !== arg);
      if (list.length) await env.STATS.put(SPAM_EXEMPT_KEY, list.join(','));
      else await env.STATS.delete(SPAM_EXEMPT_KEY);
      await rememberValue(SPAM_EXEMPT_CACHE, list.length ? list.join(',') : '-', SPAM_EXEMPT_TTL);
      memoClear(SPAM_EXEMPT_CACHE);
      await sendMessage(env, chat.id, `已从白名单移除：${arg}（剩 ${list.length} 个）。`);
      return true;
    }

    if (command === 'banhelp') {
      await sendMessage(env, chat.id, sweepHelpText());
      return true;
    }
  }

  if (command === 'ban') {
    const replied = message.reply_to_message || null;
    if (message.message_id) await deleteMessage(env, chat.id, message.message_id);
    if (!replied) {
      const sent = await sendMessage(env, chat.id, '要「回复」那个人的消息再发 /ban。', false, null, null, true);
      if (sent && sent !== true) {
        setTimeout(() => { deleteMessage(env, chat.id, Number(sent)).catch(() => {}); }, 12000);
      }
      return true;
    }
    const target = replied.from || {};
    if (!target.id || target.is_bot) {
      const sent = await sendMessage(env, chat.id, '这条认不出是谁发的（可能是频道消息或匿名管理员）。', false, null, null, true);
      if (sent && sent !== true) {
        setTimeout(() => { deleteMessage(env, chat.id, Number(sent)).catch(() => {}); }, 12000);
      }
      return true;
    }
    // 先说一句再封：封完他就收不到群内消息了
    const told = await spamTellTarget(env, chat, target, { reason: '被群主点名封禁', action: 'ban' });
    const res = await sweepBanOne(env, chat.id, target.id);
    const sent = res.ok
      ? await sendMessage(env, chat.id, `🚫 已封禁 ${sweepLabel(target)}（id ${target.id}），他发过的消息一并清掉了。\n${told ? '已单独跟他说了一句（群里只有他能看到）。' : '单独说明没递到他手里。'}`, false, null, null, true)
      : await sendMessage(env, chat.id, `封禁失败：${res.error}\n多半是机器人不是管理员，或管理员权限里没勾「封禁用户」。`);
    if (sent && sent !== true) {
      setTimeout(() => { deleteMessage(env, chat.id, Number(sent)).catch(() => {}); }, 15000);
    }
    return true;
  }

  return false;
}

/** /banall 卡片上的两个按钮 */
async function handleSweepCallback(cq, env) {
  const userId = (cq.from || {}).id;
  if (!sweepOwner(env, userId)) {
    await answerCallback(env, cq.id, '这不是给你点的');
    return;
  }
  const chatId = String(((cq.message || {}).chat || {}).id || userId);
  const messageId = (cq.message || {}).message_id || 0;
  const data = String(cq.data || '');
  const list = await sweepRead(env);

  if (data.startsWith('sw:clear')) {
    await sweepWrite(env, []);
    await answerCallback(env, cq.id, '已清空');
    if (messageId) await editCard(env, chatId, messageId, '清单已清空，没有封任何人。', { inline_keyboard: [ADMIN_BACK_ROW] });
    return;
  }

  if (!list.length) {
    await answerCallback(env, cq.id, '清单已经空了');
    if (messageId) await editCard(env, chatId, messageId, '清单已空，没有可封的账号。', { inline_keyboard: [ADMIN_BACK_ROW] });
    return;
  }

  if (!data.startsWith('sw:all')) return;

  const groupId = await env.STATS.get('meta:group');
  if (!groupId) {
    await answerCallback(env, cq.id, '还不知道封哪个群');
    return;
  }
  await answerCallback(env, cq.id, `开始封 ${list.length} 个…`);
  if (messageId) await editCard(env, chatId, messageId, `⏳ 正在封 ${list.length} 个，稍等…`, { inline_keyboard: [] });
  const { ok, failed, told } = await sweepBanMany(env, Number(groupId), list);
  // 失败的留在清单里，方便再点一次（比如补了权限之后）
  await sweepWrite(env, failed.map((item) => ({ id: item.id, name: item.name, at: item.at })));
  const lines = [`🧹 封禁完成：成功 ${ok.length} 个，失败 ${failed.length} 个。`];
  lines.push(told
    ? `说明：其中 ${told} 个收到了单独说明（群里只有他能看到）。`
    : '说明：这些号都已不在群里，单独说明递不过去。');
  if (failed.length) {
    lines.push('', '失败明细：');
    failed.slice(0, 10).forEach((item) => lines.push(`· ${item.name || item.id}（id ${item.id}）${item.error}`));
    if (failed.length > 10) lines.push(`… 还有 ${failed.length - 10} 个留在清单里`);
  }
  const text = lines.join('\n');
  if (messageId) await editCard(env, chatId, messageId, text, { inline_keyboard: [ADMIN_BACK_ROW] });
  else await sendMessage(env, chatId, text);
}

async function handleChatMember(change, env) {
  const chat = change.chat || {};
  const member = change.new_chat_member || {};
  const user = member.user || {};
  const before = (change.old_chat_member || {}).status || '';
  const after = member.status || '';
  if (!user.id || user.is_bot) return;
  if (after !== 'member' || (before !== 'left' && before !== 'kicked')) return;
  // 记下入群时刻：广告拦截靠它判断「刚进来的新人」，30 分钟内对链接更敏感。
  // 存在边缘缓存里，被驱逐了就当老成员处理（宁可漏判，不误删）。
  await rememberValue(`joined:${user.id}`, Date.now(), 86400);

  // 拉黑过的号换个名字再进来：进来就封，不等他先贴一条广告。
  // 之前只在「发消息」时判黑名单，等于每次都要让他先发出广告才有反应。
  const blocked = (await spamBlockList(env)).includes(String(user.id));
  if (blocked) {
    // 他刚进来、人还在群里，先说明再封
    const told = await spamTellTarget(env, chat, user, { kind: 'join', reason: '这个号之前被群主标记过', action: 'ban' });
    const gone = await tgCall(env, 'banChatMember', { chat_id: chat.id, user_id: user.id, revoke_messages: true });
    if (env.ADMIN_CHAT_ID) {
      const who = [user.first_name, user.last_name].filter(Boolean).join(' ') || '某人';
      await sendMessage(
        env,
        String(env.ADMIN_CHAT_ID),
        [
          gone ? '⛔ 黑名单里的号又进来了，已经封掉' : '⚠️ 黑名单里的号又进来了，但我封不掉',
          `谁：${who}${user.username ? ' @' + user.username : ''}（${user.id}）`,
          `说明：${told ? '已单独告诉他一句' : '没递到他手里'}`,
          gone ? '他还没说话就被封了。' : '检查我有没有「封禁用户」权限。',
        ].join('\n'),
        false,
        null,
        null,
        true,
      );
    }
    return;
  }

  // 自己人进群：主人、群主与管理员、二改作者（id 名单）。
  // 这里要连洪水窗口都不入 —— 否则他们的外语昵称会被算成「可疑」，把同批真人一起带进批量封。
  if (await spamExemptId(env, chat.id, user.id)) return;

  // 你亲手解封过的人：名字不再判（正文照判）。不然他刚被放回来，一进群又被同一个名字踢出去。
  const passed = await spamPassed(env, user.id);
  // 被放回来的人重新进群：再钉一次权限。解封那一刻他不在群里，部分情况下 restrict 不生效，
  // 人一进来就是「全部允许」——就在这一步补上。
  if (passed) await unrestrictMember(env, chat.id, user.id);

  // 进群洪水：一批号攥着同一条邀请链接十分钟里涌进来，是刷广告最顺手的入口。
  // 链接本身一个字都不动（不撤、不标脏）—— 只按人处置：这一波里已经有好几个名字暴露了，
  // 就把这一波一起封掉，省得一个个等他开口。
  const inviteLink = (change.invite_link && change.invite_link.invite_link) || '';
  if (inviteLink && !passed) {
    const rush = await linkFloodMark(env, chat, inviteLink, user);
    const enough = rush.count >= LINK_FLOOD_LIMIT;
    if (enough && rush.bad >= LINK_FLOOD_SUSPECT && rush.bad * 2 >= rush.count) {
      const result = await banFloodBatch(env, chat, rush.ids);
      await clearLinkFlood(env, chat, rush.linkHash);
      // 封照做（幂等，宁可重复封不可漏封）；通知只发一次
      if (await floodAlertAllowed(env, chat, rush.linkHash)) {
        await floodAlert(env, inviteLink, rush.count, result.done, rush.bad, rush.ids, result.ids, result.told, result.kept);
      }
      // 被封掉的人到此为止；名字正常、被我放过的人还要往下走，照样领欢迎卡
      if (result.ids.includes(String(user.id))) return;
    }
    // 进得够密、但名字都没暴露（纯英文名那一批）：一个人都不动，只报一声。
    if (enough) await floodNotice(env, chat, inviteLink, rush.count, rush.bad);
  }

  // 欢迎卡每人只发一次；但「该不该封他」每次进群都要重新算。
  // 以前这行是 `if (!welcomeOnce(...)) return;`，把整段判定一起挡掉了 ——
  // 于是同一个号被踢掉、改个 @ 或换个链接再进来，10 分钟内连名字都不判，直接放进群。
  const firstTime = welcomeOnce(chat.id, user.id);

  // 名字本身就是广告的号（「USDT 兑换 +v …」「BC 兑换」）不用等他开口，
  // 先给管理员一张卡：他还没说话，不自动动他；点了「以后自动删此人」就进黑名单。
  const nameHit = spamNameHit(user);
  // 昵称是外语的：直接封，不等他开口（截图那批「❁ أمة الرحمن ❁」「৹ مزن ৸」全是这种）
  if (!passed && nameHit === '昵称是外语') {
    await foreignJoinBan(env, chat, user, '外语昵称');
    return;
  }
  // 冒充「已销号用户 / Deleted Account」的：真注销号进不了群也发不了言，这种进来就是来发广告的
  if (!passed && nameHit === '昵称伪装成注销号') {
    // 名字已经判死（真注销号发不了言），不给申诉口子
    await foreignJoinBan(env, chat, user, '昵称伪装成已注销账号', false);
    return;
  }
  // 名字本身就是整套广告（「一单 挣 二百 主页详情」）、或名字在往主页兜人：
  // 不用等他发广告，进来就封。留申诉口子，万一判错能自己找回来。
  if (!passed && (nameHit === '昵称是整套广告' || nameHit === '昵称在往主页引流'
    || nameHit === '昵称是招人广告')) {
    await foreignJoinBan(env, chat, user, nameHit, true);
    return;
  }
  // 「昵称像随机串」太常见（真人也会叫 tom2024），只在发消息时算弱信号，进群不单独打扰
  if (nameHit && nameHit !== '昵称像随机串' && env.ADMIN_CHAT_ID) {
    const cardKey = `spam-name-card:${chat.id}:${user.id}`;
    if (!(await cached(cardKey))) {
      await remember(cardKey, 86400);
      const who = [user.first_name, user.last_name].filter(Boolean).join(' ') || '某人';
      const uname = user.username ? ` @${user.username}` : '';
      const nameText = [user.first_name, user.last_name, user.username ? '@' + user.username : '']
        .filter(Boolean).join(' / ');
      await sendMessage(
        env,
        String(env.ADMIN_CHAT_ID),
        [
          '🚪 刚进群的人，名字像广告',
          `谁：${who}${uname}（${user.id}）`,
          `为什么：${nameHit}`,
          `名字：${nameText}`,
          '',
          '他还没说话，所以我没动他。点左边进黑名单，这个号发第一条广告就会被删。',
        ].join('\n'),
        false,
        null,
        {
          inline_keyboard: [[
            { text: '🚫 以后自动删此人', callback_data: `s:ban:${user.id}` },
            { text: '✅ 不用管', callback_data: 's:ok' },
          ]],
        },
        true,
      );
    }
  }

  // 个人简介里挂着 Telegram 邀请链接 / 频道链接：引流号的标配，正常来听歌的人不会在简介里放群链。
  // 名字关没暴露的号（Willow、Avery 这种）很容易从这里露馅，所以放在名字判定之后再查，
  // 名字已经判过的就不再多花一次 getChat。
  if (!passed) {
    const bio = await joinBioInviteLink(env, user.id);
    if (bio) {
      await foreignJoinBan(env, chat, user,
        bio.hard ? '个人简介放一次性邀请链接' : '个人简介挂频道链接',
        !bio.hard);
      return;
    }
  }

  // 进群验证：开关开着、这人没验过、也不是你放回来的 → 先收发言权，点一下才还回来。
  // 放在最后一步是有意的：外语昵称/简介挂链/洪水这批该封的已经封了，别给他们白发一张验证卡。
  if (!passed && (await gateEnabled(env)) && !(await cached(`${GATE_OK_KEY}${user.id}`))) {
    const gateResult = await gateStart(env, chat, user);
    // 收不了权限（我没权限/接口失败）就当没这道关，照旧欢迎，别让人莫名其妙一句话都说不出
    // 验证默认开之后，没权限就意味着每个进来的人都收不了权：这条提醒必须限频，否则一屏全是它
    if (gateResult === 'failed' && env.ADMIN_CHAT_ID && !(await cached('gate-fail-notice'))) {
      await remember('gate-fail-notice', 3600);
      const who = [user.first_name, user.last_name].filter(Boolean).join(' ') || '某人';
      await sendMessage(env, String(env.ADMIN_CHAT_ID), [
        '⚠️ 进群验证没拦住一个人：收权限被拒',
        `谁：${who}${user.username ? ' @' + user.username : ''}（${user.id}）`,
        '',
        '大概率是我在群里没有「封禁用户」权限。先去群设置里把这项给我打开，否则这道关等于没开。',
      ].join('\n'), false, null, null, true);
    }
  }

  // 走到这儿的人都是「还留在群里」的：第一次进来才发欢迎卡（被黑名单/外语昵称/简介挂链封掉的早就 return 了）
  if (firstTime) await sendWelcomeCard(env, chat, user);

}

// ---------------- 群友二改版：指向哪条，由作者自己确认 ----------------
// 每个作者一个按钮（见 MODIFIED_SLOTS）。作者在群里发新版安装包 → 只有他本人看到一条询问
// → 他点了才换。认不出是谁的二改版时改问管理员，不拿群友试。

/** 内置两位 + KV 里新增的作者，合成一张按钮表 */
async function readModifiedSlots(env) {
  const map = await readModifiedMap(env);
  const extra = Object.entries(map)
    .filter(([key, v]) => v && v.who && !MODIFIED_SLOTS.some((s) => s.key === key))
    .map(([key, v]) => ({ key, label: slotLabel(v.who, key), who: v.who, defaultUrl: '', dynamic: true }));
  return [...MODIFIED_SLOTS.map((slot) => ({ ...slot, label: slotLabel(slot.who, slot.key), dynamic: false })), ...extra];
}

async function slotByKey(env, key) {
  const slots = await readModifiedSlots(env);
  return slots.find((slot) => slot.key === key) || null;
}

/** 新作者靠 uid 起 key，避免中文昵称塞进 callback_data 超长 */
function dynamicSlotKey(uid) {
  return `dyn-${uid}`;
}

/** KV 里记的指向表；顺手兼容最早「只存一条」的老格式 */
async function readModifiedMap(env) {
  try {
    const raw = await env.STATS.get(MODIFIED_MSG_KEY);
    if (!raw) return {};
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return {};
    if (typeof data.url === 'string') return { '7obu': data };
    return data;
  } catch {
    return {};
  }
}

/** 谁被认成了哪个作者的二改版：{ "<uid>": {slot,name,at} } */
async function readModifiedAuthors(env) {
  try {
    const raw = await env.STATS.get(MODIFIED_AUTHOR_KEY);
    if (!raw) return {};
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return {};
    if (data.id) return { [String(data.id)]: { slot: '7obu', name: data.name || '', at: data.at || 0 } };
    return data;
  } catch {
    return {};
  }
}

/** 原版两条链接：KV 里有就用 KV 的，没有就退回内置默认（16615 正式 / 19138 测试） */
async function readOriginalMap(env) {
  let stored = {};
  try {
    const raw = await env.STATS.get(ORIGINAL_MSG_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      if (data && typeof data === 'object') stored = data;
    }
  } catch { stored = {}; }
  const out = {};
  for (const key of ['stable', 'beta']) {
    const base = ORIGINAL_DEFAULT[key];
    const item = stored[key];
    out[key] = item && item.url ? { ...base, ...item } : { ...base };
  }
  return out;
}

/** 作者发过的文字说明（不是包）：只记最近一条，后台能看到「有动静但还没发包」 */
async function readModifiedNotes(env) {
  try {
    const raw = await env.STATS.get(MODIFIED_NOTE_KEY);
    if (!raw) return {};
    const data = JSON.parse(raw);
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

/** 从文件名/配文里猜这是哪个作者的版本 */
function guessModifiedSlot(text) {
  const hit = MODIFIED_SLOTS.find((slot) => slot.hint.test(text));
  return hit ? hit.key : null;
}

/** 群消息链接的固定形状：只有本群的 c/ 前缀链接，群外账号点得开 */
function groupMessageUrl(messageId) {
  return `https://t.me/c/5717500651/${messageId}`;
}

/** 只有「带安装包 + 看着像二改」才问，普通聊天和别人的插件包都不碰 */
const MODIFIED_PACK_RE = /\.(ipa|tipa)$/i;
// 「修改版」太宽（群里随便一个破解包都这么叫），只认这几个名字
const MODIFIED_HINT_RE = /二改|7obu|魔改|重制版|robinson|ℛℴ𝒷𝓈ℴ𝓃|罗宾逊/i;
// 不带作者名、只说「二改」的：可能是新作者的新版本，交给你审核
const MODIFIED_GENERIC_RE = /二改|魔改|重制版/i;
// 作者只发文字时的识别：要有「更新/修复/发版」这类词，且带版本号或链接，才算在说版本动态
const MODIFIED_NOTE_RE = /更新|日志|修复|修好|新增|优化|发版|新包|新版|上传|changelog|release/i;
const MODIFIED_VER_RE = /\bv?\d+\.\d+(?:\.\d+)?\b/i;
const MODIFIED_LINK_RE = /https?:\/\/[^\s]+/i;

/** 这位作者发文字说明时该等什么包：单平台说一种，多平台列全 */
function MODIFIED_PLATS_ASK_HINT(slot) {
  const plats = (slot && slot.plats) || [];
  const parts = [];
  if (!plats.length) parts.push('.ipa / .tipa');
  if (plats.includes('android')) parts.push('安卓包（.apk）');
  if (plats.includes('windows')) parts.push('Windows 包（.exe / zip）');
  return parts.join(' / ');
}

/** 仓库是登记过的作者、但发帖人认不出来：不动按钮，先让管理员点一下 */
async function askAdminRepoUpdate(env, message, slot, repoLink, said) {
  if (!env.ADMIN_CHAT_ID) return false;
  const from = message.from || {};
  const plat = platFromRepoHint(slot, repoLink, said);
  const target = repoReleasesUrl(repoLink);
  const pendKey = `${from.id || 0}_${message.message_id}`;
  const pending = await readModifiedPending(env);
  pending[pendKey] = { url: target, at: Date.now(), ...(plat ? { plat } : {}) };
  try {
    await env.STATS.put(MODIFIED_LINK_KEY, JSON.stringify(pending));
  } catch {
    return false;
  }
  const platLabel = plat ? (MODIFIED_PLATS[plat] || {}).label || plat : '';
  const who = personName(from) || `群友${from.id || 0}`;
  const text = [
    '🧩 有人发了已登记作者的仓库更新',
    '',
    `${who}（${from.id || 0}）在群里贴了 ${repoLink.owner}/${repoLink.repo} 的新版本说明：`,
    groupMessageUrl(message.message_id),
    '',
    `这个仓库登记在「${slot.who}」名下，但发帖人认不出是他本人（昵称或 uid 对不上）。`,
    `要换的话，我把「${slot.who}${platLabel ? ' ' + platLabel : ''}」指到这个仓库的 Releases 页：`,
    target,
    '',
    '不是他本人发的就先别动。',
  ].join('\n');
  const kb = {
    inline_keyboard: [[
      { text: `✅ 换到「${slot.who}${platLabel ? ' ' + platLabel : ''}」`, callback_data: `m:linkadmin:${slot.key}:${pendKey}` },
      { text: '🚫 先不动', callback_data: 'm:skip' },
    ]],
  };
  return Boolean(await sendMessage(env, String(env.ADMIN_CHAT_ID), text, false, null, kb));
}

/** 白名单作者只发了文字（更新日志 / 版本说明）：记一条，回他一句，按钮一条都不动 */
async function noteModifiedText(env, chat, message) {
  if (!message.message_id) return false;
  if (!chat || chat.type === 'private') return false;
  if (String(chat.id) !== String(await groupChatId(env))) return false;
  const from = message.from || {};
  if (!from.id || from.is_bot) return false;

  const said = String(message.text || message.caption || '').trim();
  if (!said || said.startsWith('/') || said.length < 8) return false;
  // 得真的在讲版本动态：有「更新/修复/发版…」且带版本号或链接，别把闲聊当说明
  if (!MODIFIED_NOTE_RE.test(said)) return false;
  if (!MODIFIED_VER_RE.test(said) && !MODIFIED_LINK_RE.test(said)) return false;

  const authors = await readModifiedAuthors(env);
  const mine = authors[String(from.id)] || null;
  if (!mine || !mine.slot) return false;          // 不是白名单作者，一个字都不回
  const slot = await slotByKey(env, mine.slot);
  if (!slot) return false;

  // 同一个人 20 分钟内只回一次，连发几条说明别连环弹
  const coolKey = `modified-note:${from.id}`;
  if (await cached(coolKey)) return true;
  await remember(coolKey, 20 * 60);

  const url = groupMessageUrl(message.message_id);
  const ver = (said.match(MODIFIED_VER_RE) || [''])[0];
  const brief = said.replace(/\s+/g, ' ').slice(0, 60);
  try {
    const notes = await readModifiedNotes(env);
    notes[slot.key] = { at: Date.now(), msgId: message.message_id, url, brief, ver };
    await env.STATS.put(MODIFIED_NOTE_KEY, JSON.stringify(notes));
  } catch { /* 记不上不影响回他 */ }

  const text = [
    '🧩 收到',
    '',
    `你这条更新说明我记下了${ver ? `（${ver}）` : ''}：`,
    url,
    '',
    `按钮「${slot.label}」现在指的还是有安装包的那条，没动。`,
    `等你把安装包发出来（${MODIFIED_PLATS_ASK_HINT(slot)}），我再问你一句要不要换上去。`,
    '',
    '（这条只有你能看到）',
  ].join('\n');
  const delivered = await sendEphemeral(env, chat.id, from.id, text, null)
    || await sendMessage(env, String(from.id), text, false, null, null);
  return Boolean(delivered);
}

/**
 * Coda 原版作者在群里发版（.ipa 或 GitHub Release 链接）：直接把「最新正式版 / 最新测试版」指过去。
 * 返回 true 表示这条消息已经归这里管——别再送去插件收件，官方安装包不是插件。
 */
async function maybeTrackOriginal(env, chat, message) {
  if (!message || !message.message_id) return false;
  if (!chat || chat.type === 'private') return false;
  if (String(chat.id) !== String(await groupChatId(env))) return false;
  const from = message.from || {};
  if (!from.id || from.is_bot) return false;
  if (String(from.id) !== ORIGINAL_UID) return false;

  const doc = message.document || {};
  const fileName = doc.file_name || '';
  const said = String(message.text || message.caption || '');
  const isIpa = /\.ipa$/i.test(fileName);
  // 作者发版时帖的是 GitHub Release 卡片，正文里没有附件，靠链接认
  const isRelease = /github\.com\/Wow-CaiCai\/Coda\/releases/i.test(said);
  if (!isIpa && !isRelease) return false;        // .zip 是 Mac 版，不参与；闲聊也不碰

  const beta = /beta|测试/i.test(`${fileName} ${said}`) || /\/releases\/tag\/v?[\d.]*-beta/i.test(said);
  const key = beta ? 'beta' : 'stable';
  const map = await readOriginalMap(env);
  if (Number(map[key].msgId) === Number(message.message_id)) return true;   // 就是这条，不用重复写

  const ver = (said.match(/\bv?\d+\.\d+(?:\.\d+)?(?:-beta\d*)?\b/i) || [''])[0];
  map[key] = {
    msgId: message.message_id,
    url: groupMessageUrl(message.message_id),
    at: Date.now(),
    file: fileName,
    ver,
    by: personName(from),
  };
  try {
    await env.STATS.put(ORIGINAL_MSG_KEY, JSON.stringify({ stable: map.stable, beta: map.beta }));
  } catch (error) {
    console.error('记原版链接失败', error && error.message);
  }
  if (env.ADMIN_CHAT_ID) {
    await sendMessage(env, String(env.ADMIN_CHAT_ID), [
      `🎧 原版${beta ? '测试版' : '正式版'}已经指过去`,
      '',
      `${personName(from)} 在群里发了新的${beta ? '测试版' : '正式版'}${ver ? `（${ver}）` : ''}：`,
      map[key].url,
      '',
      '群里点「🎧 Coda 原版」，那两个按钮已经跟着变了，不用重发置顶卡。',
    ].join('\n'), false, null, null);
  }
  return true;
}

/**
 * 群里来了一条疑似二改版新版：认得出作者就只问他本人一句，认不出就问管理员。
 * 返回 true 表示这条消息已经被这边接管（后面不用再走随口问那套）。
 * 没带安装包的群消息在第一行就返回，不读 KV，不占额度。
 */
/** 认不出是谁的二改版：给管理员一张审卡，里面说清是谁发的、能一键新增或并到老作者 */
function modifiedReviewCard(nick, authorId, fileName, url, messageId, linkUrl = '') {
  const text = [
    '🧩 有个新的二改版等你审',
    '',
    fileName ? `文件名：${fileName}` : `只发了链接：${linkUrl || ''}`,
    `发送人：${nick}（${authorId}）`,
    url,
    '',
    '这人不在二改作者白名单里，文件里也没写 7obu / ℛℴ𝒷𝓈ℴ𝓃。',
    `如果是新的作者，点第一个按钮：群友面板会多一行「${nick}二改版」，指到这条。`,
    '如果是他们俩的包被转发，就点对应的「并到」。',
  ].join('\n');
  const kb = {
    inline_keyboard: [
      [{ text: `➕ 新增「${nick}二改版」`, callback_data: `m:new:${messageId}` }],
      MODIFIED_SLOTS.map((slot) => ({
        text: `👉 并到${slot.who}`,
        callback_data: `m:ask:${slot.key}:${messageId}`,
      })),
      [{ text: '👀 直接打开这条', url: msgDeepLink(messageId) }],
      [{ text: '🚫 先不动', callback_data: 'm:skip' }],
    ],
  };
  return { text, kb };
}

/**
 * 群主回填：在群里回复某位作者发的那条安装包，说一句「设为最新」，
 * 那位作者对应的按钮就直接指到那一条。
 * 只给两种情况用：作者当时发的时候机器人没跟上（比如上线前），或者自动跟新写失败。
 * 只认管理员，别人说这句一点用都没有。
 */
async function adminBackfillModified(env, message) {
  const from = message.from || {};
  if (!env.ADMIN_CHAT_ID || String(from.id) !== String(env.ADMIN_CHAT_ID)) return false;
  const said = String(message.text || message.caption || '');
  if (!/设为最新|指到这条|指到这条上|\/modbind/i.test(said)) return false;
  const target = message.reply_to_message || null;
  if (!target) {
    await sendMessage(env, String(env.ADMIN_CHAT_ID),
      '要回填的话，在群里回复那位作者发的那条安装包，再说「设为最新」——回复哪条，按钮就指哪条。',
      false, null, null);
    return true;
  }
  const doc = target.document || {};
  const fileName = String(doc.file_name || '');
  const packPlat = modifiedPackPlat(fileName);
  const saidThere = String(target.text || target.caption || '');
  const linkUrl = packPlat ? null : modifiedLinkTarget(saidThere);
  if (!packPlat && !linkUrl) {
    await sendMessage(env, String(env.ADMIN_CHAT_ID), '你回复的那条既不是安装包、也没有链接，没法设成指向。', false, null, null);
    return true;
  }
  const author = target.from || target.forward_from || null;
  if (!author || !author.id) {
    await sendMessage(env, String(env.ADMIN_CHAT_ID), '这条看不出是谁发的（匿名或转发得太干净），认不出该记到哪位作者名下。', false, null, null);
    return true;
  }
  const authors = await readModifiedAuthors(env);
  const nameHay = `${author.first_name || ''} ${author.last_name || ''} ${author.username || ''}`;
  const owned = authors[String(author.id)] && authors[String(author.id)].slot;
  const byName = guessModifiedSlot(nameHay);
  const slotKey = owned || byName || null;
  if (!slotKey) {
    await sendMessage(env, String(env.ADMIN_CHAT_ID),
      `认不出「${personName(author)}」是哪位作者。要认他的话，得先在后台把这条包当新作者加进去。`, false, null, null);
    return true;
  }
  const slot = await slotByKey(env, slotKey);
  if (!slot) return false;
  const msgId = target.message_id;
  const plat = packPlat === 'ios' ? null : packPlat;
  const iosOk = packPlat === 'ios' && (!slot.hideIos || (slot.plats || []).includes('ios'));
  let ok = false;
  const ver = (fileName.match(MODIFIED_VER_RE) || [''])[0] || '';
  try {
    if (plat) {
      await applyModifiedPlat(env, slot.key, plat, msgId, author, fileName, false, { auto: false, ver, byAdmin: true });
      ok = true;
    } else if (iosOk) {
      await applyModified(env, slot.key, msgId, author, fileName, false, { auto: false, ver, byAdmin: true, plat: 'ios' });
      ok = true;
    }
  } catch (error) {
    console.error('回填二改版指向失败', error && error.message);
  }
  const platLabel = plat ? (MODIFIED_PLATS[plat] || {}).label || plat : 'iOS 版';
  const targetLabel = plat ? `${slot.who} ${platLabel}` : slot.label;
  await sendMessage(env, String(env.ADMIN_CHAT_ID), ok
    ? [
      '✅ 指过去了',
      '',
      `「${targetLabel}」现在指：${fileName || linkUrl}`,
      groupMessageUrl(msgId),
      '',
      '群友点面板上那个按钮就直接到这条，置顶卡不用重发。',
    ].join('\n')
    : [
      '⚠️ 没写进去',
      '',
      `「${slot.who}」这位作者没有 ${platLabel}，或者这次 KV 写入失败（今天额度满了）。`,
      '要换别的平台，回复那条包的时候把平台说清楚点，比如「设为安卓最新」。',
    ].join('\n'), false, null, null);
  return true;
}

async function maybeAskModifiedUpdate(env, chat, message) {
  // 先看是不是群主在回填（回复某条包 + 「设为最新」）：这条优先，别被下面的自动跟新抢走
  if (await adminBackfillModified(env, message)) return true;
  const doc = message.document || {};
  const fileName = doc.file_name || '';
  // 先认平台：iOS 的 ipa、安卓的 apk、Windows 的 exe/[windows-x64].zip
  // 一个都不沾（纯文字更新日志）：走另一种处理（只记录 + 回他一句，不动按钮）
  const packPlat = modifiedPackPlat(fileName);
  const saidText = message.text || message.caption || '';
  // 没带文件：也认「贴个链接说更新了」这条路（他常把包丢在别的频道，本群只留链接）
  const linkUrl = packPlat ? null : modifiedLinkTarget(saidText);
  // 还有一种：贴的是自己仓库里的公告页 / commit / tag（不是 Releases 页），
  // 认得出作者、且这个仓库是他登记的，就折算成那个仓库的 Releases 页再问他
  const repoLink = (!packPlat && !linkUrl) ? modifiedGhRepoLink(saidText) : null;
  if (!packPlat && !linkUrl && !repoLink) return await noteModifiedText(env, chat, message);

  const from = message.from || {};
  if (!from.id || from.is_bot || !message.message_id) return false;
  if (!chat || chat.type === 'private') return false;
  if (String(chat.id) !== String(await groupChatId(env))) return false;

  const said = saidText;
  const hay = `${fileName}\n${said}`;
  const authors = await readModifiedAuthors(env);
  const entries = Object.values(authors).filter((a) => a && a.slot);
  let mine = authors[String(from.id)] || null;

  // 白名单还没绑 uid 时，先按昵称认领：只在那个槽位没被任何 uid 占住时才生效，
  // 所以真身第一次发包就把 uid 锁死，之后有人改昵称冒充 7obu 也没用
  if (!mine) {
    const nameHay = `${from.first_name || ''} ${from.last_name || ''} ${from.username || ''}`;
    const nameSlot = guessModifiedSlot(nameHay);
    if (nameSlot && !entries.some((a) => a.slot === nameSlot)) {
      mine = { slot: nameSlot, name: personName(from), at: 0, byName: true };
    }
  }

  const slotFromText = guessModifiedSlot(hay);
  const isGeneric = MODIFIED_GENERIC_RE.test(hay);

  // 贴的是自己仓库的页面：折算成那个仓库的 Releases 页，平台按仓库名/正文认
  // 仓库不是他登记的就当普通文字说明，不碰按钮（免得别人贴个仓库链接就把按钮换走）
  let updateUrl = linkUrl;
  let updatePlat = null;
  let repoBoard = '';
  if (repoLink) {
    let mineSlot = mine && mine.slot ? await slotByKey(env, mine.slot) : null;
    // 认不出是谁发的（昵称改了、uid 还没绑），但仓库登记在某位作者名下：
    // 不猜人、也不动按钮，交给你一键确认
    if (!mineSlot || !slotOwnsRepo(mineSlot, repoLink)) {
      // 认得出的作者贴了别人仓库的链接：当他只是在说事情，不动按钮、也不打扰你
      if (mine) return await noteModifiedText(env, chat, message);
      const owner = (await readModifiedSlots(env)).find((sl) => slotOwnsRepo(sl, repoLink)) || null;
      if (!owner) return await noteModifiedText(env, chat, message);
      return await askAdminRepoUpdate(env, message, owner, repoLink, said);
    }
    updateUrl = repoReleasesUrl(repoLink);
    updatePlat = platFromRepoHint(mineSlot, repoLink, said);
    repoBoard = `${repoLink.owner}/${repoLink.repo}`;
  }

  // 白名单作者本人发新版：只问他本人
  // 别人转发已认下作者的版本：不是他能决定的，静默放过，谁都别打扰
  // 不带作者名、只说「二改 / 魔改 / 重制版」的新包：给你发待审核
  if (!mine) {
    if (slotFromText) return false;
    if (!isGeneric) {
      // 带安装包、但认不出是谁发的：只要正文里贴的是登记作者的仓库，就别静默丢掉。
      // 以前这里直接 return false —— 作者换了昵称或 uid 没绑定时，他发的新包对群主
      // 是完全隐形的：按钮不换、也没有任何一条提示。认出仓库就交群主一张卡自己判断。
      const repoHint = modifiedGhRepoLink(saidText);
      const owner = repoHint
        ? ((await readModifiedSlots(env)).find((sl) => slotOwnsRepo(sl, repoHint)) || null)
        : null;
      if (owner) return await askAdminRepoUpdate(env, message, owner, repoHint, said);
      return false;
    }
  }

  const url = updateUrl || groupMessageUrl(message.message_id);
  const slotKey = (mine && mine.slot) || null;
  // 这位作者有没有这个平台：7obu 只发 iOS，别人转来的 apk 不归他
  const plat = packPlat === 'ios' ? null : (packPlat || updatePlat);
  const slotForPlat = slotKey ? await slotByKey(env, slotKey) : null;
  if (plat && !(slotForPlat && (slotForPlat.plats || []).includes(plat))) return false;

  if (slotKey) {
    if (plat) {
      const pmap = await readModifiedPlatMap(env);
      const rec = pmap[`${slotKey}:${plat}`];
      // 同一条消息、或者同一个地址，都算已经在指了，不再问
      if (rec && (Number(rec.msgId) === Number(message.message_id) || rec.url === url)) return false;
    } else {
      const map = await readModifiedMap(env);
      if (map[slotKey] && map[slotKey].url === url) return false;   // 已经指的就是这条
    }
  }

  // 同一个人半小时内只问一次：连发两条包时别连环弹；不同平台分开算，iOS + Windows 一起发也各问一次
  const coolKey = `modified-ask:${from.id}:${updateUrl ? `link:${plat || '-'}` : (plat || 'ios')}`;
  // 真的安装包不受半小时冷却限制：他连发两条（先发错了又补一条对的），按钮要跟到最后那条。
  // 冷却只挡「只发链接 / 只发文字」那种容易重复打扰的情况。
  if (!packPlat && await cached(coolKey)) return true;
  // 他刚发过安装包（已经问过一轮），紧接着一条链接是在补充说明，别再单开一张卡
  if (updateUrl && await cached(`modified-ask:${from.id}:packsent`)) return true;
  await remember(coolKey, 30 * 60);
  if (!updateUrl) await remember(`modified-ask:${from.id}:packsent`, 30 * 60);

  // 只发了链接、没发文件：问的也是他自己，确认后才写进按钮
  if (slotKey && updateUrl) {
    const slot = await slotByKey(env, slotKey);
    if (!slot) return false;
    const pendKey = `${from.id}_${message.message_id}`;
    const pending = await readModifiedPending(env);
    pending[pendKey] = { url: updateUrl, at: Date.now(), ...(plat ? { plat } : {}) };
    try {
      await env.STATS.put(MODIFIED_LINK_KEY, JSON.stringify(pending));
    } catch {
      return false;   // 存不下就别问，问了点了也对不上
    }
    const platLabel = plat ? (MODIFIED_PLATS[plat] || {}).label || plat : '';
    const targetLabel = plat ? `${slot.who} ${platLabel}` : slot.label;
    const text = [
      '🧩 检测到二改版更新',
      '',
      fileName
        ? `你这条带了文件（${fileName}），但我认不出是哪个平台，只看得出链接。看着像新版（${slot.who}）：`
        : repoBoard
          ? `你发的这条讲的是 ${repoBoard} 的新版本。我把它折算成这个仓库的 Releases 页（永远指向最新那一版）：`
          : `你刚发的这条不是安装包，是${/github\.com/i.test(updateUrl) ? '一个 GitHub Release 链接' : '个链接'}，看着像新版（${slot.who}）：`,
      updateUrl,
      '',
      `要不要把它换到群友面板「${targetLabel}」这个按钮上？`,
      repoBoard
        ? '换了以后群友点一下就到 Releases 页，那里永远是最新那一版。'
        : '换了以后群友点一下就直接到这条。',
      '',
      '（这条只有你能看到）',
    ].join('\n');
    const kb = {
      inline_keyboard: [[
        { text: `✅ 换到「${targetLabel}」`, callback_data: `m:link:${slot.key}:${pendKey}` },
        { text: '🚫 先不换', callback_data: 'm:skip' },
      ]],
    };
    const delivered = await sendEphemeral(env, chat.id, from.id, text, kb)
      || await sendMessage(env, String(from.id), text, false, null, kb);
    return Boolean(delivered);
  }

  // 认得出是哪个作者（白名单里）：只问他自己，别人看不到
  if (slotKey) {
    const slot = await slotByKey(env, slotKey);
    const platLabel = plat ? (MODIFIED_PLATS[plat] || {}).label || plat : '';
    const targetLabel = plat ? `${slot.who} ${platLabel}` : slot.label;

    // 作者本人发的真安装包（apk/ipa/exe/zip）：直接指到最新这条，不再问他「要不要换」。
    // 以前这里发一张「要不要换」的卡等他点，他不点按钮就永远停在旧包上——面板看着像没更新，
    // 其实是他没空点那张只有他自己能看见的卡。他只管发包，按钮该自己跟上。
    // iOS 那边存的是「整槽一条」（map[slot.key]），安卓/Windows 才是按平台存，两条路得分开写
    const iosOk = packPlat === 'ios' && (Boolean(slot && !slot.hideIos) || ((slot && slot.plats) || []).includes('ios'));
    const autoTarget = plat ? plat : (iosOk ? 'ios' : null);
    if (autoTarget) {
      const ver = (String(fileName).match(MODIFIED_VER_RE) || [''])[0] || '';
      const bound = Boolean(authors[String(from.id)]);
      let wrote = true;
      try {
        // 第一次认下这个人时顺手把 uid 锁死（多花一次写）；之后每次发包只写一份指向
        if (plat) {
          await applyModifiedPlat(env, slot.key, plat, message.message_id, from, fileName, !bound, { auto: true, ver });
        } else {
          await applyModified(env, slot.key, message.message_id, from, fileName, !bound, { auto: true, ver, plat: 'ios' });
        }
      } catch (error) {
        wrote = false;
        console.error('自动跟新二改版指向失败', error && error.message);
      }
      const text = wrote
        ? [
          '✅ 已经指到最新这条',
          '',
          `群友面板「${targetLabel}」现在就是：`,
          fileName ? `${fileName}${ver ? `（${ver}）` : ''}` : url,
          '',
          '群友点一下就到这里，不用你再说一遍，也不用点任何按钮。',
          '下次再发包，我照样跟着换。',
          '',
          '（这条只有你能看到）',
        ].join('\n')
        : [
          '⚠️ 这条没能写进去',
          '',
          `群友面板「${targetLabel}」还指着上一条：`,
          url,
          '',
          '多半是今天 KV 写入额度满了（一天 1000 次）。额度北京 0 点重置，重发一次包我就再试一遍；',
          '着急的话让群主在后台「🧩 二改版指向」里手动换一下。',
          '',
          '（这条只有你能看到）',
        ].join('\n');
      await sendEphemeral(env, chat.id, from.id, text, null)
        || await sendMessage(env, String(from.id), text, false, null, null);
      // 换向是静默动作：作者本人有 ephemeral，群主那边以前什么都看不到
      await notifyModifiedAutoAdmin(env, { slot, plat, targetLabel, fileName, ver, url, from, wrote });
      // 群友也该知道：写成功才公开，没换成只在私聊里说
      if (wrote) await announceModifiedAuto(env, { slot, plat, platLabel, targetLabel, fileName, ver, url, from });
      return true;
    }

    const text = [
      '🧩 检测到二改版更新',
      '',
      `你刚发的这条看着是新的 Coda 二改版（${plat ? `${slot.who} ${platLabel}` : slot.who}）`,
      `文件名：${fileName}`,
      url,
      '',
      `要不要把它换到群友面板「${targetLabel}」这个按钮上？`,
      '换了以后群友点一下就直接到这条，不用你再说一遍。',
      '',
      '（这条只有你能看到）',
    ].join('\n');
    const kb = {
      inline_keyboard: [[
        {
          text: `✅ 换到「${plat ? platLabel : slot.who}」`,
          callback_data: plat
            ? `m:set:${slot.key}:${plat}:${message.message_id}`
            : `m:set:${slot.key}:${message.message_id}`,
        },
        { text: '🚫 先不换', callback_data: 'm:skip' },
      ]],
    };
    // 记下「这条包是谁发的」：这张卡只发给本人，但点按钮时也要认一次人，
    // 不然谁拿到按钮（客户端异常、截图后手动构造 data）都能把自己写成该槽位的作者。
    try {
      await env.STATS.put(`modified-pend:${message.message_id}`, String(from.id), { expirationTtl: 7 * 24 * 3600 });
    } catch { /* 存不下就按老卡片放行，别把正常流程卡死 */ }
    const delivered = await sendEphemeral(env, chat.id, from.id, text, kb)
      || await sendMessage(env, String(from.id), text, false, null, kb);
    return Boolean(delivered);
  }

  // 认不出是谁的版本：交给你审，别拿群友试
  if (!env.ADMIN_CHAT_ID) return false;
  const nick = personName(from) || `群友${from.id}`;
  const card = modifiedReviewCard(nick, from.id, fileName, url, message.message_id, linkUrl);
  return Boolean(await sendMessage(env, String(env.ADMIN_CHAT_ID), card.text, false, null, card.kb));
}

/** 确认要换：写指向 + 把这个发帖人认成该槽位的作者 */
async function applyModified(env, slotKey, msgId, from, file, bindAuthor = true, extra = null) {
  const map = await readModifiedMap(env);
  const prev = map[slotKey] || {};
  const record = {
    url: groupMessageUrl(msgId),
    msgId,
    at: Date.now(),
    fromId: from.id || 0,
    fromName: personName(from),
    file: file || '',
    ...(prev.who ? { who: prev.who, label: prev.label } : {}),
    ...(extra || {}),
  };
  map[slotKey] = record;
  await env.STATS.put(MODIFIED_MSG_KEY, JSON.stringify(map));

  // 只有作者本人点了确认才算「认下这个作者」；你替他绑的只是换链接，不动白名单
  if (bindAuthor && from.id) {
    const authors = await readModifiedAuthors(env);
    authors[String(from.id)] = { slot: slotKey, name: record.fromName, at: record.at };
    await env.STATS.put(MODIFIED_AUTHOR_KEY, JSON.stringify(authors));
  }
  return record;
}

async function readModifiedPlatMap(env) {
  try {
    const raw = await env.STATS.get(MODIFIED_PLAT_KEY);
    if (!raw) return {};
    const data = JSON.parse(raw);
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

/** 某作者某平台现在指的哪一条：KV 里记的优先，没有就用内置默认（还没有就是空） */
async function modifiedPlatTarget(env, slot, plat, platMap) {
  const map = platMap || await readModifiedPlatMap(env);
  const rec = map[`${slot.key}:${plat}`] || null;
  const def = (slot.platDefaults && slot.platDefaults[plat]) || null;
  // 默认值可能是消息 id，也可能是完整链接（安卓那条在 topic 1 里，链接里的 /1/ 不能丢）
  const defUrl = def && String(def);
  const msgId = (rec && Number(rec.msgId))
    || (def ? Number(defUrl.split('/').pop()) : 0)
    || 0;
  if (!rec && !def) return null;
  return {
    url: (rec && rec.url) || (defUrl && defUrl.includes('://') ? defUrl : msgDeepLink(msgId)),
    msgId,
    at: (rec && rec.at) || 0,
    rec,
  };
}

/** 换某作者某平台的按钮指向：只动这一个平台，iOS 那条和别的作者都不受影响 */
async function applyModifiedPlat(env, slotKey, plat, msgId, from, file, bindAuthor = true, extra = null) {
  const map = await readModifiedPlatMap(env);
  const record = {
    url: groupMessageUrl(msgId),
    msgId,
    at: Date.now(),
    fromId: from.id || 0,
    fromName: personName(from),
    file: file || '',
    plat,
    ...(extra || {}),
  };
  map[`${slotKey}:${plat}`] = record;
  await env.STATS.put(MODIFIED_PLAT_KEY, JSON.stringify(map));

  if (bindAuthor && from.id) {
    const authors = await readModifiedAuthors(env);
    if (!authors[String(from.id)]) {
      authors[String(from.id)] = { slot: slotKey, name: record.fromName, at: record.at };
      await env.STATS.put(MODIFIED_AUTHOR_KEY, JSON.stringify(authors));
    }
  }
  return record;
}

/**
 * 自动跟新之后给群主递一条：按钮换向是静默动作，以前只有作者本人在 ephemeral 里看得见，
 * 群主那边永远不知道作者发包时按钮跟没跟。同一作者同一平台半小时只递一条，别连发刷屏。
 */
async function notifyModifiedAutoAdmin(env, info) {
  if (!env.ADMIN_CHAT_ID || !info || !info.slot) return;
  const key = `mod-auto-admin:${info.slot.key}:${info.plat || 'ios'}`;
  if (await cached(key)) return;
  await remember(key, 30 * 60);
  const who = info.from ? personName(info.from) : '作者';
  const what = info.fileName ? `${info.fileName}${info.ver ? `（${info.ver}）` : ''}` : info.url;
  const lines = info.wrote
    ? [
      '🧩 二改版按钮已自动跟着换',
      '',
      `${who} 在群里发了新包：`,
      what,
      '',
      `群友面板「${info.targetLabel}」现在指向：`,
      info.url,
    ]
    : [
      '⚠️ 二改版按钮没能跟着换',
      '',
      `${who} 发了新包，但这条没写进去（多半是当天 KV 写入额度满了）：`,
      what,
      '',
      `群友面板「${info.targetLabel}」还指着上一条，可以在后台「🧩 二改版指向」里手动换。`,
    ];
  try {
    await sendMessage(env, String(env.ADMIN_CHAT_ID), lines.join('\n'), false, null, null);
  } catch (error) {
    console.error('通知群主二改版换向失败', error && error.message);
  }
}

/**
 * 群里公开一条：作者发了新版、二改版按钮跟着换，群友也该知道点进去就是新包。
 * 只在他真写成功时发（没换成别拿去群里打扰）；同一作者同一平台 10 分钟内只留一条，
 * 连发两条包（先发错了又补一条对的）就地把那条改成最新，不再冒第二条。
 */
async function announceModifiedAuto(env, info) {
  if (!env.GROUP_CHAT_ID || !info || !info.slot) return;
  const key = `mod-auto-pub:${info.slot.key}:${info.plat || 'ios'}`;
  const what = info.fileName ? `${info.fileName}${info.ver ? `（${info.ver}）` : ''}` : info.url;
  const text = [
    '🧩 群友二改版已更新',
    '',
    `${info.slot.who} 发了新的${info.platLabel ? ` ${info.platLabel}` : '版本'}：`,
    what,
    '',
    `群友面板里「${info.targetLabel}」已经指到这条，点一下拿到的就是这个包。`,
    '（作者下次再发包，指向会自己跟着换，不用重发置顶卡。）',
  ].join('\n');
  const kb = { inline_keyboard: [[{ text: '🧩 打开群友二改版', callback_data: 'p:modified' }]] };
  // 十分钟窗口内已经发过一条：原地改成最新那版，别再冒第二条
  const prev = await recall(key);
  if (prev && await editCard(env, String(env.GROUP_CHAT_ID), Number(prev), text, kb)) return;
  const sent = await sendMessage(env, String(env.GROUP_CHAT_ID), text, false, null, kb);
  if (sent) await rememberValue(key, String(sent), 10 * 60);
}

/** 后台看一眼：每个作者现在指向哪条、谁绑的、什么时候 */
async function modifiedStatusText(env) {  const map = await readModifiedMap(env);
  const authors = await readModifiedAuthors(env);
  const slots = await readModifiedSlots(env);
  const notes = await readModifiedNotes(env);
  const lines = ['🧩 二改版指向', ''];
  for (const slot of slots) {
    const item = map[slot.key];
    lines.push(slot.label + (slot.dynamic ? '（新增）' : ''));
    lines.push(`  ${item && item.url ? item.url : `${slot.defaultUrl}（默认）`}`);
    if (item && item.url) {
      lines.push(`  ${jst(item.at)} · ${item.fromName || '（没记）'}${item.file ? ` · ${item.file}` : ''}${item.ver ? ` · ${item.ver}` : ''}${item.auto ? ' · 自动跟' : ''}`);
    }
    // 跨平台：安卓 / Windows 各自指到哪条，没发就写「还没发」
    for (const plat of (slot.plats || [])) {
      const tgt = await modifiedPlatTarget(env, slot, plat);
      const platLabel = (MODIFIED_PLATS[plat] || {}).label || plat;
      // 一行看清：指到哪条、什么时候、作者发的什么文件、是自动跟的还是人手点的
      if (!tgt) {
        lines.push(`  ${platLabel}：还没发`);
      } else {
        const rec = tgt.rec || {};
        const bits = [];
        if (rec.at) bits.push(jst(rec.at));
        if (rec.file) bits.push(rec.file);
        if (rec.auto) bits.push('自动跟');
        lines.push(`  ${platLabel}：${tgt.url}${bits.length ? ` · ${bits.join(' · ')}` : '（内置默认）'}`);
      }
    }
    // 他发过文字说明但还没发包：标一条，方便你判断是不是该催
    const note = notes[slot.key];
    if (note && note.at) {
      const newer = item && item.at ? Number(note.at) > Number(item.at) : true;
      lines.push(`  ${newer ? '⚠️ ' : ''}最近说明：${jst(note.at)}${note.ver ? ` · ${note.ver}` : ''} · ${note.url}`);
    }
    lines.push('');
  }
  const who = Object.entries(authors).filter(([, a]) => a && a.slot);
  lines.push(who.length
    ? `作者白名单：${who.map(([uid, a]) => `${a.name || '?'}${a.username ? ` @${a.username}` : ''}（${uid}）→${a.slot}`).join('、')}`
    : '作者白名单还是空的：现在靠昵称认人，哪位作者发一次包、你点一次确认，就把他的 uid 锁进来。');
  lines.push('');
  lines.push('认得出的作者本人发安装包：直接指到最新那条，不再问他、也不问你（他只管发，按钮自己跟）；');
  lines.push('别人转发他们的版本：不理，谁都不打扰；');
  lines.push('不在白名单、又只说「二改/魔改/重制版」的新包：发给你审，点「新增」就多一行按钮。');
  lines.push('作者只发链接/只发日志不发包：那一支仍然问他本人一句，他不点就不动按钮（带 ⚠️ 标记说明比按钮新）。');
  lines.push('群友点「🧩 群友二改版」拿到的就是这里记的链接，置顶卡不用重发。');
  lines.push('要手动换某一条（比如上线前作者已经发过、机器人没跟上）：在群里回复那条安装包，发一句「设为最新」。');

  // 原版两条：只读展示，作者一发包就自动跟，不用你点
  const orig = await readOriginalMap(env);
  lines.push('');
  lines.push('🎧 Coda 原版（作者发版自动跟，不用点）');
  lines.push(`  正式版：${orig.stable.url}${orig.stable.at ? ` · ${jst(orig.stable.at)}` : '（默认）'}`);
  lines.push(`  测试版：${orig.beta.url}${orig.beta.at ? ` · ${jst(orig.beta.at)}` : '（默认）'}`);
  return lines.join('\n');
}

// ---------------- 群里的投稿 ----------------

/** 群里 3600 人，普通聊天不要往 GitHub 送：只有文件或插件链接才转 */
function looksLikeSubmission(message) {
  const doc = message.document || {};
  if (doc.file_name && /\.codaplugin$/i.test(doc.file_name)) return true;
  const text = (message.text || message.caption || '').toLowerCase();
  if (!text) return false;
  return /\.codaplugin|index\.json|raw\.githubusercontent\.com|cdn\.jsdelivr\.net|github\.com\//.test(text);
}

async function forwardToGitHub(update, env) {
  const origin = update.message || update.channel_post || update.edited_message || {};

  // 暂停收件：只记一笔进「今日投稿」，不碰 GitHub，源保持原样
  if (await intakePaused(env)) {
    await recordSubmission(env, origin);
    if (!(await cached('intake-paused-alert'))) {
      await remember('intake-paused-alert', 30 * 60);
      if (env.ADMIN_CHAT_ID) {
        const who = personName(origin.from || origin.sender_chat || {});
        const file = (origin.document && origin.document.file_name) || '一条消息';
        await sendMessage(env, String(env.ADMIN_CHAT_ID), [
          '⏸ 收件是暂停状态，有人投稿没转发',
          '',
          `${who} 在群里发了「${file}」，只记了一笔，源没有变。`,
          '要收的话先点「▶️ 恢复收件」，再让他重发一次。',
        ].join('\n'), false, null, null);
      }
    }
    return false;
  }

  // 走合批：第一包立即派发，后面跟上的包并成一批（详见 queueIngestUpdate 的注释）
  const routed = await queueIngestUpdate(env, update);
  await recordSubmission(env, origin);
  if (routed) return true;

  // 连派发/入批都失败：进补交队列，等下一轮 cron 自动再来，这条投稿就不会凭空消失
  const queued = await enqueuePendingDispatch(env, update);
  const result = { status: 0, detail: '合批派发失败' };
  console.error('dispatch 失败（已排队）', result.status, result.detail, 'queued=', queued);
  // 6 小时内只提醒一次，别刷屏
  if (!(await cached('dispatch-fail-alert'))) {
    await remember('dispatch-fail-alert', 6 * 3600);
    if (env.ADMIN_CHAT_ID) {
      await sendMessage(
        env,
        String(env.ADMIN_CHAT_ID),
        queued ? dispatchFailText(result.status, { queued: true }) : dispatchFailText(result.status),
        false,
        null,
        await backKb(env),
      );
    }
  }
  return false;
}

// ---------------- 群里发来「源里没有」的插件：先拦下来问管理员 ----------------
//
// 默认策略是不给群里陌生人自动新增插件 id（TG_ALLOW_NEW_IDS 没配就是拒）。
// 但「跳过」只落在日志里，管理员根本不知道有人投过东西，所以转发之前先自己看一眼包：
//   id 已经在清单里 → 照常转发，走原来的版本比较
//   id 是新的       → 不发 GitHub，改私聊一张卡片，等管理员点「收进插件源」
//   解析不了（太大 / 不是 ZIP / 没 plugin.json）→ 原样交回 Actions 去记账

const MAX_HOLD_BYTES = 8 * 1024 * 1024;
const REVIEW_TTL = 7 * 24 * 3600;
// 待审收件箱「空」标记：收件箱空过一次就打上，5 分钟巡检不再每轮 list 一遍
// （免费版 list 只有 1000 次/天，这个巡检光 list 一天就是 288 次）。
// 新投稿写入 review: 时会立刻把标记清成 0；标记带 30 分钟 TTL，万一没清掉最多迟半小时捞回。
const REVIEW_IDLE_KEY = 'meta:review_idle';
const REVIEW_IDLE_TTL = 30 * 60;

/** 读 Telegram 上的文件（cloud API 单文件 20MB，我们自己的上限是 8MB） */
async function tgFileBytes(env, fileId) {
  const meta = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/getFile?file_id=${encodeURIComponent(fileId)}`);
  const info = await meta.json().catch(() => ({}));
  const path = info && info.ok && info.result && info.result.file_path;
  if (!path) throw new Error((info && info.description) || 'getFile 失败');
  const file = await fetch(`https://api.telegram.org/file/bot${env.TG_BOT_TOKEN}/${path}`);
  if (!file.ok) throw new Error(`下载失败 ${file.status}`);
  return file.arrayBuffer();
}

/** 从 .codaplugin（就是个 ZIP）里只抽出 plugin.json：不落盘、不引库 */
async function zipManifest(buffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  let eocd = -1;
  const floor = Math.max(0, buffer.byteLength - 66000);
  for (let i = buffer.byteLength - 22; i >= floor; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('不是 ZIP');
  const total = view.getUint16(eocd + 10, true);
  let ptr = view.getUint32(eocd + 16, true);
  for (let n = 0; n < total; n += 1) {
    if (view.getUint32(ptr, true) !== 0x02014b50) break;
    const method = view.getUint16(ptr + 10, true);
    const compSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localOff = view.getUint32(ptr + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    if (name === 'plugin.json') {
      if (view.getUint32(localOff, true) !== 0x04034b50) throw new Error('ZIP 本地头不对');
      const start = localOff + 30 + view.getUint16(localOff + 26, true) + view.getUint16(localOff + 28, true);
      const raw = bytes.subarray(start, start + compSize);
      let plain = raw;
      if (method === 8) {
        const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        plain = new Uint8Array(await new Response(stream).arrayBuffer());
      } else if (method !== 0) {
        throw new Error(`压缩方式 ${method} 不支持`);
      }
      return JSON.parse(new TextDecoder().decode(plain));
    }
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error('包内没有 plugin.json');
}

/** plugin.json 里的名字可能是多语言对象（{zh-Hans: 'Apple Music', en: …}），取一个能看的 */
function manifestText(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object') {
    for (const key of ['zh-Hans', 'zh-Hant', 'zh', 'en', 'default']) {
      if (typeof value[key] === 'string' && value[key]) return value[key];
    }
    const first = Object.values(value).find((v) => typeof v === 'string' && v);
    return first || '';
  }
  return String(value);
}

/** 清单里现有的 id；读不到清单就返回 null —— 宁可放行，也别把正常更新全拦下来 */
async function pluginIndexMap() {
  const index = await fetchJson(INDEX_URL);
  if (!index || !Array.isArray(index.plugins)) return null;
  const map = new Map();
  for (const item of index.plugins) {
    const id = String((item && item.id) || '').trim();
    if (!id) continue;
    map.set(id, {
      author: String((item && item.author) || '').trim(),
      version: String((item && item.version) || '').trim(),
      name: String((item && item.name) || '').trim(),
    });
  }
  return map;
}

/** 插件 id 要当文件名用，只放行安全字符，挡住 ../ 这种 */
function safePid(value) {
  const pid = String(value || '').trim();
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(pid) && !pid.includes('..') ? pid : '';
}

function normalAuthor(value) {
  return String(value || '').replace(/^@/, '').replace(/\s+/g, '').toLowerCase();
}

/** 私聊卡片的 id 用 file_unique_id 前 40 位，正好塞得进 callback_data（上限 64 字节） */
function reviewUid(doc) {
  return String(doc.file_unique_id || doc.file_id || '').slice(0, 40);
}

/** 私有群的 t.me/c/ 链接：-1005717500651 → 5717500651，话题里再带 ?thread= */
function messageLink(chatId, messageId, threadId) {
  if (!chatId || !messageId) return '';
  const inner = String(chatId).replace(/^-100/, '');
  const base = `https://t.me/c/${inner}/${messageId}`;
  return threadId ? `${base}?thread=${threadId}` : base;
}

function bytesText(size) {
  const n = Number(size || 0);
  if (!n) return '大小未知';
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function reviewText(item) {
  const lines = [item.why && item.why.startsWith('版本更新')
    ? '⚠️ 群里的插件更新，作者对不上，先卡一下'
    : '🆕 群里有人发了个源里没有的插件', ''];
  if (item.why) lines.push(`❗ ${item.why}`, '');
  lines.push(`📦 ${item.name}`);
  lines.push(`🆔 ${item.pid}`);
  if (item.version) lines.push(`🏷 版本 ${item.version}`);
  if (item.author) lines.push(`👤 作者 ${item.author}`);
  if (item.desc) lines.push(`📝 ${String(item.desc).replace(/\s+/g, ' ').slice(0, 200)}`);
  lines.push(`📎 ${item.fileName} · ${bytesText(item.size)}`);
  lines.push(`👥 发送者 ${item.sender}`);
  lines.push(`🕒 ${dayKeyOf(item.at)} ${shortTime(item.at)}（北京时间）`);
  lines.push('');
  lines.push('点「✅ 收进插件源」才会真的写进去，写完约 20～30 秒清单就更新；点「🚫 不收」就当没发生，源一点不动。');
  return lines.join('\n');
}

function reviewKeyboard(item) {
  const rows = [[
    { text: '✅ 收进插件源', callback_data: `q:y:${item.uid}` },
    { text: '🚫 不收', callback_data: `q:n:${item.uid}` },
  ]];
  const link = messageLink(item.chatId, item.messageId, item.threadId);
  if (link) rows.push([{ text: '🔗 打开原消息', url: link }]);
  return { inline_keyboard: rows };
}

/** 把待审项压成一行凭据：KV 写额度用满时，靠卡片正文自己把信息带过去 */
function encodeReview(item) {
  const slim = {
    p: item.pid, f: item.fileId, n: item.fileName, s: item.size,
    c: item.chatId, m: item.messageId, t: item.threadId,
  };
  const bytes = new TextEncoder().encode(JSON.stringify(slim));
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeReview(text) {
  const hit = String(text || '').split('\n').reverse().find((line) => line.startsWith('#r'));
  if (!hit) return null;
  try {
    const b64 = hit.slice(2).trim().replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    const slim = JSON.parse(new TextDecoder().decode(bytes));
    return {
      fromCard: true,
      pid: String(slim.p || ''),
      fileId: String(slim.f || ''),
      fileName: String(slim.n || ''),
      size: Number(slim.s || 0),
      chatId: String(slim.c || ''),
      messageId: Number(slim.m || 0),
      threadId: Number(slim.t || 0),
    };
  } catch (error) {
    console.error('凭据解不开', error && error.message);
    return null;
  }
}

/**
 * 发一张待审卡：先试 KV（7 天可查、跨机房都能读），写不进去就把凭据塞进正文，
 * 这样即使当天 KV 写额度用完，按钮点下去照样能收。
 */
async function sendReviewCard(env, item) {
  let saved = false;
  try {
    await env.STATS.put(`review:${item.uid}`, JSON.stringify(item), { expirationTtl: REVIEW_TTL });
    saved = true;
    // 收件箱里来了新的，「空」标记必须立刻失效，否则催办巡检会被短路掉、看不到这条
    try { await env.STATS.put(REVIEW_IDLE_KEY, '0', { expirationTtl: REVIEW_IDLE_TTL }); } catch { /* TTL 兜底 */ }
  } catch (error) {
    console.error('待审项存不进 KV（写额度可能用完了）', error && error.message);
  }
  const text = reviewText(item) + (saved
    ? ''
    : `\n\n（今天 KV 写额度满了，这条靠下面这行找回，别删这张卡）\n#r${encodeReview(item)}`);
  const messageId = await sendMessage(env, String(env.ADMIN_CHAT_ID), text, false, null, reviewKeyboard(item));
  return { saved, messageId, text };
}

/** 统一出口：所有邮件都从这里走 Resend，没配密钥就静默跳过 */
async function sendResend(env, subject, text) {
  const token = String((env && env.RESEND_API_KEY) || '').trim();
  const to = String((env && env.RESEND_TO) || '').trim();
  if (!token || !to || !text) return false;
  const from = String((env && env.RESEND_FROM) || 'Coda 小助理 <onboarding@resend.dev>').trim();
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from,
        to: [to],
        subject: String(subject || 'Coda 插件源').slice(0, 120),
        text: String(text).slice(0, 4000),
      }),
    });
    if (!res.ok) {
      const body = await res.text();
      console.error('邮件没发出去', res.status, String(body).slice(0, 200));
      await noteMailError(env, `HTTP ${res.status} ${String(body).slice(0, 160)}`);
      return false;
    }
    return true;
  } catch (error) {
    const detail = String((error && error.message) || error);
    console.error('邮件出错', detail);
    await noteMailError(env, detail);
    return false;
  }
}

/** 邮件挂了别只写 console：留一条给健康口 / 自检看，免得悄悄丢信 */
async function noteMailError(env, detail) {
  if (!env || !env.STATS) return;
  try {
    await env.STATS.put('meta:mail_error', JSON.stringify({
      at: Math.floor(Date.now() / 1000), detail: String(detail).slice(0, 200),
    }), { expirationTtl: 7 * 24 * 3600 });
  } catch { /* 留痕失败就算了，别连累主流程 */ }
}

/**
 * 待审邮件：新插件被拦下时，同步往维护者邮箱发一封中文信。
 * 没配 RESEND_API_KEY / RESEND_TO 就静默跳过，不影响 Telegram 那条卡。
 */
async function mailPendingReview(env, item) {
  const token = String((env && env.RESEND_API_KEY) || '').trim();
  const to = String((env && env.RESEND_TO) || '').trim();
  if (!token || !to || !item || !item.name) return false;
  const ver = item.version ? `v${item.version}` : '';
  let total = 0;
  try {
    total = (await pendingReviews(env)).length;
  } catch { total = 0; }

  const lines = [
    item.why && item.why.startsWith('版本更新')
      ? '群里有人发了已有插件的新版本，但作者对不上，先卡下来等你确认。'
      : '群里有人投了个源里还没有的插件，等你确认。',
    '',
    ...(item.why ? [`原因：${item.why}`, ''] : []),
    `插件：${item.name}${ver ? ` ${ver}` : ''}`,
    `作者：${item.author || '未标注'}`,
    `投稿人：${item.sender || '未知'}`,
    `时间：${dayKeyOf(item.at)} ${shortTime(item.at)}`,
  ];
  const cid = String(item.chatId || '');
  if (cid.indexOf('-100') === 0 && Number(item.messageId)) {
    const link = `https://t.me/c/${cid.slice(4)}/${item.messageId}${item.threadId ? `?thread=${item.threadId}` : ''}`;
    lines.push(`原消息：${link}`);
  }
  lines.push('');
  lines.push('怎么处理：');
  lines.push('· 回 Telegram，点我私聊你的那张审核卡上的「✅ 收下」或「🚫 不收」');
  lines.push('· 或者发 /待审，我把排队中的一次列出来');
  lines.push('· 超过 24 小时没处理我会再提醒一次，7 天后这条自动作废（得让对方重发）');
  if (total > 1) {
    lines.push('');
    lines.push(`当前一共 ${total} 个插件待审。`);
  }
  lines.push('');
  lines.push('处理完这封邮件就不用管了。');
  lines.push('');
  lines.push('—— Coda 小助理 · 自动发送');

  try {
    return await sendResend(env, `【Coda 插件源】有插件待审：${item.name}${ver ? ` ${ver}` : ''}`, lines.join('\n'));
  } catch (error) {
    console.error('待审邮件出错', String((error && error.message) || error));
    return false;
  }
}

/** 投稿人自己看得见、别人看不见的那一句：东西收到了，别重复发 */
function holdReceiptText(item) {
  const ver = item.version ? `v${item.version}` : '';
  return [
    '📥 收到，已转给维护者看一眼',
    '',
    `「${item.name}」${ver} 还不在源里。感谢你对 Coda 开源项目的付出，确认后会公开公告并自动收录。`,
    '同一个包不用重复发，只会收到这一次提醒。',
  ].join('\n');
}

/** 管理员点了「不收」：只告诉投稿人本人，群里一句话都不说 */
function rejectReceiptText() {
  return '这个包暂时没收录进源。感谢你对 Coda 开源项目的付出，维护者会单独跟你说明原因。';
}

/** 私聊回执：不走 ephemeral 的时候退到这里，仍然只有本人能看见 */
async function tellSubmitter(env, item, text) {
  const uid = String((item && item.senderId) || '');
  const chatId = String((item && item.chatId) || '');
  if (!uid || uid === '0' || !chatId) return false;
  try {
    const ok = await sendEphemeral(env, chatId, uid, text);
    if (ok) return true;
  } catch (error) {
    console.error('群内私密回执失败', error && error.message);
  }
  return false;
}

/** 待审收件箱：卡片被刷下去、手滑删了，也能在这里找回全部待审项 */
async function pendingReviews(env) {
  if (!env.STATS) return [];
  const out = [];
  let cursor = null;
  try {
    for (let page = 0; page < 3; page += 1) {
      const res = await env.STATS.list({ prefix: 'review:', cursor });
      for (const key of res.keys || []) {
        const raw = await env.STATS.get(key.name);
        if (!raw) continue;
        try {
          const item = JSON.parse(raw);
          if (item && item.pid && item.fileId) out.push(item);
        } catch { /* 坏记录跳过 */ }
      }
      if (res.list_complete) break;
      cursor = res.cursor;
    }
  } catch (error) {
    console.error('列待审失败', error && error.message);
  }
  return out.sort((a, b) => Number(a.at || 0) - Number(b.at || 0));
}

/** 待审超过一天还没处理：私聊提醒一次，别让投稿沉底 */
async function remindPendingReviews(env) {
  if (!env.ADMIN_CHAT_ID || !env.STATS) return;
  // 收件箱空过一次就打标记：稳态下每轮省掉一次 list。免费版 list 只有 1000 次/天，
  // 这个 5 分钟巡检光 list 一天就要 288 次。新投稿写入时会立刻把标记清成 0。
  try { if ((await env.STATS.get(REVIEW_IDLE_KEY)) === '1') return; } catch { /* 读不到就老实 list */ }
  const items = await pendingReviews(env);
  if (!items.length) {
    try { await env.STATS.put(REVIEW_IDLE_KEY, '1', { expirationTtl: REVIEW_IDLE_TTL }); } catch { /* 记不上就下一轮老实 list */ }
    return;
  }
  const now = Math.floor(Date.now() / 1000);
  const due = items.filter((item) => !item.reminded && now - Number(item.at || 0) >= 24 * 3600);
  if (!due.length) return;
  const lines = [`⏰ 有 ${due.length} 个群里投稿的插件等你确认（源里还没有，群友现在装不到）`, ''];
  for (const item of due.slice(0, 5)) {
    lines.push(`• ${item.name} ${item.version ? `v${item.version}` : ''} ｜ ${item.sender || '未知'} ｜ ${dayKeyOf(item.at)} ${shortTime(item.at)}`);
  }
  if (due.length > 5) lines.push(`…另有 ${due.length - 5} 个`);
  lines.push('');
  lines.push('发 /待审 能把这些重新列出来，点按钮就能收或是不收。');
  const ok = await sendMessage(env, String(env.ADMIN_CHAT_ID), lines.join('\n'), false, null, await backKb(env));
  // 邮件搭同一条提醒：不在 Telegram 上也能看到
  try {
    await sendResend(env, `【Coda 插件源】${due.length} 个投稿待你确认`, lines.join('\n'));
  } catch (error) {
    console.error('催办邮件出错', String((error && error.message) || error));
  }
  if (!ok) return;
  for (const item of due) {
    try {
      await env.STATS.put(`review:${item.uid}`, JSON.stringify({ ...item, reminded: true }), { expirationTtl: REVIEW_TTL });
    } catch (error) {
      console.error('标记已提醒失败', error && error.message);
    }
  }
}

async function reviewInbox(env) {
  const items = await pendingReviews(env);
  if (!items.length) {
    return {
      text: '📭 没有待审的插件，收件箱是空的。\n有人往群里发源里没有的包，我会立刻发卡给你，也会在这里列出来。',
      keyboard: await backKb(env),
    };
  }
  const lines = [`🗂 待审 ${items.length} 个插件（点按钮直接处理，不用回去翻聊天记录）`, ''];
  const rows = [];
  for (const item of items.slice(0, 8)) {
    const ver = item.version ? `v${item.version}` : '版本未知';
    lines.push(`• ${item.name} ${ver} ｜ ${item.sender || '未知'} ｜ ${dayKeyOf(item.at)} ${shortTime(item.at)}`);
    rows.push([
      { text: `✅ 收下 ${item.name}`.slice(0, 32), callback_data: `q:y:${item.uid}` },
      { text: '🚫 不收', callback_data: `q:n:${item.uid}` },
    ]);
  }
  if (items.length > 8) lines.push(`…另有 ${items.length - 8} 个，处理完再来一次 /待审`);
  lines.push('');
  lines.push('超过 7 天的会自己作废，让对方重发一次就行。');
  // 这一屏原来只有「收下 / 不收」，处理完无路可退，只能再敲一条命令
  if (rows.length) rows.push([{ text: '⬅️ 回后台面板', callback_data: 'a:panel' }]);
  return { text: lines.join('\n'), keyboard: { inline_keyboard: rows } };
}

/** 取待审项：KV 优先，没有再退回卡片正文里的凭据 */
async function readReviewItem(env, uid, cardText) {
  try {
    const raw = await env.STATS.get(`review:${uid}`);
    if (raw) {
      const item = JSON.parse(raw);
      if (item && item.pid && item.fileId) return item;
    }
  } catch (error) {
    console.error('读待审项失败', error && error.message);
  }
  const fallback = decodeReview(cardText);
  if (fallback && fallback.pid && fallback.fileId) {
    return { ...fallback, uid, name: fallback.pid, version: '', author: '', desc: '', sender: '（KV 额度满，仅凭卡片信息）', senderId: '0', at: 0 };
  }
  return null;
}

/** 批准后重放给 Actions 的那条「投稿」，字段够收件脚本用就行 */
function rebuildApprovedUpdate(item) {
  const message = {
    message_id: Number(item.messageId || 0) || Math.floor(Date.now() / 1000),
    date: Number(item.at || Math.floor(Date.now() / 1000)),
    chat: { id: Number(item.chatId), type: 'supergroup', title: 'Coda Music' },
    from: { id: Number(item.senderId) || 0, first_name: item.sender || '群友', is_bot: false },
    document: {
      file_id: item.fileId,
      file_unique_id: item.uid,
      file_name: item.fileName,
      file_size: Number(item.size) || 0,
    },
  };
  if (item.threadId) message.message_thread_id = Number(item.threadId);
  return { update_id: Math.floor(Date.now() / 1000), approved: [item.pid], message };
}

/**
 * 拦截判断：真的是「源里没有的新插件」就发卡片并返回 true（这条不转发了）；
 * 其余情况一律返回 false，交回原来那条路，行为不变。
 */
async function holdUnknownPlugin(update, env) {
  const message = update.message || update.channel_post || update.edited_message || {};
  const doc = message.document || {};
  const fileName = String(doc.file_name || '');
  if (!/\.codaplugin$/i.test(fileName)) return false;
  if (!env.STATS || !env.TG_BOT_TOKEN || !env.ADMIN_CHAT_ID) return false;
  const size = Number(doc.file_size || 0);
  if (!doc.file_id || size > MAX_HOLD_BYTES) return false;

  const uid = reviewUid(doc);
  try {
    if (await env.STATS.get(`review:${uid}`)) return false; // 已经问过一次了，别重复刷屏
  } catch { /* 读不到就当没问过 */ }

  let manifest = null;
  try {
    manifest = await zipManifest(await tgFileBytes(env, doc.file_id));
  } catch (error) {
    console.error('读包失败，交回 Actions 记录', String((error && error.message) || error));
    return false;
  }
  const pid = safePid(manifest && manifest.id);
  if (!pid) {
    console.error('包里的 id 不合法，交回 Actions 拒收', String((manifest && manifest.id) || ''));
    return false;
  }

  const known = await pluginIndexMap();
  if (!known) return false;        // 清单读不到，别乱拦
  const existing = known.get(pid);
  let why = '';
  if (!existing) {
    why = '源里还没有这个插件';
  } else {
    // 老插件的新版本本来是直通的；但作者跟源里对不上时得拦一下 ——
    // 不然谁都能发个「更高版本号 + 改个作者」把别人的插件顶掉。
    const srcAuthor = normalAuthor(existing.author);
    const newAuthor = normalAuthor(manifestText(manifest.author));
    if (!newAuthor) {
      why = `版本更新，但这个包没写作者（源里是「${existing.author || '未标注'}」）`;
    } else if (srcAuthor && srcAuthor !== newAuthor) {
      why = `版本更新，但作者和源里不一致（源里是「${existing.author}」，这个包写「${manifestText(manifest.author)}」）`;
    } else {
      return false;                // 作者对得上，走原来的比较流程
    }
  }

  // 一人一小时的投稿频次：正常人不会连着甩十几个包，甩了多半是刷
  try {
    const bucket = `rl:${String((message.from || {}).id || '')}:${Math.floor(Date.now() / 1000 / 3600)}`;
    const used = Number(await env.STATS.get(bucket)) || 0;
    if (used >= 15) return false;
    await env.STATS.put(bucket, String(used + 1), { expirationTtl: 7200 });
  } catch { /* 计数失败就不限流，别把正常投稿拦掉 */ }

  const item = {
    uid,
    pid,
    why,
    name: manifestText(manifest.name) || pid,
    version: String(manifest.version || ''),
    author: manifestText(manifest.author),
    desc: manifestText(manifest.description),
    fileName,
    size,
    fileId: String(doc.file_id),
    sender: personName(message.from || {}),
    senderId: String((message.from || {}).id || ''),
    chatId: String((message.chat || {}).id || ''),
    messageId: Number(message.message_id || 0),
    threadId: Number(message.message_thread_id || 0),
    at: Number(message.date || Math.floor(Date.now() / 1000)),
  };

  await sendReviewCard(env, item);
  // 同一件事再发一封邮件：不在 Telegram 上也能立刻看见
  await mailPendingReview(env, item);
  // 只给投稿人本人看的一条回执：不公开，也不用他先私聊机器人
  await tellSubmitter(env, item, holdReceiptText(item));
  await recordSubmission(env, message);
  return true;
}

// ---------------- 投稿转发：自带重试 + 本地排队补交 ----------------

const PENDING_KEY = 'meta:dispatch_pending';
const PENDING_TTL = 24 * 3600;
const PENDING_MAX = 20;
const PENDING_TRYS = 12;

/** 真的去敲 GitHub 的 dispatch 口：网络错/5xx/429 重试，4xx 直接放弃（重试没意义） */
async function dispatchPayload(env, payload) {
  const repo = env.REPO || 'GJY1026/coda-plugins';
  let last = { ok: false, status: 0, detail: '未尝试' };
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(`https://api.github.com/repos/${repo}/dispatches`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.GITHUB_TOKEN}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'coda-plugins-worker',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ event_type: 'tg_update', client_payload: payload }),
      });
      if (response.ok) return { ok: true, status: response.status, attempt };
      const detail = (await response.text()).slice(0, 300);
      last = { ok: false, status: response.status, detail, attempt };
      const fatal = response.status >= 400 && response.status < 500 && response.status !== 429;
      if (fatal) break;
    } catch (error) {
      last = { ok: false, status: 0, detail: String((error && error.stack) || error), attempt };
    }
    if (attempt < 3) await sleep(attempt === 1 ? 800 : 2000);
  }
  return last;
}

async function pushUpdateToGitHub(env, update, extra = null, track = true) {
  // 管理员点了「收进插件源」的那一条，要在 payload 里带上批准名单，收件脚本才敢新增 id
  const payload = { update };
  if (update && Array.isArray(update.approved) && update.approved.length) payload.approved = update.approved;
  if (extra) Object.assign(payload, extra);
  const result = await dispatchPayload(env, payload);
  // 批准重放、补交重试也记进对账台账：这两条路以前「派出去就算完」，
  // 那条 run 被并发组顶掉或跑挂时，管理员看到的还是「已交后台写进源」，实际什么都没进。
  // 自检口（?dispatchtest=1）传 track=false：它是敲一下看令牌通不通，不该占台账。
  if (result.ok && track && update && update.update_id) await recordIngestInflight(env, [update]);
  return result;
}

/**
 * 一次派发多条 update。
 *
 * 为什么要有：Actions 那边 concurrency 只留一个 running + 一个 pending，第三个 run 一进
 * 就把那个 pending 顶掉 —— 2026-12-31 15:35 群里连发三个包（netease / kugou / qq），
 * kugou 那条的 run 就是这么被 cancel 的，插件在源里一直停在 1.1.0，谁都看不出来。
 * 现在同一波投稿先合并成一条 dispatch，从根上不再让它们互相顶。
 */
async function dispatchIngestBatch(env, list) {
  const updates = (list || []).filter((u) => u && u.update_id).slice(0, INGEST_BATCH_MAX);
  if (!updates.length) return { ok: true, status: 0, empty: true };
  // 批准名单必须跟着一起走：重派一条「管理员批准新增」的投稿时如果不带 approved，
  // 收件脚本按「id 不在本仓库、未允许新增」直接跳过 —— 重派一次等于白跑，还查不出原因。
  const approved = [];
  for (const one of updates) {
    for (const pid of (Array.isArray(one.approved) ? one.approved : [])) {
      const id = String(pid || '').trim();
      if (id && !approved.includes(id)) approved.push(id);
    }
  }
  const extra = approved.length ? { approved } : {};
  if (updates.length === 1) return dispatchPayload(env, { update: updates[0], ...extra });
  // 第一条也单独挂一份 update：workflow 那边「有 update 才传 --payload」的门闩不用动，
  // 收件脚本认 updates 数组，第一条会被 update_id 去重，不会收两遍。
  return dispatchPayload(env, { update: updates[0], updates, ...extra });
}

// 同一波投稿的合批窗口：第一条立即派发（单包不拖），窗口内跟上的都并成一条
const INGEST_BATCH_KEY = 'meta:ingest_batch';
const INGEST_DUE_KEY = 'meta:ingest_batch_due';
const INGEST_WINDOW_MS = 20 * 1000;
const INGEST_BATCH_MAX = 8;

/** 把一条投稿塞进待发批次。返回 'now'（已经直接派发）/'queued'（等着合批）/false（连 KV 都写不进） */
async function queueIngestUpdate(env, update) {
  if (!update || !update.update_id) return false;
  let list = [];
  let due = 0;
  try {
    const raw = await env.STATS.get(INGEST_BATCH_KEY);
    list = raw ? JSON.parse(raw) : [];
    due = Number(await env.STATS.get(INGEST_DUE_KEY)) || 0;
  } catch {
    list = [];
    due = 0;
  }
  if (!Array.isArray(list)) list = [];

  // 窗口是空的：这条直接走，别让单个包也等一轮 cron
  if (!due && !list.length) {
    const result = await dispatchPayload(env, { update });
    if (!result.ok) return false;
    await recordIngestInflight(env, [update]);
    // 派发成功的同时上锁：接下来 20 秒里到的包都并成一批，最多再多一条 dispatch
    try {
      await env.STATS.put(INGEST_DUE_KEY, String(Date.now() + INGEST_WINDOW_MS), { expirationTtl: 1800 });
    } catch { /* 锁没上成顶多多派发几次，不比丢包糟 */ }
    return 'now';
  }

  // 同一条 update 只排一次（Telegram 会重投）
  if (list.some((u) => Number(u && u.update_id) === Number(update.update_id))) return 'queued';

  // 批排满了：先把这 8 条原样送出去，绝不能靠 slice 挤掉最旧的那条 —— 挤掉就是静默丢包，
  // 那条既没派发也没进补交队列，谁都不会知道（探针 _audit-cap 复现过：连发 12 个丢 3 个）
  if (list.length >= INGEST_BATCH_MAX) {
    const result = await dispatchIngestBatch(env, list);
    if (!result.ok) {
      console.error('批满派发失败', result.status, result.detail);
      return false; // 派不出去就交给上层进 pending，一条都不许丢
    }
    await recordIngestInflight(env, list);
    try { await env.STATS.delete(INGEST_BATCH_KEY); } catch { /* TTL 兜底 */ }
    list = [];
  }
  list.push(update);
  try {
    await env.STATS.put(INGEST_BATCH_KEY, JSON.stringify(list), { expirationTtl: 1800 });
    if (!due) await env.STATS.put(INGEST_DUE_KEY, String(Date.now() + INGEST_WINDOW_MS), { expirationTtl: 1800 });
    return 'queued';
  } catch (error) {
    console.error('投稿入批失败', error && error.message);
    return false;
  }
}

/** cron 每分钟：到点了就把这一批一次性派出去；没到点只有一次 KV 读 */
async function flushIngestBatch(env, force = false) {
  let due = 0;
  try {
    due = Number(await env.STATS.get(INGEST_DUE_KEY)) || 0;
  } catch {
    return 0;
  }
  if (!due) return 0;
  if (!force && due > Date.now()) return 0;

  let list = [];
  try {
    const raw = await env.STATS.get(INGEST_BATCH_KEY);
    list = raw ? JSON.parse(raw) : [];
  } catch {
    list = [];
  }
  list = (Array.isArray(list) ? list : []).filter((u) => u && u.update_id);

  if (!list.length) {
    // 窗口里没人跟发：把锁撤了，别让它每分钟白读一次
    try { await env.STATS.delete(INGEST_DUE_KEY); } catch { /* TTL 兜底 */ }
    return 0;
  }

  const result = await dispatchIngestBatch(env, list);
  if (result.ok) await recordIngestInflight(env, list);
  if (!result.ok) {
    // 派发失败：批次一个字都不动，锁往后挪 30 秒，下一分钟再来
    try { await env.STATS.put(INGEST_DUE_KEY, String(Date.now() + 30 * 1000), { expirationTtl: 1800 }); } catch { /* 下一轮还会读旧的 */ }
    console.error('合批派发失败', result.status, result.detail);
    return 0;
  }
  try { await env.STATS.delete(INGEST_BATCH_KEY); } catch { /* TTL 兜底 */ }
  try { await env.STATS.delete(INGEST_DUE_KEY); } catch { /* TTL 兜底 */ }
  return list.length;
}

/**
 * 派发对账：dispatch 发出去了，但 Actions 那边的 run 因为别的原因失败了（并发被顶、跑挂、
 * 超时），Worker 自己是一点都不知道的 —— 它只知道 HTTP 202。这里补上这一层：
 *
 * 一次 dispatch 恰好对应一条 run、处理整批，所以台账按「一次派发」记一条，不按投稿条数记。
 * cron 每轮先读一次台账：没有在途就 0 写 0 API，直接返回；有在途且距上次查够 5 分钟，
 * 才拉一次 Actions 的 run 列表，按时间窗对账。
 *
 * 只看 event=repository_dispatch 的 run（schedule 每 5 分钟一条，混进来会把失败当成成功）；
 * 窗口取 [派发前 20 秒, 派发后 2 分钟]：
 *   - 窗口里的 dispatch run 全都 success → 销账（这批已经收进去了）
 *   - 还有 run 在跑/排队               → 再等，不碰
 *   - 只要出现 cancelled/failure       → 重派（迟到的真相：同波兄弟成功不代表这条成功）
 *   - 压根没生成 run 且已过 10 分钟      → 当作派发丢了，重派
 * 重派的几条合并成一次派发，不再各自制造 run 互相顶。同一条最多重试 2 次，到上限私聊管理员一次。
 *
 * 为什么敢重派：收件脚本按 update_id 幂等（state 里的 seen_updates 跨 run 持久），
 * 多派一次最多是多跑一条「跳过已收」，不会把插件收两遍。
 *
 * KV 成本：空闲期每分钟 1 次读；有在途时每 5 分钟 1 次读 + 1 次写。不新增定时任务。
 */
const INGEST_INFLIGHT_KEY = 'meta:ingest_inflight';
const INGEST_CONFIRM_GAP_MS = 5 * 60 * 1000;
const INGEST_CONFIRM_MAX_TRIES = 2;
const INGEST_NOT_SEEN_MS = 10 * 60 * 1000;
const INGEST_INFLIGHT_MAX = 5;
const INGEST_CONFIRM_LEAD_MS = 20 * 1000;   // 派发前 20 秒（dispatch 到 run 创建通常 <10 秒）
const INGEST_CONFIRM_TAIL_MS = 2 * 60 * 1000; // 派发后 2 分钟
const INGEST_WORKFLOW_PATH = 'tg-ingest.yml';

async function readIngestInflight(env) {
  try {
    const raw = await env.STATS.get(INGEST_INFLIGHT_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return (Array.isArray(list) ? list : []).filter((x) => x && x.at && Array.isArray(x.updates) && x.updates.length);
  } catch {
    return [];
  }
}

/** 派发成功后记一笔，等 Actions 给出结论再销账。记不上只是少一层兜底，不影响收件。 */
async function recordIngestInflight(env, updates) {
  const ids = (updates || []).filter((u) => u && u.update_id);
  if (!ids.length) return;
  try {
    const list = await readIngestInflight(env);
    list.push({ at: Date.now(), updates: ids, tries: 0, checked: 0 });
    await env.STATS.put(INGEST_INFLIGHT_KEY, JSON.stringify(list.slice(-INGEST_INFLIGHT_MAX)), { expirationTtl: 6 * 3600 });
  } catch (error) {
    console.error('记派发台账失败', error && error.message);
  }
}

/** 拉最近这批 tg-ingest 的 run。拿不到就返回 null（这一轮不下任何结论，绝不误重派）。 */
async function fetchIngestRuns(env) {
  const repo = env.REPO || 'GJY1026/coda-plugins';
  try {
    const response = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${INGEST_WORKFLOW_PATH}/runs?per_page=20`, {
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'coda-plugins-worker',
      },
    });
    if (!response.ok) {
      console.error('查 Actions run 失败', response.status);
      return null;
    }
    const data = await response.json();
    return Array.isArray(data && data.workflow_runs) ? data.workflow_runs : [];
  } catch (error) {
    console.error('查 Actions run 异常', error && error.message);
    return null;
  }
}

async function flushIngestConfirm(env, force = false) {
  if (String(env.INGEST_CONFIRM || '') === '0') return 0;
  const list = await readIngestInflight(env);
  if (!list.length) return 0; // 空闲期到此为止：一次读，0 写 0 API

  const now = Date.now();
  const lastChecked = Math.max(...list.map((x) => Number(x.checked || 0)));
  const baseline = lastChecked || Math.min(...list.map((x) => Number(x.at || 0)));
  if (!force && now - baseline < INGEST_CONFIRM_GAP_MS) return 0;

  const runs = await fetchIngestRuns(env);
  if (runs === null) return 0; // 查不到就等下一轮，宁可晚确认，也不重复收件

  const keep = [];
  const giveUp = [];
  const retryItems = [];
  let resent = 0;
  for (const item of list) {
    const at = Number(item.at || 0);
    const from = at - INGEST_CONFIRM_LEAD_MS;
    const to = at + INGEST_CONFIRM_TAIL_MS;
    const picked = runs.filter((r) => {
      if (r && r.event && r.event !== 'repository_dispatch') return false; // schedule/手动触发的不算
      const created = Date.parse(String((r && r.created_at) || ''));
      return Number.isFinite(created) && created >= from && created <= to;
    });
    const bad = picked.filter((r) => r.status === 'completed' && r.conclusion !== 'success');
    const pending = picked.filter((r) => r.status !== 'completed');
    if (picked.length && !bad.length && !pending.length) continue; // 全 success：销账
    if (pending.length) {
      keep.push({ ...item, checked: now }); // 还有 run 在跑，等下一轮
      continue;
    }
    const seenRun = picked.length > 0;
    if (!seenRun && now - at < INGEST_NOT_SEEN_MS) {
      keep.push({ ...item, checked: now }); // dispatch 刚发出去，run 还没生成
      continue;
    }
    if (Number(item.tries || 0) >= INGEST_CONFIRM_MAX_TRIES) {
      giveUp.push(item); // 到上限：不撞了，交给管理员
      continue;
    }
    retryItems.push(item);
  }

  // 同一波要重派的合并成一次 dispatch：各自派发又会撞回同一个并发组，还会互相顶
  if (retryItems.length) {
    const merged = [];
    for (const item of retryItems) {
      for (const one of item.updates) {
        if (!merged.some((x) => Number(x && x.update_id) === Number(one.update_id))) merged.push(one);
      }
    }
    const batch = merged.slice(0, INGEST_BATCH_MAX);
    const ids = new Set(batch.map((u) => Number(u.update_id)));
    const result = await dispatchIngestBatch(env, batch);
    for (const item of retryItems) {
      const covered = item.updates.every((u) => ids.has(Number(u.update_id)));
      if (!result.ok || !covered) {
        keep.push({ ...item, checked: now }); // 这轮没送出去（或超出批上限），留到下一轮
        continue;
      }
      resent += 1;
      console.log('派发对账：重派', item.updates.map((u) => u.update_id).join(','), '第', Number(item.tries || 0) + 1, '次');
      keep.push({ ...item, at: now, tries: Number(item.tries || 0) + 1, checked: now });
    }
  }

  try { await env.STATS.put(INGEST_INFLIGHT_KEY, JSON.stringify(keep.slice(-INGEST_INFLIGHT_MAX)), { expirationTtl: 6 * 3600 }); } catch { /* TTL 兜底 */ }
  if (giveUp.length) await reportIngestGiveUp(env, giveUp);
  return resent;
}

/** 重派也救不回来的时候，跟管理员说清楚是哪几个包，别让它静默消失。6 小时最多说一次。 */
async function reportIngestGiveUp(env, items) {
  const ids = [];
  for (const item of items) for (const update of item.updates) ids.push(String(update.update_id));
  console.error('投稿重派已达上限', ids.join(','));
  if (!env.ADMIN_CHAT_ID) return;
  if (await cached('ingest-giveup-alert')) return;
  await remember('ingest-giveup-alert', 6 * 3600);
  const names = [];
  for (const item of items) {
    for (const update of item.updates) {
      const doc = (update.message && update.message.document) || (update.channel_post && update.channel_post.document) || {};
      if (doc.file_name) names.push(String(doc.file_name));
    }
  }
  await sendMessage(env, String(env.ADMIN_CHAT_ID), [
    '⚠️ 有几个投稿重派两次还是没进源',
    '',
    names.length ? names.join('、') : `update ${ids.join('、')}`,
    'Actions 那边连续失败，我这边已经停了。要么看一眼 tg-ingest 的运行日志，要么让作者重发一次。',
  ].join('\n'), false, null, null).catch(() => 0);
}

/**
 * 待补交队列：一条投稿一条 key（`dispatch-pending:<update_id>`）。
 *
 * 原来是整队列一个 JSON 数组，读出来 push 再写回。同时有两条投稿要补交、
 * 或者补交的定时任务和收件撞在一起时，后写的会把先写的整份盖掉 ——
 * 那条投稿就这么没了，而且没有任何报错。一条一条写之后，谁写谁的那条。
 *
 * 旧数组（`meta:dispatch_pending`）不删：读到队列为空时迁一遍。
 */
const PENDING_PREFIX = 'dispatch-pending:';
// 队列空过一次就打「空」标记，稳态下每轮省掉一次 list：免费版 list 只有 1000 次/天，
// 而这个 5 分钟巡检光 list 一天就要 288 次（三成额度花在「确认队列还是空的」上）。
// 标记带 30 分钟 TTL 兜底：万一写入方没来得及清标记，最多延迟半小时也能把积压捞回来。
const PENDING_IDLE_KEY = 'meta:dispatch_idle';
const PENDING_IDLE_TTL = 30 * 60;

async function readPendingDispatch(env) {
  try {
    // 上一轮确认过是空的，就直接返回；这是为了不拿 list 额度去反复确认「队列还是空的」
    let idle = null;
    try { idle = await env.STATS.get(PENDING_IDLE_KEY); } catch { idle = null; }
    if (idle === '1') return [];
    let list = [];
    const res = await env.STATS.list({ prefix: PENDING_PREFIX, limit: PENDING_MAX + 30 });
    for (const k of ((res && res.keys) || [])) {
      const name = String((k && k.name) || '');
      if (!name) continue;
      try {
        const raw = await env.STATS.get(name);
        if (!raw) continue;
        const item = JSON.parse(raw);
        if (item && item.id) list.push(item);
      } catch { /* 单条坏了跳过，别拖垮整个队列 */ }
    }
    list.sort((a, b) => Number(a.at || 0) - Number(b.at || 0));
    if (!list.length) {
      // 升级前的整队列：搬成一条一条
      const raw = await env.STATS.get(PENDING_KEY);
      const legacy = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(legacy) || !legacy.length) {
        // 连升级前的老队列也没有：这时才敢认定「真的是空的」，打上标记省掉后面每轮的 list
        try { await env.STATS.put(PENDING_IDLE_KEY, '1', { expirationTtl: PENDING_IDLE_TTL }); } catch { /* 记不上就下一轮老实 list */ }
        return [];
      }
      for (const item of legacy) {
        if (!item || !item.id) continue;
        list.push(item);
        try {
          await env.STATS.put(PENDING_PREFIX + String(item.id), JSON.stringify(item));
        } catch { /* 迁不动下次再来 */ }
      }
    }
    // 超过上限就丢掉最旧的（原逻辑也是丢最早一条，这里至少不会连新的也一起丢）
    if (list.length > PENDING_MAX) {
      for (const item of list.slice(0, list.length - PENDING_MAX)) {
        try { await env.STATS.delete(PENDING_PREFIX + String(item.id)); } catch { /* 下次再删 */ }
      }
      list = list.slice(-PENDING_MAX);
    }
    return list;
  } catch (error) {
    console.error('读排队失败', error);
    return [];
  }
}

/** 用 list 覆盖队列：写进来的都写，不在里面的删掉（出队、作废都走这里） */
async function writePendingDispatch(env, list) {
  const keep = (list || []).slice(-PENDING_MAX);
  const keepIds = new Set(keep.map((item) => String(item.id)));
  try {
    for (const item of keep) {
      await env.STATS.put(PENDING_PREFIX + String(item.id), JSON.stringify(item));
    }
    const res = await env.STATS.list({ prefix: PENDING_PREFIX, limit: PENDING_MAX + 30 });
    for (const k of ((res && res.keys) || [])) {
      const name = String((k && k.name) || '');
      const id = name.slice(PENDING_PREFIX.length);
      if (id && !keepIds.has(id)) {
        try { await env.STATS.delete(name); } catch { /* 下次再删 */ }
      }
    }
    // 动过队列就把「空」标记清掉，下一轮老实 list 一次再判定
    try { await env.STATS.put(PENDING_IDLE_KEY, '0', { expirationTtl: PENDING_IDLE_TTL }); } catch { /* TTL 兜底 */ }
    return true;
  } catch (error) {
    console.error('写排队失败（多半是 KV 写额度用完了）', error);
    return false;
  }
}

/** 把转不出去的投稿塞进队列；同一条 update_id 写的是同一个 key，因此天然不重复 */
async function enqueuePendingDispatch(env, update) {
  const id = String((update && update.update_id) || `local-${Date.now()}`);
  const item = { id, at: Math.floor(Date.now() / 1000), tries: 0, update };
  try {
    await env.STATS.put(PENDING_PREFIX + id, JSON.stringify(item));
    // 有东西进队列了，「空」标记必须立刻失效，否则这条会被短路掉
    try { await env.STATS.put(PENDING_IDLE_KEY, '0', { expirationTtl: PENDING_IDLE_TTL }); } catch { /* TTL 兜底 */ }
    // 顺手把超出上限的最旧几条清掉（update_id 递增，数值小的就是旧的）
    const res = await env.STATS.list({ prefix: PENDING_PREFIX, limit: PENDING_MAX + 30 });
    const names = ((res && res.keys) || []).map((k) => String((k && k.name) || '')).filter(Boolean);
    if (names.length > PENDING_MAX) {
      names.sort((a, b) => Number(a.slice(PENDING_PREFIX.length)) - Number(b.slice(PENDING_PREFIX.length)));
      for (const name of names.slice(0, names.length - PENDING_MAX)) {
        try { await env.STATS.delete(name); } catch { /* 下次再删 */ }
      }
    }
    return true;
  } catch (error) {
    // KV 写额度满了：退到 Cache API 兜底，这条投稿一样不会丢
    console.error('KV 队列写不进，改放缓存兜底', id, error && error.message);
    return enqueuePendingCache(update);
  }
}

/** 缓存兜底队列：KV 写额度用完时，投稿先放 Cache API 里（不烧 KV 写额度，最多留 24 小时） */
const PENDING_CACHE_URL = 'https://coda-bot.internal/pending-dispatch';

async function readPendingCache() {
  try {
    const hit = await caches.default.match(new Request(PENDING_CACHE_URL));
    if (!hit) return [];
    const list = await hit.json();
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

async function writePendingCache(list) {
  try {
    await caches.default.put(
      new Request(PENDING_CACHE_URL),
      new Response(JSON.stringify(list.slice(-PENDING_MAX)), {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=86400' },
      }),
    );
    return true;
  } catch {
    return false;
  }
}

async function enqueuePendingCache(update) {
  const id = String((update && update.update_id) || `local-${Date.now()}`);
  const list = await readPendingCache();
  if (list.some((item) => String(item.id) === id)) return true;
  list.push({ id, at: Math.floor(Date.now() / 1000), tries: 0, update });
  return writePendingCache(list);
}

/** 缓存队列补交：成功的出队，失败的累加次数，超 24 小时或 12 次就丢 */
async function drainPendingCache(env, now) {
  const list = await readPendingCache();
  if (!list.length) return { total: 0, ok: 0, left: 0, dropped: 0 };
  const keep = [];
  let ok = 0;
  let dropped = 0;
  for (const item of list) {
    const age = now - Number(item.at || 0);
    if (age > PENDING_TTL || Number(item.tries || 0) >= PENDING_TRYS) {
      dropped += 1;
      continue;
    }
    const result = await pushUpdateToGitHub(env, item.update);
    if (result.ok) {
      ok += 1;
      continue;
    }
    keep.push({ ...item, tries: Number(item.tries || 0) + 1, last: result.status || 0 });
  }
  await writePendingCache(keep);
  return { total: list.length, ok, left: keep.length, dropped };
}

/** 定时器里跑：把队列里的投稿一条条补交，成功了就出队；超 24 小时或重试 12 次就作废并告警 */
async function retryPendingDispatch(env, opts = {}) {
  const list = await readPendingDispatch(env);
  const now = Math.floor(Date.now() / 1000);
  const keep = [];
  let ok = 0;
  let dropped = 0;
  let changed = false;
  for (const item of list) {
    const age = now - Number(item.at || 0);
    if (age > PENDING_TTL || Number(item.tries || 0) >= PENDING_TRYS) {
      dropped += 1;
      changed = true;
      continue;
    }
    const result = await pushUpdateToGitHub(env, item.update);
    if (result.ok) {
      ok += 1;
      changed = true;
      continue;
    }
    // 关键：失败也要把 tries+1 写回去，否则永远不会作废，会无限重试
    keep.push({ ...item, tries: Number(item.tries || 0) + 1, last: result.status || 0 });
    changed = true;
  }

  if (changed) await writePendingDispatch(env, keep);

  // 再补一轮缓存兜底队列（KV 写额度满时，投稿会先暂存在这里）
  const extra = await drainPendingCache(env, now);
  ok += extra.ok;
  dropped += extra.dropped;
  const leftAll = keep.length + extra.left;

  if (env.ADMIN_CHAT_ID && ok > 0 && !opts.quiet) {
    await sendMessage(env, String(env.ADMIN_CHAT_ID), [
      `✅ 补交成功：${ok} 条之前没转出去的投稿已经补进队列了`,
      leftAll ? `还有 ${leftAll} 条没成功，下一轮继续试` : '现在是空的，没有积压',
    ].join('\n'), false, null, await backKb(env));
  }
  if (env.ADMIN_CHAT_ID && dropped > 0 && !opts.quiet) {
    await sendMessage(env, String(env.ADMIN_CHAT_ID), [
      `⚠️ 有 ${dropped} 条投稿补交失败太多次（超 24 小时或重试 12 次），已经放弃`,
      '',
      '这几条需要投稿人在群里重发一次。',
      '顺带看一眼 GitHub Token 和仓库名是不是还正常。',
    ].join('\n'), false, null, await backKb(env));
  }
  return { total: list.length + extra.total, ok, left: leftAll, dropped };
}

// ---------------- 一次性自测：待补交队列到底通不通 ----------------

/**
 * 只在「第一次真的写进 KV」之后跑一次，跑完记标记，这辈子不再跑。
 * 写额度满的时候（今天就是）put 会失败，这里静默跳过，下一轮再试，不吵人。
 * 自测发的是假的文本投稿，收件那边会判成「忽略」，插件源不会有任何变化。
 */
const SELFTEST_KEY = 'meta:selftest_pending_v1';

async function selfTestPendingQueue(env) {
  try {
    if (await env.STATS.get(SELFTEST_KEY)) return null;
  } catch (error) {
    return null;
  }
  const started = Date.now();
  const stamp = Math.floor(Date.now() / 1000);
  const fake = {
    update_id: stamp,
    message: {
      message_id: stamp,
      date: stamp,
      chat: { id: Number(await groupChatId(env)) || -1, title: 'Coda Music' },
      from: { id: 0, first_name: '自测', is_bot: false },
      text: '同步自测（可忽略）',
    },
  };
  const queued = await enqueuePendingDispatch(env, fake);
  if (!queued) return null; // KV 写还不通，下一轮再来
  const list = await readPendingDispatch(env);
  const landed = list.some((item) => String(item.id) === String(fake.update_id));
  let drained = false;
  if (landed) {
    const res = await retryPendingDispatch(env, { quiet: true });
    const after = await readPendingDispatch(env);
    drained = after.length === 0 && res.total >= 1;
  }
  const ok = landed && drained;
  const detail = { at: stamp, ok, queued, landed, drained, ms: Date.now() - started };
  try {
    await env.STATS.put(SELFTEST_KEY, JSON.stringify(detail));
  } catch (error) {
    return detail;
  }
  if (env.ADMIN_CHAT_ID) {
    const text = ok
      ? [
          '✅ 待补交队列自测通过',
          '',
          `入队 → 自动补交 → 出队，三步都对，一共 ${Math.round(detail.ms / 100) / 10} 秒，队列现在是空的。`,
          '以后群里投稿转发 GitHub 失败，会自动排队、每 5 分钟重试一次；补交成功或彻底放弃都会告诉你。',
          '（这次自测发的是一条假投稿，插件源没有变化）',
        ].join('\n')
      : [
          '⚠️ 待补交队列自测没通过',
          '',
          `入队 ${queued ? '成功' : '失败'} · 读回 ${landed ? '正常' : '读不到'} · 补交出队 ${drained ? '正常' : '异常'}`,
          '这条需要人工看一眼 worker 里的 readPendingDispatch / retryPendingDispatch。',
        ].join('\n');
    await sendMessage(env, String(env.ADMIN_CHAT_ID), text, false, null, await backKb(env));
  }
  return detail;
}

// ---------------- 手动核一遍上游 ----------------

/** /sync：直接让 GitHub 跑一次巡检工作流（workflow_dispatch），不等 6 小时定时 */
async function triggerSync(env) {
  const repo = env.REPO || 'GJY1026/coda-plugins';
  const response = await fetch(
    `https://api.github.com/repos/${repo}/actions/workflows/sync-upstream.yml/dispatches`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'coda-plugins-worker',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ref: 'main' }),
    },
  );
  if (!response.ok) {
    console.error('触发巡检失败', response.status, await response.text());
    return false;
  }
  return true;
}

// ---------------- 小工具 ----------------

async function fetchJson(url) {
  try {
    const response = await fetch(url, { cf: { cacheTtl: 60, cacheEverything: true } });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

/** 一次性动作：把私聊指令菜单里已删除的 /stats 清掉（跑成功后落一个标记，不再重复） */
async function syncCommandMenu(env) {
  if (!env.STATS || !env.TG_BOT_TOKEN) return;
  const KEY = 'meta:cmd_menu_v4';   // v4：加管理员那五条（申诉/周报/CSV/关键词/一键解封）
  if (await env.STATS.get(KEY)) return;

  const call = async (payload) => {
    const response = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/setMyCommands`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const body = await response.json().catch(() => ({}));
    return Boolean(body && body.ok);
  };

  const privateOk = await call({
    commands: [
      { command: 'start', description: '打开面板（按钮都在这里）' },
      { command: 'source', description: '插件源地址' },
      { command: 'plugins', description: '插件清单和版本' },
      { command: 'install', description: '文件后缀名对照' },
      { command: 'welcome', description: '再看一遍欢迎卡' },
      { command: 'log', description: '同步日志（管理员）' },
    ],
  });
  // 管理员专属那几条单独设一次：默认 private scope 是「所有私聊」，群友看到会去点，
  // 点了只会收到一张普通欢迎卡，但没必要让他们看见后台还有哪些开关。
  let ownerOk = true;
  if (env.ADMIN_CHAT_ID) {
    ownerOk = await call({
      scope: { type: 'chat', chat_id: Number(env.ADMIN_CHAT_ID) },
      commands: [
        { command: 'start', description: '打开后台面板（按钮都在这里）' },
        { command: 'appeals', description: '申诉记录：谁能放回来' },
        { command: 'weekly', description: '最近一周群管周报' },
        { command: 'csv', description: '导出处罚记录 CSV' },
        { command: 'rule', description: '自定义关键词（改完立刻生效）' },
        { command: 'unbanall', description: '一键解封黑名单' },
        { command: 'source', description: '插件源地址' },
        { command: 'plugins', description: '插件清单和版本' },
        { command: 'install', description: '文件后缀名对照' },
        { command: 'log', description: '同步日志' },
      ],
    });
  }
  const groupOk = await call({
    scope: { type: 'all_group_chats' },
    commands: [
      { command: 'source', description: '插件源地址（只回你一人）', is_ephemeral: true },
      { command: 'plugins', description: '所有插件和版本', is_ephemeral: true },
      { command: 'install', description: '文件使用说明', is_ephemeral: true },
      { command: 'help', description: '再看一遍面板', is_ephemeral: true },
      { command: 'welcome', description: '重新欢迎我（欢迎卡）', is_ephemeral: true },
    ],
  });
  // 本群再单独设一份：all_group_chats 有时要过一阵才在客户端生效，直接点名这个群最稳
  const GROUP_COMMANDS = [
    { command: 'source', description: '插件源地址（只回你一人）', is_ephemeral: true },
    { command: 'plugins', description: '所有插件和版本', is_ephemeral: true },
    { command: 'install', description: '文件使用说明', is_ephemeral: true },
    { command: 'help', description: '再看一遍面板', is_ephemeral: true },
    { command: 'welcome', description: '重新欢迎我（欢迎卡）', is_ephemeral: true },
  ];
  let chatOk = false;
  try {
    chatOk = await call({ scope: { type: 'chat', chat_id: Number(await groupChatId(env)) }, commands: GROUP_COMMANDS });
  } catch { chatOk = false; }
  if (privateOk && groupOk && chatOk && ownerOk) {
    try { await env.STATS.put(KEY, String(Date.now()), { expirationTtl: 2592000 }); } catch { /* 额度满就下一轮再同步，反正每次都幂等 */ }
  }
}

/** 群 chat_id 缓存：同一群 6 小时内只落盘一次，别让群里的每条消息都消耗一次 KV 写 */
let GROUP_CACHE = { id: '', at: 0 };
async function rememberGroup(env, chatId) {
  if (!chatId || !env.STATS) return;
  const id = String(chatId);
  const now = Date.now();
  if (GROUP_CACHE.id === id && now - GROUP_CACHE.at < 6 * 60 * 60 * 1000) return;
  GROUP_CACHE = { id, at: now };
  try {
    await env.STATS.put('meta:group', id, { expirationTtl: 60 * 60 * 24 * 30 });
  } catch { /* 记不住就算了，回调里还有兜底 */ }
}




/** GitHub 那边最近挂没挂、挂在哪一步：失败告警太长不看时，点一下就知道原因 */
async function githubFailText(env) {
  if (!env.GITHUB_TOKEN) return '没配 GitHub 令牌，查不了。';
  const repo = env.REPO || 'GJY1026/coda-plugins';
  const headers = {
    Authorization: `Bearer ${env.GITHUB_TOKEN}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'coda-bot',
  };
  const lines = ['🔎 GitHub 收件自查', ''];
  try {
    const runsRes = await fetch(`https://api.github.com/repos/${repo}/actions/runs?per_page=8`, { headers });
    const runsJson = await runsRes.json().catch(() => ({}));
    if (runsRes.status !== 200) return `🔎 读不到运行记录（HTTP ${runsRes.status}），令牌可能没 actions 读权限。`;
    const runs = Array.isArray(runsJson.workflow_runs) ? runsJson.workflow_runs : [];
    const failed = runs.find((run) => run.conclusion === 'failure');

    lines.push(failed ? '结论：最近挂过一次，下面是明细。' : '结论：最近几轮都跑通了，不用管。');
    lines.push('', '最近 5 轮：');
    for (const run of runs.slice(0, 5)) {
      const ok = run.conclusion === 'success';
      lines.push(`${ok ? '✅' : run.conclusion ? '❌' : '⏳'} ${shortTime(Date.parse(run.created_at) / 1000)} ${run.name} · ${run.event}`);
    }
    if (!failed) return lines.join('\n');

    lines.push('', `最近一次失败：${failed.name} ${String(failed.head_sha || '').slice(0, 7)}`);
    const jobsRes = await fetch(`https://api.github.com/repos/${repo}/actions/runs/${failed.id}/jobs`, { headers });
    const jobsJson = await jobsRes.json().catch(() => ({}));
    let where = '';
    for (const job of jobsJson.jobs || []) {
      const bad = (job.steps || []).filter((step) => step.conclusion === 'failure');
      if (bad.length) where = bad.map((step) => step.name).join('、');
    }
    lines.push(where ? `卡在：${where}` : '卡在哪一步没读出来，点进去看原始日志。');
    if (/重建清单并提交/.test(where)) {
      lines.push('', '这一步只负责"把新版本写回仓库"。它红了通常代表这一轮没有新版本可提交，插件源本身没坏。');
    }
    lines.push('', '这封失败邮件是 GitHub 仓库通知发的，不是机器人发的。');
    return lines.join('\n');
  } catch (error) {
    lines.push(`查不动：${error && error.message}`);
    return lines.join('\n');
  }
}

/** 值守：定时看一眼钩子状态，卡住就自己重挂；状态只用一个键，省 KV 写入额度 */
async function rescueWebhook(env) {
  if (!env.STATS || !env.TG_BOT_TOKEN) return;
  const tg = async (method, payload) => {
    const response = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    });
    return response.json().catch(() => ({}));
  };

  const expect = 'https://coda-plugins-bot.2849846457.workers.dev/';
  const diag = { at: Math.floor(Date.now() / 1000), action: 'none' };

  let prev = {};
  try { prev = JSON.parse((await env.STATS.get('meta:hook_state')) || '{}') || {}; } catch { /* 读不到当空 */ }

  try {
    const info = await tg('getWebhookInfo');
    const r = (info && info.result) || {};
    diag.hookOk = Boolean(info && info.ok);
    diag.url = r.url || '';
    diag.pending = r.pending_update_count || 0;
    diag.lastErrorAt = r.last_error_date || 0;
    diag.lastError = r.last_error_message || '';

    const now = Math.floor(Date.now() / 1000);
    const errFresh = diag.lastErrorAt > 0 && now - diag.lastErrorAt < 15 * 60;
    const stalled = diag.pending >= 1 && Number(prev.pending || 0) >= 1;
    const needHeal = !diag.url || diag.url !== expect || (diag.pending > 0 && (errFresh || stalled));

    if (needHeal) {
      const set = await tg('setWebhook', {
        url: expect,
        secret_token: env.WEBHOOK_SECRET || undefined,
        allowed_updates: ['message', 'channel_post', 'callback_query', 'chat_member'],
        drop_pending_updates: diag.pending > 0,
      });
      const after = await tg('getWebhookInfo');
      const ar = (after && after.result) || {};
      diag.action = 'rehook';
      diag.dropped = diag.pending > 0;
      diag.setOk = Boolean(set && set.ok);
      diag.pendingAfter = ar.pending_update_count || 0;
      diag.urlAfter = ar.url || '';
      console.log('钩子自救', JSON.stringify(diag));
    }
  } catch (error) {
    diag.action = 'error';
    diag.error = String((error && error.message) || error);
  }

  // 只在「有事」或「记录太旧」时写，闲时一天 24 次就够，别烧额度
  const nowSec = Math.floor(Date.now() / 1000);
  const stale = !prev.at || nowSec - Number(prev.at) > 3 * 60 * 60;
  if (diag.pending > 0 || diag.action !== 'none' || stale) {
    try {
      await env.STATS.put('meta:hook_state', JSON.stringify(diag), { expirationTtl: 60 * 60 * 24 });
    } catch { /* 额度用完就等明天，值守本身照跑 */ }
  }
}

/** 自己修好之后，私聊管理员报一声，别让人一直蒙在鼓里 */
async function reportHeal(env) {
  if (!env.STATS || !env.TG_BOT_TOKEN || !env.ADMIN_CHAT_ID) return;
  const raw = await env.STATS.get('meta:hook_state');
  if (!raw) return;
  let diag = {};
  try { diag = JSON.parse(raw); } catch { return; }
  if (diag.action !== 'rehook') return;
  const key = `heal-notice:${diag.at}`;
  if (await cached(key)) return;
  await remember(key, 12 * 60 * 60);
  const text = [
    '🔧 机器人刚刚自己修好了',
    '',
    diag.url ? `发现时钩子地址不对：${diag.url}` : '发现时钩子地址是空的',
    `堵着的消息：${diag.pending} 条（已清空，不会补回）`,
    diag.urlAfter ? '钩子已重新挂上。' : '钩子没挂成功，值守会继续重试。',
    '',
    '现在随便发一条消息试试。',
  ].join('\n');
  try {
    await sendMessage(env, env.ADMIN_CHAT_ID, text);
  } catch { /* 发不出去下次再发 */ }
}

/** 把内嵌的 base64 变成字节 *//** 把内嵌的 base64 变成字节 */
function b64Bytes(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** 赞助图最近一次发送失败的原因（/diag 和健康口要看得见，不然只剩「图没了」这种玄学） */
let donateLastError = '';

/** 直接上传图片字节（multipart），不依赖外网图床。两种字段写法都试一遍再认输 */
async function uploadPhoto(env, chatId, image, caption = '', replyTo = null, keyboard = null) {
  const blob = new Blob([b64Bytes(image.b64)], { type: 'image/png' });
  const build = (attach) => {
    const form = new FormData();
    form.append('chat_id', String(chatId));
    if (attach) {
      // 写法 B：photo 指向 attach://file，真正的字节放在 file 字段
      form.append('photo', 'attach://file');
      form.append('file', blob, image.name);
    } else {
      // 写法 A：photo 字段本身就是文件（Telegram 文档里的标准 multipart）
      form.append('photo', blob, image.name);
    }
    if (caption) form.append('caption', caption);
    if (replyTo) form.append('reply_to_message_id', String(replyTo));
    if (keyboard) form.append('reply_markup', JSON.stringify(keyboard));
    return form;
  };
  const attempts = [];
  for (const attach of [false, true]) {
    let response = null;
    try {
      response = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/sendPhoto`, {
        method: 'POST',
        body: build(attach),
      });
    } catch (error) {
      attempts.push(`写法${attach ? 'B' : 'A'} 抛错：${(error && error.message) || error}`);
      continue;
    }
    const text = await response.text().catch(() => '');
    if (response.ok) return { ok: true, mode: attach ? 'attach' : 'blob' };
    attempts.push(`写法${attach ? 'B' : 'A'} HTTP ${response.status}：${text.slice(0, 180)}`);
    console.error('uploadPhoto 失败', attach ? 'B' : 'A', response.status, text.slice(0, 300));
  }
  donateLastError = attempts.join(' ｜ ');
  return { ok: false, detail: donateLastError };
}

/** 发图片（外部地址版，留作兜底） */
async function sendPhoto(env, chatId, photo, caption = '', replyTo = null, keyboard = null) {
  const body = { chat_id: chatId, photo };
  if (caption) body.caption = caption;
  if (replyTo) body.reply_to_message_id = replyTo;
  if (keyboard) body.reply_markup = keyboard;
  const response = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/sendPhoto`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    console.error('sendPhoto 失败', response.status, await response.text());
    return false;
  }
  return true;
}

/** 赞助卡：一张图里左右两个码，一次上传、一条消息，群里也直接发
 *  兜底顺序：① 内嵌字节自己上传 → ② 让 Telegram 去图床抓（两套图床）→ ③ 返回 false 由调用方给文字卡 */
async function sendDonate(env, chatId, replyTo = null) {
  const uploaded = await uploadPhoto(env, chatId, DONATE_IMAGE, DONATE_TEXT, replyTo, PANEL_KEYBOARD);
  if (uploaded.ok) return true;
  for (const pair of DONATE_PAIRS) {
    const [wechat, alipay] = pair;
    const first = await sendPhoto(env, chatId, wechat, DONATE_TEXT, replyTo, PANEL_KEYBOARD);
    if (!first) continue;
    await sendPhoto(env, chatId, alipay, '支付宝收款码（上面那张是微信）', null, null);
    donateLastError = `内嵌图失败，已用图床兜底 ${wechat.startsWith('https://cdn') ? 'jsDelivr' : 'GitHub'}（${uploaded.detail}）`;
    return true;
  }
  return false;
}

// Telegram 单条消息正文上限是 4096 字符，超了直接 400、一条都发不出去。
// 各条命令自己会切分，这里再兜一层：真超了就截断并说明，别让整段静默消失。
const TG_TEXT_LIMIT = 4096;

async function sendMessage(env, chatId, text, withCommands = false, replyTo = null, keyboard = null, silent = false) {
  const raw = String(text === undefined || text === null ? '' : text);
  let out = raw;
  if (raw.length > TG_TEXT_LIMIT - 40) {
    const keep = TG_TEXT_LIMIT - 120;
    out = `${raw.slice(0, keep)}\n\n…（后面还有 ${raw.length - keep} 字，太长发不完，已截断）`;
    console.warn('sendMessage 正文超长，已截断', raw.length, '->', out.length);
  }
  const body = {
    chat_id: chatId,
    text: out,
    disable_web_page_preview: true,
  };
  // 真静默：消息照常出现在群里，但手机不弹推送（第 4 个参数是命令高亮，不是这个）
  if (silent) body.disable_notification = true;
  // 截断过就别带 entities 了：偏移是按原文算的，越界会让整条消息又被拒一次
  if (withCommands && out === raw) {
    const entities = commandEntities(raw);
    if (entities.length) body.entities = entities;
  }
  if (replyTo) body.reply_to_message_id = replyTo;
  if (keyboard) body.reply_markup = keyboard;
  const response = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    console.error('sendMessage 失败', response.status, await response.text());
    return false;
  }
  // 返回消息 id（真值），调用方拿它去撤自己的话；失败返回 false
  try {
    const data = await response.json();
    return (data && data.result && data.result.message_id) || true;
  } catch {
    return true;
  }
}

/** 改一张已经发出去的卡片（按钮传 null 就保留原样，传 {inline_keyboard: []} 就清空） */
async function editCard(env, chatId, messageId, text, keyboard) {
  if (!chatId || !messageId) return false;
  const body = { chat_id: chatId, message_id: messageId, text, disable_web_page_preview: true };
  if (keyboard !== undefined && keyboard !== null) body.reply_markup = keyboard;
  const response = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/editMessageText`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    console.error('editMessageText 失败', response.status, await response.text());
    return false;
  }
  return true;
}

/**
 * 轻量去重：借边缘缓存记一笔，不必额外建 KV。
 * 只记「这个 key 出现过吗」（不记内容）。
 * ⚠️ 它按机房各存一份，跨机房挡不住重复：只用在「重复一次代价很小」的节流上
 * （同一件事多提示一句、多一张二手卡）。凡是「重复一次就出错」的状态
 * （申诉次数、申诉升级标记、冷却），一律走 KV，别用这个。
 */
async function cached(key) {
  try {
    const hit = await caches.default.match(new Request(`https://coda-bot.internal/${encodeURIComponent(key)}`));
    return !!hit;
  } catch {
    return false;
  }
}

async function remember(key, ttl) {
  try {
    await caches.default.put(
      new Request(`https://coda-bot.internal/${encodeURIComponent(key)}`),
      new Response('1', { headers: { 'Cache-Control': `max-age=${ttl}` } }),
    );
  } catch {
    // 缓存不可用就退化成每次都提示，不影响主流程
  }
}

/** 存一个具体值（比如提示消息的 id），用来事后把它撤掉 */
async function rememberValue(key, value, ttl) {
  try {
    await caches.default.put(
      new Request(`https://coda-bot.internal/${encodeURIComponent(key)}`),
      new Response(String(value), { headers: { 'Cache-Control': `max-age=${ttl}` } }),
    );
  } catch {
    // 同上，缓存不可用就当没记
  }
}

async function recall(key) {
  try {
    const hit = await caches.default.match(new Request(`https://coda-bot.internal/${encodeURIComponent(key)}`));
    if (!hit) return null;
    const value = (await hit.text()).trim();
    return value || null;
  } catch {
    return null;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 行首的 /cmd 标成可点指令；JS 字符串本身就是 UTF-16，偏移直接可用 */
function commandEntities(text) {
  const entities = [];
  let offset = 0;
  for (const line of text.split('\n')) {
    const head = line.split(' ')[0];
    // 群里发的 `/ban@codaxiaozhulibot` 也整串算一个命令：以前只认 `/ban`，
    // 带 @ 的那半截就不高亮，面板里点不动。
    if (/^\/[A-Za-z0-9_]+(@[A-Za-z0-9_]+)?$/.test(head)) {
      entities.push({ type: 'bot_command', offset, length: head.length });
    }
    offset += line.length + 1;
  }
  return entities;
}

/** 一律按北京时间显示（服务器和定时任务是 UTC，别再把 JST 混进来） */
function jst(seconds) {
  const date = new Date((Number(seconds) + 8 * 3600) * 1000);
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mi = String(date.getUTCMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}

function agoText(seconds) {
  const mins = Math.max(0, Math.round((Date.now() / 1000 - Number(seconds)) / 60));
  if (mins < 1) return '刚刚';
  if (mins < 60) return `${mins} 分钟前`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} 小时前`;
  return `${Math.round(hours / 24)} 天前`;
}
