// FINPI founder access: password + TOTP second factor, server-side sessions, fail-closed limits, append-only audit.
// Design only, not yet proven on the deployed Cloudflare Pages / D1 (see tests/security.test.mjs for what is checked locally).
// Secrets (Cloudflare → Settings → Variables and Secrets): FOUNDER_SETUP_TOKEN (>= 24 chars, used once to enrol),
// FOUNDER_PEPPER (optional, mixed into password hashing; changing it invalidates the stored password).
// Everything here FAILS CLOSED: if the database, the limiter or any check throws, access is denied.
import { DBB } from './transfers.js';

export const CFG = {
  cookie: '__Host-fp_founder',
  idleMs: 15 * 60e3,          // session ends after 15 minutes without use (Proposed)
  absMs: 8 * 3600e3,          // and never lives longer than 8 hours (Proposed)
  freshMs: 5 * 60e3,          // sensitive actions need a password + code entered within the last 5 minutes (Proposed)
  iters: 100000,              // PBKDF2-SHA256; Workers WebCrypto caps iterations at 100000 (Unverified on the live deployment)
  ipMax: 5, ipWindow: 15 * 60e3,        // failed logins per network per 15 minutes
  allMax: 60, allWindow: 3600e3,        // all failed logins per hour (temporary throttle, never a permanent lock)
  recMax: 12, recWindow: 3600e3,        // setup and recovery attempts per network per hour (the token and code carry 120+ bits, so this is not guessable)
  ticketMs: 15 * 60e3,                  // time to confirm a new second factor
  recoverWaitMs: 48 * 3600e3,           // approvals blocked after a recovery (Proposed 24 to 72 hours, unreviewed)
  minPassword: 14,
};
const enc = new TextEncoder();
const hex = (u) => [...u].map((b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (s) => Uint8Array.from(s.match(/../g) || [], (h) => parseInt(h, 16));
const rnd = (n) => crypto.getRandomValues(new Uint8Array(n));
export const sha256 = async (s) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s))));
const b64u = (u) => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const token = (n) => b64u(rnd(n || 32));
export function same(a, b) {                      // constant-time string compare
  a = String(a || ''); b = String(b || '');
  let r = a.length ^ b.length; const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) r |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return r === 0;
}
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function b32enc(u) { let bits = '', o = ''; for (const b of u) bits += b.toString(2).padStart(8, '0'); for (let i = 0; i < bits.length; i += 5) o += B32[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)]; return o; }
export function b32dec(s) { let bits = ''; for (const c of String(s).toUpperCase().replace(/[^A-Z2-7]/g, '')) bits += B32.indexOf(c).toString(2).padStart(5, '0'); const o = []; for (let i = 0; i + 8 <= bits.length; i += 8) o.push(parseInt(bits.slice(i, i + 8), 2)); return Uint8Array.from(o); }

/* ── password and recovery-code hashing ── */
async function pbkdf2(env, secret, salt, iters) {
  const key = await crypto.subtle.importKey('raw', enc.encode(String(env.FOUNDER_PEPPER || '') + secret), 'PBKDF2', false, ['deriveBits']);
  return hex(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iters }, key, 256)));
}
export async function hashSecret(env, secret) { const salt = rnd(16); return { hash: await pbkdf2(env, secret, salt, CFG.iters), salt: hex(salt), iters: CFG.iters }; }
export async function checkSecret(env, secret, rec) { return same(await pbkdf2(env, String(secret || ''), unhex(rec.salt), rec.iters), rec.hash); }

