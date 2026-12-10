// Stage 2 tests: owner proof, exactly-once payouts, failures, interruptions, liquidity reserve. Simulated database and blockchain.
import { DatabaseSync } from 'node:sqlite';
import { webcrypto } from 'node:crypto';
import * as R from '../functions/_lib/rewards.js';
import * as P from '../functions/_lib/payouts.js';
import { accountFromBytes } from '../functions/_lib/stellar.js';
function D1() { const s = new DatabaseSync(':memory:'); return { exec: async (q) => s.exec(q), prepare(q) { let a = []; const st = s.prepare(q); return { bind(...x) { a = x; return this; }, async run() { const r = st.run(...a); return { meta: { changes: r.changes } }; }, async first() { return st.get(...a) || null; }, async all() { return { results: st.all(...a) }; } }; } }; }
let pass = 0, fail = 0; const ok = (n, c, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' · ' + x : '')); };
// a real Ed25519 owner key, as the distributor
const kp = await webcrypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
const raw = new Uint8Array(await webcrypto.subtle.exportKey('raw', kp.publicKey)); P.CFG.distributor = accountFromBytes(raw);
const other = await webcrypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
const sign = async (nonce, key) => Buffer.from(await webcrypto.subtle.sign({ name: 'Ed25519' }, (key || kp).privateKey, new TextEncoder().encode(nonce))).toString('base64');
const addr = (c) => accountFromBytes(new Uint8Array(32).fill(c));
// simulated Pi Testnet
const CH = { finpi: 3999999895 + 1000000000, native: 100, sponsoring: 0, txs: {}, cbs: {}, claims: {}, noHistory: {} };
globalThis.fetch = async (url) => { const u = new URL(url), p = u.pathname, J = (o, s) => new Response(JSON.stringify(o), { status: s || 200 });
  if (p === '/accounts/' + P.CFG.distributor) return J({ subentry_count: 1, num_sponsoring: CH.sponsoring, balances: [{ asset_type: 'native', balance: String(CH.native) }, { asset_code: 'FINPI', asset_issuer: P.ISSUER, balance: String(CH.finpi) }] });
  if (p === '/ledgers') return J({ _embedded: { records: [{ base_reserve_in_stroops: 5000000 }] } });
  let m = p.match(/^\/transactions\/([a-f0-9]{64})(\/(operations|effects))?$/);
  if (m) { const t = CH.txs[m[1]]; if (!t) return J({}, 404); if (!m[2]) return J({ successful: t.ok, source_account: t.src, fee_charged: String(t.fee) });
    if (m[3] === 'operations') return J({ _embedded: { records: t.ops } }); return J({ _embedded: { records: t.ok ? t.ops.map((o, i) => ({ type: 'claimable_balance_created', balance_id: t.h.slice(0, 8) + i })) : [] } }); }
  m = p.match(/^\/claimable_balances\/([^/]+)\/operations$/); if (m) { if (CH.noHistory[m[1]]) return J({}, 503); const c = CH.claims[m[1]];
    const recs = [{ type: 'create_claimable_balance', transaction_successful: true }]; if (c) recs.unshift({ type: 'claim_claimable_balance', balance_id: m[1], claimant: c.who, source_account: c.who, transaction_hash: c.hash, transaction_successful: true }); return J({ _embedded: { records: recs } }); }
  m = p.match(/^\/claimable_balances\/(.+)$/); if (m) return CH.cbs[m[1]] ? J({ id: m[1] }) : J({}, 404);
  return J({}, 404); };
// the blockchain applying a signed batch transaction (all operations or none)
let hn = 0; const H = () => (++hn).toString(16).padStart(64, 'a');
function land(hash, items, okk, src) { const ops = items.map((r) => ({ type: 'create_claimable_balance', asset: 'FINPI:' + P.ISSUER, amount: String(r.amount), claimants: [{ destination: r.addr }] }));
  CH.txs[hash] = { h: hash, ok: okk, src: src || P.CFG.distributor, fee: 100000 * items.length, ops };
  CH.native -= 0.01 * items.length; if (okk) { items.forEach((r, i) => { CH.cbs[hash.slice(0, 8) + i] = 1; }); CH.finpi -= items.reduce((s, r) => s + Number(r.amount), 0); CH.sponsoring += items.length; } }
async function setup() { const d = D1(); await d.exec('CREATE TABLE users (uid TEXT PRIMARY KEY, username TEXT, ts INTEGER, addr TEXT)');
  await d.exec('CREATE TABLE transfers (pid TEXT PRIMARY KEY, from_uid TEXT, from_user TEXT, to_uid TEXT, to_user TEXT, amount TEXT, narr TEXT, status TEXT, a2u_id TEXT, a2u_txid TEXT, to_addr TEXT, err TEXT, ts INTEGER, done_ts INTEGER)'); await R.rewardsDb(d); await P.payoutDb(d); return d; }
