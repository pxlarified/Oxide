import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { installerFiles, nodeLicense } from '../package.mjs';
import { compileSettings } from '../settings.mjs';
import { oxideVersion } from '../version.mjs';

const root = dirname(import.meta.dirname);
const temp = mkdtempSync(join(tmpdir(), 'oxide-installer-'));
const volume = join(temp, 'volume');
const app = join(volume, 'Oxide Installer.app');
const contents = join(app, 'Contents');
const bin = join(contents, 'MacOS');
const resources = join(contents, 'Resources');
const frameworks = join(contents, 'Frameworks');

function run(tool, ...args) {
  execFileSync('/usr/bin/' + tool, args, { cwd: root, stdio: 'inherit' });
}

try {
  if (process.platform !== 'darwin' || process.arch !== 'arm64')
    throw new Error('Build the Mac installer on Apple Silicon with Node.js arm64.');
  for (const dir of [bin, resources, frameworks]) mkdirSync(dir, { recursive: true });
  for (const file of installerFiles('macos')) {
    mkdirSync(dirname(join(resources, file)), { recursive: true });
    copyFileSync(join(root, file), join(resources, file));
  }
  copyFileSync(process.execPath, join(bin, 'node'));
  copyFileSync(nodeLicense(), join(resources, 'NODE-LICENSE'));
  compileSettings(join(frameworks, 'Oxide.dylib'), oxideVersion);
  run('swiftc', '-O', 'macos/swap.swift', '-o', join(bin, 'swap'));
  const updater = join(temp, 'Update.o');
  run('clang', '-O2', '-fobjc-arc', '-DOXIDE_VERSION="' + oxideVersion + '"', '-c', 'macos/Update.m', '-o', updater);
  run('swiftc', '-O', '-parse-as-library', '-import-objc-header', 'macos/Update.h', updater, 'macos/Installer.swift', '-o', join(bin, 'Installer'));
  copyFileSync(join(root, 'Oxide.icns'), join(resources, 'Oxide.icns'));

  const plist = join(contents, 'Info.plist');
  writeFileSync(plist, JSON.stringify({
    CFBundleIdentifier: 'app.oxide.installer',
    CFBundleName: 'Oxide Installer',
    CFBundleExecutable: 'Installer',
    CFBundlePackageType: 'APPL',
    CFBundleIconFile: 'Oxide.icns',
    CFBundleVersion: oxideVersion.split('-')[0],
    CFBundleShortVersionString: oxideVersion.split('-')[0],
    NSHighResolutionCapable: true,
  }));
  run('plutil', '-convert', 'xml1', plist);
  run('codesign', '--force', '--sign', '-', app);
  run('codesign', '--verify', '--strict', '--deep', app);
  const output = resolve(process.argv[2] ?? 'Oxide.dmg');
  // macOS runners can briefly hold the disk image busy during creation.
  for (let attempt = 1; ; attempt++) {
    try {
      run('hdiutil', 'create', '-ov', '-format', 'UDZO', '-volname', 'Oxide',
        '-srcfolder', volume, output);
      break;
    } catch (error) {
      if (!error.status || attempt >= 3) throw error;
      console.warn(`Retrying DMG creation in ${attempt * 2}s...`);
      await delay(attempt * 2000);
    }
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
