# Super Mango Whimsy Studio — Steam Store & Steamworks Launch Kit

## 1. Steam Direct Cutover Checklist (Manual Owner Actions)

1. Pay the **$100 USD** Steam Direct fee in Steamworks Partner Portal and receive your production `AppID`.
2. Replace `480` in:
   - `desktop/steam_appid.txt`
   - `desktop/steam/app_build.vdf` (`appid`, `481` -> `AppID+1`, `482` -> `AppID+2`, `483` -> `AppID+3`)
   - `desktop/steam/depot_win.vdf` (`DepotID`)
   - `desktop/steam/depot_linux.vdf` (`DepotID`)
   - `desktop/steam/depot_mac.vdf` (`DepotID`)
3. Configure GitHub Actions repository secrets (for `.github/workflows/steam-build.yml`):
   - `STEAM_APP_ID`: production AppID
   - `STEAM_USERNAME`: Steamworks build account username
   - `STEAM_CONFIG_VDF`: base64/text `config.vdf` generated via `steamcmd` Steam Guard login
   - Optional macOS signing & notarization (`mango_mac` `.app` bundle): `APPLE_CERT_P12`, `APPLE_CERT_PASSWORD`, `APPLE_SIGN_IDENTITY`, `APPLE_NOTARY_APPLE_ID`, `APPLE_NOTARY_TEAM_ID`, `APPLE_NOTARY_PASSWORD`
   - Optional Windows Authenticode signing (`mango_win.exe`): `WIN_CERT_PFX`, `WIN_CERT_PASSWORD`
4. Trigger `.github/workflows/steam-build.yml` manually via `workflow_dispatch` (or push tag `v1.0.0`).
   - Pass `runtime=electron` (default) to upload `steam-{linux,win,macos}-unpacked`, or `runtime=native` to upload the native Blood artifacts (`mango-native-{linux,macos,windows}` including `Super Mango Whimsy.app`).
   - For packaged native launches, set `MANGO_STEAM_APP_ID=<PRODUCTION_APPID>` and `MANGO_PACKAGED=1` so `SteamAPI_RestartAppIfNecessary` enforces ownership and disables mock Workshop seeding when online.
   - Note: this workflow never runs on pushes to `main`, conserving private GitHub Actions minutes.
5. Publish your **Coming Soon** store page at least **14 days** before launch.

## 2. Steam Store Capsule Art Specs (`scripts/capture-steam-capsules.mjs`)

Run `bun scripts/capture-steam-capsules.mjs` after `bun run build` to capture raw 3D diorama renders into `desktop/steam/capsules/`:

| Asset | File | Dimensions | Notes |
| --- | --- | --- | --- |
| Header Capsule | `header_920x430.png` | `920 × 430` | World 1 / Studio hero framing with crisp logo overlay room |
| Main Capsule | `main_1232x706.png` | `1232 × 706` | Starlight Dreamspire / Sunpetal showcase frame |
| Small Capsule | `small_462x174.png` | `462 × 174` | Tight Mango + diorama silhouette crop |
| Library Hero | `library_hero_1920x620.png` | `1920 × 620` | Textless ultra-wide diorama backdrop |

## 3. Steamworks Achievements (20 Unique API Names)

Enter these exact API names inside **Steamworks -> Stats & Achievements -> Achievements**:

| # | API Name | Category | Display Name | Description |
| ---: | --- | --- | --- | --- |
| 1 | `ach_first_clear` | Player | First Star | Clear any stage and claim the Goal Star. |
| 2 | `ach_s_rank` | Player | Clay Virtuoso | Earn an S-Rank on any stage. |
| 3 | `ach_no_damage` | Player | Untouched | Clear a stage without taking damage. |
| 4 | `ach_speedrun_par` | Player | Ahead of Par | Clear a stage at or under par time. |
| 5 | `ach_all_wonder_coins` | Player | Coin Whisperer | Collect every Wonder Coin in a single stage. |
| 6 | `ach_wonder_seed` | Player | Whimsy Harvester | Claim a Whimsy Wonder Seed. |
| 7 | `ach_key_master` | Player | Key Master | Collect a Golden Key to unlock a Goal Star. |
| 8 | `ach_pswitch_pro` | Player | Switcheroo | Activate a timed Blue Clay P-Switch. |
| 9 | `ach_stomp_combo_25` | Player | Springy Boots | Stomp 25 enemies across your runs. |
| 10 | `ach_seven_worlds` | Player | World Hopper | Clear at least one stage in all 7 Worlds. |
| 11 | `ach_thirty_five_master` | Player | Grand Curator | Clear all 35 official reference stages. |
| 12 | `ach_celestial_finale` | Player | Dreamspire Crown | Clear Stage 7-5: Celestial Grand Finale. |
| 13 | `ach_first_save` | Creator | Blueprint Saved | Save a custom stage inside Level Studio. |
| 14 | `ach_verified_creator` | Creator | Proof Positive | Clear-verify your own stage in Level Studio. |
| 15 | `ach_workshop_publisher` | Creator | On the Workshop | Publish a stage to Steam Workshop. |
| 16 | `ach_workshop_remixer` | Creator | Remix Artist | Remix a community stage from Steam Workshop. |
| 17 | `ach_pack_architect` | Creator | Pack Architect | Save or publish a Course Pack with 5+ stages. |
| 18 | `ach_grand_pack_20` | Creator | Anthology Builder | Save or publish a full 20-stage Course Pack. |
| 19 | `ach_atmosphere_artist` | Creator | Mood Sculptor | Save a stage with custom atmosphere or strata overrides. |
| 20 | `ach_trigger_engineer` | Creator | Locksmith | Save a stage featuring Keys or P-Switches. |

## 4. Steamworks Stats (11 INT Stats)

| # | API Name | Default | Aggregated |
| ---: | --- | ---: | --- |
| 1 | `stages_cleared` | `0` | Yes |
| 2 | `stages_saved` | `0` | Yes |
| 3 | `workshop_published` | `0` | Yes |
| 4 | `coins_collected` | `0` | Yes |
| 5 | `wonder_coins_collected` | `0` | Yes |
| 6 | `enemies_stomped` | `0` | Yes |
| 7 | `no_damage_clears` | `0` | Yes |
| 8 | `s_rank_clears` | `0` | Yes |
| 9 | `keys_collected` | `0` | Yes |
| 10 | `p_switches_triggered` | `0` | Yes |
| 11 | `packs_created` | `0` | Yes |

## 5. Rich Presence Localization Tokens (`richpresence_english.vdf`)

- `#Status_Playing` -> `Playing {#phase_code} - {#stage_name}`
- `#Status_Building` -> `Building in {#biome_name}`
- `#Status_Playtesting` -> `Playtesting in {#biome_name}`
- `#Status_Endless` -> `Endless Challenge · Streak {#streak} in {#biome_name}`

## 6. Steam Deck Verified Hardware Checklist

- [ ] Controller glyphs auto-switch to Steam Deck icons (`getControllerType() === 'SteamDeckController'`)
- [ ] `Shift+Tab` Steam Overlay renders smoothly via `electronEnableSteamOverlay()`
- [ ] Floating on-screen keyboard (`showFloatingGamepadTextInput`) opens on stage name & Workshop description inputs
- [ ] Full-Screen Play Mode (`F11` / Play button) runs at steady 1280×800 / 60 fps
- [ ] Sleep / Resume restores WebGL2 context and audio cleanly with zero crash
- [ ] Offline Workshop playback loads cached subscribed stages without network
- [ ] Zero external donation or web links visible in Steam mode (`dist-steam/`)
