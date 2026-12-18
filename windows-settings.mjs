import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { applyMods, enabledMods } from './framework.mjs';

async function editPreferences({ catalog, preferences }) {
  const options = [];
  for (const mod of catalog) {
    options.push({ key: mod.id, label: mod.name });
    for (const [key, option] of Object.entries(mod.settings))
      options.push({ key: mod.id + '.' + key, label: '  ' + option.label, choices: option.choices });
  }

  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    console.log('Quit Discord Firebird before saving changes.');
    while (true) {
      console.log('\nFirebird mods');
      for (const [index, { key, label }] of options.entries()) {
        const value = preferences[key];
        console.log(index + 1, label, typeof value === 'boolean' ? (value ? 'On' : 'Off') : value);
      }
      const answer = (await prompt.question('Choose a number to change, S to save or Q to quit: ')).trim().toLowerCase();
      if (answer === 'q') return false;
      if (answer === 's') return true;
      const option = options[Number(answer) - 1];
      if (!option) continue;
      const { key, choices } = option;
      preferences[key] = choices ? choices[(choices.indexOf(preferences[key]) + 1) % choices.length] : !preferences[key];
    }
  } finally {
    prompt.close();
  }
}

function save(build, original) {
  const dir = import.meta.dirname;
  const file = join(dirname(dir), build.executable);
  const binary = readFileSync(file);
  // Restore only known edits in memory, then verify the original executable hash.
  for (const mod of build.catalog) {
    for (const { offset, before, after } of mod.patches) {
      const current = binary.subarray(offset, offset + before.length / 2);
      if (current.equals(Buffer.from(after, 'hex'))) current.write(before, 'hex');
    }
  }
  applyMods(binary, build, enabledMods(build.catalog, build.preferences));

  const temp = mkdtempSync(join(dir, 'save-'));
  const config = join(dir, 'build.json');
  try {
    writeFileSync(join(temp, 'app.exe'), binary);
    writeFileSync(join(temp, 'build.json'), JSON.stringify(build));
    if (readFileSync(config, 'utf8') !== original)
      throw new Error('The build changed. Reopen Firebird Settings.');
    renameSync(join(temp, 'build.json'), config);
    try {
      renameSync(join(temp, 'app.exe'), file);
    } catch (error) {
      writeFileSync(join(temp, 'original.json'), original);
      renameSync(join(temp, 'original.json'), config);
      throw error;
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

try {
  const original = readFileSync(join(import.meta.dirname, 'build.json'), 'utf8');
  const build = JSON.parse(original);
  if (await editPreferences(build)) save(build, original);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
