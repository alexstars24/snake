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
- **Match rules:** Configurable `1–60` minute timed match (default `3` min, pausable) ramping steadily from `10` to `14` cells/s, configurable dynamic obstacles (`0–40` groups, 10-step head clearance), `20%` length penalty on crash (`2` per `10` length, min `2`, floor `2`) + 3 s respawn + 2 s protection (protected snakes pass through snakes and obstacles; only walls kill), `0` penalty on head-on collisions, and in `3+` snake matches the lost length drops as contestable food along the fallen snake's body (no drops in `2`-snake matches).
- **Four calibrated AI tiers:**
  - `Easy`: slightly below average human (~200 ms cut-off lag, obstacle-aware BFS, 10-cell dead-end check, loose target lock, casual turns).
  - `Medium`: solid human level (~100 ms cut-off lag, nearest-food BFS, 18-cell pocket safety, mild turn cadence).
  - `Hard`: strong tactical AI (0 ms reflex, exact Voronoi 1-food race, tail-safe flood-fill, 1-step head-on dodge).
  - `Optimal`: Apex engine (exact 3-food/corpse Bellman tours with `γ = 0.945`, 5-ply 1v1 / 4-ply FFA simultaneous Alpha-Beta Minimax with live leaf distance fields, `1/(N−1)` board-normalized Voronoi territory, multi-opponent tracking, time-aware release-grid safety, chamber traps, and safe-landing shield sprints).

### AI Lab & Vision Overlay
- Press `V` to toggle canvas overlays (Hamiltonian cycle, planned paths, reachable space / Voronoi territory).
- Press `L` to open the non-blocking **AI Lab** drawer for live solver telemetry and headless multi-match **Arena** benchmarks.

## Controls

| Input | Action |
|---|---|
| `WASD` / `Arrows` | Steer (in 1-Human Multi, both steer Human 1; in 2-Human Multi, `WASD` = Human 1, `Arrows` = Human 2) |
| Touch swipe / tap | Continuous swipe steers 1P or Human 1; tap canvas to start, resume, or replay |
| `Space` / `R` | Start, pause, resume, or replay / Reset |
| `V` / `L` | Toggle AI Vision overlay / AI Lab |
| `P` | Switch between 1P and Multiplayer |
| Xbox controller | D-pad / stick to steer, `A` to start, `View` to reset, `LB`/`RB` to pick Human 1 or 2 |

## Run Locally

Open `Snake.html` directly in any modern browser (`file://`), or serve the folder with any static file server.
