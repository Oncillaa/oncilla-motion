![Oncilla Motion — Oncilla Digital Archive, illustrative cover](docs/brand/cover.jpg)

# Oncilla Motion

**A local-first animation editor for short release films, screenshots and product updates.** Compose a scene, set keyframes and render a silent WebM or a frame-accurate PNG sequence. No sign-in, API key, build step or runtime dependency.

[**Open the studio →**](https://oncillaa.github.io/flagships/motion/) · [Русский](README.ru.md) · [Rendered formats](docs/export.md)

![A four-second release film rendered from the editable Orbital example](docs/preview.gif)

## Make your first clip

1. Open **Orbital / Release film**. Click **Headline** and replace its text in the inspector. Or use **Project → Start a blank project**.
2. Scrub to a different time. Drag a layer on the canvas or change its position, scale, rotation or opacity. Motion inserts a key at that time. A diamond selects an existing key; **Move this key** changes its time.
3. Set the outgoing easing, then press **Play**. A hold key is useful for snapping in a new state instead of drifting toward it.
4. **Export → Render & download** saves a still PNG, a ZIP of PNG frames or a silent WebM when available. **Project → Save JSON** saves the editable source, including images. JSON and a rendered movie are different deliverables.

![Desktop studio with layer stack, orbital canvas, per-layer timeline and inspector](docs/desktop.png)

## What is editable?

| Surface | Tools |
| --- | --- |
| Scene | Blank composition or three original examples; title, duration, background, technical grid, landscape/square/portrait formats. |
| Layers | Multiline text with three styles, rectangles, ellipses, generated wireframe orbits and wave meters, or your own raster images. Reorder, duplicate, hide, delete, rename. |
| Timeline | Independent transform tracks, five outgoing curves, add/remove/retime keys, pointer positioning, scrub, play, loop, undo and redo. |
| Output | Embedded-source JSON, current-frame PNG, deterministic PNG sequence ZIP with frame manifest, optional silent WebM. |
| Devices | Russian and English UI, responsive desktop studio and touch-friendly stacked controls. On narrow screens the jump links take you directly to the timeline, layers or inspector. |

**Shortcuts** (when not editing a field): Space to play/pause, ←/→ to step 1/30 s, Shift+←/→ for 0.5 s, K to set a key, Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z for undo/redo.

<details><summary>Mobile screenshot · Russian interface</summary>

![The real editor in a 390 by 844 Chromium mobile viewport](docs/mobile.png)

</details>

## Run locally

Requires Node.js 22+ for the included server/tests. The published editor itself only needs a modern browser.

```sh
npm start
# http://127.0.0.1:4173
npm test
```

No `npm install` is necessary. A static HTTPS server also works: keep `index.html`, `icon.svg`, `studio.css`, `sw.js` and the six modules in `src/` together. The app supports a nested path such as `/flagships/motion/`. After the first successful load on HTTPS or localhost, the service worker caches the editor for offline reopens. Double-clicking an HTML file is not supported.

## Local data and limits

- The project autosaves to this browser. Download JSON for a durable copy; clearing site data, private browsing or exceeding browser quota can remove or block a save. Quota errors appear in the status bar. Undo/redo is session-local.
- Image imports accept **PNG/JPEG/WebP** selected on this device. The importer checks raster dimensions before decoding; local images are resized and re-encoded as PNG. It rejects animated raster inputs and does not fetch remote URLs or execute imported content. A project may contain at most 64 megapixels of unique decoded image data.
- Scenes run **1–15 seconds**. Up to 24 layers and 200 keys per layer. ZIP output is capped at 240 frames and 120 million source pixels; lower resolution or FPS for large scenes. Full details: [export notes](docs/export.md).
- WebM records **in real time**. Keep the tab visible; a busy encoder may miss frames. Use the PNG ZIP when every frame matters. No audio, MP4, cloud sync, collaboration or AI generation.

## Code & verification

- `src/model.mjs`: versioned format, normalization and easing; `src/templates.mjs`: original scenes.
- `src/render.mjs`: the same Canvas2D renderer for preview and output. Editor outlines are deliberately separate.
- `src/raster.mjs`: local raster intake; `src/export.mjs`: PNG, PNG sequences and feature-detected WebM; `src/app.mjs`: UI, history and persistence.
- `npm test`: model and export tests, including malformed imports, key interpolation, checksums and limits.
- Optional browser tests: install Python Playwright, Pillow and its Chromium, then run `python tests/studio_browser.py` and `python tests/export_browser.py`. Set `CHROMIUM_PATH` to an existing browser if needed. With ffprobe/ffmpeg available the export suite also inspects and decodes the video. `--screenshots` on the studio test regenerates the UI screenshots.

Verified in Chromium at 1440×900, 390×844 and 320×680, including nested hosting, edits, portable project round-trip, image import, undo/redo, a network-disabled reopen and real downloads. Mobile checks use emulated viewports, not physical hardware. The GIF above was made from an actual exported frame sequence; it is a README preview, **not an export option**.

[MIT license](LICENSE). All included example art is generated from code in this repository.
