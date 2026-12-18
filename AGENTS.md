# Discord Firebird

Firebird builds a modified copy of Discord Phoenix for Windows x64 and macOS arm64. See README.md for the pinned version and build commands.

## Local Windows folders

- `C:\Users\Jan Kramer\Coding\Sandbox\DiscordPhoenixPatcher\discord-phoenix-2.0.101686-win-x64` contains the extracted original Phoenix Development 2.0.101686 package. Use it as `--source` and keep it unchanged.
- `C:\Users\Jan Kramer\AppData\Local\Discord Firebird` contains the installed Firebird copy and saved preferences in `.firebird\build.json`. Quit Firebird before rebuilding that copy. Use a separate output folder for test builds.

## Verification

Run `node --test` and check compatibility with `node phoenix.mjs --source "<source folder>"`. Omit `--output` for a read-only check. Windows can check macOS package compatibility, but building and testing the signed app requires a Mac.
