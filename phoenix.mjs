import { execFileSync } from 'node:child_process';
import { lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { applyMods } from './framework.mjs';
import { installSettings, loadSettings, settingsCatalog } from './settings.mjs';

const build = {
  version: '2.0.101686',
  sha256: 'ab00b5db066b0af57a766cf689f0a06351dc452b9037e79d09359907485a87c2',
  mods: ['silent-type'],
};
const readJson = file => JSON.parse(readFileSync(file, 'utf8'));
const appName = 'Discord Firebird';
const executable = 'Contents/MacOS/Discord Development';

function main() {
  const { values, positionals } = parseArgs({
    options: {
      source: { type: 'string', default: '/Applications/Discord Development.app' },
      output: { type: 'string' },
      list: { type: 'boolean' },
      'no-settings': { type: 'boolean' },
    },
    allowPositionals: true,
  });
  const dir = join(import.meta.dirname, 'mods');
  const available = new Map(build.mods.map(id => [id, readJson(join(dir, id + '.json'))]));
  if (values.list) {
    console.log('Settings is included by default. Use --no-settings for fixed patches.');
    for (const [id, mod] of available) console.log(id, mod.description);
    return;
  }
  const settings = !values['no-settings'];
  if (!settings && positionals.includes('settings'))
    throw new Error('Cannot combine settings with --no-settings.');
  const selected = positionals.length ? positionals.filter(id => id !== 'settings') : ['silent-type'];
  for (const id of selected) {
    if (!available.has(id)) throw new Error(`Unknown mod ${id}`);
  }
  const source = realpathSync(values.source);
  const info = readJson(join(source, 'Contents/Resources/build_info.json'));
  if (info.version !== build.version || info.releaseChannel !== 'development')
    throw new Error(`Expected Phoenix Development ${build.version} for macOS arm64`);

  const binary = readFileSync(join(source, executable));
  const catalog = settingsCatalog(available, selected);
  const fixed = catalog.filter(mod => mod.enabled).map(mod => ({
    ...mod,
    patches: mod.patches.filter(({ setting, when }) =>
      !setting || mod.settings[setting].default === (when ?? true)),
  })).filter(mod => mod.patches.length);
  const edits = applyMods(binary, build, settings ? catalog : fixed, { validateOnly: settings });
  if (settings) loadSettings(binary);
  for (const edit of edits) console.log(edit.name, '0x' + edit.start.toString(16), edit.bytes.toString('hex'));
  if (!values.output) return console.log('Check passed. No files written.');

  const target = resolve(values.output);
  const output = join(realpathSync(dirname(target)), basename(target));
  const existing = lstatSync(output, { throwIfNoEntry: false });
  if (!output.endsWith('.app') || output.startsWith(source + '/') ||
      (existing && (!existing.isDirectory() || source === realpathSync(output) ||
        source.startsWith(realpathSync(output) + '/'))))
    throw new Error('Choose a separate .app outside the source bundle.');
  if (existing) {
    const plist = join(output, 'Contents/Info.plist');
    const name = execFileSync('/usr/bin/plutil', ['-extract', 'CFBundleName', 'raw', plist], { encoding: 'utf8' });
    if (name.trim() !== appName) throw new Error('Only existing Discord Firebird builds can be replaced.');
  }
  const temp = mkdtempSync(join(dirname(output), '.phoenix-'));
  const app = join(temp, appName + '.app');
  try {
    execFileSync('/usr/bin/ditto', [source, app]);
    const plist = join(app, 'Contents/Info.plist');
    for (const key of ['CFBundleName', 'CFBundleDisplayName'])
      execFileSync('/usr/bin/plutil', ['-replace', key, '-string', appName, plist]);
    const icon = join(app, 'Contents/Resources/Discord.icns');
    const iconset = join(temp, 'Firebird.iconset');
    execFileSync('/usr/bin/iconutil', ['-c', 'iconset', icon, '-o', iconset]);
    execFileSync('/usr/bin/swift', [join(import.meta.dirname, 'icon.swift'), iconset]);
    execFileSync('/usr/bin/iconutil', ['-c', 'icns', iconset, '-o', icon]);
    execFileSync('/usr/bin/plutil', ['-remove', 'CFBundleIconName', plist]);
    if (settings) installSettings(app, catalog);
    writeFileSync(join(app, executable), binary);
    execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', app], { stdio: 'inherit' });
    execFileSync('/usr/bin/codesign', ['--verify', '--strict', '--deep', app], { stdio: 'inherit' });
    const signed = readFileSync(join(app, executable));
    for (const { start, end } of edits)
      if (!signed.subarray(start, end).equals(binary.subarray(start, end))) throw new Error('Patch changed during signing');
    // Swap atomically so the old bundle moves into temp only after verification.
    execFileSync('/usr/bin/swift', ['-e', `
      import Darwin
      let args = CommandLine.arguments
      if renamex_np(args[1], args[2], UInt32(${existing ? 'RENAME_SWAP' : 'RENAME_EXCL'})) != 0 {
          perror("Installing Firebird")
          exit(1)
      }
    `, app, output], { stdio: 'inherit' });
    console.log('Built', output);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
