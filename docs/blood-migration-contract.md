# Blood / Fletch Migration Contract & Steam Flat-C ABI Spec

- **Status:** Round 9 Verified — Fletch `v0.1.0-beta.7` (`4444403`) pinned; Stall-Free Metal Dynamic Mesh Ring (`68.62 FPS`, `encoders=4`), 7-World Parity, `mango_win`, and Zero-Import `mango_web` (`484.1 KiB`) Verified
- **Baseline:** `super-mango-whimsy` `main` (`c97ffe0`) + `v0.1.0-beta.7` pin (`444440365ccb9010fcf01fd7aa1713c098d4c3d6`)
- **Companion Docs:** [fletch-blood-rewrite-spike.md](./fletch-blood-rewrite-spike.md) · [blood-ab-benchmark.md](./blood-ab-benchmark.md) · [tests/fixtures/blood-parity/README.md](../tests/fixtures/blood-parity/README.md)
- **Read-Only External Trees:** Fletch `v0.1.0-beta.7` (`4444403`) verification is complete; both `super-mango-editor` and the `fletch` repository/worktree remain strictly read-only from this repository.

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

**Audio RAM discipline:** Fletch `v0.1.0-beta.3` (`b8516ec`) added zero-alloc streaming `Mp3Stream`, `Mixer.load_music_mp3`, and atomic frame-0 `Mixer.play_music_sync(ids)`. Proven on all `50/50` real SMW `.mp3` stems: **`1,970,928 B` (`1.97 MB`)** compressed resident vs **`96,827,528 B` (`96.83 MB`)** eager PCM (**`49.1×` RAM reduction**), bit-exact (`0.0` max abs diff) streaming and midpoint `seek_frame` parity, and `0.0`-frame drift across World 1's 3-stem BGM (`1.0x` -> `1.12x` Wonder Mode -> `16.0s` loop wraparound). On Web, dropping duplicate `.ogg` Opus saves `2.09 MB` (`4.06 MB → 1.97 MB`).

**Local light mapping:** Fletch exposes `4 + 12 = 16` hardware lights (`LightRig` + `ExtraLights3D`) without `RGBA32F` float `DataTexture` uploads. `mango_render` replaces SMW's `128x2` float atlas with per-frame nearest-12 X-window culling + top-4 hero lights (golden vectors locked in `world_biomes_and_systems_parity.json`).

---

## 4. Round 5 Fletch Verification & Pre-Cutover Exit Gate

Audited against Fletch `v0.1.0-beta.3` (`b8516ecc3b99c11a7b985b51d94432348587e128`). Do **not** cut over a target until every box in its section passes.

### 4.1 Round 4 -> Round 5 Scorecard (`R4-01`..`R4-07` vs Fletch `v0.1.0-beta.3` / `b8516ec`)

