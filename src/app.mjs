import {
  normalize,
  clamp,
  round,
  uid,
  createLayer,
  keyAt,
  upsert,
  valueAt,
  removeKey,
  moveKey,
  resizeTime,
  resizeCanvas,
  LIMIT,
  EASINGS,
} from "./model.mjs";
import { templates } from "./templates.mjs";
import { render, hit, outline } from "./render.mjs";
import { exportMotion, supportsVideoExport } from "./export.mjs";
import { rasterFile, loadAsset, embeddedInfo } from "./raster.mjs";
const $ = (q) => document.querySelector(q),
  $$ = (q) => [...document.querySelectorAll(q)],
  el = (tag, cls = "", text) => {
    const a = document.createElement(tag);
    if (cls) a.className = cls;
    if (text !== undefined) a.textContent = text;
    return a;
  };
const storage = {
  get(k) {
    try {
      return localStorage.getItem("om-1-" + k);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem("om-1-" + k, v);
      return true;
    } catch {
      return false;
    }
  },
};
let language =
  storage.get("lang") || (/^ru/i.test(navigator.language) ? "ru" : "en");
let p = templates[0](),
  sel = "title",
  time = 1.25,
  playing = false,
  loop = true,
  playStart = 0,
  playBase = 0,
  showBounds = false,
  cache = new Map(),
  history = [],
  future = [],
  historyBytes = 0,
  historyMax = 9_000_000,
  prevTemplate = 0,
  save = "ok",
  timer,
  toastTimer,
  exporting = null,
  drag = null,
  loadSerial = 0,
  lastSavedDocument = "",
  ready = false;
const tr = (a, b) => (language === "ru" ? b : a),
  layerNames = {
    text: ["Text", "Текст"],
    rect: ["Rectangle", "Прямоугольник"],
    ellipse: ["Ellipse", "Эллипс"],
    orbit: ["Orbital field", "Орбита"],
    meter: ["Signal trace", "Сигнал"],
    image: ["Image", "Изображение"],
  },
  glyph = {
    text: "T",
    rect: "▭",
    ellipse: "○",
    orbit: "◎",
    meter: "≋",
    image: "▧",
  };
const canvas = $("#canvas"),
  ctx = canvas.getContext("2d", { alpha: false }),
  dlg = $("#dialog"),
  db = $("#dialogbody");
const selected = () => p.layers.find((l) => l.id === sel),
  tl = (id) => tr(...layerNames[id]),
  fmt = (n) =>
    ("0" + Math.floor(n / 60)).slice(-2) +
    ":" +
    (n % 60).toFixed(2).padStart(5, "0"),
  trimnum = (n) => Number(n.toFixed(2)).toString(),
  iconbutton = (s, t) => {
    const b = el("button", "tiny", s);
    b.type = "button";
    b.title = t;
    b.setAttribute("aria-label", t);
    return b;
  };
