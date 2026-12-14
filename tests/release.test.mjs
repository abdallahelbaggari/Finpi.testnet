// Company/team release model (modified Option C, 180-day carry-over). Simulation only: pure functions, simulated markets.
import RM from '../release-model.js';
let pass = 0, fail = 0; const ok = (n, c, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' · ' + x : '')); };
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e * Math.max(1, Math.abs(b));
const C = RM.cfg(), DAY = RM.DAY, T0 = Date.UTC(2026, 0, 1);

// Deep, busy market so only the model's own limits matter. level: 'strong' | 'weak'
const snap = (i, level) => ({ day: T0 + i * DAY, t: T0 + (i + 1) * DAY, partial: false, snap: { t: T0 + (i + 1) * DAY, F: 1e12, P: 1e9, price: 1e-3, p24: 1e-3, p7: 1e-3, twap30: 1e-3, v24: 1e11, v7: 1e11, v30: 1e13, age: level === 'weak' ? 9 * DAY : 0 } });
const run = (levels, o) => RM.simulate(levels.map((l, i) => snap(i, l)), RM.cfg(o));
const rep = (l, n) => Array(n).fill(l);

// 1 · price-impact limit
{ const F = 1000, x = RM.impactLimit(F, 0.01, 0.003), xin = x * (1 - 0.003), ratio = Math.pow(F / (F + xin), 2);
  ok('impact limit: selling that amount moves the price down by 1%', near(ratio, 0.99), x.toFixed(4) + ' FINPI of 1,000');
  ok('impact limit is zero without liquidity', RM.impactLimit(0, 0.01, 0.003) === 0);
  ok('pool needed for 2M a day is about 395.8M FINPI', near(RM.poolNeeded(2e6, C), 395.8e6, 0.0005), RM.poolNeeded(2e6, C).toFixed(0));
  ok('a pool of that size passes the same impact test', near(RM.impactLimit(RM.poolNeeded(2e6, C), 0.01, 0.003), 2e6));
  ok('30-day volume needed for 2M a day is 600M FINPI', near(RM.volumeNeeded(2e6, C), 600e6)); }

// 2 · average price
{ const ev = [{ t: 0, price: 1 }, { t: 10 * DAY, price: 3 }];
  ok('average over a window: half at 1, half at 3 gives 2', near(RM.twap(ev, 20 * DAY, 20 * DAY), 2));
  ok('price before the window start counts', near(RM.twap(ev, 40 * DAY, 20 * DAY), 3));
  ok('young pool is averaged over its own life', near(RM.twap(ev, 20 * DAY, 90 * DAY), 2));
  ok('no events gives null', RM.twap([], 5, 10) === null); }

// 3 · market level
{ const s = { F: 100000, P: 40000, price: 0.4, p24: 0.4, p7: 0.4, twap30: 0.4, v24: 5000, v7: 20000, v30: 50000, age: 0 };
  ok('all four signals pass: level 100%', RM.levelFor(s, C).m === 1 && RM.levelFor(s, C).count === 4);
  ok('price below its 30-day average removes one signal: 75%', RM.levelFor({ ...s, twap30: 0.5 }, C).m === 0.75);
  ok('no signals: level 0', RM.levelFor({ ...s, twap30: 0.5, v24: 0, v7: 0, p7: 0.5 }, C).m === 0);
  ok('pool below the minimum Test-Pi pauses', RM.levelFor({ ...s, P: 500 }, C).gate === 'Liquidity below minimum');
  ok('old market data pauses', RM.levelFor({ ...s, age: 8 * DAY }, C).gate === 'Market data not recent');
  ok('a 30% daily move pauses', RM.levelFor({ ...s, price: 0.52 }, C).gate === 'Price move above limit');
  ok('no pool pauses', RM.levelFor(null, C).gate === 'No liquidity'); }

// 4 · the smallest limit wins
{ const lv = { m: 1, count: 4, gate: '' };
  const l = RM.limitsFor({ F: 1e12, v30: 21e6 }, lv, 5e9, 9e5, 5e9, { ...C, volShare: 1 });
  ok('limits: market 4M, volume 700,000, annual 900,000 → permitted 700,000, volume binds', near(l.permitted, 7e5) && l.binding === 'Volume limit', l.binding);
  const l2 = RM.limitsFor({ F: 1e12, v30: 21e6 }, lv, 5e9, 5e5, 5e9, { ...C, volShare: 1 });
  ok('limits: market 4M, volume 700,000, annual 500,000 → permitted 500,000, annual cap binds', l2.permitted === 5e5 && l2.binding === 'Annual cap remaining', l2.binding);
  const l3 = RM.limitsFor({ F: 24722, v30: 0 }, lv, 5e9, 875e6, 2.5e9, C);
  ok('no trading volume: nothing is permitted', l3.permitted === 0 && l3.binding === 'Volume limit'); }

