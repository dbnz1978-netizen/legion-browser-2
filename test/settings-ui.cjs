'use strict';

// Electron UI integration. Uses an isolated temporary userData directory only.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { app, BrowserWindow } = require('electron');

const root = path.join(__dirname, '..');
const logFile = path.join(os.tmpdir(), 'legion2-integration-result.txt');
const profile = path.join(os.tmpdir(), 'legion2-integration-profile-' + process.pid);
const proxyFile = path.join(profile, 'settings', 'proxy.json');

fs.writeFileSync(path.join(os.tmpdir(), 'legion2-integration-latest.txt'), logFile);
fs.writeFileSync(logFile, 'START\n');
const finish = value => fs.appendFileSync(logFile, value + '\n');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
function check(value, message) { if (!value) throw new Error(message); }
function same(actual, expected, message) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(message + ' ожидалось ' + JSON.stringify(expected) + ' получено ' + JSON.stringify(actual));
  }
}
async function waitFor(fn, note, seconds = 10) {
  for (let n = 0; n < seconds * 10; n++) {
    const result = await fn();
    if (result) return result;
    await pause(100);
  }
  throw new Error(note);
}
process.on('uncaughtException', error => finish('UNCAUGHT ' + error.stack));
process.on('unhandledRejection', error => finish('REJECT ' + (error?.stack || error)));

fs.mkdirSync(profile, { recursive: true });
process.env.LEGION2_TEST_PROFILE = profile;
process.env.LEGION2_TEST_ROOT = root;
app.setPath('userData', profile);
let opened = 0;
app.on('browser-window-created', (_event, win) => {
  opened++;
  win.webContents.on('did-finish-load', () => finish('LOADED ' + win.webContents.getURL()));
  win.webContents.on('did-fail-load', (_event, code, description, url, mainFrame) => {
    if (!mainFrame) finish('FAIL_FRAME ' + code + ' ' + description + ' ' + url);
  });
  win.webContents.on('console-message', ({ level, message }) => finish('CONSOLE ' + level + ' ' + message));
});

// Main должен запросить single-instance lock до app.whenReady(), как в обычном запуске.
require(path.join(root, 'src/main.cjs'));
finish('MAIN_SCRIPT_LOADED ' + root + ' profile=' + profile);

