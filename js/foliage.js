/* Foliage: obstruction types and the loss in dB through foliage (ITU-R P.833). */
(function (root) {
  'use strict';
  /* ---------- Obstruction types: what the obstruction is made of decides whether the Moon can shine through ----------
   * 0 = building / solid (also hills, walls, sheds): blocks completely. This is the default for anything untagged.
   * 1 = deciduous foliage: in leaf or bare.   2 = evergreen foliage.
   *
   * Foliage loss follows ITU-R Recommendation P.833 (attenuation in vegetation), woodland row: specific attenuation
   * gamma (dB/m) and a maximum attenuation Am (dB) at 105.9, 466.475, 949, 1852.2 and 2117.5 MHz, combined as
   *     A = Am * (1 - exp(-d * gamma / Am))        with d = path length through the foliage in metres.
   * We interpolate gamma (log-log) and Am (log-linear) between those frequencies, so every band gets a value.
   * The table was checked against the P.833-10 PDF itself (Table 1, page 3) on 2026-12-12: all ten values match.
   * What is NOT sourced: the leaf/bare/evergreen factors. P.833 says only that near 1 GHz trees in leaf attenuate
   * "about 20% more" than leafless ones, so in leaf = 1.1 and bare = 0.9 (a 1.22 ratio). Evergreen has no published split
   * that we found; it defaults to the in-leaf factor. All of depth and the three factors are editable.
   * Limits: the table is for terrestrial paths; the Moon crosses crowns at a slant, vertical polarisation sees more loss
   * below 1 GHz (trunks), and foliage also adds noise (it is a lossy thing at about ambient temperature). Not modelled. */
  const TYPES = [{ id: 0, key: 'solid', label: 'Building / solid' }, { id: 1, key: 'decid', label: 'Deciduous foliage' }, { id: 2, key: 'evergreen', label: 'Evergreen foliage' }];
  const ITU_WOODLAND = [[105.9, 0.04, 9.4], [466.475, 0.12, 18.0], [949, 0.17, 26.5], [1852.2, 0.30, 29.0], [2117.5, 0.34, 34.1]];   // MHz, gamma dB/m, Am dB
  // Foliage depth presets are rough guesses of how much foliage the Moon path crosses; pick the one that matches the obstruction
  const DEPTHS = [{ m: 2, label: 'Hedge or thin screen (2 m)' }, { m: 4, label: 'Single garden tree (4 m)' },
    { m: 8, label: 'Small group of trees (8 m)' }, { m: 15, label: 'Dense belt of trees (15 m)' }, { m: 30, label: 'Woodland (30 m)' }];
  const DEF_LOSS = { depth: 4, decid_bare: 0.9, decid_leaf: 1.1, evergreen: 1.1 };
  function woodland(freq) {
    const T = ITU_WOODLAND, n = T.length;
    let i = 0;
    // Stryker disable next-line EqualityOperator: at a table frequency either neighbouring segment gives the same value
    while (i < n - 2 && freq > T[i + 1][0]) i++;
    const [f0, g0, a0] = T[i], [f1, g1, a1] = T[i + 1], t = (Math.log(freq) - Math.log(f0)) / (Math.log(f1) - Math.log(f0));
    return { gamma: Math.exp(Math.log(g0) + t * (Math.log(g1) - Math.log(g0))), am: Math.min(40, Math.max(1, a0 + t * (a1 - a0))),
      extrapolated: freq < T[0][0] || freq > T[n - 1][0] };
  }
  /* Other published foliage models, for comparison only (the planner does not use them):
   * - ITU-R P.833-10 equation (4), slant paths through Austrian pine woodland: L = 0.25 f^0.39 d^0.25 el^0.05 (f MHz, d m, el degrees).
   * - Weissberger modified exponential decay (f in GHz, d in m): 0.45 f^0.284 d for d <= 14 m, 1.33 f^0.284 d^0.588 above (up to 400 m).
   *   As printed in Zhang et al., arXiv:1902.06798, read from its HTML version.
   * - P.833-10 equation (2): Am = A1 f^alpha (f MHz) from three measurement campaigns: Rio 0.18, 0.752; Mulhouse 1.15, 0.43; St Petersburg 1.37, 0.42. */
  const ituSlant = (fMHz, d, el) => 0.25 * Math.pow(fMHz, 0.39) * Math.pow(d, 0.25) * Math.pow(el, 0.05);
  const weissberger = (fMHz, d) => { const g = fMHz / 1000; return d <= 14 ? 0.45 * Math.pow(g, 0.284) * d : 1.33 * Math.pow(g, 0.284) * Math.pow(d, 0.588); };
  const AM_FITS = [{ place: 'Rio de Janeiro (park, tropical trees)', a1: 0.18, alpha: 0.752 }, { place: 'Mulhouse (forest)', a1: 1.15, alpha: 0.43 },
    { place: 'St Petersburg (mixed forest)', a1: 1.37, alpha: 0.42 }];
  // 'leaf' or 'bare' on a given date; setting 'auto' uses the hemisphere and date (northern leaf season roughly 25 Apr to 15 Oct)
  function seasonAt(t, lat, setting) {
    if (setting === 'leaf' || setting === 'bare') return setting;
    const d = new Date(t), doy = Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86400000);
    const leafN = doy >= 115 && doy <= 288;
    return ((lat >= 0) ? leafN : !leafN) ? 'leaf' : 'bare';
  }
  // extra loss in dB for passing through an obstruction of this type; Infinity = completely blocked
  function lossDb(ty, freq, season, table, depth) {
    if (!ty) return Infinity;
    const t = Object.assign({}, DEF_LOSS, table || {}), w = woodland(freq);
    if (depth > 0) t.depth = depth;
    const k = ty === 2 ? t.evergreen : (season === 'leaf' ? t.decid_leaf : t.decid_bare);
    return w.am * (1 - Math.exp(-t.depth * w.gamma * k / w.am));
  }

  const api = { TYPES, DEF_LOSS, DEPTHS, ITU_WOODLAND, woodland, ituSlant, weissberger, AM_FITS, seasonAt, lossDb };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Foliage = api;
})(globalThis);   // globalThis is window in a browser
