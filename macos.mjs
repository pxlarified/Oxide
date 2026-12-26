import { execFileSync } from 'node:child_process';
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { compileSettings } from './settings.mjs';

const appName = 'Discord Oxide';

// Preflight both hooks and the two helpers used by mods/sidebar.h together.
export const macSidebars = [{
  layout: '102043',
  patches: [
    { offset: 0x265d7c, before: 'fd7bbfa9fd030091010040f9220080520301805204158052' },
    { offset: 0x7c16254, before: '36c8bd14' },
    { offset: 0x1b2afc, before: '191c0012fc7f54393f031c6be2179f1a' },
    { offset: 0x1b4210, before: 'e86306910001c03de087843de8d740f9' },
  ],
}, {
  layout: '101991',
  patches: [
    { offset: 0x24d648, before: 'fd7bbfa9fd030091010040f9220080520301805204158052' },
    { offset: 0x7c1669c, before: '744ebf14' },
    { offset: 0x2567c8, before: '171c0012f37f5539ff02136be2179f1a' },
    { offset: 0x2583f0, before: 'e8e306910009c03de097843de8f740f9' },
  ],
}, {
  layout: '101686',
  patches: [
    { offset: 0x2dcc00, before: 'fd7bbfa9fd030091' },
    { offset: 0x7c15118, before: '51a1b214' },
    { offset: 0x2e7574, before: '1c1c0012f33f55399f03136be2179f1a' },
    { offset: 0x2e92bc, before: 'e8a306910009c03de0db813de8ef40f9' },
  ],
}];

export function previousMacBuild(output) {
  const plist = join(output, 'Contents/Info.plist');
  if (lstatSync(output).isDirectory() && lstatSync(plist, { throwIfNoEntry: false })?.isFile()) {
    const info = JSON.parse(execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', plist]));
    if ([appName, 'Discord Firebird'].includes(info.CFBundleName) &&
        info.CFBundleExecutable === 'Discord Development' &&
        info.CFBundleIdentifier === 'com.hnc.DiscordDevelopment')
      return { version: info.OxideVersion };
  }
  throw new Error('Only existing Discord Oxide or Firebird builds can be replaced.');
}

export function buildMacOS({ step, source, output, existing, executable, binary, edits, catalog, sidebar, settings, bundled, oxideVersion }) {
  if (process.platform !== 'darwin')
    throw new Error('Building a macOS app requires macOS and the Xcode Command Line Tools.');
  if (existing) previousMacBuild(output);
  const temp = mkdtempSync(join(dirname(output), '.phoenix-'));
  const app = join(temp, appName + '.app');
  try {
    execFileSync('/usr/bin/ditto', [source, app]);
    step?.(4);
    const plist = join(app, 'Contents/Info.plist');
    for (const key of ['CFBundleName', 'CFBundleDisplayName'])
      execFileSync('/usr/bin/plutil', ['-replace', key, '-string', appName, plist]);
    if (oxideVersion)
      execFileSync('/usr/bin/plutil', ['-replace', 'OxideVersion', '-string', oxideVersion, plist]);
    copyFileSync(join(import.meta.dirname, 'macos/Discord.icns'), join(app, 'Contents/Resources/Discord.icns'));
    execFileSync('/usr/bin/plutil', ['-replace', 'CFBundleIconFile', '-string', 'Discord.icns', plist]);
    const info = JSON.parse(execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', plist]));
    if ('CFBundleIconName' in info)
      execFileSync('/usr/bin/plutil', ['-remove', 'CFBundleIconName', plist]);
    if (settings) {
      // The bundled library is compiled before we know which Phoenix build the user selected.
      execFileSync('/usr/bin/plutil', ['-replace', 'OxideMods', '-json', JSON.stringify(catalog), plist]);
      execFileSync('/usr/bin/plutil', ['-replace', 'OxideSidebar', '-string', sidebar || '', plist]);
      const dir = join(app, 'Contents/Frameworks');
      mkdirSync(dir, { recursive: true });
      const library = join(dir, 'Oxide.dylib');
      if (bundled) copyFileSync(join(import.meta.dirname, '../Frameworks/Oxide.dylib'), library);
      else compileSettings(library, oxideVersion);
    }
    writeFileSync(join(app, executable), binary);
    step?.(5);
    execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', app]);
    execFileSync('/usr/bin/codesign', ['--verify', '--strict', '--deep', app]);
    const signed = readFileSync(join(app, executable));
    for (const { start, end } of edits)
      if (!signed.subarray(start, end).equals(binary.subarray(start, end))) throw new Error('Patch changed during signing');
    step?.(6);
    // Swap atomically so the old bundle moves into temp only after verification.
    const args = [app, output, existing ? 'replace' : 'create'];
    if (bundled) execFileSync(join(import.meta.dirname, '../MacOS/swap'), args);
    else execFileSync('/usr/bin/swift', [join(import.meta.dirname, 'macos/swap.swift'), ...args]);
    console.log('Built', output);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
