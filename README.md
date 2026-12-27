<h1 align="center">
  <img src="oxide.svg" width="84" alt="">
  <br>
  Discord Oxide
  <br>
</h1>

<h4 align="center">Client mods for Discord Phoenix on Windows x64 and Apple Silicon.</h4>

<p align="center">
  <a href="project.properties"><img alt="Oxide version" src="https://img.shields.io/badge/dynamic/regex?url=https%3A%2F%2Fraw.githubusercontent.com%2Fpxlarified%2FOxide%2Fmain%2Fproject.properties&amp;search=version%3D(.%2B)&amp;replace=%241&amp;label=Oxide&amp;color=3D7864&amp;style=flat-square"></a>
  <img alt="Discord Phoenix Development" src="https://img.shields.io/badge/Discord_Phoenix-Development-5865F2?style=flat-square">
  <img alt="Node.js 24" src="https://img.shields.io/badge/Node.js-24-339933?style=flat-square">
</p>

## Getting started

The installer has the green Oxide icon. It accepts any version of Discord Phoenix Development and patches a separate copy. The installed app uses the standard Discord icon.

Discord updates can move the code a mod changes. Oxide reports patch failures during installation and keeps each mod's switch and saved preferences. On Windows, quit Oxide and open `Oxide Settings.cmd` in the installation folder to manage mods if the settings tab is unavailable.

Quit Discord before you start. On Windows, right-click the tray icon and choose **Quit Discord**. Download and open the installer for your platform.

