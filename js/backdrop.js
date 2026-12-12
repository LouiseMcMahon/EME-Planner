/* Loads a stored panorama picture from the server (it needs the sign-in token, so it cannot be a plain <img src>)
 * and draws it behind an azimuth/elevation chart. Pictures are cached for the life of the page. */
(function (root) {
  'use strict';
  const cache = {};
  // ref = {id, elMin, elMax}. Resolves to {img, elMin, elMax} or null (not signed in, offline, deleted...). Failures are not cached.
  function get(ref) {
    if (!ref || !ref.id || !root.Sync || !root.Sync.ready()) return Promise.resolve(null);
    if (!cache[ref.id]) {
      cache[ref.id] = (async () => {
        const u = await root.Sync.photos.url(ref.id); if (!u) return null;
        const img = new Image();
        await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = u; });
        return { img, elMin: ref.elMin, elMax: ref.elMax };
      })().then(v => { if (!v) delete cache[ref.id]; return v; }, () => { delete cache[ref.id]; return null; });
    }
    return cache[ref.id];
  }
  // Draw into the plot rectangle rect = {x, y, w, h} whose vertical axis is elevation 0..maxEl and horizontal axis azimuth 0..360
  function draw(ctx, bd, rect, maxEl, alpha) {
    const x0 = rect.x, y0 = rect.y, w = rect.w, h = rect.h;
    if (!bd) return;
    const range = bd.elMax - bd.elMin, ih = bd.img.height, top = Math.min(maxEl, bd.elMax), lo = Math.max(0, bd.elMin);
    if (top <= lo) return;
    ctx.save(); ctx.globalAlpha = alpha == null ? 1 : alpha;
    ctx.drawImage(bd.img, 0, (bd.elMax - top) / range * ih, bd.img.width, (top - lo) / range * ih, x0, y0 + h * (1 - top / maxEl), w, h * (top - lo) / maxEl);
    ctx.restore();
  }
  root.Backdrop = { get, draw };
})(typeof window !== 'undefined' ? window : globalThis);
