import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { modCatalog } from './settings.mjs';

// Both native installers run the same Node entry point and ship its module graph.
export function installerFiles(platform) {
  const catalog = modCatalog(platform);
  return [
    'install.mjs', 'project.properties', 'version.mjs', 'phoenix.mjs', 'framework.mjs',
    'settings.mjs', 'macos.mjs', 'windows.mjs', 'windows/compile.mjs', 'windows/sidebar.mjs',
    platform === 'windows' ? 'windows/discord.ico' : 'macos/Discord.icns',
    ...catalog.map(mod => 'mods/' + mod.file + '.json'),
  ];
}

export function nodeLicense() {
  const dir = dirname(process.execPath);
  const license = [join(dir, 'LICENSE'), join(dir, '../LICENSE'), join(dir, '../share/doc/node/LICENSE')]
    .find(existsSync);
  if (!license) throw new Error('Use an official Node.js distribution with its LICENSE file.');
  return license;
}
