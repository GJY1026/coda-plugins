// 哔哩哔哩音频中转（单文件，零依赖）
//
// 为什么需要它：B 站 upos 音频地址同时校验 Referer 和 UA，Coda 播放器两样都给不了
// （详见 README）。同一个音频文件，从国内机器带 Referer 拉是 5~9MB/s，
// 经 Cloudflare 只有 200~350KB/s，7MB 的音轨必然撞上宿主 12 秒起播超时。
//
// 用法：
//   node bili-relay.mjs              # 监听 8787，同一 Wi-Fi 的 iPhone 可直接用
//   PORT=9000 node bili-relay.mjs    # 阿里云函数计算自定义运行时 / 任意 VPS
//   import { handler } from './bili-relay.mjs'   // 腾讯云 SCF Web 函数见 scf-handler.mjs
//
// 路由：
//   GET /health                      → 'ok'
//   GET /__am_audio_7d3f?u=&e=&s=    → 音频（支持 Range，签名与插件一致）

import http from 'node:http';
import crypto from 'node:crypto';
import os from 'node:os';

const PATH = '/__am_audio_7d3f';
const KEY = 'ecc18f95e9845d7748999302am';      // 与插件 AM_PROXY_KEY 一致
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const REFERER = 'https://www.bilibili.com/';
const ALLOW_HOST = /(^|\.)(bilivideo\.com|bilivideo\.cn|bilivideo\.net|hdslb\.com|bilibili\.com|akamaized\.net)$/i;

const TRACK_MAX = 48 * 1024 * 1024;   // 单曲缓存上限
const TRACKS_MAX = 10;                // 内存里最多放几首
const CHUNKS = 4;                     // 整轨并行分段数
const cache = new Map();              // url -> { size, buf, ready: Promise|null }

function b64urlDecode(s) {
  const t = s.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(t + '='.repeat((4 - (t.length % 4)) % 4), 'base64').toString('utf8');
}

function verify(query) {
  const { u, e, s } = query;
  if (!u || !e || !s) return null;
  const exp = Number(e);
  if (!Number.isFinite(exp) || exp * 1000 < Date.now()) return null;
  const want = crypto.createHmac('sha256', KEY).update(u + '.' + e).digest('hex').slice(0, 24);
  if (s.length !== want.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(s), Buffer.from(want))) return null;
  let url;
  try { url = b64urlDecode(u); } catch { return null; }
  let parsed;
  try { parsed = new URL(url); } catch { return null; }
  if (!/^https?:$/.test(parsed.protocol) || !ALLOW_HOST.test(parsed.hostname)) return null;
  return url;
}

function biliHeaders(extra = {}) {
  return Object.assign({
    'User-Agent': UA,
    Referer: REFERER,
    Origin: 'https://www.bilibili.com',
    'Accept-Encoding': 'identity',
  }, extra);
}

function lru(url, entry) {
  if (cache.has(url)) cache.delete(url);
  cache.set(url, entry);
  while (cache.size > TRACKS_MAX) cache.delete(cache.keys().next().value);
}

// 整轨分段并行拉取：B 站对单连接限速，4 段并发能把吞吐拉起来。
async function fetchWhole(url) {
  const head = await fetch(url, { headers: biliHeaders({ Range: 'bytes=0-0' }), redirect: 'follow' });
  if (head.status !== 206) throw new Error('probe ' + head.status);
  const total = Number((head.headers.get('content-range') || '').split('/').pop());
  if (!Number.isFinite(total) || total <= 0 || total > TRACK_MAX) throw new Error('size ' + total);
  const size = Math.ceil(total / CHUNKS);
  const parts = await Promise.all(Array.from({ length: CHUNKS }, async (_, i) => {
    const from = i * size;
    const to = Math.min(total - 1, from + size - 1);
    if (from > to) return Buffer.alloc(0);
    const r = await fetch(url, { headers: biliHeaders({ Range: `bytes=${from}-${to}` }), redirect: 'follow' });
    if (r.status !== 206 && r.status !== 200) throw new Error('chunk ' + r.status);
    return Buffer.from(await r.arrayBuffer());
  }));
  return Buffer.concat(parts);
}

