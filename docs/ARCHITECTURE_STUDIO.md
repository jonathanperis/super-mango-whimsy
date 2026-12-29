# Studio Ownership Architecture

Decision recorded during Phase 4 (independent of Fletch `v0.1.0-beta.16`).

## Active Ownership

- **`blood/pkg/mango_studio/` is active shared Blood infrastructure (not dead code):**
  - Drives the native Steam Studio UI (`fletch_ui`) inside `mango_linux`, `mango_mac`, and `mango_win`.
  - Supplies canonical document, HUD, undo, pack, and share-card APIs (`StudioDoc`, `StudioAppState`, `CampaignHudState`, `StudioUndoStack`, `render_share_card_png`, `pack_composer`) to `mango_web`.
- **Web `/blood/editor/` (`src/web-blood/studioShell.ts`):**
  - Pairs the DOM `StudioChrome` and 2D `BlueprintCanvas` with the Blood + Fletch Wasm32 runtime (`zero` Three.js imports).
- **Legacy Three.js `src/editor/viewport3d.ts` and Electron `desktop/`:**
  - Remain intact and untouched (`/` and `/editor/` serve Three.js with `htmlWasm=False`, `wasmInJs=[]`) until Phase 5 verifies `>= 110%` visual, gameplay, and performance parity and receives explicit flip approval.

## Cutover Rule

- Do not duplicate Studio logic across `src/editor/` and `blood/pkg/mango_studio/` beyond thin DOM/host glue.
- Do not delete `src/editor/` or `desktop/` before Phase 5 sign-off; once signed off, `steam-build.yml` flips its default `runtime` input from `electron` to `native`.
