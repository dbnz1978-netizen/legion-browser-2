import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const electronEntry = require.resolve('electron');
const electronRoot = dirname(electronEntry);
const executable = join(electronRoot, 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron');

if (existsSync(executable)) {
  console.log('Electron runtime already exists:', executable);
  process.exit(0);
}

const installer = join(electronRoot, 'install.js');
if (!existsSync(installer)) {
  throw new Error('Electron install.js was not found. Run npm ci again after checking package-lock.json.');
}

console.log('Electron binary is missing. Running the official Electron installer...');
const result = spawnSync(process.execPath, [installer], {
  stdio: 'inherit',
  env: process.env
});

if (result.error) throw result.error;
if (result.status !== 0) {
  throw new Error('Electron installer failed with exit code ' + result.status);
}
if (!existsSync(executable)) {
  throw new Error('Electron installer finished but the runtime binary is still missing: ' + executable);
}

console.log('Electron runtime installed:', executable);
