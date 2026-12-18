<h1 align="center">
  <img src="oxide.svg" width="84" alt="">
  <br>
  Discord Oxide
  <br>
</h1>

<h4 align="center">Client mods for Discord Phoenix on Windows x64 and Apple Silicon.</h4>

<p align="center">
  <img alt="Oxide 0.1.0" src="https://img.shields.io/badge/Oxide-0.1.0-3D7864?style=flat-square">
  <img alt="Discord Phoenix 2.0.101686" src="https://img.shields.io/badge/Discord_Phoenix-2.0.101686-5865F2?style=flat-square">
  <img alt="Node.js 24" src="https://img.shields.io/badge/Node.js-24-339933?style=flat-square">
</p>

## Overview

[Silent type](mods/silent-type.json) hides the animated dots on your avatar in the server member list and stops Phoenix from sending typing notifications. You can still see when other members type.

[Stream quality](mods/stream-quality.json) unlocks stream quality options that normally require Nitro or a boosted server. The client also treats the account as allowed to stream in HD quality.

[Voice channel double-click](mods/vc-double-click.json) requires two left clicks on the same voice channel in the server sidebar within 500 ms. This also applies to the current voice channel. Invites and keyboard shortcuts keep their usual behavior.

[Platform indicator](mods/platform-indicator.json) adds a device icon to Windows member rows when Phoenix includes a device in the accessible presence label. You can switch off individual device types. A generic online status leaves the row blank. Phoenix 2.0.101686 includes explicit mobile and VR labels. Desktop and web icons require explicit labels too.

The patcher builds Discord Oxide as a separate copy of Discord Development. It checks the original executable against the SHA-256 hashes in [phoenix.mjs](phoenix.mjs). A different Phoenix build or patch configuration can change that hash.

## Getting started

Install Node.js 24 and run the commands from the repository root. Oxide selects the host platform by default. Use `--platform windows` or `--platform macos` to override it. The aliases `win` and `osx` also work. You can check either platform and build the Windows folder on any host. Building and signing a macOS app requires macOS and the Xcode Command Line Tools.

Without `--output`, the patcher checks compatibility without writing files. Reuse an output path to replace a previous Oxide or Firebird build after verification. Choose a separate folder outside the source. The patcher rejects symbolic links and unrelated output folders.

### Windows x64

Run `node windows/compile.mjs` to build `Oxide.exe` on Windows. It uses the Windows .NET Framework compiler and WPF. Run the installer with Node.js 24 or newer available on PATH. Select **Install** to download the pinned package or **Browse** to select an extracted Phoenix folder. The installer verifies the download before extraction.

Use **Launch Discord** or open `%LOCALAPPDATA%\Discord Oxide\Discord Oxide.exe`. In User Settings, choose **Oxide** below Notifications. Phoenix draws the tab and page title. Oxide hosts the mod controls in a WPF pane below the title. Runtime changes apply immediately. For binary changes, quit Discord from the tray and reopen Discord Oxide.

On first install, Oxide copies mod preferences from a previous `Discord Firebird` installation in the same parent folder. Oxide saves subsequent changes in `.oxide\build.json`.

**Repair / update** reuses the installed client and preferences. Use **Browse** first to replace its source. **Uninstall** removes the Oxide folder, including mod preferences. Quit Discord before either action.

#### Command line

