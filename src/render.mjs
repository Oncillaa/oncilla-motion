import { valueAt } from "./model.mjs";
const TAU = Math.PI * 2;
const font = (l) =>
  l.font === "mono"
    ? "550 " + l.size + "px ui-monospace, Consolas, monospace"
    : (l.font === "display" ? "750 " : "400 ") +
      l.size +
      "px Arial, Helvetica, sans-serif";
export function bounds(ctx, l) {
  if (l.type === "text") {
    ctx.save();
    ctx.font = font(l);
    const ls = l.text.split("\n");
    const w = Math.max(16, ...ls.map((s) => ctx.measureText(s).width));
    ctx.restore();
    return { x: 0, y: 0, w, h: Math.max(l.size, ls.length * l.size * 0.99) };
  }
  return { x: -l.width / 2, y: -l.height / 2, w: l.width, h: l.height };
}
function orbit(c, l, t) {
  const w = l.width,
    h = l.height;
  c.save();
  c.scale(w / 2, h / 2);
  const color = l.color;
  const glow = c.createRadialGradient(0.1, 0.05, 0, 0, 0, 1.12);
  glow.addColorStop(0, color + "2a");
  glow.addColorStop(0.7, color + "12");
  glow.addColorStop(1, color + "00");
  c.fillStyle = glow;
  c.fillRect(-1.3, -1.3, 2.6, 2.6);
  // A projected torus: all strokes are generated from analytic geometry.
  const project = (u, v) => {
    const a = 0.33 + t * 0.22,
      tw = 0.38 * Math.sin(2 * u + a);
    const tube = 0.235 * (1 + 0.18 * Math.cos(3 * u + a));
    const ring = 0.64 + tube * Math.cos(v + tw);
    let x = ring * Math.cos(u),
      y = ring * Math.sin(u),
      z = tube * Math.sin(v + tw);
    const q = y * 0.59 - z * 0.807;
    const depth = y * 0.807 + z * 0.59;
    return [
      (x * 0.875 + q * 0.485) * (1 + depth * 0.22),
      (-x * 0.485 + q * 0.875) * (1 + depth * 0.22),
      depth,
    ];
  };
  for (let i = 0; i < 116; i++) {
    const u = (i / 116) * TAU;
    c.beginPath();
    let d = 0;
    for (let j = 0; j <= 54; j++) {
      const v = (j / 54) * TAU;
      const [x, y, z] = project(u, v);
      d += z;
      if (!j) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    const shade = (d / 55 + 1) * 0.5;
    c.strokeStyle = color;
    const a = c.globalAlpha;
    c.globalAlpha = a * (0.2 + shade * 0.75);
    c.lineWidth = 0.0017 + shade * 0.0018;
    c.stroke();
    c.globalAlpha = a;
  }
  for (let j = 0; j < 20; j++) {
    const v = (j / 20) * TAU;
    c.beginPath();
    for (let i = 0; i <= 150; i++) {
      const [x, y] = project((i / 150) * TAU, v);
      if (!i) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.strokeStyle = color + "64";
    c.lineWidth = 0.002;
    c.stroke();
  }
  c.save();
  c.rotate(-0.27);
  c.strokeStyle = color + "77";
  c.lineWidth = 0.0025;
  c.setLineDash([0.012, 0.025]);
  c.beginPath();
  c.ellipse(0, 0, 1.025, 0.95, 0, 0, TAU);
  c.stroke();
  c.restore();
  c.restore();
}
export function render(ctx, p, t, cache = new Map()) {
  const W = ctx.canvas.width,
    H = ctx.canvas.height;
  ctx.save();
  ctx.setTransform(W / p.width, 0, 0, H / p.height, 0, 0);
  ctx.fillStyle = p.background;
  ctx.fillRect(0, 0, p.width, p.height);
  if (p.grid) {
    const step = Math.max(36, Math.round(p.width / 24));
    ctx.strokeStyle = "#accbff0b";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x < p.width; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, p.height);
    }
    for (let y = 0; y < p.height; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(p.width, y);
    }
    ctx.stroke();
    const pad = Math.min(p.width, p.height) * 0.045;
    ctx.strokeStyle = "#b8d5ff45";
    for (const [x, y, sx, sy] of [
      [pad, pad, 1, 1],
      [p.width - pad, pad, -1, 1],
      [pad, p.height - pad, 1, -1],
      [p.width - pad, p.height - pad, -1, -1],
    ]) {
      ctx.beginPath();
      ctx.moveTo(x + sx * 10, y);
      ctx.lineTo(x, y);
      ctx.lineTo(x, y + sy * 10);
      ctx.stroke();
    }
  }
  for (const l of p.layers) {
    if (!l.visible) continue;
    const v = valueAt(l, t);
    ctx.save();
    ctx.translate(v.x, v.y);
    ctx.rotate((v.rotation * Math.PI) / 180);
    ctx.scale(v.scale, v.scale);
    ctx.globalAlpha = v.opacity;
    ctx.fillStyle = l.color;
    if (l.type === "text") {
      ctx.font = font(l);
      ctx.textBaseline = "top";
      l.text
        .split("\n")
        .forEach((s, i) => ctx.fillText(s, 0, i * l.size * 0.99));
    } else if (l.type === "rect")
      ctx.fillRect(-l.width / 2, -l.height / 2, l.width, l.height);
    else if (l.type === "ellipse") {
      ctx.beginPath();
      ctx.ellipse(0, 0, l.width / 2, l.height / 2, 0, 0, TAU);
      ctx.fill();
    } else if (l.type === "orbit") orbit(ctx, l, t);
    else if (l.type === "meter") {
      for (let i = 0; i < 62; i++) {
        const envelope =
            0.15 + 0.85 * Math.pow(Math.sin((i / 61) * Math.PI), 0.7),
          v =
            (0.15 +
              0.85 *
                Math.abs(
                  Math.sin(i * 0.155 + t * 1.25) *
                    Math.cos(i * 0.11 - t * 0.75),
                )) *
            l.height *
            envelope;
        ctx.fillRect(
          -l.width / 2 + (i * l.width) / 62,
          -v / 2,
          l.width / 95,
          v,
        );
      }
    } else if (l.type === "image") {
      const img = cache?.get(l.id);
      if (img && img.complete !== false)
        ctx.drawImage(img, -l.width / 2, -l.height / 2, l.width, l.height);
    }
    ctx.restore();
  }
  ctx.restore();
}
export function hit(ctx, l, p, t) {
  const v = valueAt(l, t),
    r = (-v.rotation * Math.PI) / 180,
    X = p.x - v.x,
    Y = p.y - v.y;
  const x = (X * Math.cos(r) - Y * Math.sin(r)) / v.scale,
    y = (X * Math.sin(r) + Y * Math.cos(r)) / v.scale;
  const b = bounds(ctx, l);
  return (
    l.visible &&
    v.opacity > 0.03 &&
    x >= b.x &&
    x <= b.x + b.w &&
    y >= b.y &&
    y <= b.y + b.h
  );
}
export function outline(ctx, p, l, t) {
  if (!l?.visible) return;
  const v = valueAt(l, t);
  const b = bounds(ctx, l);
  ctx.save();
  ctx.scale(ctx.canvas.width / p.width, ctx.canvas.height / p.height);
  ctx.translate(v.x, v.y);
  ctx.rotate((v.rotation * Math.PI) / 180);
  ctx.scale(v.scale, v.scale);
  ctx.lineWidth = 1.5 / v.scale;
  ctx.strokeStyle = "#70aaff";
  ctx.setLineDash([6 / v.scale, 4 / v.scale]);
  ctx.strokeRect(b.x - 5, b.y - 5, b.w + 10, b.h + 10);
  ctx.restore();
}
