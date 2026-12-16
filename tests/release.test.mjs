// Company and founding-team benefits release (Testnet): R = min(B, M, A, W, G), no fixed daily ceiling,
// next-day eligibility, 180-day carry-over oldest first, 60:40 ledger, separate entitlements. Pure functions, simulated markets.
import RM from '../release-model.js';
let pass = 0, fail = 0; const ok = (n, c, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' · ' + x : '')); };
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e * Math.max(1, Math.abs(b));
const C = RM.cfg(), DAY = RM.DAY, T0 = Date.UTC(2026, 0, 1);
const B = (v) => RM.toBase(v), N = (b) => Number(b) / 1e7;   // FINPI -> base units (BigInt), base units -> FINPI (display only)
const nearB = (a, b, tol = 0n) => (a > b ? a - b : b - a) <= tol;

// A market snapshot. 'strong': deep, busy, stable, many traders. 'weak': strength 0 through ordinary scores (no gate fails).
const mk = (level, extra) => {
  const strong = { F: 1e12, P: 1e9, price: 1e-3, p24: 1e-3, p7: 1e-3, hi7: 1e-3, lo7: 1e-3, twap30: 1e-3, v24: 1e11, v7: 1e11, v30: 1e13, b7: 5e10, s7: 5e10, traders: 50, topShare: 0.05, age: 0 };
  const weak = { F: 1e12, P: 1, price: 1e-3, p24: 1e-3 * 1.25, p7: 1e-3, hi7: 2e-3, lo7: 1e-3, twap30: 1e-3, v24: 0, v7: 0, v30: 0, b7: 0, s7: 0, traders: 0, topShare: 1, age: 0 };
  return Object.assign({ t: 0 }, level === 'strong' ? strong : weak, extra || {});
};
const day = (i, level, extra) => ({ day: T0 + i * DAY, t: T0 + (i + 1) * DAY, partial: false, snap: mk(level, extra) });
// scenario runs: the Proposed accrual and backlog cap are switched on explicitly (both are inactive in the policy)
const run = (levels, o) => RM.simulate(levels.map((l, i) => day(i, l)), RM.cfg(Object.assign({ accrualActive: true, backlogCapActive: true }, o), { testScenario: true }));
const rep = (l, n) => Array(n).fill(l);

// 1 · liquidity and volume capacity (estimates of how much the market could absorb)
{ const F = 1000, x = RM.impactLimit(F, 0.01, 0.003), xin = x * (1 - 0.003), ratio = Math.pow(F / (F + xin), 2);
  ok('liquidity capacity: selling that amount would move the price down by 1%', near(ratio, 0.99), x.toFixed(4) + ' FINPI of 1,000');
  ok('liquidity capacity is zero without liquidity', RM.impactLimit(0, 0.01, 0.003) === 0);
  ok('an example pool size for 2M a day is about 395.8M FINPI', near(RM.poolNeeded(2e6, C), 395.8e6, 0.0005));
  ok('an example 30-day volume for 2M a day is 600M FINPI', near(RM.volumeNeeded(2e6, C), 600e6));
  ok('capacity at full strength is the smaller of volume and liquidity', near(RM.capacityAt(1000, 30000, C), Math.min(RM.volumeCap(30000, C), RM.impactLimit(1000, C.impact, C.fee)))); }

// 2 · average price
{ const ev = [{ t: 0, price: 1 }, { t: 10 * DAY, price: 3 }];
  ok('average over a window: half at 1, half at 3 gives 2', near(RM.twap(ev, 20 * DAY, 20 * DAY), 2));
  ok('price before the window start counts', near(RM.twap(ev, 40 * DAY, 20 * DAY), 3));
  ok('no events gives null', RM.twap([], 5, 10) === null); }