function toast(s) {
  const n = $("#toast");
  clearTimeout(toastTimer);
  n.textContent = s;
  n.className = "show";
  toastTimer = setTimeout(() => (n.className = ""), 3600);
}
function stat() {
  const x = $("#save-status");
  x.textContent =
    save === "fail"
      ? tr("Not saved · export JSON", "Не сохранено · скачай JSON")
      : save === "busy"
        ? tr("Saving…", "Сохранение…")
        : tr("Saved locally", "Сохранено локально");
  x.title = tr(
    "Stored in this browser. Download project JSON for backup.",
    "Хранится в этом браузере. Для копии скачай проект JSON.",
  );
}
function saveNow() {
  clearTimeout(timer);
  const json = JSON.stringify(p);
  save = storage.set("project", json) ? "ok" : "fail";
  lastSavedDocument = save === "ok" ? json : "";
  stat();
}
function saveSoon() {
  save = "busy";
  stat();
  clearTimeout(timer);
  timer = setTimeout(saveNow, 300);
}
function remember(snapshot = JSON.stringify(p)) {
  if (history[history.length - 1] === snapshot) return;
  history.push(snapshot);
  historyBytes += snapshot.length;
  while (
    history.length > 1 &&
    (history.length > 30 || historyBytes > historyMax)
  ) {
    historyBytes -= history.shift().length;
  }
  future = [];
}
function commit(action) {
  const old = JSON.stringify(p);
  try {
    action();
  } catch (e) {
    toast(e.message);
    return;
  }
  if (JSON.stringify(p) !== old) {
    remember(old);
    saveSoon();
  }
  drawAll();
}
async function restoreJSON(raw, rememberChange = false) {
  const next = normalize(raw),
    seq = ++loadSerial;
  // Check total decoded footprint before constructing any Image, then decode
  // unique assets in sequence so repeated image layers share the same bitmap.
  const images = next.layers.filter((l) => l.type === "image");
  const unique = [...new Set(images.map((l) => l.src))];
  let pixelCount = 0;
  for (const src of unique) {
    const info = embeddedInfo(src);
    pixelCount += info.width * info.height;
  }
  if (pixelCount > 64_000_000)
    throw Error(
      tr(
        "Project exceeds the 64 MP image budget",
        "Изображения проекта превышают 64 Мп",
      ),
    );
  const bySource = new Map();
  for (const src of unique) {
    if (loadSerial !== seq) return false;
    bySource.set(src, await loadAsset(src));
  }
  const loaded = new Map(images.map((l) => [l.id, bySource.get(l.src)]));
  if (loadSerial !== seq) return false;
  if (rememberChange) remember();
  p = next;
  cache = loaded;
  sel = p.layers.at(-1)?.id ?? null;
  time = 0;
  showBounds = false;
  pause();
  drawAll();
  return true;
}
async function undo(isRedo = false) {
  const a = isRedo ? future : history,
    b = isRedo ? history : future;
  if (!a.length) return;
  const s = a[a.length - 1],
    prev = JSON.stringify(p);
  try {
    if (!(await restoreJSON(JSON.parse(s)))) return;
    a.pop();
    b.push(prev);
    historyBytes = history.reduce((n, x) => n + x.length, 0);
    saveSoon();
    toast(
      isRedo
        ? tr("Redone", "Вернул изменение")
        : tr("Undone", "Изменение отменено"),
    );
  } catch (e) {
    toast(e.message);
  }
}
function draw() {
  const ratio = p.width / p.height;
  const box = $(".mat");
  const W = box.clientWidth || 800,
    H = box.clientHeight || 450;
  const cw = Math.min(W, H * ratio),
    ch = cw / ratio;
  canvas.style.width = cw + "px";
  canvas.style.height = ch + "px";
  const dpr = Math.min(2, window.devicePixelRatio || 1),
    rw = Math.min(p.width, Math.max(1, Math.round(cw * dpr))),
    rh = Math.max(1, Math.round(rw / ratio));
  if (canvas.width !== rw || canvas.height !== rh) {
    canvas.width = rw;
    canvas.height = rh;
  }
  render(ctx, p, time, cache);
  if (showBounds && !playing) outline(ctx, p, selected(), time);
  $("#timecode").textContent = fmt(time) + " / " + fmt(p.duration);
  $("#scrub").value = String(time);
  $$(".cursor").forEach(
    (n) => (n.style.left = (time / p.duration) * 100 + "%"),
  );
}
function pause() {
  playing = false;
  $("#play").textContent = "▶";
  $("#play").setAttribute("aria-pressed", "false");
}
function tick(t) {
  if (!playing) return;
  let n = playBase + (t - playStart) / 1000;
  if (n >= p.duration) {
    if (loop) {
      n %= p.duration;
      playBase = n;
      playStart = t;
    } else {
      n = p.duration;
      pause();
    }
  }
  time = round(n);
  draw();
  if (playing) requestAnimationFrame(tick);
  else {
    tracks();
    inspect();
  }
}
function play() {
  if (playing) {
    pause();
    draw();
    tracks();
    inspect();
    return;
  }
  if (time >= p.duration) time = 0;
  playing = true;
  showBounds = false;
  playBase = time;
  playStart = performance.now();
  $("#play").textContent = "Ⅱ";
  $("#play").setAttribute("aria-pressed", "true");
  requestAnimationFrame(tick);
}
function seek(t, update = true) {
  pause();
  time = round(clamp(t, 0, p.duration));
  draw();
  if (update) {
    tracks();
    inspect();
  }
}
function select(id, bounds = true) {
  pause();
  sel = id;
  showBounds = bounds;
  drawAll();
}
function translate() {
  document.documentElement.lang = language;
  $$("[data-en]").forEach((n) => (n.textContent = n.dataset[language]));
  $$("[data-pair]").forEach((n) => {
    const s = tr(...n.dataset.pair.split("|"));
    n.title = s;
    n.setAttribute("aria-label", s);
  });
  $("#lang").textContent = tr("RU", "EN");
  canvas.setAttribute(
    "aria-label",
    tr(
      "Animation preview. Drag a visible layer to place a key at the playhead.",
      "Просмотр анимации. Перетащи видимый слой для установки ключа.",
    ),
  );
}
function choice(id, v, text) {
  const o = el("option", "", text);
  o.value = v;
  return o;
}
function drawAll() {
  translate();
  const s = $("#template");
  s.replaceChildren(
    ...[
      "Orbital / Release film",
      "Pulse / System signal",
      "Index / Mobile poster",
    ].map((name, i) => choice(null, i, name)),
  );
  const custom = choice(null, "-1", tr("Custom project", "Свой проект"));
  custom.disabled = true;
  s.append(custom);
  s.value = String(prevTemplate);
  $("#workspace-name").textContent = p.name;
  $("#format-meta").textContent =
    p.width + " × " + p.height + "  /  " + trimnum(p.duration) + "s";
  $("#ratio").textContent =
    p.width === p.height
      ? "1:1"
      : p.width === 1280 && p.height === 720
        ? "16:9"
        : p.width === 720 && p.height === 1080
          ? "2:3"
          : p.width + "×" + p.height;
  $("#scrub").max = p.duration;
  $("#layer-count").textContent = p.layers.length + " " + tr("LAYERS", "СЛ.");
  stat();
  layerList();
  tracks();
  inspect();
  draw();
}
function layerList() {
  const n = $("#layer-list");
  n.replaceChildren();
  for (const l of [...p.layers].reverse()) {
    const row = el("div", "layer" + (l.visible ? "" : " hidden-layer"));
    row.dataset.selected = String(sel === l.id);
    const b = el("button", "pick"),
      g = el("span", "lt", glyph[l.type]),
      t = el("span", "ell", l.name);
    b.dataset.layer = l.id;
    b.setAttribute("aria-pressed", String(l.id === sel));
    b.append(g, t);
    b.onclick = () => select(l.id);
    const eye = el("button", "eye", l.visible ? "◉" : "○");
    eye.title = tr("Layer visibility", "Видимость слоя") + ": " + l.name;
    eye.setAttribute("aria-label", eye.title);
    eye.setAttribute("aria-pressed", String(l.visible));
    eye.onclick = () => commit(() => (l.visible = !l.visible));
    row.append(b, eye);
    n.append(row);
  }
  const i = p.layers.findIndex((l) => l.id === sel);
  $("#up-btn").disabled = i < 0 || i === p.layers.length - 1;
  $("#down-btn").disabled = i <= 0;
  $("#clone-btn").disabled = i < 0 || p.layers.length >= LIMIT;
  $("#del-btn").disabled = i < 0;
  $("#add-btn").disabled = p.layers.length >= LIMIT;
}
function tracks() {
  const n = $("#tracks");
  n.replaceChildren();
  const ticks = $("#ticks");
  ticks.replaceChildren(
    ...Array.from({ length: 5 }, (_, i) =>
      el("span", "", trimnum((i * p.duration) / 4) + "s"),
    ),
  );
  for (const l of [...p.layers].reverse()) {
    const r = el("div", "trackrow" + (sel === l.id ? " active" : "")),
      b = el("button", "trackname", l.name);
    b.onclick = () => select(l.id);
    const track = el("div", "track");
    track.onclick = (e) => {
      const box = track.getBoundingClientRect();
      sel = l.id;
      showBounds = false;
      seek(((e.clientX - box.left) / box.width) * p.duration);
      layerList();
    };
    for (const k of l.keys) {
      const m = el(
        "button",
        "marker" +
          (sel === l.id && Math.abs(k.time - time) < 0.001 ? " selected" : ""),
      );
      m.title = l.name + " · " + trimnum(k.time) + "s";
      m.setAttribute("aria-label", m.title);
      m.style.left = (k.time / p.duration) * 100 + "%";
      m.onclick = (e) => {
        e.stopPropagation();
        sel = l.id;
        showBounds = true;
        seek(k.time);
        layerList();
      };
      track.append(m);
    }
    const cursor = el("div", "cursor");
    cursor.style.left = (time / p.duration) * 100 + "%";
    track.append(cursor);
    r.append(b, track);
    n.append(r);
  }
  $("#key-add").disabled = !selected();
}
function field(parent, id, title, value, opts = {}, cb) {
  const wrap = el("div", "field"),
    lab = el("label", "", title);
  lab.htmlFor = id;
  const inp = el(
    opts.choices ? "select" : opts.multiline ? "textarea" : "input",
  );
  inp.id = id;
  if (opts.choices)
    inp.append(...opts.choices.map(([v, t]) => choice(id, v, t)));
  else if (!opts.multiline) inp.type = opts.type || "text";
  if (opts.maxLength) inp.maxLength = opts.maxLength;
  for (const k of ["min", "max", "step"])
    if (opts[k] !== undefined) inp[k] = opts[k];
  inp.value = String(value);
  if (cb)
    inp.onchange = () => {
      if (
        opts.type === "number" &&
        (inp.value.trim() === "" || !Number.isFinite(inp.valueAsNumber))
      ) {
        inp.value = String(value);
        return;
      }
      let v =
        opts.type === "number"
          ? round(
              clamp(
                inp.valueAsNumber,
                opts.min ?? -Infinity,
                opts.max ?? Infinity,
              ),
            )
          : inp.value;
      cb(v);
    };
  wrap.append(lab, inp);
  parent.append(wrap);
  return inp;
}
function box(parent, cls) {
  const n = el("div", cls);
  parent.append(n);
  return n;
}
function inspectorMod(l, f, v) {
  commit(() => (l[f] = v));
}
function inspect() {
  const n = $("#inspector");
  n.replaceChildren();
  const l = selected();
  if (!l) {
    n.append(
      el(
        "p",
        "smallhelp",
        tr("Add a layer to start.", "Добавь слой для начала."),
      ),
    );
    return;
  }
  const cap = box(n, "inspect-title");
  cap.append(
    el("span", "lt", glyph[l.type]),
    el("b", "", tl(l.type)),
    el(
      "span",
      "",
      String(p.layers.indexOf(l) + 1).padStart(2, "0") +
        " / " +
        String(p.layers.length).padStart(2, "0"),
    ),
  );
  field(
    n,
    "layer-name",
    tr("Layer name", "Имя слоя"),
    l.name,
    { maxLength: 60 },
    (v) => inspectorMod(l, "name", v.trim() || tl(l.type)),
  );
  if (l.type === "text") {
    field(
      n,
      "layer-text",
      tr("Text", "Текст"),
      l.text,
      { multiline: true, maxLength: 500 },
      (v) => inspectorMod(l, "text", v),
    );
    const r = box(n, "pair");
    field(
      r,
      "font",
      tr("Typeface", "Шрифт"),
      l.font,
      {
        choices: [
          ["display", "Display"],
          ["sans", "Sans"],
          ["mono", "Mono"],
        ],
      },
      (v) => inspectorMod(l, "font", v),
    );
    field(
      r,
      "size",
      tr("Size · px", "Кегль · px"),
      l.size,
      { type: "number", min: 8, max: 300, step: 1 },
      (v) => inspectorMod(l, "size", v),
    );
  } else {
    const r = box(n, "pair");
    for (const [k, t] of [
      ["width", tr("Width", "Ширина")],
      ["height", tr("Height", "Высота")],
    ])
      field(
        r,
        k,
        t,
        l[k],
        { type: "number", min: 8, max: 2400, step: 1 },
        (v) => inspectorMod(l, k, v),
      );
  }
  if (l.type !== "image")
    field(
      n,
      "color",
      tr("Ink color", "Цвет"),
      l.color,
      { type: "color" },
      (v) => inspectorMod(l, "color", v),
    );
  n.append(el("hr", "irule"));
  const kb = box(n, "keybar");
  kb.append(el("span", "eyebrow", tr("TRANSFORM", "ТРАНСФОРМАЦИЯ")));
  const del = el("button", "delkey", tr("− Key", "− Ключ"));
  del.disabled = !keyAt(l, time) || l.keys.length <= 1;
  del.onclick = () => commit(() => removeKey(l, time));
  kb.append(del);
  const v = valueAt(l, time),
    r1 = box(n, "pair"),
    r2 = box(n, "pair"),
    r3 = box(n, "pair");
  for (const [r, k, t, min, max, mul] of [
    [r1, "x", "X · px", -6000, 6000, 1],
    [r1, "y", "Y · px", -6000, 6000, 1],
    [r2, "scale", tr("Scale · %", "Размер · %"), 5, 1200, 100],
    [r2, "rotation", tr("Angle · °", "Угол · °"), -1080, 1080, 1],
    [r3, "opacity", tr("Opacity · %", "Видимость · %"), 0, 100, 100],
  ])
    field(
      r,
      "t-" + k,
      t,
      Math.round(v[k] * mul * 100) / 100,
      { type: "number", min, max, step: "any" },
      (newV) => commit(() => upsert(l, time, { [k]: newV / mul })),
    );
  field(
    r3,
    "ease",
    tr("Easing →", "Кривая →"),
    v.ease,
    {
      choices: EASINGS.map((s, i) => [
        s,
        language === "ru"
          ? ["Прямая", "Плавно", "Разгон", "Тормож.", "Ступень"][i]
          : ["Linear", "Smooth", "Ease in", "Ease out", "Hold"][i],
      ]),
    },
    (newV) => commit(() => upsert(l, time, { ease: newV })),
  );
  if (keyAt(l, time)) {
    field(
      n,
      "key-time",
      tr("Move this key · seconds", "Сдвинуть ключ · сек"),
      time,
      { type: "number", min: 0, max: p.duration, step: 0.01 },
      (newV) =>
        commit(() => {
          if (!moveKey(l, time, newV, p.duration)) {
            toast(
              tr(
                "Another key occupies that time.",
                "На этом времени уже есть ключ.",
              ),
            );
            return;
          }
          time = newV;
        }),
    );
  }
  n.append(
    el(
      "p",
      "smallhelp",
      tr(
        "Transform edits set a key at the playhead. Select a diamond to retime it.",
        "Изменение трансформации ставит ключ. Нажми на ромб, чтобы сдвинуть его.",
      ),
    ),
  );
}
function openDialog(a, b, description) {
  pause();
  db.replaceChildren();
  db.append(el("h2", "dlgh", tr(a, b)));
  if (description) db.append(el("p", "smallhelp", description));
  if (!dlg.open) dlg.showModal();
}
function button(parent, text, cb, cls = "") {
  const b = el("button", cls, text);
  b.type = "button";
  b.onclick = cb;
  parent.append(b);
  return b;
}
function nameSafe() {
  return (
    p.name.replace(/[^\p{L}\p{N}\-_.]+/gu, "-").replace(/^-|-$/g, "") ||
    "motion"
  ).slice(0, 64);
}
function download(blob, name) {
  const url = URL.createObjectURL(blob),
    a = el("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
function projectDialog() {
  openDialog(
    "Project settings",
    "Настройки проекта",
    tr(
      "Portable source. Your images travel inside the project file.",
      "Переносимый исходник. Изображения сохраняются в самом файле проекта.",
    ),
  );
  const name = field(
    db,
    "proj-name",
    tr("Project name", "Имя проекта"),
    p.name,
    { maxLength: 80 },
  );
  const pair = box(db, "pair"),
    aspect = p.width + "x" + p.height,
    choices = [
      ["1280x720", "16:9 · 1280×720"],
      ["1080x1080", "1:1 · 1080×1080"],
      ["720x1080", "2:3 · 720×1080"],
      ["720x1280", "9:16 · 720×1280"],
    ];
  if (!choices.some((o) => o[0] === aspect)) choices.push([aspect, aspect]);
  const size = field(pair, "proj-format", tr("Canvas", "Холст"), aspect, {
      choices,
    }),
    duration = field(
      pair,
      "proj-duration",
      tr("Length · sec", "Длина · сек"),
      p.duration,
      { type: "number", min: 1, max: 15, step: 0.1 },
    );
  const r = box(db, "pair");
  const bg = field(r, "proj-bg", tr("Paper", "Фон"), p.background, {
      type: "color",
    }),
    grid = field(
      r,
      "proj-grid",
      tr("Guides in render", "Сетка в кадре"),
      p.grid ? "yes" : "no",
      {
        choices: [
          ["yes", tr("On", "Да")],
          ["no", tr("Off", "Нет")],
        ],
      },
    );
  const act = box(db, "dlgactions");
  button(
    act,
    tr("Apply changes", "Применить"),
    () => {
      const d = duration.valueAsNumber;
      if (!Number.isFinite(d) || d < 1 || d > 15) {
        duration.reportValidity();
        return;
      }
      commit(() => {
        p.name = name.value.trim() || "Untitled";
        if (d !== p.duration) resizeTime(p, round(d));
        time = Math.min(time, p.duration);
        if (size.value !== aspect) {
          const [w, h] = size.value.split("x").map(Number);
          resizeCanvas(p, w, h);
        }
        p.background = bg.value;
        p.grid = grid.value === "yes";
      });
      dlg.close();
    },
    "primary",
  );
  db.append(el("hr", "irule"));
  const io = box(db, "dlgactions");
  button(io, tr("↓ Save JSON", "↓ Скачать JSON"), () => {
    download(
      new Blob([JSON.stringify(p, null, 2)], { type: "application/json" }),
      nameSafe() + ".motion.json",
    );
  });
  button(io, tr("↑ Open JSON", "↑ Открыть JSON"), () =>
    $("#import-file").click(),
  );
  const newRow = box(db, "new-row");
  button(
    newRow,
    tr("＋ Start a blank project", "＋ Создать пустой проект"),
    () => {
      openDialog(
        "Start from a blank canvas?",
        "Создать пустой проект?",
        tr(
          "Undo will restore the current scene. Save JSON first to keep a permanent copy.",
          "Текущую сцену можно вернуть отменой. Для постоянной копии сначала скачай JSON.",
        ),
      );
      const a = box(db, "dlgactions");
      button(a, tr("Cancel", "Отмена"), () => dlg.close());
      button(
        a,
        tr("Create project", "Создать проект"),
        () => {
          remember();
          ++loadSerial;
          p = templates[0]();
          p.name = tr("Untitled motion", "Новая анимация");
          p.layers = [];
          cache = new Map();
          sel = null;
          time = 0;
          prevTemplate = -1;
          showBounds = false;
          saveSoon();
          drawAll();
          dlg.close();
        },
        "primary",
      );
    },
  );
  const rec = box(db, "dlgactions");
  button(rec, tr("↶ Undo", "↶ Отменить"), async () => {
    await undo();
    dlg.close();
  }).disabled = !history.length;
  button(rec, tr("↷ Redo", "↷ Вернуть"), async () => {
    await undo(true);
    dlg.close();
  }).disabled = !future.length;
}
function addDialog() {
  openDialog("Add a layer", "Добавить слой");
  const g = box(db, "addgrid");
  Object.keys(layerNames).forEach((type) =>
    button(g, glyph[type] + "  " + tl(type), () => {
      dlg.close();
      if (type === "image") {
        $("#image-file").click();
        return;
      }
      commit(() => {
        if (p.layers.length >= LIMIT) throw Error("24 layers max");
        const l = createLayer(type, tl(type), p.width * 0.48, p.height * 0.45);
        if (type === "text") l.text = tr("Your title", "Твой заголовок");
        p.layers.push(l);
        sel = l.id;
        showBounds = true;
      });
    }),
  );
}
function replaceTemplate(i) {
  const change = () => {
    remember();
    ++loadSerial;
    prevTemplate = i;
    p = templates[i]();
    cache = new Map();
    sel = "title";
    time = 1.25;
    showBounds = false;
    pause();
    saveSoon();
    drawAll();
  };
  openDialog(
    "Load example?",
    "Открыть шаблон?",
    tr(
      "This replaces the open scene. Undo restores it. Export JSON to keep a separate copy.",
      "Шаблон заменит текущую сцену. Можно отменить или сначала сохранить JSON.",
    ),
  );
  const a = box(db, "dlgactions");
  button(a, tr("Cancel", "Отмена"), () => dlg.close());
  button(
    a,
    tr("Load example", "Открыть шаблон"),
    () => {
      change();
      dlg.close();
    },
    "primary",
  );
}
function errorText(e) {
  const codes = {
    "frame-budget": [
      "Too many frames or pixels. Choose 540p, lower FPS or shorten the scene.",
      "Слишком много кадров или пикселей. Выбери 540p, снизь FPS или сократи сцену.",
    ],
    "byte-budget": [
      "Export too large. Lower resolution or FPS.",
      "Экспорт слишком большой. Снизь разрешение или FPS.",
    ],
    "video-unavailable": [
      "Video export is unavailable. Use PNG sequence.",
      "WebM недоступен. Выбери покадровый ZIP.",
    ],
    "recording-slow": [
      "Video capture stalled. Try a smaller size or PNG sequence.",
      "Не удалось записать видео. Снизь размер или выбери ZIP.",
    ],
    timeout: [
      "Encoding timed out. Try lower resolution.",
      "Кодирование прервалось. Попробуй меньшее разрешение.",
    ],
  };
  return codes[e.code] ? tr(...codes[e.code]) : e.message;
}
function exportDialog() {
  openDialog(
    "Render a deliverable",
    "Экспорт анимации",
    tr(
      "Clean output without editor guides. Everything renders on this device.",
      "Экспорт без рамок редактирования. Вся обработка на этом устройстве.",
    ),
  );
  const choices = [
    ["frames", tr("PNG sequence · ZIP", "Покадровый PNG · ZIP")],
    ["png", tr("Current frame · PNG", "Текущий кадр · PNG")],
  ];
  if (supportsVideoExport())
    choices.unshift([
      "video",
      tr("Silent video · WebM", "Видео без звука · WebM"),
    ]);
  const mode = field(db, "out-mode", tr("Output", "Формат"), choices[0][0], {
    choices,
  });
  const r = box(db, "pair");
  const res = field(r, "out-res", tr("Size", "Размер"), "960", {
      choices: [
        ["960", tr("960 px · long edge", "960 px · длинная сторона")],
        ["540", tr("540 px · compact", "540 px · компактно")],
        ["full", tr("Full canvas", "Весь холст")],
      ],
    }),
    fps = field(r, "out-fps", "FPS", "12", {
      choices: [
        ["8", "8"],
        ["12", "12"],
        ["24", "24"],
        ["30", "30"],
      ],
    });
  const note = el(
    "p",
    "smallhelp",
    tr(
      "PNG sequence preserves every sampled frame. WebM captures in real time; keep this tab in front.",
      "ZIP сохраняет каждый кадр без потерь. WebM записывается в реальном времени: не сворачивай вкладку.",
    ),
  );
  db.append(note);
  let running = false;
  const progress = el("progress", "progress");
  progress.max = 1;
  progress.value = 0;
  progress.hidden = true;
  db.append(progress);
  const stat = el("p", "smallhelp");
  stat.setAttribute("role", "status");
  db.append(stat);
  const a = box(db, "dlgactions"),
    cancel = button(a, tr("Cancel", "Отмена"), () => {
      if (exporting) exporting.abort();
      else dlg.close();
    });
  const start = button(
    a,
    tr("Render & download", "Собрать и скачать"),
    async () => {
      if (running) return;
      const kind = mode.value;
      const factor =
        res.value === "full"
          ? 1
          : Math.min(1, Number(res.value) / Math.max(p.width, p.height));
      const w = Math.max(2, Math.round((p.width * factor) / 2) * 2),
        h = Math.max(2, Math.round((p.height * factor) / 2) * 2);
      const controller = new AbortController();
      exporting = controller;
      running = true;
      [mode, fps, res, start].forEach((x) => (x.disabled = true));
      progress.value = 0;
      progress.hidden = false;
      stat.textContent = tr("Rendering…", "Рендерим…");
      try {
        const result = await exportMotion({
          mode: kind,
          project: p,
          render,
          imageCache: cache,
          width: w,
          height: h,
          duration: p.duration,
          fps: Number(fps.value),
          time,
          signal: controller.signal,
          onProgress: ({ fraction }) => {
            progress.value = fraction;
            stat.textContent = Math.round(fraction * 100) + "%";
          },
        });
        if (controller.signal.aborted) return;
        download(result.blob, nameSafe() + "." + result.extension);
        stat.textContent = tr(
          "Rendered. Download started.",
          "Готово. Скачивание началось.",
        );
      } catch (e) {
        stat.textContent =
          e.name === "AbortError" ? tr("Cancelled", "Отменено") : errorText(e);
      } finally {
        running = false;
        exporting = null;
        [mode, fps, res, start].forEach((x) => (x.disabled = false));
        progress.hidden = true;
      }
    },
    "primary",
  );
}
const one = (q, fn) => ($(q).onclick = fn);
one("#play", play);
one("#rewind", () => seek(0));
one("#loop", () => {
  loop = !loop;
  $("#loop").setAttribute("aria-pressed", String(loop));
});
one("#project-btn", projectDialog);
one("#export-btn", exportDialog);
one("#add-btn", addDialog);
one("#lang", () => {
  language = language === "ru" ? "en" : "ru";
  storage.set("lang", language);
  drawAll();
});
one("#key-add", () => {
  const l = selected();
  if (l) commit(() => upsert(l, time));
});
for (const [q, step] of [
  ["#up-btn", 1],
  ["#down-btn", -1],
])
  one(q, () =>
    commit(() => {
      const i = p.layers.findIndex((l) => l.id === sel),
        j = i + step;
      if (i >= 0 && j >= 0 && j < p.layers.length)
        [p.layers[i], p.layers[j]] = [p.layers[j], p.layers[i]];
    }),
  );
one("#clone-btn", () =>
  commit(() => {
    const l = selected();
    if (!l || p.layers.length >= LIMIT) return;
    const copy = structuredClone(l);
    copy.id = uid();
    copy.name = (l.name + " +").slice(0, 60);
    if (
      l.src &&
      p.layers.reduce((n, x) => n + (x.src?.length || 0), 0) + l.src.length >
        9_000_000
    )
      throw Error(tr("Image limit exceeded", "Лимит изображений"));
    p.layers.splice(p.layers.indexOf(l) + 1, 0, copy);
    if (cache.has(l.id)) cache.set(copy.id, cache.get(l.id));
    sel = copy.id;
  }),
);
one("#del-btn", () =>
  commit(() => {
    const i = p.layers.findIndex((l) => l.id === sel);
    if (i < 0) return;
    cache.delete(sel);
    p.layers.splice(i, 1);
    sel = p.layers[Math.max(0, i - 1)]?.id ?? null;
  }),
);
$("#template").onchange = (e) => {
  const i = Number(e.target.value);
  e.target.value = String(prevTemplate);
  replaceTemplate(i);
};
$("#scrub").oninput = (e) => {
  showBounds = false;
  seek(Number(e.target.value));
};
$("#import-file").onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    if (file.size > 10_000_000)
      throw Error(tr("Project exceeds 10 MB", "Проект больше 10 МБ"));
    if (await restoreJSON(JSON.parse(await file.text()), true)) {
      prevTemplate = -1;
      drawAll();
      saveSoon();
      dlg.close();
      toast(tr("Project imported", "Проект открыт"));
    }
  } catch (ex) {
    toast(ex.message);
    if (dlg.open) {
      const n = el("p", "smallhelp", ex.message);
      n.setAttribute("role", "alert");
      db.append(n);
    }
  }
};
$("#image-file").onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    const { img, src } = await rasterFile(file);
    commit(() => {
      if (p.layers.length >= LIMIT) throw Error("24 layers max");
      if (
        p.layers.reduce((n, l) => n + (l.src?.length || 0), 0) + src.length >
        9_000_000
      )
        throw Error(tr("Image limit exceeded", "Лимит изображений"));
      const l = createLayer(
        "image",
        file.name.slice(0, 50),
        p.width / 2,
        p.height / 2,
      );
      const k = Math.min(
        1,
        (p.width * 0.65) / img.naturalWidth,
        (p.height * 0.65) / img.naturalHeight,
      );
      l.width = Math.max(8, Math.round(img.naturalWidth * k));
      l.height = Math.max(8, Math.round(img.naturalHeight * k));
      l.src = src;
      cache.set(l.id, img);
      p.layers.push(l);
      sel = l.id;
      showBounds = true;
    });
  } catch (ex) {
    toast(ex.message);
  }
};
dlg.addEventListener("close", () => {
  if (exporting) exporting.abort();
});
function point(e) {
  const b = canvas.getBoundingClientRect();
  return {
    x: ((e.clientX - b.left) / b.width) * p.width,
    y: ((e.clientY - b.top) / b.height) * p.height,
  };
}
canvas.onpointerdown = (e) => {
  if (e.button !== 0) return;
  const pt = point(e),
    l = [...p.layers].reverse().find((x) => hit(ctx, x, pt, time));
  if (!l) {
    showBounds = false;
    draw();
    return;
  }
  pause();
  sel = l.id;
  showBounds = true;
  const v = valueAt(l, time);
  drag = {
    id: e.pointerId,
    l,
    pt,
    x: v.x,
    y: v.y,
    old: JSON.stringify(p),
    moved: false,
  };
  canvas.setPointerCapture(e.pointerId);
  drawAll();
};
canvas.onpointermove = (e) => {
  if (!drag || drag.id !== e.pointerId) return;
  const pt = point(e);
  if (!drag.moved && Math.hypot(pt.x - drag.pt.x, pt.y - drag.pt.y) < 2) return;
  drag.moved = true;
  try {
    upsert(drag.l, time, {
      x: round(clamp(drag.x + pt.x - drag.pt.x, -6000, 6000)),
      y: round(clamp(drag.y + pt.y - drag.pt.y, -6000, 6000)),
    });
    draw();
  } catch (ex) {
    toast(ex.message);
    drag = null;
  }
};
const dragEnd = (e) => {
  if (!drag || drag.id !== e.pointerId) return;
  if (drag.moved) {
    remember(drag.old);
    saveSoon();
  }
  drag = null;
  drawAll();
};
canvas.onpointerup = dragEnd;
canvas.onpointercancel = dragEnd;
document.addEventListener("keydown", (e) => {
  if (
    dlg.open ||
    !ready ||
    e.altKey ||
    e.target.matches("input,textarea,select,button,[contenteditable=true]")
  )
    return;
  const key = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && key === "z") {
    e.preventDefault();
    undo(e.shiftKey);
    return;
  }
  if (e.ctrlKey || e.metaKey) return;
  if (key === " ") {
    e.preventDefault();
    play();
  } else if (key === "arrowleft" || key === "arrowright") {
    e.preventDefault();
    seek(time + (key === "arrowleft" ? -1 : 1) * (e.shiftKey ? 0.5 : 1 / 30));
  } else if (key === "k") $("#key-add").click();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    if (playing) {
      pause();
      tracks();
      inspect();
    }
    if (ready) saveNow();
  }
});
new ResizeObserver(draw).observe($(".mat"));
window.addEventListener("pagehide", () => {
  if (ready) storage.set("view", JSON.stringify({ time, sel }));
  if (ready && JSON.stringify(p) !== lastSavedDocument) saveNow();
});
const saved = storage.get("project");
drawAll();
if (saved) {
  try {
    await restoreJSON(JSON.parse(saved));
    prevTemplate = -1;
    drawAll();
    lastSavedDocument = saved;
    const u = JSON.parse(storage.get("view") || "null");
    if (u && typeof u === "object") {
      time = round(clamp(Number(u.time) || 0, 0, p.duration));
      if (p.layers.some((l) => l.id === u.sel)) sel = u.sel;
      drawAll();
    }
  } catch {
    toast(
      tr(
        "Saved project could not be opened. Showing a sample.",
        "Сохранённый проект не открылся. Показан пример.",
      ),
    );
  }
}
ready = true;
if (!saved) saveNow();
if ("serviceWorker" in navigator && location.protocol !== "file:")
  navigator.serviceWorker.register("./sw.js").catch(() => {});
