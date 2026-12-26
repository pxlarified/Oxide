import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const installerIcon = 'windows/oxide.ico';
const views = ['windows/Settings.xaml'];
const runtime = ['windows/Update.cs', 'windows/Host.cs', 'windows/Settings.cs', 'windows/Theme.cs', 'windows/Mod.cs', ...views];

export function assemblyVersion(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-[\w.-]+)?$/.exec(version);
  if (!match) throw new Error(`Invalid Oxide version: ${version}`);
  return `${match[1]}.${match[2]}.${match[3]}.0`;
}

function compile(output, files, resources, metadata, binaries = {}) {
  const framework = join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319');
  const wpf = ['WindowsBase', 'PresentationCore', 'PresentationFramework', 'UIAutomationClient', 'UIAutomationTypes'];
  const sources = files.map(path => resolve(root, path));
  let temp;
  try {
    if (metadata.version) {
      const numeric = assemblyVersion(metadata.version);
      temp = mkdtempSync(join(tmpdir(), 'oxide-csc-'));
      const info = join(temp, 'AssemblyInfo.cs');
      writeFileSync(info, [
        'using System.Reflection;',
        `[assembly: AssemblyTitle(${JSON.stringify(metadata.title)})]`,
        '[assembly: AssemblyProduct("Discord Oxide")]',
        `[assembly: AssemblyVersion(${JSON.stringify(numeric)})]`,
        `[assembly: AssemblyFileVersion(${JSON.stringify(numeric)})]`,
        `[assembly: AssemblyInformationalVersion(${JSON.stringify(metadata.version)})]`,
      ].join('\n') + '\n');
      sources.push(info);
    }
    execFileSync(join(framework, 'csc.exe'), [
      '/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/out:' + output,
      '/reference:System.Xaml.dll,System.Web.Extensions.dll',
      ...wpf.map(name => '/reference:' + join(framework, 'WPF', name + '.dll')),
      '/win32icon:' + metadata.icon,
      ...resources.map(path => '/resource:' + join(root, path) + ',' + path),
      ...Object.entries(binaries).map(([name, file]) => '/resource:' + file + ',' + name),
      ...sources,
    ], { cwd: root, windowsHide: true, stdio: 'inherit' });
  } finally {
    if (temp) rmSync(temp, { recursive: true, force: true });
  }
}

export function compileRuntime(app, dir, catalog, oxideVersion, icon = join(app, 'app.ico')) {
  const files = [...runtime, ...catalog.filter(mod => mod.runtime).map(mod => 'mods/' + (mod.file ?? mod.id) + '.cs')];
  if (process.platform === 'win32') {
    compile(join(app, 'Discord Oxide.exe'), files.filter(file => file.endsWith('.cs')),
      views, { title: 'Discord Oxide', version: oxideVersion, icon });
    return;
  }

  // Keep cross-built Windows folders usable. Compile once on the destination.
  for (const file of [...files, 'windows/compile.mjs']) {
    mkdirSync(join(dir, file.split('/')[0]), { recursive: true });
    copyFileSync(join(root, file), join(dir, file));
  }
  writeFileSync(join(app, 'Build Oxide.cmd'),
    '@echo off\r\nnode "%~dp0.oxide\\windows\\compile.mjs" --runtime\r\nif errorlevel 1 pause\r\n');
}

if (import.meta.main) {
  if (process.argv[2] === '--runtime') {
    const { default: build } = await import('../build.json', { with: { type: 'json' } });
    compileRuntime(resolve(root, '..'), root, build.catalog, build.version);
  } else {
    if (process.platform !== 'win32' || process.arch !== 'x64')
      throw new Error('Build the Windows installer on Windows with Node.js x64.');
    const { oxideVersion } = await import('../version.mjs');
    const { modCatalog } = await import('../settings.mjs');
    const { installerFiles, nodeLicense } = await import('../package.mjs');
    const temp = mkdtempSync(join(tmpdir(), 'oxide-runtime-'));
    try {
      compileRuntime(temp, temp, modCatalog('windows'), oxideVersion, join(root, 'windows/discord.ico'));
      compile(resolve(process.argv[2] ?? 'Oxide.exe'), ['windows/Update.cs', 'windows/Installer.cs', 'windows/FolderPicker.cs'], [
        'windows/Installer.xaml', installerIcon, 'windows-settings.mjs', ...installerFiles('windows'),
      ], { title: 'Oxide Installer', version: oxideVersion, icon: join(root, installerIcon) }, {
        'Discord Oxide.exe': join(temp, 'Discord Oxide.exe'),
        'node.exe': process.execPath,
        'NODE-LICENSE': nodeLicense(),
      });
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }
}
