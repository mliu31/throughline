// Keeps the code where it belongs. Each rule below is one sentence about which files may use which, and this reads every
// import in the project to check it, so the layout cannot slide back without a test saying so. server/README.md says why.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tracked = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "server", "shared", "web/src", "mcp.mjs"], { cwd: root, encoding: "utf8" })
  .split("\n").filter((file) => /\.(mjs|js|ts|tsx)$/.test(file) && existsSync(path.join(root, file)));
const isTest = (file) => /\.(test|test-help)\.(mjs|ts)$/.test(file);
const code = tracked.filter((file) => !isTest(file));

// Everything a file imports: other files of this project by their path from the root, and packages by name.
const comments = /\/\*[\s\S]*?\*\/|(^|[^:"'`\\])\/\/[^\n]*/g;
function importsOf(file) {
  const words = readFileSync(path.join(root, file), "utf8").replace(comments, "$1"), found = [];
  // import … from "x", export … from "x", import "x", and import("x") where it is asked for later.
  const shapes = [/^[ \t]*(?:import|export)\b[^;"']*?\bfrom\s*(["'])([^"'\n]+)\1/gm, /^[ \t]*import\s*(["'])([^"'\n]+)\1/gm, /\bimport\s*\(\s*(["'])([^"'\n]+)\1\s*\)/g];
  for (const shape of shapes) for (const [, , name] of words.matchAll(shape)) {
    found.push(name.startsWith(".") ? path.posix.normalize(path.posix.join(path.posix.dirname(file), name)).replace(/\?.*$/, "") : name);
  }
  return found;
}
const imports = new Map(tracked.map((file) => [file, importsOf(file)]));

// The areas of the server are the same as the pages'. In an area, routes.mjs (and *-routes.mjs) and service.mjs do the work that
// reaches outside. Every other file is a rule: it is given what it needs and reaches for nothing.
const areas = ["records", "history", "requests", "reports", "workspace"];
const areaOf = (file) => areas.find((area) => file.startsWith("server/" + area + "/"));
const reaches = (file) => /(^|\/|-)routes\.mjs$|\/service\.mjs$/.test(file) || file.startsWith("server/workspace/");
const isRule = (file) => !!areaOf(file) && !reaches(file);
// Parts of Node that touch the disk, the network or another program. The rest (crypto, path, url, util, zlib) only work things out.
const outside = /^node:(fs|net|tls|dns|http|https|http2|child_process|worker_threads|cluster|dgram|os|readline|repl|sqlite|inspector|v8|vm)(\/|$)/;
const said = (broken) => broken.length ? "\n" + broken.map((line) => "  " + line).join("\n") + "\n" : "";

test("what the server and the pages share uses nothing of either", () => {
  const broken = code.filter((file) => file.startsWith("shared/"))
    .flatMap((file) => imports.get(file).filter((name) => /^(server|web|node:)/.test(name) || name === "mcp.mjs").map((name) => file + " imports " + name));
  assert.equal(said(broken), "", "shared/ is used by both sides, so it can use neither, and nothing of Node's that a browser lacks.");
});

test("the pages never reach into the server, and the server never into the pages", () => {
  const broken = code.flatMap((file) => imports.get(file).filter((name) =>
    file.startsWith("web/") && (name.startsWith("server/") || name === "mcp.mjs") ||
    // While the pages are worked on, the site hands them out through Vite, so it reads their settings. Nothing else may.
    file.startsWith("server/") && name.startsWith("web/") && !(file === "server/http/site.mjs" && name === "web/vite.config.mjs"),
  ).map((name) => file + " imports " + name));
  assert.equal(said(broken), "", "The two sides meet only in shared/ and over the routes.");
});

test("a rule uses only other rules: no disk, no network, no adapter, no route", () => {
  const broken = code.filter(isRule).flatMap((file) => {
    const words = readFileSync(path.join(root, file), "utf8").replace(comments, "$1");
    return [
      ...imports.get(file).filter((name) => outside.test(name)).map((name) => file + " imports " + name),
      ...imports.get(file).filter((name) => name.startsWith("server/") && !isRule(name)).map((name) => file + " imports " + name + ", which is not a rule"),
      ...imports.get(file).filter((name) => !name.startsWith("node:") && !name.startsWith("server/") && !name.startsWith("shared/")).map((name) => file + " imports the package " + name),
      ...(/\bprocess\.env\b/.test(words) ? [file + " reads the settings (process.env)"] : []),
      ...(/\bfetch\s*\(/.test(words) ? [file + " calls fetch"] : []),
    ];
  });
  assert.equal(said(broken), "", "A rule is given what it needs. Move the outside work to the area's service.mjs or to server/adapters/.");
});

test("an adapter knows the rules but never the routes, the services or the site", () => {
  const broken = code.filter((file) => file.startsWith("server/adapters/")).flatMap((file) => imports.get(file)
    .filter((name) => name.startsWith("server/") && !name.startsWith("server/adapters/") && !isRule(name) && name !== "server/root.mjs")
    .map((name) => file + " imports " + name));
  assert.equal(said(broken), "", "An adapter is used by the app. It never uses the app back.");
});

test("only the store opens the records file", () => {
  const broken = code.filter((file) => !["server/adapters/store.mjs"].includes(file))
    .flatMap((file) => imports.get(file).filter((name) => /sqlite/i.test(name)).map((name) => file + " imports " + name));
  assert.equal(said(broken), "");
  assert.deepEqual(imports.get("server/adapters/migrations.mjs"), [], "A migration that shipped must never change, so it imports nothing.");
});

// Nothing goes out until the patient has read it and pressed Send. That check is in the requests service, so nothing else may
// reach the code that sends.
test("only the requests service can send an email or a fax", () => {
  const senders = ["server/adapters/mail.mjs", "server/adapters/fax.mjs"];
  const broken = code.filter((file) => file !== "server/requests/service.mjs")
    .flatMap((file) => imports.get(file).filter((name) => senders.includes(name)).map((name) => file + " imports " + name));
  assert.equal(said(broken), "");
});

test("nothing but the files that start the app uses the files that start the app", () => {
  const starts = ["server/server.mjs", "server/mcp.mjs", "server/key.mjs", "server/restore.mjs", "mcp.mjs"];
  const broken = code.flatMap((file) => imports.get(file).filter((name) => starts.includes(name) && !(file === "mcp.mjs" && name === "server/mcp.mjs"))
    .map((name) => file + " imports " + name));
  assert.equal(said(broken), "");
});

test("no file is used, however far down the line, by a file it uses", () => {
  const local = (file) => (imports.get(file) || []).filter((name) => imports.has(name)), state = new Map(), loops = [];
  const walk = (file, trail) => {
    if (state.get(file) === "done") return;
    if (state.get(file) === "open") return void loops.push([...trail.slice(trail.indexOf(file)), file].join(" -> "));
    state.set(file, "open");
    for (const next of local(file)) walk(next, [...trail, file]);
    state.set(file, "done");
  };
  // The server and what it shares. The pages have loops of their own (a page, the list of pages, and the popups name each other).
  for (const file of code.filter((name) => !name.startsWith("web/"))) walk(file, []);
  assert.equal(said(loops), "");
});

// schema.test.mjs tests schema.mjs, and store.backups.test.mjs tests store.mjs. A page area's tests may carry the area's name instead (map-words.test.ts in map/).
test("a test sits beside what it tests, and is named after it", () => {
  const all = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" }).split("\n").filter((file) => existsSync(path.join(root, file)));
  const stray = all.filter((file) => /(^|\/)tests?\.mjs$/.test(file) || (isTest(file) && !/^(server|shared|web\/src|tests)\//.test(file)));
  assert.deepEqual(stray, [], "Tests of one file sit beside it. Tests of the whole app are in tests/.");
  const named = (file) => {
    const folder = path.posix.dirname(file), name = path.posix.basename(file).split(".")[0];
    return [".mjs", ".js", ".ts", ".tsx"].some((end) => all.includes(folder + "/" + name + end)) || name.split("-")[0] === path.posix.basename(folder);
  };
  const unnamed = all.filter((file) => /\.test\.(mjs|ts)$/.test(file) && !file.startsWith("tests/") && !named(file));
  assert.deepEqual(unnamed, [], "A test is named after the file beside it that it tests.");
});
