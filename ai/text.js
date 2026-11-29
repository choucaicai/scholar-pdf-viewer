(() => {
  let documentTask;
  let fullText;
  globalThis.aiLoadDocument = options => {
    fullText = null;
    return documentTask = pdfjsLib.getDocument(options);
  };
  async function extractDocument(pdf, task) {
    const pages = [];
    const encoder = new TextEncoder();
    const deadline = Date.now() + 55000;
    let bytes = 0;
    let readable = false;
    for (let number = 1; number <= pdf.numPages; number++) {
      if (task !== documentTask || Date.now() > deadline) throw Error('全文读取未完成，请重试或选择当前页。');
      const page = await pdf.getPage(number);
      const content = await page.getTextContent();
      const text = content.items.map(item => item.str || '').join(' ').trim();
      readable ||= !!text;
      const section = `第 ${number} 页\n${text || '（无可提取文字）'}`;
      bytes += encoder.encode(section).length + 2;
      if (bytes > 480 * 1024) throw Error('PDF 正文过长，请改选当前页或选中文字。');
      pages.push(section);
    }
    if (!readable) throw Error('这份 PDF 没有可提取的文字，请选择“不附正文”。');
    return {text: pages.join('\n\n'), pages: pdf.numPages};
  }
  window.addEventListener('message', async event => {
    if (event.source !== parent || event.origin !== new URL(location.href).origin || !['ai:page', 'ai:document'].includes(event.data?.type) || !event.ports[0]) return;
    const port = event.ports[0];
    try {
      const task = documentTask;
      const pdf = await task?.promise;
      if (!pdf || task !== documentTask) throw Error('PDF 尚未就绪，请稍后再试。');
      if (event.data.type === 'ai:document') {
        fullText ??= extractDocument(pdf, task).catch(error => {if (task === documentTask) fullText = null; throw error;});
        port.postMessage(await fullText);
        return;
      }
      const number = event.data.page;
      if (!pdf || !Number.isInteger(number) || number < 1 || number > pdf.numPages) throw Error('Invalid page');
      const page = await pdf.getPage(number);
      const content = await page.getTextContent();
      port.postMessage({text: content.items.map(item => item.str || '').join(' ').slice(0, 16000)});
    } catch (error) {port.postMessage({error: error.message || '读取 PDF 失败。'});} finally {port.close();}
  });
})();
