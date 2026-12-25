/** Local, silent canvas exports. Source images are loaded by the editor's renderer. */
export const EXPORT_LIMITS = Object.freeze({
  maxSide: 1920,
  maxPixels: 2_073_600,
  minDuration: 0.1,
  maxDuration: 15,
  maxFps: 30,
  maxFrameBundleFrames: 240,
  maxFrameBundlePixels: 120_000_000,
  maxBytes: 96 * 1024 * 1024,
});

const WEBM_TYPES = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
const TEXT_ENCODER = new TextEncoder();
const CRC_TABLE = new Uint32Array(256);
for (let index = 0; index < 256; index++) {
  let bits = index;
  for (let bit = 0; bit < 8; bit++) bits = (bits >>> 1) ^ ((bits & 1) ? 0xedb88320 : 0);
  CRC_TABLE[index] = bits;
}

export class MotionExportError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'MotionExportError';
    this.code = code;
  }
}

function fail(code, message) { throw new MotionExportError(code, message); }
function cancelled() { return new DOMException('Export cancelled.', 'AbortError'); }
function checkAbort(signal) { if (signal?.aborted) throw cancelled(); }

function report(callback, frames, total) {
  // A stale progress view should not interrupt an otherwise valid export.
  if (typeof callback === 'function') {
    try { callback({ fraction: frames / total, frames, total }); } catch { /* ignore UI error */ }
  }
}

/** Video availability is intentionally conservative: only actual silent WebM. */
export function videoExportMimeType() {
  if (
    typeof MediaRecorder !== 'function' ||
    typeof MediaRecorder.isTypeSupported !== 'function' ||
    typeof HTMLCanvasElement !== 'function' ||
    typeof HTMLCanvasElement.prototype.captureStream !== 'function'
  ) return null;
  try { return WEBM_TYPES.find(type => MediaRecorder.isTypeSupported(type)) ?? null; }
  catch { return null; }
}

export function supportsVideoExport() { return videoExportMimeType() !== null; }

/** Pure validation for the UI and for check-before-allocation tests. */
export function validateExportOptions(options = {}) {
  const { mode, width, height, duration, fps, time = 0 } = options;
  if (!['video', 'frames', 'png'].includes(mode)) fail('mode', 'Unknown export format.');
  if (!(Number.isInteger(width) && width >= 2 && width <= EXPORT_LIMITS.maxSide) ||
      !(Number.isInteger(height) && height >= 2 && height <= EXPORT_LIMITS.maxSide) ||
      width * height > EXPORT_LIMITS.maxPixels) {
    fail('dimensions', 'Export supports up to 1920 pixels per side and 2,073,600 pixels per frame.');
  }
  if (mode === 'png') {
    if (!Number.isFinite(time) || time < 0 || time > EXPORT_LIMITS.maxDuration) {
      fail('time', 'Choose a valid timeline position.');
    }
    return { mode, width, height, time, duration: 0, fps: 0, frameCount: 1 };
  }
  if (!Number.isFinite(duration) || duration < EXPORT_LIMITS.minDuration || duration > EXPORT_LIMITS.maxDuration) {
    fail('duration', 'Choose an export duration between 0.1 and 15 seconds.');
  }
  if (!Number.isInteger(fps) || fps < 1 || fps > EXPORT_LIMITS.maxFps) {
    fail('fps', 'Choose a frame rate from 1 to 30 FPS.');
  }
  // Export samples are at i / fps, strictly before the chosen end time.
  const frameCount = Math.max(1, Math.ceil(duration * fps - 1e-8));
  if (mode === 'frames' && (frameCount > EXPORT_LIMITS.maxFrameBundleFrames ||
      width * height * frameCount > EXPORT_LIMITS.maxFrameBundlePixels)) {
    fail('frame-budget', 'The PNG sequence is too large. Lower the resolution, FPS, or duration.');
  }
  return { mode, width, height, duration, fps, frameCount, time: 0 };
}

