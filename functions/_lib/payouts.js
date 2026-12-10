/* FinPi · FINPI reward payouts (Pi Testnet only) · Stage 2.
   The owner signs every payout batch on the token page; this server never sees or stores a secret key.
   Exactly once: a reward is locked into one batch, the batch's transaction hash is recorded before it is sent,
   and a reward becomes 'sent' only after that exact transaction is found successful on the Pi Testnet blockchain. */
import { accountToBytes } from './stellar.js';
import { rewardsDb, RULES, setMerchant, reviewLegacy, legacyList } from './rewards.js';

export const HORIZON = 'https://api.testnet.minepi.com';
export const CODE = 'FINPI';
export const ISSUER = 'GCHPVBHZBKHOXOWHKFNTPEPIION63J7PRQLO4CKSSDUW7NPDZGVSJ2K4';
export const CFG = { distributor: 'GD6XWJONSCDNWPWJAJC32Y3ADKXRQBWW5GT2VQ2O3USO5LSH6WVOFPBU' };   // the dedicated distributor (public address)
export const LIQUIDITY_RESERVE = 1000000000;   // FINPI held in the distributor that payouts may never touch
export const MAX_BATCH = 3;                    // first live payouts: at most 3 rewards per batch (owner approval needed to raise)
const NONCE_MS = 300000, GRACE_S = 60;
const r7 = (n) => Math.round(Number(n) * 1e7) / 1e7;
const G_RE = /^G[A-Z2-7]{55}$/;
export const validAddr = (a) => { if (!G_RE.test(String(a || ''))) return false; try { accountToBytes(a); return true; } catch (e) { return false; } };

let ready = new WeakSet();
export async function payoutDb(d) {
  await rewardsDb(d);
  if (ready.has(d)) return d;
  for (const c of ['max_time INTEGER', 'native_before TEXT', 'sponsoring_before INTEGER', 'fee TEXT', 'err TEXT', 'measured_reserve TEXT']) { try { await d.exec('ALTER TABLE reward_batches ADD COLUMN ' + c); } catch (e) {} }
  for (const c of ['claim_tx TEXT', 'claimant TEXT', 'check_note TEXT']) { try { await d.exec('ALTER TABLE rewards ADD COLUMN ' + c); } catch (e) {} }
  await d.exec('CREATE TABLE IF NOT EXISTS reward_nonces (nonce TEXT PRIMARY KEY, ts INTEGER)');
  ready.add(d); return d;
}