let rn = 0; async function reward(d, a, amt) { const id = 'pay:t' + (++rn); await d.prepare("INSERT INTO transfers (pid, from_uid, to_uid, amount, status, ts) VALUES (?, ?, 'shop', '1', 'paid', ?)").bind('t' + rn, 'u' + rn, rn).run(); await d.prepare("INSERT INTO rewards (id, kind, uid, username, addr, amount, source_pid, status, day, month, yr, ts) VALUES (?, 'payment', ?, ?, ?, ?, ?, 'pending', '2026-12-05', '2026-12', 0, ?)").bind(id, 'u' + rn, 'user' + rn, a, String(amt || 10), 't' + rn, rn).run(); return id; }
const st = async (d, id) => (await d.prepare('SELECT status FROM rewards WHERE id = ?').bind(id).first()).status;
const owner = async (d, key) => { const n = await P.newChallenge(d); return { nonce: n, sig: await sign(n, key) }; };
const NOW = () => Math.floor(Date.now() / 1000);

// 1 · owner proof
{ const d = await setup(); const o = await owner(d); ok('owner signature with the distributor key accepted', await P.ownerOk(d, o.nonce, o.sig));
  ok('same challenge cannot be used twice', !(await P.ownerOk(d, o.nonce, o.sig)));
  const o2 = await owner(d, other); ok('signature from another key refused', !(await P.ownerOk(d, o2.nonce, o2.sig)));
  ok('made-up challenge refused', !(await P.ownerOk(d, 'finpi-payout:fake', o.sig)));
  const o3 = await owner(d); ok('expired challenge refused', !(await P.ownerOk(d, o3.nonce, o3.sig, Date.now() + 400000))); }
// 2 · prepare: batch limit, invalid addresses, resume after refresh
{ const d = await setup(); const ids = []; for (let i = 1; i <= 5; i++) ids.push(await reward(d, addr(i)));
  const bad = await reward(d, 'GBADADDRESS'); const p = await P.prepare(d, 50);
  ok('batch limited to 3 rewards even if 50 requested', p.ok && p.batch.items.length === 3, p.batch && p.batch.items.length + ' items');
  ok('locked rewards are marked batched', (await st(d, ids[0])) === 'batched' && (await st(d, ids[3])) === 'pending');
  const again = await P.prepare(d, 3); ok('second prepare returns the same unfinished batch (refresh, double click)', again.resumed && again.batch.id === p.batch.id);
  const d2 = await setup(); const b1 = await reward(d2, 'GBADADDRESS'); const g = await reward(d2, addr(9)); const p2 = await P.prepare(d2, 3);
  ok('invalid wallet address: reward voided and left out, batch continues', (await st(d2, b1)) === 'void' && p2.batch.items.length === 1 && p2.batch.items[0].id === g); }
// 3 · happy path: register, land, verify
{ const d = await setup(); const ids = [await reward(d, addr(11)), await reward(d, addr(12)), await reward(d, addr(13))];
  const p = await P.prepare(d, 3); const h = H(); const r = await P.register(d, p.batch.id, h, NOW() + 300);
  ok('hash recorded before sending', r.ok && (await st(d, ids[0])) === 'batched');
  const w = await P.verify(d, p.batch.id); ok('before it reaches the blockchain: still waiting, nothing marked sent', w.waiting && (await st(d, ids[0])) === 'batched');
  land(h, p.batch.items, true); const v = await P.verify(d, p.batch.id);
  const rows = (await d.prepare('SELECT status, tx_hash, cb_id FROM rewards WHERE batch_id = ?').bind(p.batch.id).all()).results;
  ok('confirmed on the blockchain: each reward sent with its hash and claimable-balance ID', v.confirmed && rows.every((x) => x.status === 'sent' && x.tx_hash === h && x.cb_id));
  ok('Test-Pi reserve measured from the blockchain', v.measured_reserve === '0.5', 'measured ' + v.measured_reserve + ' per balance (simulated chain uses 0.5)');
  const v2 = await P.verify(d, p.batch.id); ok('verifying again changes nothing', (await st(d, ids[0])) === 'sent' && v2.ok);
  ok('register again after confirmation refused', !(await P.register(d, p.batch.id, H(), NOW() + 300)).ok);
  const cb0 = h.slice(0, 8) + '0', cb1 = h.slice(0, 8) + '1', cb2 = h.slice(0, 8) + '2';
  delete CH.cbs[cb0]; CH.claims[cb0] = { who: addr(11), hash: 'c'.repeat(64) };
  await P.syncClaims(d); const c0 = await d.prepare('SELECT status, claim_tx, claimant FROM rewards WHERE id = ?').bind(ids[0]).first();
  ok('claimed by the recipient (on-chain claim operation): claimed, with claim hash and claimant', c0.status === 'claimed' && c0.claim_tx === 'c'.repeat(64) && c0.claimant === addr(11));
  ok('balance still on the blockchain: stays sent', (await st(d, ids[1])) === 'sent');
  delete CH.cbs[cb1]; CH.claims[cb1] = { who: addr(77), hash: 'd'.repeat(64) }; await P.syncClaims(d);
  ok('consumed by a different account: removed for review, not claimed', (await st(d, ids[1])) === 'removed');
  CH.noHistory[cb2] = 1; delete CH.cbs[cb2]; await P.syncClaims(d);
  ok('balance gone but history unavailable: stays sent (no guessing)', (await st(d, ids[2])) === 'sent');
  delete CH.noHistory[cb2]; await P.syncClaims(d);
  ok('balance gone without any claim (e.g. expired/removed): removed for review, not claimed', (await st(d, ids[2])) === 'removed'); }
