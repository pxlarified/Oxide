import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const icon = 'windows/oxide.ico';
const views = ['windows/Settings.xaml'];
const runtime = ['windows/Host.cs', 'windows/Settings.cs', 'windows/Theme.cs', 'windows/Mod.cs', ...views];

export function assemblyVersion(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-[\w.-]+)?$/.exec(version);
  if (!match) throw new Error(`Invalid Oxide version: ${version}`);
  return `${match[1]}.${match[2]}.${match[3]}.0`;
}

function compile(output, files, resources, metadata) {
  const framework = join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319');
  const wpf = ['WindowsBase', 'PresentationCore', 'PresentationFramework', 'UIAutomationClient', 'UIAutomationTypes'];
  const sources = files.map(path => resolve(root, path));
  let temp;
  try {
    if (metadata?.version) {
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
      '/win32icon:' + join(root, icon),
      ...resources.map(path => '/resource:' + join(root, path) + ',' + path),
      ...sources,
    ], { cwd: root, windowsHide: true, stdio: 'inherit' });
  } finally {
    if (temp) rmSync(temp, { recursive: true, force: true });
  }
}

export function compileRuntime(app, dir, catalog, oxideVersion) {
  const files = [...runtime, ...catalog.filter(mod => mod.runtime).map(mod => 'mods/' + (mod.file ?? mod.id) + '.cs')];
  if (process.platform === 'win32') {
    compile(join(app, 'Discord Oxide.exe'), files.filter(file => file.endsWith('.cs')),
      views, oxideVersion ? { title: 'Discord Oxide', version: oxideVersion } : undefined);
    return;
  }

  // Keep cross-built Windows folders usable. Compile once on the destination.
  for (const file of [...files, 'windows/compile.mjs', icon]) {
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
    const { oxideVersion } = await import('../version.mjs');
    const mods = readdirSync(join(root, 'mods')).filter(file => /\.(cs|json)$/.test(file));
    compile(resolve(process.argv[2] ?? 'Oxide.exe'), ['windows/Installer.cs', 'windows/FolderPicker.cs'], [
      'windows/Installer.xaml', icon, 'windows/compile.mjs', 'windows/install.mjs',
      'windows/sidebar.mjs', ...runtime, 'project.properties', 'version.mjs',
      'phoenix.mjs', 'framework.mjs', 'macos.mjs', 'settings.mjs',
      'windows.mjs', 'windows-settings.mjs', ...mods.map(file => 'mods/' + file),
    ], { title: 'Oxide Installer', version: oxideVersion });
  }
}
