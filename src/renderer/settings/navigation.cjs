'use strict';

(() => {
  const wire = () => {
    const frame = document.getElementById('settings-frame'), back = document.getElementById('settings-back');
    const toast = document.getElementById('settings-toast');
    if (!frame || !back) return;
    // Возврат доступен до загрузки прокси-страницы.
    back.addEventListener('click', () => { window.top.legionWindow.closeSettings(); });
    window.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !event.isComposing) { event.preventDefault(); window.top.legionWindow.closeSettings(); }
    });
    window.addEventListener('message', event => {
      if (event.source !== frame.contentWindow || event.data?.type !== 'legion-settings-notice') return;
      if (!event.data.text) { toast.hidden = true; return; }
      toast.textContent = String(event.data.text);
      toast.classList.toggle('toast-error', Boolean(event.data.error));
      toast.hidden = false;
    });
    frame.src = new URL('proxy/index.html', location.href).href;
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire, { once:true }); else wire();
})();
