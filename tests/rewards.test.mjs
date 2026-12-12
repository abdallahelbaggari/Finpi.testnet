// Rewards rules (value-based, merchant-only, ring detection, pool-linked cap). Simulated database and market.
import { DatabaseSync } from 'node:sqlite';
import * as R from '../functions/_lib/rewards.js';
function D1() { const s = new DatabaseSync(':memory:'); return { exec: async (q) => s.exec(q), prepare(q) { let a = []; const st = s.prepare(q); return { bind(...x) { a = x; return this; }, async run() { const r = st.run(...a); return { meta: { changes: r.changes } }; }, async first() { return st.get(...a) || null; }, async all() { return { results: st.all(...a) }; } }; } }; }
let MK = null; R.MARKET.get = async () => MK;   // null = no pool yet → reference price 0.01
const T0 = Date.UTC(2026, 11, 8, 9, 0), H = 3600000, DAY = 24 * H;
const A = (c) => 'G' + c.repeat(55);
let pass = 0, fail = 0; const ok = (n, c, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' · ' + x : '')); };
async function setup(merchants) {
  const d = D1(); await d.exec('CREATE TABLE users (uid TEXT PRIMARY KEY, username TEXT, ts INTEGER, addr TEXT)');
  await d.exec('CREATE TABLE transfers (pid TEXT PRIMARY KEY, from_uid TEXT, from_user TEXT, to_uid TEXT, to_user TEXT, amount TEXT, narr TEXT, status TEXT, a2u_id TEXT, a2u_txid TEXT, to_addr TEXT, err TEXT, ts INTEGER, done_ts INTEGER)');
  for (const [u, n, a] of [['u1', 'amina', A('A')], ['u2', 'bello', A('B')], ['u3', 'chidi', A('C')], ['u4', 'dayo', A('D')], ['u5', 'emeka', ''], ['u6', 'fati', A('A')], ['u7', 'gana', A('G')], ['m1', 'shop1', A('M')], ['m2', 'shop2', A('N')], ['m3', 'shop3', A('P')]])
    await d.prepare('INSERT INTO users VALUES (?, ?, 0, ?)').bind(u, n, a || null).run();
  await R.rewardsDb(d);
  for (const m of merchants || ['m1', 'm2', 'm3']) await R.setMerchant(d, m, true, 'test', T0);
  return d; }
