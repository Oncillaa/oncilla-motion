"""Full Precision Timeline UI test, including real mouse and touch gestures.

Usage: python tests/precision_browser.py --chromium /path/to/chromium [--artifacts path]
No account, network service or physical phone is needed.
"""
from __future__ import annotations

import argparse
import io
import json
import os
import tempfile
import threading
import time
import zipfile
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_): pass

def wait(page,expression):
    until=time.monotonic()+7
    while time.monotonic()<until:
        if page.evaluate(expression): return
        page.wait_for_timeout(40)
    raise AssertionError(expression)

def times(page, layer='title'):
    return page.locator(f'.marker[data-key-layer="{layer}"]').evaluate_all(
        'markers => markers.map(m => Number(m.dataset.keyTime))')

def selected(page):
    return page.locator('#layer-list .pick[aria-pressed="true"]').get_attribute('data-layer')

def at(page, value):
    expect(page.locator('#scrub')).to_have_value(str(value))
    expect(page.locator('#playhead-input')).to_have_value(str(value))

def stored(page):
    return page.evaluate("JSON.parse(localStorage.getItem('om-1-project'))")

def saved_times(page):
    return [k['time'] for k in next(l for l in stored(page)['layers'] if l['id']=='title')['keys']]

def change_time(page, value):
    f = page.locator('#playhead-input')
    f.fill(str(value)); f.press('Enter'); f.press('Tab')
    at(page, value)

def drag_marker(page, layer, source, target, touch_session=None, cancel=False, before_end=None):
    locator = page.locator(f'.marker[data-key-layer="{layer}"][data-key-time="{source}"]')
    locator.scroll_into_view_if_needed()
    marker = locator.bounding_box()
    track = locator.locator('..').bounding_box()
    assert marker and track
    x = marker['x'] + marker['width'] / 2
    y = marker['y'] + marker['height'] / 2
    duration = float(page.locator('#scrub').get_attribute('max'))
    delta = (target - source) / duration * track['width']
    if touch_session:
        def touch(kind, dx=None):
            points = [] if dx is None else [{'x':x+dx,'y':y,'id':0}]
            touch_session.send('Input.dispatchTouchEvent', {'type':kind, 'touchPoints':points})
        touch('touchStart',0)
        for step in range(1,7): touch('touchMove',delta*step/6)
        if before_end: before_end()
        touch('touchCancel' if cancel else 'touchEnd')
    else:
        page.mouse.move(x, y); page.mouse.down()
        page.mouse.move(x+delta,y,steps=6)
        if before_end: before_end()
        if cancel:
            # Interrupt capture independently of pointerup (the touch branch
            # uses Chromium's real touchCancel event).
            page.evaluate("document.querySelector('.marker.dragging').dispatchEvent(new PointerEvent('pointercancel',{bubbles:true,pointerId:1}))")
        page.mouse.up()

def export_zip(page, output=None):
    page.locator('#export-btn').click()
    page.locator('#out-mode').select_option('frames')
    page.locator('#out-res').select_option('540')
    page.locator('#out-fps').select_option('8')
    with page.expect_download(timeout=30000) as dl:
        page.locator('#dialogbody .primary').click()
    p=Path(dl.value.path())
    with zipfile.ZipFile(p) as z:
        m=json.loads(z.read('frames.json'))
        assert m['frameCount']==32 and m['fps']==8,m
        frames=[n for n in z.namelist() if n.endswith('.png')]
        assert len(frames)==32 and z.testzip() is None
        data=[z.read(frames[i]) for i in [0,12,16,31]]
        for png in data:
            with Image.open(io.BytesIO(png)) as image: assert image.size==(540,304)
        assert data[0]!=data[1]
    if output: dl.value.save_as(output)
    page.locator('#dialog .dlghead button').click()

