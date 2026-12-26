import http from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
const base = fileURLToPath(new URL("../", import.meta.url));
const types = {
  ".html": "text/html;charset=utf-8",
  ".css": "text/css;charset=utf-8",
  ".mjs": "text/javascript;charset=utf-8",
  ".js": "text/javascript;charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".json": "application/json",
};
const files = new Set([
  "index.html",
  "studio.css",
  "assets/rainline-hero.jpg",
  "assets/rainline-loop.webp",
  "icon.svg",
  "sw.js",
  "src/model.mjs",
  "src/render.mjs",
  "src/raster.mjs",
  "src/templates.mjs",
  "src/app.mjs",
  "src/export.mjs",
]);
const port = Number(process.env.PORT || 4173);
http
  .createServer(async (req, res) => {
    try {
      if (!["GET", "HEAD"].includes(req.method)) {
        res.writeHead(405, { Allow: "GET, HEAD" });
        return res.end();
      }
      const name =
        decodeURIComponent(
          new URL(req.url, "http://localhost").pathname,
        ).replace(/^\//, "") || "index.html";
      if (!files.has(name)) {
        res.writeHead(404);
        return res.end();
      }
      const body = await readFile(path.join(base, name));
      res.writeHead(200, {
        "Content-Type": types[path.extname(name)],
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-cache",
      });
      res.end(req.method === "HEAD" ? undefined : body);
    } catch {
      res.writeHead(400);
      res.end();
    }
  })
  .listen(port, "127.0.0.1", () =>
    console.log("Oncilla Motion — http://127.0.0.1:" + port),
  );
