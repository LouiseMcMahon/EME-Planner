/* Which band-dependent inputs the planner shows: rain and cloud, Faraday, ground and pointing are hidden on bands where they cannot matter, with no page code in it.
 * Every cut-off is ours (a judgement, not a standard) and is listed on data.html. An input that already holds a value stays visible. */
(function (root) {
  'use strict';
  const dep = (name, file) => root[name] || require(file);
  // Stryker disable next-line StringLiteral: the global name is only looked up in the browser; in Node the require path decides
  const Prop = dep('Prop', './prop.js'), Faraday = dep('Faraday', './faraday.js'), LC = dep('LinkCalc', './linkcalc.js');
  // Rain and cloud: only where weather can matter (Prop.weatherMatters), or when a value has been entered (it still counts in the margins).
  const weatherShown = S => Prop.weatherMatters(S.freq) || ['rain', 'cloud'].some(k => (S.wx || {})[k] > 0);
  // The same for the other band-dependent inputs. Every cut-off here is ours (a judgement, not a standard) and is listed on data.html.
  //  Faraday: one-way rotation for a typical slant TEC and field is at least FARADAY_MIN_DEG (it falls as 1/f squared).
  //  Ground: the ground gain, for medium dry ground and horizontal polarisation at the band's beam, reaches groundMinDb at some common height and elevation
  //  (checked: wherever the ground noise would pass 2 K the gain already passes this, so noise is not tested separately).
  //  Pointing: a 1 degree error on the band's beam costs POINT_MIN_DB.
  const SHOW = { faradayTecu: 30, faradayBPar: 4e-5, faradayMinDeg: 15, groundMinDb: 0.5, groundHeightsM: [3, 6], groundEls: [5, 10, 20, 40], pointRefDeg: 1, pointMinDb: 0.1 };
  // Stryker disable next-line EqualityOperator: a rotation exactly equal to the cut-off cannot come out of this continuous formula
  const faradayShown = S => !!S.faraday || Faraday.rotationRad(S.freq, SHOW.faradayTecu, SHOW.faradayBPar) * 180 / Math.PI >= SHOW.faradayMinDeg;
  function groundMatters(f, beam) {
    return SHOW.groundEls.some(el => {
      return SHOW.groundHeightsM.some(hM => {
        const g = Prop.groundGain({ f, el, hM, ground: 'medium', beam, roughM: 0 });
        // Stryker disable next-line EqualityOperator: a gain exactly equal to the cut-off cannot come out of this continuous model
        return !!g && Math.abs(g.db) >= SHOW.groundMinDb;
      });
    });
  }
  const groundShown = (S, a) => !!S.ground || !!(a && a.hM > 0) || groundMatters(S.freq, LC.bandBeam(S, S.freq, a));
  // Stryker disable next-line EqualityOperator: a loss exactly equal to the cut-off cannot come out of this formula
  const pointingShown = (S, a) => !!(a && a.pointErr > 0) || Prop.pointingLossDb(SHOW.pointRefDeg, LC.bandBeam(S, S.freq, a)) >= SHOW.pointMinDb;


  const api = { SHOW, weatherShown, faradayShown, groundShown, pointingShown };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ShowRules = api;
})(globalThis);   // globalThis is window in a browser
