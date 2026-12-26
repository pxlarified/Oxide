import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { matchesPatches } from './framework.mjs';

export function modCatalog(platform, positionals = [], settings = true, binary) {
  const mods = ['silent-type', 'stream-quality', 'vc-double-click'];
  if (platform === 'windows') mods.push('platform-indicator');
  const available = new Map();
  for (const file of mods) {
    const mod = JSON.parse(readFileSync(new URL('./mods/' + file + '.json', import.meta.url), 'utf8'));
    const variants = [...Object.values(mod.buildPatches ?? {}), mod.alternatePatches];
    const match = binary && variants.find(group => group?.[platform] &&
      matchesPatches(binary, { patches: group[platform] }));
    const patches = match?.[platform] ?? mod.patches[platform];
    if (!patches) throw new Error(`Missing ${platform} patches for ${file}`);
    available.set(file, { ...mod, patches });
  }
  const selected = positionals.length ? positionals.filter(id => id !== 'settings') :
    settings ? mods : ['silent-type', 'stream-quality'];
  return settingsCatalog(available, selected);
}

function voiceLabelPattern({ voiceLabels, lockLabels = [] }) {
  if (!voiceLabels) return;
  const types = voiceLabels.map(RegExp.escape).join('|');
  // Phoenix appends lock states and Japanese stage limits in parentheses.
  // Keep these details out of the row identity and reject other types like (thread).
  const details = ['[^（(]', '（上限 [^）]*）', ...lockLabels.map(RegExp.escape)].join('|');
  return `^.*(?:${types})(?=$|[,，、 ](?:${details})*$)`;
}

export function settingsCatalog(available, selected) {
  const ids = new Set();
  return Array.from(available, ([file, mod]) => {
    const id = mod.id ?? file;
    if (typeof id !== 'string' || !/^[\w-]+$/.test(id) || !/^[\w-]+$/.test(file) ||
        id === 'settings' || ids.has(id) || (id !== file && available.has(id)))
      throw new Error(`Invalid or duplicate mod ID: ${id}`);
    ids.add(id);
    if (typeof mod.name !== 'string' || !mod.name.trim()) throw new Error(`Missing name for ${id}`);
    const settings = mod.settings ?? {};
    if (typeof settings !== 'object' || Array.isArray(settings) ||
        (mod.runtime !== undefined && typeof mod.runtime !== 'boolean'))
      throw new Error(`Invalid settings for ${id}`);
    for (const [key, option] of Object.entries(settings)) {
      const choices = option?.choices;
      const valid = choices === undefined ? typeof option?.default === 'boolean' :
        Array.isArray(choices) && choices.length >= 2 && new Set(choices).size === choices.length &&
        choices.every(value => typeof value === 'string' && value.trim()) && choices.includes(option.default);
      if (!valid || !/^[\w-]+$/.test(key) || typeof option.label !== 'string' || !option.label.trim() ||
          (!mod.runtime && !mod.patches.some(patch => patch.setting === key)))
        throw new Error(`Invalid setting ${id}.${key}`);
    }
    const patches = mod.patches.map(({ offset, before, after, setting, when }) => {
      if (setting !== undefined && (typeof setting !== 'string' || !Object.hasOwn(settings, setting)))
        throw new Error(`Unknown setting ${id}.${setting}`);
      const choices = setting && settings[setting].choices;
      if (choices ? !choices.includes(when) : when !== undefined)
        throw new Error(`Invalid condition for ${id}.${setting}`);
      return { offset: Number(offset), before, after, setting, when };
    });
    return { id, file, name: mod.name, description: mod.description, enabled: selected.includes(id) || selected.includes(file),
      runtime: mod.runtime === true, settings, patches, voiceLabelPattern: voiceLabelPattern(mod) };
  });
}

// Only use padding between the Mach-O load commands and the first section.
function firstSection(binary, end) {
  for (let offset = 32; offset + 8 <= end; ) {
    const size = binary.readUInt32LE(offset + 4);
    if (size < 8 || offset + size > end) break;
    if (binary.readUInt32LE(offset) === 0x19 && size >= 152 && binary.readUInt32LE(offset + 64))
      return binary.readUInt32LE(offset + 72 + 48); // LC_SEGMENT_64, first section's file offset
    offset += size;
  }
  throw new Error('Missing Mach-O section');
}

export function loadSettings(binary) {
  const path = Buffer.from('@executable_path/../Frameworks/Oxide.dylib\0');
  const size = (24 + path.length + 7) & ~7;
  const start = 32 + binary.readUInt32LE(20);
  // An existing Oxide copy already has this load command at the end of its header.
  const last = start - size;
  if (last >= 32 && start <= binary.length && binary.readUInt32LE(last) === 0xc &&
      binary.readUInt32LE(last + 4) === size && binary.readUInt32LE(last + 8) === 24 &&
      binary.subarray(last + 24, last + 24 + path.length).equals(path)) return;
  if (binary.readUInt32LE(0) !== 0xfeedfacf || start + size > binary.length ||
      start + size > firstSection(binary, start) ||
      binary.subarray(start, start + size).some(Boolean))
    throw new Error('No room for the Settings load command');
  binary.writeUInt32LE(0xc, start); // LC_LOAD_DYLIB
  binary.writeUInt32LE(size, start + 4);
  binary.writeUInt32LE(24, start + 8);
  path.copy(binary, start + 24);
  binary.writeUInt32LE(binary.readUInt32LE(16) + 1, 16);
  binary.writeUInt32LE(start + size - 32, 20);
}

export function compileSettings(library, oxideVersion) {
  execFileSync('/usr/bin/clang', ['-arch', 'arm64', '-dynamiclib', '-fobjc-arc', '-framework', 'AppKit', '-framework', 'QuartzCore',
    ...(oxideVersion ? ['-DOXIDE_VERSION="' + oxideVersion + '"'] : []),
    fileURLToPath(new URL('./macos/Update.m', import.meta.url)),
    '-install_name', '@rpath/Oxide.dylib', fileURLToPath(new URL('./mods/settings.m', import.meta.url)),
    '-o', library], { stdio: 'inherit' });
  execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', library]);
}