export function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ bytes[i]) & 255];
  return (crc ^ 0xffffffff) >>> 0;
}

/** Classic ZIP STORE archive builder. Only plain ASCII file names are allowed. */
export function createStoredZip(entries) {
  if (!Array.isArray(entries) || entries.length < 1 || entries.length > EXPORT_LIMITS.maxFrameBundleFrames + 1) {
    fail('archive', 'Invalid frame archive.');
  }
  const files = [];
  const directory = [];
  const seen = new Set();
  let offset = 0;
  let directorySize = 0;
  for (const entry of entries) {
    const { name, bytes } = entry ?? {};
    if (typeof name !== 'string' || name.length > 64 || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(name) ||
        seen.has(name) || !(bytes instanceof Uint8Array)) fail('archive', 'Invalid frame archive entry.');
    seen.add(name);
    const nameBytes = TEXT_ENCODER.encode(name);
    if (offset + 30 + nameBytes.length + bytes.length > EXPORT_LIMITS.maxBytes) {
      fail('byte-budget', 'The export exceeds 96 MiB. Lower the resolution, FPS, or duration.');
    }
    const crc = crc32(bytes);
    const local = new Uint8Array(30 + nameBytes.length);
    const h = new DataView(local.buffer);
    h.setUint32(0, 0x04034b50, true);
    h.setUint16(4, 20, true);
    h.setUint16(12, 0x0021, true); // 1980-01-01. No current time in the archive.
    h.setUint32(14, crc, true);
    h.setUint32(18, bytes.length, true);
    h.setUint32(22, bytes.length, true);
    h.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);

    const central = new Uint8Array(46 + nameBytes.length);
    const c = new DataView(central.buffer);
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(14, 0x0021, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, bytes.length, true);
    c.setUint32(24, bytes.length, true);
    c.setUint16(28, nameBytes.length, true);
    c.setUint32(42, offset, true);
    central.set(nameBytes, 46);

    files.push(local, bytes);
    directory.push(central);
    offset += local.length + bytes.length;
    directorySize += central.length;
  }
  if (offset + directorySize + 22 > EXPORT_LIMITS.maxBytes) {
    fail('byte-budget', 'The export exceeds 96 MiB. Lower the resolution, FPS, or duration.');
  }
  const end = new Uint8Array(22);
  const view = new DataView(end.buffer);
  view.setUint32(0, 0x06054b50, true);
  view.setUint16(8, entries.length, true);
  view.setUint16(10, entries.length, true);
  view.setUint32(12, directorySize, true);
  view.setUint32(16, offset, true);
  return new Blob([...files, ...directory, end], { type: 'application/zip' });
}

