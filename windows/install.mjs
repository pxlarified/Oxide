import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createBrotliDecompress } from 'node:zlib';
import { previousBuild } from '../windows.mjs';
import { main, version } from '../phoenix.mjs';

const output = join(process.env.LOCALAPPDATA, 'Discord Firebird');

async function download(dir) {
  const url = 'https://development.dl2.discordapp.net/distro/phoenix/development/win/x64/' + version + '/full.distro';
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(300000) });
  if (!response.ok) throw new Error('Discord download failed (HTTP ' + response.status + ').');
  const file = join(dir, 'full.distro');
  const digest = createHash('sha256');
  await pipeline(response.body, async function* (chunks) {
    for await (const chunk of chunks) {
      digest.update(chunk);
      yield chunk;
    }
  }, createWriteStream(file));
  if (digest.digest('hex') !== '489af6998134bd66843c811bfa63ef3cec93396a765c53aec35014b51bb1e51d')
    throw new Error('Unexpected Discord download. Check the pinned Phoenix package.');
  const tar = join(dir, 'phoenix.tar');
  await pipeline(createReadStream(file), createBrotliDecompress(), createWriteStream(tar));
  execFileSync(join(process.env.SystemRoot, 'System32/tar.exe'), ['-xf', tar, '-C', dir, 'files'], { windowsHide: true });
  return join(dir, 'files');
}

try {
  if (Number(process.versions.node.split('.')[0]) < 24) throw new Error('Install Node.js 24 or newer.');
  if (process.argv[2] === 'uninstall') {
    previousBuild(output);
    const removed = mkdtempSync(join(process.env.LOCALAPPDATA, '.firebird-remove-'));
    try {
      renameSync(output, join(removed, 'Discord Firebird'));
    } finally {
      rmSync(removed, { recursive: true, force: true });
    }
  } else if (process.argv[2] === 'update') {
    main(['--platform', 'windows', '--source', output, '--output', output], { update: true });
  } else if (process.argv[2] === 'install') {
    const temp = mkdtempSync(join(tmpdir(), 'firebird-'));
    try {
      const source = process.env.FIREBIRD_SOURCE || await download(temp);
      main(['--platform', 'windows', '--source', source, '--output', output]);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  } else throw new Error('Choose install, update or uninstall.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
