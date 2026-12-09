// Shared lightweight floating dark-serif tooltip for mode/rule/AI-tier controls
(function () {
  const tip = document.getElementById('ui-tip');
  if (!tip) return;
  let activeEl = null, showTimer = 0, hideTimer = 0, visible = false;

  function place(el) {
    const r = el.getBoundingClientRect();
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let left = r.left + r.width / 2 - tw / 2;
    left = Math.max(10, Math.min(innerWidth - tw - 10, left));
    let top = r.bottom + 8;
    if (top + th > innerHeight - 10) top = Math.max(10, r.top - th - 8);
    tip.style.left = Math.round(left) + 'px';
    tip.style.top = Math.round(top) + 'px';
  }
  function renderTip(el) {
    const title = el.dataset.tipTitle || '';
    const body = el.dataset.tip || '';
    const meta = el.dataset.tipMeta || '';
    if (!title && !body) return false;
    tip.textContent = '';
    if (title) {
      const t = document.createElement('span');
      t.className = 'tip-title';
      t.textContent = title;
      tip.appendChild(t);
    }
    if (body) tip.appendChild(document.createTextNode(body));
    if (meta) {
      const m = document.createElement('span');
      m.className = 'tip-meta';
      m.textContent = meta;
      tip.appendChild(m);
    }
    return true;
  }
  function showNow(el) {
    if (!el || !el.isConnected || !renderTip(el)) return;
    place(el);
    tip.classList.add('show');
    tip.setAttribute('aria-hidden', 'false');
    visible = true;
  }
  function hideNow() {
    clearTimeout(showTimer); clearTimeout(hideTimer);
    activeEl = null; visible = false;
    tip.classList.remove('show');
    tip.setAttribute('aria-hidden', 'true');
  }
  function enter(el) {
    if (!el || el === activeEl) return;
    clearTimeout(hideTimer); clearTimeout(showTimer);
    activeEl = el;
    if (visible) showNow(el);
    else showTimer = setTimeout(() => showNow(el), 150);
  }
  function tipTargetFromEvent(e) {
    const direct = e.target && e.target.closest ? e.target.closest('[data-tip]') : null;
    if (direct && !direct.disabled) return direct;
    // Also detect hover over disabled buttons inside HUDs (browsers skip pointerover on disabled <button>)
    const hudBox = e.target && e.target.closest ? e.target.closest('#hud, #hud2') : null;
    if (hudBox && typeof e.clientX === 'number') {
      const candidates = hudBox.querySelectorAll('[data-tip]:disabled');
      for (let i = 0; i < candidates.length; i++) {
        const r = candidates[i].getBoundingClientRect();
        if (r.width && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
          return candidates[i];
        }
      }
    }
    return direct;
  }
  document.addEventListener('pointerover', e => {
    if (e.pointerType === 'touch') return;
    const el = tipTargetFromEvent(e);
    if (el) enter(el);
  });
  document.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch') return;
    if (!e.target || !e.target.closest || !e.target.closest('#hud, #hud2')) return;
    const el = tipTargetFromEvent(e);
    if (el) enter(el);
    else if (activeEl && activeEl.disabled) { clearTimeout(showTimer); hideTimer = setTimeout(hideNow, 90); }
  });
  document.addEventListener('pointerout', e => {
    if (!activeEl) return;
    const next = e.relatedTarget && e.relatedTarget.closest ? e.relatedTarget.closest('[data-tip]') : null;
    if (next === activeEl) return;
    if (next) { enter(next); return; }
    clearTimeout(showTimer);
    hideTimer = setTimeout(hideNow, 90);
  });
  document.addEventListener('focusin', e => {
    const el = e.target && e.target.closest ? e.target.closest('[data-tip]') : null;
    if (el && el.matches && el.matches(':focus-visible')) enter(el);
  });
  document.addEventListener('focusout', () => hideNow());
  document.addEventListener('pointerdown', () => hideNow());
  window.addEventListener('blur', () => hideNow());
  window.addEventListener('resize', () => { if (visible && activeEl) place(activeEl); });
  window.snakeHideTip = hideNow;
})();
window.snakeLabState = {
  overlay: { enabled: false, path: true, space: true, cycle: true },
  telemetry1P: null,
  telemetryMulti: null,
  toggleOverlay() {
    this.overlay.enabled = !this.overlay.enabled;
    const cb = document.getElementById('opt-overlay');
    if (cb) cb.checked = this.overlay.enabled;
  },
  toggleLab() {
    const el = document.getElementById('ai-lab');
    if (!el) return;
    el.hidden = !el.hidden;
  },
  closeLab() {
    const el = document.getElementById('ai-lab');
    if (!el || el.hidden) return;
    el.hidden = true;
  }
};
// Fast typed-array respawn body placer shared by 1P Timed and Multiplayer.
// Computes the largest connected component of free cells once, then measures only *newly* cut-off cells
// inside that component, returning on the first zero-split candidate (< 0.2 ms typical, < 2 ms worst case).
window.snakePlaceBody = function placeBody(cols, rows, length, blockedGrid, tries = 48) {
  const N = cols * rows;
  const dx = [1, 0, -1, 0], dy = [0, 1, 0, -1];
  const compId = new Int32Array(N);
  const queue = new Int32Array(N);
  let mainComp = 0, mainSize = 0, nextCid = 0;
  for (let i = 0; i < N; i++) {
    if (blockedGrid[i] || compId[i]) continue;
    const cid = ++nextCid;
    let head = 0, tail = 0;
    compId[i] = cid;
    queue[tail++] = i;
    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % cols, cy = (cur - cx) / cols;
      if (cx + 1 < cols) { const ni = cur + 1; if (!blockedGrid[ni] && !compId[ni]) { compId[ni] = cid; queue[tail++] = ni; } }
      if (cx > 0)        { const ni = cur - 1; if (!blockedGrid[ni] && !compId[ni]) { compId[ni] = cid; queue[tail++] = ni; } }
      if (cy + 1 < rows) { const ni = cur + cols; if (!blockedGrid[ni] && !compId[ni]) { compId[ni] = cid; queue[tail++] = ni; } }
      if (cy > 0)        { const ni = cur - cols; if (!blockedGrid[ni] && !compId[ni]) { compId[ni] = cid; queue[tail++] = ni; } }
    }
    if (tail > mainSize) { mainSize = tail; mainComp = cid; }
  }
  if (mainSize < length + 1) return null;
  const candidates = new Int32Array(mainSize);
  let candCount = 0;
  for (let i = 0; i < N; i++) if (compId[i] === mainComp) candidates[candCount++] = i;

  const runwayLength = Math.max(1, Math.min(8, mainSize - length));
  const usedStamp = new Int32Array(N);
  const seenStamp = new Int32Array(N);
  let uStamp = 0, sStamp = 0;

  const evaluate = (indices, dIdx) => {
    const vx = dx[dIdx], vy = dy[dIdx];
    uStamp++;
    for (let i = 0; i < length; i++) usedStamp[indices[i]] = uStamp;
    const hIdx = indices[0], hx = hIdx % cols, hy = (hIdx - hx) / cols;
    for (let d = 1; d <= runwayLength; d++) {
      const rx = hx + vx * d, ry = hy + vy * d;
      if (rx < 0 || rx >= cols || ry < 0 || ry >= rows) return -1;
      const ri = ry * cols + rx;
      if (blockedGrid[ri] || usedStamp[ri] === uStamp) return -1;
    }
    sStamp++;
    const first = (hy + vy) * cols + (hx + vx);
    seenStamp[first] = sStamp;
    let head = 0, tail = 0;
    queue[tail++] = first;
    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % cols, cy = (cur - cx) / cols;
      if (cx + 1 < cols) { const ni = cur + 1; if (!blockedGrid[ni] && usedStamp[ni] !== uStamp && seenStamp[ni] !== sStamp) { seenStamp[ni] = sStamp; queue[tail++] = ni; } }
      if (cx > 0)        { const ni = cur - 1; if (!blockedGrid[ni] && usedStamp[ni] !== uStamp && seenStamp[ni] !== sStamp) { seenStamp[ni] = sStamp; queue[tail++] = ni; } }
      if (cy + 1 < rows) { const ni = cur + cols; if (!blockedGrid[ni] && usedStamp[ni] !== uStamp && seenStamp[ni] !== sStamp) { seenStamp[ni] = sStamp; queue[tail++] = ni; } }
      if (cy > 0)        { const ni = cur - cols; if (!blockedGrid[ni] && usedStamp[ni] !== uStamp && seenStamp[ni] !== sStamp) { seenStamp[ni] = sStamp; queue[tail++] = ni; } }
    }
    return mainSize - length - tail;
  };

  let best = null;
  const toResult = (indices, dIdx, cost) => {
    const body = new Array(length);
    for (let i = 0; i < length; i++) {
      const idx = indices[i], x = idx % cols;
      body[i] = { x, y: (idx - x) / cols };
    }
    return { body, direction: [dx[dIdx], dy[dIdx]], cost };
  };
  const consider = (indices, dIdx) => {
    const cost = evaluate(indices, dIdx);
    if (cost < 0) return false;
    if (!best || cost < best.cost) best = toResult(indices, dIdx, cost);
    return cost === 0;
  };

  const pickCand = () => candidates[Math.floor(Math.random() * candCount)];
  const buf = new Int32Array(length);
  const revBuf = new Int32Array(length);

  if (length <= Math.floor(Math.min(cols, rows) / 2)) {
    for (let attempt = 0; attempt < 40; attempt++) {
      const start = pickCand(), dIdx = Math.floor(Math.random() * 4);
      const vx = dx[dIdx], vy = dy[dIdx];
      const hx = start % cols, hy = (start - hx) / cols;
      let ok = true;
      for (let i = 0; i < length; i++) {
        const x = hx - vx * i, y = hy - vy * i;
        if (x < 0 || x >= cols || y < 0 || y >= rows) { ok = false; break; }
        const idx = y * cols + x;
        if (blockedGrid[idx]) { ok = false; break; }
        buf[i] = idx;
      }
      if (ok && consider(buf, dIdx)) return best;
    }
  }

  const walkStamp = new Int32Array(N);
  let wStamp = 0;
  const opts = new Int32Array(4);
  const dirOf = (headIdx, neckIdx) => {
    const diff = headIdx - neckIdx;
    if (diff === 1) return 0;
    if (diff === cols) return 1;
    if (diff === -1) return 2;
    return 3;
  };
  for (let attempt = 0; attempt < tries; attempt++) {
    const start = pickCand();
    wStamp++;
    buf[0] = start;
    walkStamp[start] = wStamp;
    let len = 1;
    while (len < length) {
      const tip = buf[len - 1];
      const tx = tip % cols, ty = (tip - tx) / cols;
      let oc = 0;
      if (tx + 1 < cols) { const ni = tip + 1; if (!blockedGrid[ni] && walkStamp[ni] !== wStamp) opts[oc++] = ni; }
      if (tx > 0)        { const ni = tip - 1; if (!blockedGrid[ni] && walkStamp[ni] !== wStamp) opts[oc++] = ni; }
      if (ty + 1 < rows) { const ni = tip + cols; if (!blockedGrid[ni] && walkStamp[ni] !== wStamp) opts[oc++] = ni; }
      if (ty > 0)        { const ni = tip - cols; if (!blockedGrid[ni] && walkStamp[ni] !== wStamp) opts[oc++] = ni; }
      if (!oc) break;
      let pick = opts[Math.floor(Math.random() * oc)];
      if (oc > 1 && Math.random() > 0.2) {
        let fewest = 9, ties = 0;
        for (let k = 0; k < oc; k++) {
          const ni = opts[k], nx = ni % cols, ny = (ni - nx) / cols;
          let onward = 0;
          if (nx + 1 < cols && !blockedGrid[ni + 1] && walkStamp[ni + 1] !== wStamp) onward++;
          if (nx > 0        && !blockedGrid[ni - 1] && walkStamp[ni - 1] !== wStamp) onward++;
          if (ny + 1 < rows && !blockedGrid[ni + cols] && walkStamp[ni + cols] !== wStamp) onward++;
          if (ny > 0        && !blockedGrid[ni - cols] && walkStamp[ni - cols] !== wStamp) onward++;
          if (onward < fewest) { fewest = onward; pick = ni; ties = 1; }
          else if (onward === fewest && Math.random() < 1 / (++ties)) { pick = ni; }
        }
      }
      buf[len++] = pick;
      walkStamp[pick] = wStamp;
    }
    if (len < length) continue;
    for (let i = 0; i < length; i++) revBuf[i] = buf[length - 1 - i];
    if (length > 1) {
      if (consider(revBuf, dirOf(revBuf[0], revBuf[1]))) return best;
      if (consider(buf, dirOf(buf[0], buf[1]))) return best;
    } else {
      for (let d = 0; d < 4; d++) if (consider(buf, d)) return best;
    }
    if (best && best.cost <= 2 && attempt >= 16) return best;
  }
  return best;
};

