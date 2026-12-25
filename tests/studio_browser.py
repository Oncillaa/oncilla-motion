"""Optional full-editor QA. Python Playwright, Pillow and Chromium. No live services."""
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
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ALLOW = ('index.html', 'sw.js', 'icon.svg', 'studio.css', 'src/model.mjs',
         'src/templates.mjs', 'src/render.mjs', 'src/export.mjs', 'src/app.mjs', 'src/raster.mjs')

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_): pass

def wait(page,expression,arg=None):
    until=time.monotonic()+7
    while time.monotonic()<until:
        if page.evaluate(expression,arg): return
        page.wait_for_timeout(40)
    raise AssertionError(expression)

def run(chromium, screenshots):
    with tempfile.TemporaryDirectory() as tmp:
        base=Path(tmp); host=base/'flagships'/'motion'; host.mkdir(parents=True)
        for name in ALLOW:
            (host/name).parent.mkdir(exist_ok=True, parents=True); shutil.copyfile(ROOT/name,host/name)
        srv=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(base)))
        thread=threading.Thread(target=srv.serve_forever,daemon=True);thread.start()
        url=f'http://127.0.0.1:{srv.server_port}/flagships/motion/'
        with sync_playwright() as pw:
            br=pw.chromium.launch(executable_path=chromium,args=['--disable-dev-shm-usage','--no-sandbox'])
            for width,height,locale in [(1440,900,'en'),(390,844,'ru'),(320,680,'en')]:
                c=br.new_context(viewport={'width':width,'height':height},locale=locale,has_touch=width<500,accept_downloads=True)
                pg=c.new_page();pg.set_default_timeout(6000);errors=[];external=[]
                pg.on('pageerror',lambda e: errors.append(str(e)))
                pg.on('request',lambda r:external.append(r.url) if r.url.startswith(('http://','https://')) and not r.url.startswith(url) else None)
                pg.goto(url);pg.locator('#layer-text').wait_for()
                assert pg.evaluate('document.documentElement.scrollWidth === innerWidth')
                assert pg.locator('#layer-list .pick').count()==6
                if screenshots and width in [390,1440]:
                    pg.screenshot(path=str(ROOT/'docs'/('desktop.png' if width==1440 else 'mobile.png')))
                # The UI language is reversible without destroying the project.
                pg.locator('#lang').click();pg.locator('#lang').click();assert pg.locator('html').get_attribute('lang')==locale
                # Modify a text and seek, add/change/retime/remove a key.
                pg.locator('#layer-text').fill('Release 1.0\n<local>');pg.locator('#layer-text').press('Tab')
                pg.locator('#scrub').evaluate("(e)=>{e.value='2';e.dispatchEvent(new Event('input'))}")
                pg.locator('#key-add').click();pg.locator('#t-x').fill('250');pg.locator('#t-x').press('Tab')
                pg.locator('#key-time').fill('2.25');pg.locator('#key-time').press('Tab')
                assert pg.locator('#scrub').input_value()=='2.25'
                pg.locator('.delkey').click();assert pg.locator('#key-time').count()==0
                pg.locator('#play').click();pg.wait_for_timeout(160);pg.locator('#play').click()
                # Real image is decoded, cached and stored as pixels; no image URL imports.
                art=io.BytesIO();Image.new('RGB',(32,22),'#cc477b').save(art,format='PNG')
                pg.locator('#image-file').set_input_files({'name':'test.png','mimeType':'image/png','buffer':art.getvalue()})
                wait(pg,"document.querySelectorAll('#layer-list .pick').length===7")
                # Drag the topmost imported image on the actual canvas.
                pg.locator('#canvas').scroll_into_view_if_needed()
                rect=pg.locator('#canvas').bounding_box();cx=rect['x']+rect['width']/2;cy=rect['y']+rect['height']/2
                pg.mouse.move(cx,cy);pg.mouse.down();pg.mouse.move(cx+12,cy-7,steps=4);pg.mouse.up()
                assert float(pg.locator('#t-x').input_value())>640
                pg.locator('#clone-btn').click();assert pg.locator('#layer-list .pick').count()==8
                pg.locator('#down-btn').click();pg.locator('#del-btn').click();assert pg.locator('#layer-list .pick').count()==7
                # Genuine source download + parsed data; adversarial imports are rejected without replacing the scene.
                pg.locator('#project-btn').click()
                with pg.expect_download() as dl: pg.locator('#dialogbody .dlgactions').nth(1).locator('button').first.click()
                source=json.loads(Path(dl.value.path()).read_text())
                assert source['format']=='oncilla-motion'
                assert any(l['type']=='image' and l['src'].startswith('data:image/png;base64,') for l in source['layers'])
                assert next(l for l in source['layers'] if l['id']=='title')['text']=='Release 1.0\n<local>'
                invalid={**source,'version':9}
                pg.locator('#import-file').set_input_files({'name':'bad.json','mimeType':'application/json','buffer':json.dumps(invalid).encode()})
                pg.locator('#dialogbody [role=alert]').last.wait_for();assert pg.locator('#workspace-name').inner_text()=='Orbital / Release film'
                source['name']='UI round-trip';pg.locator('#import-file').set_input_files({'name':'ok.json','mimeType':'application/json','buffer':json.dumps(source).encode()})
                wait(pg,"document.querySelector('#workspace-name').textContent==='UI round-trip'")
                # Select a new scene, undo replaces it with exact content, redo and undo again.
                pg.locator('#template').select_option('1');pg.locator('#dialogbody .primary').click();assert 'Pulse' in pg.locator('#workspace-name').inner_text()
                for idx,title in [(0,'UI round-trip'),(1,'Pulse'),(0,'UI round-trip')]:
                    pg.locator('#project-btn').click();pg.locator('#dialogbody .dlgactions').last.locator('button').nth(idx).click()
                    wait(pg,"t=>document.querySelector('#workspace-name').textContent.includes(t)",arg=title)
                # Reopen exact media from cached shell with network disabled.
                pg.evaluate("navigator.serviceWorker.ready");wait(pg,'!!navigator.serviceWorker.controller')
                pg.wait_for_timeout(360);c.set_offline(True);pg.reload();wait(pg,"document.querySelector('#workspace-name').textContent==='UI round-trip'")
                assert pg.locator('#layer-list .pick').count()==7
                pg.locator('#export-btn').click();pg.locator('#out-mode').select_option('png')
                with pg.expect_download() as download:pg.locator('#dialogbody .primary').click()
                with Image.open(download.value.path()) as image: assert image.size==(960,540)
                assert not errors,errors;assert not external,external
                c.close();print(f'OK {width}×{height} {locale}: edit/retime/undo/image/JSON/PNG/offline')
            br.close()
        srv.shutdown();thread.join()

if __name__=='__main__':
    a=argparse.ArgumentParser(description=__doc__);a.add_argument('--chromium',default=os.getenv('CHROMIUM_PATH'));a.add_argument('--screenshots',action='store_true');args=a.parse_args();run(args.chromium,args.screenshots)
