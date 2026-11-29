const assert = require('node:assert/strict');
const {once} = require('node:events');
const http = require('node:http');
const path = require('node:path');
const {chromium} = require('playwright');

function samplePDF() {
  const stream = 'BT /F1 18 Tf 40 700 Td (Evidence token: orchid-482.) Tj ET\n';
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count 1 /Kids [3 0 R] >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${stream.length} >>\nstream\n${stream}endstream`];
  let text = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => { const offset = text.length; text += `${index + 1} 0 obj\n${object}\nendobj\n`; return offset; });
  const xref = text.length;
  return Buffer.from(text + `xref\n0 6\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
}

async function run() {
  const extension = path.resolve(__dirname, '../extension');
  const requests = [];
  const pdf = samplePDF();
  const server = http.createServer(async (req, res) => {
    if (req.url === '/') {res.end('Reader fixture'); return;}
    if (req.url === '/paper.pdf') {res.writeHead(200, {'Content-Type': 'application/pdf', 'Content-Length': pdf.length}); res.end(pdf); return;}
    if (req.url === '/v1/models') {res.end(JSON.stringify({data: [{id: 'test-model'}]})); return;}
    if (req.url === '/v1/chat/completions') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      requests.push(JSON.parse(Buffer.concat(chunks)));
      res.end(JSON.stringify({choices: [{message: {content: 'verified answer'}}]})); return;
    }
    res.writeHead(404); res.end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let browser;
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launchPersistentContext('', {channel: 'chromium', executablePath: process.env.CHROMIUM_BIN, headless: true, viewport: {width: 1440, height: 900}, args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]});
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
    await button.click({timeout: 20000});
    await reader.locator('.gsr-page canvas').first().waitFor({state: 'attached'});
    const worker = browser.serviceWorkers().find(worker => worker.url().endsWith('/ai/worker.js'));
    assert.ok(worker, 'extension worker');
    const panelPath = await worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({url: 'http://127.0.0.1/*'});
      return (await chrome.sidePanel.getOptions({tabId: tab.id})).path;
    });
    assert.match(panelPath, /^ai\/panel.html\?paper=/);
    const panel = await browser.newPage();
    await panel.goto(new URL('/' + panelPath, worker.url()).href);
    await panel.locator('#settings').click();
    await panel.locator('#mode').selectOption('api');
    await panel.locator('#base').fill(base + '/v1');
    await panel.locator('#refresh').click();
    await panel.waitForFunction(() => document.querySelector('#models option')?.value === 'test-model');
    await panel.locator('#model').fill('test-model');
    await panel.locator('#effort').selectOption('low');
    await panel.getByText('保存设置', {exact: true}).click();
    await panel.locator('#question').fill('Which token is on this page?');
    await panel.locator('#submit').click();
    await panel.getByText('verified answer', {exact: false}).waitFor({timeout: 10000});
    assert.match(requests[0].messages.at(-1).content, /orchid-482/);
    assert.equal(requests[0].model, 'test-model');
    assert.equal(requests[0].reasoning_effort, 'low');
    console.log('PDF, toolbar, panel binding, model discovery and chat request passed');
  } finally {await browser?.close(); server.closeAllConnections(); server.close();}
}
run().catch(error => {console.error(error); process.exitCode = 1;});
