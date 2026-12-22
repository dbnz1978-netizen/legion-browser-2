'use strict';

(() => {
  const bridge = window.top?.legionSettings;
  const registry = window.LegionSettingsRegistry;
  if (!bridge || typeof bridge.loadSection !== 'function' || typeof bridge.saveSection !== 'function' ||
      !registry?.routes) {
    throw new Error('Безопасный API настроек недоступен.');
  }

  const $ = id => document.getElementById(id);
  const routes = registry.routes;
  const modules = { proxy: window.LegionSettingsProxy };
  const states = new Map();
  let activeRoute = null;
  let activeInstance = null;
  let saving = false;
  const notification = window.LegionSettingsNotification.create($('settings-notification'));

  const router = window.LegionSettingsRouter.createRouter(routes, id => { void navigate(id); });
  const isRouteAvailable = route => Boolean(route && router.path(route.id).every(item => item.enabled !== false));
  const saveBar = window.LegionSettingsSaveBar.create({
    button: $('save-settings'),
    label: $('save-status'),
    indicator: $('save-indicator')
  });
  const unsavedDialog = window.LegionSettingsUnsavedChanges.create({
    root: $('unsaved-dialog'),
    saveButton: $('unsaved-save'),
    discardButton: $('unsaved-discard'),
    stayButton: $('unsaved-stay')
  });

  function sectionState(sectionId) {
    return states.get(sectionId) || null;
  }

  function isDirty(state) {
    return Boolean(state && (
      state.formDirty ||
      JSON.stringify(state.draft) !== JSON.stringify(state.saved)
    ));
  }

  function renderSaveBar(error = false) {
    const state = activeRoute ? sectionState(activeRoute.sectionId) : null;
    saveBar.setState({ dirty: isDirty(state), error }, saving);
  }

  const notify = (message, error = false) => notification.show(message, error);

  function renderNavigation() {
    const nav = $('settings-nav');
    nav.replaceChildren();
    let lastGroup = null;
    for (const route of routes.filter(item => item.moduleId && isRouteAvailable(item))) {
      if (route.group && route.group !== lastGroup) {
        const heading = document.createElement('div');
        heading.className = 'settings-nav__group';
        heading.textContent = route.group;
        nav.append(heading);
        lastGroup = route.group;
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.className = route.parentId ? 'settings-nav__item settings-nav__item--nested' : 'settings-nav__item';
      button.textContent = route.title;
      button.dataset.routeId = route.id;
      button.addEventListener('click', () => { void router.navigate(route.id); });
      nav.append(button);
    }
    updateActiveNavigation();
  }

  function updateActiveNavigation() {
    for (const button of $('settings-nav').querySelectorAll('[data-route-id]')) {
      const current = button.dataset.routeId === activeRoute?.id;
      if (current) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
  }

  function renderRouteHeader(route) {
    $('page-eyebrow').textContent = route.eyebrow || route.group || 'НАСТРОЙКИ';
    $('page-title').textContent = route.title;
    $('page-description').textContent = route.description || '';
    window.LegionSettingsBreadcrumbs.render(
      $('settings-breadcrumbs'),
      router.path(route.id),
      id => { void router.navigate(id); }
    );
  }

  async function loadState(sectionId) {
    if (states.has(sectionId)) return states.get(sectionId);
    const result = await bridge.loadSection(sectionId);
    if (result?.id !== sectionId || !result.data || typeof result.data !== 'object' || Array.isArray(result.data)) {
      throw new Error('Сервер настроек вернул некорректные данные раздела.');
    }
    const saved = structuredClone(result.data);
    const state = { saved, draft: structuredClone(saved), formDirty: false, error: false };
    states.set(sectionId, state);
    return state;
  }

  async function navigate(routeId) {
    if (saving) return false;
    const route = router.get(routeId);
    if (!route || !route.moduleId || !isRouteAvailable(route)) return false;
    if (activeRoute?.id === route.id) return true;
    if (router.requiresSectionExitConfirmation(activeRoute, route) &&
        isDirty(sectionState(activeRoute.sectionId))) {
      const choice = await unsavedDialog.ask();
      if (choice === 'stay') return false;
      if (choice === 'save' && !await saveCurrent()) return false;
      if (choice === 'discard') {
        const current = sectionState(activeRoute.sectionId);
        current.draft = structuredClone(current.saved);
        current.formDirty = false;
        current.error = false;
      }
    }

    const module = modules[route.moduleId];
    if (!module || typeof module.mount !== 'function') {
      notify('Модуль раздела не подключён.', true);
      return false;
    }

    try {
      const state = await loadState(route.sectionId);
      if (activeInstance?.destroy) activeInstance.destroy();
      activeRoute = route;
      renderRouteHeader(route);
      activeInstance = module.mount($('page-content'), state.draft, {
        onChange: (draft, meta = {}) => {
          state.draft = draft;
          state.formDirty = Boolean(meta.formDirty);
          state.error = false;
          renderSaveBar();
        },
        notify
      });
      updateActiveNavigation();
      renderSaveBar();
      $('page-title').focus();
      return true;
    } catch (error) {
      notify(error.message || 'Не удалось открыть настройки.', true);
      saveBar.setMessage('Ошибка загрузки настроек', 'error');
      return false;
    }
  }

  async function saveCurrent() {
    if (!activeRoute || saving) return false;
    const state = sectionState(activeRoute.sectionId);
    if (!state || !isDirty(state)) return true;
    if (activeInstance?.prepareSave && !activeInstance.prepareSave()) {
      notify('Проверьте незавершённую форму перед сохранением.', true);
      return false;
    }

    const payload = activeInstance?.getData ? activeInstance.getData() : state.draft;
    state.draft = payload;
    saving = true;
    activeInstance?.setBusy?.(true);
    renderSaveBar();
    try {
      const result = await bridge.saveSection(activeRoute.sectionId, payload);
      if (result?.id !== activeRoute.sectionId || !result.data) {
        throw new Error('Сервер не подтвердил сохранение настроек.');
      }
      state.saved = structuredClone(result.data);
      state.draft = structuredClone(result.data);
      state.formDirty = false;
      state.error = false;
      if (activeInstance?.setSavedData) activeInstance.setSavedData(state.saved);
      notify('Настройки раздела «' + activeRoute.title + '» сохранены.');
      return true;
    } catch (error) {
      state.error = true;
      notify(error.message || 'Не удалось сохранить настройки.', true);
      return false;
    } finally {
      activeInstance?.setBusy?.(false);
      saving = false;
      renderSaveBar(Boolean(state.error));
    }
  }

  async function beforeClose() {
    if (saving) return false;
    if (!activeRoute || !isDirty(sectionState(activeRoute.sectionId))) return true;
    const choice = await unsavedDialog.ask();
    if (choice === 'stay') return false;
    if (choice === 'discard') return true;
    return saveCurrent();
  }

  $('save-settings').addEventListener('click', () => { void saveCurrent(); });
  const requestClose = () => window.parent.postMessage({ type: 'legion-settings-close-request' }, '*');

  window.addEventListener('message', event => {
    if (event.source !== window.parent || event.data?.type !== 'legion-settings-close-check') return;
    const requestId = event.data.requestId;
    if (typeof requestId !== 'string' || requestId.length > 128) return;
    void beforeClose().then(allowed => {
      window.parent.postMessage({
        type: 'legion-settings-close-result',
        requestId,
        allowed: allowed === true
      }, '*');
    }).catch(() => {
      window.parent.postMessage({
        type: 'legion-settings-close-result',
        requestId,
        allowed: false
      }, '*');
    });
  });
  $('settings-back').addEventListener('click', requestClose);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.isComposing && !$('unsaved-dialog').hidden) return;
    if (event.key === 'Escape' && !event.isComposing) {
      event.preventDefault();
      requestClose();
    }
  });

  renderNavigation();
  void navigate(routes.find(route => route.moduleId && isRouteAvailable(route))?.id);
})();
