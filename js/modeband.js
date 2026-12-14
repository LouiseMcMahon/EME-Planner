/* ModeBand: which link-budget modes are offered on a band. Pure logic; the page only draws the list it returns.
 * OUR ASSUMPTION (not a published rule, see data.html): CW and Custom everywhere; JT65A up to 144 MHz, JT65B 144-432 MHz, JT65C 432-10368 MHz;
 * JT4F from 5760 MHz and JT4G from 10368 MHz; Q65 submodes within one step (A..E) of the WSJT-X guide's advised submode for the nearest advised band,
 * in every period. The advice itself is WsjtModes.Q65_ADVICE (published). */
(function (root) {
  'use strict';
  // [first, last] MHz inclusive, per mode id
  const RANGE = { jt65a: [0, 144], jt65b: [144, 432], jt65c: [432, 10368], jt4f: [5760, Infinity], jt4g: [10368, Infinity] };
  const ALWAYS = ['cw', 'custom'];
  const letterIndex = id => id.charCodeAt(id.length - 1);   // the submode letter; only differences between letters are used

  // The advised Q65 submode id for freq: the entry of advice with the nearest frequency (ratio), the lower one on a tie (integer keys are always visited in ascending order).
  function adviceFor(freq, advice) {
    const dist = f => Math.abs(Math.log(f / freq));
    const best = Object.keys(advice).map(Number).reduce((b, f) => (dist(f) < dist(b) ? f : b));
    return advice[best];
  }

  // The modes (entries of modes, original order) that suit freq (MHz).
  function forBand(modes, advice, freq) {
    const adv = letterIndex(adviceFor(freq, advice));
    return modes.filter(m => {
      if (ALWAYS.includes(m.id)) return true;
      if (RANGE[m.id]) return freq >= RANGE[m.id][0] && freq <= RANGE[m.id][1];
      return Math.abs(letterIndex(m.id) - adv) <= 1;
    });
  }

  // The mode to use on freq: current if the band offers it, else the band's advised mode (when listed), else the first listed.
  function pick(listed, current, advised) {
    if (listed.some(m => m.id === current)) return current;
    return (listed.some(m => m.id === advised) ? advised : listed[0].id);
  }

  // What the page needs for the mode drop-down on freq: the <option> markup and the mode to select (current when the band offers it).
  function view(modes, advice, freq, current) {
    const listed = forBand(modes, advice, freq);
    return { html: listed.map(m => '<option value="' + m.id + '">' + m.name + '</option>').join(''), mode: pick(listed, current, adviceFor(freq, advice)) };
  }

  const api = { forBand, adviceFor, pick, view };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ModeBand = api;
})(globalThis);   // globalThis is window in a browser
