// Tests for js/linkcalc.js: the link-budget numbers the planner shows, with no page in the way.
// GOLD holds values recorded when the calculations were moved out of app.js; the old and new pages printed identical text for six
// scenarios (the only difference was the 16th digit of an absurd 1e19 kW figure). The formulas themselves are checked against their
// sources in link-test.js, prop-test.js, echo-test.js and faraday-test.js; here we check they are wired together the way the card needs.
// Run: node test/linkcalc-test.js
const LC = require('../js/linkcalc.js'), Link = require('../js/link.js'), M = require('../js/model.js'), F = require('../js/faraday.js');
let fails = 0;
const check = (name, ok, extra) => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' (' + extra + ')' : '')); if (!ok) fails++; };
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const base=()=>({lat:52,lon:-1,freq:432,minEl:0,margin:1,sunKeep:15,days:2,beam:0,dxMinEl:0,ants:{},ground:'medium',roughM:0,wx:{},altM:0,maxLoss:3,season:'auto',lossTable:{},faraday:false,horizon:M.makeHorizon(5,0)});
const t0=Date.UTC(2026,11,12,22,0);
const meFor=S=>(lat,lon,horizon)=>({lat,lon,horizon,margin:S.margin,minEl:S.minEl,maxLoss:S.maxLoss,beam:S.beam||0,season:S.season,lossTable:S.lossTable,altKm:(S.altM||0)/1000});
const sample=(S,f,pick)=>{const sm=M.analyze({start:t0,days:1,stepMin:30,me:meFor(S)(S.lat,S.lon,S.horizon),dx:null,freq:f,sunKeep:15});return pick(sm)};
const realRotation = F.rotation;
// A stand-in for Faraday.rotation (the real one needs NOAA maps): +30 deg at your end, -20 deg at the DX station, scaled by 1/f^2 like the real thing.
const stub = () => { F.rotation = (io, pos, ms, f) => (pos.el < 5 ? null : { deg: (pos.lat > 0 ? 30 : -20) * (144 / f) ** 2, slantTecu: 1, vTecu: 1, pierceLat: 1, bparUT: 1, real: true }); };
const dxs={name:'ZS6X',lat:-26,lon:28};
const sc=[];
function add(name,S,f,a,o){S.freq=f;S.ants[f]=a;const cur=sample(S,f,o.pickFn||(sm=>sm.find(s=>s.el>10)));sc.push({name,S,f,a,lk:o.lk,modeId:o.modeId,dx:o.dx,iono:o.iono,cur})}
const lk0={mode:'jt65a',partner:'base',bw:50,snr:3,pGain:30,pPw:500};
let S=base();add('plain 432',S,432,{gain:25,pw:250,hM:5},{lk:lk0,modeId:'jt65a',dx:null,iono:false});
S=base();S.wx={rain:20,cloud:0.5};S.ground='wet';add('1296 rain cloud pointing, DX, custom partner, Q65',S,1296,{gain:30,pw:200,hM:3,pointErr:0.5,pol:'h',beam:5,nf:0.6,rxLoss:0.5,txLoss:1},{lk:{...lk0,partner:'custom',pGain:28,pPw:300},modeId:'q65-60b',dx:dxs,iono:false});
S=base();S.faraday=true;add('432 linear with Faraday at both ends',S,432,{gain:25,pw:250,hM:0,pol:'v',nf:1},{lk:lk0,modeId:'jt65a',dx:dxs,iono:true});
S=base();S.horizon=M.makeHorizon(5,12);add('blocked ground',S,144,{gain:21,pw:500,hM:6},{lk:lk0,modeId:'cw',dx:null,iono:false});
S=base();S.ground='';add('circular, no ground',S,1296,{gain:30,pw:200,pol:'c'},{lk:lk0,modeId:'jt65a',dx:dxs,iono:false});
S=base();S.beam=3;S.altM=500;S.wx={rain:5,rainH:2};add('10 GHz low Moon',S,10368,{gain:40,pw:50,hM:2},{lk:lk0,modeId:'jt65a',dx:null,iono:false,pickFn:sm=>sm.find(s=>s.el>2&&s.el<8)||sm.find(s=>s.el>2)});

