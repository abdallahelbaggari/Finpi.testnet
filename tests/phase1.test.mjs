// Phase 1 safeguards: frozen policy, protected overrides, inactive accrual and cap, AMM spot-decline formula.
import RM from '../release-model.js';
import P from '../release-policy.js';
let pass = 0, fail = 0; const ok = (n, c, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' · ' + x : '')); };
const DAY = RM.DAY, T0 = Date.UTC(2026, 0, 1), U = 10000000n, B = RM.toBase;
const weak = { F: 1000, P: 1, price: 1e-3, p24: 1e-3, v30: 0, v24: 0, v7: 0, traders30: 0, top: 1, age: 0 };
const days = (n, o, opts) => RM.simulate(Array.from({ length: n }, (_, i) => ({ day: T0 + i * DAY, t: T0 + (i + 1) * DAY, partial: false, snap: Object.assign({ t: 0 }, weak) })), RM.cfg(o, opts));
const throws = (f) => { try { f(); return false; } catch (e) { return true; } };

// 1 · protected arrangement cannot be overridden by the calculation
for (const [k, v] of [['companyAlloc', 1e9], ['teamAlloc', 1e9], ['companyShare', 0.5], ['carryDays', 365], ['issuer', 'GX'], ['shareNum', 1n]])
  ok('cfg refuses to change ' + k, throws(() => RM.cfg({ [k]: v })));
ok('only a labelled test scenario may change the protected arrangement', !throws(() => RM.cfg({ companyAlloc: 6e6 }, { testScenario: true })) && throws(() => RM.cfg({ companyAlloc: 6e6 }, { testScenario: 'yes' })));
ok('market and scenario inputs are still allowed', !throws(() => RM.cfg({ fee: 0.01, staleDays: 3, flags: { pause: true }, annualActive: true })));

// 2 · accrual and backlog cap are inactive unless approved or explicitly simulated
const C = RM.cfg();
ok('accrual and backlog cap are inactive in the policy and in the default calculation', P.benefits.accrual.active === false && P.benefits.backlogCap.active === false && C.accrualActive === false && C.backlogCapActive === false);
{ const r = days(30); ok('default: no accrual means no backlog and nothing to release', r.every((x) => x.accrued === 0n && x.backlog === 0n && x.release === 0n)); }
{ const r = days(30, { accrual: 2e6 }); ok('passing an accrual switches it on for that scenario only', r[29].backlog === 30n * 2000000n * U && !RM.cfg().accrualActive); }
{ const r = days(200, { accrual: 2e6 }); ok('with accrual on and no cap switched on, the 360M cap is NOT applied', r[199].backlog > 360000000n * U, String(r[199].backlog / U)); }
{ const r = days(200, { accrual: 2e6, backlogCap: 100e6 }); ok('a cap passed as a scenario is applied', r.every((x) => x.backlog <= 100000000n * U)); }

// 3 · policy is frozen and hashed
ok('the policy objects are frozen', Object.isFrozen(P) && Object.isFrozen(P.benefits) && Object.isFrozen(P.benefits.accrual) && Object.isFrozen(P.market.weights.v));
{ const before = P.policyHash(); try { P.benefits.companyShare.v = 0.5; } catch (e) {} try { P.benefits.companyAllocation.v = 1; } catch (e) {}
  ok('writes to the policy have no effect', P.policyHash() === before && P.benefits.companyShare.v === 0.6 && P.benefits.companyAllocation.v === 1500000000); }
ok('the policy hash is a 64-character SHA-256 and is stable', /^[0-9a-f]{64}$/.test(P.policyHash()) && P.policyHash() === P.policyHash() && RM.policyHash() === P.policyHash());
ok('sha256 matches known vectors', P.sha256('abc') === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' && P.sha256('') === 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
ok('a different text gives a different hash', P.sha256(P.policyCanonical() + ' ') !== P.policyHash());
ok('the benefits hash is pinned (changes only with the founder\'s approval of a new arrangement)', P.benefitsHash() === 'da4b57bd906469122dbc3e4a3d9fd51993c6fa002627b6cd0423f4f89a0339ff');
ok('the combined receiving wallet is Undecided and not filled in', P.identity.combinedWallet.v === null && P.identity.combinedWallet.status === 'Undecided');

// 4 · liquidity capacity formula: marginal spot-price decline, checked against a constant-product pool
for (const [F, Pi, f, i] of [[1e6, 1e4, 0.003, 0.01], [1e6, 1e4, 0.003, 0.05], [1e6, 1e4, 0.003, 0.10], [5e5, 2e3, 0.01, 0.02], [2e7, 9e4, 0, 0.03]]) {
  const gross = RM.impactLimit(F, i, f), net = gross * (1 - f), F2 = F + net, P2 = F * Pi / F2;
  const spotDecline = 1 - (P2 / F2) / (Pi / F);
  ok('F=' + F + ' f=' + f + ' i=' + i + ': the capacity moves the spot price by exactly i', Math.abs(spotDecline - i) < 1e-9, spotDecline.toFixed(10));
}
{ const F = 1e6, f = 0.003, i = 0.01, gross = RM.impactLimit(F, i, f), net = gross * (1 - f);
  ok('before-fee slippage and spot decline are different measures (slippage is about half)', Math.abs(net / (F + net) - 0.00501) < 2e-5 && gross > 5000 && gross < 5100, gross.toFixed(1)); }
ok('zero or invalid inputs give no capacity', RM.impactLimit(0, 0.01, 0.003) === 0 && RM.impactLimit(1e6, 0, 0.003) === 0 && RM.impactLimit(1e6, 1, 0.003) === 0);

console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