def run(chromium, artifacts):
    server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(ROOT)))
    thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
    url=f'http://127.0.0.1:{server.server_port}/'
    try:
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=chromium,args=['--no-sandbox','--disable-dev-shm-usage'])
            for width,height,locale in [(1440,900,'en'),(390,844,'ru'),(320,680,'en')]:
                mobile=width<500
                c=browser.new_context(viewport={'width':width,'height':height},locale=locale,has_touch=mobile,accept_downloads=True)
                page=c.new_page();page.set_default_timeout(7000)
                errors=[];external=[]
                page.on('pageerror',lambda e: errors.append(str(e)))
                page.on('request',lambda r:external.append(r.url) if r.url.startswith(('http://','https://')) and not r.url.startswith(url) else None)
                page.goto(url);expect(page.locator('#layer-text')).to_be_visible()
                assert page.evaluate('document.documentElement.scrollWidth===innerWidth')
                assert selected(page)=='title' and times(page)==[0,.9,4]
                expect(page.locator('#undo-btn')).to_be_disabled()
                expect(page.locator('#redo-btn')).to_be_disabled()
                expect(page.locator('#grid-snap')).to_have_attribute('aria-pressed','false')
                # Exact input is independent of snapping and export rate.
                page.locator('#grid-fps').select_option('24')
                page.locator('#grid-snap').click()
                change_time(page,1.234)
                page.locator('#prev-key').click();at(page,.9)
                expect(page.locator('#ease')).to_have_value('smooth')
                page.locator('#next-key').click();at(page,4)
                expect(page.locator('#next-key')).to_be_disabled()
                page.locator('#prev-frame').click();at(page,3.958)
                page.locator('#next-frame').click();at(page,4)
                page.locator('#rewind').click();at(page,0)
                # No rounded-step accumulation after 24 steps, even on focusable controls.
                for i in range(24): page.locator('#next-frame').click()
                at(page,1)
                # CSS and input controls stay usable without horizontal overflow.
                assert page.evaluate('document.documentElement.scrollWidth===innerWidth')
                for control in ['#playhead-input','#grid-fps','#grid-snap','#prev-frame','#next-frame','#undo-btn','#redo-btn']:
                    r=page.locator(control).bounding_box();assert r and r['width']>0 and r['height']>=26,control
                    if mobile: assert r['height']>=35,(control,r)
                original=stored(page)
                old_title=next(l for l in original['layers'] if l['id']=='title')
                touch=c.new_cdp_session(page) if mobile else None
                def no_early_write():
                    # Wait longer than the autosave delay while dragging.
                    page.wait_for_timeout(360)
                    assert saved_times(page)==[0,.9,4]
                drag_marker(page,'title',.9,1.5,touch,before_end=no_early_write)
                expect(page.locator('.marker[data-key-layer="title"][data-key-time="1.5"]')).to_be_attached()
                assert times(page)==[0,1.5,4]
                at(page,1.5)
                wait(page,"JSON.parse(localStorage.getItem('om-1-project')).layers.find(l=>l.id==='title').keys[1].time===1.5")
                new_title=next(l for l in stored(page)['layers'] if l['id']=='title')
                assert new_title['keys'][1]=={**old_title['keys'][1],'time':1.5}
                assert stored(page)=={**original,'layers':[new_title if l['id']=='title' else l for l in original['layers']]}
                # One committed gesture means one undo, with the original cursor and layer.
                page.locator('#undo-btn').click();expect(page.locator('.marker[data-key-layer="title"][data-key-time="0.9"]')).to_be_attached();at(page,.9)
                assert selected(page)=='title';expect(page.locator('#undo-btn')).to_be_disabled()
                page.locator('#redo-btn').click();expect(page.locator('.marker[data-key-layer="title"][data-key-time="1.5"]')).to_be_attached();at(page,1.5)
                # Occupied target: no key is overwritten and no extra undo is created.
                drag_marker(page,'title',1.5,4,touch)
                assert times(page)==[0,1.5,4];at(page,1.5)
                expect(page.locator('#toast')).to_have_class('show')
                # Cancelled pointer/touch must not change any key in the document.
                drag_marker(page,'title',1.5,2,touch,cancel=True)
                assert times(page)==[0,1.5,4]
                if mobile:
                    # A vertical swipe on a marker must scroll the viewport,
                    # not create an edit or move a key.
                    marker=page.locator('.marker[data-key-layer="title"][data-key-time="1.5"]')
                    marker.scroll_into_view_if_needed();rect=marker.bounding_box()
                    x=rect['x']+rect['width']/2;y=rect['y']+rect['height']/2
                    scroll_before=page.evaluate('scrollY')
                    touch.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y,'id':0}]})
                    for i in range(1,9):
                        touch.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x,'y':y-10*i,'id':0}]})
                    touch.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
                    wait(page,f'scrollY>{scroll_before+10}')
                    assert times(page)==[0,1.5,4]
                # Shortcut works while a transport/timeline button has focus.
                page.locator('#grid-snap').focus();page.keyboard.press('Control+z')
                expect(page.locator('.marker[data-key-layer="title"][data-key-time="0.9"]')).to_be_attached();at(page,.9)
                expect(page.locator('#undo-btn')).to_be_disabled()
                page.locator('#grid-snap').focus();page.keyboard.press('Control+y')
                expect(page.locator('.marker[data-key-layer="title"][data-key-time="1.5"]')).to_be_attached();at(page,1.5)
                # Millisecond retime in the inspector is still possible with grid enabled.
                f=page.locator('#key-time');f.fill('1.371');f.press('Tab');at(page,1.371)
                assert times(page)==[0,1.371,4]
                # Editor FPS is an interface preference only, never persisted in source format or used to silently alter output FPS.
                export_zip(page,artifacts/'precision-export-8fps.zip' if artifacts and width==1440 else None)
                wait(page,"JSON.parse(localStorage.getItem('om-1-project')).layers.find(l=>l.id==='title').keys[1].time===1.371")
                assert stored(page)['format']=='oncilla-motion' and stored(page)['version']==1
                assert set(stored(page))==set(original)
                if artifacts and width in [1440,390]:
                    wait(page,"!document.querySelector('#toast').classList.contains('show')")
                    if width==1440:page.evaluate('scrollTo(0,0)')
                    else:page.locator('#timeline').scroll_into_view_if_needed()
                    page.screenshot(path=str(artifacts/f'precision-ui-{width}.png'),full_page=width==1440)
                # New cache revision reopens the existing project plus optional timeline preferences offline.
                page.evaluate('navigator.serviceWorker.ready');wait(page,'!!navigator.serviceWorker.controller')
                c.set_offline(True);page.reload();expect(page.locator('#layer-list .pick')).to_have_count(6)
                expect(page.locator('.marker[data-key-layer="title"][data-key-time="1.371"]')).to_be_attached()
                expect(page.locator('#grid-fps')).to_have_value('24')
                expect(page.locator('#grid-snap')).to_have_attribute('aria-pressed','true')
                assert not errors,errors;assert not external,external
                print(f'OK {width}×{height} {locale}: exact/frame/key navigation, {"native touch" if mobile else "mouse"} retime, atomic save/cancel/collision, history, real 32-PNG ZIP, offline')
                c.close()
            browser.close()
    finally:
        server.shutdown();thread.join();server.server_close()

if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--chromium',default=os.getenv('CHROMIUM_PATH'))
    ap.add_argument('--artifacts',type=Path)
    args=ap.parse_args()
    if args.artifacts: args.artifacts.mkdir(parents=True,exist_ok=True)
    run(args.chromium,args.artifacts)
