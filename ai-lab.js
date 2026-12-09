(function () {
  'use strict';
  // Mode switcher (1P / Multiplayer)
  const modes = window.snakeModes;
  window.switchPlayers = n => {
    const current = document.body.dataset.players === '2' ? 2 : 1;
    if (n === current || !modes[current].canLeave()) return;
    for (const d of document.querySelectorAll('dialog[open]')) d.close();
    document.body.dataset.players = String(n);
    document.title = n === 2 ? 'Snake · Multiplayer' : 'Snake';
    try { localStorage.setItem('snake-players-v1', String(n)); } catch (_) {}
    modes[current].deactivate(); modes[n].activate();
  };
  const first = document.body.dataset.players === '2' ? 2 : 1;
  document.title = first === 2 ? 'Snake · Multiplayer' : 'Snake';
  modes[first].activate();

  // AI Lab drawer (Inspect telemetry + Headless Arena benchmark)
  const lab = document.getElementById('ai-lab');
  const labClose = document.getElementById('lab-close');
  const tabs = Array.from(lab.querySelectorAll('[data-lab-tab]'));
  const panelInspect = document.getElementById('lab-panel-inspect');
  const panelArena = document.getElementById('lab-panel-arena');
  const telemetryEl = document.getElementById('lab-telemetry');

  let labTimer = 0, lastTelemetryHtml = '';
  function syncLabTimer() {
    if (!lab.hidden) {
      renderLabTick();
      if (!labTimer) labTimer = setInterval(renderLabTick, 180);
    } else if (labTimer) {
      clearInterval(labTimer);
      labTimer = 0;
    }
  }
  const origToggleLab = window.snakeLabState.toggleLab.bind(window.snakeLabState);
  window.snakeLabState.toggleLab = function () { origToggleLab(); syncLabTimer(); };
  const origCloseLab = window.snakeLabState.closeLab.bind(window.snakeLabState);
  window.snakeLabState.closeLab = function () { origCloseLab(); syncLabTimer(); };
  labClose.addEventListener('click', () => { labClose.blur(); window.snakeLabState.closeLab(); });
  tabs.forEach(tab => tab.addEventListener('click', () => {
    tab.blur();
    const target = tab.dataset.labTab;
    tabs.forEach(t => {
      const on = t.dataset.labTab === target;
      t.classList.toggle('active', on);
      t.setAttribute('aria-selected', String(on));
    });
    panelInspect.hidden = target !== 'inspect';
    panelArena.hidden = target !== 'arena';
    renderLabTick();
  }));

  const optOverlay = document.getElementById('opt-overlay');
  const optPath = document.getElementById('opt-path');
  const optSpace = document.getElementById('opt-space');
  const optCycle = document.getElementById('opt-cycle');
  const overlaySubs = Array.from(lab.querySelectorAll('[data-overlay-sub]'));
  function syncOverlayUI() {
    const on = window.snakeLabState.overlay.enabled;
    optOverlay.checked = on;
    overlaySubs.forEach(el => el.classList.toggle('is-dim', !on));
  }
  const origToggleOverlay = window.snakeLabState.toggleOverlay.bind(window.snakeLabState);
  window.snakeLabState.toggleOverlay = function () { origToggleOverlay(); syncOverlayUI(); };
  optOverlay.addEventListener('change', () => { optOverlay.blur(); window.snakeLabState.overlay.enabled = optOverlay.checked; syncOverlayUI(); });
  [optPath, optSpace, optCycle].forEach((cb, idx) => {
    const key = ['path', 'space', 'cycle'][idx];
    cb.addEventListener('change', () => {
      cb.blur();
      window.snakeLabState.overlay[key] = cb.checked;
      if (cb.checked && !window.snakeLabState.overlay.enabled) {
        window.snakeLabState.overlay.enabled = true;
        syncOverlayUI();
      }
    });
  });
  syncOverlayUI();

  function renderLabTick() {
    if (lab.hidden) return;
    if (!panelArena.hidden) updateArenaSpec();
    if (panelInspect.hidden) return;
    const isMulti = document.body.dataset.players === '2';
    let html;
    if (!isMulti) {
      const t = window.snakeLabState.telemetry1P;
      if (!t) {
        html = '<p class="lab-note">Turn on 1P AI (top bar) and start a run to see live decisions.</p>';
      } else {
        const fill = Math.min(100, Math.round((t.length / Math.max(1, t.boardCells)) * 100));
        html =
          '<div class="lab-kv"><span>Solver</span><span>' + t.solver + '</span></div>' +
          '<div class="lab-kv"><span>Current Action</span><span>' + t.intent + '</span></div>' +
          '<div class="lab-kv"><span>Length / Board</span><span>' + t.length + ' (' + fill + '%)</span></div>' +
          '<div class="lab-kv"><span>Reachable Space</span><span>' + t.safeCount + ' cells</span></div>' +
          '<div class="lab-kv"><span>Decision Time</span><span>' + t.latencyMs.toFixed(3) + ' ms</span></div>' +
          '<p class="lab-note">Reachable Space = open cells the snake can safely reach from its next move.</p>';
      }
    } else {
      const list = window.snakeLabState.telemetryMulti;
      if (!list || !list.length) {
        html = '<p class="lab-note">Start a Multiplayer match to inspect live actions, territory share and compute time.</p>';
      } else {
        const maxLen = Math.max(...list.map(p => p.length));
        html = '<table class="lab-table"><thead><tr><th>Snake</th><th>Len</th><th class="lab-act">Action</th><th>Area</th><th>ms</th></tr></thead><tbody>' +
          list.map(p => '<tr class="' + (p.length === maxLen && maxLen > 2 ? 'is-top' : '') + '"><td title="' + p.role + '"><span style="display:inline-block;width:7px;height:7px;border-radius:1px;background:' + p.color + ';margin-right:6px;"></span>' + p.name + '</td>' +
            '<td>' + p.length + '</td><td class="lab-act" title="' + p.intent + '">' + p.intent + '</td><td>' + p.voronoiPct + '%</td><td>' + p.latencyMs.toFixed(2) + '</td></tr>').join('') +
          '</tbody></table>' +
          '<p class="lab-note">Area = % of open cells closest to each snake (Voronoi). Hover a snake name to see its tier.</p>';
      }
    }
    if (html !== lastTelemetryHtml) {
      telemetryEl.innerHTML = html;
      lastTelemetryHtml = html;
    }
  }

  // Arena Benchmark Runner
  const arenaMode = document.getElementById('arena-mode');
  const arenaSpec = document.getElementById('arena-spec');
  const arenaRuns = document.getElementById('arena-runs');
  const arenaRunBtn = document.getElementById('arena-run');
  const arenaStopBtn = document.getElementById('arena-stop');
  const arenaBar = document.getElementById('arena-bar');
  const arenaStatus = document.getElementById('arena-status');
  const arenaResults = document.getElementById('arena-results');
  let arenaToken = 0;

  const TIER_NAME = { easy: 'Novice', medium: 'Skilled', hard: 'Master', optimal: 'Optimal' };
  const tierName = id => TIER_NAME[id] || id;
  function getCurrentMultiCfg() {
    if (modes[2] && modes[2].getConfig) return modes[2].getConfig();
    return {
      mode: 'timed',
      roster: modes[2].getRoster ? modes[2].getRoster() : ['optimal', 'hard'],
      obstacles: modes[2].getObstacles ? modes[2].getObstacles() : 0,
      decay: 'steady'
    };
  }
  function boardSizeForN(n) {
    if (n <= 2) return [44, 26];
    if (n <= 4) return [50, 28];
    if (n <= 6) return [52, 30];
    return [56, 32];
  }
  function describeArenaMode() {
    const m = arenaMode.value;
    if (m === 'multi-current') {
      const cfg = getCurrentMultiCfg();
      const r = cfg.roster;
      const hasHuman = r.some(x => x.startsWith('human'));
      const [bCols, bRows] = boardSizeForN(r.length);
      if (cfg.mode === 'survival') {
        const decLbl = cfg.decay === 'off' ? 'Decay Off' : ('Decay ' + cfg.decay[0].toUpperCase() + cfg.decay.slice(1));
        return 'Survival · ' + r.length + ' snakes · ' + decLbl + ' · ' + cfg.obstacles + ' obs · ' + bCols + '×' + bRows + ' board' + (hasHuman ? ' (Humans as Optimal AI).' : '.');
      }
      return 'Timed · ' + r.length + ' snakes · ' + cfg.obstacles + ' obstacles · ' + bCols + '×' + bRows + ' board · 90s sim each' + (hasHuman ? ' (Human slots simulated as Optimal AI).' : '.');
    }
    if (m === 'multi-ladder') return 'Timed · 4 AIs (Novice / Skilled / Master / Optimal) · 0 obstacles · 50×28 board · 90s sim each.';
    if (m === 'multi-opt-hard') return 'Timed · 1v1 Optimal vs Master · 0 obstacles · 44×26 board · 90s sim each.';
    if (m === 'multi-opt-med') return 'Timed · 1v1 Optimal vs Skilled · 0 obstacles · 44×26 board · 90s sim each.';
    if (m === 'surv-ladder') return 'Survival · 4 AIs (Novice / Skilled / Master / Optimal) · Steady Decay (−1/5s) · 0 obs · 50×28 board.';
    if (m === 'surv-hard') return 'Survival · 4 AIs (Novice / Skilled / Master / Optimal) · Fast Decay (−1/3s) · 10 obs · 50×28 board.';
    if (m === 'surv-opt-hard') return 'Survival · 1v1 Optimal vs Master · Steady Decay (−1/5s) · 0 obs · 44×26 board.';
    if (m === 'surv-brawl') return 'Survival · 6 AIs (Optimal / 2 Master / 2 Skilled / Novice) · Steady Decay (−1/5s) · 10 obs · 52×30 board.';
    if (m === '1p-easy') return '1P Easy Hamiltonian solver · 0 obstacles · 20×14 board · up to 12,000 steps.';
    if (m === '1p-normal') return '1P Normal tail-safe solver · 22 obstacles · 40×24 board · 3,500 steps.';
    return '1P Hard tail-safe solver · 36 obstacles · 40×24 board · 3,500 steps.';
  }
  function updateArenaSpec() {
    const txt = describeArenaMode();
    if (arenaSpec.textContent !== txt) arenaSpec.textContent = txt;
  }
  arenaMode.addEventListener('change', updateArenaSpec);
  updateArenaSpec();

  arenaStopBtn.addEventListener('click', () => {
    arenaToken++;
    arenaRunBtn.disabled = false;
    arenaStopBtn.disabled = true;
    arenaStatus.textContent = 'Benchmark stopped.';
  });

  arenaRunBtn.addEventListener('click', () => {
    if (!window.SnakeAI) return;
    const token = ++arenaToken;
    const mode = arenaMode.value;
    const total = Number(arenaRuns.value) || 10;
    arenaRunBtn.disabled = true;
    arenaStopBtn.disabled = false;
    arenaBar.style.width = '0%';
    arenaResults.innerHTML = '';

    if (mode.startsWith('1p-')) {
      const diff = mode === '1p-easy' ? 0 : (mode === '1p-normal' ? 1 : 2);
      const cols = diff === 0 ? 20 : 40, rows = diff === 0 ? 14 : 24, maxSteps = diff === 0 ? 12000 : 3500;
      let done = 0, lenSum = 0, maxLen = 0, deaths = 0, wins = 0, msSum = 0;
      function next1P() {
        if (token !== arenaToken) return;
        const r = window.SnakeAI.runSingle1PBench(diff, maxSteps, cols, rows);
        done++; lenSum += r.length; maxLen = Math.max(maxLen, r.length);
        deaths += r.deaths; if (r.won) wins++; msSum += r.avgMs;
        arenaBar.style.width = Math.round((done / total) * 100) + '%';
        arenaStatus.textContent = 'Running 1P ' + done + ' / ' + total + '...';
        arenaResults.innerHTML =
          '<div class="lab-kv"><span>Completed</span><span>' + done + ' / ' + total + '</span></div>' +
          '<div class="lab-kv"><span>Avg Length</span><span>' + (lenSum / done).toFixed(1) + '</span></div>' +
          '<div class="lab-kv"><span>Max Length</span><span>' + maxLen + '</span></div>' +
          '<div class="lab-kv"><span>Deaths</span><span>' + deaths + ' / ' + done + '</span></div>' +
          (diff === 0 ? '<div class="lab-kv"><span>Board Cleared</span><span>' + wins + ' / ' + done + '</span></div>' : '') +
          '<div class="lab-kv"><span>Avg Decision</span><span>' + (msSum / done).toFixed(3) + ' ms</span></div>';
        if (done < total) setTimeout(next1P, 12);
        else { arenaRunBtn.disabled = false; arenaStopBtn.disabled = true; arenaStatus.textContent = 'Completed ' + total + ' runs.'; }
      }
      setTimeout(next1P, 12);
    } else {
      const cfg = getCurrentMultiCfg();
      const isSurvRun = mode.startsWith('surv-') || (mode === 'multi-current' && cfg.mode === 'survival');
      let rosterIds, benchObs = 0, survOpts = null;
      if (mode === 'multi-current') {
        rosterIds = cfg.roster.map(r => (r.startsWith('human') ? 'optimal' : r));
        benchObs = cfg.obstacles;
        if (isSurvRun) survOpts = { decay: cfg.decay, obstacleCount: benchObs };
      } else if (mode === 'multi-ladder') rosterIds = ['easy', 'medium', 'hard', 'optimal'];
      else if (mode === 'multi-opt-hard') rosterIds = ['optimal', 'hard'];
      else if (mode === 'multi-opt-med') rosterIds = ['optimal', 'medium'];
      else if (mode === 'surv-ladder') {
        rosterIds = ['easy', 'medium', 'hard', 'optimal'];
        survOpts = { decay: 'steady', obstacleCount: 0 };
      } else if (mode === 'surv-hard') {
        rosterIds = ['easy', 'medium', 'hard', 'optimal'];
        survOpts = { decay: 'fast', obstacleCount: 10 };
      } else if (mode === 'surv-opt-hard') {
        rosterIds = ['optimal', 'hard'];
        survOpts = { decay: 'steady', obstacleCount: 0 };
      } else {
        rosterIds = ['optimal', 'hard', 'hard', 'medium', 'medium', 'easy'];
        survOpts = { decay: 'steady', obstacleCount: 10 };
      }

      const N = rosterIds.length;
      const [bCols, bRows] = boardSizeForN(N);
      const wins = new Array(N).fill(0), dSum = new Array(N).fill(0), msSum = new Array(N).fill(0);
      let done = 0;

      if (isSurvRun) {
        const peakSum = new Array(N).fill(0), survSum = new Array(N).fill(0);
        let finCnt = 0, sdCnt = 0, matchSum = 0;
        const opts = Object.assign({ cols: bCols, rows: bRows }, survOpts);
        function nextSurv() {
          if (token !== arenaToken) return;
          const r = window.SnakeAI.runSingleSurvivalBench(rosterIds, opts);
          done++;
          if (r.winner >= 0) wins[r.winner]++;
          if (r.finished) finCnt++;
          if (r.suddenDeath) sdCnt++;
          matchSum += r.timeMs || 0;
          for (let i = 0; i < N; i++) {
            peakSum[i] += (r.peakLengths ? r.peakLengths[i] : r.lengths[i]) || 0;
            survSum[i] += (r.survMs ? r.survMs[i] : r.timeMs) || 0;
            dSum[i] += r.deaths[i];
            msSum[i] += r.avgMs[i];
          }
          const topWins = Math.max(...wins);
          arenaBar.style.width = Math.round((done / total) * 100) + '%';
          arenaStatus.textContent = 'Running Survival ' + done + ' / ' + total + '...';
          arenaResults.innerHTML = '<table class="lab-table"><thead><tr><th>Snake</th><th>Wins</th><th>Peak</th><th>Surv</th><th>Dth</th><th>ms</th></tr></thead><tbody>' +
            rosterIds.map((id, i) => '<tr class="' + (wins[i] === topWins && topWins > 0 ? 'is-top' : '') + '"><td>#' + (i + 1) + ' ' + tierName(id) + '</td><td>' + wins[i] + '</td><td>' + (peakSum[i] / done).toFixed(1) + '</td><td>' + Math.round(survSum[i] / done / 1000) + 's</td><td>' + (dSum[i] / done).toFixed(1) + '</td><td>' + (msSum[i] / done).toFixed(2) + '</td></tr>').join('') +
            '</tbody></table>' +
            '<p class="lab-note">Avg match: ' + Math.round(matchSum / done / 1000) + 's · Finished: ' + finCnt + '/' + done + ' · Final 10×10: ' + sdCnt + '/' + done + '.</p>' +
            '<p class="lab-note">Peak = avg peak length; Surv = avg survival time; Dth = crashes/match; ms = compute time/move.</p>';
          if (done < total) setTimeout(nextSurv, 12);
          else { arenaRunBtn.disabled = false; arenaStopBtn.disabled = true; arenaStatus.textContent = 'Completed ' + total + ' Survival matches.'; }
        }
        setTimeout(nextSurv, 12);
      } else {
        const lenSum = new Array(N).fill(0);
        let draws = 0;
        function nextMulti() {
          if (token !== arenaToken) return;
          const r = window.SnakeAI.runSingleMultiBench(rosterIds, 900, bCols, bRows, benchObs);
          done++;
          if (r.winner >= 0) wins[r.winner]++; else draws++;
          for (let i = 0; i < N; i++) { lenSum[i] += r.lengths[i]; dSum[i] += r.deaths[i]; msSum[i] += r.avgMs[i]; }
          const topWins = Math.max(...wins);
          arenaBar.style.width = Math.round((done / total) * 100) + '%';
          arenaStatus.textContent = 'Running match ' + done + ' / ' + total + ' (90s sim each)...';
          arenaResults.innerHTML = '<table class="lab-table"><thead><tr><th>Snake</th><th>Wins</th><th>Avg Len</th><th>Dth</th><th>ms</th></tr></thead><tbody>' +
            rosterIds.map((id, i) => '<tr class="' + (wins[i] === topWins && topWins > 0 ? 'is-top' : '') + '"><td>#' + (i + 1) + ' ' + tierName(id) + '</td><td>' + wins[i] + '</td><td>' + (lenSum[i] / done).toFixed(1) + '</td><td>' + (dSum[i] / done).toFixed(1) + '</td><td>' + (msSum[i] / done).toFixed(2) + '</td></tr>').join('') +
            '</tbody></table>' + (draws ? '<p class="lab-note">Draws: ' + draws + '</p>' : '') +
            '<p class="lab-note">Avg Len = final length; Dth = crashes per match; ms = avg compute time per move.</p>';
          if (done < total) setTimeout(nextMulti, 12);
          else { arenaRunBtn.disabled = false; arenaStopBtn.disabled = true; arenaStatus.textContent = 'Completed ' + total + ' matches.'; }
        }
        setTimeout(nextMulti, 12);
      }
    }
  });
})();
