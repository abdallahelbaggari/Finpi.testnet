// Founder access tests: file gate, sign-in, second factor, sessions, recovery, fail-closed, check-setup, upload ceilings.
// Simulated D1 (node:sqlite). Cloudflare Pages routing and real D1 behaviour are NOT proven here; they must be checked on the deployment.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import * as F from '../functions/_lib/founder.js';
import * as MW from '../functions/_middleware.js';
import * as TR from '../functions/treasury/[[path]].js';
import * as TF from '../functions/transfer.js';
import * as FL from '../functions/file.js';
let pass = 0, fail = 0; const ok = (n, c, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' · ' + x : '')); };
const ORIGIN = 'https://finpi-testnet.pages.dev';
let broken = false, skew = 0; const realNow = Date.now; Date.now = () => realNow() + skew;
function D1() { const s = new DatabaseSync(':memory:'); const chk = () => { if (broken) throw new Error('database down'); };
  const mk = (q) => { let a = []; return { bind(...x) { a = x; return this; }, async run() { chk(); const r = s.prepare(q).run(...a); return { meta: { changes: r.changes } }; }, async first() { chk(); return s.prepare(q).get(...a) || null; }, async all() { chk(); return { results: s.prepare(q).all(...a) }; }, _run() { return s.prepare(q).run(...a); } }; };
  return { raw: s, exec: async (q) => { chk(); s.exec(q); }, prepare: mk, async batch(sts) { chk(); s.exec('BEGIN'); try { for (const t of sts) t._run(); s.exec('COMMIT'); } catch (e) { s.exec('ROLLBACK'); throw e; } } }; }
const db = D1(), env = { FP_DB: db, FOUNDER_SETUP_TOKEN: 'setup-token-for-tests-0123456789', FOUNDER_PEPPER: 'pepper' };
const req = (path, o) => { o = o || {}; const h = { 'content-type': 'application/json' }; if (o.origin !== false) h.origin = o.origin || ORIGIN; if (o.cookie) h.cookie = o.cookie; if (o.csrf) h['x-fp-csrf'] = o.csrf; if (o.ip) h['cf-connecting-ip'] = o.ip;
  return new Request(ORIGIN + path, { method: o.method || (o.body ? 'POST' : 'GET'), headers: h, body: o.body ? JSON.stringify(o.body) : undefined }); };
const tr = async (route, o) => { const r = await TR.onRequest({ request: req('/treasury/' + route, o), env, params: { path: route.split('/') } }); let j = null; try { j = await r.clone().json(); } catch (e) {} return { r, j, s: r.status }; };
const gate = (path, cookie, e) => MW.onRequest({ request: req(path, { cookie, method: 'GET' }), env: e || env, next: async () => new Response('PRIVATE-CONTENT', { status: 200, headers: { 'Cache-Control': 'public, max-age=3600' } }) });
const ck = (r) => { const m = /__Host-fp_founder=([^;]*)/.exec(r.headers.get('set-cookie') || ''); return m ? m[1] : ''; };

// 1 · building blocks
ok('TOTP matches the RFC 6238 test vectors', (await F.totpAt('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 1)) === '287082' && (await F.totpAt('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 37037036)) === '081804');
ok('base32 round trip', F.b32enc(F.b32dec('GEZDGNBVGY3TQOJQ')) === 'GEZDGNBVGY3TQOJQ');
ok('constant-time compare', F.same('abc', 'abc') && !F.same('abc', 'abd') && !F.same('abc', 'abcd') && !F.same('', 'x'));

