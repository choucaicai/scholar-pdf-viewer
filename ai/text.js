(() => {
  let documentTask;
  globalThis.aiLoadDocument = options => (documentTask = pdfjsLib.getDocument(options));
  window.addEventListener('message', async event => {
    if (event.source !== parent || event.origin !== new URL(location.href).origin || event.data?.type !== 'ai:page' || !event.ports[0]) return;
    const port = event.ports[0];
    try {
      const pdf = await documentTask?.promise;
      const number = event.data.page;
      if (!pdf || !Number.isInteger(number) || number < 1 || number > pdf.numPages) throw Error('Invalid page');
      const page = await pdf.getPage(number);
      const content = await page.getTextContent();
      port.postMessage(content.items.map(item => item.str || '').join(' ').slice(0, 16000));
    } catch {port.postMessage('');} finally {port.close();}
  });
})();
