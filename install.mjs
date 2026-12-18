import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  createReadStream, createWriteStream, existsSync, lstatSync, mkdirSync, mkdtempSync, renameSync, rmSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createBrotliDecompress } from 'node:zlib';
import { previousMacBuild } from './macos.mjs';
import { previousBuild } from './windows.mjs';
import { main, oxideVersion, targetPlatform, version } from './phoenix.mjs';

const packages = {
  windows: {
    platform: 'win/x64', size: '238 MB',
    sha256: '489af6998134bd66843c811bfa63ef3cec93396a765c53aec35014b51bb1e51d',
  },
  macos: {
    platform: 'osx/arm64', size: '323 MB',
    sha256: '23ef4f3912905b54fa8f7e7695d5f6524c942e22a6b7875997f586fd6b5a947c',
  },
};

async function download(dir, platform) {
  const pkg = packages[platform];
  const url = `https://development.dl2.discordapp.net/distro/phoenix/development/${pkg.platform}/${version}/full.distro`;
  const file = join(dir, 'full.distro');
  const digest = createHash('sha256');
  try {
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(300000) });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    await pipeline(response.body, async function* (chunks) {
      for await (const chunk of chunks) {
        digest.update(chunk);
        yield chunk;
      }
    }, createWriteStream(file));
  } catch (error) {
    throw new Error(`Discord download failed (${error.message}). Try again or browse for Phoenix ${version}.`);
  }
  if (digest.digest('hex') !== pkg.sha256)
    throw new Error('Unexpected Discord download. Check the pinned Phoenix package.');
  const tar = join(dir, 'phoenix.tar');
  await pipeline(createReadStream(file), createBrotliDecompress(), createWriteStream(tar));
  const extractor = platform === 'windows' ? join(process.env.SystemRoot, 'System32/tar.exe') : '/usr/bin/tar';
  execFileSync(extractor, ['-xf', tar, '-C', dir, 'files'], { windowsHide: true });
  return platform === 'windows' ? join(dir, 'files') : join(dir, 'files', 'Discord Development.app');
}

export function installerState(platform, output, source) {
  const windows = platform === 'windows';
  const installed = lstatSync(output, { throwIfNoEntry: false }) !== undefined;
  const readBuild = windows ? previousBuild : previousMacBuild;
  const previous = installed ? readBuild(output) : {};
  const reuse = installed && windows && !source && previous.phoenix === version;
  const local = reuse ? output : source;
  const app = windows ? join(output, 'Discord Oxide.exe') : output;
  const upgrade = previous.version && previous.version !== oxideVersion;
  const installedVersion = previous.version ? ' v' + previous.version : '';
  return {
    version: 'v' + oxideVersion,
    subtitle: 'Discord Phoenix Development ' + version,
    destination: 'Oxide keeps a separate copy in ' + output,
    sourceName: reuse ? 'Current Oxide installation' : local ? 'Local installation' : 'Download from Discord',
    sourcePath: local || packages[platform].size + ' download',
    installed: installed ? 'Installed' + installedVersion : '',
    primary: !installed ? 'Install' : upgrade ? 'Update to v' + oxideVersion : 'Repair / update',
    launch: installed && existsSync(app) ? app : '',
    confirmation: 'Remove ' + output + (windows ? ' and its mod settings?' : '? Your mod settings will be kept.'),
    status: 'Quit Discord before installing or updating.',
    progress: local ? 'Checking Phoenix and installing Oxide...' : 'Downloading Phoenix and installing Oxide...',
    reuse,
  };
}

async function run(action) {
  const platform = targetPlatform();
  const output = platform === 'windows' ? join(process.env.LOCALAPPDATA, 'Discord Oxide')
    : join(homedir(), 'Applications', 'Discord Oxide.app');
  const source = process.env.OXIDE_SOURCE;
  const state = installerState(platform, output, source);
  if (action === 'status') {
    console.log(JSON.stringify(state));
    return;
  }
  if (action === 'uninstall') {
    if (!state.installed) throw new Error('Oxide is already removed.');
    const removed = mkdtempSync(join(dirname(output), '.oxide-remove-'));
    try {
      renameSync(output, join(removed, basename(output)));
    } finally {
      rmSync(removed, { recursive: true, force: true });
    }
    return;
  }
  if (action !== 'install') throw new Error('Choose install or uninstall.');
  mkdirSync(dirname(output), { recursive: true });
  const temp = mkdtempSync(join(tmpdir(), 'oxide-'));
  try {
    const input = state.reuse ? output : source || await download(temp, platform);
    main(['--platform', platform, '--source', input, '--output', output], { update: state.reuse, bundled: true });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  try {
    await run(process.argv[2]);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
