import { hash } from 'node:crypto';

export function applyMods(binary, build, mods, { validateOnly = false } = {}) {
  if (hash('sha256', binary) !== build.sha256)
    throw new Error('Unsupported executable. Check the Phoenix build and architecture.');

  const edits = [];
  for (const { name, patches } of mods) {
    if (!Array.isArray(patches) || !patches.length) throw new Error(`No patches for ${name}`);
    for (const { offset, before, after } of patches) {
      const start = Number(offset);
      if (!Number.isSafeInteger(start) || start < 0 ||
          typeof before !== 'string' || typeof after !== 'string' ||
          !/^(?:[\da-f]{2})+$/i.test(before) || !/^[\da-f]+$/i.test(after) ||
          before.length !== after.length)
        throw new Error(`Invalid patch for ${name} at ${offset}`);

      const end = start + before.length / 2;
      if (!binary.subarray(start, end).equals(Buffer.from(before, 'hex')))
        throw new Error(`Unexpected bytes for ${name} at ${offset}`);
      const conflict = edits.find(edit => start < edit.end && edit.start < end);
      if (conflict) throw new Error(`${name} overlaps ${conflict.name} at ${offset}`);
      edits.push({ name, start, end, bytes: Buffer.from(after, 'hex') });
    }
  }

  if (validateOnly) return edits;
  for (const { start, bytes } of edits) bytes.copy(binary, start);
  return edits;
}
