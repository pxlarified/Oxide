import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { applyMods } from './framework.mjs';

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
    },
    allowPositionals: true,
  });
  const dir = join(import.meta.dirname, 'mods');
  const available = new Map(build.mods.map(id => [id, readJson(join(dir, id + '.json'))]));
  if (values.list) {
    for (const [id, mod] of available) console.log(id, mod.description);
    return;
  }
  if (!positionals.length) throw new Error('Choose at least one mod. Use --list to see available mods.');
  const mods = positionals.map(id => {
    if (!available.has(id)) throw new Error(`Unknown mod ${id}`);
    return available.get(id);
  });
  const source = resolve(values.source);
  const info = readJson(join(source, 'Contents/Resources/build_info.json'));
  if (info.version !== build.version || info.releaseChannel !== 'development')
    throw new Error(`Expected Phoenix Development ${build.version} for macOS arm64`);

  const binary = readFileSync(join(source, executable));
  const edits = applyMods(binary, build, mods);
  for (const edit of edits) console.log(edit.name, '0x' + edit.start.toString(16), edit.bytes.toString('hex'));
  if (!values.output) return console.log('Check passed. No files written.');

  const output = resolve(values.output);
  if (!output.endsWith('.app') || existsSync(output) || output.startsWith(source + '/'))
    throw new Error('Choose a new .app outside the source bundle.');
  const temp = mkdtempSync(join(dirname(output), '.phoenix-'));
  const app = join(temp, appName + '.app');
  try {
    execFileSync('/usr/bin/ditto', [source, app]);
    const plist = join(app, 'Contents/Info.plist');
    for (const key of ['CFBundleName', 'CFBundleDisplayName'])
      execFileSync('/usr/bin/plutil', ['-replace', key, '-string', appName, plist]);
    writeFileSync(join(app, executable), binary);
    execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', app], { stdio: 'inherit' });
    execFileSync('/usr/bin/codesign', ['--verify', '--strict', '--deep', app], { stdio: 'inherit' });
    const signed = readFileSync(join(app, executable));
    for (const { start, end, bytes } of edits)
      if (!signed.subarray(start, end).equals(bytes)) throw new Error('Patch changed during signing');
    renameSync(app, output);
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