| ID | Axis | Severity | Requirement / Stress Check | Round 5 Status (`b8516ec`) |
| --- | --- | --- | --- | --- |
| `R4-01` | Gamepad Rumble / Haptics | P1 | Cross-OS `set_gamepad_vibration(pad, left_motor, right_motor, duration_sec)` (`XInputSetState`, Linux `evdev FF_RUMBLE`, Apple `CoreHaptics`, Web `vibrationActuator`). | **RESOLVED** — Implemented across Win (`XInputSetState`), Linux (`evdev FF_RUMBLE`), Apple (`CoreHaptics`), and Web (`vibrationActuator`). `P8` passes `5/5` `InputState` checks (`disconn_rej=true clamp=true nan_san=true zero_stop=true disconn_rst=true`). Minor focus-loss/Android polish noted in 4.2. |
| `R4-02` | `fletch_web` Input & Staging | P0 (Web) | Multi-touch (`touchstart`/`touchmove`/`touchend`/`touchcancel`), multi-gamepad forwarding (`4` pads), `location.hash`/`history.replaceState` helpers, and raised `M15_DEFAULT_LIMITS`. | **PARTIAL — REOPENED BY `R5-01`/`R5-02`** — `308 B` `WebInputPacketEx`, `10`-touch, `4`-gamepad, hash-aware `urlParams`/`urlHash`/`setUrlHash`/`replaceUrl`, `playGamepadRumble`, and raised `M15_DEFAULT_LIMITS` landed, but W3C standard gamepad button/trigger mapping and fallback `ev.button` Right/Middle order are broken in `bridge.mjs`. |
| `R4-03` | Shadow-Aware Volumetrics | P1 | Confirm World 1 cathedral god-rays via `Shader3D` raymarch using `sample_shadow(wpos)` + `sample_scene_depth` and/or `sample_shadow(uv)` in `draw_shader_texture_depth`. | **RESOLVED** — `sample_shadow(uv)` + `draw_shader_texture_depth` added across CPU/Metal/Vulkan/D3D11. `P8` software combo rendered `RGBA=(128,255,64,255)` (`shader_ok=true`), and `P5` `4/4` SMW `Shader3D` shaders emit `20/20` targets (`359,115 B`, CPU finite `4/4`). |
| `R4-04` | Streaming MP3 & 3-Stem Sync | P1 | Zero-alloc streaming MP3 (`Mp3Stream` + `load_music_mp3`) and atomic frame-0 multi-stem sync (`play_music_sync`) across intensity ramps, `AutoOnSfx` ducking, and Wonder Mode `1.12x` pitch glide. | **RESOLVED** — `P7`: `50/50` streaming MP3s (`1,970,928 B` compressed vs `96,827,528 B` eager PCM = `49.1×` RAM reduction), `w1_parity=3/3` (`w1_max_diff=0.0`), `play_music_sync` `3/3` started & active after `16.0s` loop wraparound at `1.12x` Wonder pitch (`t_bass=4.4117336/16.0`, `max_pos_diff_frames=0.0`, `sync_nf=0`), midpoint `seek_frame` (`seek_ok=true`, `seek_max_diff=0.0`). |
| `R4-05` | Executable Real-Asset Proof (`R4-05b` mapping) | P0 | Run `tools/round4_probe/` directly against real SMW production assets (`P1`–`P9`): codecs, `48/48` meshopt GLBs + skins + deep `mango`/`axe_trap` sanity, `72/72` 2K `BC7+Zstd` KTX2, `50/50` MP3s, `4/4` `Shader3D` × `5` targets, Studio resize churn. | **RESOLVED (`9/9` PASS)** — `meshopt.blood:709` `0xFE 0x00` reset fixed (`R4-P2` moved from `23/48` fail on `bc22ebf` to `48/48` pass on `b8516ec`): `parts=99`, `verts=69,810`, `idxs=333,462`, `non_finite=0`, `clearcoat=45`, `emissive=27`, `anim=14`, `skins=7`, `clips=44`, `skin_nf=0`. `P9` deep sanity passes on `mango.glb` (`2` parts, ext `[1.3436689, 2.0]`, `norm_err=1.1920929e-7`, `7` morph targets/part / `14` sum, `1` skin / `10` joints, `13` clips × `3` timestamps = `39` samples, `0` non-finite mats/verts) and `axe_trap.glb` (`3` parts, ext `[0.20006277, 1.368]`, `norm_err=1.1920929e-7`, `0` non-finite). `model.blood:435-525` maps `MeshoptError` semantically. |
| `R4-06` | Steam Overlay & ASan Shims | P0 (Steam) | Verify `Shift+Tab` overlay swapchain hooks on Vulkan, Metal, and D3D11 (focus loss/resume) plus `--asan` Lavapipe/Xvfb/Weston verification across `mango_steam` + Fletch native backends. | **SHIMS VERIFIED / PHASE 3–4 RUNTIME GATE** — Native depth copy, Vulkan MSAA `depth_res_fb` resolve, and `pending_clear` preservation verified clean; live Steam Overlay (`Shift+Tab`) swapchain validation on Vulkan/Metal/D3D11 remains open for Phases 3–4. |
| `R4-07` | Studio Dual-Viewport, Depth & Metal | P1 | Stress `4x MSAA` HDR `RenderTextureId` + `copy_render_texture_depth` + `ui_studio` split-pane/color-picker/multiline layout across repeated `1280×720` ↔ `1280×800` ↔ `1920×620` ↔ `390×844` resize churn, plus Apple Silicon Metal parity. | **HEADLESS PASS (`P6` `4/4`) / PHASE 2 HARDWARE GATE** — `P6` headless resize churn (`4/4`), depth copies (`4/4`), and unloads (`8/8`) pass; Apple Silicon Metal parity check remains open for Phase 2. |

