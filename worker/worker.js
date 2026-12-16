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
const INDEX_MIRROR = 'https://cdn.jsdelivr.net/gh/GJY1026/coda-plugins@main/index.json';
const BOT_USERNAME = 'guoxiaoyangcodabot';

// 群友看到的面板：一个按钮顶一条指令，不想打字就点
const HELP_GROUP = `🗂 Coda 插件源

点下面的按钮，或直接复制这条地址
${INDEX_URL}`;

// 按钮组：动能自己走，别让人记指令
const PANEL_KEYBOARD = {
  inline_keyboard: [
    [{ text: '🔗 插件源', callback_data: 'p:source' }, { text: '🎵 插件清单', callback_data: 'p:plugins' }],
    [{ text: '📦 文件使用说明', callback_data: 'p:install' }, { text: '📲 怎么装 Coda', callback_data: 'p:coda' }],
    [{ text: '❤️ 赞助 Coda 作者', callback_data: 'p:donate' }],
  ],
};

// 赞助二维码直接取 Coda 官方仓库里的图，不另存、不改动
// 主用 jsDelivr（国内快），它抽风时回落到 GitHub 原始地址
const DONATE_PAIRS = [
  ['https://cdn.jsdelivr.net/gh/Wow-CaiCai/Coda@main/site/assets/donate-wechat.png',
    'https://cdn.jsdelivr.net/gh/Wow-CaiCai/Coda@main/site/assets/donate-alipay.png'],
  ['https://raw.githubusercontent.com/Wow-CaiCai/Coda/main/site/assets/donate-wechat.png',
    'https://raw.githubusercontent.com/Wow-CaiCai/Coda/main/site/assets/donate-alipay.png'],
];

const DONATE_TEXT = `❤️ 赞助 Coda 作者

Coda 开源免费，一直靠作者自己维护。
如果它帮到了你，可以自愿捐赠，支持后续开发。

第一张：微信扫一扫
第二张：支付宝扫一扫

（收款码来自 Coda 官方仓库 README）`;

const DONATE_DM_OK = `❤️ 二维码已经私发给你了，微信/支付宝扫一扫就行。

谢谢支持 Coda，也谢谢你用这个插件源。`;

// 群友能看到的每一张卡都在这里登记：群命令、按钮回调、管理员预览共用同一份定义
const GROUP_CARDS = [
  { kind: 'menu', label: '🗂 群友面板', build: async () => HELP_GROUP },
  { kind: 'source', label: '🔗 插件源', build: async () => sourceText() },
  { kind: 'plugins', label: '🎵 插件清单', build: async () => pluginsText() },
  { kind: 'install', label: '📦 文件使用说明', build: async () => installText() },
  { kind: 'coda', label: '📲 怎么装 Coda', build: async () => codaText() },
  { kind: 'donate', label: '❤️ 赞助 Coda 作者', scope: 'private', build: async () => DONATE_TEXT },
  { kind: 'private', label: '💬 私聊面板', scope: 'private', build: async () => PRIVATE_HELLO },
  { kind: 'welcome', label: '👋 欢迎卡', build: async () => welcomeText() },
];

// 群 id 兜底：环境变量 → KV 里记的 → 写死的这个群
const GROUP_CHAT_FALLBACK = '-1005717500651';

async function groupChatId(env) {
  if (env.GROUP_CHAT_ID) return String(env.GROUP_CHAT_ID);
  if (env.STATS) {
    try {
      const remembered = await env.STATS.get('meta:group');
      if (remembered) return String(remembered);
    } catch { /* 读不到就用兜底 */ }
  }
  return GROUP_CHAT_FALLBACK;
}

/** 预览键盘：卡片清单变了，按钮自己跟着变 */
function previewKeyboard() {
  const items = GROUP_CARDS.map((card) => ({ text: card.label, callback_data: `g:${card.kind}` }));
  const rows = [];
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
  rows.push([{ text: '⬅️ 回后台面板', callback_data: 'a:panel' }]);
  return { inline_keyboard: rows };
}

// 管理员私聊：四行按钮，能点就不打字
const ADMIN_KEYBOARD = {
  inline_keyboard: [
    [{ text: '📊 状态', callback_data: 'a:status' }, { text: '🎵 插件清单', callback_data: 'a:plugins' }],
    [{ text: '🔗 插件源', callback_data: 'a:source' }, { text: '📜 日志', callback_data: 'a:log' }],
    [{ text: '📈 问答统计', callback_data: 'a:stats' }, { text: '👥 进群记录', callback_data: 'a:joins' }],
    [{ text: '🔄 立即同步', callback_data: 'a:sync' }, { text: '🧪 群友面板', callback_data: 'a:help' },
      { text: '📦 文件说明', callback_data: 'a:install' }],
    [{ text: '❤️ 赞助 Coda 作者', callback_data: 'a:donate' }],
  ],
};

