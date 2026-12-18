import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { installSettings } from './settings.mjs';

const appName = 'Discord Oxide';

export function buildMacOS({ source, output, existing, executable, binary, edits, catalog, settings, oxideVersion }) {
  if (process.platform !== 'darwin')
    throw new Error('Building a macOS app requires macOS and the Xcode Command Line Tools.');
  if (existing) {
    const plist = join(output, 'Contents/Info.plist');
    const name = execFileSync('/usr/bin/plutil', ['-extract', 'CFBundleName', 'raw', plist], { encoding: 'utf8' });
    if (![appName, 'Discord Firebird'].includes(name.trim()))
      throw new Error('Only existing Discord Oxide or Firebird builds can be replaced.');
  }
  const temp = mkdtempSync(join(dirname(output), '.phoenix-'));
  const app = join(temp, appName + '.app');
  try {
    execFileSync('/usr/bin/ditto', [source, app]);
    const plist = join(app, 'Contents/Info.plist');
    for (const key of ['CFBundleName', 'CFBundleDisplayName'])
      execFileSync('/usr/bin/plutil', ['-replace', key, '-string', appName, plist]);
    if (oxideVersion)
      execFileSync('/usr/bin/plutil', ['-replace', 'OxideVersion', '-string', oxideVersion, plist]);
    const icon = join(app, 'Contents/Resources/Discord.icns');
    const iconset = join(temp, 'Oxide.iconset');
    execFileSync('/usr/bin/iconutil', ['-c', 'iconset', icon, '-o', iconset]);
    execFileSync('/usr/bin/swift', [join(import.meta.dirname, 'icon.swift'), iconset]);
    execFileSync('/usr/bin/iconutil', ['-c', 'icns', iconset, '-o', icon]);
    execFileSync('/usr/bin/plutil', ['-remove', 'CFBundleIconName', plist]);
    if (settings) installSettings(app, catalog, oxideVersion);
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
          perror("Installing Oxide")
          exit(1)
      }
    `, app, output], { stdio: 'inherit' });
    console.log('Built', output);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
