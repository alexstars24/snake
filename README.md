# Snake

A minimal dark-serif browser Snake game with exact algorithmic AI solvers for 1P and 2–12 snake Multiplayer. No build step, no server, and no external dependencies.

**Play online:** https://alexstars24.github.io/snake/

## Features

### 1P Mode (`Easy`, `Normal`, `Hard`, `Timed`)
- **AI toggle & speed multiplier** (`1× / 2× / 5× / 15×`). AI-assisted runs never overwrite personal `Best` records in `localStorage`.
- **`Easy` (no obstacles):** exact Hamiltonian cycle with provably safe forward shortcuts (`0` deaths, full-board clear on even-area grids; `N − 1` cycle on odd × odd grids).
- **`Normal` / `Hard` / `Timed` (dynamic obstacles):** time-aware BFS tracking exact cell release times (including `+2` tail growth), post-eat virtual tail-reachability verification, and articulation-free tail-chasing.

### Multiplayer (`2–12` Snakes)
- **Flexible roster:** `0–2` human players plus `0` or more AI snakes (at least `2` snakes total).
- **Two match modes (both pausable, with `0–40` optional dynamic obstacles and `10 → 14` cells/s ramp):**
  - **Timed:** configurable `1–60` minute countdown (default `3` min); longest snake at `0:00` wins. Any crash (including head-on collisions) loses `20%` length (`2` per `10` length, min `2`, floor `2`), with `3+` snake matches dropping lost length as contestable corpse food along the fallen body.
  - **Survival:** count-up clock with configurable `1–10` Hearts (default `3`); last snake with hearts remaining wins. Crashing (including head-on) costs `1` heart while preserving your length as hunger reserve (`3+` snake matches drop `2` corpse foods, or `1` at Length `2`). Features a prominent shared **Global Decay** gauge in the top bar with a uniform `15s` opening grace period (`Off`, `Easy`: −2 / 14s, `Normal`: −2 / 9s, `Hard`: −1 / 4s; starving at Length `2` costs `1` heart), subtle Web Audio cues for decay pulses, 3-2-1s border warnings, shrink contraction, and Sudden Death (muted at `>2×` AI sim speed), and an optional **Shrinking Border** (`On`/`Off`, closing proportionally every `15s` after a `30s` grace period with a 3-second orange warning into a true `10×10` center square). Once the final `10×10` zone locks (or at `2:00` with Shrink Off), **Sudden Death** limits the board to `1` contested food and accelerates Decay every `15s` so even Optimal vs Optimal always decides a single winner with room to spare.
- **Post-match ranking table, Obstacles & Shield:** every Multiplayer match finishes with a full standings table overlay (rank, snake, final/peak length, deaths, and remaining hearts/survival time in Survival). Dynamic obstacles build up gradually over the first `30s` (like 1P) before rotating within `±2` (`±1` below `5`; scaling proportionally as Survival borders shrink). Surviving snakes revive after `3s` with a `2s` non-flashing translucent golden shield and radial head countdown ring (pass through snakes and obstacles and skip Decay pulses; walls and closed borders still kill).
- **Four mode-aware calibrated AI tiers:**
  - `Easy`: slightly below average human (~200 ms cut-off lag, obstacle-aware BFS, 10-cell dead-end check, loose target lock; still chases food in tight Survival zones).
  - `Medium`: solid human level (~100 ms cut-off lag, nearest-food BFS, 18-cell pocket safety; basic shrink-edge and bloat avoidance in Survival).
  - `Hard`: strong tactical AI (0 ms reflex, exact Voronoi 1-food race, tail-safe flood-fill, 1-step head-on dodge; switches to tail-safe space conservation once hunger reserve is full in Survival).
  - `Optimal`: mode-aware Apex engine — in **Timed**, exact 3-food/corpse Bellman tours, 5-ply 1v1 / 4-ply FFA Alpha-Beta Minimax, and `1/(N−1)` normalized Voronoi; in **Survival**, non-monotonic hunger-vs-space utility (avoids bloating in tight shrunken boxes), dynamic `livingN` FFA-to-1v1 transition, multi-head convergence avoidance, dying-opponent corpse-food staging, heart-aware risk/kill economics, deliberate opponent wall-off & exit-restriction squeezing, center dominance, and center-landing shield positioning.

### AI Lab & Vision Overlay
- Press `V` to toggle canvas overlays (Hamiltonian cycle, planned paths, reachable space / Voronoi territory).
- Press `L` to open the non-blocking **AI Lab** drawer for live solver telemetry and headless multi-match **Arena** benchmarks (1P, Timed, Survival presets, and current Multiplayer setup).

## Controls

| Input | Action |
|---|---|
| `WASD` / `Arrows` | Steer (in 1-Human Multi, both steer Human 1; in 2-Human Multi, `WASD` = Human 1, `Arrows` = Human 2) |
| Touch swipe / tap | Continuous swipe steers 1P or Human 1; tap canvas to start, resume, or replay |
| `Space` / `R` | Start, pause, resume, or replay / Reset |
| `V` / `L` | Toggle AI Vision overlay / AI Lab |
| `P` | Switch between 1P and Multiplayer |
| Xbox controller | D-pad / stick to steer, `A` to start, `View` to reset, `LB`/`RB` to pick Human 1 or 2 |

## Project Structure

- `Snake.html` — entry markup (`index.html` redirects to it on GitHub Pages)
- `styles.css` — dark-serif UI styling
- `shared.js` — shared Web Audio engine, offscreen board grid cache, batched obstacle renderer, tooltips, and typed-array respawn planner
- `ai-engine.js` — 1P & Multiplayer AI solvers, Vision overlays, and headless Arena benchmarks
- `game-1p.js` / `game-multi.js` — 1P and 2–12 snake Multiplayer loops (active-only animation loops)
- `ai-lab.js` — mode switcher and AI Lab telemetry / Arena drawer

## Run Locally

Open `Snake.html` directly in any modern browser (`file://`), or serve the folder with any static file server.
