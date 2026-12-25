# Rendered exports / Экспорт кадров

## English

Choose **PNG** to save the current timeline position, **PNG sequence** for all sampled frames in a ZIP, or **WebM** for a silent animation. The same renderer draws the editor preview and export. The file is generated in the current browser tab. It does not go to an external server; imported raster images are read from the editor's local image cache.

**WebM** records a canvas video track in real time. There is no audio track. Leave the tab in the foreground until export finishes. If the browser lacks a compatible WebM encoder, choose a PNG sequence instead. Video recording can skip frames on a busy device; the PNG sequence is the frame-accurate format. Chrome's simple streaming WebM header is given a finite duration; other muxers are left intact.

**PNG sequence** contains `frames.json`, then numbered files beginning at `frame-0001.png`. Read the intended FPS from the manifest when importing into a video editor. Frame #1 samples 0 seconds, frame #2 samples 1 / FPS, and so on. The ZIP stores PNG files without recompressing them and records a CRC for each file.

Limits: 1920 pixels per side, 2,073,600 pixels per frame, 15 seconds, 30 FPS, and 96 MiB of output. The sequence also limits work to 240 frames and 120 million total source pixels. Lower the output resolution or FPS if a sequence exceeds the limit. Cancellation stops encoding and does not download a partial file.

### Verification

```sh
node --test tests/export.test.mjs
python -m pip install playwright
python -m playwright install chromium
python tests/export_browser.py
```

Set `CHROMIUM_PATH` (or pass `--chromium`) to reuse an installed Chromium. The browser test uses the real editor renderer and verifies actual downloads, ZIP CRC, changing frame content, and cancellation. With `ffprobe` and `ffmpeg` available, it also verifies and decodes the silent WebM. Physical mobile Safari/Android devices were not tested.

`preview.gif` was built from the editor's Orbital template through **Export → PNG sequence → 540 px → 24 FPS** in Chromium. The source ZIP held 96 valid 540 × 304 PNG frames. The 4-second README preview samples that export at 10 FPS with an 80-color palette. It is an actual render, not an editor mockup.

## Русский

**PNG** сохраняет кадр в текущей позиции таймлайна. **Кадры PNG** упаковывает последовательность в ZIP. **WebM** записывает анимацию без звука. Превью и экспорт используют один рендерер. Файлы обрабатываются в текущей вкладке, без отправки на сервер.

Запись **WebM** идёт в реальном времени. Не сворачивайте и не переключайте вкладку до окончания экспорта. Если браузер не умеет записывать WebM или устройство пропускает кадры, используйте последовательность PNG. У видео нет аудиодорожки.

В ZIP лежат `frames.json` с частотой кадров и файлы `frame-0001.png`, `frame-0002.png` и т. д. При импорте в видеоредактор укажите FPS из манифеста. Первый кадр соответствует 0 секундам, следующий — 1 / FPS.

Пределы: 1920 пикселей по стороне, 2 073 600 пикселей на кадр, 15 секунд, 30 FPS, 96 МиБ на результат. Для ZIP действует ещё максимум 240 кадров и 120 млн пикселей суммарно. Если экспорт не помещается, уменьшите разрешение или FPS. При отмене неполный файл не скачивается.
