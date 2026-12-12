/* FinPi · FINPI rewards (Pi Testnet only) · Stage 1: records and rules.
   Rewards are recorded here when a FinPi transfer is completed and verified. Nothing is sent from the server:
   payouts are signed later by the owner on the token page, so no wallet secret key is ever stored or used here.
   Every amount is an experimental Testnet parameter, not a Mainnet promise. */

export const RULES = {
  rateBps: 50,             // reward = 0.5% of the payment's value, paid in FINPI
  refPrice: 0.01,          // Test-Pi per FINPI: opening price, and the floor used for rewards (selling FINPI into the pool cannot inflate rewards)
  twapMs: 30 * 86400000,   // rewards use the highest of: pool price, 30-day time-weighted average price, and the floor above
  merchantOnly: true,      // only payments to owner-verified merchants earn
  minPayment: 0.1,         // Test-Pi, smallest eligible payment
  userDaily: 5,            // payment rewards per user per UTC day
  userMonthly: 100,        // payment rewards per user per UTC month
  referralValue: 0.5,      // Test-Pi worth of FINPI to the referrer, once the referred user has paid merchants at least referralMinPaid
  referralMinPaid: 1,      // Test-Pi of eligible merchant payments by the referred user
  referralMonthly: 10,     // referral rewards per referrer per UTC month
  pairWindowMs: 86400000,  // between the same two users, only the first payment in 24 hours counts (either direction)
  ringWindowMs: 7 * 86400000, // no reward when money returns to the payer within 7 days (directly or through one other account)
  claimDelayMs: 7 * 86400000, // rewards become payable 7 days after they are earned, so abuse can be voided first
  poolCapPct: 1,           // all rewards together per UTC day: at most 1% of the FINPI in the pool
  dailyCapFallback: 1000,  // FINPI per UTC day when the pool cannot be read
  yearBudget: 400000000,   // FINPI, hard maximum per programme year (10% of the 4,000,000,000 user rewards share)
  yearStart: Date.UTC(2026, 11, 1)  // programme year 1 starts 1 December 2026 (UTC)
};
/* FINPI price and pool depth from Pi Testnet (cached for a minute). Replaceable in tests. */
/* Time-weighted average price over the last windowMs. events: [{ t, price }] = the pool price right after each pool event.
   The price in force before the window starts is the last event at or before its start; a pool younger than the window is averaged over its own life. */
export function twap(events, now, windowMs) {
  const ev = (events || []).filter((e) => e && e.t <= now && e.price > 0).sort((a, b) => a.t - b.t);
  if (!ev.length) return null;
  const start = Math.max(now - (windowMs || RULES.twapMs), ev[0].t);
  if (now <= start) return ev[ev.length - 1].price;
  let price = null, t = start, sum = 0;
  for (const e of ev) {
    if (e.t <= start) { price = e.price; continue; }
    if (price == null) price = e.price;
    sum += price * (e.t - t); t = e.t; price = e.price;
  }
  sum += price * (now - t);
  return sum / (now - start);
}
/* FINPI price, pool depth and 30-day average from Pi Testnet (spot cached for a minute, average for ten). Replaceable in tests. */
const HZ = 'https://api.testnet.minepi.com';
export const MARKET = {
  ttl: 60000, at: 0, val: null, twapTtl: 600000, twapAt: 0, twapVal: null,
  async read() {
    const r = await fetch(HZ + '/liquidity_pools?reserves=native,FINPI:GCHPVBHZBKHOXOWHKFNTPEPIION63J7PRQLO4CKSSDUW7NPDZGVSJ2K4&limit=1');
    if (!r.ok) return null; const j = await r.json(), p = j && j._embedded && j._embedded.records && j._embedded.records[0]; if (!p) return null;
    let P = 0, F = 0; for (const x of p.reserves) { if (x.asset === 'native') P = Number(x.amount); else F = Number(x.amount); }
    if (!(F > 0 && P > 0)) return null;
    return { price: P / F, poolFinpi: F, twap: await this.twap(p.id) };
  },
  async history(poolId, now) {
    const lo = now - RULES.twapMs, out = []; let url = HZ + '/liquidity_pools/' + encodeURIComponent(poolId) + '/effects?order=desc&limit=200', guard = 0;
    while (url && guard++ < 10) {
      const r = await fetch(url); if (!r.ok) return null; const j = await r.json(), rec = (j && j._embedded && j._embedded.records) || [];
      for (const e of rec) {
        if (!e.liquidity_pool || !e.liquidity_pool.reserves) continue;
        let P = 0, F = 0; for (const x of e.liquidity_pool.reserves) { if (x.asset === 'native') P = Number(x.amount); else F = Number(x.amount); }
        if (P > 0 && F > 0) out.push({ t: Date.parse(e.created_at), price: P / F });
      }
      if (rec.length < 200) break;
      const oldest = Date.parse(rec[rec.length - 1].created_at); if (oldest < lo) break;
      const nx = j._links && j._links.next && j._links.next.href; url = nx && nx.indexOf(HZ + '/') === 0 ? nx : '';
    }
    return out.reverse();
  },
  async twap(poolId) {
    if (Date.now() - this.twapAt < this.twapTtl) return this.twapVal;
    let v = null; try { const h = await this.history(poolId, Date.now()); v = h ? twap(h, Date.now(), RULES.twapMs) : null; } catch (e) { v = null; }
    this.twapVal = v; this.twapAt = Date.now(); return v;
  },
  async get() { if (Date.now() - this.at < this.ttl) return this.val; try { this.val = await this.read(); } catch (e) { this.val = null; } this.at = Date.now(); return this.val; }
};
/* price = pool price with the 0.01 floor (used for redemptions and everything else, unchanged).
   refPrice = the reward reference: the highest of pool price, 30-day average and the floor, so a falling market never pays out more FINPI per payment. */
