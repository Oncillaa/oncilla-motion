![Oncilla Motion — Oncilla Digital Archive, illustrative cover](docs/brand/cover.jpg)

# Oncilla Motion

**A local-first animation editor for short release films, screenshots and product updates.** Compose a scene, set keyframes and render a silent WebM or a frame-accurate PNG sequence. No sign-in, API key, build step or runtime dependency.

[**Open the studio →**](https://oncillaa.github.io/flagships/motion/) · [Русский](README.ru.md) · [Rendered formats](docs/export.md)

![A four-second release film rendered from the editable Orbital example](docs/preview.gif)

## Make your first clip

1. Open **Orbital / Release film**. Click **Headline** and replace its text in the inspector. Or use **Project → Start a blank project**.
2. Scrub or enter seconds (three decimals). Drag a layer on the canvas or change its position, scale, rotation or opacity. Motion inserts a key at that time. Tap a diamond to select it, drag it sideways to retime it, or use **Move this key** for an exact time.
3. Set the outgoing easing, then press **Play**. A hold key is useful for snapping in a new state instead of drifting toward it.
4. **Export → Render & download** saves a still PNG, a ZIP of PNG frames or a silent WebM when available. **Project → Save JSON** saves the editable source, including images. JSON and a rendered movie are different deliverables.

![Desktop studio with layer stack, orbital canvas, per-layer timeline and inspector](docs/desktop.png)

## What is editable?

| Surface | Tools |
| --- | --- |
| Scene | Blank composition or three original examples; title, duration, background, technical grid, landscape/square/portrait formats. |
| Layers | Multiline text with three styles, rectangles, ellipses, generated wireframe orbits and wave meters, or your own raster images. Reorder, duplicate, hide, delete, rename. |
| Timeline | Independent transform tracks, five outgoing curves, mouse/touch keyframe dragging, exact seconds, optional frame snapping (8/12/24/30 FPS), previous/next frame and key, scrub, play, loop. |
| History | Visible undo/redo buttons restore the project, selected layer and playhead. A completed key drag counts as one edit; cancelling or hitting an occupied time changes nothing. |
| Output | Embedded-source JSON, current-frame PNG, deterministic PNG sequence ZIP with frame manifest, optional silent WebM. |
| Devices | Russian and English UI, responsive desktop studio and touch-friendly stacked controls. On narrow screens the jump links take you directly to the timeline, layers or inspector. |

### Precision Timeline · 1.1

- **Seconds** accepts a local playhead position to the millisecond. **FPS** sets the editing grid and frame navigation; **Snap** optionally aligns pointer gestures to the nearest grid mark. Exact typed values and clicks on existing keys remain unchanged. Editing FPS never changes the independently selected export FPS.
- **‹◆ / ◆›** jump to keys in the selected layer. **← / →** move to the adjacent frame without accumulating rounding drift. Drag a key horizontally with a mouse or touch; a collision leaves both keys unchanged. A vertical swipe on the track can still scroll a phone page.
- **↶ / ↷** undo or redo near the timeline. This works with existing project JSON files; the document format stays at version 1. The editing rate and Snap are optional local browser preferences, not extra document fields.

**Shortcuts** (when not editing a field): Space on the workspace to play/pause, ←/→ for the previous/next frame at the chosen editing FPS, Shift+←/→ for 0.5 s, K to set a key, Ctrl/Cmd+Z for undo and Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y for redo.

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
- Optional browser tests: install Python Playwright, Pillow and its Chromium, then run `python tests/studio_browser.py`, `python tests/precision_browser.py` and `python tests/export_browser.py`. Set `CHROMIUM_PATH` to an existing browser if needed. With ffprobe/ffmpeg available the export suite also inspects and decodes the video. `--artifacts <directory>` on the precision test writes fresh screenshots and a verified frame ZIP without overwriting the original product imagery.

Verified in Chromium at 1440×900, 390×844 and 320×680, including nested hosting, edits, portable project round-trip, image import, undo/redo, a network-disabled reopen and real downloads. Mobile checks use emulated viewports, not physical hardware. The GIF above was made from an actual exported frame sequence; it is a README preview, **not an export option**.

The optional upgrade regression can also be run against the exact earlier 1.0 checkout: `python tests/upgrade_browser.py --previous /path/to/old/source`. It loads a saved project with local raster art and custom keys, upgrades the cached editor without clearing browser storage, then verifies source JSON and an offline PNG download.

[MIT license](LICENSE). All included example art is generated from code in this repository.
