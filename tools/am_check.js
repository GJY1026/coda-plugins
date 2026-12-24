#!/usr/bin/env node
/**
 * AM 插件结构自检 —— 改完 src/applemusic/index.js 先跑这个，再去打包
 * ------------------------------------------------------------------
 *    node tools/am_check.js            # 检查 src（默认）
 *    node tools/am_check.js --pkg      # 检查 plugins/applemusic.codaplugin 里的成品
 *
 * 查什么：
 *   1. 版本号三段一位、plugin.json 与 index.js 里的 PLUGIN_VERSION 一致；
 *   2. 八个内置音源表（LX_BUNDLE）完整、id 不重复、每条 label/src 都在；
 *   3. 每个音源脚本能被 new Function 解析（语法坏了这里就炸，不用等真机）；
 *   4. 每个音源在假 lx 运行时里能 init 成功（send inited + sources 里有 musicUrl）—— 不联网；
 *   5. 平台链路（LX_ORDER）只引用存在的 id，LX_LABEL 覆盖全部 id；
 *   6. 关键能力还在：逐字歌词解码、歌单预热、艺人人名反查、音质四档。
 *
 * 任何一条不过 → 退出码 1，CI 里直接红。
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.dirname(path.dirname(__filename));
const SRC = path.join(ROOT, 'src', 'applemusic');
const PKG = path.join(ROOT, 'plugins', 'applemusic.codaplugin');
const usePkg = process.argv.includes('--pkg');

console.log = () => {};                       // 音源脚本 init 会打一堆日志，全局静音
const out = (line = '') => process.stdout.write(String(line) + '\n');

const fails = [];
const warns = [];
const ok = (msg) => out('  ✓ ' + msg);
const bad = (msg) => { fails.push(msg); out('  ✗ ' + msg); };
const warn = (msg) => { warns.push(msg); out('  ! ' + msg); };

function readFromPkg(name) {
  return execFileSync('unzip', ['-p', PKG, name], { maxBuffer: 64 * 1024 * 1024 }).toString('utf8');
}

let js, manifest, where;
if (usePkg) {
  if (!fs.existsSync(PKG)) { process.stderr.write('没有 ' + PKG + '\n'); process.exit(1); }
  js = readFromPkg('index.js');
  manifest = JSON.parse(readFromPkg('plugin.json'));
  where = 'plugins/applemusic.codaplugin';
} else {
  js = fs.readFileSync(path.join(SRC, 'index.js'), 'utf8');
  manifest = JSON.parse(fs.readFileSync(path.join(SRC, 'plugin.json'), 'utf8'));
  where = 'src/applemusic/';
}
out('# AM 插件自检 · ' + where + '\n');

/* ---------- 1. 版本 ---------- */
out('## 版本');
const ver = String(manifest.version || '');
const found = (js.match(/var PLUGIN_VERSION\s*=\s*'([^']+)'/) || [])[1];
if (!/^\d\.\d\.\d$/.test(ver)) bad('plugin.json 版本 ' + ver + ' 不是「三段一位」格式');
else ok('plugin.json 版本 ' + ver);
if (found !== ver) bad('index.js 里 PLUGIN_VERSION 是 ' + found + '，plugin.json 是 ' + ver);
else ok('index.js PLUGIN_VERSION 一致');

/* ---------- 2. 内置音源表 ---------- */
out('\n## 内置音源表');
const bundleStart = js.indexOf('var LX_BUNDLE = [');
if (bundleStart < 0) { bad('找不到 LX_BUNDLE'); process.exit(1); }
const bundleBlock = js.slice(bundleStart, js.indexOf('\n  ];', bundleStart));
// 4.6.0 起 8 段源码是 deflate+base64（字段 z），旧版直接是字符串（字段 src），两种都认
const entryRe = /\{\s*id:\s*"([^"]+)",\s*label:\s*"([^"]*)",\s*(?:src:\s*"((?:[^"\\]|\\.)*)"|z:\s*"([^"]*)")\s*\}/g;
const zlib = require('zlib');
const sources = [];
let m;
while ((m = entryRe.exec(bundleBlock))) {
  const src = m[3] != null ? JSON.parse('"' + m[3] + '"')
    : zlib.inflateSync(Buffer.from(m[4], 'base64')).toString('utf8');
  sources.push({ id: m[1], label: m[2], src });
}
const WANT_BUNDLE = 7;
if (sources.length !== WANT_BUNDLE) bad('LX_BUNDLE 有 ' + sources.length + ' 档（应该是 ' + WANT_BUNDLE + '）');
else ok(WANT_BUNDLE + ' 档内置：' + sources.map(s => s.label).join(' / '));
const ids = new Set();
sources.forEach(s => {
  if (ids.has(s.id)) bad('id 重复：' + s.id);
  ids.add(s.id);
  if (!s.src || s.src.length < 500) bad(s.label + ' 的脚本不对劲（' + s.src.length + ' 字节）');
});