// 管理员私聊的面板：运维四件套 + 统计
const PANEL_ADMIN = '🗂 插件源后台（仅你可见）';

// ---------------- 机器人的脸 ----------------
// 名字和头像都靠 Bot API 自己改，不用去 BotFather 手点
const BOT_DISPLAY_NAME = 'Coda小助理';
// Coda 官方 app 图标（docs/assets/icon.png）转成 640×640 的 JPEG，Telegram 头像只收 JPG
const BOT_ICON_JPG_B64 = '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';

const ICON = { 更新: '✅', 新增: '🆕', 跳过: '⏭', 失败: '❌', 拒绝: '⛔', 最新: '👍', 日志: '🔧' };

export default {
  async fetch(request, env, ctx) {
    if (request.method !== 'POST') return new Response('coda-bot ok');

    const secret = request.headers.get('x-telegram-bot-api-secret-token') || '';
    if (env.WEBHOOK_SECRET && secret !== env.WEBHOOK_SECRET) {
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
      return Response.json({
        text,
        rule,
        final: rule === 'weak' ? (verdict && verdict.yes ? 'weak' : null) : rule,
        ai: Boolean(env.AI),
        aiRaw: verdict ? verdict.raw : null,
        aiError: verdict ? verdict.error || null : null,
      });
    }

    let update;
    try {
      update = await request.json();
    } catch {
      return new Response('bad request', { status: 400 });
    }

    if (update.chat_member) {
      try {
        await handleChatMember(update.chat_member, env);
      } catch (error) {
        console.error('处理进群事件失败', error && error.stack ? error.stack : error);
      }
      return new Response('ok');
    }

    if (update.callback_query) {
      try {
        await handleCallback(update.callback_query, env);
      } catch (error) {
        console.error('处理按钮失败', error && error.stack ? error.stack : error);
      }
      return new Response('ok');
    }

    const message = update.message || update.channel_post || update.edited_message;
    if (!message) return new Response('ok');

    try {
      if ((message.chat || {}).type === 'private') {
        await handlePrivate(message, env);
      } else if (groupCommand(message.text)) {
        await handleGroupCommand(message, env, ctx);
      } else if (looksLikeSubmission(message)) {
        await forwardToGitHub(update, env);
      } else {
        const decision = await decideAsk(message, env);
        if (decision.rule) {
          // 统计写进 KV，只有管理员私聊能看，不会出现在群里，也不进公开仓库
          ctx.waitUntil(logAsk(env, message, decision));
          if (decision.final) await answerSourceAsk(message, env, decision.final);
        }
      }
    } catch (error) {
      console.error('处理失败', error && error.stack ? error.stack : error);
    }
    return new Response('ok');
  },

  // 定时任务只干一件事：把机器人的名字和头像改成 Coda 自己的，改完就再不动了
  async scheduled(event, env, ctx) {
    ctx.waitUntil((async () => {
      // 留个心跳，出问题时能看出定时到底有没有跑
      try { await env.STATS.put('meta:cron_tick', String(Date.now())); } catch (e) { console.log('tick 写失败', e && e.message); }
      await applyBranding(env);
    })());
  },
};

// ---------------- 私聊 ----------------

