/**
 * AM 插件 · 内置音源体检（仓库版）
 * ------------------------------------------------------------------
 * 拿 sources/audio/ 里群里发来的音源包，跟「plugins/applemusic.codaplugin 里已内置的七档」比：
 *   1. 谁跟内置的一模一样、谁有更新、谁是新面孔、谁在内置里但包里没了（下线）；
 *   2. 新面孔 / 有更新的跑真网络探针（QQ / 网易 / 酷我），跟内置同一首歌同一音质比速度；
 *   3. 给结论：值得换 / 不值得，并在最后打一行 `VERDICT:` 给 workflow 抓。
 *
 * 用法（CI 里由 .github/workflows/am-source-check.yml 调）：
 *   node tools/am_source_watch.js --latest          # 测 sources/audio 里最新那份包
 *   node tools/am_source_watch.js <包.zip | 目录>   # 测指定的
 *   node tools/am_source_watch.js --latest --all    # 连没变化的老面孔也一起测
 *   node tools/am_source_watch.js --latest --no-bench
 *
 * 基准永远是仓库里那一版已发布的 .codaplugin（--baseline 可覆盖），
 * 所以「有没有更新」比对的是线上跑着的版本，不是某个人的本地副本。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync, spawnSync } = require('child_process');

const HOME = path.dirname(path.dirname(__filename));          // 仓库根目录
const PLUGIN_PKG = path.join(HOME, 'plugins', 'applemusic.codaplugin');
const AUDIO_DIR = path.join(HOME, 'sources', 'audio');
const AUDIO_INDEX = path.join(AUDIO_DIR, 'index.json');
const OUT_DIR = path.join(HOME, 'reports');
const CACHE_PATH = path.join(OUT_DIR, 'bench-cache.json');
const CACHE_TTL = 20 * 60 * 60 * 1000;          // 实测结果缓存 20 小时，反复跑不重复烧请求

// 固定测试曲目：三平台同一首，谁快谁慢才有可比性
const CASES = {
  qq: { source: 'tx', info: { songmid: '0039MnYb0qxYhV', media_mid: '0039MnYb0qxYhV', strMediaMid: '0039MnYb0qxYhV', name: '晴天', singer: '周杰伦', albumName: '叶惠美', interval: 269, duration: 269 } },
  wy: { source: 'wy', info: { id: '186016', songmid: '186016', name: '晴天', singer: '周杰伦', albumName: '叶惠美', duration: 269 } },
  kw: { source: 'kw', info: { id: '158956', rid: '158956', musicrid: '158956', name: '晴天', singer: '周杰伦', albumName: '叶惠美', duration: 269 } },
};
const TYPES = ['flac', '320k'];
const PROBE_MS = 5000;

// 换名不换血的老朋友：包里的新名字 ↔ 内置里的旧名字
const ALIAS = { '椰子': '拾光' };

// ---------- 子进程模式：只负责把一份脚本的 musicUrl 问一遍，结果打成 JSON ----------
if (process.argv[2] === '--probe') {
  const file = process.argv[3];
  const plats = String(process.argv[4] || 'qq,wy,kw').split(',');
  probeOnly(file, plats).then(r => { console.log(JSON.stringify(r)); process.exit(0); })
    .catch(e => { console.log(JSON.stringify({ error: String(e && e.message || e) })); process.exit(0); });
  return;
}

async function probeOnly(file, plats) {
  const src = fs.readFileSync(file, 'utf8');
  const realFetch = async (u, opt0) => {
    const opt = opt0 || {};
    let url = u;
    if (opt.query) url += (url.indexOf('?') >= 0 ? '&' : '?') + Object.keys(opt.query).map(k => k + '=' + encodeURIComponent(opt.query[k])).join('&');
    const ctl = new AbortController();
    const tid = setTimeout(() => ctl.abort(), opt.timeout || PROBE_MS);
    try {
      const r = await fetch(url, { method: opt.method || 'GET', headers: opt.headers || {}, body: opt.body, redirect: 'follow', signal: ctl.signal });
      const text = await r.text();
      return { statusCode: r.status, status: r.status, headers: Object.fromEntries(r.headers), body: text, url: r.url, text: async () => text, json: async () => JSON.parse(text) };
    } finally { clearTimeout(tid); }
  };
  let handler = null, inited = null;
  globalThis.lx = {
    EVENT_NAMES: { request: 'request', inited: 'inited', updateAlert: 'updateAlert' },
    env: 'desktop', version: '2.0.0', currentScriptInfo: {},
    request: (url, opt, cb) => {
      const p = realFetch(url, opt).catch(() => ({ statusCode: 0, status: 0, headers: {}, body: '' }));
      if (typeof cb === 'function') p.then(v => cb(null, v), e => cb(e, null));
      return p;
    },
    utils: { buffer: { from: (v) => String(v == null ? '' : v), bufToString: (b) => String(b), buf2str: (b) => String(b), str2b64: (s) => Buffer.from(String(s), 'utf8').toString('base64'), b64Decode: (s) => Buffer.from(String(s), 'base64').toString('utf8') } },
    on: (ev, fn) => { if (ev === 'request') handler = fn; },
    send: (ev, d) => { if (ev === 'inited') inited = d; },
  };
  // 脚本按 lx 约定全局跑，this 就是指 lx；个别脚本还会摸 window / console 一类的全局
  globalThis.window = globalThis;
  const logs = [];
  const origInfo = console.info, origLog = console.log;
  console.info = () => {}; console.log = (...a) => { logs.push(a.join(' ')); };
  try { (new Function(src))(); } catch (e) { console.info = origInfo; console.log = origLog; return { error: '加载失败：' + (e && e.message) }; }
  console.info = origInfo; console.log = origLog;
  const platsOf = Object.keys((inited && inited.sources) || {});
  if (!handler) return { plats: platsOf, error: '没注册 musicUrl' };
  const rows = [];
  for (const p of plats) {
    const c = CASES[p];
    if (!c) continue;
    if (platsOf.indexOf(c.source) < 0) { rows.push({ plat: p, type: '-', ok: false, why: '脚本不报这个平台', ms: 0 }); continue; }
    for (const t of TYPES) {
      const t0 = Date.now();
      try {
        const v = await Promise.race([
          handler({ action: 'musicUrl', source: c.source, info: { musicInfo: c.info, type: t } }),
          new Promise((_, rj) => setTimeout(() => rj(new Error('超过 ' + PROBE_MS + 'ms')), PROBE_MS)),
        ]);
        const raw = typeof v === 'string' ? v : (v && (v.url || (v.data && v.data.url))) || '';
        const url = String(raw || '');
        const ms = Date.now() - t0;
        if (!url) { rows.push({ plat: p, type: t, ok: false, why: '没给地址', ms }); continue; }
        const kind = urlKind(url, t);
        rows.push({ plat: p, type: t, ok: true, ms, url: url.slice(0, 300), kind: (kind === '未知' && ms < 50) ? '疑似无效' : kind });
      } catch (e) {
        rows.push({ plat: p, type: t, ok: false, why: String((e && e.message) || e).slice(0, 60), ms: Date.now() - t0 });
      }
    }
  }
  return { plats: platsOf, rows, logs: logs.slice(-3) };
}

/** 从地址判断这条到底是不是真无损 */
function urlKind(url, asked) {
  const u = url.toLowerCase();
  if (/\.mflac/.test(u)) return 'mflac(加密)';
  if (/\.flac/.test(u) || /lossless|flac\.mp3/.test(u)) return 'flac';
  if (/\.(mp3|m4a|ogg)/.test(u)) return asked === 'flac' ? '320k(退档)' : '有损';
  return '未知';
}

