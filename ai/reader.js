(() => {
  const paper = crypto.randomUUID();
  const send = type => chrome.runtime.sendMessage({type: `ai:${type}`, paper});
  let layoutObserver;
  let panelURL;
  let panel;
  let toolbarButton;
  function mountDivider() {
    const handle = document.createElement('div');
    handle.id = 'ai-divider';
    handle.tabIndex = 0;
    handle.setAttribute('role', 'separator');
    handle.setAttribute('aria-orientation', 'vertical');
    handle.setAttribute('aria-controls', panel.id);
    handle.setAttribute('aria-label', '调整论文对话栏宽度');
    handle.title = '拖动或用左右方向键调整宽度，双击恢复默认';
    let drag;
    const limits = () => [Math.min(220, innerWidth * .4), innerWidth * .75];
    function resize(width) {
      const [min, max] = limits();
      document.body.style.setProperty('--dock-preferred', `${Math.round(Math.min(max, Math.max(min, width)))}px`);
    }
    function finish() {
      if (!drag) return;
      const {id} = drag;
      drag = null;
      handle.classList.remove('dragging');
      if (handle.hasPointerCapture(id)) handle.releasePointerCapture(id);
    }
    handle.onpointerdown = event => {
      if (event.button !== 0 || !event.isPrimary || drag) return;
      event.preventDefault();
      handle.focus({preventScroll: true});
      drag = {id: event.pointerId, start: event.clientX, width: panel.getBoundingClientRect().width};
      handle.setPointerCapture(event.pointerId);
      handle.classList.add('dragging');
    };
    handle.onpointermove = event => {
      if (event.pointerId === drag?.id) resize(drag.width + drag.start - event.clientX);
    };
    handle.onpointerup = handle.onpointercancel = handle.onlostpointercapture = event => {if (event.pointerId === drag?.id) finish();};
    handle.ondblclick = () => document.body.style.removeProperty('--dock-preferred');
    handle.onkeydown = event => {
      if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      resize(panel.getBoundingClientRect().width + (event.key === 'ArrowLeft' ? 16 : -16));
    };
    window.addEventListener('blur', finish);
    const sizes = new ResizeObserver(() => {
      if (panel.hidden) return;
      const [min, max] = limits();
      const width = Math.round(panel.getBoundingClientRect().width);
      handle.setAttribute('aria-valuemin', Math.round(min));
      handle.setAttribute('aria-valuemax', Math.round(max));
      handle.setAttribute('aria-valuenow', width);
      handle.setAttribute('aria-valuetext', `${width} 像素`);
    });
    sizes.observe(document.body);
    sizes.observe(panel);
    window.addEventListener('pagehide', event => {finish(); if (!event.persisted) sizes.disconnect();});
    return handle;
  }
  function openPanel() {
    if (!panel || toolbarButton.disabled) return;
    trackPanelWidth();
    document.body.classList.add('ai-docked');
    panel.hidden = false;
    toolbarButton.setAttribute('aria-expanded', 'true');
    panel.contentWindow.focus();
    panel.contentDocument?.getElementById('question')?.focus({preventScroll: true});
    panel.contentWindow.postMessage({type: 'ai:compose', paper}, location.origin);
  }
  window.addEventListener('message', event => {
    if (!panel || event.source !== panel.contentWindow || event.origin !== location.origin || event.data?.paper !== paper || event.data.type !== 'ai:close') return;
    panel.hidden = true;
    document.body.classList.remove('ai-docked');
    toolbarButton.setAttribute('aria-expanded', 'false');
    toolbarButton.focus();
  });
  function trackPanelWidth() {
    const viewport = document.querySelector('.gsr-body');
    const zoom = document.querySelector('.gsr-tb-zoom-input');
    const original = Number.parseFloat(zoom?.value);
    if (layoutObserver || !viewport?.clientWidth || !original) return;
    const initialWidth = viewport.clientWidth;
    const number = Number(document.querySelector('.gsr-tb-pn-input')?.value) || 1;
    const initialPageWidth = document.querySelector(`.gsr-page[data-pn="${number}"]`)?.getBoundingClientRect().width;
    if (!initialPageWidth) return;
    let previousWidth = initialWidth;
    let applied = original;
    layoutObserver = new ResizeObserver(() => {
      const width = viewport.clientWidth;
      if (!width || width === previousWidth) return;
      previousWidth = width;
      const current = Number.parseFloat(zoom.value);
      const closed = !document.body.classList.contains('ai-docked');
      if (current !== applied || closed) stopTracking();
      if (current !== applied) return;
      const target = closed ? original : Math.max(25, Math.min(original, Math.floor(original * (width - 16) / initialPageWidth)));
      if (target !== current) {
        zoom.value = `${target}%`;
        zoom.dispatchEvent(new Event('change', {bubbles: true}));
        applied = target;
      }
    });
    layoutObserver.observe(viewport);
  }
  function stopTracking() {
    layoutObserver?.disconnect();
    layoutObserver = null;
  }
  function readText(scope, page) {
    const frame = document.querySelector('.gsr-loader-iframe');
    if (!frame?.contentWindow) return Promise.resolve({error: 'PDF 尚未就绪，请稍后再试。'});
    return new Promise(resolve => {
      const channel = new MessageChannel();
      const finish = text => {clearTimeout(timer); channel.port1.close(); resolve(text);};
      const timer = setTimeout(() => finish({error: '读取 PDF 超时，请重试或缩小范围。'}), scope === 'document' ? 60000 : 7000);
      channel.port1.onmessage = event => finish(event.data);
      frame.contentWindow.postMessage({type: `ai:${scope}`, page}, '*', [channel.port2]);
    });
  }
  let selected = '';
  let queuedQuote;
  function selectionQuote() {
    const selection = getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    const page = range.startContainer.parentElement?.closest('.gsr-page');
    if (!page || !range.endContainer.parentElement?.closest('.gsr-page')) return null;
    const text = selection.toString().trim().slice(0, 16000);
    return text ? {text, page: Number(page.dataset.pn), title: document.querySelector('.gsr-tb-title')?.textContent || document.title} : null;
  }
  document.addEventListener('selectionchange', () => {
    const selection = getSelection();
    if (selection.anchorNode?.parentElement?.closest('.gsr-page')) selected = selection.toString().trim().slice(0, 16000);
  });
  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (message.paper !== paper || sender.url?.split('#')[0] !== chrome.runtime.getURL(`ai/panel.html?paper=${paper}`)) return;
    if (message.type === 'ai:takeQuote') {reply(queuedQuote?.expires > Date.now() ? queuedQuote : null); return;}
    if (message.type === 'ai:releaseQuote') {if (message.id === queuedQuote?.id) queuedQuote = null; return;}
    if (message.type !== 'ai:context') return;
    const page = Number(document.querySelector('.gsr-tb-pn-input')?.value) || 1;
    const spans = document.querySelectorAll(`.gsr-page[data-pn="${page}"] .gsr-text`);
    const text = message.scope === 'selection' ? selected : message.scope === 'page' ? Array.from(spans, span => span.textContent).join(' ').slice(0, 16000) : '';
    const title = document.querySelector('.gsr-tb-title')?.textContent || document.title;
    if (message.scope === 'document' || (message.scope === 'page' && !text.trim())) {readText(message.scope, page).then(result => reply({title, page, ...result})); return true;}
    reply({title, page, text});
  });
  function mountQuote() {
    const menu = document.querySelector('.gsr-hl-menu');
    if (!menu) return false;
    if (menu.querySelector('[data-ai-ask]')) return true;
    const ask = document.createElement('button');
    ask.type = 'button';
    ask.dataset.aiAsk = '';
    ask.textContent = 'AI';
    ask.title = '询问选中文字';
    ask.setAttribute('aria-label', ask.title);
    ask.style.cssText = 'order:3;flex:none;width:26px;height:26px;padding:0;border:0;border-radius:50%;background:transparent;color:var(--flat-btn-icon-color,#555);font:600 13px system-ui;cursor:pointer';
    let pressedQuote;
    ask.onpointerdown = event => {if (event.button === 0) {pressedQuote = selectionQuote(); event.preventDefault(); event.stopPropagation();}};
    ask.onmousedown = event => {event.preventDefault(); event.stopPropagation();};
    ask.onmouseup = event => event.stopPropagation();
    const activate = async event => {
      event.stopPropagation();
      const quote = pressedQuote || selectionQuote();
      pressedQuote = null;
      if (!quote) return;
      queuedQuote = {...quote, id: crypto.randomUUID(), expires: Date.now() + 30000};
      openPanel();
    };
    ask.onpointercancel = () => {pressedQuote = null;};
    ask.onclick = activate;
    const update = () => {
      const quote = selectionQuote();
      ask.hidden = !quote;
      const floating = !!quote && !menu.classList.contains('gsr-vis');
      const parent = floating ? document.body : menu;
      if (ask.parentElement !== parent) parent.append(ask);
      Object.assign(ask.style, floating ? {position: 'fixed', right: '8px', top: '45%', zIndex: '101', background: 'var(--highlight-menu-bg-color, Canvas)', boxShadow: '0 1px 5px #0004'} : {position: '', right: '', top: '', zIndex: '', background: 'transparent', boxShadow: ''});
    };
    const visibility = new MutationObserver(update);
    visibility.observe(menu, {attributes: true, attributeFilter: ['class']});
    document.addEventListener('selectionchange', update);
    window.addEventListener('pagehide', event => {if (!event.persisted) visibility.disconnect();});
    update();
    return true;
  }
  const mount = () => {
    const bar = document.querySelector('.gsr-toolbar .gsr-tb-rt');
    if (!bar) return;
    if (bar.querySelector('[data-scholar-ai]')) return true;
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.scholarAi = '';
    button.textContent = 'AI';
    button.title = '打开 AI 论文对话';
    button.setAttribute('aria-label', button.title);
    button.style.cssText = 'position:relative;flex:none;padding:0 4px;height:32px;min-width:32px;border:0;border-radius:4px;background:transparent;color:var(--flat-btn-icon-color,#555);font:600 15px system-ui;cursor:pointer';
    button.disabled = true;
    toolbarButton = button;
    button.setAttribute('aria-expanded', 'false');
    const more = bar.querySelector(':scope > .gsr-account')?.previousElementSibling || bar.lastElementChild;
    bar.insertBefore(button, more);
    const prepare = async () => { const result = await send('prepare'); if (!result?.ok) throw Error(result?.error || '侧栏初始化失败'); panelURL = result.url; };
    prepare().then(() => {
      panel = document.createElement('iframe');
      panel.id = 'ai-dock';
      panel.title = '论文对话';
      panel.hidden = true;
      panel.onload = () => {button.disabled = !panel.contentDocument?.getElementById('question');};
      panel.src = panelURL;
      document.body.append(mountDivider(), panel);
    }).catch(error => {button.title = error.message;});
    button.addEventListener('mousedown', event => event.preventDefault());
    button.addEventListener('click', async () => {
      queuedQuote = null;
      openPanel();
    });
    return true;
  };
  const ready = () => mount() && mountQuote();
  const observer = new MutationObserver(() => {if (ready()) observer.disconnect();});
  if (!ready()) observer.observe(document.body, {subtree: true, childList: true});
  window.addEventListener('pagehide', event => {if (!event.persisted) {observer.disconnect(); stopTracking();}}, {once: true});
})();
