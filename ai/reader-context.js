const ScholarReaderContext = (() => {
  const stale = error => error?.message === 'Extension context invalidated.';

  class Messages {
    getMessage(key, substitutions) {
      try {
        return chrome.runtime?.id ? chrome.i18n.getMessage(key, substitutions) : '';
      } catch (error) {
        if (!stale(error)) throw error;
        return '';
      }
    }
  }

  async function storage(method, value) {
    try {
      if (chrome.runtime?.id) return await chrome.storage.local[method](value);
    } catch (error) {
      if (!stale(error)) console.error(`PDF reader storage.${method}:`, error);
    }
    return null;
  }

  class Storage {
    get(keys, callback) {return storage('get', keys).then(callback);}
    set(values) {return storage('set', values);}
    remove(keys) {return storage('remove', keys);}
  }

  async function syncHighlights(request) {
    try {
      if (chrome.runtime?.id) await chrome.runtime.sendMessage(request);
    } catch (error) {
      if (!stale(error)) throw error;
    }
  }

  return {Messages, Storage, syncHighlights};
})();
