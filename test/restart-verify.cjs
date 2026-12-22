'use strict';

// Real persistence check across two separate Electron processes.
// It uses only an isolated temporary userData directory.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const root = path.join(__dirname, '..');
const electronBinary = path.resolve(process.argv[2] || process.execPath);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'legion2-restart-'));
const file = path.join(profile, 'settings', 'proxy.json');
const logFile = path.join(os.tmpdir(), 'legion2-restart-verification.txt');
const env = {
  ...process.env,
  LEGION2_TEST_PROFILE: profile,
  LEGION2_TEST_ROOT: root,
  LEGION2_RESTART_FILE: file
};
delete env.ELECTRON_RUN_AS_NODE;

function runStage(stageName) {
  return new Promise((resolve, reject) => {
    const child = spawn(electronBinary, [path.join(__dirname, 'restart-stage.cjs'), stageName], {
      cwd: root,
      env,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let output = '';
    let errors = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, 25000);
    child.stdout.on('data', chunk => { output += chunk.toString(); });
    child.stderr.on('data', chunk => { errors += chunk.toString(); });
    child.once('error', error => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      if (timedOut) return reject(new Error('Истёк тайм-аут стадии ' + stageName + '. ' + errors));
      if (code === 0 && output.includes('STAGE_OK ' + stageName)) return resolve();
      reject(new Error(
        'Стадия ' + stageName + ' не прошла: code=' + code + ', signal=' + signal +
        '\nstdout:\n' + output + '\nstderr:\n' + errors
      ));
    });
  });
}

async function verify() {
  try {
    await runStage('create');
    const fileText = fs.readFileSync(file, 'utf8');
    const json = JSON.parse(fileText);
    const rows = json.settings?.proxies;
    if (json.schemaVersion !== 1 || !Array.isArray(rows) || rows.length !== 1 ||
        rows[0].host !== 'example.test' || rows[0].type !== 'socks4' ||
        rows[0].port !== 1080 || Object.hasOwn(rows[0], 'password')) {
      throw new Error('Сохранённый proxy.json имеет неверную структуру.');
    }
    await runStage('reopen');
    fs.writeFileSync(logFile, 'RESTART RESULT OK\n');
    console.log('Electron restart persistence passed: proxy.json and encrypted password survived a full process restart.');
    process.exitCode = 0;
  } catch (error) {
    fs.writeFileSync(logFile, 'RESTART RESULT FAIL\n' + (error.stack || error) + '\n');
    console.error(error.stack || error);
    process.exitCode = 1;
  } finally {
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

verify();
