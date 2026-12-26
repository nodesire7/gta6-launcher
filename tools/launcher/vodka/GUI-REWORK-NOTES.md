# GUI rework: Vodka Continued 1.0.2 official GUI + Chinese multi-track adapter

Branch: `rework/official-continued-gui` (do not merge `continued-official/` into shipping tree until wired).

## Integration status

The v2.35.1 adapter is wired to the imported GUI with the 1.1.1 launcher delta. See [review and verification](GUI-REVIEW.md). The original plan follows.

## Decision

The old fork's `src/main.ts` and old Rust backend are not the new GUI. The shipping replacement must start from the imported official 1.0.2 source tree:

- `tools/launcher/vodka/continued-official/launcher/src` — official modular frontend (84 TS files; Play/Settings/Saves/Mods/System and other real 1.0.2 views)
- `tools/launcher/vodka/continued-official/launcher/src-tauri` — official backend (53 commands)
- sibling `crates/` required by `launcher/src-tauri/build.rs` (`../../crates/larp-gpu/src/retired_shaders.rs`)

Do not rebuild the UI by stringing old renderers together under new CSS. v2.34.x is legacy and not the new GUI.

## Verified baseline

- official `tsc --noEmit`, `vite build`, `cargo +1.99.1-x86_64-pc-windows-msvc build --manifest-path .../src-tauri/Cargo.toml --release --locked` pass.
- official frontend tests: 529 passed, 0 failed (run from `.../continued-official/launcher` with `node --test tests/*.test.mjs`).
- baseline binary: `_work/vodka-continued-gui-real-target/release/larp-launcher.exe`, 21,676,032 bytes.

## Integration bridge plan

Keep official GUI/backend files as upstream. Add a separate adapter instead of editing their page code:

1. Add a Rust `gbt_bridge` module to official backend exposing our C# helper as a subprocess (our `tools/launcher/obj/GbtTools.exe --gbt <launcher exe> ...`).
2. Add a state field `tracks` to official `Bootstrap` plus a `tracks://changed` event, so the official Settings/System can show active track and a new official-styled Track page can list npx/amd/morebetter/vodka/vodka-rdna/vodka-continued/victory.
3. Route `start_process` / `load_settings` / `save_settings` / `pc_checks` for non-Continued tracks through bridge. For Vodka Continued directly delegate to official backend to keep all 1.0.2 UI semantics (one-long-page, VRAM fit, runtime batch, mod profiles, PCS setup, save import, benchmark, etc.).
4. Expose existing extra tools via an added official-styled "Extensions/修改器/模组" section using bridge actions (Menyoo, WorldSmith, Kerosene, VISE, Modmee, GTA6Master-Vodka, ViceHook, Leonida Map Tracker, NativeQuit, x3GPS) rather than old main.ts pages.
5. Reattach Chinese runtime: `vodka-continued-zh.exe` + `LARP_ZH_OVERLAY`/`LARP_LANGUAGE` in official launch command; MoreBetter zh + existing VodkaZh paths via bridge.
6. Validate all official tabs visually via WebView2 screenshots; then build a new exe and release (never label pre-bridge v2.34.x as real GUI).

## Adapter gap (official frontend needs 70 invoke commands; old Rust had 52)

Missing in old backend (31): begin_runtime_batch, build_diagnostics, cancel_runtime_batch, check_bundled_shaders, check_mod_update, check_save_folder, check_setup, create_desktop_shortcut, current_saves, edit_mod_profile, finish_close, game_displays, import_launcher_settings, import_save_slots, inspect_game_dir, install_compiler_ipc, is_bundled_shader_dir, link_mod, list_mod_profiles, load_vram_observed, open_runtime_folder, open_saves_folder, pc_setup_apply, pc_setup_preview, playtime_seconds, preview_save_import, previous_releases, remove_desktop_shortcut, reset_playtime, resolve_game_path, set_quit_game.

This is why pointing the official frontend at the old backend is not a small swap; it must use the official backend plus the bridge above.