/* ── TOTP (RFC 6238, SHA-1, 6 digits, 30 s) ── */
export async function totpAt(secretB32, step) {
  const key = await crypto.subtle.importKey('raw', b32dec(secretB32), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const msg = new Uint8Array(8); new DataView(msg.buffer).setUint32(4, step >>> 0); new DataView(msg.buffer).setUint32(0, Math.floor(step / 4294967296));
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg)), o = h[19] & 15;
  return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1000000).padStart(6, '0');
}
/* returns the matching time step (so it can be used only once), or 0 */
export async function totpCheck(secretB32, code, after, now) {
  code = String(code || '').replace(/\s/g, ''); if (!/^\d{6}$/.test(code)) return 0;
  const cur = Math.floor((now || Date.now()) / 30000); let hit = 0;
  for (const s of [cur - 1, cur, cur + 1]) { if (same(await totpAt(secretB32, s), code) && s > (after || 0)) hit = Math.max(hit, s); }
  return hit;
}
export const newTotpSecret = () => b32enc(rnd(20));
export const newRecoveryCode = () => { const s = b32enc(rnd(15)); return s.match(/.{1,4}/g).join('-'); };   // 120 bits, six groups of four
export const otpauth = (secret) => 'otpauth://totp/FinPi%20Founder?secret=' + secret + '&issuer=FinPi&algorithm=SHA1&digits=6&period=30';

/* ── storage ── */
export async function ensure(env) {
  const d = DBB(env); if (!d) throw new Error('no database');
  await d.exec('CREATE TABLE IF NOT EXISTS founder (id INTEGER PRIMARY KEY CHECK (id = 1), pw_hash TEXT NOT NULL, pw_salt TEXT NOT NULL, iters INTEGER NOT NULL, totp TEXT NOT NULL, totp_last INTEGER NOT NULL DEFAULT 0, rec_hash TEXT NOT NULL, rec_salt TEXT NOT NULL, rec_iters INTEGER NOT NULL, created INTEGER NOT NULL, recovered_at INTEGER NOT NULL DEFAULT 0)');
  await d.exec('CREATE TABLE IF NOT EXISTS fpending (id INTEGER PRIMARY KEY CHECK (id = 1), kind TEXT NOT NULL, pw_hash TEXT NOT NULL, pw_salt TEXT NOT NULL, iters INTEGER NOT NULL, totp TEXT NOT NULL, rec_hash TEXT NOT NULL, rec_salt TEXT NOT NULL, rec_iters INTEGER NOT NULL, ticket TEXT NOT NULL, expires INTEGER NOT NULL)');
  await d.exec('CREATE TABLE IF NOT EXISTS fsessions (h TEXT PRIMARY KEY, csrf TEXT NOT NULL, created INTEGER NOT NULL, last INTEGER NOT NULL, fresh INTEGER NOT NULL DEFAULT 0)');
  await d.exec('CREATE TABLE IF NOT EXISTS fattempts (k TEXT PRIMARY KEY, n INTEGER NOT NULL, ws INTEGER NOT NULL)');
  await d.exec('CREATE TABLE IF NOT EXISTS faudit (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, ev TEXT NOT NULL, who TEXT, detail TEXT)');
  try { await d.exec('CREATE TRIGGER IF NOT EXISTS faudit_no_update BEFORE UPDATE ON faudit BEGIN SELECT RAISE(ABORT, \'audit is append-only\'); END'); await d.exec('CREATE TRIGGER IF NOT EXISTS faudit_no_delete BEFORE DELETE ON faudit BEGIN SELECT RAISE(ABORT, \'audit is append-only\'); END'); } catch (e) { console.error('audit triggers', e && e.message); }
  return d;
}
export async function audit(d, ev, who, detail) { try { await d.prepare('INSERT INTO faudit (ts, ev, who, detail) VALUES (?, ?, ?, ?)').bind(Date.now(), ev, who || '', String(detail || '').slice(0, 200)).run(); } catch (e) { console.error('audit failed', ev); } }
export async function who(env, request) { return (await sha256('ip|' + String(env.FOUNDER_PEPPER || '') + '|' + (request.headers.get('CF-Connecting-IP') || 'x'))).slice(0, 16); }

/* counts this attempt first (so concurrent attempts are all counted), then says whether it is allowed */
export async function hit(d, k, max, window) {
  const now = Date.now();
  await d.prepare('INSERT INTO fattempts (k, n, ws) VALUES (?, 1, ?) ON CONFLICT(k) DO UPDATE SET n = CASE WHEN ? - ws > ? THEN 1 ELSE n + 1 END, ws = CASE WHEN ? - ws > ? THEN ? ELSE ws END').bind(k, now, now, window, now, window, now).run();
  const r = await d.prepare('SELECT n, ws FROM fattempts WHERE k = ?').bind(k).first();
  if (!r) throw new Error('limiter unavailable');
  return { ok: r.n <= max, n: r.n, retry: Math.max(1, Math.ceil((r.ws + window - now) / 1000)) };
}
export const clear = (d, k) => d.prepare('DELETE FROM fattempts WHERE k = ?').bind(k).run();