// 2 · which paths are private
const K = (p) => F.privateKind(p);
ok('private pages and scripts are recognised in every spelling', ['/token.html', '/token', '/token/', '/Token.HTML', '/simulator.html', '/simulator', '//token.html', '/token/index.html', '/%74oken.html', '/simulator/index.html', '/transparency.html', '/transparency', '/Transparency/', '/transparency/index.html'].every((p) => K(p) === 'page'), ['/token.html', '/token', '/token/', '/Token.HTML', '/%74oken.html'].map(K).join());
ok('release scripts are private', ['/release-model.js', '/release-policy.js', '/Release-Policy.js', '/release-model'].every((p) => K(p) === 'script'));
ok('tests are hidden entirely', ['/tests', '/tests/', '/tests/release.test.mjs', '/TESTS/x', '/%74ests/x'].every((p) => K(p) === 'hidden'));
ok('undecodable private-looking paths are denied', K('/token%E0%A4%A') === 'deny');
ok('public paths are not private', ['/', '/index.html', '/market.html', '/liquidity.html', '/trade.html', '/finpi.js', '/transfer', '/pi-price', '/validation-key.txt', '/tokens-info.html', '/releases.html', '/simulator-info.html'].every((p) => K(p) === ''), ['/tokens-info.html', '/releases.html'].map(K).join());

// 3 · before any account exists: everything private is closed
{ const a = await gate('/token.html'); ok('no account yet: private page redirects to sign-in', a.status === 302 && /\/treasury\/login\?next=token$/.test(a.headers.get('location')));
  const b = await gate('/release-policy.js'); ok('no account yet: private script is 401', b.status === 401);
  const c = await gate('/tests/release.test.mjs', 'x'); ok('tests are 404 even with a cookie', c.status === 404);
  const d = await gate('/simulator.html'); ok('simulator redirects with next=simulator', d.status === 302 && /next=simulator/.test(d.headers.get('location')));
  const g = await gate('/transparency.html'); ok('transparency redirects to sign-in with next=transparency', g.status === 302 && /next=transparency$/.test(g.headers.get('location')));
  const e = await gate('/token.html', '__Host-fp_founder=' + 'x'.repeat(43)); ok('a made-up cookie is refused', e.status === 302); }