// 3 · strength score and gates
{ const st = RM.strength(mk('strong'), C);
  ok('a deep, busy, stable market scores close to 1 with no gate', st.S > 0.95 && st.gate === '', st.S.toFixed(3));
  ok('price alone does not raise the score: a price spike with no volume stays low', RM.strength(mk('strong', { v24: 0, v7: 0, b7: 0, s7: 0, price: 1.2e-3, p24: 1e-3 }), C).S < st.S);
  const warn = RM.strength(mk('strong', { price: 1.3e-3, p24: 1e-3 }), C);
  ok('a 30% daily move lowers the score but is not a critical failure (no approved critical limit)', warn.gate === '' && warn.S > 0 && warn.S < st.S, warn.S.toFixed(3));
  ok('with an approved critical limit, the same move is a critical failure', RM.strength(mk('strong', { price: 1.3e-3, p24: 1e-3 }), RM.cfg({ criticalMove: 0.25 })).gate === 'Price move above critical limit');
  ok('thin liquidity lowers the score only', RM.strength(mk('strong', { P: 500 }), C).S < st.S && RM.strength(mk('strong', { P: 500 }), C).gate === '');
  ok('no pool is a critical failure', RM.strength(null, C).gate === 'Pool not found or empty' && RM.strength(null, C).S === 0);
  ok('empty reserves are a critical failure', RM.strength(mk('strong', { P: 0 }), C).gate === 'Pool not found or empty');
  ok('stale essential data is a critical failure', RM.strength(mk('strong', { age: 8 * DAY }), C).gate === 'Market data not recent');
  ok('emergency pause is a critical failure', RM.strength(mk('strong'), RM.cfg({ flags: { pause: true } })).gate === 'Emergency pause');
  ok('security failure is a critical failure', RM.strength(mk('strong'), RM.cfg({ flags: { security: true } })).gate === 'Security failure');
  ok('manipulation flag is a critical failure', RM.strength(mk('strong'), RM.cfg({ flags: { manipulation: true } })).gate === 'Manipulation flagged');
  ok('uncovered obligations are a critical failure', RM.strength(mk('strong'), RM.cfg({ obligations: 'shortfall' })).gate === 'User and merchant obligations not covered');
  ok('unverified obligations do not block on Testnet', RM.strength(mk('strong'), RM.cfg({ obligations: 'unavailable' })).gate === '');
  ok('unverified obligations block on Mainnet', RM.strength(mk('strong'), RM.cfg({ obligations: 'unavailable', network: 'mainnet' })).gate === 'User and merchant obligations not verified');
  const noAcct = RM.strength(mk('strong', { traders: null, topShare: null }), C);
  ok('unavailable components are labelled and lower the score (weights are not re-scaled)', noAcct.comps.filter((c) => c.status === 'UNAVAILABLE').length === 2 && noAcct.S < st.S && near(noAcct.coverage, 5 / 7), noAcct.S.toFixed(3));
  ok('every score weight is provisional equal weight', RM.COMPS.every((k) => C.weights[k[0]] === 1)); }

// 4 · the formula R = min(B, M, A, W, G), all in integer base units
{ const s = mk('strong'), st = RM.strength(s, C), W = B(5e9), BIG = B('1000000000000');
  const l = RM.limitsFor(s, st, B(3e6), null, W, null, C);
  ok('A is left out of the formula while the annual allowance is inactive', l.A === null && !l.items.some((i) => /Annual/.test(i[0])));
  ok('G is left out of the formula unless a limit is set', l.G === null && !l.items.some((i) => /Governance/.test(i[0])));
  ok('a small backlog binds: R = B', l.permitted === B(3e6) && l.binding === 'Eligible backlog (B)');
  const l2 = RM.limitsFor(s, st, BIG, null, BIG, null, C);
  ok('market capacity can be far above 4M, 10M or 15M and nothing caps it at a fixed amount', l2.permitted > B(1e9) && l2.binding === 'Market capacity (M)' && typeof l2.permitted === 'bigint', RM.fmtBase(l2.permitted, 0));
  const l3 = RM.limitsFor(s, st, BIG, B(7e6), BIG, null, C);
  ok('an active annual allowance binds when smallest', l3.permitted === B(7e6) && l3.binding === 'Annual allowance (A)');
  const l4 = RM.limitsFor(s, st, BIG, null, BIG, B(9e6), C);
  ok('an approved governance limit binds when smallest', l4.permitted === B(9e6) && l4.binding === 'Governance limit (G)');
  const stBad = RM.strength(s, RM.cfg({ flags: { security: true } })), l5 = RM.limitsFor(s, stBad, BIG, null, BIG, null, C);
  ok('a failed safety gate blocks the release whatever the amount', l5.permitted === 0n && l5.binding === 'Security failure');
  ok('the weak market gives a smaller capacity than the strong market', RM.limitsFor(mk('weak'), RM.strength(mk('weak'), C), BIG, null, BIG, null, C).M < l2.M);
  ok('W binds when the remaining entitlement is smallest', RM.limitsFor(s, st, BIG, null, B(1e6), null, C).binding === 'Remaining allocation (W)'); }

