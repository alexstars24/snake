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
  - **Survival:** *Length is your life.* Same starting length (`2`) and `+2` food growth as Timed; last snake standing wins. Crashing (including head-on) **halves your length** (`⌊len / 2⌋`), **Global Decay** drains `−1` on a shared top-bar timer after `15s` grace (`Off`, `Slow`: 8s, `Steady`: 5s, `Fast`: 3s), and any drop below `2` eliminates you. The **Shrinking Border** (always active in Survival, with dark hatched dead zone, corner brackets, pulsing inward-chevron 3s warning, and lock-in flash) closes proportionally every `15s` after `30s` into a `10×10` final zone where food drops to `1` and Decay accelerates until one survivor remains.
- **Post-match ranking table, Obstacles & Shield:** every Multiplayer match finishes with a full standings table overlay (rank, snake, final/peak length, deaths, plus survival/elimination time in Survival). Dynamic obstacles build up gradually over the first `30s` (like 1P) before rotating within `±2` (`±1` below `5`; scaling proportionally as Survival borders shrink). Surviving snakes revive after `3s` with a `2s` non-flashing translucent golden shield and radial head countdown ring (pass through snakes and obstacles and skip Decay pulses; walls and closed borders still kill).
- **Four mode-aware calibrated AI skill tiers:**
  - `Novice`: casual play (~200 ms cut-off lag, obstacle-aware BFS, 10-cell dead-end check, loose target lock & mild shrink-edge dodge).
  - `Skilled`: solid human level (~100 ms cut-off lag, nearest-food BFS, 18-cell pocket safety & shrink/starvation awareness).
  - `Master`: sharp tactical AI (0 ms reflex, exact Voronoi 1-food race, tail-safe flood-fill, dead-corridor & head-on dodge).
  - `Optimal`: mode-aware Apex engine — in **Timed**, exact 3-food/corpse Bellman tours, 5-ply 1v1 / 4-ply FFA Alpha-Beta Minimax, and `1/(N−1)` normalized Voronoi; in **Survival**, length-as-life growth & risk/kill economics (actively builds length armor, prioritizes eliminating fragile `≤ 3` opponents), dynamic `livingN` FFA-to-1v1 transition, multi-head convergence avoidance, wall-pin inside-lane control, deliberate opponent squeezing, and center-landing shield positioning.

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