// 4 · enrolment
const PW = 'correct horse battery staple 42';
{ ok('setup page is public', (await tr('login')).s === 200 && /Founder sign-in/.test(await (await tr('login')).r.text()));
  ok('setup without the token is refused', (await tr('setup', { body: { setupToken: 'wrong', password: PW } })).s === 403);
  ok('setup is off when no setup token is configured', (await TR.onRequest({ request: req('/treasury/setup', { body: { setupToken: 'x'.repeat(24), password: PW } }), env: { FP_DB: db }, params: { path: ['setup'] } })).status === 403);
  const weakp = await tr('setup', { body: { setupToken: env.FOUNDER_SETUP_TOKEN, password: 'short' } }); ok('a short password is refused', weakp.s === 400);
  ok('setup needs same-origin JSON', (await tr('setup', { body: { setupToken: env.FOUNDER_SETUP_TOKEN, password: PW }, origin: 'https://evil.example' })).s === 403 && (await tr('setup', { body: { setupToken: env.FOUNDER_SETUP_TOKEN, password: PW }, origin: false })).s === 403);
}
let s1 = await tr('setup', { body: { setupToken: env.FOUNDER_SETUP_TOKEN, password: PW }, ip: '10.0.0.9' });
ok('setup returns a provisional second factor, a recovery code and a ticket', s1.s === 200 && s1.j.totp && /^[A-Z2-7]{4}(-[A-Z2-7]{4}){5}$/.test(s1.j.recovery) && s1.j.ticket && /^otpauth:\/\/totp\//.test(s1.j.otpauth));
ok('login is blocked until the second factor is confirmed', (await tr('login', { body: { password: PW, code: await F.totpAt(s1.j.totp, Math.floor(Date.now() / 30000)) }, ip: '10.0.0.8' })).s === 401);
ok('confirming with a wrong code fails', (await tr('confirm', { body: { ticket: s1.j.ticket, code: '000000' }, ip: '10.0.0.9' })).s === 400);
ok('confirming with a wrong ticket fails', (await tr('confirm', { body: { ticket: 'nope', code: await F.totpAt(s1.j.totp, Math.floor(Date.now() / 30000)) }, ip: '10.0.0.9' })).s === 400);
const conf = await tr('confirm', { body: { ticket: s1.j.ticket, code: await F.totpAt(s1.j.totp, Math.floor(Date.now() / 30000)) }, ip: '10.0.0.9' });
ok('confirming with the right code activates the account', conf.s === 200 && conf.j.ok);
ok('setup cannot be run again once an account exists', (await tr('setup', { body: { setupToken: env.FOUNDER_SETUP_TOKEN, password: 'another long password 99' }, ip: '10.0.0.7' })).s === 403);
const row = db.raw.prepare('SELECT * FROM founder WHERE id = 1').get();
ok('only hashes are stored, never the password, TOTP secret in the clear is the only recoverable secret', row.pw_hash.length === 64 && row.rec_hash.length === 64 && !JSON.stringify(row).includes(PW) && !JSON.stringify(row).includes(s1.j.recovery));

// 4b · a pasted token with stray spaces or a line break still works (separate empty database)
{ const db2 = D1(), env2 = { FP_DB: db2, FOUNDER_SETUP_TOKEN: 'padded-token-for-tests-0123456789\n' };
  const r = await TR.onRequest({ request: req('/treasury/setup', { body: { setupToken: '  padded-token-for-tests-0123456789 \n', password: PW }, ip: '10.10.1.1' }), env: env2, params: { path: ['setup'] } });
  ok('stray spaces or a line break around the setup token are ignored', r.status === 200);
  const w = await TR.onRequest({ request: req('/treasury/setup', { body: { setupToken: 'padded-token-for-tests-012345678X', password: PW }, ip: '10.10.1.2' }), env: { FP_DB: D1(), FOUNDER_SETUP_TOKEN: 'padded-token-for-tests-0123456789' }, params: { path: ['setup'] } });
  ok('a token that differs inside is still refused', w.status === 403); }

// 5 · sign-in
const secret = s1.j.totp; const step = () => Math.floor(Date.now() / 30000);
skew += 31000;   // a fresh time step, because the confirm code is already used
const bad1 = await tr('login', { body: { password: 'wrong password here 123', code: await F.totpAt(secret, step()) }, ip: '10.1.1.1' });
const bad2 = await tr('login', { body: { password: PW, code: '123456' }, ip: '10.1.1.1' });
ok('wrong password and wrong code are both refused with the same message', bad1.s === 401 && bad2.s === 401 && bad1.j.error === bad2.j.error);
const unknown = await F.totpAt(secret, step());
const L = await tr('login', { body: { password: PW, code: unknown }, ip: '10.1.1.2' });
ok('correct password and code signs in', L.s === 200 && L.j.ok && L.j.csrf);
const cookie = '__Host-fp_founder=' + ck(L.r), setc = L.r.headers.get('set-cookie');
ok('the cookie is Secure, HttpOnly, SameSite=Strict, host-only (no Domain)', /Secure/.test(setc) && /HttpOnly/.test(setc) && /SameSite=Strict/.test(setc) && /Path=\//.test(setc) && !/Domain=/i.test(setc));
ok('only a hash of the session id is stored', db.raw.prepare('SELECT h FROM fsessions').all().every((r) => r.h !== ck(L.r) && r.h.length === 64));
ok('the same code cannot be used twice (replay)', (await tr('login', { body: { password: PW, code: unknown }, ip: '10.1.1.3' })).s === 401);

// 5b · setup and recovery allow 12 attempts an hour from one network, then pause
{ const ip = '10.9.9.9'; let last = 0; for (let i = 0; i < 12; i++) last = (await tr('setup', { body: { setupToken: 'wrong-' + i, password: PW }, ip })).s;
  ok('twelve setup attempts are answered normally (setup is closed now, so 403)', last === 403);
  const thirteenth = await tr('setup', { body: { setupToken: 'wrong-13', password: PW }, ip }); ok('the thirteenth attempt in the hour is paused', thirteenth.s === 429);
  ok('another network is not affected', (await tr('setup', { body: { setupToken: 'wrong', password: PW }, ip: '10.9.9.10' })).s === 403); }

// 6 · the gate with a session
{ const a = await gate('/token.html', cookie); ok('signed in: page is served', a.status === 200 && (await a.text()) === 'PRIVATE-CONTENT');
  ok('served private files are no-store and noindex', /no-store/.test(a.headers.get('cache-control')) && /noindex/.test(a.headers.get('x-robots-tag')) && a.headers.get('referrer-policy') === 'no-referrer');
  ok('signed in: scripts, simulator and transparency are served', (await gate('/release-model.js', cookie)).status === 200 && (await gate('/simulator.html', cookie)).status === 200 && (await gate('/transparency.html', cookie)).status === 200);
  ok('signed in: tests are still hidden', (await gate('/tests/x.mjs', cookie)).status === 404);
  ok('non-private paths pass straight through (no database use)', await (async () => { broken = true; const r = await gate('/market.html', ''); broken = false; return r.status === 200; })());
}
// 7 · status, CSRF, origin
const st = await tr('status', { cookie }); ok('status shows the CSRF token and expiry to a signed-in founder', st.s === 200 && st.j.csrf === L.j.csrf && st.j.expires > Date.now());
ok('status without a session is 401', (await tr('status')).s === 401);
ok('a change without the CSRF token is refused', (await tr('reauth', { cookie, body: { password: PW, code: '000000' } })).s === 403);
ok('a change with the wrong CSRF token is refused', (await tr('reauth', { cookie, csrf: 'x', body: { password: PW, code: '000000' } })).s === 403);
ok('a change from another origin is refused', (await tr('reauth', { cookie, csrf: L.j.csrf, origin: 'https://evil.example', body: {} })).s === 403);
ok('a form-style content type is refused', (await TR.onRequest({ request: new Request(ORIGIN + '/treasury/login', { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'text/plain' }, body: '{}' }), env, params: { path: ['login'] } })).status === 403);
ok('no CORS headers are sent by the founder routes', !(await tr('status', { cookie })).r.headers.get('access-control-allow-origin'));

// 8 · fresh authentication for sensitive actions
{ db.raw.prepare('UPDATE fsessions SET fresh = 0').run();
  const a = await F.authorize(env, req('/x', { cookie, csrf: L.j.csrf, method: 'POST' }), { fresh: true }); ok('a sensitive action needs fresh authentication', !a.ok && a.reauth && a.status === 401);
  skew += 31000; const c2 = await F.totpAt(secret, step());
  ok('re-authentication with a wrong password fails', (await tr('reauth', { cookie, csrf: L.j.csrf, body: { password: 'nope nope nope nope', code: c2 }, ip: '10.1.1.5' })).s === 401);
  ok('re-authentication with password and a new code works', (await tr('reauth', { cookie, csrf: L.j.csrf, body: { password: PW, code: c2 }, ip: '10.1.1.5' })).s === 200);
  const b = await F.authorize(env, req('/x', { cookie, csrf: L.j.csrf, method: 'POST' }), { fresh: true }); ok('after re-authentication the sensitive action is allowed', b.ok);
  skew += F.CFG.freshMs + 1000; await gate('/token.html', cookie); const c = await F.authorize(env, req('/x', { cookie, csrf: L.j.csrf, method: 'POST' }), { fresh: true }); ok('the fresh window ends after a few minutes', !c.ok && c.reauth); }

// 9 · expiry, logout
{ skew += F.CFG.idleMs + 1000; const a = await gate('/token.html', cookie); ok('idle session expires', a.status === 302);
  ok('an expired session is deleted', db.raw.prepare('SELECT COUNT(*) n FROM fsessions').get().n === 0);
  skew += 31000; const L2 = await tr('login', { body: { password: PW, code: await F.totpAt(secret, step()) }, ip: '10.2.2.2' }); const c2 = '__Host-fp_founder=' + ck(L2.r);
  ok('a new sign-in works after expiry', L2.s === 200 && (await gate('/token.html', c2)).status === 200);
  const o = await tr('logout', { cookie: c2, csrf: L2.j.csrf, body: {} }); ok('logout succeeds and clears the cookie', o.s === 200 && /Max-Age=0/.test(o.r.headers.get('set-cookie')));
  ok('the old cookie is dead after logout', (await gate('/token.html', c2)).status === 302 && (await gate('/release-model.js', c2)).status === 401);
  skew += 31000; const L3 = await tr('login', { body: { password: PW, code: await F.totpAt(secret, step()) }, ip: '10.2.2.3' }); const c3 = '__Host-fp_founder=' + ck(L3.r);
  skew += F.CFG.absMs - 60000; for (let i = 0; i < 20; i++) { await gate('/token.html', c3); skew += 600000; if (i < 1) continue; }
  ok('a session never outlives the absolute limit even if kept active', (await gate('/token.html', c3)).status === 302);
  skew += 31000; }

// 10 · throttling, fail-closed
{ const ip = '10.3.3.3', codes = []; let last;
  for (let i = 0; i < 5; i++) last = await tr('login', { body: { password: 'bad password number ' + i + '!!', code: '111111' }, ip });
  ok('five failures are still answered normally', last.s === 401);
  skew += 31000; const good = await tr('login', { body: { password: PW, code: await F.totpAt(secret, step()) }, ip }); ok('the sixth attempt is throttled even with correct details', good.s === 429 && good.j.retry > 0);
  const other = await tr('login', { body: { password: PW, code: await F.totpAt(secret, step()) }, ip: '10.3.3.4' }); ok('another network is not blocked by it', other.s === 200);
  skew += F.CFG.ipWindow + 1000; skew += 31000; const again = await tr('login', { body: { password: PW, code: await F.totpAt(secret, step()) }, ip }); ok('the throttle is temporary, never a permanent lock', again.s === 200);
  const burst = await Promise.all(Array.from({ length: 12 }, (_, i) => tr('login', { body: { password: 'burst password ' + i + '!!!!', code: '222222' }, ip: '10.4.4.4' })));
  ok('a burst of attempts is counted and cut off', burst.filter((x) => x.s === 429).length >= 7 && burst.every((x) => x.s !== 200)); }
{ broken = true; const a = await gate('/token.html', cookie), b = await gate('/release-policy.js', cookie), c = await tr('login', { body: { password: PW, code: '123456' }, ip: '10.5.5.5' });
  ok('database down: private page is denied (503), not opened', a.status === 503); ok('database down: private script is denied', b.status === 503);
  ok('database down: sign-in is refused, no session granted', c.s === 503 && !c.r.headers.get('set-cookie')); broken = false; }
{ const noDb = { FOUNDER_SETUP_TOKEN: env.FOUNDER_SETUP_TOKEN }; const a = await gate('/token.html', '__Host-fp_founder=' + 'x'.repeat(43), noDb); ok('no database bound: private page is denied', a.status === 503); }
{ db.raw.prepare('DELETE FROM fattempts').run(); const bk = db.exec; db.exec = async (q) => { if (/fattempts/.test(q)) throw new Error('limiter table unavailable'); return bk(q); };
  const c = await tr('login', { body: { password: PW, code: '123456' }, ip: '10.6.6.6' }); db.exec = bk; ok('limiter unavailable: sign-in fails closed', c.s === 503); }

// 11 · recovery
skew += F.CFG.ipWindow + 61000;
{ const L4 = await tr('login', { body: { password: PW, code: await F.totpAt(secret, step()) }, ip: '10.7.7.1' }); const c4 = '__Host-fp_founder=' + ck(L4.r);
  ok('a wrong recovery code is refused', (await tr('recover', { body: { recoveryCode: 'AAAA-BBBB-CCCC-DDDD-EEEE-FFFF', password: 'a brand new password 1' }, ip: '10.7.7.2' })).s === 401);
  const r = await tr('recover', { body: { recoveryCode: s1.j.recovery.toLowerCase(), password: 'a brand new password 1' }, ip: '10.7.7.3' });
  ok('the right recovery code starts recovery (case and spaces do not matter)', r.s === 200 && r.j.totp && r.j.recovery && r.j.recovery !== s1.j.recovery);
  ok('starting recovery ends every session at once', (await gate('/token.html', c4)).status === 302 && db.raw.prepare('SELECT COUNT(*) n FROM fsessions').get().n === 0);
  skew += 31000; ok('until confirmed, the old password and factor still work (no lock-out if the new one is lost)', (await tr('login', { body: { password: PW, code: await F.totpAt(secret, step()) }, ip: '10.7.7.4' })).s === 200);
  const cf = await tr('confirm', { body: { ticket: r.j.ticket, code: await F.totpAt(r.j.totp, step()) }, ip: '10.7.7.3' }); ok('confirming the new second factor completes recovery', cf.s === 200 && cf.j.kind === 'recover' && cf.j.approvalsBlockedHours === 48);
  skew += 31000; ok('the old password no longer works', (await tr('login', { body: { password: PW, code: await F.totpAt(secret, step()) }, ip: '10.7.7.5' })).s === 401);
  skew += 31000; const nl = await tr('login', { body: { password: 'a brand new password 1', code: await F.totpAt(r.j.totp, step()) }, ip: '10.7.7.6' }); ok('the new password and the new second factor work', nl.s === 200);
  const sc = '__Host-fp_founder=' + ck(nl.r), stt = await tr('status', { cookie: sc }); ok('approvals are blocked for 48 hours after a recovery', stt.j.approvalsBlockedUntil > Date.now() + 47 * 3600e3);
  ok('the old recovery code is dead (it was rotated)', (await tr('recover', { body: { recoveryCode: s1.j.recovery, password: 'yet another long password 2' }, ip: '10.7.7.7' })).s === 401);
  ok('a pending recovery expires', await (async () => { skew += 31000; const r2 = await tr('recover', { body: { recoveryCode: r.j.recovery, password: 'third password for testing 3' }, ip: '10.7.7.8' }); skew += F.CFG.ticketMs + 1000; return (await tr('confirm', { body: { ticket: r2.j.ticket, code: await F.totpAt(r2.j.totp, step()) }, ip: '10.7.7.8' })).s === 400; })()); }

// 12 · audit log is append-only
{ ok('audit records the events', db.raw.prepare("SELECT COUNT(*) n FROM faudit WHERE ev IN ('login_ok','login_failed','setup_done','recover_done','logout')").get().n >= 5);
  let a = false, b = false; try { db.raw.prepare("UPDATE faudit SET ev = 'x'").run(); } catch (e) { a = true; } try { db.raw.prepare('DELETE FROM faudit').run(); } catch (e) { b = true; }
  ok('audit rows cannot be changed or deleted', a && b); ok('the audit log holds no passwords, codes or tokens', !JSON.stringify(db.raw.prepare('SELECT * FROM faudit').all()).match(/correct horse|brand new|[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{4}/)); }

// 13 · check-setup is founder-only and minimal
{ const e2 = { FP_DB: db }; const u = await TF.onRequestGet({ request: req('/transfer?a=check-setup'), env: e2 });
  ok('check-setup is refused without a founder session', u.status === 401 && !(await u.text()).includes('variable'));
  const A = await tr('login', { body: { password: 'a brand new password 1', code: '000000' }, ip: '10.8.8.8' });
  const nl = await (async () => { skew += 31000; const f = db.raw.prepare('SELECT totp FROM founder').get(); return tr('login', { body: { password: 'a brand new password 1', code: await F.totpAt(f.totp, step()) }, ip: '10.8.8.9' }); })();
  const c = '__Host-fp_founder=' + ck(nl.r); const ok2 = await TF.onRequestGet({ request: req('/transfer?a=check-setup', { cookie: c }), env: { FP_DB: db, PI_API_KEY: '' } }); const j = await ok2.json();
  ok('check-setup answers a signed-in founder', ok2.status === 200 && j.ok && j.check && typeof j.check.database === 'boolean');
  ok('check-setup no longer lists setting names or the key variable', !('variable_names' in j.check) && !('seed_variable' in j.check));
  broken = true; const dn = await TF.onRequestGet({ request: req('/transfer?a=check-setup', { cookie: c }), env: { FP_DB: db } }); broken = false; ok('check-setup fails closed when the database is down', dn.status === 503); }

// 14 · open uploads have ceilings
{ const png = new Uint8Array([0x89, 0x50, 1, 2, 3, 4]); const post = (e, ip) => FL.onRequestPost({ request: new Request(ORIGIN + '/file?type=image/png&name=t', { method: 'POST', headers: { 'content-length': String(png.length), 'cf-connecting-ip': ip || '9.9.9.1' }, body: png }), env: e }).then((r) => r.json());
  await db.exec('CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, type TEXT, name TEXT, size INTEGER, parts INTEGER, ts INTEGER)'); await db.exec('CREATE TABLE IF NOT EXISTS file_parts (id TEXT, n INTEGER, data BLOB, PRIMARY KEY (id, n))');
  const a = await post(env); ok('a normal receipt upload still works', a.ok === true && /^\/f\//.test(a.file));
  db.raw.prepare("INSERT INTO files (id, type, name, size, parts, ts) VALUES ('big', 'image/png', 'b.png', 999999999, 1, ?)").run(Date.now()); const b = await post(env, '9.9.9.2'); ok('uploads stop when the total stored size reaches the ceiling', b.ok === false);
  db.raw.prepare("DELETE FROM files WHERE id = 'big'").run(); for (let i = 0; i < 2000; i++) db.raw.prepare("INSERT INTO files (id, type, name, size, parts, ts) VALUES (?, 'image/png', 'x.png', 1, 1, ?)").run('f' + i, Date.now()); const c = await post(env, '9.9.9.3'); ok('uploads stop at the daily file ceiling', c.ok === false);
  db.raw.prepare("DELETE FROM files WHERE id LIKE 'f%'").run(); let n = 0; for (let i = 0; i < 40; i++) if ((await post(env, '9.9.9.4')).ok) n++; ok('one network is limited to 30 uploads an hour', n === 30, String(n)); }

// 15 · routing and cache configuration
{ const rj = JSON.parse(fs.readFileSync(new URL('../_routes.json', import.meta.url))), inc = rj.include;
  ok('every private route is listed in _routes.json', ['/treasury/*', '/token', '/token/', '/token.html', '/simulator', '/simulator/', '/simulator.html', '/transparency', '/transparency/', '/transparency.html', '/release-model.js', '/release-policy.js', '/tests', '/tests/*'].every((p) => inc.includes(p)));
  ok('_routes.json keeps the existing routes and stays within the 100-rule limit', ['/approve', '/complete', '/recover', '/transfer', '/payout', '/file'].every((p) => inc.includes(p)) && inc.length <= 100);
  const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), L = new Function('return ' + /var LIVE = (\/.*\/);/.exec(sw)[1])();
  ok('the service worker never caches private files', ['/token.html', '/token', '/simulator.html', '/transparency.html', '/transparency', '/release-model.js', '/release-policy.js', '/release-policy.js?v=2', '/treasury/login', '/tests/a.mjs'].every((p) => L.test(p)));
  ok('public files are still cached as before', ['/market.html', '/finpi.js', '/index.html', '/liquidity.html'].every((p) => !L.test(p)));
  ok('the cache version was raised so old copies are purged', /var CACHE = 'finpi-v(\d+)'/.test(sw) && Number(/finpi-v(\d+)/.exec(sw)[1]) >= 60 && /caches\.delete/.test(sw)); }

Date.now = realNow; console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
