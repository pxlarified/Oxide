import { hash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { applyMods, enabledMods, matchesPatches, restoreMods } from './framework.mjs';
import { loadSettings, modCatalog } from './settings.mjs';
import { buildMacOS, macSidebars } from './macos.mjs';
import { buildWindows, previousBuild, windowsSource, windowsVersion } from './windows.mjs';
import { windowsSidebars, withSidebar } from './windows/sidebar.mjs';
import { oxideVersion } from './version.mjs';

export { oxideVersion };
const readJson = file => JSON.parse(readFileSync(file, 'utf8'));

function readSource(source, windows) {
  const executable = windows ? 'DiscordDevelopment.exe' : 'Contents/MacOS/Discord Development';
  const binary = readFileSync(join(source, executable));
  if (windows) {
    const info = readJson(join(source, 'discord-packaging.json'));
    const pe = binary.length >= 64 && binary.readUInt16LE() === 0x5a4d ? binary.readUInt32LE(60) : 0;
    if (info.channel !== 'development' || info.platform !== 'win' || info.runtime_executable !== executable ||
        !pe || pe + 26 > binary.length || binary.readUInt32LE(pe) !== 0x4550 ||
        binary.readUInt16LE(pe + 4) !== 0x8664 || binary.readUInt16LE(pe + 24) !== 0x20b)
      throw new Error('Expected Phoenix Development for Windows x64');
    return { executable, binary, phoenixVersion: windowsVersion(binary) };
  }
  const info = readJson(join(source, 'Contents/Resources/build_info.json'));
  if (info.releaseChannel !== 'development' || binary.length < 32 ||
      binary.readUInt32LE() !== 0xfeedfacf || binary.readUInt32LE(4) !== 0x100000c || binary.readUInt32LE(12) !== 2)
    throw new Error('Expected Phoenix Development for macOS arm64');
  return { executable, binary, phoenixVersion: info.version };
}

export function targetPlatform(value = process.platform) {
  switch (value.toLowerCase()) {
    case 'win': case 'win32': case 'windows': return 'windows';
    case 'mac': case 'osx': case 'darwin': case 'macos': return 'macos';
    default: throw new Error('Unsupported platform ' + value + '. Use --platform windows or --platform macos.');
  }
}

function contains(parent, child) {
  const path = relative(parent, child);
  return !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep);
}

function checkOutput(source, path, platform) {
  const target = resolve(path);
  const output = join(realpathSync(dirname(target)), basename(target));
  const existing = lstatSync(output, { throwIfNoEntry: false });
  const destination = existing ? realpathSync(output) : output;
  if (!path || (platform === 'macos' && !output.endsWith('.app')) ||
      (existing && !existing.isDirectory()) || contains(source, destination) || contains(destination, source))
    throw new Error('Choose a separate ' + (platform === 'macos' ? '.app' : 'folder') + ' outside the source.');
  return { output, existing };
}

export function main(args = process.argv.slice(2), { update = false, bundled = false, progress } = {}) {
  const { values, positionals } = parseArgs({
    args,
    options: {
      platform: { type: 'string' },
      source: { type: 'string' },
      output: { type: 'string' },
      list: { type: 'boolean' },
      version: { type: 'boolean', short: 'v' },
      'no-settings': { type: 'boolean' },
    },
    allowPositionals: true,
  });
  if (values.version) {
    console.log('Oxide', oxideVersion);
    return;
  }
  const platform = targetPlatform(values.platform);
  const settings = !values['no-settings'];
  if (values.list) {
    const catalog = modCatalog(platform, positionals, settings);
    console.log('Oxide', oxideVersion, 'Phoenix Development', platform);
    console.log('Settings is included by default. Use --no-settings for fixed patches.');
    for (const mod of catalog) console.log(mod.id, mod.name, mod.description);
    return;
  }
  if (!settings && positionals.includes('settings'))
    throw new Error('Cannot combine settings with --no-settings.');
  const windows = platform === 'windows';
  const step = completed => progress?.('Patching Oxide', completed, 7);
  step(0);
  const source = realpathSync(values.source ?? (windows ? windowsSource() : '/Applications/Discord Development.app'));
  const build = readSource(source, windows);
  step(1);
  const { binary, phoenixVersion } = build;
  if (phoenixVersion) console.log('Phoenix Development', phoenixVersion);
  let previous = null;
  if (update) {
    if (!windows || !settings || source !== resolve(values.output) || !lstatSync(values.output).isDirectory())
      throw new Error('Choose the existing Oxide installation.');
    previous = previousBuild(source);
    restoreMods(binary, withSidebar(previous, previous.catalog ?? modCatalog(platform)));
  }
  const catalog = modCatalog(platform, positionals, settings, binary);
  for (const id of positionals) {
    if (id === 'settings') continue;
    const mod = catalog.find(entry => entry.id === id || entry.file === id);
    if (!mod) throw new Error(`Unknown mod ${id}`);
    if (!settings && mod.runtime)
      throw new Error(`${id} requires the Oxide runtime. Remove --no-settings.`);
  }
  step(2);
  const patches = settings ? catalog.filter(mod => mod.patches.length || !mod.runtime) : enabledMods(catalog);
  const layouts = windows ? windowsSidebars : macSidebars;
  const sidebar = settings && layouts.find(layout => matchesPatches(binary, layout));
  build.sidebar = sidebar?.layout ?? false;
  if (windows && sidebar) patches.unshift(sidebar);
  if (windows && values.output !== undefined) build.sha256 = hash('sha256', binary);
  let patchFailed = false;
  const edits = applyMods(binary, previous, patches, {
    validateOnly: settings,
    onMismatch(mod, offset) {
      patchFailed = true;
      console.warn(`${mod.name} patch failed at 0x${offset.toString(16)}. The original bytes were preserved.`);
      // Keep the mod and its switch state. Only verified writes belong in
      // the runtime catalog, which is also used to undo patches on repair.
      mod.patches = [];
    },
  });
  if (settings && !windows) loadSettings(binary);
  for (const edit of edits) console.log(edit.name, '0x' + edit.start.toString(16), edit.bytes.toString('hex'));
  if (settings && !sidebar) {
    console.warn('The Oxide settings tab is unavailable on this Phoenix build.');
    if (windows) console.warn('Use Oxide Settings.cmd to manage mods.');
  }
  if (values.output === undefined) {
    if (patchFailed || (settings && !sidebar))
      throw new Error('Compatibility check failed. No files written.');
    return console.log('Patch check passed. No files written.');
  }

  step(3);
  const destination = update ? { output: source, existing: true } : checkOutput(source, values.output, platform);
  const install = windows ? buildWindows : buildMacOS;
  install({ step, source, ...destination, ...build, edits, catalog, settings, bundled, oxideVersion });
  step(7);
}

if (import.meta.main) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
