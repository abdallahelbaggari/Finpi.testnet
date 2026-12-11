/* FinPi · /redeem · spend FINPI on FinPi benefits (Pi Testnet only).
   POST {a:'catalog', accessToken}            → benefits with their FINPI cost now, active benefits, the open order
   POST {a:'order', accessToken, item}        → a 30-minute order with a unique FINPI amount to send to the distributor
   POST {a:'check', accessToken, id}          → looks for the payment on the blockchain and turns the benefit on
   POST {a:'cancel', accessToken, id}
   POST {a:'stats'}                           → redemptions paid, public */
import { H, json, isTest, me, db, rateOk } from './_lib/transfers.js';
import { rewardsDb } from './_lib/rewards.js';
import { redeemDb, catalog, createOrder, checkOrder, cancelOrder, stats } from './_lib/redeem.js';
export async function onRequestPost({ request, env }) {
  if (!isTest(request)) return json({ ok: false, error: 'Not available' });
  const b = await request.json().catch(() => ({}));
  let d; try { d = await db(env); } catch (e) { return json({ ok: false, error: 'Not available right now' }); }
  await rewardsDb(d); await redeemDb(d);
  if (b.a === 'stats') return json({ ok: true, ...(await stats(d)) });
  const u = await me(b.accessToken); if (!u) return json({ ok: false, error: 'Sign in again' });
  if (!(await rateOk(env, request, 'redeem', 120, u.uid))) return json({ ok: false, error: 'Too many requests. Try later.' });
  if (b.a === 'catalog') return json({ ok: true, ...(await catalog(d, u.uid)) });
  if (b.a === 'order') return json(await createOrder(d, u, String(b.item || '')));
  if (b.a === 'check') return json(await checkOrder(d, u.uid, b.id));
  if (b.a === 'cancel') return json(await cancelOrder(d, u.uid, b.id));
  return json({ ok: false, error: 'Unknown action' });
}
export async function onRequestOptions() { return new Response(null, { status: 204, headers: H }); }
