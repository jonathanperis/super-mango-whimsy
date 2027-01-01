# Studio Ownership Architecture

Decision updated post-`v1.0.0` Pure Blood + Fletch cutover (legacy Three.js and Electron were removed and archived at tag `legacy-threejs-final`).

## Active Ownership

- **`blood/pkg/mango_studio/` is active shared Blood infrastructure:**
  - Drives the native Steam Studio UI (`fletch_ui`) inside `mango_linux`, `mango_mac`, and `mango_win` via `mango_runtime`.
  - Supplies canonical document, HUD, undo, pack, and share-card APIs (`StudioDoc`, `StudioAppState`, `CampaignHudState`, `StudioUndoStack`, `render_share_card_png`, `pack_composer`) to `mango_web`.
- **Web `/` & `/editor/` (`src/web-blood/shell.ts`, `src/web-blood/studioShell.ts`):**
  - Both production routes run directly on the Pure Blood + Fletch Wasm32 runtime (`imports === 0`, `exports === 43`, `0` Three.js dependencies).
  - `/editor/` pairs the thin DOM `StudioChrome` and 2D `BlueprintCanvas` with the Blood + Fletch Wasm32 viewport.
- **Native Desktop (`blood/apps/mango_{linux,mac,win}/`):**
  - Ship directly via `.github/workflows/steam-build.yml` (`mango-native-{linux,macos,windows}`).

## Rule

- Keep Studio simulation, document codecs, undo, pack composition, and rendering canonical inside `blood/pkg/mango_studio/` and `blood/pkg/mango_studio_core/`; keep `src/editor/` limited to thin DOM/modal/input glue.
