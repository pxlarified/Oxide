import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const views = ['windows/Settings.xaml'];
const runtime = ['windows/Host.cs', 'windows/Settings.cs', 'windows/Theme.cs', 'windows/Mod.cs', ...views];

function compile(output, files, resources, icon) {
  const framework = join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319');
  const wpf = ['WindowsBase', 'PresentationCore', 'PresentationFramework', 'UIAutomationClient', 'UIAutomationTypes'];
  execFileSync(join(framework, 'csc.exe'), [
    '/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/out:' + output,
    '/reference:System.Xaml.dll,System.Web.Extensions.dll,System.Windows.Forms.dll',
    ...wpf.map(name => '/reference:' + join(framework, 'WPF', name + '.dll')),
    ...(icon ? ['/win32icon:' + icon] : []),
    ...resources.map(path => '/resource:' + join(root, path) + ',' + path),
    ...files.map(path => join(root, path)),
  ], { cwd: root, windowsHide: true, stdio: 'inherit' });
}

export function compileRuntime(app, dir, catalog) {
  const files = [...runtime, ...catalog.filter(mod => mod.runtime).map(mod => 'mods/' + (mod.file ?? mod.id) + '.cs')];
  if (process.platform === 'win32') {
    compile(join(app, 'Discord Firebird.exe'), files.filter(file => file.endsWith('.cs')),
      views, join(app, 'app.ico'));
    return;
  }

  // Keep cross-built Windows folders usable. Compile once on the destination.
  for (const file of [...files, 'windows/compile.mjs']) {
    mkdirSync(join(dir, file.split('/')[0]), { recursive: true });
    copyFileSync(join(root, file), join(dir, file));
  }
  writeFileSync(join(app, 'Build Firebird.cmd'),
    '@echo off\r\nnode "%~dp0.firebird\\windows\\compile.mjs" --runtime\r\nif errorlevel 1 pause\r\n');
}

if (import.meta.main) {
  if (process.argv[2] === '--runtime') {
    const { default: build } = await import('../build.json', { with: { type: 'json' } });
    compileRuntime(resolve(root, '..'), root, build.catalog);
  } else {
    const mods = readdirSync(join(root, 'mods')).filter(file => /\.(cs|json)$/.test(file));
    compile(resolve(process.argv[2] ?? 'Firebird.exe'), ['windows/Installer.cs'], [
      'windows/Installer.xaml', 'windows/compile.mjs', 'windows/install.mjs', 'windows/sidebar.mjs', ...runtime,
      'phoenix.mjs', 'framework.mjs', 'macos.mjs', 'settings.mjs', 'windows.mjs',
      'windows-settings.mjs', ...mods.map(file => 'mods/' + file),
    ]);
  }
}