**Running the executable probe (zero impact on `dist/` or `dist-steam/`):**

```bash
cd tools/round4_probe
blood pkg lock && blood pkg fetch
blood check && blood lint main.blood round4_probe_tests.blood
blood test
blood run
```

**Latest Round 5 stdout (`Fletch b8516ec / v0.1.0-beta.3`):**

```text
[P1 codecs] stages=36 rt=36 pack_ok=true pack_rt=true sha256=3/3
[P2 glbs]   files=48/48 parts=99 verts=69810 idxs=333462 non_finite=0 clearcoat=45 emissive=27 anim=14 skins=7 clips=44 skin_nf=0
[P3 ktx2]   files=72 bc7_unorm=50 bc7_srgb=22 other=0 decoded=3/3 uploaded=3/3
[P4 mp3]    files=50 non_finite=0 total_pcm_bytes=96827528 w1_3stem_pcm_bytes=18432000 mix1x=true mixWonder=true mix_nf=0
[P5 sh3d]   compiled=4/4 targets=20/20 cpu_finite=4/4 bytes=359115
[P6 studio] resizes=4/4 depth_copies=4/4 rts_unloaded=8/8
[P7 stream] files=50/50 comp_bytes=1970928 eager_pcm_bytes=96827528 w1_parity=3/3 w1_max_diff=0.0 sync_started=3/3 active_after_wrap=true max_pos_diff_frames=0.0 sync_nf=0 t_bass=4.4117336/16.0 seek_ok=true seek_max_diff=0.0
[P8 rmb/fx] disconn_rej=true clamp=true nan_san=true zero_stop=true disconn_rst=true rgba=(128,255,64,255) shader_ok=true
[P9 glb+]   mango_parts=2 bounds_ok=true ext=[1.3436689,2.0] norm_err=1.1920929e-7 morph_max=7 morph_sum=14 skins=1 joints=10 clips=13 samples=39 nf_mats=0 nf_verts=0 | axe_parts=3 bounds_ok=true ext=[0.20006277,1.368] norm_err=1.1920929e-7 nf_verts=0
```

### 4.2 Round 5 -> Round 6 Resolution (`v0.1.0-beta.4` / `c161585`)

- **Linux `.deplibs` `-fno-gnu-inline-asm` compile bug — CLOSED:** Verified external `.Git` build `(cd blood && blood build mango_linux.main --dev)` succeeds cleanly on VPS Linux Clang 18 (`7.0 MB` dev binary) and `tools/round4_probe` passes `9/9` (`0` lint findings).
- **`R5-01` (P1 — Web) — CLOSED:** `W3C_STD_BTN_FOR_FLETCH = [0, 1, 2, 3, 4, 5, 8, 9, 16, 10, 11, 12, 15, 13, 14, 17]` and `gp.buttons[6..7].value -> axes[4..5]` verified via Node assertion on `c161585`'s `bridge.mjs`.
- **`R5-02` (P2 — Web) — CLOSED:** `DOM_BTN_TO_MASK` maps `ev.button=2 -> bit 1 (Right)`, `ev.button=1 -> bit 2 (Middle)`, and ignores out-of-range button indices (verified via Node assertion).
- **Open for Phase 5 Web cutover (`R5-03` — P2 Web):** dedicated `draw_shader_texture_depth` on WebGPU/WebGL2 remains tracked upstream; native desktop targets (`mango_mac`, `mango_linux`) are unaffected.
- **Minor P3 polish notes:**
  - `pkg/fletch_android/android/fletch_android.c`: rumble remains a stub returning `0`.

### 4.2b Round 7–9 Resolution (`v0.1.0-beta.5` -> `v0.1.0-beta.7` / `4444403`)