// ---------- 主流程 ----------
function sha256(s) { return crypto.createHash('sha256').update(s).digest('hex'); }
function norm(s) { return String(s || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n'); }

/** 把 LX_BUNDLE / LX_ORDER 从插件源码里抠出来（只认字面量，不解整个插件） */
function parseBundle(js) {
  const out = { items: [], order: [] };
  const re = /\{ id: "([a-z0-9_]+)", label: "([^"]+)", src: "/g;
  let m;
  while ((m = re.exec(js))) {
    let i = m.index + m[0].length, body = '';
    while (i < js.length) {
      const c = js[i];
      if (c === '\\') { body += js[i] + js[i + 1]; i += 2; continue; }
      if (c === '"') break;
      body += c; i++;
    }
    out.items.push({ id: m[1], label: m[2], body: JSON.parse('"' + body + '"') });
  }
  const om = js.match(/var LX_ORDER = \[([\s\S]*?)\];/);
  if (om) out.order = Array.from(om[1].matchAll(/\['([a-z]+)', '([a-z0-9_]+)'\]/g)).map(x => [x[1], x[2]]);
  return out;
}

/** 脚本头里的 @name / @version / @homepage / @description，外加正文指纹 */
function headOf(text) {
  const body = norm(text);
  const pick = (k) => { const m = body.match(new RegExp('@' + k + '[^\\S\\n]*([^\\n\\r]{0,120})')); return m ? m[1].trim() : ''; };
  return {
    name: pick('name'),
    version: pick('version'),
    author: pick('author'),
    homepage: pick('homepage'),
    desc: pick('description').slice(0, 80),
    sha: sha256(body),
    bytes: Buffer.byteLength(body, 'utf8'),
    body,
  };
}

/** 名字归一：星海音乐源 / 星海音源 / 星海 → 星海 */
function shortName(name) {
  return String(name || '')
    .replace(/（.*?）/g, '').replace(/\(.*?\)/g, '')
    .replace(/(独家|聚合|公益版|洛雪兼容版|二改整合版)/g, '')
    .replace(/(音乐源|音源|music|Music)/g, '')
    .replace(/[\s_·\-]+/g, '')
    .trim();
}

function loadCache() {
  try { return JSON.parse(fs.readFileSync(CACHE_PATH, 'utf8')); } catch { return {}; }
}
function saveCache(c) {
  try { fs.mkdirSync(OUT_DIR, { recursive: true }); fs.writeFileSync(CACHE_PATH, JSON.stringify(c, null, 1)); } catch { }
}

/** 真网络探针（带缓存）：跑一次子进程，拿一份脚本在三平台的表现 */
function bench(file, sha, plats, cache) {
  const key = sha + '|' + plats.join(',');
  const hit = cache[key];
  if (hit && Date.now() - hit.at < CACHE_TTL) return Object.assign({ cached: true }, hit.data);
  const r = spawnSync(process.execPath, [__filename, '--probe', file, plats.join(',')], { encoding: 'utf8', timeout: 90000 });
  let data = { error: '探针进程没回话' };
  try { data = JSON.parse((r.stdout || '').trim().split('\n').pop()); } catch { }
  if (data && !data.error) cache[key] = { at: Date.now(), data };
  return data;
}

/** 每个平台的最优：先看档位（flac > 320k > 失败），再看耗时 */
function rank(row) {
  if (!row || !row.ok) return -1;
  if (row.kind === 'flac') return 3;
  if (row.kind === 'mflac(加密)' || row.kind === '疑似无效') return 0;      // 回了也放不了，当无效
  if (row.kind === '320k(退档)' || row.kind === '有损') return 2;
  return 1;
}

function takeArgv() {
  const args = process.argv.slice(2);
  const val = (k) => { const i = args.indexOf(k); return i >= 0 ? (args[i + 1] || '') : ''; };
  const flags = args.filter(a => a.startsWith('--'));
  const positional = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1] === '--latest' && false) && !(args[i - 1] || '').startsWith('--'));
  return {
    target: positional[0] || '',
    latest: flags.includes('--latest'),
    all: flags.includes('--all'),
    noBench: flags.includes('--no-bench'),
    baseline: val('--baseline'),
  };
}