let n = 0; async function pay(d, from, to, amt, status, now) { const pid = 'p' + (++n); await d.prepare('INSERT INTO transfers (pid, from_uid, from_user, to_uid, amount, status, ts) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(pid, from, from, to, String(amt), status || 'paid', now).run(); return pid; }
const rw = async (d, id) => d.prepare('SELECT * FROM rewards WHERE id = ?').bind(id).first();
const near = (a, b) => Math.abs(Number(a) - b) < 1e-7;

// 1 · amount and eligibility
{ const d = await setup(); const p = await pay(d, 'u1', 'm1', 1, 'paid', T0); const r = await R.onTransferPaid(d, p, T0); const x = await rw(d, 'pay:' + p);
  ok('1 Test-Pi to a verified merchant earns 0.5% in FINPI at the reference price (0.5 FINPI at 0.01)', r.status === 'pending' && near(x.amount, 0.5), x.amount);
  MK = { price: 0.001, poolFinpi: 10000000 }; const p2 = await pay(d, 'u2', 'm1', 10, 'paid', T0); await R.onTransferPaid(d, p2, T0);
  ok('pool price below the 0.01 floor is not used: 10 Test-Pi at 0.001 still earns 5 FINPI', near((await rw(d, 'pay:' + p2)).amount, 5));
  MK = { price: 0.02, poolFinpi: 10000000 }; const p4 = await pay(d, 'u4', 'm1', 10, 'paid', T0); await R.onTransferPaid(d, p4, T0);
  ok('pool price above the floor is used: 10 Test-Pi at 0.02 → 2.5 FINPI', near((await rw(d, 'pay:' + p4)).amount, 2.5)); MK = null;
  ok('same payment twice: one reward only', (await R.onTransferPaid(d, p, T0 + 1000)).duplicate === true);
  const q = await pay(d, 'u1', 'u2', 5, 'paid', T0); ok('person-to-person transfer earns nothing', (await R.onTransferPaid(d, q, T0)).reason === 'not a verified merchant');
  await R.setMerchant(d, 'm2', false, 'off', T0); const q2 = await pay(d, 'u3', 'm2', 1, 'paid', T0); ok('merchant whose verification was removed earns nothing', (await R.onTransferPaid(d, q2, T0)).reason === 'not a verified merchant');
  const q3 = await pay(d, 'u3', 'm1', 0.09, 'paid', T0); ok('below 0.1 Test-Pi: no reward', (await R.onTransferPaid(d, q3, T0)).reason === 'below the minimum payment');
  for (const st of ['failed', 'refunded', 'approved', 'received', 'paying']) { const z = await pay(d, 'u4', 'm3', 1, st, T0); ok('status ' + st + ': no reward', (await R.onTransferPaid(d, z, T0)).reason === 'payment not completed'); }
  const z = await pay(d, 'm1', 'm1', 1, 'paid', T0); ok('payment to yourself: no reward', (await R.onTransferPaid(d, z, T0)).reason === 'payment to yourself');
  await d.prepare("INSERT INTO transfers (pid, from_uid, to_uid, amount, status, ts) VALUES ('ext', 'u4', '', '5', 'paid', ?)").bind(T0).run();
  ok('send to an outside address: no reward', (await R.onTransferPaid(d, 'ext', T0)).reason === 'not a payment to a FinPi user');
  await d.prepare("UPDATE users SET addr = ? WHERE uid = 'm3'").bind(A('A')).run(); const w = await pay(d, 'u1', 'm3', 1, 'paid', T0);
  ok('same wallet on both sides: no reward', (await R.onTransferPaid(d, w, T0)).reason === 'same wallet on both sides'); }
// 2 · farming defences
{ const d = await setup(['u2', 'u3', 'm1']);
  const a = await pay(d, 'u1', 'u2', 1, 'paid', T0); await R.onTransferPaid(d, a, T0);
  const b = await pay(d, 'u2', 'u1', 1, 'paid', T0 + H); await d.exec("UPDATE reward_merchants SET status = 'verified'"); await R.setMerchant(d, 'u1', true, '', T0);
  const rb = await R.onTransferPaid(d, b, T0 + H);
  ok('money straight back to the payer: no reward, and the first reward is voided', rb.reason === 'circular payments' && (await rw(d, 'pay:' + a)).status === 'void');
  const d2 = await setup(['u2', 'u3', 'u1']);
  const x1 = await pay(d2, 'u1', 'u2', 1, 'paid', T0), x2 = await pay(d2, 'u2', 'u3', 1, 'paid', T0 + H);
  await R.onTransferPaid(d2, x1, T0); await R.onTransferPaid(d2, x2, T0 + H);
  const x3 = await pay(d2, 'u3', 'u1', 1, 'paid', T0 + 2 * H); const r3 = await R.onTransferPaid(d2, x3, T0 + 2 * H);
  ok('three-account ring A→B→C→A: last payment refused and the whole ring voided', r3.reason === 'circular payments' && (await rw(d2, 'pay:' + x1)).status === 'void' && (await rw(d2, 'pay:' + x2)).status === 'void');
  const d3 = await setup(['u1', 'u2']);
  const y1 = await pay(d3, 'u1', 'u2', 1, 'paid', T0); await R.onTransferPaid(d3, y1, T0);
  const y2 = await pay(d3, 'u2', 'u1', 1, 'paid', T0 + 8 * DAY); ok('money back after the 7-day window: rewarded', (await R.onTransferPaid(d3, y2, T0 + 8 * DAY)).status === 'pending');
  const d4 = await setup(); const e1 = await pay(d4, 'u1', 'm1', 1, 'paid', T0); await R.onTransferPaid(d4, e1, T0);
  const e2 = await pay(d4, 'u1', 'm1', 1, 'paid', T0 + H); ok('same customer and merchant again within 24 h: no reward', (await R.onTransferPaid(d4, e2, T0 + H)).reason.startsWith('repeat payment'));
  const d5 = await setup(); let last, got = 0; const ms = ['m1', 'm2', 'm3'];
  for (let i = 0; i < 6; i++) { await R.setMerchant(d5, 'x' + i, true, '', T0); await d5.prepare('INSERT INTO users VALUES (?, ?, 0, ?)').bind('x' + i, 'x' + i, 'G' + ('X' + 'ABCDEF'[i]).padEnd(55, 'Q')).run(); const p = await pay(d5, 'u3', 'x' + i, 1, 'paid', T0 + i * 60000); last = await R.onTransferPaid(d5, p, T0 + i * 60000); if (last.status === 'pending') got++; }
  ok('daily limit: 5 rewards per customer, 6th refused', got === 5 && last.reason === 'daily reward limit reached', got + ' rewarded'); }
// 3 · wallet address
{ const d = await setup(); const p = await pay(d, 'u5', 'm1', 1, 'paid', T0); ok('no wallet address: held', (await R.onTransferPaid(d, p, T0)).status === 'held');
  await d.prepare("UPDATE users SET addr = ? WHERE uid = 'u5'").bind(A('E')).run(); await R.releaseHeld(d, 'u5'); ok('address added: pending with that address', (await rw(d, 'pay:' + p)).addr === A('E'));
  await d.prepare("UPDATE users SET addr = ? WHERE uid = 'u5'").bind(A('F')).run(); await R.releaseHeld(d, 'u5'); ok('address changed: unbatched reward follows it', (await rw(d, 'pay:' + p)).addr === A('F')); }
// 4 · referrals
{ const d = await setup();
  ok('self-referral refused', (await R.recordReferral(d, 'u1', 'amina', T0)) === 'You cannot refer yourself');
  ok('same wallet as the referrer refused', (await R.recordReferral(d, 'u6', 'amina', T0)) === 'The same wallet cannot refer itself');
  ok('referral recorded', (await R.recordReferral(d, 'u2', 'amina', T0)) === '');
  ok('mutual referral refused', (await R.recordReferral(d, 'u1', 'bello', T0)) === 'Mutual referrals are not allowed');
  const p1 = await pay(d, 'u2', 'm1', 0.5, 'paid', T0 + H); const r1 = await R.onTransferPaid(d, p1, T0 + H);
  ok('referred user below 1 Test-Pi of merchant payments: referral waits', r1.referral && r1.referral.status === 'waiting');
  const p2 = await pay(d, 'u2', 'm2', 0.5, 'paid', T0 + 2 * H); const r2 = await R.onTransferPaid(d, p2, T0 + 2 * H); const x = await rw(d, 'ref:u2');
  ok('threshold reached: referrer earns 0.5 Test-Pi worth (50 FINPI at 0.01)', r2.referral && r2.referral.status === 'qualified' && x.uid === 'u1' && near(x.amount, 50), x && x.amount);
  const p3 = await pay(d, 'u2', 'm3', 1, 'paid', T0 + 3 * H); await R.onTransferPaid(d, p3, T0 + 3 * H);
  ok('referral paid once', (await d.prepare("SELECT COUNT(*) AS n FROM rewards WHERE kind = 'referral'").first()).n === 1);
  const pp = await pay(d, 'u4', 'm1', 1, 'paid', T0 + 4 * H); await R.onTransferPaid(d, pp, T0 + 4 * H);
  ok('referral after the first payment refused', (await R.recordReferral(d, 'u4', 'amina', T0 + 5 * H)) === 'Referrals must be recorded before the first payment'); }
// 5 · refunds
{ const d = await setup(); const p = await pay(d, 'u1', 'm1', 1, 'paid', T0); await R.onTransferPaid(d, p, T0);
  ok('refund before payout: voided', (await R.onTransferRefunded(d, p, T0 + H)).action === 'voided');
  const p2 = await pay(d, 'u3', 'm2', 1, 'paid', T0); await R.onTransferPaid(d, p2, T0); await d.prepare("UPDATE rewards SET status = 'sent' WHERE id = ?").bind('pay:' + p2).run();
  ok('refund after payout: adjustment, no claw-back', (await R.onTransferRefunded(d, p2, T0 + H)).action === 'adjusted' && (await rw(d, 'pay:' + p2)).status === 'sent'); }
// 6 · budgets
{ const d = await setup(); MK = { price: 0.01, poolFinpi: 150 };   // 1% of pool = 1.5 FINPI a day = 3 rewards of 0.5
  let st = []; for (const [u, m] of [['u1', 'm1'], ['u2', 'm2'], ['u3', 'm3'], ['u4', 'm1']]) { const p = await pay(d, u, m, 1, 'paid', T0); st.push((await R.onTransferPaid(d, p, T0)).reason || 'ok'); }
  ok('daily cap = 1% of the FINPI in the pool', st.join(',') === 'ok,ok,ok,daily cap reached', st.join(','));
  const p = await pay(d, 'u4', 'm2', 1, 'paid', T0 + DAY); ok('cap resets the next UTC day', (await R.onTransferPaid(d, p, T0 + DAY)).status === 'pending'); MK = null;
  const d2 = await setup(); const sy = R.RULES.yearBudget; R.RULES.yearBudget = 1;
  const a1 = await pay(d2, 'u1', 'm1', 1, 'paid', T0), a2 = await pay(d2, 'u3', 'm2', 1, 'paid', T0), a3 = await pay(d2, 'u4', 'm3', 1, 'paid', T0);
  const res = [(await R.onTransferPaid(d2, a1, T0)).reason, (await R.onTransferPaid(d2, a2, T0)).reason, (await R.onTransferPaid(d2, a3, T0)).reason];
  ok('year budget is a hard maximum (test budget 1 = 2 rewards of 0.5)', res[0] === '' && res[1] === '' && res[2] === 'year budget reached', JSON.stringify(res)); R.RULES.yearBudget = sy; }
// 7 · monthly limit and the 30-day average price
{ const d = await setup(); const ms = ['x0', 'x1', 'x2', 'x3', 'x4'];
  for (let i = 0; i < 5; i++) { await R.setMerchant(d, ms[i], true, '', T0); await d.prepare('INSERT INTO users VALUES (?, ?, 0, ?)').bind(ms[i], ms[i], 'G' + ('Y' + 'ABCDE'[i]).padEnd(55, 'Q')).run(); }
  let got = 0, wrong = 0;
  for (let day = 0; day < 20; day++) for (let i = 0; i < 5; i++) { const t = T0 + day * DAY + i * 60000, p = await pay(d, 'u3', ms[i], 1, 'paid', t); const r = await R.onTransferPaid(d, p, t); if (r.status === 'pending') got++; else wrong++; }
  const t101 = T0 + 20 * DAY, p101 = await pay(d, 'u3', 'x0', 1, 'paid', t101), r101 = await R.onTransferPaid(d, p101, t101);
  ok('monthly limit: 100 rewards per customer, 101st refused', got === 100 && wrong === 0 && r101.reason === 'monthly reward limit reached', got + ' rewarded, 101st: ' + r101.reason);
  const t102 = Date.UTC(2027, 0, 2, 9, 0), p102 = await pay(d, 'u3', 'x0', 1, 'paid', t102);
  ok('monthly limit resets in the next UTC month', (await R.onTransferPaid(d, p102, t102)).status === 'pending'); }
{ const D30 = 30 * DAY, now = Date.UTC(2026, 11, 12);
  ok('average price: no events gives none', R.twap([], now) === null);
  ok('average price: one steady price', near(R.twap([{ t: now - 5 * DAY, price: 0.01 }], now), 0.01));
  ok('average price: young pool averaged over its own life (0.01 for 28 days, 0.4 for 2)', near(R.twap([{ t: now - 30 * DAY, price: 0.01 }, { t: now - 2 * DAY, price: 0.4 }], now), (0.01 * 28 + 0.4 * 2) / 30));
  ok('average price: price before the window counts (0.05 then 0.2 for the last 10 days)', near(R.twap([{ t: now - 40 * DAY, price: 0.05 }, { t: now - 10 * DAY, price: 0.2 }], now), (0.05 * 20 + 0.2 * 10) / 30));
  ok('average price: events after now are ignored', near(R.twap([{ t: now - DAY, price: 0.3 }, { t: now + DAY, price: 9 }], now), 0.3));
  MK = { price: 0.4211, poolFinpi: 25000, twap: 0.1 }; let rf = await R.rewardFor(10);
  ok('rising market: pool price is highest, reward unchanged (10 Test-Pi at 0.4211 = 0.1187 FINPI)', near(rf.amount, Math.floor(0.05 / 0.4211 * 1e7) / 1e7) && rf.price === 0.4211, String(rf.amount));
  MK = { price: 0.05, poolFinpi: 25000, twap: 0.2 }; rf = await R.rewardFor(10);
  ok('falling market: the 30-day average is used, so fewer FINPI than at the pool price (0.25, not 1)', near(rf.amount, 0.25) && rf.price === 0.2, String(rf.amount));
  ok('redemption price is not affected by the average', (await R.finpiPrice()) === 0.05);
  MK = { price: 0.005, poolFinpi: 25000, twap: 0.004 }; rf = await R.rewardFor(10);
  ok('below the floor: 0.01 is used (5 FINPI)', near(rf.amount, 5) && rf.price === 0.01, String(rf.amount));
  MK = { price: 0.3, poolFinpi: 25000, twap: null }; rf = await R.rewardFor(10);
  ok('average unavailable: pool price with floor, as before', near(rf.amount, Math.floor(0.05 / 0.3 * 1e7) / 1e7) && rf.price === 0.3, String(rf.amount));
  MK = null; rf = await R.rewardFor(10);
  ok('no pool: floor price 0.01', near(rf.amount, 5) && rf.price === 0.01);
  MK = { price: 0.05, poolFinpi: 25000, twap: 0.2 };
  const d = await setup(); const p = await pay(d, 'u1', 'm1', 10, 'paid', T0); await R.onTransferPaid(d, p, T0);
  ok('stored reward uses the reference price (10 Test-Pi, price 0.05, average 0.2 = 0.25 FINPI)', near((await rw(d, 'pay:' + p)).amount, 0.25), String((await rw(d, 'pay:' + p)).amount)); MK = null; }
ok('parameters: 0.5% · ref price 0.01 · merchants only · 7-day claim delay · 7-day ring window · cap 1% of pool', R.RULES.rateBps === 50 && R.RULES.refPrice === 0.01 && R.RULES.merchantOnly && R.RULES.claimDelayMs === 7 * DAY && R.RULES.ringWindowMs === 7 * DAY && R.RULES.poolCapPct === 1 && R.RULES.twapMs === 30 * DAY);
console.log('\n' + pass + ' passed, ' + fail + ' failed');
