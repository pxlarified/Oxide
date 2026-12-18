import { settingsCatalog } from './settings.mjs';
import assert from 'node:assert/strict';
import { hash } from 'node:crypto';
import { test } from 'node:test';
import { applyMods } from './framework.mjs';
import silentType from './mods/silent-type.json' with { type: 'json' };

test('a later conflict leaves the entire input untouched', () => {
  const binary = Buffer.from('00112233', 'hex');
  const build = { sha256: hash('sha256', binary) };
  const first = { name: 'first', patches: [{ offset: 0, before: '0011', after: 'ffff' }] };
  const second = { name: 'second', patches: [{ offset: 1, before: '1122', after: 'eeee' }] };
  assert.throws(() => applyMods(binary, build, [first, second]), /overlaps/);
  assert.equal(binary.toString('hex'), '00112233');
});

test('SilentType changes TBZ W22, bit 0 to B with the same cleanup destination', () => {
  const { offset, before, after } = silentType.patches.find(patch => patch.offset === '0xb767264');
  const original = Buffer.from(before, 'hex').readUInt32LE();
  const patched = Buffer.from(after, 'hex').readUInt32LE();
  assert.equal(original & 0xfff8001f, 0x36000016);
  assert.equal(patched >>> 26, 0b000101);
  const target = Number(offset) + ((original << 13) >> 18) * 4;
  assert.equal(target, 0xb767614);
  assert.equal(Number(offset) + ((patched << 6) >> 6) * 4, target);
});

test('Settings validates disabled mods without baking their patches into the executable', () => {
  const binary = Buffer.from('0011', 'hex');
  const build = { sha256: hash('sha256', binary) };
  const mod = {
    name: 'Example',
    settings: { dots: { label: 'Hide dots', default: true } },
    patches: [{ offset: '0x1', before: '11', after: 'ff', setting: 'dots' }],
  };
  const available = new Map([['example', mod]]);
  const catalog = settingsCatalog(available, []);
  assert.equal(catalog[0].enabled, false);
  assert.equal(catalog[0].settings.dots.default, true);
  applyMods(binary, build, catalog, { validateOnly: true });
  assert.equal(binary.toString('hex'), '0011');
  mod.patches.push({ ...mod.patches[0], setting: 'missing' });
  assert.throws(() => settingsCatalog(available, ['example']), /Unknown setting/);
});

test('choice settings require a declared default and patch condition', () => {
  const mode = { label: 'Mode', choices: ['Normal', 'Quiet'], default: 'Normal' };
  const patch = { offset: 0, before: '01', after: '00', setting: 'mode', when: 'Quiet' };
  const mods = new Map([['example', { name: 'Example', settings: { mode }, patches: [patch] }]]);
  const [mod] = settingsCatalog(mods, ['example']);
  assert.equal(mod.enabled, true);
  assert.equal(mod.patches[0].when, 'Quiet');
  patch.when = 'Unknown';
  assert.throws(() => settingsCatalog(mods, []), /Invalid condition/);
  mode.default = 'Unknown';
  assert.throws(() => settingsCatalog(mods, []), /Invalid setting/);
});
