(function (root) {
  'use strict';

  const MULTI_ENGINES = [
    { id: 'human',   name: 'Human',   desc: 'Manual keyboard or controller input' },
    { id: 'easy',    name: 'Easy',    desc: 'Beginner AI (~200ms cut-off lag, loose greedy chase, overshoots turns)' },
    { id: 'medium',  name: 'Medium',  desc: 'Casual AI (~100ms cut-off lag, nearest-food BFS, small pocket check)' },
    { id: 'hard',    name: 'Hard',    desc: 'Strong AI (0ms reflex, BFS + flood-fill + head-on avoidance, no Voronoi/Minimax)' },
    { id: 'optimal', name: 'Optimal', desc: 'Apex AI (Voronoi + 2-food chaining + 2-ply clash Minimax + cut-off killer + invuln rush)' }
  ];

  const ORTHO = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const nowMs = () => (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();

  function relDirs(dir) {
    const fx = dir[0], fy = dir[1];
    return [
      [fy, -fx],  // 0: Left
      [fx, fy],   // 1: Straight
      [-fy, fx]   // 2: Right
    ];
  }

  function manhattan(ax, ay, bx, by) {
    return Math.abs(ax - bx) + Math.abs(ay - by);
  }

  function hasDuplicateTail(body) {
    const n = body.length;
    return n >= 2 && body[n - 1].x === body[n - 2].x && body[n - 1].y === body[n - 2].y;
  }

  // Zero-allocation scratch buffers for BFS, flood-fill, and N-source Voronoi
  const scratch = {
    size: 0,
    stamp: 1,
    seen: null,
    queue: null,
    dist: null,
    parent: null,
    distMe: null,
    distOpp: null,
    owner: null,
    qA: null,
    qB: null,
    qOwner: null,
    ensure(n) {
      if (this.size >= n) return;
      this.size = n;
      this.seen = new Int32Array(n);
      this.queue = new Int32Array(n);
      this.dist = new Int32Array(n);
      this.parent = new Int32Array(n);
      this.distMe = new Int32Array(n);
      this.distOpp = new Int32Array(n);
      this.owner = new Int8Array(n);
      this.qA = new Int32Array(n);
      this.qB = new Int32Array(n);
      this.qOwner = new Int8Array(n);
      this.stamp = 1;
    },
    nextStamp() {
      this.stamp++;
      if (this.stamp > 0x70000000) {
        this.seen.fill(0);
        this.stamp = 1;
      }
      return this.stamp;
    }
  };

  function build1PLethal(cols, rows, snake, obstacles, keepTail) {
    const grid = new Uint8Array(cols * rows);
    if (obstacles) {
      for (let i = 0; i < obstacles.length; i++) {
        const cells = obstacles[i].cells || obstacles[i];
        for (let j = 0; j < cells.length; j++) {
          const c = cells[j];
          if (c.x >= 0 && c.x < cols && c.y >= 0 && c.y < rows) grid[c.y * cols + c.x] = 1;
        }
      }
    }
    const end = (keepTail || hasDuplicateTail(snake)) ? snake.length : snake.length - 1;
    for (let i = 0; i < end; i++) {
      const c = snake[i];
      if (c.x >= 0 && c.x < cols && c.y >= 0 && c.y < rows) grid[c.y * cols + c.x] = 1;
    }
    return grid;
  }

  function stampObstacles(grid, cols, rows, obstacles) {
    if (!obstacles || !obstacles.length) return;
    for (let i = 0; i < obstacles.length; i++) {
      const cells = obstacles[i].cells || obstacles[i];
      for (let j = 0; j < cells.length; j++) {
        const c = cells[j];
        if (c.x >= 0 && c.x < cols && c.y >= 0 && c.y < rows) grid[c.y * cols + c.x] = 1;
      }
    }
  }

  function buildMultiLethal(cols, rows, players, meIdx, ignoreInvulnSafety, obstacles) {
    const grid = new Uint8Array(cols * rows);
    const me = players[meIdx];
    if (!me || !me.alive) {
      stampObstacles(grid, cols, rows, obstacles);
      return grid;
    }
    // Protected snakes pass through both snakes and obstacles (only walls kill); respect them again 400ms before expiry.
    if (!ignoreInvulnSafety && me.invuln > 400) return grid;
    stampObstacles(grid, cols, rows, obstacles);

    for (let pi = 0; pi < players.length; pi++) {
      const p = players[pi];
      if (!p.alive) continue;
      if (pi !== meIdx && !ignoreInvulnSafety && p.invuln > 400) continue;
      const end = hasDuplicateTail(p.body) ? p.body.length : p.body.length - 1;
      for (let i = 0; i < end; i++) {
        const c = p.body[i];
        if (c.x >= 0 && c.x < cols && c.y >= 0 && c.y < rows) grid[c.y * cols + c.x] = 1;
      }
    }
    return grid;
  }

  function floodFill(cols, rows, sx, sy, lethal, cap, targetIdx, recordCells, allowStartBlocked) {
    const n = cols * rows;
    if (sx < 0 || sx >= cols || sy < 0 || sy >= rows) return { count: 0, reachedTarget: false, cells: null };
    const startIdx = sy * cols + sx;
    if (!allowStartBlocked && lethal[startIdx]) return { count: 0, reachedTarget: false, cells: null };

    scratch.ensure(n);
    const mark = scratch.nextStamp();
    const seen = scratch.seen;
    const queue = scratch.queue;
    let head = 0, tail = 0;
    seen[startIdx] = mark;
    queue[tail++] = startIdx;

    let count = allowStartBlocked ? 0 : 1;
    let reachedTarget = targetIdx === startIdx;
    const limit = cap || n;
    const cells = recordCells ? new Uint8Array(n) : null;
    if (cells && !allowStartBlocked) cells[startIdx] = 1;

    while (head < tail && count < limit) {
      const idx = queue[head++];
      const x = idx % cols, y = (idx - x) / cols;
      if (x + 1 < cols) {
        const ni = idx + 1;
        if (ni === targetIdx) reachedTarget = true;
        if (seen[ni] !== mark && !lethal[ni]) {
          seen[ni] = mark; queue[tail++] = ni; count++;
          if (cells) cells[ni] = 1;
          if (count >= limit) break;
        }
      }
      if (x > 0) {
        const ni = idx - 1;
        if (ni === targetIdx) reachedTarget = true;
        if (seen[ni] !== mark && !lethal[ni]) {
          seen[ni] = mark; queue[tail++] = ni; count++;
          if (cells) cells[ni] = 1;
          if (count >= limit) break;
        }
      }
      if (y + 1 < rows) {
        const ni = idx + cols;
        if (ni === targetIdx) reachedTarget = true;
        if (seen[ni] !== mark && !lethal[ni]) {
          seen[ni] = mark; queue[tail++] = ni; count++;
          if (cells) cells[ni] = 1;
          if (count >= limit) break;
        }
      }
      if (y > 0) {
        const ni = idx - cols;
        if (ni === targetIdx) reachedTarget = true;
        if (seen[ni] !== mark && !lethal[ni]) {
          seen[ni] = mark; queue[tail++] = ni; count++;
          if (cells) cells[ni] = 1;
          if (count >= limit) break;
        }
      }
    }
    return { count, reachedTarget, cells };
  }

  function bfsPath(cols, rows, startX, startY, targets, lethal, releaseTime) {
    const n = cols * rows;
    if (!targets || !targets.length) return null;
    scratch.ensure(n);
    const mark = scratch.nextStamp();
    const seen = scratch.seen;
    const queue = scratch.queue;
    const dist = scratch.dist;
    const parent = scratch.parent;

    const targetMap = new Uint8Array(n);
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      if (t && t.x >= 0 && t.x < cols && t.y >= 0 && t.y < rows) targetMap[t.y * cols + t.x] = 1;
    }

    const startIdx = startY * cols + startX;
    seen[startIdx] = mark;
    dist[startIdx] = 0;
    parent[startIdx] = -1;
    let head = 0, tail = 0;
    queue[tail++] = startIdx;

    let foundIdx = -1;
    while (head < tail) {
      const idx = queue[head++];
      const d = dist[idx] + 1;
      const x = idx % cols, y = (idx - x) / cols;
      for (let k = 0; k < 4; k++) {
        const nx = x + ORTHO[k][0], ny = y + ORTHO[k][1];
        if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
        const ni = ny * cols + nx;
        if (seen[ni] === mark) continue;
        if (releaseTime) {
          if (releaseTime[ni] > d) continue;
        } else {
          if (lethal[ni] && !targetMap[ni]) continue;
        }
        seen[ni] = mark;
        dist[ni] = d;
        parent[ni] = idx;
        if (targetMap[ni]) { foundIdx = ni; break; }
        queue[tail++] = ni;
      }
      if (foundIdx >= 0) break;
    }

    if (foundIdx < 0) return null;
    const path = [];
    let cur = foundIdx;
    while (cur !== -1 && cur !== startIdx) {
      const x = cur % cols, y = (cur - x) / cols;
      path.push({ x, y });
      cur = parent[cur];
    }
    path.reverse();
    return path;
  }

  // Multi-snake Voronoi: BFS from `meHead` + simultaneous multi-source BFS from ALL other alive snakes.
  // Returns { myTerr, oppTerr, contested, distMe, distOpp, map, counts }.
  function computeMultiVoronoi(cols, rows, players, meIdx, meHeadOverride, blockedMe, blockedOpp, recordMap) {
    const n = cols * rows;
    scratch.ensure(n);
    const distMe = scratch.distMe;
    const distOpp = scratch.distOpp;
    const owner = scratch.owner;
    const qA = scratch.qA;
    const qB = scratch.qB;
    const qOwner = scratch.qOwner;
    const INF = 1e9;
    distMe.fill(INF);
    distOpp.fill(INF);
    if (recordMap) owner.fill(-1);

    let hA = 0, tA = 0, hB = 0, tB = 0;
    const me = players[meIdx];
    const mh = meHeadOverride || (me && me.alive ? me.body[0] : null);
    if (mh && mh.x >= 0 && mh.x < cols && mh.y >= 0 && mh.y < rows) {
      const ia = mh.y * cols + mh.x;
      distMe[ia] = 0;
      qA[tA++] = ia;
    }

    for (let i = 0; i < players.length; i++) {
      if (i === meIdx) continue;
      const p = players[i];
      if (!p.alive || !p.body.length) continue;
      const oh = p.body[0];
      if (oh.x < 0 || oh.x >= cols || oh.y < 0 || oh.y >= rows) continue;
      const ib = oh.y * cols + oh.x;
      if (distOpp[ib] > 0) {
        distOpp[ib] = 0;
        if (recordMap) owner[ib] = i;
        qB[tB] = ib;
        qOwner[tB] = i;
        tB++;
      }
    }

    while (hA < tA) {
      const idx = qA[hA++];
      const nd = distMe[idx] + 1;
      const x = idx % cols, y = (idx - x) / cols;
      if (x + 1 < cols && !blockedMe[idx + 1] && distMe[idx + 1] === INF) { distMe[idx + 1] = nd; qA[tA++] = idx + 1; }
      if (x > 0 && !blockedMe[idx - 1] && distMe[idx - 1] === INF) { distMe[idx - 1] = nd; qA[tA++] = idx - 1; }
      if (y + 1 < rows && !blockedMe[idx + cols] && distMe[idx + cols] === INF) { distMe[idx + cols] = nd; qA[tA++] = idx + cols; }
      if (y > 0 && !blockedMe[idx - cols] && distMe[idx - cols] === INF) { distMe[idx - cols] = nd; qA[tA++] = idx - cols; }
    }

    while (hB < tB) {
      const idx = qB[hB];
      const ow = qOwner[hB];
      hB++;
      const nd = distOpp[idx] + 1;
      const x = idx % cols, y = (idx - x) / cols;
      if (x + 1 < cols && !blockedOpp[idx + 1]) {
        const ni = idx + 1;
        if (distOpp[ni] === INF) { distOpp[ni] = nd; if (recordMap) owner[ni] = ow; qB[tB] = ni; qOwner[tB] = ow; tB++; }
        else if (recordMap && distOpp[ni] === nd && owner[ni] !== ow) owner[ni] = -2;
      }
      if (x > 0 && !blockedOpp[idx - 1]) {
        const ni = idx - 1;
        if (distOpp[ni] === INF) { distOpp[ni] = nd; if (recordMap) owner[ni] = ow; qB[tB] = ni; qOwner[tB] = ow; tB++; }
        else if (recordMap && distOpp[ni] === nd && owner[ni] !== ow) owner[ni] = -2;
      }
      if (y + 1 < rows && !blockedOpp[idx + cols]) {
        const ni = idx + cols;
        if (distOpp[ni] === INF) { distOpp[ni] = nd; if (recordMap) owner[ni] = ow; qB[tB] = ni; qOwner[tB] = ow; tB++; }
        else if (recordMap && distOpp[ni] === nd && owner[ni] !== ow) owner[ni] = -2;
      }
      if (y > 0 && !blockedOpp[idx - cols]) {
        const ni = idx - cols;
        if (distOpp[ni] === INF) { distOpp[ni] = nd; if (recordMap) owner[ni] = ow; qB[tB] = ni; qOwner[tB] = ow; tB++; }
        else if (recordMap && distOpp[ni] === nd && owner[ni] !== ow) owner[ni] = -2;
      }
    }

    let myTerr = 0, oppTerr = 0, contested = 0;
    const map = recordMap ? new Int8Array(n) : null;
    const counts = recordMap ? new Int32Array(players.length) : null;
    if (map) map.fill(-1); // -1 = unreachable, -2 = contested, 0..N-1 = player index
    for (let i = 0; i < n; i++) {
      const dm = distMe[i], dOp = distOpp[i];
      if (dm === INF && dOp === INF) continue;
      if (dm < dOp) {
        myTerr++;
        if (map) { map[i] = meIdx; counts[meIdx]++; }
      } else if (dOp < dm) {
        oppTerr++;
        if (map) {
          map[i] = owner[i];
          if (owner[i] >= 0) counts[owner[i]]++;
        }
      } else {
        contested++;
        if (map) map[i] = -2;
      }
    }
    return { myTerr, oppTerr, contested, distMe, distOpp, map, counts };
  }

  // Full board N-player Voronoi for canvas visualization (independent of which snake is AI)
  function computeBoardVoronoi(cols, rows, players, obstacles) {
    const n = cols * rows;
    const blocked = new Uint8Array(n);
    stampObstacles(blocked, cols, rows, obstacles);
    for (let pi = 0; pi < players.length; pi++) {
      const p = players[pi];
      if (!p.alive || p.invuln > 400) continue;
      const end = hasDuplicateTail(p.body) ? p.body.length : p.body.length - 1;
      for (let i = 0; i < end; i++) {
        const c = p.body[i];
        if (c.x >= 0 && c.x < cols && c.y >= 0 && c.y < rows) blocked[c.y * cols + c.x] = 1;
      }
    }
    scratch.ensure(n);
    const dist = scratch.dist;
    const owner = scratch.owner;
    const q = scratch.queue;
    const qOwner = scratch.qOwner;
    const INF = 1e9;
    dist.fill(INF);
    owner.fill(-1);
    let head = 0, tail = 0;
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (!p.alive || !p.body.length) continue;
      const h = p.body[0];
      if (h.x < 0 || h.x >= cols || h.y < 0 || h.y >= rows) continue;
      const idx = h.y * cols + h.x;
      dist[idx] = 0;
      owner[idx] = i;
      q[tail] = idx;
      qOwner[tail] = i;
      tail++;
    }
    while (head < tail) {
      const idx = q[head], ow = qOwner[head];
      head++;
      const nd = dist[idx] + 1;
      const x = idx % cols, y = (idx - x) / cols;
      for (let k = 0; k < 4; k++) {
        const nx = x + ORTHO[k][0], ny = y + ORTHO[k][1];
        if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
        const ni = ny * cols + nx;
        if (blocked[ni]) continue;
        if (dist[ni] === INF) {
          dist[ni] = nd; owner[ni] = ow; q[tail] = ni; qOwner[tail] = ow; tail++;
        } else if (dist[ni] === nd && owner[ni] !== ow) {
          owner[ni] = -2;
        }
      }
    }
    const map = new Int8Array(owner.subarray(0, n));
    const counts = new Int32Array(players.length);
    let contested = 0;
    for (let i = 0; i < n; i++) {
      if (map[i] >= 0) counts[map[i]]++;
      else if (map[i] === -2) contested++;
    }
    return { map, counts, contested };
  }

  // =========================================================================
  // 1P AI:
  //  - Easy (no obstacles): Exact Hamiltonian Cycle + Provably Safe Shortcuts
  //  - Obstacles (Normal / Hard / Timed): Time-Aware BFS + Virtual Tail-Safety + Articulation-Free Tail-Chase
  // =========================================================================
  const cycleCache = new Map();

  function getHamiltonianCycle(cols, rows) {
    const key = cols + 'x' + rows;
    if (cycleCache.has(key)) return cycleCache.get(key);

    const cells = [];
    if (rows % 2 === 0) {
      cells.push({ x: 0, y: 0 });
      for (let y = 0; y < rows; y++) {
        if (y % 2 === 0) {
          for (let x = 1; x < cols; x++) cells.push({ x, y });
        } else {
          for (let x = cols - 1; x >= 1; x--) cells.push({ x, y });
        }
      }
      for (let y = rows - 1; y >= 1; y--) cells.push({ x: 0, y });
    } else if (cols % 2 === 0) {
      cells.push({ x: 0, y: 0 });
      for (let x = 0; x < cols; x++) {
        if (x % 2 === 0) {
          for (let y = 1; y < rows; y++) cells.push({ x, y });
        } else {
          for (let y = rows - 1; y >= 1; y--) cells.push({ x, y });
        }
      }
      for (let x = cols - 1; x >= 1; x--) cells.push({ x, y: 0 });
    } else {
      cells.push({ x: 0, y: 0 });
      for (let y = 0; y <= rows - 3; y++) {
        if (y % 2 === 0) {
          for (let x = 1; x < cols; x++) cells.push({ x, y });
        } else {
          for (let x = cols - 1; x >= 1; x--) cells.push({ x, y });
        }
      }
      cells.push({ x: cols - 1, y: rows - 2 });
      for (let x = cols - 2; x >= 1; x--) {
        if ((cols - 2 - x) % 2 === 0) {
          cells.push({ x, y: rows - 2 });
          cells.push({ x, y: rows - 1 });
        } else {
          cells.push({ x, y: rows - 1 });
          cells.push({ x, y: rows - 2 });
        }
      }
      for (let y = rows - 1; y >= 1; y--) cells.push({ x: 0, y });
    }

    const N = cells.length;
    const ord = new Int32Array(cols * rows).fill(-1);
    for (let i = 0; i < N; i++) ord[cells[i].y * cols + cells[i].x] = i;

    const info = { cols, rows, N, cells, ord, exact: N === cols * rows };
    cycleCache.set(key, info);
    return info;
  }

  function cdist(a, b, N) { return (b - a + N) % N; }

  function checkCycleOrientation(cols, snake, cyc) {
    const N = cyc.N, ord = cyc.ord;
    const hOrd = ord[snake[0].y * cols + snake[0].x];
    if (hOrd < 0) return 0;
    for (const sign of [1, -1]) {
      let ok = true, prevGap = 0;
      for (let i = 1; i < snake.length; i++) {
        // Eating consecutive foods stacks duplicate tail cells at the end; skip identical adjacent segments.
        if (snake[i].x === snake[i - 1].x && snake[i].y === snake[i - 1].y) continue;
        const o = ord[snake[i].y * cols + snake[i].x];
        if (o < 0) { ok = false; break; }
        const gap = sign === 1 ? cdist(o, hOrd, N) : cdist(hOrd, o, N);
        if (gap <= prevGap) { ok = false; break; }
        prevGap = gap;
      }
      if (ok) return sign;
    }
    return 0;
  }

  function choose1PHamiltonian(state, opts) {
    const { cols, rows, snake, direction, food } = state;
    const cyc = getHamiltonianCycle(cols, rows);
    const sign = checkCycleOrientation(cols, snake, cyc);
    if (sign === 0) return null;

    const N = cyc.N, ord = cyc.ord;
    const hx = snake[0].x, hy = snake[0].y;
    const hOrd = ord[hy * cols + hx];
    const tail = snake[snake.length - 1];
    const tOrd = ord[tail.y * cols + tail.x];
    const fOrd = (food && food.x >= 0 && food.x < cols && food.y >= 0 && food.y < rows) ? ord[food.y * cols + food.x] : -1;
    // On odd*odd boards one corner sits off-cycle; if food lands there, hand off to the tail-safe BFS solver to grab it.
    if (food && fOrd < 0) return null;

    const fwd = (a, b) => sign === 1 ? cdist(a, b, N) : cdist(b, a, N);
    const distToTail = tOrd === hOrd ? N : fwd(hOrd, tOrd);
    const distToFood = fOrd >= 0 ? fwd(hOrd, fOrd) : N;

    const fillRatio = snake.length / N;
    const baseSlack = (hasDuplicateTail(snake) ? 5 : 4) + Math.min(24, Math.ceil(snake.length * 0.12));
    // Allow fast shortcuts while board is open, then switch to pure cycle above 58% fill so all gaps unwind cleanly.
    const allowShortcuts = fillRatio < 0.58 && fOrd >= 0;

    const lethal = build1PLethal(cols, rows, snake, [], false);
    const cands = relDirs(direction);
    let best = null;

    for (let i = 0; i < 3; i++) {
      const nx = hx + cands[i][0], ny = hy + cands[i][1];
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows || lethal[ny * cols + nx]) continue;
      const nOrd = ord[ny * cols + nx];
      if (nOrd < 0) continue;

      const jump = fwd(hOrd, nOrd);
      if (jump === 0) continue;
      const eating = food && nx === food.x && ny === food.y;
      const requiredSlack = baseSlack + (eating ? 3 : 0);

      const isCycleNext = jump === 1;
      const isSafeShortcut = allowShortcuts && jump > 1 && jump < distToTail - requiredSlack && jump <= distToFood;
      if (!isCycleNext && !isSafeShortcut) continue;

      const score = isSafeShortcut ? (10000 - (distToFood - jump) * 10 + jump) : 1000;
      if (!best || score > best.score) best = { dir: cands[i], score, nx, ny, jump, isShortcut: jump > 1 };
    }

    if (!best) return null;

    const path = [{ x: best.nx, y: best.ny }];
    if (opts && opts.overlay && food && fOrd >= 0) {
      let cur = ord[best.ny * cols + best.nx];
      for (let step = 0; step < 36 && cur !== fOrd; step++) {
        cur = (cur + sign + N) % N;
        path.push(cyc.cells[cur]);
      }
    }

    return {
      dir: best.dir,
      intent: best.isShortcut ? 'Hamiltonian shortcut' : 'Hamiltonian cycle',
      debug: {
        head: snake[0],
        path,
        cycle: (opts && opts.overlay) ? cyc.cells : null,
        safeCount: N - snake.length
      }
    };
  }

  function build1PReleaseTime(cols, rows, snake, obstacles) {
    const n = cols * rows;
    const rel = new Int32Array(n);
    const INF = 1e9;
    if (obstacles) {
      for (let i = 0; i < obstacles.length; i++) {
        const cells = obstacles[i].cells || obstacles[i];
        for (let j = 0; j < cells.length; j++) {
          const c = cells[j];
          if (c.x >= 0 && c.x < cols && c.y >= 0 && c.y < rows) rel[c.y * cols + c.x] = INF;
        }
      }
    }
    const extra = hasDuplicateTail(snake) ? 1 : 0;
    const len = snake.length;
    for (let i = 0; i < len; i++) {
      const c = snake[i];
      if (c.x < 0 || c.x >= cols || c.y < 0 || c.y >= rows) continue;
      const t = len - i + extra;
      const idx = c.y * cols + c.x;
      if (t > rel[idx]) rel[idx] = t;
    }
    return rel;
  }

  function simulate1PPathEat(snake, path) {
    const sim = snake.slice();
    const steps = path.length;
    for (let i = 0; i < steps; i++) {
      sim.unshift(path[i]);
      if (i === steps - 1) sim.push(sim[sim.length - 1]);
      else sim.pop();
    }
    return sim;
  }

  function verify1PTailSafe(cols, rows, simSnake, obstacles) {
    const lethal = build1PLethal(cols, rows, simSnake, obstacles, false);
    const head = simSnake[0];
    const tail = simSnake[simSnake.length - 1];
    const tailIdx = tail.y * cols + tail.x;
    const headIdx = head.y * cols + head.x;
    const savedTail = lethal[tailIdx];
    lethal[tailIdx] = 0;
    lethal[headIdx] = 0;

    let bestCount = 0;
    let canReachTail = false;
    for (let k = 0; k < 4; k++) {
      const nx = head.x + ORTHO[k][0], ny = head.y + ORTHO[k][1];
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
      const ni = ny * cols + nx;
      if (ni === tailIdx && savedTail === 0) { canReachTail = true; bestCount = Math.max(bestCount, 1); continue; }
      if (lethal[ni]) continue;
      lethal[headIdx] = 1;
      const ff = floodFill(cols, rows, nx, ny, lethal, cols * rows, tailIdx, false, false);
      lethal[headIdx] = 0;
      if (ff.count > bestCount) bestCount = ff.count;
      if (ff.reachedTarget) canReachTail = true;
    }
    return { canReachTail, freeArea: bestCount };
  }

  function choose1PObstacles(state, opts) {
    const { cols, rows, snake, direction, food, obstacles, difficulty, timedMode, timeRemaining } = state;
    const hx = snake[0].x, hy = snake[0].y;
    const relTime = build1PReleaseTime(cols, rows, snake, obstacles);
    const lethalNow = build1PLethal(cols, rows, snake, obstacles, false);
    const obsGrid = build1PLethal(cols, rows, [], obstacles, true);
    const urgentTimed = difficulty === timedMode && typeof timeRemaining === 'number' && timeRemaining < 12000;

    let bestSafePath = null;
    let bestSafeScore = -1e9;

    if (food) {
      const directPath = bfsPath(cols, rows, hx, hy, [food], lethalNow, relTime);
      if (directPath && directPath.length) {
        if (urgentTimed) {
          return {
            dir: [directPath[0].x - hx, directPath[0].y - hy],
            intent: 'Timed sprint',
            debug: { head: snake[0], path: directPath, safeCount: directPath.length }
          };
        }
        const sim = simulate1PPathEat(snake, directPath);
        const check = verify1PTailSafe(cols, rows, sim, obstacles);
        const openSafe = check.freeArea >= Math.max(sim.length * 1.45 + 16, 48);
        if ((check.canReachTail && check.freeArea >= 4) || openSafe) {
          bestSafePath = directPath;
          bestSafeScore = 10000 - directPath.length * 10 + (check.canReachTail ? 500 : 0) + check.freeArea;
        }
      }

      if (!bestSafePath) {
        const cands = relDirs(direction);
        for (let i = 0; i < 3; i++) {
          const nx = hx + cands[i][0], ny = hy + cands[i][1];
          if (nx < 0 || nx >= cols || ny < 0 || ny >= rows || lethalNow[ny * cols + nx]) continue;
          const stepSnake = snake.slice();
          stepSnake.unshift({ x: nx, y: ny });
          const ateNow = nx === food.x && ny === food.y;
          if (ateNow) stepSnake.push(stepSnake[stepSnake.length - 1]);
          else stepSnake.pop();

          let fullPath, simAfter;
          if (ateNow) {
            fullPath = [{ x: nx, y: ny }];
            simAfter = stepSnake;
          } else {
            const subRel = build1PReleaseTime(cols, rows, stepSnake, obstacles);
            const subPath = bfsPath(cols, rows, nx, ny, [food], null, subRel);
            if (!subPath || !subPath.length) continue;
            fullPath = [{ x: nx, y: ny }].concat(subPath);
            simAfter = simulate1PPathEat(snake, fullPath);
          }
          const check = verify1PTailSafe(cols, rows, simAfter, obstacles);
          const openSafe = check.freeArea >= Math.max(simAfter.length * 1.45 + 16, 48);
          if ((check.canReachTail && check.freeArea >= 4) || openSafe) {
            const sc = 10000 - fullPath.length * 10 + (check.canReachTail ? 500 : 0) + check.freeArea * 0.5;
            if (sc > bestSafeScore) { bestSafeScore = sc; bestSafePath = fullPath; }
          }
        }
      }
    }

    if (bestSafePath && bestSafePath.length) {
      const first = bestSafePath[0];
      const vis = (opts && opts.overlay) ? floodFill(cols, rows, first.x, first.y, lethalNow, cols * rows, -1, true, false).cells : null;
      return {
        dir: [first.x - hx, first.y - hy],
        intent: 'Verified food',
        debug: { head: snake[0], path: bestSafePath, reachable: vis, safeCount: bestSafePath.length }
      };
    }

    // Articulation-free tail-chasing & compact space-packing stall
    const cands = relDirs(direction);
    let bestMove = null;
    for (let i = 0; i < 3; i++) {
      const nx = hx + cands[i][0], ny = hy + cands[i][1];
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows || lethalNow[ny * cols + nx]) continue;

      const stepSnake = snake.slice();
      stepSnake.unshift({ x: nx, y: ny });
      const eating = food && nx === food.x && ny === food.y;
      if (eating) stepSnake.push(stepSnake[stepSnake.length - 1]);
      else stepSnake.pop();

      const nextLethal = build1PLethal(cols, rows, stepSnake, obstacles, false);
      const nextTail = stepSnake[stepSnake.length - 1];
      const nextTailIdx = nextTail.y * cols + nextTail.x;

      nextLethal[ny * cols + nx] = 1;
      let maxArea = 0, canTail = false, onwardExits = 0, adjSolid = 0, adjObs = 0;
      for (let k = 0; k < 4; k++) {
        const ax = nx + ORTHO[k][0], ay = ny + ORTHO[k][1];
        if (ax < 0 || ax >= cols || ay < 0 || ay >= rows) { adjSolid++; continue; }
        const ai = ay * cols + ax;
        if (obsGrid[ai]) adjObs++;
        if (ai === nextTailIdx && !hasDuplicateTail(stepSnake)) {
          canTail = true; onwardExits++;
          maxArea = Math.max(maxArea, 1);
          continue;
        }
        if (nextLethal[ai]) { adjSolid++; continue; }
        onwardExits++;
        const ff = floodFill(cols, rows, ax, ay, nextLethal, cols * rows, nextTailIdx, false, false);
        if (ff.count > maxArea) maxArea = ff.count;
        if (ff.reachedTarget) canTail = true;
      }

      let splitPenalty = 0;
      if (onwardExits >= 2) {
        const ffCheck = floodFill(cols, rows, nx, ny, lethalNow, cols * rows, -1, false, false).count;
        if (maxArea < ffCheck - 3) splitPenalty = (ffCheck - maxArea) * 35;
      }

      const distToTail = manhattan(nx, ny, nextTail.x, nextTail.y);
      const distToFood = food ? manhattan(nx, ny, food.x, food.y) : 0;

      const score =
        (canTail ? 100000 : 0) +
        maxArea * 180 -
        splitPenalty +
        (canTail ? distToTail * 18 + adjSolid * 22 : adjSolid * 8) -
        adjObs * 12 +
        (onwardExits === 0 ? -50000 : 0) +
        (food ? -distToFood * 0.5 : 0);

      if (!bestMove || score > bestMove.score) bestMove = { dir: cands[i], score, nx, ny, area: maxArea, canTail };
    }

    if (!bestMove) return { dir: direction, intent: 'Trapped', debug: { head: snake[0] } };
    const tailPath = bfsPath(cols, rows, hx, hy, [snake[snake.length - 1]], lethalNow, null);
    const vis = (opts && opts.overlay) ? floodFill(cols, rows, bestMove.nx, bestMove.ny, lethalNow, cols * rows, -1, true, false).cells : null;
    return {
      dir: bestMove.dir,
      intent: bestMove.canTail ? 'Tail-chase coil' : 'Max-area survival',
      debug: {
        head: snake[0],
        path: tailPath || [{ x: bestMove.nx, y: bestMove.ny }],
        reachable: vis,
        safeCount: bestMove.area
      }
    };
  }

  function choose1P(state, opts) {
    const t0 = nowMs();
    let res = null;
    // Easy (no obstacles): Hamiltonian Cycle + Safe Shortcuts; Obstacle modes: Time-Aware Tail-Safe Solver
    if (state.difficulty === 0 && (!state.obstacles || !state.obstacles.length)) {
      res = choose1PHamiltonian(state, opts);
    }
    if (!res) res = choose1PObstacles(state, opts);
    res.latencyMs = nowMs() - t0;
    return res;
  }

  // =========================================================================
  // MULTIPLAYER (N-SNAKE, 2..12 PLAYERS) SOLVERS: easy | medium | hard | optimal
  // =========================================================================
  // Per-snake cognitive state (reaction buffer, target commitment) stored via WeakMap so it auto-resets each match.
  const aiMemory = new WeakMap();
  function getAIMem(p) {
    let m = aiMemory.get(p);
    if (!m) {
      m = { oppHistory: [], target: null, straightHold: 0 };
      aiMemory.set(p, m);
    }
    return m;
  }

  function snapshotOpponents(players, meIdx) {
    const cells = [];
    for (let pi = 0; pi < players.length; pi++) {
      if (pi === meIdx) continue;
      const p = players[pi];
      if (!p.alive || p.invuln > 400) continue;
      for (let i = 0; i < p.body.length; i++) cells.push({ x: p.body[i].x, y: p.body[i].y });
    }
    return cells;
  }

  // Build perceived lethal grid with realistic visual reaction lag (delayTicks = 0, 1, or 2) on opponent movements.
  // Walls, obstacles and own body are always perceived accurately; opponent cut-offs appear `delayTicks` ticks later!
  function buildDelayedLethal(cols, rows, players, meIdx, delayTicks, mem, obstacles) {
    const snap = snapshotOpponents(players, meIdx);
    mem.oppHistory.push(snap);
    if (mem.oppHistory.length > 4) mem.oppHistory.shift();

    const grid = new Uint8Array(cols * rows);
    stampObstacles(grid, cols, rows, obstacles);
    const me = players[meIdx];
    if (!me || !me.alive) return grid;

    // Own body (excluding vacating tail unless duplicate)
    const myEnd = hasDuplicateTail(me.body) ? me.body.length : me.body.length - 1;
    for (let i = 0; i < myEnd; i++) {
      const c = me.body[i];
      if (c.x >= 0 && c.x < cols && c.y >= 0 && c.y < rows) grid[c.y * cols + c.x] = 1;
    }

    // Perceived opponent positions from `delayTicks` ago (realistic reaction time to sudden cut-offs)
    const idx = Math.max(0, mem.oppHistory.length - 1 - delayTicks);
    const perceivedOpp = mem.oppHistory[idx] || [];
    for (let i = 0; i < perceivedOpp.length; i++) {
      const c = perceivedOpp[i];
      if (c.x >= 0 && c.x < cols && c.y >= 0 && c.y < rows) grid[c.y * cols + c.x] = 1;
    }
    return grid;
  }

  function chooseMultiEasy(state, meIdx) {
    const { cols, rows, players, foods, obstacles } = state;
    const me = players[meIdx];
    const mem = getAIMem(me);
    // 2-tick (~200ms) reaction lag to opponent cut-offs: avoids walls, obstacles & established bodies, but humans can cut it off!
    const perceived = buildDelayedLethal(cols, rows, players, meIdx, 2, mem, obstacles);
    const hx = me.body[0].x, hy = me.body[0].y;
    const cands = relDirs(me.dir); // [Left, Straight, Right]

    // Lock loosely onto one food until eaten (75% closest, 25% random food)
    if (!mem.target || !foods.some(f => f.x === mem.target.x && f.y === mem.target.y)) {
      if (foods.length) {
        if (foods.length > 1 && Math.random() < 0.25) {
          mem.target = foods[Math.floor(Math.random() * foods.length)];
        } else {
          let bestF = foods[0], bestD = manhattan(hx, hy, bestF.x, bestF.y);
          for (let f = 1; f < foods.length; f++) {
            const d = manhattan(hx, hy, foods[f].x, foods[f].y);
            if (d < bestD) { bestD = d; bestF = foods[f]; }
          }
          mem.target = bestF;
        }
      } else mem.target = null;
    }

    const safe = [];
    for (let i = 0; i < 3; i++) {
      const nx = hx + cands[i][0], ny = hy + cands[i][1];
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows || perceived[ny * cols + nx]) continue;
      const dist = mem.target ? manhattan(nx, ny, mem.target.x, mem.target.y) : 0;
      safe.push({ rel: i, dir: cands[i], dist, nx, ny });
    }
    if (!safe.length) return { dir: me.dir, intent: 'Trapped', debug: { head: me.body[0] } };

    // Straight-line inertia / occasional overshoot: Easy moves in loose, human-like segments
    const straightOpt = safe.find(s => s.rel === 1);
    if (mem.straightHold > 0 && straightOpt) {
      mem.straightHold--;
      return { dir: straightOpt.dir, intent: 'Drifting', debug: { head: me.body[0], path: [{ x: straightOpt.nx, y: straightOpt.ny }], safeCount: safe.length } };
    }

    safe.sort((a, b) => a.dist - b.dist);
    let pick = safe[0];
    if (pick.rel !== 1 && straightOpt && Math.random() < 0.24) {
      pick = straightOpt;
    } else if (safe.length > 1 && Math.random() < 0.14) {
      pick = safe[1];
    }

    if (pick.rel !== 1) mem.straightHold = Math.random() < 0.45 ? 1 : 0;

    return {
      dir: pick.dir,
      intent: 'Casual roam',
      debug: { head: me.body[0], path: mem.target ? [{ x: pick.nx, y: pick.ny }, mem.target] : [{ x: pick.nx, y: pick.ny }], safeCount: safe.length }
    };
  }

  function chooseMultiMedium(state, meIdx) {
    const { cols, rows, players, foods, obstacles } = state;
    const me = players[meIdx];
    const mem = getAIMem(me);
    // 1-tick (~100ms) reaction lag on sudden opponent cut-offs; targets nearest food by Manhattan (no global BFS or Voronoi).
    const perceived = buildDelayedLethal(cols, rows, players, meIdx, 1, mem, obstacles);
    const hx = me.body[0].x, hy = me.body[0].y;
    const minSpace = Math.min(me.body.length, 14);
    const cands = relDirs(me.dir);

    let nearest = null, bestD = 9999;
    for (let f = 0; f < foods.length; f++) {
      const d = manhattan(hx, hy, foods[f].x, foods[f].y);
      if (d < bestD) { bestD = d; nearest = foods[f]; }
    }

    const opts = [];
    for (let i = 0; i < 3; i++) {
      const nx = hx + cands[i][0], ny = hy + cands[i][1];
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows || perceived[ny * cols + nx]) continue;
      const ff = floodFill(cols, rows, nx, ny, perceived, minSpace + 4, -1, false, false);
      const dist = nearest ? manhattan(nx, ny, nearest.x, nearest.y) : 0;
      const safe = ff.count >= minSpace;
      opts.push({ rel: i, dir: cands[i], nx, ny, dist, count: ff.count, safe });
    }
    if (!opts.length) return { dir: me.dir, intent: 'Trapped', debug: { head: me.body[0] } };

    opts.sort((a, b) => {
      if (a.safe !== b.safe) return a.safe ? -1 : 1;
      if (!a.safe) return b.count - a.count;
      return a.dist - b.dist;
    });

    let pick = opts[0];
    // 22% chance to delay a turn by 1 tick when going straight is safe (human-like cadence, avoids robotic staircasing)
    const straightOpt = opts.find(o => o.rel === 1 && o.safe);
    if (pick.rel !== 1 && straightOpt && Math.random() < 0.22) pick = straightOpt;

    return {
      dir: pick.dir,
      intent: pick.safe ? 'Nearest food' : 'Space fallback',
      debug: { head: me.body[0], path: nearest ? [{ x: pick.nx, y: pick.ny }, nearest] : [{ x: pick.nx, y: pick.ny }], safeCount: pick.count }
    };
  }

  function collectOppNextHeads(cols, rows, players, meIdx) {
    const set = new Set();
    const me = players[meIdx];
    if (me.invuln > 400) return set;
    for (let i = 0; i < players.length; i++) {
      if (i === meIdx) continue;
      const q = players[i];
      if (!q.alive || q.invuln > 400) continue;
      const oc = relDirs(q.dir);
      for (let k = 0; k < 3; k++) {
        const ox = q.body[0].x + oc[k][0], oy = q.body[0].y + oc[k][1];
        if (ox >= 0 && ox < cols && oy >= 0 && oy < rows) set.add(oy * cols + ox);
      }
    }
    return set;
  }

  function buildOppBlockedGrid(cols, rows, players, meIdx, obstacles) {
    const grid = new Uint8Array(cols * rows);
    stampObstacles(grid, cols, rows, obstacles);
    for (let pi = 0; pi < players.length; pi++) {
      const p = players[pi];
      if (!p.alive || p.invuln > 400) continue;
      const end = hasDuplicateTail(p.body) ? p.body.length : p.body.length - 1;
      for (let i = 0; i < end; i++) {
        const c = p.body[i];
        if (c.x >= 0 && c.x < cols && c.y >= 0 && c.y < rows) grid[c.y * cols + c.x] = 1;
      }
    }
    return grid;
  }

  function chooseMultiHard(state, meIdx) {
    const { cols, rows, players, foods, obstacles } = state;
    const me = players[meIdx];
    // Hard: 0ms reflex, exact BFS + flood-fill safety + 1-step head-on avoidance + Manhattan contest preference.
    // Explicitly lacks Optimal's Voronoi territory BFS, 2-food chaining, 2-ply Minimax cut-offs, and invuln rush.
    const lethalMe = buildMultiLethal(cols, rows, players, meIdx, true, obstacles);
    const hx = me.body[0].x, hy = me.body[0].y;
    const oppNext = collectOppNextHeads(cols, rows, players, meIdx);

    // Pick best target food using simple Manhattan contest check (prefers foods closer to me than opponents)
    let targetFood = null, bestTargetScore = -1e9;
    for (let f = 0; f < foods.length; f++) {
      const dMe = manhattan(hx, hy, foods[f].x, foods[f].y);
      let dOpp = 999;
      for (let pi = 0; pi < players.length; pi++) {
        if (pi === meIdx || !players[pi].alive) continue;
        const d = manhattan(players[pi].body[0].x, players[pi].body[0].y, foods[f].x, foods[f].y);
        if (d < dOpp) dOpp = d;
      }
      const sc = (dMe < dOpp ? 200 : 0) - dMe * 5;
      if (sc > bestTargetScore) { bestTargetScore = sc; targetFood = foods[f]; }
    }

    const targets = targetFood ? [targetFood] : foods;
    const path = bfsPath(cols, rows, hx, hy, targets, lethalMe, null) || bfsPath(cols, rows, hx, hy, foods, lethalMe, null);
    const minSpace = Math.min(me.body.length + 4, 34);

    if (path && path.length) {
      const first = path[0];
      const fi = first.y * cols + first.x;
      if (!oppNext.has(fi)) {
        const ff = floodFill(cols, rows, first.x, first.y, lethalMe, minSpace + 8, -1, false, false);
        if (ff.count >= minSpace) {
          return {
            dir: [first.x - hx, first.y - hy],
            intent: 'Tactical BFS',
            debug: { head: me.body[0], path, safeCount: ff.count }
          };
        }
      }
    }

    const cands = relDirs(me.dir);
    let best = null;
    for (let i = 0; i < 3; i++) {
      const nx = hx + cands[i][0], ny = hy + cands[i][1];
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows || lethalMe[ny * cols + nx]) continue;
      const ff = floodFill(cols, rows, nx, ny, lethalMe, Math.max(me.body.length + 18, 80), -1, false, false);
      const dFood = targetFood ? manhattan(nx, ny, targetFood.x, targetFood.y) : 0;
      const score = ff.count * 25 - (oppNext.has(ny * cols + nx) ? 600 : 0) - dFood * 2;
      if (!best || score > best.score) best = { dir: cands[i], score, count: ff.count, nx, ny };
    }
    if (!best) return { dir: me.dir, intent: 'Trapped', debug: { head: me.body[0] } };
    return {
      dir: best.dir,
      intent: 'Safe detour',
      debug: { head: me.body[0], path: [{ x: best.nx, y: best.ny }], safeCount: best.count }
    };
  }

  // Optimal Multiplayer helpers: exact N-snake step simulation for me + closest threat opponent
  function simulateMultiPair(cols, rows, players, meIdx, threatIdx, myDir, threatDir, foods, obsGrid, stepMs) {
    const dt = stepMs || 100;
    const me = players[meIdx];
    const opp = threatIdx >= 0 ? players[threatIdx] : null;
    const mh = { x: me.body[0].x + myDir[0], y: me.body[0].y + myDir[1] };
    const oh = (opp && opp.alive) ? { x: opp.body[0].x + threatDir[0], y: opp.body[0].y + threatDir[1] } : null;

    const mAte = foods.some(f => f.x === mh.x && f.y === mh.y);
    const oAte = oh && foods.some(f => f.x === oh.x && f.y === oh.y);

    const mBodyCheck = mAte ? me.body : me.body.slice(0, -1);
    const oBodyCheck = !(opp && opp.alive) ? [] : (oAte ? opp.body : opp.body.slice(0, -1));

    let mDead = mh.x < 0 || mh.x >= cols || mh.y < 0 || mh.y >= rows;
    let oDead = !(opp && opp.alive) || oh.x < 0 || oh.x >= cols || oh.y < 0 || oh.y >= rows;
    let headOn = false;

    if (!mDead && me.invuln <= dt) {
      if (obsGrid && obsGrid[mh.y * cols + mh.x] !== 0) mDead = true;
      else if (mBodyCheck.some(c => c.x === mh.x && c.y === mh.y)) mDead = true;
      else if (opp && opp.alive && opp.invuln <= dt && oBodyCheck.some(c => c.x === mh.x && c.y === mh.y)) mDead = true;
      else {
        for (let i = 0; i < players.length; i++) {
          if (i === meIdx || i === threatIdx) continue;
          const p = players[i];
          if (p.alive && p.invuln <= dt && p.body.some(c => c.x === mh.x && c.y === mh.y)) { mDead = true; break; }
        }
      }
    }
    if (opp && opp.alive && !oDead && opp.invuln <= dt) {
      if (obsGrid && obsGrid[oh.y * cols + oh.x] !== 0) oDead = true;
      else if (oBodyCheck.some(c => c.x === oh.x && c.y === oh.y)) oDead = true;
      else if (me.invuln <= dt && mBodyCheck.some(c => c.x === oh.x && c.y === oh.y)) oDead = true;
      else {
        for (let i = 0; i < players.length; i++) {
          if (i === meIdx || i === threatIdx) continue;
          const p = players[i];
          if (p.alive && p.invuln <= dt && p.body.some(c => c.x === oh.x && c.y === oh.y)) { oDead = true; break; }
        }
      }
    }
    if (opp && opp.alive && !mDead && !oDead && me.invuln <= dt && opp.invuln <= dt && mh.x === oh.x && mh.y === oh.y) {
      mDead = true; oDead = true; headOn = true;
    }

    const nextPlayers = players.slice();
    nextPlayers[meIdx] = {
      id: me.id,
      body: mDead ? me.body : [mh].concat(mAte ? me.body.concat([me.body[me.body.length - 1]]) : me.body.slice(0, -1)),
      dir: myDir,
      alive: !mDead,
      invuln: Math.max(0, me.invuln - dt),
      nextLength: me.nextLength
    };
    if (opp && opp.alive) {
      nextPlayers[threatIdx] = {
        id: opp.id,
        body: oDead ? opp.body : [oh].concat(oAte ? opp.body.concat([opp.body[opp.body.length - 1]]) : opp.body.slice(0, -1)),
        dir: threatDir,
        alive: !oDead,
        invuln: Math.max(0, opp.invuln - dt),
        nextLength: opp.nextLength
      };
    }
    return { nextPlayers, mDead, oDead, headOn, mAte, oAte };
  }

  function evalMultiOptimal(cols, rows, players, meIdx, threatIdx, foods, timeLeft, obstacles) {
    const me = players[meIdx];
    const lethalMe = buildMultiLethal(cols, rows, players, meIdx, false, obstacles);
    const blockedOpp = buildOppBlockedGrid(cols, rows, players, meIdx, obstacles);
    const myHead = me.body[0];
    const vor = computeMultiVoronoi(cols, rows, players, meIdx, myHead, lethalMe, blockedOpp, false);

    // Exact chamber & tail safety (allowStartBlocked=true because myHead is in lethalMe)
    const myTail = me.body[me.body.length - 1];
    const myFF = me.invuln > 400
      ? { count: cols * rows, reachedTarget: true }
      : floodFill(cols, rows, myHead.x, myHead.y, lethalMe, Math.max(me.body.length * 2 + 24, 150), myTail.y * cols + myTail.x, false, true);

    let score = 0;
    if (me.invuln <= 400) {
      if (myFF.count < me.body.length && !myFF.reachedTarget) {
        score -= 9000 + (me.body.length - myFF.count) * 200;
      } else if (myFF.count < me.body.length * 1.2 && !myFF.reachedTarget) {
        score -= 650;
      }
      if (myFF.reachedTarget) score += 45;
    }

    // Check if our move traps the closest threat opponent in a lethal chamber!
    let oppDist = 99;
    if (threatIdx >= 0 && players[threatIdx].alive) {
      const opp = players[threatIdx];
      oppDist = manhattan(myHead.x, myHead.y, opp.body[0].x, opp.body[0].y);
      if (opp.invuln <= 400 && oppDist <= 14) {
        const lethalOpp = buildMultiLethal(cols, rows, players, threatIdx, false, obstacles);
        const oppTail = opp.body[opp.body.length - 1];
        const oppFF = floodFill(cols, rows, opp.body[0].x, opp.body[0].y, lethalOpp, Math.max(opp.body.length * 2 + 16, 120), oppTail.y * cols + oppTail.x, false, true);
        if (oppFF.count < opp.body.length && !oppFF.reachedTarget) {
          score += 5800 + (opp.body.length - oppFF.count) * 120;
        } else if (oppFF.count < 14) {
          score += 650;
        }
      }
    }

    // Gentle Voronoi territory weight so Optimal never hesitates on food sprints, stronger in close cut-offs
    const terrW = oppDist <= 5 ? 0.34 : 0.14;
    score += (vor.myTerr - vor.oppTerr) * terrW;

    // Exact multi-food race + 2-food optimal chaining!
    let bestFoodVal = -999;
    let secondarySum = 0;
    for (let f = 0; f < foods.length; f++) {
      const fi = foods[f].y * cols + foods[f].x;
      const dMe = vor.distMe[fi];
      const dOpp = vor.distOpp[fi];
      if (dMe >= 1e8) continue;

      let bestChain = 0;
      for (let g = 0; g < foods.length; g++) {
        if (g === f) continue;
        const dd = manhattan(foods[f].x, foods[f].y, foods[g].x, foods[g].y);
        const gi = foods[g].y * cols + foods[g].x;
        const oppG = vor.distOpp[gi];
        if (dMe + dd < oppG) {
          bestChain = Math.max(bestChain, Math.max(0, 220 - dd * 11));
        } else if (dd < 12) {
          bestChain = Math.max(bestChain, Math.max(0, 60 - dd * 4));
        }
      }

      let val;
      if (dMe < dOpp) val = 2000 + bestChain - dMe * 22;
      else if (dMe === dOpp) val = 900 + bestChain * 0.4 - dMe * 16;
      else val = 350 - dMe * 8;

      if (val > bestFoodVal) bestFoodVal = val;
      secondarySum += Math.max(0, val - 1000) * 0.08;
    }
    if (bestFoodVal === -999) bestFoodVal = 0;
    score += bestFoodVal + secondarySum;

    // Late-game urgency: when trailing in the last 20s, maximize food intake speed
    if (typeof timeLeft === 'number' && timeLeft < 20000) {
      let maxOppLen = 0;
      for (let i = 0; i < players.length; i++) {
        if (i === meIdx) continue;
        const l = players[i].alive ? players[i].body.length : players[i].nextLength;
        if (l > maxOppLen) maxOppLen = l;
      }
      if (me.body.length <= maxOppLen) score += bestFoodVal * 0.35;
    }

    return { score, myArea: myFF.count };
  }

  function predictThreatMove(cols, rows, players, threatIdx, foods, obstacles) {
    if (threatIdx < 0 || !players[threatIdx].alive) return [1, 0];
    const opp = players[threatIdx];
    const lethal = buildMultiLethal(cols, rows, players, threatIdx, false, obstacles);
    const oDirs = relDirs(opp.dir);
    let best = null;
    for (let k = 0; k < 3; k++) {
      const ox = opp.body[0].x + oDirs[k][0], oy = opp.body[0].y + oDirs[k][1];
      if (ox < 0 || ox >= cols || oy < 0 || oy >= rows || lethal[oy * cols + ox]) continue;
      let dmin = 999;
      for (let f = 0; f < foods.length; f++) {
        const d = manhattan(ox, oy, foods[f].x, foods[f].y);
        if (d < dmin) dmin = d;
      }
      if (!best || dmin < best.dmin) best = { dir: oDirs[k], dmin };
    }
    return best ? best.dir : opp.dir;
  }

  function chooseMultiOptimal(state, meIdx) {
    const { cols, rows, players, foods, timeLeft, obstacles, stepMs } = state;
    const me = players[meIdx];
    const hx = me.body[0].x, hy = me.body[0].y;
    const obsGrid = new Uint8Array(cols * rows);
    stampObstacles(obsGrid, cols, rows, obstacles);
    const lethalMe = buildMultiLethal(cols, rows, players, meIdx, false, obstacles);

    // Find nearest alive opponent (most dangerous tactical threat)
    let threatIdx = -1, threatDist = 999;
    for (let i = 0; i < players.length; i++) {
      if (i === meIdx || !players[i].alive) continue;
      const d = manhattan(hx, hy, players[i].body[0].x, players[i].body[0].y);
      if (d < threatDist) { threatDist = d; threatIdx = i; }
    }

    // 1) Invulnerability sprint (>650ms left): pass straight through snakes and obstacles (only walls kill; never 180° reverse)
    if (me.invuln > 650) {
      const sprintGrid = new Uint8Array(cols * rows);
      const revX = hx - me.dir[0], revY = hy - me.dir[1];
      if (revX >= 0 && revX < cols && revY >= 0 && revY < rows) sprintGrid[revY * cols + revX] = 1;
      let bestPath = null, bestVal = -1e9;
      for (let f = 0; f < foods.length; f++) {
        const p = bfsPath(cols, rows, hx, hy, [foods[f]], sprintGrid, null);
        if (!p || !p.length) continue;
        const dx = p[0].x - hx, dy = p[0].y - hy;
        if (dx === -me.dir[0] && dy === -me.dir[1]) continue;
        let minOppD = 99;
        for (let i = 0; i < players.length; i++) {
          if (i === meIdx || !players[i].alive) continue;
          const d = manhattan(players[i].body[0].x, players[i].body[0].y, foods[f].x, foods[f].y);
          if (d < minOppD) minOppD = d;
        }
        const val = 180 / (p.length + 1) + (minOppD < p.length + 5 ? 55 : 0);
        if (val > bestVal) { bestVal = val; bestPath = p; }
      }
      if (bestPath && bestPath.length) {
        return {
          dir: [bestPath[0].x - hx, bestPath[0].y - hy],
          intent: 'Invuln rush',
          debug: { head: me.body[0], path: bestPath }
        };
      }
    }

    const myDirs = relDirs(me.dir);
    const oppNextAll = collectOppNextHeads(cols, rows, players, meIdx);
    const threat = threatIdx >= 0 ? players[threatIdx] : null;
    const clashRange = threat && threat.alive && threatDist <= 5 && me.invuln <= 500 && threat.invuln <= 500;
    const threatLikely = predictThreatMove(cols, rows, players, threatIdx, foods, obstacles);

    let bestMove = null;
    let intent = 'Voronoi routing';

    if (clashRange) {
      // Exact 2-ply simultaneous Minimax in imminent clash range (dist <= 5)
      const lethalThreat = buildMultiLethal(cols, rows, players, threatIdx, false, obstacles);
      const oDirs = relDirs(threat.dir);
      const oppLegal = oDirs.filter(od => {
        const ox = threat.body[0].x + od[0], oy = threat.body[0].y + od[1];
        return ox >= 0 && ox < cols && oy >= 0 && oy < rows && !lethalThreat[oy * cols + ox];
      });
      const oppPool = oppLegal.length ? oppLegal : [threat.dir];

      for (let i = 0; i < 3; i++) {
        const md = myDirs[i];
        const nx = hx + md[0], ny = hy + md[1];
        if (nx < 0 || nx >= cols || ny < 0 || ny >= rows || lethalMe[ny * cols + nx]) continue;

        let worstVal = Infinity;
        let killLine = false;

        for (let j = 0; j < oppPool.length; j++) {
          const od = oppPool[j];
          const sim1 = simulateMultiPair(cols, rows, players, meIdx, threatIdx, md, od, foods, obsGrid, stepMs);
          let val;

          if (sim1.headOn) {
            val = me.body.length >= threat.body.length ? -2800 : -900;
          } else if (sim1.mDead) {
            val = -18000;
          } else if (sim1.oDead) {
            val = 12000;
            killLine = true;
          } else {
            const rem1 = (sim1.mAte || sim1.oAte)
              ? foods.filter(f => !(sim1.mAte && f.x === sim1.nextPlayers[meIdx].body[0].x && f.y === sim1.nextPlayers[meIdx].body[0].y) &&
                                  !(sim1.oAte && f.x === sim1.nextPlayers[threatIdx].body[0].x && f.y === sim1.nextPlayers[threatIdx].body[0].y))
              : foods;

            // Ply-2 best reply
            const lethal2Me = buildMultiLethal(cols, rows, sim1.nextPlayers, meIdx, false, obstacles);
            const opp2Dir = predictThreatMove(cols, rows, sim1.nextPlayers, threatIdx, rem1, obstacles);
            const my2Dirs = relDirs(md);
            let bestPly2 = -Infinity, exits = 0;
            for (let k = 0; k < 3; k++) {
              const md2 = my2Dirs[k];
              const ex = sim1.nextPlayers[meIdx].body[0].x + md2[0];
              const ey = sim1.nextPlayers[meIdx].body[0].y + md2[1];
              if (ex < 0 || ex >= cols || ey < 0 || ey >= rows || lethal2Me[ey * cols + ex]) continue;
              exits++;
              const sim2 = simulateMultiPair(cols, rows, sim1.nextPlayers, meIdx, threatIdx, md2, opp2Dir, rem1, obsGrid, stepMs);
              let v2;
              if (sim2.headOn) v2 = me.body.length >= threat.body.length ? -2400 : -750;
              else if (sim2.mDead) v2 = -15000;
              else if (sim2.oDead) v2 = 9500;
              else {
                const rem2 = (sim2.mAte || sim2.oAte)
                  ? rem1.filter(f => !(sim2.mAte && f.x === sim2.nextPlayers[meIdx].body[0].x && f.y === sim2.nextPlayers[meIdx].body[0].y) &&
                                     !(sim2.oAte && f.x === sim2.nextPlayers[threatIdx].body[0].x && f.y === sim2.nextPlayers[threatIdx].body[0].y))
                  : rem1;
                const ev2 = evalMultiOptimal(cols, rows, sim2.nextPlayers, meIdx, threatIdx, rem2, timeLeft, obstacles);
                v2 = ev2.score + (sim2.mAte ? 2400 : 0) - (sim2.oAte ? 600 : 0);
              }
              if (v2 > bestPly2) bestPly2 = v2;
            }
            if (exits === 0) val = -15000;
            else val = bestPly2 + (sim1.mAte ? 2600 : 0) - (sim1.oAte ? 650 : 0) - (exits === 1 ? 80 : 0);
          }
          if (val < worstVal) worstVal = val;
        }

        if (!bestMove || worstVal > bestMove.score) bestMove = { dir: md, score: worstVal, nx, ny, killLine };
      }
      intent = (bestMove && bestMove.killLine) ? 'Cut-off kill' : '2-ply Minimax';
    } else {
      // Strategic mode: 2-food chain routing + multi-snake Voronoi + strict dead-end & head-on protection
      for (let i = 0; i < 3; i++) {
        const md = myDirs[i];
        const nx = hx + md[0], ny = hy + md[1];
        if (nx < 0 || nx >= cols || ny < 0 || ny >= rows || lethalMe[ny * cols + nx]) continue;

        const sim = simulateMultiPair(cols, rows, players, meIdx, threatIdx, md, threatLikely, foods, obsGrid, stepMs);
        if (sim.mDead) continue;
        const rem = (sim.mAte || sim.oAte)
          ? foods.filter(f => !(sim.mAte && f.x === nx && f.y === ny) &&
                              !(sim.oAte && threatIdx >= 0 && f.x === sim.nextPlayers[threatIdx].body[0].x && f.y === sim.nextPlayers[threatIdx].body[0].y))
          : foods;

        const nextLethal = buildMultiLethal(cols, rows, sim.nextPlayers, meIdx, false, obstacles);
        const nextDirs = relDirs(md);
        let exits = 0;
        for (let k = 0; k < 3; k++) {
          const ex = nx + nextDirs[k][0], ey = ny + nextDirs[k][1];
          if (ex >= 0 && ex < cols && ey >= 0 && ey < rows && !nextLethal[ey * cols + ex]) exits++;
        }
        const ev = evalMultiOptimal(cols, rows, sim.nextPlayers, meIdx, threatIdx, rem, timeLeft, obstacles);
        const headOnPen = oppNextAll.has(ny * cols + nx) ? -900 : 0;
        const exitPen = exits === 0 ? -15000 : (exits === 1 ? -60 : 0);
        const score = ev.score + (sim.mAte ? 2600 : 0) + exitPen + headOnPen;
        if (!bestMove || score > bestMove.score) bestMove = { dir: md, score, nx, ny, area: ev.myArea };
      }
    }

    if (!bestMove) return { dir: me.dir, intent: 'Trapped', debug: { head: me.body[0] } };
    const path = bfsPath(cols, rows, hx, hy, foods, lethalMe, null);
    return {
      dir: bestMove.dir,
      intent,
      debug: {
        head: me.body[0],
        path: path || [{ x: bestMove.nx, y: bestMove.ny }],
        safeCount: bestMove.area || 0
      }
    };
  }

  function chooseMulti(engineId, state, playerIndex, opts) {
    const t0 = nowMs();
    let res;
    if (engineId === 'easy') res = chooseMultiEasy(state, playerIndex);
    else if (engineId === 'medium') res = chooseMultiMedium(state, playerIndex, opts);
    else if (engineId === 'hard') res = chooseMultiHard(state, playerIndex);
    else if (engineId === 'optimal') res = chooseMultiOptimal(state, playerIndex);
    else res = { dir: state.players[playerIndex].dir, intent: 'Human', debug: { head: state.players[playerIndex].body[0] } };
    res.latencyMs = nowMs() - t0;
    return res;
  }

  // =========================================================================
  // Headless Arena / Benchmark Runners (1P and N-Snake Multiplayer)
  // =========================================================================
  const OBSTACLE_SHAPES = [
    [[[0, 0]]],
    [[[0, 0], [1, 0]], [[0, 0], [0, 1]]],
    [
      [[0, 0], [1, 0], [2, 0]], [[0, 0], [0, 1], [0, 2]],
      [[0, 0], [1, 0], [0, 1]], [[0, 0], [1, 0], [1, 1]],
      [[0, 0], [0, 1], [1, 1]], [[1, 0], [0, 1], [1, 1]]
    ]
  ];

  function randomFreeCell(cols, rows, takenSet) {
    for (let k = 0; k < 60; k++) {
      const x = Math.floor(Math.random() * cols), y = Math.floor(Math.random() * rows);
      if (!takenSet.has(x + ',' + y)) return { x, y };
    }
    const free = [];
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        if (!takenSet.has(x + ',' + y)) free.push({ x, y });
      }
    }
    return free.length ? free[Math.floor(Math.random() * free.length)] : null;
  }

  function spawnHeadlessObstacles(cols, rows, snake, food, count) {
    const occ = new Set(snake.map(c => c.x + ',' + c.y));
    if (food) occ.add(food.x + ',' + food.y);
    const hx = snake[0].x, hy = snake[0].y;
    const out = [];
    for (let g = 0; g < count; g++) {
      const opts = OBSTACLE_SHAPES[Math.floor(Math.random() * OBSTACLE_SHAPES.length)];
      const shape = opts[Math.floor(Math.random() * opts.length)];
      for (let attempt = 0; attempt < 20; attempt++) {
        const bx = Math.floor(Math.random() * cols), by = Math.floor(Math.random() * rows);
        const cells = shape.map(o => ({ x: bx + o[0], y: by + o[1] }));
        if (cells.some(c => c.x >= cols || c.y >= rows || occ.has(c.x + ',' + c.y) || manhattan(c.x, c.y, hx, hy) < 7)) continue;
        cells.forEach(c => occ.add(c.x + ',' + c.y));
        out.push({ cells });
        break;
      }
    }
    return out;
  }

  function runSingle1PBench(difficulty, maxSteps, cols, rows) {
    const c = cols || 40, r = rows || 24;
    const obsMap = [0, 22, 36, 36];
    const obsCount = obsMap[difficulty] || 0;
    const hx = Math.floor(c * 0.34), hy = Math.floor(r / 2);
    const snake = [{ x: hx, y: hy }, { x: hx - 1, y: hy }];
    let direction = [1, 0];
    let food = { x: Math.min(c - 3, hx + 9), y: hy };
    const obstacles = spawnHeadlessObstacles(c, r, snake, food, obsCount);

    let totalLatency = 0, steps = 0, deaths = 0, won = false;
    const limit = maxSteps || 3000;
    for (let s = 0; s < limit; s++) {
      const res = choose1P({
        cols: c, rows: r, snake, direction, food, obstacles,
        difficulty, timedMode: 3, timeRemaining: Math.max(0, (limit - s) * 80)
      }, null);
      totalLatency += res.latencyMs;
      direction = res.dir;
      const nh = { x: snake[0].x + direction[0], y: snake[0].y + direction[1] };
      const eating = food && nh.x === food.x && nh.y === food.y;
      const bodyCheck = eating ? snake : snake.slice(0, -1);
      const hit = nh.x < 0 || nh.x >= c || nh.y < 0 || nh.y >= r ||
        bodyCheck.some(p => p.x === nh.x && p.y === nh.y) ||
        obstacles.some(o => o.cells.some(p => p.x === nh.x && p.y === nh.y));
      steps++;
      if (hit) { deaths++; break; }
      snake.unshift(nh);
      if (eating) {
        snake.push({ ...snake[snake.length - 1] });
        const taken = new Set(snake.map(p => p.x + ',' + p.y));
        obstacles.forEach(o => o.cells.forEach(p => taken.add(p.x + ',' + p.y)));
        food = randomFreeCell(c, r, taken);
        if (!food) { won = snake.length >= c * r - 1; break; }
      } else {
        snake.pop();
      }
    }
    return { length: snake.length, steps, deaths, won, avgMs: steps ? totalLatency / steps : 0 };
  }

  function runSingleMultiBench(engineIds, ticks, cols, rows, obstacleCount) {
    const N = engineIds.length;
    const c = cols || 48, r = rows || 28;
    const totalTicks = ticks || 900;
    const players = [];
    for (let i = 0; i < N; i++) {
      const angle = (i / N) * Math.PI * 2;
      const sx = Math.max(4, Math.min(c - 5, Math.round(c / 2 + Math.cos(angle) * c * 0.28)));
      const sy = Math.max(3, Math.min(r - 4, Math.round(r / 2 + Math.sin(angle) * r * 0.28)));
      const dir = Math.abs(Math.cos(angle)) >= Math.abs(Math.sin(angle))
        ? (Math.cos(angle) > 0 ? [-1, 0] : [1, 0])
        : (Math.sin(angle) > 0 ? [0, -1] : [0, 1]);
      players.push({
        id: i,
        body: [{ x: sx, y: sy }, { x: sx - dir[0], y: sy - dir[1] }],
        dir, alive: true, invuln: 0, respawnIn: 0, nextLength: 2
      });
    }

    const obstacles = [];
    const obsSet = new Set();
    if (obstacleCount > 0) {
      const takenInit = new Set();
      players.forEach(p => p.body.forEach(pt => takenInit.add(pt.x + ',' + pt.y)));
      for (let g = 0; g < obstacleCount; g++) {
        const opts = OBSTACLE_SHAPES[Math.floor(Math.random() * OBSTACLE_SHAPES.length)];
        const shape = opts[Math.floor(Math.random() * opts.length)];
        for (let attempt = 0; attempt < 24; attempt++) {
          const bx = Math.floor(Math.random() * c), by = Math.floor(Math.random() * r);
          const cells = shape.map(o => ({ x: bx + o[0], y: by + o[1] }));
          if (cells.some(pt => pt.x >= c || pt.y >= r || takenInit.has(pt.x + ',' + pt.y) ||
              players.some(p => manhattan(pt.x, pt.y, p.body[0].x, p.body[0].y) < 7))) continue;
          cells.forEach(pt => { takenInit.add(pt.x + ',' + pt.y); obsSet.add(pt.x + ',' + pt.y); });
          obstacles.push({ cells });
          break;
        }
      }
    }

    const maxFoods = N <= 2 ? 4 : Math.min(14, N + 2);
    let foods = [];
    const spawnF = () => {
      const taken = new Set(obsSet);
      foods.forEach(f => taken.add(f.x + ',' + f.y));
      players.forEach(p => { if (p.alive) p.body.forEach(pt => taken.add(pt.x + ',' + pt.y)); });
      const nf = randomFreeCell(c, r, taken);
      if (nf) foods.push(nf);
    };
    for (let k = 0; k < Math.min(N, maxFoods); k++) spawnF();

    let nextFood = 25;
    const deaths = new Array(N).fill(0);
    const latSum = new Array(N).fill(0), latCnt = new Array(N).fill(0);

    for (let t = 0; t < totalTicks; t++) {
      const timeLeft = (totalTicks - t) * 100;
      nextFood--;
      if (nextFood <= 0) {
        nextFood = 20 + Math.floor(Math.random() * 28);
        if (foods.length < maxFoods && Math.random() < (1 - foods.length / maxFoods)) spawnF();
      }

      const info = players.map((p, i) => {
        if (!p.alive) return null;
        const res = chooseMulti(engineIds[i], { cols: c, rows: r, players, foods, obstacles, timeLeft, stepMs: 100 }, i, null);
        p.dir = res.dir;
        latSum[i] += res.latencyMs;
        latCnt[i]++;
        const head = { x: p.body[0].x + p.dir[0], y: p.body[0].y + p.dir[1] };
        return { p, head, eating: foods.findIndex(f => f.x === head.x && f.y === head.y) };
      });

      const bodyAfter = i => info[i] ? (info[i].eating >= 0 ? players[i].body : players[i].body.slice(0, -1)) : [];
      const dead = new Array(N).fill(false);
      const headOn = new Array(N).fill(false);

      for (let i = 0; i < N; i++) {
        const a = info[i];
        if (!a) continue;
        const h = a.head;
        if (h.x < 0 || h.x >= c || h.y < 0 || h.y >= r) { dead[i] = true; continue; }
        if (a.p.invuln > 0) continue;
        if (obsSet.has(h.x + ',' + h.y)) { dead[i] = true; continue; }
        if (bodyAfter(i).some(pt => pt.x === h.x && pt.y === h.y)) { dead[i] = true; continue; }
        for (let j = 0; j < N; j++) {
          if (j === i || !players[j].alive || players[j].invuln > 0) continue;
          if (bodyAfter(j).some(pt => pt.x === h.x && pt.y === h.y)) { dead[i] = true; break; }
        }
      }
      for (let i = 0; i < N; i++) {
        if (!info[i] || players[i].invuln > 0) continue;
        for (let j = i + 1; j < N; j++) {
          if (!info[j] || players[j].invuln > 0) continue;
          if (info[i].head.x === info[j].head.x && info[i].head.y === info[j].head.y) {
            dead[i] = dead[j] = headOn[i] = headOn[j] = true;
          }
        }
      }

      const eatenIndices = new Set();
      const corpseDrops = [];
      for (let i = 0; i < N; i++) {
        const a = info[i];
        if (!a) continue;
        const p = a.p;
        if (dead[i]) {
          deaths[i]++;
          const oldBody = p.body.slice();
          const rawLoss = headOn[i] ? 0 : Math.min(p.body.length - 2, Math.max(2, Math.floor(p.body.length / 10) * 2));
          p.alive = false; p.respawnIn = 3000;
          p.nextLength = Math.max(2, p.body.length - rawLoss);
          if (N >= 3 && rawLoss >= 2) corpseDrops.push({ body: oldBody, count: Math.floor(rawLoss / 2) });
        } else {
          p.body.unshift(a.head);
          if (a.eating >= 0 && !eatenIndices.has(a.eating)) {
            p.body.push({ ...p.body[p.body.length - 1] });
            eatenIndices.add(a.eating);
          } else {
            p.body.pop();
          }
        }
      }
      if (eatenIndices.size) foods = foods.filter((_, idx) => !eatenIndices.has(idx));
      if (corpseDrops.length) {
        const taken = new Set(obsSet);
        for (const q of players) if (q.alive) for (const pt of q.body) taken.add(pt.x + ',' + pt.y);
        for (const f of foods) taken.add(f.x + ',' + f.y);
        for (const d of corpseDrops) {
          const seen = new Set(), spots = [];
          for (const pt of d.body) {
            if (pt.x < 0 || pt.x >= c || pt.y < 0 || pt.y >= r) continue;
            const k = pt.x + ',' + pt.y;
            if (seen.has(k) || taken.has(k)) continue;
            seen.add(k); spots.push(pt);
          }
          const n = Math.min(d.count, spots.length);
          for (let k = 0; k < n; k++) {
            const idx = n === 1 ? 0 : Math.floor((k * (spots.length - 1)) / (n - 1));
            const pt = spots[idx];
            foods.push({ x: pt.x, y: pt.y });
            taken.add(pt.x + ',' + pt.y);
          }
        }
      }
      if (!foods.length) spawnF();

      for (const p of players) {
        p.invuln = Math.max(0, p.invuln - 100);
        if (!p.alive) {
          p.respawnIn -= 100;
          if (p.respawnIn <= 0) {
            let sx = 4 + Math.floor(Math.random() * (c - 8)), sy = 3 + Math.floor(Math.random() * (r - 6));
            for (let k = 0; k < 35; k++) {
              const cx = 4 + Math.floor(Math.random() * (c - 8)), cy = 3 + Math.floor(Math.random() * (r - 6));
              if (obsSet.has(cx + ',' + cy)) continue;
              let far = true;
              for (const q of players) {
                if (q !== p && q.alive && manhattan(cx, cy, q.body[0].x, q.body[0].y) <= 7) { far = false; break; }
              }
              if (far) { sx = cx; sy = cy; break; }
            }
            p.body = Array.from({ length: p.nextLength }, () => ({ x: sx, y: sy }));
            p.dir = sx < c / 2 ? [1, 0] : [-1, 0];
            p.alive = true; p.invuln = 2000;
          }
        }
      }
    }

    const lengths = players.map(p => p.alive ? p.body.length : p.nextLength);
    const maxLen = Math.max(...lengths);
    const winners = lengths.map((l, i) => l === maxLen ? i : -1).filter(i => i >= 0);
    return {
      lengths,
      winner: winners.length === 1 ? winners[0] : -1, // -1 = draw
      deaths,
      avgMs: latCnt.map((cnt, i) => cnt ? latSum[i] / cnt : 0)
    };
  }

  // =========================================================================
  // Canvas Overlay Renderer (1P & N-Snake Multiplayer)
  // =========================================================================
  function hexToRgba(hex, alpha) {
    const h = hex.replace('#', '');
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
  }

  function draw1POverlay(ctx, g, cols, rows, debug, options) {
    if (!debug || !options || !options.enabled) return;
    const cell = g.cell;

    if (options.cycle && debug.cycle && debug.cycle.length > 1) {
      ctx.save();
      ctx.strokeStyle = 'rgba(242, 240, 233, 0.08)';
      ctx.lineWidth = Math.max(1, cell * 0.07);
      ctx.beginPath();
      const first = debug.cycle[0];
      ctx.moveTo(g.x + (first.x + 0.5) * cell, g.y + (first.y + 0.5) * cell);
      for (let i = 1; i < debug.cycle.length; i++) {
        ctx.lineTo(g.x + (debug.cycle[i].x + 0.5) * cell, g.y + (debug.cycle[i].y + 0.5) * cell);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }

    if (options.space && debug.reachable) {
      const r = debug.reachable;
      ctx.fillStyle = 'rgba(242, 240, 233, 0.045)';
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          if (r[y * cols + x]) ctx.fillRect(g.x + x * cell + 0.5, g.y + y * cell + 0.5, cell - 1, cell - 1);
        }
      }
    }

    if (options.path && debug.path && debug.path.length && debug.head) {
      ctx.save();
      ctx.strokeStyle = 'rgba(242, 211, 79, 0.72)';
      ctx.lineWidth = Math.max(1.2, cell * 0.11);
      ctx.setLineDash([Math.max(3, cell * 0.25), Math.max(3, cell * 0.22)]);
      ctx.beginPath();
      ctx.moveTo(g.x + (debug.head.x + 0.5) * cell, g.y + (debug.head.y + 0.5) * cell);
      for (let i = 0; i < debug.path.length; i++) {
        ctx.lineTo(g.x + (debug.path[i].x + 0.5) * cell, g.y + (debug.path[i].y + 0.5) * cell);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawMultiOverlay(ctx, g, cols, rows, voronoi, playerDebugs, colors, options) {
    if (!options || !options.enabled) return;
    const cell = g.cell;

    if (options.space && voronoi && voronoi.map) {
      const map = voronoi.map;
      const fills = colors.map(c => hexToRgba(c, 0.075));
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const v = map[y * cols + x];
          if (v === -1) continue;
          ctx.fillStyle = v === -2 ? 'rgba(242, 211, 79, 0.05)' : (fills[v] || 'rgba(255,255,255,0.05)');
          ctx.fillRect(g.x + x * cell + 0.5, g.y + y * cell + 0.5, cell - 1, cell - 1);
        }
      }
    }

    if (options.path && playerDebugs) {
      ctx.save();
      ctx.lineWidth = Math.max(1.2, cell * 0.10);
      ctx.setLineDash([Math.max(3, cell * 0.24), Math.max(3, cell * 0.22)]);
      for (let i = 0; i < playerDebugs.length; i++) {
        const d = playerDebugs[i];
        if (!d || !d.path || !d.path.length || !d.head) continue;
        ctx.strokeStyle = hexToRgba(colors[i % colors.length], 0.65);
        ctx.beginPath();
        ctx.moveTo(g.x + (d.head.x + 0.5) * cell, g.y + (d.head.y + 0.5) * cell);
        for (let k = 0; k < d.path.length; k++) {
          ctx.lineTo(g.x + (d.path[k].x + 0.5) * cell, g.y + (d.path[k].y + 0.5) * cell);
        }
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  const API = {
    MULTI_ENGINES,
    choose1P,
    chooseMulti,
    computeBoardVoronoi,
    draw1POverlay,
    drawMultiOverlay,
    getHamiltonianCycle,
    runSingle1PBench,
    runSingleMultiBench
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.SnakeAI = API;
})(typeof window !== 'undefined' ? window : globalThis);
