import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { applyMods, enabledMods, restoreMods } from './framework.mjs';
import { loadSettings, settingsCatalog } from './settings.mjs';
import { buildMacOS } from './macos.mjs';
import { buildWindows, previousBuild, windowsSource } from './windows.mjs';
import { sidebar } from './windows/sidebar.mjs';
import { oxideVersion } from './version.mjs';

export { oxideVersion };
export const version = '2.0.101686';
const builds = {
  macos: {
    executable: 'Contents/MacOS/Discord Development',
    sha256: [
      'ab00b5db066b0af57a766cf689f0a06351dc452b9037e79d09359907485a87c2',
      'f2abddcc7d8c78d776b71b94723d555ad1a57af52d777c3046bbfad55ac257ab',
    ],
  },
  windows: {
    executable: 'DiscordDevelopment.exe',
    sha256: [
      '2a85fb6950ae9d0ac107921b78d8fb174d666413b870371dc376441a9cb86509',
      'de728da4b4fc06283eb51c8912599f9d34c93b8b868fde854ebebac64f824507',
    ],
  },
};
const readJson = file => JSON.parse(readFileSync(file, 'utf8'));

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

export function main(args = process.argv.slice(2), { update = false } = {}) {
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
    console.log('Oxide', oxideVersion, `(Phoenix ${version})`);
    return;
  }
  const platform = targetPlatform(values.platform);
  const mods = ['silent-type', 'stream-quality', 'vc-double-click'];
  if (platform === 'windows') mods.push('platform-indicator');
  const build = builds[platform];
  const available = new Map();
  for (const file of mods) {
    const mod = readJson(join(import.meta.dirname, 'mods', file + '.json'));
    const patches = mod.patches[platform];
    if (!patches) throw new Error(`Missing ${platform} patches for ${file}`);
    available.set(file, { ...mod, patches });
  }
  const settings = !values['no-settings'];
  const selected = positionals.length ? positionals.filter(id => id !== 'settings') :
    settings ? mods : ['silent-type', 'stream-quality'];
  const catalog = settingsCatalog(available, selected);
  if (values.list) {
    console.log('Oxide', oxideVersion, 'Phoenix Development', version, platform);
    console.log('Settings is included by default. Use --no-settings for fixed patches.');
    for (const mod of catalog) console.log(mod.id, mod.name, mod.description);
    return;
  }
  if (!settings && positionals.includes('settings'))
    throw new Error('Cannot combine settings with --no-settings.');
  for (const id of selected) {
    const mod = catalog.find(entry => entry.id === id || entry.file === id);
    if (!mod) throw new Error(`Unknown mod ${id}`);
    if (!settings && mod.runtime)
      throw new Error(`${id} requires the Oxide runtime. Remove --no-settings.`);
  }
  const windows = platform === 'windows';
  const source = realpathSync(values.source ?? (windows ? windowsSource(version) : '/Applications/Discord Development.app'));
  if (windows) {
    const info = readJson(join(source, 'discord-packaging.json'));
    if (info.channel !== 'development' || info.platform !== 'win' || info.runtime_executable !== build.executable)
      throw new Error(`Expected Phoenix Development ${version} for Windows x64`);
  } else {
    const info = readJson(join(source, 'Contents/Resources/build_info.json'));
    if (info.version !== version || info.releaseChannel !== 'development')
      throw new Error(`Expected Phoenix Development ${version} for macOS arm64`);
  }

  const binary = readFileSync(join(source, build.executable));
  if (update) {
    if (!windows || !settings || source !== resolve(values.output) || !lstatSync(values.output).isDirectory())
      throw new Error('Choose the existing Oxide installation.');
    previousBuild(source);
    restoreMods(binary, [sidebar, ...catalog]);
  }
  const patches = settings ? catalog.filter(mod => mod.patches.length || !mod.runtime) : enabledMods(catalog);
  if (windows && settings) patches.unshift(sidebar);
  const edits = applyMods(binary, build, patches, { validateOnly: settings });
  if (settings && !windows) loadSettings(binary);
  for (const edit of edits) console.log(edit.name, '0x' + edit.start.toString(16), edit.bytes.toString('hex'));
  if (values.output === undefined) return console.log('Check passed. No files written.');

  const destination = update ? { output: source, existing: true } : checkOutput(source, values.output, platform);
  const install = windows ? buildWindows : buildMacOS;
  install({ source, ...destination, ...build, binary, edits, catalog, settings, oxideVersion, phoenixVersion: version });
}

if (import.meta.main) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
