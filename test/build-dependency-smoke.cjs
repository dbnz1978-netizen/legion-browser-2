'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');

const appBuilderRequire = createRequire(require.resolve('app-builder-lib'));
const universalRequire = createRequire(require.resolve('@electron/universal'));
const osxSignRequire = createRequire(require.resolve('@electron/osx-sign'));
const rebuildRequire = createRequire(require.resolve('@electron/rebuild'));

test('Node runtime satisfies the native build toolchain minimum', () => {
  const [major, minor] = process.versions.node.split('.').map(Number);
  assert.ok(major > 24 || (major === 24 && minor >= 15),
    'The pinned node-gyp 13 toolchain requires Node.js 24.15 or newer.');
});

test('electron-builder and its CommonJS consumers load patched plist ESM exports', () => {
  assert.ok(require('electron-builder'));
  const plistForSigning = osxSignRequire('plist');
  const plistForUniversal = universalRequire('plist');
  for (const plist of [plistForSigning, plistForUniversal]) {
    assert.equal(typeof plist.build, 'function');
    assert.equal(typeof plist.parse, 'function');
    const original = { Label: 'LEGION', Enabled: true };
    assert.deepEqual(plist.parse(plist.build(original)), original);
  }
  assert.ok(osxSignRequire('@electron/osx-sign'));
  assert.ok(universalRequire('@electron/universal'));
});

test('app-builder-lib resolves the patched minimatch and semver APIs', () => {
  const minimatch = appBuilderRequire('minimatch');
  const universalMinimatch = universalRequire('minimatch');
  const universalMinimatchVersion = JSON.parse(
    fs.readFileSync(universalRequire.resolve('minimatch/package.json'), 'utf8')
  ).version;
  const semver = appBuilderRequire('semver');
  assert.equal(universalMinimatchVersion, '11.0.20');
  assert.equal(JSON.parse(fs.readFileSync(appBuilderRequire.resolve('minimatch/package.json'), 'utf8')).version, '11.0.20');
  assert.equal(JSON.parse(fs.readFileSync(universalRequire.resolve('minimatch/package.json'), 'utf8')).version, '11.0.20');
  for (const matcher of [minimatch, universalMinimatch]) {
    assert.equal(typeof matcher.minimatch, 'function');
    assert.equal(matcher.minimatch('assets/icons/app.ico', '**/*.ico'), true);
  }
  assert.equal(semver.satisfies('45.8.2', '^45.0.0'), true);
});

test('app-builder-lib tar v8 can create and extract an archive used by the build pipeline', async () => {
  const tar = appBuilderRequire('tar');
  assert.equal(typeof tar.create, 'function');
  assert.equal(typeof tar.extract, 'function');

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'legion-tar-smoke-'));
  const source = path.join(root, 'source');
  const destination = path.join(root, 'destination');
  const archive = path.join(root, 'sample.tar');
  try {
    fs.mkdirSync(source, { recursive: true });
    fs.mkdirSync(destination, { recursive: true });
    fs.writeFileSync(path.join(source, 'payload.txt'), 'LEGION build tool smoke test');
    await tar.create({ cwd: source, file: archive }, ['payload.txt']);
    await tar.extract({ file: archive, cwd: destination });
    assert.equal(
      fs.readFileSync(path.join(destination, 'payload.txt'), 'utf8'),
      'LEGION build tool smoke test'
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('electron-rebuild resolves node-gyp 13 API after the scoped override', () => {
  const nodeGypPath = rebuildRequire.resolve('node-gyp');
  const nodeGypPackage = JSON.parse(fs.readFileSync(rebuildRequire.resolve('node-gyp/package.json'), 'utf8'));
  const nodeGyp = rebuildRequire('node-gyp');
  assert.equal(nodeGypPackage.version, '13.2.0');
  assert.ok(nodeGypPath.endsWith(path.join('node-gyp', 'lib', 'node-gyp.js')));
  assert.ok(nodeGyp);
});
