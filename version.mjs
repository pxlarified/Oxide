import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

export function readVersion(file) {
  const { version } = parseEnv(readFileSync(file, 'utf8'));
  if (!version) throw new Error('Missing version in project.properties');
  return version;
}

export const oxideVersion = readVersion(new URL('./project.properties', import.meta.url));
