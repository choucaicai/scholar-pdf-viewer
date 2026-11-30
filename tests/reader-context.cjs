const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {runInNewContext} = require('node:vm');
const {test} = require('node:test');

test('reader adapters handle invalidation before and during a storage operation', async () => {
  const diagnostics = [];
  const stale = Error('Extension context invalidated.');
  const values = new Map();
  const chrome = {runtime: {id: 'reader'}, i18n: {getMessage: key => key}, storage: {local: {
    get: async key => values.get(key), set: entries => Object.entries(entries).forEach(([key, value]) => values.set(key, value)), remove: key => values.delete(key),
  }}};
  const code = readFileSync(join(__dirname, '../ai/reader-context.js'), 'utf8');
  const {Storage, Messages, syncHighlights} = runInNewContext(code + '\nScholarReaderContext', {chrome, console: {error: (...args) => diagnostics.push(args)}});
  const store = new Storage();
  const messages = new Messages();
  const read = key => new Promise(resolve => store.get(key, resolve));
  await store.set({zoom: 85});
  assert.equal(await read('zoom'), 85);
  await store.remove('zoom');
  assert.equal(await read('zoom'), undefined);
  assert.equal(messages.getMessage('zoom'), 'zoom');
  let sent = 0;
  chrome.runtime.sendMessage = async () => {sent++; throw stale;};
  await syncHighlights({});
  assert.equal(sent, 1);
  chrome.storage.local.get = () => {throw stale;};
  chrome.storage.local.remove = () => Promise.reject(stale);
  chrome.i18n.getMessage = () => {throw stale;};
  assert.equal(await read('zoom'), null);
  await store.remove('zoom');
  assert.equal(messages.getMessage('zoom'), '');
  chrome.runtime.id = undefined;
  await syncHighlights({});
  assert.equal(sent, 1);
  await store.set({zoom: 42});
  assert.equal(values.size, 0);
  assert.equal(diagnostics.length, 0);
  chrome.runtime.id = 'reader';
  chrome.storage.local.set = () => Promise.reject(Error('Quota exceeded'));
  await store.set({zoom: 42});
  assert.match(diagnostics[0][1].message, /Quota exceeded/);
});
