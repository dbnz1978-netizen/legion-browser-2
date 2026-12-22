'use strict';

(() => {
  const host = document.querySelector('.header'), controls = Array.from(document.querySelectorAll('.window-control[data-window-action]'));
  const settings = document.getElementById('settings-button'), panel = document.getElementById('settings-backdrop'), frame = document.getElementById('settings-page');
  const actions = globalThis.legionWindow;
  if (!actions || !settings || !panel || !frame || controls.length !== 3) throw Error('Недоступно управление окном или настройки.');

  const reportMaximized = maximized => {
    const button = controls.find(control => control.dataset.windowAction === 'toggle-maximize');
    button.classList.toggle('is-maximized', maximized);
    button.querySelector('.window-icon-maximize').style.display = maximized ? 'none' : 'block';
    button.querySelector('.window-icon-restore').style.display = maximized ? 'block' : 'none';
    const label = maximized ? 'Восстановить' : 'Развернуть';
    button.title = label; button.setAttribute('aria-label', label);
  };
  const command = name => {
    try { return actions[name](); }
    catch (error) { console.error('Ошибка моста окна', error); }
  };
  const open = () => {
    if (!panel.hidden) return;
    panel.hidden = false;
    settings.setAttribute('aria-pressed', 'true');
    // У выбранного элемента забрать фокус до изменения inert; он не возвращает рамку.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    host.querySelectorAll('.address,.tabbar,.nav,.window-controls').forEach(element => { element.inert = true; });
    for (const control of controls) { control.disabled = true; control.classList.add('is-disabled'); }
    host.classList.add('is-settings-open');
    if (!frame.src) frame.src = new URL('settings/index.html', location.href).href;
    // Фокус передаётся текущему документу iframe; ожидание load поздно для готового документа.
    const focus = () => frame.contentWindow?.focus();
    if (!frame.contentWindow?.location.href || frame.contentWindow.location.href === 'about:blank') frame.addEventListener('load', focus, { once:true });
    else focus();
  };
  const close = () => {
    if (panel.hidden) return;
    panel.hidden = true;
    settings.setAttribute('aria-pressed', 'false');
    host.querySelectorAll('.address,.tabbar,.nav,.window-controls').forEach(element => { element.inert = false; });
    for (const control of controls) { control.disabled = false; control.classList.remove('is-disabled'); }
    host.classList.remove('is-settings-open');
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  };

  settings.addEventListener('click', () => {
    if (panel.hidden) open();
    else command('closeSettings');
  });
  for (const control of controls) {
    control.addEventListener('click', () => {
      if (!panel.hidden) return;
      const kind = control.dataset.windowAction;
      if (kind === 'minimize') command('minimize');
      else if (kind === 'toggle-maximize') Promise.resolve(command('toggleMaximize')).then(result => reportMaximized(Boolean(result?.maximized)));
      else if (kind === 'close') command('close');
    });
  }
  actions.onMaximized(reportMaximized);
  actions.onCloseSettings(close);
  // Обработчик на дочерней кнопке срабатывает в том же документе, без зависимости от IPC.
  // Клавиатура при открытой внутренней странице обрабатывает сама вложенная страница.
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.hidden && !event.isComposing) {
      event.preventDefault();
      close();
    }
  }, true);
  frame.addEventListener('load', () => {
    const backButton = frame.contentDocument?.getElementById('settings-back');
    backButton?.addEventListener('click', close);
  });
  if (frame.contentDocument?.readyState === 'complete') frame.contentDocument.getElementById('settings-back')?.addEventListener('click', close);
})();
