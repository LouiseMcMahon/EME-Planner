/* Fills the numbers on data.html straight from the model (js/datatables.js builds them), so the page cannot disagree with what the planner uses. */
(function () {
  'use strict';
  const w = window, built = w.DataTables.build({ Model: w.Model, Tagger: w.Tagger, Link: w.Link, SkyFeatures: w.SkyFeatures, Astro: w.Astro, Atmos: w.Atmos, Echo: w.Echo,
    QsoMap: w.QsoMap, RainProp: w.RainProp, SkedLoss: w.SkedLoss });
  const put = (values, prop) => { for (const [id, v] of Object.entries(values)) { const el = document.getElementById(id); if (el) el[prop] = v; } };
  put(built.text, 'textContent'); put(built.html, 'innerHTML');
  // the shared sked page's own choices (section 11)
  put({ vSkedStep: w.SkedShare.STEP_MIN, vSkedMin: w.SkedShare.MIN_WINDOW_MIN, vSkedMax: w.SkedShare.MAX_WINDOWS }, 'textContent');
})();
