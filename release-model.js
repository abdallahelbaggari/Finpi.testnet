/* FINPI company and team release model (modified Option C) — simulation only.
   Pure functions. Moves nothing, signs nothing, stores nothing. Draft policy, not approved. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ReleaseModel = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var DAY = 86400000;
  var DEFAULTS = {
    base: 2e6,            // normal daily ceiling (FINPI)
    strong: 4e6,          // ceiling when every strength signal passes
    annualCap: 875e6,     // rolling 365-day cap (35% of 2.5B)
    allocation: 2.5e9,    // company 1.5B + team 1B
    carryDays: 180,       // unused amounts carry forward this long, then expire
    impact: 0.01,         // maximum price impact if the whole release were sold into the pool
    fee: 0.003,           // pool fee
    volShare: 0.10,       // share of average daily FINPI volume (30 days) that may be released
    minPoolPi: 1000,      // minimum Test-Pi in the pool
    maxDayMove: 0.25,     // pause if the price moved more than this in 24 hours
    volStrongPct: 0.02,   // 24h volume as a share of pool FINPI for a strength signal
    vol7StrongPct: 0.10,  // 7-day volume as a share of pool FINPI for a strength signal
    twapDays: 30,
    companyShare: 0.6
  };

  function cfg(o) {
    var c = {}, k;
    for (k in DEFAULTS) c[k] = DEFAULTS[k];
    if (o) for (k in o) if (o[k] != null && isFinite(o[k])) c[k] = Number(o[k]);
    return c;
  }

  /* Time-weighted average price over the window ending at `now`. ev: [{t, price}] oldest first. */
  function twap(ev, now, win) {
    var pts = [], i;
    for (i = 0; i < ev.length; i++) if (ev[i].t <= now && ev[i].price > 0) pts.push(ev[i]);
    if (!pts.length) return null;
    var start = Math.max(now - win, pts[0].t), span = now - start;
    if (span <= 0) return pts[pts.length - 1].price;
    var cur = pts[0].price, acc = 0, t = start;
    for (i = 0; i < pts.length; i++) { if (pts[i].t <= start) cur = pts[i].price; else break; }
    for (i = 0; i < pts.length; i++) {
      if (pts[i].t <= start) continue;
      acc += cur * (pts[i].t - t); t = pts[i].t; cur = pts[i].price;
    }
    acc += cur * (now - t);
    return acc / span;
  }

  /* Largest FINPI amount that, sold into the pool (constant product, with fee), moves the price down by at most `impact`. */
  function impactLimit(F, impact, fee) {
    if (!(F > 0) || !(impact > 0) || impact >= 1) return 0;
    return F * (1 / Math.sqrt(1 - impact) - 1) / (1 - (fee || 0));
  }
  /* Pool FINPI needed for the impact limit to allow `target` FINPI a day. */
  function poolNeeded(target, c) { return target * (1 - c.fee) / (1 / Math.sqrt(1 - c.impact) - 1); }
  /* 30-day FINPI volume needed for the volume limit to allow `target` FINPI a day. */
  function volumeNeeded(target, c) { return target * 30 / c.volShare; }

  /* Market snapshot at time T from the pool history h (oldest first: {t, P, F, price, kind, fin}). */
  function snapshotAt(h, T, c) {
    var last = null, first = null, ev = [], i, e, f;
    var lo1 = T - DAY, lo7 = T - 7 * DAY, lo30 = T - 30 * DAY;
    var v24 = 0, v7 = 0, v30 = 0, p24 = null, p7 = null;
    for (i = 0; i < h.length; i++) {
      e = h[i]; if (e.t > T) break;
      ev.push(e); last = e; if (!first) first = e;
      if (e.kind === 'buy' || e.kind === 'sell') {
        f = Number(e.fin) || 0;
        if (e.t > lo1) v24 += f; if (e.t > lo7) v7 += f; if (e.t > lo30) v30 += f;
      }
      if (e.t <= lo1) p24 = e.price;
      if (e.t <= lo7) p7 = e.price;
    }
    if (!last) return null;
    if (p24 == null) p24 = first.price;
    if (p7 == null) p7 = first.price;
    return { t: T, F: last.F, P: last.P, price: last.price, p24: p24, p7: p7, twap30: twap(ev, T, c.twapDays * DAY), v24: v24, v7: v7, v30: v30, age: T - last.t };
  }

  /* Illustrative market level: gates first, then the number of strength signals that pass (0..4). */
  function levelFor(s, c) {
    var none = function (g) { return { m: 0, count: 0, gate: g }; };
    if (!s || !(s.F > 0) || !(s.P > 0)) return none('No liquidity');
    if (s.P < c.minPoolPi) return none('Liquidity below minimum');
    if (s.age > 7 * DAY) return none('Market data not recent');
    if (s.p24 > 0 && Math.abs(s.price / s.p24 - 1) > c.maxDayMove) return none('Price move above limit');
    var n = 0;
    if (s.twap30 && s.price >= s.twap30) n++;
    if (s.v24 >= c.volStrongPct * s.F) n++;
    if (s.v7 >= c.vol7StrongPct * s.F) n++;
    if (s.price >= s.p7) n++;
    return { m: [0, 0.25, 0.5, 0.75, 1][n], count: n, gate: '' };
  }

  /* Daily permitted release: the smallest of the limits. */
  function limitsFor(s, lv, avail, annualRemaining, allocRemaining, c) {
    var ceiling = lv.m >= 1 ? c.strong : c.base * lv.m;
    var items = [
      ['Market ceiling', ceiling],
      ['Volume limit', c.volShare * (s ? s.v30 : 0) / 30],
      ['Liquidity limit', impactLimit(s ? s.F : 0, c.impact, c.fee)],
      ['Backlog available', avail],
      ['Annual cap remaining', annualRemaining],
      ['Allocation remaining', allocRemaining]
    ];
    var min = items[0], i;
    for (i = 1; i < items.length; i++) if (items[i][1] < min[1]) min = items[i];
    var permitted = Math.max(0, min[1]);
    return { ceiling: ceiling, volume: items[1][1], liquidity: items[2][1], avail: avail, annual: annualRemaining, alloc: allocRemaining, permitted: permitted, binding: lv.gate ? lv.gate : permitted <= 0 && lv.m === 0 ? 'Market level 0' : min[0] };
  }

  /* One snapshot per UTC day, from the first pool event (at most maxDays days, the latest). The last day ends at `now`. */
  function buildSnapshots(h, now, c, maxDays) {
    if (!h || !h.length) return [];
    var d0 = Math.floor(h[0].t / DAY) * DAY, d1 = Math.floor(now / DAY) * DAY, out = [], d, s;
    if (maxDays && (d1 - d0) / DAY + 1 > maxDays) d0 = d1 - (maxDays - 1) * DAY;
    for (d = d0; d <= d1; d += DAY) {
      s = snapshotAt(h, Math.min(d + DAY, now), c);
      if (s) out.push({ day: d, t: s.t, snap: s, partial: d + DAY > now });
    }
    return out;
  }

  /* Day-by-day simulation with limited carry-over (oldest backlog is used first, older than carryDays expires). */
  function simulate(snaps, c) {
    var ledger = [], released = 0, expired = 0, rows = [], i, j;
    for (i = 0; i < snaps.length; i++) {
      var d = snaps[i], backlog = 0;
      for (j = 0; j < ledger.length; j++) backlog += ledger[j].amt;
      var acc = Math.min(c.base, c.allocation - released - backlog);
      if (acc > 0) ledger.push({ i: i, amt: acc });
      var keep = [];
      for (j = 0; j < ledger.length; j++) { if (i - ledger[j].i >= c.carryDays) expired += ledger[j].amt; else keep.push(ledger[j]); }
      ledger = keep;
      var avail = 0; for (j = 0; j < ledger.length; j++) avail += ledger[j].amt;
      var last365 = 0; for (j = 0; j < rows.length; j++) if (i - j < 365) last365 += rows[j].release;
      var lv = levelFor(d.snap, c);
      var lim = limitsFor(d.snap, lv, avail, Math.max(0, c.annualCap - last365), Math.max(0, c.allocation - released), c);
      var r = lim.permitted, left = r;
      while (left > 1e-9 && ledger.length) { var e = ledger[0]; if (e.amt <= left + 1e-9) { left -= e.amt; ledger.shift(); } else { e.amt -= left; left = 0; } }
      released += r;
      var after = 0; for (j = 0; j < ledger.length; j++) after += ledger[j].amt;
      rows.push({ day: d.day, t: d.t, partial: d.partial, level: lv, lim: lim, release: r, company: r * c.companyShare, team: r * (1 - c.companyShare), backlog: after, expired: expired, released: released, snap: d.snap });
    }
    return rows;
  }

  return { DAY: DAY, DEFAULTS: DEFAULTS, cfg: cfg, twap: twap, impactLimit: impactLimit, poolNeeded: poolNeeded, volumeNeeded: volumeNeeded, snapshotAt: snapshotAt, levelFor: levelFor, limitsFor: limitsFor, buildSnapshots: buildSnapshots, simulate: simulate };
});
