// PIN: the company and founding-team benefits arrangement. If this test fails, the arrangement changed.
// Update the pin only with the founder's separate, explicit approval of the change and its consequences.
import RM from '../release-model.js';
import P from '../release-policy.js';
let pass = 0, fail = 0; const ok = (n, c, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' · ' + x : '')); };
const DAY = RM.DAY, T0 = Date.UTC(2026, 0, 1);

const PIN_POLICY = [
  'accrual=2000000|Proposed|active=false',
  'annualAllowance=875000000|Undecided|active=false',
  'backlogCap=360000000|Proposed|active=false',
  'carryDays=180|Selected',
  'companyAllocation=1500000000|Confirmed',
  'companyShare=0.6|Confirmed',
  'completion="after blockchain confirmation"|Confirmed',
  'consumption="oldest first"|Selected',
  'dailyCeiling=null|Confirmed',
  'eligibility="next day"|Confirmed',
  'founderApproval=true|Confirmed',
  'teamAllocation=1000000000|Confirmed',
  'transfer="one transfer to the combined company and team wallet"|Confirmed'
].join('\n');
ok('the benefits policy (values and statuses) is exactly as approved', P.benefitsFingerprint() === PIN_POLICY);

const C = RM.cfg();
const U = 10000000n;   // base units per FINPI
ok('company 1.5B, team 1B, combined 2.5B, split 60:40 (integer base units)', C.companyAlloc === 1500000000n * U && C.teamAlloc === 1000000000n * U && C.allocation === 2500000000n * U && C.companyShare === 0.6 && C.shareNum === 6000n && C.shareDen === 10000n);
ok('180-day carry-over, accrual 2M and backlog cap 360M (the last two proposed)', C.carryDays === 180 && C.accrual === 2000000n * U && C.backlogCap === 360000000n * U);
ok('the annual allowance is inactive', C.annualActive === false);
ok('the proposed accrual and backlog cap are inactive by default', C.accrualActive === false && C.backlogCapActive === false);
ok('there is no daily ceiling setting', !('base' in C) && !('strong' in C) && !('dailyCeiling' in C));

// Golden run: a fixed market, fixed result. weak x3, strong x3, weak x2, strong x2 with a deep strong market.
const snap = (strong) => strong
  ? { t: 0, F: 1e12, P: 1e9, price: 1e-3, p24: 1e-3, p7: 1e-3, hi7: 1e-3, lo7: 1e-3, twap30: 1e-3, v24: 1e11, v7: 1e11, v30: 1e13, b7: 5e10, s7: 5e10, traders: 50, topShare: 0.05, age: 0 }
  : { t: 0, F: 1e12, P: 1, price: 1e-3, p24: 1.25e-3, p7: 1e-3, hi7: 2e-3, lo7: 1e-3, twap30: 1e-3, v24: 0, v7: 0, v30: 0, b7: 0, s7: 0, traders: 0, topShare: 1, age: 0 };
const eq = (got, want) => got.length === want.length && got.every((g, i) => g === M(want[i]));
const seq = [0, 0, 0, 1, 1, 1, 0, 0, 1, 1];
const M = (x) => BigInt(Math.round(x * 1e7));   // FINPI -> base units for the golden numbers
const rows = RM.simulate(seq.map((s, i) => ({ day: T0 + i * DAY, t: T0 + (i + 1) * DAY, partial: false, snap: snap(!!s) })), RM.cfg({ accrualActive: true, backlogCapActive: true }, { testScenario: true }));
ok('golden release per day', eq(rows.map((r) => r.release), [0, 0, 0, 6e6, 2e6, 2e6, 0, 0, 6e6, 2e6]));
ok('golden company credits (60%)', eq(rows.map((r) => r.company), [0, 0, 0, 3.6e6, 1.2e6, 1.2e6, 0, 0, 3.6e6, 1.2e6]));
ok('golden team credits (40%)', eq(rows.map((r) => r.team), [0, 0, 0, 2.4e6, 0.8e6, 0.8e6, 0, 0, 2.4e6, 0.8e6]));
ok('golden backlog after each day', eq(rows.map((r) => r.backlog), [2e6, 4e6, 6e6, 2e6, 2e6, 2e6, 4e6, 6e6, 2e6, 2e6]));
ok('golden totals', rows[9].released === M(18e6) && rows[9].companyReleased === M(10.8e6) && rows[9].teamReleased === M(7.2e6));
ok('golden: day 0 releases nothing (no same-day eligibility)', rows[0].release === 0n && rows[0].lim.B === 0n);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
