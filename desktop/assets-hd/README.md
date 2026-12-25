# Steam HD Craft Pack (`desktop/assets-hd/`)

This directory holds the decoupled **2K `KTX2` (`UASTC` -> hardware `BC7`/`ASTC`)** PBR texture pack, Poisson-integrated **height maps**, shared **1K craft micro-detail maps**, **Basis Universal transcoder** (`basis_transcoder.{js,wasm}`), and **`EXT_meshopt_compression` GLB models** packaged exclusively for **Super Mango Whimsy Studio** on Steam Desktop & Steam Deck via Electron `extraResources`.

Generated binaries (`textures/`, `models/`, `basis/`, `manifest.json`) are intentionally `.gitignore`d to keep git history compact and excluded from the web `dist/` bundle.

## Regenerate Locally (`$0.00` offline tooling)

1. Ensure `toktx` (Khronos KTX-Software v4.4.2) and `@gltf-transform/{core,extensions,functions}` + `meshoptimizer` + `draco3dgltf` are available under `~/.cache/smw-tools/` (or set `SMW_TOKTX_BIN` / `SMW_MESHOPT_TOOLS_DIR`).
2. Run:

```bash
bun run steam:bake:hd
```

Budget target: `< 250 MB` total (`desktop/assets-hd/`).
