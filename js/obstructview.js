/* Wording, numbers and painting rules behind the obstruction page (obstructions.html). No page access: the page script (js/obstructions.js)
 * reads inputs and canvases, calls these, and draws or stores what comes back. */
(function (root) {
  'use strict';
  const TYCOL = ['#7a5b4f', '#6fae4a', '#1f7a4a'], TYNAME = ['Building / solid', 'Deciduous foliage', 'Evergreen foliage'];
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const typeOf = (h, i) => (h.ty && h.ty[i]) || 0;   // obstruction type of bin i: 0 solid, 1 deciduous foliage, 2 evergreen foliage (untagged counts as solid)

  // The sentence above the chart: who is being edited.
  const whoHtml = (site, loc) => (site ? 'Editing the obstructions of site <b>' + esc(site.name) + '</b> (' + esc(loc) + '). <a href="sites.html">Switch or manage sites</a>'
    : 'Editing your <b>working profile</b> (not saved as a site). <a href="sites.html">Manage sites</a>');
  // The type keys you click to choose what painting sets: "Height only" plus one per type, each with its colour. `sel` is the chosen one
  // ('keep', '0', '1' or '2'). With the solid base being painted they are greyed out, since a base is always solid, and say why when hovered.
  const BASE_WHY = 'A solid base is always solid (a wall, building or hill), so there is no type to choose.';
  function keysHtml(sel, baseMode) {
    const shown = baseMode ? '0' : String(sel);
    const key = (v, swatch, name, tip) => '<button type="button" class="tykey' + (shown === v ? ' on' : '') + '" data-type="' + v + '" aria-pressed="' + (shown === v) + '"' +
      (baseMode ? ' disabled title="' + BASE_WHY + '"' : ' title="' + tip + '"') + '>' + swatch + name + '</button>';
    const sw = i => '<i style="background:' + TYCOL[i] + '"></i>';
    return key('keep', '', 'Height only', 'Painting changes only the height and leaves each direction\'s type as it is.') +
      TYNAME.map((n, i) => key(String(i), sw(i), n, 'Painting also marks the obstruction as ' + n.toLowerCase() + '.')).join('');
  }
  // What the pointer is over on the chart: the direction, the obstruction's top and, if there is one, the solid base under it.
  const readoutText = (az, el, base) => 'az ' + az.toFixed(0) + '°  ·  obstruction there ' + el + '°' + (base > 0 ? ' (solid up to ' + base + '°)' : '');
  const legendHtml = () => TYNAME.map((n, i) => '<span><i style="background:' + TYCOL[i] + '"></i>' + n + '</span>').join('');

  // How much of the horizon is solid, deciduous or evergreen, and how much has its own foliage depth.
  function typeSummary(h) {
    const ownDepth = h.dp ? h.dp.filter((d, i) => d > 0 && h.el[i] > 0).length : 0, cnt = [0, 0, 0];
    h.el.forEach((e, i) => { if (e > 0) cnt[typeOf(h, i)]++; });
    const deg = c => Math.round(c * h.bin) + '°';
    return 'Obstructed directions: ' + deg(cnt[0]) + ' solid, ' + deg(cnt[1]) + ' deciduous foliage, ' + deg(cnt[2]) + ' evergreen foliage. Anything not tagged counts as solid.' +
      (ownDepth ? ' ' + Math.round(ownDepth * h.bin) + '° have their own foliage depth; the rest use the default.' : '') + baseSummary(h);
  }

  // How many directions have a solid base under the obstruction (a wall or building with foliage above it): a sentence, or nothing.
  function baseSummary(h) {
    const n = h.sb ? h.sb.filter(b => b > 0).length : 0;
    return n ? ' ' + Math.round(n * h.bin) + '° have a solid base under the obstruction (solid up to the dashed line, the type above it).' : '';
  }

  // Bins whose type was guessed by the suggester (not typed by you): { i, q } with q the confidence in percent.
  function guesses(h) {
    const out = [];
    if (h.tq) h.el.forEach((e, i) => { if (e > 0 && h.tq[i] >= 0 && h.tq[i] <= 100) out.push({ i, q: h.tq[i] }); });
    return out;
  }
  function reviewText(guess, bin) {
    const low = guess.filter(x => x.q < 60).length;
    return guess.length + ' of the obstructed directions (' + Math.round(guess.length * bin) + '°) were typed by the suggester, not by you; ' + low +
      ' of them it was unsure about, and unsure ones are saved as solid. Pale ticks along the chart bottom are confident guesses, amber are unsure, green are yours. Least sure first:';
  }
  // Buttons for the eight least sure guesses.
  function reviewListHtml(guess, h) {
    return guess.slice().sort((a, b) => a.q - b.q).slice(0, 8).map(x => '<button class="chip" data-i="' + x.i + '">' + Math.round(x.i * h.bin) + '–' +
      Math.round((x.i + 1) * h.bin) + '° · ' + TYNAME[typeOf(h, x.i)].split(' ')[0] + ' · ' + x.q + '%</button>').join('');
  }
  // Colour of the confidence tick for a bin: yours (confirmed), unsure guess, or confident guess.
  const tickColor = q => (q > 100 ? '#58d68d' : q < 60 ? '#ffb020' : '#cbd5e1');

  // Foliage loss settings shown in the form: the table in use, which depth option is selected, and the options.
  function lossForm(S, defaults, depths) {
    const tb = Object.assign({}, defaults, S.lossTable || {}), dp = depths.find(d => d.m === +tb.depth);
    return { tb, sel: dp ? dp.m : 'custom', options: depths.map(d => '<option value="' + d.m + '">' + d.label + '</option>').join('') + '<option value="custom">Custom depth…</option>' };
  }
  const depthOptions = depths => '<option value="0">Default depth (setting below)</option>' + depths.map(d => '<option value="' + d.m + '">' + d.label + '</option>').join('');
  // The foliage losses at the planner's frequency; lossDb(depth, MHz, season, table) is the model's.
  function lossNowText(S, lossDb) {
    const f = S.freq || 144;
    return 'At ' + f + ' MHz: bare ' + lossDb(1, f, 'bare', S.lossTable).toFixed(1) + ' dB, in leaf ' + lossDb(1, f, 'leaf', S.lossTable).toFixed(1) + ' dB, evergreen ' +
      lossDb(2, f, 'leaf', S.lossTable).toFixed(1) + ' dB. Current budget: ' + (S.maxLoss == null ? 3 : S.maxLoss) + ' dB (set on the planner).';
  }
  // The foliage settings typed into the four boxes (strings), as a table; anything not a positive number becomes 0.
  const lossTableFrom = v => ({ depth: Math.max(0, +v.depth || 0), decid_bare: Math.max(0, +v.bare || 0), decid_leaf: Math.max(0, +v.leaf || 0), evergreen: Math.max(0, +v.ever || 0) });

  // Elevations of the painting brush: how many bins either side of the centre bin the brush covers.
  const brushHalf = (brushDeg, bin) => Math.max(0, Math.round(brushDeg / bin / 2 - 0.0001));
  // Paint one bin. o = { el, type ('keep' or '0'/'1'/'2'), depth, layer ('base' paints the solid base under the obstruction; anything else the obstruction) }: elevation under 1 degree clears the bin.
  function paintBase(work, j, o) {
    work.sb[j] = o.el < 1 ? 0 : o.el;
    work.el[j] = Math.max(work.el[j], work.sb[j]);
  }
  function paintTop(work, j, o) {
    work.el[j] = o.el < 1 ? 0 : o.el;
    if (o.type !== 'keep') work.ty[j] = o.el < 1 ? 0 : +o.type;
    if (work.sb) work.sb[j] = Math.min(work.sb[j], work.el[j]);   // the base never rises above the top of the obstruction
    paintDepth(work, j, o);
  }
  // Foliage depth of a painted bin: cleared with the bin, set when foliage is painted, otherwise left alone.
  function paintDepth(work, j, o) {
    if (o.el < 1) { if (work.dp) work.dp[j] = 0; }
    else if (o.type === '1' || o.type === '2') { if (!work.dp) work.dp = new Array(work.el.length).fill(0); work.dp[j] = o.depth; }
  }
  const paintCell = (work, j, o) => (o.layer === 'base' ? paintBase : paintTop)(work, j, o);
  // Paint from bin `from` (or just `c` when null) to bin `c`, the brush covering `half` bins either side; returns c.
  function paintRun(work, c, from, half, o) {
    // Stryker disable next-line EqualityOperator: with one bin (c equal to f) either direction visits just that bin
    const n = work.el.length, f = from === null ? c : from, step = c >= f ? 1 : -1;
    if (o.type !== 'keep' && !work.ty) work.ty = new Array(n).fill(0);
    if (o.layer === 'base' && !work.sb) work.sb = new Array(n).fill(0);
    // Stryker disable next-line ArithmeticOperator: the brush covers bins symmetrically either side, so k - off paints the same set of bins
    for (let k = f; k !== c + step; k += step) for (let off = -half; off <= half; off++) paintCell(work, ((k + off) % n + n) % n, o);
    return c;
  }

  const api = { TYCOL, TYNAME, whoHtml, legendHtml, keysHtml, BASE_WHY, typeSummary, readoutText, guesses, reviewText, reviewListHtml, tickColor, lossForm, depthOptions, lossNowText, lossTableFrom,
    brushHalf, paintCell, paintRun };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ObstructView = api;
})(globalThis);   // globalThis is window in a browser
