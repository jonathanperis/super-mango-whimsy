# Super Mango Whimsy — Workspace Rules

## Definition of Done: Ship to `main` & Validate Live E2E

Unless the user explicitly asks to keep changes local or stop before pushing, every completed code or content change in this repository MUST follow this full completion loop before informing the user that the task is finished:

1. **Local Verification**
   - Run `bunx tsc --noEmit`, `bun test --timeout 15000`, and `bun run build`.
   - Confirm 0 TypeScript errors, 0 failing tests, and a clean production build.
2. **Commit & Push on `main`**
   - Confirm the active branch is `main` and stage only intended changes.
   - Commit with a clear conventional commit message and push directly to `origin main`.
3. **Wait for GitHub Pages Deployment**
   - Find the triggered `Deploy Super Mango Whimsy to GitHub Pages` workflow run for the pushed commit SHA (`gh run list -L 3 --json databaseId,headSha,status,conclusion,url`).
   - Watch it to completion with `gh run watch <run-id> --exit-status` (never use shell `sleep` polling) and confirm both `build` and `deploy` succeed.
4. **Live Post-Deploy E2E Validation**
   - Confirm `git status --short` is clean.
   - Verify `HTTP/2 200` and updated `last-modified` timestamps on live GitHub Pages routes (`https://jonathanperis.dev/super-mango-whimsy/`, `/editor/`, `/about/`, and `sw.js`).
   - Verify that the live deployed HTML/JS assets actually contain the shipped change (e.g., matching build bundle hash, expected HTML/copy/code markers, or live feature checks).
5. **Report Finished**
   - Only after live E2E validation passes, inform the user that the work is finished, reporting the commit SHA, GitHub Actions run URL, and live verification results.
   - If push, CI/deploy, or live validation fails, fix or report the failure instead of claiming completion.

## Multi-World Numbering, Budgets & Review Gate

- **Canonical 1-to-1 World map:** `1` Sunpetal Meadow (`1-1..1-5`), `2` Canopy Glade (`2-1`), `3` Magma Basalt Depths (`3-1`), `4` Cloudspire Skyway (`4-1`), `5` Obsidian Keep (`5-1`), `6` Frostbite Glacier (`6-1`). Never use `V2`/`V3`/`V3.2` polish-pass labels in user-facing summaries or checklists — they clash with world numbers.
- **One world at a time:** Ship and live-verify one world, then pause with the playable `?level=` URL, embedded screenshots, and honest adversarial critique before starting the next world.
- **Hard budgets (verify every milestone):**
  - `dist/` total `< 12.0 MB` (target headroom ≥ `1.5 MB` before adding another world).
  - World 1 initial network payload `< 4.0 MB` with `0` leaked non-meadow biome textures or audio stems.
  - `0` new `WebGLPrograms` delta across `scripts/verify-e2e.mjs` traversal.
- **Read-only reference:** `/home/dev/Projetos/jonathanperis/super-mango-editor` is strictly read-only (never edit, commit, or touch it).
- **Multi-world runbook:** For building, upgrading, or QA-ing a biome world, activate the `world-biome-pipeline` workspace skill (`.agents/skills/world-biome-pipeline/SKILL.md`).
