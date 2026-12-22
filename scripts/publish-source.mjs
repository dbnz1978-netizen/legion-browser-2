// Публикация текущих исходников в main без выпуска установщика.
// Для нового релиза используйте npm run release -- patch.
import { readToken, repository } from './github.mjs';
import { commitSource, pushMain } from './git-publish.mjs';

try {
  const token = readToken();
  const message = process.argv.slice(2).join(' ').trim() || 'Обновление исходников ЛЕГИОН-2';
  await commitSource(message, token);
  await pushMain(token);
  console.log('Готово: ' + repository().url);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
