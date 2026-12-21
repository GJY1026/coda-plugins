// 生成一条带签名的中转地址：node make-url.mjs '<音频直链>' [中转根地址]
import crypto from 'node:crypto';
const KEY = 'ecc18f95e9845d7748999302am';
const target = process.argv[2];
const base = (process.argv[3] || 'http://127.0.0.1:8787').replace(/\/$/, '');
if (!target) { console.error('用法: node make-url.mjs <音频直链> [中转根地址]'); process.exit(1); }
const u = Buffer.from(target).toString('base64url');
const e = String(Math.floor(Date.now() / 1000) + 6 * 3600);
const s = crypto.createHmac('sha256', KEY).update(u + '.' + e).digest('hex').slice(0, 24);
console.log(`${base}/__am_audio_7d3f?u=${u}&e=${e}&s=${s}`);