function withTimeout(promise, signal, ms, message) {
  return new Promise((resolve, reject) => {
    let timer;
    function cleanup() {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
    function finish(fn, value) { cleanup(); fn(value); }
    function abort() { finish(reject, cancelled()); }
    // Wire even if already aborted, so late producer rejections are handled.
    Promise.resolve(promise).then(
      result => finish(resolve, result), error => finish(reject, error),
    );
    if (signal?.aborted) { abort(); return; }
    signal?.addEventListener('abort', abort, { once: true });
    timer = setTimeout(() => finish(reject, new MotionExportError('timeout', message)), ms);
  });
}

function sleep(ms, signal) {
  checkAbort(signal);
  return new Promise((resolve, reject) => {
    function cleanup() {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
    function abort() { cleanup(); reject(cancelled()); }
    const timer = setTimeout(() => { cleanup(); resolve(); }, Math.max(0, ms));
    signal?.addEventListener('abort', abort, { once: true });
  });
}

async function pngBlob(canvas, signal) {
  checkAbort(signal);
  const result = await withTimeout(
    new Promise((resolve, reject) => {
      try { canvas.toBlob(resolve, 'image/png'); }
      catch { reject(new MotionExportError('render', 'The canvas could not be encoded as PNG.')); }
    }),
    signal, 10_000, 'PNG encoding took too long.',
  );
  if (!result || result.type !== 'image/png' || result.size < 8) {
    fail('render', 'The canvas could not be encoded as PNG.');
  }
  if (result.size > EXPORT_LIMITS.maxBytes) {
    fail('byte-budget', 'The export exceeds 96 MiB. Lower the resolution, FPS, or duration.');
  }
  return result;
}

async function frameBundle(canvas, settings, draw, signal, onProgress) {
  const { width, height, fps, frameCount, duration } = settings;
  const entries = [{
    name: 'frames.json',
    bytes: TEXT_ENCODER.encode(JSON.stringify({
      version: 1, format: 'png', width, height, fps, frameCount, duration,
      startingIndex: 1, filePattern: 'frame-%04d.png', timeBase: 'frame-index / fps (zero-based)',
    }, null, 2) + '\n'),
  }];
  let size = entries[0].bytes.length;
  for (let i = 0; i < frameCount; i++) {
    checkAbort(signal);
    draw(i / fps);
    const blob = await pngBlob(canvas, signal);
    size += blob.size + 126;
    if (size > EXPORT_LIMITS.maxBytes) {
      fail('byte-budget', 'The export exceeds 96 MiB. Lower the resolution, FPS, or duration.');
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    checkAbort(signal);
    entries.push({ name: 'frame-' + String(i + 1).padStart(4, '0') + '.png', bytes });
    report(onProgress, i + 1, frameCount);
  }
  checkAbort(signal);
  return createStoredZip(entries);
}

function ebmlVint(bytes, at, size = true) {
  const first = bytes[at];
  if (!first) return null;
  let marker = 0x80;
  let width = 1;
  while (!(first & marker)) { marker >>>= 1; width++; }
  if (width > (size ? 8 : 4) || at + width > bytes.length) return null;
  let value = size ? first & (marker - 1) : first;
  let unknown = size && value === marker - 1;
  for (let i = 1; i < width; i++) {
    value = value * 256 + bytes[at + i];
    unknown &&= bytes[at + i] === 255;
  }
  if (!unknown && !Number.isSafeInteger(value)) return null;
  return { value, width, unknown };
}

/**
 * Chromium streams a WebM with an open-ended Segment and no duration.
 * The simple Chrome Info header has no seek table, checksum, or offsets;
 * add Duration only in that exact layout. Other muxers/headers are untouched.
 * Reading at most 4 KiB and splicing the Blob avoids copying the video.
 */
export async function finalizeChromeWebMDuration(blob, seconds) {
  if (!(blob instanceof Blob) || !Number.isFinite(seconds) || seconds <= 0 ||
      seconds > EXPORT_LIMITS.maxDuration + 2) return blob;
  const bytes = new Uint8Array(await blob.slice(0, 4096).arrayBuffer());
  const id = ebmlVint(bytes, 0, false);
  if (id?.value !== 0x1a45dfa3) return blob;
  const header = ebmlVint(bytes, id.width);
  if (!header || header.unknown) return blob;
  const segmentAt = id.width + header.width + header.value;
  const segmentId = ebmlVint(bytes, segmentAt, false);
  if (segmentId?.value !== 0x18538067) return blob;
  const segment = ebmlVint(bytes, segmentAt + segmentId.width);
  if (!segment?.unknown) return blob;
  const infoAt = segmentAt + segmentId.width + segment.width;
  const infoId = ebmlVint(bytes, infoAt, false);
  if (infoId?.value !== 0x1549a966) return blob;
  const infoSizeAt = infoAt + infoId.width;
  const infoSize = ebmlVint(bytes, infoSizeAt);
  if (!infoSize || infoSize.unknown || infoSize.width !== 1 || infoSize.value > 115) return blob;
  const infoStart = infoSizeAt + infoSize.width, infoEnd = infoStart + infoSize.value;
  if (infoEnd > bytes.length || ebmlVint(bytes, infoEnd, false)?.value !== 0x1654ae6b) return blob;
  const children = new Set();
  let scale = 1_000_000;
  for (let cursor = infoStart; cursor < infoEnd;) {
    const child = ebmlVint(bytes, cursor, false);
    if (!child || children.has(child.value)) return blob;
    const size = ebmlVint(bytes, cursor + child.width);
    if (!size || size.unknown) return blob;
    const start = cursor + child.width + size.width, end = start + size.value;
    if (end > infoEnd) return blob;
    const payload = bytes.subarray(start, end);
    if (child.value === 0x2ad7b1) {
      if (payload.length < 1 || payload.length > 4) return blob;
      scale = payload.reduce((result, byte) => result * 256 + byte, 0);
      if (scale === 0) return blob;
    } else if (child.value === 0x4d80 || child.value === 0x5741) {
      if (payload.length !== 6 || new TextDecoder().decode(payload) !== 'Chrome') return blob;
    } else return blob;
    children.add(child.value);
    cursor = end;
  }
  if (!children.has(0x4d80) || !children.has(0x5741)) return blob;
  const elem = new Uint8Array(11);
  elem.set([0x44, 0x89, 0x88]); // Duration ID; float64 payload size.
  new DataView(elem.buffer).setFloat64(3, seconds * 1_000_000_000 / scale, false);
  return new Blob([
    blob.slice(0, infoSizeAt), Uint8Array.of(0x80 | (infoSize.value + elem.length)),
    blob.slice(infoStart, infoEnd), elem, blob.slice(infoEnd),
  ], { type: blob.type });
}

async function recordVideo(canvas, settings, draw, signal, onProgress) {
  if (!supportsVideoExport()) {
    fail('video-unavailable', 'Silent WebM export is unavailable in this browser. Download PNG frames instead.');
  }
  const { fps, frameCount, duration } = settings;
  let stream;
  let recorder;
  try {
    stream = canvas.captureStream(fps);
    if (stream.getVideoTracks().length !== 1 || stream.getAudioTracks().length !== 0) {
      fail('video-unavailable', 'A silent video track could not be created.');
    }
    const track = stream.getVideoTracks()[0];
    for (const mimeType of WEBM_TYPES) {
      if (!MediaRecorder.isTypeSupported(mimeType)) continue;
      try {
        recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 5_000_000 });
        break;
      } catch { /* try a simpler supported codec */ }
    }
    if (!recorder) fail('video-unavailable', 'The browser could not start a WebM encoder.');
    const chunks = [];
    let totalBytes = 0;
    let failure;
    let startResolve;
    let stopResolve;
    const started = new Promise(resolve => { startResolve = resolve; });
    const stopped = new Promise(resolve => { stopResolve = resolve; });
    recorder.addEventListener('start', startResolve, { once: true });
    recorder.addEventListener('stop', stopResolve, { once: true });
    recorder.addEventListener('dataavailable', event => {
      if (!event.data?.size || failure) return;
      totalBytes += event.data.size;
      if (totalBytes > EXPORT_LIMITS.maxBytes) {
        failure = new MotionExportError('byte-budget', 'The video exceeds 96 MiB. Lower its duration or resolution.');
        if (recorder.state === 'recording') recorder.stop();
        return;
      }
      chunks.push(event.data);
    });
    recorder.addEventListener('error', () => {
      failure = new MotionExportError('recording', 'The WebM encoder stopped unexpectedly. Try downloading PNG frames.');
      startResolve();
      stopResolve();
    }, { once: true });
    const check = () => {
      checkAbort(signal);
      if (failure) throw failure;
    };
    check();
    draw(0);
    recorder.start(250);
    // Redraw after start; some browsers capture only canvas paints made after subscription.
    draw(0);
    if (typeof track.requestFrame === 'function') track.requestFrame();
    await withTimeout(started, signal, 5_000, 'The WebM encoder did not start. Try PNG frames.');
    check();
    const beginning = performance.now();
    report(onProgress, 1, frameCount);
    for (let i = 1; i < frameCount; i++) {
      const expected = beginning + i * 1_000 / fps;
      await sleep(expected - performance.now(), signal);
      check();
      if (performance.now() - expected > 750) {
        fail('recording-slow', 'The video recording was interrupted or the tab was backgrounded. Try again or use PNG frames.');
      }
      draw(i / fps);
      if (typeof track.requestFrame === 'function') track.requestFrame();
      // Leave the encoder time to finalize after the last submission.
      if (i + 1 < frameCount) report(onProgress, i + 1, frameCount);
    }
    await sleep(Math.max(32, beginning + duration * 1_000 - performance.now()), signal);
    check();
    if (recorder.state !== 'recording') fail('recording', 'The WebM encoder stopped unexpectedly.');
    const observedDuration = Math.max(duration, (performance.now() - beginning) / 1000);
    recorder.stop();
    await withTimeout(stopped, signal, 5_000, 'The WebM encoder did not finish. Try PNG frames.');
    check();
    if (totalBytes < 64 || !chunks.length) fail('recording-empty', 'The browser returned no playable video. Try PNG frames.');
    const blob = new Blob(chunks, { type: 'video/webm' });
    // Guard against unexpected codec fallback or a non-WebM container.
    const header = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
    if (header.length !== 4 || header[0] !== 0x1a || header[1] !== 0x45 || header[2] !== 0xdf || header[3] !== 0xa3) {
      fail('recording-format', 'The browser did not produce WebM. Try PNG frames.');
    }
    return await finalizeChromeWebMDuration(blob, observedDuration);
  } catch (error) {
    if (error?.name === 'AbortError' || error instanceof MotionExportError) throw error;
    throw new MotionExportError('recording', 'The WebM encoder failed. Try downloading PNG frames.');
  } finally {
    if (recorder?.state && recorder.state !== 'inactive') {
      try { recorder.stop(); } catch { /* already stopped */ }
    }
    for (const track of stream?.getTracks() ?? []) track.stop();
  }
}

/**
 * Export a still PNG, a silent WebM, or a ZIP of deterministic PNG frames.
 * Rendering, project state, and image cache come from the caller. No I/O
 * other than encoding; the editor decides when and how to download.
 */
export async function exportMotion(options = {}) {
  const { project, render, imageCache, signal, onProgress } = options;
  checkAbort(signal);
  const settings = validateExportOptions(options);
  if (typeof render !== 'function') fail('render', 'A canvas renderer is required.');
  if (typeof document !== 'object') fail('environment', 'A browser canvas is required.');
  const canvas = document.createElement('canvas');
  canvas.width = settings.width;
  canvas.height = settings.height;
  const context = canvas.getContext('2d', { alpha: settings.mode !== 'video' });
  if (!context) fail('environment', 'The browser could not create the export canvas.');
  const draw = seconds => {
    context.save();
    try {
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, settings.width, settings.height);
      const result = render(context, project, seconds, imageCache);
      if (result && typeof result.then === 'function') {
        fail('render', 'Export needs a synchronous canvas renderer.');
      }
    } catch (error) {
      if (error instanceof MotionExportError) throw error;
      throw new MotionExportError('render', 'A scene frame could not be drawn.');
    } finally { context.restore(); }
  };
  report(onProgress, 0, settings.frameCount);
  try {
    let blob, extension;
    if (settings.mode === 'png') {
      draw(settings.time);
      blob = await pngBlob(canvas, signal);
      extension = 'png';
    } else if (settings.mode === 'frames') {
      blob = await frameBundle(canvas, settings, draw, signal, onProgress);
      extension = 'zip';
    } else {
      blob = await recordVideo(canvas, settings, draw, signal, onProgress);
      extension = 'webm';
    }
    checkAbort(signal);
    report(onProgress, settings.frameCount, settings.frameCount);
    return { blob, extension, mimeType: blob.type, frameCount: settings.frameCount };
  } finally {
    // Drop the detached canvas backing store as soon as the encoder is done.
    canvas.width = 1;
    canvas.height = 1;
  }
}