// 5 · recommendations
{ const s = mk('strong'), st = RM.strength(s, C), thin = mk('strong', { F: 1000, v30: 3000 });
  ok('release when the eligible amount can be released in full', RM.recommend(RM.limitsFor(s, st, B(3e6), null, B(5e9), null, C)).k === 'RELEASE');
  ok('reduce when the market supports less than the eligible amount', RM.recommend(RM.limitsFor(thin, RM.strength(thin, C), B(3e6), null, B(5e9), null, C)).k === 'REDUCE RELEASE');
  ok('hold when nothing can be released', RM.recommend(RM.limitsFor(mk('weak'), RM.strength(mk('weak'), C), B(3e6), null, B(5e9), null, C)).k === 'HOLD');
  ok('suspend on a critical failure', RM.recommend(RM.limitsFor(s, RM.strength(s, RM.cfg({ flags: { pause: true } })), B(3e6), null, B(5e9), null, C)).k === 'SUSPEND');
  ok('no action when nothing is eligible', RM.recommend(RM.limitsFor(s, st, 0n, null, B(5e9), null, C)).k === 'NO ACTION REQUIRED'); }

// 6 · 60:40 accounting in integer base units
{ const a = RM.split(B(15e6), C);
  ok('15,000,000 splits 9,000,000 company and 6,000,000 team', a.company === B(9e6) && a.team === B(6e6));
  ok('71.6 splits 42.96 and 28.64', RM.split(B('71.6'), C).company === B('42.96') && RM.split(B('71.6'), C).team === B('28.64'));
  ok('one base unit: 0.6 rounds half up to 1 for the company, the team gets 0', (() => { const p = RM.split(1n, C); return p.company === 1n && p.team === 0n; })());
  ok('two base units: company 1, team 1', (() => { const p = RM.split(2n, C); return p.company === 1n && p.team === 1n; })());
  ok('the two parts always add up exactly to the release (team is the exact remainder)', [1n, 7n, 9999999n, 716000000n, B('42.9599999'), B('1000000.3333333'), B('2499999999.9999999')].every((r) => { const p = RM.split(r, C); return p.company + p.team === r && p.team >= 0n; }));
  const rows = run(['strong', 'strong', 'strong']);
  ok('every simulated release is 60:40 and exact', rows.every((r) => r.company + r.team === r.release && typeof r.release === 'bigint')); }

// 7 · accrual, next-day eligibility, carry-over
{ const r = run(rep('strong', 5));
  ok('nothing is released on the first day: today\'s accrual is not eligible the same day', r[0].release === 0n && r[0].lim.B === 0n && r[0].rec.k === 'NO ACTION REQUIRED');
  ok('the accrual becomes eligible the next day', r[1].release === B(2e6) && r[1].lim.B === B(2e6));
  ok('after releasing, the new day\'s accrual waits for tomorrow', r[1].backlog === B(2e6) && r[1].accrued === B(2e6));
  const w = run(rep('weak', 10).concat(['strong']));
  ok('a weak market releases nothing and the backlog builds', w.slice(0, 10).every((x) => x.release === 0n) && w[9].backlog === B(20e6));
  ok('the next strong day can release the whole backlog (20M) with no fixed ceiling', w[10].release === B(20e6), String(w[10].release));
  const big = run(rep('weak', 100).concat(['strong']));
  ok('after 100 weak days a strong day releases 200M: far above 4M, 10M and 15M', big[100].release === B(200e6));
  const w180 = run(rep('weak', 200));
  ok('backlog never exceeds the 360M cap', w180.every((x) => x.backlog <= B(360e6)) && w180[199].backlog === B(360e6));
  ok('amounts older than 180 days expire (38M by day 199)', w180[199].expired === B(38e6), String(w180[199].expired));
  ok('an amount accrued on day 0 is still eligible on day 180 and expired on day 181', w180[180].expired === 0n && w180[181].expired === B(2e6));
  const capped = run(rep('weak', 100), { backlogCap: 100e6 });
  ok('the backlog cap is a setting and stops accrual when reached', capped.every((x) => x.backlog <= B(100e6)) && capped[99].backlog === B(100e6)); }

