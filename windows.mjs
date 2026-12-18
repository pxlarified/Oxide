import {
  copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync,
  readFileSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { applyMods, enabledMods, modPreferences } from './framework.mjs';
import { compileRuntime } from './windows/compile.mjs';
import { sidebar } from './windows/sidebar.mjs';

const appName = 'Discord Oxide';

export function windowsSource(version) {
  if (process.env.LOCALAPPDATA) {
    for (const name of ['DiscordPhoenix', 'DiscordDevelopment']) {
      const root = join(process.env.LOCALAPPDATA, name);
      for (const path of [join(root, 'app-' + version), root])
        if (existsSync(join(path, 'DiscordDevelopment.exe'))) return path;
    }
  }
  throw new Error('Use --source to select the Windows Phoenix folder containing DiscordDevelopment.exe.');
}

function readBuild(output, folder, name) {
  const dir = join(output, folder);
  const file = join(dir, 'build.json');
  if (lstatSync(output, { throwIfNoEntry: false })?.isDirectory() &&
      lstatSync(dir, { throwIfNoEntry: false })?.isDirectory() &&
      lstatSync(file, { throwIfNoEntry: false })?.isFile()) {
    const previous = JSON.parse(readFileSync(file, 'utf8'));
    if (previous.name === name && previous.executable === 'DiscordDevelopment.exe' &&
        lstatSync(join(output, previous.executable), { throwIfNoEntry: false })?.isFile()) return previous;
  }
}

export function previousBuild(output) {
  const previous = readBuild(output, '.oxide', appName) ?? readBuild(output, '.firebird', 'Discord Firebird');
  if (!previous) throw new Error('Only existing Discord Oxide or Firebird builds can be replaced.');
  return previous;
}

function legacyPreferences(output) {
  if (basename(output) !== appName) return;
  const legacy = join(dirname(output), 'Discord Firebird');
  try {
    return readBuild(legacy, '.firebird', 'Discord Firebird')?.preferences;
  } catch {
    console.warn('Could not read the previous Firebird preferences. Using defaults.');
  }
}

export function buildWindows({ source, output, existing, executable, sha256, binary, catalog, settings, bundled, oxideVersion, phoenixVersion }) {
  const previous = existing && previousBuild(output);
  const build = { name: appName, version: oxideVersion, phoenix: phoenixVersion, executable, sha256 };
  if (settings) {
    build.catalog = catalog;
    build.preferences = modPreferences(catalog, existing ? previous.preferences : legacyPreferences(output));
    applyMods(binary, build, [sidebar, ...enabledMods(catalog, build.preferences)]);
  }

  const temp = mkdtempSync(join(dirname(output), '.phoenix-'));
  const app = join(temp, appName);
  const backup = join(temp, 'previous');
  try {
    const generated = new Set([executable, 'app.ico', '.oxide', 'Discord Oxide.exe',
      'Oxide.cmd', 'Oxide Settings.cmd', 'Build Oxide.cmd'].map(file => join(source, file)));
    cpSync(source, app, {
      recursive: true,
      filter(path) {
        if (lstatSync(path).isSymbolicLink()) throw new Error('Unexpected link in Windows source: ' + path);
        return !generated.has(path);
      },
    });
    copyFileSync(join(import.meta.dirname, 'windows/discord.ico'), join(app, 'app.ico'));
    const dir = join(app, '.oxide');
    mkdirSync(dir);
    writeFileSync(join(dir, 'build.json'), JSON.stringify(build));
    if (settings) {
      if (bundled) {
        copyFileSync(join(import.meta.dirname, 'Discord Oxide.exe'), join(app, 'Discord Oxide.exe'));
        for (const file of ['node.exe', 'NODE-LICENSE'])
          copyFileSync(join(import.meta.dirname, file), join(dir, file));
      } else {
        compileRuntime(app, dir, catalog, oxideVersion);
      }
      mkdirSync(join(dir, 'windows'), { recursive: true });
      copyFileSync(join(import.meta.dirname, 'windows/sidebar.mjs'), join(dir, 'windows/sidebar.mjs'));
      for (const file of ['framework.mjs', 'windows-settings.mjs'])
        copyFileSync(join(import.meta.dirname, file), join(dir, file));
      const node = bundled ? '"%~dp0.oxide\\node.exe"' : 'node';
      writeFileSync(join(app, 'Oxide Settings.cmd'),
        '@echo off\r\n' + node + ' "%~dp0.oxide\\windows-settings.mjs"\r\nif errorlevel 1 pause\r\n');
    }
    const file = join(app, executable);
    writeFileSync(file, binary);
    if (!readFileSync(file).equals(binary))
      throw new Error('Windows executable changed during installation.');

    if (existing) renameSync(output, backup);
    try {
      renameSync(app, output);
    } catch (error) {
      if (existing) renameSync(backup, output);
      throw error;
    }
    if (existing) rmSync(backup, { recursive: true });
    console.log('Built', output);
  } finally {
    // Retain the old build if Windows could not restore a locked directory.
    if (existsSync(backup)) console.error('Previous build retained at', backup);
    else rmSync(temp, { recursive: true, force: true });
  }
}
