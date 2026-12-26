# Blood / Fletch Migration Contract & Steam Flat-C ABI Spec

- **Status:** Locked pre-cutover contract (pre-Round 4)
- **Baseline:** `super-mango-whimsy` `main` @ `38ba49e`
- **Companion Docs:** [fletch-blood-rewrite-spike.md](./fletch-blood-rewrite-spike.md) · [tests/fixtures/blood-parity/README.md](../tests/fixtures/blood-parity/README.md)
- **Read-Only External Trees:** `super-mango-editor` and the `fletch` worktree are strictly read-only from this repository until Round 4 handback (`v0.1.0-beta.2`).

---

## 1. The 95% / 5% Blood Migration Boundary

Migrating literally 100% of the repository into Blood/Wasm would introduce regressions on SEO, offline PWA caching, first-paint marketing UX, and offline Python/Blender tooling. This contract locks the intentional split so every migrated surface produces a strict net win.

### 1.1 Migrates to Blood + Fletch (~95% of runtime product)

| Blood Package / Target | Replaces | Net Benefit |
| --- | --- | --- |
| `pkg/mango_core` (`caps: []`) | `src/level/*`, `src/physics/*`, `src/gameplay/*`, `src/themes/*`, `creatorAuth.ts`, `qr.ts`, `pacingAnalyzer.ts`, `endlessWorkshop.ts`, `steamProgress.ts` | Zero-GC deterministic simulation, `--prove` hot kernels, exact `smw1z.`/`smwp1z.` dynamic Huffman wire compatibility via `fletch/codec.blood`, 100% fixture parity across all 5 JSON suites in `tests/fixtures/blood-parity/`. |
| `pkg/mango_render` (`caps: []`) | `src/render/*`, `src/core/cameraRig.ts`, `src/qa/shotRunner.ts` | Native Metal/Vulkan/D3D11 diorama rendering (`Shader3D`, 2-cascade CSM+PCSS, `4+12=16` lights, AgX, Dual-Kawase bloom, tilt-shift DoF, SSAO, SSR, CAS), `update_texture` (`RGBA8`) for `WorldInteractionField`, deterministic `Headless.Software` + `image.diff` QA. |
| `pkg/mango_studio` (`caps: []`) | `src/editor/*`, `src/ui/*` | Immediate-mode native Studio (`ui.blood` + `ui_studio.blood` + `ttf.blood`), unified Playtest ↔ Edit loop with zero browser reload, offscreen `RenderTextureId` + `pkg/image` `png_encode` share cards. |
| `pkg/mango_steam` (thin C23 FFI, `--asan`) | `desktop/src/*`, `src/platform/bridge.ts` | Eliminates Electron (`~264 MB` → `~20–30 MB` native, `< 200 ms` boot), removes IPC serialization, and restores Linux Steam Overlay (currently disabled in `steamBridge.cjs` due to Electron 45 OSR crashes). |
| `apps/mango_mac`, `mango_linux`, `mango_win` | Electron packaging | Native Steam desktop binaries (Metal, Vulkan, D3D11). |
| `apps/mango_web` (Phase 5 only) | Vite/Three.js game + editor JS bundles | Zero-import Wasm32 + `AudioWorklet`; removes Three.js, Draco WASM, and duplicate `.ogg` Opus audio from GitHub Pages once `fletch_web` Round 4 web gates clear. |

### 1.2 Stays Outside Blood Intentionally (~5% static shell & offline bakers)

