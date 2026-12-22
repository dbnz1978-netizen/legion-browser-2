'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, existsSync } = require('node:fs');
const { join } = require('node:path');
const root = join(__dirname, '..');

test('версия и команды выпуска заданы', async () => {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const { bumpVersion } = await import('../scripts/github.mjs');
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  assert.equal(bumpVersion('0.1.0', 'patch'), '0.1.1');
  assert.equal(bumpVersion('0.1.0', 'minor'), '0.2.0');
  assert.equal(bumpVersion('0.1.0', 'major'), '1.0.0');
  assert.equal(bumpVersion('0.1.0', '0.1.0'), '0.1.0');
  assert.throws(() => bumpVersion('0.1.0', '0.0.9'));
  assert.equal(pkg.build.publish[0].provider, 'github');
  assert.equal(pkg.build.publish[0].owner, 'dbnz1978-netizen');
  assert.equal(pkg.build.publish[0].repo, 'legion-browser-2');
  assert.equal(pkg.build.win.target[0].target, 'nsis');
  assert.ok(pkg.dependencies['electron-updater']);
  assert.equal(pkg.allowScripts[`electron@${pkg.devDependencies.electron}`], true,
    'Точная версия Electron должна иметь разрешённый install-script');
  assert.equal(pkg.allowScripts['electron-winstaller@5.4.0'], true);
  assert.ok(pkg.scripts.release && pkg.scripts['update:download']);
});

test('локальные доступы исключены из публикации', () => {
  const ignore = readFileSync(join(root, '.gitignore'), 'utf8');
  assert.match(ignore, /^ТОКЕН\*\.txt$/m);
  assert.match(ignore, /^release\/$/m);
  assert.match(ignore, /^node_modules\/$/m);
  const tokenName = 'ТОКЕН ПОДКЛЮЧЕНИЯ К github.com.txt';
  if (existsSync(join(root, tokenName))) assert.match(ignore, /^ТОКЕН\*\.txt$/m);
});
