'use strict';

(() => {
  function create({ root, saveButton, discardButton, stayButton }) {
    let resolver = null;
    const finish = value => {
      root.hidden = true;
      const resolve = resolver;
      resolver = null;
      if (resolve) resolve(value);
    };
    saveButton.addEventListener('click', () => finish('save'));
    discardButton.addEventListener('click', () => finish('discard'));
    stayButton.addEventListener('click', () => finish('stay'));
    root.addEventListener('click', event => { if (event.target === root) finish('stay'); });
    return Object.freeze({
      ask() {
        if (resolver) return Promise.resolve('stay');
        root.hidden = false;
        saveButton.focus();
        return new Promise(resolve => { resolver = resolve; });
      }
    });
  }
  window.LegionSettingsUnsavedChanges = Object.freeze({ create });
})();
