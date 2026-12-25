"""Render and download real Motion PNG/ZIP/WebM files in Chromium.

Usage: python tests/export_browser.py [--chromium /path/to/chromium] [--output artifacts]
With ffprobe on PATH, also verifies video streams and decoded packet counts.
"""
import argparse
import json
import os
import pathlib
import shutil
import struct
import subprocess
import tempfile
import threading
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
MODULES = {f'/src/{name}.mjs' for name in ('export', 'model', 'render', 'templates')}
HARNESS = b"""<!doctype html><meta charset=utf-8><title>Motion export acceptance</title>
<button id=png>Export PNG</button><button id=frames>Export ZIP</button>
<button id=video>Export WebM</button><output id=status>Loading</output>
<script type=module>
import {exportMotion, supportsVideoExport} from '/src/export.mjs';
import {render} from '/src/render.mjs';
import {templates} from '/src/templates.mjs';
const project = templates[0]();
const imageCache = new Map();
const base = {project, render, imageCache, width: 320, height: 180, duration: 1.15, fps: 12, time: .9};
const status = document.querySelector('#status');
const give = async mode => {
  status.value = 'Exporting';
  try {
    let count = -1;
    const r = await exportMotion({...base, mode, onProgress(progress) {
      if (progress.frames < count) throw Error('Progress reversed');
      count = progress.frames;
    }});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(r.blob); a.download = 'motion-test.' + r.extension; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    status.value = 'Downloaded ' + mode + ' ' + count;
  } catch (e) {status.value = 'Error ' + e.name + ' ' + e.code + ' ' + e.message;}
};
for(const mode of ['video','png','frames']) document.getElementById(mode).onclick = () => give(mode);
window.motionExportTest = {supportsVideoExport, exportMotion, base};
status.value = 'Ready';
</script>"""

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == '/':
            body, kind = HARNESS, 'text/html; charset=utf-8'
        elif self.path in MODULES:
            body, kind = (ROOT / self.path[1:]).read_bytes(), 'text/javascript; charset=utf-8'
        else:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def log_message(self, *_):
        pass


def png_dimensions(data):
    assert data[:8] == b'\x89PNG\r\n\x1a\n'
    assert data[12:16] == b'IHDR'
    return struct.unpack('>II', data[16:24])


def inspect_video(path):
    assert path.read_bytes()[:4] == b'\x1aE\xdf\xa3'
    if not shutil.which('ffprobe'):
        print('ffprobe not installed: skipped independent video stream verification.')
        return
    probe = subprocess.run(
        ['ffprobe', '-v', 'error', '-count_frames', '-show_format', '-show_streams', '-show_packets', '-of', 'json', str(path)],
        capture_output=True, check=True, text=True, timeout=30,
    )
    obj = json.loads(probe.stdout)
    assert len(obj['streams']) == 1, obj['streams']
    stream = obj['streams'][0]
    assert stream['codec_type'] == 'video', stream
    assert (stream['width'], stream['height']) == (320, 180)
    frames = int(stream['nb_read_frames'])
    packet_times = [float(p['pts_time']) for p in obj['packets'] if 'pts_time' in p]
    assert frames >= 8 and packet_times[-1] >= .85, (frames, packet_times)
    if obj['format']['tags'].get('encoder') == 'Chrome':
        assert 1.10 <= float(obj['format']['duration']) <= 1.75, obj['format']
    if shutil.which('ffmpeg'):
        decoded = subprocess.run(
            ['ffmpeg', '-v', 'error', '-i', str(path), '-an', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
            capture_output=True, check=True, timeout=30,
        ).stdout
        size = 320 * 180 * 3
        assert len(decoded) % size == 0 and len(decoded) >= size * 8
        frames_raw = [decoded[i:i + size] for i in range(0, len(decoded), size)]
        assert all(any(frame) for frame in frames_raw)
        assert frames_raw[0] != frames_raw[-1], 'Rendered picture did not change'
    print(f'WebM decoded: {stream["codec_name"]}, {frames} frames, {packet_times[-1]:.3f}s last PTS, no audio.')


def run(chromium, output):
    server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f'http://127.0.0.1:{server.server_port}'
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=chromium, args=['--no-sandbox', '--disable-dev-shm-usage'])
            context = browser.new_context(viewport={'width': 390, 'height': 820}, has_touch=True, accept_downloads=True)
            external, errors = [], []
            def restrict(route):
                if not route.request.url.startswith(url + '/'):
                    external.append(route.request.url)
                    route.abort()
                else:
                    route.continue_()
            context.route('http**/*', restrict)
            page = context.new_page()
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.goto(url)
            page.get_by_text('Ready', exact=True).wait_for()
            for mode, ext in (('png', 'png'), ('frames', 'zip')):
                with page.expect_download(timeout=30_000) as download:
                    page.locator('#' + mode).click()
                download.value.save_as(output / f'motion-test.{ext}')
            assert png_dimensions((output / 'motion-test.png').read_bytes()) == (320, 180)
            with zipfile.ZipFile(output / 'motion-test.zip') as archive:
                manifest = json.loads(archive.read('frames.json'))
                assert manifest['frameCount'] == 14 and manifest['fps'] == 12, manifest
                assert archive.testzip() is None
                frames = [n for n in archive.namelist() if n.endswith('.png')]
                assert len(frames) == len(set(frames)) == 14
                data = [archive.read(f) for f in frames]
                assert all(png_dimensions(d) == (320, 180) for d in data)
                assert data[0] != data[-1], 'First and last frames should have visibly different contents'
            assert page.evaluate("""async () => {
                const {exportMotion, base} = window.motionExportTest;
                const c = new AbortController();
                try {await exportMotion({...base, mode:'frames', signal:c.signal,
                    onProgress: p => { if(p.frames === 2) c.abort(); },
                }); return false;} catch(e) {return e.name === 'AbortError';}
            }""")
            if page.evaluate('window.motionExportTest.supportsVideoExport()'):
                assert page.evaluate("""async () => {
                    const {exportMotion, base} = window.motionExportTest;
                    const c = new AbortController();
                    try {await exportMotion({...base, mode:'video', signal:c.signal,
                        onProgress: p => { if(p.frames === 2) c.abort(); },
                    }); return false;} catch(e) {return e.name === 'AbortError';}
                }""")
                with page.expect_download(timeout=30_000) as download:
                    page.locator('#video').click()
                download.value.save_as(output / 'motion-test.webm')
                inspect_video(output / 'motion-test.webm')
            else:
                print('Chromium build has no WebM capture; PNG and ZIP verified.')
                assert page.evaluate("""async () => {
                    const {exportMotion, base} = window.motionExportTest;
                    try {await exportMotion({...base, mode:'video'}); return false;}
                    catch(e) {return e.code === 'video-unavailable';}
                }""")
            assert not external and not errors, (external, errors)
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
    print('Real PNG, ZIP, timeline frames, cancellation and no external network validated.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--chromium', default=os.environ.get('CHROMIUM_PATH'))
    parser.add_argument('--output', type=pathlib.Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
        run(args.chromium, args.output)
    else:
        with tempfile.TemporaryDirectory(prefix='motion-export-') as tmp:
            run(args.chromium, pathlib.Path(tmp))
