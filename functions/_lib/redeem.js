/* FinPi · FINPI redemption (Pi Testnet). A user spends FINPI on a FinPi benefit by sending an exact, unique amount
   from their saved wallet to the distributor; the server finds that payment on the blockchain and turns the benefit on.
   The FINPI returns to the user rewards pool. */
import { finpiPrice } from './rewards.js';
export const DIST = 'GD6XWJONSCDNWPWJAJC32Y3ADKXRQBWW5GT2VQ2O3USO5LSH6WVOFPBU';
export const ISSUER = 'GCHPVBHZBKHOXOWHKFNTPEPIION63J7PRQLO4CKSSDUW7NPDZGVSJ2K4';
export const CATALOG = {
  featured: { name: 'Featured listing', value: 1, days: 7, merchant: true },
  member: { name: 'FINPI Member badge', value: 0.5, days: 30 }
};
export const RD = { discount: 0.2, orderMs: 30 * 60000, graceMs: 10 * 60000 };
/* Blockchain access; replaceable in tests. */
export const NET = { async payments() { const r = await fetch('https://api.testnet.minepi.com/accounts/' + DIST + '/payments?order=desc&limit=200&join=transactions'); if (!r.ok) return []; const j = await r.json(); return (j && j._embedded && j._embedded.records) || []; } };
const seen = new WeakSet();
export async function redeemDb(d) {
  if (seen.has(d)) return; seen.add(d);
  await d.exec('CREATE TABLE IF NOT EXISTS redemptions (id TEXT PRIMARY KEY, uid TEXT, username TEXT, item TEXT, value REAL, price REAL, fin TEXT, addr TEXT, status TEXT, tx TEXT, ts INTEGER, exp INTEGER, paid_ts INTEGER)');
  await d.exec('CREATE UNIQUE INDEX IF NOT EXISTS redemptions_tx ON redemptions (tx)');
  await d.exec('CREATE TABLE IF NOT EXISTS benefits (uid TEXT, item TEXT, until INTEGER, PRIMARY KEY (uid, item))');
}
const pubOrder = (o) => o && { id: o.id, item: o.item, name: (CATALOG[o.item] || {}).name || o.item, fin: o.fin, to: DIST, addr: o.addr, status: o.status, exp: o.exp, tx: o.tx || '', paid_ts: o.paid_ts || 0 };
export async function catalog(d, uid, now) {
  await redeemDb(d); now = now || Date.now();
  const price = await finpiPrice();
  const items = Object.keys(CATALOG).map((k) => ({ id: k, name: CATALOG[k].name, days: CATALOG[k].days, value: CATALOG[k].value, merchant: !!CATALOG[k].merchant, cost: Math.ceil(CATALOG[k].value * (1 - RD.discount) / price * 1e4) / 1e4 }));
  const active = ((await d.prepare('SELECT item, until FROM benefits WHERE uid = ? AND until > ?').bind(uid, now).all()).results || []);
  const open = await d.prepare("SELECT * FROM redemptions WHERE uid = ? AND status = 'open' ORDER BY ts DESC LIMIT 1").bind(uid).first();
  return { price, items, active, open: pubOrder(open), discount: RD.discount };
}
export async function createOrder(d, u, item, now) {
  await redeemDb(d); now = now || Date.now();
  const c = CATALOG[item]; if (!c) return { ok: false, error: 'Unknown benefit' };
  const us = await d.prepare('SELECT addr FROM users WHERE uid = ?').bind(u.uid).first();
  const addr = us && us.addr; if (!addr) return { ok: false, error: 'Add your wallet address first' };
  if (c.merchant) { let l = null; try { l = await d.prepare('SELECT hidden FROM dir WHERE uid = ?').bind(u.uid).first(); } catch (e) {} if (!l) return { ok: false, error: 'List your business in the Merchant directory first' }; if (l.hidden) return { ok: false, error: 'Your listing is under review' }; }
  await d.prepare("UPDATE redemptions SET status = 'expired' WHERE uid = ? AND status = 'open'").bind(u.uid).run();
  const price = await finpiPrice(), base = Math.ceil(c.value * (1 - RD.discount) / price * 1e4) / 1e4;
  let fin = '';
  for (let i = 0; i < 20 && !fin; i++) {
    const n = 1 + Math.floor(Math.random() * 999), f = (base + n / 1e7).toFixed(7);
    if (!(await d.prepare("SELECT 1 AS x FROM redemptions WHERE fin = ? AND status = 'open'").bind(f).first())) fin = f;
  }
  if (!fin) return { ok: false, error: 'Try again in a moment' };
  const id = 'rd' + now.toString(36) + Math.random().toString(36).slice(2, 6);
  await d.prepare("INSERT INTO redemptions (id, uid, username, item, value, price, fin, addr, status, tx, ts, exp, paid_ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', NULL, ?, ?, 0)").bind(id, u.uid, u.username || '', item, c.value, price, fin, addr, now, now + RD.orderMs).run();
  return { ok: true, order: pubOrder(await d.prepare('SELECT * FROM redemptions WHERE id = ?').bind(id).first()) };
}
/* Finds the order's payment on the blockchain: FINPI, to the distributor, from the user's saved wallet, the exact amount,
   made after the order and before it expired, and not already used by another order. */
