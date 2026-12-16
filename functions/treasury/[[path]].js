// FINPI · /treasury/* · founder sign-in, second factor, recovery, sign-out.
//   GET  /treasury/login | setup | recover   → the sign-in page (public)
//   GET  /treasury/status                    → { csrf, fresh, expires } for a signed-in founder
//   POST /treasury/login      {password, code}
//   POST /treasury/reauth     {password, code}            (signed in; opens the short window for sensitive actions)
//   POST /treasury/logout
//   POST /treasury/setup      {setupToken, password}      → provisional second factor + recovery code
//   POST /treasury/recover    {recoveryCode, password}    → same, ends every session
//   POST /treasury/confirm    {ticket, code}              → activates the new password and second factor
// No CORS headers on purpose: only this site's own pages may call these.
import { reply, sameOrigin, isJson, authorize, login, reauth, logout, setupBegin, recoverBegin, confirm } from '../_lib/founder.js';
import { PAGE } from '../_lib/founderpage.js';

const HTML = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" };

export async function onRequest({ request, env, params }) {
  const route = [].concat(params.path || []).join('/').toLowerCase(), m = request.method;
  try {
    if (m === 'GET' && (route === 'login' || route === 'setup' || route === 'recover')) return new Response(PAGE, { status: 200, headers: HTML });
    if (m === 'GET' && route === 'status') {
      const a = await authorize(env, request); if (!a.ok) return reply({ ok: false, error: a.error }, a.status);
      return reply({ ok: true, csrf: a.s.csrf, fresh: a.s.fresh, freshUntil: a.s.freshUntil, expires: a.s.expires, approvalsBlockedUntil: a.s.approvalsBlockedUntil });
    }
    if (m !== 'POST') return reply({ ok: false, error: 'Not found' }, 404);
    if (!sameOrigin(request) || !isJson(request)) return reply({ ok: false, error: 'Blocked' }, 403);
    const raw = await request.text(); if (raw.length > 4096) return reply({ ok: false, error: 'Request too large' }, 413);
    let b = {}; try { b = JSON.parse(raw) || {}; } catch (e) { return reply({ ok: false, error: 'Bad request' }, 400); }
    if (typeof b !== 'object') return reply({ ok: false, error: 'Bad request' }, 400);
    if (route === 'login') return await login(env, request, b);
    if (route === 'setup') return await setupBegin(env, request, b);
    if (route === 'recover') return await recoverBegin(env, request, b);
    if (route === 'confirm') return await confirm(env, request, b);
    if (route === 'logout' || route === 'reauth') {
      const a = await authorize(env, request); if (!a.ok) return reply({ ok: false, error: a.error }, a.status);
      return route === 'logout' ? await logout(env, request, a.s) : await reauth(env, request, b, a.s);
    }
    return reply({ ok: false, error: 'Not found' }, 404);
  } catch (e) {
    console.error('treasury failed closed', e && e.message);
    return reply({ ok: false, error: 'Temporarily unavailable. Nothing was changed.' }, 503);
  }
}
