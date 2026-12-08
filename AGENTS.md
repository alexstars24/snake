# Snake

## What this project is
A dark-serif browser Snake game ([Snake.html](Snake.html), with [index.html](index.html) redirecting to it for GitHub Pages) and an algorithmic AI engine ([ai-engine.js](ai-engine.js)) supporting both 1P and 2–12 snake Multiplayer, designed to open directly via `file://` or static hosting with no build step or server.

## Modes and AI architecture
- **1P** (`Easy`, `Normal`, `Hard`, `Timed`):
  - Single `AI` toggle with speed multiplier (`1× / 2× / 5× / 15×`). AI-assisted runs never overwrite personal `Best` records in `localStorage`.
  - `Easy` (no obstacles): exact Hamiltonian cycle with provably safe forward shortcuts (`0` deaths, full-board clear on even-area boards; `N-1` cycle on odd×odd boards).
  - `Normal` / `Hard` / `Timed` (dynamic obstacles): time-aware BFS (tracks exact step each body segment vacates, including `+2` duplicate-tail growth) + post-eat virtual tail-reachability check + articulation-free tail-chasing stall.
- **Multiplayer** (`2–12` snakes: `0–2` humans on `WASD` / `Arrows` / Xbox controllers + `0` or more AI snakes):
  - **Timed mode:** configurable `1–60` minute countdown (default `3` min, slider + direct numeric input, pausable) ramping `10 → 14` cells/s across match duration; any crash (including head-on collisions) loses `20%` length (`2` per `10` length, min `2`, floor `2`) and drops `1` contestable corpse food per `2` length lost in `3+` snake matches (no drops in `2`-snake matches).
  - **Survival mode:** count-up clock (`10 → 14` cells/s over first `3` min), configurable `1–10` Hearts (default `3`), last snake remaining wins (same-tick final tie breaks by length). Crashing (including head-on) costs `1` heart while keeping length as hunger reserve (capped to `25%` of live area + fallback length step-down in `planRespawn`; drops `2` corpse foods in `3+` snake matches, `1` at Length `2`, paused in Sudden Death). Shared top-bar **Global Decay** progress gauge with uniform `15s` opening grace (`Off`, `Easy`: −2 / 14s, `Normal`: −2 / 9s, `Hard`: −1 / 4s; starving at Length `2` costs `1` heart; shielded snakes skip decay ticks) and optional **Shrinking Border** (`On`/`Off`, starts after `30s`, closes proportionally along `X`/`Y` every `15s` with 3s orange warning into a true `10×10` center square). Once the final `10×10` square locks (or at `2:00` if `Shrink` is `Off`), **Sudden Death** activates: food drops to `1` contested piece (`2.6–4.0s` respawn) and Decay accelerates every `15s` (or starts at `−1 / 4s` if Decay was `Off`) so even Optimal vs Optimal (including 10-heart matches) always resolves to a single survivor well inside the `10×10` arena.
  - Shared rules: `0–40` optional rotating 1–3 cell obstacle groups (seeded immediately at `reset()` and on slider edit in `ready` state, rotating symmetrically within `N ± 2` (`±1` for `2–4`, exact for `1`; scaled proportionally by `liveArea / fullArea` as Survival borders shrink) with deterministic fallback + clearance step-down `10 → 7 → 5` and 4-cell forward runway protection), `3s` respawn + `2s` non-flashing translucent golden shield with radial head countdown ring (pass through snakes/obstacles; walls & closed shrinking borders still kill). Config persisted in `snake-multi-config-v1`.
  - Four mode-aware calibrated AI tiers:
    - `Easy`: slightly below average human — ~200 ms (2-tick) cut-off lag, obstacle BFS, 10-cell dead-end check, loose target lock; blindly chases food even in tight Survival arenas.
    - `Medium`: solid average human — ~100 ms (1-tick) cut-off lag, nearest-food BFS, 18-cell pocket check; basic shrink-edge and extreme-bloat avoidance in Survival.
    - `Hard`: strong tactical AI — 0 ms reflex, exact Voronoi 1-food race, tail-safe flood-fill, 1-step head-on dodge; switches from food chasing to tail-safe space conservation once hunger reserve is full in Survival (no Alpha-Beta trapping or wall-off squeezing).
    - `Optimal`: mode-aware Apex engine — in Timed: exact 3-food/corpse Bellman tours (`γ = 0.945`), 5-ply 1v1 / 4-ply FFA simultaneous Alpha-Beta Minimax, `1/(N−1)` normalized Voronoi; in Survival: non-monotonic hunger-vs-space utility (actively avoids bloating in tight shrunken arenas, urgent hunger rush when low), heart-aware risk/kill economics, deliberate opponent wall-off & exit-restriction squeezing (`evalOppRestriction` in both Alpha-Beta and strategic mode), extended clash search range, center dominance, and center-landing shield positioning.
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