// Shared Web Audio engine (single AudioContext across 1P & Multi, scheduler active only while playing)
// and canvas rendering caches for smooth 60/120 Hz playback.
window.SnakeShared = (function () {
  'use strict';

  const CHORDS = [[48, 52, 55], [45, 48, 52], [41, 45, 48], [43, 47, 50]];
  const MELODY = [
    64, null, 67, 64, 62, null, 60, null, 60, null, 64, 67, 64, null, 62, null,
    60, null, 64, 65, 64, null, 60, null, 62, null, 67, 64, 62, null, 60, null
  ];

  let sharedAudio = null;
  function ensureSharedGraph(volume) {
    if (sharedAudio) return sharedAudio;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    try {
      const c = new AudioContextClass();
      const master = c.createGain();
      const musicBus = c.createGain();
      const effectsBus = c.createGain();
      const filter = c.createBiquadFilter();
      filter.type = 'lowpass'; filter.frequency.value = 1850; filter.Q.value = .5;
      const compressor = c.createDynamicsCompressor();
      compressor.threshold.value = -20; compressor.ratio.value = 3;
      musicBus.connect(filter); filter.connect(master);
      effectsBus.connect(master); master.connect(compressor); compressor.connect(c.destination);
      master.gain.value = volume;
      musicBus.gain.value = .8;
      effectsBus.gain.value = .45;
      sharedAudio = { context: c, master, musicBus, effectsBus };
      return sharedAudio;
    } catch (_) {
      return null;
    }
  }

  function createAudioEngine(hooks) {
    const getPrefs = hooks.getPrefs;
    const shouldPlay = hooks.shouldPlay;
    const getTempo = hooks.getTempo;
    const isFastSim = hooks.isFastSim || (() => false);

    return {
      active: false,
      notes: new Set(),
      beat: 0,
      tempo: 88,
      nextBeat: 0,
      timer: 0,
      unlock() {
        const g = ensureSharedGraph(getPrefs().volume);
        if (!g) return;
        if (!this.nextBeat) this.nextBeat = g.context.currentTime + .12;
        if (g.context.state === 'suspended') g.context.resume().then(() => this.sync()).catch(() => {});
        this.sync();
      },
      sync() {
        if (!sharedAudio) return;
        const prefs = getPrefs();
        const play = !!(shouldPlay() && prefs.music && prefs.volume > 0 && !document.hidden);
        sharedAudio.master.gain.setTargetAtTime(prefs.volume, sharedAudio.context.currentTime, .035);
        if (play !== this.active) {
          this.active = play;
          if (play) {
            this.nextBeat = sharedAudio.context.currentTime + .09;
            if (!this.timer) this.timer = setInterval(() => this.schedule(), 50);
          } else {
            if (this.timer) { clearInterval(this.timer); this.timer = 0; }
            this.stopMusicNotes();
          }
        }
      },
      stopMusicNotes() {
        if (!sharedAudio) return;
        const now = sharedAudio.context.currentTime;
        for (const note of this.notes) {
          if (!note.music) continue;
          note.gain.gain.cancelScheduledValues(now);
          note.gain.gain.setTargetAtTime(.0001, now, .02);
          try { note.source.stop(now + .10); } catch (_) {}
        }
      },
      resetMusic() {
        this.stopMusicNotes(); this.beat = 0; this.tempo = 88;
        if (sharedAudio) this.nextBeat = sharedAudio.context.currentTime + .12;
      },
      note(midi, start, duration, amplitude, type, music) {
        if (!sharedAudio) return;
        const c = sharedAudio.context, source = c.createOscillator(), gain = c.createGain();
        source.type = type;
        source.frequency.value = 440 * Math.pow(2, (midi - 69) / 12);
        gain.gain.setValueAtTime(.0001, start);
        gain.gain.exponentialRampToValueAtTime(amplitude, start + Math.min(.035, duration / 4));
        gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
        source.connect(gain); gain.connect(music ? sharedAudio.musicBus : sharedAudio.effectsBus);
        const entry = { source, gain, music };
        this.notes.add(entry);
        source.onended = () => { source.disconnect(); gain.disconnect(); this.notes.delete(entry); };
        source.start(start); source.stop(start + duration + .02);
      },
      schedule() {
        if (!this.active || !sharedAudio || sharedAudio.context.state !== 'running') return;
        const now = sharedAudio.context.currentTime;
        if (this.nextBeat < now - .1) this.nextBeat = now + .06;
        while (this.nextBeat < now + .20) {
          this.tempo += (getTempo() - this.tempo) * .35;
          const beatDuration = 60 / this.tempo;
          const index = this.beat % 32, chord = CHORDS[Math.floor(index / 8)], time = this.nextBeat;
          if (index % 4 === 0) for (let i = 0; i < chord.length; i++) this.note(chord[i] + 12, time, beatDuration * 3.6, .022, 'sine', true);
          if (index % 2 === 0) this.note(chord[0] - 12, time, beatDuration * .70, .08, 'triangle', true);
          if (MELODY[index] !== null) this.note(MELODY[index], time, beatDuration * .82, .047, 'triangle', true);
          this.nextBeat += beatDuration; this.beat++;
        }
      },
      effect(notes) {
        if (!sharedAudio) return;
        const prefs = getPrefs();
        if (!prefs.sound || !prefs.volume) return;
        const t = sharedAudio.context.currentTime;
        for (let i = 0; i < notes.length; i++) {
          const n = notes[i];
          this.note(n[0], t + n[1], n[2], n[3], n[4], false);
        }
      },
      eat(player) {
        if (typeof player === 'number') {
          const base = [72, 74, 76, 77, 79, 81][player % 6];
          this.effect([[base, 0, .095, .10, 'sine'], [base + 4, .06, .12, .065, 'sine']]);
        } else {
          this.effect([[72, 0, .095, .11, 'sine'], [76, .06, .13, .075, 'sine']]);
        }
      },
      end() { this.effect([[55, 0, .23, .11, 'triangle'], [48, .14, .35, .08, 'sine']]); },
      revive() { this.effect([[60, 0, .18, .07, 'sine'], [64, .07, .18, .07, 'sine'], [67, .14, .18, .07, 'sine']]); },
      tick(go) { this.effect(go ? [[79, 0, .24, .09, 'sine'], [72, 0, .24, .05, 'triangle']] : [[67, 0, .12, .08, 'sine']]); },
      finish() { this.effect([[67, 0, .24, .07, 'sine'], [72, .09, .24, .07, 'sine'], [76, .18, .24, .07, 'sine'], [79, .27, .24, .07, 'sine']]); },
      decay(sd) {
        if (isFastSim()) return;
        this.effect(sd
          ? [[53, 0, .12, .075, 'triangle'], [46, .05, .16, .06, 'sine']]
          : [[50, 0, .14, .06, 'triangle'], [45, .055, .17, .048, 'sine']]);
      },
      shrinkWarn(sec) {
        if (isFastSim()) return;
        const midi = sec <= 1 ? 76 : (sec === 2 ? 74 : 71);
        this.effect([[midi, 0, .075, .048, 'sine']]);
      },
      shrinkClose() {
        if (isFastSim()) return;
        this.effect([[43, 0, .18, .075, 'triangle'], [38, .045, .23, .058, 'sine']]);
      },
      suddenDeath() {
        if (isFastSim()) return;
        this.effect([[57, 0, .20, .072, 'triangle'], [63, .08, .26, .062, 'sine']]);
      }
    };
  }

  function createGridCache(g, cols, rows, dpr) {
    const pad = 1;
    const w = g.width + pad * 2, h = g.height + pad * 2;
    const off = document.createElement('canvas');
    off.width = Math.max(1, Math.round(w * dpr));
    off.height = Math.max(1, Math.round(h * dpr));
    const octx = off.getContext('2d');
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
    octx.fillStyle = '#0e0e0d';
    octx.fillRect(pad, pad, g.width, g.height);
    octx.lineWidth = 1;
    octx.strokeStyle = '#2d2d2a';
    octx.strokeRect(pad - .5, pad - .5, g.width + 1, g.height + 1);
    octx.strokeStyle = 'rgba(255,255,255,.026)';
    octx.beginPath();
    const cell = g.cell;
    for (let x = 1; x < cols; x++) {
      const px = pad + x * cell + .5;
      octx.moveTo(px, pad); octx.lineTo(px, pad + g.height);
    }
    for (let y = 1; y < rows; y++) {
      const py = pad + y * cell + .5;
      octx.moveTo(pad, py); octx.lineTo(pad + g.width, py);
    }
    octx.stroke();
    return { canvas: off, w, h, pad };
  }

  function drawObstaclesBatched(ctx, g, obstacles, nowMs, dim, color) {
    if (!obstacles.length) return;
    const cell = g.cell, inset = Math.max(1, cell * .085), s = cell - 2 * inset - 2;
    const lw = Math.max(1, cell * .055);
    const steady = [];
    const fading = [];
    for (let i = 0; i < obstacles.length; i++) {
      const o = obstacles[i];
      const f = Math.min(1, (nowMs - o.born) / 200, (o.expires - nowMs) / 350);
      if (f >= 0.999) steady.push(o);
      else fading.push({ o, a: dim * Math.max(.1, f) });
    }
    if (steady.length) {
      ctx.fillStyle = color;
      ctx.globalAlpha = dim * .065;
      for (let i = 0; i < steady.length; i++) {
        const cells = steady[i].cells;
        for (let j = 0; j < cells.length; j++) {
          const p = cells[j];
          ctx.fillRect(g.x + p.x * cell + inset + 1, g.y + p.y * cell + inset + 1, s, s);
        }
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.globalAlpha = dim * .85;
      ctx.beginPath();
      for (let i = 0; i < steady.length; i++) {
        const cells = steady[i].cells;
        for (let j = 0; j < cells.length; j++) {
          const p = cells[j];
          const x = g.x + p.x * cell + inset + 1, y = g.y + p.y * cell + inset + 1;
          ctx.rect(x, y, s, s);
          ctx.moveTo(x + s * .25, y + s * .25); ctx.lineTo(x + s * .75, y + s * .75);
          ctx.moveTo(x + s * .75, y + s * .25); ctx.lineTo(x + s * .25, y + s * .75);
        }
      }
      ctx.stroke();
    }
    for (let i = 0; i < fading.length; i++) {
      const item = fading[i], cells = item.o.cells, a = item.a;
      ctx.fillStyle = color;
      ctx.globalAlpha = a * .065;
      for (let j = 0; j < cells.length; j++) {
        const p = cells[j];
        ctx.fillRect(g.x + p.x * cell + inset + 1, g.y + p.y * cell + inset + 1, s, s);
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.globalAlpha = a * .85;
      ctx.beginPath();
      for (let j = 0; j < cells.length; j++) {
        const p = cells[j];
        const x = g.x + p.x * cell + inset + 1, y = g.y + p.y * cell + inset + 1;
        ctx.rect(x, y, s, s);
        ctx.moveTo(x + s * .25, y + s * .25); ctx.lineTo(x + s * .75, y + s * .75);
        ctx.moveTo(x + s * .75, y + s * .25); ctx.lineTo(x + s * .25, y + s * .75);
      }
      ctx.stroke();
    }
  }

  return { createAudioEngine, createGridCache, drawObstaclesBatched };
})();
