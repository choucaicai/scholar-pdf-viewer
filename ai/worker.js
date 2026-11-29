import '../background-compiled.js';

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.url !== chrome.runtime.getURL('reader.html') || !sender.tab || !/^[\da-f-]{36}$/.test(message.paper || '')) return;
  const tabId = sender.tab.id;
  let result;
  if (message.type === 'ai:prepare') {
    result = chrome.sidePanel.setOptions({tabId, path: `ai/panel.html?paper=${message.paper}`, enabled: true});
  } else if (message.type === 'ai:open') {
    result = chrome.sidePanel.open({tabId});
  } else return;
  result.then(() => reply({ok: true}), error => reply({error: error.message}));
  return true;
});