// 4 · failures and interruptions
{ const d = await setup(); const ids = [await reward(d, addr(21)), await reward(d, addr(22))];
  const p = await P.prepare(d, 3); const h = H(); await P.register(d, p.batch.id, h, NOW() + 300); land(h, p.batch.items, false);
  const v = await P.verify(d, p.batch.id); ok('transaction failed on the blockchain: rewards back to pending, never sent', v.failed && (await st(d, ids[0])) === 'pending' && (await st(d, ids[1])) === 'pending');
  const p2 = await P.prepare(d, 3); ok('failed rewards can be paid in a new batch', p2.batch.id !== p.batch.id && p2.batch.items.length === 2); }
{ const d = await setup(); const id = await reward(d, addr(31)); const p = await P.prepare(d, 3); const h = H(); await P.register(d, p.batch.id, h, NOW() + 60);
  ok('signed but interrupted (not on chain, not expired): kept locked', (await P.verify(d, p.batch.id)).waiting && (await st(d, id)) === 'batched');
  ok('cannot cancel once a hash is recorded', !(await P.cancel(d, p.batch.id)).ok);
  ok('new prepare resumes the interrupted batch, no second batch', (await P.prepare(d, 3)).batch.id === p.batch.id);
  const late = await P.verify(d, p.batch.id, Date.now() + 200000); ok('expired and never on chain: released to pending', late.failed && (await st(d, id)) === 'pending'); }
{ const d = await setup(); const id = await reward(d, addr(41)); const p = await P.prepare(d, 3); const h = H(); await P.register(d, p.batch.id, h, NOW() + 60);
  land(h, p.batch.items, true); const v = await P.verify(d, p.batch.id, Date.now() + 200000);
  ok('interrupted but it did land (found after expiry): marked sent, not released', v.confirmed && (await st(d, id)) === 'sent'); }
{ const d = await setup(); const id = await reward(d, addr(51)); const p = await P.prepare(d, 3); ok('owner cancels before signing: back to pending', (await P.cancel(d, p.batch.id)).ok && (await st(d, id)) === 'pending'); }
{ const d = await setup(); await reward(d, addr(61)); const p = await P.prepare(d, 3); const h = H(); await P.register(d, p.batch.id, h, NOW() + 300);
  ok('same hash registered twice: harmless', (await P.register(d, p.batch.id, h, NOW() + 300)).again === true);
  ok('different hash for an already-signed batch refused (no double payout)', !(await P.register(d, p.batch.id, H(), NOW() + 300)).ok);
  const d9 = await setup(); await reward(d9, addr(62)); const p9 = await P.prepare(d9, 3); const r9 = await P.register(d9, p9.batch.id, H(), NOW() + 99999);
  ok('transaction that never expires refused', !r9.ok && /expire/.test(r9.error), r9.error); }
{ const d = await setup(); const a = await reward(d, addr(71)); const p = await P.prepare(d, 3); const h = H(); await P.register(d, p.batch.id, h, NOW() + 300);
  const wrong = [{ addr: addr(99), amount: 10 }]; land(h, wrong, true);
  const v = await P.verify(d, p.batch.id); ok('transaction that pays a different address: refused, reward not marked sent', !v.ok && (await st(d, a)) === 'batched', v.error);
  const d2 = await setup(); await reward(d2, addr(72)); const p2 = await P.prepare(d2, 3); const h2 = H(); await P.register(d2, p2.batch.id, h2, NOW() + 300); land(h2, p2.batch.items, true, addr(98));
  ok('transaction not from the distributor: refused', !(await P.verify(d2, p2.batch.id)).ok); }
// 5 · liquidity reserve and balances
{ const d = await setup(); const save = CH.finpi; CH.finpi = 1000000000 + 15; await reward(d, addr(81)); await reward(d, addr(82));
  const p = await P.prepare(d, 3); ok('batch that would dip into the 1,000,000,000 liquidity reserve is blocked (on-chain balance)', !p.ok && /liquidity reserve/.test(p.error), p.error);
  CH.finpi = 1000000000 + 20; const p2 = await P.prepare(d, 3); ok('batch that leaves exactly the reserve is allowed', p2.ok && p2.batch.total === 20); CH.finpi = save; }
console.log('\n' + pass + ' passed, ' + fail + ' failed');
