/* FinPi · /payout · FINPI reward payouts, owner only, Pi Testnet only.
   POST {a:'challenge'}                         → one-time text for the owner to sign with the distributor key (in the browser)
   POST {a:'prepare', nonce, sig, max}          → locks up to 3 pending rewards into a batch (or returns the unfinished batch)
   POST {a:'register', nonce, sig, batch, hash, maxTime} → records the transaction hash before it is sent
   POST {a:'verify', batch}                     → settles the batch from the blockchain (anyone may ask; it only reads)
   POST {a:'cancel', nonce, sig, batch}         → releases an unsigned batch
   POST {a:'overview'}                          → counts and recent batches (no personal data)
   No secret key is ever sent here: the owner proves control of the distributor by signing the one-time text. */
import { H, json, isTest, DBB } from './_lib/transfers.js';
import { newChallenge, ownerOk, prepare, register, verify, cancel, syncClaims, overview, merchants, setMerchant, MAX_BATCH } from './_lib/payouts.js';
export async function onRequestPost({ request, env }) {
  if (!isTest(request)) return json({ ok: false, error: 'Not available' });
  const d = DBB(env); if (!d) return json({ ok: false, error: 'Database not set up' });
  const b = await request.json().catch(() => ({}));
  try {
    if (b.a === 'challenge') return json({ ok: true, nonce: await newChallenge(d), max: MAX_BATCH });
    if (b.a === 'verify') { const r = await verify(d, b.batch); try { await syncClaims(d); } catch (e) {} return json(r); }
    if (b.a === 'overview') {
      try { await syncClaims(d); } catch (e) {}
      const owner = b.nonce && b.sig ? await ownerOk(d, b.nonce, b.sig) : false, o = await overview(d, owner);
      if (!owner) delete o.next;   // recipient details only for the owner
      return json({ ok: true, ...o, owner, max: MAX_BATCH });
    }
    if (!['prepare', 'register', 'cancel', 'merchants', 'merchant'].includes(b.a)) return json({ ok: false, error: 'Unknown action' });
    if (!(await ownerOk(d, b.nonce, b.sig))) return json({ ok: false, error: 'Owner check failed' });
    if (b.a === 'prepare') return json(await prepare(d, b.max));
    if (b.a === 'register') return json(await register(d, b.batch, b.hash, b.maxTime));
    if (b.a === 'cancel') return json(await cancel(d, b.batch));
    if (b.a === 'merchants') return json({ ok: true, items: await merchants(d) });
    if (b.a === 'merchant') { if (!b.uid) return json({ ok: false, error: 'No merchant' }); await setMerchant(d, b.uid, !!b.verified, b.note); return json({ ok: true }); }
  } catch (e) { console.error('payout', b.a, e && e.message); return json({ ok: false, error: 'Could not complete: ' + ((e && e.message) || 'error') }); }
}
export async function onRequestOptions() { return new Response(null, { status: 204, headers: H }); }
