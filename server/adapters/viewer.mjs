// Scans open in OHIF (https://ohif.org, MIT license), the open source viewer, served from this computer.
// Run `npm run viewer` to fetch it. It is 48 MB, so it is not kept in the repository.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { root } from "../root.mjs";

const version = "3.12.19";
// Only this exact release is accepted. Change both lines together.
const sha512 = "qzYCZnhRK/jyd6c5x3iCKGYk2aAWt0ELpJUKvGpntWCUHs5a9pwTfaViDcRWf1y3rb2NakmnlakCPrzTHL4Ilw==";
const here = path.dirname(fileURLToPath(import.meta.url)), home = path.join(root, ".viewer"), site = path.join(home, version);
export const installed = () => fs.existsSync(path.join(site, "index.html"));

const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".wasm": "application/wasm",
  ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".dcm": "application/dicom" };
// Only local scans, no list of other studies, and nothing that writes back.
const settings = `window.config = {
  routerBasename: null, showStudyList: false, extensions: [], modes: [], customizationService: {},
  maxNumberOfWebWorkers: 3, showWarningMessageForCrossOrigin: false, showCPUFallbackMessage: true, showLoadingIndicator: true,
  strictZSpacingForVolumeViewport: true, showErrorDetails: "production",
  maxNumRequests: { interaction: 100, thumbnail: 25, prefetch: 10 },
  defaultDataSourceName: "dicomjson",
  dataSources: [{ namespace: "@ohif/extension-default.dataSourcesModule.dicomjson", sourceName: "dicomjson",
    configuration: { friendlyName: "Your scans", name: "json" } }],
};`;
// The viewer is other people's code handling private scans. It gets its own address, and the browser stops it from contacting anywhere else.
const policy = "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

// `scan` answers /scans/... from the signed-in workspace: { body } for a list, { bytes } for an original, or nothing.
export const viewerHandler = (hosts, scan) => (req, res) => {
  const send = (code, body, type = "text/plain") => res.writeHead(code, { "Content-Type": type }).end(body);
  const stream = (file) => {
    res.writeHead(200, { "Content-Type": types[path.extname(file).toLowerCase()] || "application/octet-stream", "Content-Length": fs.statSync(file).size });
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(file).on("error", () => res.destroy()).pipe(res);
  };
  for (const [name, value] of Object.entries({ "Content-Security-Policy": policy, "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY", "Cross-Origin-Resource-Policy": "same-origin", "Cache-Control": "no-store" })) res.setHeader(name, value);
  try {
    if (!hosts.includes(req.headers.host)) return send(403, "Open the viewer on localhost.");
    if (!["GET", "HEAD"].includes(req.method)) return send(405, "Read only.");
    const name = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    if (name.startsWith("/scans/")) {
      const found = scan(req, name.slice("/scans/".length));
      return !found ? send(404, "Scan not found. Open it again from throughline.") : found.bytes ? res.writeHead(200, { "Content-Type": types[".dcm"] || "application/dicom", "Content-Length": found.bytes.length }).end(req.method === "HEAD" ? undefined : found.bytes)
        : send(200, JSON.stringify(found.body), "application/json");
    }
    if (name === "/app-config.js") return send(200, settings + "\n" + fs.readFileSync(path.join(here, "viewer-controls.js"), "utf8"), "text/javascript");
    if (!installed()) return send(503, "The scan viewer is not installed yet. Run: npm run viewer");
    const file = path.join(site, name);
    if (file.startsWith(site + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) {
      if (path.extname(file) !== ".html") res.setHeader("Cache-Control", "max-age=86400");
      return stream(file);
    }
    return path.extname(name) ? send(404, "Not found") : stream(path.join(site, "index.html"));
  } catch {
    return res.headersSent ? res.destroy() : send(400, "This scan could not be opened.");
  }
};

async function install() {
  if (installed()) return console.log("The scan viewer is already installed.");
  console.log("Getting the OHIF scan viewer " + version + " (48 MB)…");
  const res = await fetch("https://registry.npmjs.org/@ohif/app/-/app-" + version + ".tgz");
  if (!res.ok) throw Error("The download returned HTTP " + res.status + ".");
  const bytes = Buffer.from(await res.arrayBuffer());
  if (createHash("sha512").update(bytes).digest("base64") !== sha512) throw Error("The download does not match the expected release, so it was not used.");
  const work = path.join(home, "unpack");
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work, { recursive: true });
  fs.writeFileSync(path.join(work, "viewer.tgz"), bytes);
  // Windows, macOS and Linux all include tar. Source maps and the AI model runtime are not needed to view scans.
  const tar = process.platform === "win32" ? path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe") : "tar";
  const run = spawnSync(tar, ["-xzf", "viewer.tgz", "--exclude", "*.map", "--exclude", "package/dist/ort/*"], { cwd: work });
  if (run.status !== 0) throw Error("The viewer could not be unpacked. " + (run.error?.message || run.stderr));
  fs.copyFileSync(path.join(work, "package", "LICENSE"), path.join(work, "package", "dist", "LICENSE"));
  fs.rmSync(site, { recursive: true, force: true });
  fs.renameSync(path.join(work, "package", "dist"), site);
  fs.rmSync(work, { recursive: true, force: true });
  console.log("Scan viewer ready.");
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await install().catch((error) => {
    console.error("Scan viewer not installed. " + error.message + " Run `npm run viewer` to try again.");
    process.exitCode = 1;
  });
}
