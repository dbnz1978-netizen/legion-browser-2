'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, existsSync } = require('node:fs');
const { join } = require('node:path');
const root = join(__dirname, '..');

test('исходники демо и локальный бандл', async () => {
  const html = readFileSync(join(root, 'dist/renderer/index.html'), 'utf8');
  const css = readFileSync(join(root, 'dist/renderer/styles.css'), 'utf8');
  const preload = readFileSync(join(root, 'src/preload.cjs'), 'utf8');
  const main = readFileSync(join(root, 'src/main.cjs'), 'utf8');
  assert.match(html, /<script src="window\.cjs"><\/script>/);
  assert.ok(!html.includes('https://') && !html.includes('http://'));
  assert.equal((html.match(/<rect /g) || []).length, 11, '9 квадратов и две оставшиеся оконные кнопки');
  assert.ok(html.indexOf('class="icon-button settings-button"') < html.indexOf('title="Назад"'));
  assert.ok(!html.slice(html.indexOf('class="header-right"'), html.indexOf('</header>')).includes('settings-button'));
  assert.match(html, /<span class="window-drag-grip" title="Перетащить" role="img" aria-label="Перетащить">/);
  assert.match(html, /<button class="search-button" type="button" title="[^"]+">Поиск<\/button>/);
  assert.ok(html.indexOf('class="address-placeholder"') < html.indexOf('class="search-button"'));
  assert.ok(html.indexOf('class="search-button"') < html.indexOf('class="header-right"'));
  assert.ok(html.lastIndexOf('class="new-tab"')>html.indexOf('class="tab-list"'),'Плюс стоит после вкладки');
  assert.ok(html.lastIndexOf('class="new-tab"')<html.indexOf('class="viewport"'));
  const gripBlock = css.match(/\.window-drag-grip \{[\s\S]*?\}/)[0];
  assert.ok(!/border|background|box-shadow|border-radius/.test(gripBlock));
  assert.match(gripBlock, /width: 20px;\s*height: 20px;/);
  assert.match(gripBlock, /align-items: flex-start;/);
  assert.match(css, /\.window-drag-grip svg \{[\s\S]*?width: 18px;\s*height: 18px;/);
  assert.match(css, /\.search-button \{[\s\S]*?height: 34px;[\s\S]*?background: linear-gradient\(180deg, #333477 0%, #1f2757 100%\)/);
  assert.ok(!css.includes('#4a83ff') && !css.includes('#2b60ee') && !css.includes('#356af4'));
  assert.equal(preload.includes('<'), false);
  assert.match(main, /contextIsolation: true/);
  assert.match(main, /sandbox: true/);
  assert.match(main, /nodeIntegration: false/);
  assert.match(main, /setWindowOpenHandler\(\(\) => \(\{ action: 'deny' \}\)\)/);
  assert.match(preload, /loadSection: id/);
  assert.match(preload, /saveSection: \(id, payload\)/);
  assert.ok(!preload.includes('shell:close-settings'), 'Закрытие настроек должно идти через проверенное сообщение дочернего UI');
  assert.match(main, /proxy\.json/);
  assert.match(main, /safeStorage/);
  assert.match(main, /app\.requestSingleInstanceLock\(\)/);
  assert.match(main, /app\.on\('second-instance'/);
  assert.match(main, /focusMainWindow/);
  const exe = join(root, 'release/win-unpacked/ЛЕГИОН-2.exe');
  if (existsSync(exe)) {
    const bundled = join(root, 'release/win-unpacked/resources/app.asar.unpacked/dist/renderer');
    for(const file of ['index.html','styles.css','window.cjs']) {
      assert.equal(readFileSync(join(bundled,file),'utf8'), readFileSync(join(root,'dist/renderer',file),'utf8'), 'в упакованной сборке уже эта версия: '+file);
    }
  }

  const settingsHtml = readFileSync(join(root, 'dist/renderer/settings/index.html'), 'utf8');
  const settingsApp = readFileSync(join(root, 'dist/renderer/settings/app.cjs'), 'utf8');
  const settingsCss = readFileSync(join(root, 'dist/renderer/settings/styles/components.css'), 'utf8');
  assert.match(settingsHtml, /id="settings-breadcrumbs"/);
  assert.match(settingsHtml, /id="save-settings"/);
  assert.match(settingsHtml, /navigation\/registry\.cjs/);
  assert.ok(!settingsHtml.includes('proxy/index.html'), 'Страница прокси больше не загружается во вложенный iframe');
  assert.match(settingsApp, /loadSection/);
  assert.match(settingsApp, /saveSection/);
  assert.match(settingsApp, /beforeClose/);
  assert.match(settingsApp, /setBusy/);
  assert.match(settingsCss, /\.settings-button--primary/);
});
