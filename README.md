<h1 align="center">
  <br>
  Discord Firebird
  <br>
</h1>

<h4 align="center">Client mods for Discord Phoenix on Windows x64 and Apple Silicon.</h4>

<p align="center">
  <img alt="Discord Phoenix 2.0.101686" src="https://img.shields.io/badge/Discord_Phoenix-2.0.101686-5865F2?style=flat-square">
  <img alt="Node.js 24" src="https://img.shields.io/badge/Node.js-24-339933?style=flat-square">
</p>

## Overview

[SilentType](mods/silent-type.json) hides the animated dots on your avatar in the server member list and stops Phoenix from sending typing notifications. You can still see when other members type.

[StreamQuality](mods/stream-quality.json) unlocks stream quality options that normally require Nitro or a boosted server. The client also treats the account as allowed to stream in HD quality.

[vcDoubleClick](mods/vc-double-click.json) requires two left clicks on the same voice channel in the server sidebar within 500 ms. This also applies to the current voice channel. Invites and keyboard shortcuts keep their usual behavior.

The patcher builds Discord Firebird as a separate copy of Discord Development. It checks the original executable against the SHA-256 hashes in [phoenix.mjs](phoenix.mjs). A different Phoenix build or patch configuration can change that hash.

## Getting started

Install Node.js 24 and run the commands from `discord/`. Firebird selects the host platform by default. Use `--platform windows` or `--platform macos` to override it. The aliases `win` and `osx` also work. You can check either platform and build the Windows folder on any host. Building and signing a macOS app requires macOS and the Xcode Command Line Tools.

Without `--output`, the patcher checks compatibility without writing files. Reuse an output path to replace a previous Firebird build after verification. Choose a separate folder outside the source. The patcher rejects symbolic links and unrelated output folders.

### Windows x64

