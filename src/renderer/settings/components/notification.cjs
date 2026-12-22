'use strict';

(() => {
  function create(root, duration = 4200) {
    let timer = null;
    return Object.freeze({
      show(message, error = false) {
        root.textContent = String(message || '');
        root.classList.toggle('settings-notification--error', Boolean(error));
        root.hidden = !message;
        if (timer) clearTimeout(timer);
        if (message) timer = setTimeout(() => { root.hidden = true; }, duration);
      },
      destroy() {
        if (timer) clearTimeout(timer);
        timer = null;
        root.hidden = true;
        root.textContent = '';
      }
    });
  }
  window.LegionSettingsNotification = Object.freeze({ create });
})();
