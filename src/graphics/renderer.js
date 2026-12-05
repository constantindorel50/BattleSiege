/* ==========================================================================
   renderer.js — procedural "hand-drawn" comic fantasy art + skeletal animation
   Exposes: window.KTD.Renderer      (all drawing uses 1280x720 logical coordinates;
   call KTD.stage.begin() each frame first so devicePixelRatio is handled).

   ART DIRECTION
   · Bold dark ink outlines (#1b1410, 2–3.5px) on every shape
   · 3-tone cel shading: base / violet-tinted shadow (bottom-right) / warm highlight (top-left)
     — the light direction is kept constant even on rotated or mirrored limbs
   · Soft ground shadows offset to the bottom-right
   · Articulated rigs: head, torso, weapon arm, shield arm, legs, cape — sine-driven poses
     for IDLE / WALK / ATTACK / HIT / DEATH

   ENTITY CONTRACTS (what main.js passes in)
     enemy : { type, x, y, dir:±1, anim:'IDLE'|'WALK'|'ATTACK'|'HIT'|'DEATH', t (anim seconds),
               atk (0..1 attack progress), flash (0..1), death (0..1), hp, maxHp, scale, id,
               slow, burn, poison, flying, phase (bosses 1..3), boss }
     soldier: { kind, x, y, dir, anim, t, atk, flash, death, hp, maxHp, id, tier }
     tower : { type:'archer'|'barracks'|'mage'|'artillery', tier:1..4, spec:'a'|'b' (tier 4),
               x, y, aim (radians), fire (0..1 recoil/cast pulse), door (0..1), build (0..1), id, sel }
     level : { biome:'grassland'|'desert'|'tundra'|'swamp'|'volcano', seed, paths:[[{x,y}..]],
               slots:[{x,y}], water:[{x,y,rx,ry}]?, decor:[{t,x,y,s}]? }
   ========================================================================== */