/* ── owner proof: the owner signs a one-time challenge with the distributor key in the browser; only the signature is sent ── */
export async function newChallenge(d, now) {
  await payoutDb(d); now = now || Date.now();
  const nonce = 'finpi-payout:' + [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('') + ':' + now;
  await d.prepare('DELETE FROM reward_nonces WHERE ts < ?').bind(now - NONCE_MS).run();
  await d.prepare('INSERT INTO reward_nonces (nonce, ts) VALUES (?, ?)').bind(nonce, now).run();
  return nonce;
}
export async function ownerOk(d, nonce, sigB64, now) {
  now = now || Date.now();
  const row = await d.prepare('SELECT ts FROM reward_nonces WHERE nonce = ?').bind(String(nonce || '')).first();
  if (!row || now - row.ts > NONCE_MS) return false;
  await d.prepare('DELETE FROM reward_nonces WHERE nonce = ?').bind(String(nonce)).run();   // single use
  try {
    const key = await crypto.subtle.importKey('raw', accountToBytes(CFG.distributor), { name: 'Ed25519' }, false, ['verify']);
    const sig = Uint8Array.from(atob(String(sigB64 || '')), (c) => c.charCodeAt(0));
    return await crypto.subtle.verify({ name: 'Ed25519' }, key, sig, new TextEncoder().encode(String(nonce)));
  } catch (e) { return false; }
}

/* ── on-chain reads ── */
async function hz(path) { const r = await fetch(HORIZON + path); if (r.status === 404) return null; if (!r.ok) throw new Error('Pi Testnet answered ' + r.status); return r.json(); }
export async function distributorState() {
  const a = await hz('/accounts/' + CFG.distributor); if (!a) throw new Error('Distributor not found');
  const f = a.balances.find((b) => b.asset_code === CODE && b.asset_issuer === ISSUER), n = a.balances.find((b) => b.asset_type === 'native');
  const led = await hz('/ledgers?order=desc&limit=1'), base = Number(led._embedded.records[0].base_reserve_in_stroops) / 1e7;
  const minBal = (2 + Number(a.subentry_count || 0) + Number(a.num_sponsoring || 0) - Number(a.num_sponsored || 0)) * base;
  return { finpi: Number(f ? f.balance : 0), native: Number(n ? n.balance : 0), sponsoring: Number(a.num_sponsoring || 0), base, spendable: Number(n ? n.balance : 0) - minBal - Number((n && n.selling_liabilities) || 0) };
}

/* ── 1. prepare: lock up to MAX_BATCH pending rewards into one batch (or return the unfinished batch) ── */
export async function prepare(d, max, now) {
  await payoutDb(d); now = now || Date.now();
  await reviewLegacy(d, now);
  const open = await d.prepare("SELECT * FROM reward_batches WHERE status IN ('prepared', 'submitted') ORDER BY ts LIMIT 1").first();
  if (open) return { ok: true, resumed: true, batch: await batchView(d, open) };
  const n = Math.max(1, Math.min(MAX_BATCH, Number(max) || MAX_BATCH));
  const st = await distributorState();
  const rows = (await d.prepare("SELECT id, addr, amount FROM rewards WHERE status = 'pending' AND ts <= ? ORDER BY ts LIMIT ?").bind(now - RULES.claimDelayMs, n * 4).all()).results || [];
  const pick = [];
  for (const r of rows) {
    if (pick.length >= n) break;
    if (!validAddr(r.addr) || r.addr === CFG.distributor || r.addr === ISSUER) { await d.prepare("UPDATE rewards SET status = 'void', reason = 'invalid wallet address' WHERE id = ? AND status = 'pending'").bind(r.id).run(); continue; }
    if (!(Number(r.amount) > 0)) continue;
    if (pick.some((x) => x.addr === r.addr)) continue;   // one reward per recipient in a batch
    pick.push(r);
  }
  if (!pick.length) return { ok: true, empty: true, state: st };
  const total = r7(pick.reduce((s, r) => s + Number(r.amount), 0));
  if (st.finpi - total < LIQUIDITY_RESERVE - 1e-7) return { ok: false, error: 'Blocked: this batch would use the liquidity reserve', state: st };
  const id = 'b' + now.toString(36) + Math.random().toString(36).slice(2, 6);
  // spendable (balance minus the required minimum) is recorded: a claimable balance raises the minimum, it does not lower the balance
  await d.prepare("INSERT INTO reward_batches (id, status, ids, total, ts, native_before, sponsoring_before) VALUES (?, 'prepared', ?, ?, ?, ?, ?)").bind(id, JSON.stringify(pick.map((r) => r.id)), String(total), now, String(st.spendable), st.sponsoring).run();
  const locked = [];
  for (const r of pick) { const u = await d.prepare("UPDATE rewards SET status = 'batched', batch_id = ? WHERE id = ? AND status = 'pending'").bind(id, r.id).run(); if (u.meta && u.meta.changes) locked.push(r.id); }
  if (locked.length !== pick.length) {   // another worker took some: release ours and give up this batch
    await d.prepare("UPDATE rewards SET status = 'pending', batch_id = NULL WHERE batch_id = ? AND status = 'batched'").bind(id).run();
    await d.prepare("UPDATE reward_batches SET status = 'cancelled', err = 'conflict' WHERE id = ?").bind(id).run();
    return { ok: false, error: 'Rewards changed while preparing. Try again.' };
  }
  return { ok: true, batch: await batchView(d, await d.prepare('SELECT * FROM reward_batches WHERE id = ?').bind(id).first()), state: st };
}
async function batchView(d, b) {
  const ids = JSON.parse(b.ids || '[]'), items = [];
  for (const id of ids) { const r = await d.prepare('SELECT id, kind, uid, username, addr, amount, status, source_pid FROM rewards WHERE id = ?').bind(id).first(); if (r) items.push(r); }
  return { id: b.id, status: b.status, total: Number(b.total), tx_hash: b.tx_hash || '', max_time: b.max_time || 0, items };
}

/* ── 2. register: record the exact transaction hash BEFORE it is sent, so a refresh or crash can always be reconciled ── */
export async function register(d, batchId, hash, maxTime, now) {
  await payoutDb(d); now = now || Date.now();
  if (!/^[a-f0-9]{64}$/.test(String(hash || ''))) return { ok: false, error: 'Bad transaction hash' };
  const mt = Number(maxTime); if (!(mt > now / 1000) || mt > now / 1000 + 900) return { ok: false, error: 'The transaction must expire within 15 minutes' };
  const r = await d.prepare("UPDATE reward_batches SET status = 'submitted', tx_hash = ?, max_time = ? WHERE id = ? AND status = 'prepared'").bind(hash, Math.floor(mt), String(batchId)).run();
  if (!(r.meta && r.meta.changes)) {
    const b = await d.prepare('SELECT * FROM reward_batches WHERE id = ?').bind(String(batchId)).first();
    if (b && b.status === 'submitted' && b.tx_hash === hash) return { ok: true, again: true };   // same transaction again: harmless
    return { ok: false, error: b && b.status === 'submitted' ? 'This batch already has a transaction. Check it first.' : 'Batch is not open' };
  }
  return { ok: true };
}

/* ── 3. verify: read the recorded transaction on the blockchain and settle each reward ── */
export async function verify(d, batchId, now) {
  await payoutDb(d); now = now || Date.now();
  const b = await d.prepare('SELECT * FROM reward_batches WHERE id = ?').bind(String(batchId)).first();
  if (!b) return { ok: false, error: 'Unknown batch' };
  if (b.status === 'confirmed' || b.status === 'failed' || b.status === 'cancelled') return { ok: true, batch: await batchView(d, b) };
  if (b.status === 'prepared') return { ok: true, waiting: 'not signed yet', batch: await batchView(d, b) };
  const tx = await hz('/transactions/' + b.tx_hash);
  if (!tx) {
    if (now / 1000 > Number(b.max_time) + GRACE_S) return await release(d, b, 'Transaction never reached the blockchain and has expired');
    return { ok: true, waiting: 'not on the blockchain yet', batch: await batchView(d, b) };
  }
  if (!tx.successful) return await release(d, b, 'Transaction failed on the blockchain');
  if (tx.source_account !== CFG.distributor) return { ok: false, error: 'Transaction is not from the distributor' };
  // match each reward to its claimable balance: operation i ↔ reward i, checked by claimant, asset and amount
  const ids = JSON.parse(b.ids), ops = (await hz('/transactions/' + b.tx_hash + '/operations?limit=200'))._embedded.records;
  const eff = (await hz('/transactions/' + b.tx_hash + '/effects?limit=200'))._embedded.records.filter((e) => e.type === 'claimable_balance_created');
  if (ops.length !== ids.length || eff.length !== ids.length) return { ok: false, error: 'Transaction does not match the batch (' + ops.length + ' operations for ' + ids.length + ' rewards)' };
  const rows = [];
  for (let i = 0; i < ids.length; i++) {
    const r = await d.prepare('SELECT * FROM rewards WHERE id = ?').bind(ids[i]).first(), o = ops[i];
    const okOp = o.type === 'create_claimable_balance' && o.asset === CODE + ':' + ISSUER && Math.abs(Number(o.amount) - Number(r.amount)) < 1e-7 && o.claimants && o.claimants.length === 1 && o.claimants[0].destination === r.addr;
    if (!okOp) return { ok: false, error: 'Operation ' + (i + 1) + ' does not match reward ' + ids[i] };
    rows.push({ id: ids[i], cb: eff[i].balance_id });
  }
  for (const x of rows) await d.prepare("UPDATE rewards SET status = 'sent', tx_hash = ?, cb_id = ?, sent_ts = ? WHERE id = ? AND status = 'batched' AND batch_id = ?").bind(b.tx_hash, x.cb, now, x.id, b.id).run();
  // measured on the blockchain: Test-Pi held by the distributor per claimable balance (change in balance minus the fee, per item)
  let measured = '';
  try { const st = await distributorState(); const fee = Number(tx.fee_charged) / 1e7; measured = String(r7((Number(b.native_before) - st.spendable - fee) / ids.length)); await d.prepare('UPDATE reward_batches SET fee = ?, measured_reserve = ? WHERE id = ?').bind(String(fee), measured, b.id).run(); } catch (e) {}
  await d.prepare("UPDATE reward_batches SET status = 'confirmed', done_ts = ? WHERE id = ?").bind(now, b.id).run();
  return { ok: true, confirmed: true, measured_reserve: measured, batch: await batchView(d, await d.prepare('SELECT * FROM reward_batches WHERE id = ?').bind(b.id).first()) };
}
async function release(d, b, why) {
  await d.prepare("UPDATE rewards SET status = 'pending', batch_id = NULL WHERE batch_id = ? AND status = 'batched'").bind(b.id).run();
  await d.prepare("UPDATE reward_batches SET status = 'failed', err = ?, done_ts = ? WHERE id = ?").bind(why, Date.now(), b.id).run();
  return { ok: true, failed: true, error: why, batch: await batchView(d, await d.prepare('SELECT * FROM reward_batches WHERE id = ?').bind(b.id).first()) };
}
/* Unsigned batch: the owner cancelled before signing, so its rewards return to pending. Never allowed once a hash is recorded. */
export async function cancel(d, batchId) {
  const r = await d.prepare("UPDATE reward_batches SET status = 'cancelled', err = 'cancelled before signing' WHERE id = ? AND status = 'prepared'").bind(String(batchId)).run();
  if (!(r.meta && r.meta.changes)) return { ok: false, error: 'Only an unsigned batch can be cancelled' };
  await d.prepare("UPDATE rewards SET status = 'pending', batch_id = NULL WHERE batch_id = ? AND status = 'batched'").bind(String(batchId)).run();
  return { ok: true };
}
/* A sent reward becomes 'claimed' only with proof: a successful claim operation on the blockchain that consumed this exact
   claimable balance and was made by the intended recipient. The claim transaction hash and claimant are kept as evidence.
   A balance that is gone without such a claim is marked 'removed' for review (rewards are unconditional, so they never expire;
   this covers any unexpected removal). A balance that still exists stays 'sent'. */
export async function checkClaim(d, r, now) {
  const cb = await hz('/claimable_balances/' + r.cb_id);
  if (cb) return 'sent';
  const ops = await hz('/claimable_balances/' + r.cb_id + '/operations?order=desc&limit=20&include_failed=false');
  const list = (ops && ops._embedded && ops._embedded.records) || [];
  const claim = list.find((o) => o.type === 'claim_claimable_balance' && o.balance_id === r.cb_id && o.transaction_successful !== false);
  if (claim) {
    const who = claim.claimant || claim.source_account;
    if (who === r.addr) {
      await d.prepare("UPDATE rewards SET status = 'claimed', claimed_ts = ?, claim_tx = ?, claimant = ?, check_note = '' WHERE id = ? AND status = 'sent'").bind(now, claim.transaction_hash, who, r.id).run();
      return 'claimed';
    }
    await d.prepare("UPDATE rewards SET status = 'removed', claim_tx = ?, claimant = ?, check_note = ? WHERE id = ? AND status = 'sent'").bind(claim.transaction_hash, who, 'claimed by an account other than the recipient', r.id).run();
    return 'removed';
  }
  if (!ops) return 'sent';   // history not available right now: decide later, never guess
  await d.prepare("UPDATE rewards SET status = 'removed', check_note = ? WHERE id = ? AND status = 'sent'").bind('balance removed without a matching claim', r.id).run();
  return 'removed';
}
export async function syncClaims(d, now) {
  await payoutDb(d); now = now || Date.now(); let n = 0;
  const rows = (await d.prepare("SELECT id, cb_id, addr FROM rewards WHERE status = 'sent' AND cb_id IS NOT NULL LIMIT 50").all()).results || [];
  for (const r of rows) { try { if ((await checkClaim(d, r, now)) === 'claimed') n++; } catch (e) { /* network or history unavailable: stays 'sent', checked again later */ } }
  return n;
}
export async function overview(d, owner) {
  await payoutDb(d);
  try { await reviewLegacy(d, Date.now()); } catch (e) {}
  const legacy = owner ? await legacyList(d) : [];
  const c = (await d.prepare("SELECT status, COUNT(*) AS n, COALESCE(SUM(CAST(amount AS REAL)), 0) AS s FROM rewards GROUP BY status").all()).results || [];
  const b = (await d.prepare('SELECT id, status, total, tx_hash, fee, measured_reserve, err, ts FROM reward_batches ORDER BY ts DESC LIMIT 10').all()).results || [];
  let nx = []; try { nx = (await d.prepare("SELECT r.id, r.kind, r.username, r.addr, r.amount, r.source_pid, t.amount AS paid, t.status AS pstatus FROM rewards r LEFT JOIN transfers t ON t.pid = r.source_pid WHERE r.status = 'pending' AND r.ts <= ? ORDER BY r.ts LIMIT 10").bind(Date.now() - RULES.claimDelayMs).all()).results || [] } catch (e) {}
  const seen = new Set(), next = [];
  for (const x of nx) { if (next.length >= MAX_BATCH || seen.has(x.addr)) continue; seen.add(x.addr); next.push({ id: x.id, kind: x.kind, username: x.username, addr: x.addr ? x.addr.slice(0, 5) + '…' + x.addr.slice(-5) : '', amount: x.amount, payment: x.source_pid, paid: x.paid, payment_status: x.pstatus }); }
  let chain = null; try { chain = await distributorState(); } catch (e) {}
  return { counts: c, batches: b, next, chain, liquidity_reserve: LIQUIDITY_RESERVE, legacy };
}

/* Owner: merchants to verify: businesses listed in the FinPi directory and accounts that receive FinPi payments. */
export async function merchants(d) {
  await payoutDb(d);
  const paid = "SELECT to_uid AS uid, COUNT(*) AS n, COALESCE(SUM(CAST(amount AS REAL)), 0) AS s FROM transfers WHERE status = 'paid' AND to_uid IS NOT NULL AND to_uid <> '' GROUP BY to_uid";
  try {
    return (await d.prepare('WITH p AS (' + paid + '), ids AS (SELECT uid FROM p UNION SELECT uid FROM dir WHERE uid IS NOT NULL) SELECT ids.uid AS uid, u.username, COALESCE(p.n, 0) AS n, COALESCE(p.s, 0) AS s, m.status, x.name AS biz, x.hidden AS hidden FROM ids LEFT JOIN p ON p.uid = ids.uid LEFT JOIN users u ON u.uid = ids.uid LEFT JOIN reward_merchants m ON m.uid = ids.uid LEFT JOIN dir x ON x.uid = ids.uid ORDER BY CASE WHEN m.status = \'verified\' THEN 0 ELSE 1 END, (x.uid IS NULL), n DESC LIMIT 100').all()).results || [];
  } catch (e) {
    return (await d.prepare('WITH p AS (' + paid + ') SELECT p.uid, u.username, p.n, p.s, m.status FROM p LEFT JOIN users u ON u.uid = p.uid LEFT JOIN reward_merchants m ON m.uid = p.uid ORDER BY p.n DESC LIMIT 100').all()).results || [];
  }
}
export { setMerchant };
