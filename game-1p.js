(function () {
  'use strict';
  const ME = '1', isActive = () => document.body.dataset.players !== '2';
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const aiToggleBtn = document.getElementById('ai-toggle-1p');
  const speedBtn = document.getElementById('speed-1p');
  const pauseBtn1 = document.getElementById('pause-1p');
  const resetBtn1 = document.getElementById('reset-1p');
  const labBtn1 = document.getElementById('lab-button1');
  let ai1P = false, aiAssisted = false, aiSpeedIdx = 0;
  const aiSpeeds = [1, 2, 5, 15];
  let lastAI1P = null;
  const lengthElement = document.getElementById('length');
  const bestElement = document.getElementById('best');
  const timeElement = document.getElementById('time');
  const timeDisplay = document.getElementById('time-display');
  const hud = document.getElementById('hud');
  const difficultySlider = document.getElementById('difficulty');
  const difficultyControl = document.getElementById('difficulty-control');
  const difficultyThumb = document.getElementById('difficulty-thumb');
  let difficultyDragging = false;
  const difficultyLabels = Array.from(document.querySelectorAll('[data-difficulty]'));
  const statusElement = document.getElementById('status');
  const settings = document.getElementById('settings');
  const help = document.getElementById('help');
  const settingRows = Array.from(settings.querySelectorAll('.setting'));
  const cellLimit = 18;
  const obstacleClearance = 10;
  const initialMargin = innerWidth < 600 ? 16 : 24;
  const rows = Math.max(18, Math.floor(Math.min(660,innerHeight-94)/cellLimit));
  const cols = Math.max(18, Math.floor(Math.min(1100,innerWidth-2*initialMargin)/cellLimit));
  const directions = { ArrowUp:[0,-1], w:[0,-1], KeyW:[0,-1], ArrowDown:[0,1], s:[0,1], KeyS:[0,1],
    ArrowLeft:[-1,0], a:[-1,0], KeyA:[-1,0], ArrowRight:[1,0], d:[1,0], KeyD:[1,0] };
  const palette = { background:'#090909', board:'#0d0d0d', white:'#f2f0e9', yellow:'#f2d34f', orange:'#d97757' };
  const SPRINT_MULT = 1.5, SPRINT_MIN_LEN = 4, SPRINT_BURN_STEPS = 8;
  const SPRINT_CODES = new Set(['ShiftLeft', 'ShiftRight', 'AltRight']);
  const sprintKeys = new Set();
  let touchSprint = false, ai1PSprint = false, sprintBurn = 0, sprintingNow = false;
  let geometry = { x:0, y:0, cell:1, width:1, height:1 };
  let snake, direction, turns, food, obstacles, state;
  let prevTail = null, moved = false; // render-only: tail cell before the last step, and whether any step has run
  let gameTime = 0, accumulator = 0, nextObstacle = 0, lastFrame = 0;
  let obstacleTarget = 0;
  let obstaclesEstablished = false;
  let obstaclesChangedDuringGrowth = false;
  const obstacleMeanLifetime = 60000, obstacleMinLifetime = 20000;
  const timedMode = 3, timedMinutes = 5, timedDuration = timedMinutes*60*1000;
  const timedInitialSpeed = 12, timedMaxSpeed = 14;
  let timeRemaining = timedDuration;
  const reviveDuration = 5000;
  let reviveElapsed = 0, revivePlan = null, deathParticles = [], reviveFlash = 0;
  let pausedPhase = 'running';
  const reducedMotion = !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const activePlay = () => state==='running' || state==='respawning';
  const canPause = () => true;
  const canChangeMode = () => state==='ready' || state==='over' || state==='won';
  let selectedSetting = 0, resumeAfterSettings = false, previousSettingState = 'ready';
  let resumeAfterHelp = false;
  let lengthTimer;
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
  const randomBetween = (a,b) => a + Math.random() * (b-a);
  const sameCell = (a,b) => !!a && !!b && a.x === b.x && a.y === b.y;
  const difficultyLevels = [
    { name:'Easy', obstacleMin:0, obstacleMax:0, initialSpeed:7, maxSpeed:9 },
    { name:'Normal', obstacleMin:20, obstacleMax:25, initialSpeed:8, maxSpeed:11 },
    { name:'Hard', obstacleMin:35, obstacleMax:40, initialSpeed:10, maxSpeed:14 }
  ];
  const modeNames = difficultyLevels.map(level => level.name).concat('Timed');
  const lastMode = modeNames.length-1;
  const bestStorageKey = 'snake-best-length-v1';
  const bestLengths = Object.fromEntries(modeNames.map(name => [name,0]));
  try {
    const stored=JSON.parse(localStorage.getItem(bestStorageKey));
    if (stored && typeof stored==='object') {
      for (const name of modeNames) {
        if (Number.isSafeInteger(stored[name]) && stored[name]>=0) bestLengths[name]=stored[name];
      }
    }
  } catch (_) {}
  // Timed inherits Hard's obstacles, with its own speed range.
  const levelForMode = index => index===timedMode ? {...difficultyLevels[2],initialSpeed:timedInitialSpeed,maxSpeed:timedMaxSpeed} : difficultyLevels[index];
  const currentLevel = () => levelForMode(difficulty);
  const obstacleShapes = [
    [[[0,0]]],
    [[[0,0],[1,0]], [[0,0],[0,1]]],
    [[[0,0],[1,0],[2,0]], [[0,0],[0,1],[0,2]],
      [[0,0],[1,0],[0,1]], [[0,0],[1,0],[1,1]],
      [[0,0],[0,1],[1,1]], [[1,0],[0,1],[1,1]]]
  ];
  const baseSpeed = difficultyLevels[0].initialSpeed;
  // One shared acceleration curve, independent of each mode's speed cap.
  const speedMilestones = [{length:2,speed:baseSpeed},{length:40,speed:baseSpeed+4}];
  let difficulty = 1;
  try {
    const stored = localStorage.getItem('snake-difficulty-v1');
    const index = Number(stored);
    if (stored !== null && Number.isInteger(index) && index >= 0 && index <= lastMode) difficulty = index;
  } catch (_) {}
  function speedAtLength(length) {
    for (let i=1;i<speedMilestones.length;i++) {
      const end=speedMilestones[i], start=speedMilestones[i-1];
      if (length <= end.length) {
        const progress=(length-start.length)/(end.length-start.length);
        return Math.floor(start.speed+(end.speed-start.speed)*progress+1e-9);
      }
    }
    const end=speedMilestones[speedMilestones.length-1], start=speedMilestones[speedMilestones.length-2];
    return Math.floor(end.speed+(length-end.length)*(end.speed-start.speed)/(end.length-start.length)+1e-9);
  }
  function lengthAtMaxSpeed(cap,startingSpeed=baseSpeed) {
    cap=baseSpeed+cap-startingSpeed;
    if (cap<=baseSpeed) return 1;
    for (let i=1;i<speedMilestones.length;i++) {
      const end=speedMilestones[i], start=speedMilestones[i-1];
      if (cap<=end.speed) return Math.ceil(start.length+(cap-start.speed)*(end.length-start.length)/(end.speed-start.speed)-1e-9);
    }
    const end=speedMilestones[speedMilestones.length-1], start=speedMilestones[speedMilestones.length-2];
    return Math.ceil(end.length+(cap-end.speed)*(end.length-start.length)/(end.speed-start.speed)-1e-9);
  }
  function movementSpeed() {
    const level=currentLevel();
    return Math.min(level.maxSpeed,level.initialSpeed+speedAtLength(snake.length)-baseSpeed);
  }
  const speedInterval = () => 1000/movementSpeed();
  function wantsSprint() {
    if (!snake || snake.length < SPRINT_MIN_LEN || state !== 'running') return false;
    return ai1P ? ai1PSprint : (sprintKeys.size > 0 || touchSprint);
  }
  const effectiveInterval = () => speedInterval() / (sprintingNow ? SPRINT_MULT : 1);
  function syncSprintMode() {
    const next = wantsSprint();
    if (next !== sprintingNow) {
      const prevInt = effectiveInterval();
      const frac = prevInt > 0 ? Math.min(1, accumulator / prevInt) : 0;
      sprintingNow = next;
      accumulator = frac * effectiveInterval();
    }
  }
  function clearSprintInputs() { sprintKeys.clear(); touchSprint = false; }
  const musicTempo = () => 88+64*(1-Math.exp(-(snake.length-1)/35));

  const audio = window.SnakeShared.createAudioEngine({
    getPrefs: () => preferences,
    shouldPlay: () => isActive() && state === 'running',
    getTempo: musicTempo
  });

  function setState(value) {
    if (value==='paused' && !canPause()) return;
    if (value==='paused' && activePlay()) pausedPhase=state;
    state = value;
    document.body.dataset.state = value;
    statusElement.textContent = { ready:'Ready', running:'Playing', respawning:'Reviving', paused:'Paused', over:'Game over', won:'Complete' }[value];
    if (value==='running') updateBest(true);
    audio.sync();
    renderDifficulty();
    renderAI1P();
  }
  function updateLength(record=false) {
    lengthElement.textContent = String(snake.length);
    lengthElement.setAttribute('aria-label','Length: ' + snake.length);
    updateBest(record);
  }
  function updateBest(record=false) {
    const mode=modeNames[difficulty];
    if (record && !aiAssisted && snake.length>bestLengths[mode]) {
      bestLengths[mode]=snake.length;
      try { localStorage.setItem(bestStorageKey,JSON.stringify(bestLengths)); } catch (_) {}
    }
    bestElement.textContent=bestLengths[mode] ? String(bestLengths[mode]) : '—';
    bestElement.setAttribute('aria-label',mode+' best length: '+(bestLengths[mode] || 'none'));
  }
  function renderAI1P() {
    aiToggleBtn.classList.toggle('accent', ai1P);
    aiToggleBtn.setAttribute('aria-pressed', String(ai1P));
    aiToggleBtn.textContent = ai1P ? 'AI · On' : 'AI';
    speedBtn.hidden = !ai1P;
    speedBtn.textContent = aiSpeeds[aiSpeedIdx] + '×';
    const pausable = activePlay() || state === 'paused';
    pauseBtn1.hidden = !pausable;
    pauseBtn1.textContent = state === 'paused' ? 'Resume' : 'Pause';
    pauseBtn1.classList.toggle('accent', state === 'paused');
    resetBtn1.hidden = state === 'ready';
  }
  pauseBtn1.addEventListener('click', () => {
    pauseBtn1.blur();
    audio.unlock();
    if (activePlay()) setState('paused');
    else if (state === 'paused') setState(pausedPhase);
  });
  aiToggleBtn.addEventListener('click', () => {
    aiToggleBtn.blur();
    ai1P = !ai1P;
    if (ai1P && activePlay()) aiAssisted = true;
    renderAI1P();
  });
  speedBtn.addEventListener('click', () => {
    speedBtn.blur();
    aiSpeedIdx = (aiSpeedIdx + 1) % aiSpeeds.length;
    renderAI1P();
  });
  resetBtn1.addEventListener('click', () => {
    resetBtn1.blur();
    if (settings.open) { resumeAfterSettings=false; closeSettings(); }
    if (help.open) { resumeAfterHelp=false; closeHelp(); }
    reset(false);
  });
  labBtn1.addEventListener('click', () => { labBtn1.blur(); window.snakeLabState.toggleLab(); });
  function updateTimer() {
    timeDisplay.hidden = difficulty!==timedMode;
    const seconds = Math.ceil(timeRemaining/1000);
    const display = Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
    if (timeElement.textContent!==display) {
      timeElement.textContent = display;
      timeElement.setAttribute('aria-label','Time remaining: '+display);
    }
    timeElement.classList.toggle('ending',seconds<=15);
  }
  function reset(start) {
    const headX = Math.floor(cols*.34), headY = Math.floor(rows/2);
    snake = [{ x:headX, y:headY }, { x:headX-1, y:headY }]; moved=false; prevTail={ ...snake[1] };
    audio.resetMusic();
    direction = [1,0]; turns = []; obstacles = [];
    obstacleTarget = chooseObstacleTarget();
    obstaclesEstablished = false;
    obstaclesChangedDuringGrowth = false;
    gameTime = 0; accumulator = 0; nextObstacle = 1000;
    timeRemaining = timedDuration;
    reviveElapsed=0; revivePlan=null; deathParticles=[]; reviveFlash=0; pausedPhase='running';
    aiAssisted = ai1P; lastAI1P = null; window.snakeLabState.telemetry1P = null;
    ai1PSprint = false; sprintBurn = 0; sprintingNow = false; clearSprintInputs();
    food = { x:Math.min(cols-3,headX+9), y:headY };
    updateLength(); updateTimer(); renderAI1P(); setState(start ? 'running' : 'ready');
  }
  function occupiedCells() { return snake.concat(obstacles.flatMap(obstacle => obstacle.cells)); }
  function chooseObstacleTarget() {
    const level = currentLevel();
    const minimumTarget = Math.ceil((level.obstacleMin+level.obstacleMax)/2);
    return Math.floor(randomBetween(minimumTarget,level.obstacleMax+1));
  }
  const obstacleSpawnInterval = () => obstacleTarget ? randomBetween(.8,1.2)*30000/obstacleTarget : Infinity;
  const obstacleChangeInterval = () => randomBetween(.8,1.2)*obstacleMeanLifetime/(2*Math.max(1,obstacles.length));
  function freeCells(minDistance, avoidFood) {
    const cells = [], occupied = new Set(occupiedCells().map(p => p.x + ',' + p.y));
    for (let y=0;y<rows;y++) for (let x=0;x<cols;x++) {
      if (occupied.has(x + ',' + y) || (avoidFood && sameCell({x:x,y:y},food))) continue;
      if (Math.abs(x-snake[0].x) + Math.abs(y-snake[0].y) < minDistance) continue;
      cells.push({x:x,y:y});
    }
    return cells;
  }
  function chooseFood() {
    const cells = freeCells(0,false);
    if (cells.length) return cells[Math.floor(Math.random()*cells.length)];
    // Obstacles can expire: this is a win whenever zero free cells remain and no obstacles are on the board.
    if (!obstacles.length) { setState('won'); return null; }
    return null;
  }
  function advanceObstacles() {
    if (!obstacleTarget) return;
    const expired=obstacles.findIndex(p => p.expires<=gameTime);
    if (expired>=0) obstacles.splice(expired,1);
    if (!food && state === 'running') food = chooseFood();
    if (gameTime < nextObstacle) return;
    const level=currentLevel();
    const removable=obstacles.filter(obstacle => obstacle.expires===Infinity &&
      gameTime-obstacle.born>=obstacleMinLifetime);
    if (!obstaclesEstablished || obstacles.length<level.obstacleMin) {
      nextObstacle=gameTime+obstacleSpawnInterval();
      const removeDuringGrowth=!obstaclesEstablished && removable.length && obstacles.length>1 &&
        (!obstaclesChangedDuringGrowth || Math.random()<.15);
      if (removeDuringGrowth) {
        removeObstacleGroup(removable);
        obstaclesChangedDuringGrowth=true;
      } else if (obstacles.length<obstacleTarget) addObstacleGroup();
      if (obstacles.length>=obstacleTarget) {
        obstaclesEstablished=true;
        nextObstacle=gameTime+obstacleChangeInterval();
      }
      return;
    }
    // Two single-group events (a birth and a death) per average lifetime preserve the mean count.
    nextObstacle=gameTime+obstacleChangeInterval();
    const add=obstacles.length<level.obstacleMax &&
      (obstacles.length<=level.obstacleMin || !removable.length || Math.random()<.5);
    if (add) addObstacleGroup();
    else if (obstacles.length>level.obstacleMin && removable.length) {
      removeObstacleGroup(removable);
    }
  }
  function removeObstacleGroup(groups) {
    const obstacle=groups[Math.floor(Math.random()*groups.length)];
    obstacle.expires=gameTime+350;
  }
  function addObstacleGroup() {
    const cells=chooseObstacleCells();
    if (cells) obstacles.push({cells,born:gameTime,expires:Infinity});
  }
  function chooseObstacleCells() {
    const occupied = new Set(occupiedCells().map(p => p.x + ',' + p.y));
    const options = obstacleShapes[Math.floor(Math.random()*obstacleShapes.length)];
    const shape = options[Math.floor(Math.random()*options.length)];
    for (let attempt=0;attempt<32;attempt++) {
      const x = Math.floor(Math.random()*cols), y = Math.floor(Math.random()*rows);
      const cells = shape.map(offset => ({ x:x+offset[0], y:y+offset[1] }));
      if (cells.some(cell => cell.x >= cols || cell.y >= rows ||
          occupied.has(cell.x + ',' + cell.y) || sameCell(cell,food) ||
          Math.abs(cell.x-snake[0].x) + Math.abs(cell.y-snake[0].y) < obstacleClearance)) continue;
      return cells;
    }
    const cells = freeCells(obstacleClearance,true);
    return cells.length ? [cells[Math.floor(Math.random()*cells.length)]] : null;
  }
  function queueDirection(vector) {
    const previous = turns.length ? turns[turns.length-1] : direction;
    if (vector[0] === -previous[0] && vector[1] === -previous[1]) return;
    if (vector[0] === previous[0] && vector[1] === previous[1]) return;
    if (turns.length < 2) turns.push(vector);
  }
  function planRevival() {
    const length=snake.length;
    const blocked=new Uint8Array(cols*rows);
    for (const o of obstacles) for (const p of o.cells) blocked[p.y*cols+p.x]=1;
    let best=window.snakePlaceBody(cols,rows,length,blocked);
    // A nearly full board may admit no compact body; fall back to the first cells of a row-by-row path.
    if (!best) {
      const path=[];
      for (let y=0;y<rows;y++) for (let i=0;i<cols;i++) path.push({x:y%2 ? cols-1-i : i,y});
      const end=length-1, head=path[end], next=path[Math.min(end+1,path.length-1)];
      best={body:path.slice(0,length).reverse(),direction:[next.x-head.x,next.y-head.y]};
    }
    const head=best.body[0], vector=best.direction;
    const bodyCells=new Set(best.body.map(cell => cell.x+','+cell.y));
    for (let d=1;d<=8;d++) bodyCells.add((head.x+vector[0]*d)+','+(head.y+vector[1]*d));
    obstacles=obstacles.filter(o => !o.cells.some(cell => bodyCells.has(cell.x+','+cell.y) ||
      Math.abs(cell.x-head.x)+Math.abs(cell.y-head.y)<obstacleClearance));
    return {body:best.body,direction:vector};
  }
  function beginRevival() {
    reviveElapsed=0; revivePlan=planRevival();
    deathParticles=reducedMotion ? [] : snake.filter((_,index) => index%Math.max(1,Math.ceil(snake.length/80))===0)
      .map(cell => ({cell:{...cell},dx:randomBetween(-1,1),dy:randomBetween(-1,1),size:randomBetween(.12,.25)}));
    turns=[]; setState('respawning'); audio.end();
  }
  function finishRevival() {
    snake=revivePlan.body; direction=revivePlan.direction; turns=[]; accumulator=0; moved=false; prevTail={ ...snake[snake.length-1] };
    ai1PSprint=false; sprintBurn=0; sprintingNow=false; clearSprintInputs();
    if (!food || snake.some(cell => sameCell(cell,food))) food=chooseFood();
    revivePlan=null; deathParticles=[]; reviveFlash=reducedMotion ? 0 : 450;
    updateLength(); setState('running'); audio.revive();
  }
  function step() {
    if (ai1P && window.SnakeAI) {
      aiAssisted = true;
      const res = window.SnakeAI.choose1P({
        cols, rows, snake, direction, food, obstacles,
        difficulty, timedMode, timeRemaining
      }, { overlay: window.snakeLabState.overlay.enabled });
      direction = res.dir;
      ai1PSprint = !!res.sprint && snake.length >= SPRINT_MIN_LEN;
      turns = [];
      lastAI1P = res;
      window.snakeLabState.telemetry1P = {
        solver: difficulty === 0 ? 'Hamiltonian Shortcuts' : 'Time-Aware Tail-Safe',
        intent: ai1PSprint ? (res.intent + ' · Sprint') : res.intent,
        safeCount: res.debug ? res.debug.safeCount : 0,
        latencyMs: res.latencyMs,
        length: snake.length,
        boardCells: cols * rows
      };
    } else if (turns.length) {
      direction = turns.shift();
    }
    const head = { x:snake[0].x+direction[0], y:snake[0].y+direction[1] };
    const eating = sameCell(head,food);
    const body = eating ? snake : snake.slice(0,-1);
    if (head.x < 0 || head.x >= cols || head.y < 0 || head.y >= rows ||
        body.some(p => sameCell(p,head)) || obstacles.some(obstacle => obstacle.cells.some(p => sameCell(p,head)))) {
      if (difficulty===timedMode) beginRevival();
      else { setState('over'); audio.end(); }
      return;
    }
    snake.unshift(head); moved=true;
    if (eating) {
      snake.push({ ...snake[snake.length-1] }); // growth of 2: head advance + one held tail cell
      updateLength(true); audio.eat();
      lengthElement.classList.remove('pop');
      clearTimeout(lengthTimer);
      void lengthElement.offsetWidth;
      lengthElement.classList.add('pop');
      lengthTimer = setTimeout(() => lengthElement.classList.remove('pop'),240);
      food = chooseFood();
      prevTail = { ...snake[snake.length-1] };
    } else prevTail = snake.pop();
    if (sprintingNow && snake.length >= SPRINT_MIN_LEN) {
      sprintBurn++;
      if (sprintBurn >= SPRINT_BURN_STEPS) {
        sprintBurn = 0;
        if (snake.length > SPRINT_MIN_LEN - 1) {
          snake.pop();
          prevTail = { ...snake[snake.length - 1] };
          updateLength();
        }
      }
    } else if (!sprintingNow) {
      sprintBurn = 0;
    }
    syncSprintMode();
  }
  let gridCache = null, rafId = 0;
  function resize() {
    const w = innerWidth, h = innerHeight, dpr = Math.min(devicePixelRatio || 1,3);
    canvas.width = Math.round(w*dpr); canvas.height = Math.round(h*dpr);
    ctx.setTransform(dpr,0,0,dpr,0,0);
    const margin = w < 600 ? 16 : 24;
    const header = Math.max(68,Math.min(80,h*.075),hud.offsetHeight+28);
    const cell = Math.max(1,Math.floor(Math.min(cellLimit,(w-2*margin)/cols,(h-header-margin)/rows)));
    const width = cell*cols, height = cell*rows;
    geometry = { x:Math.floor((w-width)/2), y:Math.floor(header+(h-header-height)/2),
      cell:cell, width:width, height:height };
    gridCache = window.SnakeShared.createGridCache(geometry, cols, rows, dpr);
    hud.style.top = Math.max(12,geometry.y-Math.max(48,hud.offsetHeight+12)) + 'px';
    hud.style.left = geometry.x + 'px';
    hud.style.right = (w-geometry.x-width) + 'px';
    draw();
  }
  function draw() {
    if (!geometry) return;
    const g = geometry, cell = g.cell, inset = Math.max(1,cell*.085);
    ctx.globalAlpha = 1; ctx.fillStyle = palette.background; ctx.fillRect(0,0,innerWidth,innerHeight);
    if (gridCache) {
      ctx.drawImage(gridCache.canvas, g.x - gridCache.pad, g.y - gridCache.pad, gridCache.w, gridCache.h);
    } else {
      ctx.fillStyle = '#0e0e0d'; ctx.fillRect(g.x,g.y,g.width,g.height);
    }
    if (ai1P && lastAI1P && window.SnakeAI && window.snakeLabState.overlay.enabled) {
      window.SnakeAI.draw1POverlay(ctx, geometry, cols, rows, lastAI1P.debug, window.snakeLabState.overlay);
    }
    const reviving=state==='respawning' || (state==='paused' && pausedPhase==='respawning');
    const dim = state === 'paused' ? .43 : (state === 'over' ? .58 : (reviving ? .3 : 1));
    window.SnakeShared.drawObstaclesBatched(ctx, g, obstacles, gameTime, dim, palette.white);
    ctx.globalAlpha = dim;
    if (food) {
      const size=cell*.62, offset=(cell-size)/2;
      const fx = g.x+food.x*cell+offset, fy = g.y+food.y*cell+offset;
      ctx.globalAlpha = dim * .16; ctx.fillStyle = palette.yellow;
      ctx.beginPath(); ctx.roundRect(fx-2.5, fy-2.5, size+5, size+5, Math.max(2, cell*.18)); ctx.fill();
      ctx.globalAlpha = dim; ctx.fillStyle = palette.yellow;
      ctx.beginPath(); ctx.roundRect(fx, fy, size, size, Math.max(1.5, cell*.11)); ctx.fill();
    }
    // Logical state advances in whole cells; slide each segment from its previous cell to its current one.
    const sliding = moved && (state==='running' || (state==='paused' && pausedPhase==='running'));
    const t = sliding ? Math.min(1,accumulator/effectiveInterval()) : 1;
    const baseAlpha = reviving ? (reducedMotion ? 0 : Math.max(0,1-reviveElapsed/500)) :
      dim*(reviveFlash ? Math.max(.25,1-reviveFlash/450) : 1);
    // The body is one continuous line through the cell centres; only its two ends are trimmed to the sliding position (zero-allocation trace).
    const n=snake.length, u0=1-t, u1=n-t;
    const ptAt = idx => (idx < n ? snake[idx] : prevTail);
    const k0=Math.floor(u0), f0=u0-k0, a0=ptAt(k0), b0=ptAt(Math.min(k0+1,n));
    const hpx=g.x+(a0.x+(b0.x-a0.x)*f0+.5)*cell, hpy=g.y+(a0.y+(b0.y-a0.y)*f0+.5)*cell;
    const k1=Math.floor(u1), f1=u1-k1, a1=ptAt(k1), b1=ptAt(Math.min(k1+1,n));
    const tpx=g.x+(a1.x+(b1.x-a1.x)*f1+.5)*cell, tpy=g.y+(a1.y+(b1.y-a1.y)*f1+.5)*cell;
    const size=Math.max(1,cell-2*inset);
    const trace1P = () => {
      ctx.beginPath(); ctx.moveTo(hpx,hpy);
      for (let k=k0+1;k<u1;k++) {
        const p = ptAt(k);
        ctx.lineTo(g.x+(p.x+.5)*cell, g.y+(p.y+.5)*cell);
      }
      ctx.lineTo(tpx,tpy);
      ctx.stroke();
    };
    ctx.lineJoin='round'; ctx.lineCap='round';
    if (sprintingNow && sliding) {
      ctx.globalAlpha = baseAlpha * .24;
      ctx.strokeStyle = palette.orange;
      ctx.lineWidth = size + Math.max(3, cell * .26);
      trace1P();
    }
    ctx.globalAlpha = baseAlpha;
    ctx.strokeStyle=palette.white; ctx.lineWidth=size;
    trace1P();
    ctx.fillStyle=palette.white; ctx.beginPath(); ctx.roundRect(hpx-size/2,hpy-size/2,size,size,size*.42); ctx.fill();
    ctx.fillStyle=palette.board;
    const eye=Math.max(1.5,cell*.075), along=cell*.20, across=cell*.19;
    for (const sign of [-1,1]) {
      const ex=hpx+direction[0]*along+direction[1]*across*sign-eye/2;
      const ey=hpy+direction[1]*along+direction[0]*across*sign-eye/2;
      ctx.fillRect(ex,ey,eye,eye);
    }
    if (sprintingNow && sliding) {
      ctx.globalAlpha = baseAlpha * .82;
      ctx.strokeStyle = palette.orange;
      ctx.lineWidth = Math.max(1.3, cell * .09);
      const backX = hpx - direction[0] * cell * .52, backY = hpy - direction[1] * cell * .52;
      const perpX = -direction[1] * cell * .28, perpY = direction[0] * cell * .28;
      const tipX = backX + direction[0] * cell * .20, tipY = backY + direction[1] * cell * .20;
      ctx.beginPath();
      ctx.moveTo(backX + perpX, backY + perpY); ctx.lineTo(tipX, tipY); ctx.lineTo(backX - perpX, backY - perpY);
      ctx.stroke();
    }
    if (reviving) {
      const progress=Math.min(1,reviveElapsed/700);
      ctx.fillStyle=palette.white;
      for (const particle of deathParticles) {
        const size=cell*particle.size;
        ctx.globalAlpha=(1-progress)*.8;
        ctx.fillRect(g.x+(particle.cell.x+.5)*cell+particle.dx*cell*2.8*progress-size/2,
          g.y+(particle.cell.y+.5)*cell+particle.dy*cell*2.8*progress-size/2,size,size);
      }
      if (revivePlan && reviveElapsed>=reviveDuration-3000) {
        ctx.globalAlpha=.4; ctx.strokeStyle=palette.white; ctx.lineWidth=1;
        for (const p of revivePlan.body) ctx.strokeRect(g.x+p.x*cell+inset,g.y+p.y*cell+inset,cell-2*inset,cell-2*inset);
        const head=revivePlan.body[0], vector=revivePlan.direction;
        const cx=g.x+(head.x+.5)*cell, cy=g.y+(head.y+.5)*cell;
        const along=cell*.23, across=cell*.18;
        ctx.globalAlpha=.95; ctx.fillStyle=palette.white;
        ctx.fillRect(g.x+head.x*cell+inset,g.y+head.y*cell+inset,cell-2*inset,cell-2*inset);
        ctx.globalAlpha=1; ctx.strokeStyle=palette.board; ctx.lineWidth=Math.max(1.5,cell*.09);
        ctx.beginPath();
        ctx.moveTo(cx-vector[0]*along,cy-vector[1]*along);
        ctx.lineTo(cx+vector[0]*along,cy+vector[1]*along);
        ctx.moveTo(cx+vector[1]*across,cy-vector[0]*across);
        ctx.lineTo(cx+vector[0]*along,cy+vector[1]*along);
        ctx.lineTo(cx-vector[1]*across,cy+vector[0]*across);
        ctx.stroke();
      }
      const seconds=Math.max(1,Math.ceil((reviveDuration-reviveElapsed)/1000));
      const pulse=reducedMotion ? 1 : 1-(reviveElapsed%1000)/1000;
      ctx.globalAlpha=.45+.35*pulse;
      ctx.font='normal '+Math.round(Math.min(64,cell*3)*(1+.08*pulse))+'px Georgia,"Times New Roman",serif';
      ctx.textAlign='center'; ctx.textBaseline='middle';
      ctx.fillText(String(seconds),g.x+g.width/2,g.y+g.height/2);
    }
    const drawCard1P = (title, sub, titleColor = palette.white) => {
      const cx = g.x + g.width / 2, cy = g.y + g.height / 2;
      const pw = Math.min(g.width - 28, Math.max(240, cell * 19)), ph = Math.max(76, cell * 5.2);
      ctx.globalAlpha = .78; ctx.fillStyle = '#090909';
      ctx.beginPath(); ctx.roundRect(cx - pw / 2, cy - ph / 2, pw, ph, 6); ctx.fill();
      ctx.globalAlpha = .16; ctx.strokeStyle = palette.white; ctx.lineWidth = 1; ctx.stroke();
      ctx.globalAlpha = .95; ctx.fillStyle = titleColor;
      ctx.font = 'normal ' + Math.round(Math.min(34, cell * 1.9)) + 'px Georgia,"Times New Roman",serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(title, cx, cy - ph * .15);
      ctx.globalAlpha = .6; ctx.fillStyle = palette.white;
      ctx.font = 'normal ' + Math.round(Math.min(15, cell * .88)) + 'px Georgia,"Times New Roman",serif';
      ctx.fillText(sub, cx, cy + ph * .22);
    };
    if (state === 'ready') {
      ctx.globalAlpha = .34; ctx.fillStyle = palette.white;
      ctx.font = 'normal ' + Math.round(Math.min(14, Math.max(11, cell * .8))) + 'px Georgia,"Times New Roman",serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.fillText('Space, arrow key or swipe to start · ? for rules', g.x + g.width / 2, g.y + g.height - Math.max(10, cell * .8));
    } else if (state === 'paused') {
      drawCard1P('Paused', 'Space or tap to resume · R to reset');
    } else if (state === 'over') {
      const p=snake[0], x=g.x+p.x*cell, y=g.y+p.y*cell;
      ctx.globalAlpha = .9; ctx.strokeStyle = palette.white; ctx.lineWidth=1;
      ctx.strokeRect(x-2,y-2,cell+4,cell+4);
      drawCard1P('Game Over · ' + snake.length, 'Space or tap to play again · R to reset');
    } else if (state === 'won') {
      drawCard1P('Board Complete · ' + snake.length, 'Space or tap to play again', palette.yellow);
    }
    ctx.globalAlpha=1;
  }
  function frame(timestamp) {
    rafId = 0;
    if (!isActive()) { lastFrame = 0; return; }
    if (!lastFrame) lastFrame=timestamp;
    const elapsed=Math.max(0,timestamp-lastFrame);
    const delta=Math.min(elapsed,100);
    lastFrame=timestamp;
    if (activePlay()) {
      const mult = ai1P ? aiSpeeds[aiSpeedIdx] : 1;
      const simElapsed = elapsed * mult;
      const simDelta = delta * mult;
      if (difficulty===timedMode) {
        timeRemaining=Math.max(0,timeRemaining-simElapsed);
        updateTimer();
        if (!timeRemaining) {
          setState('over'); statusElement.textContent='Time up'; audio.end();
        }
      }
      if (state==='respawning') {
        reviveElapsed=Math.min(reviveDuration,reviveElapsed+simElapsed);
        if (reviveElapsed>=reviveDuration) {
          finishRevival(); draw(); rafId = requestAnimationFrame(frame); return;
        }
      }
      if (state === 'running') {
        reviveFlash=Math.max(0,reviveFlash-simDelta);
        gameTime+=simDelta; advanceObstacles(); syncSprintMode(); accumulator+=simDelta;
        let stepBudget = mult > 1 ? Math.min(mult * 3, 30) : 6;
        while (accumulator >= effectiveInterval() && state === 'running' && stepBudget-- > 0) {
          accumulator-=effectiveInterval(); step();
        }
        if (stepBudget <= 0) accumulator = 0;
      }
    }
    draw(); rafId = requestAnimationFrame(frame);
  }
  function startLoop() { if (!rafId) { lastFrame = 0; rafId = requestAnimationFrame(frame); } }
  function stopLoop() { if (rafId) { cancelAnimationFrame(rafId); rafId = 0; } lastFrame = 0; }
  function savePreferences() {
    try { localStorage.setItem('snake-audio-v1',JSON.stringify(preferences)); } catch (_) {}
    renderSettings(); audio.sync();
  }
  function renderDifficulty(preservePosition=false) {
    const locked=!canChangeMode();
    difficultySlider.disabled=locked;
    difficultyControl.classList.toggle('is-locked',locked);
    difficultyControl.title=locked ? 'Mode locked until this run ends' : '';
    renderSwitch(locked);
    if (locked) {
      preservePosition=false; difficultyDragging=false;
      difficultyControl.classList.remove('is-dragging');
      if (document.activeElement===difficultySlider) difficultySlider.blur();
    }
    if (!preservePosition) difficultySlider.value = String(difficulty);
    const percent = Number(difficultySlider.value)/lastMode*100;
    difficultyThumb.style.left = percent+'%';
    difficultyThumb.style.transform = 'translateX(-'+percent+'%)';
    difficultySlider.setAttribute('aria-valuetext',modeNames[difficulty]);
    difficultyLabels.forEach((label,index) => {
      label.disabled=locked;
      label.classList.toggle('active',index===difficulty);
      label.setAttribute('aria-pressed',String(index===difficulty));
    });
  }
  function setDifficulty(index,preservePosition=false) {
    if (!canChangeMode()) { renderDifficulty(); return; }
    if (!Number.isInteger(index) || index < 0 || index > lastMode) return;
    if (index===difficulty) { renderDifficulty(preservePosition); return; }
    const position=difficultySlider.value;
    difficulty = index;
    reset(false);
    if (preservePosition) difficultySlider.value=position;
    try { localStorage.setItem('snake-difficulty-v1',String(difficulty)); } catch (_) {}
    renderDifficulty(preservePosition); resize();
  }
  function finishDifficultyDrag() {
    difficultyDragging = false;
    difficultyControl.classList.remove('is-dragging');
    renderDifficulty(); difficultySlider.blur();
  }
  difficultySlider.addEventListener('pointerdown',() => {
    if (!canChangeMode()) return;
    difficultyDragging = true;
    difficultyControl.classList.add('is-dragging');
  });
  difficultySlider.addEventListener('input',() => setDifficulty(Math.round(Number(difficultySlider.value)),true));
  difficultySlider.addEventListener('pointerup',finishDifficultyDrag);
  difficultySlider.addEventListener('pointercancel',finishDifficultyDrag);
  difficultySlider.addEventListener('change',() => { if (!difficultyDragging) renderDifficulty(); });
  difficultyLabels.forEach((label,index) => label.addEventListener('click',() => { label.blur(); setDifficulty(index); }));
  function renderSettings() {
    document.getElementById('music-value').textContent = preferences.music ? 'On' : 'Off';
    document.getElementById('sound-value').textContent = preferences.sound ? 'On' : 'Off';
    const percent=Math.round(preferences.volume*100);
    document.getElementById('volume-value').textContent=percent+'%';
    document.getElementById('volume-fill').style.width=percent+'%';
    settingRows.forEach((row,index) => row.classList.toggle('selected',index===selectedSetting));
  }
  function selectSetting(index) {
    selectedSetting=(index+settingRows.length)%settingRows.length;
    renderSettings(); settingRows[selectedSetting].focus({preventScroll:true});
  }
  function changeSetting(amount) {
    if (selectedSetting===0) preferences.music=!preferences.music;
    if (selectedSetting===1) preferences.sound=!preferences.sound;
    if (selectedSetting===2) preferences.volume=Math.max(0,Math.min(1,Math.round((preferences.volume+amount*.05)*100)/100));
    savePreferences();
  }
  function openSettings() {
    if (settings.open) return;
    previousSettingState=state; resumeAfterSettings=canPause() && (activePlay() || (help.open && resumeAfterHelp));
    if (help.open) { resumeAfterHelp=false; help.close(); }
    if (activePlay() && canPause()) setState('paused');
    selectedSetting=0; settings.showModal(); selectSetting(0);
  }
  function closeSettings() { settings.close(); }
  document.getElementById('settings-button').addEventListener('click',openSettings);
  document.getElementById('settings-close').addEventListener('click',closeSettings);
  function openHelp() {
    if (help.open) return;
    resumeAfterHelp=canPause() && (activePlay() || (settings.open && resumeAfterSettings));
    if (settings.open) { resumeAfterSettings=false; settings.close(); }
    if (activePlay() && canPause()) setState('paused');
    help.showModal(); document.getElementById('help-close').focus({preventScroll:true});
  }
  function closeHelp() { help.close(); }
  document.getElementById('help-button').addEventListener('click',openHelp);
  document.getElementById('help-close').addEventListener('click',closeHelp);
  help.addEventListener('close',() => {
    if (resumeAfterHelp && !document.hidden && document.hasFocus() && state==='paused') setState(pausedPhase);
    resumeAfterHelp=false;
  });
  help.addEventListener('cancel',() => { resumeAfterHelp=false; });
  settings.addEventListener('close',() => {
    if (resumeAfterSettings && !document.hidden && document.hasFocus() && state==='paused') setState(pausedPhase);
    resumeAfterSettings=false;
  });
  settings.addEventListener('cancel',() => { resumeAfterSettings=false; });
  settingRows.forEach((row,index) => row.addEventListener('click',() => { selectSetting(index); changeSetting(1); }));
  function autoPause() {
    clearSprintInputs();
    if (!isActive()) return;
    if (difficultyDragging) finishDifficultyDrag();
    resumeAfterSettings=false; resumeAfterHelp=false;
    if (activePlay() && canPause()) setState('paused');
    audio.sync();
  }
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
      else if (document.documentElement.webkitRequestFullscreen) document.documentElement.webkitRequestFullscreen();
    } catch (_) {}
  }
  document.addEventListener('keydown',event => {
    if (!isActive() || event.metaKey || event.ctrlKey) return;
    if (SPRINT_CODES.has(event.code) && !settings.open && !help.open) {
      if (event.target && event.target.closest && event.target.closest('#ai-lab') && /^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName)) return;
      if (event.code === 'AltRight') event.preventDefault();
      sprintKeys.add(event.code);
      return;
    }
    if (event.altKey && !sprintKeys.has('AltRight')) return;
    if (event.key === 'Escape' && !settings.open && !help.open && !document.getElementById('ai-lab').hidden) {
      window.snakeLabState.closeLab(); return;
    }
    if (event.target && event.target.closest && event.target.closest('#ai-lab') && /^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName)) return;
    const key=event.key.length===1 ? event.key.toLowerCase() : event.key;
    // Stop here so the multiplayer handler, active once we switch, does not see the same key press.
    if (key==='p') { event.preventDefault(); event.stopPropagation(); if (!event.repeat && !settings.open && !help.open) window.switchPlayers(2); return; }
    if (!settings.open && !help.open && !difficultySlider.disabled && event.target===difficultySlider && state==='ready') {
      if (['Home','End','Escape'].includes(key)) {
        event.preventDefault();
        if (key==='Escape') difficultySlider.blur();
        else if (key==='Home') setDifficulty(0);
        else if (key==='End') setDifficulty(lastMode);
        return;
      }
    }
    const dirVec = directions[event.code] || directions[key];
    const known=!!dirVec || [' ','r','f','Tab','m','-','_','+','=','?','v','l'].includes(key);
    if (!known && !((settings.open || help.open) && ['Enter','Escape'].includes(key))) return;
    event.preventDefault();
    if (key==='v') { if (!event.repeat) window.snakeLabState.toggleOverlay(); return; }
    if (key==='l') { if (!event.repeat) window.snakeLabState.toggleLab(); return; }
    if (key==='f') { if (!event.repeat) toggleFullscreen(); return; }
    if (key==='Tab') { if (!event.repeat) { if (settings.open) closeSettings(); else openSettings(); } return; }
    if (key==='?') { if (!event.repeat) { if (help.open) closeHelp(); else openHelp(); } return; }
    if (key==='m') { if (!event.repeat) { preferences.music=!preferences.music; savePreferences(); } return; }
    if (['-','_','+','='].includes(key)) {
      preferences.volume=Math.max(0,Math.min(1,Math.round((preferences.volume+(key==='-' || key==='_' ? -.05 : .05))*100)/100));
      savePreferences(); return;
    }
    if (key===' ' && !event.repeat) {
      if (settings.open) { resumeAfterSettings=false; closeSettings(); }
      if (help.open) { resumeAfterHelp=false; closeHelp(); }
      audio.unlock();
      if (state==='ready' || state==='over' || state==='won') reset(true);
      else if (canPause()) setState(activePlay() ? 'paused' : pausedPhase);
      return;
    }
    if (key==='r' && !event.repeat) {
      if (settings.open) { resumeAfterSettings=false; closeSettings(); }
      if (help.open) { resumeAfterHelp=false; closeHelp(); }
      reset(false); return;
    }
    if (help.open) {
      if (key==='Escape' || key==='Enter') closeHelp();
      return;
    }
    if (settings.open) {
      if (key==='Enter' && event.target && event.target.id==='settings-close') closeSettings();
      else if (key==='ArrowUp' || key==='w') selectSetting(selectedSetting-1);
      else if (key==='ArrowDown' || key==='s') selectSetting(selectedSetting+1);
      else if (key==='ArrowLeft' || key==='a') changeSetting(-1);
      else if (['ArrowRight','d','Enter'].includes(key) && !event.repeat) changeSetting(1);
      else if (key==='Escape') closeSettings();
      return;
    }
    if (dirVec) {
      if (document.activeElement === difficultySlider) difficultySlider.blur();
      if (state==='ready') { audio.unlock(); setState('running'); }
      if (state==='running' && !ai1P && !event.repeat) queueDirection(dirVec);
    }
  },true);

  document.addEventListener('keyup', event => {
    if (SPRINT_CODES.has(event.code)) sprintKeys.delete(event.code);
  }, true);

  // Touch swipe controls (1P): continuous swipe steering + 2nd-finger hold to sprint + tap to start/resume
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
      const dirKey = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'ArrowRight' : 'ArrowLeft') : (dy > 0 ? 'ArrowDown' : 'ArrowUp');
      tx = t.clientX; ty = t.clientY; swiped = true;
      if (dirKey === lastDir) return;
      lastDir = dirKey;
      if (state === 'ready') { audio.unlock(); setState('running'); }
      if (state === 'running' && !ai1P) queueDirection(directions[dirKey]);
    }, { passive: false });
    canvas.addEventListener('touchend', e => {
      if (e.touches.length < 2) touchSprint = false;
      if (!tracking || !isActive() || e.touches.length > 0) return;
      tracking = false;
      if (!swiped) {
        audio.unlock();
        if (state === 'ready' || state === 'over' || state === 'won') reset(true);
        else if (state === 'paused' && canPause()) setState(pausedPhase);
      }
    }, { passive: true });
    canvas.addEventListener('touchcancel', () => { tracking = false; touchSprint = false; }, { passive: true });
  }
  window.addEventListener('blur',autoPause);
  document.addEventListener('visibilitychange',() => { if (document.hidden) autoPause(); else audio.sync(); });
  window.addEventListener('resize',resize);
  document.addEventListener('fullscreenchange',resize);
  document.getElementById('spawn-clearance').textContent = String(obstacleClearance);
  document.getElementById('timed-minutes').textContent = String(timedMinutes);
  document.getElementById('rules-levels').innerHTML = modeNames.map((name,index) => {
    const level = levelForMode(index);
    const count=level.obstacleMax ? level.obstacleMin+'–'+level.obstacleMax : 'None';
    return '<tr><td>'+name+'</td><td>'+count+'</td><td>'+level.initialSpeed+'</td><td>'+level.maxSpeed+'</td><td>'+lengthAtMaxSpeed(level.maxSpeed,level.initialSpeed)+'</td></tr>';
  }).join('');

  // 1P / 2P switch: both games live in this file; body[data-players] says which one is shown.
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
  (window.snakeModes = window.snakeModes || {})[1] = {
    canLeave: canChangeMode,
    activate() { reloadPreferences(); switchLocked = null; renderDifficulty(); resize(); startLoop(); },
    deactivate() { clearSprintInputs(); stopLoop(); audio.sync(); }
  };
  reset(false); renderSettings(); renderDifficulty(); resize();
})();
