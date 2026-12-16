/* FINPI release policy (Testnet): the settings behind the company and founding-team benefits release.
   Plain data with a status on every value. Nothing here moves, signs or stores anything.
   Statuses: Confirmed, Selected, Proposed, Undecided, Estimated, Illustrative.
   The "benefits" group is protected: it is read by the release calculation and is pinned by tests/benefits-pin.test.mjs.
   Changing it needs the founder's separate, explicit approval and a new pin. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ReleasePolicy = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* PROTECTED: the company and founding-team benefits arrangement. */
  var benefits = {
    companyAllocation: { v: 1500000000, status: 'Confirmed', note: 'Company allocation (FINPI)' },
    teamAllocation: { v: 1000000000, status: 'Confirmed', note: 'Founding-team allocation (FINPI)' },
    companyShare: { v: 0.6, status: 'Confirmed', note: 'Every release is accounted 60% company / 40% team' },
    carryDays: { v: 180, status: 'Selected', note: 'Limited carry-over; unreleased amounts expire after 180 days' },
    consumption: { v: 'oldest first', status: 'Selected', note: 'Oldest eligible amount is used first' },
    eligibility: { v: 'next day', status: 'Confirmed', note: 'Amounts accrued today become eligible the following day' },
    dailyCeiling: { v: null, status: 'Confirmed', note: 'No fixed daily release ceiling' },
    accrual: { v: 2000000, status: 'Proposed', active: false, note: 'Daily accrual (FINPI), not approved; inactive' },
    backlogCap: { v: 360000000, status: 'Proposed', active: false, note: 'Backlog cap (FINPI), not approved; inactive' },
    annualAllowance: { v: 875000000, status: 'Undecided', active: false, note: 'Rolling 365-day allowance; inactive unless separately approved' },
    founderApproval: { v: true, status: 'Confirmed', note: 'Founder approval for every release' },
    transfer: { v: 'one transfer to the combined company and team wallet', status: 'Confirmed', note: 'Split 60:40 in the internal ledger, not on the blockchain' },
    completion: { v: 'after blockchain confirmation', status: 'Confirmed', note: 'Pending, failed or unconfirmed transfers consume nothing' }
  };

  /* Market parameters: all proposed or estimated until tested and approved. */
  var market = {
    impact: { v: 0.01, status: 'Proposed', note: 'Price impact used for the liquidity capacity' },
    fee: { v: 0.003, status: 'Estimated', note: 'Pool fee; read from the pool record when it is available' },
    volShare: { v: 0.10, status: 'Proposed', note: 'Share of average daily genuine volume' },
    staleDays: { v: 7, status: 'Proposed', note: 'Market data older than this is stale' },
    depthTargetPi: { v: 10000, status: 'Illustrative', note: 'Pool Test-Pi at which the depth score reaches 1' },
    moveLimit: { v: 0.25, status: 'Illustrative', note: '24-hour price move at which the stability score reaches 0' },
    rangeLimit: { v: 0.5, status: 'Illustrative', note: '7-day price range at which the volatility score reaches 0' },
    volStrongPct: { v: 0.02, status: 'Illustrative', note: '24h volume as a share of pool FINPI for a full volume score' },
    vol7StrongPct: { v: 0.10, status: 'Illustrative', note: '7-day volume as a share of pool FINPI for a full volume score' },
    partTarget: { v: 10, status: 'Illustrative', note: 'Distinct traders in 30 days for a full participation score' },
    twapDays: { v: 30, status: 'Proposed', note: 'Averaging window' },
    weights: { v: { vol: 1, depth: 1, stab: 1, vola: 1, bal: 1, part: 1, conc: 1 }, status: 'Proposed', note: 'Provisional equal weights, not calibrated' },
    criticalMove: { v: null, status: 'Undecided', note: 'No approved critical price-move threshold, so volatility lowers the score only' },
    governanceLimit: { v: null, status: 'Undecided', note: 'No approved governance limit' }
  };

  var identity = {
    issuer: { v: 'GCHPVBHZBKHOXOWHKFNTPEPIION63J7PRQLO4CKSSDUW7NPDZGVSJ2K4', status: 'Confirmed', note: 'FINPI issuer' },
    network: { v: 'testnet', status: 'Confirmed', note: 'Pi Testnet' },
    combinedWallet: { v: null, status: 'Undecided', note: 'Combined Company and Team receiving wallet; not designated. Never filled in by code' }
  };

  /* The exact text the pin test compares. Covers every value and status in the benefits group. */
  function benefitsFingerprint() {
    return Object.keys(benefits).sort().map(function (k) {
      var b = benefits[k];
      return k + '=' + JSON.stringify(b.v) + '|' + b.status + (b.active === undefined ? '' : '|active=' + b.active);
    }).join('\n');
  }

  /* Canonical text of a whole group: keys sorted, one entry per line, value, status and active flag. Same input, same text. */
  function canon(g, name) {
    return name + '\n' + Object.keys(g).sort().map(function (k) {
      var b = g[k];
      return k + '=' + JSON.stringify(b.v) + '|' + b.status + (b.active === undefined ? '' : '|active=' + b.active);
    }).join('\n');
  }
  function policyCanonical() { return canon(benefits, 'benefits') + '\n--\n' + canon(market, 'market') + '\n--\n' + canon(identity, 'identity'); }

  /* SHA-256 (synchronous, no dependencies) so the policy version can be bound to an approval. */
  function sha256(str) {
    var K = [], i, j, p = 2, n = 0;
    function frac(x) { return ((x - Math.floor(x)) * 4294967296) | 0; }
    while (n < 64) { for (j = 2; j * j <= p && p % j; j++); if (j * j > p) { K[n++] = frac(Math.pow(p, 1 / 3)); } p++; }
    var H = [], q = 2; n = 0;
    while (n < 8) { for (j = 2; j * j <= q && q % j; j++); if (j * j > q) { H[n++] = frac(Math.sqrt(q)); } q++; }
    var b = [], s = unescape(encodeURIComponent(str)), l = s.length * 8;
    var nw = (((l + 64) >> 9) << 4) + 16;
    for (i = 0; i < nw; i++) b[i] = 0;
    for (i = 0; i < s.length; i++) b[i >> 2] |= s.charCodeAt(i) << (24 - (i % 4) * 8);
    b[l >> 5] |= 0x80 << (24 - l % 32); b[nw - 1] = l;
    function rr(x, c) { return (x >>> c) | (x << (32 - c)); }
    for (i = 0; i < b.length; i += 16) {
      var w = b.slice(i, i + 16), a = H.slice(0), t;
      for (j = 0; j < 64; j++) {
        if (j >= 16) { var w15 = w[j - 15], w2 = w[j - 2]; w[j] = (w[j - 16] + (rr(w15, 7) ^ rr(w15, 18) ^ (w15 >>> 3)) + w[j - 7] + (rr(w2, 17) ^ rr(w2, 19) ^ (w2 >>> 10))) | 0; }
        var t1 = (a[7] + (rr(a[4], 6) ^ rr(a[4], 11) ^ rr(a[4], 25)) + ((a[4] & a[5]) ^ (~a[4] & a[6])) + K[j] + w[j]) | 0;
        var t2 = ((rr(a[0], 2) ^ rr(a[0], 13) ^ rr(a[0], 22)) + ((a[0] & a[1]) ^ (a[0] & a[2]) ^ (a[1] & a[2]))) | 0;
        a = [(t1 + t2) | 0, a[0], a[1], a[2], (a[3] + t1) | 0, a[4], a[5], a[6]];
      }
      for (j = 0; j < 8; j++) H[j] = (H[j] + a[j]) | 0;
    }
    return H.map(function (x) { return ('00000000' + (x >>> 0).toString(16)).slice(-8); }).join('');
  }
  function policyHash() { return sha256(policyCanonical()); }
  function benefitsHash() { return sha256(canon(benefits, 'benefits')); }

  /* A development safeguard, not a security boundary: freezing stops accidental changes in the page's own code. */
  function deepFreeze(o) { Object.keys(o).forEach(function (k) { if (o[k] && typeof o[k] === 'object') deepFreeze(o[k]); }); return Object.freeze(o); }
  deepFreeze(benefits); deepFreeze(market); deepFreeze(identity);

  return Object.freeze({ benefits: benefits, market: market, identity: identity, benefitsFingerprint: benefitsFingerprint, policyCanonical: policyCanonical, policyHash: policyHash, benefitsHash: benefitsHash, sha256: sha256 });
});