const flat = o => { const r = {}; const w = (k, v) => { if (typeof v === 'number') r[k] = +v.toFixed(3); else if (typeof v === 'boolean' || typeof v === 'string') r[k] = v; else if (v && typeof v === 'object') for (const [kk, vv] of Object.entries(v)) w(k + '.' + kk, vv); }; for (const [k, v] of Object.entries(o)) w(k, v); return r; };
const GOLD = [{"name":"plain 432","b":{"ex.pol":"h","ex.beam":10.5,"ex.ground.db":-0.203,"ex.ground.gammaAbs":0.898,"ex.ground.rho":1,"ex.ground.D":0.032,"ex.ground.lobeDeg":1.988,"ex.ground.reflKm":0.024,"ex.groundBlocked":false,"ex.gDb":-0.203,"ex.groundK":0.257,"ex.rainDb":0,"ex.cloudDb":0,"ex.wxDb":0,"ex.wxK":0,"ex.point":0,"ex.extraK":0.257,"geo.dxEl":30,"aMe":0,"aDx":0,"me.sky":23.015,"me.atm":0,"me.moon":0,"me.side":33,"me.extra":0.257,"me.ta":56.272,"me.tr":0,"me.l":1,"me.ts":56.272,"L":262.518,"pg":25,"pp":250,"pTs":85,"bw":2.7,"ec.myBeam":10.5,"ec.pBeam":10.5,"ec.f0E":4.504,"ec.moonR":0.246,"ec.dxKnown":false,"ec.beamE":0.001,"ec.spreadE":0.557,"ec.w50E":0.186,"ec.beamP":0.001,"ec.spreadP":0.557,"pol.linFixed":true,"pol.delta":0,"pol.mm.toPartner":0,"pol.mm.fromPartner":0,"pol.mm.echo":0,"pol.plE":0,"pol.plOut":0,"pol.plIn":0,"mine":-0.203,"echo":17.282,"echoM":11.606,"iHear":17.486,"theyHear":15.694,"mIn":11.809,"mOut":10.018,"ok":true,"need":37.17,"needW":16.481,"fadeN":79.467,"fade":0.659},"rows":[{"f":432,"gain":25,"pw":250,"ts":56.272,"margin":11.606}]},{"name":"1296 rain cloud pointing, DX, custom partner, Q65","b":{"ex.pol":"h","ex.beam":5,"ex.ground.db":-0.037,"ex.ground.gammaAbs":0.928,"ex.ground.rho":1,"ex.ground.D":0.032,"ex.ground.lobeDeg":1.105,"ex.ground.reflKm":0.015,"ex.groundBlocked":false,"ex.gDb":-0.037,"ex.groundK":0,"ex.rainDb":0.01,"ex.cloudDb":0.004,"ex.wxDb":0.014,"ex.wxK":0.865,"ex.point":0.12,"ex.extraK":0.865,"geo.dxTopo.az":46.144,"geo.dxTopo.el":79.484,"geo.dxTopo.range":398062.119,"geo.dxTopo.v.0":258433.612,"geo.dxTopo.v.1":-275148.736,"geo.dxTopo.v.2":-126327.715,"geo.dxEl":79.488,"aMe":0.156,"aDx":0.032,"me.sky":3.896,"me.atm":9.704,"me.moon":2.198,"me.side":30,"me.extra":0.865,"me.ta":46.663,"me.tr":42.965,"me.l":1.122,"me.ts":116.09,"L":272.06,"pg":28,"pp":300,"pTs":70,"bw":3.334,"ec.myBeam":5,"ec.pBeam":6.456,"ec.f0E":13.513,"ec.moonR":0.246,"ec.dxKnown":true,"ec.beamE":0.007,"ec.spreadE":2.557,"ec.w50E":0.237,"ec.beamP":0.005,"ec.spreadP":3.199,"pol.linFixed":true,"pol.delta":-65.36,"pol.mm.toPartner":65.36,"pol.mm.fromPartner":-65.36,"pol.mm.echo":0,"pol.plE":0,"pol.plOut":7.599,"pol.plIn":7.599,"mine":-0.171,"echo":8.957,"echoM":7.807,"iHear":1.773,"theyHear":1.709,"mIn":0.623,"mOut":0.559,"ok":true,"need":52.148,"needW":259.911,"fadeN":328.141,"fade":0.315},"rows":[{"f":1296,"gain":30,"pw":200,"ts":116.069,"margin":7.808}]},{"name":"432 linear with Faraday at both ends","b":{"ex.pol":"v","ex.beam":10.5,"ex.groundBlocked":false,"ex.gDb":0,"ex.groundK":0,"ex.rainDb":0,"ex.cloudDb":0,"ex.wxDb":0,"ex.wxK":0,"ex.point":0,"ex.extraK":0,"geo.dxTopo.az":46.144,"geo.dxTopo.el":79.484,"geo.dxTopo.range":398062.119,"geo.dxTopo.v.0":258433.612,"geo.dxTopo.v.1":-275148.736,"geo.dxTopo.v.2":-126327.715,"geo.dxEl":79.488,"aMe":0,"aDx":0,"me.sky":23.015,"me.atm":0,"me.moon":0,"me.side":33,"me.extra":0,"me.ta":56.015,"me.tr":75.088,"me.l":1,"me.ts":131.103,"L":262.518,"pg":25,"pp":250,"pTs":85,"bw":2.7,"ec.myBeam":10.5,"ec.pBeam":10.5,"ec.f0E":4.504,"ec.moonR":0.246,"ec.dxKnown":true,"ec.beamE":0.001,"ec.spreadE":0.557,"ec.w50E":0.186,"ec.beamP":0.001,"ec.spreadP":0.8,"far.me":3.333,"far.dx":-2.222,"far.meOk":true,"far.dxOk":true,"pol.linFixed":true,"pol.delta":-65.36,"pol.mm.toPartner":66.471,"pol.mm.fromPartner":-64.249,"pol.mm.echo":6.667,"pol.plE":0.059,"pol.plOut":7.976,"pol.plIn":7.241,"mine":0,"echo":13.956,"echoM":8.28,"iHear":6.531,"theyHear":7.678,"mIn":0.855,"mOut":2.002,"ok":true,"need":48.125,"needW":205.335,"fadeN":79.467,"fade":0.659},"rows":[{"f":432,"gain":25,"pw":250,"ts":131.103,"margin":8.28}]},{"name":"blocked ground","b":{"ex.pol":"h","ex.beam":15.4,"ex.groundBlocked":true,"ex.gDb":0,"ex.groundK":0,"ex.rainDb":0,"ex.cloudDb":0,"ex.wxDb":0,"ex.wxK":0,"ex.point":0,"ex.extraK":0,"geo.dxEl":30,"aMe":0,"aDx":0,"me.sky":355.655,"me.atm":0,"me.moon":0,"me.side":100,"me.extra":0,"me.ta":455.655,"me.tr":0,"me.l":1,"me.ts":455.655,"L":252.975,"pg":21,"pp":500,"pTs":310,"bw":50,"ec.myBeam":15.4,"ec.pBeam":15.4,"ec.f0E":1.501,"ec.moonR":0.246,"ec.dxKnown":false,"ec.beamE":0.001,"ec.spreadE":0,"ec.w50E":0.186,"ec.beamP":0.001,"ec.spreadP":0,"pol.linFixed":true,"pol.delta":0,"pol.mm.toPartner":0,"pol.mm.fromPartner":0,"pol.mm.echo":0,"pol.plE":0,"pol.plOut":0,"pol.plIn":0,"mine":0,"echo":1.039,"echoM":-1.961,"iHear":1.039,"theyHear":2.712,"mIn":-1.961,"mOut":-0.288,"ok":false,"need":49.951,"needW":785.347,"fadeN":1.558,"fade":6.903},"rows":[{"f":144,"gain":21,"pw":500,"ts":455.655,"margin":-1.961}]},{"name":"circular, no ground","b":{"ex.pol":"c","ex.beam":5.5,"ex.groundBlocked":false,"ex.gDb":0,"ex.groundK":0,"ex.rainDb":0,"ex.cloudDb":0,"ex.wxDb":0,"ex.wxK":0,"ex.point":0,"ex.extraK":0,"geo.dxTopo.az":46.144,"geo.dxTopo.el":79.484,"geo.dxTopo.range":398062.119,"geo.dxTopo.v.0":258433.612,"geo.dxTopo.v.1":-275148.736,"geo.dxTopo.v.2":-126327.715,"geo.dxEl":79.488,"aMe":0.156,"aDx":0.032,"me.sky":3.896,"me.atm":9.704,"me.moon":0,"me.side":30,"me.extra":0,"me.ta":43.6,"me.tr":0,"me.l":1,"me.ts":43.6,"L":272.06,"pg":29.5,"pp":160,"pTs":70,"bw":2.7,"ec.myBeam":5.5,"ec.pBeam":5.5,"ec.f0E":13.513,"ec.moonR":0.246,"ec.dxKnown":true,"ec.beamE":0.006,"ec.spreadE":3.155,"ec.w50E":0.237,"ec.beamP":0.006,"ec.spreadP":3.858,"pol.linFixed":false,"pol.delta":-65.36,"pol.mm.toPartner":65.36,"pol.mm.fromPartner":-65.36,"pol.mm.echo":0,"pol.plE":0,"pol.plOut":0,"pol.plIn":0,"mine":0,"echo":15.37,"echoM":9.694,"iHear":13.322,"theyHear":12.235,"mIn":7.646,"mOut":6.559,"ok":true,"need":43.895,"needW":27.512,"fadeN":301.263,"fade":0.33},"rows":[{"f":1296,"gain":30,"pw":200,"ts":43.6,"margin":9.694}]},{"name":"10 GHz low Moon","b":{"ex.pol":"c","ex.beam":3,"ex.ground.db":-0.069,"ex.ground.gammaAbs":0.858,"ex.ground.rho":1,"ex.ground.D":0.056,"ex.ground.lobeDeg":0.207,"ex.ground.reflKm":0.053,"ex.groundBlocked":false,"ex.gDb":-0.069,"ex.groundK":3.416,"ex.rainDb":3.659,"ex.cloudDb":0,"ex.wxDb":3.659,"ex.wxK":156.566,"ex.point":0,"ex.extraK":159.982,"geo.dxEl":30,"aMe":1.149,"aDx":0.107,"me.sky":2.735,"me.atm":63.91,"me.moon":0,"me.side":30,"me.extra":159.982,"me.ta":256.627,"me.tr":0,"me.l":1,"me.ts":256.627,"L":290.127,"pg":44.3,"pp":25,"pTs":160,"bw":2.7,"ec.myBeam":3,"ec.pBeam":1,"ec.f0E":84.114,"ec.moonR":0.246,"ec.dxKnown":false,"ec.beamE":0.034,"ec.spreadE":11.978,"ec.w50E":0.467,"ec.beamP":0.166,"ec.spreadP":11.885,"pol.linFixed":false,"pol.delta":0,"pol.mm.toPartner":0,"pol.mm.fromPartner":0,"pol.mm.echo":0,"pol.plE":0,"pol.plOut":0,"pol.plIn":0,"mine":-3.728,"echo":-14.707,"echoM":-20.383,"iHear":-8.688,"theyHear":-3.626,"mIn":-14.364,"mOut":-9.302,"ok":false,"need":72.643,"needW":682.87,"fadeN":3681.349,"fade":0.092},"rows":[{"f":10368,"gain":40,"pw":50,"ts":256.627,"margin":-20.383}]}];
for (const [i, s] of sc.entries()) {
  stub(); const mode = Link.MODES.find(m => m.id === s.modeId), ctx = { S: s.S, dx: s.dx, iono: s.iono ? {} : null };
  const b = LC.budget(ctx, s.cur, s.a, s.lk, mode); delete b.geo.jd; delete b.geo.gm;
  const got = flat(b), want = GOLD[i].b, keys = Object.keys(want);
  check(s.name + ': same set of figures', Object.keys(got).sort().join() === keys.sort().join());
  const bad = keys.filter(k => typeof want[k] === 'number' ? !near(got[k], want[k], 0.002) : got[k] !== want[k]);
  check(s.name + ': every figure matches', bad.length === 0, bad.map(k => k + ' ' + got[k] + ' vs ' + want[k]).join('; '));
  const rows = LC.bandRows(ctx, s.cur, mode).map(flat), wr = GOLD[i].rows;
  check(s.name + ': band table', rows.length === wr.length && rows.every((r, j) => Object.keys(wr[j]).every(k => near(r[k], wr[j][k], 0.002))));
  F.rotation = realRotation;
}