function touch(url) {
  let entry = cache.get(url);
  if (!entry) {
    entry = { size: null, buf: null, ready: null };
    lru(url, entry);
  }
  if (!entry.buf && !entry.ready) {
    entry.ready = fetchWhole(url).then((buf) => {
      entry.buf = buf;
      entry.size = buf.length;
      entry.ready = null;
      return buf;
    }).catch((err) => {
      entry.ready = null;
      cache.delete(url);
      throw err;
    });
  }
  return entry;
}

function parseRange(header, size) {
  const m = /bytes=(\d*)-(\d*)/.exec(header || '');
  if (!m) return null;
  let start = m[1] === '' ? size - Number(m[2]) : Number(m[1]);
  let end = m[1] === '' || m[2] === '' ? size - 1 : Number(m[2]);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  start = Math.max(0, start);
  end = Math.min(size - 1, end);
  if (start > end) return null;
  return { start, end };
}

export async function handler({ url, method = 'GET', range = null }) {
  const entry = touch(url);
  // 先让播放器尽快拿到响应：等整轨缓存（国内线路通常 <1s），拿不到就直接透传。
  let buf = entry.buf;
  if (!buf && entry.ready) {
    try { buf = await entry.ready; } catch { /* 缓存失败 → 透传 */ }
  }
  if (!buf) {
    const r = await fetch(url, {
      headers: biliHeaders(range ? { Range: range } : {}),
      redirect: 'follow',
    });
    const body = Buffer.from(await r.arrayBuffer());
    const headers = { 'content-type': r.headers.get('content-type') || 'audio/mp4', 'accept-ranges': 'bytes', 'cache-control': 'public, max-age=3600' };
    const cr = r.headers.get('content-range');
    if (cr) headers['content-range'] = cr;
    return { status: r.status, headers, body };
  }

  const size = buf.length;
  if (method === 'HEAD') {
    return { status: 200, headers: { 'content-length': String(size), 'content-type': 'audio/mp4', 'accept-ranges': 'bytes' }, body: Buffer.alloc(0) };
  }
  const r = parseRange(range, size);
  if (!r) {
    return { status: 200, headers: { 'content-length': String(size), 'content-type': 'audio/mp4', 'accept-ranges': 'bytes', 'cache-control': 'public, max-age=86400' }, body: buf };
  }
  const slice = buf.subarray(r.start, r.end + 1);
  return {
    status: 206,
    headers: {
      'content-length': String(slice.length),
      'content-range': `bytes ${r.start}-${r.end}/${size}`,
      'content-type': 'audio/mp4',
      'accept-ranges': 'bytes',
      'cache-control': 'public, max-age=86400',
    },
    body: slice,
  };
}

export function createServer() {
  return http.createServer(async (req, res) => {
    try {
      const u = new URL(req.url, 'http://relay');
      if (u.pathname === '/health') { res.writeHead(200); return res.end('ok'); }
      if (u.pathname !== PATH) { res.writeHead(404); return res.end('not found'); }
      const target = verify(Object.fromEntries(u.searchParams));
      if (!target) { res.writeHead(403); return res.end('bad signature'); }
      const out = await handler({ url: target, method: req.method, range: req.headers.range });
      res.writeHead(out.status, out.headers);
      res.end(req.method === 'HEAD' ? undefined : out.body);
    } catch (err) {
      res.writeHead(502, { 'content-type': 'text/plain' });
      res.end('relay error: ' + (err && err.message ? err.message : err));
    }
  });
}

const isMain = process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href;
if (isMain) {
  const port = Number(process.env.PORT || 8787);
  createServer().listen(port, '0.0.0.0', () => {
    const lan = Object.values(os.networkInterfaces()).flat()
      .filter((n) => n && n.family === 'IPv4' && !n.internal).map((n) => n.address);
    console.log(`relay listening on :${port}`);
    for (const ip of lan) console.log(`  局域网: http://${ip}:${port}${PATH}`);
    console.log(`  本机:   http://127.0.0.1:${port}${PATH}`);
  });
}