/* ── request checks ── */
export const JSONH = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
export const reply = (o, status, extra) => new Response(JSON.stringify(o), { status: status || 200, headers: Object.assign({}, JSONH, extra || {}) });
export function sameOrigin(request) { try { const o = request.headers.get('origin'); return !!o && new URL(o).host === new URL(request.url).host; } catch (e) { return false; } }
export const isJson = (request) => /^application\/json\b/i.test(request.headers.get('content-type') || '');
export function cookieOf(request) { const m = String(request.headers.get('cookie') || '').split(/;\s*/).find((c) => c.startsWith(CFG.cookie + '=')); return m ? m.slice(CFG.cookie.length + 1) : ''; }
export const setCookie = (v, maxAge) => CFG.cookie + '=' + v + '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=' + maxAge;

/* the signed-in session, or null. Throws if the database cannot be checked (the caller must deny). */
export async function session(env, request) {
  const c = cookieOf(request); if (!/^[A-Za-z0-9_-]{40,50}$/.test(c)) return null;
  const d = await ensure(env), h = await sha256('s|' + c), r = await d.prepare('SELECT h, csrf, created, last, fresh FROM fsessions WHERE h = ?').bind(h).first(), now = Date.now();
  if (!r) return null;
  if (now - r.last > CFG.idleMs || now - r.created > CFG.absMs) { await d.prepare('DELETE FROM fsessions WHERE h = ?').bind(h).run(); return null; }
  if (now - r.last > 30000) await d.prepare('UPDATE fsessions SET last = ? WHERE h = ?').bind(now, h).run();
  const f = await d.prepare('SELECT recovered_at FROM founder WHERE id = 1').first();
  return { h, csrf: r.csrf, fresh: r.fresh > now, freshUntil: r.fresh, expires: Math.min(now + CFG.idleMs, r.created + CFG.absMs), approvalsBlockedUntil: f && f.recovered_at ? f.recovered_at + CFG.recoverWaitMs : 0 };
}
/* signed in AND (for a change) a matching CSRF token and same-origin request */
export async function authorize(env, request, opts) {
  const s = await session(env, request); if (!s) return { ok: false, status: 401, error: 'Sign in required' };
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    if (!sameOrigin(request)) return { ok: false, status: 403, error: 'Blocked' };
    if (!same(request.headers.get('x-fp-csrf'), s.csrf)) return { ok: false, status: 403, error: 'Blocked' };
  }
  if (opts && opts.fresh && !s.fresh) return { ok: false, status: 401, reauth: true, error: 'Confirm your password and code again' };
  return { ok: true, s };
}
async function open(env, request, d) {
  const id = token(32), h = await sha256('s|' + id), now = Date.now(), csrf = token(24);
  await d.prepare('INSERT INTO fsessions (h, csrf, created, last, fresh) VALUES (?, ?, ?, ?, ?)').bind(h, csrf, now, now, now + CFG.freshMs).run();
  return { id, csrf };
}
export const revokeAll = (d) => d.prepare('DELETE FROM fsessions').run();

