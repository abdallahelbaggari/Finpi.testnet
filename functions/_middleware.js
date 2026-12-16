// FINPI · founder gate. Runs only for the routes listed in _routes.json.
// The private pages and scripts are served only to a signed-in founder session; tests/ is never served.
// If the session cannot be checked for any reason, access is denied (fail closed).
import { privateKind, session, LOGIN } from './_lib/founder.js';
const H = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' };
const text = (s, t) => new Response(t, { status: s, headers: Object.assign({ 'Content-Type': 'text/plain; charset=utf-8' }, H) });

export async function onRequest(context) {
  const { request, next, env } = context, url = new URL(request.url), kind = privateKind(url.pathname);
  if (!kind) return next();
  if (kind === 'hidden' || kind === 'deny') return text(404, 'Not found');
  let s = null;
  try { s = await session(env, request); } catch (e) { console.error('founder gate unavailable'); return text(503, 'Temporarily unavailable'); }
  if (!s) {
    if (kind === 'page' && (request.method === 'GET' || request.method === 'HEAD')) {
      const n = /simulator/i.test(url.pathname) ? 'simulator' : /transparency/i.test(url.pathname) ? 'transparency' : 'token';
      return new Response(null, { status: 302, headers: Object.assign({ Location: LOGIN + '?next=' + n }, H) });
    }
    return text(401, 'Sign in required');
  }
  const res = await next(), h = new Headers(res.headers);
  for (const k of Object.keys(H)) h.set(k, H[k]);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}
