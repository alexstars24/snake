# Snake

## What this project is
A dark-serif browser Snake game ([Snake.html](Snake.html), with [index.html](index.html) redirecting to it for GitHub Pages) and an algorithmic AI engine ([ai-engine.js](ai-engine.js)) supporting both 1P and 2–12 snake Multiplayer, designed to open directly via `file://` or static hosting with no build step or server.

## Modes and AI architecture
- **1P** (`Easy`, `Normal`, `Hard`, `Timed`):
  - Single `AI` toggle with speed multiplier (`1× / 2× / 5× / 15×`). AI-assisted runs never overwrite personal `Best` records in `localStorage`.
  - `Easy` (no obstacles): exact Hamiltonian cycle with provably safe forward shortcuts (`0` deaths, full-board clear on even-area boards; `N-1` cycle on odd×odd boards).
  - `Normal` / `Hard` / `Timed` (dynamic obstacles): time-aware BFS (tracks exact step each body segment vacates, including `+2` duplicate-tail growth) + post-eat virtual tail-reachability check + articulation-free tail-chasing stall.
- **Multiplayer** (`2–12` snakes: `0–2` humans on `WASD` / `Arrows` / Xbox controllers + `0` or more AI snakes):
  - Configurable `1–60` minute timed match (default `3` min, slider + direct numeric input, persisted in `snake-multi-config-v1`, pausable across all modes) with speed ramping from `10` to `14` cells/s (`+1 cell/s` every 20% of match duration), configurable dynamic obstacles (`0–40` groups, matching 1P's 1–3 cell shapes and 10-step head clearance), up to `4` foods in 2-snake matches (scaling up to `14` for more snakes), `20%` length penalty (`2` per `10` length, min `2`, floor `2`) + 3 s respawn + 2 s protection on crash (protected snakes pass through snakes and obstacles; only walls kill), `0` penalty on head-on collisions; in `3+` snake matches lost length drops as contestable food (`1` per `2` length lost) along the fallen body (no drops in `2`-snake matches).
  - Four distinctly calibrated AI tiers:
    - `Easy`: slightly below average human — ~200 ms (2-tick) cut-off reaction lag, obstacle-aware BFS, 10-cell dead-end check, loose target lock, and casual turn cadence.
    - `Medium`: solid average human — ~100 ms (1-tick) cut-off lag, nearest-food obstacle-aware BFS, 18-cell pocket check, and mild turn cadence.
    - `Hard`: strong tactical AI — 0 ms reflex, exact Voronoi 1-food race, tail-safe flood-fill, and 1-step head-on dodge (no multi-food tours, territory control, Minimax, or shield rush).
    - `Optimal`: Apex engine — exact 3-food/corpse Bellman tours (`γ = 0.945`, cached root BFS distance fields), 5-ply 1v1 / 4-ply 3–4P / 3-ply 5–12P simultaneous Alpha-Beta Minimax with O(1) live leaf opponent distance lookups, `1/(N−1)` board-normalized Voronoi territory control, multi-opponent tracking (up to 3 snakes), time-aware release-grid safety, chamber traps, safe-landing shield sprints, and endgame lockdown.
- **AI Lab (`L`) and Vision Overlay (`V`)**:
  - Live telemetry (solver, intent, Voronoi territory %, decision latency in ms), toggleable canvas overlays (Hamiltonian cycle, planned paths, reachable/Voronoi cells), and a headless multi-match Arena benchmark runner.

## Design and technical rules
- Keep `Snake.html` directly openable via `file://`: classic `<script src="./ai-engine.js">` only, no ES module imports or external CDNs.
- Keep the existing minimal dark-serif look (`#090909`, `#f2f0e9`, `#d97757`, `#f2d34f`, `Georgia, "Times New Roman", serif`).
- Do not replace exact graph/game-tree solvers with end-to-end RL: Snake's fatal constraint is global graph connectivity, where search algorithms are both faster and orders of magnitude stronger.

## Current status
- Built `ai-engine.js` and integrated 1P AI, 2–12 snake Multiplayer (0–40 dynamic obstacles, 10→14 cells/s speed ramp, protected pass-through for snakes and obstacles, stable two-row Multi HUD with adaptive scoreboard grid, fast typed-array respawn planner `window.snakePlaceBody`), overlay visualization, and AI Lab into `Snake.html`.
- Public GitHub repo `alexstars24/snake` (`main`), deployed on GitHub Pages at `https://alexstars24.github.io/snake/`, with `README.md` and touch swipe controls for mobile.
- Verified algorithm benchmarks, invulnerability pass-through unit tests, respawn planner speed (~0.37 ms avg across 200 crowded boards), syntax, `file://` compatibility, and DOM ID integrity in Node.js. Live browser visual check is pending (built-in webview fails with `ISOLATED_WORLD_UNAVAILABLE`).