| Surface | Files | Rationale |
| --- | --- | --- |
| Static Web marketing & 404 | `src/about/*`, `public/404.html` | Instant `< 100 ms` HTML first paint, crawlable SEO, OpenGraph/JSON-LD social previews, screen-reader accessibility, selectable Pix donation text. Porting into a Wasm canvas causes pure UX/SEO regressions. |
| PWA & Analytics shell | `public/sw.js`, `public/manifest.webmanifest`, `vite.config.ts` (GA4 Consent Mode v2) | Browsers require JavaScript Service Workers (`sw.js`) and JSON manifests; GA4 Consent Mode v2 must stay decoupled from game runtime and pruned from Steam builds. |
| Offline art/audio bakers | `scripts/blender/*`, `scripts/audio/generate.py`, `scripts/textures/*`, `scripts/models/pack_meshopt.mjs` | Blender `bpy` requires Python; `generate.py` calls Google Lyria 3 over TLS (Blood `0.0.22`'s `pkg/tls` is unaudited and must not be used in production); Khronos `ktx` / `meshoptimizer` are mature prebuilt native encoders. A small Blood `tools/verify_assets` CLI can validate outputs against `fletch/ktx2.blood` and `fletch/meshopt.blood`. |

---

## 2. `pkg/mango_steam` C23 Flat-API Contract (`steam_api_flat.h` + `SteamAPI_ManualDispatch`)

The live desktop shell (`desktop/src/steamBridge.cjs`, `workshopBridge.cjs`, `cloudStore.cjs`, `main.cjs`) uses **11 distinct Steamworks surface areas** (12 `steamworks.js` namespaces). `pkg/mango_steam` must expose a thin C23 shim over `steam_api_flat.h` compiled with `-Wall -Wextra -Werror` and verified under AddressSanitizer (`--asan`) in offline/mock mode.

### 2.1 Complete Surface Mapping

| # | Interface / Area | Live JS/CJS Source | Flat-C Entry Points / Responsibilities | Parity & Behavioral Notes |
| --- | --- | --- | --- | --- |
| 1 | **Lifecycle & Manual Dispatch** | `steamBridge.cjs:86-209` | `SteamAPI_RestartAppIfNecessary`, `SteamAPI_InitEx`, `SteamAPI_Shutdown`, `SteamAPI_ManualDispatch_Init`, `SteamAPI_ManualDispatch_RunFrame`, `SteamAPI_ManualDispatch_GetNextCallback`, `SteamAPI_ManualDispatch_FreeLastCallback`, `SteamAPI_ManualDispatch_GetAPICallResult` | Pump callbacks once per frame inside main loop (zero background callback threads mutating Blood state). Handle `SteamServersConnected`, `SteamServersDisconnected`, and `GameLobbyJoinRequested` (`id = 8`). Skip restart when `SMW_ALLOW_OFFLINE=1` or dev AppID `480`. |
| 2 | **`ISteamApps`** | `steamBridge.cjs:246-267` | `GetAppBuildId`, `GetCurrentGameLanguage`, `GetAvailableGameLanguages`, `GetCurrentBetaName`, `BIsSubscribed`, `BIsLowViolence`, `BIsDlcInstalled` | Fall back cleanly to `english`, `buildId = 0`, `isSubscribed = false` when Steam client is offline. |
| 3 | **`ISteamUser`** | `steamBridge.cjs:282-291,634-647` | `GetSteamID`, `GetAuthTicketForWebApi`, `CancelAuthTicket` | Track every issued `HAuthTicket` in a fixed list and cancel all active handles during `shutdown()`. Export hex-encoded ticket bytes for optional backend verification. |
| 4 | **`ISteamRemoteStorage` (Cloud)** | `steamBridge.cjs:297-336`, `cloudStore.cjs:1-425` | `IsCloudEnabledForAccount`, `IsCloudEnabledForApp`, `FileWrite`, `FileExists`, `FileRead`, `FileDelete`, `GetFileCount`, `GetFileNameAndSize` | Preserve `storage.json` `_meta.keys` v2 envelope with per-key timestamp merge (PC vs Steam Deck newer-wins) and corrupt-local protection (`suppressEmptyCloudOverwrite` + `.corrupt.<ts>` forensic backup). Locked in `creator_qr_pacing_parity.json`. |
| 5 | **`ISteamInput`** | `steamBridge.cjs:112-119,201-208,500-520` | `Init`, `Shutdown`, `GetConnectedControllers`, `GetInputTypeForHandle`, `TriggerVibration` | Map controller type to `SteamDeckController` / `PS5Controller` / `PS4Controller` / `SwitchProController` / `XBoxOneController` / `XBox360Controller` / `GenericGamepad`. `TriggerVibration` provides a Steam-native fallback if Fletch lacks OS rumble at Phase 3. |
| 6 | **`ISteamFriends` + Overlay** | `steamBridge.cjs:287-289,435-498` | `GetPersonaName`, `GetFriendPersonaState`/`GetPlayerSteamLevel`, `SetRichPresence`, `ClearRichPresence`, `ActivateGameOverlay`, `ActivateGameOverlayToWebPage`, `ActivateGameOverlayToStore`, `ActivateGameOverlayInviteDialog` | Support all Rich Presence keys (`status`, `steam_display`, `connect`, `biome`, `biome_name`, `phase`, `phase_code`, `stage_name`, `streak`) and overlay targets (`friends`, `community`, `players`, `settings`, `group`, `stats`, `achievements`, `workshop`, `workshop_item`, `legal_agreement`, `store`). |
| 7 | **`ISteamMatchmaking` (Share Lobbies)** | `steamBridge.cjs:554-632`, `main.cjs:115-125` | `CreateLobby(k_ELobbyTypeFriendsOnly=1, 8)`, `SetLobbyData`, `JoinLobby`, `GetLobbyDataByIndex` / `GetLobbyData`, `LeaveLobby` | Parse `+connect_lobby` / `--connect_lobby` CLI launch arg. Store `stageName`, `biome`, optional `workshopFileId`, and `shareCode` (max `4000` chars). Set Rich Presence `connect = "+connect_lobby <id>"` and leave temporary inspect lobbies in `finally`. |
| 8 | **`ISteamUserStats` (Stats)** | `steamBridge.cjs:338-386`, `steamProgress.ts:40-52` | `GetStatInt32`, `SetStatInt32`, `StoreStats` | Maintain all **11 canonical stats** (`stages_cleared`, `stages_saved`, `workshop_published`, `coins_collected`, `wonder_coins_collected`, `enemies_stomped`, `no_damage_clears`, `s_rank_clears`, `keys_collected`, `p_switches_triggered`, `packs_created`) with batched coin flushes (`10` coins or `1.5s`). |
| 9 | **`ISteamUserStats` (Achievements)** | `steamBridge.cjs:388-433`, `steamProgress.ts:17-38` | `GetAchievement`, `SetAchievement`, `ClearAchievement` | Maintain all **20 canonical achievements** (`ach_first_clear`..`ach_trigger_engineer`) deduplicated via `smw_steam_progress_v1`. Transition trace locked in `creator_qr_pacing_parity.json`. |
| 10 | **`ISteamUtils` + Deck OSK** | `steamBridge.cjs:245-256,526-552` | `GetAppID`, `IsSteamRunningOnSteamDeck`, `GetServerRealTime`, `ShowGamepadTextInput`, `GetEnteredGamepadTextLength`, `GetEnteredGamepadTextInput`, `ShowFloatingGamepadTextInput` | Preserve exact 5-arg modal signature (`inputMode`, `lineMode`, `description`, `maxChars` clamped `1..2048`, `existingText`) and floating keyboard mode enum (`single=0`, `multi=1`, `email=2`, `numeric=3`). |
| 11 | **`ISteamUGC` (Workshop)** | `workshopBridge.cjs:1-646` | `CreateItem`, `StartItemUpdate`, `SetItemTitle`/`Description`/`Tags`/`Visibility`/`Content`/`Preview`/`UpdateLanguage`, `SubmitItemUpdate`, `GetItemUpdateProgress`, `CreateQueryAllUGCRequest`, `CreateQueryUserUGCRequest`, `SendQueryUGCRequest`, `GetQueryUGCResult`, `GetSubscribedItems`, `SubscribeItem`, `UnsubscribeItem`, `DownloadItem`, `GetItemState`, `GetItemInstallInfo`, `GetItemDownloadInfo`, `SetUserItemVote`, `ReleaseQueryUGCRequest` | Enforce `MAX_WORKSHOP_CONTENT_BYTES = 2 MiB`, visibility enum (`public=0`, `friends=1`, `private=2`, `unlisted=3`), `UGCType::ItemsReadyToUse` (`2`), offline `<baseDir>/index.json` + atomic temp-rename fallback, and redirect to `legal_agreement` overlay when `m_bUserNeedsToAcceptWorkshopLegalAgreement` is set. |

### 2.2 `SteamAPI_ManualDispatch` Pump & Safety Rules

1. Call `SteamAPI_ManualDispatch_Init()` immediately after successful `SteamAPI_InitEx`.
2. Each frame, call `SteamAPI_ManualDispatch_RunFrame(pipe)` and drain `GetNextCallback(pipe, &cb)` in a bounded loop (e.g., max `64` callbacks/frame), dispatching:
   - `SteamAPICallCompleted_t`: resolve pending Blood request slot via `GetAPICallResult` into a typed ring buffer (no raw C function pointers stored inside Blood closures).
   - Broadcast callbacks (`GameLobbyJoinRequested`, `SteamServersConnected`, `SteamServersDisconnected`): push typed enum event to `mango_core`.
3. Always call `SteamAPI_ManualDispatch_FreeLastCallback(pipe)` before continuing.
4. Keep `mango_steam` safe under `--asan`: validate every returned C string length/nullness, never retain pointers past `FreeLastCallback` or `ReleaseQueryUGCRequest`, and test full offline mock + error paths with zero leaks.

---

## 3. Asset & Audio Pack Contract (`desktop/assets-blood/`)

Two local gitignored asset packs coexist so Electron stays untouched while Blood/Fletch has direct native-compatible assets:

| Pack | Script | Texture Format | Models | Audio | Verified Size | Consumer |
| --- | --- | --- | --- | --- | --- | --- |
| `desktop/assets-hd/` | `bun run steam:bake:hd` | `72` KTX2 **Basis UASTC** (`vkFormat = 0`, `supercompressionScheme = 2` Zstd) + `basis/` transcoder | `48/48` `EXT_meshopt_compression` GLBs (`0` Draco) | Uses `dist-steam/audio/*.ogg` (Opus) | `132.77 MB` / `250 MB` | Electron (`bun run steam:smoke` -> `hdPackOk: true`) |
| `desktop/assets-blood/` | `bun run blood:bake:assets` | `72` KTX2 **direct BC7 + Zstd** (`50` `vkFormat = 145` `BC7_UNORM_BLOCK` + `22` `vkFormat = 146` `BC7_SRGB_BLOCK`, `supercompressionScheme = 2`, **`0` `vkFormat = 0`**) | `48/48` `EXT_meshopt_compression` GLBs (`1.79 MB`, `0` Draco) | `50/50` `.mp3` stems (`1.97 MB`, `0` Opus `.ogg`) | **`112.31 MB` / `250 MB`** | Fletch native (`ktx2.blood`, `meshopt.blood`, `audio.blood`) |

**Audio RAM discipline:** Fletch `audio.blood` streams `Qoa` and `Wav` (`MusicKind`), while `load_music_mp3` decodes full PCM into memory (`~7.6 MB` per 20s 48 kHz stereo loop). Keep only the **active biome's** BGM stem(s) decoded in RAM on native desktop (or add a `.qoa` encode step in `scripts/audio/generate.py` if total resident music RAM matters on constrained devices). On Web, dropping duplicate `.ogg` Opus saves `2.09 MB` (`4.06 MB → 1.97 MB`).

**Local light mapping:** Fletch exposes `4 + 12 = 16` hardware lights (`LightRig` + `ExtraLights3D`) without `RGBA32F` float `DataTexture` uploads. `mango_render` replaces SMW's `128x2` float atlas with per-frame nearest-12 X-window culling + top-4 hero lights (golden vectors locked in `world_biomes_and_systems_parity.json`).

---

## 4. Round 4 Fletch Verification & Pre-Cutover Exit Gate

Run this gate immediately once Fletch tags `v0.1.0-beta.2` and reports back for Audit Round 4. Do **not** cut over a target until every box in its section passes.

### 4.1 Round 4 Adversarial Defect & Gate Scorecard (`R4-01`..`R4-07` vs Fletch `v0.1.0-beta.2` / `bc22ebf`)

| ID | Axis | Severity | Requirement / Stress Check | Status |
| --- | --- | --- | --- | --- |
| `R4-01` | Gamepad Rumble / Haptics | P1 | Cross-OS `set_gamepad_rumble(pad, low, high, duration_ms)` (`XInputSetState`, Linux `evdev FF_RUMBLE`, Apple `CHHapticEngine`/GameController, Web `vibrationActuator`) **or** explicit `ISteamInput::TriggerVibration` delegation in `pkg/mango_steam`. | **GAP CONFIRMED** — 0 rumble/haptics APIs across all 7 `pkg/*` packages (`bc22ebf`) |
| `R4-02` | `fletch_web` Input & Staging | P0 (Web) | Wire multi-touch (`touchstart`/`touchmove`/`touchend`/`touchcancel` -> `set_touch_point`/`clear_touch_point`), multi-gamepad forwarding (lift `gamepads[0]` cap), `location.hash`/`history.replaceState` helper, and tuned M15 GPU staging limits (`maxInst`, `maxD3`, `maxD3x`, `maxV3`, `maxI3`, `maxTp`). | **GAP CONFIRMED** — `bridge.mjs` has 0 touch listeners, `urlParams()` (`:5944`) reads `location.search` only, `web_host.blood:3,102-111` caps forwarding to `gamepads[0]`, and `M15_DEFAULT_LIMITS` (`:1427-1442`) defaults to `maxTp=262144` (256 KB), `maxInst=64`, `maxD3=64` |
| `R4-03` | Shadow-Aware Volumetrics | P1 | Confirm World 1 cathedral god-rays via fullscreen `Shader3D` raymarch using `sample_shadow(wpos)` + `sample_scene_depth` (or shadow sampling added to `PostFxPass`), matching `parity_1_1_*.png`. | **PARTIAL / WORKAROUND READY** — `PostFxPass` (`postfx.blood`) exposes `sample_depth` only; fullscreen `Shader3D` raymarch with `sample_shadow` + `sample_scene_depth` compiles across all 5 GPU targets (`P5` pass) |
| `R4-04` | Audio BGM RAM & 3-Stem Sync | P1 | Measure decoded PCM RAM of `load_music_mp3` vs streaming `.qoa`, and verify World 1's 3-stem BGM (`bgm_rhythm_bass` + `bgm_melody_flute` + `bgm_sparkle_perc`) stays sample-locked across intensity ramps, `AutoOnSfx` ducking, and Wonder Mode `1.12x` pitch glide. | **MEASURED / GAP** — `load_music_mp3` eager-decodes full PCM into RAM (`96,827,528 B` across 50 stems; `18,432,000 B` for World 1 3-stem BGM). `load_music_qoa` streams gaplessly + `set_music_pitch` works (`1.0x`/`1.12x`), but no sample-locked multi-stem start helper (`play_music_sync`) |
| `R4-05` | Executable Real-Asset Proof | P0 | Run `tools/round4_probe/` directly against real SMW production assets: `36/36` `smw1z.` + `smwp1z.` dynamic Huffman codecs + SHA-256, `48/48` `EXT_meshopt_compression` GLBs + `7` animated skins, `72/72` 2K `BC7+Zstd` KTX2 (`vkFormat` `145`/`146`), `50/50` `.mp3` stems, and `4` SMW `Shader3D` shaders emitted across all 5 GPU targets + CPU evaluator. | **FAIL (P0 BLOCKER in `bc22ebf`)** — `5/6` probes pass (`P1`: `36/36` + `3/3` SHA-256; `P3`: `72/72` KTX2 `50` unorm / `22` sRGB + `3/3` decode/upload; `P4`: `50/50` MP3 `0` non-finite; `P5`: `4/4` `Shader3D` × `20/20` targets `359,115 B` + CPU finite; `P6`: `4/4` resize + `4/4` depth copy + `8/8` unload); **`P2` FAIL (`23/48` GLBs)**: `pkg/fletch/meshopt.blood:706` checks `if codetri == 0xFFu8 && codeaux == 0u8 { next = 0u32 }` instead of `if codeaux == 0u8 { next = 0u32 }` (missing `codetri == 0xFE`, `meshoptimizer` `decodeIndexBuffer` spec line 388), breaking **all `25/48` multi-primitive GLBs (`13/13` characters incl. `mango.glb` + `12/35` world props)** with `ModelError.OutOfBounds` at `model.blood:1203`. Secondary P2: `model.blood:493` collapses `MeshoptError` into `ModelError.InvalidGlb`. |
| `R4-06` | Steam Overlay & ASan Shims | P0 (Steam) | Verify `Shift+Tab` overlay swapchain hooks on Vulkan, Metal, and D3D11 (focus loss/resume) plus `--asan` Lavapipe/Xvfb/Weston verification across `mango_steam` + Fletch native backends. | **SHIMS VERIFIED / HARDWARE GATE OPEN** — `copy_render_texture_depth`, Vulkan MSAA `depth_res_fb` resolve, and `pending_clear` preservation verified clean in `fletch_linux.c:6734-6929`; live Steam Overlay (`Shift+Tab`) swapchain validation on Vulkan/Metal/D3D11 remains open for Phase 3/4 |
| `R4-07` | Studio Dual-Viewport, Depth & Metal | P1 | Stress `4x MSAA` HDR `RenderTextureId` + `copy_render_texture_depth` + `ui_studio` split-pane/color-picker/multiline layout across repeated `1280×720` ↔ `1280×800` ↔ `1920×620` ↔ `390×844` resize churn, verify 2.5D clip-Z (`near = 0.1`, `far = 180.0`) & winding parity, and run the same probe on Apple Silicon Metal hardware. | **HEADLESS PASS / METAL GATE OPEN** — `P6` headless resize churn (`4/4`), depth copies (`4/4`), unloads (`8/8`), and `ktx2.blood` KTX 2.0 reverse mip layout passed; Apple Silicon Metal parity check remains open for Phase 2 |

**Running the executable probe (zero impact on `dist/` or `dist-steam/`):**

```bash
cd tools/round4_probe
blood pkg lock && blood pkg fetch
blood check && blood lint main.blood round4_probe_tests.blood
blood test
blood run
```

### 4.2 Native Steam Desktop Exit Gate (Phases 0–4)

- [ ] **Real asset decode:** `fletch/ktx2.blood` (`parse_ktx2_bytes` + `load_texture_ktx2_bytes`) decodes `72/72` `desktop/assets-blood/textures/*.ktx2` (`BC7+Zstd`, `vkFormat 145/146`, `supercompressionScheme = 2`), and `fletch/meshopt.blood` + `model.blood` decode `48/48` `desktop/assets-blood/models/*.glb` (`0` Draco). *(Blocked on `pkg/fletch/meshopt.blood:706` `0xFE 0x00` reset bug in `bc22ebf`.)*
- [ ] **Gamepad rumble / haptics:** Either land `set_gamepad_rumble(pad, low, high, duration_ms)` in Fletch (`XInputSetState`, Linux `evdev FF_RUMBLE`, Apple `CHHapticEngine`/GameController) or route rumble via `ISteamInput::TriggerVibration` inside `pkg/mango_steam`.
- [ ] **Shadow-aware volumetric god-rays:** Confirm World 1 cathedral sunbeams match `parity_1_1_spawn.png` / `parity_1_1_mid_valley.png` / `parity_1_1_goal.png` via either a fullscreen `Shader3D` raymarch pass calling `sample_shadow(wpos)` or shadow-map sampling added to `PostFxPass`.
- [ ] **Lazy per-biome MP3/QOA music + 3-stem phase sync:** Verify World 1's `bgm_rhythm_bass`, `bgm_melody_flute`, and `bgm_sparkle_perc` stay sample-locked during intensity modulation and Wonder Mode (`1.12x`), without decoding all 9 BGM stems into RAM simultaneously.
- [ ] **Live Steam Overlay & Deck check:** Verify `Shift+Tab` overlay, floating Deck OSK, Workshop publish/query/subscribe/download, Share Lobbies (`+connect_lobby`), and Cloud `_meta.keys` merge against real Metal, Vulkan (Linux/SteamOS), and D3D11 swapchains.
- [ ] **Parity suite green:** `mango_core`, `mango_render`, and `mango_studio` match all 5 JSON fixtures under `tests/fixtures/blood-parity/` (`stages_35.json`, `physics_traces_60hz.json`, `world1_render_parity_spec.json`, `creator_qr_pacing_parity.json`, `world_biomes_and_systems_parity.json`).

### 4.3 Web Cutover Exit Gate (Phase 5 — `mango_web` Wasm32)

- [ ] **Multi-touch input:** Wire `touchstart` / `touchmove` / `touchend` / `touchcancel` (or pointer equivalents) in `pkg/fletch_web/web/bridge.mjs` -> `set_touch_point` / `clear_touch_point` so mobile virtual thumb-pad and buttons work identically to `src/ui/hud.ts`.
- [ ] **Multi-gamepad forwarding:** Lift the single-slot (`gamepads[0]`) limitation in `pkg/fletch_web/web_host.blood` to merge all connected controllers (`navigator.getGamepads()`).
- [ ] **`location.hash` & `history.replaceState` helper:** Extend `bridge.mjs` `createWebHostHelpers()` (currently `location.search` only) so `#editKey=` extraction and non-reloading stripping work identically to `creatorAuth.ts`.
- [ ] **Tuned M15 GPU staging limits:** Size `resolveM15Limits` (`maxInst`, `maxD3`, `maxD3x`, `maxV3`, `maxI3`, `maxTp`) for World 1–7 diorama peak loads and verify zero overflow/OOM on desktop Chromium, Firefox, iOS Safari, and Android Chrome.
- [ ] **Budgets & wrapper intact:** Release Wasm32 (`clang 23` + `lld 23` ThinLTO) + minified `bridge.mjs` + World 1 assets remain `< 4.0 MB` initial payload and `< 12.0 MB` total `dist/`, while `src/about/`, `public/404.html`, `public/sw.js`, `public/manifest.webmanifest`, and GA4 Consent Mode v2 remain untouched static web assets.
