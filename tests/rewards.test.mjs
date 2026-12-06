import { DatabaseSync } from 'node:sqlite';
import * as R from '../functions/_lib/rewards.js';
// D1-compatible adapter over SQLite
function D1() { const s = new DatabaseSync(':memory:'); return {
  exec: async (q) => s.exec(q),
  prepare(q) { let args = []; const st = s.prepare(q); return { bind(...a) { args = a; return this; },
    async run() { const r = st.run(...args); return { meta: { changes: r.changes } }; }, async first() { return st.get(...args) || null; }, async all() { return { results: st.all(...args) }; } }; } }; }
const T0 = Date.UTC(2026, 11, 5, 9, 0), H = 3600000;
const A = (c) => 'G' + c.repeat(55);
let pass = 0, fail = 0; const ok = (name, c, extra) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + name + (extra ? ' · ' + extra : '')); };
async function setup() {
  const d = D1(); await d.exec('CREATE TABLE users (uid TEXT PRIMARY KEY, username TEXT, ts INTEGER, addr TEXT)');
  await d.exec('CREATE TABLE transfers (pid TEXT PRIMARY KEY, from_uid TEXT, from_user TEXT, to_uid TEXT, to_user TEXT, amount TEXT, narr TEXT, status TEXT, a2u_id TEXT, a2u_txid TEXT, to_addr TEXT, err TEXT, ts INTEGER, done_ts INTEGER)');
  for (const [u, n, a] of [['u1', 'amina', A('A')], ['u2', 'bello', A('B')], ['u3', 'chidi', A('C')], ['u4', 'dayo', A('D')], ['u5', 'emeka', ''], ['u6', 'fati', A('A')], ['u7', 'gana', A('G')]])
    await d.prepare('INSERT INTO users VALUES (?, ?, 0, ?)').bind(u, n, a || null).run();
  return d; }
