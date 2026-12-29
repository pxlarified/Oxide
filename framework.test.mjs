import { modCatalog, settingsCatalog } from './settings.mjs';
import assert from 'node:assert/strict';
import { hash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { applyMods, enabledMods, matchesPatches, modPreferences } from './framework.mjs';
import { withSidebar } from './windows/sidebar.mjs';
import { oxideVersion, targetPlatform } from './phoenix.mjs';
import { canReusePhoenix, installerState } from './install.mjs';
import { assemblyVersion } from './windows/compile.mjs';
import silentType from './mods/silent-type.json' with { type: 'json' };
import streamQuality from './mods/stream-quality.json' with { type: 'json' };
import indicator from './mods/platform-indicator.json' with { type: 'json' };

test('vcDoubleClick skips forum posts even when the title contains a voice label', () => {
  for (const platform of ['windows', 'macos']) {
    const mod = modCatalog(platform).find(mod => mod.id === 'vcDoubleClick');
    const voice = new RegExp(mod.voiceLabelPattern);
    assert.doesNotMatch('Message Logs (thread)', voice);
    assert.doesNotMatch('unread, General (voice channel) (thread)', voice);
    assert.doesNotMatch('General (voice channel), notes (thread)', voice);
    assert.doesNotMatch('General (voice channel), notes (thread), Private Channel (locked)', voice);
    assert.doesNotMatch('General (text channel)', voice);
    assert.doesNotMatch('Logs (forum channel)', voice);
    assert.match('General (voice channel), 2 of 5 users', voice);
    assert.match('Allgemein (Sprachkanal)', voice);
    assert.match('会議（ステージチャンネル）、ユーザー数 2 人（上限 5 人）', voice);
  }
});

test('vcDoubleClick identifies the same sidebar row when call details change', () => {
  for (const platform of ['windows', 'macos']) {
    const mod = modCatalog(platform).find(mod => mod.id === 'vcDoubleClick');
    const voice = new RegExp(mod.voiceLabelPattern);
    const row = 'General (voice channel)';
    assert.equal(voice.exec(row + ', Private Channel (locked)')?.[0], row);
    assert.equal(voice.exec(row + ', Sam, Active activities in this channel: Chess, Private Channel (locked)')?.[0], row);
    assert.equal(voice.exec('Bühne (Stage-Kanal), Premium-Kanal (gesperrt)')?.[0], 'Bühne (Stage-Kanal)');
    assert.equal(voice.exec(row + ', 2 of 5 users, call duration 00:59')[0], row);
    assert.equal(voice.exec(row + ', 3 of 5 users, call duration 01:00')[0], row);
    assert.equal(voice.exec('会議（ステージチャンネル）、ユーザー数 2 人（上限 5 人）')[0], '会議（ステージチャンネル）');
  }
});

test('runtime mods migrate preferences without creating binary patches', () => {
  const mod = { ...indicator, patches: indicator.patches.windows };
  const catalog = settingsCatalog(new Map([['platform-indicator', mod]]), ['platform-indicator']);
  assert.equal(catalog[0].id, 'platformIndicator');
  assert.equal(catalog[0].name, 'Platform indicator');
  assert.equal(catalog[0].enabled, true);
  const saved = modPreferences(catalog, { 'platform-indicator': false, 'platform-indicator.mobile': false });
  assert.equal(saved.platformIndicator, false);
  assert.equal(saved['platformIndicator.mobile'], false);
  assert.equal(saved['platformIndicator.vr'], true);
  const renamed = settingsCatalog(new Map([['platform-indicator', { ...mod, name: 'Devices' }]]), ['platformIndicator']);
  assert.equal(renamed[0].enabled, true);
  assert.deepEqual(modPreferences(renamed, saved), saved);
  assert.deepEqual(enabledMods(catalog, modPreferences(catalog)), []);
  assert.deepEqual(enabledMods(catalog, saved), []);
  mod.runtime = false;
  assert.throws(() => settingsCatalog(new Map([['platform-indicator', mod]]), []), /Invalid setting/);
});

test('all platform mods are present in the default catalog', () => {
  const macos = modCatalog('macos');
  assert.deepEqual(macos.map(mod => mod.id), ['silentType', 'streamQuality', 'vcDoubleClick']);
  assert.equal(macos.find(mod => mod.id === 'vcDoubleClick').runtime, true);

  const windows = modCatalog('windows');
  assert.deepEqual(windows.map(mod => mod.id), ['silentType', 'streamQuality', 'vcDoubleClick', 'platformIndicator']);
  assert.equal(windows.find(mod => mod.id === 'vcDoubleClick').runtime, true);
  assert.equal(windows.find(mod => mod.id === 'platformIndicator').runtime, true);
});

test('a later conflict leaves the entire input untouched', () => {
  const binary = Buffer.from('00112233', 'hex');
  const build = { sha256: hash('sha256', binary) };
  const first = { name: 'first', patches: [{ offset: 0, before: '0011', after: 'ffff' }] };
  const second = { name: 'second', patches: [{ offset: 1, before: '1122', after: 'eeee' }] };
  assert.throws(() => applyMods(binary, build, [first, second]), /overlaps/);
  assert.equal(binary.toString('hex'), '00112233');
});

test('platform selection accepts Node host names and explicit targets', () => {
  assert.equal(targetPlatform('win32'), 'windows');
  assert.equal(targetPlatform('windows'), 'windows');
  assert.equal(targetPlatform('darwin'), 'macos');
  assert.equal(targetPlatform('macos'), 'macos');
  assert.throws(() => targetPlatform('linux'), /--platform/);
});

for (const [layout, patches, macCleanup, windowsCleanup] of [
  ['101686', silentType.patches, 0xb767614, 0xd27fa09],
  ['101991', silentType.alternatePatches, 0xbb2ec34, 0xcb56566],
  ['102043', silentType.buildPatches['102043'], 0xbac5770, 0xc5a2246],
]) {
  test(`macOS SilentType jumps to the original cleanup on ${layout}`, () => {
    const { offset, before, after } = patches.macos.find(patch => patch.setting === 'outgoing');
    const original = Buffer.from(before, 'hex').readUInt32LE();
    const patched = Buffer.from(after, 'hex').readUInt32LE();
    assert.equal(original & 0xfff8001f, 0x36000016);
    assert.equal(patched >>> 26, 0b000101);
    const target = Number(offset) + ((original << 13) >> 18) * 4;
    assert.equal(target, macCleanup);
    assert.equal(Number(offset) + ((patched << 6) >> 6) * 4, target);
  });

  test(`Windows SilentType jumps to the original cleanup and respects saved switches on ${layout}`, () => {
    const mod = { ...silentType, patches: patches.windows };
    const catalog = settingsCatalog(new Map([['silent-type', mod]]), ['silent-type']);
    const saved = modPreferences(catalog, { 'silent-type.local': false });
    const [enabled] = enabledMods(catalog, saved);
    assert.equal(enabled.patches.length, 1);
    const [{ offset, before, after }] = enabled.patches;
    const original = Buffer.from(before, 'hex');
    const patched = Buffer.from(after, 'hex');
    assert.equal(original.readUInt16BE(), 0x0f84); // JE rel32
    assert.equal(patched.readUInt16BE(), 0x90e9); // NOP, JMP rel32
    const target = offset + original.length + original.readInt32LE(2);
    assert.equal(target, windowsCleanup);
    assert.equal(offset + patched.length + patched.readInt32LE(2), target);
    assert.deepEqual(enabledMods(catalog, { ...saved, silentType: false }), []);
  });
}

for (const [layout, patches] of [
  ['101686', streamQuality.patches],
  ['101991', streamQuality.alternatePatches],
  ['102043', streamQuality.buildPatches['102043']],
]) {
  test(`StreamQuality makes the stream quality checks return true on both platforms on ${layout}`, () => {
    assert.equal(patches.windows.length, 2);
    for (const patch of patches.windows) {
      assert.equal(patch.after.length, patch.before.length);
      assert.ok(patch.after.startsWith('b001c3'));
      assert.equal(patch.after.slice(6), patch.before.slice(6));
    }
    assert.equal(patches.macos.length, 2);
    for (const patch of patches.macos) {
      assert.equal(patch.after.length, patch.before.length);
      const after = Buffer.from(patch.after, 'hex');
      assert.equal(after.readUInt32LE(0), 0x52800020);
      assert.equal(after.readUInt32LE(4), 0xd65f03c0);
      assert.equal(patch.after.slice(16), patch.before.slice(16));
    }
  });
}

test('Settings validates disabled mods without baking their patches into the executable', () => {
  const binary = Buffer.from('0011', 'hex');
  const build = { sha256: hash('sha256', binary) };
  const mod = {
    name: 'Example',
    settings: { dots: { label: 'Hide dots', default: true } },
    patches: [{ offset: '0x1', before: '11', after: 'ff', setting: 'dots' }],
  };
  const available = new Map([['example', mod]]);
  const catalog = settingsCatalog(available, []);
  assert.equal(catalog[0].enabled, false);
  assert.equal(catalog[0].settings.dots.default, true);
  applyMods(binary, build, catalog, { validateOnly: true });
  assert.equal(binary.toString('hex'), '0011');
  mod.patches.push({ ...mod.patches[0], setting: 'missing' });
  assert.throws(() => settingsCatalog(available, ['example']), /Unknown setting/);
});

test('choice settings require a declared default and patch condition', () => {
  const mode = { label: 'Mode', choices: ['Normal', 'Quiet'], default: 'Normal' };
  const patch = { offset: 0, before: '01', after: '00', setting: 'mode', when: 'Quiet' };
  const mods = new Map([['example', { name: 'Example', settings: { mode }, patches: [patch] }]]);
  const [mod] = settingsCatalog(mods, ['example']);
  assert.equal(mod.enabled, true);
  assert.equal(mod.patches[0].when, 'Quiet');
  patch.when = 'Unknown';
  assert.throws(() => settingsCatalog(mods, []), /Invalid condition/);
  mode.default = 'Unknown';
  assert.throws(() => settingsCatalog(mods, []), /Invalid setting/);
});

test('Oxide version converts to a four-part Windows assembly version', () => {
  assert.match(assemblyVersion(oxideVersion), /^\d+\.\d+\.\d+\.0$/);
  assert.equal(assemblyVersion('1.2.3-beta.1'), '1.2.3.0');
  assert.throws(() => assemblyVersion('invalid'), /Invalid Oxide version/);
});

test('a patch layout must match every site, including hex offsets from manifests', () => {
  const binary = Buffer.from('001122', 'hex');
  const patches = [{ offset: '0x1', before: '11' }, { offset: '0x2', before: '22' }];
  assert.equal(matchesPatches(binary, { patches }), true);
  binary[2] = 0x33;
  assert.equal(matchesPatches(binary, { patches }), false);
});

test('settings preflight discards partial edits on mismatch while fixed patches stay strict', () => {
  const binary = Buffer.from('00112233', 'hex');
  const mods = [
    { name: 'First', patches: [{ offset: 0, before: '00', after: 'aa' }] },
    { name: 'Moved', patches: [
      { offset: 1, before: '11', after: 'ff' },
      { offset: 2, before: '00', after: 'ee' },
    ] },
    { name: 'Last', patches: [{ offset: 3, before: '33', after: 'bb' }] },
  ];
  const failures = [];
  const edits = applyMods(binary, null, mods, {
    validateOnly: true,
    onMismatch(mod, offset) { failures.push([mod.name, offset]); },
  });
  assert.deepEqual(failures, [['Moved', 2]]);
  assert.deepEqual(edits.map(edit => edit.name), ['First', 'Last']);
  assert.throws(() => applyMods(binary, null, mods), /Unexpected bytes for Moved/);
  assert.equal(binary.toString('hex'), '00112233');
});

test('Windows repairs use the installed sidebar even when the reported Phoenix version differs', () => {
  assert.equal(withSidebar({}, [])[0].layout, '101686');
  assert.equal(withSidebar({ sidebar: true }, [])[0].layout, '101686');
  assert.deepEqual(withSidebar({ sidebar: false }, []), []);
  const [sidebar] = withSidebar({ sidebar: '101991', phoenix: '2.0.101992' }, []);
  const [slice, pointer] = sidebar.patches;
  assert.equal(Buffer.from(pointer.after, 'hex').readBigUInt64LE(), BigInt(0x140000000 + 0xc00 + slice.offset));
  assert.equal(withSidebar({ sidebar: '102043' }, [])[0].layout, '102043');
  assert.throws(() => withSidebar({ sidebar: 'unknown' }, []), /Unknown installed/);
});

test('installers reject unrelated folders and respect local Phoenix sources', t => {
  const output = mkdtempSync(join(tmpdir(), 'oxide-test-'));
  t.after(() => rmSync(output, { recursive: true, force: true }));
  for (const platform of ['windows', 'macos'])
    assert.throws(() => installerState(platform, output), /Only existing Discord/);

  const build = { name: 'Discord Oxide', executable: 'DiscordDevelopment.exe', phoenix: '2.0.101991' };
  mkdirSync(join(output, '.oxide'));
  writeFileSync(join(output, build.executable), '');
  const file = join(output, '.oxide/build.json');
  writeFileSync(file, JSON.stringify(build));
  assert.equal(installerState('windows', output).installedPhoenix, build.phoenix);
  assert.equal(installerState('windows', output, 'local').sourcePath, 'local');
  assert.equal(installerState('windows', output, 'local').installedPhoenix, undefined);
});

test('Windows checks the installed Phoenix version against the live manifest', () => {
  const latest = [2, 0, 102044];
  assert.equal(canReusePhoenix('2.0.102043', latest), false);
  assert.equal(canReusePhoenix('2.0.102044', latest), true);
  assert.equal(canReusePhoenix('2.0.1000000', latest), true);
  assert.equal(canReusePhoenix(undefined, latest), false);
});
