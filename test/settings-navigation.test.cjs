'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const source = readFileSync(join(__dirname, '../src/renderer/settings/navigation/router.cjs'), 'utf8');
const sandbox = { window: {} };
vm.runInNewContext(source, sandbox, { filename: 'settings-router.cjs' });
const createRouter = sandbox.window.LegionSettingsRouter.createRouter;

test('строит и возвращает цепочку вложенных маршрутов', () => {
  const routes = [
    { id: 'network', parentId: null, title: 'Сеть' },
    { id: 'proxy', parentId: 'network', title: 'Прокси' },
    { id: 'proxy-exceptions', parentId: 'proxy', title: 'Исключения' }
  ];
  const router = createRouter(routes, () => {});
  assert.deepEqual(Array.from(router.path('proxy-exceptions'), route => route.id),
    ['network', 'proxy', 'proxy-exceptions']);
  assert.equal(router.get('missing'), null);
});

test('отклоняет дублирующиеся идентификаторы, отсутствующего родителя и циклы', () => {
  assert.throws(() => createRouter([
    { id: 'proxy', parentId: null, title: 'Прокси' },
    { id: 'proxy', parentId: null, title: 'Дубликат' }
  ], () => {}), /Повторяющийся ID/);

  assert.throws(() => createRouter([
    { id: 'proxy', parentId: 'missing', title: 'Прокси' }
  ], () => {}), /неизвестный родитель/);

  assert.throws(() => createRouter([
    { id: 'network', parentId: 'proxy', title: 'Сеть' },
    { id: 'proxy', parentId: 'network', title: 'Прокси' }
  ], () => {}), /цикл маршрутов/);
});

test('недоступные маршруты не принимают переход', () => {
  const calls = [];
  const router = createRouter([
    { id: 'proxy', parentId: null, title: 'Прокси', enabled: true },
    { id: 'appearance', parentId: null, title: 'Внешний вид', enabled: false },
    { id: 'appearance-theme', parentId: 'appearance', title: 'Темы', enabled: true }
  ], id => calls.push(id));
  assert.equal(router.navigate('proxy'), true);
  assert.equal(router.navigate('appearance'), false);
  assert.equal(router.navigate('appearance-theme'), false, 'вложенный маршрут недоступен, если родитель отключён');
  assert.equal(router.navigate('unknown'), false);
  assert.deepEqual(calls, ['proxy']);
});
