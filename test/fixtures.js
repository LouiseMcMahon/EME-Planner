// Test fixture: the published station for a band as antenna settings ({ ant, beam }), taken from Link.BASE. Used to fill antenna fields in tests;
// the app itself has no "typical station" fill any more (your own figures are the only ones it uses).
const Link = require('../js/link.js');
function baseStation(freq) {
  const nb = Link.nearestBand(freq, Link.BASE), b = Link.BASE[nb];
  return { ant: { gain: b.gain, pw: b.pw, beam: b.hpbw, txLoss: 0, rxLoss: 0, nf: +Link.nfFromTr(Link.NOISE[nb].tr).toFixed(2) }, beam: b.hpbw >= 2 ? Math.round(b.hpbw) : +b.hpbw.toFixed(2) };
}
module.exports = { baseStation };
