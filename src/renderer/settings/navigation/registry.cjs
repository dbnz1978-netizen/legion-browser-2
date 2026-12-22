'use strict';

(() => {
  const routes = [
    {
      id: 'proxy',
      sectionId: 'proxy',
      parentId: null,
      group: 'Сеть',
      title: 'Прокси',
      eyebrow: 'СЕТЬ',
      description: 'Список прокси-серверов и их учётные данные.',
      moduleId: 'proxy',
      enabled: true
    }
  ];
  window.LegionSettingsRegistry = Object.freeze({
    routes: Object.freeze(routes.map(route => Object.freeze(route)))
  });
})();
