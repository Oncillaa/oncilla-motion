export const VERSION = 1,
  LIMIT = 24,
  TYPES = ["text", "rect", "ellipse", "orbit", "meter", "image"],
  EASINGS = ["linear", "smooth", "in", "out", "hold"],
  FONTS = ["display", "mono", "sans"],
  EDIT_RATES = [8, 12, 24, 30];
export const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
export const round = (n) => Math.round(n * 1000) / 1000;
const KEY_EPSILON = 0.00051;
export const editRate = (rate) => EDIT_RATES.includes(rate) ? rate : 30;
// Frame boundaries are calculated from integer frame numbers, never by
// repeatedly adding rounded seconds. The duration remains reachable even
// when the last partial frame ends between grid marks.
export function snapTime(time, duration, rate) {
  const fps = editRate(rate);
  const t = clamp(time, 0, duration);
  const frame = clamp(round(Math.round(t * fps) / fps), 0, duration);
  return round(Math.abs(duration - t) < Math.abs(frame - t) ? duration : frame);
}
export function stepTime(time, duration, rate, direction) {
  const fps = editRate(rate);
  const t = clamp(time, 0, duration);
  const frame = direction < 0
    ? Math.ceil((t - KEY_EPSILON) * fps) - 1
    : Math.floor((t + KEY_EPSILON) * fps) + 1;
  return round(clamp(frame / fps, 0, duration));
}
export function neighborKey(layer, time, direction) {
  if (!layer) return null;
  const keys = layer.keys;
  if (direction < 0)
    return keys.findLast((k) => k.time < time - KEY_EPSILON) ?? null;
  return keys.find((k) => k.time > time + KEY_EPSILON) ?? null;
}
const f = (v, lo, hi, d) =>
  typeof v === "number" && Number.isFinite(v) ? clamp(v, lo, hi) : d;
