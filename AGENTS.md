# Discord Oxide

See the README for [Discord download](README.md#install-from-discord), [local builds](README.md#install-from-a-local-build) and [build commands](README.md#building-from-source).

Run Node.js 24 or newer from the repository root. Build each installer on its target platform. List shared modules in `package.mjs` and keep generated binaries out of Git.

## Windows runtime

Extend `Oxide.Mod`, declare settings in the JSON manifest and keep keys stable. Read accessibility data off the input thread. Phoenix draws the Oxide tab below Notifications and the title via `windows/sidebar.mjs`. Its unnamed pane matches `user-settings-content`. Check scrolling and resizing in Ash and Light.

Use `C:\Users\Jan Kramer\Coding\Sandbox\DiscordPhoenixPatcher\discord-phoenix-2.0.101686-win-x64` as a read-only `--source` on Jan's machine. Quit Discord from the tray before modifying `%LOCALAPPDATA%\Discord Oxide`.

## Verification

Run `node --test` and `node phoenix.mjs --source "<source folder>"` for a read-only compatibility check.

Test upgrades on a disposable copy. Check the source hash, saved preferences in `.oxide\build.json` and the debug editor after changing settings. Test voice clicks and member indicators while signed in to a server.

## Commits

After each completed change, commit it on `main` and push it to `origin/main`.
