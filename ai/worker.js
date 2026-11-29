import '../background-compiled.js';

async function prepare(sender, paper) {
  const tabId = sender.tab.id;
  const reader = await chrome.webNavigation.getFrame({tabId, frameId: sender.frameId});
  const parent = reader && reader.parentFrameId >= 0 && await chrome.webNavigation.getFrame({tabId, frameId: reader.parentFrameId});
  const url = new URL(parent?.url || sender.tab.url);
  url.hash = '';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url.href));
  const key = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  return chrome.runtime.getURL(`ai/panel.html?paper=${paper}#${key}`);
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.url !== chrome.runtime.getURL('reader.html') || !sender.tab || !/^[\da-f-]{36}$/.test(message.paper || '')) return;
  if (message.type !== 'ai:prepare') return;
  prepare(sender, message.paper).then(url => reply({ok: true, url}), error => reply({error: error.message}));
  return true;
});
