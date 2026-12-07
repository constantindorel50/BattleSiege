/* ==========================================================================
   config.js — game data: towers, global upgrades, enemies, bosses, achievements
   Exposes: window.KTD.CONFIG
   Keys for towers / enemies / soldiers match what renderer.js draws.
   ========================================================================== */
(function () {
  'use strict';
  var KTD = window.KTD = window.KTD || {};

  /* ------------------------------------------------------------ difficulty */
  var DIFFICULTY = {
    casual:  { id: 'casual',  name: 'Casual',  desc: 'Relaxed: weaker foes, more gold, more lives.',        hp: 0.75, speed: 0.92, gold: 1.25, startGold: 1.2,  lives: 25, stars: [6, 14], badge: '★' },
    normal:  { id: 'normal',  name: 'Normal',  desc: 'The intended challenge.',                              hp: 1.0,  speed: 1.0,  gold: 1.0,  startGold: 1.0,  lives: 20, stars: [2, 8],  badge: '★★' },
    veteran: { id: 'veteran', name: 'Veteran', desc: 'Brutal: tougher, faster foes and a thin treasury.',   hp: 1.45, speed: 1.1,  gold: 0.85, startGold: 0.85, lives: 10, stars: [0, 3],  badge: '★★★' }
  };   // stars: lives lost allowed for 3★ / 2★ (anything else that still wins = 1★)

  /* --------------------------------------------------------------- towers
     tiers[0..2] = Level 1–3, specs.a / specs.b = the two Tier-4 specialisations.
     cost = price to BUILD (tier 1) or UPGRADE to that tier. range in px (elliptical: ry = r*0.78). cd = seconds. */
  var TOWERS = {
    archer: {
      name: 'Archer Tower', icon: '🏹', short: 'Archers', dmgType: 'physical', targets: 'both', proj: 'arrow',
      desc: 'Fast, cheap and accurate. Can shoot flying enemies.',
      tiers: [
        { name: 'Archer Post',     cost: 70,  range: 165, cd: 0.62, dmg: [4, 7],   speed: 560 },
        { name: 'Archer Tower',    cost: 110, range: 180, cd: 0.54, dmg: [7, 12],  speed: 600 },
        { name: 'Marksmen Keep',   cost: 160, range: 195, cd: 0.46, dmg: [11, 18], speed: 640 }
      ],
      specs: {
        a: { name: 'Rangers\' Lodge', icon: '🌿', cost: 230, range: 210, cd: 0.40, dmg: [13, 22], speed: 680, poison: { dps: 9, t: 3.5 }, desc: 'Poisoned arrows burn through armoured foes over time.' },
        b: { name: 'Musketeer Garrison', icon: '🔫', cost: 230, range: 245, cd: 1.5, dmg: [52, 84], speed: 1500, proj: 'bullet', pierce: 0.55, desc: 'Slow, devastating rifle shots that ignore half of armour.' },
        c: { name: 'Crossbow Fort', icon: '🎯', cost: 250, range: 225, cd: 0.68, dmg: [36, 56], speed: 1150, proj: 'bolt', pierce: 0.4, aura: { range: 0.10, radius: 200 }, desc: 'Fast armour-piercing bolts (ignore 40% of armour) and a war-standard that lends nearby towers +10% range.' }
      }
    },
    barracks: {
      name: 'Barracks', icon: '🛡', short: 'Barracks', dmgType: 'physical', targets: 'ground', proj: null,
      desc: 'Trains soldiers that block and fight ground enemies. Set a rally point.',
      tiers: [
        { name: 'Militia Hut',   cost: 70,  rally: 110, count: 3, respawn: 11, soldier: { kind: 'militia',  hp: 46,  dmg: [2, 4],   armor: 0,    cd: 0.9, regen: 1.2 } },
        { name: 'Footman Barracks', cost: 110, rally: 120, count: 3, respawn: 10, soldier: { kind: 'footman',  hp: 82,  dmg: [3, 7],   armor: 0.15, cd: 0.9, regen: 1.6 } },
        { name: 'Knight Keep',   cost: 160, rally: 130, count: 3, respawn: 9,  soldier: { kind: 'knight',   hp: 140, dmg: [5, 11],  armor: 0.3,  cd: 0.85, regen: 2.2 } }
      ],
      specs: {
        a: { name: 'Holy Order', icon: '✚', cost: 240, rally: 135, count: 3, respawn: 8, heal: 5, soldier: { kind: 'holyOrder', hp: 200, dmg: [8, 15], armor: 0.4, cd: 0.8, regen: 4 }, desc: 'Paladins with holy armour that mend nearby allies.' },
        b: { name: 'Assassins\' Guild', icon: '🗡', cost: 240, rally: 140, count: 3, respawn: 7, soldier: { kind: 'assassin', hp: 120, dmg: [11, 18], armor: 0.1, cd: 0.55, regen: 2, dodge: 0.3, crit: 0.2 }, desc: 'Lightning-fast shadows that dodge blows and strike critically.' },
        c: { name: 'Barbarian Hall', icon: '🪓', cost: 260, rally: 140, count: 3, respawn: 9, soldier: { kind: 'barbarian', hp: 300, dmg: [11, 18], armor: 0.15, cd: 0.7, regen: 3, whirl: { every: 3, radius: 62, mul: 0.8 }, axe: { range: 170, dmg: [12, 20], cd: 2.4 } }, desc: 'Dual-axe berserkers with huge HP. Every third blow whirls into an area slash, and thrown axes fell flyers and ranged foes.' }
      }
    },
    mage: {
      name: 'Mage Tower', icon: '🔮', short: 'Mages', dmgType: 'magic', targets: 'both', proj: 'magic',
      desc: 'Arcane bolts that ignore armour. Can hit flyers.',
      tiers: [
        { name: 'Apprentice Tower', cost: 100, range: 170, cd: 1.15, dmg: [9, 16],  speed: 520, color: '#8fd0ff' },
        { name: 'Wizard Tower',     cost: 140, range: 185, cd: 1.05, dmg: [20, 34], speed: 560, color: '#b88cff' },
        { name: 'Sorcerer Spire',   cost: 190, range: 200, cd: 0.95, dmg: [36, 58], speed: 600, color: '#6fb8ff' }
      ],
      specs: {
        a: { name: 'Archmage', icon: '☄', cost: 260, range: 220, cd: 1.1, dmg: [64, 98], speed: 650, splash: 48, color: '#9ad0ff', desc: 'Volatile arcane blasts explode on impact.' },
        b: { name: 'Necromancer', icon: '💀', cost: 260, range: 210, cd: 0.9, dmg: [34, 52], speed: 600, curse: { mul: 1.3, t: 4 }, slow: { amt: 0.2, t: 1.8 }, color: '#5aff90', desc: 'Curses foes (+30% damage taken) and saps their speed.' },
        c: { name: 'Storm Sorcerer', icon: '⚡', cost: 280, range: 205, cd: 1.1, dmg: [42, 64], speed: 700, proj: 'storm', chain: 3, slow: { amt: 0.25, t: 1.2 }, shred: { amt: 0.08, max: 0.3, t: 4 }, color: '#c8a0ff', desc: 'Chain lightning leaps to 3 foes, shredding their magic resistance and briefly slowing them.' }
      }
    },
    artillery: {
      name: 'Artillery', icon: '💣', short: 'Artillery', dmgType: 'physical', targets: 'ground', proj: 'cannon',
      desc: 'Slow cannons with splash damage. Cannot hit flyers.',
      tiers: [
        { name: 'Bombard',        cost: 125, range: 195, cd: 2.7, dmg: [18, 34],   splash: 56, speed: 330 },
        { name: 'Heavy Cannon',   cost: 170, range: 210, cd: 2.45, dmg: [38, 66],  splash: 62, speed: 340 },
        { name: 'Siege Battery',  cost: 230, range: 225, cd: 2.2, dmg: [66, 108],  splash: 68, speed: 350 }
      ],
      specs: {
        a: { name: 'Big Bertha', icon: '🔥', cost: 330, range: 245, cd: 3.5, dmg: [150, 240], splash: 95, speed: 340, burn: { dps: 12, t: 3 }, desc: 'A colossal gun. Huge blast radius and burning ground.' },
        b: { name: 'Tesla Tower', icon: '🔌', cost: 310, range: 185, cd: 1.35, dmg: [34, 52], chain: 5, targets: 'both', dmgType: 'magic', proj: 'tesla', desc: 'Chain lightning leaps between up to 5 enemies, flyers included.' },
        c: { name: 'Seismic Cannon', icon: '🌋', cost: 340, range: 175, cd: 3.1, dmg: [78, 120], proj: 'quake', targets: 'ground', quake: { radius: 175 }, burn: { dps: 14, t: 4 }, desc: 'Slams the earth: a 360° quake batters every ground enemy around it and leaves them burning.' }
      }
    }
  };
  var TOWER_ORDER = ['archer', 'barracks', 'mage', 'artillery'];

  function towerStat(type, tier, spec) {          // merged stats for a tower state
    var T = TOWERS[type], base = tier >= 4 ? T.specs[spec || 'a'] : T.tiers[Math.max(0, tier - 1)];
    var o = { type: type, dmgType: T.dmgType, targets: T.targets, proj: T.proj }, k; for (k in base) o[k] = base[k];
    return o;
  }
  function towerInvested(type, tier, spec) {
    var T = TOWERS[type], s = 0, i; for (i = 0; i < Math.min(3, tier); i++) s += T.tiers[i].cost; if (tier >= 4) s += T.specs[spec || 'a'].cost; return s;
  }
  var SELL_RATE = 0.7;

  /* ------------------------------------------------------- spells */
  var SPELLS = {
    rain:      { name: 'Rain of Fire',   desc: 'Calls down a barrage of meteors on the target area.', cooldown: 55, radius: 100, meteors: 9, dmg: 78, blast: 46, burn: { dps: 10, t: 3 } },
    reinforce: { name: 'Reinforcements', desc: 'Summons footmen to hold the road for 25 seconds.',     cooldown: 16, count: 2, life: 25, soldier: { kind: 'reinforcement', hp: 95, dmg: [4, 9], armor: 0.2, cd: 0.85, regen: 0 } }
  };

  /* ------------------------------------------------- global upgrade tree
     Each node: cost (stars per rank), maxRank, requires (previous node), effect {k, v} (v per rank).   */
  function chain(prefix, list) { return list.map(function (n, i) { n.id = prefix + '_' + n.key; if (i > 0) { n.requires = prefix + '_' + list[i - 1].key; if (n.capstone) n.reqMax = true; } return n; }); }
  var GLOBAL_UPGRADES = [
    { id: 'archer', name: 'Archery', icon: '🏹', nodes: chain('archer', [
      { key: 'dmg',   name: 'Sharpened Heads', desc: '+8% archer damage per rank.',         cost: [1, 1, 2, 2, 3], maxRank: 5, effect: { k: 'archerDmg', v: 0.08 } },
      { key: 'range', name: 'Eagle Eye',       desc: '+4% archer range per rank.',          cost: [1, 2, 3],       maxRank: 3, effect: { k: 'archerRange', v: 0.04 } },
      { key: 'rate',  name: 'Quick Draw',      desc: '+5% archer fire rate per rank.',      cost: [2, 2, 3],       maxRank: 3, effect: { k: 'archerRate', v: 0.05 } },
      { key: 'crit',  name: 'Deadeye',         desc: '+4% critical-hit chance per rank.',   cost: [2, 3, 4],       maxRank: 3, effect: { k: 'archerCrit', v: 0.04 } },
      { key: 'cap',   name: 'Master Fletchers', desc: '+15% armour penetration and +10% critical damage for all archers.', cost: [5], maxRank: 1, capstone: true, effect: { k: 'archerPierce', v: 0.15 }, extra: [{ k: 'archerCritDmg', v: 0.10 }] } ]) },
    { id: 'barracks', name: 'Barracks', icon: '🛡', nodes: chain('barracks', [
      { key: 'hp',    name: 'Hardened Mail',   desc: '+10% soldier health per rank.',       cost: [1, 1, 2, 2, 3], maxRank: 5, effect: { k: 'soldierHp', v: 0.10 } },
      { key: 'dmg',   name: 'Veteran Drills',  desc: '+8% soldier damage per rank.',        cost: [1, 2, 2, 3, 3], maxRank: 5, effect: { k: 'soldierDmg', v: 0.08 } },
      { key: 'quick', name: 'Swift Recruits',  desc: '-10% soldier respawn time per rank.', cost: [2, 2, 3],       maxRank: 3, effect: { k: 'respawn', v: -0.10 } },
      { key: 'rally', name: 'Long Banner',     desc: '+10% rally range per rank.',          cost: [2, 3, 3],       maxRank: 3, effect: { k: 'rally', v: 0.10 } },
      { key: 'cap',   name: 'Royal Banner',    desc: 'Soldiers regenerate HP twice as fast out of combat and gain +15% armour.', cost: [5], maxRank: 1, capstone: true, effect: { k: 'soldierArmor', v: 0.15 }, extra: [{ k: 'soldierRegenMul', v: 1 }] } ]) },
    { id: 'mage', name: 'Arcana', icon: '🔮', nodes: chain('mage', [
      { key: 'dmg',   name: 'Arcane Focus',    desc: '+8% mage damage per rank.',           cost: [1, 1, 2, 2, 3], maxRank: 5, effect: { k: 'mageDmg', v: 0.08 } },
      { key: 'rate',  name: 'Mana Surge',      desc: '+5% mage cast speed per rank.',       cost: [2, 2, 3],       maxRank: 3, effect: { k: 'mageRate', v: 0.05 } },
      { key: 'range', name: 'Far Sight',       desc: '+4% mage range per rank.',            cost: [2, 3, 3],       maxRank: 3, effect: { k: 'mageRange', v: 0.04 } },
      { key: 'frugal',name: 'Frugal Wizards',  desc: '-4% mage build costs per rank.',      cost: [2, 3, 4],       maxRank: 3, effect: { k: 'mageCost', v: -0.04 } },
      { key: 'cap',   name: 'Leyline Surge',   desc: 'Mage attacks have a 15% chance to unleash a bonus arcane shockwave.', cost: [5], maxRank: 1, capstone: true, effect: { k: 'arcShock', v: 0.15 } } ]) },
    { id: 'artillery', name: 'Ordnance', icon: '💣', nodes: chain('art', [
      { key: 'dmg',   name: 'Better Powder',   desc: '+8% artillery damage per rank.',      cost: [1, 1, 2, 2, 3], maxRank: 5, effect: { k: 'artDmg', v: 0.08 } },
      { key: 'blast', name: 'Wide Blast',      desc: '+6% blast radius per rank.',          cost: [2, 2, 3],       maxRank: 3, effect: { k: 'artSplash', v: 0.06 } },
      { key: 'rate',  name: 'Drilled Crews',   desc: '+5% reload speed per rank.',          cost: [2, 3, 3],       maxRank: 3, effect: { k: 'artRate', v: 0.05 } },
      { key: 'frugal',name: 'Foundry Deal',    desc: '-4% artillery build costs per rank.', cost: [2, 3, 4],       maxRank: 3, effect: { k: 'artCost', v: -0.04 } },
      { key: 'cap',   name: 'Siege Master',    desc: 'Artillery shells briefly stun ground enemies and deal +12% bonus damage to bosses and armoured foes.', cost: [5], maxRank: 1, capstone: true, effect: { k: 'artBoss', v: 0.12 }, extra: [{ k: 'artStun', v: 1 }] } ]) },
    { id: 'spells', name: 'Heroic Spells', icon: '☄', nodes: chain('spells', [
      { key: 'rain',  name: 'Hotter Fire',     desc: '+15% Rain of Fire damage per rank.',  cost: [1, 2, 2, 3, 3], maxRank: 5, effect: { k: 'rainDmg', v: 0.15 } },
      { key: 'cd',    name: 'Quick Casting',   desc: '-8% spell cooldowns per rank.',       cost: [2, 2, 3, 3],    maxRank: 4, effect: { k: 'spellCd', v: -0.08 } },
      { key: 'reinf', name: 'Larger Levy',     desc: '+1 reinforcement per rank.',          cost: [3, 4],          maxRank: 2, effect: { k: 'reinfCount', v: 1 } },
      { key: 'purse', name: 'Royal Treasury',  desc: '+40 starting gold per rank.',         cost: [2, 3, 3, 4],    maxRank: 4, effect: { k: 'startGold', v: 40 } },
      { key: 'life',  name: 'Stout Walls',     desc: '+1 starting life per rank.',          cost: [3, 4, 5],       maxRank: 3, effect: { k: 'lives', v: 1 } },
      { key: 'cap',   name: "Archon's Blessing", desc: 'Rain of Fire drops 2 extra meteors and Reinforcements arrive with veteran shields.', cost: [5], maxRank: 1, capstone: true, effect: { k: 'rainExtra', v: 2 }, extra: [{ k: 'reinfShield', v: 1 }] } ]) }
  ];
  /* ------------------------------------------------- Tier 4.5 hybrid fusions
     Two different-class Tier-IV towers on neighbouring plots fuse: `core` becomes the hybrid, the other plot turns into a linked altar.
     set = stat overrides on the core spec's Tier-IV stat; dmgMul scales its damage; soldier = overrides merged into barracks soldiers; pack = extra crew.  */
  var HYBRIDS = [
    { id: 'tempest',   name: 'Tempest Grove',        icon: '🌪', col: '#7ee0a0', core: ['archer', 'a'],    link: ['mage', 'c'],      cost: 420,
      desc: 'Poison arrows spawn mini-tornadoes (every 4th shot) that fling enemies and spread poison in an area.',
      set: { range: 235, cd: 0.42, tornado: { every: 4, radius: 78, dmg: 34, poison: { dps: 16, t: 4 }, slow: { amt: 0.85, t: 1.2 } } } },
    { id: 'mortar',    name: 'Heavy Siege Mortar',   icon: '💥', col: '#ffb060', core: ['artillery', 'a'], link: ['archer', 'b'],    cost: 450,
      desc: 'Extreme sniper range and massive explosive shells.', dmgMul: 1.8, set: { range: 430, splash: 135, cd: 4.3, speed: 300 } },
    { id: 'railgun',   name: 'Arc-Bolt Railgun',     icon: '⚡', col: '#8fd8ff', core: ['archer', 'c'],    link: ['artillery', 'b'], cost: 440,
      desc: 'Ultra-fast bolts; every 5th shot unleashes chain lightning on up to 6 enemies.', dmgMul: 0.9, set: { cd: 0.3, speed: 1500, rail: { every: 5, chain: 6 } } },
    { id: 'sanctum',   name: 'Sanctum of Light',     icon: '✨', col: '#fff1b0', core: ['barracks', 'a'],  link: ['mage', 'a'],      cost: 430,
      desc: 'Paladins gain reflective magic shields (30% of damage returned) and heal nearby allies on every strike.', soldier: { reflect: 0.3, healHit: 7, armor: 0.5, hp: 280 } },
    { id: 'crypt',     name: 'Shadow Crypt',         icon: '🦇', col: '#a070e0', core: ['barracks', 'b'],  link: ['mage', 'b'],      cost: 430,
      desc: 'Permanently stealthed assassins (60% dodge). Every enemy slain nearby rises as a crit-striking skeleton assassin.', soldier: { dodge: 0.6, stealth: true, crit: 0.3 },
      set: { rise: { kind: 'skeleton', life: 10, cap: 8, radius: 240, crit: 0.4 } } },
    { id: 'arena',     name: 'Earthshaker Arena',    icon: '🏟', col: '#ff9a5a', core: ['barracks', 'c'],  link: ['artillery', 'c'], cost: 450,
      desc: 'Every axe strike sends out an AoE shockwave that stuns nearby foes.', soldier: { shock: { radius: 74, mul: 0.5, slow: { amt: 0.9, t: 0.7 } } } },
    { id: 'sylvan',    name: 'Sylvan Guardians',     icon: '🐺', col: '#9be07a', core: ['barracks', 'a'],  link: ['archer', 'a'],    cost: 420,
      desc: 'Paladins gain rapid regeneration, a constant attack-speed aura and two fast pack companions.', soldier: { regen: 9, cd: 0.62 }, set: { count: 5 },
      pack: [{ kind: 'assassin', hp: 170, dmg: [9, 15], armor: 0.1, cd: 0.45, regen: 5, dodge: 0.2 }, { kind: 'assassin', hp: 170, dmg: [9, 15], armor: 0.1, cd: 0.45, regen: 5, dodge: 0.2 }] },
    { id: 'bounty',    name: 'Bounty Syndicate',     icon: '🎯', col: '#ffd060', core: ['archer', 'b'],    link: ['barracks', 'b'],  cost: 430,
      desc: 'Snipers mark targets (+30% damage taken). Marked enemies finished off by assassins drop 2x gold.', set: { mark: { mul: 1.3, t: 6 } } },
    { id: 'skirmish',  name: 'Skirmisher Bastion',   icon: '🔱', col: '#ff8a70', core: ['barracks', 'c'],  link: ['archer', 'c'],    cost: 440,
      desc: 'Barbarians throw axes twice as fast; harpoon volleys drag enemies back toward the barracks.', soldier: { axe: { range: 190, dmg: [14, 22], cd: 1.2 } }, set: { harpoon: { every: 6, pull: 130, dmg: 70 } } },
    { id: 'bombard',   name: 'Arcane Bombard',       icon: '🌋', col: '#c890ff', core: ['artillery', 'a'], link: ['mage', 'a'],      cost: 450,
      desc: 'Shells leave arcane magma pools that shred armour and magic resistance.', set: { pool: { radius: 74, t: 4.5, armor: 0.25, mres: 0.25 } } },
    { id: 'obelisk',   name: 'Bone-Shatter Obelisk', icon: '🗿', col: '#d8f0c0', core: ['artillery', 'c'], link: ['mage', 'b'],      cost: 450,
      desc: 'Earthquakes slow and shred resistances; skeletons that rise from the fallen explode when they die.',
      set: { slow: { amt: 0.35, t: 2 }, shredQuake: { armor: 0.2, mres: 0.2, t: 4 }, rise: { kind: 'skeleton', life: 9, cap: 6, radius: 210, crit: 0, boom: { radius: 64, dmg: 48 } } } },
    { id: 'conduit',   name: 'Overload Conduit',     icon: '🔌', col: '#80c8ff', core: ['mage', 'c'],      link: ['artillery', 'b'], cost: 440,
      desc: 'A continuous electric storm arcs between the two linked plots, frying and slowing everything that crosses it.', set: { conduit: { dps: 70, width: 34 } } }
  ];
  function findHybrid(t1, s1, t2, s2) {
    for (var i = 0; i < HYBRIDS.length; i++) { var h = HYBRIDS[i], a = h.core, b = h.link; if ((a[0] === t1 && a[1] === s1 && b[0] === t2 && b[1] === s2) || (a[0] === t2 && a[1] === s2 && b[0] === t1 && b[1] === s1)) return h; }
    return null;
  }

  /* ------------------------------------------------- Tier V paragons (absorb the three Tier-IV specs of a class) */
  var PARAGONS = {
    archer: { name: 'Citadel Grand Marksman', icon: '🏹', col: '#ffd84a', cost: 2500, skyfall: { cd: 40, arrows: 28, radius: 120, dmg: 68 },
      desc: 'Rapid poison volleys, a global-range sniper round every 7th shot, and the active Skyfall Barrage arrow storm.',
      stat: { range: 320, cd: 0.17, dmg: [22, 36], speed: 1500, proj: 'bolt', pierce: 0.5, poison: { dps: 14, t: 4 }, para: 'archer', sniper: { every: 7, mul: 7 } } },
    barracks: { name: 'Legion of the Eternal Vanguard', icon: '🛡', col: '#7ab8ff', cost: 2500,
      desc: 'Three immortal champions — Tank Paladin, Crit Assassin, AoE Berserker — who can be rallied anywhere on the map.',
      stat: { para: 'barracks', rally: 9999, count: 3, respawn: 3,
        soldier: { kind: 'holyOrder', hp: 900, dmg: [16, 26], armor: 0.65, cd: 0.9, regen: 10, heal: 8, immortal: true },
        soldiers: [ { kind: 'holyOrder', hp: 900, dmg: [16, 26], armor: 0.65, cd: 0.9, regen: 10, heal: 8, immortal: true },
                    { kind: 'assassin', hp: 420, dmg: [30, 48], armor: 0.2, cd: 0.45, regen: 6, dodge: 0.35, crit: 0.5, immortal: true },
                    { kind: 'barbarian', hp: 700, dmg: [22, 34], armor: 0.25, cd: 0.6, regen: 6, immortal: true, whirl: { every: 2, radius: 78, mul: 0.9 }, axe: { range: 200, dmg: [20, 30], cd: 1.6 } } ] } },
    mage: { name: 'Astral Nexus Spire', icon: '🔮', col: '#c8a0ff', cost: 2500,
      desc: 'Multi-chain lightning, a stored arcane surge every 9th cast, and skeletons raised from any enemy that dies anywhere on the map.',
      stat: { range: 300, cd: 0.6, dmg: [64, 96], speed: 700, proj: 'storm', chain: 7, slow: { amt: 0.25, t: 1.2 }, shred: { amt: 0.08, max: 0.3, t: 4 }, color: '#c8a0ff', para: 'mage',
        nexus: { every: 9 }, rise: { kind: 'skeleton', life: 14, cap: 10, map: true, crit: 0.3 } } },
    artillery: { name: 'Doomsday Cataclysm Core', icon: '☢', col: '#ff8a40', cost: 2500, modes: ['Pure Damage / Anti-Boss', 'Crowd Control / Massive AoE', 'Support / Utility'],
      desc: 'Electric earthquakes and global homing missiles. Switch firing mode: Pure Damage / Anti-Boss, Crowd Control / Massive AoE, or Support / Utility.',
      stat: { range: 330, cd: 2.3, dmg: [110, 170], proj: 'doom', para: 'artillery', targets: 'both', quake: { radius: 190 }, missiles: 4 } }
  };
  var PARAGON_LIMIT = 1;

  /* ---- Playable heroes (unlocked by clearing levels; the equipped one joins every battle from level 4 on) ---- */
  var HERO_ORDER = ['valerius', 'sylphie', 'malakor', 'kaelen'];
  var HEROES = {
    valerius: { id: 'valerius', kind: 'hero_valerius', name: 'Valerius', title: 'The Celestial Vanguard', cls: 'barracks', clsName: 'Barracks', role: 'Frontline Tank & Support', unlock: 3, col: '#f4c63a', icon: '🛡',
      lore: 'Clad in ivory plate and burnished gold, Valerius carries a sun-shield that hovers at his side and a blade that burns like a captured dawn. Where he plants his feet, the line does not bend.',
      stats: { hp: 1000, dmg: [16, 24], cd: 1.1, armor: 0.5, speed: 66, regen: 14, blocks: 3, inspire: 0.15, armorAura: 0.2, slash: true },
      passive: 'Rune Bulwark — blocks up to 3 ground enemies and grants barracks soldiers within 170 range +20% armor and +15% damage. Heals himself out of combat.',
      ult: { name: 'Bastion Shockwave', icon: '🔆', cd: 42, radius: 185, stun: 2.8, shield: 7, dmg: 60, target: false, desc: 'Slams his celestial greatsword into the earth: a wide ring of light stuns every nearby foe and wraps allied soldiers in a damage-absorbing shield for 7 seconds.' } },
    sylphie: { id: 'sylphie', kind: 'hero_sylphie', name: 'Sylphie', title: 'The Astral Windrunner', cls: 'archer', clsName: 'Archer', role: 'Long-Range Marksman (air & ground)', unlock: 6, col: '#7fe0ff', icon: '🏹',
      lore: 'Raised by the star-hawks of the high moors, Sylphie fires arrows she has to run to keep up with. Her spirit-hawk Orin sees the target a heartbeat before she does.',
      stats: { hp: 380, dmg: [11, 16], cd: 0.45, armor: 0.08, speed: 100, regen: 4, range: 310, ranged: 'star', pierce: 0.5 },
      passive: 'Astral Arrows — the longest reach of any hero. Rapid starlight arrows hit both air and ground foes and ignore half of their armor.',
      ult: { name: 'Starfall Pierce', icon: '🌠', cd: 40, dmg: 160, perLv: 22, width: 44, len: 700, pierce: 0.75, slow: { amt: 0.45, t: 1.8 }, target: false, desc: 'Instantly locks onto the nearest enemy and looses a piercing starlight beam straight through it and everything behind it: armor-piercing damage to every ground and flying foe on the line, plus a brief slow.' } },
    malakor: { id: 'malakor', kind: 'hero_malakor', name: 'Malakor', title: 'The Void Weaver', cls: 'mage', clsName: 'Mage', role: 'Chaining Void Caster', unlock: 10, col: '#b070ff', icon: '🔮',
      lore: 'Malakor stepped through a tear in the sky and never quite stepped back. He does not walk; the rift-orb at his side drags the world a little closer to him instead.',
      stats: { hp: 340, dmg: [20, 28], cd: 1.3, armor: 0, speed: 62, regen: 4, range: 245, ranged: 'void', chain: 2, shred: { amt: 0.1, max: 0.4, t: 4 }, slowHit: { amt: 0.25, t: 1.6 } },
      passive: 'Void Bolts — chain to 2 more foes, shred magic resistance and slow every target they touch.',
      ult: { name: 'Abyssal Singularity', icon: '🌀', cd: 50, radius: 135, dur: 3.4, dmg: 330, perLv: 38, pull: 150, target: true, desc: 'Tears open a gravity vortex that drags nearby enemies inward and crushes them with heavy arcane damage for 3 seconds.' } },
    kaelen: { id: 'kaelen', kind: 'hero_kaelen', name: 'Kaelen', title: 'The Clockwork Bombardier', cls: 'artillery', clsName: 'Artillery', role: 'AoE Siege Artificer', unlock: 14, col: '#e2813a', icon: '💣',
      lore: 'Half dwarf, half hand-wound brass, Kaelen counts every second of a fight in ticks. His triple mortar has never once been fired at something he could not afford to lose.',
      stats: { hp: 640, dmg: [26, 38], cd: 1.7, armor: 0.25, speed: 58, regen: 6, range: 225, ranged: 'grenade', splash: 58, burn: { dps: 9, t: 3 }, stunHit: { amt: 0.85, t: 0.6 } },
      passive: 'Shrapnel Grenades — explosive shells that stun and set ablaze every foe in the blast.',
      ult: { name: 'Cataclysm Salvo', icon: '🚀', cd: 46, rockets: 6, zone: 170, radius: 64, dmg: 130, perLv: 18, target: true, desc: 'Calls a carpet-bombing barrage of 6 mini-rockets across a chosen stretch of road, each one a small explosion.' } }
  };
  var HERO_CAREER_XP = [0, 150, 380, 700, 1120, 1650, 2300, 3100, 4050, 5200];      // xp needed for Lv 1..10
  var HERO_BATTLE_XP = [0, 30, 75, 135, 210, 300, 410, 540, 700, 900];             // in-battle xp for Lv 1..10
  var HERO_RESPAWN = 15;
  function heroLevel(xp, table) { var l = 1, i; for (i = 1; i < table.length; i++) if (xp >= table[i]) l = i + 1; return l; }

  function upgradeMods(ranks) {                    // → { archerDmg: 0.16, ... } summed from ranks
    var m = {}; ranks = ranks || {};
    GLOBAL_UPGRADES.forEach(function (b) { b.nodes.forEach(function (n) { var r = ranks[n.id] || 0; if (r) [n.effect].concat(n.extra || []).forEach(function (ef) { m[ef.k] = (m[ef.k] || 0) + ef.v * r; }); }); });
    return m;
  }

  /* --------------------------------------------------------------- enemies
     hp/speed (px/s) at Normal; armor = physical damage reduction 0..1; mres = magic reduction; lives = lives lost on leak.
     atk = [min,max] damage to soldiers, acd = attack cooldown (s). Visual `type` keys match renderer.ENEMIES.        */
  var ENEMIES = {
    goblin:    { name: 'Goblin Raider',  hp: 42,  speed: 58,  armor: 0,    mres: 0,    gold: 6,  lives: 1, atk: [2, 4],   acd: 0.9, desc: 'Fast and fragile.' },
    wolf:      { name: 'Dire Wolf',      hp: 70,  speed: 104, armor: 0,    mres: 0,    gold: 8,  lives: 1, atk: [3, 6],   acd: 0.8, desc: 'Sprints down the road.' },
    orc:       { name: 'Orc Warrior',    hp: 175, speed: 40,  armor: 0.15, mres: 0,    gold: 12, lives: 1, atk: [6, 11],  acd: 1.1, desc: 'Tough and hard-hitting.' },
    bandit:    { name: 'Bandit',         hp: 95,  speed: 54,  armor: 0.05, mres: 0,    gold: 9,  lives: 1, atk: [4, 8],   acd: 0.8, dodge: 0.2, desc: 'Dodges a fifth of all blows.' },
    knight:    { name: 'Armored Knight', hp: 340, speed: 33,  armor: 0.5,  mres: 0,    gold: 22, lives: 2, atk: [9, 16],  acd: 1.2, desc: 'Heavy plate. Use magic!' },
    shaman:    { name: 'Dark Shaman',    hp: 95,  speed: 46,  armor: 0,    mres: 0.4,  gold: 14, lives: 1, atk: [2, 4],   acd: 1.2, heal: { amt: 14, every: 2.8, radius: 110 }, desc: 'Heals nearby enemies.' },
    skeleton:  { name: 'Skeleton',       hp: 125, speed: 45,  armor: 0.25, mres: -0.2, gold: 10, lives: 1, atk: [5, 9],   acd: 1.0, desc: 'Brittle to magic.' },
    brute:     { name: 'Ogre Brute',     hp: 560, speed: 28,  armor: 0.1,  mres: 0,    gold: 30, lives: 3, atk: [14, 24], acd: 1.6, desc: 'A walking siege ram.' },
    yeti:      { name: 'Frost Yeti',     hp: 430, speed: 35,  armor: 0.3,  mres: 0.1,  gold: 26, lives: 2, atk: [11, 19], acd: 1.4, desc: 'Born of the peaks.' },
    frostwolf: { name: 'Frost Wolf',     hp: 115, speed: 110, armor: 0.05, mres: 0.2,  gold: 12, lives: 1, atk: [4, 8],   acd: 0.8, desc: 'Fast and chilled.' },
    bat:       { name: 'Cave Bat',       hp: 56,  speed: 88,  armor: 0,    mres: 0,    gold: 7,  lives: 1, atk: [1, 3],   acd: 1.0, flying: true, desc: 'Flying — ignores barracks.' },
    imp:       { name: 'Fire Imp',       hp: 80,  speed: 92,  armor: 0,    mres: 0.5,  gold: 10, lives: 1, atk: [3, 5],   acd: 1.0, flying: true, desc: 'Flying and fire-proof.' },
    slime:     { name: 'Bog Slime',      hp: 110, speed: 38,  armor: 0,    mres: 0,    gold: 8,  lives: 1, atk: [3, 6],   acd: 1.1, desc: 'Squishy but slow to kill.' },
    lavaslime: { name: 'Magma Slime',    hp: 210, speed: 36,  armor: 0.1,  mres: 0.5,  gold: 16, lives: 1, atk: [6, 11],  acd: 1.1, desc: 'Molten and magic-resistant.' },
    spider:    { name: 'Giant Spider',   hp: 150, speed: 66,  armor: 0.2,  mres: 0,    gold: 13, lives: 1, atk: [5, 9],   acd: 0.9, desc: 'Quick and armoured.' },
    scarab:    { name: 'Scarab Beetle',  hp: 100, speed: 72,  armor: 0.5,  mres: 0,    gold: 12, lives: 1, atk: [3, 6],   acd: 0.9, desc: 'Thick shell. Use magic.' },
    wraith:    { name: 'Wraith',         hp: 170, speed: 50,  armor: 0.6,  mres: 0,    gold: 18, lives: 2, atk: [6, 10],  acd: 1.1, ethereal: true, desc: 'Barely harmed by blades.' },
    golem:     { name: 'Obsidian Golem', hp: 880, speed: 24,  armor: 0.55, mres: 0.25, gold: 48, lives: 3, atk: [20, 32], acd: 1.8, desc: 'Slow, armoured, unstoppable.' },
    /* ---- regional elites & specialists (injected into mid / late waves by main.js, never listed in levels.js) ---- */
    goblin_sapper:   { name: 'Goblin Sapper',        hp: 70,  speed: 92, armor: 0,    mres: 0,    gold: 12, lives: 1, atk: [2, 4],   acd: 0.9, sapper: { radius: 74, stun: 1.5, dmg: 10 }, desc: 'A fast runner with a lit powder keg on his back. When he dies or reaches your soldiers the keg blows, stunning every Barracks soldier nearby for 1.5 s.' },
    thornweaver:     { name: 'Forest Thornweaver',   hp: 130, speed: 44, armor: 0.05, mres: 0.3,  gold: 18, lives: 1, atk: [3, 6],   acd: 1.1, aura: { pct: 0.03, every: 2, radius: 125 }, desc: 'A sylvan witch-doctor whose green nature aura pulses every 2 s, mending nearby enemies for 3% of their max health. Focus him down first.' },
    frost_yeti:      { name: 'Frostfang Yeti',       hp: 520, speed: 32, armor: 0.45, mres: 0.1,  gold: 32, lives: 2, atk: [12, 20], acd: 1.5, chill: { slow: 0.3, t: 4 }, desc: 'A hulking ice brute with thick armour. Its freezing slams chill Barracks soldiers, cutting their attack speed by 30%.' },
    glacial_wyvern:  { name: 'Glacial Wyvern',       hp: 240, speed: 70, armor: 0.1,  mres: 0.35, gold: 24, lives: 2, atk: [5, 9],   acd: 1.0, flying: true, airVuln: 1.3, desc: 'A frost drake that soars above the road. Barracks cannot touch it, but Archer towers hit it for 30% extra damage.' },
    cinder_golem:    { name: 'Cinder Golem',         hp: 760, speed: 26, armor: 0.4,  mres: 0.35, gold: 40, lives: 3, atk: [18, 28], acd: 1.8, split: { type: 'magma_imp', count: 2 }, desc: 'A heavy elemental of molten rock. When destroyed it splits into two fast Magma Imps that keep running down the road.' },
    magma_imp:       { name: 'Magma Imp',            hp: 70,  speed: 98, armor: 0,    mres: 0.5,  gold: 5,  lives: 1, atk: [3, 5],   acd: 0.8, desc: 'A small, fast shard of a shattered Cinder Golem. Fire-proof and fragile.' },
    dreadknight:     { name: 'Obsidian Dreadknight', hp: 650, speed: 30, armor: 0.55, mres: 0.15, gold: 42, lives: 3, atk: [16, 26], acd: 1.5, rune: { every: 5, min: 22 }, desc: 'A black-iron juggernaut whose rune shield negates one heavy hit every 5 s. Chip it down with many small blows.' },
    blink_stalker:   { name: 'Void Blink-Stalker',   hp: 210, speed: 70, armor: 0.15, mres: 0.2,  gold: 26, lives: 2, atk: [8, 13],  acd: 0.7, blink: { dist: 85, below: 0.5 }, desc: 'A shadow assassin. The first time it drops below half health it blinks 85 px down the road, slipping past any blocker.' },
    void_acolyte:    { name: 'Void Necro-Acolyte',   hp: 280, speed: 38, armor: 0.1,  mres: 0.45, gold: 30, lives: 2, atk: [4, 7],   acd: 1.2, summon: { type: 'thrall', count: 2, every: 6, pause: 1.2 }, desc: 'A dark cultist who stops every 6 s to raise two skeletal thralls from the ground. Kill him before the chant ends.' },
    thrall:          { name: 'Skeletal Thrall',      hp: 55,  speed: 52, armor: 0,    mres: -0.2, gold: 2,  lives: 1, atk: [3, 5],   acd: 1.0, desc: 'A weak, brittle servant raised by a Void Necro-Acolyte.' }
  };

  /* ---------------------------------------------------------------- bosses
     Multi-phase: phases switch when hp ratio drops under `at`. Each phase: mods + abilities.
     ability types: summon{enemy,count}, disable{count,t} (stuns towers), strike{radius,dmg} (kills/damages soldiers),
                    heal{pct}, burnPlots{count,t} (fire disables random towers), blizzard (tower range -20% while phase).   */
  var BOSSES = {
    orcWarlord: { name: 'Gorgul the Warlord', hp: 3600, speed: 30, armor: 0.3, mres: 0, gold: 260, lives: 20, atk: [22, 34], acd: 1.5, scale: 1, blurb: 'Rallies his horde with savage war cries.',
      phases: [
        { at: 1.0,  text: 'Gorgul charges into battle!',        mods: {}, abilities: [] },
        { at: 0.66, text: '"WAAAGH!" — Gorgul calls his warband!', mods: { speedMul: 1.2 }, abilities: [{ type: 'summon', enemy: 'orc', count: 4, every: 13 }] },
        { at: 0.33, text: 'Gorgul is ENRAGED!',                   mods: { speedMul: 1.45, armorAdd: -0.15 }, abilities: [{ type: 'summon', enemy: 'wolf', count: 5, every: 9 }, { type: 'strike', radius: 90, dmg: 90, every: 8 }] } ] },
    hydra:      { name: 'The Thornwood Hydra', hp: 5200, speed: 26, armor: 0.2, mres: 0.15, gold: 340, lives: 20, atk: [26, 40], acd: 1.6, blurb: 'Cut off one head and two more grow back.',
      phases: [
        { at: 1.0,  text: 'The Hydra rises from the roots!', mods: {}, abilities: [{ type: 'disable', count: 1, t: 3, every: 14 }] },
        { at: 0.66, text: 'A third head sprouts and spits acid!', mods: { regenPct: 0.004 }, abilities: [{ type: 'disable', count: 2, t: 3.5, every: 11 }, { type: 'heal', pct: 0.04, every: 20 }] },
        { at: 0.33, text: 'The Hydra regrows a fourth head!', mods: { regenPct: 0.01, speedMul: 1.25 }, abilities: [{ type: 'disable', count: 3, t: 4, every: 9 }, { type: 'summon', enemy: 'spider', count: 4, every: 12 }] } ] },
    yetiKing:   { name: 'Grimfrost, Yeti King', hp: 6400, speed: 24, armor: 0.35, mres: 0.1, gold: 420, lives: 20, atk: [30, 46], acd: 1.7, blurb: 'His roar freezes the very towers.',
      phases: [
        { at: 1.0,  text: 'Grimfrost descends from the peaks!', mods: {}, abilities: [{ type: 'disable', count: 1, t: 2.5, every: 12 }] },
        { at: 0.66, text: 'Frost wolves answer the King\'s howl!', mods: { armorAdd: 0.1 }, abilities: [{ type: 'summon', enemy: 'frostwolf', count: 5, every: 11 }, { type: 'disable', count: 2, t: 3, every: 10 }] },
        { at: 0.33, text: 'A BLIZZARD engulfs the pass!', mods: { speedMul: 1.3 }, abilities: [{ type: 'blizzard' }, { type: 'summon', enemy: 'yeti', count: 2, every: 14 }, { type: 'disable', count: 3, t: 3.5, every: 9 }] } ] },
    pharaoh:    { name: 'Khet-Amun, the Undying', hp: 7600, speed: 26, armor: 0.2, mres: 0, gold: 520, lives: 20, atk: [28, 44], acd: 1.5, flying: false, blurb: 'Death is merely a door he walks through.',
      phases: [
        { at: 1.0,  text: 'The Undying King awakens!', mods: {}, abilities: [{ type: 'summon', enemy: 'skeleton', count: 4, every: 12 }] },
        { at: 0.66, text: 'Khet-Amun wards himself against magic!', mods: { mresAdd: 0.65 }, abilities: [{ type: 'summon', enemy: 'wraith', count: 2, every: 13 }, { type: 'strike', radius: 100, dmg: 120, every: 9 }] },
        { at: 0.33, text: 'Dark sands armour the Pharaoh!', mods: { armorAdd: 0.4, regenPct: 0.008 }, abilities: [{ type: 'summon', enemy: 'scarab', count: 6, every: 9 }, { type: 'heal', pct: 0.03, every: 15 }] } ] },
    dragon:     { name: 'Ignaroth, the Void Sovereign', hp: 11000, speed: 28, armor: 0.3, mres: 0.25, gold: 900, lives: 20, atk: [40, 60], acd: 1.6, blurb: 'A fallen astral titan crowned in void-fire — the last guardian of the Dark Citadel.',
      phases: [
        { at: 1.0,  text: 'Ignaroth bellows — the final battle begins!', mods: {}, abilities: [{ type: 'burnPlots', count: 1, t: 3, every: 12 }] },
        { at: 0.66, text: 'Imps pour from the Wyrm\'s wake!', mods: { speedMul: 1.15 }, abilities: [{ type: 'summon', enemy: 'imp', count: 5, every: 10 }, { type: 'burnPlots', count: 2, t: 3.5, every: 10 }, { type: 'strike', radius: 110, dmg: 140, every: 9 }] },
        { at: 0.33, text: 'Ignaroth unleashes a METEOR STORM!', mods: { speedMul: 1.35 }, abilities: [{ type: 'burnPlots', count: 3, t: 4, every: 8 }, { type: 'summon', enemy: 'lavaslime', count: 3, every: 11 }, { type: 'strike', radius: 130, dmg: 180, every: 7 }] } ] }
  };

  /* ---------------------------------------------------------- achievements
     test(stats, ctx) is polled after battles & kills; direct unlocks (event:true) are triggered by main.js. */
  function starsTotal(S) { return S.totalStars ? S.totalStars() : 0; }
  /* Achievement hall. cat: combat | towers | campaign | feats.  rarity: bronze | silver | gold | mythic.  reward = upgrade stars credited on unlock.
     goal/val: live progress read from saved stats (val(stats, ctx) -> current number); test() is what actually unlocks it; event:true ones are granted by the game. */
  var ACH_REWARD = { bronze: 1, silver: 1, gold: 2, mythic: 3 };
  function stat(k) { return function (s) { return s[k] || 0; }; }
  function A(o) { o.reward = o.reward || ACH_REWARD[o.rarity]; if (o.val && o.goal && !o.test) o.test = function (s, c) { return o.val(s, c) >= o.goal; }; return o; }
  var ACHIEVEMENTS = [
    A({ id: 'first_blood',   cat: 'combat',   rarity: 'bronze', icon: '🗡', name: 'First Blood',        desc: 'Defeat your first enemy.',                      goal: 1,    val: stat('kills') }),
    A({ id: 'slayer',        cat: 'combat',   rarity: 'silver', icon: '⚔', name: 'Slayer',             desc: 'Defeat 500 enemies.',                           goal: 500,  val: stat('kills') }),
    A({ id: 'reaper',        cat: 'combat',   rarity: 'silver', icon: '🪦', name: 'Grim Reaper',        desc: 'Defeat 1,500 enemies.',                         goal: 1500, val: stat('kills') }),
    A({ id: 'exterminator',  cat: 'combat',   rarity: 'gold',   icon: '☠', name: 'Exterminator',       desc: 'Defeat 5,000 enemies.',                         goal: 5000, val: stat('kills') }),
    A({ id: 'gold_hoarder',  cat: 'combat',   rarity: 'silver', icon: '💰', name: 'Gold Hoarder',       desc: 'Collect 10,000 gold from fallen foes.',         goal: 10000, val: stat('gold') }),

    A({ id: 'tower_master',  cat: 'towers',   rarity: 'silver', icon: '🏰', name: 'Master Builder',     desc: 'Build 50 towers.',                              goal: 50,   val: stat('towers') }),
    A({ id: 'grand_architect', cat: 'towers', rarity: 'silver', icon: '🏯', name: 'Grand Architect',    desc: 'Build a Tier-4 specialisation tower.',          goal: 1,    val: stat('tier4'), event: true }),
    A({ id: 'fortress_lord', cat: 'towers',   rarity: 'gold',   icon: '🛡', name: 'Fortress Lord',      desc: 'Build 12 Tier-4 specialisation towers.',        goal: 12,   val: stat('tier4') }),
    A({ id: 'crossbow_master', cat: 'towers', rarity: 'silver', icon: '🎯', name: 'Crossbow Master',    desc: 'Raise a Crossbow Fort.',                        goal: 1,    val: stat('crossbowBuilt') }),
    A({ id: 'barbarian_king', cat: 'towers',  rarity: 'silver', icon: '🪓', name: 'Barbarian King',     desc: 'Raise a Barbarian Hall.',                       goal: 1,    val: stat('barbarianBuilt') }),
    A({ id: 'stormbringer',  cat: 'towers',   rarity: 'gold',   icon: '⚡', name: 'Stormbringer',       desc: 'Raise a Storm Sorcerer spire.',                 goal: 1,    val: stat('stormBuilt') }),
    A({ id: 'earthshaker',   cat: 'towers',   rarity: 'gold',   icon: '🌋', name: 'Earthshaker',        desc: 'Raise a Seismic Cannon.',                       goal: 1,    val: stat('quakeBuilt') }),
    A({ id: 'spell_caster',  cat: 'towers',   rarity: 'bronze', icon: '☄', name: 'Archmage Apprentice', desc: 'Cast 25 spells.',                              goal: 25,   val: stat('spells') }),
    A({ id: 'archmage',      cat: 'towers',   rarity: 'gold',   icon: '🔮', name: 'Archmage',           desc: 'Cast 150 spells.',                              goal: 150,  val: stat('spells') }),

    A({ id: 'first_victory', cat: 'campaign', rarity: 'bronze', icon: '🏆', name: 'Defender of the Realm', desc: 'Win your first battle.',                     goal: 1,    val: stat('wins') }),
    A({ id: 'rising_star',   cat: 'campaign', rarity: 'bronze', icon: '⭐', name: 'Rising Star',        desc: 'Earn 25 stars in total.',                       goal: 25,   val: function (s, c) { return c.stars || 0; } }),
    A({ id: 'star_collector',cat: 'campaign', rarity: 'silver', icon: '🌟', name: 'Star Collector',     desc: 'Earn 100 stars in total.',                      goal: 100,  val: function (s, c) { return c.stars || 0; } }),
    A({ id: 'star_lord',     cat: 'campaign', rarity: 'gold',   icon: '🌠', name: 'Lord of Stars',      desc: 'Earn 180 stars in total.',                      goal: 180,  val: function (s, c) { return c.stars || 0; } }),
    A({ id: 'campaigner',    cat: 'campaign', rarity: 'silver', icon: '🗺', name: 'Campaigner',         desc: 'Clear 10 different levels.',                    goal: 10,   val: function (s, c) { return c.cleared || 0; } }),
    A({ id: 'boss_slayer',   cat: 'campaign', rarity: 'bronze', icon: '👹', name: 'Boss Slayer',        desc: 'Defeat a boss.',                                goal: 1,    val: stat('bosses') }),
    A({ id: 'boss_hunter',   cat: 'campaign', rarity: 'gold',   icon: '🐉', name: 'Legendary Hunter',   desc: 'Defeat 5 bosses.',                              goal: 5,    val: stat('bosses') }),
    A({ id: 'veteran',       cat: 'campaign', rarity: 'silver', icon: '🎖', name: 'Veteran',            desc: 'Win any level on Veteran difficulty.',          goal: 1,    val: stat('veteranWins'), event: true }),
    A({ id: 'heroic',        cat: 'campaign', rarity: 'gold',   icon: '🦅', name: 'Heroic Triumph',     desc: 'Earn 3 stars on a level on Veteran difficulty.', goal: 1,   val: stat('heroicWins') }),
    A({ id: 'conqueror',     cat: 'campaign', rarity: 'mythic', icon: '👑', name: 'Conqueror',          desc: 'Defeat Ignaroth and clear the Dark Citadel.',   goal: 1,    val: function (s, c) { return c.conquered ? 1 : 0; }, event: true }),

    A({ id: 'flawless',      cat: 'feats',    rarity: 'silver', icon: '💎', name: 'Flawless Defence',   desc: 'Win a battle without losing a single life.',    goal: 1,    val: stat('flawless'), event: true }),
    A({ id: 'untouchable',   cat: 'feats',    rarity: 'gold',   icon: '🛡', name: 'Untouchable',        desc: 'Win 5 battles without losing a single life.',   goal: 5,    val: stat('flawless') }),
    A({ id: 'iron_will',     cat: 'feats',    rarity: 'mythic', icon: '🔱', name: 'Iron Will',          desc: 'Win a Veteran battle without losing a single life.', goal: 1, val: stat('ironWins') }),
    A({ id: 'early_bird',    cat: 'feats',    rarity: 'bronze', icon: '🔔', name: 'Early Bird',         desc: 'Call the next wave early 25 times.',            goal: 25,   val: stat('wavesCalled') }),
    A({ id: 'war_chest',     cat: 'feats',    rarity: 'silver', icon: '🪙', name: 'War Chest',          desc: 'Hold 2,000 gold at once in a single battle.',   goal: 2000, val: stat('richest') }),
    A({ id: 'last_stand',    cat: 'feats',    rarity: 'mythic', icon: '🕯', name: 'Last Stand',         desc: 'Win a battle with a single life remaining.',    goal: 1,    val: stat('lastStand'), secret: true }),
    /* fusion / paragon / codex mastery */
    A({ id: 'alchemist_of_war',   cat: 'towers', rarity: 'bronze', icon: '⚗', name: 'Alchemist of War',    desc: 'Perform your first Hybrid Fusion in battle.',          goal: 1,   val: stat('fusions') }),
    A({ id: 'master_tactician',   cat: 'towers', rarity: 'silver', icon: '🧪', name: 'Master Tactician',    desc: 'Discover 6 different Hybrid Fusions in the Codex.',    goal: 6,   val: function (s, c) { return c.hybrids || 0; } }),
    A({ id: 'grand_fusionist',    cat: 'towers', rarity: 'gold',   icon: '⚛', name: 'Grand Fusionist',     desc: 'Discover all 12 Hybrid Fusions in the Codex.',         goal: 12,  val: function (s, c) { return c.hybrids || 0; } }),
    A({ id: 'ascendant',          cat: 'towers', rarity: 'silver', icon: '🌟', name: 'Ascendant',           desc: 'Ascend your first Tier V Paragon Tower.',              goal: 1,   val: stat('paragons') }),
    A({ id: 'apex_architect',     cat: 'towers', rarity: 'gold',   icon: '🏛', name: 'Apex Architect',      desc: 'Discover all 4 Tier V Paragon Towers.',                goal: 4,   val: function (s, c) { return c.paragons || 0; } }),
    A({ id: 'supreme_degree',     cat: 'feats',  rarity: 'gold',   icon: '💯', name: 'Supreme Degree',      desc: 'Reach Paragon Degree 75 or higher on a Paragon Tower.', goal: 75,  val: stat('paraDeg') }),
    A({ id: 'omnipotent_bastion', cat: 'feats',  rarity: 'mythic', icon: '♛', name: 'Omnipotent Bastion',  desc: 'Have all 4 Paragon Towers active at once (needs Unbound Mastery).', goal: 4, val: stat('paraActive'), post: true }),
    A({ id: 'champions_call',     cat: 'feats',  rarity: 'bronze', icon: '🛡', name: 'Champion\u2019s Call',    desc: 'Unlock your first Hero by clearing Level 3.',          goal: 1,   val: function (s, c) { return c.heroes || 0; } }),
    A({ id: 'legend_of_the_realm', cat: 'feats', rarity: 'gold',   icon: '⚔', name: 'Legend of the Realm', desc: 'Reach Hero Level 10 in a single battle.',              goal: 10,  val: stat('heroMax') }),
    A({ id: 'curious_explorer',   cat: 'feats',  rarity: 'bronze', icon: '🔍', name: 'Curious Explorer',    desc: 'Discover your first hidden map Easter Egg.',           goal: 1,   val: function (s, c) { return c.eggs || 0; } }),
    A({ id: 'realm_sightseer',    cat: 'feats',  rarity: 'silver', icon: '🧭', name: 'Realm Sightseer',     desc: 'Find all 5 hidden regional Easter Eggs across Aethelgard.', goal: 5, val: function (s, c) { return c.eggs || 0; } }),
    A({ id: 'royal_loremaster',   cat: 'feats',  rarity: 'gold',   icon: '📜', name: 'Royal Loremaster',    desc: 'Discover 100% of all Towers, Enemies, Bosses and Fusions in the Codex.', goal: 100, val: function (s, c) { return c.codexPct || 0; } })
  ];

  KTD.CONFIG = {
    VERSION: '1.0.0', DIFFICULTY: DIFFICULTY, DIFFICULTY_ORDER: ['casual', 'normal', 'veteran'],
    TOWERS: TOWERS, TOWER_ORDER: TOWER_ORDER, towerStat: towerStat, towerInvested: towerInvested, SELL_RATE: SELL_RATE,
    SPELLS: SPELLS, GLOBAL_UPGRADES: GLOBAL_UPGRADES, upgradeMods: upgradeMods,
    ENEMIES: ENEMIES, BOSSES: BOSSES, ACHIEVEMENTS: ACHIEVEMENTS, ACH_REWARD: ACH_REWARD, HYBRIDS: HYBRIDS, findHybrid: findHybrid, PARAGONS: PARAGONS, PARAGON_LIMIT: PARAGON_LIMIT, HEROES: HEROES, HERO_ORDER: HERO_ORDER, HERO_CAREER_XP: HERO_CAREER_XP, HERO_BATTLE_XP: HERO_BATTLE_XP, HERO_RESPAWN: HERO_RESPAWN, heroLevel: heroLevel,
    EARLY_CALL: { goldPerSecond: 1.6, cap: 60 },
    WORLDS: [
      { id: 1, name: 'Sunny Grasslands', biome: 'grassland', boss: 'orcWarlord' },
      { id: 2, name: 'Autumn Woods',     biome: 'autumn',    boss: 'hydra' },
      { id: 3, name: 'Frozen Peaks',     biome: 'tundra',    boss: 'yetiKing' },
      { id: 4, name: 'Ash & Lava Wastes', biome: 'volcano',  boss: 'pharaoh' },
      { id: 5, name: 'Dark Citadel',     biome: 'citadel',   boss: 'dragon' }
    ]
  };
})();
