// Earlier-rules rewards: automatic review (simulated database).
import { DatabaseSync } from 'node:sqlite';
import * as R from '../functions/_lib/rewards.js';
function D1() { const s = new DatabaseSync(':memory:'); return { exec: async (q) => s.exec(q), prepare(q) { let a = []; const st = s.prepare(q); return { bind(...x) { a = x; return this; }, async run() { const r = st.run(...a); return { meta: { changes: r.changes } }; }, async first() { return st.get(...a) || null; }, async all() { return { results: st.all(...a) }; } }; } }; }
let pass = 0, fail = 0; const ok = (n, c, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' · ' + x : '')); };
const C = R.LEGACY_CUTOVER, H = 3600000, A = (c) => 'G' + c.repeat(55);
const d = D1();
await d.exec('CREATE TABLE users (uid TEXT PRIMARY KEY, username TEXT, ts INTEGER, addr TEXT)');
await d.exec('CREATE TABLE transfers (pid TEXT PRIMARY KEY, from_uid TEXT, from_user TEXT, to_uid TEXT, to_user TEXT, amount TEXT, narr TEXT, status TEXT, a2u_id TEXT, a2u_txid TEXT, to_addr TEXT, err TEXT, ts INTEGER, done_ts INTEGER)');
for (const [u, a] of [['u1', A('A')], ['u2', A('B')], ['u3', A('C')], ['u4', A('D')], ['u5', A('A')], ['u6', A('E')], ['u7', A('F')], ['u8', A('G')]]) await d.prepare('INSERT INTO users VALUES (?, ?, 0, ?)').bind(u, u, a).run();
await R.rewardsDb(d);
const tx = async (pid, f, t, st, ts) => d.prepare('INSERT INTO transfers (pid, from_uid, to_uid, amount, status, ts) VALUES (?, ?, ?, ?, ?, ?)').bind(pid, f, t, '1', st, ts).run();
const rw = async (id, kind, uid, pid, status, ts) => d.prepare("INSERT INTO rewards (id, kind, uid, username, addr, amount, source_pid, status, reason, ts) VALUES (?, ?, ?, ?, ?, '10', ?, ?, '', ?)").bind(id, kind, uid, uid, A('Z'), pid, status, ts).run();
const T = C - 48 * H;
await tx('ok1', 'u1', 'u2', 'paid', T); await rw('pay:ok1', 'payment', 'u1', 'ok1', 'pending', T);                       // honest
await tx('rf', 'u3', 'u4', 'refunded', T); await rw('pay:rf', 'payment', 'u3', 'rf', 'pending', T);                     // refunded
await tx('sw', 'u5', 'u1', 'paid', T + H); await rw('pay:sw', 'payment', 'u5', 'sw', 'pending', T + H);                 // same wallet (u5 and u1 share A)
await tx('c1', 'u6', 'u7', 'paid', T); await tx('c2', 'u7', 'u6', 'paid', T + 2 * H); await rw('pay:c1', 'payment', 'u6', 'c1', 'held', T);   // straight back
await tx('t1', 'u2', 'u3', 'paid', T); await tx('t2', 'u3', 'u8', 'paid', T + H); await tx('t3', 'u8', 'u2', 'paid', T + 2 * H); await rw('pay:t1', 'payment', 'u2', 't1', 'pending', T);  // 3-account ring
await tx('lt', 'u4', 'u6', 'paid', T); await tx('lb', 'u6', 'u4', 'paid', T + 8 * 24 * H); await rw('pay:lt', 'payment', 'u4', 'lt', 'pending', T);  // returned after 8 days: honest
await rw('ref:u6', 'referral', 'u1', 'c1', 'pending', T);                                                                 // referral on a cancelled payment
await rw('ref:u2', 'referral', 'u3', 'ok1', 'pending', T);                                                                // referral on an honest payment
await tx('new', 'u1', 'u2', 'paid', C + H); await rw('pay:new', 'payment', 'u1', 'new', 'pending', C + H);              // after cutover: untouched
await tx('snt', 'u1', 'u3', 'refunded', T); await rw('pay:snt', 'payment', 'u1', 'snt', 'sent', T);                     // already sent: untouched
const r1 = await R.reviewLegacy(d, C + 100 * H);
const st = async (id) => (await d.prepare('SELECT status, reason, amount FROM rewards WHERE id = ?').bind(id).first());
ok('honest old payment reward kept at 10 FINPI', (await st('pay:ok1')).status === 'pending' && (await st('pay:ok1')).amount === '10');
ok('refunded payment: cancelled', (await st('pay:rf')).status === 'void' && /refunded/.test((await st('pay:rf')).reason));
ok('same wallet on both sides: cancelled', (await st('pay:sw')).status === 'void');
ok('money straight back within 7 days: cancelled (held reward too)', (await st('pay:c1')).status === 'void');
ok('three-account ring: cancelled', (await st('pay:t1')).status === 'void');
ok('money back only after 8 days: kept', (await st('pay:lt')).status === 'pending');
ok('referral whose qualifying payment was cancelled: cancelled', (await st('ref:u6')).status === 'void');
ok('referral on an honest payment: kept', (await st('ref:u2')).status === 'pending');
ok('reward after the cutover: not touched', (await st('pay:new')).status === 'pending' && !(await d.prepare("SELECT 1 AS x FROM reward_legacy WHERE id = 'pay:new'").first()));
ok('already sent reward: not touched', (await st('pay:snt')).status === 'sent');
ok('summary', r1.reviewed === 8 && r1.kept === 3 && r1.cancelled === 5, JSON.stringify(r1));
const r2 = await R.reviewLegacy(d, C + 200 * H); ok('runs once per reward', r2.reviewed === 0);
const L = await R.legacyList(d); ok('list for the owner', L.length === 8 && L.every((x) => x.result === 'kept' || x.why));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