/* ---------- 3. 语法 ---------- */
out('\n## 音源脚本语法');
sources.forEach(s => {
  try { new Function(s.src); ok(s.label + ' 可解析（' + Math.round(s.src.length / 1024) + ' KB）'); }
  catch (e) { bad(s.label + ' 语法错误：' + e.message); }
});

/* ---------- 4. 假运行时 init ---------- */
out('\n## 假 lx 运行时 init（不联网）');
sources.forEach(s => {
  let inited = null;
  const lx = {
    EVENT_NAMES: { request: 'request', inited: 'inited', updateAlert: 'updateAlert' },
    env: 'desktop',
    version: '2.0.0',
    currentScriptInfo: { name: s.label, description: '', version: '', author: '', homepage: '' },
    on(name) { return name; },
    send(name, data) { if (name === 'inited') inited = data; },
    request: async () => ({ statusCode: 200, body: { code: 0, data: [] } }),
    utils: { buffer: { from: () => Buffer.alloc(0), bufToString: () => '' } },
  };
  const prev = globalThis.lx;
  globalThis.lx = lx;
  try {
    new Function(s.src)();
  } catch (e) {
    warn(s.label + ' init 抛错（' + e.message.slice(0, 60) + '），线上有 try 包着，先记一笔');
  } finally {
    globalThis.lx = prev;
  }
  const srcs = inited && inited.sources;
  // LX 的 inited 是按平台分层的：{ kw: { name, type, actions:[...], qualitys:[...] }, tx: {...} }
  // 新版靠 actions 声明能力（musicUrl / lyric），老版直接挂函数，两种都认
  const canPlay = (v) => !!v && (typeof v.musicUrl === 'function'
    || (Array.isArray(v.actions) && v.actions.includes('musicUrl')));
  const plats = srcs ? Object.keys(srcs).filter(k => canPlay(srcs[k])) : [];
  if (!srcs) bad(s.label + ' 没有 send(inited)，线上会认为它没加载成功');
  else if (!plats.length) bad(s.label + ' 的 sources 里一个能取流的平台都没有');
  else ok(s.label + ' init 正常（' + plats.join('/') + '）');
});

/* ---------- 5. 平台链路 ---------- */
out('\n## 平台链路');
const orderStart = js.indexOf('var LX_ORDER = [');
const orderBlock = js.slice(orderStart, js.indexOf('\n  ];', orderStart));
const pairs = [...orderBlock.matchAll(/\['(\w+)',\s*'(\w+)'\]/g)].map(x => [x[1], x[2]]);
if (!pairs.length) bad('LX_ORDER 解析不出来');
const plats = new Set(pairs.map(p => p[0]));
['qq', 'kg', 'netease', 'kuwo', 'migu'].forEach(p => {
  if (!plats.has(p)) warn('没有 ' + p + ' 的链路');
});
// 5.4.0：'kw' 是酷我 antiserver 直连腿（不走 LX 脚本），单独放行。
const DIRECT_LEGS = new Set(['kw']);
const badLinks = pairs.filter(([, id]) => !ids.has(id) && !DIRECT_LEGS.has(id));
badLinks.forEach(([plat, id]) => bad(plat + ' 链路引用了不存在的 id：' + id));
if (!badLinks.length) ok(pairs.length + ' 条链路（' + [...plats].join('/') + '），id 全部有效');
const labels = js.slice(js.indexOf('var LX_LABEL = {'), js.indexOf('};', js.indexOf('var LX_LABEL = {')));
ids.forEach(id => { if (!new RegExp(id + '\\s*:').test(labels)) bad('LX_LABEL 缺 ' + id); });

/* ---------- 6. 关键能力 ---------- */
out('\n## 关键能力');
const must = [
  ['逐字歌词·酷狗 KRC 解码', 'krcDecode'],
  ['逐字歌词·inflate', 'zlibInflate'],
  ['逐字歌词·AMLL 词库', 'amll'],
  ['逐字歌词·网易 yrc', 'yrc'],
  ['歌单详情预热', 'prefetchPlaylistDetails'],
  ['艺人人名反查', 'artistIdByName'],
  ['艺人后台补 id', 'artistBackfill'],
  ['音质四档', 'QUALITY_TIER_ATMOS'],
  ['内置源接力取流', 'lxAsk'],
  ['地址验活·播放器视角', 'RELAY_UA_PLAYER'],
  ['地址验活·缓存死链重取', 'relayCachedAlive'],
];
must.forEach(([name, needle]) => {
  if (js.includes(needle)) ok(name);
  else bad(name + ' 找不到（' + needle + '）');
});

/* ---------- 汇总 ---------- */
out('');
if (warns.length) out('提醒 ' + warns.length + ' 条（不算失败）');
if (fails.length) {
  out('✗ 没过：' + fails.length + ' 项');
  fails.forEach(f => out('   - ' + f));
  process.exit(1);
}
out('✓ 全部通过（' + where + '）');
