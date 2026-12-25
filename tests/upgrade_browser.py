"""Verify a real previous Motion checkout can upgrade without losing documents.

Usage: python tests/upgrade_browser.py --previous /path/to/old/source --chromium /path/to/chromium
"""
from __future__ import annotations

import argparse
import io
import json
import os
import shutil
import tempfile
import threading
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[1]
ALLOW=('index.html','studio.css','icon.svg','sw.js','src/model.mjs','src/render.mjs','src/templates.mjs','src/app.mjs','src/export.mjs','src/raster.mjs')

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*_): pass

def wait(page,expression):
    deadline=time.monotonic()+15
    while time.monotonic()<deadline:
        if page.evaluate(expression): return
        page.wait_for_timeout(50)
    raise AssertionError(expression)

def copy_shell(source,target):
    for name in ALLOW:
        out=target/name;out.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(source/name,out)

def run(previous,chromium):
    with tempfile.TemporaryDirectory() as tmp:
        host=Path(tmp)/'flagships'/'motion';host.mkdir(parents=True)
        copy_shell(previous,host)
        srv=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=tmp))
        thread=threading.Thread(target=srv.serve_forever,daemon=True);thread.start()
        url=f'http://127.0.0.1:{srv.server_port}/flagships/motion/'
        try:
            with sync_playwright() as pw:
                br=pw.chromium.launch(executable_path=chromium,args=['--no-sandbox','--disable-dev-shm-usage'])
                ctx=br.new_context(viewport={'width':390,'height':844},has_touch=True,locale='ru',accept_downloads=True)
                page=ctx.new_page();page.set_default_timeout(10000);errors=[];external=[]
                page.on('pageerror',lambda e:errors.append(str(e)))
                page.on('request',lambda r:external.append(r.url) if r.url.startswith(('http://','https://')) and not r.url.startswith(url) else None)
                page.goto(url);expect(page.locator('#layer-text')).to_be_visible()
                assert page.locator('#playhead-input').count()==0
                page.locator('#layer-text').fill('Личный проект 1.0\nKEEP');page.locator('#layer-text').press('Tab')
                page.locator('#scrub').evaluate("e=>{e.value='1.234';e.dispatchEvent(new Event('input'))}")
                page.locator('#key-add').click();page.locator('#t-x').fill('252.761');page.locator('#t-x').press('Tab')
                art=io.BytesIO();Image.new('RGB',(27,19),'#764eaf').save(art,format='PNG')
                page.locator('#image-file').set_input_files({'name':'real-local.png','mimeType':'image/png','buffer':art.getvalue()})
                wait(page,"document.querySelectorAll('#layer-list .pick').length===7")
                wait(page,"JSON.parse(localStorage.getItem('om-1-project')).layers.length===7")
                old=page.evaluate("JSON.parse(localStorage.getItem('om-1-project'))")
                assert old['version']==1 and next(l for l in old['layers'] if l['id']=='title')['text']=='Личный проект 1.0\nKEEP'
                image=next(l for l in old['layers'] if l['type']=='image');assert image['src'].startswith('data:image/png;base64,')
                page.evaluate('navigator.serviceWorker.ready');wait(page,'!!navigator.serviceWorker.controller')
                # Install the new shell as a genuine server-side update, then follow
                # the ordinary reload path without deleting any browser data.
                copy_shell(ROOT,host)
                page.reload()
                page.evaluate('navigator.serviceWorker.ready')
                page.evaluate('navigator.serviceWorker.getRegistration().then(r=>r.update())')
                wait(page,"caches.keys().then(keys=>keys.some(k=>k.endsWith(':v1.1.0')) && !keys.some(k=>k.endsWith(':v1.0.3')))")
                page.reload();expect(page.locator('#playhead-input')).to_be_visible()
                expect(page.locator('#layer-list .pick')).to_have_count(7)
                expect(page.locator('html')).to_have_attribute('lang','ru')
                assert page.evaluate("JSON.parse(localStorage.getItem('om-1-project'))")==old
                # Re-export the source and verify every original value and the image bytes.
                page.locator('#project-btn').click()
                with page.expect_download() as dl:page.locator('#dialogbody .dlgactions').nth(1).locator('button').first.click()
                exported=json.loads(Path(dl.value.path()).read_text());assert exported==old
                page.locator('#dialog .dlghead button').click()
                ctx.set_offline(True);page.reload();expect(page.locator('#playhead-input')).to_be_visible()
                expect(page.locator('#layer-list .pick')).to_have_count(7)
                assert page.evaluate("JSON.parse(localStorage.getItem('om-1-project'))")==old
                page.locator('#export-btn').click();page.locator('#out-mode').select_option('png')
                with page.expect_download() as dl: page.locator('#dialogbody .primary').click()
                with Image.open(dl.value.path()) as rendered:assert rendered.size==(960,540)
                assert not errors,errors;assert not external,external
                print('OK exact prior 1.0 shell -> 1.1 service worker: original seven-layer v1 document, custom text/key, image bytes, Russian preference, JSON re-export, offline PNG preserved')
                br.close()
        finally:
            srv.shutdown();thread.join();srv.server_close()

if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--previous',required=True,type=Path)
    ap.add_argument('--chromium',default=os.getenv('CHROMIUM_PATH'))
    args=ap.parse_args();run(args.previous.resolve(),args.chromium)
