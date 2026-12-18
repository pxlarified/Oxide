import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { applyMods, enabledMods, restoreMods } from './framework.mjs';
import { withSidebar } from './windows/sidebar.mjs';

async function editPreferences({ catalog, preferences, version }) {
  const options = [];
  for (const mod of catalog) {
    options.push({ key: mod.id, label: mod.name });
    for (const [key, option] of Object.entries(mod.settings))
      options.push({ key: mod.id + '.' + key, label: '  ' + option.label, choices: option.choices });
  }

  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    console.log('Quit Discord Oxide before saving changes.');
    while (true) {
      console.log(version ? `\nOxide v${version} mods` : '\nOxide mods');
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
  restoreMods(binary, withSidebar(build, build.catalog));
  applyMods(binary, build, withSidebar(build, enabledMods(build.catalog, build.preferences)));
  delete build.pending;

  const temp = mkdtempSync(join(dir, 'save-'));
  const config = join(dir, 'build.json');
  try {
    writeFileSync(join(temp, 'app.exe'), binary);
    writeFileSync(join(temp, 'build.json'), JSON.stringify(build));
    if (readFileSync(config, 'utf8') !== original)
      throw new Error('The build changed. Reopen Oxide Settings.');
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
  if (process.argv[2] === '--apply') {
    if (build.pending) save(build, original);
  } else if (await editPreferences(build)) save(build, original);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
