const assert = require('node:assert/strict');
const {once} = require('node:events');
const http = require('node:http');
const path = require('node:path');
const {chromium} = require('playwright');

function samplePDF() {
  const stream = label => {
    const data = `q /Mask gs 1 0 0 rg 0 0 40 40 re f 40 0 40 40 re f Q\nBT /F1 18 Tf 40 700 Td (${label}) Tj ET\n`;
    return `<< /Length ${data.length} >>\nstream\n${data}endstream`;
  };
  const page = content => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> /ExtGState << /Mask << /SMask << /S /Alpha /G 8 0 R >> >> >> >> /Contents ${content} 0 R >>`;
  const mask = '0 0 60 40 re f\n';
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count 2 /Kids [3 0 R 6 0 R] >>', page(5), '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', stream('Evidence token: orchid-482.'), page(7), stream('Last page: cedar-731.'), `<< /Type /XObject /Subtype /Form /BBox [0 0 80 40] /Group << /S /Transparency /CS /DeviceRGB >> /Length ${mask.length} >>\nstream\n${mask}endstream`];
  let text = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => { const offset = text.length; text += `${index + 1} 0 obj\n${object}\nendobj\n`; return offset; });
  const xref = text.length;
  const size = objects.length + 1;
  return Buffer.from(text + `xref\n0 ${size}\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
}

