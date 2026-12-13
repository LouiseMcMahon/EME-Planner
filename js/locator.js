/* Locator: Maidenhead locators and "lat, lon" text. */
(function (root) {
  'use strict';
  /* ---------- Maidenhead locators ---------- */
  function locToLatLon(s) {
    s = String(s).trim();
    if (!/^[A-Ra-r]{2}\d\d([A-Xa-x]{2}(\d\d)?)?$/.test(s)) return null;
    s = s.toUpperCase();
    let lon = -180 + (s.charCodeAt(0) - 65) * 20 + Number(s[2]) * 2;
    let lat = -90 + (s.charCodeAt(1) - 65) * 10 + Number(s[3]);
    let w = 2, h = 1;
    if (s.length >= 6) {
      lon += (s.charCodeAt(4) - 65) * (2 / 24); lat += (s.charCodeAt(5) - 65) * (1 / 24);
      w = 2 / 24; h = 1 / 24;
    }
    if (s.length >= 8) {
      lon += Number(s[6]) * (2 / 240); lat += Number(s[7]) * (1 / 240);
      w = 2 / 240; h = 1 / 240;
    }
    return { lat: lat + h / 2, lon: lon + w / 2 };
  }
  function latLonToLoc(lat, lon) {
    lon = lon + 180; lat = lat + 90;
    const f1 = Math.floor(lon / 20), f2 = Math.floor(lat / 10);
    const s1 = Math.floor((lon % 20) / 2), s2 = Math.floor(lat % 10);
    const u1 = Math.floor(((lon % 2) / 2) * 24), u2 = Math.floor(((lat % 1)) * 24);
    return String.fromCharCode(65 + f1, 65 + f2) + s1 + s2 + String.fromCharCode(97 + u1, 97 + u2);
  }
  // "IO91wm" or "51.5, -0.12" -> {lat, lon}
  function parseLocation(str) {
    const s = String(str).trim();
    const loc = locToLatLon(s);
    if (loc) return loc;
    const m = s.match(/^(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)$/);
    if (m) {
      const lat = +m[1], lon = +m[2];
      if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return { lat, lon };
    }
    return null;
  }

  const api = { locToLatLon, latLonToLoc, parseLocation };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Locator = api;
})(globalThis);   // globalThis is window in a browser