/** 从 sources/audio/index.json 里挑最新的一份（zip 优先，其次单文件音源） */
function latestPack() {
  let items = [];
  try { items = (JSON.parse(fs.readFileSync(AUDIO_INDEX, 'utf8')).items) || []; } catch { return ''; }
  items = items.filter(x => x && x.file);
  items.sort((a, b) => (b.at || 0) - (a.at || 0));
  const zip = items.find(x => /\.zip$/i.test(x.file));
  return zip ? path.join(AUDIO_DIR, zip.file) : (items[0] ? path.join(AUDIO_DIR, items[0].file) : '');
}

function expandTarget(target, opt) {
  const tmpDirs = [];
  let p = target;
  if (!p) p = (opt && opt.latest) ? latestPack() : '';
  if (!p) throw new Error('sources/audio 里还没有音源包（或者没给路径）');
  p = p.replace(/^~/, os.homedir());
  const st = fs.statSync(p);
  if (st.isDirectory()) {
    return { files: fs.readdirSync(p).filter(f => /\.js$/i.test(f)).map(f => path.join(p, f)), label: path.basename(p) };
  }
  if (/\.js$/i.test(p)) return { files: [p], label: path.basename(p) };
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'amwatch-'));
  tmpDirs.push(out);
  execFileSync('unzip', ['-o', '-q', p, '-d', out]);
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => {
    if (e.name === '__MACOSX' || e.name.startsWith('.')) return [];
    const full = path.join(d, e.name);
    return e.isDirectory() ? walk(full) : (/\.js$/i.test(e.name) ? [full] : []);
  });
  return { files: walk(out), label: path.basename(p), tmpDirs };
}