// 8 · oldest first
{ const r = run(['weak', 'weak', 'weak', 'strong', 'strong'], { carryDays: 3, governanceLimit: 1e6 });
  ok('oldest first: after 1M is taken from the oldest amount, exactly that 1M expires next', r[3].release === B(1e6) && r[4].expired === B(1e6), String(r[4].expired)); }

// 9 · separate entitlements and remaining allocation
{ const r = run(rep('strong', 20), { companyAlloc: 6e6, teamAlloc: 4e6 }), L = r[r.length - 1];
  ok('company and team entitlements are tracked separately and exactly', L.companyReleased === B(6e6) && L.teamReleased === B(4e6), L.companyReleased + ' / ' + L.teamReleased);
  ok('nothing beyond the allocation is ever released', L.released === B(10e6) && r.every((x) => x.released <= B(10e6)));
  ok('company never exceeds its entitlement and team never exceeds its entitlement', r.every((x) => x.companyReleased <= B(6e6) && x.teamReleased <= B(4e6)));
  ok('remaining allocation reaches zero and releases stop', L.release === 0n && L.lim.W === 0n); }

// 10 · annual allowance: inactive by default, simulated only when switched on
{ const lv = rep('weak', 30).concat(rep('strong', 3));
  const off = run(lv), on = run(lv, { annualActive: true, annualAmount: 5e6 });
  ok('annual allowance is inactive by default and not in the calculation', off.every((x) => x.lim.A === null) && C.annualActive === false);
  ok('without it the strong day releases the whole 60M backlog', off[30].release === B(60e6));
  ok('switched on in a simulation, the allowance limits the release', on[30].release === B(5e6) && on.every((x) => x.lim.A !== null));
  ok('the allowance counts what was released in the last 365 days', on.slice(30).reduce((a, x) => a + x.release, 0n) <= B(5e6)); }

// 11 · nothing in the policy was silently activated
{ const P = (await import('../release-policy.js')).default;
  ok('proposed numbers carry the Proposed label', P.benefits.accrual.status === 'Proposed' && P.benefits.backlogCap.status === 'Proposed');
  ok('the annual allowance is Undecided and inactive', P.benefits.annualAllowance.status === 'Undecided' && P.benefits.annualAllowance.active === false);
  ok('there is no daily ceiling in the policy', P.benefits.dailyCeiling.v === null && !('base' in C) && !('strong' in C));
  ok('market parameters are not marked Confirmed', Object.keys(P.market).every((k) => P.market[k].status !== 'Confirmed'));
  ok('the pool fee is an estimate unless the pool record gives it', RM.feeFrom(null, C).status === 'ESTIMATED' && RM.feeFrom({ fee_bp: 30 }, C).status === 'VERIFIED' && near(RM.feeFrom({ fee_bp: 30 }, C).fee, 0.003)); }

