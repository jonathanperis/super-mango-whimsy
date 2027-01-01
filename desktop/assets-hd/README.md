# Native HD Craft Pack (`desktop/assets-hd/` -> `desktop/assets-blood/`)

This directory documents the **1K/512 `KTX2` (`UASTC` -> hardware `BC7`/`ASTC`)** PBR texture baking pipeline, Poisson-integrated **height maps**, shared craft micro-detail maps, and **`EXT_meshopt_compression` GLB models** packaged for the native Blood + Fletch desktop builds (`mango_linux`, `mango_mac`, `mango_win`).

Generated binaries are intentionally `.gitignore`d to keep git history compact and excluded from the web `dist/` bundle.

## Regenerate Locally (`$0.00` offline tooling)

1. Ensure `toktx` (Khronos KTX-Software v4.4.2) and `@gltf-transform/{core,extensions,functions}` + `meshoptimizer` are available under `~/.cache/smw-tools/` (or set `SMW_TOKTX_BIN` / `SMW_MESHOPT_TOOLS_DIR`).
2. Run:

```bash
bun run blood:bake:assets   # packs desktop/assets-blood/ (1K/512 KTX2 + meshopt GLB + MP3)
bun run blood:bake:hd       # rebuilds source HD KTX2 + meshopt GLB inputs
```

Budget target: `< 250 MB` total (`desktop/assets-blood/`).
