/* FINPI company and founding-team benefits release calculation (Testnet) — simulation and rehearsal only.
   Pure functions. Moves nothing, signs nothing, stores nothing.

   R = min(B, M, A, W, G)
     B  eligible accumulated benefits (accrued on earlier days, oldest first, 180-day carry-over)
     M  market-supported capacity = S x min(V, L), floored to a whole number of base units
          S strength score 0..1 (provisional weights), V genuine-volume capacity, L liquidity capacity
          V and L describe how much the market could absorb; a transfer to the treasury is not a sale
     A  annual allowance, in the formula only while it is approved and active (undecided, so inactive)
     W  remaining company and team entitlement, tracked separately
     G  approved governance limit, in the formula only when one is set
   There is no fixed daily ceiling. A failed safety gate blocks the release whatever the amount.

   TOKEN AMOUNTS ARE INTEGER BASE UNITS (BigInt): 1 FINPI = 10,000,000 base units (7 decimals). No floating point is used for
   accrual, backlog, expiry, release, entitlements or the 60:40 ledger. Only market measurements (prices, volumes, scores and
   the capacity estimates V, L and S) are floating point, and they are converted to whole base units, rounded down, before
   they take part in the formula. Every setting and its status lives in release-policy.js. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./release-policy.js'));
  else root.ReleaseModel = factory(root.ReleasePolicy);
})(typeof self !== 'undefined' ? self : this, function (P) {
  'use strict';
  var DAY = 86400000, SCALE = 10000000n, DECIMALS = 7;
  var B = P.benefits, M = P.market;

  /* ---- base-unit helpers ---- */
  /* FINPI amount (decimal string or number with at most 7 decimals) -> base units. Throws on anything else. */
  function toBase(v) {
    var s = typeof v === 'number' ? (isFinite(v) && v >= 0 ? v.toFixed(DECIMALS) : '') : String(v == null ? '' : v).replace(/,/g, '').trim();
    var m = /^(\d+)(?:\.(\d{1,7}))?$/.exec(s);
    if (!m) throw new Error('Not a valid FINPI amount: ' + v);
    return BigInt(m[1]) * SCALE + BigInt((m[2] || '').padEnd(DECIMALS, '0'));
  }
  /* Typed text -> base units, or null when it is not a valid amount (more than 7 decimals, negative, empty). */
  function parseBase(v) { try { return toBase(v); } catch (e) { return null; } }
  /* Base units -> exact decimal string, trailing zeros removed. */
  function fromBase(b) {
    var neg = b < 0n, a = neg ? -b : b, s = a.toString().padStart(DECIMALS + 1, '0'), f = s.slice(-DECIMALS).replace(/0+$/, '');
    return (neg ? '-' : '') + s.slice(0, -DECIMALS) + (f ? '.' + f : '');
  }
  /* Base units -> grouped display text with at most `dec` decimals (cut, not rounded). */
  function fmtBase(b, dec) {
    if (b == null) return '—';
    var neg = b < 0n, a = neg ? -b : b, s = a.toString().padStart(DECIMALS + 1, '0'), i = s.slice(0, -DECIMALS), f = s.slice(-DECIMALS).slice(0, dec == null ? 2 : dec).replace(/0+$/, '');
    return (neg ? '-' : '') + i.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (f ? '.' + f : '');
  }
  /* A measured (floating-point) amount of FINPI -> whole base units, rounded down. */
  function floorBase(x) { return (isFinite(x) && x > 0) ? BigInt(Math.floor(x * 1e7)) : 0n; }
  function minB(a, b) { return a < b ? a : b; }
  function maxB(a, b) { return a > b ? a : b; }
  function sumB(a) { var t = 0n, j; for (j = 0; j < a.length; j++) t += a[j].amt; return t; }

  var AMOUNT_KEYS = ['companyAlloc', 'teamAlloc', 'accrual', 'backlogCap', 'annualAmount'];
  /* The protected arrangement. The calculation refuses to change these. Only a labelled test scenario may (opts.testScenario). */
  var PROTECTED = ['companyAlloc', 'teamAlloc', 'companyShare', 'carryDays', 'shareNum', 'shareDen', 'allocation', 'issuer'];

  /* cfg(o, opts): o holds scenario inputs (market settings, flags, accrual, backlog cap, annual allowance).
     Passing accrual or backlogCap switches that setting on for this scenario only; by default both are inactive, as in the policy. */
  function cfg(o, opts) {
    var c = {
      companyAlloc: toBase(B.companyAllocation.v), teamAlloc: toBase(B.teamAllocation.v), companyShare: B.companyShare.v,
      carryDays: B.carryDays.v, accrual: toBase(B.accrual.v), backlogCap: toBase(B.backlogCap.v),
      accrualActive: B.accrual.active === true, backlogCapActive: B.backlogCap.active === true,
      annualActive: !!B.annualAllowance.active, annualAmount: toBase(B.annualAllowance.v),
      impact: M.impact.v, fee: M.fee.v, volShare: M.volShare.v, staleDays: M.staleDays.v,
      depthTargetPi: M.depthTargetPi.v, moveLimit: M.moveLimit.v, rangeLimit: M.rangeLimit.v,
      volStrongPct: M.volStrongPct.v, vol7StrongPct: M.vol7StrongPct.v, partTarget: M.partTarget.v, twapDays: M.twapDays.v,
      criticalMove: M.criticalMove.v, governanceLimit: M.governanceLimit.v == null ? null : toBase(M.governanceLimit.v),
      weights: JSON.parse(JSON.stringify(M.weights.v)),
      issuer: P.identity.issuer.v, network: P.identity.network.v,
      flags: { pause: false, security: false, manipulation: false },
      obligations: 'unavailable'      // unavailable | covered | shortfall
    }, k, scenario = !!(opts && opts.testScenario === true);
    if (o) for (k in o) {
      if (PROTECTED.indexOf(k) >= 0 && !scenario) throw new Error('"' + k + '" is part of the protected arrangement and cannot be changed here');
      if (k === 'flags' && o.flags) { for (var f in o.flags) c.flags[f] = !!o.flags[f]; }
      else if (k === 'weights' && o.weights) { for (var w in o.weights) c.weights[w] = Number(o.weights[w]); }
      else if (k === 'accrual') { c.accrual = toBase(o[k]); c.accrualActive = true; }
      else if (k === 'backlogCap') { c.backlogCap = toBase(o[k]); c.backlogCapActive = true; }
      else if (AMOUNT_KEYS.indexOf(k) >= 0) c[k] = toBase(o[k]);
      else if (k === 'governanceLimit') c[k] = (o[k] == null) ? null : toBase(o[k]);
      else if (k === 'obligations' || k === 'network' || k === 'issuer') { if (o[k] != null) c[k] = String(o[k]); }
      else if (k === 'annualActive' || k === 'accrualActive' || k === 'backlogCapActive') c[k] = !!o[k];
      else if (k === 'criticalMove') c[k] = (o[k] == null || !isFinite(o[k])) ? null : Number(o[k]);
      else if (o[k] != null && isFinite(o[k])) c[k] = Number(o[k]);
    }
    c.allocation = c.companyAlloc + c.teamAlloc;
    // the company share as an exact ratio in basis points (60% = 6000 / 10000)
    c.shareDen = 10000n; c.shareNum = BigInt(Math.round(c.companyShare * 10000));
    if (Math.abs(Number(c.shareNum) / 10000 - c.companyShare) > 1e-12) throw new Error('The company share must be a whole number of basis points');
    return c;
  }

  function clamp(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }

  /* One confirmed combined release split 60:40 for the internal ledger, in integer base units.
     The company share is rounded half up; the team receives the exact remainder, so the two always add up to the release. */
  function split(R, c) {
    var co = (R * c.shareNum + c.shareDen / 2n) / c.shareDen;
    return { company: co, team: R - co };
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

  /* ---- market capacity estimates (floating point, ESTIMATED) ---- */
  /* Largest FINPI amount that, sold into the pool (constant product, with fee), moves the price down by at most `impact`.
     A hypothetical measure of market absorption; a transfer between wallets is not a sale. */
  function impactLimit(F, impact, fee) {
    if (!(F > 0) || !(impact > 0) || impact >= 1) return 0;
    return F * (1 / Math.sqrt(1 - impact) - 1) / (1 - (fee || 0));
  }
  /* Pool FINPI at which the liquidity capacity reaches `target` FINPI (an example, not a requirement). */
  function poolNeeded(target, c) { return target * (1 - c.fee) / (1 / Math.sqrt(1 - c.impact) - 1); }
  /* 30-day FINPI volume at which the volume capacity reaches `target` FINPI a day (an example, not a requirement). */
  function volumeNeeded(target, c) { return target * 30 / c.volShare; }
  /* Volume capacity a day. */
  function volumeCap(v30, c) { return c.volShare * (v30 > 0 ? v30 : 0) / 30; }
  /* Market capacity at full strength for a pool and volume (an estimate). */
  function capacityAt(F, v30, c) { return Math.min(volumeCap(v30, c), impactLimit(F, c.impact, c.fee)); }

  /* Market snapshot at time T from the pool history h (oldest first: {t, P, F, price, kind, fin, acct}).
     `eventAge` is the time since the last pool event (informational). `age` is the age of the DATA READ and is set by the
     caller (buildSnapshots): a quiet market is not stale data. */
  function snapshotAt(h, T, c) {
    var last = null, first = null, ev = [], i, e, f;
    var lo1 = T - DAY, lo7 = T - 7 * DAY, lo30 = T - 30 * DAY;
    var v24 = 0, v7 = 0, v30 = 0, b7 = 0, s7 = 0, p24 = null, p7 = null, hi7 = null, lw7 = null;
    var byAcct = {}, trades30 = 0, withAcct = 0;
    for (i = 0; i < h.length; i++) {
      e = h[i]; if (e.t > T) break;
      ev.push(e); last = e; if (!first) first = e;
      if (e.kind === 'buy' || e.kind === 'sell') {
        f = Number(e.fin) || 0;
        if (e.t > lo1) v24 += f;
        if (e.t > lo7) { v7 += f; if (e.kind === 'buy') b7 += f; else s7 += f; }
        if (e.t > lo30) { v30 += f; trades30++; if (e.acct) { withAcct++; byAcct[e.acct] = (byAcct[e.acct] || 0) + f; } }
      }
      if (e.t <= lo1) p24 = e.price;
      if (e.t <= lo7) p7 = e.price;
      if (e.t > lo7 && e.price > 0) { if (hi7 == null || e.price > hi7) hi7 = e.price; if (lw7 == null || e.price < lw7) lw7 = e.price; }
    }
    if (!last) return null;
    if (p24 == null) p24 = first.price;
    if (p7 == null) p7 = first.price;
    if (p7 > 0) { if (hi7 == null || p7 > hi7) hi7 = p7; if (lw7 == null || p7 < lw7) lw7 = p7; }
    var traders = null, topShare = null;
    if (trades30 > 0 && withAcct === trades30 && v30 > 0) {      // account data on every trade, otherwise unavailable
      var ks = Object.keys(byAcct), mx = 0; ks.forEach(function (k) { if (byAcct[k] > mx) mx = byAcct[k]; });
      traders = ks.length; topShare = mx / v30;
    }
    return { t: T, F: last.F, P: last.P, price: last.price, p24: p24, p7: p7, hi7: hi7, lo7: lw7, twap30: twap(ev, T, c.twapDays * DAY), v24: v24, v7: v7, v30: v30, b7: b7, s7: s7, traders: traders, topShare: topShare, age: 0, eventAge: T - last.t };
  }

  var COMPS = [
    ['vol', 'Volume'], ['depth', 'Liquidity depth'], ['stab', 'Price stability'], ['vola', 'Volatility'],
    ['bal', 'Buy and sell balance'], ['part', 'Participation'], ['conc', 'Concentration']
  ];

  /* Strength 0..1 from provisional components, times a data-freshness factor.
     freshness = 1 - min(1, data age / staleDays), where data age is the time since the last successful, verified read of the
     pool from Horizon. A quiet market lowers the volume component; it does not make the data stale.
     A failed critical gate gives 0 and blocks the release. Ordinary warnings only lower the score. */
  function strength(s, c) {
    var gates = [];
    if (!s || !(s.F > 0) || !(s.P > 0)) gates.push('Pool not found or empty');
    else if (s.age > c.staleDays * DAY) gates.push('Market data not recent');
    if (c.flags.pause) gates.push('Emergency pause');
    if (c.flags.security) gates.push('Security failure');
    if (c.flags.manipulation) gates.push('Manipulation flagged');
    if (s && c.criticalMove != null && s.p24 > 0 && Math.abs(s.price / s.p24 - 1) > c.criticalMove) gates.push('Price move above critical limit');
    if (c.obligations === 'shortfall') gates.push('User and merchant obligations not covered');
    else if (c.obligations === 'unavailable' && c.network === 'mainnet') gates.push('User and merchant obligations not verified');
    var out = { S: 0, gate: gates[0] || '', gates: gates, comps: [], coverage: 0, fresh: 0 };
    if (!s || !(s.F > 0) || !(s.P > 0)) return out;
    var sc = {
      vol: (clamp(s.v24 / (c.volStrongPct * s.F)) + clamp(s.v7 / (c.vol7StrongPct * s.F))) / 2,
      depth: clamp(s.P / c.depthTargetPi),
      stab: s.p24 > 0 ? 1 - clamp(Math.abs(s.price / s.p24 - 1) / c.moveLimit) : null,
      vola: (s.hi7 > 0 && s.lo7 > 0) ? 1 - clamp(((s.hi7 - s.lo7) / (s.twap30 || s.price)) / c.rangeLimit) : null,
      bal: (s.b7 + s.s7) > 0 ? 1 - Math.abs(s.b7 - s.s7) / (s.b7 + s.s7) : null,
      part: s.traders == null ? null : clamp(s.traders / c.partTarget),
      conc: s.topShare == null ? null : 1 - clamp(s.topShare)
    };
    var wAll = 0, wAvail = 0, acc = 0;
    COMPS.forEach(function (k) {
      var w = Number(c.weights[k[0]]) || 0, v = sc[k[0]];
      wAll += w;
      if (v != null) { wAvail += w; acc += w * v; }
      out.comps.push({ k: k[0], name: k[1], score: v, w: w, status: v == null ? 'UNAVAILABLE' : 'ESTIMATED' });
    });
    out.coverage = wAll > 0 ? wAvail / wAll : 0;
    out.fresh = 1 - clamp((s.age || 0) / (c.staleDays * DAY));
    // unavailable components count as 0 (weights are not re-scaled), so missing data lowers the score
    out.S = wAll > 0 ? clamp(acc / wAll) * out.fresh : 0;
    if (out.gate) out.S = 0;
    return out;
  }

  /* R = min(B, M, A, W, G), all in integer base units. A and G appear only when active or set.
     A failed gate blocks the release outright. V, L and Mest are floating-point estimates shown for information. */
  function limitsFor(s, st, Bk, A, W, G, c) {
    var V = volumeCap(s ? s.v30 : 0, c), L = impactLimit(s ? s.F : 0, c.impact, c.fee);
    var Mest = st.S * Math.min(V, L), Mc = floorBase(Mest);
    var items = [['Eligible backlog (B)', Bk], ['Market capacity (M)', Mc]];
    if (A != null) items.push(['Annual allowance (A)', A]);
    items.push(['Remaining allocation (W)', W]);
    if (G != null) items.push(['Governance limit (G)', G]);
    var min = items[0], i;
    for (i = 1; i < items.length; i++) if (items[i][1] < min[1]) min = items[i];
    var permitted = st.gate ? 0n : maxB(0n, min[1]);
    return { V: V, L: L, S: st.S, Mest: Mest, M: Mc, B: Bk, A: A, W: W, G: G, items: items, permitted: permitted, gate: st.gate, binding: st.gate ? st.gate : (permitted <= 0n && st.S === 0 ? 'Market strength 0' : min[0]) };
  }

  /* RELEASE, REDUCE RELEASE, HOLD, SUSPEND or NO ACTION REQUIRED. A recommendation only; the founder approves every release. */
  function recommend(lim) {
    if (lim.gate) return { k: 'SUSPEND', why: lim.gate };
    if (!(lim.B > 0n)) return { k: 'NO ACTION REQUIRED', why: 'No eligible backlog' };
    if (!(lim.permitted > 0n)) return { k: 'HOLD', why: lim.binding };
    if (lim.permitted < lim.B && lim.permitted < lim.W) return { k: 'REDUCE RELEASE', why: lim.binding };
    return { k: 'RELEASE', why: lim.binding };
  }

  /* One snapshot per UTC day, from the first pool event (at most maxDays days, the latest). The last day ends at `now`.
     Past days were read when they happened, so their data age is 0. The last day carries `dataAgeMs`: the time since the
     last successful, verified read of the pool (0 when it was just read). */
  function buildSnapshots(h, now, c, maxDays, dataAgeMs) {
    if (!h || !h.length) return [];
    var d0 = Math.floor(h[0].t / DAY) * DAY, d1 = Math.floor(now / DAY) * DAY, out = [], d, s;
    if (maxDays && (d1 - d0) / DAY + 1 > maxDays) d0 = d1 - (maxDays - 1) * DAY;
    for (d = d0; d <= d1; d += DAY) {
      s = snapshotAt(h, Math.min(d + DAY, now), c);
      if (s) out.push({ day: d, t: s.t, snap: s, partial: d + DAY > now });
    }
    if (out.length) out[out.length - 1].snap.age = Math.max(0, Number(dataAgeMs) || 0);
    return out;
  }

  /* Day-by-day simulation, in integer base units. Each day: expire amounts older than the carry-over, release from amounts
     accrued on EARLIER days (oldest first), then accrue today's amount, which is eligible from the next day. Company and team
     entitlements are tracked separately. Nothing here is a real release: a failed, pending or unconfirmed transfer consumes nothing. */
  function simulate(snaps, c) {
    var ledger = [], coRel = 0n, teRel = 0n, expired = 0n, rows = [], i, j;
    for (i = 0; i < snaps.length; i++) {
      var d = snaps[i], keep = [];
      for (j = 0; j < ledger.length; j++) { if (i - ledger[j].i > c.carryDays) expired += ledger[j].amt; else keep.push(ledger[j]); }
      ledger = keep;
      var avail = sumB(ledger);
      var last365 = 0n; for (j = 0; j < rows.length; j++) if (i - j < 365) last365 += rows[j].release;
      var coLeft = maxB(0n, c.companyAlloc - coRel), teLeft = maxB(0n, c.teamAlloc - teRel);
      var W = minB(coLeft * c.shareDen / c.shareNum, teLeft * c.shareDen / (c.shareDen - c.shareNum));
      var A = c.annualActive ? maxB(0n, c.annualAmount - last365) : null;
      var st = strength(d.snap, c);
      var lim = limitsFor(d.snap, st, avail, A, W, c.governanceLimit, c);
      var r = lim.permitted, left = r;
      while (left > 0n && ledger.length) { var e = ledger[0]; if (e.amt <= left) { left -= e.amt; ledger.shift(); } else { e.amt -= left; left = 0n; } }
      var sp = split(r, c);
      coRel += sp.company; teRel += sp.team;
      // today's accrual: after the release, so it is eligible from the next day; limited by the backlog cap and the allocation
      var backlogNow = sumB(ledger);
      var room = c.allocation - (coRel + teRel) - backlogNow;
      if (c.backlogCapActive) room = minB(room, c.backlogCap - backlogNow);
      var acc = c.accrualActive ? maxB(0n, minB(c.accrual, room)) : 0n;
      if (acc > 0n) ledger.push({ i: i, amt: acc });
      rows.push({ day: d.day, t: d.t, partial: d.partial, st: st, lim: lim, rec: recommend(lim), release: r, company: sp.company, team: sp.team,
        backlog: sumB(ledger), accrued: acc, expired: expired, released: coRel + teRel, companyReleased: coRel, teamReleased: teRel, snap: d.snap });
    }
    return rows;
  }

  function reserves(list, issuer) {
    var o = { P: 0, F: 0 }, fin = issuer ? 'FINPI:' + issuer : null;
    (list || []).forEach(function (x) {
      if (x.asset === 'native') o.P = Number(x.amount);
      else if (fin ? x.asset === fin : String(x.asset).indexOf('FINPI:') === 0) o.F = Number(x.amount);
    });
    return o;
  }

  /* Pool fee from the pool record (fee_bp): VERIFIED when present, otherwise the estimate. */
  function feeFrom(pool, c) {
    var bp = pool && Number(pool.fee_bp);
    if (bp > 0 && isFinite(bp)) return { fee: bp / 10000, status: 'VERIFIED' };
    return { fee: c.fee, status: 'ESTIMATED' };
  }

  /* Pool events from Horizon (newest first, paged), returned oldest first with the kind, size and account of each trade.
     get(path) returns parsed JSON, or null when not found. Reads about 130 days back.
     When opts.issuer is given, only reserves with exactly that FINPI asset count; anything else is dropped. */
  async function loadHistory(get, poolId, now, opts) {
    var issuer = opts && opts.issuer, out = [], url = '/liquidity_pools/' + poolId + '/effects?order=desc&limit=200', guard = 0, cutoff = now - 130 * DAY;
    while (url && guard++ < 30) {
      var j = await get(url), rec = (j && j._embedded && j._embedded.records) || [];
      rec.forEach(function (e) {
        if (e.liquidity_pool && e.liquidity_pool.reserves) {
          var r = reserves(e.liquidity_pool.reserves, issuer);
          out.push({ t: Date.parse(e.created_at), type: e.type, P: r.P, F: r.F, acct: e.account || null });
        }
      });
      if (rec.length < 200) break;
      if (Date.parse(rec[rec.length - 1].created_at) < cutoff) break;
      var nx = j._links && j._links.next && j._links.next.href;
      url = nx ? nx.replace(/^https?:\/\/[^/]+/, '') : '';
    }
    out.reverse();
    var prev = null;
    out.forEach(function (p) {
      p.price = p.F > 0 ? p.P / p.F : 0;
      if (prev && /trade/.test(p.type)) { var dF = prev.F - p.F; p.kind = dF > 0 ? 'buy' : 'sell'; p.fin = Math.abs(dF); }
      prev = p;
    });
    return out.filter(function (p) { return p.F > 0 && p.P > 0; });
  }

  return { DAY: DAY, SCALE: SCALE, DECIMALS: DECIMALS, COMPS: COMPS, toBase: toBase, parseBase: parseBase, fromBase: fromBase, fmtBase: fmtBase, floorBase: floorBase,
    loadHistory: loadHistory, reserves: reserves, feeFrom: feeFrom, cfg: cfg, policyHash: function () { return P.policyHash(); }, benefitsHash: function () { return P.benefitsHash(); }, split: split, twap: twap, impactLimit: impactLimit,
    poolNeeded: poolNeeded, volumeNeeded: volumeNeeded, volumeCap: volumeCap, capacityAt: capacityAt, snapshotAt: snapshotAt, strength: strength,
    limitsFor: limitsFor, recommend: recommend, buildSnapshots: buildSnapshots, simulate: simulate };
});