Use the folder containing `DiscordDevelopment.exe` and `discord-packaging.json` from [Discord's Phoenix Development 2.0.101686 package](https://development.dl2.discordapp.net/distro/phoenix/development/win/x64/2.0.101686/full.distro). To extract a downloaded `full.distro` in an empty folder, run these commands there.

```powershell
node -e "require('fs').createReadStream('full.distro').pipe(require('zlib').createBrotliDecompress()).pipe(require('fs').createWriteStream('phoenix.tar'))"
tar -xf phoenix.tar files
```

Back in the repository root, pass the extracted folder as `--source`. For example, if you extracted the package in `C:\Phoenix`, run

```powershell
node phoenix.mjs --source "C:\Phoenix\files"
node phoenix.mjs --platform windows --source "C:\Phoenix\files" --output "$env:LOCALAPPDATA\Discord Oxide"
```

You can omit `--source` for installations under `%LOCALAPPDATA%\DiscordPhoenix` or `%LOCALAPPDATA%\DiscordDevelopment`, including their `app-2.0.101686` subfolders. The edits invalidate the copy's original Windows signature. When cross-building on another platform, run `Build Oxide.cmd` once on Windows to compile the runtime. Opening the underlying `DiscordDevelopment.exe` directly skips runtime mods.

### macOS arm64

Put Discord Development 2.0.101686 in `/Applications`. Run these commands to check compatibility and build the app.

```sh
node phoenix.mjs
node phoenix.mjs --output "$HOME/Applications/Discord Oxide.app"
```

Use `--source "/path/to/Discord Development.app"` if you keep the original elsewhere.

Quit any running copy of Discord Development or Firebird before opening Discord Oxide. The apps use the same bundle identifier and may share profile data. The local signature can affect Keychain access, permissions and notifications. To switch back, quit the copy and open the original.

## Managing mods

Oxide enables the available mods by default. Run `node phoenix.mjs --list` to see their IDs and display names. Pass IDs on the command line to choose which mods start enabled. Older filename-based IDs still work.

On Windows, click a mod name or chevron to show its description and options. You can also focus the name and press Space. The switch on the right enables or disables the mod independently of its expanded state. Disabling a mod preserves its options.

For debugging on Windows, quit Oxide and open `Oxide Settings.cmd` in the output folder. Enter an option number to change it, then enter `S` to save or `Q` to cancel. Saving verifies the executable and writes the selected edits to the copy.

On macOS, open User Settings and choose Mods under Oxide. [Oxide](mods/sidebar.h) inserts the section into Phoenix's sidebar. The [controls](mods/page.h) use an AppKit view over the right pane. On first launch, Oxide copies existing Firebird preferences into `app.oxide.mods`. Quit and reopen Oxide to apply changes.

SilentType has separate switches for local dots and outgoing notifications. Other people can see you type if you turn off outgoing suppression, even if you hide your local dots.

Use `--no-settings` to apply fixed patches on disk. Without mod IDs, this applies SilentType and StreamQuality. This mode omits runtime mods and the settings UI. Open `DiscordDevelopment.exe` directly on Windows.

## Testing

Run `node --test`. To check SilentType in Discord, open the member list and type in a channel without sending. Your avatar should keep its usual status badge. Ask another member to check that they see no typing indicator. Send the message and check that you can see their typing indicator when they reply.

To check StreamQuality, open the Go Live modal in a voice channel. The HD upsell should be gone and the higher resolution and frame rate options should be selectable.

To check vcDoubleClick, click a voice channel once and wait a second. You should remain disconnected. Double-click the same row to join. Text channels and the chat button beside a voice channel should still open with one click.

## Adding mods

Give each manifest a stable `id` for settings and command-line selection and a `name` for display. For example, `"id": "platformIndicator"` appears as `"name": "Platform indicator"`. Changing the name preserves saved preferences. A manifest without an ID uses its filename without the extension.

### Windows runtime mods

Register the filename without the extension in the Windows mod list in [phoenix.mjs](phoenix.mjs). Add `mods/<file>.json` with the ID, name, description, settings, `"runtime": true` and `"patches": { "windows": [] }`. Add a public class in `mods/<file>.cs` that extends [Oxide.Mod](windows/Mod.cs) and returns the manifest ID. Rebuild the installer to include the mod. See [Platform indicator](mods/platform-indicator.cs) for a complete example.

| API | Behavior |
| --- | --- |
| `Start(Client)` | Runs when the Discord window becomes available or the mod is enabled. |
| `Setting<T>(key)` | Reads a Boolean or a choice string from this mod's preferences. |
| `Render(Frame)` | Receives visible member and voice rows in client coordinates. Use `frame.Decorate` for a member icon. |
| `Stop()` | Releases resources before disabling, reconfiguring or closing the mod. |

The framework renders controls from the manifest and restarts a running mod when its settings change. Keep callbacks short. The host queries AccessKit in the background and passes a snapshot to the UI thread.

### Binary patches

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

Both `default` and `when` must match a choice. Oxide stores the selected string and falls back to the default if a later build removes it. All patches still need distinct byte ranges. Oxide supplies the master switch for every mod, including mods without settings.

Run `node phoenix.mjs --list` to list available mods. Separate multiple mod IDs with spaces.

## Phoenix updates

On Windows, SilentType returns at the local typing function at file offset `0xd68dd30`. At `0xd27f26f`, it jumps to cleanup at `0xd27fa09` before Phoenix builds the typing request.

On Windows, [sidebar.mjs](windows/sidebar.mjs) reuses the Party Mode slot in Phoenix 2.0.101686. It moves section 13 into General and selects the empty page renderer. Verify the section lists, title, glyph and renderer tables for each new build. Repair and the debug editor restore the sidebar edits before validating the original executable hash.

On macOS, the sidebar hook runs at `0x2e92bc` after Phoenix builds its list of user settings. Verify the list layout, the string constructor at `0x7c15118` and the list grow function at `0x2dcc00` before moving to another build. Check the right pane at the default zoom and after resizing the window.

On this build, SilentType returns at the start of the local typing function at `0xb9f9ae8`. At `0xb767264`, it jumps to cleanup at `0xb767614` before Phoenix builds the typing request. Check both code paths on each new build before updating the offsets, expected bytes, tests and executable hash.

StreamQuality returns true at the stream quality requirement check and the HD stream permission check. On Windows these are at `0xc7f5d30` and `0xbc68f30`. On macOS they are at `0xde10c00` and `0xdabf980`.
