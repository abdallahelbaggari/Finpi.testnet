/* FinPi · /rewards · the signed-in user's FINPI rewards (Pi Testnet only). Read-only, plus recording a referral.
   POST {a:'mine', accessToken}             → totals and the latest rewards of this user
   POST {a:'refer', accessToken, referrer}  → records who referred this user (only before their first payment)
   Rewards are experimental Testnet parameters, not Mainnet promises. */
import { H, json, isTest, me, db, rateOk } from './_lib/transfers.js';
import { rewardsDb, recordReferral, summary, RULES } from './_lib/rewards.js';
import { payoutDb } from './_lib/payouts.js';
export async function onRequestPost({ request, env }) {
  if (!isTest(request)) return json({ ok: false, error: 'Not available' });
  const b = await request.json().catch(() => ({}));
  const u = await me(b.accessToken); if (!u) return json({ ok: false, error: 'Sign in again' });
  let d; try { d = await db(env); } catch (e) { return json({ ok: false, error: 'Rewards are not available right now' }); }
  await rewardsDb(d); await payoutDb(d);
  if (b.a === 'refer') {
    if (!(await rateOk(env, request, 'refer', 5, u.uid))) return json({ ok: false, error: 'Too many tries. Try later.' });
    const why = await recordReferral(d, u.uid, String(b.referrer || '').slice(0, 40));
    return json(why ? { ok: false, error: why } : { ok: true });
  }
  if (b.a === 'mine') {
    if (!(await rateOk(env, request, 'rwd', 120, u.uid))) return json({ ok: false, error: 'Too many requests. Try later.' });
    const t = await summary(d, u.uid);
    const items = ((await d.prepare("SELECT id, kind, amount, status, reason, source_pid, tx_hash, cb_id, claim_tx, ts, sent_ts, claimed_ts FROM rewards WHERE uid = ? AND status <> 'void' ORDER BY ts DESC LIMIT 100").bind(u.uid).all()).results || [])
      .map((r) => ({ id: r.id, kind: r.kind, amount: Number(r.amount), status: r.status === 'batched' ? 'pending' : r.status, held: r.status === 'held', source: r.source_pid, tx: r.tx_hash || '', cb: r.cb_id || '', claim_tx: r.claim_tx || '', ts: r.ts, sent_ts: r.sent_ts || 0, claimed_ts: r.claimed_ts || 0 }));
    const ref = await d.prepare('SELECT referrer_uid, status FROM referrals WHERE referee_uid = ?').bind(u.uid).first();
    let refBy = ''; if (ref) { const x = await d.prepare('SELECT username FROM users WHERE uid = ?').bind(ref.referrer_uid).first(); refBy = x ? x.username : ''; }
    const paid = await d.prepare("SELECT 1 AS x FROM transfers WHERE from_uid = ? AND status = 'paid' LIMIT 1").bind(u.uid).first();
    return json({ ok: true, totals: t, items, referredBy: refBy, canRefer: !ref && !paid, rules: { rate: RULES.rateBps / 100, minPayment: RULES.minPayment, userDaily: RULES.userDaily, referralValue: RULES.referralValue, referralMinPaid: RULES.referralMinPaid, claimDays: RULES.claimDelayMs / 86400000 } });
  }
  return json({ ok: false, error: 'Unknown action' });
}
export async function onRequestOptions() { return new Response(null, { status: 204, headers: H }); }
