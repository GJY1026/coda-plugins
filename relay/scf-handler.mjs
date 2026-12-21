// 腾讯云 SCF「Web 函数」入口：把 SCF 的 event 转成 relay 的入参。
// 部署时：函数代码 = relay 目录，执行方法 = scf-handler.main_handler，运行环境 = Node 18+。
import { handler } from './bili-relay.mjs';
import crypto from 'node:crypto';

const PATH = '/__am_audio_7d3f';
const KEY = 'ecc18f95e9845d7748999302am';

function b64urlDecode(s) {
  const t = s.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(t + '='.repeat((4 - (t.length % 4)) % 4), 'base64').toString('utf8');
}

export const main_handler = async (event) => {
  const path = event.path || '/';
  if (path === '/health') return { statusCode: 200, body: 'ok' };
  if (path !== PATH) return { statusCode: 404, body: 'not found' };

  const q = event.queryString || {};
  const { u, e, s } = q;
  const want = u && e && s ? crypto.createHmac('sha256', KEY).update(u + '.' + e).digest('hex').slice(0, 24) : '';
  if (!s || s.length !== want.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(want)) || Number(e) * 1000 < Date.now()) {
    return { statusCode: 403, body: 'bad signature' };
  }

  const headers = event.headers || {};
  const out = await handler({ url: b64urlDecode(u), method: event.httpMethod || 'GET', range: headers.range || headers.Range || null });
  return {
    isBase64Encoded: true,
    statusCode: out.status,
    headers: out.headers,
    body: out.body.toString('base64'),
  };
};
