import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  createWriteStream, existsSync, lstatSync, mkdirSync, mkdtempSync, renameSync, rmSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { previousMacBuild } from './macos.mjs';
import { previousBuild } from './windows.mjs';
import { main, oxideVersion, targetPlatform } from './phoenix.mjs';

const patcherCommit = '3f3e5e4f73781f2b603329fd8400b7642d146d67';

async function latestPackage(platform, signal) {
  const [os, arch] = platform === 'windows' ? ['win', 'x64'] : ['osx', 'arm64'];
  const manifest = new URL('https://updates.discord.com/distributions/phoenix/manifests/latest');
  manifest.search = new URLSearchParams({ platform: os, arch, channel: 'development' });
  const response = await fetch(manifest, { redirect: 'error', signal });
  if (!response.ok) throw new Error('Manifest HTTP ' + response.status);
  const { full } = await response.json();
  const version = full?.host_version;
  if (!Array.isArray(version) || !version.length || !version.every(n => Number.isSafeInteger(n) && n >= 0) ||
      !Number.isSafeInteger(full.package_size) || full.package_size <= 0 || !/^[a-f0-9]{64}$/.test(full.package_sha256))
    throw new Error('Invalid Phoenix package manifest');

  const url = `https://development.dl2.discordapp.net/distro/phoenix/development/${os}/${arch}/${version.join('.')}/full.distro`;
  if (full.url !== url) throw new Error('Unexpected Phoenix package URL');
  return full;
}

const stopFile = process.env.OXIDE_STOP_FILE;
let finalizing = false;
const cancellation = new AbortController();

// Synchronous patch steps block timers, so check the file at each step too.
function checkStop() {
  if (!finalizing && stopFile && existsSync(stopFile)) cancellation.abort();
}

function progress(label, done, total, speed = '') {
  checkStop();
  cancellation.signal.throwIfAborted();
  const percent = total ? Math.floor(done * 100 / total) : -1;
  const detail = total ? percent + '%' : Math.floor(done / 1000) + ' KB';
  console.error(`OXIDE_PROGRESS\t${percent}\t${label}  ${detail}${speed}`);
}

async function saveDownload(response, file, label, total, digest) {
  let size = 0;
  let last = performance.now();
  let previous = 0;
  await pipeline(response.body, async function* (chunks) {
    for await (const chunk of chunks) {
      size += chunk.length;
      if (total && size > total) throw new Error('Oversized download');
      digest?.update(chunk);
      const now = performance.now();
      if (now - last >= 250 && size !== total) {
        const rate = (size - previous) * 1000 / (now - last);
        const speed = rate >= 1e6 ? (rate / 1e6).toFixed(1) + ' MB/s' : Math.round(rate / 1000) + ' KB/s';
        progress(label, size, total, ` (${speed})`);
        previous = size;
        last = now;
      }
      yield chunk;
    }
  }, createWriteStream(file));
  if (total && size !== total) throw new Error('Incomplete download');
}

export function canReusePhoenix(installed, latest) {
  return typeof installed === 'string' && /^\d+(?:\.\d+)+$/.test(installed) &&
    installed.localeCompare(latest.join('.'), 'en', { numeric: true }) >= 0;
}

async function download(dir, platform, installedPhoenix) {
  const file = join(dir, 'full.distro');
  const digest = createHash('sha256');
  let pkg;
  try {
    progress('Checking Phoenix version', 0, 1);
    const signal = AbortSignal.any([cancellation.signal, AbortSignal.timeout(300000)]);
    pkg = await latestPackage(platform, signal);
    if (canReusePhoenix(installedPhoenix, pkg.host_version)) return { reuse: true };
    progress('Downloading Discord', 0, 1);
    const response = await fetch(pkg.url, { redirect: 'error', signal });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    await saveDownload(response, file, 'Downloading Discord', pkg.package_size, digest);
    if (digest.digest('hex') !== pkg.package_sha256)
      throw new Error('Phoenix package does not match the manifest');
  } catch (error) {
    throw new Error(`Discord download failed (${error.message}). Try again or browse for a local Phoenix build.`);
  }
  progress('Downloading Discord', 1, 1);
  return { input: await patch(dir, platform, file, pkg.package_sha256), reuse: false };
}