/* ── actions ── */
const BAD = 'Sign-in failed. Check your password and code.';
export async function login(env, request, b) {
  const d = await ensure(env), w = await who(env, request);
  const ip = await hit(d, 'ip:' + w, CFG.ipMax, CFG.ipWindow), all = await hit(d, 'all', CFG.allMax, CFG.allWindow);
  if (!ip.ok || !all.ok) { await audit(d, 'login_throttled', w, ''); return reply({ ok: false, error: 'Too many attempts. Try again later.', retry: Math.max(ip.ok ? 0 : ip.retry, all.ok ? 0 : all.retry) }, 429); }
  const f = await d.prepare('SELECT * FROM founder WHERE id = 1').first();
  const rec = f ? { hash: f.pw_hash, salt: f.pw_salt, iters: f.iters } : { hash: '0'.repeat(64), salt: '00'.repeat(16), iters: CFG.iters };   // same work whether or not an account exists
  const pwOk = await checkSecret(env, b.password, rec);
  const step = f ? await totpCheck(f.totp, b.code, f.totp_last) : 0;
  if (!f || !pwOk || !step) { await audit(d, 'login_failed', w, ''); return reply({ ok: false, error: BAD }, 401); }
  const used = await d.prepare('UPDATE founder SET totp_last = ? WHERE id = 1 AND totp_last < ?').bind(step, step).run();
  if (!used.meta || !used.meta.changes) { await audit(d, 'login_replay', w, ''); return reply({ ok: false, error: BAD }, 401); }
  const s = await open(env, request, d); await clear(d, 'ip:' + w); await audit(d, 'login_ok', w, '');
  return reply({ ok: true, csrf: s.csrf }, 200, { 'Set-Cookie': setCookie(s.id, Math.floor(CFG.absMs / 1000)) });
}
export async function reauth(env, request, b, s) {
  const d = await ensure(env), w = await who(env, request), ip = await hit(d, 'ip:' + w, CFG.ipMax, CFG.ipWindow);
  if (!ip.ok) return reply({ ok: false, error: 'Too many attempts. Try again later.', retry: ip.retry }, 429);
  const f = await d.prepare('SELECT * FROM founder WHERE id = 1').first();
  const ok = f && (await checkSecret(env, b.password, { hash: f.pw_hash, salt: f.pw_salt, iters: f.iters }));
  const step = f ? await totpCheck(f.totp, b.code, f.totp_last) : 0;
  const used = ok && step ? await d.prepare('UPDATE founder SET totp_last = ? WHERE id = 1 AND totp_last < ?').bind(step, step).run() : null;
  if (!used || !used.meta || !used.meta.changes) { await audit(d, 'reauth_failed', w, ''); return reply({ ok: false, error: BAD }, 401); }
  await d.prepare('UPDATE fsessions SET fresh = ? WHERE h = ?').bind(Date.now() + CFG.freshMs, s.h).run(); await clear(d, 'ip:' + w); await audit(d, 'reauth_ok', w, '');
  return reply({ ok: true });
}
export async function logout(env, request, s) { const d = await ensure(env); await d.prepare('DELETE FROM fsessions WHERE h = ?').bind(s.h).run(); await audit(d, 'logout', await who(env, request), ''); return reply({ ok: true }, 200, { 'Set-Cookie': setCookie('', 0) }); }

/* first enrolment (needs the one-time setup token) or recovery (needs the offline recovery code):
   both prepare a NEW password, second factor and recovery code, kept pending until the new code is confirmed */