(function () {
  'use strict';
  var KTD = window.KTD = window.KTD || {};

  var INK = '#1b1410', TAU = Math.PI * 2, PI = Math.PI;
  var sin = Math.sin, cos = Math.cos, abs = Math.abs, min = Math.min, max = Math.max, floor = Math.floor, sqrt = Math.sqrt;
  var Q = { flash: 0, detail: 2, tint: null };               // per-draw state

  /* ------------------------------------------------------------ colour utils */
  function h2r(h) {
    if (h.length === 4) h = '#' + h[1] + h[1] + h[2] + h[2] + h[3] + h[3];
    return [parseInt(h.substr(1, 2), 16), parseInt(h.substr(3, 2), 16), parseInt(h.substr(5, 2), 16)];
  }
  function r2h(r) {
    function p(v) { v = max(0, min(255, Math.round(v))); return (v < 16 ? '0' : '') + v.toString(16); }
    return '#' + p(r[0]) + p(r[1]) + p(r[2]);
  }
  var mixCache = {};
  function mix(a, b, t) {
    var k = a + b + ((t * 100) | 0), v = mixCache[k]; if (v) return v;
    var A = h2r(a), B = h2r(b);
    v = mixCache[k] = r2h([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]); return v;
  }
  var toneCache = {};
  function tones(base) {
    var t = toneCache[base]; if (t) return t;
    return toneCache[base] = { base: base, dark: mix(mix(base, '#2a1838', 0.42), '#000000', 0.08), hi: mix(base, '#fff3c4', 0.42), deep: mix(base, '#120a1a', 0.7) };
  }

  /* ------------------------------------------------------------ cel shading */
  var lightVec = { x: 0, y: 0 };
  function localLight(c, o) {                 // world (-1,-1) direction expressed in the current local space
    var m = c.getTransform(), det = m.a * m.d - m.b * m.c || 1e-6, S = sqrt(abs(det)), wx = -o * S, wy = -o * S;
    lightVec.x = (m.d * wx - m.c * wy) / det; lightVec.y = (-m.b * wx + m.a * wy) / det; return lightVec;
  }
  var BIG = 6000;
  function cel(c, path, base, lw, o) {
    var T = tones(base), f = Q.flash, b = T.base, d = T.dark, h = T.hi;
    if (Q.tint) { b = mix(b, Q.tint.c, Q.tint.a); d = mix(d, Q.tint.c, Q.tint.a * 0.7); h = mix(h, Q.tint.c, Q.tint.a * 0.5); }
    if (f > 0) { b = mix(b, '#ffffff', f); d = mix(d, '#ffffff', f * 0.9); h = mix(h, '#ffffff', f); }
    o = o || 2.4;
    c.beginPath(); path(c); c.fillStyle = d; c.fill();
    if (Q.detail > 0) {
      c.save(); c.clip();
      var L = localLight(c, o * 0.8), lx = L.x, ly = L.y;
      c.translate(lx, ly); c.beginPath(); path(c); c.fillStyle = b; c.fill();      // shifted base leaves a shadow crescent bottom-right
      if (Q.detail > 1) {
        c.translate(-lx * 1.9, -ly * 1.9);                                           // highlight crescent top-left
        c.beginPath(); c.rect(-BIG, -BIG, BIG * 2, BIG * 2); path(c); c.fillStyle = h; c.fill('evenodd');
      }
      c.restore();
    } else { c.beginPath(); path(c); c.fillStyle = b; c.fill(); }
    c.beginPath(); path(c); c.lineWidth = lw || 2.4; c.strokeStyle = INK; c.lineJoin = 'round'; c.lineCap = 'round'; c.stroke();
  }
  /* shape path factories */
  function pEll(x, y, rx, ry, rot) { rot = rot || 0; return function (c) { c.moveTo(x + cos(rot) * rx, y + sin(rot) * rx); c.ellipse(x, y, rx, ry, rot, 0, TAU); }; }
  function pRR(x, y, w, h, r) {
    r = min(r, abs(w) / 2, abs(h) / 2);
    return function (c) {
      c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.quadraticCurveTo(x + w, y, x + w, y + r); c.lineTo(x + w, y + h - r); c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      c.lineTo(x + r, y + h); c.quadraticCurveTo(x, y + h, x, y + h - r); c.lineTo(x, y + r); c.quadraticCurveTo(x, y, x + r, y); c.closePath();
    };
  }
  function pPoly(pts) { return function (c) { c.moveTo(pts[0], pts[1]); for (var i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.closePath(); }; }
  function pBlob(pts) {      // smooth closed curve through points (quadratic midpoints)
    return function (c) {
      var n = pts.length / 2, i, x0 = (pts[0] + pts[n * 2 - 2]) / 2, y0 = (pts[1] + pts[n * 2 - 1]) / 2;
      c.moveTo(x0, y0);
      for (i = 0; i < n; i++) { var j = (i + 1) % n; c.quadraticCurveTo(pts[i * 2], pts[i * 2 + 1], (pts[i * 2] + pts[j * 2]) / 2, (pts[i * 2 + 1] + pts[j * 2 + 1]) / 2); }
      c.closePath();
    };
  }
  function E(c, x, y, rx, ry, col, lw, rot) { cel(c, pEll(x, y, rx, ry, rot), col, lw); }
  function R(c, x, y, w, h, r, col, lw) { cel(c, pRR(x, y, w, h, r), col, lw); }
  function P(c, pts, col, lw) { cel(c, pPoly(pts), col, lw); }
  function B(c, pts, col, lw) { cel(c, pBlob(pts), col, lw); }

  /* thick inked capsule limb with a highlight and shade stroke */
  function limb(c, x1, y1, x2, y2, w, col) {
    var T = tones(col), f = Q.flash, b = T.base, d = T.dark, h = T.hi;
    if (Q.tint) { b = mix(b, Q.tint.c, Q.tint.a); d = mix(d, Q.tint.c, Q.tint.a * 0.7); h = mix(h, Q.tint.c, Q.tint.a * 0.5); }
    if (f > 0) { b = mix(b, '#fff', f); d = mix(d, '#fff', f); h = mix(h, '#fff', f); }
    var L = localLight(c, w * 0.22), lx = L.x, ly = L.y;
    c.lineCap = 'round'; c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2);
    c.lineWidth = w + 4.4; c.strokeStyle = INK; c.stroke();
    c.lineWidth = w; c.strokeStyle = d; c.stroke();
    c.beginPath(); c.moveTo(x1 + lx, y1 + ly); c.lineTo(x2 + lx, y2 + ly); c.lineWidth = w * 0.78; c.strokeStyle = b; c.stroke();
    if (Q.detail > 1) { c.beginPath(); c.moveTo(x1 + lx * 1.8, y1 + ly * 1.8); c.lineTo(x2 + lx * 1.8, y2 + ly * 1.8); c.lineWidth = max(1, w * 0.2); c.strokeStyle = h; c.stroke(); }
  }
  function ink(c, w) { c.lineWidth = w || 2.4; c.strokeStyle = INK; c.lineJoin = 'round'; c.lineCap = 'round'; }
  function strokeCurve(c, pts, w, col) {            // inked polyline with round joins
    c.beginPath(); c.moveTo(pts[0], pts[1]); for (var i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
    c.lineJoin = 'round'; c.lineCap = 'round'; c.lineWidth = w + 3; c.strokeStyle = INK; c.stroke();
    c.lineWidth = w; c.strokeStyle = col; c.stroke();
  }
  function groundShadow(c, x, y, rx, ry, a) {         // soft, offset to the bottom-right
    c.save(); c.globalAlpha = (a == null ? 0.32 : a) * (c.globalAlpha);
    c.fillStyle = '#0c0806'; c.beginPath(); c.ellipse(x + rx * 0.22, y + ry * 0.25, rx, ry, 0, 0, TAU); c.fill(); c.restore();
  }
  function rng(seed) { var a = seed >>> 0; return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function ease(t) { return t * t * (3 - 2 * t); }
  function eyes(c, x, y, s, col, look) {              // comic eyes with pupils
    c.fillStyle = col || '#fff'; ink(c, 1.4);
    [[-s, 0], [s, 0]].forEach(function (o) { c.beginPath(); c.ellipse(x + o[0], y, s * 0.78, s * 0.95, 0, 0, TAU); c.fill(); c.stroke(); });
    c.fillStyle = INK; [[-s, 0], [s, 0]].forEach(function (o) { c.beginPath(); c.arc(x + o[0] + (look || 0.35) * s * 0.4, y + s * 0.1, s * 0.38, 0, TAU); c.fill(); });
  }

  /* ======================================================= PARTICLES & JUICE */
  var parts = [], texts = [], decals = [], rings = [];
  var MAXP = 1100;
  function P_(o) { if (parts.length < MAXP) parts.push(o); return o; }

  var fx = {
    emit: function (type, x, y, o) {
      o = o || {}; var n, i, a, s, hi = Q.detail > 0 ? 1 : 0.5;
      switch (type) {
        case 'blood':
          n = ((o.n || 8) * hi) | 0;
          for (i = 0; i < n; i++) { a = (o.dir ? (o.dir > 0 ? -0.6 : PI + 0.6) : -PI / 2) + (Math.random() - 0.5) * 2.2; s = 60 + Math.random() * 150;
            P_({ k: 'drop', x: x, y: y, vx: cos(a) * s, vy: sin(a) * s - 40, g: 520, life: 0.45 + Math.random() * 0.4, max: 0.85, size: 1.6 + Math.random() * 2.2, c: o.color || (Math.random() < 0.5 ? '#a3201c' : '#6e1411'), land: true }); }
          break;
        case 'dust':
          n = ((o.n || 6) * hi) | 0;
          for (i = 0; i < n; i++) P_({ k: 'puff', x: x + (Math.random() - 0.5) * 14, y: y + Math.random() * 4, vx: (Math.random() - 0.5) * 40, vy: -8 - Math.random() * 20, g: -6, life: 0.5 + Math.random() * 0.4, max: 0.9, size: 4 + Math.random() * 6, grow: 22, c: o.color || '#b5a583', a: 0.55 });
          break;
        case 'spark':
          n = ((o.n || 8) * hi) | 0;
          for (i = 0; i < n; i++) { a = Math.random() * TAU; s = 90 + Math.random() * 200;
            P_({ k: 'spark', x: x, y: y, vx: cos(a) * s, vy: sin(a) * s, g: 300, life: 0.18 + Math.random() * 0.25, max: 0.43, size: 1.5 + Math.random() * 1.5, c: o.color || '#ffe38a' }); }
          break;
        case 'magic':
          n = ((o.n || 10) * hi) | 0;
          for (i = 0; i < n; i++) { a = Math.random() * TAU; s = 20 + Math.random() * 90;
            P_({ k: 'glow', x: x + (Math.random() - 0.5) * (o.r || 8), y: y + (Math.random() - 0.5) * (o.r || 8), vx: cos(a) * s, vy: sin(a) * s - (o.rise || 20), g: -30, life: 0.45 + Math.random() * 0.5, max: 0.95, size: 2 + Math.random() * 3.5, c: o.color || '#8fd0ff' }); }
          break;
        case 'smoke':
          n = ((o.n || 4) * hi) | 0;
          for (i = 0; i < n; i++) P_({ k: 'puff', x: x + (Math.random() - 0.5) * 10, y: y, vx: (Math.random() - 0.5) * 24 + (o.wind || 8), vy: -24 - Math.random() * 24, g: -8, life: 0.9 + Math.random() * 0.6, max: 1.5, size: 5 + Math.random() * 5, grow: 18, c: o.color || '#4a4540', a: 0.6 });
          break;
        case 'ice':
          n = ((o.n || 8) * hi) | 0;
          for (i = 0; i < n; i++) { a = Math.random() * TAU; s = 50 + Math.random() * 130;
            P_({ k: 'shard', x: x, y: y, vx: cos(a) * s, vy: sin(a) * s - 60, g: 420, life: 0.5 + Math.random() * 0.3, max: 0.8, size: 3 + Math.random() * 3, c: '#cfeeff', rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 14 }); }
          break;
        case 'leaf':
          n = o.n || 4;
          for (i = 0; i < n; i++) P_({ k: 'leaf', x: x + (Math.random() - 0.5) * 20, y: y, vx: (Math.random() - 0.5) * 50, vy: -20 - Math.random() * 40, g: 60, life: 0.9 + Math.random() * 0.5, max: 1.4, size: 3 + Math.random() * 2, c: o.color || '#6fae3a', rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 8 });
          break;
        case 'heal':
          n = o.n || 5;
          for (i = 0; i < n; i++) P_({ k: 'plus', x: x + (Math.random() - 0.5) * 24, y: y + Math.random() * 6, vx: 0, vy: -30 - Math.random() * 20, g: 0, life: 0.8 + Math.random() * 0.4, max: 1.2, size: 3 + Math.random() * 1.5, c: '#6bff9a' });
          break;
        case 'poison':
          n = o.n || 3;
          for (i = 0; i < n; i++) P_({ k: 'bubble', x: x + (Math.random() - 0.5) * 16, y: y, vx: (Math.random() - 0.5) * 12, vy: -18 - Math.random() * 18, g: -4, life: 0.6 + Math.random() * 0.4, max: 1, size: 2 + Math.random() * 2.5, c: '#9be04a' });
          break;
        case 'fire':
          n = ((o.n || 4) * hi) | 0;
          for (i = 0; i < n; i++) P_({ k: 'glow', x: x + (Math.random() - 0.5) * 8, y: y, vx: (Math.random() - 0.5) * 24, vy: -40 - Math.random() * 40, g: -40, life: 0.3 + Math.random() * 0.3, max: 0.6, size: 3 + Math.random() * 3, c: Math.random() < 0.5 ? '#ff9a2a' : '#ffd24a' });
          break;
        case 'coin':
          P_({ k: 'coin', x: x, y: y, vx: (Math.random() - 0.5) * 40, vy: -150, g: 480, life: 0.9, max: 0.9, size: 5, c: '#ffd23f', t: Math.random() * 6 });
          break;
        case 'explosion': {
          var R_ = o.r || 40, k = R_ / 40;
          rings.push({ x: x, y: y, r: R_ * 0.2, R: R_ * 1.35, life: 0.35, max: 0.35, c: o.color || '#ffe9a8' });
          P_({ k: 'flash', x: x, y: y, vx: 0, vy: 0, g: 0, life: 0.14, max: 0.14, size: R_ * 0.95, c: '#fff6c8' });
          n = ((10 + R_ / 6) * hi) | 0;
          for (i = 0; i < n; i++) { a = Math.random() * TAU; s = (30 + Math.random() * 120) * k;
            P_({ k: 'fireball', x: x + cos(a) * R_ * 0.2, y: y + sin(a) * R_ * 0.2 * 0.7, vx: cos(a) * s, vy: sin(a) * s * 0.7 - 20, g: -30, life: 0.35 + Math.random() * 0.35, max: 0.7, size: (8 + Math.random() * 10) * k, c: '#ff8a1f', a: 0.95 }); }
          n = ((8 + R_ / 8) * hi) | 0;
          for (i = 0; i < n; i++) { a = Math.random() * TAU; s = (20 + Math.random() * 70) * k;
            P_({ k: 'puff', x: x, y: y, vx: cos(a) * s, vy: sin(a) * s * 0.6 - 30, g: -14, life: 0.8 + Math.random() * 0.7, max: 1.5, size: (8 + Math.random() * 8) * k, grow: 22 * k, c: '#3d3732', a: 0.75 }); }
          n = ((7 + R_ / 10) * hi) | 0;
          for (i = 0; i < n; i++) { a = -PI * Math.random(); s = (120 + Math.random() * 220) * k;
            P_({ k: 'chunk', x: x, y: y, vx: cos(a) * s, vy: sin(a) * s, g: 700, life: 0.6 + Math.random() * 0.4, max: 1, size: 2 + Math.random() * 3, c: Math.random() < 0.5 ? '#5a4a3a' : '#8a7a5a', rot: 0, vr: (Math.random() - 0.5) * 18 }); }
          fx.emit('spark', x, y, { n: 10 });
          decals.push({ k: 'scorch', x: x, y: y, r: R_ * 0.8, life: 8, max: 8 });
          fx.shake = max(fx.shake || 0, min(9, R_ / 8));
          break; }
        case 'death':
          fx.emit('dust', x, y, { n: 8 }); fx.emit('blood', x, y - 8, { n: 6, color: o.color });
          break;
        case 'build':
          fx.emit('dust', x, y, { n: 12 }); for (i = 0; i < 6; i++) P_({ k: 'chunk', x: x + (Math.random() - 0.5) * 30, y: y - 6, vx: (Math.random() - 0.5) * 120, vy: -120 - Math.random() * 90, g: 600, life: 0.6, max: 0.6, size: 2 + Math.random() * 2, c: '#8d5e34', rot: 0, vr: 8 });
          break;
        case 'bolt':        // lightning arc between two points (instant)
          rings.push({ bolt: true, x: x, y: y, x2: o.x2, y2: o.y2, life: 0.18, max: 0.18, c: o.color || '#bfe6ff', seed: Math.random() * 999 });
          break;
      }
    },
    text: function (x, y, str, o) {
      o = o || {}; texts.push({ x: x, y: y, s: String(str), c: o.color || '#ffffff', size: o.size || 18, life: o.life || 0.95, max: o.life || 0.95, vy: o.vy || -46, crit: !!o.crit, dx: (Math.random() - 0.5) * 16 });
    },
    damage: function (x, y, n, o) { o = o || {}; fx.text(x, y, Math.round(n), { color: o.crit ? '#ffd23f' : o.magic ? '#b48cff' : o.color || '#ffffff', size: o.crit ? 24 : 17, crit: o.crit }); },
    gold: function (x, y, n) { fx.text(x, y, '+' + Math.round(n), { color: '#ffd23f', size: 18, vy: -54 }); fx.emit('coin', x, y - 6); },
    blood: function (x, y) { decals.push({ k: 'blood', x: x, y: y, r: 6 + Math.random() * 6, life: 6, max: 6, rot: Math.random() * TAU }); },
    shake: 0,
    update: function (dt) {
      var i, p;
      for (i = parts.length - 1; i >= 0; i--) {
        p = parts[i]; p.life -= dt;
        if (p.life <= 0) { if (p.land && p.k === 'drop' && Math.random() < 0.18) decals.push({ k: 'blood', x: p.x, y: p.y, r: 2 + Math.random() * 2.5, life: 4, max: 4, rot: Math.random() * TAU, c: p.c }); parts[i] = parts[parts.length - 1]; parts.pop(); continue; }
        p.vy += (p.g || 0) * dt; p.x += p.vx * dt; p.y += p.vy * dt;
        if (p.k === 'puff') { p.vx *= 1 - dt * 1.5; p.size += (p.grow || 0) * dt; }
        if (p.vr) p.rot += p.vr * dt;
      }
      for (i = texts.length - 1; i >= 0; i--) { p = texts[i]; p.life -= dt; p.y += p.vy * dt; p.vy *= 1 - dt * 2.4; if (p.life <= 0) texts.splice(i, 1); }
      for (i = decals.length - 1; i >= 0; i--) { decals[i].life -= dt; if (decals[i].life <= 0) decals.splice(i, 1); }
      for (i = rings.length - 1; i >= 0; i--) { rings[i].life -= dt; if (rings[i].life <= 0) rings.splice(i, 1); }
      if (fx.shake > 0) fx.shake = max(0, fx.shake - dt * 30);
      if (decals.length > 160) decals.splice(0, decals.length - 160);
    },
    clear: function () { parts.length = texts.length = decals.length = rings.length = 0; fx.shake = 0; },
    count: function () { return parts.length; },
    shakeOffset: function () { var s = fx.shake; return s > 0 ? { x: (Math.random() - 0.5) * s, y: (Math.random() - 0.5) * s } : { x: 0, y: 0 }; },

    drawDecals: function (c) {          // under units
      for (var i = 0; i < decals.length; i++) {
        var d = decals[i], a = min(1, d.life / (d.max * 0.5));
        c.save(); c.globalAlpha = a * (d.k === 'scorch' ? 0.5 : 0.55); c.translate(d.x, d.y);
        if (d.k === 'scorch') { var g = c.createRadialGradient(0, 0, 0, 0, 0, d.r); g.addColorStop(0, 'rgba(10,6,4,.9)'); g.addColorStop(0.6, 'rgba(25,15,8,.5)'); g.addColorStop(1, 'rgba(25,15,8,0)'); c.fillStyle = g; c.beginPath(); c.ellipse(0, 0, d.r, d.r * 0.6, 0, 0, TAU); c.fill(); }
        else { c.rotate(d.rot); c.fillStyle = d.c || '#7a1a16'; c.beginPath(); c.ellipse(0, 0, d.r, d.r * 0.55, 0, 0, TAU); c.fill(); c.beginPath(); c.arc(d.r * 0.9, d.r * 0.2, d.r * 0.25, 0, TAU); c.fill(); }
        c.restore();
      }
    },
    draw: function (c) {                // over units
      var i, p, t, a;
      for (i = 0; i < rings.length; i++) {
        p = rings[i]; t = 1 - p.life / p.max;
        if (p.bolt) { drawBolt(c, p.x, p.y, p.x2, p.y2, p.c, p.seed, 1 - t); continue; }
        c.save(); c.globalAlpha = (1 - t) * 0.85; c.strokeStyle = p.c; c.lineWidth = 5 * (1 - t) + 1; c.beginPath();
        c.ellipse(p.x, p.y, lerp(p.r, p.R, ease(t)), lerp(p.r, p.R, ease(t)) * 0.62, 0, 0, TAU); c.stroke(); c.restore();
      }
      for (i = 0; i < parts.length; i++) {
        p = parts[i]; t = p.life / p.max;
        switch (p.k) {
          case 'drop': c.globalAlpha = min(1, t * 2); c.fillStyle = p.c; c.beginPath(); c.arc(p.x, p.y, p.size, 0, TAU); c.fill(); break;
          case 'puff': c.globalAlpha = (p.a || 0.6) * t; c.fillStyle = p.c; c.beginPath(); c.arc(p.x, p.y, p.size, 0, TAU); c.fill(); break;
          case 'spark': c.globalAlpha = t; c.strokeStyle = p.c; c.lineWidth = p.size; c.lineCap = 'round'; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04); c.stroke(); break;
          case 'glow': c.globalCompositeOperation = 'lighter'; c.globalAlpha = t; c.fillStyle = p.c; c.beginPath(); c.arc(p.x, p.y, p.size * (0.6 + t * 0.6), 0, TAU); c.fill(); c.globalCompositeOperation = 'source-over'; break;
          case 'fireball': a = p.a * t; c.globalAlpha = a; c.fillStyle = t > 0.55 ? '#ffd45a' : t > 0.25 ? p.c : '#a83a12'; c.beginPath(); c.arc(p.x, p.y, p.size * (0.5 + t * 0.7), 0, TAU); c.fill(); break;
          case 'flash': c.globalCompositeOperation = 'lighter'; c.globalAlpha = t; c.fillStyle = p.c; c.beginPath(); c.arc(p.x, p.y, p.size * (1.2 - t * 0.4), 0, TAU); c.fill(); c.globalCompositeOperation = 'source-over'; break;
          case 'chunk': c.globalAlpha = min(1, t * 2); c.save(); c.translate(p.x, p.y); c.rotate(p.rot); c.fillStyle = p.c; c.strokeStyle = INK; c.lineWidth = 1; c.fillRect(-p.size, -p.size * 0.7, p.size * 2, p.size * 1.4); c.strokeRect(-p.size, -p.size * 0.7, p.size * 2, p.size * 1.4); c.restore(); break;
          case 'shard': c.globalAlpha = min(1, t * 2); c.save(); c.translate(p.x, p.y); c.rotate(p.rot); c.fillStyle = p.c; c.strokeStyle = INK; c.lineWidth = 1.2; c.beginPath(); c.moveTo(0, -p.size); c.lineTo(p.size * 0.6, p.size * 0.6); c.lineTo(-p.size * 0.6, p.size * 0.6); c.closePath(); c.fill(); c.stroke(); c.restore(); break;
          case 'leaf': c.globalAlpha = min(1, t * 2); c.save(); c.translate(p.x, p.y); c.rotate(p.rot); c.fillStyle = p.c; c.strokeStyle = INK; c.lineWidth = 1; c.beginPath(); c.ellipse(0, 0, p.size * 1.4, p.size * 0.7, 0, 0, TAU); c.fill(); c.stroke(); c.restore(); break;
          case 'plus': c.globalAlpha = min(1, t * 1.6); c.fillStyle = p.c; c.strokeStyle = INK; c.lineWidth = 1.2; c.save(); c.translate(p.x, p.y); c.beginPath(); var s = p.size; c.rect(-s * 0.35, -s, s * 0.7, s * 2); c.rect(-s, -s * 0.35, s * 2, s * 0.7); c.fill(); c.restore(); break;
          case 'bubble': c.globalAlpha = t * 0.9; c.strokeStyle = INK; c.lineWidth = 1; c.fillStyle = p.c; c.beginPath(); c.arc(p.x, p.y, p.size, 0, TAU); c.fill(); c.stroke(); break;
          case 'coin': c.globalAlpha = min(1, t * 2); c.save(); c.translate(p.x, p.y); c.scale(abs(cos(p.t + (1 - t) * 12)), 1); c.fillStyle = p.c; c.strokeStyle = INK; c.lineWidth = 1.4; c.beginPath(); c.arc(0, 0, p.size, 0, TAU); c.fill(); c.stroke(); c.restore(); break;
        }
      }
      c.globalAlpha = 1;
    },
    drawTexts: function (c) {
      var fam = "'Cinzel','Palatino Linotype',Palatino,Georgia,serif";
      c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
      for (var i = 0; i < texts.length; i++) {
        var p = texts[i], t = 1 - p.life / p.max, pop = t < 0.15 ? 0.5 + t / 0.15 * (p.crit ? 0.9 : 0.6) : 1 + (p.crit ? 0.1 : 0) * (1 - t);
        c.save(); c.globalAlpha = p.life < 0.3 ? p.life / 0.3 : 1; c.translate(p.x + p.dx * t, p.y); c.scale(pop, pop);
        c.font = '900 ' + p.size + 'px ' + fam; c.lineWidth = 4; c.strokeStyle = INK; c.strokeText(p.s, 0, 0); c.fillStyle = p.c; c.fillText(p.s, 0, 0); c.restore();
      }
    }
  };

  function drawBolt(c, x1, y1, x2, y2, col, seed, a) {
    var R = rng(seed | 0), n = 8, dx = x2 - x1, dy = y2 - y1, len = sqrt(dx * dx + dy * dy) || 1, nx = -dy / len, ny = dx / len, i, pts = [x1, y1];
    for (i = 1; i < n; i++) { var t = i / n, j = (R() - 0.5) * 22 * sin(t * PI); pts.push(x1 + dx * t + nx * j, y1 + dy * t + ny * j); }
    pts.push(x2, y2);
    c.save(); c.globalAlpha = a; c.globalCompositeOperation = 'lighter';
    c.lineJoin = 'round'; c.lineCap = 'round'; c.beginPath(); c.moveTo(pts[0], pts[1]); for (i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
    c.strokeStyle = col; c.lineWidth = 7; c.globalAlpha = a * 0.35; c.stroke(); c.globalAlpha = a; c.lineWidth = 2.6; c.strokeStyle = '#ffffff'; c.stroke(); c.restore();
  }

  /* soft lightning: the jagged path morphs smoothly between two random shapes at ~12 Hz (no per-frame re-roll, no shadowBlur), drawn as translucent strokes */
  function softBolt(c, x1, y1, x2, y2, col, tt, a, seed) {
    var k = tt * 12, s0 = Math.floor(k), f = k - s0; f = f * f * (3 - 2 * f);
    var R0 = rng((s0 + (seed | 0)) | 0), R1 = rng((s0 + 1 + (seed | 0)) | 0), n = 8, dx = x2 - x1, dy = y2 - y1, len = sqrt(dx * dx + dy * dy) || 1, nx = -dy / len, ny = dx / len, i, pts = [x1, y1];
    for (i = 1; i < n; i++) { var t = i / n, j = ((R0() - 0.5) * (1 - f) + (R1() - 0.5) * f) * 18 * sin(t * PI); pts.push(x1 + dx * t + nx * j, y1 + dy * t + ny * j); }
    pts.push(x2, y2);
    c.save(); c.globalCompositeOperation = 'lighter'; c.lineJoin = 'round'; c.lineCap = 'round'; c.beginPath(); c.moveTo(pts[0], pts[1]); for (i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
    c.strokeStyle = col; c.lineWidth = 6; c.globalAlpha = a * 0.22; c.stroke(); c.lineWidth = 2.2; c.strokeStyle = '#f2eaff'; c.globalAlpha = a * 0.7; c.stroke(); c.restore();
  }

  /* shared small helpers for later sections */
  var H = { INK: INK, TAU: TAU, PI: PI, Q: Q, mix: mix, tones: tones, cel: cel, pEll: pEll, pRR: pRR, pPoly: pPoly, pBlob: pBlob, E: E, R: R, P: P, B: B, limb: limb, ink: ink,
    strokeCurve: strokeCurve, groundShadow: groundShadow, rng: rng, lerp: lerp, clamp: clamp, ease: ease, eyes: eyes, fx: fx, drawBolt: drawBolt };

  /* ==========================================================================
     ARTICULATED HUMANOID RIG  (feet at y=0, ~42 units tall, faces +x)
     parts: back cape · legs (2-bone IK) · torso · head/helm · shield arm · weapon arm
     ========================================================================== */
  var timeNow = 0;
  function ik(c, hx, hy, fx, fy, w, col, bend) {          // 2-bone leg, knee bends forward
    var L = 8.6, dx = fx - hx, dy = fy - hy, d = sqrt(dx * dx + dy * dy) || 0.01;
    if (d > L * 2 - 0.1) { fx = hx + dx / d * (L * 2 - 0.1); fy = hy + dy / d * (L * 2 - 0.1); dx = fx - hx; dy = fy - hy; d = L * 2 - 0.1; }
    var h = sqrt(max(0, L * L - d * d / 4)) * (bend || 1), mx = hx + dx / 2, my = hy + dy / 2, kx = mx + (dy / d) * h, ky = my - (dx / d) * h;
    limb(c, hx, hy, kx, ky, w, col); limb(c, kx, ky, fx, fy, w * 0.92, col);
  }

  function poseOf(e, def, tt) {
    var anim = e.anim || 'IDLE', id = e.id || 0, ph = id * 1.37, spd = (e.speed || 40) / 40, p = { bob: 0, lean: 0, arm: 0.35, sh: 0.1, cape: 0, slash: 0, armPrev: 0, f: [-3.5, 0, 3.5, 0], dead: 0 };
    var w = tt * 7 * clamp(spd, 0.5, 2.2) + ph, atk = e.atk != null ? e.atk : (tt * 1.5 + ph) % 1;
    p.cape = sin(tt * 3 + ph) * 0.5;
    if (anim === 'WALK' || anim === 'HIT') {
      p.f = [sin(w) * 6.5, -max(0, cos(w)) * 3.8, sin(w + PI) * 6.5, -max(0, cos(w + PI)) * 3.8];
      p.bob = -abs(sin(w)) * 1.9; p.arm = 0.35 - sin(w) * 0.55; p.sh = 0.1 + sin(w) * 0.35; p.lean = 0.06; p.cape = sin(w * 0.5) * 0.9;
    } else if (anim === 'ATTACK') {
      var u = clamp(atk, 0, 1), a;
      if (u < 0.35) a = lerp(0.3, -1.9, ease(u / 0.35)); else if (u < 0.55) a = lerp(-1.9, 1.55, ease((u - 0.35) / 0.2)); else a = lerp(1.55, 0.3, ease((u - 0.55) / 0.45));
      p.arm = a; p.armPrev = u >= 0.35 && u < 0.7 ? -1.9 + (a + 1.9) * 0 : 0;
      p.slash = u > 0.36 && u < 0.72 ? 1 - (u - 0.36) / 0.36 : 0;
      p.slashFrom = lerp(-1.9, a, 0.0); p.lean = u < 0.35 ? -0.12 * (u / 0.35) : u < 0.6 ? 0.2 : 0.2 * (1 - (u - 0.6) / 0.4);
      p.f = [-5.5, 0, 5.5, 0]; p.bob = u > 0.35 && u < 0.6 ? 1.2 : 0; p.sh = 0.5 - sin(u * PI) * 0.3;
    } else {  // IDLE & DEATH base
      var br = sin(tt * 2.4 + ph); p.bob = br * 0.55; p.arm = 0.3 + br * 0.06; p.sh = 0.12 - br * 0.05;
    }
    if (anim === 'HIT') p.lean = -0.22;
    return p;
  }

  function weaponDraw(c, kind, S, len) {                 // origin at hand, blade points up (-y)
    var steel = S.weaponCol || '#d3dbe0', wood = '#7a4f2a', gold = '#c9992e';
    switch (kind) {
      case 'sword': case 'scimitar':
        R(c, -1.4, -1, 2.8, 5.5, 1, wood, 1.6); R(c, -4.8, -3.2, 9.6, 2.6, 1.2, gold, 1.8);
        if (kind === 'scimitar') cel(c, function (k) { k.moveTo(-2, -3.2); k.quadraticCurveTo(-3.4, -len * 0.7, 3.5, -len - 3); k.quadraticCurveTo(3.8, -len * 0.5, 2.2, -3.2); k.closePath(); }, steel, 2);
        else P(c, [-2, -3.2, -2, -len, 0, -len - 4.5, 2, -len, 2, -3.2], steel, 2);
        c.strokeStyle = 'rgba(40,50,60,.55)'; c.lineWidth = 1; c.beginPath(); c.moveTo(0, -5); c.lineTo(0, -len + 2); c.stroke(); break;
      case 'dagger': R(c, -1.2, -1, 2.4, 4, 1, wood, 1.4); R(c, -3.2, -2.6, 6.4, 2, 1, gold, 1.4); P(c, [-1.6, -2.6, -1.6, -len * 0.55, 0, -len * 0.55 - 3.6, 1.6, -len * 0.55, 1.6, -2.6], steel, 1.8); break;
      case 'cleaver': R(c, -1.6, -1, 3.2, 8, 1, wood, 1.8); cel(c, function (k) { k.moveTo(-2, -2); k.lineTo(-3, -len); k.quadraticCurveTo(0, -len - 6, 6.5, -len + 2); k.lineTo(6.5, -4); k.closePath(); }, steel, 2.2); break;
      case 'axe': R(c, -1.5, -len, 3, len + 8, 1.2, wood, 1.8);
        cel(c, function (k) { k.moveTo(1, -len + 2); k.quadraticCurveTo(10, -len - 6, 9, -len + 9); k.lineTo(1, -len + 6); k.closePath(); k.moveTo(-1, -len + 2); k.quadraticCurveTo(-10, -len - 6, -9, -len + 9); k.lineTo(-1, -len + 6); k.closePath(); }, steel, 2.2); break;
      case 'club': cel(c, function (k) { k.moveTo(-1.8, 4); k.lineTo(-2.4, -len * 0.5); k.quadraticCurveTo(-6, -len - 2, 0, -len - 4); k.quadraticCurveTo(6, -len - 2, 2.4, -len * 0.5); k.lineTo(1.8, 4); k.closePath(); }, S.clubCol || '#8a5a2e', 2.4);
        [[-3, -len * 0.75], [3.4, -len * 0.85], [0, -len + 1]].forEach(function (q) { P(c, [q[0] - 1.4, q[1] + 1.4, q[0], q[1] - 3, q[0] + 1.4, q[1] + 1.4], '#c9c9c9', 1.2); }); break;
      case 'spear': R(c, -1.1, -len, 2.2, len + 10, 1, wood, 1.6); P(c, [-3, -len + 1, 0, -len - 9, 3, -len + 1, 0, -len + 3], steel, 1.8); break;
      case 'staff': R(c, -1.3, -len, 2.6, len + 10, 1.2, '#6a4a2a', 1.8); E(c, 0, -len - 2, 4.2, 4.2, S.orb || '#b46cff', 1.8);
        c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.5 + 0.3 * sin(timeNow * 5); c.fillStyle = S.orb || '#b46cff'; c.beginPath(); c.arc(0, -len - 2, 8, 0, TAU); c.fill(); c.restore(); break;
      case 'mace': R(c, -1.3, -len * 0.8, 2.6, len * 0.8 + 6, 1, wood, 1.6); E(c, 0, -len * 0.85, 4.8, 4.8, '#8d949a', 2); break;
      case 'hammer': R(c, -1.5, -len, 3, len + 8, 1, wood, 1.8); R(c, -6, -len - 3, 12, 8, 2, '#8d949a', 2.2); break;
    }
  }
  function shieldDraw(c, kind, S) {
    var col = S.shieldCol || '#8a5a2e', em = S.emblem || '#c0392b';
    switch (kind) {
      case 'round': E(c, 0, 0, 8.6, 8.6, col, 2.4); E(c, 0, 0, 7, 7, mix(col, '#000', 0.12), 1.2); E(c, 0, 0, 2.6, 2.6, '#c9c9c9', 1.6); c.strokeStyle = 'rgba(0,0,0,.3)'; c.lineWidth = 1; c.beginPath(); c.moveTo(-6, 0); c.lineTo(6, 0); c.stroke(); break;
      case 'buckler': E(c, 0, 0, 6, 6, col, 2.2); E(c, 0, 0, 2, 2, '#c9c9c9', 1.4); break;
      case 'kite': cel(c, function (k) { k.moveTo(-7, -9); k.lineTo(7, -9); k.quadraticCurveTo(8, 3, 0, 12); k.quadraticCurveTo(-8, 3, -7, -9); k.closePath(); }, col, 2.6);
        c.fillStyle = em; ink(c, 1.4); c.beginPath(); c.moveTo(-1.8, -8); c.lineTo(1.8, -8); c.lineTo(1.8, 9); c.lineTo(-1.8, 9); c.closePath(); c.fill(); c.stroke();
        c.beginPath(); c.moveTo(-6, -2); c.lineTo(6, -2); c.lineTo(6, 1.6); c.lineTo(-6, 1.6); c.closePath(); c.fill(); c.stroke(); break;
      case 'tower': R(c, -7, -11, 14, 22, 3, col, 2.6); R(c, -1.6, -11, 3.2, 22, 0, em, 1.4); E(c, 0, 0, 3, 3, '#e8c24a', 1.6); break;
    }
  }

  function headDraw(c, S, p) {
    var hs = S.hs || 1, x = 1.5, y = -37, face = S.face || 'human', skin = S.skin || '#e8b98c', i;
    c.save(); c.translate(x, y); c.scale(hs, hs);
    if (face === 'goblin') { P(c, [-5, -1, -15, -7, -6, 2], skin, 1.8); P(c, [5, -1, 15, -7, 6, 2], skin, 1.8); }
    if (S.horns) { P(c, [-5, -5, -9, -14, -2, -7], '#e8dcc0', 1.8); P(c, [5, -5, 9, -14, 2, -7], '#e8dcc0', 1.8); }
    if (face === 'orc') E(c, 0.5, 2, 7.8, 6.6, skin, 2.4); else if (face === 'golem') R(c, -7.5, -8, 15, 15, 3.5, skin, 2.6); else E(c, 0, 0, 7.2, 7.6, skin, 2.4);
    if (face === 'human') { eyes(c, 2, -0.5, 1.7, '#fff', 0.4); c.strokeStyle = INK; c.lineWidth = 1.2; c.beginPath(); c.arc(3, 3.2, 1.8, 0.2, PI - 0.4); c.stroke(); E(c, 5.4, 1.2, 1.2, 1.4, mix(skin, '#c88', 0.3), 1); }
    else if (face === 'goblin') { eyes(c, 2.5, -1, 2, '#f5e04a', 0.5); E(c, 6.8, 1.8, 2, 2.6, mix(skin, '#000', 0.12), 1.6); c.fillStyle = '#fff'; ink(c, 1); c.beginPath(); c.moveTo(1, 3.8); c.lineTo(2, 6.5); c.lineTo(3, 3.8); c.moveTo(4, 3.8); c.lineTo(5, 6.2); c.lineTo(6, 3.6); c.fill(); c.stroke(); }
    else if (face === 'orc') { eyes(c, 3, -1.5, 1.6, '#f3d63a', 0.5); c.strokeStyle = INK; c.lineWidth = 2; c.beginPath(); c.moveTo(-0.5, -4.3); c.lineTo(6, -2.6); c.stroke(); P(c, [2.6, 5, 4.2, 10.5, 5.6, 5], '#f2ead2', 1.4); P(c, [-2, 5, -2.8, 10, -0.6, 5], '#f2ead2', 1.4); }
    else if (face === 'skull') { E(c, 2.6, -1, 2, 2.4, '#1b1410', 1); E(c, -1.6, -1, 2, 2.4, '#1b1410', 1); c.fillStyle = '#d7241a'; c.beginPath(); c.arc(3, -0.8, 0.8, 0, TAU); c.arc(-1.2, -0.8, 0.8, 0, TAU); c.fill(); c.strokeStyle = INK; c.lineWidth = 1.2; c.beginPath(); c.moveTo(0.6, 2); c.lineTo(1, 3.4); c.moveTo(-2, 5.4); c.lineTo(5, 5.4); for (i = -1; i < 5; i += 2) { c.moveTo(i, 4.6); c.lineTo(i, 6.4); } c.stroke(); }
    else if (face === 'yeti') { eyes(c, 3, -1.5, 1.7, '#9fe6ff', 0.5); E(c, 1.5, 4.6, 4, 2.4, '#c5dbe8', 1.6); P(c, [-2, 4, -1.2, 7.4, -0.2, 4], '#fff', 1); P(c, [3, 4, 3.8, 7.4, 4.8, 4], '#fff', 1); }
    else if (face === 'golem') { c.fillStyle = '#ff8a2a'; c.shadowColor = '#ff6a00'; c.shadowBlur = 6; c.fillRect(0.6, -3.2, 4, 2.6); c.fillRect(-5, -3.2, 4, 2.6); c.shadowBlur = 0; c.strokeStyle = '#ff8a2a'; c.lineWidth = 1.4; c.beginPath(); c.moveTo(-5, 3); c.lineTo(-2, 4.6); c.lineTo(1, 3.4); c.lineTo(5, 5); c.stroke(); }
    else if (face === 'mummy') { eyes(c, 2.6, -1, 1.5, '#fff', 0.4); c.fillStyle = '#b79a5a'; c.strokeStyle = INK; c.lineWidth = 1; for (i = -5; i < 6; i += 4) { c.beginPath(); c.moveTo(-7, i); c.lineTo(7, i + 2); c.stroke(); } }
    switch (S.helm) {
      case 'cap': cel(c, function (k) { k.moveTo(-7.6, -1); k.quadraticCurveTo(-8, -10, 0, -10); k.quadraticCurveTo(8, -10, 7.6, -1); k.quadraticCurveTo(0, -4, -7.6, -1); k.closePath(); }, S.helmCol || '#7a5a34', 2.2); break;
      case 'iron': cel(c, function (k) { k.moveTo(-8, 0); k.quadraticCurveTo(-8.6, -11, 0, -11); k.quadraticCurveTo(8.6, -11, 8, 0); k.lineTo(6, -1.4); k.lineTo(-6, -1.4); k.closePath(); }, S.helmCol || '#9aa3aa', 2.4); R(c, 3.6, -2, 2.4, 6.4, 1, S.helmCol || '#9aa3aa', 1.6); break;
      case 'great': cel(c, function (k) { k.moveTo(-8.4, 7); k.lineTo(-8.4, -4); k.quadraticCurveTo(-8.4, -12, 0, -12); k.quadraticCurveTo(8.4, -12, 8.4, -4); k.lineTo(8.4, 7); k.closePath(); }, S.helmCol || '#7d8794', 2.6);
        c.fillStyle = INK; c.fillRect(-1, -2.6, 9, 2.4); c.fillRect(2.6, 1.6, 4, 1.2); c.fillRect(2.6, 3.8, 4, 1.2);
        if (S.plume) { c.save(); c.translate(0, -11); c.rotate(-0.3 + p.cape * 0.2); cel(c, function (k) { k.moveTo(-1.6, 0); k.quadraticCurveTo(-10, -9 + p.cape * 3, -12, 3 + p.cape * 4); k.quadraticCurveTo(-4, -2, 1.6, 0); k.closePath(); }, S.plume, 2); c.restore(); } break;
      case 'hood': cel(c, function (k) { k.moveTo(-9, 7); k.quadraticCurveTo(-11, -9, 0, -12); k.quadraticCurveTo(10, -9, 8.4, 2); k.quadraticCurveTo(4, -2, 1, -3); k.quadraticCurveTo(-3, -2, -4, 7); k.closePath(); }, S.helmCol || '#3a2a44', 2.4); break;
      case 'horned': cel(c, function (k) { k.moveTo(-8, 0); k.quadraticCurveTo(-8.6, -11, 0, -11); k.quadraticCurveTo(8.6, -11, 8, 0); k.lineTo(-8, 0); }, S.helmCol || '#6a6a70', 2.4);
        P(c, [-6, -7, -13, -15, -9, -4], '#eadfc2', 1.8); P(c, [6, -7, 13, -15, 9, -4], '#eadfc2', 1.8); break;
      case 'crown': P(c, [-6.5, -6, -6.5, -13, -3.2, -9, 0, -14, 3.2, -9, 6.5, -13, 6.5, -6], '#f0c040', 2.2); E(c, 0, -10, 1.3, 1.3, '#d7241a', 1); break;
      case 'nemes': cel(c, function (k) { k.moveTo(-9, 9); k.lineTo(-8.6, -4); k.quadraticCurveTo(-8, -12, 0, -12); k.quadraticCurveTo(8, -12, 8.4, -4); k.lineTo(9, 9); k.lineTo(6, 9); k.lineTo(6, 0); k.lineTo(-6, 0); k.lineTo(-6, 9); k.closePath(); }, '#e8c24a', 2.4);
        c.fillStyle = '#2a6ab0'; c.strokeStyle = INK; c.lineWidth = 1; for (i = -7; i <= 7; i += 4.7) { c.beginPath(); c.moveTo(i, -11); c.lineTo(i * 1.1, 8); c.stroke(); } break;
      case 'furhood': cel(c, function (k) { k.moveTo(-9, 6); k.quadraticCurveTo(-11, -10, 0, -11); k.quadraticCurveTo(11, -10, 9, 6); k.lineTo(6, 1); k.lineTo(-6, 1); k.closePath(); }, S.helmCol || '#f1f6fa', 2.4); break;
    }
    c.restore();
  }

  function humanoid(c, S, p, tt) {
    var b = S.bulk || 1, pants = S.pants || '#4a3520', boot = S.boot || '#2e2018', armor = S.armor || '#6b4a2a', trim = S.trim || '#a8782c', skin = S.skin || '#e8b98c';
    var ax, ay, sx, sy, ex, ey, hx, hy;
    c.save(); c.translate(0, p.bob);
    if (S.cape) {                         // cape / banner behind the body sways with a sine wave
      var sw = p.cape * 5;
      c.save(); c.translate(-3 * b, -29);
      cel(c, function (k) { k.moveTo(0, 0); k.quadraticCurveTo(-8 - sw, 10, -10 - sw * 1.4, 26 + abs(sw) * 0.3); k.lineTo(-1 - sw * 0.4, 28); k.quadraticCurveTo(2, 14, 4, 2); k.closePath(); }, S.cape, 2.4); c.restore();
    }
    if (!S.robe) {                        // legs: back leg first
      ik(c, -2.6 * b, -16, p.f[2] - 1, p.f[3], 5.2 * b, mix(pants, '#000', 0.15)); E(c, p.f[2] + 0.4, p.f[3] - 1.2, 4.4 * b, 2.7, mix(boot, '#000', 0.1), 2);
      ik(c, 2.6 * b, -16, p.f[0] + 1, p.f[1], 5.2 * b, pants); E(c, p.f[0] + 2.4, p.f[1] - 1.2, 4.8 * b, 2.9, boot, 2);
    } else {                              // robed figure: tapered gown with swaying hem
      var sh2 = sin(tt * 6) * (p.bob ? 2 : 0.8);
      cel(c, function (k) { k.moveTo(-7 * b, -22); k.quadraticCurveTo(-11 * b - sh2, -8, -10 * b, 0); k.lineTo(10 * b + sh2, 0); k.quadraticCurveTo(11 * b, -10, 7 * b, -22); k.closePath(); }, armor, 2.6);
    }
    c.save(); c.translate(0, -16); c.rotate(p.lean); c.translate(0, 16);
    /* torso */
    if (!S.robe) {
      cel(c, function (k) { k.moveTo(-6.6 * b, -15); k.quadraticCurveTo(-8.4 * b, -23, -6.6 * b, -31); k.lineTo(6.6 * b, -31); k.quadraticCurveTo(8.4 * b, -23, 6.6 * b, -15); k.closePath(); }, armor, 2.6);
      c.fillStyle = trim; ink(c, 1.4); c.beginPath(); c.rect(-6.6 * b, -18.4, 13.2 * b, 3); c.fill(); c.stroke();
      E(c, 0, -16.9, 1.8, 1.6, '#e8c24a', 1.2);
      if (S.ribs) { c.strokeStyle = INK; c.lineWidth = 1.3; for (var r = 0; r < 3; r++) { c.beginPath(); c.moveTo(-5, -28 + r * 3.6); c.quadraticCurveTo(0, -26 + r * 3.6, 5, -28 + r * 3.6); c.stroke(); } c.beginPath(); c.moveTo(0, -31); c.lineTo(0, -19); c.stroke(); }
      if (S.pauldron) { E(c, 5.6 * b, -30, 4.6, 3.6, S.pauldron, 2); E(c, -5 * b, -30, 4.2, 3.4, mix(S.pauldron, '#000', 0.12), 2); }
      if (S.fur) { B(c, [-7 * b, -30, 0, -33, 7 * b, -30, 5 * b, -26, 0, -28, -5 * b, -26], S.fur, 2); }
      if (S.glowVeins) { c.save(); c.globalCompositeOperation = 'lighter'; c.strokeStyle = S.glowVeins; c.lineWidth = 1.8; c.globalAlpha = 0.7 + 0.3 * sin(tt * 4); c.beginPath(); c.moveTo(-4, -29); c.lineTo(-1, -24); c.lineTo(-4, -19); c.moveTo(3, -30); c.lineTo(5, -25); c.lineTo(2, -20); c.stroke(); c.restore(); }
    } else { cel(c, function (k) { k.moveTo(-6.4 * b, -17); k.quadraticCurveTo(-7.6 * b, -24, -6 * b, -31); k.lineTo(6 * b, -31); k.quadraticCurveTo(7.6 * b, -24, 6.4 * b, -17); k.closePath(); }, mix(armor, '#fff', 0.08), 2.6); c.fillStyle = trim; ink(c, 1.3); c.beginPath(); c.rect(-6.4 * b, -19.4, 12.8 * b, 2.6); c.fill(); c.stroke(); }
    /* head */
    headDraw(c, S, p);
    /* shield arm (front of torso) */
    sx = -2.5 * b; sy = -27.5; ex = sx + sin(p.sh * 0.6) * 5.5; ey = sy + cos(p.sh * 0.6) * 5.5; hx = ex + sin(p.sh + 0.7) * 6; hy = ey + cos(p.sh + 0.7) * 6;
    limb(c, sx, sy, ex, ey, 4.4 * b, S.sleeve || armor); limb(c, ex, ey, hx, hy, 4 * b, S.sleeve || skin);
    if (S.shield) { c.save(); c.translate(hx + 2.4, hy - 1.5); c.rotate(p.sh * 0.25); shieldDraw(c, S.shield, S); c.restore(); }
    if (S.offhand) { c.save(); c.translate(hx, hy); c.rotate(p.sh + 1.1); weaponDraw(c, S.offhand, S, (S.wlen || 16) * 0.85); c.restore(); }
    E(c, hx, hy, 2.6, 2.6, skin, 1.6);
    /* weapon arm */
    ax = 4.4 * b; ay = -28; ex = ax + sin(p.arm * 0.65) * 6; ey = ay + cos(p.arm * 0.65) * 6; hx = ex + sin(p.arm) * 6.5; hy = ey + cos(p.arm) * 6.5;
    if (p.slash > 0 && S.weapon) {         // slash arc sweeping behind the blade
      var R0 = (S.wlen || 16) + 15, a1 = PI / 2 - p.arm, a0 = PI / 2 + 1.9;
      c.save(); c.globalAlpha = p.slash * 0.75; c.lineCap = 'round';
      c.beginPath(); c.arc(ax, ay, R0, a1, a0 - 0.5); c.strokeStyle = '#ffffff'; c.lineWidth = 5 * p.slash + 1; c.stroke();
      c.globalAlpha = p.slash * 0.35; c.beginPath(); c.arc(ax, ay, R0 - 2, a1, a0 - 0.5); c.strokeStyle = S.slashCol || '#cfe8ff'; c.lineWidth = 9 * p.slash; c.stroke(); c.restore();
    }
    limb(c, ax, ay, ex, ey, 4.6 * b, S.sleeve || armor); limb(c, ex, ey, hx, hy, 4.2 * b, S.sleeve || skin);
    if (S.weapon) { c.save(); c.translate(hx, hy); c.rotate(p.arm + (S.wbase != null ? S.wbase : 0.6)); weaponDraw(c, S.weapon, S, S.wlen || 16); c.restore(); }
    E(c, hx, hy, 2.8, 2.8, skin, 1.6);
    c.restore(); c.restore();
  }

  /* --------------------------------------------------- ENEMY DEFINITIONS */
  var ENEMIES = {
    goblin:   { rig: 'h', sc: 0.8,  S: { skin: '#7fb23d', armor: '#6b4a2a', trim: '#a8782c', pants: '#4a3520', face: 'goblin', hs: 1.12, bulk: 0.86, weapon: 'dagger', wlen: 13, helm: 'cap', helmCol: '#8a3a2a' } },
    orc:      { rig: 'h', sc: 1.12, S: { skin: '#5d8f3a', armor: '#52525a', trim: '#8a8a92', pants: '#3a2c20', face: 'orc', bulk: 1.28, weapon: 'cleaver', wlen: 17, helm: 'iron', helmCol: '#80868c', pauldron: '#6a6a72' } },
    bandit:   { rig: 'h', sc: 1.0,  S: { skin: '#e0b088', armor: '#5b3f6b', trim: '#c9992e', pants: '#32283a', face: 'human', weapon: 'scimitar', wlen: 17, helm: 'hood', helmCol: '#3a2a44', shield: 'buckler', shieldCol: '#7a4f2a', cape: '#3a2a44' } },
    brute:    { rig: 'h', sc: 1.6,  S: { skin: '#b08a5a', armor: '#7a5a3a', trim: '#5a3a1a', pants: '#5a4630', face: 'orc', bulk: 1.5, hs: 0.9, weapon: 'club', wlen: 22, fur: '#8a6a4a', helm: 'none' } },
    knight:   { rig: 'h', sc: 1.16, S: { skin: '#e8b98c', armor: '#505a78', trim: '#c0392b', pants: '#34384a', face: 'human', bulk: 1.22, weapon: 'sword', wlen: 19, helm: 'great', helmCol: '#7d8794', plume: '#c0392b', shield: 'kite', shieldCol: '#4a4f6a', emblem: '#c0392b', cape: '#8a1f1a', pauldron: '#7d8794' } },
    shaman:   { rig: 'h', sc: 0.92, S: { skin: '#6fa84a', armor: '#7a3a8a', trim: '#e8c24a', face: 'goblin', hs: 1.1, bulk: 0.9, weapon: 'staff', wlen: 26, wbase: 0.15, orb: '#c06cff', robe: true, helm: 'furhood', helmCol: '#4a2a5a' } },
    skeleton: { rig: 'h', sc: 1.0,  S: { skin: '#e8e0c8', armor: '#c8c0a8', trim: '#8a8266', pants: '#d8d0b8', boot: '#9a9278', face: 'skull', ribs: true, bulk: 0.9, weapon: 'sword', wlen: 17, weaponCol: '#a8a89a', shield: 'round', shieldCol: '#6a5a3a', helm: 'iron', helmCol: '#7a7466', sleeve: '#d8d0b8' } },
    yeti:     { rig: 'h', sc: 1.5,  S: { skin: '#dcecf5', armor: '#e8f2f8', trim: '#9ec8e0', pants: '#cfe0ea', boot: '#a8c4d4', face: 'yeti', bulk: 1.55, hs: 0.95, weapon: 'club', wlen: 20, clubCol: '#a8d8f0', fur: '#ffffff', sleeve: '#e8f2f8', helm: 'none' } },
    golem:    { rig: 'h', sc: 1.7,  S: { skin: '#7d6c5c', armor: '#6a5a4a', trim: '#4a3a2c', pants: '#5a4a3c', boot: '#4a3a2c', face: 'golem', bulk: 1.6, hs: 0.9, weapon: null, glowVeins: '#ff8a2a', sleeve: '#6a5a4a', pauldron: '#8a7a6a', helm: 'none' } },
    wolf:     { rig: 'wolf', sc: 1, pal: { fur: '#7c7c86', belly: '#b9b9c2', ear: '#5a5a62' } },
    frostwolf:{ rig: 'wolf', sc: 1.05, pal: { fur: '#cfe3f0', belly: '#f4fbff', ear: '#9ec0d4', eye: '#7fe0ff' } },
    bat:      { rig: 'bat', sc: 1, fly: 26, pal: { body: '#4a3a5a', wing: '#6a5080', eye: '#ff5a5a' } },
    imp:      { rig: 'bat', sc: 1.05, fly: 28, imp: true, pal: { body: '#c0381c', wing: '#7a1a14', eye: '#ffe04a' } },
    slime:    { rig: 'slime', sc: 1, pal: { body: '#6fd04a', hi: '#c4f59a', eye: '#fff' } },
    lavaslime:{ rig: 'slime', sc: 1.15, lava: true, pal: { body: '#e0561a', hi: '#ffc04a', eye: '#fff7c0' } },
    spider:   { rig: 'spider', sc: 1, pal: { body: '#3a2a4a', leg: '#2a1a3a', mark: '#c0261a' } },
    scarab:   { rig: 'spider', sc: 0.95, scarab: true, pal: { body: '#1f5a8a', leg: '#14405f', mark: '#e8c24a' } },
    wraith:   { rig: 'wraith', sc: 1.1, fly: 10, pal: { cloak: '#4a5a6a', glow: '#8fffd0' } }
  };

  /* ----------------------------- quadruped (wolf) */
  function drawWolf(c, def, p, e, tt) {
    var P_ = def.pal, w = tt * 11 * clamp((e.speed || 70) / 70, 0.6, 2) + (e.id || 0), anim = e.anim || 'IDLE', gal = anim === 'WALK' || anim === 'HIT', atk = e.atk != null ? e.atk : (tt * 1.6) % 1;
    var bob = gal ? -abs(sin(w)) * 2.4 : sin(tt * 2.2) * 0.5, flex = gal ? sin(w) * 0.07 : 0, lunge = anim === 'ATTACK' ? sin(clamp(atk, 0, 1) * PI) * 7 : 0;
    function leg(hx, hy, ph, front) {
      var fx = hx + (gal ? sin(w + ph) * 9 : (front ? 3 : -3)) + lunge * (front ? 0.5 : 0), fy = gal ? -max(0, cos(w + ph)) * 5 : 0;
      ik(c, hx, hy, fx, fy, 4.4, P_.fur); E(c, fx + 1.6, fy - 1, 3.4, 2.2, P_.ear, 1.8);
    }
    c.save(); c.translate(lunge, bob);
    c.save(); c.translate(-17, -16); c.rotate(-0.5 + sin(tt * 5) * 0.25 + (gal ? sin(w) * 0.2 : 0));
    cel(c, function (k) { k.moveTo(0, 0); k.quadraticCurveTo(-10, -3, -17, 4); k.quadraticCurveTo(-9, 3, 1, 4); k.closePath(); }, P_.fur, 2.2); c.restore();
    leg(-10, -10, PI, false); leg(8, -10, PI + 0.5, true);
    c.save(); c.translate(0, -12); c.rotate(flex);
    cel(c, pBlob([-16, -4, -6, -10, 8, -9, 16, -4, 15, 5, 4, 8, -8, 8, -15, 4]), P_.fur, 2.6);
    c.save(); c.globalAlpha = 0.9; cel(c, pBlob([-10, 2, 4, 3, 12, 5, 4, 8, -8, 8]), P_.belly, 1.6); c.restore();
    c.restore();
    leg(-9, -11, 0.4, false); leg(9, -11, 0.2, true);
    c.save(); c.translate(15, -19 - (anim === 'ATTACK' ? sin(clamp(atk, 0, 1) * PI) * -2 : 0)); c.rotate(anim === 'ATTACK' ? 0.25 * sin(atk * PI) : 0);
    P(c, [-4, -6, -1, -14, 3, -6], P_.ear, 1.8);
    cel(c, pBlob([-6, -6, 4, -7, 9, -3, 13, 1, 12, 5, 4, 6, -5, 6]), P_.fur, 2.4);
    var open = anim === 'ATTACK' ? sin(clamp(atk, 0, 1) * PI) * 4 : 0;
    cel(c, pBlob([5, 3, 12, 3, 13, 5 + open, 5, 7 + open]), mix(P_.fur, '#000', 0.12), 1.8);
    if (open > 1) { P(c, [8, 4.2, 9, 7, 10, 4.2], '#fff', 1); P(c, [11, 4.2, 12, 7.2, 12.6, 4.2], '#fff', 1); }
    E(c, 13, 0.4, 1.8, 1.5, '#1b1410', 1); c.fillStyle = P_.eye || '#f3d63a'; ink(c, 1.2); c.beginPath(); c.ellipse(4, -2.4, 1.8, 1.3, 0.3, 0, TAU); c.fill(); c.stroke(); c.fillStyle = INK; c.fillRect(4.4, -3, 1, 1.4);
    c.restore(); c.restore();
  }

  /* ----------------------------- flyer (bat / imp) */
  function drawBat(c, def, p, e, tt) {
    var P_ = def.pal, w = tt * 14 + (e.id || 0) * 2, fl = sin(w), atk = e.atk != null ? e.atk : (tt * 1.5) % 1, dive = e.anim === 'ATTACK' ? sin(clamp(atk, 0, 1) * PI) : 0;
    c.save(); c.translate(dive * 8, sin(tt * 3 + (e.id || 0)) * 3 + dive * 6); c.rotate(dive * 0.35);
    function wing(side) {
      c.save(); c.translate(-1, -4); c.scale(1, side); c.rotate(-0.2 - fl * 0.95 * (side > 0 ? 1 : 0.85));
      cel(c, pBlob([0, 0, -6, -12, -17, -18, -24, -9, -17, -7, -20, 0, -12, -1, -9, 5]), side > 0 ? P_.wing : mix(P_.wing, '#000', 0.2), 2.4);
      c.strokeStyle = INK; c.lineWidth = 1.4; c.beginPath(); c.moveTo(0, 0); c.lineTo(-17, -18); c.moveTo(-3, -1); c.lineTo(-17, -7); c.stroke(); c.restore();
    }
    wing(-1);
    if (def.imp) { c.save(); c.translate(-6, 3); c.rotate(sin(tt * 6) * 0.3); strokeCurve(c, [0, 0, -7, 5, -13, 2], 2, P_.body); c.restore(); if (Q.detail > 0) { c.save(); c.globalCompositeOperation = 'lighter'; c.fillStyle = '#ffa030'; c.beginPath(); c.arc(-19 + sin(tt * 9) * 1.5, 0 + cos(tt * 7), 3.6, 0, TAU); c.fill(); c.restore(); } }
    E(c, 0, 0, 7.5, 6.4, P_.body, 2.4, 0.2);
    cel(c, pBlob([4, -7, 10, -8, 13, -3, 11, 2, 5, 2, 2, -3]), P_.body, 2.2);
    P(c, [5, -7, 4, -13, 8, -8], P_.body, 1.8); P(c, [10, -7, 11.5, -13, 12, -6], P_.body, 1.8);
    if (def.imp) { P(c, [6, -8, 4, -15, 8, -9], '#eadfc2', 1.4); P(c, [11, -8, 13, -15, 13, -7], '#eadfc2', 1.4); }
    c.fillStyle = P_.eye; ink(c, 1); c.beginPath(); c.arc(9, -3.4, 1.6, 0, TAU); c.fill(); c.stroke();
    if (dive > 0.3) { P(c, [9, 1, 10, 4.4, 11.4, 1], '#fff', 1); }
    wing(1); c.restore();
  }

  /* ----------------------------- slime (squash & stretch) */
  function drawSlime(c, def, p, e, tt) {
    var P_ = def.pal, w = tt * 4.5 + (e.id || 0), sq = sin(w) * 0.13, atk = e.atk != null ? e.atk : (tt * 1.4) % 1, lun = e.anim === 'ATTACK' ? sin(clamp(atk, 0, 1) * PI) : 0, hop = e.anim === 'WALK' ? max(0, sin(w)) : 0;
    c.save(); c.translate(lun * 6, -hop * 6); c.scale(1 + sq + lun * 0.18, 1 - sq - lun * 0.1);
    var pts = []; for (var i = 0; i < 12; i++) { var a = i / 12 * TAU, wob = 1 + sin(a * 3 + tt * 4) * 0.05, rx = 15 * wob, ry = 13 * wob; pts.push(cos(a) * rx, -13 + sin(a) * ry * (sin(a) > 0 ? 0.85 : 1)); }
    if (def.lava && Q.detail > 0) { c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.35; c.fillStyle = '#ff6a00'; c.beginPath(); c.arc(0, -13, 24, 0, TAU); c.fill(); c.restore(); }
    B(c, pts, P_.body, 2.8);
    c.save(); c.globalAlpha = 0.85; c.fillStyle = P_.hi; c.beginPath(); c.ellipse(-6, -21, 4.6, 2.6, -0.6, 0, TAU); c.fill(); c.beginPath(); c.arc(-1, -25, 1.3, 0, TAU); c.fill(); c.restore();
    c.fillStyle = mix(P_.body, '#fff', 0.35); ink(c, 1.2); c.beginPath(); c.arc(-5, -6 + sin(tt * 3) * 1, 2, 0, TAU); c.arc(5, -9, 1.4, 0, TAU); c.fill();
    eyes(c, 4, -14, 2.7, P_.eye, 0.5);
    c.strokeStyle = INK; c.lineWidth = 1.6; c.beginPath(); c.arc(5, -8, 3, 0.2, PI - 0.2); c.stroke();
    c.restore();
  }

  /* ----------------------------- spider / scarab (8 / 6 legs) */
  function drawSpider(c, def, p, e, tt) {
    var P_ = def.pal, w = tt * 12 + (e.id || 0), walk = e.anim === 'WALK' || e.anim === 'HIT', n = def.scarab ? 3 : 4, i, atk = e.atk != null ? e.atk : (tt * 1.5) % 1, rear = e.anim === 'ATTACK' ? sin(clamp(atk, 0, 1) * PI) : 0;
    c.save(); c.translate(0, -9 + (walk ? -abs(sin(w)) * 1.4 : 0)); c.rotate(-rear * 0.35);
    for (var side = -1; side <= 1; side += 2) for (i = 0; i < n; i++) {
      var ph = w + i * 1.3 + (side > 0 ? PI : 0), bx = -6 + i * (def.scarab ? 6 : 4.2), bs = (i - (n - 1) / 2) * 5.2, lift = walk ? max(0, sin(ph)) * 4 : 0, sw = walk ? cos(ph) * 3.5 : 0;
      var kx = bx + bs * 0.9 + sw * 0.5, ky = -6 - lift * 0.8 + side * 3, fx = bx + bs * 1.8 + sw, fy = 9 - lift + (side > 0 ? 2 : -1);
      c.save(); if (side < 0) c.globalAlpha *= 0.85;
      limb(c, bx, side * 1.5, kx, ky + 5 * (side > 0 ? 0 : -0.2), 2.4, side > 0 ? P_.leg : mix(P_.leg, '#000', 0.25)); limb(c, kx, ky + 5 * (side > 0 ? 0 : -0.2), fx, fy - 9, 2, side > 0 ? P_.leg : mix(P_.leg, '#000', 0.25)); c.restore();
    }
    if (def.scarab) {
      E(c, -2, -3, 11, 8.4, P_.body, 2.8); c.strokeStyle = INK; c.lineWidth = 1.6; c.beginPath(); c.moveTo(-2, -11); c.lineTo(-2, 5); c.stroke(); c.fillStyle = P_.mark; c.beginPath(); c.arc(-6, -5, 1.6, 0, TAU); c.arc(2, -5, 1.6, 0, TAU); c.fill();
      cel(c, pBlob([8, -6, 13, -5, 15, -1, 12, 2, 8, 1]), mix(P_.body, '#000', 0.15), 2.2); P(c, [14, -4, 20, -8, 16, -1], P_.mark, 1.6); P(c, [14, 0, 20, 3, 15, 2], P_.mark, 1.6);
    } else {
      E(c, -9, -5, 10, 8.4, P_.body, 2.8); c.fillStyle = P_.mark; c.beginPath(); c.moveTo(-9, -9); c.lineTo(-6, -5); c.lineTo(-9, -1); c.lineTo(-12, -5); c.closePath(); c.fill();
      E(c, 5, -4, 6.6, 5.6, P_.body, 2.6);
      c.fillStyle = '#ff4a3a'; ink(c, 0.8); [[9, -7, 1.3], [11.4, -5, 1.1], [8, -4.6, 1], [10.6, -2.6, 0.9]].forEach(function (q) { c.beginPath(); c.arc(q[0], q[1], q[2], 0, TAU); c.fill(); c.stroke(); });
      P(c, [10, 0, 11, 5 + rear * 2, 12.6, 0.4], '#e8e0c8', 1.2);
    }
    c.restore();
  }

  /* ----------------------------- wraith (floating ghost) */
  function drawWraith(c, def, p, e, tt) {
    var P_ = def.pal, w = tt * 3 + (e.id || 0), bob = sin(w) * 3, atk = e.atk != null ? e.atk : (tt * 1.4) % 1, rch = e.anim === 'ATTACK' ? sin(clamp(atk, 0, 1) * PI) : 0, i;
    c.save(); c.translate(0, bob); c.globalAlpha *= 0.9;
    if (Q.detail > 0) { c.save(); c.globalCompositeOperation = 'lighter'; var g = c.createRadialGradient(0, -22, 2, 0, -22, 30); g.addColorStop(0, 'rgba(143,255,208,.35)'); g.addColorStop(1, 'rgba(143,255,208,0)'); c.fillStyle = g; c.beginPath(); c.arc(0, -22, 30, 0, TAU); c.fill(); c.restore(); }
    var pts = [-7, -30, 0, -34, 7, -30, 10, -18]; for (i = 0; i < 5; i++) pts.push(10 - i * 5 + sin(w * 1.6 + i) * 2, -8 + (i % 2) * 7 + sin(w + i * 1.3) * 2.4); pts.push(-9, -14);
    B(c, pts, P_.cloak, 2.6);
    cel(c, pBlob([-6, -30, 0, -37, 7, -31, 5, -24, 0, -22, -5, -24]), mix(P_.cloak, '#000', 0.25), 2.4);
    c.save(); c.globalCompositeOperation = 'lighter'; c.fillStyle = P_.glow; c.shadowColor = P_.glow; c.shadowBlur = 6; c.beginPath(); c.ellipse(2.6, -29, 1.5, 2.1, 0, 0, TAU); c.ellipse(-1.6, -29, 1.5, 2.1, 0, 0, TAU); c.fill(); c.restore();
    var hx = 9 + rch * 8, hy = -20 - rch * 4 + sin(w * 2) * 1.5; limb(c, 5, -22, hx, hy, 2.8, mix(P_.cloak, '#fff', 0.35)); P(c, [hx, hy, hx + 6, hy - 2, hx + 4, hy + 1.6, hx + 7, hy + 3, hx + 1, hy + 2], mix(P_.cloak, '#fff', 0.5), 1.4);
    c.restore();
  }

  /* ==========================================================================
     BOSSES — 5 multi-phase giants (e.phase 1..3 changes aura, eyes, extra heads, fire)
     ========================================================================== */
  function tube(c, pts, widths, col) {              // smooth inked tube: all ink first, then colour, then highlight
    var i, T = tones(col), f = Q.flash, b = T.base, d = T.dark, h = T.hi;
    if (f > 0) { b = mix(b, '#fff', f); d = mix(d, '#fff', f); h = mix(h, '#fff', f); }
    c.lineCap = 'round'; c.lineJoin = 'round';
    for (i = 0; i < pts.length - 2; i += 2) { c.beginPath(); c.moveTo(pts[i], pts[i + 1]); c.lineTo(pts[i + 2], pts[i + 3]); c.lineWidth = widths[i / 2] + 4.6; c.strokeStyle = INK; c.stroke(); }
    for (i = 0; i < pts.length - 2; i += 2) { c.beginPath(); c.moveTo(pts[i], pts[i + 1]); c.lineTo(pts[i + 2], pts[i + 3]); c.lineWidth = widths[i / 2]; c.strokeStyle = d; c.stroke(); }
    var L = localLight(c, 1.6);
    for (i = 0; i < pts.length - 2; i += 2) { c.beginPath(); c.moveTo(pts[i] + L.x, pts[i + 1] + L.y); c.lineTo(pts[i + 2] + L.x, pts[i + 3] + L.y); c.lineWidth = widths[i / 2] * 0.74; c.strokeStyle = b; c.stroke(); }
    if (Q.detail > 1) for (i = 0; i < pts.length - 2; i += 2) { c.beginPath(); c.moveTo(pts[i] + L.x * 2.4, pts[i + 1] + L.y * 2.4); c.lineTo(pts[i + 2] + L.x * 2.4, pts[i + 3] + L.y * 2.4); c.lineWidth = max(1, widths[i / 2] * 0.18); c.strokeStyle = h; c.stroke(); }
  }

  function drawHydra(c, def, p, e, tt) {
    var ph = e.phase || 1, heads = 1 + ph, w = tt * 2.6 + (e.id || 0), walk = e.anim === 'WALK' || e.anim === 'HIT', atk = e.atk != null ? e.atk : (tt * 1.2) % 1, strike = e.anim === 'ATTACK' ? sin(clamp(atk, 0, 1) * PI) : 0;
    var skin = ph === 3 ? '#4a7a3a' : '#3f7a58', belly = '#c9e08a', eyeC = ph === 1 ? '#ffe04a' : ph === 2 ? '#ff9a2a' : '#ff3a2a', i, k;
    c.save(); c.translate(0, walk ? -abs(sin(w * 2)) * 2 : sin(w) * 0.8);
    var tp = [], tw = []; for (k = 0; k < 7; k++) { var t = k / 6; tp.push(-26 - t * 34, -20 + sin(w * 1.3 + t * 3) * 7 * t + t * 6); tw.push(13 * (1 - t) + 2); }   // tail
    tube(c, tp, tw, skin);
    [[-14, 0.3, false], [14, 0.8, true]].forEach(function (L) { var fx = L[0] + (walk ? sin(w * 2 + L[1] * 6) * 10 : 0), fy = walk ? -max(0, cos(w * 2 + L[1] * 6)) * 6 : 0; ik(c, L[0] * 0.9, -14, fx, fy, 8, mix(skin, '#000', L[2] ? 0 : 0.15)); E(c, fx + 3, fy - 1.5, 8, 3.8, mix(skin, '#000', 0.1), 2.2); });
    B(c, [-34, -22, -24, -42, 0, -48, 26, -42, 36, -24, 24, -8, 0, -6, -24, -8], skin, 3.2);
    c.save(); c.globalAlpha = 0.9; B(c, [-22, -12, 0, -9, 22, -12, 18, -6, 0, -4, -18, -6], belly, 2); c.restore();
    c.fillStyle = mix(skin, '#000', 0.25); [[-14, -36, 4], [6, -42, 3.4], [18, -34, 3], [-4, -28, 2.6], [-22, -26, 2.2]].forEach(function (s) { c.beginPath(); c.arc(s[0], s[1], s[2], 0, TAU); c.fill(); });
    [[-12, -14, -8], [12, 12, 8]].forEach(function (L) { var fx = L[0] + (walk ? sin(w * 2 + 3 + L[1]) * 10 : 0), fy = walk ? -max(0, cos(w * 2 + 3 + L[1])) * 6 : 0; ik(c, L[0], -14, fx, fy, 8.4, skin); E(c, fx + 3, fy - 1.5, 8.4, 4, mix(skin, '#000', 0.05), 2.2); });
    for (i = 0; i < heads; i++) {          // necks sway out of phase; heads lunge together when attacking
      var ax = -18 + (heads === 1 ? 18 : i * (40 / (heads - 1))), np = [], nw = [], ps = i * 1.9, reach = 36 + (i % 2) * 12;
      for (k = 0; k < 7; k++) { var u = k / 6, sw = sin(w + ps + u * 3.2) * 7 * u; np.push(ax + u * (10 + i * 3) + sw + strike * u * 30, -38 - u * reach - cos(w * 0.8 + ps) * 4 * u + strike * u * 10); nw.push(12 - 5.5 * u); }
      tube(c, np, nw, skin);
      c.strokeStyle = belly; c.lineWidth = 2.2; c.globalAlpha = 0.7; c.beginPath(); for (k = 0; k < 6; k++) { var q = k * 2; c.moveTo(np[q] + 3, np[q + 1]); c.lineTo(np[q + 2] + 3, np[q + 3]); } c.stroke(); c.globalAlpha = 1;
      var hx = np[12], hy = np[13], ang = Math.atan2(np[13] - np[11], np[12] - np[10]) * 0.4 + 0.25 * sin(w + ps) + strike * 0.5, jaw = 3 + strike * 9;
      c.save(); c.translate(hx, hy); c.rotate(ang);
      cel(c, pBlob([-9, 1, -8, -6, 2, -8, 12, -4, 15, 1, 12, 4, 2, 5]), mix(skin, '#fff', 0.04), 2.6);
      cel(c, pBlob([-6, 3, 12, 3, 14, 4 + jaw, 4, 7 + jaw, -4, 6 + jaw * 0.5]), mix(skin, '#000', 0.2), 2.4);
      P(c, [4, 3, 5.4, 3 + jaw * 0.7, 6.8, 3], '#fff', 1); P(c, [9, 3, 10.4, 3 + jaw * 0.7, 11.6, 3], '#fff', 1);
      P(c, [-6, -7, -11, -13, -2, -8], '#d8cca0', 1.8);
      c.fillStyle = eyeC; ink(c, 1.3); c.beginPath(); c.ellipse(3.6, -3, 2.2, 1.7, 0.3, 0, TAU); c.fill(); c.stroke(); c.fillStyle = INK; c.fillRect(3.6, -4, 1.2, 2.4);
      if (ph >= 2 && Q.detail > 0) { c.fillStyle = 'rgba(150,230,60,.9)'; c.beginPath(); c.ellipse(9, 8 + jaw + (tt * 30 + i * 9) % 12, 1.3, 2, 0, 0, TAU); c.fill(); }
      c.restore();
    }
    c.restore();
  }

  function drawDragon(c, def, p, e, tt) {
    var ph = e.phase || 1, w = tt * 2.2 + (e.id || 0), flap = sin(w * 1.7), walk = e.anim === 'WALK' || e.anim === 'HIT', atk = e.atk != null ? e.atk : (tt * 1.1) % 1;
    var strike = e.anim === 'ATTACK' ? sin(clamp(atk, 0, 1) * PI) : 0, skin = ph === 3 ? '#8a1c24' : '#a8301f', belly = '#e8c070', mem = ph === 3 ? '#5a1450' : '#7a1c30', i, k;
    function wing(far) {
      c.save(); c.translate(-4, -46); c.rotate(-0.15 - flap * 0.55 * (far ? 0.9 : 1)); if (far) c.scale(0.9, 0.92);
      var tipX = -16, tipY = -46, fing = [[-46, -28], [-52, -8], [-40, 10], [-20, 14]];
      cel(c, function (q) { q.moveTo(0, 0); q.quadraticCurveTo(-14, -34, tipX, tipY); fing.forEach(function (f, j) { q.quadraticCurveTo((f[0] + (j ? fing[j - 1][0] : tipX)) / 2 + 4, (f[1] + (j ? fing[j - 1][1] : tipY)) / 2 + 12, f[0], f[1]); }); q.quadraticCurveTo(-12, 8, 0, 4); q.closePath(); }, far ? mix(mem, '#000', 0.25) : mem, 2.8);
      c.strokeStyle = INK; c.lineWidth = 2.6; c.lineCap = 'round'; c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(-14, -34, tipX, tipY); fing.forEach(function (f) { c.moveTo(tipX, tipY); c.lineTo(f[0], f[1]); }); c.stroke();
      c.strokeStyle = skin; c.lineWidth = 1.2; c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(-14, -34, tipX, tipY); c.stroke(); c.restore();
    }
    c.save(); c.translate(0, (walk ? -abs(sin(w * 2)) * 2.4 : sin(w) * 1.2) - flap * 1.4);
    wing(true);
    var tp = [], tw = []; for (k = 0; k < 8; k++) { var t = k / 7; tp.push(-24 - t * 44, -26 + sin(w * 1.5 + t * 3.4) * 9 * t + t * 14); tw.push(13 * (1 - t) + 2); }
    tube(c, tp, tw, skin); P(c, [tp[14], tp[15], tp[14] - 14, tp[15] - 8, tp[14] - 11, tp[15] + 1, tp[14] - 14, tp[15] + 10], '#6a1814', 2.2);
    [[-14, 0.2, true], [16, 0.8, true]].forEach(function (L) { var fx = L[0] + (walk ? sin(w * 2 + L[1] * 6) * 11 : 0), fy = walk ? -max(0, cos(w * 2 + L[1] * 6)) * 6 : 0; ik(c, L[0], -22, fx, fy, 9, mix(skin, '#000', 0.2)); E(c, fx + 3, fy - 1.5, 7, 3.4, mix(skin, '#000', 0.2), 2); });
    B(c, [-30, -28, -22, -44, 0, -50, 24, -44, 34, -30, 24, -14, 0, -12, -22, -16], skin, 3.4);
    c.save(); c.globalAlpha = 0.95; B(c, [-20, -20, 0, -17, 22, -22, 20, -14, 0, -11, -18, -13], belly, 2); c.restore();
    c.strokeStyle = mix(belly, '#000', 0.4); c.lineWidth = 1.2; for (k = -16; k <= 16; k += 6) { c.beginPath(); c.moveTo(k, -20 + abs(k) * 0.1); c.lineTo(k + 1, -13); c.stroke(); }
    for (k = 0; k < 6; k++) P(c, [-20 + k * 8, -46 + abs(k - 2.5) * 1.4, -17 + k * 8, -55 + abs(k - 2.5), -14 + k * 8, -46 + abs(k - 2.5) * 1.4], '#6a1814', 1.8);
    if (ph === 3 && Q.detail > 0) { c.save(); c.globalCompositeOperation = 'lighter'; c.strokeStyle = '#ff6a2a'; c.lineWidth = 2; c.globalAlpha = 0.6 + 0.4 * sin(tt * 5); c.beginPath(); c.moveTo(-14, -42); c.lineTo(-8, -34); c.lineTo(-14, -26); c.moveTo(10, -44); c.lineTo(16, -36); c.lineTo(10, -28); c.stroke(); c.restore(); }
    [[-12, -8, 6], [18, 8, 6]].forEach(function (L) { var fx = L[0] + (walk ? sin(w * 2 + 3 + L[1]) * 11 : 0), fy = walk ? -max(0, cos(w * 2 + 3 + L[1])) * 6 : 0; ik(c, L[0], -22, fx, fy, 10, skin); E(c, fx + 3.4, fy - 1.6, 8, 3.8, mix(skin, '#000', 0.05), 2.2); P(c, [fx + 8, fy - 1, fx + 11, fy + 1.6, fx + 7, fy + 1.6], '#efe6c8', 1.2); });
    var np = [], nw = []; for (k = 0; k < 6; k++) { var u = k / 5; np.push(22 + u * 20 + sin(w + u * 2) * 2 * u + strike * u * 10, -36 - u * 28 + cos(w * 0.9) * 2 * u - strike * u * 6); nw.push(14 - 5 * u); }
    tube(c, np, nw, skin);
    var hx = np[10], hy = np[11], jaw = 3 + strike * 11 + (ph >= 2 ? 3 : 0);
    c.save(); c.translate(hx, hy); c.rotate(0.15 + strike * 0.35);
    P(c, [-8, -4, -17, -12, -4, -9], '#d8cca0', 2); P(c, [-2, -7, -9, -17, 3, -9], '#d8cca0', 2);
    cel(c, pBlob([-9, 1, -7, -7, 3, -9, 15, -5, 24, -1, 24, 3, 14, 5, 0, 6]), skin, 2.8);
    cel(c, pBlob([-5, 4, 22, 4, 21, 5 + jaw, 6, 9 + jaw, -4, 8 + jaw * 0.4]), mix(skin, '#000', 0.22), 2.6);
    if (jaw > 5) { c.fillStyle = '#ff7a2a'; c.beginPath(); c.moveTo(0, 5); c.lineTo(20, 5); c.lineTo(18, 4 + jaw); c.lineTo(6, 8 + jaw); c.closePath(); c.fill(); }
    for (k = 0; k < 4; k++) P(c, [4 + k * 5, 4, 5.6 + k * 5, 4 + 3 + jaw * 0.35, 7 + k * 5, 4], '#fff', 1);
    c.fillStyle = ph === 1 ? '#ffe04a' : '#ff4a2a'; ink(c, 1.4); c.beginPath(); c.ellipse(6, -3.4, 2.6, 2, 0.3, 0, TAU); c.fill(); c.stroke(); c.fillStyle = INK; c.fillRect(6, -4.8, 1.4, 3);
    E(c, 22.4, -1, 1.2, 1, INK, 1);
    if (ph >= 2 && (strike > 0.2 || ph === 3)) {   // fire breath cone, flickering
      c.save(); c.globalCompositeOperation = 'lighter'; var fl = 0.7 + 0.3 * sin(tt * 30), len = 40 + strike * 50 + (ph === 3 ? 20 : 0);
      var g = c.createLinearGradient(22, 4, 22 + len, 4); g.addColorStop(0, 'rgba(255,240,170,.95)'); g.addColorStop(0.4, 'rgba(255,140,40,.75)'); g.addColorStop(1, 'rgba(200,40,10,0)');
      c.fillStyle = g; c.globalAlpha = fl * (ph === 3 ? 1 : strike); c.beginPath(); c.moveTo(22, 2); c.quadraticCurveTo(22 + len * 0.6, -12 - strike * 10, 22 + len, -4); c.quadraticCurveTo(22 + len * 1.05, 6, 22 + len, 16 + strike * 8); c.quadraticCurveTo(22 + len * 0.6, 14, 22, 8); c.closePath(); c.fill(); c.restore();
    } else if (Q.detail > 0) { c.fillStyle = 'rgba(90,90,90,.5)'; c.beginPath(); c.arc(25 + (tt * 14) % 10, -2 - (tt * 10) % 8, 2 + (tt * 3) % 2, 0, TAU); c.fill(); }
    c.restore();
    wing(false);
    c.restore();
  }

  /* boss table (humanoid bosses reuse the rig with bigger, nastier specs) */
  ENEMIES.orcWarlord = { rig: 'h', sc: 2.15, boss: true, name: 'Gorgul the Warlord', aura: ['#ffd25a', '#ff5a3a', '#ff2a2a'], S: { skin: '#4e7a30', armor: '#34343c', trim: '#c0392b', pants: '#2e2418', face: 'orc', bulk: 1.75, weapon: 'axe', wlen: 26, helm: 'horned', helmCol: '#6a6a72', pauldron: '#5a5a62', cape: '#7a1a14', fur: '#6a4a2a', slashCol: '#ffb08a' } };
  ENEMIES.pharaoh = { rig: 'h', sc: 2.0, boss: true, fly: 6, name: 'Khet-Amun the Undying', aura: ['#6affc0', '#ffd25a', '#b060ff'], S: { skin: '#c8a050', armor: '#e8c24a', trim: '#2a6ab0', face: 'mummy', bulk: 1.3, hs: 1.05, weapon: 'staff', wlen: 32, wbase: 0.15, orb: '#6affc0', robe: true, helm: 'nemes', cape: '#2a6ab0', sleeve: '#d8b860' } };
  ENEMIES.yetiKing = { rig: 'h', sc: 2.45, boss: true, name: 'Grimfrost, Yeti King', aura: ['#9fe6ff', '#6a9aff', '#d0b8ff'], S: { skin: '#dcecf5', armor: '#e8f2f8', trim: '#9ec8e0', pants: '#cfe0ea', boot: '#a8c4d4', face: 'yeti', bulk: 1.8, hs: 0.95, weapon: 'club', wlen: 26, clubCol: '#8fd0f0', fur: '#ffffff', sleeve: '#e8f2f8', helm: 'crown', slashCol: '#bfe8ff' } };
  ENEMIES.hydra = { rig: 'hydra', sc: 1.55, boss: true, name: 'The Bog Hydra', aura: ['#9be04a', '#e0c040', '#ff4a3a'], shR: 36 };
  ENEMIES.dragon = { rig: 'dragon', sc: 1.7, boss: true, name: 'Ignaroth, the Ember Wyrm', aura: ['#ff9a2a', '#ff5a2a', '#ff2a8a'], shR: 40, fly: 0 };

  /* ==========================================================================
     SOLDIERS (barracks units) — same rig, kingdom colours
     ========================================================================== */
  var SOLDIERS = {
    militia:   { sc: 0.95, S: { skin: '#e8b98c', armor: '#8a6a3a', trim: '#3a5f9a', pants: '#5a4630', face: 'human', weapon: 'sword', wlen: 14, helm: 'cap', helmCol: '#7a5a34', shield: 'buckler', shieldCol: '#8a5a2e' } },
    footman:   { sc: 1.0,  S: { skin: '#e8b98c', armor: '#3f6ab0', trim: '#e8e4d4', pants: '#3a3a4a', face: 'human', bulk: 1.08, weapon: 'sword', wlen: 17, helm: 'iron', helmCol: '#aab4bc', shield: 'round', shieldCol: '#3f6ab0', pauldron: '#aab4bc' } },
    knight:    { sc: 1.08, S: { skin: '#e8b98c', armor: '#4a74c0', trim: '#e8c24a', pants: '#32364a', face: 'human', bulk: 1.2, weapon: 'sword', wlen: 19, helm: 'great', helmCol: '#c4ccd4', plume: '#3f6ab0', shield: 'kite', shieldCol: '#3f6ab0', emblem: '#e8c24a', cape: '#2e4f94', pauldron: '#c4ccd4' } },
    holyOrder: { sc: 1.14, aura: '#fff1b0', S: { skin: '#e8b98c', armor: '#eee8d6', trim: '#e8c24a', pants: '#cfc6a8', face: 'human', bulk: 1.25, weapon: 'sword', wlen: 20, weaponCol: '#fff3c0', slashCol: '#ffe9a0', helm: 'great', helmCol: '#f0ead8', plume: '#e8c24a', shield: 'kite', shieldCol: '#f4efe0', emblem: '#e8c24a', cape: '#f4efe0', pauldron: '#e8c24a' } },
    skeleton:  { sc: 1.0, aura: '#9affb8', S: { skin: '#e8e4d0', armor: '#cfc8b0', trim: '#5aff90', pants: '#bdb69c', boot: '#8a8470', face: 'skull', bulk: 0.9, weapon: 'sword', wlen: 16, weaponCol: '#d8d2bc', helm: 'cap', helmCol: '#bdb69c', slashCol: '#9affb8' } },
    barbarian: { sc: 1.12, S: { skin: '#e0a878', armor: '#6a4426', trim: '#b8382a', pants: '#4a3a2a', boot: '#2a1c10', face: 'human', bulk: 1.35, weapon: 'axe', wlen: 18, offhand: 'axe', horns: true, helm: 'cap', helmCol: '#8a7a5a', cape: '#7a2a1a', slashCol: '#ff9a6a', weaponCol: '#c8d0dc' } },
    assassin:  { sc: 0.98, S: { skin: '#d8a880', armor: '#2c2a3a', trim: '#8a3ab8', pants: '#1e1c28', boot: '#14121c', face: 'human', bulk: 0.95, weapon: 'dagger', wlen: 15, offhand: 'dagger', helm: 'hood', helmCol: '#241f32', cape: '#241f32', slashCol: '#d8a0ff', weaponCol: '#c8b8e0' } }
  };
  SOLDIERS.reinforcement = SOLDIERS.footman;

  /* ---------------------------------------------------------- DISPATCH */
  var RIG_H = { h: 52, wolf: 32, bat: 26, slime: 32, spider: 24, wraith: 44, hydra: 92, dragon: 96 };
  function statusTint(e) {
    if (e.burn) return { c: '#ff8a3a', a: 0.2 + 0.1 * sin(timeNow * 18) };
    if (e.poison) return { c: '#8fd04a', a: 0.26 };
    if (e.slow) return { c: '#7fc8ff', a: 0.3 };
    return null;
  }
  function bossAura(c, def, e, sc) {
    var ph = clamp((e.phase || 1) - 1, 0, 2), col = def.aura[ph], pulse = 0.55 + 0.25 * sin(timeNow * 3 + ph), r = (def.shR || 30) * sc * (1.2 + ph * 0.18);
    c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = pulse * (e.death ? 1 - e.death : 1);
    var g = c.createRadialGradient(0, -6 * sc, 4, 0, -6 * sc, r); g.addColorStop(0, col + 'aa'); g.addColorStop(1, col + '00'); c.fillStyle = g; c.beginPath(); c.ellipse(0, -4 * sc, r, r * 0.55, 0, 0, TAU); c.fill(); c.restore();
  }

  function renderBody(c, e, def, S, kind) {
    var tt = e.t != null ? e.t : timeNow, dir = e.dir || 1, sc = (e.scale || 1) * (def.sc || 1), dth = e.death || 0, anim = dth > 0 ? 'DEATH' : (e.anim || 'IDLE');
    var lift = (e.flying ? 24 : def.fly || 0) * sc, alpha = 1, fall = 0;
    c.save(); c.translate(e.x, e.y);
    if (dth > 0) { fall = ease(min(1, dth / 0.45)); alpha = dth > 0.6 ? max(0, 1 - (dth - 0.6) / 0.4) : 1; }
    c.globalAlpha *= alpha;
    groundShadow(c, 0, 0, (def.shR || (S ? 13 * (S.bulk || 1) : 14)) * sc * (1 - fall * 0.2), 5.4 * sc, lift ? 0.2 : 0.32);
    if (def.boss && !dth) bossAura(c, def, e, sc);
    if (lift) c.translate(0, -lift + (dth ? fall * lift : 0));
    if (dth > 0) { c.rotate(-dir * fall * (def.rig === 'h' ? 1.5 : 0.6)); c.translate(0, fall * 4); }
    c.scale(dir * sc, sc);
    Q.flash = e.flash || 0; Q.tint = statusTint(e);
    var ee = anim === e.anim ? e : (function () { var o = {}; for (var k in e) o[k] = e[k]; o.anim = anim; return o; })();
    if (def.rig === 'h') {
      var p = poseOf(ee, def, tt);
      if (dth > 0) { p.arm = 0.9 + fall * 0.5; p.sh = 0.6; p.lean = 0; p.f = [-5 - fall * 3, 0, 6 + fall * 3, 0]; p.bob = 0; }
      humanoid(c, S, p, tt);
    } else if (def.rig === 'wolf') drawWolf(c, def, null, ee, tt);
    else if (def.rig === 'bat') drawBat(c, def, null, ee, tt);
    else if (def.rig === 'slime') drawSlime(c, def, null, ee, tt);
    else if (def.rig === 'spider') drawSpider(c, def, null, ee, tt);
    else if (def.rig === 'wraith') drawWraith(c, def, null, ee, tt);
    else if (def.rig === 'hydra') drawHydra(c, def, null, ee, tt);
    else if (def.rig === 'dragon') drawDragon(c, def, null, ee, tt);
    Q.flash = 0; Q.tint = null;
    c.restore();
  }

  function hpBar(c, x, y, w, ratio, boss) {
    ratio = clamp(ratio, 0, 1); var h = boss ? 7 : 5;
    c.save(); c.translate(x - w / 2, y);
    c.fillStyle = INK; c.beginPath(); c.roundRect ? c.roundRect(-2, -2, w + 4, h + 4, 3) : c.rect(-2, -2, w + 4, h + 4); c.fill();
    c.fillStyle = '#3a1814'; c.fillRect(0, 0, w, h);
    var col = ratio > 0.5 ? '#58c83a' : ratio > 0.25 ? '#e8b82a' : '#d8362a';
    c.fillStyle = col; c.fillRect(0, 0, w * ratio, h); c.fillStyle = 'rgba(255,255,255,.4)'; c.fillRect(0, 0, w * ratio, h * 0.4);
    c.restore();
  }

  function drawEnemy(c, e) {
    var def = ENEMIES[e.type] || ENEMIES.goblin;
    renderBody(c, e, def, def.S, 'enemy');
    if (e.maxHp && e.hp < e.maxHp && !(e.death > 0) && !def.boss) {
      var sc = (e.scale || 1) * (def.sc || 1), lift = (e.flying ? 24 : def.fly || 0) * sc;
      hpBar(c, e.x, e.y - lift - RIG_H[def.rig] * sc * (def.rig === 'h' && def.S.hs > 1 ? 1.02 : 0.94) - 6, clamp(24 * sc, 24, 54), e.hp / e.maxHp, false);
    }
  }
  function drawSoldier(c, s) {
    var def = SOLDIERS[s.kind] || SOLDIERS.footman, e = { x: s.x, y: s.y, dir: s.dir, anim: s.anim, t: s.t, atk: s.atk, flash: s.flash, death: s.death, id: s.id, speed: 40, scale: s.scale };
    if (def.aura && !(s.death > 0)) {
      c.save(); c.translate(s.x, s.y); c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.28 + 0.1 * sin(timeNow * 3 + (s.id || 0));
      var g = c.createRadialGradient(0, -20, 2, 0, -20, 30); g.addColorStop(0, def.aura); g.addColorStop(1, 'rgba(255,241,176,0)'); c.fillStyle = g; c.beginPath(); c.arc(0, -20, 30, 0, TAU); c.fill(); c.restore();
    }
    renderBody(c, e, { rig: 'h', sc: def.sc }, def.S, 'soldier');
    if (s.maxHp && s.hp < s.maxHp && !(s.death > 0)) hpBar(c, s.x, s.y - 54 * def.sc, 22, s.hp / s.maxHp, false);
  }
  function drawBossHpBar() { /* boss HP is shown in the DOM HUD (#boss-bar) */ }

  /* ==========================================================================
     TOWER BUILDING KIT — masonry, timber, roofs, banners, little rigged defenders
     Every tower is drawn with its ground-centre at (0,0), ~64 wide, up to ~110 tall.
     ========================================================================== */
  var WOOD = '#8a5a30', WOOD_D = '#5e3b1e', STONE = '#9a968a', STONE_L = '#b4b0a2';

  function masonryP(c, path, bx, by, bw, bh, col, rowH, brickW, lw) {
    cel(c, path, col, lw || 2.8);
    c.save(); c.beginPath(); path(c); c.clip();
    c.strokeStyle = 'rgba(32,20,12,.4)'; c.lineWidth = 1.1; c.beginPath();
    var yy, xx, row = 0;
    for (yy = by + rowH; yy < by + bh; yy += rowH) { c.moveTo(bx, yy); c.lineTo(bx + bw, yy); }
    for (yy = by, row = 0; yy < by + bh; yy += rowH, row++) for (xx = bx + (row % 2) * brickW / 2 + brickW; xx < bx + bw; xx += brickW) { c.moveTo(xx, yy); c.lineTo(xx, min(yy + rowH, by + bh)); }
    c.stroke();
    if (Q.detail > 1) {                                 // a few lighter bricks + moss for hand-made variation
      c.fillStyle = 'rgba(255,245,210,.14)'; var s = (bx * 7 + by * 13) | 0;
      for (yy = by, row = 0; yy < by + bh; yy += rowH, row++) for (xx = bx + (row % 2) * brickW / 2; xx < bx + bw; xx += brickW) { s = (s * 1103515245 + 12345) & 0x7fffffff; if (s % 5 === 0) c.fillRect(xx + 1, yy + 1, brickW - 2, rowH - 2); }
      c.fillStyle = 'rgba(80,130,50,.55)'; c.beginPath(); c.ellipse(bx + bw * 0.2, by + bh - 2, bw * 0.22, 4.5, 0, PI, TAU); c.fill(); c.beginPath(); c.ellipse(bx + bw * 0.78, by + bh - 1, bw * 0.14, 3.4, 0, PI, TAU); c.fill();
    }
    c.restore();
    c.beginPath(); path(c); c.lineWidth = lw || 2.8; c.strokeStyle = INK; c.lineJoin = 'round'; c.stroke();
  }
  function stoneBlock(c, x, y, w, h, col, rowH, brickW) { masonryP(c, pRR(x, y, w, h, 2.5), x, y, w, h, col || STONE, rowH || 7, brickW || 11); }
  function taperTower(c, cx, yb, wb, yt, wt, col, rowH) {   // trapezoid masonry body
    masonryP(c, pPoly([cx - wb / 2, yb, cx - wt / 2, yt, cx + wt / 2, yt, cx + wb / 2, yb]), cx - wb / 2, yt, wb, yb - yt, col || STONE, rowH || 7, 11);
  }
  function crenels(c, x, y, w, n, h, col) {
    var mw = w / (n * 2 - 1);
    for (var i = 0; i < n; i++) R(c, x + i * mw * 2, y - h, mw, h + 1, 1, col || STONE_L, 2.2);
  }
  function basePlate(c, w, col) {
    cel(c, pBlob([-w, -2, -w * 0.62, -12, w * 0.62, -12, w, -2, w * 0.7, 6, -w * 0.7, 6]), col || '#8a8578', 3);
    c.save(); c.beginPath(); pBlob([-w, -2, -w * 0.62, -12, w * 0.62, -12, w, -2, w * 0.7, 6, -w * 0.7, 6])(c); c.clip();
    c.strokeStyle = 'rgba(30,20,12,.35)'; c.lineWidth = 1; c.beginPath(); for (var i = -w; i < w; i += 9) { c.moveTo(i, -12); c.lineTo(i - 3, 6); } c.moveTo(-w, -4); c.lineTo(w, -4); c.stroke(); c.restore();
  }
  function roofCone(c, cx, yb, w, h, col, trim) {
    cel(c, pBlob([cx - w / 2 - 3, yb + 1, cx - w / 2 + 2, yb - h * 0.45, cx, yb - h, cx + w / 2 - 2, yb - h * 0.45, cx + w / 2 + 3, yb + 1, cx, yb + 5]), col, 3);
    c.save(); c.strokeStyle = 'rgba(25,14,8,.35)'; c.lineWidth = 1.1; c.beginPath(); for (var i = 1; i < 5; i++) { var t = i / 5, ww = w / 2 * (1 - t); c.moveTo(cx - ww, yb - h * t + 1); c.quadraticCurveTo(cx, yb - h * t + 5, cx + ww, yb - h * t + 1); } c.stroke(); c.restore();
    if (trim) { c.fillStyle = trim; ink(c, 1.6); c.beginPath(); c.ellipse(cx, yb + 2, w / 2 + 3, 4, 0, 0, PI); c.fill(); c.stroke(); }
  }
  function beam(c, x1, y1, x2, y2, w) { limb(c, x1, y1, x2, y2, w || 4, WOOD); }
  function banner(c, x, y, len, col, tt, id, trim, h) {         // pole + sine-rippled flag
    h = h || 12; beam(c, x, y, x, y - len - 4, 2.4);
    var n = 6, top = y - len, pts = [], pts2 = [], i;
    for (i = 0; i <= n; i++) { var u = i / n, amp = 1.2 + u * 4; pts.push(x + 1 + u * 19, top + sin(tt * 5.2 + id + u * 4) * amp + u * 2.2); }
    for (i = n; i >= 0; i--) { var v = i / n, am = 1.2 + v * 4; pts2.push(x + 1 + v * 19 - (v > 0.8 ? 5 : 0), top + h + sin(tt * 5.2 + id + v * 4 + 0.4) * am + v * 2.2); }
    cel(c, pPoly(pts.concat(pts2)), col, 2.2);
    if (trim) { c.strokeStyle = trim; c.lineWidth = 1.8; c.beginPath(); c.moveTo(pts[0] + 3, pts[1] + h / 2); c.lineTo(pts[8] , pts[9] + h / 2); c.stroke(); }
    E(c, x, y - len - 5, 2.4, 2.4, '#e8c24a', 1.4);
  }
  function archWindow(c, x, y, w, h, glow) {
    c.save(); c.beginPath(); c.moveTo(x - w / 2, y + h); c.lineTo(x - w / 2, y + w / 2); c.arc(x, y + w / 2, w / 2, PI, 0); c.lineTo(x + w / 2, y + h); c.closePath();
    c.fillStyle = glow || '#1a120d'; c.fill(); c.lineWidth = 2; c.strokeStyle = INK; c.stroke(); c.restore();
  }
  function torchFlame(c, x, y, tt, id, s) {
    s = s || 1; var f = sin(tt * 13 + id * 3) * 0.12 + sin(tt * 7.3 + id) * 0.08;
    beam(c, x, y, x, y + 7 * s, 2.2);
    c.save(); c.globalCompositeOperation = 'lighter'; var g = c.createRadialGradient(x, y - 3 * s, 1, x, y - 3 * s, 14 * s); g.addColorStop(0, 'rgba(255,190,80,.55)'); g.addColorStop(1, 'rgba(255,120,30,0)'); c.fillStyle = g; c.beginPath(); c.arc(x, y - 3 * s, 14 * s, 0, TAU); c.fill(); c.restore();
    cel(c, function (k) { k.moveTo(x - 2.6 * s, y); k.quadraticCurveTo(x - 4 * s, y - 6 * s, x + f * 3, y - (11 + f * 8) * s); k.quadraticCurveTo(x + 4 * s, y - 5 * s, x + 2.6 * s, y); k.closePath(); }, '#ff9a2a', 1.6);
    cel(c, function (k) { k.moveTo(x - 1.2 * s, y); k.quadraticCurveTo(x - 1.8 * s, y - 3.4 * s, x + f, y - 6 * s); k.quadraticCurveTo(x + 2 * s, y - 3 * s, x + 1.2 * s, y); k.closePath(); }, '#ffe066', 1);
  }

  /* little rigged archer / musketeer standing on a platform */
  function shooter(c, x, y, aim, fire, tt, id, o) {
    o = o || {}; var dir = cos(aim) >= 0 ? 1 : -1, br = sin(tt * 2.4 + id), rifle = o.weapon === 'rifle', pull = clamp(1 - fire * 3, 0, 1) * (rifle ? 0 : 0.9), rec = fire > 0.6 ? (fire - 0.6) * 5 : 0;
    c.save(); c.translate(x, y + br * 0.4); c.scale(dir * (o.s || 1), o.s || 1); Q.flash = 0;
    var ang = dir > 0 ? aim : PI - aim; ang = clamp(ang, -1.3, 1.3);
    limb(c, -2, -7, -3, 0, 3.6, o.pants || '#4a3a2a'); limb(c, 2.4, -7, 3.4, 0, 3.6, o.pants || '#4a3a2a');
    R(c, -5, -17, 10, 11, 4, o.cloth || '#4f7a3a', 2.2); R(c, -5, -9.4, 10, 2.4, 1, '#5a3a1a', 1.2);
    E(c, 0, -22.5, 5.2, 5.4, o.skin || '#e8b98c', 2.2);
    if (o.hat === 'tricorn') { P(c, [-8, -23, -3, -29, 3, -29, 8, -23, 0, -25], '#2e2e3a', 1.8); P(c, [-8, -23, -3, -29, -1, -23], '#c0392b', 1.2); }
    else if (o.hat === 'cap') cel(c, function (k) { k.moveTo(-5.6, -23); k.quadraticCurveTo(-5.6, -29.6, 0, -29.6); k.quadraticCurveTo(5.6, -29.6, 5.6, -23); k.quadraticCurveTo(0, -25, -5.6, -23); k.closePath(); }, o.hatCol || '#7a5a34', 1.8);
    else cel(c, function (k) { k.moveTo(-6, -17); k.quadraticCurveTo(-8, -29, 0, -30); k.quadraticCurveTo(7, -29, 6, -21); k.quadraticCurveTo(2, -24, -1, -23); k.quadraticCurveTo(-3, -21, -3, -17); k.closePath(); }, o.hatCol || '#3a5a2a', 2);
    c.fillStyle = INK; c.beginPath(); c.arc(2.4, -23, 0.9, 0, TAU); c.fill();
    c.save(); c.translate(1, -15); c.rotate(ang);                     // aiming arms + weapon rotate toward the target
    if (rifle) {
      c.translate(-rec * 2, 0); R(c, -7, -1.6, 30, 3.2, 1, '#5a3a1a', 1.8); R(c, 7, -1, 22, 2, 0.6, '#6a6e76', 1.4); R(c, -10, -2.2, 7, 4.6, 1.6, '#7a4a22', 1.6);
      limb(c, 0, 1, 9, 0.6, 3, o.cloth || '#4f7a3a'); limb(c, -4, 1.4, 3, 0.6, 3, o.cloth || '#4f7a3a');
      if (fire > 0.82) { c.save(); c.globalCompositeOperation = 'lighter'; var g = c.createRadialGradient(30, 0, 1, 30, 0, 12); g.addColorStop(0, '#fff6c0'); g.addColorStop(1, 'rgba(255,140,30,0)'); c.fillStyle = g; c.beginPath(); c.arc(30, 0, 12, 0, TAU); c.fill(); c.restore(); }
    } else {
      limb(c, 0, 0, 11, 0, 3, o.cloth || '#4f7a3a');                  // bow arm
      c.strokeStyle = INK; c.lineWidth = 5; c.lineCap = 'round'; c.beginPath(); c.moveTo(13, -11); c.quadraticCurveTo(21, 0, 13, 11); c.stroke();
      c.strokeStyle = o.bowCol || '#9a6a34'; c.lineWidth = 2.6; c.stroke();
      var sx = 13 - pull * 11, sy = 0; c.strokeStyle = '#f1e8c8'; c.lineWidth = 1; c.beginPath(); c.moveTo(13, -11); c.lineTo(sx, sy); c.lineTo(13, 11); c.stroke();
      if (pull > 0.1 || fire < 0.05) { c.strokeStyle = INK; c.lineWidth = 3; c.beginPath(); c.moveTo(sx, 0); c.lineTo(20, 0); c.stroke(); c.strokeStyle = '#d8c8a0'; c.lineWidth = 1.5; c.stroke(); P(c, [20, -2, 25, 0, 20, 2], '#c9c9c9', 1.2); }
      limb(c, 0, 0.5, sx, sy, 3, o.cloth || '#4f7a3a');
    }
    c.restore(); c.restore();
  }

  /* ================================================================ ARCHER */
  function towerArcher(c, tw, tt) {
    var t = tw.tier, sp = tw.spec, id = tw.id || 0, aim = tw.aim || 0, fire = tw.fire || 0, gh = 0;
    if (t === 4 && sp === 'a') {                            // RANGERS' LODGE — living tree fortress
      basePlate(c, 36, '#7a7466');
      cel(c, pBlob([-16, -4, -11, -34, -9, -70, 9, -70, 11, -34, 16, -4, 0, 2]), '#6a4426', 3);
      c.strokeStyle = 'rgba(25,14,8,.5)'; c.lineWidth = 1.4; c.beginPath(); for (var k = -8; k <= 8; k += 5) { c.moveTo(k, -2); c.quadraticCurveTo(k + 2, -30, k - 1, -66); } c.stroke();
      arcDoor(c, 0, -2, 11, 17);
      beam(c, -26, -62, 26, -62, 6); R(c, -28, -66, 56, 6, 2, WOOD, 2.4); [[-22, -68], [22, -68]].forEach(function (q) { beam(c, q[0], q[1], q[0], q[1] - 12, 3); });
      B(c, [-34, -64, -28, -84, -12, -94, 6, -98, 24, -92, 34, -76, 30, -62, 10, -66, -14, -62], '#3f7a34', 3);
      B(c, [-22, -78, -8, -92, 10, -90, 20, -80, 6, -72, -10, -72], '#5ea84a', 2.2);
      c.fillStyle = 'rgba(210,250,150,.55)'; [[-16, -86], [6, -92], [18, -82]].forEach(function (q) { c.beginPath(); c.ellipse(q[0], q[1], 5, 2.8, -0.4, 0, TAU); c.fill(); });
      shooter(c, -14, -66, aim, fire, tt, id, { hat: 'hood', cloth: '#3f6a34', hatCol: '#2f5a28', bowCol: '#c9a05a' }); shooter(c, 14, -66, aim, fire * 0.95, tt, id + 1.7, { hat: 'hood', cloth: '#3f6a34', hatCol: '#2f5a28', bowCol: '#c9a05a' });
      banner(c, 0, -90, 14, '#2f7a3a', tt, id, '#e8c24a');
      P(c, [-8, -40, -14, -50, -10, -42], '#eadfc2', 1.6); P(c, [8, -40, 14, -50, 10, -42], '#eadfc2', 1.6);
      if (Q.detail > 0 && (tt * 2 + id) % 4 < 0.05) fx.emit('leaf', tw.x - 12, tw.y - 85, { n: 1 });
      return 100;
    }
    if (t === 4 && sp === 'b') {                            // MUSKETEER GARRISON — red brick fort
      basePlate(c, 38);
      taperTower(c, 0, -4, 52, -74, 44, '#b4553a', 7);
      c.fillStyle = '#f2e8d0'; ink(c, 1.8); [-30, -52].forEach(function (yy) { c.beginPath(); c.rect(-24, yy, 48, 4); c.fill(); c.stroke(); });
      archWindow(c, 0, -26, 9, 14, '#241512'); archWindow(c, 0, -60, 7, 10, '#241512'); arcDoor(c, 0, -4, 12, 16);
      R(c, -28, -80, 56, 8, 2, '#c4664a', 2.6); crenels(c, -28, -80, 56, 5, 7, '#cf7656');
      shooter(c, -12, -80, aim, fire, tt, id, { hat: 'tricorn', cloth: '#2f4f8a', weapon: 'rifle', pants: '#e8e4d4' }); shooter(c, 13, -80, aim, fire * 0.92, tt, id + 2, { hat: 'tricorn', cloth: '#2f4f8a', weapon: 'rifle', pants: '#e8e4d4' });
      banner(c, 0, -86, 22, '#c0392b', tt, id, '#f2e8d0', 14);
      if (fire > 0.8 && Q.detail > 0 && Math.random() < 0.5) fx.emit('smoke', tw.x + cos(aim) * 20, tw.y - 90 + sin(aim) * 10, { n: 1, color: '#c8c8c8' });
      return 100;
    }
    if (t === 4 && sp === 'c') {                            // CROSSBOW FORT — iron-banded keep, giant mounted crossbow, gold war-standard
      basePlate(c, 40, '#6e7684');
      if (Q.detail > 0) runeRing(c, 0, 2, 50, 15, tt, '#ffd25a', 1.2, 8);          // range-aura sigil on the ground
      taperTower(c, 0, -4, 50, -66, 40, '#6a7488', 7);
      c.fillStyle = '#3a4252'; ink(c, 1.8); [[-24, 48], [-46, 40]].forEach(function (q) { c.beginPath(); c.rect(-q[1] / 2, q[0], q[1], 4); c.fill(); c.stroke(); });
      archWindow(c, 0, -30, 6, 12, '#1b1410'); arcDoor(c, 0, -4, 11, 15);
      R(c, -31, -72, 62, 8, 2, '#7a8498', 2.6); crenels(c, -31, -72, 62, 5, 7, '#8a94a8');
      shooter(c, -22, -72, aim, fire, tt, id, { hat: 'cap', cloth: '#3a4a7a', hatCol: '#aab4c0' });
      c.save(); c.translate(0, -86); c.rotate(aim); var rc = fire > 0.5 ? (fire - 0.5) * 7 : 0;
      R(c, -12 - rc, -3, 42, 6, 2, WOOD, 2.2);
      P(c, [6, -3, 12, -25, 16, -25, 12, -3], '#3a4252', 2); P(c, [6, 3, 12, 25, 16, 25, 12, 3], '#3a4252', 2);
      c.strokeStyle = '#efe8d0'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(14, -25); c.lineTo(fire > 0.05 ? 14 : 6, 0); c.lineTo(14, 25); c.stroke();
      if (fire < 0.45) P(c, [-2, -1.5, 34, -1.5, 41, 0, 34, 1.5, -2, 1.5], '#d8dee8', 1.4);
      c.restore();
      banner(c, 26, -76, 26, '#2f66cf', tt, id, '#ffd25a', 15);
      if (fire > 0.8 && Q.detail > 0 && Math.random() < 0.4) fx.emit('spark', tw.x + cos(aim) * 30, tw.y - 86 + sin(aim) * 14, { n: 1, color: '#e8e0c8' });
      return 108;
    }
    basePlate(c, t === 1 ? 32 : 36);
    if (t === 1) {                                           // wooden watchtower
      beam(c, -16, -4, -13, -44, 5); beam(c, 16, -4, 13, -44, 5); beam(c, -15, -8, 14, -40, 2.6); beam(c, 15, -8, -14, -40, 2.6);
      R(c, -20, -50, 40, 7, 2, WOOD, 2.6); R(c, -19, -64, 38, 15, 2, '#9a6a3a', 2.4);
      c.strokeStyle = 'rgba(30,16,8,.45)'; c.lineWidth = 1.2; c.beginPath(); for (var j = -12; j < 19; j += 8) { c.moveTo(j, -63); c.lineTo(j, -50); } c.stroke();
      shooter(c, 0, -50, aim, fire, tt, id);
      roofCone(c, 0, -62, 46, 24, '#c9a24a', '#a8822a');
      banner(c, 0, -84, 10, '#c0392b', tt, id, '#f2e8d0'); gh = 98;
    } else if (t === 2) {                                    // stone tower, red tiled roof
      taperTower(c, 0, -4, 42, -62, 36, STONE, 7);
      arcDoor(c, 0, -4, 10, 14); archWindow(c, 0, -38, 5, 11);
      R(c, -24, -68, 48, 8, 2, WOOD, 2.6); crenels(c, -24, -68, 48, 5, 7, STONE_L);
      shooter(c, 0, -68, aim, fire, tt, id);
      R(c, -22, -92, 3.2, 24, 1, WOOD_D, 1.8); R(c, 19, -92, 3.2, 24, 1, WOOD_D, 1.8);
      roofCone(c, 0, -90, 50, 24, '#b6452f', '#8a3220');
      banner(c, 0, -110, 12, '#2e5fa8', tt, id, '#f2e8d0'); gh = 118;
    } else {                                                 // tier 3 — tall stone keep with hoardings
      taperTower(c, 0, -4, 48, -80, 40, STONE, 7);
      c.fillStyle = '#7a7568'; ink(c, 1.8); c.beginPath(); c.rect(-22, -48, 44, 4); c.fill(); c.stroke();
      arcDoor(c, 0, -4, 11, 15); archWindow(c, 0, -30, 5, 11); archWindow(c, 0, -62, 5, 10);
      R(c, -29, -86, 58, 8, 2, WOOD, 2.6); [-24, -8, 8, 24].forEach(function (xx) { R(c, xx - 2.5, -100, 5, 15, 1, '#9a6a3a', 1.8); });
      crenels(c, -29, -86, 58, 6, 7, STONE_L);
      shooter(c, -11, -86, aim, fire, tt, id); shooter(c, 12, -86, aim, fire * 0.94, tt, id + 2.1);
      roofCone(c, 0, -102, 64, 22, '#2e5fa8', '#c9992e');
      banner(c, 0, -121, 14, '#c0392b', tt, id, '#e8c24a'); torchFlame(c, -23, -44, tt, id, 0.9); torchFlame(c, 23, -44, tt, id + 2, 0.9); gh = 130;
    }
    return gh;
  }
  function arcDoor(c, x, y, w, h) {
    c.save(); c.beginPath(); c.moveTo(x - w, y); c.lineTo(x - w, y - h + w); c.arc(x, y - h + w, w, PI, 0); c.lineTo(x + w, y); c.closePath(); c.fillStyle = '#1c130e'; c.fill(); c.lineWidth = 2.4; c.strokeStyle = INK; c.stroke();
    c.fillStyle = '#5a3a1e'; c.beginPath(); c.moveTo(x - w + 1.6, y); c.lineTo(x - w + 1.6, y - h + w); c.arc(x, y - h + w, w - 1.6, PI, 0); c.lineTo(x + w - 1.6, y); c.closePath(); c.globalAlpha = 0.65; c.fill(); c.restore();
  }

  /* ================================================================ BARRACKS */
  function barDoor(c, x, y, w, h, open, col) {          // arched door whose planks swing open when a soldier marches out
    arcDoor(c, x, y, w, h);
    if (open < 0.98) {
      c.save(); c.beginPath(); c.moveTo(x - w, y); c.lineTo(x - w, y - h + w); c.arc(x, y - h + w, w, PI, 0); c.lineTo(x + w, y); c.closePath(); c.clip();
      var wd = w * 2 * (1 - open * 0.9) * 0.5;
      [[x - w, 1], [x + w, -1]].forEach(function (s) {
        c.save(); c.translate(s[0], 0); c.scale(1 - open * 0.85, 1); var px = s[1] > 0 ? 0 : -w;
        c.fillStyle = col || '#7a4a24'; ink(c, 1.8); c.fillRect(px, y - h - 2, w, h + 2); c.strokeRect(px, y - h - 2, w, h + 2);
        c.strokeStyle = 'rgba(20,10,4,.5)'; c.lineWidth = 1; c.beginPath(); c.moveTo(px + w / 2, y - h); c.lineTo(px + w / 2, y); c.stroke();
        c.fillStyle = '#c9c9c9'; c.beginPath(); c.arc(px + (s[1] > 0 ? w - 2 : 2), y - h * 0.4, 1.2, 0, TAU); c.fill(); c.restore();
      }); c.restore();
    }
  }
  function towerBarracks(c, tw, tt) {
    var t = tw.tier, sp = tw.spec, id = tw.id || 0, dr = tw.door || 0;
    if (t === 4 && sp === 'a') {                          // HOLY ORDER — marble chapel, golden dome
      basePlate(c, 40, '#a8a498');
      masonryP(c, pRR(-30, -50, 60, 46, 3), -30, -50, 60, 46, '#eee8d6', 8, 13);
      [-26, 26].forEach(function (xx) { R(c, xx - 3.4, -52, 6.8, 50, 2, '#f8f3e4', 2.2); });
      c.fillStyle = '#e8c24a'; ink(c, 1.6); c.beginPath(); c.rect(-30, -52, 60, 4); c.fill(); c.stroke();
      barDoor(c, 0, -4, 11, 20, dr, '#d8c890'); archWindow(c, -17, -38, 6, 14, '#ffe08a'); archWindow(c, 17, -38, 6, 14, '#ffe08a');
      cel(c, function (k) { k.moveTo(-26, -52); k.quadraticCurveTo(-30, -82, 0, -90); k.quadraticCurveTo(30, -82, 26, -52); k.closePath(); }, '#e8c24a', 3);
      c.strokeStyle = 'rgba(120,70,10,.55)'; c.lineWidth = 1.4; c.beginPath(); [-14, 0, 14].forEach(function (xx) { c.moveTo(xx * 1.1, -54); c.quadraticCurveTo(xx * 0.9, -76, xx * 0.15, -89); }); c.stroke();
      R(c, -2, -112, 4, 24, 1, '#e8c24a', 2); R(c, -8, -106, 16, 4, 1, '#e8c24a', 2);
      c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.3 + 0.12 * sin(tt * 2 + id); var g = c.createRadialGradient(0, -100, 2, 0, -100, 34); g.addColorStop(0, '#fff6c0'); g.addColorStop(1, 'rgba(255,246,192,0)'); c.fillStyle = g; c.beginPath(); c.arc(0, -100, 34, 0, TAU); c.fill(); c.restore();
      banner(c, -34, -50, 22, '#f4efe0', tt, id, '#e8c24a'); banner(c, 34, -50, 22, '#f4efe0', tt, id + 2, '#e8c24a'); return;
    }
    if (t === 4 && sp === 'b') {                          // ASSASSINS' GUILD — shadowed hideout
      basePlate(c, 40, '#5a566a');
      masonryP(c, pRR(-30, -46, 60, 42, 3), -30, -46, 60, 42, '#3c3850', 8, 12);
      cel(c, pPoly([-38, -44, -24, -70, 24, -70, 38, -44]), '#241f32', 3);
      c.strokeStyle = 'rgba(160,100,220,.4)'; c.lineWidth = 1.2; c.beginPath(); for (var i = -3; i <= 3; i++) { c.moveTo(i * 8, -69); c.lineTo(i * 10.4, -45); } c.stroke();
      barDoor(c, 0, -4, 10, 18, dr, '#2e2a3e');
      [[-20, -30], [20, -30]].forEach(function (q, k) { beam(c, q[0], q[1] - 6, q[0], q[1] - 2, 1.4); cel(c, pRR(q[0] - 3.4, q[1] - 2, 6.8, 9, 3), '#8a3ab8', 1.6); c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.5 + 0.2 * sin(tt * 4 + k); var g2 = c.createRadialGradient(q[0], q[1] + 2.5, 1, q[0], q[1] + 2.5, 16); g2.addColorStop(0, '#d89aff'); g2.addColorStop(1, 'rgba(160,80,220,0)'); c.fillStyle = g2; c.beginPath(); c.arc(q[0], q[1] + 2.5, 16, 0, TAU); c.fill(); c.restore(); });
      [-10, 0, 10].forEach(function (xx, k) { P(c, [xx - 1.4, -44, xx, -44 + 9 + (k % 2) * 3 , xx + 1.4, -44], '#c8c0d8', 1.2); });
      banner(c, 30, -66, 24, '#2a2438', tt, id, '#8a3ab8', 16);
      cel(c, function (k) { k.arc(0, -78, 6, 0.5, TAU - 0.5); k.arc(2.6, -78, 4.6, TAU - 0.9, 0.9, true); k.closePath(); }, '#d8c8f0', 1.6);
      if (Q.detail > 0 && (tt * 3 + id) % 1 < 0.04) fx.emit('smoke', tw.x - 20, tw.y - 4, { n: 1, color: '#5a4a6a' }); return;
    }
    if (t === 4 && sp === 'c') {                          // BARBARIAN HALL — timber longhouse, horned gable, crossed axes
      basePlate(c, 44, '#6a5a44');
      R(c, -34, -44, 68, 40, 3, '#8a5a30', 3);
      c.strokeStyle = 'rgba(30,16,8,.5)'; c.lineWidth = 1.3; c.beginPath(); for (var bj = -28; bj < 34; bj += 8) { c.moveTo(bj, -43); c.lineTo(bj, -5); } c.stroke();
      P(c, [-44, -42, -30, -66, 30, -66, 44, -42], '#5a3a1e', 3);
      c.strokeStyle = 'rgba(0,0,0,.35)'; c.lineWidth = 1.2; c.beginPath(); for (var bk = -30; bk <= 30; bk += 10) { c.moveTo(bk * 0.92, -65); c.lineTo(bk * 1.2, -43); } c.stroke();
      [-1, 1].forEach(function (sd) { B(c, [sd * 28, -64, sd * 36, -72, sd * 42, -88, sd * 35, -83, sd * 29, -75], '#efe6c8', 2.2); });
      barDoor(c, 0, -4, 13, 22, dr, '#4a2c14');
      [[-23, -30, '#b8382a'], [23, -30, '#2f66cf']].forEach(function (q) { E(c, q[0], q[1], 8.5, 8.5, q[2], 2.2); E(c, q[0], q[1], 2.8, 2.8, '#c8c8d0', 1.4); });
      [-1, 1].forEach(function (sd) { c.save(); c.translate(0, -52); c.rotate(sd * 0.62); beam(c, 0, 8, 0, -18, 2.8); P(c, [sd * 2, -18, sd * 13, -25, sd * 14, -9, sd * 2, -12], '#c8d0dc', 1.6); c.restore(); });
      E(c, 0, -52, 4.4, 4.4, '#efe6c8', 1.8);
      torchFlame(c, -38, -30, tt, id, 1); torchFlame(c, 38, -30, tt, id + 1, 1);
      banner(c, 0, -68, 24, '#8a1f1a', tt, id, '#efe6c8', 15);
      if (Q.detail > 0 && (tt * 3 + id) % 1 < 0.04) fx.emit('smoke', tw.x + 20, tw.y - 70, { n: 1, color: '#9a8a7a' }); return;
    }
    basePlate(c, t === 1 ? 32 : 38);
    if (t === 1) {                                         // timber hut with thatched roof
      R(c, -24, -36, 48, 32, 3, '#a8743e', 2.8);
      c.strokeStyle = 'rgba(30,16,8,.45)'; c.lineWidth = 1.2; c.beginPath(); for (var j = -18; j < 24; j += 8) { c.moveTo(j, -35); c.lineTo(j, -5); } c.stroke();
      beam(c, -24, -36, -24, -4, 4.4); beam(c, 24, -36, 24, -4, 4.4); beam(c, -24, -22, 24, -22, 3);
      barDoor(c, 0, -4, 8, 17, dr, '#6a4020');
      cel(c, pBlob([-34, -33, -22, -50, 0, -62, 22, -50, 34, -33, 0, -29]), '#d2ae58', 3);
      c.strokeStyle = 'rgba(100,70,20,.55)'; c.lineWidth = 1.2; c.beginPath(); for (var q = -26; q < 28; q += 6) { c.moveTo(q * 0.9, -36); c.lineTo(q * 0.25, -58 + abs(q) * 0.2); } c.stroke();
      beam(c, 34, -5, 34, -26, 3); beam(c, 26, -22, 42, -22, 3); E(c, 34, -30, 4.4, 4.4, '#d8c090', 1.8);     // training dummy
      banner(c, -18, -56, 14, '#2e5fa8', tt, id, '#f2e8d0', 10); return;
    }
    if (t === 2) {                                         // stone barracks, slate roof
      stoneBlock(c, -28, -48, 56, 44, STONE, 7, 11);
      barDoor(c, 0, -4, 10, 19, dr); archWindow(c, -19, -34, 4, 9); archWindow(c, 19, -34, 4, 9);
      cel(c, pPoly([-36, -46, -22, -70, 22, -70, 36, -46]), '#4a6a9a', 3);
      c.strokeStyle = 'rgba(15,20,40,.4)'; c.lineWidth = 1.2; c.beginPath(); for (var r2 = 1; r2 < 4; r2++) { c.moveTo(-36 + r2 * 4, -46 - r2 * 6); c.lineTo(36 - r2 * 4, -46 - r2 * 6); } c.stroke();
      cel(c, pRR(-10, -58, 20, 8, 3), '#c9992e', 1.6); E(c, 0, -22, 6, 7, '#3f6ab0', 1.8); P(c, [-4, -26, 4, -18, 2, -17, -6, -25], '#e8e4d4', 1); P(c, [4, -26, -4, -18, -2, -17, 6, -25], '#e8e4d4', 1);
      banner(c, 26, -66, 16, '#2e5fa8', tt, id, '#f2e8d0'); torchFlame(c, -34, -26, tt, id, 0.8); torchFlame(c, 34, -26, tt, id + 3, 0.8); return;
    }
    stoneBlock(c, -30, -58, 60, 54, STONE, 7, 12);                 // tier 3 — fortress with twin turrets
    [-1, 1].forEach(function (s) { taperTower(c, s * 32, -4, 24, -78, 22, '#8d897c', 7); crenels(c, s * 32 - 12, -80, 24, 3, 6, STONE_L); roofCone(c, s * 32, -84, 28, 18, '#3f6ab0', '#c9992e'); archWindow(c, s * 32, -52, 4, 10); });
    R(c, -28, -64, 56, 7, 2, WOOD, 2.4); crenels(c, -28, -64, 56, 5, 7, STONE_L);
    barDoor(c, 0, -4, 12, 24, dr);
    c.fillStyle = '#c9992e'; ink(c, 1.6); c.beginPath(); c.arc(0, -40, 7, 0, TAU); c.fill(); c.stroke(); E(c, 0, -40, 4, 4, '#3f6ab0', 1.4);
    banner(c, 0, -80, 22, '#2e5fa8', tt, id, '#e8c24a', 15);
  }

  /* ================================================================== MAGE */
  function crystal(c, x, y, s, col, tt, pulse) {
    var sq = max(0.32, abs(cos(tt * 1.6)));
    c.save(); c.translate(x, y); c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.45 + 0.35 * pulse;
    var g = c.createRadialGradient(0, 0, 1, 0, 0, s * 2.6); g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.beginPath(); c.arc(0, 0, s * 2.6, 0, TAU); c.fill(); c.restore();
    c.save(); c.translate(x, y); c.scale(sq, 1);
    P(c, [0, -s * 1.4, s * 0.8, -s * 0.3, 0, s * 1.4, -s * 0.8, -s * 0.3], col, 2.4);
    c.fillStyle = 'rgba(255,255,255,.55)'; c.beginPath(); c.moveTo(0, -s * 1.3); c.lineTo(-s * 0.7, -s * 0.3); c.lineTo(-s * 0.1, -s * 0.2); c.closePath(); c.fill();
    c.strokeStyle = INK; c.lineWidth = 1.2; c.beginPath(); c.moveTo(-s * 0.8, -s * 0.3); c.lineTo(s * 0.8, -s * 0.3); c.stroke(); c.restore();
  }
  function runeRing(c, x, y, rx, ry, tt, col, speed, glyphs) {
    c.save(); c.translate(x, y);
    c.lineWidth = 5; c.strokeStyle = INK; c.beginPath(); c.ellipse(0, 0, rx, ry, 0, 0, TAU); c.stroke();
    c.lineWidth = 2.6; c.strokeStyle = col; c.beginPath(); c.ellipse(0, 0, rx, ry, 0, 0, TAU); c.stroke();
    c.fillStyle = '#fff'; for (var i = 0; i < glyphs; i++) { var a = tt * speed + i / glyphs * TAU, gx = cos(a) * rx, gy = sin(a) * ry; c.globalAlpha = 0.55 + 0.45 * sin(a * 2); c.fillRect(gx - 1.6, gy - 1.6, 3.2, 3.2); }
    c.restore();
  }
  function orbitStone(c, cx, cy, rx, ry, a, s, col) { var x = cx + cos(a) * rx, y = cy + sin(a) * ry; E(c, x, y, s, s * 0.85, col, 1.8, a); }
  function towerMage(c, tw, tt) {
    var t = tw.tier, sp = tw.spec, id = tw.id || 0, aim = tw.aim || 0, fire = tw.fire || 0, pulse = 0.5 + 0.5 * sin(tt * 3 + id) + fire * 1.5, k;
    if (t === 4 && sp === 'a') {                         // ARCHMAGE — white spire, armillary orb
      basePlate(c, 36, '#a8a8b8');
      taperTower(c, 0, -4, 44, -96, 26, '#d8d8ea', 8); c.fillStyle = '#e8c24a'; ink(c, 1.6); [-30, -62].forEach(function (yy) { c.beginPath(); c.rect(-20, yy, 40, 4); c.fill(); c.stroke(); });
      archWindow(c, 0, -22, 5, 12, '#9ad0ff'); archWindow(c, 0, -48, 4, 10, '#9ad0ff'); arcDoor(c, 0, -4, 8, 11);
      var oy = -128 + sin(tt * 1.4) * 3; runeRing(c, 0, oy, 30, 9, tt, '#e8c24a', 0.9, 8);
      for (k = 0; k < 3; k++) orbitStone(c, 0, oy, 34, 11, tt * 1.1 + k * 2.09, 3.6, '#bcd8ff');
      c.save(); c.translate(0, oy); c.rotate(0.5); runeRing(c, 0, 0, 22, 7, tt, '#9ad0ff', -1.2, 6); c.restore();
      crystal(c, 0, oy, 14, '#6fb8ff', tt, pulse); runeRing(c, 0, oy + 2, 30, 9, -tt, 'rgba(0,0,0,0)', 0.6, 0);
      if (Q.detail > 0 && Math.random() < 0.08) fx.emit('magic', tw.x + (Math.random() - 0.5) * 40, tw.y + oy, { n: 1, color: '#9ad0ff', r: 20 }); return;
    }
    if (t === 4 && sp === 'b') {                         // NECROMANCER — obsidian spire, green skull flame
      basePlate(c, 36, '#4a4a58');
      if (Q.detail > 0) { c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.28; var mg = c.createRadialGradient(0, 0, 4, 0, 0, 52); mg.addColorStop(0, '#7aff9a'); mg.addColorStop(1, 'rgba(60,200,100,0)'); c.fillStyle = mg; c.beginPath(); c.ellipse(0, 2, 52, 18, 0, 0, TAU); c.fill(); c.restore(); }
      taperTower(c, 0, -4, 42, -92, 22, '#34304a', 8);
      c.strokeStyle = '#e8e0c8'; c.lineWidth = 3; c.lineCap = 'round'; for (k = 0; k < 5; k++) { c.beginPath(); c.moveTo(-18 + k * 2, -12 - k * 14); c.quadraticCurveTo(0, -20 - k * 14, 18 - k * 2, -12 - k * 14); c.stroke(); }
      archWindow(c, 0, -30, 5, 12, '#5aff90'); arcDoor(c, 0, -4, 8, 11);
      P(c, [-14, -92, -22, -112, -10, -100, -6, -120, 0, -102, 6, -120, 10, -100, 22, -112, 14, -92], '#2a263a', 2.4);
      var sy = -126 + sin(tt * 1.6) * 3; E(c, 0, sy, 9, 8.4, '#efe8d0', 2.4); E(c, -3.4, sy - 1, 2.4, 2.8, '#1b1410', 1); E(c, 3.4, sy - 1, 2.4, 2.8, '#1b1410', 1);
      c.save(); c.globalCompositeOperation = 'lighter'; c.fillStyle = '#7aff9a'; c.beginPath(); c.arc(-3.4, sy - 1, 1.6, 0, TAU); c.arc(3.4, sy - 1, 1.6, 0, TAU); c.fill(); c.restore();
      for (k = 0; k < 4; k++) torchFlame(c, -12 + k * 8, -8 + 0, tt, id + k, 0.0001);
      crystal(c, 0, sy - 22 - sin(tt * 4) * 2, 8, '#5aff90', tt, pulse);
      for (k = 0; k < 3; k++) { var a = tt * 1.3 + k * 2.09; c.save(); c.translate(cos(a) * 26, sy + 4 + sin(a) * 9); c.rotate(a * 2); R(c, -5, -1.4, 10, 2.8, 1.4, '#e8e0c8', 1.6); c.restore(); }
      if (Q.detail > 0 && Math.random() < 0.1) fx.emit('magic', tw.x, tw.y + sy - 20, { n: 1, color: '#7aff9a', r: 10, rise: 40 }); return;
    }
    if (t === 4 && sp === 'c') {                         // STORM SORCERER — slate spire crowned by a living thunderhead
      basePlate(c, 36, '#4a5068');
      if (Q.detail > 0) { c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.25; var sg = c.createRadialGradient(0, 0, 4, 0, 0, 52); sg.addColorStop(0, '#b8a0ff'); sg.addColorStop(1, 'rgba(120,90,255,0)'); c.fillStyle = sg; c.beginPath(); c.ellipse(0, 2, 52, 18, 0, 0, TAU); c.fill(); c.restore(); }
      taperTower(c, 0, -4, 44, -88, 24, '#3a4a78', 8);
      c.fillStyle = '#9ab4e8'; ink(c, 1.6); [[-26, 21], [-50, 17], [-72, 13]].forEach(function (q) { c.beginPath(); c.rect(-q[1], q[0], q[1] * 2, 3.4); c.fill(); c.stroke(); });
      archWindow(c, 0, -32, 5, 12, '#d8b8ff'); arcDoor(c, 0, -4, 8, 11);
      P(c, [-18, -88, -28, -108, -12, -96, -6, -114, 0, -98, 6, -114, 12, -96, 28, -108, 18, -88], '#2a3560', 2.4);
      var oy = -124 + sin(tt * 1.8) * 3;
      [[-15, oy + 8, 10], [0, oy, 13], [15, oy + 8, 10]].forEach(function (q) { E(c, q[0], q[1], q[2], q[2] * 0.72, '#7a86b8', 2); });
      E(c, 0, oy + 10, 7.4, 7.4, '#e4d4ff', 2.4);
      c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = Math.min(0.9, 0.4 + 0.15 * sin(tt * 3) + fire * 0.3); var og = c.createRadialGradient(0, oy + 10, 1, 0, oy + 10, 34); og.addColorStop(0, '#e8d8ff'); og.addColorStop(1, 'rgba(140,100,255,0)'); c.fillStyle = og; c.beginPath(); c.arc(0, oy + 10, 34, 0, TAU); c.fill(); c.restore();
      if (Q.detail > 0) runeRing(c, 0, oy + 10, 28, 8, tt, '#c8a0ff', 3, 5);
      softBolt(c, 0, oy + 10, -26, oy - 6, '#c8a0ff', tt, 0.55, 0); softBolt(c, 0, oy + 10, 26, oy - 4, '#c8a0ff', tt, 0.55, 3);
      if (fire > 0.1) softBolt(c, 0, oy + 10, cos(aim) * 64, oy + 10 + sin(aim) * 42, '#c8a0ff', tt, Math.min(1, fire), 7);
      return;
    }
    basePlate(c, t === 1 ? 30 : 34, '#8a8aa0');
    if (t === 1) {
      taperTower(c, 0, -4, 36, -54, 30, '#8f93a8', 7); archWindow(c, 0, -30, 4, 10, '#8fd0ff'); arcDoor(c, 0, -4, 8, 11);
      R(c, -20, -58, 40, 6, 2, '#6a6e88', 2.4); roofCone(c, 0, -56, 44, 34, '#3f5fb0', '#c9992e');
      c.fillStyle = '#ffe9a8'; [[-8, -66], [6, -74], [-2, -82]].forEach(function (q) { c.beginPath(); c.arc(q[0], q[1], 1.3, 0, TAU); c.fill(); });
      crystal(c, 0, -104 + sin(tt * 2 + id) * 3, 8, '#7ec8ff', tt, pulse);
    } else if (t === 2) {
      taperTower(c, 0, -4, 40, -70, 32, '#8f93b0', 7); archWindow(c, 0, -34, 4, 10, '#8fd0ff'); archWindow(c, 0, -54, 4, 9, '#8fd0ff'); arcDoor(c, 0, -4, 8, 11);
      R(c, -24, -74, 48, 6, 2, '#6a6e88', 2.4); roofCone(c, 0, -72, 48, 36, '#6a3fb0', '#c9992e');
      var cy = -118 + sin(tt * 2 + id) * 3; runeRing(c, 0, cy, 22, 7, tt, '#c9a0ff', 1, 6); crystal(c, 0, cy, 10, '#b88cff', tt, pulse);
      for (k = 0; k < 2; k++) orbitStone(c, 0, cy, 24, 8, tt * 1.4 + k * PI, 3, '#d8c0ff');
    } else {
      taperTower(c, 0, -4, 44, -86, 30, '#94a0b8', 7); c.fillStyle = '#c9992e'; ink(c, 1.6); c.beginPath(); c.rect(-18, -50, 36, 4); c.fill(); c.stroke();
      archWindow(c, 0, -28, 4, 11, '#8fd0ff'); archWindow(c, 0, -66, 4, 10, '#8fd0ff'); arcDoor(c, 0, -4, 8, 11);
      R(c, -26, -90, 52, 6, 2, '#6a6e88', 2.4); roofCone(c, 0, -88, 50, 40, '#2e3f9a', '#c9992e'); R(c, -1.6, -140, 3.2, 14, 1, '#c9992e', 1.4);
      var cy2 = -134 + sin(tt * 2 + id) * 3; runeRing(c, 0, cy2, 30, 9, tt, '#7ec8ff', 1.1, 8); crystal(c, 0, cy2, 13, '#6fb8ff', tt, pulse); runeRing(c, 0, cy2 + 1, 24, 7, -tt, '#c9a0ff', 1.3, 6);
      for (k = 0; k < 3; k++) orbitStone(c, 0, cy2, 32, 10, tt * 1.2 + k * 2.09, 3.4, '#bcd8ff');
    }
    if (fire > 0.5) { c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = (fire - 0.5) * 1.2; c.fillStyle = '#9ad0ff'; c.beginPath(); c.arc(0, -(t === 1 ? 104 : t === 2 ? 118 : 134), 22 * fire, 0, TAU); c.fill(); c.restore(); }
  }

  /* ============================================================== ARTILLERY */
  function wheel(c, x, y, r, rot) {
    c.save(); c.translate(x, y); c.rotate(rot);
    c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fillStyle = WOOD; c.fill(); c.lineWidth = 3; c.strokeStyle = INK; c.stroke();
    c.strokeStyle = WOOD_D; c.lineWidth = 2; c.beginPath(); for (var i = 0; i < 4; i++) { var a = i * PI / 4; c.moveTo(cos(a) * r, sin(a) * r); c.lineTo(-cos(a) * r, -sin(a) * r); } c.stroke();
    c.beginPath(); c.arc(0, 0, r - 1, 0, TAU); c.strokeStyle = '#6a6e76'; c.lineWidth = 1.6; c.stroke(); E(c, 0, 0, 2, 2, '#aaa', 1.2); c.restore();
  }
  function barrel(c, len, w, col, band, recoil) {          // pivot at origin, muzzle toward +x
    c.save(); c.translate(-recoil, 0);
    cel(c, function (k) { k.moveTo(-len * 0.28, -w * 0.62); k.quadraticCurveTo(-len * 0.34, 0, -len * 0.28, w * 0.62); k.lineTo(len * 0.6, w * 0.46); k.lineTo(len * 0.7, w * 0.58); k.lineTo(len * 0.7, -w * 0.58); k.lineTo(len * 0.6, -w * 0.46); k.closePath(); }, col, 2.8);
    [len * 0.02, len * 0.3].forEach(function (x) { c.fillStyle = band; ink(c, 1.4); c.beginPath(); c.rect(x, -w * 0.56, w * 0.18, w * 1.12); c.fill(); c.stroke(); });
    E(c, -len * 0.3, 0, w * 0.2, w * 0.2, col, 1.8); E(c, len * 0.7, 0, w * 0.16, w * 0.58, '#16100c', 1.8); c.restore();
  }
  function ballPile(c, x, y, n) { for (var i = 0; i < n; i++) E(c, x + (i % 3) * 5.6 - (i > 2 ? 2.8 : 0), y - (i > 2 ? 5 : 0), 3.1, 3.1, '#4a4a52', 1.6); }
  function sandbags(c, x, y) { [[0, 0], [9, 0], [4.5, -5.5]].forEach(function (q) { E(c, x + q[0], y + q[1], 5.4, 3.2, '#c9b078', 1.8); }); }
  function muzzle(c, x, y, aim, fire, big) {
    if (fire < 0.78) return; var k = (fire - 0.78) / 0.22, r = (big ? 30 : 20) * (0.6 + k * 0.6);
    c.save(); c.translate(x, y); c.rotate(aim); c.globalCompositeOperation = 'lighter'; c.globalAlpha = k;
    var g = c.createRadialGradient(0, 0, 1, 0, 0, r); g.addColorStop(0, '#fff6c8'); g.addColorStop(0.5, '#ffb040'); g.addColorStop(1, 'rgba(255,100,20,0)'); c.fillStyle = g; c.beginPath(); c.ellipse(r * 0.3, 0, r, r * 0.7, 0, 0, TAU); c.fill(); c.restore();
  }
  function towerArtillery(c, tw, tt) {
    var t = tw.tier, sp = tw.spec, id = tw.id || 0, aim = tw.aim || 0, fire = tw.fire || 0, rec = (fire > 0.55 ? (fire - 0.55) / 0.45 : 0) * 7, k;
    if (t === 4 && sp === 'b') {                           // TESLA TOWER — copper coils & lightning
      basePlate(c, 38, '#7a7a86');
      taperTower(c, 0, -4, 46, -52, 36, '#6e7280', 7);
      c.fillStyle = '#b8742c'; ink(c, 1.8); [-20, -38].forEach(function (yy) { c.beginPath(); c.rect(-20, yy, 40, 5); c.fill(); c.stroke(); });
      arcDoor(c, 0, -4, 9, 13); R(c, -28, -58, 56, 7, 2, '#8a8a96', 2.4);
      for (k = -1; k <= 1; k += 2) { R(c, k * 14 - 5, -86, 10, 30, 3, '#b8742c', 2.4); for (var j = 0; j < 4; j++) { c.strokeStyle = '#6a3a10'; c.lineWidth = 1.4; c.beginPath(); c.moveTo(k * 14 - 5, -82 + j * 7); c.lineTo(k * 14 + 5, -79 + j * 7); c.stroke(); } E(c, k * 14, -90, 6, 6, '#bfe6ff', 2); }
      R(c, -4, -104, 8, 48, 2, '#b8742c', 2.4); E(c, 0, -110, 10, 10, '#d8f0ff', 2.6);
      c.save(); c.translate(0, -76); runeRing(c, 0, 0, 22, 6, tt, '#bfe6ff', 3, 6); c.restore();
      c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.45 + 0.3 * sin(tt * 18) + fire * 0.4; var gg = c.createRadialGradient(0, -110, 1, 0, -110, 40); gg.addColorStop(0, '#bfe6ff'); gg.addColorStop(1, 'rgba(100,180,255,0)'); c.fillStyle = gg; c.beginPath(); c.arc(0, -110, 40, 0, TAU); c.fill(); c.restore();
      var sd = (tt * 14) | 0; drawBolt(c, -14, -90, 0, -110, '#bfe6ff', sd, 0.9); drawBolt(c, 14, -90, 0, -110, '#bfe6ff', sd + 5, 0.9);
      if (fire > 0.1) drawBolt(c, 0, -110, cos(aim) * 50, -110 + sin(aim) * 50, '#ffffff', sd + 9, fire); return;
    }
    if (t === 4 && sp === 'c') {                           // SEISMIC CANNON — armoured drum, piston ram, glowing fissures
      basePlate(c, 46, '#5a4c48');
      c.save(); c.strokeStyle = '#ff7a1a'; c.lineWidth = 2.4; c.globalAlpha = 0.5 + fire * 0.5; [[-36, 5, -20, 11], [36, 5, 20, 11], [-28, -3, -44, -8], [28, -3, 44, -8], [-10, 12, -4, 18], [12, 12, 8, 19]].forEach(function (q) { c.beginPath(); c.moveTo(q[0], q[1]); c.lineTo((q[0] + q[2]) / 2 + 3, (q[1] + q[3]) / 2 - 4); c.lineTo(q[2], q[3]); c.stroke(); }); c.restore();
      masonryP(c, pRR(-33, -54, 66, 50, 6), -33, -54, 66, 50, '#4a4448', 7, 11);
      c.fillStyle = '#8a3a1a'; ink(c, 1.8); [-18, -38].forEach(function (yy) { c.beginPath(); c.rect(-35, yy, 70, 5); c.fill(); c.stroke(); });
      arcDoor(c, 0, -4, 10, 14);
      R(c, -16, -84, 32, 32, 3, '#6a6068', 2.6);
      var dp = fire > 0.55 ? (fire - 0.55) / 0.45 * 9 : 0;
      R(c, -5, -124 + dp, 10, 40, 2, '#b8bcc8', 2); E(c, 0, -126 + dp, 8, 5, '#8a8e9a', 2);
      R(c, -24, -94 + dp, 48, 13, 3, '#3a3640', 2.6); c.fillStyle = '#ff7a1a'; c.fillRect(-18, -90 + dp, 36, 2.4);
      [-1, 1].forEach(function (sd) { R(c, sd * 26 - 4, -72, 8, 18, 2, '#5a5560', 2); });
      if (fire > 0.6 && Q.detail > 0 && Math.random() < 0.5) fx.emit('smoke', tw.x + (Math.random() - 0.5) * 50, tw.y - 4, { n: 1, color: '#8a7a6a' });
      return;
    }
    var h = t === 1 ? 34 : t === 2 ? 44 : 52, bw = t === 1 ? 54 : 62;
    basePlate(c, bw / 2 + 6, '#8a8578');
    if (t === 4) { bw = 70; h = 58; }
    masonryP(c, pRR(-bw / 2, -h, bw, h - 2, 3), -bw / 2, -h, bw, h - 2, t === 4 ? '#5a5864' : STONE, 7, 11);
    arcDoor(c, 0, -4, 9, 14);
    R(c, -bw / 2 - 3, -h - 6, bw + 6, 8, 2, t === 4 ? '#6a6874' : STONE_L, 2.4); crenels(c, -bw / 2 - 3, -h - 6, bw + 6, 6, 6, t === 4 ? '#7a7884' : STONE_L);
    var py = -h - 12;
    if (t === 1) { sandbags(c, -26, py + 6); ballPile(c, 18, py + 6, 4); wheel(c, -8, py + 3, 7, 0); c.save(); c.translate(0, py - 4); c.rotate(aim); barrel(c, 34, 13, '#4a4a52', '#8a8a92', rec); c.restore(); muzzle(c, cos(aim) * 24, py - 4 + sin(aim) * 24, aim, fire); R(c, -10, py - 2, 22, 5, 2, WOOD, 2.2); wheel(c, 8, py + 3, 7, 0); }
    else if (t === 2) { sandbags(c, -30, py + 6); ballPile(c, 18, py + 6, 5); R(c, -14, py - 2, 30, 6, 2, WOOD, 2.4); wheel(c, -9, py + 3, 8, 0); wheel(c, 9, py + 3, 8, 0); c.save(); c.translate(0, py - 6); c.rotate(aim); barrel(c, 42, 15, '#a8682c', '#e8c24a', rec); c.restore(); muzzle(c, cos(aim) * 30, py - 6 + sin(aim) * 30, aim, fire); }
    else if (t === 3) { sandbags(c, -32, py + 6); ballPile(c, 20, py + 6, 6); R(c, -16, py - 2, 34, 6, 2, WOOD, 2.4); wheel(c, -10, py + 3, 8.6, 0); wheel(c, 10, py + 3, 8.6, 0);
      [-5, 5].forEach(function (oy, i) { c.save(); c.translate(0, py - 7 + oy); c.rotate(aim + (i ? 0.03 : -0.03)); barrel(c, 44, 11, '#7a7a86', '#e8c24a', rec * (i ? 0.8 : 1)); c.restore(); });
      muzzle(c, cos(aim) * 32, py - 7 + sin(aim) * 32, aim, fire); banner(c, -30, py - 4, 18, '#c0392b', tt, id, '#e8c24a', 10); }
    else {                                                 // tier 4a — BIG BERTHA
      R(c, -22, py - 4, 44, 8, 2, '#3a3a44', 2.6); wheel(c, -14, py + 3, 10, 0); wheel(c, 14, py + 3, 10, 0); ballPile(c, 30, py + 6, 6);
      c.save(); c.translate(0, py - 12); c.rotate(aim); barrel(c, 60, 24, '#2c2c34', '#e8c24a', rec * 1.4);
      c.fillStyle = '#efe8d0'; ink(c, 1.2); c.beginPath(); c.arc(8, 0, 5, 0, TAU); c.fill(); c.stroke(); c.fillStyle = INK; c.fillRect(5.6, -1.6, 1.8, 2.4); c.fillRect(8.6, -1.6, 1.8, 2.4); c.restore();
      muzzle(c, cos(aim) * 44, py - 12 + sin(aim) * 44, aim, fire, true);
      if (fire > 0.7 && Q.detail > 0) fx.emit('smoke', tw.x + cos(aim) * 44, tw.y + py - 12 + sin(aim) * 44, { n: 1 });
    }
  }

  /* ======================================================== TOWER DISPATCH */
  var TOWER_FN = { archer: towerArcher, barracks: towerBarracks, mage: towerMage, artillery: towerArtillery };
  function drawTower(c, tw) {
    var fn = TOWER_FN[tw.type]; if (!fn) return;
    var tt = timeNow + (tw.id || 0) * 0.37, b = tw.build == null ? 1 : clamp(tw.build, 0, 1);
    c.save(); c.translate(tw.x, tw.y);
    groundShadow(c, 6, 3, 44, 12, 0.3);
    if (tw.sel) { c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.55 + 0.2 * sin(timeNow * 5); c.strokeStyle = '#ffe58a'; c.lineWidth = 4; c.beginPath(); c.ellipse(0, 2, 46, 15, 0, 0, TAU); c.stroke(); c.restore(); }
    if (b < 1) {
      var rev = ease(b) * 150; c.save(); c.beginPath(); c.rect(-90, -rev, 180, rev + 12); c.clip(); c.translate(0, (1 - ease(b)) * 10);
      fn(c, tw, tt); c.restore();
      c.strokeStyle = '#8a5a30'; c.lineWidth = 3.4; ink(c, 1); c.beginPath(); [-34, 34].forEach(function (x) { c.moveTo(x, 2); c.lineTo(x, -rev - 10); }); for (var y = -12; y > -rev - 8; y -= 22) { c.moveTo(-34, y); c.lineTo(34, y); c.moveTo(-34, y); c.lineTo(34, y - 22); } c.stroke();
      c.strokeStyle = '#d8b878'; c.lineWidth = 1.6; c.stroke();
      if (Q.detail > 0 && (timeNow * 10) % 1 < 0.3) fx.emit('spark', tw.x + (Math.random() - 0.5) * 50, tw.y - rev, { n: 2, color: '#ffe9a8' });
    } else if (tw.tier === 5) {      // Tier V paragon: the Tier-IV spec-c silhouette, enlarged, wrapped in a golden ascension halo
      var t0 = tw.tier, s0 = tw.spec; tw.tier = 4; tw.spec = 'c'; c.save(); c.scale(1.16, 1.16); try { fn(c, tw, tt); } finally { tw.tier = t0; tw.spec = s0; c.restore(); }
      paragonHalo(c, tw, tt);
    } else fn(c, tw, tt);
    if (tw.fx && tw.tier !== 5) fusionMark(c, tw, tt);
    c.restore();
  }
  var PCOL = { archer: '#ffd84a', barracks: '#7ab8ff', mage: '#c8a0ff', artillery: '#ff9a4a' };
  /* paragon halo: counter-rotating golden rings, class-specific orbiting emblems and a floating crown. Everything isolated in save/restore. */
  function paragonHalo(c, tw, tt) {
    var col = PCOL[tw.type] || '#ffd84a', top = { archer: 130, barracks: 104, mage: 174, artillery: 146 }[tw.type] || 130, i, a;
    c.save(); c.globalCompositeOperation = 'lighter';
    c.globalAlpha = 0.55 + 0.15 * sin(tt * 2.2); c.strokeStyle = '#ffe58a'; c.lineWidth = 3; c.beginPath(); c.ellipse(0, 4, 58, 19, 0, 0, TAU); c.stroke();
    c.globalAlpha = 0.4; c.strokeStyle = col; c.lineWidth = 2; c.setLineDash([8, 6]); c.lineDashOffset = -tt * 24; c.beginPath(); c.ellipse(0, 4, 70, 23, 0, 0, TAU); c.stroke(); c.setLineDash([]);
    c.restore();
    c.save();
    for (i = 0; i < 5; i++) {
      a = tt * 1.1 + i * TAU / 5; var ox = cos(a) * 64, oy = -top * 0.45 + sin(a) * 18 - 10, back = sin(a) < 0;
      c.globalAlpha = back ? 0.6 : 1; c.fillStyle = col; c.strokeStyle = '#1b1410'; c.lineWidth = 2; c.beginPath();
      if (tw.type === 'archer') { c.moveTo(ox, oy - 9); c.lineTo(ox + 4, oy + 5); c.lineTo(ox, oy + 2); c.lineTo(ox - 4, oy + 5); c.closePath(); }
      else if (tw.type === 'barracks') { c.moveTo(ox - 6, oy - 7); c.lineTo(ox + 6, oy - 7); c.lineTo(ox + 6, oy + 1); c.lineTo(ox, oy + 8); c.lineTo(ox - 6, oy + 1); c.closePath(); }
      else if (tw.type === 'mage') { for (var k = 0; k < 8; k++) { var rr_ = k % 2 ? 3 : 8, aa = k * TAU / 8 + tt; c.lineTo(ox + cos(aa) * rr_, oy + sin(aa) * rr_); } c.closePath(); }
      else { c.arc(ox, oy, 6, 0, TAU); }
      c.fill(); c.stroke();
    }
    var cy = -top - 14 + sin(tt * 2) * 3; c.globalAlpha = 1; c.fillStyle = '#ffd23f'; c.strokeStyle = '#1b1410'; c.lineWidth = 2.4; c.beginPath();
    c.moveTo(-15, cy + 9); c.lineTo(-15, cy - 5); c.lineTo(-8, cy + 2); c.lineTo(0, cy - 10); c.lineTo(8, cy + 2); c.lineTo(15, cy - 5); c.lineTo(15, cy + 9); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = col; c.beginPath(); c.arc(0, cy + 3, 3, 0, TAU); c.fill();
    if (tw.para && tw.para.deg) { c.font = '900 13px system-ui, sans-serif'; c.textAlign = 'center'; c.lineWidth = 3.5; c.strokeStyle = '#1b1410'; c.fillStyle = '#fff6c0'; c.strokeText('Lv ' + tw.para.deg, 0, cy - 14); c.fillText('Lv ' + tw.para.deg, 0, cy - 14); }
    c.restore();
  }
  /* hybrid fusion marker: a rune ring at the base in the fusion colour plus a floating gem (core) or an altar crystal */
  function fusionMark(c, tw, tt) {
    var f = tw.fx, col = f.col || '#ffd23f', top = (RENDERER_TOP(tw) || 100);
    c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.5 + 0.2 * sin(tt * 3); c.strokeStyle = col; c.lineWidth = 3; c.beginPath(); c.ellipse(0, 6, 40, 13, 0, 0, TAU); c.stroke();
    c.globalAlpha = 0.35; c.setLineDash([6, 5]); c.lineDashOffset = tt * 20; c.beginPath(); c.ellipse(0, 6, 50, 16, 0, 0, TAU); c.stroke(); c.setLineDash([]); c.restore();
    c.save(); var gy = -top - 12 + sin(tt * 2.4) * 3, gs = f.role === 'core' ? 9 : 6;
    c.fillStyle = col; c.strokeStyle = '#1b1410'; c.lineWidth = 2; c.beginPath(); c.moveTo(0, gy - gs); c.lineTo(gs * 0.7, gy); c.lineTo(0, gy + gs); c.lineTo(-gs * 0.7, gy); c.closePath(); c.fill(); c.stroke();
    c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.45; c.beginPath(); c.arc(0, gy, gs * 1.8, 0, TAU); c.fill(); c.restore();
  }
  function RENDERER_TOP(tw) { return Renderer.towerTopY(tw); }
  /* energy bridge between two linked plots. kind 'storm' = continuous crackling electric arc (Overload Conduit). Smooth ~12 Hz shape morphing, no shadowBlur. */
  function drawBridge(c, x1, y1, x2, y2, col, t, storm) {
    var dx = x2 - x1, dy = y2 - y1, len = Math.sqrt(dx * dx + dy * dy) || 1, nx = -dy / len, ny = dx / len, n = storm ? 14 : 10, i, k = t * 12, s0 = Math.floor(k), f = k - s0; f = f * f * (3 - 2 * f);
    var R0 = rng(s0 | 0), R1 = rng((s0 + 1) | 0), pts = [], sag = Math.min(26, len * 0.14);
    for (i = 0; i <= n; i++) { var u = i / n, j = i === 0 || i === n ? 0 : ((R0() - 0.5) * (1 - f) + (R1() - 0.5) * f) * (storm ? 26 : 8); pts.push(x1 + dx * u + nx * (j - sin(u * PI) * sag), y1 + dy * u + ny * (j - sin(u * PI) * sag)); }
    c.save(); c.globalCompositeOperation = 'lighter'; c.lineJoin = 'round'; c.lineCap = 'round';
    c.beginPath(); c.moveTo(pts[0], pts[1]); for (i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
    c.strokeStyle = col; c.globalAlpha = storm ? 0.28 : 0.22; c.lineWidth = storm ? 9 : 7; c.stroke();
    c.strokeStyle = storm ? '#eaf6ff' : '#fff6d8'; c.globalAlpha = storm ? 0.8 : 0.55; c.lineWidth = storm ? 2.4 : 1.8; c.stroke();
    for (i = 0; i < 3; i++) { var u2 = ((t * 0.7 + i / 3) % 1), px = x1 + dx * u2, py = y1 + dy * u2 - sin(u2 * PI) * sag; c.globalAlpha = 0.9; c.fillStyle = '#fff'; c.beginPath(); c.arc(px, py, 3, 0, TAU); c.fill(); c.globalAlpha = 0.4; c.fillStyle = col; c.beginPath(); c.arc(px, py, 7, 0, TAU); c.fill(); }
    c.restore();
  }

  /* build slot (empty) — cobbled pad with a signpost */
  function drawSlot(c, x, y, hover, tt) {
    c.save(); c.translate(x, y);
    groundShadow(c, 4, 4, 32, 10, 0.25);
    cel(c, pBlob([-32, 0, -20, -13, 20, -13, 32, 0, 20, 11, -20, 11]), '#9a9488', 3);
    c.save(); c.beginPath(); pBlob([-32, 0, -20, -13, 20, -13, 32, 0, 20, 11, -20, 11])(c); c.clip(); c.strokeStyle = 'rgba(30,20,10,.35)'; c.lineWidth = 1; c.beginPath();
    for (var i = -30; i < 30; i += 9) { c.moveTo(i, -13); c.lineTo(i + 3, 11); } c.moveTo(-32, -2); c.lineTo(32, -2); c.moveTo(-30, 5); c.lineTo(30, 5); c.stroke(); c.restore();
    E(c, 0, -1, 20, 6.5, mix('#9a9488', '#000', 0.12), 1.8);
    beam(c, 22, 6, 22, -22, 3.2); R(c, 12, -30, 22, 11, 2, '#a8743e', 2.2);
    c.strokeStyle = INK; c.lineWidth = 2; c.lineCap = 'round'; c.beginPath(); c.moveTo(18, -22); c.lineTo(28, -27); c.stroke(); c.lineWidth = 3.4; c.beginPath(); c.moveTo(27, -29); c.lineTo(31, -25); c.stroke();
    if (hover) { c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.5 + 0.25 * sin(tt * 6); c.fillStyle = '#ffe58a'; c.beginPath(); c.ellipse(0, -1, 34, 12, 0, 0, TAU); c.fill(); c.restore(); }
    c.restore();
  }
  function drawRange(c, x, y, r, ok) {                    // ranges are ellipses (depth foreshortening): ry = r * RANGE_Y
    c.save(); c.translate(x, y); var ry = r * RANGE_Y, col = ok === false ? '255,90,70' : '255,240,170', g = c.createRadialGradient(0, 0, r * 0.2, 0, 0, r);
    g.addColorStop(0, 'rgba(' + col + ',.04)'); g.addColorStop(1, 'rgba(' + col + ',.2)'); c.scale(1, RANGE_Y); c.fillStyle = g; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill();
    c.setLineDash([10, 7]); c.lineDashOffset = -timeNow * 14; c.lineWidth = 2.6 / 1; c.strokeStyle = 'rgba(' + col + ',.9)'; c.stroke(); c.setLineDash([]); c.restore();
  }
  var RANGE_Y = 0.78;

  /* ==========================================================================
     SCENERY — lush layered biomes pre-rendered to an offscreen canvas, with
     animated water / lava / gates / ambient particles drawn live on top.
     ========================================================================== */
  var PAL = {
    grassland: { g: ['#5f9e36', '#4f8a2e', '#7cbb48', '#3f7a28'], gl: '#a4d968', dirt: '#c9a468', dirtD: '#8a6a3a', edge: '#5a3e20', cob: ['#b8b09a', '#a8a08a', '#c8c0aa'], water: '#4aa0c8', waterD: '#2a6a98' },
    desert:    { g: ['#e0c07a', '#d4b068', '#ecd08a', '#c8a45a'], gl: '#f6e2a4', dirt: '#b87a44', dirtD: '#7a4a24', edge: '#4a2a14', cob: ['#c8a070', '#b89060', '#d8b080'], water: '#3ac0b8', waterD: '#1a8890' },
    tundra:    { g: ['#dce8f2', '#c8dae8', '#eef6fc', '#b8cce0'], gl: '#ffffff', dirt: '#a8a0a0', dirtD: '#6a6470', edge: '#3a3a48', cob: ['#b8c0c8', '#a0a8b4', '#c8d0d8'], water: '#9ad8f0', waterD: '#6aa8d0' },
    swamp:     { g: ['#52703a', '#456030', '#6a8a48', '#38502a'], gl: '#8ab060', dirt: '#7a6a44', dirtD: '#4a3e24', edge: '#2a2214', cob: ['#7a8060', '#6a7050', '#8a9070'], water: '#4a7a4a', waterD: '#2a4a30' },
    autumn:    { g: ['#9a7a3a', '#86672e', '#b8943f', '#6e5426'], gl: '#d8b050', dirt: '#c49a62', dirtD: '#7a5a34', edge: '#4a3018', cob: ['#b8a888', '#a89878', '#c8b898'], water: '#4a98b0', waterD: '#2a6482' },
    citadel:   { g: ['#3a3848', '#2e2c3c', '#4a485c', '#242232'], gl: '#6a6888', dirt: '#6a6478', dirtD: '#3a3648', edge: '#1a1624', cob: ['#5a566a', '#4a465a', '#6a667a'], water: '#8a4ad8', waterD: '#4a1a88' },
    volcano:   { g: ['#4a3430', '#3c2824', '#5a413a', '#30201c'], gl: '#7a5848', dirt: '#6a5448', dirtD: '#3a2c26', edge: '#1e1412', cob: ['#5a4a44', '#4a3c38', '#6a5a52'], water: '#ff7a1a', waterD: '#c0300a' }
  };
  var bgCache = {}, bgKey = '';

  function bumpy(cx, cy, r, R_, n) { var pts = []; for (var i = 0; i < n; i++) { var a = i / n * TAU, k = 0.84 + R_() * 0.3; pts.push(cx + cos(a) * r * k, cy + sin(a) * r * k * 0.9); } return pts; }

  /* ---- decor sprites (all ink-outlined + cel-shaded) ---- */
  var DECOR = {
    oak: function (c, x, y, s, R_, aut) {
      c.save(); c.translate(x, y); c.scale(s, s); groundShadow(c, 4, 2, 30, 9, 0.3);
      cel(c, pBlob([-8, 2, -5, -10, -4, -30, 4, -30, 5, -10, 9, 2, 0, 5]), '#6a4426', 2.6);
      c.strokeStyle = 'rgba(25,14,8,.5)'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(-2, 0); c.lineTo(-2, -26); c.moveTo(2, -2); c.lineTo(3, -22); c.stroke();
      var cols = aut ? ['#9a3a14', '#cf6a1e', '#eea02e'] : ['#2e6a2a', '#3f8a34', '#58aa46'], P_ = [[-17, -48, 17], [17, -50, 16], [0, -66, 20], [-5, -46, 21], [12, -40, 14]];
      P_.forEach(function (q, i) { B(c, bumpy(q[0], q[1], q[2], R_, 11), cols[i < 2 ? 0 : i < 4 ? 1 : 1], 2.8); });
      B(c, bumpy(-6, -56, 15, R_, 10), cols[2], 2.4);
      c.fillStyle = aut ? 'rgba(255,225,120,.55)' : 'rgba(190,240,120,.55)'; for (var i = 0; i < 6; i++) { c.beginPath(); c.ellipse(-12 + R_() * 18, -70 + R_() * 22, 3.4, 1.8, -0.5, 0, TAU); c.fill(); }
      c.fillStyle = 'rgba(20,50,20,.35)'; for (i = 0; i < 5; i++) { c.beginPath(); c.ellipse(-8 + R_() * 26, -44 + R_() * 10, 3, 1.6, 0.3, 0, TAU); c.fill(); }
      c.restore();
    },
    pine: function (c, x, y, s, R_, snow) {
      c.save(); c.translate(x, y); c.scale(s, s); groundShadow(c, 4, 2, 22, 7, 0.3);
      R(c, -3.4, -14, 6.8, 15, 1.6, '#5a3a22', 2.2);
      for (var i = 0; i < 4; i++) {
        var y0 = -10 - i * 17, hw = 25 - i * 5.4, pts = [-hw, y0], k;
        for (k = 1; k <= 4; k++) pts.push(-hw + k * hw * 0.5, y0 + (k % 2 ? 2 : -1) + (R_() - 0.5) * 2);
        pts.push(0, y0 - 24); P(c, pts, i % 2 ? '#2e6e44' : '#2a6040', 2.8);
        if (snow) B(c, [-hw * 0.7, y0 - 4, -hw * 0.3, y0 - 14, 0, y0 - 22, hw * 0.3, y0 - 14, hw * 0.7, y0 - 4, hw * 0.3, y0 - 8, -hw * 0.3, y0 - 6], '#f4faff', 2);
      }
      c.restore();
    },
    deadtree: function (c, x, y, s, R_, moss) {
      c.save(); c.translate(x, y); c.scale(s, s); groundShadow(c, 4, 2, 22, 7, 0.3);
      var col = moss ? '#4a3e2c' : '#5a4838'; strokeCurve(c, [0, 2, -3, -18, 2, -36, -2, -54], 8, col);
      strokeCurve(c, [-1, -30, -14, -40, -22, -52], 4.4, col); strokeCurve(c, [1, -38, 14, -48, 18, -64], 4.4, col); strokeCurve(c, [-2, -50, -8, -62, -6, -74], 3.4, col); strokeCurve(c, [-14, -40, -22, -38, -28, -44], 2.6, col);
      if (moss) { c.strokeStyle = '#7a9a52'; c.lineWidth = 2; c.lineCap = 'round'; for (var i = 0; i < 5; i++) { var mx = -20 + i * 8; c.beginPath(); c.moveTo(mx, -48 + (i % 2) * 6); c.quadraticCurveTo(mx + 2, -38, mx - 1, -30 - R_() * 6); c.stroke(); } }
      c.restore();
    },
    cactus: function (c, x, y, s, R_) {
      c.save(); c.translate(x, y); c.scale(s, s); groundShadow(c, 3, 2, 16, 5, 0.3);
      R(c, -6, -42, 12, 44, 6, '#5a9a3a', 2.6); R(c, -17, -32, 8, 5, 2.5, '#5a9a3a', 2.4); R(c, -17, -42, 6, 16, 3, '#5a9a3a', 2.4); R(c, 9, -26, 9, 5, 2.5, '#5a9a3a', 2.4); R(c, 13, -38, 6, 18, 3, '#5a9a3a', 2.4);
      c.strokeStyle = 'rgba(20,60,20,.5)'; c.lineWidth = 1; c.beginPath(); c.moveTo(-2, -40); c.lineTo(-2, 0); c.moveTo(2, -40); c.lineTo(2, 0); c.stroke();
      c.fillStyle = '#ff7aa8'; ink(c, 1.2); c.beginPath(); c.arc(0, -44, 3, 0, TAU); c.fill(); c.stroke(); c.restore();
    },
    palm: function (c, x, y, s, R_) {
      c.save(); c.translate(x, y); c.scale(s, s); groundShadow(c, 5, 2, 20, 6, 0.3);
      var tp = [0, 2, 3, -16, 1, -34, -3, -50], tw = [9, 8, 7]; tube(c, tp, tw, '#a8783a');
      for (var i = 0; i < 7; i++) { var a = -PI + i / 6 * PI + (R_() - 0.5) * 0.2; c.save(); c.translate(-3, -52); c.rotate(a);
        cel(c, function (k) { k.moveTo(0, 0); k.quadraticCurveTo(14, -12, 30, 4); k.quadraticCurveTo(14, -3, 0, 3); k.closePath(); }, i % 2 ? '#3f8a34' : '#2e6a2a', 2); c.restore(); }
      E(c, -3, -49, 3.4, 3.4, '#6a4426', 1.6); E(c, 1, -47, 3, 3, '#6a4426', 1.6); c.restore();
    },
    rock: function (c, x, y, s, R_, col, moss) {
      c.save(); c.translate(x, y); c.scale(s, s); groundShadow(c, 4, 2, 24, 7, 0.3); col = col || '#9a9a98';
      B(c, bumpy(-8, -9, 12, R_, 8), mix(col, '#000', 0.08), 2.6); B(c, bumpy(8, -8, 10, R_, 8), mix(col, '#000', 0.14), 2.6); B(c, bumpy(0, -14, 14, R_, 9), col, 2.8);
      c.strokeStyle = 'rgba(20,16,12,.5)'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(-2, -24); c.lineTo(-5, -14); c.lineTo(0, -8); c.stroke();
      if (moss) { c.fillStyle = moss; c.beginPath(); c.ellipse(-4, -22, 9, 3.4, -0.2, PI, TAU); c.fill(); c.beginPath(); c.ellipse(9, -12, 4, 2.4, 0, PI, TAU); c.fill(); }
      c.restore();
    },
    bush: function (c, x, y, s, R_, col) {
      c.save(); c.translate(x, y); c.scale(s, s); groundShadow(c, 3, 1, 18, 5, 0.28); col = col || '#3f8a34';
      B(c, bumpy(-8, -8, 9, R_, 8), mix(col, '#000', 0.12), 2.4); B(c, bumpy(8, -8, 9, R_, 8), mix(col, '#000', 0.12), 2.4); B(c, bumpy(0, -12, 11, R_, 9), col, 2.6);
      c.fillStyle = '#e8453a'; ink(c, 1); for (var i = 0; i < 4; i++) { c.beginPath(); c.arc(-7 + R_() * 14, -16 + R_() * 10, 1.7, 0, TAU); c.fill(); c.stroke(); } c.restore();
    },
    mushroom: function (c, x, y, s, R_, glow) {
      c.save(); c.translate(x, y); c.scale(s, s); groundShadow(c, 2, 1, 10, 3, 0.28);
      R(c, -3, -12, 6, 13, 3, '#efe4cc', 2.2); cel(c, function (k) { k.moveTo(-12, -11); k.quadraticCurveTo(-11, -24, 0, -24); k.quadraticCurveTo(11, -24, 12, -11); k.quadraticCurveTo(0, -8, -12, -11); k.closePath(); }, glow ? '#9a4ad8' : '#d8382a', 2.4);
      c.fillStyle = '#fff6e0'; [[-5, -17, 2], [4, -19, 1.7], [6, -14, 1.3]].forEach(function (q) { c.beginPath(); c.arc(q[0], q[1], q[2], 0, TAU); c.fill(); }); c.restore();
    },
    crystal: function (c, x, y, s, R_, col) {
      c.save(); c.translate(x, y); c.scale(s, s); groundShadow(c, 3, 1, 18, 5, 0.28); col = col || '#8fe0ff';
      P(c, [-14, 0, -12, -20, -7, -26, -3, 0], mix(col, '#000', 0.12), 2.4); P(c, [5, 0, 9, -16, 14, -22, 15, 0], mix(col, '#000', 0.2), 2.4); P(c, [-8, 1, -5, -34, 0, -46, 6, -32, 9, 1], col, 2.6);
      c.fillStyle = 'rgba(255,255,255,.55)'; c.beginPath(); c.moveTo(-4, -32); c.lineTo(0, -44); c.lineTo(-1, -10); c.closePath(); c.fill(); c.restore();
    },
    lavarock: function (c, x, y, s, R_) {
      c.save(); c.translate(x, y); c.scale(s, s); groundShadow(c, 4, 2, 24, 7, 0.34);
      B(c, bumpy(-7, -9, 12, R_, 8), '#3a2c2a', 2.6); B(c, bumpy(7, -8, 10, R_, 8), '#32262a', 2.6); B(c, bumpy(0, -14, 14, R_, 9), '#4a3836', 2.8);
      c.save(); c.globalCompositeOperation = 'lighter'; c.strokeStyle = '#ff7a1a'; c.lineWidth = 2; c.beginPath(); c.moveTo(-6, -22); c.lineTo(-2, -15); c.lineTo(-7, -8); c.moveTo(5, -20); c.lineTo(8, -12); c.stroke(); c.restore(); c.restore();
    },
    bones: function (c, x, y, s) {
      c.save(); c.translate(x, y); c.scale(s, s); groundShadow(c, 2, 1, 16, 4, 0.25);
      c.strokeStyle = INK; c.lineWidth = 5.4; c.lineCap = 'round'; for (var i = 0; i < 3; i++) { c.beginPath(); c.moveTo(-14 + i * 9, -2); c.quadraticCurveTo(-14 + i * 9 + 3, -18, -4 + i * 9, -12); c.stroke(); }
      c.strokeStyle = '#efe6cc'; c.lineWidth = 2.6; for (i = 0; i < 3; i++) { c.beginPath(); c.moveTo(-14 + i * 9, -2); c.quadraticCurveTo(-14 + i * 9 + 3, -18, -4 + i * 9, -12); c.stroke(); }
      E(c, 14, -4, 6, 5.4, '#efe6cc', 2); E(c, 12.6, -5, 1.4, 1.8, INK, 1); E(c, 16.4, -5, 1.4, 1.8, INK, 1); c.restore();
    },
    pillar: function (c, x, y, s, R_, col) {
      c.save(); c.translate(x, y); c.scale(s, s); groundShadow(c, 4, 2, 18, 5, 0.3); col = col || '#b8aa88';
      masonryP(c, pRR(-9, -38, 18, 38, 2), -9, -38, 18, 38, col, 8, 9, 2.6); R(c, -12, -6, 24, 7, 2, mix(col, '#000', 0.08), 2.4); cel(c, pPoly([-9, -38, -5, -44, -1, -39, 3, -46, 9, -38]), col, 2.2); c.restore();
    },
    flowers: function (c, x, y, s, R_) {
      c.save(); c.translate(x, y); c.scale(s, s); var cols = ['#ffd23f', '#ff7aa8', '#ffffff', '#b48cff'];
      for (var i = 0; i < 5; i++) { var fx = -10 + R_() * 20, fy = -R_() * 5; c.strokeStyle = '#3f7a28'; c.lineWidth = 1.4; c.beginPath(); c.moveTo(fx, fy); c.lineTo(fx, fy - 6); c.stroke(); c.fillStyle = cols[i % 4]; ink(c, 1); c.beginPath(); c.arc(fx, fy - 7, 2.4, 0, TAU); c.fill(); c.stroke(); }
      c.restore();
    },
    reeds: function (c, x, y, s, R_) {
      c.save(); c.translate(x, y); c.scale(s, s);
      for (var i = 0; i < 7; i++) { var rx = -12 + i * 4 + R_() * 2, h = 22 + R_() * 16; c.strokeStyle = INK; c.lineWidth = 4; c.lineCap = 'round'; c.beginPath(); c.moveTo(rx, 0); c.quadraticCurveTo(rx + 2, -h * 0.6, rx + (i % 2 ? 4 : -3), -h); c.stroke(); c.strokeStyle = '#6a8a3a'; c.lineWidth = 2; c.stroke(); if (i % 3 === 0) R(c, rx + (i % 2 ? 2.4 : -4.6), -h - 7, 4.4, 9, 2.2, '#7a4a22', 1.4); }
      c.restore();
    }
  };
  /* ---- extra landmark props (v2): ruins, statues, lava fissures, wrecks, banners, camps … ---- */
  DECOR.ruins = function (c, x, y, s, R_, col) {
    c.save(); c.translate(x, y); c.scale(s, s); groundShadow(c, 6, 2, 42, 8, 0.3); col = col || '#a39a86';
    masonryP(c, pRR(-36, -30, 16, 30, 1), -36, -30, 16, 30, col, 8, 9, 2.4); masonryP(c, pRR(20, -46, 16, 46, 1), 20, -46, 16, 46, col, 8, 9, 2.4);
    cel(c, function (k) { k.moveTo(-36, -30); k.quadraticCurveTo(-32, -54, -8, -50); k.lineTo(-6, -40); k.quadraticCurveTo(-20, -42, -20, -30); k.closePath(); }, col, 2.4);
    R(c, -12, -8, 15, 8, 2, mix(col, '#000', 0.1), 2.2); R(c, 6, -5, 11, 5, 2, mix(col, '#000', 0.16), 2); c.restore();
  };
  DECOR.statue = function (c, x, y, s, R_, col) {
    c.save(); c.translate(x, y); c.scale(s, s); groundShadow(c, 4, 2, 24, 7, 0.3); col = col || '#b2aa98';
    R(c, -16, -12, 32, 12, 2, mix(col, '#000', 0.1), 2.4); R(c, -11, -28, 22, 17, 2, col, 2.4);
    P(c, [-7, -28, -9, -56, -4, -66, 4, -66, 9, -56, 7, -28], mix(col, '#fff', 0.08), 2.4); E(c, 0, -72, 5.6, 6.2, mix(col, '#fff', 0.1), 2.2);
    R(c, 10, -70, 3.2, 40, 1, '#c9ccd2', 1.8); R(c, 6, -48, 11, 3, 1, '#8a6a30', 1.6);
    P(c, [-14, -54, -7, -54, -7, -40, -10.5, -35, -14, -40], mix(col, '#000', 0.16), 2); c.restore();
  };
  DECOR.obelisk = function (c, x, y, s, R_, col) {
    c.save(); c.translate(x, y); c.scale(s, s); groundShadow(c, 4, 2, 18, 5, 0.3); col = col || '#8a8470';
    R(c, -13, -8, 26, 9, 2, mix(col, '#000', 0.12), 2.4); P(c, [-8, -8, -6, -70, 0, -84, 6, -70, 8, -8], col, 2.6);
    c.strokeStyle = 'rgba(20,14,10,.5)'; c.lineWidth = 1.6; for (var i = 0; i < 4; i++) { c.beginPath(); c.moveTo(-3, -18 - i * 12); c.lineTo(3, -18 - i * 12); c.moveTo(0, -22 - i * 12); c.lineTo(0, -14 - i * 12); c.stroke(); } c.restore();
  };
  DECOR.tomb = function (c, x, y, s, R_, col) {
    c.save(); c.translate(x, y); c.scale(s, s); groundShadow(c, 3, 1, 28, 6, 0.28); col = col || '#8e8a86';
    [[-16, 0, 1], [3, -3, 1.15], [20, 1, 0.9]].forEach(function (q) { var k = q[2]; c.save(); c.translate(q[0], q[1]); c.scale(k, k);
      cel(c, function (p) { p.moveTo(-7, 0); p.lineTo(-7, -17); p.quadraticCurveTo(0, -27, 7, -17); p.lineTo(7, 0); p.closePath(); }, col, 2.2);
      c.strokeStyle = 'rgba(20,14,10,.55)'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(0, -20); c.lineTo(0, -9); c.moveTo(-3.4, -16); c.lineTo(3.4, -16); c.stroke(); c.restore(); });
    c.restore();
  };
  DECOR.well = function (c, x, y, s, R_, col) {
    c.save(); c.translate(x, y); c.scale(s, s); groundShadow(c, 3, 2, 22, 6, 0.3); col = col || '#a8a090';
    cel(c, function (k) { k.moveTo(-16, -4); k.lineTo(-16, -17); k.ellipse(0, -17, 16, 7, 0, PI, 0, true); k.lineTo(16, -4); k.ellipse(0, -4, 16, 7, 0, 0, PI); k.closePath(); }, col, 2.4);
    E(c, 0, -17, 12, 4.6, '#1a2a38', 1.6); beam(c, -13, -14, -13, -46, 3.4); beam(c, 13, -14, 13, -46, 3.4);
    P(c, [-20, -44, 0, -60, 20, -44], '#8a3a2a', 2.4); c.restore();
  };
  DECOR.wall = function (c, x, y, s, R_, col, len, a) {
    c.save(); c.translate(x, y); c.rotate(a || 0); c.scale(s, s); len = len || 90; col = col || '#9a968a';
    c.save(); c.scale(1, 0.6); groundShadow(c, 4, 4, len / 2 + 6, 8, 0.28); c.restore();
    masonryP(c, pRR(-len / 2, -26, len, 26, 1.5), -len / 2, -26, len, 26, col, 8, 10, 2.4);
    var n = Math.max(2, Math.floor(len / 22)); for (var i = 0; i < n; i++) if (i % 3 !== 1) R(c, -len / 2 + 2 + i * (len - 8) / n, -34, (len - 8) / n - 3, 9, 1, mix(col, '#fff', 0.06), 2); c.restore();
  };
  DECOR.fissure = function (c, x, y, s, R_) {
    c.save(); c.translate(x, y); c.scale(s, s); c.lineCap = 'round'; c.lineJoin = 'round'; var p = [-46, 2, -28, -6, -12, 4, 4, -6, 22, 3, 44, -4];
    function stroke(w, col) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(p[0], p[1]); for (var i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); c.stroke(); }
    stroke(13, INK); stroke(9, '#3a1408'); stroke(5.4, '#e8561a'); stroke(2.2, '#ffd24a');
    c.strokeStyle = '#3a1408'; c.lineWidth = 3; c.beginPath(); c.moveTo(-12, 4); c.lineTo(-18, 14); c.moveTo(22, 3); c.lineTo(28, 12); c.stroke(); c.restore();
  };
  DECOR.catapult = function (c, x, y, s, R_) {
    c.save(); c.translate(x, y); c.scale(s, s); groundShadow(c, 4, 2, 36, 7, 0.3);
    beam(c, -26, -14, 24, -12, 5.4); beam(c, -16, -13, -4, -42, 4.6); beam(c, 12, -12, 2, -34, 4.6); beam(c, -4, -42, 28, -54, 4); beam(c, -4, -42, -30, -34, 3.6);
    E(c, -18, -8, 10, 10, '#6a4a2a', 2.4); E(c, 18, -6, 9, 9, '#6a4a2a', 2.4); c.strokeStyle = INK; c.lineWidth = 1.6; [[-18, -8], [18, -6]].forEach(function (q) { c.beginPath(); c.moveTo(q[0] - 8, q[1]); c.lineTo(q[0] + 8, q[1]); c.moveTo(q[0], q[1] - 8); c.lineTo(q[0], q[1] + 8); c.stroke(); });
    E(c, 30, -53, 7, 5, '#5a3a1a', 2); E(c, 36, -3, 6, 4, '#8a8a88', 2); E(c, -40, -2, 5, 3.4, '#8a8a88', 2); c.restore();
  };
  DECOR.banner = function (c, x, y, s, R_, col) {
    c.save(); c.translate(x, y); c.scale(s, s); groundShadow(c, 2, 1, 14, 4, 0.3); E(c, 0, -2, 9, 4, '#8a8a88', 2); banner(c, 0, -3, 62, col || '#a32020', 0.6, (x * 0.01) % 6, '#e8c24a', 20); c.restore();
  };
  DECOR.hay = function (c, x, y, s, R_) {
    c.save(); c.translate(x, y); c.scale(s, s); groundShadow(c, 3, 1, 26, 6, 0.3);
    cel(c, function (k) { k.moveTo(-20, 0); k.quadraticCurveTo(-22, -26, 0, -32); k.quadraticCurveTo(22, -26, 20, 0); k.closePath(); }, '#d8b448', 2.6);
    c.strokeStyle = 'rgba(120,80,20,.6)'; c.lineWidth = 1.4; c.beginPath(); for (var i = -3; i <= 3; i++) { c.moveTo(i * 5, -4); c.lineTo(i * 5.6, -26); } c.stroke();
    c.strokeStyle = '#8a5a30'; c.lineWidth = 2.6; c.beginPath(); c.moveTo(-19, -12); c.lineTo(19, -12); c.stroke(); c.restore();
  };
  DECOR.tent = function (c, x, y, s, R_, col) {
    c.save(); c.translate(x, y); c.scale(s, s); groundShadow(c, 3, 2, 30, 7, 0.3);
    P(c, [-28, 0, 0, -40, 28, 0], col || '#b8a47a', 2.6); P(c, [-7, 0, 0, -20, 7, 0], '#2a1c14', 2); beam(c, 0, -40, 0, -52, 2.4); P(c, [0, -52, 14, -48, 0, -44], '#b02a2a', 1.6); c.restore();
  };
  DECOR.brazier = function (c, x, y, s, R_) {
    c.save(); c.translate(x, y); c.scale(s, s); groundShadow(c, 2, 1, 14, 4, 0.3);
    beam(c, -9, 0, -4, -20, 3); beam(c, 9, 0, 4, -20, 3); beam(c, 0, 0, 0, -20, 3); cel(c, function (k) { k.moveTo(-12, -22); k.quadraticCurveTo(0, -10, 12, -22); k.closePath(); }, '#4a4a52', 2.4); E(c, 0, -22, 12, 3.4, '#2a2a30', 1.6);
    torchFlame(c, 0, -26, 0.3, (x * 0.07) % 9, 1.5); c.restore();
  };
  DECOR.snowman = function (c, x, y, s, R_) {
    c.save(); c.translate(x, y); c.scale(s, s); groundShadow(c, 2, 1, 16, 4, 0.28);
    E(c, 0, -10, 12, 11, '#f4faff', 2.4); E(c, 0, -28, 9, 8.6, '#f4faff', 2.4); E(c, 0, -42, 6.6, 6.4, '#f4faff', 2.2);
    c.strokeStyle = '#5a3a22'; c.lineWidth = 2; c.lineCap = 'round'; c.beginPath(); c.moveTo(-9, -29); c.lineTo(-20, -36); c.moveTo(9, -29); c.lineTo(20, -35); c.stroke();
    P(c, [-1, -42, 8, -40, -1, -39], '#e8761a', 1.4); R(c, -5, -52, 10, 6, 1, '#2a2a30', 1.6); c.fillStyle = INK; c.fillRect(-3, -44, 1.6, 1.6); c.fillRect(2, -44, 1.6, 1.6); c.restore();
  };
  function stoneCol(b) { return b === 'citadel' ? '#6a6680' : b === 'volcano' ? '#5a4a44' : b === 'tundra' ? '#c0ccd8' : b === 'autumn' ? '#a8987c' : '#a39a86'; }
  function bannerCol(b) { return b === 'citadel' ? '#5a2a7a' : b === 'volcano' ? '#c0360e' : b === 'tundra' ? '#2e5fa8' : b === 'autumn' ? '#b8561e' : '#a32020'; }
  var DECOR_BY_BIOME = {
    grassland: [['oak', 5], ['pine', 1.4], ['rock', 1.4], ['bush', 1.6], ['flowers', 2], ['mushroom', 0.5]],
    desert: [['cactus', 3], ['palm', 1.2], ['rock', 2], ['bones', 0.8], ['deadtree', 0.8], ['pillar', 0.7]],
    tundra: [['pine', 5], ['rock', 1.6], ['crystal', 1.5], ['bush', 0.8]],
    swamp: [['deadtree', 4], ['rock', 1.5], ['mushroom', 2], ['bush', 1.5], ['pillar', 0.5]],
    autumn: [['oak', 5], ['pine', 1.2], ['rock', 1.4], ['bush', 1.6], ['mushroom', 1.2], ['flowers', 0.6]],
    citadel: [['pillar', 1.6], ['deadtree', 2], ['rock', 2], ['crystal', 1.6], ['bones', 1.2], ['lavarock', 0.6]],
    volcano: [['lavarock', 3], ['rock', 2], ['deadtree', 1.4], ['crystal', 1.6], ['bones', 0.6]]
  };
  function drawDecor(c, d, biome, R_) {
    var pal = PAL[biome], t = d.t, s = d.s || 1;
    switch (t) {
      case 'pine': DECOR.pine(c, d.x, d.y, s, R_, biome === 'tundra'); break;
      case 'deadtree': DECOR.deadtree(c, d.x, d.y, s, R_, biome === 'swamp'); break;
      case 'rock': DECOR.rock(c, d.x, d.y, s, R_, biome === 'desert' ? '#c8a878' : biome === 'tundra' ? '#b8c8d8' : biome === 'volcano' ? '#4a3c3a' : biome === 'citadel' ? '#5a566a' : '#9a9a98', biome === 'swamp' || biome === 'grassland' ? '#5a8a3a' : biome === 'tundra' ? '#f4faff' : null); break;
      case 'bush': DECOR.bush(c, d.x, d.y, s, R_, biome === 'swamp' ? '#3a5a2e' : biome === 'tundra' ? '#7aa898' : '#3f8a34'); break;
      case 'mushroom': DECOR.mushroom(c, d.x, d.y, s, R_, biome === 'swamp'); break;
      case 'crystal': DECOR.crystal(c, d.x, d.y, s, R_, biome === 'volcano' ? '#ff6a4a' : biome === 'citadel' ? '#c08cff' : '#8fe0ff'); break;
      case 'pillar': DECOR.pillar(c, d.x, d.y, s, R_, biome === 'swamp' ? '#8a9a78' : biome === 'citadel' ? '#6a6680' : '#b8aa88'); break;
      case 'oak': DECOR.oak(c, d.x, d.y, s, R_, biome === 'autumn'); break;
      case 'ruins': case 'statue': case 'obelisk': case 'tomb': case 'well': DECOR[t](c, d.x, d.y, s, R_, stoneCol(biome)); break;
      case 'wall': DECOR.wall(c, d.x, d.y, s, R_, stoneCol(biome), d.len, d.a); break;
      case 'banner': DECOR.banner(c, d.x, d.y, s, R_, bannerCol(biome)); break;
      default: if (DECOR[t]) DECOR[t](c, d.x, d.y, s, R_);
    }
  }

  /* ---- path sampling (Catmull-Rom → evenly spaced points). main.js should walk THESE so enemies follow the drawn road. ---- */
  function samplePath(pts, step) {
    step = step || 4; var out = [], n = pts.length, i, t, p0, p1, p2, p3;
    if (n < 2) return pts.map(function (p, k) { return { x: p.x, y: p.y, d: 0 }; });
    var dense = [];
    for (i = 0; i < n - 1; i++) {
      p0 = pts[max(0, i - 1)]; p1 = pts[i]; p2 = pts[i + 1]; p3 = pts[min(n - 1, i + 2)];
      var seg = sqrt((p2.x - p1.x) * (p2.x - p1.x) + (p2.y - p1.y) * (p2.y - p1.y)), m = max(2, Math.ceil(seg / 3));
      for (t = 0; t < m; t++) { var u = t / m, u2 = u * u, u3 = u2 * u; dense.push({ x: 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * u + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * u2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * u3), y: 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * u + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * u2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * u3) }); }
    }
    dense.push({ x: pts[n - 1].x, y: pts[n - 1].y });
    var acc = 0, next = 0, d = 0; out.push({ x: dense[0].x, y: dense[0].y, d: 0 });
    for (i = 1; i < dense.length; i++) {
      var dx = dense[i].x - dense[i - 1].x, dy = dense[i].y - dense[i - 1].y; d += sqrt(dx * dx + dy * dy);
      if (d - next >= step) { next = d; out.push({ x: dense[i].x, y: dense[i].y, d: d }); }
    }
    var last = dense[dense.length - 1]; if (out[out.length - 1].x !== last.x || out[out.length - 1].y !== last.y) out.push({ x: last.x, y: last.y, d: d });
    return out;
  }
  function distToPath(samples, x, y) { var m = 1e9; for (var i = 0; i < samples.length; i += 2) { var dx = samples[i].x - x, dy = samples[i].y - y, q = dx * dx + dy * dy; if (q < m) m = q; } return sqrt(m); }

  /* ---- background build ---- */
  var PATH_W = 46;
  function buildBackground(level) {
    var st = KTD.stage, pw = st.canvas.width, ph = st.canvas.height, key = (level.id || level.name || '') + '|' + (level.seed || 1) + '|' + pw + 'x' + ph;
    if (bgCache[key]) return bgCache[key];
    var oldKey = Object.keys(bgCache); if (oldKey.length > 1) delete bgCache[oldKey[0]];
    var biome = level.biome || 'grassland', pal = PAL[biome] || PAL.grassland, R_ = rng((level.seed || 1) * 977 + 13), W = 1280, Hh = 720;
    var back = document.createElement('canvas'), front = document.createElement('canvas'); back.width = front.width = pw; back.height = front.height = ph;
    var c = back.getContext('2d'), cf = front.getContext('2d'), sc = pw / W; c.setTransform(sc, 0, 0, sc, 0, 0); cf.setTransform(sc, 0, 0, sc, 0, 0);
    var oldDetail = Q.detail; Q.detail = 2;
    var samples = (level.paths || []).map(function (p) { return samplePath(p, 5); }), i, j;
    /* ground */
    var g = c.createLinearGradient(0, 0, 0, Hh); g.addColorStop(0, pal.g[2]); g.addColorStop(0.5, pal.g[0]); g.addColorStop(1, pal.g[1]); c.fillStyle = g; c.fillRect(0, 0, W, Hh);
    for (i = 0; i < 260; i++) { c.globalAlpha = 0.07 + R_() * 0.1; c.fillStyle = pal.g[(R_() * 4) | 0]; c.beginPath(); c.ellipse(R_() * W, R_() * Hh, 30 + R_() * 90, 14 + R_() * 40, R_() * 3, 0, TAU); c.fill(); }
    c.globalAlpha = 1;
    var tuft = biome === 'desert' ? '#b8904a' : biome === 'tundra' ? '#f8fcff' : biome === 'volcano' ? '#2a1a16' : biome === 'citadel' ? '#6a6a88' : pal.gl;
    c.lineCap = 'round'; for (i = 0; i < 1100; i++) { var tx = R_() * W, ty = R_() * Hh; c.globalAlpha = 0.5 + R_() * 0.4; c.strokeStyle = i % 3 ? tuft : pal.g[3]; c.lineWidth = 1.4; c.beginPath(); c.moveTo(tx - 2, ty); c.lineTo(tx - 3, ty - 4 - R_() * 3); c.moveTo(tx, ty); c.lineTo(tx, ty - 5 - R_() * 4); c.moveTo(tx + 2, ty); c.lineTo(tx + 3, ty - 4 - R_() * 3); c.stroke(); }
    c.globalAlpha = 1;
    if (biome === 'volcano') { c.save(); c.globalCompositeOperation = 'lighter'; c.strokeStyle = 'rgba(255,100,20,.55)'; c.lineWidth = 2; for (i = 0; i < 22; i++) { var cx0 = R_() * W, cy0 = R_() * Hh; c.beginPath(); c.moveTo(cx0, cy0); for (j = 0; j < 4; j++) c.lineTo(cx0 + (R_() - 0.5) * 50, cy0 + (R_() - 0.5) * 36 + j * 6); c.stroke(); } c.restore(); }
    if (biome === 'tundra') { c.fillStyle = 'rgba(255,255,255,.7)'; for (i = 0; i < 40; i++) { c.beginPath(); c.ellipse(R_() * W, R_() * Hh, 20 + R_() * 40, 5 + R_() * 8, 0, 0, TAU); c.fill(); } }

    /* water / lava pools (pre-placed so decor avoids them) */
    var waters = level.water ? level.water.slice() : [], want = biome === 'swamp' ? 3 : biome === 'volcano' ? 2 : 1, tries = 0;
    while (!level.water && waters.length < want && tries++ < 80) {
      var wx = 80 + R_() * (W - 160), wy = 120 + R_() * (Hh - 220), wr = 46 + R_() * 38;
      if (distToPathAll(samples, wx, wy) < wr * 0.8 + PATH_W / 2 + 20) continue;
      if ((level.slots || []).some(function (s) { return Math.hypot(s.x - wx, s.y - wy) < wr + 50; })) continue;
      if (waters.some(function (w) { return Math.hypot(w.x - wx, w.y - wy) < w.rx + wr + 20; })) continue;
      waters.push({ x: wx, y: wy, rx: wr, ry: wr * 0.58 });
    }
    waters.forEach(function (w) {
      c.save(); c.translate(w.x, w.y);
      cel(c, pBlob(bumpy(0, 0, w.rx * 1.12, rng(w.x | 0), 12).map(function (v, k) { return k % 2 ? v * 0.62 : v; })), mix(pal.dirt, '#fff', 0.1), 3);   // muddy bank
      var wg = c.createRadialGradient(0, 0, 4, 0, 0, w.rx); wg.addColorStop(0, pal.water); wg.addColorStop(1, pal.waterD); c.fillStyle = wg; c.beginPath(); c.ellipse(0, 0, w.rx * 0.96, w.ry * 0.96, 0, 0, TAU); c.fill(); ink(c, 2.4); c.stroke();
      if (biome !== 'volcano') { c.strokeStyle = 'rgba(255,255,255,.4)'; c.lineWidth = 2; c.beginPath(); c.ellipse(0, 0, w.rx * 0.82, w.ry * 0.8, 0, PI * 1.05, PI * 1.5); c.stroke(); }
      c.restore();
      if (biome !== 'volcano' && biome !== 'tundra') { DECOR.reeds(c, w.x - w.rx * 0.9, w.y + w.ry * 0.3, 0.9, R_); DECOR.reeds(c, w.x + w.rx * 0.7, w.y + w.ry * 0.75, 0.8, R_); }
    });

    /* rivers / chasms / lava flows (level.rivers = [{pts:[{x,y}…], w, kind:'water'|'ice'|'lava'|'chasm'}]) */
    var rivers = (level.rivers || []).map(function (r) { return { w: r.w || 64, kind: r.kind || (biome === 'volcano' ? 'lava' : biome === 'tundra' ? 'ice' : biome === 'citadel' ? 'chasm' : 'water'), s: samplePath(r.pts, 6) }; });
    rivers.forEach(function (r) {
      function rs(w, col) { c.lineWidth = w; c.strokeStyle = col; c.lineCap = 'round'; c.lineJoin = 'round'; c.beginPath(); r.s.forEach(function (q, k) { k ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y); }); c.stroke(); }
      c.save(); c.translate(3, 4); c.globalAlpha = 0.3; rs(r.w + 18, '#000'); c.restore();
      rs(r.w + 14, INK);
      if (r.kind === 'lava') { rs(r.w + 8, '#2a1a16'); rs(r.w, '#8a2a0a'); rs(r.w - 12, pal.water); c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.55; rs(r.w * 0.38, '#ffd24a'); c.restore(); }
      else if (r.kind === 'chasm') { rs(r.w + 8, '#3a3648'); rs(r.w, '#1a0c2a'); rs(r.w - 16, '#0a0414'); c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.28; rs(r.w * 0.3, '#7a3ac8'); c.restore(); }
      else if (r.kind === 'ice') { rs(r.w + 8, '#dfeaf2'); rs(r.w, '#9ccfe8'); rs(r.w - 14, '#cfeefa'); c.save(); c.globalAlpha = 0.7; c.strokeStyle = '#fff'; c.lineWidth = 1.6; for (i = 0; i < r.s.length - 3; i += 5) { var q0 = r.s[i]; c.beginPath(); c.moveTo(q0.x + (R_() - 0.5) * r.w * 0.6, q0.y + (R_() - 0.5) * r.w * 0.6); c.lineTo(q0.x + (R_() - 0.5) * r.w * 0.8, q0.y + (R_() - 0.5) * r.w * 0.8); c.stroke(); } c.restore(); }
      else { rs(r.w + 8, mix(pal.dirt, '#fff', 0.1)); rs(r.w, pal.waterD); rs(r.w - 10, pal.water); c.save(); c.globalAlpha = 0.45; rs(r.w * 0.32, mix(pal.water, '#fff', 0.5)); c.restore();
        c.save(); c.strokeStyle = 'rgba(255,255,255,.6)'; c.lineWidth = 2; c.lineCap = 'round'; for (i = 0; i < r.s.length; i += 9) { var q1 = r.s[i]; c.beginPath(); c.moveTo(q1.x - 8, q1.y + (R_() - 0.5) * r.w * 0.5); c.lineTo(q1.x + 8, q1.y + (R_() - 0.5) * r.w * 0.5); c.stroke(); } c.restore(); }
    });
    waters.forEach(function (w) { if (!w.ice) return; c.save(); c.translate(w.x, w.y); c.fillStyle = 'rgba(236,250,255,.72)'; c.beginPath(); c.ellipse(0, 0, w.rx * 0.96, w.ry * 0.96, 0, 0, TAU); c.fill(); c.strokeStyle = 'rgba(255,255,255,.95)'; c.lineWidth = 1.8;
      for (i = 0; i < 7; i++) { var ca = R_() * TAU, cr = R_() * 0.7; c.beginPath(); c.moveTo(cos(ca) * w.rx * cr, sin(ca) * w.ry * cr); c.lineTo(cos(ca + 0.5) * w.rx * (cr + 0.3), sin(ca + 0.5) * w.ry * (cr + 0.3)); c.stroke(); } ink(c, 2.4); c.beginPath(); c.ellipse(0, 0, w.rx * 0.96, w.ry * 0.96, 0, 0, TAU); c.stroke(); c.restore(); });

    /* roads: outlines first, then fills, so crossings merge cleanly */
    function strokeAll(w, col) { c.lineWidth = w; c.strokeStyle = col; c.lineCap = 'round'; c.lineJoin = 'round'; samples.forEach(function (s) { c.beginPath(); s.forEach(function (p, k) { k ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y); }); c.stroke(); }); }
    c.save(); c.translate(3, 4); c.globalAlpha = 0.3; strokeAll(PATH_W + 12, '#000'); c.restore();
    strokeAll(PATH_W + 10, INK); strokeAll(PATH_W + 4, pal.edge); strokeAll(PATH_W, pal.dirtD); strokeAll(PATH_W - 6, pal.dirt);
    c.globalAlpha = 0.35; strokeAll(PATH_W - 20, mix(pal.dirt, '#fff', 0.25)); c.globalAlpha = 1;
    /* cobblestones + pebbles + ruts */
    samples.forEach(function (s) {
      for (i = 2; i < s.length - 1; i += 2) {
        var p = s[i], q = s[i + 1] || p, a = Math.atan2(q.y - p.y, q.x - p.x), off = (R_() - 0.5) * (PATH_W - 14), nx = -sin(a), ny = cos(a), cx1 = p.x + nx * off, cy1 = p.y + ny * off, rr = 4.2 + R_() * 3.6;
        E(c, cx1, cy1, rr * 1.25, rr * 0.82, pal.cob[(R_() * 3) | 0], 1.6, a + R_() * 0.6);
        if (R_() < 0.35) { c.fillStyle = 'rgba(0,0,0,.2)'; c.beginPath(); c.arc(p.x + nx * (R_() - 0.5) * 30, p.y + ny * (R_() - 0.5) * 30, 1.4, 0, TAU); c.fill(); }
      }
      c.strokeStyle = 'rgba(40,24,10,.22)'; c.lineWidth = 2; [-9, 9].forEach(function (o) { c.beginPath(); s.forEach(function (p, k) { var pa = s[min(s.length - 1, k + 1)], a = Math.atan2(pa.y - p.y, pa.x - p.x); var x = p.x - sin(a) * o, y = p.y + cos(a) * o; k ? c.lineTo(x, y) : c.moveTo(x, y); }); c.stroke(); });
      for (i = 0; i < s.length; i += 3) {                    // worn edges: grass tufts & pebbles creeping over the border
        var pp = s[i], pn = s[min(s.length - 1, i + 1)], aa = Math.atan2(pn.y - pp.y, pn.x - pp.x);
        [-1, 1].forEach(function (side) { if (R_() < 0.55) { var ex = pp.x - sin(aa) * side * (PATH_W / 2 + 1 + R_() * 5), ey = pp.y + cos(aa) * side * (PATH_W / 2 + 1 + R_() * 5); c.strokeStyle = INK; c.lineWidth = 3.6; c.beginPath(); c.moveTo(ex - 3, ey + 1); c.lineTo(ex - 4, ey - 6); c.moveTo(ex, ey + 1); c.lineTo(ex, ey - 8); c.moveTo(ex + 3, ey + 1); c.lineTo(ex + 4, ey - 6); c.stroke(); c.strokeStyle = pal.g[(R_() * 3) | 0]; c.lineWidth = 1.8; c.stroke(); } });
      }
    });

    /* bridges: wooden (or stone/obsidian) decks laid along the road wherever it crosses a river or chasm */
    (level.bridges || []).forEach(function (br) {
      var pts = br.pts, wood = biome === 'citadel' ? '#5a566a' : biome === 'volcano' ? '#4a3c3a' : '#9a6a38', woodD = mix(wood, '#000', 0.32), n = pts.length, k;
      function line(w, col, off) { c.lineWidth = w; c.strokeStyle = col; c.lineCap = 'butt'; c.lineJoin = 'round'; c.beginPath(); pts.forEach(function (q, j) { var nb = pts[min(n - 1, j + 1)], pv = pts[max(0, j - 1)], a = Math.atan2(nb.y - pv.y, nb.x - pv.x), ox = -sin(a) * off, oy = cos(a) * off; j ? c.lineTo(q.x + ox, q.y + oy) : c.moveTo(q.x + ox, q.y + oy); }); c.stroke(); }
      line(PATH_W + 20, INK, 0); line(PATH_W + 13, woodD, 0); line(PATH_W + 1, wood, 0);
      c.strokeStyle = 'rgba(30,16,6,.55)'; c.lineWidth = 1.8; for (k = 0; k < n; k += 1) { var q = pts[k], nb2 = pts[min(n - 1, k + 1)], pv2 = pts[max(0, k - 1)], aa = Math.atan2(nb2.y - pv2.y, nb2.x - pv2.x), hw = PATH_W / 2 - 1; if (k % 2) continue; c.beginPath(); c.moveTo(q.x - sin(aa) * hw, q.y + cos(aa) * hw); c.lineTo(q.x + sin(aa) * hw, q.y - cos(aa) * hw); c.stroke(); }
      [-1, 1].forEach(function (sd) { line(6.4, INK, sd * (PATH_W / 2 + 6)); line(3.4, mix(wood, '#fff', 0.15), sd * (PATH_W / 2 + 6)); });
      for (k = 0; k < n; k += 4) { var qq = pts[k], n3 = pts[min(n - 1, k + 1)], p3 = pts[max(0, k - 1)], a3 = Math.atan2(n3.y - p3.y, n3.x - p3.x); [-1, 1].forEach(function (sd) { var px = qq.x - sin(a3) * sd * (PATH_W / 2 + 6), py = qq.y + cos(a3) * sd * (PATH_W / 2 + 6); E(c, px, py, 3.6, 3.6, mix(wood, '#fff', 0.2), 1.6); }); }
    });

    /* decor: explicit list wins, otherwise scatter by biome while keeping roads / slots clear */
    var gateSpots = (level.paths || []).map(function (p) { return p[0]; }); if (level.gate) gateSpots.push(level.gate); else if ((level.paths || [])[0]) gateSpots.push(level.paths[0][level.paths[0].length - 1]);
    /* mandatory spatial filter for EVERY prop (explicit and procedural): ≥80px from plots, ≥60px from the road, ≥105px from gates, ≥45px inside the screen.
       Tall props are probed at base, mid and canopy so treetops never cover a plot, the road or a gate. */
    var PH = { oak: 46, pine: 58, palm: 52, deadtree: 46, statue: 42, pillar: 46, obelisk: 52, tomb: 26, ruins: 40, tent: 30, catapult: 36, crystal: 28, snowman: 30, banner: 44, well: 24, hay: 20, lavarock: 30, brazier: 28, mushroom: 36, cactus: 38, wall: 22, fissure: 6, bones: 8, flowers: 6, rock: 18, bush: 20 };
    function propClear(x, y, sc, kind, d) {
      if (x < 45 || x > W - 45 || y < 85 || y > Hh - 45) return false;
      var h = (PH[kind] || 28) * (sc || 1), probes = [[x, y], [x, y - h * 0.55], [x, y - h]], m, k;
      if (d && d.len) { var an = d.a || 0, hl = d.len / 2; probes.push([x + Math.cos(an) * hl, y + Math.sin(an) * hl], [x - Math.cos(an) * hl, y - Math.sin(an) * hl]); }
      for (m = 0; m < probes.length; m++) {
        var px = probes[m][0], py = probes[m][1];
        if (distToPathAll(samples, px, py) < 60) return false;
        for (k = 0; k < gateSpots.length; k++) if (Math.hypot(gateSpots[k].x - px, gateSpots[k].y - py) < 105) return false;
        for (k = 0; k < (level.slots || []).length; k++) if (Math.hypot(level.slots[k].x - px, level.slots[k].y - py) < 80) return false;
      }
      return true;
    }
    var decor = level.decor ? level.decor.filter(function (d) { return propClear(d.x, d.y, d.s, d.t, d); }) : [], table = DECOR_BY_BIOME[biome] || DECOR_BY_BIOME.grassland, tot = 0; table.forEach(function (t) { tot += t[1]; });
    if (!level.decor || level.scatter) {
      var target = biome === 'tundra' || biome === 'grassland' ? 95 : 70; tries = 0;
      while (decor.length < target && tries++ < 1600) {
        var dx = 45 + R_() * (W - 90), dy = 85 + R_() * (Hh - 130), edge = dx < 110 || dx > W - 110 || dy < 130 || dy > Hh - 90;
        if (!edge && R_() < 0.55) continue;
        if (rivers.some(function (r) { return distToPath(r.s, dx, dy) < r.w / 2 + 30; })) continue;
        if (waters.some(function (w) { return Math.pow((dx - w.x) / (w.rx + 22), 2) + Math.pow((dy - w.y) / (w.ry + 18), 2) < 1; })) continue;
        if (decor.some(function (d) { return Math.hypot(d.x - dx, d.y - dy) < 45; })) continue;                   // ≥45px between props
        var r = R_() * tot, kind = table[0][0]; for (j = 0; j < table.length; j++) { r -= table[j][1]; if (r <= 0) { kind = table[j][0]; break; } }
        var ds = (kind === 'flowers' ? 1 : 0.8 + R_() * 0.45) * (edge && (kind === 'oak' || kind === 'pine') ? 1.12 : 1);
        if (!propClear(dx, dy, ds, kind, null)) continue;
        decor.push({ t: kind, x: dx, y: dy, s: ds });
      }
    }
    decor.sort(function (a, b) { return a.y - b.y; });
    decor.forEach(function (d) { var rr = rng((d.x * 31 + d.y * 17) | 0); drawDecor(d.y > 640 || d.fg ? cf : c, d, biome, rr); });
    /* vignette */
    var vg = c.createRadialGradient(W / 2, Hh / 2, Hh * 0.45, W / 2, Hh / 2, W * 0.72); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(8,4,2,.5)'); c.fillStyle = vg; c.fillRect(0, 0, W, Hh);
    Q.detail = oldDetail;
    var bg = { back: back, front: front, waters: waters, biome: biome, samples: samples, key: key, level: level };
    bgCache[key] = bg; return bg;
  }
  function distToPathAll(samples, x, y) { var m = 1e9; for (var i = 0; i < samples.length; i++) m = min(m, distToPath(samples[i], x, y)); return m; }
  window.addEventListener('ktd:resize', function () { bgCache = {}; });

  /* ---- animated overlays ---- */
  function drawAnimated(c, bg, tt) {
    var lava = bg.biome === 'volcano', i;
    bg.waters.forEach(function (w, k) {
      if (w.ice) return;
      c.save(); c.translate(w.x, w.y);
      if (lava) { c.globalCompositeOperation = 'lighter'; var gg = c.createRadialGradient(0, 0, 4, 0, 0, w.rx * 1.3); gg.addColorStop(0, 'rgba(255,170,60,.6)'); gg.addColorStop(1, 'rgba(255,80,10,0)'); c.fillStyle = gg; c.globalAlpha = 0.6 + 0.3 * sin(tt * 2 + k); c.beginPath(); c.ellipse(0, 0, w.rx * 1.3, w.ry * 1.3, 0, 0, TAU); c.fill(); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; c.fillStyle = '#ffd24a'; for (i = 0; i < 4; i++) { var ph = (tt * 0.6 + i * 0.27 + k) % 1; c.globalAlpha = sin(ph * PI); c.beginPath(); c.arc(sin(i * 5 + k) * w.rx * 0.6, cos(i * 3) * w.ry * 0.5, 2 + ph * 4, 0, TAU); c.fill(); } }
      else { c.lineWidth = 1.6; for (i = 0; i < 3; i++) { var p = (tt * 0.35 + i / 3 + k * 0.31) % 1; c.globalAlpha = (1 - p) * 0.55; c.strokeStyle = '#ffffff'; c.beginPath(); c.ellipse(sin(k * 7 + i * 2) * w.rx * 0.3, cos(k * 3 + i) * w.ry * 0.2, w.rx * 0.18 + p * w.rx * 0.5, (w.rx * 0.18 + p * w.rx * 0.5) * 0.58, 0, 0, TAU); c.stroke(); }
        c.globalAlpha = 0.5 + 0.4 * sin(tt * 3 + k); c.fillStyle = '#fff'; for (i = 0; i < 3; i++) c.fillRect(-w.rx * 0.5 + i * w.rx * 0.45 + sin(tt + i) * 3, -w.ry * 0.4 + i * 5, 5, 1.6); }
      c.restore();
    });
  }
  /* ---- the single end gate: upright 2.5D, arch faces the incoming road (left / right / front). Never rotated by the road angle. ---- */
  function endGateFromPath(p) { var e = p[p.length - 1], f = p[p.length - 2] || e, dx = e.x - f.x, dy = e.y - f.y; return { x: e.x, y: e.y, dir: abs(dx) >= 0.6 * abs(dy) ? (dx >= 0 ? 'left' : 'right') : 'front' }; }
  function endGate(c, g, tt) {
    var dir = g.dir || 'front', i;
    function tower(ox, oy, id) { taperTower(c, ox, oy + 6, 26, oy - 50, 22, STONE, 7); crenels(c, ox - 12, oy - 52, 24, 3, 6, STONE_L); roofCone(c, ox, oy - 56, 28, 20, '#2e5fa8', '#c9992e'); banner(c, ox, oy - 74, 12, '#2e5fa8', tt, id, '#e8c24a', 10); }
    c.save(); c.translate(g.x, g.y);
    if (dir === 'front') {                                  // road meets the arch base at the final waypoint
      groundShadow(c, 4, 6, 78, 11, 0.3);
      masonryP(c, pRR(-46, -38, 92, 38, 2), -46, -38, 92, 38, STONE, 8, 10, 2.6); crenels(c, -38, -44, 76, 6, 6, STONE_L);
      c.beginPath(); c.moveTo(-18, 2); c.lineTo(-18, -20); c.arc(0, -20, 18, PI, 0); c.lineTo(18, 2); c.closePath(); c.fillStyle = '#120c09'; c.fill(); ink(c, 2.8); c.stroke();
      c.strokeStyle = '#5a4838'; c.lineWidth = 2; c.beginPath(); for (i = -11; i <= 11; i += 7.3) { c.moveTo(i, -36); c.lineTo(i, -12); } c.moveTo(-15, -26); c.lineTo(15, -26); c.moveTo(-17, -18); c.lineTo(17, -18); c.stroke();
      cel(c, pPoly([-6, -40, 6, -40, 3.4, -31, -3.4, -31]), STONE_L, 1.8);
      tower(-52, 0, 1); tower(52, 0, 2); torchFlame(c, -26, -14, tt, 3, 0.8); torchFlame(c, 26, -14, tt, 4, 0.8);
    } else {                                                // side view: arch opening on the face toward the road, towers stacked north / south
      var sd = dir === 'left' ? -1 : 1, cx = -sd * 14;      // slab sits just beyond the road end so the road runs into the opening
      groundShadow(c, cx + 4, 6, 40, 62, 0.26);
      tower(cx, -50, 1);
      masonryP(c, pRR(cx - 14, -78, 28, 120, 2), cx - 14, -78, 28, 120, STONE, 8, 10, 2.6);
      c.fillStyle = STONE_L; ink(c, 2); c.beginPath(); c.rect(cx - 14, -78, 28, 7); c.fill(); c.stroke();
      c.beginPath(); c.ellipse(sd * 0, -14, 9, 21, 0, 0, TAU); c.fillStyle = '#120c09'; c.fill(); ink(c, 2.8); c.stroke();
      c.strokeStyle = '#5a4838'; c.lineWidth = 1.8; c.beginPath(); for (i = -26; i <= -4; i += 7) { c.moveTo(-5, i); c.lineTo(5, i); } c.moveTo(0, -33); c.lineTo(0, 4); c.stroke();
      tower(cx, 50, 2); torchFlame(c, sd * 16, -34, tt, 3, 0.8); torchFlame(c, sd * 16, 12, tt, 4, 0.8);
    }
    c.restore();
  }
  function drawGates(c, level, tt) {
    var paths = level.paths || [], i, a, b;
    paths.forEach(function (p, k) {
      a = p[0]; b = p[1] || p[0]; var ang = Math.atan2(b.y - a.y, b.x - a.x);   // spawn: warning skull banner + torches
      c.save(); c.translate(a.x, a.y); [-1, 1].forEach(function (s, j) { var ox = -sin(ang) * s * 34, oy = cos(ang) * s * 34; beam(c, ox, oy + 4, ox, oy - 32, 3.6); torchFlame(c, ox, oy - 34, tt, k * 2 + j, 1); banner(c, ox, oy - 8, 24, '#6a1a1a', tt, k + j, '#1b1410', 14); });
      c.restore();
      if (k > 0) return;                                  // ONE exit gate per level, at the final waypoint, drawn upright (never rotated)
      endGate(c, level.gate || endGateFromPath(p), tt);
    });
  }
  function drawAmbient(c, biome, tt) {
    var N = biome === 'tundra' ? 60 : 34, W = 1280, H_ = 720, i;
    for (i = 0; i < N; i++) {
      var r1 = (sin(i * 12.9898) * 43758.5453) % 1, r2 = (sin(i * 78.233) * 12345.6789) % 1, r3 = (sin(i * 39.346) * 9871.321) % 1; r1 = abs(r1); r2 = abs(r2); r3 = abs(r3);
      var x, y;
      if (biome === 'tundra') { x = (r1 * W + tt * (14 + r3 * 20) + sin(tt + i) * 14) % W; y = (r2 * H_ + tt * (24 + r3 * 26)) % H_; c.globalAlpha = 0.85; c.fillStyle = '#fff'; c.beginPath(); c.arc(x, y, 1.4 + r3 * 1.6, 0, TAU); c.fill(); }
      else if (biome === 'volcano') { x = (r1 * W + sin(tt * 0.8 + i) * 22) % W; y = H_ - ((r2 * H_ + tt * (18 + r3 * 30)) % H_); c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.6 * (1 - y / H_ + 0.2); c.fillStyle = r3 > 0.5 ? '#ff9a2a' : '#ffd24a'; c.beginPath(); c.arc(x, y, 1.2 + r3 * 1.6, 0, TAU); c.fill(); c.globalCompositeOperation = 'source-over'; }
      else if (biome === 'citadel') { x = (r1 * W + sin(tt * 0.6 + i) * 30) % W; y = H_ - ((r2 * H_ + tt * (10 + r3 * 18)) % H_); c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.5; c.fillStyle = '#c08cff'; c.beginPath(); c.arc(x, y, 1.4 + r3 * 1.6, 0, TAU); c.fill(); c.globalCompositeOperation = 'source-over'; }
      else if (biome === 'swamp') { x = (r1 * W + sin(tt * 0.5 + i * 2) * 40) % W; y = (r2 * H_ + cos(tt * 0.4 + i) * 30) % H_; c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.5 + 0.5 * sin(tt * 2 + i * 1.7); c.fillStyle = '#d8ff7a'; c.beginPath(); c.arc(x, y, 1.8, 0, TAU); c.fill(); c.globalAlpha *= 0.3; c.beginPath(); c.arc(x, y, 5, 0, TAU); c.fill(); c.globalCompositeOperation = 'source-over'; }
      else if (biome === 'desert') { x = (r1 * W + tt * (40 + r3 * 40)) % W; y = (r2 * H_ + sin(tt + i) * 8) % H_; c.globalAlpha = 0.3; c.fillStyle = '#f4dca0'; c.beginPath(); c.ellipse(x, y, 4 + r3 * 4, 1.2, 0, 0, TAU); c.fill(); }
      else { x = (r1 * W + tt * (16 + r3 * 14) + sin(tt * 1.3 + i) * 18) % W; y = (r2 * H_ + tt * (14 + r3 * 16)) % H_; c.globalAlpha = 0.8; c.save(); c.translate(x, y); c.rotate(tt * 1.4 + i); c.fillStyle = biome === 'autumn' ? (i % 3 ? '#d8742a' : '#e8c24a') : (i % 3 ? '#8ccb54' : '#e8c24a'); c.beginPath(); c.ellipse(0, 0, 3, 1.5, 0, 0, TAU); c.fill(); c.restore(); }
    }
    c.globalAlpha = 1;
  }

  /* ==========================================================================
     PROJECTILES & SPELL VISUALS
     ========================================================================== */
  function drawCrossbowBolt(c, p) {              // heavy iron-tipped bolt with a steel streak
    var a = Math.atan2(p.vy, p.vx), i;
    if (p.trail) { c.save(); c.lineCap = 'round'; for (i = 1; i < p.trail.length; i++) { c.globalAlpha = i / p.trail.length * 0.55; c.strokeStyle = '#cfe0ff'; c.lineWidth = 1.4 + i / p.trail.length * 1.6; c.beginPath(); c.moveTo(p.trail[i - 1].x, p.trail[i - 1].y); c.lineTo(p.trail[i].x, p.trail[i].y); c.stroke(); } c.restore(); }
    c.save(); c.translate(p.x, p.y); c.rotate(a);
    c.strokeStyle = INK; c.lineWidth = 5; c.lineCap = 'round'; c.beginPath(); c.moveTo(-14, 0); c.lineTo(10, 0); c.stroke(); c.strokeStyle = '#7a5a34'; c.lineWidth = 2.6; c.stroke();
    P(c, [10, -4.4, 20, 0, 10, 4.4], '#e4e8f0', 1.6); P(c, [-14, 0, -19, -4, -12, -0.6], '#3a4a7a', 1); P(c, [-14, 0, -19, 4, -12, 0.6], '#3a4a7a', 1);
    c.restore();
  }
  function drawThrownAxe(c, p) {                 // spinning hand-axe
    c.save(); c.translate(p.x, p.y); c.rotate(timeNow * 18 + (p.x + p.y) * 0.05);
    c.strokeStyle = INK; c.lineWidth = 4.6; c.lineCap = 'round'; c.beginPath(); c.moveTo(-9, 0); c.lineTo(9, 0); c.stroke(); c.strokeStyle = '#8a5a2e'; c.lineWidth = 2.4; c.stroke();
    P(c, [4, -3, 9, -10, 13, -1, 9, 7, 4, 3], '#d0d6e0', 1.6);
    c.restore();
  }
  function drawArrow(c, p) {                     // p: {x,y,vx,vy,trail:[{x,y}], fire}
    var a = Math.atan2(p.vy, p.vx), i;
    if (p.trail) { c.save(); c.lineCap = 'round'; for (i = 1; i < p.trail.length; i++) { c.globalAlpha = i / p.trail.length * 0.5; c.strokeStyle = p.fire ? '#ffb040' : '#f4efe0'; c.lineWidth = 1 + i / p.trail.length * 1.6; c.beginPath(); c.moveTo(p.trail[i - 1].x, p.trail[i - 1].y); c.lineTo(p.trail[i].x, p.trail[i].y); c.stroke(); } c.restore(); }
    c.save(); c.translate(p.x, p.y); c.rotate(a);
    groundShadowArrow(c);
    c.strokeStyle = INK; c.lineWidth = 3.8; c.lineCap = 'round'; c.beginPath(); c.moveTo(-11, 0); c.lineTo(8, 0); c.stroke(); c.strokeStyle = '#c8a06a'; c.lineWidth = 1.8; c.stroke();
    P(c, [8, -3, 14, 0, 8, 3], '#d8dde0', 1.4); P(c, [-11, 0, -14, -3.4, -9, -0.4], '#c0392b', 1); P(c, [-11, 0, -14, 3.4, -9, 0.4], '#e8e4d4', 1);
    if (p.fire) { c.globalCompositeOperation = 'lighter'; c.fillStyle = '#ffb040'; c.beginPath(); c.arc(11, 0, 4 + sin(timeNow * 40) * 1, 0, TAU); c.fill(); }
    c.restore();
  }
  function groundShadowArrow(c) { }
  function drawMagic(c, p) {                     // p: {x,y,vx,vy,color,r,trail}
    var col = p.color || '#8fd0ff', r = p.r || 6, i, tt = timeNow;
    c.save(); c.globalCompositeOperation = 'lighter';
    if (p.trail) for (i = 0; i < p.trail.length; i++) { var u = i / p.trail.length; c.globalAlpha = u * 0.5; c.fillStyle = col; c.beginPath(); c.arc(p.trail[i].x, p.trail[i].y, r * (0.3 + u * 0.7), 0, TAU); c.fill(); }
    var g = c.createRadialGradient(p.x, p.y, 1, p.x, p.y, r * 3); g.addColorStop(0, '#ffffff'); g.addColorStop(0.3, col); g.addColorStop(1, 'rgba(0,0,0,0)'); c.globalAlpha = 0.9; c.fillStyle = g; c.beginPath(); c.arc(p.x, p.y, r * 3, 0, TAU); c.fill();
    c.globalAlpha = 1; c.fillStyle = '#fff'; c.beginPath(); c.arc(p.x, p.y, r * 0.55, 0, TAU); c.fill();
    for (i = 0; i < 3; i++) { var a = tt * 8 + i * 2.09; c.fillStyle = col; c.beginPath(); c.arc(p.x + cos(a) * r * 1.6, p.y + sin(a) * r * 1.6, 1.5, 0, TAU); c.fill(); }
    c.restore();
  }
  function drawCannonball(c, p) {                // p: {x,y (ground pos), h (height), r}
    var r = p.r || 6, h = p.h || 0, sh = clamp(1 - h / 140, 0.4, 1);
    c.save(); c.globalAlpha = 0.35 * sh; c.fillStyle = '#000'; c.beginPath(); c.ellipse(p.x, p.y, r * 1.2 * sh, r * 0.55 * sh, 0, 0, TAU); c.fill(); c.restore();
    c.save(); c.translate(p.x, p.y - h); E(c, 0, 0, r, r, '#3a3a44', 2.4); c.fillStyle = 'rgba(255,255,255,.6)'; c.beginPath(); c.arc(-r * 0.35, -r * 0.35, r * 0.28, 0, TAU); c.fill();
    if (p.fuse !== false) { c.fillStyle = '#ffb040'; c.beginPath(); c.arc(r * 0.7, -r * 0.8, 1.6 + sin(timeNow * 40), 0, TAU); c.fill(); } c.restore();
  }
  function drawBullet(c, p) { var a = Math.atan2(p.vy, p.vx); c.save(); c.translate(p.x, p.y); c.rotate(a); c.globalCompositeOperation = 'lighter'; var g = c.createLinearGradient(-16, 0, 3, 0); g.addColorStop(0, 'rgba(255,220,120,0)'); g.addColorStop(1, 'rgba(255,240,180,.95)'); c.fillStyle = g; c.fillRect(-16, -1.4, 19, 2.8); c.restore(); }

  /* Rain of Fire: spell = { x,y,r, t (0..1 progress), meteors:[{dx,dy,delay}] } — meteors streak in from the upper right */
  function drawRainOfFire(c, sp) {
    var r = sp.r || 90, t = sp.t, tt = timeNow;
    c.save(); c.translate(sp.x, sp.y); c.globalAlpha = 0.5 * (1 - t * 0.5); c.strokeStyle = '#ff7a2a'; c.lineWidth = 3; c.setLineDash([8, 6]); c.lineDashOffset = -tt * 40; c.beginPath(); c.ellipse(0, 0, r, r * RANGE_Y, 0, 0, TAU); c.stroke(); c.setLineDash([]); c.restore();
    (sp.meteors || []).forEach(function (m) {
      var u = clamp((t * (sp.dur || 2) - m.delay) / 0.55, 0, 1.2); if (u <= 0 || u >= 1) return;
      var x = sp.x + m.dx + (1 - u) * 160, y = sp.y + m.dy - (1 - u) * 320;
      c.save(); c.globalCompositeOperation = 'lighter'; var g = c.createLinearGradient(x, y, x + 56, y - 112); g.addColorStop(0, 'rgba(255,230,120,.95)'); g.addColorStop(1, 'rgba(255,90,20,0)'); c.strokeStyle = g; c.lineWidth = 8; c.lineCap = 'round'; c.beginPath(); c.moveTo(x, y); c.lineTo(x + 56, y - 112); c.stroke();
      c.restore(); c.save(); c.translate(x, y); E(c, 0, 0, 8, 8, '#d8541a', 2.2); c.globalCompositeOperation = 'lighter'; c.fillStyle = '#ffd24a'; c.beginPath(); c.arc(-2, -2, 4, 0, TAU); c.fill(); c.restore();
    });
  }
  function drawSpellTarget(c, x, y, r, kind, tt) {
    var col = kind === 'fire' ? '255,120,40' : '120,190,255';
    c.save(); c.translate(x, y); c.scale(1, RANGE_Y); var g = c.createRadialGradient(0, 0, r * 0.1, 0, 0, r); g.addColorStop(0, 'rgba(' + col + ',.05)'); g.addColorStop(1, 'rgba(' + col + ',.28)'); c.fillStyle = g; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(' + col + ',.95)'; c.lineWidth = 3; c.setLineDash([12, 8]); c.lineDashOffset = -tt * 30; c.stroke(); c.setLineDash([]); c.rotate(tt); c.lineWidth = 2; c.globalAlpha = 0.7; c.beginPath(); for (var i = 0; i < 6; i++) { var a = i / 6 * TAU; c.moveTo(cos(a) * r * 0.45, sin(a) * r * 0.45); c.lineTo(cos(a) * r * 0.62, sin(a) * r * 0.62); } c.stroke(); c.restore();
  }
  function drawRallyFlag(c, x, y, tt, id) {
    c.save(); c.translate(x, y); groundShadow(c, 2, 1, 9, 3, 0.3); banner(c, 0, 0, 24, '#2e5fa8', tt, id || 0, '#e8c24a', 12); E(c, 0, 0, 4, 2.2, '#6a6e76', 1.6); c.restore();
  }

  /* ==========================================================================
     PUBLIC API
     ========================================================================== */
  /* =====================================================================================================
     WORLD MAP PAINTER — hand-painted, ink-outlined medieval cartography (static cache + light animated overlay)
     ===================================================================================================== */
  function wmRng(seed) { var a = seed >>> 0; return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function wmCR(pts, per, closed) {
    var out = [], n = pts.length, cnt = closed ? n : n - 1, i, k;
    for (i = 0; i < cnt; i++) {
      var p0 = pts[closed ? (i - 1 + n) % n : Math.max(i - 1, 0)], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[closed ? (i + 2) % n : Math.min(i + 2, n - 1)];
      for (k = 0; k < per; k++) {
        var t = k / per, t2 = t * t, t3 = t2 * t;
        out.push({ x: 0.5 * (2 * p1.x + (p2.x - p0.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (3 * p1.x - p0.x - 3 * p2.x + p3.x) * t3),
                   y: 0.5 * (2 * p1.y + (p2.y - p0.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (3 * p1.y - p0.y - 3 * p2.y + p3.y) * t3) });
      }
    }
    if (!closed) out.push({ x: pts[n - 1].x, y: pts[n - 1].y });
    return out;
  }
  function wmInPoly(poly, x, y) { var ins = false, i, j; for (i = 0, j = poly.length - 1; i < poly.length; j = i++) { var a = poly[i], b = poly[j]; if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) ins = !ins; } return ins; }
  function wmPath(s, closed) { var p = new Path2D(), i; for (i = 0; i < s.length; i++) { if (i) p.lineTo(s[i].x, s[i].y); else p.moveTo(s[i].x, s[i].y); } if (closed) p.closePath(); return p; }
  function wmWalk(s, step, fn) { var acc = 0, next = step * 0.5, i; for (i = 1; i < s.length; i++) { var a = s[i - 1], b = s[i], dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy); if (!L) continue; while (next <= acc + L) { var u = (next - acc) / L; fn(a.x + dx * u, a.y + dy * u, dx / L, dy / L, i); next += step; } acc += L; } }
  function wmMinD(s, x, y) { var m = 1e9, i; for (i = 0; i < s.length; i++) { var d = Math.hypot(s[i].x - x, s[i].y - y); if (d < m) m = d; } return m; }
  function wmGlow(col) { var cv = document.createElement('canvas'); cv.width = cv.height = 64; var g = cv.getContext('2d'), rg = g.createRadialGradient(32, 32, 0, 32, 32, 32); rg.addColorStop(0, col[0]); rg.addColorStop(0.4, col[1]); rg.addColorStop(1, col[2]); g.fillStyle = rg; g.fillRect(0, 0, 64, 64); return cv; }
  function wmCloud(R, w, h, shadow) {
    var cv = document.createElement('canvas'); cv.width = w; cv.height = h; var g = cv.getContext('2d'), i;
    for (i = 0; i < 9; i++) {
      var x = w * (0.18 + R() * 0.64), y = h * (0.45 + (R() - 0.5) * 0.3), r = h * (0.25 + R() * 0.22), rg = g.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, 'rgba(255,255,255,.95)'); rg.addColorStop(0.6, 'rgba(255,255,255,.55)'); rg.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = rg; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
    }
    if (shadow) { g.globalCompositeOperation = 'source-in'; g.fillStyle = 'rgba(30,24,50,1)'; g.fillRect(0, 0, w, h); }
    return cv;
  }

  function buildWorldMap(cv, W, H, pos, opts) {
    opts = opts || {};
    var c = cv.getContext('2d'), sc = cv.width / W, R = wmRng(2024), i, j, k, M = 18, INKC = '#1b1410';
    c.setTransform(sc, 0, 0, sc, 0, 0); c.lineJoin = 'round'; c.lineCap = 'round';
    var scene = { W: W, H: H, land: null, seaClip: null, sparkles: [], shimmer: [], lava: [], craters: [], glows: [], twinkle: [], clouds: [], cloudSpr: [], shadowSpr: [], glowLava: wmGlow(['rgba(255,220,120,.95)', 'rgba(255,110,30,.5)', 'rgba(255,60,0,0)']), glowViolet: wmGlow(['rgba(240,210,255,.95)', 'rgba(170,110,255,.5)', 'rgba(120,60,255,0)']) };
    function shadow(x, y, rx, ry) { c.fillStyle = 'rgba(20,12,4,.24)'; c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, TAU); c.fill(); }
    function ol(w, a) { c.lineWidth = w || 1.5; c.strokeStyle = 'rgba(27,20,16,' + (a == null ? 0.75 : a) + ')'; }

    /* ---------- parchment margin ---------- */
    var pg = c.createLinearGradient(0, 0, W, H); pg.addColorStop(0, '#f0deac'); pg.addColorStop(0.5, '#e4cd96'); pg.addColorStop(1, '#cfae6e'); c.fillStyle = pg; c.fillRect(0, 0, W, H);
    for (i = 0; i < 160; i++) { c.globalAlpha = 0.05 + R() * 0.08; c.fillStyle = R() < 0.5 ? '#8a6a34' : '#fff6d8'; c.beginPath(); c.ellipse(R() * W, R() * H, 30 + R() * 110, 8 + R() * 40, R() * 3, 0, TAU); c.fill(); }
    c.globalAlpha = 1;

    /* ---------- sea ---------- */
    c.save(); c.beginPath(); c.roundRect ? c.roundRect(M, M, W - 2 * M, H - 2 * M, 14) : c.rect(M, M, W - 2 * M, H - 2 * M); c.clip();
    var sg = c.createLinearGradient(0, 0, 0, H); sg.addColorStop(0, '#2f98b2'); sg.addColorStop(0.5, '#23799b'); sg.addColorStop(1, '#1a5f86'); c.fillStyle = sg; c.fillRect(0, 0, W, H);
    for (i = 0; i < 70; i++) { c.globalAlpha = 0.08 + R() * 0.1; c.fillStyle = R() < 0.5 ? '#0c4668' : '#8fe0ea'; c.beginPath(); c.ellipse(R() * W, R() * H, 40 + R() * 120, 8 + R() * 26, R() * 0.4, 0, TAU); c.fill(); }
    c.globalAlpha = 1; c.strokeStyle = 'rgba(255,255,255,.2)'; c.lineWidth = 1.6;
    for (i = 0; i < 90; i++) { var wx = R() * W, wy = R() * H; c.beginPath(); c.moveTo(wx - 9, wy); c.quadraticCurveTo(wx - 4.5, wy - 4, wx, wy); c.quadraticCurveTo(wx + 4.5, wy + 4, wx + 9, wy); c.stroke(); }

    /* ---------- continent ---------- */
    var cx = W / 2, cy = (84 + H - 26) / 2, rx = W / 2 - 30, ry = (H - 84 - 26) / 2, N = 48, raw = [];
    for (i = 0; i < N; i++) {
      var th = i / N * TAU, co = Math.cos(th), si = Math.sin(th), px = (co < 0 ? -1 : 1) * Math.pow(Math.abs(co), 0.5), py = (si < 0 ? -1 : 1) * Math.pow(Math.abs(si), 0.5);
      var nz = 13 * Math.sin(3 * th + 1.3) + 9 * Math.sin(7 * th + 0.4) + 5 * Math.sin(13 * th + 2.1) + (R() - 0.5) * 9;
      raw.push({ x: cx + px * (rx + nz), y: cy + py * (ry + nz * 0.8) });
    }
    var landS = wmCR(raw, 8, true), land = wmPath(landS, true); scene.land = land;
    scene.seaClip = new Path2D(); scene.seaClip.rect(M, M, W - 2 * M, H - 2 * M); scene.seaClip.addPath(land);
    /* shallows */
    [[46, 'rgba(130,225,225,.14)'], [32, 'rgba(130,225,225,.2)'], [19, 'rgba(160,238,230,.3)'], [9, 'rgba(200,250,240,.4)']].forEach(function (s) { c.lineWidth = s[0]; c.strokeStyle = s[1]; c.stroke(land); });
    /* islets */
    var isl = [];
    for (i = 0; i < 40 && isl.length < 3; i++) {
      var ix = 70 + R() * (W - 140), iy = 60 + R() * (H - 120);
      if (wmMinD(landS, ix, iy) < 70 || isl.some(function (q) { return Math.hypot(q.x - ix, q.y - iy) < 160; })) continue;
      if (Math.hypot(ix - (W - 90), iy - (H - 90)) < 90) continue;
      isl.push({ x: ix, y: iy });
    }
    isl.forEach(function (q) {
      c.fillStyle = 'rgba(200,250,240,.35)'; c.beginPath(); c.ellipse(q.x, q.y + 4, 40, 20, 0, 0, TAU); c.fill();
      c.fillStyle = '#e4d29c'; c.beginPath(); c.ellipse(q.x, q.y + 2, 30, 13, 0, 0, TAU); c.fill(); ol(1.6); c.stroke();
      c.fillStyle = '#7dbb4a'; c.beginPath(); c.ellipse(q.x - 2, q.y - 1, 21, 9, 0, 0, TAU); c.fill(); ol(1.4); c.stroke();
      c.strokeStyle = '#5a3a1e'; c.lineWidth = 2.2; c.beginPath(); c.moveTo(q.x + 3, q.y); c.quadraticCurveTo(q.x + 6, q.y - 9, q.x + 4, q.y - 16); c.stroke();
      c.fillStyle = '#2f8a3a'; for (j = 0; j < 5; j++) { var a = -1.2 + j * 0.55; c.beginPath(); c.moveTo(q.x + 4, q.y - 16); c.quadraticCurveTo(q.x + 4 + Math.cos(a) * 9, q.y - 22 + Math.sin(a) * 5, q.x + 4 + Math.cos(a) * 15, q.y - 14 + Math.sin(a) * 8); c.quadraticCurveTo(q.x + 4 + Math.cos(a) * 8, q.y - 16, q.x + 4, q.y - 16); c.fill(); }
    });

    /* ---------- realm geometry ---------- */
    var bx = [0]; for (k = 0; k < 4; k++) bx.push((pos[k * 5 + 4].x + pos[k * 5 + 5].x) / 2); bx.push(W);
    var GR = [['#8dca50', '#5f9f38', '#b6e46c'], ['#dea040', '#b4661c', '#f2c25c'], ['#eef7fa', '#b4d3e2', '#ffffff'], ['#6b5249', '#3a2a28', '#8a6a5c'], ['#4a4068', '#241e36', '#6a5a96']];
    var lg = c.createLinearGradient(0, 0, W, 0); for (k = 0; k < 5; k++) lg.addColorStop(Math.min(1, Math.max(0, (bx[k] + bx[k + 1]) / 2 / W)), GR[k][0]);
    c.fillStyle = lg; c.fill(land);

    c.save(); c.clip(land);
    for (k = 0; k < 5; k++) {
      var lo = bx[k] - 40, wd = bx[k + 1] - bx[k] + 80;
      for (i = 0; i < 75; i++) { c.globalAlpha = 0.1 + R() * 0.12; c.fillStyle = GR[k][R() < 0.5 ? 1 : 2]; c.beginPath(); c.ellipse(lo + R() * wd, 80 + R() * (H - 100), 18 + R() * 55, 8 + R() * 28, R() * 3, 0, TAU); c.fill(); }
      for (i = 0; i < 170; i++) { var sx = lo + R() * wd, sy = 80 + R() * (H - 100), L = 8 + R() * 14; c.globalAlpha = 0.14; c.lineWidth = 1.4 + R() * 2; c.strokeStyle = GR[k][R() < 0.55 ? 1 : 2]; c.beginPath(); c.moveTo(sx, sy); c.quadraticCurveTo(sx + L * 0.5, sy - 4 + R() * 3, sx + L, sy + R() * 4 - 2); c.stroke(); }
    }
    c.globalAlpha = 1;

    /* ---------- rivers ---------- */
    var rivers = [];
    function addRiver(k0, fr, w, kind) {
      var b0 = bx[k0], bw = bx[k0 + 1] - bx[k0], pts = fr.map(function (p) { return { x: b0 + p[0] * bw, y: p[1] * H }; }), S = wmCR(pts, 24, false), r = { s: S, w: w, kind: kind };
      rivers.push(r);
      var bank = { water: ['rgba(60,48,20,.55)', 'rgba(230,240,170,.7)'], wood: ['rgba(60,48,20,.55)', 'rgba(230,220,160,.7)'], ice: ['rgba(40,70,100,.55)', 'rgba(255,255,255,.95)'], lava: ['rgba(20,8,6,.9)', 'rgba(60,30,20,.9)'] }[kind] || ['rgba(60,48,20,.5)', 'rgba(230,240,170,.6)'], P = wmPath(S, false);
      if (kind === 'lava') { c.lineWidth = w + 22; c.strokeStyle = 'rgba(255,90,20,.18)'; c.stroke(P); c.lineWidth = w + 12; c.strokeStyle = 'rgba(255,110,30,.25)'; c.stroke(P); }
      c.lineWidth = w + 7; c.strokeStyle = bank[0]; c.stroke(P); c.lineWidth = w + 3.5; c.strokeStyle = bank[1]; c.stroke(P);
      if (kind === 'lava') { c.lineWidth = w; c.strokeStyle = '#d63a10'; c.stroke(P); c.lineWidth = w * 0.7; c.strokeStyle = '#ff7a1a'; c.stroke(P); c.lineWidth = w * 0.32; c.strokeStyle = '#ffd25a'; c.stroke(P); }
      else if (kind === 'ice') { c.lineWidth = w; c.strokeStyle = '#a9e0ee'; c.stroke(P); c.lineWidth = w * 0.45; c.strokeStyle = '#e6fbff'; c.stroke(P); }
      else { c.lineWidth = w; c.strokeStyle = kind === 'wood' ? '#3f93a0' : '#3f9fd6'; c.stroke(P); c.lineWidth = w * 0.55; c.strokeStyle = kind === 'wood' ? '#6cc0c4' : '#6cc4ee'; c.stroke(P); c.lineWidth = w * 0.18; c.strokeStyle = 'rgba(255,255,255,.7)'; c.stroke(P); }
      wmWalk(S, kind === 'lava' ? 34 : 40, function (x, y) { (kind === 'lava' ? scene.lava : scene.shimmer).push({ x: x, y: y, ph: R() * 6.28, k: kind }); });
      if (kind === 'ice') wmWalk(S, 22, function (x, y, tx, ty) { c.strokeStyle = 'rgba(60,110,150,.55)'; c.lineWidth = 1; c.beginPath(); c.moveTo(x - ty * w * 0.4, y + tx * w * 0.4); c.lineTo(x + tx * 5 + ty * 2, y + ty * 5 - tx * 2); c.lineTo(x + ty * w * 0.4 + tx * 8, y - tx * w * 0.4 + ty * 8); c.stroke(); });
    }
    addRiver(0, [[0.75, -0.04], [0.42, 0.22], [0.68, 0.46], [0.3, 0.7], [0.55, 0.9], [0.45, 1.05]], 17, 'water');
    addRiver(1, [[0.3, -0.04], [0.62, 0.26], [0.35, 0.5], [0.7, 0.74], [0.5, 1.05]], 16, 'wood');
    addRiver(2, [[0.6, -0.04], [0.3, 0.3], [0.65, 0.58], [0.4, 1.05]], 17, 'ice');
    addRiver(3, [[0.25, -0.04], [0.6, 0.22], [0.35, 0.52], [0.7, 0.78], [0.5, 1.05]], 17, 'lava');
    c.restore();

    /* ---------- cobblestone trail ---------- */
    var tr = wmCR(pos.map(function (p) { return { x: p.x, y: p.y }; }), 12, false);
    function seg(a, b) { var s = tr.slice(a * 12, b * 12 + 1); return s; }
    c.save(); c.clip(land);
    c.lineWidth = 15; c.strokeStyle = 'rgba(20,12,4,.28)'; c.save(); c.translate(0, 2.5); c.stroke(wmPath(tr, false)); c.restore();
    c.lineWidth = 13; c.strokeStyle = INKC; c.stroke(wmPath(tr, false));
    c.lineWidth = 10; c.strokeStyle = '#cfb27a'; c.stroke(wmPath(tr, false));
    for (i = 0; i < pos.length - 1; i++) if (opts.unlocked && opts.unlocked(i)) { c.lineWidth = 12; c.strokeStyle = 'rgba(255,214,90,.42)'; c.stroke(wmPath(seg(i, i + 1), false)); }
    var cobCols = ['#e8d3a0', '#c9ab74', '#b99a64', '#f1e1b8', '#d8bf88'];
    wmWalk(tr, 5.8, function (x, y, tx, ty) {
      var off = (R() - 0.5) * 6.4; c.save(); c.translate(x - ty * off, y + tx * off); c.rotate(Math.atan2(ty, tx) + (R() - 0.5) * 0.6);
      c.fillStyle = cobCols[(R() * 5) | 0]; c.beginPath(); c.ellipse(0, 0, 2.4 + R() * 1.4, 1.7 + R() * 0.8, 0, 0, TAU); c.fill(); c.lineWidth = 0.7; c.strokeStyle = 'rgba(60,40,20,.6)'; c.stroke(); c.restore();
    });
    c.restore();

    /* ---------- bridges where the trail crosses a river ---------- */
    rivers.forEach(function (r) {
      var run = [], flush = function () { if (!run.length) return; var m = run[(run.length / 2) | 0], a = tr[Math.max(0, m.i - 2)], b = tr[Math.min(tr.length - 1, m.i + 2)], ang = Math.atan2(b.y - a.y, b.x - a.x), L = r.w + 26;
        c.save(); c.translate(m.x, m.y); c.rotate(ang); shadowRect(-3, 5, L * 0.5, 8);
        if (r.kind === 'lava') { c.fillStyle = '#5a4c48'; c.fillRect(-9, -L / 2, 18, L); ol(2); c.strokeRect(-9, -L / 2, 18, L); c.fillStyle = '#7a6a64'; c.fillRect(-9, -L / 2, 18, 4); c.fillRect(-9, L / 2 - 4, 18, 4); for (var q = -L / 2 + 8; q < L / 2 - 4; q += 6) { c.strokeStyle = 'rgba(0,0,0,.35)'; c.lineWidth = 1; c.beginPath(); c.moveTo(-9, q); c.lineTo(9, q); c.stroke(); } }
        else { var col = r.kind === 'ice' ? ['#cfeaf4', '#8ab8cc'] : ['#a97a42', '#6e4a24']; c.fillStyle = col[0]; c.fillRect(-9, -L / 2, 18, L); ol(2); c.strokeRect(-9, -L / 2, 18, L); for (var q2 = -L / 2 + 4; q2 < L / 2; q2 += 5) { c.strokeStyle = 'rgba(40,24,8,.5)'; c.lineWidth = 1; c.beginPath(); c.moveTo(-9, q2); c.lineTo(9, q2); c.stroke(); } c.fillStyle = col[1]; c.fillRect(-9, -L / 2, 3, L); c.fillRect(6, -L / 2, 3, L); ol(1.4); c.strokeRect(-9, -L / 2, 3, L); c.strokeRect(6, -L / 2, 3, L); }
        c.restore(); run = []; };
      function shadowRect(x, y, rx2, ry2) { c.fillStyle = 'rgba(20,12,4,.22)'; c.beginPath(); c.ellipse(x, y, ry2 + 8, rx2, 0, 0, TAU); c.fill(); }
      for (i = 0; i < tr.length; i++) { if (wmMinD(r.s, tr[i].x, tr[i].y) < r.w * 0.5 + 6 && wmInPoly(landS, tr[i].x, tr[i].y)) run.push({ x: tr[i].x, y: tr[i].y, i: i }); else flush(); }
      flush();
    });

    /* ---------- scenery ---------- */
    var placed = [], items = [], ground = [], bossK = [4, 9, 14, 19, 24], trs = tr.filter(function (q, n) { return n % 2 === 0; });
    function ok(x, y, r, k0, trailR) {
      if (!wmInPoly(landS, x, y) || !wmInPoly(landS, x - 16, y) || !wmInPoly(landS, x + 16, y) || !wmInPoly(landS, x, y - 16) || !wmInPoly(landS, x, y + 10)) return false;
      if (x < bx[k0] + 8 || x > bx[k0 + 1] - 8 || y < 96 || y > H - 40) return false;
      for (var n = 0; n < pos.length; n++) if (Math.hypot(pos[n].x - x, pos[n].y - y) < r + 50) return false;
      for (n = 0; n < trs.length; n++) if (Math.hypot(trs[n].x - x, trs[n].y - y) < r + (trailR || 16)) return false;
      for (n = 0; n < rivers.length; n++) if (wmMinD(rivers[n].s, x, y) < r + rivers[n].w * 0.5 + 8) return false;
      for (n = 0; n < placed.length; n++) if (Math.hypot(placed[n].x - x, placed[n].y - y) < (r + placed[n].r) * 0.78) return false;
      return true;
    }
    function spawn(k0, n, r, make, list, tries) {
      var cnt = 0, t, b0 = bx[k0], bw = bx[k0 + 1] - bx[k0];
      for (t = 0; t < (tries || n * 25) && cnt < n; t++) { var x = b0 + 8 + R() * (bw - 16), y = 96 + R() * (H - 140); if (!ok(x, y, r, k0)) continue; placed.push({ x: x, y: y, r: r }); (list || items).push({ y: y, f: make(x, y) }); cnt++; }
    }
    /* palettes */
    var OAK = [['#58a83a', '#3a7a28', '#8ed05a'], ['#4a9a38', '#2f6e2a', '#7cc450']], AUT = [['#e0701c', '#a8461a', '#f6a63a'], ['#f0a02c', '#b87418', '#ffd060'], ['#c8481c', '#8c2a14', '#ee7a3a'], ['#e8c040', '#b08c20', '#fff08a'], ['#a8541c', '#74340f', '#d27c3c']];
    function canopy(x, y, r, t) { c.fillStyle = t[1]; c.beginPath(); c.arc(x + r * 0.16, y + r * 0.2, r, 0, TAU); c.fill(); ol(1.4); c.stroke(); c.fillStyle = t[0]; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); ol(1.3, 0.6); c.stroke(); c.fillStyle = t[2]; c.beginPath(); c.arc(x - r * 0.3, y - r * 0.32, r * 0.46, 0, TAU); c.fill(); }
    function oak(x, y, s, t) { return function () { shadow(x, y + 1, 10 * s, 3.6 * s); c.fillStyle = '#6a4426'; c.fillRect(x - 1.8 * s, y - 8 * s, 3.6 * s, 9 * s); ol(1.2); c.strokeRect(x - 1.8 * s, y - 8 * s, 3.6 * s, 9 * s); canopy(x - 6.5 * s, y - 9 * s, 6.2 * s, t); canopy(x + 6.5 * s, y - 10 * s, 5.8 * s, t); canopy(x, y - 14 * s, 8.6 * s, t); }; }
    function pine(x, y, s, snow) { return function () { shadow(x, y + 1, 9 * s, 3 * s); c.fillStyle = '#5a3a1e'; c.fillRect(x - 1.5 * s, y - 5 * s, 3 * s, 6 * s); for (var q = 0; q < 3; q++) { var w = (14 - q * 3.4) * s, by = y - (4 + q * 8) * s, ty = by - 12 * s; c.fillStyle = snow ? '#2c5f4c' : '#2f7a3a'; c.beginPath(); c.moveTo(x - w, by); c.lineTo(x, ty); c.lineTo(x + w, by); c.closePath(); c.fill(); ol(1.3); c.stroke(); c.fillStyle = snow ? '#3c7a62' : '#4a9a4a'; c.beginPath(); c.moveTo(x - w, by); c.lineTo(x, ty); c.lineTo(x - w * 0.1, by); c.closePath(); c.fill(); if (snow) { c.fillStyle = '#f6fcff'; c.beginPath(); c.moveTo(x - w * 0.62, by - 5 * s); c.lineTo(x, ty); c.lineTo(x + w * 0.62, by - 5 * s); c.lineTo(x + w * 0.3, by - 3.5 * s); c.lineTo(x, by - 6 * s); c.lineTo(x - w * 0.3, by - 3.5 * s); c.closePath(); c.fill(); } } }; }
    function hill(x, y, s) { return function () { shadow(x + 3, y + 1, 32 * s, 6 * s); var g = c.createLinearGradient(0, y - 24 * s, 0, y); g.addColorStop(0, '#b4e46c'); g.addColorStop(1, '#6fb23e'); c.fillStyle = g; c.beginPath(); c.moveTo(x - 32 * s, y); c.bezierCurveTo(x - 24 * s, y - 30 * s, x + 24 * s, y - 30 * s, x + 32 * s, y); c.closePath(); c.fill(); ol(1.6); c.stroke(); c.strokeStyle = 'rgba(255,255,220,.55)'; c.lineWidth = 2; c.beginPath(); c.moveTo(x - 20 * s, y - 14 * s); c.quadraticCurveTo(x - 10 * s, y - 24 * s, x + 2 * s, y - 22 * s); c.stroke(); c.strokeStyle = 'rgba(40,90,20,.45)'; c.lineWidth = 1.4; c.beginPath(); c.moveTo(x - 24 * s, y - 3 * s); c.lineTo(x - 18 * s, y - 6 * s); c.moveTo(x + 18 * s, y - 5 * s); c.lineTo(x + 24 * s, y - 2 * s); c.stroke(); }; }
    function farm(x, y, s, ang) { var cols = ['#d8dc6a', '#8cc04a', '#e8cc5a', '#a8d052']; return function () { c.save(); c.translate(x, y); c.rotate(ang); shadow(2, 4, 30, 9); for (var q = 0; q < 4; q++) { c.fillStyle = cols[q]; c.fillRect(-26 + q * 13, -14, 13, 26); ol(1.1, 0.6); c.strokeRect(-26 + q * 13, -14, 13, 26); c.strokeStyle = 'rgba(60,80,20,.3)'; c.lineWidth = 0.9; for (var z = -12; z < 12; z += 3.4) { c.beginPath(); c.moveTo(-25 + q * 13, z); c.lineTo(-14 + q * 13, z); c.stroke(); } } c.fillStyle = '#c4a068'; c.fillRect(-12, -22, 12, 9); ol(1.2); c.strokeRect(-12, -22, 12, 9); c.fillStyle = '#b8452a'; c.beginPath(); c.moveTo(-14, -22); c.lineTo(-6, -29); c.lineTo(2, -22); c.closePath(); c.fill(); c.stroke(); c.restore(); }; }
    function windmill(x, y) { return function () { shadow(x, y + 1, 12, 4); c.fillStyle = '#e8dcc0'; c.beginPath(); c.moveTo(x - 8, y); c.lineTo(x - 5, y - 24); c.lineTo(x + 5, y - 24); c.lineTo(x + 8, y); c.closePath(); c.fill(); ol(1.5); c.stroke(); c.fillStyle = '#a8442a'; c.beginPath(); c.moveTo(x - 7, y - 24); c.lineTo(x, y - 32); c.lineTo(x + 7, y - 24); c.closePath(); c.fill(); c.stroke(); c.strokeStyle = '#6a4426'; c.lineWidth = 2.2; for (var q = 0; q < 4; q++) { var a = q * Math.PI / 2 + 0.5; c.beginPath(); c.moveTo(x, y - 24); c.lineTo(x + Math.cos(a) * 16, y - 24 + Math.sin(a) * 16); c.stroke(); c.fillStyle = 'rgba(255,248,225,.9)'; c.save(); c.translate(x, y - 24); c.rotate(a); c.fillRect(5, -3, 10, 5); c.restore(); } }; }
    function cabin(x, y, s) { return function () { shadow(x, y + 1, 12 * s, 3.4 * s); c.fillStyle = '#b07c44'; c.fillRect(x - 9 * s, y - 11 * s, 18 * s, 12 * s); ol(1.4); c.strokeRect(x - 9 * s, y - 11 * s, 18 * s, 12 * s); c.fillStyle = '#8a3a22'; c.beginPath(); c.moveTo(x - 12 * s, y - 10 * s); c.lineTo(x, y - 21 * s); c.lineTo(x + 12 * s, y - 10 * s); c.closePath(); c.fill(); c.stroke(); c.fillStyle = '#3a2412'; c.fillRect(x - 2 * s, y - 6 * s, 4 * s, 7 * s); c.fillStyle = '#ffd060'; c.fillRect(x + 4 * s, y - 8 * s, 3 * s, 3 * s); }; }
    function peak(x, y, s, shadeCol) { return function () { shadow(x + 4, y + 1, 26 * s, 6 * s); var w = 26 * s, h = 46 * s; c.fillStyle = '#a8c0d4'; c.beginPath(); c.moveTo(x - w, y); c.lineTo(x - 4 * s, y - h); c.lineTo(x + w, y); c.closePath(); c.fill(); c.fillStyle = shadeCol || '#7c98b4'; c.beginPath(); c.moveTo(x - 4 * s, y - h); c.lineTo(x + w, y); c.lineTo(x + 2 * s, y); c.lineTo(x - 2 * s, y - h * 0.4); c.closePath(); c.fill(); ol(1.7); c.beginPath(); c.moveTo(x - w, y); c.lineTo(x - 4 * s, y - h); c.lineTo(x + w, y); c.closePath(); c.stroke(); c.fillStyle = '#fbfeff'; c.beginPath(); c.moveTo(x - 4 * s, y - h); c.lineTo(x - 12 * s, y - h * 0.62); c.lineTo(x - 7 * s, y - h * 0.68); c.lineTo(x - 3 * s, y - h * 0.5); c.lineTo(x + 1 * s, y - h * 0.66); c.lineTo(x + 6 * s, y - h * 0.58); c.lineTo(x + 10 * s, y - h * 0.5); c.closePath(); c.fill(); ol(1.2, 0.5); c.stroke(); }; }
    function drift(x, y, s) { return function () { c.fillStyle = 'rgba(255,255,255,.9)'; c.beginPath(); c.ellipse(x, y, 20 * s, 6 * s, 0, 0, TAU); c.fill(); c.fillStyle = 'rgba(150,190,215,.5)'; c.beginPath(); c.ellipse(x + 2, y + 3 * s, 17 * s, 3 * s, 0, 0, TAU); c.fill(); }; }
    function crater(x, y, s) { scene.craters.push({ x: x, y: y - 26 * s, s: s }); scene.glows.push({ x: x, y: y - 24 * s, r: 34 * s, k: 'lava' }); return function () { shadow(x + 3, y + 1, 30 * s, 6 * s); c.fillStyle = '#4a342e'; c.beginPath(); c.moveTo(x - 30 * s, y); c.lineTo(x - 11 * s, y - 26 * s); c.lineTo(x + 11 * s, y - 26 * s); c.lineTo(x + 30 * s, y); c.closePath(); c.fill(); c.fillStyle = '#6a4c42'; c.beginPath(); c.moveTo(x - 30 * s, y); c.lineTo(x - 11 * s, y - 26 * s); c.lineTo(x - 2 * s, y - 26 * s); c.lineTo(x - 8 * s, y); c.closePath(); c.fill(); ol(1.8); c.beginPath(); c.moveTo(x - 30 * s, y); c.lineTo(x - 11 * s, y - 26 * s); c.lineTo(x + 11 * s, y - 26 * s); c.lineTo(x + 30 * s, y); c.stroke(); c.fillStyle = '#ff7a1a'; c.beginPath(); c.ellipse(x, y - 26 * s, 11 * s, 4 * s, 0, 0, TAU); c.fill(); ol(1.4); c.stroke(); c.fillStyle = '#ffd25a'; c.beginPath(); c.ellipse(x, y - 26.5 * s, 6 * s, 2 * s, 0, 0, TAU); c.fill(); c.strokeStyle = '#ff6a1a'; c.lineWidth = 2.4 * s; c.beginPath(); c.moveTo(x + 4 * s, y - 24 * s); c.quadraticCurveTo(x + 8 * s, y - 14 * s, x + 6 * s, y - 4 * s); c.stroke(); }; }
    function crack(x, y, len) { return function () { var px = x, py = y, pts = [{ x: px, y: py }]; for (var q = 0; q < 6; q++) { px += (R() - 0.3) * len / 3; py += (R() - 0.5) * len / 3; pts.push({ x: px, y: py }); } [[5, '#160a08'], [2.6, '#ff6a1a'], [1, '#ffd25a']].forEach(function (p) { c.lineWidth = p[0]; c.strokeStyle = p[1]; c.beginPath(); pts.forEach(function (q2, n) { if (n) c.lineTo(q2.x, q2.y); else c.moveTo(q2.x, q2.y); }); c.stroke(); }); }; }
    function spire(x, y, s, glow) { return function () { shadow(x + 3, y + 1, 16 * s, 4 * s); var hs = [[-12, 0, -9, -16, -5, -30, -1, -10, 3, -34, 8, -12, 12, 0], [-8, 0, -4, -20, 0, -42, 5, -18, 9, 0]][(x | 0) % 2]; c.fillStyle = glow ? '#2c2444' : '#3c2c28'; c.beginPath(); c.moveTo(x + hs[0] * s, y + hs[1] * s); for (var q = 2; q < hs.length; q += 2) c.lineTo(x + hs[q] * s, y + hs[q + 1] * s); c.closePath(); c.fill(); ol(1.7); c.stroke(); c.fillStyle = glow ? '#5a4a8a' : '#6a4a3c'; c.beginPath(); c.moveTo(x + hs[0] * s, y + hs[1] * s); c.lineTo(x + hs[2] * s, y + hs[3] * s); c.lineTo(x + hs[4] * s, y + hs[5] * s); c.lineTo(x + (hs[4] + 3) * s, y + (hs[5] + 14) * s); c.lineTo(x + (hs[0] + 6) * s, y + hs[1] * s); c.closePath(); c.fill(); if (glow) { c.strokeStyle = '#b894ff'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(x + hs[2] * s, y + hs[3] * s); c.lineTo(x + hs[4] * s, y + hs[5] * s); c.stroke(); } }; }
    function crystal(x, y, s) { scene.glows.push({ x: x, y: y - 8 * s, r: 16 * s, k: 'violet' }); return function () { shadow(x, y + 1, 8 * s, 2.6 * s); [[-5, 0.6], [0, 1], [5, 0.7]].forEach(function (p) { var h = 16 * s * p[1], w = 4.4 * s; c.fillStyle = '#9a6cff'; c.beginPath(); c.moveTo(x + p[0] * s - w, y); c.lineTo(x + p[0] * s, y - h); c.lineTo(x + p[0] * s + w, y); c.closePath(); c.fill(); ol(1.3); c.stroke(); c.fillStyle = '#d6bcff'; c.beginPath(); c.moveTo(x + p[0] * s - w, y); c.lineTo(x + p[0] * s, y - h); c.lineTo(x + p[0] * s - 1, y); c.closePath(); c.fill(); }); }; }

    /* ---------- boss strongholds ---------- */
    function castle(x, y, kind) {
      c.save(); c.translate(x, y); shadow(2, 2, 34, 7);
      if (kind === 'stone' || kind === 'ice') {
        var ic = kind === 'ice', body = ic ? '#d6ebf5' : '#bdb5a2', side = ic ? '#9cc4dc' : '#8e8672', roof = ic ? '#5aa6d8' : '#b8382a';
        var tw = function (tx, h) { c.fillStyle = body; c.fillRect(tx - 7, -h, 14, h); ol(1.7); c.strokeRect(tx - 7, -h, 14, h); c.fillStyle = side; c.fillRect(tx + 1, -h, 6, h); c.fillStyle = roof; c.beginPath(); c.moveTo(tx - 10, -h); c.lineTo(tx, -h - 16); c.lineTo(tx + 10, -h); c.closePath(); c.fill(); ol(1.7); c.stroke(); if (ic) { c.fillStyle = '#fff'; c.beginPath(); c.moveTo(tx - 6, -h - 4); c.lineTo(tx, -h - 16); c.lineTo(tx + 6, -h - 4); c.lineTo(tx + 2, -h - 7); c.lineTo(tx - 2, -h - 5); c.closePath(); c.fill(); } c.fillStyle = '#2a1c10'; c.fillRect(tx - 1.5, -h + 7, 3, 7); };
        c.fillStyle = body; c.fillRect(-20, -20, 40, 20); ol(1.8); c.strokeRect(-20, -20, 40, 20); c.fillStyle = side; c.fillRect(8, -20, 12, 20);
        for (var q = -18; q < 18; q += 8) { c.fillStyle = body; c.fillRect(q, -25, 5, 5); ol(1.2); c.strokeRect(q, -25, 5, 5); }
        c.fillStyle = '#2a1c10'; c.beginPath(); c.moveTo(-5, 0); c.lineTo(-5, -9); c.arc(0, -9, 5, Math.PI, 0); c.lineTo(5, 0); c.closePath(); c.fill();
        tw(-22, 34); tw(22, 34); tw(0, 44);
        c.strokeStyle = '#3a2412'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(0, -60); c.lineTo(0, -72); c.stroke(); c.fillStyle = ic ? '#4aa6e8' : '#d8302a'; c.beginPath(); c.moveTo(0, -72); c.lineTo(11, -68); c.lineTo(0, -64); c.closePath(); c.fill(); ol(1.1); c.stroke();
      } else if (kind === 'tower') {
        c.strokeStyle = INKC; c.lineWidth = 6; c.beginPath(); c.moveTo(-13, 0); c.lineTo(-9, -24); c.moveTo(13, 0); c.lineTo(9, -24); c.stroke(); c.strokeStyle = '#8a5a2c'; c.lineWidth = 3.4; c.stroke();
        c.strokeStyle = '#6e4a24'; c.lineWidth = 2; c.beginPath(); c.moveTo(-11, -8); c.lineTo(11, -14); c.moveTo(11, -8); c.lineTo(-11, -14); c.stroke();
        c.fillStyle = '#a8743c'; c.fillRect(-15, -30, 30, 7); ol(1.6); c.strokeRect(-15, -30, 30, 7); c.fillStyle = '#c08a4c'; c.fillRect(-11, -45, 22, 15); ol(1.6); c.strokeRect(-11, -45, 22, 15);
        c.fillStyle = '#2a1c10'; c.fillRect(-3, -41, 6, 7); c.fillStyle = '#d0701c'; c.beginPath(); c.moveTo(-17, -45); c.lineTo(0, -62); c.lineTo(17, -45); c.closePath(); c.fill(); ol(1.8); c.stroke(); c.fillStyle = '#f0a02c'; c.beginPath(); c.moveTo(-17, -45); c.lineTo(0, -62); c.lineTo(-3, -45); c.closePath(); c.fill();
        c.strokeStyle = '#3a2412'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(0, -62); c.lineTo(0, -72); c.stroke(); c.fillStyle = '#c8301a'; c.beginPath(); c.moveTo(0, -72); c.lineTo(10, -68); c.lineTo(0, -64); c.closePath(); c.fill();
      } else if (kind === 'ziggurat') {
        scene.glows.push({ x: x, y: y - 56, r: 30, k: 'lava' });
        [[-30, 30, 0, -16, '#6e5040'], [-22, 22, -16, -30, '#8a6a50'], [-13, 13, -30, -42, '#a4806a']].forEach(function (t, n) { var w0 = t[1], w1 = t[1] - 5; c.fillStyle = t[4]; c.beginPath(); c.moveTo(-w0, t[2]); c.lineTo(-w1, t[3]); c.lineTo(w1, t[3]); c.lineTo(w0, t[2]); c.closePath(); c.fill(); ol(1.8); c.stroke(); c.fillStyle = 'rgba(0,0,0,.25)'; c.beginPath(); c.moveTo(w0 * 0.2, t[2]); c.lineTo(w1 * 0.2, t[3]); c.lineTo(w1, t[3]); c.lineTo(w0, t[2]); c.closePath(); c.fill(); });
        c.fillStyle = '#ffb030'; c.beginPath(); c.moveTo(-5, 0); c.lineTo(-5, -8); c.lineTo(5, -8); c.lineTo(5, 0); c.closePath(); c.fill(); ol(1.4); c.stroke();
        c.fillStyle = '#2a1c10'; c.fillRect(-8, -48, 16, 5); c.fillStyle = '#ff7a1a'; c.beginPath(); c.moveTo(-5, -48); c.quadraticCurveTo(-6, -58, 0, -64); c.quadraticCurveTo(6, -58, 5, -48); c.closePath(); c.fill(); ol(1.3); c.stroke(); c.fillStyle = '#ffd25a'; c.beginPath(); c.ellipse(0, -52, 2.5, 4.5, 0, 0, TAU); c.fill();
        c.fillStyle = '#a4806a'; c.fillRect(-36, -14, 5, 14); c.fillRect(31, -14, 5, 14); ol(1.3); c.strokeRect(-36, -14, 5, 14); c.strokeRect(31, -14, 5, 14);
      }
      c.restore();
    }
    function citadel(x, y) {
      scene.glows.push({ x: x, y: y - 50, r: 70, k: 'violet' }); scene.citadel = { x: x, y: y };
      c.save(); c.translate(x, y); shadow(2, 3, 62, 9);
      function spike(tx, h, w) { c.fillStyle = '#17112a'; c.beginPath(); c.moveTo(tx - w, 0); c.lineTo(tx - w, -h); c.lineTo(tx - w - 3, -h - 4); c.lineTo(tx, -h - 30); c.lineTo(tx + w + 3, -h - 4); c.lineTo(tx + w, -h); c.lineTo(tx + w, 0); c.closePath(); c.fill(); c.lineWidth = 2; c.strokeStyle = INKC; c.stroke(); c.fillStyle = '#3a2c62'; c.beginPath(); c.moveTo(tx - w, 0); c.lineTo(tx - w, -h); c.lineTo(tx - w - 3, -h - 4); c.lineTo(tx, -h - 30); c.lineTo(tx - 1, -h); c.lineTo(tx - 2, 0); c.closePath(); c.fill(); c.strokeStyle = '#a07cff'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(tx - w - 3, -h - 4); c.lineTo(tx, -h - 30); c.stroke(); c.fillStyle = '#17112a'; [-1, 1].forEach(function (d) { c.beginPath(); c.moveTo(tx + d * (w + 2), -h * 0.6); c.lineTo(tx + d * (w + 9), -h * 0.6 - 9); c.lineTo(tx + d * (w + 2), -h * 0.6 - 5); c.closePath(); c.fill(); c.strokeStyle = INKC; c.lineWidth = 1.3; c.stroke(); }); c.fillStyle = '#c08cff'; c.fillRect(tx - 1.5, -h * 0.75, 3, 7); }
      c.fillStyle = '#231a3c'; c.fillRect(-48, -26, 96, 26); c.lineWidth = 2.2; c.strokeStyle = INKC; c.strokeRect(-48, -26, 96, 26); c.fillStyle = '#392c60'; c.fillRect(-48, -26, 30, 26);
      for (var q = -46; q < 46; q += 10) { c.fillStyle = '#231a3c'; c.fillRect(q, -32, 6, 6); c.lineWidth = 1.4; c.strokeRect(q, -32, 6, 6); }
      spike(-44, 52, 8); spike(44, 52, 8); spike(-20, 72, 9); spike(20, 72, 9); spike(0, 88, 12);
      c.fillStyle = '#c08cff'; c.beginPath(); c.moveTo(-7, 0); c.lineTo(-7, -13); c.arc(0, -13, 7, Math.PI, 0); c.lineTo(7, 0); c.closePath(); c.fill(); c.lineWidth = 1.6; c.strokeStyle = INKC; c.stroke();
      c.restore();
    }

    /* castles first (reserve their ground) */
    bossK.forEach(function (n, k0) { var p = pos[n]; placed.push({ x: p.x, y: p.y - 40, r: 44 }); });
    /* ground cracks / drifts (drawn under sorted scenery) */
    spawn(3, 11, 20, function (x, y) { return crack(x, y, 70); }, ground, 400);
    spawn(2, 7, 20, function (x, y) { return drift(x, y, 0.8 + R() * 0.8); }, ground, 250);
    /* realm 1 — lush green hills, farms, a windmill */
    spawn(0, 3, 34, function (x, y) { return farm(x, y, 1, (R() - 0.5) * 0.5); });
    spawn(0, 1, 18, function (x, y) { return windmill(x, y); });
    spawn(0, 6, 32, function (x, y) { return hill(x, y, 0.8 + R() * 0.45); });
    spawn(0, 24, 12, function (x, y) { return oak(x, y, 0.75 + R() * 0.4, OAK[(R() * 2) | 0]); });
    /* realm 2 — golden-orange autumn forest */
    spawn(1, 4, 14, function (x, y) { return cabin(x, y, 0.9); });
    spawn(1, 46, 12, function (x, y) { return oak(x, y, 0.8 + R() * 0.45, AUT[(R() * AUT.length) | 0]); }, null, 1500);
    /* realm 3 — snowy peaks and pines */
    spawn(2, 9, 30, function (x, y) { return peak(x, y, 0.8 + R() * 0.55, R() < 0.5 ? '#7c98b4' : '#8aa8c8'); });
    spawn(2, 22, 11, function (x, y) { return pine(x, y, 0.75 + R() * 0.4, true); });
    /* realm 4 — craters, spires, ash */
    spawn(3, 4, 32, function (x, y) { return crater(x, y, 0.85 + R() * 0.4); });
    spawn(3, 8, 14, function (x, y) { return spire(x, y, 0.7 + R() * 0.5, false); });
    /* realm 5 — obsidian cliffs, crystals */
    spawn(4, 12, 18, function (x, y) { return spire(x, y, 0.9 + R() * 0.8, true); });
    spawn(4, 9, 12, function (x, y) { return crystal(x, y, 0.8 + R() * 0.5); });
    ground.sort(function (a, b) { return a.y - b.y; }).forEach(function (g) { g.f(); });
    items.sort(function (a, b) { return a.y - b.y; }).forEach(function (g) { g.f(); });
    c.restore();   // end sea clip (rounded)

    /* strongholds on top of scenery */
    bossK.forEach(function (n, k0) { var p = pos[n], kinds = ['stone', 'tower', 'ice', 'ziggurat']; if (k0 < 4) castle(p.x, p.y - 30, kinds[k0]); else citadel(Math.min(p.x, W - 100), p.y - 32); });

    /* ---------- coast outline + foam (static) ---------- */
    c.save(); c.clip(scene.seaClip, 'evenodd'); c.lineWidth = 6; c.strokeStyle = 'rgba(255,255,255,.75)'; c.stroke(land); c.lineWidth = 12; c.strokeStyle = 'rgba(255,255,255,.2)'; c.stroke(land);
    c.setLineDash([3, 7]); c.lineWidth = 11; c.strokeStyle = 'rgba(255,255,255,.35)'; c.stroke(land); c.setLineDash([]); c.restore();
    c.lineWidth = 2.4; c.strokeStyle = 'rgba(27,20,16,.7)'; c.stroke(land);
    c.save(); c.clip(land); c.lineWidth = 14; c.strokeStyle = 'rgba(40,24,6,.18)'; c.stroke(land); c.lineWidth = 6; c.strokeStyle = 'rgba(255,240,190,.3)'; c.stroke(land); c.restore();

    /* realm ribbons */
    (opts.worlds || []).forEach(function (w, k) {
      var a = pos[k * 5], z = pos[k * 5 + 4], rcx = (a.x + z.x) / 2, top = Math.min(a.y, z.y, pos[k * 5 + 2].y) - 80, y = Math.min(H - 90, Math.max(100, top));
      c.save(); c.translate(rcx, y); c.font = "900 17px 'Cinzel','Palatino Linotype',Georgia,serif"; var tw = c.measureText(w.name.toUpperCase()).width + 44;
      c.beginPath(); c.moveTo(-tw / 2, -14); c.lineTo(tw / 2, -14); c.lineTo(tw / 2 - 12, 0); c.lineTo(tw / 2, 14); c.lineTo(-tw / 2, 14); c.lineTo(-tw / 2 + 12, 0); c.closePath(); c.fillStyle = '#7a1f1a'; c.fill(); c.lineWidth = 3; c.strokeStyle = INKC; c.stroke();
      c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineWidth = 3; c.strokeStyle = INKC; c.strokeText(w.name.toUpperCase(), 0, 1); c.fillStyle = '#ffe58a'; c.fillText(w.name.toUpperCase(), 0, 1); c.restore();
    });

    /* sea sparkles (animated later) */
    for (i = 0; i < 400 && scene.sparkles.length < 55; i++) { var sx2 = M + 20 + R() * (W - 2 * M - 40), sy2 = M + 20 + R() * (H - 2 * M - 40); if (!wmInPoly(landS, sx2, sy2)) scene.sparkles.push({ x: sx2, y: sy2, ph: R() * 6.28, sp: 0.8 + R() }); }
    for (i = 0; i < 16; i++) { var tx2 = bx[2] + 10 + R() * (bx[3] - bx[2] - 20), ty2 = 100 + R() * (H - 140); if (wmInPoly(landS, tx2, ty2)) scene.twinkle.push({ x: tx2, y: ty2, ph: R() * 6.28 }); }

    /* clouds */
    var cr2 = wmRng(77); for (i = 0; i < 3; i++) { scene.cloudSpr.push(wmCloud(cr2, 220, 100, false)); }
    scene.shadowSpr = scene.cloudSpr.map(function (s) { var cv2 = document.createElement('canvas'); cv2.width = s.width; cv2.height = s.height; var g2 = cv2.getContext('2d'); g2.drawImage(s, 0, 0); g2.globalCompositeOperation = 'source-in'; g2.fillStyle = 'rgb(40,34,70)'; g2.fillRect(0, 0, cv2.width, cv2.height); return cv2; });
    for (i = 0; i < 7; i++) scene.clouds.push({ x: R() * (W + 300) - 150, y: 70 + R() * (H - 140), sp: 7 + R() * 9, spr: i % 3, sc: 0.8 + R() * 0.9, a: 0.5 + R() * 0.25 });

    /* ---------- frame, vignette, compass ---------- */
    var vg = c.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, W * 0.72); vg.addColorStop(0, 'rgba(60,30,6,0)'); vg.addColorStop(1, 'rgba(60,30,6,.38)'); c.fillStyle = vg; c.fillRect(M, M, W - 2 * M, H - 2 * M);
    c.lineWidth = 3; c.strokeStyle = INKC; c.strokeRect(M, M, W - 2 * M, H - 2 * M); c.lineWidth = 12; c.strokeStyle = '#4a2c14'; c.strokeRect(6, 6, W - 12, H - 12); c.lineWidth = 2; c.strokeStyle = INKC; c.strokeRect(0.5, 0.5, W - 1, H - 1); c.strokeRect(12, 12, W - 24, H - 24);
    c.fillStyle = '#e8b84a'; [[M, M], [W - M, M], [M, H - M], [W - M, H - M]].forEach(function (p) { c.beginPath(); c.arc(p[0], p[1], 6, 0, TAU); c.fill(); c.lineWidth = 2; c.strokeStyle = INKC; c.stroke(); });
    /* compass rose */
    c.save(); c.translate(W - 82, H - 84); c.fillStyle = 'rgba(244,228,180,.86)'; c.beginPath(); c.arc(0, 0, 50, 0, TAU); c.fill(); c.lineWidth = 2.6; c.strokeStyle = INKC; c.stroke(); c.lineWidth = 1.2; c.beginPath(); c.arc(0, 0, 44, 0, TAU); c.stroke();
    for (i = 0; i < 32; i++) { var ta = i / 32 * TAU, r0 = i % 4 === 0 ? 40 : 43; c.beginPath(); c.moveTo(Math.cos(ta) * r0, Math.sin(ta) * r0); c.lineTo(Math.cos(ta) * 46, Math.sin(ta) * 46); c.lineWidth = 1; c.stroke(); }
    c.lineWidth = 2; for (j = 0; j < 2; j++) { var len = j ? 22 : 38, wd = j ? 6 : 9; for (i = 0; i < 4; i++) { c.save(); c.rotate(i * Math.PI / 2 + (j ? Math.PI / 4 : 0)); c.fillStyle = (j === 0 && i === 0) ? '#b8261c' : (j ? '#c8a050' : '#7a1f1a'); c.beginPath(); c.moveTo(0, 0); c.lineTo(wd, -wd); c.lineTo(0, -len); c.lineTo(-wd, -wd); c.closePath(); c.fill(); c.strokeStyle = INKC; c.stroke(); c.restore(); } }
    c.fillStyle = '#e8b84a'; c.beginPath(); c.arc(0, 0, 4.5, 0, TAU); c.fill(); c.lineWidth = 1.6; c.strokeStyle = INKC; c.stroke();
    c.font = "900 13px 'Cinzel',Georgia,serif"; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = INKC; c.fillText('N', 0, -57); c.restore();
    return scene;
  }

  function drawWorldMapFx(c, scene, t) {
    if (!scene) return;
    var i, W = scene.W, H = scene.H;
    c.save();
    /* surf */
    c.save(); c.clip(scene.seaClip, 'evenodd'); c.lineCap = 'round';
    c.setLineDash([14, 24]); c.lineDashOffset = -t * 6; c.lineWidth = 4; c.strokeStyle = 'rgba(255,255,255,' + (0.3 + 0.2 * Math.sin(t * 1.3)).toFixed(3) + ')'; c.stroke(scene.land);
    c.setLineDash([26, 34]); c.lineDashOffset = t * 4; c.lineWidth = 9; c.strokeStyle = 'rgba(255,255,255,' + (0.1 + 0.08 * Math.sin(t * 1.1 + 2)).toFixed(3) + ')'; c.stroke(scene.land);
    c.setLineDash([]); c.restore();
    /* sea + river glitter */
    c.fillStyle = '#ffffff';
    for (i = 0; i < scene.sparkles.length; i++) { var s = scene.sparkles[i], a = Math.max(0, Math.sin(t * s.sp * 1.6 + s.ph)); if (a < 0.05) continue; c.globalAlpha = a * 0.45; c.beginPath(); c.ellipse(s.x, s.y, 5, 1.3, 0, 0, TAU); c.fill(); }
    for (i = 0; i < scene.shimmer.length; i++) { var q = scene.shimmer[i], a2 = Math.max(0, Math.sin(t * 2 + q.ph)); if (a2 < 0.1) continue; c.globalAlpha = a2 * (q.k === 'ice' ? 0.7 : 0.55); c.beginPath(); c.ellipse(q.x + Math.sin(t + q.ph) * 3, q.y, 4, 1.1, 0.3, 0, TAU); c.fill(); }
    for (i = 0; i < scene.twinkle.length; i++) { var w = scene.twinkle[i], a3 = Math.max(0, Math.sin(t * 2.4 + w.ph)); if (a3 < 0.2) continue; c.globalAlpha = a3; var r = 1 + a3 * 2.4; c.fillRect(w.x - r, w.y - 0.5, r * 2, 1); c.fillRect(w.x - 0.5, w.y - r, 1, r * 2); }
    /* lava + crater + citadel glow */
    c.globalCompositeOperation = 'lighter';
    for (i = 0; i < scene.lava.length; i++) { var l = scene.lava[i], p = 0.5 + 0.5 * Math.sin(t * 1.8 + l.ph); c.globalAlpha = 0.25 + 0.4 * p; c.drawImage(scene.glowLava, l.x - 17, l.y - 17, 34, 34); }
    for (i = 0; i < scene.glows.length; i++) { var g = scene.glows[i], pp = 0.5 + 0.5 * Math.sin(t * 1.5 + i * 1.7); c.globalAlpha = 0.28 + 0.34 * pp; c.drawImage(g.k === 'lava' ? scene.glowLava : scene.glowViolet, g.x - g.r, g.y - g.r, g.r * 2, g.r * 2); }
    c.globalCompositeOperation = 'source-over';
    /* smoke */
    for (i = 0; i < scene.craters.length; i++) { var cr = scene.craters[i]; for (var k = 0; k < 4; k++) { var ph = ((t * 0.16 + k / 4 + i * 0.23) % 1); c.globalAlpha = (1 - ph) * 0.5 * Math.min(1, ph * 5); c.fillStyle = k % 2 ? '#4a4040' : '#2e2626'; c.beginPath(); c.arc(cr.x + Math.sin(t * 0.7 + k + i) * 5 + ph * 12, cr.y - ph * 62, (4 + ph * 14) * cr.s, 0, TAU); c.fill(); } }
    /* clouds + their ground shadows */
    for (i = 0; i < scene.clouds.length; i++) { var cl = scene.clouds[i], cx = ((cl.x + t * cl.sp + 200) % (W + 400)) - 200, sw = 220 * cl.sc, sh = 100 * cl.sc; c.globalAlpha = 0.14; c.drawImage(scene.shadowSpr[cl.spr], cx + 26, cl.y + 40, sw, sh); }
    for (i = 0; i < scene.clouds.length; i++) { var cl2 = scene.clouds[i], cx2 = ((cl2.x + t * cl2.sp + 200) % (W + 400)) - 200; c.globalAlpha = cl2.a; c.drawImage(scene.cloudSpr[cl2.spr], cx2, cl2.y, 220 * cl2.sc, 100 * cl2.sc); }
    c.restore();
  }

  var Renderer = KTD.Renderer = {
    INK: INK, RANGE_Y: RANGE_Y, PATH_W: PATH_W, fx: fx,
    ENEMY_TYPES: Object.keys(ENEMIES), SOLDIER_KINDS: Object.keys(SOLDIERS),
    BIOMES: Object.keys(PAL),
    update: function (dt) { timeNow += dt; fx.update(dt); },
    time: function () { return timeNow; },
    setDetail: function (n) { Q.detail = clamp(n | 0, 0, 2); },
    getDetail: function () { return Q.detail; },
    autoDetail: function (entities, fps) {        // call once a second: sheds cel-shade passes under heavy load
      var d = entities > 120 || fps < 40 ? 0 : entities > 70 || fps < 52 ? 1 : 2; if (d !== Q.detail) Q.detail = d; return d;
    },
    /* world */
    buildBackground: buildBackground,
    invalidate: function () { bgCache = {}; },
    drawBackground: function (c, bg) { c.drawImage(bg.back, 0, 0, 1280, 720); },
    drawForeground: function (c, bg) { c.drawImage(bg.front, 0, 0, 1280, 720); },
    drawAnimated: function (c, bg) { drawAnimated(c, bg, timeNow); },
    drawGates: function (c, level) { drawGates(c, level, timeNow); },
    drawAmbient: function (c, biome) { drawAmbient(c, biome, timeNow); },
    buildWorldMap: buildWorldMap,
    drawWorldMapFx: drawWorldMapFx,
    pathSamples: function (level, idx, step) { return samplePath(level.paths[idx], step || 4); },
    samplePath: samplePath,
    /* build / towers */
    drawSlot: function (c, x, y, hover) { drawSlot(c, x, y, hover, timeNow); },
    drawTower: drawTower, drawRange: drawRange, drawRallyFlag: function (c, x, y, id) { drawRallyFlag(c, x, y, timeNow, id); },
    drawBridge: drawBridge,
    towerTopY: function (tw) { var t = tw.tier || 1; if (t === 5) return ({ archer: 112, barracks: 90, mage: 150, artillery: 126 }[tw.type] || 110) * 1.16; if (t === 4 && tw.spec === 'c') return { archer: 112, barracks: 90, mage: 150, artillery: 126 }[tw.type]; return { archer: [98, 118, 130, 100], barracks: [62, 70, 84, 112], mage: [112, 126, 148, 150], artillery: [60, 70, 80, 90] }[tw.type][t - 1]; },
    /* units */
    drawEnemy: drawEnemy, drawSoldier: drawSoldier, hpBar: hpBar,
    enemyHeight: function (type) { var d = ENEMIES[type] || ENEMIES.goblin; return RIG_H[d.rig] * (d.sc || 1) + (d.fly || 0); },
    enemyInfo: function (type) { return ENEMIES[type] || null; },
    /* projectiles & spells */
    drawArrow: drawArrow, drawCrossbowBolt: drawCrossbowBolt, drawThrownAxe: drawThrownAxe, drawMagic: drawMagic, drawCannonball: drawCannonball, drawBullet: drawBullet, drawRainOfFire: drawRainOfFire, drawSpellTarget: function (c, x, y, r, kind) { drawSpellTarget(c, x, y, r, kind, timeNow); },
    /* a depth-sorted draw helper: pass any mix of { y, draw(c) } */
    drawSorted: function (c, list) { list.sort(function (a, b) { return a.y - b.y; }); for (var i = 0; i < list.length; i++) list[i].draw(c); }
  };
})();
