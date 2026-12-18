<h1 align="center">
  <br>
  Discord Firebird
  <br>
</h1>

<h4 align="center">Client mods for Discord Phoenix on Apple Silicon.</h4>

<p align="center">
  <img alt="Discord Phoenix 2.0.101686" src="https://img.shields.io/badge/Discord_Phoenix-2.0.101686-5865F2?style=flat-square">
  <img alt="Node.js 24" src="https://img.shields.io/badge/Node.js-24-339933?style=flat-square">
</p>

## Overview

[SilentType](mods/silent-type.json) hides the animated dots on your avatar in the server member list and stops Phoenix from sending typing notifications. You can still see when other members type.

The patcher builds Discord Firebird as a separate copy of Discord Development. It checks the original executable against the SHA-256 hash in [phoenix.mjs](phoenix.mjs). A different Phoenix build or patch configuration can change that hash.

## Getting started

Install Node.js 24 and put Discord Development 2.0.101686 in `/Applications`. Run these commands in `discord/` to check compatibility and build the app.

```sh
node phoenix.mjs silent-type
node phoenix.mjs silent-type --output "$HOME/Applications/Discord Firebird.app"
```

Use `--source "/path/to/Discord Development.app"` if you keep the original elsewhere. Choose an unused output path. Without `--output`, the patcher checks the selected mods without writing files.

Quit Discord Development or the previous SilentType copy before opening Discord Firebird. Both copies use the same bundle identifier and may share profile data. The local signature can affect Keychain access, permissions and notifications. To switch back, quit the copy and open the original.

## Testing

Run `node --test` in `discord/`. To check SilentType in Discord, open the member list and type in a channel without sending. Your avatar should keep its usual status badge. Ask another member to check that they see no typing indicator. Send the message and check that you can see their typing indicator when they reply.

## Adding mods

Add a JSON file in [mods](mods/) and register its filename without the extension in `build.mods` in [phoenix.mjs](phoenix.mjs). Each patch needs a file offset and equal-length hex strings in disk byte order. The [framework](framework.mjs) checks the expected bytes and rejects overlapping edits before changing the executable.

Run `node phoenix.mjs --list` to list available mods. Pass multiple mod IDs separated by spaces to build them together.

## Phoenix updates

An update can remove the patches. On this build, SilentType returns at the start of the local typing function at `0xb9f9ae8`. At `0xb767264`, it jumps to cleanup at `0xb767614` before Phoenix builds the typing request. Check both code paths on each new build before updating the offsets, expected bytes, tests and executable hash.