// ---- small helpers ----
check('antOk needs a numeric gain and a positive power', LC.antOk({ gain: 20, pw: 100 }) === true && LC.antOk({ gain: 0, pw: 1 }) === true && LC.antOk({ gain: 20, pw: 0 }) === false
  && LC.antOk({ gain: NaN, pw: 5 }) === false && LC.antOk({ pw: 5 }) === false && LC.antOk(null) === false && LC.antOk(undefined) === false);
check('polOf: your setting, else horizontal below 1296 MHz and circular from it', LC.polOf({ pol: 'v' }, 144) === 'v' && LC.polOf({}, 432) === 'h' && LC.polOf(null, 1296) === 'c' && LC.polOf(undefined, 144) === 'h');
check('isLinear is true for h and v only', LC.isLinear('h') && LC.isLinear('v') && !LC.isLinear('c') && !LC.isLinear(undefined));
{
  const S = base(), lk = { partner: 'base', pGain: 33, pPw: 700 }, b = Link.BASE[Link.nearestBand(432, Link.BASE)];
  const p = LC.partnerSetup(S, lk); check('base partner uses the Handbook station for the band', p.pg === b.gain && p.pp === b.pw && p.pTs === Link.NOISE[432].ts);
  const q = LC.partnerSetup(S, { partner: 'custom', pGain: 33, pPw: 700 }); check('custom partner uses the typed gain and power', q.pg === 33 && q.pp === 700 && q.pTs === p.pTs);
}
{
  const S = base(), cur = sample(S, 432, sm => sm.find(s => s.el > 10)), a = { gain: 25, pw: 250 };
  S.ground = '';
  const e0 = LC.linkExtras(S, 432, cur, a);
  check('with nothing entered there are no extras', e0.gDb === 0 && e0.groundK === 0 && e0.rainDb === 0 && e0.cloudDb === 0 && e0.wxDb === 0 && e0.wxK === 0 && e0.point === 0 && e0.extraK === 0 && e0.ground === null && e0.groundBlocked === false);
  check('beam: the antenna entry, else the planner beam on this band, else the Handbook beam', LC.linkExtras(S, 432, cur, { beam: 7 }).beam === 7 && (S.beam = 4, LC.linkExtras(S, 432, cur, {}).beam === 4)
    && LC.linkExtras(S, 144, cur, {}).beam === Link.BASE[144].hpbw);
  S.beam = 0; S.ground = 'medium';
  check('ground needs an antenna height and the Moon above the horizon', LC.linkExtras(S, 432, cur, { hM: 0 }).ground === null && LC.linkExtras(S, 432, Object.assign({}, cur, { el: 0 }), { hM: 4 }).ground === null
    && LC.linkExtras(S, 432, cur, { hM: 4 }).ground !== null);
  check('ground is not used when the obstruction toward the Moon is above 1 degree', LC.linkExtras(S, 432, Object.assign({}, cur, { hz: 1.5 }), { hM: 4 }).groundBlocked === true
    && LC.linkExtras(S, 432, Object.assign({}, cur, { hz: 1 }), { hM: 4 }).groundBlocked === false);
  S.wx = { rain: 30 }; const lowRain = LC.linkExtras(S, 10368, cur, { pol: 'h' }); S.wx = { rain: 30, rainH: 6 }; const highRain = LC.linkExtras(S, 10368, cur, { pol: 'h' });
  check('rain height defaults to 3 km and a taller rain column costs more', lowRain.rainDb > 0 && highRain.rainDb > lowRain.rainDb);
  check('rain and cloud total and noise follow from their dB', near(lowRain.wxDb, lowRain.rainDb + lowRain.cloudDb, 1e-12) && lowRain.wxK > 0 && near(lowRain.extraK, lowRain.groundK + lowRain.wxK, 1e-12));
}
// ---- Faraday rate and site statistics ----
{
  stub(); const S = base(); S.faraday = true; S.freq = 144; const cur = sample(S, 144, sm => sm.find(s => s.el > 10));
  const fr = LC.faradayRate({ S, dx: null, iono: {} }, cur);
  check('Faraday: rotation now, scaled to the band', near(fr.r.deg, 30, 1e-9) && fr.rate === 0 && fr.turns === 30 / 360 && fr.mins === null);
  F.rotation = (io, pos, ms, f) => ({ deg: 10 + (ms - cur.t) / 1800000 * 5 });   // +5 degrees per half hour, i.e. 10 deg/h
  const g = LC.faradayRate({ S, dx: null, iono: {} }, cur);
  check('Faraday: rate is the change across the hour either side, and 45 degrees takes 4.5 h', near(g.rate, 10, 1e-9) && g.mins === 270 && near(g.turns, 10 / 360, 1e-12));
  F.rotation = (io, pos, ms) => (ms === cur.t ? { deg: -90 } : null);
  const h = LC.faradayRate({ S, dx: null, iono: {} }, cur);
  check('Faraday: no neighbouring estimates gives no rate; negative rotation counts turns by size', h.rate === null && h.mins === null && h.turns === 0.25);
  F.rotation = () => null; check('Faraday: Moon too low gives r null', LC.faradayRate({ S, dx: null, iono: {} }, cur).r === null);
  F.rotation = realRotation;
}
{
  const S = base(), meFor_ = meFor(S), st = LC.siteStats(S, meFor_, { lat: 52, lon: -1, horizon: S.horizon }, 2, null, t0);
  check('site stats: hours up, usable and good over two days are sensible', st.up > 10 && st.up < 30 && st.usable <= st.up && st.good <= st.usable && st.mutual === 0 && st.n >= 1 && st.longest > 0 && st.longest < 24, JSON.stringify(st));
  const blocked = LC.siteStats(S, meFor_, { lat: 52, lon: -1, horizon: M.makeHorizon(5, 89) }, 2, null, t0);
  check('site stats: a wall of obstructions leaves no usable hours', blocked.usable === 0 && blocked.n === 0 && blocked.longest === 0 && blocked.up > 0);
  const withDx = LC.siteStats(S, meFor_, { lat: 52, lon: -1, horizon: S.horizon }, 2, { lat: 40, lon: -75 }, t0);
  check('site stats: a DX station gives mutual hours', withDx.mutual > 0 && withDx.mutual <= withDx.usable + 1e-9, JSON.stringify(withDx));
}
// ---- the wiring around the formulas: each condition on its own ----
const A_ = require('../js/astro.js'), E_ = require('../js/echo.js');
{
  const S = base(), cur = sample(S, 432, sm => sm.find(s => s.el > 10)), mk = (over, s2) => Object.assign({}, cur, over), a = { hM: 4, gain: 25, pw: 100 };
  const lowCur = mk({ el: 0 });
  S.ground = 'medium';
  const atZero = LC.linkExtras(S, 432, lowCur, a);
  check('ground: nothing at all when the Moon is on the horizon', atZero.ground === null && atZero.gDb === 0 && atZero.groundK === 0);
  S.ground = '';
  const noGround = LC.linkExtras(S, 432, cur, a); check('ground: nothing when no ground type is chosen', noGround.ground === null && noGround.gDb === 0 && noGround.groundK === 0);
  S.ground = 'medium';
  const smooth = LC.linkExtras(S, 432, cur, a); S.roughM = 0.5; const rough = LC.linkExtras(S, 432, cur, a); S.roughM = undefined; const unset = LC.linkExtras(S, 432, cur, a);
  check('ground: roughness changes the reflection, and an empty roughness means a smooth field', rough.gDb !== smooth.gDb && unset.gDb === smooth.gDb);
  check('ground: no antenna entry means no ground', LC.linkExtras(S, 432, cur, null).ground === null && LC.linkExtras(S, 432, cur, undefined).gDb === 0);
}
{
  const S = base(), cur = sample(S, 432, sm => sm.find(s => s.el > 10)), a = { gain: 25, pw: 100 }, mode = Link.MODES.find(m => m.id === 'jt65a'), ctx = { S, dx: null, iono: null };
  const e1 = LC.echoLosses(ctx, 432, cur, a, { pGain: null, bw: 50, echoOnly: true }), e2 = LC.echoLosses(ctx, 432, cur, a, { pGain: null, bw: 50 });
  check('echoLosses: echo-only skips the path to a partner', e1.beamP === undefined && e1.spreadP === undefined && e2.beamP !== undefined && e2.spreadP !== undefined);
  const pOn = LC.echoLosses(ctx, 432, cur, a, { pGain: 40, bw: 50 }), pOff = LC.echoLosses(ctx, 432, cur, a, { pGain: 0, bw: 50 });
  check('echoLosses: the partner beam follows their gain (26300/beam^2), else the Handbook beam', near(pOn.pBeam, Math.sqrt(26300 / 1e4), 1e-9) && pOff.pBeam === Link.BASE[432].hpbw);
  // Faraday: each condition on its own
  const io = {}, geoWithDx = { dxTopo: { az: 100 }, dxEl: 20 }, Sf = Object.assign(base(), { faraday: true }), d = { lat: -26, lon: 28 };
  stub();
  const lowMoon = Object.assign({}, cur, { el: 2 });
  check('faradayAt: off, or no maps, gives nothing', LC.faradayAt({ S: base(), dx: d, iono: io }, 432, cur, geoWithDx.dxTopo, 20) === null && LC.faradayAt({ S: Sf, dx: d, iono: null }, 432, cur, geoWithDx.dxTopo, 20) === null);
  const both = LC.faradayAt({ S: Sf, dx: d, iono: io }, 432, cur, geoWithDx.dxTopo, 20);
  check('faradayAt: your end and theirs, each from its own position', near(both.me, 30 * (144 / 432) ** 2, 1e-9) && near(both.dx, -20 * (144 / 432) ** 2, 1e-9) && both.meOk && both.dxOk);
  const noDx = LC.faradayAt({ S: Sf, dx: null, iono: io }, 432, cur, null, 30), noTopo = LC.faradayAt({ S: Sf, dx: d, iono: io }, 432, cur, null, 30), tooLow = LC.faradayAt({ S: Sf, dx: d, iono: io }, 432, lowMoon, geoWithDx.dxTopo, 20);
  check('faradayAt: no DX station, no DX geometry, or your Moon too low each leave theirs unestimated', noDx.dx === 0 && !noDx.dxOk && noDx.meOk && noTopo.dx === 0 && !noTopo.dxOk && tooLow.me === 0 && !tooLow.meOk && tooLow.dx === 0 && !tooLow.dxOk);
  // band table: Faraday loss only for a fixed linear antenna with Faraday on and maps loaded
  const row = (S2, pol, iono) => { S2.ants = { 432: { gain: 25, pw: 100, pol } }; return LC.bandRow({ S: S2, dx: null, iono }, 432, cur, mode).margin; };
  const SfOn = Object.assign(base(), { faraday: true }), SfOff = base();
  F.rotation = (i, pos, ms, f) => ({ deg: 25 });
  const ref = row(SfOff, 'h', io), withLoss = row(SfOn, 'h', io);
  check('bandRow: a rotating Faraday angle costs a fixed linear antenna', withLoss < ref - 1);
  check('bandRow: ... but not with Faraday off, no maps, or a circular antenna', row(SfOff, 'h', io) === ref && row(SfOn, 'h', null) === ref && row(SfOn, 'c', io) === row(SfOff, 'c', io) && row(SfOn, 'v', io) === withLoss);
  F.rotation = () => null; check('bandRow: Faraday too low to estimate costs nothing', row(SfOn, 'h', io) === ref);
  F.rotation = realRotation;
  // the table lists only usable antennas, as numbers, in band order
  const S3 = base(); S3.ants = { 1296: { gain: 30, pw: 100 }, 432: { gain: 25, pw: 100 }, 144: { gain: 10 }, 50: { gain: NaN, pw: 50 } };
  const rows = LC.bandRows({ S: S3, dx: null, iono: null }, cur, mode);
  check('bandRows: skips entries that are not usable, keeps numbers in band order', rows.length === 2 && rows[0].f === 432 && rows[1].f === 1296 && typeof rows[0].f === 'number' && LC.bandRows({ S: { ants: undefined }, dx: null, iono: null }, cur, mode).length === 0);
}
// ---- the Moon is below the partner's horizon: 30 degrees stands in; exactly on it counts as below ----
{
  const S = Object.assign(base(), { freq: 10368 }), cur = sample(S, 10368, sm => sm.find(s => s.el > 10)), a = { gain: 25, pw: 250 }, mode = Link.MODES.find(m => m.id === 'jt65a'), lk = { partner: 'base', bw: 50, snr: 3 };
  const realTopo = A_.topo, realRef = A_.refractionDeg, d = { lat: -26, lon: 28 };
  const at = el => { A_.topo = (v, g, lat, lon) => (lat === d.lat ? Object.assign({}, realTopo(v, g, lat, lon), { el }) : realTopo(v, g, lat, lon)); A_.refractionDeg = () => 0; try { return LC.budget({ S, dx: d, iono: null }, cur, a, lk, mode); } finally { A_.topo = realTopo; A_.refractionDeg = realRef; } };
  const neg = at(-5), zero = at(0), pos = at(15);
  check('partner elevation: below or on the horizon uses 30 degrees; above uses its own', (neg.aDx === zero.aDx && neg.geo.dxEl === -5 && zero.geo.dxEl === 0 && pos.geo.dxEl === 15 && pos.aDx > neg.aDx && near(neg.aDx, require('../js/atmos.js').slantDb(10368, 30), 1e-12)));
}
// ---- who hears whom ----
check('qso: both, one way each, or neither; exactly zero is enough', LC.qso(0, 0) === 'both' && LC.qso(1, -1) === 'hearThem' && LC.qso(0, -0.01) === 'hearThem' && LC.qso(-1, 0) === 'theyHearYou' && LC.qso(-0.01, 1) === 'theyHearYou' && LC.qso(-1, -1) === 'neither');
// ---- Faraday rate: the small-rate limit and missing neighbours ----
{
  const S = base(); S.faraday = true; S.freq = 144; const cur = sample(S, 144, sm => sm.find(s => s.el > 10)), c = { S, dx: null, iono: {} };
  const rate = r => { F.rotation = (io, pos, ms) => ({ deg: ms === cur.t + 1800000 ? r : ms === cur.t - 1800000 ? 0 : 5 }); return LC.faradayRate(c, cur); };
  check('Faraday rate: slower than half a degree an hour is "slow", at exactly 0.5 too', rate(0.3).mins === null && rate(0.5).mins === null && rate(-0.3).mins === null && rate(0.6).mins === Math.round(45 / 0.6 * 60) && rate(-0.6).mins === Math.round(45 / 0.6 * 60));
  F.rotation = (io, pos, ms) => (ms === cur.t + 1800000 ? null : { deg: 5 }); const noNext = LC.faradayRate(c, cur);
  F.rotation = (io, pos, ms) => (ms === cur.t - 1800000 ? null : { deg: 5 }); const noPrev = LC.faradayRate(c, cur);
  check('Faraday rate: needs both neighbours', noNext.rate === null && noPrev.rate === null && noNext.mins === null && noPrev.mins === null);
  F.rotation = realRotation;
}
// ---- site statistics: golds recorded with the refactor, one with obstructions that cost foliage loss ----
{
  const S = base(); S.days = 14; const h = M.makeHorizon(5, 8); M.paintBlock(h, 0, 360, 8, { force: true, ty: 1, dp: 8 });
  const st = LC.siteStats(S, meFor(S), { lat: 52, lon: -1, horizon: h }, 14, { lat: 40, lon: -75 }, t0);
  const gold = {"up":191.333,"usable":191.333,"good":136.067,"mutual":117.867,"foliage":33.6,"n":14,"longest":18.2};
  check('site stats: 14 days with foliage and a DX station match the recorded figures', Object.keys(gold).every(k => near(st[k], gold[k], 0.01)), JSON.stringify(st));
  check('site stats: some hours are good, some are not, and some lose to foliage', st.good > 0 && st.good < st.usable && st.foliage > 0 && st.foliage <= st.usable && st.mutual > 0 && st.up >= st.usable);
}
// ---- which position each Faraday estimate is made for, and that the band table only needs the echo ----
{
  const S = Object.assign(base(), { faraday: true }), cur = sample(S, 432, sm => sm.find(s => s.el > 10)), d = { lat: -26, lon: 28 };
  F.rotation = (io, pos, ms, f) => ({ deg: pos.lat * 1000 + pos.lon * 100 + pos.az * 10 + pos.el + f / 1000 });
  const r = LC.faradayAt({ S, dx: d, iono: {} }, 432, cur, { az: 7 }, 21);
  check('faradayAt: your estimate uses your position and the Moon there; theirs uses theirs', near(r.me, 52000 - 100 + cur.az * 10 + cur.el + 0.432, 1e-9) && near(r.dx, -26000 + 2800 + 70 + 21 + 0.432, 1e-9));
  F.rotation = realRotation;
  let spectra = 0; const realSpec = E_.spectrum; E_.spectrum = function () { spectra++; return realSpec.apply(this, arguments); };
  S.ants = { 432: { gain: 25, pw: 100 } }; LC.bandRow({ S, dx: null, iono: null }, 432, cur, Link.MODES.find(m => m.id === 'jt65a'));
  E_.spectrum = realSpec;
  check('the band table works out only your own echo (one spectrum, not two)', spectra === 1, spectra);
}
{
  const rows = [{ id: 'a', u: 1, m: 5 }, { id: 'b', u: 3, m: 2 }, { id: 'c', u: 2, m: 9 }], stats = r => ({ usable: r.u, mutual: r.m });
  check('rankSites: by usable hours without a DX station, statistics merged into the rows', LC.rankSites(rows.map(r => Object.assign({}, r)), stats, false).map(r => r.id).join('') === 'bca'
    && LC.rankSites([Object.assign({}, rows[0])], stats, false)[0].usable === 1);
  check('rankSites: by mutual hours with one', LC.rankSites(rows.map(r => Object.assign({}, r)), stats, true).map(r => r.id).join('') === 'cab');
}
process.exit(fails ? 1 : 0);
