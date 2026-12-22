'use strict';

(() => {
  function createRouter(routes, onNavigate) {
    if (!Array.isArray(routes) || typeof onNavigate !== 'function') {
      throw new TypeError('Для маршрутизатора нужен список маршрутов и обработчик перехода.');
    }
    const byId = new Map();
    for (const route of routes) {
      if (!route || typeof route.id !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(route.id)) {
        throw new Error('Маршрут настроек имеет некорректный ID.');
      }
      if (byId.has(route.id)) throw new Error('Повторяющийся ID маршрута: ' + route.id);
      if (typeof route.title !== 'string' || !route.title.trim()) {
        throw new Error('У маршрута ' + route.id + ' не задан заголовок.');
      }
      byId.set(route.id, route);
    }

    for (const route of routes) {
      if (route.parentId !== null && route.parentId !== undefined && !byId.has(route.parentId)) {
        throw new Error('У маршрута ' + route.id + ' указан неизвестный родитель.');
      }
    }

    function path(id) {
      const result = [];
      let current = byId.get(id);
      if (!current) throw new Error('Маршрут настроек не найден: ' + id);
      const visited = new Set();
      while (current) {
        if (visited.has(current.id)) throw new Error('В дереве настроек обнаружен цикл маршрутов.');
        visited.add(current.id);
        result.unshift(current);
        current = current.parentId ? byId.get(current.parentId) : null;
      }
      return result;
    }

    for (const route of routes) path(route.id);

    return Object.freeze({
      get(id) { return byId.get(id) || null; },
      all() { return routes.slice(); },
      path,
      requiresSectionExitConfirmation(fromRoute, toRoute) {
        if (!fromRoute || !toRoute) return false;
        const fromSection = fromRoute.sectionId ?? fromRoute.id;
        const toSection = toRoute.sectionId ?? toRoute.id;
        return fromSection !== toSection;
      },
      navigate(id) {
        const route = byId.get(id);
        if (!route || path(id).some(item => item.enabled === false)) return false;
        onNavigate(id);
        return true;
      }
    });
  }
  window.LegionSettingsRouter = Object.freeze({ createRouter });
})();