let n = 0; async function pay(d, from, to, amt, status, now) { const pid = 'p' + (++n); await d.prepare('INSERT INTO transfers (pid, from_uid, from_user, to_uid, amount, status, ts) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(pid, from, from, to, String(amt), status || 'paid', now).run(); return pid; }
const rw = async (d, id) => d.prepare('SELECT * FROM rewards WHERE id = ?').bind(id).first();

// 1 · reward calculation
{ const d = await setup(); const p = await pay(d, 'u1', 'u2', 1, 'paid', T0); const r = await R.onTransferPaid(d, p, T0); const x = await rw(d, 'pay:' + p);
  ok('eligible payment earns 10 FINPI, pending', r.status === 'pending' && Number(x.amount) === 10 && x.addr === A('A'));
  const r2 = await R.onTransferPaid(d, p, T0 + 1000); const c = await d.prepare('SELECT COUNT(*) AS n FROM rewards').first();
  ok('same payment twice: one reward only (duplicate prevented)', r2.duplicate && c.n === 1);
  const p2 = await pay(d, 'u1', 'u3', 0.09, 'paid', T0); ok('below 0.1 Test-Pi: no reward', (await R.onTransferPaid(d, p2, T0)).reason === 'below the minimum payment');
  const p3 = await pay(d, 'u1', 'u3', 0.1, 'paid', T0); ok('exactly 0.1 Test-Pi: rewarded', (await R.onTransferPaid(d, p3, T0)).status === 'pending');
  for (const st of ['failed', 'refunded', 'approved', 'received', 'paying']) { const q = await pay(d, 'u4', 'u3', 1, st, T0); ok('status ' + st + ': no reward', (await R.onTransferPaid(d, q, T0)).reason === 'payment not completed'); }
  const q = await pay(d, 'u4', 'u4', 1, 'paid', T0); ok('payment to yourself: no reward', (await R.onTransferPaid(d, q, T0)).reason === 'payment to yourself');
  await d.prepare("INSERT INTO transfers (pid, from_uid, to_uid, amount, status, ts, to_addr) VALUES ('addr1', 'u4', '', '5', 'paid', ?, ?)").bind(T0, A('Z')).run();
  ok('send to an outside address: no reward', (await R.onTransferPaid(d, 'addr1', T0)).reason === 'not a payment to a FinPi user');
  const q2 = await pay(d, 'u1', 'u6', 1, 'paid', T0); ok('two accounts with the same wallet: no reward', (await R.onTransferPaid(d, q2, T0)).reason === 'same wallet on both sides');
  ok('unknown payment: nothing recorded', (await R.onTransferPaid(d, 'nope', T0)).ok === false);
}
// 2 · fraud prevention: pairs, limits
{ const d = await setup();
  const a = await pay(d, 'u1', 'u2', 1, 'paid', T0); await R.onTransferPaid(d, a, T0);
  const b = await pay(d, 'u1', 'u2', 1, 'paid', T0 + H); ok('same pair again within 24 h: no reward', (await R.onTransferPaid(d, b, T0 + H)).reason.startsWith('repeat payment'));
  const c = await pay(d, 'u2', 'u1', 1, 'paid', T0 + 2 * H); ok('back-and-forth (reverse direction) within 24 h: no reward', (await R.onTransferPaid(d, c, T0 + 2 * H)).reason.startsWith('repeat payment'));
  const e = await pay(d, 'u1', 'u2', 1, 'paid', T0 + 25 * H); ok('same pair after 24 h: rewarded', (await R.onTransferPaid(d, e, T0 + 25 * H)).status === 'pending');
  const d2 = await setup(); let last; const targets = ['u2', 'u3', 'u4', 'u5', 'u7', 'u6'];
  for (let i = 0; i < 6; i++) { const p = await pay(d2, 'u3', targets[i] === 'u3' ? 'u1' : targets[i], 1, 'paid', T0 + i * 60000); last = await R.onTransferPaid(d2, p, T0 + i * 60000); }
  const cnt = await d2.prepare("SELECT COUNT(*) AS n FROM rewards WHERE uid = 'u3' AND status <> 'void'").first();
  ok('daily limit: 5 rewards, 6th refused', cnt.n === 5 && last.reason === 'daily reward limit reached', cnt.n + ' rewarded');
  const d3 = await setup(); let got = 0, lastR;
  for (let day = 0; day < 25; day++) for (let k = 0; k < 5; k++) { const to = ['u2', 'u3', 'u4', 'u5', 'u7'][k]; const t = Date.UTC(2026, 11, 1 + day, 1 + k); const p = await pay(d3, 'u1', to, 1, 'paid', t); lastR = await R.onTransferPaid(d3, p, t); if (lastR.status === 'pending') got++; }
  ok('monthly limit: 100 rewards, then refused', got === 100 && lastR.reason === 'monthly reward limit reached', got + ' rewarded in December');
}
// 3 · wallet address and held rewards
{ const d = await setup(); const p = await pay(d, 'u5', 'u1', 1, 'paid', T0); const r = await R.onTransferPaid(d, p, T0);
  ok('no wallet address: reward held, not payable', r.status === 'held');
  await d.prepare("UPDATE users SET addr = ? WHERE uid = 'u5'").bind(A('E')).run(); const k = await R.releaseHeld(d, 'u5'); const x = await rw(d, 'pay:' + p);
  ok('wallet address added: held reward becomes pending', k === 1 && x.status === 'pending' && x.addr === A('E'));
  await d.prepare("UPDATE users SET addr = ? WHERE uid = 'u5'").bind(A('F')).run(); await R.releaseHeld(d, 'u5');
  ok('wallet address changed: pending reward follows the new address', (await rw(d, 'pay:' + p)).addr === A('F'));
  await d.prepare("UPDATE rewards SET status = 'batched' WHERE id = ?").bind('pay:' + p).run(); await d.prepare("UPDATE users SET addr = ? WHERE uid = 'u5'").bind(A('G')).run(); await R.releaseHeld(d, 'u5');
  ok('wallet address changed: batched reward keeps its address', (await rw(d, 'pay:' + p)).addr === A('F')); }
// 4 · referrals
{ const d = await setup();
  ok('self-referral refused', (await R.recordReferral(d, 'u1', 'amina', T0)) === 'You cannot refer yourself');
  ok('same wallet as referrer refused (duplicate account)', (await R.recordReferral(d, 'u6', 'amina', T0)) === 'The same wallet cannot refer itself');
  ok('unknown referrer refused', (await R.recordReferral(d, 'u2', 'nobody', T0)) === 'Referrer not found');
  ok('referral recorded', (await R.recordReferral(d, 'u2', 'amina', T0)) === '');
  ok('second referral for the same account refused', (await R.recordReferral(d, 'u2', 'chidi', T0)) === 'A referral is already recorded for this account');
  ok('mutual referral refused', (await R.recordReferral(d, 'u1', 'bello', T0)) === 'Mutual referrals are not allowed');
  const p = await pay(d, 'u2', 'u3', 1, 'paid', T0 + H); const r = await R.onTransferPaid(d, p, T0 + H); const x = await rw(d, 'ref:u2');
  ok('first eligible payment qualifies the referral: 50 FINPI to referrer', r.referral && r.referral.status === 'qualified' && x.uid === 'u1' && Number(x.amount) === 50);
  const p2 = await pay(d, 'u2', 'u4', 1, 'paid', T0 + 2 * H); await R.onTransferPaid(d, p2, T0 + 2 * H);
  ok('referral paid once only', (await d.prepare("SELECT COUNT(*) AS n FROM rewards WHERE kind = 'referral'").first()).n === 1);
  const pp = await pay(d, 'u4', 'u7', 1, 'paid', T0 + 3 * H); await R.onTransferPaid(d, pp, T0 + 3 * H); ok('referral after the first payment refused', (await R.recordReferral(d, 'u4', 'amina', T0 + 4 * H)) === 'Referrals must be recorded before the first payment');
  const d2 = await setup(); await R.recordReferral(d2, 'u3', 'amina', T0); const q = await pay(d2, 'u3', 'u1', 1, 'paid', T0 + H); const rr = await R.onTransferPaid(d2, q, T0 + H);
  ok('first payment to the referrer: referral rejected', rr.referral && rr.referral.status === 'rejected');
  const d3 = await setup(); await d3.exec("INSERT INTO users VALUES ('x1','x1',0,'" + A('Q') + "')"); await R.recordReferral(d3, 'x1', 'amina', T0);
  await d3.exec("INSERT INTO users VALUES ('x2','x2',0,'" + A('Q') + "')"); ok('second account with an already-referred wallet refused', (await R.recordReferral(d3, 'x2', 'bello', T0)) === 'This wallet was already referred');
  const d4 = await setup(); let qual = 0;
  for (let i = 0; i < 11; i++) { const uid = 'n' + i, addr = 'G' + String.fromCharCode(75 + (i % 10)).repeat(54) + i % 10; await d4.prepare('INSERT INTO users VALUES (?, ?, 0, ?)').bind(uid, uid, 'G' + ('N' + 'ABCDEFGHIJK'[i]).padEnd(55, 'X')).run();
    await R.recordReferral(d4, uid, 'gana', T0); const p = await pay(d4, uid, 'u2', 1, 'paid', T0 + i * 60000); const r = await R.onTransferPaid(d4, p, T0 + i * 60000); if (r.referral && r.referral.status === 'qualified') qual++; }
  ok('referrer monthly limit: 10 referral rewards, 11th refused', qual === 10, qual + ' qualified');
}
// 5 · refunds
{ const d = await setup();
  const p = await pay(d, 'u1', 'u2', 1, 'paid', T0); await R.onTransferPaid(d, p, T0); const a = await R.onTransferRefunded(d, p, T0 + H);
  ok('refund before payout: reward voided', a.action === 'voided' && (await rw(d, 'pay:' + p)).status === 'void');
  const p2 = await pay(d, 'u3', 'u4', 1, 'paid', T0); await R.onTransferPaid(d, p2, T0); await d.prepare("UPDATE rewards SET status = 'sent' WHERE id = ?").bind('pay:' + p2).run();
  const b = await R.onTransferRefunded(d, p2, T0 + H); const adj = await d.prepare('SELECT * FROM reward_adjustments WHERE reward_id = ?').bind('pay:' + p2).first();
  ok('refund after payout: adjustment recorded, no claw-back', b.action === 'adjusted' && adj && (await rw(d, 'pay:' + p2)).status === 'sent');
  const p3 = 'p-refunded-first'; await R.onTransferRefunded(d, p3, T0); await d.prepare("INSERT INTO transfers (pid, from_uid, to_uid, amount, status, ts) VALUES (?, 'u4', 'u7', '1', 'paid', ?)").bind(p3, T0).run();
  ok('refunded payment can never be rewarded later', (await R.onTransferPaid(d, p3, T0 + H)).duplicate === true && (await rw(d, 'pay:' + p3)).status === 'void'); }
// 6 · budgets
{ const d = await setup(); const save = R.RULES.dailyCap; R.RULES.dailyCap = 30;
  let st = []; for (const to of ['u2', 'u3', 'u4', 'u7']) { const p = await pay(d, 'u1', to, 1, 'paid', T0); st.push((await R.onTransferPaid(d, p, T0)).reason || 'ok'); }
  ok('daily distribution cap enforced (test cap 30 = 3 rewards)', st.join(',') === 'ok,ok,ok,daily cap reached', st.join(','));
  const p = await pay(d, 'u3', 'u2', 1, 'paid', T0 + 24 * H); ok('cap resets the next UTC day', (await R.onTransferPaid(d, p, T0 + 24 * H)).status === 'pending'); R.RULES.dailyCap = save;
  const d2 = await setup(); const sy = R.RULES.yearBudget; R.RULES.yearBudget = 25;
  const a1 = await pay(d2, 'u1', 'u2', 1, 'paid', T0), a2 = await pay(d2, 'u3', 'u4', 1, 'paid', T0), a3 = await pay(d2, 'u7', 'u2', 1, 'paid', T0);
  const res = [(await R.onTransferPaid(d2, a1, T0)).reason, (await R.onTransferPaid(d2, a2, T0)).reason, (await R.onTransferPaid(d2, a3, T0)).reason];
  ok('year budget is a hard maximum (test budget 25 = 2 rewards)', res[0] === '' && res[1] === '' && res[2] === 'year budget reached', JSON.stringify(res)); R.RULES.yearBudget = sy;
  const s = await R.summary(d2, 'u1'); ok('summary totals', s.earned === 10 && s.pending === 10); }
// 7 · real parameters as configured
ok('parameters: 10 / 0.1 / 5 / 100 / 50 / 10 / 10,000 / 400,000,000', [R.RULES.perPayment, R.RULES.minPayment, R.RULES.userDaily, R.RULES.userMonthly, R.RULES.referral, R.RULES.referralMonthly, R.RULES.dailyCap, R.RULES.yearBudget].join('/') === '10/0.1/5/100/50/10/10000/400000000');
console.log('\n' + pass + ' passed, ' + fail + ' failed');