Use the folder containing `DiscordDevelopment.exe` and `discord-packaging.json` from [Discord's Phoenix Development 2.0.101686 package](https://development.dl2.discordapp.net/distro/phoenix/development/win/x64/2.0.101686/full.distro). To extract a downloaded `full.distro` in an empty folder, run these commands there.

```powershell
node -e "require('fs').createReadStream('full.distro').pipe(require('zlib').createBrotliDecompress()).pipe(require('fs').createWriteStream('phoenix.tar'))"
tar -xf phoenix.tar files
```

Back in `discord/`, pass the extracted folder as `--source`. For example, if you extracted the package in `C:\Phoenix`, run

```powershell
node phoenix.mjs --source "C:\Phoenix\files"
node phoenix.mjs --platform windows --source "C:\Phoenix\files" --output "$env:LOCALAPPDATA\Discord Firebird"
```

You can omit `--source` for installations under `%LOCALAPPDATA%\DiscordPhoenix` or `%LOCALAPPDATA%\DiscordDevelopment`, including their `app-2.0.101686` subfolders. Quit the original and launch `Firebird.cmd` in the output folder. Keep the helper files alongside it. The edits invalidate the copy's original Windows signature.

When vcDoubleClick is enabled, the launcher starts a Windows PowerShell helper that installs a low-level mouse hook until Firebird exits. It checks the process under the pointer before querying Firebird's accessibility tree. If the lookup takes longer than 100 ms, the click passes through. Opening `DiscordDevelopment.exe` directly bypasses vcDoubleClick.

### macOS arm64

Put Discord Development 2.0.101686 in `/Applications`. Run these commands to check compatibility and build the app.

```sh
node phoenix.mjs
node phoenix.mjs --output "$HOME/Applications/Discord Firebird.app"
```

Use `--source "/path/to/Discord Development.app"` if you keep the original elsewhere.

Quit Discord Development or the previous SilentType copy before opening Discord Firebird. Both copies use the same bundle identifier and may share profile data. The local signature can affect Keychain access, permissions and notifications. To switch back, quit the copy and open the original.

## Managing mods

Firebird includes Settings and enables all three mods by default. To choose a different set of initially enabled mods, pass their IDs on the command line. Disabling a mod preserves its individual settings.

On Windows, quit Firebird and open `Firebird Settings.cmd` in the output folder. Enter an option number to change it, then enter `S` to save or `Q` to cancel. Saving verifies the executable and writes the selected edits to the copy. Rebuilding in the same folder preserves your choices.

On macOS, open User Settings and choose Mods under Firebird. [Firebird](mods/sidebar.h) inserts the section into Phoenix's sidebar. The [controls](mods/page.h) use an AppKit view over the right pane. Firebird saves your choices in the `app.firebird.mods` preferences domain. Quit and reopen Firebird to apply them through the signed native library at startup.

SilentType has separate switches for local dots and outgoing notifications. Other people can see you type if you turn off outgoing suppression, even if you hide your local dots.

Use `--no-settings` to skip the manager and apply the selected mods with their default settings on disk. Without mod IDs, this applies SilentType and StreamQuality. This mode omits vcDoubleClick and the Windows launcher. Open `DiscordDevelopment.exe` directly on Windows.

## Testing

Run `node --test` in `discord/`. To check SilentType in Discord, open the member list and type in a channel without sending. Your avatar should keep its usual status badge. Ask another member to check that they see no typing indicator. Send the message and check that you can see their typing indicator when they reply.

To check StreamQuality, open the Go Live modal in a voice channel. The HD upsell should be gone and the higher resolution and frame rate options should be selectable.

To check vcDoubleClick, click a voice channel once and wait a second. You should remain disconnected. Double-click the same row to join. Text channels and the chat button beside a voice channel should still open with one click.

## Adding mods

Add a JSON file in [mods](mods/) and register its filename without the extension in `mods` in [phoenix.mjs](phoenix.mjs). Provide separate `patches.macos` and `patches.windows` arrays. Each patch needs a file offset and equal-length hex strings in disk byte order. The [framework](framework.mjs) checks the expected bytes and rejects overlapping edits before changing the executable.

For optional switches, add a `settings` object like the one in [SilentType](mods/silent-type.json). Each key needs a `label` and a boolean `default`. Set `setting` on each patch that the switch controls. Patches without a key apply whenever the mod is enabled. Keep keys stable across builds so saved preferences still match. Settings validates all patches together, including disabled ones.

For a dropdown, declare the choices and use `when` on each patch that depends on the dropdown. This example uses illustrative bytes.

```json
{
  "name": "Example",
  "settings": {
    "mode": { "label": "Mode", "choices": ["Normal", "Quiet"], "default": "Normal" }
  },
  "patches": {
    "macos": [
      { "offset": 0, "before": "01", "after": "00", "setting": "mode", "when": "Quiet" }
    ],
    "windows": [
      { "offset": 1, "before": "02", "after": "00", "setting": "mode", "when": "Quiet" }
    ]
  }
}
```

Both `default` and `when` must match a choice. Firebird stores the selected string and falls back to the default if a later build removes it. All patches still need distinct byte ranges. Firebird supplies the master switch for every mod, including mods without settings.

Run `node phoenix.mjs --list` to list available mods. Separate multiple mod IDs with spaces.

## Phoenix updates

On Windows, SilentType returns at the local typing function at file offset `0xd68dd30`. At `0xd27f26f`, it jumps to cleanup at `0xd27fa09` before Phoenix builds the typing request.

On macOS, the sidebar hook runs at `0x2e92bc` after Phoenix builds its list of user settings. Verify the list layout, the string constructor at `0x7c15118` and the list grow function at `0x2dcc00` before moving to another build. Check the right pane at the default zoom and after resizing the window.

On this build, SilentType returns at the start of the local typing function at `0xb9f9ae8`. At `0xb767264`, it jumps to cleanup at `0xb767614` before Phoenix builds the typing request. Check both code paths on each new build before updating the offsets, expected bytes, tests and executable hash.

StreamQuality returns true at the stream quality requirement check and the HD stream permission check. On Windows these are at `0xc7f5d30` and `0xbc68f30`. On macOS they are at `0xde10c00` and `0xdabf980`.
