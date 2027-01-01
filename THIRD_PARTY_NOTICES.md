# Third-party notices

Super Mango Whimsy's source code (`blood/`, `src/`, `scripts/`, `tests/`, and build
configuration) is proprietary (All Rights Reserved); see [`LICENSE`](LICENSE).
Public access to this repository is provided for viewing and reference only.
Creative assets and third-party components retain the terms listed below.

## Project-authored creative assets

Assets under `public/models/`, `public/textures/`, `public/audio/`, and
`public/ui/` (generated via this project's Blender 5.3 scripts, Nano Banana 3
PBR texture pipeline, and Gemini audio pipeline) are proprietary (All Rights
Reserved) under [`LICENSE`](LICENSE), separate from third-party components.

> **AI-generation provenance:** Textures under `public/textures/` and audio
> under `public/audio/` include AI-generated media produced with Google
> Nano Banana 3 and Gemini / Lyria 3 pipelines. Jurisdictional copyright rules
> for AI-generated outputs vary; All Rights Reserved applies to the extent
> copyright subsists in the authored creative composition and curation.

## Website and game fonts

| Typeface | File | Copyright | License |
|---|---|---|---|
| Fredoka | `public/fonts/fredoka-latin.woff2` | Copyright 2016 The Fredoka Project Authors | SIL Open Font License 1.1 (`public/fonts/OFL-Fredoka.txt`) |

The font is distributed alongside its full license text in
[`public/fonts/OFL-Fredoka.txt`](public/fonts/OFL-Fredoka.txt).

## Engine & toolchain dependencies

| Component | Source / Purpose | License |
|---|---|---|
| Blood toolchain (`v0.0.22`) | Systems language compiler for native & Wasm32 targets | See upstream repository (`anomalyco/blood`) |
| Fletch (`v0.1.0-beta.21`) | Cross-platform 3D/2D/audio/windowing engine (`blood/package.lock`) | See upstream repository (`jonathanperis/fletch`) |