async function market() {
  const m = await MARKET.get(), spot = m ? Math.max(m.price, RULES.refPrice) : RULES.refPrice;
  return { price: spot, refPrice: Math.max(spot, m && m.twap > 0 ? m.twap : 0), cap: m ? m.poolFinpi * RULES.poolCapPct / 100 : RULES.dailyCapFallback };
}
export async function finpiPrice() { return (await market()).price; }
export async function rewardFor(value) { const m = await market(); return { amount: Math.floor(Number(value) * RULES.rateBps / 10000 / m.refPrice * 1e7) / 1e7, price: m.refPrice }; }
const ACTIVE = "status IN ('held', 'pending', 'batched', 'sent', 'claimed', 'removed')";   // counts toward limits and budgets; 'void' does not
const G_RE = /^G[A-Z2-7]{55}$/;
const r7 = (n) => Math.round(Number(n) * 1e7) / 1e7;
const dayOf = (t) => new Date(t).toISOString().slice(0, 10);
const monthOf = (t) => new Date(t).toISOString().slice(0, 7);
const yearIndex = (t) => Math.floor((t - RULES.yearStart) / (365 * 86400000));

const ready = new WeakSet();
export async function rewardsDb(d) {
  if (ready.has(d)) return d;
  await d.exec('CREATE TABLE IF NOT EXISTS rewards (id TEXT PRIMARY KEY, kind TEXT, uid TEXT, username TEXT, addr TEXT, amount TEXT, source_pid TEXT, status TEXT, reason TEXT, batch_id TEXT, cb_id TEXT, tx_hash TEXT, day TEXT, month TEXT, yr INTEGER, ts INTEGER, sent_ts INTEGER, claimed_ts INTEGER)');
  await d.exec('CREATE INDEX IF NOT EXISTS rewards_uid ON rewards (uid, kind, day)');
  await d.exec('CREATE INDEX IF NOT EXISTS rewards_status ON rewards (status)');
  await d.exec('CREATE TABLE IF NOT EXISTS referrals (referee_uid TEXT PRIMARY KEY, referrer_uid TEXT, referee_addr TEXT, referrer_addr TEXT, status TEXT, reason TEXT, ts INTEGER, qualified_ts INTEGER)');
  await d.exec('CREATE UNIQUE INDEX IF NOT EXISTS referrals_addr ON referrals (referee_addr)');
  await d.exec('CREATE TABLE IF NOT EXISTS reward_adjustments (id INTEGER PRIMARY KEY AUTOINCREMENT, reward_id TEXT, kind TEXT, note TEXT, ts INTEGER)');
  await d.exec('CREATE TABLE IF NOT EXISTS reward_merchants (uid TEXT PRIMARY KEY, status TEXT, note TEXT, ts INTEGER)');
  await d.exec('CREATE TABLE IF NOT EXISTS reward_batches (id TEXT PRIMARY KEY, status TEXT, ids TEXT, total TEXT, tx_hash TEXT, reserve_per_balance TEXT, ts INTEGER, done_ts INTEGER)');
  ready.add(d);
  return d;
}

