/* ==========================================================================
   storage.js — Profiles, login, persistence, export / import
   Exposes: window.KTD.Storage
   - Accounts live in localStorage:  ktd.v1.users          (registry + salted hashes)
                                     ktd.v1.save.<name>    (per-profile progress)
                                     ktd.v1.last           (last signed-in name, for quick-select)
   - Passwords are salted + stretched with a small pure-JS hash. This is a *local*
     convenience lock (keeps siblings out of your save), not network-grade security.
   - Falls back to an in-memory store if localStorage is blocked (private mode, etc.).
   ========================================================================== */
(function () {
  'use strict';
  var KTD = window.KTD = window.KTD || {};

  var VERSION = 1;
  var NS = 'ktd.v1.';
  var DIFFS = ['casual', 'normal', 'veteran'];
  var GUEST = '__guest__';

  /* ---------- safe storage wrapper ---------- */
  var mem = {};
  var ls = (function () {
    try { var k = '__ktd_probe__'; window.localStorage.setItem(k, '1'); window.localStorage.removeItem(k); return window.localStorage; }
    catch (e) { return null; }
  })();
  var store = {
    persistent: !!ls,
    get: function (k) { try { return ls ? ls.getItem(NS + k) : (k in mem ? mem[k] : null); } catch (e) { return mem[k] || null; } },
    set: function (k, v) { try { if (ls) ls.setItem(NS + k, v); else mem[k] = v; return true; } catch (e) { mem[k] = v; return false; } },
    del: function (k) { try { if (ls) ls.removeItem(NS + k); delete mem[k]; } catch (e) { delete mem[k]; } }
  };
  function readJSON(k, fb) { var s = store.get(k); if (!s) return fb; try { return JSON.parse(s); } catch (e) { return fb; } }
  function writeJSON(k, o) { return store.set(k, JSON.stringify(o)); }

  /* ---------- small helpers ---------- */
  function cyrb53(str, seed) { // fast, well-distributed 53-bit hash
    var h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
    for (var i = 0, ch; i < str.length; i++) {
      ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0));
  }
  function hashPass(pass, salt) {
    var out = salt + '|' + pass;
    for (var i = 0; i < 2500; i++) out = cyrb53(out, i & 7).toString(36) + salt.charAt(i % salt.length);
    return cyrb53(out, 99).toString(36) + cyrb53(out + salt, 7).toString(36);
  }
  function makeSalt() {
    var s = '';
    try { var a = new Uint8Array(8); (window.crypto || window.msCrypto).getRandomValues(a); for (var i = 0; i < a.length; i++) s += a[i].toString(16); }
    catch (e) { s = Math.random().toString(16).slice(2) + Date.now().toString(16); }
    return s;
  }
  function keyOf(name) { return String(name).trim().toLowerCase(); }
  function cleanName(name) { return String(name || '').replace(/[^\w \-'.]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function now() { return Date.now(); }
  function copy(o) { return JSON.parse(JSON.stringify(o)); }

  /* ---------- default per-profile data ---------- */
  function defaultSave(displayName) {
    return {
      version: VERSION,
      name: displayName,
      created: now(),
      updated: now(),
      /* levels[levelId] = { stars:{casual:0..3, normal:0..3, veteran:0..3}, best:{casual:score,...}, plays:n } */
      levels: {},
      /* difficulty badges: earned when a level is cleared with 3 stars on that mode, or 25/25 cleared */
      badges: { casual: 0, normal: 0, veteran: 0, perfectCasual: false, perfectNormal: false, perfectVeteran: false },
      admin: { on: false, stars: 0, unlockAll: false },   // developer panel state (code 2005 in Settings)
      upgrades: {},            // upgradeId -> rank
      achievements: {},        // achievementId -> unlockTimestamp
      eggs: {},                // hidden map Easter Eggs found per region (purely cosmetic; only feeds two achievements)
      seenEnemies: {},         // every enemy / boss id met in battle, ever (feeds the Codex Bestiary and the in-level 'New Foe' badge)
      heroes: { equipped: 'valerius', xp: {}, seen: {} },   // playable heroes: equipped id, career xp per hero, unlock toasts already shown
      fusions: {},             // discovered Tier-4.5 hybrids ('tempest'…) and Paragons ('p:archer'…): permanent Codex unlocks
      unbound: false,          // 'Unbound Mastery' endgame unlock (100% completion), kept forever once earned
      seenIntroLore: false,    // the illustrated campaign prologue has been shown
      seenOutroLore: false,    // the illustrated finale epilogue has been shown
      achSeen: {},             // achievementId -> 1 once the player has looked at it in the hall (drives the map notification dot)
      stats: { kills: 0, bosses: 0, gold: 0, towers: 0, spells: 0, wavesCalled: 0, plays: 0, wins: 0, playTime: 0,
               tier4: 0, stormBuilt: 0, quakeBuilt: 0, crossbowBuilt: 0, barbarianBuilt: 0, flawless: 0, veteranWins: 0, ironWins: 0, heroicWins: 0, lastStand: 0, richest: 0, fusions: 0, paragons: 0, paraDeg: 0, paraActive: 0, heroMax: 0 },
      audio: { music: 0.6, sfx: 0.8, muted: false },
      settings: { difficulty: 'normal', highFx: true }
    };
  }

  /* Repair / migrate anything loaded or imported so the game never sees a malformed object. */
  function sanitizeSave(raw, displayName) {
    var d = defaultSave(displayName || (raw && raw.name) || 'Hero');
    if (!raw || typeof raw !== 'object') return d;
    d.name = cleanName(raw.name) || d.name;
    d.created = +raw.created || d.created;
    d.updated = +raw.updated || d.updated;
    if (raw.levels && typeof raw.levels === 'object') {
      Object.keys(raw.levels).forEach(function (id) {
        var L = raw.levels[id]; if (!L || typeof L !== 'object') return;
        var o = { stars: { casual: 0, normal: 0, veteran: 0 }, best: { casual: 0, normal: 0, veteran: 0 }, plays: +L.plays || 0 };
        DIFFS.forEach(function (df) {
          o.stars[df] = clamp(Math.floor(+(L.stars && L.stars[df]) || 0), 0, 3);
          o.best[df] = Math.max(0, Math.floor(+(L.best && L.best[df]) || 0));
        });
        d.levels[String(id).slice(0, 24)] = o;
      });
    }
    if (raw.badges && typeof raw.badges === 'object') {
      DIFFS.forEach(function (df) {
        d.badges[df] = clamp(Math.floor(+raw.badges[df] || 0), 0, 99);
        d.badges['perfect' + df.charAt(0).toUpperCase() + df.slice(1)] = !!raw.badges['perfect' + df.charAt(0).toUpperCase() + df.slice(1)];
      });
    }
    if (raw.admin && typeof raw.admin === 'object') d.admin = { on: false, stars: clamp(Math.floor(+raw.admin.stars || 0), 0, 99999), unlockAll: !!raw.admin.unlockAll };
    if (raw.upgrades && typeof raw.upgrades === 'object')
      Object.keys(raw.upgrades).forEach(function (k) { var r = clamp(Math.floor(+raw.upgrades[k] || 0), 0, 9); if (r > 0) d.upgrades[String(k).slice(0, 40)] = r; });
    if (raw.achievements && typeof raw.achievements === 'object')
      Object.keys(raw.achievements).forEach(function (k) { if (raw.achievements[k]) d.achievements[String(k).slice(0, 40)] = +raw.achievements[k] || now(); });
    if (raw.fusions && typeof raw.fusions === 'object') Object.keys(raw.fusions).forEach(function (k) { if (raw.fusions[k] && /^(p:)?[a-z]{3,12}$/.test(k)) d.fusions[k] = 1; });
    if (raw.seenEnemies && typeof raw.seenEnemies === 'object') Object.keys(raw.seenEnemies).forEach(function (k) { if (raw.seenEnemies[k] && /^[A-Za-z0-9_]{2,32}$/.test(k)) d.seenEnemies[k] = 1; });
    if (raw.eggs && typeof raw.eggs === 'object') ['grassland', 'autumn', 'tundra', 'volcano', 'citadel'].forEach(function (k) { if (raw.eggs[k]) d.eggs[k] = 1; });
    if (raw.heroes && typeof raw.heroes === 'object') { var rh = raw.heroes, HM = { aldric: 'valerius', vespera: 'sylphie', solarius: 'malakor' }, HID = ['valerius', 'sylphie', 'malakor', 'kaelen']; Object.keys(rh.xp || {}).forEach(function (k0) { var k = HM[k0] || k0, v = +rh.xp[k0]; if (HID.indexOf(k) >= 0 && v > 0) d.heroes.xp[k] = Math.max(d.heroes.xp[k] || 0, Math.min(1e6, Math.floor(v))); }); Object.keys(rh.seen || {}).forEach(function (k0) { var k = HM[k0] || k0; if (HID.indexOf(k) >= 0 && rh.seen[k0]) d.heroes.seen[k] = 1; }); var eq0 = HM[rh.equipped] || rh.equipped; if (HID.indexOf(eq0) >= 0) d.heroes.equipped = eq0; }
    d.unbound = raw.unbound === true;
    d.seenIntroLore = raw.seenIntroLore === true; d.seenOutroLore = raw.seenOutroLore === true;
    if (raw.achSeen && typeof raw.achSeen === 'object') Object.keys(raw.achSeen).forEach(function (k) { if (raw.achSeen[k]) d.achSeen[String(k).slice(0, 40)] = 1; });
    else Object.keys(d.achievements).forEach(function (k) { d.achSeen[k] = 1; });   // saves from before the hall redesign: nothing is 'new'
    if (raw.stats && typeof raw.stats === 'object')
      Object.keys(d.stats).forEach(function (k) { d.stats[k] = Math.max(0, +raw.stats[k] || 0); });
    if (raw.audio && typeof raw.audio === 'object') {
      d.audio.music = clamp(+raw.audio.music, 0, 1); if (isNaN(d.audio.music)) d.audio.music = 0.6;
      d.audio.sfx = clamp(+raw.audio.sfx, 0, 1); if (isNaN(d.audio.sfx)) d.audio.sfx = 0.8;
      d.audio.muted = !!raw.audio.muted;
    }
    if (raw.settings && typeof raw.settings === 'object') {
      d.settings.difficulty = DIFFS.indexOf(raw.settings.difficulty) >= 0 ? raw.settings.difficulty : 'normal';
      d.settings.highFx = raw.settings.highFx !== false;
    }
    return d;
  }

  /* ---------- state ---------- */
  var current = null;          // { key, name, guest }
  var data = null;             // active save object
  var listeners = [];
  function emit(type, payload) { listeners.slice().forEach(function (fn) { try { fn(type, payload); } catch (e) { console.error(e); } }); }

  function users() { return readJSON('users', {}); }
  function saveUsers(u) { return writeJSON('users', u); }

  var saveTimer = null;
  function flush() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    if (!current || current.guest || !data) return;
    data.updated = now();
    writeJSON('save.' + current.key, data);
  }
  function queueSave() { if (saveTimer) clearTimeout(saveTimer); saveTimer = setTimeout(flush, 400); }
  window.addEventListener('pagehide', flush);
  window.addEventListener('beforeunload', flush);
  document.addEventListener('visibilitychange', function () { if (document.hidden) flush(); });

  /* ---------- star accounting ---------- */
  /* achievements pay upgrade stars: derived from what is unlocked, so it can never double-credit and old saves are credited retroactively */
  function achievementStars() {
    var t = 0, list = (KTD.CONFIG && KTD.CONFIG.ACHIEVEMENTS) || []; if (!data) return 0;
    list.forEach(function (a) { if (data.achievements[a.id]) t += a.reward || 0; }); return t;
  }
  /* first-discovery rewards for fusions: +1 upgrade star per hybrid, +2 per Paragon (derived from what is discovered, so it never double-credits) */
  function fusionStars() { var t = 0; if (!data) return 0; Object.keys(data.fusions).forEach(function (k) { t += k.indexOf('p:') === 0 ? 2 : 1; }); return t; }
  function levelStarsEarned() {
    var t = 0; if (!data) return 0;
    Object.keys(data.levels).forEach(function (id) { var L = data.levels[id]; DIFFS.forEach(function (df) { t += L.stars[df] || 0; }); });
    return t;
  }
  function totalStarsEarned() {
    var t = 0; if (!data) return 0;
    t += (data.admin && data.admin.stars) || 0; t += achievementStars() + fusionStars();
    Object.keys(data.levels).forEach(function (id) {
      var L = data.levels[id]; DIFFS.forEach(function (df) { t += L.stars[df] || 0; });
    });
    return t;
  }
  /* Upgrade costs come from KTD.CONFIG.GLOBAL_UPGRADES if config.js is loaded (Step 2). */
  function upgradeDefs() {
    var c = KTD.CONFIG && (KTD.CONFIG.GLOBAL_UPGRADES || KTD.CONFIG.UPGRADES);
    if (!c) return {};
    var map = {};
    (Array.isArray(c) ? c : Object.keys(c).map(function (k) { return c[k]; })).forEach(function (branch) {
      (branch.nodes || branch.upgrades || []).forEach(function (n) { map[n.id] = n; });
    });
    return map;
  }
  function costOf(def, rank) { // cost for buying the *next* rank (rank is current rank)
    if (!def) return 1;
    if (Array.isArray(def.cost)) return def.cost[Math.min(rank, def.cost.length - 1)];
    return (def.cost || 1) + rank * (def.costStep || 0);
  }
  function starsSpent() {
    var defs = upgradeDefs(), spent = 0;
    Object.keys(data.upgrades).forEach(function (id) {
      for (var r = 0; r < data.upgrades[id]; r++) spent += costOf(defs[id], r);
    });
    return spent;
  }

  /* ---------- badge recompute ---------- */
  function recomputeBadges() {
    var total = (KTD.LEVELS && KTD.LEVELS.length) || 25;
    DIFFS.forEach(function (df) {
      var cleared = 0, perfect = 0;
      Object.keys(data.levels).forEach(function (id) {
        var s = data.levels[id].stars[df];
        if (s > 0) cleared++; if (s === 3) perfect++;
      });
      data.badges[df] = cleared;
      data.badges['perfect' + df.charAt(0).toUpperCase() + df.slice(1)] = perfect >= total;
    });
  }

  /* ---------- export / import ---------- */
  function checksum(str) { return cyrb53(str, 1337).toString(36); }
  function b64enc(str) { return btoa(unescape(encodeURIComponent(str))); }
  function b64dec(str) { return decodeURIComponent(escape(atob(str))); }

  function buildExport(key) {
    var u = users()[key];
    var save = key === current.key ? data : readJSON('save.' + key, null);
    if (!save) throw new Error('Nothing to export.');
    var payload = { game: 'bastionsiege', version: VERSION, exported: new Date().toISOString(), account: u ? { name: u.name, salt: u.salt, hash: u.hash } : null, save: save };
    var body = JSON.stringify(payload);
    return { game: payload.game, version: VERSION, check: checksum(body), body: payload };
  }

  /* Merge: never lose progress — max stars/scores, union achievements, max upgrade rank. */
  function mergeSaves(a, b) {
    var out = copy(a);
    Object.keys(b.levels).forEach(function (id) {
      var o = out.levels[id] || (out.levels[id] = { stars: { casual: 0, normal: 0, veteran: 0 }, best: { casual: 0, normal: 0, veteran: 0 }, plays: 0 });
      DIFFS.forEach(function (df) { o.stars[df] = Math.max(o.stars[df], b.levels[id].stars[df]); o.best[df] = Math.max(o.best[df], b.levels[id].best[df]); });
      o.plays = Math.max(o.plays, b.levels[id].plays);
    });
    Object.keys(b.upgrades).forEach(function (k) { out.upgrades[k] = Math.max(out.upgrades[k] || 0, b.upgrades[k]); });
    Object.keys(b.achievements).forEach(function (k) { out.achievements[k] = Math.min(out.achievements[k] || Infinity, b.achievements[k]); });
    out.heroes = out.heroes || { equipped: 'valerius', xp: {}, seen: {} }; var bh = b.heroes || {}; Object.keys(bh.xp || {}).forEach(function (k) { out.heroes.xp[k] = Math.max(out.heroes.xp[k] || 0, bh.xp[k]); }); Object.keys(bh.seen || {}).forEach(function (k) { out.heroes.seen[k] = 1; });
    out.eggs = out.eggs || {}; Object.keys(b.eggs || {}).forEach(function (k) { out.eggs[k] = 1; });
    out.seenEnemies = out.seenEnemies || {}; Object.keys(b.seenEnemies || {}).forEach(function (k) { out.seenEnemies[k] = 1; });
    Object.keys(b.fusions || {}).forEach(function (k) { out.fusions[k] = 1; }); out.unbound = !!(out.unbound || b.unbound);
    Object.keys(out.stats).forEach(function (k) { out.stats[k] = Math.max(out.stats[k], b.stats[k]); });
    return out;
  }

  /* ---------- PUBLIC API ---------- */
  var Storage = KTD.Storage = {
    DIFFICULTIES: DIFFS,
    isPersistent: function () { return store.persistent; },
    on: function (fn) { listeners.push(fn); return function () { listeners = listeners.filter(function (f) { return f !== fn; }); }; },

    /* ----- profiles ----- */
    listProfiles: function () {
      var u = users(), last = store.get('last');
      return Object.keys(u).map(function (k) {
        var s = readJSON('save.' + k, null) || {};
        var stars = 0; Object.keys(s.levels || {}).forEach(function (id) { DIFFS.forEach(function (df) { stars += (s.levels[id].stars && s.levels[id].stars[df]) || 0; }); });
        return { key: k, name: u[k].name, stars: stars, lastLogin: u[k].lastLogin || 0, isLast: k === last };
      }).sort(function (a, b) { return b.lastLogin - a.lastLogin; });
    },
    validateName: function (name) {
      var n = cleanName(name);
      if (n.length < 2) return 'Name must be at least 2 characters.';
      if (keyOf(n) === GUEST) return 'That name is reserved.';
      return null;
    },
    register: function (name, pass) {
      var err = Storage.validateName(name); if (err) return { ok: false, error: err };
      if (String(pass || '').length < 3) return { ok: false, error: 'Password must be at least 3 characters.' };
      var n = cleanName(name), k = keyOf(n), u = users();
      if (u[k]) return { ok: false, error: 'That hero already exists. Sign in instead.' };
      var salt = makeSalt();
      u[k] = { name: n, salt: salt, hash: hashPass(pass, salt), created: now(), lastLogin: now() };
      if (!saveUsers(u) && store.persistent) return { ok: false, error: 'Could not write to storage (full or blocked).' };
      writeJSON('save.' + k, defaultSave(n));
      return Storage.login(n, pass);
    },
    login: function (name, pass) {
      var k = keyOf(name), u = users(), rec = u[k];
      if (!rec) return { ok: false, error: 'No hero with that name.' };
      if (hashPass(String(pass || ''), rec.salt) !== rec.hash) return { ok: false, error: 'Wrong password.' };
      flush();
      rec.lastLogin = now(); saveUsers(u); store.set('last', k);
      current = { key: k, name: rec.name, guest: false };
      data = sanitizeSave(readJSON('save.' + k, null), rec.name);
      recomputeBadges();
      emit('login', current);
      return { ok: true, profile: current };
    },
    /* Quick-select: sign in an existing account. If it has an empty password, no prompt needed. */
    needsPassword: function (key) { var r = users()[key]; return !!r; },
    loginGuest: function () {
      flush();
      current = { key: GUEST, name: 'Guest', guest: true };
      data = defaultSave('Guest');
      emit('login', current);
      return { ok: true, profile: current };
    },
    logout: function () {
      flush();
      var was = current; current = null; data = null;
      emit('logout', was);
    },
    deleteProfile: function (key, pass) {
      var u = users(), rec = u[key]; if (!rec) return { ok: false, error: 'Unknown hero.' };
      if (hashPass(String(pass || ''), rec.salt) !== rec.hash) return { ok: false, error: 'Wrong password.' };
      delete u[key]; saveUsers(u); store.del('save.' + key);
      if (store.get('last') === key) store.del('last');
      if (current && current.key === key) { current = null; data = null; emit('logout', null); }
      return { ok: true };
    },
    current: function () { return current; },
    isLoggedIn: function () { return !!current; },
    lastProfileKey: function () { return store.get('last'); },
    get: function () { return data; },

    /* ----- progress ----- */
    getLevel: function (id) { return (data && data.levels[id]) || null; },
    getStars: function (id, diff) { var L = data && data.levels[id]; return L ? (L.stars[diff] || 0) : 0; },
    /* highest difficulty cleared on a level: 'veteran' > 'normal' > 'casual' > null. Star records only ever ratchet up (Math.max in recordResult),
       so clearing a harder difficulty upgrades this and nothing can downgrade an earned rank. */
    bestDifficulty: function (id) { var L = data && data.levels[id]; if (!L) return null; for (var i = DIFFS.length - 1; i >= 0; i--) if ((L.stars[DIFFS[i]] || 0) > 0) return DIFFS[i]; return null; },
    isLevelCleared: function (id) { var L = data && data.levels[id]; return !!L && DIFFS.some(function (d) { return L.stars[d] > 0; }); },
    /* Returns { improved, newStars, firstClear } */
    recordResult: function (id, diff, stars, score) {
      diff = DIFFS.indexOf(diff) >= 0 ? diff : 'normal';
      var L = data.levels[id] || (data.levels[id] = { stars: { casual: 0, normal: 0, veteran: 0 }, best: { casual: 0, normal: 0, veteran: 0 }, plays: 0 });
      var prev = L.stars[diff], first = !Storage.isLevelCleared(id) && stars > 0;
      L.plays++; data.stats.plays++;
      if (stars > 0) data.stats.wins++;
      L.stars[diff] = Math.max(prev, clamp(stars | 0, 0, 3));
      L.best[diff] = Math.max(L.best[diff], score | 0);
      recomputeBadges(); queueSave(); emit('progress', { id: id, diff: diff });
      return { improved: L.stars[diff] > prev, newStars: L.stars[diff] - prev, firstClear: first };
    },
    totalStars: totalStarsEarned, levelStars: levelStarsEarned, achievementStars: achievementStars,
    spentStars: function () { return data ? starsSpent() : 0; },
    availableStars: function () { return data ? Math.max(0, totalStarsEarned() - starsSpent()) : 0; },
    addStat: function (k, n) { if (data && k in data.stats) { data.stats[k] += (n || 1); queueSave(); } },
    setStatMax: function (k, n) { if (data && k in data.stats && n > data.stats[k]) { data.stats[k] = Math.floor(n); queueSave(); } },
    getStat: function (k) { return data ? data.stats[k] || 0 : 0; },
    badges: function () { return data ? data.badges : null; },

    /* ----- global upgrades ----- */
    getUpgradeRank: function (id) { return (data && data.upgrades[id]) || 0; },
    getUpgrades: function () { return data ? data.upgrades : {}; },
    buyUpgrade: function (id) {
      var def = upgradeDefs()[id]; if (!data) return { ok: false, error: 'Not signed in.' };
      if (!def) return { ok: false, error: 'Unknown upgrade.' };
      var rank = data.upgrades[id] || 0, max = def.maxRank || 1;
      if (rank >= max) return { ok: false, error: 'Already maxed.' };
      if (def.requires && !(data.upgrades[def.requires] > 0)) return { ok: false, error: 'Requires a previous upgrade.' };
      if (def.reqMax) { var pd = upgradeDefs()[def.requires]; if (pd && (data.upgrades[def.requires] || 0) < (pd.maxRank || 1)) return { ok: false, error: 'Master the upgrade above first.' }; }
      var cost = costOf(def, rank);
      if (Storage.availableStars() < cost) return { ok: false, error: 'Not enough stars.' };
      data.upgrades[id] = rank + 1; queueSave(); emit('upgrade', { id: id, rank: rank + 1 });
      return { ok: true, rank: rank + 1, cost: cost };
    },
    /* ----- admin / developer panel (unlocked with the secret code in Settings; persisted with the profile) ----- */
    isAdmin: function () { return !!(data && data.admin && data.admin.on); },
    setAdmin: function (on) { if (!data) return false; data.admin.on = !!on; queueSave(); emit('admin', { on: !!on }); return true; },
    addBonusStars: function (n) { if (!data) return; data.admin.stars = clamp(data.admin.stars + (n | 0), 0, 99999); queueSave(); emit('progress', { admin: true }); },
    isUnlockAll: function () { return !!(data && data.admin && data.admin.unlockAll); },
    unlockAllLevels: function () { if (!data) return; data.admin.unlockAll = true; queueSave(); emit('progress', { admin: true }); },
    clearAllVeteran: function () {
      if (!data) return; var n = (KTD.LEVELS && KTD.LEVELS.length) || 25;
      for (var id = 1; id <= n; id++) {
        var L = data.levels[id] || (data.levels[id] = { stars: { casual: 0, normal: 0, veteran: 0 }, best: { casual: 0, normal: 0, veteran: 0 }, plays: 0 });
        L.stars.veteran = 3; L.best.veteran = Math.max(L.best.veteran, 1000 + id * 100);
      }
      recomputeBadges(); queueSave(); emit('progress', { admin: true });
    },
    maxAllUpgrades: function () {
      if (!data) return; var defs = upgradeDefs(); Object.keys(defs).forEach(function (id) { data.upgrades[id] = defs[id].maxRank || 1; });
      queueSave(); emit('upgrade', { all: true });
    },
    refundAllUpgrades: function () { if (!data) return; data.upgrades = {}; queueSave(); emit('upgrade', { all: true }); },

    /* ----- achievements ----- */
    heroEquipped: function () { return data && data.heroes ? data.heroes.equipped : 'valerius'; },
    setHeroEquipped: function (id) { if (data && ['valerius', 'sylphie', 'malakor', 'kaelen'].indexOf(id) >= 0) { data.heroes.equipped = id; queueSave(); } },
    heroXp: function (id) { return data && data.heroes && data.heroes.xp[id] || 0; },
    addHeroXp: function (id, n) { if (!data || !(n > 0)) return; data.heroes.xp[id] = Math.min(1e6, (data.heroes.xp[id] || 0) + Math.floor(n)); queueSave(); },
    heroSeen: function (id) { return !!(data && data.heroes && data.heroes.seen[id]); },
    markHeroSeen: function (id) { if (data && data.heroes && !data.heroes.seen[id]) { data.heroes.seen[id] = 1; queueSave(); } },
    findEgg: function (id) { if (!data || !data.eggs || data.eggs[id] || ['grassland', 'autumn', 'tundra', 'volcano', 'citadel'].indexOf(id) < 0) return false; data.eggs[id] = 1; queueSave(); return true; },
    eggCount: function () { return data && data.eggs ? Object.keys(data.eggs).length : 0; },
    hasSeenEnemy: function (id) { return !!(data && data.seenEnemies && data.seenEnemies[id]); },
    seenEnemies: function () { var o = {}; if (data && data.seenEnemies) Object.keys(data.seenEnemies).forEach(function (k) { o[k] = 1; }); return o; },
    markEnemySeen: function (id) { if (!data || !id) return false; if (!data.seenEnemies) data.seenEnemies = {}; if (data.seenEnemies[id]) return false; data.seenEnemies[id] = 1; queueSave(); return true; },
    hasFusion: function (id) { return !!(data && data.fusions[id]); },
    fusionCount: function () { return data ? Object.keys(data.fusions).length : 0; },
    fusionStars: fusionStars,
    discoverFusion: function (id) { if (!data || data.fusions[id]) return false; data.fusions[id] = 1; queueSave(); emit('fusion', { id: id }); return true; },
    /* Unbound Mastery: every level cleared on Casual, Normal AND Veteran + every achievement. Permanent once earned; Admin Mode grants it for the session. */
    unboundMastery: function () { return !!(data && (data.unbound || (data.admin && data.admin.on) || Storage.isAdmin())); },
    checkUnbound: function () {
      if (!data || data.unbound) return false; var list = (KTD.CONFIG && KTD.CONFIG.ACHIEVEMENTS) || [], id;
      for (id = 1; id <= 25; id++) { var L = data.levels[id]; if (!L || !DIFFS.every(function (d) { return L.stars[d] > 0; })) return false; }
      if (!list.length || !list.every(function (a) { return a.post || data.achievements[a.id]; })) return false;
      data.unbound = true; queueSave(); emit('unbound', {}); return true;
    },
    hasAchievement: function (id) { return !!(data && data.achievements[id]); },
    unlockAchievement: function (id) {
      if (!data || data.achievements[id]) return false;
      data.achievements[id] = now(); queueSave(); emit('achievement', { id: id }); return true;
    },
    achievements: function () { return data ? data.achievements : {}; },
    loreSeen: function (kind) { return !!data && (kind === 'outro' ? data.seenOutroLore : data.seenIntroLore) === true; },
    markLoreSeen: function (kind) { if (!data) return; if (kind === 'outro') data.seenOutroLore = true; else data.seenIntroLore = true; queueSave(); },
    achUnseen: function () { if (!data) return 0; return Object.keys(data.achievements).filter(function (k) { return !data.achSeen[k]; }).length; },
    markAchSeen: function () { if (!data) return; var ch = false; Object.keys(data.achievements).forEach(function (k) { if (!data.achSeen[k]) { data.achSeen[k] = 1; ch = true; } }); if (ch) queueSave(); },

    /* ----- settings / audio ----- */
    getAudio: function () { return data ? data.audio : { music: 0.6, sfx: 0.8, muted: false }; },
    setAudio: function (patch) {
      if (!data) return;
      if ('music' in patch) data.audio.music = clamp(+patch.music, 0, 1);
      if ('sfx' in patch) data.audio.sfx = clamp(+patch.sfx, 0, 1);
      if ('muted' in patch) data.audio.muted = !!patch.muted;
      queueSave(); emit('audio', data.audio);
    },
    getSettings: function () { return data ? data.settings : { difficulty: 'normal', highFx: true }; },
    setSetting: function (k, v) { if (data && k in data.settings) { data.settings[k] = v; queueSave(); } },
    flush: flush,

    /* ----------------------------------------------------------------
       EXPORT  — JSON string (pretty), compact transfer code, or a file.
       ---------------------------------------------------------------- */
    exportJSON: function () {
      if (!current || current.guest) throw new Error('Sign in with a hero to export a save.');
      flush();
      return JSON.stringify(buildExport(current.key), null, 2);
    },
    /* Compact copy/paste string, handy for phones: KTD1.<base64> */
    exportCode: function () {
      if (!current || current.guest) throw new Error('Sign in with a hero to export a save.');
      flush();
      return 'KTD1.' + b64enc(JSON.stringify(buildExport(current.key)));
    },
    exportFilename: function () {
      var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; };
      return 'bastionsiege-save-' + (current ? current.key.replace(/[^a-z0-9]+/g, '-') : 'hero') + '-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '.json';
    },
    downloadExport: function () {
      var txt = Storage.exportJSON();
      var blob = new Blob([txt], { type: 'application/json' });
      var url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = Storage.exportFilename();
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
      return txt;
    },
    copyExport: function () {
      var txt = Storage.exportCode();
      if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(txt).then(function () { return txt; });
      return new Promise(function (res, rej) {
        try { var t = document.createElement('textarea'); t.value = txt; t.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(t); t.select();
          var ok = document.execCommand('copy'); t.remove(); ok ? res(txt) : rej(new Error('Copy failed')); } catch (e) { rej(e); }
      });
    },

    /* ----------------------------------------------------------------
       IMPORT — accepts the JSON string, a KTD1.<base64> code, or parsed object.
       opts.mode: 'merge' (default: keep the best of both) | 'replace'
       Creates the account (with its original password) if it doesn't exist here.
       ---------------------------------------------------------------- */
    importSave: function (input, opts) {
      opts = opts || {};
      try {
        var text = typeof input === 'string' ? input.trim() : null, wrapper;
        if (text !== null) {
          if (!text) return { ok: false, error: 'Paste a save code or choose a file first.' };
          if (text.indexOf('KTD1.') === 0) text = b64dec(text.slice(5));
          wrapper = JSON.parse(text);
        } else wrapper = input;
        if (!wrapper || (wrapper.game !== 'bastionsiege' && wrapper.game !== 'kingdom-defenders') || !wrapper.body) return { ok: false, error: 'This is not a BastionSiege save.' };
        if (wrapper.check && wrapper.check !== checksum(JSON.stringify(wrapper.body))) return { ok: false, error: 'Save is corrupted or was edited (checksum mismatch).' };
        var b = wrapper.body;
        if (!b.save) return { ok: false, error: 'Save has no progress data.' };
        var incoming = sanitizeSave(b.save, b.save.name);
        var name = cleanName(b.account && b.account.name) || incoming.name, k = keyOf(name);
        if (!k || k === GUEST) return { ok: false, error: 'Invalid hero name in save.' };
        var u = users(), existed = !!u[k];

        if (!existed) {
          if (!b.account || !b.account.salt || !b.account.hash) return { ok: false, error: 'Save has no account credentials.' };
          u[k] = { name: name, salt: String(b.account.salt), hash: String(b.account.hash), created: now(), lastLogin: now() };
          saveUsers(u);
          writeJSON('save.' + k, incoming);
        } else {
          var local = sanitizeSave(readJSON('save.' + k, null), name);
          var result = (opts.mode === 'replace') ? incoming : mergeSaves(local, incoming);
          result.audio = local.audio; // keep this device's audio prefs
          writeJSON('save.' + k, result);
          if (current && current.key === k) { data = result; recomputeBadges(); emit('progress', {}); }
        }
        emit('import', { key: k, name: name, created: !existed });
        return { ok: true, name: name, key: k, created: !existed, merged: existed && opts.mode !== 'replace' };
      } catch (e) {
        return { ok: false, error: 'Could not read that save (' + (e && e.message ? e.message : 'invalid data') + ').' };
      }
    },
    importFromFile: function (file, opts) {
      return new Promise(function (resolve) {
        if (!file) return resolve({ ok: false, error: 'No file chosen.' });
        if (file.size > 2 * 1024 * 1024) return resolve({ ok: false, error: 'File is too large.' });
        var fr = new FileReader();
        fr.onload = function () { resolve(Storage.importSave(String(fr.result), opts)); };
        fr.onerror = function () { resolve({ ok: false, error: 'Could not read the file.' }); };
        fr.readAsText(file);
      });
    }
  };
})();
