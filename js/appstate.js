/* The planner's saved settings and the small decisions around them (defaults, time formatting, sites, DX station list, input cleaning), with no page in it.
 * js/app.js reads and writes the page and localStorage; everything it decides about plain values is here. */
(function (root) {
  'use strict';
  const dep = (name, file) => root[name] || require(file);
  // Stryker disable next-line StringLiteral: the global name is only looked up in the browser; in Node the require path decides
  const M = dep('Model', './model.js');
  const DAY = 86400000, MAX_AHEAD = 3650;   // the timeline can start up to ten years from today
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const LINK = { mode: 'jt65a', partner: 'base', bw: 50, snr: 3, pGain: 30, pPw: 500 };
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const pad = n => String(n).padStart(2, '0');

  const defaults = () => ({
    lat: 52.0, lon: -1.0, freq: 144, minEl: 0, margin: 1, sunKeep: 15, days: 14, tz: 'utc',
    horizon: M.makeHorizon(5, 0), stations: [], dxSel: -1, dxMinEl: 0, brush: 10,
    sites: [], activeSite: null, beam: 0, faraday: false, ants: {}, link: Object.assign({}, LINK),
    startDate: '', maxLoss: 3, season: 'auto', lossTable: {}, tagModel: null,
  });
  // The settings as saved (or null): defaults filled in. JT65A is the default comparison, so settings saved before that default (CW, never chosen by hand) move to it.
  function fromSaved(raw) {
    const S = Object.assign(defaults(), raw || {});
    if (S.link && S.link.mode === 'cw' && !S.link.chosen) S.link.mode = 'jt65a';
    return S;
  }
  // The link settings with every field present.
  const linkOf = S => Object.assign({}, LINK, S.link);
  // The mode the link card compares with: the custom bandwidth and SNR, or the chosen entry of modes (Link.MODES).
  const modeOf = (lk, modes) => (lk.mode === 'custom' ? { name: 'Custom', bw: lk.bw, snr: lk.snr } : modes.find(m => m.id === lk.mode));
  // Keep the active site's stored copy in step with the working profile.
  function syncSite(S) {
    // Stryker disable next-line ArrayDeclaration: with no sites list the fallback array is searched for an id and finds none, whatever it holds
    const site = S.activeSite && (S.sites || []).find(s => s.id === S.activeSite);
    if (site) { site.lat = S.lat; site.lon = S.lon; site.horizon = M.cloneHorizon(S.horizon); }
  }
  // What the model needs to know about an observer at lat, lon behind a horizon.
  const meFor = (S, lat, lon, horizon) => ({
    lat, lon, horizon, margin: S.margin, minEl: S.minEl, maxLoss: S.maxLoss, beam: S.beam || 0, season: S.season, lossTable: S.lossTable, altKm: (S.altM || 0) / 1000,
  });

  // What each settings field on the planner page shows: [element id, value]. Empty optional fields stay empty.
  function fieldValues(S) {
    const wx = S.wx || {};
    return [['loc', M.latLonToLoc(S.lat, S.lon)], ['lat', +S.lat.toFixed(4)], ['lon', +S.lon.toFixed(4)], ['band', S.freq], ['minEl', S.minEl], ['margin', S.margin], ['sunKeep', S.sunKeep],
      ['beam', S.beam || 0], ['altM', S.altM || ''], ['ground', S.ground || ''], ['roughM', S.roughM || ''], ['wxRain', wx.rain || ''], ['wxCloud', wx.cloud || ''], ['wxRainH', wx.rainH || ''],
      ['maxLoss', S.maxLoss], ['season', S.season], ['days', S.days], ['tz', S.tz], ['dxMinEl', S.dxMinEl]];
  }
  // Switching band: that band's saved beamwidth, and the Sun keep-out goes back to its default for the band (keepOut = Link.sunKeepDefault).
  function setBand(S, freq, keepOut) {
    S.freq = freq; S.beam = (S.ants[freq] && S.ants[freq].beam) || 0; S.sunKeepUser = false; S.sunKeep = keepOut(freq, S.beam);
  }

  // This band's antenna settings (created empty the first time).
  const antFor = S => { S.ants = S.ants || {}; return S.ants[S.freq] || (S.ants[S.freq] = {}); };
  // A new beamwidth: stored for this band, and the Sun keep-out follows it unless you set the keep-out yourself.
  function setBeam(S, beam, keepOut) { S.beam = beam; antFor(S).beam = beam; if (!S.sunKeepUser) S.sunKeep = keepOut(S.freq, beam); }
  // A dish diameter D with the beamwidth and gain it implies (d = PageView.dishSettings).
  function setDish(S, D, d) { const a = antFor(S); S.beam = d.beam; a.beam = d.beam; a.dish = D; a.gain = d.gain; }

  // Times shown in UTC or the browser's local time (tz = 'utc' | 'local').
  const time = {
    offset: tz => (tz === 'local' ? -new Date().getTimezoneOffset() * 60000 : 0),
    dayStart: (t, tz) => Math.floor((t + time.offset(tz)) / DAY) * DAY - time.offset(tz),
    hhmm(t, tz) { const d = new Date(t + time.offset(tz)); return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()); },
    date(t, tz) { const d = new Date(t + time.offset(tz)); return DOW[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + MON[d.getUTCMonth()]; },
    // A day with its year, for the start-date button: 'Sat 20 Mar 2027'.
    dateYear: (t, tz) => time.date(t, tz) + ' ' + new Date(t + time.offset(tz)).getUTCFullYear(),
    label: tz => (tz === 'utc' ? 'UTC' : 'local'),
    // A day as 'YYYY-MM-DD' (what a date input shows), in the chosen zone.
    isoDate(t, tz) { const d = new Date(t + time.offset(tz)); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); },
    // The start of a typed 'YYYY-MM-DD' day in the chosen zone, or undefined when it is not a real date.
    parseDay(str, tz) {
      // the round trip below rejects anything with extra text around the date, so the pattern needs no anchors
      const m = /(\d{4})-(\d{2})-(\d{2})/.exec(String(str)); if (!m) return undefined;
      const t = Date.UTC(+m[1], +m[2] - 1, +m[3]) - time.offset(tz);
      return time.isoDate(t, tz) === str ? t : undefined;
    },
    // Where the timeline starts: the day you picked (S.startDate), but never before today and never more than MAX_AHEAD days away; otherwise today.
    startFor(S, now) {
      const today = time.dayStart(now, S.tz), t = time.parseDay(S.startDate, S.tz);
      return t === undefined ? today : clamp(t, today, today + MAX_AHEAD * DAY);
    },
  };

  // The DX station list: the selected one (or null), delete one keeping the selection on the same station, select or deselect one, add one.
  const stations = {
    selected: S => S.stations[S.dxSel] || null,
    remove(S, i) {
      S.stations.splice(i, 1);
      // Stryker disable next-line EqualityOperator: the equal case was handled by the branch before, so > and >= act the same here
      if (S.dxSel === i) S.dxSel = -1; else if (S.dxSel > i) S.dxSel--;
    },
    toggle(S, i) { S.dxSel = S.dxSel === i ? -1 : i; },
    // A click in the list: on a delete button (del = its index), else on a row (row = its index). Returns whether anything changed.
    click(S, del, row) {
      if (typeof del === 'number') stations.remove(S, del); else if (typeof row === 'number') stations.toggle(S, row); else return false;
      return true;
    },
    add(S, name, p, src) { S.stations.push({ name: name.toUpperCase(), lat: p.lat, lon: p.lon, src }); S.dxSel = S.stations.length - 1; },
  };

  // Sites: save the working profile under a name, switch to one (or back to the working profile), delete one.
  const sites = {
    add(S, name, id) {
      S.sites.push({ id, name: name.slice(0, 60), lat: S.lat, lon: S.lon, horizon: M.cloneHorizon(S.horizon) });
      S.activeSite = id;
    },
    use(S, id) {
      if (!id) { S.activeSite = null; return true; }
      const s = S.sites.find(x => x.id === id); if (!s) return false;
      S.activeSite = id; S.lat = s.lat; S.lon = s.lon; S.horizon = M.cloneHorizon(s.horizon);
      return true;
    },
    remove(S, id) {
      S.sites = S.sites.filter(x => x.id !== id);
      if (S.activeSite === id) S.activeSite = null;
    },
  };

  // Cleaning what was typed. Each returns the value to store, or undefined to ignore the input.
  const clean = {
    num: v => (isNaN(v) ? undefined : v),
    altitude: v => (isNaN(v) ? 0 : clamp(v, -400, 6000)),
    roughness: v => (isNaN(v) ? 0 : Math.max(0, v)),
    latitude: v => (Math.abs(v) <= 90 ? v : undefined),
    longitude: v => (Math.abs(v) <= 180 ? v : undefined),
    // A weather or antenna field: a number, or undefined to clear it.
    field: (v, nonNegative) => (isNaN(v) || (nonNegative && v < 0) ? undefined : v),
  };
  // The text for why the ionosphere maps could not be loaded (r = the backend's answer).
  const ionMsg = r => 'Could not get ionosphere data' + (r.json && r.json.error ? ': ' + r.json.error : r.status === 401 ? ': sign in to the backend first' : '') + '.';

  const api = { DAY, MAX_AHEAD, clamp, defaults, fromSaved, linkOf, modeOf, syncSite, meFor, fieldValues, setBand, antFor, setBeam, setDish, time, stations, sites, clean, ionMsg };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.AppState = api;
})(globalThis);   // globalThis is window in a browser