- **Metal / iOS TBDR `MTLRenderCommandEncoder` batching — CLOSED:** Compatible consecutive 3D draws coalesce into `encoders=4`; combined with Early-Z front-to-back draw order, backdrop extra-light culling, and `shadow_map_size = 768`, Stage `1-1` on Apple Silicon M1 reaches **`67.94 FPS` cold / `67.63 FPS` warm serialized** (`present_ms = 10.99 ms` = `91.0 FPS` GPU-only).
- **F0-tinted sky-IBL + equirectangular env maps — CLOSED:** `64×32` equirect sky-IBL + warm 24k metallic gold tuning eliminated grey/blue sky wash (`G/R = 0.66–0.73` across outdoor worlds).
- **Per-vertex `vec4` tangents (`TBN`) — CLOSED:** Wired through glTF `TANGENT`, `skin_tangents_into`, `compute_tangents()`, and `tangent_to_world()` across all 5 GPU emitters.
- **Procedural `Skybox3D` aurora/starfield + linearized `AgxTonemap` (`gamma = 2.2`) — CLOSED:** Removed the temporary `gamma = 1.0` workaround; 7-world sweep passes `7/7` PNGs (`660.14 ms`, `0` model/texture/audio failures, `Y_max = 244.9–254.6`, Nordic cobalt-twilight `6-1` aurora contrast `2.25–2.72×`, flush `3-1` molten-ember horizon glow).
- **Web `R5-03` (`draw_shader_texture_depth`) — CLOSED:** Wired into `GpuPassCanvas` + `bridge.mjs` WebGPU/WebGL2.
- **4-Platform targets landed (`PR #13` / `c97ffe0`):** Added `blood/apps/mango_win` (Windows D3D11 + WASAPI + Steam) and `blood/apps/mango_web` (freestanding zero-import Wasm32, `495,742 B` / `484.1 KiB`, `caps: []`, `test_caps: []`, `0` imports, phase-continuous stereo audio).
- **Stall-free Metal dynamic mesh ring (`v0.1.0-beta.7` / `4444403`) — CLOSED:** Added ARC-retained `FletchEpoch` and triple-buffered `vbufRing`/`ibufRing` storage on `FletchMeshSlot`, removing `sync_gpu_before_tex_mutate` from `fletch_mac_mesh_update` and `fletch_mac_mesh_set_tangents`. Verified on Apple Silicon M1 (`5708bd6`): **`68.62 FPS` cold / `67.23 FPS` warm**, `render_ms = 3.55 ms` (`−4.8%` vs `beta.6`), `encoders = 4`, `7/7` worlds (`665.64 ms`), zero vertex corruption across `mango`/`fish`/`spider`, `mango_steam --asan` `1/1` macOS, `37/37` ASan Linux, and `495,742 B` `0`-import `mango_web.wasm`.

### 4.3 Native Steam Desktop Exit Gate (Phases 0–4)