| Platform | Download | Open |
| --- | --- | --- |
| Windows x64 | [Oxide.exe](https://github.com/pxlarified/Oxide/releases/latest/download/Oxide.exe) | Run the installer. |
| macOS on Apple Silicon | [Oxide.dmg](https://github.com/pxlarified/Oxide/releases/latest/download/Oxide.dmg) | Open the disk image and double-click **Oxide Installer**. |

Both installers include Node.js and the mod runtime. macOS may block the locally signed installer on first open because it lacks Apple notarization.

### Update Oxide

The installer and Discord Oxide check GitHub for a newer stable release when they start. Accept the prompt to download the installer and open it after Oxide verifies its SHA-256 digest. Keep the app open until the new installer appears.

Quit Discord and close any older installer. Choose your Phoenix source in the new installer and click **Update**. If the check fails, you can still use the download links above.

### Install from Discord

The built-in download works without Phoenix access. Oxide runs a pinned [DiscordPhoenixPatcher](https://github.com/Vendicated/DiscordPhoenixPatcher) commit on it to remove the access gate and enable Experiments.

1. Under **Phoenix source**, leave **Download from Discord** selected. If you picked a local source, click **Reset**.
2. Click **Install**. Oxide downloads the latest Phoenix build and the patcher, verifies the package, patches it and applies compatible mods.
3. Click **Launch Discord** and sign in.

### Install from a local build

If you use a local [DiscordPhoenixPatcher](https://github.com/Vendicated/DiscordPhoenixPatcher) build, start with its desktop output for your platform.

1. Extract the build if it's zipped. Keep the files together in a folder outside the Oxide installation.
2. Under **Phoenix source**, click **Browse**.
   - On Windows, select the folder containing both `DiscordDevelopment.exe` and `discord-packaging.json`.
   - On macOS, select `Discord Development.app` inside the output folder.
3. Check that **Local installation** shows the correct path. Click **Install**, then **Launch Discord**.

### Open Discord Oxide

In **User Settings**, choose **Oxide** below Notifications on Windows or **Mods** under **Oxide** on macOS.

To launch Oxide later, open `%LOCALAPPDATA%\Discord Oxide\Discord Oxide.exe` on Windows or `~/Applications/Discord Oxide.app` on macOS. On Mac, quit Discord Development before opening Oxide. The apps share a bundle identifier and may share profile data.

### Updating or removing Oxide

Quit Discord and run the latest installer. Windows checks Discord's Phoenix manifest on each update. It downloads a newer build when available and reuses the installed copy if it is already current or newer. Use **Browse** to choose a local build. On macOS, use **Browse** again for a local build or leave **Download from Discord** selected for a fresh download. Select **Update to v…** or **Repair / update** to keep your mod preferences.

**Uninstall** asks for confirmation before removing the Oxide copy. Windows removes the preferences stored inside the installation. macOS keeps your preferences in `app.oxide.mods`.

## Managing mods

Oxide enables all available mods by default. On Windows, click a mod name or chevron to show its options. You can also focus the name and press Space. The switch on the right turns the mod on or off and preserves its options. Runtime changes apply immediately. For patch changes, select **Restart now** in the red banner under **Mods**.

On macOS, quit and reopen Oxide to apply changes.

[Silent type](mods/silent-type.json) hides the animated dots on your avatar in the server member list and stops Phoenix from sending typing notifications. You can still see when other members type.

SilentType has separate switches for local dots and outgoing notifications. Other people can see you type if you turn off outgoing suppression, even if you hide your local dots.

[Stream quality](mods/stream-quality.json) unlocks stream quality options that normally require Nitro or a boosted server. The client also treats the account as allowed to stream in HD quality.

[Voice channel double-click](mods/vc-double-click.json) requires two left clicks on the same voice channel in the server sidebar within 500 ms. This also applies to the current voice channel. Invites and keyboard shortcuts keep their usual behavior.

[Platform indicator](mods/platform-indicator.json) adds a device icon to Windows member rows when Phoenix includes a device in the accessible presence label. You can switch off individual device types. A generic online status leaves the row blank. Phoenix 2.0.101686 includes explicit mobile and VR labels. Desktop and web icons require explicit labels too.

## For developers

### Building from source

Install Node.js 24 and run the commands from the repository root. Oxide selects the host platform by default. Use `--platform windows` or `--platform macos` to override it. The aliases `win` and `osx` also work. You can check either platform and build the Windows folder on any host. Building and signing a macOS app requires macOS and the Xcode Command Line Tools.

Without `--output`, the patcher checks compatibility without writing files. It exits with an error if a patch or the settings sidebar does not match. Runtime mods still need a signed-in client check. Reuse an output path to replace a previous Oxide or Firebird build after verification. Choose a separate folder outside the source. The patcher rejects symbolic links and unrelated output folders.

The installer verifies the package size and SHA-256 against Discord's latest Phoenix manifest. For both downloaded and local builds, Oxide checks the channel, architecture and expected bytes for each mod. Windows records the original executable's SHA-256 to verify later repairs and settings changes.

#### Building the installers

Use an official Node.js 24 distribution with its license file. Run the build on the target platform.

| Platform | Command | Requirements | Output |
| --- | --- | --- | --- |
| Windows x64 | `node windows/compile.mjs` | .NET Framework compiler and WPF | `Oxide.exe` |
| macOS arm64 | `node macos/compile.mjs` | Xcode Command Line Tools | `Oxide.dmg` |

Both native windows read their state from `install.mjs`. It selects the source, verifies the package download, runs the patcher and handles removal. `package.mjs` lists the shared modules and mod manifests to bundle.

On Windows, Phoenix draws the tab and page title. Oxide hosts the mod controls in a WPF pane below the title and saves preferences in `.oxide\build.json`. On first install, Oxide imports preferences from a previous Discord Firebird installation in the same parent folder.

#### Windows command line

Use the folder containing `DiscordDevelopment.exe` and `discord-packaging.json`. To get the latest package, download `full.url` from [Discord's Windows x64 manifest](https://updates.discord.com/distributions/phoenix/manifests/latest?platform=win&arch=x64&channel=development). To extract a downloaded `full.distro` in an empty folder, run these commands there.

```powershell
node -e "require('fs').createReadStream('full.distro').pipe(require('zlib').createBrotliDecompress()).pipe(require('fs').createWriteStream('phoenix.tar'))"
tar -xf phoenix.tar files
```

Back in the repository root, pass the extracted folder as `--source`. For example, if you extracted the package in `C:\Phoenix`, run

```powershell
node phoenix.mjs --source "C:\Phoenix\files"
node phoenix.mjs --platform windows --source "C:\Phoenix\files" --output "$env:LOCALAPPDATA\Discord Oxide"
```

You can omit `--source` for installations under `%LOCALAPPDATA%\DiscordPhoenix` or `%LOCALAPPDATA%\DiscordDevelopment`. Oxide checks versioned `app-*` subfolders newest first. The edits invalidate the copy's original Windows signature. When cross-building on another platform, run `Build Oxide.cmd` once on Windows to compile the runtime. Opening the underlying `DiscordDevelopment.exe` directly skips runtime mods.

#### macOS arm64

Put Discord Development in `/Applications`. Run these commands to check compatibility and build the app.

```sh
node phoenix.mjs
node phoenix.mjs --output "$HOME/Applications/Discord Oxide.app"
```

Use `--source "/path/to/Discord Development.app"` if you keep the original elsewhere.

Quit any running copy of Discord Development or Firebird before opening Discord Oxide. The apps use the same bundle identifier and may share profile data. The local signature can affect Keychain access, permissions and notifications. To switch back, quit the copy and open the original.

[Oxide](mods/sidebar.h) inserts the section into Phoenix's sidebar. The [controls](mods/page.h) use an AppKit view over the right pane. On first launch, Oxide copies existing Firebird preferences into `app.oxide.mods`.

### Mod selection and debugging

Run `node phoenix.mjs --list` to see mod IDs and display names. Pass IDs on the command line to choose which mods start enabled. Separate multiple IDs with spaces. Older filename-based IDs still work.

For debugging on Windows, quit Oxide and open `Oxide Settings.cmd` in the output folder. Enter an option number to change it, then enter `S` to save or `Q` to cancel. Saving verifies the executable and writes the selected edits to the copy.

Use `--no-settings` to apply fixed patches on disk. This mode requires every selected patch to match. Without mod IDs, this applies SilentType and StreamQuality. This mode omits runtime mods and the settings UI. Open `DiscordDevelopment.exe` directly on Windows.

### Publishing a release

Increase `version` in [project.properties](project.properties), for example to `version=0.1.2`. When the change reaches `main`, GitHub Actions runs the tests and builds the installers on Windows and macOS. Once both builds succeed, it publishes `Oxide.exe` and `Oxide.dmg` in the same [release](https://github.com/pxlarified/Oxide/releases). The first release lists all commits. Later releases list commits since the previous release.

### Testing

Run `node --test`. To check SilentType in Discord, open the member list and type in a channel without sending. Your avatar should keep its usual status badge. Ask another member to check that they see no typing indicator. Send the message and check that you can see their typing indicator when they reply.

To check StreamQuality, open the Go Live modal in a voice channel. The HD upsell should be gone and the higher resolution and frame rate options should be selectable.

To check vcDoubleClick, click a voice channel once and wait a second. You should remain disconnected. Double-click the same row to join. Text channels and the chat button beside a voice channel should still open with one click.

### Adding mods

Give each manifest a stable `id` for settings and command-line selection and a `name` for display. For example, `"id": "platformIndicator"` appears as `"name": "Platform indicator"`. Changing the name preserves saved preferences. A manifest without an ID uses its filename without the extension.

#### Windows runtime mods

Register the filename without the extension in the Windows mod list in [settings.mjs](settings.mjs). Add `mods/<file>.json` with the ID, name, description, settings, `"runtime": true` and `"patches": { "windows": [] }`. Add a public class in `mods/<file>.cs` that extends [Oxide.Mod](windows/Mod.cs) and returns the manifest ID. Rebuild the installer to include the mod. See [Platform indicator](mods/platform-indicator.cs) for a complete example.

| API | Behavior |
| --- | --- |
| `Start(Client)` | Runs when the Discord window becomes available or the mod is enabled. |
| `Setting<T>(key)` | Reads a Boolean or a choice string from this mod's preferences. |
| `Render(Frame)` | Receives visible member and voice rows in client coordinates. Use `frame.Decorate` for a member icon. |
| `Stop()` | Releases resources before disabling, reconfiguring or closing the mod. |

The framework renders controls from the manifest and restarts a running mod when its settings change. Keep callbacks short. The host queries AccessKit in the background and passes a snapshot to the UI thread.

#### Binary patches

Add a JSON file in [mods](mods/) and register its filename without the extension in `modCatalog` in [settings.mjs](settings.mjs). Provide separate `patches.macos` and `patches.windows` arrays. Each patch needs a file offset and equal-length hex strings in disk byte order. The [framework](framework.mjs) checks the expected bytes and rejects overlapping edits before changing the executable.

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

### Phoenix updates

Oxide checks the expected bytes for Silent type, Stream quality and the settings sidebar on Windows and macOS. Phoenix 2.0.101991 and 2.0.102043 each use a separate layout for all three. Windows records the matching sidebar layout so repairs and the settings editor can reverse the edits. The macOS runtime uses the layout to select the correct stack offsets and selection register.

The offsets below describe Phoenix 2.0.101686. On Windows, SilentType returns at the local typing function at file offset `0xd68dd30`. At `0xd27f26f`, it jumps to cleanup at `0xd27fa09` before Phoenix builds the typing request.

On Windows, [sidebar.mjs](windows/sidebar.mjs) reuses the Party Mode slot in Phoenix 2.0.101686. It moves section 13 into General and selects the empty page renderer. Verify the section lists, title, glyph and renderer tables for each new build. Repair and the debug editor restore the sidebar edits before validating the original executable hash.

On macOS, the sidebar hook runs at `0x2e92bc` after Phoenix builds its list of user settings. Verify the list layout, the string constructor at `0x7c15118` and the list grow function at `0x2dcc00` before moving to another build. Check the right pane at the default zoom and after resizing the window.

On this build, SilentType returns at the start of the local typing function at `0xb9f9ae8`. At `0xb767264`, it jumps to cleanup at `0xb767614` before Phoenix builds the typing request. Check both code paths on each new build before updating the offsets, expected bytes and tests.

StreamQuality returns true at the stream quality requirement check and the HD stream permission check. On Windows these are at `0xc7f5d30` and `0xbc68f30`. On macOS they are at `0xde10c00` and `0xdabf980`.
