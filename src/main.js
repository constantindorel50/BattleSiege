/* ==========================================================================
   main.js — BastionSiege: engine, screens, battle, input, HUD
   Flow: Boot → Login → Menu → World Map → Battle → Result.  Depends on:
   KTD.stage (index.html) · KTD.CONFIG · KTD.getLevel · KTD.Storage · KTD.Audio · KTD.Renderer
   ========================================================================== */
(function () {
  'use strict';
  var KTD = window.KTD, CFG = KTD.CONFIG, ST = KTD.Storage, AU = KTD.Audio, RD = KTD.Renderer, stage = KTD.stage, FX = RD.fx;
  var W = 1280, H = 720, TAU = Math.PI * 2, RY = RD.RANGE_Y;

  /* ------------------------------------------------------------ tiny helpers */
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function rr(r) { return rnd(r[0], r[1]); }
  function num(v, d) { v = +v; return isFinite(v) ? v : (d || 0); }
  function on(el, ev, fn) { if (el) el.addEventListener(ev, fn); }
  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  function ell(dx, dy, r) { return (dx * dx) / (r * r) + (dy * dy) / (r * RY * r * RY) <= 1; }   // elliptical range test
  function fmt(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

  var G = { mode: 'boot', diff: 'normal', B: null, settingsReturn: 'menu', selLevel: null, mapCache: null, mapNodes: [], demo: null, time: 0, fpsT: 0, fpsN: 0 };
  var D = ST.getSettings ? 'normal' : 'normal';

  /* ----------------------------------------------------------- screens */
  var EXCLUSIVE = ['boot', 'login', 'menu', 'map', 'hud', 'upgrades', 'achievements', 'settings'];
  function show(name) {
    EXCLUSIVE.forEach(function (n) { var el = $('screen-' + n); if (el) el.classList.toggle('active', n === name); });
    ['pause', 'result'].forEach(function (n) { $('screen-' + n).classList.remove('active'); });
    $('modal-transfer').classList.remove('active');
    document.body.setAttribute('data-mode', name); if (window.__tomeClose) window.__tomeClose();
    var hudless = name !== 'hud'; if (hudless) closeRing();
    if (name === 'login' || name === 'menu' || name === 'upgrades' || name === 'achievements' || name === 'settings') { G.mode = name === 'login' ? 'login' : 'menu'; }
    if (name === 'map') { G.mode = 'map'; refreshAchDot(); } if (name === 'menu') refreshAchDot(); if (name === 'hud') G.mode = 'battle'; if (name === 'boot') G.mode = 'boot';
    if (name === 'menu' || name === 'login' || name === 'boot') AU.setTheme('menu'); else if (name === 'map') AU.setTheme('map');
  }
  function overlay(name, onOff) { $('screen-' + name).classList.toggle('active', onOff); }
  function toast(msg, ms) {
    var el = document.createElement('div'); el.className = 'toast'; el.innerHTML = msg; $('toast-layer').appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, ms || 3400);
  }

  /* wooden click sound for every button-ish element */
  document.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('.btn,.seg-btn,.map-node,.profile-card,.up-node,.ring-item,.spell-btn'); if (t && !t.disabled) AU.sfx('click');
  }, true);

  /* ------------------------------------------------------------ achievements */
  function achCtx() {
    var cleared = 0, id; for (id = 1; id <= 25; id++) if (ST.isLevelCleared(id)) cleared++;
    var seen = bestiaryKnown(), ek = Object.keys(CFG.ENEMIES).concat(Object.keys(CFG.BOSSES)), kn = 0, hy = 0, pg = 0;
    ek.forEach(function (k) { if (seen[k]) kn++; }); CFG.HYBRIDS.forEach(function (h) { if (ST.hasFusion(h.id)) hy++; }); Object.keys(CFG.PARAGONS).forEach(function (k) { if (ST.hasFusion('p:' + k)) pg++; });
    var tot = ek.length + CFG.HYBRIDS.length + Object.keys(CFG.PARAGONS).length, known = kn + hy + pg;
    return { stars: ST.levelStars(), cleared: cleared, conquered: ST.isLevelCleared(25), hybrids: hy, paragons: pg, eggs: ST.eggCount(), heroes: CFG.HERO_ORDER.filter(function (k) { return ST.isLevelCleared(CFG.HEROES[k].unlock); }).length, codexPct: known >= tot ? 100 : Math.min(99, Math.floor(known / tot * 100)) };
  }
  function checkAchievements() {
    var S = ST.get(); if (!S) return; var ctx = achCtx();
    CFG.ACHIEVEMENTS.forEach(function (a) { if (a.test && !ST.hasAchievement(a.id) && a.test(S.stats, ctx)) grantAch(a.id); });
    if (ST.checkUnbound()) { toast('<span class="ach-toast r-mythic"><span class="at-medal">♛</span><span class="at-txt"><small>Endgame unlocked</small><b>Unbound Mastery</b><em>All four Paragons may now stand together</em></span></span>', 6500); AU.sfx('star'); refreshAchDot(); }
  }
  var RAR = { bronze: 'Bronze', silver: 'Silver', gold: 'Gold', mythic: 'Mythic' };
  function grantAch(id) {
    if (!ST.unlockAchievement(id)) return;
    var a = CFG.ACHIEVEMENTS.filter(function (x) { return x.id === id; })[0]; if (!a) return;
    toast('<span class="ach-toast r-' + a.rarity + '"><span class="at-medal">' + a.icon + '</span><span class="at-txt"><small>Achievement unlocked · ' + RAR[a.rarity] + '</small><b>' + esc(a.name) + '</b><em>+' + a.reward + ' ★ upgrade star' + (a.reward > 1 ? 's' : '') + '</em></span></span>', 5200); AU.sfx('star');
    refreshAchDot(); if (G.mode === 'menu' && $('screen-achievements').classList.contains('active')) renderAchievements();
  }
  function refreshAchDot() { var d = $('map-ach-dot'); if (d) d.classList.toggle('hidden', !(ST.get() && ST.achUnseen() > 0)); var ub = ST.get() && ST.unboundMastery(); ['map-unbound', 'ach-unbound'].forEach(function (k) { var e = $(k); if (e) e.classList.toggle('hidden', !ub); }); }

  /* -------------------------------------------------------------- LOGIN */
  function renderProfiles() {
    var list = $('profile-list'), profs = ST.listProfiles(), sel = $('in-user').value.toLowerCase();
    list.innerHTML = ''; $('profile-empty').style.display = profs.length ? 'none' : 'block';
    profs.forEach(function (p) {
      var d = document.createElement('div'); d.className = 'profile-card' + (p.key === sel ? ' selected' : ''); d.setAttribute('role', 'listitem');
      d.innerHTML = '<span class="avatar">' + esc(p.name.charAt(0).toUpperCase()) + '</span><span class="meta"><span>' + esc(p.name) + '</span><small>★ ' + p.stars + (p.isLast ? ' · last played' : '') + '</small></span><button class="del" title="Delete hero" aria-label="Delete">✕</button>';
      d.addEventListener('click', function (e) {
        if (e.target.classList.contains('del')) { e.stopPropagation(); var pw = window.prompt('Enter the password for "' + p.name + '" to delete this hero:'); if (pw === null) return; var r = ST.deleteProfile(p.key, pw); setLoginMsg(r.ok ? 'Hero deleted.' : r.error, r.ok); renderProfiles(); return; }
        $('in-user').value = p.name; renderProfiles(); $('in-pass').focus();
      });
      list.appendChild(d);
    });
  }
  function setLoginMsg(t, ok) { var m = $('login-msg'); m.textContent = t || ''; m.className = 'msg' + (ok ? ' ok' : ''); }
  function afterLogin() {
    var s = ST.getSettings(); G.diff = s.difficulty || 'normal'; RD.setDetail(s.highFx === false ? 1 : 2);
    syncSettingsUI(); refreshMenu(); show('menu'); checkAchievements();
  }
  function doLogin(register) {
    var n = $('in-user').value, p = $('in-pass').value, r = register ? ST.register(n, p) : ST.login(n, p);
    if (!r.ok) { setLoginMsg(r.error); AU.sfx('error'); return; }
    setLoginMsg(''); $('in-pass').value = ''; afterLogin(); if (register) toast('Welcome, <b>' + esc(r.profile.name) + '</b>!');
  }
  on($('btn-boot'), 'click', function () { AU.unlock(); renderProfiles(); var last = ST.lastProfileKey(), prof = ST.listProfiles().filter(function (p) { return p.key === last; })[0]; if (prof) $('in-user').value = prof.name; renderProfiles(); show('login'); });
  on($('btn-login'), 'click', function () { doLogin(false); });
  on($('btn-register'), 'click', function () { doLogin(true); });
  on($('in-pass'), 'keydown', function (e) { if (e.key === 'Enter') doLogin(false); });
  on($('in-user'), 'keydown', function (e) { if (e.key === 'Enter') $('in-pass').focus(); });
  on($('btn-guest'), 'click', function () { ST.loginGuest(); afterLogin(); toast('Playing as guest — progress is not saved.'); });
  on($('btn-login-import'), 'click', function () { openTransfer('import'); });

  /* --------------------------------------------------------------- MENU */
  function refreshMenu() {
    var cur = ST.current(); if (!cur) return;
    $('menu-user').textContent = cur.name; $('menu-avatar').textContent = cur.guest ? '?' : cur.name.charAt(0).toUpperCase();
    $('menu-stars').textContent = '★ ' + ST.availableStars() + ' / ' + ST.totalStars();
    $('map-stars').textContent = ST.availableStars();
  }
  on($('menu-play'), 'click', function () { openMap(); });
  on($('menu-upgrades'), 'click', function () { openUpgrades('menu'); });
  on($('menu-achievements'), 'click', function () { openAchievements('menu'); });
  on($('menu-settings'), 'click', function () { G.settingsReturn = 'menu'; syncSettingsUI(); show('settings'); });
  on($('menu-logout'), 'click', doLogout);
  on($('set-logout'), 'click', doLogout);
  function doLogout() { ST.logout(); $('in-pass').value = ''; renderProfiles(); show('login'); }

  /* ------------------------------------------------------------ SETTINGS */
  function syncSettingsUI() {
    var a = ST.getAudio(), s = ST.getSettings();
    $('set-music').value = Math.round(a.music * 100); $('set-music-v').textContent = Math.round(a.music * 100);
    $('set-sfx').value = Math.round(a.sfx * 100); $('set-sfx-v').textContent = Math.round(a.sfx * 100);
    $('set-mute').checked = !!a.muted; $('set-fx').checked = s.highFx !== false; AU.applySettings(a);
  }
  on($('set-music'), 'input', function () { var v = +this.value / 100; $('set-music-v').textContent = this.value; ST.setAudio({ music: v }); AU.setMusicVolume(v); });
  on($('set-sfx'), 'input', function () { var v = +this.value / 100; $('set-sfx-v').textContent = this.value; ST.setAudio({ sfx: v }); AU.setSfxVolume(v); });
  on($('set-sfx'), 'change', function () { AU.sfx('coin'); });
  on($('set-mute'), 'change', function () { ST.setAudio({ muted: this.checked }); AU.setMuted(this.checked); });
  on($('set-fx'), 'change', function () { ST.setSetting('highFx', this.checked); RD.setDetail(this.checked ? 2 : 1); });
  on($('set-fullscreen'), 'click', function () { stage.toggleFullscreen(); });
  on($('set-export'), 'click', function () { openTransfer('export'); });
  on($('set-import'), 'click', function () { openTransfer('import'); });
  on($('set-back'), 'click', function () { if (G.settingsReturn === 'pause') { $('screen-settings').classList.remove('active'); G.mode = 'battle'; $('screen-hud').classList.add('active'); overlay('pause', true); } else show('menu'); });

  /* ------------------------------------------------ TRANSFER (export / import) */
  var trMode = 'export';
  function openTransfer(mode) {
    trMode = mode; var ta = $('tr-text'), msg = $('tr-msg'); msg.textContent = ''; msg.className = 'msg';
    $('tr-title').textContent = mode === 'export' ? 'Export Save' : 'Import Save';
    $('tr-help').textContent = mode === 'export' ? 'Copy this code or download the file, then import it on your other device (PC ↔ mobile).' : 'Paste a save code, or load a .json file exported from another device. Progress is merged — you never lose stars.';
    ['tr-copy', 'tr-download'].forEach(function (id) { $(id).style.display = mode === 'export' ? '' : 'none'; });
    ['tr-import'].forEach(function (id) { $(id).style.display = mode === 'import' ? '' : 'none'; });
    document.querySelector('#modal-transfer .file-btn').style.display = mode === 'import' ? '' : 'none';
    ta.readOnly = mode === 'export'; ta.value = '';
    if (mode === 'export') { try { ta.value = ST.exportCode(); } catch (e) { msg.textContent = e.message; } }
    overlay('transfer', false); $('modal-transfer').classList.add('active');
  }
  function trMsg(t, ok) { var m = $('tr-msg'); m.textContent = t; m.className = 'msg' + (ok ? ' ok' : ''); }
  on($('tr-close'), 'click', function () { $('modal-transfer').classList.remove('active'); });
  on($('tr-copy'), 'click', function () { ST.copyExport().then(function () { trMsg('Copied to clipboard!', true); }, function () { $('tr-text').select(); trMsg('Select the text and copy it manually.'); }); });
  on($('tr-download'), 'click', function () { try { ST.downloadExport(); trMsg('Save file downloaded.', true); } catch (e) { trMsg(e.message); } });
  function finishImport(r) {
    if (!r.ok) { trMsg(r.error); AU.sfx('error'); return; }
    trMsg(r.created ? 'Hero "' + r.name + '" imported — sign in with their original password.' : 'Progress merged into "' + r.name + '".', true);
    renderProfiles(); refreshMenu(); if (!r.created && ST.current() && ST.current().key === r.key) { syncSettingsUI(); }
  }
  on($('tr-import'), 'click', function () { finishImport(ST.importSave($('tr-text').value)); });
  on($('tr-file'), 'change', function () { var f = this.files && this.files[0]; var self = this; if (!f) return; ST.importFromFile(f).then(function (r) { finishImport(r); self.value = ''; }); });

  /* ------------------------------------------------------------ UPGRADES */
  var upReturn = 'menu', upSel = null, upHover = null;
  function openUpgrades(from) { upReturn = from; upSel = CFG.GLOBAL_UPGRADES[0].nodes[0].id; upHover = null; renderUpgrades(); show('upgrades'); }

  /* ---- emblem medallions: one hand-drawn SVG glyph per upgrade ---- */
  var EMB_F = '#f4c63a', EMB_I = '#1b1410';
  var EMB = {
    arrow:   '<path d="M5 27 22 10"/><path d="M20 5l8-1-1 8z" fill="F"/><path d="M5 27l-1-7 4 3zM10 22l-1-7 4 3z" fill="F"/>',
    eye:     '<path d="M2.5 16c5-8.5 22-8.5 27 0-5 8.5-22 8.5-27 0z" fill="F"/><circle cx="16" cy="16" r="4.6" fill="I"/><circle cx="14.6" cy="14.6" r="1.3" fill="#fff" stroke="none"/>',
    speed:   '<path d="M3 11h13M1 16h16M5 21h12"/><path d="M19 7l10 9-10 9z" fill="F"/>',
    target:  '<circle cx="16" cy="16" r="11" fill="F"/><circle cx="16" cy="16" r="6" fill="#d83a2a"/><circle cx="16" cy="16" r="2" fill="I"/><path d="M16 1v6M16 25v6M1 16h6M25 16h6"/>',
    quiver:  '<path d="M16 2l3.5 8.5 9-1-6.5 6.5 5 8-9-3.5-2 9.5-2-9.5-9 3.5 5-8-6.5-6.5 9 1z" fill="F"/>',
    heart:   '<path d="M16 28C4 20 2 12 7.5 8 12 5 15 8 16 11c1-3 4-6 8.5-3C30 12 28 20 16 28z" fill="#e0483a"/><path d="M9 11c1-2 3-2 4 0" stroke="#fff" fill="none"/>',
    swords:  '<path d="M5 5l16 16M27 5L11 21"/><path d="M4 4l5 1-1 5zM28 4l-5 1 1 5z" fill="F"/><path d="M19 23l4 4M13 23l-4 4M17 19l5 5M15 19l-5 5"/>',
    hourglass:'<path d="M7 3h18M7 29h18" /><path d="M9 3c0 8 14 8 14 13S9 21 9 29M23 3c0 8-14 8-14 13s14 5 14 13z" fill="F"/>',
    banner:  '<path d="M7 3v26"/><path d="M7 5h18l-4 6 4 6H7z" fill="#d83a2a"/><circle cx="7" cy="3.5" r="1.8" fill="F"/>',
    crown:   '<path d="M3 25V10l7 7 6-10 6 10 7-7v15z" fill="F"/><path d="M3 25h26"/><circle cx="16" cy="7" r="1.6" fill="#d83a2a"/>',
    flame:   '<path d="M16 2c2 6 10 9 10 18a10 10 0 0 1-20 0c0-4 3-7 4-10 2 2 3 3 4 2-1-4 0-7 2-10z" fill="#f08a2a"/><path d="M16 14c3 4 5 6 5 9a5 5 0 0 1-10 0c0-3 3-4 5-9z" fill="F"/>',
    bolt:    '<path d="M19 2L6 18h8l-3 12 15-18h-8z" fill="F"/>',
    coin:    '<circle cx="16" cy="16" r="12" fill="F"/><circle cx="16" cy="16" r="8" fill="none"/><path d="M16 10v12M13 13c0-2 6-2 6 0s-6 2-6 4 6 2 6 0"/>',
    rings:   '<circle cx="16" cy="16" r="3" fill="#b88cff"/><circle cx="16" cy="16" r="8.5" fill="none"/><circle cx="16" cy="16" r="13" fill="none" stroke-dasharray="5 3"/>',
    bomb:    '<circle cx="14" cy="19" r="10" fill="#4a4a58"/><path d="M20 11l4-4M24 7l3-1M24 7l1-3" /><path d="M9 16c1-2 3-3 5-3" stroke="#fff" fill="none"/>',
    burst:   '<path d="M16 1l3 8 8-4-4 8 8 3-8 3 4 8-8-4-3 8-3-8-8 4 4-8-8-3 8-3-4-8 8 4z" fill="#f08a2a"/><circle cx="16" cy="16" r="5" fill="F"/>',
    gear:    '<circle cx="16" cy="16" r="10.5" fill="none" stroke-width="5" stroke-dasharray="4.2 3.9"/><circle cx="16" cy="16" r="8" fill="F"/><circle cx="16" cy="16" r="3" fill="I"/>',
    cannon:  '<path d="M3 11h17l8-3v14l-8-3H3z" fill="#5a5a68"/><circle cx="9" cy="23" r="5" fill="F"/><circle cx="9" cy="23" r="1.5" fill="I"/>',
    meteor:  '<path d="M3 3l12 12M1 13l9 7M13 1l7 9"/><circle cx="21" cy="21" r="8" fill="#f08a2a"/><circle cx="19" cy="19" r="3" fill="F"/>',
    helm:    '<path d="M5 27V15C5 8 10 4 16 4s11 4 11 11v12z" fill="#8a94a8"/><path d="M5 17h22M16 17v10" /><path d="M16 4v-2" />',
    purse:   '<path d="M11 8l5-4 5 4-2 3h-6z" fill="F"/><path d="M6 28c-2-9 2-16 10-16s12 7 10 16z" fill="#b8862a"/><path d="M16 17v7M13 19h6"/>',
    tower:   '<path d="M7 29V10h4V5h3v5h4V5h3v5h4v19z" fill="#9aa0b4"/><path d="M13 29v-8a3 3 0 0 1 6 0v8" fill="I"/>',
    halo:    '<ellipse cx="16" cy="6" rx="8" ry="3" fill="none"/><path d="M16 11l3.4 6.8 7.6 1.1-5.5 5.3 1.3 7.5L16 28l-6.8 3.7 1.3-7.5L5 18.9l7.6-1.1z" fill="F" transform="translate(0 -3)"/>'
  };
  var UP_GLYPH = { archer_dmg: 'arrow', archer_range: 'eye', archer_rate: 'speed', archer_crit: 'target', archer_cap: 'quiver',
    barracks_hp: 'heart', barracks_dmg: 'swords', barracks_quick: 'hourglass', barracks_rally: 'banner', barracks_cap: 'crown',
    mage_dmg: 'flame', mage_rate: 'bolt', mage_range: 'eye', mage_frugal: 'coin', mage_cap: 'rings',
    art_dmg: 'bomb', art_blast: 'burst', art_rate: 'gear', art_frugal: 'coin', art_cap: 'cannon',
    spells_rain: 'meteor', spells_cd: 'hourglass', spells_reinf: 'helm', spells_purse: 'purse', spells_life: 'tower', spells_cap: 'halo' };
  function emblem(id) {
    var g = EMB[UP_GLYPH[id] || 'quiver'].replace(/fill="F"/g, 'fill="' + EMB_F + '"').replace(/fill="I"/g, 'fill="' + EMB_I + '"');
    return '<svg viewBox="0 0 32 32" class="emb" aria-hidden="true" fill="none" stroke="' + EMB_I + '" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round">' + g + '</svg>';
  }
  var UP_LABEL = { archerDmg: 'archer damage', archerRange: 'archer range', archerRate: 'archer fire rate', archerCrit: 'critical chance', archerPierce: 'armour penetration', archerCritDmg: 'critical damage',
    soldierHp: 'soldier health', soldierDmg: 'soldier damage', respawn: 'respawn time', rally: 'rally range', soldierArmor: 'soldier armour', soldierRegenMul: 'out-of-combat regeneration',
    mageDmg: 'mage damage', mageRate: 'mage cast speed', mageRange: 'mage range', mageCost: 'mage build cost', arcShock: 'shockwave chance',
    artDmg: 'artillery damage', artSplash: 'blast radius', artRate: 'reload speed', artCost: 'artillery build cost', artBoss: 'damage vs bosses & armoured', artStun: 'shell stun',
    rainDmg: 'Rain of Fire damage', spellCd: 'spell cooldowns', reinfCount: 'reinforcements', startGold: 'starting gold', lives: 'starting lives', rainExtra: 'extra meteors', reinfShield: 'veteran shields' };
  var UP_LORE = { archer_dmg: 'Whetted on the garrison grindstone, every head bites deeper.', archer_range: 'Scouts of the high walls see the dust of the enemy before it rises.', archer_rate: 'A string drawn in one breath and loosed in the next.', archer_crit: 'Some arrows seem to know exactly where the heart is.', archer_cap: 'Feathered with eagle plume and tipped in blackened steel, every shaft finds the gap in the armour.',
    barracks_hp: 'Rings of Dwarven steel, riveted by the royal armourers.', barracks_dmg: 'Dawn drills until the blades sing in unison.', barracks_quick: 'New recruits stream from the barracks gate faster than the wounded fall.', barracks_rally: 'A taller standard can be seen from farther down the road.', barracks_cap: 'The Royal Banner never falls — and where it flies, no soldier stays down for long.',
    mage_dmg: 'Concentrate the mind; concentrate the flame.', mage_rate: 'Ley-lines hum, and the spell is ready before the last has faded.', mage_range: 'The orb of Far Sight shows what the eye cannot reach.', mage_frugal: 'The wizards’ guild has learned to haggle with the stonemasons.', mage_cap: 'Beneath every tower a leyline stirs; sometimes it answers the call with a roar.',
    art_dmg: 'Blacker powder, louder thunder.', art_blast: 'Wider shot, wider craters.', art_rate: 'Crews who sleep beside their cannons reload in their dreams.', art_frugal: 'The foundry master owes the crown a favour.', art_cap: 'The Siege Master knows where every wall is weakest — and every knight is slowest to rise.',
    spells_rain: 'The skies burn a little hotter each year.', spells_cd: 'Chant the incantation twice as quick, and the heavens answer sooner.', spells_reinf: 'More hands answer the horn when the kingdom calls.', spells_purse: 'A well-kept treasury is the first weapon of any siege.', spells_life: 'Thicker gates, deeper moats, a longer last stand.', spells_cap: 'The Archon smiles on the realm: the sky rains fire, and the fallen rise with shields held high.' };

  function upFmt(k, v) {
    var neg = v < 0, a = Math.abs(v), sg = neg ? '−' : '+';
    if (k === 'reinfCount' || k === 'lives' || k === 'rainExtra') return sg + a;
    if (k === 'startGold') return sg + a + ' gold';
    if (k === 'artStun' || k === 'reinfShield') return v > 0 ? 'Active' : 'Inactive';
    return sg + Math.round(a * 100) + '%';
  }
  function upEffects(n) { return [n.effect].concat(n.extra || []); }
  function upRanksTotals() { var have = 0, tot = 0, mast = 0, cnt = 0; CFG.GLOBAL_UPGRADES.forEach(function (b) { b.nodes.forEach(function (n) { var r = ST.getUpgradeRank(n.id); have += r; tot += n.maxRank; cnt++; if (r >= n.maxRank) mast++; }); }); return { have: have, tot: tot, mast: mast, cnt: cnt }; }
  function upNodeById(id) { var f = null; CFG.GLOBAL_UPGRADES.forEach(function (b) { b.nodes.forEach(function (n) { if (n.id === id) f = { n: n, b: b }; }); }); return f; }
  function upState(n) {
    var rank = ST.getUpgradeRank(n.id), maxed = rank >= n.maxRank, locked = false;
    if (n.requires) { var pr = upNodeById(n.requires), pRank = ST.getUpgradeRank(n.requires); locked = n.reqMax ? pRank < (pr ? pr.n.maxRank : 1) : !(pRank > 0); }
    var cost = Array.isArray(n.cost) ? n.cost[Math.min(rank, n.cost.length - 1)] : n.cost;
    return { rank: rank, maxed: maxed, locked: locked, cost: cost, afford: ST.availableStars() >= cost };
  }
  function renderUpgrades() {
    var tree = $('up-tree'); tree.innerHTML = ''; var T = upRanksTotals(), pct = Math.round(T.have / T.tot * 100);
    $('up-stars').textContent = ST.availableStars(); $('up-prog-txt').textContent = T.have + ' / ' + T.tot + ' ranks · ' + T.mast + ' / ' + T.cnt + ' mastered'; $('up-prog-bar').style.width = pct + '%'; $('up-prog-pct').textContent = pct + '%';
    $('up-maxall').classList.toggle('hidden', !ST.isAdmin());
    if (!upSel || !upNodeById(upSel)) upSel = CFG.GLOBAL_UPGRADES[0].nodes[0].id;   // Sharpened Heads (first archery node) is the default
    CFG.GLOBAL_UPGRADES.forEach(function (b) {
      var col = document.createElement('div'); col.className = 'up-branch br-' + b.id;
      col.innerHTML = '<h4 class="br-head"><span class="br-ico">' + b.icon + '</span>' + esc(b.name) + '</h4>';
      var list = document.createElement('div'); list.className = 'br-nodes'; col.appendChild(list);
      b.nodes.forEach(function (n, i) {
        var S = upState(n), pips = '', k;
        for (k = 0; k < n.maxRank; k++) pips += '<i class="pip' + (k < S.rank ? ' on' : '') + '"></i>';
        var st = S.maxed ? 'maxed' : S.locked ? 'locked' : 'avail';
        var btn = document.createElement('button'); btn.type = 'button'; btn.setAttribute('data-id', n.id);
        btn.className = 'up-node ' + st + (n.capstone ? ' capstone' : '') + (S.afford && !S.maxed && !S.locked ? ' afford' : '') + (upSel === n.id ? ' sel' : '') + (i > 0 && S.rank > 0 ? ' lit' : '');
        btn.innerHTML = '<span class="up-med">' + emblem(n.id) + (n.capstone ? '<i class="apex"></i>' : '') + '</span><span class="up-txt"><b>' + esc(n.name) + '</b><span class="pips">' + pips + '</span></span><span class="up-cost">' + (S.maxed ? '✔' : '★ ' + S.cost) + '</span>';
        // the pipe above this node glows once the node above it has been bought
        if (i > 0) { var prev = ST.getUpgradeRank(b.nodes[i - 1].id); btn.classList.toggle('pipe-on', prev > 0); }
        list.appendChild(btn);
      }); tree.appendChild(col);
    });
    upInspect();
  }
  // one delegated set of handlers (survives every re-render): hover previews, click locks, buy acts on what is shown
  function upMark() { Array.prototype.forEach.call($('up-tree').querySelectorAll('.up-node'), function (x) { var id = x.getAttribute('data-id'); x.classList.toggle('sel', id === upSel); x.classList.toggle('prev', !!upHover && id === upHover && id !== upSel); }); }
  function upNodeOf(e) { var t = e.target; return t && t.closest ? t.closest('.up-node') : null; }
  on($('up-tree'), 'click', function (e) { var nd = upNodeOf(e); if (!nd) return; e.stopPropagation(); var id = nd.getAttribute('data-id'); upSel = id; upHover = null; AU.sfx('click'); upMark(); upInspect(); });
  on($('up-insp'), 'click', function (e) {
    var b = e.target && e.target.closest ? e.target.closest('.ins-buy') : null; if (!b || b.disabled) return;
    var cur = upSel, r = ST.buyUpgrade(cur); if (!r.ok) { toast(esc(r.error)); AU.sfx('error'); return; }
    upSel = cur; upHover = null; AU.sfx('upgrade'); renderUpgrades(); refreshMenu();
  });
  function upInspect() {
    var id = upHover || upSel, f = upNodeById(id), box = $('up-insp'); if (!f) { box.innerHTML = ''; return; }
    var n = f.n, S = upState(n), eff = upEffects(n), rows = '';
    eff.forEach(function (ef) {
      var cur = ef.v * S.rank, nxt = ef.v * Math.min(n.maxRank, S.rank + 1), lbl = UP_LABEL[ef.k] || ef.k;
      rows += '<div class="ins-row"><span>' + esc(lbl) + '</span><em>' + (S.rank ? upFmt(ef.k, cur) : '—') + '</em>' + (S.maxed ? '<b class="ins-max">MAX</b>' : '<i>→</i><b>' + upFmt(ef.k, nxt) + '</b>') + '</div>';
    });
    var btn = S.maxed ? '<button class="btn btn-stone ins-buy" disabled>Mastered ✔</button>' : S.locked ? '<button class="btn btn-stone ins-buy" disabled>' + (n.reqMax ? 'Master the upgrade above' : 'Locked') + '</button>' : '<button class="btn btn-gold ins-buy" id="ins-buy"' + (S.afford ? '' : ' disabled') + '>Upgrade (★ ' + S.cost + ')</button>';
    box.className = 'up-insp br-' + f.b.id + (n.capstone ? ' cap' : '');
    box.innerHTML = '<span class="up-med big">' + emblem(n.id) + '</span><div class="ins-body"><h5>' + esc(n.name) + ' <small>' + (n.capstone ? 'Apex perk · ' : '') + 'Rank ' + S.rank + ' / ' + n.maxRank + '</small></h5><div class="ins-rows">' + rows + '</div><p>“' + esc(UP_LORE[n.id] || n.desc) + '”</p></div><div class="ins-act">' + btn + (S.afford || S.maxed || S.locked ? '' : '<small>Need ' + (S.cost - ST.availableStars()) + ' more ★</small>') + '</div>';
  }
  on($('up-maxall'), 'click', function () { if (!ST.isAdmin()) return; ST.maxAllUpgrades(); AU.sfx('upgrade'); renderUpgrades(); refreshMenu(); });
  on($('up-back'), 'click', function () { if (upReturn === 'map') { openMap(); } else { refreshMenu(); show('menu'); } });
  on($('up-respec'), 'click', function () { if (window.confirm('Refund all upgrades and get your stars back?')) { ST.refundAllUpgrades(); renderUpgrades(); refreshMenu(); toast('All stars refunded.'); } });
  on($('map-upgrades'), 'click', function () { openUpgrades('map'); });

  /* -------------------------------------------------------- ACHIEVEMENTS */
  var achReturn = 'menu', achCat = 'all';
  function openAchievements(from) { achReturn = from; achCat = 'all'; refreshAchDot(); renderAchievements(); show('achievements'); $('ach-list').scrollTop = 0; ST.markAchSeen(); refreshAchDot(); }
  function renderAchievements() {
    var g = $('ach-list'), have = ST.achievements(), S = ST.get(), ctx = achCtx(), unseen = ST.get() && ST.get().achSeen || {}, keep = g.scrollTop, n = 0; g.innerHTML = '';
    CFG.ACHIEVEMENTS.forEach(function (a) {
      var got = !!have[a.id], cur = 0, goal = a.goal || 1, secret = a.secret && !got, d = document.createElement('div');
      try { cur = a.val ? a.val(S.stats, ctx) : 0; } catch (e) { cur = 0; } if (got) { n++; cur = goal; } cur = Math.min(goal, cur);
      d.className = 'ach r-' + a.rarity + (got ? ' got' : ' locked') + (got && !unseen[a.id] ? ' fresh' : ''); d.setAttribute('data-cat', a.cat);
      var pct = Math.round(cur / goal * 100), body = secret ? '<b>???</b><span class="adesc">A secret feat. Fight on and it will reveal itself.</span>' : '<b>' + esc(a.name) + '</b><span class="adesc">' + esc(a.desc) + '</span>';
      var foot = got ? '<small class="adate">✔ Unlocked ' + esc(new Date(have[a.id]).toLocaleDateString()) + '</small>' : (secret ? '' : '<div class="aprog"><i style="width:' + pct + '%"></i><em>' + fmt(cur) + ' / ' + fmt(goal) + '</em></div>');
      d.innerHTML = '<div class="medal"><span class="mi">' + (secret ? '?' : a.icon) + '</span></div><div class="abody">' + body + foot + '</div><div class="atags"><span class="rar">' + RAR[a.rarity] + '</span><span class="rwd">' + (got ? '✔ ' : '') + '+' + a.reward + ' ★</span></div>';
      g.appendChild(d);
    });
    var tot = CFG.ACHIEVEMENTS.length, p = Math.round(n / tot * 100);
    $('ach-count').textContent = n + ' / ' + tot; $('ach-bar').style.width = p + '%'; $('ach-pct').textContent = p + '%'; $('ach-stars').textContent = '+' + ST.achievementStars();
    filterAchievements(); g.scrollTop = keep;
  }
  function filterAchievements() {
    Array.prototype.forEach.call($('ach-tabs').children, function (b) { b.classList.toggle('active', b.getAttribute('data-cat') === achCat); });
    Array.prototype.forEach.call($('ach-list').children, function (c) { c.style.display = achCat === 'all' || c.getAttribute('data-cat') === achCat ? '' : 'none'; });
  }
  Array.prototype.forEach.call($('ach-tabs').children, function (b) { on(b, 'click', function () { achCat = b.getAttribute('data-cat'); filterAchievements(); $('ach-list').scrollTop = 0; }); });
  on($('ach-back'), 'click', function () { if (achReturn === 'map') openMap(); else { refreshMenu(); show('menu'); } });
  on($('map-ach'), 'click', function () { openAchievements('map'); });

  /* ==========================================================================
     MENU BACKDROP — the green map with its 4 towers and 4 widely-spaced walkers
     ========================================================================== */
  var demo = null;
  function initDemo() {
    var lv = KTD.getLevel(1), s = lv.slots, path = RD.pathSamples(lv, 0, 6), mid = path[Math.floor(path.length * 0.46)];
    demo = { lv: lv, t: 0, path: path, mid: mid, towers: [
      { type: 'archer', tier: 3, x: s[1].x, y: s[1].y, aim: 0, fire: 0, id: 1 }, { type: 'mage', tier: 3, x: s[3].x, y: s[3].y, aim: 0, fire: 0, id: 2 },
      { type: 'artillery', tier: 2, x: s[5].x, y: s[5].y, aim: 0, fire: 0, id: 3 }, { type: 'barracks', tier: 3, x: s[7].x, y: s[7].y, aim: 0, fire: 0, id: 4, door: 0 } ] };
  }
  function drawBackdrop(c, dt) {
    if (G.mode === 'boot') return;   // splash image covers the stage
    if (!demo) initDemo(); demo.t += Math.min(dt, 0.05); var t = demo.t, lv = demo.lv, bg = RD.buildBackground(lv), i, list = [];
    RD.drawBackground(c, bg); RD.drawAnimated(c, bg); RD.drawGates(c, lv);
    demo.towers.forEach(function (tw, k) { tw.aim = Math.sin(t * 0.6 + k * 1.7) * 1.3 + (k % 2 ? 0.4 : -0.2); tw.fire = Math.max(0, 1 - ((t * 0.7 + k * 0.53) % 2.4) / 0.45); tw.door = tw.type === 'barracks' ? Math.max(0, Math.sin(t * 0.8) * 0.9) : 0; list.push({ y: tw.y, draw: function (cc) { RD.drawTower(cc, tw); } }); });
    /* four lightweight walkers spread evenly along the road (hundreds of px apart): no melee, no pile-ups, no particles */
    var P = demo.path, n = P.length, len = P[n - 1].d || 1, kinds = ['goblin', 'orc', 'wolf', 'goblin'];
    kinds.forEach(function (ty, k) {
      var d = (t * 26 + k * len / kinds.length) % len, ix = Math.max(0, Math.min(n - 2, Math.round(d / len * (n - 1)))), a = P[ix], b = P[ix + 1], e = { type: ty, x: a.x, y: a.y, dir: b.x >= a.x ? 1 : -1, anim: 'WALK', t: t + k * 0.37, id: 8 + k };
      list.push({ y: e.y, draw: function (cc) { RD.drawEnemy(cc, e); } });
    });
    RD.drawSorted(c, list); RD.drawForeground(c, bg); RD.drawAmbient(c, lv.biome);
    var g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(10,6,3,.45)'); g.addColorStop(1, 'rgba(10,6,3,.2)'); c.fillStyle = g; c.fillRect(0, 0, W, H);
  }


  /* ==========================================================================
     WORLD MAP — parchment with five coloured realms
     ========================================================================== */
  var DIFF_LETTER = { casual: 'C', normal: 'N', veteran: 'V' };
  /* ----- Hero Hall (world map) ----- */
  var HH = { sel: 'valerius', open: false, raf: 0, paint: null };
  function heroDrawFn(h) {
    return function (c, t) { var m = t % 3.4, atk = m > 2.3 ? (m - 2.3) / 1.1 : 0; RD.drawSoldier(c, { kind: h.kind, x: 0, y: 0, dir: 1, anim: atk ? 'ATTACK' : 'IDLE', t: t, atk: atk, id: 1, hp: 1, maxHp: 1, death: 0, flash: 0 }); };
  }
  function portraitPaint(cv, draw) {
    try {
      if (!TOME_SCR) { TOME_SCR = document.createElement('canvas'); TOME_SCR.width = 800; TOME_SCR.height = 800; }
      var g = TOME_SCR.getContext('2d'), x0 = 800, y0 = 800, x1 = -1, y1 = -1, x, y;
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 800, 800); g.save(); g.translate(400, 620); try { draw(g, 0.3); } finally { g.restore(); }
      var px = g.getImageData(0, 0, 800, 800).data;
      for (y = 0; y < 800; y++) for (x = 0; x < 800; x++) if (px[(y * 800 + x) * 4 + 3] > 28) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (x1 < 0) return null; var bw = x1 - x0 + 1, bh = y1 - y0 + 1, W = cv.width, H = cv.height, sc = Math.min(W * 0.78 / bw, H * 0.82 / bh, 4), tx = (W - bw * sc) / 2 - x0 * sc + 400 * sc, ty = (H - bh * sc) / 2 - y0 * sc + 620 * sc;
      return function (t) { var c = cv.getContext('2d'); c.save(); try { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, W, H); c.setTransform(sc, 0, 0, sc, tx, ty); draw(c, t); } finally { c.restore(); } };
    } catch (er) { return null; }
  }
  function heroHallLoop() { if (!HH.open) return; if (HH.paint && !document.hidden) HH.paint(performance.now() / 1000); HH.raf = requestAnimationFrame(heroHallLoop); }
  function openHeroHall() {
    HH.open = true; HH.sel = ST.heroEquipped(); $('hero-hall').classList.add('open'); renderHeroHall(); cancelAnimationFrame(HH.raf); heroHallLoop(); AU.sfx('coin');
  }
  function closeHeroHall() { HH.open = false; HH.paint = null; cancelAnimationFrame(HH.raf); $('hero-hall').classList.remove('open'); }
  var CLS_EMB = { barracks: '🛡', archer: '🏹', mage: '🔮', artillery: '💣' };
  function renderHeroHall() {
    var row = $('hh-row'), det = $('hh-detail'), eq = ST.heroEquipped(), all = CFG.HERO_ORDER.map(function (k) { return CFG.HEROES[k]; }), mx = { hp: 1, dps: 1, spd: 1 };
    row.innerHTML = ''; det.innerHTML = ''; HH.paint = null;
    all.forEach(function (h) { var st = h.stats; mx.hp = Math.max(mx.hp, st.hp); mx.dps = Math.max(mx.dps, (st.dmg[0] + st.dmg[1]) / 2 / st.cd); mx.spd = Math.max(mx.spd, st.speed); });
    all.forEach(function (h) {
      var ok = heroUnlocked(h), b = tmEl('button', 'hh-card' + (h.id === HH.sel ? ' sel' : '')); b.type = 'button';
      b.appendChild(tomeIcon(104, 104, heroDrawFn(h), ok ? '' : 'locked', 0.08, true, h.icon)); b.appendChild(tmEl('b', '', ok ? esc(h.name) : '???'));
      b.appendChild(tmEl('small', '', esc(h.title))); b.appendChild(tmEl('span', 'hh-cls c-' + h.cls, (CLS_EMB[h.cls] || '') + ' ' + esc(h.clsName))); b.appendChild(tmEl('span', ok ? 'hh-eq' : 'hh-lock', ok ? (h.id === eq ? '✔ EQUIPPED' : 'Unlocked') : '🔒 Unlocks after Level ' + h.unlock));
      on(b, 'click', function () { HH.sel = h.id; AU.sfx('select'); renderHeroHall(); }); row.appendChild(b);
    });
    var h = CFG.HEROES[HH.sel] || all[0], ok = heroUnlocked(h), st = h.stats, xp = ST.heroXp(h.id), cl = CFG.heroLevel(xp, CFG.HERO_CAREER_XP), nxt = cl < 10 ? CFG.HERO_CAREER_XP[cl] : null, prev = CFG.HERO_CAREER_XP[cl - 1];
    var port = tmEl('div', 'hh-port' + (ok ? '' : ' locked')), cv = document.createElement('canvas'); cv.width = 260; cv.height = 280; port.appendChild(cv); det.appendChild(port);
    HH.paint = portraitPaint(cv, heroDrawFn(h)); if (HH.paint) HH.paint(0.3);
    var inf = tmEl('div', 'hh-info');
    inf.appendChild(tmEl('h3', '', esc(h.name) + ' <small class="hh-ttl">' + esc(h.title) + '</small>')); inf.appendChild(tmEl('span', 'hh-cbadge c-' + h.cls, (CLS_EMB[h.cls] || '') + ' ' + esc(h.clsName) + ' Class')); inf.appendChild(tmEl('span', 'hh-role', esc(h.role))); inf.appendChild(tmEl('p', 'tlore', '“' + esc(h.lore) + '”'));
    inf.appendChild(tmEl('div', 'tstats', tmBar('Health', st.hp, mx.hp, String(st.hp)) + tmBar('Attack', (st.dmg[0] + st.dmg[1]) / 2 / st.cd, mx.dps, st.dmg[0] + '–' + st.dmg[1] + (st.range ? ' · ranged' : '')) + tmBar('Armor', st.armor * 100, 50, Math.round(st.armor * 100) + '%') + tmBar('Speed', st.speed, mx.spd, st.speed >= 100 ? 'Very fast' : st.speed >= 68 ? 'Fast' : 'Steady')));
    inf.appendChild(tmEl('h4', '', 'Passive')); inf.appendChild(tmEl('p', '', esc(h.passive)));
    inf.appendChild(tmEl('h4', '', 'Ultimate — ' + esc(h.ult.name) + ' · ' + h.ult.cd + 's')); inf.appendChild(tmEl('p', '', esc(h.ult.desc)));
    inf.appendChild(tmEl('div', 'hh-xp', 'Career Level <b>' + cl + ' / 10</b>' + (nxt ? ' · ' + (xp - prev) + ' / ' + (nxt - prev) + ' XP' : ' · MAX') + '<div class="bar"><i style="width:' + (nxt ? Math.round((xp - prev) / (nxt - prev) * 100) : 100) + '%"></i></div>'));
    var btn = tmEl('button', 'hh-select' + (ok && h.id === eq ? ' eq' : ''), !ok ? '🔒 UNLOCKS AFTER LEVEL ' + h.unlock : h.id === eq ? '✔ EQUIPPED' : 'SELECT HERO'); btn.type = 'button'; btn.disabled = !ok;
    if (ok && h.id !== eq) on(btn, 'click', function () { ST.setHeroEquipped(h.id); AU.sfx('star'); toast('⚔ ' + esc(h.name) + ' equipped', 1800); renderHeroHall(); });
    inf.appendChild(btn); det.appendChild(inf);
  }
  on($('hh-close'), 'click', closeHeroHall);
  on($('hero-hall'), 'click', function (e) { if (e.target === $('hero-hall')) closeHeroHall(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && HH.open) { closeHeroHall(); e.stopPropagation(); } }, true);
  function refreshHeroesBtn() { var ok = heroesOpen(), l = $('heroes-lock'), b = $('map-heroes'), sb = $('heroes-sub'); if (sb) sb.classList.toggle('hidden', ok); if (l) l.classList.toggle('hidden', ok); if (b) b.classList.toggle('locked', !ok); }
  function heroUnlockCheck() {
    if (ST.isAdmin()) return;
    CFG.HERO_ORDER.forEach(function (k) { var h = CFG.HEROES[k]; if (ST.isLevelCleared(h.unlock) && !ST.heroSeen(h.id)) { ST.markHeroSeen(h.id); toast('<span class="ach-toast r-gold"><span class="at-medal">' + h.icon + '</span><span class="at-txt"><small>' + (k === 'valerius' ? 'Heroes unlocked!' : 'New hero unlocked!') + '</small><b>' + esc(h.name) + '</b><em>Equip them in the Hero Hall — they join every battle from Level 4</em></span></span>', 6000); AU.sfx('star'); checkAchievements(); } });
  }
  on($('map-heroes'), 'click', function () {
    if (!heroesOpen()) { toast('<span class="heroes-notice"><span>🔒</span><div><b>HEROES LOCKED</b>Unlocks after completing Level 3!</div></span>', 3200); AU.sfx('error'); return; }
    openHeroHall();
  });
  function levelUnlocked(id) { return id === 1 || ST.isUnlockAll() || ST.isLevelCleared(id - 1); }
  function renderMapNodes() {
    refreshHeroesBtn(); heroUnlockCheck();
    var host = $('map-nodes'); host.innerHTML = '';
    KTD.LEVELS.forEach(function (lv) {
      var locked = !levelUnlocked(lv.id), b = document.createElement('button');
      b.className = 'map-node' + (lv.isBoss ? ' boss' : '') + (locked ? ' locked' : ''); var ml = mapLay()[lv.id - 1] || lv.map; b.style.left = ml.x + '%'; b.style.top = ml.y + '%'; b.setAttribute('aria-label', 'Level ' + lv.id + ' ' + lv.name);
      var stars = ST.getStars(lv.id, G.diff), pips = ''; for (var k = 0; k < 3; k++) pips += '<i class="' + (k < stars ? 'on' : '') + '">★</i>';
      var best = ST.bestDifficulty(lv.id);                                            // highest difficulty ever cleared → silver / gold / obsidian ring
      if (best) b.className += ' rank rank-' + best;
      b.innerHTML = (lv.isBoss ? '☠' : lv.id) + (locked ? '' : '<span class="pips">' + pips + '</span>') + (best ? '<span class="badge ' + best + '">' + DIFF_LETTER[best] + '</span>' : '');
      b.addEventListener('click', function () { if (locked) { toast('Clear the previous level first.'); AU.sfx('error'); return; } openLevelCard(lv.id); });
      host.appendChild(b);
    });
  }
  function syncDiffButtons() { Array.prototype.forEach.call(document.querySelectorAll('#difficulty-seg .seg-btn'), function (b) { b.classList.toggle('active', b.getAttribute('data-diff') === G.diff); }); }
  Array.prototype.forEach.call(document.querySelectorAll('#difficulty-seg .seg-btn'), function (b) {
    b.addEventListener('click', function () { G.diff = b.getAttribute('data-diff'); ST.setSetting('difficulty', G.diff); syncDiffButtons(); renderMapNodes(); if (G.selLevel) openLevelCard(G.selLevel); });
  });
  function openLevelCard(id) {
    G.selLevel = id; var lv = KTD.getLevel(id), d = CFG.DIFFICULTY[G.diff], stars = ST.getStars(id, G.diff), s = '';
    for (var k = 0; k < 3; k++) s += k < stars ? '★' : '☆';
    $('lc-name').textContent = id + '. ' + lv.name; $('lc-desc').innerHTML = esc(lv.desc) + '<br><small><i>' + esc(CFG.WORLDS[lv.world - 1].name) + ' · ' + esc(d.name) + ': ' + esc(d.desc) + '</i></small>';
    $('lc-waves').textContent = lv.waves.length + ' waves' + (lv.isBoss ? ' · BOSS' : ''); $('lc-best').textContent = 'Best (' + d.name + '): ' + s; $('level-card').classList.remove('hidden');
  }
  on($('lc-close'), 'click', function () { $('level-card').classList.add('hidden'); G.selLevel = null; });
  on($('lc-start'), 'click', function () {
    if (!G.selLevel) return; var id = G.selLevel, df = G.diff;
    if (id === 1 && !ST.loreSeen('intro') && !ST.isLevelCleared(1)) loreShow('intro', function () { startBattle(id, df); });   // first-ever battle: the illustrated prologue plays first
    else startBattle(id, df);
  });
  on($('map-back'), 'click', function () { refreshMenu(); show('menu'); });
  /* World-map node layout: the authored positions are relaxed in pixel space so no two circles (or their difficulty badges) ever touch. */
  function mapLay() {
    var host = $('map-nodes'), w = host.clientWidth, h = host.clientHeight, nd = host.querySelector('.map-node:not(.boss)'), nw = nd ? nd.offsetWidth : 0;
    if ((!w || !h || !nw) && G.mapLay) return G.mapLay;                                                      // nodes not measurable right now: keep the last layout
    if (!w || !h || !nw) { w = 1180; h = 500; nw = 52; }
    var key = w + 'x' + h + 'x' + nw; if (G.mapLayKey === key && G.mapLay) return G.mapLay;
    var L = KTD.LEVELS, n = L.length, P = L.map(function (l) { return { x: l.map.x / 100 * w, y: l.map.y / 100 * h, ox: l.map.x / 100 * w, oy: l.map.y / 100 * h, boss: !!l.isBoss }; }), it, i, j;
    var x0 = nw * 1.0, x1 = w - nw * 1.5, y0 = nw * 1.1, y1 = h - nw * 1.0;
    for (it = 0; it < 500; it++) {
      for (i = 0; i < n; i++) for (j = i + 1; j < n; j++) {
        var a = P[i], b = P[j], D = nw * (a.boss || b.boss ? 1.85 : 1.62), dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        if (d >= D) continue; if (d < 0.01) { dx = 0; dy = (i + j) % 2 ? 1 : -1; d = 1; }
        var m = (D - d) / 2 + 0.05, ux = dx / d, uy = dy / d; a.x -= ux * m; a.y -= uy * m; b.x += ux * m; b.y += uy * m;
      }
      for (i = 0; i < n; i++) { var q = P[i]; q.x += (q.ox - q.x) * 0.01; q.y += (q.oy - q.y) * 0.01; q.x = Math.max(x0, Math.min(x1, q.x)); q.y = Math.max(y0, Math.min(y1, q.y)); }
    }
    G.mapLayKey = key; G.mapLay = P.map(function (q) { return { x: q.x / w * 100, y: q.y / h * 100 }; }); return G.mapLay;
  }
  function applyMapLayout() {
    var lay = mapLay(), nodes = $('map-nodes').querySelectorAll('.map-node'); G.mapCache = null;
    Array.prototype.forEach.call(nodes, function (b, i) { if (lay[i]) { b.style.left = lay[i].x + '%'; b.style.top = lay[i].y + '%'; } });
  }
  function openMap() {
    G.mapCache = null; syncDiffButtons(); renderMapNodes(); $('level-card').classList.add('hidden'); G.selLevel = null; refreshMenu(); show('map'); applyMapLayout();
    var next = 1; for (var i = 1; i <= 25; i++) if (levelUnlocked(i)) next = i; if (G.lastLevel) next = G.lastLevel; /* highlight handled by node order */
  }
  function mapLogical() {   // logical position of each node (so the canvas trail lines up with DOM nodes)
    var r = $('map-nodes').getBoundingClientRect(), sr = stage.canvas.getBoundingClientRect(), ox = (r.left - sr.left) / sr.width * W, oy = (r.top - sr.top) / sr.height * H, ow = r.width / sr.width * W, oh = r.height / sr.height * H;
    var lay = mapLay(); return KTD.LEVELS.map(function (l, i) { return { x: ox + ow * lay[i].x / 100, y: oy + oh * lay[i].y / 100 }; });
  }
  function rngS(seed) { var a = seed >>> 0; return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function buildMapCache() {
    var cv = document.createElement('canvas'); cv.width = stage.canvas.width; cv.height = stage.canvas.height;
    G.mapScene = null;
    try { G.mapScene = RD.buildWorldMap(cv, W, H, mapLogical(), { worlds: CFG.WORLDS, unlocked: function (i) { return levelUnlocked(i + 2); } }); }
    catch (e) { var c = cv.getContext('2d'); c.setTransform(cv.width / W, 0, 0, cv.height / H, 0, 0); c.fillStyle = '#e4cd96'; c.fillRect(0, 0, W, H); if (window.console) console.error('world map paint failed', e); }
    G.mapCache = cv;
  }
  function drawMap(c, dt) {
    if (!G.mapCache || G.mapCache.width !== stage.canvas.width) buildMapCache();
    c.drawImage(G.mapCache, 0, 0, W, H);
    if (G.mapScene) { try { RD.drawWorldMapFx(c, G.mapScene, G.time); } catch (e) { G.mapScene = null; } }
  }
  window.addEventListener('ktd:resize', function () { G.mapCache = null; closeRing(); });

  /* ==========================================================================
     TOME OF LORE — encyclopedia / bestiary / mechanics guide (all data read live from CONFIG)
     ========================================================================== */
  var TOME = { tab: 'towers', sel: { towers: 'archer:base', bestiary: 'goblin', fusions: 'tempest' }, open: false };
  var TOME_TABS = ['towers', 'bestiary', 'spells'];
  window.__tomeClose = function () { if (TOME.open) tomeOpen(false); };
  function tomeOpen(v) { if (v && !TOME.guide) guideReset(); TOME.open = !!v; $('tome').classList.toggle('open', TOME.open); if (TOME.open) { tomeRender(); tomeLoop(true); AU.sfx('coin'); } else { tomeLoop(false); guideReset(); if (ALERT.resume) { ALERT.resume = false; if (B && !B.over && G.mode === 'battle' && B.paused) B.paused = false; } } }
  function bestiaryKnown() {   // enemy / boss ids met in battle (persistent) or in cleared levels
    var s = ST.seenEnemies(), id; for (id = 1; id <= 25; id++) if (ST.isLevelCleared(id)) { var lv = KTD.getLevel(id); if (lv) lv.waves.forEach(function (w) { w.groups.forEach(function (g) { s[g.type] = 1; }); if (w.boss) s[w.boss.type] = 1; }); }
    return s;
  }
  function tomeSeen() {   // null = everything unlocked (Admin Mode); otherwise the set of enemy / boss ids met
    if (ST.isAdmin()) return null; return bestiaryKnown();
  }

  /* sprites are drawn off-screen, measured, then scaled to fit the box with a safe margin so roofs, spires and boss heads are never clipped */
  var TOME_SCR = null;
  /* every Codex canvas is "live": it keeps its draw function, is fitted once (union bounds over a few animation phases so wings, axes and
     coils never clip), then redrawn each tick of the Codex loop with advancing time. Locked (???) silhouettes are drawn once and stay still. */
  var TOME_ANIMS = [], TOME_RAF = 0, TOME_LAST = 0, TOME_SKIP = false, TOME_PHASE = 0.45;
  function tomeIcon(w, h, fn, cls, margin, still, glyph) {
    if (TOME_SKIP && w < 160) return document.createElement('canvas');   // right-panel-only refresh: the left grid already holds its (static) icons
    var cv = document.createElement('canvas'); cv.width = w * 2; cv.height = h * 2; cv.className = 'ticon' + (cls ? ' ' + cls : '');
    try {
      var S = 800, ox = 400, oy = 620; if (!TOME_SCR) { TOME_SCR = document.createElement('canvas'); TOME_SCR.width = S; TOME_SCR.height = S; }
      var g = TOME_SCR.getContext('2d'), x0 = S, y0 = S, x1 = -1, y1 = -1, x, y, k, ph = still ? [0.3] : [0.3, 0.9, 1.6];
      for (k = 0; k < ph.length; k++) {
        g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, S, S); g.save(); g.translate(ox, oy); fn(g, ph[k]); g.restore();
        var d = g.getImageData(0, 0, S, S).data;
        for (y = 0; y < S; y++) for (x = 0; x < S; x++) if (d[(y * S + x) * 4 + 3] > 28) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      }
      if (x1 >= 0) {
        var m = margin == null ? 0.12 : margin, bw = x1 - x0 + 1, bh = y1 - y0 + 1, aw = w * 2 * (1 - 2 * m), ah = h * 2 * (1 - 2 * m), sc = Math.min(aw / bw, ah / bh, 2.6), dw = bw * sc, dh = bh * sc, c = cv.getContext('2d');
        var tx = (w * 2 - dw) / 2 - x0 * sc + ox * sc, ty = (h * 2 - dh) / 2 + h * 2 * 0.015 - y0 * sc + oy * sc;   // centred; the base sits a touch low
        var paint = function (t) { c.save(); try { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, cv.width, cv.height); c.setTransform(sc, 0, 0, sc, tx, ty); fn(c, t); } finally { c.restore(); } };
        paint(0.3); if (!still) TOME_ANIMS.push({ cv: cv, paint: paint });
      } else tomeGlyph(cv, glyph);
    } catch (e) { tomeGlyph(cv, glyph); }
    return cv;
  }
  function tomeGlyph(cv, glyph) {   // never leave a card blank: a drawn emblem stands in if a sprite cannot be rendered
    try { var c = cv.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, cv.width, cv.height); c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = Math.round(cv.height * 0.5) + 'px serif'; c.fillText(glyph || '⚔', cv.width / 2, cv.height / 2); } catch (e) { /* nothing more to do */ }
  }
  function tomeTick(now) {
    TOME_RAF = 0; if (!TOME.open) return;
    TOME_RAF = requestAnimationFrame(tomeTick);
    if (document.hidden || now - TOME_LAST < 41) return;
    var dt = Math.min(0.1, (now - TOME_LAST) / 1000); TOME_LAST = now;
    try { RD.update(dt * TOME_PHASE); } catch (e) { /* time source only */ }
    var t = (performance.now() / 1000) * TOME_PHASE;
    for (var i = 0; i < TOME_ANIMS.length; i++) { var a = TOME_ANIMS[i]; if (!a.cv.isConnected) continue; try { a.paint(t); } catch (e) { a.paint = function () {}; } }
  }
  function tomeLoop(on_) {
    if (on_) { if (!TOME_RAF) { TOME_LAST = 0; TOME_RAF = requestAnimationFrame(tomeTick); } }
    else { if (TOME_RAF) cancelAnimationFrame(TOME_RAF); TOME_RAF = 0; TOME_ANIMS.length = 0; }
  }
  var TOME_TG = { archer: '🏹', barracks: '🛡', mage: '🔮', artillery: '💣' };
  function towerIcon(type, tier, spec, big) {
    return tomeIcon(big ? 160 : 100, big ? 160 : 104, function (c, t) { RD.drawTower(c, { type: type, tier: tier, spec: spec, x: 0, y: 0, aim: Math.sin(t * 0.9) * 0.9, fire: Math.max(0, 1 - (t % 2.4) * 3), id: 1 }); }, '', big ? 0.1 : 0.12, !big, TOME_TG[type] || '🏰');
  }
  function enemyIcon(type, boss, big, locked) {
    var d = boss ? CFG.BOSSES[type] : CFG.ENEMIES[type];
    return tomeIcon(big ? 180 : 110, big ? 180 : 110, function (c, t) { RD.drawEnemy(c, { type: type, x: 0, y: 0, dir: 1, anim: 'WALK', t: t, id: 1, speed: 40, flying: !!(d && d.flying) }); }, locked ? 'locked' : '', big ? 0.1 : 0.12, locked || !big, boss ? '👑' : '👹');
  }
  function soldierIcon(kind, big) {
    return tomeIcon(big ? 180 : 110, big ? 180 : 110, function (c, t) { RD.drawSoldier(c, { kind: kind, x: 0, y: 0, dir: 1, anim: Math.floor(t / 2.5) % 2 ? 'IDLE' : 'WALK', t: t, id: 1, hp: 1, maxHp: 1 }); }, '', big ? 0.1 : 0.12, !big, '🛡');
  }
  function tmCap(k) { return String(k).charAt(0).toUpperCase() + String(k).slice(1); }
  function tmEl(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function tmBar(label, val, max, txt) { var p = Math.max(0.04, Math.min(1, Math.sqrt(Math.max(0, val) / (max || 1)))); return '<div class="tstat"><span>' + label + '</span><i class="tbar"><b style="width:' + (p * 100).toFixed(0) + '%"></b></i><em>' + txt + '</em></div>'; }
  function tmPct(v) { return Math.round(v * 100) + '%'; }
  function tmRng(a) { return a[0] + '–' + a[1]; }

  /* ----- towers ----- */
  function towerEntries() {
    var out = []; CFG.TOWER_ORDER.forEach(function (k) {
      var T = CFG.TOWERS[k]; out.push({ id: k + ':base', type: k, tier: 3, spec: null, name: T.name, lore: T.desc, st: CFG.towerStat(k, 3), T: T, base: true });
      Object.keys(T.specs).forEach(function (s) { out.push({ id: k + ':' + s, type: k, tier: 4, spec: s, name: T.specs[s].name, lore: T.specs[s].desc, st: CFG.towerStat(k, 4, s), T: T, base: false }); });
    }); return out;
  }
  function towerNums(e) {
    var st = e.st, sd = st.soldier;
    return e.type === 'barracks' ? { dmg: (sd.dmg[0] + sd.dmg[1]) / 2, dtxt: tmRng(sd.dmg), cd: sd.cd, range: st.rally, rtxt: st.rally + ' rally' } : { dmg: (st.dmg[0] + st.dmg[1]) / 2, dtxt: tmRng(st.dmg), cd: st.cd, range: st.range, rtxt: st.range + '' };
  }
  function towerAbilities(e) {
    var st = e.st, a = [], T = e.T; a.push(e.type === 'barracks' ? 'Trains ' + st.soldier.kind.replace(/([A-Z])/g, ' $1').toLowerCase() + 's (' + st.count + ' soldiers, ' + st.soldier.hp + ' HP, ' + tmPct(st.soldier.armor) + ' armour)' : (st.targets === 'both' ? 'Hits ground and flying foes' : 'Ground targets only'));
    if (st.poison) a.push('Poison: ' + st.poison.dps + ' dmg/s for ' + st.poison.t + 's'); if (st.pierce) a.push('Ignores ' + tmPct(st.pierce) + ' of armour'); if (st.splash) a.push('Splash radius ' + st.splash + 'px'); if (st.chain) a.push('Chain lightning: up to ' + st.chain + ' foes');
    if (st.curse) a.push('Curse: +' + tmPct(st.curse.mul - 1) + ' damage taken for ' + st.curse.t + 's'); if (st.slow) a.push('Slows by ' + tmPct(st.slow.amt) + ' for ' + st.slow.t + 's'); if (st.burn) a.push('Burning ground: ' + st.burn.dps + ' dmg/s for ' + st.burn.t + 's');
    if (st.shred) a.push('Shreds magic resistance (up to −' + tmPct(st.shred.max) + ' for ' + st.shred.t + 's)'); if (st.aura) a.push('War-standard: +' + tmPct(st.aura.range) + ' range to towers within ' + st.aura.radius + 'px'); if (st.quake) a.push('360° quake: hits all ground foes within ' + st.quake.radius + 'px'); if (st.soldier && st.soldier.whirl) a.push('Whirlwind slash every ' + st.soldier.whirl.every + ' blows (' + st.soldier.whirl.radius + 'px)'); if (st.soldier && st.soldier.axe) a.push('Throws axes at flyers and casters (' + st.soldier.axe.range + 'px)');
    if (st.heal) a.push('Heals allies ' + st.heal + ' HP/s'); if (st.soldier && st.soldier.dodge) a.push('Dodges ' + tmPct(st.soldier.dodge) + ' of blows'); if (st.soldier && st.soldier.crit) a.push(tmPct(st.soldier.crit) + ' critical-hit chance');
    if (e.type !== 'barracks' && st.dmgType === 'magic') a.push('Magic damage — ignores armour'); if (e.type === 'barracks') a.push('Soldiers block the road; set a rally point');
    return a;
  }
  function renderTowers(L, R) {
    var list = towerEntries(), sel = list.filter(function (x) { return x.id === TOME.sel.towers; })[0] || list[0], mx = { dmg: 1, spd: 1, rng: 1 };
    list.forEach(function (e) { var n = towerNums(e); mx.dmg = Math.max(mx.dmg, n.dmg); mx.spd = Math.max(mx.spd, 1 / n.cd); mx.rng = Math.max(mx.rng, n.range); });
    L.appendChild(tmEl('h3', 'tome-h', 'Towers &amp; Specialisations'));
    L.appendChild(tmEl('p', 'tome-sub', 'Four base towers, each with three Tier&nbsp;IV specialisations. Tap an entry to read its lore.'));
    var grid = tmEl('div', 'tgrid');
    list.forEach(function (e) {
      var b = tmEl('button', 'tcard' + (e.id === sel.id ? ' sel' : '') + (e.base ? ' base' : '')); b.type = 'button'; b.appendChild(towerIcon(e.type, e.tier, e.spec, false)); b.appendChild(tmEl('span', 'tname', esc(e.name)));
      b.appendChild(tmEl('span', 'ttag', e.base ? 'Base' : 'Tier IV')); on(b, 'click', function () { TOME.sel.towers = e.id; tomeSelect(b); }); grid.appendChild(b);
    }); L.appendChild(grid);
    var n = towerNums(sel), T = sel.T, cost = sel.base ? 'Build ' + T.tiers[0].cost + 'g · upgrade ' + T.tiers[1].cost + 'g, ' + T.tiers[2].cost + 'g' : 'Specialise for ' + T.specs[sel.spec].cost + 'g (needs Tier III)';
    var head = tmEl('div', 'tdet-head'); head.appendChild(towerIcon(sel.type, sel.tier, sel.spec, true)); head.appendChild(tmEl('div', 'tdet-title', '<h3>' + esc(sel.name) + '</h3><span class="tcost">' + esc(cost) + '</span><span class="ttag">' + (sel.base ? 'Tier I – III: ' + T.tiers.map(function (t) { return esc(t.name); }).join(' → ') : 'Tier IV specialisation of the ' + esc(T.name)) + '</span>'));
    R.appendChild(head); R.appendChild(tmEl('p', 'tlore', '“' + esc(sel.lore) + '”'));
    R.appendChild(tmEl('div', 'tstats', tmBar('Damage', n.dmg, mx.dmg, n.dtxt) + tmBar('Attack Speed', 1 / n.cd, mx.spd, (1 / n.cd).toFixed(2) + '/s') + tmBar(sel.type === 'barracks' ? 'Rally Range' : 'Range', n.range, mx.rng, n.rtxt) + '<div class="tstat plain"><span>Damage Type</span><em>' + (sel.st.dmgType === 'magic' ? '✦ Magic' : '⚔ Physical') + '</em></div>'));
    R.appendChild(tmEl('h4', 'tome-h2', 'Special Abilities')); R.appendChild(tmEl('ul', 'tlist', towerAbilities(sel).map(function (a) { return '<li>' + esc(a) + '</li>'; }).join('')));
  }

  /* ----- bestiary ----- */
  function enemyTraits(d, boss) {
    var t = []; if (d.flying) t.push('Flying — soars over barracks'); if (d.heal) t.push('Heals nearby allies ' + d.heal.amt + ' HP every ' + d.heal.every + 's'); if (d.dodge) t.push('Dodges ' + tmPct(d.dodge) + ' of attacks'); if (d.ethereal) t.push('Ethereal — barely harmed by blades');
    if (d.mres < 0) t.push('Brittle to magic'); if (d.armor >= 0.5) t.push('Heavily armoured — use magic'); if (d.mres >= 0.4) t.push('Highly resistant to magic'); if (d.speed >= 100) t.push('Sprints down the road'); if (d.hp >= 500 && !boss) t.push('Massive — takes many hits');
    if (d.sapper) t.push('Powder keg: on death or contact it blasts, stunning Barracks soldiers for ' + d.sapper.stun + 's'); if (d.aura) t.push('Nature aura every ' + d.aura.every + 's: heals nearby enemies ' + tmPct(d.aura.pct) + ' of max HP'); if (d.chill) t.push('Freezing slams: chilled soldiers attack ' + tmPct(d.chill.slow) + ' slower'); if (d.airVuln) t.push('Archer towers deal +' + tmPct(d.airVuln - 1) + ' damage to it'); if (d.split) t.push('Splits into ' + d.split.count + ' Magma Imps on death'); if (d.rune) t.push('Rune shield negates one heavy hit every ' + d.rune.every + 's'); if (d.blink) t.push('Blinks ' + d.blink.dist + 'px forward the first time it drops below ' + tmPct(d.blink.below) + ' HP'); if (d.summon) t.push('Every ' + d.summon.every + 's pauses to raise ' + d.summon.count + ' skeletal thralls');
    if (boss && d.phases) d.phases.forEach(function (p, i) { var ab = (p.abilities || []).map(function (a) { return a.type + (a.enemy ? ' ' + a.enemy + ' ×' + a.count : ''); }).join(', '); if (i) t.push('Phase ' + (i + 1) + ' (below ' + tmPct(p.at) + ' HP)' + (ab ? ': ' + ab : '') + (p.mods && p.mods.speedMul ? ' · speed ×' + p.mods.speedMul : '')); });
    return t.length ? t : ['No special traits'];
  }
  function renderBestiary(L, R) {
    var seen = tomeSeen(), ek = Object.keys(CFG.ENEMIES), bk = Object.keys(CFG.BOSSES), sel = TOME.sel.bestiary; var ak = (RD.SOLDIER_KINDS || []).slice(); if (ek.indexOf(sel) < 0 && bk.indexOf(sel) < 0 && !(String(sel).indexOf('ally:') === 0 && ak.indexOf(sel.slice(5)) >= 0)) sel = ek[0];
    function known(k) { return !seen || !!seen[k]; }
    function cards(keys, boss, title) {
      L.appendChild(tmEl('h3', 'tome-h' + (boss ? ' boss' : ''), title)); var g = tmEl('div', 'tgrid');
      keys.forEach(function (k) {
        var d = boss ? CFG.BOSSES[k] : CFG.ENEMIES[k], ok = known(k), b = tmEl('button', 'tcard' + (k === sel ? ' sel' : '') + (ok ? '' : ' unk') + (boss ? ' bosscard' : '')); b.type = 'button';
        b.appendChild(enemyIcon(k, boss, false, !ok)); b.appendChild(tmEl('span', 'tname', ok ? esc(d.name) : '???')); on(b, 'click', function () { TOME.sel.bestiary = k; tomeSelect(b); }); g.appendChild(b);
      }); L.appendChild(g);
    }
    cards(ek, false, 'Enemies'); cards(bk, true, 'Bosses');
    if (ak.length) {
      L.appendChild(tmEl('h3', 'tome-h', 'Allies')); var ag = tmEl('div', 'tgrid');
      ak.forEach(function (k) {
        var b = tmEl('button', 'tcard' + (sel === 'ally:' + k ? ' sel' : '')); b.type = 'button'; b.appendChild(soldierIcon(k, false)); b.appendChild(tmEl('span', 'tname', esc(tmCap(k))));
        on(b, 'click', function () { TOME.sel.bestiary = 'ally:' + k; tomeSelect(b); }); ag.appendChild(b);
      }); L.appendChild(ag);
      if (String(sel).indexOf('ally:') === 0) {
        var kk = sel.slice(5), hd = tmEl('div', 'tdet-head'); hd.appendChild(soldierIcon(kk, true));
        hd.appendChild(tmEl('div', 'tdet-title', '<h3>' + esc(tmCap(kk)) + '</h3><span class="ttag">Allied unit</span>')); R.appendChild(hd);
        R.appendChild(tmEl('p', 'tlore', '“' + (kk === 'reinforcement' ? 'Called by your horn, they hold the road until the last man falls.' : 'Raised from a Barracks and sworn to hold the line.') + '”')); return;
      }
    }
    var boss = bk.indexOf(sel) >= 0, d = boss ? CFG.BOSSES[sel] : CFG.ENEMIES[sel], ok = known(sel);
    var head = tmEl('div', 'tdet-head'); head.appendChild(enemyIcon(sel, boss, true, !ok));
    head.appendChild(tmEl('div', 'tdet-title', '<h3>' + (ok ? esc(d.name) : '???') + '</h3><span class="ttag">' + (boss ? 'Region Boss' : (d.flying ? 'Flying enemy' : 'Ground enemy')) + '</span>' + (ok ? '' : '<span class="tcost">Not yet encountered — clear a level where it appears.</span>')));
    R.appendChild(head);
    if (!ok) { R.appendChild(tmEl('p', 'tlore', '“???”')); R.appendChild(tmEl('div', 'tstats', ['Health', 'Speed', 'Armor', 'Magic Resist', 'Gold Bounty', 'Lives Taken'].map(function (l) { return '<div class="tstat plain"><span>' + l + '</span><em>???</em></div>'; }).join(''))); return; }
    var maxHp = boss ? 11000 : 900;
    R.appendChild(tmEl('p', 'tlore', '“' + esc(d.blurb || d.desc) + '”'));
    R.appendChild(tmEl('div', 'tstats', tmBar('Health', d.hp, maxHp, d.hp) + tmBar('Speed', d.speed, 120, d.speed) + tmBar('Armor', d.armor, 0.7, tmPct(d.armor)) + tmBar('Magic Resist', Math.max(0, d.mres), 0.7, (d.mres < 0 ? '−' + tmPct(-d.mres) + ' (weak)' : tmPct(d.mres)))
      + '<div class="tstat plain"><span>Gold Bounty</span><em>🪙 ' + d.gold + '</em></div><div class="tstat plain"><span>Lives Taken</span><em>♥ ' + d.lives + '</em></div>'));
    R.appendChild(tmEl('h4', 'tome-h2', 'Special Traits')); R.appendChild(tmEl('ul', 'tlist', enemyTraits(d, boss).map(function (a) { return '<li>' + esc(a) + '</li>'; }).join('')));
  }

  /* ----- fusions: 12 Tier-4.5 hybrids + 4 Tier-V paragons ----- */
  var FUSION_LORE = {
    tempest: 'Where the ranger’s poison meets the storm-caller’s wrath, the grove itself rises to fight — and the wind carries the venom.', mortar: 'A garrison’s patience, a gunnery master’s hunger. It fires once, and the horizon changes.',
    railgun: 'Crossbow limbs strung with coiled lightning: the shot is already home before the string stops humming.', sanctum: 'Light poured through a mage’s crystal and into the paladins’ shields; evil breaks upon it and returns twofold.',
    crypt: 'The Guild learned that the dead make the best recruits — and the quietest.', arena: 'The Barbarian’s axe and the Seismic Cannon agree on one thing: the ground should shake first.',
    sylvan: 'Rangers share their pack. Where the paladins stand, the forest quietly stands with them.', bounty: 'Every contract is a promise. The Syndicate pays double for the proof.',
    skirmish: 'Harpoons on the wall, axes in the yard: nothing that passes the gate gets to retreat.', bombard: 'A shell that never quite stops burning — the ground itself keeps the grudge.',
    obelisk: 'A monolith of bone and basalt. The earth shudders; the fallen stand and detonate.', conduit: 'Two spires and one unbroken arc of lightning. Walk between them if you dare.',
    'p:archer': 'Three fortresses of the bow, folded into one legend. Its shadow alone can fell an army.', 'p:barracks': 'Three champions who have never known defeat — only a short rest before the next battle.',
    'p:mage': 'The stars answer to a single spire. What dies beneath it rises to serve.', 'p:artillery': 'The final argument of kings. It does not aim; it decides.'
  };
  function hybridStat(h) {
    var st = cloneStat(CFG.towerStat(h.core[0], 4, h.core[1]));
    if (h.dmgMul && st.dmg) st.dmg = [st.dmg[0] * h.dmgMul, st.dmg[1] * h.dmgMul];
    if (h.set) Object.keys(h.set).forEach(function (k) { st[k] = cloneStat({ v: h.set[k] }).v; });
    if (h.soldier && st.soldier) { var s2 = cloneStat(st.soldier); Object.keys(h.soldier).forEach(function (k) { s2[k] = h.soldier[k]; }); st.soldier = s2; }
    return st;
  }
  function fusionEntries() {
    var out = [], CL = { archer: 'Archer', barracks: 'Barracks', mage: 'Mage', artillery: 'Artillery' };
    CFG.HYBRIDS.forEach(function (h) { var a = CFG.TOWERS[h.core[0]].specs[h.core[1]], b = CFG.TOWERS[h.link[0]].specs[h.link[1]]; out.push({ id: h.id, kind: 'hybrid', h: h, type: h.core[0], name: h.name, icon: h.icon, col: h.col, st: hybridStat(h), T: CFG.TOWERS[h.core[0]], lore: FUSION_LORE[h.id], desc: h.desc, a: a, b: b, hint: CL[h.core[0]] + ' + ' + CL[h.link[0]], cost: h.cost }); });
    Object.keys(CFG.PARAGONS).forEach(function (k) { var P = CFG.PARAGONS[k], st = cloneStat(P.stat); out.push({ id: 'p:' + k, kind: 'paragon', type: k, name: P.name, icon: P.icon, col: P.col, st: st, T: CFG.TOWERS[k], lore: FUSION_LORE['p:' + k], desc: P.desc, hint: 'All 3 Tier IV ' + CL[k] + ' towers', cost: P.cost }); });
    return out;
  }
  function fusionDraw(e) {
    return function (c, t) {
      var base = { x: 0, y: 0, aim: Math.sin(t * 0.9) * 0.9, fire: Math.max(0, 1 - (t % 2.4) * 3), id: 1 };
      if (e.kind === 'paragon') { RD.drawTower(c, { type: e.type, tier: 5, spec: 'p', x: 0, y: 0, aim: base.aim, fire: base.fire, id: 1, para: { deg: 100 } }); return; }
      var h = e.h; RD.drawTower(c, { type: h.core[0], tier: 4, spec: h.core[1], x: 0, y: 0, aim: base.aim, fire: base.fire, id: 1, fx: { col: h.col, role: 'core', id: h.id } });
    };
  }
  function fusionIcon(e, big, locked) {
    return tomeIcon(big ? 200 : 118, big ? 180 : 112, fusionDraw(e), locked ? 'locked' : '', big ? 0.08 : 0.1, !!locked || !big, e.kind === 'paragon' ? '👑' : '⚗');
  }
  function renderFusions(L, R) {
    var list = fusionEntries(), adm = ST.isAdmin(), sel = list.filter(function (x) { return x.id === TOME.sel.fusions; })[0] || list[0], n = 0, mx = { dmg: 1, spd: 1, rng: 1 };
    function known(e) { return adm || ST.hasFusion(e.id); }
    list.forEach(function (e) { if (known(e)) n++; var q = towerNums(e); mx.dmg = Math.max(mx.dmg, q.dmg); mx.spd = Math.max(mx.spd, 1 / q.cd); mx.rng = Math.min(600, Math.max(mx.rng, q.range)); });
    L.appendChild(tmEl('h3', 'tome-h', 'Fusions &amp; Paragons'));
    L.appendChild(tmEl('p', 'tome-sub', n + ' / ' + list.length + ' discovered. Fuse two different Tier&nbsp;IV towers on neighbouring plots, or ascend all three specialisations of one class. A first discovery pays an upgrade-star reward.'));
    [['hybrid', 'Hybrid Fusions (12)'], ['paragon', 'Paragon Towers (4)']].forEach(function (grp) {
      L.appendChild(tmEl('h3', 'tome-h' + (grp[0] === 'paragon' ? ' boss' : ''), grp[1])); var g = tmEl('div', 'tgrid');
      list.filter(function (e) { return e.kind === grp[0]; }).forEach(function (e) {
        var ok = known(e), b = tmEl('button', 'tcard fus' + (e.id === sel.id ? ' sel' : '') + (ok ? '' : ' unk') + (e.kind === 'paragon' ? ' bosscard' : '')); b.type = 'button';
        b.appendChild(fusionIcon(e, false, !ok)); b.appendChild(tmEl('span', 'tname', ok ? esc(e.name) : '???')); b.appendChild(tmEl('span', 'ttag', ok ? (e.kind === 'paragon' ? 'Paragon' : 'Hybrid') : esc(e.hint)));
        on(b, 'click', function () { TOME.sel.fusions = e.id; tomeSelect(b); }); g.appendChild(b);
      }); L.appendChild(g);
    });
    var ok = known(sel), head = tmEl('div', 'tdet-head'); head.appendChild(fusionIcon(sel, true, !ok));
    head.appendChild(tmEl('div', 'tdet-title', '<h3>' + (ok ? esc(sel.name) : '???') + '</h3><span class="ttag">' + (sel.kind === 'paragon' ? 'Tier V Paragon' : 'Tier 4.5 Hybrid') + '</span>' + (ok ? '<span class="tcost">' + (sel.kind === 'paragon' ? 'Ascend for ' : 'Fuse for ') + sel.cost + 'g</span>' : '<span class="tcost">Undiscovered — hint: ' + esc(sel.hint) + '</span>')));
    R.appendChild(head);
    if (!ok) { R.appendChild(tmEl('p', 'tlore', '“???”')); R.appendChild(tmEl('div', 'tstats', ['Damage', 'Attack Speed', 'Range'].map(function (l) { return '<div class="tstat plain"><span>' + l + '</span><em>???</em></div>'; }).join(''))); R.appendChild(tmEl('p', 'tome-sub', 'Discover it in battle to unlock its preview, stats and lore. First discovery: +' + (sel.kind === 'paragon' ? 2 : 1) + ' ★ upgrade star' + (sel.kind === 'paragon' ? 's' : '') + '.')); return; }
    R.appendChild(tmEl('p', 'tlore', '“' + esc(sel.lore || sel.desc) + '”'));
    if (sel.kind === 'hybrid') R.appendChild(tmEl('div', 'frecipe', '<span class="fchip">' + sel.a.icon + ' ' + esc(sel.a.name) + '<small>core</small></span><b>+</b><span class="fchip">' + sel.b.icon + ' ' + esc(sel.b.name) + '<small>altar</small></span><b>=</b><span class="fchip res">' + sel.icon + ' ' + esc(sel.name) + '</span>'));
    else R.appendChild(tmEl('div', 'frecipe', '<span class="fchip">Rangers/Holy/…</span><b>×3</b><span class="fchip res">' + sel.icon + ' ' + esc(sel.name) + '</span>'.replace('Rangers/Holy/…', 'All three ' + esc(sel.T.name) + ' specialisations')));
    var q = towerNums(sel);
    R.appendChild(tmEl('div', 'tstats', tmBar('Damage', q.dmg, mx.dmg, q.dtxt) + tmBar('Attack Speed', 1 / q.cd, mx.spd, (1 / q.cd).toFixed(2) + '/s') + tmBar(sel.type === 'barracks' ? 'Rally Range' : 'Range', Math.min(q.range, 600), mx.rng, sel.st.rally > 5000 ? 'Map-wide' : q.rtxt)));
    var ab = [sel.desc]; try { towerAbilities(sel).forEach(function (a) { ab.push(a); }); } catch (er) { /* abilities list is optional */ }
    R.appendChild(tmEl('h4', 'tome-h2', 'Abilities')); R.appendChild(tmEl('ul', 'tlist', ab.map(function (a) { return '<li>' + esc(a) + '</li>'; }).join('')));
    if (sel.kind === 'paragon') R.appendChild(tmEl('p', 'tome-sub', 'Degree 1–100 from the absorbed towers’ kills and gold. Modes: Pure Damage · Crowd Control · Summon / Support.' + (ST.unboundMastery() ? '' : ' Only one Paragon may be active at a time until Unbound Mastery is earned.')));
    R.appendChild(tmEl('p', 'tome-sub', adm ? 'Admin Mode: shown for preview.' : '✔ Discovered — first-discovery reward claimed.'));
  }

  /* ----- spells & mechanics ----- */
  function renderSpells(L, R) {
    var S = CFG.SPELLS, D = CFG.DIFFICULTY, E = CFG.EARLY_CALL;
    L.appendChild(tmEl('h3', 'tome-h', 'Spells')); L.appendChild(tmEl('p', 'tome-sub', 'Two powers answer to your call in every battle. Arm one, then tap the battlefield.'));
    L.appendChild(tmEl('div', 'tspell', '<div class="spell-btn tome-sb"><span class="spell-ico fire"></span></div><div><h4>' + esc(S.rain.name) + ' <small>[2]</small></h4><p>' + esc(S.rain.desc) + '</p><ul class="tlist"><li>' + S.rain.meteors + ' meteors in a ' + S.rain.radius + 'px area, ' + S.rain.dmg + ' damage each (' + S.rain.blast + 'px blast)</li><li>Leaves burning ground: ' + S.rain.burn.dps + ' dmg/s for ' + S.rain.burn.t + 's</li><li>Cooldown ' + S.rain.cooldown + 's</li></ul></div>'));
    L.appendChild(tmEl('div', 'tspell', '<div class="spell-btn tome-sb"><span class="spell-ico reinf"></span></div><div><h4>' + esc(S.reinforce.name) + ' <small>[1]</small></h4><p>' + esc(S.reinforce.desc) + '</p><ul class="tlist"><li>' + S.reinforce.count + ' soldiers (' + S.reinforce.soldier.hp + ' HP, ' + tmRng(S.reinforce.soldier.dmg) + ' damage) for ' + S.reinforce.life + 's</li><li>Place them anywhere on the road to block foes</li><li>Cooldown ' + S.reinforce.cooldown + 's</li></ul></div>'));
    R.appendChild(tmEl('h3', 'tome-h', 'Mechanics'));
    R.appendChild(tmEl('div', 'tmech', '<h4>Calling Waves Early <small>[Space]</small></h4><p>Don’t wait for the countdown: tap the horn to send the next wave at once. Every second left on the timer pays <b>' + E.goldPerSecond + ' gold</b> (up to <b>' + E.cap + '</b>). The more confident the call, the richer the reward.</p>'));
    var rows = CFG.DIFFICULTY_ORDER.map(function (k) { var d = D[k]; return '<div class="tdiff"><span class="ring ring-' + k + '"></span><div><b>' + esc(d.name) + '</b> <small>' + d.badge + '</small><p>' + esc(d.desc) + '</p><span class="tdl">Foe HP ×' + d.hp + ' · Speed ×' + d.speed + ' · Gold ×' + d.gold + ' · ' + d.lives + ' lives · 3★ with ≤' + d.stars[0] + ' lost, 2★ with ≤' + d.stars[1] + '</span></div></div>'; }).join('');
    R.appendChild(tmEl('div', 'tmech', '<h4>Difficulty Tiers</h4><p>Beat a level on any tier to earn stars. The border around a cleared level on the map shows the hardest tier you have conquered:</p>' + rows));
  }

  /* clicking a card only moves the highlight and rebuilds the right-hand detail panel; the left grid (and its scroll position) is left alone */
  function tomeSelect(card) {
    var L = $('tome-left'), cs = L.querySelectorAll('.tcard'), i; for (i = 0; i < cs.length; i++) { cs[i].classList.remove('sel'); cs[i].classList.remove('active'); }
    card.classList.add('sel'); card.classList.add('active'); tomeRender(true);
  }
  function tomeRender(rightOnly) {
    var L = $('tome-left'), R = $('tome-right'), keep = L.scrollTop;
    R.innerHTML = ''; TOME_ANIMS.length = 0;
    if (rightOnly) { L = document.createElement('div'); TOME_SKIP = true; } else { L.innerHTML = ''; }
    Array.prototype.forEach.call($('tome-tabs').children, function (b) { b.classList.toggle('active', b.getAttribute('data-tab') === TOME.tab); });
    try { if (TOME.tab === 'towers') renderTowers(L, R); else if (TOME.tab === 'bestiary') renderBestiary(L, R); else if (TOME.tab === 'fusions') renderFusions(L, R); else renderSpells(L, R); }
    catch (err) { L.appendChild(tmEl('p', 'tome-sub', 'The pages are smudged… (' + esc(err && err.message) + ')')); }
    TOME_SKIP = false; R.scrollTop = 0; if (!rightOnly) $('tome-left').scrollTop = 0; else $('tome-left').scrollTop = keep;
  }
  on($('map-tome'), 'click', function () { tomeOpen(true); });
  /* ----- in-battle Tower & Fusion Tome: pauses the match, shows only Tower Evolutions + Fusions & Paragons, restores the previous pause state on close ----- */
  var GUIDE_LBL = { towers: 'Tower Evolutions', fusions: 'Fusions &amp; Paragons' };
  function guideOpen() {
    if (!B || B.over || G.mode !== 'battle' || TOME.open) return;
    closeRing(); B.mode = null; if (B.hero) B.hero.sel = false; renderSpellButtons();
    ALERT.resume = !B.paused; B.paused = true; TOME.guide = true; $('tome').classList.add('guide');
    Array.prototype.forEach.call($('tome-tabs').children, function (b) { var k = b.getAttribute('data-tab'); if (!b.hasAttribute('data-lbl')) b.setAttribute('data-lbl', b.innerHTML); if (GUIDE_LBL[k]) b.innerHTML = GUIDE_LBL[k]; });
    if (TOME.tab !== 'towers' && TOME.tab !== 'fusions') TOME.tab = 'towers';
    tomeOpen(true);
  }
  function guideReset() {
    if (!TOME.guide) return; TOME.guide = false; $('tome').classList.remove('guide');
    Array.prototype.forEach.call($('tome-tabs').children, function (b) { if (b.hasAttribute('data-lbl')) b.innerHTML = b.getAttribute('data-lbl'); });
  }
  on($('hud-guide'), 'click', function (e) { e.stopPropagation(); guideOpen(); });
  on($('tome-resume'), 'click', function () { tomeOpen(false); });
  on($('tome-close'), 'click', function () { tomeOpen(false); });
  on($('tome'), 'click', function (e) { if (e.target === $('tome')) tomeOpen(false); });
  Array.prototype.forEach.call($('tome-tabs').children, function (b) { on(b, 'click', function () { TOME.tab = b.getAttribute('data-tab'); tomeRender(); }); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && TOME.open) { tomeOpen(false); e.stopPropagation(); } }, true);


  /* ==========================================================================
     BATTLE — simulation
     ========================================================================== */
  var B = null, TP = { x: 0, y: 0, dx: 1, dy: 0 };

  function buildPath(lv, i) {
    var s = RD.pathSamples(lv, i, 4), n = s.length, p = { xs: [], ys: [], ds: [], len: s[n - 1].d };
    s.forEach(function (q) { p.xs.push(q.x); p.ys.push(q.y); p.ds.push(q.d); });
    p.inv = []; for (var si = 0; si < n; si++) p.inv.push(si + 1 < n ? 1 / ((p.ds[si + 1] - p.ds[si]) || 1) : 1);   // per-segment 1/length, computed once per level
    var dx = p.xs[n - 1] - p.xs[0], dy = p.ys[n - 1] - p.ys[0]; p.chord = Math.hypot(dx, dy); return p;
  }
  function posAt(p, d) {
    var ds = p.ds, n = ds.length, lo = 0, hi = n - 1;
    if (d <= 0) { TP.x = p.xs[0]; TP.y = p.ys[0]; TP.dx = p.xs[1] - p.xs[0]; TP.dy = p.ys[1] - p.ys[0]; return TP; }
    if (d >= ds[n - 1]) { TP.x = p.xs[n - 1]; TP.y = p.ys[n - 1]; TP.dx = p.xs[n - 1] - p.xs[n - 2]; TP.dy = p.ys[n - 1] - p.ys[n - 2]; return TP; }
    while (hi - lo > 1) { var m = (lo + hi) >> 1; if (ds[m] <= d) lo = m; else hi = m; }
    var f = (d - ds[lo]) * p.inv[lo]; f = f < 0 ? 0 : f > 1 ? 1 : f;
    TP.x = p.xs[lo] + (p.xs[hi] - p.xs[lo]) * f; TP.y = p.ys[lo] + (p.ys[hi] - p.ys[lo]) * f; TP.dx = p.xs[hi] - p.xs[lo]; TP.dy = p.ys[hi] - p.ys[lo]; return TP;
  }
  function nearestPathPoint(x, y) {
    var best = null, bd = 1e9; B.paths.forEach(function (p) { for (var i = 0; i < p.xs.length; i += 3) { var d = Math.hypot(p.xs[i] - x, p.ys[i] - y); if (d < bd) { bd = d; best = { x: p.xs[i], y: p.ys[i], d: d }; } } }); return best;
  }

  function startBattle(id, diff) {
    var lv = KTD.getLevel(id), d = CFG.DIFFICULTY[diff] || CFG.DIFFICULTY.normal, mods = CFG.upgradeMods(ST.getUpgrades());
    FX.clear(); G.lastLevel = id; alertReset(); 
    B = { id: id, lv: lv, diff: diff, d: d, mods: mods, time: 0, over: false, paused: false, speed: 1, nid: 1, gold: Math.round(lv.startGold * d.startGold + (mods.startGold || 0)), lives: d.lives + (mods.lives || 0), livesLost: 0, kills: 0, earned: 0,
      enemies: [], soldiers: [], towers: [], proj: [], queue: [], meteors: [], paths: lv.paths.map(function (p, i) { return buildPath(lv, i); }), bg: RD.buildBackground(lv),
      slots: lv.slots.map(function (s, i) { return { x: s.x, y: s.y, tower: null, i: i }; }), waveIdx: 0, wavesStarted: 0, waveTimer: 24, bossRef: null, blizzard: false,
      cd: { rain: 0, reinforce: 0 }, mode: null, modeTower: null, ring: null, ptr: { x: 640, y: 360, in: false }, banner: null, bannerT: 0, intT: 0, ghost: 1, flash: 0, alertSlot: -1, builtT4: false, pools: [], sky: [], dmgAll: 0, hist: [], fusions: 0, paragons: 0 };
    B.egg = placeEgg(lv, B.paths, B.slots); heroInit();
    ADM.infGold = false; ADM.oneHit = false; speedIcon(1); admSyncToggles(); $('boss-bar').classList.add('hidden'); $('btn-call-wave').classList.remove('hidden');
    if (TOME.open) tomeOpen(false); tomeLoop(false); hudCache = {}; show('hud'); hudUpdate(); AU.setTheme('battle'); setBanner(esc(lv.name) + '<br><small>' + lv.waves.length + ' waves approach — build your defences!</small>', 3.6); waveWarn();
    renderSpellButtons();
  }
  function setBanner(html, t) { B.banner = html; B.bannerT = t || 2.5; }

  /* ---- stats with global-upgrade modifiers ---- */
  function costMod(type) { var m = B.mods; return type === 'mage' ? (m.mageCost || 0) : type === 'artillery' ? (m.artCost || 0) : 0; }
  function priceFor(type, tier, spec) { var base = CFG.towerStat(type, tier, spec).cost; return Math.max(1, Math.round(base * (1 + costMod(type)))); }
  function cloneStat(o) { var r = {}, k; for (k in o) { var v = o[k]; r[k] = v && typeof v === 'object' && !Array.isArray(v) ? cloneStat(v) : Array.isArray(v) ? v.map(function (q) { return q && typeof q === 'object' ? cloneStat(q) : q; }) : v; } return r; }
  function modSoldier(base, m) {
    var s = cloneStat(base); s.hp *= 1 + (m.soldierHp || 0); s.dmg = [s.dmg[0] * (1 + (m.soldierDmg || 0)), s.dmg[1] * (1 + (m.soldierDmg || 0))];
    if (m.soldierArmor) s.armor = Math.min(0.8, (s.armor || 0) + m.soldierArmor);   // Royal Banner capstone
    if (m.soldierRegenMul) s.regen = Math.max(s.regen || 0, 1.5) * (1 + m.soldierRegenMul);
    return s;
  }
  function paraDegree(tw) { var p = tw.para; if (!p) return 0; return 1 + Math.min(99, Math.floor((p.kills + (tw.kills || 0)) / 6 + p.inv / 120)); }
  function computeStat(tw) {
    var m = B.mods, ty = tw.type, i, st, H = tw.hybrid ? hybridById(tw.hybrid) : null;
    if (tw.tier === 5) st = cloneStat(CFG.PARAGONS[ty].stat); else st = CFG.towerStat(tw.type, tw.tier, tw.spec);
    if (H) {   // Tier 4.5 hybrid: overrides on the core spec's stat
      if (H.dmgMul) st.dmg = [st.dmg[0] * H.dmgMul, st.dmg[1] * H.dmgMul];
      if (H.set) { var k0; for (k0 in H.set) st[k0] = cloneStat({ v: H.set[k0] }).v; }
      if (H.soldier && st.soldier) { var s2 = cloneStat(st.soldier), k1; for (k1 in H.soldier) s2[k1] = typeof H.soldier[k1] === 'object' && !Array.isArray(H.soldier[k1]) ? cloneStat(H.soldier[k1]) : H.soldier[k1]; st.soldier = s2; }
      if (H.pack && st.soldier) st.soldiers = [st.soldier, st.soldier, st.soldier].concat(H.pack.map(cloneStat));
    }
    var deg = tw.tier === 5 ? paraDegree(tw) : 0, f = 1 + deg * 0.015;
    function scaleDmg(x) { st.dmg = [st.dmg[0] * x, st.dmg[1] * x]; }
    if (ty === 'archer') { scaleDmg(1 + (m.archerDmg || 0)); st.range *= 1 + (m.archerRange || 0); st.cd /= 1 + (m.archerRate || 0); st.crit = m.archerCrit || 0; if (m.archerPierce) st.pierce = Math.min(0.9, (st.pierce || 0) + m.archerPierce); }
    else if (ty === 'mage') { scaleDmg(1 + (m.mageDmg || 0)); st.range *= 1 + (m.mageRange || 0); st.cd /= 1 + (m.mageRate || 0); }
    else if (ty === 'artillery') { scaleDmg(1 + (m.artDmg || 0)); if (st.splash) st.splash *= 1 + (m.artSplash || 0); if (st.quake) st.quake = { radius: st.quake.radius * (1 + (m.artSplash || 0)) }; st.cd /= 1 + (m.artRate || 0); }
    else if (ty === 'barracks') {
      st.respawn *= 1 + (m.respawn || 0); if (st.rally < 5000) st.rally *= 1 + (m.rally || 0);
      st.soldier = modSoldier(st.soldier, m); if (st.soldiers) st.soldiers = st.soldiers.map(function (d) { return modSoldier(d, m); });
    }
    if (deg) {   // paragon scaling with its degree (1–100)
      if (st.dmg) scaleDmg(f); st.cd /= 1 + deg * 0.004;
      if (ty === 'barracks') { var sc = function (d) { d.hp *= f; d.dmg = [d.dmg[0] * f, d.dmg[1] * f]; }; sc(st.soldier); if (st.soldiers) st.soldiers.forEach(sc); }
      var md = tw.mode || 0; st.mode = md;      // Pure Damage / Crowd Control / Summon & Support
      if (md === 2) st.support = true;
      if (ty === 'artillery') { if (md === 0) scaleDmg(1.35); else if (md === 1) { st.quake = { radius: st.quake.radius * 1.4 }; st.slow = { amt: 0.4, t: 1.6 }; st.missileR = 100; } else { scaleDmg(0.8); st.aura = { range: 0.15, radius: 260 }; } }
      else if (ty === 'archer') { if (md === 0) scaleDmg(1.3); else if (md === 1) st.slow = { amt: 0.35, t: 1.2 }; else st.aura = { range: 0.15, radius: 260 }; }
      else if (ty === 'mage') { if (md === 0) scaleDmg(1.3); else if (md === 1) { st.slow = { amt: 0.5, t: 1.6 }; st.shred = { amt: 0.12, max: 0.4, t: 5 }; } else { if (st.rise) { st.rise.cap += 6; st.rise.life *= 1.5; } st.aura = { range: 0.12, radius: 260 }; } }
      else if (ty === 'barracks') { var fm = function (d) { if (md === 0) d.dmg = [d.dmg[0] * 1.3, d.dmg[1] * 1.3]; else if (md === 1) d.shock = { radius: 70, mul: 0.4, slow: { amt: 0.8, t: 0.8 } }; else { d.heal = (d.heal || 0) + 8; d.healHit = 8; d.regen = (d.regen || 0) * 2; } }; fm(st.soldier); if (st.soldiers) st.soldiers.forEach(fm); }
    }
    return st;
  }
  function hybridById(id) { for (var i = 0; i < CFG.HYBRIDS.length; i++) if (CFG.HYBRIDS[i].id === id) return CFG.HYBRIDS[i]; return null; }

  /* ---- enemies ---- */
  /* ----- "New Foe!" side badge: first encounter ever -> persistent Codex unlock + a queued, non-blocking alert ----- */
  var ALERT = { q: [], cur: null, t: 0, T: 6.5, out: false, resume: false, cv: null, paint: null, tok: 0, known: null };
  function alertEl() { return $('foe-badge'); }
  function alertReset() { ALERT.q = []; ALERT.cur = null; ALERT.out = false; ALERT.paint = null; ALERT.tok++; var e = alertEl(); if (e) { e.className = 'foe-badge hidden'; e.innerHTML = ''; } }
  function noticeEnemy(type, boss, def) {
    if (!B || ST.isAdmin()) return;
    if (ST.hasSeenEnemy(type)) return;
    if (!ALERT.known || ALERT.known.id !== B.id) { var k = {}, i; for (i = 1; i <= 25; i++) if (ST.isLevelCleared(i)) { var lv = KTD.getLevel(i); if (lv) lv.waves.forEach(function (w) { w.groups.forEach(function (g) { k[g.type] = 1; }); if (w.boss) k[w.boss.type] = 1; }); } ALERT.known = { id: B.id, set: k }; }
    if (ST.markEnemySeen(type)) setTimeout(checkAchievements, 0);   // permanent: the Codex Bestiary unlocks it from now on
    if (ALERT.known.set[type]) return;               // already in the Bestiary through a cleared level: sync only, no alert
    ALERT.q.push({ type: type, boss: !!boss, def: def }); alertNext();
  }
  function foeSpeedWord(v) { return v <= 30 ? 'Slow' : v <= 60 ? 'Steady' : v < 100 ? 'Fast' : 'Very fast'; }
  function foeChips(d, boss) {
    var c = []; if (boss) c.push(['Boss', 'boss']); if (d.flying) c.push(['Flying', 'sky']); if (d.armor >= 0.4) c.push(['High Armor', 'arm']); else if (d.armor >= 0.2) c.push(['Armored', 'arm']);
    if (d.mres >= 0.35) c.push(['Magic Resistant', 'mag']); else if (d.mres < 0) c.push(['Brittle to Magic', 'weak']); if (d.dodge) c.push(['Dodges', 'sky']); if (d.heal) c.push(['Healer', 'heal']); if (d.ethereal) c.push(['Ethereal', 'mag']); if (d.speed >= 100) c.push(['Sprinter', 'sky']);
    return c.slice(0, 4);
  }
  function foeTip(d, boss) {
    var t = d.flying ? 'Barracks cannot block it — build archers and mages.' : d.ethereal ? 'Blades barely scratch it — use magic.' : d.armor >= 0.4 ? 'Plate shrugs off arrows — use mages.' : d.mres >= 0.35 ? 'Spells fizzle — use archers and barracks.' : d.heal ? 'Kill it first or the horde keeps healing.' : d.dodge ? 'Dodges blows — use area damage.' : d.speed >= 100 ? 'Hard to catch — block the road and slow it.' : d.mres < 0 ? 'Magic shreds it.' : d.hp >= 500 ? 'Massive — focus every tower on it.' : '';
    return (boss ? (d.blurb || '') : (d.desc || '')) + (t ? ' ' + t : '');
  }
  function waveRoster(w) {
    var cnt = {}, order = [], out = [], hot = 0; w.groups.forEach(function (g) { if (!(g.type in cnt)) { cnt[g.type] = 0; order.push(g.type); } cnt[g.type] += g.count; });
    if (w.boss) { cnt[w.boss.type] = (cnt[w.boss.type] || 0) + 1; if (order.indexOf(w.boss.type) < 0) order.push(w.boss.type); }
    order.forEach(function (t) { var d = CFG.ENEMIES[t] || CFG.BOSSES[t]; if (!d) return; var isB = !!CFG.BOSSES[t] && !CFG.ENEMIES[t], h = isB ? 'boss' : (d.flying || d.armor >= 0.4 || d.mres >= 0.4 || d.hp >= 500) ? 'hot' : ''; out.push({ n: cnt[t], name: d.name, cls: h, hp: d.hp }); });
    out.sort(function (a, b) { return (b.cls === 'boss') - (a.cls === 'boss') || (b.cls === 'hot') - (a.cls === 'hot') || b.hp - a.hp; });
    return out;
  }
  function waveWarn() {
    if (!B || B.over) return; var tot = B.lv.waves.length, nxt = B.lv.waves[B.waveIdx]; if (!nxt) return;
    var left = tot - B.waveIdx; if (left > 2) return;             // next wave is #(waveIdx+1): the last two waves of the level only
    ALERT.q = ALERT.q.filter(function (q) { return q.kind !== 'wave'; });
    var fin = B.lv.waves[tot - 1], bt = fin && fin.boss ? fin.boss.type : null, bd = bt ? (CFG.BOSSES[bt] || CFG.ENEMIES[bt]) : null;
    ALERT.q.push({ kind: 'wave', num: B.waveIdx + 1, last: left === 1, boss: !!bd, bossName: bd ? bd.name : '' }); alertNext();
  }
  function alertDropWave() { ALERT.q = ALERT.q.filter(function (q) { return q.kind !== 'wave'; }); if (ALERT.cur && ALERT.cur.kind === 'wave') alertDismiss(); }
  function alertNext() {
    if (ALERT.cur || !ALERT.q.length || !B || B.over) return; var n = ALERT.q.shift(), e = alertEl(); if (!e) return; n.kind = n.kind || 'foe';
    ALERT.cur = n; ALERT.out = false; var tok = ++ALERT.tok, html, cls = '', draw = null, glyph = '', sfx = 'star';
    ALERT.cT = n.kind === 'wave' ? 5 : ALERT.T; ALERT.t = ALERT.cT;
    var closeB = '<button type="button" class="fb-x" aria-label="Dismiss" title="Dismiss">✕</button>', timeB = '<i class="fb-time"><u></u></i>';
    if (n.kind === 'foe') {
      var d = n.def; cls = n.boss ? 'boss' : ''; sfx = n.boss ? 'bossStinger' : 'star';
      draw = function (c, t) { RD.drawEnemy(c, { type: n.type, x: 0, y: 0, dir: 1, anim: 'WALK', t: t, id: 1, speed: 40, flying: !!d.flying }); };
      var chips = foeChips(d, n.boss).map(function (q) { return '<i class="fb-chip ' + q[1] + '">' + q[0] + '</i>'; }).join('');
      html = '<div class="fb-head"><span class="fb-tag">' + (n.boss ? 'BOSS ALERT!' : 'NEW FOE!') + '</span>' + closeB + '</div>' +
        '<div class="fb-body"><div class="fb-medal"><canvas width="140" height="140"></canvas></div><div class="fb-info"><b class="fb-name">' + esc(d.name) + '</b>' +
        '<div class="fb-stats"><span title="Hit points">❤ ' + Math.round(d.hp) + '</span><span title="Speed">➳ ' + foeSpeedWord(d.speed) + '</span><span title="Armor / Magic resistance">🛡 ' + Math.round((d.armor || 0) * 100) + '% · ✦ ' + Math.round((d.mres || 0) * 100) + '%</span></div>' +
        '<div class="fb-chips">' + chips + '</div></div></div><p class="fb-tip">' + esc(foeTip(d, n.boss)) + '</p>' +
        '<div class="fb-foot"><button type="button" class="fb-info-btn">INFO</button>' + timeB + '</div>';
    } else if (n.kind === 'fusion') {
      var en = fusionEntries().filter(function (q) { return q.id === n.id; })[0], para = n.id.indexOf('p:') === 0; if (!en) { ALERT.cur = null; return; }
      cls = 'fusion ' + (para ? 'paragon' : 'hybrid'); draw = fusionDraw(en);
      html = '<div class="fb-head"><span class="fb-tag">' + (para ? 'PARAGON ASCENDED!' : 'HYBRID DISCOVERED!') + '</span>' + closeB + '</div>' +
        '<div class="fb-body"><div class="fb-medal"><canvas width="140" height="140"></canvas></div><div class="fb-info"><b class="fb-name">' + esc(en.name) + '</b>' +
        '<div class="fb-chips"><i class="fb-chip rwd">+' + n.reward + ' ★ Star' + (n.reward > 1 ? 's' : '') + '</i><i class="fb-chip ' + (para ? 'boss' : 'sky') + '">' + (para ? 'Tier V' : 'Tier 4.5') + '</i></div></div></div>' +
        '<p class="fb-tip">' + esc(en.desc || '') + '</p><div class="fb-foot"><button type="button" class="fb-info-btn">INFO</button>' + timeB + '</div>';
    } else {
      cls = 'wave ' + (n.last ? 'final' : 'pen'); sfx = 'horn';
      var ttl = !n.last ? 'PENULTIMATE WAVE!' : n.boss ? 'BOSS WAVE INCOMING!' : 'FINAL WAVE!', sub = !n.last ? (n.boss ? 'Boss approaches next!' : 'Final assault approaches next!') : n.boss ? n.bossName + ' approaches!' : 'Hold the line — last assault!';
      html = '<span class="fw-ico" aria-hidden="true">' + (n.boss ? '👑' : '💀') + '</span><div class="fw-txt"><b class="fw-title">' + ttl + '</b><span class="fw-sub">' + esc(sub) + '</span></div>' + closeB + '<i class="fb-time"><u></u></i>';
    }
    e.className = 'foe-badge ' + cls; e.innerHTML = html; void e.offsetWidth; e.classList.add('in');
    ALERT.cv = e.querySelector('canvas'); ALERT.paint = null; if (draw && ALERT.cv) alertPortrait(draw);
    on(e.querySelector('.fb-x'), 'click', function () { alertDismiss(tok); });
    var ib = e.querySelector('.fb-info-btn'); if (ib) on(ib, 'click', function () { alertInfo(n, tok); });
    AU.sfx(sfx);
  }
  function alertPortrait(draw) {          // measure the sprite once, then animate it centred in the medallion
    var cv = ALERT.cv; ALERT.paint = null; if (!cv) return;
    try {
      if (!TOME_SCR) { TOME_SCR = document.createElement('canvas'); TOME_SCR.width = 800; TOME_SCR.height = 800; }
      var g = TOME_SCR.getContext('2d'), x0 = 800, y0 = 800, x1 = -1, y1 = -1, x, y;
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 800, 800); g.save(); g.translate(400, 620); try { draw(g, 0.3); } finally { g.restore(); }
      var px = g.getImageData(0, 0, 800, 800).data;
      for (y = 0; y < 800; y++) for (x = 0; x < 800; x++) if (px[(y * 800 + x) * 4 + 3] > 28) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (x1 < 0) return; var bw = x1 - x0 + 1, bh = y1 - y0 + 1, W = cv.width, H = cv.height, sc = Math.min(W * 0.8 / bw, H * 0.8 / bh, 2.4), tx = (W - bw * sc) / 2 - x0 * sc + 400 * sc, ty = (H - bh * sc) / 2 - y0 * sc + 620 * sc;
      ALERT.paint = function (t) { var c = cv.getContext('2d'); c.save(); try { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, W, H); c.setTransform(sc, 0, 0, sc, tx, ty); draw(c, t); } finally { c.restore(); } };
      ALERT.paint(0.3);
    } catch (er) { ALERT.paint = null; }
  }
  function alertDismiss(tok) {
    if (!ALERT.cur || ALERT.out || (tok != null && tok !== ALERT.tok)) return; ALERT.out = true; var e = alertEl(), my = ALERT.tok; if (e) e.classList.remove('in');
    setTimeout(function () { if (ALERT.tok !== my) return; ALERT.cur = null; ALERT.out = false; ALERT.paint = null; var el = alertEl(); if (el) { el.className = 'foe-badge hidden'; el.innerHTML = ''; } alertNext(); }, 460);
  }
  function alertInfo(n, tok) {
    if (!B || B.over || G.mode !== 'battle') return; alertDismiss(tok); closeRing(); B.mode = null; renderSpellButtons();
    ALERT.resume = !B.paused; B.paused = true; if (n.kind === 'fusion') { TOME.tab = 'fusions'; TOME.sel.fusions = n.id; } else { TOME.tab = 'bestiary'; TOME.sel.bestiary = n.type; } tomeOpen(true);
    try { var sc = document.querySelector('#tome-left .tcard.sel'); if (sc && sc.scrollIntoView) sc.scrollIntoView({ block: 'center' }); } catch (er) { /* cosmetic */ }
  }
  function alertFrame(dt) {
    if (G.mode !== 'battle' || !B || B.over) { if (ALERT.cur || ALERT.q.length) alertReset(); return; }
    if (!ALERT.cur) return; if (ALERT.paint && !TOME.open) ALERT.paint(G.time * 1.0 + 0.3);
    if (!B.paused && !ALERT.out) { ALERT.t -= dt; var u = alertEl().querySelector('.fb-time u'); if (u) u.style.width = Math.max(0, ALERT.t / (ALERT.cT || ALERT.T) * 100).toFixed(1) + '%'; if (ALERT.t <= 0) alertDismiss(); }
  }
  function spawnEnemy(type, pi, o) {
    o = o || {}; var def = CFG.ENEMIES[type], boss = false;
    if (!def) { def = CFG.BOSSES[type]; boss = true; } if (!def) return null;
    var path = B.paths[Math.min(pi || 0, B.paths.length - 1)], hpS = boss ? B.d.hp : (1 + 0.025 * B.wavesStarted) * B.d.hp;
    var e = { id: B.nid++, type: type, def: def, boss: boss, path: path, pi: pi || 0, d: o.d || 0, hp: def.hp * hpS, maxHp: def.hp * hpS, baseSpeed: def.speed * B.d.speed * (boss ? 1 : rnd(0.93, 1.07)), speed: def.speed, armor: def.armor || 0, mres: def.mres || 0,
      flying: !!def.flying, anim: 'WALK', t: rnd(0, 3), atkT: 0, atk: 0, didHit: false, flash: 0, death: 0, dying: false, gone: false, dir: 1, x: 0, y: 0, prog: 0, blocker: null, slow: null, poison: null, burn: null, curse: null,
      speedMul: 1, regen: 0, phaseIdx: -1, abil: [], phase: 1, healT: rnd(0.5, 2), baseArmor: def.armor || 0, baseMres: def.mres || 0, scale: 1,
      auraT: rnd(0.6, 2), sumT: rnd(2.5, 4.5), castT: 0, runeUp: !!def.rune, runeT: 0, blinked: false, blinkT: 0, pulse: 0, rise: 0, boomed: false };
    placeEnemy(e); B.enemies.push(e); noticeEnemy(type, boss, def);
    if (boss) { B.bossRef = e; $('boss-bar').classList.remove('hidden'); $('boss-name').textContent = def.name; B.ghost = 1; AU.setTheme('boss'); setBanner('<b>' + esc(def.name) + '</b><br><small>' + esc(def.blurb || '') + '</small>', 4); }
    return e;
  }
  function placeEnemy(e) {
    /* EVERY unit (ground and flying) is positioned by its arc-length along the SAME ordered waypoint spline, so none can
       skip a waypoint or head for the exit directly. Flyers only add a small hover offset around the road. */
    var p = e.path; posAt(p, e.d); e.x = TP.x; e.y = TP.y; e.prog = clamp(e.d / p.len, 0, 1);
    if (TP.dx > 0.05) e.dir = 1; else if (TP.dx < -0.05) e.dir = -1;
    if (e.flying) { var L = Math.hypot(TP.dx, TP.dy) || 1, hv = Math.sin(B.time * 2.2 + e.id) * 9; e.x += -TP.dy / L * hv; e.y += TP.dx / L * hv - 6 + Math.sin(B.time * 3.1 + e.id * 2) * 5; }
  }
  function updateEnemy(e, dt) {
    var def = e.def, i;
    e.t += dt;
    if (e.dying) { e.death += dt / 0.85; if (e.death >= 1) e.gone = true; return; }
    e.flash = Math.max(0, e.flash - dt * 5);
    var slowMul = 1;
    if (e.slow) { e.slow.t -= dt; slowMul = 1 - e.slow.amt; if (e.slow.t <= 0) e.slow = null; }
    if (e.ashredT > 0) { e.ashredT -= dt; if (e.ashredT <= 0) e.ashred = 0; }
    if (e.shredT > 0) { e.shredT -= dt; if (e.shredT <= 0) e.mres = e.baseMres || 0; }
    if (e.poison) { e.poison.t -= dt; dot(e, e.poison.dps * dt); if (Math.random() < dt * 3) FX.emit('poison', e.x, e.y - 14, { n: 1 }); if (e.poison.t <= 0) e.poison = null; }
    if (e.burn) { e.burn.t -= dt; dot(e, e.burn.dps * dt); if (Math.random() < dt * 8) FX.emit('fire', e.x, e.y - 12, { n: 1 }); if (e.burn.t <= 0) e.burn = null; }
    if (e.curse) { e.curse.t -= dt; if (e.curse.t <= 0) e.curse = null; }
    if (e.dying) return;
    if (e.regen) e.hp = Math.min(e.maxHp, e.hp + e.maxHp * e.regen * dt);
    if (def.heal) { e.healT -= dt; if (e.healT <= 0) { e.healT = def.heal.every; B.enemies.forEach(function (o) { if (o !== e && !o.dying && o.hp < o.maxHp && Math.hypot(o.x - e.x, o.y - e.y) < def.heal.radius) { o.hp = Math.min(o.maxHp, o.hp + def.heal.amt); FX.emit('heal', o.x, o.y - 18, { n: 2 }); } }); FX.emit('magic', e.x, e.y - 24, { n: 5, color: '#c06cff' }); } }
    if (e.pulse > 0) e.pulse = Math.max(0, e.pulse - dt); if (e.blinkT > 0) e.blinkT = Math.max(0, e.blinkT - dt); if (e.rise > 0) e.rise = Math.max(0, e.rise - dt);
    if (def.aura) { e.auraT -= dt; if (e.auraT <= 0) { e.auraT = def.aura.every; e.pulse = 0.7; B.enemies.forEach(function (o) { if (!o.dying && !o.gone && o.hp < o.maxHp && Math.hypot(o.x - e.x, o.y - e.y) < def.aura.radius) { o.hp = Math.min(o.maxHp, o.hp + o.maxHp * def.aura.pct); FX.emit('heal', o.x, o.y - 18, { n: 2 }); } }); FX.emit('magic', e.x, e.y - 20, { n: 10, color: '#6aff8a' }); } }
    if (def.rune && !e.runeUp) { e.runeT -= dt; if (e.runeT <= 0) { e.runeUp = true; FX.emit('magic', e.x, e.y - 30, { n: 8, color: '#7ac8ff' }); } }
    if (def.blink && !e.blinked && e.hp < e.maxHp * def.blink.below) {
      e.blinked = true; e.blinkT = 0.7; FX.emit('magic', e.x, e.y - 20, { n: 16, color: '#b060ff' }); var bk = e.blocker; if (bk) { if (bk.target === e) bk.target = null; e.blocker = null; }
      e.d = Math.min(e.path.len - 2, e.d + def.blink.dist); placeEnemy(e); FX.emit('magic', e.x, e.y - 20, { n: 16, color: '#d090ff' }); FX.text(e.x, e.y - 44, 'BLINK', { color: '#d090ff', size: 13 });
    }
    if (def.summon) {
      if (e.castT > 0) { e.castT -= dt; e.anim = 'CAST'; e.speed = 0; if (Math.random() < dt * 14) FX.emit('magic', e.x + rnd(-24, 24), e.y - 4, { n: 1, color: '#b060ff' }); if (e.castT <= 0) acolyteRaise(e); return; }
      e.sumT -= dt; if (e.sumT <= 0) { e.sumT = def.summon.every; e.castT = def.summon.pause; FX.emit('magic', e.x, e.y - 40, { n: 12, color: '#c070ff' }); }
    }
    if (e.boss) updateBoss(e, dt);
    var bl = e.blocker; if (bl && (bl.dead || bl.gone || bl.hp <= 0)) { e.blocker = null; bl = null; }
    if (bl && !e.flying && Math.hypot(bl.x - e.x, bl.y - e.y) < 46) {
      if (def.sapper && !e.boomed) { sapperBlast(e); killEnemy(e); return; }
      e.anim = 'ATTACK'; e.atkT += dt; var cd = def.acd || 1, ph = (e.atkT / cd) % 1; e.atk = ph; e.speed = 0;
      if (ph >= 0.45 && !e.didHit) { e.didHit = true; enemyHitSoldier(e, bl); } if (ph < 0.45) e.didHit = false;
      e.dir = bl.x >= e.x ? 1 : -1; return;
    }
    e.anim = e.flash > 0.6 ? 'HIT' : 'WALK'; e.atkT = 0;
    var sp = e.baseSpeed * slowMul * e.speedMul; e.speed = sp; e.d += sp * dt; var oldx = e.x; placeEnemy(e);
    var done = e.d >= e.path.len;
    if (done) { leak(e); }
  }
  /* ---- tactical specialists ---- */
  function sapperBlast(e) {
    if (e.boomed) return; e.boomed = true; var sp = e.def.sapper;
    FX.emit('explosion', e.x, e.y, { r: sp.radius * 0.8, color: '#ffb04a' }); AU.sfx('explosion', { x: e.x, vol: 0.55 }); FX.shake = Math.max(FX.shake, 4);
    B.soldiers.forEach(function (s) { if (s.dead || s.gone || s.hero || Math.hypot(s.x - e.x, (s.y - e.y) * 1.25) > sp.radius) return; s.stunT = sp.stun; s.hp -= sp.dmg; s.flash = 0.25; FX.text(s.x, s.y - 52, 'Stunned!', { color: '#ffe58a', size: 12 }); if (s.hp <= 0) killSoldier(s); });
  }
  function acolyteRaise(e) {
    var n = 0; B.enemies.forEach(function (o) { if (o.type === 'thrall' && !o.dying && !o.gone) n++; }); if (n >= 12) return;
    FX.emit('explosion', e.x, e.y, { r: 40, color: '#b060ff' }); AU.sfx('select', { x: e.x });
    for (var k = 0; k < e.def.summon.count; k++) { var th = spawnEnemy(e.def.summon.type, e.pi, { d: Math.max(0, e.d + (k ? -20 : 20)) }); if (th) { th.rise = 0.9; FX.emit('dust', th.x, th.y, { n: 6 }); } }
  }
  function leak(e) {
    e.gone = true; var n = e.def.lives || 1; B.lives -= n; B.livesLost += n; B.flash = 0.6; FX.shake = Math.max(FX.shake, 7); AU.sfx('lifeLost');
    FX.text(e.x, e.y - 20, '-' + n + ' ♥', { color: '#ff6a5a', size: 22 }); FX.emit('dust', e.x, e.y, { n: 6 });
    if (e.boss) { B.bossRef = null; $('boss-bar').classList.add('hidden'); }
    if (B.lives <= 0) { B.lives = 0; endBattle(false); } hudUpdate();
  }
  function creditDmg(o, e, hp0, dmg) { var cr = Math.min(dmg, Math.max(0, hp0)); if (cr <= 0) return; if (B) B.dmgAll += cr; if (o) o.totalDamage = (o.totalDamage || 0) + cr; }
  function dot(e, amount) { if (e.dying) return; creditDmg(e.lastTw, e, e.hp, amount); e.hp -= amount; if (e.hp <= 0 && !e.dying) killEnemy(e); }
  function hitEnemy(e, raw, type, o) {
    if (e.dying || e.gone) return 0; o = o || {};
    if (type === 'physical' && e.def.dodge && Math.random() < e.def.dodge) { FX.text(e.x, e.y - 30, 'Miss', { color: '#cfd8dc', size: 13 }); return 0; }
    if (e.runeUp && raw >= e.def.rune.min) { e.runeUp = false; e.runeT = e.def.rune.every; e.flash = 0.3; FX.text(e.x, e.y - 46, 'BLOCKED', { color: '#7ac8ff', size: 14 }); FX.emit('spark', e.x, e.y - 28, { n: 10, color: '#7ac8ff' }); return 0; }
    var dmg = raw; if (e.def.airVuln && CUR_TW && CUR_TW.type === 'archer') dmg *= e.def.airVuln;
    if (CUR_TW) e.lastTw = CUR_TW; e.byS = !!o.sol;
    if (type === 'physical') dmg *= 1 - clamp((e.armor - (e.ashred || 0)) * (1 - (o.pierce || 0)), -0.5, 0.95); else if (type === 'magic') dmg *= 1 - clamp(e.mres, -0.5, 0.95);
    if (o.bossMul && (e.boss || e.armor >= 0.3)) dmg *= o.bossMul;
    if (e.curse) dmg *= e.curse.mul;
    dmg = Math.max(1, dmg); creditDmg(CUR_TW, e, e.hp, dmg); e.hp -= dmg; e.flash = 0.18;
    if (dmg >= 8 || o.crit) FX.damage(e.x + rnd(-6, 6), e.y - 30 - (e.def.flying ? 20 : 0), dmg, { crit: o.crit, magic: type === 'magic' });
    if (o.ashred) { e.ashred = Math.max(e.ashred || 0, o.ashred.amt); e.ashredT = o.ashred.t; }
    if (o.mark) { e.marked = true; e.curse = { mul: o.mark.mul, t: o.mark.t }; }
    if (o.shred) { e.mres = Math.max((e.baseMres || 0) - o.shred.max, e.mres - o.shred.amt); e.shredT = o.shred.t; }
    if (o.poison) e.poison = { dps: o.poison.dps, t: o.poison.t }; if (o.burn) e.burn = { dps: o.burn.dps, t: o.burn.t };
    if (o.slow && (!e.slow || e.slow.amt <= o.slow.amt)) e.slow = { amt: o.slow.amt, t: o.slow.t }; if (o.curse) e.curse = { mul: o.curse.mul, t: o.curse.t };
    if (e.hp <= 0) killEnemy(e); return dmg;
  }
  /* Shadow Crypt / Bone-Shatter Obelisk / Astral Nexus: fallen enemies rise as skeleton soldiers */
  function riseFromFallen(e) {
    if (e.noRise) return;
    B.towers.forEach(function (tw) {
      var r = tw.stat && tw.stat.rise; if (!r || tw.build < 1 || tw.disabled > 0) return;
      if (!r.map && Math.hypot(tw.x - e.x, tw.y - e.y) > r.radius) return;
      var n = 0; B.soldiers.forEach(function (q) { if (q.riseOwner === tw && !q.gone && !q.dead) n++; }); if (n >= r.cap) return;
      var def = { kind: 'skeleton', hp: 110, dmg: [9, 15], armor: 0.05, cd: 0.65, crit: r.crit || 0, boom: r.boom || null, regen: 0 };
      var sk = makeSoldier(def, e.x, e.y, null, { life: r.life, leash: 130 }); sk.hx = e.x; sk.hy = e.y; sk.riseOwner = tw; FX.emit('magic', e.x, e.y - 14, { n: 8, color: '#9affb8' });
    });
  }
  function soldierBoom(s) { var b = s.def.boom; if (!b) return; FX.emit('explosion', s.x, s.y, { r: b.radius * 0.8, color: '#9affb8' }); AU.sfx('explosion', { x: s.x, vol: 0.5 }); splash(s.x, s.y, b.radius, b.dmg, 'physical', { sol: true }); s.def = { kind: s.def.kind, hp: 1, dmg: [0, 0], cd: 1 }; }
  function killEnemy(e) {
    if (e.dying) return; e.dying = true; e.death = 0.001; e.anim = 'DEATH'; e.hp = 0;
    var g = Math.round(e.def.gold * B.d.gold * (e.marked && e.byS ? 2 : 1)); if (e.lastTw) e.lastTw.kills = (e.lastTw.kills || 0) + 1; riseFromFallen(e); B.gold += g; B.earned += g; B.kills++; ST.addStat('kills', 1); ST.addStat('gold', g);
    FX.gold(e.x, e.y - 26, g); FX.emit('death', e.x, e.y, { color: e.type === 'slime' ? '#5ab83a' : e.type === 'lavaslime' ? '#ff8a2a' : e.type === 'skeleton' ? '#e8e0c8' : null }); if (e.type !== 'skeleton' && e.type !== 'wraith') FX.blood(e.x, e.y);
    AU.sfx('death', { x: e.x }); if (e.blocker && e.blocker.target === e) e.blocker.target = null;
    if (B.hero && heroAlive() && Math.hypot(e.x - B.hero.s.x, e.y - B.hero.s.y) < 300) heroGain(Math.round((e.def.gold || 5) * (e.boss ? 3 : 1)));
    if (e.def.sapper && !e.boomed) sapperBlast(e);
    if (e.def.split) for (var si = 0; si < e.def.split.count; si++) { var ch = spawnEnemy(e.def.split.type, e.pi, { d: Math.max(0, e.d + (si ? -10 : 10)) }); if (ch) FX.emit('explosion', ch.x, ch.y - 10, { r: 34, color: '#ff8a2a' }); }
    if (e.boss) { ST.addStat('bosses', 1); B.bossRef = null; $('boss-bar').classList.add('hidden'); B.blizzard = false; FX.emit('explosion', e.x, e.y - 20, { r: 90 }); AU.setTheme('battle'); setBanner('<b>' + esc(e.def.name) + ' is defeated!</b>', 3); }
    hudUpdate();
  }

  /* ---- bosses ---- */
  function updateBoss(e, dt) {
    var def = e.def, ratio = e.hp / e.maxHp, idx = 0, i;
    for (i = 0; i < def.phases.length; i++) if (ratio <= def.phases[i].at) idx = i;
    if (idx > e.phaseIdx) {
      e.phaseIdx = idx; var ph = def.phases[idx]; e.phase = idx + 1; e.speedMul = ph.mods.speedMul || 1; e.armor = e.baseArmor + (ph.mods.armorAdd || 0); e.mres = e.baseMres + (ph.mods.mresAdd || 0); e.regen = ph.mods.regenPct || 0;
      e.abil = ph.abilities.map(function (a) { return { a: a, t: (a.every || 0) * 0.5 + 2 }; }); B.blizzard = ph.abilities.some(function (a) { return a.type === 'blizzard'; });
      if (idx > 0) { FX.emit('explosion', e.x, e.y - 20, { r: 70, color: '#ff9a2a' }); AU.sfx('bossStinger'); FX.shake = 10; setBanner(esc(ph.text), 3.2); e.flash = 0.8; }
    }
    e.abil.forEach(function (ab) { if (ab.a.type === 'blizzard') return; ab.t -= dt; if (ab.t <= 0) { ab.t = ab.a.every; bossAbility(e, ab.a); } });
    B.ghost += (ratio - B.ghost) * Math.min(1, dt * 2); var bf = Math.round(Math.max(0, ratio) * 1000) / 10, bg = Math.round(Math.max(0, B.ghost) * 1000) / 10; if (hudCache.bf !== bf) { hudCache.bf = bf; $('boss-fill').style.width = bf + '%'; } if (hudCache.bg !== bg) { hudCache.bg = bg; $('boss-ghost').style.width = bg + '%'; }
  }
  function bossAbility(e, a) {
    var i;
    if (a.type === 'summon') { for (i = 0; i < a.count; i++) spawnEnemy(a.enemy, e.pi, { d: Math.max(0, e.d - 16 - i * 14) }); FX.emit('magic', e.x, e.y - 20, { n: 14, color: '#ff9a5a', r: 20 }); AU.sfx('arcane'); }
    else if (a.type === 'disable' || a.type === 'burnPlots') {
      var c = B.towers.filter(function (t) { return t.build >= 1 && !(t.disabled > 0); }).sort(function () { return Math.random() - 0.5; });
      for (i = 0; i < Math.min(a.count, c.length); i++) { c[i].disabled = a.t; FX.emit(a.type === 'burnPlots' ? 'fire' : 'ice', c[i].x, c[i].y - 40, { n: 10 }); FX.text(c[i].x, c[i].y - 90, a.type === 'burnPlots' ? 'BURNING!' : 'STUNNED!', { color: a.type === 'burnPlots' ? '#ff9a2a' : '#9fe6ff', size: 18 }); }
      if (c.length) AU.sfx(a.type === 'burnPlots' ? 'fire' : 'arcane');
    } else if (a.type === 'strike') {
      FX.emit('explosion', e.x, e.y, { r: a.radius * 0.8 }); AU.sfx('explosion', { x: e.x });
      B.soldiers.forEach(function (s) { if (!s.dead && Math.hypot(s.x - e.x, s.y - e.y) < a.radius) { s.hp -= a.dmg; s.flash = 0.2; if (s.hp <= 0) killSoldier(s); } });
    } else if (a.type === 'heal') { e.hp = Math.min(e.maxHp, e.hp + e.maxHp * a.pct); FX.emit('heal', e.x, e.y - 30, { n: 8 }); }
  }

  /* ---- soldiers ---- */
  var POSTS = [[0, -17], [-21, 11], [21, 11], [0, 24], [0, 3]];
  /* ==========================================================================
     HEROES — unlocked by clearing levels; the equipped hero joins every battle from level 4 on
     ========================================================================== */
  function heroUnlocked(h) { return ST.isAdmin() || ST.isLevelCleared(h.unlock); }
  function heroesOpen() { return ST.isAdmin() || ST.isLevelCleared(3); }
  function heroAlive() { var H = B && B.hero; return !!(H && H.s && !H.s.dead && !H.s.gone); }
  function heroDef() {
    var H = B.hero, st = H.h.stats, bl = H.lv, k = (1 + 0.12 * (bl - 1)) * (1 + 0.035 * (H.cl - 1));
    return { kind: H.h.kind, hp: Math.round(st.hp * k), dmg: [st.dmg[0] * k, st.dmg[1] * k], armor: Math.min(0.8, st.armor + 0.008 * (bl - 1)), cd: st.cd, regen: st.regen, dodge: st.dodge || 0, speed: st.speed, ranged: st.ranged || null, range: st.range || 0, splash: st.splash || 0, burn: st.burn || null, shred: st.shred || null, blocks: st.blocks || 0, inspire: st.inspire || 0, blink: st.blink || 0, armorAura: st.armorAura || 0, slash: !!st.slash, pierce: st.pierce || 0, chain: st.chain || 0, slowHit: st.slowHit || null, stunHit: st.stunHit || null };
  }
  function heroInit() {
    B.hero = null; B.heroFx = []; HM_KEY = ''; var mb = $('hero-medal'), ub = $('spell-hero'); if (mb) mb.classList.add('hidden'); if (ub) ub.classList.add('hidden');
    if (!heroesOpen() || B.lv.id <= 3) return;                       // levels 1-3 stay pure tower-defense tutorials
    var h = CFG.HEROES[ST.heroEquipped()]; if (!h || !heroUnlocked(h)) h = CFG.HEROES.valerius;
    B.hero = { h: h, s: null, xp: 0, lv: 1, earned: 0, respawn: 0, dying: false, sel: false, totalDamage: 0, kills: 0, cl: CFG.heroLevel(ST.heroXp(h.id), CFG.HERO_CAREER_XP) }; B.cd.hero = 0;
    $('hero-ult-ico').textContent = h.ult.icon; ub.classList.remove('hidden'); mb.classList.remove('hidden', 'sel', 'dead'); ub.title = h.ult.name + ' (3)';
    var host = $('hm-cv'); host.innerHTML = ''; host.appendChild(tomeIcon(76, 76, heroDrawFn(h), '', 0.08, true, h.icon));
    heroSpawn();
  }
  function heroUnblock(s) { (s.extra || []).forEach(function (q) { if (q.blocker === s) q.blocker = null; }); s.extra = []; if (s.target && s.target.blocker === s) s.target.blocker = null; }
  function heroSpawn() {
    var H = B.hero, p = B.paths[0], i = Math.max(0, Math.floor(p.xs.length * 0.9)), x = p.xs[i], y = p.ys[i], s = makeSoldier(heroDef(), x, y, null, { leash: H.h.stats.ranged ? 0 : 170 });
    s.hero = true; s.heroLv = H.lv; s.hx = x; s.hy = y; s.fireT = 0.6; s.blinkT = H.h.stats.blink || 0; s.shieldT = 0; s.extra = []; H.s = s; H.dying = false; H.respawn = 0;
    FX.emit('magic', x, y - 24, { n: 14, color: H.h.col }); AU.sfx('reinforce');
  }
  function heroUpdate(dt) {
    var H = B.hero; if (!H) return; var s = H.s;
    if (s && s.dead && !H.dying) { H.dying = true; H.respawn = CFG.HERO_RESPAWN; H.sel = false; heroUnblock(s); toast('⚔ ' + esc(H.h.name) + ' has fallen — returning in ' + CFG.HERO_RESPAWN + 's', 2600); }
    if (s && s.gone) { H.s = null; }
    if (!H.s && H.respawn > 0) { H.respawn -= dt; if (H.respawn <= 0) { H.respawn = 0; heroSpawn(); toast('⚔ ' + esc(H.h.name) + ' returns to the stronghold!', 2000); } }
    else if (H.dying && H.s && H.respawn > 0) H.respawn -= dt;
  }
  function heroGain(n) {
    var H = B.hero; if (!H || H.lv >= 10) { if (H) H.earned += n; return; } H.xp += n; H.earned += n;
    while (H.lv < 10 && H.xp >= CFG.HERO_BATTLE_XP[H.lv]) { H.lv++; heroLevelUp(); }
  }
  function heroLevelUp() {
    var H = B.hero, s = H.s; ST.setStatMax('heroMax', H.lv);
    if (s && !s.dead) { var nd = heroDef(), old = s.maxHp; s.def = nd; s.maxHp = nd.hp; s.hp = Math.min(nd.hp, s.hp + (nd.hp - old) + nd.hp * 0.25); s.heroLv = H.lv; FX.text(s.x, s.y - 80, 'LEVEL ' + H.lv + '!', { color: '#ffe58a', size: 16 }); FX.emit('magic', s.x, s.y - 24, { n: 16, color: '#ffe58a' }); AU.sfx('star'); }
    checkAchievements();
  }
  function heroSelect(v) {
    var H = B && B.hero; if (!H || B.over || B.paused) return; if (!heroAlive()) { deny('Your hero has fallen — respawning'); return; }
    H.sel = !!v; if (v) { closeRing(); B.mode = null; AU.sfx('select', { x: H.s.x }); toast(H.h.id === 'valerius' ? 'Tap the road to send ' + esc(H.h.name) + ' there' : 'Tap open ground to send ' + esc(H.h.name) + ' there', 1600); } renderSpellButtons();
  }
  /* Ranged heroes may stand on any open ground: not in water / lava / chasms, not on build plots, not under the HUD edges (roads and bridges are always fine). */
  function heroGround(x, y) {
    if (x < 40 || x > 1240 || y < 110 || y > 690) return { ok: false, why: 'Too close to the screen edge' };
    var i, np = nearestPathPoint(x, y); if (np && np.d < 34) return { ok: true };
    for (i = 0; i < B.slots.length; i++) { var sl = B.slots[i]; if (Math.hypot(x - sl.x, (y - sl.y) * 1.2) < 36) return { ok: false, why: 'Cannot stand on a build plot' }; }
    var bg = B.bg || {}, ws = bg.waters || [], rv = bg.rivers || [];
    for (i = 0; i < ws.length; i++) { var w = ws[i]; if (Math.pow((x - w.x) / (w.rx + 8), 2) + Math.pow((y - w.y) / (w.ry + 6), 2) < 1) return { ok: false, why: 'Choose solid ground' }; }
    for (i = 0; i < rv.length; i++) { var r = rv[i], m = 1e9, j; for (j = 0; j < r.s.length; j++) { var d = Math.hypot(r.s[j].x - x, r.s[j].y - y); if (d < m) m = d; } if (m < r.w / 2 + 8) return { ok: false, why: r.kind === 'lava' ? 'Not into the lava!' : r.kind === 'chasm' ? 'Not into the chasm!' : 'Choose solid ground' }; }
    return { ok: true };
  }
  function heroMove(x, y) {
    var H = B.hero, s = H.s; s.hx = x; s.hy = y; if (s.target) { if (s.target.blocker === s) s.target.blocker = null; s.target = null; } heroUnblock(s); s.target = null;
    B.heroFx.push({ k: 'mark', x: x, y: y, t0: B.time, dur: 0.8 }); AU.sfx('select', { x: x });
  }
  function heroTick(s, dt) {
    var H = B.hero, d = s.def; s.sel = !!(H && H.sel && H.s === s); s.shielded = s.shieldT > B.time;
    if (d.inspire) B.soldiers.forEach(function (o) { if (o !== s && !o.dead && o.tower && Math.hypot(o.x - s.x, o.y - s.y) < 160) o.insp = B.time + 0.4; });
    if (d.armorAura) B.soldiers.forEach(function (o) { if (o !== s && !o.dead && o.tower && o.tower.type === 'barracks' && Math.hypot(o.x - s.x, o.y - s.y) < 170) o.armT = B.time + 0.4; });
    if (d.blocks > 1) {
      s.extra = (s.extra || []).filter(function (q) { if (q.dying || q.gone || Math.hypot(q.x - s.x, q.y - s.y) > 64) { if (q.blocker === s) q.blocker = null; return false; } return true; });
      if (s.target && s.extra.length < d.blocks - 1) for (var i = 0; i < B.enemies.length; i++) { var e = B.enemies[i]; if (e.dying || e.gone || e.flying || e === s.target || s.extra.indexOf(e) >= 0) continue; if (e.blocker && !e.blocker.dead && !e.blocker.gone) continue; if (Math.hypot(e.x - s.x, e.y - s.y) < 56) { e.blocker = s; s.extra.push(e); break; } }
    }
    if (d.ranged) { updateRanged(s, dt); return true; } return false;
  }
  function updateRanged(s, dt) {
    var d = s.def, dx = s.hx - s.x, dy = s.hy - s.y, dd = Math.hypot(dx, dy), moving = dd > 4, t = null, bd = d.range, i;
    if (moving) { var step = Math.min(dd, d.speed * dt); s.x += dx / dd * step; s.y += dy / dd * step; if (Math.abs(dx) > 0.5) s.dir = dx > 0 ? 1 : -1; s.speed = d.speed; }
    if (!s.target && d.regen) s.hp = Math.min(s.maxHp, s.hp + d.regen * dt);
    s.fireT -= dt; s.swing = Math.max(0, (s.swing || 0) - dt);
    for (i = 0; i < B.enemies.length; i++) { var e = B.enemies[i]; if (e.dying || e.gone) continue; var dist = Math.hypot(e.x - s.x, (e.y - s.y) / RY); if (dist < bd) { bd = dist; t = e; } }
    if (d.blink) {
      s.blinkT -= dt;
      if (s.blinkT <= 0) {
        var vt = null, hm = 250; for (i = 0; i < B.enemies.length; i++) { var q = B.enemies[i]; if (q.dying || q.gone || q.flying) continue; if (q.hp > hm && Math.hypot(q.x - s.x, q.y - s.y) < 320) { hm = q.hp; vt = q; } }
        if (vt) { FX.emit('magic', s.x, s.y - 20, { n: 10, color: '#b060ff' }); s.x = vt.x - vt.dir * 28; s.y = vt.y; s.dir = vt.x >= s.x ? 1 : -1; s.swing = 0.3; hitEnemy(vt, rr(d.dmg) * 3, 'physical', { crit: true, pierce: 0.5, sol: true }); FX.emit('magic', s.x, s.y - 20, { n: 10, color: '#b060ff' }); AU.sfx('sword', { x: s.x }); s.blinkT = d.blink; } else s.blinkT = 0.8;
      }
    }
    if (t) { if (!moving) s.dir = t.x >= s.x ? 1 : -1; if (s.fireT <= 0) { s.fireT = d.cd; s.swing = 0.28; var dm = rr(d.dmg), hv = d.ranged;
        if (hv === 'star') B.proj.push({ k: 'dagger', hv: 'star', x: s.x + s.dir * 12, y: s.y - 34, vx: 0, vy: 0, target: t, speed: 760, dmg: dm, pierce: d.pierce, st: {}, life: 2, color: '#bff2ff', trail: [], r: 4 });
        else if (hv === 'void') B.proj.push({ k: 'dagger', hv: 'void', x: s.x + s.dir * 22, y: s.y - 44, vx: 0, vy: 0, target: t, speed: 420, dmg: dm, chain: d.chain, shred: d.shred, slowHit: d.slowHit, st: {}, life: 2.2, color: '#b070ff', trail: [], r: 7 });
        else B.proj.push({ k: 'orb', hv: 'grenade', x: s.x + s.dir * 18, y: s.y - 50, vx: 0, vy: 0, target: t, speed: 330, dmg: dm, sr: d.splash, burn: d.burn, stunHit: d.stunHit, st: {}, life: 2.5, color: '#ffa040', trail: [], r: 6 });
        AU.sfx(hv === 'star' ? 'arrow' : hv === 'void' ? 'arcane' : 'cannon', { x: s.x, vol: 0.5 }); } }
    s.anim = s.swing > 0 ? 'ATTACK' : moving ? 'WALK' : 'IDLE'; if (s.swing > 0) s.atk = 1 - s.swing / 0.28;
  }
  function heroArm() {
    if (!B || !B.hero || B.over || B.paused) return; if (!heroAlive()) { deny('Your hero has fallen'); return; } if (B.cd.hero > 0) { deny('Recharging…'); return; }
    closeRing(); B.hero.sel = false; var u = B.hero.h.ult; if (!u.target) { heroCast(null); renderSpellButtons(); return; }
    B.mode = B.mode === 'hero' ? null : 'hero'; if (B.mode) toast({ sylphie: 'Tap the path to loose Starfall Pierce', malakor: 'Tap the battlefield to open the Abyssal Singularity', kaelen: 'Tap the road to call the Cataclysm Salvo' }[B.hero.h.id] || 'Choose a target', 1800); renderSpellButtons();
  }
  function heroCast(p) { var prev = CUR_TW; CUR_TW = B.hero; try { return heroCast0(p); } finally { CUR_TW = prev; } }
  function heroCast0(p) {
    var H = B.hero, s = H.s, u = H.h.ult, lv = H.lv, k = 1 + 0.035 * (H.cl - 1), id = H.h.id;
    if (id === 'valerius') {
      FX.emit('explosion', s.x, s.y, { r: u.radius * 0.6, color: '#ffd23f' }); FX.shake = Math.max(FX.shake, 7); AU.sfx('explosion', { x: s.x, vol: 0.7 }); FX.text(s.x, s.y - 78, 'BASTION SHOCKWAVE!', { color: '#ffe58a', size: 15 }); s.swing = 0.4; s.anim = 'ATTACK';
      B.enemies.forEach(function (e) { if (e.dying || e.gone || Math.hypot(e.x - s.x, (e.y - s.y) * 1.3) > u.radius) return; hitEnemy(e, (u.dmg + 6 * lv) * k, 'physical', { slow: { amt: 0.97, t: u.stun }, sol: true }); });
      B.soldiers.forEach(function (o) { if (!o.dead && Math.hypot(o.x - s.x, o.y - s.y) < u.radius * 1.2) { o.shieldT = B.time + u.shield; o.shielded = true; FX.emit('heal', o.x, o.y - 24, { n: 3 }); } });
      B.heroFx.push({ k: 'aegis', x: s.x, y: s.y, r: u.radius, t0: B.time, dur: 0.9 });
    } else if (id === 'sylphie') {
      var cands = B.enemies.filter(function (e) { return !e.dying && !e.gone && e.x > -10 && e.x < 1290 && e.y > -10 && e.y < 730; }); if (!cands.length) { deny('No enemies to target'); return false; }
      var tg = null, td = 1e9;                                                                                  // the nearest enemy to Sylphie (ties: the one closest to the exit)
      cands.forEach(function (e) { var d = Math.hypot(e.x - s.x, (e.y - s.y) / RY); if (d < td - 1 || (Math.abs(d - td) <= 1 && tg && e.prog > tg.prog)) { td = d; tg = e; } });
      var sx0 = s.x + (tg.x >= s.x ? 8 : -8), sy0 = s.y - 30, vx0 = tg.x - sx0, vy0 = (tg.y - 14) - sy0, vl0 = Math.hypot(vx0, vy0) || 1, ux = vx0 / vl0, uy = vy0 / vl0, BL = u.len || 700, ex = sx0 + ux * BL, ey = sy0 + uy * BL;
      var dmg = (u.dmg + u.perLv * (lv - 1)) * k, arr = [];
      s.dir = tg.x >= s.x ? 1 : -1; s.swing = 0.45; AU.sfx('arrow', { x: s.x }); AU.sfx('arcane', { x: s.x, vol: 0.6 }); FX.text(s.x, s.y - 78, 'STARFALL PIERCE!', { color: '#bff2ff', size: 15 }); FX.shake = Math.max(FX.shake, 4);
      cands.forEach(function (e) {
        var px = e.x - sx0, py = (e.y - 14) - sy0, along = px * ux + py * uy, perp = Math.abs(px * -uy + py * ux);
        if (e !== tg && (along < 0 || along > BL || perp > (u.width || 44))) return;                                          // everything on the line is pierced; the nearest enemy is always hit
        FX.emit('bolt', e.x, e.y - 80, { x2: e.x, y2: e.y - 16 }); FX.emit('spark', e.x, e.y - 16, { n: 4, color: '#bff2ff' }); hitEnemy(e, dmg, 'physical', { pierce: u.pierce, slow: u.slow, sol: true }); if (arr.length < 14) arr.push({ x: e.x + rnd(-6, 6), y: e.y, at: 0.08 + arr.length * 0.04 });
      });
      for (var ai = arr.length; ai < 8; ai++) { var at2 = 40 + ai * (BL - 80) / 8; arr.push({ x: sx0 + ux * at2 + rnd(-6, 6), y: sy0 + uy * at2 + 14, at: 0.08 + ai * 0.04 }); }
      B.heroFx.push({ k: 'beam', x: sx0, y: sy0 + 26, x2: ex, y2: ey + 26, w: 22, r: 34, arr: arr, t0: B.time, dur: 1.0 }); FX.emit('explosion', tg.x, tg.y, { r: 40, color: '#9ae8ff' });
    } else if (id === 'malakor') {
      s.dir = p.x >= s.x ? 1 : -1; s.swing = 0.4; AU.sfx('arcane'); FX.text(s.x, s.y - 78, 'ABYSSAL SINGULARITY!', { color: '#d8b8ff', size: 15 });
      B.heroFx.push({ k: 'vortex', x: p.x, y: p.y, r: u.radius, t0: B.time, dur: u.dur, last: B.time, dmg: (u.dmg + u.perLv * (lv - 1)) * k });
    } else {
      var zp = nearestPathPoint(p.x, p.y); if (!zp || zp.d > 110) { deny('Target the road'); return false; }
      s.dir = zp.x >= s.x ? 1 : -1; s.swing = 0.4; AU.sfx('cannon'); FX.text(s.x, s.y - 78, 'CATACLYSM SALVO!', { color: '#ffb04a', size: 15 });
      var rk = [], dm = (u.dmg + u.perLv * (lv - 1)) * k, n;
      for (n = 0; n < u.rockets; n++) { var a0 = (n / (u.rockets - 1) - 0.5) * 2, nr = nearestPathPoint(zp.x + a0 * u.zone, zp.y + (n % 2 ? 14 : -14)); rk.push({ x: (nr ? nr.x : zp.x) + (n % 2 ? 8 : -8), y: nr ? nr.y : zp.y, at: 0.65 + n * 0.28, hit: false, dmg: dm }); }
      B.heroFx.push({ k: 'carpet', rk: rk, r: u.radius, t0: B.time, dur: 0.65 + u.rockets * 0.28 + 0.5 });
    }
    B.cd.hero = u.cd; ST.addStat('spells', 1); checkAchievements(); return true;
  }
  function updateHeroFx(dt) { var prev = CUR_TW; CUR_TW = B.hero || null; try { updateHeroFx0(dt); } finally { CUR_TW = prev; } }
  function updateHeroFx0(dt) {
    var L = B.heroFx; if (!L || !L.length) return; var i;
    for (i = 0; i < L.length; i++) {
      var f = L[i];
      if (f.k === 'vortex') {
        if (B.time - f.last >= 0.25) {
          var tk = B.time - f.last; f.last = B.time; var per = f.dmg * tk / 3.4;
          B.enemies.forEach(function (e) {
            if (e.dying || e.gone || Math.hypot(e.x - f.x, (e.y - f.y) * 1.4) > f.r) return;
            hitEnemy(e, per, 'magic', { slow: { amt: 0.65, t: 0.6 }, sol: true });
            if (!e.flying && !e.dying && !e.gone && e.path) { var cp = null, bd = 1e9, ps = e.path, j; for (j = 0; j < ps.xs.length; j += 2) { var dd = Math.hypot(ps.xs[j] - f.x, ps.ys[j] - f.y); if (dd < bd) { bd = dd; cp = j; } } if (cp != null) { var dtar = ps.ds[cp], diff = dtar - e.d, mv = clamp(diff, -34, 34) * 0.9; e.d = Math.max(0, e.d + mv); placeEnemy(e); } }
          });
          FX.emit('magic', f.x, f.y - 6, { n: 4, color: '#b070ff' });
        }
      } else if (f.k === 'carpet') {
        f.rk.forEach(function (q) { if (!q.hit && B.time - f.t0 >= q.at) { q.hit = true; FX.emit('explosion', q.x, q.y, { r: f.r, color: '#ffb04a' }); FX.shake = Math.max(FX.shake, 4); AU.sfx('explosion', { x: q.x, vol: 0.5 }); splash(q.x, q.y, f.r, q.dmg, 'physical', { burn: { dps: 8, t: 2.5 }, slow: { amt: 0.8, t: 0.7 }, sol: true }, true); } });
      }
    }
    B.heroFx = L.filter(function (f) { return B.time - f.t0 < f.dur; });
  }
  function heroEnd(win) {
    var H = B.hero; if (!H) return; var gain = H.earned + (win ? 80 : 20); ST.addHeroXp(H.h.id, gain); B.heroGain = gain; B.heroBattleLv = H.lv;
  }
  var HM_KEY = '';
  function heroHud() {
    var H = B && B.hero; if (!H) return; var s = H.s, alive = heroAlive(), r = s ? clamp(s.hp / s.maxHp, 0, 1) : 0, cd = B.cd.hero > 0 ? Math.ceil(B.cd.hero) : '', rs = !alive && H.respawn > 0 ? Math.ceil(H.respawn) : '';
    var key = [Math.round(r * 100), H.lv, rs, H.sel ? 1 : 0, alive ? 1 : 0].join('|'); if (HM_KEY === key) return; HM_KEY = key;
    var mb = $('hero-medal'); mb.classList.toggle('sel', !!H.sel); mb.classList.toggle('dead', !alive); $('hm-lv').textContent = H.lv; $('hm-hp').style.width = (r * 100) + '%'; $('hm-cd').textContent = rs;
  }
  function makeSoldier(def, x, y, tw, o) {
    o = o || {}; var s = { id: B.nid++, kind: def.kind, def: def, hp: def.hp, maxHp: def.hp, x: x, y: y, hx: x, hy: y, leash: o.leash || 110, tower: tw || null, life: o.life == null ? null : o.life, target: null, anim: 'IDLE', t: rnd(0, 3), atk: 0, atkT: 0, didHit: false, flash: 0, death: 0, dir: 1, dead: false, gone: false, healT: 1, scale: 1 };
    B.soldiers.push(s); return s;
  }
  function killSoldier(s) {
    if (s.dead) return; if (s.def.immortal) { s.hp = s.maxHp * 0.5; s.inv = 1.4; s.flash = 0.4; FX.emit('heal', s.x, s.y - 24, { n: 6 }); FX.emit('magic', s.x, s.y - 20, { n: 10, color: '#ffe58a' }); return; }
    soldierBoom(s); s.dead = true; s.death = 0.001; s.anim = 'DEATH'; if (s.target && s.target.blocker === s) s.target.blocker = null; s.target = null; FX.emit('death', s.x, s.y, { color: '#a3201c' }); AU.sfx('death', { x: s.x, vol: 0.6 });
  }
  function enemyHitSoldier(e, s) {
    if (s.inv > 0) return;
    if (s.def.dodge && Math.random() < s.def.dodge) { FX.text(s.x, s.y - 40, 'Dodge', { color: '#d8a0ff', size: 13 }); return; }
    var dmg = rr(e.def.atk) * (B.diff === 'veteran' ? 1.15 : 1) * (1 - Math.min(0.85, (s.def.armor || 0) + (s.armT > B.time ? 0.2 : 0))) * (s.shieldT > B.time ? 0.2 : 1); s.hp -= dmg; s.flash = 0.2; FX.emit('spark', s.x, s.y - 20, { n: 3 }); if (s.def.reflect && !e.dying) { CUR_TW = s.tower; hitEnemy(e, dmg * s.def.reflect + 4, 'magic', { sol: true }); CUR_TW = null; FX.emit('magic', e.x, e.y - 20, { n: 3, color: '#fff1b0' }); } AU.sfx(e.def.atk[1] > 12 ? 'hit' : 'sword', { x: s.x });
    if (e.def.chill && !s.dead) { if (!(s.chillT > B.time)) FX.text(s.x, s.y - 52, 'Chilled', { color: '#9ad8ff', size: 12 }); s.chillT = B.time + e.def.chill.t; FX.emit('magic', s.x, s.y - 24, { n: 5, color: '#9ad8ff' }); }
    if (s.hp <= 0) killSoldier(s);
  }
  function updateSoldier(s, dt) { CUR_TW = s.tower || s.riseOwner || (s.hero && B.hero) || null; updateSoldier0(s, dt); CUR_TW = null; }
  function updateSoldier0(s, dt) {
    s.t += dt; if (s.inv > 0) s.inv -= dt;
    if (s.dead) { s.death += dt / 0.8; if (s.death >= 1) s.gone = true; return; }
    s.flash = Math.max(0, s.flash - dt * 5);
    if (s.stunT > 0) { s.stunT -= dt; s.anim = 'IDLE'; s.speed = 0; if (Math.random() < dt * 6) FX.emit('spark', s.x + rnd(-8, 8), s.y - 54, { n: 1, color: '#ffe58a' }); return; }
    if (s.hero && heroTick(s, dt)) return;
    if (s.life != null) { s.life -= dt; if (s.life <= 0) { s.dead = true; s.gone = true; if (s.target && s.target.blocker === s) s.target.blocker = null; soldierBoom(s); FX.emit('magic', s.x, s.y - 20, { n: 8, color: '#9ad0ff' }); return; } }
    if (!s.target && s.def.regen) s.hp = Math.min(s.maxHp, s.hp + s.def.regen * dt);
    if (s.def.heal) { s.healT -= dt; if (s.healT <= 0) { s.healT = 2; B.soldiers.forEach(function (o) { if (!o.dead && o.hp < o.maxHp && Math.hypot(o.x - s.x, o.y - s.y) < 80) { o.hp = Math.min(o.maxHp, o.hp + s.def.heal); FX.emit('heal', o.x, o.y - 24, { n: 1 }); } }); } }
    if (s.def.axe) {   // Barbarian throwing axes: flyers and healers / casters in range
      s.axeT = (s.axeT == null ? rnd(0.4, 1.4) : s.axeT) - dt;
      if (s.axeT <= 0) {
        var ax = null, ad = s.def.axe.range, q2;
        for (var ai = 0; ai < B.enemies.length; ai++) { q2 = B.enemies[ai]; if (q2.dying || q2.gone || !(q2.flying || q2.def.heal)) continue; var dd2 = Math.hypot(q2.x - s.x, q2.y - s.y); if (dd2 < ad) { ad = dd2; ax = q2; } }
        if (ax) { B.proj.push({ k: 'axe', x: s.x, y: s.y - 26, tx: ax.x, ty: ax.y - 14, vx: 0, vy: 0, target: ax, speed: 430, dmg: rr(s.def.axe.dmg), st: {}, life: 2 }); AU.sfx('sword', { x: s.x, vol: 0.5 }); s.dir = ax.x >= s.x ? 1 : -1; s.axeT = s.def.axe.cd; } else s.axeT = 0.3;
      }
    }
    var t = s.target;
    if (t && (t.dying || t.gone || Math.hypot(t.x - s.hx, t.y - s.hy) > s.leash * (s.hero ? 2.0 : 1.35))) { if (t.blocker === s) t.blocker = null; s.target = t = null; }
    if (!t) {
      var best = null, bd = 1e9;
      for (var i = 0; i < B.enemies.length; i++) { var e = B.enemies[i]; if (e.dying || e.gone || e.flying) continue; if (e.blocker && !e.blocker.dead && !e.blocker.gone && e.blocker !== s) continue;
        var dh = Math.hypot(e.x - s.hx, e.y - s.hy); if (dh > s.leash * (s.hero ? 1.25 : 1)) continue; var d = Math.hypot(e.x - s.x, e.y - s.y); if (d < bd) { bd = d; best = e; } }
      if (best) { best.blocker = s; s.target = t = best; }
    }
    var gx, gy, sp = s.def.speed || 78;
    if (t) { if (s.hero) { var sd = s.x <= t.x ? -1 : 1, dh2 = Math.hypot(t.x - s.x, t.y - s.y); gx = t.x + sd * 22; gy = t.y; if (dh2 < 30) gx = s.x, gy = s.y; } else { gx = t.x + t.dir * 24; gy = t.y; if (Math.hypot(t.x - s.x, t.y - s.y) < 30) gx = s.x, gy = s.y; } } else { gx = s.hx; gy = s.hy; }
    var dx = gx - s.x, dy = gy - s.y, dd = Math.hypot(dx, dy);
    if (dd > 3) { var step = Math.min(dd, sp * dt); s.x += dx / dd * step; s.y += dy / dd * step; if (Math.abs(dx) > 0.5) s.dir = dx > 0 ? 1 : -1; s.anim = 'WALK'; s.speed = sp; }
    else s.anim = 'IDLE';
    if (t && Math.hypot(t.x - s.x, t.y - s.y) < (s.hero ? 40 : 34)) {
      s.anim = 'ATTACK'; s.dir = t.x >= s.x ? 1 : -1; s.atkT += dt * (s.chillT > B.time ? 0.7 : 1); var ph = (s.atkT / s.def.cd) % 1; s.atk = ph;
      if (ph >= 0.45 && !s.didHit) { s.didHit = true; var crit = s.def.crit && Math.random() < s.def.crit, dmg = rr(s.def.dmg) * (crit ? 2 : 1) * (s.insp > B.time ? 1.15 : 1); hitEnemy(t, dmg, 'physical', { crit: crit, sol: true }); AU.sfx('sword', { x: s.x }); if (s.hero && s.def.slash) B.heroFx.push({ k: 'slash', x: s.x, y: s.y, dir: s.dir, t0: B.time, dur: 0.24 });
        if (s.def.healHit) B.soldiers.forEach(function (o) { if (!o.dead && o.hp < o.maxHp && Math.hypot(o.x - s.x, o.y - s.y) < 110) { o.hp = Math.min(o.maxHp, o.hp + s.def.healHit); FX.emit('heal', o.x, o.y - 24, { n: 1 }); } });
        if (s.def.shock) { FX.emit('dust', t.x, t.y, { n: 4 }); FX.emit('explosion', t.x, t.y, { r: s.def.shock.radius * 0.5, color: '#ffb070' }); splash(t.x, t.y, s.def.shock.radius, dmg * s.def.shock.mul, 'physical', { slow: s.def.shock.slow, sol: true }); } FX.emit('spark', t.x, t.y - 20, { n: 3 });
        if (s.def.whirl) { s.hits = (s.hits || 0) + 1; if (s.hits % s.def.whirl.every === 0) { var wr = s.def.whirl.radius; B.enemies.forEach(function (q3) { if (q3 === t || q3.dying || q3.gone || q3.flying || Math.hypot(q3.x - s.x, q3.y - s.y) > wr) return; hitEnemy(q3, dmg * s.def.whirl.mul, 'physical', {}); }); for (var wa = 0; wa < 8; wa++) FX.emit('spark', s.x + Math.cos(wa * 0.785) * wr * 0.7, s.y - 16 + Math.sin(wa * 0.785) * wr * 0.4, { n: 2, color: '#ffb080' }); AU.sfx('sword', { x: s.x, vol: 0.8 }); } } }
      if (ph < 0.45) s.didHit = false;
    } else { s.atkT = 0; s.didHit = false; }
  }
  function updateBarracks(tw, dt) {
    var st = tw.stat, i, slot;
    if (tw.door > 0) tw.door = Math.max(0, tw.door - dt * 1.6);
    if (st.harpoon) { tw.harpT = (tw.harpT == null ? 2 : tw.harpT) - dt; if (tw.harpT <= 0) { var hb = null, hp = -1; B.enemies.forEach(function (q) { if (q.dying || q.gone || q.flying || q.boss) return; if (Math.hypot(q.x - tw.x, q.y - tw.y) > st.rally * 1.7) return; if (q.prog > hp) { hp = q.prog; hb = q; } });
      if (hb) { tw.harpT = st.harpoon.every; FX.emit('bolt', tw.x, tw.y - 44, { x2: hb.x, y2: hb.y - 16 }); hitEnemy(hb, st.harpoon.dmg, 'physical', {}); hb.d = Math.max(0, hb.d - st.harpoon.pull); placeEnemy(hb); FX.emit('dust', hb.x, hb.y, { n: 5 }); AU.sfx('sword', { x: hb.x, vol: 0.6 }); } else tw.harpT = 0.5; } }
    for (i = 0; i < st.count; i++) {
      slot = tw.crew[i] || (tw.crew[i] = { s: null, t: 0 });
      if (slot.s && slot.s.gone) { slot.s = null; slot.t = st.respawn; }
      if (!slot.s) {
        slot.t -= dt;
        if (slot.t <= 0) {
          var s = makeSoldier((st.soldiers && st.soldiers[i]) || st.soldier, tw.x, tw.y - 2, tw, { leash: st.rally * 0.95 }); slot.s = s; tw.door = 1; s.hx = tw.rally.x + POSTS[i][0]; s.hy = tw.rally.y + POSTS[i][1]; AU.sfx('select', { x: tw.x });
        }
      } else { slot.s.hx = tw.rally.x + POSTS[i][0]; slot.s.hy = tw.rally.y + POSTS[i][1]; slot.s.leash = st.rally * 0.95; }
    }
  }

  /* ---- combat statistics: per-tower damage / kills, match history (sold / fused-away towers still count toward the match) ---- */
  function hybridById2(id) { for (var i = 0; i < CFG.HYBRIDS.length; i++) if (CFG.HYBRIDS[i].id === id) return CFG.HYBRIDS[i]; return null; }
  function towerDisplay(tw) {
    var T = CFG.TOWERS[tw.type], h = tw.hybrid ? hybridById2(tw.hybrid) : null;
    var ty = tw.type, tier = tw.tier, spec = tw.spec, fx = h ? { col: h.col, role: 'core', id: h.id } : null, para = tier === 5 ? { deg: 100 } : null;
    function draw(c, t) { var o = { type: ty, tier: tier, spec: spec, x: 0, y: 0, aim: Math.sin(t * 0.9) * 0.9, fire: Math.max(0, 1 - (t % 2.4) * 3), id: 1 }; if (fx) o.fx = fx; if (para) o.para = para; RD.drawTower(c, o); }
    if (h) return { icon: h.icon || T.icon, name: h.name, draw: draw };
    if (tw.tier === 5) return { icon: '👑', name: CFG.PARAGONS[tw.type].name, draw: draw };
    var sp = tw.tier === 4 && tw.spec && T.specs[tw.spec]; if (sp) return { icon: sp.icon || T.icon, name: sp.name, draw: draw };
    return { icon: T.icon, name: (T.tiers[Math.min(tw.tier, 3) - 1] || T).name || T.name, draw: draw };
  }
  function fmtK(n) { n = Math.round(n || 0); return n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : n >= 1e4 ? (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K' : fmt(n); }
  function archiveTower(tw, snapshot) {   // keep a record of this tower's combat record in the match history
    var d = towerDisplay(tw), ref = snapshot ? { totalDamage: tw.totalDamage || 0, kills: tw.kills || 0 } : tw;
    B.hist.push({ icon: d.icon, name: d.name, draw: d.draw, ref: ref });
  }
  function statPillText(tw) { return '<span>⚔️ Damage: <b>' + fmtK(tw.totalDamage) + '</b></span><i>•</i><span>💀 Kills: <b>' + fmt(tw.kills || 0) + '</b></span>'; }
  function updateStatPill() { var r = B && B.ring; if (!r || !r.tw) return; var el = ringEl.querySelector('.tw-statpill'); if (!el) return; var h = statPillText(r.tw); if (el._h !== h) { el._h = h; el.innerHTML = h; } }

  /* ---- towers ---- */
  function createTower(slot, type) {
    var tw = { id: B.nid++, type: type, tier: 1, spec: null, x: slot.x, y: slot.y, slot: slot, aim: -0.6, fire: 0, cdT: 0.4, build: 0, buildDur: 1.1, door: 0, disabled: 0, sel: false, invested: 0, crew: [], target: null, rally: { x: slot.x, y: slot.y + 52 } };
    tw.stat = computeStat(tw); if (type === 'barracks') { tw.rally = nearestRally(tw); } tw.totalDamage = 0; tw.kills = 0; slot.tower = tw; B.towers.push(tw); return tw;
  }
  function nearestRally(tw) { var p = nearestPathPoint(tw.x, tw.y + 10); return p ? { x: p.x, y: p.y } : { x: tw.x, y: tw.y + 50 }; }
  function towerOrigin(tw) { var ty = RD.towerTopY(tw) * (tw.type === 'artillery' ? 0.62 : tw.type === 'mage' ? 0.92 : 0.7); return { x: tw.x + Math.cos(tw.aim) * 8, y: tw.y - ty }; }
  var CUR_TW = null;                                  // the tower whose shot / soldier is currently dealing damage (kill credit for paragon degrees)
  function updateTower(tw, dt) {
    tw.fire = Math.max(0, tw.fire - dt * 2.6);
    if (tw.build < 1) { tw.build = Math.min(1, tw.build + dt / tw.buildDur); if (tw.build >= 1) { FX.emit('dust', tw.x, tw.y, { n: 6 }); } return; }
    if (tw.disabled > 0) { tw.disabled -= dt; if (Math.random() < dt * 6) FX.emit('smoke', tw.x + rnd(-14, 14), tw.y - 60, { n: 1 }); return; }
    var st = tw.stat;
    if (tw.altarOf) { if (tw.crew.length) tw.crew.forEach(function (cr) { if (cr.s) { cr.s.dead = true; cr.s.gone = true; cr.s = null; } }); tw.crew.length = 0; return; }   // linked altar: it only feeds its core
    if (tw.type === 'barracks') { CUR_TW = tw; updateBarracks(tw, dt); CUR_TW = null; return; }
    var r = st.range * (B.blizzard ? 0.8 : 1) * (1 + auraBonus(tw)), best = null, bp = -1, cy = tw.y - 14;
    for (var i = 0; i < B.enemies.length; i++) { var e = B.enemies[i]; if (e.dying || e.gone) continue; if (st.targets === 'ground' && e.flying) continue; if (!ell(e.x - tw.x, e.y - cy, r)) continue; if (e.prog > bp) { bp = e.prog; best = e; } }
    tw.target = best; if (best) tw.aim = Math.atan2(best.y - cy, best.x - tw.x);
    tw.cdT -= dt; if (tw.cdT <= 0 && best) { tw.cdT = st.cd; var n0 = B.proj.length, j; CUR_TW = tw; fireTower(tw, best); CUR_TW = null; for (j = n0; j < B.proj.length; j++) B.proj[j].tw = tw; }
  }
  /* Crossbow Fort war-standard: nearby towers gain range (the strongest single aura applies) */
  function auraBonus(tw) {
    var b = 0; for (var i = 0; i < B.towers.length; i++) { var o = B.towers[i]; if (o === tw || !o.stat || !o.stat.aura || o.build < 1 || o.disabled > 0) continue; if (Math.hypot(o.x - tw.x, o.y - tw.y) <= o.stat.aura.radius) b = Math.max(b, o.stat.aura.range); }
    return b;
  }
  function fireTower(tw, e) {
    var st = tw.stat, o = towerOrigin(tw), k = st.proj, tx = e.x, ty = e.y - 16;
    if (ADM.oneHit) { var big = {}, kk; for (kk in st) big[kk] = st[kk]; big.dmg = [1e7, 1e7]; st = big; }   // admin: 1-hit-kill towers
    tw.fire = 1; tw.aim = Math.atan2(ty - o.y, tx - o.x); tw.shots = (tw.shots || 0) + 1;
    if (st.para === 'archer') { fireSniper(tw, e, st, o); return; } if (st.para === 'artillery') { fireDoom(tw, e, st, o); return; }
    if (k === 'arrow' || k === 'bullet' || k === 'bolt') {
      var crit = st.crit && Math.random() < st.crit;
      B.proj.push({ k: k === 'bullet' ? 'bullet' : k === 'bolt' ? 'bolt' : 'arrow', x: o.x, y: o.y, vx: 0, vy: 0, target: e, speed: st.speed, dmg: rr(st.dmg) * (crit ? 2 * (1 + (B.mods.archerCritDmg || 0)) : 1), crit: crit, st: st, trail: [], life: 2 }); AU.sfx(k === 'bullet' ? 'cannon' : 'bow', { x: tw.x, vol: k === 'bullet' ? 0.5 : k === 'bolt' ? 0.8 : 1 });
      var lp = B.proj[B.proj.length - 1]; if (lp) { if (st.tornado && tw.shots % st.tornado.every === 0) lp.tornado = st.tornado; if (st.mark) lp.mark = st.mark; }
      if (st.rail && tw.shots % st.rail.every === 0) { FX.emit('spark', o.x, o.y, { n: 6, color: '#bfe6ff' }); chainFrom(e, st.rail.chain, rr(st.dmg) * 1.2, '#bfe6ff'); AU.sfx('arcane', { x: tw.x, vol: 0.8 }); }
      if (k === 'bullet') FX.emit('smoke', o.x + Math.cos(tw.aim) * 24, o.y + Math.sin(tw.aim) * 24, { n: 2, color: '#c8c8c8' });
    } else if (k === 'magic') {
      B.proj.push({ k: 'magic', x: o.x, y: o.y, vx: 0, vy: 0, target: e, speed: st.speed, dmg: rr(st.dmg), st: st, trail: [], life: 2, color: st.color || '#8fd0ff' }); AU.sfx('arcane', { x: tw.x }); FX.emit('magic', o.x, o.y, { n: 4, color: st.color });
    } else if (k === 'cannon') {
      var dd = Math.hypot(tx - tw.x, ty - tw.y), dur = clamp(dd / st.speed, 0.45, 1.4), px = e.x, py = e.y;
      if (!e.flying && !(e.blocker && !e.blocker.dead)) { posAt(e.path, Math.min(e.path.len, e.d + e.baseSpeed * (e.slow ? 1 - e.slow.amt : 1) * dur)); px = TP.x; py = TP.y; }
      B.proj.push({ k: 'cannon', sx: tw.x, sy: tw.y - 6, x: tw.x, y: tw.y, tx: px, ty: py, u: 0, dur: dur, h: 0, top: RD.towerTopY(tw) * 0.62, dmg: rr(st.dmg), st: st, life: 3 }); AU.sfx('cannon', { x: tw.x });
      FX.emit('smoke', o.x + Math.cos(tw.aim) * 30, o.y + Math.sin(tw.aim) * 30, { n: 4 }); FX.emit('spark', o.x + Math.cos(tw.aim) * 34, o.y + Math.sin(tw.aim) * 34, { n: 5 });
    } else if (k === 'quake') {      // Seismic Cannon: the ground itself is the shell — 360° quake + burning ground around the tower
      var qr = st.quake.radius; splash(tw.x, tw.y, qr, rr(st.dmg), 'physical', { burn: st.burn, slow: st.slow, ashred: st.shredQuake ? { amt: st.shredQuake.armor, t: st.shredQuake.t } : null, shred: st.shredQuake ? { amt: st.shredQuake.mres, max: st.shredQuake.mres, t: st.shredQuake.t } : null }); AU.sfx('explosion', { x: tw.x, vol: 0.9 }); FX.emit('explosion', tw.x, tw.y, { r: qr * 0.55 });
      for (var qa = 0; qa < 10; qa++) { var qq = qa / 10 * Math.PI * 2; FX.emit('dust', tw.x + Math.cos(qq) * qr * 0.7, tw.y + Math.sin(qq) * qr * 0.55, { n: 3 }); FX.emit('spark', tw.x + Math.cos(qq) * qr * 0.45, tw.y + Math.sin(qq) * qr * 0.35, { n: 2, color: '#ff8a2a' }); }
    } else if (k === 'tesla' || k === 'storm') {
      var hit = [e], cur = e, chain = st.chain || 4; FX.emit('bolt', o.x, o.y - 6, { x2: e.x, y2: e.y - 18 });
      for (var n = 1; n < chain; n++) { var nx = null, nd = 125; B.enemies.forEach(function (q) { if (q.dying || q.gone || hit.indexOf(q) >= 0) return; var d = Math.hypot(q.x - cur.x, q.y - cur.y); if (d < nd) { nd = d; nx = q; } }); if (!nx) break; FX.emit('bolt', cur.x, cur.y - 18, { x2: nx.x, y2: nx.y - 18 }); hit.push(nx); cur = nx; }
      if (st.nexus && tw.shots % st.nexus.every === 0) nexusSurge(tw, st, o);
      if (k === 'storm') arcShock(e.x, e.y, rr(st.dmg));
      hit.forEach(function (q, i) { hitEnemy(q, rr(st.dmg) * Math.pow(0.86, i), 'magic', k === 'storm' ? { slow: st.slow, shred: st.shred } : null); FX.emit('spark', q.x, q.y - 18, { n: 3, color: k === 'storm' ? '#d8b8ff' : '#bfe6ff' }); }); AU.sfx('arcane', { x: tw.x, vol: 0.9 });
    }
  }
  /* ---- hybrid / paragon battle helpers ---- */
  function chainFrom(e, n, dmg, col) {
    var hit = [e], cur = e, i; FX.emit('bolt', e.x, e.y - 60, { x2: e.x, y2: e.y - 18 });
    for (i = 1; i < n; i++) { var nx = null, nd = 130; B.enemies.forEach(function (q) { if (q.dying || q.gone || hit.indexOf(q) >= 0) return; var d = Math.hypot(q.x - cur.x, q.y - cur.y); if (d < nd) { nd = d; nx = q; } }); if (!nx) break; FX.emit('bolt', cur.x, cur.y - 18, { x2: nx.x, y2: nx.y - 18 }); hit.push(nx); cur = nx; }
    hit.forEach(function (q, k) { hitEnemy(q, dmg * Math.pow(0.88, k), 'magic', {}); FX.emit('spark', q.x, q.y - 18, { n: 3, color: col }); });
  }
  function tornado(x, y, tn) {
    for (var a = 0; a < 8; a++) { var an = a / 8 * TAU; FX.emit('dust', x + Math.cos(an) * tn.radius * 0.5, y - a * 4 + Math.sin(an) * tn.radius * 0.3, { n: 2 }); }
    FX.emit('poison', x, y - 20, { n: 6 }); AU.sfx('arcane', { x: x, vol: 0.4 }); splash(x, y, tn.radius, tn.dmg, 'physical', { poison: tn.poison, slow: tn.slow }, true);
  }
  function addPool(x, y, pc) { if (B.pools.length > 22) B.pools.shift(); B.pools.push({ x: x, y: y, r: pc.radius, t: pc.t, max: pc.t, tick: 0.2, armor: pc.armor, mres: pc.mres, tw: CUR_TW }); }
  function nexusSurge(tw, st, o) {
    var n = 0, r = st.range * 1.15; FX.emit('magic', o.x, o.y, { n: 14, color: '#d8b8ff' }); AU.sfx('arcane', { x: tw.x, vol: 1 });
    B.enemies.forEach(function (q) { if (n >= 12 || q.dying || q.gone || !ell(q.x - tw.x, q.y - tw.y, r)) return; n++; FX.emit('bolt', o.x, o.y - 6, { x2: q.x, y2: q.y - 18 }); hitEnemy(q, rr(st.dmg) * 2.2, 'magic', { slow: st.slow, shred: st.shred }); });
  }
  function strongestEnemy() { var b = null; B.enemies.forEach(function (q) { if (q.dying || q.gone) return; if (!b || q.hp > b.hp) b = q; }); return b; }
  /* Citadel Grand Marksman: two bolts per volley; every 7th shot is a global-range sniper round at the toughest enemy on the map */
  function fireSniper(tw, e, st, o) {
    var sn = st.sniper && tw.shots % st.sniper.every === 0, tg = e, i;
    if (sn) { tg = strongestEnemy() || e; FX.emit('spark', o.x, o.y, { n: 8, color: '#ffe58a' }); AU.sfx('cannon', { x: tw.x, vol: 0.5 }); tw.aim = Math.atan2(tg.y - o.y, tg.x - o.x); }
    for (i = 0; i < (sn ? 1 : 2); i++) {
      var crit = st.crit && Math.random() < st.crit;
      B.proj.push({ k: 'bolt', x: o.x, y: o.y + (i ? 6 : -4), vx: 0, vy: 0, target: tg, speed: st.speed * (sn ? 1.5 : 1), dmg: rr(st.dmg) * (sn ? st.sniper.mul : 1) * (crit ? 2 * (1 + (B.mods.archerCritDmg || 0)) : 1), crit: crit || sn, st: st, trail: [], life: sn ? 4 : 2 });
    }
    AU.sfx('bow', { x: tw.x, vol: 0.4 });
  }
  /* Doomsday Cataclysm Core: electric quake around the tower + global homing missiles; behaviour set by the firing mode */
  function fireDoom(tw, e, st, o) {
    var md = st.mode || 0, qr = st.quake.radius, i, list = [];
    splash(tw.x, tw.y, qr, rr(st.dmg) * 0.7, 'magic', { slow: st.slow }); AU.sfx('explosion', { x: tw.x, vol: 0.9 }); FX.emit('explosion', tw.x, tw.y, { r: qr * 0.5, color: '#9fd0ff' });
    for (i = 0; i < 10; i++) { var qa = i / 10 * TAU; FX.emit('bolt', tw.x + Math.cos(qa) * qr * 0.3, tw.y + Math.sin(qa) * qr * 0.2, { x2: tw.x + Math.cos(qa) * qr * 0.85, y2: tw.y + Math.sin(qa) * qr * 0.6 }); }
    B.enemies.forEach(function (q) { if (!q.dying && !q.gone) list.push(q); });
    if (md === 0) list.sort(function (a, b) { return (b.boss ? 1e9 : 0) + b.hp - ((a.boss ? 1e9 : 0) + a.hp); }); else if (md === 1) list.sort(function () { return Math.random() - 0.5; }); else list.sort(function (a, b) { return b.prog - a.prog; });
    var n = st.missiles + Math.floor(paraDegree(tw) / 20);
    for (i = 0; i < n && i < list.length; i++) B.proj.push({ k: 'missile', x: o.x + rnd(-8, 8), y: o.y - 6, vx: 0, vy: 0, target: list[i], speed: 520, dmg: rr(st.dmg) * 0.5, r: st.missileR || 64, boss: md === 0, st: st, trail: [], life: 5 });
  }
  function castSkyfall(tw) {
    var sf = CFG.PARAGONS.archer.skyfall, tg = strongestEnemy(); if (!tg) { toast('No target in sight', 1400); return; }
    tw.skyT = sf.cd; AU.sfx('fire'); var i; for (i = 0; i < sf.arrows; i++) { var a = Math.random() * TAU, r = Math.sqrt(Math.random()) * sf.radius; B.sky.push({ x: tg.x + Math.cos(a) * r, y: tg.y + Math.sin(a) * r * 0.6, t: -i * 0.07, hit: false, dmg: sf.dmg, tw: tw }); }
    toast('Skyfall Barrage!', 1400);
  }
  function updateExtras(dt) {
    var i;
    for (i = 0; i < B.towers.length; i++) {
      var tw = B.towers[i], st = tw.stat; if (!st || tw.build < 1) continue;
      if (st.conduit && tw.link) {          // Overload Conduit: continuous arc between the two plots
        tw.cT = (tw.cT || 0) - dt; if (tw.cT <= 0) { tw.cT = 0.2; var ax = tw.x, ay = tw.y - 44, bx = tw.link.x, by = tw.link.y - 44, w = st.conduit.width * 0.5; CUR_TW = tw;
          B.enemies.forEach(function (q) { if (q.dying || q.gone) return; var px = q.x, py = q.y - 18, vx = bx - ax, vy = by - ay, u = clamp(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy), 0, 1), d = Math.hypot(px - (ax + vx * u), py - (ay + vy * u)); if (d < w) { hitEnemy(q, st.conduit.dps * 0.2, 'magic', { slow: { amt: 0.45, t: 0.4 } }); FX.emit('spark', q.x, q.y - 18, { n: 1, color: '#bfe6ff' }); } }); CUR_TW = null; }
      }
      if (tw.tier === 5) {
        if (tw.skyT > 0) tw.skyT -= dt;
        tw.dgT = (tw.dgT || 0) - dt; if (tw.dgT <= 0) { tw.dgT = 1; var dg = paraDegree(tw); if (dg !== tw.deg) { tw.deg = dg; tw.para.deg = dg; tw.stat = computeStat(tw); ST.setStatMax('paraDeg', dg); if (dg >= 75 && !ST.hasAchievement('supreme_degree')) checkAchievements(); } if (st.support) B.soldiers.forEach(function (q) { if (!q.dead && q.hp < q.maxHp && Math.hypot(q.x - tw.x, q.y - tw.y) < 260) { q.hp = Math.min(q.maxHp, q.hp + 6); FX.emit('heal', q.x, q.y - 24, { n: 1 }); } }); }
      }
    }
    for (i = 0; i < B.pools.length; i++) { var pl = B.pools[i]; pl.t -= dt; pl.tick -= dt; if (pl.tick <= 0) { pl.tick = 0.5; CUR_TW = pl.tw;
      B.enemies.forEach(function (q) { if (q.dying || q.gone || q.flying || !ell(q.x - pl.x, q.y - pl.y, pl.r)) return; hitEnemy(q, 7, 'magic', { ashred: { amt: pl.armor, t: 1.2 }, shred: { amt: 0.12, max: pl.mres, t: 1.2 } }); }); CUR_TW = null; } }
    B.pools = B.pools.filter(function (q) { return q.t > 0; });
    for (i = 0; i < B.sky.length; i++) { var sk = B.sky[i]; sk.t += dt; if (!sk.hit && sk.t >= 0.35) { sk.hit = true; CUR_TW = sk.tw; splash(sk.x, sk.y, 50, sk.dmg, 'physical', { poison: { dps: 10, t: 3 } }, true); CUR_TW = null; FX.emit('spark', sk.x, sk.y, { n: 3, color: '#ffe58a' }); } }
    B.sky = B.sky.filter(function (q) { return q.t < 0.6; });
  }
  /* ---- extra battle drawing (all isolated in save/restore) ---- */
  function drawPools(c) {
    B.pools.forEach(function (pl) {
      var a = Math.min(1, pl.t / 1.2, (pl.max - pl.t) / 0.3 + 0.2), pu = 0.7 + 0.3 * Math.sin(B.time * 4 + pl.x);
      c.save(); c.translate(pl.x, pl.y); c.globalAlpha = 0.65 * a; var g = c.createRadialGradient(0, 0, 4, 0, 0, pl.r); g.addColorStop(0, 'rgba(255,170,255,' + pu + ')'); g.addColorStop(0.6, 'rgba(160,80,230,.6)'); g.addColorStop(1, 'rgba(90,30,150,0)');
      c.fillStyle = g; c.beginPath(); c.ellipse(0, 0, pl.r, pl.r * RY, 0, 0, TAU); c.fill(); c.globalAlpha = 0.5 * a; c.strokeStyle = '#e8b8ff'; c.lineWidth = 2; c.beginPath(); c.ellipse(0, 0, pl.r * 0.8, pl.r * RY * 0.8, 0, 0, TAU); c.stroke(); c.restore();
    });
  }
  function drawLinks(c) {
    B.towers.forEach(function (tw) { if (!tw.hybrid || !tw.link || tw.build < 1 || !(tw.stat && tw.stat.conduit)) return; var H = hybridById(tw.hybrid); RD.drawBridge(c, tw.x, tw.y - 44, tw.link.x, tw.link.y - 44, H ? H.col : '#ffd23f', B.time, !!(tw.stat && tw.stat.conduit)); });
    B.sky.forEach(function (sk) { if (sk.t < 0 || sk.t >= 0.35) return; var u = sk.t / 0.35, y = sk.y - (1 - u) * 340; c.save(); c.strokeStyle = '#ffe58a'; c.lineWidth = 2.5; c.lineCap = 'round'; c.beginPath(); c.moveTo(sk.x - 3, y - 26); c.lineTo(sk.x, y); c.stroke(); c.strokeStyle = '#fff'; c.lineWidth = 1; c.stroke(); c.restore(); });
  }
  function drawNeighborHL(c, o, me) {
    var pu = 0.6 + 0.4 * Math.sin(B.time * 5); c.save(); c.globalCompositeOperation = 'lighter'; c.strokeStyle = '#9ad8ff'; c.lineWidth = 4; c.globalAlpha = 0.5 + 0.4 * pu; c.beginPath(); c.ellipse(o.x, o.y + 2, 52, 17, 0, 0, TAU); c.stroke();
    c.setLineDash([9, 7]); c.lineDashOffset = -B.time * 30; c.globalAlpha = 0.6; c.beginPath(); c.moveTo(me.x, me.y - 44); c.lineTo(o.x, o.y - 44); c.stroke(); c.setLineDash([]); c.restore();
  }
  function drawMissile(c, q) {
    var a = Math.atan2(q.vy || 0.001, q.vx || 1); c.save(); c.translate(q.x, q.y); c.rotate(a); c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.5; c.fillStyle = '#ffb060'; c.beginPath(); c.ellipse(-10, 0, 14, 3.5, 0, 0, TAU); c.fill(); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
    c.fillStyle = '#d8dce8'; c.strokeStyle = '#1b1410'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(9, 0); c.lineTo(-4, -3.4); c.lineTo(-7, 0); c.lineTo(-4, 3.4); c.closePath(); c.fill(); c.stroke(); c.restore();
  }
  /* ---- fusion / ascension ---- */
  function unbound() { return ST.unboundMastery(); }
  function discover(id, name, reward) { if (!ST.discoverFusion(id)) return; AU.sfx('star'); ALERT.q.push({ kind: 'fusion', id: id, name: name, reward: reward }); alertNext(); }
  function paragonLimit() { return unbound() ? 4 : CFG.PARAGON_LIMIT; }
  var MODE_INFO = {
    archer: [{ name: 'Pure Damage', icon: '🎯', tag: 'DAMAGE', body: '+30% damage on every volley and sniper round.' }, { name: 'Crowd Control', icon: '❄', tag: 'CONTROL', body: 'Bolts slow every enemy they strike by 35%.' }, { name: 'Summon / Support', icon: '🛠', tag: 'SUPPORT', body: 'A war-standard aura grants nearby towers +15% range; allies nearby regenerate.' }],
    barracks: [{ name: 'Pure Damage', icon: '🎯', tag: 'DAMAGE', body: 'Champions strike 30% harder.' }, { name: 'Crowd Control', icon: '❄', tag: 'CONTROL', body: 'Every strike sends a stunning shockwave through nearby foes.' }, { name: 'Summon / Support', icon: '🛠', tag: 'SUPPORT', body: 'Champions heal nearby allies and regenerate twice as fast.' }],
    mage: [{ name: 'Pure Damage', icon: '🎯', tag: 'DAMAGE', body: '+30% arcane damage on every chain.' }, { name: 'Crowd Control', icon: '❄', tag: 'CONTROL', body: 'Lightning slows by 50% and shreds magic resistance deeply.' }, { name: 'Summon / Support', icon: '🛠', tag: 'SUPPORT', body: 'Up to 16 skeletons last 50% longer; nearby towers gain +12% range.' }],
    artillery: [{ name: 'Pure Damage', icon: '🎯', tag: 'DAMAGE', body: 'Anti-boss: +35% damage, missiles prioritise bosses and the toughest foes (+50% vs bosses).' }, { name: 'Crowd Control', icon: '❄', tag: 'CONTROL', body: 'Massive AoE: wider quakes that slow, and larger missile blasts at random targets.' }, { name: 'Summon / Support', icon: '🛠', tag: 'SUPPORT', body: 'Utility: nearby towers gain +15% range and allied soldiers are mended; missiles chase the leaders.' }]
  };
  function paraPreviewDegree(tw) { var trio = paragonTrio(tw), kills = 0, inv = 0; if (!trio) return 1; trio.forEach(function (o) { kills += o.kills || 0; inv += o.invested; }); return 1 + Math.min(99, Math.floor(kills / 6 + inv / 120)); }
  function fuseOptions(tw) {
    var out = []; if (tw.tier !== 4 || tw.hybrid || tw.altarOf || tw.build < 1) return out;
    B.towers.forEach(function (o) { if (o === tw || o.tier !== 4 || o.hybrid || o.altarOf || o.build < 1 || o.type === tw.type || Math.hypot(o.x - tw.x, o.y - tw.y) > 240) return; var h = CFG.findHybrid(tw.type, tw.spec, o.type, o.spec); if (h) out.push({ h: h, other: o }); });
    return out;
  }
  function resetCrew(tw) { tw.crew.forEach(function (c) { if (c.s) { c.s.dead = true; c.s.gone = true; if (c.s.target && c.s.target.blocker === c.s) c.s.target.blocker = null; } c.s = null; c.t = 0.5; }); }
  function doFuse(tw, other, h) {
    if (B.gold < h.cost) return deny('Not enough gold');
    var core = tw.type === h.core[0] && tw.spec === h.core[1] ? tw : other, altar = core === tw ? other : tw;
    B.gold -= h.cost;
    var linkVal = CFG.towerInvested(altar.type, altar.tier, altar.spec) + (altar.fuseCost || 0);
    resetCrew(altar); if (altar.crew) altar.crew.length = 0;
    archiveTower(altar, false); archiveTower(core, true); core.totalDamage = 0; core.kills = 0; B.fusions++;   // the fused tower starts fresh; both sources stay in the match history
    /* ONE atomic assignment: the core becomes the finished hybrid and the partner plot is absorbed (cleared, buildable again) before any frame is drawn */
    core.hybrid = h.id; core.link = { x: altar.x, y: altar.y }; core.altarOf = null; core.fuseCost = h.cost; core.linkVal = linkVal; core.invested += h.cost + (altar.invested || 0); core.fx = { col: h.col, role: 'core', id: h.id };
    B.towers.splice(B.towers.indexOf(altar), 1); if (altar.slot) altar.slot.tower = null; altar.sel = false;
    core.stat = computeStat(core); core.target = null; if (core.type === 'barracks') resetCrew(core);
    FX.emit('dust', altar.x, altar.y, { n: 12 }); FX.emit('magic', altar.x, altar.y - 50, { n: 12, color: h.col });
    AU.sfx('upgrade', { x: core.x }); FX.emit('magic', core.x, core.y - 60, { n: 16, color: h.col }); setBanner('<b>' + esc(h.name) + '</b><br><small>Fusion complete</small>', 2.6); ST.addStat('fusions', 1); discover(h.id, h.name, 1); checkAchievements(); hudUpdate(); closeRing();
  }
  function unlinkTower(tw) {
    if (tw.hybrid) { tw.link = null; tw.hybrid = null; tw.fx = null; tw.linkVal = 0; }
    if (tw.altarOf) { var core = tw.altarOf; core.hybrid = null; core.link = null; core.fx = null; core.fuseCost = 0; core.stat = computeStat(core); if (core.type === 'barracks') resetCrew(core); }
  }
  function paragonTrio(tw) {
    var by = {}; B.towers.forEach(function (o) { if (o.type === tw.type && o.tier === 4 && !o.hybrid && !o.altarOf && o.build >= 1 && !by[o.spec]) by[o.spec] = o; });
    return by.a && by.b && by.c && (by.a === tw || by.b === tw || by.c === tw) ? [by.a, by.b, by.c] : null;
  }
  function ascend(tw) {
    var P = CFG.PARAGONS[tw.type], trio = paragonTrio(tw); if (!trio) return deny('Build all three Tier IV specialisations first');
    if (B.towers.filter(function (o) { return o.tier === 5; }).length >= paragonLimit()) return deny('Paragon limit reached (Unbound Mastery lifts it)');
    if (B.gold < P.cost) return deny('Not enough gold');
    B.gold -= P.cost; var kills = 0, inv = 0; trio.forEach(function (o) { kills += o.kills || 0; inv += o.invested; });
    trio.forEach(function (o) { if (o === tw) archiveTower(o, true); else archiveTower(o, false); });
    trio.forEach(function (o) { if (o === tw) return; resetCrew(o); FX.emit('magic', o.x, o.y - 50, { n: 14, color: P.col }); FX.emit('dust', o.x, o.y, { n: 8 }); B.towers.splice(B.towers.indexOf(o), 1); o.slot.tower = null; });
    resetCrew(tw); tw.tier = 5; tw.spec = 'p'; tw.para = { kills: kills, inv: inv }; tw.kills = 0; tw.totalDamage = 0; B.paragons++; tw.invested = inv + P.cost; tw.hybrid = null; tw.link = null; tw.fx = null; tw.linkVal = 0; tw.mode = 0; tw.skyT = 0; tw.shots = 0;
    tw.deg = paraDegree(tw); tw.para.deg = tw.deg; tw.stat = computeStat(tw); tw.build = 0.2; tw.buildDur = 1.6; tw.target = null;
    AU.sfx('upgrade', { x: tw.x }); FX.emit('explosion', tw.x, tw.y - 40, { r: 90, color: '#ffe58a' }); FX.emit('magic', tw.x, tw.y - 70, { n: 24, color: '#ffd23f' }); FX.shake = Math.max(FX.shake || 0, 6);
    setBanner('<b>' + esc(P.name) + '</b><br><small>Paragon ascended — Degree ' + tw.deg + '</small>', 3.2); ST.addStat('paragons', 1); ST.setStatMax('paraDeg', tw.deg); ST.setStatMax('paraActive', B.towers.filter(function (o) { return o.tier === 5; }).length); discover('p:' + tw.type, P.name, 2); checkAchievements(); hudUpdate(); closeRing();
  }
  function sellValue(tw) { return tw.tier === 5 ? Math.floor(tw.invested * CFG.SELL_RATE) : Math.floor((CFG.towerInvested(tw.type, tw.tier, tw.spec) + (tw.fuseCost || 0) + (tw.linkVal || 0)) * CFG.SELL_RATE); }

  /* Leyline Surge capstone: a bonus arcane shockwave rolls out from the target */
  function arcShock(x, y, dmg) {
    if (!(B.mods.arcShock > 0) || Math.random() >= B.mods.arcShock) return;
    FX.emit('explosion', x, y, { r: 52, color: '#b88cff' }); FX.emit('magic', x, y, { n: 10, color: '#d8b8ff' }); AU.sfx('arcane', { x: x, vol: 0.5 });
    splash(x, y, 78, dmg * 0.6, 'magic', null, true);
  }
  function splash(x, y, r, dmg, type, o, air) {
    B.enemies.forEach(function (q) { if (q.dying || q.gone || (q.flying && !air)) return; var dx = q.x - x, dy = q.y - y; if (!ell(dx, dy, r)) return; var f = 1 - 0.45 * Math.min(1, Math.hypot(dx, dy / RY) / r); hitEnemy(q, dmg * f, type, o); });
  }
  function updateProj(p, dt) { CUR_TW = p.tw || null; updateProj0(p, dt); CUR_TW = null; }
  function updateProj0(p, dt) {
    p.life -= dt; if (p.life <= 0) { p.dead = true; return; }
    if (p.k === 'cannon') {
      p.u += dt / p.dur; var u = Math.min(1, p.u); p.x = p.sx + (p.tx - p.sx) * u; p.y = p.sy + (p.ty - p.sy) * u; p.h = 4 * 70 * u * (1 - u) + (1 - u) * p.top;
      if (p.u >= 1) { p.dead = true; var st = p.st, r = st.splash || 56; FX.emit('explosion', p.tx, p.ty, { r: r * 0.85 }); AU.sfx('explosion', { x: p.tx }); if (st.pool) addPool(p.tx, p.ty, st.pool); splash(p.tx, p.ty, r, p.dmg, 'physical', { burn: st.burn, slow: B.mods.artStun ? { amt: 0.92, t: 0.8 } : null, bossMul: B.mods.artBoss ? 1 + B.mods.artBoss : 0 }); }
      return;
    }
    var t = p.target; if (t && !t.dying && !t.gone) { p.tx = t.x; p.ty = t.y - (t.flying ? 6 : 16); } else if (p.tx == null) { p.dead = true; return; }
    var dx = p.tx - p.x, dy = p.ty - p.y, d = Math.hypot(dx, dy), step = p.speed * dt;
    if (d <= step + 5) { p.dead = true; impact(p, t && !t.dying && !t.gone ? t : null); return; }
    p.vx = dx / d * p.speed; p.vy = dy / d * p.speed; p.x += dx / d * step; p.y += dy / d * step;
    if (p.trail) { p.trail.push({ x: p.x, y: p.y }); if (p.trail.length > 7) p.trail.shift(); }
  }
  function impact(p, t) {
    var st = p.st;
    if (p.k === 'dagger') {
      if (!t) return;
      if (p.hv === 'void') { FX.emit('magic', t.x, t.y - 16, { n: 6, color: '#b070ff' }); hitEnemy(t, p.dmg, 'magic', { shred: p.shred, slow: p.slowHit, sol: true }); var cur = t, hit = [t], ci;
        for (ci = 0; ci < (p.chain || 0); ci++) { var nx = null, nd = 120; B.enemies.forEach(function (q) { if (q.dying || q.gone || hit.indexOf(q) >= 0) return; var dd = Math.hypot(q.x - cur.x, q.y - cur.y); if (dd < nd) { nd = dd; nx = q; } }); if (!nx) break; FX.emit('bolt', cur.x, cur.y - 18, { x2: nx.x, y2: nx.y - 18 }); hitEnemy(nx, p.dmg * Math.pow(0.8, ci + 1), 'magic', { shred: p.shred, slow: p.slowHit, sol: true }); hit.push(nx); cur = nx; } return; }
      hitEnemy(t, p.dmg, 'physical', { pierce: p.pierce || 0.3, sol: true }); FX.emit('spark', t.x, t.y - 16, { n: 3, color: '#bff2ff' }); return;
    }
    if (p.k === 'orb') { FX.emit('explosion', p.x, p.y, { r: p.sr * 0.8, color: '#ffb04a' }); AU.sfx('explosion', { x: p.x, vol: 0.5 }); FX.emit('spark', p.x, p.y, { n: 10, color: '#ffe0a0' }); splash(p.x, p.y, p.sr, p.dmg, 'physical', { burn: p.burn, slow: p.stunHit, sol: true }, true); return; }
    if (p.k === 'missile') { FX.emit('explosion', p.x, p.y, { r: p.r * 0.7, color: '#ffb060' }); AU.sfx('explosion', { x: p.x, vol: 0.6 }); splash(p.x, p.y, p.r, p.dmg, 'physical', { bossMul: p.boss ? 1.5 : 0, slow: st && st.slow }, true); return; }
    if (p.k === 'axe') { if (t) { hitEnemy(t, p.dmg, 'physical', {}); AU.sfx('arrow', { x: t.x }); FX.emit('spark', t.x, t.y - 16, { n: 3 }); } }
    else if (p.k === 'arrow' || p.k === 'bullet' || p.k === 'bolt') {
      if (t) { hitEnemy(t, p.dmg, 'physical', { crit: p.crit, poison: st.poison, pierce: st.pierce, mark: p.mark, slow: st.slow }); AU.sfx('arrow', { x: t.x }); FX.emit('spark', t.x, t.y - 16, { n: 3 }); if (p.tornado) tornado(t.x, t.y, p.tornado); }
    } else if (p.k === 'magic') {
      FX.emit('magic', p.x, p.y, { n: 8, color: p.color });
      if (st.splash) { FX.emit('explosion', p.x, p.y, { r: st.splash * 0.8, color: p.color }); AU.sfx('explosion', { x: p.x, vol: 0.6 }); splash(p.x, p.y, st.splash, p.dmg, 'magic', null, true); }
      else if (t) hitEnemy(t, p.dmg, 'magic', { curse: st.curse, slow: st.slow });
      if (t) arcShock(t.x, t.y, p.dmg); else if (st.splash) arcShock(p.x, p.y, p.dmg);
    }
  }

  /* ---- waves ---- */
  /* Regional elites & specialists are swapped into the mid / late waves at runtime, so levels.js stays untouched. */
  var REGION_ELITES = { 1: ['goblin_sapper'], 2: ['goblin_sapper', 'thornweaver'], 3: ['frost_yeti', 'glacial_wyvern'], 4: ['cinder_golem', 'dreadknight'], 5: ['dreadknight', 'blink_stalker', 'void_acolyte'] };
  var ELITE_RARITY = { goblin_sapper: 1, thornweaver: 1.2, glacial_wyvern: 1.4, blink_stalker: 1.2, frost_yeti: 2, cinder_golem: 2, dreadknight: 2, void_acolyte: 2 };
  function injectSpecialists(queue, t0, wi) {
    var lv = B.lv, pool = REGION_ELITES[lv.world]; if (!pool || lv.id <= 2 || B.sandbox) return;
    var total = lv.waves.length, p = total > 1 ? wi / (total - 1) : 1; if (p < 0.4) return;
    var picks = 0, k = 0, cap = 1 + Math.floor(p * 3), cyc = wi;
    queue.forEach(function (q) {
      if (q.at < t0 || q.inj || q.type.indexOf('boss') >= 0 || CFG.BOSSES[q.type]) return; var d = CFG.ENEMIES[q.type]; if (!d) return; k++;
      var el = pool[(cyc + k) % pool.length], ed = CFG.ENEMIES[el], rar = ELITE_RARITY[el] || 1, period = Math.max(3, Math.round((7 - 4 * p) * rar));
      if (picks >= cap || k % period !== 0) return;
      if (!!ed.flying !== !!d.flying && !(ed.flying && (q.type === 'wolf' || q.type === 'frostwolf' || q.type === 'bandit'))) return;   // flyers replace flyers (or the odd fast runner); ground elites replace ground units
      if (!ed.flying && d.hp > 420) return; q.type = el; q.inj = true; picks++;
    });
  }
  function startWave(early) {
    var w = B.lv.waves[B.waveIdx]; if (!w) return;
    B.waveIdx++; B.wavesStarted++; var t0 = B.time; alertDropWave();
    w.groups.forEach(function (g) { for (var i = 0; i < g.count; i++) B.queue.push({ at: t0 + g.delay + i * g.interval, type: g.type, path: g.path }); });
    injectSpecialists(B.queue, t0, B.waveIdx - 1);
    if (w.boss) B.queue.push({ at: t0 + w.boss.delay, type: w.boss.type, path: 0 });
    B.queue.sort(function (a, b) { return a.at - b.at; });
    B.waveTimer = B.waveIdx < B.lv.waves.length ? Math.min(38, 27 + B.waveIdx * 0.6) : 0;
    AU.sfx('horn'); setBanner('Wave ' + B.waveIdx + ' / ' + B.lv.waves.length + (w.boss ? '<br><small>⚠ A boss approaches!</small>' : w.flyers ? '<br><small>Flying enemies incoming!</small>' : ''), 2.4);
    FX.shake = Math.max(FX.shake, 3); hudUpdate(); waveWarn();
  }
  function callWave() {
    if (!B || B.over || B.waveIdx >= B.lv.waves.length) return;
    var bonus = B.waveTimer > 0 && B.wavesStarted > 0 ? Math.min(CFG.EARLY_CALL.cap, Math.round(B.waveTimer * CFG.EARLY_CALL.goldPerSecond)) : 0;
    if (bonus > 0) { B.gold += bonus; FX.text(1150, 640, '+' + bonus + ' gold', { color: '#ffd23f', size: 20 }); AU.sfx('coin'); }
    ST.addStat('wavesCalled', 1); startWave(true);
  }

  /* ---- spells ---- */
  function spellCd(name) { return CFG.SPELLS[name].cooldown * (1 + (B.mods.spellCd || 0)); }
  function castRain(x, y) {
    var S = CFG.SPELLS.rain, ms = [], i; B.cd.rain = spellCd('rain');
    for (i = 0; i < S.meteors + (B.mods.rainExtra || 0); i++) { var a = Math.random() * TAU, r = Math.sqrt(Math.random()) * S.radius; ms.push({ dx: Math.cos(a) * r, dy: Math.sin(a) * r * RY, delay: i * 0.22 + Math.random() * 0.1, hit: false }); }
    B.meteors.push({ x: x, y: y, r: S.radius, e: 0, t: 0, dur: 2.9, meteors: ms }); ST.addStat('spells', 1); AU.sfx('fire'); checkAchievements();
  }
  function castReinforce(x, y) {
    var S = CFG.SPELLS.reinforce, n = S.count + (B.mods.reinfCount || 0), base = {}, k; for (k in S.soldier) base[k] = S.soldier[k]; base.hp *= 1 + (B.mods.soldierHp || 0); if (B.mods.reinfShield) base.armor = Math.min(0.8, (base.armor || 0) + 0.25); base.dmg = [base.dmg[0] * (1 + (B.mods.soldierDmg || 0)), base.dmg[1] * (1 + (B.mods.soldierDmg || 0))];
    B.cd.reinforce = spellCd('reinforce');
    for (var i = 0; i < n; i++) { var a = i / n * TAU, sx = x + Math.cos(a) * 20, sy = y + Math.sin(a) * 12; var s = makeSoldier(base, sx, sy, null, { life: S.life, leash: 120 }); s.hx = sx; s.hy = sy; FX.emit('magic', sx, sy - 16, { n: 8, color: '#9ad0ff' }); }
    AU.sfx('reinforce'); ST.addStat('spells', 1); checkAchievements();
  }
  function updateMeteors(dt) {
    B.meteors.forEach(function (sp) {
      sp.e += dt; sp.t = sp.e / sp.dur; var S = CFG.SPELLS.rain;
      sp.meteors.forEach(function (m) {
        if (!m.hit && sp.e >= m.delay + 0.55) { m.hit = true; var x = sp.x + m.dx, y = sp.y + m.dy; FX.emit('explosion', x, y, { r: S.blast * 0.9 }); AU.sfx('explosion', { x: x, vol: 0.7 }); splash(x, y, S.blast, S.dmg * (1 + (B.mods.rainDmg || 0)), 'magic', { burn: S.burn }, true); }
      });
      if (sp.e > sp.dur + 0.2) sp.done = true;
    }); B.meteors = B.meteors.filter(function (s) { return !s.done; });
  }

  /* ---- main simulation step ---- */
  function compact(arr, flag) { var j = 0, i, n = arr.length; for (i = 0; i < n; i++) { var o = arr[i]; if (!o[flag]) arr[j++] = o; } arr.length = j; }   // in place: no per-frame array allocation
  function sim(dt) {
    var i; B.time += dt; if (B.bannerT > 0) B.bannerT -= dt; if (B.flash > 0) B.flash -= dt;
    if (ADM.infGold && B.gold < 999999) B.gold = 999999;                    // admin: infinite gold
    if (B.waveIdx < B.lv.waves.length) { B.waveTimer -= dt; if (B.waveTimer <= 0) startWave(false); }
    while (B.queue.length && B.queue[0].at <= B.time) { var q = B.queue.shift(); spawnEnemy(q.type, q.path); }
    for (i = 0; i < B.enemies.length; i++) { updateEnemy(B.enemies[i], dt); if (B.over) return; }
    heroUpdate(dt);
    for (i = 0; i < B.soldiers.length; i++) updateSoldier(B.soldiers[i], dt);
    for (i = 0; i < B.towers.length; i++) updateTower(B.towers[i], dt);
    updateExtras(dt);
    for (i = 0; i < B.proj.length; i++) updateProj(B.proj[i], dt);
    updateMeteors(dt); updateHeroFx(dt);
    compact(B.enemies, 'gone'); compact(B.soldiers, 'gone'); compact(B.proj, 'dead');
    ['rain', 'reinforce', 'hero'].forEach(function (k) { if (B.cd[k] > 0) B.cd[k] = Math.max(0, B.cd[k] - dt); });
    B.intT -= dt; if (B.intT <= 0) { B.intT = 0.6; AU.setIntensity(Math.min(1, B.enemies.length / 22)); ST.setStatMax('richest', B.gold); checkAchievements(); }
    if (!B.over && B.waveIdx >= B.lv.waves.length && !B.queue.length && !B.enemies.length) endBattle(true);
  }

  /* ==========================================================================
     BUILD / UPGRADE / SELL
     ========================================================================== */
  function buildTower(slot, type) {
    var cost = priceFor(type, 1); if (B.gold < cost) return deny('Not enough gold');
    B.gold -= cost; var tw = createTower(slot, type); tw.invested = cost; ST.addStat('towers', 1);
    AU.sfx('build', { x: tw.x }); FX.emit('build', tw.x, tw.y, { n: 12 }); FX.emit('dust', tw.x, tw.y, { n: 8 }); hudUpdate(); checkAchievements(); closeRing();
  }
  function upgradeTower(tw, spec) {
    var tier = spec ? 4 : tw.tier + 1, cost = priceFor(tw.type, tier, spec); if (B.gold < cost) return deny('Not enough gold');
    B.gold -= cost; tw.invested += cost; tw.tier = tier; tw.spec = spec || null; tw.stat = computeStat(tw); tw.build = 0.35; tw.buildDur = 0.9; tw.target = null;
    if (tw.type === 'barracks') { tw.crew.forEach(function (c) { if (c.s) { c.s.dead = true; c.s.gone = true; if (c.s.target && c.s.target.blocker === c.s) c.s.target.blocker = null; } c.s = null; c.t = 0.5; }); tw.rally = tw.rally || nearestRally(tw); }
    AU.sfx('upgrade', { x: tw.x }); FX.emit('build', tw.x, tw.y - 20, { n: 14 }); FX.emit('magic', tw.x, tw.y - 50, { n: 10, color: '#ffd23f' });
    if (tier === 4) {
      ST.addStat('tier4', 1); var sk = { mage: 'stormBuilt', artillery: 'quakeBuilt', archer: 'crossbowBuilt', barracks: 'barbarianBuilt' }[tw.type]; if (spec === 'c' && sk) ST.addStat(sk, 1);
      if (!B.builtT4) { B.builtT4 = true; grantAch('grand_architect'); } checkAchievements();
    }
    hudUpdate(); closeRing();
  }
  function sellTower(tw) {
    var back = sellValue(tw); unlinkTower(tw); B.gold += back; FX.gold(tw.x, tw.y - 40, back); AU.sfx('sell', { x: tw.x }); FX.emit('dust', tw.x, tw.y, { n: 10 });
    tw.crew.forEach(function (c) { if (c.s) { c.s.dead = true; c.s.gone = true; if (c.s.target && c.s.target.blocker === c.s) c.s.target.blocker = null; } });
    archiveTower(tw, false); B.towers.splice(B.towers.indexOf(tw), 1); tw.slot.tower = null; hudUpdate(); closeRing();
  }
  function deny(msg) { AU.sfx('error'); toast(msg, 1600); return false; }

  /* ==========================================================================
     RING MENU — tap once to preview (stats + range), tap again to confirm
     ========================================================================== */
  var ringEl = $('ring-menu'), tipEl = $('tooltip');
  function closeRing() {
    if (B && B.ring) { if (B.ring.tw) B.ring.tw.sel = false; B.ring = null; }
    ringEl.classList.add('hidden'); ringEl.innerHTML = ''; tipEl.classList.add('hidden');
  }
  function statLines(st, type) {
    var s = [];
    if (type === 'barracks') { var sd = st.soldier; s.push('Soldiers: ' + st.count + ' × ' + Math.round(sd.hp) + ' HP'); s.push('Damage: ' + Math.round(sd.dmg[0]) + '–' + Math.round(sd.dmg[1])); s.push('Respawn: ' + Math.round(st.respawn) + 's'); }
    else { s.push('Damage: ' + Math.round(st.dmg[0]) + '–' + Math.round(st.dmg[1]) + (st.splash ? ' (area)' : '')); s.push('Fire rate: ' + (1 / st.cd).toFixed(1) + '/s'); s.push('Range: ' + Math.round(st.range)); }
    if (st.poison) s.push('Poison'); if (st.burn) s.push('Burns'); if (st.slow) s.push('Slows'); if (st.curse) s.push('Curses'); if (st.chain) s.push('Chains ×' + st.chain); if (st.shred) s.push('Shreds magic resist'); if (st.aura) s.push('Aura: +' + Math.round(st.aura.range * 100) + '% range nearby'); if (st.quake) s.push('360° quake'); if (st.soldier && st.soldier.whirl) s.push('Whirlwind · throwing axes');
    return s.join('<br>');
  }
  var BUILD_ICON = {
    archer: '<svg class="bi" viewBox="0 0 32 32" aria-hidden="true"><path d="M24 3 Q2 4 3 29" fill="none" stroke="#1e1610" stroke-width="5.6" stroke-linecap="round"/><path d="M24 3 Q2 4 3 29" fill="none" stroke="#b5732a" stroke-width="3.2" stroke-linecap="round"/><path d="M20 4.4 Q6 6 5.4 20" fill="none" stroke="#e0a95a" stroke-width="1" stroke-linecap="round"/><rect x="2" y="14" width="4.6" height="6.6" rx="1.4" transform="rotate(-8 4 17)" fill="#f2c230" stroke="#1e1610" stroke-width="1.3"/><line x1="24" y1="3" x2="3" y2="29" stroke="#1e1610" stroke-width="2.4" stroke-linecap="round"/><line x1="24" y1="3" x2="3" y2="29" stroke="#f6efd8" stroke-width="1" stroke-linecap="round"/><line x1="9.5" y1="22.5" x2="25.5" y2="6.5" stroke="#1e1610" stroke-width="4.4" stroke-linecap="round"/><line x1="9.5" y1="22.5" x2="25.5" y2="6.5" stroke="#8a5a2a" stroke-width="2" stroke-linecap="round"/><path d="M31 1 L22.4 4 L28 9.6 Z" fill="#dfe6ee" stroke="#1e1610" stroke-width="1.6" stroke-linejoin="round"/><path d="M5.4 27.4 L10.6 22.2 L8.4 21.4 L4.8 21.6 Z M8 29.6 L13 24.6 L10.6 23.8 L7.2 24 Z" fill="#e8dcc0" stroke="#1e1610" stroke-width="1.2" stroke-linejoin="round"/></svg>',
    barracks: '<svg class="bi" viewBox="0 0 32 32" aria-hidden="true"><line x1="4" y1="4" x2="28" y2="28" stroke="#1e1610" stroke-width="5" stroke-linecap="round"/><line x1="4" y1="4" x2="28" y2="28" stroke="#e4ebf3" stroke-width="2.6" stroke-linecap="round"/><line x1="28" y1="4" x2="4" y2="28" stroke="#1e1610" stroke-width="5" stroke-linecap="round"/><line x1="28" y1="4" x2="4" y2="28" stroke="#e4ebf3" stroke-width="2.6" stroke-linecap="round"/><path d="M3 23.5 L9.5 30 M22.5 30 L29 23.5" stroke="#1e1610" stroke-width="5" stroke-linecap="round"/><path d="M3 23.5 L9.5 30 M22.5 30 L29 23.5" stroke="#f2c230" stroke-width="2.6" stroke-linecap="round"/><path d="M8 8 H24 V18 Q24 25 16 30 Q8 25 8 18 Z" fill="#2a62d0" stroke="#1e1610" stroke-width="2" stroke-linejoin="round"/><path d="M10.5 10.5 H21.5 V18 Q21.5 23 16 26.6 Q10.5 23 10.5 18 Z" fill="none" stroke="#f2c230" stroke-width="1.5" stroke-linejoin="round"/><path d="M16 11 V25 M10.8 16 H21.2" stroke="#f2c230" stroke-width="2"/></svg>',
    mage: '<svg class="bi" viewBox="0 0 32 32" aria-hidden="true"><line x1="16" y1="15" x2="16" y2="30" stroke="#1e1610" stroke-width="5" stroke-linecap="round"/><line x1="16" y1="15" x2="16" y2="30" stroke="#8a5a2a" stroke-width="2.6" stroke-linecap="round"/><rect x="13.2" y="19" width="5.6" height="2.8" rx="1" fill="#f2c230" stroke="#1e1610" stroke-width="1.3"/><rect x="13.6" y="25" width="4.8" height="2.4" rx="1" fill="#f2c230" stroke="#1e1610" stroke-width="1.3"/><path d="M10.5 10.5 Q11 17 16 18 Q21 17 21.5 10.5" fill="none" stroke="#1e1610" stroke-width="4" stroke-linecap="round"/><path d="M10.5 10.5 Q11 17 16 18 Q21 17 21.5 10.5" fill="none" stroke="#f2c230" stroke-width="2" stroke-linecap="round"/><path d="M16 0.5 V4 M16 14 V17 M5.5 9.5 H8.5 M23.5 9.5 H26.5 M8.4 2.4 L10.4 4.6 M23.6 2.4 L21.6 4.6" stroke="#1e1610" stroke-width="3" stroke-linecap="round"/><path d="M16 0.5 V4 M16 14 V17 M5.5 9.5 H8.5 M23.5 9.5 H26.5 M8.4 2.4 L10.4 4.6 M23.6 2.4 L21.6 4.6" stroke="#fff2a8" stroke-width="1.3" stroke-linecap="round"/><path d="M16 2.6 L21.4 9.6 L16 16.2 L10.6 9.6 Z" fill="#8a5cff" stroke="#1e1610" stroke-width="1.8" stroke-linejoin="round"/><path d="M16 2.6 L21.4 9.6 L16 9.6 Z" fill="#46e6ff"/><path d="M16 9.6 L10.6 9.6 L16 16.2 Z" fill="#5a2fd0"/><path d="M13.2 7 L14.6 5.6" stroke="#fff" stroke-width="1.1" stroke-linecap="round"/></svg>',
    artillery: '<svg class="bi" viewBox="0 0 32 32" aria-hidden="true"><g transform="rotate(-28 15 15)"><rect x="6.5" y="10.5" width="21" height="9" rx="3.5" fill="#c98a30" stroke="#1e1610" stroke-width="1.9"/><rect x="10.5" y="10.5" width="3.2" height="9" fill="#3a3f4a" stroke="#1e1610" stroke-width="1.2"/><rect x="19" y="10.5" width="3.2" height="9" fill="#3a3f4a" stroke="#1e1610" stroke-width="1.2"/><rect x="26" y="9" width="4.4" height="12" rx="1.6" fill="#4a505c" stroke="#1e1610" stroke-width="1.7"/><ellipse cx="30.4" cy="15" rx="1.2" ry="3.4" fill="#14110d"/><circle cx="5.8" cy="15" r="3.2" fill="#c98a30" stroke="#1e1610" stroke-width="1.7"/><path d="M9 12.4 H20" stroke="#ffd98a" stroke-width="1.1" stroke-linecap="round"/></g><path d="M5 4.2 Q3.6 7 6 9.4" fill="none" stroke="#1e1610" stroke-width="2.4" stroke-linecap="round"/><path d="M5 4.2 Q3.6 7 6 9.4" fill="none" stroke="#caa56a" stroke-width="1" stroke-linecap="round"/><circle cx="5" cy="3.6" r="2.3" fill="#ff8a1f" stroke="#1e1610" stroke-width="1"/><circle cx="5" cy="3.6" r="1" fill="#fff2a0"/><path d="M6 26 L19 20 L22 30 L6 30 Z" fill="#8a5a2a" stroke="#1e1610" stroke-width="1.8" stroke-linejoin="round"/><circle cx="14.5" cy="25" r="6" fill="#a5702f" stroke="#1e1610" stroke-width="2"/><circle cx="14.5" cy="25" r="2.2" fill="#3a3f4a" stroke="#1e1610" stroke-width="1.2"/><path d="M14.5 19.5 V30.5 M9 25 H20 M10.6 21.1 L18.4 28.9 M18.4 21.1 L10.6 28.9" stroke="#1e1610" stroke-width="1.1"/></svg>'
  };   // custom illustrated radial build icons (distinct silhouettes)
  function ringItems(r) {
    var items = [], tw = r.tw, T = CFG.TOWERS, ty;
    if (!tw) {
      CFG.TOWER_ORDER.forEach(function (ty) {
        var st = computeStat({ type: ty, tier: 1, spec: null }), c = priceFor(ty, 1);
        items.push({ id: 'b:' + ty, icon: BUILD_ICON[ty] || T[ty].icon, sub: c, cost: c, title: T[ty].name, body: T[ty].desc + '<br>' + statLines(st, ty), range: ty === 'barracks' ? st.rally : st.range, act: function () { buildTower(r.slot, ty); } });
      });
      return items;
    }
    ty = tw.type;
    if (tw.tier < 3) { var nt = tw.tier + 1, ns = computeStat({ type: ty, tier: nt, spec: null }), c = priceFor(ty, nt); items.push({ id: 'up', icon: '⬆', sub: c, cost: c, title: T[ty].tiers[nt - 1].name, body: statLines(ns, ty), range: ty === 'barracks' ? ns.rally : ns.range, act: function () { upgradeTower(tw); } }); }
    else if (tw.tier === 3) {
      Object.keys(T[ty].specs).forEach(function (sp) { var ns = computeStat({ type: ty, tier: 4, spec: sp }), c = priceFor(ty, 4, sp), def = T[ty].specs[sp]; items.push({ id: 'sp' + sp, icon: def.icon || ('Ⅳ' + sp), sub: c, cost: c, title: def.name, body: (def.desc || '') + '<br>' + statLines(ns, ty), range: ty === 'barracks' ? ns.rally : ns.range, act: function () { upgradeTower(tw, sp); } }); });
    }
    if (tw.altarOf) { /* linked altar: sell only */ }
    else {
      fuseOptions(tw).forEach(function (fo) { var h = fo.h; items.push({ id: 'fu:' + h.id, cls: 'fuse', tag: 'FUSE HYBRID', hl: fo.other, icon: h.icon, sub: h.cost, cost: h.cost, title: 'FUSE HYBRID → ' + h.name, body: h.desc + '<br><small>Core: ' + esc(CFG.TOWERS[h.core[0]].specs[h.core[1]].name) + ' · the neighbouring tower becomes a linked altar and stops attacking. Cannot become a Paragon later.</small>', range: 0, act: function () { doFuse(tw, fo.other, h); } }); });
      if (tw.tier === 4 && !tw.hybrid && paragonTrio(tw)) { var PG = CFG.PARAGONS[ty]; items.push({ id: 'para', cls: 'ascend', tag: 'ASCEND PARAGON', icon: '👑', sub: PG.cost, cost: PG.cost, title: 'ASCEND PARAGON → ' + PG.name, body: '<b>Paragon Degree ' + paraPreviewDegree(tw) + ' / 100</b><br>' + PG.desc + '<br><small>Absorbs the other two Tier IV towers (their plots are freed). Degree 1–100 from their kills and gold. Limit: ' + paragonLimit() + ' active Paragon' + (paragonLimit() > 1 ? 's' : '') + '.</small>', range: 0, act: function () { ascend(tw); } }); }
      if (tw.tier === 5 && ty === 'archer') items.push({ id: 'sky', icon: '🌠', sub: tw.skyT > 0 ? Math.ceil(tw.skyT) + 's' : 'READY', cost: 0, title: 'Skyfall Barrage', body: 'Rains a storm of arrows on the toughest enemy on the map. Cooldown ' + CFG.PARAGONS.archer.skyfall.cd + 's.', range: 0, act: function () { if (tw.skyT > 0) { deny('Skyfall recharging'); return; } castSkyfall(tw); closeRing(); } });
      if (tw.tier === 5) MODE_INFO[ty].forEach(function (mi, mIdx) { items.push({ id: 'md' + mIdx, cls: 'mode' + ((tw.mode || 0) === mIdx ? ' active' : ''), tag: mi.tag, icon: mi.icon, sub: '', cost: 0, title: (((tw.mode || 0) === mIdx) ? '✔ ' : '') + mi.name, body: mi.body + ((tw.mode || 0) === mIdx ? '<br><small>Currently active.</small>' : ''), range: 0, act: function () { tw.mode = mIdx; tw.stat = computeStat(tw); B.ring.armed = 'md' + mIdx; FX.emit('magic', tw.x, tw.y - 70, { n: 8, color: '#ffe58a' }); AU.sfx('select', { x: tw.x }); layoutRing(); } }); });
    }
    if (ty === 'barracks' && !tw.altarOf) items.push({ id: 'rally', icon: '⚑', sub: '', cost: 0, title: 'Rally Point', body: 'Choose where your soldiers stand guard. Tap the road within range.', range: tw.stat.rally, act: function () { B.mode = 'rally'; B.modeTower = tw; closeRing(); toast('Tap the road to place the rally point', 2200); } });
    var back = sellValue(tw);
    items.push({ id: 'sell', icon: '💰', sub: '+' + back, cost: 0, title: 'Sell Tower', body: 'Refund ' + back + ' gold (70%).', range: 0, act: function () { sellTower(tw); } });
    return items;
  }
  function openRing(slot) {
    closeRing(); B.mode = null; B.modeTower = null; var tw = slot.tower; if (tw) tw.sel = true;
    B.ring = { slot: slot, tw: tw, armed: null, items: null, cx: slot.x, cy: slot.y - 30 }; layoutRing(); AU.sfx('select', { x: slot.x });
  }
  function layoutRing() {
    var r = B.ring; if (!r) return; r.items = ringItems(r); var s = stage.scale, em = stage.cssW / 80, R = em * 4.7, n = r.items.length, cx = r.cx * s, cy = r.cy * s, m = em * 2.3, i;
    ringEl.style.left = cx + 'px'; ringEl.style.top = cy + 'px'; ringEl.classList.remove('hidden'); var reLay = ringEl.children.length > 0; ringEl.innerHTML = '';
    /* Tier-IV choice: the specialisations fan out across the top arc (top-left, top, top-right); sell / rally sit underneath */
    var spI = r.items.filter(function (q) { return q.id.indexOf('sp') === 0; }), oth = r.items.filter(function (q) { return q.id.indexOf('sp') !== 0; });
    function angFor(it, i) { if (spI.length < 2) return n <= 2 ? -90 + (i - (n - 1) / 2) * 80 : -90 + i * 360 / n; var si = spI.indexOf(it); if (si >= 0) return -90 + (si - (spI.length - 1) / 2) * 54; var oi = oth.indexOf(it); return oth.length === 1 ? 90 : 90 + (oi - (oth.length - 1) / 2) * 110; }
    r.items.forEach(function (it, i) {
      var a = angFor(it, i) * Math.PI / 180, px = cx + Math.cos(a) * R, py = cy + Math.sin(a) * R;
      px = clamp(px, m, stage.cssW - m); py = clamp(py, m, stage.cssH - m);
      var b = document.createElement('button'); b.type = 'button'; b.className = 'ring-item' + (it.cls ? ' ' + it.cls : '') + (it.cost > B.gold ? ' disabled' : '') + (r.armed === it.id ? ' armed' : ''); b.style.left = (px - cx) + 'px'; b.style.top = (py - cy) + 'px'; if (reLay) b.style.animation = 'none';
      b.innerHTML = '<span>' + it.icon + (it.sub !== '' ? '<small>' + (it.cost ? '◉ ' : '') + it.sub + '</small>' : '') + '</span>' + (it.tag ? '<i class="rtag">' + it.tag + '</i>' : ''); b.setAttribute('aria-label', it.title);
      b.addEventListener('click', function (e) { e.stopPropagation(); ringClick(it); });
      b.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
      ringEl.appendChild(b);
    });
    if (r.tw) { var pill = document.createElement('div'); pill.className = 'tw-statpill'; pill.style.top = (-(R + em * 3.1)) + 'px'; pill.innerHTML = pill._h = statPillText(r.tw); pill._h = pill.innerHTML; ringEl.appendChild(pill); }
    var it = r.items.filter(function (q) { return q.id === r.armed; })[0]; if (it) showTip(it, cx, cy, R, em); else tipEl.classList.add('hidden');
  }
  function ringClick(it) {
    var r = B.ring; if (!r) return;
    if (r.armed === it.id) { if (it.cost > B.gold) { deny('Not enough gold'); return; } it.act(); return; }
    r.armed = it.id; refreshRingArmed();
  }
  /* selecting an item only flips classes and the tooltip: the ring's buttons are never torn down and rebuilt (that restarted their pop animation = flicker) */
  function refreshRingArmed() {
    var r = B.ring; if (!r || !r.items) return; var i, kids = ringEl.children;
    for (i = 0; i < kids.length && i < r.items.length; i++) kids[i].classList.toggle('armed', r.items[i].id === r.armed);
    var it = r.items.filter(function (q) { return q.id === r.armed; })[0];
    if (it) showTip(it, r.cx * stage.scale, r.cy * stage.scale, stage.cssW / 80 * 4.7, stage.cssW / 80); else tipEl.classList.add('hidden');
  }
  ['pointerdown', 'pointerup', 'mousedown', 'touchstart'].forEach(function (ev) { on(ringEl, ev, function (e) { e.stopPropagation(); }); on(tipEl, ev, function (e) { e.stopPropagation(); }); });
  function showTip(it, cx, cy, R, em) {
    tipEl.innerHTML = '<b>' + esc(it.title) + (it.cost ? ' — ◉ ' + it.cost : '') + '</b>' + it.body + '<br><i>Tap again to confirm</i>'; tipEl.classList.remove('hidden');
    var w = tipEl.offsetWidth, h = tipEl.offsetHeight, x = cx + R + em * 2.4, y = cy - h / 2; if (x + w > stage.cssW - 6) x = cx - R - em * 2.4 - w; x = clamp(x, 6, stage.cssW - w - 6); y = clamp(y, 6, stage.cssH - h - 6); tipEl.style.left = x + 'px'; tipEl.style.top = y + 'px';
  }

  /* ==========================================================================
     POINTER INPUT
     ========================================================================== */
  var cv = stage.canvas;
  function ptrPos(e) { var p = stage.toWorld(e.clientX, e.clientY); B.ptr.x = p.x; B.ptr.y = p.y; B.ptr.in = true; return p; }
  /* ----- cosmetic Easter egg (one per region): zero gameplay effect, only a fun animation, a sound and progress for two achievements ----- */
  var EGG_KIND = { grassland: 'sheep', autumn: 'gnome', tundra: 'yeti', volcano: 'drake', citadel: 'gargoyle' };
  var EGG_NAME = { grassland: ['🐑', 'a happy grazing sheep'], autumn: ['🐿', 'an acorn-juggling squirrel'], tundra: ['⛄', 'a friendly snowman'], volcano: ['🦎', 'a sneezy baby lava dragon'], citadel: ['🐸', 'a clumsy dark apprentice'] };
  var EGG_SFX = { grassland: 'bark', autumn: 'select', tundra: 'whoosh', volcano: 'whoosh', citadel: 'rattle' };
  /* Easter eggs live on exactly ONE designated level per region (the 2nd level of each 5-level realm). */
  var EGG_LEVEL = { 2: 'grassland', 7: 'autumn', 12: 'tundra', 17: 'volcano', 22: 'citadel' };
  var EGG_DUR = { sheep: 1.15, gnome: 1.7, yeti: 2.3, drake: 2.7, gargoyle: 5.0 };                 // reaction length: clicks are ignored until it has fully finished
  /* Placement: every candidate must clear roads/bridges/rivers/chasms (>=110), build plots (>=80), scenery props (>=65), water and the HUD margins. */
  function eggClear(x, y, roads, slots, waters, decor, rivers, K) {
    var i, d, m = 1e9;
    if (x < 128 || x > 1152 || y < 150 || y > 590) return -1;
    if ((x > 960 && y < 270) || (x < 230 && y > 540) || (x > 1020 && y > 560)) return -1;               // spell buttons, wave button, alert badges
    for (i = 0; i < roads.length; i += 2) { d = Math.hypot(roads[i] - x, roads[i + 1] - y); if (d < 110 * K) return -1; if (d < m) m = d; }
    for (i = 0; i < slots.length; i++) { d = Math.hypot(slots[i].x - x, slots[i].y - y); if (d < 80 * K) return -1; if (d < m) m = d; }
    for (i = 0; i < waters.length; i++) { var w = waters[i], e = Math.pow((x - w.x) / (w.rx + 62), 2) + Math.pow((y - w.y) / (w.ry + 46), 2); if (e < 1) return -1; }
    for (i = 0; i < (rivers || []).length; i++) { var rv = rivers[i], rm = 1e9, ri; for (ri = 0; ri < rv.s.length; ri++) { var rd = Math.hypot(rv.s[ri].x - x, rv.s[ri].y - y); if (rd < rm) rm = rd; } if (rm < rv.w / 2 + 110 * K) return -1; if (rm < m) m = rm; }
    for (i = 0; i < decor.length; i++) { var q = decor[i]; d = Math.hypot(q.x - x, q.y - y); if (d < 65 * K + 8 * (q.s || 1)) return -1; if (d < m) m = d; }
    return m;
  }
  function placeEgg(lv, paths, slots) {
    var kind = EGG_KIND[lv.biome]; if (!kind || EGG_LEVEL[lv.id] !== lv.biome) return null;
    var best = [], x, y, i, roads = [], bg = B && B.bg || {}, waters = bg.waters || lv.water || [], decor = bg.decor || lv.decor || [], rivers = bg.rivers || [], K, step;
    paths.forEach(function (p) { for (i = 0; i < p.xs.length; i += 2) roads.push(p.xs[i], p.ys[i]); });
    (lv.gate ? [].concat(lv.gate) : []).forEach(function (g) { if (g && g.x != null) roads.push(g.x, g.y); });
    (lv.bridges || []).forEach(function (b) { if (b && b.x != null) roads.push(b.x, b.y); });
    for (var ki = 0, Ks = [1, 0.85, 0.7, 0.55]; ki < Ks.length && !best.length; ki++) {
      K = Ks[ki];
      for (x = 128; x <= 1152; x += 24) for (y = 150; y <= 590; y += 24) { var sc = eggClear(x, y, roads, slots, waters, decor, rivers, K); if (sc >= 0) best.push({ x: x, y: y, sc: Math.min(sc, 260) }); }
    }
    if (!best.length) return null; best.sort(function (a, b) { return b.sc - a.sc; });
    var R_ = (lv.seed || lv.id || 1) * 7919 % 1000, pick = best[Math.floor(Math.min(best.length - 1, ((R_ % 7) / 7) * Math.min(6, best.length)))];
    return { kind: kind, biome: lv.biome, x: pick.x, y: pick.y, clicks: 0, act: -9, big: 0, pop: 0 };
  }
  function eggTick() { return B && B.egg; }
  function eggHit(p) { var g = eggTick(); if (!g) return false; return Math.hypot(p.x - g.x, (p.y - (g.y - 22)) * 0.9) < 36; }
  function eggClick() {
    var g = B.egg; if (B.time - g.act < (EGG_DUR[g.kind] || 2)) return;                                   // anti-spam: ignore taps while the reaction is still playing
    g.clicks++; g.act = B.time; AU.sfx(EGG_SFX[g.biome] || 'select', { x: g.x });
    if (ST.findEgg(g.biome)) { var nm = EGG_NAME[g.biome]; toast('<span class="ach-toast r-bronze"><span class="at-medal">' + nm[0] + '</span><span class="at-txt"><small>Secret found!</small><b>You met ' + nm[1] + '</b><em>' + ST.eggCount() + ' / 5 hidden friends discovered</em></span></span>', 4200); checkAchievements(); }
  }
  function hitSlot(p) {
    var best = null, bd = 1e9; B.slots.forEach(function (s) { var dx = p.x - s.x, dy = p.y - (s.y - 26), d = Math.hypot(dx / 1.1, dy); if (d < 46 && d < bd) { bd = d; best = s; } }); return best;
  }
  cv.addEventListener('pointerdown', function (e) {
    if (G.mode !== 'battle' || !B || B.over || B.paused) return; e.preventDefault(); var p = ptrPos(e); try { cv.setPointerCapture(e.pointerId); } catch (x) {}
    B.down = true;
  });
  cv.addEventListener('pointermove', function (e) { if (G.mode !== 'battle' || !B) return; ptrPos(e); });
  cv.addEventListener('pointerleave', function () { if (B) B.ptr.in = false; });
  cv.addEventListener('pointerup', function (e) {
    if (G.mode !== 'battle' || !B || B.over || B.paused || !B.down) return; B.down = false; e.preventDefault(); var p = ptrPos(e);
    if (B.mode === 'hero') { if (B.cd.hero > 0 || !heroAlive()) { B.mode = null; renderSpellButtons(); return; } if (heroCast(p)) { B.mode = null; renderSpellButtons(); } return; }
    if (B.mode === 'rain' || B.mode === 'reinforce') {
      if (B.cd[B.mode] > 0) { B.mode = null; return; }
      if (B.mode === 'rain') { castRain(p.x, p.y); B.mode = null; }
      else { var np = nearestPathPoint(p.x, p.y); if (!np || np.d > 90) { deny('Reinforcements must land on the road'); return; } castReinforce(np.x, np.y); B.mode = null; }
      renderSpellButtons(); return;
    }
    if (B.mode === 'rally') {
      var tw = B.modeTower, np2 = nearestPathPoint(p.x, p.y);
      if (!tw || !np2 || np2.d > 70) { deny('Place the rally point on the road'); return; }
      var dx = np2.x - tw.x, dy = np2.y - (tw.y - 14);
      if (!ell(dx, dy, tw.stat.rally)) { deny('Too far from the barracks'); return; }
      tw.rally = { x: np2.x, y: np2.y }; B.mode = null; B.modeTower = null; AU.sfx('select', { x: np2.x }); FX.emit('dust', np2.x, np2.y, { n: 6 }); toast('Rally point set', 1200); return;
    }
    if (B.hero && heroAlive() && !B.ring) {
      var hs = B.hero.s;
      if (Math.hypot(p.x - hs.x, (p.y - (hs.y - 24)) * 0.85) < 34) { heroSelect(!B.hero.sel); return; }
      if (B.hero.sel) {
        if (hitSlot(p) && B.hero.h.id === 'valerius') B.hero.sel = false;
        else if (B.hero.h.id === 'valerius') { var hn = nearestPathPoint(p.x, p.y); if (hn) heroMove(hn.x, hn.y); return; }            // the melee knight always snaps to the nearest road point
        else { var gp = heroGround(p.x, p.y); if (gp.ok) heroMove(p.x, p.y); else deny(gp.why); return; }
      }
    }
    if (!B.ring && eggHit(p)) { eggClick(); return; }
    var s = hitSlot(p); if (s) { if (B.ring && B.ring.slot === s) closeRing(); else openRing(s); } else closeRing();
  });
  cv.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  /* spells */
  function armSpell(name) {
    if (!B || B.over || B.paused) return; if (B.cd[name] > 0) { deny('Recharging…'); return; }
    closeRing(); B.mode = B.mode === name ? null : name; if (B.mode) toast(name === 'rain' ? 'Tap the battlefield to call down fire' : 'Tap the road to call reinforcements', 1800); renderSpellButtons();
  }
  on($('spell-rain'), 'click', function () { armSpell('rain'); });
  on($('spell-reinforce'), 'click', function () { armSpell('reinforce'); });
  on($('spell-hero'), 'click', function () { heroArm(); });
  on($('hero-medal'), 'click', function () { if (B && B.hero) heroSelect(!B.hero.sel); });
  function renderSpellButtons() { renderSpellButtons0(); heroHud(); }
  function renderSpellButtons0() {
    if (!B) return;
    [['rain', 'spell-rain', 'cd-rain'], ['reinforce', 'spell-reinforce', 'cd-reinforce']].concat(B.hero ? [['hero', 'spell-hero', 'cd-hero']] : []).forEach(function (q) {
      var cd = B.cd[q[0]], b = $(q[1]), cc = cd > 0 ? Math.ceil(cd) : '', ol = B.mode === q[0] ? '.25em solid #ffd23f' : '', k = 'sp' + q[0]; if (hudCache[k] !== cc + '|' + ol) { hudCache[k] = cc + '|' + ol; b.classList.toggle('cooling', cd > 0); $(q[2]).textContent = cc; b.style.outline = ol; }
    });
  }

  /* ==========================================================================
     HUD
     ========================================================================== */
  var hudCache = {};
  function hudUpdate() {
    if (!B) return; var g = Math.floor(B.gold), l = B.lives, w = B.wavesStarted + ' / ' + B.lv.waves.length;
    if (hudCache.g !== g) { hudCache.g = g; $('hud-gold').textContent = fmt(g); if (B.ring && B.ring.items) Array.prototype.forEach.call(ringEl.children, function (el, i) { var it = B.ring.items[i]; if (it) el.classList.toggle('disabled', it.cost > B.gold); }); }
    if (hudCache.l !== l) { hudCache.l = l; $('hud-lives').textContent = l; }
    if (hudCache.w !== w) { hudCache.w = w; $('hud-wave').textContent = w; }
    var canCall = B.waveIdx < B.lv.waves.length && !B.over; $('btn-call-wave').classList.toggle('hidden', !canCall);
    if (canCall) { var bonus = B.wavesStarted > 0 ? Math.min(CFG.EARLY_CALL.cap, Math.round(Math.max(0, B.waveTimer) * CFG.EARLY_CALL.goldPerSecond)) : 0; var txt = 'Call Wave ' + (B.waveIdx + 1) + (bonus > 0 ? ' · +' + bonus + '◉' : ''); if (hudCache.c !== txt) { hudCache.c = txt; $('btn-call-wave').textContent = txt; } }
    renderSpellButtons();
  }
  on($('btn-call-wave'), 'click', function () { callWave(); });
  function speedIcon(n) {
    var el = $('hud-speed'); if (!el) return; if (n === 5) { el.textContent = '5×'; return; }
    var w = n === 1 ? 12 : n === 2 ? 9.5 : 7.4, gap = n === 1 ? 0 : 1.2, tot = n * w + (n - 1) * gap, x0 = (30 - tot) / 2, h = n === 1 ? 14 : 13, y0 = (20 - h) / 2, i, p = '';
    for (i = 0; i < n; i++) { var x = x0 + i * (w + gap); p += '<path d="M' + x.toFixed(2) + ' ' + y0 + 'L' + (x + w).toFixed(2) + ' 10L' + x.toFixed(2) + ' ' + (y0 + h) + 'Z"/>'; }
    el.innerHTML = '<svg class="spd-ico" viewBox="0 0 30 20" aria-hidden="true" focusable="false"><g fill="currentColor" stroke="rgba(20,10,4,.55)" stroke-width=".8" stroke-linejoin="round">' + p + '</g></svg>'; el.setAttribute('aria-label', 'Game speed ' + n + 'x');
  }
  on($('hud-speed'), 'click', function () { if (!B) return; B.speed = B.speed > 3 ? 1 : B.speed % 3 + 1; speedIcon(B.speed); admSyncToggles(); });
  function setPause(p) {
    if (!B || B.over || G.mode !== 'battle') return; B.paused = p; overlay('pause', p); if (p) ALERT.resume = false; if (p) { closeRing(); B.mode = null; renderSpellButtons(); }
  }
  on($('hud-pause'), 'click', function () { setPause(true); });
  on($('pause-resume'), 'click', function () { setPause(false); });
  on($('pause-restart'), 'click', function () { overlay('pause', false); startBattle(B.id, B.diff); });
  on($('pause-settings'), 'click', function () { G.settingsReturn = 'pause'; overlay('pause', false); syncSettingsUI(); $('screen-hud').classList.remove('active'); $('screen-settings').classList.add('active'); G.mode = 'menu'; });
  on($('pause-quit'), 'click', function () { overlay('pause', false); quitToMap(); });
  function quitToMap() { var id = B ? B.id : 1; B = null; G.mode = 'map'; openMap(); show('map'); }
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && G.mode === 'battle' && B && !B.over) { if (B.mode) { B.mode = null; renderSpellButtons(); } else if (B.ring) closeRing(); else setPause(!B.paused); }
    else if (G.mode === 'battle' && B && !B.over && !B.paused) { if (e.key === ' ') { e.preventDefault(); callWave(); } else if (e.key === '1') armSpell('reinforce'); else if (e.key === '2') armSpell('rain'); else if (e.key === '3') heroArm(); else if ((e.key === 'h' || e.key === 'H') && B.hero) heroSelect(!B.hero.sel); }
  });
  document.addEventListener('visibilitychange', function () { if (document.hidden && G.mode === 'battle' && B && !B.over && !B.paused) setPause(true); });

  /* ==========================================================================
     RESULT
     ========================================================================== */
  function endBattle(win) {
    if (B.over) return; B.over = true; B.win = win; B.endT = win ? 1.6 : 1.2; closeRing(); B.mode = null; $('boss-bar').classList.add('hidden');
    var st = win ? (B.livesLost <= B.d.stars[0] ? 3 : B.livesLost <= B.d.stars[1] ? 2 : 1) : 0, score = B.kills * 10 + B.lives * 50 + st * 500;
    B.stars = st; B.score = score; ST.addStat('playTime', Math.round(B.time));
    B.loreOutro = !!win && B.id === KTD.LEVELS.length && !ST.loreSeen('outro') && !ST.isLevelCleared(B.id);
    B.rec = ST.recordResult(B.id, B.diff, st, score); heroEnd(win);
    if (win) {
      if (B.livesLost === 0) ST.addStat('flawless', 1); if (B.diff === 'veteran') { ST.addStat('veteranWins', 1); if (B.livesLost === 0) ST.addStat('ironWins', 1); if (st === 3) ST.addStat('heroicWins', 1); } if (B.lives === 1) ST.addStat('lastStand', 1);
      if (B.livesLost === 0) grantAch('flawless'); if (B.diff === 'veteran') grantAch('veteran'); if (B.id === 25) grantAch('conqueror'); AU.setTheme('victory'); AU.sfx('victory'); }
    else { AU.setTheme('defeat'); AU.sfx('defeat'); }
    checkAchievements();
  }
  /* ==========================================================================
     STORY / LORE COMICS — illustrated prologue (before level 1) and epilogue (after the final level)
     ========================================================================== */
  var LORE = {
    intro: [
      { img: 'i1', kick: 'The Fall of the Astral Seal · The Sovereign Realm of Aethelgard', title: 'Chapter I — The Golden Age of Aethelgard', text: 'For three centuries, the white-stone bastions of Aethelgard stood unbroken—guarded by the Astral Order, the Iron Guilds, and the ancient Starlight Seal forged beneath the Dark Citadel.' },
      { img: 'i2', kick: 'The Fall of the Astral Seal', title: 'Chapter II — The Shattering of the Seal', text: 'Deep within the Ash & Lava Wastes, Malakor’s forbidden ritual tore open the Abyssal Gate. From the fracture rose Ignaroth, the Void Sovereign, awakening an endless tide of shadow beasts, warlocks, and obsidian titans.' },
      { img: 'i3', kick: 'The Fall of the Astral Seal', title: 'Chapter III — The Outposts Overrun', text: 'One by one, the eastern watchtowers fell to ash. Only the Royal Bastion network and a handful of legendary champions still stand between the Sovereign’s horde and the heartland of Aethelgard.' },
      { img: 'i4', kick: 'The Fall of the Astral Seal', title: 'Chapter IV — The Commander’s Stand', text: 'At the crossroads of Greenfield Road, the royal banners are raised once more. Build the defenses, command the realm’s heroes, and hold the line—for if Aethelgard falls, the light of the world dies with it.' }
    ],
    outro: [
      { img: 'o1', kick: 'Dawn Over Aethelgard', title: 'Chapter I — The Shattered Sovereign', text: 'With a final blinding surge of astral fire and steel, Ignaroth’s abyssal crown shattered atop the Dark Citadel, collapsing the Void Rift upon itself in one silent flash that swallowed the last of the shadow legion.' },
      { img: 'o2', kick: 'Dawn Over Aethelgard', title: 'Chapter II — The Light Returns', text: 'Sunlight broke over the Frozen Peaks, the Autumn Woods and the Sunny Grasslands alike, and the banners of Aethelgard rose victorious above every road the darkness had once walked.' },
      { img: 'o3', kick: 'Dawn Over Aethelgard', title: 'Chapter III — Guardians of the Bastion', text: 'The champions and the mighty Paragon towers keep their watch over a restored realm. “Thank you, Commander,” whispered Aethelgard. “You held the line when the world could not.”' },
      { img: 'o4', kick: 'The Sovereign Realm of Aethelgard', title: 'Chapter IV — The Seal Rekindled', text: 'Beneath the rekindled Starlight Seal, a thousand lanterns rose over the white-stone citadel. The Bastion stands, the realm endures—and the name of its Commander will be sung in Aethelgard forever.' }
    ]
  };
  var LS = { open: false, kind: null, i: 0, done: null, raf: 0, key: 'i1', t0: 0, pt0: 0, busy: false, last: 0 };
  function loreLoop(now) {
    if (!LS.open) { LS.raf = 0; return; } LS.raf = requestAnimationFrame(loreLoop);
    if (document.hidden || now - LS.last < 33) return; LS.last = now;
    var cv = $('lore-cv'), c = cv.getContext('2d'), e = Math.max(0, now - LS.pt0) / 1000, pr = Math.min(1, e / 16), odd = LS.i % 2, z = odd ? 1.1 - 0.05 * pr : 1.04 + 0.07 * pr, px = (odd ? 1 : -1) * (pr - 0.5) * 30, py = (0.5 - pr) * 12;
    c.save(); try { c.clearRect(0, 0, cv.width, cv.height); c.translate(cv.width / 2 + px, cv.height / 2 + py); c.scale(z, z); c.translate(-cv.width / 2, -cv.height / 2);   // slow cinematic push / pan
      RD.drawLore(c, LS.key, (now - LS.t0) / 1000); } catch (e) { c.fillStyle = '#2a1c10'; c.fillRect(0, 0, cv.width, cv.height); } c.restore();
  }
  function lorePanel(i, instant) {
    var P = LORE[LS.kind][i], st = $('lore-stage'); LS.i = i; LS.busy = true;
    function apply() {
      LS.key = P.img; LS.pt0 = performance.now(); $('lore-kicker').textContent = P.kick || ''; $('lore-title').textContent = P.title; $('lore-text').textContent = P.text; $('lore-count').textContent = (i + 1) + ' / ' + LORE[LS.kind].length;
      $('lore-next').textContent = i === LORE[LS.kind].length - 1 ? (LS.kind === 'intro' ? 'Begin ›' : 'Finish ›') : 'Next ›';
      st.classList.remove('fade'); LS.busy = false;
    }
    if (instant) apply(); else { st.classList.add('fade'); setTimeout(apply, 260); }
  }
  function loreShow(kind, done) {
    if (LS.open) return; LS.open = true; LS.kind = kind; LS.done = done || null; LS.t0 = performance.now(); ST.markLoreSeen(kind);
    $('screen-lore').classList.add('active'); $('lore-stage').classList.remove('fade'); lorePanel(0, true); AU.sfx('select');
    if (!LS.raf) LS.raf = requestAnimationFrame(loreLoop);
  }
  function loreFinish() {
    if (!LS.open) return; LS.open = false; $('screen-lore').classList.remove('active'); var d = LS.done; LS.done = null;
    if (d) { try { d(); } catch (e) { if (window.console) console.error(e); } }
  }
  on($('lore-next'), 'click', function () { if (LS.busy) return; AU.sfx('click'); if (LS.i >= LORE[LS.kind].length - 1) loreFinish(); else lorePanel(LS.i + 1); });
  on($('lore-skip'), 'click', function () { AU.sfx('click'); loreFinish(); });

  function showResult() {
    if (B.loreOutro && !B.loreDone) { B.loreDone = true; loreShow('outro', showResult); return; }   // finale epilogue first, then the Victory panel
    var win = B.win, rec = B.rec || {}; $('res-title').textContent = win ? 'Victory!' : 'Defeat'; $('res-ribbon').classList.toggle('defeat', !win);
    var stars = $('res-stars').children; for (var i = 0; i < 3; i++) { stars[i].classList.remove('on'); } void $('res-stars').offsetWidth; for (i = 0; i < 3; i++) if (i < B.stars) stars[i].classList.add('on');
    $('res-text').innerHTML = win ? esc(B.lv.name) + ' is safe.<br>Kills: <b>' + B.kills + '</b> · Lives lost: <b>' + B.livesLost + '</b> · Score: <b>' + fmt(B.score) + '</b>' + (rec.newStars > 0 ? '<br>★ +' + rec.newStars + ' new star' + (rec.newStars > 1 ? 's' : '') + ' earned!' : '')
      : 'Aethelgard has fallen at ' + esc(B.lv.name) + '…<br>Kills: <b>' + B.kills + '</b>. Reinforce your towers and try again!';
    $('res-recap').innerHTML = recapHtml(); $('res-recap').scrollTop = 0;
    var pt = $('res-recap').querySelector('.mvp-port'); if (pt && B.mvp && B.mvp.draw) { try { pt.appendChild(tomeIcon(150, 150, B.mvp.draw, 'mvp-cv', 0.1, true, B.mvp.icon)); } catch (er) { pt.textContent = B.mvp.icon; } } else if (pt && B.mvp) pt.textContent = B.mvp.icon;
    $('res-next').classList.toggle('hidden', !(win && B.id < KTD.LEVELS.length)); overlay('result', true);
  }
  /* Battle Recap & MVP: the highest-damage unit of the whole run (live towers + sold / fused / ascended ones + the hero) and the match totals */
  function recapHtml() {
    var all = [], tot = 0;
    B.towers.forEach(function (tw) { var d = towerDisplay(tw); all.push({ icon: d.icon, name: d.name, draw: d.draw, dmg: tw.totalDamage || 0, kills: tw.kills || 0 }); });
    B.hist.forEach(function (h) { all.push({ icon: h.icon, name: h.name, draw: h.draw, dmg: h.ref.totalDamage || 0, kills: h.ref.kills || 0 }); });
    if (B.hero) all.push({ icon: B.hero.h.icon || '⚔', name: B.hero.h.name + ' (Hero)', draw: heroDrawFn(B.hero.h), hero: B.hero.h, dmg: B.hero.totalDamage || 0, kills: B.hero.kills || 0 });
    var mvp = null; all.forEach(function (o) { if (!mvp || o.dmg > mvp.dmg) mvp = o; }); B.mvp = mvp && mvp.dmg > 0 ? mvp : null;
    B.lv.waves.forEach(function (w) { w.groups.forEach(function (g) { tot += g.count; }); if (w.boss) tot++; }); tot = Math.max(tot, B.kills);
    var dmgTot = Math.max(B.dmgAll, all.reduce(function (a, o) { return a + o.dmg; }, 0)), h = '';
    h += mvp && mvp.dmg > 0 ? '<div class="mvp"><div class="mvp-badge">🏆 MATCH MVP</div><div class="mvp-body"><span class="mvp-ico"><i class="mvp-crown">👑</i><span class="mvp-port"></span></span><div class="mvp-txt"><b>' + esc(mvp.name) + '</b><small>⚔️ ' + fmtK(mvp.dmg) + ' damage · 💀 ' + fmt(mvp.kills) + ' kills</small></div></div></div>' : '<div class="mvp none"><div class="mvp-badge">🏆 MATCH MVP</div><div class="mvp-body"><div class="mvp-txt"><small>No unit dealt damage this run.</small></div></div></div>';
    h += '<div class="rc-grid">'
      + '<div><small>Enemies Defeated</small><b>' + fmt(B.kills) + ' / ' + fmt(tot) + '</b></div>'
      + '<div><small>Total Damage Dealt</small><b>' + fmtK(dmgTot) + '</b></div>'
      + '<div><small>Gold Earned</small><b>' + fmt(B.earned) + '</b></div>'
      + '<div><small>Fusions &amp; Paragons Built</small><b>' + fmt(B.fusions + B.paragons) + '</b><em>' + B.fusions + ' fusion' + (B.fusions === 1 ? '' : 's') + ' · ' + B.paragons + ' paragon' + (B.paragons === 1 ? '' : 's') + '</em></div></div>';
    return h;
  }
  on($('res-map'), 'click', function () { overlay('result', false); quitToMap(); });
  on($('res-retry'), 'click', function () { overlay('result', false); startBattle(B.id, B.diff); });
  on($('res-next'), 'click', function () { overlay('result', false); startBattle(Math.min(B.id + 1, KTD.LEVELS.length), B.diff); });

  /* ==========================================================================
     BATTLE RENDER
     ========================================================================== */
  var VIG = null;
  function drawBattle(c) {
    var i, sh = FX.shakeOffset ? FX.shakeOffset() : { x: 0, y: 0 }; c.save(); c.translate(sh.x || 0, sh.y || 0);
    RD.drawBackground(c, B.bg); RD.drawAnimated(c, B.bg); RD.drawGates(c, B.lv); FX.drawDecals(c); drawPools(c);
    var rg = B.ring, list = [], hover = null, p = B.ptr;
    B.slots.forEach(function (s) { if (!s.tower) { var hv = (rg && rg.slot === s) || (p.in && Math.hypot(p.x - s.x, p.y - (s.y - 26)) < 44); RD.drawSlot(c, s.x, s.y, hv); } });
    if (rg) { var it = rg.items && rg.items.filter(function (q) { return q.id === rg.armed; })[0]; if (it && it.range) RD.drawRange(c, rg.slot.x, rg.slot.y - 14, it.range, !(it.cost > B.gold)); else if (rg.tw && !rg.armed) RD.drawRange(c, rg.tw.x, rg.tw.y - 14, rg.tw.stat.range || rg.tw.stat.rally, true); }
    if (B.hero && B.hero.sel && heroAlive() && B.hero.h.stats.ranged) { var hr = B.hero.s.def.range; RD.drawRange(c, B.hero.s.x, B.hero.s.y - 14, hr, true); if (p.in && !hitSlot(p)) { var gg = heroGround(p.x, p.y); RD.drawRange(c, p.x, p.y - 14, hr, gg.ok); } }
    if (B.mode === 'rally' && B.modeTower) { RD.drawRange(c, B.modeTower.x, B.modeTower.y - 14, B.modeTower.stat.rally, true); }
    if (rg && rg.armed && rg.items) { var hi = rg.items.filter(function (q) { return q.id === rg.armed && q.hl; })[0]; if (hi) drawNeighborHL(c, hi.hl, rg.tw); }
    B.towers.forEach(function (tw) { list.push({ y: tw.y, draw: function (cc) { RD.drawTower(cc, tw); if (tw.disabled > 0) { cc.save(); cc.globalAlpha = 0.55; cc.fillStyle = tw.disabled > 0 ? '#2a1a10' : '#000'; cc.beginPath(); cc.ellipse(tw.x, tw.y - 30, 34, 44, 0, 0, TAU); cc.fill(); cc.restore(); } } }); if (tw.type === 'barracks') list.push({ y: tw.rally.y - 1, draw: function (cc) { RD.drawRallyFlag(cc, tw.rally.x, tw.rally.y, tw.id); } }); });
    var fly = [];
    B.soldiers.forEach(function (s) { var o = s._o || (s._o = { y: 0, draw: function (cc) { RD.drawSoldier(cc, s); } }); o.y = s.y; list.push(o); });
    B.enemies.forEach(function (e) { var o = e._o || (e._o = { y: 0, draw: function (cc) { RD.drawEnemy(cc, e); } }); o.y = e.y; (e.flying ? fly : list).push(o); });
    var eg = eggTick(); if (eg) list.push({ y: eg.y, draw: function (cc) { RD.drawEgg(cc, eg, B.time); } });
    RD.drawSorted(c, list); RD.drawSorted(c, fly); RD.drawForeground(c, B.bg); drawLinks(c); if (B.heroFx) B.heroFx.forEach(function (f) { RD.drawHeroFx(c, f, B.time); });
    B.proj.forEach(function (q) { if (q.k === 'bolt') RD.drawCrossbowBolt(c, { x: q.x, y: q.y, vx: q.vx, vy: q.vy, trail: q.trail }); else if (q.k === 'axe') RD.drawThrownAxe(c, q); else if (q.k === 'arrow' || q.k === 'bullet') { if (q.k === 'bullet') RD.drawBullet(c, q); else RD.drawArrow(c, { x: q.x, y: q.y, vx: q.vx, vy: q.vy, trail: q.trail, fire: false }); } else if (q.k === 'magic' || q.k === 'dagger' || q.k === 'orb') RD.drawMagic(c, { x: q.x, y: q.y, color: q.color, r: q.r || 6, trail: q.trail }); else if (q.k === 'cannon') RD.drawCannonball(c, { x: q.x, y: q.y, h: q.h, r: 7 }); else if (q.k === 'missile') drawMissile(c, q); });
    FX.draw(c); FX.drawTexts(c); RD.drawAmbient(c, B.lv.biome);
    B.meteors.forEach(function (m) { RD.drawRainOfFire(c, { x: m.x, y: m.y, r: m.r, t: Math.min(1, m.t), dur: m.dur, meteors: m.meteors }); });
    if ((B.mode === 'rain' || B.mode === 'reinforce') && p.in) RD.drawSpellTarget(c, p.x, p.y, B.mode === 'rain' ? CFG.SPELLS.rain.radius : 60, B.mode);
    if (B.blizzard) { c.fillStyle = 'rgba(200,230,255,.12)'; c.fillRect(0, 0, W, H); }
    c.restore();
    if (B.flash > 0) { c.fillStyle = 'rgba(200,30,20,' + (B.flash * 0.35) + ')'; c.fillRect(0, 0, W, H); }
    if (!VIG) { VIG = c.createRadialGradient(W / 2, H / 2, H * 0.55, W / 2, H / 2, H * 1.0); VIG.addColorStop(0, 'rgba(0,0,0,0)'); VIG.addColorStop(1, 'rgba(10,5,2,.45)'); } c.fillStyle = VIG; c.fillRect(0, 0, W, H);
    if (B.bannerT > 0 && B.banner) { var a = Math.min(1, B.bannerT * 2, (3.6 - Math.max(0, 3.6 - B.bannerT)) * 3 + 0.2); drawBanner(c, Math.min(1, B.bannerT * 2)); }
  }
  var bannerEl = null;
  function drawBanner(c, a) {
    if (!bannerEl) { bannerEl = document.createElement('div'); bannerEl.className = 'toast'; bannerEl.style.cssText = 'animation:none;position:absolute;left:50%;top:14%;transform:translateX(-50%);text-align:center;pointer-events:none;z-index:6;font-size:1.3em'; $('screen-hud').appendChild(bannerEl); }
    if (bannerEl._h !== B.banner) { bannerEl._h = B.banner; bannerEl.innerHTML = B.banner; } var oa = Math.round(a * 20) / 20; if (bannerEl._o !== oa) { bannerEl._o = oa; bannerEl.style.opacity = oa; } if (bannerEl._d !== 1) { bannerEl._d = 1; bannerEl.style.display = 'block'; }
  }
  function hideBanner() { if (bannerEl && bannerEl._d !== 0) { bannerEl._d = 0; bannerEl.style.display = 'none'; } }

  /* ==========================================================================
     MAIN LOOP — fixed-step simulation, 60 FPS render
     ========================================================================== */
  var last = 0, hudT = 0;
  var FRAME_ID = 0, DT_S = 0;
  function frame(now) {
    FRAME_ID = requestAnimationFrame(frame);
    var rawDt = (now - last) / 1000 || 0.016; last = now;
    var dt = Math.min(rawDt, 0.033);                      // clamp spikes (tab switches, GC) so units never teleport
    DT_S = DT_S ? DT_S + (dt - DT_S) * 0.3 : dt; if (Math.abs(dt - DT_S) > 0.008) DT_S = dt; dt = DT_S;   // light smoothing of vsync timestamp jitter
    G.time += dt;
    G.fpsT += dt; G.fpsN++;
    alertFrame(dt);
    var c = stage.begin(), mode = G.mode;
    if (mode === 'battle' && B) {
      if (!B.paused) {
        var steps = B.over ? 1 : B.speed, k, h = dt;
        for (k = 0; k < steps; k++) {
          var sub = Math.max(1, Math.ceil(h * 60 - 0.01)), s = h / sub, q; for (q = 0; q < sub && !B.over; q++) sim(s);   // equal sub-steps: no stray sliver step
          if (B.over) break;
        }
        if (B.over) { var fd = dt; RD.update(fd); FX.update(fd); B.endT -= dt; if (B.endT <= 0 && !B.shown) { B.shown = true; showResult(); } }
        else { RD.update(dt * B.speed); FX.update(dt * B.speed); }
        if (FX.shake > 0) FX.shake = Math.max(0, FX.shake - dt * 30);
        hudT -= dt; if (hudT <= 0) { hudT = 0.12; hudUpdate(); updateStatPill(); }
        if (G.fpsT > 1.5) { RD.autoDetail(B.enemies.length + B.soldiers.length + B.towers.length, G.fpsN / G.fpsT); G.fpsT = 0; G.fpsN = 0; }
      }
      drawBattle(c);
      if (B.bannerT <= 0) hideBanner();
    } else {
      hideBanner(); RD.update(dt); FX.update(dt);
      if (mode === 'map') drawMap(c, dt); else drawBackdrop(c, dt);
      if (G.fpsT > 1.5) { G.fpsT = 0; G.fpsN = 0; }
    }
  }

  /* ----------------------------------------------------------- init */

  /* ==========================================================================
     ADMIN / DEVELOPER PANEL — unlocked with the code in Settings (persisted per profile in storage.js)
     ========================================================================== */
  var ADM = { infGold: false, oneHit: false, open: false };
  var ADMIN_CODE = '2005', admFab = $('admin-fab'), admPanel = $('admin-panel');
  (function buildSpawnList() {
    var sel = $('adm-enemy'), h = '<optgroup label="Enemies">';
    Object.keys(CFG.ENEMIES).forEach(function (k) { h += '<option value="' + k + '">' + esc(CFG.ENEMIES[k].name || k) + '</option>'; });
    h += '</optgroup><optgroup label="Bosses">';
    Object.keys(CFG.BOSSES).forEach(function (k) { h += '<option value="' + k + '">★ ' + esc(CFG.BOSSES[k].name || k) + '</option>'; });
    sel.innerHTML = h + '</optgroup>';
  })();
  function admRefresh() {
    var on = ST.isAdmin(); admFab.classList.toggle('hidden', !on); document.body.classList.toggle('admin-on', on);
    if (!on) admSetOpen(false);
  }
  function admSetOpen(v) { ADM.open = !!v; admPanel.classList.toggle('off', !v); admFab.classList.toggle('open', !!v); if (v) admSyncToggles(); }
  function admSyncToggles() {
    var inB = !!(B && G.mode === 'battle'), map = { infgold: ADM.infGold, onehit: ADM.oneHit, speed5: !!(B && B.speed === 5) };
    Array.prototype.forEach.call(admPanel.querySelectorAll('.adm-toggle'), function (b) { var on = !!map[b.getAttribute('data-act')]; b.classList.toggle('on', on); b.querySelector('i').textContent = on ? 'ON' : 'OFF'; });
    $('adm-battle-hint').style.display = inB ? 'none' : 'block';
  }
  on(admFab, 'click', function () { admSetOpen(!ADM.open); });
  on($('adm-close'), 'click', function () { admSetOpen(false); });
  Array.prototype.forEach.call(admPanel.querySelectorAll('.adm-tab'), function (t) {
    on(t, 'click', function () {
      Array.prototype.forEach.call(admPanel.querySelectorAll('.adm-tab'), function (x) { x.classList.toggle('active', x === t); });
      $('adm-battle').classList.toggle('active', t.getAttribute('data-tab') === 'battle'); $('adm-world').classList.toggle('active', t.getAttribute('data-tab') === 'world');
    });
  });
  on($('adm-disable'), 'click', function () { ADM.infGold = false; ADM.oneHit = false; if (B && B.speed === 5) { B.speed = 1; speedIcon(1); } ST.setAdmin(false); admRefresh(); toast('Admin mode disabled'); });
  ST.on(function (type) { if (type === 'login' || type === 'logout' || type === 'admin' || type === 'import') admRefresh(); });

  /* unlock from Settings */
  function tryAdminCode() {
    var inp = $('set-admin-code'), msg = $('set-admin-msg'), box = inp.parentNode.parentNode;
    if (inp.value.trim() === ADMIN_CODE) {
      inp.value = ''; msg.textContent = ''; ST.setAdmin(true); admRefresh(); AU.sfx('star'); toast('♛ Admin mode unlocked — tap the crown badge');
      $('set-back').click();                                   // close Settings (returns to the pause menu or main menu)
    } else { msg.className = ''; msg.textContent = inp.value ? 'Incorrect code.' : 'Enter the code first.'; box.classList.remove('shake'); void box.offsetWidth; box.classList.add('shake'); AU.sfx('error'); }
  }
  on($('set-admin-go'), 'click', tryAdminCode);
  on($('set-admin-code'), 'keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); tryAdminCode(); } });

  /* actions */
  function admNeedBattle() { if (B && !B.over && G.mode === 'battle') return true; toast('Start a battle first'); return false; }
  function admSpawn(n) {
    if (!admNeedBattle()) return; var type = $('adm-enemy').value, np = B.paths.length, i;
    for (i = 0; i < n; i++) B.queue.push({ at: B.time + i * 0.4, type: type, path: i % np });       // always spawns at waypoint 0 and walks the road
    B.queue.sort(function (a, b) { return a.at - b.at; });
  }
  var ACT = {
    gold1k: function () { if (admNeedBattle()) { B.gold += 1000; hudUpdate(); AU.sfx('coin'); } },
    gold10k: function () { if (admNeedBattle()) { B.gold += 10000; hudUpdate(); AU.sfx('coin'); } },
    lives99: function () { if (admNeedBattle()) { B.lives = 99; hudUpdate(); } },
    cooldowns: function () { if (admNeedBattle()) { B.cd.rain = 0; B.cd.reinforce = 0; renderSpellButtons(); toast('Spells ready'); } },
    infgold: function () { if (!admNeedBattle()) return; ADM.infGold = !ADM.infGold; admSyncToggles(); },
    onehit: function () { if (!admNeedBattle()) return; ADM.oneHit = !ADM.oneHit; admSyncToggles(); },
    killall: function () { if (admNeedBattle()) B.enemies.slice().forEach(function (e) { if (!e.dying && !e.gone) killEnemy(e); }); },
    win: function () { if (!admNeedBattle()) return; B.livesLost = 0; endBattle(true); admSetOpen(false); },
    spawn1: function () { admSpawn(1); }, spawn5: function () { admSpawn(5); },
    nextwave: function () { if (!admNeedBattle()) return; if (B.waveIdx >= B.lv.waves.length) { toast('All waves already sent'); return; } startWave(true); },
    speed5: function () { if (!admNeedBattle()) return; B.speed = B.speed === 5 ? 1 : 5; speedIcon(B.speed === 5 ? 5 : (B.speed = 1)); admSyncToggles(); },
    stars50: function () { ST.addBonusStars(50); admWorldRefresh(); toast('+50 stars'); },
    unlockall: function () { ST.unlockAllLevels(); admWorldRefresh(); toast('All 25 levels unlocked'); },
    veteranall: function () { ST.clearAllVeteran(); admWorldRefresh(); toast('All levels cleared on Veteran'); },
    maxupgrades: function () { ST.maxAllUpgrades(); admWorldRefresh(); toast('Upgrade tree maxed'); }
  };
  function admWorldRefresh() {
    try { refreshMenu(); renderMapNodes(); if ($('screen-upgrades').classList.contains('active')) renderUpgrades(); if (G.selLevel && $('level-card') && !$('level-card').classList.contains('hidden')) openLevelCard(G.selLevel); } catch (e) { console.error(e); }
  }
  Array.prototype.forEach.call(admPanel.querySelectorAll('[data-act]'), function (b) { on(b, 'click', function () { var f = ACT[b.getAttribute('data-act')]; if (f) f(); }); });
  admRefresh();

  window.addEventListener('ktd:resize', function () { if (B && B.ring) layoutRing(); });
  try { renderProfiles(); } catch (e) { console.error(e); }
  show('boot');
  requestAnimationFrame(function (t) { last = t; if (!FRAME_ID) FRAME_ID = requestAnimationFrame(frame); });
  KTD.debug = { get battle() { return B; }, G: G };
})();
