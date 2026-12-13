/* WsjtModes: detection thresholds: CW, JT65A and the WSJT-X modes (Tables 7-9 of the WSJT-X 2.7.0 user guide), and the per-band Q65 advice. */
(function (root) {
  'use strict';
  // Detection thresholds. CW: Handbook "SNR = 3 dB and B = 50 Hz ... a good human operator copying a marginal CW signal".
  // JT65A: Handbook says digital contacts can be made "some 10 dB below those required for CW" and gives the JT65A detection bandwidth as 2.7 Hz.
  // The SNR in 2.7 Hz below is OUR derivation from those two statements (same signal-to-noise-density minus 10 dB).
  // txS: how long one decode integrates, used for the fading allowance (CW: 1 s, ours, roughly what a listener integrates).
  const CW = { id: 'cw', name: 'CW (marginal copy)', bw: 50, snr: 3, txS: 1 };
  const JT65A = { id: 'jt65a', name: 'JT65A (Handbook)', bw: 2.7, snr: CW.snr + 10 * Math.log10(CW.bw) - 10 - 10 * Math.log10(2.7), txS: 46.8 };
  /* WSJT-X 2.7.0 User Guide (https://wsjt.sourceforge.io/wsjtx-doc/wsjtx-main-2.7.0.html): Table 7 gives each slow mode's S/N threshold in a
   * 2500 Hz reference bandwidth "above which the probability of decoding is 50% or higher" and its Tx duration; Table 8 gives JT4 and JT65
   * submode thresholds "when spreading is comparable to tone spacing"; section 18.2.7 and Table 9 give the Q65 tone spacings (submodes A-E
   * are 1, 2, 4, 8 and 16 times the symbol rate). OURS: the receiver window for echo spreading is one tone spacing, and the same Table 7
   * threshold is used for every Q65 submode of a period (the guide lists only submode A). Averaging, deep search and AP decoding, which the
   * guide says reach "several dB below" these thresholds, are not modelled. */
  const WSJT = (id, name, thr2500, spacing, txS) => ({ id, name, bw: +spacing.toFixed(3), snr: thr2500 + 10 * Math.log10(2500 / spacing), thr2500, txS, wsjt: true });
  const Q65 = [];
  for (const [per, thr, rate, txS, letters] of [[30, -24.8, 3.333, 25.5, 'ABCD'], [60, -27.6, 1.667, 51.0, 'ABCDE'], [120, -30.8, 0.75, 113.3, 'ABCDE']])
    [...letters].forEach((L, i) => Q65.push(WSJT('q65-' + per + L.toLowerCase(), 'Q65-' + per + L, thr, rate * 2 ** i, txS)));
  const JT_MORE = [WSJT('jt65b', 'JT65B', -25, 5.383, 46.8), WSJT('jt65c', 'JT65C', -25, 10.767, 46.8), WSJT('jt4f', 'JT4F', -18, 157.5, 47.1), WSJT('jt4g', 'JT4G', -17, 315.0, 47.1)];
  const MODES = [CW, JT65A].concat(JT_MORE, Q65, [{ id: 'custom', name: 'Custom', bw: 50, snr: 3, txS: 1 }]);
  // WSJT-X guide, "Tips for EME": "Q65-60A on 50 and 144 MHz, Q65-60B on 432 MHz, Q65-60C on 1296 MHz and 2.3 GHz, Q65-60D on 3.4 and
  // 5.7 GHz, Q65-60D or E on 10 GHz, and Q65-60E on 24 GHz and higher bands". 70, 222 and 902 MHz are not named there.
  const Q65_ADVICE = { 50: 'q65-60a', 144: 'q65-60a', 432: 'q65-60b', 1296: 'q65-60c', 2304: 'q65-60c', 2320: 'q65-60c', 3400: 'q65-60d',
    5760: 'q65-60d', 10368: 'q65-60d', 24048: 'q65-60e', 47088: 'q65-60e', 77184: 'q65-60e' };

  const api = { CW, JT65A, MODES, Q65_ADVICE };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.WsjtModes = api;
})(globalThis);   // globalThis is window in a browser
