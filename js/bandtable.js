/* The "all bands" antenna & radio table (bands.html): which rows and columns it has, the wording, and what an edit does to the saved settings.
 * No page in it: js/bands.js reads the inputs, calls this, and writes the page and localStorage. */
(function (root) {
  'use strict';
  const BANDS = [[50, '6 m'], [70, '4 m'], [144, '2 m'], [222, '1.25 m'], [432, '70 cm'], [902, '33 cm'], [1296, '23 cm'], [2304, '13 cm'], [2320, '13 cm'],
    [3400, '9 cm'], [5760, '6 cm'], [10368, '3 cm'], [24048, '1.2 cm'], [47088, '6 mm'], [77184, '4 mm']];
  // Number columns: saved key, heading, step, and whether a negative value is refused. Beamwidth and dish size come first, as in My station.
  const COLS = [
    { key: 'beam', head: 'Beamwidth °', step: 'any', ph: '0' }, { key: 'dish', head: 'Dish (m)', step: '0.1', ph: '' },
    { key: 'gain', head: 'Gain (dBi)', step: '0.1', ph: '', signed: true }, { key: 'pw', head: 'Power (W)', step: '1', ph: '' },
    { key: 'txLoss', head: 'Tx feed loss (dB)', step: '0.1', ph: '0' }, { key: 'rxLoss', head: 'Rx feed loss (dB)', step: '0.1', ph: '0' },
    { key: 'nf', head: 'Rx noise fig. (dB)', step: '0.05', ph: '0.5' }, { key: 'hM', head: 'Height above ground (m)', step: '0.1', ph: '' },
    { key: 'pointErr', head: 'Pointing error °', step: '0.1', ph: '0' },
  ];
  const POLS = [['h', 'Linear, horizontal'], ['v', 'Linear, vertical'], ['adj', 'Linear, adaptive'], ['c', 'Circular']];
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const label = ([f, n]) => n + ' (' + f + ' MHz)';

  function cell(freq, c, a) {
    const v = a[c.key];
    return '<td><input type="number" data-f="' + freq + '" data-k="' + c.key + '" step="' + c.step + '"' + (c.signed ? '' : ' min="0"') + ' placeholder="' + c.ph + '" value="' + (v === undefined ? '' : esc(v)) + '" aria-label="' + esc(c.head + ', ' + label([freq, ''])) + '"></td>';
  }
  function polCell(freq, a) {
    return '<td><select data-f="' + freq + '" data-k="pol" aria-label="Polarisation, ' + freq + ' MHz"><option value="">—</option>'
      + POLS.map(([k, t]) => '<option value="' + k + '"' + (a.pol === k ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></td>';
  }
  // The whole table (HTML text) for the saved settings S. The band the planner is on is marked.
  function tableHtml(S) {
    const ants = S.ants || {};
    return '<table class="bandtable"><thead><tr><th>Band</th>' + COLS.map(c => '<th>' + c.head + '</th>').join('') + '<th>Polarisation</th></tr></thead><tbody>'
      + BANDS.map(b => {
        const f = b[0], a = ants[f] || {};
        return '<tr data-row="' + f + '"' + (f === S.freq ? ' class="cur"' : '') + '><th scope="row">' + esc(label(b)) + (f === S.freq ? ' <span class="tag">in planner</span>' : '') + '</th>'
          + COLS.map(c => cell(f, c, a)).join('') + polCell(f, a)+ '</tr>';
      }).join('') + '</tbody></table>';
  }
  // A typed value for one cell, as the number to store (or undefined to clear it).
  const parse = (raw, signed) => { const v = parseFloat(raw); return isNaN(v) || (!signed && v < 0) ? undefined : v; };
  const antOf = (S, freq) => { S.ants = S.ants || {}; return S.ants[freq] || (S.ants[freq] = {}); };
  // The planner's own working beamwidth follows the table when the edited band is the band it is on; the Sun keep-out follows unless set by hand.
  function followBeam(S, freq, ctx, beam) {
    if (freq !== S.freq) return;
    S.beam = beam;
    if (!S.sunKeepUser) S.sunKeep = ctx.keepOut(freq, S.beam);
  }
  // One edit: band freq, column key, the typed text. Dish size sets beamwidth and gain as My station does. ctx = { dishSettings, keepOut }.
  function edit(S, freq, key, raw, ctx) {
    const a = antOf(S, freq);
    if (key === 'pol') { if (raw) a.pol = raw; else delete a.pol; return; }
    const v = parse(raw, key === 'gain');
    if (v === undefined) delete a[key]; else a[key] = v;
    if (key === 'dish' && v > 0) { const d = ctx.dishSettings(v, freq); a.beam = d.beam; a.gain = d.gain; }
    if (key === 'dish' || key === 'beam') followBeam(S, freq, ctx, a.beam || 0);
  }
  const api = { BANDS, COLS, POLS, tableHtml, edit, parse };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.BandTable = api;
})(globalThis);