- [x] **Real asset decode:** `fletch/ktx2.blood` (`parse_ktx2_bytes` + `load_texture_ktx2_bytes`) decodes `72/72` `desktop/assets-blood/textures/*.ktx2` (`BC7+Zstd`, `50` `vkFormat=145` / `22` `vkFormat=146`, `supercompressionScheme = 2`), `fletch/meshopt.blood` + `model.blood` decode `48/48` `desktop/assets-blood/models/*.glb` (`0` Draco, `0` non-finite), and `P9` deep sanity passes on `mango.glb` and `axe_trap.glb`.
- [x] **Gamepad rumble / haptics:** `set_gamepad_vibration` implemented across Windows (`XInputSetState`), Linux (`evdev FF_RUMBLE`), Apple (`CoreHaptics`), and Web (`vibrationActuator`); `P8` passes `5/5` `InputState` checks.
- [x] **Lazy streaming MP3 + 3-stem phase sync:** `Mp3Stream` + `Mixer.load_music_mp3` + `Mixer.play_music_sync` verified across `50/50` MP3s (`1.97 MB` compressed vs `96.83 MB` eager PCM = `49.1×`), bit-exact streaming/seek parity (`0.0`), and `0.0`-frame drift across `16.0s` wrap at `1.12x` Wonder pitch.
- [x] **Hardware Metal visual parity across Worlds 1–7 (`>= 1:1`, `68.62 FPS`):** Verified on Apple Silicon M1 Metal (`v0.1.0-beta.7` / `5708bd6`): Stage `1-1` `68.62 FPS` cold / `67.23 FPS` warm (`render_ms = 3.55 ms`, `encoders = 4`), `7/7` worlds (`665.64 ms`, `0` fails), zero vertex corruption on `mango`/`fish`/`spider`, linearized `AgxTonemap` (`gamma = 2.2`), equirect sky-IBL gold (`G/R = 0.66–0.73`), `TBN`, translucent 128-seg aurora (`6-1`), and flush ember horizon (`3-1`).
- [ ] **Live Steam Overlay & Deck check:** Verify `Shift+Tab` overlay, floating Deck OSK, Workshop publish/query/subscribe/download, Share Lobbies (`+connect_lobby`), and Cloud `_meta.keys` merge against real Metal, Vulkan (Linux/SteamOS), and D3D11 swapchains (gated on Steamworks KYC approval).
- [x] **Parity suite green:** `parity_runner` passes `5/5` JSON fixtures (`stages_35.json`, `physics_traces_60hz.json`, `world1_render_parity_spec.json`, `creator_qr_pacing_parity.json`, `world_biomes_and_systems_parity.json`) in `50 ms` (`4,992 KiB` RSS), plus `42/42` Blood tests, `37/37` `--asan` tests (`0` leaks), `3/3 --prove` kernels (`2 proved, 0 checked` each), and `9/9 round4_probe`.

### 4.4 Web Cutover Exit Gate (Phase 5 — `mango_web` Wasm32)

- [x] **Multi-touch input:** `touchstart` / `touchmove` / `touchend` / `touchcancel` wired in `bridge.mjs` (`10`-point `WebInputPacketEx`) -> `set_touch_point` / `clear_touch_point`.
- [x] **Multi-gamepad forwarding:** Single-slot cap lifted; `attachWebInputListeners.pollGamepads()` and `web_host.blood` forward slots `0..3`.
- [x] **`location.hash` & `history.replaceState` helper:** `createWebHostHelpers()` adds hash-aware `urlParams`, `urlHash`, `setUrlHash`, and origin-checked `replaceUrl`.
- [x] **Tuned M15 GPU staging limits:** `M15_DEFAULT_LIMITS` raised (`maxD3=256`, `maxU3=256`, `maxTd=64`, `maxTp=4194304`, `maxSd3=128`, `maxD3x=256`, `maxInst=512`).
- [x] **Fix `R5-01` (P1 Web):** Verified in `v0.1.0-beta.4` (`c161585`): `W3C_STD_BTN_FOR_FLETCH` + `gp.buttons[6..7].value -> axes[4..5]` pass Node assertion checks.
- [x] **Fix `R5-02` (P2 Web):** Verified in `v0.1.0-beta.4` (`c161585`): `DOM_BTN_TO_MASK` maps `ev.button=2 -> Right`, `ev.button=1 -> Middle`, and ignores out-of-range button indices.
- [x] **Fix `R5-03` (P2 Web):** `draw_shader_texture_depth` wired into `GpuPassCanvas` + `bridge.mjs` WebGPU/WebGL2 in Fletch `v0.1.0-beta.6` (`a87ae2a`).
- [x] **Freestanding `mango_web.wasm` build (`PR #13` / `c97ffe0`):** Release Wasm32 (`--emit cdylib --release --opt z`) builds to **`495,742 B` (`484.1 KiB`)** with **`0` Wasm imports**, `caps: []`, `test_caps: []`, and `64`-byte `@repr(C)` `MangoWebState`.
- [ ] **Browser shell cutover & multi-browser QA:** Wire `mango_web.wasm` into minified `bridge.mjs` + `AudioWorklet` and verify World 1 payload `< 4.0 MB` and total `dist/ < 12.0 MB` across desktop Chromium, Firefox, iOS Safari, and Android Chrome, while keeping `src/about/`, `public/404.html`, `public/sw.js`, `public/manifest.webmanifest`, and GA4 Consent Mode v2 untouched static web assets.
