'use strict';

(() => {
  function render(root, path, onNavigate) {
    root.replaceChildren();
    const settings = document.createElement('span');
    settings.className = 'settings-breadcrumbs__root';
    settings.textContent = 'Настройки';
    root.append(settings);

    if (path[0]?.group) {
      const separator = document.createElement('span');
      separator.className = 'settings-breadcrumbs__separator';
      separator.textContent = '›';
      root.append(separator);
      const group = document.createElement('span');
      group.className = 'settings-breadcrumbs__group';
      group.textContent = path[0].group;
      root.append(group);
    }

    path.forEach((route, index) => {
      const separator = document.createElement('span');
      separator.className = 'settings-breadcrumbs__separator';
      separator.setAttribute('aria-hidden', 'true');
      separator.textContent = '›';
      root.append(separator);
      const last = index === path.length - 1;
      if (last) {
        const current = document.createElement('span');
        current.className = 'settings-breadcrumbs__current';
        current.textContent = route.title;
        current.setAttribute('aria-current', 'page');
        root.append(current);
      } else {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'settings-breadcrumbs__link';
        button.textContent = route.title;
        button.addEventListener('click', () => onNavigate(route.id));
        root.append(button);
      }
    });
  }
  window.LegionSettingsBreadcrumbs = Object.freeze({ render });
})();
