// Integer base-unit precision (1 FINPI = 10,000,000 base units). No floating point for token amounts.
import RM from '../release-model.js';
let pass = 0, fail = 0; const ok = (n, c, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' · ' + x : '')); };
const U = 10000000n, C = RM.cfg(), DAY = RM.DAY, T0 = Date.UTC(2026, 0, 1), B = RM.toBase;

// conversions
ok('toBase / fromBase round-trip', ['0', '1', '0.0000001', '71.6', '2500000000', '922337203685.4775807'].every((v) => RM.fromBase(B(v)) === v));
ok('more than 7 decimals is rejected, not rounded', RM.parseBase('1.00000001') === null && RM.parseBase('-1') === null && RM.parseBase('') === null && RM.parseBase('1e3') === null && RM.parseBase('abc') === null);
ok('numbers with 7 decimals are accepted exactly (0.1 + 0.2 trap)', B(0.1 + 0.2) === 3000000n && B('0.3') === 3000000n);
ok('display grouping and cut', RM.fmtBase(B('1234567.891'), 2) === '1,234,567.89' && RM.fmtBase(B('2500000000'), 0) === '2,500,000,000');

// split invariants against an independent BigInt reference, across the full range up to the combined allocation
{ let bad = 0, n = 0, seed = 12345n; const rnd = () => { seed = (seed * 6364136223846793005n + 1442695040888963407n) & ((1n << 64n) - 1n); return seed; };
  const edges = [0n, 1n, 2n, 3n, 4n, 5n, 9999n, 10000n, 10001n, 99999999n, 100000000n * U, 500000000n * U, 2500000000n * U - 1n, 2500000000n * U, 1n << 53n, (1n << 53n) + 1n, (1n << 63n) - 1n];
  const all = edges.slice(); for (let i = 0; i < 200000; i++) all.push(rnd() % (2500000000n * U + 1n));
  for (const R of all) { n++; const p = RM.split(R, C), ref = (R * 6n + 5n * 1n / 1n) ; const co = (R * 6000n + 5000n) / 10000n; if (p.company !== co || p.team !== R - co || p.company + p.team !== R || p.team < 0n || p.company < 0n) bad++; }
  ok('split: company + team always equals the release; team is the exact remainder', bad === 0, n + ' values, ' + bad + ' mismatches'); }

// large releases through the whole simulation
const strong = { F: 1e15, P: 1e12, price: 1e-3, p24: 1e-3, p7: 1e-3, hi7: 1e-3, lo7: 1e-3, twap30: 1e-3, v24: 1e14, v7: 1e14, v30: 1e16, b7: 5e13, s7: 5e13, traders: 50, topShare: 0.05, age: 0 };
const weak = { F: 1e15, P: 1, price: 1e-3, p24: 1.25e-3, p7: 1e-3, hi7: 2e-3, lo7: 1e-3, twap30: 1e-3, v24: 0, v7: 0, v30: 0, b7: 0, s7: 0, traders: 0, topShare: 1, age: 0 };
const days = (levels, o) => RM.simulate(levels.map((l, i) => ({ day: T0 + i * DAY, t: T0 + (i + 1) * DAY, partial: false, snap: Object.assign({ t: 0 }, l === 's' ? strong : weak) })), RM.cfg(Object.assign({ accrualActive: true, backlogCapActive: true }, o), { testScenario: true }));
for (const amt of [100e6, 500e6, 1.5e9, 2.4999999e9]) {
  // accrual set so that the backlog equals amt on day 2 (no cap), then one strong day releases it all
  const r = days(['s', 's'], { accrual: amt, backlogCap: 1e10, companyAlloc: 1.5e9, teamAlloc: 1e9 });
  const rel = r[1].release, want = B(amt);
  ok('release of ' + amt.toLocaleString('en-US') + ' FINPI is exact and split 60:40 exactly', rel === want && r[1].company + r[1].team === want && r[1].company === (want * 6000n + 5000n) / 10000n, RM.fromBase(rel));
}
{ // drain the full combined allocation: company 1.5B and team 1B exactly, tracked independently
  const r = days(Array(30).fill('s'), { accrual: 100e6, backlogCap: 1e10 }), L = r[r.length - 1];
  ok('the full allocation is released with company exactly 1.5B and team exactly 1B', L.released === 2500000000n * U && L.companyReleased === 1500000000n * U && L.teamReleased === 1000000000n * U, RM.fromBase(L.companyReleased) + ' / ' + RM.fromBase(L.teamReleased));
  ok('company + team credited equals the confirmed release on every day', r.every((x) => x.company + x.team === x.release));
  ok('never more than the allocation, never negative, entitlements never exceeded', r.every((x) => x.released <= 2500000000n * U && x.companyReleased <= 1500000000n * U && x.teamReleased <= 1000000000n * U && x.release >= 0n)); }
{ // odd amounts: accrual with 7 decimals, a rounding boundary on every day
  const r = days(Array(40).fill('s'), { accrual: '1234567.1234567', backlogCap: 1e10 });
  ok('odd 7-decimal accruals keep every ledger line an exact integer sum', r.every((x) => x.company + x.team === x.release) && r.every((x) => typeof x.backlog === 'bigint'));
  const total = r.reduce((a, x) => a + x.release, 0n);
  ok('sum of releases equals released total exactly', total === r[r.length - 1].released); }

// capacity comparison near the maximum safe float integer: B and W above 2^53 stay exact
{ const s = Object.assign({ t: 0 }, strong), st = RM.strength(s, C), huge = (1n << 62n) + 12345n;
  const l = RM.limitsFor(s, st, huge, null, huge - 1n, null, C);
  ok('comparisons above the safe float integer stay exact', typeof l.permitted === 'bigint' && l.permitted <= huge - 1n);
  const l2 = RM.limitsFor(s, st, (1n << 53n) + 1n, null, 1n << 60n, null, C);
  ok('a backlog of 2^53 + 1 base units binds exactly, not 2^53', l2.permitted === (1n << 53n) + 1n && l2.binding === 'Eligible backlog (B)'); }
{ // M is floored to whole base units and never above the float estimate
  const s = Object.assign({ t: 0 }, strong), st = RM.strength(s, C), l = RM.limitsFor(s, st, 1n << 70n, null, 1n << 70n, null, C);
  ok('market capacity is a whole number of base units rounded down', typeof l.M === 'bigint' && Number(l.M) <= l.Mest * 1e7 + 1); }
ok('cfg rejects a company share that is not a whole number of basis points', (() => { try { RM.cfg({ companyShare: 0.60001 }); return false; } catch (e) { return true; } })());

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
