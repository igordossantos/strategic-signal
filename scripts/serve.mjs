import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createLocalApi } from "./local-api.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const base = "/strategic-signal/";
const development = process.argv.includes("--dev");
const portIndex = process.argv.indexOf("--port");
const port = Number(
  (portIndex >= 0 ? process.argv[portIndex + 1] : process.env.PORT) ||
    (development ? 5173 : 4173),
);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("Choose a valid local port between 1 and 65535.");
}

let vite = null;
const handleApi = createLocalApi();
const dist = resolve(root, "dist");
const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

async function handleRequest(request, response) {
  if (await handleApi(request, response)) return;
  if (!/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/.test(request.headers.host ?? "")) {
    response.writeHead(403);
    response.end("This application is available only on loopback.");
    return;
  }
  if (vite) {
    vite.middlewares(request, response);
    return;
  }
  const path = new URL(request.url, "http://127.0.0.1").pathname;
  if (path === "/") {
    response.writeHead(302, { location: base });
    response.end();
    return;
  }
  if (!["GET", "HEAD"].includes(request.method) || !path.startsWith(base)) {
    response.writeHead(404);
    response.end("Not found.");
    return;
  }
  const relative = decodeURIComponent(path.slice(base.length)) || "index.html";
  const file = resolve(dist, relative);
  if (!file.startsWith(`${dist}${sep}`)) {
    response.writeHead(403);
    response.end("Invalid path.");
    return;
  }
  let content;
  try {
    content = await readFile(file);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    response.end("Build the application with npm run build before running npm start.");
    return;
  }
  response.writeHead(200, {
    "content-type": contentTypes[extname(file)] ?? "application/octet-stream",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  });
  response.end(request.method === "HEAD" ? undefined : content);
}

const server = createServer((request, response) => {
  void handleRequest(request, response).catch((error) => {
    console.error("Local request failed:", error.message);
    if (!response.headersSent) response.writeHead(500);
    response.end("The local request failed. Check the application terminal.");
  });
});
if (development) {
  vite = await (await import("vite")).createServer({
    root,
    server: {
      host: "127.0.0.1",
      middlewareMode: true,
      hmr: { server },
    },
    appType: "spa",
  });
}
server.requestTimeout = 960_000;
server.on("error", (error) => {
  console.error(`The local app could not start: ${error.message}`);
  void vite?.close();
  process.exitCode = 1;
});
server.listen(port, "127.0.0.1", () => {
  console.log(`Strategic Signal is ready at http://127.0.0.1:${port}${base}`);
  console.log("Private local runtime. Model keys remain in memory until disconnect or shutdown.");
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.close();
    server.closeAllConnections();
    void vite?.close().then(() => process.exit(0));
    if (!vite) process.exit(0);
  });
}
