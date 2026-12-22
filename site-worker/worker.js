// GlassReel website (Cloudflare Worker). Serves the same signed screens the apps use. No keys, no videos: those come from glassreel-links after sign-in.
const SRC = 'https://raw.githubusercontent.com/Apexintelai/glassreel-updates/main/glassreel/';
const PUB = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEPJjAe943pzBSfpHzBfcArNLJyNMSb9Lqs7hP5un/GNEOSke47jwC5p9q39Io36J7EFgwMAqD9Qn+2CKE3XL9iw==';
const FILES = { '/manifest.webmanifest': 'application/manifest+json', '/icon-192.png': 'image/png', '/icon-512.png': 'image/png', '/apple-touch-icon.png': 'image/png' };
const SAFE = { 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex, nofollow', 'strict-transport-security': 'max-age=31536000' };
const enc = new TextEncoder(), un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
let page = null, at = 0, busy = null; // last good screens

function rawSig(d) { // DER -> r|s
  let p = 2; const out = new Uint8Array(64);
  for (let i = 0; i < 2; i++) { const n = d[p + 1]; let v = d.slice(p + 2, p + 2 + n); while (v.length > 32) v = v.slice(1); out.set(v, 32 * (i + 1) - v.length); p += 2 + n; }
  return out;
}
async function load() {
  const m = await (await fetch(SRC + 'manifest.json?t=' + Math.floor(Date.now() / 60000))).json();
  if (page && page.v >= m.v) return;
  const key = await crypto.subtle.importKey('spki', un64(PUB), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  if (!await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, rawSig(un64(m.sig)), enc.encode(`${m.v}\n${m.sha256}\n${m.min_app}`))) throw new Error('signature');
  const b = await (await fetch(SRC + 'index.html?v=' + m.v)).arrayBuffer();
  const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('');
  if (h !== m.sha256) throw new Error('not all there yet');
  page = { v: m.v, b };
}
export default {
  async fetch(req, env, ctx) {
    const path = new URL(req.url).pathname;
    if (req.url.startsWith('http:')) return Response.redirect('https:' + req.url.slice(5), 301);
    if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Not allowed', { status: 405, headers: SAFE });
    if (FILES[path]) {
      const r = await fetch(SRC + 'site' + path, { cf: { cacheTtl: 86400, cacheEverything: true } });
      return r.ok ? new Response(r.body, { headers: { ...SAFE, 'content-type': FILES[path], 'cache-control': 'public, max-age=86400' } }) : new Response('Not found', { status: 404, headers: SAFE });
    }
    if (path === '/robots.txt') return new Response('User-agent: *\nDisallow: /\n', { headers: { ...SAFE, 'content-type': 'text/plain' } });
    if (path !== '/' && path !== '/index.html') return new Response('Not found', { status: 404, headers: SAFE });
    if (Date.now() - at > 60000) { at = Date.now(); busy = load().catch(e => { if (!page) at = 0; }).finally(() => { busy = null; }); if (page) ctx.waitUntil(busy); }
    if (!page && busy) await busy;
    if (!page) return new Response('<!doctype html><meta name=viewport content="width=device-width"><meta http-equiv=refresh content=5><body style="background:#07070b;color:#fff;font:18px system-ui;display:grid;place-items:center;height:95vh">GlassReel is starting\u2026', { status: 503, headers: { ...SAFE, 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
    const tag = `"gr-${page.v}"`, h = { ...SAFE, 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', etag: tag };
    if ((req.headers.get('if-none-match') || '').includes(`gr-${page.v}"`)) return new Response(null, { status: 304, headers: h });
    return new Response(req.method === 'HEAD' ? null : page.b, { headers: h });
  }
};