async function scenario() {
  finish('SCENARIO_START');
  const getMain = () => BrowserWindow.getAllWindows().find(win =>
    !win.isDestroyed() && win.webContents.getURL().startsWith('file:'));
  const win = await waitFor(() => {
    const candidate = getMain();
    return candidate && !candidate.webContents.isLoading() ? candidate : null;
  }, 'главное окно не готово');
  win.on('closed', () => finish('WINDOW_CLOSED'));

  // Запуск второй копии с тем же профилем должен завершиться без второго окна,
  // а уже открытое окно должно вернуться на передний план.
  win.hide();
  const secondExit = await new Promise((resolve, reject) => {
    const childEnv = {
      ...process.env,
      LEGION2_TEST_PROFILE: profile,
      LEGION2_TEST_ROOT: root
    };
    delete childEnv.ELECTRON_RUN_AS_NODE;
    const child = spawn(process.execPath, [root], {
      cwd: root,
      env: childEnv,
      stdio: ['ignore', 'ignore', 'pipe']
    });
    let stderr = '';
    let finished = false;
    const timer = setTimeout(() => {
      if (finished) return;
      finished = true;
      child.kill();
      reject(new Error('Вторая копия приложения не завершилась после передачи фокуса первому экземпляру. ' + stderr));
    }, 10000);
    child.stderr.on('data', chunk => { stderr += chunk.toString(); });
    child.once('error', error => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      reject(error);
    });
    child.once('exit', (code, signal) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve({ code, signal, stderr });
    });
  });
  check(secondExit.code === 0, 'Вторая копия должна завершиться штатно: ' + JSON.stringify(secondExit));
  await waitFor(() => win.isVisible(), 'Первый экземпляр не вернул окно на передний план');
  check(BrowserWindow.getAllWindows().length === 1,
    'Для одного профиля должно существовать только одно окно приложения');
  finish('SINGLE_INSTANCE_GUARD_OK');

  const mainFrame = () => win.webContents.mainFrame;
  const js = code => mainFrame().executeJavaScript(code, true);
  const settingsFrame = () => mainFrame().framesInSubtree.find(frame =>
    decodeURIComponent(frame.url).endsWith('/settings/index.html'));
  const pjs = code => settingsFrame().executeJavaScript(code, true);

  const ready = async label => {
    await waitFor(() => js('Boolean(document.querySelector(".tab[data-tab-type=settings].active"))'),
      'вкладка настроек не активна: ' + label);
    await waitFor(async () => {
      const frame = settingsFrame();
      return frame && await frame.executeJavaScript(
        'document.readyState === "complete" && Boolean(document.getElementById("proxy-add"))', true
      );
    }, 'единая страница настроек не готова: ' + label);
  };
  const openSettings = async () => {
    await js('document.getElementById("settings-button").click(); true');
    await ready('open');
  };
  const readStored = () => JSON.parse(fs.readFileSync(proxyFile, 'utf8')).settings.proxies;
  const setField = async (id, value) => pjs(
    '(()=>{const input=document.getElementById(' + JSON.stringify(id) + ');' +
    'input.value=' + JSON.stringify(value) + ';' +
    'input.dispatchEvent(new Event("input",{bubbles:true}));' +
    'input.dispatchEvent(new Event("change",{bubbles:true}));return input.value;})()'
  );
  const applyForm = async () => pjs('document.getElementById("proxy-form").requestSubmit(); true');
  const save = async () => pjs('document.getElementById("save-settings").click(); true');
  const addProxy = async (host, port, password) => {
    await pjs('document.getElementById("proxy-add").click(); true');
    await setField('proxy-type', 'socks5');
    await setField('proxy-host', host);
    await setField('proxy-port', String(port));
    await setField('proxy-username', 'demo-login');
    await setField('proxy-password', password);
    await applyForm();
    await waitFor(() => pjs('!document.getElementById("proxy-editor").hidden'), 'форма прокси должна оставаться открытой пока не применена');
  };

  let returnTabId = null;
  finish('READY_WINDOW ' + opened);
  await js('document.getElementById("new-tab").click(); true');
  returnTabId = await js('document.querySelector(".tab.active").dataset.tabId');
  await openSettings();
  check(await js('document.querySelectorAll(".tab[data-tab-type=settings]").length') === 1,
    'повторное открытие создало дублирующую вкладку');
  check(await pjs('document.querySelectorAll(".settings-nav__item").length') === 1,
    'ожидался один зарегистрированный раздел');
  check(await pjs('document.querySelector("#settings-breadcrumbs").textContent').then(text => text.includes('Настройки') && text.includes('Сеть') && text.includes('Прокси')),
    'не отображаются общие хлебные крошки');
  check(await pjs('document.getElementById("save-settings").disabled'),
    'кнопка сохранения должна быть неактивна без изменений');
  check(!fs.existsSync(proxyFile), 'пустой раздел не должен создавать пользовательский файл до сохранения');

  await pjs('document.getElementById("proxy-add").click(); true');
  for (const [id, value] of [
    ['proxy-type', 'socks5'], ['proxy-host', 'preview.proxy.test'], ['proxy-port', '1080'],
    ['proxy-username', 'demo-login'], ['proxy-password', 'demo:pass @ # 一']
  ]) await setField(id, value);
  await applyForm();
  check(await pjs('!document.getElementById("save-settings").disabled'),
    'общая кнопка сохранения должна включиться после изменения черновика');
  check(!fs.existsSync(proxyFile), 'нажатие «Добавить в список» не должно сохранять файл сразу');

  // Проверяем общий диалог при закрытии с несохранёнными изменениями.
  await settingsFrame().executeJavaScript('document.getElementById("settings-back").click(); true', true);
  await waitFor(() => pjs('!document.getElementById("unsaved-dialog").hidden'),
    'при закрытии с черновиком должен появиться единый диалог');
  await pjs('document.getElementById("unsaved-save").click(); true');
  await waitFor(() => fs.existsSync(proxyFile) && readStored().length === 1,
    'сохранение из диалога не завершилось');
  await waitFor(() => js('!document.querySelector(".tab[data-tab-type=settings]")'),
    'после подтверждённого сохранения вкладка настроек должна закрыться');

  const first = readStored()[0];
  check(first.id && first.createdAt && first.updatedAt, 'не созданы ID и даты');
  check(first.passwordEncrypted && !Object.hasOwn(first, 'password'), 'пароль должен храниться только в зашифрованном поле');
  check(!fs.readFileSync(proxyFile, 'utf8').includes('demo:pass @ # 一'), 'открытый пароль найден в proxy.json');
  finish('CREATED_AND_ENCRYPTED');

  const restored = await js('document.querySelector(".tab.active")?.dataset.tabId');
  check(restored === returnTabId, 'после закрытия не восстановилась предыдущая вкладка');

  await openSettings();
  same(await pjs('Array.from(document.querySelectorAll("tbody tr td")).slice(0,5).map(cell=>cell.textContent)'),
    ['SOCKS5', 'preview.proxy.test', '1080', 'demo-login', 'Сохранён'],
    'значения должны восстановиться без раскрытия пароля');
  check(await pjs('document.querySelector("tbody tr td:nth-child(5)").textContent') === 'Сохранён',
    'UI не должен раскрывать сохранённый пароль');

  // Изменение без нового пароля обязано сохранить прежнее зашифрованное значение.
  await pjs('document.querySelector(".settings-table__actions button").click(); true');
  await setField('proxy-host', 'edited.proxy.test');
  await setField('proxy-port', '2222');
  await applyForm();
  await save();
  await waitFor(() => readStored()[0].host === 'edited.proxy.test', 'изменение прокси не сохранилось');
  check(readStored()[0].passwordEncrypted === first.passwordEncrypted,
    'пустое поле пароля не должно стирать сохранённый пароль');

  // Явная замена пароля меняет ciphertext, но не показывает его в UI.
  await pjs('document.querySelector(".settings-table__actions button").click(); true');
  await setField('proxy-password', 'changed-secret');
  await applyForm();
  await save();
  await waitFor(() => readStored()[0].passwordEncrypted !== first.passwordEncrypted,
    'новый пароль не был сохранён');
  check(!fs.readFileSync(proxyFile, 'utf8').includes('changed-secret'),
    'новый пароль оказался открытым текстом');
  check(await pjs('document.querySelector("tbody tr td:nth-child(5)").textContent') === 'Сохранён',
    'UI раскрыл обновлённый пароль');

  // Удаление также остаётся в черновике до общей кнопки сохранения.
  await pjs('document.querySelectorAll(".settings-table__actions button")[1].click(); true');
  check(await pjs('document.querySelector("#save-settings").disabled') === false,
    'удаление должно пометить раздел как изменённый');
  check(readStored().length === 1, 'удаление не должно записывать данные немедленно');
  await save();
  await waitFor(() => readStored().length === 0, 'удаление не сохранилось');
  finish('CRUD_DRAFT_SAVE_OK');

  // Закрытие всего приложения также должно защищать черновик настроек.
  await pjs('document.getElementById("proxy-add").click(); true');
  await setField('proxy-type', 'http');
  await setField('proxy-host', 'unsaved.proxy.test');
  await setField('proxy-port', '8080');
  await applyForm();
  check(await pjs('!document.getElementById("save-settings").disabled'),
    'черновик перед закрытием приложения не был отмечен как изменённый');

  const closeWindow = () => js('document.querySelector(".window-control[data-window-action=" + JSON.stringify("close") + "]").click(); true');
  await closeWindow();
  await waitFor(() => pjs('!document.getElementById("unsaved-dialog").hidden'),
    'при закрытии приложения должен появиться диалог несохранённых настроек');
  await pjs('document.getElementById("unsaved-stay").click(); true');
  await pause(250);
  check(!win.isDestroyed(), 'кнопка «Остаться» не должна закрывать приложение');

  await closeWindow();
  await waitFor(() => pjs('!document.getElementById("unsaved-dialog").hidden'),
    'повторная попытка закрытия должна снова показать диалог');
  finish('APP_CLOSE_GUARD_OK');
  finish('OK');
  await pjs('document.getElementById("unsaved-discard").click(); true');
  await waitFor(() => win.isDestroyed(), 'после отказа от черновика приложение должно закрыться');
}

app.whenReady().then(scenario).catch(error => {
  finish('FAIL ' + error.stack);
  app.exit(1);
});