async function main() {
  const opt = takeArgv();
  const basePack = (opt.baseline || '').trim() || (fs.existsSync(PLUGIN_PKG) ? PLUGIN_PKG : '');
  let baseJs, baseVer;
  if (/\.codaplugin$|\.zip$/i.test(basePack)) {
    baseJs = execFileSync('unzip', ['-p', basePack, 'index.js'], { maxBuffer: 32 * 1024 * 1024 }).toString('utf8');
    baseVer = (execFileSync('unzip', ['-p', basePack, 'plugin.json'], { maxBuffer: 4 * 1024 * 1024 }).toString('utf8').match(/"version"\s*:\s*"([^"]+)"/) || [])[1] || '?';
  } else {
    baseJs = fs.readFileSync(basePack || path.join(HOME, 'baseline', 'index.js'), 'utf8');
    baseVer = JSON.parse(fs.readFileSync(path.join(path.dirname(basePack || path.join(HOME, 'baseline', 'index.js')), 'plugin.json'), 'utf8')).version;
  }
  const base = parseBundle(baseJs);
  const baseBySha = {};
  base.items.forEach(it => { baseBySha[sha256(norm(it.body))] = it; });
  const baseByName = {};
  base.items.forEach(it => { baseByName[shortName(it.label)] = it; });

  const { files, label, tmpDirs = [] } = expandTarget(opt.target, opt);
  if (!files.length) throw new Error('这个包里没有 .js');

  const cands = files.map(f => {
    const h = headOf(fs.readFileSync(f, 'utf8'));
    return Object.assign({ file: f, base: path.basename(f) }, h);
  });

  // ---- 分类：相同 / 更新 / 新增 / 下线 ----
  const seenSha = {};
  cands.forEach(c => {
    if (baseBySha[c.sha]) { c.state = 'same'; c.match = baseBySha[c.sha].label; }
    seenSha[sha256(norm(c.body))] = 1;
  });
  const baseMatched = new Set(cands.filter(c => c.state === 'same').map(c => c.match));
  cands.filter(c => !c.state).forEach(c => {
    const sn = shortName(c.name);
    let hit = baseByName[sn];
    // 换名不换血：椰子 春·清明 → 拾光 春·谷雨
    if (!hit) {
      for (const [oldN, newN] of Object.entries(ALIAS)) if (shortName(c.name).indexOf(newN) >= 0) hit = baseByName[oldN];
      for (const [oldN, newN] of Object.entries(ALIAS)) if (sn === shortName(oldN)) hit = baseByName[oldN];
    }
    if (hit) { c.state = hit ? 'update' : 'new'; c.match = hit.label; c.prevVersion = (headOf(hit.body).version || ''); }
    else c.state = 'new';
  });
  const gone = base.items.filter(it => !baseMatched.has(it.label));

  // ---- 真网络探针 ----
  const cache = loadCache();
  const plats = ['qq', 'wy', 'kw'];
  const benchTargets = cands.filter(c => c.state === 'new' || c.state === 'update' || opt.all);
  const results = {};
  if (!opt.noBench) {
    // 内置那七档先测一遍：今天的「快」是什么水平，得有同一时刻的参照
    for (const it of base.items) {
      const tag = 'base:' + it.label;
      process.stderr.write('· 测内置 ' + it.label + ' … ');
      results[tag] = bench(writeTemp(it.body, 'base-' + it.id), sha256(norm(it.body)), plats, cache);
      process.stderr.write(done(results[tag]) + '\n');
    }
    for (const c of benchTargets) {
      const tag = 'cand:' + (c.name || c.base);
      process.stderr.write('· 测候选 ' + (c.name || c.base) + ' … ');
      results[tag] = bench(c.file, c.sha, plats, cache);
      process.stderr.write(done(results[tag]) + '\n');
    }
    saveCache(cache);
  }

  // ---- 结论 ----
  const verdicts = [];
  if (!opt.noBench) for (const c of cands) {
    if (!(c.state === 'new' || c.state === 'update')) continue;
    const mine = results['cand:' + (c.name || c.base)];
    if (!mine || mine.error) { verdicts.push({ cand: c, verdict: '测不了', why: (mine && mine.error) || '没测' }); continue; }
    const wins = [], loses = [], cells = [];
    for (const p of plats) {
      let bestBase = null;
      for (const it of base.items) {
        const b = results['base:' + it.label];
        if (!b || !b.rows) continue;
        for (const row of b.rows.filter(r => r.plat === p)) {
          if (!bestBase || rank(row) > rank(bestBase) || (rank(row) === rank(bestBase) && row.ms < bestBase.ms)) bestBase = row;
        }
      }
      const mineRows = (mine.rows || []).filter(r => r.plat === p);
      const hi = mineRows.find(r => r.type === 'flac') || mineRows[0] || {};
      const tag = { qq: 'QQ', wy: '网易', kw: '酷我' }[p] || p;
      if (!hi.ok) cells.push(tag + ' ×');
      else cells.push(tag + ' ' + (hi.kind || '') + ' ' + hi.ms + 'ms');
      if (rank(hi) > rank(bestBase)) wins.push(tag + ' 档位更高（' + (hi.kind || '') + ' ' + hi.ms + 'ms，现在最快也就 ' + (bestBase ? bestBase.kind + ' ' + bestBase.ms + 'ms' : '没有') + '）');
      else if (rank(hi) === rank(bestBase) && bestBase && hi.ok && hi.ms < bestBase.ms * 0.75) wins.push(tag + ' 快 ' + Math.round((1 - hi.ms / bestBase.ms) * 100) + '%（' + hi.ms + 'ms vs ' + bestBase.ms + 'ms）');
      else if (rank(hi) < rank(bestBase) && rank(hi) < 0) loses.push(tag + ' 失败（现有 ' + (bestBase ? bestBase.kind + ' ' + bestBase.ms + 'ms' : '—') + '）');
      else if (hi.ok && bestBase) cells[cells.length - 1] += ' / 现有最快 ' + bestBase.ms + 'ms';
    }
    const verdict = wins.length ? '值得内置' : (loses.length === plats.length ? '不值得' : '用处不大');
    verdicts.push({ cand: c, verdict, why: (wins.concat(loses).join('；') || ('持平：' + cells.join(' · '))), cells, wins, loses });
  }

  // ---- 输出 ----
  const lines = [];
  const P = (s) => { lines.push(s); };
  P('# 音源体检 · ' + label);
  P('');
  P('- 体检时间：' + new Date().toLocaleString('zh-CN'));
  P('- 对照基准：线上发布版 **' + baseVer + '**（' + base.items.map(x => x.label).join(' / ') + '）');
  // 顺便报一句源码状态：体检永远比的是「已发布那一版」，源码如果已经跑到前面去了要说清楚
  try {
    const srcVer = JSON.parse(fs.readFileSync(path.join(HOME, 'src', 'applemusic', 'plugin.json'), 'utf8')).version;
    P('- 仓库源码：' + srcVer + (srcVer === baseVer ? '（与线上一致）' : '（比线上新，说明有一版还没打包／没推）'));
  } catch { /* 没有 src 就跳过 */ }
  P('- 包里脚本：' + cands.length + ' 个');
  P('');
  P('## 一、跟内置比');
  P('');
  P('| 包里的脚本 | 版本 | 状态 | 对应内置 | 结论 |');
  P('|---|---|---|---|---|');
  const stName = { same: '一模一样', update: '有更新/换代', new: '新面孔' };
  cands.sort((a, b) => (a.state === 'same') - (b.state === 'same')).forEach(c => {
    const v = verdicts.find(x => x.cand === c);
    P('| ' + (c.name || c.base) + ' | ' + (c.version || '-') + ' | ' + stName[c.state] + ' | ' + (c.match || '—') + ' | ' + (v ? v.verdict + '：' + v.why : (c.state === 'same' ? '不用动' : '')) + ' |');
  });
  if (gone.length) {
    P('');
    P('**内置里有、这个包里没有的**：' + gone.map(x => x.label).join('、') + '（可能要留意上游是不是停更/改名）');
  }
  if (!opt.noBench) {
    P('');
    P('## 二、真网络实测（晴天 / 周杰伦，同一时刻跑）');
    P('');
    P('| 脚本 | QQ 无损 | QQ 320k | 网易 无损 | 网易 320k | 酷我 无损 | 酷我 320k |');
    P('|---|---|---|---|---|---|---|');
    const rowOf = (tag) => {
      const d = results[tag];
      const cell = (p, t) => {
        const r = ((d && d.rows) || []).find(x => x.plat === p && x.type === t);
        if (!r) return '—';
        if (!r.ok) return '×' + (r.why || '');
        return (r.kind || '') + ' ' + r.ms + 'ms';
      };
      return ['qq/flac', 'qq/320k', 'wy/flac', 'wy/320k', 'kw/flac', 'kw/320k'].map(s => cell(s.split('/')[0], s.split('/')[1]));
    };
    const order = Object.keys(results).sort((a, b) => (a.startsWith('base:') ? -1 : 0) - (b.startsWith('base:') ? -1 : 0));
    order.forEach(tag => {
      const name = tag.replace(/^(base|cand):/, '');
      P('| ' + (tag.startsWith('base:') ? '内置·' : '候选·') + name + (results[tag] && results[tag].cached ? '（缓存）' : '') + ' | ' + rowOf(tag).join(' | ') + ' |');
    });
  }
  P('');
  P('## 三、建议');
  P('');
  // 内置的七档在这台机器上一条都拿不到 → 说明是网络环境问题（CI 机房常见），不是音源退化，
  // 这时候任何「谁更快」的结论都不可信，直接说测不了，别开 issue 乱建议。
  let baseOk = true;
  if (!opt.noBench) {
    baseOk = Object.keys(results).some(tag => tag.startsWith('base:')
      && ((results[tag] || {}).rows || []).some(r => r && r.ok));
    if (!baseOk) {
      P('- **这台机器测不了**：内置的七档在这台机器上一条播放地址都拿不到（QQ/网易/酷我全失败），说明是网络出口被挡，不是音源变差了。这次不给建议，报告只留档。');
    }
  }
  const good = baseOk ? verdicts.filter(v => v.verdict === '值得内置') : [];
  if (good.length) good.forEach(v => P('- **换/加：' + (v.cand.name || v.cand.base) + '** —— ' + v.why + (v.cand.match ? '（替掉内置的' + v.cand.match + '）' : '')));
  else if (opt.noBench) {
    const fresh = cands.filter(c => c.state === 'new' || c.state === 'update');
    P(fresh.length
      ? '- 这次带了 --no-bench，' + fresh.length + ' 个新面孔/有更新的没实测；想去掉猜的部分就再跑一遍（不带这个参数）。'
      : '- 包里的脚本跟内置的一模一样，没什么可动的。');
  } else P('- 这次没有值得动内置的：' + (verdicts.length ? verdicts.map(v => (v.cand.name || v.cand.base) + ' ' + v.verdict).join('；') : '包里没有任何新脚本'));
  P('');
  P('> 结论只是「值不值得动」，真要发版还得走一遍：改 index.js 的 LX_BUNDLE → 升版本 → 跑用例 → 打包 → 直链验收 → 你说「推」。');

  const report = lines.join('\n');
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 10);
  const md = path.join(OUT_DIR, '音源体检-' + stamp + '.md');
  fs.writeFileSync(md, report);
  fs.writeFileSync(path.join(OUT_DIR, '音源体检-' + stamp + '.json'), JSON.stringify({ at: new Date().toISOString(), base: baseVer, cands: cands.map(c => ({ name: c.name, version: c.version, state: c.state, match: c.match, file: c.base })), verdicts: verdicts.map(v => ({ name: v.cand.name, verdict: v.verdict, why: v.why })), results }, null, 1));
  tmpDirs.forEach(d => { try { execFileSync('rm', ['-rf', d]); } catch { } });
  console.log(report);
  const goodNames = good.map(v => (v.cand.name || v.cand.base));
  console.log('\n（报告已存：' + md + '）');
  console.log('VERDICT: ' + (!baseOk ? '测不了' : (goodNames.length ? '值得内置 ' + goodNames.join('、') : '无')));
}

function done(d) {
  if (!d || d.error) return '×' + ((d && d.error) || '');
  const ok = (d.rows || []).filter(r => r.ok).length;
  return ok + '/' + (d.rows || []).length + ' 通';
}
const tmpFiles = [];
function writeTemp(body, name) {
  const d = path.join(os.tmpdir(), 'amwatch-src');
  fs.mkdirSync(d, { recursive: true });
  const f = path.join(d, name.replace(/[^\w.-]/g, '_') + '.js');
  fs.writeFileSync(f, body);
  tmpFiles.push(f);
  return f;
}

main().catch(e => { console.error('跑挂了：' + (e && e.message || e)); process.exit(1); });
