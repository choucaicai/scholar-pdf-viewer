import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import shlex
import shutil
import sys

ROOT = Path(__file__).resolve().parent
GOOGLE = Path.home() / 'Library/Application Support/Google/Chrome'
UPSTREAM = 'dahenjhkoodjbpjheillcadbppiidmhp'
KEY = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEApqOi2awEkq/AwXi/0CrSQgGkcLZl9RI4UPK/ltUC5aCradB6b7Ml19zR+Ds/nypK2PcJXcmq5h85vTyZVCH0tUEgloNiv3SXdqBIwc29Ul9erHwLk/Eg4AGSUKaTgQ+2ve5gi0rdyYURofTQsnzMGA6riVB4/SAjgV8ETAB2tsL+Jub8cS1+v2DJV2dfzkPefmXihASxMNYlbASkMEiLW/S0C5eU060lIEEYA9DK+K0z253hvBqBGs/7R1aOx2W0W5bAu9ZsXyp+cDgg6DaW5bjyvaJnBuU2CHha+DrXhuyzyTbTIqAPLf85EvcWErnEArSCekvTflaSFsppLqWJpQIDAQAB'
EXT_ID = ''.join(chr(97 + int(char, 16)) for char in hashlib.sha256(base64.b64decode(KEY)).hexdigest()[:32])
HOST = 'local.scholar_reader.codex'


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--source', type=Path, default=GOOGLE / 'Default/Extensions' / UPSTREAM / '0.5.4_0')
    parser.add_argument('--install-host', action='store_true')
    args = parser.parse_args()
    manifest = json.loads((args.source / 'manifest.json').read_text())
    if manifest['version'] != '0.5.4':
        parser.error('This adapter targets Scholar Reader 0.5.4.')
    target = ROOT / 'extension'
    shutil.copytree(args.source, target, dirs_exist_ok=True, ignore=shutil.ignore_patterns('_metadata', '*.map'))
    shutil.copytree(ROOT / 'ai', target / 'ai', dirs_exist_ok=True)
    manifest.update(key=KEY, name='Scholar PDF Reader + AI (本地版)', minimum_chrome_version='116')
    for field in ('author', 'update_url'):
        manifest.pop(field, None)
    manifest['permissions'] += ['nativeMessaging']
    manifest['web_accessible_resources'].append({'matches': ['<all_urls>'], 'resources': ['ai/panel.html']})
    manifest['background']['service_worker'] = 'ai/worker.js'
    (target / 'manifest.json').write_text(json.dumps(manifest, indent=2, ensure_ascii=False))
    reader = target / 'reader.html'
    reader.write_text(reader.read_text().replace('<script src="/reader-compiled.js"', '<script src="/ai/reader-context.js" defer></script>\n <script src="/reader-compiled.js"').replace('</head>', '<link rel="stylesheet" href="/ai/dock.css"><script src="/ai/reader.js" defer></script>\n</head>'))
    compiled = target / 'reader-compiled.js'
    code = compiled.read_text()
    adapters = {
        'forceSync:f,log:g};chrome.runtime.sendMessage(a)': 'forceSync:f,log:g};await ScholarReaderContext.syncHighlights(a)',
        'class df{getMessage(a,b){return chrome.i18n.getMessage(a,b)}}': 'const df=ScholarReaderContext.Messages;',
        'class ef{get(a,b){chrome.storage.local.get(a,c=>{b(chrome.runtime.lastError?null:c)})}set(a){chrome.storage.local.set(a,function(){})}remove(a){chrome.storage.local.remove(a)}}': 'const ef=ScholarReaderContext.Storage;',
    }
    for original, replacement in adapters.items():
        if code.count(original) != 1:
            parser.error('Unsupported reader context adapter.')
        code = code.replace(original, replacement)
    compiled.write_text(code)
    analyzer = target / 'analyzer_worker_bin.js'
    code = analyzer.read_text()
    bitmap_context = 'b.h=new OffscreenCanvas(c.width,c.height),b.h.getContext("2d").drawImage('
    if code.count(bitmap_context) != 1:
        parser.error('Unsupported analyzer bitmap context.')
    analyzer.write_text(code.replace(bitmap_context, bitmap_context.replace('"2d"', '"2d",{willReadFrequently:true}')))
    pdfjs = target / 'pdf.min.js'
    code = pdfjs.read_text()
    mask_canvases = {
        'create(t,e){if(t<=0||e<=0)throw new Error("Invalid canvas size");': 'create(t,e,options){if(t<=0||e<=0)throw new Error("Invalid canvas size");',
        'canvas:s,context:s.getContext("2d")': 'canvas:s,context:s.getContext("2d",options)',
        'getCanvas(t,e,s){let n;if(void 0!==this.cache[t])': 'getCanvas(t,e,s,options){let n;if(void 0!==this.cache[t])',
        'n=this.canvasFactory.create(e,s);this.cache[t]=n': 'n=this.canvasFactory.create(e,s,options);this.cache[t]=n',
        '"smaskGroupAt"+this.groupLevel,n=this.cachedCanvases.getCanvas(s,t,e)': '"smaskGroupAt"+this.groupLevel,n=this.cachedCanvases.getCanvas(s,t,e,{willReadFrequently:true})',
        'this.cachedCanvases.getCanvas(g,h,d),m=f.context': 'this.cachedCanvases.getCanvas(g,h,d,t.smask?{willReadFrequently:true}:undefined),m=f.context',
    }
    for original, replacement in mask_canvases.items():
        if code.count(original) != 1:
            parser.error('Unsupported PDF.js soft-mask canvas adapter.')
        code = code.replace(original, replacement)
    pdfjs.write_text(code)
    loader = target / 'pdf_loader-compiled.js'
    loader_code = loader.read_text()
    if loader_code.count('pdfjsLib.getDocument(') != 1:
        parser.error('Unsupported PDF loader entry point.')
    loader.write_text(loader_code.replace('pdfjsLib.getDocument(', 'globalThis.aiLoadDocument('))
    iframe = target / 'pdf_loader_iframe.html'
    iframe.write_text(iframe.read_text().replace('<head>', '<head>\n  <meta charset="utf-8">').replace('<script src="/pdf_loader-compiled.js">', '<script src="/ai/text.js"></script>\n  <script src="/pdf_loader-compiled.js">'))
    print(f'Load unpacked: {target}\nExtension ID: {EXT_ID}')
    if args.install_host:
        codex = shutil.which('codex')
        if not codex or sys.version_info < (3, 11):
            parser.error('Native host needs Python 3.11+ and codex on PATH.')
        binding = Path.home() / 'Library/Application Support/ScholarReaderAI'
        binding.mkdir(parents=True, exist_ok=True)
        launcher = binding / 'launch'
        launcher.write_text('#!/bin/sh\nexec ' + ' '.join(shlex.quote(str(value)) for value in [sys.executable, ROOT / 'native.py', codex]) + '\n')
        os.chmod(launcher, 0o700)
        hosts = GOOGLE / 'NativeMessagingHosts'
        hosts.mkdir(parents=True, exist_ok=True)
        (hosts / f'{HOST}.json').write_text(json.dumps(dict(name=HOST, description='PDF reader Codex connector', path=str(launcher), type='stdio', allowed_origins=[f'chrome-extension://{EXT_ID}/']), indent=2))
        print(f'Native messaging host: {hosts / (HOST + ".json")}')


if __name__ == '__main__':
    main()