const str = (v, max, d = "") => (typeof v === "string" ? v.slice(0, max) : d);
const validColor = (v, fallback) => (/^#[0-9a-f]{6}$/i.test(v) ? v : fallback);
export const pose = (x = 0, y = 0, scale = 1, rotation = 0, opacity = 1) => ({
  x,
  y,
  scale,
  rotation,
  opacity,
});
export const uid = () =>
  globalThis.crypto?.randomUUID?.() ??
  "l" + Math.random().toString(36).slice(2);
export function createLayer(type = "text", name = "Layer", x = 480, y = 270) {
  return {
    id: uid(),
    name,
    type,
    visible: true,
    text: type === "text" ? "Your title" : "",
    color: "#a9c7ff",
    font: "display",
    size: 64,
    width: 260,
    height: 130,
    keys: [{ time: 0, ease: "smooth", ...pose(x, y) }],
  };
}
export function normalize(raw) {
  if (
    !raw ||
    typeof raw !== "object" ||
    raw.format !== "oncilla-motion" ||
    raw.version !== VERSION ||
    !Array.isArray(raw.layers) ||
    raw.layers.length > LIMIT
  )
    throw Error("Invalid project / Неверный формат проекта");
  if (
    !Number.isInteger(raw.width) ||
    !Number.isInteger(raw.height) ||
    raw.width < 64 ||
    raw.height < 64 ||
    raw.width > 1920 ||
    raw.height > 1920 ||
    !Number.isFinite(raw.duration) ||
    raw.duration < 1 ||
    raw.duration > 15
  )
    throw Error(
      "Invalid dimensions or duration / Неверный размер или длительность",
    );
  const out = {
      format: "oncilla-motion",
      version: VERSION,
      name: str(raw.name, 80, "Untitled"),
      width: raw.width,
      height: raw.height,
      duration: round(raw.duration),
      background: validColor(raw.background, "#101c31"),
      grid: raw.grid === true,
      layers: [],
    },
    ids = new Set();
  let dataSize = 0;
  for (const l of raw.layers) {
    if (
      !l ||
      !TYPES.includes(l.type) ||
      !Array.isArray(l.keys) ||
      !l.keys.length ||
      l.keys.length > 200 ||
      typeof l.id !== "string" ||
      !/^[-a-zA-Z0-9_]{1,80}$/.test(l.id) ||
      ids.has(l.id)
    )
      throw Error("Invalid layers or keyframes / Неверные слои или ключи");
    ids.add(l.id);
    const keys = [];
    const times = new Set();
    for (const k of l.keys) {
      if (
        !k ||
        !Number.isFinite(k.time) ||
        k.time < 0 ||
        k.time > out.duration ||
        ["x", "y", "rotation", "scale", "opacity"].some(
          (p) => !Number.isFinite(k[p]),
        )
      )
        throw Error("Invalid keyframe / Неверный ключ");
      const time = round(k.time);
      if (times.has(time)) throw Error("Duplicate keyframe / Ключи совпадают");
      times.add(time);
      keys.push({
        time,
        ...pose(
          f(k.x, -6000, 6000, 0),
          f(k.y, -6000, 6000, 0),
          f(k.scale, 0.05, 12, 1),
          f(k.rotation, -1080, 1080, 0),
          f(k.opacity, 0, 1, 1),
        ),
        ease: EASINGS.includes(k.ease) ? k.ease : "smooth",
      });
    }
    keys.sort((a, b) => a.time - b.time);
    const layer = {
      id: l.id,
      name: str(l.name, 60, "Layer"),
      type: l.type,
      visible: l.visible !== false,
      text: str(l.text, 500),
      color: validColor(l.color, "#a9c7ff"),
      font: FONTS.includes(l.font) ? l.font : "display",
      size: f(l.size, 8, 300, 64),
      width: f(l.width, 8, 2400, 260),
      height: f(l.height, 8, 2400, 130),
      keys,
    };
    if (l.type === "image") {
      if (
        typeof l.src !== "string" ||
        l.src.length > 5_000_000 ||
        !(
          /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/=]+$/.test(l.src) ||
          /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/=]+$/.test(l.src) ||
          /^data:image\/webp;base64,UklGR[A-Za-z0-9+/=]+$/.test(l.src)
        )
      )
        throw Error(
          "Only embedded raster images / Только встроенные изображения",
        );
      dataSize += l.src.length;
      if (dataSize > 9_000_000) throw Error("Embedded images exceed 9 MB");
      layer.src = l.src;
    }
    out.layers.push(layer);
  }
  return out;
}
export function easing(name, n) {
  return name === "hold"
    ? n >= 1
      ? 1
      : 0
    : name === "smooth"
      ? n * n * (3 - 2 * n)
      : name === "in"
        ? n * n
        : name === "out"
          ? 1 - (1 - n) * (1 - n)
          : n;
}
export function valueAt(layer, time) {
  const keys = layer.keys;
  if (time <= keys[0].time) return { ...keys[0] };
  let left = keys[0];
  for (let i = 1; i < keys.length; i++) {
    const right = keys[i];
    if (time === right.time) return { ...right };
    if (time < right.time) {
      const p = easing(
        left.ease,
        clamp((time - left.time) / (right.time - left.time), 0, 1),
      );
      const v = { time, ease: left.ease };
      for (const k of ["x", "y", "scale", "rotation", "opacity"])
        v[k] = left[k] + (right[k] - left[k]) * p;
      return v;
    }
    left = right;
  }
  return { ...left };
}
export function keyAt(layer, time) {
  return layer.keys.find((k) => Math.abs(k.time - time) < KEY_EPSILON);
}
export function upsert(layer, time, patch = {}) {
  time = round(time);
  let k = keyAt(layer, time);
  if (!k) {
    if (layer.keys.length >= 200) throw Error("200 keys max");
    k = { ...valueAt(layer, time), time };
    layer.keys.push(k);
    layer.keys.sort((a, b) => a.time - b.time);
  }
  Object.assign(k, patch, { time });
  return k;
}
export function removeKey(layer, time) {
  const k = keyAt(layer, time);
  if (!k || layer.keys.length === 1) return false;
  layer.keys.splice(layer.keys.indexOf(k), 1);
  return true;
}
export function resizeTime(project, duration) {
  const ratio = duration / project.duration;
  for (const layer of project.layers) {
    const unique = new Map();
    for (const k of layer.keys) {
      k.time = round(k.time * ratio);
      unique.set(k.time, k);
    }
    layer.keys = [...unique.values()];
  }
  project.duration = duration;
}
export function resizeCanvas(p, w, h) {
  const rx = w / p.width,
    ry = h / p.height,
    r = Math.min(rx, ry);
  for (const l of p.layers) {
    l.size = clamp(round(l.size * r), 8, 300);
    l.width = clamp(round(l.width * r), 8, 2400);
    l.height = clamp(round(l.height * r), 8, 2400);
    for (const k of l.keys) {
      k.x = round(k.x * rx);
      k.y = round(k.y * ry);
    }
  }
  p.width = w;
  p.height = h;
}

export function moveKey(layer, from, to, duration) {
  if (!Number.isFinite(to) || to < 0 || to > duration) return false;
  const k = keyAt(layer, from);
  to = round(to);
  if (!k || layer.keys.some((other) => other !== k && other.time === to))
    return false;
  k.time = to;
  layer.keys.sort((a, b) => a.time - b.time);
  return true;
}
