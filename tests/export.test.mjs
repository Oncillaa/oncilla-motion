import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXPORT_LIMITS, MotionExportError, createStoredZip, crc32,
  exportMotion, finalizeChromeWebMDuration, supportsVideoExport, validateExportOptions,
} from '../src/export.mjs';

const settings = { mode: 'frames', width: 640, height: 360, duration: 4, fps: 24 };
const is = code => error => error instanceof MotionExportError && error.code === code;

test('frame sampling is bounded and does not add an extra frame at exact end', () => {
  assert.equal(validateExportOptions(settings).frameCount, 96);
  assert.equal(validateExportOptions({ ...settings, duration: 1.1, fps: 24 }).frameCount, 27);
  assert.equal(validateExportOptions({ ...settings, duration: .1, fps: 1 }).frameCount, 1);
  assert.equal(validateExportOptions({ ...settings, mode: 'png', time: 4.2 }).time, 4.2);
});
test('unknown modes, huge and non-finite dimensions are rejected before allocation', () => {
  assert.throws(() => validateExportOptions({ ...settings, mode: 'url' }), is('mode'));
  for (const width of [0, -4, 1.5, 1921, NaN, Infinity, '640']) {
    assert.throws(() => validateExportOptions({ ...settings, width }), is('dimensions'));
  }
  assert.throws(() => validateExportOptions({ ...settings, width: 1920, height: 1920 }), is('dimensions'));
});
test('duration, rate, still timestamp and frame/pixel budgets are enforced', () => {
  for (const duration of [0, .05, 100, '4', Infinity, NaN]) {
    assert.throws(() => validateExportOptions({ ...settings, duration }), is('duration'));
  }
  for (const fps of [0, 5.2, 31, '24', NaN]) {
    assert.throws(() => validateExportOptions({ ...settings, fps }), is('fps'));
  }
  assert.throws(() => validateExportOptions({ ...settings, mode: 'png', time: 15.1 }), is('time'));
  assert.throws(() => validateExportOptions({ ...settings, duration: 15 }), is('frame-budget'));
  assert.throws(() => validateExportOptions({ ...settings, width: 1920, height: 1080 }), is('frame-budget'));
  assert.equal(validateExportOptions({ ...settings, mode: 'video', width: 1920, height: 1080, duration: 15, fps: 30 }).frameCount, 450);
});
test('IEEE ZIP CRC follows the standard check vector', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  assert.equal(crc32(new Uint8Array()), 0);
});
test('deterministic STORE format has correct EOCD and accounting', async () => {
  const files = [
    { name: 'frames.json', bytes: new Uint8Array([9, 8, 7]) },
    { name: 'frame-0001.png', bytes: new Uint8Array([6, 5, 4, 3]) },
  ];
  const first = createStoredZip(files), second = createStoredZip(files);
  assert.equal(first.type, 'application/zip');
  assert.deepEqual(await first.arrayBuffer(), await second.arrayBuffer());
  const z = new DataView(await first.arrayBuffer());
  assert.equal(z.getUint32(0, true), 0x04034b50);
  assert.equal(z.getUint32(14, true), crc32(files[0].bytes));
  assert.equal(z.getUint32(18, true), 3);
  assert.equal(z.getUint32(z.byteLength - 22, true), 0x06054b50);
  assert.equal(z.getUint16(z.byteLength - 12, true), 2);
  assert.equal(z.getUint32(z.getUint32(z.byteLength - 6, true), true), 0x02014b50);
});
test('ZIP writer rejects unsafe names, duplicate entries and invalid byte types', () => {
  for (const name of ['', '../payload', '..', '/root/x', 'a\\b', 'a/b', '\u0000x', 'a'.repeat(65)]) {
    assert.throws(() => createStoredZip([{ name, bytes: new Uint8Array() }]), is('archive'));
  }
  assert.throws(() => createStoredZip([{ name: 'a', bytes: 'text' }]), is('archive'));
  const entry = { name: 'a', bytes: new Uint8Array() };
  assert.throws(() => createStoredZip([entry, entry]), is('archive'));
  assert.throws(() => createStoredZip([]), is('archive'));
  assert.throws(() => createStoredZip([{ name: 'large', bytes: new Uint8Array(EXPORT_LIMITS.maxBytes) }]), is('byte-budget'));
});
test('video feature detection is safe without a DOM; aborted jobs do not allocate', async () => {
  assert.equal(supportsVideoExport(), false);
  await assert.rejects(exportMotion({ ...settings, render() {} }), is('environment'));
  const abort = new AbortController();
  abort.abort();
  let called = false;
  await assert.rejects(exportMotion({ ...settings, signal: abort.signal, render() { called = true; } }), { name: 'AbortError' });
  assert.equal(called, false);
});
test('minimal open-ended Chrome WebM header gains finite duration without rewriting frames', async () => {
  const head = Uint8Array.of(
    0x1a,0x45,0xdf,0xa3,0x80, // Empty EBML header for this unit fixture only.
    0x18,0x53,0x80,0x67,0xff, // Unknown-length Segment.
    0x15,0x49,0xa9,0x66,0x99, // Info, 25 bytes.
    0x2a,0xd7,0xb1,0x83,0x0f,0x42,0x40, // 1 ms timestamp scale.
    0x4d,0x80,0x86,67,104,114,111,109,101, // Muxing app Chrome.
    0x57,0x41,0x86,67,104,114,111,109,101, // Writing app Chrome.
    0x16,0x54,0xae,0x6b,0x80, // Tracks.
  );
  const source = new Blob([head], { type: 'video/webm' });
  const result = await finalizeChromeWebMDuration(source, 1.25);
  const bytes = new Uint8Array(await result.arrayBuffer());
  assert.equal(bytes.length, head.length + 11);
  assert.equal(bytes[14], 0xa4);
  assert.deepEqual(bytes.slice(40, 43), Uint8Array.of(0x44, 0x89, 0x88));
  assert.equal(new DataView(bytes.buffer).getFloat64(43, false), 1250);
  assert.deepEqual(bytes.slice(51), head.slice(40));
  assert.equal(await finalizeChromeWebMDuration(result, 2), result, 'Existing duration is preserved');
  const unrelated = new Blob(['not a recording'], { type: 'video/webm' });
  assert.equal(await finalizeChromeWebMDuration(unrelated, 1), unrelated);
});