async function patch(dir, platform, distro, sha256) {
  const archive = join(dir, 'patcher.tar.gz');
  try {
    progress('Downloading patcher', 0, 0);
    const url = `https://codeload.github.com/Vendicated/DiscordPhoenixPatcher/tar.gz/${patcherCommit}`;
    const response = await fetch(url, { signal: AbortSignal.any([cancellation.signal, AbortSignal.timeout(60000)]) });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const total = response.headers.has('content-encoding') ? 0 : Number(response.headers.get('content-length'));
    await saveDownload(response, archive, 'Downloading patcher', total);
    progress('Downloading patcher', 1, 1);
  } catch (error) {
    throw new Error(`DiscordPhoenixPatcher download failed (${error.message}). Try again or browse for a local Phoenix build.`);
  }
  progress('Patching Discord', 0, 2);
  const patcher = join(dir, 'patcher');
  mkdirSync(patcher);
  const extractor = platform === 'windows' ? join(process.env.SystemRoot, 'System32/tar.exe') : '/usr/bin/tar';
  execFileSync(extractor, ['-xzf', archive, '-C', patcher, '--strip-components=1'], { windowsHide: true });
  progress('Patching Discord', 1, 2);
  const output = join(dir, 'phoenix');
  const [os, arch] = platform === 'windows' ? ['win', 'x64'] : ['osx', 'arm64'];
  const child = spawn(process.execPath, [
    join(patcher, 'scripts', 'patchDesktop.ts'), '--input', distro, '--sha256', sha256,
    '--platform', os, '--architecture', arch, '--output', output,
  ], { cwd: patcher, stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true });
  const stop = () => child.kill();
  cancellation.signal.addEventListener('abort', stop);
  try {
    await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', code => code === 0 ? resolve() : reject(new Error('Discord patcher failed.')));
    });
  } finally {
    cancellation.signal.removeEventListener('abort', stop);
  }
  progress('Patching Discord', 2, 2);
  return platform === 'windows' ? output : join(output, 'Discord Development.app');
}

export function installerState(platform, output, source) {
  const windows = platform === 'windows';
  const installed = lstatSync(output, { throwIfNoEntry: false }) !== undefined;
  const readBuild = windows ? previousBuild : previousMacBuild;
  const previous = installed ? readBuild(output) : {};
  const installedPhoenix = windows && !source ? previous.phoenix : undefined;
  const app = windows ? join(output, 'Discord Oxide.exe') : output;
  const upgrade = previous.version && previous.version !== oxideVersion;
  const installedVersion = previous.version ? ' v' + previous.version : '';
  return {
    version: 'v' + oxideVersion,
    subtitle: 'Discord Phoenix Development',
    destination: 'Oxide keeps a separate copy in ' + output,
    sourceName: source ? 'Local installation' : 'Download from Discord',
    sourcePath: source || 'Latest Phoenix build',
    installed: installed ? 'Installed' + installedVersion : '',
    primary: !installed ? 'Install' : upgrade ? 'Update to v' + oxideVersion : 'Repair / update',
    launch: installed && existsSync(app) ? app : '',
    confirmation: 'Remove ' + output + (windows ? ' and its mod settings?' : '? Your mod settings will be kept.'),
    status: 'Quit Discord before installing or updating.',
    progress: source ? 'Checking Phoenix...' : 'Checking Phoenix version...',
    installedPhoenix,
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
  const timer = stopFile ? setInterval(checkStop, 100) : undefined;
  try {
    const { input, reuse } = source ? { input: source, reuse: false }
      : await download(temp, platform, state.installedPhoenix);
    main(['--platform', platform, '--source', reuse ? output : input, '--output', output], {
      update: reuse, bundled: true,
      progress(label, done, total) {
        progress(label, done, total);
        // Step six starts the atomic macOS swap. Ignore late stop requests.
        if (stopFile && done === 6) {
          finalizing = true;
          progress('Finishing installation...', done, total);
        }
      },
    });
  } catch (error) {
    checkStop();
    if (cancellation.signal.aborted) throw new Error('Installation stopped.');
    throw error;
  } finally {
    clearInterval(timer);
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
