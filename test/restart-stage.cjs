'use strict';

// Real multi-process persistence check: write settings in one Electron process,
// exit it, and verify the same encrypted profile from a fresh process.
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, safeStorage } = require('electron');

const root = path.join(__dirname, '..');
const stageName = process.argv[process.argv.length - 1];
const profile = process.env.LEGION2_TEST_PROFILE;
const file = process.env.LEGION2_RESTART_FILE;
const expectedPassword = 'пароль @: # 一\\';

if (!profile || !file || path.resolve(file) !== path.resolve(profile, 'settings', 'proxy.json')) {
  throw new Error('Для проверки нужен отдельный временный профиль и путь proxy.json внутри него.');
}
app.setPath('userData', profile);

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
function check(value, message) {
  if (!value) throw new Error(message);
}
async function waitFor(fn, message, timeoutMs = 20000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const value = await fn();
      if (value) return value;
    } catch {}
    await pause(100);
  }
  throw new Error(message);
}
function storedRecord() {
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  check(json.schemaVersion === 1, 'Неверная версия proxy.json.');
  check(Array.isArray(json.settings?.proxies) && json.settings.proxies.length === 1,
    'В proxy.json должна быть ровно одна запись.');
  return json.settings.proxies[0];
}
async function revealPassword(record) {
  const result = await safeStorage.decryptStringAsync(Buffer.from(record.passwordEncrypted, 'base64'));
  return result.result;
}

// Main должен запросить single-instance lock до app.whenReady().
require(path.join(root, 'src', 'main.cjs'));

async function scenario() {
  const win = await waitFor(() => {
    const candidate = BrowserWindow.getAllWindows().find(item =>
      !item.isDestroyed() && item.webContents.getURL().startsWith('file:') &&
      !item.webContents.isLoading());
    return candidate || null;
  }, 'Главное окно не запустилось.');

  const mainFrame = () => win.webContents.mainFrame;
  const js = code => mainFrame().executeJavaScript(code, true);
  const settingsFrame = () => mainFrame().framesInSubtree.find(frame =>
    decodeURIComponent(frame.url).endsWith('/settings/index.html'));
  const pjs = code => settingsFrame().executeJavaScript(code, true);

  await js('document.getElementById("settings-button").click(); true');
  await waitFor(async () => {
    const frame = settingsFrame();
    return frame && await frame.executeJavaScript(
      'document.readyState === "complete" && Boolean(document.getElementById("proxy-add"))', true
    );
  }, 'Единая страница настроек не загрузилась.');

  if (stageName === 'create') {
    await pjs('document.getElementById("proxy-add").click(); true');
    const setField = async (id, value) => pjs(
      '(()=>{const el=document.getElementById(' + JSON.stringify(id) + ');' +
      'el.value=' + JSON.stringify(value) + ';' +
      'el.dispatchEvent(new Event("input",{bubbles:true}));' +
      'el.dispatchEvent(new Event("change",{bubbles:true}));return el.value;})()'
    );
    for (const [id, value] of [
      ['proxy-type', 'socks4'],
      ['proxy-host', 'example.test'],
      ['proxy-port', '1080'],
      ['proxy-username', 'restart-login'],
      ['proxy-password', expectedPassword]
    ]) await setField(id, value);

    await pjs('document.getElementById("proxy-form").requestSubmit(); true');
    await waitFor(() => pjs('document.getElementById("proxy-editor").hidden'),
      'Форма прокси не была добавлена в черновик.');
    await waitFor(() => pjs('document.getElementById("save-settings").disabled === false'),
      'Общая кнопка сохранения не активировалась.');
    await pjs('document.getElementById("save-settings").click(); true');
    await waitFor(() => fs.existsSync(file) && storedRecord().host === 'example.test',
      'proxy.json не был сохранён.');

    const row = storedRecord();
    check(row.id && row.createdAt && row.updatedAt, 'У записи отсутствуют ID или даты.');
    check(typeof row.passwordEncrypted === 'string' && row.passwordEncrypted.length > 0,
      'Пароль не зашифрован.');
    check(!Object.hasOwn(row, 'password'), 'В хранилище обнаружен открытый пароль.');
    check(!fs.readFileSync(file, 'utf8').includes(expectedPassword),
      'Открытый пароль найден в proxy.json.');
    check(await revealPassword(row) === expectedPassword,
      'Пароль после сохранения не расшифровывается через safeStorage.');

    console.log('STAGE_OK create');
  } else if (stageName === 'reopen') {
    await waitFor(async () => {
      const frame = settingsFrame();
      if (!frame) return false;
      const ready = await frame.executeJavaScript(
        'document.readyState === "complete" && document.querySelectorAll("tbody tr td").length === 6', true
      );
      return ready;
    }, 'После нового запуска список прокси не загрузился.');

    const cells = await pjs(
      'Array.from(document.querySelectorAll("tbody tr td")).slice(0,5).map(cell=>cell.textContent)'
    );
    check(JSON.stringify(cells) === JSON.stringify([
      'SOCKS4', 'example.test', '1080', 'restart-login', 'Сохранён'
    ]), 'Значения прокси после перезапуска не совпали.');

    const row = storedRecord();
    check(await revealPassword(row) === expectedPassword,
      'DPAPI не восстановил пароль из proxy.json после перезапуска процесса.');
    check(!fs.readFileSync(file, 'utf8').includes(expectedPassword),
      'Открытый пароль найден после повторного запуска.');
    console.log('STAGE_OK reopen');
  } else {
    throw new Error('Неизвестная стадия перезапуска: ' + stageName);
  }

  // This is an isolated test process. Exit abruptly so the next stage proves
  // persistence across a real process boundary rather than a window reload.
  app.exit(0);
}

app.whenReady().then(scenario).catch(error => {
  console.error('RESTART_STAGE_FAILED:', error.stack || error);
  app.exit(1);
});
