import { hash } from 'node:crypto';

// Reverse only recognized Oxide edits. applyMods verifies the resulting hash
// before applying any new preferences, even when all mods are disabled.
export function restoreMods(binary, catalog) {
  for (const mod of catalog) {
    for (const { offset, before, after } of mod.patches) {
      const current = binary.subarray(offset, offset + before.length / 2);
      if (current.equals(Buffer.from(after, 'hex'))) current.write(before, 'hex');
    }
  }
}

export function matchesPatches(binary, mod) {
  return mod.patches.every(({ offset, before }) =>
    binary.subarray(Number(offset), Number(offset) + before.length / 2).equals(Buffer.from(before, 'hex')));
}

export function applyMods(binary, build, mods, { validateOnly = false, onMismatch } = {}) {
  if (build) {
    // Older installations stored a list of accepted source hashes.
    const hashes = Array.isArray(build.sha256) ? build.sha256 : [build.sha256];
    if (!hashes.includes(hash('sha256', binary)))
      throw new Error('The installed Phoenix executable changed. Select a fresh Phoenix source.');
  }

  const edits = [];
  for (const mod of mods) {
    const { name, patches } = mod;
    if (!Array.isArray(patches) || !patches.length) throw new Error(`No patches for ${name}`);
    const firstEdit = edits.length;
    for (const { offset, before, after } of patches) {
      const start = Number(offset);
      if (!Number.isSafeInteger(start) || start < 0 ||
          typeof before !== 'string' || typeof after !== 'string' ||
          !/^(?:[\da-f]{2})+$/i.test(before) || !/^[\da-f]+$/i.test(after) ||
          before.length !== after.length)
        throw new Error(`Invalid patch for ${name} at ${offset}`);

      const end = start + before.length / 2;
      if (!binary.subarray(start, end).equals(Buffer.from(before, 'hex'))) {
        if (!validateOnly || !onMismatch) throw new Error(`Unexpected bytes for ${name} at ${offset}`);
        // A mod's edits must succeed together. Keep other verified edits.
        edits.length = firstEdit;
        onMismatch(mod, start);
        break;
      }
      const conflict = edits.find(edit => start < edit.end && edit.start < end);
      if (conflict) throw new Error(`${name} overlaps ${conflict.name} at ${offset}`);
      edits.push({ name, start, end, bytes: Buffer.from(after, 'hex') });
    }
  }

  if (validateOnly) return edits;
  for (const { start, bytes } of edits) bytes.copy(binary, start);
  return edits;
}

export function modPreferences(catalog, saved = {}) {
  const values = {};
  for (const mod of catalog) {
    // Older builds keyed preferences by the manifest filename.
    const legacy = mod.file ?? mod.id;
    const enabled = saved[mod.id] ?? saved[legacy];
    values[mod.id] = typeof enabled === 'boolean' ? enabled : mod.enabled;
    for (const [key, option] of Object.entries(mod.settings)) {
      const name = mod.id + '.' + key;
      const value = saved[name] ?? saved[legacy + '.' + key];
      const valid = option.choices ? option.choices.includes(value) : typeof value === 'boolean';
      values[name] = valid ? value : option.default;
    }
  }
  return values;
}

export function enabledMods(catalog, preferences = modPreferences(catalog)) {
  return catalog.filter(mod => preferences[mod.id]).map(mod => ({
    ...mod,
    patches: mod.patches.filter(({ setting, when }) =>
      !setting || preferences[mod.id + '.' + setting] === (when ?? true)),
  })).filter(mod => mod.patches.length);
}
