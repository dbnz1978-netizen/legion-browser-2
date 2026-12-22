import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

// Собирает локальное окно и внутренние страницы. Источник — по расположению файла сборки.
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
  ['src/renderer/settings/navigation.cjs', 'settings/navigation.cjs'],
  ['src/renderer/settings/settings.css', 'settings/settings.css'],
  ['src/renderer/settings/proxy/index.html', 'settings/proxy/index.html'],
  ['src/renderer/settings/proxy/proxy.cjs', 'settings/proxy/proxy.cjs'],
  ['src/renderer/settings/proxy/proxy.css', 'settings/proxy/proxy.css']
];
for (const [from, to] of files) {
  const destination = join(rendererDirectory, to), origin = join(source, from);
  mkdirSync(join(destination, '..'), { recursive: true });
  cpSync(origin, destination);
  const report = path => { const bytes = readFileSync(path); return bytes.length + ':' + createHash('sha256').update(bytes).digest('hex'); };
  if (!existsSync(destination) || report(destination) !== report(origin)) throw new Error('Не удалось скопировать ' + from + ' ' + report(origin) + ' dist=' + report(destination));
}
writeFileSync(join(rendererDirectory, 'index.html'), page.replace(scriptTag, '<script src="window.cjs"></script>'));
if (!readFileSync(join(rendererDirectory, 'settings/navigation.cjs')).equals(readFileSync(join(source, 'src/renderer/settings/navigation.cjs')))) throw new Error('Файл settings/navigation.cjs не синхронизирован');
console.log('Окно и внутренние страницы собраны в dist/renderer.');
