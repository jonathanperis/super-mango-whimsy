# Studio Ownership & Steam Launch Plan

Decision record locking which Studio implementation owns each delivery surface and what remains before shipping Super Mango Whimsy on Steam Direct.

## Surface Ownership

| Surface | Canonical Owner | Status | Notes |
| --- | --- | --- | --- |
| **Web `/blood/editor/`** | `src/web-blood/shell.ts` + `blood/editor/index.html` driving `mango_web.wasm` | Active preview | HTML/DOM shell handles inspector controls, accessibility, mobile layout, and share links while `mango_web.wasm` renders the live 2.5D diorama and runs playtest physics. |
| **Native Desktop & Steam** (`mango_linux`, `mango_mac`, `mango_win`) | `blood/pkg/mango_studio/` pure Fletch/Blood UI sharing `mango_core` + `mango_render` | Active native target | Replaces `desktop/` Electron wrapper after Phase 5 sign-off. Uses `blood/pkg/mango_steam/` dynamic flat-C-ABI bindings (`libsteam_api.so` / `libsteam_api.dylib` / `steam_api64.dll`) with deterministic offline fallback when the library or Steam client is absent. |
| **Legacy `/` + `/editor/` + `desktop/` Electron** | Three.js `src/` + `desktop/` | Frozen maintenance mode | Untouched until Phase 5 (`>= 110%` verified parity + explicit user approval). Still uploaded by `steam-build.yml` until native binaries pass full interactive Steam smoke testing. |

## Why Two Shells Over One Core

- Both Web `/blood/editor/` and native `mango_studio` share the exact same `mango_core` physics/level codec (`smw1z.`) and `mango_render` diorama renderer, guaranteeing 1:1 stage geometry, clear-check validity, and biome visuals.
- Keeping DOM controls on Web avoids sacrificing keyboard navigation, screen-reader semantics, mobile responsive sheets, or browser clipboard/file APIs.
- Keeping `mango_studio` native on Desktop/Steam avoids shipping a ~150 MB Chromium/Electron payload once Phase 5 approves cutover.

## Steam Direct Launch Checklist

1. **AppID & Depots (currently Spacewar `480`):**
   - Replace `"480"` in `desktop/steam/app_build.vdf` and `desktop/steam_appid.txt` with the assigned Steam Direct AppID.
   - Replace Depot IDs in `desktop/steam/depot_win.vdf` (`481`), `desktop/steam/depot_linux.vdf` (`482`), and `desktop/steam/depot_mac.vdf` (`483`) with `AppID + 1`, `AppID + 2`, and `AppID + 3`.
   - Set GitHub Actions `steam-release` environment secrets: `STEAM_APP_ID`, `STEAM_USERNAME`, `STEAM_CONFIG_VDF`.
2. **Valve Steamworks SDK Redistributables:**
   - Bundle `steam_api64.dll` (Windows), `libsteam_api.so` (Linux/SteamOS), and `libsteam_api.dylib` (macOS) adjacent to the executable (`mango_steam.c` loads them dynamically via `LoadLibraryA` / `dlopen`, or via `MANGO_STEAM_API_LIB` / `STEAM_API_LIB`).
   - Do **not** ship `steam_appid.txt` inside retail packages; set `MANGO_PACKAGED=1` and `MANGO_STEAM_APP_ID=<AppID>` so `SteamAPI_RestartAppIfNecessary` guards direct launches.
3. **Code Signing & Notarization (optional until launch certificates exist):**
   - **macOS (`build-native-macos`):** configure `APPLE_CERT_P12`, `APPLE_CERT_PASSWORD`, `APPLE_SIGN_IDENTITY`, `APPLE_NOTARY_APPLE_ID`, `APPLE_NOTARY_TEAM_ID`, and `APPLE_NOTARY_PASSWORD` for hardened-runtime `codesign`, `xcrun notarytool`, and `xcrun stapler`.
   - **Windows (`build-native-windows`):** configure `WIN_CERT_PFX` and `WIN_CERT_PASSWORD` for SHA-256 Authenticode `signtool` signing with DigiCert RFC 3161 timestamping.
4. **Cutover Gate (Phase 5):**
   - Keep Electron artifacts (`steam-linux-unpacked`, `steam-win-unpacked`, `steam-macos-unpacked`) wired in `steam-upload` until native `mango_linux`/`mango_mac`/`mango_win` pass interactive Steam client QA (Cloud Sync, Rich Presence, Achievements, Overlay, Steam Deck OSK, Workshop).
   - Flip `steam-upload` depots to `mango-native-*` only alongside explicit Phase 5 approval.
