/* Oracle playground (Method, Interactive figure): the base system (10x10 DM, 10x10 Pyramid) corrected by the oracle,
   under a grid of settings precomputed with OOPAO (po4ao_oopao/export_playground.py -> static/playground/).
   Works from file:// too: data.js is a script and the frames are background sprites (no fetch, no pixel reads). */
(function () {
  'use strict';
  var root = document.getElementById('playground');
  if (!root) return;

  var BASE = root.getAttribute('data-src') || './static/playground/';
  var BASE_FPS = 6, SPEEDS = [0.5, 1, 2];
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var GROUPS = [['ctrl', 'Controller'], ['r0', 'Turbulence r₀'], ['wind', 'Wind speed'], ['noise', 'Star (photon noise)'], ['delay', 'Oracle delay']];
  var LABELS = {
    ctrl: function (v) { return v === 'int' ? 'Integrator (tuned gain)' : 'Oracle (ideal)'; },
    r0: function (v) { return Math.round(v * 100) + ' cm' + (v <= 0.08 ? ' · strong' : v >= 0.25 ? ' · calm' : ''); },
    wind: function (v) { return v + ' m/s'; },
    noise: function (v) { return v ? 'mag ' + v : 'no noise'; },
    delay: function (v) { return v + (v === 1 ? ' frame' : ' frames'); }
  };
  var METRIC = {
    residual_rms_nm: ['Residual RMS', 'nm'], strehl_psf: ['Strehl', ''],
    prediction_error_nm: ['Prediction error', 'nm'], spatial_prediction_rmse_nm: ['Spatial prediction RMSE', 'nm'],
    dm_fitting_error_nm: ['DM fitting error', 'nm'], command_max_nm: ['Max actuator command', 'nm']
  };

  var D = null;
  var sel = { ctrl: 'oracle', r0: 0.15, wind: 10, noise: 0, delay: 0 };        // default: the oracle of the videos
  var prev = null;
  var st = { j: 0, playing: false, speed: 1, hover: null, autoplayed: false, visible: false, ready: false };

  // ------------------------------------------------------------------ helpers
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function cssVar(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }
  function fmt(v, d) { return (v == null || !isFinite(v)) ? '–' : v.toFixed(d); }
  function signed(t) { return (t > 0 ? '+' : t < 0 ? '−' : '') + Math.abs(t); }
  function thousands(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); }
  function rk(s) { return 'r' + Math.round(s.r0 * 100) + '_w' + Math.round(s.wind) + '_d' + s.delay; }
  function tk(s) { return 'r' + Math.round(s.r0 * 100) + '_w' + Math.round(s.wind); }
  function ck(s) { return rk(s) + '_n' + s.noise; }
  function isInt(s) { return s.ctrl === 'int'; }
  function RUN(s) { return isInt(s) ? D.int[ck(s)] : D.runs[rk(s)]; }    // the oracle does not read the sensor: no noise key
  function ctrlName(s) { return isInt(s) ? 'integrator g = ' + RUN(s).gain.toFixed(1) : 'oracle'; }
  function desc(s) { return ctrlName(s) + ' · r₀ ' + Math.round(s.r0 * 100) + ' cm · ' + s.wind + ' m/s · ' + LABELS.noise(s.noise) + ' · delay ' + s.delay; }
  function same(a, b) { return a && b && a.ctrl === b.ctrl && a.r0 === b.r0 && a.wind === b.wind && a.noise === b.noise && a.delay === b.delay; }
  function digits(m) { return m === 'strehl_psf' ? 2 : 0; }
  var SHORT = { residual_rms_nm: 'Residual RMS', strehl_psf: 'Strehl', prediction_error_nm: 'prediction error',
                spatial_prediction_rmse_nm: 'spatial prediction RMSE', dm_fitting_error_nm: 'DM fitting error', command_max_nm: 'max actuator command' };
  function withUnit(m, v, d) { return fmt(v, d) + (METRIC[m][1] ? ' ' + METRIC[m][1] : ''); }

  // ------------------------------------------------------------------ static skeleton (filled once the data is loaded)
  root.textContent = '';
  root.tabIndex = 0;                                            // focusable, so ← → and Space work after a click anywhere in it
  root.setAttribute('aria-label', 'Oracle playground: ← → step frames, Space plays or pauses');
  root.addEventListener('pointerdown', function (e) {
    var tag = (e.target.tagName || '').toLowerCase();
    if (tag !== 'button' && tag !== 'input') root.focus({ preventScroll: true });
  });
  var controls = el('div', 'pg-controls');
  var btns = {};
  root.appendChild(controls);
  var loading = el('p', 'sr-loading', 'Loading the simulations…'); loading.setAttribute('role', 'status');
  root.appendChild(loading);

  var grid = el('div', 'sr-grid pg-grid');
  function panel(title, symbol, cls) {
    var p = el('div', 'sr-panel');
    var t = el('div', 'sr-ptitle'); t.appendChild(el('span', null, title)); if (symbol) t.appendChild(el('span', 'sr-sym', ' ' + symbol));
    var img = el('div', 'sr-img' + (cls ? ' ' + cls : '')); img.setAttribute('role', 'img');
    var v = el('div', 'sr-pval', ' ');
    p.appendChild(t); p.appendChild(img); p.appendChild(v); grid.appendChild(p);
    return { img: img, val: v, url: null, title: title };
  }
  var P = {
    turb: panel('Turbulence', 'φₖ'),
    cam: panel('Pyramid camera', '4 pupils', 'pixelated cam'),
    act: panel('DM actuators', '11×11', 'pixelated'),
    dm: panel('DM correction', 'M uₖ'),
    res: panel('Residual wavefront', 'eₖ'),
    psf: panel('Star image', 'long exposure', 'psf')
  };
  root.appendChild(grid);

  var scales = el('div', 'sr-scales pg-scales');
  function scale(title) {
    var s = el('div', 'sr-scale'); s.appendChild(el('div', null, title));
    var bar = el('div', 'sr-bar'); s.appendChild(bar);
    var ticks = el('div', 'sr-ticks'), t = [el('span'), el('span'), el('span')];
    t.forEach(function (x) { ticks.appendChild(x); }); s.appendChild(ticks); scales.appendChild(s);
    return { bar: bar, t: t };
  }
  var SC = { phase: scale('Turbulence, DM correction [nm]'), act: scale('Actuator commands [nm]'), res: scale('Residual [nm]'),
             cam: scale('Camera, mean pixel = 1'), psf: scale('Star image, peak of a perfect image = 1') };
  root.appendChild(scales);

  var play = el('div', 'sr-play');
  var toggle = el('button', 'sr-toggle'); toggle.type = 'button';
  var range = el('input', 'sr-range'); range.type = 'range'; range.min = 0; range.step = 1; range.value = 0;
  range.setAttribute('aria-label', 'Frame');
  var frameTxt = el('span', 'sr-frame', ' ');
  var speed = el('span', 'sr-speed'); speed.setAttribute('role', 'group'); speed.setAttribute('aria-label', 'Speed');
  var speedBtns = {};
  SPEEDS.forEach(function (sp) {
    var b = el('button', 'sr-btn', sp + '×'); b.type = 'button';
    b.addEventListener('click', function () { st.speed = sp; syncButtons(); });
    speedBtns[sp] = b; speed.appendChild(b);
  });
  play.appendChild(toggle); play.appendChild(range); play.appendChild(frameTxt); play.appendChild(speed);
  root.appendChild(play);

  var charts = el('div', 'sr-charts pg-charts');
  var legend = el('div', 'pg-legend');
  var legCur = el('span'); legCur.appendChild(el('span', 'pg-key-cur')); var legCurTxt = el('span', null, ''); legCur.appendChild(legCurTxt);
  var legPrev = el('span'); legPrev.appendChild(el('span', 'pg-key-prev')); var legPrevTxt = el('span', 'pg-prev-txt', ''); legPrev.appendChild(legPrevTxt);
  legend.appendChild(legCur); legend.appendChild(legPrev); charts.appendChild(legend);
  var row = el('div', 'sr-chart-row');
  var CV = {};
  Object.keys(METRIC).forEach(function (m) {
    var d = el('div'), t = el('div', 'sr-chart-title');
    t.appendChild(el('span', null, METRIC[m][0] + (METRIC[m][1] ? ' [' + METRIC[m][1] + ']' : '')));
    var now = el('span', 'pg-now', ''); t.appendChild(now);
    var cv = el('canvas', 'sr-chart'); d.appendChild(t); d.appendChild(cv); row.appendChild(d);
    CV[m] = { cv: cv, now: now };
  });
  charts.appendChild(row);
  var tip = el('div', 'sr-tip'); charts.appendChild(tip);
  var readout = el('p', 'sr-readout', ' '); charts.appendChild(readout);
  root.appendChild(charts);

  // ------------------------------------------------------------------ controls (built from the data's parameter grid)
  function buildControls() {
    GROUPS.forEach(function (g) {
      var key = g[0], box = el('div', 'sr-group'); box.setAttribute('role', 'group'); box.setAttribute('aria-label', g[1]);
      box.appendChild(el('span', 'sr-group-label', g[1]));
      var b = el('div', 'pg-btns'); btns[key] = {};
      (key === 'ctrl' ? (D.int ? ['oracle', 'int'] : ['oracle']) : D.params[key]).forEach(function (v) {
        var x = el('button', 'sr-btn', LABELS[key](v)); x.type = 'button';
        x.addEventListener('click', function () { var s = Object.assign({}, want || sel); s[key] = v; choose(s); });   // build on a pending choice, so quick clicks add up
        btns[key][v] = x; b.appendChild(x);
      });
      box.appendChild(b); controls.appendChild(box);
    });
  }

  // ------------------------------------------------------------------ loading
  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script'); s.src = src; s.async = true;
      s.onload = resolve; s.onerror = function () { reject(new Error('cannot load ' + src)); };
      document.head.appendChild(s);
    });
  }
  var imgCache = {};
  function loadImg(url) {
    if (!imgCache[url]) imgCache[url] = new Promise(function (resolve, reject) {
      var im = new Image(); im.onload = function () { resolve(url); }; im.onerror = function () { delete imgCache[url]; reject(new Error('cannot load ' + url)); };
      im.src = url;
    });
    return imgCache[url];
  }
  function urls(s) {
    if (isInt(s)) return { turb: BASE + 'turb_' + tk(s) + '.png', cam: BASE + 'icam_' + ck(s) + '.png', act: BASE + 'iact_' + ck(s) + '.png',
                           dm: BASE + 'idm_' + ck(s) + '.png', res: BASE + 'ires_' + ck(s) + '.png', psf: BASE + 'ipsf_' + ck(s) + '.png' };
    return { turb: BASE + 'turb_' + tk(s) + '.png', cam: BASE + 'cam_' + ck(s) + '.png', act: BASE + 'act_' + rk(s) + '.png',
             dm: BASE + 'dm_' + rk(s) + '.png', res: BASE + 'res_' + rk(s) + '.png', psf: BASE + 'psf_' + rk(s) + '.png' };
  }

  // ------------------------------------------------------------------ rendering
  function gradient(lut) {
    var stops = [];
    for (var i = 0; i <= 10; i++) stops.push(lut[1 + Math.round(i * 254 / 10)] + ' ' + (i * 10) + '%');
    return 'linear-gradient(90deg, ' + stops.join(', ') + ')';
  }
  function renderScales() {
    var s = D.scales;
    SC.phase.bar.style.background = gradient(D.luts.div); SC.act.bar.style.background = gradient(D.luts.div);
    SC.res.bar.style.background = gradient(D.luts.div); SC.cam.bar.style.background = gradient(D.luts.gray);
    SC.psf.bar.style.background = gradient(D.luts.seq);
    [['phase', s.phase_nm], ['act', s.act_nm], ['res', s.res_nm]].forEach(function (x) {
      SC[x[0]].t[0].textContent = '−' + x[1]; SC[x[0]].t[1].textContent = '0'; SC[x[0]].t[2].textContent = '+' + x[1];
    });
    SC.cam.t[0].textContent = '0'; SC.cam.t[1].textContent = fmt(s.cam / 2, 1); SC.cam.t[2].textContent = fmt(s.cam, 1);
    SC.psf.t[0].textContent = '10⁻⁴'; SC.psf.t[1].textContent = '10⁻²'; SC.psf.t[2].textContent = '1';
  }
  function cellSize(key) { var z = D.sizes; return key === 'psf' ? z.psf : key === 'act' ? z.act : key === 'cam' ? z.cam[0] : z.map; }
  function setSprite(p, url, j, size) {
    // frames of `size` px tiled cols x rows with a `gutter` px gap: scale so one frame fills the panel, then shift
    var g = D.gutter || 0, r = Math.floor(j / D.cols), c = j % D.cols;
    var W = D.cols * size + (D.cols - 1) * g, H = D.rows * size + (D.rows - 1) * g;
    if (p.url !== url) { p.img.style.backgroundImage = 'url("' + url + '")'; p.url = url; p.img.style.backgroundSize = (W / size * 100) + '% ' + (H / size * 100) + '%'; }
    p.img.style.backgroundPosition = (c * (size + g) / (W - size) * 100) + '% ' + (r * (size + g) / (H - size) * 100) + '%';
  }
  function renderFrame() {
    if (!st.ready) return;
    var j = st.j, k = D.frames[j], t = k - D.k_on, on = k >= D.k_on;
    var R = RUN(sel), u = urls(sel);
    Object.keys(P).forEach(function (key) { setSprite(P[key], u[key], j, cellSize(key)); });
    P.turb.val.textContent = on ? fmt(D.turb[tk(sel)].rms[j], 0) + ' nm RMS' : 'turbulence off';
    P.cam.val.textContent = '~' + thousands(isInt(sel) ? R.photons : D.cams[ck(sel)].photons) + ' photons/frame';
    P.act.val.textContent = 'max ' + fmt(R.series.command_max_nm[j], 0) + ' nm';
    P.dm.val.textContent = fmt(R.dm_rms[j], 0) + ' nm RMS';
    P.res.val.textContent = fmt(R.res_rms[j], 0) + ' nm RMS';
    P.psf.val.textContent = on ? 'long-exposure Strehl ' + fmt(R.le_strehl[j], 2) : 'diffraction limited';
    Object.keys(P).forEach(function (key) { P[key].img.setAttribute('aria-label', P[key].title + ' at frame ' + k + ': ' + P[key].val.textContent); });
    range.value = j;
    var ft = 'frame ' + k + ' · t = ' + signed(t) + ' ms · ' + (on ? 'turbulence on for ' + (k - D.k_on + 1) + ' frame' + (k === D.k_on ? '' : 's') : 'turbulence off');
    frameTxt.textContent = ft; range.setAttribute('aria-valuetext', ft);
    var parts = Object.keys(METRIC).map(function (m) {
      var txt = withUnit(m, R.series[m][j], digits(m));
      CV[m].now.textContent = txt;
      return SHORT[m] + ' ' + txt;
    });
    var means = Object.keys(METRIC).map(function (m) { return SHORT[m] + ' ' + withUnit(m, R.mean_30_63[m], m === 'strehl_psf' ? 2 : m === 'command_max_nm' ? 0 : 1); });
    readout.textContent = 'Frame ' + k + ' (' + signed(t) + ' ms): ' + parts.join(', ') + '. Means over frames 30–63: ' + means.join(', ') + '.';
    drawCharts();
  }

  // ------------------------------------------------------------------ charts (one metric each: current setting + previous one)
  var GEOM = { l: 42, r: 8, t: 8, b: 20 };
  function niceStep(span, n) {
    var raw = span / n, p = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / p;
    return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
  }
  function scalesFor(cv, m, cur, old) {
    var w = cv.clientWidth, h = cv.clientHeight, ph = h - GEOM.t - GEOM.b;
    var ts = D.frames.map(function (k) { return k - D.k_on; }), x0 = ts[0], x1 = ts[ts.length - 1];
    var top, step;
    if (m === 'strehl_psf') { top = 1; step = 0.5; }
    else {
      var mx = 0; [cur, old].forEach(function (s) { if (s) s.forEach(function (v) { if (v > mx) mx = v; }); });
      if (!(mx > 0)) { top = 1; step = 0.5; } else { step = niceStep(mx, 3); top = Math.ceil(mx / step - 1e-9) * step; }
    }
    return { w: w, h: h, ts: ts, x0: x0, x1: x1, top: top, step: step,
             X: function (t) { return GEOM.l + (t - x0) / (x1 - x0) * (w - GEOM.l - GEOM.r); },
             Y: function (v) { return GEOM.t + (1 - v / top) * ph; } };
  }
  function prep(cv) {
    var dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    var ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h); return ctx;
  }
  function compact(v) { return v >= 10000 ? Math.round(v / 1000) + 'k' : String(+v.toFixed(2)); }
  function drawChart(m) {
    var cv = CV[m].cv; if (!st.ready || !cv.clientWidth) return;
    var cur = RUN(sel).series[m], old = prev ? RUN(prev).series[m] : null;
    var ctx = prep(cv), S = scalesFor(cv, m, cur, old);
    var ink = cssVar('--muted'), line = cssVar('--border'), text = cssVar('--text'), surf = cssVar('--bg'), col = cssVar('--pg-cur');
    ctx.font = '10.5px ' + getComputedStyle(document.body).fontFamily; ctx.lineWidth = 1;
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    for (var v = 0; v <= S.top + 1e-9; v += S.step) {
      var y = Math.round(S.Y(v)) + 0.5;
      ctx.strokeStyle = line; ctx.beginPath(); ctx.moveTo(GEOM.l, y); ctx.lineTo(S.w - GEOM.r, y); ctx.stroke();
      ctx.fillStyle = ink; ctx.fillText(compact(v), GEOM.l - 5, y);
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (var t = Math.ceil(S.x0 / 10) * 10; t <= S.x1; t += 10) { ctx.fillStyle = ink; ctx.fillText(t + (t === 40 ? ' ms' : ''), S.X(t), S.h - GEOM.b + 5); }
    var xo = Math.round(S.X(0)) + 0.5;
    ctx.save(); ctx.globalAlpha = 0.6; ctx.strokeStyle = ink; ctx.beginPath(); ctx.moveTo(xo, GEOM.t); ctx.lineTo(xo, S.h - GEOM.b); ctx.stroke(); ctx.restore();
    function series(vals, color, dash, width) {
      ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.setLineDash(dash);
      ctx.beginPath(); vals.forEach(function (v, i) { var px = S.X(S.ts[i]), py = S.Y(Math.min(v, S.top)); if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); });
      ctx.stroke(); ctx.restore();
    }
    if (old) series(old, ink, [4, 3], 1.5);
    series(cur, col, [], 2);
    function vline(i, a) { var x = Math.round(S.X(S.ts[i])) + 0.5; ctx.save(); ctx.globalAlpha = a; ctx.strokeStyle = text; ctx.beginPath(); ctx.moveTo(x, GEOM.t); ctx.lineTo(x, S.h - GEOM.b); ctx.stroke(); ctx.restore(); }
    if (st.hover != null && st.hover !== st.j) vline(st.hover, 0.3);
    vline(st.j, 0.7);
    var x = S.X(S.ts[st.j]), y = S.Y(Math.min(cur[st.j], S.top));
    ctx.beginPath(); ctx.arc(x, y, 6, 0, 2 * Math.PI); ctx.fillStyle = surf; ctx.fill();
    ctx.beginPath(); ctx.arc(x, y, 4, 0, 2 * Math.PI); ctx.fillStyle = col; ctx.fill();
  }
  function drawCharts() { Object.keys(METRIC).forEach(drawChart); }

  function frameAt(cv, clientX) {
    var S = scalesFor(cv, 'strehl_psf', null, null), r = cv.getBoundingClientRect();
    var t = S.x0 + (clientX - r.left - GEOM.l) / (S.w - GEOM.l - GEOM.r) * (S.x1 - S.x0);
    return Math.max(0, Math.min(D.frames.length - 1, Math.round(t - S.x0)));
  }
  function showTip(m, evt, j) {
    tip.textContent = '';
    var k = D.frames[j], unit = METRIC[m][1] ? ' ' + METRIC[m][1] : '';
    tip.appendChild(el('div', 'sr-tip-head', METRIC[m][0] + ' · frame ' + k + ' · t = ' + signed(k - D.k_on) + ' ms'));
    var r1 = el('div', 'sr-tip-row'); r1.appendChild(el('span', 'pg-key-cur')); r1.appendChild(el('b', null, fmt(RUN(sel).series[m][j], digits(m)) + unit));
    r1.appendChild(el('span', null, 'current')); tip.appendChild(r1);
    if (prev) {
      var r2 = el('div', 'sr-tip-row'); r2.appendChild(el('span', 'pg-key-prev')); r2.appendChild(el('b', null, fmt(RUN(prev).series[m][j], digits(m)) + unit));
      r2.appendChild(el('span', null, 'previous')); tip.appendChild(r2);
    }
    tip.style.display = 'block';
    var host = charts.getBoundingClientRect(), x = evt.clientX - host.left + 14, y = evt.clientY - host.top + 10;
    if (x + tip.offsetWidth > host.width) x = evt.clientX - host.left - tip.offsetWidth - 14;
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  }
  Object.keys(METRIC).forEach(function (m) {
    var cv = CV[m].cv, dragging = false;
    cv.addEventListener('pointermove', function (e) { if (!st.ready) return; var j = frameAt(cv, e.clientX); if (dragging) setFrame(j); st.hover = j; drawCharts(); showTip(m, e, j); });
    cv.addEventListener('pointerleave', function () { st.hover = null; tip.style.display = 'none'; drawCharts(); });
    cv.addEventListener('pointerdown', function (e) { if (!st.ready) return; dragging = true; cv.setPointerCapture(e.pointerId); pause(); setFrame(frameAt(cv, e.clientX)); });
    cv.addEventListener('pointerup', function () { dragging = false; });
    cv.addEventListener('pointercancel', function () { dragging = false; });
  });

  // ------------------------------------------------------------------ state
  function syncButtons() {
    if (D) GROUPS.forEach(function (g) { Object.keys(btns[g[0]] || {}).forEach(function (k) { btns[g[0]][k].setAttribute('aria-pressed', String(String(sel[g[0]]) === k)); }); });
    SPEEDS.forEach(function (sp) { speedBtns[sp].setAttribute('aria-pressed', String(sp === st.speed)); });
    toggle.textContent = '';
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 14 14');
    var path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', st.playing ? 'M2 1h3.5v12H2zM8.5 1H12v12H8.5z' : 'M3 1l10 6-10 6z');
    svg.appendChild(path); toggle.appendChild(svg); toggle.setAttribute('aria-label', st.playing ? 'Pause' : 'Play');
    legCurTxt.textContent = 'current: ' + (D ? desc(sel) : '');
    legPrev.style.display = prev ? '' : 'none';
    if (prev && D) legPrevTxt.textContent = 'previous: ' + desc(prev);
  }
  function setFrame(j) { st.j = j; renderFrame(); }
  var pending = 0, want = null;                                 // want: the selection being loaded
  function choose(s) {
    if (same(s, sel) && st.ready) { want = null; ++pending; root.classList.remove('is-loading'); return; }
    var ticket = ++pending, u = urls(s);
    want = s;
    root.classList.add('is-loading');
    Promise.all(Object.keys(u).map(function (k) { return loadImg(u[k]); })).then(function () {
      if (ticket !== pending) return;
      want = null;
      if (st.ready && !same(s, sel)) prev = Object.assign({}, sel);
      sel = s; st.ready = true;
      root.classList.remove('is-loading'); loading.style.display = 'none';
      syncButtons(); renderFrame(); maybeAutoplay();
    }).catch(function (err) { if (ticket !== pending) return; want = null; loading.style.display = ''; loading.textContent = 'This setting could not be loaded (' + err.message + ').'; root.classList.remove('is-loading'); });
  }

  // ------------------------------------------------------------------ playback
  var raf = null, last = 0, acc = 0;
  function tick(now) {
    if (!st.playing) { raf = null; return; }
    if (st.ready && st.visible) {
      acc += now - (last || now);
      var dt = 1000 / (BASE_FPS * st.speed);
      if (acc >= dt) { acc %= dt; setFrame((st.j + 1) % D.frames.length); }
    }
    last = now; raf = requestAnimationFrame(tick);
  }
  function startPlay() { if (st.playing) return; st.playing = true; last = 0; acc = 0; syncButtons(); if (!raf) raf = requestAnimationFrame(tick); }
  function pause() { if (!st.playing) return; st.playing = false; syncButtons(); }
  function maybeAutoplay() { if (st.autoplayed || reduceMotion || !st.visible || !st.ready) return; st.autoplayed = true; startPlay(); }
  toggle.addEventListener('click', function () { if (st.playing) pause(); else startPlay(); });
  range.addEventListener('input', function () { pause(); setFrame(parseInt(range.value, 10)); });
  root.addEventListener('keydown', function (e) {
    var tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || !st.ready) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault(); pause(); var n = D.frames.length;
      setFrame((st.j + (e.key === 'ArrowRight' ? 1 : -1) + n) % n);
    } else if (e.key === ' ' && tag !== 'button') { e.preventDefault(); if (st.playing) pause(); else startPlay(); }
  });

  // ------------------------------------------------------------------ start: lazy load, visibility, theme, resize
  syncButtons();
  var started = false;
  function start() {
    if (started) return; started = true;
    loadScript(BASE + 'data.js').then(function () {
      D = window.PLAYGROUND_DATA;
      if (!D) throw new Error('no data');
      range.max = D.frames.length - 1;
      buildControls(); renderScales(); syncButtons(); choose(sel);
    }).catch(function (err) { loading.textContent = 'The simulations could not be loaded (' + err.message + ').'; });
  }
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; })) start(); }, { rootMargin: '600px 0px' }).observe(root);
    new IntersectionObserver(function (es) { st.visible = es.some(function (e) { return e.isIntersecting; }); if (st.visible) maybeAutoplay(); }, { threshold: 0.3 }).observe(root);
  } else { st.visible = true; start(); }
  new MutationObserver(drawCharts).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  if ('ResizeObserver' in window) new ResizeObserver(function () { drawCharts(); }).observe(row);
  else window.addEventListener('resize', drawCharts);
})();
