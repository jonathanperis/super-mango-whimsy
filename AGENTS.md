# Super Mango Whimsy — Workspace Rules

## Definition of Done: Ship to `main` & Validate Live E2E

Unless the user explicitly asks to keep changes local or stop before pushing, every completed code or content change in this repository MUST follow this full completion loop before informing the user that the task is finished:

1. **Local Verification**
   - Run `bun run typecheck`, `bun test --timeout 15000`, and `bun run build`.
   - For `.blood` changes, run `export PATH="$HOME/.blood/bin:$PATH" && (cd blood && blood check && blood lint pkg/ tools/ apps/ && blood test --skip-tag display)`.
   - Confirm 0 TypeScript errors, 0 failing tests, and a clean production build (`dist/` < 12 MB, `0` Wasm imports, `43` exports).
2. **Commit & Push on `main`** (or PR merged via rebase)
   - Stage only intended changes, use a clear conventional commit message with zero AI attribution trailers.
3. **Wait for GitHub Pages Deployment**
   - Find the triggered `Deploy Super Mango Whimsy to GitHub Pages` workflow run for the pushed commit SHA (`gh run list -L 3 --json databaseId,headSha,status,conclusion,url`).
   - Watch it to completion with `gh run watch <run-id> --exit-status` (never use shell `sleep` polling) and confirm both `build` and `deploy` succeed.
4. **Live Post-Deploy E2E Validation**
   - Confirm `git status --short` is clean.
   - Verify `HTTP/2 200` and updated `last-modified` timestamps on live GitHub Pages routes (`https://jonathanperis.dev/super-mango-whimsy/`, `/editor/`, `/about/`, `/sw.js`, `/wasm/mango_web.wasm.gz`).
   - Verify live deployed Wasm hashes, `imports=0`, `exports=43`, and `0` leaked Three.js references.
5. **Report Finished**
   - Only after live E2E validation passes, inform the user that the work is finished, reporting the commit SHA, GitHub Actions run URL, and live verification results.

## Multi-World Numbering, Engine & Hard Invariants

- **Canonical 1-to-1 World map:** `1` Sunpetal Meadow (`1-1..1-5`), `2` Canopy Glade (`2-1..2-5`), `3` Magma Basalt Depths (`3-1..3-5`), `4` Cloudspire Skyway (`4-1..4-5`), `5` Obsidian Keep (`5-1..5-5`), `6` Frostbite Glacier (`6-1..6-5`), `7` Starlight Whimsy (`7-1..7-5`).
- **Pure Blood + Fletch engine:** Legacy Three.js and Electron code were removed after the `v1.0.0` cutover (archived at tag `legacy-threejs-final`). Do not reintroduce `three`, `@types/three`, Draco, `.ogg` web audio, or `/blood/` preview aliases.
- **Hard invariants (verify every milestone):**
  - `0` leaked non-meadow biome textures or audio stems on World 1 initial load.
  - `dPipelines === 0` and `dShaders === 0` across traversal and stage switches.
  - `0` Wasm imports and `43` exports on `mango_web.wasm`.
  - `0` `three` / `@types/three` dependencies or Three.js chunk references across `/`, `/editor/`, and `/about/`.
- **Blood hygiene:** Never run `blood update` or `--frozen`, and never run two `blood` commands concurrently.
- **Read-only reference:** `/home/dev/Projetos/jonathanperis/super-mango-editor` is strictly read-only (never edit, commit, or touch it).
- **Multi-world runbook:** For building, upgrading, or QA-ing a biome world, activate the `world-biome-pipeline` workspace skill (`.agents/skills/world-biome-pipeline/SKILL.md`).
