/* Sample-run player (Results, Figure 19): one closed-loop run of R2 / R3, frame by frame, for one controller at a time.
   Data: static/samplerun/<config>/meta.js + indexed PNG sprites (po4ao_oopao/export_sample_run.py). Works from file://
   too: the data is loaded as a script and frames are shown by moving a background sprite (no fetch, no pixel reads). */
(function () {
  'use strict';
  var root = document.getElementById('samplerun');
  if (!root) return;

  var BASE = root.getAttribute('data-src') || './static/samplerun/';
  var CONFIGS = (root.getAttribute('data-configs') || 'r2,r3').split(',');
  var CONFIG_LABEL = { r2: 'R2 · 1 layer', r3: 'R3 · 9 layers + noise' };
  var CTRLS = [
    { id: 'oracle', label: 'Oracle', dash: [2, 3] },
    { id: 'ar3', label: 'AR(3) + WFS', dash: [] },
    { id: 'po4ao', label: 'PO4AO', dash: [] }
  ];
  var BASE_FPS = 6;                                  // as the videos of the page
  var SPEEDS = [0.5, 1, 2];
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var state = { cfg: CONFIGS[0], ctrl: 'po4ao', j: 0, playing: false, speed: 1, hover: null, autoplayed: false, visible: false };
  var store = {};                                    // cfg -> { meta, promise }

  // ------------------------------------------------------------------ DOM helpers
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function sym(parent, text) { var s = el('span', 'sr-sym', ' ' + text); parent.appendChild(s); return s; }
  function cssVar(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
  function fmt(v, d) { return (v == null || !isFinite(v)) ? '–' : v.toFixed(d); }
  function signed(t) { return (t > 0 ? '+' : t < 0 ? '−' : '') + Math.abs(t); }
  var SUP = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
  function pow10neg(n) { return '10⁻' + String(n).split('').map(function (d) { return SUP[d] || d; }).join(''); }

  // ------------------------------------------------------------------ build the widget
  root.textContent = '';
  var controls = el('div', 'sr-controls');
  var gRun = el('div', 'sr-group'); gRun.setAttribute('role', 'group'); gRun.setAttribute('aria-label', 'Run');
  gRun.appendChild(el('span', 'sr-group-label', 'Run'));
  var runBtns = {};
  CONFIGS.forEach(function (c) {
    var b = el('button', 'sr-btn', CONFIG_LABEL[c] || c); b.type = 'button';
    b.addEventListener('click', function () { selectConfig(c); });
    runBtns[c] = b; gRun.appendChild(b);
  });
  var gCtrl = el('div', 'sr-group'); gCtrl.setAttribute('role', 'group'); gCtrl.setAttribute('aria-label', 'Controller');
  gCtrl.appendChild(el('span', 'sr-group-label', 'Controller'));
  var ctrlBtns = {};
  CTRLS.forEach(function (c) {
    var b = el('button', 'sr-btn'); b.type = 'button';
    b.appendChild(el('span', 'sr-key ' + c.id)); b.appendChild(document.createTextNode(c.label));
    b.addEventListener('click', function () { selectCtrl(c.id); });
    ctrlBtns[c.id] = b; gCtrl.appendChild(b);
  });
  controls.appendChild(gRun); controls.appendChild(gCtrl);
  root.appendChild(controls);

  var loading = el('p', 'sr-loading', 'Loading the run…'); loading.setAttribute('role', 'status');
  root.appendChild(loading);

  var grid = el('div', 'sr-grid');
  function panel(key, title, symbol, extraCls) {
    var p = el('div', 'sr-panel');
    var t = el('div', 'sr-ptitle'); var tt = el('span', null, title); t.appendChild(tt); var s = sym(t, symbol);
    var img = el('div', 'sr-img' + (extraCls ? ' ' + extraCls : '')); img.setAttribute('role', 'img');
    var v = el('div', 'sr-pval', ' ');
    p.appendChild(t); p.appendChild(img); p.appendChild(v); grid.appendChild(p);
    return { title: tt, sym: s, img: img, val: v, url: null };
  }
  var P = {
    turb: panel('turb', 'Turbulence', 'φₖ'),
    dm: panel('dm', 'DM correction', 'M uₖ'),
    res: panel('res', 'Residual wavefront', 'eₖ'),
    psf: panel('psf', 'Star image, 790 nm', 'long exposure', 'psf')
  };
  root.appendChild(grid);

  var scales = el('div', 'sr-scales');
  function scale(title) {
    var s = el('div', 'sr-scale'); s.appendChild(el('div', null, title));
    var bar = el('div', 'sr-bar'); s.appendChild(bar);
    var ticks = el('div', 'sr-ticks'); var t0 = el('span'), t1 = el('span'), t2 = el('span');
    ticks.appendChild(t0); ticks.appendChild(t1); ticks.appendChild(t2); s.appendChild(ticks);
    scales.appendChild(s);
    return { bar: bar, t: [t0, t1, t2] };
  }
  var SC = { phase: scale('Turbulence and DM [nm]'), res: scale('Residual [nm]'), psf: scale('Star image, relative to the diffraction-limited peak') };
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
    b.addEventListener('click', function () { state.speed = sp; syncButtons(); });
    speedBtns[sp] = b; speed.appendChild(b);
  });
  play.appendChild(toggle); play.appendChild(range); play.appendChild(frameTxt); play.appendChild(speed);
  root.appendChild(play);

  var charts = el('div', 'sr-charts');
  var legend = el('div', 'sr-legend');
  var legendItems = {};
  CTRLS.forEach(function (c) {
    var b = el('button'); b.type = 'button';
    b.appendChild(el('span', 'sr-key ' + c.id));
    b.appendChild(document.createTextNode(c.label + (c.id === 'oracle' ? ' (ideal, reference)' : '')));
    var st = el('span', 'sr-steady', ''); b.appendChild(st);
    b.addEventListener('click', function () { selectCtrl(c.id); });
    legendItems[c.id] = { btn: b, steady: st }; legend.appendChild(b);
  });
  charts.appendChild(legend);
  var row = el('div', 'sr-chart-row');
  function chartBlock(title, symbol) {
    var d = el('div'); var t = el('div', 'sr-chart-title', title); sym(t, symbol); d.appendChild(t);
    var cv = el('canvas', 'sr-chart'); d.appendChild(cv); row.appendChild(d);
    return cv;
  }
  var cvRms = chartBlock('Residual RMS [nm], log scale', 'σₖ');
  var cvStr = chartBlock('Strehl, 790 nm', 'Sₖ');
  charts.appendChild(row);
  var tip = el('div', 'sr-tip'); charts.appendChild(tip);
  var readout = el('p', 'sr-readout', ' ');
  charts.appendChild(readout);
  root.appendChild(charts);

  // ------------------------------------------------------------------ data loading
  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script'); s.src = src; s.async = true;
      s.onload = resolve; s.onerror = function () { reject(new Error('cannot load ' + src)); };
      document.head.appendChild(s);
    });
  }
  function loadImage(src) {
    return new Promise(function (resolve, reject) {
      var im = new Image();
      im.onload = function () { (im.decode ? im.decode().catch(function () {}) : Promise.resolve()).then(function () { resolve(im); }); };
      im.onerror = function () { reject(new Error('cannot load ' + src)); };
      im.src = src;
    });
  }
  function load(cfg) {
    if (store[cfg]) return store[cfg].promise;
    var dir = BASE + cfg + '/';
    var entry = { meta: null };
    entry.promise = loadScript(dir + 'meta.js').then(function () {
      entry.meta = (window.SAMPLERUN_DATA || {})[cfg];
      if (!entry.meta) throw new Error('no data for ' + cfg);
      var files = ['turb.png'];
      CTRLS.forEach(function (c) { files.push('dm_' + c.id + '.png', 'res_' + c.id + '.png', 'psf_' + c.id + '.png'); });
      return Promise.all(files.map(function (f) { return loadImage(dir + f); }));
    }).then(function () { return entry.meta; });
    store[cfg] = entry;
    return entry.promise;
  }
  function meta() { return store[state.cfg] && store[state.cfg].meta; }
  function ctrlMeta(m, id) { for (var i = 0; i < m.controllers.length; i++) if (m.controllers[i].id === id) return m.controllers[i]; return null; }

  // ------------------------------------------------------------------ rendering: images and text
  function setSprite(p, url, j, m, size) {
    // frames of `size` px tiled cols x rows with a `gutter` px gap: scale so one frame fills the panel, then shift
    var cols = m.map.cols, rows = m.map.rows, g = m.gutter || 0, r = Math.floor(j / cols), c = j % cols;
    var W = cols * size + (cols - 1) * g, H = rows * size + (rows - 1) * g;
    if (p.url !== url) { p.img.style.backgroundImage = 'url("' + url + '")'; p.url = url; p.img.style.backgroundSize = (W / size * 100) + '% ' + (H / size * 100) + '%'; }
    p.img.style.backgroundPosition = (c * (size + g) / (W - size) * 100) + '% ' + (r * (size + g) / (H - size) * 100) + '%';
  }
  function gradient(lut) {
    var stops = [];
    for (var i = 0; i <= 10; i++) stops.push(lut[1 + Math.round(i * 254 / 10)] + ' ' + (i * 10) + '%');
    return 'linear-gradient(90deg, ' + stops.join(', ') + ')';
  }
  function renderScales(m) {
    SC.phase.bar.style.background = gradient(m.luts.div);
    SC.res.bar.style.background = gradient(m.luts.div);
    SC.psf.bar.style.background = gradient(m.luts.seq);
    var p = m.scales.phase_nm, r = m.scales.res_nm;
    SC.phase.t[0].textContent = '−' + p; SC.phase.t[1].textContent = '0'; SC.phase.t[2].textContent = '+' + p;
    SC.res.t[0].textContent = '−' + r; SC.res.t[1].textContent = '0'; SC.res.t[2].textContent = '+' + r;
    SC.psf.t[0].textContent = pow10neg(m.psf.decades); SC.psf.t[1].textContent = pow10neg(m.psf.decades / 2); SC.psf.t[2].textContent = '1';
  }
  function renderFrame() {
    var m = meta(); if (!m) return;
    var j = state.j, k = m.frames[j], t = k - m.k_on, on = k >= m.k_on;
    var c = ctrlMeta(m, state.ctrl), dir = BASE + state.cfg + '/';
    var lbl = CTRLS.filter(function (x) { return x.id === state.ctrl; })[0].label;
    setSprite(P.turb, dir + 'turb.png', j, m, m.map.size);
    setSprite(P.dm, dir + 'dm_' + state.ctrl + '.png', j, m, m.map.size);
    setSprite(P.res, dir + 'res_' + state.ctrl + '.png', j, m, m.map.size);
    setSprite(P.psf, dir + 'psf_' + state.ctrl + '.png', j, m, m.psf.size);
    P.dm.title.textContent = state.ctrl === 'oracle' ? 'Ideal DM fit' : 'DM correction';
    P.turb.val.textContent = on ? fmt(m.turb_rms[j], 0) + ' nm RMS' : 'turbulence off';
    P.dm.val.textContent = fmt(c.dm_rms[j], 0) + ' nm RMS';
    P.res.val.textContent = fmt(c.res_rms[j], 0) + ' nm RMS';
    P.psf.val.textContent = '';
    if (on) {
      P.psf.val.appendChild(document.createTextNode('long-exposure Strehl ' + fmt(c.le_strehl[j], 2) + ' '));
      P.psf.val.appendChild(el('span', 'sr-dim', '(' + (k - m.k_on + 1) + ' ms)'));
    } else {
      P.psf.val.appendChild(el('span', 'sr-dim', 'diffraction limited'));
    }
    P.turb.img.setAttribute('aria-label', 'Turbulence at frame ' + k + ': ' + P.turb.val.textContent);
    P.dm.img.setAttribute('aria-label', P.dm.title.textContent + ' for ' + lbl + ' at frame ' + k + ': ' + P.dm.val.textContent);
    P.res.img.setAttribute('aria-label', 'Residual wavefront for ' + lbl + ' at frame ' + k + ': ' + P.res.val.textContent);
    P.psf.img.setAttribute('aria-label', 'Star image for ' + lbl + ' at frame ' + k + ': ' + P.psf.val.textContent);
    range.value = j;
    var ft = 'frame ' + k + ' · t = ' + signed(t) + ' ms · ' + (on ? 'turbulence on for ' + (k - m.k_on + 1) + ' frame' + (k === m.k_on ? '' : 's') : 'turbulence off');
    frameTxt.textContent = ft;
    range.setAttribute('aria-valuetext', ft);
    var rms = [], str = [];
    m.controllers.forEach(function (cc) {
      var name = CTRLS.filter(function (x) { return x.id === cc.id; })[0].label;
      rms.push(name + ' ' + fmt(cc.rms[j], 0) + ' nm'); str.push(name + ' ' + fmt(cc.strehl[j], 2));
    });
    readout.textContent = 'Frame ' + k + ' (' + signed(t) + ' ms). Residual RMS: ' + rms.join(' · ') + '. Strehl: ' + str.join(' · ') + '.';
    drawCharts();
  }

  // ------------------------------------------------------------------ rendering: curves (canvas)
  var GEOM = { l: 44, r: 10, t: 10, b: 24 };
  var LOG_FLOOR = 1;                                 // nm: below this the residual is ~0 (turbulence off) and is not drawn
  function niceLog(v, up) {                          // nearest {1, 2, 5} x 10^d below (up = false) or above v
    var d = Math.floor(Math.log10(v)), c = [1, 2, 5, 10].map(function (f) { return f * Math.pow(10, d); });
    if (up) { for (var i = 0; i < c.length; i++) if (c[i] >= v - 1e-9) return c[i]; return c[3]; }
    for (var k = c.length - 1; k >= 0; k--) if (c[k] <= v + 1e-9) return c[k]; return c[0];
  }
  function chartScales(cv, m, key) {
    var w = cv.clientWidth, h = cv.clientHeight, ph = h - GEOM.t - GEOM.b;
    var ts = m.frames.map(function (k) { return k - m.k_on; });
    var x0 = ts[0], x1 = ts[ts.length - 1];
    var S = { w: w, h: h, ts: ts, x0: x0, x1: x1, log: key === 'rms',
              X: function (t) { return GEOM.l + (t - x0) / (x1 - x0) * (w - GEOM.l - GEOM.r); } };
    if (!S.log) {                                    // Strehl: linear 0-1
      S.ymin = 0; S.ymax = 1; S.ticks = [0, 0.25, 0.5, 0.75, 1];
      S.Y = function (v) { return GEOM.t + (1 - v / S.ymax) * ph; };
      return S;
    }
    var lo = Infinity, hi = 0;                       // residual RMS: log scale (spike at the onset and ~30 nm both readable)
    m.controllers.forEach(function (c) { c.rms.forEach(function (v) { if (v != null && v >= LOG_FLOOR) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }); });
    S.ymin = niceLog(lo, false); S.ymax = niceLog(hi, true);
    var a = Math.log10(S.ymin), b = Math.log10(S.ymax), ticks = [];
    for (var d = Math.floor(a); d <= Math.ceil(b); d++) [1, 2, 5].forEach(function (f) {
      var v = f * Math.pow(10, d); if (v >= S.ymin - 1e-9 && v <= S.ymax + 1e-9) ticks.push(v);
    });
    if (ticks.length > 6) ticks = ticks.filter(function (v) { var r = v / Math.pow(10, Math.floor(Math.log10(v) + 1e-9)); return Math.abs(r - 1) < 1e-9 || v === S.ymin || v === S.ymax; });
    S.ticks = ticks;
    S.Y = function (v) { return GEOM.t + (1 - (Math.log10(v) - a) / (b - a)) * ph; };
    return S;
  }
  function prep(cv) {
    var dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    var ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    return ctx;
  }
  function seriesColor(id) { return cssVar('--sr-' + id); }
  function drawChart(cv, key) {
    var m = meta(); if (!m || !cv.clientWidth) return;
    var ctx = prep(cv), S = chartScales(cv, m, key);
    var ink = cssVar('--muted'), line = cssVar('--border'), text = cssVar('--text'), surf = cssVar('--bg');
    var font = getComputedStyle(document.body).fontFamily;
    ctx.font = '11px ' + font; ctx.lineWidth = 1;
    // grid + y ticks (hairline, solid)
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    S.ticks.forEach(function (v) {
      var y = Math.round(S.Y(v)) + 0.5;
      ctx.strokeStyle = line; ctx.beginPath(); ctx.moveTo(GEOM.l, y); ctx.lineTo(S.w - GEOM.r, y); ctx.stroke();
      ctx.fillStyle = ink; ctx.fillText(S.log ? String(Math.round(v)) : String(+v.toFixed(2)), GEOM.l - 6, y);
    });
    // x ticks
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (var t = Math.ceil(S.x0 / 10) * 10; t <= S.x1; t += 10) {
      ctx.fillStyle = ink; ctx.fillText(t + (t === 40 ? ' ms' : ''), S.X(t), S.h - GEOM.b + 6);
    }
    // turbulence onset
    var xo = Math.round(S.X(0)) + 0.5;
    ctx.strokeStyle = ink; ctx.globalAlpha = 0.6; ctx.beginPath(); ctx.moveTo(xo, GEOM.t); ctx.lineTo(xo, S.h - GEOM.b); ctx.stroke(); ctx.globalAlpha = 1;
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    var lab = 'turbulence on';
    if (xo + 4 + ctx.measureText(lab).width > S.w - GEOM.r) lab = 'on';
    ctx.save(); ctx.lineWidth = 4; ctx.lineJoin = 'round'; ctx.strokeStyle = surf; ctx.strokeText(lab, xo + 4, GEOM.t);
    ctx.fillStyle = ink; ctx.fillText(lab, xo + 4, GEOM.t); ctx.restore();
    // series: others first, selected last
    var order = CTRLS.filter(function (c) { return c.id !== state.ctrl; }).concat(CTRLS.filter(function (c) { return c.id === state.ctrl; }));
    order.forEach(function (c) {
      var cm = ctrlMeta(m, c.id), vals = key === 'strehl' ? cm.strehl : cm.rms;
      ctx.save();
      ctx.globalAlpha = c.id === state.ctrl ? 1 : 0.42;
      ctx.strokeStyle = seriesColor(c.id); ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.setLineDash(c.dash);
      ctx.beginPath(); var pen = false;
      for (var i = 0; i < vals.length; i++) {
        if (vals[i] == null || (S.log && !(vals[i] >= LOG_FLOOR))) { pen = false; continue; }   // log scale: no point at ~0
        var px = S.X(S.ts[i]), py = S.Y(Math.min(vals[i], S.ymax));
        if (pen) ctx.lineTo(px, py); else { ctx.moveTo(px, py); pen = true; }
      }
      ctx.stroke(); ctx.restore();
    });
    // cursor (current frame) and hover crosshair
    function vline(i, alpha) {
      var x = Math.round(S.X(S.ts[i])) + 0.5;
      ctx.save(); ctx.globalAlpha = alpha; ctx.strokeStyle = text; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, GEOM.t); ctx.lineTo(x, S.h - GEOM.b); ctx.stroke(); ctx.restore();
    }
    if (state.hover != null && state.hover !== state.j) vline(state.hover, 0.3);
    vline(state.j, 0.7);
    order.forEach(function (c) {
      var cm = ctrlMeta(m, c.id), v = (key === 'strehl' ? cm.strehl : cm.rms)[state.j];
      if (v == null || (S.log && !(v >= LOG_FLOOR))) return;
      var x = S.X(S.ts[state.j]), y = S.Y(Math.min(v, S.ymax));
      ctx.save(); ctx.globalAlpha = c.id === state.ctrl ? 1 : 0.6;
      ctx.beginPath(); ctx.arc(x, y, 6, 0, 2 * Math.PI); ctx.fillStyle = surf; ctx.fill();          // 2px surface ring
      ctx.beginPath(); ctx.arc(x, y, 4, 0, 2 * Math.PI); ctx.fillStyle = seriesColor(c.id); ctx.fill();
      ctx.restore();
    });
  }
  function drawCharts() { drawChart(cvRms, 'rms'); drawChart(cvStr, 'strehl'); }

  // hover tooltip + click/drag to scrub
  function frameAt(cv, clientX) {
    var m = meta(); if (!m) return null;
    var S = chartScales(cv, m, 'rms'), r = cv.getBoundingClientRect();
    var t = S.x0 + (clientX - r.left - GEOM.l) / (S.w - GEOM.l - GEOM.r) * (S.x1 - S.x0);
    var j = Math.round(t - S.x0);
    return Math.max(0, Math.min(m.frames.length - 1, j));
  }
  function showTip(cv, evt, j) {
    var m = meta(); if (!m) return;
    tip.textContent = '';
    var k = m.frames[j];
    tip.appendChild(el('div', 'sr-tip-head', 'frame ' + k + ' · t = ' + signed(k - m.k_on) + ' ms'));
    var isStr = cv === cvStr;
    CTRLS.forEach(function (c) {
      var cm = ctrlMeta(m, c.id), v = (isStr ? cm.strehl : cm.rms)[j];
      var r = el('div', 'sr-tip-row'); r.appendChild(el('span', 'sr-key ' + c.id));
      r.appendChild(el('b', null, isStr ? fmt(v, 2) : fmt(v, 0) + ' nm'));
      r.appendChild(el('span', null, c.label)); tip.appendChild(r);
    });
    tip.style.display = 'block';
    var host = charts.getBoundingClientRect(), x = evt.clientX - host.left + 14, y = evt.clientY - host.top + 10;
    if (x + tip.offsetWidth > host.width) x = evt.clientX - host.left - tip.offsetWidth - 14;
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  }
  [cvRms, cvStr].forEach(function (cv) {
    var dragging = false;
    cv.addEventListener('pointermove', function (e) {
      var j = frameAt(cv, e.clientX); if (j == null) return;
      if (dragging) { setFrame(j); }
      state.hover = j; drawCharts(); showTip(cv, e, j);
    });
    cv.addEventListener('pointerleave', function () { state.hover = null; tip.style.display = 'none'; drawCharts(); });
    cv.addEventListener('pointerdown', function (e) {
      var j = frameAt(cv, e.clientX); if (j == null) return;
      dragging = true; cv.setPointerCapture(e.pointerId); pause(); setFrame(j);
    });
    cv.addEventListener('pointerup', function () { dragging = false; });
    cv.addEventListener('pointercancel', function () { dragging = false; });
  });

  // ------------------------------------------------------------------ state changes
  function syncButtons() {
    CONFIGS.forEach(function (c) { runBtns[c].setAttribute('aria-pressed', String(c === state.cfg)); });
    CTRLS.forEach(function (c) {
      ctrlBtns[c.id].setAttribute('aria-pressed', String(c.id === state.ctrl));
      legendItems[c.id].btn.setAttribute('aria-pressed', String(c.id === state.ctrl));
    });
    SPEEDS.forEach(function (sp) { speedBtns[sp].setAttribute('aria-pressed', String(sp === state.speed)); });
    toggle.textContent = '';
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 14 14');
    var path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', state.playing ? 'M2 1h3.5v12H2zM8.5 1H12v12H8.5z' : 'M3 1l10 6-10 6z');
    svg.appendChild(path); toggle.appendChild(svg);
    toggle.setAttribute('aria-label', state.playing ? 'Pause' : 'Play');
  }
  function renderLegend(m) {
    m.controllers.forEach(function (c) {
      if (legendItems[c.id]) legendItems[c.id].steady.textContent = fmt(c.steady.rms, 1) + ' nm · S ' + fmt(c.steady.strehl, 2);
    });
  }
  function setFrame(j) { state.j = j; renderFrame(); }
  function selectCtrl(id) { state.ctrl = id; syncButtons(); renderFrame(); }
  function selectConfig(cfg) {
    state.cfg = cfg; syncButtons();
    root.classList.add('is-loading'); loading.style.display = '';
    loading.textContent = 'Loading the run…';
    load(cfg).then(function (m) {
      if (state.cfg !== cfg) return;
      root.classList.remove('is-loading'); loading.style.display = 'none';
      range.max = m.frames.length - 1;
      if (state.j > m.frames.length - 1) state.j = 0;
      renderScales(m); renderLegend(m); renderFrame();
      maybeAutoplay();
    }).catch(function (err) {
      loading.textContent = 'The data of this run could not be loaded (' + err.message + ').';
    });
  }

  // ------------------------------------------------------------------ playback
  var raf = null, last = 0, acc = 0;
  function tick(now) {
    if (!state.playing) { raf = null; return; }
    var m = meta();
    if (m && state.visible) {
      acc += now - (last || now);
      var dt = 1000 / (BASE_FPS * state.speed);
      if (acc >= dt) {
        acc %= dt;
        setFrame((state.j + 1) % m.frames.length);
      }
    }
    last = now; raf = requestAnimationFrame(tick);
  }
  function startPlay() { if (state.playing) return; state.playing = true; last = 0; acc = 0; syncButtons(); if (!raf) raf = requestAnimationFrame(tick); }
  function pause() { if (!state.playing) return; state.playing = false; syncButtons(); }
  function maybeAutoplay() {
    if (state.autoplayed || reduceMotion || !state.visible || !meta()) return;
    state.autoplayed = true; startPlay();
  }
  toggle.addEventListener('click', function () { if (state.playing) pause(); else startPlay(); });
  range.addEventListener('input', function () { pause(); setFrame(parseInt(range.value, 10)); });
  root.addEventListener('keydown', function (e) {
    var tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input') return;                                   // the slider handles its own keys
    var m = meta(); if (!m) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault(); pause();
      var d = e.key === 'ArrowRight' ? 1 : -1;
      setFrame((state.j + d + m.frames.length) % m.frames.length);
    } else if (e.key === ' ' && tag !== 'button') {
      e.preventDefault(); if (state.playing) pause(); else startPlay();
    }
  });

  // ------------------------------------------------------------------ lazy loading, visibility, theme, resize
  syncButtons();
  var started = false;
  function startLoading() { if (started) return; started = true; selectConfig(state.cfg); }
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; })) startLoading(); },
      { rootMargin: '600px 0px' }).observe(root);
    new IntersectionObserver(function (es) {
      state.visible = es.some(function (e) { return e.isIntersecting; });
      if (state.visible) maybeAutoplay();
    }, { threshold: 0.35 }).observe(root);
  } else {
    state.visible = true; startLoading();
  }
  new MutationObserver(drawCharts).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  if ('ResizeObserver' in window) new ResizeObserver(function () { drawCharts(); }).observe(row);
  else window.addEventListener('resize', drawCharts);
})();
