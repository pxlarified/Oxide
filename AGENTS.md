# Discord Firebird

Firebird builds a modified copy of Discord Phoenix for Windows x64 and macOS arm64. See README.md for the pinned version and build commands.

## Windows runtime

Run commands from the repository root with Node.js 24 or newer. Build the installer with `node windows/compile.mjs` on Windows x64. Keep generated binaries outside Git. The installer embeds the framework, manifests, runtime sources and XAML. Include new runtime files in the compiler resource list.

Windows mods extend `Firebird.Mod`. Declare their switches and choices in the JSON manifest. Keep settings keys stable when changing defaults. Read Phoenix accessibility information off the input thread. Phoenix owns the Firebird tab and title through `windows/sidebar.mjs`. Its empty renderer exposes an unnamed pane with the same bounds as `user-settings-content`. Verify Firebird is a native TabItem below Notifications and check scrolling, resizing and theme changes in Ash and Light.

## Local Windows folders

- `C:\Users\Jan Kramer\Coding\Sandbox\DiscordPhoenixPatcher\discord-phoenix-2.0.101686-win-x64` contains the extracted original Phoenix Development 2.0.101686 package. Use it as `--source` and keep it unchanged.
- `C:\Users\Jan Kramer\AppData\Local\Discord Firebird` contains the installed Firebird copy and saved preferences in `.firebird\build.json`. Quit Firebird before rebuilding that copy. Use a separate output folder for test builds.

## Verification

Run `node --test` and check compatibility with `node phoenix.mjs --source "<source folder>"`. Omit `--output` for a read-only check. Windows can check macOS package compatibility, but building and testing the signed app requires a Mac.

Test upgrades with a disposable copy of a previous installation. Use Quit Discord in the tray before repair, restart or uninstall. Verify saved preferences, the source hash, and the debug editor after a settings change. A signed-in Phoenix client with server access is required to check voice clicks and live member indicators.