async function handlePrivate(message, env) {
  const chatId = String((message.chat || {}).id || '');
  if (!chatId) return;

  // 群友私聊：只给「源 / 清单 / 装法 / 面板」，后台指令一律不给。
  // 顺手把话说明白 —— 之前这里回「不接受外部指令」，但群里又提示「点我头像发 /start」，自相矛盾。
  if (env.ADMIN_CHAT_ID && chatId !== String(env.ADMIN_CHAT_ID)) {
    const kind = groupCommand(message.text);
    if (!kind) {
      await sendMessage(env, chatId, PRIVATE_HELLO, false, null, PANEL_KEYBOARD);
      return;
    }
    const body = await cardText(kind);
    await sendMessage(env, chatId, `${body}\n\n（私发已开通，以后回群里发「插件源」就行）`, false, null, PANEL_KEYBOARD);
    return;
  }

  const text = (message.text || '').trim();
  const command = text ? text.split(/\s+/)[0].toLowerCase() : '';

  if (['/start', '/help', '/menu', '/命令', '菜单', 'menu', '帮助', '面板'].includes(command)) {
    await sendMessage(env, chatId, PANEL_ADMIN, true, null, ADMIN_KEYBOARD);
  } else if (command === '/status') {
    await sendMessage(env, chatId, await statusText(env), false, null, ADMIN_KEYBOARD);
  } else if (command === '/plugins' || command === '/list' || command === '清单') {
    await sendMessage(env, chatId, await pluginsText(), false, null, ADMIN_KEYBOARD);
  } else if (command === '/source' || command === '插件源' || command === '插件源链接'
             || (message.text || '').trim() === '插件源') {
    await sendMessage(env, chatId, await sourceText(), false, null, ADMIN_KEYBOARD);
  } else if (command === '/install' || command === '装法' || command === '安装') {
    await sendMessage(env, chatId, installText(), false, null, ADMIN_KEYBOARD);
  } else if (command === '/log' || command.startsWith('/log@') || command === '日志') {
    const arg = text.replace(/^\/?log(@\w+)?/i, '').replace(/^日志/, '').trim();
    const parts = await logText(env, arg);
    for (const part of parts) await sendMessage(env, chatId, part, false, null, LOG_KEYBOARD);
  } else if (command === '/stats' || command === '/统计') {
    await sendMessage(env, chatId, await statsText(env), false, null, ADMIN_KEYBOARD);
  } else if (command === '/sync' || command === '/syncnow' || command === '同步') {
    const ok = await triggerSync(env);
    await sendMessage(env, chatId, ok
      ? '🔄 核对已开始，有新版我直接收进来，20~60 秒后把结果发你。'
      : '⚠️ 没启动成功（令牌或工作流有问题），点「📊 状态」看一眼。');
  } else {
    await sendMessage(env, chatId, '我是插件同步机器人，结果会主动发你。\n下面这些都能点。',
      false, null, ADMIN_KEYBOARD);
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

async function pluginsText() {
  const index = await fetchJson(INDEX_URL);
  const plugins = (index && index.plugins) || [];
  if (!plugins.length) return '没读到插件清单，稍后再试。';
  const rows = plugins
    .map((p) => {
      // 用 App 导入后真正显示的名字（name），不是内部 id
      const title = String(p.name || p.id || '').trim();
      return `${title} ${p.version}`;
    })
    .sort((a, b) => a.localeCompare(b, 'zh'));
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
    'Coda 里点设置 → 自定义源管理 → 本地导入',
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
  return [
    '🔗 插件源（复制任意一条）',
    '',
    '① GitHub（推荐，更新最快）',
    INDEX_URL,
    '',
    '② jsDelivr（国内更顺，偶尔滞后几十分钟）',
    INDEX_MIRROR,
    '',
    '添加方法：设置 → 插件 → 插件源 → 添加插件源',
  ].join('\n');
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

/** 键盘由登记表生成：分类增删自动同步，不用再手工改按钮 */
function logKeyboard() {
  const items = LOG_SECTIONS.map((item) => ({ text: item.label, callback_data: `l:${item.id}` }));
  const rows = [];
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
  return { inline_keyboard: rows };
}

const LOG_KEYBOARD = logKeyboard();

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

async function logText(env, arg) {
  const state = await stateJson(env, 'telegram');
  const last = (state && state.last_run) || null;
  if (!last || !last.at) return ['还没有运行记录，等下一条投稿进来就有了。'];

  const when = jst(last.at);
  const kind = last.kind === 'sync' ? '巡检' : '收件';
  const results = (last.results || []).filter((r) => Array.isArray(r) && r.length === 2);
  const raw = String(arg || '').trim();
  const want = LOG_ALIASES[raw.toLowerCase()] || null;
  const unknown = raw && !want ? `⚠️ 没有「${raw}」这个分类，先给你汇总：\n\n` : '';

  // 不带参数：只给汇总，明细点按钮或再发一类
  if (!want) {
    const { todayCount, monthCount } = await joinCounts(env);
    if (!results.length) {
      return [`${unknown}📄 上轮 ${when}（${kind}）\n\n这轮没有收件记录。\n👥 进群：今天 ${todayCount} 人 · 近 30 天 ${monthCount} 人\n看全量点下面「📄 全部」`];
    }
    const lines = [`📄 上轮 ${when}（${kind}）· 共 ${results.length} 条`, ''];
    for (const section of LOG_SECTIONS) {
      if (!section.actions) continue;
      const n = results.filter(([a]) => section.actions.includes(a)).length;
      if (n) lines.push(`${section.label} ${n}`);
    }
    lines.push(
      '',
      `👥 进群：今天 ${todayCount} 人 · 近 30 天 ${monthCount} 人`,
      '',
      '看哪一类，点下面按钮就行',
    );
    return [lines.join('\n')];
  }

  const section = LOG_BY_ID[want];
  const list = section.actions ? results.filter(([a]) => section.actions.includes(a)) : results;
  const head = `${section.label} · ${list.length} 条（上轮 ${when}）`;
  if (!list.length) return [`${head}\n\n这一类是空的。`];

  const body = `${head}\n\n${list.map(([a, d]) => `${ICON[a] || '•'} ${d}`).join('\n')}`;
  const parts = splitText(body);
  return parts.length > 1 ? parts.map((part, i) => `${part}\n（${i + 1}/${parts.length}）`) : parts;
}

// ---------------- 群里的命令 ----------------

const SOURCE_WORDS = ['插件源', '插件源链接', '插件源地址', '/source'];
const LIST_WORDS = ['清单', '插件清单', '插件列表', '/plugins', '/list'];
const INSTALL_WORDS = ['装法', '安装', '怎么装', '怎么安装', '/install'];
const START_WORDS = ['/start', '/menu', '/help', '/命令', '菜单', '帮助', '面板'];
const DONATE_WORDS = ['赞助', '赞助coda', '赞助 Coda', '捐赠', '打赏'];

/** 只认「整条就是这个词」或 slash 命令，绝不吃正常聊天里的半句话 */
function groupCommand(text) {
  // 先把开头点名的 @机器人 去掉：「@Bot /help」和「/help」一样对待
  const value = String(text || '')
    .trim()
    .replace(new RegExp(`^@${BOT_USERNAME}[,\\s]+`, 'i'), '')
    .trim();
  if (!value) return null;
  if (SOURCE_WORDS.includes(value)) return 'source';
  if (LIST_WORDS.includes(value)) return 'plugins';
  if (INSTALL_WORDS.includes(value)) return 'install';
  if (START_WORDS.includes(value)) return 'menu';
  if (DONATE_WORDS.includes(value)) return 'donate';
  // "/start@GuoXiaoYangCodaBot"、"/source@GuoXiaoYangCodaBot" 这种带 @ 的也认
  const head = value.split(/[\s@]+/)[0].toLowerCase();
  if (head === '/source') return 'source';
  if (head === '/plugins' || head === '/list') return 'plugins';
  if (head === '/install') return 'install';
  if (START_WORDS.map((w) => w.toLowerCase()).includes(head)) return 'menu';
  return null;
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

  const kind = groupCommand(message.text);
  const body = await cardText(kind);

  // 赞助：图不能走 ephemeral，先私发两张码；私发不出去再给一条带说明的文字卡
  if (kind === 'donate') {
    if (chat.id && env.STATS) {
      try { await env.STATS.put('meta:group', String(chat.id), { expirationTtl: 60 * 60 * 24 * 30 }); } catch { /* 记不住就算了 */ }
    }
    const sent = await sendDonate(env, String(userId));
    if (sent) {
      await sendEphemeral(env, chat.id, userId, DONATE_DM_OK, PANEL_KEYBOARD);
    } else {
      await sendEphemeral(env, chat.id, userId, DONATE_TEXT, PANEL_KEYBOARD);
    }
    if (message.message_id) await deleteMessage(env, chat.id, message.message_id);
    return;
  }
  // 顺手记下群 id：ephemeral 的按钮回调可能不带 message，兜底要用
  if (chat.id && env.STATS) {
    try { await env.STATS.put('meta:group', String(chat.id), { expirationTtl: 60 * 60 * 24 * 30 }); } catch { /* 记不住就算了 */ }
  }
  // 走到这儿说明是明确的触发词（菜单/插件源/清单/装法/帮助 或 slash 命令），
  // 卡片已经只发给他一个人了，群里那条留着就是一句没人接的话，一律撤掉
  const removable = Boolean(message.message_id);
  const privateBody = body;

  // 1) 首选：群内只有他可见的临时消息
  if (await sendEphemeral(env, chat.id, userId, privateBody, PANEL_KEYBOARD)) {
    if (removable) await deleteMessage(env, chat.id, message.message_id);
    return;
  }

  // 2) 退路：私聊
  const sent = await sendMessage(env, String(userId), body, false, null, PANEL_KEYBOARD);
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
  const hintText = `${who} 我私发不过去 —— 先点我头像发「菜单」两个字，再回来发「插件源」，我就只回你一个人。`;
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

/** 一个 kind 对应一张卡，群命令、按钮点击、私聊共用 */
// 群友私聊机器人时看到的开场（后台预览与真实回复共用这一句）
const PRIVATE_HELLO = `👋 我是 Coda 插件源机器人

点下面的按钮看，或回群里发「菜单」也行。`;

async function cardText(kind) {
  const card = GROUP_CARDS.find((c) => c.kind === kind);
  return card ? card.build() : HELP_GROUP;
}

// ---------------- 按钮点击 ----------------

const CALLBACK_KINDS = { 'p:source': 'source', 'p:plugins': 'plugins', 'p:install': 'install', 'p:coda': 'coda', 'p:help': 'menu', 'p:donate': 'donate' };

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

  // ephemeral 卡片的回调有可能不带 message，用之前记下的群 id 顶上
  if (!chat && env.STATS) {
    try {
      const remembered = await env.STATS.get('meta:group');
      if (remembered) chat = { id: Number(remembered), type: 'supergroup' };
    } catch { /* 读不到就只能提示他重新发菜单 */ }
  }

  // 留一条诊断（KV，10 分钟过期），排查「点了没反应」时看这个
  if (env.STATS) {
    try {
      await env.STATS.put('debug:last_cb', JSON.stringify({
        data,
        chatId: chat && chat.id,
        chatType: chat && chat.type,
        hasMessage: Boolean(cq.message),
        messageId: cq.message && cq.message.message_id,
        userId,
      }), { expirationTtl: 900 });
    } catch { /* 诊断失败不影响按钮 */ }
  }

  // 后台按钮（a:*）、日志明细（l:*）、群友卡预览（g:*）只在管理员私聊里生效
  if (data.startsWith('a:') || data.startsWith('l:') || data.startsWith('g:')) {
    if (!env.ADMIN_CHAT_ID || String(userId) !== String(env.ADMIN_CHAT_ID)) {
      await answerCallback(env, cq.id, '这个按钮只对管理员开放');
      return;
    }
    const adminChat = String((chat && chat.id) || userId);

    // 群友卡预览：原样发一份进群，只有点的人看得见，等于群友视角
    if (data.startsWith('g:')) {
      const card = GROUP_CARDS.find((c) => c.kind === data.slice(2));
      if (card && card.kind === 'donate') {
        const sent = await sendDonate(env, adminChat);
        await answerCallback(env, cq.id, sent ? '已私发，这就是群友点按钮收到的' : '二维码没发出去，图床可能抽风');
        return;
      }
      if (!card) {
        await answerCallback(env, cq.id, '这张卡已经没了，回面板重开');
        return;
      }
      const body = await card.build();

      // 私聊类（群友私聊机器人看到的开场）：直接私发一份，形态和真实一致
      if (card.scope === 'private') {
        await sendMessage(env, adminChat, body, false, null, PANEL_KEYBOARD);
        await answerCallback(env, cq.id, '已私发，这就是群友私聊看到的');
        return;
      }

      const groupId = await groupChatId(env);
      const sent = groupId && await sendEphemeral(env, groupId, userId, body, PANEL_KEYBOARD);
      if (sent) {
        await answerCallback(env, cq.id, '已发到群里，只有你能看见');
      } else {
        await sendMessage(env, adminChat, `${body}\n\n（群里发不出去，先私发你看）`, false, null, PANEL_KEYBOARD);
        await answerCallback(env, cq.id, '群里发不出去，已私发');
      }
      return;
    }

    await answerCallback(env, cq.id, null);
    if (data.startsWith('l:')) {
      for (const part of await logText(env, data.slice(2))) {
        await sendMessage(env, adminChat, part, false, null, LOG_KEYBOARD);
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
    else if (action === 'stats') body = await statsText(env);
    else if (action === 'joins') body = await joinsText(env);
    else if (action === 'donate') {
      const sent = await sendDonate(env, adminChat);
      if (!sent) await sendMessage(env, adminChat, '二维码没发出去，图床可能抽风，稍后再点一次。');
      await answerCallback(env, cq.id, null);
      return;
    }
    else if (action === 'help') {
      await sendMessage(env, adminChat, [
        '🧪 群友面板测试',
        '',
        '点任意一个，就按群友真实的方式发一次：',
        '· 群里的卡 → 发进群里，只有你能看见',
        '· 私聊面板 → 直接私发给你',
        '以后新增卡片会自动出现在这里。',
      ].join('\n'), false, null, previewKeyboard());
      return;
    }
    else if (action === 'panel') body = PANEL_ADMIN;
    else if (action === 'log') {
      for (const part of await logText(env)) {
        await sendMessage(env, adminChat, part, false, null, LOG_KEYBOARD);
      }
      return;
    } else if (action === 'sync') {
      const ok = await triggerSync(env);
      body = ok
        ? '🔄 核对已开始，有新版我直接收进来，20~60 秒后把结果发你。'
        : '⚠️ 没启动成功（令牌或工作流有问题），点「状态」看一眼。';
    }
    if (!body) {
      await sendMessage(env, adminChat, PANEL_ADMIN, true, null, ADMIN_KEYBOARD);
      await answerCallback(env, cq.id, '这个按钮过期了，面板已重发');
      return;
    }
    await sendMessage(env, adminChat, body, false, null, ADMIN_KEYBOARD);
    return;
  }

  if (!kind || !userId || !chat) {
    await answerCallback(env, cq.id, '这张卡过期了，发「菜单」再拿一份');
    return;
  }

  const body = await cardText(kind);

  // 赞助卡是图片：私聊直接发两张码
  if (kind === 'donate') {
    const sent = await sendDonate(env, String(userId), null);
    if (sent) {
      if (chat.type !== 'private') await sendEphemeral(env, chat.id, userId, DONATE_DM_OK, PANEL_KEYBOARD);
      await answerCallback(env, cq.id, null);
      return;
    }
    // 私发不出去（没点过机器人）：群里给一条只有他看得见的说明
    if (chat.type === 'private') await sendMessage(env, String(chat.id), body, false, null, PANEL_KEYBOARD);
    else await sendEphemeral(env, chat.id, userId, body, PANEL_KEYBOARD);
    await answerCallback(env, cq.id, null);
    return;
  }

  if (chat.type === 'private') {
    await sendMessage(env, String(chat.id), body, false, null, PANEL_KEYBOARD);
    await answerCallback(env, cq.id, null);
    return;
  }
  const ok = await sendEphemeral(env, chat.id, userId, body, PANEL_KEYBOARD);
  if (!ok) await sendMessage(env, String(userId), body, false, null, PANEL_KEYBOARD);
  await answerCallback(env, cq.id, null);
}

const HINT_LINGER = 20;

/**
 * 群内「只有他自己看得到」的消息（Bot API 10.2 的 ephemeral message）。
 * 机器人是群管理员，所以随时可发，不要求他刚点过按钮。
 */
async function sendEphemeral(env, chatId, userId, text, keyboard = null) {
  if (!chatId || !userId) return false;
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
  if (!response.ok) {
    console.error('ephemeral 发送失败', response.status, await response.text());
    return false;
  }
  return true;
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

function sourceBrief() {
  return [
    '🔗 插件源在这里，复制任意一条就行',
    '',
    '① GitHub（推荐，更新最快）',
    INDEX_URL,
    '',
    '② jsDelivr（国内访问更顺，偶尔滞后几十分钟）',
    INDEX_MIRROR,
    '',
    '怎么加：设置 → 插件 → 插件源 → 添加插件源',
    '想看全部插件和版本：点下面「🎵 插件清单」',
  ].join('\n');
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
const ASK_MILESTONES = [5, 10, 20];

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

// ---------------- 统计（KV，只有管理员私聊可见） ----------------

function jstDay(stamp) {
  const base = stamp === undefined ? Date.now() : Number(stamp);
  return new Date(base + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

function jstClock() {
  return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(11, 16);
}

async function logAsk(env, message, decision) {
  if (!env.STATS) return;
  const day = jstDay();
  try {
    const key = `stats:${day}`;
    const stats = JSON.parse((await env.STATS.get(key)) || '{}');
    stats.total = (stats.total || 0) + 1;                     // 命中「像在问插件源」的次数
    if (decision.rule === 'strong') stats.strong = (stats.strong || 0) + 1;
    if (decision.rule === 'weak') stats.weak = (stats.weak || 0) + 1;
    if (decision.final) stats.answered = (stats.answered || 0) + 1;
    if (decision.rule === 'weak' && !decision.final) stats.ai_no = (stats.ai_no || 0) + 1;
    if (decision.aiError) stats.ai_error = (stats.ai_error || 0) + 1;
    await env.STATS.put(key, JSON.stringify(stats), { expirationTtl: 60 * 60 * 24 * 60 });

    const sampleKey = `samples:${day}`;
    const list = JSON.parse((await env.STATS.get(sampleKey)) || '[]');
    list.unshift({
      at: jstClock(),
      text: String(message.text || '').replace(/\s+/g, ' ').slice(0, 40),
      rule: decision.rule,
      ai: decision.ai,
      final: decision.final || 'no',
    });
    await env.STATS.put(sampleKey, JSON.stringify(list.slice(0, 30)), { expirationTtl: 60 * 60 * 24 * 60 });

    if (ASK_MILESTONES.includes(stats.total)) await remindAdmin(env, stats);
  } catch (error) {
    console.error('写统计失败', error && error.message);
  }
}

/** 一天里问的人多了，私聊提你一句（群里一句话都不说） */
async function remindAdmin(env, stats) {
  const admin = env.ADMIN_CHAT_ID;
  if (!admin) return;
  const text = [
    `📈 今天第 ${stats.total} 次有人问插件源了。`,
    '',
    '说明入口还是不好找。可以考虑在置顶消息里加一句：',
    '「想看插件源，直接在群里发『插件源』三个字，机器人只回你一个人。」',
    '',
    '点「📈 问答统计」能看今天都是谁在问什么（只有你能看）。',
  ].join('\n');
  await sendMessage(env, String(admin), text);
}

async function statsText(env) {
  if (!env.STATS) return '📈 统计没打开（缺 KV 绑定）。';
  const day = jstDay();
  const stats = JSON.parse((await env.STATS.get(`stats:${day}`)) || '{}');
  if (!stats.total) return `📈 今天（${day}）还没有人问插件源。`;
  const lines = [
    `📈 ${day} 插件源问答（JST）`,
    '',
    `像在问的：${stats.total} 次`,
    `　其中确定要（强命中）：${stats.strong || 0}`,
    `　拿不准交给模型：${stats.weak || 0}`,
    `判定要回：${stats.answered || 0} 次`,
    `模型否掉：${stats.ai_no || 0} 次`,
  ];
  if (stats.ai_error) lines.push(`模型出错：${stats.ai_error} 次（已静默）`);

  try {
    const keys = [];
    let cursor;
    do {
      const page = await env.STATS.list({ prefix: 'stats:', cursor });
      keys.push(...page.keys.map((item) => item.name));
      cursor = page.list_complete ? null : page.cursor;
    } while (cursor);
    if (keys.length > 1) {
      const recent = keys.sort().slice(-7);
      const rows = [];
      for (const key of recent) {
        const day = JSON.parse((await env.STATS.get(key)) || '{}');
        rows.push(`${key.slice(11)} ${day.total || 0}`);
      }
      lines.push('', `近 7 天：${rows.join(' · ')}`);
    }
  } catch (error) {
    // 趋势只是锦上添花，列不出来就算了
  }

  const list = JSON.parse((await env.STATS.get(`samples:${day}`)) || '[]');
  if (list.length) {
    lines.push('', '最近几条：');
    for (const item of list.slice(0, 10)) {
      const verdict = item.final === 'strong' ? '回' : item.final === 'weak' ? '模型确认后回' : '没回';
      lines.push(`${item.at}　${item.text}　→ ${verdict}`);
    }
  }
  lines.push('', '这份只有你能看到；群里不显示，也不进公开仓库。');
  return lines.join('\n');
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

  const body = sourceBrief();
  const delivered = (await sendEphemeral(env, chat.id, userId, body, PANEL_KEYBOARD))
    || (await sendMessage(env, String(userId), body, false, null, PANEL_KEYBOARD)); // 私聊也算安静，发不出去就算了

  if (delivered && kind === 'strong' && message.message_id) {
    await deleteMessage(env, chat.id, message.message_id);
  }
}

// ---------------- 新人进群 ----------------

/** 欢迎卡：一句话说清 Coda 是什么，其余交给下面的按钮 */
function welcomeText() {
  return [
    '👋 欢迎来到 Coda Music',
    '',
    'Coda 是开源的原生 SwiftUI 音乐客户端支持（iPhone / iPad / Mac），源码在：',
    'github.com/Wow-CaiCai/Coda',
    '',
    '新版登录页空白是因为没有装 Coda 插件，可以点击下方按钮获取插件源',
    '',
    '💬 若要获取机器人帮助',
    '',
    '在群里或私聊我发「菜单」两字',
    '或者点击下方按钮',
  ].join('\n');
}

/** 有人进群：只给他本人发，群里不留痕；后台静默，只落一条进群日志 */
async function handleChatMember(change, env) {
  const chat = change.chat || {};
  const member = change.new_chat_member || {};
  const user = member.user || {};
  const before = (change.old_chat_member || {}).status || '';
  const after = member.status || '';
  if (!user.id || user.is_bot) return;
  if (after !== 'member' || (before !== 'left' && before !== 'kicked')) return;

  const delivered = await sendEphemeral(env, chat.id, user.id, welcomeText(), PANEL_KEYBOARD);
  if (!delivered) {
    // 客户端太旧或群里不支持，退一步私聊（对方没点过机器人就发不出去，也不吵人）
    await sendMessage(env, String(user.id), welcomeText());
  }

  const name = [user.first_name, user.last_name].filter(Boolean).join(' ') || user.username || String(user.id);
  const from = change.from || {};
  const selfJoin = !from.id || String(from.id) === String(user.id);
  const inviter = selfJoin
    ? '自己点链接进来的'
    : ([from.first_name, from.last_name].filter(Boolean).join(' ') || from.username || String(from.id));

  await recordJoin(env, { id: String(user.id), name, inviter, delivered });
}

/** 进群只记一条（KV，90 天自动过期），管理员想看再点按钮，不主动发消息 */
async function recordJoin(env, entry) {
  if (!env.STATS) return;
  try {
    const key = `join:${String(Date.now()).padStart(14, '0')}:${entry.id}`;
    await env.STATS.put(key, JSON.stringify({ t: Date.now(), ...entry }), {
      expirationTtl: 60 * 60 * 24 * 90,
      metadata: { name: entry.name, inviter: entry.inviter, delivered: entry.delivered },
    });
  } catch (err) {
    console.error('进群记录失败', err);
  }
}

/** 近 30 天进群记录：名单和计数共用一次读取 */
async function joinRows(env) {
  if (!env.STATS) return { rows: [], todayCount: 0, monthCount: 0 };
  let keys = [];
  try {
    const list = await env.STATS.list({ prefix: 'join:', limit: 1000 });
    keys = list.keys || [];
  } catch { /* 读失败就当没有 */ }
  const since = Date.now() - 30 * 24 * 3600 * 1000;
  const rows = [];
  for (const key of keys) {
    const stamp = Number(String(key.name).split(':')[1]);
    if (!stamp || stamp < since) continue;
    let info = null;
    if (key.metadata) {
      info = key.metadata;
    } else {
      try { info = JSON.parse((await env.STATS.get(key.name)) || 'null'); } catch { info = null; }
    }
    if (info) rows.push({ stamp, ...info });
  }
  rows.sort((a, b) => b.stamp - a.stamp);
  const day = jstDay();
  const todayCount = rows.filter((r) => jstDay(r.stamp) === day).length;
  return { rows, todayCount, monthCount: rows.length };
}

async function joinCounts(env) {
  const { todayCount, monthCount } = await joinRows(env);
  return { todayCount, monthCount };
}

/** 近 30 天进群名单：只在管理员点「进群记录」时生成 */
async function joinsText(env) {
  const head = '👥 进群记录（近 30 天）';
  if (!env.STATS) return `${head}\n\nKV 没绑上，读不了记录。`;
  const { rows, todayCount } = await joinRows(env);
  if (!rows.length) return `${head}\n\n这 30 天没人进群。`;

  const lines = [head, '', `共 ${rows.length} 人，今天 ${todayCount} 人`, ''];
  rows.slice(0, 20).forEach((row, index) => {
    const clock = jst(Math.floor(row.stamp / 1000)).slice(6, 11);
    const flag = row.delivered ? '' : ' · ⚠️ 欢迎卡没送到';
    lines.push(`${index + 1}. ${clock} ${row.name}`);
    lines.push(`   ${row.inviter}${flag}`);
  });
  if (rows.length > 20) lines.push('', '（只列最近 20 条，更早的已省略）');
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
  const repo = env.REPO || 'GJY1026/coda-plugins';
  const response = await fetch(`https://api.github.com/repos/${repo}/dispatches`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'coda-plugins-worker',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ event_type: 'tg_update', client_payload: { update } }),
  });
  if (!response.ok) {
    console.error('dispatch 失败', response.status, await response.text());
  }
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

/** 改机器人名字 + 头像；成功一次就记进 KV，之后每次都直接返回 */
async function applyBranding(env) {
  if (!env.STATS || !env.TG_BOT_TOKEN) return 'no-env';
  const done = await env.STATS.get('meta:branding');
  if (done === 'done') return 'done';

  const result = {};

  // 1) 显示名
  try {
    const response = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/setMyName`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: BOT_DISPLAY_NAME }),
    });
    const payload = await response.json();
    result.name = payload.ok ? 'ok' : `fail:${payload.description}`;
  } catch (error) {
    result.name = `error:${error && error.message}`;
  }

  // 2) 头像：multipart 上传，photo 传 InputProfilePhotoStatic
  try {
    const binary = atob(BOT_ICON_JPG_B64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    const form = new FormData();
    form.append('photo', JSON.stringify({ type: 'static', photo: 'attach://icon' }));
    form.append('icon', new Blob([bytes], { type: 'image/jpeg' }), 'coda.jpg');
    const response = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/setMyProfilePhoto`, {
      method: 'POST',
      body: form,
    });
    const payload = await response.json();
    result.photo = payload.ok ? 'ok' : `fail:${payload.description}`;
  } catch (error) {
    result.photo = `error:${error && error.message}`;
  }

  const ok = result.name === 'ok' && result.photo === 'ok';
  try {
    await env.STATS.put('meta:branding', ok ? 'done' : 'failed');
    await env.STATS.put('meta:branding_result', JSON.stringify(result), { expirationTtl: 60 * 60 * 24 * 7 });
  } catch { /* 记不住下次再试 */ }
  console.log('品牌设置', JSON.stringify(result));
  return result;
}

/** 发图片（赞助二维码用，图床在 jsDelivr，Telegram 会自己抓） */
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

/** 赞助卡：两张官方收款码，微信在前、支付宝在后；一条地址挂了就换另一条 */
async function sendDonate(env, chatId, replyTo = null) {
  for (const [wechat, alipay] of DONATE_PAIRS) {
    const first = await sendPhoto(env, chatId, wechat, DONATE_TEXT, replyTo, null);
    if (!first) continue;
    await sendPhoto(env, chatId, alipay, '', replyTo, PANEL_KEYBOARD);
    return true;
  }
  return false;
}

async function sendMessage(env, chatId, text, withCommands = false, replyTo = null, keyboard = null) {
  const body = {
    chat_id: chatId,
    text,
    disable_web_page_preview: true,
  };
  if (withCommands) {
    const entities = commandEntities(text);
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

/** 轻量去重：借边缘缓存记一笔，不必额外建 KV */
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
    if (/^\/[A-Za-z0-9_]+$/.test(head)) {
      entities.push({ type: 'bot_command', offset, length: head.length });
    }
    offset += line.length + 1;
  }
  return entities;
}

function jst(seconds) {
  const date = new Date((seconds + 9 * 3600) * 1000);
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mi = String(date.getUTCMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi} JST`;
}
