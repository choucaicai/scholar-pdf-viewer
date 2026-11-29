(() => {
  const paper = crypto.randomUUID();
  const send = type => chrome.runtime.sendMessage({type: `ai:${type}`, paper});
  function pageText(page) {
    const frame = document.querySelector('.gsr-loader-iframe');
    if (!frame?.contentWindow) return Promise.resolve('');
    return new Promise(resolve => {
      const channel = new MessageChannel();
      const finish = text => {clearTimeout(timer); channel.port1.close(); resolve(text);};
      const timer = setTimeout(() => finish(''), 7000);
      channel.port1.onmessage = event => finish(typeof event.data === 'string' ? event.data : '');
      frame.contentWindow.postMessage({type: 'ai:page', page}, '*', [channel.port2]);
    });
  }
  let selected = '';
  document.addEventListener('selectionchange', () => {
    const selection = getSelection();
    if (selection.anchorNode?.parentElement?.closest('.gsr-page')) selected = selection.toString().trim().slice(0, 16000);
  });
  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (message.type !== 'ai:context' || message.paper !== paper || sender.url !== chrome.runtime.getURL(`ai/panel.html?paper=${paper}`)) return;
    const page = Number(document.querySelector('.gsr-tb-pn-input')?.value) || 1;
    const spans = document.querySelectorAll(`.gsr-page[data-pn="${page}"] .gsr-text`);
    const text = message.scope === 'selection' ? selected : message.scope === 'page' ? Array.from(spans, span => span.textContent).join(' ').slice(0, 16000) : '';
    const title = document.querySelector('.gsr-tb-title')?.textContent || document.title;
    if (message.scope === 'page' && !text.trim()) {pageText(page).then(text => reply({title, page, text})); return true;}
    reply({title, page, text});
  });
  const mount = () => {
    const bar = document.querySelector('.gsr-toolbar');
    if (!bar || bar.querySelector('[data-scholar-ai]')) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.scholarAi = '';
    button.textContent = 'AI';
    button.title = '打开 AI 论文对话';
    button.setAttribute('aria-label', button.title);
    button.style.cssText = 'position:relative;order:99;flex:none;margin-inline-start:4px;padding:0 4px;height:32px;min-width:32px;border:0;border-radius:4px;background:transparent;color:var(--flat-btn-icon-color,#555);font:600 15px system-ui;cursor:pointer';
    button.disabled = true;
    bar.append(button);
    const prepare = async () => { const result = await send('prepare'); if (!result?.ok) throw Error(result?.error || '侧栏初始化失败'); };
    prepare().then(() => {button.disabled = false;}).catch(error => {button.title = error.message;});
    button.addEventListener('mousedown', event => event.preventDefault());
    button.addEventListener('click', async () => {
      try { const result = await send('open'); if (!result?.ok) throw Error(result?.error || '侧栏未打开'); }
      catch (error) {button.title = error.message; button.textContent = '重试'; await prepare();}
    });
    return true;
  };
  mount();
  new MutationObserver(mount).observe(document.body, {subtree: true, childList: true});
})();