// 12 · from real-looking pool history
{ const h = []; let P = 10000, F = 25000; const add = (t, kind, dF, acct) => { const F2 = F + dF, P2 = P * F / F2; h.push({ t, kind, fin: Math.abs(dF), P: P2, F: F2, price: P2 / F2, acct }); P = P2; F = F2; };
  h.push({ t: T0, kind: 'add', fin: 25000, P, F, price: P / F });
  for (let d = 1; d <= 20; d++) { add(T0 + d * DAY + 3600000, d % 3 ? 'buy' : 'sell', d % 3 ? -400 : 300, 'GA' + (d % 4)); }
  const now = T0 + 20 * DAY + 12 * 3600000, snaps = RM.buildSnapshots(h, now, C, 90);
  ok('one snapshot per UTC day, the last one partial and ending now', snaps.length === 21 && snaps[20].partial && snaps[20].t === now, snaps.length);
  const s = snaps[20].snap;
  ok('30-day volume counts every trade so far', near(s.v30, h.filter((x) => x.kind !== 'add').reduce((a, x) => a + x.fin, 0)));
  ok('trader count and top-trader share come from the account on each trade', s.traders === 4 && s.topShare > 0.25 && s.topShare < 1);
  const rows = RM.simulate(snaps, C), last = rows[rows.length - 1];
  ok('at this pool size the market capacity is only a few hundred FINPI a day, far below the backlog', last.release < B(1000) && last.release >= 0n, RM.fmtBase(last.release, 2) + ' · ' + last.lim.binding);
  ok('release is never negative and never above the eligible backlog', rows.every((x) => x.release >= 0n && x.release <= x.lim.B));
  ok('max days keeps only the latest days', RM.buildSnapshots(h, now, C, 5).length === 5);
  ok('no history gives no days', RM.buildSnapshots([], now, C, 90).length === 0);
  const noAcct = RM.buildSnapshots(h.map((x) => ({ ...x, acct: null })), now, C, 90)[20].snap;
  ok('without account data on every trade, participation is unavailable', noAcct.traders === null && noAcct.topShare === null); }

// 9 · pool history reader (paged, newest first on the wire, oldest first in the result)
{ const FIN = 'FINPI:GCHPVBHZBKHOXOWHKFNTPEPIION63J7PRQLO4CKSSDUW7NPDZGVSJ2K4', now = Date.UTC(2026, 11, 14, 12);
  const rec = (t, P, F, type) => ({ created_at: new Date(t).toISOString(), type, liquidity_pool: { reserves: [{ asset: 'native', amount: String(P) }, { asset: FIN, amount: String(F) }] } });
  const pageNew = []; for (let i = 0; i < 200; i++) pageNew.push(rec(now - (i + 1) * 3600000, 1000 + i, 2000 - i, 'liquidity_pool_trade'));
  const pageOld = [rec(now - 300 * 3600000, 500, 4000, 'liquidity_pool_trade'), rec(now - 301 * 3600000, 400, 5000, 'liquidity_pool_deposited')];
  const asked = [];
  const get = async (path) => { asked.push(path); if (/cursor=2/.test(path)) return { _embedded: { records: pageOld }, _links: {} }; return { _embedded: { records: pageNew }, _links: { next: { href: 'https://api.testnet.minepi.com/liquidity_pools/abc/effects?cursor=2&order=desc&limit=200' } } }; };
  const h = await RM.loadHistory(get, 'abc', now);
  ok('history follows the next page using only the path (no host)', asked.length === 2 && asked[1].startsWith('/liquidity_pools/abc/effects?cursor=2'), asked[1]);
  ok('history is oldest first', h.length === 202 && h[0].t < h[1].t && h[201].t > h[200].t);
  ok('a trade is classified from the reserves before it', h[1].kind === 'buy' && h[1].fin === 1000 && h[0].kind === undefined, JSON.stringify(h[1]));
  const sellHist = await RM.loadHistory(async () => ({ _embedded: { records: [rec(now - 1000, 8, 5000, 'liquidity_pool_trade'), rec(now - 2000, 10, 4000, 'liquidity_pool_deposited')] }, _links: {} }), 'abc', now);
  ok('FINPI added to the pool is a sell, with its size', sellHist[1].kind === 'sell' && sellHist[1].fin === 1000 && near(sellHist[1].price, 0.0016));
  ok('no pool gives no history', (await RM.loadHistory(async () => null, 'abc', now)).length === 0);
  const stopped = []; await RM.loadHistory(async (p) => { stopped.push(p); const r = []; for (let i = 0; i < 200; i++) r.push(rec(now - 200 * DAY - i, 1, 1, 'liquidity_pool_trade')); return { _embedded: { records: r }, _links: { next: { href: 'http://x/y?cursor=1' } } }; }, 'abc', now);
  ok('reading stops once the page is older than 130 days', stopped.length === 1); }

