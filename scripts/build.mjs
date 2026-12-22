import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

// Собирает оболочку браузера и общую страницу настроек из проверяемого списка исходников.
const source = resolve(fileURLToPath(new URL('..', import.meta.url)));
const rendererDirectory = join(source, 'dist', 'renderer');
const page = readFileSync(join(source, 'index.html'), 'utf8');
const scriptTag = '<script src="src/renderer/window.cjs"></script>';
if (page.split(scriptTag).length !== 2) throw new Error('Не найден исходный макет окна.');
rmSync(rendererDirectory, { recursive: true, force: true });
mkdirSync(rendererDirectory, { recursive: true });

const files = [
  ['styles.css', 'styles.css'],
  ['src/renderer/window.cjs', 'window.cjs'],
  ['src/renderer/settings/index.html', 'settings/index.html'],
  ['src/renderer/settings/app.cjs', 'settings/app.cjs'],
  ['src/renderer/settings/navigation/registry.cjs', 'settings/navigation/registry.cjs'],
  ['src/renderer/settings/navigation/router.cjs', 'settings/navigation/router.cjs'],
  ['src/renderer/settings/navigation/breadcrumbs.cjs', 'settings/navigation/breadcrumbs.cjs'],
  ['src/renderer/settings/components/save-bar.cjs', 'settings/components/save-bar.cjs'],
  ['src/renderer/settings/components/unsaved-changes.cjs', 'settings/components/unsaved-changes.cjs'],
  ['src/renderer/settings/components/notification.cjs', 'settings/components/notification.cjs'],
  ['src/renderer/settings/sections/proxy/page.cjs', 'settings/sections/proxy/page.cjs'],
  ['src/renderer/settings/styles/tokens.css', 'settings/styles/tokens.css'],
  ['src/renderer/settings/styles/base.css', 'settings/styles/base.css'],
  ['src/renderer/settings/styles/layout.css', 'settings/styles/layout.css'],
  ['src/renderer/settings/styles/components.css', 'settings/styles/components.css'],
  ['src/renderer/settings/styles/forms.css', 'settings/styles/forms.css'],
  ['src/renderer/settings/styles/tables.css', 'settings/styles/tables.css']
];

for (const [from, to] of files) {
  const destination = join(rendererDirectory, to), origin = join(source, from);
  if (!existsSync(origin)) throw new Error('Не найден исходный файл сборки: ' + from);
  mkdirSync(join(destination, '..'), { recursive: true });
  cpSync(origin, destination);
  const report = path => {
    const bytes = readFileSync(path);
    return bytes.length + ':' + createHash('sha256').update(bytes).digest('hex');
  };
  if (!existsSync(destination) || report(destination) !== report(origin)) {
    throw new Error('Не удалось проверить копию ' + from);
  }
}

writeFileSync(join(rendererDirectory, 'index.html'), page.replace(scriptTag, '<script src="window.cjs"></script>'));
console.log('Оболочка браузера и общая страница настроек собраны в dist/renderer.');
