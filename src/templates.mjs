import { createLayer, pose } from "./model.mjs";
function layer(id, type, name, x, y, extra = {}, keys = null) {
  return {
    ...createLayer(type, name, x, y),
    id,
    ...extra,
    keys: keys || [{ time: 0, ease: "smooth", ...pose(x, y) }],
  };
}
const key = (t, x, y, s = 1, r = 0, a = 1, e = "smooth") => ({
  time: t,
  ease: e,
  ...pose(x, y, s, r, a),
});
const common = (name, w = 1280, h = 720, d = 4) => ({
  format: "oncilla-motion",
  version: 1,
  name,
  width: w,
  height: h,
  duration: d,
  background: "#0a1426",
  grid: true,
  layers: [],
});
function release() {
  const p = common("Orbital / Release film");
  p.layers = [
    layer(
      "halo",
      "orbit",
      "Orbital field",
      923,
      351,
      { width: 540, height: 540, color: "#729dff" },
      [
        key(0, 913, 359, 0.91, -9),
        key(2.2, 921, 349, 1.04, 5),
        key(4, 913, 359, 0.91, -9),
      ],
    ),
    layer("line", "rect", "Index line", 120, 155, {
      width: 103,
      height: 8,
      color: "#84afff",
    }),
    layer("kicker", "text", "Series index", 70, 111, {
      text: "ONCILLA RESEARCH     /     SERIES 001",
      font: "mono",
      size: 18,
      color: "#91add6",
    }),
    layer(
      "title",
      "text",
      "Headline",
      62,
      240,
      { text: "Orbital\nSystems.", size: 111, color: "#e4eeff" },
      [key(0, 62, 272, 1, 0, 0.2, "out"), key(0.9, 62, 240), key(4, 62, 240)],
    ),
    layer(
      "tag",
      "text",
      "Release note",
      72,
      535,
      {
        text: "A motion study in three dimensions.",
        font: "sans",
        size: 26,
        color: "#a2b3cf",
      },
      [key(0, 72, 560, 1, 0, 0), key(1.05, 72, 535)],
    ),
    layer("foot", "text", "Frame mark", 72, 663, {
      text: "FIG. 01    /    AXIAL FIELD",
      size: 16,
      font: "mono",
      color: "#89a3ca",
    }),
  ];
  return p;
}
function signal() {
  const p = common("Pulse / System signal", 1080, 1080, 5);
  p.background = "#101d22";
  p.layers = [
    layer(
      "trace",
      "meter",
      "Signal trace",
      535,
      695,
      { width: 875, height: 295, color: "#99dccf" },
      [
        key(0, 535, 714, 0.97, -1),
        key(2.5, 535, 685, 1, 1),
        key(5, 535, 714, 0.97, -1),
      ],
    ),
    layer("idx", "text", "Identifier", 79, 83, {
      text: "FIELD NOTES    /    SIGNAL 02",
      font: "mono",
      size: 22,
      color: "#9ab3b3",
    }),
    layer(
      "title",
      "text",
      "Title",
      72,
      216,
      { text: "Signal\nwindow.", size: 118, color: "#e4f2ee" },
      [key(0, 72, 244, 1, 0, 0.18), key(0.9, 72, 216)],
    ),
    layer("label", "text", "Bottom label", 82, 945, {
      text: "OSCILLATOR  /  LOCAL STUDY",
      size: 20,
      font: "mono",
      color: "#9ab3b3",
    }),
  ];
  return p;
}
function poster() {
  const p = common("Index / Mobile poster", 720, 1080, 4);
  p.background = "#1a1628";
  p.layers = [
    layer(
      "orb",
      "orbit",
      "Orbit mark",
      360,
      460,
      { width: 550, height: 550, color: "#b3a5eb" },
      [
        key(0, 360, 470, 0.92, -16),
        key(2, 360, 440, 1, 15),
        key(4, 360, 470, 0.92, -16),
      ],
    ),
    layer("label", "text", "Top label", 50, 66, {
      text: "STUDIO ARCHIVE   /   003",
      font: "mono",
      size: 18,
      color: "#bcb4d3",
    }),
    layer(
      "title",
      "text",
      "Title",
      48,
      787,
      { text: "Index: 03", size: 96, color: "#efeafa" },
      [key(0, 48, 827, 1, 0, 0), key(1, 48, 787)],
    ),
    layer("foot", "text", "Cut ID", 52, 988, {
      text: "VERTICAL EDITION      02:03",
      size: 17,
      font: "mono",
      color: "#c7c0df",
    }),
  ];
  return p;
}
export const templates = [release, signal, poster];