// 10 · identity: only the exact FINPI asset counts
{ const GOOD = 'FINPI:GCHPVBHZBKHOXOWHKFNTPEPIION63J7PRQLO4CKSSDUW7NPDZGVSJ2K4', FAKE = 'FINPI:GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';
  const res = (a) => [{ asset: 'native', amount: '10' }, { asset: a, amount: '20' }];
  ok('without an issuer any FINPI code counts (loose)', RM.reserves(res(FAKE)).F === 20);
  ok('with the issuer, the exact FINPI asset counts', RM.reserves(res(GOOD), C.issuer).F === 20);
  ok('with the issuer, a lookalike FINPI asset is ignored', RM.reserves(res(FAKE), C.issuer).F === 0);
  const rec = (t, a) => ({ created_at: new Date(t).toISOString(), type: 'liquidity_pool_trade', liquidity_pool: { reserves: res(a) } });
  const now = Date.UTC(2026, 11, 14);
  const fake = await RM.loadHistory(async () => ({ _embedded: { records: [rec(now - 1000, FAKE)] }, _links: {} }), 'abc', now, { issuer: C.issuer });
  ok('a pool with a lookalike asset gives no history, so the gate stops the release', fake.length === 0 && RM.strength(null, C).gate === 'Pool not found or empty'); }

// 13 · freshness is the age of the last successful verified data read, not the age of the last pool event
{ const h = []; let P = 10000, F = 25000;
  h.push({ t: T0, kind: 'add', fin: 25000, P, F, price: P / F });
  const F2 = F - 400, P2 = P * F / F2; h.push({ t: T0 + 3600000, kind: 'buy', fin: 400, P: P2, F: F2, price: P2 / F2, acct: 'GA' });
  const now = T0 + 40 * DAY;                               // the last pool event is 40 days old: a very quiet market
  const fresh = RM.buildSnapshots(h, now, C, 90, 0), last = fresh[fresh.length - 1].snap;
  ok('a quiet market is not stale: 40 days since the last event, data just read, no gate', last.eventAge > 39 * DAY && last.age === 0 && RM.strength(last, C).gate === '');
  ok('the quiet market lowers volume and strength through the volume component, not through freshness', RM.strength(last, C).fresh === 1 && RM.strength(last, C).comps.find((c) => c.k === 'vol').score === 0);
  ok('past days carry data age 0; only the latest day carries the data-read age', fresh.slice(0, -1).every((d) => d.snap.age === 0));
  const half = RM.buildSnapshots(h, now, C, 90, 3.5 * DAY)[fresh.length - 1].snap, stH = RM.strength(half, C);
  ok('freshness falls linearly with the age of the data read (3.5 of 7 days is 0.5)', Math.abs(stH.fresh - 0.5) < 1e-12 && stH.gate === '');
  ok('data read 8 days ago blocks: stale essential data is a critical failure', RM.strength(RM.buildSnapshots(h, now, C, 90, 8 * DAY)[fresh.length - 1].snap, C).gate === 'Market data not recent');
  ok('data read exactly at the threshold does not yet block (the threshold is Proposed and configurable)', RM.strength(RM.buildSnapshots(h, now, C, 90, 7 * DAY)[fresh.length - 1].snap, C).gate === '');
  ok('the freshness threshold is a Proposed setting that can be changed', RM.strength(RM.buildSnapshots(h, now, RM.cfg({ staleDays: 2 }), 90, 3 * DAY)[fresh.length - 1].snap, RM.cfg({ staleDays: 2 })).gate === 'Market data not recent'); }

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