async function run() {
  const extension = path.resolve(__dirname, '../extension');
  const requests = [];
  let release;
  const delayed = new Promise(resolve => {release = resolve;});
  let notifyReceived;
  const secondReceived = new Promise(resolve => {notifyReceived = resolve;});
  const pdf = samplePDF();
  const server = http.createServer(async (req, res) => {
    if (req.url === '/') {res.end('Reader fixture'); return;}
    if (req.url === '/paper.pdf' || req.url === '/other.pdf') {res.writeHead(200, {'Content-Type': 'application/pdf', 'Content-Length': pdf.length}); res.end(pdf); return;}
    if (req.url === '/v1/models') {res.end(JSON.stringify({data: [{id: 'test-model'}, {id: 'quick-test'}]})); return;}
    if (req.url === '/v1/chat/completions') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      requests.push(JSON.parse(Buffer.concat(chunks)));
      if (requests.length === 2) {notifyReceived(); await delayed;}
      res.end(JSON.stringify({choices: [{message: {content: '**verified answer** · `code`\n\n| 概念 | 含义 | 示例 |\n|---|---|---|\n| Skill | 操作 | 抓取 → 提升 |\n\n- 第一项\n- 第二项\n\n[来源](https://example.org)'}}]})); return;
    }
    res.writeHead(404); res.end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let browser;
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launchPersistentContext('', {channel: 'chromium', executablePath: process.env.CHROMIUM_BIN, headless: !process.env.HEADED, viewport: {width: 1440, height: 900}, args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]});
    const page = browser.pages()[0];
    if (!browser.serviceWorkers().length) await browser.waitForEvent('serviceworker');
    if (process.env.DEBUG_READER) {
      page.on('console', message => console.log(message.type(), message.text().slice(0, 400)));
      page.on('pageerror', error => console.error(error.message));
      page.on('requestfailed', request => console.log(request.url().split('?')[0], request.failure()));
    }
    await page.goto(base);
    await page.pdf();
    await page.goto(base + '/paper.pdf', {waitUntil: 'domcontentloaded'});
    const reader = page.frameLocator('iframe[src$="/reader.html"]');
    const button = reader.getByRole('button', {name: '打开 AI 论文对话'});
    const sheet = reader.locator('.gsr-page').first();
    const zoom = reader.locator('.gsr-tb-zoom-input');
    await reader.locator('.gsr-page canvas').first().waitFor({state: 'attached'});
    const frame = page.frames().find(frame => frame.url().endsWith('/reader.html'));
    const loader = page.frames().find(frame => frame.url().includes('/pdf_loader_iframe.html'));
    const maskResult = await loader.evaluate(async bytes => {
      const task = pdfjsLib.getDocument({data: Uint8Array.from(bytes)});
      const reads = new Map();
      const prototype = CanvasRenderingContext2D.prototype;
      const originalRead = prototype.getImageData;
      try {
        const pdfPage = await (await task.promise).getPage(1);
        const canvas = document.createElement('canvas');
        canvas.width = 612;
        canvas.height = 792;
        const context = canvas.getContext('2d');
        prototype.getImageData = function (...args) {
          if (new Error().stack.includes('genericComposeSMask')) reads.set(this, this.getContextAttributes().willReadFrequently);
          return originalRead.apply(this, args);
        };
        await pdfPage.render({canvasContext: context, viewport: pdfPage.getViewport({scale: 1})}).promise;
        const pixels = originalRead.call(context, 50, 772, 21, 1).data;
        return {reads: [...reads.values()], inside: [...pixels.slice(0, 4)], outside: [...pixels.slice(-4)]};
      } finally {prototype.getImageData = originalRead; await task.destroy();}
    }, [...pdf]);
    assert.ok(maskResult.reads.length >= 2 && maskResult.reads.every(Boolean), 'both soft-mask inputs use readback contexts');
    assert.deepEqual(maskResult.inside, [255, 0, 0, 255]);
    assert.deepEqual(maskResult.outside, [255, 255, 255, 255]);
    await zoom.fill('175%');
    await zoom.press('Tab');
    await frame.waitForFunction(() => Math.abs(document.querySelector('.gsr-page').getBoundingClientRect().width - 1428) < 1);
    const original = await sheet.boundingBox();
    await button.click({timeout: 20000});
    await page.keyboard.type('Cold start');
    const dock = reader.frameLocator('#ai-dock');
    assert.equal(await dock.locator('#question').inputValue(), 'Cold start');
    assert.equal(await button.count(), 1);
    assert.equal(await button.evaluate(element => element.nextElementSibling.querySelectorAll('svg circle').length >= 3), true);
    const divider = reader.getByRole('separator', {name: '调整论文对话栏宽度'});
    const dockWidth = () => reader.locator('#ai-dock').evaluate(element => element.getBoundingClientRect().width);
    const initialDockWidth = await dockWidth();
    for (const [delta, height] of [[-180, .05], [220, .95]]) {
      const before = await dockWidth();
      const bounds = await divider.boundingBox();
      assert.ok(bounds.width >= 10 && bounds.height >= 890);
      const start = bounds.x + bounds.width / 2;
      const top = bounds.y + bounds.height * height;
      await page.mouse.move(start, top);
      await page.mouse.down();
      await page.mouse.move(start + delta, top, {steps: 1});
      await page.mouse.up();
      await page.mouse.move(start + delta + 80, top);
      const after = await dockWidth();
      assert.ok(Math.abs(after - (before - delta)) <= 1, `drag ${delta} from ${start},${top}: ${before} to ${after}`);
    }
    const beforeKey = await dockWidth();
    await divider.press('ArrowLeft');
    assert.equal(await dockWidth(), beforeKey + 16);
    await divider.dblclick();
    assert.equal(await dockWidth(), initialDockWidth);
    for (const width of [960, 780]) {
      await page.setViewportSize({width, height: 900});
      await frame.waitForFunction(expected => innerWidth === expected && document.querySelector('.gsr-page').getBoundingClientRect().width <= document.querySelector('.gsr-body').clientWidth, width, {timeout: 5000}).catch(async error => {
        throw Error(`${error.message}: ${await frame.evaluate(() => [innerWidth, document.querySelector('.gsr-page').getBoundingClientRect().width, document.querySelector('.gsr-body').clientWidth, document.querySelector('.gsr-tb-zoom-input').value, document.querySelector('#ai-dock').clientWidth])}`);
      });
      const resized = await sheet.boundingBox();
      assert.ok(resized.width < original.width);
      assert.ok(Math.abs(resized.width / resized.height - original.width / original.height) < 0.001);
    }
    await page.setViewportSize({width: 1440, height: 900});
    await dock.getByRole('button', {name: '关闭对话栏'}).click();
    await frame.waitForFunction(() => document.querySelector('.gsr-tb-zoom-input').value === '175%');
    await button.click();
    await page.keyboard.type('Toolbar focus');
    assert.equal(await dock.locator('#question').inputValue(), 'Cold startToolbar focus');
    const worker = browser.serviceWorkers().find(worker => worker.url().endsWith('/ai/worker.js'));
    assert.ok(worker, 'extension worker');
    const getPanelPath = () => reader.locator('#ai-dock').evaluate(element => element.src.split(location.origin + '/')[1]);
    const panelPath = await getPanelPath();
    assert.match(panelPath, /^ai\/panel.html\?paper=[\w-]+#[a-f0-9]{64}$/);
    let panel = page.frames().find(frame => frame.url().includes('/ai/panel.html?'));
    const legacy = [{role: 'user', display: '旧问题', provider: 'codex', label: '你'}, {role: 'assistant', display: '旧回复', provider: 'codex', label: 'Codex'}];
    await worker.evaluate(([hash, turns]) => chrome.storage.local.set({['aiChat:' + hash]: turns}), [panelPath.split('#')[1], legacy]);
    const reloadPanel = () => Promise.all([panel.waitForNavigation({waitUntil: 'load'}), panel.evaluate(() => location.reload())]);
    await reloadPanel();
    await panel.getByText('旧回复').waitFor();
    const legacyId = await panel.locator('#sessions').inputValue();
    await panel.locator('#new-session').click();
    await panel.waitForFunction(id => document.querySelector('#sessions').value !== id, legacyId);
    await panel.locator('#settings').click();
    await panel.locator('#mode').selectOption('api');
    await panel.locator('#base').fill(base + '/v1');
    await panel.locator('#refresh').click();
    await panel.waitForFunction(() => document.querySelector('#models option')?.value === 'test-model');
    await panel.locator('#model').fill('test-model');
    await panel.locator('#effort').selectOption('low');
    await panel.getByText('保存设置', {exact: true}).click();
    await panel.locator('#quick-model').selectOption('quick-test');
    await panel.locator('#quick-effort').selectOption('high');
    assert.equal(await panel.locator('#scope').inputValue(), 'document');
    assert.equal(await reader.locator('.gsr-tb-pn-input').inputValue(), '1');
    await panel.locator('#question').fill('Which token is on this page?');
    await panel.locator('#question').dispatchEvent('keydown', {key: 'Enter', isComposing: true, bubbles: true});
    await panel.locator('#question').press('Shift+Enter');
    assert.match(await panel.locator('#question').inputValue(), /\n$/);
    assert.equal(requests.length, 0);
    await panel.locator('#question').press('Enter');
    await panel.getByText('verified answer', {exact: false}).waitFor({timeout: 10000});
    assert.equal(await panel.locator('article strong').innerText(), 'verified answer');
    assert.equal(await panel.locator('article code').innerText(), 'code');
    assert.equal(await panel.locator('article table th').count(), 3);
    assert.equal(await panel.locator('article td').last().innerText(), '抓取 → 提升');
    assert.equal(await panel.locator('article li').count(), 2);
    assert.match(requests[0].messages.at(-1).content, /orchid-482/);
    const whole = JSON.parse(requests[0].messages.at(-1).content);
    assert.equal(whole.pages, 2);
    assert.match(whole.excerpt, /第 1 页[\s\S]*orchid-482[\s\S]*第 2 页[\s\S]*cedar-731/);
    assert.equal(requests[0].model, 'quick-test');
    assert.equal(requests[0].reasoning_effort, 'high');
    await panel.waitForFunction(() => !document.querySelector('#submit').disabled);
    for (let index = 0; index < 3; index++) {
      await reloadPanel();
      await panel.locator('article.assistant').waitFor();
      assert.equal(await panel.locator('#quick-model').inputValue(), 'quick-test');
      assert.equal(await panel.locator('#quick-effort').inputValue(), 'high');
      assert.equal(await panel.locator('article').count(), 2);
    }
    const current = await panel.locator('#sessions').inputValue();
    await panel.locator('#question').fill('旧会话的草稿');
    await panel.locator('#new-session').click();
    await panel.waitForFunction(id => document.querySelector('#sessions').value !== id, current);
    const pendingSession = await panel.locator('#sessions').inputValue();
    await panel.locator('#question').fill('Second conversation');
    await panel.locator('#question').press('Enter');
    await secondReceived;
    assert.equal(await panel.locator('#question').inputValue(), '');
    await panel.locator('#question').fill('下一条草稿');
    assert.equal(requests[1].messages.length, 2);
    await panel.locator('#sessions').selectOption(current);
    await panel.waitForFunction(() => document.querySelector('#question').value === '旧会话的草稿');
    release();
    await panel.waitForFunction(() => !document.querySelector('#submit').disabled);
    assert.equal(await panel.locator('article').count(), 2);
    await panel.locator('#sessions').selectOption(pendingSession);
    await panel.waitForFunction(() => document.querySelector('#question').value === '下一条草稿');
    await panel.getByText('Second conversation', {exact: false}).filter({visible:true}).last().waitFor();
    await panel.locator('article.assistant').waitFor();
    page.once('dialog', dialog => dialog.accept());
    await panel.locator('#clear').click();
    await panel.waitForFunction(id => document.querySelector('#sessions').value !== id, pendingSession);
    assert.equal(await panel.locator('#sessions option').count(), 2);
    await page.setViewportSize({width: 720, height: 700});
    for (const [url, same] of [['/other.pdf', false], ['/paper.pdf#page=1', true]]) {
      await page.goto(base + url);
      await button.click();
      const next = await getPanelPath();
      assert.equal(next.split('#')[1] === panelPath.split('#')[1], same);
      await dock.locator('#sessions option').first().waitFor({state: 'attached'});
      panel = page.frames().find(frame => frame.url().includes('/ai/panel.html?'));
      await panel.waitForFunction(() => document.querySelector('#badge').textContent.length > 0);
      assert.equal(await panel.locator('article').count(), same ? 2 : 0);
    }
    assert.equal(requests.length, 2);
    await dock.getByRole('button', {name: '关闭对话栏'}).click();
    await reader.locator('#ai-dock').waitFor({state: 'hidden'});
    const line = reader.locator('.gsr-text').filter({hasText: 'Evidence token'}).first();
    await line.hover();
    const bounds = await line.boundingBox();
    const baseline = bounds.y + bounds.height / 2;
    await page.mouse.move(bounds.x + 1, baseline);
    await page.mouse.down();
    await page.mouse.move(bounds.x + bounds.width * 0.48, baseline, {steps: 10});
    await page.mouse.up();
    const excerpt = await line.evaluate(() => getSelection().toString().trim());
    assert.ok(excerpt && !excerpt.includes('orchid-482'), 'selected only the first part of the line');
    const askButton = reader.getByRole('button', {name: '询问选中文字'});
    await askButton.click();
    await dock.locator('#quote-preview').waitFor();
    assert.equal(await dock.locator('#scope').inputValue(), 'selection');
    await page.keyboard.type('Explain this excerpt');
    assert.equal(await dock.locator('#question').inputValue(), 'Explain this excerpt');
    assert.equal(requests.length, 2);
    await dock.getByRole('button', {name: '移除引用'}).click();
    await dock.locator('#quote-preview').waitFor({state: 'hidden'});
    assert.equal(await dock.locator('#scope').inputValue(), 'document');
    await page.keyboard.type(' again');
    assert.equal(await dock.locator('#question').inputValue(), 'Explain this excerpt again');
    const freshLine = await line.boundingBox();
    await page.mouse.move(freshLine.x + 1, freshLine.y + freshLine.height / 2);
    await page.mouse.down();
    await page.mouse.move(freshLine.x + freshLine.width * .48, freshLine.y + freshLine.height / 2, {steps: 10});
    await page.mouse.up();
    const refreshedExcerpt = await line.evaluate(() => getSelection().toString().trim());
    await askButton.click();
    await dock.locator('#quote-preview').waitFor();
    await page.keyboard.press('Enter');
    await panel.waitForFunction(() => document.querySelector('#quote-preview').hidden && !document.querySelector('#submit').disabled);
    assert.equal(JSON.parse(requests[2].messages.at(-1).content).excerpt, refreshedExcerpt);
    assert.equal(await dock.locator('#scope').inputValue(), 'document');
    assert.equal(await dock.locator('article.assistant').count(), 2);
    for (const scope of ['document', 'document', 'page']) {
      await dock.locator('#scope').selectOption(scope);
      await dock.locator('#question').fill('Follow up');
      await dock.locator('#question').press('Enter');
      await panel.waitForFunction(() => !document.querySelector('#submit').disabled);
      const messages = requests.at(-1).messages;
      assert.doesNotMatch(JSON.stringify(messages.slice(0, -1)), /cedar-731/);
      const latest = JSON.parse(messages.at(-1).content);
      assert.match(latest.excerpt, /orchid-482/);
      assert.equal(latest.excerpt.includes('cedar-731'), scope === 'document');
    }
    const manager = await browser.newPage();
    await manager.goto('chrome://extensions');
    const id = new URL(worker.url()).hostname;
    await Promise.all([browser.waitForEvent('serviceworker', next => next.url() === worker.url()), manager.evaluate(async id => {
      await chrome.developerPrivate.updateProfileConfiguration({inDeveloperMode: true});
      await chrome.developerPrivate.reload(id, {failQuietly: true});
    }, id)]);
    await page.close();
    const diagnostics = await manager.evaluate(async id => (await chrome.developerPrivate.getExtensionInfo(id)).runtimeErrors.map(entry => entry.message), id);
    assert.deepEqual(diagnostics.filter(message => /extension context invalidated|willReadFrequently/i.test(message)), []);
    console.log('PDF soft masks, layout, toolbar, keyboard, API, history and reload diagnostics passed');
  } finally {await browser?.close(); server.closeAllConnections(); server.close();}
}
run().catch(error => {console.error(error); process.exitCode = 1;});