// 5 · carry-over
{ const r = run([...rep('weak', 10), 'strong']);
  ok('10 weak days release nothing and build a 20M backlog', r.slice(0, 10).every((x) => x.release === 0) && near(r[9].backlog, 20e6));
  ok('first strong day releases 4M: 2M of today plus 2M of backlog', near(r[10].release, 4e6) && near(r[10].backlog, 18e6), r[10].release + ' · backlog ' + r[10].backlog);
  ok('split 60:40', near(r[10].company, 2.4e6) && near(r[10].team, 1.6e6));
  const r1 = run([...rep('weak', 10), 'strong'], { carryDays: 1 });
  ok('without carry-over a strong day releases only the 2M of that day', near(r1[10].release, 2e6));
  const r2 = run(rep('weak', 200));
  ok('after 200 weak days the backlog is limited to 360M (180 days)', near(r2[199].backlog, 360e6) && near(r2[199].expired, 40e6), r2[199].backlog + ' · expired ' + r2[199].expired);
  const rm = run([...rep('weak', 3), 'strong', 'strong']);
  ok('backlog clears 2M a day above the normal rate: 6M backlog: 4M a day while the backlog lasts', near(rm[3].release, 4e6) && near(rm[4].release, 4e6) && near(rm[4].backlog, 2e6), rm[4].backlog); }

// 6 · annual cap
{ const r = run([...rep('weak', 180), ...rep('strong', 500)]);
  let mx = 0; for (let i = 0; i + 365 <= r.length; i++) { let s = 0; for (let j = i; j < i + 365; j++) s += r[j].release; if (s > mx) mx = s; }
  ok('no 365-day window releases more than 875M', mx <= 875e6 + 1, (mx / 1e6).toFixed(3) + 'M');
  ok('the annual cap binds at some point', r.some((x) => x.lim.binding === 'Annual cap remaining')); }

// 7 · allocation limit
{ const r = run(rep('strong', 1400)), tot = r[r.length - 1].released;
  ok('total release never exceeds the 2.5B allocation', near(tot, 2.5e9) && r.every((x) => x.released <= 2.5e9 + 1), tot);
  ok('nothing is released after the allocation is used', r[1399].release === 0);
  ok('company gets 1.5B and team 1B in total', near(r.reduce((s, x) => s + x.company, 0), 1.5e9) && near(r.reduce((s, x) => s + x.team, 0), 1.0e9)); }

// 8 · from real-looking pool history
{ const h = []; let P = 10000, F = 25000; const add = (t, kind, dF) => { const F2 = F + dF, P2 = P * F / F2; h.push({ t, kind, fin: Math.abs(dF), P: P2, F: F2, price: P2 / F2 }); P = P2; F = F2; };
  h.push({ t: T0, kind: 'add', fin: 25000, P, F, price: P / F });
  for (let d = 1; d <= 20; d++) { add(T0 + d * DAY + 3600000, d % 3 ? 'buy' : 'sell', d % 3 ? -400 : 300); }
  const now = T0 + 20 * DAY + 12 * 3600000, snaps = RM.buildSnapshots(h, now, C, 90);
  ok('one snapshot per UTC day, the last one partial and ending now', snaps.length === 21 && snaps[20].partial && snaps[20].t === now, snaps.length);
  const s = snaps[20].snap;
  ok('30-day volume counts every trade so far', near(s.v30, h.filter((x) => x.kind !== 'add').reduce((a, x) => a + x.fin, 0)));
  ok('24-hour window ends at the snapshot', s.v24 >= 0 && s.v24 <= 400);
  const rows = RM.simulate(snaps, C), last = rows[rows.length - 1];
  ok('at this pool size the liquidity limit is only a few hundred FINPI a day, far below 2M', last.release < 1000 && last.release >= 0, last.release.toFixed(2) + ' · ' + last.lim.binding);
  ok('backlog only grows while releases are small, never above 360M', last.backlog <= 360e6 + 1 && last.backlog > 0);
  ok('max days keeps only the latest days', RM.buildSnapshots(h, now, C, 5).length === 5);
  ok('no history gives no days', RM.buildSnapshots([], now, C, 90).length === 0);
  ok('release is never negative and never above the ceiling', rows.every((x) => x.release >= 0 && x.release <= C.strong)); }

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
