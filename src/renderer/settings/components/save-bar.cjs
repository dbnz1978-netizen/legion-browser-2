'use strict';

(() => {
  function create(options) {
    const button = options.button;
    const label = options.label;
    const indicator = options.indicator;
    return Object.freeze({
      setState(state, saving = false) {
        const dirty = Boolean(state.dirty);
        const error = Boolean(state.error);
        button.disabled = saving || !dirty;
        button.textContent = saving ? 'Сохранение…' : 'Сохранить';
        indicator.dataset.state = saving ? 'saving' : error ? 'error' : dirty ? 'dirty' : 'saved';
        label.textContent = saving ? 'Сохранение настроек…'
          : error ? 'Не удалось сохранить'
          : dirty ? 'Есть несохранённые изменения'
          : 'Все изменения сохранены';
      },
      setMessage(message, type = 'saved') {
        label.textContent = message;
        indicator.dataset.state = type;
      }
    });
  }
  window.LegionSettingsSaveBar = Object.freeze({ create });
})();
