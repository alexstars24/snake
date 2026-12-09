(function (root) {
  'use strict';

  const MULTI_ENGINES = [
    { id: 'human',   name: 'Human',   desc: 'Manual keyboard or controller input' },
    { id: 'easy',    name: 'Novice',  desc: 'Casual beginner (~200–300ms fluctuating lag, wide focus swings, smooth L-path BFS with variable turn overshoot & 4–9 cell check)' },
    { id: 'medium',  name: 'Skilled', desc: 'Solid human player (~100–200ms lag with moderate focus swings, eyeballs opponent food races, smooth L-path BFS & 12–20 cell safety)' },
    { id: 'hard',    name: 'Master',  desc: 'Sharp competitive player (0ms reflex with subtle tempo swings, exact Voronoi + 2-food clusters, cut-off blocking, tail-safe flood-fill & contested sprints)' },
    { id: 'optimal', name: 'Optimal', desc: 'Pure optimal Apex engine (zero delay, zero variance: exact release grids, expiring-border snatching, border-pin/chokepoint traps, horizon-exact 3-food Bellman tours, starvation denial, 5-ply Alpha-Beta & winning sacrifice trades)' }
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

  // Zero-allocation scratch buffers for BFS, flood-fill, release grids, and N-source Voronoi
  const scratch = {
    size: 0,
    stamp: 1,
    targetStamp: 1,
    seen: null,
    targetSeen: null,
    queue: null,
    dist: null,
    parent: null,
    distMe: null,
    distOpp: null,
    owner: null,
    qA: null,
    qB: null,
    qOwner: null,
    staticRel: null,
    relMe: null,
    relOpp: null,
    obsGrid: null,
    lethalMe: null,
    blockedOpp: null,
    oppDangerAll: null,
    oppConverge: null,
    nextLethal: null,
    nextBlockedOpp: null,
    lethalThreat: null,
    ensure(n) {
      if (this.size >= n) return;
      this.size = n;
      this.seen = new Int32Array(n);
      this.targetSeen = new Int32Array(n);
      this.queue = new Int32Array(n);
      this.dist = new Int32Array(n);
      this.parent = new Int32Array(n);
      this.distMe = new Int32Array(n);
      this.distOpp = new Int32Array(n);
      this.owner = new Int8Array(n);
      this.qA = new Int32Array(n);
      this.qB = new Int32Array(n);
      this.qOwner = new Int8Array(n);
      this.staticRel = new Int16Array(n);
      this.relMe = new Int16Array(n);
      this.relOpp = new Int16Array(n);
      this.obsGrid = new Uint8Array(n);
      this.lethalMe = new Uint8Array(n);
      this.blockedOpp = new Uint8Array(n);
      this.oppDangerAll = new Uint8Array(n);
      this.oppConverge = new Uint8Array(n);
      this.nextLethal = new Uint8Array(n);
      this.nextBlockedOpp = new Uint8Array(n);
      this.lethalThreat = new Uint8Array(n);
      this.stamp = 1;
      this.targetStamp = 1;
    },
    nextStamp() {
      this.stamp++;
      if (this.stamp > 0x70000000) {
        this.seen.fill(0);
        this.stamp = 1;
      }
      return this.stamp;
    },
    nextTargetStamp() {
      this.targetStamp++;
      if (this.targetStamp > 0x70000000) {
        this.targetSeen.fill(0);
        this.targetStamp = 1;
      }
      return this.targetStamp;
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

  function outOfBounds(x, y, cols, rows, bounds) {
    if (bounds) return x < bounds.minX || x > bounds.maxX || y < bounds.minY || y > bounds.maxY;
    return x < 0 || x >= cols || y < 0 || y >= rows;
  }

  function stampBounds(grid, cols, rows, bounds, val) {
    if (!bounds) return;
    const v = val || 1;
    const { minX, maxX, minY, maxY } = bounds;
    if (minX <= 0 && minY <= 0 && maxX >= cols - 1 && maxY >= rows - 1) return;
    for (let y = 0; y < rows; y++) {
      const rowOff = y * cols;
      if (y < minY || y > maxY) {
        for (let x = 0; x < cols; x++) grid[rowOff + x] = v;
      } else {
        for (let x = 0; x < minX; x++) grid[rowOff + x] = v;
        for (let x = maxX + 1; x < cols; x++) grid[rowOff + x] = v;
      }
    }
  }

  function buildMultiLethal(cols, rows, players, meIdx, ignoreInvulnSafety, obstacles, bounds, dst, stepping, foods) {
    const n = cols * rows;
    const grid = dst || new Uint8Array(n);
    if (dst) grid.fill(0, 0, n);
    stampBounds(grid, cols, rows, bounds, 1);
    const me = players[meIdx];
    if (!me || !me.alive) {
      stampObstacles(grid, cols, rows, obstacles);
      return grid;
    }
    // Protected snakes pass through both snakes and obstacles (walls & closed shrinking borders still kill);
    // match game-multi.js exact rule (`invuln > 0`) so 1-step legal move filtering never blocks a legal pass-through escape.
    if (!ignoreInvulnSafety && me.invuln > 0) return grid;
    stampObstacles(grid, cols, rows, obstacles);

    for (let pi = 0; pi < players.length; pi++) {
      const p = players[pi];
      if (!p.alive) continue;
      if (pi !== meIdx && !ignoreInvulnSafety && p.invuln > 0) continue;
      let holdTail = hasDuplicateTail(p.body);
      if (pi !== meIdx && !holdTail) {
        // Non-stepping opponents do NOT vacate their tail on this sub-tick!
        if (stepping && !stepping[pi]) holdTail = true;
        // If an opponent is 1 cell from food, assume it might eat and hold its tail.
        else if (foods && foods.length && p.body.length) {
          const oh = p.body[0];
          for (let f = 0; f < foods.length; f++) {
            if (Math.abs(oh.x - foods[f].x) + Math.abs(oh.y - foods[f].y) === 1) { holdTail = true; break; }
          }
        }
      }
      const end = holdTail ? p.body.length : p.body.length - 1;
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

  function bfsPath(cols, rows, startX, startY, targets, lethal, releaseTime, prefDir) {
    const n = cols * rows;
    if (!targets || !targets.length) return null;
    scratch.ensure(n);
    const mark = scratch.nextStamp();
    const tMark = scratch.nextTargetStamp();
    const seen = scratch.seen;
    const targetSeen = scratch.targetSeen;
    const queue = scratch.queue;
    const dist = scratch.dist;
    const parent = scratch.parent;
    const dirs = prefDir
      ? [prefDir, [prefDir[1], -prefDir[0]], [-prefDir[1], prefDir[0]], [-prefDir[0], -prefDir[1]]]
      : ORTHO;

    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      if (t && t.x >= 0 && t.x < cols && t.y >= 0 && t.y < rows) targetSeen[t.y * cols + t.x] = tMark;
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
        const nx = x + dirs[k][0], ny = y + dirs[k][1];
        if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
        const ni = ny * cols + nx;
        if (seen[ni] === mark) continue;
        const isTarget = targetSeen[ni] === tMark;
        if (releaseTime) {
          if (releaseTime[ni] > d) continue;
        } else {
          if (lethal[ni] && !isTarget) continue;
        }
        seen[ni] = mark;
        dist[ni] = d;
        parent[ni] = idx;
        if (isTarget) { foundIdx = ni; break; }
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

    const relMode = blockedMe instanceof Int16Array;
    if (relMode) {
      while (hA < tA) {
        const idx = qA[hA++];
        const nd = distMe[idx] + 1;
        const x = idx % cols, y = (idx - x) / cols;
        if (x + 1 < cols && blockedMe[idx + 1] <= nd && distMe[idx + 1] === INF) { distMe[idx + 1] = nd; qA[tA++] = idx + 1; }
        if (x > 0 && blockedMe[idx - 1] <= nd && distMe[idx - 1] === INF) { distMe[idx - 1] = nd; qA[tA++] = idx - 1; }
        if (y + 1 < rows && blockedMe[idx + cols] <= nd && distMe[idx + cols] === INF) { distMe[idx + cols] = nd; qA[tA++] = idx + cols; }
        if (y > 0 && blockedMe[idx - cols] <= nd && distMe[idx - cols] === INF) { distMe[idx - cols] = nd; qA[tA++] = idx - cols; }
      }
    } else {
      while (hA < tA) {
        const idx = qA[hA++];
        const nd = distMe[idx] + 1;
        const x = idx % cols, y = (idx - x) / cols;
        if (x + 1 < cols && !blockedMe[idx + 1] && distMe[idx + 1] === INF) { distMe[idx + 1] = nd; qA[tA++] = idx + 1; }
        if (x > 0 && !blockedMe[idx - 1] && distMe[idx - 1] === INF) { distMe[idx - 1] = nd; qA[tA++] = idx - 1; }
        if (y + 1 < rows && !blockedMe[idx + cols] && distMe[idx + cols] === INF) { distMe[idx + cols] = nd; qA[tA++] = idx + cols; }
        if (y > 0 && !blockedMe[idx - cols] && distMe[idx - cols] === INF) { distMe[idx - cols] = nd; qA[tA++] = idx - cols; }
      }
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
  function computeBoardVoronoi(cols, rows, players, obstacles, bounds) {
    const n = cols * rows;
    const blocked = new Uint8Array(n);
    stampBounds(blocked, cols, rows, bounds, 1);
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
    const { cols, rows, snake, direction, food, obstacles, difficulty, timedMode, timeRemaining, stepMs } = state;
    const hx = snake[0].x, hy = snake[0].y;
    const relTime = build1PReleaseTime(cols, rows, snake, obstacles);
    const lethalNow = build1PLethal(cols, rows, snake, obstacles, false);
    const obsGrid = build1PLethal(cols, rows, [], obstacles, true);
    const baseStepMs = stepMs || (1000 / 13);
    const isTimed1P = difficulty === timedMode && typeof timeRemaining === 'number';
    const remTicks1P = isTimed1P ? Math.ceil(timeRemaining / baseStepMs) + 2 : 999999;

    let bestSafePath = null;
    let bestSafeScore = -1e9;

    if (food) {
      const directPath = bfsPath(cols, rows, hx, hy, [food], lethalNow, relTime);
      if (directPath && directPath.length) {
        const sim = simulate1PPathEat(snake, directPath);
        const check = verify1PTailSafe(cols, rows, sim, obstacles);
        const openSafe = check.freeArea >= Math.max(sim.length * 1.45 + 16, 48);
        const survivesClock = isTimed1P && timeRemaining < 6500 && check.freeArea >= Math.max(1, remTicks1P - directPath.length);
        if ((check.canReachTail && check.freeArea >= 4) || openSafe || survivesClock) {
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
          const survivesClock = isTimed1P && timeRemaining < 6500 && check.freeArea >= Math.max(1, remTicks1P - fullPath.length);
          if ((check.canReachTail && check.freeArea >= 4) || openSafe || survivesClock) {
            const sc = 10000 - fullPath.length * 10 + (check.canReachTail ? 500 : 0) + check.freeArea * 0.5;
            if (sc > bestSafeScore) { bestSafeScore = sc; bestSafePath = fullPath; }
          }
        }
      }
    }

    if (bestSafePath && bestSafePath.length) {
      const first = bestSafePath[0];
      const vis = (opts && opts.overlay) ? floodFill(cols, rows, first.x, first.y, lethalNow, cols * rows, -1, true, false).cells : null;
      // Exact 1P Timed sprint theorem: saving 1/3 tick/cell on uncontested apples earns ~0.013 len vs -0.125 burn cost.
      // Sprint in 1P Timed ONLY for a final-0:00 buzzer steal (walking misses 0:00 while 1.5x eats +2 before 0:00, D <= 14).
      const dP = bestSafePath.length;
      const buzzerSprint = isTimed1P && timeRemaining <= 15000 && dP >= 2 && dP <= 14 &&
        (dP * baseStepMs > timeRemaining - 120) && ((dP / 1.5) * baseStepMs < timeRemaining - 80);
      const sprint1P = !!(isTimed1P && snake.length >= 6 && buzzerSprint);
      return {
        dir: [first.x - hx, first.y - hy],
        sprint: sprint1P,
        intent: buzzerSprint ? 'Buzzer sprint' : 'Verified food',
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
    const wantOverlay = !!(opts && opts.overlay);
    const tailPath = wantOverlay ? bfsPath(cols, rows, hx, hy, [snake[snake.length - 1]], lethalNow, null) : null;
    const vis = wantOverlay ? floodFill(cols, rows, bestMove.nx, bestMove.ny, lethalNow, cols * rows, -1, true, false).cells : null;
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
      m = { oppHistory: [], target: null, straightHold: 0, formTier: null, baseForm: 0, waveForm: 0, waveTarget: 0, waveTicks: 0 };
      aiMemory.set(p, m);
    }
    return m;
  }

  // Smooth per-match + mid-match human form fluctuation in [-1, +1] (+1 = locked in, 0 = normal, -1 = off-form/distracted).
  // Lower skill tiers fluctuate more widely (bigger hot streaks and slumps); Optimal never calls this.
  function updateHumanForm(mem, tier) {
    let spread = 1.0, minSpan = 20, maxSpan = 42;
    if (tier === 'medium') { spread = 0.65; minSpan = 28; maxSpan = 56; }
    else if (tier === 'hard') { spread = 0.34; minSpan = 44; maxSpan = 76; }
    if (mem.formTier !== tier) {
      mem.formTier = tier;
      mem.baseForm = (Math.random() - Math.random()) * spread;
      mem.waveTarget = (Math.random() * 2 - 1) * spread;
      mem.waveForm = mem.waveTarget * 0.6;
      mem.waveTicks = minSpan + Math.floor(Math.random() * (maxSpan - minSpan));
    }
    if (--mem.waveTicks <= 0) {
      mem.waveTarget = (Math.random() * 2 - 1) * spread;
      mem.waveTicks = minSpan + Math.floor(Math.random() * (maxSpan - minSpan));
    }
    mem.waveForm += (mem.waveTarget - mem.waveForm) * 0.14;
    const f = mem.baseForm * 0.45 + mem.waveForm * 0.55;
    return f < -1 ? -1 : (f > 1 ? 1 : f);
  }

  function blockReverseCell(grid, cols, rows, me) {
    const rx = me.body[0].x - me.dir[0], ry = me.body[0].y - me.dir[1];
    if (rx >= 0 && rx < cols && ry >= 0 && ry < rows) grid[ry * cols + rx] = 1;
  }

  // Novice tier (realistic casual human beginner):
  // Sees walls, obstacles, and snake bodies accurately right in front of it (no blindfolded face-plants into static bodies),
  // but loses like a real human beginner: greedy nearest-apple tunnel vision (chases lost races), short 9–14 cell pocket
  // lookahead with no tail-escape planning, fails to anticipate opponent side turns or sprints, and occasionally turns 1 cell
  // late on long open straights.
  function chooseMultiEasy(state, meIdx) {
    const { cols, rows, players, foods, obstacles, bounds, shrinkSoon, shrinkDelta, stepping } = state;
    const me = players[meIdx];
    const mem = getAIMem(me);
    const form = updateHumanForm(mem, 'easy');
    const bm = getLiveBoundsMetrics(cols, rows, bounds);
    scratch.ensure(cols * rows);
    const lethal = buildMultiLethal(cols, rows, players, meIdx, me.invuln <= 400, obstacles, bounds, scratch.lethalMe, null, null);
    blockReverseCell(lethal, cols, rows, me);
    const hx = me.body[0].x, hy = me.body[0].y;
    const minSpace = Math.min(me.body.length, Math.max(4, Math.round(7.5 + form * 2.0)));
    const lateTurnProb = Math.max(0.20, Math.min(0.42, 0.30 - form * 0.11));

    // Only watches the single cell directly ahead of an opponent's nose when focused (misses side turns & cut-offs)
    const oppNose = new Set();
    if (me.invuln <= 400 && form > -0.20) {
      for (let i = 0; i < players.length; i++) {
        if (i === meIdx || !players[i].alive || players[i].invuln > 400) continue;
        const oh = players[i].body[0], od = players[i].dir;
        if (manhattan(hx, hy, oh.x, oh.y) <= 2) {
          const fx = oh.x + od[0], fy = oh.y + od[1];
          if (!outOfBounds(fx, fy, cols, rows, bounds)) oppNose.add(fy * cols + fx);
        }
      }
    }

    // Greedy tunnel-vision target lock: picks nearest apple (or a similarly close one within +3 cells) and ignores rivals
    const targetAlive = mem.target && foods.some(f => f.x === mem.target.x && f.y === mem.target.y);
    if (!targetAlive) {
      if (foods.length) {
        let bestF = foods[0], bestD = manhattan(hx, hy, bestF.x, bestF.y);
        for (let f = 1; f < foods.length; f++) {
          const d = manhattan(hx, hy, foods[f].x, foods[f].y);
          if (d < bestD) { bestD = d; bestF = foods[f]; }
        }
        // Occasionally notices a nearly-as-close apple (within +3 cells), never wanders across the board
        const nearPool = foods.filter(f => manhattan(hx, hy, f.x, f.y) <= bestD + 3);
        mem.target = (nearPool.length > 1 && Math.random() < 0.25)
          ? nearPool[Math.floor(Math.random() * nearPool.length)]
          : bestF;
      } else mem.target = null;
    }

    const targets = mem.target ? [mem.target] : foods;
    const path = bfsPath(cols, rows, hx, hy, targets, lethal, null, me.dir)
      || bfsPath(cols, rows, hx, hy, foods, lethal, null, me.dir);
    if (path && path.length) {
      const first = path[0];
      const fi0 = first.y * cols + first.x;
      const warnFirst = !!(shrinkSoon && isWarningEdge(first.x, first.y, bm, shrinkDelta));
      if (!warnFirst && !oppNose.has(fi0)) {
        const ff = floodFill(cols, rows, first.x, first.y, lethal, minSpace + 4, -1, false, false);
        if (ff.count >= minSpace) {
          const moveDir = [first.x - hx, first.y - hy];
          const isStraight = moveDir[0] === me.dir[0] && moveDir[1] === me.dir[1];
          // Occasional clumsy late turn ONLY on open runs (never overshooting an adjacent apple or into a wall/body!)
          if (!isStraight && path.length >= 3 && Math.random() < lateTurnProb) {
            const sx = hx + me.dir[0], sy = hy + me.dir[1];
            const si = sy * cols + sx;
            if (!outOfBounds(sx, sy, cols, rows, bounds) && !lethal[si] && !oppNose.has(si) && !(shrinkSoon && isWarningEdge(sx, sy, bm, shrinkDelta))) {
              const sff = floodFill(cols, rows, sx, sy, lethal, minSpace + 4, -1, false, false);
              if (sff.count >= minSpace + 2) {
                return { dir: me.dir, intent: 'Casual chase', debug: { head: me.body[0], path, safeCount: sff.count } };
              }
            }
          }
          return { dir: moveDir, intent: 'Casual chase', debug: { head: me.body[0], path, safeCount: ff.count } };
        }
      }
    }

    const cands = relDirs(me.dir);
    const opts = [];
    for (let i = 0; i < 3; i++) {
      const nx = hx + cands[i][0], ny = hy + cands[i][1];
      if (outOfBounds(nx, ny, cols, rows, bounds) || lethal[ny * cols + nx]) continue;
      const ff = floodFill(cols, rows, nx, ny, lethal, minSpace + 10, -1, false, false);
      const warn = !!(shrinkSoon && isWarningEdge(nx, ny, bm, shrinkDelta));
      const nose = oppNose.has(ny * cols + nx);
      const dist = mem.target ? manhattan(nx, ny, mem.target.x, mem.target.y) : (Math.abs(nx - bm.cx) + Math.abs(ny - bm.cy));
      const isStraight = cands[i][0] === me.dir[0] && cands[i][1] === me.dir[1];
      opts.push({ dir: cands[i], nx, ny, dist, count: ff.count, safe: ff.count >= minSpace, warn, nose, isStraight });
    }
    if (!opts.length) return { dir: me.dir, intent: 'Trapped', debug: { head: me.body[0] } };
    opts.sort((a, b) =>
      (a.warn !== b.warn ? (a.warn ? 1 : -1) :
      (a.nose !== b.nose ? (a.nose ? 1 : -1) :
      (a.safe !== b.safe ? (a.safe ? -1 : 1) :
      (!a.safe ? b.count - a.count : (a.dist !== b.dist ? a.dist - b.dist : (b.isStraight ? 1 : 0) - (a.isStraight ? 1 : 0)))))));
    return {
      dir: opts[0].dir,
      intent: opts[0].safe ? 'Casual chase' : 'Space fallback',
      debug: { head: me.body[0], path: [{ x: opts[0].nx, y: opts[0].ny }], safeCount: opts[0].count }
    };
  }

  function getLiveBoundsMetrics(cols, rows, bounds) {
    const minX = bounds ? bounds.minX : 0, maxX = bounds ? bounds.maxX : cols - 1;
    const minY = bounds ? bounds.minY : 0, maxY = bounds ? bounds.maxY : rows - 1;
    const w = Math.max(1, maxX - minX + 1), h = Math.max(1, maxY - minY + 1);
    return { minX, maxX, minY, maxY, w, h, area: w * h, cx: (minX + maxX) * 0.5, cy: (minY + maxY) * 0.5 };
  }

  function isWarningEdge(x, y, bm, sd) {
    const dx = sd ? sd.dx : 1;
    const dy = sd ? sd.dy : 1;
    return (dx > 0 && (x < bm.minX + dx || x > bm.maxX - dx)) ||
           (dy > 0 && (y < bm.minY + dy || y > bm.maxY - dy));
  }

  function onLiveWall(x, y, bm) {
    return x === bm.minX || x === bm.maxX || y === bm.minY || y === bm.maxY;
  }

  // Exact Manhattan steps inward from a collapsing warning strip to the next safe inner arena (0 = already safe).
  function warnEdgeDepth(x, y, bm, sd) {
    const dx = sd ? sd.dx : 1;
    const dy = sd ? sd.dy : 1;
    let dxNeed = 0, dyNeed = 0;
    if (dx > 0) {
      if (x < bm.minX + dx) dxNeed = (bm.minX + dx) - x;
      else if (x > bm.maxX - dx) dxNeed = x - (bm.maxX - dx);
    }
    if (dy > 0) {
      if (y < bm.minY + dy) dyNeed = (bm.minY + dy) - y;
      else if (y > bm.maxY - dy) dyNeed = y - (bm.maxY - dy);
    }
    return dxNeed + dyNeed;
  }

  // Exact time-to-exit penalty for stepping onto a collapsing shrink warning strip:
  // Allows Optimal to safely snatch expiring border apples when plenty of exit slack remains,
  // while strictly blocking moves that risk being trapped or pinned when the wall closes.
  function shrinkEdgePenalty(x, y, bm, sd, shrinkActive, shrinkTicks, deathCost, dir, oppPinRisk) {
    if (!shrinkActive || !sd || shrinkTicks > 60) return 0;
    const depth = warnEdgeDepth(x, y, bm, sd);
    if (depth <= 0) return 0;
    // Account for non-reversibility: facing outward toward the collapsing wall adds +2 ticks to turn around!
    let extra = 0;
    if (dir) {
      const dx = sd.dx || 0, dy = sd.dy || 0;
      const outX = dx > 0 && ((x < bm.minX + dx && dir[0] < 0) || (x > bm.maxX - dx && dir[0] > 0));
      const outY = dy > 0 && ((y < bm.minY + dy && dir[1] < 0) || (y > bm.maxY - dy && dir[1] > 0));
      if (outX || outY) extra = 2;
    }
    const needed = depth + extra;
    const slack = shrinkTicks - needed;
    if (slack <= 2) return deathCost * 0.96 + needed * 1400;
    if (slack <= 5) return Math.max(12000, deathCost * 0.56) + needed * 850 + (oppPinRisk ? 3200 : 0);
    if (slack <= 8) return (oppPinRisk ? 4800 : 1400) + needed * 300;
    return oppPinRisk ? 850 : 0;
  }

  // Exact Survival crash-life count under floor(L/2) halving (<2 = out): 2-3 -> 1, 4-7 -> 2, 8-15 -> 3, 16-31 -> 4, 32+ -> 5.
  function crashLives(len) {
    if (len < 2) return 0;
    let l = len, k = 0;
    while (l >= 2) { k++; l = l >> 1; }
    return k;
  }

  // Unified Win-Probability valuation of a mutual head-on collision (shared by Minimax root & tree):
  // Optimal's goal is strictly WINNING — it will deliberately sacrifice a crash when doing so wins outright,
  // drops a 1v1 Survival rival to 1-hit lethal while keeping a safe buffer, locks a final-3s Timed win,
  // or swings a trailing Timed match against a much longer leader.
  function evalHeadOnValue(me, opp, modeCtx, timeLeft) {
    const isSurvival = !!(modeCtx && modeCtx.isSurvival);
    const isFFA = !!(modeCtx && modeCtx.isFFA);
    const deathCost = modeCtx ? modeCtx.deathCost : 24000;
    const killReward = modeCtx ? modeCtx.killReward : 20000;
    if (!opp) return { val: -deathCost, killLine: false };

    if (isSurvival) {
      if (modeCtx && modeCtx.livingN === 2) {
        const myLives = crashLives(me.body.length);
        const oppLives = crashLives(opp.body.length);
        // 1v1 instant checkmate: opp eliminated immediately while we survive
        if (myLives >= 2 && oppLives === 1) {
          return { val: killReward * 1.45, killLine: true };
        }
        // 1v1 attrition sacrifice: >=2 crash-life advantage knocks opp straight to 1-hit lethal (or sheds bloat + gains 2s shield in Final 10x10)
        if (myLives >= oppLives + 2) {
          return { val: killReward * (modeCtx.suddenDeath ? 0.65 : 0.34), killLine: true };
        }
        if (modeCtx.suddenDeath && myLives > oppLives && me.body.length >= 18) {
          return { val: killReward * 0.28, killLine: false };
        }
        return { val: killReward * 0.20 - deathCost * 1.10, killLine: false };
      }
      // In 3+ snake Survival FFA, mutual crashes gift third parties free corpses and survival time
      return { val: killReward * 0.20 - deathCost * 1.15, killLine: false };
    }

    // Timed mode: only relative lead at 0:00 decides victory!
    const myLoss = multiCrashLoss(me.body.length);
    const oppLoss = multiCrashLoss(opp.body.length);
    const netSwing = oppLoss - myLoss;
    const leadMargin = modeCtx ? (modeCtx.leadMargin || 0) : (me.body.length - opp.body.length);
    const keyRival = !isFFA || !!(modeCtx && modeCtx.oppIsKeyRival);
    const tLeft = typeof timeLeft === 'number' ? timeLeft : 999999;

    // Final-3s Respawn-Lock Checkmate (1v1 or FFA): crashing locks both out until 0:00 — guaranteed victory if post-crash length beats ALL rivals!
    const postMy = me.body.length - myLoss;
    const postOpp = opp.body.length - oppLoss;
    const bestOtherOpp = modeCtx && typeof modeCtx.bestOtherOppLen === 'number' ? modeCtx.bestOtherOppLen : 0;
    if (tLeft <= 2900 && postMy > postOpp && (!isFFA || postMy > bestOtherOpp + 2)) {
      return { val: killReward * 1.38, killLine: true };
    }
    // Leading comfortably late: never risk throwing the lead away
    if (tLeft <= 15000 && leadMargin >= 4) {
      return { val: -deathCost * 1.55, killLine: false };
    }
    // Trailing against a MUCH longer key rival (netSwing >= 4, e.g. leader 50 loses 10 vs our 30 loses 6):
    // deliberate sacrifice trade swings relative score cleanly in our favor!
    if (keyRival && leadMargin <= -2 && netSwing >= 4 && (!isFFA || tLeft <= 25000)) {
      const urg = tLeft <= 15000 ? 1.55 : 1.05;
      const oppCost = isFFA ? 3000 : 1600;
      const val = (netSwing * 1700 - oppCost) * urg;
      return { val, killLine: val > 1800 };
    }
    if (!isFFA) {
      return { val: killReward * 0.60 - deathCost, killLine: false };
    }
    // Timed FFA non-winning head-on: third parties farm freely during our 3s respawn
    return { val: killReward * (keyRival ? 0.38 : 0.18) - deathCost * 1.15, killLine: false };
  }

  // Length-as-Life Survival food utility:
  // Crash halves length (floor(L/2); <2 = eliminated), so 2-3 is 1-hit lethal, 4-7 = 2 lives, 8-15 = 3 lives, 16-31 = 4 lives.
  // Rewards crossing & protecting power-of-2 crash-life thresholds (4, 8, 16) and exact Decay survival/attrition urgency.
  function evalSurvivalFoodProfile(len, liveArea, decayInterval, decayAmount, decaySoon, suddenDeath, oppMinLen, oppMaxLen, decayTicks) {
    const hasDecay = decayInterval > 0;
    const drain15 = hasDecay ? (15000 / decayInterval) * (decayAmount || 1) : 0;
    const targetLen = liveArea > 320
      ? Math.min(24, Math.max(16, Math.round(liveArea * 0.038 + drain15 * 0.55)))
      : Math.max(13, Math.min(18, Math.round(liveArea * 0.12 + drain15 * 0.38)));
    // Length 2-3 is 1-hit lethal (any crash or decay at 2 eliminates immediately)
    if (len <= 3) {
      const imminentStarve = len <= 2 && decayTicks > 0 && decayTicks <= 30;
      return { safeLen: targetLen, foodScale: imminentStarve ? 5.6 : ((decaySoon || len <= 2) ? 3.9 : 2.7), eatBonus: 0, avoidFood: false, urgent: true };
    }
    // Length 4-7 has 2 crash lives -> guard the 4->3 life cliff and push across the 8-length (3-life) threshold!
    if (len <= 7) {
      const cliff4 = hasDecay && len === 4 && decayTicks > 0 && decayTicks <= 34;
      const milestoneBoost = len >= 6 ? 0.42 : (cliff4 ? 0.55 : 0);
      return { safeLen: targetLen, foodScale: ((decaySoon && hasDecay) ? 2.15 : 1.68) + milestoneBoost, eatBonus: 0, avoidFood: false, urgent: !!(cliff4 || (decaySoon && len <= 4)) };
    }
    // In Final 10x10 zone, T_decay < T_food: keep contesting & starving rivals unless hugely oversized AND far ahead
    if (suddenDeath) {
      if (len >= 28 && (!oppMaxLen || len >= oppMaxLen + 10)) {
        return { safeLen: targetLen, foodScale: 0, eatBonus: -2200, avoidFood: true, urgent: false };
      }
      const oppFragile = oppMinLen > 0 && oppMinLen <= 6;
      const behindOpp = oppMaxLen > 0 && len <= oppMaxLen + 6;
      const scale = (oppFragile || behindOpp) ? 1.50 : (len < 20 ? 1.24 : 0.95);
      return { safeLen: targetLen, foodScale: scale, eatBonus: 0, avoidFood: false, urgent: false };
    }
    if (len < targetLen) {
      const frac = 1 - (len - 7) / Math.max(6, targetLen - 6);
      const cliff8 = hasDecay && len === 8 && decayTicks > 0 && decayTicks <= 34;
      const milestoneBoost = (len === 14 || len === 15) ? 0.28 : (cliff8 ? 0.35 : 0);
      return { safeLen: targetLen, foodScale: Math.max(0.88, 1.38 * frac + milestoneBoost), eatBonus: 0, avoidFood: false, urgent: false };
    }
    // Never refuse food if an opponent is fragile/starving under active Decay — steal their lifeline food to eliminate them!
    const oppStarving = oppMinLen > 0 && (
      (oppMinLen <= 3 && (decaySoon || suddenDeath || (decayTicks > 0 && decayTicks <= 42))) ||
      (oppMinLen <= 5 && hasDecay && decayInterval <= 7500)
    );
    if (oppStarving && len < 30) {
      return { safeLen: targetLen, foodScale: oppMinLen <= 2 ? 1.65 : (oppMinLen <= 3 ? 1.25 : 0.95), eatBonus: 0, avoidFood: false, urgent: false };
    }
    // Power-of-2 crash-life bloat cap: 32..63 all grant 5 crash lives, so growing past 36 while already far ahead
    // only adds bulk before the arena shrinks! Shift cleanly to opponent hunting/food-guarding (no tail-circling).
    const safelyAhead = !oppMaxLen || len >= oppMaxLen + 8;
    const maxComfort = liveArea > 260 ? 36 : Math.min(32, Math.max(20, Math.round(liveArea * 0.17)));
    if (len >= maxComfort && safelyAhead) {
      const excess = len - maxComfort + 2;
      const pen = -Math.min(3200, excess * (liveArea <= 160 ? 360 : 180));
      return { safeLen: targetLen, foodScale: 0, eatBonus: pen, avoidFood: true, urgent: false };
    }
    return { safeLen: targetLen, foodScale: (safelyAhead && len >= 28) ? 0.65 : (safelyAhead ? 0.85 : 1.0), eatBonus: 0, avoidFood: false, urgent: false };
  }

  // Skilled tier (realistic solid human player):
  // Clean real-time sight of walls, obstacles, and snake bodies (never blindly slams into visible bodies or walks into
  // undersized dead-end coffins!), length-scaled pocket & tail-visibility check, Manhattan eyeball opponent-distance filter
  // (skips clearly lost or crowded apples, 1-apple horizon), and forward-heading traffic reading (vulnerable to clever
  // multi-step traps, sudden side cut-offs, and 2–3 food cluster outplays).
  function chooseMultiMedium(state, meIdx) {
    const { cols, rows, players, foods, obstacles, bounds, shrinkSoon, shrinkDelta, decaySoon, suddenDeath, mode, stepping } = state;
    const me = players[meIdx];
    const mem = getAIMem(me);
    const form = updateHumanForm(mem, 'medium');
    const isSurvival = mode === 'survival';
    const livingN = isSurvival ? players.reduce((a, p) => a + (p.eliminated ? 0 : 1), 0) : players.length;
    const isFFA = livingN >= 3;
    const bm = getLiveBoundsMetrics(cols, rows, bounds);
    scratch.ensure(cols * rows);
    const lethal = buildMultiLethal(cols, rows, players, meIdx, me.invuln <= 500, obstacles, bounds, scratch.lethalMe, stepping, foods);
    blockReverseCell(lethal, cols, rows, me);
    const hx = me.body[0].x, hy = me.body[0].y;
    const myTailM = me.body[me.body.length - 1];
    const tailIdxM = myTailM.y * cols + myTailM.x;
    // Length-scaled space check (prevents long snakes diving into tiny 15-cell coffins, while staying nimble in Final 10x10!)
    const minSpace = suddenDeath
      ? Math.min(me.body.length + 2, 10)
      : Math.min(Math.max(12, Math.round(me.body.length * 0.85 + 3)), Math.max(12, Math.round(30 + form * 3)));
    const skipMargin = Math.max(2, Math.min(5, Math.round(3.5 - form * 1.5)));
    const urgentStarve = isSurvival && ((decaySoon && me.body.length <= 3) || me.body.length <= 2);
    const onWarnNow = !!(shrinkSoon && isWarningEdge(hx, hy, bm, shrinkDelta));
    let maxOppLenM = 0;
    for (let i = 0; i < players.length; i++) {
      if (i !== meIdx && players[i].alive && players[i].body.length > maxOppLenM) maxOppLenM = players[i].body.length;
    }
    const bloatedSurvival = isSurvival && !suddenDeath && bm.area <= 220 && me.body.length >= maxOppLenM + 6 && me.body.length >= 26;

    // Human traffic reading: watches all 3 turns of very close opponents (dH <= 2, or <= 4 in FFA) + forward heading at range
    const oppFront = new Map();
    if (me.invuln <= 400) {
      for (let i = 0; i < players.length; i++) {
        if (i === meIdx || !players[i].alive || players[i].invuln > 400) continue;
        const oh = players[i].body[0], od = players[i].dir;
        const dH = manhattan(hx, hy, oh.x, oh.y);
        if (dH <= (isFFA ? 4 : 2)) {
          const oc = relDirs(od);
          for (let k = 0; k < 3; k++) {
            const fx = oh.x + oc[k][0], fy = oh.y + oc[k][1];
            if (!outOfBounds(fx, fy, cols, rows, bounds)) {
              const fi = fy * cols + fx;
              oppFront.set(fi, (oppFront.get(fi) || 0) + 1);
            }
          }
        } else {
          const fx = oh.x + od[0], fy = oh.y + od[1];
          if (!outOfBounds(fx, fy, cols, rows, bounds)) {
            const fi = fy * cols + fx;
            oppFront.set(fi, (oppFront.get(fi) || 0) + 1);
          }
          if (dH <= 4 && !outOfBounds(fx + od[0], fy + od[1], cols, rows, bounds) && !lethal[(fy + od[1]) * cols + (fx + od[0])]) {
            const fi2 = (fy + od[1]) * cols + (fx + od[0]);
            oppFront.set(fi2, (oppFront.get(fi2) || 0) + 1);
          }
        }
      }
    }

    // Human eyeball food selection (1-apple Manhattan horizon; skips clearly lost or crowded brawl apples)
    const oppInfoTo = (fx, fy) => {
      let best = 9999, crowd = 0;
      for (let i = 0; i < players.length; i++) {
        if (i === meIdx || !players[i].alive) continue;
        const d = manhattan(players[i].body[0].x, players[i].body[0].y, fx, fy);
        if (d < best) best = d;
        if (d <= 5) crowd++;
      }
      return { best, crowd };
    };
    let bestWin = null, bestWinScore = 9999, nearest = null, nearestD = 9999;
    for (let f = 0; f < foods.length; f++) {
      const fx = foods[f].x, fy = foods[f].y;
      if (shrinkSoon && isWarningEdge(fx, fy, bm, shrinkDelta)) continue;
      const dMe = manhattan(hx, hy, fx, fy);
      if (dMe < nearestD) { nearestD = dMe; nearest = foods[f]; }
      const oi = oppInfoTo(fx, fy);
      const crowdPen = (isFFA && oi.crowd >= 2) ? oi.crowd * 4 : 0;
      const effD = dMe + crowdPen;
      if (dMe < oi.best + skipMargin && effD < bestWinScore) { bestWinScore = effD; bestWin = foods[f]; }
    }
    const preferred = bestWin || nearest;
    const targetAlive = mem.target && foods.some(f => f.x === mem.target.x && f.y === mem.target.y)
      && !(shrinkSoon && isWarningEdge(mem.target.x, mem.target.y, bm, shrinkDelta));
    const targetLost = targetAlive && bestWin && (oppInfoTo(mem.target.x, mem.target.y).best + skipMargin <= manhattan(hx, hy, mem.target.x, mem.target.y));
    const switchDelta = isSurvival ? 3 : 5;
    if (!targetAlive || targetLost || (preferred && manhattan(hx, hy, preferred.x, preferred.y) + switchDelta < manhattan(hx, hy, mem.target.x, mem.target.y))) {
      mem.target = preferred;
    }

    // Helper: check onward exits & post-step space so Skilled never seals itself in a 1-cell bottleneck
    const checkMoveSpace = (nx, ny, cap) => {
      const ni = ny * cols + nx;
      const saved = lethal[ni];
      lethal[ni] = 1;
      let onward = 0;
      for (let k = 0; k < 4; k++) {
        const ex = nx + ORTHO[k][0], ey = ny + ORTHO[k][1];
        if ((ex === hx && ey === hy) || outOfBounds(ex, ey, cols, rows, bounds)) continue;
        if (!lethal[ey * cols + ex]) onward++;
      }
      const ff = floodFill(cols, rows, nx, ny, lethal, cap, tailIdxM, false, true);
      lethal[ni] = saved;
      return { count: ff.count, reachedTarget: ff.reachedTarget || ff.count >= cap, onward };
    };

    if (!bloatedSurvival && foods.length) {
      const targets = mem.target ? [mem.target] : foods;
      const path = bfsPath(cols, rows, hx, hy, targets, lethal, null, me.dir)
        || bfsPath(cols, rows, hx, hy, foods, lethal, null, me.dir);
      if (path && path.length) {
        const first = path[0];
        const fi0 = first.y * cols + first.x;
        const contestFinal = suddenDeath && me.body.length >= 4 && path.length <= 3;
        if (!(shrinkSoon && isWarningEdge(first.x, first.y, bm, shrinkDelta)) && (urgentStarve || contestFinal || !oppFront.has(fi0))) {
          const cap = Math.max(me.body.length + 6, minSpace + 8);
          const chk = checkMoveSpace(first.x, first.y, cap);
          const safeEnough = urgentStarve
            ? (chk.count >= 3 && (chk.onward > 0 || path.length === 1))
            : (chk.onward > 0 && (chk.reachedTarget || chk.count >= minSpace));
          if (safeEnough) {
            const moveDir = [first.x - hx, first.y - hy];
            return { dir: moveDir, intent: urgentStarve ? 'Hunger chase' : 'Smart chase', debug: { head: me.body[0], path, safeCount: chk.count } };
          }
        }
      }
    }

    const cands = relDirs(me.dir);
    let best = null;
    const ffCapM = Math.max(me.body.length + 12, 48);
    for (let i = 0; i < 3; i++) {
      const nx = hx + cands[i][0], ny = hy + cands[i][1];
      if (outOfBounds(nx, ny, cols, rows, bounds) || lethal[ny * cols + nx]) continue;
      const chk = checkMoveSpace(nx, ny, ffCapM);
      const dFood = preferred ? manhattan(nx, ny, preferred.x, preferred.y) : 0;
      const dCenter = Math.abs(nx - bm.cx) + Math.abs(ny - bm.cy);
      const ateFoodM = foods.some(f => f.x === nx && f.y === ny);
      const ate = bloatedSurvival && ateFoodM;
      const warnPen = (shrinkSoon && isWarningEdge(nx, ny, bm, shrinkDelta)) ? 1200 : 0;
      const fCnt = oppFront.get(ny * cols + nx) || 0;
      const frontPen = (!urgentStarve && fCnt > 0) ? (fCnt * (suddenDeath && me.body.length >= 4 ? 180 : 520) + (fCnt >= 2 ? 550 : 0)) : 0;
      const straightTie = (cands[i][0] === me.dir[0] && cands[i][1] === me.dir[1]) ? 3 : 0;
      const safeBonus = (chk.reachedTarget || chk.count >= minSpace) ? 800 : 0;
      const sc = safeBonus + chk.count * 22 + (chk.reachedTarget ? 480 : 0) + (chk.onward === 0 ? -1600 : 0) + straightTie
        + ((urgentStarve || suddenDeath) && !bloatedSurvival && ateFoodM ? 550 : 0)
        - (bloatedSurvival ? (ate ? 350 : 0) + dCenter * 6 : dFood * (urgentStarve || suddenDeath ? 14 : 4))
        - (onWarnNow ? dCenter * 22 : 0)
        - warnPen - frontPen;
      if (!best || sc > best.sc) best = { dir: cands[i], sc, count: chk.count, nx, ny };
    }
    if (!best) return { dir: me.dir, intent: 'Trapped', debug: { head: me.body[0] } };
    return {
      dir: best.dir,
      intent: bloatedSurvival ? 'Space hold' : (onWarnNow ? 'Border dodge' : 'Safe detour'),
      debug: { head: me.body[0], path: [{ x: best.nx, y: best.ny }], safeCount: best.count }
    };
  }

  function multiCrashLoss(len) {
    return Math.min(Math.max(0, len - 2), Math.max(2, Math.floor(len / 10) * 2));
  }

  function collectOppNextHeads(cols, rows, players, meIdx, blockedOpp) {
    const map = new Map();
    const me = players[meIdx];
    if (me.invuln > 350) return map;
    for (let i = 0; i < players.length; i++) {
      if (i === meIdx) continue;
      const q = players[i];
      if (!q.alive || q.invuln > 350) continue;
      const oc = relDirs(q.dir);
      const qh = q.body[0];
      for (let k = 0; k < 3; k++) {
        const ox = qh.x + oc[k][0], oy = qh.y + oc[k][1];
        if (ox >= 0 && ox < cols && oy >= 0 && oy < rows) {
          const idx = oy * cols + ox;
          map.set(idx, (map.get(idx) || 0) + 1);
          // Sprinting opponent can reach 2 cells forward before our next turn
          if (q.sprinting && (!blockedOpp || !blockedOpp[idx])) {
            const ox2 = ox + oc[k][0], oy2 = oy + oc[k][1];
            if (ox2 >= 0 && ox2 < cols && oy2 >= 0 && oy2 < rows && (!blockedOpp || !blockedOpp[oy2 * cols + ox2])) {
              const idx2 = oy2 * cols + ox2;
              map.set(idx2, (map.get(idx2) || 0) + 0.6);
            }
          }
        }
      }
    }
    return map;
  }

  function buildOppBlockedGrid(cols, rows, players, meIdx, obstacles, bounds, dst) {
    const n = cols * rows;
    const grid = dst || new Uint8Array(n);
    if (dst) grid.fill(0, 0, n);
    stampBounds(grid, cols, rows, bounds, 1);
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

  // Build reusable static release map (bounds + obstacles = 30000) once per tick for fast memcpy into leaf grids.
  function buildStaticReleaseGrid(cols, rows, obstacles, bounds, dst) {
    const n = cols * rows;
    const rel = dst || new Int16Array(n);
    rel.fill(0, 0, n);
    stampBounds(rel, cols, rows, bounds, 30000);
    if (obstacles && obstacles.length) {
      for (let i = 0; i < obstacles.length; i++) {
        const cells = obstacles[i].cells || obstacles[i];
        for (let j = 0; j < cells.length; j++) {
          const c = cells[j];
          if (c.x >= 0 && c.x < cols && c.y >= 0 && c.y < rows) rel[c.y * cols + c.x] = 30000;
        }
      }
    }
    return rel;
  }

  // Time-aware release grid for multi-snake navigation: cell value = step it vacates (0 = open now, 30000 = wall/obstacle).
  // Accounts for exact sub-tick phase delay, adjacent-food +2 tail hold, and 1.5x sprint speed ratio when `me` sprints.
  function buildMultiReleaseGrid(cols, rows, players, meIdx, obstacles, stepMs, bounds, dstBuf, staticRel, stepping, foods) {
    const dt = stepMs || 100;
    const n = cols * rows;
    const rel = dstBuf || new Int16Array(n);
    const me = players[meIdx];
    const ignoreAll = me && me.invuln > dt * 3;
    if (ignoreAll) {
      rel.fill(0, 0, n);
      stampBounds(rel, cols, rows, bounds, 30000);
      return rel;
    }
    if (staticRel) {
      rel.set(staticRel.subarray(0, n));
    } else {
      buildStaticReleaseGrid(cols, rows, obstacles, bounds, rel);
    }
    const meFast = !!(me && me.sprinting);
    for (let pi = 0; pi < players.length; pi++) {
      const p = players[pi];
      if (!p.alive) continue;
      if (pi !== meIdx && p.invuln > dt * 2) continue;
      const len = p.body.length;
      const phaseDelay = (pi !== meIdx && stepping && !stepping[pi]) ? 1 : 0;
      let eatHold = 0;
      if (pi !== meIdx && foods && foods.length && len) {
        const oh = p.body[0];
        for (let f = 0; f < foods.length; f++) {
          if (Math.abs(oh.x - foods[f].x) + Math.abs(oh.y - foods[f].y) === 1) { eatHold = 2; break; }
        }
      }
      const slowRatio = (pi !== meIdx && meFast && !p.sprinting) ? 1.5 : 1.0;
      for (let i = 0; i < len; i++) {
        const c = p.body[i];
        if (c.x < 0 || c.x >= cols || c.y < 0 || c.y >= rows) continue;
        const idx = c.y * cols + c.x;
        // Exact vacate step: tail (i = len-1) vacates on step 1 (+phaseDelay, +eatHold if eating, x1.5 if me sprints vs walker)
        const baseT = len - i + eatHold;
        const t = (slowRatio > 1 ? Math.ceil(baseT * slowRatio) : baseT) + phaseDelay;
        if (t > rel[idx]) rel[idx] = t;
      }
    }
    return rel;
  }

  // Time-aware bounded flood-fill: counts reachable open/vacating cells and detects whether own tail is reachable.
  function timeAwareFloodFill(cols, rows, sx, sy, relGrid, cap, targetIdx, allowStartBlocked) {
    const n = cols * rows;
    if (sx < 0 || sx >= cols || sy < 0 || sy >= rows) return { count: 0, reachedTarget: false };
    const startIdx = sy * cols + sx;
    if (!allowStartBlocked && relGrid[startIdx] > 1) return { count: 0, reachedTarget: false };
    scratch.ensure(n);
    const mark = scratch.nextStamp();
    const seen = scratch.seen;
    const queue = scratch.queue;
    const dist = scratch.dist;
    let head = 0, tail = 0;
    seen[startIdx] = mark;
    dist[startIdx] = 0;
    queue[tail++] = startIdx;
    let count = allowStartBlocked ? 0 : 1;
    let reachedTarget = targetIdx === startIdx;
    const limit = cap || n;
    while (head < tail && count < limit) {
      const idx = queue[head++];
      const nd = dist[idx] + 1;
      const x = idx % cols, y = (idx - x) / cols;
      if (x + 1 < cols) {
        const ni = idx + 1;
        if (ni === targetIdx) reachedTarget = true;
        if (seen[ni] !== mark && relGrid[ni] <= nd) { seen[ni] = mark; dist[ni] = nd; queue[tail++] = ni; count++; if (count >= limit) break; }
      }
      if (x > 0) {
        const ni = idx - 1;
        if (ni === targetIdx) reachedTarget = true;
        if (seen[ni] !== mark && relGrid[ni] <= nd) { seen[ni] = mark; dist[ni] = nd; queue[tail++] = ni; count++; if (count >= limit) break; }
      }
      if (y + 1 < rows) {
        const ni = idx + cols;
        if (ni === targetIdx) reachedTarget = true;
        if (seen[ni] !== mark && relGrid[ni] <= nd) { seen[ni] = mark; dist[ni] = nd; queue[tail++] = ni; count++; if (count >= limit) break; }
      }
      if (y > 0) {
        const ni = idx - cols;
        if (ni === targetIdx) reachedTarget = true;
        if (seen[ni] !== mark && relGrid[ni] <= nd) { seen[ni] = mark; dist[ni] = nd; queue[tail++] = ni; count++; if (count >= limit) break; }
      }
    }
    return { count, reachedTarget };
  }

  // Safe-landing shield sprint: slices through snakes & obstacles while shield has plenty of time,
  // stays clear of closing Survival shrink edges (borders still kill shielded snakes), and lands in open space before expiry.
  function chooseShieldSprint(cols, rows, players, meIdx, foods, obstacles, stepMs, bounds, avoidFood, shrinkSoon, shrinkDelta, shrinkTicks) {
    const me = players[meIdx];
    const dt = stepMs || 100;
    const shieldTicks = Math.ceil(me.invuln / dt);
    if (shieldTicks < 1) return null;

    const hx = me.body[0].x, hy = me.body[0].y;
    const bm = getLiveBoundsMetrics(cols, rows, bounds);
    const solid = new Uint8Array(cols * rows);
    stampBounds(solid, cols, rows, bounds, 1);
    stampObstacles(solid, cols, rows, obstacles);
    for (let pi = 0; pi < players.length; pi++) {
      const p = players[pi];
      if (!p.alive) continue;
      // Treat any opponent whose shield expires before/near ours as solid for landing!
      if (pi !== meIdx && p.invuln > Math.max(me.invuln + dt, dt * 3)) continue;
      const end = hasDuplicateTail(p.body) ? p.body.length : p.body.length - 1;
      for (let i = 0; i < end; i++) {
        const c = p.body[i];
        if (c.x >= 0 && c.x < cols && c.y >= 0 && c.y < rows) solid[c.y * cols + c.x] = 1;
      }
    }
    // Also mark opponent 1-step heads as landing hazards
    const landHazard = new Uint8Array(cols * rows);
    for (let pi = 0; pi < players.length; pi++) {
      if (pi === meIdx || !players[pi].alive || players[pi].invuln > dt * 2) continue;
      const oc = relDirs(players[pi].dir);
      for (let k = 0; k < 3; k++) {
        const ox = players[pi].body[0].x + oc[k][0], oy = players[pi].body[0].y + oc[k][1];
        if (ox >= 0 && ox < cols && oy >= 0 && oy < rows) landHazard[oy * cols + ox] = 1;
      }
    }

    const cands = relDirs(me.dir);

    // Late shield (<= 6 ticks left): verify candidate can land cleanly off obstacles/snakes & shrink warning strips
    if (shieldTicks <= 6) {
      let best = null;
      const minSafeArea = Math.min(Math.max(me.body.length + 4, 20), 48);
      for (let i = 0; i < 3; i++) {
        const nx = hx + cands[i][0], ny = hy + cands[i][1];
        if (outOfBounds(nx, ny, cols, rows, bounds)) continue;
        const ni = ny * cols + nx;
        const clearNow = !solid[ni] && !landHazard[ni];
        if (shieldTicks <= 2 && solid[ni]) continue;

        let landingOk = false, openArea = 0;
        if (clearNow) {
          const ff = floodFill(cols, rows, nx, ny, solid, minSafeArea + 8, -1, false, false);
          openArea = ff.count;
          landingOk = ff.count >= minSafeArea;
        } else {
          const rem = Math.max(1, shieldTicks - 1);
          for (let dy = -rem; dy <= rem && !landingOk; dy++) {
            for (let dx = -rem; dx <= rem && !landingOk; dx++) {
              if (Math.abs(dx) + Math.abs(dy) > rem) continue;
              const lx = nx + dx, ly = ny + dy;
              if (lx < 0 || lx >= cols || ly < 0 || ly >= rows) continue;
              const li = ly * cols + lx;
              if (!solid[li] && !landHazard[li] && !(shrinkSoon && isWarningEdge(lx, ly, bm, shrinkDelta))) {
                const ff = floodFill(cols, rows, lx, ly, solid, minSafeArea, -1, false, false);
                if (ff.count >= minSafeArea) { landingOk = true; openArea = ff.count; }
              }
            }
          }
        }
        let dFood = 999;
        for (let f = 0; f < foods.length; f++) {
          const d = manhattan(nx, ny, foods[f].x, foods[f].y);
          if (d < dFood) dFood = d;
        }
        const ate = foods.some(f => f.x === nx && f.y === ny);
        const dCenter = Math.abs(nx - bm.cx) + Math.abs(ny - bm.cy);
        const warnPen = shrinkEdgePenalty(nx, ny, bm, shrinkDelta, !!(shrinkDelta && shrinkTicks < 999), shrinkTicks || 10, 26000, cands[i], false);
        const sc = (landingOk ? 12000 : 0) + (clearNow ? 1800 : 0) + (avoidFood ? (ate ? -700 : 0) - dCenter * 55 : ((ate ? 1800 : 0) - dFood * 40)) + openArea * 14 - warnPen;
        if (!best || sc > best.sc) best = { dir: cands[i], sc, nx, ny, openArea };
      }
      if (best) {
        return {
          dir: best.dir,
          intent: 'Shield landing',
          debug: { head: me.body[0], path: [{ x: best.nx, y: best.ny }], safeCount: best.openArea }
        };
      }
      return null;
    }

    // Early/mid shield (> 6 ticks): in Survival when already well-fed (or escaping imminent rim collapse), steer inward cleanly
    const sprintGrid = new Uint8Array(cols * rows);
    stampBounds(sprintGrid, cols, rows, bounds, 1);
    const revX = hx - me.dir[0], revY = hy - me.dir[1];
    if (revX >= 0 && revX < cols && revY >= 0 && revY < rows) sprintGrid[revY * cols + revX] = 1;
    const shrinkActive = !!(shrinkDelta && shrinkTicks < 999);
    const curWarnD = shrinkActive ? warnEdgeDepth(hx, hy, bm, shrinkDelta) : 0;
    if (avoidFood || (curWarnD > 0 && shrinkTicks <= curWarnD + 7)) {
      let best = null;
      for (let i = 0; i < 3; i++) {
        const nx = hx + cands[i][0], ny = hy + cands[i][1];
        if (outOfBounds(nx, ny, cols, rows, bounds)) continue;
        const ate = foods.some(f => f.x === nx && f.y === ny);
        const dCenter = Math.abs(nx - bm.cx) + Math.abs(ny - bm.cy);
        const warnPen = shrinkEdgePenalty(nx, ny, bm, shrinkDelta, shrinkActive, shrinkTicks || 10, 20000, cands[i], false);
        const sc = -dCenter * 25 - (avoidFood && ate ? 120 : 0) - warnPen;
        if (!best || sc > best.sc) best = { dir: cands[i], sc, nx, ny };
      }
      if (best) {
        return { dir: best.dir, intent: avoidFood ? 'Center shield' : 'Border shield', debug: { head: me.body[0], path: [{ x: best.nx, y: best.ny }] } };
      }
    }
    let bestPath = null, bestVal = -1e9;
    for (let f = 0; f < foods.length; f++) {
      const fDepth = shrinkActive ? warnEdgeDepth(foods[f].x, foods[f].y, bm, shrinkDelta) : 0;
      const p = bfsPath(cols, rows, hx, hy, [foods[f]], sprintGrid, null);
      if (!p || !p.length) continue;
      // Only skip expiring border food if we cannot safely eat AND exit before the border closes!
      if (fDepth > 0 && p.length + fDepth + 5 >= shrinkTicks) continue;
      const firstDepth = shrinkActive ? warnEdgeDepth(p[0].x, p[0].y, bm, shrinkDelta) : 0;
      if (firstDepth > 0 && shrinkTicks <= firstDepth + 5) continue;
      const dx = p[0].x - hx, dy = p[0].y - hy;
      if (dx === -me.dir[0] && dy === -me.dir[1]) continue;
      let minOppD = 99;
      for (let i = 0; i < players.length; i++) {
        if (i === meIdx || !players[i].alive) continue;
        const d = manhattan(players[i].body[0].x, players[i].body[0].y, foods[f].x, foods[f].y);
        if (d < minOppD) minOppD = d;
      }
      // Bonus for clustered/corpse foods near this target + expiring border snatch bonus!
      let cluster = 0;
      for (let g = 0; g < foods.length; g++) {
        if (g === f) continue;
        const dd = manhattan(foods[f].x, foods[f].y, foods[g].x, foods[g].y);
        if (dd <= 10) cluster += (11 - dd) * 9;
      }
      const expireBonus = (fDepth > 0 && shrinkTicks <= 55) ? 55 : 0;
      const val = 240 / (p.length + 1) + (minOppD < p.length + 6 ? 65 : 0) + cluster * 0.5 + (foods[f].drop ? 35 : 0) + expireBonus;
      if (val > bestVal) { bestVal = val; bestPath = p; }
    }
    if (bestPath && bestPath.length) {
      return {
        dir: [bestPath[0].x - hx, bestPath[0].y - hy],
        intent: 'Shield rush',
        debug: { head: me.body[0], path: bestPath }
      };
    }
    return null;
  }

  // Master tier (sharp competitive player with subtle human tempo variance):
  // Exact Voronoi contested-food race + 2-food cluster lookahead + Timed 0:00 clock horizon + expiring-border awareness +
  // length-scaled post-move tail-safe & chamber-split flood-fill + safe shield landing + opponent 2-step sprint reading +
  // verified Cut-off blocking + Survival 4/8/16 life-cliff & starvation-denial play.
  // Leaves time-aware release grids, 3-food Bellman tours, 3–5 ply simultaneous Alpha-Beta Minimax, and winning sacrifice math to Optimal.
  function chooseMultiHard(state, meIdx) {
    const { cols, rows, players, foods, obstacles, bounds, shrinkSoon, shrinkDelta, shrinkLeft, stepMs, timeLeft, decaySoon, decayLeft, suddenDeath, mode, stepping } = state;
    const dt = stepMs || 100;
    const shrinkTicks = (shrinkDelta && typeof shrinkLeft === 'number' && shrinkLeft > 0) ? Math.ceil(shrinkLeft / dt) : 999;
    const decayTicks = (typeof decayLeft === 'number' && decayLeft > 0) ? Math.ceil(decayLeft / dt) : 999;
    const me = players[meIdx];
    const mem = getAIMem(me);
    const form = updateHumanForm(mem, 'hard');
    const isSurvival = mode === 'survival';
    const ticksLeft = !isSurvival && typeof timeLeft === 'number' ? Math.max(1, Math.floor(timeLeft / dt)) : 999999;
    const livingN = isSurvival ? players.reduce((a, p) => a + (p.eliminated ? 0 : 1), 0) : players.length;
    const isFFA = livingN >= 3;
    const bm = getLiveBoundsMetrics(cols, rows, bounds);
    const hx = me.body[0].x, hy = me.body[0].y;
    const myLen = me.body.length;

    // Safe shield landing & early shield rush (never abruptly drops shield onto an obstacle/body!)
    if (me.invuln > 0) {
      const sh = chooseShieldSprint(cols, rows, players, meIdx, foods, obstacles, dt, bounds, false, shrinkSoon, shrinkDelta, shrinkTicks);
      if (sh) return sh;
    }

    scratch.ensure(cols * rows);
    const lethalMe = buildMultiLethal(cols, rows, players, meIdx, false, obstacles, bounds, scratch.lethalMe, stepping, foods);
    blockReverseCell(lethalMe, cols, rows, me);
    const blockedOpp = buildOppBlockedGrid(cols, rows, players, meIdx, obstacles, bounds, scratch.blockedOpp);
    const oppNext = collectOppNextHeads(cols, rows, players, meIdx, blockedOpp);
    // Avoid riding inside an opponent whose shield is about to expire (<= 300ms)
    const expShieldHaz = new Set();
    for (let i = 0; i < players.length; i++) {
      if (i === meIdx || !players[i].alive) continue;
      if (players[i].invuln > 0 && players[i].invuln <= dt * 3) {
        for (let b = 0; b < players[i].body.length; b++) {
          expShieldHaz.add(players[i].body[b].y * cols + players[i].body[b].x);
        }
      }
    }
    const myTail = me.body[myLen - 1];
    const tailIdx = myTail.y * cols + myTail.x;

    let oppStarving = false, nearOpp = null, nearOppD = 999, maxOppLen = 0;
    for (let i = 0; i < players.length; i++) {
      if (i === meIdx || !players[i].alive) continue;
      const ol = players[i].body.length;
      if (ol > maxOppLen) maxOppLen = ol;
      if (isSurvival && (decaySoon || suddenDeath || decayTicks <= 35) && ol <= 4) oppStarving = true;
      if (players[i].invuln <= 200) {
        const d = manhattan(hx, hy, players[i].body[0].x, players[i].body[0].y);
        if (d < nearOppD) { nearOppD = d; nearOpp = players[i]; }
      }
    }
    const skipFood = isSurvival && !suddenDeath && !oppStarving && bm.area <= 190 && myLen >= maxOppLen + 10 && myLen >= 28;
    const onLifeCliff = isSurvival && (myLen <= 3 || (myLen === 4 && (decaySoon || decayTicks <= 34)) || (myLen === 8 && decayTicks <= 30));
    const urgentStarve = isSurvival && (myLen <= 3 || (decaySoon && myLen <= 4));
    // True length-scaled safety threshold (NEVER caps below own body length!)
    const safeCap = Math.min(cols * rows, Math.max(myLen * 2 + 16, 88));
    const minSpace = Math.max(myLen + 6, suddenDeath ? 18 : 26);
    const curArea = floodFill(cols, rows, hx, hy, lethalMe, safeCap, -1, false, true).count;

    // Post-move safety check: marks `(nx, ny)` solid, checks onward exits (excluding oppNext!), tail-safety & chamber split!
    const evalHardMove = (nx, ny) => {
      const ni = ny * cols + nx;
      const ate = foods.some(f => f.x === nx && f.y === ny);
      const savedN = lethalMe[ni];
      const savedT = lethalMe[tailIdx];
      lethalMe[ni] = 1;
      if (ate) lethalMe[tailIdx] = 1;
      let onward = 0, safeOnward = 0, best2 = 0;
      for (let k = 0; k < 4; k++) {
        const ex = nx + ORTHO[k][0], ey = ny + ORTHO[k][1];
        if ((ex === hx && ey === hy) || outOfBounds(ex, ey, cols, rows, bounds)) continue;
        const ei = ey * cols + ex;
        if (!lethalMe[ei]) {
          onward++;
          if (!oppNext.has(ei)) safeOnward++;
          let e2 = 0;
          for (let m = 0; m < 4; m++) {
            const e2x = ex + ORTHO[m][0], e2y = ey + ORTHO[m][1];
            if (!outOfBounds(e2x, e2y, cols, rows, bounds) && !(e2x === nx && e2y === ny) && !lethalMe[e2y * cols + e2x]) e2++;
          }
          if (e2 > best2) best2 = e2;
        }
      }
      // Keep tail-reachability active even when eating (checks adjacent-to-tail cell via `tailIdx` neighbor or large open area)
      const ff = floodFill(cols, rows, nx, ny, lethalMe, safeCap, tailIdx, false, true);
      lethalMe[ni] = savedN;
      lethalMe[tailIdx] = savedT;
      const tailSafe = ff.reachedTarget || ff.count >= safeCap;
      const splitRatio = (!tailSafe && curArea >= 24) ? (ff.count / curArea) : 1.0;
      const deadTunnel = onward === 0 || (onward === 1 && best2 === 0);
      const oppBoxed = safeOnward === 0 && !tailSafe && ff.count < myLen * 1.5;
      const safe = !deadTunnel && !oppBoxed && (tailSafe || ff.count >= minSpace) && !(onward === 1 && !tailSafe && ff.count < myLen * 1.5);
      return { count: ff.count, tailSafe, onward, safeOnward, best2, deadTunnel, oppBoxed, safe, splitRatio, ate };
    };

    // Opportunistic safe Cut-off block: only pin an opponent already near a wall/corner when Master is long & 100% safe
    let nearestFoodD = 999;
    for (let f = 0; f < foods.length; f++) {
      const d = manhattan(hx, hy, foods[f].x, foods[f].y);
      if (d < nearestFoodD) nearestFoodD = d;
    }
    const nearOppEdge = nearOpp ? Math.min(nearOpp.body[0].x - bm.minX, bm.maxX - nearOpp.body[0].x, nearOpp.body[0].y - bm.minY, bm.maxY - nearOpp.body[0].y) : 99;
    const cutRange = form < -0.25 ? (isSurvival ? 4 : 3) : (isSurvival ? 5 : 4);
    const allowCutOff = nearOpp && nearOppD >= 2 && nearOppD <= cutRange && nearOppEdge <= 2
      && !urgentStarve && myLen >= 10 && (!isFFA || (isSurvival && nearOpp.body.length <= 4)) && (isSurvival || nearestFoodD > 6);
    if (allowCutOff) {
      const oh = nearOpp.body[0], od = nearOpp.dir;
      const lane2x = oh.x + od[0] * 2, lane2y = oh.y + od[1] * 2;
      const lane3x = oh.x + od[0] * 3, lane3y = oh.y + od[1] * 3;
      const candsC = relDirs(me.dir);
      let cutPick = null;
      for (let i = 0; i < 3; i++) {
        const nx = hx + candsC[i][0], ny = hy + candsC[i][1];
        if (outOfBounds(nx, ny, cols, rows, bounds) || lethalMe[ny * cols + nx]) continue;
        const ni = ny * cols + nx;
        if (oppNext.has(ni) || expShieldHaz.has(ni)) continue;
        if (shrinkDelta && shrinkTicks <= 14 && warnEdgeDepth(nx, ny, bm, shrinkDelta) > 0) continue;
        const hitsLane = (nx === lane2x && ny === lane2y) || (isSurvival && nx === lane3x && ny === lane3y);
        if (!hitsLane) continue;
        const chk = evalHardMove(nx, ny);
        if (chk.safe && chk.onward >= 2 && chk.splitRatio >= 0.65) {
          const score = (nx === lane2x && ny === lane2y ? 40 : 20) + chk.count;
          if (!cutPick || score > cutPick.score) cutPick = { dir: candsC[i], nx, ny, count: chk.count, score };
        }
      }
      if (cutPick) {
        return {
          dir: cutPick.dir,
          intent: 'Cut-off block',
          debug: { head: me.body[0], path: [{ x: cutPick.nx, y: cutPick.ny }], safeCount: cutPick.count }
        };
      }
    }

    let targetFood = null;
    if (!skipFood && foods.length) {
      const vor = computeMultiVoronoi(cols, rows, players, meIdx, { x: hx, y: hy }, lethalMe, blockedOpp, false);
      const ranked = [];
      for (let f = 0; f < foods.length; f++) {
        const fx = foods[f].x, fy = foods[f].y;
        const fi = fy * cols + fx;
        const dMe = vor.distMe[fi];
        if (dMe >= 1e8) continue;
        // Timed 0:00 clock horizon (skip unreachable apples unless 1.5x sprint reaches in time)
        if (!isSurvival && dMe > ticksLeft && !(myLen >= 6 && Math.ceil(dMe / 1.5) <= ticksLeft && dMe <= 14)) continue;
        const fDepth = (shrinkDelta && shrinkTicks < 999) ? warnEdgeDepth(fx, fy, bm, shrinkDelta) : 0;
        if (fDepth > 0 && dMe + fDepth + 6 >= shrinkTicks) continue;
        // Adjust dOpp if closest rival to this apple is actively sprinting
        let dOpp = vor.distOpp[fi];
        for (let pi = 0; pi < players.length; pi++) {
          if (pi === meIdx || !players[pi].alive || !players[pi].sprinting) continue;
          const ds = Math.ceil(manhattan(players[pi].body[0].x, players[pi].body[0].y, fx, fy) / 1.5);
          if (ds < dOpp) dOpp = ds;
        }
        const margin = dOpp - dMe;
        const pWin = Math.max(0.16, winProbForMargin(margin, isFFA));
        const stealBoost = (margin >= 1 && dOpp <= dMe + 4) ? (oppStarving ? 1.38 : 1.18) : (onLifeCliff ? 1.25 : 1.0);
        const expBoost = (fDepth > 0 && shrinkTicks <= 45) ? 1.22 : 1.0;
        let crowdDisc = 1.0;
        if (isFFA && dMe >= 2) {
          let nearF = 0;
          for (let pi = 0; pi < players.length; pi++) {
            if (pi === meIdx || !players[pi].alive) continue;
            if (manhattan(players[pi].body[0].x, players[pi].body[0].y, fx, fy) <= dMe + 3) nearF++;
          }
          if (nearF >= 2) crowdDisc = nearF >= 3 ? 0.60 : 0.78;
        }
        // Discount 1-exit trap-food when an opponent is nearby
        let trapDisc = 1.0;
        if (dOpp <= dMe + 5) {
          let fxEx = 0;
          if (fx + 1 < cols && !lethalMe[fi + 1]) fxEx++;
          if (fx > 0 && !lethalMe[fi - 1]) fxEx++;
          if (fy + 1 < rows && !lethalMe[fi + cols]) fxEx++;
          if (fy > 0 && !lethalMe[fi - cols]) fxEx++;
          if (fxEx <= 1) trapDisc = 0.40;
        }
        let sc = pWin * gPow(dMe) * (foods[f].drop ? 1.06 : 1.0) * stealBoost * expBoost * crowdDisc * trapDisc;
        if (foods.length > 1 && pWin >= 0.45 && form > -0.25) {
          let bestNext = 0;
          for (let g = 0; g < foods.length; g++) {
            if (g === f) continue;
            const d2 = manhattan(fx, fy, foods[g].x, foods[g].y);
            if (d2 <= 14 && (isSurvival || dMe + d2 <= ticksLeft)) {
              const v2 = 0.58 * gPow(dMe + d2) * (foods[g].drop ? 1.06 : 1.0);
              if (v2 > bestNext) bestNext = v2;
            }
          }
          sc += bestNext;
        }
        if (form < 0) sc *= 1 + (Math.random() - 0.5) * (-form) * 0.16;
        ranked.push({ food: foods[f], sc, dMe, dOpp });
      }
      ranked.sort((a, b) => b.sc - a.sc);
      if (ranked.length) targetFood = ranked[0].food;
    }

    // Unified 3-move evaluation for Master: combines exact BFS food distance to targetFood,
    // post-move tail-safe & chamber-split safety, anti-wall-pin defense, and opponent head/sprint avoidance!
    const targetDistField = (!skipFood && targetFood) ? buildDistField(cols, rows, targetFood.x, targetFood.y, lethalMe) : null;
    const cands = relDirs(me.dir);
    let best = null;
    for (let i = 0; i < 3; i++) {
      const nx = hx + cands[i][0], ny = hy + cands[i][1];
      if (outOfBounds(nx, ny, cols, rows, bounds) || lethalMe[ny * cols + nx]) continue;
      const ni = ny * cols + nx;
      const chk = evalHardMove(nx, ny);
      const dFoodBfs = (targetDistField && targetDistField[ni] < 9000)
        ? targetDistField[ni]
        : (targetFood ? manhattan(nx, ny, targetFood.x, targetFood.y) : 0);
      const dCenter = Math.abs(nx - bm.cx) + Math.abs(ny - bm.cy);
      const wDepth = (shrinkDelta && shrinkTicks < 999) ? warnEdgeDepth(nx, ny, bm, shrinkDelta) : 0;
      const warnPen = (wDepth > 0 && shrinkTicks <= wDepth + 9) ? (4500 + wDepth * 700) : 0;
      const straightTie = (cands[i][0] === me.dir[0] && cands[i][1] === me.dir[1]) ? 5 : 0;
      const oppCntH = oppNext.get(ni) || 0;
      const oppPenH = oppCntH > 0 ? (oppCntH * (urgentStarve ? 600 : 1850) + (oppCntH >= 2 ? 1200 : 0)) : 0;
      const expPen = expShieldHaz.has(ni) ? 1900 : 0;
      const splitPen = (!chk.tailSafe && chk.splitRatio < 0.65) ? (1 - chk.splitRatio) * 2600 : 0;
      // Anti-wall-pin awareness: avoid hugging outer wall (edge <= 1) when an opponent is on the inside lane!
      let wallPinPen = 0;
      if (nearOpp && nearOppD <= 7) {
        const meEdge = Math.min(nx - bm.minX, bm.maxX - nx, ny - bm.minY, bm.maxY - ny);
        const oppCenterD = Math.abs(nearOpp.body[0].x - bm.cx) + Math.abs(nearOpp.body[0].y - bm.cy);
        if (meEdge <= 1 && oppCenterD + 1 < dCenter) wallPinPen = (meEdge === 0 ? 750 : 420);
      }
      const foodPull = skipFood
        ? ((chk.ate ? -700 : 0) - dCenter * 12)
        : ((chk.ate ? (urgentStarve ? 1600 : 520) : 0) - dFoodBfs * (urgentStarve ? 95 : 58));
      const score = (chk.safe ? 4800 : 0) + (chk.tailSafe ? 1600 : 0) + Math.min(chk.count, safeCap) * 24
        + (chk.deadTunnel ? -5800 : (chk.oppBoxed ? -2600 : (chk.onward === 1 && !chk.tailSafe ? -1200 : 0)))
        + foodPull + straightTie - oppPenH - expPen - warnPen - splitPen - wallPinPen;
      if (!best || score > best.score) best = { dir: cands[i], score, count: chk.count, nx, ny, safe: chk.safe };
    }
    if (!best) return { dir: me.dir, intent: 'Trapped', debug: { head: me.body[0] } };
    return {
      dir: best.dir,
      intent: skipFood ? 'Space survive' : (best.safe && targetFood ? (urgentStarve ? 'Hunger race' : (oppStarving ? 'Food deny' : 'Voronoi race')) : 'Safe detour'),
      debug: { head: me.body[0], path: [{ x: best.nx, y: best.ny }], safeCount: best.count }
    };
  }

  // =========================================================================
  // APEX OPTIMAL MULTIPLAYER ENGINE (v2)
  // 4-ply simultaneous Alpha-Beta Minimax + multi-opponent threat tracking +
  // 4-food cluster/corpse tour + time-aware safety + safe-landing shield +
  // exact 20% crash & corpse-food economics + endgame lockdown
  // =========================================================================

  // Predict a smart 1-step greedy move for an opponent (respects live bounds, walls/bodies/obstacles & cached BFS fields)
  function predictSmartOppDir(cols, rows, players, oppIdx, foods, obsGrid, stepMs, fieldMap, bounds, shrinkSoon, shrinkDelta) {
    const opp = players[oppIdx];
    if (!opp || !opp.alive) return [1, 0];
    const dt = stepMs || 100;
    const ox = opp.body[0].x, oy = opp.body[0].y;
    const bm = bounds ? getLiveBoundsMetrics(cols, rows, bounds) : null;
    const minX = bm ? bm.minX : 0, maxX = bm ? bm.maxX : cols - 1;
    const minY = bm ? bm.minY : 0, maxY = bm ? bm.maxY : rows - 1;
    const oDirs = relDirs(opp.dir);
    let best = null;
    for (let k = 0; k < 3; k++) {
      const nx = ox + oDirs[k][0], ny = oy + oDirs[k][1];
      if (nx < minX || nx > maxX || ny < minY || ny > maxY) continue;
      const ni = ny * cols + nx;
      let blocked = false;
      if (opp.invuln <= dt) {
        if (obsGrid[ni]) blocked = true;
        else {
          for (let pi = 0; pi < players.length; pi++) {
            const p = players[pi];
            if (!p.alive || (pi !== oppIdx && p.invuln > dt)) continue;
            const end = hasDuplicateTail(p.body) ? p.body.length : p.body.length - 1;
            for (let b = 0; b < end; b++) {
              if (p.body[b].x === nx && p.body[b].y === ny) { blocked = true; break; }
            }
            if (blocked) break;
          }
        }
      }
      if (blocked) continue;
      let dFood = 999;
      for (let f = 0; f < foods.length; f++) {
        let d;
        const fld = fieldMap && fieldMap.get(foods[f].y * cols + foods[f].x);
        if (fld && fld[ni] < 9000) d = fld[ni];
        else d = manhattan(nx, ny, foods[f].x, foods[f].y);
        if (d < dFood) dFood = d;
      }
      const edge = Math.min(nx - minX, maxX - nx, ny - minY, maxY - ny);
      const warnPen = (shrinkSoon && bm && isWarningEdge(nx, ny, bm, shrinkDelta)) ? 25 : 0;
      const sc = -dFood * 10 + Math.min(edge, 3) * 2 - warnPen;
      if (!best || sc > best.sc) best = { dir: oDirs[k], sc };
    }
    return best ? best.dir : opp.dir;
  }

  // Simultaneous multi-snake step advancing `me`, primary `threat0`, and optional secondary threats (`secIndices`).
  // When `rootStepping` is supplied (ply 0), opponents with `!rootStepping[i]` stay frozen with full solid bodies.
  function simulateApexStep(cols, rows, players, meIdx, threat0Idx, secIndices, myDir, threat0Dir, foods, obsGrid, stepMs, bounds, rootStepping) {
    const dt = stepMs || 100;
    const N = players.length;
    const oppMovesNow = i => !rootStepping || !!rootStepping[i];
    const activeSet = [meIdx];
    if (threat0Idx >= 0 && players[threat0Idx].alive && oppMovesNow(threat0Idx)) activeSet.push(threat0Idx);
    for (let s = 0; s < secIndices.length; s++) {
      const idx = secIndices[s];
      if (idx >= 0 && idx !== meIdx && idx !== threat0Idx && players[idx].alive && oppMovesNow(idx)) activeSet.push(idx);
    }

    const dirs = new Array(N).fill(null);
    const heads = new Array(N).fill(null);
    const ateIdx = new Int16Array(N).fill(-1);
    dirs[meIdx] = myDir;
    if (threat0Idx >= 0 && players[threat0Idx].alive && oppMovesNow(threat0Idx)) dirs[threat0Idx] = threat0Dir;
    for (let s = 0; s < secIndices.length; s++) {
      const idx = secIndices[s];
      if (idx >= 0 && idx !== meIdx && idx !== threat0Idx && players[idx].alive && oppMovesNow(idx)) {
        dirs[idx] = predictSmartOppDir(cols, rows, players, idx, foods, obsGrid, dt, null, bounds, false, null);
      }
    }

    for (let a = 0; a < activeSet.length; a++) {
      const i = activeSet[a];
      const p = players[i], d = dirs[i];
      const nh = { x: p.body[0].x + d[0], y: p.body[0].y + d[1] };
      heads[i] = nh;
      for (let f = 0; f < foods.length; f++) {
        if (foods[f].x === nh.x && foods[f].y === nh.y) { ateIdx[i] = f; break; }
      }
    }

    const dead = new Uint8Array(N);
    let mHeadOn = false;
    const bodyEnd = i => {
      const p = players[i];
      if (i !== meIdx && rootStepping && !rootStepping[i]) return p.body.length;
      if (heads[i]) return ateIdx[i] >= 0 ? p.body.length : p.body.length - 1;
      return hasDuplicateTail(p.body) ? p.body.length : p.body.length - 1;
    };

    for (let a = 0; a < activeSet.length; a++) {
      const i = activeSet[a];
      const p = players[i], h = heads[i];
      if (outOfBounds(h.x, h.y, cols, rows, bounds)) { dead[i] = 1; continue; }
      if (p.invuln > 0) continue;
      if (obsGrid[h.y * cols + h.x]) { dead[i] = 1; continue; }
      for (let j = 0; j < N; j++) {
        const q = players[j];
        if (!q.alive) continue;
        if (j !== i && q.invuln > 0) continue;
        const end = bodyEnd(j);
        for (let b = 0; b < end; b++) {
          if (q.body[b].x === h.x && q.body[b].y === h.y) { dead[i] = 1; break; }
        }
        if (dead[i]) break;
      }
    }
    // Simultaneous head-on check among active non-protected snakes
    for (let a = 0; a < activeSet.length; a++) {
      const i = activeSet[a];
      if (dead[i] || players[i].invuln > 0) continue;
      for (let b = a + 1; b < activeSet.length; b++) {
        const j = activeSet[b];
        if (dead[j] || players[j].invuln > 0) continue;
        if (heads[i].x === heads[j].x && heads[i].y === heads[j].y) {
          dead[i] = 1; dead[j] = 1;
          if (i === meIdx || j === meIdx) mHeadOn = true;
        }
      }
    }

    const nextPlayers = players.slice();
    const eatenFlags = new Uint8Array(foods.length);
    for (let a = 0; a < activeSet.length; a++) {
      const i = activeSet[a];
      const p = players[i];
      if (dead[i]) {
        nextPlayers[i] = { id: p.id, body: p.body, dir: dirs[i], alive: false, invuln: 0, nextLength: p.nextLength, eliminated: p.eliminated };
      } else {
        const ate = ateIdx[i] >= 0 && !eatenFlags[ateIdx[i]];
        if (ate) eatenFlags[ateIdx[i]] = 1;
        const ob = p.body, olen = ob.length;
        const nb = new Array(ate ? olen + 2 : olen);
        nb[0] = heads[i];
        if (ate) {
          for (let b = 0; b < olen; b++) nb[b + 1] = ob[b];
          nb[olen + 1] = ob[olen - 1];
        } else {
          for (let b = 0; b < olen - 1; b++) nb[b + 1] = ob[b];
        }
        nextPlayers[i] = { id: p.id, body: nb, dir: dirs[i], alive: true, invuln: Math.max(0, p.invuln - dt), nextLength: p.nextLength, eliminated: p.eliminated };
      }
    }
    let nextFoods = foods;
    let anyEaten = false;
    for (let f = 0; f < foods.length; f++) if (eatenFlags[f]) { anyEaten = true; break; }
    if (anyEaten) {
      nextFoods = [];
      for (let f = 0; f < foods.length; f++) if (!eatenFlags[f]) nextFoods.push(foods[f]);
    }
    return {
      nextPlayers,
      nextFoods,
      mDead: !!dead[meIdx],
      oDead: threat0Idx >= 0 ? !!dead[threat0Idx] : false,
      mHeadOn,
      mAte: !dead[meIdx] && ateIdx[meIdx] >= 0,
      oAte: threat0Idx >= 0 && !dead[threat0Idx] && ateIdx[threat0Idx] >= 0
    };
  }

  // Exact single-source BFS distance map from a target cell (around static lethal obstacles & bodies)
  function buildDistField(cols, rows, tx, ty, blocked) {
    const n = cols * rows;
    const INF = 10000;
    const d = new Int16Array(n);
    d.fill(INF);
    if (tx < 0 || tx >= cols || ty < 0 || ty >= rows) return d;
    scratch.ensure(n);
    const q = scratch.queue;
    let head = 0, tail = 0;
    const start = ty * cols + tx;
    d[start] = 0;
    q[tail++] = start;
    while (head < tail) {
      const idx = q[head++];
      const nd = d[idx] + 1;
      const x = idx % cols, y = (idx - x) / cols;
      if (x + 1 < cols) { const ni = idx + 1; if (d[ni] === INF && !blocked[ni]) { d[ni] = nd; q[tail++] = ni; } }
      if (x > 0)        { const ni = idx - 1; if (d[ni] === INF && !blocked[ni]) { d[ni] = nd; q[tail++] = ni; } }
      if (y + 1 < rows) { const ni = idx + cols; if (d[ni] === INF && !blocked[ni]) { d[ni] = nd; q[tail++] = ni; } }
      if (y > 0)        { const ni = idx - cols; if (d[ni] === INF && !blocked[ni]) { d[ni] = nd; q[tail++] = ni; } }
    }
    return d;
  }

  // Bellman-consistent discounted multi-food tour evaluator (1 food = +2 length = 4000 pts, gamma = 0.945 per tick).
  // Strictly satisfies V(eat now) > V(orbit 1 step away) while keeping strong food pull across 48x28 and 61x36 boards.
  const FOOD_PTS = 4000;
  const GAMMA = 0.945;
  const GAMMA_POW = new Float64Array(160);
  GAMMA_POW[0] = 1;
  for (let i = 1; i < 160; i++) GAMMA_POW[i] = GAMMA_POW[i - 1] * GAMMA;
  const gPow = d => (d <= 0 ? 1 : (d < 160 ? GAMMA_POW[d] : Math.pow(GAMMA, d)));

  function winProbForMargin(margin, isFFA) {
    if (margin >= 2) return 1.0;
    if (margin === 1) return 0.90;
    if (margin === 0) return isFFA ? 0.40 : 0.50;
    return Math.max(0.04, 0.22 / (1 - margin));
  }

  // Exact 3-food ordered Bellman tour over top-6 foods. Reuses optional `cachedFields` (Map<cellIdx, Int16Array>)
  // computed at root so strategic candidate steps avoid redundant full-board BFSes.
  // Supports `tourOpts`: { denyMap, contestedBoost, canSprint, sprintBurnPts, bm, shrinkDelta, shrinkTicks, ticksLeft, isSurvival }.
  function computeMultiFoodTour(cols, rows, foods, distMe, distOpp, blockedMe, isFFA, cachedFields, tourOpts) {
    const F = foods.length;
    if (!F) return { bestVal: 0, bestTarget: null, bestDMe: 999, bestDOpp: 999, bestWantSprint: false, topFoods: [], secondarySum: 0, fieldMap: cachedFields || new Map() };
    const denyMap = tourOpts && tourOpts.denyMap ? tourOpts.denyMap : null;
    const contestedBoost = (tourOpts && tourOpts.contestedBoost) ? tourOpts.contestedBoost : 0;
    const canSprintTour = !!(tourOpts && tourOpts.canSprint);
    const sprintBurnPts = (tourOpts && tourOpts.sprintBurnPts) ? tourOpts.sprintBurnPts : 250; // 1 len (2000) / 8 cells
    const bm = tourOpts && tourOpts.bm ? tourOpts.bm : null;
    const shrinkDelta = tourOpts && tourOpts.shrinkDelta ? tourOpts.shrinkDelta : null;
    const shrinkTicks = (tourOpts && typeof tourOpts.shrinkTicks === 'number') ? tourOpts.shrinkTicks : 999;
    const ticksLeft = (tourOpts && typeof tourOpts.ticksLeft === 'number') ? tourOpts.ticksLeft : 999999;
    const isSurvival = !!(tourOpts && tourOpts.isSurvival);
    const shrinkActive = !!(bm && shrinkDelta && shrinkTicks < 999);

    const evalFoodEV = (dMe, dOpp, mult, expDepth) => {
      // Exact Timed 0:00 clock horizon & Survival expiring-border snatch feasibility!
      const exitNeed = expDepth > 0 ? (expDepth + 5) : 0; // turn-around + exit inward + safety margin
      const walkOkClock = dMe <= ticksLeft;
      const walkOkBorder = expDepth <= 0 || (dMe + exitNeed < shrinkTicks);
      const walkFeasible = walkOkClock && walkOkBorder;

      const tSpr = Math.ceil(dMe / 1.5);
      const sprOkClock = tSpr <= ticksLeft;
      const sprOkBorder = expDepth <= 0 || (Math.ceil((dMe + exitNeed) / 1.5) < shrinkTicks - 1);
      const sprFeasible = canSprintTour && dMe >= 2 && dMe <= 18 && sprOkClock && sprOkBorder;

      if (!walkFeasible && !sprFeasible) {
        return { val: 0, p: 0, tArr: 999, sprint: false, dead: true };
      }

      const pWalk = walkFeasible ? winProbForMargin(dOpp - dMe, isFFA) : 0;
      const vWalk = walkFeasible ? (pWalk * FOOD_PTS * gPow(dMe) * mult) : -1e9;

      if (!sprFeasible) return { val: vWalk, p: pWalk, tArr: dMe, sprint: false, dead: false };

      // Sprint is eligible when: (a) walking misses 0:00 / expiring-border exit window while 1.5x makes it (<=16 cells), OR
      // (b) walking does NOT already cleanly win (pWalk < 0.85) and 1.5x flips the race within positive-EV burn distance!
      const pSpr = winProbForMargin(dOpp - tSpr, isFFA);
      const rescueSprint = !walkFeasible && dMe <= 16 && pSpr >= 0.35;
      const maxStealD = isFFA ? 10 : 12;
      const stealSprint = walkFeasible && dMe <= maxStealD && pWalk < 0.85 && pSpr > pWalk + 0.15;
      if (!rescueSprint && !stealSprint) return { val: vWalk, p: pWalk, tArr: dMe, sprint: false, dead: false };

      const vSpr = pSpr * FOOD_PTS * gPow(tSpr) * mult - dMe * sprintBurnPts;
      return vSpr > vWalk
        ? { val: vSpr, p: pSpr, tArr: tSpr, sprint: true, dead: false }
        : { val: vWalk, p: pWalk, tArr: dMe, sprint: false, dead: false };
    };

    const foodWeight = (fx, fy, fi, dMe, dOpp, drop, expDepth) => {
      let mult = drop ? 1.04 : 1.0;
      const margin = dOpp - dMe;
      if (contestedBoost > 0 && margin >= 1 && dOpp <= dMe + 5) mult += contestedBoost;
      if (denyMap) {
        const dm = denyMap.get(fi);
        if (dm && (margin >= -1 || (canSprintTour && dOpp >= Math.ceil(dMe / 1.5) - 1))) mult *= dm;
      }
      // Use-it-or-lose-it expiring border resource bonus: eating before the wall destroys it extracts +2 net board food!
      if (expDepth > 0 && shrinkTicks <= 75) {
        const urg = shrinkTicks <= 30 ? 1.48 : (shrinkTicks <= 50 ? 1.32 : 1.18);
        // Only boost when no opponent can easily pin us against the collapsing wall
        if (dOpp >= dMe + 2 || shrinkTicks > dMe + expDepth + 10) mult *= urg;
      }
      // Deep cul-de-sac / 1-entrance alcove trap-food discounting when an opponent is close enough to seal the pocket!
      if (dOpp <= dMe + 6) {
        let exits = 0;
        if (fx + 1 < cols && !blockedMe[fi + 1]) exits++;
        if (fx > 0 && !blockedMe[fi - 1]) exits++;
        if (fy + 1 < rows && !blockedMe[fi + cols]) exits++;
        if (fy > 0 && !blockedMe[fi - cols]) exits++;
        if (exits <= 1) {
          mult *= (isSurvival ? 0.25 : 0.42);
        } else if (exits === 2 && dMe >= 2) {
          const pock = floodFill(cols, rows, fx, fy, blockedMe, 10, -1, false, true);
          if (pock.count < 10) mult *= (isSurvival ? 0.35 : 0.55);
        }
      }
      // FFA mosh-pit discounting: when 2+ distinct opponents converge on an apple, prefer clean flank apples & sweep corpses!
      if (isFFA && tourOpts && tourOpts.players && dMe >= 2) {
        const pl = tourOpts.players, mi = tourOpts.meIdx;
        let nearCnt = 0;
        for (let pi = 0; pi < pl.length; pi++) {
          if (pi === mi || !pl[pi].alive) continue;
          if (manhattan(pl[pi].body[0].x, pl[pi].body[0].y, fx, fy) <= dMe + 3) nearCnt++;
        }
        if (nearCnt >= 2) mult *= (nearCnt >= 3 ? 0.55 : 0.76);
      }
      return mult;
    };

    const ranked = [];
    const plList = (tourOpts && tourOpts.players) ? tourOpts.players : null;
    const miIdx = (tourOpts && typeof tourOpts.meIdx === 'number') ? tourOpts.meIdx : -1;
    const dtTour = (tourOpts && tourOpts.dt) ? tourOpts.dt : 100;
    for (let f = 0; f < F; f++) {
      const fx = foods[f].x, fy = foods[f].y;
      const fi = fy * cols + fx;
      const dMe = distMe[fi];
      if (dMe >= 1e8) continue;
      let dOpp = distOpp[fi];
      // Adjust opponent arrival time for actively sprinting rivals AND imminent respawn ghosts (`p.plan`)!
      if (plList) {
        for (let pi = 0; pi < plList.length; pi++) {
          if (pi === miIdx) continue;
          const op = plList[pi];
          if (op.alive && op.sprinting) {
            const ds = Math.ceil(manhattan(op.body[0].x, op.body[0].y, fx, fy) / 1.5);
            if (ds < dOpp) dOpp = ds;
          } else if (!op.alive && !op.eliminated && op.plan && op.plan.body && op.plan.body.length && op.respawnIn <= 1200) {
            const rWait = Math.ceil(Math.max(0, op.respawnIn) / dtTour);
            const dr = rWait + manhattan(op.plan.body[0].x, op.plan.body[0].y, fx, fy);
            if (dr < dOpp) dOpp = dr;
          }
        }
      }
      const margin = dOpp - dMe;
      const expDepth = shrinkActive ? warnEdgeDepth(fx, fy, bm, shrinkDelta) : 0;
      const mult = foodWeight(fx, fy, fi, dMe, dOpp, !!foods[f].drop, expDepth);
      const ev = evalFoodEV(dMe, dOpp, mult, expDepth);
      if (ev.dead) continue;
      ranked.push({ f, fi, x: fx, y: fy, dMe, dOpp, margin, expDepth, drop: !!foods[f].drop, mult, evVal: ev.val, evP: ev.p, evArr: ev.tArr, evSprint: ev.sprint });
    }
    if (!ranked.length) return { bestVal: 0, bestTarget: null, bestDMe: 999, bestDOpp: 999, bestWantSprint: false, topFoods: [], secondarySum: 0, fieldMap: cachedFields || new Map() };

    ranked.sort((a, b) => b.evVal - a.evVal);
    const topK = Math.min(ranked.length, 6);
    const fieldMap = cachedFields || new Map();
    const fields = new Array(topK);
    for (let i = 0; i < topK; i++) {
      let fld = fieldMap.get(ranked[i].fi);
      if (!fld) {
        fld = buildDistField(cols, rows, ranked[i].x, ranked[i].y, blockedMe);
        fieldMap.set(ranked[i].fi, fld);
      }
      fields[i] = fld;
    }

    // Precompute pairwise exact BFS distances among topK foods
    const pair = new Int16Array(topK * topK);
    for (let i = 0; i < topK; i++) {
      for (let j = 0; j < topK; j++) {
        pair[i * topK + j] = i === j ? 0 : fields[i][ranked[j].fi];
      }
    }

    let bestVal = -1e9, bestIdx = -1, bestWantSprint = false, secondarySum = 0;
    for (let i = 0; i < topK; i++) {
      const r0 = ranked[i];
      const p0 = r0.evP;
      const v0 = r0.evVal;
      let bestFromI = v0;
      let wantSprintI = r0.evSprint;

      if (topK > 1 && p0 >= 0.30) {
        for (let j = 0; j < topK; j++) {
          if (j === i) continue;
          const d01 = pair[i * topK + j];
          if (d01 >= 9000 || d01 > 34) continue;
          const r1 = ranked[j];
          const arr1 = r0.evArr + d01;
          const borderOk1 = r1.expDepth <= 0 || (arr1 + r1.expDepth + 5 < shrinkTicks);
          if (arr1 <= ticksLeft && borderOk1) {
            const p1 = winProbForMargin(r1.dOpp - arr1, isFFA);
            const v01 = v0 + p1 * FOOD_PTS * gPow(arr1) * r1.mult;
            if (v01 > bestFromI) { bestFromI = v01; wantSprintI = r0.evSprint; }

            if (topK > 2 && p1 >= 0.30) {
              for (let k = 0; k < topK; k++) {
                if (k === i || k === j) continue;
                const d12 = pair[j * topK + k];
                if (d12 >= 9000 || d12 > 28) continue;
                const r2 = ranked[k];
                const arr2 = arr1 + d12;
                const borderOk2 = r2.expDepth <= 0 || (arr2 + r2.expDepth + 5 < shrinkTicks);
                if (arr2 <= ticksLeft && borderOk2) {
                  const p2 = winProbForMargin(r2.dOpp - arr2, isFFA);
                  const v012 = v01 + p2 * FOOD_PTS * gPow(arr2) * r2.mult;
                  if (v012 > bestFromI) { bestFromI = v012; wantSprintI = r0.evSprint; }
                }
              }
            }
          } else if (canSprintTour && !isSurvival && ticksLeft < 180 && arr1 > ticksLeft) {
            // 2-food buzzer sprint: walking misses 2nd apple before 0:00 while 1.5x eats both!
            const totalD = r0.dMe + d01;
            const arr1Spr = Math.ceil(totalD / 1.5);
            if (totalD <= 18 && arr1Spr <= ticksLeft) {
              const p1 = winProbForMargin(r1.dOpp - arr1Spr, isFFA);
              const v01Spr = v0 + p1 * FOOD_PTS * gPow(arr1Spr) * r1.mult - totalD * sprintBurnPts;
              if (v01Spr > bestFromI) { bestFromI = v01Spr; wantSprintI = true; }
            }
          }
        }
      }

      if (bestFromI > bestVal) { bestVal = bestFromI; bestIdx = i; bestWantSprint = wantSprintI; }
      if (r0.margin >= 1) secondarySum += p0 * FOOD_PTS * gPow(r0.dMe) * 0.04;
    }

    const topN = Math.min(topK, 4);
    const topFoods = [];
    for (let i = 0; i < topN; i++) {
      const toNext = new Int16Array(topN);
      for (let j = 0; j < topN; j++) toNext[j] = pair[i * topK + j];
      topFoods.push({
        x: ranked[i].x, y: ranked[i].y,
        field: fields[i],
        toNext,
        dOpp: ranked[i].dOpp,
        drop: ranked[i].drop,
        mult: ranked[i].mult,
        pWin: winProbForMargin(ranked[i].margin, isFFA)
      });
    }

    if (bestIdx < 0) return { bestVal: 0, bestTarget: null, bestDMe: 999, bestDOpp: 999, bestWantSprint: false, topFoods, secondarySum: 0, fieldMap };
    return {
      bestVal,
      bestTarget: foods[ranked[bestIdx].f],
      bestDMe: ranked[bestIdx].dMe,
      bestDOpp: ranked[bestIdx].dOpp,
      bestWantSprint,
      topFoods,
      secondarySum,
      fieldMap
    };
  }

  // Evaluate how severely an opponent's movement space, chokepoint delta, and collapsing-border escape are restricted.
  function evalOppRestriction(cols, rows, players, oppIdx, obstacles, stepMs, bounds, killVal, isSurvival, staticRel, prevOppArea, bm, shrinkDelta, shrinkTicks) {
    const opp = players[oppIdx];
    if (!opp || !opp.alive || opp.invuln > 350) return { score: 0, trapped: false, oppArea: 99, borderPin: false };
    const oh = opp.body[0];
    scratch.ensure(cols * rows);
    const relOpp = buildMultiReleaseGrid(cols, rows, players, oppIdx, obstacles, stepMs, bounds, scratch.relOpp, staticRel);
    const oppTail = opp.body[opp.body.length - 1];
    const oppCap = Math.min(cols * rows, Math.max(opp.body.length * 2 + 12, 84));
    const oppFF = timeAwareFloodFill(cols, rows, oh.x, oh.y, relOpp, oppCap, oppTail.y * cols + oppTail.x, true);
    const oppTailSafe = oppFF.reachedTarget || oppFF.count >= oppCap;

    const oDirs = relDirs(opp.dir);
    let exits = 0, bestExit2 = 0, inwardExits = 0;
    const oppWarnD = (bm && shrinkDelta && shrinkTicks <= 28) ? warnEdgeDepth(oh.x, oh.y, bm, shrinkDelta) : 0;
    for (let k = 0; k < 3; k++) {
      const ex = oh.x + oDirs[k][0], ey = oh.y + oDirs[k][1];
      if (!outOfBounds(ex, ey, cols, rows, bounds) && relOpp[ey * cols + ex] <= 1) {
        exits++;
        if (oppWarnD > 0 && warnEdgeDepth(ex, ey, bm, shrinkDelta) < oppWarnD) inwardExits++;
        let e2 = 0;
        for (let m = 0; m < 4; m++) {
          const e2x = ex + ORTHO[m][0], e2y = ey + ORTHO[m][1];
          if (!outOfBounds(e2x, e2y, cols, rows, bounds) && !(e2x === oh.x && e2y === oh.y) && relOpp[e2y * cols + e2x] <= 2) e2++;
        }
        if (e2 > bestExit2) bestExit2 = e2;
      }
    }

    let s = 0, trapped = false, borderPin = false;
    if (exits === 0 || (oppFF.count < opp.body.length && !oppTailSafe)) {
      s += killVal * 0.94 + Math.max(0, opp.body.length - oppFF.count) * 190;
      trapped = true;
    } else if (exits === 1 && bestExit2 === 0) {
      s += killVal * 0.86;
      trapped = true;
    } else if (oppFF.count < 16 && !oppTailSafe) {
      s += (isSurvival ? 5400 : 1800) + (16 - oppFF.count) * (isSurvival ? 240 : 75);
    } else if (isSurvival && oppFF.count < 44 && !oppTailSafe) {
      s += (44 - oppFF.count) * 72;
    }
    // Chokepoint delta-cut: sealing a corridor that slashes opponent's open area by >= 35%!
    if (!trapped && prevOppArea > 26 && !oppTailSafe && oppFF.count < prevOppArea * 0.65) {
      const cut = prevOppArea - oppFF.count;
      s += Math.min(isSurvival ? 6500 : 2800, cut * (isSurvival ? 115 : 55));
    }
    // Offensive border-pin: opponent is on the collapsing strip and we blocked their inward escape!
    if (oppWarnD > 0 && shrinkTicks <= 24) {
      if (inwardExits === 0 && shrinkTicks <= oppWarnD + 8) {
        s += killVal * (shrinkTicks <= oppWarnD + 4 ? 0.85 : 0.45);
        borderPin = true;
      } else if (inwardExits === 0) {
        s += isSurvival ? 2600 : 900;
        borderPin = true;
      }
    }
    if (!trapped && exits === 1 && !oppTailSafe) {
      s += isSurvival ? 1650 : 620;
    }
    return { score: s, trapped, oppArea: oppFF.count, borderPin };
  }

  // Fast Bellman-calibrated leaf evaluation for 3-5 ply search using exact obstacle-aware 2-food tours,
  // O(1) live opponent distance lookups, mode-specific food utility, and active opponent wall-off squeeze!
  function evalApexLeaf(cols, rows, players, meIdx, threat0Idx, foods, obstacles, obsGrid, stepMs, topFoods, pliesElapsed, timeLeft, oppDangerAll, bounds, modeCtx) {
    const me = players[meIdx];
    const N = players.length;
    const isSurvival = !!(modeCtx && modeCtx.isSurvival);
    const isFFA = modeCtx && typeof modeCtx.isFFA === 'boolean' ? modeCtx.isFFA : (N >= 3);
    const bm = modeCtx ? modeCtx.bm : getLiveBoundsMetrics(cols, rows, bounds);
    const myLoss = multiCrashLoss(me.body.length);
    const deathCost = modeCtx ? modeCtx.deathCost : ((myLoss + 2.5 + (isFFA ? myLoss * 0.4 : 0)) * 2000);
    const foodScale = modeCtx ? modeCtx.foodScale : 1.0;

    const mh = me.body[0];
    const mIdx = mh.y * cols + mh.x;
    const staticRel = modeCtx ? modeCtx.staticRel : null;
    scratch.ensure(cols * rows);
    const relMe = buildMultiReleaseGrid(cols, rows, players, meIdx, obstacles, stepMs, bounds, scratch.relMe, staticRel);
    const myTail = me.body[me.body.length - 1];
    const tailIdx = myTail.y * cols + myTail.x;
    const myCap = Math.min(cols * rows, Math.max(me.body.length * 2 + 16, 90));
    const myFF = me.invuln > 350
      ? { count: myCap, reachedTarget: true }
      : timeAwareFloodFill(cols, rows, mh.x, mh.y, relMe, myCap, tailIdx, true);

    let score = 0;
    const tightArena = isSurvival && bm.area <= 280;
    if (me.invuln <= 350) {
      // Static open-component & tail-reachability check using relMe (0 = strictly open now):
      // IMPORTANT: hitting `staticCap` / `myCap` means wide-open space (NOT unreachable tail!), preventing false tail-leash circling!
      const staticCap = Math.min(cols * rows, Math.max(me.body.length * 2 + 12, 64));
      const staticFF = (isSurvival || me.body.length >= 12)
        ? floodFill(cols, rows, mh.x, mh.y, relMe, staticCap, tailIdx, false, true)
        : myFF;
      const myTailSafe = myFF.reachedTarget || myFF.count >= myCap;
      const staticTailSafe = staticFF.reachedTarget || staticFF.count >= staticCap;
      if (myFF.count < me.body.length && !myTailSafe) {
        score -= deathCost * 0.94 + (me.body.length - myFF.count) * 320;
      } else if (!staticTailSafe && staticFF.count < me.body.length) {
        // Closed static pocket smaller than our own body: lethal coffin in FFA even if time-aware path hopes a tail vacates!
        score -= deathCost * (isSurvival ? 0.90 : 0.86) + (me.body.length - staticFF.count) * 300;
      } else if (!staticTailSafe && staticFF.count < Math.max(me.body.length * 1.25, 14)) {
        score -= deathCost * (isSurvival ? 0.76 : 0.64) + (me.body.length * 1.25 - staticFF.count) * 260;
      } else if (myFF.count < Math.min(me.body.length * 1.35, 34) && !myTailSafe) {
        score -= (isSurvival ? 3200 : 1400) + (34 - myFF.count) * (isSurvival ? 85 : 40);
      } else {
        score += Math.min(staticFF.count, 75) * (tightArena ? 28 : (isSurvival ? 12 : 3))
          + (staticTailSafe ? (tightArena ? 4600 : (isSurvival ? 2200 : 260)) : 0)
          + (myTailSafe ? (tightArena ? 900 : (isSurvival ? 350 : 65)) : 0);
      }
      let exits = 0;
      for (let k = 0; k < 4; k++) {
        const ex = mh.x + ORTHO[k][0], ey = mh.y + ORTHO[k][1];
        if (!outOfBounds(ex, ey, cols, rows, bounds) && relMe[ey * cols + ex] <= 1) exits++;
      }
      if (exits === 0) score -= deathCost * 0.95;
      else if (exits === 1 && staticFF.count < 24 && !staticTailSafe) score -= isSurvival ? 2400 : 320;
      if (modeCtx && modeCtx.shrinkDelta && modeCtx.shrinkTicks < 60) {
        const pinRisk = !!(threat0Idx >= 0 && players[threat0Idx] && players[threat0Idx].alive && manhattan(mh.x, mh.y, players[threat0Idx].body[0].x, players[threat0Idx].body[0].y) <= 6);
        score -= shrinkEdgePenalty(mh.x, mh.y, bm, modeCtx.shrinkDelta, true, Math.max(1, modeCtx.shrinkTicks - pliesElapsed), deathCost, me.dir, pinRisk);
      }
      if (pliesElapsed <= 1 && oppDangerAll && oppDangerAll[mIdx]) {
        score -= isSurvival ? (me.body.length <= 3 ? 24000 : 4200) : 600;
      } else if (N >= 3) {
        if (isSurvival) {
          let close1 = 0;
          for (let pi = 0; pi < N; pi++) {
            if (pi === meIdx || pi === threat0Idx || !players[pi].alive || players[pi].invuln > 350) continue;
            const oh = players[pi].body[0];
            if (manhattan(mh.x, mh.y, oh.x, oh.y) <= 1) close1++;
          }
          if (close1 > 0) score -= close1 * (me.body.length <= 3 ? 6500 : 1450) + (close1 >= 2 ? (close1 - 1) * 750 : 0);
        } else {
          for (let pi = 0; pi < N; pi++) {
            if (pi === meIdx || pi === threat0Idx || !players[pi].alive || players[pi].invuln > 350) continue;
            const oh = players[pi].body[0];
            if (manhattan(mh.x, mh.y, oh.x, oh.y) <= 1) { score -= 420; break; }
          }
        }
      }
    }

    const opp = (threat0Idx >= 0 && players[threat0Idx].alive) ? players[threat0Idx] : null;
    const oIdx = opp ? (opp.body[0].y * cols + opp.body[0].x) : -1;

    // Active opponent wall-off, chamber squeeze, border-pin & parallel wall-pin inside-lane control
    if (opp) {
      const oh = opp.body[0];
      const oppDist = manhattan(mh.x, mh.y, oh.x, oh.y);
      if (opp.invuln <= 350 && oppDist <= (isSurvival ? 15 : 12)) {
        const oppLoss = multiCrashLoss(opp.body.length);
        const killVal = modeCtx ? modeCtx.killReward : ((oppLoss * (isFFA ? 0.9 : 1.0) + 2.5) * 2000);
        const remShrink = (modeCtx && modeCtx.shrinkDelta && modeCtx.shrinkTicks < 999) ? Math.max(1, modeCtx.shrinkTicks - pliesElapsed) : 999;
        const rest = evalOppRestriction(cols, rows, players, threat0Idx, obstacles, stepMs, bounds, killVal, isSurvival, staticRel, modeCtx ? modeCtx.rootOppArea : 0, bm, modeCtx ? modeCtx.shrinkDelta : null, remShrink);
        const huntMult = (isSurvival && opp.body.length <= 4) ? 1.38 : 1.0;
        score += rest.score * huntMult;
        if (!rest.trapped) {
          score += (Math.min(myFF.count, 70) - Math.min(rest.oppArea, 70)) * (isSurvival ? 22 : 5);
        }
        if (me.invuln <= 350 && oppDist <= 6) {
          const dCenterMe = Math.abs(mh.x - bm.cx) + Math.abs(mh.y - bm.cy);
          const dCenterOpp = Math.abs(oh.x - bm.cx) + Math.abs(oh.y - bm.cy);
          const oppEdge = Math.min(oh.x - bm.minX, bm.maxX - oh.x, oh.y - bm.minY, bm.maxY - oh.y);
          const meEdge = Math.min(mh.x - bm.minX, bm.maxX - mh.x, mh.y - bm.minY, bm.maxY - mh.y);
          if (meEdge <= 1 && dCenterOpp + 1 < dCenterMe) {
            score -= (meEdge === 0 ? 1.7 : 1.0) * (isSurvival ? 1600 : 950);
          } else if (oppEdge <= 1 && dCenterMe + 1 < dCenterOpp) {
            // Parallel wall-pin herding: holding the inside lane ahead of an opponent hugging the wall!
            const aheadDot = (mh.x - oh.x) * opp.dir[0] + (mh.y - oh.y) * opp.dir[1];
            const pinScale = (aheadDot >= 0 && oppDist <= 5) ? 2.0 : 1.0;
            const fragMult = (isSurvival && opp.body.length <= 4) || (!isSurvival && modeCtx && modeCtx.trailingLate && modeCtx.oppIsKeyRival) ? 1.35 : 1.0;
            score += (isSurvival ? 420 : 180) * pinScale * fragMult;
          }
        }
      }
    }

    // Bellman-consistent 2-food discounted tour scaled by modeCtx.foodScale (0 when bloated in Survival!)
    if (foodScale > 0) {
      let bestF = 0;
      if (topFoods && topFoods.length && foods.length) {
        const kLen = topFoods.length;
        const aliveMask = [];
        const liveDOpp = [];
        for (let k = 0; k < kLen; k++) {
          const tf = topFoods[k];
          let present = false;
          for (let f = 0; f < foods.length; f++) {
            if (foods[f].x === tf.x && foods[f].y === tf.y) { present = true; break; }
          }
          aliveMask.push(present);
          let dOp = Math.max(0, tf.dOpp - pliesElapsed);
          if (opp) {
            const dThreat = tf.field[oIdx];
            if (!isFFA) dOp = dThreat < 9000 ? dThreat : 99;
            else if (dThreat < 9000 && dThreat < dOp) dOp = dThreat;
          }
          liveDOpp.push(dOp);
        }
        for (let k = 0; k < kLen; k++) {
          if (!aliveMask[k]) continue;
          const tf = topFoods[k];
          const d = tf.field[mIdx];
          const dOp = liveDOpp[k];
          if (d < 9000) {
            const p0 = winProbForMargin(dOp - d, isFFA);
            const v0 = p0 * FOOD_PTS * gPow(d + pliesElapsed) * (tf.mult || (tf.drop ? 1.04 : 1.0));
            let bestPair = v0;
            if (p0 >= 0.30 && tf.toNext) {
              for (let j = 0; j < kLen; j++) {
                if (j === k || !aliveMask[j]) continue;
                const dd = tf.toNext[j];
                if (dd >= 9000 || dd > 28) continue;
                const arr1 = d + dd;
                const tf1 = topFoods[j];
                const p1 = winProbForMargin(liveDOpp[j] - arr1, isFFA);
                const v01 = v0 + p1 * FOOD_PTS * gPow(arr1 + pliesElapsed) * (tf1.mult || (tf1.drop ? 1.04 : 1.0));
                if (v01 > bestPair) bestPair = v01;
              }
            }
            if (bestPair > bestF) bestF = bestPair;
          }
        }
      }
      if (bestF === 0 && foods.length) {
        let bestD = 999;
        for (let f = 0; f < foods.length; f++) {
          const d = manhattan(mh.x, mh.y, foods[f].x, foods[f].y);
          if (d < bestD) bestD = d;
        }
        bestF = 0.6 * FOOD_PTS * gPow(bestD + pliesElapsed);
      }
      score += bestF * foodScale;
    }

    // Center positioning with inner dead-zone so Optimal never orbits a single center pixel when no food is close
    const dCenterLeaf = Math.abs(mh.x - bm.cx) + Math.abs(mh.y - bm.cy);
    const deadZoneLeaf = Math.max(2, Math.min(bm.w, bm.h) * 0.18);
    if (dCenterLeaf > deadZoneLeaf) {
      const centerW = isSurvival ? ((modeCtx && modeCtx.shrinkSoon) ? 16 : (tightArena ? 5 : 2.2)) : 0.8;
      score -= (dCenterLeaf - deadZoneLeaf) * centerW;
    }

    if (!isSurvival && typeof timeLeft === 'number' && timeLeft < 10000) {
      let maxOppLen = 0;
      for (let i = 0; i < N; i++) {
        if (i === meIdx) continue;
        const l = players[i].alive ? players[i].body.length : players[i].nextLength;
        if (l > maxOppLen) maxOppLen = l;
      }
      if (me.body.length >= maxOppLen + 6) score += Math.min(myFF.count, 85) * 14;
    }
    return score;
  }

  // Verify that a move killing the threat doesn't immediately trap `me` in a dead-end pocket next tick.
  function postKillSelfPenalty(cols, rows, nextPlayers, meIdx, obstacles, stepMs, bounds, deathCost, staticRel) {
    const me = nextPlayers[meIdx];
    if (!me || !me.alive || me.invuln > 350) return 0;
    const mh = me.body[0];
    scratch.ensure(cols * rows);
    const relMe = buildMultiReleaseGrid(cols, rows, nextPlayers, meIdx, obstacles, stepMs, bounds, scratch.relMe, staticRel);
    let exits = 0;
    for (let k = 0; k < 4; k++) {
      const ex = mh.x + ORTHO[k][0], ey = mh.y + ORTHO[k][1];
      if (!outOfBounds(ex, ey, cols, rows, bounds) && relMe[ey * cols + ex] <= 1) exits++;
    }
    if (exits === 0) return deathCost * 0.92;
    const myTail = me.body[me.body.length - 1];
    const cap = Math.min(cols * rows, Math.max(me.body.length + 6, 24));
    const ff = timeAwareFloodFill(cols, rows, mh.x, mh.y, relMe, cap, myTail.y * cols + myTail.x, true);
    if (ff.count < me.body.length && !ff.reachedTarget) return deathCost * 0.85;
    return 0;
  }

  // Recursive Alpha-Beta adversarial lookahead (Bellman-discounted per ply, mode-aware!)
  function searchApexTree(cols, rows, players, meIdx, threat0Idx, secIndices, foods, obstacles, obsGrid, stepMs, depth, pliesElapsed, alpha, beta, topFoods, timeLeft, oppDangerAll, bounds, modeCtx) {
    const me = players[meIdx];
    const N = players.length;
    const isSurvival = !!(modeCtx && modeCtx.isSurvival);
    const isFFA = modeCtx && typeof modeCtx.isFFA === 'boolean' ? modeCtx.isFFA : (N >= 3);
    const myLoss = multiCrashLoss(me.body.length);
    const deathCost = modeCtx ? modeCtx.deathCost : ((myLoss + 2.5 + (isFFA ? myLoss * 0.4 : 0)) * 2000);

    if (depth <= 0) {
      return evalApexLeaf(cols, rows, players, meIdx, threat0Idx, foods, obstacles, obsGrid, stepMs, topFoods, pliesElapsed, timeLeft, oppDangerAll, bounds, modeCtx);
    }

    const opp = (threat0Idx >= 0 && players[threat0Idx].alive) ? players[threat0Idx] : null;
    const oppLoss = opp ? multiCrashLoss(opp.body.length) : 2;
    const killReward = modeCtx ? modeCtx.killReward : ((oppLoss * (isFFA ? 0.9 : 1.0) + 2.5) * 2000);
    const disc = gPow(pliesElapsed);
    const eatValMe = isSurvival ? (modeCtx.avoidFood ? modeCtx.eatBonus : FOOD_PTS * modeCtx.foodScale) : FOOD_PTS;
    const eatValOpp = isSurvival
      ? (opp && opp.body.length <= 2 && (modeCtx.suddenDeath || modeCtx.decaySoon) ? 3800
         : (opp && opp.body.length <= 4 ? (modeCtx.suddenDeath ? 2800 : 2100) : (modeCtx.suddenDeath ? 750 : 120)))
      : (isFFA ? (modeCtx && modeCtx.oppIsKeyRival ? 1400 : 550) : 1850);

    const myDirs = relDirs(me.dir);
    const primaryField = (topFoods && topFoods.length) ? topFoods[0].field : null;
    const orderedMy = [];
    for (let i = 0; i < 3; i++) {
      const nx = me.body[0].x + myDirs[i][0], ny = me.body[0].y + myDirs[i][1];
      if (outOfBounds(nx, ny, cols, rows, bounds)) continue;
      const ni = ny * cols + nx;
      let key;
      if (isSurvival && modeCtx.avoidFood) {
        const dOpp = opp ? manhattan(nx, ny, opp.body[0].x, opp.body[0].y) : 10;
        const dC = Math.abs(nx - modeCtx.bm.cx) + Math.abs(ny - modeCtx.bm.cy);
        const atePen = foods.some(f => f.x === nx && f.y === ny) ? 20 : 0;
        key = dOpp * 0.6 + dC * 0.4 + atePen;
      } else {
        const d = (primaryField && primaryField[ni] < 9000) ? primaryField[ni] : 50;
        const ate = foods.some(f => f.x === nx && f.y === ny) ? -60 : 0;
        key = ate + d;
      }
      orderedMy.push({ dir: myDirs[i], key });
    }
    orderedMy.sort((a, b) => a.key - b.key);

    let oppMoves;
    const oppDistNow = opp ? manhattan(me.body[0].x, me.body[0].y, opp.body[0].x, opp.body[0].y) : 99;
    const expandOpp = opp && (depth >= 2 || (oppDistNow <= 5 && modeCtx && modeCtx.aliveCount <= 4));
    if (!opp) {
      oppMoves = [[1, 0]];
    } else if (expandOpp) {
      const dt = stepMs || 100;
      const oDirs = relDirs(opp.dir);
      const legal = [];
      for (let k = 0; k < 3; k++) {
        const ox = opp.body[0].x + oDirs[k][0], oy = opp.body[0].y + oDirs[k][1];
        if (outOfBounds(ox, oy, cols, rows, bounds)) continue;
        if (opp.invuln <= dt) {
          if (obsGrid[oy * cols + ox]) continue;
          let hitBody = false;
          for (let pi = 0; pi < N; pi++) {
            const p = players[pi];
            if (!p.alive || (pi !== threat0Idx && p.invuln > dt)) continue;
            const end = hasDuplicateTail(p.body) ? p.body.length : p.body.length - 1;
            const pb = p.body;
            for (let b = 0; b < end; b++) {
              if (pb[b].x === ox && pb[b].y === oy) { hitBody = true; break; }
            }
            if (hitBody) break;
          }
          if (hitBody) continue;
        }
        const dMe = manhattan(ox, oy, me.body[0].x, me.body[0].y);
        let dF = 99;
        for (let f = 0; f < foods.length; f++) { const dd = manhattan(ox, oy, foods[f].x, foods[f].y); if (dd < dF) dF = dd; }
        legal.push({ dir: oDirs[k], prio: isSurvival ? Math.min(dMe * 0.9, dF) : Math.min(dMe * 1.15, dF) });
      }
      legal.sort((a, b) => a.prio - b.prio);
      // Full 3-move search in close 1v1 (oppDist <= 4) and at depth >= 2 when close or 1v1
      const keep = (oppDistNow <= 4 || (depth >= 2 && (!isFFA || oppDistNow <= 7))) ? 3 : 2;
      oppMoves = legal.length ? legal.slice(0, keep).map(x => x.dir) : [opp.dir];
    } else {
      oppMoves = [predictSmartOppDir(cols, rows, players, threat0Idx, foods, obsGrid, stepMs, null, bounds, modeCtx && modeCtx.shrinkSoon, modeCtx && modeCtx.shrinkDelta)];
    }

    let bestVal = -Infinity;
    for (let i = 0; i < orderedMy.length; i++) {
      const md = orderedMy[i].dir;
      let worstForMove = Infinity;
      let localBeta = beta;

      for (let j = 0; j < oppMoves.length; j++) {
        const sim = simulateApexStep(cols, rows, players, meIdx, threat0Idx, secIndices, md, oppMoves[j], foods, obsGrid, stepMs, bounds);
        const meNextH = !sim.mDead ? sim.nextPlayers[meIdx].body[0] : null;
        const oppNextH = (threat0Idx >= 0 && !sim.oDead && sim.nextPlayers[threat0Idx] && sim.nextPlayers[threat0Idx].alive) ? sim.nextPlayers[threat0Idx].body[0] : null;
        const shrinkAtNext = !!(modeCtx && modeCtx.shrinkDelta && (pliesElapsed + 1) >= modeCtx.shrinkTicks);
        const shrinkKillMe = !!(meNextH && shrinkAtNext && warnEdgeDepth(meNextH.x, meNextH.y, modeCtx.bm, modeCtx.shrinkDelta) > 0);
        const shrinkKillOpp = !!(oppNextH && shrinkAtNext && warnEdgeDepth(oppNextH.x, oppNextH.y, modeCtx.bm, modeCtx.shrinkDelta) > 0);
        let val;
        if (sim.mHeadOn) {
          val = evalHeadOnValue(me, opp, modeCtx, timeLeft).val * disc;
        } else if (sim.mDead || shrinkKillMe) {
          val = -deathCost * disc;
        } else if (sim.oDead || shrinkKillOpp) {
          const selfPen = postKillSelfPenalty(cols, rows, sim.nextPlayers, meIdx, obstacles, stepMs, bounds, deathCost, modeCtx ? modeCtx.staticRel : null);
          val = (killReward + (sim.mAte ? eatValMe : 0) - selfPen) * disc;
        } else {
          const stepGain = ((sim.mAte ? eatValMe : 0) - (sim.oAte ? eatValOpp : 0)) * disc;
          val = stepGain + searchApexTree(
            cols, rows, sim.nextPlayers, meIdx, threat0Idx, secIndices,
            sim.nextFoods, obstacles, obsGrid, stepMs,
            depth - 1, pliesElapsed + 1, alpha - stepGain, localBeta - stepGain,
            topFoods, timeLeft, oppDangerAll, bounds, modeCtx
          );
        }
        if (val < worstForMove) worstForMove = val;
        if (worstForMove < localBeta) localBeta = worstForMove;
        if (localBeta <= alpha) break;
      }

      if (worstForMove > bestVal) bestVal = worstForMove;
      if (bestVal > alpha) alpha = bestVal;
      if (alpha >= beta) break;
    }

    return bestVal === -Infinity ? (-deathCost * disc) : bestVal;
  }

  // =========================================================================
  // APEX OPTIMAL PIPELINE (6 clean single-responsibility stages):
  //   1. analyzeOptimalContext   — standings, key rival, threat selection & mode economics
  //   2. buildOptimalThreatMaps  — 1/2-step danger, FFA convergence, dying loot & Decay denial
  //   3. evalOptimalSafety       — bounded-cap open-space tail-safety, exits, 2-step tunnels & splits
  //   4. searchOptimalClash      — 3–5 ply Alpha-Beta Minimax (exact ply-0 sub-tick freeze & shrinkKillOpp)
  //   5. searchOptimalStrategic  — root-fixed Bellman 3-food tour + time-aware Voronoi + chokepoint squeeze
  //   6. decideOptimalSprint     — exact marginal 1.5x sprint calculus
  // =========================================================================

  function analyzeOptimalContext(state, meIdx) {
    const { cols, rows, players, foods, timeLeft, obstacles, stepMs, bounds, shrinkSoon, shrinkDelta, shrinkLeft, decaySoon, decayLeft, decayInterval, decayAmount, suddenDeath, mode, stepping } = state;
    const dt = stepMs || 100;
    const sprintMinLen = state.sprintMinLen || 4;
    const sprintBurnSteps = state.sprintBurnSteps || 8;
    const shrinkTicks = (shrinkDelta && typeof shrinkLeft === 'number' && shrinkLeft > 0) ? Math.ceil(shrinkLeft / dt) : (shrinkSoon ? 10 : 999);
    const shrinkActive = !!(shrinkDelta && shrinkTicks < 999);
    const decayTicks = (typeof decayLeft === 'number' && decayLeft > 0) ? Math.ceil(decayLeft / dt) : 0;
    const me = players[meIdx];
    const N = players.length;
    const isSurvival = mode === 'survival';
    const livingN = isSurvival ? players.reduce((a, p) => a + (p.eliminated ? 0 : 1), 0) : N;
    const isFFA = livingN >= 3;
    const tLeftNum = typeof timeLeft === 'number' ? timeLeft : 999999;
    const ticksLeft = !isSurvival ? Math.max(1, Math.floor(tLeftNum / dt)) : 999999;
    const bm = getLiveBoundsMetrics(cols, rows, bounds);
    const hx = me.body[0].x, hy = me.body[0].y;
    const nCells = cols * rows;
    scratch.ensure(nCells);
    const staticRel = buildStaticReleaseGrid(cols, rows, obstacles, bounds, scratch.staticRel);
    const obsGrid = scratch.obsGrid;
    obsGrid.fill(0, 0, nCells);
    stampBounds(obsGrid, cols, rows, bounds, 1);
    stampObstacles(obsGrid, cols, rows, obstacles);

    const opps = [];
    let oppMinLen = 999, oppMaxLen = 0, bestOppLen = 0, keyRivalIdx = -1;
    for (let i = 0; i < N; i++) {
      if (i === meIdx) continue;
      if (isSurvival && players[i].eliminated) continue;
      const effLen = players[i].alive ? players[i].body.length : (players[i].nextLength || 2);
      if (effLen > bestOppLen) { bestOppLen = effLen; keyRivalIdx = i; }
      if (!players[i].alive) continue;
      const d = manhattan(hx, hy, players[i].body[0].x, players[i].body[0].y);
      const l = players[i].body.length;
      if (l < oppMinLen) oppMinLen = l;
      if (l > oppMaxLen) oppMaxLen = l;
      opps.push({ idx: i, dist: d, invuln: players[i].invuln });
    }
    if (oppMinLen === 999) oppMinLen = 0;
    opps.sort((a, b) => a.dist - b.dist);

    const survFood = isSurvival
      ? evalSurvivalFoodProfile(me.body.length, bm.area, decayInterval || 0, decayAmount || 1, decaySoon, !!suddenDeath, oppMinLen, oppMaxLen, decayTicks)
      : { safeLen: 999, foodScale: 1.0, eatBonus: 0, avoidFood: false, urgent: false };

    let threat0Idx = opps.length ? opps[0].idx : -1;
    let threatDist = opps.length ? opps[0].dist : 999;
    if (!isSurvival && isFFA && keyRivalIdx >= 0 && keyRivalIdx !== threat0Idx && players[keyRivalIdx].alive) {
      const krDist = manhattan(hx, hy, players[keyRivalIdx].body[0].x, players[keyRivalIdx].body[0].y);
      if (krDist <= 9 && krDist <= threatDist + 2) { threat0Idx = keyRivalIdx; threatDist = krDist; }
    }
    const secLimit = opps.length >= 4 ? 3 : 2;
    const secIndices = [];
    for (let k = 0; k < opps.length && secIndices.length < secLimit; k++) {
      const oi = opps[k].idx;
      if (oi === threat0Idx) continue;
      if (opps[k].dist <= (secIndices.length >= 2 ? 6 : 8) || (!isSurvival && oi === keyRivalIdx && opps[k].dist <= 12)) secIndices.push(oi);
    }

    const threat0 = threat0Idx >= 0 ? players[threat0Idx] : null;
    const aliveN = opps.length + 1;
    let bestOtherOppLen = 0;
    for (let i = 0; i < N; i++) {
      if (i === meIdx || i === threat0Idx) continue;
      if (isSurvival && players[i].eliminated) continue;
      const l = players[i].alive ? players[i].body.length : (players[i].nextLength || 2);
      if (l > bestOtherOppLen) bestOtherOppLen = l;
    }

    const leadMargin = me.body.length - bestOppLen;
    const oppIsKeyRival = !isFFA || (threat0Idx >= 0 && (threat0Idx === keyRivalIdx || (threat0 && threat0.body.length >= bestOppLen - 4)));
    const uncatchableLead = !isSurvival && tLeftNum <= 12000 && leadMargin >= Math.max(6, Math.ceil(tLeftNum / 2200) * 2 + 2);
    const leadingLate = !isSurvival && tLeftNum <= 15000 && leadMargin >= 4;
    const trailingLate = !isSurvival && tLeftNum <= 18000 && leadMargin <= 0;

    let rootOppArea = 0;
    if (threat0 && threat0.alive && threat0.invuln <= 350 && threatDist <= (isSurvival ? 16 : 14)) {
      const relOpp0 = buildMultiReleaseGrid(cols, rows, players, threat0Idx, obstacles, dt, bounds, scratch.relOpp, staticRel);
      const oTail0 = threat0.body[threat0.body.length - 1];
      const oCap0 = Math.min(nCells, Math.max(threat0.body.length * 2 + 12, 84));
      rootOppArea = timeAwareFloodFill(cols, rows, threat0.body[0].x, threat0.body[0].y, relOpp0, oCap0, oTail0.y * cols + oTail0.x, true).count;
    }

    const myLoss = multiCrashLoss(me.body.length);
    const oppLoss = threat0 ? multiCrashLoss(threat0.body.length) : 2;
    let deathCost, killReward;
    if (isSurvival) {
      const myLen = me.body.length;
      const oppLen = threat0 ? threat0.body.length : 8;
      // Survival: self-preservation ALWAYS outweighs speculative kills, especially in 3+ snake FFA brawls!
      const ffaDeathMult = livingN >= 4 ? 1.38 : (livingN === 3 ? 1.20 : 1.05);
      const ffaKillMult = livingN >= 4 ? 0.45 : (livingN === 3 ? 0.65 : 0.88);
      const baseDeath = myLen <= 3 ? 115000 : (myLen <= 7 ? 56000 : (myLen <= 15 ? 38000 : 30000));
      const baseKill = oppLen <= 3 ? 30000 : (oppLen <= 7 ? 20000 : (14000 + Math.min(6000, Math.floor(oppLen / 2) * 260)));
      deathCost = baseDeath * ffaDeathMult;
      killReward = baseKill * ffaKillMult;
    } else {
      // Timed: dying loses 3s of respawn + 20% length + drops food -> weight survival ~2.2-2.8x above chasing kills!
      const baseD = (myLoss + 5.5 + (isFFA ? myLoss * 0.5 : 0)) * 2400;
      const baseK = (oppLoss * (isFFA ? 0.65 : 0.85) + 1.5) * 1600;
      const dMult = uncatchableLead ? 3.2 : (leadingLate ? 2.4 : (tLeftNum <= 10000 && leadMargin <= -6 ? 0.85 : 1.0));
      const kMult = isFFA ? (oppIsKeyRival ? (trailingLate ? 1.45 : 0.95) : 0.48) : (trailingLate ? 1.50 : 0.92);
      deathCost = baseD * dMult;
      killReward = baseK * kMult;
    }

    const modeCtx = {
      isSurvival, isFFA, livingN, bm, shrinkSoon: !!shrinkSoon, shrinkDelta: shrinkDelta || null, shrinkTicks,
      decaySoon: !!decaySoon, decayTicks, suddenDeath: !!suddenDeath, aliveCount: aliveN, staticRel,
      leadMargin, bestOtherOppLen, oppIsKeyRival, leadingLate, trailingLate, rootOppArea,
      deathCost, killReward,
      foodScale: survFood.foodScale, eatBonus: survFood.eatBonus, avoidFood: survFood.avoidFood, urgent: survFood.urgent
    };

    const myLenNow = me.body.length;
    const burnNearFloor = isSurvival && (myLenNow <= 4 || (myLenNow === 8 && (me.sprintBurn || 0) >= sprintBurnSteps - 2) || (myLenNow === 16 && bm.area >= 220 && (me.sprintBurn || 0) >= sprintBurnSteps - 2));
    const eatValMe = isSurvival ? (modeCtx.avoidFood ? modeCtx.eatBonus : FOOD_PTS * modeCtx.foodScale) : (trailingLate ? FOOD_PTS * 1.35 : FOOD_PTS);
    const eatValOpp = isSurvival
      ? (threat0 && threat0.body.length <= 2 && (suddenDeath || decaySoon) ? 3800
         : (threat0 && threat0.body.length <= 4 ? (suddenDeath ? 2800 : 2100) : (suddenDeath ? 750 : 120)))
      : (isFFA ? (oppIsKeyRival ? 1400 : 550) : 1850);

    return {
      cols, rows, nCells, players, foods, obstacles, bounds, stepping, timeLeft, tLeftNum, ticksLeft,
      dt, sprintMinLen, sprintBurnSteps, shrinkSoon: !!shrinkSoon, shrinkDelta: shrinkDelta || null, shrinkTicks, shrinkActive,
      decaySoon: !!decaySoon, decayTicks, decayInterval: decayInterval || 0, suddenDeath: !!suddenDeath,
      meIdx, me, hx, hy, myLenNow, myDirs: relDirs(me.dir), N, aliveN, livingN, isSurvival, isFFA, bm,
      staticRel, obsGrid, opps, oppMinLen, oppMaxLen, keyRivalIdx, threat0Idx, threat0, threatDist, secIndices,
      survFood, leadMargin, oppIsKeyRival, uncatchableLead, leadingLate, trailingLate, rootOppArea,
      deathCost, killReward, eatValMe, eatValOpp, burnNearFloor, modeCtx
    };
  }

  function buildOptimalThreatMaps(ctx, blockedOpp) {
    const { cols, rows, nCells, players, meIdx, me, hx, hy, N, aliveN, isSurvival, isFFA, bounds, dt, sprintMinLen, opps, foods, decaySoon, decayInterval, decayTicks, suddenDeath, survFood } = ctx;

    const oppDangerAll = scratch.oppDangerAll;
    oppDangerAll.fill(0, 0, nCells);
    // Enable multi-snake head-convergence tracking in ALL FFA modes (both Timed and Survival!)
    const oppConverge = (isFFA && me.invuln <= dt * 2) ? scratch.oppConverge : null;
    if (oppConverge) oppConverge.fill(0, 0, nCells);
    if (me.invuln <= dt * 2) {
      for (let i = 0; i < N; i++) {
        if (i === meIdx || !players[i].alive) continue;
        const p = players[i];
        // Expiring-shield opponent (0 < invuln <= 3 ticks): mark body as approaching hazard so it never materializes on our nose!
        if (p.invuln > dt * 2) {
          if (p.invuln <= dt * 4) {
            for (let b = 0; b < p.body.length; b++) {
              const bc = p.body[b];
              if (bc.x >= 0 && bc.x < cols && bc.y >= 0 && bc.y < rows) {
                const bIdx = bc.y * cols + bc.x;
                if (oppDangerAll[bIdx] < 1) oppDangerAll[bIdx] = 1;
              }
            }
          }
          continue;
        }
        const ohx = p.body[0].x, ohy = p.body[0].y;
        const oc = relDirs(p.dir);
        const fastOpp = !!(p.sprinting || (p.body.length >= sprintMinLen && manhattan(hx, hy, ohx, ohy) <= 5 && (p.movePhase || 0) >= 3));
        for (let k = 0; k < 3; k++) {
          const ox = ohx + oc[k][0], oy = ohy + oc[k][1];
          if (ox < 0 || ox >= cols || oy < 0 || oy >= rows) continue;
          const idx = oy * cols + ox;
          if (oppDangerAll[idx] < 2) oppDangerAll[idx] = 2;
          if (oppConverge && oppConverge[idx] < 255) oppConverge[idx]++;
          if (fastOpp && !blockedOpp[idx]) {
            const ox2 = ox + oc[k][0], oy2 = oy + oc[k][1];
            if (ox2 >= 0 && ox2 < cols && oy2 >= 0 && oy2 < rows && !blockedOpp[oy2 * cols + ox2]) {
              const idx2 = oy2 * cols + ox2;
              if (oppDangerAll[idx2] < 1) oppDangerAll[idx2] = 1;
            }
          }
        }
      }
    }

    const dyingTargets = [];
    if (N >= 3 && aliveN >= 3 && !(isSurvival && suddenDeath) && !survFood.avoidFood) {
      for (let k = 0; k < opps.length; k++) {
        const od = opps[k].dist;
        if (od < 3 || od > 14) continue;
        const op = players[opps[k].idx];
        if (op.invuln > dt * 2) continue;
        const oh = op.body[0];
        let w = 0;
        if (isSurvival && decaySoon && op.body.length <= 2) w = 1.0;
        else {
          const oc = relDirs(op.dir);
          let openExits = 0, exitX = -1, exitY = -1;
          for (let m = 0; m < 3; m++) {
            const ex = oh.x + oc[m][0], ey = oh.y + oc[m][1];
            if (!outOfBounds(ex, ey, cols, rows, bounds) && !blockedOpp[ey * cols + ex]) { openExits++; exitX = ex; exitY = ey; }
          }
          if (openExits === 0) {
            w = isSurvival ? 0.95 : Math.min(1.35, 0.75 + multiCrashLoss(op.body.length) * 0.08);
          } else if (openExits === 1 && op.body.length >= 6) {
            const oTail = op.body[op.body.length - 1];
            const offCap = op.body.length + 2;
            const off = floodFill(cols, rows, exitX, exitY, blockedOpp, offCap, oTail.y * cols + oTail.x, false, false);
            if (!off.reachedTarget && off.count < op.body.length) {
              w = isSurvival ? 0.72 : Math.min(1.05, 0.55 + multiCrashLoss(op.body.length) * 0.06);
            }
          }
        }
        if (w > 0) dyingTargets.push({ x: oh.x, y: oh.y, w });
      }
    }

    let denyMap = null;
    const activeDecayPressure = isSurvival && (decaySoon || suddenDeath || (decayInterval > 0 && decayInterval <= 7500) || (decayTicks > 0 && decayTicks <= 42));
    if (activeDecayPressure && foods.length) {
      for (let i = 0; i < N; i++) {
        if (i === meIdx || !players[i].alive) continue;
        const oLen = players[i].body.length;
        if (oLen > 5 || (oLen > 3 && !suddenDeath && !(decayInterval > 0 && decayInterval <= 7500))) continue;
        const oh = players[i].body[0];
        let bestF = null, bestD = 9999;
        for (let f = 0; f < foods.length; f++) {
          const d = manhattan(oh.x, oh.y, foods[f].x, foods[f].y);
          if (d < bestD) { bestD = d; bestF = foods[f]; }
        }
        if (bestF) {
          if (!denyMap) denyMap = new Map();
          const fi = bestF.y * cols + bestF.x;
          const mult = oLen <= 2 ? 2.6 : (oLen === 3 ? 1.9 : 1.35);
          if (!denyMap.has(fi) || mult > denyMap.get(fi)) denyMap.set(fi, mult);
        }
      }
    }

    return { oppDangerAll, oppConverge, dyingTargets, denyMap };
  }

  // Unified safety profile for a post-step candidate (open-space bounded-cap tail-safety, 2-step tunnel guard, chamber split & exit plug)
  function evalOptimalSafety(ctx, nextMe, nx, ny, md, relMe, nextLethal, curStaticCount, ateNow, tightArena) {
    const { cols, rows, nCells, bounds, isSurvival, deathCost, modeCtx, uncatchableLead, threat0, dt } = ctx;
    const myTail = nextMe.body[nextMe.body.length - 1];
    const tailIdx = myTail.y * cols + myTail.x;
    const cap = Math.min(nCells, Math.max(nextMe.body.length * 2 + 24, 140));
    const myFF = timeAwareFloodFill(cols, rows, nx, ny, relMe, cap, tailIdx, true);
    const staticFF = (isSurvival || nextMe.body.length >= 10)
      ? floodFill(cols, rows, nx, ny, relMe, cap, tailIdx, false, true)
      : myFF;
    const myTailSafe = myFF.reachedTarget || myFF.count >= cap;
    const staticTailSafe = staticFF.reachedTarget || staticFF.count >= cap;

    const nextDirs = relDirs(md);
    let exits = 0, bestExit2 = 0, maxFollowStatic = 0, singleExitX = -1, singleExitY = -1;
    const needTunnelCheck = !staticTailSafe && staticFF.count < nextMe.body.length * 1.65;
    for (let k = 0; k < 3; k++) {
      const ex = nx + nextDirs[k][0], ey = ny + nextDirs[k][1];
      if (!outOfBounds(ex, ey, cols, rows, bounds) && relMe[ey * cols + ex] <= 1) {
        exits++;
        singleExitX = ex; singleExitY = ey;
        let e2 = 0;
        for (let m = 0; m < 4; m++) {
          const e2x = ex + ORTHO[m][0], e2y = ey + ORTHO[m][1];
          if (!outOfBounds(e2x, e2y, cols, rows, bounds) && !(e2x === nx && e2y === ny) && relMe[e2y * cols + e2x] <= 2) e2++;
        }
        if (e2 > bestExit2) bestExit2 = e2;
        if (needTunnelCheck && e2 > 0) {
          const ff2Cap = nextMe.body.length + 8;
          const ff2 = floodFill(cols, rows, ex, ey, nextLethal, ff2Cap, tailIdx, false, false);
          const eff2 = (ff2.reachedTarget || ff2.count >= ff2Cap) ? (nextMe.body.length + 12) : ff2.count;
          if (eff2 > maxFollowStatic) maxFollowStatic = eff2;
        }
      }
    }

    let score = 0;
    if (myFF.count < nextMe.body.length && !myTailSafe) {
      score -= deathCost * 0.96 + (nextMe.body.length - myFF.count) * 320;
    } else if (!staticTailSafe && staticFF.count < nextMe.body.length) {
      // Never voluntarily dive into a static pocket smaller than own body without tail escape!
      score -= deathCost * (isSurvival ? 0.90 : 0.86) + (nextMe.body.length - staticFF.count) * 300;
    } else if (!staticTailSafe && staticFF.count < Math.max(nextMe.body.length * 1.25, 14)) {
      score -= deathCost * (isSurvival ? 0.78 : 0.65) + (nextMe.body.length * 1.25 - staticFF.count) * 280;
    } else if (needTunnelCheck && maxFollowStatic < nextMe.body.length) {
      score -= deathCost * (isSurvival ? 0.68 : 0.54) + (nextMe.body.length - maxFollowStatic) * 240;
    } else if (myFF.count < Math.min(nextMe.body.length * 1.35, 36) && !myTailSafe) {
      score -= (isSurvival ? 2800 : 1200) + (36 - myFF.count) * (isSurvival ? 70 : 30);
    } else {
      score += (staticTailSafe ? (tightArena || modeCtx.avoidFood || uncatchableLead ? 5400 : (isSurvival ? 2600 : 260)) : 0)
        + (myTailSafe ? (tightArena ? 950 : (isSurvival ? 380 : 75)) : 0)
        + (isSurvival || uncatchableLead ? Math.min(staticFF.count, 90) * (tightArena || modeCtx.avoidFood ? 34 : 11) : 0);
    }
    if (!staticTailSafe && curStaticCount >= 20 && staticFF.count < curStaticCount * 0.65) {
      score -= (curStaticCount - staticFF.count) * (isSurvival ? 190 : 95);
    }
    if (tightArena && ateNow && !staticTailSafe && staticFF.count < nextMe.body.length * 1.45) {
      score -= deathCost * 0.65;
    }
    if (exits === 0) score -= deathCost;
    else if (exits === 1 && bestExit2 === 0) score -= deathCost * 0.92;
    else if (exits === 1 && staticFF.count < Math.max(24, nextMe.body.length * 1.15) && !staticTailSafe) score -= isSurvival ? 2400 : 650;
    if (exits === 1 && singleExitX >= 0 && !staticTailSafe && threat0 && threat0.alive && threat0.invuln <= dt * 2) {
      const dOppExit = manhattan(threat0.body[0].x, threat0.body[0].y, singleExitX, singleExitY);
      if (dOppExit <= 4 && staticFF.count < nextMe.body.length * 2.2) {
        score -= (5 - dOppExit) * (isSurvival ? 1200 : 650);
      }
    }
    // Gentle compactness / wall-body-hugging tie-break when long & tight (avoids slicing open chambers into Swiss cheese)
    let adjSolid = 0;
    if (nextMe.body.length >= 22 && (tightArena || modeCtx.avoidFood || uncatchableLead)) {
      for (let k = 0; k < 4; k++) {
        const ax = nx + ORTHO[k][0], ay = ny + ORTHO[k][1];
        if (outOfBounds(ax, ay, cols, rows, bounds) || nextLethal[ay * cols + ax]) adjSolid++;
      }
      if (staticTailSafe) score += adjSolid * 18;
    }
    return { score, area: myFF.count, staticArea: staticFF.count, staticTailSafe };
  }

  // Stage 4: Close-range 3–5 ply simultaneous Alpha-Beta Minimax (exact ply-0 sub-tick freeze & shrinkKillOpp)
  function searchOptimalClash(ctx, maps, lethalMe, rootTour) {
    const { cols, rows, players, meIdx, me, hx, hy, myDirs, foods, obstacles, obsGrid, bounds, stepping, dt, timeLeft,
      isSurvival, isFFA, aliveN, bm, shrinkActive, shrinkDelta, shrinkTicks, threat0Idx, threat0, threatDist, secIndices,
      deathCost, killReward, eatValMe, eatValOpp, staticRel, modeCtx } = ctx;
    const { oppDangerAll } = maps;
    const deepDist = isSurvival ? 5 : 4;
    const searchDepth = (aliveN <= 2 && threatDist <= deepDist) ? 4 : ((aliveN <= 4 && threatDist <= deepDist) ? 3 : 2);

    // If threat0 is NOT stepping on this sub-tick, it is physically frozen on ply 0 (single exact branch!)
    const threatFrozenPly0 = !!(stepping && !stepping[threat0Idx]);
    let oppPool;
    if (threatFrozenPly0) {
      oppPool = [threat0.dir];
    } else {
      const lethalThreat = buildMultiLethal(cols, rows, players, threat0Idx, false, obstacles, bounds, scratch.lethalThreat);
      const oDirs = relDirs(threat0.dir);
      const oppLegal = oDirs.filter(od => {
        const ox = threat0.body[0].x + od[0], oy = threat0.body[0].y + od[1];
        return !outOfBounds(ox, oy, cols, rows, bounds) && !lethalThreat[oy * cols + ox];
      });
      oppPool = oppLegal.length ? oppLegal : [threat0.dir];
    }

    let bestMove = null;
    let alpha = -Infinity;
    const curWarnDepthC = shrinkActive ? warnEdgeDepth(hx, hy, bm, shrinkDelta) : 0;
    const headOnEval0 = evalHeadOnValue(me, threat0, modeCtx, timeLeft);
    const rootCapC = Math.min(cols * rows, Math.max(me.body.length * 2 + 16, 110));
    const curStaticC = floodFill(cols, rows, hx, hy, lethalMe, rootCapC, -1, false, true).count;
    const myTailC = me.body[me.body.length - 1];
    const tailIdxC = myTailC.y * cols + myTailC.x;

    for (let i = 0; i < 3; i++) {
      const md = myDirs[i];
      const nx = hx + md[0], ny = hy + md[1];
      if (outOfBounds(nx, ny, cols, rows, bounds) || lethalMe[ny * cols + nx]) continue;
      // Compute root static space & tail safety (accounting for eat tail-hold & safe onward exits!)
      const niC = ny * cols + nx;
      const ateC = foods.some(f => f.x === nx && f.y === ny);
      const savedNC = lethalMe[niC];
      const savedTC = lethalMe[tailIdxC];
      lethalMe[niC] = 1;
      if (ateC) lethalMe[tailIdxC] = 1;
      let safeExitsC = 0;
      for (let k = 0; k < 4; k++) {
        const ex = nx + ORTHO[k][0], ey = ny + ORTHO[k][1];
        if ((ex === hx && ey === hy) || outOfBounds(ex, ey, cols, rows, bounds)) continue;
        const ei = ey * cols + ex;
        if (!lethalMe[ei] && oppDangerAll[ei] < 2) safeExitsC++;
      }
      const rootFF = floodFill(cols, rows, nx, ny, lethalMe, rootCapC, ateC ? -1 : tailIdxC, false, true);
      lethalMe[niC] = savedNC;
      lethalMe[tailIdxC] = savedTC;
      const rootStaticArea = rootFF.count;
      const rootStaticTailSafe = rootFF.reachedTarget || rootStaticArea >= rootCapC;
      const rootCoffinPen = (safeExitsC === 0 && !rootStaticTailSafe)
        ? (deathCost * 0.78)
        : ((!rootStaticTailSafe && rootStaticArea < me.body.length)
          ? (deathCost * 0.65 + (me.body.length - rootStaticArea) * 240)
          : ((!rootStaticTailSafe && curStaticC >= 24 && rootStaticArea < curStaticC * 0.55) ? (curStaticC - rootStaticArea) * 110 : 0));

      const shrinkKill1 = !!(shrinkActive && shrinkTicks <= 1 && warnEdgeDepth(nx, ny, bm, shrinkDelta) > 0);
      const shrinkStepPen = shrinkActive && shrinkTicks <= 60
        ? (shrinkEdgePenalty(nx, ny, bm, shrinkDelta, true, shrinkTicks, deathCost, md, threatDist <= 6)
           - (curWarnDepthC > 0 && shrinkTicks <= curWarnDepthC + 9 && warnEdgeDepth(nx, ny, bm, shrinkDelta) < curWarnDepthC ? 4500 : 0))
        : 0;
      const closeHeadRiskPen = (isSurvival && threatDist <= 3 && oppDangerAll[ny * cols + nx] >= 2 && headOnEval0.val < 0) ? 1800 : 0;

      // Full-roster secondary-opponent root safety in 3–12 snake FFA (1-step heads, 2-step forward pincers & convergence!)
      let secDangerPen = 0;
      if (isFFA && me.invuln <= dt * 2) {
        for (let pi = 0; pi < players.length; pi++) {
          if (pi === meIdx || pi === threat0Idx) continue;
          const sp = players[pi];
          if (!sp || !sp.alive || sp.invuln > dt * 2) continue;
          const sh = sp.body[0];
          const sd = manhattan(nx, ny, sh.x, sh.y);
          if (sd === 1) {
            secDangerPen += isSurvival ? (me.body.length <= 3 ? 22000 : 5400) : 3400;
          } else if (sd === 2) {
            const fwdHit = (nx === sh.x + sp.dir[0] * 2 && ny === sh.y + sp.dir[1] * 2);
            if (sp.sprinting) secDangerPen += isSurvival ? 2800 : 1800;
            else if (fwdHit) secDangerPen += isSurvival ? 1200 : 750;
          }
        }
        if (maps.oppConverge && maps.oppConverge[ny * cols + nx] >= 2) {
          secDangerPen += (maps.oppConverge[ny * cols + nx] - 1) * (isSurvival ? 2400 : 1500);
        }
      }

      let worstVal = Infinity, avgSum = 0, killLine = false, borderPinKill = false;
      for (let j = 0; j < oppPool.length; j++) {
        const sim1 = simulateApexStep(cols, rows, players, meIdx, threat0Idx, secIndices, md, oppPool[j], foods, obsGrid, dt, bounds, stepping);
        const oppNextH1 = (!sim1.oDead && sim1.nextPlayers[threat0Idx] && sim1.nextPlayers[threat0Idx].alive) ? sim1.nextPlayers[threat0Idx].body[0] : null;
        const shrinkKillOpp1 = !!(oppNextH1 && shrinkActive && shrinkTicks <= 1 && warnEdgeDepth(oppNextH1.x, oppNextH1.y, bm, shrinkDelta) > 0);
        let val;
        if (sim1.mHeadOn) {
          val = headOnEval0.val - secDangerPen;
          if (headOnEval0.killLine && secDangerPen === 0) killLine = true;
        } else if (sim1.mDead || shrinkKill1) {
          val = -deathCost;
        } else if (sim1.oDead || shrinkKillOpp1) {
          const selfPen = postKillSelfPenalty(cols, rows, sim1.nextPlayers, meIdx, obstacles, dt, bounds, deathCost, staticRel);
          val = killReward + (sim1.mAte ? eatValMe : 0) - selfPen - shrinkStepPen - secDangerPen - rootCoffinPen;
          if (selfPen === 0 && !shrinkKill1 && secDangerPen === 0 && rootCoffinPen === 0) {
            killLine = true;
            if (shrinkKillOpp1) borderPinKill = true;
          }
        } else {
          const stepGain = (sim1.mAte ? eatValMe : 0) - (sim1.oAte ? eatValOpp : 0) - shrinkStepPen - closeHeadRiskPen - secDangerPen - rootCoffinPen;
          val = stepGain + searchApexTree(
            cols, rows, sim1.nextPlayers, meIdx, threat0Idx, secIndices,
            sim1.nextFoods, obstacles, obsGrid, dt,
            searchDepth, 1, alpha - stepGain, Infinity,
            rootTour.topFoods, timeLeft, oppDangerAll, bounds, modeCtx
          );
        }
        if (val < worstVal) worstVal = val;
        avgSum += val;
      }

      const avgVal = avgSum / oppPool.length;
      const moveScore = worstVal <= -1000 ? worstVal : (worstVal * 0.92 + avgVal * 0.08);
      if (!bestMove || moveScore > bestMove.score) {
        const fldG = rootTour.bestTarget ? rootTour.fieldMap.get(rootTour.bestTarget.y * cols + rootTour.bestTarget.x) : null;
        const dGoalStep = (fldG && fldG[ny * cols + nx] < 9000) ? (fldG[ny * cols + nx] + 1) : rootTour.bestDMe;
        bestMove = {
          dir: md, score: moveScore, worstVal, nx, ny, killLine, borderPin: borderPinKill,
          area: rootStaticArea, staticArea: rootStaticArea, staticTailSafe: rootStaticTailSafe,
          dMeGoal: dGoalStep, dOppGoal: rootTour.bestDOpp, wantSprint: rootTour.bestWantSprint
        };
        if (worstVal > alpha) alpha = worstVal;
      }
    }

    const intent = (bestMove && bestMove.borderPin) ? 'Border pin'
      : ((bestMove && bestMove.killLine) ? 'Cut-off kill'
      : (isSurvival && modeCtx.avoidFood ? 'Wall-off trap' : ((searchDepth + 1) + '-ply Minimax')));
    return { bestMove, intent };
  }

  // Stage 5: Strategic routing (root-fixed Bellman 3-food tour + time-aware Voronoi + chokepoint squeeze + food-guarding)
  function searchOptimalStrategic(ctx, maps, lethalMe, rootTour, tourOpts) {
    const { cols, rows, nCells, players, meIdx, me, hx, hy, myDirs, foods, obstacles, obsGrid, bounds, stepping, dt,
      N, livingN, isSurvival, isFFA, bm, shrinkSoon, shrinkDelta, shrinkTicks, shrinkActive,
      threat0Idx, threat0, threatDist, secIndices, oppMinLen, oppIsKeyRival, uncatchableLead, leadMargin, tLeftNum,
      deathCost, killReward, staticRel, rootOppArea, modeCtx } = ctx;
    const { oppDangerAll, oppConverge, dyingTargets, denyMap } = maps;

    const threatLikely = threat0Idx >= 0 ? predictSmartOppDir(cols, rows, players, threat0Idx, foods, obsGrid, dt, rootTour.fieldMap, bounds, shrinkSoon, shrinkDelta) : [1, 0];
    const terrNorm = 900 / Math.max(400, cols * rows);
    const endgameLead = uncatchableLead || (!isSurvival && tLeftNum < 10000 && leadMargin >= 6);
    const endgameTrail = !isSurvival && tLeftNum < 20000 && leadMargin <= 0;
    const tightArena = isSurvival && bm.area <= 280;
    const curWarnDepth = shrinkActive ? warnEdgeDepth(hx, hy, bm, shrinkDelta) : 0;
    const curStaticCap = Math.min(nCells, Math.max(me.body.length * 2 + 24, 140));
    const curStaticCount = (isSurvival || me.body.length >= 10)
      ? floodFill(cols, rows, hx, hy, lethalMe, curStaticCap, -1, false, true).count
      : curStaticCap;

    // Bellman consistency: lock routing weights at root so eating the last apple never jumps terrW/centerW/huntW!
    const rootAllLost = rootTour.topFoods.length > 0 && rootTour.topFoods[0].pWin < 0.35;
    const rootHasWinnableFood = !modeCtx.avoidFood && !!rootTour.bestTarget && !rootAllLost && rootTour.bestDMe < 9000 && (!isSurvival || modeCtx.foodScale > 0);
    const centerDeadZone = Math.max(3, Math.min(bm.w, bm.h) * 0.22);

    let bestMove = null;
    for (let i = 0; i < 3; i++) {
      const md = myDirs[i];
      const nx = hx + md[0], ny = hy + md[1];
      if (outOfBounds(nx, ny, cols, rows, bounds) || lethalMe[ny * cols + nx]) continue;

      const sim = simulateApexStep(cols, rows, players, meIdx, threat0Idx, secIndices, md, threatLikely, foods, obsGrid, dt, bounds, stepping);
      if (sim.mDead) {
        const riskyScore = -deathCost * 1.15;
        if (!bestMove || riskyScore > bestMove.score) {
          bestMove = { dir: md, score: riskyScore, nx, ny, area: 0, target: null, squeezing: false, borderPin: false, lootStage: false, wantSprint: false };
        }
        continue;
      }

      const nextMe = sim.nextPlayers[meIdx];
      const nextLethal = buildMultiLethal(cols, rows, sim.nextPlayers, meIdx, false, obstacles, bounds, scratch.nextLethal);
      const nextBlockedOpp = buildOppBlockedGrid(cols, rows, sim.nextPlayers, meIdx, obstacles, bounds, scratch.nextBlockedOpp);
      const relMe = buildMultiReleaseGrid(cols, rows, sim.nextPlayers, meIdx, obstacles, dt, bounds, scratch.relMe, staticRel);

      const safety = evalOptimalSafety(ctx, nextMe, nx, ny, md, relMe, nextLethal, curStaticCount, sim.mAte, tightArena);
      let score = safety.score;

      // Time-aware Voronoi (temporarily lock neck cell so length-2 snakes never treat reverse as passable)
      const neckIdx = hy * cols + hx;
      const savedNeck = relMe[neckIdx];
      relMe[neckIdx] = 30000;
      const vor = computeMultiVoronoi(cols, rows, sim.nextPlayers, meIdx, { x: nx, y: ny }, relMe, nextBlockedOpp, false);
      relMe[neckIdx] = savedNeck;
      const tour = computeMultiFoodTour(cols, rows, sim.nextFoods, vor.distMe, vor.distOpp, nextLethal, isFFA, rootTour.fieldMap, tourOpts);

      const dCell = oppDangerAll[ny * cols + nx];
      if (dCell >= 2) score -= isSurvival ? (me.body.length <= 3 ? 28000 : 7500) : 2200;
      else if (dCell === 1) score -= isSurvival ? (me.body.length <= 3 ? 14000 : 3200) : 1100;
      if (oppConverge && oppConverge[ny * cols + nx] >= 2) score -= (oppConverge[ny * cols + nx] - 1) * 1800;

      if (shrinkActive && shrinkTicks <= 60) {
        const oppPinRiskS = !!(threat0 && threat0.alive && manhattan(nx, ny, threat0.body[0].x, threat0.body[0].y) <= 6);
        score -= shrinkEdgePenalty(nx, ny, bm, shrinkDelta, true, shrinkTicks, deathCost, md, oppPinRiskS);
        if (curWarnDepth > 0 && shrinkTicks <= curWarnDepth + 9 && warnEdgeDepth(nx, ny, bm, shrinkDelta) < curWarnDepth) score += 4500;
      }

      if (threat0 && threat0.alive && threatDist <= 9 && me.invuln <= dt * 2) {
        const oh = threat0.body[0];
        const dCenterMe = Math.abs(nx - bm.cx) + Math.abs(ny - bm.cy);
        const dCenterOpp = Math.abs(oh.x - bm.cx) + Math.abs(oh.y - bm.cy);
        const meEdge = Math.min(nx - bm.minX, bm.maxX - nx, ny - bm.minY, bm.maxY - ny);
        const oppEdge = Math.min(oh.x - bm.minX, bm.maxX - oh.x, oh.y - bm.minY, bm.maxY - oh.y);
        // Strong anti-wall-pin defense: pull inward BEFORE an opponent on the inside lane seals us against the wall!
        if (meEdge <= 1 && dCenterOpp + 1 < dCenterMe) {
          score -= (meEdge === 0 ? 1.7 : 1.0) * (isSurvival ? 1500 : 950);
        } else if (oppEdge <= 1 && dCenterMe + 1 < dCenterOpp && ((nx - oh.x) * threat0.dir[0] + (ny - oh.y) * threat0.dir[1]) >= 0 && safety.staticTailSafe) {
          score += isSurvival ? 380 : 160;
        }
      }

      let squeezing = false, borderPin = false, lootStage = false;
      const safeToHunt = safety.staticTailSafe && safety.staticArea >= Math.max(nextMe.body.length * 1.4, 24) && !dCell;
      const doRestrict = safeToHunt && threat0Idx >= 0 && (
        (isSurvival && threatDist <= (isFFA ? 10 : 15)) ||
        (!isSurvival && !isFFA && threatDist <= (rootAllLost ? 13 : 9)) ||
        (!isSurvival && isFFA && (oppIsKeyRival || rootAllLost) && threatDist <= (rootAllLost ? 9 : 6))
      );
      if (doRestrict) {
        const rest = evalOppRestriction(cols, rows, sim.nextPlayers, threat0Idx, obstacles, dt, bounds, killReward, isSurvival, staticRel, rootOppArea, bm, shrinkDelta, shrinkTicks);
        score += isSurvival ? rest.score * (isFFA ? 0.55 : 0.85) : rest.score * (isFFA ? 0.30 : (rootAllLost ? 0.65 : 0.45));
        if (rest.borderPin) borderPin = true;
        if (rest.trapped || rest.oppArea < (isSurvival ? 24 : 16) || (rootOppArea > 26 && rest.oppArea < rootOppArea * 0.65)) squeezing = true;
      }

      if (dyingTargets.length && !modeCtx.avoidFood && safety.area >= nextMe.body.length && !dCell) {
        let bestLoot = 0;
        for (let dti = 0; dti < dyingTargets.length; dti++) {
          const dtgt = dyingTargets[dti];
          const dd = manhattan(nx, ny, dtgt.x, dtgt.y);
          if (dd >= 3 && dd <= 11) {
            const val = dtgt.w * (modeCtx.urgent ? 320 : 210) * Math.max(0, 1 - Math.abs(dd - 4) / 8) * Math.min(1.1, modeCtx.foodScale);
            if (val > bestLoot) bestLoot = val;
          }
        }
        if (bestLoot > 0) { score += bestLoot; if (bestLoot >= 150) lootStage = true; }
      }

      const dCenterCand = Math.abs(nx - bm.cx) + Math.abs(ny - bm.cy);
      if (isSurvival) {
        const survTerrMult = rootHasWinnableFood ? (tightArena ? 0.50 : 0.24) : (modeCtx.avoidFood ? 1.8 : 1.25);
        if (livingN <= 2) {
          score += (vor.myTerr - vor.oppTerr) * terrNorm * survTerrMult;
        } else {
          const aliveN2 = Math.max(2, players.reduce((a, p) => a + (p.alive ? 1 : 0), 0));
          score += (vor.myTerr * 1.4 - vor.oppTerr * (1 / Math.max(1, aliveN2 - 1))) * terrNorm * survTerrMult;
        }
        if (modeCtx.avoidFood) {
          if (sim.mAte) score += modeCtx.eatBonus;
          if (sim.nextFoods.length && oppMinLen > 0) {
            const gf = sim.nextFoods[0];
            const gfi = gf.y * cols + gf.x;
            if (vor.distMe[gfi] < vor.distOpp[gfi]) score += 380;
          }
        } else {
          const ateDenyMult = (sim.mAte && denyMap) ? (denyMap.get(ny * cols + nx) || 1.0) : 1.0;
          const ateExpMult = (sim.mAte && shrinkActive && shrinkTicks <= 75 && warnEdgeDepth(nx, ny, bm, shrinkDelta) > 0) ? 1.32 : 1.0;
          score += ((sim.mAte ? FOOD_PTS * ateDenyMult * ateExpMult : 0) + GAMMA * (tour.bestVal + tour.secondarySum)) * modeCtx.foodScale;
        }
        if (!rootHasWinnableFood && threat0 && threat0.alive && threat0.invuln <= dt * 2 && !modeCtx.urgent && threatDist > 6 && me.body.length >= 6) {
          score -= manhattan(nx, ny, threat0.body[0].x, threat0.body[0].y) * (livingN <= 2 ? 22 : 10);
        }
        if (dCenterCand > centerDeadZone) {
          score -= (dCenterCand - centerDeadZone) * (shrinkSoon && shrinkTicks <= 15 ? 14 : (rootHasWinnableFood ? 0.5 : (tightArena ? 4 : 2.5)));
        }
      } else {
        const foodW = uncatchableLead ? 0.25 : (endgameLead ? 0.65 : (endgameTrail ? 1.28 : 1.0));
        if (N === 2) {
          score += (vor.myTerr - vor.oppTerr) * terrNorm * (endgameLead ? 1.8 : (rootHasWinnableFood ? 0.20 : 1.15));
        } else {
          const ffaScale = 2.0 / Math.max(2, N - 1);
          score += vor.myTerr * terrNorm * ffaScale * (endgameLead ? 1.6 : (rootHasWinnableFood ? 0.20 : 1.05));
        }
        score += ((sim.mAte ? FOOD_PTS : 0) + GAMMA * (tour.bestVal + tour.secondarySum)) * foodW;
        if (!rootHasWinnableFood && !endgameLead && threat0 && threat0.alive && threat0.invuln <= dt * 2 && threatDist > 6 && oppIsKeyRival) {
          score -= manhattan(nx, ny, threat0.body[0].x, threat0.body[0].y) * 14;
        }
        if (dCenterCand > centerDeadZone) {
          score -= (dCenterCand - centerDeadZone) * (rootHasWinnableFood ? 0.3 : 1.8);
        }
      }

      if (!bestMove || score > bestMove.score) {
        bestMove = {
          dir: md, score, nx, ny, area: safety.area, staticArea: safety.staticArea, staticTailSafe: safety.staticTailSafe,
          target: modeCtx.avoidFood ? null : tour.bestTarget,
          dMeGoal: tour.bestDMe < 9000 ? (tour.bestDMe + 1) : 999,
          dOppGoal: tour.bestDOpp < 9000 ? (tour.bestDOpp + 1) : 999,
          wantSprint: tour.bestWantSprint,
          squeezing, borderPin, lootStage
        };
      }
    }

    let intent = 'Bellman tour';
    if (isSurvival && modeCtx.urgent) intent = 'Hunger rush';
    else if (bestMove && bestMove.borderPin) intent = 'Border pin';
    else if (bestMove && bestMove.target && denyMap && denyMap.has(bestMove.target.y * cols + bestMove.target.x)) intent = 'Starve deny';
    else if (bestMove && bestMove.target && shrinkActive && shrinkTicks <= 55 && warnEdgeDepth(bestMove.target.x, bestMove.target.y, bm, shrinkDelta) > 0) intent = 'Rim snatch';
    else if (bestMove && bestMove.squeezing) intent = 'Zone squeeze';
    else if (bestMove && bestMove.lootStage) intent = 'Loot stage';
    else if (isSurvival && modeCtx.avoidFood) intent = 'Space coil';
    else if (bestMove && bestMove.target && bestMove.target.drop) intent = 'Corpse sweep';
    else if (endgameLead) intent = 'Endgame lock';
    return { bestMove, intent };
  }

  // Stage 6: Exact marginal 1.5x sprint calculus (never sprints into tight/non-tail-safe pockets or on uncontested apples!)
  function decideOptimalSprint(ctx, bestMove, intent, rootTour, inClash) {
    const { hx, hy, myLenNow, sprintMinLen, isSurvival, isFFA, bm, shrinkActive, shrinkDelta, shrinkTicks,
      decaySoon, decayTicks, threat0, threatDist, oppIsKeyRival, tLeftNum, dt, burnNearFloor } = ctx;
    if (myLenNow < sprintMinLen || intent === 'Space coil' || intent === 'Endgame lock') return false;

    const curWarnD = shrinkActive ? warnEdgeDepth(hx, hy, bm, shrinkDelta) : 0;
    if (curWarnD > 0 && shrinkTicks <= curWarnD + 8) return true;

    // Never sprint into a tight or non-tail-safe pocket (sprinting accelerates you 1.5x faster into coffins!)
    const hasOpenSpace = bestMove.staticArea !== undefined && bestMove.staticArea >= Math.max(myLenNow * 1.45, 24) && bestMove.staticTailSafe !== false;
    if (!hasOpenSpace) return false;

    if (intent === 'Cut-off kill' || intent === 'Border pin') return true;

    const dMeGoal = (bestMove.dMeGoal !== undefined && bestMove.dMeGoal < 9000) ? bestMove.dMeGoal : rootTour.bestDMe;
    if (isSurvival && myLenNow === 4 && (decaySoon || (decayTicks > 0 && decayTicks <= 24)) && dMeGoal >= 2 && dMeGoal <= 9 && (decayTicks <= 0 || (dMeGoal > decayTicks && Math.ceil(dMeGoal / 1.5) <= decayTicks))) {
      return true;
    }

    if (burnNearFloor) return false;

    const dOppGoal = (bestMove.dOppGoal !== undefined && bestMove.dOppGoal < 9000) ? bestMove.dOppGoal : rootTour.bestDOpp;
    const oppNearSprinting = !!(threat0 && threat0.alive && threat0.sprinting && threatDist <= 14);
    const dOppEff = oppNearSprinting && dOppGoal < 9000 ? Math.ceil(dOppGoal / 1.5) : dOppGoal;
    const tourWantsSprint = !!(bestMove.wantSprint || rootTour.bestWantSprint);
    // Only sprint to escape a close clash when the escape direction opens into verified spacious territory!
    const safeEscapeSpace = bestMove.staticArea >= Math.max(myLenNow * 1.75, 34) && !!bestMove.staticTailSafe;
    const chokeEscape = !!(inClash && safeEscapeSpace && bestMove.worstVal !== undefined && bestMove.worstVal < (isSurvival ? -1200 : -4500) && threatDist <= 4 && myLenNow >= (isSurvival ? 6 : 5));

    if (isSurvival) {
      const bloatSqueeze = myLenNow >= 18 && safeEscapeSpace && (intent === 'Zone squeeze' || (threat0 && threatDist <= 7));
      const starveSteal = intent === 'Starve deny' && dMeGoal >= 2 && dMeGoal <= 14 && dMeGoal >= dOppEff && Math.ceil(dMeGoal / 1.5) <= dOppEff;
      const contestedSurv = myLenNow >= 6 && dMeGoal >= 2 && dMeGoal <= 14 && dMeGoal >= dOppEff && Math.ceil(dMeGoal / 1.5) < dOppEff;
      return !!(tourWantsSprint || chokeEscape || bloatSqueeze || starveSteal || contestedSurv || (intent === 'Zone squeeze' && myLenNow >= 10));
    }

    const buzzerSteal = tLeftNum <= 15000 && dMeGoal >= 2 && dMeGoal <= 14 &&
      (dMeGoal * dt > tLeftNum - 120) && ((dMeGoal / 1.5) * dt < tLeftNum - 80);
    const contestedTimed = myLenNow >= 5 && dMeGoal >= 2 && dMeGoal <= (isFFA ? 10 : 12) &&
      dMeGoal >= dOppEff && Math.ceil(dMeGoal / 1.5) < dOppEff;
    const squeezeTimed = intent === 'Zone squeeze' && myLenNow >= 10 && oppIsKeyRival && safeEscapeSpace;
    return !!(tourWantsSprint || buzzerSteal || contestedTimed || squeezeTimed || chokeEscape);
  }

  // Clean top-level Apex Optimal orchestrator
  function chooseMultiOptimal(state, meIdx, opts) {
    const ctx = analyzeOptimalContext(state, meIdx);
    const { cols, rows, players, foods, obstacles, bounds, stepping, dt, N, hx, hy, me, myDirs,
      isSurvival, isFFA, bm, shrinkSoon, shrinkDelta, shrinkTicks, sprintBurnSteps,
      survFood, threat0, threatDist, myLenNow, burnNearFloor, staticRel, modeCtx } = ctx;

    // 1) Safe-landing shield sprint (snatches expiring border apples when exit slack allows, safe landing near expiry)
    const shieldRes = chooseShieldSprint(cols, rows, players, meIdx, foods, obstacles, dt, bounds, survFood.avoidFood, shrinkSoon, shrinkDelta, shrinkTicks);
    if (shieldRes) {
      const shPath = shieldRes.debug && shieldRes.debug.path ? shieldRes.debug.path : null;
      const shPathLen = shPath ? shPath.length : 99;
      const shGoal = shPath && shPath.length ? shPath[shPath.length - 1] : null;
      let shOppD = 999;
      if (shGoal) {
        for (let i = 0; i < N; i++) {
          if (i === meIdx || !players[i].alive) continue;
          const d = manhattan(players[i].body[0].x, players[i].body[0].y, shGoal.x, shGoal.y);
          if (d < shOppD) shOppD = d;
        }
      }
      const shTicks = Math.ceil(me.invuln / dt);
      const shieldBurnSafe = !isSurvival || (myLenNow > 8 && myLenNow !== 16) || (myLenNow >= 6 && myLenNow !== 8 && (me.sprintBurn || 0) < sprintBurnSteps - 2);
      const contestedShield = shPathLen >= 2 && shPathLen <= Math.min(12, shTicks * 1.4) && shPathLen >= shOppD && Math.ceil(shPathLen / 1.5) < shOppD;
      shieldRes.sprint = !!(shieldRes.intent === 'Shield rush' && myLenNow >= (isSurvival ? 7 : 5) && shieldBurnSafe && contestedShield);
      return shieldRes;
    }

    // 2) Build exact grids & threat maps
    const lethalMe = buildMultiLethal(cols, rows, players, meIdx, false, obstacles, bounds, scratch.lethalMe, stepping, foods);
    blockReverseCell(lethalMe, cols, rows, me);
    const blockedOpp = buildOppBlockedGrid(cols, rows, players, meIdx, obstacles, bounds, scratch.blockedOpp);
    const maps = buildOptimalThreatMaps(ctx, blockedOpp);

    // 3) Root time-aware Voronoi + horizon-bounded 3-food Bellman tour
    const rootRel = buildMultiReleaseGrid(cols, rows, players, meIdx, obstacles, dt, bounds, scratch.relMe, staticRel, stepping, foods);
    const revX = hx - me.dir[0], revY = hy - me.dir[1];
    if (revX >= 0 && revX < cols && revY >= 0 && revY < rows) rootRel[revY * cols + revX] = 30000;
    const tourOpts = {
      denyMap: maps.denyMap,
      contestedBoost: !isSurvival ? (isFFA ? 0.08 : 0.14) : (ctx.suddenDeath ? 0.28 : 0.06),
      canSprint: myLenNow >= (isSurvival ? 6 : 5) && !burnNearFloor,
      sprintBurnPts: isSurvival ? 320 : 250,
      bm, shrinkDelta, shrinkTicks, ticksLeft: ctx.ticksLeft, isSurvival,
      players, meIdx, dt
    };
    const rootVor = computeMultiVoronoi(cols, rows, players, meIdx, { x: hx, y: hy }, rootRel, blockedOpp, false);
    const rootTour = computeMultiFoodTour(cols, rows, foods, rootVor.distMe, rootVor.distOpp, lethalMe, isFFA, null, tourOpts);

    // 4) Dispatch: Close-combat Alpha-Beta Minimax vs Strategic Bellman Routing
    const clashLimit = isSurvival ? (bm.area <= 260 ? 7 : 5) : (isFFA ? ((ctx.oppIsKeyRival && ctx.trailingLate) ? 5 : 4) : 5);
    const inClash = !!(threat0 && threat0.alive && threatDist <= clashLimit && me.invuln <= 400 && threat0.invuln <= 600);
    const { bestMove, intent } = inClash
      ? searchOptimalClash(ctx, maps, lethalMe, rootTour)
      : searchOptimalStrategic(ctx, maps, lethalMe, rootTour, tourOpts);

    // 5) Emergency legal-move fallback
    if (!bestMove) {
      let emer = null;
      for (let i = 0; i < 3; i++) {
        const md = myDirs[i], nx = hx + md[0], ny = hy + md[1];
        if (outOfBounds(nx, ny, cols, rows, bounds) || lethalMe[ny * cols + nx]) continue;
        const cnt = floodFill(cols, rows, nx, ny, lethalMe, 64, -1, false, false).count;
        if (!emer || cnt > emer.area) emer = { dir: md, nx, ny, area: cnt };
      }
      if (emer) {
        return { dir: emer.dir, sprint: false, intent: 'Emergency dodge', debug: { head: me.body[0], path: [{ x: emer.nx, y: emer.ny }], safeCount: emer.area } };
      }
      return { dir: me.dir, sprint: false, intent: 'Trapped', debug: { head: me.body[0] } };
    }

    // 6) Joint Sprint + optional Vision overlay path
    const optSprint = decideOptimalSprint(ctx, bestMove, intent, rootTour, inClash);
    let path = [{ x: bestMove.nx, y: bestMove.ny }];
    if (opts && opts.overlay) {
      const pathTarget = bestMove.target ? [bestMove.target] : ((!isSurvival || !modeCtx.avoidFood) && rootTour.bestTarget ? [rootTour.bestTarget] : null);
      if (pathTarget) path = bfsPath(cols, rows, hx, hy, pathTarget, lethalMe, null) || path;
    }
    return {
      dir: bestMove.dir,
      sprint: optSprint,
      intent,
      debug: { head: me.body[0], path, safeCount: bestMove.area || 0 }
    };
  }

  // Skill-graded 1.5× sprint decision for Novice / Skilled / Master (Optimal computes joint sprint inside chooseMultiOptimal).
  function decideMultiSprint(engineId, state, meIdx, res) {
    const me = state.players[meIdx];
    const minLen = state.sprintMinLen || 4;
    if (!me || !me.alive || me.body.length < minLen || !res || res.intent === 'Trapped') return false;
    const len = me.body.length;
    const hx = me.body[0].x, hy = me.body[0].y;
    const isSurvival = state.mode === 'survival';
    const bm = getLiveBoundsMetrics(state.cols, state.rows, state.bounds);
    const onWarn = !!(state.shrinkSoon && isWarningEdge(hx, hy, bm, state.shrinkDelta));

    // Nearest food & closest opponent distance to that food
    let dMe = 999, dOpp = 999;
    const foods = state.foods || [];
    if (foods.length) {
      let tgt = foods[0];
      for (let f = 0; f < foods.length; f++) {
        const d = manhattan(hx, hy, foods[f].x, foods[f].y);
        if (d < dMe) { dMe = d; tgt = foods[f]; }
      }
      for (let i = 0; i < state.players.length; i++) {
        if (i === meIdx || !state.players[i].alive) continue;
        const d = manhattan(state.players[i].body[0].x, state.players[i].body[0].y, tgt.x, tgt.y);
        if (d < dOpp) dOpp = d;
      }
    }

    const safeCnt = (res.debug && typeof res.debug.safeCount === 'number') ? res.debug.safeCount : 99;
    const cramped = safeCnt < Math.max(len * 1.35, 18);

    if (engineId === 'easy') {
      if (cramped) return false;
      const mem = getAIMem(me);
      if (mem.sprintBurst > 0) { mem.sprintBurst--; return len >= 6; }
      if (len >= 8 && dMe >= 2 && dMe <= 10 && Math.random() < 0.06) {
        mem.sprintBurst = 3 + Math.floor(Math.random() * 4);
        return true;
      }
      return false;
    }

    if (engineId === 'medium') {
      if (onWarn && len >= minLen) return true;
      if (cramped) return false;
      if (isSurvival && len <= 4 && state.decaySoon && dMe >= 2 && dMe <= 7) return true;
      // Only sprint on genuinely close races (never burn length on uncontested apples!)
      if (len >= 7 && dMe >= 2 && dMe <= 10 && dOpp <= dMe + 1 && Math.ceil(dMe / 1.5) < dOpp) return true;
      return false;
    }

    if (engineId === 'hard') {
      if (onWarn && len >= minLen) return true;
      if (cramped) return false;
      if (isSurvival && len <= 4 && state.decaySoon && dMe >= 2 && dMe <= 7) return true;
      const burnCliff = isSurvival && (len <= 4 || (len === 8 && (me.sprintBurn || 0) >= (state.sprintBurnSteps || 8) - 2));
      if (burnCliff) return false;
      const dtS = state.stepMs || 100;
      const tLeftS = typeof state.timeLeft === 'number' ? state.timeLeft : 999999;
      if (!isSurvival && tLeftS <= 15000 && dMe >= 2 && dMe <= 14 && (dMe * dtS > tLeftS - 120) && ((dMe / 1.5) * dtS < tLeftS - 80)) return true;
      if (res.intent === 'Cut-off block' && len >= 6) return true;
      if (res.intent === 'Food deny' && len >= 6 && dMe <= 12 && dOpp <= dMe + 1) return true;
      if (len >= 6 && dMe >= 2 && dMe <= 12 && dOpp <= dMe && Math.ceil(dMe / 1.5) < dOpp) return true;
      return false;
    }

    return false;
  }

  function chooseMulti(engineId, state, playerIndex, opts) {
    const t0 = nowMs();
    let res;
    if (engineId === 'easy') res = chooseMultiEasy(state, playerIndex);
    else if (engineId === 'medium') res = chooseMultiMedium(state, playerIndex, opts);
    else if (engineId === 'hard') res = chooseMultiHard(state, playerIndex);
    else if (engineId === 'optimal') res = chooseMultiOptimal(state, playerIndex, opts);
    else res = { dir: state.players[playerIndex].dir, intent: 'Human', debug: { head: state.players[playerIndex].body[0] } };
    if (typeof res.sprint !== 'boolean') res.sprint = decideMultiSprint(engineId, state, playerIndex, res);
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
        dir, alive: true, invuln: 0, respawnIn: 0, nextLength: 2,
        movePhase: 0, sprinting: false, aiSprint: false, sprintBurn: 0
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

    const foodBudget = () => {
      const liveArea = c * r;
      let used = obsSet.size;
      for (let i = 0; i < N; i++) if (players[i].alive) used += players[i].body.length;
      const openCells = Math.max(0, liveArea - used);
      const snakeMax = N <= 2 ? 4 : Math.min(14, N + 2);
      const openMax = Math.max(1, Math.floor(openCells / 60));
      const max = Math.max(1, Math.min(snakeMax, openMax));
      const snakeMin = Math.max(1, Math.floor((N + 1) / 2));
      const min = Math.max(1, Math.min(snakeMin, Math.ceil(max * 0.55)));
      return { min, max };
    };
    let foods = [];
    const spawnF = () => {
      const taken = new Set(obsSet);
      foods.forEach(f => taken.add(f.x + ',' + f.y));
      players.forEach(p => { if (p.alive) p.body.forEach(pt => taken.add(pt.x + ',' + pt.y)); });
      const nf = randomFreeCell(c, r, taken);
      if (!nf) return false;
      foods.push(nf);
      return true;
    };
    const ensureMinF = () => {
      const { min } = foodBudget();
      while (foods.length < min) { if (!spawnF()) break; }
    };
    const fb0 = foodBudget();
    const initF = Math.min(fb0.max, Math.max(fb0.min, Math.round(N * 0.65)));
    for (let k = 0; k < initF; k++) spawnF();

    const SPRINT_MIN = 4, SPRINT_BURN = 8;
    const totalSubTicks = totalTicks * 3;
    const rollNextFood = () => {
      const scale = 2 / Math.max(2, N);
      return Math.max(6, Math.round((54 + Math.random() * 72) * scale));
    };
    let nextFood = rollNextFood();
    const deaths = new Array(N).fill(0);
    const latSum = new Array(N).fill(0), latCnt = new Array(N).fill(0);

    for (let st = 0; st < totalSubTicks; st++) {
      const timeLeft = Math.round(((totalSubTicks - st) * 100) / 3);
      nextFood--;
      if (nextFood <= 0) {
        const fb = foodBudget();
        nextFood = rollNextFood();
        const chance = foods.length >= fb.max ? 0 : (foods.length < fb.min ? 1 : Math.max(0.15, (fb.max - foods.length) / (fb.max - fb.min + 1)));
        if (Math.random() < chance) spawnF();
      }

      const stepping = new Uint8Array(N);
      let anyStep = false;
      for (let i = 0; i < N; i++) {
        const p = players[i];
        if (!p.alive) continue;
        p.sprinting = p.body.length >= SPRINT_MIN && !!p.aiSprint;
        p.movePhase += p.sprinting ? 3 : 2;
        if (p.movePhase >= 6) { p.movePhase -= 6; stepping[i] = 1; anyStep = true; }
      }

      if (anyStep) {
        const info = players.map((p, i) => {
          if (!p.alive || !stepping[i]) return null;
          const res = chooseMulti(engineIds[i], { cols: c, rows: r, players, foods, obstacles, timeLeft, stepMs: 100, stepping, sprintMinLen: SPRINT_MIN, sprintBurnSteps: SPRINT_BURN }, i, null);
          p.dir = res.dir;
          p.aiSprint = !!res.sprint && p.body.length >= SPRINT_MIN;
          p.sprinting = p.aiSprint;
          latSum[i] += res.latencyMs;
          latCnt[i]++;
          const head = { x: p.body[0].x + p.dir[0], y: p.body[0].y + p.dir[1] };
          return { p, head, eating: foods.findIndex(f => f.x === head.x && f.y === head.y) };
        });

        const bodyAfter = i => {
          if (!players[i].alive) return [];
          const inf = info[i];
          return (!inf || inf.eating >= 0) ? players[i].body : players[i].body.slice(0, -1);
        };
        const dead = new Array(N).fill(false);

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
              dead[i] = dead[j] = true;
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
            const rawLoss = Math.min(p.body.length - 2, Math.max(2, Math.floor(p.body.length / 10) * 2));
            p.alive = false; p.respawnIn = 3000;
            p.movePhase = 0; p.sprinting = false; p.aiSprint = false; p.sprintBurn = 0;
            p.nextLength = Math.max(2, p.body.length - rawLoss);
            if (N >= 3 && rawLoss >= 2) corpseDrops.push({ body: oldBody, count: Math.min(4, Math.floor(rawLoss / 2)) });
          } else {
            p.body.unshift(a.head);
            if (a.eating >= 0 && !eatenIndices.has(a.eating)) {
              p.body.push({ ...p.body[p.body.length - 1] });
              eatenIndices.add(a.eating);
            } else {
              p.body.pop();
            }
            if (p.sprinting && p.body.length >= SPRINT_MIN) {
              p.sprintBurn++;
              if (p.sprintBurn >= SPRINT_BURN) {
                p.sprintBurn = 0;
                if (p.body.length > SPRINT_MIN - 1) p.body.pop();
                if (p.body.length < SPRINT_MIN) { p.sprinting = false; p.aiSprint = false; }
              }
            }
          }
        }
        if (eatenIndices.size) foods = foods.filter((_, idx) => !eatenIndices.has(idx));
        if (corpseDrops.length) {
          const { max } = foodBudget();
          const hardCap = max + (max <= 4 ? 1 : 0);
          const taken = new Set(obsSet);
          for (const q of players) if (q.alive) for (const pt of q.body) taken.add(pt.x + ',' + pt.y);
          for (const f of foods) taken.add(f.x + ',' + f.y);
          for (const d of corpseDrops) {
            const room = Math.max(0, hardCap - foods.length);
            if (room <= 0) break;
            const seen = new Set(), spots = [];
            for (const pt of d.body) {
              if (pt.x < 0 || pt.x >= c || pt.y < 0 || pt.y >= r) continue;
              const k = pt.x + ',' + pt.y;
              if (seen.has(k) || taken.has(k)) continue;
              seen.add(k); spots.push(pt);
            }
            const n = Math.min(d.count, room, spots.length);
            for (let k = 0; k < n; k++) {
              const idx = n === 1 ? 0 : Math.floor((k * (spots.length - 1)) / (n - 1));
              const pt = spots[idx];
              foods.push({ x: pt.x, y: pt.y, drop: true });
              taken.add(pt.x + ',' + pt.y);
            }
          }
        }
        ensureMinF();
      }

      const subDt = 100 / 3;
      for (const p of players) {
        p.invuln = Math.max(0, p.invuln - subDt);
        if (!p.alive) {
          p.respawnIn -= subDt;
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
            p.movePhase = 0; p.sprinting = false; p.aiSprint = false; p.sprintBurn = 0;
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

  // Headless Survival match benchmark (Length = Life: start 2, crash halves length, <2 = eliminated,
  // Global Decay Off/Slow/Steady/Fast, always-on square 10×10 Shrinking Border, Final Zone acceleration, 3+ corpse drops)
  function runSingleSurvivalBench(engineIds, opts) {
    const o = opts || {};
    const N = engineIds.length;
    const c = o.cols || 48, r = o.rows || 28;
    const maxTicks = o.maxTicks || 4200;
    const DECAY_MAP = {
      off: null,
      slow:   { grace: 15000, start: 14000, end: 6500, floor: 4200, amount: 1 },
      steady: { grace: 15000, start: 10000, end: 4500, floor: 3500, amount: 1 },
      fast:   { grace: 15000, start: 7000,  end: 3000, floor: 3000, amount: 1 },
      // Legacy aliases
      easy:   { grace: 15000, start: 14000, end: 6500, floor: 4200, amount: 1 },
      normal: { grace: 15000, start: 10000, end: 4500, floor: 3500, amount: 1 },
      hard:   { grace: 15000, start: 7000,  end: 3000, floor: 3000, amount: 1 }
    };
    let baseDecay = null;
    if (typeof o.decay === 'string' && (o.decay in DECAY_MAP)) {
      baseDecay = DECAY_MAP[o.decay];
    } else if (o.decayInterval !== undefined) {
      baseDecay = o.decayInterval > 0 ? { grace: o.decayGrace !== undefined ? o.decayGrace : 15000, start: o.decayInterval, end: Math.max(3000, Math.round(o.decayInterval * 0.5)), floor: 3000, amount: o.decayAmount !== undefined ? o.decayAmount : 1 } : null;
    } else {
      baseDecay = DECAY_MAP.steady;
    }
    const obstacleCount = o.obstacleCount !== undefined ? o.obstacleCount : (o.obsCount || 0);
    const maxSX = Math.max(0, Math.floor((c - 10) / 2));
    const maxSY = Math.max(0, Math.floor((r - 10) / 2));

    const players = [];
    for (let i = 0; i < N; i++) {
      const angle = (i / N) * Math.PI * 2;
      const sx = Math.max(4, Math.min(c - 5, Math.round(c / 2 + Math.cos(angle) * c * 0.28)));
      const sy = Math.max(3, Math.min(r - 4, Math.round(r / 2 + Math.sin(angle) * r * 0.28)));
      const dir = Math.abs(Math.cos(angle)) >= Math.abs(Math.sin(angle))
        ? (Math.cos(angle) > 0 ? [-1, 0] : [1, 0])
        : (Math.sin(angle) > 0 ? [0, -1] : [0, 1]);
      players.push({
        id: i, body: [{ x: sx, y: sy }, { x: sx - dir[0], y: sy - dir[1] }],
        dir, alive: true, eliminated: false, rank: 0, peakLen: 2,
        invuln: 0, respawnIn: 0, nextLength: 2,
        movePhase: 0, sprinting: false, aiSprint: false, sprintBurn: 0
      });
    }

    let obstacles = [];
    const obsSet = new Set();
    if (obstacleCount > 0) {
      const takenInit = new Set();
      players.forEach(p => p.body.forEach(pt => takenInit.add(pt.x + ',' + pt.y)));
      for (let g = 0; g < obstacleCount; g++) {
        const list = OBSTACLE_SHAPES[Math.floor(Math.random() * OBSTACLE_SHAPES.length)];
        const shape = list[Math.floor(Math.random() * list.length)];
        for (let attempt = 0; attempt < 24; attempt++) {
          const bx = Math.floor(Math.random() * c), by = Math.floor(Math.random() * r);
          const cells = shape.map(pt => ({ x: bx + pt[0], y: by + pt[1] }));
          if (cells.some(pt => pt.x >= c || pt.y >= r || takenInit.has(pt.x + ',' + pt.y) ||
              players.some(p => manhattan(pt.x, pt.y, p.body[0].x, p.body[0].y) < 7))) continue;
          cells.forEach(pt => { takenInit.add(pt.x + ',' + pt.y); obsSet.add(pt.x + ',' + pt.y); });
          obstacles.push({ cells });
          break;
        }
      }
    }

    let shrinkX = 0, shrinkY = 0;
    const canShrink = () => shrinkX < maxSX || shrinkY < maxSY;
    const nextShrinkDelta = () => {
      const remX = Math.max(0, maxSX - shrinkX), remY = Math.max(0, maxSY - shrinkY);
      const dy = remY > 0 ? 1 : 0;
      const dx = remX > 0 ? (remX > remY ? Math.min(2, remX) : 1) : 0;
      return { dx, dy };
    };
    let shrinkLeft = canShrink() ? 30000 : 0;
    let decayPhase = baseDecay ? 'grace' : 'off';
    let decayLeft = baseDecay ? baseDecay.grace : 0;
    let sdStart = -1, matchTime = 0, nextRank = N;
    const inLive = (x, y) => x >= shrinkX && x <= c - 1 - shrinkX && y >= shrinkY && y <= r - 1 - shrinkY;
    const liveB = () => ({ minX: shrinkX, maxX: c - 1 - shrinkX, minY: shrinkY, maxY: r - 1 - shrinkY });
    const curDecayCfg = () => {
      const inSD = sdStart >= 0;
      const sdSec = inSD ? Math.max(0, (matchTime - sdStart) / 1000) : 0;
      if (baseDecay) {
        const elapsedActive = Math.max(0, matchTime - baseDecay.grace);
        const frac = Math.min(1, elapsedActive / 180000);
        let interval = baseDecay.start + (baseDecay.end - baseDecay.start) * frac;
        if (inSD && baseDecay.floor < interval) {
          const sdFrac = Math.min(1, sdSec / 60);
          interval = Math.max(baseDecay.floor, interval + (baseDecay.floor - interval) * sdFrac);
        }
        return { interval: Math.max(baseDecay.floor, Math.round(interval)), amount: baseDecay.amount };
      }
      if (inSD) {
        const sdFrac = Math.min(1, sdSec / 90);
        return { interval: Math.max(3500, Math.round(6000 + (3500 - 6000) * sdFrac)), amount: 1 };
      }
      return null;
    };

    const foodBudget = () => {
      if (sdStart >= 0) return { min: 0, max: 1, activeN: 1 };
      let activeN = 0;
      for (let i = 0; i < N; i++) if (!players[i].eliminated) activeN++;
      if (activeN < 1) activeN = 1;
      const b = liveB();
      const liveArea = Math.max(1, (b.maxX - b.minX + 1) * (b.maxY - b.minY + 1));
      let used = obsSet.size;
      for (let i = 0; i < N; i++) if (players[i].alive) used += players[i].body.length;
      const openCells = Math.max(0, liveArea - used);
      const snakeMax = activeN <= 2 ? 4 : Math.min(14, activeN + 2);
      const openMax = Math.max(1, Math.floor(openCells / 60));
      const max = Math.max(1, Math.min(snakeMax, openMax));
      const snakeMin = Math.max(1, Math.floor((activeN + 1) / 2));
      const min = Math.max(1, Math.min(snakeMin, Math.ceil(max * 0.55)));
      return { min, max, activeN };
    };
    let foods = [];
    const randFreeLive = (taken) => {
      const free = [];
      for (let y = shrinkY; y <= r - 1 - shrinkY; y++) {
        for (let x = shrinkX; x <= c - 1 - shrinkX; x++) {
          if (!taken.has(x + ',' + y)) free.push({ x, y });
        }
      }
      return free.length ? free[Math.floor(Math.random() * free.length)] : null;
    };
    const spawnF = () => {
      const taken = new Set(obsSet);
      foods.forEach(f => taken.add(f.x + ',' + f.y));
      players.forEach(p => { if (p.alive) p.body.forEach(pt => taken.add(pt.x + ',' + pt.y)); });
      const nf = randFreeLive(taken);
      if (!nf) return false;
      foods.push(nf);
      return true;
    };
    const ensureMinF = () => {
      if (sdStart >= 0) return;
      const { min } = foodBudget();
      while (foods.length < min) { if (!spawnF()) break; }
    };
    const fb0 = foodBudget();
    const initF = Math.min(fb0.max, Math.max(fb0.min, Math.round(fb0.activeN * 0.65)));
    for (let k = 0; k < initF; k++) spawnF();

    const rollFoodMs = (spd) => {
      if (sdStart >= 0) return 4000 + Math.random() * 1500;
      const { activeN } = foodBudget();
      const scale = (2 / Math.max(2, activeN)) * (10 / (spd || 10));
      return (1800 + Math.random() * 2400) * scale;
    };
    let nextFoodMs = rollFoodMs(10);
    const deaths = new Array(N).fill(0);
    const survMs = new Array(N).fill(-1);
    const latSum = new Array(N).fill(0), latCnt = new Array(N).fill(0);

    const dropLoot = (body, cnt) => {
      if (N <= 2 || cnt <= 0 || sdStart >= 0) return;
      const { max } = foodBudget();
      const hardCap = max + (max <= 4 ? 1 : 0);
      const room = Math.max(0, hardCap - foods.length);
      if (room <= 0) return;
      const capped = Math.min(cnt, room);
      const taken = new Set(obsSet);
      foods.forEach(f => taken.add(f.x + ',' + f.y));
      players.forEach(p => { if (p.alive) p.body.forEach(pt => taken.add(pt.x + ',' + pt.y)); });
      const spots = [], seen = new Set();
      for (const pt of body) {
        if (!inLive(pt.x, pt.y)) continue;
        const k = pt.x + ',' + pt.y;
        if (seen.has(k) || taken.has(k)) continue;
        seen.add(k); spots.push(pt);
      }
      const n = Math.min(capped, spots.length);
      for (let k = 0; k < n; k++) {
        const idx = n === 1 ? 0 : Math.floor((k * (spots.length - 1)) / (n - 1));
        foods.push({ x: spots[idx].x, y: spots[idx].y, drop: true });
      }
    };

    const killP = (p, idx, isStarve) => {
      deaths[idx]++;
      const oldBody = p.body.slice();
      const curLen = p.body.length;
      const halved = isStarve ? 0 : Math.floor(curLen / 2);
      const elim = halved < 2;
      const loss = elim ? curLen : (curLen - halved);
      p.alive = false;
      p.movePhase = 0; p.sprinting = false; p.aiSprint = false; p.sprintBurn = 0;
      const b = liveB();
      const area = Math.max(1, (b.maxX - b.minX + 1) * (b.maxY - b.minY + 1));
      const cnt = Math.min(4, Math.max(elim ? 1 : 0, Math.floor(loss / 2)));
      if (elim) {
        p.eliminated = true; p.nextLength = 0; p.rank = nextRank--; p.respawnIn = 0; survMs[idx] = Math.round(matchTime);
      } else {
        p.nextLength = Math.max(2, Math.min(halved, Math.max(2, Math.floor(area * 0.25))));
        p.respawnIn = 3000;
      }
      dropLoot(oldBody, cnt);
    };

    const SPRINT_MIN = 4, SPRINT_BURN = 8;
    let ticksRun = 0;
    const maxSubTicks = maxTicks * 3;
    for (let st = 0; st < maxSubTicks; st++) {
      ticksRun = Math.floor(st / 3) + 1;
      const spd = Math.min(14, 10 + Math.floor((matchTime / 180000) * 5));
      const baseDt = 1000 / spd;
      const dt = baseDt / 3;
      matchTime += dt;

      if (sdStart < 0 && !canShrink()) {
        sdStart = matchTime;
        if (decayPhase === 'off') { decayPhase = 'active'; decayLeft = 6000; }
        if (foods.length > 1) foods.length = 1;
        else if (!foods.length) nextFoodMs = Math.min(nextFoodMs, 1500 + Math.random() * 1000);
      }

      const bounds = liveB();
      const shrinkSoon = canShrink() && shrinkLeft > 0 && shrinkLeft <= 3000;
      const shrinkDelta = canShrink() ? nextShrinkDelta() : null;
      const dc = curDecayCfg();
      const decaySoon = !!(dc && decayPhase === 'active' && decayLeft <= Math.min(3500, dc.interval * 0.65));

      nextFoodMs -= dt;
      if (nextFoodMs <= 0) {
        if (sdStart >= 0) {
          nextFoodMs = 4000 + Math.random() * 1500;
          if (foods.length < 1) spawnF();
        } else {
          const fb = foodBudget();
          nextFoodMs = rollFoodMs(spd);
          const chance = foods.length >= fb.max ? 0 : (foods.length < fb.min ? 1 : Math.max(0.15, (fb.max - foods.length) / (fb.max - fb.min + 1)));
          if (Math.random() < chance) spawnF();
        }
      }

      const stepping = new Uint8Array(N);
      let anyStep = false;
      for (let i = 0; i < N; i++) {
        const p = players[i];
        if (!p.alive) continue;
        p.sprinting = p.body.length >= SPRINT_MIN && !!p.aiSprint;
        p.movePhase += p.sprinting ? 3 : 2;
        if (p.movePhase >= 6) { p.movePhase -= 6; stepping[i] = 1; anyStep = true; }
      }

      if (anyStep) {
        const info = players.map((p, i) => {
          if (!p.alive || !stepping[i]) return null;
          const res = chooseMulti(engineIds[i], {
            cols: c, rows: r, players, foods, obstacles, timeLeft: 999999, stepMs: baseDt, stepping,
            bounds, shrinkSoon, shrinkDelta, shrinkLeft: canShrink() ? shrinkLeft : 0,
            decaySoon, decayLeft: (dc && decayPhase === 'active') ? decayLeft : 0,
            decayInterval: dc ? dc.interval : 0, decayAmount: dc ? dc.amount : 0, suddenDeath: sdStart >= 0, mode: 'survival',
            sprintMinLen: SPRINT_MIN, sprintBurnSteps: SPRINT_BURN
          }, i, null);
          p.dir = res.dir;
          p.aiSprint = !!res.sprint && p.body.length >= SPRINT_MIN;
          p.sprinting = p.aiSprint;
          latSum[i] += res.latencyMs; latCnt[i]++;
          const head = { x: p.body[0].x + p.dir[0], y: p.body[0].y + p.dir[1] };
          return { p, head, eating: foods.findIndex(f => f.x === head.x && f.y === head.y) };
        });

        const bodyAfter = i => {
          if (!players[i].alive) return [];
          const inf = info[i];
          return (!inf || inf.eating >= 0) ? players[i].body : players[i].body.slice(0, -1);
        };
        const dead = new Array(N).fill(false);
        for (let i = 0; i < N; i++) {
          const a = info[i]; if (!a) continue;
          const h = a.head;
          if (!inLive(h.x, h.y)) { dead[i] = true; continue; }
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
            if (info[i].head.x === info[j].head.x && info[i].head.y === info[j].head.y) dead[i] = dead[j] = true;
          }
        }

        const eatenIndices = new Set();
        for (let i = 0; i < N; i++) {
          const a = info[i]; if (!a) continue;
          const p = a.p;
          if (dead[i]) { killP(p, i, false); continue; }
          p.body.unshift(a.head);
          if (a.eating >= 0 && !eatenIndices.has(a.eating)) {
            p.body.push({ ...p.body[p.body.length - 1] });
            if (p.body.length > p.peakLen) p.peakLen = p.body.length;
            eatenIndices.add(a.eating);
          } else p.body.pop();
          if (p.sprinting && p.body.length >= SPRINT_MIN) {
            p.sprintBurn++;
            if (p.sprintBurn >= SPRINT_BURN) {
              p.sprintBurn = 0;
              if (p.body.length > SPRINT_MIN - 1) p.body.pop();
              if (p.body.length < SPRINT_MIN) { p.sprinting = false; p.aiSprint = false; }
            }
          }
        }
        if (eatenIndices.size) foods = foods.filter((_, idx) => !eatenIndices.has(idx));
        ensureMinF();
      }

      // Global Decay pulse
      if (dc && decayPhase !== 'off') {
        decayLeft -= dt;
        if (decayPhase === 'grace' && decayLeft <= 0) {
          decayPhase = 'active'; decayLeft += dc.interval;
        } else if (decayPhase === 'active' && decayLeft <= 0) {
          decayLeft += dc.interval;
          for (let i = 0; i < N; i++) {
            const p = players[i];
            if (!p.alive || p.invuln > 0) continue;
            if (p.body.length - dc.amount >= 2) p.body.length -= dc.amount;
            else killP(p, i, true);
          }
        }
      }
      // True square Border Shrink
      if (canShrink() && shrinkLeft > 0) {
        shrinkLeft -= dt;
        if (shrinkLeft <= 0) {
          const d = nextShrinkDelta();
          shrinkX += d.dx; shrinkY += d.dy;
          shrinkLeft = canShrink() ? 15000 : 0;
          foods = foods.filter(f => inLive(f.x, f.y));
          obstacles = obstacles.filter(ob => ob.cells.every(pt => inLive(pt.x, pt.y)));
          obsSet.clear();
          obstacles.forEach(ob => ob.cells.forEach(pt => obsSet.add(pt.x + ',' + pt.y)));
          for (let i = 0; i < N; i++) {
            if (players[i].alive && !inLive(players[i].body[0].x, players[i].body[0].y)) killP(players[i], i, false);
          }
          ensureMinF();
        }
      }

      // Respawns & invuln tick
      for (let i = 0; i < N; i++) {
        const p = players[i];
        if (p.alive) p.invuln = Math.max(0, p.invuln - dt);
        else if (!p.eliminated) {
          p.respawnIn -= dt;
          if (p.respawnIn <= 0) {
            const taken = new Set(obsSet);
            players.forEach(q => { if (q.alive) q.body.forEach(pt => taken.add(pt.x + ',' + pt.y)); });
            const spot = randFreeLive(taken) || { x: Math.floor(c / 2), y: Math.floor(r / 2) };
            p.body = Array.from({ length: p.nextLength }, () => ({ x: spot.x, y: spot.y }));
            p.dir = spot.x < c / 2 ? [1, 0] : [-1, 0];
            p.alive = true; p.invuln = 2000;
            p.movePhase = 0; p.sprinting = false; p.aiSprint = false; p.sprintBurn = 0;
          }
        }
      }

      const remaining = players.filter(p => !p.eliminated);
      if (remaining.length <= 1) break;
    }

    const remaining = players.map((p, i) => ({ i, p })).filter(x => !x.p.eliminated);
    let winner = -1;
    if (remaining.length === 1) winner = remaining[0].i;
    else if (remaining.length > 1) {
      remaining.sort((a, b) => ((b.p.alive ? b.p.body.length : b.p.nextLength) - (a.p.alive ? a.p.body.length : a.p.nextLength)) || (b.p.peakLen - a.p.peakLen));
      winner = remaining[0].i;
    } else {
      const finals = players.map((p, i) => ({ i, p })).sort((a, b) => (a.p.rank - b.p.rank) || (b.p.peakLen - a.p.peakLen));
      winner = finals[0].i;
    }
    return {
      winner,
      finished: remaining.length <= 1,
      singleSurvivor: remaining.length === 1,
      timeMs: Math.round(matchTime),
      suddenDeath: sdStart >= 0,
      ticks: ticksRun,
      survMs: survMs.map(v => v >= 0 ? v : Math.round(matchTime)),
      lengths: players.map(p => p.eliminated ? 0 : (p.alive ? p.body.length : p.nextLength)),
      peakLengths: players.map(p => p.peakLen),
      deaths,
      avgMs: latCnt.map((cnt, i) => cnt ? latSum[i] / cnt : 0)
    };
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
    runSingleMultiBench,
    runSingleSurvivalBench
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.SnakeAI = API;
})(typeof window !== 'undefined' ? window : globalThis);
