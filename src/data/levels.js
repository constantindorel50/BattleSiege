/* ==========================================================================
   levels.js — 25 levels across 5 biomes, every one with its own hand-authored road
   · Roads are waypoint lists (1280x720 space) smoothed with Catmull-Rom exactly like renderer.js draws them,
     and main.js walks those same samples — so nothing can cut a corner.
   · EVERY level has exactly ONE castle gate: the last waypoint of the road. Levels with several entrances give each
     entrance a branch that runs into the first point of the shared trunk, so all roads end on the same final waypoint.
   · Rivers / chasms / lava flows get wooden / stone bridges automatically wherever a road crosses them.
   · Props, ponds and rivers are hand-placed per level; build plots are computed from the road geometry the first
     time a level is opened (greedy "cover the whole road" placement that avoids roads, water and HUD zones).
   · Wave scripts are generated from a hand-tuned roster + escalation curve per level.
   Exposes: KTD.LEVELS (summary list), KTD.getLevel(id) (full level).
   ========================================================================== */
(function () {
  'use strict';
  var KTD = window.KTD = window.KTD || {};
  var CFG = function () { return KTD.CONFIG; };
  var PATH_W = 46;

  function pts(flat) { var o = []; for (var i = 0; i < flat.length; i += 2) o.push({ x: flat[i], y: flat[i + 1] }); return o; }

  /* Level spec:  tr = trunk road (flat x,y list) ending at THE ONE castle gate; br = optional entrance branches that each
     run into the first trunk point (so every enemy road shares the same final waypoint);  rivers = [{p, w, kind}] (bridges are laid
     automatically where a road crosses one);  water = ponds / lava pools / ice lakes;  r = enemy roster [type, firstWave, weight];
     props = [type, x, y, scale, {extras}]   */
  var RAW = [
    /* ------------------------------- WORLD 1 · SUNNY GRASSLANDS ------------------------------- */
    { n: 'Greenfield Road', d: 'Goblins raid the farmland. A gentle road to learn the ropes.', w: 8, g: 220,
      tr: [-40, 400, 170, 400, 320, 290, 480, 235, 630, 300, 750, 430, 890, 520, 1040, 490, 1130, 415, 1235, 350],
      water: [{ x: 230, y: 610, rx: 74, ry: 40 }],
      r: [['goblin', 1, 5], ['wolf', 3, 2], ['orc', 6, 1.5]],
      props: [['oak', 70, 130, 1.3], ['hay', 130, 220, 1], ['hay', 185, 235, 0.9], ['well', 1060, 170, 1], ['flowers', 540, 430, 1], ['bush', 880, 150, 1], ['rock', 980, 640, 1.1], ['oak', 1210, 640, 1.3], ['banner', 1190, 270, 1]] },
    { n: 'Willow Bridge', d: 'Twin bridges span the slow river. Bandits hold the crossings.', w: 8, g: 230,
      rivers: [{ p: [-40, 410, 160, 380, 330, 405, 520, 430, 700, 380, 900, 392, 1080, 430, 1320, 400], w: 74 }],
      tr: [-40, 180, 190, 185, 310, 290, 335, 400, 360, 520, 560, 585, 770, 560, 880, 480, 905, 392, 960, 270, 1100, 205, 1235, 245],
      water: [],
      r: [['goblin', 1, 5], ['wolf', 2, 3], ['bandit', 4, 2], ['orc', 7, 1.5]],
      props: [['oak', 90, 600, 1.3], ['tent', 600, 150, 1], ['tent', 650, 130, 0.9], ['hay', 700, 650, 1], ['well', 150, 300, 1], ['flowers', 1050, 540, 1], ['oak', 1200, 620, 1.2], ['rock', 560, 330, 1], ['banner', 1210, 160, 1]] },
    { n: 'Hollow Hills', d: 'Tight switchbacks wind through the hills. Wolves strike at every hairpin.', w: 9, g: 240,
      tr: [-40, 190, 560, 190, 1040, 190, 1100, 215, 1125, 275, 1100, 335, 1040, 360, 640, 360, 240, 360, 180, 385, 155, 445, 180, 505, 240, 530, 740, 530, 1235, 535],
      water: [],
      r: [['goblin', 1, 4], ['wolf', 2, 3], ['orc', 4, 2], ['bandit', 5, 2], ['bat', 6, 2]],
      props: [['pine', 60, 330, 1.2], ['oak', 700, 135, 1.3], ['ruins', 640, 640, 1], ['rock', 400, 270, 1], ['hay', 1170, 470, 1], ['oak', 1180, 640, 1.3], ['flowers', 860, 450, 1], ['banner', 1200, 120, 1], ['pine', 130, 620, 1.2]] },
    { n: 'Twin Roads', d: 'Two roads, one gate. Split your defences wisely.', w: 9, g: 260,
      br: [[-40, 170, 280, 200, 500, 290], [-40, 620, 260, 590, 500, 480]],
      tr: [700, 385, 880, 330, 1040, 300, 1235, 360],
      water: [{ x: 930, y: 590, rx: 70, ry: 38 }],
      r: [['goblin', 1, 4], ['wolf', 2, 3], ['orc', 3, 2.5], ['shaman', 5, 1.3], ['bat', 7, 1.5]],
      props: [['oak', 80, 390, 1.3], ['rock', 860, 120, 1.1], ['oak', 1190, 600, 1.3], ['bush', 420, 130, 1], ['well', 700, 140, 1], ['flowers', 690, 600, 1], ['pine', 1170, 130, 1.2], ['banner', 1190, 290, 1]] },
    { n: 'Orcish Pass', d: 'BOSS — Gorgul the Warlord leads his warband up the ridge road.', w: 10, g: 280, boss: 'orcWarlord',
      tr: [-40, 600, 200, 590, 300, 500, 290, 380, 420, 300, 600, 320, 700, 430, 840, 470, 980, 380, 940, 240, 1040, 160, 1130, 205, 1235, 285],
      water: [],
      r: [['goblin', 1, 4], ['orc', 2, 3], ['wolf', 3, 3], ['shaman', 5, 1.5], ['knight', 7, 1.4]],
      props: [['catapult', 120, 300, 1], ['catapult', 860, 620, 1], ['tent', 560, 140, 1.1], ['tent', 1140, 540, 1], ['bones', 330, 450, 1], ['wall', 470, 620, 1, { len: 120, a: 0.1 }], ['pine', 90, 190, 1.3], ['rock', 1180, 400, 1.2], ['banner', 700, 560, 1]] },

    /* ------------------------------------ WORLD 2 · AUTUMN WOODS ------------------------------------ */
    { n: 'Amber Trail', d: 'The old trail ties itself in a knot — enemies cross their own path at the loop.', w: 10, g: 300,
      tr: [-40, 330, 180, 350, 360, 420, 520, 450, 660, 455, 790, 430, 850, 350, 820, 260, 720, 225, 620, 260, 585, 350, 640, 450, 760, 520, 930, 560, 1080, 525, 1150, 435, 1235, 375],
      water: [{ x: 300, y: 600, rx: 80, ry: 44 }],
      r: [['goblin', 1, 3], ['wolf', 1, 3], ['spider', 3, 2.5], ['bandit', 4, 2], ['orc', 6, 2]],
      props: [['oak', 80, 160, 1.3], ['oak', 1200, 130, 1.3], ['mushroom', 720, 350, 1], ['tomb', 1000, 330, 1], ['hay', 1150, 640, 1], ['rock', 130, 520, 1.1], ['bush', 480, 200, 1], ['well', 960, 440, 1], ['banner', 1210, 320, 1]] },
    { n: 'Rustling Glade', d: 'A wavy double-lane road snakes across the glade and doubles back. Watch the skies.', w: 10, g: 310,
      tr: [-40, 500, 200, 525, 380, 475, 560, 525, 740, 475, 920, 505, 1040, 490, 1110, 400, 1090, 300, 1000, 245, 860, 225, 700, 260, 520, 215, 340, 255, 160, 230, 45, 250],
      water: [],
      r: [['goblin', 1, 3], ['spider', 2, 3], ['bat', 3, 2.5], ['orc', 4, 2.5], ['shaman', 6, 1.4]],
      props: [['statue', 640, 370, 1.1], ['brazier', 570, 360, 1], ['brazier', 710, 360, 1], ['oak', 60, 110, 1.3], ['mushroom', 1180, 520, 1.1], ['oak', 1230, 640, 1.2], ['tomb', 300, 380, 1], ['banner', 440, 380, 1]] },
    { n: 'Forked Grove', d: 'Two trails wind through the grove and meet at the crossroads.', w: 11, g: 330,
      br: [[330, -30, 340, 150, 450, 275, 560, 350], [-40, 560, 240, 540, 420, 470, 540, 425]],
      tr: [640, 400, 820, 470, 980, 420, 1060, 300, 1130, 245, 1235, 245],
      water: [{ x: 880, y: 200, rx: 70, ry: 40 }],
      r: [['goblin', 1, 3], ['wolf', 1, 3], ['spider', 3, 2.5], ['knight', 6, 1.6], ['shaman', 4, 1.5], ['bat', 5, 2]],
      props: [['tent', 110, 330, 1.1], ['tent', 160, 300, 1], ['oak', 90, 150, 1.3], ['tomb', 1100, 610, 1], ['mushroom', 700, 620, 1], ['rock', 1180, 420, 1.1], ['oak', 560, 140, 1.3], ['banner', 1210, 140, 1]] },
    { n: 'Mushroom Hollow', d: 'A winding trail zig-zags up and down between giant toadstools.', w: 11, g: 340,
      tr: [1090, 750, 1090, 600, 1090, 380, 1090, 200, 1070, 150, 960, 125, 850, 150, 830, 200, 830, 380, 830, 520, 810, 590, 700, 612, 590, 590, 570, 520, 570, 380, 570, 200, 550, 150, 440, 125, 330, 150, 310, 200, 310, 380, 310, 520, 310, 665],
      water: [{ x: 440, y: 340, rx: 56, ry: 34 }, { x: 960, y: 340, rx: 56, ry: 34 }],
      r: [['slime', 1, 3], ['spider', 2, 3], ['goblin', 1, 2], ['bandit', 4, 2], ['skeleton', 5, 2], ['brute', 8, 1]],
      props: [['mushroom', 80, 300, 1.4], ['mushroom', 660, 400, 1.3], ['mushroom', 1210, 400, 1.2], ['oak', 150, 130, 1.3], ['fissure', 660, 600, 0.8], ['well', 380, 450, 1], ['tomb', 960, 450, 1], ['rock', 1180, 640, 1.2], ['mushroom', 400, 130, 1]] },
    { n: 'Thornwood Heart', d: 'BOSS — the Thornwood Hydra guards the heart of the forest.', w: 12, g: 360, boss: 'hydra',
      tr: [-40, 380, 200, 380, 330, 400, 400, 520, 560, 585, 740, 590, 900, 520, 960, 400, 930, 280, 820, 200, 660, 175, 540, 200, 450, 260, 300, 270, 160, 265, 45, 265],
      water: [{ x: 660, y: 395, rx: 92, ry: 52 }],
      r: [['goblin', 1, 3], ['spider', 2, 3], ['orc', 3, 2.5], ['slime', 4, 2], ['shaman', 6, 1.5], ['brute', 8, 1.2]],
      props: [['deadtree', 70, 130, 1.3], ['ruins', 150, 640, 1], ['statue', 660, 330, 1], ['mushroom', 760, 470, 1.2], ['bones', 580, 480, 1], ['oak', 1200, 120, 1.3], ['tomb', 1120, 560, 1], ['deadtree', 1190, 400, 1.2], ['banner', 410, 190, 1]] },

    /* ------------------------------------- WORLD 3 · FROZEN PEAKS ------------------------------------- */
    { n: 'Snowfall Ridge', d: 'The first snows. Frost wolves hunt along the lightning-bolt ridge.', w: 11, g: 380,
      tr: [-40, 170, 520, 170, 760, 215, 820, 300, 620, 380, 380, 430, 330, 520, 440, 590, 700, 600, 960, 560, 1100, 450, 1235, 405],
      water: [{ x: 1010, y: 240, rx: 100, ry: 56, ice: true }],
      r: [['goblin', 1, 2], ['frostwolf', 1, 4], ['orc', 3, 2.5], ['bat', 4, 2], ['yeti', 7, 1.4]],
      props: [['snowman', 140, 400, 1], ['snowman', 180, 420, 0.9], ['pine', 90, 640, 1.3], ['crystal', 700, 140, 1.1], ['pine', 1180, 130, 1.3], ['rock', 1200, 620, 1.2], ['banner', 1190, 340, 1], ['crystal', 220, 270, 1]] },
    { n: 'Glacier Split', d: 'A glacier cleaves the pass — the road must bridge the ice twice.', w: 12, g: 400,
      rivers: [{ p: [560, -40, 600, 200, 660, 360, 700, 520, 760, 760], w: 80 }],
      tr: [-40, 230, 260, 250, 440, 300, 640, 300, 820, 260, 980, 300, 1040, 420, 900, 520, 760, 520, 620, 545, 480, 525, 390, 565, 335, 605, 315, 665],
      water: [],
      r: [['frostwolf', 1, 4], ['orc', 2, 2.5], ['bandit', 3, 2], ['shaman', 5, 1.5], ['yeti', 6, 2], ['knight', 8, 1.5]],
      props: [['catapult', 150, 450, 1], ['pine', 110, 130, 1.3], ['crystal', 560, 640, 1.1], ['snowman', 900, 150, 1], ['pine', 1190, 600, 1.3], ['crystal', 1180, 180, 1], ['wall', 1100, 560, 1, { len: 110, a: 0 }], ['banner', 300, 640, 1]] },
    { n: 'Frostbite Gorge', d: 'A narrow zig-zag gorge — flying raiders strike from above.', w: 12, g: 410,
      tr: [330, -30, 340, 160, 560, 230, 700, 330, 520, 420, 380, 480, 430, 600, 640, 640, 860, 560, 900, 430, 1010, 330, 1110, 400, 1235, 430],
      water: [],
      r: [['frostwolf', 1, 3], ['bat', 2, 3], ['skeleton', 3, 2], ['yeti', 5, 2], ['shaman', 4, 1.5], ['knight', 7, 1.6]],
      props: [['wall', 170, 300, 1, { len: 150, a: 1.25 }], ['wall', 1090, 190, 1, { len: 140, a: 0.5 }], ['pine', 80, 120, 1.3], ['crystal', 640, 130, 1.1], ['pine', 1200, 640, 1.3], ['rock', 150, 560, 1.1], ['snowman', 780, 150, 1], ['banner', 1190, 450, 1]] },
    { n: 'Whiteout Pass', d: 'Blinding snow. The road rings a frozen lake, brutes lumbering from the storm.', w: 13, g: 420,
      tr: [1320, 420, 1120, 300, 940, 190, 640, 140, 340, 190, 160, 300, 160, 470, 300, 570, 480, 610, 640, 615, 645, 665],
      water: [{ x: 640, y: 400, rx: 210, ry: 120, ice: true }],
      r: [['frostwolf', 1, 3], ['yeti', 3, 2.5], ['brute', 5, 1.5], ['bat', 4, 2], ['knight', 6, 2], ['shaman', 5, 1.4]],
      props: [['snowman', 1180, 560, 1], ['snowman', 1220, 540, 0.9], ['pine', 80, 600, 1.3], ['pine', 80, 150, 1.2], ['crystal', 1200, 130, 1.2], ['rock', 880, 640, 1.1], ['banner', 600, 580, 1], ['crystal', 400, 640, 1]] },
    { n: 'Throne of Ice', d: 'BOSS — Grimfrost, the Yeti King, awaits on his frozen throne.', w: 13, g: 450, boss: 'yetiKing',
      tr: [300, 750, 300, 600, 500, 560, 800, 590, 1000, 500, 1000, 400, 700, 420, 380, 380, 300, 280, 480, 190, 800, 170, 1000, 200, 1100, 215, 1235, 230],
      water: [{ x: 1150, y: 600, rx: 70, ry: 38, ice: true }],
      r: [['frostwolf', 1, 3], ['yeti', 2, 3], ['orc', 3, 2], ['knight', 5, 2], ['brute', 6, 1.6], ['shaman', 5, 1.4], ['bat', 4, 1.5]],
      props: [['statue', 1190, 300, 1.2], ['crystal', 1190, 130, 1.2], ['crystal', 80, 330, 1.3], ['pine', 120, 640, 1.3], ['banner', 1150, 240, 1], ['banner', 1210, 250, 1], ['snowman', 640, 640, 1], ['crystal', 600, 300, 1], ['rock', 940, 640, 1.2]] },

    /* ---------------------------------- WORLD 4 · ASH & LAVA WASTES ---------------------------------- */
    { n: 'Cinder Path', d: 'A V-shaped road dips through the ash. Imps and slimes crawl from the vents.', w: 12, g: 480,
      tr: [-40, 190, 200, 195, 360, 300, 520, 450, 640, 565, 780, 450, 940, 300, 1100, 230, 1235, 245],
      water: [{ x: 640, y: 250, rx: 110, ry: 60 }, { x: 150, y: 520, rx: 80, ry: 44 }, { x: 1090, y: 520, rx: 80, ry: 46 }],
      r: [['imp', 1, 3], ['lavaslime', 2, 3], ['skeleton', 3, 2], ['orc', 4, 2], ['knight', 6, 1.8]],
      props: [['fissure', 90, 340, 1], ['fissure', 1160, 400, 1], ['lavarock', 90, 120, 1.3], ['bones', 900, 620, 1], ['obelisk', 640, 650, 1], ['deadtree', 1190, 110, 1.2], ['lavarock', 380, 630, 1.2], ['banner', 1200, 150, 1]] },
    { n: 'Magma Fork', d: 'A river of magma divides the road. Two bridges, one gate in the west.', w: 13, g: 500,
      rivers: [{ p: [1000, -40, 960, 300, 1010, 520, 1000, 760], w: 56 }],
      br: [[1320, 170, 1050, 190, 880, 260, 760, 350], [1320, 610, 1040, 580, 880, 480, 760, 415]],
      tr: [680, 380, 540, 330, 400, 400, 260, 330, 45, 300],
      water: [{ x: 560, y: 600, rx: 90, ry: 48 }],
      r: [['imp', 1, 3], ['lavaslime', 2, 3], ['golem', 6, 1], ['wraith', 4, 2], ['knight', 5, 2], ['scarab', 3, 2]],
      props: [['lavarock', 80, 520, 1.3], ['fissure', 540, 150, 1], ['deadtree', 640, 650, 1.2], ['lavarock', 1180, 360, 1.3], ['bones', 700, 150, 1], ['obelisk', 200, 150, 1], ['banner', 70, 380, 1]] },
    { n: 'Basalt Maze', d: 'A labyrinth of black stone climbs from the south. Hold the corners.', w: 13, g: 510,
      tr: [700, 750, 700, 630, 820, 620, 830, 500, 520, 500, 510, 380, 830, 380, 840, 260, 520, 260, 510, 160, 330, 150, 250, 230, 250, 330, 130, 390, 130, 520, 300, 600, 320, 665],
      water: [],
      r: [['skeleton', 1, 3], ['imp', 2, 3], ['scarab', 3, 2.5], ['wraith', 5, 2], ['golem', 7, 1.2], ['brute', 6, 1.5]],
      props: [['wall', 1000, 300, 1, { len: 90, a: 1.57 }], ['wall', 1000, 520, 1, { len: 90, a: 1.57 }], ['lavarock', 1180, 140, 1.3], ['fissure', 1100, 640, 1], ['lavarock', 420, 650, 1.2], ['crystal', 1210, 400, 1.2], ['bones', 960, 440, 1], ['obelisk', 640, 120, 1], ['lavarock', 90, 140, 1.2]] },
    { n: 'Smoldering Crossing', d: 'Three bridges span a cooling lava river. Wraiths drift over the heat.', w: 14, g: 520,
      rivers: [{ p: [-40, 330, 280, 400, 520, 330, 780, 420, 1040, 350, 1320, 400], w: 54 }],
      tr: [-40, 560, 200, 560, 330, 470, 380, 360, 400, 240, 560, 190, 680, 250, 700, 380, 720, 520, 880, 580, 1000, 500, 1020, 380, 1080, 260, 1235, 255],
      water: [],
      r: [['wraith', 2, 3], ['imp', 1, 3], ['lavaslime', 2, 2], ['scarab', 4, 2.5], ['golem', 6, 1.5], ['knight', 5, 2]],
      props: [['lavarock', 90, 160, 1.3], ['fissure', 160, 460, 1], ['crystal', 800, 130, 1.1], ['bones', 560, 640, 1], ['lavarock', 1190, 640, 1.2], ['obelisk', 1190, 480, 1], ['catapult', 920, 650, 1], ['banner', 1210, 130, 1]] },
    { n: 'Pharaoh\'s Furnace', d: 'BOSS — Khet-Amun the Undying wakes beneath the ash-stepped pyramid.', w: 14, g: 550, boss: 'pharaoh',
      tr: [-40, 640, 150, 640, 150, 540, 330, 540, 330, 440, 510, 440, 510, 340, 690, 340, 690, 240, 870, 240, 870, 160, 1050, 165, 1235, 250],
      water: [{ x: 960, y: 520, rx: 120, ry: 66 }, { x: 330, y: 220, rx: 90, ry: 50 }],
      r: [['skeleton', 1, 3], ['scarab', 2, 3], ['wraith', 3, 2.5], ['lavaslime', 4, 2], ['golem', 6, 1.8], ['knight', 5, 1.8], ['imp', 3, 2]],
      props: [['obelisk', 90, 340, 1.2], ['obelisk', 1190, 400, 1.2], ['pillar', 560, 640, 1.3], ['pillar', 1100, 640, 1.2], ['fissure', 640, 140, 1], ['bones', 150, 160, 1.1], ['statue', 1190, 300, 1.2], ['brazier', 1150, 250, 1]] },

    /* ------------------------------------- WORLD 5 · DARK CITADEL ------------------------------------- */
    { n: 'Citadel Gates', d: 'The black walls loom. The enemy\'s elite march forth along a great wave of road.', w: 14, g: 580,
      tr: [-40, 170, 220, 190, 330, 520, 450, 545, 560, 300, 660, 240, 770, 300, 880, 540, 1000, 550, 1110, 330, 1235, 305],
      water: [],
      r: [['knight', 1, 3], ['skeleton', 1, 3], ['wraith', 3, 2.5], ['bat', 2, 2], ['brute', 5, 2], ['shaman', 4, 1.5], ['golem', 8, 1.2]],
      props: [['wall', 120, 640, 1, { len: 120, a: 0 }], ['pillar', 90, 330, 1.3], ['statue', 640, 130, 1.1], ['brazier', 600, 640, 1], ['brazier', 700, 640, 1], ['deadtree', 1190, 150, 1.2], ['crystal', 1200, 640, 1.2], ['banner', 1200, 240, 1]] },
    { n: 'Courtyard of Bones', d: 'Three bone-strewn avenues converge on the keep\'s inner court.', w: 15, g: 600,
      br: [[-40, 380, 150, 390, 330, 370, 450, 380], [400, -30, 420, 140, 470, 240, 510, 310], [400, 750, 420, 620, 470, 520, 510, 450]],
      tr: [540, 380, 660, 350, 790, 410, 910, 370, 1060, 385, 1235, 380],
      water: [],
      r: [['skeleton', 1, 4], ['knight', 2, 2.5], ['wraith', 3, 2.5], ['shaman', 4, 2], ['imp', 4, 2], ['golem', 7, 1.5], ['brute', 6, 1.5]],
      props: [['tomb', 1130, 220, 1.1], ['tomb', 1160, 560, 1.1], ['statue', 1200, 390, 1.2], ['bones', 90, 200, 1.2], ['bones', 90, 590, 1.1], ['brazier', 960, 440, 1], ['crystal', 700, 640, 1.2], ['wall', 1090, 380, 1, { len: 100, a: 1.57 }]] },
    { n: 'Shattered Halls', d: 'Crenellated corridors of a ruined hall force enemies into pockets of death.', w: 15, g: 610,
      tr: [-40, 560, 160, 560, 160, 400, 340, 400, 340, 560, 520, 560, 520, 400, 700, 400, 700, 560, 880, 560, 880, 260, 1060, 260, 1060, 420, 1235, 420],
      water: [],
      r: [['wraith', 1, 3], ['knight', 2, 3], ['skeleton', 1, 3], ['golem', 5, 2], ['imp', 3, 2.5], ['shaman', 4, 2], ['brute', 6, 2]],
      props: [['ruins', 300, 200, 1.2], ['ruins', 700, 190, 1.2], ['wall', 500, 300, 1, { len: 140, a: 0 }], ['pillar', 100, 140, 1.3], ['statue', 1000, 140, 1.1], ['crystal', 1190, 620, 1.2], ['bones', 940, 640, 1], ['brazier', 130, 330, 1]] },
    { n: 'Bridge of Sorrow', d: 'A long diagonal causeway over the abyss. Few plots, many foes.', w: 16, g: 620,
      rivers: [{ p: [120, 600, 380, 500, 640, 380, 900, 260, 1090, 185], w: 170, kind: 'chasm' }],
      tr: [-40, 650, 150, 590, 380, 500, 640, 380, 900, 260, 1080, 200, 1150, 250, 1235, 320],
      water: [], sl: 9,
      r: [['knight', 1, 3], ['wraith', 2, 3], ['golem', 4, 2], ['imp', 2, 3], ['brute', 5, 2], ['skeleton', 1, 3], ['shaman', 4, 2], ['lavaslime', 6, 1.5]],
      props: [['statue', 90, 150, 1.2], ['statue', 1180, 620, 1.2], ['pillar', 640, 140, 1.3], ['brazier', 380, 140, 1], ['brazier', 900, 640, 1], ['ruins', 300, 330, 1.2], ['crystal', 800, 560, 1.2], ['banner', 1160, 500, 1]] },
    { n: 'Ignaroth\'s Lair', d: 'FINAL BOSS — three roads climb to the Ember Wyrm\'s throne, then race for the east gate.', w: 16, g: 700, boss: 'dragon',
      br: [[-40, 300, 250, 320, 430, 420, 540, 470], [1100, 750, 1050, 620, 900, 520, 740, 470], [640, 750, 640, 640, 640, 560, 640, 500]],
      tr: [640, 465, 650, 400, 580, 330, 660, 260, 780, 215, 930, 190, 1090, 200, 1235, 235],
      water: [{ x: 250, y: 580, rx: 90, ry: 50 }, { x: 1170, y: 470, rx: 70, ry: 40 }],
      r: [['knight', 1, 3], ['skeleton', 1, 3], ['wraith', 2, 3], ['imp', 2, 3], ['golem', 5, 2], ['brute', 4, 2], ['shaman', 3, 2], ['lavaslime', 6, 2]],
      props: [['statue', 480, 190, 1.2], ['statue', 800, 190, 1.2], ['fissure', 150, 160, 1.2], ['fissure', 1130, 160, 1.2], ['obelisk', 90, 480, 1.2], ['obelisk', 1190, 480, 1.2], ['bones', 640, 650, 1.4], ['banner', 560, 150, 1], ['banner', 720, 150, 1], ['brazier', 600, 230, 1], ['brazier', 690, 230, 1]] }
  ];

  /* ---------------------------------------------------------------- helpers */
  function catmull(P, step) {
    var out = [], n = P.length, i, t;
    for (i = 0; i < n - 1; i++) {
      var p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(n - 1, i + 2)], seg = Math.hypot(p2.x - p1.x, p2.y - p1.y), m = Math.max(2, Math.ceil(seg / step));
      for (t = 0; t < m; t++) { var u = t / m, u2 = u * u, u3 = u2 * u;
        out.push({ x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * u + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * u2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * u3),
                   y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * u + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * u2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * u3) }); }
    }
    out.push(P[n - 1]); return out;
  }
  function minDist(p, arr) { var m = 1e9; for (var i = 0; i < arr.length; i++) { var d = Math.hypot(arr[i].x - p.x, arr[i].y - p.y); if (d < m) m = d; } return m; }
  function placeSlots(paths, count, rivers, waters, gates) {
    var samples = [], cover = [], i, j;
    paths.forEach(function (p) { catmull(p, 14).forEach(function (s) { samples.push(s); cover.push(1); }); });
    var cand = [];
    paths.forEach(function (p) {
      var c = catmull(p, 20);
      for (i = 1; i < c.length - 1; i++) {
        var dx = c[i + 1].x - c[i - 1].x, dy = c[i + 1].y - c[i - 1].y, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
        [66, 88, 112, 136, 160].forEach(function (off) { [-1, 1].forEach(function (s) { cand.push({ x: Math.round(c[i].x + nx * off * s), y: Math.round(c[i].y + ny * off * s) }); }); });
      }
    });
    cand = cand.filter(function (q) {
      if (q.x < 75 || q.x > 1205 || q.y < 95 || q.y > 635) return false;      // safe bounds: x∈[75,W-75], y∈[95,H-85] (clear of the HUD bars)
      if (q.x < 230 && q.y > 560) return false;                         // spell buttons
      if (q.x > 1040 && q.y > 600) return false;                        // call-wave button
      for (var k = 0; k < samples.length; k++) if (Math.hypot(samples[k].x - q.x, samples[k].y - q.y) < PATH_W / 2 + 40) return false;   // ≥63px from the road centreline (rule: ≥45)
      for (k = 0; k < gates.length; k++) if (Math.hypot(gates[k].x - q.x, gates[k].y - q.y) < 95) return false;
      for (k = 0; k < rivers.length; k++) if (minDist(q, rivers[k].s) < rivers[k].w / 2 + 18) return false;
      for (k = 0; k < waters.length; k++) { var w = waters[k]; if (Math.pow((q.x - w.x) / (w.rx + 26), 2) + Math.pow((q.y - w.y) / (w.ry + 22), 2) < 1) return false; }
      return true;
    });
    var chosen = [];
    while (chosen.length < count && cand.length) {
      var best = -1, bs = -1;
      for (i = 0; i < cand.length; i++) {
        var sc = 0; for (j = 0; j < samples.length; j++) if (Math.hypot(samples[j].x - cand[i].x, (samples[j].y - cand[i].y) / 0.78) < 175) sc += cover[j];
        if (sc > bs) { bs = sc; best = i; }
      }
      if (best < 0 || bs <= 0) break;
      var pick = cand[best]; chosen.push(pick);
      for (j = 0; j < samples.length; j++) if (Math.hypot(samples[j].x - pick.x, (samples[j].y - pick.y) / 0.78) < 175) cover[j] *= 0.45;
      cand = cand.filter(function (q) { return Math.hypot(q.x - pick.x, q.y - pick.y) >= 92; });      // plots ≥75px apart (92 used)
    }
    return chosen.sort(function (a, b) { return a.x - b.x; });
  }
  /* runtime spatial validation: every prop (trees, rocks, buildings, banners, walls…) must keep ≥80px from every build plot, ≥60px from the road,
     ≥105px from any gate (start or end), ≥45px from other props and ≥45px inside the screen / HUD bars. Tall props are tested at their base AND at
     the canopy / roof line, so a treetop can never cover a plot, the road or a gate. A prop that breaks a rule is nudged outward before being dropped. */
  var PROP_H = { oak: 46, pine: 58, palm: 52, deadtree: 46, statue: 42, pillar: 46, obelisk: 52, tomb: 26, ruins: 40, tent: 30, catapult: 36, crystal: 28, snowman: 30, banner: 44, well: 24, hay: 20, lavarock: 30, brazier: 28, mushroom: 36, fissure: 6, bones: 8, flowers: 6, rock: 18, bush: 20, wall: 22, cactus: 38 };
  function propProbes(d) {
    var sc = d.s || 1, h = (PROP_H[d.t] || 28) * sc, out = [{ x: d.x, y: d.y }, { x: d.x, y: d.y - h * 0.55 }, { x: d.x, y: d.y - h }];
    if (d.len) { var a = d.a || 0, hl = d.len / 2; out.push({ x: d.x + Math.cos(a) * hl, y: d.y + Math.sin(a) * hl }, { x: d.x - Math.cos(a) * hl, y: d.y - Math.sin(a) * hl }); }
    return out;
  }
  function propOK(d, lv, roadS, gates, kept) {
    if (d.x < 45 || d.x > 1235 || d.y < 85 || d.y > 675) return false;
    var k, m, P = propProbes(d);
    for (m = 0; m < P.length; m++) {
      var q = P[m];
      for (k = 0; k < lv.slots.length; k++) if (Math.hypot(lv.slots[k].x - q.x, lv.slots[k].y - q.y) < 80) return false;
      for (k = 0; k < roadS.length; k++) if (Math.hypot(roadS[k].x - q.x, roadS[k].y - q.y) < 60) return false;
      for (k = 0; k < gates.length; k++) if (Math.hypot(gates[k].x - q.x, gates[k].y - q.y) < 105) return false;
    }
    for (k = 0; k < kept.length; k++) if (Math.hypot(kept[k].x - d.x, kept[k].y - d.y) < 45) return false;
    for (k = 0; k < lv.rivers.length; k++) if (minDist(d, lv.rivers[k].s) < lv.rivers[k].w / 2 + 24) return false;
    for (k = 0; k < lv.water.length; k++) { var w = lv.water[k]; var hw = 26 * (d.s || 1); if (Math.pow((d.x - w.x) / (w.rx + 14 + hw), 2) + Math.pow((d.y - w.y) / (w.ry + 12 + hw * 0.6), 2) < 1) return false; }
    return true;
  }
  function sanitizeDecor(list, lv, roadS, gates) {
    var kept = [];
    list.forEach(function (d) {
      var ox = d.x, oy = d.y, r, a, placed = propOK(d, lv, roadS, gates, kept);
      for (r = 14; !placed && r <= 126; r += 14) for (a = 0; a < 8 && !placed; a++) { d.x = Math.round(ox + Math.cos(a * 0.785 + r) * r); d.y = Math.round(oy + Math.sin(a * 0.785 + r) * r); placed = propOK(d, lv, roadS, gates, kept); }
      if (placed) kept.push(d);
    });
    return kept;
  }
  /* wherever a road runs over a river, return the stretch of road (padded) so the renderer can lay a bridge deck on it */
  function findBridges(paths, rivers) {
    var out = [];
    paths.forEach(function (p) {
      var s = catmull(p, 6);
      rivers.forEach(function (r) {
        var half = r.w / 2 + 4, run = null, i;
        function flush(endIdx) {
          if (!run) return; var a = Math.max(0, run - 5), b = Math.min(s.length - 1, endIdx + 5), seg = s.slice(a, b + 1), mid = seg[seg.length >> 1];
          if (!out.some(function (o) { return Math.hypot(o.mx - mid.x, o.my - mid.y) < 40; })) out.push({ pts: seg, mx: mid.x, my: mid.y });
          run = null;
        }
        for (i = 0; i < s.length; i++) { if (minDist(s[i], r.s) < half) { if (run === null) run = i; } else if (run !== null) flush(i - 1); }
        if (run !== null) flush(s.length - 1);
      });
    });
    return out.map(function (o) { return { pts: o.pts }; });
  }

  /* wave script generator: budget grows each wave; rosters unlock by wave; last wave = finale (+ boss) */
  function buildWaves(raw, paths) {
    var E = CFG().ENEMIES, waves = [], n = raw.w, w, np = paths.length, rngS = 17 + raw.id * 31;
    function rnd() { rngS = (rngS * 1664525 + 1013904223) >>> 0; return rngS / 4294967296; }
    var baseBudget = 38 + raw.world * 16 + raw.id * 1.4;
    for (w = 0; w < n; w++) {
      var finale = w === n - 1, budget = baseBudget * (1 + w * 0.34 + (finale ? 0.35 : 0)), avail = raw.r.filter(function (e) { return e[1] <= w + 1; });
      var groups = [], delay = 0, g = 0, tw = 0; avail.forEach(function (a) { tw += a[2] * (a[1] === w + 1 ? 1.8 : 1); });
      var pool = avail.slice().sort(function (a, b) { return b[1] - a[1]; }), parts = Math.min(avail.length, 2 + Math.floor(w / 3));
      var picked = []; avail.forEach(function (a) { if (a[1] === w + 1) picked.push(a); });               // newly unlocked foe always features
      while (picked.length < parts) { var r = rnd() * tw, acc = 0, k; for (k = 0; k < avail.length; k++) { acc += avail[k][2]; if (r <= acc) break; } var cand = avail[Math.min(k, avail.length - 1)]; if (picked.indexOf(cand) < 0) picked.push(cand); else if (picked.length >= avail.length) break; }
      var shareTotal = 0; picked.forEach(function (a) { shareTotal += a[2]; });
      picked.forEach(function (a, idx) {
        var def = E[a[0]], count = Math.max(2, Math.min(36, Math.round(budget * (a[2] / shareTotal) / Math.max(4, def.gold * 0.9))));
        if (def.hp > 400) count = Math.max(1, Math.round(count * 0.45));
        var interval = Math.max(0.35, Math.min(1.6, 62 / def.speed * 0.42 + 0.2));
        if (np > 1) { var per = Math.ceil(count / np); for (var pi = 0; pi < np; pi++) groups.push({ type: a[0], count: Math.max(1, Math.min(per, count - pi * per) || 1), interval: interval * 1.15, delay: delay + pi * 0.9, path: pi }); }
        else groups.push({ type: a[0], count: count, interval: interval, delay: delay, path: 0 });
        delay += count * interval / (np > 1 ? np : 1) + 1.6 + idx * 0.4;
      });
      var wave = { groups: groups, flyers: groups.some(function (q) { return E[q.type].flying; }) };
      if (finale && raw.boss) wave.boss = { type: raw.boss, delay: Math.max(4, delay * 0.55) };
      waves.push(wave);
    }
    return waves;
  }

  /* ------------------------------------------------------------ public API */
  var WORLD_BIOMES = ['grassland', 'autumn', 'tundra', 'volcano', 'citadel'];
  var LEVELS = RAW.map(function (r, i) {
    var world = Math.floor(i / 5) + 1;
    return { id: i + 1, world: world, biome: WORLD_BIOMES[world - 1], name: r.n, desc: r.d, boss: r.boss || null, waveCount: r.w, isBoss: !!r.boss,
             map: { x: 7 + i * 3.55 + (i % 5 === 4 ? 0.6 : 0), y: 54 + Math.sin(i * 0.78) * 27 - (i % 2 ? 3 : 0) } };
  });
  var cache = {};
  function buildPaths(raw) {                       // each entrance branch + the shared trunk ⇒ every road ends on the SAME last waypoint
    var trunk = pts(raw.tr);
    if (!raw.br) return [trunk];
    return raw.br.map(function (b) { return pts(b).concat(trunk); });
  }
  function getLevel(id) {
    if (cache[id]) return cache[id];
    var raw = RAW[id - 1], sum = LEVELS[id - 1]; if (!raw) return null;
    raw.id = id; raw.world = sum.world;
    var paths = buildPaths(raw), lv = {}, k; for (k in sum) lv[k] = sum[k];
    lv.seed = id * 7919 + 11; lv.paths = paths; lv.startGold = raw.g;
    lv.rivers = (raw.rivers || []).map(function (r) { return { pts: pts(r.p), w: r.w, kind: r.kind || null, s: catmull(pts(r.p), 10) }; });
    lv.water = (raw.water || []).map(function (w) { return { x: w.x, y: w.y, rx: w.rx, ry: w.ry, ice: !!w.ice }; });
    lv.bridges = findBridges(paths, lv.rivers);
    var n = raw.sl || Math.min(15, 8 + Math.floor((id - 1) / 4) + (paths.length > 1 ? 2 : 0));
    var last = paths[0][paths[0].length - 1], prev = paths[0][paths[0].length - 2], gdx = last.x - prev.x, gdy = last.y - prev.y;
    /* ONE upright end gate; its arch faces the incoming road: left / right (road runs mostly sideways) or front (road runs mostly vertically) */
    lv.gate = { x: last.x, y: last.y, dir: Math.abs(gdx) >= 0.6 * Math.abs(gdy) ? (gdx >= 0 ? 'left' : 'right') : 'front' };
    var gates = [lv.gate].concat(paths.map(function (p) { return p[0]; }));
    lv.slots = placeSlots(paths, n, lv.rivers, lv.water, gates);
    var roadS = []; paths.forEach(function (p) { roadS = roadS.concat(catmull(p, 6)); });
    lv.decor = sanitizeDecor(raw.props.map(function (p) { var d = { t: p[0], x: p[1], y: p[2], s: p[3] }, e = p[4], q; if (e) for (q in e) d[q] = e[q]; return d; }), lv, roadS, gates);
    lv.scatter = true;
    lv.waves = buildWaves(raw, paths);
    return cache[id] = lv;
  }

  KTD.LEVELS = LEVELS; KTD.getLevel = getLevel; KTD.PATH_W = PATH_W; KTD.catmull = catmull;
})();
