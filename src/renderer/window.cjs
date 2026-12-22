'use strict';

(() => {
  const controls = Array.from(document.querySelectorAll('.window-control[data-window-action]'));
  const settingsButton = document.getElementById('settings-button');
  const tabList = document.getElementById('tab-list');
  const viewport = document.getElementById('tab-viewport');
  const newTabButton = document.getElementById('new-tab');
  const actions = globalThis.legionWindow;

  if (!actions || !settingsButton || !tabList || !viewport || !newTabButton ||
      controls.length !== 3 || !document.getElementById('tab-home') ||
      !document.getElementById('page-home')) {
    throw Error('Недоступно управление окном или вкладками.');
  }

  const tabs = new Map();
  let activeTabId = 'home';
  let previousTabId = null;
  let tabSequence = 0;

  tabs.set('home', {
    id: 'home',
    type: 'newtab',
    tab: document.getElementById('tab-home'),
    page: document.getElementById('page-home')
  });

  const reportMaximized = maximized => {
    const button = controls.find(control => control.dataset.windowAction === 'toggle-maximize');
    button.classList.toggle('is-maximized', maximized);
    button.querySelector('.window-icon-maximize').style.display = maximized ? 'none' : 'block';
    button.querySelector('.window-icon-restore').style.display = maximized ? 'block' : 'none';
    const label = maximized ? 'Восстановить' : 'Развернуть';
    button.title = label;
    button.setAttribute('aria-label', label);
  };

  const command = name => {
    try {
      return actions[name]();
    } catch (error) {
      console.error('Ошибка управления окном', error);
      return undefined;
    }
  };

  const activateTab = id => {
    if (!tabs.has(id)) return;
    if (activeTabId !== id) previousTabId = activeTabId;
    activeTabId = id;
    for (const [tabId, item] of tabs) {
      const active = tabId === id;
      item.tab.classList.toggle('active', active);
      item.tab.setAttribute('aria-selected', String(active));
      item.tab.tabIndex = active ? 0 : -1;
      item.page.classList.toggle('active', active);
      item.page.setAttribute('aria-hidden', String(!active));
    }
  };

  const createTab = type => {
    const id = 'tab-' + (++tabSequence);
    const isSettings = type === 'settings';
    const title = isSettings ? 'Настройки' : 'Новая вкладка';

    const tab = document.createElement('div');
    tab.className = 'tab';
    tab.id = id;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', 'false');
    tab.setAttribute('aria-controls', 'page-' + id);
    tab.tabIndex = -1;
    tab.dataset.tabId = id;
    tab.dataset.tabType = type;

    const favicon = document.createElement('span');
    favicon.className = 'tab-favicon';
    favicon.setAttribute('aria-hidden', 'true');
    favicon.textContent = isSettings ? '⚙' : 'Л';

    const label = document.createElement('span');
    label.className = 'tab-title';
    label.textContent = title;

    const close = document.createElement('button');
    close.className = 'tab-close';
    close.type = 'button';
    close.dataset.tabClose = '';
    close.title = 'Закрыть вкладку';
    close.setAttribute('aria-label', 'Закрыть вкладку ' + title);
    close.textContent = '×';

    tab.append(favicon, label, close);

    const page = document.createElement('section');
    page.className = 'tab-page';
    page.id = 'page-' + id;
    page.setAttribute('role', 'tabpanel');
    page.setAttribute('aria-labelledby', id);
    page.dataset.tabPage = id;
    page.dataset.tabType = type;
    page.setAttribute('aria-label', title);
    page.setAttribute('aria-hidden', 'true');

    if (isSettings) {
      const frame = document.createElement('iframe');
      frame.className = 'tab-frame';
      frame.title = 'Настройки ЛЕГИОН-2';
      frame.setAttribute('aria-label', 'Страница настроек ЛЕГИОН-2');
      frame.src = new URL('settings/index.html', location.href).href;
      page.append(frame);
    }

    tabs.set(id, { id, type, tab, page });
    tabList.append(tab);
    viewport.append(page);
    activateTab(id);
    tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    return id;
  };

  let closeRequestSequence = 0;
  const askSettingsFrameToClose = frame => new Promise(resolve => {
    if (!frame?.contentWindow) { resolve(false); return; }
    const requestId = 'settings-close-' + (++closeRequestSequence);
    let settled = false;
    const finish = allowed => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      window.removeEventListener('message', onResult);
      resolve(Boolean(allowed));
    };
    const onResult = event => {
      if (event.source !== frame.contentWindow ||
          event.data?.type !== 'legion-settings-close-result' ||
          event.data?.requestId !== requestId) return;
      finish(event.data.allowed === true);
    };
    const timer = setTimeout(() => finish(false), 12000);
    window.addEventListener('message', onResult);
    frame.contentWindow.postMessage({ type: 'legion-settings-close-check', requestId }, '*');
  });

  const closeTab = async id => {
    const item = tabs.get(id);
    if (!item) return;

    if (item.type === 'settings') {
      if (activeTabId !== id) activateTab(id);
      const frame = item.page.querySelector('iframe');
      if (!await askSettingsFrameToClose(frame)) return;
    }

    const wasActive = activeTabId === id;
    const oldIndex = Array.from(tabList.children).indexOf(item.tab);
    item.tab.remove();
    item.page.remove();
    tabs.delete(id);

    if (wasActive) {
      const restore = previousTabId && tabs.has(previousTabId) ? previousTabId : null;
      activeTabId = null;
      previousTabId = null;
      if (restore) {
        activateTab(restore);
      } else {
        const remaining = Array.from(tabs.values());
        if (remaining.length === 0) {
          createTab('newtab');
        } else {
          const next = remaining[Math.min(Math.max(oldIndex, 0), remaining.length - 1)];
          activateTab(next.id);
        }
      }
    } else if (previousTabId === id) {
      previousTabId = activeTabId;
    }
  };

  const openSettingsTab = () => {
    // Настройки — одна служебная вкладка: повторное нажатие шестерёнки
    // возвращает к ней, а не создаёт дубликаты с одинаковым содержимым.
    const existing = Array.from(tabs.values()).find(item => item.type === 'settings');
    if (existing) activateTab(existing.id);
    else createTab('settings');
  };

  tabList.addEventListener('click', event => {
    if (!(event.target instanceof Element)) return;
    const closeButton = event.target.closest('[data-tab-close]');
    if (closeButton) {
      const tab = closeButton.closest('.tab[data-tab-id]');
      if (tab) void closeTab(tab.dataset.tabId);
      return;
    }
    const tab = event.target.closest('.tab[data-tab-id]');
    if (tab) activateTab(tab.dataset.tabId);
  });

  tabList.addEventListener('keydown', event => {
    if (!(event.target instanceof Element)) return;
    const tab = event.target.closest('.tab[data-tab-id]');
    if (!tab || event.target.closest('[data-tab-close]')) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      activateTab(tab.dataset.tabId);
    } else if (event.key === 'Delete') {
      event.preventDefault();
      void closeTab(tab.dataset.tabId);
    }
  });

  window.addEventListener('message', event => {
    if (event.data?.type !== 'legion-settings-close-request') return;
    const item = Array.from(tabs.values()).find(candidate => {
      if (candidate.type !== 'settings') return false;
      const frame = candidate.page.querySelector('iframe');
      return Boolean(frame && frame.contentWindow === event.source);
    });
    if (item) void closeTab(item.id);
  });

  const handleApplicationClose = async () => {
    const settingsItem = Array.from(tabs.values()).find(item => item.type === 'settings');
    if (settingsItem) {
      activateTab(settingsItem.id);
      const frame = settingsItem.page.querySelector('iframe');
      const allowed = await askSettingsFrameToClose(frame);
      if (!allowed) {
        try { await actions.cancelClose(); }
        catch (error) { console.error('Не удалось отменить закрытие окна', error); }
        return;
      }
    }
    try { await actions.confirmClose(); }
    catch (error) {
      console.error('Не удалось подтвердить закрытие окна', error);
      try { await actions.cancelClose(); } catch {}
    }
  };

  actions.onRequestClose(() => { void handleApplicationClose(); });

  settingsButton.addEventListener('click', openSettingsTab);
  newTabButton.addEventListener('click', () => createTab('newtab'));

  for (const control of controls) {
    control.addEventListener('click', () => {
      const kind = control.dataset.windowAction;
      if (kind === 'minimize') command('minimize');
      else if (kind === 'toggle-maximize') {
        Promise.resolve(command('toggleMaximize')).then(result => {
          reportMaximized(Boolean(result?.maximized));
        });
      } else if (kind === 'close') {
        command('close');
      }
    });
  }

  actions.onMaximized(reportMaximized);
})();