async function userAddr(d, uid) {
  try { const r = await d.prepare('SELECT addr FROM users WHERE uid = ?').bind(String(uid)).first(); return r && G_RE.test(r.addr || '') ? r.addr : ''; } catch (e) { return ''; }
}
async function budgetLeft(d, now, amount) {
  const cap = (await market()).cap;
  const day = await d.prepare('SELECT COALESCE(SUM(CAST(amount AS REAL)), 0) AS s FROM rewards WHERE day = ? AND ' + ACTIVE).bind(dayOf(now)).first();
  if (day.s + amount > cap + 1e-9) return 'daily cap reached';
  const yr = await d.prepare('SELECT COALESCE(SUM(CAST(amount AS REAL)), 0) AS s FROM rewards WHERE yr = ? AND ' + ACTIVE).bind(yearIndex(now)).first();
  if (yr.s + amount > RULES.yearBudget + 1e-9) return 'year budget reached';
  return '';
}
async function insert(d, o) {
  const r = await d.prepare('INSERT OR IGNORE INTO rewards (id, kind, uid, username, addr, amount, source_pid, status, reason, day, month, yr, ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(o.id, o.kind, o.uid, o.username || '', o.addr || '', String(r7(o.amount)), o.source_pid, o.status, o.reason || '', dayOf(o.ts), monthOf(o.ts), yearIndex(o.ts), o.ts).run();
  return !!(r.meta && r.meta.changes);
}

/* Records a referral. Must happen before the referred user's first eligible payment. Returns '' or the reason it was refused. */
export async function recordReferral(d, refereeUid, referrerName, now) {
  now = now || Date.now(); await rewardsDb(d);
  const ref = await d.prepare('SELECT uid, username FROM users WHERE username = ? COLLATE NOCASE').bind(String(referrerName || '').replace(/^@/, '')).first();
  if (!ref) return 'Referrer not found';
  if (ref.uid === String(refereeUid)) return 'You cannot refer yourself';
  if (await d.prepare('SELECT 1 AS x FROM referrals WHERE referee_uid = ?').bind(String(refereeUid)).first()) return 'A referral is already recorded for this account';
  const paidAlready = await d.prepare("SELECT 1 AS x FROM transfers WHERE from_uid = ? AND status = 'paid' LIMIT 1").bind(String(refereeUid)).first();
  if (paidAlready) return 'Referrals must be recorded before the first payment';
  const a = await userAddr(d, refereeUid), b = await userAddr(d, ref.uid);
  if (!a) return 'Add your wallet address first';
  if (a === b) return 'The same wallet cannot refer itself';
  if (await d.prepare('SELECT 1 AS x FROM referrals WHERE referee_addr = ?').bind(a).first()) return 'This wallet was already referred';
  if (await d.prepare("SELECT 1 AS x FROM referrals WHERE referee_uid = ? AND referrer_uid = ?").bind(ref.uid, String(refereeUid)).first()) return 'Mutual referrals are not allowed';
  await d.prepare('INSERT INTO referrals (referee_uid, referrer_uid, referee_addr, referrer_addr, status, ts) VALUES (?, ?, ?, ?, ?, ?)').bind(String(refereeUid), ref.uid, a, b, 'recorded', now).run();
  return '';
}

/* Decides whether a completed transfer earns a payment reward; returns the reason when it does not. */
async function paymentIneligible(d, t, now) {
  if (t.status !== 'paid') return 'payment not completed';
  if (!t.to_uid) return 'not a payment to a FinPi user';
  if (t.to_uid === t.from_uid) return 'payment to yourself';
  if (!(Number(t.amount) + 1e-9 >= RULES.minPayment)) return 'below the minimum payment';
  if (RULES.merchantOnly && !(await d.prepare("SELECT 1 AS x FROM reward_merchants WHERE uid = ? AND status = 'verified'").bind(t.to_uid).first())) return 'not a verified merchant';
  const ring = await ringPath(d, t, now);
  if (ring) { await voidRing(d, ring); return 'circular payments'; }
  const fromAddr = await userAddr(d, t.from_uid), toAddr = await userAddr(d, t.to_uid);
  if (fromAddr && toAddr && fromAddr === toAddr) return 'same wallet on both sides';
  const pair = await d.prepare("SELECT 1 AS x FROM rewards r JOIN transfers p ON p.pid = r.source_pid WHERE r.kind = 'payment' AND r.status <> 'void' AND r.ts > ? AND ((p.from_uid = ? AND p.to_uid = ?) OR (p.from_uid = ? AND p.to_uid = ?)) LIMIT 1")
    .bind(now - RULES.pairWindowMs, t.from_uid, t.to_uid, t.to_uid, t.from_uid).first();
  if (pair) return 'repeat payment between the same users within 24 hours';
  const dd = await d.prepare("SELECT COUNT(*) AS n FROM rewards WHERE uid = ? AND kind = 'payment' AND day = ? AND " + ACTIVE).bind(t.from_uid, dayOf(now)).first();
  if (dd.n >= RULES.userDaily) return 'daily reward limit reached';
  const mm = await d.prepare("SELECT COUNT(*) AS n FROM rewards WHERE uid = ? AND kind = 'payment' AND month = ? AND " + ACTIVE).bind(t.from_uid, monthOf(now)).first();
  if (mm.n >= RULES.userMonthly) return 'monthly reward limit reached';
  return '';
}
/* Money that comes back to the payer within the ring window, directly (B→A) or through one other account (B→C→A), or the
   same in reverse (A was paid by B, or by C who was paid by B). Returns the payment ids of the loop. */
async function ringPath(d, t, now) {
  const since = now - RULES.ringWindowMs, A = t.from_uid, B = t.to_uid;
  const back1 = await d.prepare("SELECT pid FROM transfers WHERE status = 'paid' AND from_uid = ? AND to_uid = ? AND ts > ? LIMIT 1").bind(B, A, since).first();
  if (back1) return [t.pid, back1.pid];
  const back2 = await d.prepare("SELECT x.pid AS p1, y.pid AS p2 FROM transfers x JOIN transfers y ON y.from_uid = x.to_uid WHERE x.status = 'paid' AND y.status = 'paid' AND x.from_uid = ? AND y.to_uid = ? AND x.ts > ? AND y.ts > ? AND x.to_uid <> ? AND x.to_uid <> ? LIMIT 1").bind(B, A, since, since, A, B).first();
  if (back2) return [t.pid, back2.p1, back2.p2];
  return null;
}
async function voidRing(d, pids) {
  for (const p of pids) await d.prepare("UPDATE rewards SET status = 'void', reason = 'circular payments' WHERE id = ? AND status IN ('held', 'pending')").bind('pay:' + p).run();
}

/* Called once a transfer is delivered ('paid'). Idempotent: the reward ID is tied to the payment, so a payment is rewarded at most once.
   Ineligible payments are also recorded (as 'void' with the reason), which permanently blocks a reward for that payment. */
export async function onTransferPaid(d, pid, now) {
  now = now || Date.now(); await rewardsDb(d);
  const t = await d.prepare('SELECT * FROM transfers WHERE pid = ?').bind(String(pid)).first();
  if (!t) return { ok: false, reason: 'unknown payment' };
  const id = 'pay:' + t.pid;
  if (await d.prepare('SELECT 1 AS x FROM rewards WHERE id = ?').bind(id).first()) return { ok: true, duplicate: true };
  let why = await paymentIneligible(d, t, now), amount = 0;
  if (!why) { amount = (await rewardFor(t.amount)).amount; if (!(amount > 0)) why = 'reward too small'; else why = await budgetLeft(d, now, amount); }
  const addr = await userAddr(d, t.from_uid);
  const status = why ? 'void' : addr ? 'pending' : 'held';
  await insert(d, { id, kind: 'payment', uid: t.from_uid, username: t.from_user, addr, amount: why ? 0 : amount, source_pid: t.pid, status, reason: why || (addr ? '' : 'waiting for wallet address'), ts: now });
  const out = { ok: true, reward: id, status, reason: why };
  if (!why) out.referral = await maybeReferral(d, t, now);
  return out;
}

/* Pays the referrer once, after the referred user's first eligible payment (not a payment to the referrer). */
async function maybeReferral(d, t, now) {
  const ref = await d.prepare("SELECT * FROM referrals WHERE referee_uid = ? AND status = 'recorded'").bind(t.from_uid).first();
  if (!ref) return null;
  if (t.to_uid === ref.referrer_uid) { await d.prepare("UPDATE referrals SET status = 'rejected', reason = ? WHERE referee_uid = ?").bind('payment was to the referrer', t.from_uid).run(); return { status: 'rejected' }; }
  const paid = await d.prepare("SELECT COALESCE(SUM(CAST(p.amount AS REAL)), 0) AS s FROM rewards r JOIN transfers p ON p.pid = r.source_pid WHERE r.uid = ? AND r.kind = 'payment' AND r.status <> 'void' AND p.to_uid <> ?").bind(t.from_uid, ref.referrer_uid).first();
  if (paid.s + 1e-9 < RULES.referralMinPaid) return { status: 'waiting' };
  const mm = await d.prepare("SELECT COUNT(*) AS n FROM rewards WHERE uid = ? AND kind = 'referral' AND month = ? AND " + ACTIVE).bind(ref.referrer_uid, monthOf(now)).first();
  const refAmt = Math.floor(RULES.referralValue / (await market()).refPrice * 1e7) / 1e7;
  let why = mm.n >= RULES.referralMonthly ? 'monthly referral limit reached' : await budgetLeft(d, now, refAmt);
  const ru = await d.prepare('SELECT username FROM users WHERE uid = ?').bind(ref.referrer_uid).first(), addr = await userAddr(d, ref.referrer_uid);
  const id = 'ref:' + t.from_uid;
  await insert(d, { id, kind: 'referral', uid: ref.referrer_uid, username: ru ? ru.username : '', addr, amount: why ? 0 : refAmt, source_pid: t.pid, status: why ? 'void' : addr ? 'pending' : 'held', reason: why || (addr ? '' : 'waiting for wallet address'), ts: now });
  await d.prepare('UPDATE referrals SET status = ?, reason = ?, qualified_ts = ? WHERE referee_uid = ?').bind(why ? 'rejected' : 'qualified', why || '', now, t.from_uid).run();
  return { status: why ? 'rejected' : 'qualified', reward: id };
}

/* A refunded payment never earns a reward. A reward not yet sent is voided; a reward already sent is not clawed back,
   but the refund is recorded as an adjustment against it. */
export async function onTransferRefunded(d, pid, now) {
  now = now || Date.now(); await rewardsDb(d);
  const id = 'pay:' + pid, r = await d.prepare('SELECT * FROM rewards WHERE id = ?').bind(id).first();
  if (!r) { await insert(d, { id, kind: 'payment', uid: '', amount: 0, source_pid: pid, status: 'void', reason: 'payment refunded', ts: now }); return { action: 'blocked' }; }
  if (r.status === 'held' || r.status === 'pending') { await d.prepare("UPDATE rewards SET status = 'void', reason = 'payment refunded' WHERE id = ? AND status IN ('held', 'pending')").bind(id).run(); return { action: 'voided' }; }
  if (r.status === 'sent' || r.status === 'claimed') { await d.prepare('INSERT INTO reward_adjustments (reward_id, kind, note, ts) VALUES (?, ?, ?, ?)').bind(id, 'refund_after_send', 'Payment refunded after the reward was sent; no claw-back', now).run(); return { action: 'adjusted' }; }
  return { action: 'none' };
}

/* When a user adds their wallet address, their held rewards become pending (still subject to the budget at payout time). */
export async function releaseHeld(d, uid) {
  await rewardsDb(d); const a = await userAddr(d, uid); if (!a) return 0;
  const r = await d.prepare("UPDATE rewards SET addr = ?, status = 'pending', reason = '' WHERE uid = ? AND status = 'held'").bind(a, String(uid)).run();
  // a changed wallet address also applies to rewards not yet in a payout batch (never to batched, sent or claimed ones)
  await d.prepare("UPDATE rewards SET addr = ? WHERE uid = ? AND status = 'pending' AND addr <> ?").bind(a, String(uid), a).run();
  return (r.meta && r.meta.changes) || 0;
}

/* Totals for one user, for the Rewards screen. */
export async function summary(d, uid) {
  await rewardsDb(d);
  const rows = (await d.prepare("SELECT status, kind, COALESCE(SUM(CAST(amount AS REAL)), 0) AS s, COUNT(*) AS n FROM rewards WHERE uid = ? AND status <> 'void' GROUP BY status, kind").bind(String(uid)).all()).results || [];
  const t = { earned: 0, held: 0, pending: 0, sent: 0, claimed: 0 };
  rows.forEach((x) => { t.earned += x.s; const k = x.status === 'batched' ? 'pending' : x.status; if (t[k] != null) t[k] += x.s; });
  return t;
}

/* Owner: verify or unverify a merchant (a FinPi user who receives business payments). */
export async function setMerchant(d, uid, verified, note, now) {
  await rewardsDb(d);
  await d.prepare('INSERT INTO reward_merchants (uid, status, note, ts) VALUES (?, ?, ?, ?) ON CONFLICT(uid) DO UPDATE SET status = excluded.status, note = excluded.note, ts = excluded.ts').bind(String(uid), verified ? 'verified' : 'removed', String(note || '').slice(0, 80), now || Date.now()).run();
}

/* Rewards recorded under the earlier rules (before the new rules went live) are honoured at their original amount,
   unless they fail a safety check. Runs automatically and once per reward; results are kept in reward_legacy. */
export const LEGACY_CUTOVER = Date.UTC(2026, 11, 7, 5, 9, 37);
async function legacyWhy(d, r) {
  const t = r.source_pid ? await d.prepare('SELECT * FROM transfers WHERE pid = ?').bind(r.source_pid).first() : null;
  if (!t || t.status !== 'paid') return 'payment not completed or refunded';
  if (!t.to_uid || t.from_uid === t.to_uid) return 'payment to yourself';
  const a = await userAddr(d, t.from_uid), b = await userAddr(d, t.to_uid);
  if (a && b && a === b) return 'same wallet on both sides';
  const W = RULES.ringWindowMs, lo = Number(t.ts) - W, hi = Number(t.ts) + W, A = t.from_uid, B = t.to_uid;
  const one = await d.prepare("SELECT 1 AS x FROM transfers WHERE status = 'paid' AND from_uid = ? AND to_uid = ? AND ts BETWEEN ? AND ? LIMIT 1").bind(B, A, lo, hi).first();
  if (one) return 'circular payments';
  const two = await d.prepare("SELECT 1 AS x FROM transfers x JOIN transfers y ON y.from_uid = x.to_uid WHERE x.status = 'paid' AND y.status = 'paid' AND x.from_uid = ? AND y.to_uid = ? AND x.to_uid <> ? AND x.to_uid <> ? AND x.ts BETWEEN ? AND ? AND y.ts BETWEEN ? AND ? LIMIT 1").bind(B, A, A, B, lo, hi, lo, hi).first();
  if (two) return 'circular payments';
  if (r.kind === 'referral') {
    const src = await d.prepare("SELECT status FROM rewards WHERE id = ?").bind('pay:' + r.source_pid).first();
    if (src && src.status === 'void') return 'qualifying payment reward cancelled';
  }
  return '';
}
export async function reviewLegacy(d, now) {
  await rewardsDb(d);
  await d.exec('CREATE TABLE IF NOT EXISTS reward_legacy (id TEXT PRIMARY KEY, kind TEXT, username TEXT, amount TEXT, result TEXT, why TEXT, ts INTEGER)');
  const rows = (await d.prepare("SELECT r.* FROM rewards r LEFT JOIN reward_legacy l ON l.id = r.id WHERE l.id IS NULL AND r.ts < ? AND r.status IN ('held', 'pending') ORDER BY CASE r.kind WHEN 'payment' THEN 0 ELSE 1 END, r.ts LIMIT 200").bind(LEGACY_CUTOVER).all()).results || [];
  let kept = 0, cancelled = 0;
  for (const r of rows) {
    const why = await legacyWhy(d, r);
    if (why) { await d.prepare("UPDATE rewards SET status = 'void', reason = ? WHERE id = ? AND status IN ('held', 'pending')").bind('earlier rules: ' + why, r.id).run(); cancelled++; }
    else kept++;
    await d.prepare('INSERT OR IGNORE INTO reward_legacy (id, kind, username, amount, result, why, ts) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(r.id, r.kind, r.username || '', String(r.amount), why ? 'cancelled' : 'kept', why, now || Date.now()).run();
  }
  return { reviewed: rows.length, kept, cancelled };
}
export async function legacyList(d) {
  await d.exec('CREATE TABLE IF NOT EXISTS reward_legacy (id TEXT PRIMARY KEY, kind TEXT, username TEXT, amount TEXT, result TEXT, why TEXT, ts INTEGER)');
  return (await d.prepare('SELECT l.id, l.kind, l.username, l.amount, l.result, l.why, r.status FROM reward_legacy l LEFT JOIN rewards r ON r.id = l.id ORDER BY l.result, l.id LIMIT 100').all()).results || [];
}
