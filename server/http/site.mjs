// The site itself: which addresses are pages, files or routes, who may ask for each, and how a route's answer goes back.
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import { bodies, problemWith, queries } from "../../shared/contract.js";
import { paperLimit, tooLarge } from "../adapters/paper.mjs";
import * as reports from "../reports/report.mjs";
import { root } from "../root.mjs";
import { closedPage } from "./auth.mjs";
import { failure, logFault, quietLog, readBody, Reply } from "./http.mjs";
import { hash, token } from "./input.mjs";

export default async ({ profiles, save, dir }, { routes, auth, port }) => {
  const staticFiles = {
    "/vendor/pdf.mjs": ["../node_modules/pdfjs-dist/build/pdf.min.mjs", "text/javascript"],
    "/vendor/pdf.worker.mjs": ["../node_modules/pdfjs-dist/build/pdf.worker.min.mjs", "text/javascript"],
    "/share.css": ["share.css", "text/css"],
    "/mark.svg": ["mark.svg", "image/svg+xml"],
    "/throughline.png": ["throughline.png", "image/png"],
  };
  // The pages (web/). `npm run dev` hands out the source as it is edited. Otherwise it is what `npm run build` made.
  const built = path.join(root, "dist"), pages = new Set(["/", "/overview", "/map", "/timeline", "/specialty", "/journal", "/briefs", "/report", "/records", "/wrapped", "/health"]);
  let vite = null;
  async function page(req, res, send) {
    const file = path.join(vite ? path.join(root, "web") : built, "index.html");
    if (!fs.existsSync(file)) return send(503, "Run npm run build first.", "text/plain");
    const nonce = token(), html = fs.readFileSync(file, "utf8"), words = (vite ? await vite.transformIndexHtml(req.url, html) : html).replaceAll("PAGE_NONCE", nonce);
    // While the pages are worked on, Vite's client watches for the server from a worker of its own, made from a blob, and reloads
    // the page when the server is back after a restart.
    res.setHeader("Content-Security-Policy", res.getHeader("Content-Security-Policy").replace("script-src 'self'", "script-src 'self' 'nonce-" + nonce + "'") + (vite ? "; connect-src 'self' ws://" + req.headers.host + "; worker-src 'self' blob:" : ""));
    return send(200, words, "text/html");
  }
  const builtTypes = { ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png" };
  async function handler(req, res, reader) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader(
      "Content-Security-Policy",
      // blob: shows a photo the patient just chose, before it is saved. Only this page's own scripts can make one.
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    );
    const send = (code, data, type = "application/json") => {
      res.writeHead(code, { "Content-Type": type + (type.startsWith("text/") ? "; charset=utf-8" : "") });
      res.end(type === "application/json" ? JSON.stringify(data) : data);
    };
    const deliver = (out) => {
      if (!(out instanceof Reply)) return send(200, out);
      for (const [name, value] of Object.entries(out.headers)) res.setHeader(name, value);
      if (out.status === 303) {
        res.writeHead(303);
        return res.end();
      }
      return send(out.status, out.body, out.type);
    };
    // Read inside the try, so an address that cannot be read ("//") is answered rather than left hanging.
    let p = "";
    try {
      const url = URL.parse(req.url, "http://localhost");
      if (!url) return send(400, { error: "Invalid request." });
      p = url.pathname;
      if (p.startsWith("/s/")) {
        const h = hash(p.slice(3)),
          s = Object.values(profiles).flatMap((d) => d.shares).find((x) => x.hash === h);
        if (!s || s.revoked || Date.parse(s.expires) <= Date.now()) {
          return send(410, "This link has expired or was revoked.", "text/plain");
        }
        return send(200, reports.sharePage(s), "text/html");
      }
      if (reader && p !== "/share.css" && p !== "/mark.svg") return send(404, "Not found", "text/plain");
      const host = req.headers.host || "";
      if (!reader && !["localhost:" + port, "127.0.0.1:" + port].includes(host)) {
        return send(403, "Open the private workspace on localhost.", "text/plain");
      }
      if (pages.has(p) && url.searchParams.has("open")) return deliver(new Reply(303, "", "", auth.open(req, url)));
      const { sid, session } = auth.find(req);
      if (pages.has(p) && !session) return send(403, closedPage, "text/html");
      if (pages.has(p)) return await page(req, res, send);
      if (Object.hasOwn(staticFiles, p)) {
        return send(200, fs.readFileSync(path.join(root, "public", staticFiles[p][0])), staticFiles[p][1]);
      }
      // The pages' own files: the source while working on them, else the built ones, whose names change whenever they do. The
      // source is served only to a session, and only from the folders web/vite.config.mjs allows, never the data folder.
      if (vite && /^\/(@|src\/|node_modules\/|shared\/)/.test(p)) {
        if (!session) return send(401, { error: "Open the workspace to start a session." });
        return vite.middlewares(req, res, () => send(404, "Not found", "text/plain"));
      }
      if (p.startsWith("/assets/")) {
        const file = path.join(built, p), type = builtTypes[path.extname(file)];
        if (!type || !file.startsWith(path.join(built, "assets") + path.sep) || !fs.existsSync(file)) return send(404, "Not found", "text/plain");
        return send(200, fs.readFileSync(file), type);
      }
      if (!session) return send(401, { error: "Open the workspace to start a session." });
      const key = profiles[session.profile] ? session.profile : "personal",
        origin = (req.socket.encrypted ? "https://" : "http://") + host,
        route = routes.get(req.method + " " + p), name = p.slice(5);
      if (req.method === "GET" && !route) return send(404, { error: "Not found" });
      if (req.method !== "GET") {
        // Only this app's own pages can change anything, and only by sending what the route takes.
        const takes = route?.takes === "bytes" ? req.headers["content-type"] === "application/octet-stream" : req.headers["content-type"]?.startsWith("application/json");
        if (req.method !== "POST" || req.headers.origin !== origin || !takes) return send(403, { error: "Private workspace request required." });
        if (!route) return send(404, { error: "Not found" });
      }
      const ctx = { req, res, url, key, db: profiles[key], session, sid, owner: sid + key, origin, host };
      // A JSON body carries everything; only questions and files sent as they are carry words in the address.
      if (queries[name] && (req.method === "GET" || route.takes === "bytes")) ctx.query = queries[name].parse(Object.fromEntries(url.searchParams));
      // A file grows by a third on its way here.
      if (req.method === "POST" && route.takes !== "bytes") ctx.body = bodies[name].parse(JSON.parse((await readBody(req, paperLimit * 1.5, tooLarge)).toString() || "{}"));
      if (route.ask) return deliver(await route.ask(ctx));
      const prepared = await route.prepare?.(ctx);
      if (prepared instanceof Reply) return deliver(prepared);
      const next = structuredClone(profiles[key]), result = route.apply(next, ctx, prepared) || {};
      save(key, next);
      route.after?.(next, ctx, result);
      return deliver(result);
    } catch (e) {
      const { status, words, fault } = failure(e, problemWith);
      if (fault) logFault(req.method + " " + p, e);
      return send(status, { error: words });
    }
  }
  const tls = process.env.ASTER_TLS_CERT && process.env.ASTER_TLS_KEY;
  const ownerHandler = (req, res) => handler(req, res, false);
  const privateServer = (handle) => tls
    ? https.createServer({
      cert: fs.readFileSync(process.env.ASTER_TLS_CERT),
      key: fs.readFileSync(process.env.ASTER_TLS_KEY),
    }, handle)
    : http.createServer(handle);
  const ownerServer = privateServer(ownerHandler);
  // The page's live updates under npm run dev come over a websocket on this same port. Node hands those to "upgrade", never to
  // handler(), so they are checked here: this app's own address, a session, and only this app's own pages. Vite sees nothing
  // else. A socket that breaks, or sends what no websocket should, is closed and never stops the app.
  const upgrades = new EventEmitter();
  const refuse = (socket) => socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n", () => socket.destroy());
  function upgrade(req, socket, head) {
    socket.on("error", () => {});
    if (!vite) return refuse(socket);
    const host = req.headers.host || "", origin = req.headers.origin;
    const protocol = req.headers["sec-websocket-protocol"], key = String(req.headers["sec-websocket-key"] || "");
    const ours = ["localhost:" + port, "127.0.0.1:" + port].includes(host) && (!origin || origin === (tls ? "https://" : "http://") + host);
    if (!ours || !/^\/(\?|$)/.test(req.url || "") || !["vite-hmr", "vite-ping"].includes(protocol) || !/^[A-Za-z0-9+/]{22}==$/.test(key) || !auth.find(req).session) return refuse(socket);
    if (protocol === "vite-hmr") return upgrades.emit("upgrade", req, socket, head);
    // A page asks whether the server is back after a restart by opening a socket. Vite closes that one with no error handler,
    // so one bad frame would stop the app. It is answered here instead: opened, then closed at once, reading nothing.
    const accept = createHash("sha1").update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
    socket.end(Buffer.concat([Buffer.from("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Protocol: vite-ping\r\nSec-WebSocket-Accept: " + accept + "\r\n\r\n"),
      Buffer.from([0x88, 0x02, 0x03, 0xe8])]), () => socket.destroy());
  }
  ownerServer.on("upgrade", upgrade);
  if (process.argv.includes("--dev")) {
    const { createLogger, createServer } = await import("vite"), { default: config } = await import("../../web/vite.config.mjs");
    // A copy started by the tests keeps its own module cache, so it never rewrites the one a running `npm run dev` reads.
    const cache = process.env.VITE_CACHE_DIR ? [path.resolve(process.env.VITE_CACHE_DIR)] : [];
    const fsRules = { ...config.server.fs, allow: [...config.server.fs.allow, ...cache], deny: [...config.server.fs.deny, dir.replaceAll("\\", "/") + "/**"] };
    vite = await createServer({ ...config, ...(cache.length ? { cacheDir: cache[0] } : {}), configFile: false, appType: "custom",
      customLogger: quietLog(createLogger("warn", { allowClearScreen: false })),
      server: { ...config.server, fs: fsRules, middlewareMode: true, ws: { server: upgrades } } });
  }
  return { handler, privateServer, ownerServer, tls };
};