async function stage(env, d, kind, password) {
  const pw = await hashSecret(env, password), totp = newTotpSecret(), code = newRecoveryCode(), rc = await hashSecret(env, code), ticket = token(24);
  await d.prepare('INSERT OR REPLACE INTO fpending (id, kind, pw_hash, pw_salt, iters, totp, rec_hash, rec_salt, rec_iters, ticket, expires) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(kind, pw.hash, pw.salt, pw.iters, totp, rc.hash, rc.salt, rc.iters, await sha256('t|' + ticket), Date.now() + CFG.ticketMs).run();
  return { ticket, totp, otpauth: otpauth(totp), recovery: code, minutes: CFG.ticketMs / 60000 };
}
const weak = (p) => typeof p !== 'string' || p.length < CFG.minPassword || p.length > 200;
export async function setupBegin(env, request, b) {
  const d = await ensure(env), w = await who(env, request), r = await hit(d, 'rec:' + w, CFG.recMax, CFG.recWindow);
  if (!r.ok) return reply({ ok: false, error: 'Too many attempts. Try again later.', retry: r.retry }, 429);
  const want = String(env.FOUNDER_SETUP_TOKEN || '').trim();   // spaces or a line break at either end (common when pasting on a phone) are ignored
  if (want.length < 24) return reply({ ok: false, error: 'Setup is not switched on' }, 403);
  if (await d.prepare('SELECT 1 AS x FROM founder WHERE id = 1').first()) return reply({ ok: false, error: 'Setup is already complete' }, 403);
  if (!same(String(b.setupToken || '').trim(), want)) { await audit(d, 'setup_refused', w, ''); return reply({ ok: false, error: 'Setup token is not correct' }, 403); }
  if (weak(b.password)) return reply({ ok: false, error: 'Use a password of at least ' + CFG.minPassword + ' characters' }, 400);
  await audit(d, 'setup_begin', w, ''); return reply(Object.assign({ ok: true }, await stage(env, d, 'setup', b.password)));
}
export async function recoverBegin(env, request, b) {
  const d = await ensure(env), w = await who(env, request), r = await hit(d, 'rec:' + w, CFG.recMax, CFG.recWindow);
  if (!r.ok) return reply({ ok: false, error: 'Too many attempts. Try again later.', retry: r.retry }, 429);
  const f = await d.prepare('SELECT * FROM founder WHERE id = 1').first();
  const ok = f && (await checkSecret(env, String(b.recoveryCode || '').toUpperCase().replace(/\s/g, ''), { hash: f.rec_hash, salt: f.rec_salt, iters: f.rec_iters }));
  if (!f) await checkSecret(env, 'x', { hash: '0'.repeat(64), salt: '00'.repeat(16), iters: CFG.iters });
  if (!ok) { await audit(d, 'recover_refused', w, ''); return reply({ ok: false, error: 'Recovery code is not correct' }, 401); }
  if (weak(b.password)) return reply({ ok: false, error: 'Use a password of at least ' + CFG.minPassword + ' characters' }, 400);
  await revokeAll(d); await audit(d, 'recover_begin', w, 'all sessions ended');
  return reply(Object.assign({ ok: true }, await stage(env, d, 'recover', b.password)));
}
export async function confirm(env, request, b) {
  const d = await ensure(env), w = await who(env, request), r = await hit(d, 'rec:' + w, CFG.recMax * 3, CFG.recWindow);
  if (!r.ok) return reply({ ok: false, error: 'Too many attempts. Try again later.', retry: r.retry }, 429);
  const p = await d.prepare('SELECT * FROM fpending WHERE id = 1').first();
  if (!p || p.expires < Date.now() || !same(await sha256('t|' + String(b.ticket || '')), p.ticket)) return reply({ ok: false, error: 'This step has expired. Start again.' }, 400);
  const step = await totpCheck(p.totp, b.code, 0);
  if (!step) return reply({ ok: false, error: 'The code is not correct' }, 400);
  const now = Date.now();
  await d.batch([
    d.prepare('DELETE FROM founder WHERE id = 1'),
    d.prepare('INSERT INTO founder (id, pw_hash, pw_salt, iters, totp, totp_last, rec_hash, rec_salt, rec_iters, created, recovered_at) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(p.pw_hash, p.pw_salt, p.iters, p.totp, step, p.rec_hash, p.rec_salt, p.rec_iters, now, p.kind === 'recover' ? now : 0),
    d.prepare('DELETE FROM fpending WHERE id = 1'), d.prepare('DELETE FROM fsessions'),
  ]);
  await audit(d, p.kind === 'recover' ? 'recover_done' : 'setup_done', w, ''); await clear(d, 'rec:' + w);
  return reply({ ok: true, kind: p.kind, approvalsBlockedHours: p.kind === 'recover' ? CFG.recoverWaitMs / 3600e3 : 0 });
}

/* ── which paths are founder-only ── */
export function privateKind(pathname) {
  let p; try { p = decodeURIComponent(pathname); } catch (e) { return 'deny'; }
  p = p.replace(/\/{2,}/g, '/').toLowerCase().replace(/\/+$/, '') || '/';
  if (/^\/tests(\/|$)/.test(p)) return 'hidden';                               // never served from the deployed site
  if (/^\/(token|simulator|transparency)(\.html)?$/.test(p) || /^\/(token|simulator|transparency)\/index(\.html)?$/.test(p)) return 'page';
  if (/^\/release-(model|policy)(\.js)?$/.test(p)) return 'script';
  return '';
}
export const LOGIN = '/treasury/login';
