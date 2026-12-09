(function () {
  'use strict';
  const ME = '2', isActive = () => document.body.dataset.players === '2';
  const canvas = document.getElementById('game2'), ctx = canvas.getContext('2d'), hud = document.getElementById('hud2');
  const resultsEl = document.getElementById('multi-results');
  const resultsTitleEl = document.getElementById('results-title');
  const resultsMetaEl = document.getElementById('results-meta');
  const resultsTheadEl = document.getElementById('results-thead');
  const resultsTbodyEl = document.getElementById('results-tbody');
  const resultsReplayBtn = document.getElementById('results-replay');
  const resultsResetBtn = document.getElementById('results-reset');
  const clockEl = document.getElementById('clock');
  const speedReadoutEl = document.getElementById('multi-speed-readout');
  const survivalPillEl = document.getElementById('multi-survival-pill');
  const survivalLabelEl = document.getElementById('multi-survival-label');
  const survivalFillEl = document.getElementById('multi-survival-fill');
  const shrinkBadgeEl = document.getElementById('multi-shrink-badge');
  const multiPlayersEl = document.getElementById('multi-players');
  const setupEl = document.getElementById('multi-setup');
  const modeBtns = Array.from(setupEl.querySelectorAll('[data-mmode]'));
  const humanBtns = Array.from(setupEl.querySelectorAll('[data-humans]'));
  const aiDecBtn = document.getElementById('ai-dec');
  const aiIncBtn = document.getElementById('ai-inc');
  const aiCountEl = document.getElementById('ai-count');
  const obsSlider = document.getElementById('multi-obs');
  const obsValEl = document.getElementById('multi-obs-val');
  const setupTimedEl = document.getElementById('setup-timed');
  const setupSurvivalEl = document.getElementById('setup-survival');
  const timeSlider = document.getElementById('multi-time');
  const timeNumInput = document.getElementById('multi-time-num');
  const decayBtns = Array.from(setupEl.querySelectorAll('[data-decay]'));
  const pauseBtn2 = document.getElementById('pause-multi');
  const resetBtn2 = document.getElementById('reset-multi');
  const speedBtn = document.getElementById('speed-multi');
  const multiActSep = document.getElementById('multi-act-sep');
  const labBtn2 = document.getElementById('lab-button2');

  const cellLimit = 18, initialMargin = innerWidth < 600 ? 16 : 24;
  const cols = Math.max(18, Math.floor(Math.min(1100,innerWidth-2*initialMargin)/cellLimit));
  const rows = Math.max(18, Math.floor(Math.min(660,innerHeight-94)/cellLimit));
  const palette = { background:'#090909', board:'#0d0d0d', white:'#f2f0e9', yellow:'#f2d34f', orange:'#d97757' };
  const MAX_SNAKES = 12, MAX_OBS = 40;
  const COLORS = [
    '#f2f0e9', '#d97757', '#7aa6c2', '#8fb573', '#c98bb9', '#d4b26a',
    '#6fb8ad', '#d16c78', '#9c96d4', '#b5a886', '#7294cf', '#a6c48a'
  ];
  const AI_TIERS = ['easy', 'medium', 'hard', 'optimal'];
  const TIER_LABEL = { easy:'Novice', medium:'Skilled', hard:'Master', optimal:'Optimal' };
  const TIER_TIP = {
    easy:    'Novice · Casual human beginner (clear immediate sight, greedy nearest-apple tunnel vision, short 6–11 cell lookahead, misses opponent side cut-offs & occasionally turns late on open straights).',
    medium:  'Skilled · Solid human player (real-time sight, length-scaled pocket & tail check, Manhattan eyeball opponent races, FFA crowd avoidance, watches opponent forward lanes & close-range turns).',
    hard:    'Master · Sharp competitive player (exact Voronoi + 2-food clusters, Timed 0:00 clock horizon, expiring-border awareness, length-scaled post-move tail-safe & chamber-split checks, safe shield landing & 2-step sprint reading).',
    optimal: 'Optimal · Pure optimal Apex engine (zero variance: survival-first economics, sprint- & food-aware release grids, anti-wall-pin defense, alcove trap & respawn-ghost awareness, 3-food Bellman tours, 3–5 ply Alpha-Beta & winning checkmate trades).'
  };
  const CONFIG_STORAGE = 'snake-multi-config-v1';
  const START_SPEED = 10, MAX_SPEED = 14;
  const MIN_MINUTES = 1, MAX_MINUTES = 60, DEFAULT_MINUTES = 3;
  const DECAY_PRESETS = {
    off: null,
    slow:   { grace: 15000, start: 14000, end: 6500, floor: 4200, amount: 1 },
    steady: { grace: 15000, start: 10000, end: 4500, floor: 3500, amount: 1 },
    fast:   { grace: 15000, start: 7000,  end: 3000, floor: 3000, amount: 1 }
  };
  const DECAY_RAMP_MS = 180000;
  const DECAY_MIGRATE = { easy: 'slow', normal: 'steady', hard: 'fast' };
  const SHRINK_START_MS = 30000, SHRINK_INTERVAL_MS = 15000, SHRINK_WARN_MS = 3000, MIN_ARENA = 10;
  const COUNTDOWN_MS = 3000, RESPAWN_MS = 3000, INVULN_MS = 2000;
  const START_LENGTH = 2, GROWTH = 2, FOOD_DELAY = [1800,4200], FOOD_SD_DELAY = [4000,5500];
  const SPRINT_MIN_LEN = 4, SPRINT_BURN_STEPS = 8;
  const SPRINT_P1_CODES = new Set(['ShiftLeft']);
  const SPRINT_P2_CODES = new Set(['AltRight', 'Slash', 'Numpad0']);
  const SPRINT_SOLO_CODES = new Set(['ShiftLeft', 'ShiftRight', 'AltRight']);
  const heldSprintCodes = new Set();
  let touchSprint = false;
  const crashPenalty = len => Math.min(len - START_LENGTH, Math.max(2, Math.floor(len / 10) * 2));
  const OBSTACLE_CLEARANCE = 10, OBSTACLE_MIN_LIFE = 20000, OBSTACLE_MEAN_LIFE = 60000;
  const obstacleShapes = [
    [[[0,0]]],
    [[[0,0],[1,0]], [[0,0],[0,1]]],
    [[[0,0],[1,0],[2,0]], [[0,0],[0,1],[0,2]],
      [[0,0],[1,0],[0,1]], [[0,0],[1,0],[1,1]],
      [[0,0],[0,1],[1,1]], [[1,0],[0,1],[1,1]]]
  ];
  const vectors = { up:[0,-1], down:[0,1], left:[-1,0], right:[1,0] };
  const wasdMap = { KeyW:'up', KeyA:'left', KeyS:'down', KeyD:'right' };
  const arrowMap = { ArrowUp:'up', ArrowLeft:'left', ArrowDown:'down', ArrowRight:'right' };
  const sameCell = (a,b) => a.x===b.x && a.y===b.y;
  const cellKey = (x,y) => x+','+y;
  const randomBetween = (a,b) => a + Math.random() * (b - a);
  const reducedMotion = !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const occGrid = new Uint8Array(cols * rows);
  const adjGrid = new Uint8Array(cols * rows);

  const isHumanRole = r => r === 'human-wasd' || r === 'human-arrows';
  const roleLabel = r => r === 'human-wasd' ? (humanCount === 1 ? 'WASD / Arrows' : 'WASD') : (r === 'human-arrows' ? 'Arrows' : ('AI · ' + (TIER_LABEL[r] || 'Optimal')));
  const playerShortName = i => isHumanRole(roster[i]) ? ('P' + (i + 1)) : ('AI ' + (i - humanCount + 1));
  const playerFullName = i => isHumanRole(roster[i]) ? ('Player ' + (i + 1)) : ('AI ' + (i - humanCount + 1) + ' (' + (TIER_LABEL[roster[i]] || 'Optimal') + ')');

  let multiMode = 'timed'; // 'timed' | 'survival'
  let humanCount = 1;
  let aiTiers = ['optimal'];
  let obstacleCount = 0;
  let matchMinutes = DEFAULT_MINUTES;
  let decayTier = 'steady'; // 'off' | 'slow' | 'steady' | 'fast'
  try {
    const saved = JSON.parse(localStorage.getItem(CONFIG_STORAGE));
    if (saved && Number.isInteger(saved.humans) && saved.humans >= 0 && saved.humans <= 2 && Array.isArray(saved.aiTiers)) {
      const cleanTiers = saved.aiTiers.filter(t => AI_TIERS.includes(t)).slice(0, MAX_SNAKES - saved.humans);
      if (saved.humans + cleanTiers.length >= 2) {
        humanCount = saved.humans;
        aiTiers = cleanTiers;
      }
      if (Number.isInteger(saved.obstacles) && saved.obstacles >= 0 && saved.obstacles <= MAX_OBS) {
        obstacleCount = saved.obstacles;
      }
      if (Number.isInteger(saved.minutes) && saved.minutes >= MIN_MINUTES) {
        matchMinutes = Math.min(MAX_MINUTES, saved.minutes);
      }
      if (saved.mode === 'timed' || saved.mode === 'survival') multiMode = saved.mode;
      const mappedDecay = DECAY_MIGRATE[saved.decay] || saved.decay;
      if (mappedDecay in DECAY_PRESETS) decayTier = mappedDecay;
    }
  } catch (_) {}
  const matchDurationMs = () => matchMinutes * 60000;
  const isSurvival = () => multiMode === 'survival';
  const maxShrinkX = () => Math.max(0, Math.floor((cols - MIN_ARENA) / 2));
  const maxShrinkY = () => Math.max(0, Math.floor((rows - MIN_ARENA) / 2));

  let roster = [];
  function syncRoster() {
    const minAI = Math.max(0, 2 - humanCount);
    const maxAI = MAX_SNAKES - humanCount;
    while (aiTiers.length < minAI) aiTiers.push(AI_TIERS[(aiTiers.length + 3) % 4]);
    if (aiTiers.length > maxAI) aiTiers.length = maxAI;
    roster = [];
    if (humanCount >= 1) roster.push('human-wasd');
    if (humanCount >= 2) roster.push('human-arrows');
    for (const t of aiTiers) roster.push(t);
  }
  function saveConfig() {
    try {
      localStorage.setItem(CONFIG_STORAGE, JSON.stringify({
        mode: multiMode, humans: humanCount, aiTiers, obstacles: obstacleCount,
        minutes: matchMinutes, decay: decayTier
      }));
    } catch (_) {}
  }
  syncRoster();

  const aiSpeeds = [1, 2, 5, 15];
  let multiSpeedIdx = 0;
  const allAI = () => roster.every(r => !isHumanRole(r));
  const isFastSim = () => allAI() && aiSpeeds[multiSpeedIdx] > 2;
  let lastAIDebugs = [], lastBoardVoronoi = null;

  let players = [], foods = [], obstacles = [], state = 'ready', timeLeft = matchDurationMs(), countdownLeft = COUNTDOWN_MS;
  let lastCountSecond = 0, accumulator = 0, lastFrame = 0, resultText = '', winnerColor = palette.white, geometry;
  let nextFoodIn = 0, matchTime = 0, nextObstacle = Infinity;
  let obstaclesEstablished = false, obstaclesChangedDuringGrowth = false;
  let decayPhase = 'off', decayLeft = 0, decayPulseMs = 0, shrinkX = 0, shrinkY = 0, shrinkLeft = 0, lastShrinkWarnSec = 0, shrinkFlashMs = 0, suddenDeathStart = -1, nextOutRank = 0, eventSeq = 0;
  let shrinkAnimFromX = 0, shrinkAnimFromY = 0, shrinkAnimMs = 0;
  const SHRINK_ANIM_DUR = 240;
  let uiCards = [];

  const liveBounds = () => ({ minX: shrinkX, maxX: cols - 1 - shrinkX, minY: shrinkY, maxY: rows - 1 - shrinkY });
  const inLiveBounds = (x, y) => x >= shrinkX && x <= cols - 1 - shrinkX && y >= shrinkY && y <= rows - 1 - shrinkY;
  const canShrinkMore = () => isSurvival() && (shrinkX < maxShrinkX() || shrinkY < maxShrinkY());
  const nextShrinkDelta = () => {
    const remX = Math.max(0, maxShrinkX() - shrinkX), remY = Math.max(0, maxShrinkY() - shrinkY);
    const dy = remY > 0 ? 1 : 0;
    const dx = remX > 0 ? (remX > remY ? Math.min(2, remX) : 1) : 0;
    return { dx, dy };
  };
  const isShrinkWarning = () => canShrinkMore() && shrinkLeft > 0 && shrinkLeft <= SHRINK_WARN_MS;
  const isSuddenDeath = () => isSurvival() && suddenDeathStart >= 0;
  function currentDecayCfg() {
    if (!isSurvival()) return null;
    const base = DECAY_PRESETS[decayTier];
    const inSD = suddenDeathStart >= 0;
    const sdSec = inSD ? Math.max(0, (matchTime - suddenDeathStart) / 1000) : 0;
    if (base) {
      const elapsedActive = Math.max(0, matchTime - base.grace);
      const frac = Math.min(1, elapsedActive / DECAY_RAMP_MS);
      let interval = base.start + (base.end - base.start) * frac;
      if (inSD && base.floor < interval) {
        const sdFrac = Math.min(1, sdSec / 60);
        interval = Math.max(base.floor, interval + (base.floor - interval) * sdFrac);
      }
      return { grace: base.grace, interval: Math.max(base.floor, Math.round(interval)), amount: base.amount };
    }
    if (inSD) {
      const sdFrac = Math.min(1, sdSec / 90);
      const interval = Math.round(6000 + (3500 - 6000) * sdFrac);
      return { grace: 0, interval: Math.max(3500, interval), amount: 1 };
    }
    return null;
  }

  // Speed ramps steadily from 10 to 14 cells/s: across configured duration in Timed, or over 3 minutes in Survival
  const currentSpeed = () => {
    if (isSurvival()) {
      return Math.min(MAX_SPEED, START_SPEED + Math.floor((matchTime / 180000) * (MAX_SPEED - START_SPEED + 1)));
    }
    const total = matchDurationMs();
    return Math.min(MAX_SPEED, START_SPEED + Math.floor(((total - timeLeft) / total) * (MAX_SPEED - START_SPEED + 1)));
  };
  const stepInterval = () => 1000 / currentSpeed();

  const preferences = { music:true, sound:true, volume:.35 };
  try {
    const stored = JSON.parse(localStorage.getItem('snake-audio-v1'));
    if (stored && typeof stored === 'object') {
      if (typeof stored.music === 'boolean') preferences.music = stored.music;
      if (typeof stored.sound === 'boolean') preferences.sound = stored.sound;
      if (typeof stored.volume === 'number' && Number.isFinite(stored.volume))
        preferences.volume = Math.max(0, Math.min(1, stored.volume));
    }
  } catch (_) {}
  const musicTempo = () => {
    const longest = Math.max(START_LENGTH,...players.map(p => p.alive ? p.body.length : p.nextLength));
    return 88+64*(1-Math.exp(-(longest-START_LENGTH)/35))+(state==='running' && timeLeft<=15000 ? 10 : 0);
  };

  const aiLabEl = document.getElementById('ai-lab');
  const audio = window.SnakeShared.createAudioEngine({
    getPrefs: () => preferences,
    shouldPlay: () => isActive() && state === 'running',
    getTempo: musicTempo,
    isFastSim
  });
  let pausedPhase = 'running', resumeAfterSettings = false, resumeAfterHelp = false;
  const activePlay = () => state === 'running' || state === 'countdown';
  function setState(value) {
    if (value === 'paused' && activePlay()) pausedPhase = state;
    state = value;
    if (value !== 'over') resultsEl.hidden = true;
    audio.sync();
  }
  function togglePause() {
    if (activePlay()) setState('paused');
    else if (state === 'paused') setState(pausedPhase);
  }
  function clearSprintInputs() { heldSprintCodes.clear(); touchSprint = false; }
  function humanWantsSprint(slotIdx) {
    const role = roster[slotIdx];
    if (!isHumanRole(role)) return false;
    if (padSprintSeats.has(slotIdx)) return true;
    if (humanCount === 1) {
      if (touchSprint) return true;
      for (const c of heldSprintCodes) if (SPRINT_SOLO_CODES.has(c)) return true;
      return false;
    }
    if (role === 'human-wasd') {
      if (touchSprint) return true;
      for (const c of heldSprintCodes) if (SPRINT_P1_CODES.has(c)) return true;
      return false;
    }
    for (const c of heldSprintCodes) if (SPRINT_P2_CODES.has(c)) return true;
    return false;
  }
  function autoPause() {
    clearSprintInputs();
    if (!isActive()) return;
    resumeAfterSettings = false; resumeAfterHelp = false;
    if (activePlay()) setState('paused');
    audio.sync();
  }

  function canEditRoster() { return state === 'ready' || state === 'over'; }

  function buildMultiCards() {
    const N = roster.length;
    const gridCols = N <= 6 ? N : Math.ceil(N / 2);
    multiPlayersEl.style.setProperty('--cols', String(gridCols));
    multiPlayersEl.dataset.density = N <= 4 ? 'spacious' : (N <= 6 ? 'medium' : 'compact');
    multiPlayersEl.innerHTML = '';
    uiCards = roster.map((role, i) => {
      const color = COLORS[i % COLORS.length];
      const card = document.createElement('div');
      card.className = 'm-card';
      card.style.setProperty('--snake-color', color);
      const meta = document.createElement('div');
      meta.className = 'm-meta';
      const head = document.createElement('div');
      head.className = 'm-head';
      const nameSpan = document.createElement('span');
      nameSpan.className = 'm-name';
      let tierBtn = null;
      if (isHumanRole(role)) {
        nameSpan.textContent = 'P' + (i + 1);
        const roleSpan = document.createElement('span');
        roleSpan.className = 'm-role';
        roleSpan.textContent = roleLabel(role);
        head.append(nameSpan, roleSpan);
      } else {
        const aiIdx = i - humanCount;
        nameSpan.textContent = 'AI ' + (aiIdx + 1);
        tierBtn = document.createElement('button');
        tierBtn.type = 'button';
        tierBtn.className = 'm-tier';
        tierBtn.textContent = TIER_LABEL[role] || 'Optimal';
        tierBtn.dataset.tipTitle = 'AI · ' + (TIER_LABEL[role] || 'Optimal');
        tierBtn.dataset.tip = TIER_TIP[role] || TIER_TIP.optimal;
        tierBtn.dataset.tipMeta = canEditRoster() ? 'Click to cycle Novice / Skilled / Master / Optimal' : '';
        tierBtn.addEventListener('click', () => {
          tierBtn.blur();
          if (!canEditRoster()) return;
          const next = AI_TIERS[(AI_TIERS.indexOf(aiTiers[aiIdx]) + 1) % AI_TIERS.length];
          aiTiers[aiIdx] = next;
          syncRoster(); saveConfig(); reset();
        });
        head.append(nameSpan, tierBtn);
      }
      const status = document.createElement('span');
      status.className = 'm-status';
      meta.append(head, status);
      const right = document.createElement('div');
      right.className = 'm-right';
      const len = document.createElement('output');
      len.className = 'm-len';
      len.textContent = '2';
      right.append(len);
      card.append(meta, right);
      multiPlayersEl.appendChild(card);
      return { card, tierBtn, status, len, statusText:'', statusCls:'', lenText:'', fragile:false, dim:false, out:false, leading:false };
    });
  }

  modeBtns.forEach(btn => btn.addEventListener('click', () => {
    btn.blur();
    if (!canEditRoster()) return;
    multiMode = btn.dataset.mmode === 'survival' ? 'survival' : 'timed';
    saveConfig(); reset();
  }));
  decayBtns.forEach(btn => btn.addEventListener('click', () => {
    btn.blur();
    if (!canEditRoster()) return;
    const d = btn.dataset.decay;
    if (d in DECAY_PRESETS) { decayTier = d; saveConfig(); reset(); }
  }));

  humanBtns.forEach(btn => btn.addEventListener('click', () => {
    btn.blur();
    if (!canEditRoster()) return;
    humanCount = Number(btn.dataset.humans);
    syncRoster(); saveConfig(); reset();
  }));
  aiDecBtn.addEventListener('click', () => {
    aiDecBtn.blur();
    if (!canEditRoster() || aiTiers.length <= Math.max(0, 2 - humanCount)) return;
    aiTiers.pop();
    syncRoster(); saveConfig(); reset();
  });
  aiIncBtn.addEventListener('click', () => {
    aiIncBtn.blur();
    if (!canEditRoster() || humanCount + aiTiers.length >= MAX_SNAKES) return;
    aiTiers.push(AI_TIERS[(aiTiers.length + 3) % 4]);
    syncRoster(); saveConfig(); reset();
  });
  obsSlider.addEventListener('input', () => {
    if (!canEditRoster()) return;
    obstacleCount = Math.max(0, Math.min(MAX_OBS, Number(obsSlider.value) || 0));
    obsValEl.textContent = String(obstacleCount);
    saveConfig();
    if (state === 'over') reset();
    else {
      obstacles = [];
      obstaclesEstablished = false;
      obstaclesChangedDuringGrowth = false;
      nextObstacle = obstacleCount ? 1000 : Infinity;
    }
  });
  obsSlider.addEventListener('change', () => { obsSlider.blur(); });
  obsSlider.addEventListener('pointerup', () => { obsSlider.blur(); });
  function setMatchMinutes(val) {
    if (!canEditRoster()) return;
    const clamped = Math.max(MIN_MINUTES, Math.min(MAX_MINUTES, Math.round(Number(val) || DEFAULT_MINUTES)));
    matchMinutes = clamped;
    timeSlider.value = String(clamped);
    timeNumInput.value = String(clamped);
    saveConfig();
    if (state === 'over') reset();
    else { timeLeft = matchDurationMs(); lastSetupSig = ''; updateHud(); }
  }
  timeSlider.addEventListener('input', () => setMatchMinutes(timeSlider.value));
  timeSlider.addEventListener('change', () => { timeSlider.blur(); });
  timeSlider.addEventListener('pointerup', () => { timeSlider.blur(); });
  timeNumInput.addEventListener('focus', () => { timeNumInput.select(); });
  timeNumInput.addEventListener('input', () => {
    const digits = timeNumInput.value.replace(/\D/g, '');
    if (digits !== timeNumInput.value) timeNumInput.value = digits;
    if (digits) {
      const n = Number(digits);
      if (n >= MIN_MINUTES && n <= MAX_MINUTES) {
        matchMinutes = n;
        timeSlider.value = String(n);
        saveConfig();
        if (state === 'ready') { timeLeft = matchDurationMs(); lastSetupSig = ''; updateHud(); }
      }
    }
  });
  timeNumInput.addEventListener('blur', () => { setMatchMinutes(timeNumInput.value || matchMinutes); });
  timeNumInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); setMatchMinutes(timeNumInput.value || matchMinutes); timeNumInput.blur(); }
    else if (e.key === 'Escape') { e.preventDefault(); timeNumInput.value = String(matchMinutes); timeNumInput.blur(); }
  });
  pauseBtn2.addEventListener('click', () => {
    pauseBtn2.blur();
    audio.unlock();
    togglePause();
  });
  resetBtn2.addEventListener('click', () => {
    resetBtn2.blur();
    resumeAfterSettings = false; resumeAfterHelp = false;
    if (settings.open) settings.close();
    if (help.open) help.close();
    reset();
  });
  speedBtn.addEventListener('click', () => {
    speedBtn.blur();
    multiSpeedIdx = (multiSpeedIdx + 1) % aiSpeeds.length;
    speedBtn.textContent = aiSpeeds[multiSpeedIdx] + '×';
  });
  labBtn2.addEventListener('click', () => { labBtn2.blur(); window.snakeLabState.toggleLab(); });
  resultsReplayBtn.addEventListener('click', () => { resultsReplayBtn.blur(); startOrRestart(); });
  resultsResetBtn.addEventListener('click', () => { resultsResetBtn.blur(); reset(); });

  function makePlayer(id, x, y, dir, role) {
    const tail = { x:x-dir[0], y:y-dir[1] };
    return { id, role, dir, turns:[], body:[{x,y},tail], prevTail:{...tail}, moved:false, alive:true,
      invuln:0, respawnIn:0, plan:null, ghost:null, crashPop:null, lastLoss:0, lastReason:'',
      eliminated:false, rank:0, peakLen:START_LENGTH, deaths:0, elimTime:null, elimEvent:0,
      nextLength:START_LENGTH, intent:'', latencyMs:0,
      movePhase:0, sprinting:false, aiSprint:false, sprintBurn:0 };
  }

  function foodBudget() {
    if (isSuddenDeath()) return { min: 0, max: 1, activeN: 1 };
    let activeN = players.length;
    if (isSurvival()) {
      activeN = 0;
      for (let i = 0; i < players.length; i++) if (!players[i].eliminated) activeN++;
      if (activeN < 1) activeN = 1;
    }
    const b = liveBounds();
    const liveArea = Math.max(1, (b.maxX - b.minX + 1) * (b.maxY - b.minY + 1));
    let used = 0;
    for (let i = 0; i < players.length; i++) if (players[i].alive) used += players[i].body.length;
    for (let i = 0; i < obstacles.length; i++) used += obstacles[i].cells.length;
    const openCells = Math.max(0, liveArea - used);
    const snakeMax = activeN <= 2 ? 4 : Math.min(14, activeN + 2);
    const openMax = Math.max(1, Math.floor(openCells / 60));
    const max = Math.max(1, Math.min(snakeMax, openMax));
    const snakeMin = Math.max(1, Math.floor((activeN + 1) / 2));
    const min = Math.max(1, Math.min(snakeMin, Math.ceil(max * 0.55)));
    return { min, max, activeN };
  }
  function foodSpawnChance(count, min, max) {
    if (count >= max) return 0;
    if (count < min) return 1;
    return Math.max(0.15, (max - count) / (max - min + 1));
  }

  function reset() {
    const N = roster.length;
    players = [];
    if (N === 2) {
      const y1 = Math.floor(rows/3), y2 = rows-1-Math.floor(rows/3), off = Math.floor(cols*.25);
      players.push(makePlayer(0, off, y1, vectors.right, roster[0]));
      players.push(makePlayer(1, cols-1-off, y2, vectors.left, roster[1]));
    } else {
      const used = new Set();
      for (let i = 0; i < N; i++) {
        const angle = (i / N) * Math.PI * 2 + Math.PI;
        let sx = Math.max(3, Math.min(cols - 4, Math.round(cols / 2 + Math.cos(angle) * cols * 0.34)));
        let sy = Math.max(3, Math.min(rows - 4, Math.round(rows / 2 + Math.sin(angle) * rows * 0.34)));
        const dir = Math.abs(Math.cos(angle)) >= Math.abs(Math.sin(angle))
          ? (Math.cos(angle) > 0 ? vectors.left : vectors.right)
          : (Math.sin(angle) > 0 ? vectors.up : vectors.down);
        // Spiral outward if two spawns would touch on smaller windows
        const baseX = sx, baseY = sy;
        for (let r = 0; r <= 6; r++) {
          let found = false;
          for (let dy = -r; dy <= r && !found; dy++) {
            for (let dx = -r; dx <= r && !found; dx++) {
              const cx = Math.max(2, Math.min(cols - 3, baseX + dx));
              const cy = Math.max(2, Math.min(rows - 3, baseY + dy));
              const tx = cx - dir[0], ty = cy - dir[1];
              if (!used.has(cellKey(cx, cy)) && !used.has(cellKey(tx, ty))) {
                sx = cx; sy = cy; found = true;
              }
            }
          }
          if (found) break;
        }
        used.add(cellKey(sx, sy)); used.add(cellKey(sx - dir[0], sy - dir[1]));
        players.push(makePlayer(i, sx, sy, dir, roster[i]));
      }
    }
    foods = [];
    obstacles = [];
    obstaclesEstablished = false;
    obstaclesChangedDuringGrowth = false;
    matchTime = 0;
    eventSeq = 0;
    shrinkX = 0; shrinkY = 0;
    shrinkAnimFromX = 0; shrinkAnimFromY = 0; shrinkAnimMs = 0;
    suddenDeathStart = -1;
    shrinkLeft = canShrinkMore() ? SHRINK_START_MS : 0;
    lastShrinkWarnSec = 0;
    shrinkFlashMs = 0;
    const dp = isSurvival() ? DECAY_PRESETS[decayTier] : null;
    decayPhase = dp ? 'grace' : 'off';
    decayLeft = dp ? dp.grace : 0;
    nextOutRank = N;
    const fb0 = foodBudget();
    const initFoods = Math.min(fb0.max, Math.max(fb0.min, Math.round(fb0.activeN * 0.65)));
    for (let k = 0; k < initFoods; k++) spawnFood();
    nextObstacle = obstacleCount ? 1000 : Infinity;
    nextFoodIn = rollFoodDelay();
    timeLeft = matchDurationMs(); countdownLeft = COUNTDOWN_MS; accumulator = 0;
    resultText = ''; winnerColor = palette.white;
    lastAIDebugs = new Array(N).fill(null); lastBoardVoronoi = null; window.snakeLabState.telemetryMulti = null;
    clearSprintInputs();
    audio.resetMusic();
    setState('ready');
    lastSetupSig = '';
    buildMultiCards();
    updateHud();
    resize();
  }

  function effectiveObstacleTarget() {
    if (!obstacleCount) return 0;
    if (shrinkX <= 0 && shrinkY <= 0) return obstacleCount;
    const b = liveBounds();
    const liveArea = Math.max(1, (b.maxX - b.minX + 1) * (b.maxY - b.minY + 1));
    const fullArea = Math.max(1, cols * rows);
    return Math.max(1, Math.round(obstacleCount * liveArea / fullArea));
  }
  function obstacleBand(target) {
    if (target <= 0) return { target: 0, min: 0, max: 0 };
    const margin = target <= 1 ? 0 : (target <= 4 ? 1 : 2);
    return { target, min: Math.max(1, target - margin), max: target + margin };
  }
  function activeObstacles() {
    return obstacles.filter(o => o.expires === Infinity);
  }
  function obstacleRampDelay(target) {
    return randomBetween(.8, 1.2) * 30000 / Math.max(1, target);
  }
  function obstacleRotateDelay(target) {
    return randomBetween(.8, 1.2) * OBSTACLE_MEAN_LIFE / (2 * Math.max(1, target));
  }
  function occupiedForObstacles() {
    occGrid.fill(0);
    const mark = (x, y) => { if (x >= 0 && x < cols && y >= 0 && y < rows) occGrid[y * cols + x] = 1; };
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (p.alive) {
        const b = p.body;
        for (let k = 0; k < b.length; k++) mark(b[k].x, b[k].y);
        const h = b[0];
        if (h && p.dir) {
          for (let d = 1; d <= 4; d++) mark(h.x + p.dir[0] * d, h.y + p.dir[1] * d);
        }
      } else if (p.plan) {
        const b = p.plan.body;
        for (let k = 0; k < b.length; k++) mark(b[k].x, b[k].y);
      }
    }
    for (let i = 0; i < foods.length; i++) mark(foods[i].x, foods[i].y);
    for (let i = 0; i < obstacles.length; i++) {
      const cells = obstacles[i].cells;
      for (let j = 0; j < cells.length; j++) mark(cells[j].x, cells[j].y);
    }
    return occGrid;
  }
  function obstacleNeighbors() {
    adjGrid.fill(0);
    const mark = (x, y) => { if (x >= 0 && x < cols && y >= 0 && y < rows) adjGrid[y * cols + x] = 1; };
    for (let i = 0; i < obstacles.length; i++) {
      const cells = obstacles[i].cells;
      for (let j = 0; j < cells.length; j++) {
        const c = cells[j];
        mark(c.x + 1, c.y); mark(c.x - 1, c.y); mark(c.x, c.y + 1); mark(c.x, c.y - 1);
      }
    }
    return adjGrid;
  }
  function clearOfAllHeads(x, y, minDist = OBSTACLE_CLEARANCE) {
    for (const p of players) {
      if (!p.alive || !p.body.length) continue;
      if (Math.abs(x - p.body[0].x) + Math.abs(y - p.body[0].y) < minDist) return false;
    }
    return true;
  }
  function scanObstacleShape(shape, b, occupied, avoidAdj, minDist) {
    let pick = null, count = 0;
    for (let y = b.minY; y <= b.maxY; y++) {
      for (let x = b.minX; x <= b.maxX; x++) {
        let ok = true;
        for (let k = 0; k < shape.length; k++) {
          const cx = x + shape[k][0], cy = y + shape[k][1];
          if (!inLiveBounds(cx, cy)) { ok = false; break; }
          const idx = cy * cols + cx;
          if (occupied[idx] || (avoidAdj && avoidAdj[idx]) || !clearOfAllHeads(cx, cy, minDist)) {
            ok = false; break;
          }
        }
        if (ok) {
          count++;
          if (Math.random() * count < 1) pick = shape.map(o => ({ x: x + o[0], y: y + o[1] }));
        }
      }
    }
    return pick;
  }
  function chooseObstacleCells() {
    const occupied = occupiedForObstacles();
    const adj = obstacleNeighbors();
    const options = obstacleShapes[Math.floor(Math.random() * obstacleShapes.length)];
    const shape = options[Math.floor(Math.random() * options.length)];
    const b = liveBounds();
    const spanX = Math.max(1, b.maxX - b.minX + 1), spanY = Math.max(1, b.maxY - b.minY + 1);
    for (let attempt = 0; attempt < 32; attempt++) {
      const x = b.minX + Math.floor(Math.random() * spanX), y = b.minY + Math.floor(Math.random() * spanY);
      let ok = true;
      for (let k = 0; k < shape.length; k++) {
        const cx = x + shape[k][0], cy = y + shape[k][1];
        if (!inLiveBounds(cx, cy)) { ok = false; break; }
        const idx = cy * cols + cx;
        if (occupied[idx] || adj[idx] || !clearOfAllHeads(cx, cy, OBSTACLE_CLEARANCE)) { ok = false; break; }
      }
      if (ok) return shape.map(o => ({ x: x + o[0], y: y + o[1] }));
    }
    const single = [[0, 0]];
    for (const minDist of [OBSTACLE_CLEARANCE, 7, 5]) {
      for (const avoidAdj of [adj, null]) {
        const hit = scanObstacleShape(shape, b, occupied, avoidAdj, minDist);
        if (hit) return hit;
        if (shape.length > 1) {
          const hit1 = scanObstacleShape(single, b, occupied, avoidAdj, minDist);
          if (hit1) return hit1;
        }
      }
    }
    return null;
  }
  function addObstacleGroup() {
    const cells = chooseObstacleCells();
    if (!cells) return false;
    obstacles.push({ cells, born: matchTime, expires: Infinity });
    return true;
  }
  function removeObstacleGroup(groups) {
    const o = groups[Math.floor(Math.random() * groups.length)];
    o.expires = matchTime + 350;
  }
  function advanceObstacles() {
    if (obstacles.length) obstacles = obstacles.filter(o => o.expires > matchTime);
    if (!obstacleCount) return;
    if (matchTime < nextObstacle) return;
    const { target, min: obsMin, max: obsMax } = obstacleBand(effectiveObstacleTarget());
    const active = activeObstacles();
    const removable = active.filter(o => matchTime - o.born >= OBSTACLE_MIN_LIFE);
    if (!obstaclesEstablished) {
      nextObstacle = matchTime + obstacleRampDelay(target);
      const removeDuringGrowth = removable.length && active.length > 1 &&
        (!obstaclesChangedDuringGrowth || Math.random() < .15);
      if (removeDuringGrowth) {
        removeObstacleGroup(removable);
        obstaclesChangedDuringGrowth = true;
      } else if (active.length < target) {
        addObstacleGroup();
      }
      if (activeObstacles().length >= target) {
        obstaclesEstablished = true;
        nextObstacle = matchTime + obstacleRotateDelay(target);
      }
      return;
    }
    if (active.length < obsMin) {
      addObstacleGroup();
      nextObstacle = matchTime + randomBetween(350, 650);
      return;
    }
    if (active.length > obsMax) {
      if (removable.length) removeObstacleGroup(removable);
      else if (active.length) {
        let oldest = active[0];
        for (const o of active) if (o.born < oldest.born) oldest = o;
        oldest.expires = matchTime + 350;
      }
      nextObstacle = matchTime + randomBetween(350, 650);
      return;
    }
    nextObstacle = matchTime + obstacleRotateDelay(target);
    if (obsMin === obsMax) {
      if (removable.length && addObstacleGroup()) removeObstacleGroup(removable);
      return;
    }
    let addProb = 0.5;
    if (active.length <= obsMin) addProb = 1;
    else if (active.length >= obsMax) addProb = 0;
    else if (active.length < target) addProb = 0.65;
    else if (active.length > target) addProb = 0.35;
    const add = active.length < obsMax && (addProb >= 1 || !removable.length || Math.random() < addProb);
    if (add) addObstacleGroup();
    else if (active.length > obsMin && removable.length) removeObstacleGroup(removable);
  }

  function startOrRestart() {
    audio.unlock();
    if (state === 'ready') startCountdown();
    else if (state === 'over') { reset(); startCountdown(); }
    else if (activePlay() || state === 'paused') togglePause();
  }
  function startCountdown() { countdownLeft = COUNTDOWN_MS; lastCountSecond = 0; setState('countdown'); }

  function rollFoodDelay() {
    if (isSuddenDeath()) return randomBetween(FOOD_SD_DELAY[0], FOOD_SD_DELAY[1]);
    const { activeN } = foodBudget();
    const scale = (2 / Math.max(2, activeN)) * (START_SPEED / currentSpeed());
    return randomBetween(FOOD_DELAY[0] * scale, FOOD_DELAY[1] * scale);
  }
  function spawnFood() { const f = chooseFood(); if (!f) return false; foods.push(f); return true; }
  function ensureMinFoods() {
    const { min } = foodBudget();
    while (foods.length < min) { if (!spawnFood()) break; }
  }

  function chooseFood() {
    occGrid.fill(0);
    const mark = (x, y) => { if (x >= 0 && x < cols && y >= 0 && y < rows) occGrid[y * cols + x] = 1; };
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      const b = p.alive ? p.body : (p.plan ? p.plan.body : null);
      if (b) for (let k = 0; k < b.length; k++) mark(b[k].x, b[k].y);
    }
    for (let i = 0; i < obstacles.length; i++) {
      const cells = obstacles[i].cells;
      for (let j = 0; j < cells.length; j++) mark(cells[j].x, cells[j].y);
    }
    for (let i = 0; i < foods.length; i++) mark(foods[i].x, foods[i].y);
    const b = liveBounds();
    let pickX = -1, pickY = -1, count = 0;
    for (let y = b.minY; y <= b.maxY; y++) {
      const rowOff = y * cols;
      for (let x = b.minX; x <= b.maxX; x++) {
        if (!occGrid[rowOff + x]) {
          count++;
          if (Math.random() * count < 1) { pickX = x; pickY = y; }
        }
      }
    }
    return count ? { x: pickX, y: pickY } : null;
  }

  function queueDirection(player, name) {
    const p = players[player];
    if (!p || !isHumanRole(p.role)) return;
    const v = vectors[name];
    const previous = p.turns.length ? p.turns[p.turns.length-1] : p.dir;
    if ((v[0]===previous[0] && v[1]===previous[1]) || (v[0]===-previous[0] && v[1]===-previous[1])) return;
    if (p.turns.length < 2) p.turns.push(v);
  }

  function blockedGridFor(p, withHalo = true) {
    const grid = new Uint8Array(cols * rows);
    const mark = (x, y) => { if (x >= 0 && x < cols && y >= 0 && y < rows) grid[y * cols + x] = 1; };
    if (shrinkX > 0 || shrinkY > 0) {
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          if (!inLiveBounds(x, y)) grid[y * cols + x] = 1;
        }
      }
    }
    const ring = c => { for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) mark(c.x + dx, c.y + dy); };
    for (const q of players) {
      if (q === p) continue;
      if (q.alive) {
        if (withHalo) {
          for (const c of q.body) ring(c);
          const qh = q.body[0];
          for (let d = 1; d <= 4; d++) mark(qh.x + q.dir[0] * d, qh.y + q.dir[1] * d);
        } else {
          for (const c of q.body) mark(c.x, c.y);
        }
      } else if (q.plan) {
        for (const c of q.plan.body) withHalo ? ring(c) : mark(c.x, c.y);
      }
    }
    for (const o of obstacles) for (const c of o.cells) mark(c.x, c.y);
    if (withHalo) for (const f of foods) mark(f.x, f.y);
    return grid;
  }
  function isPlanOverlapping(p) {
    if (!p.plan) return true;
    const bare = blockedGridFor(p, false);
    for (const c of p.plan.body) if (bare[c.y * cols + c.x]) return true;
    return false;
  }
  function planRespawn(p) {
    const halo = blockedGridFor(p, true);
    let plan = window.snakePlaceBody(cols, rows, p.nextLength, halo);
    if (!plan) {
      const bare = blockedGridFor(p, false);
      plan = window.snakePlaceBody(cols, rows, p.nextLength, bare);
      if (!plan && p.nextLength > START_LENGTH) {
        let len = p.nextLength;
        while (!plan && len > START_LENGTH) {
          len = Math.max(START_LENGTH, Math.floor(len * 0.7));
          plan = window.snakePlaceBody(cols, rows, len, bare);
        }
        if (plan) p.nextLength = len;
      }
    }
    p.plan = plan;
  }
  function reviveSnake(p) {
    const plan = p.plan;
    p.body = plan.body.map(c => ({...c})); p.dir = plan.direction; p.turns = [];
    p.prevTail = {...p.body[p.body.length-1]}; p.moved = false;
    p.alive = true; p.invuln = INVULN_MS; p.plan = null;
    p.movePhase = 0; p.sprinting = false; p.aiSprint = false; p.sprintBurn = 0;
    audio.revive();
  }
  function dropCorpseFood(body, count) {
    if (count <= 0 || players.length <= 2 || isSuddenDeath()) return 0;
    const { max } = foodBudget();
    const hardCap = max + (max <= 4 ? 1 : 0);
    const room = Math.max(0, hardCap - foods.length);
    if (room <= 0) return 0;
    const capped = Math.min(count, room);
    const taken = new Set();
    for (const q of players) {
      if (q.alive) q.body.forEach(c => taken.add(cellKey(c.x, c.y)));
      else if (q.plan) q.plan.body.forEach(c => taken.add(cellKey(c.x, c.y)));
    }
    obstacles.forEach(o => o.cells.forEach(c => taken.add(cellKey(c.x, c.y))));
    foods.forEach(f => taken.add(cellKey(f.x, f.y)));
    const seen = new Set(), spots = [];
    for (const c of body) {
      if (!inLiveBounds(c.x, c.y)) continue;
      const k = cellKey(c.x, c.y);
      if (seen.has(k) || taken.has(k)) continue;
      seen.add(k);
      spots.push(c);
    }
    if (!spots.length) return 0;
    const n = Math.min(capped, spots.length);
    for (let k = 0; k < n; k++) {
      const idx = n === 1 ? 0 : Math.floor((k * (spots.length - 1)) / (n - 1));
      const c = spots[idx];
      foods.push({ x: c.x, y: c.y, drop: true });
    }
    return n;
  }

  function killSnake(p, reason = 'crash') {
    const head = p.body[0] || { x: Math.floor(cols / 2), y: Math.floor(rows / 2) };
    p.ghost = { body:p.body.map(c => ({...c})), prevTail:{...p.prevTail}, dir:p.dir, age:0 };
    p.alive = false; p.plan = null; p.turns = []; p.lastReason = reason; p.deaths++;
    p.movePhase = 0; p.sprinting = false; p.aiSprint = false; p.sprintBurn = 0;
    if (isSurvival()) {
      const curLen = p.body.length;
      const halved = reason === 'starve' ? 0 : Math.floor(curLen / 2);
      const elim = halved < START_LENGTH;
      const loss = elim ? curLen : (curLen - halved);
      const b = liveBounds();
      const liveArea = Math.max(1, (b.maxX - b.minX + 1) * (b.maxY - b.minY + 1));
      const maxFitLen = Math.max(START_LENGTH, Math.floor(liveArea * 0.25));
      p.lastLoss = loss;
      if (elim) {
        p.eliminated = true;
        p.nextLength = 0;
        p.elimTime = matchTime;
        p.elimEvent = eventSeq;
        p.rank = nextOutRank--;
        p.respawnIn = 0;
      } else {
        p.nextLength = Math.max(START_LENGTH, Math.min(halved, maxFitLen));
        p.respawnIn = RESPAWN_MS;
      }
      p.crashPop = {
        x: Math.max(0, Math.min(cols - 1, head.x)),
        y: Math.max(0, Math.min(rows - 1, head.y)),
        label: reason === 'starve' ? 'Starved' : (elim ? 'Out' : ('−' + loss)),
        age: 0
      };
      return Math.min(4, Math.max(elim ? 1 : 0, Math.floor(loss / GROWTH)));
    }
    const loss = crashPenalty(p.body.length);
    p.crashPop = {
      x: Math.max(0, Math.min(cols - 1, head.x)),
      y: Math.max(0, Math.min(rows - 1, head.y)),
      label: '−' + loss,
      age: 0
    };
    p.respawnIn = RESPAWN_MS;
    p.lastLoss = loss;
    p.nextLength = Math.max(START_LENGTH, p.body.length - loss);
    return loss >= GROWTH ? Math.min(4, Math.floor(loss / GROWTH)) : 0;
  }

  function applyGlobalDecay() {
    const dc = currentDecayCfg();
    if (!isSurvival() || !dc) return;
    eventSeq++;
    const amt = dc.amount || 1;
    decayPulseMs = 380;
    let anyDeath = false, anyTrim = false;
    const corpseDrops = [];
    for (const p of players) {
      if (!p.alive || p.invuln > 0) continue;
      if (p.body.length - amt >= START_LENGTH) {
        p.body.length -= amt;
        p.prevTail = { ...p.body[p.body.length - 1] };
        const h = p.body[0];
        p.crashPop = { x: h.x, y: h.y, label: '−' + amt, age: 0 };
        anyTrim = true;
      } else {
        anyDeath = true;
        const dropCount = killSnake(p, 'starve');
        if (players.length >= 3 && dropCount > 0) corpseDrops.push({ body: p.ghost.body, count: dropCount });
      }
    }
    if (anyDeath) audio.end();
    else if (anyTrim) audio.decay(isSuddenDeath());
    for (const d of corpseDrops) dropCorpseFood(d.body, d.count);
    for (const p of players) if (!p.alive && !p.eliminated && !p.plan) planRespawn(p);
    checkSurvivalEnd();
  }

  function applyBorderShrink() {
    if (!canShrinkMore()) return;
    eventSeq++;
    const d = nextShrinkDelta();
    shrinkAnimFromX = shrinkX;
    shrinkAnimFromY = shrinkY;
    shrinkX += d.dx;
    shrinkY += d.dy;
    shrinkAnimMs = reducedMotion ? 0 : SHRINK_ANIM_DUR;
    shrinkLeft = canShrinkMore() ? SHRINK_INTERVAL_MS : 0;
    lastShrinkWarnSec = 0;
    shrinkFlashMs = reducedMotion ? 0 : 420;
    foods = foods.filter(f => inLiveBounds(f.x, f.y));
    obstacles = obstacles.filter(o => o.cells.every(c => inLiveBounds(c.x, c.y)));
    if (obstacleCount > 0) {
      const band = obstacleBand(effectiveObstacleTarget());
      const activeLen = activeObstacles().length;
      if (!obstaclesEstablished && activeLen >= band.target) obstaclesEstablished = true;
      if (obstaclesEstablished && (activeLen < band.min || activeLen > band.max)) {
        nextObstacle = Math.min(nextObstacle, matchTime + 400);
      }
    }
    let anyDeath = false;
    const corpseDrops = [];
    for (const p of players) {
      if (!p.alive) continue;
      const h = p.body[0];
      if (!inLiveBounds(h.x, h.y)) {
        anyDeath = true;
        const dropCount = killSnake(p, 'border');
        if (players.length >= 3 && dropCount > 0) corpseDrops.push({ body: p.ghost.body, count: dropCount });
      }
    }
    if (anyDeath) audio.end();
    else audio.shrinkClose();
    for (const d of corpseDrops) dropCorpseFood(d.body, d.count);
    if (!isSuddenDeath()) ensureMinFoods();
    for (const p of players) {
      if (!p.alive && !p.eliminated && (!p.plan || isPlanOverlapping(p))) planRespawn(p);
    }
    checkSurvivalEnd();
  }

  function checkSurvivalEnd() {
    if (!isSurvival() || state !== 'running') return;
    const alivePool = players.filter(p => !p.eliminated);
    if (alivePool.length <= 1) finish();
  }

  function step(stepMs, stepping) {
    eventSeq++;
    const N = players.length;
    const bounds = liveBounds();
    const shrinkSoon = isShrinkWarning();
    const shrinkDelta = canShrinkMore() ? nextShrinkDelta() : null;
    const dp = currentDecayCfg();
    const decaySoon = !!(dp && decayPhase === 'active' && decayLeft <= Math.min(3500, dp.interval * 0.65));
    const decayInterval = dp ? dp.interval : 0;
    const decayAmount = dp ? dp.amount : 0;
    const suddenDeath = isSuddenDeath();
    if (lastAIDebugs.length !== N) lastAIDebugs = new Array(N).fill(null);
    const aiState = {
      cols, rows, players, foods, obstacles, timeLeft, stepMs, stepping,
      bounds, shrinkSoon, shrinkDelta, shrinkLeft: canShrinkMore() ? shrinkLeft : 0,
      decaySoon, decayLeft: (dp && decayPhase === 'active') ? decayLeft : 0,
      decayInterval, decayAmount, suddenDeath, mode: multiMode,
      sprintMinLen: SPRINT_MIN_LEN, sprintBurnSteps: SPRINT_BURN_STEPS
    };
    const aiOpts = { overlay: window.snakeLabState.overlay.enabled };
    const info = players.map((p, i) => {
      if (!p.alive || !stepping[i]) return null;
      if (!isHumanRole(p.role) && window.SnakeAI) {
        const res = window.SnakeAI.chooseMulti(p.role, aiState, i, aiOpts);
        p.dir = res.dir;
        p.turns = [];
        p.aiSprint = !!res.sprint && p.body.length >= SPRINT_MIN_LEN;
        p.sprinting = p.aiSprint;
        p.intent = res.intent;
        p.latencyMs = res.latencyMs;
        lastAIDebugs[i] = res.debug;
      } else {
        if (p.turns.length) p.dir = p.turns.shift();
        p.intent = 'Human';
        p.latencyMs = 0;
        lastAIDebugs[i] = null;
      }
      const head = { x:p.body[0].x+p.dir[0], y:p.body[0].y+p.dir[1] };
      let eating = -1;
      for (let f = 0; f < foods.length; f++) {
        if (foods[f].x === head.x && foods[f].y === head.y) { eating = f; break; }
      }
      return { p, head, eating };
    });

    const hitsBody = (idx, hx, hy) => {
      const q = players[idx];
      if (!q || !q.alive) return false;
      const inf = info[idx];
      const body = q.body;
      // Non-stepping snakes stay put this sub-tick so their entire body (including tail) is solid.
      const end = (!inf || inf.eating >= 0) ? body.length : body.length - 1;
      for (let b = 0; b < end; b++) {
        if (body[b].x === hx && body[b].y === hy) return true;
      }
      return false;
    };
    const deaths = new Uint8Array(N);

    for (let i = 0; i < N; i++) {
      const a = info[i];
      if (!a) continue;
      const p = a.p, h = a.head;
      // Walls and closed shrinking borders always kill; protected snakes pass through snakes and obstacles.
      if (!inLiveBounds(h.x, h.y)) { deaths[i] = 1; continue; }
      if (p.invuln > 0) continue;
      let hitObs = false;
      for (let oi = 0; oi < obstacles.length; oi++) {
        const cells = obstacles[oi].cells;
        for (let ci = 0; ci < cells.length; ci++) {
          if (cells[ci].x === h.x && cells[ci].y === h.y) { hitObs = true; break; }
        }
        if (hitObs) break;
      }
      if (hitObs || hitsBody(i, h.x, h.y)) { deaths[i] = 1; continue; }
      for (let j = 0; j < N; j++) {
        if (j === i || !players[j].alive || players[j].invuln > 0) continue;
        if (hitsBody(j, h.x, h.y)) { deaths[i] = 1; break; }
      }
    }
    // Head-on collisions count as a normal mutual crash for all non-protected stepping snakes involved.
    for (let i = 0; i < N; i++) {
      if (!info[i] || players[i].invuln > 0) continue;
      for (let j = i + 1; j < N; j++) {
        if (!info[j] || players[j].invuln > 0) continue;
        if (info[i].head.x === info[j].head.x && info[i].head.y === info[j].head.y) {
          deaths[i] = 1; deaths[j] = 1;
        }
      }
    }

    const eaten = new Set();
    const corpseDrops = [];
    let anyDeath = false;
    for (let i = 0; i < N; i++) {
      const a = info[i];
      if (!a) continue;
      const p = a.p;
      if (deaths[i]) {
        anyDeath = true;
        const dropCount = killSnake(p, 'crash');
        if (N >= 3 && dropCount > 0) corpseDrops.push({ body: p.ghost.body, count: dropCount });
        continue;
      }
      p.body.unshift(a.head); p.moved = true;
      if (a.eating >= 0 && !eaten.has(a.eating)) {
        for (let g=1;g<GROWTH;g++) p.body.push({...p.body[p.body.length-1]});
        if (p.body.length > p.peakLen) p.peakLen = p.body.length;
        p.prevTail = {...p.body[p.body.length-1]};
        eaten.add(a.eating);
        audio.eat(i);
      } else p.prevTail = p.body.pop();
      if (p.sprinting && p.body.length >= SPRINT_MIN_LEN) {
        p.sprintBurn++;
        if (p.sprintBurn >= SPRINT_BURN_STEPS) {
          p.sprintBurn = 0;
          if (p.body.length > SPRINT_MIN_LEN - 1) {
            p.body.pop();
            p.prevTail = { ...p.body[p.body.length - 1] };
          }
          if (p.body.length < SPRINT_MIN_LEN) { p.sprinting = false; p.aiSprint = false; }
        }
      }
    }
    if (anyDeath) audio.end();
    if (eaten.size) foods = foods.filter((_, idx) => !eaten.has(idx));
    for (const d of corpseDrops) dropCorpseFood(d.body, d.count);
    if (!isSuddenDeath()) ensureMinFoods();
    for (const p of players) if (!p.alive && !p.eliminated && !p.plan) planRespawn(p);
    checkSurvivalEnd();

    // Update overlay Voronoi + Lab telemetry
    if (window.SnakeAI && (window.snakeLabState.overlay.enabled || (aiLabEl && !aiLabEl.hidden))) {
      lastBoardVoronoi = window.SnakeAI.computeBoardVoronoi(cols, rows, players, obstacles, bounds);
      const liveArea = Math.max(1, (bounds.maxX - bounds.minX + 1) * (bounds.maxY - bounds.minY + 1));
      window.snakeLabState.telemetryMulti = players.map((p, i) => ({
        name: playerShortName(i),
        color: COLORS[i % COLORS.length],
        role: roleLabel(p.role),
        length: p.alive ? p.body.length : p.nextLength,
        alive: p.alive,
        intent: p.eliminated ? 'Eliminated' : (p.alive ? ((p.intent || '—') + (p.sprinting ? ' · Sprint' : '')) : 'Respawning'),
        voronoiPct: lastBoardVoronoi ? Math.round((lastBoardVoronoi.counts[i] / liveArea) * 100) : 0,
        latencyMs: p.latencyMs || 0
      }));
    }
  }

  function formatClockMs(ms) {
    const sec = Math.max(0, Math.floor(ms / 1000));
    return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
  }

  function positionResults() {
    if (!geometry) return;
    resultsEl.style.left = geometry.x + 'px';
    resultsEl.style.top = geometry.y + 'px';
    resultsEl.style.width = geometry.width + 'px';
    resultsEl.style.height = geometry.height + 'px';
  }

  function renderResults(standings, surv) {
    resultsTitleEl.textContent = resultText;
    resultsTitleEl.style.color = winnerColor;
    const obsTag = obstacleCount > 0 ? (' · ' + obstacleCount + ' Obs') : '';
    if (surv) {
      const decLbl = decayTier === 'off' ? 'Decay Off' : ('Decay ' + decayTier[0].toUpperCase() + decayTier.slice(1));
      resultsMetaEl.textContent = 'Survival · ' + decLbl + obsTag + ' · ' + formatClockMs(matchTime) + (isSuddenDeath() ? ' · Final 10×10' : '');
      resultsTheadEl.innerHTML = '<tr><th>#</th><th>Snake</th><th>Length</th><th>Peak</th><th>Deaths</th><th>Time</th></tr>';
      resultsTbodyEl.innerHTML = standings.map(s => {
        const col = COLORS[s.i % COLORS.length];
        const rowCls = s.place === 1 ? 'is-win' : (s.p.eliminated ? 'is-out' : '');
        const lenCell = s.p.eliminated ? '—' : String(s.len);
        const timeCell = s.p.eliminated ? formatClockMs(s.p.elimTime || 0) : 'Survived';
        const roleTag = isHumanRole(s.p.role) ? roleLabel(s.p.role) : (TIER_LABEL[s.p.role] || 'Optimal');
        return '<tr class="' + rowCls + '"><td>#' + s.place + '</td>' +
          '<td><span class="results-swatch" style="background:' + col + '"></span>' + playerShortName(s.i) + '<span class="results-role">' + roleTag + '</span></td>' +
          '<td>' + lenCell + '</td>' +
          '<td>' + s.peak + '</td>' +
          '<td>' + s.p.deaths + '</td>' +
          '<td>' + timeCell + '</td></tr>';
      }).join('');
    } else {
      resultsMetaEl.textContent = matchMinutes + 'm Timed · ' + players.length + ' Snakes' + obsTag;
      resultsTheadEl.innerHTML = '<tr><th>#</th><th>Snake</th><th>Length</th><th>Peak</th><th>Deaths</th></tr>';
      resultsTbodyEl.innerHTML = standings.map(s => {
        const col = COLORS[s.i % COLORS.length];
        const rowCls = s.place === 1 ? 'is-win' : '';
        const roleTag = isHumanRole(s.p.role) ? roleLabel(s.p.role) : (TIER_LABEL[s.p.role] || 'Optimal');
        return '<tr class="' + rowCls + '"><td>#' + s.place + '</td>' +
          '<td><span class="results-swatch" style="background:' + col + '"></span>' + playerShortName(s.i) + '<span class="results-role">' + roleTag + '</span></td>' +
          '<td>' + s.len + '</td>' +
          '<td>' + s.peak + '</td>' +
          '<td>' + s.p.deaths + '</td></tr>';
      }).join('');
    }
    positionResults();
    resultsEl.hidden = false;
  }

  function finish() {
    setState('over'); audio.finish();
    const surv = isSurvival();
    const entries = players.map((p, i) => ({
      i, p,
      len: p.eliminated ? 0 : (p.alive ? p.body.length : p.nextLength),
      peak: Math.max(p.peakLen || START_LENGTH, p.alive ? p.body.length : p.nextLength),
      name: playerFullName(i),
      place: 1
    }));
    if (surv) {
      entries.sort((a, b) => {
        const aSurv = a.p.eliminated ? 0 : 1, bSurv = b.p.eliminated ? 0 : 1;
        if (aSurv !== bSurv) return bSurv - aSurv;
        if (aSurv && bSurv) return (b.len - a.len) || (b.peak - a.peak) || (a.p.deaths - b.p.deaths);
        if (a.p.elimEvent !== b.p.elimEvent) return b.p.elimEvent - a.p.elimEvent;
        return (b.peak - a.peak) || (a.p.deaths - b.p.deaths);
      });
      for (let k = 0; k < entries.length; k++) {
        if (k > 0) {
          const prev = entries[k - 1], cur = entries[k];
          const sameSurv = !prev.p.eliminated && !cur.p.eliminated && prev.len === cur.len;
          const sameElim = prev.p.eliminated && cur.p.eliminated && prev.p.elimEvent === cur.p.elimEvent && prev.peak === cur.peak;
          cur.place = (sameSurv || sameElim) ? prev.place : (k + 1);
        }
        entries[k].p.rank = entries[k].place;
      }
      const winners = entries.filter(e => e.place === 1);
      if (winners.length === 1) {
        const w = winners[0];
        resultText = !w.p.eliminated
          ? (w.name + ' wins · len ' + w.len + ' · ' + formatClockMs(matchTime))
          : (w.name + ' wins · peak ' + w.peak + ' · ' + formatClockMs(matchTime));
        winnerColor = COLORS[w.i % COLORS.length];
      } else {
        resultText = 'Draw · ' + formatClockMs(matchTime);
        winnerColor = palette.white;
      }
      renderResults(entries, true);
      return;
    }
    entries.sort((a, b) => (b.len - a.len) || (a.p.deaths - b.p.deaths) || (b.peak - a.peak));
    for (let k = 0; k < entries.length; k++) {
      if (k > 0) entries[k].place = entries[k].len === entries[k - 1].len ? entries[k - 1].place : (k + 1);
      entries[k].p.rank = entries[k].place;
    }
    const top = entries[0];
    const tied = entries.filter(s => s.len === top.len);
    if (tied.length > 1) {
      resultText = 'Draw · ' + top.len;
      winnerColor = palette.white;
    } else {
      const second = entries[1] ? entries[1].len : 0;
      resultText = top.name + ' wins · ' + top.len + ' to ' + second;
      winnerColor = COLORS[top.i % COLORS.length];
    }
    renderResults(entries, false);
  }

  // Xbox-style controllers map cleanly to whichever slots are Human (up to 2).
  const pads = new Map();
  let padSeats = new Set();
  let padSprintSeats = new Set();
  function humanSlots() {
    const out = [];
    for (let i = 0; i < roster.length; i++) if (isHumanRole(roster[i])) out.push(i);
    return out;
  }
  function pollGamepads() {
    const list = navigator.getGamepads ? Array.from(navigator.getGamepads()) : [];
    const hSlots = humanSlots();
    const seen = new Set();
    const nextSprint = new Set();
    for (const pad of list) {
      if (!pad || !pad.connected) continue;
      seen.add(pad.index);
      let rec = pads.get(pad.index);
      if (!rec) { rec = { seat:-1, buttons:[], dir:null }; pads.set(pad.index,rec); }
      const down = i => !!(pad.buttons[i] && pad.buttons[i].pressed);
      const pressed = i => down(i) && !rec.buttons[i];
      let dir = null;
      if (down(12)) dir = 'up'; else if (down(13)) dir = 'down'; else if (down(14)) dir = 'left'; else if (down(15)) dir = 'right';
      else {
        const x = pad.axes[0] || 0, y = pad.axes[1] || 0;
        if (Math.hypot(x,y) > .55) dir = Math.abs(x) > Math.abs(y) ? (x < 0 ? 'left' : 'right') : (y < 0 ? 'up' : 'down');
      }
      const turn = dir && dir !== rec.dir ? dir : null;
      const touched = turn || pad.buttons.some((b,i) => b.pressed && !rec.buttons[i]);
      if (pressed(4) && hSlots.length >= 1) rec.seat = hSlots[0];
      else if (pressed(5) && hSlots.length >= 2) rec.seat = hSlots[1];
      else if ((rec.seat < 0 || !hSlots.includes(rec.seat)) && touched && hSlots.length) {
        const taken = Array.from(pads.values()).map(r => r.seat);
        const free = hSlots.find(s => !taken.includes(s));
        rec.seat = free !== undefined ? free : hSlots[pad.index % hSlots.length];
      }
      if (!settings.open && !help.open) {
        if (pressed(0) || pressed(9)) startOrRestart();
        if (pressed(8)) reset();
        if (turn && rec.seat >= 0 && (state === 'running' || state === 'countdown')) queueDirection(rec.seat,turn);
        if (rec.seat >= 0 && (down(7) || down(2))) nextSprint.add(rec.seat);
      }
      rec.buttons = pad.buttons.map(b => b.pressed); rec.dir = dir;
    }
    for (const index of Array.from(pads.keys())) if (!seen.has(index)) pads.delete(index);
    padSeats = new Set(Array.from(pads.values()).map(r => r.seat).filter(s => s >= 0));
    padSprintSeats = nextSprint;
  }

  let rafId = 0, gridCache = null;
  function frame(timestamp) {
    rafId = 0;
    if (!isActive()) { lastFrame = 0; return; }
    if (!lastFrame) lastFrame = timestamp;
    const elapsed = Math.max(0,timestamp-lastFrame), delta = Math.min(elapsed,100);
    lastFrame = timestamp;
    pollGamepads();
    if (state === 'countdown') {
      const mult = allAI() ? aiSpeeds[multiSpeedIdx] : 1;
      countdownLeft -= elapsed * (mult > 1 ? 3 : 1);
      const second = Math.max(0,Math.ceil(countdownLeft/1000));
      if (second !== lastCountSecond) { lastCountSecond = second; audio.tick(second === 0); }
      if (countdownLeft <= 0) { setState('running'); accumulator = 0; }
    } else if (state === 'running') {
      const mult = allAI() ? aiSpeeds[multiSpeedIdx] : 1;
      const simDelta = delta * mult;
      accumulator += simDelta;
      let stepBudget = mult > 1 ? Math.min(mult * 6, 72) : 12;
      while (accumulator >= stepInterval() / 3 && state === 'running' && stepBudget-- > 0) {
        const baseDt = stepInterval();
        const subDt = baseDt / 3;
        accumulator -= subDt;
        matchTime += subDt;
        if (!isSurvival()) timeLeft = Math.max(0, timeLeft - subDt);
        else if (suddenDeathStart < 0 && !canShrinkMore()) {
          suddenDeathStart = matchTime;
          if (decayPhase === 'off') { decayPhase = 'active'; decayLeft = 6000; }
          if (foods.length > 1) foods.length = 1;
          else if (!foods.length) nextFoodIn = Math.min(nextFoodIn, randomBetween(1500, 2500));
          if (!reducedMotion) shrinkFlashMs = Math.max(shrinkFlashMs, 520);
          audio.suddenDeath();
        }
        advanceObstacles();
        nextFoodIn -= subDt;
        if (nextFoodIn <= 0) {
          if (isSuddenDeath()) {
            nextFoodIn = randomBetween(FOOD_SD_DELAY[0], FOOD_SD_DELAY[1]);
            if (foods.length < 1) spawnFood();
          } else {
            const fb = foodBudget();
            nextFoodIn = rollFoodDelay();
            if (Math.random() < foodSpawnChance(foods.length, fb.min, fb.max)) spawnFood();
          }
        }
        const stepping = new Uint8Array(players.length);
        let anyStep = false;
        for (let i = 0; i < players.length; i++) {
          const p = players[i];
          if (!p.alive) continue;
          if (p.body.length >= SPRINT_MIN_LEN) {
            p.sprinting = isHumanRole(p.role) ? humanWantsSprint(i) : !!p.aiSprint;
          } else {
            p.sprinting = false; p.aiSprint = false;
          }
          p.movePhase += p.sprinting ? 3 : 2;
          if (p.movePhase >= 6) {
            p.movePhase -= 6;
            stepping[i] = 1;
            anyStep = true;
          }
        }
        if (anyStep) step(baseDt, stepping);
        if (state === 'running' && isSurvival()) {
          const dp = currentDecayCfg();
          if (dp && decayPhase !== 'off') {
            decayLeft -= subDt;
            if (decayPhase === 'grace' && decayLeft <= 0) {
              decayPhase = 'active';
              decayLeft += dp.interval;
            } else if (decayPhase === 'active' && decayLeft <= 0) {
              decayLeft += dp.interval;
              applyGlobalDecay();
            }
          }
          if (state === 'running' && canShrinkMore() && shrinkLeft > 0) {
            shrinkLeft -= subDt;
            if (shrinkLeft <= 0) {
              applyBorderShrink();
            } else if (shrinkLeft <= SHRINK_WARN_MS) {
              const sec = Math.max(1, Math.ceil(shrinkLeft / 1000));
              if (sec !== lastShrinkWarnSec) {
                lastShrinkWarnSec = sec;
                audio.shrinkWarn(sec);
              }
            }
          }
        }
        for (const p of players) {
          p.invuln = Math.max(0, p.invuln - subDt);
          if (!p.alive && !p.eliminated) {
            p.respawnIn = Math.max(0, p.respawnIn - subDt);
            if (p.respawnIn === 0) {
              if (isPlanOverlapping(p)) planRespawn(p);
              if (p.plan) reviveSnake(p);
              else p.respawnIn = 350;
            }
          }
        }
        if (!isSurvival() && !timeLeft) finish();
      }
      if (stepBudget <= 0) accumulator = 0;
    }
    if (state !== 'paused') {
      if (decayPulseMs > 0) decayPulseMs = Math.max(0, decayPulseMs - elapsed);
      if (shrinkFlashMs > 0) shrinkFlashMs = Math.max(0, shrinkFlashMs - elapsed);
      if (shrinkAnimMs > 0) shrinkAnimMs = Math.max(0, shrinkAnimMs - elapsed);
      for (const p of players) {
        if (p.ghost) { p.ghost.age += elapsed; if (p.ghost.age > 600) p.ghost = null; }
        if (p.crashPop) { p.crashPop.age += elapsed; if (p.crashPop.age > 850) p.crashPop = null; }
      }
    }
    updateHud(); draw(); rafId = requestAnimationFrame(frame);
  }
  function startLoop() { if (!rafId) { lastFrame = 0; rafId = requestAnimationFrame(frame); } }
  function stopLoop() { if (rafId) { cancelAnimationFrame(rafId); rafId = 0; } lastFrame = 0; }

  let lastSetupSig = '', lastMeasuredHudH = 0;
  let lastFillW = '', lastClockEnding = null, lastClockPaused = null;
  let lastPillHidden = null, lastPillGrace = null, lastPillSD = null, lastPillWarn = null, lastPillPulse = null, lastShrinkHidden = null, lastShrinkWarn = null, lastShrinkFinal = null;
  function updateHud() {
    const locked = !canEditRoster();
    renderSwitch(locked);
    const hideReset = state === 'ready';
    const hidePause = !(activePlay() || state === 'paused');
    const isPaused = state === 'paused';
    const hideSpeed = !allAI();
    const speedTxt = aiSpeeds[multiSpeedIdx] + '×';
    const surv = isSurvival();
    const setupSig = `${locked}|${hideReset}|${hidePause}|${isPaused}|${hideSpeed}|${speedTxt}|${multiMode}|${humanCount}|${aiTiers.length}|${obstacleCount}|${matchMinutes}|${decayTier}`;
    if (setupSig !== lastSetupSig) {
      lastSetupSig = setupSig;
      resetBtn2.hidden = hideReset;
      pauseBtn2.hidden = hidePause;
      pauseBtn2.textContent = isPaused ? 'Resume' : 'Pause';
      pauseBtn2.classList.toggle('accent', isPaused);
      speedBtn.hidden = hideSpeed;
      speedBtn.textContent = speedTxt;
      multiActSep.hidden = hideReset && hidePause && hideSpeed;
      setupEl.classList.toggle('is-locked', locked);
      setupEl.title = locked ? 'Finish or reset this match to change match settings' : '';
      modeBtns.forEach(b => {
        const on = b.dataset.mmode === multiMode;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', String(on));
        b.disabled = locked;
      });
      humanBtns.forEach(b => {
        const on = Number(b.dataset.humans) === humanCount;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', String(on));
        b.disabled = locked;
      });
      aiCountEl.textContent = String(aiTiers.length);
      aiDecBtn.disabled = locked || aiTiers.length <= Math.max(0, 2 - humanCount);
      aiIncBtn.disabled = locked || humanCount + aiTiers.length >= MAX_SNAKES;
      obsSlider.value = String(obstacleCount);
      obsSlider.disabled = locked;
      obsValEl.textContent = String(obstacleCount);
      setupTimedEl.hidden = surv;
      setupSurvivalEl.hidden = !surv;
      timeSlider.value = String(matchMinutes);
      timeSlider.disabled = locked;
      if (document.activeElement !== timeNumInput) timeNumInput.value = String(matchMinutes);
      timeNumInput.disabled = locked;
      decayBtns.forEach(b => {
        const on = b.dataset.decay === decayTier;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', String(on));
        b.disabled = locked;
      });
      uiCards.forEach(u => {
        if (u.tierBtn) {
          u.tierBtn.disabled = locked;
          u.tierBtn.dataset.tipMeta = locked ? 'Reset match to change AI skill tier' : 'Click to cycle Novice / Skilled / Master / Optimal';
        }
      });
      if (geometry && isActive()) {
        const curH = measureHudHeight();
        if (curH && curH !== lastMeasuredHudH) resize();
      }
    }

    const spdText = currentSpeed() + ' c/s';
    if (speedReadoutEl.textContent !== spdText) speedReadoutEl.textContent = spdText;

    if (surv) {
      const clock = formatClockMs(matchTime);
      if (clockEl.textContent !== clock) clockEl.textContent = clock;
      if (lastClockEnding !== false) { clockEl.classList.remove('ending'); lastClockEnding = false; }
      const dp = currentDecayCfg();
      const inSD = isSuddenDeath();
      const pillHidden = !dp;
      if (lastPillHidden !== pillHidden) { survivalPillEl.hidden = pillHidden; lastPillHidden = pillHidden; }
      if (dp) {
        const isGrace = decayPhase === 'grace';
        const total = isGrace ? dp.grace : dp.interval;
        const sec = Math.max(0, Math.ceil(decayLeft / 1000));
        const rateTxt = (dp.interval / 1000).toFixed(1).replace(/\.0$/, '') + 's';
        const lbl = isGrace ? ('Grace ' + sec + 's') : ((inSD ? 'Final ' : 'Decay ') + sec + 's · /' + rateTxt);
        if (survivalLabelEl.textContent !== lbl) survivalLabelEl.textContent = lbl;
        const pct = total > 0 ? Math.max(0, Math.min(100, (decayLeft / total) * 100)) : 0;
        const wStr = pct.toFixed(1) + '%';
        if (lastFillW !== wStr) { survivalFillEl.style.width = wStr; lastFillW = wStr; }
        if (lastPillGrace !== isGrace) { survivalPillEl.classList.toggle('is-grace', isGrace); lastPillGrace = isGrace; }
        if (lastPillSD !== inSD) { survivalPillEl.classList.toggle('is-sd', inSD); lastPillSD = inSD; }
        const warnOn = !isGrace && decayLeft <= Math.min(2500, dp.interval * 0.45) && (state === 'running' || (state === 'paused' && pausedPhase === 'running'));
        if (lastPillWarn !== warnOn) { survivalPillEl.classList.toggle('is-warn', warnOn); lastPillWarn = warnOn; }
        const pulseOn = decayPulseMs > 0;
        if (lastPillPulse !== pulseOn) { survivalPillEl.classList.toggle('is-pulse', pulseOn); lastPillPulse = pulseOn; }
      }
      const bNow = liveBounds();
      const liveW = bNow.maxX - bNow.minX + 1, liveH = bNow.maxY - bNow.minY + 1;
      const runOrPaused = state === 'running' || (state === 'paused' && pausedPhase === 'running');
      let shrinkHidden = true, sTxt = '', sWarn = false, sFinal = false;
      if (inSD) {
        shrinkHidden = false; sFinal = true;
        sTxt = 'Final ' + liveW + '×' + liveH;
      } else if (canShrinkMore() && runOrPaused && shrinkLeft > 0) {
        shrinkHidden = false;
        const sec = Math.max(1, Math.ceil(shrinkLeft / 1000));
        if (shrinkLeft <= SHRINK_WARN_MS) {
          sWarn = true;
          sTxt = 'Shrink ' + sec + 's';
        } else {
          sTxt = 'Zone ' + liveW + '×' + liveH + ' · ' + sec + 's';
        }
      } else if (shrinkX > 0 || shrinkY > 0) {
        shrinkHidden = false;
        sTxt = 'Zone ' + liveW + '×' + liveH;
      }
      if (lastShrinkHidden !== shrinkHidden) { shrinkBadgeEl.hidden = shrinkHidden; lastShrinkHidden = shrinkHidden; }
      if (lastShrinkWarn !== sWarn) { shrinkBadgeEl.classList.toggle('is-warn', sWarn); lastShrinkWarn = sWarn; }
      if (lastShrinkFinal !== sFinal) { shrinkBadgeEl.classList.toggle('is-final', sFinal); lastShrinkFinal = sFinal; }
      if (!shrinkHidden && shrinkBadgeEl.textContent !== sTxt) shrinkBadgeEl.textContent = sTxt;
    } else {
      if (lastPillHidden !== true) { survivalPillEl.hidden = true; lastPillHidden = true; }
      if (lastShrinkHidden !== true) { shrinkBadgeEl.hidden = true; lastShrinkHidden = true; }
      const seconds = Math.ceil(timeLeft / 1000);
      const clock = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
      if (clockEl.textContent !== clock) clockEl.textContent = clock;
      const endingOn = (state === 'running' || (state === 'paused' && pausedPhase === 'running')) && seconds <= 15;
      if (lastClockEnding !== endingOn) { clockEl.classList.toggle('ending', endingOn); lastClockEnding = endingOn; }
    }
    const pausedOn = state === 'paused';
    if (lastClockPaused !== pausedOn) { clockEl.classList.toggle('paused', pausedOn); lastClockPaused = pausedOn; }

    let maxLen = START_LENGTH;
    const isMatchLive = state === 'running' || state === 'over' || (state === 'paused' && pausedPhase === 'running');
    if (isMatchLive) {
      for (const p of players) {
        if (surv && p.eliminated) continue;
        const l = p.alive ? p.body.length : p.nextLength;
        if (l > maxLen) maxLen = l;
      }
    }

    players.forEach((p, i) => {
      const u = uiCards[i];
      if (!u) return;
      const curLen = p.eliminated ? 0 : (p.alive ? p.body.length : p.nextLength);
      const len = p.eliminated ? '—' : String(curLen);
      if (u.lenText !== len) { u.len.textContent = len; u.lenText = len; }
      const fragile = surv && isMatchLive && !p.eliminated && curLen <= 3;
      if (u.fragile !== fragile) { u.len.classList.toggle('is-fragile', fragile); u.fragile = fragile; }
      let st = '', cls = 'm-status';
      const frozenRun = state === 'running' || (state === 'paused' && pausedPhase === 'running');
      if (p.eliminated) {
        st = 'Out · #' + p.rank;
        cls = 'm-status is-out';
      } else if (!p.alive) {
        const sec = Math.max(1, Math.ceil(p.respawnIn / 1000));
        st = p.lastLoss > 0 ? ('−' + p.lastLoss + ' · Respawn ' + sec + 's') : ('Respawn ' + sec + 's');
        cls = 'm-status is-dead';
      } else if (p.invuln > 0 && frozenRun) {
        st = 'Shield ' + (p.invuln / 1000).toFixed(1) + 's';
        cls = 'm-status is-shield';
      } else if (p.sprinting && frozenRun) {
        st = isHumanRole(p.role) ? 'Sprint 1.5×' : ((p.intent || 'Sprint') + ' · 1.5×');
        cls = 'm-status is-sprint';
      } else if (padSeats.has(i)) {
        st = 'Gamepad';
      } else if (frozenRun && !isHumanRole(p.role)) {
        st = p.intent || '';
      }
      if (u.statusText !== st) { u.status.textContent = st; u.statusText = st; }
      if (u.statusCls !== cls) { u.status.className = cls; u.statusCls = cls; }
      const out = p.eliminated;
      if (u.out !== out) { u.card.classList.toggle('out', out); u.out = out; }
      const dim = !p.alive && !p.eliminated;
      if (u.dim !== dim) { u.card.classList.toggle('dim', dim); u.dim = dim; }
      const leading = isMatchLive && !p.eliminated && maxLen > START_LENGTH && curLen === maxLen;
      if (u.leading !== leading) { u.card.classList.toggle('leading', leading); u.leading = leading; }
    });
  }

  let isResizing = false;
  function measureHudHeight() {
    return Math.ceil(hud.getBoundingClientRect().height || hud.offsetHeight || 0);
  }
  function resize() {
    if (isResizing) return;
    isResizing = true;
    try {
      const w = innerWidth, h = innerHeight, dpr = Math.min(devicePixelRatio || 1, 3);
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const margin = w < 600 ? 12 : 24;
      const topMin = 10, hudGap = 12;
      const maxBoardW = Math.min(cellLimit * cols, Math.max(1, Math.floor((w - 2 * margin) / cols)) * cols);
      // Keep HUD width fixed to viewport/maxBoardW so shrinking the board vertically never squeezes the HUD
      const hudW = Math.min(w - 2 * margin, Math.max(maxBoardW, 960));
      const hudX = Math.max(margin, Math.floor((w - hudW) / 2));
      hud.style.left = hudX + 'px';
      hud.style.right = Math.max(margin, w - hudX - hudW) + 'px';

      let hudH = measureHudHeight() || 110;
      let cell = 1, width = cols, height = rows, gx = margin, gy = topMin + hudH + hudGap;
      for (let pass = 0; pass < 4; pass++) {
        const header = topMin + hudH + hudGap;
        cell = Math.max(1, Math.floor(Math.min(cellLimit, (w - 2 * margin) / cols, (h - header - margin) / rows)));
        width = cell * cols; height = cell * rows;
        gx = Math.floor((w - width) / 2);
        const nextH = measureHudHeight() || hudH;
        if (nextH === hudH) break;
        hudH = nextH;
      }
      const minBoardY = topMin + hudH + hudGap;
      const extraY = Math.max(0, h - minBoardY - margin - height);
      gy = Math.floor(minBoardY + extraY / 2);
      geometry = { x: gx, y: gy, cell, width, height };
      gridCache = window.SnakeShared.createGridCache(geometry, cols, rows, dpr);
      hud.style.top = Math.max(topMin, gy - hudH - hudGap) + 'px';
      lastMeasuredHudH = hudH;
      positionResults();
      draw();
    } finally {
      isResizing = false;
    }
  }
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => {
      if (!isActive() || isResizing || !geometry) return;
      const hNow = measureHudHeight();
      if (hNow && Math.abs(hNow - lastMeasuredHudH) >= 1) resize();
    }).observe(hud);
  }

  function drawSnake(body, prevTail, dir, t, color, alpha, shieldFrac = 0, sprinting = false) {
    const g = geometry, cell = g.cell, inset = Math.max(1,cell*.085), n = body.length;
    const u0 = 1-t, u1 = n-t, size = Math.max(1,cell-2*inset);
    const ptAt = idx => (idx < n ? body[idx] : prevTail);
    const k0 = Math.floor(u0), f0 = u0 - k0, a0 = ptAt(k0), b0 = ptAt(Math.min(k0+1, n));
    const hpx = g.x + (a0.x + (b0.x - a0.x)*f0 + .5)*cell;
    const hpy = g.y + (a0.y + (b0.y - a0.y)*f0 + .5)*cell;
    const k1 = Math.floor(u1), f1 = u1 - k1, a1 = ptAt(k1), b1 = ptAt(Math.min(k1+1, n));
    const tpx = g.x + (a1.x + (b1.x - a1.x)*f1 + .5)*cell;
    const tpy = g.y + (a1.y + (b1.y - a1.y)*f1 + .5)*cell;
    const traceBody = () => {
      ctx.beginPath(); ctx.moveTo(hpx, hpy);
      for (let k = k0 + 1; k < u1; k++) {
        const p = ptAt(k);
        ctx.lineTo(g.x + (p.x + .5)*cell, g.y + (p.y + .5)*cell);
      }
      ctx.lineTo(tpx, tpy);
      ctx.stroke();
    };
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    if (shieldFrac > 0) {
      // Steady translucent golden halo (zero eye-strain strobing)
      ctx.globalAlpha = alpha * .26;
      ctx.strokeStyle = palette.yellow;
      ctx.lineWidth = size + Math.max(3, cell * .28);
      traceBody();
    } else if (sprinting) {
      // Subtle warm terracotta sprint aura cleanly distinct from golden Shield
      ctx.globalAlpha = alpha * .24;
      ctx.strokeStyle = palette.orange;
      ctx.lineWidth = size + Math.max(2.6, cell * .24);
      traceBody();
    }
    // Smoothly rise from 0.54 ghost opacity back to 1.0 in final 18% of shield
    const bodyAlpha = shieldFrac > 0
      ? alpha * (shieldFrac > .18 ? .54 : (.54 + .46 * (1 - shieldFrac / .18)))
      : alpha;
    ctx.globalAlpha = bodyAlpha;
    ctx.strokeStyle = color; ctx.lineWidth = size;
    traceBody();
    ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(hpx-size/2,hpy-size/2,size,size,size*.42); ctx.fill();
    ctx.fillStyle = palette.board;
    const eye = Math.max(1.5,cell*.075), along = cell*.20, across = cell*.19;
    for (const sign of [-1,1]) {
      ctx.fillRect(hpx+dir[0]*along+dir[1]*across*sign-eye/2, hpy+dir[1]*along+dir[0]*across*sign-eye/2, eye, eye);
    }
    if (sprinting) {
      ctx.globalAlpha = alpha * .84;
      ctx.strokeStyle = palette.orange;
      ctx.lineWidth = Math.max(1.3, cell * .09);
      const backX = hpx - dir[0] * cell * .52, backY = hpy - dir[1] * cell * .52;
      const perpX = -dir[1] * cell * .28, perpY = dir[0] * cell * .28;
      const tipX = backX + dir[0] * cell * .20, tipY = backY + dir[1] * cell * .20;
      ctx.beginPath();
      ctx.moveTo(backX + perpX, backY + perpY); ctx.lineTo(tipX, tipY); ctx.lineTo(backX - perpX, backY - perpY);
      ctx.stroke();
    }
    if (shieldFrac > 0) {
      // Crisp radial countdown arc around head showing exact remaining shield time
      const rad = cell * .62;
      ctx.globalAlpha = alpha * .22;
      ctx.strokeStyle = palette.yellow;
      ctx.lineWidth = Math.max(1.4, cell * .09);
      ctx.beginPath(); ctx.arc(hpx, hpy, rad, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = alpha * .92;
      ctx.beginPath();
      ctx.arc(hpx, hpy, rad, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * shieldFrac);
      ctx.stroke();
    }
  }

  function drawPreview(p, color) {
    const g = geometry, cell = g.cell, inset = Math.max(1,cell*.085), s = cell-2*inset;
    ctx.globalAlpha = .42; ctx.strokeStyle = color; ctx.lineWidth = 1;
    for (let k = 1; k < p.plan.body.length; k++) {
      const c = p.plan.body[k];
      ctx.strokeRect(g.x+c.x*cell+inset,g.y+c.y*cell+inset,s,s);
    }
    const head = p.plan.body[0], v = p.plan.direction;
    ctx.globalAlpha = .88; ctx.fillStyle = color;
    ctx.fillRect(g.x+head.x*cell+inset,g.y+head.y*cell+inset,s,s);
    const cx = g.x+(head.x+.5)*cell, cy = g.y+(head.y+.5)*cell, along = cell*.23, across = cell*.18;
    ctx.globalAlpha = 1; ctx.strokeStyle = palette.board; ctx.lineWidth = Math.max(1.5,cell*.09);
    ctx.beginPath();
    ctx.moveTo(cx-v[0]*along,cy-v[1]*along); ctx.lineTo(cx+v[0]*along,cy+v[1]*along);
    ctx.moveTo(cx+v[1]*across,cy-v[0]*across); ctx.lineTo(cx+v[0]*along,cy+v[1]*along);
    ctx.lineTo(cx-v[1]*across,cy+v[0]*across);
    ctx.stroke();
  }

  function text(str, x, y, size, color, alpha=1) {
    ctx.globalAlpha = alpha; ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = 'normal '+Math.round(size)+'px Georgia,"Times New Roman",serif';
    ctx.fillText(str,x,y);
  }

  let hatchPattern = null;
  function getHatchPattern() {
    if (hatchPattern) return hatchPattern;
    const scale = 2;
    const pat = document.createElement('canvas');
    pat.width = 12 * scale; pat.height = 12 * scale;
    const pctx = pat.getContext('2d');
    pctx.scale(scale, scale);
    pctx.strokeStyle = 'rgba(217,119,87,0.38)';
    pctx.lineWidth = 1.15;
    pctx.beginPath();
    pctx.moveTo(-2, 10); pctx.lineTo(10, -2);
    pctx.moveTo(2, 14); pctx.lineTo(14, 2);
    pctx.stroke();
    const p = ctx.createPattern(pat, 'repeat');
    if (p && p.setTransform && typeof DOMMatrix !== 'undefined') {
      p.setTransform(new DOMMatrix().scale(1 / scale, 1 / scale));
    }
    hatchPattern = p;
    return hatchPattern;
  }

  function drawShrinkVisuals(g, cell, dim) {
    let visX = shrinkX, visY = shrinkY;
    if (shrinkAnimMs > 0) {
      const u = 1 - shrinkAnimMs / SHRINK_ANIM_DUR;
      const ease = 1 - (1 - u) * (1 - u) * (1 - u);
      visX = shrinkAnimFromX + (shrinkX - shrinkAnimFromX) * ease;
      visY = shrinkAnimFromY + (shrinkY - shrinkAnimFromY) * ease;
    }
    const bx = visX * cell, by = visY * cell;
    const liveX = g.x + bx, liveY = g.y + by;
    const liveW = g.width - 2 * bx, liveH = g.height - 2 * by;

    // 1) Closed dead zone: dark shroud + Retina-sharp terracotta hatching + inward shadow + glowing perimeter & corner brackets
    if (visX > 0.001 || visY > 0.001) {
      const fillClosed = style => {
        ctx.fillStyle = style;
        if (by > 0) {
          ctx.fillRect(g.x, g.y, g.width, by);
          ctx.fillRect(g.x, g.y + g.height - by, g.width, by);
        }
        if (bx > 0) {
          ctx.fillRect(g.x, g.y + by, bx, g.height - 2 * by);
          ctx.fillRect(g.x + g.width - bx, g.y + by, bx, g.height - 2 * by);
        }
      };
      ctx.globalAlpha = dim * .72;
      fillClosed('#040403');
      ctx.globalAlpha = dim * .14;
      fillClosed(palette.orange);
      const pat = getHatchPattern();
      if (pat) {
        ctx.globalAlpha = dim * .92;
        fillClosed(pat);
      }

      // Subtle inward vignette glow cast along the inner rim of the live arena
      const rim = Math.min(cell * 1.15, liveW * .22, liveH * .22);
      if (rim > 2) {
        ctx.globalAlpha = dim * .18;
        const gTop = ctx.createLinearGradient(0, liveY, 0, liveY + rim);
        gTop.addColorStop(0, palette.orange); gTop.addColorStop(1, 'rgba(217,119,87,0)');
        ctx.fillStyle = gTop; ctx.fillRect(liveX, liveY, liveW, rim);
        const gBot = ctx.createLinearGradient(0, liveY + liveH, 0, liveY + liveH - rim);
        gBot.addColorStop(0, palette.orange); gBot.addColorStop(1, 'rgba(217,119,87,0)');
        ctx.fillStyle = gBot; ctx.fillRect(liveX, liveY + liveH - rim, liveW, rim);
        const gL = ctx.createLinearGradient(liveX, 0, liveX + rim, 0);
        gL.addColorStop(0, palette.orange); gL.addColorStop(1, 'rgba(217,119,87,0)');
        ctx.fillStyle = gL; ctx.fillRect(liveX, liveY, rim, liveH);
        const gR = ctx.createLinearGradient(liveX + liveW, 0, liveX + liveW - rim, 0);
        gR.addColorStop(0, palette.orange); gR.addColorStop(1, 'rgba(217,119,87,0)');
        ctx.fillStyle = gR; ctx.fillRect(liveX + liveW - rim, liveY, rim, liveH);
      }

      const inSD = isSuddenDeath();
      const breathe = (inSD && !reducedMotion) ? (.62 + .32 * Math.sin(matchTime * 0.0055)) : 1;
      // Soft outer glow halo around active arena
      ctx.globalAlpha = dim * (inSD ? .28 * breathe : .22);
      ctx.strokeStyle = inSD ? palette.yellow : palette.orange;
      ctx.lineWidth = Math.max(4, cell * .30);
      ctx.strokeRect(liveX - .5, liveY - .5, liveW + 1, liveH + 1);

      // Crisp inner perimeter line
      ctx.globalAlpha = dim * (inSD ? .92 * breathe : .88);
      ctx.strokeStyle = palette.orange;
      ctx.lineWidth = Math.max(1.5, cell * .10);
      ctx.strokeRect(liveX - .5, liveY - .5, liveW + 1, liveH + 1);

      // Minimal architectural corner brackets on the live zone
      const brk = Math.min(Math.max(8, cell * .9), liveW * .26, liveH * .26);
      ctx.globalAlpha = dim * (inSD ? .96 : .82);
      ctx.strokeStyle = inSD ? palette.yellow : palette.orange;
      ctx.lineWidth = Math.max(1.8, cell * .12);
      ctx.beginPath();
      ctx.moveTo(liveX, liveY + brk); ctx.lineTo(liveX, liveY); ctx.lineTo(liveX + brk, liveY);
      ctx.moveTo(liveX + liveW - brk, liveY); ctx.lineTo(liveX + liveW, liveY); ctx.lineTo(liveX + liveW, liveY + brk);
      ctx.moveTo(liveX, liveY + liveH - brk); ctx.lineTo(liveX, liveY + liveH); ctx.lineTo(liveX + brk, liveY + liveH);
      ctx.moveTo(liveX + liveW - brk, liveY + liveH); ctx.lineTo(liveX + liveW, liveY + liveH); ctx.lineTo(liveX + liveW, liveY + liveH - brk);
      ctx.stroke();

      // Impact lock-in flash right after a wall contraction or Final 10×10 lock
      if (shrinkFlashMs > 0) {
        const fProg = Math.min(1, shrinkFlashMs / 420);
        const expand = (1 - fProg) * cell * .62;
        ctx.globalAlpha = dim * fProg * .78;
        ctx.strokeStyle = palette.yellow;
        ctx.lineWidth = Math.max(2, cell * .17 * fProg);
        ctx.strokeRect(liveX - expand, liveY - expand, liveW + 2 * expand, liveH + 2 * expand);
      }
    }

    // 2) 3-second incoming collapse warning: pulsing danger band + crisp next-boundary line + spaced inward chevrons + countdown
    if (isShrinkWarning() && (state === 'running' || (state === 'paused' && pausedPhase === 'running'))) {
      const exactBx = shrinkX * cell, exactBy = shrinkY * cell;
      const exX = g.x + exactBx, exY = g.y + exactBy;
      const exW = g.width - 2 * exactBx, exH = g.height - 2 * exactBy;
      const d = nextShrinkDelta();
      const wx = d.dx * cell, wy = d.dy * cell;
      const prog = 1 - Math.max(0, Math.min(1, shrinkLeft / SHRINK_WARN_MS));
      const pulse = reducedMotion ? 0.5 : (0.5 + 0.5 * Math.sin(prog * Math.PI * 6));
      ctx.globalAlpha = dim * (.14 + .16 * prog + .09 * pulse);
      ctx.fillStyle = palette.orange;
      if (wy > 0) {
        ctx.fillRect(exX, exY, exW, wy);
        ctx.fillRect(exX, exY + exH - wy, exW, wy);
      }
      if (wx > 0) {
        ctx.fillRect(exX, exY + wy, wx, exH - 2 * wy);
        ctx.fillRect(exX + exW - wx, exY + wy, wx, exH - 2 * wy);
      }

      // Next inner safe boundary dashed line
      ctx.save();
      ctx.globalAlpha = dim * (.58 + .34 * prog);
      ctx.strokeStyle = prog > .66 ? palette.yellow : palette.orange;
      ctx.lineWidth = Math.max(1.25, cell * .085);
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(exX + wx - .5, exY + wy - .5, exW - 2 * wx + 1, exH - 2 * wy + 1);
      ctx.restore();

      // Evenly spaced inward-pointing chevron arrows along every collapsing side
      const chev = Math.max(3.5, cell * .26);
      const drift = reducedMotion ? 0 : ((1 - pulse) * Math.max(1.5, cell * .12));
      ctx.globalAlpha = dim * (.48 + .44 * prog);
      ctx.strokeStyle = prog > .66 ? palette.yellow : palette.orange;
      ctx.lineWidth = Math.max(1.3, cell * .09);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath();
      const hCount = Math.max(1, Math.min(5, Math.floor(exW / (cell * 11))));
      const vCount = Math.max(1, Math.min(3, Math.floor(exH / (cell * 11))));
      if (wy > 0) {
        const ty = exY + wy * .5 + drift;
        const by2 = exY + exH - wy * .5 - drift;
        for (let k = 1; k <= hCount; k++) {
          const mx = exX + (exW * k) / (hCount + 1);
          // Skip exact center on top edge if countdown label occupies it
          if (!(hCount % 2 === 1 && k === (hCount + 1) / 2)) {
            ctx.moveTo(mx - chev, ty - chev * .55); ctx.lineTo(mx, ty + chev * .45); ctx.lineTo(mx + chev, ty - chev * .55);
          }
          ctx.moveTo(mx - chev, by2 + chev * .55); ctx.lineTo(mx, by2 - chev * .45); ctx.lineTo(mx + chev, by2 + chev * .55);
        }
      }
      if (wx > 0) {
        const lx = exX + wx * .5 + drift;
        const rx = exX + exW - wx * .5 - drift;
        for (let k = 1; k <= vCount; k++) {
          const my = exY + (exH * k) / (vCount + 1);
          ctx.moveTo(lx - chev * .55, my - chev); ctx.lineTo(lx + chev * .45, my); ctx.lineTo(lx - chev * .55, my + chev);
          ctx.moveTo(rx + chev * .55, my - chev); ctx.lineTo(rx - chev * .45, my); ctx.lineTo(rx + chev * .55, my + chev);
        }
      }
      ctx.stroke();

      // Subtle peripheral countdown numeral on the top warning edge so eyes stay on the board
      if (wy > 0) {
        const sec = Math.max(1, Math.ceil(shrinkLeft / 1000));
        text(String(sec), exX + exW / 2, exY + wy * .5, Math.max(10, cell * .76), prog > .66 ? palette.yellow : palette.white, dim * (.72 + .24 * pulse));
      }
    }
  }

  function draw() {
    if (!geometry || !players.length) return;
    const g = geometry, cell = g.cell;
    ctx.globalAlpha = 1; ctx.fillStyle = palette.background; ctx.fillRect(0,0,innerWidth,innerHeight);
    if (gridCache) {
      ctx.drawImage(gridCache.canvas, g.x - gridCache.pad, g.y - gridCache.pad, gridCache.w, gridCache.h);
    } else {
      ctx.fillStyle = '#0e0e0d'; ctx.fillRect(g.x,g.y,g.width,g.height);
    }

    if (window.SnakeAI && window.snakeLabState.overlay.enabled && state !== 'ready') {
      window.SnakeAI.drawMultiOverlay(ctx, g, cols, rows, lastBoardVoronoi, lastAIDebugs, COLORS, window.snakeLabState.overlay);
    }

    const dim = state === 'paused' ? .43 : (state === 'over' ? .58 : 1);
    drawShrinkVisuals(g, cell, dim);
    window.SnakeShared.drawObstaclesBatched(ctx, g, obstacles, matchTime, dim, palette.white);
    if (foods.length) {
      const fs = cell * .62, fo = (cell - fs) / 2, fr = Math.max(1.5, cell * .11);
      ctx.fillStyle = palette.yellow;
      ctx.globalAlpha = dim * .15;
      ctx.beginPath();
      for (let i = 0; i < foods.length; i++) {
        const fx = g.x + foods[i].x * cell + fo, fy = g.y + foods[i].y * cell + fo;
        ctx.roundRect(fx - 2, fy - 2, fs + 4, fs + 4, fr + 1);
      }
      ctx.fill();
      ctx.globalAlpha = dim;
      ctx.beginPath();
      for (let i = 0; i < foods.length; i++) {
        const fx = g.x + foods[i].x * cell + fo, fy = g.y + foods[i].y * cell + fo;
        ctx.roundRect(fx, fy, fs, fs, fr);
      }
      ctx.fill();
      let hasDrop = false;
      for (let i = 0; i < foods.length; i++) if (foods[i].drop) { hasDrop = true; break; }
      if (hasDrop) {
        ctx.globalAlpha = dim * .45; ctx.strokeStyle = palette.yellow; ctx.lineWidth = 1;
        ctx.beginPath();
        for (let i = 0; i < foods.length; i++) {
          if (!foods[i].drop) continue;
          const fx = g.x + foods[i].x * cell + fo, fy = g.y + foods[i].y * cell + fo;
          ctx.roundRect(fx - 2.5, fy - 2.5, fs + 5, fs + 5, fr + 1.5);
        }
        ctx.stroke();
      }
    }
    const frozenRun = state === 'running' || (state === 'paused' && pausedPhase === 'running');
    const subFrac = frozenRun ? Math.min(1, accumulator / (stepInterval() / 3)) : 1;
    players.forEach((p,i) => {
      const col = COLORS[i % COLORS.length];
      if (p.ghost) drawSnake(p.ghost.body,p.ghost.prevTail,p.ghost.dir,1,col,dim*.6*(1-p.ghost.age/600),0,false);
      if (p.alive) {
        const sFrac = (p.invuln > 0 && frozenRun) ? Math.max(0, Math.min(1, p.invuln / INVULN_MS)) : 0;
        const rate = p.sprinting ? 3 : 2;
        const tSnake = p.moved ? (frozenRun ? Math.min(1, (p.movePhase + subFrac * rate) / 6) : 1) : 1;
        drawSnake(p.body,p.prevTail,p.dir,tSnake,col,dim,sFrac,!!(p.sprinting && frozenRun));
      } else if (p.plan && !p.eliminated) drawPreview(p,col);
    });
    players.forEach((p,i) => {
      if (!p.crashPop) return;
      const col = COLORS[i % COLORS.length];
      const prog = Math.min(1, p.crashPop.age / 850);
      const ease = 1 - (1 - prog) * (1 - prog);
      const alpha = dim * (prog < .35 ? .95 : .95 * (1 - (prog - .35) / .65));
      const px = Math.max(g.x + cell * 1.1, Math.min(g.x + g.width - cell * 1.1, g.x + (p.crashPop.x + .5) * cell));
      const py = Math.max(g.y + cell * .9, g.y + (p.crashPop.y + .5) * cell - cell * 1.4 * ease);
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.font = 'normal ' + Math.max(12, Math.round(cell * .95)) + 'px Georgia,"Times New Roman",serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = Math.max(2.5, cell * .18); ctx.lineJoin = 'round';
      ctx.strokeStyle = palette.board;
      ctx.strokeText(p.crashPop.label, px, py);
      ctx.fillStyle = col;
      ctx.fillText(p.crashPop.label, px, py);
      ctx.restore();
    });
    const cx = g.x+g.width/2, cy = g.y+g.height/2;
    const drawPlaque = (wMax, hBox) => {
      const pw = Math.min(g.width - 28, wMax), ph = Math.min(g.height - 24, hBox);
      ctx.globalAlpha = .78; ctx.fillStyle = '#090909';
      ctx.beginPath(); ctx.roundRect(cx - pw / 2, cy - ph / 2, pw, ph, 6); ctx.fill();
      ctx.globalAlpha = .14; ctx.strokeStyle = palette.white; ctx.lineWidth = 1; ctx.stroke();
    };
    if (state === 'ready') {
      drawPlaque(Math.max(360, cell * 30), Math.max(106, cell * 7.4));
      text('Press Space or tap to start',cx,cy-cell*1.6,Math.min(30,cell*1.75),palette.white,.94);
      const obsTag = obstacleCount > 0 ? (' · ' + obstacleCount + ' Obs') : '';
      const modeTag = (isSurvival()
        ? ('Survival · Decay ' + (decayTier === 'off' ? 'Off' : decayTier[0].toUpperCase() + decayTier.slice(1)))
        : (matchMinutes + 'm Timed')) + obsTag;
      const summary = roster.length <= 3
        ? roster.map((r,i) => playerFullName(i)).join('  vs  ') + '  ·  ' + modeTag
        : (humanCount + (humanCount === 1 ? ' Human' : ' Humans') + '  ·  ' + aiTiers.length + ' AI  ·  ' + modeTag);
      text(summary,cx,cy+cell*.6,Math.min(15.5,cell*.9),palette.white,.62);
      text('Click AI tier badges above · R reset · V overlay · L AI Lab',cx,cy+cell*2.4,Math.min(13.5,cell*.8),palette.white,.42);
    } else if (state === 'countdown') {
      text(String(Math.max(1,Math.ceil(countdownLeft/1000))),cx,cy,Math.min(96,cell*5),palette.white,.85);
    } else if (state === 'paused') {
      drawPlaque(Math.max(260, cell * 20), Math.max(78, cell * 5.2));
      text('Paused',cx,cy-cell*.7,Math.min(34,cell*1.95),palette.white,.94);
      text('Space or tap to resume · R to reset',cx,cy+cell*1.3,Math.min(15.5,cell*.9),palette.white,.6);
    }
    ctx.globalAlpha = 1;
  }

  const settings = document.getElementById('settings2'), help = document.getElementById('help2');
  const settingRows = Array.from(settings.querySelectorAll('.setting'));
  let selectedSetting = 0;
  function renderSettings() {
    document.getElementById('music-value2').textContent = preferences.music ? 'On' : 'Off';
    document.getElementById('sound-value2').textContent = preferences.sound ? 'On' : 'Off';
    const percent = Math.round(preferences.volume*100);
    document.getElementById('volume-value2').textContent = percent+'%';
    document.getElementById('volume-fill2').style.width = percent+'%';
    settingRows.forEach((row,index) => row.classList.toggle('selected',index===selectedSetting));
  }
  function savePreferences() {
    try { localStorage.setItem('snake-audio-v1',JSON.stringify(preferences)); } catch (_) {}
    renderSettings(); audio.sync();
  }
  function selectSetting(index) {
    selectedSetting = (index+settingRows.length)%settingRows.length;
    renderSettings(); settingRows[selectedSetting].focus({preventScroll:true});
  }
  function changeSetting(amount) {
    if (selectedSetting===0) preferences.music = !preferences.music;
    if (selectedSetting===1) preferences.sound = !preferences.sound;
    if (selectedSetting===2) preferences.volume = Math.max(0,Math.min(1,Math.round((preferences.volume+amount*.05)*100)/100));
    savePreferences();
  }
  const changeVolume = amount => {
    preferences.volume = Math.max(0,Math.min(1,Math.round((preferences.volume+amount)*100)/100));
    savePreferences();
  };
  function openSettings() {
    if (settings.open) return;
    clearSprintInputs();
    resumeAfterSettings = activePlay() || (help.open && resumeAfterHelp);
    if (help.open) { resumeAfterHelp = false; help.close(); }
    if (activePlay()) setState('paused');
    audio.unlock(); selectedSetting = 0; settings.showModal(); selectSetting(0);
  }
  function openHelp() {
    if (help.open) return;
    clearSprintInputs();
    resumeAfterHelp = activePlay() || (settings.open && resumeAfterSettings);
    if (settings.open) { resumeAfterSettings = false; settings.close(); }
    if (activePlay()) setState('paused');
    audio.unlock(); help.showModal(); document.getElementById('help-close2').focus({preventScroll:true});
  }
  document.getElementById('settings-button2').addEventListener('click',openSettings);
  document.getElementById('settings-close2').addEventListener('click',() => settings.close());
  document.getElementById('help-button2').addEventListener('click',openHelp);
  document.getElementById('help-close2').addEventListener('click',() => help.close());
  help.addEventListener('close', () => {
    if (resumeAfterHelp && !document.hidden && document.hasFocus() && state === 'paused') setState(pausedPhase);
    resumeAfterHelp = false;
  });
  help.addEventListener('cancel', () => { resumeAfterHelp = false; });
  settings.addEventListener('close', () => {
    if (resumeAfterSettings && !document.hidden && document.hasFocus() && state === 'paused') setState(pausedPhase);
    resumeAfterSettings = false;
  });
  settings.addEventListener('cancel', () => { resumeAfterSettings = false; });
  settingRows.forEach((row,index) => row.addEventListener('click',() => { selectSetting(index); changeSetting(1); }));
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
      else if (document.documentElement.webkitRequestFullscreen) document.documentElement.webkitRequestFullscreen();
    } catch (_) {}
  }

  addEventListener('keydown', event => {
    if (!isActive() || event.metaKey || event.ctrlKey) return;
    const isSprintCode = (SPRINT_SOLO_CODES.has(event.code) || SPRINT_P2_CODES.has(event.code)) && event.key !== '?';
    if (isSprintCode && !settings.open && !help.open && event.target !== timeNumInput) {
      if (event.target && event.target.closest && event.target.closest('#ai-lab') && /^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName)) return;
      if (event.code === 'AltRight' || (humanCount === 2 && event.code === 'Slash')) event.preventDefault();
      heldSprintCodes.add(event.code);
      return;
    }
    if (event.altKey && !heldSprintCodes.has('AltRight')) return;
    if (event.key === 'Escape' && !settings.open && !help.open && !document.getElementById('ai-lab').hidden) {
      window.snakeLabState.closeLab(); return;
    }
    if (event.target === timeNumInput) return;
    if (event.target && event.target.closest && event.target.closest('#ai-lab') && /^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName)) return;
    const key = event.key.length===1 ? event.key.toLowerCase() : event.key;
    if (key === 'p') { event.preventDefault(); if (!event.repeat && !settings.open && !help.open) window.switchPlayers(1); return; }
    if (key === 'v') { event.preventDefault(); if (!event.repeat) window.snakeLabState.toggleOverlay(); return; }
    if (key === 'l') { event.preventDefault(); if (!event.repeat) window.snakeLabState.toggleLab(); return; }
    if (['f','Tab','m','-','_','+','=','?'].includes(key)) {
      event.preventDefault();
      const isVolume = ['-','_','+','='].includes(key);
      if (event.repeat && !isVolume) return;
      audio.unlock();
      if (key==='f') toggleFullscreen();
      else if (key==='Tab') { if (settings.open) settings.close(); else openSettings(); }
      else if (key==='?') { if (help.open) help.close(); else openHelp(); }
      else if (key==='m') { preferences.music = !preferences.music; savePreferences(); }
      else changeVolume(key==='-' || key==='_' ? -.05 : .05);
      return;
    }
    if (settings.open || help.open) {
      if (event.code === 'Space') { event.preventDefault(); settings.close(); help.close(); }
      else if (settings.open && (key==='ArrowUp' || key==='ArrowDown')) { event.preventDefault(); selectSetting(selectedSetting+(key==='ArrowUp' ? -1 : 1)); }
      else if (settings.open && (key==='ArrowLeft' || key==='ArrowRight')) { event.preventDefault(); changeSetting(key==='ArrowLeft' ? -1 : 1); }
      return;
    }
    if (event.code === 'Space') {
      event.preventDefault();
      if (event.repeat) return;
      startOrRestart();
      return;
    }
    if (key === 'r' || event.code === 'KeyR') {
      event.preventDefault();
      if (!event.repeat) {
        resumeAfterSettings = false; resumeAfterHelp = false;
        if (settings.open) settings.close();
        if (help.open) help.close();
        reset();
      }
      return;
    }
    if (wasdMap[event.code]) {
      const idx = roster.indexOf('human-wasd');
      if (idx >= 0) {
        event.preventDefault();
        if (!event.repeat && (state === 'running' || state === 'countdown')) queueDirection(idx, wasdMap[event.code]);
      }
      return;
    }
    if (arrowMap[event.code]) {
      // With 2 humans, Arrows control P2; with 1 human, both WASD and Arrows control P1!
      const idx = humanCount === 1 ? roster.indexOf('human-wasd') : roster.indexOf('human-arrows');
      if (idx >= 0) {
        event.preventDefault();
        if (!event.repeat && (state === 'running' || state === 'countdown')) queueDirection(idx, arrowMap[event.code]);
      }
    }
  });

  addEventListener('keyup', event => {
    if (SPRINT_SOLO_CODES.has(event.code) || SPRINT_P2_CODES.has(event.code)) heldSprintCodes.delete(event.code);
  });

  // Touch swipe controls (Multi): continuous swipe steers Human 1 + 2nd-finger hold to sprint + tap starts/restarts
  {
    let tx = 0, ty = 0, swiped = false, lastDir = '', tracking = false;
    const SWIPE_PX = 22;
    canvas.addEventListener('touchstart', e => {
      if (!isActive() || settings.open || help.open) { tracking = false; touchSprint = false; return; }
      if (e.touches.length >= 2) { touchSprint = true; return; }
      const t = e.touches[0];
      tx = t.clientX; ty = t.clientY; swiped = false; lastDir = ''; tracking = true;
    }, { passive: true });
    canvas.addEventListener('touchmove', e => {
      if (!tracking || !isActive() || e.touches.length < 1) return;
      e.preventDefault();
      const t = e.touches[0];
      const dx = t.clientX - tx, dy = t.clientY - ty;
      if (dx * dx + dy * dy < SWIPE_PX * SWIPE_PX) return;
      const dirName = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
      tx = t.clientX; ty = t.clientY; swiped = true;
      if (dirName === lastDir) return;
      lastDir = dirName;
      const idx = roster.indexOf('human-wasd');
      if (idx >= 0 && (state === 'running' || state === 'countdown')) queueDirection(idx, dirName);
    }, { passive: false });
    canvas.addEventListener('touchend', e => {
      if (e.touches.length < 2) touchSprint = false;
      if (!tracking || !isActive() || e.touches.length > 0) return;
      tracking = false;
      if (!swiped && (state === 'ready' || state === 'over' || state === 'paused')) startOrRestart();
    }, { passive: true });
    canvas.addEventListener('touchcancel', () => { tracking = false; touchSprint = false; }, { passive: true });
  }
  window.addEventListener('blur', autoPause);
  document.addEventListener('visibilitychange', () => { if (document.hidden) autoPause(); else audio.sync(); });
  document.addEventListener('fullscreenchange',resize);
  addEventListener('resize', resize);
  renderSettings();

  const switchButtons = Array.from(hud.querySelectorAll('[data-switch]'));
  switchButtons.forEach(b => b.addEventListener('click', () => { b.blur(); window.switchPlayers(Number(b.dataset.switch)); }));
  let switchLocked = null;
  function renderSwitch(locked) {
    if (locked === switchLocked) return;
    switchLocked = locked;
    switchButtons.forEach(b => {
      const own = b.dataset.switch === ME;
      b.classList.toggle('active', own); b.setAttribute('aria-pressed', String(own));
      b.disabled = !own && locked;
      b.title = !own && locked ? 'Finish or reset this game first' : '';
    });
  }
  function reloadPreferences() {
    try { Object.assign(preferences, JSON.parse(localStorage.getItem('snake-audio-v1')) || {}); } catch (_) {}
    renderSettings(); audio.sync();
  }
  (window.snakeModes = window.snakeModes || {})[2] = {
    canLeave: () => state === 'ready' || state === 'over',
    activate() { reloadPreferences(); switchLocked = null; lastSetupSig = ''; updateHud(); resize(); startLoop(); },
    deactivate() { clearSprintInputs(); stopLoop(); audio.sync(); },
    getRoster: () => roster.slice(),
    getObstacles: () => obstacleCount,
    getConfig: () => ({
      mode: multiMode,
      roster: roster.slice(),
      obstacles: obstacleCount,
      decay: decayTier
    })
  };

  reset();
})();