export async function checkOrder(d, uid, id, now) {
  await redeemDb(d); now = now || Date.now();
  const o = await d.prepare('SELECT * FROM redemptions WHERE id = ? AND uid = ?').bind(String(id || ''), uid).first();
  if (!o) return { ok: false, error: 'Not found' };
  if (o.status !== 'open') return { ok: true, order: pubOrder(o) };
  let pays = []; try { pays = await NET.payments(); } catch (e) { return { ok: true, order: pubOrder(o), pending: true }; }
  const cands = pays.filter((p) => p.type === 'payment' && p.to === DIST && p.from === o.addr && p.asset_code === 'FINPI' && p.asset_issuer === ISSUER &&
    Number(p.amount).toFixed(7) === o.fin && p.transaction_successful !== false &&
    Date.parse(p.created_at) >= o.ts - 120000 && Date.parse(p.created_at) <= o.exp);
  let hit = null;
  for (const p of cands) { if (!(await d.prepare('SELECT 1 AS x FROM redemptions WHERE tx = ?').bind(p.transaction_hash).first())) { hit = p; break; } }
  if (hit) {
    {
      const r = await d.prepare("UPDATE redemptions SET status = 'paid', tx = ?, paid_ts = ? WHERE id = ? AND status = 'open'").bind(hit.transaction_hash, now, o.id).run();
      if (r.meta && r.meta.changes) {
        const c = CATALOG[o.item], cur = await d.prepare('SELECT until FROM benefits WHERE uid = ? AND item = ?').bind(uid, o.item).first();
        const until = Math.max(cur ? cur.until : 0, now) + c.days * 864e5;
        await d.prepare('INSERT INTO benefits (uid, item, until) VALUES (?, ?, ?) ON CONFLICT(uid, item) DO UPDATE SET until = excluded.until').bind(uid, o.item, until).run();
      }
    }
  } else if (now > o.exp + RD.graceMs) {
    await d.prepare("UPDATE redemptions SET status = 'expired' WHERE id = ? AND status = 'open'").bind(o.id).run();
  }
  return { ok: true, order: pubOrder(await d.prepare('SELECT * FROM redemptions WHERE id = ?').bind(o.id).first()) };
}
export async function cancelOrder(d, uid, id) { await redeemDb(d); await d.prepare("UPDATE redemptions SET status = 'cancelled' WHERE id = ? AND uid = ? AND status = 'open'").bind(String(id || ''), uid).run(); return { ok: true }; }
export async function stats(d) {
  await redeemDb(d);
  const r = await d.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(CAST(fin AS REAL)), 0) AS s FROM redemptions WHERE status = 'paid'").first();
  return { count: r.n, fin: r.s };
}
export async function hasBenefit(d, uid, item, now) { try { const b = await d.prepare('SELECT until FROM benefits WHERE uid = ? AND item = ?').bind(uid, item).first(); return !!(b && b.until > (now || Date.now())); } catch (e) { return false; } }
