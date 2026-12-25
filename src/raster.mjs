const bad = () => {
  throw Error(
    "Invalid or oversized raster / Неверное или слишком большое изображение",
  );
};
export function rasterInfo(b) {
  const n = b.length;
  let width = 0,
    height = 0,
    mime;
  const a = (i, j) => String.fromCharCode(...b.subarray(i, j)),
    be = (i) => b[i] * 256 + b[i + 1],
    le = (i) => b[i] + b[i + 1] * 256,
    l24 = (i) => le(i) + b[i + 2] * 65536,
    u32 = (i) => b[i] * 16777216 + b[i + 1] * 65536 + be(i + 2);
  if (n >= 24 && b[0] === 137 && a(1, 4) === "PNG" && a(12, 16) === "IHDR") {
    mime = "image/png";
    width = u32(16);
    height = u32(20);
    for (let i = 8; i + 12 <= n; ) {
      const length = u32(i),
        type = a(i + 4, i + 8);
      if (type === "acTL") bad();
      if (type === "IDAT") break;
      if (length > n - i - 12) bad();
      i += 12 + length;
    }
  } else if (n >= 16 && b[0] === 255 && b[1] === 216) {
    mime = "image/jpeg";
    let i = 2;
    while (i + 4 <= n) {
      if (b[i++] !== 255) bad();
      while (i < n && b[i] === 255) i++;
      const m = b[i++];
      if (m === 217 || m === 218) break;
      if (m === 1 || m === 216 || (m >= 208 && m <= 215)) continue;
      const len = be(i);
      if (len < 2 || i + len > n) bad();
      if (
        [
          192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207,
        ].includes(m)
      ) {
        if (len < 8) bad();
        height = be(i + 3);
        width = be(i + 5);
        break;
      }
      i += len;
    }
  } else if (n >= 25 && a(0, 4) === "RIFF" && a(8, 12) === "WEBP") {
    mime = "image/webp";
    const code = a(12, 16);
    if (code === "VP8X" && n >= 30) {
      if (b[20] & 2) bad(); // An animated source would not be frame-deterministic.
      width = l24(24) + 1;
      height = l24(27) + 1;
    } else if (
      code === "VP8 " &&
      n >= 30 &&
      b[23] === 157 &&
      b[24] === 1 &&
      b[25] === 42
    ) {
      width = le(26) & 16383;
      height = le(28) & 16383;
    } else if (code === "VP8L" && b[20] === 47) {
      width = 1 + b[21] + ((b[22] & 63) << 8);
      height = 1 + (b[22] >> 6) + (b[23] << 2) + ((b[24] & 15) << 10);
    }
  }
  if (
    !mime ||
    !width ||
    !height ||
    width > 8192 ||
    height > 8192 ||
    width * height > 16_000_000
  )
    bad();
  return { width, height, mime };
}
function load(src) {
  return new Promise((ok, no) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () =>
      no(Error("Image decode failed / Изображение не открылось"));
    img.src = src;
  });
}
export function embeddedInfo(src) {
  const i = src.indexOf(",");
  if (i < 0 || src.length > 5_000_000) bad();
  const header = src.slice(0, i);
  if (!/^data:image\/(png|jpeg|webp);base64$/.test(header)) bad();
  const raw = atob(src.slice(i + 1)),
    b = Uint8Array.from(raw, (c) => c.charCodeAt(0)),
    info = rasterInfo(b);
  const { mime } = info;
  if (header !== "data:" + mime + ";base64") bad();
  return info;
}
export async function loadAsset(src) {
  embeddedInfo(src);
  const img = await load(src);
  if (!img.naturalWidth || img.naturalWidth * img.naturalHeight > 16_000_000)
    bad();
  return img;
}
export async function rasterFile(file) {
  if (!file || file.size < 24 || file.size > 12_000_000) bad();
  const b = new Uint8Array(await file.arrayBuffer());
  const { mime } = rasterInfo(b);
  const url = URL.createObjectURL(new Blob([b], { type: mime }));
  let img;
  try {
    img = await load(url);
  } finally {
    URL.revokeObjectURL(url);
  }
  let factor = Math.min(
    1,
    1600 / Math.max(img.naturalWidth, img.naturalHeight),
  );
  const c = document.createElement("canvas"),
    ctx = c.getContext("2d");
  let src = "";
  for (let i = 0; i < 5; i++) {
    c.width = Math.max(1, Math.round(img.naturalWidth * factor));
    c.height = Math.max(1, Math.round(img.naturalHeight * factor));
    ctx.drawImage(img, 0, 0, c.width, c.height);
    src = c.toDataURL("image/png");
    if (src.length <= 5_000_000) break;
    factor *= 0.78;
  }
  if (src.length > 5_000_000) bad();
  return { src, img: await load(src) };
}
