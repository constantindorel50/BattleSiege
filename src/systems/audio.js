/* ==========================================================================
   audio.js — 100% procedural Web Audio: adaptive medieval music + crisp SFX
   Exposes: window.KTD.Audio
     Audio.setTheme('menu'|'map'|'battle'|'boss'|'victory'|'defeat'|'none')
     Audio.setIntensity(0..1)           // battle drums swell with enemy pressure
     Audio.sfx(name, {x, vol, pitch})   // x = 0..1280 world x for stereo pan
     Audio.applySettings({music,sfx,muted})
   The AudioContext unlocks on the first tap / click / key press.

   Music engine: look-ahead step sequencer (16th notes) driving six layers —
   lute (Karplus-Strong plucks), pad (warm detuned strings), flute (vibrato + breath),
   bass, war drums, shaker — with per-theme tempo / mode / chord loop / layer mix.
   Theme changes land on the next bar line so the groove never stumbles.
   ========================================================================== */
(function () {
  'use strict';
  var KTD = window.KTD = window.KTD || {};
  var AC = window.AudioContext || window.webkitAudioContext;

  var ctx = null, master, comp, musicBus, sfxBus, reverbIn, noiseBuf;
  var layers = {}, layerSend = {}, rtnG = null, prevBoth = false, prevMo = false, prevSo = false;
  var unlocked = false, unlockCbs = [];
  var vols = { music: 0.6, sfx: 0.8, muted: false };
  var intensity = 0.5;

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }
  function rnd(a, b) { return a + Math.random() * (b - a); }

  /* ------------------------------------------------------------------ graph */
  function makeImpulse(seconds, decay) {
    var sr = ctx.sampleRate, n = Math.floor(sr * seconds), b = ctx.createBuffer(2, n, sr);
    for (var c = 0; c < 2; c++) {
      var d = b.getChannelData(c), lp = 0;
      for (var i = 0; i < n; i++) {
        var w = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay);
        lp += (w - lp) * 0.35;           // darken the tail: stone-hall feel
        d[i] = lp;
      }
    }
    return b;
  }

  function init() {
    if (ctx) return true;
    if (!AC) return false;
    try { ctx = new AC({ latencyHint: 'interactive' }); } catch (e) { try { ctx = new AC(); } catch (e2) { return false; } }
    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 18; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2;
    master = ctx.createGain();
    master.connect(comp); comp.connect(ctx.destination);
    musicBus = ctx.createGain(); sfxBus = ctx.createGain();
    musicBus.connect(master); sfxBus.connect(master);

    var conv = ctx.createConvolver(); conv.buffer = makeImpulse(2.3, 2.6);
    reverbIn = ctx.createGain(); reverbIn.gain.value = 1;
    var rtn = rtnG = ctx.createGain(); rtn.gain.value = 0.5;
    reverbIn.connect(conv); conv.connect(rtn); rtn.connect(master);

    var sends = { lute: 0.28, pad: 0.45, flute: 0.5, bass: 0.0, drums: 0.14, perc: 0.08 };
    Object.keys(sends).forEach(function (n) {
      var g = ctx.createGain(); g.gain.value = 0; g.connect(musicBus);
      var s = ctx.createGain(); s.gain.value = sends[n]; g.connect(s); s.connect(reverbIn);
      layers[n] = g; layerSend[n] = s;
    });

    var sr = ctx.sampleRate; noiseBuf = ctx.createBuffer(1, sr * 2, sr);
    var nd = noiseBuf.getChannelData(0); for (var i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

    applyVolumes(true);
    return true;
  }

  function musicOff() { return vols.muted || vols.music <= 0.001; }
  function sfxOff() { return vols.muted || vols.sfx <= 0.001; }
  /* Muting is absolute: buses and music layers are forced to exactly 0 (setTargetAtTime only ever approaches 0), the reverb return is gated
     (the shared reverb bypasses the buses, so its tail would otherwise leak), and nothing new is scheduled while music / SFX are off. */
  function applyVolumes(instant) {
    if (!ctx) return;
    var t = ctx.currentTime, k = instant ? 0.001 : 0.05, mo = musicOff(), so = sfxOff(), both = mo && so;
    master.gain.cancelScheduledValues(t);
    if (vols.muted) master.gain.setValueAtTime(0, t); else master.gain.setTargetAtTime(1, t, k);
    musicBus.gain.cancelScheduledValues(t);
    if (mo) { musicBus.gain.setValueAtTime(0, t); Object.keys(layers).forEach(function (n) { layers[n].gain.cancelScheduledValues(t); layers[n].gain.setValueAtTime(0, t); }); }
    else { musicBus.gain.setTargetAtTime(Math.pow(vols.music, 1.6) * 0.9, t, k); if (prevMo && theme) setLayerMix(theme.mix, t, 0.2); }
    sfxBus.gain.cancelScheduledValues(t);
    if (so) sfxBus.gain.setValueAtTime(0, t); else sfxBus.gain.setTargetAtTime(Math.pow(vols.sfx, 1.4) * 1.0, t, k);
    if (rtnG) {
      if (both) { rtnG.gain.cancelScheduledValues(t); rtnG.gain.setValueAtTime(0, t); }
      else if ((mo && !prevMo) || (so && !prevSo)) { rtnG.gain.cancelScheduledValues(t); rtnG.gain.setValueAtTime(0, t); rtnG.gain.setValueAtTime(0.5, t + 2.6); }      // flush the reverb tail of the sound that was just switched off
      else if (prevBoth) { rtnG.gain.cancelScheduledValues(t); rtnG.gain.setValueAtTime(0.5, t); }
    }
    prevMo = mo; prevSo = so; prevBoth = both;
  }

  /* ------------------------------------------------------------ primitives */
  function env(g, t, a, peak, hold, rel) {   // attack → hold → exponential release
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + a);
    g.gain.setValueAtTime(Math.max(peak, 0.0002), t + a + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + rel);
  }
  function noiseNode(t, dur) {
    var s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    s.start(t, Math.random() * 1.6); s.stop(t + dur + 0.05); return s;
  }
  function osc(type, f, t, dur) {
    var o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t);
    o.start(t); o.stop(t + dur + 0.05); return o;
  }
  function filt(type, f, q) { var b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q || 0.7; return b; }
  function gain(v) { var g = ctx.createGain(); g.gain.value = v === undefined ? 1 : v; return g; }

  /* Karplus-Strong plucked string, rendered once per note and cached → real lute/harp attack. */
  var ksCache = {};
  function ksBuffer(midi, kind) {
    var key = kind + midi; if (ksCache[key]) return ksCache[key];
    var sr = ctx.sampleRate, f = mtof(midi), P = Math.max(2, Math.round(sr / f - 0.5));
    var dur = kind === 'harp' ? 2.2 : 1.4, n = Math.floor(sr * dur);
    var buf = ctx.createBuffer(1, n, sr), out = buf.getChannelData(0), line = new Float32Array(P);
    var prev = 0, bright = kind === 'harp' ? 0.55 : 0.35;
    for (var i = 0; i < P; i++) { var w = Math.random() * 2 - 1; prev += (w - prev) * bright; line[i] = prev * 1.6; }
    var decay = kind === 'harp' ? 0.9985 : 0.9965, idx = 0, fade = Math.floor(n * 0.12);
    for (var j = 0; j < n; j++) {
      var nx = (idx + 1) % P, v = line[idx];
      out[j] = v * (j > n - fade ? (n - j) / fade : 1);
      line[idx] = (v + line[nx]) * 0.5 * decay; idx = nx;
    }
    var rec = { buf: buf, rate: f / (sr / (P + 0.5)), dur: dur };
    ksCache[key] = rec; return rec;
  }
  function pluck(midi, t, vel, layer, kind, pan) {
    var r = ksBuffer(midi, kind || 'lute'), s = ctx.createBufferSource();
    s.buffer = r.buf; s.playbackRate.value = r.rate;
    var g = gain(0.0001); g.gain.setValueAtTime(vel, t); g.gain.exponentialRampToValueAtTime(0.0001, t + r.dur / r.rate);
    var lp = filt('lowpass', 1400 + vel * 5200, 0.6);
    s.connect(lp); lp.connect(g);
    var out = g;
    if (pan && ctx.createStereoPanner) { var p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); out = p; }
    out.connect(layers[layer || 'lute']);
    s.start(t); s.stop(t + r.dur / r.rate + 0.05);
  }
  function padChord(midis, t, dur, vel, cutoff) {
    var lp = filt('lowpass', cutoff || 900, 0.5), g = gain(0.0001);
    var a = Math.min(0.7, dur * 0.35), rel = Math.min(1.1, dur * 0.5);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vel, t + a);
    g.gain.setValueAtTime(vel, t + dur - rel * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + rel);
    var lfo = osc('sine', rnd(0.12, 0.25), t, dur + rel), lg = gain(180); lfo.connect(lg); lg.connect(lp.frequency);
    midis.forEach(function (m) {
      [-7, 7].forEach(function (dt) {
        var o = osc('sawtooth', mtof(m), t, dur + rel); o.detune.value = dt; var og = gain(0.28); o.connect(og); og.connect(lp);
      });
      var tri = osc('triangle', mtof(m - 12), t, dur + rel); var tg = gain(0.3); tri.connect(tg); tg.connect(lp);
    });
    lp.connect(g); g.connect(layers.pad);
  }
  function flute(midi, t, dur, vel) {
    var f = mtof(midi), g = gain(0.0001), a = 0.05, rel = 0.14;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vel, t + a);
    g.gain.setValueAtTime(vel * 0.9, t + Math.max(a, dur - 0.05));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + rel);
    var o1 = osc('sine', f, t, dur + rel), o2 = osc('triangle', f, t, dur + rel), o3 = osc('sine', f * 2, t, dur + rel);
    var g2 = gain(0.22), g3 = gain(0.06); o2.connect(g2); o3.connect(g3);
    var vib = osc('sine', 5.3, t, dur + rel), vg = gain(0.0); vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(7, t + Math.min(0.4, dur));
    vib.connect(vg); vg.connect(o1.detune); vg.connect(o2.detune);
    var mix = gain(1); o1.connect(mix); g2.connect(mix); g3.connect(mix);
    var br = noiseNode(t, dur + rel), bp = filt('bandpass', f * 2.2, 2.5), bg = gain(0.0001);
    bg.gain.setValueAtTime(0.0001, t); bg.gain.exponentialRampToValueAtTime(vel * 0.35, t + 0.03); bg.gain.exponentialRampToValueAtTime(vel * 0.06, t + 0.2);
    bg.gain.setValueAtTime(vel * 0.06, t + dur); bg.gain.exponentialRampToValueAtTime(0.0001, t + dur + rel);
    br.connect(bp); bp.connect(bg); bg.connect(g);
    mix.connect(g); g.connect(layers.flute);
  }
  function bassNote(midi, t, dur, vel) {
    var g = gain(0.0001); env(g, t, 0.012, vel, Math.max(0.01, dur * 0.5), Math.max(0.08, dur * 0.5));
    var o = osc('triangle', mtof(midi), t, dur + 0.3), o2 = osc('sine', mtof(midi), t, dur + 0.3), g2 = gain(0.7);
    var lp = filt('lowpass', 520, 0.8); o.connect(lp); o2.connect(g2); g2.connect(lp); lp.connect(g); g.connect(layers.bass);
  }

  /* drums */
  function kick(t, vel) {
    var o = osc('sine', 130, t, 0.4), g = gain(0.0001);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.13); env(g, t, 0.004, vel, 0.02, 0.32);
    o.connect(g); g.connect(layers.drums);
  }
  function tom(t, vel, f, len) {  // big war drum: pitched skin + thud + dark noise
    len = len || 0.5;
    var o = osc('sine', f * 1.5, t, len), g = gain(0.0001);
    o.frequency.exponentialRampToValueAtTime(f * 0.62, t + 0.22); env(g, t, 0.004, vel, 0.03, len);
    o.connect(g); g.connect(layers.drums);
    var n = noiseNode(t, 0.12), lp = filt('lowpass', 700, 0.7), ng = gain(0.0001); env(ng, t, 0.002, vel * 0.5, 0.01, 0.1);
    n.connect(lp); lp.connect(ng); ng.connect(layers.drums);
  }
  function snare(t, vel) {
    var n = noiseNode(t, 0.2), hp = filt('highpass', 1700, 0.7), ng = gain(0.0001); env(ng, t, 0.002, vel, 0.01, 0.15);
    n.connect(hp); hp.connect(ng); ng.connect(layers.drums);
    var o = osc('triangle', 200, t, 0.12), og = gain(0.0001); o.frequency.exponentialRampToValueAtTime(140, t + 0.08); env(og, t, 0.002, vel * 0.55, 0.0, 0.1);
    o.connect(og); og.connect(layers.drums);
  }
  function shaker(t, vel) {
    var n = noiseNode(t, 0.07), hp = filt('highpass', 6500, 0.7), g = gain(0.0001); env(g, t, 0.004, vel, 0.0, 0.045);
    n.connect(hp); hp.connect(g); g.connect(layers.perc);
  }

  /* ------------------------------------------------------------ MUSIC DATA */
  var DORIAN = [0, 2, 3, 5, 7, 9, 10], AEOLIAN = [0, 2, 3, 5, 7, 8, 10];
  var CT = [0, 2, 4, 7];                       // chord tone offsets in scale degrees
  function deg2midi(root, scale, d) { var o = Math.floor(d / 7), i = ((d % 7) + 7) % 7; return root + scale[i] + 12 * o; }

  var THEMES = {
    calm: {
      bpm: 84, scale: DORIAN, root: 50, prog: [0, 6, 3, 0, 2, 6, 3, 0], bassOct: 0,
      mix: { lute: 1.0, pad: 0.75, flute: 0.6, bass: 0.55, drums: 0.35, perc: 0.22 },
      phrases: [
        [[0, 2, 0, 6], [6, 1, 0, 2], [8, 0, 0, 4], [12, 1, -1, 4]],
        [[0, 1, 0, 4], [4, 2, 0, 4], [8, 3, 0, 6], [14, 2, 0, 2]],
        [[2, 0, 0, 4], [6, 2, 0, 2], [8, 1, 0, 3], [11, 0, 0, 5]],
        [[0, 3, 0, 8], [8, 2, 0, 4], [12, 1, 0, 4]]
      ], phraseEvery: 2
    },
    march: {
      bpm: 112, scale: DORIAN, root: 50, prog: [0, 0, 6, 3, 0, 2, 6, 0], bassOct: -7,
      mix: { lute: 0.8, pad: 0.55, flute: 0.8, bass: 0.8, drums: 1.0, perc: 0.5 },
      phrases: [
        [[0, 2, 0, 3], [3, 1, 0, 1], [4, 2, 0, 4], [8, 3, 0, 3], [11, 2, 0, 1], [12, 1, 0, 4]],
        [[0, 3, 0, 2], [2, 2, 0, 2], [4, 1, 0, 3], [7, 0, 0, 1], [8, 1, 0, 4], [12, 2, 0, 2], [14, 3, 0, 2]],
        [[0, 0, 0, 2], [2, 1, 0, 2], [4, 2, 0, 4], [8, 3, 0, 2], [10, 2, 0, 2], [12, 3, 1, 4]],
        [[0, 3, 0, 4], [4, 3, 1, 2], [6, 3, 0, 2], [8, 2, 0, 4], [12, 0, 0, 4]]
      ], phraseEvery: 1
    },
    boss: {
      bpm: 134, scale: AEOLIAN, root: 50, prog: [0, 0, 5, 4, 0, 0, 5, 6], bassOct: -7,
      mix: { lute: 0.65, pad: 1.0, flute: 0.5, bass: 1.0, drums: 1.2, perc: 0.8 },
      phrases: [
        [[0, 0, 0, 2], [3, 2, 0, 1], [4, 0, 0, 2], [7, 1, 1, 1], [8, 3, 0, 4], [14, 2, 0, 2]],
        [[0, 3, 0, 3], [3, 3, 1, 1], [4, 2, 0, 3], [8, 1, 0, 2], [10, 0, 0, 2], [12, 1, -1, 4]],
        [[0, 2, 0, 1], [2, 2, 0, 1], [4, 3, 0, 4], [10, 2, 0, 2], [12, 1, 0, 2], [14, 0, 0, 2]],
        [[0, 3, 0, 2], [2, 2, 0, 2], [4, 1, 0, 2], [6, 0, 0, 2], [8, 3, 1, 6], [14, 2, 0, 2]]
      ], phraseEvery: 1
    },
    none: { bpm: 84, scale: DORIAN, root: 50, prog: [0], bassOct: 0, mix: { lute: 0, pad: 0, flute: 0, bass: 0, drums: 0, perc: 0 }, phrases: [], phraseEvery: 1 }
  };
  var THEME_MAP = { menu: 'calm', map: 'calm', calm: 'calm', battle: 'march', march: 'march', boss: 'boss', victory: 'none', defeat: 'none', none: 'none' };

  /* ------------------------------------------------------------- SCHEDULER */
  var timer = null, nextTime = 0, gstep = 0, tstep = 0;
  var theme = null, themeName = null, pending = null, wantName = 'none';

  function setLayerMix(mix, t, tc) {
    if (musicOff()) { Object.keys(layers).forEach(function (n) { layers[n].gain.cancelScheduledValues(t); layers[n].gain.setValueAtTime(0, t); }); return; }
    Object.keys(layers).forEach(function (n) {
      var v = (mix[n] || 0) * (n === 'drums' || n === 'perc' ? (0.55 + 0.45 * intensity) : 1);
      layers[n].gain.setTargetAtTime(v * 0.5, t, tc || 0.35);
    });
  }

  function scheduleStep(T, st, t, sd) {
    var w = st % 16, bar = Math.floor(st / 16), chordDeg = T.prog[bar % T.prog.length];
    var sc = T.scale, root = T.root, name = themeName;
    function M(d) { return deg2midi(root, sc, d); }
    var tones = [0, 2, 4].map(function (o) { return M(chordDeg + o); });
    var beat = sd * 4;

    if (name === 'calm') {
      // lute: rolling 8th arpeggio (harp-like sparkle on the high notes)
      if (w % 2 === 0) {
        var pat = [0, 1, 2, 3, 2, 1, 2, 1], k = pat[(w / 2) % 8];
        var dg = chordDeg + 7 + CT[k % 4];
        pluck(M(dg), t, w === 0 ? 0.55 : 0.32 + Math.random() * 0.1, 'lute', k === 3 ? 'harp' : 'lute', (k - 1.5) * 0.18);
      }
      if (w === 0) padChord(tones.map(function (m) { return m + 12; }), t, beat * 4 - 0.05, 0.055, 800);
      if (w === 0) bassNote(M(chordDeg), t, beat * 2, 0.34);
      if (w === 8) bassNote(M(chordDeg + 4), t, beat * 2, 0.26);
      if (w === 0 || w === 8) tom(t, 0.16, 150, 0.35);                  // soft frame drum
      if (w === 4 || w === 12) shaker(t, 0.05);
    } else if (name === 'march') {
      // lute: strummed chords on march accents
      if (w === 0 || w === 6 || w === 8 || w === 12) {
        tones.concat([M(chordDeg + 7)]).forEach(function (m, i) { pluck(m + 12, t + i * 0.012, w === 0 ? 0.42 : 0.3, 'lute', 'lute', (i - 1.5) * 0.2); });
      }
      if (w === 0) padChord(tones.map(function (m) { return m + 12; }), t, beat * 4, 0.06, 1000);
      if (w % 4 === 0) bassNote(M(chordDeg + T.bassOct), t, beat * 0.9, w % 8 === 0 ? 0.5 : 0.38);
      if (w === 6 || w === 14) bassNote(M(chordDeg + 4 + T.bassOct), t, beat * 0.5, 0.3);
      if (w === 0 || w === 8) tom(t, 0.55, 82, 0.55);
      if (w === 6) tom(t, 0.28, 100, 0.3);
      if (w === 4 || w === 12) snare(t, 0.34);
      if (w === 10 || w === 14 || w === 15) snare(t, 0.14);
      if (w % 2 === 0) shaker(t, w % 4 === 0 ? 0.09 : 0.05);
    } else if (name === 'boss') {
      // palm-muted 16th ostinato
      var op = [0, 0, 4, 0, 3, 0, 4, 0, 0, 0, 4, 0, 5, 4, 3, 2];
      pluck(M(chordDeg + 7 + op[w]), t, w % 4 === 0 ? 0.42 : 0.22, 'lute', 'lute', 0);
      if (w === 0) padChord([tones[0], tones[1] + 12, tones[2]], t, beat * 4, 0.075, 650);
      if (w % 2 === 0) bassNote(M(chordDeg + T.bassOct + (w === 6 || w === 14 ? 7 : 0)), t, beat * 0.45, w % 4 === 0 ? 0.55 : 0.4);
      if (w % 4 === 0) tom(t, w % 8 === 0 ? 0.8 : 0.6, 70, 0.4);
      if (w === 6 || w === 14) tom(t, 0.5, 105, 0.25);
      if (w === 4 || w === 12) snare(t, 0.4);
      if (bar % 4 === 3 && w >= 12) { tom(t, 0.5 + (w - 12) * 0.1, 95 + (w - 12) * 12, 0.2); snare(t, 0.2); }
      shaker(t, w % 2 === 0 ? 0.08 : 0.04);
    }

    // flute / lead phrases (shared logic)
    if (T.phrases.length && (bar % T.phraseEvery === 0)) {
      var ph = T.phrases[Math.floor(bar / T.phraseEvery) % T.phrases.length];
      for (var i = 0; i < ph.length; i++) {
        var n = ph[i]; if (n[0] !== w) continue;
        var d = chordDeg + 14 + CT[n[1]] + n[2];
        flute(M(d), t, Math.max(0.1, n[3] * sd - 0.03), name === 'calm' ? 0.09 : name === 'march' ? 0.11 : 0.1);
      }
    }
  }

  function tick() {
    if (!ctx || ctx.state !== 'running') return;
    if (musicOff()) { nextTime = ctx.currentTime + 0.1; return; }                                    // music disabled: schedule nothing
    if (nextTime < ctx.currentTime - 0.1) nextTime = ctx.currentTime + 0.05;
    while (nextTime < ctx.currentTime + 0.2) {
      if (pending && tstep % 16 === 0) {
        themeName = pending; theme = THEMES[pending]; pending = null; tstep = 0;
        setLayerMix(theme.mix, nextTime - 0.05, 0.3);
      }
      if (theme) {
        var sd = 60 / theme.bpm / 4;
        if (themeName !== 'none') scheduleStep(theme, tstep, nextTime, sd);
        nextTime += sd; tstep++; gstep++;
      } else nextTime += 0.1;
    }
  }
  function startScheduler() {
    if (timer || !ctx) return;
    nextTime = ctx.currentTime + 0.08; timer = setInterval(tick, 28);
    if (wantName) Audio.setTheme(wantName, true);
  }

  /* --------------------------------------------------------------- UNLOCK */
  var UNLOCK_EVENTS = ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'click', 'keydown'];
  function finishUnlock() {
    if (unlocked) return; unlocked = true;
    UNLOCK_EVENTS.forEach(function (e) { document.removeEventListener(e, tryUnlock, true); });
    startScheduler();
    unlockCbs.splice(0).forEach(function (f) { try { f(); } catch (e) { console.error(e); } });
    // pre-render the most used lute / harp strings a few at a time so playback never hitches
    var warm = [], c; for (c = 62; c <= 86; c++) warm.push(c);
    (function chunk() { for (var i = 0; i < 3 && warm.length; i++) { var m = warm.shift(); ksBuffer(m, 'lute'); if (m > 70) ksBuffer(m, 'harp'); } if (warm.length) setTimeout(chunk, 20); })();
  }
  function tryUnlock() {
    if (!init()) return;
    var p = ctx.resume && ctx.resume();
    try { var b = ctx.createBuffer(1, 1, 22050), s = ctx.createBufferSource(); s.buffer = b; s.connect(ctx.destination); s.start(0); } catch (e) { }
    if (ctx.state === 'running') finishUnlock();
    else if (p && p.then) p.then(function () { if (ctx.state === 'running') finishUnlock(); }).catch(function () { });
  }
  UNLOCK_EVENTS.forEach(function (e) { document.addEventListener(e, tryUnlock, true); });
  document.addEventListener('pointerdown', function () { if (ctx && unlocked && ctx.state !== 'running') ctx.resume(); }, true);
  document.addEventListener('visibilitychange', function () {
    if (!ctx || !unlocked) return;
    if (document.hidden) ctx.suspend(); else ctx.resume();
  });

  /* ======================================================== PUBLIC API (part 1) */
  var Audio = KTD.Audio = {
    isUnlocked: function () { return unlocked; },
    onUnlock: function (fn) { if (unlocked) fn(); else unlockCbs.push(fn); },
    unlock: tryUnlock,

    setTheme: function (name, force) {
      wantName = name;
      var target = THEME_MAP[name] || 'none';
      if (!unlocked || !ctx) return;
      if (!force && (target === themeName || target === pending)) return;
      if (name === 'boss') Audio.sfx('bossStinger');
      if (!theme || themeName === 'none' || target === 'none') {   // silent start / fade out: switch right now
        pending = target; tstep = tstep - (tstep % 16);
        if (target === 'none') { themeName = 'none'; theme = THEMES.none; pending = null; setLayerMix(theme.mix, ctx.currentTime, 0.25); }
        else { tstep = 0; }   // applied by tick() on the very next step
      } else pending = target;
    },
    currentTheme: function () { return wantName; },
    setIntensity: function (v) {
      intensity = clamp(v, 0, 1);
      if (ctx && theme) setLayerMix(theme.mix, ctx.currentTime, 0.8);
    },
    setMusicVolume: function (v) { vols.music = clamp(v, 0, 1); applyVolumes(); },
    setSfxVolume: function (v) { vols.sfx = clamp(v, 0, 1); applyVolumes(); },
    setMuted: function (m) { vols.muted = !!m; applyVolumes(); },
    toggleMute: function () { Audio.setMuted(!vols.muted); return vols.muted; },
    getSettings: function () { return { music: vols.music, sfx: vols.sfx, muted: vols.muted }; },
    applySettings: function (a) {
      if (!a) return;
      if ('music' in a) vols.music = clamp(+a.music, 0, 1);
      if ('sfx' in a) vols.sfx = clamp(+a.sfx, 0, 1);
      if ('muted' in a) vols.muted = !!a.muted;
      applyVolumes();
    },
    /* duck the music briefly under a fanfare / horn */
    duck: function (sec) {
      if (!ctx || musicOff()) return; var t = ctx.currentTime, base = Math.pow(vols.music, 1.6) * 0.9;
      musicBus.gain.cancelScheduledValues(t); musicBus.gain.setTargetAtTime(base * 0.3, t, 0.05);
      musicBus.gain.setTargetAtTime(base, t + (sec || 1.5), 0.4);
    }
  };
  /* ---- internals shared with part 2 (SFX) ---- */
  Audio._i = {
    get ctx() { return ctx; }, get sfxBus() { return sfxBus; }, get reverbIn() { return reverbIn; }, get layers() { return layers; },
    env: env, noiseNode: noiseNode, osc: osc, filt: filt, gain: gain, mtof: mtof, rnd: rnd, clamp: clamp, init: init,
    pluck: pluck, ksBuffer: ksBuffer
  };

  /* ==========================================================================
     SFX — every sound synthesised on demand (bow, sword, arcane, cannon, hammer,
     coin, horn, fanfares, UI wood click ...). Each effect gets a little random
     pitch / timing variation so rapid-fire sounds never feel machine-gunned.
     ========================================================================== */
  var I = Audio._i;
  function C() { return I.ctx; }
  var rnd2 = I.rnd;

  function brass(m, t, dur, vel, out, bright) {
    var c = C(), f = I.mtof(m), g = I.gain(0.0001);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vel, t + 0.07);
    g.gain.setValueAtTime(vel * 0.85, t + Math.max(0.08, dur - 0.1));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.18);
    var lp = I.filt('lowpass', 380, 0.9);
    lp.frequency.setValueAtTime(380, t);
    lp.frequency.exponentialRampToValueAtTime(bright || 2300, t + 0.12);
    lp.frequency.exponentialRampToValueAtTime((bright || 2300) * 0.55, t + dur);
    [-6, 6].forEach(function (dt) {
      var o = I.osc('sawtooth', f, t, dur + 0.25); o.detune.value = dt; o.connect(lp);
    });
    var sq = I.osc('square', f * 0.5, t, dur + 0.25), sg = I.gain(0.35); sq.connect(sg); sg.connect(lp);
    lp.connect(g); g.connect(out);
    var rv = I.gain(0.3); g.connect(rv); rv.connect(I.reverbIn);
  }
  function pluckTo(midi, t, vel, out, kind) {
    var r = I.ksBuffer(midi, kind || 'harp'), c = C(), s = c.createBufferSource();
    s.buffer = r.buf; s.playbackRate.value = r.rate;
    var g = I.gain(vel); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
    s.connect(g); g.connect(out); s.start(t); s.stop(t + 1.3);
    var rv = I.gain(0.35); g.connect(rv); rv.connect(I.reverbIn);
  }
  function timp(t, vel, f, out, len) {
    var o = I.osc('sine', f * 1.6, t, len || 0.7), g = I.gain(0.0001);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.12); I.env(g, t, 0.004, vel, 0.05, len || 0.7);
    o.connect(g); g.connect(out);
    var n = I.noiseNode(t, 0.08), lp = I.filt('lowpass', 900, 0.6), ng = I.gain(0.0001); I.env(ng, t, 0.002, vel * 0.5, 0.005, 0.07);
    n.connect(lp); lp.connect(ng); ng.connect(out);
  }
  function woodKnock(t, out, vel, f) {
    var o = I.osc('sine', f, t, 0.15), g = I.gain(0.0001);
    o.frequency.exponentialRampToValueAtTime(f * 0.42, t + 0.09); I.env(g, t, 0.002, vel, 0.005, 0.1);
    o.connect(g); g.connect(out);
    var n = I.noiseNode(t, 0.05), bp = I.filt('bandpass', 1900, 1.4), ng = I.gain(0.0001); I.env(ng, t, 0.001, vel * 0.5, 0.0, 0.04);
    n.connect(bp); bp.connect(ng); ng.connect(out);
  }
  function metalRing(t, out, base, vel, decay) {
    [1, 2.76, 5.4, 8.93].forEach(function (r, i) {
      var o = I.osc('sine', base * r, t, 0.5), g = I.gain(0.0001);
      I.env(g, t, 0.001, vel / (i + 1), 0.0, (decay || 0.28) / (1 + i * 0.45));
      o.connect(g); g.connect(out);
    });
  }

  /* ==========================================================================
     COMBAT SFX TOOLKIT — physical-modelling building blocks
       colored()  pink / brown noise beds        drop()   pitch-drop sub thumps
       sweep()    swept band/low/high noise      fmBell() inharmonic FM metal
       voice()    glottal saw → vowel formants → growl AM → distortion
     Everything is rendered live (no samples) and slightly randomised per call.
     ========================================================================== */
  var NZ = {}, DIST = {};
  function colored(kind, t, dur) {                      // looping 3 s buffers: pink (1/f) or brown (1/f²) noise
    var c = C(), b = NZ[kind];
    if (!b) {
      var sr = c.sampleRate, n = sr * 3, d, i, w, b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, lastv = 0;
      b = c.createBuffer(1, n, sr); d = b.getChannelData(0);
      for (i = 0; i < n; i++) {
        w = Math.random() * 2 - 1;
        if (kind === 'pink') { b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898; d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926; }
        else { lastv = (lastv + 0.02 * w) / 1.02; d[i] = lastv * 3.5; }
      }
      NZ[kind] = b;
    }
    var s = c.createBufferSource(); s.buffer = b; s.loop = true; s.start(t, Math.random() * 2); s.stop(t + dur + 0.05); return s;
  }
  function wire() { for (var i = 0; i < arguments.length - 1; i++) arguments[i].connect(arguments[i + 1]); return arguments[arguments.length - 1]; }
  function wet(node, amt) { var g = I.gain(amt); node.connect(g); g.connect(I.reverbIn); }
  function drop(type, f0, f1, t, dur, vel, out, atk, tail) {          // pitch-drop oscillator → thump / boom body
    var o = I.osc(type, f0, t, dur + (tail || 0)), g = I.gain(0.0001);
    o.frequency.exponentialRampToValueAtTime(Math.max(f1, 12), t + dur); I.env(g, t, atk || 0.003, vel, 0, dur + (tail || 0) - (atk || 0.003));
    wire(o, g, out); return g;
  }
  function sweep(kind, ftype, f0, f1, q, t, dur, vel, out, atk, hold) {   // noise burst through a gliding filter
    var total = dur + (atk || 0.004) + (hold || 0), n = kind === 'white' ? I.noiseNode(t, total) : colored(kind, t, total), f = I.filt(ftype, f0, q), g = I.gain(0.0001);
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(f1, 20), t + total);
    I.env(g, t, atk || 0.004, vel, hold || 0, dur); wire(n, f, g, out); return g;
  }
  function fmBell(t, out, fc, ratio, index, vel, decay) {             // inharmonic 2-operator FM; index decays faster than amplitude
    var car = I.osc('sine', fc, t, decay * 1.2), mod = I.osc('sine', fc * ratio, t, decay * 1.2), mg = I.gain(0.0001), g = I.gain(0.0001);
    mg.gain.setValueAtTime(fc * index, t); mg.gain.exponentialRampToValueAtTime(Math.max(fc * 0.02, 1), t + decay * 0.6);
    mod.connect(mg); mg.connect(car.frequency); I.env(g, t, 0.0008, vel, 0, decay); wire(car, g, out); return g;
  }
  var VOW = { a: [[730, 9, 1], [1090, 10, 0.6], [2440, 12, 0.3]], o: [[570, 9, 1], [840, 10, 0.6], [2410, 12, 0.25]], u: [[300, 8, 1], [870, 10, 0.4], [2240, 12, 0.2]],
    e: [[530, 9, 1], [1840, 10, 0.6], [2480, 12, 0.3]], i: [[270, 8, 1], [2290, 12, 0.6], [3010, 14, 0.3]], ae: [[660, 9, 1], [1720, 10, 0.6], [2410, 12, 0.3]] };
  function curve(k) {
    if (!DIST[k]) { var n = 1024, a = new Float32Array(n), i, x; for (i = 0; i < n; i++) { x = i * 2 / n - 1; a[i] = (1 + k) * x / (1 + k * Math.abs(x)); } DIST[k] = a; }
    return DIST[k];
  }
  /* o: f0,f1,fm(mid pitch),dur,v(vowel),fs(formant scale),glide,q,jit(Hz depth),jitHz,rasp,growl(Hz),growlD,dist,vel,atk,hold,wet,sub */
  function voice(t, out, o) {
    var c = C(), dur = o.dur, V = VOW[o.v || 'a'], fs = o.fs || 1, src = I.osc('sawtooth', o.f0, t, dur + 0.1), mix = I.gain(o.gain || 3.2), i;
    if (o.fm) { src.frequency.exponentialRampToValueAtTime(Math.max(o.fm, 20), t + dur * 0.45); }
    src.frequency.exponentialRampToValueAtTime(Math.max(o.f1 || o.f0, 20), t + dur);
    if (o.jit) { var lf = I.osc('sine', o.jitHz || 30, t, dur + 0.1), lg = I.gain(o.jit); wire(lf, lg); lg.connect(src.frequency); }
    var nz = o.rasp ? I.noiseNode(t, dur + 0.1) : null, ng = nz ? I.gain(o.rasp) : null; if (nz) nz.connect(ng);
    for (i = 0; i < V.length; i++) {
      var bp = I.filt('bandpass', V[i][0] * fs, V[i][1] * (o.q || 1)), fg = I.gain(V[i][2]);
      if (o.glide) bp.frequency.exponentialRampToValueAtTime(V[i][0] * fs * o.glide, t + dur);
      src.connect(bp); if (ng) ng.connect(bp); wire(bp, fg, mix);
    }
    var chain = mix;
    if (o.dist) { var ws = c.createWaveShaper(); ws.curve = curve(o.dist); ws.oversample = '2x'; mix.connect(ws); chain = ws; }
    var am = I.gain(1 - (o.growlD || 0) * 0.5);
    if (o.growl) { var gl = I.osc('sine', o.growl, t, dur + 0.1), gg = I.gain((o.growlD || 0.6) * 0.5); wire(gl, gg); gg.connect(am.gain); }
    chain.connect(am);
    var eg = I.gain(0.0001), atk = o.atk || 0.02, hold = Math.max(0, dur * (o.hold == null ? 0.3 : o.hold) - atk), rel = Math.max(0.03, dur - atk - hold);
    I.env(eg, t, atk, o.vel || 0.3, hold, rel); wire(am, eg, out); wet(eg, o.wet == null ? 0.14 : o.wet);
    if (o.sub) drop('sine', o.sub, o.sub * 0.55, t, Math.min(0.3, dur), (o.vel || 0.3) * 0.9, out, 0.004);
  }

  /* ---- creature & soldier vocalisations ---- */
  function goblinCackle(t, out, p, v) {                                 // rapid raspy "hee-hee-hee-HEEE" with pitch-modulated rasp
    var n = 3 + ((Math.random() * 2) | 0), f = rnd2(540, 720) * p, i;
    for (i = 0; i < n; i++) voice(t + i * 0.105, out, { f0: f * (1 + i * 0.08), f1: f * (1.4 + i * 0.05), dur: 0.09, v: 'i', fs: 1.25, q: 0.8, jit: 75, jitHz: 34, rasp: 0.8, vel: 0.26 * v, atk: 0.008, hold: 0.01 });
    voice(t + n * 0.105, out, { f0: f * 1.7, f1: f * 1.0, dur: 0.24, v: 'e', fs: 1.3, jit: 120, jitHz: 48, rasp: 0.9, vel: 0.3 * v, atk: 0.01 });
  }
  function goblinScreech(t, out, p, v) { voice(t, out, { f0: 980 * p, f1: 330 * p, dur: 0.42, v: 'ae', fs: 1.2, jit: 95, jitHz: 42, rasp: 0.85, vel: 0.32 * v, atk: 0.01, hold: 0.15 }); }
  function orcGrunt(t, out, p, v, heavy) {                              // low formants + dist + sub thump
    var f = rnd2(74, 96) * p;
    voice(t, out, { f0: f * 1.3, f1: f * 0.6, dur: heavy ? 0.6 : 0.32, v: 'o', fs: 0.8, q: 0.9, jit: 10, jitHz: 21, rasp: 0.4, dist: 7, growl: 25, growlD: 0.5, vel: 0.36 * v, atk: 0.03, hold: 0.12, sub: 52 * p, gain: 3.6 });
  }
  function orcRoar(t, out, p, v) { voice(t, out, { f0: 120 * p, f1: 62 * p, fm: 150 * p, dur: 0.8, v: 'a', fs: 0.78, jit: 12, jitHz: 19, rasp: 0.5, dist: 14, growl: 22, growlD: 0.6, vel: 0.4 * v, atk: 0.05, hold: 0.25, sub: 46 * p, gain: 3.6 }); }
  function humanShout(t, out, p, v) {                                   // heroic "HAH!" — open 'a' vowel, chest pitch rise
    var f = rnd2(128, 150) * p;
    voice(t, out, { f0: f, f1: f * 1.45, fm: f * 1.6, dur: 0.34, v: 'a', fs: 1.0, q: 0.8, jit: 6, jitHz: 6, rasp: 0.3, vel: 0.3 * v, atk: 0.012, hold: 0.12, wet: 0.22, gain: 3.4 });
    voice(t + 0.004, out, { f0: f * 2.0, f1: f * 2.7, dur: 0.22, v: 'e', fs: 1.05, rasp: 0.5, vel: 0.1 * v, atk: 0.01, hold: 0.05, wet: 0.2 });
  }
  function humanCry(t, out, p, v) { voice(t, out, { f0: 250 * p, f1: 105 * p, dur: 0.42, v: 'o', fs: 1.0, jit: 16, jitHz: 14, rasp: 0.3, vel: 0.26 * v, atk: 0.015, hold: 0.1, wet: 0.2 }); }
  function wolfSnarl(t, out, p, v) {                                    // noisy throat + 30 Hz amplitude growl
    voice(t, out, { f0: 98 * p, f1: 68 * p, dur: 0.62, v: 'a', fs: 0.9, q: 0.6, rasp: 1.0, growl: 31, growlD: 0.9, dist: 5, vel: 0.36 * v, atk: 0.05, hold: 0.25, gain: 3.8 });
    voice(t + 0.03, out, { f0: 180 * p, f1: 140 * p, dur: 0.5, v: 'ae', fs: 1.0, q: 0.5, rasp: 1.2, growl: 36, growlD: 0.85, vel: 0.14 * v, atk: 0.05, hold: 0.2 });
  }
  function wolfBark(t, out, p, v) { var f = rnd2(380, 450) * p; voice(t, out, { f0: f, f1: f * 0.55, dur: 0.17, v: 'a', fs: 1.05, rasp: 0.55, jit: 22, jitHz: 38, vel: 0.34 * v, atk: 0.006, hold: 0.03, dist: 3 }); }
  function wolfHowl(t, out, p, v) { var f = rnd2(360, 420) * p; voice(t, out, { f0: f * 0.8, fm: f * 1.5, f1: f * 1.1, dur: 1.5, v: 'o', fs: 1.0, q: 0.9, jit: 7, jitHz: 5.5, rasp: 0.12, vel: 0.26 * v, atk: 0.25, hold: 0.45, wet: 0.45 }); }
  function wolfYelp(t, out, p, v) { voice(t, out, { f0: 700 * p, f1: 300 * p, dur: 0.24, v: 'a', fs: 1.1, jit: 40, jitHz: 30, rasp: 0.3, vel: 0.28 * v, atk: 0.008 }); voice(t + 0.17, out, { f0: 520 * p, f1: 240 * p, dur: 0.2, v: 'a', fs: 1.1, rasp: 0.3, vel: 0.2 * v, atk: 0.008 }); }

  /* ---- impacts & metal ---- */
  function shieldThud(t, out, p, v) {                                   // wood/leather boom + rim clink
    drop('sine', 150 * p, 52, t, 0.16, 0.5 * v, out, 0.002, 0.06); sweep('pink', 'lowpass', 900, 160, 0.8, t, 0.12, 0.32 * v, out, 0.001);
    sweep('white', 'bandpass', 1500, 800, 2.5, t, 0.05, 0.12 * v, out, 0.001); fmBell(t, out, 480 * p, 1.7, 1.2, 0.06 * v, 0.14);
  }
  function armorClank(t, out, p, v) {                                   // chain-and-plate rattle: staggered micro-clanks
    var n = 4 + ((Math.random() * 3) | 0), i, tt = t;
    for (i = 0; i < n; i++) {
      tt += rnd2(0.012, 0.045); sweep('white', 'highpass', rnd2(1800, 3600), 6000, 0.8, tt, 0.045, 0.14 * v, out, 0.0006);
      fmBell(tt, out, rnd2(520, 1500) * p, rnd2(1.6, 4.1), 2.2, 0.075 * v, rnd2(0.06, 0.16));
    }
    drop('triangle', 170 * p, 80, t, 0.07, 0.25 * v, out, 0.001);
  }
  function boneRattle(t, out, p, v) {
    var n = 7, i, tt = t; for (i = 0; i < n; i++) { tt += rnd2(0.015, 0.05); sweep('white', 'bandpass', rnd2(2200, 4200), 1800, 4, tt, 0.03, 0.17 * v, out, 0.0006); fmBell(tt, out, rnd2(1100, 2100) * p, 2.3, 1.2, 0.05 * v, 0.05); }
    drop('sine', 220 * p, 90, t + 0.05, 0.1, 0.18 * v, out);
  }
  function stomp(t, out, p, v) {                                        // giant footfall: sub drop + dirt rumble + pebble scatter
    drop('sine', 82 * p, 26, t, 0.26, 0.95 * v, out, 0.003, 0.2); var g = sweep('brown', 'lowpass', 600, 60, 0.7, t, 0.4, 0.8 * v, out, 0.003); wet(g, 0.3);
    sweep('pink', 'bandpass', 1900, 450, 1.0, t + 0.015, 0.15, 0.16 * v, out, 0.004);
    for (var i = 0; i < 4; i++) sweep('white', 'bandpass', rnd2(900, 2400), 500, 3, t + 0.08 + Math.random() * 0.3, 0.03, 0.05 * v, out, 0.0006);
  }
  function bossRoar(t, out, p, v) {                                     // sub rumble + distorted formant growl + upper snarl
    var g = sweep('brown', 'lowpass', 180, 70, 0.7, t, 1.6, 1.0 * v, out, 0.25, 0.5); wet(g, 0.3);
    drop('sine', 48 * p, 22, t, 1.7, 0.85 * v, out, 0.12, 0.3);
    voice(t, out, { f0: 64 * p, f1: 34 * p, fm: 74 * p, dur: 1.8, v: 'a', fs: 0.72, q: 0.8, jit: 9, jitHz: 17, rasp: 0.55, dist: 32, growl: 19, growlD: 0.75, vel: 0.5 * v, atk: 0.14, hold: 0.7, wet: 0.35, gain: 4 });
    voice(t + 0.02, out, { f0: 125 * p, f1: 72 * p, fm: 150 * p, dur: 1.5, v: 'o', fs: 0.85, rasp: 0.5, dist: 14, growl: 24, growlD: 0.7, vel: 0.28 * v, atk: 0.1, hold: 0.5, wet: 0.3 });
  }
  function crystalCrackle(t, out, p, v, n) {                            // glass-like micro-pings + noise ticks
    var tt = t + 0.008, i; for (i = 0; i < (n || 10); i++) {
      tt += rnd2(0.01, 0.034); var g = fmBell(tt, out, rnd2(2200, 6400) * p, rnd2(1.4, 3.6), 3, (0.05 + Math.random() * 0.06) * v, rnd2(0.03, 0.11));
      sweep('white', 'highpass', 6000, 9500, 0.7, tt, 0.012, 0.05 * v, out, 0.0004); if (i % 4 === 0) wet(g, 0.5);
    }
  }

  var FX = {
    /* ------------------------------ ARCHERS ------------------------------ */
    bow: function (t, out, p) {            // taut-string twang + limb knock + air whoosh of the shaft leaving
      var f = rnd2(150, 188) * p;
      var o = I.osc('triangle', f * 1.06, t, 0.5), og = I.gain(0.0001); o.frequency.exponentialRampToValueAtTime(f, t + 0.07); I.env(og, t, 0.001, 0.34, 0, 0.36); wire(o, og, out);
      [[2.01, 0.16, 0.24], [3.02, 0.09, 0.15], [4.98, 0.05, 0.09]].forEach(function (h) { var q = I.osc('sine', f * h[0], t, 0.4), qg = I.gain(0.0001); I.env(qg, t, 0.001, h[1], 0, h[2]); wire(q, qg, out); });
      pluckTo(40 + ((Math.random() * 7) | 0), t, 0.3, out, 'lute');
      sweep('white', 'bandpass', 720, 480, 7, t, 0.05, 0.3, out, 0.0006);                  // string slap on the bracer
      drop('sine', 96, 52, t, 0.08, 0.3, out, 0.002);                                       // limb knock
      sweep('white', 'bandpass', 1500 * p, 5400 * p, 1.4, t + 0.012, 0.11, 0.17, out, 0.02);  // arrow slicing air (rising)
      sweep('white', 'bandpass', 5200 * p, 2100 * p, 1.2, t + 0.13, 0.17, 0.08, out, 0.015);  // …and receding
    },
    arrow: function (t, out, p) {          // impact: wood "tok" or flesh thud + shaft quiver
      var flesh = Math.random() < 0.55;
      drop('sine', 205 * p, 60, t, 0.1, 0.42, out, 0.001); sweep('pink', 'lowpass', 1800, 280, 0.8, t, 0.08, 0.3, out, 0.001);
      if (flesh) sweep('pink', 'bandpass', 540, 250, 1.6, t + 0.01, 0.11, 0.22, out, 0.004);
      else { fmBell(t, out, 830 * p, 2.3, 1.5, 0.14, 0.08); sweep('white', 'bandpass', 1900, 1200, 3, t, 0.04, 0.2, out, 0.0008); }
      var q = I.osc('sine', 470 * p, t + 0.01, 0.2), qg = I.gain(0.0001); q.frequency.exponentialRampToValueAtTime(380 * p, t + 0.18); I.env(qg, t + 0.01, 0.002, 0.07, 0, 0.16); wire(q, qg, out);
    },
    /* --------------------------- MELEE / BARRACKS --------------------------- */
    sword: function (t, out, p) {          // inharmonic FM steel clash, metallic scrape, body knock — then a second glancing ring
      var base = rnd2(900, 1500) * p, g1 = fmBell(t, out, base, 3.51, 6, 0.2, 0.3); fmBell(t, out, base * 1.52, 5.43, 5, 0.12, 0.18); fmBell(t, out, base * 0.67, 2.76, 4, 0.1, 0.4); wet(g1, 0.3);
      sweep('white', 'highpass', 5000, 9500, 1.2, t, 0.12, 0.2, out, 0.001); sweep('white', 'bandpass', 3800, 7600, 5, t + 0.01, 0.14, 0.1, out, 0.01);  // scrape
      drop('triangle', 330 * p, 130, t, 0.05, 0.3, out, 0.001);
      var t2 = t + 0.08 + Math.random() * 0.02; fmBell(t2, out, base * rnd2(1.15, 1.4), 4.07, 4, 0.12, 0.22); sweep('white', 'highpass', 6000, 9000, 1, t2, 0.05, 0.1, out, 0.001);
    },
    hit: function (t, out, p) {            // brute strikes a soldier: shield thud + plate clank + grunt
      shieldThud(t, out, p, 0.85); armorClank(t + 0.01, out, p, 0.5); if (Math.random() < 0.65) orcGrunt(t + 0.02, out, p * 1.05, 0.5, false);
    },
    shield: function (t, out, p) { shieldThud(t, out, p, 1); },
    clank: function (t, out, p) { armorClank(t, out, p, 1); },
    shout: function (t, out, p) { humanShout(t, out, p, 1); },
    reinforce: function (t, out, p) {      // call to arms: horn + three soldiers shouting
      brass(57, t, 0.35, 0.18, out, 1800); brass(62, t + 0.16, 0.5, 0.18, out, 1900);
      humanShout(t + 0.05, out, p * 0.96, 0.8); humanShout(t + 0.11, out, p * 1.06, 0.7); humanShout(t + 0.17, out, p * 1.0, 0.75);
      [74, 78, 81, 86].forEach(function (m, i) { pluckTo(m, t + 0.2 + i * 0.06, 0.12, out, 'harp'); });
    },
    /* ----------------------------- MONSTERS ----------------------------- */
    goblin: function (t, out, p) { goblinCackle(t, out, p, 1); },
    orc: function (t, out, p) { orcGrunt(t, out, p, 1, true); },
    snarl: function (t, out, p) { wolfSnarl(t, out, p, 1); },
    bark: function (t, out, p) { wolfBark(t, out, p, 1); wolfBark(t + 0.21, out, p * 0.94, 0.85); },
    howl: function (t, out, p) { wolfHowl(t, out, p, 1); },
    rattle: function (t, out, p) { boneRattle(t, out, p, 1); },
    stomp: function (t, out, p) { stomp(t, out, p, 1); },
    roar: function (t, out, p) { bossRoar(t, out, p, 1); },
    death: function (t, out, p, o) {       // o.kind (goblin|orc|wolf|knight|skeleton|human) picks the voice; otherwise inferred
      var k = o && o.kind;
      if (!k) k = (o && o.vol != null && o.vol < 0.8) ? 'human' : ['goblin', 'goblin', 'orc', 'orc', 'wolf', 'knight', 'skeleton'][(Math.random() * 7) | 0];
      if (k === 'goblin') { goblinScreech(t, out, p, 1); drop('sine', 160, 60, t + 0.05, 0.12, 0.2, out); }
      else if (k === 'orc') { orcGrunt(t, out, p * 0.95, 1, true); shieldThud(t + 0.28, out, p * 0.8, 0.5); }
      else if (k === 'wolf') { wolfYelp(t, out, p, 1); }
      else if (k === 'knight') { orcGrunt(t, out, p * 1.1, 0.7, false); armorClank(t + 0.1, out, p * 0.8, 1); armorClank(t + 0.22, out, p * 0.7, 0.8); drop('sine', 120, 45, t + 0.15, 0.2, 0.4, out); }
      else if (k === 'skeleton') { boneRattle(t, out, p, 1.1); }
      else { humanCry(t, out, p, 1); sweep('pink', 'lowpass', 900, 200, 0.7, t + 0.3, 0.2, 0.12, out, 0.01); }
      sweep('pink', 'lowpass', 1200, 150, 0.7, t + 0.02, 0.22, 0.14, out, 0.004);
    },
    bossStinger: function (t, out, p) {    // arrival / phase change: earth-shaking roar, three heavy stomps, low brass & timpani
      bossRoar(t, out, p, 1); stomp(t + 0.55, out, p * 1.0, 1); stomp(t + 1.0, out, p * 0.94, 1.05); stomp(t + 1.45, out, p * 0.88, 1.1);
      timp(t, 0.7, 50, out, 1.2); brass(38, t, 1.8, 0.22, out, 800); brass(44, t + 0.1, 1.5, 0.16, out, 700);
      Audio.duck(2.6);
    },
    /* --------------------------- ARTILLERY & MAGIC --------------------------- */
    cannon: function (t, out, p) {         // chest-thump boom, sharp crack, lowpass dirt/debris tail
      drop('sine', 128 * p, 32, t, 0.55, 0.95, out, 0.002, 0.25); drop('triangle', 215 * p, 48, t, 0.16, 0.5, out, 0.001);
      var r = sweep('brown', 'lowpass', 1400, 90, 0.7, t, 0.95, 0.8, out, 0.003, 0.02); wet(r, 0.4);
      sweep('pink', 'lowpass', 2600, 160, 0.8, t + 0.03, 1.1, 0.32, out, 0.01, 0.05);
      sweep('white', 'highpass', 3500, 5200, 0.7, t, 0.06, 0.4, out, 0.0008);
      for (var i = 0; i < 7; i++) sweep('white', 'bandpass', rnd2(900, 2600), 450, 2, t + 0.12 + Math.random() * 0.7, 0.04, 0.05 + Math.random() * 0.05, out, 0.0006);
    },
    explosion: function (t, out, p) {      // sub boom + crumbling debris with long brown/pink tail
      drop('sine', 90 * p, 26, t, 0.6, 0.9, out, 0.004, 0.3);
      var r = sweep('brown', 'lowpass', 1300, 70, 0.7, t, 1.2, 0.8, out, 0.005, 0.05); wet(r, 0.45);
      sweep('pink', 'lowpass', 3200, 220, 0.9, t, 1.0, 0.3, out, 0.004, 0.03); sweep('white', 'highpass', 2800, 4200, 0.7, t, 0.05, 0.26, out, 0.001);
      for (var i = 0; i < 9; i++) sweep('white', 'bandpass', rnd2(700, 2800), 400, 2, t + 0.1 + Math.random() * 0.9, 0.04, 0.04 + Math.random() * 0.06, out, 0.0006);
    },
    arcane: function (t, out, p) {         // crystalline crackle + airy energy shimmer + soft body zap
      drop('sine', 1100 * p, 230, t, 0.13, 0.2, out, 0.002);
      crystalCrackle(t, out, p, 1, 8);
      var sh = sweep('white', 'bandpass', 3500 * p, 8800 * p, 3, t + 0.02, 0.45, 0.07, out, 0.09, 0.05); wet(sh, 0.5);
      [2093, 3136, 4186].forEach(function (f, i) { var g = fmBell(t + 0.04 + i * 0.05, out, f * p, 2.76, 1.2, 0.045, 0.36); wet(g, 0.6); });
    },
    hammer: function (t, out, p) {         // 3 carpenter strikes + clink of nails
      for (var i = 0; i < 3; i++) {
        var tt = t + i * 0.13 + rnd2(0, 0.012);
        woodKnock(tt, out, 0.4 - i * 0.05, 230 * p * (1 + i * 0.05));
        metalRing(tt, out, 2100 * p, 0.05, 0.1);
      }
    },
    coin: function (t, out, p) {
      [1568, 2093].forEach(function (f, i) {
        var tt = t + i * 0.065, o = I.osc('square', f * p, tt, 0.4), lp = I.filt('lowpass', 5200, 0.5), g = I.gain(0.0001);
        I.env(g, tt, 0.002, 0.09, 0.0, i ? 0.3 : 0.12); o.connect(lp); lp.connect(g); g.connect(out);
        var s = I.osc('sine', f * 2 * p, tt, 0.4), sg = I.gain(0.0001); I.env(sg, tt, 0.002, 0.05, 0, 0.22); s.connect(sg); sg.connect(out);
      });
    },
    horn: function (t, out) {              // wave war-horn: two stacked blasts
      brass(50, t, 1.0, 0.42, out, 1500); brass(57, t, 1.0, 0.3, out, 1400); brass(62, t, 0.95, 0.16, out, 1300);
      brass(50, t + 1.15, 1.2, 0.4, out, 1600); brass(57, t + 1.15, 1.2, 0.3, out, 1500); brass(66, t + 1.15, 1.1, 0.14, out, 1400);
      Audio.duck(2.6);
    },
    victory: function (t, out) {
      [[62, 0, 0.14], [62, 0.17, 0.14], [62, 0.34, 0.14], [66, 0.52, 0.3], [69, 0.9, 0.3], [74, 1.28, 0.3]].forEach(function (n) { brass(n[0], t + n[1], n[2], 0.3, out, 2600); brass(n[0] - 12, t + n[1], n[2], 0.14, out, 1400); });
      [62, 66, 69, 74, 78].forEach(function (m, i) { brass(m, t + 1.7, 1.9, 0.19 - i * 0.015, out, 2300); });
      for (var i = 0; i < 6; i++) timp(t + i * 0.09, 0.3 + i * 0.05, 90, out, 0.25);
      timp(t + 1.7, 0.6, 70, out, 1.0);
      [86, 90, 93, 98, 93, 98].forEach(function (m, i) { pluckTo(m, t + 1.8 + i * 0.11, 0.18, out, 'harp'); });
      Audio.duck(5);
    },
    defeat: function (t, out) {
      [[62, 0, 0.5], [60, 0.6, 0.5], [57, 1.2, 0.6], [50, 1.9, 2.0]].forEach(function (n) { brass(n[0], t + n[1], n[2], 0.26, out, 900); brass(n[0] - 12, t + n[1], n[2], 0.2, out, 700); });
      [50, 53, 57].forEach(function (m) { brass(m, t + 1.9, 2.0, 0.14, out, 700); });
      timp(t, 0.5, 70, out, 0.9); timp(t + 0.6, 0.45, 64, out, 0.9); timp(t + 1.2, 0.45, 58, out, 1.0); timp(t + 1.9, 0.7, 48, out, 1.8);
      Audio.duck(5);
    },
    click: function (t, out, p) {          // carved-wood UI tick
      woodKnock(t, out, 0.34, 720 * p);
    },
    select: function (t, out, p) { woodKnock(t, out, 0.22, 980 * p); pluckTo(79, t, 0.12, out, 'lute'); },
    error: function (t, out) {
      var o = I.osc('square', 118, t, 0.25), lp = I.filt('lowpass', 520, 0.7), g = I.gain(0.0001);
      I.env(g, t, 0.005, 0.2, 0.08, 0.12); o.connect(lp); lp.connect(g); g.connect(out);
      var o2 = I.osc('square', 98, t + 0.1, 0.2), g2 = I.gain(0.0001); I.env(g2, t + 0.1, 0.005, 0.18, 0.06, 0.1); o2.connect(lp); lp.connect(g2); g2.connect(out);
    },
    build: function (t, out, p) { FX.hammer(t, out, p); FX.hammer(t + 0.45, out, p * 1.04); pluckTo(74, t + 0.95, 0.25, out, 'harp'); pluckTo(81, t + 1.03, 0.22, out, 'harp'); },
    upgrade: function (t, out) { [62, 66, 69, 74, 78].forEach(function (m, i) { pluckTo(m + 12, t + i * 0.07, 0.24, out, 'harp'); }); FX.coin(t + 0.3, out, 1); },
    sell: function (t, out) { FX.coin(t, out, 1); FX.coin(t + 0.12, out, 0.84); FX.coin(t + 0.24, out, 0.7); },
    star: function (t, out, p) { pluckTo(86, t, 0.28, out, 'harp'); pluckTo(93, t + 0.07, 0.2, out, 'harp'); metalRing(t, out, 2600 * p, 0.05, 0.4); },
    lifeLost: function (t, out) {
      timp(t, 0.6, 62, out, 0.7); metalRing(t, out, 330, 0.22, 0.9); metalRing(t + 0.01, out, 247, 0.16, 1.1);
    },
    fire: function (t, out) {              // Rain of Fire: rumble + falling meteors
      var n = I.noiseNode(t, 1.2), lp = I.filt('lowpass', 500, 0.7), g = I.gain(0.0001); I.env(g, t, 0.15, 0.4, 0.5, 0.6); n.connect(lp); lp.connect(g); g.connect(out);
      for (var i = 0; i < 6; i++) {
        var tt = t + 0.05 + i * rnd2(0.07, 0.13), nn = I.noiseNode(tt, 0.3), bp = I.filt('bandpass', rnd2(1500, 3000), 1.2), bg = I.gain(0.0001);
        bp.frequency.exponentialRampToValueAtTime(300, tt + 0.28); I.env(bg, tt, 0.02, 0.16, 0.0, 0.25); nn.connect(bp); bp.connect(bg); bg.connect(out);
        timp(tt + 0.28, 0.28, rnd2(55, 80), out, 0.3);
      }
    },
    whoosh: function (t, out, p) {
      var n = I.noiseNode(t, 0.3), bp = I.filt('bandpass', 500 * p, 0.8), g = I.gain(0.0001);
      bp.frequency.exponentialRampToValueAtTime(2200 * p, t + 0.2); I.env(g, t, 0.08, 0.12, 0.0, 0.14); n.connect(bp); bp.connect(g); g.connect(out);
    }
  };
  var ALIAS = { ui: 'click', wood: 'click', clash: 'sword', melee: 'sword', magic: 'arcane', zap: 'arcane', boom: 'cannon', gold: 'coin',
    wave: 'horn', warhorn: 'horn', win: 'victory', lose: 'defeat', rain: 'fire', spell: 'fire', place: 'build', dying: 'death', thunk: 'arrow', block: 'shield', armor: 'clank', warcry: 'shout', cackle: 'goblin', grunt: 'orc', growl: 'snarl', boss: 'roar', footstep: 'stomp', bones: 'rattle' };
  var GAP = { bow: 0.05, arrow: 0.05, sword: 0.07, hit: 0.045, arcane: 0.07, cannon: 0.09, explosion: 0.08, hammer: 0.15, coin: 0.055, click: 0.03,
    death: 0.05, whoosh: 0.05, select: 0.03, star: 0.08, shield: 0.06, clank: 0.06, shout: 0.12, goblin: 0.2, orc: 0.2, snarl: 0.2, bark: 0.2, howl: 0.5, rattle: 0.08, stomp: 0.25, roar: 1.0, reinforce: 0.3, bossStinger: 0.8 };
  var last = {}, lastAny = 0;

  Audio.sfx = function (name, o) {
    if (sfxOff()) return;                                                   // SFX off: bail out before any node is created
    var c = C(); if (!c || !Audio.isUnlocked()) return;
    name = ALIAS[name] || name; var fn = FX[name]; if (!fn) return;
    o = o || {}; var now = c.currentTime, gap = GAP[name] || 0.03;
    if (c.state !== 'running' || now - (last[name] || 0) < gap || now - lastAny < 0.006) return;
    last[name] = lastAny = now;
    var g = I.gain(o.vol == null ? 1 : o.vol), pan = o.x != null ? I.clamp((o.x - 640) / 640 * 0.8, -0.8, 0.8) : 0;
    if (pan && c.createStereoPanner) { var sp = c.createStereoPanner(); sp.pan.value = pan; g.connect(sp); sp.connect(I.sfxBus); } else g.connect(I.sfxBus);
    fn(now + 0.004, g, o.pitch || rnd2(0.94, 1.06), o);
  };
  Audio.sfxNames = Object.keys(FX);

  /* keep the engine in sync with the signed-in profile's saved audio settings */
  if (KTD.Storage && KTD.Storage.on) {
    KTD.Storage.on(function (type) {
      if (type === 'login' || type === 'audio' || type === 'import') {
        var d = KTD.Storage.get(); if (d && d.audio) Audio.applySettings(d.audio);
      }
    });
  }
})();
