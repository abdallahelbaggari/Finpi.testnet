// /users — lets FinPi users receive in-app transfers.
//   POST {accessToken}  → registers the signed-in Pi user (checked with Pi), so others can send to their @username
//   GET  ?u=<username>  → { ok, exists } (never returns ids)
import { H, json, me, db, userByName, USER_RE, rateOk, DBB, setup } from './_lib/transfers.js';
import { releaseHeld } from './_lib/rewards.js';
// the wallet address a user saved (optional) is kept with the username, so others can pay it
let addrCol = false;
async function withAddr(d) { if (addrCol) return; try { await d.exec('ALTER TABLE users ADD COLUMN addr TEXT'); } catch (e) {} addrCol = true; }
const G_RE = /^G[A-Z2-7]{55}$/;
export async function onRequestPost({ request, env }) {
  if (!DBB(env)) return json({ ok: false, setup: true });
  if (!(await rateOk(env, request, 'reg', 30))) return json({ ok: false, error: 'Busy' });
  const b = await request.json().catch(() => ({}));
  const u = await me(b.accessToken); if (!u) return json({ ok: false, error: 'Sign in with Pi first' });
  const d = await db(env);
  await d.prepare('DELETE FROM users WHERE username = ? COLLATE NOCASE AND uid <> ?').bind(u.username, u.uid).run();
  await d.prepare('INSERT INTO users (uid, username, ts) VALUES (?, ?, ?) ON CONFLICT(uid) DO UPDATE SET username = excluded.username, ts = excluded.ts').bind(u.uid, u.username, Date.now()).run();
  if (typeof b.addr === 'string' && (b.addr === '' || G_RE.test(b.addr))) { await withAddr(d); await d.prepare('UPDATE users SET addr = ? WHERE uid = ?').bind(b.addr || null, u.uid).run(); if (b.addr && /(^|[.-])testnet[.-]/i.test(new URL(request.url).hostname)) { try { await releaseHeld(d, u.uid); } catch (e) {} } }
  return json({ ok: true, username: u.username });
}
export async function onRequestGet({ request, env }) {
  if (!DBB(env)) return json({ ok: false, setup: true });
  const name = (new URL(request.url).searchParams.get('u') || '').replace(/^@/, '');
  if (!USER_RE.test(name)) return json({ ok: true, exists: false });
  if (!(await rateOk(env, request, 'lookup', 600))) return json({ ok: false, error: 'Too many lookups. Please wait a while.' });
  const d = await db(env), r = await userByName(d, name);
  let addr = '';
  if (r) { await withAddr(d); const a = await d.prepare('SELECT addr FROM users WHERE username = ? COLLATE NOCASE').bind(r.username).first().catch(() => null); addr = a && G_RE.test(a.addr || '') ? a.addr : ''; }
  let merchant = false, member = false;
  if (r) { const m = await d.prepare("SELECT 1 AS x FROM reward_merchants WHERE uid = ? AND status = 'verified'").bind(r.uid).first().catch(() => null); merchant = !!m;
    const bm = await d.prepare("SELECT 1 AS x FROM benefits WHERE uid = ? AND item = 'member' AND until > ?").bind(r.uid, Date.now()).first().catch(() => null); member = !!bm; }
  return json({ ok: true, exists: !!r, username: r ? r.username : '', addr, merchant, member });
}
export async function onRequestOptions() { return new Response(null, { status: 204, headers: H }); }
